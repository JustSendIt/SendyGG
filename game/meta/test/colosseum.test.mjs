// The Send Colosseum (game/meta/colosseum.mjs, public/js/meta/colosseum/rules.js): parties by code in one code space
// with Send Sports and Send Golf, only a Send ID fights (a guest, a full party or a fight under way: the stands), the
// party's realm room opens only to the party, a fight starts when every fighter is ready, blows pass only in a round's
// fight between standing fighters on the sand who aren't team-mates, a page that never owns up to its hits still goes
// down, and rounds add up to a winner and a scoreboard (and the board on disk); then the party's room again for a rematch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PACE, createRealm } from "../realm.mjs";
import { createColosseum, roomOf } from "../colosseum.mjs";
import { createPets } from "../pets.mjs";
import { PET } from "../../public/js/meta/pets/rules.js";
import { CENTER, COUNT_MS, BREAK_MS, ROUND_MS, SAND, allPads, inSand, matchWinner, need, onSand, pads, roundWinner, seat, PODIUM } from "../../public/js/meta/colosseum/rules.js";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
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

function setup({ codeTaken = () => false, petOn = [] } = {}) {
  const clock = clockAt();
  const st = store(clock);
  const looks = { 1: { name: "Zip", tint: "lime", level: 3 } };
  for (const a of petOn) looks[a] = { ...(looks[a] ?? {}), worn: Array.from({ length: 16 }, (_, i) => (i === 8 ? String(150 + a) : "0")) };
  const pets = createPets({ lookOf: async (a) => looks[a] ?? null, clock });
  const realm = createRealm({ db: st.db, chain, sessions: fakeSessions(), facts: fakeFacts(), catalogue: CATALOGUE, pets, clock });
  const co = createColosseum({ db: st.db, realm, pets, clock, codeTaken, lookOf: async (a) => looks[a] ?? null, random: (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })() });
  // a page: its party socket (as Send ID `account`, 0 a guest) and, once in a party, its realm room
  async function page(account) {
    const ws = fakeSocket();
    await co.connect(ws, reqAs(account), async (req) => (account ? { account, name: `@player${account}` } : null));
    const p = { account, ws, rs: null, id: null, conn: null };
    p.op = (m) => ws.emit("message", Buffer.from(JSON.stringify(m)));
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.says = () => ws.sent.filter((m) => m.op === "say").map((m) => m.text);
    p.enter = async (code) => {
      p.rs = fakeSocket();
      await realm.connect(p.rs, reqAs(account), new URL(`http://x/api/rh/realm?room=${roomOf(code)}`));
      p.conn = p.rs.sent.find((m) => m.e === "hello")?.id ?? null;
      return p.rs;
    };
    p.frame = (e, payload) => p.rs.emit("message", Buffer.from(JSON.stringify({ e, p: payload })), false);
    p.id = ws.sent[0].you;
    return p;
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { clock, st, realm, co, page, settle };
}
const fightOf = (p) => p.last("fight")?.f;

test("the stadium's shape: the trapdoors stand on the sand, the stands' seats off it", () => {
  assert.ok(inSand(CENTER.x, CENTER.z) && !inSand(CENTER.x + SAND.a + 0.5, CENTER.z) && !inSand(CENTER.x, CENTER.z + SAND.b + 0.5));
  for (const [x, z] of [...pads(2), ...pads(8), ...pads(8, [0, 0, 0, 0, 1, 1, 1, 1]), ...allPads()]) assert.ok(inSand(x, z, 2), `pad ${x},${z} on the sand`);
  const t = pads(4, [0, 1, 0, 1]);
  assert.ok(t[0][0] < CENTER.x && t[1][0] > CENTER.x, "each team on its own half");
  for (let i = 0; i < 60; i++) {
    const [x, y, z] = seat(i), ang = Math.atan2((z - CENTER.z) / SAND.b, (x - CENTER.x) / SAND.a);
    assert.ok(!inSand(x, z) && y > PODIUM.h && !onSand(x, z, y), `seat ${i} in the stands`);
    assert.ok(Math.abs(Math.sin(ang)) > 0.25 && Math.abs(Math.cos(ang)) > 0.15, `seat ${i} clear of the gates and the boxes`);
  }
});

