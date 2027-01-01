// Send Skiing (game/meta/skiing.mjs, public/js/skiing/): ten original courses from green to double black, skied with
// Sendy Universe's own ski physics (meta/ski/ride.js, untouched); parties by code in one code space with the other
// games; a race starts when everyone in the room is ready (or, after a while, without the ones who aren't, who start
// late); late joins and rejoins; every run judged by the server from the moves it keeps (too fast, off the mountain or
// before GO is put back; a missed gate costs two seconds, more than half of them the run); the best time wins; NPC
// racers skied by the server; the board.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { COURSES, COURSE_IDS, CROSSES, CURLS, DUELS, GROUPS, JUMPS, LEVELS, MOGUL_RULES, NORDIC, PARK_EVENTS, RINKS, SLIDES, PARK_RULES, RACES, RULES, countTurn, courseCard, courseOf, featureAt, finishAt, judgeGates, parkScore } from "../../public/js/skiing/courses.js";
import { PARK_LEVELS, SKIER_LEVEL_IDS, createSkier, jumpInput, nordicInput, parkInput, skateInput, skierInput, sledInput } from "../../public/js/skiing/npc.js";
import { SKATE, createLaps, createSkate, lapOf, lapStep, resumeLaps, rinkOf, skateBound, strideTop } from "../../public/js/skiing/skate.js";
import { SLED, SLEDS, SLED_KINDS, createSled } from "../../public/js/skiing/sled.js";
import { MOTORS, MOTOR_LEVELS, SNOWBIKE, createMotor, motorBound, motorInput, motorSlots, trackOf } from "../../public/js/skiing/motor.js";
import { CURL_LEVELS, SHEET, SIDES, TEAM, TEE_WEIGHT, bestThrow, createGame, endOf, fromButton, gameStep, gameSweep, gameThrow, handThrow, inHouse, runOut, runStones, scoreOf, throwerOf, stepStones, stoneRows, stoneScore, throwStone, wouldSweep } from "../../public/js/skiing/curling.js";
import { HILL, createFlight, createJump, flightJudge, flightMove, judgeSeed, jumpFlags, jumpPoints, jumpStep, styleOf } from "../../public/js/skiing/jump.js";
import { LEGS, PACE, RANGE, createLegs, createShooting, hitsOf, legsInput, legsKept, legsStep, nordicStep, paceBound, penaltyOf, rangeStep, seedOf, shoot, shotAt, swayAt } from "../../public/js/skiing/nordic.js";
import { KICKERS, PIPE_HALF, PIPE_WALL, TRICK } from "../../public/js/meta/ski/resort.js";
import { SKI, createRide } from "../../public/js/meta/ski/ride.js";
import { COURSE as SEND_CUP, defaultGear } from "../../public/js/meta/ski/resort.js";
import { NPC_LEVEL_IDS } from "../../public/js/meta/circuit/npc.js";
import { KEEP } from "../keep.mjs";
import { SKIING, createSkiing } from "../skiing.mjs";
import { createDown, faceDown, holdDown, isDownhill } from "../../public/js/skiing/downhill.js";
import { AIR_CAM, airBlend, airLook, airTurns } from "../../public/js/skiing/aircam.js";
import { partyPeek } from "../invites.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";
import { GAME_SOCKETS } from "../index.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);
const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const deg = (r) => (r * 180) / Math.PI;

test("courses: ten, each its own hill, original names, easiest first from green to double black", () => {
  assert.equal(RACES.length, 10);
  assert.equal(COURSES.length, RACES.length + PARK_EVENTS.length + DUELS.length + NORDIC.length + JUMPS.length + SLIDES.length + RINKS.length + CURLS.length + CROSSES.length, "the races, then the park events, head to head, Nordic, the jump hill, the ice tracks, the ice ovals, the curling sheet, snow cross");
  assert.deepEqual(COURSES.slice(0, 10), RACES);
  // the lobby's groups hold every course once
  assert.deepEqual(GROUPS.flatMap((g) => g.list.map((c) => c.id)), COURSE_IDS);
  assert.ok(GROUPS.every((g) => g.name && g.emoji && g.list.length));
  assert.equal(new Set(COURSE_IDS).size, COURSES.length);
  assert.equal(new Set(COURSES.map((c) => c.name)).size, COURSES.length);
  assert.equal(new Set(RACES.map((c) => c.theme)).size, 10, "ten scenes");
  // no real race hill's, resort's or other game's name
  const deny = /streif|hahnenkamm|lauberhorn|kandahar|saslong|stelvio|birds of prey|kitzb|wengen|val d|aspen|vail|whistler|chamonix|zermatt|st\.? moritz|cortina|corbet|olympi|x[- ]?games|dew tour|laax|ssx|cool boarders|ski safari|riders republic|snow rider|shredders|mario|sonic/i;
  for (const c of COURSES) for (const t of [c.name, c.blurb, c.style]) assert.doesNotMatch(t, deny, `${c.id}: ${t}`);
  // every level has courses, in order; a harder level is steeper
  const ranks = RACES.map((c) => LEVELS[c.level].rank);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "easiest first");
  assert.deepEqual([...new Set(RACES.map((c) => c.level))], ["green", "blue", "black", "double"]);
  const steep = (c) => deg(Math.atan(courseOf(c.id).drop / c.length));
  for (const [a, b] of [["green", "blue"], ["blue", "black"], ["black", "double"]]) {
    const hi = Math.max(...RACES.filter((c) => c.level === a).map(steep)), lo = Math.min(...RACES.filter((c) => c.level === b).map(steep));
    assert.ok(lo > hi, `every ${b} is steeper than every ${a} (${lo.toFixed(1)}° against ${hi.toFixed(1)}°)`);
  }
  assert.ok(steep(RACES[0]) < 13 && steep(RACES[9]) > 26, "from a gentle hill to a real steep");
  for (const c of RACES) {
    const card = courseCard(c);
    assert.ok(card.length >= 600 && card.length <= 2400 && card.drop > 100 && card.gates >= 10, `${c.id}: ${JSON.stringify(card)}`);
  }
  for (const c of COURSES) assert.ok(c.blurb.length <= 110 && !c.blurb.includes("…"), `${c.id}: a short blurb`);
});

test("courses: the ground is whole (no steps but the lips), the start is flat and clear, the finish stops you", () => {
  for (const c of COURSES) {
    const K = courseOf(c.id), n = [0, 1, 0];
    assert.ok(Math.abs(K.heightAt(K.cx(K.L), K.L) - K.heightAt(K.cx(K.L), K.L)) < 1e-9);
    assert.ok(Math.abs(K.base(K.L)) < 1e-6, `${c.id}: the finish line is height 0`);
    // down the racing line and both edges: never a step up or down of more than the slope allows, bar a lip's drop
    for (const off of [0, -1, 1]) {
      let last = null;
      for (let z = K.z0 + 6; z < K.z1 - 6; z += 0.5) {
        const x = off ? K.cx(z) + off * (K.halfAt(z) - 0.5) : K.xLine(z), y = K.heightAt(x, z);
        const lip = K.kickers.some((q) => z > q.z - 0.6 && z < q.z + 2);
        if (last != null && !lip) assert.ok(Math.abs(y - last) < 0.6, `${c.id}: a step of ${(y - last).toFixed(2)} m at z ${z} (${off})`);
        last = y;
      }
    }
    // the normal is a unit vector, pointing up
    for (let z = 0; z < K.L; z += 37) assert.ok(Math.abs(Math.hypot(...K.normalAt(K.xLine(z), z, n)) - 1) < 1e-9 && n[1] > 0.7, `${c.id}: the normal at ${z}`);
    // the start: eight places side by side on the flat deck behind the wand, on the piste, nothing in the way
    assert.equal(K.slots.length, RULES.slots);
    // (a jump hill: one behind the other; an ice track: one block, each in their turn; an ice oval: two rows behind its line)
    if (!K.rink) assert.equal(new Set(K.slots.map((s) => (K.hill ? s.z : s.x))).size, K.chute ? 1 : RULES.slots);
    for (const s of K.rink ? [] : K.slots) {
      assert.ok(s.z < 0 && Math.abs(s.x) < K.halfAt(s.z) - 1, `${c.id}: place ${s.n} on the piste`);
      // (an ice track's trough begins a few metres behind its block)
      assert.ok(Math.abs(K.heightAt(s.x, s.z) - K.heightAt(s.x, s.z - (K.chute ? 2.5 : 6))) < 0.25, `${c.id}: place ${s.n} stands on the flat`);
      for (let z = s.z - 3; z < 60; z += 1) assert.equal(K.treeAt(s.x, z), false, `${c.id}: a tree in front of place ${s.n}`);
    }
    // the run-out: flat, then back uphill (everyone stops)
    assert.ok(K.heightAt(K.cx(K.L + 150), K.L + 150) > K.heightAt(K.cx(K.L + 70), K.L + 70) + 3, `${c.id}: the run-out climbs`);
    assert.ok(K.minMs > (c.event === "park" ? 9_000 : 15_000) && K.minMs < (c.nordic ? 75_000 : 70_000), `${c.id}: the floor ${K.minMs}`);
  }
});

test("courses: every gate is on the piste, two poles a real gap apart, one side then the other; none where you're in the air; trees keep off the line", () => {
  for (const c of RACES) {
    const K = courseOf(c.id);
    assert.ok(K.gates.length >= 12 && K.gates.length <= 40, `${c.id}: ${K.gates.length} gates`);
    K.gates.forEach((g, i) => {
      assert.equal(g.i, i);
      assert.ok(g.b[0] - g.a[0] >= 5.5 && g.a[1] === g.z && g.b[1] === g.z, `${c.id}: gate ${i}'s poles`);
      const cx = K.cx(g.z), w = K.halfAt(g.z);
      assert.ok(g.a[0] > cx - w && g.b[0] < cx + w, `${c.id}: gate ${i} on the piste`);
      if (i) assert.ok(g.z - K.gates[i - 1].z >= 15, `${c.id}: gate ${i} is ${g.z - K.gates[i - 1].z} m after the last`);
      if (i) assert.equal(g.side, -K.gates[i - 1].side, `${c.id}: gate ${i} is on the other side`);
      assert.ok(g.z > 40 && g.z < K.L - 40, `${c.id}: gate ${i} clear of the start and the finish`);
      for (const q of K.kickers) assert.ok(g.z < q.z - 25 || g.z > q.z + 50, `${c.id}: gate ${i} at a lip (${q.z})`);
      // no trunk between the poles, nor just outside them
      for (let x = g.a[0] - 1; x <= g.b[0] + 1; x += 0.25) assert.equal(K.treeAt(x, g.z), false, `${c.id}: a tree in gate ${i}`);
    });
    // nothing within 2.5 m of the racing line (any level's), top to bottom
    for (const inside of [0, 0.1, 0.2]) for (let z = -2; z < K.L + 60; z += 0.5) for (let d = -2.5; d <= 2.5; d += 0.5) assert.equal(K.treeAt(K.xLine(z, inside) + d, z), false, `${c.id}: a tree on the line at ${z}`);
    for (const t of K.trees) assert.ok(Math.abs(t.x - K.cx(t.z)) < RULES.out, `${c.id}: a tree off the mountain`);
  }
  assert.ok(courseOf("glades").trees.some((t) => Math.abs(t.x - courseOf("glades").cx(t.z)) < courseOf("glades").halfAt(t.z) - 2), "the glades have trees on the run");
  assert.equal(courseOf("glacier").trees.length, 0, "the glacier is above the trees");
});

/** Skis course K as an NPC of a level from place n: { t, missed, crashes, top, air } (t: s from GO, or -1). */
function skiDown(K, level, n = 0, seed = 5) {
  let sd = seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const d = createSkier(level, rnd), slot = K.slots[n], ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt }), inp = {};
  ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
  const out = { t: -1, missed: 0, crashes: 0, top: 0, air: 0, off: 0 };
  let next = 0;
  for (let t = 0; t < 300 && out.t < 0; t += 1 / 30) {
    if (t < d.react) continue;
    const ax = ride.s.x, az = ride.s.z;
    for (const e of ride.step(1 / 30, skierInput(d, ride.s, K, 1 / 30, inp))) if (e.type === "crash") out.crashes++;
    next = judgeGates(K, next, ax, az, ride.s.x, ride.s.z, (g, ok) => ok || out.missed++);
    out.top = Math.max(out.top, Math.hypot(ride.s.vx, ride.s.vz));
    out.off = Math.max(out.off, Math.abs(ride.s.x - K.cx(ride.s.z)));
    if (!ride.s.onSnow) out.air += 1 / 30;
    if (finishAt(K, az, ride.s.z) >= 0) out.t = t;
  }
  out.stop = () => {
    for (let t = 0; t < 30; t += 1 / 30) ride.step(1 / 30, skierInput(d, ride.s, K, 1 / 30, inp));
    return { z: ride.s.z, v: Math.hypot(ride.s.vx, ride.s.vz) };
  };
  return out;
}

test("courses: an NPC of every level skis every course from every place to the finish, every gate made, no crash, well over the floor; then stops in the corral", () => {
  assert.deepEqual(SKIER_LEVEL_IDS, NPC_LEVEL_IDS, "the levels are the other games' own");
  const times = {};
  for (const c of RACES) {
    const K = courseOf(c.id);
    for (const level of SKIER_LEVEL_IDS) {
      for (const n of level === "normal" ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 7]) {
        const r = skiDown(K, level, n, 5 + n);
        assert.ok(r.t > 0, `${c.id} ${level} from ${n}: no finish`);
        assert.equal(r.missed, 0, `${c.id} ${level} from ${n}: missed ${r.missed}`);
        assert.equal(r.crashes, 0, `${c.id} ${level} from ${n}: crashed`);
        assert.ok(r.off < K.halfAt(0) + 30 && r.off < RULES.out, `${c.id} ${level}: ${r.off.toFixed(0)} m off the centre line`);
        assert.ok(r.t * 1000 > K.minMs * 1.15, `${c.id} ${level}: ${r.t.toFixed(1)} s is near the floor (${K.minMs} ms)`);
        assert.ok(r.top < SKIING.vmax, `${c.id} ${level}: ${r.top.toFixed(1)} m/s is over what the server keeps`);
        (times[c.id] ??= {})[level] ??= r.t;
        if (n === 0) {
          const end = r.stop();
          assert.ok(end.v < 1.5 && end.z > K.L && end.z < K.z1 - 10, `${c.id} ${level}: stopped at ${end.z.toFixed(0)} doing ${end.v.toFixed(1)}`);
        }
      }
    }
    assert.ok(times[c.id].hard < times[c.id].normal && times[c.id].normal < times[c.id].easy, `${c.id}: hard beats normal beats easy (${JSON.stringify(times[c.id])})`);
    assert.ok(times[c.id].hard > 25 && times[c.id].easy < 120, `${c.id}: a run is half a minute to two (${JSON.stringify(times[c.id])})`);
  }
  // the jumps throw you, the drops drop you
  for (const id of ["rollers", "cornice", "fullsend"]) assert.ok(skiDown(courseOf(id), "hard").air > 1.5, `${id}: air`);
  assert.ok(skiDown(courseOf("bunny"), "hard").air < 0.3, "the bunny hill keeps you on the snow");
});

test("the skiing is Sendy Universe's own: the server and the page ski with ride.js as it is, and the Send Cup's gate rules", () => {
  const server = read("meta/skiing.mjs"), page = read("public/js/skiing/main.js"), courses = read("public/js/skiing/courses.js"), npc = read("public/js/skiing/npc.js");
  for (const [f, s] of [["skiing.mjs", server], ["main.js", page]]) assert.match(s, /import \{[^}]*\bcreateRide\b[^}]*\} from "[./]+(?:public\/js\/)?meta\/ski\/ride\.js"/, `${f} skis with ride.js`);
  // nothing here has physics of its own: no gravity, no grip, no drag
  for (const [f, s] of [["skiing.mjs", server], ["main.js", page], ["courses.js", courses], ["npc.js", npc]]) assert.doesNotMatch(s, /\b(9\.81|gripSkid|dragTuck|turnFast)\b/, `${f} has no ski physics of its own`);
  assert.equal(RULES.penaltyMs, SEND_CUP.penaltyMs, "a missed gate costs what it does in the Send Cup");
  assert.ok(SKIING.vmax > SKI.maxSpeed && SKIING.vmax <= 40, "the server keeps any speed skis reach");
  // the resort in the world is as it was: nothing of it imports the new game
  for (const f of fs.readdirSync(new URL("../../public/js/meta/ski/", import.meta.url))) assert.doesNotMatch(read(`public/js/meta/ski/${f}`), /skiing\//, `meta/ski/${f}`);
  assert.doesNotMatch(read("meta/ski.mjs"), /skiing/);
});

/** Skis K from its first place to z1, then turns straight back up the hill and pushes with all it has for `s` s: what it got. */
function climb(K, z1, secs, hold = true, hz = 60) {
  const ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt }), s = ride.s, g = K.slots[0], D = createDown(g.z), inp = { steer: 0, fwd: 0, jump: false, grab: false };
  const d = createSkier("normal", () => 0.5), L = createLegs(), J = createJump(), ski = K.hill ? jumpInput : K.nordic ? nordicInput : K.event === "park" ? parkInput : skierInput;
  ride.place(g.x, g.y, g.z, g.heading, 0);
  const step = (i) => {
    if (hold) faceDown(D, s, i);
    K.hill && i !== inp ? jumpStep(ride, J, K, 1 / hz, i) : K.nordic ? nordicStep(ride, L, 1 / hz, i, i === inp) : ride.step(1 / hz, i);
    if (hold) holdDown(D, K, s);
  };
  const i = {};
  for (let t = 0; t < 200 && s.z < z1; t += 1 / hz) step(ski(d, s, K, 1 / hz, i));
  let low = s.z, back = 0, air = 0, left = 0, v0 = Math.hypot(s.vx, s.vz);
  for (let t = 0; t < secs; t += 1 / hz) {
    // (carved round to face straight back up, the skis never far off the way they go: swung round faster they'd only slide backward)
    const off = Math.atan2(Math.sin(s.heading - Math.PI), Math.cos(s.heading - Math.PI)), skid = Math.atan2(Math.sin(s.heading - Math.atan2(s.vx, s.vz)), Math.cos(s.heading - Math.atan2(s.vx, s.vz)));
    inp.steer = Math.hypot(s.vx, s.vz) > 3 && Math.abs(skid) > 0.5 ? 0 : Math.max(-1, Math.min(1, 3 * off));
    inp.fwd = 1;
    const was = s.onSnow, y = s.y;
    step(inp);
    low = Math.max(low, s.z);
    back = Math.max(back, low - s.z);
    if (was && !s.onSnow && low - s.z > 1) left++;
    if (!s.onSnow) air = Math.max(air, s.y - K.heightAt(s.x, s.z));
    assert.ok(Number.isFinite(s.x + s.y + s.z + s.vx + s.vy + s.vz), `${K.id}: ${JSON.stringify([s.x, s.y, s.z])}`);
  }
  return { back, left, air, low, v0, s, D, step, inp };
}
test("skiing goes down the hill: turn back up at speed and push with all you have, and you get RULES.back metres and no more, on every run", () => {
  assert.ok(RULES.back >= 4 && RULES.back <= 8, "a little way: a carve's swing, not a feature's length");
  let free = 0;
  for (const c of [...RACES, ...PARK_EVENTS, ...DUELS, ...NORDIC]) {
    const K = courseOf(c.id);
    assert.ok(isDownhill(K), c.id);
    for (const z1 of [K.L * 0.22, K.L * 0.45]) {
      const r = climb(K, z1, 14);
      assert.ok(r.back <= RULES.back + 1e-6, `${c.id} from ${z1 | 0} m: ${r.back.toFixed(2)} m back up`);
      assert.ok(r.low < K.L, `${c.id}: still on the run (${r.low | 0} of ${K.L} m)`);
      assert.ok(r.left <= 2, `${c.id}: the limit never lifts you off the snow (${r.left} times)`);
      free = Math.max(free, climb(K, z1, 14, false).back);
      // and down again as ever: turned round, it skis on past where it was
      const on = Math.min(r.low + 15, K.L - 1);
      for (let t = 0; t < 14 && r.s.z < on; t += 1 / 60) (r.inp.steer = Math.max(-1, Math.min(1, 3 * Math.atan2(Math.sin(r.s.heading), Math.cos(r.s.heading))))), (r.inp.fwd = 1), r.step(r.inp);
      assert.ok(r.s.z >= on, `${c.id}: and on down (${r.s.z.toFixed(1)} of ${on.toFixed(1)})`);
    }
  }
  assert.ok(free > 30, `without it you climb far back up (${free.toFixed(0)} m)`);
  // laps, a sheet of ice and a sled's track are no hill
  for (const c of [...RINKS, ...CROSSES, ...CURLS, ...SLIDES]) assert.equal(isDownhill(courseOf(c.id)), false, c.id);
});
test("skiing goes down the hill: back up it nobody gains height or speed by staying, and the limit itself never gives any", () => {
  const K = courseOf("superpipe"), E = (s) => (s.vx ** 2 + s.vy ** 2 + s.vz ** 2) / 2 + SKI.g * s.y, n = [0, 1, 0];
  for (const x of [0, 6, 9.5, -8]) for (const up of [-25, -12, -2]) for (const gone of [0.5, 3, 5.9]) {
    const z = 200, D = createDown(z), y = K.heightAt(x, z - gone);
    K.normalAt(x, z - gone, n);
    // (a skier on the snow, going across the pipe and back up it)
    const s = { x, y, z: z - gone, vx: 14, vz: up, vy: -(14 * n[0] + up * n[2]) / n[1], n: n.slice(), onSnow: true, rail: null }, e = E(s);
    D.e = e - 60; // (it has gained 60 J/kg since the furthest down: carved round and round)
    holdDown(D, K, s);
    assert.ok(E(s) <= D.e + 15 + 1e-6, `at ${x} m across, ${up} m/s, ${gone} m back: ${(E(s) - D.e).toFixed(1)} J/kg over`);
    assert.ok(s.vz >= -(RULES.back - gone) * 3 - 1e-9 && Math.abs(s.vx * s.n[0] + s.vy * s.n[1] + s.vz * s.n[2]) < 1e-6, "slower up the hill, still along the snow");
  }
  // standing still back up it you can always get going again
  const s = { x: 0, y: K.heightAt(0, 197), z: 197, vx: 5, vy: 0, vz: 1, n: [0, 1, 0], onSnow: true, rail: null }, D = { low: 200, held: false, e: -1e6 };
  holdDown(D, K, s);
  assert.deepEqual([s.vx, s.vz], [5, 1]);
});
test("skiing goes down the hill: a run skied down it is the run it was, to the metre", () => {
  for (const id of ["bunny", "fullsend", "slopestyle", "superpipe", "moguls", "biathlon"]) {
    const K = courseOf(id), run = (hold) => {
      const r = climb(K, K.L - 5, 0, hold, 30);
      return [r.s.x, r.s.y, r.s.z, r.v0];
    };
    assert.deepEqual(run(true), run(false), id);
  }
});

