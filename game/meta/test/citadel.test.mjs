// The Sendlands' server half (game/meta/citadel.mjs, realm/citadel/SPEC.md "B. Server"): every act checks the
// hero's server-tracked position, level, timing and pack before it pays; graves keep their owner's ten minutes;
// banking sends what today's on-chain caps allow and keeps the rest; a withdrawal is credited once; talents,
// quests (chain steps against Send Power), dailies and the world's diff frames behave; and a `hit` frame passes
// only on the rim, near, under the attacker's max hit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encodeBytes32String } from "ethers";
import { createRealm } from "../realm.mjs";
import { CITADEL_LIMITS, citadelRoute, createCitadel, levelOf, migrateLayout, tierFor, tierLevel } from "../citadel.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { ANCHORS, LAND, SITES, blockedAt, fromLayout1, isPvp, isSafe, regionAt } from "../../public/realm/citadel/geo.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { createPets } from "../pets.mjs";
import { PET, petDamage } from "../../public/js/meta/pets/rules.js";

const CAT = JSON.parse(readFileSync(new URL("../../public/meta/citadel-catalogue.json", import.meta.url), "utf8"));
const REALM_CAT = JSON.parse(readFileSync(new URL("../../public/meta/realm-catalogue.json", import.meta.url), "utf8"));
const ITEM = new Map(CAT.items.map((i) => [i.key, i]));
const DIAMOND = "0x00000000000000000000000000000000000d1a30";
const N1 = SITES.nodes.find((s) => s.id === "hashing-1-hashrock-1");
const N2 = SITES.nodes.find((s) => s.id === "hashing-1-hashrock-2");
const N_T2 = SITES.nodes.find((s) => s.skill === "hashing" && s.tier === 2);
const at = (anchor) => ANCHORS[anchor].at;

function stubChain() {
  const sends = [];
  const receipts = new Map();
  const c = {
    sends,
    receipts,
    deployedOk: true,
    off: new Set(), // functions not cut in
    held: {},
    banked: {},
    allowance: {},
    kinds: {},
    revert: false,
    has: () => true,
    deployed: async (fn) => c.deployedOk && !c.off.has(fn),
    diamond: async () => DIAMOND,
    async view(fn, args = []) {
      if (fn === "realmHeroOf") return { joined: true, cls: 1n, skin: 2n, hairStyle: 1n, hairColor: 3n, name: "Mira" };
      if (fn === "realmLoadoutOf") return [0n, 0n, 0n, 0n, 0n, 0n, 0n];
      if (fn === "realmStatsOf") return [80n, 3n, 3n, 17n, 5n];
      if (fn === "realmOwnedOf") return REALM_CAT.items.map(() => 0n);
      if (fn === "realmMaterialsOf") return REALM_CAT.materials.map(() => 0n);
      if (fn === "realmPlotOf") return [0n, 0n];
      if (fn === "citadelHeldOf") return args[1].map((id) => BigInt(c.held[CAT.items[id - 1].key] ?? 0));
      if (fn === "citadelBankedToday") return BigInt(c.banked[CAT.items[args[1] - 1].key] ?? 0);
      if (fn === "citadelAllowance") return BigInt(c.allowance[CAT.items[args[1] - 1].key] ?? 0);
      if (fn === "citadelType") return { dailyCap: BigInt(CAT.items[args[0] - 1].dailyCap) };
      if (fn === "citadelBatchUsed") return false;
      if (fn === "rhGameKinds") return Object.entries(c.kinds).map(([k, n]) => ({ kind: encodeBytes32String(k), base: 10n, dailyCap: 5n, count: BigInt(n) }));
      throw new Error(`stub has no view ${fn}`);
    },
    async send(fn, args) {
      const hash = `0x${(sends.length + 1).toString(16).padStart(64, "0")}`;
      sends.push({ fn, args, hash });
      if (c.revert) receipts.set(hash, { status: "0x0", logs: [] });
      return hash;
    },
    async receipt(hash) {
      const r = receipts.get(hash);
      if (r === "pending") throw Object.assign(new Error(`${hash} is not mined yet`), { status: 504 });
      return r ?? { status: "0x1", logs: [] };
    },
    eventsOf: (r) => (r?.logs ?? []).map((l) => ({ log: l, ev: l.ev })),
    blocks: {}, // block number -> its time (s)
    blockTime: async (n) => c.blocks[n] ?? null,
  };
  return c;
}

function setup({ random = () => 0.99, looks = null } = {}) {
  const clock = clockAt();
  const st = store(clock);
  const chain = stubChain();
  const sessions = fakeSessions();
  const facts = fakeFacts();
  const pets = createPets({ lookOf: async (a) => looks?.get(a) ?? null, clock });
  const realm = createRealm({ db: st.db, chain, sessions, facts, catalogue: REALM_CAT, pets, clock });
  const cit = createCitadel({ db: st.db, chain, realm, pets, facts, catalogue: CAT, clock, random });
  const m = { citadel: cit, clock, limit: rateLimiter(clock) };
  const done = () => (cit.stop(), st.close());
  return { clock, st, chain, realm, cit, m, done };
}

/** Calls citadelRoute as Send ID `account` (0 = a guest); returns its JSON, or throws its HttpError. */
async function call(m, method, path, account, body, raw) {
  const json = raw ?? (body ? JSON.stringify(body) : "");
  const req = { method, headers: { "content-type": "application/json" }, socket: { remoteAddress: "127.0.0.1" }, async *[Symbol.asyncIterator]() {
    if (json) yield Buffer.from(json);
  } };
  let out;
  const res = { headersSent: false, writeHead() {}, setHeader() {}, end(b) {
    out = JSON.parse(b);
  } };
  const who = account ? { account, readOnly: false } : { account: 0 };
  await citadelRoute(m, req, res, new URL(`http://x${path}`), who);
  return out;
}
const act = (m, a, body) => call(m, "POST", "/api/rh/meta/citadel/act", a, body);
const refused = (status, re) => (e) => e.status === status && (!re || re.test(e.message));
function giveXp(cit, a, skill, level) {
  const h = cit.hero(a);
  h.xp[skill] = CAT.xp[level];
  cit.putHero(a, h);
}
/** A pair of rim tiles 2 apart, both PvP. */
function rimPair() {
  const y = LAND.center[1] - LAND.rimR + 80; // the rim's north (Greed Peaks), inside the edge
  for (let x = LAND.center[0] - 200; x < LAND.center[0] + 200; x++) if (isPvp(x, y) && isPvp(x + 2, y) && !blockedAt(x, y) && !blockedAt(x + 2, y)) return [[x, y], [x + 2, y]];
  throw new Error("no rim pair");
}

test("the shared numbers: levels from the XP table, tiers' levels", () => {
  assert.equal(levelOf(CAT.xp, 0), 1);
  assert.equal(levelOf(CAT.xp, 83), 2);
  assert.equal(levelOf(CAT.xp, 82), 1);
  assert.equal(levelOf(CAT.xp, 13_034_431), 99);
  assert.equal(levelOf(CAT.xp, 1e12), 99);
  assert.deepEqual([1, 2, 3, 10].map(tierLevel), [1, 10, 20, 90]);
  assert.deepEqual([1, 9, 10, 19, 20, 89, 90, 99].map(tierFor), [1, 1, 2, 2, 3, 9, 10, 10]);
});

