// Send Golf (UNIVERSE.md §4 "Send Golf"): the course (18 holes, par 72, real lengths, every hole a Send name), the ball
// as a real one flies, lands and rolls (the bag's carries, the green's speed, wind, lies, water and out of bounds, the
// cup), and the server's rounds: shots only it plays, holes in order, groups taking turns, the board of full rounds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOUNDS, CUP, buildCourse, waterLevel } from "../../public/js/golf/course.js";
import { CLUBS, CLUB, DEFAULT_BAG, GRASS, caddyRead, playShot } from "../../public/js/golf/physics.js";
import { Readable } from "node:stream";
import { GOLF, createGolf, golfRoute } from "../golf.mjs";
import { CODE_MISSES_TEXT, createCodeMisses } from "../codemiss.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt, store } from "./helpers.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";

const C = buildCourse();
const flat = (lie = "fairway") => ({ heightAt: () => 0, normalAt: () => [0, 1, 0], lieAt: () => lie, treesNear: () => [] });

test("golf course: 18 holes, par 72, real lengths for their pars, every one a Send name with its number", () => {
  assert.equal(C.holes.length, 18);
  assert.equal(C.par, 72);
  assert.equal(new Set(C.holes.map((h) => h.name)).size, 18);
  const range = { 3: [120, 230], 4: [300, 460], 5: [450, 580] };
  for (const h of C.holes) {
    assert.match(h.name, /Send/, h.name);
    assert.equal(h.title, `${h.n} · ${h.name}`);
    assert.ok(h.length >= range[h.par][0] && h.length <= range[h.par][1], `${h.title}: ${h.length} m for a par ${h.par}`);
    assert.equal(C.lieAt(h.tee.x, h.tee.z), "tee", h.title);
    assert.equal(C.lieAt(h.pin.x, h.pin.z), "green", h.title);
    for (const p of h.line) assert.ok(p.x > BOUNDS.x0 && p.x < BOUNDS.x1 && p.z > BOUNDS.z0 && p.z < BOUNDS.z1);
    for (const w of h.water) assert.ok(waterLevel(h, w) < C.heightAt(w.x + w.ux * w.ra * 1.3, w.z + w.uz * w.ra * 1.3));
  }
  const total = C.holes.reduce((s, h) => s + h.length, 0);
  assert.ok(total > 6000 && total < 7000, `${total} m`);
  for (const t of C.trees) assert.ok(!["fairway", "green", "tee", "fringe"].includes(C.lieAt(t.x, t.z)));
  const lies = new Set();
  for (let x = BOUNDS.x0; x < BOUNDS.x1; x += 7) for (let z = BOUNDS.z0; z < BOUNDS.z1; z += 7) lies.add(C.lieAt(x, z));
  for (const l of ["fairway", "first", "rough", "deep", "bunker", "water", "green", "fringe", "tee", "ob"]) assert.ok(lies.has(l), l);
});

test("golf ball: every club carries what a good player's does; the green runs at stimp 10; wind, lies and curves act as they should", () => {
  for (const c of CLUBS.filter((c) => c.id !== "P")) {
    const r = playShot(flat(), { x: 0, z: 0, lie: "tee" }, { club: c.id, aim: 0, power: 1, acc: 0 }, null);
    const land = r.path.findIndex((p, k) => k > 3 && p[1] < 0.05), carry = r.path[land][2];
    assert.ok(Math.abs(carry - c.carry) / c.carry < 0.08, `${c.name}: ${carry.toFixed(0)} m against ${c.carry}`);
    assert.ok(Math.abs(r.rest.x) < 1, `${c.name} flies straight from a pure strike`);
  }
  const roll = playShot(flat("green"), { x: 0, z: 0, lie: "green" }, { club: "P", aim: 0, power: Math.sqrt(3.05 / 32), acc: 0 }, null).rest.z;
  assert.ok(Math.abs(roll - 3.05) < 0.08, `a stimp putt rolls ${roll}`);
  const seven = (o, lie = "fairway") => playShot(flat(), { x: 0, z: 0, lie }, { club: "7i", aim: 0, power: 1, acc: 0, ...o }, null, o.wind ?? { x: 0, z: 0 }).rest;
  assert.ok(seven({ wind: { x: 0, z: -5 } }).z < seven({}).z - 8, "into the wind it comes up short");
  assert.ok(seven({ wind: { x: 0, z: 5 } }).z > seven({}).z + 4, "downwind it goes on");
  assert.ok(seven({}, "rough").z < seven({}).z - 8, "out of the rough it's shorter");
  // facing +z, left is +x: an early click hooks it left, a late one slices it right; a draw curves left
  assert.ok(seven({ acc: -1 }).x > 6 && seven({ acc: 1 }).x < -6);
  assert.ok(seven({ shape: 1 }).x > seven({ shape: -1 }).x);
  assert.ok(seven({ acc: 3 }).z < seven({}).z * 0.8, "a mishit");
});