// --- parties --------------------------------------------------------------------------------------------------------
// --- the park events ---------------------------------------------------------------------------------------------------------
test("park: four events on the ski mountains' own kickers, rails, boxes and superpipe, each feature on the line and found under your skis", () => {
  assert.deepEqual(PARK_EVENTS.map((c) => c.id), ["slopestyle", "bigair", "superpipe", "moguls", "aerials", "railjam"]);
  assert.deepEqual(PARK_EVENTS.map((c) => c.format), ["features", "air", "pipe", "moguls", "air", "features"]);
  for (const c of PARK_EVENTS) {
    const K = courseOf(c.id), card = courseCard(c);
    assert.equal(c.event, "park");
    assert.equal(c.level, "park");
    assert.equal(K.event, "park");
    assert.equal(K.gates.length, 0, `${c.id}: no gates, the tricks are the run`);
    assert.equal(card.event, "park");
    assert.match(c.name, /^Send /, "under Send's own name");
    // features in order down the hill, none over another, each clear of the start and the finish
    K.features.forEach((f, i) => {
      assert.equal(f.i, i);
      assert.ok(f.z0 > 30 && f.z1 < K.L - 20, `${c.id}: ${f.name} is clear of the start and the finish`);
      if (i) assert.ok(f.z0 >= K.features[i - 1].z1, `${c.id}: ${f.name} begins after the one before ends`);
      assert.equal(featureAt(K, f.on), i);
      assert.equal(Math.abs(K.xLine(f.on) - (K.cx(f.on) + f.u)) < 0.5, true, `${c.id}: the line runs over ${f.name}`);
    });
    assert.equal(featureAt(K, 5), -1, "the open snow is no feature");
    // a rail is found from on top of it along its whole length, and not from beside it or far above it
    for (const r of K.rails) {
      for (const k of [0.05, 0.5, 0.95]) {
        const j = Math.min(r.pts.length - 2, Math.floor(k * (r.pts.length - 1))), f = k * (r.pts.length - 1) - j, a = r.pts[j], b = r.pts[j + 1];
        const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, y = a.y + (b.y - a.y) * f;
        const hit = K.railAt(x, z, y + 0.05);
        assert.equal(hit?.rail, r, `${r.id}: found ${k} along`);
        assert.ok(Math.abs(hit.top - y) < 0.02 && hit.dz > 0.7, `${r.id}: its top and its way`);
        assert.equal(K.railAt(x + r.hw + 1, z, y), null, `${r.id}: not from beside it`);
        assert.equal(K.railAt(x, z, y + 3), null, `${r.id}: not from far above it`);
        assert.ok(y > K.heightAt(x, z) + 0.1, `${r.id}: over the snow ${k} along`);
      }
      assert.ok(["rail", "box"].includes(r.kind) && ["down", "flat", "kink", "rainbow", "gap"].includes(r.prof));
    }
    // a kicker is the ski mountains' own size (an aerials kicker this game's: steeper), standing up out of the snow on the line
    for (const q of K.jumps) {
      if (c.id === "aerials") assert.ok(!KICKERS[q.size] && (2 * q.K.H) / q.K.L > 0.8, "an aerials kicker throws you up");
      else assert.equal(q.K, KICKERS[q.size]);
      const x = K.cx(q.lip) + q.u;
      assert.ok(K.heightAt(x, q.lip) - K.heightAt(x + q.K.hw + 6, q.lip) > q.K.H * 0.8, `${c.id}: the ${q.size} kicker's lip stands ${q.K.H} m up`);
    }
    if (K.pipe) {
      const z = (K.pipe.from + K.pipe.to) / 2, c0 = K.cx(z);
      assert.ok(Math.abs(K.heightAt(c0 + PIPE_HALF + 2, z) - K.heightAt(c0, z) - PIPE_WALL) < 0.6, "the pipe's walls stand their height over its floor");
      assert.ok(K.pipeAt(c0, z).wall === 0 && K.pipeAt(c0 + PIPE_HALF, z).wall === 1 && K.pipeAt(c0 - PIPE_HALF, z).l < 0, "the floor, the lip, the other side");
      assert.equal(K.pipeAt(c0, K.pipe.from - 5), null);
      assert.equal(K.features.length, 0, "the pipe is one long feature: every hit counts as its own");
    } else assert.ok(K.features.length >= 2);
    for (const t of K.trees) assert.ok(Math.abs(t.x - K.cx(t.z)) > 8, `${c.id}: a tree in the park`);
  }
  assert.equal(courseOf("slopestyle").features.length, 6);
  assert.equal(courseOf("railjam").features.length, 6);
  assert.equal(courseOf("bigair").features.length, 2);
  assert.notEqual(courseOf("bunny").event, "park", "a race is no park event");
  assert.equal(courseOf("bunny").railAt(0, 50, courseOf("bunny").heightAt(0, 50)), null);
});

test("park: a run's score is the best trick on each feature, the two best different airs, or the four best pipe hits; a hop is no trick", () => {
  const slope = courseOf("slopestyle"), air = courseOf("bigair"), pipe = courseOf("superpipe");
  const t = (f, pts, label = `t${pts}`) => ({ f, pts, label });
  // features: one trick a feature, the best; nothing off a feature
  let r = parkScore(slope, [t(0, 200), t(0, 350), t(1, 100), t(-1, 900), t(5, 40), t(5, PARK_RULES.minPts - 1)]);
  assert.equal(r.score, 350 + 100 + 40);
  assert.deepEqual(r.counted.map((x) => x.pts), [350, 100, 40]);
  // big air: the best two, never the same trick twice, only off the kickers
  r = parkScore(air, [t(0, 900, "Backflip"), t(1, 850, "Backflip"), t(1, 500, "360"), t(-1, 2000, "720"), t(0, 300, "180")]);
  assert.equal(r.score, 900 + 500);
  assert.deepEqual(r.counted.map((x) => x.label), ["Backflip", "360"]);
  // the pipe: the best four hits, wherever they were
  r = parkScore(pipe, [t(-1, 100), t(-1, 700), t(-1, 300), t(-1, 500), t(-1, 600), t(-1, 10)]);
  assert.equal(PARK_RULES.pipeHits, 4);
  assert.equal(r.score, 700 + 600 + 500 + 300);
  // (the same wall again is one hit, the best of them: hits count hitGap m apart at least)
  const at = (z, pts) => ({ f: -1, z, pts, label: `t${pts}` }), gap = PARK_RULES.hitGap;
  r = parkScore(pipe, [at(100, 500), at(101, 800), at(100 + gap - 1, 700), at(100 + 2 * gap, 300), at(300, 200)]);
  assert.deepEqual(r.counted.map((x) => x.pts), [800, 300, 200]);
  assert.deepEqual(parkScore(slope, []), { score: 0, counted: [] });
  // moguls: the best air on each kicker, the turns (to a most), and the clock against the par
  const mog = courseOf("moguls"), M = MOGUL_RULES;
  r = parkScore(mog, [t(0, 300), t(0, 200), t(1, 400), t(-1, 900)], { turns: 10 });
  assert.equal(r.score, 300 + 400 + 10 * M.turnPts);
  assert.deepEqual([r.turnPts, r.speedPts], [10 * M.turnPts, 0], "no clock until the line");
  r = parkScore(mog, [], { turns: 999, ms: mog.par - 5000 });
  assert.equal(r.score, M.turnMax * M.turnPts + 5 * M.speedPts);
  assert.equal(parkScore(mog, [], { turns: 0, ms: 1 }).score, M.speedMax, "the clock's points have a most");
  assert.equal(parkScore(mog, [], { turns: 0, ms: mog.par + 9000 }).score, 0, "over the par: none");
  // a turn is a swing of the skis from one side of the fall line to the other, past the angle
  const c = { side: 0, n: 0 }, T = (M.turnDeg * Math.PI) / 180;
  for (const a of [0, T * 0.9, -T * 0.9, T * 1.1, T * 1.5, T * 0.2, -T * 1.1, -T * 2, T * 1.2, T * 1.2 + Math.PI * 2]) countTurn(c, a);
  assert.equal(c.n, 3, "left, right, left: three turns, and holding one side is one");
  // and each further down the hill than the last: a wiggle on one bump is one turn
  const w = { side: 0, n: 0 };
  for (let k = 0; k < 20; k++) countTurn(w, k % 2 ? T * 2 : -T * 2, 40 + (k % 3) * 0.3);
  assert.equal(w.n, 1);
  countTurn(w, -T * 2, 44), countTurn(w, T * 2, 47);
  assert.equal(w.n, 3, "on down the bumps they count again");
});

test("moguls: a field of bumps in three bands, skied crest to crest: gentle to ski, dug deep where it's drawn", () => {
  const K = courseOf("moguls"), B = K.bumps;
  assert.equal(K.format, "moguls");
  assert.ok(K.par > K.minMs * 2);
  assert.equal(B.bands.length, 3);
  for (const b of B.bands) {
    assert.ok(K.bumpAt((b[0] + b[1]) / 2) && !K.bumpAt(b[0] - 1) && !K.bumpAt(b[1] + 1));
    for (const q of K.jumps) assert.ok(b[1] <= q.z - 3 || b[0] >= q.lip + q.K.T + q.K.D, "no bumps on a kicker or its landing");
    // what is skied rises by A at a crest; what is drawn is dug by `dig` in a trough, and not at all on a crest
    let rise = 0, dig = 0, crestDig = 1;
    for (let z = b[0] + 8; z < b[1] - 8; z += 0.19) {
      for (let u = -6; u <= 6; u += 0.17) {
        const x = K.cx(z) + u, d = K.digAt(x, z);
        dig = Math.max(dig, d);
        const up = K.heightAt(x, z) - K.base(z) - K.def.dish * (u / K.halfAt(z)) ** 2;
        rise = Math.max(rise, up);
        if (up > B.A * 0.97) crestDig = Math.min(crestDig, d);
      }
    }
    assert.ok(rise > B.A * 0.9 && rise < B.A * 1.1, `a crest rises ${rise.toFixed(3)} m`);
    assert.ok(dig > B.dig * 0.9 && dig <= B.dig, `a trough is drawn ${dig.toFixed(2)} m down`);
    assert.ok(crestDig < 0.03, "a crest is drawn where it is skied");
  }
  assert.equal(K.digAt(K.cx(5), 5), 0);
  assert.equal(courseOf("bunny").digAt(0, 100), 0, "no other course is dug");
  // gentle enough to stay on the snow at a mogul skier's speed: the crest's curve holds 9 m/s
  assert.ok(9.81 / ((B.A / 2) * ((2 * Math.PI) / B.every) ** 2) > 9 ** 2);
});

test("dual slalom: two courses side by side, the same gates in each; a racer skis either, and an NPC the one on its side of the start", () => {
  assert.deepEqual(DUELS.map((c) => c.id), ["dual"]);
  const K = courseOf("dual");
  assert.ok(K.lanes >= 5 && K.gates.length >= 20);
  for (const g of K.gates) {
    assert.ok(Math.abs(g.alt[0] - g.a[0] - 2 * K.lanes) < 1e-9 && Math.abs(g.alt[1] - g.b[0] - 2 * K.lanes) < 1e-9, "the other course's gate is this one, two lanes over");
    assert.ok(g.b[0] < K.cx(g.z) - 0.5 && g.alt[0] > K.cx(g.z) + 0.5, "one course each side of the middle");
    assert.ok(g.alt[1] < K.cx(g.z) + K.halfAt(g.z) - 1 && g.a[0] > K.cx(g.z) - K.halfAt(g.z) + 1, "both on the piste");
    assert.ok(Math.abs(K.xLine(g.z, 0, 1) - K.xLine(g.z, 0, 0) - 2 * K.lanes) < 1e-9);
  }
  // either course's gap makes the gate; between the two courses (or outside both) is a miss, on the nearer lane
  const g = K.gates[0], judge = (x) => {
    let out = null;
    judgeGates(K, 0, x, g.z - 1, x, g.z + 1, (gg, ok, f, lane) => (out ??= [ok, lane]));
    return out;
  };
  assert.deepEqual(judge((g.a[0] + g.b[0]) / 2), [true, 0]);
  assert.deepEqual(judge((g.alt[0] + g.alt[1]) / 2), [true, 1]);
  assert.deepEqual(judge(g.b[0] + 2), [false, 0]);
  assert.deepEqual(judge(g.alt[0] - 2), [false, 1]);
  assert.deepEqual(judge(g.alt[1] + 3), [false, 1]);
  // a one-course race reports lane 0 and has no second gap
  assert.equal(courseOf("slalom").lanes, 0);
  assert.ok(courseOf("slalom").gates.every((x) => !x.alt));
  // NPCs: every level, from both sides of the start: every gate made in their own course, no crash, the times alike
  const times = {};
  for (const level of SKIER_LEVEL_IDS) {
    for (const n of [0, 1, 6, 7]) {
      let sd = 5 + n;
      const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const d = createSkier(level, rnd), slot = K.slots[n], ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt }), inp = {}, lanes = new Set();
      ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
      let next = 0, missed = 0, crashes = 0, done = -1;
      for (let tt = 0; tt < 200 && done < 0; tt += 1 / 30) {
        if (tt < d.react) continue;
        const ax = ride.s.x, az = ride.s.z;
        for (const e of ride.step(1 / 30, skierInput(d, ride.s, K, 1 / 30, inp))) if (e.type === "crash") crashes++;
        next = judgeGates(K, next, ax, az, ride.s.x, ride.s.z, (gg, ok, f, lane) => (ok || missed++, lanes.add(lane)));
        if (finishAt(K, az, ride.s.z) >= 0) done = tt;
      }
      assert.ok(done > 0 && missed === 0 && crashes === 0, `${level} from ${n}: ${done.toFixed(1)} s, ${missed} missed, ${crashes} crashes`);
      assert.deepEqual([...lanes], [slot.x > 0 ? 1 : 0], `${level} from ${n} skis the course on its side`);
      assert.ok(done * 1000 > K.minMs * 1.15);
      (times[level] ??= []).push(done);
    }
    assert.ok(Math.max(...times[level]) - Math.min(...times[level]) < 1.5, `${level}: the two courses ski alike (${times[level].map((x) => x.toFixed(1))})`);
  }
  assert.ok(times.hard[0] < times.normal[0] && times.normal[0] < times.easy[0]);
});

/** Rides park event K as an NPC of a level from place n: { t (s to the line, or −1), score, tricks, crashes, top, high }. */
/** An NPC of `level` skis Nordic course K from place n, as the server skis it; the server's own bound on a racer is kept beside it. */
function skiNordic(K, level, n = 0, seed = 5) {
  let sd = seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const d = createSkier(level, rnd), ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt }), g = K.slots[n], inp = {};
  ride.place(g.x, g.y, g.z, g.heading, 0);
  const r = { t: 0, missed: 0, crashes: 0, top: 0, sprint: 0, blown: 0, struck: 0, low: 1, d };
  let next = 0, last = { x: g.x, z: g.z, t: 0 }, pace = SKI.pushMax + PACE.room, lead = 0;
  const kept = { e: 1, blown: false };
  for (let k = 0; k < 30 * 420; k++) {
    const dt = 1 / 30, ax = ride.s.x, az = ride.s.z, i = nordicInput(d, ride.s, K, dt, inp);
    for (const e of nordicStep(ride, d.legs, dt, i, i.sprint)) if (e.type === "crash") r.crashes++;
    r.t += dt;
    r.top = Math.max(r.top, Math.hypot(ride.s.vx, ride.s.vz));
    if (d.legs.sprint) r.sprint += dt;
    if (d.legs.blown) r.blown += dt;
    next = judgeGates(K, next, ax, az, ride.s.x, ride.s.z, (gt, ok) => ok || r.missed++);
    if (k % 3 === 2) {
      // a move every 0.1 s, judged as skiing.mjs judges one
      const dts = r.t - last.t, dist = Math.hypot(ride.s.x - last.x, ride.s.z - last.z);
      pace = paceBound(pace, dts, K.heightAt(last.x, last.z) - K.heightAt(ride.s.x, ride.s.z), legsKept(kept, dts, d.legs.sprint));
      lead = Math.max(-PACE.lead, lead + dist - (pace + PACE.tol) * dts);
      if (lead > PACE.lead) r.struck++, (lead = 0);
      r.low = Math.min(r.low, kept.e);
      last = { x: ride.s.x, z: ride.s.z, t: r.t };
    }
    if (finishAt(K, az, ride.s.z) >= 0) return r;
  }
  r.t = -1;
  return r;
}
test("Nordic: the legs: a sprint skates faster than a push and empties them; blown legs come back slowly; the server's count is the same", () => {
  const L = createLegs(), s = { vx: 0, vy: 0, vz: 6, heading: 0, onSnow: true, crash: 0 };
  // a sprint from full legs: the skis' own extra push, for 1/burn s
  let t = 0;
  for (; !L.blown && t < 30; t += 0.05) {
    const inp = legsInput(L, s, { fwd: 1 }, true);
    assert.equal(inp.rocket, true);
    legsStep(L, 0.05);
  }
  assert.ok(Math.abs(t - 1 / LEGS.burn) < 0.2, `empty after ${t.toFixed(1)} s`);
  // blown: no sprint, most strides missed, until they are back
  let strides = 0, n = 0;
  for (t = 0; L.blown; t += 0.05, n++) {
    const inp = legsInput(L, { ...s, vz: 4 }, { fwd: 1 }, true);
    assert.ok(!inp.rocket && !L.sprint);
    strides += inp.fwd > 0 ? 1 : 0;
    legsStep(L, 0.05);
  }
  assert.ok(Math.abs(t - LEGS.back / LEGS.rest) < 0.2 && strides / n < 0.5, `back after ${t.toFixed(1)} s, pushing ${((strides / n) * 100).toFixed(0)}% of it`);
  // no sprint without a push, from a standstill, or when already gliding faster than one (that costs nothing)
  for (const [state, inp] of [[s, { fwd: 0 }], [{ ...s, vz: 1 }, { fwd: 1 }], [{ ...s, vz: 12 }, { fwd: 1 }], [{ ...s, onSnow: false }, { fwd: 1 }]]) {
    legsInput(L, state, inp, true);
    assert.ok(!L.sprint && !inp.rocket, JSON.stringify(state));
  }
  // the server's count, from the sprint the moves say: the same sums; a page that sprints for ever gets what legs give
  const kept = { e: 1, blown: false };
  let on = 0;
  for (t = 0; t < 120; t += 0.1) on += legsKept(kept, 0.1, true) ? 0.1 : 0;
  const most = (1 + LEGS.grace + 120 * LEGS.rest) / (LEGS.burn + LEGS.rest);
  assert.ok(on > 30 && on <= most + 1, `${on.toFixed(0)} s of sprint in 120 (${most.toFixed(0)} at most)`);
  // the bound: a push's speed, a sprint's, and no more than the hill gives
  assert.equal(paceBound(0, 0.1, 0, false), SKI.pushMax + PACE.room);
  assert.equal(paceBound(0, 0.1, 0, true), LEGS.sprintV + PACE.room);
  assert.ok(paceBound(8, 1, 5, false) < Math.sqrt(64 + 2 * SKI.g * 5) && paceBound(8, 1, 5, false) > 11.5);
  assert.ok(paceBound(12, 1, 0, false) < 12 && paceBound(12, 1, -3, false) < 9.5, "it eases on the flat, and falls on a climb");
});

test("Nordic: a carved turn makes no speed there (as it does on a downhill), so nobody skates for nothing", () => {
  const K = courseOf("nordic"), mk = () => createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt });
  const weave = (step) => {
    const ride = mk(), g = K.slots[0], L = createLegs();
    ride.place(g.x, g.y, g.z, g.heading, 0);
    let top = 0;
    for (let k = 0; k < 30 * 8; k++) {
      const inp = { fwd: 1, steer: Math.floor(k / 15) % 2 ? 1 : -1 };
      step(ride, L, inp);
      top = Math.max(top, Math.hypot(ride.s.vx, ride.s.vz));
    }
    return top;
  };
  const own = weave((ride, L, inp) => ride.step(1 / 30, inp)), here = weave((ride, L, inp) => nordicStep(ride, L, 1 / 30, inp, false));
  assert.ok(own > SKI.pushMax + 2, `the skis' own way: weaving reaches ${own.toFixed(1)} m/s`);
  assert.ok(here < SKI.pushMax + 1, `on a Nordic track: ${here.toFixed(1)} m/s`);
});

test("Nordic: two courses that roll, climbs and all; an NPC of every level skis them inside what the server allows, the harder the faster", () => {
  assert.deepEqual(NORDIC.map((c) => [c.id, c.group, Boolean(c.nordic)]), [["nordic", "nordic", true], ["biathlon", "nordic", true]]);
  assert.equal(GROUPS.at(-5).id, "nordic");
  for (const c of COURSES) assert.ok(LEVELS[c.level], `${c.id}: its level (${c.level}) is one the lobby knows`);
  const mean = {};
  for (const c of NORDIC) {
    const K = courseOf(c.id);
    assert.ok(K.nordic && K.event !== "park");
    // it climbs: twice at least, 3 m and more each
    let climbs = 0, low = K.heightAt(K.cx(0), 0);
    for (let z = 0, h; z < K.L; z += 2) (h = K.heightAt(K.cx(z), z)), h < low ? (low = h) : h > low + 3 && (climbs++, (low = h + 99));
    assert.ok(climbs >= 2, `${c.id}: ${climbs} climbs`);
    for (const g of K.gates) assert.ok(g.w >= 10 && Math.abs(g.x - K.cx(g.z)) < 0.5, `${c.id}: gate ${g.i} is a wide one, on the track`);
    // a range's mat is on the flat, with room to stop before it
    for (const r of K.ranges) {
      assert.ok(RANGE.kinds[r.kind], r.kind);
      for (let z = r.z - 20; z <= r.z + RANGE.mat; z += 2) assert.ok(Math.abs(K.heightAt(K.cx(z), z) - K.heightAt(K.cx(z + 2), z + 2)) < 0.03, `${c.id}: range ${r.i} is on the flat at ${z}`);
    }
    for (const level of SKIER_LEVEL_IDS) {
      const runs = [0, 3, 7].map((n) => skiNordic(K, level, n, 5 + n));
      for (const r of runs) {
        assert.ok(r.t > 0 && r.missed === 0 && r.crashes === 0, `${c.id} ${level}: ${JSON.stringify({ t: r.t, missed: r.missed, crashes: r.crashes })}`);
        assert.ok(r.struck === 0 && r.low > -LEGS.grace, `${c.id} ${level}: the server would have put it back (${r.struck}, legs ${r.low.toFixed(2)})`);
        assert.ok(r.t * 1000 > K.minMs * 1.08 && r.top < 14, `${c.id} ${level}: ${r.t.toFixed(1)} s (floor ${K.minMs}), top ${r.top.toFixed(1)} m/s`);
        assert.ok(r.sprint > 8, `${c.id} ${level}: sprinted ${r.sprint.toFixed(0)} s`);
        if (K.ranges.length) {
          // it stopped at both ranges and fired five at each; every miss is 10 s
          assert.deepEqual(r.d.shoot.map((b) => [b.shots, b.done]), K.ranges.map(() => [RANGE.shots, true]));
          assert.equal(penaltyOf(r.d.shoot, true), (K.ranges.length * RANGE.shots - hitsOf(r.d.shoot)) * RANGE.missMs);
        }
      }
      mean[`${c.id}.${level}`] = runs.reduce((a, r) => a + r.t, 0) / runs.length;
    }
    assert.ok(mean[`${c.id}.hard`] < mean[`${c.id}.normal`] - 1 && mean[`${c.id}.normal`] < mean[`${c.id}.easy`] - 1, `${c.id}: ${JSON.stringify(mean)}`);
  }
});

test("biathlon: the sights sway and settle; a shot is judged from where it was aimed and when; five a range, misses and shots not taken cost time", () => {
  const seed = seedOf(3, 2, 0);
  assert.notEqual(seed, seedOf(3, 2, 1));
  assert.notEqual(seed, seedOf(3, 1, 0));
  for (const kind of Object.keys(RANGE.kinds)) {
    const K = RANGE.kinds[kind];
    let early = 0, late = 0;
    for (let t = 0; t < 3; t += 0.05) early = Math.max(early, Math.hypot(...swayAt(seed, kind, t)));
    for (let t = 20; t < 23; t += 0.05) late = Math.max(late, Math.hypot(...swayAt(seed, kind, t)));
    assert.ok(early > K.r * 1.5 && early <= K.sway * 1.5 && late < early * 0.5, `${kind}: sways ${early.toFixed(2)} at first, ${late.toFixed(2)} once settled`);
    // aimed at a target less the sway: down; a radius and a bit off: a miss; a target already down doesn't count twice
    const [sx, sy] = swayAt(seed, kind, 2.5);
    assert.equal(shotAt(seed, kind, 2.5, 1 - sx, -sy), 3);
    assert.equal(shotAt(seed, kind, 2.5, 1 - sx + K.r + 0.05, -sy), -1);
    assert.equal(shotAt(seed, kind, 2.5, 1 - sx, -sy, 1 << 3), -1);
    // held on the middle target with no thought for the sway: sometimes, not always
    let hits = 0;
    for (let t = 0; t < 30; t += 0.1) hits += shotAt(seed, kind, t, 0, 0) === 2 ? 1 : 0;
    assert.ok(hits > 15 && hits < 285, `${kind}: ${hits} of 300`);
  }
  assert.ok(RANGE.kinds.standing.sway > RANGE.kinds.prone.sway, "standing sways more");
  // a range: you take the mat by stopping on it; five shots, no faster than gapS; past it, it's done with
  const K = courseOf("biathlon"), list = createShooting(K), r0 = K.ranges[0];
  assert.equal(rangeStep(K, list, r0.z - 1, 8, 10), null, "skiing over it is no stop");
  assert.ok(RANGE.mat >= 4 && RANGE.stop >= 3, "a mat long enough to stop on from a push's speed");
  assert.equal(shoot(list[0], seed, 1, 0, 0), null, "no shot before you've stopped");
  const b = rangeStep(K, list, r0.z - 1, 1, 12);
  assert.ok(b === list[0] && b.at === 12);
  const aimAt = (k, t) => [k - 2 - swayAt(seed, b.kind, t)[0], -swayAt(seed, b.kind, t)[1]];
  assert.equal(shoot(b, seed, 1, ...aimAt(0, 1)), 0);
  assert.equal(shoot(b, seed, 1.2, ...aimAt(1, 1.2)), null, "too soon after the last");
  assert.equal(shoot(b, seed, 1.6, ...aimAt(1, 1.6)), 1);
  assert.equal(shoot(b, seed, 2.2, 99, 99), -1, "an aim out of the sights is brought back in, and misses");
  assert.deepEqual([b.shots, b.down, hitsOf(list), penaltyOf(list)], [3, 0b11, 2, RANGE.missMs]);
  // off the mat with two shots left: they are misses; the second range never stopped at: five more, at the end
  assert.equal(rangeStep(K, list, r0.z + RANGE.mat + 1, 6, 20), null);
  assert.ok(b.done);
  assert.equal(shoot(b, seed, 9, ...aimAt(2, 9)), null);
  assert.equal(penaltyOf(list), 3 * RANGE.missMs);
  assert.equal(penaltyOf(list, true), 8 * RANGE.missMs);
});

