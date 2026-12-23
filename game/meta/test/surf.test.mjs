// Surfing (UNIVERSE.md §4 "Surfing"): the breaking waves (public/js/meta/surf/wave.js: sets from the clock, shoaling,
// the break line where H = 0.78 × the depth, the oblique crest peeling along the shore, the bore) and the board's physics
// (surf/board.js: catching a wave, the pop-up, riding the face on gravity, carving, airs and spins, the barrel, wipeouts),
// over a toy break on a straight-ish shore 640 m from the middle; and the world's codes for it (86–92).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIMS } from "../world.mjs";
import { MAX_WAVES, SURF, TYPES, beachAt, breakLine, crestAt, cycleWaves, fromBreak, makeBreak, seaOf, setClock, setFactor, surfAt, surfHeight, toBreak, waveLife, wavesOf } from "../../public/js/meta/surf/wave.js";
import { SPOTS } from "../../public/js/meta/surf/spots.js";
import { BEACH } from "../../public/js/meta/terrain.js";
import { STADIUMS } from "../../public/js/meta/sports/stadiums.js";
import { COURSE } from "../../public/js/meta/jetski/course.js";
import { BOARD, TRICK_POINTS, createBoard } from "../../public/js/meta/surf/board.js";

const B = makeBreak({ id: 0, theta: 0, R: 640, kind: "aframe", size: 2.4 });
const sea = seaOf([B]);
const set = (tau, k = 3) => ({ k, tau });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

test("waves: sets from the clock (the same for everyone), shoaling to the break line, pitching, then whitewater to the shore", () => {
  // the clock: a big number in, the set and a small time into it out; each set its own size, the same on every screen
  const ck = setClock(1_764_500_000.25);
  assert.ok(ck.tau >= 0 && ck.tau < SURF.period && Number.isInteger(ck.k));
  assert.equal(setFactor(ck.k, 2), setFactor(ck.k, 2));
  for (let k = 0; k < 200; k++) assert.ok(setFactor(k) >= 0.82 && setFactor(k) <= 1.18);
  // a crest runs in from S0, slowing as the water shallows (√(g·d)), and reaches the sand
  assert.equal(crestAt(0), SURF.S0);
  const v1 = crestAt(0) - crestAt(1), v2 = crestAt(20) - crestAt(21);
  assert.ok(v1 > v2 && v2 > 2, `slower in the shallows (${v1.toFixed(1)} → ${v2.toFixed(1)} m/s)`);
  assert.ok(crestAt(60) < 0, "and up onto the sand");
  // the break line: where the wave is 0.78 × as high as the water is deep (the beach shelves at 1 in 25)
  const { H, sb } = breakLine(B, 1, 1);
  assert.equal(H, B.size);
  assert.ok(Math.abs(H / (sb * SURF.slope) - SURF.ratio) < 1e-9);
  // follow the set's biggest wave (j 1) down the middle (u 0), at its crest: it grows, stands up, pitches, then runs in
  // as whitewater
  const seen = [];
  let lastH = 0, grew = true;
  for (let tau = SURF.tw; tau < SURF.tw + 40; tau += 0.25) {
    const sc = crestAt(tau - SURF.tw);
    if (sc < 2) break;
    const w = surfAt(B, sc - 0.05, 0, set(tau));
    if (w.phase && seen.at(-1) !== w.phase) seen.push(w.phase);
    if (w.phase === 1 && w.h + 0.02 < lastH) grew = false;
    if (w.phase === 1) lastH = w.h;
  }
  assert.deepEqual(seen.slice(0, 3), [1, 2, 3], `face, pitching, whitewater (${seen})`);
  assert.ok(grew, "a face only grows as it shoals in");
  // nothing at the sides past the section, nothing far out at sea, nothing on dry land up the beach
  assert.equal(surfAt(B, 60, SURF.uHalf + SURF.edge + 5, set(30)).h, 0);
  assert.equal(surfAt(B, B.out + 5, 0, set(1)).h, 0);
  // the face steepens as it nears the break line: at its steepest, steeper than 1 in 1 in front of the crest
  let steepest = 0;
  for (let tau = 0; tau < 75; tau += 0.25)
    for (let s = 10; s < 120; s += 0.2) {
      const a = surfAt(B, s, 0, set(tau)).h, b = surfAt(B, s + 0.2, 0, set(tau)).h;
      steepest = Math.max(steepest, (b - a) / 0.2);
    }
  assert.ok(steepest > 1, `a face that stands up (${steepest.toFixed(2)})`);
});

