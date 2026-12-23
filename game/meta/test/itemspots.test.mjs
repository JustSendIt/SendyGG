// Shards and Send Blocks count for a Send ID only where the world socket last saw it by that landmark (itemspots.mjs):
// the reach covers every spot the page can put one at, in both worlds; a guest is never asked (nothing of a guest's
// is saved); the refusals are words the page shows.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { rateLimiter } from "../../sendrh/util.mjs";
import { loadWorldItems } from "../items.mjs";
import { ITEM_REACH, ITEM_REFUSALS, createItemSpots } from "../itemspots.mjs";
import { metaRoute } from "../routes.mjs";
import { clockAt, fakeFacts, fakeSessions, store } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const ITEMS = loadWorldItems(path.join(ROOT, "game/public/meta/world-items.json"));
const SPOTS = createItemSpots({ root: ROOT });
const HOME = { playground: "town", universe: "commons" }; // a region of each world

/** The page's own spot for an item (public/js/meta/fun/things.js spotOf, before the ground): its offset turned with its landmark, pushed out of the others. */
function pageSpot(L, it) {
  const pl = it.place === "launchpad" ? null : L.places[it.place];
  const at = (dx, dz) => {
    if (!pl) return { x: L.launchpad.x + dx, z: L.launchpad.z + dz };
    const c = Math.cos(pl.ry), s = Math.sin(pl.ry);
    return { x: pl.x + dx * c + dz * s, z: pl.z - dx * s + dz * c };
  };
  const base = at(0, 0);
  let { x, z } = at(it.dx, it.dz);
  const ux = x - base.x, uz = z - base.z, ul = Math.hypot(ux, uz) || 1;
  const clash = (px, pz) => Object.entries(L.places).some(([id, q]) => id !== it.place && Math.hypot(q.x - px, q.z - pz) < q.fit + 1.5); // (every region's: the widest the page could push)
  for (let k = 0; k < 24 && clash(x, z); k++) (x += (ux / ul) * 1.5), (z += (uz / ul) * 1.5);
  return { x, z, base };
}

test("item spots: every shard and Send Block has its landmark in both worlds, and the page's spot for it is inside the reach", async () => {
  const L = await SPOTS._layouts();
  assert.deepEqual(ITEM_REACH, { push: 36, margin: 10 }, "push: things.js pushes 24 times 1.5 m at most; margin: a pick-up's reach and a moment at a run");
  let n = 0;
  for (const world of ["playground", "universe"]) {
    for (const it of ITEMS.items.values()) {
      const base = await SPOTS.baseOf(it, HOME[world]);
      assert.ok(base, `${it.id} has its landmark in the ${world}`);
      const sp = pageSpot(L[world], it);
      assert.ok(Math.hypot(sp.base.x - base.x, sp.base.z - base.z) < 1e-6);
      const d = Math.hypot(sp.x - base.x, sp.z - base.z);
      assert.ok(d <= SPOTS.reachOf(it) - ITEM_REACH.margin + 1e-6, `${it.id} in the ${world}: ${d.toFixed(1)} m from its landmark, reach ${SPOTS.reachOf(it).toFixed(1)}`);
      // a player standing on it (or under it, for a block) is let through
      assert.equal(await SPOTS.check(it, { region: HOME[world], p: [sp.x, 1, sp.z], settled: true }), true);
      n++;
    }
  }
  assert.equal(n, ITEMS.items.size * 2);
  assert.equal(await SPOTS.baseOf([...ITEMS.items.values()][0], "space"), null, "nothing of these stands in a shared region");
});

