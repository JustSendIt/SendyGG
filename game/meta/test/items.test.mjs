import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AbiCoder, Interface, ZeroAddress, id as keccakId } from "ethers";
import { createFacts, loadoutOf } from "../facts.mjs";
import { evalExports } from "../npc/corpus.mjs";
import { ENCOUNTER_MS, catchChance, loadWorldItems, makeEncounter, readEncounter, rollBlock, rollCatch } from "../items.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const world = loadWorldItems(path.join(ROOT, "game", "public", "meta", "world-items.json"));
const secret = Buffer.alloc(32, 7);

test("world-items.json: ids are unique, every item is near a known place, 3-6 blocks and 8-15 shards per region", async () => {
  const src = readFileSync(path.join(ROOT, "game", "public", "js", "engine", "locations.js"), "utf8");
  const places = evalExports(src, ["LOCATIONS"], { NET: { timeMachine: false } }).LOCATIONS;
  assert.equal(world.items.size, world.doc.items.length, "unique ids");
  for (const it of world.doc.items) {
    assert.ok(it.place === "launchpad" || places[it.place], `${it.id} near ${it.place}`);
    if (it.place !== "launchpad") assert.equal(places[it.place].region, it.region, `${it.id}'s region`);
    for (const k of ["dx", "dy", "dz"]) assert.equal(typeof it[k], "number");
  }
  for (const r of world.regions) {
    const blocks = world.doc.items.filter((it) => it.region === r && it.kind === "sendBlock").length;
    const shards = world.doc.items.filter((it) => it.region === r && it.kind === "shard").length;
    assert.ok(blocks >= 3 && blocks <= 6, `${r}: ${blocks} blocks`);
    assert.ok(shards >= 8 && shards <= 15, `${r}: ${shards} shards`);
    assert.ok(world.doc.items.some((it) => it.region === r && it.hidden && it.hint), `${r} has a hidden spot`);
  }
  assert.equal(world.species.size, 12);
  for (const r of world.regions) assert.ok([...world.species.values()].some((g) => g.regions.includes(r)), `Glitchlings live in ${r}`);
});

test("Send Blocks roll 1-3 shards, or a 5 jackpot", () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(rollBlock());
  assert.deepEqual([...seen].sort(), [1, 2, 3, 5]);
  assert.equal(rollBlock((n) => (n === 20 ? 0 : 1)), 5);
});

test("encounters: signed, for one net and caller, short-lived; tampering is caught", () => {
  const now = 1_000_000;
  const e = makeEncounter({ secret, world, region: "town", who: 7, net: "local", now, roll: (n) => (n === 1000 ? 999 : 0) });
  assert.equal(world.species.get(e.species).rarity, "common");
  assert.equal(e.expiresAt, now + ENCOUNTER_MS);
  assert.ok(world.species.get(e.species).regions.includes("town"));
  assert.ok(e.maxHp > 0 && e.level >= 2);
  const ok = readEncounter({ secret, token: e.encounter, net: "local", who: 7, now: now + 1000 });
  assert.equal(ok.body.sp, e.species);
  assert.equal(ok.body.hp, e.maxHp);
  assert.match(readEncounter({ secret, token: e.encounter, net: "testnet", who: 7, now }).error, /another world/);
  assert.match(readEncounter({ secret, token: e.encounter, net: "local", who: 8, now }).error, /someone else's/);
  assert.equal(readEncounter({ secret, token: e.encounter, net: "local", who: 7, now: now + ENCOUNTER_MS }).expired, true);
  assert.match(readEncounter({ secret: Buffer.alloc(32, 8), token: e.encounter, net: "local", who: 7, now }).error, /not signed here/);
  // raise the level in the body without the key: the signature no longer matches
  const [body, sig] = e.encounter.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), hp: 1 })).toString("base64url");
  assert.match(readEncounter({ secret, token: `${forged}.${sig}`, net: "local", who: 7, now }).error, /not signed here/);
  assert.match(readEncounter({ secret, token: "garbage", net: "local", who: 7, now }).error, /not an encounter/);
  // rares appear, and get a level bonus
  const rare = makeEncounter({ secret, world, region: "town", who: 0, net: "local", now, roll: () => 0 });
  assert.equal(world.species.get(rare.species).rarity, "rare");
  assert.ok(rare.level >= 6, "rares get a level bonus");
});

test("catches: the chance rises as HP falls, is bounded 5-92 %, rares are harder, a fainted creature can't be caught", () => {
  for (const r of ["common", "rare"]) {
    let last = Infinity;
    for (let hp = 0; hp <= 40; hp += 4) {
      const c = catchChance(r, hp, 40);
      assert.ok(c >= 0.05 && c <= 0.92, `${r} ${hp}: ${c}`);
      assert.ok(c <= last, "monotonic");
      last = c;
    }
  }
  assert.ok(catchChance("rare", 10, 40) < catchChance("common", 10, 40));
  assert.equal(catchChance("common", 999, 40), catchChance("common", 40, 40), "HP above max is max");
  assert.deepEqual(rollCatch({ rarity: "common", hp: 0, maxHp: 30 }), { caught: false, chance: 0, fainted: true });
  assert.equal(rollCatch({ rarity: "common", hp: 1, maxHp: 30, roll: () => 0 }).caught, true);
  assert.equal(rollCatch({ rarity: "common", hp: 1, maxHp: 30, roll: () => 9999 }).caught, false);
});

