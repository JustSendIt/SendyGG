// The Send Colosseum's computer fighters (game/meta/colosseum-bots.mjs, colosseum.mjs `quick` and `fill`): one person can
// fight in every mode at once, a live player always comes first, a blow shows before it lands and goes through your own
// guard, a parry makes them reel, a guest fights them (and says nothing to anyone), none of it is on the board, and a
// restart takes the fight up again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealm } from "../realm.mjs";
import { COLOSSEUM, createColosseum, roomOf } from "../colosseum.mjs";
import { CBOT, createMinds } from "../colosseum-bots.mjs";
import { createDraft } from "../../public/js/meta/npc-draft.js";
import { CAST } from "../cast.mjs";
import { BREAK_MS, CENTER, COUNT_MS, FIGHT, ROUND_MS, inSand } from "../../public/js/meta/colosseum/rules.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const CATALOGUE = JSON.parse(readFileSync(new URL("../../public/meta/realm-catalogue.json", import.meta.url), "utf8"));
const chain = { has: () => true, deployed: async () => true, async view(fn) {
  if (fn === "realmHeroOf") return { joined: true, cls: 0n, skin: 1n, hairStyle: 0n, hairColor: 0n, name: "Hero" };
  if (fn === "realmLoadoutOf") return [0n, 0n, 0n, 0n, 0n, 0n, 0n];
  if (fn === "realmStatsOf") return [100n, 12n, 3n, 5n, 5n];
  if (fn === "realmOwnedOf") return CATALOGUE.items.map(() => 0n);
  if (fn === "realmMaterialsOf") return CATALOGUE.materials.map(() => 0n);
  if (fn === "realmPlotOf") return [0n, 0n];
  throw new Error(fn);
} };
const lcg = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