test("golf ball: in the cup from close at a good pace, over it when too hard; water is a penalty and a dry drop; out of bounds is stroke and distance", () => {
  const green = flat("green"), pin = { x: 0, z: 1.5 };
  const putt = (power) => playShot(green, { x: 0, z: 0, lie: "green" }, { club: "P", aim: 0, power, acc: 0 }, pin);
  assert.ok(putt(Math.sqrt(1.9 / 32)).holed, "a 1.5 m putt at the right pace drops");
  assert.ok(!putt(0.9).holed, "slammed: it runs over the hole");
  // a real hole with water: a shot hit straight into the pond on the 3rd (Send Gully)
  const h = C.holes[2], w = h.water[0];
  const aim = Math.atan2(w.x - h.tee.x, w.z - h.tee.z), d = Math.hypot(w.x - h.tee.x, w.z - h.tee.z);
  const club = CLUBS.filter((c) => c.id !== "P").sort((a, b) => Math.abs(a.carry - d) - Math.abs(b.carry - d))[0];
  const wet = playShot(C, { ...h.tee, lie: "tee" }, { club: club.id, aim, power: 1, acc: 0 }, h.pin, { x: 0, z: 0 }, () => 0.5);
  assert.equal(wet.lie, "water");
  assert.equal(wet.penalty, 1);
  assert.notEqual(C.lieAt(wet.drop.x, wet.drop.z), "water", "dropped on dry ground");
  // the 9th has white stakes on its right: a big slice over them
  const h9 = C.holes[8], right = Math.atan2(h9.segs[0].ux, h9.segs[0].uz) - 0.5;
  const ob = playShot(C, { ...h9.tee, lie: "tee" }, { club: "D", aim: right, power: 1, acc: 1.2 }, h9.pin, { x: 0, z: 0 }, () => 0.5);
  if (ob.lie === "ob") assert.ok(ob.drop.replay && ob.penalty === 1);
  assert.equal(GRASS.green.mu * 9.81 > 0.5 && GRASS.green.mu * 9.81 < 0.6, true);
  assert.equal(CUP, 0.054);
});

test("golf caddy: the putter on the green with its break, a layup out of reach, never the driver off the deck", () => {
  const h = C.holes[1]; // a par 5
  const tee = caddyRead(C, h, { ...h.tee, lie: "tee" }, DEFAULT_BAG, { x: 0, z: 0 });
  assert.equal(tee.club, "D");
  const mid = { x: (h.tee.x + h.corner.x) / 2, z: h.tee.z + (h.corner.z - h.tee.z) * 0.9 };
  const second = caddyRead(C, h, { ...mid, lie: "fairway" }, DEFAULT_BAG, { x: 0, z: 0 });
  assert.notEqual(second.club, "D");
  const near = { x: h.pin.x + 3, z: h.pin.z + 2, lie: "green" };
  const putt = caddyRead(C, h, near, DEFAULT_BAG, { x: 0, z: 0 });
  assert.equal(putt.club, "P");
  assert.ok(putt.why.length > 3);
});

/** A golf server over a store. */
function golf() {
  const clock = clockAt(), s = store(clock);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const g = createGolf({ db: s.db, clock, random, caddies: [{ id: "sendy", name: "Sendy" }, { id: "ribbit", name: "Ribbit" }] });
  return { clock, s, g, done: () => s.close() };
}
/** Plays a round's current shot as its caddy calls it, a pure strike at the power that distance needs. */
function caddyShot(w, r) {
  const read = w.g.caddy(r.id, r.token), c = CLUB.get(read.club);
  const power = c.id === "P" ? Math.min(1.05, Math.sqrt((read.dist + 0.35) / 32)) : Math.max(0.25, Math.min(1, (Math.min(read.plays, c.carry) / c.carry - 0.3) / 0.7));
  w.clock.advance(GOLF.shotGapMs + 10);
  return w.g.shot(r.id, r.token, { club: read.club, aim: read.aim, power, acc: 0 });
}

