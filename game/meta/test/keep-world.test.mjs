// The open world's games outlive the server's own restart (meta/keep.mjs; the owner, 2026-12-12: "make sure open-world races
// don't end when the server restarts … Let users play every game to completion even if server is getting updated"): the Sky
// Circuit's races and the Send Cup's heats stand still till their racers are back and go on as if no time had passed; a lap,
// a run or a BASE jump of your own waits for you with its clock stopped; the sky's ring is still there.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorld, SKY_REGION } from "../world.mjs";
import { createRingRace, loadSky } from "../rings.mjs";
import { CIRCUIT_REGION, LAP, RACE, createCircuit } from "../circuit.mjs";
import { HEAT, SKI_REGION, createSki } from "../ski.mjs";
import { JUMP, createPeak } from "../peak.mjs";
import { KEEP, fillIn, roamers, solos } from "../keep.mjs";
import { TRACK as T } from "../../public/js/meta/circuit/track.js";
import { CAR_ANIM } from "../../public/js/meta/circuit/cars.js";
import { PEAK_ANIM } from "../../public/js/meta/peak/site.js";
import { SKI_ANIM, mountainsOf } from "../../public/js/meta/ski/resort.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc), STEP = 1000 / 15;

/** The world and its games over one save; `up()` starts them (again: the restart), `down()` stops them as a deploy does. */
function setup() {
  const clock = clockAt(), s = store(clock), logs = [];
  const w = { clock, s, logs };
  w.up = () => {
    const o = { db: s.db, clock, log: (x) => logs.push(x) };
    w.circuit = createCircuit({ ...o, random: () => 0.5 });
    w.ski = createSki({ ...o, sky: SKY });
    w.peak = createPeak({ ...o, sky: SKY });
    w.race = createRingRace({ ...o, sky: SKY });
    w.world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, circuit: w.circuit, ski: w.ski, peak: w.peak, race: w.race });
    w.world.wake();
    return w;
  };
  w.down = () => w.world.stop();
  /** A page: `account` says hello at p (its own last move follows, as link.js sends one at once). */
  w.page = async (account, p, region, a = null, ry = 0) => {
    const ws = fakeSocket(), pl = await w.world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry });
    const me = { ws, pl, at: [...p], last: (t) => ws.sent.filter((m) => m.t === t).at(-1), all: (t) => ws.sent.filter((m) => m.t === t) };
    me.mv = (q, code, r = 0) => (clock.advance(STEP), (me.at = q), ws.msg({ t: "mv", p: q, ry: r, a: code }));
    if (a != null) me.mv(p, a, ry);
    return me;
  };
  w.wait = (ms, step = 250) => {
    for (let k = 0; k < ms; k += step) {
      clock.advance(step);
      w.circuit.drive();
      w.circuit.tick();
      w.ski.tick();
    }
  };
  w.done = () => (w.world.stop(), s.close());
  return w.up();
}
const onTrack = (s) => {
  const f = T.at(s, {});
  return { p: [f.x, f.y + 0.5, f.z].map((v) => Math.round(v * 100) / 100), yaw: f.yaw };
};
/** `who` round the track's line, `dist` m on from `who.s` at `speed` m/s; the server ticks with it. */
function drive(w, who, dist, speed = 60) {
  const step = (speed * STEP) / 1000;
  for (let d = 0; d < dist; d += step) {
    who.s = (who.s + step) % T.length;
    const f = onTrack(who.s);
    who.mv(f.p, CAR_ANIM.drive, f.yaw);
  }
}
/** Accounts in a race (and n NPCs), past Go. */
async function raceOn(w, accounts, npcs = 0) {
  const ps = [];
  for (const [k, a] of accounts.entries()) {
    const f = onTrack(T.length - 40 + k * 8), p = await w.page(a, f.p, CIRCUIT_REGION, CAR_ANIM.drive, f.yaw);
    p.ws.msg({ t: "circuit", k: "car", car: { id: "nightfall", paint: k } });
    p.ws.msg({ t: "circuit", k: "race" });
    ps.push(p);
  }
  if (npcs) ps[0].ws.msg({ t: "circuit", k: "npcs", n: npcs, level: "normal" });
  const r = ps[0].last("circuitRace");
  for (const p of ps) {
    const g = T.grid[r.racers.find((x) => x.id === p.pl.id).slot];
    p.s = g.s;
    p.mv([g.x, g.y + 0.5, g.z], CAR_ANIM.drive, g.yaw);
  }
  for (const p of ps) p.ws.msg({ t: "circuit", k: "go" });
  w.clock.advance(RACE.countMs);
  w.circuit.tick();
  assert.equal(ps[0].last("circuitRace").state, "go");
  return ps;
}