async function rig() {
  const clock = clockAt();
  const s = store(clock);
  const where = new Map();
  const m = { sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, db: s.db, items: ITEMS, clock, limit: rateLimiter(clock), itemSpots: SPOTS, world: { whereIs: (a) => where.get(a) ?? null } };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if ((await metaRoute(m, req, res, url)) === false) res.writeHead(404).end("{}");
    } catch (e) {
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/rh/meta/`;
  const post = async (account, p, body) => {
    const res = await fetch(base + p, { method: "POST", headers: { ...(account ? { cookie: `rh_local=${account}` } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { clock, s, m, where, post, close: () => (server.close(), s.close()) };
}

test("item spots: a Send ID's shard or bop counts only where the world saw it walk to; a script with no player in the world gets none; a guest is never asked", async () => {
  const r = await rig();
  try {
    const shard = [...ITEMS.items.values()].find((it) => it.kind === "shard" && it.region === "town");
    const block = [...ITEMS.items.values()].find((it) => it.kind === "sendBlock" && it.region === "town");
    const L = (await SPOTS._layouts()).playground;
    const sp = pageSpot(L, shard), bp = pageSpot(L, block);
    // a script: a Send ID's cookie, every shard's id, no player in the world
    let got = 0;
    for (const it of ITEMS.items.values()) {
      const res = await r.post(1, it.kind === "shard" ? "shard" : "block", it.kind === "shard" ? { shardId: it.id } : { blockId: it.id });
      if (res.status === 200) got++;
      else assert.deepEqual([res.status, res.body.error, res.body.notHere], [403, ITEM_REFUSALS.away, true], it.id);
      r.clock.advance(2100); // (inside the minute's 30 bops and 60 shards)
    }
    assert.equal(got, 0);
    assert.equal(r.s.progress.shards(1), 0);
    // in the world, but only just arrived (a warp, a reload: travel.mjs): asked to walk a few steps, in words
    r.where.set(1, { region: "town", p: [sp.x, 1, sp.z], settled: false });
    let res = await r.post(1, "shard", { shardId: shard.id });
    assert.deepEqual([res.status, res.body.error, res.body.notHere, res.body.arrived], [403, ITEM_REFUSALS.arrived, true, true]);
    // settled, but on the far side of the island: too far, and how far
    r.where.set(1, { region: "town", p: [sp.base.x + 200, 1, sp.base.z], settled: true });
    res = await r.post(1, "shard", { shardId: shard.id });
    assert.deepEqual([res.status, res.body.error, res.body.notHere, res.body.d], [403, ITEM_REFUSALS.far, true, 200]);
    // the same coordinates in the other world are another place: the landmark is the world's own
    r.where.set(1, { region: "commons", p: [sp.x, 1, sp.z], settled: true });
    const other = await SPOTS.baseOf(shard, "commons");
    if (Math.hypot(sp.x - other.x, sp.z - other.z) > SPOTS.reachOf(shard)) assert.equal((await r.post(1, "shard", { shardId: shard.id })).status, 403);
    // walked up to it: found, once (a 409 stays "already", which the page reads as found)
    r.where.set(1, { region: "town", p: [sp.x + 0.6, 1, sp.z], settled: true });
    res = await r.post(1, "shard", { shardId: shard.id });
    assert.deepEqual([res.status, res.body.saved, res.body.total], [200, true, 1]);
    res = await r.post(1, "shard", { shardId: shard.id });
    assert.deepEqual([res.status, res.body.already], [409, true]);
    // a Send Block: the same rule
    res = await r.post(1, "block", { blockId: block.id });
    assert.equal(res.status, Math.hypot(sp.x - bp.base.x, sp.z - bp.base.z) <= SPOTS.reachOf(block) ? 200 : 403);
    r.where.set(2, { region: "town", p: [bp.x, 0, bp.z], settled: true });
    res = await r.post(2, "block", { blockId: block.id });
    assert.deepEqual([res.status, res.body.saved], [200, true]);
    r.where.delete(2);
    const next = [...ITEMS.items.values()].find((it) => it.kind === "sendBlock" && it.id !== block.id);
    assert.equal((await r.post(2, "block", { blockId: next.id })).status, 403, "left the world: no more bops");
    // a guest: the roll is shown, nothing is saved, no position is asked (carry.mjs judges a guest's record later)
    res = await r.post(0, "shard", { shardId: shard.id });
    assert.deepEqual([res.status, res.body.saved], [200, false]);
    res = await r.post(0, "block", { blockId: block.id });
    assert.deepEqual([res.status, res.body.saved], [200, false]);
  } finally {
    r.close();
  }
});

test("item spots: if the landmarks can't be worked out, a player who is in the world and travelled there is let through (said once), never locked out", async () => {
  const said = [];
  const broken = createItemSpots({ root: "/nowhere/at/all", log: (l) => said.push(l) });
  const shard = [...ITEMS.items.values()].find((it) => it.kind === "shard");
  await assert.rejects(broken.check(shard, null), (e) => e.status === 403, "still nothing for one who isn't in the world");
  await assert.rejects(broken.check(shard, { region: "town", p: [0, 0, 0], settled: false }), (e) => e.status === 403 && e.extra?.arrived === true);
  assert.equal(await broken.check(shard, { region: "town", p: [0, 0, 0], settled: true }), true);
  assert.equal(await broken.check(shard, { region: "town", p: [5, 0, 5], settled: true }), true);
  assert.equal(said.length, 1);
  assert.match(said[0], /^item spots: the landmarks couldn't be worked out/);
});