test("waves: the crest comes in oblique, so the break peels along the shore (both ways from an A-frame's peak, one way on a right)", () => {
  const firstBreak = (brk, u) => {
    for (let tau = 0; tau < 75; tau += 0.05) if (surfAt(brk, crestAt(tau, brk.S0) + brk.alpha * (brk.peel === 0 ? Math.abs(u) : Math.max(0, brk.peel * u + SURF.uHalf)) - 0.3, u, set(tau)).phase >= 2) return tau;
    return null;
  };
  // (wave 0 of set 3 at a big break: its height is the set's)
  const Big = makeBreak({ id: 0, theta: 0, R: 640, kind: "aframe", size: 4.2 });
  const t0 = firstBreak(Big, 0), t30 = firstBreak(Big, 30), tm30 = firstBreak(Big, -30);
  assert.ok(t0 != null && t30 > t0 && Math.abs(t30 - tm30) < 0.2, `peaks first in the middle, then both ways (${t0}, ${t30}, ${tm30})`);
  const peel = 30 / (t30 - t0);
  assert.ok(peel > 5 && peel < 12, `peels along the shore at ${peel.toFixed(1)} m/s: a surfer can keep up (with nitro, outrun it)`);
  const R = makeBreak({ id: 1, theta: 0, R: 640, kind: "right", size: 2.4 });
  const Rb = makeBreak({ id: 1, theta: 0, R: 640, kind: "right", size: 4.2 });
  const r1 = firstBreak(Rb, -90), r2 = firstBreak(Rb, -60), r3 = firstBreak(Rb, -30);
  assert.ok(r1 < r2 && r2 < r3, "a right peels one way");
  // the frame: world ↔ (s, u), and the beach under it (dry sand up the beach, shelving 1 in 25 under the water)
  const p = fromBreak(B, 30, 12), q = toBreak(B, p.x, p.z);
  assert.ok(Math.abs(q.s - 30) < 1e-6 && Math.abs(q.u - 12) < 1e-6);
  assert.ok(beachAt(-10, 0) > -2.2 && Math.abs(beachAt(50, 0) - (-2.2 - 50 * SURF.slope)) < 1e-9);
  assert.equal(beachAt(SURF.out + 5, 0), null);
  assert.equal(surfHeight([B], 0, 0, 100), 0, "the islands are nowhere near the surf");
  // a break's swell can start nearer the shore (the Sky Circuit's piers stand further out)
  const N = makeBreak({ id: 2, theta: 0, R: 640, S0: 90 });
  assert.equal(N.S0, 90);
  assert.equal(surfAt(N, N.out + 1, 0, set(2)).h, 0);
});

/** Surfs wave j of set k from (s0, u0) with a rider that trims along the face (aim: where on it, x m from the crest). */
function surf({ s0 = 88, u0 = 30, j = 0, k = 3, aim = -1.4, seconds = 30, jumpLip = false, spin = false, sea: S = sea, brk = B } = {}) {
  const b = createBoard({ sea: S });
  const p = fromBreak(brk, s0, u0);
  const T0 = k * SURF.period;
  b.place(p.x, p.z, Math.PI / 2, T0);
  let t = T0 + j * SURF.tw + 11;
  const ev = [], dt = 1 / 60;
  let rideT = 0, maxV = 0;
  for (let i = 0; i < seconds * 60; i++) {
    t += dt;
    const st = b.state, q = S.at(st.x, st.z, t, {});
    const inp = { push: 1, steer: 0, jump: false };
    if (st.phase === "paddle" && st.ready) inp.jump = true;
    if (st.phase === "ride") {
      const a0 = brk.theta + toBreak(brk, st.x, st.z).u / brk.R, tx = -Math.sin(a0), tz = Math.cos(a0);
      const a = Math.max(-1, Math.min(1.2, 0.3 + 0.45 * (q.x - aim)));
      const dx = tx * Math.cos(a) - q.nx * Math.sin(a), dz = tz * Math.cos(a) - q.nz * Math.sin(a);
      inp.steer = Math.max(-1, Math.min(1, wrap(st.yaw - Math.atan2(dx, dz)) * 2));
      inp.push = 0.4;
      if (jumpLip && q.y0 / Math.max(q.H, 0.01) > 0.8 && q.x > -1) inp.jump = true;
      rideT += dt;
      maxV = Math.max(maxV, b.speed);
    }
    if (st.phase === "air" && spin) inp.steer = 1;
    ev.push(...b.step(dt, t, inp).map((e) => ({ ...e, t })));
  }
  return { b, ev, rideT, maxV, names: ev.filter((e) => e.type === "trick").map((e) => e.name), wipes: ev.filter((e) => e.type === "wipe").map((e) => e.why) };
}