function setup({ seed = 7, st = null, clock = clockAt() } = {}) {
  st ??= store(clock);
  const xp = [];
  const realm = createRealm({ db: st.db, chain, sessions: fakeSessions(), facts: fakeFacts(), catalogue: CATALOGUE, clock });
  const draft = createDraft({ cast: CAST, random: lcg(seed + 1), clock });
  const co = createColosseum({ db: st.db, realm, clock, random: lcg(seed), draft, score: (a, k) => (xp.push([a, k]), 20) });
  async function page(account) {
    const ws = fakeSocket();
    await co.connect(ws, reqAs(account), async () => (account ? { account, name: `@player${account}` } : null));
    const p = { account, ws, rs: null, conn: null, hp: 100, x: 0, z: 0, ko: false };
    p.op = (m) => ws.emit("message", Buffer.from(JSON.stringify(m)));
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.says = () => ws.sent.filter((m) => m.op === "say").map((m) => m.text);
    p.enter = async (code, seat = "") => {
      p.rs = fakeSocket();
      await realm.connect(p.rs, reqAs(account), new URL(`http://x/api/rh/realm?room=${roomOf(code)}${seat ? `&seat=${seat}` : ""}`));
      p.conn = p.rs.sent.find((m) => m.e === "hello")?.id ?? null;
      return p.rs;
    };
    p.frame = (e, payload) => p.rs.emit("message", Buffer.from(JSON.stringify({ e, p: payload })), false);
    p.heard = (e) => p.rs.sent.filter((m) => m.e === e);
    p.id = ws.sent[0].you;
    return p;
  }
  /** `ms` of the server's time, each person's page playing on: standing on its trapdoor, taking what lands; `act(p, t)` more. */
  function run(ms, people = [], act = null) {
    for (let k = 0; k < ms / 100; k++) {
      clock.advance(100);
      const seen = new Map(people.map((p) => [p, p.rs?.sent.length ?? 0]));
      if (k % 2 === 0) for (const p of people) {
        const f = p.last("fight")?.f, me = f?.fighters.find((x) => x.id === p.id);
        if (!p.rs || !me) continue;
        if (f.stage === "count" && me.pad) (p.x = me.pad[0]), (p.z = me.pad[1]), (p.hp = 100), (p.ko = false);
        p.frame("move", { x: p.x, z: p.z, y: 0, h: 0, a: p.a ?? 0, hp: p.hp, mhp: 100 });
      }
      act?.(clock());
      co.step();
      if (k % 2 === 1) co.tick();
      for (const p of people) for (const m of p.rs?.sent.slice(seen.get(p)) ?? []) if (m.e === "hit" && m.p.to === p.conn && !p.ko) {
        const how = p.meet?.(m.p) ?? "hit", dmg = how === "hit" ? m.p.dmg : 0;
        p.hp = Math.max(0, p.hp - dmg);
        p.frame("ouch", { dmg, hp: p.hp, mhp: 100, ...(how === "hit" ? {} : { res: how }) });
        if (p.hp <= 0) p.ko = true;
      }
    }
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { clock, st, realm, co, page, run, settle, xp, draft };
}
const fightOf = (p) => p.last("fight")?.f;
/** A person who walks up to the nearest foe standing and swings, twice a second. */
const brawler = (p, dmg = 14) => (t) => {
  const f = fightOf(p), me = f?.fighters.find((x) => x.id === p.id);
  if (f?.stage !== "fight" || !me?.alive || p.ko) return;
  const at = new Map();
  for (const m of p.heard("move")) at.set(m.id, m.p);
  const foes = f.fighters.filter((x) => x.alive && x.id !== p.id && x.conn !== p.conn && (f.mode !== "teams" || x.team !== me.team) && at.has(x.conn)).map((x) => ({ x, q: at.get(x.conn) }));
  foes.sort((a, b) => Math.hypot(a.q.x - p.x, a.q.z - p.z) - Math.hypot(b.q.x - p.x, b.q.z - p.z));
  if (!foes.length) return;
  const { x, q } = foes[0], d = Math.hypot(q.x - p.x, q.z - p.z);
  if (d > 2) (p.x += ((q.x - p.x) / d) * 0.6), (p.z += ((q.z - p.z) / d) * 0.6);
  if (d < 3 && t - (p.swung ?? 0) >= 500) (p.swung = t), p.frame("hit", { to: x.conn, dmg, x: p.x, z: p.z });
};

test("a fight now, in every mode: one person, computer fighters in the other places, all from the Universe's NPCs", async () => {
  for (const [mode, count] of [["duel", 2], ["ffa", 5], ["teams", 6]]) {
    const { page, run, draft, co } = setup();
    const a = await page(1);
    a.op({ op: "quick", mode, rounds: 1 });
    const R = a.last("room"), f = fightOf(a);
    assert.equal(R.role, "fighter");
    assert.equal(f.stage, "count", `${mode} starts at once`);
    assert.equal(f.fighters.length, count, mode);
    const npcs = f.fighters.filter((x) => x.npc);
    assert.equal(npcs.length, count - 1);
    assert.deepEqual(new Set(npcs.map((x) => x.name)).size, npcs.length, "no one twice");
    for (const x of npcs) assert.ok(CAST.some((c) => c.name === x.name) && x.pad && x.w && x.conn > 1e9 && x.hp >= 110);
    if (mode === "teams") assert.deepEqual([0, 1].map((t) => f.fighters.filter((x) => x.team === t).length), [3, 3]);
    assert.equal(draft.busy().length, npcs.length, "drafted: in no other game meanwhile");
    await a.enter(R.room.code);
    run(COUNT_MS + 800, [a]);
    assert.equal(fightOf(a).stage, "fight");
    // they're on the sand for the page to draw: who they are, once with their colors, then where they are
    for (const x of npcs) {
      const seen = a.heard("move").filter((m) => m.id === x.conn);
      assert.ok(seen.length && seen[0].p.look?.colors?.primary && seen[0].name === x.name, `${mode}: ${x.name} is drawn`);
      assert.ok(seen.every((m) => inSand(m.p.x, m.p.z)), "on the sand");
    }
    a.op({ op: "leave" });
    assert.equal(co.rooms.size, 0);
    assert.equal(draft.busy().length, 0, "and back to the draft");
  }
});

test("they fight fair: every blow shows first, lands only in reach, and one who stands there loses", async () => {
  const { page, run, co } = setup({ seed: 11 });
  const a = await page(1);
  a.op({ op: "quick", mode: "duel", rounds: 1 });
  await a.enter(a.last("room").room.code);
  const log = [];
  let n = 0;
  run(COUNT_MS + ROUND_MS, [a], (t) => {
    for (; n < a.rs.sent.length; n++) if (["tell", "hit"].includes(a.rs.sent[n].e)) log.push({ t, ...a.rs.sent[n] });
  });
  const hits = log.filter((m) => m.e === "hit"), tells = log.filter((m) => m.e === "tell");
  assert.ok(hits.length >= 6, `it comes at you (${hits.length} blows)`);
  for (const h of hits) {
    const tell = tells.filter((m) => m.t < h.t).at(-1);
    assert.ok(tell && h.t - tell.t >= 300 && tell.p.kind === h.p.kind, `a ${h.p.kind} shown ${h.t - tell?.t} ms before it lands`);
    assert.ok(Math.hypot(h.p.x - a.x, h.p.z - a.z) <= CBOT.land.charge + 0.1, "in reach");
    assert.ok(h.p.dmg >= 5 && h.p.dmg <= 25, `never a knockout in one (${h.p.dmg})`);
  }
  assert.equal(a.last("over")?.res.table.find((r) => r.id === a.id).downs, 1, "standing there is a loss");
  assert.ok(co.rooms.size === 1, "the party is still yours, for a rematch");
});

test("your blows count: a fighter who fights back wins a duel, with XP but nothing on the board", async () => {
  let won = 0;
  for (const seed of [3, 5, 8, 13]) {
    const { page, run, xp, co, settle } = setup({ seed });
    const a = await page(1);
    a.op({ op: "quick", mode: "duel", rounds: 1 });
    await a.enter(a.last("room").room.code);
    await settle(); // (their strength, read from the chain)
    // (a person gets their guard up half the time)
    let k = 0;
    a.meet = () => (k++ % 2 ? "block" : "hit");
    run(COUNT_MS + ROUND_MS + BREAK_MS + 1000, [a], brawler(a));
    const res = a.last("over").res, me = res.table.find((r) => r.id === a.id);
    assert.equal(res.npcs, true);
    assert.ok(me.dmg > 40, `the damage is counted (${me.dmg})`);
    assert.ok(res.table.find((r) => r.npc).colors.primary, "the results screen has their colors");
    if (res.winner === me.side) won++;
    assert.ok(a.heard("ouch").some((m) => m.p.res === "block" || m.p.res === "hit"));
    assert.ok(xp.some(([acc, kind]) => acc === 1 && kind === "colosseumMatch"));
    assert.deepEqual(co.board(1).board, [], "a fight with computer fighters is on nobody's board");
  }
  assert.ok(won >= 3, `a fair fighter mostly wins (${won} of 4)`);
});

test("a parry throws them back: they reel, and the next blow costs them more", () => {
  const minds = createMinds({ random: () => 0.99 });
  const b = { mind: minds.fresh(0), hp: 200, mhp: 200, alive: true };
  minds.place(b, [CENTER.x, CENTER.z, 0], 0);
  const plain = minds.struck(b, { raw: 20, x: CENTER.x, z: CENTER.z + 2, t: 10_000 }).dmg;
  minds.parried(b, 20_000);
  const open = minds.struck(b, { raw: 20, x: CENTER.x, z: CENTER.z + 2, t: 20_300 }).dmg;
  assert.ok(open >= plain * 1.4, `${open} after a parry, ${plain} before`);
  const S = { list: [b, { account: 1, alive: true, at: { x: CENTER.x, z: CENTER.z + 1.5, t: 20_400 }, mhp: 100 }], teams: false, t: 20_400, dt: 0.1, emit: () => assert.fail("no swing while it reels"), onHit: () => assert.fail("no hit") };
  minds.step(S);
  assert.equal(b.mind.a, 78, "it shows");
});

test("a live player comes first: the next quick fight of the mode joins the one going, and it starts afresh with both", async () => {
  const { page, run, co } = setup();
  const a = await page(1), b = await page(2), c = await page(3);
  a.op({ op: "quick", mode: "duel", rounds: 3 });
  const code = a.last("room").room.code;
  await a.enter(code);
  run(COUNT_MS + 1000, [a]);
  c.op({ op: "quick", mode: "ffa", rounds: 1 });
  assert.notEqual(c.last("room").room.code, code, "another mode: a fight of its own");
  b.op({ op: "quick", mode: "duel" });
  assert.equal(b.last("room").room.code, code);
  assert.equal(b.last("room").role, "watcher", "in the stands till the round is over");
  assert.match(b.says().at(-1), /live fight/i);
  assert.match(a.says().at(-1), /@player2/);
  await b.enter(code);
  run(ROUND_MS + BREAK_MS + 1000, [a, b]);
  const f = fightOf(a);
  assert.deepEqual(f.fighters.map((x) => x.name).sort(), ["@player1", "@player2"], "the computer fighter gave up its place");
  assert.equal(f.round, 1);
  assert.ok(a.heard("leave").some((m) => m.id > 1e9), "and left the sand");
  assert.equal(b.last("room").role, "fighter");
  assert.equal(co.rooms.get(code).members.length, 2);
  // full now: a third gets a fight of their own
  c.op({ op: "leave" });
  c.op({ op: "quick", mode: "duel" });
  assert.notEqual(c.last("room").room.code, code);
});

test("a hosted party: only when its host asks, together against them, and never for a stake", async () => {
  const { page, run } = setup();
  const a = await page(1), b = await page(2);
  a.op({ op: "new", mode: "teams", rounds: 1 });
  const code = a.last("room").room.code;
  a.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "room", "a party waits for its Frens unless it's asked not to");
  b.op({ op: "join", code });
  b.op({ op: "team", team: 0 });
  b.op({ op: "set", fill: true });
  assert.equal(b.last("room").room.fill, false, "the host's to ask");
  a.op({ op: "set", fill: true });
  a.op({ op: "team", team: 0 });
  a.op({ op: "ready", ready: true });
  run(1100, []);
  b.op({ op: "ready", ready: true });
  const f = fightOf(a);
  assert.equal(f.fighters.length, 6);
  assert.deepEqual(f.fighters.filter((x) => !x.npc).map((x) => x.team), [0, 0], "two Frens on one side");
  assert.equal(f.fighters.filter((x) => x.npc && x.team === 1).length, 3);
});