test("rounds and matches: the last side standing, the most health at the bell, best of n", () => {
  const f = (key, team, alive, hp = 100) => ({ key, team, alive, hp, mhp: 100 });
  assert.equal(roundWinner([f("1", 0, true), f("2", 1, false)], false), "f1");
  assert.equal(roundWinner([f("1", 0, true), f("2", 1, true)], false), null);
  assert.equal(roundWinner([f("1", 0, true, 30), f("2", 1, true, 60)], false, true), "f2", "at the bell: the most health left");
  assert.equal(roundWinner([f("1", 0, true, 50), f("2", 1, true, 50)], false, true), "draw");
  assert.equal(roundWinner([f("1", 0, true), f("2", 0, false), f("3", 1, false), f("4", 1, false)], true), "t0");
  assert.equal(roundWinner([f("1", 0, false), f("2", 1, false)], false), "draw");
  assert.equal(need(3), 2);
  assert.equal(matchWinner({ a: 2, b: 0 }, 2, 3), "a");
  assert.equal(matchWinner({ a: 1, b: 1 }, 2, 3), null);
  assert.equal(matchWinner({ a: 1, b: 1, c: 1 }, 3, 3, { a: { kos: 2 }, b: { kos: 3 }, c: { kos: 1 } }), "b", "a tie after the rounds: knockouts");
  assert.equal(matchWinner({ a: 1, b: 1 }, 3, 3, { a: { kos: 1, dmg: 10 }, b: { kos: 1, dmg: 10 } }), "draw");
});

test("a party: a Send ID hosts, friends join by code, a guest or a full duel watches, the realm room is the party's alone", async () => {
  const { co, page, settle, st } = setup({ codeTaken: (c) => (c === "GOLFER" ? "golf" : c === "BALLER" ? "soccer" : false) });
  const guest = await page(0);
  guest.op({ op: "new", mode: "duel" });
  assert.match(guest.says().at(-1), /Send ID/);
  const a = await page(1), b = await page(2), c = await page(3), stranger = await page(4);
  a.op({ op: "new", mode: "duel", rounds: 3 });
  const code = a.last("room").room.code;
  assert.match(code, /^[A-Z]{6}$/);
  b.op({ op: "join", code: `https://sendy.gg/colosseum?party=${code.toLowerCase()}` });
  assert.match(b.says().at(-1), /six letters/, "a link is no code");
  b.op({ op: "join", code: ` ${code.toLowerCase()} ` });
  assert.equal(b.last("room").role, "fighter");
  c.op({ op: "join", code });
  assert.equal(c.last("room").role, "watcher", "a duel is two: the third watches");
  guest.op({ op: "join", code });
  assert.equal(guest.last("room").role, "watcher");
  await settle();
  assert.deepEqual(a.last("room").room.members.map((m) => [m.name, m.team]), [["@player1", 0], ["@player2", 1]]);
  assert.equal(a.last("room").room.members[0].look?.name, "Zip", "each fighter's Sendling");
  // the realm room: the party's own Send IDs (and guests, who send nothing); nobody else, and no party, no room
  assert.equal((await a.enter(code)).closed, null);
  assert.equal((await guest.enter(code)).closed, null);
  assert.equal((await stranger.enter(code)).closed?.code ?? stranger.rs.closed, 4003, "not in the party");
  assert.ok((await stranger.enter("ZZZZZZ")).closed, "no such party");
  // other parties' codes send you to their pages
  stranger.op({ op: "join", code: "golfer" });
  assert.deepEqual(stranger.last("elsewhere"), { op: "elsewhere", code: "GOLFER", page: "golf" });
  stranger.op({ op: "join", code: "ABCD" });
  assert.match(stranger.says().at(-1), /six letters, like ABCDEF/, "a code is six letters now");
  stranger.op({ op: "join", code: "BALLER" });
  assert.equal(stranger.last("elsewhere").page, "soccer");
  assert.ok(co.has(code));
  // the host can't fight alone: everyone leaving ends it (the watchers too)
  a.op({ op: "leave" });
  b.op({ op: "leave" });
  assert.equal(co.has(code), false);
  assert.equal(c.last("room").room, null);
  st.close();
});