test("the circuit: a race goes on after a restart as if no time had passed: the same racers, laps, cars and NPCs, a count first, to the flag", async () => {
  const w = setup();
  try {
    let [a, b] = await raceOn(w, [21, 22], 2);
    // a lap and a bit for a, half a lap for b (their pages' moves at once: the NPCs drive with the clock)
    drive(w, a, T.length * 1.3);
    drive(w, b, T.length * 0.5);
    w.circuit.tick();
    const was = a.last("circuitRace"), goAt = was.goAt, ran = w.clock() - goAt, npcAt = a.last("circuitNpc").npcs.map((n) => n.name);
    assert.equal(was.racers.find((x) => x.id === a.pl.id).laps, 1);
    const spots = [a.s, b.s];
    w.down();
    assert.equal(a.ws.closed.code, 1012);
    w.clock.advance(7000); // (the handover)
    w.up();
    assert.ok(w.logs.some((l) => /1 race taken up again/.test(l)));
    // nobody yet: it stands still, however long the first takes
    w.wait(9000);
    // a is back: their page stands where it was; its race, its lap and its car are the server's word
    a = Object.assign(await w.page(21, onTrack(spots[0]).p, CIRCUIT_REGION, CAR_ANIM.drive), { s: spots[0] });
    let r = a.last("circuitRace");
    assert.equal(r.n, was.n);
    assert.ok(r.racers.some((x) => x.id === a.pl.id && x.laps === 1 && x.car.id === "nightfall"));
    assert.deepEqual(a.last("circuitNpc").npcs.map((n) => n.name), npcAt, "the same NPCs");
    const lap = a.last("circuitBack").lap;
    assert.ok(lap.cp > 0 && lap.splits.length === lap.cp - 1 && lap.ms > 0, JSON.stringify(lap));
    w.circuit.tick();
    r = a.last("circuitRace");
    assert.deepEqual(r.hold.for, ["@player22"], "waiting for b");
    assert.ok(r.hold.ms <= KEEP.waitMs && r.hold.ms > 0);
    w.wait(4000);
    // b says where they are from a fresh page on foot somewhere else: told where their car is, and put there
    b = await w.page(22, [0, 1, 0], "town", 0);
    b.ws.msg({ t: "circuit", k: "mine" });
    const back = b.last("circuitBack");
    assert.ok(Math.hypot(back.p[0] - onTrack(spots[1]).p[0], back.p[2] - onTrack(spots[1]).p[2]) < 0.1, "where their car was");
    assert.equal(back.car.id, "nightfall");
    w.clock.advance(2000);
    b.ws.msg({ t: "region", region: CIRCUIT_REGION });
    b.s = spots[1];
    b.mv(back.p, CAR_ANIM.drive);
    w.circuit.tick();
    w.circuit.tick();
    r = b.last("circuitRace");
    assert.ok(r.hold && !r.hold.for && r.hold.ms > 0, "both there: a count");
    assert.ok(r.racers.some((x) => x.id === b.pl.id));
    w.wait(KEEP.countMs + 250);
    r = a.last("circuitRace");
    assert.equal(r.hold, undefined, "and it's on");
    const now = w.clock() - r.goAt;
    assert.ok(now >= ran && now - ran < 1200, `its clock went on from ${Math.round(ran)} at ${Math.round(now)}`);
    // to the flag
    drive(w, a, T.length * 1.9);
    drive(w, b, T.length * 2.7);
    w.circuit.tick();
    const res = a.all("circuitRace").findLast((m) => m.results)?.results;
    assert.ok(res, "a result");
    assert.ok(res.find((x) => x.id === a.pl.id).ms > 0 && res.find((x) => x.id === b.pl.id).ms > 0, JSON.stringify(res.map((x) => [x.name, x.ms, x.dnf])));
    assert.equal(res.find((x) => x.id === a.pl.id).laps.length, RACE.laps);
    assert.ok(Math.abs(res.find((x) => x.id === a.pl.id).laps.reduce((p, q) => p + q, 0) - res.find((x) => x.id === a.pl.id).ms) < 60, "its laps add up to its time: the wait is in neither");
    assert.equal(a.all("circuitLap").filter((l) => l.id == null && !l.ok).length, 0, "no lap was thrown out");
    // over: nothing of it is taken up again
    w.down();
    w.up();
    assert.equal(w.logs.filter((l) => /taken up again/.test(l)).length, 1);
  } finally {
    w.done();
  }
});