function rideDown(K, level, n = 0, seed = 5) {
  let sd = seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const d = createSkier(level, rnd), slot = K.slots[n], ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt }), inp = {}, s = ride.s;
  ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
  const out = { t: -1, crashes: 0, top: 0, high: 0, tricks: [], off: 0, turns: 0 }, tc = { side: 0, n: 0 };
  let fz = 0, was = true;
  for (let t = 0; t < 200 && out.t < 0; t += 1 / 30) {
    const az = s.z;
    for (const e of ride.step(1 / 30, parkInput(d, s, K, 1 / 30, inp))) {
      if (e.type === "crash") out.crashes++;
      if (e.type === "land" && e.trick && e.trick.pts > 0) out.tricks.push({ f: featureAt(K, fz), pts: e.trick.pts, label: e.trick.label, clean: e.trick.clean });
    }
    if (was && (!s.onSnow || s.rail)) fz = az;
    was = s.onSnow && !s.rail;
    out.top = Math.max(out.top, Math.hypot(s.vx, s.vz));
    out.high = Math.max(out.high, s.y - K.heightAt(s.x, s.z));
    out.off = Math.max(out.off, Math.abs(s.x - K.cx(s.z)));
    if (K.bumps && s.onSnow && !(s.crash > 0) && K.bumpAt(s.z)) out.turns = countTurn(tc, s.heading);
    if (finishAt(K, az, s.z) >= 0) out.t = t;
  }
  out.score = parkScore(K, out.tricks, { turns: out.turns, ms: out.t > 0 ? out.t * 1000 : null }).score;
  return out;
}

test("park: an NPC of every level rides every event to the line with a real score, inside what the server keeps; harder levels score more", () => {
  assert.deepEqual(Object.keys(PARK_LEVELS), SKIER_LEVEL_IDS);
  for (const c of PARK_EVENTS) {
    const K = courseOf(c.id), mean = {};
    for (const level of SKIER_LEVEL_IDS) {
      const runs = [0, 1, 2, 3, 4, 5].map((n) => rideDown(K, level, n, 7 + n * 31));
      for (const [n, r] of runs.entries()) {
        assert.ok(r.t > 0, `${c.id} ${level} from ${n}: never reached the line`);
        assert.ok(r.t * 1000 > K.minMs * 1.15 && r.t < 90, `${c.id} ${level}: ${r.t.toFixed(1)} s`);
        assert.ok(r.top < (K.pipe ? SKIING.vmaxPipe : SKIING.vmax) - 2, `${c.id} ${level}: ${r.top.toFixed(1)} m/s is over what the server keeps`);
        assert.ok(r.high < SKIING.above - 5, `${c.id} ${level}: ${r.high.toFixed(1)} m over the snow`);
        assert.ok(r.off < K.halfAt(0), `${c.id} ${level}: ${r.off.toFixed(0)} m off the middle`);
        assert.ok(r.crashes <= 1, `${c.id} ${level} from ${n}: ${r.crashes} crashes`);
        assert.ok(r.tricks.length <= SKIING.tricks, "under the most tricks a run keeps");
      }
      assert.ok(runs.filter((r) => r.crashes).length <= 2, `${c.id} ${level}: most runs stay up`);
      mean[level] = runs.reduce((a, r) => a + r.score, 0) / runs.length;
      assert.ok(mean[level] > 600, `${c.id} ${level}: a mean score of ${mean[level].toFixed(0)}`);
    }
    assert.ok(mean.hard > mean.normal && mean.normal > mean.easy, `${c.id}: hard outscores normal outscores easy (${JSON.stringify(mean)})`);
  }
  // the features are ridden, not skied past: a normal rider gets a trick on most of a slopestyle's and a rail jam's
  for (const id of ["slopestyle", "railjam"]) {
    const K = courseOf(id), r = rideDown(K, "normal", 0, 7);
    assert.ok(new Set(r.tricks.filter((x) => x.f >= 0).map((x) => x.f)).size >= K.features.length - 1, `${id}: ${JSON.stringify(r.tricks.map((x) => x.f))}`);
  }
  assert.ok(rideDown(courseOf("superpipe"), "normal", 0, 7).tricks.length >= PARK_RULES.pipeHits - 1, "wall to wall down the pipe");
  assert.ok(rideDown(courseOf("bigair"), "hard", 0, 7).tricks.some((x) => x.pts >= TRICK.sendPts), "big air is big");
  // moguls: turns all the way down, more of them the better the rider; aerials: flips off both kickers, never the same jump twice
  const mg = Object.fromEntries(SKIER_LEVEL_IDS.map((l) => [l, rideDown(courseOf("moguls"), l, 0, 7)]));
  assert.ok(mg.easy.turns >= 12 && mg.normal.turns > mg.easy.turns && mg.hard.turns >= mg.normal.turns && mg.hard.turns <= 40, JSON.stringify(Object.values(mg).map((x) => x.turns)));
  assert.ok(mg.hard.t < mg.normal.t && mg.normal.t < mg.easy.t && mg.hard.t * 1000 < courseOf("moguls").par, "a better rider is quicker through the bumps, and under the par");
  for (const l of SKIER_LEVEL_IDS) {
    const air = rideDown(courseOf("aerials"), l, 2, 7), counted = parkScore(courseOf("aerials"), air.tricks).counted;
    assert.equal(counted.length, 2, `${l}: two different jumps (${air.tricks.map((x) => x.label)})`);
    assert.ok(counted.every((x) => /flip|Cork/.test(x.label)), `${l}: ${counted.map((x) => x.label)}`);
  }
});

function setup({ codeTaken = () => false, db = true, looksOf = null, score = () => 0 } = {}) {
  const clock = clockAt();
  const st = db ? store(clock) : null;
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sk = createSkiing({ db: st?.db ?? null, clock, codeTaken, random, looksOf, score });
  async function page(account = 0) {
    const ws = fakeSocket();
    await sk.connect(ws, null, async () => (account ? { account, name: `@skier${account}` } : null));
    const p = { ws, account };
    p.op = (m) => ws.msg(m);
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.all = (op) => ws.sent.filter((m) => m.op === op);
    p.says = () => ws.sent.filter((m) => m.op === "say").map((m) => m.text);
    return p;
  }
  /** Time passes: the server's clock, its tick and its NPCs. */
  const wait = (ms, step = 100) => {
    for (let k = 0; k < ms; k += step) clock.advance(step), sk.driveAll(), sk.tick();
  };
  return { clock, sk, page, wait, st };
}
/** Skis seat p down course K from z0 to z1 at `v` m/s, a move every 100 ms, `off` m beside the racing line. */
function ski(env, p, K, z0, z1, v = 25, off = 0) {
  let z = z0;
  while (z < z1) {
    z = Math.min(z1, z + v * 0.1);
    const x = K.xLine(z) + off;
    env.clock.advance(100);
    p.op({ op: "mv", p: [x, K.heightAt(x, z), z], ry: 0, v: [0, v], f: 4 });
    env.sk.driveAll();
    env.sk.tick();
  }
  return z;
}
const go = (env) => env.wait(SKIING.placeMs + SKIING.introMs + SKIING.countMs + 100);

test("skiing: a party by code, the ready room, the count, runs judged gate by gate, the best time wins, then the room again", async () => {
  const xp = [];
  const env = setup({ score: (a, kind) => (xp.push([a, kind]), 12) });
  try {
    const a = await env.page(1), b = await env.page(2);
    const gear = { ...defaultGear({}), ride: "board" };
    a.op({ op: "new", course: "pines", gear });
    const { code, seat: sa, token } = a.last("seat");
    assert.match(code, /^[A-Z]{6}$/);
    assert.ok(token && token.length === 24);
    b.op({ op: "join", code: code.toLowerCase() });
    const sb = b.last("seat").seat;
    let room = a.last("room").room;
    assert.equal(room.members.length, 2);
    assert.equal(room.course, "pines");
    assert.equal(room.members[0].gear.ride, "board", "A races on the board they brought");
    assert.equal(room.members[1].gear, null, "B on the plain set");
    // only the host sets the course
    b.op({ op: "set", course: "slalom" });
    assert.match(b.says().at(-1), /host/);
    a.op({ op: "ready", ready: true });
    assert.equal(a.last("room").room.phase, "room");
    assert.ok(a.last("room").anyway > 0, "A may start without B after a while");
    b.op({ op: "ready", ready: true });
    assert.equal(a.last("room").room.phase, "count");
    const race = a.last("race").race, K = courseOf("pines");
    assert.equal(race.racers.length, 2);
    assert.equal(race.gates, K.gates.length);
    const slotA = K.slots[race.racers.find((r) => r.id === sa).slot];
    assert.notEqual(slotA.n, race.racers.find((r) => r.id === sb).slot, "side by side, each their own place");
    // a move in the count away from the start is put back
    a.op({ op: "mv", p: [slotA.x, K.heightAt(slotA.x, 30), 30], ry: 0 });
    assert.deepEqual(a.last("snap").p, [slotA.x, slotA.y, slotA.z]);
    go(env);
    assert.equal(a.last("room").room.phase, "race");
    // A skis the line and makes every gate; B, slower and wide of three gates, comes home later with penalties
    const g3 = K.gates[3].z - 8, g6 = K.gates[6].z - 8;
    ski(env, b, K, 0, g3, 24);
    const waited = env.clock() - race.goAt;
    ski(env, a, K, 0, K.L + 5, 28);
    assert.equal(a.all("gate").length, K.gates.length);
    assert.ok(a.all("gate").every((g) => g.ok));
    let v = a.last("race").race;
    const ra = v.racers.find((r) => r.id === sa);
    assert.equal(ra.place, 1);
    assert.equal(ra.result.missed, 0);
    assert.ok(ra.result.ms === ra.result.raw && ra.result.ms > K.minMs && ra.result.pb, JSON.stringify(ra.result));
    assert.ok(Math.abs(ra.result.ms - waited - (K.L / 28) * 1000) < 150, `timed from GO to the line, along the move that crossed it (${ra.result.ms} after waiting ${waited})`);
    assert.ok(v.winAt > 0, "the first one home starts the clock on the rest");
    assert.equal(a.last("home").id, sa);
    ski(env, b, K, g3, g6, 27, 14); // (wide of gates 3, 4 and 5)
    ski(env, b, K, g6, K.L + 5, 27);
    assert.equal(b.all("gate").filter((g) => !g.ok).length, 3);
    const over = a.last("over").last;
    assert.equal(over.winner, sa);
    assert.deepEqual(over.rows.map((r) => [r.id, r.place]), [[sa, 1], [sb, 2]]);
    const rb = over.rows[1].result;
    assert.equal(rb.missed, 3);
    assert.equal(rb.ms, rb.raw + 3 * RULES.penaltyMs, "two seconds a missed gate");
    assert.deepEqual(over.rows.map((r) => r.xp), [12, 12]);
    assert.deepEqual(xp, [[1, "skiingRun"], [2, "skiingRun"]]);
    env.wait(SKIING.overMs + 200);
    room = a.last("room").room;
    assert.equal(room.phase, "room");
    assert.ok(room.members.every((m) => !m.ready));
    // the board: A's and B's runs (Send IDs), the best first, and what they rode
    const bd = env.sk.boards(1).courses.find((c) => c.id === "pines");
    assert.deepEqual(bd.board.map((r) => [r.account, r.kind, r.missed]), [[1, "board", 0], [2, "ski", 3]]);
    assert.equal(bd.mine, ra.result.ms);
    assert.deepEqual([bd.level, bd.gates, bd.length], ["blue", K.gates.length, K.L]);
    // Play again on the results screen: one tap each, and the next race counts down at once
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    assert.equal(a.last("room").room.phase, "count");
    env.wait(SKIING.placeMs + SKIING.introMs + SKIING.countMs + SKIING.maxMs + 2000, 1000);
    assert.equal(a.last("room").room.phase, "over", "a race nobody skis times out");
    assert.equal(a.last("over").last.winner, null);
    assert.ok(a.last("over").last.rows.every((r) => r.result.dnf === "time"));
    a.op({ op: "ready", ready: true });
    env.wait(300);
    assert.equal(a.last("room").room.phase, "over", "one of two tapped Play again: the results stay");
    b.op({ op: "ready", ready: true });
    env.wait(300);
    assert.equal(a.last("room").room.phase, "count", "everyone tapped Play again: the next race is on");
  } finally {
    env.st?.close();
  }
});

test("skiing: a move faster than skis go, off the mountain or under the snow is put back; too many gates missed, or a run quicker than the hill allows, is no time", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), c = await env.page(3);
    a.op({ op: "new", course: "bunny" });
    const { code } = a.last("seat");
    b.op({ op: "join", code });
    c.op({ op: "join", code });
    for (const p of [a, b, c]) p.op({ op: "ready", ready: true });
    const K = courseOf("bunny");
    go(env);
    // B at 39.9 m/s from GO: each move is kept (under vmax), but no run is that quick from a standing start
    ski(env, b, K, 0, K.L + 5, 39.9);
    const rb = a.last("race").race.racers.find((r) => r.result?.dnf === "too quick to be true");
    assert.ok(rb, "a run under the hill's floor is no time");
    ski(env, a, K, 0, 60, 25);
    const snaps = a.all("snap").length;
    // a jump down the hill, a step off the mountain's side, a dive under the snow: each put back where it was
    env.clock.advance(100);
    a.op({ op: "mv", p: [K.xLine(400), K.heightAt(K.xLine(400), 400), 400], ry: 0 });
    assert.equal(a.all("snap").length, snaps + 1, "too fast");
    assert.ok(Math.abs(a.last("snap").p[2] - 60) < 0.01);
    env.clock.advance(3000);
    a.op({ op: "mv", p: [K.cx(62) + RULES.side + 5, 0, 62], ry: 0 });
    assert.equal(a.all("snap").length, snaps + 2, "off the mountain");
    a.op({ op: "mv", p: [K.xLine(62), K.heightAt(K.xLine(62), 62) - 10, 62], ry: 0 });
    assert.equal(a.all("snap").length, snaps + 3, "under the snow");
    a.op({ op: "mv", p: ["x", 0, 62], ry: 0 });
    a.op({ op: "mv", p: [K.xLine(62), NaN, 62], ry: 0 });
    assert.equal(a.all("snap").length, snaps + 3, "nonsense is dropped unread");
    assert.equal(a.all("gate").length, 0, "nothing judged from a move that wasn't kept");
    // A skis on, wide of every gate: more than half missed is no time
    ski(env, a, K, 60, K.L + 5, 25, 14);
    let ra = a.last("race").race.racers.find((r) => r.result?.dnf && /gates missed/.test(r.result.dnf));
    assert.ok(ra, "no time for a run that missed most gates");
    assert.equal(a.last("race").race.winAt, 0, "a run with no time starts no clock on the rest");
    // C makes it properly and wins; neither of the others is on the board
    ski(env, c, K, 0, K.L + 5, 22);
    const over = a.last("over").last;
    assert.equal(over.rows[0].result.missed, 0);
    assert.equal(over.winner, over.rows[0].id);
    assert.deepEqual(env.sk.boards(0).courses.find((x) => x.id === "bunny").board.map((r) => r.account), [3]);
  } finally {
    env.st?.close();
  }
});

test("skiing: a page that climbs back up the hill is put back; a little way up is kept; back from a reload it still counts from the furthest down", async () => {
  const env = setup();
  try {
    const a = await env.page(1);
    a.op({ op: "new", course: "superpipe" });
    const { code, seat, token } = a.last("seat");
    a.op({ op: "ready", ready: true });
    const K = courseOf("superpipe"), x = K.xLine(200);
    go(env);
    ski(env, a, K, 0, 200, 15);
    const mv = (p, z, ms = 300) => (env.clock.advance(ms), p.op({ op: "mv", p: [K.xLine(z), K.heightAt(K.xLine(z), z), z], ry: Math.PI, v: [0, -8], f: 0 }));
    assert.equal(a.all("snap").length, 0);
    mv(a, 197), mv(a, 200 - RULES.back);
    assert.equal(a.all("snap").length, 0, "a little way back up is skiing");
    mv(a, 200 - RULES.back - SKIING.backMore - 0.5);
    assert.equal(a.all("snap").length, 1, "further is put back");
    assert.ok(Math.abs(a.last("snap").p[2] - (200 - RULES.back)) < 0.01 && a.last("snap").low === 200, "where it was, with the furthest down it has been");
    // a step at a time wins no more, nor does a reload
    for (let z = 194; z > 150; z -= 1) mv(a, z, 150);
    assert.ok(a.last("snap").p[2] >= 200 - RULES.back - SKIING.backMore);
    a.ws.close();
    const b = await env.page(1);
    b.op({ op: "join", code, seat, token });
    const { resume } = b.last("race");
    assert.ok(resume.low === 200 && resume.p[2] < 200);
    env.wait(6000); // (nobody was there: the race waited, and counts them in again)
    mv(b, resume.p[2] - 3, 500);
    assert.equal(b.all("snap").length, 1);
    // "back on the course" stands it where it is, not back up
    env.clock.advance(SKIING.resetMs);
    b.op({ op: "reset" });
    assert.ok(b.last("snap").reset && b.last("snap").p[2] >= 200 - RULES.back - SKIING.backMore);
    // on down to the line, and past it: home, and free to slide about
    ski(env, b, K, b.last("snap").p[2], K.L + 5, 15);
    assert.equal(b.all("snap").length, 2);
    assert.ok(Number.isFinite(x));
  } finally {
    env.st?.close();
  }
});

test("skiing: back on the course puts you on the line where you are down the hill, stopped, and not too often", async () => {
  const env = setup();
  try {
    const a = await env.page(1);
    a.op({ op: "new", course: "meadow" });
    a.op({ op: "ready", ready: true });
    const K = courseOf("meadow");
    a.op({ op: "reset" });
    assert.equal(a.last("snap"), undefined, "nothing before GO");
    go(env);
    ski(env, a, K, 0, 200, 20, 30); // (30 m off the line: in the trees)
    a.op({ op: "reset" });
    const s = a.last("snap");
    assert.ok(s.reset && Math.abs(s.p[2] - 200) < 0.01 && Math.abs(s.p[0] - K.xLine(200)) < 0.01 && Math.abs(s.p[1] - K.heightAt(s.p[0], 200)) < 0.01);
    a.op({ op: "reset" });
    assert.equal(a.all("snap").length, 1, "once a second and a half at most");
    // and the run goes on from there, the gates below still to make
    const made = a.all("gate").length;
    ski(env, a, K, 200, K.L + 5, 22);
    assert.ok(a.all("gate").length > made && a.all("gate").slice(made).every((g) => g.ok));
    assert.ok(a.last("over").last.rows[0].result.ms > 0);
  } finally {
    env.st?.close();
  }
});

test("skiing: start anyway, a late start on Ready on your own clock, a late join by code", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), c = await env.page(3);
    a.op({ op: "new", course: "bunny" });
    const { code } = a.last("seat");
    b.op({ op: "join", code });
    a.op({ op: "ready", ready: true });
    a.op({ op: "anyway" });
    assert.match(a.says().at(-1), /start without them in \d+ s/);
    env.wait(SKIING.anywayMs + 200, 500);
    a.op({ op: "anyway" });
    assert.equal(a.last("room").room.phase, "count");
    assert.equal(a.last("race").race.racers.length, 1, "A alone in the start");
    go(env);
    const K = courseOf("bunny");
    ski(env, a, K, 0, 300, 25);
    // B taps Ready mid-race: in the start at once, on their own count; C joins by code and does the same
    b.op({ op: "ready", ready: true });
    let v = b.last("race").race;
    const rb = v.racers.find((r) => r.late);
    assert.ok(rb && rb.goAt > v.goAt, "B's own GO");
    c.op({ op: "join", code });
    assert.ok(c.last("race"), "a joiner mid-race sees the race");
    c.op({ op: "ready", ready: true });
    assert.equal(c.last("race").race.racers.filter((r) => r.late).length, 2);
    env.wait(SKIING.placeMs + SKIING.countMs + 100);
    // B's run is timed from B's own GO: quicker down the hill than A, B wins though A left first
    ski(env, b, K, 0, K.L + 5, 30);
    ski(env, a, K, 300, K.L + 5, 20);
    // once someone is home a new starter waits for the next race
    const d = await env.page(4);
    d.op({ op: "join", code });
    d.op({ op: "ready", ready: true });
    assert.match(d.says().at(-1), /nearly over/);
    env.wait(SKIING.afterWinMs + 500, 500);
    const over = a.last("over").last;
    assert.equal(over.rows[0].late, true);
    assert.equal(over.winner, over.rows[0].id);
    assert.ok(over.rows[0].result.ms < over.rows[1].result.ms);
    assert.equal(over.rows[2].result.dnf, "time", "C never skied");
  } finally {
    env.st?.close();
  }
});

test("skiing: a dropped page keeps its seat; back with its token (or a Send ID from any page) it skis on where it was", async () => {
  const env = setup();
  try {
    const a = await env.page(1), g = await env.page(0);
    a.op({ op: "new", course: "corduroy" });
    const { code } = a.last("seat");
    g.op({ op: "join", code });
    const { seat: sg, token } = g.last("seat");
    a.op({ op: "ready", ready: true });
    g.op({ op: "ready", ready: true });
    go(env);
    const K = courseOf("corduroy");
    ski(env, g, K, 0, 400, 25);
    const gatesBefore = g.all("gate").length;
    g.ws.close();
    env.wait(500);
    assert.ok(a.last("race").race.racers.find((r) => r.id === sg).away, "the others see it's away");
    // back on a new page with the token: the same seat, where it stopped, the gates as they were
    const g2 = await env.page(0);
    g2.op({ op: "join", code, seat: sg, token: "wrong" });
    assert.notEqual(g2.last("seat")?.seat, sg, "not without its token");
    g2.op({ op: "leave" });
    g2.op({ op: "join", code, seat: sg, token });
    assert.equal(g2.last("seat").seat, sg);
    assert.ok(g2.last("seat").back);
    const resume = g2.last("race").resume;
    assert.ok(Math.abs(resume.p[2] - 400) < 0.01);
    ski(env, g2, K, 400, K.L + 5, 25);
    assert.equal(g2.all("gate").length + gatesBefore, K.gates.length);
    assert.ok(a.last("race").race.racers.find((r) => r.id === sg).result.ms > 0);
    // a Send ID from another page, no token: theirs by who they are
    const a2 = await env.page(1);
    a2.op({ op: "join", code });
    assert.equal(a2.last("seat").seat, a.last("seat").seat);
    assert.match(a.says().at(-1), /another page/);
    // gone for good: the race waits for them (keep.mjs), then it's called off
    a2.ws.close();
    g2.ws.close();
    env.wait(SKIING.awayMs + SKIING.emptyMs + 2000, 1000);
    assert.equal(env.sk.rooms.size, 1);
    env.wait(KEEP.pauseMs, 1000);
    assert.equal(env.sk.rooms.size, 0);
  } finally {
    env.st?.close();
  }
});

