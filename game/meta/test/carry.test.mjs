/**
 * A guest's progress carried over to a Send ID (carry.mjs) through the real meta routes (routes.mjs): only the
 * world's own ids, capped block shards and catches, stars recomputed, today's blocks only, nothing for a guest,
 * a dry run that writes nothing, and once per Send ID.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rateLimiter } from "../../sendrh/util.mjs";
import { BLOCK_SHARD_TOP, DEX_PER_SPECIES, maxLevel, planCarry } from "../carry.mjs";
import { loadWorldItems, makeEncounter } from "../items.mjs";
import { metaRoute } from "../routes.mjs";
import { clockAt, fakeFacts, fakeSessions, store } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const ITEMS = loadWorldItems(path.join(ROOT, "game", "public", "meta", "world-items.json"));
const SHARDS = [...ITEMS.items.values()].filter((it) => it.kind === "shard");
const BLOCKS = [...ITEMS.items.values()].filter((it) => it.kind === "sendBlock");
const DAY = 86_400_000;

async function rig() {
  const clock = clockAt();
  const s = store(clock);
  const m = { sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, db: s.db, items: ITEMS, clock, limit: rateLimiter(clock) };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if ((await metaRoute(m, req, res, url)) === false) res.writeHead(404).end("{}");
    } catch (e) {
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (account, body, method = "POST", p = "/api/rh/meta/carry") => {
    const res = await fetch(base + p, { method, headers: { ...(account ? { cookie: `rh_local=${account}` } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  return { clock, s, m, call, close: () => (server.close(), s.close()) };
}

test("carry: a Send ID takes a guest's record once, only as far as the world allows; stars are the server's", async () => {
  const r = await rig();
  try {
    const today = Math.floor(r.clock() / DAY);
    const town = ITEMS.shardsByRegion.get("town");
    const pumps = [...ITEMS.species.values()].filter((g) => g.type === "pump");
    const record = {
      found: [...town, "shard.nowhere.99", "block.forge.1", 42], // every placed shard of town, plus junk
      shards: town.length + 100_000, // a forged total
      day: today,
      blocks: [BLOCKS[0].id, BLOCKS[1].id, "shard.forge.01", "block.nowhere"],
      dex: Object.fromEntries([...pumps.map((g) => [g.id, { count: 1_000, best: 999 }]), ["missingno", { count: 5, best: 5 }], [ITEMS.doc.glitchlings.find((g) => g.type === "dump").id, { count: 0, best: 3 }]]),
      stars: ["sky:a1", "shards:frontier", "dex:hodl"], // never believed
    };
    // a guest can't carry anything to nobody
    const guest = await r.call(0, record);
    assert.equal(guest.status, 401);
    assert.equal(guest.body.needAccount, true);

    // a dry run says what would be taken and writes nothing
    const dry = await r.call(7, { ...record, dryRun: true });
    assert.equal(dry.status, 200, JSON.stringify(dry.body));
    assert.equal(dry.body.saved, false);
    const cap = BLOCK_SHARD_TOP * BLOCKS.length;
    assert.deepEqual(dry.body.carried, {
      shards: town.length + cap,
      foundShards: town.length,
      blockShards: cap,
      blocks: 2,
      catches: pumps.length * DEX_PER_SPECIES,
      species: pumps.length,
      stars: ["shards:town", "dex:pump"],
    });
    assert.equal(dry.body.left.blockShards, 100_000 - cap, "the rest of a forged total stays behind");
    assert.equal(dry.body.left.catches, pumps.length * (1_000 - DEX_PER_SPECIES));
    assert.equal(r.s.progress.shards(7), 0, "a dry run writes nothing");
    assert.deepEqual(r.s.progress.stars(7), []);

    // the real thing
    const took = await r.call(7, record);
    assert.equal(took.status, 200, JSON.stringify(took.body));
    assert.equal(took.body.saved, true);
    assert.equal(took.body.total, town.length + cap);
    assert.equal(r.s.progress.shards(7), town.length + cap);
    assert.deepEqual(new Set(r.s.progress.found(7)), new Set(town));
    assert.deepEqual(new Set(r.s.progress.stars(7)), new Set(["shards:town", "dex:pump"]), "stars recomputed: no sky star, no star the record only claimed");
    assert.deepEqual(new Set(r.s.progress.blocksToday(7)), new Set([BLOCKS[0].id, BLOCKS[1].id]));
    const dex = r.s.progress.glitchdex(7);
    assert.equal(dex.length, pumps.length);
    for (const d of dex) {
      const g = ITEMS.species.get(d.species);
      assert.equal(d.count, DEX_PER_SPECIES);
      assert.equal(d.best, maxLevel(g), "the best level is the species' top");
    }
    // a carried block doesn't pay twice today; a carried shard isn't found twice
    const bop = await r.call(7, { blockId: BLOCKS[0].id }, "POST", "/api/rh/meta/block");
    assert.equal(bop.status, 409, JSON.stringify(bop.body));
    assert.equal(bop.body.already, true);
    const pick = await r.call(7, { shardId: town[0] }, "POST", "/api/rh/meta/shard");
    assert.equal(pick.status, 409);
    const fresh = await r.call(7, { blockId: BLOCKS[2].id }, "POST", "/api/rh/meta/block");
    assert.equal(fresh.status, 200, "a block the guest didn't bop today still pays");
    const after = town.length + cap + fresh.body.shards;

    // once per Send ID: a second record, or the same again, is refused (and so is its dry run)
    for (const body of [record, { ...record, dryRun: true }, { found: [SHARDS.at(-1).id], shards: 1 }]) {
      const second = await r.call(7, body);
      assert.equal(second.status, 409, JSON.stringify(body).slice(0, 40));
      assert.equal(second.body.already, true);
      assert.equal(second.body.at, r.clock());
    }
    assert.equal(r.s.progress.shards(7), after, "nothing more was added");
  } finally {
    r.close();
  }
});

test("carry: yesterday's blocks don't come along, an empty record doesn't spend the once, and a Send ID's own progress merges", async () => {
  const r = await rig();
  try {
    const today = Math.floor(r.clock() / DAY);
    // the Send ID already found one shard and caught one Glitchling as itself
    const first = SHARDS[0];
    const g = ITEMS.doc.glitchlings[0];
    assert.equal(r.s.progress.findShard(9, first.id), true);
    r.s.progress.recordCatch(9, g.id, 4);
    // nothing worth taking: refused politely, and the once is still there
    const empty = await r.call(9, { found: [first.id], shards: 1, day: today - 1, blocks: [BLOCKS[0].id], dex: {} });
    assert.equal(empty.status, 200);
    assert.equal(empty.body.nothing, true);
    assert.equal(empty.body.saved, false);
    // yesterday's record: its blocks stay behind, its shards come (capped), its catches merge
    const took = await r.call(9, { found: [first.id, SHARDS[1].id], shards: 2 + 7, day: today - 1, blocks: [BLOCKS[0].id], dex: { [g.id]: { count: 3, best: 2 } } });
    assert.equal(took.status, 200, JSON.stringify(took.body));
    assert.equal(took.body.saved, true);
    assert.equal(took.body.carried.blocks, 0, "yesterday's Send Blocks are back today anyway");
    assert.equal(took.body.carried.foundShards, 1, "only the placed shard that is new to the Send ID");
    assert.equal(took.body.carried.blockShards, 7);
    assert.equal(r.s.progress.shards(9), 1 + 1 + 7);
    assert.deepEqual(r.s.progress.blocksToday(9), []);
    const d = r.s.progress.glitchdex(9).find((x) => x.species === g.id);
    assert.equal(d.count, 1 + 3);
    assert.equal(d.best, 4, "the better of the two levels");
    assert.equal((await r.call(9, { found: [SHARDS[2].id], shards: 1 })).status, 409, "once");
    // bad bodies
    const notJson = await r.call(11, null);
    assert.equal(notJson.status, 415);
    const tooBig = await r.call(11, { found: Array.from({ length: 2000 }, (_, i) => `shard.x.${i}`) });
    assert.equal(tooBig.status, 413);
    const get = await r.call(11, null, "GET");
    assert.equal(get.status, 405);
  } finally {
    r.close();
  }
});

test("carry: the top level is what makeEncounter can roll, and junk records plan to nothing", () => {
  const top = (n) => n - 1;
  for (const g of ITEMS.species.values()) {
    let best = 0;
    for (const region of g.regions) {
      const e = makeEncounter({ secret: Buffer.alloc(32), world: { species: new Map([[g.id, g]]) }, region, who: 0, net: "local", roll: top });
      best = Math.max(best, e.level);
    }
    assert.equal(best, maxLevel(g), g.id);
  }
  const have = { found: new Set(), blocksToday: new Set(), dex: new Map(), stars: new Set() };
  for (const junk of [null, 7, "x", [], { found: "shard.town.01", shards: -5, dex: [1, 2], blocks: {} }, { shards: 1.5, dex: { sparkfly: { count: "9" } } }]) {
    const p = planCarry(ITEMS, junk, have, Date.UTC(2026, 9, 29));
    assert.equal(p.empty, true, JSON.stringify(junk));
    assert.equal(p.counts.shards, 0);
  }
});