test("gather: a near, fresh, levelled, unspent node pays once per action time", async () => {
  const { m, cit, clock, done } = setup();
  cit.place(1, N1.x, N1.y + 1);
  const r = await act(m, 1, { act: "gather", node: N1.id, quality: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.xp.hashing, CAT.skills[4].actionXp[0]);
  assert.equal(r.items.hashing_1, 1);
  assert.equal(r.pack.hashing_1, 1);
  assert.equal(r.world.changed, true);
  cit.place(1, N2.x, N2.y);
  await assert.rejects(act(m, 1, { act: "gather", node: N2.id, quality: 1 }), refused(429, /too fast/), "a gather of the same skill needs its action time");
  clock.advance(CAT.skills[4].actionSecs[0] * 1000);
  cit.place(1, N2.x, N2.y);
  const r2 = await act(m, 1, { act: "gather", node: N2.id, quality: 0 });
  assert.equal(r2.xp.hashing, CAT.skills[4].actionXp[0] / 2, "quality 0 pays half");
  cit.place(2, N1.x, N1.y);
  await assert.rejects(act(m, 2, { act: "gather", node: N1.id, quality: 1 }), refused(409, /spent/), "a depleted node waits for everyone");
  cit.place(2, N1.x, N1.y + 5);
  await assert.rejects(act(m, 2, { act: "gather", node: N1.id }), refused(409, /out of reach/));
  cit.place(2, N_T2.x, N_T2.y);
  await assert.rejects(act(m, 2, { act: "gather", node: N_T2.id }), refused(409, /needs Hashing 10/), "a tier 2 node needs level 10");
  giveXp(cit, 2, "hashing", 10);
  assert.equal((await act(m, 2, { act: "gather", node: N_T2.id })).items.hashing_2, 1);
  clock.advance(CITADEL_LIMITS.staleMs + 1);
  await assert.rejects(act(m, 2, { act: "gather", node: N_T2.id }), (e) => e.status === 409 && e.extra.stale === true, "a stale position is no position");
  await assert.rejects(act(m, 0, { act: "gather", node: N1.id }), refused(401), "a guest earns nothing");
  await assert.rejects(act(m, 2, { act: "teleport" }), refused(400));
  done();
});

test("kill: only in the monster's region, a pack at once then one per respawn third, XP split by the damage mix and capped at its xp", async () => {
  const { m, cit, clock, done } = setup();
  const mon = CAT.monsters.find((x) => x.key === "pebble_brute");
  assert.equal(regionAt(N1.x, N1.y), mon.region);
  cit.place(1, N1.x, N1.y);
  await assert.rejects(act(m, 1, { act: "kill", monster: "doubt_slug", x: N1.x, y: N1.y, dmg: { melee: 100 } }), refused(409, /lives there/));
  const noise = cit.W.noise.hashrock;
  const r = await act(m, 1, { act: "kill", monster: mon.key, x: N1.x + 2, y: N1.y, dmg: { melee: 1e9, magic: 1e9, blocked: 1e9 } });
  const total = Object.values(r.xp).reduce((x, y) => x + y, 0);
  assert.ok(total <= mon.xp, `the split (${total}) never passes the monster's ${mon.xp}`);
  assert.equal(r.xp.attack, r.xp.magic);
  assert.equal(r.xp.vitality, Math.floor((r.xp.attack + r.xp.magic + r.xp.defence) / 3));
  assert.equal(r.items[`core_${mon.drop.core}`], mon.drop.coreN);
  assert.ok(Math.abs(cit.W.noise.hashrock - (noise - CAT.rules.noise.perKill)) < 1e-9, "a kill quiets its region");
  // a pack falls together: the rest of a pack's worth counts at once, the next waits for the respawn pace
  for (let i = 1; i < 6; i++) await act(m, 1, { act: "kill", monster: mon.key, x: N1.x, y: N1.y, dmg: { melee: 100 } });
  await assert.rejects(act(m, 1, { act: "kill", monster: mon.key, x: N1.x, y: N1.y, dmg: { melee: 100 } }), refused(429), "another hasn't risen yet");
  clock.advance(Math.ceil((mon.respawnSecs / 3) * 1000));
  cit.place(1, N1.x, N1.y);
  const half = await act(m, 1, { act: "kill", monster: mon.key, x: N1.x, y: N1.y, dmg: { melee: mon.hp / 2 } });
  assert.equal(half.xp.attack, Math.floor(mon.xp * 0.5 * 0.75), "half its HP dealt, half its XP");
  assert.equal(half.xp.magic, undefined);
  clock.advance(mon.respawnSecs * 1000);
  cit.place(1, N1.x - 45, N1.y);
  await assert.rejects(act(m, 1, { act: "kill", monster: mon.key, x: N1.x, y: N1.y, dmg: { melee: 1 } }), refused(409, /too far/));
  done();
});

test("craft: needs the station in reach, the level and the inputs in the pack; the Forge and the Tavern's hearth only by hand", async () => {
  const { m, cit, done } = setup();
  const R = CAT.recipes.find((x) => x.key === "relic_1"); // (a shrine's: the Sage's Garden is one)
  cit.place(1, ...at("garden"));
  await assert.rejects(act(m, 1, { act: "craft", recipe: R.key }), refused(409, /you need/));
  for (const [key, n] of R.inputs) cit.addPack(1, key, n);
  cit.place(1, ...at("vault"));
  await assert.rejects(act(m, 1, { act: "craft", recipe: R.key }), refused(409, /made at a shrine/));
  cit.place(1, ...at("garden"));
  const r = await act(m, 1, { act: "craft", recipe: R.key });
  assert.equal(r.items.relic_1, 1);
  assert.equal(r.pack.spirit_1, undefined, "the inputs are gone");
  assert.equal(r.xp.spirit, R.xp);
  const R2 = CAT.recipes.find((x) => x.station === "shrine" && x.level >= 10);
  await assert.rejects(act(m, 1, { act: "craft", recipe: R2.key }), refused(409, /needs Spirit/));
  // the Forge's recipes and the Tavern's dishes are worked by hand there (the `job` act and its stations)
  const P = CAT.recipes.find((x) => x.key === "pickaxe_1"), D = CAT.recipes.find((x) => x.key === "ration_1");
  for (const [key, n] of [...P.inputs, ...D.inputs]) cit.addPack(1, key, n);
  cit.place(1, ...at("forge"));
  await assert.rejects(act(m, 1, { act: "craft", recipe: P.key }), (e) => e.status === 409 && e.extra.job === "forge" && /by hand/.test(e.message));
  cit.place(1, ...at("vault"));
  await assert.rejects(act(m, 1, { act: "craft", recipe: P.key }), refused(409, /made at a forge/));
  cit.place(1, ...at("tavern"));
  await assert.rejects(act(m, 1, { act: "craft", recipe: D.key }), (e) => e.status === 409 && e.extra.job === "cook");
  assert.equal(cit.packOf(1).hashing_1, P.inputs.find(([k]) => k === "hashing_1")[1], "nothing was made");
  done();
});

test("jobs: a sheet's recipe is forged by hand, bellows to rack in order, fresh and in time, and made on the rack", async () => {
  const { m, cit, clock, done } = setup();
  const { STATION_BY_ID } = await import("../../public/realm/citadel/rooms.js");
  const stand = (id) => cit.place(1, STATION_BY_ID.get(id).x, STATION_BY_ID.get(id).y);
  const work = (id, wait = 3000) => (clock.advance(wait), stand(id), act(m, 1, { act: "work", station: id }));
  const P = CAT.recipes.find((x) => x.key === "pickaxe_1");
  stand("forge:bellows");
  await assert.rejects(act(m, 1, { act: "job", job: "forge", recipe: P.key }), refused(409, /you need/), "the inputs are checked when it's picked");
  await assert.rejects(act(m, 1, { act: "job", job: "forge", recipe: "ration_1" }), refused(400), "a dish isn't forged");
  for (const [key, n] of P.inputs) cit.addPack(1, key, 2 * n);
  cit.place(1, ...at("vault"));
  await assert.rejects(act(m, 1, { act: "job", job: "forge", recipe: P.key }), refused(409, /at the Forge/));
  // a bellows worked before the job was picked doesn't count for it: its run begins after
  await work("forge:bellows");
  stand("forge:bellows");
  const j = await act(m, 1, { act: "job", job: "forge", recipe: P.key });
  assert.deepEqual([j.job.job, j.job.recipe, j.job.n, j.job.step], ["forge", P.key, 1, 0]);
  await work("forge:anvil");
  await work("forge:quench");
  const early = await work("forge:rack");
  assert.equal(early.items.pickaxe_1, undefined, "nothing is made off a run that didn't begin at the bellows");
  assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).job.step, 0);
  await work("forge:bellows");
  await work("forge:bellows"); // (the same station again: still the first step)
  for (let k = 0; k < 3; k++) assert.equal((await work("forge:anvil")).job?.step ?? 2, 2);
  assert.equal((await work("forge:quench")).job.step, 3);
  const r = await work("forge:rack");
  assert.equal(r.job.done, true);
  assert.equal(r.items.pickaxe_1, 1);
  assert.equal(r.xp.forging, P.xp);
  assert.equal(r.pack.hashing_1, 5, "one recipe's inputs went");
  assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).job, null, "the job is done");
  // too slow: a run over JOB_MS goes cold; inputs gone by the rack: nothing made, the reason said
  stand("forge:bellows");
  await act(m, 1, { act: "job", job: "forge", recipe: P.key });
  await work("forge:bellows");
  for (let k = 0; k < 3; k++) await work("forge:anvil", 100_000);
  await work("forge:quench");
  assert.match((await work("forge:rack")).job.error, /too slow/);
  stand("forge:bellows");
  await act(m, 1, { act: "job", job: "forge", recipe: P.key });
  for (const id of ["forge:bellows", "forge:anvil", "forge:quench"]) await work(id);
  cit.q.dropPack.run(1, "core_1");
  const gone = await work("forge:rack");
  assert.match(gone.job.error, /you need/);
  assert.equal(gone.items.pickaxe_1, undefined);
  // the Tavern's hearth cooks a picked dish: the orders, then the hearth
  const D = CAT.recipes.find((x) => x.key === "ration_1");
  for (const [key, n] of D.inputs) cit.addPack(1, key, n);
  stand("tavern:orders");
  await act(m, 1, { act: "job", job: "cook", recipe: D.key });
  await work("tavern:orders");
  const cooked = await work("tavern:hearth");
  assert.equal(cooked.job.done, true);
  assert.equal(cooked.items.ration_1, 2);
  done();
});