test("skiing: one code space with the other games; a code that's another game's sends the page there; an invite's peek knows a ski party", async () => {
  const env = setup({ codeTaken: (c) => (c === "GOLFER" ? "golf" : c === "RACERS" ? "racing" : c === "SOCCER" ? "soccer" : false) });
  try {
    const a = await env.page(1), b = await env.page(2);
    a.op({ op: "join", code: "GOLFER" });
    assert.deepEqual(a.last("elsewhere"), { op: "elsewhere", code: "GOLFER", page: "golf" });
    a.op({ op: "join", code: "racers" });
    assert.equal(a.last("elsewhere").page, "racing");
    a.op({ op: "join", code: "NOBODY" });
    assert.match(a.says().at(-1), /No party has the code NOBODY/);
    a.op({ op: "join", code: "AB" });
    assert.match(a.says().at(-1), /six letters/i);
    a.op({ op: "new", course: "bunny" });
    const { code } = a.last("seat");
    assert.ok(env.sk.has(code) && env.sk.has(code.toLowerCase()) && !env.sk.has("GOLFER"));
    // a link never joins; the code does, in any case
    b.op({ op: "join", code: `https://sendy.gg/skiing?party=${code.toLowerCase()}` });
    assert.equal(b.last("seat"), undefined);
    b.op({ op: "join", code: code.toLowerCase() });
    assert.equal(b.last("seat").code, code);
    // what the invites and "Join a party" read (invites.mjs partyPeek)
    const peek = partyPeek({ golf: null, sports: null, racing: null, colosseum: null, skiing: env.sk });
    assert.deepEqual(peek(code), { game: "skiing", label: "Send Skiing", page: "/skiing", accounts: [1, 2], count: 2, max: 8, open: true, taking: true, locked: false });
    assert.equal(peek("NOBODY"), null);
    // the index gives every game the others' codes (one code space)
    const index = read("meta/index.mjs");
    assert.match(index, /skiing = createSkiing\(\{[^\n]*codeTaken: takenBut\("skiing"\)/);
    assert.match(index, /const holds = \{[^}]*skiing: \(c\) => skiing\?\.has\(c\)/, "the one list every other game asks");
    assert.match(index, /partyPeek\(\{ golf, sports, racing, skiing, colosseum, royale, skate, surfing, climbing, tournaments \}\)/);
    assert.ok(GAME_SOCKETS.has("/api/rh/skiing"));
  } finally {
    env.st?.close();
  }
});

test("skiing: NPC racers fill the start, are skied by the server down the hill and finish; a person can still win", async () => {
  const env = setup();
  try {
    const a = await env.page(1);
    a.op({ op: "new", course: "rollers", npcs: 7, level: "easy" });
    assert.equal(a.last("room").room.npcs, 7);
    a.op({ op: "set", npcs: 3, level: "hard" });
    a.op({ op: "set", npcs: 99, level: "nope" });
    assert.deepEqual([a.last("room").room.npcs, a.last("room").room.level], [7, "hard"]);
    a.op({ op: "set", npcs: 3 });
    a.op({ op: "ready", ready: true });
    const race = a.last("race").race, K = courseOf("rollers");
    assert.equal(race.racers.length, 4);
    const npcs = race.racers.filter((r) => r.npc);
    assert.equal(npcs.length, 3);
    assert.equal(new Set(race.racers.map((r) => r.slot)).size, 4, "each their own place");
    assert.ok(npcs.every((r) => r.id < 0 && r.name && r.name !== "Guest"), "named NPCs from the Universe's cast");
    go(env);
    // the server skis them: live rows ten a second, down the hill, on the snow
    ski(env, a, K, 0, 250, 31);
    const rows = a.last("st").rows.filter((r) => r[0] < 0);
    assert.equal(rows.length, 3);
    for (const r of rows) {
      assert.ok(r[3] > 80, `NPC ${r[0]} is ${r[3]} m down after 8 s`);
      assert.ok(Math.abs(r[2] - K.heightAt(r[1], r[3])) < 12, "on (or just over) the snow");
    }
    // A skis a quick clean run and beats them; they all get home
    ski(env, a, K, 250, K.L + 5, 31);
    // everyone (A) is home: the NPCs still on the hill are skied to the line at once, each with the time it would have set
    const over = a.last("over").last;
    assert.equal(over.rows.length, 4);
    assert.equal(over.rows[0].npc, false);
    assert.equal(over.winner, a.last("seat").seat);
    assert.ok(over.rows.slice(1).every((r) => r.npc && r.result.ms > over.rows[0].result.ms && r.result.missed === 0), JSON.stringify(over.rows));
    // none of them is on the board
    assert.deepEqual(env.sk.boards(0).courses.find((c) => c.id === "rollers").board.map((r) => r.account), [1]);
  } finally {
    env.st?.close();
  }
});

/**
 * Rides seat p down park event K as its page would: its own skis (ride.js) pressed by a park rider of a level, a move to
 * the server every 100 ms, and each trick it lands claimed (`trick`). Back: the tricks its own skis counted, and the
 * server's word on each. `lie`: extra fields put over every claim (a page that says more than it did).
 */
function ridePark(env, p, K, { level = "normal", seed = 9, lie = null, until = Infinity } = {}) {
  let sd = seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const race = p.last("race").race, seat = p.last("seat").seat, slot = K.slots[race.racers.find((r) => r.id === seat).slot];
  const d = createSkier(level, rnd), ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt }), s = ride.s, inp = {};
  ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
  const own = [], before = p.all("trick").length;
  let fz = 0, was = true;
  for (let t = 0; t < 150 && s.z < K.L + 4 && s.z < until; t += 0.1) {
    const landed = [];
    for (let k = 0; k < 3; k++) {
      const az = s.z;
      for (const e of ride.step(1 / 30, parkInput(d, s, K, 1 / 30, inp))) if (e.type === "land" && e.trick && e.trick.pts > 0) landed.push(e.trick);
      if (was && (!s.onSnow || s.rail)) fz = az;
      was = s.onSnow && !s.rail;
    }
    env.clock.advance(100);
    const air = !s.onSnow && !s.rail && s.air > 0.12;
    p.op({ op: "mv", p: [s.x, s.y, s.z], ry: ride.yaw, v: [s.vx, s.vz], f: (air ? 1 : 0) | (s.crash > 0 ? 2 : 0) | (s.grabbing ? 16 : 0) | (s.rail ? 32 : 0), ...(air ? { fl: s.flip } : {}) });
    for (const tr of landed) {
      own.push({ f: featureAt(K, fz), pts: tr.pts, label: tr.label });
      p.op({ op: "trick", air: tr.air, spin: tr.spin, flip: tr.flip, flipDir: tr.flipDir, grab: tr.grab, grabKind: tr.grabKind, rail: tr.rail, height: tr.height, clean: tr.clean, sw: tr.sw, spinDir: tr.spinDir, slide: tr.slide, slideSw: tr.slideSw, press: tr.press, pressKind: tr.pressKind, spinOn: tr.spinOn, ...lie });
    }
    env.sk.driveAll();
    env.sk.tick();
  }
  return { own, said: p.all("trick").slice(before), z: s.z };
}

test("park: a party rides for points: each trick is scored again from the moves the server kept, the best score wins, and Send IDs go on the event's board", async () => {
  const xp = [];
  const env = setup({ score: (account, kind) => (xp.push([account, kind]), 25) });
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("slopestyle");
    a.op({ op: "new", course: "slopestyle", npcs: 2, level: "easy" });
    const code = a.last("seat").code;
    b.op({ op: "join", code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    const race = a.last("race").race;
    assert.equal(race.event, "park");
    assert.equal(race.gates, 0);
    assert.equal(race.racers.length, 4);
    assert.ok(race.racers.every((r) => r.score === 0));
    go(env);
    // a trick before any air is nothing; so is one in a race that isn't a park (below)
    a.op({ op: "trick", air: 5, spin: 1440, flip: 720, grab: 3, height: 20, clean: true });
    assert.deepEqual([a.last("trick").ok, a.last("trick").pts, a.last("trick").score], [false, 0, 0], "nothing in the moves: nothing for it");
    // A rides the whole run as a hard rider; B stands at the start (its score stays 0)
    const A = ridePark(env, a, K, { level: "hard", seed: 21 });
    assert.ok(A.own.length >= 5, `A landed ${A.own.length} tricks`);
    assert.equal(A.said.length, A.own.length, "the server's word on each");
    const mine = parkScore(K, A.own);
    for (const [i, w] of A.said.entries()) {
      assert.equal(w.ok, true, `trick ${i} (${A.own[i].label}) counted`);
      assert.equal(w.f, A.own[i].f, `trick ${i} is on feature ${A.own[i].f}`);
      // never more than this page's own skis said, and near it (the moves are a tenth of a second apart)
      assert.ok(w.pts <= A.own[i].pts && w.pts >= A.own[i].pts * 0.7, `trick ${i} ${A.own[i].label}: ${w.pts} of ${A.own[i].pts}`);
    }
    const total = A.said.at(-1).score;
    assert.ok(total <= mine.score && total >= mine.score * 0.8, `the run: ${total} of ${mine.score}`);
    assert.ok(total > 2500, `a hard rider's slopestyle run: ${total}`);
    // home: the score is the result; the whole party hears it
    const home = b.all("home").find((m) => m.id === a.last("seat").seat);
    assert.equal(home.score, total);
    // the standings are by score, live: A leads the NPCs still riding and B
    const live = a.last("race").race.racers;
    assert.equal(live[0].id, a.last("seat").seat);
    assert.equal(live[0].result.score, total);
    assert.ok(live[0].result.tricks >= 4 && live[0].result.best, JSON.stringify(live[0].result));
    // B never rides: the clock runs out after the first one home
    env.wait(SKIING.afterWinMs + 500);
    const over = a.last("over").last;
    assert.equal(over.event, "park");
    assert.equal(over.winner, a.last("seat").seat);
    const scores = over.rows.map((r) => r.result.score ?? -1);
    assert.deepEqual(scores, [...scores].sort((x, y) => y - x), `by score: ${JSON.stringify(scores)}`);
    assert.ok(over.rows.filter((r) => r.npc).every((r) => r.result.score > 500 && r.result.ms > K.minMs), "the NPCs rode it and scored");
    assert.equal(over.rows.at(-1).id, b.last("seat").seat);
    assert.equal(over.rows.at(-1).result.dnf, "time");
    assert.equal(over.rows[0].xp, 25);
    assert.deepEqual(xp, [[1, "skiingRun"]]);
    // the event's board is its best scores; a race's board is untouched
    const boards = env.sk.boards(1);
    const sb = boards.courses.find((c) => c.id === "slopestyle");
    assert.deepEqual(sb.board.map((r) => [r.account, r.score]), [[1, total]]);
    assert.equal(sb.mineScore, total);
    assert.equal(sb.event, "park");
    assert.equal(boards.courses.find((c) => c.id === "bunny").board.length, 0);
    assert.equal(env.st.db.prepare("SELECT COUNT(*) AS n FROM skiing_runs").get().n, 0, "a park run is no race time");
  } finally {
    env.st?.close();
  }
});

test("moguls: the server counts the turns from the moves it kept, and the clock's points come at the line", async () => {
  const env = setup();
  try {
    const a = await env.page(1), K = courseOf("moguls"), M = MOGUL_RULES;
    a.op({ op: "new", course: "moguls", npcs: 1, level: "easy" });
    a.op({ op: "ready", ready: true });
    go(env);
    const A = ridePark(env, a, K, { level: "normal", seed: 4 });
    const seat = a.last("seat").seat, me = a.last("race").race.racers.find((r) => r.id === seat);
    assert.ok(me.result, "home");
    // the turns: what a normal rider makes of three bump fields (a move every tenth of a second sees them all, or all but a few)
    assert.ok(me.result.turns >= 18 && me.result.turns <= M.turnMax + 4, `turns ${me.result.turns}`);
    const airs = parkScore(K, A.said.filter((w) => w.ok).map((w) => ({ f: w.f, pts: w.pts, label: w.label }))).counted.reduce((n, t) => n + t.pts, 0);
    const speed = Math.min(M.speedMax, Math.max(0, Math.round(((K.par - me.result.ms) / 1000) * M.speedPts)));
    assert.equal(me.result.score, airs + Math.min(M.turnMax, me.result.turns) * M.turnPts + speed, "the airs, the turns and the clock");
    assert.ok(speed > 0 && me.result.score > 1000, `a normal rider's run: ${me.result.score} (${speed} for the clock)`);
    // a page that wags its skis in the air, or lying down, turns nothing
    const b = await env.page(2);
    b.op({ op: "new", course: "moguls", npcs: 0 });
    b.op({ op: "ready", ready: true });
    go(env);
    const slot = K.slots[b.last("race").race.racers[0].slot];
    for (let i = 0; i < 40; i++) {
      env.clock.advance(100);
      const z = Math.min(60, slot.z + 34 + i * 0.5);
      b.op({ op: "mv", p: [slot.x, K.heightAt(slot.x, z) + 2, z], ry: i % 2 ? 0.5 : -0.5, v: [0, 5], f: i < 20 ? 1 : 2 });
      env.sk.tick();
    }
    assert.equal(b.last("race").race.racers[0].score, 0, "no turns in the air or on your back");
  } finally {
    env.st?.close();
  }
});

test("dual slalom: a racer in the blue course has every gate made, and wins or loses on the clock", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("dual");
    a.op({ op: "new", course: "dual", npcs: 0 });
    const code = a.last("room").room.code;
    b.op({ op: "join", code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    // both ski the line of the course asked for (not the one their place is nearest): a in the blue, b in the red, b slower
    const run = (p, lane, level, seed) => {
      let sd = seed;
      const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const seat = p.last("seat").seat, slot = K.slots[p.last("race").race.racers.find((r) => r.id === seat).slot];
      const d = createSkier(level, rnd), ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt });
      d.lane = lane;
      ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
      return { p, d, ride, inp: {}, seat };
    };
    const R = [run(a, 1, "hard", 3), run(b, 0, "easy", 8)];
    for (let t = 0; t < 120 && R.some((r) => r.ride.s.z < K.L + 4); t += 0.1) {
      env.clock.advance(100);
      for (const r of R) {
        if (r.ride.s.z >= K.L + 4) continue;
        for (let k = 0; k < 3; k++) r.ride.step(1 / 30, skierInput(r.d, r.ride.s, K, 1 / 30, r.inp));
        const s = r.ride.s;
        r.p.op({ op: "mv", p: [s.x, s.y, s.z], ry: r.ride.yaw, v: [s.vx, s.vz], f: 0 });
      }
      env.sk.tick();
    }
    const racers = a.last("race").race.racers, A = racers.find((r) => r.id === R[0].seat), B = racers.find((r) => r.id === R[1].seat);
    assert.ok(A.result && B.result, "both home");
    assert.deepEqual([A.result.missed, B.result.missed], [0, 0], "every gate made, in either course");
    assert.ok(A.result.ms < B.result.ms && racers[0].id === A.id, `the hard skier wins: ${A.result.ms} to ${B.result.ms}`);
    assert.equal(a.all("gate").filter((g) => g.ok).length, K.gates.length);
  } finally {
    env.st?.close();
  }
});

/** One jump on hill K from place `slot`: `press(s, J, left)` gives { fwd, jump } each step (left: s to the snow, in the flight). */
function fly(K, press, slot = 0) {
  const ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt }), g = K.slots[slot], J = createJump(), H = K.hill;
  ride.place(g.x, g.y, g.z, g.heading, 0);
  const r = { J, out: null, crashes: 0, lipV: 0, high: 0, flips: 0, t: 0, home: -1 };
  for (let k = 0; k < 60 * 45 && r.home < 0; k++) {
    const s = ride.s;
    let left = 0;
    if (J.phase === "flight") {
      let y = s.y, z = s.z, vy = s.vy;
      while (left < 5 && y > K.heightAt(s.x, z)) (left += 0.02), (vy -= SKI.g * 0.02), (y += vy * 0.02), (z += s.vz * 0.02);
      r.high = Math.max(r.high, s.y - K.heightAt(s.x, s.z));
      r.flips = Math.max(r.flips, Math.abs(s.flip ?? 0), Math.abs(s.spin ?? 0));
    } else if (J.phase === "inrun" && s.z < H.lip) r.lipV = Math.hypot(s.vx, s.vy, s.vz);
    for (const e of jumpStep(ride, J, K, 1 / 60, press(s, J, left))) {
      if (e.type === "crash") r.crashes++;
      if (e.type === "jumped") r.out = e;
    }
    r.t += 1 / 60;
    if (s.z >= K.L) r.home = r.t;
  }
  return r;
}
/** One run of track K by an NPC of a level (or by nobody: `hands` false), at `hz` steps a second. */
function slide(K, level, seed, { hz = 30, hands = true } = {}) {
  let a = seed >>> 0;
  const rnd = () => ((a = (a + 0x6d2b79f5) | 0), ((Math.imul(a ^ (a >>> 15), 1 | a) ^ (a >>> 7)) >>> 0) / 4294967296);
  const d = createSkier(level, rnd), sled = createSled({ K, kind: K.sled }), g = K.slots[0], inp = {};
  sled.place(g.x, g.y, g.z, 0, 0);
  const r = { home: -1, top: 0, bumps: 0, crashes: 0, wall: 0, gs: 0, aboardAt: -1, t: 0, sled };
  for (let k = 0; k < hz * 150 && r.home < 0; k++) {
    const s = sled.s;
    if (hands) sledInput(d, s, K, 1 / hz, inp);
    else (inp.steer = 0), (inp.fwd = s.on ? 0 : 1);
    for (const e of sled.step(1 / hz, inp)) {
      if (e.type === "bump") r.bumps++;
      if (e.type === "crash") r.crashes++;
      if (e.type === "aboard") r.aboardAt = s.z;
    }
    r.t += 1 / hz;
    r.top = Math.max(r.top, Math.hypot(s.vx, s.vy, s.vz));
    r.wall = Math.max(r.wall, s.wall);
    r.gs = Math.max(r.gs, s.gs);
    if (s.z >= K.L) r.home = r.t;
  }
  return r;
}
test("sliding: three ice tracks, a sled each: a trough cut into the hill that winds, one start block, no gates", () => {
  assert.deepEqual(SLIDES.map((c) => [c.id, c.sled, c.group, c.event]), [["bobsled", "bob", "sliding", "race"], ["skeleton", "skeleton", "sliding", "race"], ["luge", "luge", "sliding", "race"]]);
  assert.equal(GROUPS.at(-3).id, "sliding");
  assert.deepEqual(SLED_KINDS.sort(), ["bob", "luge", "skeleton"]);
  for (const c of SLIDES) {
    const K = courseOf(c.id), C = K.chute;
    assert.ok(K.L > 1000 && K.L < 1400 && K.drop > 95 && K.drop < 135 && K.gates.length === 0 && K.gapMs === 4000 && K.sled === c.sled, `${c.id}: ${K.L} m, ${K.drop.toFixed(0)} m down`);
    // the trough: its floor `wall` under the hill beside it, walls that steepen to the top, all the way down
    for (const z of [-1.4, 60, 400, K.L - 5, K.L + 60]) {
      const x = K.cx(z), y = K.heightAt(x, z);
      assert.ok(Math.abs(K.heightAt(x + C.w + 0.3, z) - y - C.wall) < 0.12 && Math.abs(K.heightAt(x - C.w - 0.3, z) - y - C.wall) < 0.12, `${c.id}: the walls at ${z}`);
      const low = K.heightAt(x + C.w * 0.3, z) - K.heightAt(x + C.w * 0.2, z), high = K.heightAt(x + C.w * 0.95, z) - K.heightAt(x + C.w * 0.85, z);
      assert.ok(low > 0 && high > low * 3, `${c.id}: steeper the higher at ${z}`);
    }
    // it winds: bends both ways, the tightest no tighter than a sled can ride
    let left = 0, right = 0;
    for (let z = 0; z < K.L; z += 1) (left = Math.max(left, K.bend(z))), (right = Math.max(right, -K.bend(z)));
    assert.ok(left > 1 / 120 && right > 1 / 120 && left < 1 / 40 && right < 1 / 40, `${c.id}: bends of ${(1 / left).toFixed(0)} and ${(1 / right).toFixed(0)} m`);
    // one block: every place the same, in the trough, on the flat
    for (const g of K.slots) assert.deepEqual([g.x, g.z], [0, RULES.slotZ]);
    // nothing grows in the track
    for (let z = -10; z < K.L + 40; z += 3) for (const u of [-C.w, 0, C.w]) assert.equal(K.treeAt(K.cx(z) + u, z), false, `${c.id}: a tree in the track at ${z}`);
  }
});

test("sliding: the ice carries a sled: energy kept but for friction and the air, the wall holds it at the height its speed asks, the same at 30 and 60 steps a second", () => {
  const K = courseOf("bobsled"), C = K.chute;
  // no friction, no air, no hands: what it loses in height it has in speed (the exact motion of a point on the ice)
  {
    const sled = createSled({ K, kind: "bob" }), P = sled.P, keep = { mu: P.mu, drag: P.drag };
    (P.mu = 0), (P.drag = 0);
    try {
      sled.place(K.cx(60), 0, 60, Math.atan2(K.cx(61) - K.cx(60), 1), 12);
      const e0 = 0.5 * 12 * 12 + SLED.g * sled.s.y;
      let worst = 0;
      for (let k = 0; k < 60 * 14; k++) {
        sled.step(1 / 60, { steer: 0, fwd: 0 });
        const s = sled.s, e = 0.5 * (s.vx * s.vx + s.vy * s.vy + s.vz * s.vz) + SLED.g * s.y;
        if (!s.high && s.crash <= 0) worst = Math.max(worst, Math.abs(e - e0) / e0);
      }
      assert.ok(sled.s.z > 300 && worst < 0.03, `energy drifts ${(worst * 100).toFixed(1)}% in 14 s`);
    } finally {
      Object.assign(P, keep);
    }
  }
  // steering turns the sled and gives it nothing: sawing at the walls wins no speed (the runners' bite is square to the way it goes)
  {
    const sled = createSled({ K, kind: "bob" }), P = sled.P, keep = { mu: P.mu, drag: P.drag, scrub: P.scrub };
    (P.mu = 0), (P.drag = 0), (P.scrub = 0);
    try {
      sled.place(K.cx(60), 0, 60, Math.atan2(K.cx(61) - K.cx(60), 1), 12);
      const e0 = 0.5 * 12 * 12 + SLED.g * sled.s.y;
      let worst = 0, climbed = 0;
      for (let k = 0; k < 60 * 12; k++) {
        const s = sled.s;
        // (up a wall while it climbs, and let go as it comes down: the way to pump it, if steering did work)
        sled.step(1 / 60, { steer: s.wall < 0.7 ? (Math.floor(k / 45) % 2 ? 1 : -1) : 0, fwd: 0 });
        const e = 0.5 * (s.vx * s.vx + s.vy * s.vy + s.vz * s.vz) + SLED.g * s.y;
        climbed = Math.max(climbed, s.wall);
        if (!s.high && s.crash <= 0) worst = Math.max(worst, (e - e0) / e0);
      }
      assert.ok(climbed > 0.4 && worst < 0.03, `sawing at the walls: up to ${climbed.toFixed(2)} of the wall, energy up ${(worst * 100).toFixed(1)}%`);
    } finally {
      Object.assign(P, keep);
    }
  }
  // in a bend the sled rides the outside wall, about as high as its speed and the bend ask (tan of the bank = v²/(g r))
  {
    const r = slide(K, "hard", 3), sled = createSled({ K, kind: "bob" });
    assert.ok(r.home > 0 && r.crashes === 0);
    let seen = 0, off = 0;
    sled.place(0, 0, RULES.slotZ, 0, 0);
    const d = createSkier("hard", () => 0.5), inp = {};
    for (let k = 0; k < 30 * 60 && sled.s.z < K.L; k++) {
      sledInput(d, sled.s, K, 1 / 30, inp);
      sled.step(1 / 30, inp);
      const s = sled.s, b = K.bend(s.z), v = Math.hypot(s.vx, s.vz);
      if (Math.abs(b) < 1 / 110 || v < 22) continue;
      const want = (-v * v * b * C.w * C.w) / (2 * SLED.g * C.wall);
      seen++;
      if (Math.sign(s.u) === Math.sign(want) && Math.abs(s.u - want) < 0.45) off++;
    }
    assert.ok(seen > 60 && off / seen > 0.8, `on the outside wall at the height the bend asks ${off} of ${seen} steps`);
  }
  for (const c of SLIDES) {
    const T = courseOf(c.id), a = slide(T, "hard", 7, { hz: 30 }), b = slide(T, "hard", 7, { hz: 60 });
    assert.ok(Math.abs(a.home - b.home) < 0.35 && a.crashes + b.crashes === 0, `${c.id}: ${a.home.toFixed(2)} s at 30 a second, ${b.home.toFixed(2)} at 60`);
  }
});