test("the circuit: NPCs stand still with the race and race on after it; a racer who doesn't come back is out a minute later, one back alone races on; nobody at all, and it's off", async () => {
  const w = setup();
  try {
    let [a, b] = await raceOn(w, [31, 32], 3);
    w.wait(12_000, 1000 / 30);
    const st = a.last("circuitNpcSt").s;
    assert.ok(st.every((x) => x.length));
    const spot = a.at;
    w.down();
    w.clock.advance(5000);
    w.up();
    a = await w.page(31, spot, CIRCUIT_REGION, CAR_ANIM.drive);
    const at = () => JSON.stringify(a.last("circuitNpcSt").s.map((x) => x.slice(1, 4)));
    w.wait(500, 1000 / 30);
    const still = at();
    for (const [k, x] of a.last("circuitNpcSt").s.entries()) assert.ok(Math.hypot(x[1] - st[k][1], x[3] - st[k][3]) < 12, "taken up where they stood");
    w.wait(KEEP.waitMs - 2000, 1000 / 30);
    assert.equal(at(), still, "they wait too, and are still drawn");
    w.wait(KEEP.countMs + 5000, 1000 / 30);
    assert.notEqual(at(), still, "and race on");
    let r = a.last("circuitRace");
    assert.ok(!r.racers.find((x) => x.name === "@player32").result, "b's place is kept a while longer");
    w.wait(KEEP.roamMs, 100);
    r = a.last("circuitRace");
    assert.equal(r.racers.find((x) => x.name === "@player32").result.dnf, "left");
    // a's page goes too: the race waits for them, then is called off, and the grid is free
    a.ws.emit("close");
    w.wait(KEEP.openMs + 3000, 500);
    b = await w.page(32, onTrack(T.length - 30).p, CIRCUIT_REGION, CAR_ANIM.drive);
    b.ws.msg({ t: "circuit", k: "race" });
    assert.equal(b.last("circuitRace").state, "grid");
  } finally {
    w.done();
  }
});

test("the circuit: a grid and its Gos come through a restart; a race in its count counts down again", async () => {
  const w = setup();
  try {
    const f = onTrack(T.length - 30), g = onTrack(T.length - 22);
    let a = await w.page(41, f.p, CIRCUIT_REGION, CAR_ANIM.drive), b = await w.page(42, g.p, CIRCUIT_REGION, CAR_ANIM.drive);
    for (const p of [a, b]) p.ws.msg({ t: "circuit", k: "race" });
    const box = (p) => T.grid[p.last("circuitRace").racers.find((x) => x.id === p.pl.id).slot], at = (s) => [s.x, s.y + 0.5, s.z];
    const boxes = [box(a), box(b)];
    for (const [k, p] of [a, b].entries()) p.mv(at(boxes[k]), CAR_ANIM.drive);
    a.ws.msg({ t: "circuit", k: "go" });
    w.down();
    w.clock.advance(4000);
    w.up();
    a = await w.page(41, at(boxes[0]), CIRCUIT_REGION, CAR_ANIM.drive);
    b = await w.page(42, at(boxes[1]), CIRCUIT_REGION, CAR_ANIM.drive);
    let r = b.last("circuitRace");
    assert.equal(r.state, "grid");
    assert.ok(r.racers.find((x) => x.id === a.pl.id).go, "a's Go still stands");
    assert.ok(!r.racers.find((x) => x.id === b.pl.id).go);
    b.ws.msg({ t: "circuit", k: "go" });
    assert.equal(b.last("circuitRace").state, "count");
    w.clock.advance(1000);
    w.down();
    w.clock.advance(4000);
    w.up();
    a = await w.page(41, at(boxes[0]), CIRCUIT_REGION, CAR_ANIM.drive);
    b = await w.page(42, at(boxes[1]), CIRCUIT_REGION, CAR_ANIM.drive);
    w.wait(500);
    assert.ok(b.last("circuitRace").hold.ms > 0);
    w.wait(KEEP.countMs + RACE.countMs + 500);
    r = b.last("circuitRace");
    assert.equal(r.state, "go");
    assert.ok(!r.racers.some((x) => x.jump || x.result), "nobody jumped the start or is out");
  } finally {
    w.done();
  }
});

