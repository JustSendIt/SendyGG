// The Kingdom Realm's server half (game/meta/realm.mjs): loot is earned within each material's day and stockpile,
// kills too close together drop nothing, a save keeps bounded numbers and never materials (they are the loot), a
// farm is kept only for a live lease, spending and the operator's grant take loot away exactly once (the grant
// within what the chain says is left today), and the rooms pass frames on with the sender's real id and name,
// cleaned chat, and nothing from a guest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PACE, cleanFrame, createRealm, realmRoute, REALM_LIMITS } from "../realm.mjs";
import { createPets } from "../pets.mjs";
import { PET, petDamage } from "../../public/js/meta/pets/rules.js";
import { realmMonsters } from "../../public/realm/areas/foes.js";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

const CATALOGUE = JSON.parse(readFileSync(new URL("../../public/meta/realm-catalogue.json", import.meta.url), "utf8"));
const GEL = CATALOGUE.materials.find((m) => m.key === "slime_gel");
const CORE = CATALOGUE.materials.find((m) => m.key === "golem_core");

function stubChain({ plot = 0, left = {} } = {}) {
  const sends = [];
  const c = {
    sends,
    deployedOk: true,
    has: () => true,
    deployed: async () => c.deployedOk,
    async view(fn, args = []) {
      if (fn === "realmHeroOf") return { joined: true, cls: 1n, skin: 2n, hairStyle: 1n, hairColor: 3n, name: "Mira" };
      if (fn === "realmLoadoutOf") return [0n, 0n, 0n, 2n, 0n, 0n, 0n];
      if (fn === "realmStatsOf") return [80n, 3n, 3n, 17n, 5n];
      if (fn === "realmOwnedOf") return CATALOGUE.items.map((_, i) => (i === 1 ? 1n : 0n));
      if (fn === "realmMaterialsOf") return CATALOGUE.materials.map(() => 0n);
      if (fn === "realmPlotOf") return plot ? [BigInt(plot), 1_900_000_000n] : [0n, 0n];
      if (fn === "realmGrantedToday") {
        const m = CATALOGUE.materials[Number(args[1]) - 1];
        const l = left[m.key] ?? m.dailyCap;
        return [BigInt(m.dailyCap - l), BigInt(l)];
      }
      if (fn === "realmConfig") return [6n];
      if (fn === "realmPlot") return Number(args[0]) === plot ? [7n, 1_900_000_000n, true] : [0n, 0n, false];
      throw new Error(`stub has no view ${fn}`);
    },
    async send(fn, args) {
      const hash = `0x${(sends.length + 1).toString(16).padStart(64, "0")}`;
      sends.push({ fn, args, hash });
      return hash;
    },
  };
  return c;
}

function setup(opts = {}) {
  const clock = clockAt();
  const st = store(clock);
  const chain = stubChain(opts);
  const sessions = fakeSessions();
  const facts = fakeFacts(opts.facts);
  const pets = createPets({ lookOf: async (a) => opts.looks?.get(a) ?? null, clock });
  const realm = createRealm({ db: st.db, chain, sessions, facts, progress: opts.progress ?? null, chatDaily: opts.chatDaily, catalogue: CATALOGUE, pets, clock });
  const m = { realm, clock, limit: rateLimiter(clock), facts, rhNet: { chain } };
  return { clock, st, chain, sessions, facts, realm, m };
}

/** Calls realmRoute as Send ID `account` (0 = a guest) and returns the JSON it sends (or throws its HttpError). */
async function call(m, method, path, account, body) {
  const json = body ? JSON.stringify(body) : "";
  const req = { method, headers: { "content-type": "application/json" }, async *[Symbol.asyncIterator]() {
    if (json) yield Buffer.from(json);
  } };
  let out;
  const res = { headersSent: false, writeHead() {}, setHeader() {}, end(b) {
    out = JSON.parse(b);
  } };
  const who = account ? { account, readOnly: false } : { account: 0 };
  await realmRoute(m, req, res, new URL(`http://x${path}`), who);
  return out;
}

test("a material is earned up to its day's cap, and loot waits for at most five days of it", () => {
  const { realm, clock, st } = setup();
  assert.equal(realm.earn(1, "slime_gel", GEL.dailyCap + 5), GEL.dailyCap);
  assert.equal(realm.earn(1, "slime_gel", 1), 0, "today's cap is spent");
  for (let d = 1; d < 10; d++) {
    clock.advance(86_400_000);
    realm.earn(1, "slime_gel", GEL.dailyCap);
  }
  assert.equal(realm.lootOf(1).slime_gel, GEL.dailyCap * REALM_LIMITS.lootDays);
  assert.equal(realm.earn(1, "not_a_material", 1), 0);
  st.close();
});