test("sliding: you run it off the block, steer it or pay: no hands hits a wall; a hard NPC is clean and quick, an easy one brakes; the luge is the fastest", () => {
  const best = {};
  for (const c of SLIDES) {
    const K = courseOf(c.id), P = SLEDS[c.sled], mean = {};
    for (const level of SKIER_LEVEL_IDS) {
      let sum = 0;
      for (let n = 0; n < 4; n++) {
        const r = slide(K, level, 11 + n * 131);
        assert.ok(r.home > 0 && r.crashes === 0 && r.bumps === 0, `${c.id} ${level} ${n}: ${JSON.stringify({ home: r.home, bumps: r.bumps, crashes: r.crashes })}`);
        assert.ok(r.home * 1000 > K.minMs * 1.02 && r.home < 62, `${c.id} ${level}: ${r.home.toFixed(1)} s (the floor is ${K.minMs})`);
        assert.ok(r.top < SLED.vmax && r.top < SKIING.vmax && r.wall < 0.86 && r.gs < 6, `${c.id} ${level}: ${(r.top * 3.6).toFixed(0)} km/h, ${r.wall.toFixed(2)} up the wall, ${r.gs.toFixed(1)} g`);
        // aboard once the run-up is done
        assert.ok(Math.abs(r.aboardAt - (RULES.slotZ + P.pushTo)) < 1.5, `${c.id}: aboard at ${r.aboardAt.toFixed(1)}`);
        sum += r.home;
      }
      mean[level] = sum / 4;
    }
    assert.ok(mean.easy > mean.normal + 1.5 && mean.normal > mean.hard + 0.5, `${c.id}: ${JSON.stringify(mean)}`);
    // the floor is near what the best can do, so a made-up time has little room
    assert.ok(mean.hard * 1000 < K.minMs * 1.07, `${c.id}: hard ${mean.hard.toFixed(1)} s, floor ${K.minMs}`);
    best[c.sled] = { top: slide(K, "hard", 5).top, home: mean.hard };
    // nobody steering: the ice throws it at a wall
    const none = slide(K, "hard", 1, { hands: false });
    assert.ok(none.bumps + none.crashes >= 1 && none.home > mean.hard + 0.5, `${c.id}, no hands: ${JSON.stringify({ home: none.home, bumps: none.bumps, crashes: none.crashes })}`);
  }
  assert.ok(best.luge.top > best.bob.top && best.bob.top > best.skeleton.top && best.luge.top * 3.6 > 112, JSON.stringify(best));
  // a lip takes speed and throws the sled back; over the top is a crash that sets it back in the middle, slower
  const K = courseOf("luge"), sled = createSled({ K, kind: "luge" });
  sled.place(K.cx(300), 0, 300, 0, 26);
  let bump = null, crash = null, up = false, v0 = 0;
  for (let k = 0; k < 60 * 6 && !up; k++) {
    const s = sled.s;
    v0 = s.crash > 0 ? v0 : Math.hypot(s.vx, s.vz);
    for (const e of sled.step(1 / 60, { steer: crash ? 0 : -1, fwd: 0 })) {
      if (e.type === "bump") bump ??= { v: Math.hypot(s.vx, s.vz), was: v0 };
      if (e.type === "crash") crash = { was: v0 };
      if (e.type === "up") up = true;
    }
  }
  assert.ok(bump && bump.v < bump.was * 0.97, `a lip: ${JSON.stringify(bump)}`);
  if (crash) assert.ok(up && Math.abs(sled.s.u) < 0.05 && Math.hypot(sled.s.vx, sled.s.vz) < crash.was * 0.45, "a crash: back in the middle, a third of the speed");
  // the brake slows it; a touch of the runners costs next to nothing, a full lock a lot
  const coast = (inp, kind = "bob") => {
    const T = courseOf("bobsled"), sl = createSled({ K: T, kind });
    sl.place(T.cx(500), 0, 500, 0, 24);
    for (let k = 0; k < 60; k++) sl.step(1 / 60, { steer: (k < 30 ? 1 : -1) * inp.steer, fwd: inp.fwd }); // (half a second each way)
    return Math.hypot(sl.s.vx, sl.s.vz);
  };
  const free = coast({ steer: 0, fwd: 0 }), touch = coast({ steer: 0.2, fwd: 0 }), lock = coast({ steer: 1, fwd: 0 }), braked = coast({ steer: 0, fwd: -1 });
  assert.ok(free - touch < 0.1 && free - lock > 0.3 && free - braked > 5, JSON.stringify({ free, touch, lock, braked }));
});

/** An NPC of a level skates course K's oval from start place `slot`: its time, and what happened on the way. */
function skate(K, level, seed = 5, { hz = 30, slot = 0, input = skateInput } = {}) {
  let a = seed >>> 0;
  const random = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  const rink = K.rink, sk = createSkate({ K }), s = sk.s, d = createSkier(level, random), g = K.slots[slot], laps = createLaps(rink, g.x, g.z), inp = {};
  sk.place(g.x, g.y, g.z, 0, 0);
  // (the server's own bound on its speed, a move every 100 ms: skiing.mjs moved)
  const kept = { legs: { e: 1, blown: false }, pace: SKI.pushMax + PACE.room, lead: 0, worst: 0, x: s.x, z: s.z, acc: 0, sprint: false };
  let t = 0, bumps = 0, crashes = 0, top = 0, done = -1, sprintS = 0, lapsSeen = [1];
  for (let k = 0; k < hz * 400 && done < 0; k++) {
    d.left = laps.need - laps.run;
    input(d, s, K, 1 / hz, inp);
    for (const e of sk.step(1 / hz, inp, d.legs, inp.sprint)) (bumps += e.type === "bump"), (crashes += e.type === "crash");
    if (d.legs.sprint) (sprintS += 1 / hz), (kept.sprint = true);
    (t += 1 / hz), (top = Math.max(top, s.v));
    if ((kept.acc += 1 / hz) >= 0.1 - 1e-9) {
      const moved = Math.hypot(s.x - kept.x, s.z - kept.z);
      kept.pace = skateBound(kept.pace, kept.acc, legsKept(kept.legs, kept.acc, kept.sprint));
      kept.lead = Math.max(-PACE.lead, kept.lead + moved - (kept.pace + PACE.tol) * kept.acc);
      (kept.worst = Math.max(kept.worst, kept.lead)), (kept.x = s.x), (kept.z = s.z), (kept.acc = 0), (kept.sprint = false);
    }
    const f = lapStep(laps, rink, s.x, s.z), n = lapOf(laps, rink);
    if (n !== lapsSeen.at(-1)) lapsSeen.push(n);
    if (f >= 0) done = t - (1 - f) / hz;
  }
  return { done, top, bumps, crashes, sprintS, lapsSeen, lead: kept.worst, legs: d.legs.e };
}

test("skating: two ice ovals: flat ice in the snow, laps the left-hand way round, a start in two rows behind the line", () => {
  assert.deepEqual(RINKS.map((c) => c.id), ["speedskate", "shorttrack"]);
  assert.equal(GROUPS.at(-2).id, "ice");
  assert.deepEqual(GROUPS.find((g) => g.id === "ice").list, [...RINKS, ...CURLS]);
  for (const c of RINKS) {
    const K = courseOf(c.id), rink = K.rink, P = {}, Q = {};
    assert.ok(rink && K.gates.length === 0 && !K.chute && !K.hill && K.event === "race");
    assert.ok(Math.abs(rink.len - (2 * rink.S + 2 * Math.PI * rink.R)) < 1e-9);
    assert.equal(K.minMs, Math.round(((rink.laps * rink.len) / c.floorV) * 1000));
    // round it: every point is where `locate` says, the heading is the way the next point lies, and the turns are to the left
    for (let d = 0; d < rink.len; d += 1.7) for (const off of [-rink.w, -1, 0, 2, rink.w]) {
      rink.at(d, off, P);
      rink.locate(P.x, P.z, Q);
      assert.ok(Math.abs(Q.off - off) < 1e-6 && Math.abs(((Q.d - d + rink.len / 2) % rink.len) - rink.len / 2) < 1e-6, `${c.id} ${d} ${off}: ${Q.d} ${Q.off}`);
      const n = rink.at(d + 0.01, off, {});
      const dir = Math.atan2(n.x - P.x, n.z - P.z);
      assert.ok(Math.abs(Math.atan2(Math.sin(dir - P.h), Math.cos(dir - P.h))) < 0.02, `${c.id} heading at ${d}`);
      // (flat ice, inside the ground the course is made for, and no tree on it)
      assert.ok(Math.abs(K.heightAt(P.x, P.z)) < 1e-9 && P.z > K.z0 + 10 && P.z < K.L - 6 && Math.abs(P.x) < c.half - 3);
      assert.equal(K.treeAt(P.x, P.z), false);
    }
    assert.ok(rink.at(rink.S + 1, 0).h > 0 && rink.at(rink.S + 1, 0).k > 0, "a left turn");
    // the start: eight places apart, on the ice, behind the line, facing down the home straight
    assert.equal(K.slots.length, RULES.slots);
    for (const g of K.slots) {
      rink.locate(g.x, g.z, Q);
      assert.ok(Math.abs(Q.off) <= rink.w - 0.8 && Q.d < rink.line - 1 && Q.d > rink.line - 5 && g.heading === 0 && g.y === 0, JSON.stringify([g, Q]));
      for (const o of K.slots) assert.ok(o === g || Math.hypot(o.x - g.x, o.z - g.z) > 1.1);
    }
  }
});

test("skating: the laps are the metres skated on the ice of the track: round it is a lap, across the middle is nothing", () => {
  const K = courseOf("shorttrack"), rink = K.rink, g = K.slots[0], P = {};
  // round the middle of the track, 1.1 m a move: home after the laps and the way to the line, on the move that crosses it
  const laps = createLaps(rink, g.x, g.z), d0 = rink.locate(g.x, g.z).d;
  assert.ok(Math.abs(laps.need - (rink.laps * rink.len + rink.line - d0)) < 1e-9);
  let moved = 0, f = -1, seen = new Set();
  while (f < 0 && moved < laps.need + 50) {
    moved += 1.1;
    rink.at(d0 + moved, 0.4, P);
    seen.add(lapOf(laps, rink));
    f = lapStep(laps, rink, P.x, P.z);
  }
  assert.ok(f >= 0 && f <= 1 && Math.abs(moved - 1.1 * (1 - f) - laps.need) < 0.05, `${moved} ${f} ${laps.need}`);
  assert.deepEqual([...seen], [1, 2, 3, 4, 5]);
  // back and forth over the line across the middle of the oval, as far as a move may go: never a lap
  const cut = createLaps(rink, g.x, g.z);
  for (let k = 0; k < 400; k++) {
    rink.at(k % 2 ? rink.line + 2 : rink.len / 2 + rink.line + 2, 0, P);
    assert.equal(lapStep(cut, rink, P.x, P.z, 60), -1);
  }
  assert.ok(cut.run < 5 && lapOf(cut, rink) === 1);
  // the same on the inside of the blocks (the infield): nothing counts there
  const inside = createLaps(rink, g.x, g.z);
  for (let d = d0; d < d0 + 3 * rink.len; d += 1) rink.at(d, -rink.w - 2, P), lapStep(inside, rink, P.x, P.z);
  assert.ok(inside.run < 2);
  // a page that comes back mid-race on lap 3, a quarter of the way round: that lap, and home after the rest
  const q = rink.at(rink.line + rink.len / 4, 0), re = resumeLaps(rink, q.x, q.z, 3);
  assert.equal(lapOf(re, rink), 3);
  assert.ok(Math.abs(re.need - (2 * rink.len + (3 * rink.len) / 4)) < 1e-6);
  for (let d = rink.line + rink.len / 4; d < rink.line + rink.len + 2; d += 1) rink.at(d, 0, P), lapStep(re, rink, P.x, P.z);
  assert.equal(lapOf(re, rink), 4);
  // skating it the wrong way takes the metres back off
  const back = createLaps(rink, g.x, g.z);
  for (let d = d0; d > d0 - 30; d -= 1) rink.at(d, 0, P), lapStep(back, rink, P.x, P.z);
  assert.ok(back.run < -25);
});

test("skating: a skater strides to a top speed and a sprint is faster while the legs last; the blades hold only so tight a turn; the pads cost speed or put you down; the infield is slow", () => {
  const long = rinkOf({ S: 4000, R: 40, w: 6, line: 10, laps: 1 }), K = { rink: long, heightAt: () => 0 };
  const run = (secs, inp, { v = 0, sprint = false, hz = 60, off = 0, heading = 0 } = {}) => {
    const sk = createSkate({ K }), L = createLegs(), p = long.at(20, off), evs = [];
    sk.place(p.x, 0, p.z, heading, v);
    for (let k = 0; k < secs * hz; k++) evs.push(...sk.step(1 / hz, typeof inp === "function" ? inp(sk.s, k / hz) : inp, L, sprint));
    return { s: sk.s, L, evs };
  };
  // strides: up to where a stride's push is all eaten by the ice and the air; a glide slows; a brake stops
  const top = strideTop(false), a = run(60, { steer: 0, fwd: 1 });
  assert.ok(Math.abs(a.s.v - top) < 0.05 && top * 3.6 > 52 && top * 3.6 < 56 && strideTop(true) * 3.6 > 57 && strideTop(true) * 3.6 < 61 && strideTop(true) < SKATE.vmax, `${a.s.v} ${top} ${strideTop(true)}`);
  assert.ok(run(1, { steer: 0, fwd: 1 }).s.v > 3.2 && run(4, { steer: 0, fwd: 1 }).s.v > 9.5, "a sprinter's start");
  const glide = run(5, { steer: 0, fwd: 0 }, { v: 12 }), brake = run(3, { steer: 0, fwd: -1 }, { v: 12 });
  assert.ok(glide.s.v < 12 && glide.s.v > 9.5 && glide.s.tuck === 1 && brake.s.v === 0);
  // a sprint: faster, and it empties the legs (LEGS.burn); blown legs miss strides
  const sp = run(6, { steer: 0, fwd: 1 }, { v: top * 0.95, sprint: true }), no = run(6, { steer: 0, fwd: 1 }, { v: top * 0.95 });
  assert.ok(sp.s.v > no.s.v + 0.4 && sp.L.e < 0.4 && no.L.e === 1, `${sp.s.v} ${no.s.v} ${sp.L.e}`);
  const blown = run(13, { steer: 0, fwd: 1 }, { v: top * 0.95, sprint: true });
  assert.ok(blown.L.blown && blown.s.v < no.s.v);
  // a turn: as tight as the blades hold at that speed, no tighter (v² / grip), and a slow skater turns on the spot
  const wide = rinkOf({ S: 4000, R: 200, w: 80, line: 10, laps: 1 });
  for (const v of [8, 12, 15]) {
    const sk = createSkate({ K: { rink: wide, heightAt: () => 0 } }), p = wide.at(2000, 0);
    sk.place(p.x, 0, p.z, 0, v);
    let turned = 0, dist = 0;
    for (let k = 0; k < 90; k++) {
      const h0 = sk.s.heading, v0 = sk.s.v;
      sk.step(1 / 60, { steer: -1, fwd: 0 });
      if (k >= 30) (turned += sk.s.heading - h0), (dist += v0 / 60);
    }
    const r = dist / turned;
    assert.ok(r > (v * v) / SKATE.grip * 0.9 && r < (v * v) / SKATE.grip * 1.12 && sk.s.edge > 0.9, `${v}: ${r}`);
  }
  assert.ok(Math.abs(run(1, { steer: 1, fwd: 0 }, { v: 1 }).s.heading) > 1.5, "at a walk it turns quickly");
  // the pads: a glance costs speed and turns you along them; straight in puts you down, and you get up
  const glance = run(1.2, { steer: 0, fwd: 0 }, { v: 9, off: 4.5, heading: -0.25 });
  assert.ok(glance.evs.some((e) => e.type === "bump") && !glance.evs.some((e) => e.type === "crash") && glance.s.v < 9 * SKATE.pad + 0.2 && glance.s.off <= long.w);
  const hit = run(0.8, { steer: 0, fwd: 0 }, { v: 11, off: 3, heading: -1.2 });
  assert.ok(hit.evs.some((e) => e.type === "crash" && e.why === "pads") && hit.s.crash > 0 && hit.s.off <= long.w);
  const up = run(4, { steer: 0, fwd: 0 }, { v: 11, off: 3, heading: -1.2 });
  assert.ok(up.evs.some((e) => e.type === "up") && up.s.crash === 0);
  // the infield's snow: you can cross it, slowly
  const snow = run(2, { steer: 0, fwd: 1 }, { v: 10, off: -long.w - 3 });
  assert.ok(snow.s.v < 3 && snow.s.off < -long.w);
  // the server's bound is never under what a skater does
  for (const sprint of [false, true]) {
    let v = 0, bound = 0;
    const sk = createSkate({ K }), L = createLegs(), p = long.at(20, 0);
    sk.place(p.x, 0, p.z, 0, 0);
    for (let k = 0; k < 600; k++) {
      sk.step(1 / 30, { steer: 0, fwd: 1 }, L, sprint);
      bound = skateBound(bound, 1 / 30, L.sprint);
      assert.ok(sk.s.v <= bound + 1e-6, `${k}: ${sk.s.v} over ${bound}`);
      v = sk.s.v;
    }
    assert.ok(bound <= SKATE.vmax && v > 13, `${bound} ${v}`); // (and never over the fastest anyone skates)
  }
});

test("skating: an NPC of every level skates both ovals clean, the harder the faster, inside what the server allows; the same at 30 and 60 steps a second", () => {
  for (const c of RINKS) {
    const K = courseOf(c.id), times = {};
    for (const level of SKIER_LEVEL_IDS) {
      const runs = [3, 8].flatMap((seed) => [0, 7].map((slot) => skate(K, level, seed, { slot })));
      for (const r of runs) {
        assert.ok(r.done > K.minMs / 1000 * 1.04, `${c.id} ${level}: ${r.done} s against a floor of ${K.minMs} ms`);
        assert.ok(r.bumps === 0 && r.crashes === 0 && r.lead < PACE.lead * 0.5, `${c.id} ${level}: ${JSON.stringify(r)}`);
        assert.deepEqual(r.lapsSeen, Array.from({ length: K.rink.laps }, (_, k) => k + 1));
        assert.ok(r.top <= SKATE.vmax && r.sprintS > 5);
      }
      times[level] = Math.max(...runs.map((r) => r.done));
      times[`${level}Min`] = Math.min(...runs.map((r) => r.done));
    }
    assert.ok(times.hard < times.normalMin - 1 && times.normal < times.easyMin - 1, `${c.id}: ${JSON.stringify(times)}`);
    assert.ok(times.hardMin > (c.id === "shorttrack" ? 43 : 50) && times.easy < (c.id === "shorttrack" ? 57 : 60), `${c.id}: ${JSON.stringify(times)}`);
    const a = skate(K, "hard", 4, { hz: 30 }), b = skate(K, "hard", 4, { hz: 60 });
    assert.ok(Math.abs(a.done - b.done) < 0.5, `${a.done} ${b.done}`);
  }
  // nobody's hands on it: the first turn puts you in the pads
  const none = skate(courseOf("shorttrack"), "hard", 2, { input: (d, s, K, dt, out) => Object.assign(out, { steer: 0, fwd: 1, sprint: false }) });
  assert.ok(none.done < 0 || none.bumps + none.crashes > 0);
});

test("curling: a stone's slide: the weight is the distance, the turn is the curl, sweeping carries it further and straighter; lines and the hog rule put stones out", () => {
  const lie = (params, sweep = null) => {
    const s = throwStone(1, params, 1);
    runStones([s], sweep);
    return s;
  };
  // tee weight stops on the tee line; lighter is short, heavier is through the house and out the back
  const tee = lie({ aim: 0, v: TEE_WEIGHT, turn: 1 });
  assert.ok(Math.abs(tee.z - SHEET.tee) < 0.15 && !tee.out, JSON.stringify(tee));
  assert.ok(Math.abs(runOut(TEE_WEIGHT) - (SHEET.tee - SHEET.hog)) < 0.4, "runOut is the ice's own sum");
  const light = lie({ aim: 1, v: TEE_WEIGHT * 0.97, turn: 1 }), heavy = lie({ aim: 1, v: TEE_WEIGHT * 1.02, turn: 1 });
  assert.ok(light.z < tee.z - 1 && heavy.z > tee.z + 0.7 && inHouse(light) && inHouse(heavy));
  assert.ok(lie({ aim: 0, v: TEE_WEIGHT * 1.2 }).out && lie({ aim: 0, v: SHEET.v[1] }).out, "through the back line");
  assert.ok(lie({ aim: 0, v: SHEET.v[0] }).out, "short of the far hog line, touching nothing: out");
  // the turn: it curls about a metre, to the right (−x going down the sheet) or the left, the same each way
  const left = lie({ aim: 0, v: TEE_WEIGHT, turn: -1 });
  assert.ok(tee.x < -0.7 && tee.x > -1.5 && Math.abs(left.x + tee.x) < 1e-9, `${tee.x} ${left.x}`);
  // so the broom goes out by that much: a stone on the button scores the most
  const but = lie({ aim: -tee.x, v: TEE_WEIGHT, turn: 1 });
  assert.ok(fromButton(but) < 0.2 && stoneScore(but) > 175 && stoneScore(but) <= Math.round((SHEET.house + SHEET.r) * 100), `${fromButton(but)} ${stoneScore(but)}`);
  // sweeping all the way: further, and straighter
  const swept = lie({ aim: 1, v: TEE_WEIGHT * 0.97, turn: 1 }, () => true);
  assert.ok(swept.z > light.z + 1.5 && swept.x > light.x + 0.3, JSON.stringify([light, swept]));
  // the broom is the line: the side lines put a wide stone out; what a page sends is clamped
  assert.ok(lie({ aim: -SHEET.aim, v: TEE_WEIGHT, turn: 1 }).out, "curled over the side line");
  const wild = throwStone(1, { aim: 99, v: 99, turn: -7 });
  assert.ok(Math.abs(Math.hypot(wild.vx, wild.vz) - SHEET.v[1]) < 1e-9 && wild.turn === -1 && wild.vx / wild.vz < SHEET.aim / (SHEET.tee - SHEET.hog) + 1e-9);
  // the same wherever the steps fall
  const a = throwStone(1, { aim: 0.6, v: TEE_WEIGHT, turn: -1 }), b = { ...a };
  runStones([a], null, 1 / 60), runStones([b], null, 1 / 30);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.12);
});

test("curling: stones knock each other on: a hit takes the lying stone out and leaves the shooter; the count is each racer's best stone", () => {
  // a stone lying on the button, and a heavy one straight at it with no turn to speak of
  const lying = { k: 1, owner: 1, x: 0, z: SHEET.tee, vx: 0, vz: 0, turn: 0, moving: false, out: false, hit: true };
  const shot = { ...throwStone(2, { aim: 0, v: TEE_WEIGHT * 1.35, turn: 1 }, 2), turn: 0 };
  const evs = runStones([lying, shot]);
  assert.ok(evs.some((e) => e.type === "knock" && e.v > 1) && evs.at(-1).type === "rest");
  assert.ok(lying.out && !shot.out && inHouse(shot) && fromButton(shot) < 1.2, JSON.stringify([lying, shot]));
  assert.deepEqual([scoreOf([lying, shot], 1).score, scoreOf([lying, shot], 2).n], [0, 1]);
  assert.ok(scoreOf([lying, shot], 2).score === stoneScore(shot) && scoreOf([lying, shot], 2).d === Math.round(fromButton(shot) * 100) / 100);
  // a guard short of the hog line that was hit stays in play (it touched something), one that wasn't is out
  const guard = { k: 3, owner: 1, x: 0, z: SHEET.farHog - 2, vx: 0, vz: 0, turn: 0, moving: false, out: false, hit: true }, tap = { ...throwStone(2, { aim: 0, v: SHEET.v[0] }, 4), turn: 0 };
  runStones([guard, tap]);
  assert.ok(!guard.out, "a stone that was in play stays");
  // two stones each: the best one counts, and how many lie in the house
  const mine = [{ owner: 5, x: 0.5, z: SHEET.tee, out: false }, { owner: 5, x: 0, z: SHEET.tee + 1.5, out: false }, { owner: 5, x: 0, z: SHEET.tee, out: true }, { owner: 6, x: 0, z: SHEET.tee - 3, out: false }];
  assert.deepEqual(scoreOf(mine, 5), { score: Math.round((SHEET.house + SHEET.r - 0.5) * 100), d: 0.5, n: 2 });
  assert.deepEqual(scoreOf(mine, 6), { score: 0, d: null, n: 0 });
});

test("curling: an NPC's throw: a master lies by the button on an empty sheet and takes out a stone that beats it; a beginner is wide of it; sweeping brings a light stone on", () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const avg = (level, n = 30) => {
    let tot = 0, inn = 0;
    for (let g = 0; g < n; g++) {
      const p = bestThrow([], 0, CURL_LEVELS[level], rnd), s = throwStone(0, p, 1);
      runStones([s], (st) => wouldSweep(st, p));
      (tot += stoneScore(s)), (inn += inHouse(s) ? 1 : 0);
    }
    return [tot / n, inn / n];
  };
  const [easy, easyIn] = avg("easy"), [normal] = avg("normal"), [hard, hardIn] = avg("hard");
  assert.ok(hard > 165 && hardIn === 1 && normal > 120 && normal < hard + 5 && easy < normal - 40 && easyIn > 0.4 && easyIn < 0.95, JSON.stringify({ easy, easyIn, normal, hard }));
  // someone else's stone on the button: the best throw leaves the thrower ahead of it
  const lie = [{ k: 1, owner: 9, x: 0, z: SHEET.tee, vx: 0, vz: 0, turn: 0, moving: false, out: false, hit: true }];
  const p = bestThrow(lie, 0, CURL_LEVELS.hard, rnd), all = [{ ...lie[0] }, throwStone(0, p, 2)];
  runStones(all, (st) => wouldSweep(st, p));
  assert.ok(scoreOf(all, 0).score > scoreOf(all, 9).score, JSON.stringify(all.map((s) => [s.owner, s.x, s.z, s.out])));
  // (a beginner doesn't sweep; a careful hand sweeps a stone that looks short, and not one that is hit or home)
  assert.equal(bestThrow([], 0, CURL_LEVELS.easy, rnd).sweeps, false);
  const short = throwStone(0, { aim: 1, v: TEE_WEIGHT * 0.95 }, 1);
  assert.equal(wouldSweep(short, { sweeps: true, rest: { x: 0, z: SHEET.tee } }), true);
  assert.equal(wouldSweep({ ...short, hit: true }, { sweeps: true, rest: { x: 0, z: SHEET.tee } }), false);
  assert.equal(wouldSweep(throwStone(0, { aim: 1, v: TEE_WEIGHT * 1.02 }, 1), { sweeps: true, rest: { x: 0, z: SHEET.tee } }), false);
});