test("a duel: the trapdoors, blows only in the fight, a knockout takes the round, two rounds the match; then a rematch", async () => {
  const { co, clock, page, settle, st } = setup();
  const a = await page(1), b = await page(2), w = await page(3);
  a.op({ op: "new", mode: "duel", rounds: 3 });
  const code = a.last("room").room.code;
  b.op({ op: "join", code });
  w.op({ op: "watch", code });
  for (const p of [a, b, w]) await p.enter(code);
  await settle(); // (the fighters' on-chain caps)
  a.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "room", "one ready isn't everyone");
  b.op({ op: "ready", ready: true });
  let f = fightOf(w);
  assert.equal(f.stage, "count");
  assert.equal(f.round, 1);
  assert.equal(f.fighters.length, 2);
  const [pa, pb] = f.fighters.map((x) => x.pad);
  const at = (p, [x, z], y = 0) => p.frame("move", { x, z, y, hp: 150, mhp: 150 });
  at(a, pa);
  at(b, pb);
  const hits = () => w.rs.sent.filter((m) => m.e === "hit").length;
  const hit = (dmg = 20, p = {}) => (clock.advance(200), a.frame("hit", { to: b.conn, dmg, ...p }));
  at(a, [CENTER.x, CENTER.z]);
  at(b, [CENTER.x + 2, CENTER.z]);
  hit();
  assert.equal(hits(), 0, "no blows on the trapdoors");
  clock.advance(COUNT_MS);
  co.tick();
  f = fightOf(w);
  assert.equal(f.stage, "fight");
  assert.equal(f.fighters.find((x) => x.id === b.id).mhp, 150, "a fighter's own top health");
  assert.equal(f.fighters.find((x) => x.id === b.id).conn, b.conn, "each fighter's realm id, for the pages");
  at(a, [CENTER.x, CENTER.z]);
  at(b, [CENTER.x + 2, CENTER.z]);
  hit();
  assert.equal(hits(), 1, "a blow in reach passes");
  hit(5000);
  assert.equal(hits(), 1, "harder than the attacker's stats: dropped");
  at(b, [CENTER.x + 9, CENTER.z]);
  hit();
  assert.equal(hits(), 1, "out of reach: dropped");
  w.frame("hit", { to: b.conn, dmg: 20 });
  assert.equal(hits(), 1, "a watcher lands nothing");
  at(b, [CENTER.x + 2, CENTER.z]);
  b.frame("ouch", { dmg: 60, hp: 90, mhp: 150 });
  f = fightOf(w);
  co.tick();
  f = fightOf(w);
  assert.equal(f.fighters.find((x) => x.id === b.id).hp, 90);
  assert.equal(f.fighters.find((x) => x.id === a.id).dmg, 60, "what the blow cost goes to the one who landed it");
  b.frame("ko", {});
  f = fightOf(w);
  assert.equal(f.stage, "break");
  assert.equal(f.roundWinner, `f1`);
  assert.equal(f.fighters.find((x) => x.id === a.id).kos, 1);
  assert.equal(f.winner, null, "best of three: one round isn't the match");
  clock.advance(BREAK_MS);
  co.tick();
  f = fightOf(w);
  assert.deepEqual([f.round, f.stage], [2, "count"]);
  assert.ok(f.fighters.every((x) => x.alive && x.hp === x.mhp), "everyone up again, full");
  clock.advance(COUNT_MS);
  co.tick();
  // round two: B's page never owns up to a hit; the server's own count puts it down anyway
  at(a, [CENTER.x, CENTER.z]);
  at(b, [CENTER.x + 1.5, CENTER.z]);
  let n = 0;
  while (fightOf(w).stage === "fight" && n++ < 200) {
    at(a, [CENTER.x, CENTER.z]);
    at(b, [CENTER.x + 1.5, CENTER.z]);
    hit(80);
  }
  assert.ok(n > 4 && n < 200, `down after ${n} unanswered blows`);
  f = fightOf(w);
  assert.equal(f.winner, "f1", "two rounds: the match");
  clock.advance(BREAK_MS);
  co.tick();
  const over = w.last("over").res;
  assert.equal(over.winner, "f1");
  assert.match(over.line, /@player1 wins 2–0/);
  assert.deepEqual(over.table.map((r) => [r.name, r.wins, r.kos, r.downs]), [["@player1", 2, 2, 0], ["@player2", 0, 0, 2]]);
  // the board keeps it: the winner first, each Send ID's own record
  const bd = co.board(2);
  assert.deepEqual(bd.board.map((r) => [r.account, r.played, r.won, r.kos, r.downs]), [[1, 1, 1, 2, 0], [2, 1, 0, 0, 2]]);
  assert.deepEqual({ ...bd.mine }, { played: 1, won: 0, kos: 0, downs: 2 });
  // today's and this week's boards have it too; the results screen's rows came with the over message
  for (const span of ["today", "week"]) assert.deepEqual(co.board(2, span).board.map((r) => r.account), [1, 2], span);
  // Play again on the results screen: a fighter's tap there is kept, so they are ready when the room comes back and
  // the other's one tap starts the rematch
  a.op({ op: "ready", ready: true });
  clock.advance(16_000);
  co.tick();
  const room = a.last("room").room;
  assert.equal(room.phase, "room", "the party's room again, for a rematch");
  assert.deepEqual(room.members.map((m) => [m.name, Boolean(m.ready)]), [["@player1", true], ["@player2", false]]);
  assert.match(room.last.line, /wins/);
  b.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "live", "the rematch is on");
  st.close();
});