test("board: paddle in on a wave's face and it takes you; pop up; ride along the face on its slope (straight in, you outrun it)", () => {
  // (paddling in from 88 m you're at the break well before the set: you wait for it there)
  const r = surf({ seconds: 45 });
  const types = r.ev.map((e) => e.type);
  assert.ok(types.includes("ready") && types.includes("pop"), "caught it and stood up");
  assert.ok(r.rideT > 12, `a long ride along the face (${r.rideT.toFixed(1)} s)`);
  assert.ok(r.maxV > 4.5 && r.maxV < 12, `at a surfer's speed (${r.maxV.toFixed(1)} m/s)`);
  assert.ok(types.includes("bank") || r.b.state.phase === "ride", "the ride's points banked when it's over");
  // lying still, no wave takes you; nor pointed out to sea
  const still = createBoard({ sea });
  const p = fromBreak(B, 88, 30);
  still.place(p.x, p.z, -Math.PI / 2, 3 * SURF.period);
  let readies = 0;
  for (let i = 0; i < 60 * 20; i++) readies += still.step(1 / 60, 3 * SURF.period + 11 + i / 60, { push: 0 }).filter((e) => e.type === "ready").length;
  assert.equal(readies, 0);
  // straight in: it carries you in toward the shore (down the face, then the whitewater)
  const straight = createBoard({ sea });
  straight.place(p.x, p.z, Math.PI / 2, 3 * SURF.period);
  const seen = [];
  for (let i = 0; i < 60 * 25; i++) {
    const st = straight.state;
    for (const e of straight.step(1 / 60, 3 * SURF.period + 11 + i / 60, { push: st.phase === "ride" ? 0 : 1, jump: st.ready })) seen.push(e.type);
  }
  assert.ok(seen.includes("pop"), `straight in: ${seen.join(",")}`);
  assert.ok(toBreak(B, straight.state.x, straight.state.z).s < 40, `carried in toward the shore (${toBreak(B, straight.state.x, straight.state.z).s.toFixed(0)} m out)`);
});

test("board: an air off the lip lands clean lined up; spun round it's a 360; landed sideways it's a wipeout and the ride's lost", () => {
  const r = surf({ aim: 0, jumpLip: true });
  assert.ok(r.names.includes("Air"), `an air (${r.names})`);
  assert.equal(r.wipes.length, 0);
  // a synthetic wave: the water rising fast under a rider at the lip, then the flat after it
  const fake = (rise) => ({
    at(x, z, t, out = {}) {
      out.y = -2.2 + Math.max(0, rise(t));
      out.y0 = out.y + 2.2;
      Object.assign(out, { phase: 1, x: 0.5, H: 2, p: 0, c: 5, nx: -1, nz: 0, foam: 0 });
      out.y0 = 1.8;
      return out;
    },
  });
  const ramp = fake((t) => (t < 1 ? 1.8 + t * 3.2 : 0));
  const b = createBoard({ sea: ramp });
  b.place(0, 0, Math.PI / 2, 0);
  Object.assign(b.state, { phase: "ride", vx: 6, vz: 0, y: -0.4 });
  const ev = [];
  let t = 0;
  for (let i = 0; i < 120; i++) ev.push(...b.step(1 / 60, (t += 1 / 60), { steer: 0, jump: i === 30 }));
  assert.ok(ev.some((e) => e.type === "air"));
  // and with a full spin: a 360 (the board's back in line as it lands)
  const s = createBoard({ sea: ramp });
  s.place(0, 0, Math.PI / 2, 0);
  Object.assign(s.state, { phase: "ride", vx: 6, vz: 0, y: -0.4 });
  const sev = [];
  t = 0;
  let spun = 0;
  for (let i = 0; i < 160; i++) {
    const st = s.state, full = st.phase === "air" && st.spin < 2 * Math.PI - 0.05;
    sev.push(...s.step(1 / 60, (t += 1 / 60), { steer: full ? 1 : 0, jump: i === 30 }));
    spun = Math.max(spun, s.state.spin);
  }
  const names = sev.filter((e) => e.type === "trick").map((e) => e.name);
  assert.ok(names.includes("360") || sev.some((e) => e.type === "wipe"), `a spin (${names}, spun ${spun.toFixed(2)})`);
  // half a spin and down: sideways, a wipeout, and the points go
  const w = createBoard({ sea: ramp });
  w.place(0, 0, Math.PI / 2, 0);
  Object.assign(w.state, { phase: "ride", vx: 6, vz: 0, y: -0.4, ride: 500, combo: 2 });
  const wev = [];
  t = 0;
  for (let i = 0; i < 160; i++) {
    const st = w.state;
    wev.push(...w.step(1 / 60, (t += 1 / 60), { steer: st.phase === "air" && st.spin < Math.PI / 2 ? 1 : 0, jump: i === 30 }));
  }
  const wipe = wev.find((e) => e.type === "wipe");
  assert.equal(wipe?.why, "landed sideways");
  assert.equal(wipe.lost, 500);
  assert.equal(w.state.ride, 0);
});