test("the circuit: a lap of your own waits for you over a restart, its clock stopped; the metres your page covered meanwhile are charged; far off, it's gone", async () => {
  const w = setup();
  try {
    const s0 = T.length - 40;
    let a = Object.assign(await w.page(51, onTrack(s0).p, CIRCUIT_REGION, CAR_ANIM.drive), { s: s0 });
    a.ws.msg({ t: "circuit", k: "car", car: { id: "razor", paint: 2 } });
    drive(w, a, 60 + T.length * 0.4, 50);
    const s = a.s;
    w.down();
    w.clock.advance(20_000);
    w.up();
    a = Object.assign(await w.page(51, onTrack(s + 30).p, CIRCUIT_REGION, CAR_ANIM.drive), { s: s + 30 });
    assert.ok(a.last("circuitBack").lap.ms > 0, "the page hears its clock");
    drive(w, a, T.length * 0.7, 50);
    const lap = a.all("circuitLap").at(-1), drove = ((T.length - 30) / 50) * 1000, charged = (30 / LAP.vmax) * 1000;
    assert.ok(lap?.ok, JSON.stringify(lap));
    assert.equal(lap.car, "razor", "in the car it was in");
    assert.ok(Math.abs(lap.ms - drove - charged) < 400, `${lap.ms} ms: ${Math.round(drove)} driven, ${Math.round(charged)} charged, none of the 20 s away`);
    // a page back somewhere else: the lap is gone
    drive(w, a, 200, 50);
    const at = a.s;
    w.down();
    w.up();
    a = Object.assign(await w.page(51, onTrack(at + 200).p, CIRCUIT_REGION, CAR_ANIM.drive), { s: at + 200 });
    assert.equal(a.last("circuitLap").ok, false);
    // and one that takes more than a minute too
    drive(w, a, T.length - a.s + 100, 50);
    const far = a.s;
    w.down();
    w.up();
    w.clock.advance(KEEP.roamMs + 1000);
    a = await w.page(51, onTrack(far).p, CIRCUIT_REGION, CAR_ANIM.drive);
    assert.equal(a.last("circuitBack"), undefined);
  } finally {
    w.done();
  }
});

/** Down the Send Cup through its gates from point `from` to point `to` of the line, at `speed` m/s. */
const LINE = (() => {
  const C = M.course;
  return [C.startLine.c.map((v, i) => v - C.startLine.down[i] * 6), ...C.gateList.map((g) => g.c), C.finishLine.c.map((v, i) => v + C.finishLine.down[i] * 6)];
})();
function skiDown(w, who, pts, speed = 12) {
  for (const [x, z] of pts)
    for (let i = 0; i < 4000; i++) {
      const d = Math.hypot(x - who.at[0], z - who.at[2]);
      if (d < 0.05) break;
      const k = Math.min(1, (speed * STEP) / 1000 / d), nx = who.at[0] + (x - who.at[0]) * k, nz = who.at[2] + (z - who.at[2]) * k;
      who.mv([nx, M.heightAt(nx, nz), nz].map((v) => Math.round(v * 100) / 100), SKI_ANIM.ski);
    }
}
const upTo = [LINE[0][0], M.heightAt(LINE[0][0], LINE[0][1]), LINE[0][1]];