// --- facts over a fake chain ------------------------------------------------------------------------
const LOUPE = new Interface(["function facetAddress(bytes4) view returns (address)"]);
const SEASON = new Interface(["function seasonLoadouts(uint256[] accounts) view returns (uint256[4][])"]);
function fakeChain({ seasons = false, views = {} } = {}) {
  const calls = [];
  const has = (fn) => fn in views;
  return {
    calls,
    has,
    deployed: async (fn) => has(fn),
    diamond: async () => "0x00000000000000000000000000000000000d1a30",
    view: async (fn, args) => views[fn](...args),
    adapter: {
      async rpc(method, [call]) {
        assert.equal(method, "eth_call");
        const sel = call.data.slice(0, 10);
        calls.push(sel);
        if (sel === LOUPE.getFunction("facetAddress").selector) {
          const [want] = LOUPE.decodeFunctionData("facetAddress", call.data);
          return AbiCoder.defaultAbiCoder().encode(["address"], [seasons && want === keccakId("seasonLoadouts(uint256[])").slice(0, 10) ? "0x0000000000000000000000000000000000005ea5" : ZeroAddress]);
        }
        if (sel === SEASON.getFunction("seasonLoadouts").selector) {
          const [accounts] = SEASON.decodeFunctionData("seasonLoadouts", call.data);
          return SEASON.encodeFunctionResult("seasonLoadouts", [accounts.map((a) => [a * 10n, 0n, 0n, a])]);
        }
        throw new Error("unexpected call");
      },
    },
  };
}

test("loadouts: without the season module on the diamond every loadout is {} (and the world plays on)", async () => {
  const chain = fakeChain({ seasons: false });
  const facts = createFacts({ chain, sessions: {}, artifactsDir: null });
  const m = await facts.loadouts([3, 4]);
  assert.deepEqual(m.get(3), {});
  assert.deepEqual(m.get(4), {});
  assert.equal(chain.calls.filter((s) => s === SEASON.getFunction("seasonLoadouts").selector).length, 0, "seasonLoadouts is not called");
  assert.deepEqual((await facts.season(3)).live, false);
});

test("loadouts: one seasonLoadouts call for many accounts once the module is cut in, cached 30 s", async () => {
  let t = 0;
  const chain = fakeChain({ seasons: true });
  const facts = createFacts({ chain, sessions: {}, artifactsDir: null, clock: () => t });
  const m = await facts.loadouts([3, 4, 3, 0]);
  assert.deepEqual(m.get(3), { head: 30, face: 0, back: 0, trail: 3 });
  assert.deepEqual(m.get(4), { head: 40, face: 0, back: 0, trail: 4 });
  const sel = SEASON.getFunction("seasonLoadouts").selector;
  assert.equal(chain.calls.filter((s) => s === sel).length, 1);
  await facts.loadouts([3]);
  assert.equal(chain.calls.filter((s) => s === sel).length, 1, "cached");
  t += 31_000;
  await facts.loadouts([3]);
  assert.equal(chain.calls.filter((s) => s === sel).length, 2, "re-read after 30 s");
  assert.deepEqual(loadoutOf([1n, 2n, 3n, 4n]), { head: 1, face: 2, back: 3, trail: 4 });
});

test("facts: Send Power from rhPoints (or rhPointsOf + rhLevelForXp); standing from rhAccountStanding", async () => {
  const facts = createFacts({
    chain: fakeChain({
      views: {
        rhPoints: async () => ({ points: 5000n, level: 7n, title: "Sender" }),
        rhAccountStanding: async (a) => ({ readOnly: a === 2n || a === 3, permanent: a === 3 }),
      },
    }),
    sessions: {},
  });
  assert.deepEqual(await facts.power(1), { points: 5000, level: 7, title: "Sender" });
  assert.equal(await facts.power(0), null);
  assert.deepEqual(await facts.standing(1), { readOnly: false, banned: false, known: true });
  assert.deepEqual(await facts.standing(3), { readOnly: true, banned: true, known: true });
  const older = createFacts({ chain: fakeChain({ views: { rhPointsOf: async () => 250n, rhLevelForXp: async () => 3n } }), sessions: {} });
  assert.deepEqual(await older.power(1), { points: 250, level: 3, title: "" });
  const broken = createFacts({ chain: fakeChain({ views: { rhAccountStanding: async () => Promise.reject(new Error("down")) } }), sessions: {} });
  assert.deepEqual(await broken.standing(1), { readOnly: false, banned: false, known: false }, "unknown when the chain can't be read (chat stays off)");
});