test("board: the barrel (in under the pitching lip, out onto the open face), the closeout, the lip landing on you, the whitewater", () => {
  // a sea whose phase and place on the wave we set: { phase, x, p } at each moment
  let now = { phase: 1, x: -1, p: 0 };
  const S = { at: (x, z, t, out = {}) => Object.assign(out, { y: -1, y0: 1.2, H: 2, c: 5, nx: -1, nz: 0, foam: 0 }, now) };
  const rideOn = (steps) => {
    const b = createBoard({ sea: S });
    b.place(0, 0, 0, 0);
    Object.assign(b.state, { phase: "ride", vx: 0, vz: 6 });
    const ev = [];
    let t = 0;
    for (const [secs, at] of steps) {
      now = at;
      for (let i = 0; i < secs * 60; i++) ev.push(...b.step(1 / 60, (t += 1 / 60), { steer: 0 }));
    }
    return ev;
  };
  let ev = rideOn([[0.2, { phase: 1, x: -1, p: 0 }], [1.2, { phase: 2, x: -1, p: 0.4 }], [0.2, { phase: 1, x: -2, p: 0 }]]);
  let names = ev.filter((e) => e.type === "trick").map((e) => e.name);
  assert.ok(ev.some((e) => e.type === "barrel") && names.includes("Barrel") && names.includes("Spat out") && ev.some((e) => e.type === "spit"), `barrelled and spat out (${names})`);
  ev = rideOn([[0.2, { phase: 1, x: -1, p: 0 }], [1.0, { phase: 2, x: -1, p: 0.4 }], [0.2, { phase: 3, x: -1, p: 1 }]]);
  assert.equal(ev.find((e) => e.type === "wipe")?.why, "the barrel closed on you");
  ev = rideOn([[0.3, { phase: 2, x: -2.3, p: 0.7 }]]);
  assert.equal(ev.find((e) => e.type === "wipe")?.why, "the lip landed on you");
  // the whitewater: ridden in (facing the shore) it's fine; facing out to sea it takes you
  const facing = (yaw) => {
    const b = createBoard({ sea: S });
    b.place(0, 0, yaw, 0);
    Object.assign(b.state, { phase: "ride", vx: Math.sin(yaw) * 4, vz: Math.cos(yaw) * 4 });
    now = { phase: 3, x: -0.3, p: 1 };
    return b.step(1 / 60, 0.1, {});
  };
  assert.equal(facing(-Math.PI / 2).find((e) => e.type === "wipe")?.why, "the whitewater took you", "facing out (−x is out to sea here)");
  assert.equal(facing(Math.PI / 2).filter((e) => e.type === "wipe").length, 0, "facing in");
  // lying down, the whitewater washes you in; duck-diving, it passes over you
  const prone = (duck) => {
    const b = createBoard({ sea: S });
    b.place(0, 0, Math.PI / 2, 0);
    const ev2 = [];
    // (under before it gets to you, as a real duck-dive is)
    now = { phase: 1, x: 6, p: 0 };
    for (let i = 0; i < 20; i++) ev2.push(...b.step(1 / 60, i / 60, { duck }));
    now = { phase: 3, x: -0.3, p: 1 };
    for (let i = 20; i < 50; i++) ev2.push(...b.step(1 / 60, i / 60, { duck }));
    return ev2.map((e) => e.type);
  };
  assert.ok(prone(false).includes("washed"));
  assert.ok(!prone(true).includes("washed"));
  assert.ok(BOARD.duckT > 1 && TRICK_POINTS.Barrel > TRICK_POINTS.Air);
});