test("the Send Cup: a heat goes on after a restart as if no time had passed; their page puts a racer on the start line and they're still in it; a heat still open opens again", async () => {
  const w = setup();
  try {
    const hut = M.course.hut, half = Math.floor(LINE.length / 2);
    let a = await w.page(61, [hut.x, hut.y, hut.z], SKI_REGION, SKI_ANIM.ski), b = await w.page(62, [hut.x + 2, hut.y, hut.z], SKI_REGION, SKI_ANIM.ski);
    for (const p of [a, b]) p.ws.msg({ t: "ski", k: "heat" });
    assert.equal(a.last("skiHeat").state, "open");
    // a restart while it's open: both still in it
    w.down();
    w.clock.advance(5000);
    w.up();
    a = await w.page(61, [hut.x, hut.y, hut.z], SKI_REGION, SKI_ANIM.ski);
    b = await w.page(62, [hut.x + 2, hut.y, hut.z], SKI_REGION, SKI_ANIM.ski);
    assert.equal(b.last("skiHeat").racers.length, 2);
    w.wait(KEEP.waitMs + 250);
    assert.equal(a.last("skiHeat").state, "count");
    // (the page warps its racer onto the start line: ski/index.js)
    for (const p of [a, b]) p.ws.msg({ t: "region", region: SKI_REGION }), p.mv(upTo, SKI_ANIM.ski);
    w.wait(HEAT.countMs);
    let h = a.last("skiHeat");
    assert.equal(h.state, "go");
    assert.ok(!h.racers.some((r) => r.result), "nobody is out");
    const goAt = h.goAt, t0 = w.clock();
    skiDown(w, a, LINE.slice(0, half), 13);
    const ran = w.clock() - goAt;
    assert.ok(t0 >= goAt);
    const at = a.at;
    w.down();
    w.clock.advance(8000);
    w.up();
    w.wait(3000);
    b = await w.page(62, upTo, SKI_REGION, SKI_ANIM.ski);
    a = await w.page(61, at, SKI_REGION, SKI_ANIM.ski);
    const run = a.last("skiBack").run;
    assert.ok(run.heat && run.passed.length > 0);
    w.wait(KEEP.countMs + 500);
    h = a.last("skiHeat");
    assert.equal(h.hold, undefined);
    assert.ok(Math.abs(w.clock() - h.goAt - ran) < 1200, `its clock went on from ${Math.round(ran)} at ${Math.round(w.clock() - h.goAt)}`);
    skiDown(w, a, LINE.slice(half), 13);
    assert.equal(a.last("skiRun").ok, true, JSON.stringify(a.last("skiRun")));
    assert.equal(a.last("skiRun").missed, 0);
    skiDown(w, b, LINE, 13);
    const res = a.last("skiHeat").results;
    assert.deepEqual(res.map((r) => [r.id, r.ms > 0]), [[a.pl.id, true], [b.pl.id, true]]);
  } finally {
    w.done();
  }
});

test("the Send Cup: a run of your own waits for you over a restart, its gates and its clock with it", async () => {
  const w = setup();
  try {
    const half = Math.floor(LINE.length / 2);
    let a = await w.page(71, upTo, SKI_REGION, SKI_ANIM.ski);
    const t0 = w.clock();
    skiDown(w, a, LINE.slice(0, half));
    const first = w.clock() - t0, at = a.at;
    w.down();
    w.clock.advance(15_000);
    w.up();
    a = await w.page(71, at, SKI_REGION, SKI_ANIM.ski);
    assert.equal(a.last("skiBack").run.passed.length, half - 1);
    const t1 = w.clock();
    skiDown(w, a, LINE.slice(half));
    const run = a.last("skiRun");
    assert.ok(run.ok && run.missed === 0, JSON.stringify(run));
    assert.ok(Math.abs(run.raw - first - (w.clock() - t1)) < 1500, `${run.raw} ms, ${Math.round(first + w.clock() - t1)} skied: the 15 s away aren't in it`);
  } finally {
    w.done();
  }
});

test("the Send Spire: a BASE jump hangs where it was over a restart, and lands on the board", async () => {
  const w = setup();
  try {
    const S = w.peak.spire, tip = S.exit.tip, dir = S.exit.dir, field = (x, z) => Math.max(0, M.heightAt(x, z));
    let a = await w.page(81, [tip.x, S.top, tip.z], SKI_REGION, 0);
    a.mv([tip.x, S.top, tip.z], 0);
    let y = S.top, x = tip.x, z = tip.z, t = 0;
    const fall = (n, v, code, out = 12) => {
      for (let i = 0; i < n; i++) (y -= (v * STEP) / 1000), (x += (dir[0] * out * STEP) / 1000), (z += (dir[1] * out * STEP) / 1000), (t += STEP), a.mv([x, y, z].map((q) => Math.round(q * 100) / 100), code);
    };
    fall(20, 25, PEAK_ANIM.freefall);
    const drop = async () => {
      w.down();
      w.clock.advance(9000);
      w.up();
      a = await w.page(81, a.at, SKI_REGION);
    };
    await drop();
    fall(20, 25, PEAK_ANIM.freefall);
    fall(10, 5, PEAK_ANIM.canopy);
    await drop();
    while (y - Math.max(field(x, z), S.heightAt(x, z)) > 1) fall(1, 5, PEAK_ANIM.canopy, 9);
    const g = Math.max(field(x, z), S.heightAt(x, z));
    a.mv([x, g, z].map((q) => Math.round(q * 100) / 100), 0);
    const best = w.peak.board().all[0];
    assert.equal(best?.account, 81, "it counts");
    assert.ok(Math.abs(best.delay_ms - STEP * 41) < 200, `${best.delay_ms} ms to the pull: the 9 s away aren't in it`);
    assert.ok(JUMP.maxMs > 0);
  } finally {
    w.done();
  }
});