test("graves: the owner's for ten minutes, then anyone's, then gone; none inside the walls", async () => {
  const { m, cit, clock, done } = setup();
  cit.addPack(1, "core_1", 3);
  cit.place(1, ...at("flame"));
  const safe = await act(m, 1, { act: "die", x: at("flame")[0], y: at("flame")[1] });
  assert.equal(safe.grave, null);
  assert.equal(safe.pack.core_1, 3, "nothing falls inside the walls");
  cit.place(1, N1.x, N1.y);
  const r = await act(m, 1, { act: "die", x: N1.x, y: N1.y });
  assert.deepEqual(r.grave.items, { core_1: 3 });
  assert.deepEqual(r.pack, {});
  const pub = cit.worldView(0).graves[0];
  assert.equal(pub.items, undefined, "a stranger doesn't see what's inside");
  assert.equal(pub.n, 3);
  cit.place(2, N1.x, N1.y);
  await assert.rejects(act(m, 2, { act: "loot", grave: r.grave.id }), refused(409, /owner/));
  clock.advance(CAT.rules.grave.ownerSecs * 1000);
  cit.place(2, N1.x + 1, N1.y);
  const l = await act(m, 2, { act: "loot", grave: r.grave.id });
  assert.equal(l.pack.core_1, 3, "after ten minutes it's anyone's");
  assert.equal(cit.worldView(0).graves.length, 0, "an emptied grave goes");
  cit.addPack(1, "core_1", 1);
  cit.place(1, N1.x, N1.y);
  const g2 = (await act(m, 1, { act: "die", x: N1.x, y: N1.y })).grave;
  clock.advance((CAT.rules.grave.ownerSecs + CAT.rules.grave.publicSecs) * 1000);
  cit.place(1, N1.x, N1.y);
  await assert.rejects(act(m, 1, { act: "loot", grave: g2.id }), refused(409, /gone/), "after an hour it's gone, even for its owner");
  done();
});

test("the rim: hits pass only near, both on the rim and under the max hit; the killer may loot at once", async () => {
  const { m, cit, realm, clock, done } = setup();
  const [pa, pb] = rimPair();
  const url = new URL("http://x/api/rh/realm?room=citadel");
  const A = fakeSocket();
  const B = fakeSocket();
  await realm.connect(A, reqAs(3), url);
  await realm.connect(B, reqAs(4), url);
  await cit.idle(); // the attacker's max hit is read when they join
  const idA = A.sent[0].id;
  const idB = B.sent[0].id;
  const max = await cit.maxHitOf(3);
  // realm stats atk 3, mag 17 (the stub), level 1 everywhere: (17 + 1.2) × 1.1 × 1.8, rounded up, + 5
  assert.equal(max, Math.ceil((17 + 1.2) * 1.1 * CAT.rules.combat.critMult) + 5);
  const hitsAtB = () => B.sent.filter((f) => f.e === "hit").length;
  A.msg({ e: "move", p: { x: pa[0], z: pa[1] } });
  B.msg({ e: "move", p: { x: pb[0], z: pb[1] } });
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  assert.equal(hitsAtB(), 0, "a position from nowhere (a new socket) holds a moment before it can strike");
  clock.advance(3100);
  A.msg({ e: "move", p: { x: pa[0], z: pa[1] } });
  B.msg({ e: "move", p: { x: pb[0], z: pb[1] } });
  // a teleport is ignored: the last good position stands
  A.msg({ e: "move", p: { x: pa[0] - 120, z: pa[1] } });
  assert.ok(Math.abs(cit.where(3).x - pa[0]) < 1, "a 120 m jump in a frame is refused");
  // lag's give carries over but never builds: twenty frames a second, each 8 m past the cap, get a second's flight and one slack
  let ax = pa[0];
  for (let i = 0; i < 20; i++) clock.advance(50), (ax += 40 * 0.05 + 8), A.msg({ e: "move", p: { x: ax, z: pa[1] } });
  assert.ok(cit.where(3).x - pa[0] <= 40 + 8 + 0.01, `at most 48 m in a second, not ${Math.round(cit.where(3).x - pa[0])}`);
  // back where it stood a moment ago (a fall, the land's rescue): no jump needed
  A.msg({ e: "move", p: { x: pa[0], z: pa[1] } });
  assert.ok(Math.abs(cit.where(3).x - pa[0]) < 1, "back on a spot it stood on");
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  assert.equal(hitsAtB(), 1, "a fair hit on the rim passes");
  clock.advance(200);
  A.msg({ e: "hit", p: { to: idB, dmg: max + 1 } });
  assert.equal(hitsAtB(), 1, "a hit over the attacker's max is dropped");
  cit.place(4, pa[0] + 6, pa[1], idB); // (the server puts them there: a frame may not jump)
  clock.advance(200);
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  assert.equal(hitsAtB(), 1, "out of reach");
  cit.place(3, N1.x, N1.y, idA);
  cit.place(4, N1.x + 1, N1.y, idB);
  clock.advance(200);
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  assert.equal(hitsAtB(), 1, "no PvP off the rim");
  // back on the rim: a hit, then the victim falls with `by`
  cit.place(3, pa[0], pa[1], idA);
  cit.place(4, pb[0], pb[1], idB);
  clock.advance(200);
  A.msg({ e: "hit", p: { to: idB, dmg: 12 } });
  assert.equal(hitsAtB(), 2);
  cit.addPack(4, "core_2", 2);
  const g = (await act(m, 4, { act: "die", x: pb[0], y: pb[1], by: idA })).grave;
  assert.equal(g.killer, 3);
  cit.place(5, ...pb);
  await assert.rejects(act(m, 5, { act: "loot", grave: g.id }), refused(409), "a bystander waits like anyone");
  const l = await act(m, 3, { act: "loot", grave: g.id });
  assert.equal(l.pack.core_2, 2, "the rim killer loots at once");
  assert.ok(Math.hypot(cit.where(4).x - ANCHORS.shrine.at[0], cit.where(4).y - ANCHORS.shrine.at[1]) < 2, "a fallen hero wakes at the Shrine of Return");
  cit.addPack(4, "core_2", 1);
  cit.place(4, ...pb);
  const g2 = (await act(m, 4, { act: "die", x: pb[0], y: pb[1], by: 999 })).grave;
  assert.equal(g2.killer, undefined, "a `by` with no logged hit names nobody");
  done();
});

/** A run through the Vault by hand: the counter, the dial, the box wall, each where it stands, at its pace. */
async function vaultRun(m, cit, clock, a = 1) {
  const { STATION_BY_ID } = await import("../../public/realm/citadel/rooms.js");
  let r;
  for (const id of ["vault:counter", "vault:dial", "vault:shelf"]) {
    clock.advance(3000);
    cit.place(a, STATION_BY_ID.get(id).x, STATION_BY_ID.get(id).y);
    r = await act(m, a, { act: "work", station: id });
  }
  return r;
}