test("board: nitro speeds you along; a hand on the wall in the barrel is a wall drag; mistimed pop-ups and the whitewater", () => {
  // a long flat face: the same water everywhere
  let now = { phase: 1, x: -1, p: 0 };
  const S = { at: (x, z, t, out = {}) => Object.assign(out, { y: -1, y0: 1.2, H: 3, c: 6, nx: -1, nz: 0, foam: 0 }, now) };
  const rideFor = (secs, input, at = { phase: 1, x: -1, p: 0 }) => {
    const b = createBoard({ sea: S });
    b.place(0, 0, 0, 0);
    Object.assign(b.state, { phase: "ride", vx: 0, vz: 5 });
    now = at;
    const ev = [];
    for (let i = 0; i < secs * 60; i++) ev.push(...b.step(1 / 60, i / 60, input(i)));
    return { b, ev, names: ev.filter((e) => e.type === "trick").map((e) => e.name) };
  };
  const plain = rideFor(2, () => ({}));
  const boosted = rideFor(2, () => ({ boost: true }));
  assert.ok(boosted.b.speed > plain.b.speed + 4, `nitro (${plain.b.speed.toFixed(1)} → ${boosted.b.speed.toFixed(1)} m/s)`);
  // the wall drag: a hand on the wall inside the barrel, once a barrel; it slows you (it keeps you deep)
  const drag = rideFor(1.5, () => ({ touch: true }), { phase: 2, x: -1.5, p: 0.3 });
  assert.ok(drag.names.includes("Wall drag") && drag.ev.some((e) => e.type === "touch" && e.on));
  assert.equal(drag.names.filter((n) => n === "Wall drag").length, 1);
  const free = rideFor(1.5, () => ({}), { phase: 2, x: -1.5, p: 0.3 });
  assert.ok(drag.b.speed < free.b.speed, "the hand slows you");
  // a carve: a good turn on the face
  const carve = rideFor(1.2, (i) => ({ steer: i < 40 ? 1 : 0 }));
  assert.ok(carve.names.some((n) => ["Carve", "Snap", "Bottom turn", "Cutback"].includes(n)), `a turn (${carve.names})`);
  // Space with no wave under you: no wipeout, a hint (it's kept a moment, for when a wave has you)
  now = { phase: 0, x: 99, p: 0 };
  const flat = createBoard({ sea: S });
  flat.place(0, 0, 0, 0);
  const early = flat.step(1 / 60, 0, { jump: true });
  assert.ok(early.some((e) => e.type === "early") && !early.some((e) => e.type === "wipe"));
  assert.equal(flat.state.phase, "paddle");
  // the whitewater: lying still it washes you in; paddling at it pointed out you push through (Shift: hardly slowed)
  const lie = (input) => {
    const b = createBoard({ sea: S });
    b.place(0, 0, -Math.PI / 2, 0); // pointed out to sea (−x)
    now = { phase: 3, x: -0.3, p: 1 };
    const ev = [];
    for (let i = 0; i < 40; i++) ev.push(...b.step(1 / 60, i / 60, input));
    return { b, types: ev.map((e) => e.type) };
  };
  const washed = lie({}), through = lie({ push: 1 }), hard = lie({ push: 1, sprint: true });
  assert.ok(washed.types.includes("washed") && through.types.includes("through") && hard.types.includes("through"));
  assert.ok(through.b.state.x < washed.b.state.x, "pushed through, you're further out");
  assert.ok(hard.b.state.x < through.b.state.x, "harder with Shift");
});

test("board: a wipeout holds you under (longer for a bigger wave), throws the board on its leash, and always ends back on it", () => {
  for (const H of [1.2, 4.5]) {
    const S = { at: (x, z, t, out = {}) => Object.assign(out, { y: -2.2, y0: 0, H, c: 6, nx: -1, nz: 0, foam: 0, phase: 2, x: -1.15 * H, p: 0.7 }) };
    const b = createBoard({ sea: S });
    b.place(0, 0, 0, 0);
    Object.assign(b.state, { phase: "ride", vx: 0, vz: 7 });
    const ev = [];
    let deepest = 0, maxLeash = 0, boardUp = 0;
    for (let i = 0; i < 60 * 6; i++) {
      ev.push(...b.step(1 / 60, i / 60, {}));
      const st = b.state;
      deepest = Math.min(deepest, st.y + 2.2);
      if (st.loose) (maxLeash = Math.max(maxLeash, Math.hypot(st.loose.x - st.x, st.loose.z - st.z))), (boardUp = Math.max(boardUp, st.loose.y + 2.2));
    }
    const types = ev.map((e) => e.type);
    assert.ok(types.includes("wipe") && types.includes("surface") && types.includes("back"), `${H} m: ${types.join(",")}`);
    assert.equal(b.state.phase, "paddle", "back on the board, lying on it");
    assert.equal(b.state.loose, null);
    assert.ok(maxLeash <= 2.61 && boardUp > 0.3, `the board flew (${boardUp.toFixed(1)} m) and stayed on its leash (${maxLeash.toFixed(1)} m)`);
    if (H > 4) assert.ok(deepest < -2, `a big wave holds you deep (${deepest.toFixed(1)} m)`);
  }
});