test("the sky race: the ring you're racing to is still there after a restart, and the last one's winner with it", async () => {
  const w = setup();
  try {
    const ring = { ...w.race.ring };
    w.down();
    w.clock.advance(5000);
    w.up();
    assert.deepEqual(w.race.ring, ring);
    const a = await w.page(91, [0, 400, 0], SKY_REGION);
    assert.equal(a.last("ring").ring.id, ring.id);
    w.down();
    w.clock.advance(ring.until - w.clock() + 1);
    w.up();
    assert.notEqual(w.race.ring.id, ring.id, "one whose time is up has moved on");
  } finally {
    w.done();
  }
});

test("a page that comes back while its old socket is still dying takes the race over at once", async () => {
  const w = setup();
  try {
    const [a] = await raceOn(w, [33]);
    drive(w, a, 500);
    a.ws.close = () => {}; // (the old line is dead: its close never comes)
    const b = await w.page(33, a.at, CIRCUIT_REGION, CAR_ANIM.drive);
    assert.ok(b.last("circuitRace").racers.some((x) => x.id === b.pl.id && !x.result));
    assert.ok(b.last("circuitBack").lap.ms > 0);
  } finally {
    w.done();
  }
});

test("keep: a saved state is filled in with what a newer build has added, its own values kept", () => {
  assert.deepEqual(fillIn({ a: 1, in: { b: 2 }, list: [1], z: null }, { a: 9, in: { b: 9, c: 3 }, list: [], z: 4, fresh: { d: 5 } }), { a: 1, in: { b: 2, c: 3 }, list: [1], z: null, fresh: { d: 5 } });
});

test("keep: a solo game is its own player's, once, for a minute", () => {
  const clock = clockAt(), A = solos({ clock }), me = { account: 5, p: [1, 2, 3] };
  A.put(me, { lap: 1 });
  A.put({ account: 0, p: [0, 0, 0] }, { lap: 2 });
  assert.equal(A.take({ account: 6 }), null);
  assert.equal(A.take({ account: 0 }), null, "a guest's is never kept here");
  assert.equal(A.take(me).state.lap, 1);
  assert.equal(A.take(me), null);
  A.put(me, {});
  clock.advance(KEEP.roamMs + 1);
  assert.equal(A.take(me), null);
  // a race's racers: nobody there → it stands still; the first back waits, a count, on again with its clocks moved by as long as it stood
  const told = [], on = [], R = roamers({ clock, key: "s", tell: (r) => told.push(R.view(r)), goOn: (r, dt) => on.push(dt) });
  const pl = { id: 1, account: 5, name: "a", p: [0, 0, 0], s: { lap: 3 } }, r = { racers: new Map([[1, { pl, result: null }]]), heldAt: null };
  assert.equal(R.waits(r, clock()), false);
  R.gone(r.racers.get(1), pl);
  assert.equal(R.waits(r, clock()), true);
  assert.deepEqual(told.at(-1).hold.for, ["a"]);
  clock.advance(30_000);
  const next = { id: 7, account: 5, name: "a", p: [1, 0, 0] };
  const x = R.back(r, next);
  assert.equal(next.s.lap, 3);
  assert.equal(R.waits(r, clock()), true, "not in their place yet");
  assert.ok(!R.placed(x, [500, 0, 0]) && R.placed(x, [1, 0, 0]));
  assert.equal(R.waits(r, clock()), true);
  assert.equal(told.at(-1).hold.ms, KEEP.countMs);
  clock.advance(KEEP.countMs);
  assert.equal(R.waits(r, clock()), false);
  assert.deepEqual(on, [30_000 + KEEP.countMs]);
});