test("golf server: a round is played only through it, hole by hole, to a total that's the sum of its holes; full rounds of Send IDs make the board", () => {
  const w = golf();
  try {
    assert.throws(() => w.g.start({ account: 7, name: "@ada" }, { bag: [...DEFAULT_BAG, "3H", "4i"], caddy: "sendy" }), /14/);
    assert.throws(() => w.g.start({ account: 7, name: "@ada" }, { caddy: "nobody" }), /caddy/);
    const r = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy" });
    assert.ok(r.token && r.id);
    assert.throws(() => w.g.shot(r.id, "wrong", { club: "D", aim: 0, power: 1, acc: 0 }), /no such round/);
    assert.throws(() => w.g.shot(r.id, r.token, { club: "3H", aim: 0, power: 1, acc: 0 }), /bag/);
    let state = r, shots = 0;
    while (state.state === 0 && shots < 400) (state = caddyShot(w, { ...state, token: r.token }).round), shots++;
    assert.equal(state.state, 1, "finished");
    assert.equal(state.scores.length, 18);
    assert.equal(state.total, state.scores.reduce((a, v) => a + v, 0));
    assert.ok(state.scores.every((v) => v >= 1 && v <= GOLF.maxStrokes));
    assert.ok(state.total < 72 + 45, `a caddy-led round went ${state.total}`);
    // a guest's round never makes the board
    const gr = w.g.start({ account: 0, name: "Guest" }, { caddy: "ribbit" });
    let gs = gr;
    for (let k = 0; gs.state === 0 && k < 400; k++) gs = caddyShot(w, { ...gs, token: gr.token }).round;
    const board = w.g.board();
    assert.equal(board.length, 1);
    assert.equal(board[0].account, 7);
    assert.equal(board[0].best, state.total);
    assert.throws(() => w.g.shot(r.id, r.token, { club: "D", aim: 0, power: 1, acc: 0 }), /over/);
  } finally {
    w.done();
  }
});

test("golf server: a party meets in its room by code, starts when everyone there is ready, then plays in turn: farthest from the pin first, everyone's ball and last shot seen", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    assert.throws(() => w.g.start({ account: 6, name: "@zed" }, { caddy: "sendy", group: "QQQQQQ", join: true }), /no party has the code QQQQQQ/);
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const b = w.g.start({ account: 8, name: "@bo" }, { caddy: "ribbit", group: code.toLowerCase(), join: true });
    const c = w.g.start({ account: 9, name: "@cy" }, { caddy: "sendy", group: ` ${code.slice(0, 2)} ${code.slice(2)} `, join: true });
    const aim = Math.atan2(C.holes[0].corner.x - C.holes[0].tee.x, C.holes[0].corner.z - C.holes[0].tee.z);
    // the room: nobody swings till it starts; it starts when everyone still in it is ready (one gone quiet doesn't hold it up)
    w.clock.advance(2000);
    assert.throws(() => w.g.shot(a.id, a.token, { club: "D", aim, power: 1, acc: 0 }), /hasn't started/);
    let r = w.g.room(a.id, a.token, true);
    assert.equal(r.party.started, false);
    assert.deepEqual(r.party.members.map((m) => [m.name, m.ready]), [["@ada", true], ["@bo", false], ["@cy", false]]);
    w.clock.advance(GOLF.roomSeenMs + 1000); // @cy's tab went quiet
    w.g.room(a.id, a.token);
    r = w.g.room(b.id, b.token, true);
    assert.equal(r.party.started, true);
    assert.ok(r.round.go && r.party.members.every((m) => m.go));
    // all three on the tee, level: any may go first; then the one still on the tee is away
    w.clock.advance(2000);
    const ra = w.g.shot(a.id, a.token, { club: "D", aim, power: 1, acc: 0 }).round;
    w.clock.advance(2000);
    assert.throws(() => w.g.shot(a.id, a.token, { club: "7i", aim: 0, power: 0.5, acc: 0 }), /@bo or @cy are away/);
    const rb = w.g.shot(b.id, b.token, { club: "PW", aim, power: 0.4, acc: 0 }).round;
    assert.ok(rb.strokes === 1 && ra.strokes === 1);
    const g = w.g.group(code);
    assert.equal(g.members.length, 3);
    assert.equal(g.hole, 0);
    assert.equal(g.open, true, "open while it plays: anyone may still join");
    const mb = g.members.find((m) => m.id === b.id);
    assert.equal(mb.last.club, "PW");
    assert.deepEqual(mb.last.to, [mb.ball.x, mb.ball.z]);
    assert.equal(mb.bag, undefined);
    assert.ok(!("token" in mb));
    assert.deepEqual(g.away, [c.id], "@cy, still on the tee, is away");
    // a solo round needs no room
    const solo = w.g.start({ account: 11, name: "@ed" }, { caddy: "sendy" });
    assert.ok(solo.go);
    assert.throws(() => w.g.room(solo.id, solo.token, true), /solo/);
  } finally {
    w.done();
  }
});