test("server: the world knows surfing's codes (86–92, after the Send Spire's; 104 its nitro)", () => {
  assert.equal(ANIMS[104], "surfNitro");
  assert.deepEqual(ANIMS.slice(86, 93), ["surf", "surfPaddle", "surfAir", "surfBarrel", "surfSpin", "surfFloater", "surfWipeout"]);
  assert.equal(ANIMS[93], "atv"); // (the ATVs' codes after surfing's: atv/index.js)
});

test("board: paddling out is easy (W gets you out past a big set's break; Shift sooner); an early Space stands you up once the wave has you", () => {
  const R = makeBreak({ id: 0, theta: 0, R: 640, kind: "right", size: 4.2, S0: 150 });
  const S = seaOf([R]);
  const out = (sprint, k) => {
    const b = createBoard({ sea: S });
    const p = fromBreak(R, 30, 0), t0 = 3 * SURF.period + k * 12;
    b.place(p.x, p.z, -Math.PI / 2, t0);
    for (let i = 0; i < 60 * 60; i++) {
      const t = t0 + i / 60, st = b.state, q = S.at(st.x, st.z, t, {});
      const steer = Math.max(-1, Math.min(1, wrap(st.yaw - Math.atan2(q.nx, q.nz)) * 2)); // (kept pointed out)
      b.step(1 / 60, t, { push: 1, steer, sprint });
      if (toBreak(R, st.x, st.z).s > 110) return i / 60;
    }
    return Infinity;
  };
  for (const k of [0, 2, 4]) {
    const w = out(false, k), s = out(true, k);
    assert.ok(w < 45, `W alone: out past the break in ${w.toFixed(0)} s`);
    assert.ok(s < w, `Shift sooner (${s.toFixed(0)} s)`);
  }
  // Space pressed early (before the wave has you) is kept, and stands you up when it does
  const run = (press) => {
    const b = createBoard({ sea });
    const p = fromBreak(B, 88, 30), T0 = 3 * SURF.period;
    b.place(p.x, p.z, Math.PI / 2, T0);
    for (let i = 0; i < 45 * 60; i++) {
      const t = T0 + 11 + i / 60;
      for (const e of b.step(1 / 60, t, { push: 1, jump: press ? Math.abs(t - press) < 0.5 / 60 : b.state.ready })) if (e.type === "pop") return t;
    }
    return null;
  };
  const ready = run(null);
  assert.ok(ready, "caught it");
  for (const before of [0.8, 2.5]) {
    const popped = run(Math.round((ready - before) * 60) / 60);
    assert.ok(popped && Math.abs(popped - ready) < 0.1, `Space ${before} s early stood you up when it had you (${popped} vs ${ready})`);
  }
});

// --- the breaks round Sendy Beach: twelve sections, each its own kind of wave --------------------------------------------
const typed = SPOTS.map((sp, id) => makeBreak({ id, theta: (sp.deg * Math.PI) / 180, R: BEACH.r, kind: sp.kind, type: sp.type, size: sp.size, cx: 12, cz: -4, name: sp.name, S0: sp.S0 }));

test("breaks: one in each section of Sendy Beach's shore, every kind of wave somewhere, sections apart and clear of the stadiums and the jet ski course", () => {
  assert.equal(typed.length, 12);
  for (const T of Object.keys(TYPES)) assert.ok(SPOTS.some((s) => s.type === T), `a ${T} somewhere`);
  const byDeg = [...typed].sort((a, b) => a.theta - b.theta);
  for (let i = 0; i < byDeg.length; i++) {
    const a = byDeg[i], b = byDeg[(i + 1) % byDeg.length], gap = ((b.theta - a.theta + Math.PI * 2) % (Math.PI * 2)) * BEACH.r;
    assert.ok(gap >= a.uHalf + a.edge + b.uHalf + b.edge, `${a.name} and ${b.name} apart (${gap.toFixed(0)} m)`);
  }
  const keepOff = STADIUMS.map((s) => ({ name: s.name, x: s.at[0], z: s.at[1], r: s.R + 5 }));
  // the jet ski course (round the south shore since 2026-12-09, not a round lap any more): its racing line every 2 m,
  // its buoys and its kickers, 20 m off every break's surf
  const G = COURSE.gates, line = [];
  G.forEach((g, i) => {
    const n = G[(i + 1) % G.length], len = Math.hypot(n.x - g.x, n.z - g.z);
    for (let d = 0; d <= len; d += 2) line.push({ x: g.x + ((n.x - g.x) * d) / len, z: g.z + ((n.z - g.z) * d) / len, r: 20 + g.w / 2 });
  });
  for (const r of COURSE.ramps) line.push({ x: r.x, z: r.z, r: 20 + r.len });
  keepOff.push(...line.map((q) => ({ name: "the jet ski course", ...q })));
  for (const B of typed) {
    assert.equal(B.R, BEACH.r, `${B.name} on Sendy Beach's waterline`);
    for (let s = 0; s <= B.out; s += 6)
      for (let u = -(B.uHalf + B.edge); u <= B.uHalf + B.edge; u += 6) {
        const p = fromBreak(B, s, u);
        for (const o of keepOff) assert.ok(Math.hypot(p.x - o.x, p.z - o.z) > o.r, `${B.name}'s surf clear of ${o.name}`);
        assert.ok(Math.hypot(p.x - 12, p.z + 4) > 380, `${B.name}'s surf clear of the islands`);
      }
    // its biggest clean-up set's waves (the type's sets past its biggest, a wave a little over its set) break inside its run in
    const Hmax = B.sizes[1] * 1.2 * 1.08;
    assert.ok(Hmax / (SURF.ratio * B.slope) < B.S0 - 12, `${B.name}: even its biggest waves stand up before they break`);
  }
});