test("a kill drops its monster's material, never twice inside its gap, and a guest earns nothing", async () => {
  const { m, clock, st } = setup();
  let r = await call(m, "POST", "/api/rh/meta/realm/kill", 3, { monster: "golem_crystal", area: "cave_b2" });
  assert.equal(r.drop, "golem_core");
  r = await call(m, "POST", "/api/rh/meta/realm/kill", 3, { monster: "golem_crystal", area: "cave_b2" });
  assert.equal(r.drop, null, "the golem needs its respawn time");
  clock.advance(120_000);
  r = await call(m, "POST", "/api/rh/meta/realm/kill", 3, { monster: "golem_crystal", area: "cave_b2" });
  assert.equal(r.drop, "golem_core");
  clock.advance(120_000);
  r = await call(m, "POST", "/api/rh/meta/realm/kill", 3, { monster: "golem_crystal", area: "cave_b2" });
  assert.equal(r.drop, null, `the core's day is ${CORE.dailyCap}`);
  assert.equal(r.loot.golem_core, 2);
  await assert.rejects(call(m, "POST", "/api/rh/meta/realm/kill", 0, { monster: "slime" }), (e) => e.status === 401);
  await assert.rejects(call(m, "POST", "/api/rh/meta/realm/kill", 3, { monster: "dragon" }), (e) => e.status === 400);
  st.close();
});

test("a save keeps bounded numbers, drops materials from the bag, and keeps a farm only for a live lease", async () => {
  let { m, st, realm } = setup();
  const save = { area: "fields", x: 5e9, z: -3, field: { xp: -4, kills: 12.7, coins: 1e12 }, bag: { health_potion: 3, slime_gel: 99, "bad key!": 1 }, farm: { owner: "<img src=x>", id: 9, crops: { "1,2": { k: "carrot", t: 5, x: "junk" }, "<b>": { k: "wheat" } }, builds: [{ k: "altar", i: 1, j: 2, r: 9 }], members: ["<script>"] } };
  const r = await call(m, "POST", "/api/rh/meta/realm/save", 4, { save });
  assert.deepEqual(r.save.field, { xp: 0, kills: 12, coins: REALM_LIMITS.fieldMax });
  assert.equal(r.save.x, 1000);
  assert.deepEqual(r.save.bag, { health_potion: 3 });
  assert.equal(r.save.farm, null, "no lease, no farm");
  st.close();
  ({ m, st, realm } = setup({ plot: 2 }));
  const r2 = await call(m, "POST", "/api/rh/meta/realm/save", 7, { save });
  assert.deepEqual(r2.save.farm.crops, { "1,2": { k: "carrot", t: 5 } }, "only the realm's fields, only tile keys");
  assert.deepEqual(r2.save.farm.builds, [{ k: "altar", i: 1, j: 2, r: 3 }]);
  assert.deepEqual(r2.save.farm.members, ["script"]);
  assert.equal(r2.save.farm.owner, undefined, "the page never names the owner");
  const { farm: _sent, ...noFarm } = save;
  const r3 = await call(m, "POST", "/api/rh/meta/realm/save", 7, { save: noFarm });
  assert.deepEqual(r3.save.farm, r2.save.farm, "a save that doesn't carry the farm (the page hasn't seen it yet) keeps the server's");
  const plots = await call(m, "GET", "/api/rh/meta/realm/plots", 0);
  assert.equal(plots.plots[1].farm.owner, "@player7", "the server names the plot's leaseholder");
  assert.equal(plots.plots[1].farm.id, 2);
  assert.equal(plots.plots[0].account, 0);
  const me = await call(m, "GET", "/api/rh/meta/realm", 7);
  assert.equal(me.hero.cls, "mage");
  assert.equal(me.hero.hs, "long");
  assert.equal(me.loadout.rhand, CATALOGUE.items[1].key);
  assert.equal(me.stats.mag, 17);
  assert.deepEqual(me.owned, { [CATALOGUE.items[1].key]: 1 });
  assert.equal(me.plot.id, 2);
  assert.equal(realm.lootOf(7).slime_gel, undefined);
  st.close();
});