test("golf server: a party's front 9, played in turn to the end: standings kept as it goes, the winner named once all have finished, and no nine on the board", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code, holes: 9 });
    const b = w.g.start({ account: 8, name: "@bo" }, { caddy: "ribbit", group: code, join: true, holes: 18 });
    assert.equal(b.holes, 9, "a joiner plays the party's choice");
    w.g.room(a.id, a.token, true);
    w.g.room(b.id, b.token, true);
    const tok = { [a.id]: a.token, [b.id]: b.token };
    let g = w.g.group(code), shots = 0, mid = null;
    while (!g.result.done && shots < 300) {
      const next = g.members.find((m) => m.state === 0 && (!g.away || g.away.includes(m.id)) && m.hole === g.hole);
      caddyShot(w, { ...next, token: tok[next.id] });
      shots++;
      g = w.g.group(code);
      if (!mid && g.standings.every((x) => x.thru === 4)) mid = g.standings;
    }
    assert.ok(g.result.done, "both finished");
    assert.ok(g.members.every((m) => m.state === 1 && m.scores.length === 9));
    assert.ok(mid && mid[0].par <= mid[1].par, "the standings lead with the best to par");
    const totals = g.members.map((m) => m.total), low = Math.min(...totals);
    assert.deepEqual(g.result.winners.sort(), g.members.filter((m) => m.total === low).map((m) => m.id).sort());
    assert.equal(w.g.board().length, 0, "nine-hole rounds aren't on the board");
    // a finished party takes nobody new, and nobody comes back to a finished round
    assert.throws(() => w.g.start({ account: 9, name: "@cy" }, { caddy: "sendy", group: code, join: true }), /has finished/);
    assert.throws(() => w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code, join: true, round: a.id, token: a.token }), /finished your round/);
  } finally {
    w.done();
  }
});

test("golf server: nobody is stuck waiting: a quiet party goes on, whoever it went on without plays their own way round, and a quiet partner's swing passes", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const b = w.g.start({ account: 8, name: "@bo" }, { caddy: "ribbit", group: code, join: true });
    w.g.room(a.id, a.token, true);
    w.g.room(b.id, b.token, true);
    const tok = { [a.id]: a.token, [b.id]: b.token };
    // play in turn till one has holed out and the other is still on the 1st
    let g = w.g.group(code), shots = 0;
    while (shots++ < 60) {
      const ra = w.g.state(a.id, a.token), rb = w.g.state(b.id, b.token);
      if (ra.hole !== rb.hole) break;
      const next = g.members.find((m) => m.state === 0 && (!g.away || g.away.includes(m.id)));
      caddyShot(w, { ...next, token: tok[next.id] });
      g = w.g.group(code);
    }
    const [ahead, slow] = w.g.state(a.id, a.token).hole > w.g.state(b.id, b.token).hole ? [a, b] : [b, a];
    // the one ahead waits for the party to hole out, and their page says so
    w.clock.advance(GOLF.shotGapMs + 10);
    assert.throws(() => caddyShot(w, { ...w.g.state(ahead.id, ahead.token), token: ahead.token }), /still on the last hole/);
    assert.deepEqual(w.g.group(code, ahead.id, ahead.token).turn, { wait: true, hole: 0 });
    assert.equal(w.g.group(code, slow.id, slow.token).turn, null, "the one still on the hole may swing");
    // the slow one's page is open (it keeps asking) but nobody swings for a while: the party goes on without them
    w.clock.advance(GOLF.turnIdleMs + 1000);
    w.g.group(code, slow.id, slow.token);
    assert.equal(w.g.group(code, ahead.id, ahead.token).turn, null, "a quiet party: tee off on the next");
    caddyShot(w, { ...w.g.state(ahead.id, ahead.token), token: ahead.token });
    // and the one it went on without plays their own way round, holding nobody up and held up by nobody
    assert.equal(w.g.group(code, slow.id, slow.token).turn, null, "behind: their page lets them swing");
    assert.equal(w.g.group(code, ahead.id, ahead.token).turn, null, "the one ahead isn't held up by them (farther as they are)");
    caddyShot(w, { ...w.g.state(slow.id, slow.token), token: slow.token });
    if (w.g.state(slow.id, slow.token).hole < w.g.state(ahead.id, ahead.token).hole) {
      assert.equal(w.g.group(code, ahead.id, ahead.token).turn, null, "nor by them swinging again");
      caddyShot(w, { ...w.g.state(ahead.id, ahead.token), token: ahead.token });
    }
    // a group's page that asks with someone else's token is answered, but no `turn` (and keeps nobody in the party)
    assert.equal("turn" in w.g.group(code, slow.id, ahead.token), false);
  } finally {
    w.done();
  }
});