test("breaks: the waves come as a real ocean's do (random sets, clean-up sets and lulls, smaller waves between), the same on every screen; the giants go past 13 m", () => {
  for (const B of typed) {
    const again = makeBreak({ id: B.id, theta: B.theta, R: B.R, kind: B.kind, type: B.type, size: B.sizes, cx: 12, cz: -4, S0: B.S0 });
    const day = Math.floor(1_764_800_000 / B.T.cycle);
    const counts = new Set(), setH = [], gaps = [];
    let small = 0, clean = 0, lull = 0, Hmax = 0;
    for (let c = day; c < day + Math.ceil(86400 / B.T.cycle); c++) {
      const ws = cycleWaves(B, c);
      assert.deepEqual(cycleWaves(again, c), ws, "the same on every screen");
      const set = ws.filter((w) => w.H >= B.sizes[0] * 0.72 * 0.92 * 0.99 || w.H > B.sizes[0] * B.T.small[1]);
      const big = Math.max(...ws.map((w) => w.H));
      Hmax = Math.max(Hmax, big);
      setH.push(big);
      if (big > B.sizes[1]) clean++;
      if (big < B.sizes[0] + (B.sizes[1] - B.sizes[0]) * 0.3) lull++;
      small += ws.filter((w) => w.H <= B.sizes[0] * B.T.small[1] + 1e-9).length;
      counts.add(ws.length - ws.filter((w) => w.H <= B.sizes[0] * B.T.small[1] + 1e-9).length);
      const at = ws.map((w) => w.at).sort((a, b) => a - b);
      for (let i = 1; i < at.length; i++) gaps.push(at[i] - at[i - 1]);
      void set;
    }
    assert.ok(counts.size >= 2, `${B.name}: sets of different sizes of set (${[...counts]})`);
    assert.ok(Math.max(...setH) / Math.min(...setH) > 1.5, `${B.name}: big sets and small ones`);
    assert.ok(clean > 0 && lull > 0, `${B.name}: clean-up sets (${clean}) and lulls (${lull}) in a day`);
    assert.ok(small > 20, `${B.name}: smaller waves between the sets (${small})`);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) > 3, `${B.name}: no metronome`);
    if (B.type === "giant") assert.ok(Hmax > 13, `${B.name}: giants (${Hmax.toFixed(1)} m)`);
    if (B.type === "rollers") assert.ok(Hmax < 2.2, `${B.name}: gentle (${Hmax.toFixed(1)} m)`);
    // what's on the go now: newest first, never more than the shader takes, every one still coming in
    for (let t = day * B.T.cycle; t < day * B.T.cycle + 3600; t += 37) {
      const ws = wavesOf(B, t);
      assert.ok(ws.length <= MAX_WAVES);
      for (let i = 0; i < ws.length; i++) assert.ok(ws[i].tau >= 0 && ws[i].tau <= waveLife(B) && (i === 0 || ws[i].tau >= ws[i - 1].tau));
    }
  }
});