test("a team fight: team-mates can't hurt each other, the last team standing, the bell", async () => {
  const { clock, co, page, settle, st } = setup();
  const ps = await Promise.all([1, 2, 3, 4].map((a) => page(a)));
  ps[0].op({ op: "new", mode: "teams", rounds: 1 });
  const code = ps[0].last("room").room.code;
  for (const p of ps.slice(1)) p.op({ op: "join", code });
  const teams = ps[0].last("room").room.members.map((m) => m.team);
  assert.deepEqual(teams, [0, 1, 0, 1], "the teams fill evenly");
  for (const p of ps) await p.enter(code);
  await settle();
  ps[0].op({ op: "set", mode: "duel" });
  assert.match(ps[0].says().at(-1), /2 fighters/, "four can't duel");
  for (const p of ps) p.op({ op: "ready", ready: true });
  clock.advance(COUNT_MS);
  co.tick();
  const [a, b, c] = ps; // a and c are Lime, b Magenta
  const near = () => [a, b, c, ps[3]].forEach((p, i) => p.frame("move", { x: CENTER.x + i, z: CENTER.z, y: 0 }));
  near();
  const hits = () => ps[3].rs.sent.filter((m) => m.e === "hit").length;
  clock.advance(200);
  a.frame("hit", { to: b.conn, dmg: 10 });
  assert.equal(hits(), 0, "a fighter that only just appeared at its spot: no blow from it for two seconds");
  clock.advance(PACE.holdMs);
  a.frame("hit", { to: c.conn, dmg: 10 });
  assert.equal(hits(), 0, "a team-mate: dropped");
  clock.advance(200);
  a.frame("hit", { to: b.conn, dmg: 10 });
  assert.equal(hits(), 1);
  b.frame("ko", {});
  assert.equal(fightOf(a).stage, "fight", "Magenta still has one standing");
  // the bell: the most health left takes the round
  near();
  a.frame("ouch", { dmg: 0, hp: 40, mhp: 100 });
  ps[3].frame("ouch", { dmg: 0, hp: 90, mhp: 100 });
  clock.advance(ROUND_MS);
  co.tick();
  assert.equal(fightOf(a).roundWinner, "t0", "Lime: two standing beat one at 90%");
  assert.equal(fightOf(a).winner, "t0");
  clock.advance(BREAK_MS);
  co.tick();
  assert.match(a.last("over").res.line, /Lime wins 1–0/);
  st.close();
});