test("bank: the box carried by hand to the box wall banks what the caps allow in one citadelBank call, the rest stays packed; not cut in, the Vault opens soon", async () => {
  const { m, cit, chain, done } = setup();
  cit.addPack(1, "hashing_1", 500);
  cit.addPack(1, "core_1", 3);
  cit.place(1, N1.x, N1.y);
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/bank", 1, {}), refused(409, /at the Vault/));
  cit.place(1, ...at("vault"));
  chain.off.add("citadelBank");
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/bank", 1, {}), refused(503, /opens soon/));
  assert.equal(cit.packOf(1).hashing_1, 500, "the pack stays");
  // (readiness is cached a minute: a fresh citadel for the deployed case)
  const { m: m2, cit: cit2, chain: chain2, clock, done: done2 } = setup();
  cit2.addPack(1, "hashing_1", 500);
  cit2.addPack(1, "core_1", 3);
  chain2.allowance.hashing_1 = 50;
  chain2.banked.core_1 = ITEM.get("core_1").dailyCap - 1;
  cit2.place(1, ...at("vault"));
  const placed = await call(m2, "POST", "/api/rh/meta/citadel/bank", 1, {});
  assert.equal(placed.job.job, "bank");
  assert.deepEqual([placed.banked, chain2.sends.length, placed.pack.hashing_1], [{}, 0, 500], "nothing banks till the box is carried");
  // the dial and the box wall without the counter first bank nothing
  clock.advance(3000);
  const { STATION_BY_ID } = await import("../../public/realm/citadel/rooms.js");
  cit2.place(1, STATION_BY_ID.get("vault:dial").x, STATION_BY_ID.get("vault:dial").y);
  await assert.rejects(act(m2, 1, { act: "work", station: "vault:dial" }), refused(409, /first/));
  const r = await vaultRun(m2, cit2, clock);
  const cap = ITEM.get("hashing_1").dailyCap;
  assert.equal(r.job.done, true);
  assert.deepEqual(r.job.banked, { hashing_1: 50 + cap, core_1: 1 });
  assert.deepEqual(r.job.refused, { hashing_1: 500 - 50 - cap, core_1: 2 });
  assert.deepEqual(r.pack, { hashing_1: 500 - 50 - cap, core_1: 2 }, "what the caps refused stays in the pack");
  assert.equal(chain2.sends.length, 1);
  const [account, ids, amounts, batch] = chain2.sends[0].args;
  assert.equal(chain2.sends[0].fn, "citadelBank");
  assert.equal(account, 1);
  assert.deepEqual(Object.fromEntries(ids.map((id, i) => [CAT.items[id - 1].key, amounts[i]])), { hashing_1: 50 + cap, core_1: 1 });
  assert.match(batch, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(r.job.banking, { hashing_1: 50 + cap, core_1: 1 }, "pending until mined");
  await cit2.idle();
  assert.deepEqual((await call(m2, "GET", "/api/rh/meta/citadel", 1)).banking, {}, "mined: cleared");
  // a chosen amount banks only that; a run with no job banks nothing
  cit2.place(1, ...at("vault"));
  await assert.rejects(act(m2, 1, { act: "job", job: "bank", items: { farming_1: 3 } }), refused(409, /nothing in your pack/));
  await act(m2, 1, { act: "job", job: "bank", items: { hashing_1: 10, nonsense: 4 } });
  assert.deepEqual((await vaultRun(m2, cit2, clock)).job.banked, { hashing_1: 10 });
  assert.equal(cit2.packOf(1).hashing_1, 500 - 50 - cap - 10);
  assert.equal((await vaultRun(m2, cit2, clock)).job, null, "a run with nothing on order says so");
  assert.equal(chain2.sends.length, 2);
  // a reverted bank gives the pack back
  chain2.revert = true;
  chain2.banked.core_1 = 0;
  cit2.place(1, ...at("vault"));
  await call(m2, "POST", "/api/rh/meta/citadel/bank", 1, {});
  const r2 = await vaultRun(m2, cit2, clock);
  assert.equal(r2.pack.core_1, undefined, "off the pack while the chain decides");
  await cit2.idle();
  assert.equal(cit2.packOf(1).core_1, 2, "a reverted bank puts it back");
  done2();
  done();
});

test("withdrawn: a CitadelDeposited from the diamond for this Send ID is credited once per transaction, at the counter, and carried out by hand", async () => {
  const { m, cit, chain, clock, done } = setup();
  const tx = "0x" + "ab".repeat(32);
  const dep = (address, account, amount) => ({ address, ev: { name: "CitadelDeposited", args: { account: BigInt(account), ids: [BigInt(ITEM.get("blade_1").id)], amounts: [BigInt(amount)], holder: DIAMOND }, list: [] } });
  chain.receipts.set(tx, { status: "0x1", logs: [dep(DIAMOND, 1, 2), dep("0x000000000000000000000000000000000000beef", 1, 900)] });
  const r = await call(m, "POST", "/api/rh/meta/citadel/withdrawn", 1, { tx });
  assert.deepEqual(r.items, { blade_1: 2 }, "a look-alike event from another contract counts for nothing");
  assert.deepEqual([r.waiting, r.pack.blade_1], [{ blade_1: 2 }, undefined], "it waits at the counter");
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/withdrawn", 1, { tx }), refused(409), "once per tx");
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/withdrawn", 2, { tx }), refused(409));
  const tx2 = "0x" + "cd".repeat(32);
  chain.receipts.set(tx2, { status: "0x1", logs: [dep(DIAMOND, 2, 5)] });
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/withdrawn", 1, { tx: tx2 }), refused(400), "someone else's withdrawal");
  const tx3 = "0x" + "ef".repeat(32);
  chain.receipts.set(tx3, "pending");
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/withdrawn", 1, { tx: tx3 }), (e) => e.status === 504);
  chain.receipts.set(tx3, { status: "0x1", logs: [dep(DIAMOND, 1, 1)] });
  assert.equal((await call(m, "POST", "/api/rh/meta/citadel/withdrawn", 1, { tx: tx3 })).waiting.blade_1, 3, "not mined yet: it may be asked again");
  assert.deepEqual((await call(m, "GET", "/api/rh/meta/citadel", 1)).counter, { blade_1: 3 });
  // the withdraw job (or any run through the Vault) brings it out at the box wall, into the pack
  cit.place(1, N1.x, N1.y);
  await assert.rejects(act(m, 1, { act: "job", job: "withdraw" }), refused(409, /at the Vault/));
  cit.place(1, ...at("vault"));
  await act(m, 1, { act: "job", job: "withdraw" });
  const out = await vaultRun(m, cit, clock);
  assert.deepEqual([out.job.done, out.job.carried, out.carried, out.pack.blade_1], [true, { blade_1: 3 }, { blade_1: 3 }, 3]);
  assert.deepEqual((await call(m, "GET", "/api/rh/meta/citadel", 1)).counter, {});
  assert.equal((await vaultRun(m, cit, clock)).carried, undefined, "carried out once");
  await assert.rejects(act(m, 1, { act: "job", job: "withdraw" }), refused(409, /nothing waits/));
  assert.equal(cit.packOf(1).blade_1, 3);
  done();
});

test("talents: a point per ten levels, each costs its rank and needs the rank below; a respec costs at the guild", async () => {
  const { m, cit, done } = setup();
  const T = (skill, talent) => call(m, "POST", "/api/rh/meta/citadel/talent", 1, { skill, talent });
  await assert.rejects(T("hashing", "steady"), refused(409, /costs 1 talent point/));
  giveXp(cit, 1, "hashing", 10);
  const r = await T("hashing", "steady");
  assert.deepEqual(r.talents.hashing, ["steady"]);
  assert.deepEqual(r.talentPoints.hashing, { have: 1, spent: 1 });
  await assert.rejects(T("hashing", "lucky"), refused(409, /costs 2/));
  await assert.rejects(T("hashing", "steady"), refused(409, /have that/));
  giveXp(cit, 1, "hashing", 30);
  assert.deepEqual((await T("hashing", "lucky")).talentPoints.hashing, { have: 3, spent: 3 });
  giveXp(cit, 1, "hashing", 99);
  await assert.rejects(T("hashing", "fast"), refused(409, /Shared Work first/), "rank 2 needs its branch's rank 1");
  await assert.rejects(T("hashing", "nope"), refused(400));
  const R = (skill) => call(m, "POST", "/api/rh/meta/citadel/respec", 1, { skill });
  cit.place(1, ...at("vault"));
  await assert.rejects(R("hashing"), refused(409, /Hashing Guild/));
  cit.place(1, ...at("tutor_hashing"));
  await assert.rejects(R("hashing"), refused(409, /costs 5/));
  cit.addPack(1, "core_3", 6);
  const rs = await R("hashing");
  assert.deepEqual(rs.talents.hashing, []);
  assert.equal(rs.pack.core_3, 1, `a respec costs ${CAT.rules.respecCost}`);
  done();
});

test("quests: steps advance from the acts in order, then pay XP, items and points and queue the chain's record", async () => {
  const { m, cit, chain, clock, done } = setup();
  await assert.rejects(act(m, 1, { act: "quest", quest: "patience", start: true }), refused(409, /The Flame Within first/));
  const s = await act(m, 1, { act: "quest", quest: "flame", start: true });
  assert.deepEqual(s.quest.flame, { step: 0, counts: [0, 0, 0], done: false, at: clock() });
  await assert.rejects(act(m, 1, { act: "quest", quest: "flame", start: true }), refused(409, /already/));
  cit.place(1, ...at("vault"));
  await assert.rejects(act(m, 1, { act: "talk", npc: "The Sage" }), refused(409, /too far/));
  cit.place(1, ...at("garden"));
  assert.equal((await act(m, 1, { act: "talk", npc: "The Sage" })).quest.flame.step, 1);
  await assert.rejects(act(m, 1, { act: "learn", lesson: "spirit.1", answers: [1, 0] }), (e) => e.status === 409 && e.extra.wrong.join() === "0");
  const quiz = CAT.lessons.spirit[0].quiz.map((x) => x[2]);
  assert.equal((await act(m, 1, { act: "learn", lesson: "spirit.1", answers: quiz })).quest.flame.step, 2);
  cit.place(1, ...at("garden"));
  const r = await act(m, 1, { act: "meditate", site: "citadel-shrine", quality: 1 });
  assert.equal(r.quest.flame.done, true);
  assert.equal(r.xp.spirit, CAT.skills[12].actionXp[0] + 200, "the meditation's XP and the quest's");
  assert.equal(r.pack.citadel_writ, 1);
  assert.equal(r.pack.ration_1, 5);
  const me = await call(m, "GET", "/api/rh/meta/citadel", 1);
  assert.equal(me.me.points, 1);
  assert.equal(me.quests.flame.done, true);
  await assert.rejects(act(m, 1, { act: "quest", quest: "flame", start: true }), refused(409, /done this quest/));
  assert.ok((await act(m, 1, { act: "quest", quest: "patience", start: true })).quest.patience, "the next main quest opens");
  // the chain's record, one transaction per 30 s: the quest first, then the XP
  assert.equal(await cit.syncOne(1), true);
  assert.equal(chain.sends.at(-1).fn, "citadelQuest");
  assert.deepEqual(chain.sends.at(-1).args, [1, 1]);
  assert.equal(await cit.syncOne(1), false, "30 s between a Send ID's transactions");
  clock.advance(CITADEL_LIMITS.syncEveryMs);
  await cit.syncOne(1);
  const [account, skills, xp] = chain.sends.at(-1).args;
  assert.equal(chain.sends.at(-1).fn, "citadelRecordXp");
  assert.equal(account, 1);
  assert.deepEqual(skills, [12]);
  assert.deepEqual(xp, [CAT.skills[12].actionXp[0] + 200]);
  clock.advance(CITADEL_LIMITS.syncEveryMs);
  assert.equal(await cit.syncOne(1), false, "nothing more to record");
  done();
});

test("dailies reset at 00:00 UTC; a chain step counts the Send Power earned since the quest began", async () => {
  const { m, cit, chain, clock, done } = setup();
  await act(m, 1, { act: "quest", quest: "daily_breath", start: true });
  cit.place(1, ...at("garden"));
  assert.equal((await act(m, 1, { act: "meditate", site: "garden", quality: 1 })).quest.daily_breath.done, true);
  await assert.rejects(act(m, 1, { act: "quest", quest: "daily_breath", start: true }), refused(409, /tomorrow|midnight/));
  clock.advance(86_400_000);
  assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).quests.daily_breath, undefined, "a new day: the daily is open again");
  await act(m, 1, { act: "quest", quest: "daily_breath", start: true });
  clock.advance(86_400_000);
  assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).quests.daily_breath, undefined, "an unfinished daily resets too");
  // chain step: dressing a Sendling on the practice chain (the pat is retired: SENDLINGSTATS.md "Frenship")
  chain.kinds["game.wardrobe.equip"] = 2;
  await act(m, 1, { act: "quest", quest: "real_kindness", start: true });
  assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).quests.real_kindness.done, false, "the two put-ons before it began don't count");
  chain.kinds["game.wardrobe.equip"] = 3;
  clock.advance(CITADEL_LIMITS.kindsMs);
  const me = await call(m, "GET", "/api/rh/meta/citadel", 1);
  assert.equal(me.quests.real_kindness.done, true);
  assert.equal(me.xp.spirit, CAT.skills[12].actionXp[0] + 150 + 800);
  done();
});