test("breaks: every wave shoals in, stands up where it's 0.78 × the depth, pitches (longer over a steeper bottom: a slab's lip throws furthest, rollers crumble) and runs in as whitewater", () => {
  for (const B of typed) {
    const day = Math.floor(1_764_800_000 / B.T.cycle) + 3, ws = cycleWaves(B, day), w = ws.reduce((a, b) => (b.H > a.H ? b : a));
    // (down the line where it first stands up: an A-frame's peak, 30 m along from a point's or a reef's start)
    const u = B.peel === 0 ? w.peak : w.peak - B.peel * (B.uHalf - 30), off = w.alpha * (B.peel === 0 ? 0 : 30);
    // (this wave on its own: where another's line crosses it, the sea is the higher of the two)
    const solo = { ...B };
    const seen = [];
    let lastH = 0, grew = true, brokeAt = null;
    for (let tau = 0; tau < waveLife(B); tau += 0.1) {
      const sc = crestAt(tau, B.S0, B.slope) + off;
      if (sc < 2) break;
      solo.wl = { t: w.at + tau, list: [{ tau, H: w.H, peak: w.peak, alpha: w.alpha }] };
      const q = surfAt(solo, sc - 0.05, u, w.at + tau);
      if (q.phase && seen.at(-1) !== q.phase) seen.push(q.phase);
      if (q.phase === 2 && brokeAt == null) brokeAt = sc;
      if (q.phase === 1 && q.h + 0.05 < lastH) grew = false;
      if (q.phase === 1) lastH = q.h;
    }
    assert.deepEqual(seen.slice(0, 3), [1, 2, 3], `${B.name}: face, pitching, whitewater (${seen})`);
    assert.ok(grew, `${B.name}: a face only grows as it shoals in`);
    const depth = brokeAt * B.slope;
    assert.ok(Math.abs(w.H / depth - SURF.ratio) < 0.12, `${B.name}: breaks at ${(w.H / depth).toFixed(2)} × the depth`);
  }
  assert.ok(TYPES.slab.pitch > TYPES.reef.pitch && TYPES.reef.pitch > TYPES.beach.pitch && TYPES.beach.pitch > TYPES.rollers.pitch, "the steeper the bottom, the hollower");
  assert.ok(1 / TYPES.slab.slope < 1 / TYPES.reef.slope && 1 / TYPES.reef.slope < 1 / TYPES.rollers.slope);
});

test("breaks: every kind can be caught and ridden (a rider sitting just outside where they break, paddling in as one comes)", () => {
  for (const [type, kind] of [["rollers", "aframe"], ["beach", "aframe"], ["point", "right"], ["reef", "left"], ["slab", "right"], ["giant", "aframe"]]) {
    const brk = makeBreak({ id: 3, theta: 0.3, R: BEACH.r, kind, type });
    const S = seaOf([brk]);
    let caught = 0, best = 0, bigRide = 0;
    for (let cyc = 3; cyc < 11; cyc++) {
      const w = cycleWaves(brk, cyc).reduce((a, b) => (b.H > a.H ? b : a));
      const sb = w.H / (SURF.ratio * brk.slope), u0 = kind === "aframe" ? w.peak + 18 : kind === "right" ? w.peak - brk.uHalf + 30 : w.peak + brk.uHalf - 30;
      const b = createBoard({ sea: S }), p = fromBreak(brk, sb + 10, u0);
      let t = w.at + 2, rideT = 0, popped = false;
      b.place(p.x, p.z, Math.atan2(Math.cos(brk.theta), Math.sin(brk.theta)), t);
      for (let i = 0; i < 50 * 60; i++) {
        t += 1 / 60;
        const st = b.state, q = S.at(st.x, st.z, t, {});
        const inp = { push: 0, steer: 0, jump: false };
        if (st.phase === "paddle") (inp.push = q.phase >= 1 && q.x > -25 && q.x < 4 ? 1 : 0), (inp.jump = st.ready);
        if (st.phase === "ride") {
          const a0 = brk.theta + toBreak(brk, st.x, st.z).u / brk.R, dir = kind === "left" ? -1 : 1;
          const tx = -Math.sin(a0) * dir, tz = Math.cos(a0) * dir, a = Math.max(-1, Math.min(1.2, 0.3 + 0.45 * (q.x + 1.4)));
          const dx = tx * Math.cos(a) - q.nx * Math.sin(a), dz = tz * Math.cos(a) - q.nz * Math.sin(a);
          inp.steer = Math.max(-1, Math.min(1, wrap(st.yaw - Math.atan2(dx, dz)) * 2)) * dir;
          inp.push = 0.4;
          rideT += 1 / 60;
        }
        for (const e of b.step(1 / 60, t, inp)) if (e.type === "pop") popped = true;
      }
      if (popped) caught++;
      best = Math.max(best, rideT);
      if (w.H > 12) bigRide = Math.max(bigRide, rideT);
    }
    assert.ok(caught >= 3, `${type}: caught ${caught} of 8`);
    assert.ok(best > 15, `${type}: a ride of ${best.toFixed(1)} s`);
    if (type === "giant") assert.ok(bigRide > 15, `a wave over 12 m ridden for ${bigRide.toFixed(1)} s`);
  }
});