test("a fighter who runs off the sand is down; one who leaves mid-fight hands the other side the match", async () => {
  const { clock, co, page, settle, st } = setup();
  const a = await page(1), b = await page(2);
  a.op({ op: "new", mode: "ffa", rounds: 5 });
  const code = a.last("room").room.code;
  b.op({ op: "join", code });
  await b.enter(code);
  await settle();
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  clock.advance(COUNT_MS);
  co.tick();
  // a fighter who runs out of the sand (a page that doesn't hold it in) is down after three seconds
  b.frame("move", { x: CENTER.x - SAND.a - 4, z: CENTER.z, y: 0 });
  clock.advance(3100);
  b.frame("move", { x: CENTER.x - SAND.a - 5, z: CENTER.z, y: 0 });
  assert.equal(fightOf(a).roundWinner, "f1", "out through the gate: down");
  clock.advance(BREAK_MS);
  co.tick();
  clock.advance(COUNT_MS);
  co.tick();
  b.op({ op: "leave" });
  assert.equal(fightOf(a).winner, "f1");
  clock.advance(BREAK_MS);
  co.tick();
  assert.equal(a.last("over").res.winner, "f1");
  st.close();
});

test("pets in a party's fight: a fighter hit with a pet has it hit back, the same for any pet; it never knocks out or credits anyone", async () => {
  const { co, clock, page, settle, st } = setup({ petOn: [2] });
  const a = await page(1), b = await page(2), w = await page(3);
  a.op({ op: "new", mode: "duel", rounds: 1 });
  const code = a.last("room").room.code;
  b.op({ op: "join", code });
  w.op({ op: "watch", code });
  for (const p of [a, b, w]) await p.enter(code);
  await settle();
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  const at = (p, [x, z]) => p.frame("move", { x, z, y: 0, hp: 150, mhp: 150 });
  clock.advance(COUNT_MS);
  co.tick();
  at(a, [CENTER.x, CENTER.z]);
  at(b, [CENTER.x + 2, CENTER.z]);
  const pets = () => w.rs.sent.filter((m) => m.e === "pet").map((m) => m.p);
  clock.advance(PACE.holdMs); // (they have stood there a moment: realm.mjs paced)
  a.frame("hit", { to: b.conn, dmg: 20 });
  await Promise.resolve();
  assert.deepEqual(pets(), [{ owner: b.conn, to: a.conn, dmg: PET.pvp }], "b's pet hits a back, everyone sees it");
  clock.advance(200);
  a.frame("hit", { to: b.conn, dmg: 20 });
  await Promise.resolve();
  assert.equal(pets().length, 1, "once a cooldown");
  // a's page owns up to the pet's blow: its health goes down, nobody's damage goes up
  a.frame("ouch", { dmg: PET.pvp, hp: 94, mhp: 100, pet: true });
  co.tick();
  const f = w.ws.sent.filter((m) => m.op === "fight").at(-1).f;
  assert.equal(f.fighters.find((x) => x.id === a.id).hp, 94);
  assert.equal(f.fighters.find((x) => x.id === b.id).dmg, 0, "a pet's blow credits nobody");
  clock.advance(PET.cooldownMs);
  b.frame("hit", { to: a.conn, dmg: 20 });
  await Promise.resolve();
  assert.equal(pets().length, 1, "a wears no pet: nothing hits b back");
  st.close();
});