test("curling: a hand's throw is a little off what was meant, never by more than a hand is, and sweeping can bring the lightest home", () => {
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const meant = { aim: 1.06, v: TEE_WEIGHT, turn: -1 }, got = Array.from({ length: 400 }, () => handThrow(meant, rnd));
  assert.ok(got.every((p) => Math.abs(p.aim - meant.aim) <= SHEET.hand.aim + 1e-9 && Math.abs(p.v / meant.v - 1) <= SHEET.hand.v + 1e-9 && p.turn === -1));
  const sd = Math.sqrt(got.reduce((a, p) => a + (p.v / meant.v - 1) ** 2, 0) / got.length);
  assert.ok(sd > SHEET.hand.v * 0.3 && sd < SHEET.hand.v * 0.5 && got.some((p) => p.v > meant.v) && got.some((p) => p.v < meant.v), `${sd}`);
  // the lightest a hand can throw at the button's weight: short of the tee unswept, past it swept all the way
  const light = { aim: 1.06, v: TEE_WEIGHT * (1 - SHEET.hand.v), turn: 1 }, a = throwStone(1, light, 1), b = throwStone(1, light, 2);
  runStones([a]), runStones([b], () => true);
  assert.ok(a.z < SHEET.tee - 0.4 && b.z > SHEET.tee && inHouse(a), `${a.z} ${b.z}`);
});

// --- snow cross (motor.js): snowmobiles and snow bikes ----------------------------------------------------------------------
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** An NPC's race on course id from start place n: { ms, crashes, fence, over (moves past motorBound), flips, top, laps }. */
function motorRun(id, level, n = 3, hz = 30) {
  const K = courseOf(id), rink = K.rink, g = K.slots[n], ride = createMotor({ K }), s = ride.s, d = createSkier(level, () => 0.5), inp = {}, L = createLaps(rink, g.x, g.z), dt = 1 / hz;
  ride.place(g.x, g.y, g.z, g.heading);
  const out = { ms: -1, crashes: 0, fence: 0, over: 0, flips: 0, top: 0, airs: 0 };
  let pace = 0, lead = 0;
  for (let t = 0; t < 200 && out.ms < 0; t += dt) {
    const ax = s.x, az = s.z;
    for (const e of ride.step(dt, motorInput(d, s, K, dt, inp))) {
      if (e.type === "crash") out.crashes++;
      else if (e.type === "bump") out.fence++;
      else if (e.type === "air") out.airs++;
      else if (e.type === "land" && (e.flips || e.rolls)) out.flips++;
    }
    // (the server's own check of a person's moves: the engine's bound from a standing start, the metres over it kept count of)
    const v = Math.hypot(s.vx, s.vz);
    pace = motorBound(pace, dt, K.motor);
    lead = Math.max(-PACE.lead, lead + Math.hypot(s.x - ax, s.z - az) - (pace + PACE.tol) * dt);
    if (lead > PACE.lead) out.over++;
    out.top = Math.max(out.top, v);
    const f = lapStep(L, rink, s.x, s.z, 4);
    if (f >= 0) out.ms = Math.round((t + dt * f) * 1000);
  }
  return out;
}

test("snow cross: two fenced tracks of groomed snow on the flat: table-tops, rollers, banked turns; one line to start from and come back to", () => {
  assert.deepEqual(CROSSES.map((c) => [c.id, c.motor, c.event, c.format]), [["snowcross", "sled", "race", "motor"], ["snowbike", "bike", "race", "motor"]]);
  assert.deepEqual(GROUPS.at(-1).list, CROSSES);
  for (const c of CROSSES) {
    const K = courseOf(c.id), T = K.track, rink = K.rink, P = {};
    assert.ok(K.motor === c.motor && rink === T.rink && rink.laps === c.track.laps && Math.abs(rink.len - (2 * c.track.S + 2 * Math.PI * c.track.R)) < 1e-9);
    assert.ok(rink.len > 280 && rink.len < 420 && K.minMs === Math.round(((rink.laps * rink.len) / c.floorV) * 1000) && c.floorV >= MOTORS[c.motor].vMax - 1.5, "nobody is home faster than the machine goes");
    // flat on the straights between the lumps; a table is as high as it says along its top, across the whole track
    const flat = rink.at(rink.line - 6, 0, P);
    assert.equal(K.heightAt(flat.x, flat.z), 0);
    for (const J of T.lumps.filter((l) => l.kind === "table")) {
      for (const off of [-rink.w, 0, rink.w]) {
        const q = rink.at(J.d + J.up + J.top / 2, off, P);
        assert.ok(Math.abs(K.heightAt(q.x, q.z) - J.h) < 1e-9, `${c.id}: a table ${J.h} m high`);
      }
      assert.ok(J.v > 9 && J.v < 18 && T.prof(J.d + 0.01) < 0.01 && T.prof(J.end - 0.01) < 0.01, "ridden in and out of from the flat, cleared at a speed a machine has there");
      // (a flat run to brake on between a landing and the turn after it)
      const turn = J.end < rink.S ? rink.S : 2 * rink.S + Math.PI * rink.R;
      assert.ok(turn - J.end > 18, `${c.id}: ${(turn - J.end).toFixed(0)} m to brake after a landing`);
    }
    const R = T.lumps.find((l) => l.kind === "rollers");
    assert.ok(R && Math.abs(T.prof(R.d + R.gap / 2) - R.h) < 1e-9 && T.prof(R.d + R.gap) < 1e-9, "rollers: a crest and a trough to each");
    // a turn is banked: its outside higher than its inside, the straights not at all
    const mid = rink.S + (Math.PI * rink.R) / 2, i = rink.at(mid, -rink.w, {}), o = rink.at(mid, rink.w, {});
    assert.ok(K.heightAt(i.x, i.z) < 0.05 && Math.abs(K.heightAt(o.x, o.z) - c.track.berm) < 1e-6 && T.turnAt(rink.S - 1) === 0 && T.turnAt(mid) === 1);
    // fenced both sides, all the way round; the mountain's own snow lies under the groomed track
    for (let dd = 0; dd < rink.len; dd += 7.3) {
      for (const [off, hit] of [[0, false], [rink.w, false], [-rink.w, false], [rink.w + 0.6, "fence"], [-rink.w - 0.6, "fence"]]) {
        const q = rink.at(dd, off, P);
        assert.equal(K.blockedAt(q.x, q.z), hit);
      }
      const q = rink.at(dd, 0, P), far = rink.at(dd, rink.w + 4, {});
      assert.ok(Math.abs(K.digAt(q.x, q.z) - 0.3) < 1e-9 && K.digAt(far.x, far.z) === 0);
    }
    // the start: eight across in one row behind the line, on the track, on the flat, facing down the straight
    assert.equal(K.slots.length, 8);
    assert.deepEqual(K.slots.map((g) => g.n), motorSlots(rink, 8).map((g) => g.n));
    for (const g of K.slots) {
      const q = rink.locate(g.x, g.z);
      assert.ok(Math.abs(q.off) <= rink.w - MOTORS[c.motor].half && q.d < rink.line - 1.5 && q.d > rink.line - 4 && g.heading === 0 && g.y === 0, JSON.stringify([g, q]));
    }
    assert.ok(Math.abs(K.slots[1].x - K.slots[0].x) > 2 * MOTORS[c.motor].half + 0.2, "room for a machine in each place");
    // no tree on the track or in its infield
    assert.ok(K.trees.every((t) => rink.locate(t.x, t.z).off > rink.w + 4), "the trees stand outside the fence");
  }
  // (the snow bike is the motocross bike's own numbers with a track's: lighter on top speed, more grip on snow)
  assert.ok(SNOWBIKE.vMax < MOTORS.sled.vMax && SNOWBIKE.gripOn.snow > 1 && MOTORS.bike.top === SNOWBIKE.spinOut);
});

test("snow cross: NPCs ride the main world's own machines round both tracks at every level: no crash, no fence, the harder the quicker, never past the engine's bound", () => {
  for (const c of CROSSES) {
    const K = courseOf(c.id), ms = {};
    for (const level of Object.keys(MOTOR_LEVELS)) {
      for (const n of [0, 4, 7]) {
        const r = motorRun(c.id, level, n);
        assert.ok(r.ms > K.minMs && r.ms < 110_000, `${c.id} ${level} from ${n}: ${r.ms} ms`);
        assert.equal(r.crashes, 0, `${c.id} ${level} from ${n}: ${r.crashes} crashes`);
        assert.equal(r.over, 0, `${c.id} ${level}: faster than motorBound allows`);
        assert.equal(r.flips, 0, "an NPC holds its throttle in the air: no flip");
        assert.ok(r.airs >= 2 * K.rink.laps && r.top <= MOTORS[c.motor].vMax + 1e-6 && r.top > 19, JSON.stringify(r));
        if (n === 4) ms[level] = r.ms;
        assert.ok(r.fence <= (c.motor === "bike" && n === 7 ? 8 : 0), `${c.id} ${level} from ${n}: into the fence ${r.fence} times`);
      }
    }
    assert.ok(ms.hard < ms.normal - 3000 && ms.normal < ms.easy - 3000, JSON.stringify(ms));
  }
  // (60 steps a second or 30: the same race, near enough)
  const a = motorRun("snowcross", "normal", 3, 30), b = motorRun("snowcross", "normal", 3, 60);
  assert.ok(Math.abs(a.ms - b.ms) < 1500, `${a.ms} ${b.ms}`);
});

test("snow cross: a fence gives and turns you along it; a wall is a crash: off the machine, then back on it on the track; the gas in the air is no flip", () => {
  for (const c of CROSSES) {
    const K = courseOf(c.id), rink = K.rink, M = MOTORS[c.motor], g = K.slots[3];
    // flat out and never a hand on the bars: the fences bounce them round, slower, never out and never stuck
    const ride = createMotor({ K }), s = ride.s, L = createLaps(rink, g.x, g.z);
    ride.place(g.x, g.y, g.z, g.heading);
    let bumps = 0, crashes = 0, far = 0, first = null;
    for (let t = 0; t < 60; t += 1 / 60) {
      for (const e of ride.step(1 / 60, { thr: 1, steer: 0, sport: true })) {
        if (e.type === "bump") bumps++, (first ??= { ...e, v: Math.hypot(s.vx, s.vz), off: rink.locate(s.x, s.z).off, turn: wrapPi(s.heading - rink.at(rink.locate(s.x, s.z).d, 0).h) });
        if (e.type === "crash") crashes++;
      }
      lapStep(L, rink, s.x, s.z, 4);
      far = Math.max(far, Math.abs(rink.locate(s.x, s.z).off));
    }
    assert.ok(first && first.what === "fence" && first.v > 8 && Math.abs(first.off) < rink.w + 0.2 && Math.abs(first.turn) < 0.6, JSON.stringify(first));
    assert.ok(crashes === 0 && bumps > 3 && bumps < 400 && far <= rink.w + 0.36 && L.run > rink.len * 1.5, `${c.id}: ${bumps} bumps, ${L.run.toFixed(0)} m in a minute, ${far.toFixed(2)} m out`);
    // a wall across the track at speed: thrown off; a moment in the snow; back on, on the track, stopped, facing the way it goes
    const wall = g.z + 70, Kw = { ...K, blockedAt: (x, z) => (z > wall && z < wall + 3 ? "wall" : K.blockedAt(x, z)) }, r2 = createMotor({ K: Kw }), q = r2.s;
    r2.place(g.x, g.y, g.z, g.heading);
    let crash = null, up = null;
    for (let t = 0; t < 30 && !up; t += 1 / 60) {
      for (const e of r2.step(1 / 60, { thr: 1, steer: 0, sport: true })) {
        if (e.type === "crash") crash ??= { ...e, t };
        if (e.type === "up") up = { t };
      }
      if (crash && !up) assert.ok(q.crash > 0 && q.thr === 0 && q.tuck === 0, "down: no gas");
    }
    assert.ok(crash?.why === "wall" && up, `${c.id}: ${JSON.stringify([crash, up])}`);
    assert.ok(Math.abs(up.t - crash.t - M.down) < 0.1, "back on after a moment in the snow");
    const at = rink.locate(q.x, q.z);
    assert.ok(Math.abs(at.off) <= rink.w - 1 + 1e-6 && Math.hypot(q.vx, q.vz) < 0.01 && Math.abs(wrapPi(q.heading - rink.at(at.d, 0).h)) < 1e-6 && q.crash <= 0 && q.onSnow, JSON.stringify([at, q.heading]));
    assert.ok(Math.abs(q.y - K.heightAt(q.x, q.z)) < 1e-6);
    // off a table-top: the gas pressed, let go or held in the air changes nothing (in the main world a press is a flip)
    const J = K.track.lumps.find((l) => l.kind === "table");
    const fly = (air) => {
      const r3 = createMotor({ K }), z = r3.s, a = rink.at(J.d - 34, 0);
      r3.place(a.x, 0, a.z, a.h);
      let land = null, crashed = false;
      for (let t = 0; t < 12 && !land && !crashed; t += 1 / 60) for (const e of r3.step(1 / 60, { thr: z.onSnow ? (z.v < J.v * 1.5 ? 1 : 0) : air(t), steer: 0, sport: true })) (e.type === "land" && (land = e)), e.type === "crash" && (crashed = true);
      return { land, crashed };
    };
    for (const air of [() => 1, () => 0, () => -1, (t) => (Math.floor(t * 8) % 2 ? 1 : -1)]) {
      const f = fly(air);
      assert.ok(f.land && !f.crashed && !f.land.flips && f.land.clean && f.land.air > 0.8, `${c.id}: ${JSON.stringify(f.land)}`);
    }
  }
});

test("snow cross: a party rides laps together; the server counts them from the moves, the first home wins; over the fence or faster than the engine is put back", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("snowcross"), rink = K.rink;
    a.op({ op: "new", course: "snowcross", npcs: 2, level: "normal" });
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    const view = a.last("race").race, row = (p, v = view) => v.racers.find((r) => r.id === p.last("seat").seat);
    assert.equal(view.laps, rink.laps);
    assert.ok(view.racers.length === 4 && view.racers.every((r) => r.lap === 1 && r.goAt == null), "everyone off the line together, on lap 1");
    const mk = (p, level) => {
      const ride = createMotor({ K }), g = K.slots[row(p).slot], d = createSkier(level, () => 0.5);
      ride.place(g.x, g.y, g.z, g.heading);
      return { p, ride, d, inp: {}, laps: createLaps(rink, g.x, g.z), seat: p.last("seat").seat, done: false };
    };
    const A = mk(a, "hard"), B = mk(b, "easy");
    let rows = null;
    for (let t = 0; t < 120 && !(A.done && B.done); t += 0.1) {
      env.clock.advance(100);
      for (const r of [A, B]) {
        const s = r.ride.s;
        for (let k = 0; k < 3; k++) {
          r.d.home = r.done;
          r.ride.step(1 / 30, motorInput(r.d, s, K, 1 / 30, r.inp));
          if (lapStep(r.laps, rink, s.x, s.z, 4) >= 0) r.done = true;
        }
        r.p.op({ op: "mv", p: [s.x, s.y, s.z], ry: s.heading, v: [s.vx, s.vz], f: (s.onSnow ? 0 : 1) | (s.thr > 0.3 ? 4 : 0) | (s.brake > 0.3 ? 8 : 0), fl: s.flip });
      }
      env.sk.driveAll();
      env.sk.tick();
      rows ??= a.last("st")?.rows ?? null;
    }
    assert.ok(A.done && B.done);
    assert.ok(rows && rows.length === 4 && rows.every((r) => r.length === 9), "everyone's row carries the flip so far");
    env.wait(SKIING.afterWinMs + 1000, 500);
    const over = a.last("over").last, res = (id) => over.rows.find((r) => r.id === id).result, ra = res(A.seat), rb = res(B.seat);
    assert.equal(over.rink, rink.laps);
    assert.equal(over.winner, A.seat, "the hard rider is home first");
    assert.ok(ra.ms > K.minMs && ra.ms < 75_000 && rb.ms > ra.ms + 8000 && rb.ms < 100_000, JSON.stringify([ra, rb]));
    for (const r of over.rows.filter((q) => q.npc)) assert.ok(r.result.ms > ra.ms && r.result.ms < rb.ms, `a normal NPC between the hard and the easy: ${JSON.stringify(r.result)}`);
    assert.deepEqual(over.rows.map((r) => r.result.ms), over.rows.map((r) => r.result.ms).sort((x, y) => x - y), "the order is by time");
    assert.equal(a.all("snap").length + b.all("snap").length, 0, "nobody who rode it was put back");
    assert.ok(ra.top > 22 && ra.top <= MOTORS.sled.vMax + 2.5);
  } finally {
    env.st?.close();
  }
  const env2 = setup();
  try {
    const a = await env2.page(1), K = courseOf("snowbike"), rink = K.rink, g = K.slots[0], d0 = rink.locate(g.x, g.z).d, P = {};
    a.op({ op: "new", course: "snowbike", npcs: 0 });
    a.op({ op: "ready", ready: true });
    go(env2);
    // over the fence: put back, every time
    env2.clock.advance(100);
    const out = rink.at(d0 + 1, rink.w + 3, P);
    a.op({ op: "mv", p: [out.x, K.heightAt(out.x, out.z), out.z], ry: 0, v: [0, 5], f: 0 });
    assert.equal(a.all("snap").length, 1, "over the fence");
    // faster than a snow bike goes: put back; no lap is counted, nobody is home
    let d = d0;
    for (let t = 0; t < 300; t++) {
      env2.clock.advance(100);
      d += 3.9; // (39 m/s)
      rink.at(d, 0, P);
      a.op({ op: "mv", p: [P.x, K.heightAt(P.x, P.z), P.z], ry: P.h, v: [Math.sin(P.h) * 39, Math.cos(P.h) * 39], f: 4 });
      env2.sk.tick();
    }
    assert.ok(a.all("snap").length > 50, `${a.all("snap").length} moves put back`);
    assert.equal(a.last("race").race.racers[0].result, undefined);
    // a reset: the middle of the track where they are, on its snow, facing the way it goes
    env2.clock.advance(5000);
    a.op({ op: "reset" });
    const snap = a.last("snap"), q = rink.locate(snap.p[0], snap.p[2]);
    assert.ok(snap.reset && Math.abs(q.off) < 1e-6 && Math.abs(snap.p[1] - K.heightAt(snap.p[0], snap.p[2])) < 1e-6 && Math.abs(snap.ry - rink.at(q.d, 0).h) < 1e-6, JSON.stringify(snap));
  } finally {
    env2.st?.close();
  }
});

/** Two fours: people by their ids, computer players by negative ones. */
const fours = (a, b) => [a, b].map((ids) => ids.map((id) => ({ id, npc: id < 0 })));
test("curling: the game is four a side: sixteen stones, the sides in turn, two each; a side's players throw before its computer players; the whole side sweeps", () => {
  assert.deepEqual([TEAM, SHEET.each, SIDES.length], [4, 2, 2]);
  const G = createGame(fours([7, 9, -2, -4], [8, -1, -3, -5]), 1000);
  assert.deepEqual([G.by, G.side, G.of, G.phase, G.auto], [7, 0, 16, "aim", false]);
  assert.equal(gameThrow(G, 8, {}, 1100), false, "not their stone");
  assert.equal(gameSweep(G, 7, true), false, "nothing sliding");
  assert.equal(gameThrow(G, 7, { aim: 1.06, v: TEE_WEIGHT, turn: 1 }, 1500), true);
  assert.equal(gameThrow(G, 7, {}, 1600), false, "one stone a turn");
  // out of the hack: let go at the hog line after the delivery; then it slides, swept while anybody on its side does
  assert.deepEqual([gameStep(G, 1500 + SHEET.deliverMs - 10).length, G.phase, G.stones.length], [0, "deliver", 0]);
  assert.deepEqual(gameStep(G, 1500 + SHEET.deliverMs + 500), [{ type: "go", by: 7 }]);
  assert.deepEqual([G.phase, G.stones.length, stoneRows(G)[0].slice(0, 2), G.stones[0].by], ["slide", 1, [1, 0], 7]);
  assert.deepEqual([gameSweep(G, 8, true), G.sweep], [false, false], "never the other side");
  assert.deepEqual([gameSweep(G, 9, true), gameSweep(G, 7, true), G.sweep], [true, true, true], "a teammate, and the thrower");
  assert.deepEqual([gameSweep(G, 7, false), G.sweep, gameSweep(G, 9, false), G.sweep], [true, true, true, false], "till the last of them stops");
  // to rest, a breath, and the other side's turn; the stone lies where the same throw lies on its own
  let t = 1500 + SHEET.deliverMs, evs = [];
  for (; G.by === 7 && t < 60_000; t += 100) evs.push(...gameStep(G, t));
  const alone = throwStone(0, { aim: 1.06, v: TEE_WEIGHT, turn: 1 }, 1);
  runStones([alone]);
  assert.ok(Math.hypot(G.stones[0].x - alone.x, G.stones[0].z - alone.z) < 0.02 && inHouse(G.stones[0]));
  assert.deepEqual([evs.filter((e) => e.type === "rest").length, evs.at(-1), G.by, G.side, G.n, G.phase], [1, { type: "turn", by: 8 }, 8, 1, 1, "aim"]);
  // who throws what: two people share their side's eight, two at a time; one alone throws all eight
  assert.deepEqual(Array.from({ length: 16 }, (_, n) => throwerOf(G, n).by), [7, 8, 7, 8, 9, 8, 9, 8, 7, 8, 7, 8, 9, 8, 9, 8]);
  assert.deepEqual(Array.from({ length: 16 }, (_, n) => throwerOf(G, n, (id) => id === 8).by).filter((_, n) => n % 2), [-1, -1, -3, -3, -5, -5, -1, -1], "nobody there: its computer players");
  assert.equal(throwerOf(G, 1, (id) => id === 8).auto, true);
  assert.deepEqual(Array.from({ length: 16 }, (_, n) => throwerOf({ ...G, sides: fours([1, 2, 3, 4], [5, 6, 7, 8]) }, n).by), [1, 5, 1, 5, 2, 6, 2, 6, 3, 7, 3, 7, 4, 8, 4, 8], "four people a side: two each, lead to skip");
  // 8 has gone: a computer player has the stone at once; 7's clock runs out: a plain stone is thrown for them
  evs = gameStep(G, t, { skip: (id) => id === 8 });
  assert.deepEqual([G.by, G.n, G.phase, G.auto], [-1, 1, "aim", true]);
  assert.equal(gameThrow(G, -1, { aim: 0 }, t), true);
  for (; G.by !== 7 && t < 120_000; t += 100) gameStep(G, t, { skip: (id) => id === 8 });
  const at = G.at;
  assert.equal(gameStep(G, at + SHEET.aimMs - 1).length, 0);
  evs = gameStep(G, at + SHEET.aimMs + 50);
  assert.deepEqual([evs[0], G.phase, G.at], [{ type: "thrown", by: 7, late: true }, "deliver", at + SHEET.aimMs]);
  // on to the end, every clock running out: sixteen stones, then done
  for (t = at + SHEET.aimMs; G.phase !== "done" && t < 800_000; t += 100) gameStep(G, t, { skip: (id) => id === 8, late: () => ({ aim: 0.9 }) });
  assert.deepEqual([G.phase, G.n, G.by, G.stones.length, G.stones.filter((s) => s.owner === 0).length], ["done", 16, null, 16, 8]);
  assert.equal(gameThrow(G, 7, {}, t), false);
  // the same game whatever the server's ticks: stepped once at the end
  const A = createGame(fours([1, -1, -2, -3], [2, -4, -5, -6]), 0), B = createGame(fours([1, -1, -2, -3], [2, -4, -5, -6]), 0);
  for (const g of [A, B]) gameThrow(g, 1, { aim: 0.5, v: TEE_WEIGHT * 1.01, turn: -1 }, 0);
  for (let tt = 0; tt <= 30_000; tt += 100) gameStep(A, tt);
  gameStep(B, 30_000);
  assert.ok(Math.hypot(A.stones[0].x - B.stones[0].x, A.stones[0].z - B.stones[0].z) < 1e-9 && A.at === B.at && A.by === 2 && B.by === 2);
});
test("curling: an end counts the real way: one side scores, a point for each of its stones nearer the button than the other side's best", () => {
  const at = (owner, x, z = 0, out = false) => ({ owner, x, z: SHEET.tee + z, out });
  assert.deepEqual(endOf([]), { side: null, n: 0, d: null }, "an empty house: nobody");
  assert.deepEqual(endOf([at(0, 0, -6), at(1, 0, -8)]), { side: null, n: 0, d: null }, "guards only");
  assert.deepEqual(endOf([at(0, 0.3), at(1, 0.9), at(0, 0.5), at(0, 1.2)]), { side: 0, n: 2, d: 0.3 }, "two inside White's best; the third is not");
  assert.deepEqual(endOf([at(0, 0.3), at(1, 0.1), at(0, 0.5)]), { side: 1, n: 1, d: 0.1 });
  assert.deepEqual(endOf([at(1, 0.4), at(1, 1), at(1, 1.9), at(0, 5)]), { side: 1, n: 3, d: 0.4 }, "no stone of the other side's in the house: every one in it counts, one touching its edge too");
  assert.deepEqual(endOf([at(0, 0.1, 0, true), at(1, 0.9)]), { side: 1, n: 1, d: 0.9 }, "a stone that's out counts for nothing");
});