test("golf server: nobody holds the room up: once ready a while you may start without the rest, who stay in the room and tee off after, holding nobody up", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const b = w.g.start({ account: 8, name: "@bo" }, { caddy: "ribbit", group: code, join: true });
    let r = w.g.room(a.id, a.token, true);
    assert.equal(r.anyway, GOLF.anywayMs, "ready while @bo isn't: a while yet");
    assert.equal(w.g.room(b.id, b.token).anyway, null, "not ready: no starting without the others");
    assert.throws(() => w.g.room(b.id, b.token, undefined, undefined, true), /tap Ready first/);
    w.clock.advance(GOLF.anywayMs - 5000);
    w.g.room(b.id, b.token); // @bo's page is open, but they never tap Ready
    assert.throws(() => w.g.room(a.id, a.token, undefined, undefined, true), /without them in 5 s/);
    // someone new comes in: the wait starts again, so they have a fair chance to ready
    const c = w.g.start({ account: 9, name: "@cy" }, { caddy: "sendy", group: code, join: true });
    w.clock.advance(6000);
    w.g.room(b.id, b.token);
    w.g.room(c.id, c.token, true);
    assert.ok(w.g.room(a.id, a.token).anyway > GOLF.anywayMs - 10_000);
    w.clock.advance(GOLF.anywayMs);
    w.g.room(b.id, b.token);
    w.g.room(c.id, c.token);
    assert.equal(w.g.room(a.id, a.token).anyway, 0);
    r = w.g.room(a.id, a.token, undefined, undefined, true);
    assert.equal(r.party.started, true);
    assert.equal(r.anyway, null);
    assert.deepEqual(r.party.members.map((m) => [m.name, m.go]), [["@ada", true], ["@bo", false], ["@cy", true]]);
    // @bo is still in the room: no swing yet, and never in anyone's way
    assert.throws(() => caddyShot(w, { ...w.g.state(b.id, b.token), token: b.token }), /haven't teed off/);
    const tok = { [a.id]: a.token, [c.id]: c.token };
    for (let k = 0; k < 80; k++) {
      const g = w.g.group(code);
      assert.ok(!g.away?.includes(b.id));
      const on = g.members.filter((m) => m.go && m.state === 0 && m.hole === 0);
      if (!on.length) break;
      const next = on.find((m) => !g.away || g.away.includes(m.id));
      caddyShot(w, { ...next, token: tok[next.id] });
      w.g.room(b.id, b.token); // (still there)
    }
    assert.ok([a, c].every((p) => w.g.state(p.id, p.token).hole === 1), "the party is on the 2nd");
    // now @bo taps Ready: they tee off at once, on the 1st, behind the party: their own way round, holding nobody up
    r = w.g.room(b.id, b.token, true);
    assert.deepEqual([r.round.go, r.round.hole], [true, 0]);
    assert.equal(w.g.group(code, b.id, b.token).turn, null, "behind: they may swing");
    assert.notEqual(w.g.group(code, a.id, a.token).turn?.wait, true, "and the party isn't held to the 1st for them");
    caddyShot(w, { ...w.g.state(b.id, b.token), token: b.token });
    const g = w.g.group(code);
    assert.equal(g.hole, 1);
    assert.ok(!g.away?.includes(b.id));
  } finally {
    w.done();
  }
});

test("golf server: anyone may join a party that's playing (teeing off at once), and whoever left comes back to their own round where they left it", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const b = w.g.start({ account: 0, name: "Guest" }, { caddy: "ribbit", group: code, join: true });
    w.g.room(a.id, a.token, true);
    w.g.room(b.id, b.token, true);
    caddyShot(w, { ...w.g.state(a.id, a.token), token: a.token });
    caddyShot(w, { ...w.g.state(b.id, b.token), token: b.token });
    // the guest leaves, and comes back with their round's token (their page kept it): the same round, where they left it
    const was = w.g.state(b.id, b.token);
    w.g.quit(b.id, b.token);
    assert.equal(w.g.group(code).people.find((p) => p.id === b.id).state, 2);
    const back = w.g.start({ account: 0, name: "Guest" }, { caddy: "sendy", group: code, join: true, round: b.id, token: b.token });
    assert.deepEqual([back.id, back.back, back.token], [b.id, true, b.token]);
    assert.deepEqual([back.state, back.go, back.hole, back.strokes, back.ball, back.caddy], [0, true, was.hole, was.strokes, was.ball, "ribbit"]);
    // a guest without it is anyone: a new round, teeing off at once since the party has, on the hole it's on
    const late = w.g.start({ account: 0, name: "Guest" }, { caddy: "sendy", group: code, join: true });
    assert.notEqual(late.id, b.id);
    assert.deepEqual([late.go, late.hole, late.strokes], [true, 0, 0]);
    assert.ok(w.g.group(code).away.includes(late.id), "on the tee of the party's hole: away, as anyone there would be");
    caddyShot(w, { ...late, token: late.token });
    // a Send ID comes back from any page (another device): their own round, under a new token that ends the old page's hold
    w.g.quit(a.id, a.token);
    const again = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code, join: true });
    assert.deepEqual([again.id, again.back, again.strokes], [a.id, true, 1]);
    assert.notEqual(again.token, a.token);
    assert.throws(() => w.g.state(a.id, a.token), /no such round/);
    assert.equal(w.g.state(a.id, again.token).state, 0);
  } finally {
    w.done();
  }
});