test("the world: changes go to room citadel as diffs, at most twice a second; Noise rises by the hour", async () => {
  const { m, cit, realm, clock, done } = setup();
  const W = fakeSocket();
  await realm.connect(W, reqAs(9), new URL("http://x/api/rh/realm?room=citadel"));
  const frames = () => W.sent.filter((f) => f.e === "world");
  cit.place(1, N1.x, N1.y);
  await act(m, 1, { act: "gather", node: N1.id, quality: 1 });
  assert.equal(frames().length, 1);
  assert.deepEqual(Object.keys(frames()[0].p), ["nodes"]);
  assert.deepEqual(Object.keys(frames()[0].p.nodes), [N1.id]);
  clock.advance(100);
  cit.place(2, N2.x, N2.y);
  await act(m, 2, { act: "gather", node: N2.id, quality: 1 });
  assert.equal(frames().length, 1, "a second change inside 500 ms waits");
  clock.advance(CITADEL_LIMITS.worldEveryMs);
  cit.flushWorld();
  assert.equal(frames().length, 2);
  assert.deepEqual(Object.keys(frames()[1].p.nodes), [N2.id], "only what changed");
  const before = cit.W.noise.void;
  cit.tick();
  clock.advance(3_600_000);
  cit.tick();
  assert.ok(Math.abs(cit.W.noise.void - (before + CAT.rules.noise.risePerHour)) < 1e-9);
  assert.equal(frames().at(-1).p.noise.void, Math.round((before + 4) * 100) / 100);
  const all = await call(m, "GET", "/api/rh/meta/citadel/world", 0);
  assert.deepEqual(all.nodes, {}, "an hour on, every node has regrown");
  assert.ok(all.noise.void > 0 && Array.isArray(all.graves) && Array.isArray(all.structures));
  done();
});

test("limits: six acts a second (twelve at once), a full pack refuses new stacks, bodies of 16 KB at most", async () => {
  const { m, cit, done } = setup();
  cit.place(1, ...at("garden"));
  let n = 0;
  for (let i = 0; i < 13; i++) {
    try {
      await act(m, 1, { act: "talk", npc: "The Sage" });
      n++;
    } catch (e) {
      assert.equal(e.status, 429);
    }
  }
  assert.equal(n, CITADEL_LIMITS.actBurst);
  const keys = CAT.items.filter((i) => i.kind === "material" && !i.key.startsWith("hashing")).slice(0, CAT.rules.pack.slots).map((i) => i.key);
  for (const k of keys) cit.addPack(2, k, 1);
  cit.place(2, N1.x, N1.y);
  await assert.rejects(act(m, 2, { act: "gather", node: N1.id }), refused(409, /pack is full/));
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/save", 3, null, JSON.stringify({ save: { prefs: "x".repeat(17 * 1024) } })), (e) => e.status === 413);
  await assert.rejects(call(m, "POST", "/api/rh/meta/citadel/save", 3, { save: { waypoints: Array.from({ length: 300 }, () => ({ x: 1, y: 2, name: "a long name for a waypoint" })) } }), (e) => e.status === 413);
  const s = await call(m, "POST", "/api/rh/meta/citadel/save", 3, { save: { x: 9999, y: -5, hp: 40.7, prefs: { music: 0.5 }, talents: { cheat: 1 } } });
  assert.deepEqual(s.save, { v: 1, x: LAND.size[0], y: 0, hp: 40, mana: 0, prefs: { music: 0.5 }, waypoints: [] }, "talents never come from a save");
  done();
});

test("GET: a guest reads the world and rules, a hero its holdings and graves; the legends rank by level, points and worth", async () => {
  const { m, cit, chain, done } = setup();
  const g = await call(m, "GET", "/api/rh/meta/citadel", 0);
  assert.equal(g.me.guest, true);
  assert.equal(g.rules.pack.slots, 28);
  assert.ok(g.world.noise.meadows >= 0);
  chain.held = { blade_3: 1, hashing_1: 10 };
  giveXp(cit, 1, "attack", 40);
  giveXp(cit, 2, "attack", 20);
  const me = await call(m, "GET", "/api/rh/meta/citadel", 1);
  assert.deepEqual(me.held, { blade_3: 1, hashing_1: 10 });
  assert.equal(me.levels.attack, 40);
  assert.equal(me.module.vault, true);
  assert.ok(isSafe(...at("vault")) && !isSafe(N1.x, N1.y));
  const L = await call(m, "GET", "/api/rh/meta/citadel/legends", 0);
  assert.deepEqual(L.level.map((r) => r.account), [1, 2]);
  assert.equal(L.level[0].name, "@player1");
  assert.equal(L.worth[0].value, ITEM.get("blade_3").value + 10 * ITEM.get("hashing_1").value);
  done();
});