test("spending takes loot once and refuses more than there is", async () => {
  const { m, realm, st } = setup();
  realm.earn(5, "slime_gel", 3);
  const r = await call(m, "POST", "/api/rh/meta/realm/spend", 5, { use: { slime_gel: 2 } });
  assert.equal(r.loot.slime_gel, 1);
  await assert.rejects(call(m, "POST", "/api/rh/meta/realm/spend", 5, { use: { slime_gel: 2 } }), (e) => e.status === 409);
  st.close();
});

test("the grant sends what today's on-chain caps allow and keeps the rest as loot", async () => {
  const { m, realm, chain, st } = setup({ left: { slime_gel: 4 } });
  realm.earn(6, "slime_gel", 10);
  realm.earn(6, "bat_fang", 2);
  const r = await call(m, "POST", "/api/rh/meta/realm/claim", 6);
  assert.equal(chain.sends.length, 1);
  const [fn, [account, ids, amounts, batch]] = [chain.sends[0].fn, chain.sends[0].args];
  assert.equal(fn, "realmGrant");
  assert.equal(account, 6, "the grant names the Send ID: the diamond delivers to its wallet or vault");
  assert.deepEqual(ids.map((id) => CATALOGUE.materials[id - 1].key).sort(), ["bat_fang", "slime_gel"]);
  assert.equal(amounts[ids.indexOf(GEL ? CATALOGUE.materials.indexOf(GEL) + 1 : 0)], 4);
  assert.match(batch, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(r.granted, { slime_gel: 4, bat_fang: 2 });
  assert.equal(realm.lootOf(6).slime_gel, 6);
  assert.equal(realm.lootOf(6).bat_fang, undefined);
  st.close();
});

test("a fossil dig earns at most three fossils and waits two minutes", async () => {
  const { m, clock, st } = setup();
  const r = await call(m, "POST", "/api/rh/meta/realm/fossil", 8, { found: ["amber", "egg", "tooth", "fern", "not_one"] });
  assert.deepEqual(r.loot, { fossil_amber: 1, fossil_egg: 1, fossil_tooth: 1 });
  await assert.rejects(call(m, "POST", "/api/rh/meta/realm/fossil", 8, { found: ["fern"] }), (e) => e.status === 429);
  clock.advance(REALM_LIMITS.digEveryMs);
  const r2 = await call(m, "POST", "/api/rh/meta/realm/fossil", 8, { found: ["fern"] });
  assert.equal(r2.loot.fossil_fern, 1);
  st.close();
});

test("only the realm's own rooms open; realm chat keeps the world's mutes and daily budget", async () => {
  const muted = new Set([2]);
  let used = 0;
  const progress = { mutedUntil: (a) => (muted.has(a) ? Date.now() + 60_000 : 0), chatBudget: () => ++used <= 1 };
  const { realm, st } = setup({ progress, chatDaily: 1 });
  for (const room of ["abc123", "secret-room", "clubhouse-x", "clubhouse-100", "world2"]) {
    const s = fakeSocket();
    await realm.connect(s, reqAs(1), new URL(`http://x/api/rh/realm?room=${room}`));
    assert.equal(s.closed?.code, 4002, `${room} is no room of the realm's`);
  }
  const url = new URL("http://x/api/rh/realm?room=clubhouse-3");
  const a = fakeSocket(), b = fakeSocket(), c = fakeSocket();
  await realm.connect(a, reqAs(1), url);
  await realm.connect(b, reqAs(2), url);
  await realm.connect(c, reqAs(3), url);
  const chats = () => c.sent.filter((m) => m.e === "chat").length;
  b.emit("message", Buffer.from(JSON.stringify({ e: "chat", p: { msg: "a muted line" } })), false);
  assert.equal(chats(), 0, "a muted player stays quiet in the realm too");
  a.emit("message", Buffer.from(JSON.stringify({ e: "chat", p: { msg: "gm" } })), false);
  assert.equal(chats(), 1);
  st.close();
});

test("a room passes frames on with the sender's real id and name; a guest only watches", async () => {
  const { realm, sessions, st } = setup();
  const url = new URL("http://x/api/rh/realm?room=fields");
  const a = fakeSocket();
  const b = fakeSocket();
  const g = fakeSocket();
  await realm.connect(a, reqAs(1), url);
  await realm.connect(b, reqAs(2), url);
  await realm.connect(g, reqAs(0), url);
  assert.equal(a.sent[0].e, "hello");
  assert.equal(g.sent[0].guest, true);
  const idA = a.sent[0].id;
  a.emit("message", Buffer.from(JSON.stringify({ e: "move", p: { id: 999, name: "Someone else", x: 3 } })), false);
  const got = b.sent.at(-1);
  assert.equal(got.e, "move");
  assert.equal(got.p.id, idA);
  assert.equal(got.p.name, got.name);
  assert.notEqual(got.p.name, "Someone else");
  assert.equal(g.sent.at(-1).e, "move", "a guest sees the room");
  const before = a.sent.length;
  g.emit("message", Buffer.from(JSON.stringify({ e: "chat", p: { msg: "hi" } })), false);
  assert.equal(a.sent.length, before, "a guest sends nothing");
  a.emit("message", Buffer.from(JSON.stringify({ e: "chat", p: { msg: "gm https://evil.example/x" } })), false);
  assert.doesNotMatch(b.sent.at(-1).p.msg, /evil\.example/);
  a.emit("message", Buffer.from(JSON.stringify({ e: "mint", p: {} })), false);
  assert.notEqual(b.sent.at(-1).e, "mint", "only the realm's events");
  a.emit("close");
  assert.equal(b.sent.at(-1).e, "leave");
  assert.ok(sessions);
  st.close();
});

test("the Colosseum's open pit: a hit passes only between two fighters on the Send Colosseum's sand, within reach and the attacker's power", async () => {
  const { realm, clock, st } = setup();
  const url = new URL("http://x/api/rh/realm?room=arena");
  const a = fakeSocket(), b = fakeSocket(), w = fakeSocket();
  await realm.connect(a, reqAs(1), url);
  await realm.connect(b, reqAs(2), url);
  await realm.connect(w, reqAs(3), url);
  await new Promise((r) => setTimeout(r, 0)); // (the attackers' caps: their on-chain stats, MAG 17 → 141)
  const idB = b.sent[0].id;
  const send = (s, e, p) => s.emit("message", Buffer.from(JSON.stringify({ e, p })), false);
  const hits = () => w.sent.filter((m) => m.e === "hit").length;
  const hit = (p) => (clock.advance?.(200) ?? null, send(a, "hit", { to: idB, dmg: 20, ...p }));
  send(a, "move", { x: 120, z: 120, y: 0 });
  send(b, "move", { x: 122, z: 120, y: 0 });
  hit();
  assert.equal(hits(), 0, "one who only just appeared there: no blow from it for two seconds");
  clock.advance(PACE.holdMs);
  hit();
  assert.equal(hits(), 1, "a blow in reach passes");
  hit({ dmg: 500 });
  assert.equal(hits(), 1, "harder than the attacker could hit: dropped");
  send(b, "move", { x: 128, z: 120, y: 0 });
  hit();
  assert.equal(hits(), 1, "a blow from 8 tiles: dropped");
  hit({ magic: true });
  assert.equal(hits(), 2, "a spell carries further");
  send(b, "move", { x: 120, z: 100, y: 4 });
  hit({ magic: true });
  assert.equal(hits(), 2, "one up in the stands is out of the fight");
  send(b, "move", { x: 121, z: 120, y: 0 });
  send(a, "hit", { to: idB, dmg: 20 });
  send(a, "hit", { to: idB, dmg: 20 });
  assert.equal(hits(), 3, "no faster than a hero swings");
  clock.advance(1000);
  send(a, "move", { x: 120, z: 120, y: 0, hid: 1 });
  hit();
  assert.equal(hits(), 3, "vanished in smoke: no blows from it");
  assert.equal(w.sent.filter((m) => m.e === "move" && m.p.hid).length, 1, "the vanish is passed on");
  clock.advance(3500);
  send(a, "move", { x: 120.5, z: 120, y: 0, hid: 1 });
  assert.equal(w.sent.filter((m) => m.e === "move").at(-1).p.hid, undefined, "a vanish lasts 3 s at most");
  hit();
  assert.equal(hits(), 4, "and blows land again");
  // a page that puts itself across the sand in one frame (no hero is that fast: 40 m/s and 8 m of give): the spot
  // stands, its blows wait two seconds; walking and flying at a hero's pace never wait
  clock.advance(1000);
  send(b, "move", { x: 100, z: 120, y: 0 });
  clock.advance(250);
  send(a, "move", { x: 138, z: 120, y: 0 }); // 17.5 m in a quarter second: within a hero's reach (10 m and the give)
  send(b, "move", { x: 136, z: 120, y: 0 }); // 36 m in a quarter second: a jump
  clock.advance(200);
  send(b, "hit", { to: a.sent[0].id, dmg: 20 });
  assert.equal(hits(), 4, "appeared beside its target: its blow is dropped");
  hit();
  assert.equal(hits(), 5, "the one who walked there hits as ever");
  clock.advance(PACE.holdMs);
  send(b, "move", { x: 136.5, z: 120, y: 0 });
  send(a, "move", { x: 138, z: 120.5, y: 0 });
  send(b, "hit", { to: a.sent[0].id, dmg: 20 });
  assert.equal(hits(), 6, "two seconds on, it fights");
  assert.deepEqual(PACE, { speed: 40, slack: 8, gapMs: 1500, holdMs: 2000 });
  st.close();
});

const petLook = (ledger) => ({ worn: Array.from({ length: 16 }, (_, i) => (i === 8 ? String(ledger) : "0")) });

test("pets in the Kingdom Realm: the server names a pet's blow on a monster (its area's health), once a cooldown; none without a pet", async () => {
  const { m, clock, st } = setup({ looks: new Map([[3, petLook(40)]]) });
  const golem = realmMonsters("cave_b2").golem_crystal;
  let r = await call(m, "POST", "/api/rh/meta/realm/pet", 3, { monster: "golem_crystal", area: "cave_b2" });
  assert.equal(r.pet.dmg, petDamage("pve", golem.hp));
  r = await call(m, "POST", "/api/rh/meta/realm/pet", 3, { monster: "slime", area: "cave_b2" });
  assert.match(r.pet.why, /breath/);
  clock.advance(PET.cooldownMs);
  r = await call(m, "POST", "/api/rh/meta/realm/pet", 3, { monster: "slime", area: "field" });
  assert.equal(r.pet.dmg, petDamage("pve", realmMonsters("field").slime.hp));
  r = await call(m, "POST", "/api/rh/meta/realm/pet", 4, { monster: "slime" });
  assert.match(r.pet.why, /no pet/);
  await assert.rejects(call(m, "POST", "/api/rh/meta/realm/pet", 0, { monster: "slime" }), (e) => e.status === 401);
  await assert.rejects(call(m, "POST", "/api/rh/meta/realm/pet", 3, { monster: "dragon" }), (e) => e.status === 400);
  st.close();
});

test("pets in the Colosseum's open pit: a fighter hit with a pet has it hit back, the same for any pet, once a cooldown", async () => {
  const { realm, clock, st } = setup({ looks: new Map([[2, petLook(339)]]) });
  const url = new URL("http://x/api/rh/realm?room=arena");
  const a = fakeSocket(), b = fakeSocket();
  await realm.connect(a, reqAs(1), url);
  await realm.connect(b, reqAs(2), url);
  await new Promise((r) => setTimeout(r, 0));
  const idA = a.sent[0].id, idB = b.sent[0].id;
  const send = (s, e, p) => s.emit("message", Buffer.from(JSON.stringify({ e, p })), false);
  const pets = () => a.sent.filter((f) => f.e === "pet").map((f) => f.p);
  send(a, "move", { x: 120, z: 120, y: 0 });
  send(b, "move", { x: 122, z: 120, y: 0 });
  clock.advance(PACE.holdMs); // (they have stood there a moment: realm.mjs paced)
  send(a, "hit", { to: idB, dmg: 20 });
  await Promise.resolve();
  assert.deepEqual(pets(), [{ owner: idB, to: idA, dmg: PET.pvp }]);
  clock.advance(200);
  send(a, "hit", { to: idB, dmg: 20 });
  await Promise.resolve();
  assert.equal(pets().length, 1, "once a cooldown");
  clock.advance(PET.cooldownMs);
  send(b, "hit", { to: idA, dmg: 20 });
  await Promise.resolve();
  assert.equal(b.sent.filter((f) => f.e === "pet").length, 1, "A wears no pet: nothing back (only B's earlier one)");
  st.close();
});

test("a room full of guests never stops a Send ID: guests hold only their share, the longest watcher makes room for a new one, and a Send ID takes a guest's place in a full room", async () => {
  const { realm, clock, st } = setup();
  const url = new URL("http://x/api/rh/realm?room=citadel");
  const L = REALM_LIMITS;
  assert.deepEqual([L.roomCap, L.guestsPerRoom, L.connections, L.guestConnections, L.guestHoldMs, L.perAccountRoom], [100, 30, 1000, 300, 60_000, 4]);
  const join = async (account, u = url) => {
    const s = fakeSocket();
    await realm.connect(s, typeof account === "string" ? { headers: { cookie: `rh_local=${account}` } } : reqAs(account), u);
    return s;
  };
  // 100 guests ask for one room: 30 get in, the rest are told why (all just arrived, so nobody is dropped)
  const guests = [];
  for (let i = 0; i < 100; i++) guests.push(await join(0));
  assert.equal(guests.filter((g) => !g.closed).length, 30);
  assert.equal(guests[30].closed.code, 1013);
  assert.match(guests[30].closed.reason, /full for guests.*sign up free/);
  // a session with no Send ID behind it is one more guest: refused the same way
  const noId = await join("x0");
  assert.equal(noId.closed?.code, 1013);
  // every Send ID still joins: 70 of them fill the room to its hundred
  const ids = [];
  for (let a = 1; a <= 70; a++) ids.push(await join(a));
  assert.ok(ids.every((s) => !s.closed && s.sent[0].e === "hello" && s.sent[0].guest === false));
  // the room is full: the next Send ID takes the place of the guest who has watched longest
  const more = await join(71);
  assert.equal(more.closed, null);
  assert.equal(more.sent[0].guest, false);
  assert.equal(guests[0].closed?.code, 1013);
  assert.match(guests[0].closed.reason, /signed-in player/);
  assert.equal(guests.filter((g) => !g.closed).length, 29);
  // and so on until no guest is left; then the room is full for everyone
  for (let a = 72; a <= 100; a++) assert.equal((await join(a)).closed, null, `Send ID ${a}`);
  assert.equal(guests.filter((g) => !g.closed).length, 0);
  const last = await join(101);
  assert.equal(last.closed?.code, 1013);
  assert.equal(last.closed.reason, "this room is full");
  // a minute on in another room: a new guest takes the place of the longest watcher, never of one who just came
  const other = new URL("http://x/api/rh/realm?room=fields");
  const watchers = [];
  for (let i = 0; i < 30; i++) {
    watchers.push(await join(0, other));
    clock.advance(1000);
  }
  assert.equal((await join(0, other)).closed?.code, 1013, "nobody has watched a minute yet");
  clock.advance(31_000);
  const fresh = await join(0, other);
  assert.equal(fresh.closed, null);
  assert.equal(watchers[0].closed?.code, 1013);
  assert.match(watchers[0].closed.reason, /someone new/);
  assert.ok(watchers.slice(1).every((w) => !w.closed));
  st.close();
});

test("one Send ID holds a few sockets in a room: past that its oldest closes, so it can't fill the room alone", async () => {
  const { realm, clock, st } = setup();
  const url = new URL("http://x/api/rh/realm?room=fields");
  const mine = [];
  for (let i = 0; i < 6; i++) {
    const s = fakeSocket();
    await realm.connect(s, reqAs(7), url);
    mine.push(s);
    clock.advance(10);
  }
  assert.deepEqual(mine.map((s) => s.closed?.code ?? 0), [4001, 4001, 0, 0, 0, 0]);
  const b = fakeSocket();
  await realm.connect(b, reqAs(8), url);
  assert.equal(b.closed, null);
  st.close();
});

test("guests' route limits are counted per address: one guest at its limit never stops another address's guest (nor a Send ID)", async () => {
  const { m, st } = setup();
  const req = (ip) => ({ method: "GET", headers: {}, socket: { remoteAddress: ip } });
  const res = () => ({ headersSent: false, status: 0, writeHead(s) { this.status = s; }, setHeader() {}, end() {} });
  const url = new URL("http://x/api/rh/meta/realm");
  const guest = async (ip) => {
    const r = res();
    await realmRoute(m, req(ip), r, url, { account: 0 });
    return r.status;
  };
  for (let i = 0; i < 240; i++) assert.equal(await guest("198.51.100.1"), 200, `call ${i + 1}`);
  await assert.rejects(() => guest("198.51.100.1"), (e) => e.status === 429, "the 241st from one address");
  assert.equal(await guest("198.51.100.2"), 200, "another address's guest is untouched");
  assert.equal(await guest("2001:db8:1:2::9"), 200);
  await assert.rejects(() => guest("198.51.100.1"), (e) => e.status === 429);
  st.close();
});

test("no route limit is keyed by the word \"guest\": every guest's key carries their address", () => {
  // (the seven route groups that once shared one bucket between every guest; kitworlds.mjs always keyed by address)
  for (const f of ["realm", "party", "presents", "sunken", "sendlings", "wearables", "kitcommunity"]) {
    const src = readFileSync(new URL(`../${f}.mjs`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /:\s*"guest"\s*[;}`]/, `${f}.mjs`);
    assert.match(src, /`ip\$\{ipTag\(req\)\}`/, `${f}.mjs keys a guest by address`);
  }
});

test("realm frames carry only their event's fields: unknown keys are dropped, numbers held to their range, and who sent it is the server's word", async () => {
  const { realm, st } = setup();
  const url = new URL("http://x/api/rh/realm?room=world");
  const a = fakeSocket(), w = fakeSocket();
  await realm.connect(a, reqAs(1), url);
  await realm.connect(w, reqAs(3), url);
  const idA = a.sent[0].id;
  const send = (s, e, p) => s.emit("message", Buffer.from(JSON.stringify({ e, p })), false);
  const last = (e) => w.sent.filter((m) => m.e === e).at(-1)?.p;
  // a hero's state, as realm/world3d/main.js myState sends it: every field arrives
  const char = { name: "Hero", cls: "mage", skin: 2, hs: "long", hc: 3, equipment: { head: "iron_helm", rhand: "ice_wand" }, sendling: { id: "12", worn: ["0", "150"], tint: "#c8ff2e" }, colors: { body: "#c8ff2e" } };
  send(a, "join", { id: 999, name: "Someone else", char, room: "arena", x: 12.345, z: -7.5, y: 1.25, h: 3.14, atk: 123456, atkL: 0, hp: 80, mhp: 120, air: true, hid: false, token: "secret", html: "<b>hi</b>", extra: { deep: [1, 2, 3] } });
  assert.deepEqual(last("join"), { x: 12.35, z: -7.5, y: 1.25, h: 3.14, atk: 123456, atkL: 0, hp: 80, mhp: 120, air: true, char, id: idA, name: "@player1", room: "world" });
  // and js/meta/land/presence.js's: the anim, the Sendling's look
  const look = { colors: { body: 1, glow: "#ff00aa" }, loadout: { head: "5", pet: "150" }, sendling: { id: 7, element: "fire", worn: ["0", "1", "2"] }, aura: false };
  send(a, "move", { room: "world", x: 1, z: 2, y: 0, h: -1.5, a: 71, hp: 100, mhp: 100, hid: 1, look });
  assert.deepEqual(last("move"), { x: 1, z: 2, y: 0, h: -1.5, a: 71, hp: 100, mhp: 100, hid: 1, look, id: idA, name: "@player1", room: "world" });
  // numbers out of range are held; things that aren't numbers are left out
  send(a, "move", { x: 1e12, z: "abc", y: -1e9, h: NaN, a: 9999, hp: -5, mhp: 1e30, atk: -1 });
  assert.deepEqual(last("move"), { x: 100_000, y: -100_000, a: 255, hp: 0, mhp: 1_000_000, atk: 0, id: idA, name: "@player1", room: "world" });
  // a look that is too large, or not an object, is left out (the page draws its default); its strings lose control characters
  send(a, "move", { x: 0, z: 0, char: "x".repeat(200), look: { big: Array.from({ length: 38 }, () => "y".repeat(80)) } }); // (3.2 KB: within a frame, past a look's 3,000 bytes)
  assert.deepEqual(Object.keys(last("move")).sort(), ["id", "name", "room", "x", "z"]);
  assert.deepEqual(cleanFrame("move", { look: { ["bad key"]: 1, ok: "a\u0000b<i>", __proto__: { x: 1 }, n: Infinity, f: () => 1, d: { e: { f: { g: { h: { i: { j: 1 } } } } } } } }).look, { ok: "abi", n: 0, f: null, d: { e: { f: { g: { h: { i: null } } } } } });
  // a blow, floating damage, a tomato, a hazard: their own fields, as numbers
  send(a, "hit", { to: w.sent[0].id, by: 4242, name: "Not me", dmg: "17.239", x: 3, z: 4, weapon: "Iron Sword https://x.example/<b>", magic: 1, slow: { ms: 9e9, mul: 0 }, note: "hi" });
  assert.deepEqual(last("hit"), { magic: true, to: w.sent[0].id, dmg: 17.24, x: 3, z: 4, weapon: "Iron Sword httpsx.exampleb", slow: { ms: 5000, mul: 0.3 }, id: idA, name: "@player1", by: idA });
  send(a, "hit", { to: w.sent[0].id, dmg: 5, x: 3, z: 4, weapon: "ice_wand", magic: true, slow: { ms: 2500, mul: 0.45 } });
  assert.deepEqual(last("hit").slow, { ms: 2500, mul: 0.45 }, "an ice wand's own chill passes as it is");
  send(a, "ouch", { id: 1, dmg: "go to evil.example", hp: 50, mhp: 120, pet: true, by: 5 });
  assert.deepEqual(last("ouch"), { hp: 50, mhp: 120, pet: true, id: idA, name: "@player1" }, "floating damage is a number or nothing");
  send(a, "ouch", { dmg: 1e99, hp: 1e99, mhp: -3 });
  assert.deepEqual(last("ouch"), { dmg: 100_000, hp: 1_000_000, mhp: 0, id: idA, name: "@player1" });
  send(a, "tomato", { id: 5, fx: 1.111, fy: 2, fz: 3, tx: 4, ty: 0, tz: "6", text: "x" });
  assert.deepEqual(last("tomato"), { fx: 1.11, fy: 2, fz: 3, tx: 4, ty: 0, tz: 6, id: idA, name: "@player1" });
  send(a, "smash", { id: 77, n: 3.2, x: 1 });
  assert.deepEqual(last("smash"), { n: 3, id: idA, name: "@player1" });
  send(a, "claim", { n: "abc" });
  assert.deepEqual(last("claim"), { n: 0, id: idA, name: "@player1" });
  // a plot's farm: the fields a save keeps and its plot number (whose plot it is is checked by each page against the chain)
  send(a, "farm", { farm: { id: 3, owner: "@send", crops: { "1,2": { k: "wheat", t: 5, x: 1 }, bad: { k: "wheat" } }, builds: [{ k: "barn", i: 1, j: 2, r: 1, html: "x" }], boost: [1, 2], members: ["@friend <b>"], claimed: 9, script: "x" }, other: 1 });
  assert.deepEqual(last("farm"), { farm: { id: 3, crops: { "1,2": { k: "wheat", t: 5 } }, builds: [{ k: "barn", i: 1, j: 2, r: 1 }], boost: [1, 2], members: ["@friend b"], blocks: "", claimed: 9 }, id: idA, name: "@player1" });
  st.close();
});

test("a knock-out names only someone whose blow on you went out lately, by the server's name for them: never the page's words", async () => {
  const { realm, clock, st } = setup();
  const url = new URL("http://x/api/rh/realm?room=arena");
  const a = fakeSocket(), b = fakeSocket(), c = fakeSocket(), w = fakeSocket();
  await realm.connect(a, reqAs(1), url);
  await realm.connect(b, reqAs(2), url);
  await realm.connect(c, reqAs(4), url);
  await realm.connect(w, reqAs(3), url);
  await new Promise((r) => setTimeout(r, 0));
  const idA = a.sent[0].id, idB = b.sent[0].id, idC = c.sent[0].id;
  const send = (s, e, p) => s.emit("message", Buffer.from(JSON.stringify({ e, p })), false);
  const ko = () => w.sent.filter((m) => m.e === "ko").at(-1).p;
  send(a, "move", { x: 120, z: 120, y: 0 });
  send(b, "move", { x: 122, z: 120, y: 0 });
  send(c, "move", { x: 121, z: 121, y: 0 });
  clock.advance(PACE.holdMs);
  // nobody has hit b: a made-up killer and a made-up name go out as the arena's
  send(b, "ko", { name: "Somebody", by: idC, byName: "FREE COINS at evil.example", weapon: "sword", magic: false });
  assert.deepEqual(ko(), { by: null, weapon: "sword", magic: false, id: idB, name: "@player2", byName: "The arena" });
  // a's blow on b goes out; b's knock-out names a, by a's real name whatever the page says
  send(a, "hit", { to: idB, dmg: 20, weapon: "Iron Sword" });
  assert.equal(w.sent.filter((m) => m.e === "hit").length, 1);
  send(b, "ko", { by: idA, byName: "the wind", weapon: "Iron Sword", magic: false });
  assert.deepEqual(ko(), { by: idA, weapon: "Iron Sword", magic: false, id: idB, name: "@player2", byName: "@player1" });
  // b can't hand the knock-out to c, who never hit it
  send(b, "ko", { by: idC, byName: "@player4" });
  assert.deepEqual([ko().by, ko().byName], [null, "The arena"]);
  // a blow the pit dropped (out of reach) credits nobody
  send(c, "move", { x: 100, z: 120, y: 0 });
  clock.advance(300);
  send(c, "hit", { to: idB, dmg: 20 });
  send(b, "ko", { by: idC });
  assert.equal(ko().by, null);
  // half a minute on, a's blow is too old to name
  clock.advance(30_001);
  send(b, "ko", { by: idA });
  assert.deepEqual([ko().by, ko().byName], [null, "The arena"]);
  st.close();
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["realmGuests"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