test("golf server: a team's partner who goes quiet on their swing is passed over: the other may take it", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const e = w.g.start({ account: 8, name: "@eve" }, { caddy: "ribbit", group: code, join: true });
    w.g.room(e.id, e.token, true, a.id);
    w.g.room(a.id, a.token, true);
    let r = caddyShot(w, { ...w.g.state(a.id, a.token), token: a.token }).round;
    assert.equal(r.next, e.id);
    assert.throws(() => caddyShot(w, { ...r, token: a.token }), /@eve swings this one/);
    w.clock.advance(GOLF.turnIdleMs + 1000); // Eve's tab is closed
    assert.equal(w.g.state(a.id, a.token).next, null, "either of them now");
    r = caddyShot(w, { ...w.g.state(a.id, a.token), token: a.token }).round;
    assert.equal(r.next, e.id, "and turn about again from there");
  } finally {
    w.done();
  }
});

test("golf server: eight to a party on four sides: the fifth on is teamed with a side; teams form and part in the room", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const rs = [7, 8, 9, 10].map((n) => w.g.start({ account: n, name: `@p${n}` }, { caddy: "sendy", group: code }));
    const e = w.g.start({ account: 11, name: "@p11" }, { caddy: "sendy", group: code, join: true });
    assert.equal(e.lead, rs[0].id, "teamed with the first side that has no partner");
    let g = w.g.group(code);
    assert.equal(g.sides, 4);
    assert.equal(g.members.find((m) => m.id === rs[0].id).label, "@p7 & @p11");
    assert.throws(() => w.g.room(e.id, e.token, undefined, 0), /four sides/);
    const more = [12, 13, 14].map((n) => w.g.start({ account: n, name: `@p${n}` }, { caddy: "sendy", group: code, join: true }));
    assert.deepEqual(more.map((m) => m.lead), [rs[1].id, rs[2].id, rs[3].id]);
    assert.throws(() => w.g.start({ account: 15, name: "@p15" }, { caddy: "sendy", group: code, join: true }), /eight/);
    // a seat leaving makes room; its old side plays on alone
    w.g.quit(more[2].id, more[2].token);
    assert.equal(w.g.group(code).members.find((m) => m.id === rs[3].id).partner, null);
    assert.equal(w.g.group(code).people.filter((p) => p.state !== 2).length, 7);
  } finally {
    w.done();
  }
});

test("golf server: a team shares one ball and takes turns swinging it; a leaver's partner plays on with it; a team's round is on no board", () => {
  const w = golf();
  try {
    const { code } = w.g.newGroup();
    const a = w.g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const e = w.g.start({ account: 8, name: "@eve" }, { caddy: "ribbit", group: code, join: true });
    assert.equal(e.lead, undefined, "two sides: nobody needs a partner");
    w.g.room(e.id, e.token, true, a.id); // Eve teams up with Ada
    w.g.room(a.id, a.token, true);
    let g = w.g.group(code);
    assert.ok(g.started);
    assert.equal(g.sides, 1);
    assert.equal(g.standings[0].name, "@ada & @eve");
    // Ada's swing first; then Eve's; never the same one twice
    w.clock.advance(2000);
    assert.throws(() => caddyShot(w, { ...w.g.state(e.id, e.token), token: e.token }), /@ada swings this one/);
    let r = caddyShot(w, { ...w.g.state(a.id, a.token), token: a.token }).round;
    assert.equal(r.next, e.id);
    assert.throws(() => caddyShot(w, { ...r, token: a.token }), /@eve swings this one/);
    r = caddyShot(w, { ...w.g.state(e.id, e.token), token: e.token }).round;
    assert.equal(r.id, e.id, "Eve's view is her team's ball");
    assert.equal(r.strokes + r.scores.length * 10 > 0, true);
    // the whole round, turn about, to the end
    const tok = { [a.id]: a.token, [e.id]: e.token };
    let shots = 0;
    for (let v = w.g.state(a.id, a.token); v.state === 0 && shots < 400; shots++) v = caddyShot(w, { ...w.g.state(v.next, tok[v.next]), token: tok[v.next] }).round;
    const end = w.g.state(a.id, a.token);
    assert.equal(end.state, 1);
    assert.equal(w.g.state(e.id, e.token).state, 1);
    assert.equal(w.g.board().length, 0, "a team's round is nobody's own: on no board");
    assert.equal(w.g.best(7).best, null);
    // a lead leaving mid-round hands the ball to the partner
    const { code: c2 } = w.g.newGroup();
    const p = w.g.start({ account: 9, name: "@pia" }, { caddy: "sendy", group: c2 });
    const q2 = w.g.start({ account: 10, name: "@quo" }, { caddy: "sendy", group: c2, join: true });
    w.g.room(q2.id, q2.token, true, p.id);
    w.g.room(p.id, p.token, true);
    w.clock.advance(2000);
    caddyShot(w, { ...w.g.state(p.id, p.token), token: p.token });
    w.g.quit(p.id, p.token);
    const left = w.g.state(q2.id, q2.token);
    assert.equal(left.lead, undefined);
    assert.equal(left.strokes + left.scores.length > 0, true, "Quo has the ball where it lay");
    w.clock.advance(2000);
    assert.ok(caddyShot(w, { ...left, token: q2.token }).round);
  } finally {
    w.done();
  }
});