test("colosseum: wrong codes are counted (ten in ten minutes, then the page waits, told nothing about a code), and a flood of frames is cut off unread", async () => {
  const { clock, st, co, page } = setup();
  const host = await page(1), guesser = await page(0), friend = await page(2);
  host.op({ op: "new", mode: "duel" });
  const code = host.last("room").room.code;
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (let i = 0; i < 10; i++) {
    clock.advance(400);
    guesser.op({ op: "join", code: "QZQZ" + L[i] + L[(i * 5) % 24] });
    assert.match(guesser.says().at(-1), /^No party has the code/, `miss ${i + 1}`);
  }
  clock.advance(400);
  guesser.op({ op: "watch", code });
  assert.match(guesser.says().at(-1), /^Too many wrong codes/);
  assert.equal(guesser.last("room"), undefined, "the right code opens nothing for it now");
  clock.advance(400);
  friend.op({ op: "join", code });
  assert.equal(friend.last("room").room.code, code, "nobody else is slowed");
  clock.advance(10 * 60_000 + 1000);
  guesser.op({ op: "watch", code });
  assert.equal(guesser.last("room").room.code, code, "ten minutes on, the count has ended");
  // a flood: the lobby's buttons are a few frames a second; 240 at once are read, the next thirty are not, and it closes
  const flooder = await page(0);
  let read = 0;
  const frame = { toString: () => (read++, JSON.stringify({ op: "leave" })) };
  for (let i = 0; i < 240; i++) flooder.ws.emit("message", frame);
  assert.equal(read, 240);
  for (let i = 0; i < 30; i++) flooder.ws.emit("message", frame);
  assert.equal(read, 240, "dropped before they were read");
  assert.equal(flooder.ws.closed?.code, 1008);
  assert.equal(co.rooms.has(code), true);
  st.close();
});

test("the Colosseum: the host locks the party ({ op: \"lock\", on }): nobody new fights or watches, those inside still change seats, and the lock passes with the host", async () => {
  const { st, page } = setup();
  const host = await page(1), friend = await page(2), late = await page(3), guest = await page(0);
  host.op({ op: "new", mode: "ffa" });
  const code = host.last("room").room.code;
  assert.equal(host.last("room").room.locked, false);
  friend.op({ op: "join", code });
  friend.op({ op: "lock", on: true });
  assert.match(friend.says().at(-1), /host locks and unlocks/);
  host.op({ op: "lock", on: true });
  assert.equal(host.last("room").room.locked, true);
  assert.equal(friend.last("room").room.locked, true);
  // nobody new: to fight, to watch, by code in any case
  late.op({ op: "join", code });
  assert.equal(late.says().at(-1), PARTY_LOCKED);
  late.op({ op: "watch", code });
  assert.equal(late.says().at(-1), PARTY_LOCKED);
  guest.op({ op: "watch", code: code.toLowerCase() });
  assert.equal(guest.says().at(-1), "This party is locked. Ask the host to unlock it.");
  assert.equal(host.last("room").room.members.length, 2);
  assert.equal(host.last("room").room.watchers.length, 0);
  // one inside changes seats (to the stands and back)
  friend.op({ op: "watch", code });
  assert.equal(host.last("room").room.watchers.length, 1);
  friend.op({ op: "join", code });
  assert.equal(host.last("room").room.members.length, 2);
  // the host leaves: the party and its lock are the next fighter's
  host.op({ op: "leave" });
  assert.equal(friend.last("room").room.host, friend.id);
  assert.equal(friend.last("room").room.locked, true);
  late.op({ op: "join", code });
  assert.equal(late.says().at(-1), PARTY_LOCKED);
  friend.op({ op: "lock", on: false });
  late.op({ op: "join", code });
  assert.equal(late.last("room").room.code, code, "unlocked: in");
  st.close();
});