test("a guest fights computer fighters in a party of their own: their moves and blows pass, their words don't", async () => {
  const { page, run, realm, co } = setup({ seed: 5 });
  const g = await page(0), a = await page(1);
  g.op({ op: "new", mode: "duel" });
  assert.match(g.says().at(-1), /Send ID/, "hosting a party still needs one");
  g.op({ op: "quick", mode: "duel", rounds: 1 });
  const R = g.last("room"), code = R.room.code;
  assert.equal(R.role, "fighter");
  assert.ok(R.seat?.length > 20);
  a.op({ op: "quick", mode: "duel" });
  assert.notEqual(a.last("room").room.code, code, "nobody live is put in with a guest");
  assert.equal(a.last("room").seat, undefined);
  // without the pass a guest's socket there only watches
  const w = await page(0);
  w.op({ op: "watch", code });
  await w.enter(code, "made-up");
  assert.equal(w.rs.sent.find((m) => m.e === "hello").seat, undefined);
  await g.enter(code, R.seat);
  assert.equal(g.rs.sent.find((m) => m.e === "hello").seat, true);
  g.meet = () => "block";
  let n = 0;
  run(COUNT_MS + 6000, [g], (t) => (brawler(g)(t), n++ % 20 || g.frame("chat", { msg: "hello" })));
  assert.ok(w.heard("move").some((m) => m.id === g.conn), "the stands see them move");
  assert.equal(w.heard("chat").filter((m) => m.id === g.conn).length, 0, "a guest's words go nowhere");
  assert.ok(g.heard("ouch").length, "their blows land");
  w.frame("hit", { to: g.conn, dmg: 50 });
  assert.equal(g.heard("hit").filter((m) => m.id === w.conn).length, 0, "a watcher's don't");
  // their page goes: so does the fight
  g.ws.emit("close");
  assert.equal(co.rooms.has(code), false);
  assert.ok(realm.stats);
});