test("golf route: joining a party by code counts wrong codes (a Send ID by itself, guests by address); a round of your own that you come back to is never a guess", async () => {
  const w = golf();
  try {
    const misses = createCodeMisses({ clock: w.clock });
    const limit = rateLimiter(w.clock);
    const m = { golf: w.g, codeMisses: misses, limit: () => true, facts: { name: async (a) => `@player${a}` }, _limit: limit };
    const post = async (who, ip, body) => {
      const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: "POST", headers: { "content-type": "application/json" }, socket: { remoteAddress: ip } });
      const res = { status: 0, body: null, writeHead(s) { this.status = s; }, setHeader() {}, end(t) { this.body = JSON.parse(t); } };
      await golfRoute(m, req, res, new URL("http://x/api/rh/meta/golf"), who);
      return res.body;
    };
    const host = await post({ account: 1 }, "198.51.100.1", { op: "newgroup" });
    const mine = await post({ account: 1 }, "198.51.100.1", { op: "start", group: host.code, holes: 9, caddy: "sendy" });
    const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const wrong = (i) => "QZQ" + L[Math.floor(i / 24) % 24] + L[i % 24] + "Z"; // (each one different: the same wrong code again is no new miss)
    // a guest's wrong codes: ten... forty from its address, then that address's guests wait (a right code too)
    for (let i = 0; i < 40; i++) await assert.rejects(post({ account: 0 }, "198.51.100.9", { op: "start", group: wrong(i), join: true, caddy: "sendy" }), (e) => e.status === 404, `miss ${i + 1}`);
    await assert.rejects(post({ account: 0 }, "198.51.100.9", { op: "start", group: host.code, join: true, caddy: "sendy" }), (e) => e.status === 429 && e.message === CODE_MISSES_TEXT);
    // a Send ID at that address, and a guest elsewhere, join as ever
    assert.ok((await post({ account: 5 }, "198.51.100.9", { op: "start", group: host.code, join: true, caddy: "sendy" })).id > 0);
    assert.ok((await post({ account: 0 }, "198.51.100.10", { op: "start", group: host.code, join: true, caddy: "sendy" })).id > 0);
    // a Send ID's own ten
    for (let i = 0; i < 10; i++) await assert.rejects(post({ account: 6 }, "198.51.100.11", { op: "start", group: wrong(i), join: true, caddy: "sendy" }), (e) => e.status === 404);
    await assert.rejects(post({ account: 6 }, "198.51.100.11", { op: "start", group: host.code, join: true, caddy: "sendy" }), (e) => e.status === 429);
    assert.ok((await post({ account: 7 }, "198.51.100.11", { op: "start", group: host.code, join: true, caddy: "sendy" })).id > 0, "another Send ID there isn't slowed");
    // a look at a code (op "group": the page asks as a code is typed) is a guess too; your own party's, asked every second, never is
    const look = (who, ip, body) => post(who, ip, { op: "group", ...body });
    for (let i = 0; i < 10; i++) assert.deepEqual((await look({ account: 9 }, "198.51.100.12", { code: wrong(i) })).members, []);
    await assert.rejects(look({ account: 9 }, "198.51.100.12", { code: host.code }), (e) => e.status === 429 && e.message === CODE_MISSES_TEXT);
    for (let i = 0; i < 60; i++) assert.equal((await look({ account: 1 }, "198.51.100.1", { code: host.code, round: mine.id, token: mine.token })).code, host.code);
    assert.equal((await look({ account: 10 }, "198.51.100.12", { code: host.code })).code, host.code, "a right code is no miss, and another Send ID isn't slowed");
    await assert.rejects(look({ account: 9 }, "198.51.100.12", { code: host.code, round: mine.id, token: "not-its-token" }), (e) => e.status === 429, "a made-up round is no way round it");
    // coming back to your own round (its token) is no guess, counted or refused
    for (let i = 0; i < 12; i++) assert.deepEqual([(await post({ account: 1 }, "198.51.100.1", { op: "start", group: host.code, join: true, caddy: "sendy", round: mine.id, token: mine.token })).id, misses.allowed("a1")], [mine.id, true]);
  } finally {
    w.done();
  }
});