test("the world's acts: a campfire outside the walls, a lit beacon after its wave, a crop others water, a waystone's road", async () => {
  const { m, cit, clock, done } = setup();
  cit.addPack(1, "farming_1", 10);
  cit.place(1, ...at("flame"));
  await assert.rejects(act(m, 1, { act: "build", kind: "campfire" }), refused(409, /walls/));
  cit.place(1, N1.x + 1, N1.y + 1);
  const f = await act(m, 1, { act: "build", kind: "campfire" });
  assert.equal(f.world.changed, true);
  assert.equal(cit.worldView().structures[0].kind, "campfire");
  // a beacon: light, hold through the wave with three kills in its region, then it's yours
  const b = SITES.beacons.find((x) => x.region === "hashrock");
  const mon = CAT.monsters.find((x) => x.key === "pebble_brute");
  cit.place(1, b.x, b.y);
  await act(m, 1, { act: "light", beacon: b.id });
  for (let i = 0; i < 3; i++) {
    clock.advance(mon.respawnSecs * 1000);
    cit.place(1, b.x, b.y);
    await act(m, 1, { act: "kill", monster: mon.key, x: b.x, y: b.y, dmg: { melee: mon.hp } });
  }
  cit.place(1, b.x + 30, b.y); // (won from where the wave was fought: realm/citadel/world.js lets you roam 32 m)
  const lit = await act(m, 1, { act: "light", beacon: b.id, done: true });
  assert.equal(lit.beacon.account, 1);
  assert.equal(cit.worldView().beacons[b.id].name, "@player1");
  // a crop: planted by one, watered by others (once each, three at most), harvested ripe
  const plot = SITES.plots[0];
  cit.place(1, plot.x + 1, plot.y + 1);
  await act(m, 1, { act: "plant", plot: plot.id, item: "farming_1" });
  await assert.rejects(act(m, 1, { act: "build", kind: "water", site: plot.id }), refused(409, /someone else's/));
  cit.place(2, plot.x, plot.y);
  await act(m, 2, { act: "build", kind: "water", site: plot.id });
  await assert.rejects(act(m, 2, { act: "build", kind: "water", site: plot.id }), refused(409, /had its water/));
  await assert.rejects(act(m, 1, { act: "harvest", plot: plot.id }), refused(409, /not ripe/));
  clock.advance(30 * 60_000 * 0.9);
  cit.place(1, plot.x + 1, plot.y + 1);
  const h = await act(m, 1, { act: "harvest", plot: plot.id });
  assert.ok(h.items.farming_1 >= 3 && h.items.farming_1 <= 5);
  // waystones: lit at their site, travel between two you've lit
  const ws = SITES.waystones.find((x) => x.region === "hashrock");
  cit.addPack(1, "bridging_1", 3);
  cit.place(1, ws.x, ws.y);
  await act(m, 1, { act: "build", kind: "waystone" });
  const t = await act(m, 1, { act: "travel", waystone: "citadel-waystone" });
  assert.deepEqual(t.to, { id: "citadel-waystone", x: SITES.waystones[0].x, y: SITES.waystones[0].y });
  assert.ok(cit.fresh(1) && isSafe(cit.fresh(1).x, cit.fresh(1).y), "the server moves you with the waystone");
  done();
});

test("the review's fixes: kills within reach of your levels, a boss only by its lair, one plot a hero, bound items never fall", async () => {
  const { m, cit, done } = setup();
  // a level-1 hero can't claim a Void Edge wraith
  const v = SITES.nodes.find((n) => n.region === "void");
  cit.place(1, v.x, v.y);
  await assert.rejects(act(m, 1, { act: "kill", monster: "doubt_wraith", x: v.x, y: v.y, dmg: { melee: 10 } }), refused(409, /beyond you/));
  // the Meadows' boss falls by its lair (the region's farthest camp), nowhere else
  const camps = SITES.camps.filter((c) => c.region === "meadows").sort((p, q) => Math.hypot(q.x - 160, q.y - 160) - Math.hypot(p.x - 160, p.y - 160));
  const lair = camps[0], away = SITES.nodes.filter((n) => n.region === "meadows").sort((p, q) => Math.hypot(q.x - lair.x, q.y - lair.y) - Math.hypot(p.x - lair.x, p.y - lair.y))[0];
  cit.place(1, away.x, away.y);
  await assert.rejects(act(m, 1, { act: "kill", monster: "the_impatient", x: away.x, y: away.y, dmg: { melee: 10 } }), refused(409, /doesn't walk here/));
  cit.place(1, lair.x + 2, lair.y);
  assert.ok((await act(m, 1, { act: "kill", monster: "the_impatient", x: lair.x + 2, y: lair.y, dmg: { melee: 100 } })).ok);
  // one plot a hero
  const [p1, p2] = SITES.plots;
  cit.place(2, p1.x + 2, p1.y + 2);
  await act(m, 2, { act: "plant", plot: p1.id });
  cit.place(2, p2.x + 2, p2.y + 2);
  await assert.rejects(act(m, 2, { act: "plant", plot: p2.id }), refused(409, /tend a plot already/));
  // a bound item stays with its hero when the pack falls
  cit.addPack(3, "citadel_writ", 1);
  cit.addPack(3, "core_1", 2);
  cit.place(3, v.x, v.y);
  const r = await act(m, 3, { act: "die", x: v.x, y: v.y });
  assert.deepEqual(r.grave.items ?? r.grave.n, r.grave.items ? { core_1: 2 } : 1, "only the tradeable falls");
  assert.equal(r.pack.citadel_writ, 1, "the Citadel Writ stays in the pack");
  done();
});

test("layout 2: saves, waypoints, graves and structures from the 320 m land move once to the 8.8 km one", () => {
  const clock = clockAt();
  const st = store(clock);
  const db = st.db;
  // a layout-1 store: the tables, then a save on the plaza, a waypoint and a grave out in the land, a campfire
  createCitadel({ db, chain: stubChain(), realm: null, facts: fakeFacts(), catalogue: CAT, clock }).stop();
  db.prepare("DELETE FROM citadel_world WHERE k = 'layout'").run();
  db.prepare("INSERT INTO citadel_saves (account, save, at) VALUES (?,?,?)").run(7, JSON.stringify({ v: 1, x: 160, y: 169, hp: 9, waypoints: [{ x: 230, y: 150, name: "pool" }] }), 1);
  db.prepare("INSERT INTO citadel_graves (id, account, name, x, y, items, killer, at, public_at, until) VALUES (?,?,?,?,?,?,?,?,?,?)").run("g1", 7, "a", 100, 40, "[]", null, 1, 2, 9e15);
  db.prepare("INSERT INTO citadel_world (k, v) VALUES ('structures', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(JSON.stringify([{ id: "campfire-7", kind: "campfire", x: 200, y: 200, until: 9e15 }]));
  assert.equal(migrateLayout(db), true);
  const s = JSON.parse(db.prepare("SELECT save FROM citadel_saves WHERE account = 7").get().save);
  assert.deepEqual([s.x, s.y], fromLayout1(160, 169), "inside the old walls: the town's scale");
  assert.deepEqual([s.x, s.y], [LAND.center[0], LAND.center[1] + 9 * 5.4]);
  assert.deepEqual([s.waypoints[0].x, s.waypoints[0].y], fromLayout1(230, 150), "outside: the land's");
  assert.equal(s.hp, 9);
  const g = db.prepare("SELECT x, y FROM citadel_graves WHERE id = 'g1'").get();
  assert.deepEqual([g.x, g.y], fromLayout1(100, 40));
  const built = JSON.parse(db.prepare("SELECT v FROM citadel_world WHERE k = 'structures'").get().v);
  assert.deepEqual([built[0].x, built[0].y], fromLayout1(200, 200));
  assert.equal(migrateLayout(db), false, "once only");
  assert.deepEqual(JSON.parse(db.prepare("SELECT save FROM citadel_saves WHERE account = 7").get().save).x, s.x);
  // a first-land save written after the move (an old tab, a rolled-back server) moves at the next boot; a built
  // shrine stands on its site's new spot; the rest stay
  const shrine = SITES.shrines.find((x) => x.region !== "citadel");
  db.prepare("INSERT INTO citadel_saves (account, save, at) VALUES (?,?,?)").run(8, JSON.stringify({ v: 1, x: 183, y: 168, hp: 5 }), 2);
  db.prepare("UPDATE citadel_world SET v = ? WHERE k = 'structures'").run(JSON.stringify([...built, { id: `shrine:${shrine.id}`, kind: "shrine", site: shrine.id, x: 12, y: 300, until: 9e15 }]));
  assert.equal(migrateLayout(db), true);
  const s8 = JSON.parse(db.prepare("SELECT save FROM citadel_saves WHERE account = 8").get().save);
  assert.deepEqual([s8.x, s8.y], [LAND.center[0] + 23 * 5.4, LAND.center[1] + 8 * 5.4], "inside the old octagon's corner: still the town");
  assert.equal(JSON.parse(db.prepare("SELECT save FROM citadel_saves WHERE account = 7").get().save).x, s.x);
  const built2 = JSON.parse(db.prepare("SELECT v FROM citadel_world WHERE k = 'structures'").get().v);
  assert.deepEqual([built2[0].x, built2[0].y], [built[0].x, built[0].y]);
  assert.deepEqual([built2[1].x, built2[1].y], [shrine.x, shrine.y]);
  // and an old tab's save, posted before its refresh, arrives in the new land
  const cit = createCitadel({ db, chain: stubChain(), realm: null, facts: fakeFacts(), catalogue: CAT, clock });
  const sv = cit.save(9, { x: 160, y: 169, waypoints: [{ x: 230, y: 150, name: "pool" }] }).save;
  assert.deepEqual([sv.x, sv.y], fromLayout1(160, 169));
  assert.deepEqual([sv.waypoints[0].x, sv.waypoints[0].y], fromLayout1(230, 150));
  assert.deepEqual([cit.save(9, { x: 4000, y: 4100 }).save.x, cit.save(9, { x: 4000, y: 4100 }).save.y], [4000, 4100], "a new-land spot stays put");
  cit.stop();
  st.close();
});

test("rooms: a loop's stations are worked in 3D where they stand, at their pace and in their order; inside counts as at the building", async () => {
  const { m, cit, clock, done } = setup();
  const { STATION_BY_ID, ROOM_BY_ID, SERVED, POST_KEEPERS, atAnchor, roomAt } = await import("../../public/realm/citadel/rooms.js");
  const st = (id) => STATION_BY_ID.get(id);
  const stand = (id, dx = 0) => cit.place(1, st(id).x + dx, st(id).y);
  const work = (station, dx = 0) => (stand(station, dx), act(m, 1, { act: "work", station })); // (where it stands, fresh)
  await act(m, 1, { act: "quest", quest: "daily_forge", start: true });
  // too far, an unknown station, out of order
  await assert.rejects(work("forge:bellows", 6), refused(409, /too far/));
  await assert.rejects(act(m, 1, { act: "work", station: "forge:nothing" }), refused(400));
  stand("forge:anvil");
  await assert.rejects(work("forge:anvil"), refused(409, /bellows first/));
  // the bellows three times, at its pace
  stand("forge:bellows");
  await work("forge:bellows");
  await assert.rejects(work("forge:bellows"), refused(429));
  for (let k = 0; k < 2; k++) { clock.advance(2000); await work("forge:bellows"); }
  stand("forge:anvil");
  for (let k = 0; k < 5; k++) { clock.advance(2000); await work("forge:anvil"); }
  stand("forge:quench");
  clock.advance(3000);
  await work("forge:quench");
  stand("forge:rack");
  clock.advance(3000);
  const r = await work("forge:rack");
  assert.equal(r.quest.daily_forge.done, true);
  assert.equal(cit.hero(1).xp.forging, 600);
  // a carry goes stale: the dial needs the counter within two minutes
  await act(m, 1, { act: "quest", quest: "daily_vault", start: true });
  stand("vault:counter");
  await work("vault:counter");
  clock.advance(121_000);
  stand("vault:dial");
  await assert.rejects(work("vault:dial"), refused(409, /first/));
  // the trial: through its arches in order, each no quicker than its lane can be run, the bell no sooner than the
  // whole run can be done (gate to bell, on the server's clock), no later than its limit
  await act(m, 1, { act: "quest", quest: "daily_legends", start: true });
  await work("legends:start");
  clock.advance(5000);
  await assert.rejects(work("legends:finish"), refused(409, /first/), "the bell only after the arches");
  await assert.rejects(work("legends:arch2"), refused(409, /first/), "the arches in their order");
  await work("legends:start");
  clock.advance(1000);
  await assert.rejects(work("legends:arch1"), refused(409, /too quick/), "a lane no quicker than it can be run");
  clock.advance(1000);
  await work("legends:arch1");
  clock.advance(2400);
  await work("legends:arch2");
  clock.advance(2300);
  await work("legends:arch3");
  clock.advance(1400);
  await assert.rejects(work("legends:finish"), refused(409, /too quick/), "8.1 s gate to bell: under the trial's floor");
  clock.advance(4000);
  const bell = await work("legends:finish");
  assert.equal(bell.quest.daily_legends.done, true);
  assert.equal(bell.trial.ms, 12_100, "the run timed gate to bell");
  // three different guilds' drills; one guild twice counts once
  await act(m, 1, { act: "quest", quest: "daily_guilds", start: true });
  for (const [g, n] of [["attack", 1], ["attack", 1], ["magic", 2], ["warding", 3]]) {
    stand(`guild_${g}:drill`);
    clock.advance(5000);
    await work(`guild_${g}:drill`);
    assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).quests.daily_guilds.counts[0], n);
  }
  // inside the Vault is at the Vault (its keeper's ear, the bank), and the keeper's talk counts there
  const V = ROOM_BY_ID.get("vault");
  assert.equal(atAnchor("vault", ...V.keeper.at), true);
  assert.equal(atAnchor("tutor_forging", ...SERVED.get("tutor_forging")), true, "the Forging Guild serves (and respecs) in the Forge");
  assert.equal(atAnchor("tutor_attack", ...SERVED.get("tutor_attack")), true, "a guild master in its workshop");
  cit.place(1, ...V.keeper.at);
  assert.equal((await act(m, 1, { act: "talk", npc: "Vault Keeper" })).npc, "Vault Keeper");
  // every trading post's cellar has its keeper, inside it
  for (const p of SITES.posts) {
    const R = ROOM_BY_ID.get(p.id);
    assert.equal(R.keeper?.npc, POST_KEEPERS[p.id], `${p.id}'s keeper`);
    assert.equal(roomAt(...R.keeper.at)?.id, p.id);
  }
  done();
});

test("hands on: the Exchange's order goes out on the lot's drop; a haggle wins change back on its stall's next barter; the trial's time ranks the board; a drill teaches a lesson", async () => {
  const { m, cit, chain, clock, done } = setup();
  const { HAGGLE, STATION_BY_ID, haggleTaps } = await import("../../public/realm/citadel/rooms.js");
  const stand = (id, a = 1) => cit.place(a, STATION_BY_ID.get(id).x, STATION_BY_ID.get(id).y);
  const work = (id, extra = {}, wait = 5000, a = 1) => (clock.advance(wait), stand(id, a), act(m, a, { act: "work", station: id, ...extra }));
  // the Exchange: its sheet prepares the order; the lot set down on the buyers' counter sends it (the hero's wallet signs)
  chain.held = { blade_1: 2 };
  stand("exchange:lot");
  await assert.rejects(act(m, 1, { act: "job", job: "exchange", order: { do: "list", item: "blade_1", n: 3, price: "1000" } }), refused(409, /holds 2/));
  await assert.rejects(act(m, 1, { act: "job", job: "exchange", order: { do: "list", item: "blade_1", n: 1, price: "-5" } }), refused(400));
  await assert.rejects(act(m, 1, { act: "job", job: "exchange", order: { do: "steal" } }), refused(400));
  const o = await act(m, 1, { act: "job", job: "exchange", order: { do: "list", item: "blade_1", n: 2, price: "25000000000000000000" } });
  assert.deepEqual(o.job.order, { do: "list", item: "blade_1", id: ITEM.get("blade_1").id, n: 2, price: "25000000000000000000" });
  await assert.rejects(work("exchange:drop"), refused(409, /first/));
  assert.equal((await work("exchange:lot")).job.step, 1);
  const dropped = await work("exchange:drop");
  assert.deepEqual([dropped.job.done, dropped.job.order.do, dropped.job.order.n], [true, "list", 2]);
  // Barter Row: the chain's barter is at the list price, no change. A haggle at a stall is begun on the server (its
  // seed) and scored by the server's replay of its taps; it wins back its share of what was given over the price on a
  // barter at that shop mined after it (the block's own time), once; nothing else claims a trade
  const tx = (k) => "0x" + k.repeat(64);
  const deal = (account, shop, given, taken, address = DIAMOND) => ({ address, ev: { name: "CitadelBartered", args: { account: BigInt(account), shop: BigInt(shop), given: BigInt(given), taken: BigInt(taken) }, list: [] } });
  let block = 100;
  const mined = (k, logs, at = clock()) => { const n = ++block; chain.blocks[n] = Math.floor(at / 1000); chain.receipts.set(tx(k), { status: "0x1", blockNumber: `0x${n.toString(16)}`, logs }); };
  const bartered = (k) => act(m, 1, { act: "bartered", tx: tx(k) });
  const haggle = async (stall, miss = false) => {
    const id = `barter:${stall}`;
    clock.advance(5000);
    stand(id);
    const { begun } = await act(m, 1, { act: "haggle", station: id });
    const taps = haggleTaps(begun.seed);
    clock.advance(Math.ceil(taps[2] * 1000) + 100);
    stand(id);
    return act(m, 1, { act: "work", station: id, taps: miss ? [0.01, ...taps] : taps });
  };
  const unit = ITEM.get(HAGGLE.change).value;
  mined("1", [deal(1, 1, 120, 60)]);
  assert.deepEqual([(await bartered("1")).barter.change, (await bartered("1")).barter.haggled], [{}, null], "no haggle: no change, and nothing claimed");
  stand("barter:provisioner");
  await assert.rejects(act(m, 1, { act: "work", station: "barter:provisioner", taps: [1, 2, 3] }), refused(409, /from the start/), "a haggle begins on the server");
  clock.advance(5000);
  stand("barter:provisioner");
  const b0 = await act(m, 1, { act: "haggle", station: "barter:provisioner" });
  await assert.rejects(act(m, 1, { act: "work", station: "barter:provisioner", taps: haggleTaps(b0.begun.seed) }), refused(409, /quicker/), "taps past the time since it began");
  clock.advance(8000);
  stand("barter:provisioner");
  await assert.rejects(act(m, 1, { act: "work", station: "barter:provisioner", taps: [0.01, 0.02, 0.03] }), refused(409, /level/), "a scale never stopped level");
  const h1 = await haggle("provisioner", true);
  assert.equal(h1.haggle.quality, 0.9, "the server's own score: three rounds dead level, one miss");
  assert.deepEqual((await bartered("1")).barter.change, {}, "a barter mined before the haggle wins nothing");
  mined("2", [deal(1, 2, 120, 60)]);
  assert.deepEqual((await bartered("2")).barter.change, {}, "another shop's barter: the haggle waits");
  mined("3", [deal(1, 1, 120, 60), deal(1, 1, 99_999, 1, "0x000000000000000000000000000000000000beef")]);
  const won = await bartered("3");
  const marks = Math.floor((60 * 0.9) / unit);
  assert.deepEqual([won.barter.change, won.items[HAGGLE.change], won.barter.paid], [{ [HAGGLE.change]: marks }, marks, 120 - marks * unit]);
  await assert.rejects(bartered("3"), refused(409, /settled/), "once per tx");
  mined("4", [deal(1, 1, 120, 60)]);
  assert.deepEqual((await bartered("4")).barter.change, {}, "one haggle, one barter");
  assert.equal((await haggle("provisioner")).haggle.quality, 1);
  mined("5", [deal(1, 1, 73, 60)]);
  assert.equal((await bartered("5")).barter.paid, 63, "never under the price: whole Marks of the 13 over");
  mined("6", [deal(2, 1, 120, 60)]);
  await assert.rejects(bartered("6"), refused(400), "someone else's trade");
  chain.receipts.set(tx("8"), { status: "0x1", blockNumber: "0x999", logs: [deal(1, 1, 120, 60)] });
  await assert.rejects(bartered("8"), refused(503), "a block whose time can't be read: ask again later");
  await haggle("curio");
  clock.advance(HAGGLE.ms + HAGGLE.skewMs + 1000);
  mined("7", [deal(1, 4, 120, 60)]);
  assert.deepEqual((await bartered("7")).barter.change, {}, "a haggle goes stale");
  // the receipt is read before the hero's turn: a slow one holds up none of its other acts
  let release;
  chain.receipts.set(tx("9"), new Promise((ok) => (release = ok)));
  const slow = bartered("9");
  stand("barter:curio");
  assert.equal((await act(m, 1, { act: "job", job: null })).job, null, "another act goes through meanwhile");
  chain.blocks[999_999] = Math.floor(clock() / 1000);
  release({ status: "0x1", blockNumber: 999_999, logs: [deal(1, 4, 120, 60)] });
  assert.deepEqual((await slow).barter.change, {});
  // the trial: the server times gate to bell through its arches; each hero's best run ranks the board, fastest first
  const trial = async (secs, a = 1) => {
    await work("legends:start", {}, 5000, a);
    for (const id of ["legends:arch1", "legends:arch2", "legends:arch3"]) await work(id, {}, 2500, a);
    return work("legends:finish", {}, secs * 1000 - 7500, a);
  };
  assert.deepEqual((await trial(20)).trial, { ms: 20_000, best: 20_000, record: true });
  assert.deepEqual((await trial(30)).trial, { ms: 30_000, best: 20_000, record: false });
  await trial(15, 2);
  const L = await call(m, "GET", "/api/rh/meta/citadel/legends", 0);
  assert.deepEqual(L.trial.map((r) => [r.account, r.value]), [[2, 15_000], [1, 20_000]]);
  assert.equal((await call(m, "GET", "/api/rh/meta/citadel", 1)).trial, 20_000);
  // lessons by doing: a fresh drill at that skill's workshop, one lesson a drill
  await assert.rejects(act(m, 1, { act: "learn", lesson: "attack.1", drill: true }), (e) => e.status === 409 && e.extra.drill === "guild_attack:drill");
  await work("guild_magic:drill");
  await assert.rejects(act(m, 1, { act: "learn", lesson: "attack.1", drill: true }), refused(409, /by doing/), "another guild's drill");
  await work("guild_attack:drill");
  assert.equal((await act(m, 1, { act: "learn", lesson: "attack.1", drill: true })).learned, "attack.1");
  await assert.rejects(act(m, 1, { act: "learn", lesson: "attack.2", drill: true }), refused(409), "one lesson a drill");
  await work("guild_attack:drill");
  clock.advance(121_000);
  await assert.rejects(act(m, 1, { act: "learn", lesson: "attack.2", drill: true }), refused(409), "a stale drill");
  // a quest's `learn` step is done by its drill (the Sage teaches Spirit at the breathing stones)
  await act(m, 1, { act: "quest", quest: "flame", start: true });
  cit.place(1, ...at("garden"));
  await act(m, 1, { act: "talk", npc: "The Sage" });
  await work("garden:prune");
  await work("garden:stones");
  assert.equal((await act(m, 1, { act: "learn", lesson: "spirit.1", drill: true })).quest.flame.step, 2);
  done();
});

test("restart: a job on order and a settled haggle outlast a restart; a job room's work says when nothing is on order", async () => {
  const { m, cit, chain, clock, st, realm, done } = setup();
  const { STATION_BY_ID, haggleTaps } = await import("../../public/realm/citadel/rooms.js");
  const stand = (id, c = cit) => c.place(1, STATION_BY_ID.get(id).x, STATION_BY_ID.get(id).y);
  cit.addPack(1, "hashing_1", 3);
  stand("vault:counter");
  assert.equal((await act(m, 1, { act: "work", station: "vault:counter" })).job, null, "nothing on order: the Vault's work says so");
  clock.advance(3000);
  stand("garden:water");
  assert.equal("job" in (await act(m, 1, { act: "work", station: "garden:water" })), false, "the garden does no job");
  stand("vault:counter");
  await act(m, 1, { act: "job", job: "bank", items: { hashing_1: 2 } });
  clock.advance(5000);
  stand("barter:toolwright");
  const { begun } = await act(m, 1, { act: "haggle", station: "barter:toolwright" });
  const taps = haggleTaps(begun.seed);
  clock.advance(Math.ceil(taps[2] * 1000) + 100);
  stand("barter:toolwright");
  assert.equal((await act(m, 1, { act: "work", station: "barter:toolwright", taps })).haggle.quality, 1);
  // the server restarts on the same save
  cit.stop();
  const cit2 = createCitadel({ db: st.db, chain, realm, facts: fakeFacts(), catalogue: CAT, clock, random: () => 0.99 });
  const m2 = { citadel: cit2, clock, limit: rateLimiter(clock) };
  assert.deepEqual((await call(m2, "GET", "/api/rh/meta/citadel", 1)).job.items, { hashing_1: 2 }, "the job is still on order");
  const r = await vaultRun(m2, cit2, clock);
  assert.deepEqual([r.job.done, r.job.banked], [true, { hashing_1: 2 }], "and its run banks it");
  chain.blocks[7] = Math.floor(clock() / 1000);
  chain.receipts.set("0x" + "77".repeat(32), { status: "0x1", blockNumber: 7, logs: [{ address: DIAMOND, ev: { name: "CitadelBartered", args: { account: 1n, shop: 2n, given: 50n, taken: 40n }, list: [] } }] });
  assert.deepEqual((await act(m2, 1, { act: "bartered", tx: "0x" + "77".repeat(32) })).barter.change, { trading_1: 2 }, "the haggle's change still comes");
  cit2.stop();
  done();
});

/** A Sendling look wearing pet ledger id `ledger` (0: none). */
const lookWith = (ledger) => ({ worn: Array.from({ length: 16 }, (_, i) => (i === 8 ? String(ledger) : "0")) });

test("pets: a monster that hit you gets your pet's blow, named by the server, once a cooldown, near you and only where it lives", async () => {
  const looks = new Map([[1, lookWith(77)], [2, lookWith(0)]]);
  const { m, cit, clock, done } = setup({ looks });
  const mon = CAT.monsters.find((x) => x.key === "pebble_brute");
  cit.place(1, N1.x, N1.y);
  const r = await act(m, 1, { act: "pet", monster: mon.key, x: N1.x + 3, y: N1.y });
  assert.equal(r.pet.dmg, petDamage("pve", mon.hp), "a twentieth of its health");
  assert.deepEqual(r.xp, {}, "a pet's blow earns nothing itself");
  const again = await act(m, 1, { act: "pet", monster: mon.key, x: N1.x + 3, y: N1.y });
  assert.match(again.pet.why, /breath/, "its cooldown");
  clock.advance(PET.cooldownMs);
  cit.place(1, N1.x, N1.y);
  assert.equal((await act(m, 1, { act: "pet", monster: mon.key, x: N1.x, y: N1.y })).pet.dmg, petDamage("pve", mon.hp));
  cit.place(2, N1.x, N1.y);
  assert.match((await act(m, 2, { act: "pet", monster: mon.key, x: N1.x, y: N1.y })).pet.why, /no pet/, "no pet on that Sendling");
  clock.advance(PET.cooldownMs);
  cit.place(1, N1.x - PET.reach - 3, N1.y);
  await assert.rejects(act(m, 1, { act: "pet", monster: mon.key, x: N1.x, y: N1.y }), refused(409, /too far/));
  cit.place(1, N1.x, N1.y);
  await assert.rejects(act(m, 1, { act: "pet", monster: "doubt_slug", x: N1.x, y: N1.y }), refused(409, /lives there/));
  await assert.rejects(act(m, 1, { act: "pet", monster: "nope", x: N1.x, y: N1.y }), refused(400));
  done();
});

test("pets on the rim: a hero hit with a pet has it hit back, the same blow for any pet, once a cooldown, after the hit", async () => {
  const looks = new Map([[3, lookWith(0)], [4, lookWith(152)]]); // (4 wears a Cosmic Bloop)
  const { cit, realm, clock, done } = setup({ looks });
  const [pa, pb] = rimPair();
  const url = new URL("http://x/api/rh/realm?room=citadel");
  const A = fakeSocket(), B = fakeSocket();
  await realm.connect(A, reqAs(3), url);
  await realm.connect(B, reqAs(4), url);
  await cit.idle();
  await new Promise((r) => setTimeout(r, 0)); // (their looks, read as they joined)
  const idA = A.sent[0].id, idB = B.sent[0].id;
  const moves = () => (A.msg({ e: "move", p: { x: pa[0], z: pa[1] } }), B.msg({ e: "move", p: { x: pb[0], z: pb[1] } }));
  moves();
  clock.advance(3100);
  moves();
  const pets = (s) => s.sent.filter((f) => f.e === "pet");
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  assert.equal(B.sent.filter((f) => f.e === "hit").length, 1, "the hit");
  assert.equal(pets(A).length, 0, "the pet answers after the hit goes out");
  await Promise.resolve();
  assert.deepEqual(pets(A).map((f) => f.p), [{ owner: idB, to: idA, dmg: PET.pvp }], "B's pet hits A back");
  assert.equal(pets(B).length, 1, "the whole room sees it");
  clock.advance(200);
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  await Promise.resolve();
  assert.equal(pets(A).length, 1, "once a cooldown");
  clock.advance(PET.cooldownMs);
  moves();
  B.msg({ e: "hit", p: { to: idA, dmg: 10 } });
  await Promise.resolve();
  assert.equal(pets(B).length, 1, "A has no pet: nothing hits B back");
  A.msg({ e: "hit", p: { to: idB, dmg: 10 } });
  await Promise.resolve();
  assert.equal(pets(A).length, 2);
  A.msg({ e: "pet", p: { owner: idA, to: idB, dmg: 99 } });
  assert.equal(pets(B).length, 2, "a page can't send a pet's blow itself");
  done();
});