test("a knockout by one of them is theirs; with nobody live left standing the round is called soon", async () => {
  const { page, run } = setup({ seed: 21 });
  const a = await page(1);
  a.op({ op: "quick", mode: "ffa", rounds: 1 });
  await a.enter(a.last("room").room.code);
  run(COUNT_MS + 400, [a]);
  for (let k = 0; k < 900 && !a.ko; k++) run(100, [a]);
  assert.ok(a.ko, "in the end one of them gets you");
  const f = fightOf(a), left = f.stage === "fight" ? COLOSSEUM.quietMs + 600 : 0;
  run(left, [a]);
  assert.equal(fightOf(a).stage, "break", "no long wait on the sand");
  run(BREAK_MS + 600, [a]);
  const res = a.last("over").res;
  assert.ok(res.table.some((r) => r.npc && r.kos > 0));
});

test("a restart takes a fight with computer fighters up where it stood; a guest's ends", async () => {
  const one = setup({ seed: 9 });
  const a = await one.page(1), g = await one.page(0);
  a.op({ op: "quick", mode: "ffa", rounds: 3 });
  g.op({ op: "quick", mode: "duel" });
  const code = a.last("room").room.code, guestCode = g.last("room").room.code;
  await a.enter(code);
  one.run(COUNT_MS + 3000, [a]);
  const names = fightOf(a).fighters.map((x) => x.name);
  one.co.save();
  const two = setup({ seed: 10, st: one.st, clock: one.clock });
  two.co.load();
  assert.equal(two.co.rooms.has(guestCode), false);
  const b = await two.page(1);
  b.op({ op: "join", code, back: true });
  b.id = b.last("room").you;
  assert.deepEqual(fightOf(b).fighters.map((x) => x.name), names);
  await b.enter(code);
  assert.equal(two.draft.busy().length, 4, "still theirs in the draft");
  two.run(6000, [b]);
  assert.equal(fightOf(b).hold, undefined, "on again");
  const before = b.heard("move").length;
  two.run(1000, [b]);
  assert.ok(b.heard("move").length > before, "and they move");
});