test("golf: the host locks the party ({ op: \"lock\", round, token, on }): nobody new joins or looks in, its own come back to their rounds, and the lock passes with the host", async () => {
  const w = golf();
  try {
    const m = { golf: w.g, codeMisses: createCodeMisses({ clock: w.clock }), limit: () => true, facts: { name: async (a) => `@player${a}` } };
    const post = async (who, ip, body) => {
      const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: "POST", headers: { "content-type": "application/json" }, socket: { remoteAddress: ip } });
      const res = { status: 0, body: null, writeHead(s) { this.status = s; }, setHeader() {}, end(t) { this.body = JSON.parse(t); } };
      await golfRoute(m, req, res, new URL("http://x/api/rh/meta/golf"), who);
      return res.body;
    };
    const locked = (e) => e.status === 409 && e.message === PARTY_LOCKED && e.extra?.locked === true;
    const { code } = await post({ account: 1 }, "198.51.100.1", { op: "newgroup" });
    const host = await post({ account: 1 }, "198.51.100.1", { op: "start", group: code, caddy: "sendy" });
    const friend = await post({ account: 2 }, "198.51.100.2", { op: "start", group: code, join: true, caddy: "sendy" });
    const guest = await post({ account: 0 }, "198.51.100.3", { op: "start", group: code, join: true, caddy: "sendy" });
    const party = (r) => post({ account: r === host ? 1 : r === friend ? 2 : 0 }, "198.51.100.1", { op: "group", code, round: r.id, token: r.token });
    // the party's state says who hosts it (the round longest in it) and whether it is locked
    assert.deepEqual([(await party(host)).host, (await party(host)).locked], [host.id, false]);
    // only the host locks
    await assert.rejects(post({ account: 2 }, "198.51.100.2", { op: "lock", round: friend.id, token: friend.token, on: true }), (e) => e.status === 403 && /host locks and unlocks/.test(e.message));
    await assert.rejects(post({ account: 2 }, "198.51.100.2", { op: "lock", round: host.id, token: "not-the-hosts", on: true }), (e) => e.status === 404);
    const after = await post({ account: 1 }, "198.51.100.1", { op: "lock", round: host.id, token: host.token, on: true });
    assert.deepEqual([after.code, after.locked, after.open], [code, true, false]);
    assert.equal((await party(friend)).locked, true, "everyone in it sees it");
    // nobody new: a Send ID, a guest; nor a look at it from outside (watching is for its own)
    await assert.rejects(post({ account: 5 }, "198.51.100.5", { op: "start", group: code, join: true, caddy: "sendy" }), locked);
    await assert.rejects(post({ account: 0 }, "198.51.100.6", { op: "start", group: code.toLowerCase(), join: true, caddy: "sendy" }), locked);
    await assert.rejects(post({ account: 5 }, "198.51.100.5", { op: "start", group: code, caddy: "sendy" }), locked, "nor by leaving `join` off");
    await assert.rejects(post({ account: 5 }, "198.51.100.5", { op: "group", code }), locked);
    assert.equal(w.g.peek(code).locked, true);
    assert.equal((await party(host)).people.length, 3);
    // its own come back: the guest with their round's token, a Send ID from another page
    const back = await post({ account: 0 }, "198.51.100.3", { op: "start", group: code, join: true, round: guest.id, token: guest.token, caddy: "sendy" });
    assert.equal(back.id, guest.id);
    const again = await post({ account: 2 }, "198.51.100.9", { op: "start", group: code, join: true, caddy: "sendy" });
    assert.equal(again.id, friend.id, "the same round, on a new page");
    // one who quit it is new again while it is locked
    await post({ account: 0 }, "198.51.100.3", { op: "quit", round: back.id, token: back.token });
    await assert.rejects(post({ account: 0 }, "198.51.100.3", { op: "start", group: code, join: true, round: back.id, token: back.token, caddy: "sendy" }), locked);
    // the host quits: the party is the next one's (the friend's round), and so is the lock
    await post({ account: 1 }, "198.51.100.1", { op: "quit", round: host.id, token: host.token });
    const now = await post({ account: 2 }, "198.51.100.9", { op: "group", code, round: again.id, token: again.token });
    assert.deepEqual([now.host, now.locked], [friend.id, true]);
    await assert.rejects(post({ account: 5 }, "198.51.100.5", { op: "start", group: code, join: true, caddy: "sendy" }), locked);
    const open = await post({ account: 2 }, "198.51.100.9", { op: "lock", round: again.id, token: again.token, on: false });
    assert.deepEqual([open.locked, open.open], [false, true]);
    const late = await post({ account: 5 }, "198.51.100.5", { op: "start", group: code, join: true, caddy: "sendy" });
    assert.equal(late.grp, code, "unlocked: in");
    // a locked code is a right code: none of this was a miss
    assert.equal(m.codeMisses.allowed("a5", null), true);
    // the lock is kept in the save (golf_locks: the code and when), like the party
    await post({ account: 2 }, "198.51.100.9", { op: "lock", round: again.id, token: again.token, on: true });
    assert.deepEqual(w.s.db.prepare("SELECT grp FROM golf_locks").all().map((r) => r.grp), [code]);
    await assert.rejects(post({ account: 1 }, "198.51.100.1", { op: "lock", round: 999999, token: "x", on: true }), (e) => e.status === 404);
  } finally {
    w.done();
  }
});