test("a dropped fighter: the fight stands still for them, they're back where they stood from any page, and past their minute they've left", async () => {
  const { co, clock, page, settle, st } = setup();
  try {
    const a = await page(1), b = await page(2);
    a.op({ op: "new", mode: "duel", rounds: 3 });
    const code = a.last("room").room.code;
    b.op({ op: "join", code });
    for (const p of [a, b]) await p.enter(code);
    await settle();
    for (const p of [a, b]) p.op({ op: "ready", ready: true });
    const at = (p, x) => p.frame("move", { x: CENTER.x + x, z: CENTER.z, y: 0, hp: 150, mhp: 150 });
    at(a, 0), at(b, 2);
    clock.advance(COUNT_MS);
    co.tick();
    at(a, 0), at(b, 2);
    b.frame("ouch", { dmg: 60, hp: 90, mhp: 150 });
    clock.advance(5000);
    co.tick();
    const left = fightOf(a).left, id = b.last("room").you;
    b.ws.close(1006, "");
    const wait = (ms) => {
      for (let k = 0; k < ms; k += 200) clock.advance(200), co.tick();
    };
    wait(20_000);
    let f = fightOf(a);
    assert.equal(f.stage, "fight");
    assert.equal(f.left, left, "its clock stands still");
    assert.deepEqual(f.hold.for, ["@player2"]);
    assert.ok(f.hold.ms > 35_000 && f.hold.ms <= 41_000, `${f.hold.ms} of their minute left`);
    assert.equal(f.fighters.find((x) => x.id === id).gone, false);
    a.frame("hit", { to: b.conn, dmg: 20 });
    // a restart in the middle of it
    co.save();
    const two = createColosseum({ db: st.db, clock });
    two.load();
    const R = [...two.rooms.values()][0];
    assert.deepEqual([R.code, R.phase, R.match.round, [...R.match.fighters.values()].map((x) => x.hp)], [code, "live", 1, [150, 90]]);
    // back on a new page: their own place, health and spot, a count, and the fight goes on
    const b2 = await page(2);
    b2.op({ op: "join", code, back: true });
    assert.equal(b2.last("room").role, "fighter");
    assert.equal(b2.last("room").you, id);
    f = fightOf(b2);
    assert.equal(f.fighters.find((x) => x.id === id).hp, 90);
    assert.deepEqual(f.back, { x: CENTER.x + 2, z: CENTER.z });
    wait(400);
    assert.ok(fightOf(a).hold.ms > 2000, "a count first");
    wait(3400);
    assert.equal(fightOf(a).hold, undefined);
    assert.ok(Math.abs(fightOf(a).left - left) < 1500);
    // gone again, for longer than what's left of their minute: they have left, and the fight is the other's
    b2.ws.close(1006, "");
    wait(50_000);
    assert.equal(a.last("over").res.walkover, true);
    const c = await page(2);
    c.op({ op: "join", code: "ZZZZZZ", back: true });
    assert.equal(c.last("gone").code, "ZZZZZZ");
  } finally {
    st.close();
  }
});

test("a fight that breaks ends alone: its fighters are told and out of it, the next one fights on; one in the save that can't be read is let go alone", async () => {
  const { co, clock, page, settle, st } = setup();
  try {
    const duel = async (m, n) => {
      const a = await page(m), b = await page(n);
      a.op({ op: "new", mode: "duel", rounds: 3 });
      const code = a.last("room").room.code;
      b.op({ op: "join", code });
      for (const p of [a, b]) await p.enter(code);
      await settle();
      for (const p of [a, b]) p.op({ op: "ready", ready: true });
      assert.equal(a.last("room").room.phase, "live");
      return { a, b, code };
    };
    const one = await duel(1, 2), two = await duel(3, 4);
    co.rooms.get(one.code).match.fighters = null;
    for (let k = 0; k < 40; k++) clock.advance(200), co.tick();
    assert.deepEqual([...co.rooms.keys()], [two.code]);
    for (const p of [one.a, one.b]) {
      assert.equal(p.last("room").room, null);
      assert.match(p.says().at(-1), /broke/);
    }
    assert.equal(fightOf(two.a).stage, "fight");
    const again = await duel(1, 2);
    co.save();
    const row = co.rooms.get(again.code);
    assert.ok(row);
    row.match.fighters = 7;
    co.save();
    const next = createColosseum({ db: st.db, clock });
    next.load();
    assert.deepEqual([...next.rooms.keys()], [two.code]);
  } finally {
    st.close();
  }
});