test("ski jump: one hill: a steep in-run to a table, a landing hill that falls away past the K point, and a gate everyone leaves in turn", () => {
  assert.deepEqual(JUMPS.map((c) => [c.id, c.event, c.format, c.group]), [["skijump", "park", "jump", "jump"]]);
  assert.equal(GROUPS.at(-4).id, "jump");
  const K = courseOf("skijump"), H = K.hill, slope = (z) => deg(Math.atan(K.heightAt(0, z) - K.heightAt(0, z + 1)));
  assert.ok(slope(40) > 30 && slope(40) < 38, `the in-run: ${slope(40).toFixed(1)}°`);
  assert.ok(slope(H.lip - 3) > 8 && slope(H.lip - 3) < 13, `the table: ${slope(H.lip - 3).toFixed(1)}°`);
  assert.ok(slope(H.kz) > 32 && slope(H.kz) < 37 && H.kz < H.hsz && H.k < H.hs, `the K point: ${slope(H.kz).toFixed(1)}° at ${H.kz.toFixed(0)}`);
  assert.ok(Math.abs(slope(K.L - 20)) < 1, "the out-run is flat");
  for (const d of [0, 30, H.k, H.hs]) assert.ok(Math.abs(H.distAt(H.zAt(d)) - d) < 0.3, `distAt and zAt agree at ${d}`);
  assert.ok(H.distAt(H.kz) - (H.kz - H.lip) > 10, "a jump is measured along the snow, not across");
  // the gate: one behind the other on the flat, the first to go in front
  assert.deepEqual(K.slots.map((g) => g.x), K.slots.map(() => 0));
  for (const g of K.slots) assert.ok(g.z === K.slots[0].z - g.n * 1.5 && Math.abs(g.y - K.slots[0].y) < 0.05, JSON.stringify(g));
  assert.equal(K.gates.length, 0);
});

test("ski jump: the take-off, the V and the telemark decide it: timing is metres, the V is most of the flight, a telemark is style", () => {
  const K = courseOf("skijump"), H = K.hill;
  const best = (early = 0.5, from = 0.15, tele = 0.3, slot = 0) => fly(K, (s, J, left) => ({ jump: J.phase === "inrun" && s.z >= H.lip - early, fwd: J.phase === "flight" ? (tele != null && left < tele ? -1 : J.air >= from ? 1 : 0) : 1 }), slot);
  const top = best();
  assert.ok(top.out.d > H.k + 3 && top.out.d <= H.hs * HILL.over && top.out.tele && !top.out.crash, `the best of jumps: ${top.out.d} m`);
  assert.ok(top.lipV > 21 && top.lipV < 26 && top.high > 3 && top.high < 12, `off the table at ${(top.lipV * 3.6).toFixed(0)} km/h, ${top.high.toFixed(1)} m over the hill`);
  assert.equal(top.flips, 0, "W in the air is the V here, never a flip; nothing spins");
  assert.ok(top.home > 10 && top.home * 1000 > K.minMs, `home in ${top.home.toFixed(1)} s`);
  // from the back of the gate: the same jump
  assert.ok(Math.abs(best(0.5, 0.15, 0.3, 7).out.d - top.out.d) <= 1);
  // early off the table: a few metres; later still fewer; no push at all: many
  const e3 = best(3).out.d, e6 = best(6).out.d, none = fly(K, (s, J, left) => ({ jump: false, fwd: J.phase === "flight" ? (left < 0.3 ? -1 : 1) : 1 })).out.d;
  assert.ok(top.out.d - e3 >= 2 && e3 - e6 >= 3 && top.out.d - none > 15, `${top.out.d} / 3 m early ${e3} / 6 m early ${e6} / no push ${none}`);
  // just after the table's end: half a push, better than none
  const late = fly(K, (s, J, left) => ({ jump: J.phase === "flight" && J.air < 0.1, fwd: J.phase === "flight" ? (left < 0.3 ? -1 : 1) : 1 })).out.d;
  assert.ok(late > none + 3 && late < top.out.d - 3, `late ${late}`);
  // no V: it drops like a stone; the V late: in between
  const stone = best(0.5, 99).out.d, lateV = best(0.5, 1).out.d;
  assert.ok(top.out.d - stone > 30 && lateV > stone + 5 && lateV < top.out.d - 10, `no V ${stone}, the V after a second ${lateV}`);
  // the landing: no telemark (still in the V), or one far too early, costs style; too early costs metres too
  const flat = best(0.5, 0.15, null), early = best(0.5, 0.15, 1.3);
  assert.ok(!flat.out.tele && flat.out.lean > 0.5 && !early.out.tele && early.out.d < top.out.d - 3);
  const seed = judgeSeed(4, 2), sTop = styleOf(top.out, seed), sFlat = styleOf(flat.out, seed), sEarly = styleOf(early.out, seed), sFall = styleOf({ crash: true }, seed);
  assert.ok(sTop <= 60 && sTop - sFlat >= 12 && sTop - sEarly >= 8 && sFlat > sFall + 12, `${sTop} / ${sFlat} / ${sEarly} / ${sFall}`);
  assert.equal(jumpPoints(H, H.k, 54), 114);
  assert.equal(jumpPoints(H, H.k + 5, 54), 114 + 5 * H.perM);
  assert.equal(jumpPoints(H, 10, 0), 0);
  for (const r of [top, flat, early]) assert.equal(r.crashes, 0);
});

test("ski jump: an NPC of every level jumps it and stands; the harder the further; the server's reading of a flight matches the jump", () => {
  const K = courseOf("skijump"), H = K.hill, mean = {};
  for (const level of SKIER_LEVEL_IDS) {
    let sum = 0;
    for (let n = 0; n < 8; n++) {
      let sd = 31 + n * 7;
      const d = createSkier(level, () => ((sd = (sd * 16807) % 2147483647) / 2147483647)), inp = {}, F = createFlight();
      let t = 0, k = 0, ride = null;
      const r = fly(K, (s, J) => {
        // (the server's view: a move every 0.1 s, with the flags a page sends)
        if (k++ % 6 === 0) flightMove(F, H, { z: s.z, t: (t = k * (1000 / 60)), f: jumpFlags(s, J) });
        ride = s;
        return jumpInput(d, s, K, J, inp);
      }, n);
      assert.ok(r.out && r.crashes === 0 && r.home > 0, `${level} ${n}: ${JSON.stringify(r.out)}`);
      assert.ok(r.out.d > 45 && r.out.d <= H.hs * HILL.over, `${level} ${n}: ${r.out.d} m`);
      // the judge, from the moves alone: within a move of the jump's own distance; with the page's claim, the same
      const blind = flightJudge(F, H);
      assert.ok(Math.abs(blind.d - r.out.d) <= 3 && blind.d <= r.out.d + 0.5, `${level} ${n}: the moves say ${blind.d}, the jump was ${r.out.d}`);
      F.claim = r.out.d;
      const j = flightJudge(F, H);
      assert.deepEqual([j.d, j.tele, j.lean, j.crash], [r.out.d, r.out.tele, r.out.lean > 0.5, false], `${level} ${n}`);
      F.claim = r.out.d + 25;
      assert.ok(flightJudge(F, H).d <= r.out.d + 3, "a longer claim than the moves show is held to them");
      // a flight that says it crossed the hill in no time is held to what its time allows
      const quick = { ...F, land: { ...F.land, t: F.first.t + 800 }, claim: r.out.d };
      assert.ok(flightJudge(quick, H).d < 36 && flightJudge(quick, H).d < r.out.d - 15, `in 0.8 s: ${flightJudge(quick, H).d} m`);
      sum += jumpPoints(H, r.out.d, styleOf(r.out, judgeSeed(1, n)));
    }
    mean[level] = sum / 8;
  }
  assert.ok(mean.hard > mean.normal + 5 && mean.normal > mean.easy + 5, JSON.stringify(mean));
});

/** A page's racer on a Nordic course, skied as an NPC would (its legs, its stops), its moves sent with the sprint it had. */
function nordicRacer(p, K, level, seed) {
  let sd = seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const seat = p.last("seat").seat, race = p.last("race").race, slot = K.slots[race.racers.find((r) => r.id === seat).slot];
  const d = createSkier(level, rnd), ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt });
  ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
  return { p, d, ride, inp: {}, seat, n: race.n, mine: createShooting(K), fired: [] };
}
/** 0.1 s of it and its move; `onShot(r, b)` when it would fire (b: the page's own record of the range it stands at). */
function nordicTick(r, K, now, onShot = null) {
  let sprint = false;
  for (let k = 0; k < 3; k++) {
    const i = nordicInput(r.d, r.ride.s, K, 1 / 30, r.inp);
    nordicStep(r.ride, r.d.legs, 1 / 30, i, i.sprint);
    sprint ||= r.d.legs.sprint;
    const b = rangeStep(K, r.mine, r.ride.s.z, Math.hypot(r.ride.s.vx, r.ride.s.vz), now);
    if (i.shot && b) onShot?.(r, b);
  }
  const s = r.ride.s;
  r.p.op({ op: "mv", p: [s.x, s.y, s.z], ry: r.ride.yaw, v: [s.vx, s.vz], f: sprint ? 64 : 0 });
}
test("Nordic: the server counts the legs from the moves: a racer who skis it is never put back; one faster than legs, a push and the hill allow is", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("nordic");
    a.op({ op: "new", course: "nordic", npcs: 1, level: "easy" });
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    const A = nordicRacer(a, K, "hard", 3);
    // b says it sprints the whole way, and goes 12 m/s, uphill too
    const slot = K.slots[b.last("race").race.racers.find((r) => r.id === b.last("seat").seat).slot];
    let bz = slot.z, bx = slot.x;
    for (let t = 0; t < 200 && A.ride.s.z < K.L + 4; t += 0.1) {
      env.clock.advance(100);
      nordicTick(A, K, env.clock() / 1000);
      const put = b.all("snap").length;
      bz += 1.2;
      bx = K.xLine(bz);
      b.op({ op: "mv", p: [bx, K.heightAt(bx, bz), bz], ry: 0, v: [0, 12], f: 64 });
      if (b.all("snap").length > put) bz = b.last("snap").p[2];
      env.sk.driveAll();
      env.sk.tick();
    }
    const racers = a.last("race").race.racers, ra = racers.find((r) => r.id === A.seat), rb = racers.find((r) => r.id === b.last("seat").seat), npc = racers.find((r) => r.npc);
    assert.ok(ra.result?.ms > K.minMs && ra.result.missed === 0, JSON.stringify(ra));
    assert.equal(a.all("snap").length, 0, "the one who skied it was never put back");
    assert.ok(b.all("snap").length > 50, `the other was, ${b.all("snap").length} times`);
    // (held to what the best legs could do and a little: its 12 m/s would have had it home in under a minute)
    const mine = rb.result?.raw ?? ra.result.raw;
    assert.ok(mine > (K.L / 12) * 1000 * 1.2 && mine > ra.result.raw * 0.9, `b: ${mine} ms (${Math.round(bz)} m down), the one who skied it ${ra.result.raw} ms`);
    // the easy NPC is on the hill behind the hard racer, skied by the server on its own legs
    assert.ok(!npc.result || npc.result.ms > ra.result.ms, JSON.stringify(npc));
  } finally {
    env.st?.close();
  }
});

test("biathlon: stop on the mat and shoot: the server judges each shot from the aim and the clock; a miss, a shot not taken and a range skied past all cost time", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("biathlon");
    a.op({ op: "new", course: "biathlon", npcs: 1, level: "hard" });
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    const A = nordicRacer(a, K, "normal", 3), B = nordicRacer(b, K, "normal", 8);
    B.d.range = 9; // (b never stops: it skis past both ranges)
    const refused = [];
    const fire = (r, rec) => {
      const seed = seedOf(r.n, r.seat, rec.i), t = env.clock() / 1000 - rec.at, k = rec.shots;
      // the first range: all five, each aimed at the next target less the sway. The second: three, one of them wide
      if (rec.i === 1 && k >= 3) return;
      if (rec.i === 0 && k === 0 && !refused.length) {
        // (a shot on a clock that isn't the mat's is refused, and costs nothing)
        r.p.op({ op: "shot", r: rec.i, t: t + 4, ax: 0, ay: 0 });
        refused.push(r.p.last("shot"));
      }
      const [sx, sy] = swayAt(seed, rec.kind, t), wide = rec.i === 1 && k === 1;
      const ax = k - 2 - sx + (wide ? 0.5 : 0), ay = -sy;
      const mine = shoot(rec, seed, t, ax, ay);
      r.p.op({ op: "shot", r: rec.i, t, ax, ay });
      r.fired.push([mine, r.p.last("shot")]);
    };
    for (let t = 0; t < 320 && (A.ride.s.z < K.L + 4 || B.ride.s.z < K.L + 4); t += 0.1) {
      env.clock.advance(100);
      for (const r of [A, B]) if (r.ride.s.z < K.L + 4) nordicTick(r, K, env.clock() / 1000, r === A ? fire : null);
      env.sk.driveAll();
      env.sk.tick();
    }
    assert.deepEqual([refused[0].no, refused[0].shots], [true, 0]);
    // every shot the page judged, the server judged the same
    assert.equal(A.fired.length, 8);
    for (const [mine, said] of A.fired) assert.equal(said.hit, mine, JSON.stringify(said));
    assert.deepEqual(A.fired.map(([m]) => m), [0, 1, 2, 3, 4, 0, -1, 2]);
    assert.equal(a.last("shot").pen, RANGE.missMs, "one miss so far; the two not taken count once the range is left");
    const racers = a.last("race").race.racers, ra = racers.find((r) => r.id === A.seat), rb = racers.find((r) => r.id === B.seat), npc = racers.find((r) => r.npc);
    assert.deepEqual([ra.result.hits, ra.result.shots, ra.result.pen], [7, 10, 3 * RANGE.missMs]);
    assert.equal(ra.result.ms, ra.result.raw + 3 * RANGE.missMs);
    assert.deepEqual([rb.result.hits, rb.result.pen, rb.result.ms - rb.result.raw], [0, 10 * RANGE.missMs, 10 * RANGE.missMs]);
    assert.ok(rb.result.raw < ra.result.raw && ra.result.ms < rb.result.ms && ra.place < rb.place, "skiing past is quicker on the snow and slower on the clock");
    assert.equal(a.all("snap").length + b.all("snap").length, 0);
    // the NPC shot ten too, and the board shows everyone's as they go
    assert.equal(npc.result.shots, 10);
    assert.equal(npc.result.ms, npc.result.raw + (10 - npc.result.hits) * RANGE.missMs);
    assert.ok(racers.every((r) => r.hits === r.result.hits && r.pen === r.result.pen));
    const over = a.last("over")?.last ?? null;
    if (over) assert.equal(over.rows.find((r) => r.id === A.seat).result.pen, 3 * RANGE.missMs);
  } finally {
    env.st?.close();
  }
});

test("ski jump: a party jumps in turn from one gate; the server reads each flight from the moves, takes the page's distance if they bear it out, and judges the style", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("skijump"), H = K.hill;
    a.op({ op: "new", course: "skijump", npcs: 1, level: "hard" });
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    const view = a.last("race").race, row = (p) => view.racers.find((r) => r.id === p.last("seat").seat);
    // each their own start, a gap apart, in the order of the gate
    assert.deepEqual([row(a).slot, row(b).slot, row(b).goAt - row(a).goAt, view.racers.find((r) => r.npc).goAt - row(a).goAt], [0, 1, K.gapMs, 2 * K.gapMs]);
    const mk = (p, press, lie = 0) => {
      const ride = createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt }), g = K.slots[row(p).slot];
      ride.place(g.x, g.y, g.z, g.heading, 0);
      return { p, ride, J: createJump(), press, lie, goAt: row(p).goAt, out: null, seat: p.last("seat").seat };
    };
    const left = (s) => {
      let y = s.y, z = s.z, vy = s.vy, tt = 0;
      while (tt < 5 && y > K.heightAt(s.x, z)) (tt += 0.02), (vy -= SKI.g * 0.02), (y += vy * 0.02), (z += s.vz * 0.02);
      return tt;
    };
    // a jumps well; b never pushes off, never folds into the V, lands as it comes, and says it flew 30 m further
    const A = mk(a, (s, J) => ({ jump: J.phase === "inrun" && s.z >= H.lip - 1, fwd: J.phase === "flight" ? (left(s) < 0.3 ? -1 : 1) : 1 }));
    const B = mk(b, () => ({ jump: false, fwd: 0 }), 30);
    // (before its turn b's page says it has gone: put back)
    b.op({ op: "mv", p: [0, K.heightAt(0, 20), 20], ry: 0, v: [0, 9], f: 0 });
    assert.equal(b.all("snap").length, 1);
    for (let t = 0; t < 70 && !(A.ride.s.z > K.L + 3 && B.ride.s.z > K.L + 3); t += 0.1) {
      env.clock.advance(100);
      for (const r of [A, B]) {
        if (env.clock() < r.goAt || r.ride.s.z > K.L + 3) continue;
        for (let k = 0; k < 3; k++) for (const e of jumpStep(r.ride, r.J, K, 1 / 30, r.press(r.ride.s, r.J))) if (e.type === "jumped") (r.out = e), r.p.op({ op: "jump", d: e.d + r.lie });
        const s = r.ride.s, J = r.J;
        r.p.op({ op: "mv", p: [s.x, s.y, s.z], ry: r.ride.yaw, v: [s.vx, s.vz], f: jumpFlags(s, J) });
      }
      env.sk.driveAll();
      env.sk.tick();
    }
    env.wait(SKIING.afterWinMs + 1000, 500);
    const over = a.last("over").last, res = (id) => over.rows.find((r) => r.id === id).result, ra = res(A.seat), rb = res(B.seat), npc = over.rows.find((r) => r.npc);
    assert.equal(over.event, "park");
    // a: the page's own distance, a telemark, the judges' style and the hill's points
    assert.equal(ra.d, A.out.d);
    assert.deepEqual([ra.tele, ra.style, ra.score, ra.best], [true, styleOf({ tele: true }, judgeSeed(view.n, A.seat)), jumpPoints(H, A.out.d, ra.style), `${A.out.d} m`]);
    assert.ok(ra.d > H.k - 8 && ra.ms > K.minMs, JSON.stringify(ra));
    // b: a short jump with no telemark, and its 30 m more came to nothing
    assert.ok(rb.d <= B.out.d + 3 && rb.d < ra.d - 25 && !rb.tele && rb.score < ra.score - 50, JSON.stringify(rb));
    // the NPC jumped in its turn, on the same hill, by the same sums
    assert.ok(npc.result.d > 60 && npc.result.score === jumpPoints(H, npc.result.d, npc.result.style), JSON.stringify(npc.result));
    assert.deepEqual(over.rows.map((r) => r.result.score), over.rows.map((r) => r.result.score).sort((x, y) => y - x), "the order is by points");
    assert.equal(a.all("snap").length, 0);
    // the best jump is on the hill's board
    assert.equal(env.st.db.prepare("SELECT score FROM skiing_scores WHERE account = 1 AND course = 'skijump'").get().score, ra.score);
  } finally {
    env.st?.close();
  }
});

test("sliding: a party goes one sled at a time from one block, each on their own clock; out of the track is put back, a time under the floor isn't counted", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("skeleton");
    a.op({ op: "new", course: "skeleton", npcs: 2, level: "hard" });
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    const view = a.last("race").race, row = (p) => view.racers.find((r) => r.id === p.last("seat").seat);
    assert.deepEqual(view.racers.map((r) => [r.slot, r.goAt - view.goAt]), [[0, 0], [1, K.gapMs], [2, 2 * K.gapMs], [3, 3 * K.gapMs]]);
    const mk = (p) => {
      const sled = createSled({ K, kind: K.sled }), g = K.slots[row(p).slot];
      sled.place(g.x, g.y, g.z, g.heading, 0);
      return { p, sled, d: createSkier("hard", () => 0.5), inp: {}, goAt: row(p).goAt, seat: p.last("seat").seat, done: false };
    };
    const A = mk(a), B = mk(b);
    for (let t = 0; t < 75 && !(A.done && B.done); t += 0.1) {
      env.clock.advance(100);
      for (const r of [A, B]) {
        if (env.clock() < r.goAt || r.done) continue;
        for (let k = 0; k < 3; k++) r.sled.step(1 / 30, sledInput(r.d, r.sled.s, K, 1 / 30, r.inp));
        const s = r.sled.s;
        r.p.op({ op: "mv", p: [s.x, s.y, s.z], ry: s.heading, v: [s.vx, s.vz], f: s.brake ? 8 : 0 });
        if (s.z > K.L + 20) r.done = true;
      }
      env.sk.driveAll();
      env.sk.tick();
    }
    env.wait(SKIING.afterWinMs + 1000, 500);
    const over = a.last("over").last, res = (id) => over.rows.find((r) => r.id === id).result, ra = res(A.seat), rb = res(B.seat);
    // each timed from their own start: a and b drove the same, so their times are near enough the same though b left 4 s later
    assert.ok(ra.ms > K.minMs && ra.ms < 52_000 && Math.abs(ra.ms - rb.ms) < 900, JSON.stringify([ra, rb]));
    for (const r of over.rows.filter((q) => q.npc)) assert.ok(r.result.ms > K.minMs && r.result.ms < 52_000, JSON.stringify(r.result));
    assert.deepEqual(over.rows.map((r) => r.result.ms), over.rows.map((r) => r.result.ms).sort((x, y) => x - y), "the order is by time");
    assert.equal(a.all("snap").length + b.all("snap").length, 0);
    assert.ok(ra.top > 25 && ra.top <= SKIING.vmax);
  } finally {
    env.st?.close();
  }
  // a run in less than the track's floor isn't counted
  const env2 = setup();
  try {
    const a = await env2.page(1), K = courseOf("luge");
    a.op({ op: "new", course: "luge", npcs: 0 });
    a.op({ op: "ready", ready: true });
    go(env2);
    // (a page that says it is out on the hill beside the track is put back)
    env2.clock.advance(1000);
    a.op({ op: "mv", p: [K.chute.w + 3, K.heightAt(K.chute.w + 3, 2), 2], ry: 0, v: [0, 3], f: 0 });
    assert.equal(a.all("snap").length, 1);
    // (as fast as the server lets a move be, straight down the track's middle)
    for (let z = 0, t = 0; z < K.L + 30 && t < 400; t++) {
      env2.clock.advance(100);
      z += SKIING.vmax * 0.1 - 0.2;
      a.op({ op: "mv", p: [K.cx(z), K.heightAt(K.cx(z), z), z], ry: 0, v: [0, SKIING.vmax - 1], f: 0 });
      env2.sk.tick();
    }
    env2.wait(SKIING.afterWinMs + 1000, 500);
    const mine = a.last("over").last.rows[0].result;
    assert.equal(mine.dnf, "too quick to be true");
  } finally {
    env2.st?.close();
  }
});

test("skating: a party skates laps of the oval together; the server counts the laps from the moves, the first home wins, a reset keeps you on the ice; a skater too fast is put back and a time under the floor isn't counted", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), K = courseOf("shorttrack"), rink = K.rink;
    a.op({ op: "new", course: "shorttrack", npcs: 2, level: "hard" });
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    const view = a.last("race").race, row = (p, v = view) => v.racers.find((r) => r.id === p.last("seat").seat);
    assert.equal(view.laps, rink.laps);
    assert.ok(view.racers.every((r) => r.lap === 1 && r.goAt == null), "everyone off the line together, on lap 1");
    const mk = (p, level) => {
      const sk = createSkate({ K }), g = K.slots[row(p).slot], d = createSkier(level, () => 0.5);
      sk.place(g.x, g.y, g.z, g.heading, 0);
      return { p, sk, d, inp: {}, laps: createLaps(rink, g.x, g.z), seat: p.last("seat").seat, done: false };
    };
    const A = mk(a, "hard"), B = mk(b, "easy");
    let resetAt = 0;
    for (let t = 0; t < 80 && !(A.done && B.done); t += 0.1) {
      env.clock.advance(100);
      for (const r of [A, B]) {
        const s = r.sk.s;
        for (let k = 0; k < 3; k++) {
          (r.d.left = r.laps.need - r.laps.run), (r.d.home = r.done);
          skateInput(r.d, s, K, 1 / 30, r.inp);
          r.sk.step(1 / 30, r.inp, r.d.legs, r.inp.sprint);
          if (lapStep(r.laps, rink, s.x, s.z) >= 0) r.done = true;
        }
        r.p.op({ op: "mv", p: [s.x, s.y, s.z], ry: s.heading, v: [s.vx, s.vz], f: (s.tuck ? 4 : 0) | (s.brake ? 8 : 0) | (r.d.legs.sprint ? 64 : 0) });
      }
      // b asks to be put back once, in the second turn: the middle of the track where it is, facing the way it goes
      if (!resetAt && lapOf(B.laps, rink) === 2 && B.sk.s.d > rink.S + 5 && B.sk.s.d < rink.S + 15) {
        resetAt = t;
        b.op({ op: "reset" });
        const snap = b.last("snap"), q = rink.locate(snap.p[0], snap.p[2]);
        assert.ok(snap.reset && Math.abs(q.off) < 1e-6 && Math.abs(q.d - B.sk.s.d) < 1.5 && Math.abs(snap.ry - rink.at(q.d, 0).h) < 1e-6, JSON.stringify([snap, q]));
        B.sk.place(snap.p[0], snap.p[1], snap.p[2], snap.ry, 0);
      }
      env.sk.driveAll();
      env.sk.tick();
    }
    assert.ok(resetAt > 0 && A.done && B.done);
    const mid = a.last("race").race;
    assert.ok(row(a, mid).lap === rink.laps && mid.racers.every((r) => r.lap >= 1 && r.lap <= rink.laps));
    env.wait(SKIING.afterWinMs + 1000, 500);
    const over = a.last("over").last, res = (id) => over.rows.find((r) => r.id === id).result, ra = res(A.seat), rb = res(B.seat);
    assert.equal(over.rink, rink.laps);
    assert.ok(ra.ms > K.minMs && ra.ms < 48_000 && rb.ms > ra.ms + 4000 && rb.ms < 70_000, JSON.stringify([ra, rb]));
    for (const r of over.rows.filter((q) => q.npc)) assert.ok(r.result.ms > K.minMs && r.result.ms < 48_000, JSON.stringify(r.result));
    assert.deepEqual(over.rows.map((r) => r.result.ms), over.rows.map((r) => r.result.ms).sort((x, y) => x - y), "the order is by time");
    assert.equal(a.all("snap").length, 0);
    assert.equal(b.all("snap").length, 1, "only the reset it asked for");
    assert.ok(ra.top > 11 && ra.top <= SKATE.vmax + 2.5);
  } finally {
    env.st?.close();
  }
  // faster than anyone skates: put back; round the oval at what the server lets a move be: under the floor, so not counted
  const env2 = setup();
  try {
    const a = await env2.page(1), K = courseOf("speedskate"), rink = K.rink, g = K.slots[0], d0 = rink.locate(g.x, g.z).d;
    a.op({ op: "new", course: "speedskate", npcs: 0 });
    a.op({ op: "ready", ready: true });
    go(env2);
    let d = d0, P = {};
    for (let t = 0; t < 300; t++) {
      env2.clock.advance(100);
      d += 2.6; // (26 m/s: no skater's stride makes that)
      rink.at(d, 0, P);
      a.op({ op: "mv", p: [P.x, 0, P.z], ry: P.h, v: [Math.sin(P.h) * 26, Math.cos(P.h) * 26], f: 64 });
      env2.sk.tick();
    }
    assert.ok(a.all("snap").length > 50, `${a.all("snap").length} moves put back`);
    assert.equal(a.last("race").race.racers[0].result, undefined);
    // (across the middle and back, as far as a skater may go in a move: the laps don't count, so it never gets home)
    for (let t = 0; t < 600; t++) {
      env2.clock.advance(100);
      const q = rink.at(rink.line + (t % 40 < 20 ? 1 : rink.len / 2 + 1), -rink.w - 1 - (t % 20) * 1.5, P);
      a.op({ op: "mv", p: [q.x, 0, q.z], ry: 0, v: [0, 5], f: 0 });
      env2.sk.tick();
    }
    assert.equal(a.last("race").race.racers[0].result, undefined);
    assert.equal(a.last("race").race.racers[0].lap, 1);
  } finally {
    env2.st?.close();
  }
});

test("curling: a party is two sides of four, computer players in every place left; the server plays every stone, takes only the thrower's word and its side's brooms, and the side nearest the button scores", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2);
    a.op({ op: "new", course: "curling", npcs: 0, level: "hard" }); // (no NPCs asked for: the sides are four all the same)
    b.op({ op: "join", code: a.last("room").room.code });
    a.op({ op: "ready", ready: true });
    b.op({ op: "ready", ready: true });
    go(env);
    env.wait(200);
    const seatA = a.last("seat").seat, seatB = b.last("seat").seat, race = () => a.last("race").race, cur = () => race().curl, side = (id) => race().racers.find((r) => r.id === id).slot % 2;
    assert.deepEqual([race().racers.length, race().racers.filter((r) => r.npc).length, race().racers.filter((r) => r.slot % 2 === 0).length], [8, 6, 4]);
    assert.notEqual(side(seatA), side(seatB), "the first two of a party play each other");
    assert.deepEqual([cur().by, cur().next, cur().n, cur().of, cur().phase, cur().stones.length, cur().end], [seatA, seatB, 0, 16, "aim", 0, [null, 0]]);
    // a move changes nothing (everyone stands where the server has them); b can't throw a's stone, nor sweep it
    a.op({ op: "mv", p: [0, 0, 30], ry: 0, v: [0, 9], f: 0 });
    b.op({ op: "throw", aim: 0, v: 5, turn: 1 });
    env.wait(300);
    assert.equal(cur().phase, "aim");
    assert.equal(a.all("snap").length, 0);
    // a's stone, for the button
    a.op({ op: "throw", aim: 1.06, v: TEE_WEIGHT, turn: 1 });
    env.wait(300);
    assert.deepEqual([cur().phase, cur().by, cur().thrown[2]], ["deliver", seatA, 1]);
    env.wait(SHEET.deliverMs + 400);
    assert.equal(cur().phase, "slide", "the pages are told the moment it is let go");
    b.op({ op: "sweep", on: true });
    env.wait(300);
    assert.equal(a.last("stones").sweep, false, "the other side never sweeps it");
    a.op({ op: "sweep", on: true });
    env.wait(300);
    assert.equal(a.last("stones").sweep, true);
    a.op({ op: "sweep", on: false });
    assert.ok(a.last("stones").rows.length === 1 && a.last("stones").rows[0][1] === side(seatA) && a.last("stones").rows[0][3] > SHEET.hog);
    // to rest: their side is ahead by it; then b's turn: its clock runs out and a plain stone is thrown for it
    for (let k = 0; k < 300 && cur().by === seatA; k++) env.wait(100);
    assert.deepEqual([cur().by, cur().n, cur().stones.length, cur().end], [seatB, 1, 1, [side(seatA), 1]]);
    const first = cur().stones[0];
    // (thrown for the button; a hand is never quite exact, so: in the house, within a hand's error of it)
    assert.ok(Math.hypot(first[2], first[3] - SHEET.tee) < 1.1, JSON.stringify(first));
    assert.deepEqual(race().racers.map((r) => r.score), [1, 1, 1, 1, 0, 0, 0, 0], "the whole side has the point, and stands first");
    assert.deepEqual(race().racers.map((r) => r.place), [1, 1, 1, 1, 2, 2, 2, 2]);
    env.wait(SHEET.aimMs + 300);
    assert.deepEqual([cur().phase === "aim", cur().by], [false, seatB]);
    for (let k = 0; k < 400 && cur().by !== seatA; k++) env.wait(100);
    // a's second: heavy and wide, clamped to the heaviest there is
    a.op({ op: "throw", aim: -1.2, v: 999, turn: -1 });
    env.wait(300);
    assert.ok(Math.abs(Math.hypot(cur().thrown[0], cur().thrown[1]) / SHEET.v[1] - 1) <= SHEET.hand.v + 0.003, "the heaviest there is, give or take a hand");
    // b leaves: a computer player takes their place (still four a side), and a computer player throws their side's next
    b.op({ op: "leave" });
    for (let k = 0; k < 300 && cur().by === seatA; k++) env.wait(100);
    assert.ok(cur().by < 0, String(cur().by));
    assert.equal(race().racers.filter((r) => r.slot % 2 === 1 && r.result?.dnf == null).length, 4);
    for (let k = 0; k < 4000 && !a.last("over"); k++) env.wait(100);
    const over = a.last("over").last, rowA = over.rows.find((r) => r.id === seatA), scored = over.rows.filter((r) => r.result.score > 0);
    assert.deepEqual([over.event, over.rows.length, over.rows.at(-1).id, over.rows.at(-1).result.dnf], ["park", 9, seatB, "left"]);
    assert.ok(over.curl.side === null ? scored.length === 0 && over.winner === null : scored.length === 4 && scored.every((r) => r.place === 1 && r.result.side === over.curl.side && r.result.score === over.curl.n) && over.winner === over.rows[0].id, JSON.stringify(over.curl));
    assert.ok(rowA.result.ms > 100_000 && rowA.result.side === 0);
    if (rowA.result.cm != null) assert.equal(rowA.result.best, `${rowA.result.cm} cm from the button`);
    // the Send ID's own nearest stone is kept on the event's board, whoever's side it was
    const kept = env.st.db.prepare("SELECT score FROM skiing_scores WHERE account = 1 AND course = 'curling'").get();
    assert.equal(kept?.score ?? 0, rowA.result.cm == null ? 0 : Math.max(1, Math.round((SHEET.house + SHEET.r) * 100) - rowA.result.cm));
    // a game on your own, never touching a key: seven computer players, and the clock throws all eight of yours
    const c = await env.page(3);
    c.op({ op: "new", course: "curling", npcs: 0, level: "easy" });
    c.op({ op: "ready", ready: true });
    go(env);
    env.wait(SHEET.aimMs + SHEET.deliverMs + 300);
    assert.equal(c.last("race").race.curl.phase, "slide", "the clock threw their first stone");
    for (let k = 0; k < 5000 && !c.last("over"); k++) env.wait(100);
    assert.equal(c.last("over").last.rows.length, 8);
  } finally {
    env.st?.close();
  }
});

test("park: a page that says more than it did gets what its moves bear out, and a race takes no tricks", async () => {
  const env = setup();
  try {
    const a = await env.page(1), K = courseOf("bigair");
    a.op({ op: "new", course: "bigair", npcs: 0 });
    a.op({ op: "ready", ready: true });
    go(env);
    // an easy rider's airs, each claimed as a triple cork 1800 held for five seconds
    const A = ridePark(env, a, K, { level: "easy", seed: 5, lie: { air: 9, spin: 1800, flip: 1080, grab: 5, height: 40 } });
    assert.ok(A.own.length >= 1 && A.said.length === A.own.length);
    const honest = Math.max(...A.own.map((t) => t.pts));
    for (const [i, w] of A.said.entries()) {
      assert.ok(w.pts <= honest * 1.3 + 150, `claim ${i}: ${w.pts} for a trick its own skis scored ${A.own[i].pts}`);
      assert.doesNotMatch(w.label ?? "", /Triple|1800|1620|1440/, `claim ${i}: ${w.label}`);
    }
    // sitting still and claiming airs: nothing
    const b = await env.page(2);
    b.op({ op: "new", course: "bigair", npcs: 0 });
    b.op({ op: "ready", ready: true });
    go(env);
    const slot = K.slots[b.last("race").race.racers[0].slot];
    for (let k = 0; k < 12; k++) {
      env.clock.advance(400);
      b.op({ op: "mv", p: [slot.x, K.heightAt(slot.x, 2 + k), 2 + k], ry: 0, v: [0, 2], f: 0 });
      b.op({ op: "trick", air: 3, spin: 720, flip: 360, grab: 1, height: 9, clean: true });
    }
    assert.ok(b.all("trick").every((w) => !w.ok && w.pts === 0 && w.score === 0), JSON.stringify(b.all("trick")));
    assert.equal(b.last("race").race.racers[0].score, 0);
    // in a race (gates against the clock) a trick is not an op that does anything
    const c = await env.page(3);
    c.op({ op: "new", course: "bunny", npcs: 0 });
    c.op({ op: "ready", ready: true });
    go(env);
    ski(env, c, courseOf("bunny"), 0, 60, 20);
    c.op({ op: "trick", air: 3, spin: 720, clean: true });
    assert.equal(c.all("trick").length, 0);
  } finally {
    env.st?.close();
  }
});

test("skiing: each member carries the look of the Sendling they chose and their ski gear, cleaned; a guest no look", async () => {
  const env = setup({ looksOf: async (a) => (a === 1 ? { tokenId: "7", colors: { primary: "#00c805" } } : null) });
  try {
    const a = await env.page(1), g = await env.page(0);
    a.op({ op: "new", course: "bunny", gear: { ...defaultGear({}), ride: "board", junk: "x".repeat(50), skis: { style: "nope" } } });
    const { code } = a.last("seat");
    g.op({ op: "join", code, gear: { huge: "x".repeat(5000) } });
    await new Promise((r) => setTimeout(r, 5));
    const room = g.last("room").room;
    assert.equal(room.members[0].sendling.tokenId, "7");
    assert.equal(room.members[0].gear.ride, "board");
    assert.equal(room.members[0].gear.junk, undefined, "only what resort.js cleanGear keeps");
    assert.equal(room.members[1].sendling, undefined);
    assert.equal(room.members[1].gear, null, "gear too big is dropped: the plain set");
    // gear changes in the room, not on the hill
    g.op({ op: "gear", gear: defaultGear({}) });
    assert.equal(a.last("room").room.members[1].gear.ride, "ski");
    a.op({ op: "ready", ready: true });
    g.op({ op: "ready", ready: true });
    g.op({ op: "gear", gear: { ...defaultGear({}), ride: "board" } });
    assert.match(g.says().at(-1), /after the race/);
  } finally {
    env.st?.close();
  }
});

test("skiing: guests' parties hold only their share of the rooms; a new one takes the place of the quietest; a Send ID's party always gets a room", async () => {
  assert.deepEqual([SKIING.rooms, SKIING.guestRooms, SKIING.guestQuietMs, SKIING.max], [300, 90, 60_000, 8]);
  const keep = { rooms: SKIING.rooms, guestRooms: SKIING.guestRooms };
  Object.assign(SKIING, { rooms: 4, guestRooms: 2 });
  const env = setup();
  try {
    const g1 = await env.page(0), g2 = await env.page(0), g3 = await env.page(0);
    g1.op({ op: "new", course: "bunny" });
    env.clock.advance(1000);
    g2.op({ op: "new", course: "bunny" });
    assert.ok(g1.last("seat").code && g2.last("seat").code);
    g3.op({ op: "new", course: "bunny" });
    assert.match(g3.says().at(-1), /full for guests.*sign up \(free\)/);
    assert.equal(env.sk.rooms.size, 2);
    const a = await env.page(1), b = await env.page(2), c = await env.page(3);
    a.op({ op: "new", course: "bunny" });
    b.op({ op: "new", course: "bunny" });
    assert.equal(env.sk.rooms.size, 4);
    // every room is taken: a Send ID's party takes the quietest guest party's room
    env.clock.advance(1000);
    g1.op({ op: "ready", ready: true });
    c.op({ op: "new", course: "bunny" });
    assert.ok(c.last("seat")?.code);
    assert.equal(g2.last("room").room, null);
    assert.match(g2.says().at(-1), /made room for a signed-in player/);
    // a minute on: a new guest party takes the place of a guest party gone quiet
    c.op({ op: "leave" });
    g2.op({ op: "new", course: "bunny" });
    env.clock.advance(61_000);
    g2.op({ op: "ready", ready: false });
    g3.op({ op: "new", course: "bunny" });
    assert.ok(g3.last("room").room, "the new guest party opened");
    assert.equal(g1.last("room").room, null);
    assert.match(g1.says().at(-1), /sat quiet while Send Skiing was full/);
  } finally {
    Object.assign(SKIING, keep);
    env.st?.close();
  }
});

test("skiing: wrong codes are counted (ten in ten minutes, then the page waits), and a flood of frames is cut off unread", async () => {
  const env = setup();
  try {
    const host = await env.page(1), guesser = await env.page(0), friend = await env.page(2);
    host.op({ op: "new", course: "bunny" });
    const { code } = host.last("seat");
    const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    for (let i = 0; i < 10; i++) {
      env.clock.advance(200);
      guesser.op({ op: "join", code: "QZQZ" + L[i] + L[(i * 5) % 24] });
      assert.match(guesser.says().at(-1), /^No party has the code/, `miss ${i + 1}`);
    }
    env.clock.advance(200);
    guesser.op({ op: "join", code });
    assert.match(guesser.says().at(-1), /^Too many wrong codes/);
    friend.op({ op: "join", code });
    assert.equal(friend.last("seat").code, code, "nobody else is slowed");
    env.clock.advance(10 * 60_000 + 1000);
    guesser.op({ op: "join", code });
    assert.equal(guesser.last("seat")?.code, code, "ten minutes on, the count has ended");
    const flooder = await env.page(0);
    let n = 0;
    const frame = { toString: () => (n++, JSON.stringify({ op: "mv" })) };
    for (let i = 0; i < 600; i++) flooder.ws.emit("message", frame);
    assert.equal(n, 600);
    for (let i = 0; i < 30; i++) flooder.ws.emit("message", frame);
    assert.equal(n, 600, "dropped before they were read");
    assert.equal(flooder.ws.closed?.code, 1008);
  } finally {
    env.st?.close();
  }
});

test("skiing: the host locks the party: nobody new races or watches, a kept seat still comes back, and the lock passes with the host", async () => {
  const env = setup();
  try {
    const a = await env.page(1), b = await env.page(2), c = await env.page(3);
    a.op({ op: "new", course: "bunny" });
    const { code } = a.last("seat");
    b.op({ op: "join", code });
    const { seat: sb, token } = b.last("seat");
    b.op({ op: "lock", on: true });
    assert.match(b.says().at(-1), /host locks/);
    a.op({ op: "lock", on: true });
    assert.equal(a.last("room").room.locked, true);
    c.op({ op: "join", code });
    assert.equal(c.says().at(-1), PARTY_LOCKED);
    assert.equal(c.last("seat"), undefined);
    b.ws.close();
    const b2 = await env.page(0);
    b2.op({ op: "join", code, seat: sb, token });
    assert.equal(b2.last("seat")?.seat, sb, "a kept seat opens a locked party");
    a.op({ op: "leave" });
    assert.equal(b2.last("room").room.host, sb);
    assert.equal(b2.last("room").room.locked, true, "the lock is the party's");
    b2.op({ op: "lock", on: false });
    c.op({ op: "join", code });
    assert.equal(c.last("seat").code, code);
  } finally {
    env.st?.close();
  }
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["skiingGuests"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});

// --- the air camera: a trick is always in the middle of the picture -------------------------------------------------------
test("skiing camera: in the air it looks at you (your middle is the picture's middle), eased in at the take-off and out at the landing", () => {
  // the blend: most of the way in a fifth of a second, all the way inside half a second, and it holds there
  let k = 0, t = 0;
  const seen = [];
  for (; t < 0.5; t += 1 / 60) seen.push((k = airBlend(k, true, 1 / 60)));
  assert.ok(seen[11] > 0.9, `0.2 s after the take-off the look is ${seen[11].toFixed(2)} of the way on to you`);
  assert.equal(k, 1, "half a second in, dead on");
  assert.ok(seen.every((v, i) => i === 0 || v >= seen[i - 1]), "it only ever moves on to you while you fly");
  for (let i = 0; i < 600; i++) assert.equal((k = airBlend(k, true, 1 / 60)), 1, "a long air holds you there");
  // the landing: back down the hill, gently (still part-way after a quarter second), all the way back inside two
  const down = [];
  for (t = 0; t < 2; t += 1 / 60) down.push((k = airBlend(k, false, 1 / 60)));
  assert.ok(down[14] > 0.3 && down[14] < 0.5, `a quarter second after the landing: ${down[14].toFixed(2)}`);
  assert.equal(k, 0);
  assert.ok(down.every((v, i) => i === 0 || v <= down[i - 1]));
  // a stalled frame, or none at all, never overshoots
  assert.ok(airBlend(0.4, true, 5) <= 1 && airBlend(0.4, false, 5) >= 0);
  assert.equal(airBlend(0.4, true, 0), 0.4);
  assert.ok(AIR_CAM.in > AIR_CAM.out * 2, "on to you fast, off you slowly");

  // the look: on the snow the point down the hill, untouched; in the air your middle, wherever that point was
  const look = { x: 3, y: 41.6, z: 212 }, out = {};
  assert.deepEqual({ ...airLook(out, look, { x: 0, y: 40, z: 200 }, 0) }, look);
  assert.deepEqual({ ...airLook(out, look, { x: 1, y: 52, z: 204 }, 1) }, { x: 1, y: 52 + AIR_CAM.mid, z: 204 });
  // a big air, frame by frame: you climb 9 m off the lip and come down again while the old look point stays by the snow.
  // The angle between where the camera points and where you are: nothing with the air camera, a long way off without it.
  const off = (cam, at, you) => {
    const a = [at.x - cam.x, at.y - cam.y, at.z - cam.z], b = [you.x - cam.x, you.y + AIR_CAM.mid - cam.y, you.z - cam.z];
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    return (Math.acos(Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b)))) * 180) / Math.PI;
  };
  let worstOld = 0, worstNew = 0;
  const cam = { x: 0, y: 0, z: 0 };
  for (let i = 0; i <= 120; i++) {
    const s = i / 60, you = { x: Math.sin(s) * 0.8, y: 40 + 13.3 * s - 4.9 * s * s * 2, z: 200 + 16 * s };
    // (the page's camera trails behind and above you, late by its own easing; the look point down the hill is held to the snow)
    Object.assign(cam, { x: you.x * 0.6, y: Math.max(you.y - 1.6, 41) + 2.6, z: you.z - 8.2 });
    const ground = { x: you.x, y: 41.6, z: you.z + 9.5 };
    worstOld = Math.max(worstOld, off(cam, ground, you));
    worstNew = Math.max(worstNew, off(cam, airLook(out, ground, you, 1), you));
  }
  assert.ok(worstNew < 1e-4, `in the air you are the middle of the picture (off by ${worstNew}°)`);
  assert.ok(worstOld > 25, `(the look down the hill alone put you ${worstOld.toFixed(0)}° off it: half the picture's height is about 32°)`);

  // the turn: in the air with no speed over the ground the camera holds its side of you (your heading is the trick's spin)
  assert.equal(airTurns(true, 1.2), false);
  assert.equal(airTurns(true, AIR_CAM.slow), true);
  assert.equal(airTurns(false, 0), true);

  // the page: every third-person view goes through it (your own eyes have no you to centre), for you and for whoever you watch
  const main = fs.readFileSync(new URL("../../public/js/skiing/main.js", import.meta.url), "utf8");
  assert.match(main, /camAir = first \? 0 : camSet \? airBlend\(camAir, Boolean\(p\.air\), dt\) : p\.air \? 1 : 0;/);
  assert.match(main, /camera\.lookAt\(camAir > 0 \? airLook\(camSee, camLook, p, camAir\) : camLook\);/);
  assert.match(main, /const dy = airTurns\(p\.air, p\.speed\) \?/);
  assert.match(main, /follow = \{ x: s\.x, y: mePose\.y, z: s\.z, yaw: Math\.atan2\(s\.vx, s\.vz\), speed, heading: s\.heading, air: air \|\| Boolean\(s\.rail\) \};/, "(a rail is part of the trick)");
  assert.match(main, /speed: Math\.hypot\(a\.vx, a\.vz\), air: Boolean\(a\.f & 33\) \};/);
  assert.match(main, /const air = !s\.onSnow && !s\.rail && s\.air > 0\.12,/, "(in the air: off the snow and off a rail for more than a bump's worth)");
});
