// The Sendy Ski Resort (public/js/meta/ski/resort.js, ride.js; game/meta/ski.mjs): the mountains as ground, the
// trails' grades by difficulty, the features, skiing's physics and its tricks, the gear's rules, and the server's
// half: gear on the card, the Send Cup timed from kept moves (gates, penalties, heats, false starts) and tricks
// scored only as far as the kept moves bear them out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOARD_ANIM, cleanGear, skiAirCode, skiNitroCode, COURSE, FIELD, defaultGear, fallIn, DECK_GATE, deckGates, GONDOLA_ANIM, GONDOLAS, gondolaRope, overTrack, SKY_PORT, skyPortOf, summitDock, TRACK_CLEAR, GEAR, KICKERS, KINDS, LIFT, liftRideTime, LODGE, mountainsOf, PARK, PIPE_HALF, PIPE_WALL, RAIL_PROFILES, RESORT, SKI_ANIM, SNOWFALL, snowfallAt, sealPatch, snowSurface, TRICK, trickScore } from "../../public/js/meta/ski/resort.js";
import { createRide, SKI } from "../../public/js/meta/ski/ride.js";
import { HUT } from "../../public/js/meta/ski/houses.js";
import { BASE, clampToRing, GROW, LAYERS, layerGrid, layerHeight, polarAt, RING, rowRadius, SHORE } from "../../public/js/meta/terrain.js";
const grown = (r) => SHORE + (r - SHORE) * GROW; // (a radius as the ring was first laid out, grown: terrain.js)
import { EDGE, edgeOf, holdLine, holdTop, inBoundsAt } from "../../public/js/meta/edge.js";
import { loadSky } from "../rings.mjs";
import { createSki, HEAT, skiRoute, SKI_REGION } from "../ski.mjs";
import { ANIMS, createWorld } from "../world.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const STEP = 1000 / 15;

/** Skis a trail from its top with a simple racer (steering for a point ahead on the line `l`), returns what happened. */
function skiDown(id, { l = 0, fwd = 0, from = 2, until = null, input = null, maxT = 90, on = null } = {}) {
  const heightAt = on?.ground ?? M.heightAt; // `on`: the ground as a quality tier draws it (drawnWorld), not the maths
  const ride = createRide({ heightAt, normalAt: on?.normal ?? M.normalAt, railAt: M.railAt });
  const T = M.byId.get(id);
  const p0 = M.along(id, from, l);
  ride.place(p0.x, heightAt(p0.x, p0.z), p0.z, Math.atan2(p0.dx, p0.dz), 4);
  const out = { top: 0, tricks: [], crashes: [], t: 0, offTrail: 0, end: null, maxH: 0 };
  for (; out.t < maxT; out.t += 1 / 60) {
    const s = ride.s;
    const info = M.trailAt(s.x, s.z);
    let steer = 0;
    if (info.trail?.id === id) {
      if (info.s > (until ?? T.len - 3)) break;
      const tgt = M.along(id, Math.min(T.len, info.s + 15), l);
      const want = Math.atan2(tgt.x - s.x, tgt.z - s.z);
      steer = Math.max(-1, Math.min(1, -Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading)) * 2));
    } else out.offTrail++;
    const inp = { steer: s.onSnow ? steer : 0, fwd, jump: false, grab: false, ...(input ? input(ride, info) : {}) };
    for (const e of ride.step(1 / 60, inp)) {
      if (e.type === "land" && e.trick) out.tricks.push(e.trick);
      if (e.type === "crash") out.crashes.push(e.why);
    }
    out.top = Math.max(out.top, Math.hypot(s.vx, s.vz));
    out.maxH = Math.max(out.maxH, s.y - heightAt(s.x, s.z));
  }
  out.end = { ...ride.s };
  return out;
}

test("mountains: every range is ground under the ring's cap; the ski field round the areas, the ranges past it; the resort stands where the near range rose, its plaza over the sea", () => {
  const [cx, cz] = M.center;
  assert.deepEqual(M.center, [(SKY.doc.bounds[0] + SKY.doc.bounds[2]) / 2, (SKY.doc.bounds[1] + SKY.doc.bounds[3]) / 2]);
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 36)
    for (const r of [700, 900, 1300, 2000, 2500]) {
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const h = M.heightAt(x, z);
      assert.ok(h < RING.cap && h < EDGE.top - 40, `the ground at ${r} m, ${Math.round((a * 180) / Math.PI)}° stays under the ring's cap`);
      // away from the areas: the ski field this side of its crest (and melting past it), the ranges exactly past that
      if (M.mask(x, z) === 0) assert.equal(h, r - M.crestAt(a).r >= FIELD.blend ? Math.max(...LAYERS.map((L) => layerHeight(L, x, z, cx, cz))) : M.rangesAt(x, z));
    }
  // somewhere on each range stands well out of the sea (a mountain you can stand on)
  for (const L of LAYERS) {
    let best = -Infinity;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 90) best = Math.max(best, M.heightAt(cx + Math.cos(a) * (L.R0 + L.R1) / 2, cz + Math.sin(a) * (L.R0 + L.R1) / 2));
    assert.ok(best > 60, `${L.id} has peaks to stand on (${best.toFixed(0)} m)`);
  }
  for (const k of ["lodge", "arrive", "gondola", "board"]) {
    assert.ok(Math.abs(M.plaza[k].y - RESORT.base) < 0.3, `${k} on the flat plaza`);
    assert.ok(M.inPlaza(M.plaza[k].x, M.plaza[k].z));
  }
  assert.ok(M.onMountains(M.plaza.lodge.x, M.plaza.lodge.z));
  assert.ok(!M.onMountains(0, 0), "Send Town isn't a mountain");
});

test("trails: each difficulty's grade is in its band (green gentle, blue, black, double black steep), every one reaches the plaza or the runout", () => {
  // (a park's steepest: the Send X Park's big-air landings, dug steep below the slope, as a real big air's are)
  const band = { green: [0.1, 0.24, 0.3], blue: [0.18, 0.42, 0.55], race: [0.28, 0.4, 0.45], park: [0.2, 0.32, 0.8], pipe: [0.2, 0.38, 0.6], flow: [0.12, 0.3, 0.8], jumps: [0.15, 0.32, 99], dh: [0.25, 0.6, 99], black: [0.42, 0.6, 0.75], double: [0.58, 0.8, 1], cliffs: [0.5, 0.8, 99], chutes: [0.6, 0.9, 99] };
  for (const T of M.trails) {
    assert.ok(KINDS[T.kind], `${T.id}'s kind is marked`);
    const top = M.along(T.id, 0), bot = M.along(T.id, T.len);
    const avg = (M.heightAt(top.x, top.z) - M.heightAt(bot.x, bot.z)) / T.len;
    const [lo, hi, steepest] = band[T.kind];
    assert.ok(avg >= lo && avg <= hi, `${T.id} (${T.kind}) averages ${avg.toFixed(2)}, wants ${lo}–${hi}`);
    let max = 0, prev = null;
    for (let s = 0; s <= T.len; s += 4) {
      const p = M.along(T.id, s);
      const h = M.heightAt(p.x, p.z);
      if (prev != null) max = Math.max(max, (prev - h) / 4);
      prev = h;
    }
    assert.ok(max <= steepest, `${T.id}'s steepest 4 m (${max.toFixed(2)}) is within ${steepest}`);
    assert.ok(M.heightAt(bot.x, bot.z) < 80 * GROW, `${T.id} comes down to the plaza or the runout`);
  }
  // the cliffs have real drops; the chutes are narrow slots between rock fins
  const drop = M.byId.get("the-drop");
  for (const [s, S] of drop.cliffs) {
    const a = M.along("the-drop", s - 1.5), b = M.along("the-drop", s + 1.5);
    assert.ok(M.heightAt(a.x, a.z) - M.heightAt(b.x, b.z) > S * 0.85, `a ${S} m cliff at ${s} m`);
  }
  const ch = M.byId.get("glitch-chutes");
  const mid = M.along("glitch-chutes", ch.len / 2, 0), fin = M.along("glitch-chutes", ch.len / 2, 11);
  assert.ok(M.heightAt(fin.x, fin.z) - M.heightAt(mid.x, mid.z) > 5, "rock fins stand between the chutes");
  // the trails are clear of trees, the forest is there
  const trees = M.trees();
  assert.ok(trees.length > 800, `a forest (${trees.length} trees)`);
  for (const tr of trees) assert.ok(!M.trailAt(tr.x, tr.z).trail, "no tree on a trail");
});

test("skiing: a run down every groomed trail stays on it, under the speed the world allows; tucking goes faster", () => {
  for (const T of M.trails.filter((t) => ["green", "blue", "race", "black"].includes(t.kind) && t.id !== "lodge-way")) {
    const r = skiDown(T.id);
    assert.equal(r.crashes.length, 0, `${T.id}: no crash`);
    assert.ok(r.offTrail < 30, `${T.id}: stays on the trail`);
    assert.ok(r.top <= SKI.maxSpeed + 0.01, `${T.id}: ${r.top.toFixed(1)} m/s across`);
    assert.ok(r.t < T.len / 9, `${T.id}: down in ${r.t.toFixed(1)} s`);
  }
  const green = skiDown("sendy-street"), black = skiDown("rocket-ridge"), tucked = skiDown("rocket-ridge", { fwd: 1 });
  assert.ok(green.top < black.top, "a green is slower than a black");
  assert.ok(tucked.top > black.top + 3, "a tuck is faster");
});

test("skiing: the park's kickers and the cliffs send you; a spin held in the air lands as a 360, a flip with no air for it crashes", () => {
  const xl = PARK.kickers.find((k) => k[1] === "XL");
  const big = skiDown("send-park", { l: xl[2], until: xl[0] + 70 });
  const air = big.tricks.find((t) => t.air > 1.2);
  assert.ok(air && air.send && air.clean, "the XL kicker is a big, clean send");
  const cliff = skiDown("the-drop", { until: M.byId.get("the-drop").cliffs[1][0] + 40 });
  assert.ok(cliff.tricks.some((t) => t.height > 8 && t.send), `the 11 m cliff is a send: ${JSON.stringify(cliff.tricks.map((t) => [t.height, t.air, t.send]))} ${cliff.crashes} ${cliff.offTrail}`);
  // a 360: hold a steer once you're in the air off the XL kicker, then let go
  const spin = skiDown("send-park", { l: xl[2], until: xl[0] + 70, input: (r) => (!r.s.onSnow && r.s.air > 0.15 && r.s.spinTotal < 330 ? { steer: 1 } : null) });
  const t360 = spin.tricks.find((t) => t.spin >= 300);
  assert.ok(t360, "a spin happened");
  assert.ok(t360.clean && /360/.test(t360.label) && t360.pts > air.pts, `a clean 360 scores more than the straight air (${t360.label} ${t360.pts})`);
  // half a flip and nothing more: a crash
  const flop = skiDown("send-park", { l: xl[2], until: xl[0] + 70, input: (r) => (!r.s.onSnow && r.s.air > 0.3 && r.s.flipTotal < 170 ? { fwd: -1 } : { fwd: 0 }) });
  assert.ok(flop.crashes.length >= 1, "landing on your back is a crash");
});

// --- what's drawn is what you stand on: the meshes as the client builds them (mountains.js, ski/scene.js) -----------------
const drawnCache = new Map();
function drawnWorld(tier) {
  if (drawnCache.has(tier)) return drawnCache.get(tier);
  const [cx, cz] = M.center;
  // the field's mesh (the ground round the areas), the ranges past it (one wholly under it isn't built)
  const F = M.field;
  const layers = [{ L: F.L, at: F.heightAt }, ...LAYERS.filter((L) => L.R1 > F.L.R1 - 25).map((L) => ({ L, at: (x, z) => M.sunk(L, x, z) }))].map(({ L, at }) => {
    const { cols, rows } = layerGrid(L, tier);
    const H = new Float32Array(cols * (rows + 1));
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2;
      for (let r = 0; r <= rows; r++) {
        const R = rowRadius(L, r, rows);
        H[c * (rows + 1) + r] = at(cx + Math.cos(a) * R, cz + Math.sin(a) * R);
      }
    }
    return { L, cols, rows, H };
  });
  const surfaceAt = (x, z) => {
    let h = BASE;
    for (const g of layers) {
      const v = polarAt(g.L, g.cols, g.rows, g.H, x, z, cx, cz);
      if (v != null && v > h) h = v;
    }
    return h;
  };
  // every area's fine snow (the client shows it within 420 m of the area; its coarse one only from further off)
  const snow = new Map();
  const info = { trail: null, s: 0, l: 0, groomed: 0 };
  for (const A of M.areas) {
    // as ski/scene.js builds them: each vertex M.snowVertex (its edge on the field's mesh), each patch sealed to the big grid
    const grids = [];
    for (const { as, ds } of A.snowPlan(tier)) {
      const H = new Float32Array(as.length * ds.length);
      for (let j = 0; j < ds.length; j++) for (let i = 0; i < as.length; i++) H[j * as.length + i] = M.snowVertex(A, as[i], ds[j], ...A.toWorld(as[i], ds[j]), info, tier);
      if (grids.length) sealPatch({ as, ds, H }, grids[0]);
      grids.push({ as, ds, H });
    }
    snow.set(A, snowSurface(grids));
  }
  const snowAt = (x, z) => {
    for (const A of M.areas) {
      const [a, d] = A.toLocal(x, z);
      if (a >= A.snow.a0 && a <= A.snow.a1 && d >= A.snow.d0 && d <= A.snow.d1) return snow.get(A)(a, d);
    }
    return -Infinity;
  };
  const ground = M.groundWith(surfaceAt, (A, a, d) => snow.get(A)(a, d));
  const normal = (x, z, out = [0, 1, 0], e = 0.5) => {
    const hx = ground(x + e, z) - ground(x - e, z), hz = ground(x, z + e) - ground(x, z - e), n = Math.hypot(hx, 2 * e, hz);
    return ((out[0] = -hx / n), (out[1] = (2 * e) / n), (out[2] = -hz / n), out);
  };
  const W = { surfaceAt, snowAt, ground, normal };
  drawnCache.set(tier, W);
  return W;
}

test("the snow has no seams: an area's snow meets the field's mesh at its edge, its patches meet its big grid, with no step (and phones'); beside an area the field rises off it with no wall", () => {
  for (const [tier, edgeMax] of [[3, 0.7], [1, 2]]) {
    const W = drawnWorld(tier);
    // the jump across a line at (a, d) heading (na, nd), past what the slope either side of it accounts for
    const jump = (A, a, d, na, nd) => {
      const g = (k) => W.ground(...A.toWorld(a + na * k, d + nd * k));
      const hm = g(-0.75), h0 = g(-0.25), h1 = g(0.25), hp = g(0.75);
      return Math.abs(h1 - h0) - Math.max(Math.abs(h0 - hm), Math.abs(hp - h1));
    };
    for (const A of M.areas) {
      const b = A.snow;
      for (let a = b.a0; a <= b.a1; a += 3) assert.ok(jump(A, a, b.d1, 0, 1) < edgeMax, `${A.id}: no step at its snow's top edge (a ${a.toFixed(0)}, tier ${tier})`);
      for (let d = b.d0 + 60; d <= b.d1; d += 3)
        for (const [a, na] of [[b.a0, -1], [b.a1, 1]]) assert.ok(jump(A, a, d, na, 0) < edgeMax, `${A.id}: no step at its snow's side (d ${d.toFixed(0)}, tier ${tier})`);
      const [, ...patches] = A.snowPlan(tier);
      for (const p of patches) {
        const [a0, a1, d0, d1] = [p.as[0], p.as.at(-1), p.ds[0], p.ds.at(-1)];
        for (let a = a0; a <= a1; a += 1.1) for (const [d, nd] of [[d0, -1], [d1, 1]]) assert.ok(jump(A, a, d, 0, nd) < 0.7, `${A.id}: no slit round a patch (a ${a.toFixed(1)}, d ${d}, tier ${tier})`);
        for (let d = d0; d <= d1; d += 1.1) for (const [a, na] of [[a0, -1], [a1, 1]]) assert.ok(jump(A, a, d, na, 0) < 0.7, `${A.id}: no slit round a patch (a ${a}, d ${d.toFixed(1)}, tier ${tier})`);
      }
    }
  }
  // out from an area's sides (from its plaza up to below its crest, this side of the world's edge) no wall stands (they stood 70–80° once, a trench at
  // their foot): the field rises off it as its own slopes do (a mountain's flank may go grey, as rock does past 55°)
  const W = drawnWorld(3), E = edgeOf(...M.center);
  for (const A of M.areas)
    for (let d = A.spec.plaza[1]; d <= A.spec.ridge - 100; d += 20)
      for (const s of [-1, 1]) {
        const edge = s < 0 ? A.spec.a0 : A.spec.a1;
        for (let k = 0; k <= A.spec.blend + 60; k += 2) {
          const a = edge + s * k, rise = W.ground(...A.toWorld(a + s * 2, d)) - W.ground(...A.toWorld(a, d));
          if (!E.inside(...A.toWorld(a + s * 2, d))) break; // (past the world's edge: no one rides there)
          assert.ok(Math.atan(rise / 2) < (60 * Math.PI) / 180, `${A.id}: no wall beside it (d ${d}, ${k} m out: ${((Math.atan(rise / 2) * 180) / Math.PI).toFixed(0)}°)`);
        }
      }
});

test("ground: what's drawn is what you stand on (every tier); off the noise by metres round the areas; no rock through a trail; snow covers every area", () => {
  const [cx, cz] = M.center;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const tier of [3, 1]) {
    const W = drawnWorld(tier);
    let off = 0;
    for (let n = 0; n < 20000; n++) {
      const L = LAYERS[n % LAYERS.length], ang = rnd() * Math.PI * 2, R = L.R0 + rnd() * (L.R1 - L.R0);
      const x = cx + Math.cos(ang) * R, z = cz + Math.sin(ang) * R;
      const drawn = Math.max(W.surfaceAt(x, z), W.snowAt(x, z));
      assert.equal(W.ground(x, z), drawn);
      off = Math.max(off, Math.abs(drawn - M.heightAt(x, z)));
    }
    assert.ok(off > 3, `the meshes are coarser than the noise (${off.toFixed(1)} m at worst): why the ground is what's drawn`);
    // every trail of every area, edge to edge: snow on top (no rock through it), the drawn snow close to the maths
    let worst = 0, where = "";
    for (const T of M.trails)
      for (let s = 0; s < T.len; s += 0.37)
        for (const l of [-T.w / 2 + 0.5, -T.w / 4, -3.1, 0, 2.3, T.w / 4, T.w / 2 - 0.5]) {
          const p = M.along(T.id, s, l), sn = W.snowAt(p.x, p.z);
          assert.ok(W.surfaceAt(p.x, p.z) < sn - 0.5, `${T.id} at ${s.toFixed(1)}, ${l}: the rock stays under the snow (tier ${tier})`);
          const e = Math.abs(sn - M.heightAt(p.x, p.z));
          if (e > worst) (worst = e), (where = `${T.id} s ${s.toFixed(1)} l ${l}`);
        }
    assert.ok(worst < (tier === 3 ? 0.65 : tier === 2 ? 0.85 : 1.5), // (phones: a coarser mesh on faces three times the height; what's drawn is the ground)
      `tier ${tier}: the trails' snow is ${worst.toFixed(2)} m off its maths at worst (${where}): the patches hold the features`);
    // the snow covers each area's whole box (no hole between its big grid and a patch)
    for (const A of M.areas)
      for (let n = 0; n < 1500; n++) {
        const a = A.snow.a0 + rnd() * (A.snow.a1 - A.snow.a0), d = A.snow.d0 + rnd() * (A.snow.d1 - A.snow.d0);
        assert.ok(W.snowAt(...A.toWorld(a, d)) > -Infinity, `${A.id}: snow at ${a.toFixed(1)}, ${d.toFixed(1)}`);
      }
  }
  // the patches sit inside their area's big grid, on its lines, and never on each other
  for (const A of M.areas) {
    const [big, ...patches] = A.snowPlan(3);
    for (const p of patches) {
      assert.ok(big.as.includes(p.as[0]) && big.as.includes(p.as.at(-1)) && big.ds.includes(p.ds[0]) && big.ds.includes(p.ds.at(-1)), `${A.id}: a patch's edges are the big grid's lines`);
      for (const q of patches) if (q !== p) assert.ok(p.as.at(-1) <= q.as[0] || q.as.at(-1) <= p.as[0] || p.ds.at(-1) <= q.ds[0] || q.ds.at(-1) <= p.ds[0], `${A.id}: patches apart`);
    }
  }
});

test("skiing on what's drawn (top and phone tiers): every area's groomed trails ride clean; the parks' big kickers and the cliffs send; no crash loops in moguls or chutes", () => {
  for (const tier of [3, 1]) {
    const on = drawnWorld(tier);
    for (const T of M.trails.filter((t) => ["green", "blue", "race", "black"].includes(t.kind) && t.id !== "lodge-way")) {
      const r = skiDown(T.id, { on });
      assert.equal(r.crashes.length, 0, `tier ${tier} ${T.id}: no crash (${r.crashes})`);
      assert.ok(r.offTrail < 30 && r.t < T.len / 9, `tier ${tier} ${T.id}: stays on it, down in ${r.t.toFixed(1)} s`);
    }
    for (const T of M.trails.filter((t) => t.kickers)) {
      const k = [...T.kickers].sort((a, b) => KICKERS[b[1]].H - KICKERS[a[1]].H)[0];
      // straight at it as it comes, or tucked for more speed: one of them is a clean landing
      const runs = [0, 1].map((fwd) => skiDown(T.id, { l: k[2], until: k[0] + 70, on, fwd }));
      assert.ok(runs.some((r) => r.tricks.some((t) => t.air > 0.6 && t.clean)), `tier ${tier} ${T.id}: its ${k[1]} kicker sends you, clean (${JSON.stringify(runs.map((r) => r.tricks.map((t) => [t.air, t.clean])))})`);
    }
    for (const T of M.trails.filter((t) => t.cliffs)) {
      const tallest = Math.max(...T.cliffs.map((c) => c[1]));
      const r = skiDown(T.id, { until: T.cliffs.find((c) => c[1] === tallest)[0] + 40, on });
      assert.ok(r.tricks.some((t) => t.height > tallest * 0.7 && t.send), `tier ${tier} ${T.id}: its ${tallest} m cliff is a send`);
    }
    for (const T of M.trails.filter((t) => t.moguls || t.chutes)) {
      const r = skiDown(T.id, { on, maxT: 60 });
      assert.ok(r.crashes.length <= 2, `tier ${tier} ${T.id}: ${r.crashes.length} crashes`);
    }
  }
});

test("getting there: every area's warps, lift ends and plaza spots are on the drawn snow, over the sea, clear of trees, towers, the lodge and the huts; a tree is one crash, not a loop", () => {
  const C = M.course;
  const spots = [["send-summit: the Send Cup start", M.along(C.trail, C.start.s - 4)]];
  for (const A of M.areas) {
    for (const [k, p] of Object.entries(A.spots)) if (k !== "lodge" && k !== "hut") spots.push([`${A.id}: ${k}`, p]);
    for (const T of A.trails) spots.push([`${T.id} top`, M.along(T.id, 22)]);
    for (const L of A.lifts) spots.push([`${L.id} board`, L.board], [`${L.id} drop`, L.drop]);
  }
  const trees = M.trees(), N = [0, 1, 0];
  const buildings = M.areas.map((A) => (A.lodge ? [A.spots.lodge, 14.5] : [A.spots.hut, Math.hypot(HUT.W, HUT.D) / 2 + 0.3]));
  for (const tier of [3, 1]) {
    const W = drawnWorld(tier);
    for (const [name, p] of spots) {
      const g = W.ground(p.x, p.z);
      assert.ok(g > 0.5, `${name}: on the snow over the sea (${g.toFixed(1)} m, tier ${tier})`);
      assert.ok(W.surfaceAt(p.x, p.z) < g - 0.5, `${name}: no rock over the snow there`);
      W.normal(p.x, p.z, N, 0.6);
      assert.ok(N[1] > 0.6, `${name}: a slope you can stand on (${N[1].toFixed(2)})`);
      for (const tr of trees) assert.ok(Math.hypot(tr.x - p.x, tr.z - p.z) > 0.45 * tr.s + 0.6, `${name}: clear of a tree`);
      for (const L of M.lifts)
        for (const [i, q] of L.path.entries())
          if (q.tower || i === 0 || i === L.path.length - 1) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > (q.tower ? 0.5 : 0.7) + 0.6, `${name}: clear of ${L.id}'s ${q.tower ? "tower" : "station"}`);
      for (const [b, r] of buildings) assert.ok(Math.hypot(b.x - p.x, b.z - p.z) > r, `${name}: outside the lodge and the huts`);
    }
  }
  // no lift tower or station stands on a trail
  for (const L of M.lifts) for (const q of L.path) assert.equal(M.trailAt(q.x, q.z).trail, null, `${L.id}: its towers and stations stand off the trails`);
  // straight down a slope into a big trunk: one crash, and getting up isn't another (it was: you fell inside it)
  const n = Math.hypot(0.3, 1);
  const ride = createRide({ heightAt: (x, z) => -0.3 * z, normalAt: (x, z, o) => ((o[0] = 0), (o[1] = 1 / n), (o[2] = 0.3 / n), o), treeAt: (x, z) => Math.hypot(x, z - 3) < 0.65 });
  ride.place(0, 0, 0, 0, 4);
  let crashes = 0;
  for (let t = 0; t < 15; t += 1 / 60) for (const e of ride.step(1 / 60, { steer: 0, fwd: 0, jump: false, grab: false })) if (e.type === "crash") crashes++;
  assert.equal(crashes, 1, "one tree, one crash");
});

test("lodges: two at the foot of every hill (Send Summit's Lodge one of them), each below one of its lifts on the level plaza over the snow, clear of the trails, the lifts, the Sky Dock and its line, the hut and its racks, lamps, trees and every find; its door on the snow outside its walls", async () => {
  const { lampSpots } = await import("../../public/js/meta/ski/lamps.js");
  const { buildLayout } = await import("../../public/js/meta/layout.js");
  const { buildSpiral } = await import("../../public/js/meta/layout-spiral.js");
  const { MAP } = await import("../../public/js/engine/art/layout.js");
  const { locationsOf } = await import("../../tools/universe-twins.mjs");
  const read = (rel) => JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", rel), "utf8"));
  const { LOCATIONS, REGIONS } = locationsOf();
  // the Sky Ports of both worlds: each area's gondola line runs from its dock to them
  const ports = [skyPortOf(buildLayout(read("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS), M.plaza.gondola), skyPortOf(buildSpiral(read("public/meta/universe3d.json"), LOCATIONS), M.plaza.gondola)];
  const fixed = [...read("meta/finds.json").finds.filter((f) => f.x !== undefined), ...read("meta/presents.json").spots].map((f) => [f.x, f.z]);
  const lamps = lampSpots(M), trees = M.trees();
  const seg = (px, pz, a, b) => {
    const ex = b.x - a.x, ez = b.z - a.z, k = Math.max(0, Math.min(1, ((px - a.x) * ex + (pz - a.z) * ez) / (ex * ex + ez * ez)));
    return Math.hypot(px - a.x - ex * k, pz - a.z - ez * k);
  };
  assert.equal(M.lodges.length, 11);
  for (const A of M.areas) {
    assert.equal(A.lodges.length + (A.lodge ? 1 : 0), 2, `${A.id}: two lodges`);
    const lifts = new Set();
    for (const L of A.lodges) {
      const [a, d] = L.at;
      assert.equal(L.ry, A.upRy, `${L.name}: its front looks up the mountain`);
      const lift = A.lifts.find((l) => L.name === `${l.name} Lodge`);
      assert.ok(lift && Math.abs(lift.base[0] - a) < 10 && lift.base[1] > d + 30, `${L.name}: below its lift's bottom station`);
      lifts.add(lift.id);
      // its footprint (the building and its deck) and 3 m round it, in the area's frame
      const pts = [];
      for (let u = -(L.W + 4) / 2 - 3; u <= (L.W + 4) / 2 + 3; u += 1.5) for (let v = -L.D / 2 - 3; v <= L.D / 2 + 6.6 + 3; v += 1.5) pts.push([a + u, d + v, ...A.toWorld(a + u, d + v)]);
      const hs = pts.map(([, , x, z]) => A.heightAt(x, z));
      assert.ok(Math.min(...hs) > 2.5, `${L.name}: over the snow, off the beach and the sea (${Math.min(...hs).toFixed(1)} m)`);
      assert.ok(Math.max(...hs) - Math.min(...hs) < 1.2, `${L.name}: on the level`);
      for (const [pa, pd, x, z] of pts) {
        assert.ok(A.inPlaza(pa, pd), `${L.name}: on the plaza`);
        for (const T of A.trails) assert.ok(A.corridor(T, pa, pd) <= 0, `${L.name}: off ${T.id}`);
        for (const q of A.lifts.flatMap((l) => l.path)) assert.ok(Math.hypot(q.x - x, q.z - z) > 25, `${L.name}: clear of the lifts`);
        for (const [k, sp] of Object.entries(A.spots)) assert.ok(Math.hypot(sp.x - x, sp.z - z) > (k === "hut" ? 12 : k === "board" ? 4 : 12), `${L.name}: clear of the ${k}`);
        for (const P of ports) assert.ok(seg(x, z, A.spots.gondola, P) > 8 || Math.hypot(x - A.spots.gondola.x, z - A.spots.gondola.z) > 160, `${L.name}: out from under the Sky Gondola's line`);
        for (const [fx, fz] of fixed) assert.ok(Math.hypot(fx - x, fz - z) > 1, `${L.name}: no find or present inside`);
      }
      for (const t of trees) assert.ok(Math.hypot(t.x - L.x, t.z - L.z) > (L.W + L.D) / 2, `${L.name}: no tree in it`);
      for (const l of lamps) assert.ok(Math.hypot(l.x - L.x, l.z - L.z) > (L.W + L.D) / 2, `${L.name}: no lamp in it`);
      // its door: on the plaza in front of the deck, outside the walls (where E is)
      assert.ok(Math.hypot(L.door.x - L.x, L.door.z - L.z) > L.D / 2 + 6, `${L.name}: its door's spot is out past the deck`);
      assert.ok(Math.abs(L.door.y - L.y) < 1, `${L.name}: its door's spot is on the plaza`);
    }
    assert.equal(lifts.size, A.lodges.length, `${A.id}: one lodge below each lift`);
  }
  // they stand well apart, the Sendy Ski Lodge too
  const all = [...M.lodges, { ...M.plaza.lodge, name: "Sendy Ski Lodge" }];
  for (const [i, p] of all.entries()) for (const q of all.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 60, `${p.name} and ${q.name} apart`);
});

test("arriving: no find's beam of light where you arrive (an area's plaza, a lift's top), and no pine's boughs round you where you step off a chair", () => {
  const finds = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "finds.json"), "utf8")).finds.filter((f) => f.x !== undefined);
  const trees = M.trees();
  for (const A of M.areas) for (const f of finds) assert.ok(Math.hypot(f.x - A.spots.arrive.x, f.z - A.spots.arrive.z) > 12, `${f.id}: away from ${A.id}'s arrival (its beam stood up out of everyone arriving there)`);
  for (const L of M.lifts) {
    for (const f of finds) assert.ok(Math.hypot(f.x - L.drop.x, f.z - L.drop.z) > 12, `${f.id}: away from ${L.id}'s top`);
    for (const t of trees) assert.ok(Math.hypot(t.x - L.drop.x, t.z - L.drop.z) > 5, `${L.id}: no pine where you step off (${Math.hypot(t.x - L.drop.x, t.z - L.drop.z).toFixed(1)} m)`);
  }
});

test("lift tops: a level unloading deck at every one (off the chair onto the flat, then push off to your run)", () => {
  const N = [0, 0, 0];
  for (const L of M.lifts) {
    assert.ok(M.normalAt(L.drop.x, L.drop.z, N, 0.6)[1] > 0.99, `${L.id}: the drop spot is level (${N[1].toFixed(3)})`);
    // level for metres round it: on up the line off the ramp, out to the unloading side
    const ux = -L.down[0], uz = -L.down[1], [ax, az] = L.across;
    for (const [f, s] of [[2, 0], [0, 4], [2, 4], [-3, 2], [-6, 0], [0, 7]]) {
      const x = L.drop.x + ux * f + ax * s, z = L.drop.z + uz * f + az * s;
      assert.ok(Math.abs(M.heightAt(x, z) - L.drop.y) < 0.6, `${L.id}: level ${f} m up, ${s} m out from the drop (${(M.heightAt(x, z) - L.drop.y).toFixed(2)})`);
    }
  }
});

test("the ring: one ring of mountains from the shore to the border, no sea through it; its rim stands over the clouds; six areas round it that never meet, every grade somewhere", () => {
  const [cx, cz] = M.center;
  for (let deg = 0; deg < 360; deg += 0.5) {
    const t = (deg * Math.PI) / 180;
    // the sea reaches its shore (the beaches and the plazas' inlets, all within 860 m); past that, land all the way to the
    // border: no sea through the ring
    for (let r = 860; r <= RING.border; r += 10) assert.ok(M.heightAt(cx + Math.cos(t) * r, cz + Math.sin(t) * r) > 2, `land at ${r} m, ${deg}° (no sea through the ring)`);
    const rim = M.heightAt(cx + Math.cos(t) * RING.border, cz + Math.sin(t) * RING.border);
    assert.ok(rim > RING.clouds + 2, `the rim at ${deg}° (${rim.toFixed(1)} m) stands over the clouds`);
    assert.ok(M.heightAt(cx + Math.cos(t) * grown(1640), cz + Math.sin(t) * grown(1640)) < RING.clouds, `past the border, ${deg}°: under the clouds (the giants stand further out)`);
  }
  assert.equal(M.areas.length, 6);
  for (let r = 520; r < grown(1200); r += 12)
    for (let deg = 0; deg < 360; deg += 0.3) {
      const t = (deg * Math.PI) / 180, x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
      assert.ok(M.areas.filter((A) => A.mask(...A.toLocal(x, z)) > 0).length <= 1, `one area at most at ${r} m, ${deg}°`);
    }
  const kinds = new Set(M.trails.map((T) => T.kind));
  for (const k of ["green", "blue", "black", "double", "cliffs", "chutes", "park", "race"]) assert.ok(kinds.has(k), `a ${k} trail somewhere`);
  for (const A of M.areas) {
    assert.ok(A.trails.length >= (A.spec.summer ? 3 : 4) && A.lifts.length === 2, `${A.id}: its trails and two lifts`);
    for (const p of Object.values(A.spots)) assert.ok(Math.abs(p.y - A.spec.base) < 0.3, `${A.id}: its plaza spots on the flat`);
    assert.ok(M.inPlaza(A.spots.arrive.x, A.spots.arrive.z) && M.onMountains(A.spots.arrive.x, A.spots.arrive.z));
  }
  // the cliffs drop, the chutes are slots between rock fins (every area's)
  for (const T of M.trails.filter((t) => t.cliffs))
    for (const [s, S] of T.cliffs) {
      const a = M.along(T.id, s - 1.5), b = M.along(T.id, s + 1.5);
      assert.ok(M.heightAt(a.x, a.z) - M.heightAt(b.x, b.z) > S * 0.85, `${T.id}: a ${S} m cliff at ${s} m`);
    }
  for (const T of M.trails.filter((t) => t.chutes)) {
    const mid = M.along(T.id, T.len / 2, T.chutes[1]), fin = M.along(T.id, T.len / 2, (T.chutes[1] + T.chutes[2]) / 2);
    assert.ok(M.heightAt(fin.x, fin.z) - M.heightAt(mid.x, mid.z) > 5, `${T.id}: rock fins between the chutes`);
  }
  // the border: kept on the client (sliding along it, no bounce) and on the server
  const p = { x: cx + RING.border + 550, z: cz }, v = { x: 30, z: 4 };
  assert.ok(clampToRing(p, v, cx, cz));
  assert.ok(Math.abs(Math.hypot(p.x - cx, p.z - cz) - RING.border) < 1e-9 && v.x === 0 && v.z === 4, "on the border, the outward part of the velocity gone");
  assert.equal(clampToRing({ x: cx + 100, z: cz }, null, cx, cz), false);
});

test("the ski field: snow-covered mountains and valleys all round the ring from the shore to the edge, one crest joining every area's, skiable all over", () => {
  const [cx, cz] = M.center, E = edgeOf(cx, cz), N = [0, 0, 0];
  let n = 0, steep = 0, crestLow = Infinity, maxima = 0;
  for (let deg = 0; deg < 360; deg += 0.5) {
    const t = (deg * Math.PI) / 180, c = M.crestAt(t);
    // the crest runs all the way round, just inside the edge, never low (every mountain joins the next)
    const cx2 = cx + Math.cos(t) * (c.r - 2), cz2 = cz + Math.sin(t) * (c.r - 2);
    assert.ok(E.inside(cx2, cz2) && E.nearest(cx2, cz2).d < 10, `the crest at ${deg}° stands just inside the edge`);
    crestLow = Math.min(crestLow, M.heightAt(cx2, cz2));
    for (let r = 760; r < c.r; r += 6) {
      const x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
      if (M.mask(x, z) > 0) continue;
      n++;
      assert.ok(M.heightAt(x, z) > 2, `land at ${r} m, ${deg}° (no sea up in the field)`);
      assert.ok(M.field.cover(x, z) > 0.999, `snow at ${r} m, ${deg}°`);
      assert.ok(M.onMountains(x, z), `on the mountains (skis come on) at ${r} m, ${deg}°`);
      if (M.normalAt(x, z, N, 2)[1] < Math.cos((50 * Math.PI) / 180)) steep++;
    }
  }
  assert.ok(n > 8000, `the field is big (${n} samples)`);
  assert.ok(steep / n < 0.015, `skiable: ${((100 * steep) / n).toFixed(2)}% steeper than 50°`);
  assert.ok(crestLow > 30, `the crest never drops under 30 m (lowest ${crestLow.toFixed(1)} m)`);
  // many mountains and valleys: round a circle halfway up, the ground rises and falls again and again between the areas
  const hs = [];
  for (let deg = 0; deg < 360; deg += 0.25) {
    const t = (deg * Math.PI) / 180, r = FIELD.shore + (M.crestAt(t).r - FIELD.shore) * 0.55, x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
    hs.push(M.mask(x, z) > 0 ? null : M.heightAt(x, z));
  }
  for (let i = 8; i < hs.length - 8; i++) {
    const w = hs.slice(i - 8, i + 9);
    if (w.every((v) => v != null) && hs[i] === Math.max(...w) && hs[i] - Math.min(...w) > 4) maxima++;
  }
  assert.ok(maxima >= 10, `${maxima} ridges and peaks round the field halfway up`);
  // skiing it: from just under the crest between two areas straight down, all the way to the shore (no flat, no wall)
  // (not down the gap at 215°: Sendy's Quadlands' level bench is across it, atv/site.js)
  for (const deg of [52, 160, 265, 320]) {
    const t = (deg * Math.PI) / 180, c = M.crestAt(t), ride = createRide({ heightAt: M.heightAt, normalAt: M.normalAt, railAt: M.railAt });
    const x0 = cx + Math.cos(t) * (c.r - 30), z0 = cz + Math.sin(t) * (c.r - 30);
    ride.place(x0, M.heightAt(x0, z0), z0, Math.atan2(-Math.cos(t), -Math.sin(t)), 5);
    const y0 = ride.s.y;
    let time = 0;
    for (; time < 120 * GROW && Math.hypot(ride.s.x - cx, ride.s.z - cz) > 760; time += 1 / 60) ride.step(1 / 60, { steer: 0, fwd: 0, jump: false, grab: false });
    assert.ok(Math.hypot(ride.s.x - cx, ride.s.z - cz) <= 760, `from the crest at ${deg}° down to the shore (stopped ${Math.hypot(ride.s.x - cx, ride.s.z - cz).toFixed(0)} m out)`);
    assert.ok(y0 - ride.s.y > 40, `${(y0 - ride.s.y).toFixed(0)} m down`);
  }
});

test("the edge is the tops of the ski mountains: every area's crest yours, its back side not; everything built inside it; nothing out there you could stand on under its top", () => {
  const [cx, cz] = M.center, E = edgeOf(cx, cz);
  assert.equal(E.pts.length, 12, "two corners an area");
  for (const A of M.areas) {
    const S = A.spec;
    for (let a = S.a0; a <= S.a1; a += 10) {
      assert.ok(E.inside(...A.toWorld(a, S.ridge)), `${A.id}: its crest at a ${a} is inside`);
      assert.ok(!E.inside(...A.toWorld(a, S.ridge + EDGE.past + 1)), `${A.id}: its back side at a ${a} is out of bounds`);
      assert.ok(M.heightAt(...A.toWorld(a, S.ridge + EDGE.past)) > M.heightAt(...A.toWorld(a, S.ridge)) - 3 * GROW, `${A.id}: the line just past its top at a ${a} (no drop between)`);
    }
    for (const p of Object.values(A.spots)) assert.ok(E.inside(p.x, p.z), `${A.id}: its plaza is inside`);
  }
  for (const T of M.trails) for (let s = 0; s <= T.len; s += 5) for (const off of [-T.w / 2, 0, T.w / 2]) { const p = M.along(T.id, s, off); assert.ok(E.inside(p.x, p.z), `${T.id} at ${s} m is inside`); }
  for (const L of M.lifts) for (const p of [L.board, L.drop]) assert.ok(E.nearest(p.x, p.z).d > 8 && E.inside(p.x, p.z), `${L.id}: its stations inside`);
  // the islands and the sea round them are well inside; out past the line, every bit of ground is under its top
  const [bx0, bz0, bx1, bz1] = SKY.doc.bounds;
  for (const [x, z] of [[bx0, bz0], [bx1, bz0], [bx1, bz1], [bx0, bz1]]) assert.ok(E.inside(x, z) && E.nearest(x, z).d > 600);
  let high = -Infinity;
  for (let deg = 0; deg < 360; deg += 1)
    for (let r = 950; r <= RING.border; r += 8) {
      const t = (deg * Math.PI) / 180, x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
      if (!E.inside(x, z)) high = Math.max(high, M.heightAt(x, z));
    }
  assert.ok(high < EDGE.top - 40, `the highest ground out there (${high.toFixed(0)} m) well under the edge's top`);
  // the sky past it is over its top: the moon (its underside), its stars and rings
  const d = SKY.doc;
  // (the moon orbits inside the edge now, over the grown mountains: its underside and its rings' shell clear the ground
  // under them by 100 m all the way round)
  const groundUnder = (r0, r1) => {
    let h = -Infinity;
    for (let deg = 0; deg < 360; deg += 1)
      for (let r = r0; r <= r1; r += 10) h = Math.max(h, M.heightAt(cx + Math.cos((deg * Math.PI) / 180) * r, cz + Math.sin((deg * Math.PI) / 180) * r));
    return h;
  };
  const orbitR = Math.hypot(d.moon.p[0] - d.moon.orbit.c[0], d.moon.p[2] - d.moon.orbit.c[1]);
  if (E.inside(d.moon.p[0], d.moon.p[2])) assert.ok(d.moon.p[1] - d.moon.r > groundUnder(orbitR - d.moon.r, orbitR + d.moon.r) + 100, "the moon's underside clears the mountains under its orbit");
  else assert.ok(d.moon.p[1] - d.moon.r > EDGE.top + 20, "the moon's underside over the edge's top");
  for (const s of d.stars.list) if (!E.inside(s.p[0], s.p[2])) assert.ok(s.p[1] > EDGE.top + 20, `star ${s.id} out past the edge is over its top`);
  for (const z of d.rings.zones)
    if (z.kind === "shell" && !E.inside(z.c[0], z.c[2])) assert.ok(z.c[1] + z.up * z.r[1] > EDGE.top + 20, `${z.id}'s rings over the edge's top`);
    else if (z.kind === "shell") assert.ok(z.c[1] - z.r[1] > groundUnder(orbitR - z.r[1], orbitR + z.r[1]) + 40, `${z.id}'s rings clear the mountains under them`);
  // the client: held at the line under the top (the outward part off the velocity), on the ring over it, held up on top coming down out there
  const p = { x: cx + 2000, y: 40, z: cz }, v = { x: 30, y: 0, z: 4 };
  assert.ok(holdLine(p, v, cx, cz));
  const q = E.nearest(p.x, p.z);
  assert.ok(q.d < 1e-5 && v.x * q.nx + v.z * q.nz <= 1e-9, "on the line, the outward part of the velocity gone");
  assert.ok(Math.hypot(p.x - cx, p.z - cz) < grown(1200));
  const hi = { x: cx + RING.border + 300, y: EDGE.top + 50, z: cz };
  assert.ok(holdLine(hi, null, cx, cz) && Math.abs(Math.hypot(hi.x - cx, hi.z - cz) - RING.border) < 1e-9, "over the top: out to the ring's border");
  const fall = { x: hi.x, y: EDGE.top - 2, z: hi.z }, fv = { y: -9 };
  assert.ok(holdTop(fall, fv, EDGE.top + 1, cx, cz) && fall.y === EDGE.top && fv.y === 0, "coming down out there: held up on its top");
  assert.equal(holdTop({ x: cx + 100, y: 10, z: cz }, null, 20, cx, cz), false, "inside: no top");
  assert.equal(holdLine({ x: cx + 100, y: 10, z: cz }, null, cx, cz), false);
  // the server's check of the same
  const out = grown(1300), inn = grown(900);
  assert.deepEqual(inBoundsAt([cx + out, 80, cz], [cx + inn, 80, cz], cx, cz).map(Math.round), [Math.round(E.nearest(cx + out, cz).x), 80, Math.round(E.nearest(cx + out, cz).z)]);
  assert.deepEqual(inBoundsAt([cx + out, EDGE.top - 50, cz], [cx + out, EDGE.top, cz], cx, cz), [cx + out, EDGE.top, cz]);
  const ok = [cx + out, EDGE.top + 10, cz];
  assert.equal(inBoundsAt(ok, null, cx, cz), ok);
});

test("the server keeps everyone inside the edge: a move past the ridge tops is pulled back onto them (clamped), one inside is kept; high up, out to the ring's border", async () => {
  const clock = clockAt();
  const s = store(clock);
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, sky: SKY });
  try {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(4));
    const [cx, cz] = M.center, E = edgeOf(cx, cz);
    // straight out along +x: the edge there is the summit's crest line
    const line = E.nearest(cx + 1300, cz), R = Math.hypot(line.x - cx, line.z - cz);
    const at = (r, y = 60) => [cx + (r * (line.x - cx)) / R, y, cz + (r * (line.z - cz)) / R];
    ws.msg({ t: "hello", v: 1, region: SKI_REGION, p: at(R - 6), ry: 0 });
    ws.msg({ t: "mv", p: at(R - 6), ry: 0, a: 0 });
    const clamps = () => ws.sent.filter((m) => m.t === "err" && m.code === "clamped");
    clock.advance(200);
    ws.msg({ t: "mv", p: at(R - 3), ry: 0, a: 0 });
    assert.equal(clamps().length, 0, "inside the edge: kept as it is");
    clock.advance(200);
    ws.msg({ t: "mv", p: at(R + 3), ry: 0, a: 0 });
    const c = clamps().at(-1);
    assert.ok(c && /out of bounds/.test(c.msg), "past it: pulled back");
    assert.ok(E.nearest(c.p[0], c.p[2]).d < 0.02, `onto the edge (${c.p})`);
    assert.ok(E.nearest(pl.p[0], pl.p[2]).d < 0.02, "and kept there");
    assert.equal(ws.sent.filter((m) => m.t === "err" && m.code === "bad").length, 0, "not a bad frame");
    // a hello from out past it lands on it; one high up out there stays (over the top), within the ring's border
    const ws2 = fakeSocket();
    const pl2 = await world.connect(ws2, reqAs(5));
    ws2.msg({ t: "hello", v: 1, region: SKI_REGION, p: at(R + 200), ry: 0 });
    assert.ok(E.nearest(pl2.p[0], pl2.p[2]).d < 0.02 && pl2.p[1] === 60, `onto the edge (${pl2.p})`);
    const ws3 = fakeSocket();
    const pl3 = await world.connect(ws3, reqAs(6));
    ws3.msg({ t: "hello", v: 1, region: SKI_REGION, p: at(RING.border + 200, EDGE.top + 40), ry: 0 });
    assert.ok(Math.abs(Math.hypot(pl3.p[0] - cx, pl3.p[2] - cz) - RING.border) < 0.02 && pl3.p[1] === EDGE.top + 40, `high up: on the ring's border (${pl3.p})`);
  } finally {
    world.stop();
    s.close();
  }
});

test("chairlifts: a rope loop round two bullwheels, sagging between towers; chairs face the way they go, slow through the terminals, a seat at knee height to load, skis clear of the snow out on the line", () => {
  for (const L of M.lifts) {
    const a = {}, b = {};
    let step = 0, faceErr = 0;
    for (let s = 0; s < L.loopLen; s += 0.25) {
      L.onLoop(s, a);
      L.onLoop(s + 0.25, b);
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      step = Math.max(step, d);
      if (d > 0.05) faceErr = Math.max(faceErr, Math.abs(Math.atan2(Math.sin(Math.atan2(b.x - a.x, b.z - a.z) - a.face), Math.cos(Math.atan2(b.x - a.x, b.z - a.z) - a.face))));
    }
    assert.ok(step < 0.3, `${L.id}: one unbroken loop`);
    assert.ok(faceErr < (6 * Math.PI) / 180, `${L.id}: every chair faces the way it's going (${((faceErr * 180) / Math.PI).toFixed(1)}°)`);
    // out on the line a rider's skis stay over the snow; in a terminal the seat is at knee height (you sit down on it)
    const c = {};
    for (let h = 0; h <= L.len; h += 1) {
      L.centre(h, c);
      const ground = M.heightAt(c.x, c.z), seat = c.y - LIFT.hang;
      if (h > LIFT.zone && h < L.len - LIFT.zone) assert.ok(seat - LIFT.legs - ground >= LIFT.clear - 0.1, `${L.id} at ${h} m: skis ${(seat - LIFT.legs - ground).toFixed(2)} m over the snow`);
      else assert.ok(seat - ground > 0.3, `${L.id} at ${h} m: the seat over the snow in the terminal`);
    }
    for (const end of [0, L.len]) {
      L.centre(end, c);
      assert.ok(Math.abs(c.y - LIFT.hang - M.heightAt(c.x, c.z) - (LIFT.station - LIFT.hang)) < 0.01, `${L.id}: a seat at knee height (${(LIFT.station - LIFT.hang).toFixed(1)} m) at its terminals`);
    }
    // the chairs of the two sides pass clear of each other
    assert.ok(LIFT.gauge * 2 - 2.3 >= 1, "a metre between the up and down chairs");
    // detachable: slow through the terminals, full speed out on the line (its own: the ride up takes 30–60 s by its
    // length), picking up and easing off at LIFT.accel; the time round is the chairs' spacing × their count
    assert.equal(L.speedAt(1), LIFT.slow);
    assert.ok(Math.abs(L.speedAt(L.len / 2) - L.speed) < 1e-9 && L.speed > 6, `${L.id}: ${L.speed.toFixed(1)} m/s on the line`);
    assert.equal(L.speedAt(L.len + 1), LIFT.slow, "round the top wheel");
    for (let s = 1; s < L.len - 1; s += 1) assert.ok(Math.abs(L.speedAt(s + 1) - L.speedAt(s)) <= Math.sqrt(2 * LIFT.accel) + 1e-9, `${L.id}: no lurch at ${s} m`);
    let ride = 0;
    for (let s = LIFT.load; s < L.len - LIFT.load; s += 0.25) ride += 0.25 / L.speedAt(s + 0.125);
    assert.ok(Math.abs(ride - liftRideTime(L.len)) < 0.5 && ride >= 30 && ride <= 60, `${L.id} (${L.len.toFixed(0)} m): the ride up takes ${ride.toFixed(1)} s`);
    assert.ok(L.loopT > (2 * L.len) / L.speed && L.loopT < (2 * L.len) / L.speed + 60);
    assert.ok(Math.abs(L.sAtTime(L.loopT / 2) - L.sAtTime(L.loopT / 2 + L.loopT)) < 1e-6, "round and round");
    assert.equal(L.chairs, Math.max(4, Math.floor(L.loopLen / LIFT.spacing)));
    // you board on the up side past the bottom wheel, under the rope, and get off out to the side at the top
    const up = L.onLoop(LIFT.load, {});
    assert.ok(Math.hypot(up.x - L.board.x, up.z - L.board.z) < 0.01, `${L.id}: the loading spot is under the up side's chairs`);
    for (const T of L.path.filter((p) => p.tower)) assert.ok(T.y - T.g >= LIFT.tower - 1e-9, "every tower at least its height");
  }
});

test("lifts: not one chairlift or gondola is pink, nor the red or lilac that reads pink on the snow (owner: they're white)", () => {
  for (const l of [...M.areas.flatMap((a) => a.lifts), ...GONDOLAS]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16));
    assert.ok(g >= Math.min(r, b) && !(r > g + 60 && b > g + 20) && !(r > 200 && g < 140), `${l.name} is ${l.color}`);
  }
});

test("snowfall: the same on every screen from the clock, at random-looking times (about 45% of 25-minute slots, 3–7 minutes each); powder slows you and takes your skis down", () => {
  const day0 = Date.UTC(2026, 10, 25);
  let falls = 0, slots = 0, prevStart = -Infinity;
  for (let n = Math.floor(day0 / SNOWFALL.slotMs); n < Math.floor(day0 / SNOWFALL.slotMs) + 2000; n++) {
    slots++;
    const f = fallIn(n);
    assert.deepEqual(fallIn(n), f, "the same slot, the same fall, every time");
    if (!f) continue;
    falls++;
    assert.ok(f.end - f.start >= SNOWFALL.minMs - 1 && f.end - f.start <= SNOWFALL.maxMs + 1, "3 to 7 minutes");
    assert.ok(f.start >= n * SNOWFALL.slotMs && f.end <= (n + 1) * SNOWFALL.slotMs + 1, "inside its slot");
    assert.ok(f.start > prevStart);
    prevStart = f.start;
    const mid = snowfallAt((f.start + f.end) / 2);
    assert.equal(mid.k, 1, "snowing hard mid-fall");
    assert.equal(mid.last.start, f.start);
    assert.ok(snowfallAt(f.start + 1000).k > 0 && snowfallAt(f.start + 1000).k < 0.1, "it eases in");
    assert.equal(snowfallAt(f.end + 1000).k, 0, "and stops");
    assert.equal(snowfallAt(f.end + 1000).last.start, f.start, "the last fall is remembered after");
  }
  assert.ok(falls / slots > 0.38 && falls / slots < 0.52, `${falls} falls in ${slots} slots`);
  const s = snowfallAt(day0 + 123456);
  assert.ok(s.next > day0 + 123456 && (!s.last || s.last.start <= day0 + 123456));
  // powder: the same blue run, groomed and then in deep powder all the way
  const T = M.byId.get("lime-line");
  const down = (powderAt) => {
    const ride = createRide({ heightAt: M.heightAt, normalAt: M.normalAt, powderAt });
    const p0 = M.along(T.id, 2);
    ride.place(p0.x, M.heightAt(p0.x, p0.z), p0.z, Math.atan2(p0.dx, p0.dz), 4);
    let top = 0;
    for (let t = 0; t < 8; t += 1 / 60) ride.step(1 / 60, { steer: 0, fwd: 0, jump: false, grab: false }), (top = Math.max(top, Math.hypot(ride.s.vx, ride.s.vz)));
    return { top, sink: ride.s.sink };
  };
  const groomed = down(() => 0), deep = down(() => 1);
  assert.ok(deep.top < groomed.top * 0.92, `deep powder is slower (${deep.top.toFixed(1)} vs ${groomed.top.toFixed(1)} m/s)`);
  assert.ok(Math.abs(deep.sink - 0.22) < 0.02 && groomed.sink < 0.01, `your skis go down in it (${deep.sink.toFixed(2)} m)`);
});

test("tricks: the score grows with the trick, combos multiply, a sketchy landing halves it, the name says what it was", () => {
  const air = trickScore({ air: 1 }), spin = trickScore({ air: 1, spin: 360 }), combo = trickScore({ air: 1.4, spin: 720, grab: 0.6, grabKind: 1 });
  assert.ok(spin.pts > air.pts && combo.pts > spin.pts);
  assert.match(combo.label, /720 Japan grab/);
  assert.equal(trickScore({ air: 1, spin: 360, clean: false }).pts, Math.round(spin.pts / 2));
  assert.match(trickScore({ air: 1.6, flip: 720, flipDir: 1 }).label, /Double Backflip/);
  assert.match(trickScore({ air: 1.2, flip: 360, flipDir: -1 }).label, /Frontflip/);
  assert.ok(trickScore({ air: 0.5, height: 9 }).send, "a cliff drop is a send");
  assert.ok(!trickScore({ air: 0.6 }).send);
  assert.equal(trickScore({ air: 0.7, rail: 1.2, railKind: "box" }).label, "Box slide");
  assert.ok(trickScore({ air: 9, spin: 2160, flip: 1440, grab: 5 }).pts <= TRICK.cap);
});

test("gear: every field cleaned to its list or range, unknown styles fall back, a non-object is nothing", () => {
  const d = defaultGear({ primary: "#00E5FF" });
  assert.equal(d.skis.color, "#00e5ff");
  assert.deepEqual(cleanGear({}, { primary: "#00e5ff" }), d);
  const g = cleanGear({ skis: { style: "race", len: 999, width: 10, color: "#FF0000", pattern: "zebra" }, helmet: { style: "horns", size: 3 }, goggles: { lens: "red" }, suit: { fit: "baggy" }, poles: "x", extra: 1 });
  assert.equal(g.skis.style, "race");
  assert.equal(g.skis.len, GEAR.skis.len[1]);
  assert.equal(g.skis.width, GEAR.skis.width[0]);
  assert.equal(g.skis.color, "#ff0000");
  assert.equal(g.skis.pattern, defaultGear().skis.pattern);
  assert.equal(g.helmet.size, GEAR.helmet.size[1]);
  assert.equal(g.goggles.lens, defaultGear().goggles.lens);
  assert.equal(g.suit.fit, "baggy");
  assert.equal(g.extra, undefined);
  for (const bad of [null, 5, "gear", []]) assert.equal(cleanGear(bad), null);
});

test("boots: everyone starts in all-mountain boots, not race boots (gear saved before there were boots too, whatever its suit); a pair picked at a lodge is kept; cleaned like the rest", () => {
  assert.equal(GEAR.boots.style[0], "allmtn");
  assert.equal(defaultGear().boots.style, "allmtn");
  assert.equal(cleanGear({}).boots.style, "allmtn", "a new player's");
  for (const style of GEAR.suit.style) assert.equal(cleanGear({ suit: { style } }).boots.style, "allmtn", `saved before boots, in a ${style} suit`);
  for (const style of GEAR.boots.style) assert.equal(cleanGear({ boots: { style } }).boots.style, style, `${style}: kept`);
  assert.deepEqual(cleanGear({ boots: { style: "race", color: "#FFF", color2: "#FF2BD6" } }).boots, { style: "race", color: "#ffffff", color2: "#ff2bd6" });
  assert.equal(cleanGear({ boots: { style: "moon", color: "red" } }).boots.style, "allmtn", "an unknown style is the default");
  assert.equal(cleanGear({ boots: { color: "red" } }).boots.color, defaultGear().boots.color);
  assert.equal(cleanGear({ boots: "x" }).boots.style, "allmtn");
  assert.equal(defaultGear({ primary: "#00E5FF" }).boots.color2, "#00e5ff", "the cuff in your own colour");
  assert.ok(JSON.stringify(cleanGear({ boots: { style: "freeride" } })).length < 1000, "the gear still fits the server's limit");
  assert.ok(LODGE.W > 10 && LODGE.D > 8, "a lodge's size");
});

// --- the server's half ------------------------------------------------------------------------------------------
function setup() {
  const clock = clockAt();
  const s = store(clock);
  const ski = createSki({ db: s.db, sky: SKY, clock });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, ski });
  async function join(account, p, region = SKI_REGION) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    return { ws, pl, at: [...p], ry: 0 };
  }
  /** Moves `who` along points (x, z) at `speed` m/s on the snow, one move every 1/15 s. */
  function ski_(who, pts, speed = 12, a = SKI_ANIM.ski, lift = 0) {
    for (const [x, z] of pts) {
      for (let i = 0; i < 4000; i++) {
        const d = Math.hypot(x - who.at[0], z - who.at[2]);
        if (d < 0.02) break;
        const k = Math.min(1, (speed * STEP) / 1000 / d);
        const nx = who.at[0] + (x - who.at[0]) * k, nz = who.at[2] + (z - who.at[2]) * k;
        who.at = [Math.round(nx * 100) / 100, Math.round((M.heightAt(nx, nz) + lift) * 100) / 100, Math.round(nz * 100) / 100];
        clock.advance(STEP);
        who.ws.msg({ t: "mv", p: who.at, ry: who.ry, a });
      }
    }
  }
  const courseLine = (skip = []) => {
    const C = M.course;
    const pts = [C.startLine.c.map((v, i) => v - C.startLine.down[i] * 6)];
    for (const g of C.gateList) if (!skip.includes(g.i)) pts.push(g.c);
    pts.push(C.finishLine.c.map((v, i) => v + C.finishLine.down[i] * 6));
    return pts;
  };
  return { clock, ski, world, join, ski_, courseLine, s, done: () => (world.stop(), s.close()) };
}
const sentOf = (ws, t) => ws.sent.filter((m) => m.t === t);

test("world: the mountains are their own shard; ski codes are relayed; the gear rides on the card and a change shows to the instance", async () => {
  const w = setup();
  try {
    assert.ok(ANIMS[SKI_ANIM.ski] === "ski" && ANIMS[SKI_ANIM.air] === "skiAir" && ANIMS[SKI_ANIM.crash] === "skiCrash" && ANIMS[SKI_ANIM.lift] === "lift");
    w.ski.setGear(5, { skis: { style: "twin" } });
    const lodge = M.plaza.lodge;
    const a = await w.join(5, [lodge.x, lodge.y, lodge.z]);
    const b = await w.join(6, [lodge.x + 3, lodge.y, lodge.z]);
    const welcome = sentOf(a.ws, "welcome")[0];
    assert.equal(welcome.region, SKI_REGION);
    assert.equal(welcome.you.ski.skis.style, "twin");
    assert.equal(sentOf(b.ws, "welcome")[0].players.find((p) => p.account === 5).ski.skis.style, "twin");
    assert.equal(sentOf(a.ws, "join").find((p) => p.account === 6).ski, null, "no gear chosen yet: null (the client draws its default)");
    const gear = w.ski.setGear(6, { helmet: { style: "pom", color: "#ff2bd6" } });
    w.world.skiGearChanged(6, gear);
    const look = sentOf(a.ws, "look").at(-1);
    assert.equal(look.ski.helmet.style, "pom");
    w.ski_(a, [[lodge.x + 10, lodge.z]], 4, SKI_ANIM.ski);
    w.world.tick();
    const st = b.ws.sent.filter((m) => m.t === "st").at(-1);
    assert.equal(st.s.find((r) => r[0] === a.pl.id)?.[5], SKI_ANIM.ski, "a skier's code goes out as it came in");
  } finally {
    w.done();
  }
});

test("Send Cup: a run through every gate is timed from the kept moves; a missed gate costs 2 s; more than half missed is no time; a warp ends it", async () => {
  const w = setup();
  try {
    const hut = M.course.hut;
    const a = await w.join(9, [hut.x, hut.y, hut.z]);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: SKI_ANIM.ski }); // (the first move after the hello lands anywhere)
    const t0 = w.clock();
    w.ski_(a, w.courseLine(), 12);
    let run = sentOf(a.ws, "skiRun").at(-1);
    assert.ok(run?.ok, "a time");
    assert.equal(run.missed, 0);
    const len = M.course.finishLine.s - M.course.startLine.s;
    assert.ok(run.ms > (len / 12) * 1000 * 0.9 && run.ms < (len / 12) * 1000 * 1.6, `${run.ms} ms for ${len} m at 12 m/s through the gates`);
    assert.ok(w.clock() - t0 > run.ms, "the clock started at the start line, not before");
    assert.ok(run.pb && run.rank === 1);
    // two gates missed
    w.ski_(a, [[hut.x, hut.z]], 30, SKI_ANIM.lift, 9);
    w.ski_(a, w.courseLine([3, 4]), 12);
    run = sentOf(a.ws, "skiRun").at(-1);
    assert.equal(run.missed, 2);
    assert.equal(run.ms - run.raw, 2 * COURSE.penaltyMs);
    // straight down the middle: most gates missed, no time
    w.ski_(a, [[hut.x, hut.z]], 30, SKI_ANIM.lift, 9);
    const C = M.course;
    w.ski_(a, [C.startLine.c.map((v, i) => v - C.startLine.down[i] * 4), C.finishLine.c.map((v, i) => v + C.finishLine.down[i] * 4)], 12);
    run = sentOf(a.ws, "skiRun").at(-1);
    assert.equal(run.ok, false);
    assert.match(run.why, /gates missed/);
    // a warp mid-run: no time
    w.ski_(a, [[hut.x, hut.z]], 30, SKI_ANIM.lift, 9);
    w.ski_(a, w.courseLine().slice(0, 6), 12);
    a.ws.msg({ t: "region", region: SKI_REGION });
    const end = C.finishLine.c.map((v, i) => v + C.finishLine.down[i] * 6);
    a.at = [end[0], M.heightAt(end[0], end[1]), end[1]];
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: SKI_ANIM.ski });
    assert.equal(sentOf(a.ws, "skiRun").filter((m) => m.ok).length, 2, "the warp to the finish didn't finish anything");
    const board = w.ski.board();
    assert.equal(board.slalom.all[0].account, 9);
    assert.equal(board.slalom.all[0].ms, sentOf(a.ws, "skiRun").find((m) => m.ok).ms, "the best time is the clean one");
  } finally {
    w.done();
  }
});

test("nitro on skis: the rocket pack pushes along the skis on the snow and the way you're going in the air, to 37 m/s at most, eased back down after; not while you're down; its codes the world's", () => {
  const flat = { heightAt: () => 0, normalAt: (x, z, o) => ((o[0] = 0), (o[1] = 1), (o[2] = 0), o) };
  const go = (secs, inp, r) => {
    for (let t = 0; t < secs; t += 1 / 60) r.step(1 / 60, { steer: 0, fwd: 0, jump: false, grab: false, ...inp });
    return r.s.speed;
  };
  const skis = (v = 10) => {
    const r = createRide(flat);
    r.place(0, 0, 0, 0, v);
    return r;
  };
  // two seconds of it on the flat: ~12 m/s² more than the glide
  const lit = go(2, { rocket: true }, skis()), plain = go(2, {}, skis());
  assert.ok(lit - plain > 14, `two seconds of nitro: ${plain.toFixed(1)} → ${lit.toFixed(1)} m/s`);
  // held on, never past rocketMax (under the world's 40 m/s); let go, back to maxSpeed, but not all at once
  const r = skis(20);
  const top = go(6, { rocket: true }, r);
  assert.ok(top > SKI.maxSpeed + 2 && top <= SKI.rocketMax + 1e-9 && SKI.rocketMax < 40, `flat out on nitro: ${top.toFixed(1)} m/s`);
  const after = go(0.1, {}, r);
  assert.ok(after > SKI.maxSpeed + 0.5 && after < top, `just after: ${after.toFixed(1)} m/s`);
  assert.ok(go(3, {}, r) <= SKI.maxSpeed + 1e-9);
  // in the air it pushes the way you're going
  const air = (rocket) => {
    const a = skis(12);
    Object.assign(a.s, { y: 30, vy: 0, onSnow: false });
    go(0.6, { rocket }, a);
    return Math.hypot(a.s.vx, a.s.vz);
  };
  assert.ok(air(true) - air(false) > 4, "in the air");
  // down in a crash: nothing
  const down = skis(10), down2 = skis(10);
  down.crash("tree");
  down2.crash("tree");
  assert.equal(go(1, { rocket: true }, down), go(1, {}, down2));
  // what the world hears: 61–64, on skis and on a board, on the snow and in the air
  assert.deepEqual([SKI_ANIM.nitro, SKI_ANIM.nitroAir, BOARD_ANIM.nitro, BOARD_ANIM.nitroAir].map((a) => ANIMS[a]), ["skiNitro", "skiNitroAir", "boardNitro", "boardNitroAir"]);
  assert.ok(skiAirCode(SKI_ANIM.nitroAir) && skiAirCode(BOARD_ANIM.nitroAir) && !skiAirCode(SKI_ANIM.nitro) && skiAirCode(SKI_ANIM.air));
  assert.ok([61, 62, 63, 64].every(skiNitroCode) && ![SKI_ANIM.ski, SKI_ANIM.air, BOARD_ANIM.air, 60, 65].some(skiNitroCode));
});

test("Send Cup: no nitro in a timed run: a nitro move mid-run ends it with no time, and so does one across the start; tricks in the air on nitro still count", async () => {
  const w = setup();
  try {
    const hut = M.course.hut;
    const a = await w.join(11, [hut.x, hut.y, hut.z]);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: SKI_ANIM.ski });
    const line = w.courseLine();
    w.ski_(a, line.slice(0, 5), 12);
    w.ski_(a, line.slice(5), 12, SKI_ANIM.nitro);
    let run = sentOf(a.ws, "skiRun").at(-1);
    assert.equal(run?.ok, false);
    assert.match(run.why, /nitro/);
    // lit across the start (on a board too): no time either
    w.ski_(a, [[hut.x, hut.z]], 30, SKI_ANIM.lift, 9);
    w.ski_(a, line.slice(0, 3), 12, BOARD_ANIM.nitro);
    w.ski_(a, line.slice(3), 12);
    assert.equal(sentOf(a.ws, "skiRun").filter((m) => m.ok).length, 0, "no time for a run that started on nitro");
    // and without it, a time
    w.ski_(a, [[hut.x, hut.z]], 30, SKI_ANIM.lift, 9);
    w.ski_(a, line, 12);
    assert.equal(sentOf(a.ws, "skiRun").at(-1).ok, true);
    // a trick off a kicker with the pack lit: the air moves still bear it out
    const xl = PARK.kickers.find((k) => k[1] === "XL");
    const p = M.along("send-park", xl[0] + 12, xl[2]);
    a.ws.msg({ t: "region", region: SKI_REGION });
    a.at = [p.x, M.heightAt(p.x, p.z), p.z];
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: SKI_ANIM.nitro });
    const N = 22;
    for (let i = 1; i <= N; i++) {
      const k = i / N, q = M.along("send-park", xl[0] + 12 + 24 * k, xl[2]);
      a.at = [q.x, M.heightAt(q.x, q.z) + 4 * Math.sin(Math.PI * k) + 0.5, q.z];
      w.clock.advance(STEP);
      a.ws.msg({ t: "mv", p: a.at, ry: 0, a: i === N ? SKI_ANIM.nitro : SKI_ANIM.nitroAir });
    }
    a.ws.msg({ t: "ski", k: "trick", air: 1.45, spin: 0, flip: 0, grab: 0, height: 4.4, clean: true });
    assert.ok(sentOf(a.ws, "skiTrick").at(-1)?.ok, "a nitro air scores");
  } finally {
    w.done();
  }
});

test("Send Cup heats: racers at the hut join, it opens, counts down, goes; a false start is out; results go to the whole instance", async () => {
  const w = setup();
  try {
    const hut = M.course.hut;
    const a = await w.join(11, [hut.x, hut.y, hut.z]);
    const b = await w.join(12, [hut.x + 2, hut.y, hut.z]);
    const c = await w.join(13, [hut.x - 2, hut.y, hut.z]);
    const far = await w.join(14, [M.plaza.lodge.x, M.plaza.lodge.y, M.plaza.lodge.z]);
    for (const p of [a, b, c, far]) p.ws.msg({ t: "mv", p: p.at, ry: 0, a: SKI_ANIM.ski });
    a.ws.msg({ t: "ski", k: "heat" });
    b.ws.msg({ t: "ski", k: "heat" });
    c.ws.msg({ t: "ski", k: "heat" });
    far.ws.msg({ t: "ski", k: "heat" });
    assert.match(sentOf(far.ws, "err").at(-1).msg, /start hut/);
    let heat = sentOf(far.ws, "skiHeat").at(-1);
    assert.equal(heat.state, "open");
    assert.equal(heat.racers.length, 3);
    // c jumps the gun
    w.ski_(c, w.courseLine().slice(0, 2), 10);
    w.clock.advance(HEAT.openMs);
    w.ski.tick();
    assert.equal(sentOf(a.ws, "skiHeat").at(-1).state, "count");
    w.clock.advance(HEAT.countMs);
    w.ski.tick();
    heat = sentOf(a.ws, "skiHeat").at(-1);
    assert.equal(heat.state, "go");
    assert.equal(heat.racers.find((r) => r.id === c.pl.id).result.dnf, "false start");
    const goAt = heat.goAt;
    w.ski_(a, w.courseLine(), 13);
    w.ski_(b, w.courseLine(), 11);
    const done = sentOf(far.ws, "skiHeat").at(-1);
    assert.equal(done.state, "done");
    assert.deepEqual(done.results.map((r) => r.id), [a.pl.id, b.pl.id, c.pl.id], "fastest first, the false start last");
    assert.ok(done.results[0].ms < done.results[1].ms);
    assert.ok(Math.abs(w.clock() - goAt - done.results[1].ms) < 6000, "timed from GO");
    w.clock.advance(HEAT.keepMs);
    w.ski.tick();
    assert.equal(w.ski._heats.size, 0, "a finished heat clears");
  } finally {
    w.done();
  }
});

test("Send Cup heats: a racer whose page drops on the way down keeps their place, and their run goes on from where they were", async () => {
  const w = setup();
  try {
    const hut = M.course.hut, line = w.courseLine(), half = Math.floor(line.length / 2);
    const a = await w.join(11, [hut.x, hut.y, hut.z]);
    let b = await w.join(12, [hut.x + 2, hut.y, hut.z]);
    for (const p of [a, b]) p.ws.msg({ t: "mv", p: p.at, ry: 0, a: SKI_ANIM.ski }), p.ws.msg({ t: "ski", k: "heat" });
    w.clock.advance(HEAT.openMs);
    w.ski.tick();
    w.clock.advance(HEAT.countMs);
    w.ski.tick();
    w.ski_(b, line.slice(0, half), 11);
    const at = b.at;
    b.ws.emit("close");
    w.clock.advance(10_000);
    w.ski.tick();
    assert.ok(!sentOf(a.ws, "skiHeat").at(-1).racers.some((r) => r.result), "nobody is out");
    b = await w.join(12, at);
    b.ws.msg({ t: "mv", p: b.at, ry: 0, a: SKI_ANIM.ski });
    w.ski_(b, line.slice(half), 11);
    assert.equal(sentOf(b.ws, "skiRun").at(-1)?.ok, true, "timed, the wait in it");
    w.ski_(a, line, 13);
    assert.deepEqual(sentOf(a.ws, "skiHeat").at(-1).results.map((r) => r.id).sort(), [a.pl.id, b.pl.id].sort());
  } finally {
    w.done();
  }
});

test("tricks: scored only as far as the kept moves bear them out (air, height, spin); points add up for the day", async () => {
  const w = setup();
  try {
    const xl = PARK.kickers.find((k) => k[1] === "XL");
    const p = M.along("send-park", xl[0] + 12, xl[2]);
    const a = await w.join(21, [p.x, M.heightAt(p.x, p.z), p.z]);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: SKI_ANIM.ski });
    // 1.5 s in the air, 4 m over the snow, turning a full 360 as it goes
    const N = 22;
    for (let i = 1; i <= N; i++) {
      const k = i / N, q = M.along("send-park", xl[0] + 12 + 24 * k, xl[2]);
      a.at = [q.x, M.heightAt(q.x, q.z) + 4 * Math.sin(Math.PI * k) + 0.5, q.z];
      a.ry = Math.atan2(Math.sin(k * Math.PI * 2), Math.cos(k * Math.PI * 2));
      w.clock.advance(STEP);
      a.ws.msg({ t: "mv", p: a.at, ry: a.ry, a: i === N ? SKI_ANIM.ski : SKI_ANIM.air });
    }
    a.ws.msg({ t: "ski", k: "trick", air: 1.45, spin: 360, flip: 0, grab: 0, height: 4.4, clean: true });
    const ok = sentOf(a.ws, "skiTrick").at(-1);
    assert.ok(ok.ok && /360/.test(ok.label), `${ok.label} ${ok.pts}`);
    assert.equal(ok.pts, trickScore({ air: 1.45, spin: 360, height: 4.4 }).pts);
    // the same claim again: that air is spent
    w.clock.advance(600);
    a.ws.msg({ t: "ski", k: "trick", air: 1.45, spin: 360, height: 4.4, clean: true });
    assert.equal(sentOf(a.ws, "skiTrick").filter((m) => m.ok).length, 1);
    // a claim with no air under it, or a 1080 claimed off a straight air: nothing, or only what the moves show
    w.clock.advance(2000);
    a.ws.msg({ t: "ski", k: "trick", air: 2, spin: 1080, flip: 720, height: 9, clean: true });
    assert.equal(sentOf(a.ws, "skiTrick").filter((m) => m.ok).length, 1, "no air moves, no trick");
    for (let i = 1; i <= N; i++) {
      const k = i / N, q = M.along("send-park", xl[0] + 40 + 24 * k, xl[2]);
      a.at = [q.x, M.heightAt(q.x, q.z) + 3 * Math.sin(Math.PI * k), q.z];
      w.clock.advance(STEP);
      a.ws.msg({ t: "mv", p: a.at, ry: 0, a: i === N ? SKI_ANIM.ski : SKI_ANIM.air });
    }
    a.ws.msg({ t: "ski", k: "trick", air: 1.45, spin: 1080, flip: 720, height: 30, clean: true });
    const capped = sentOf(a.ws, "skiTrick").at(-1);
    assert.ok(capped.ok && !/1080/.test(capped.label), `the spin is what the headings turned (${capped.label})`);
    assert.ok(capped.pts < trickScore({ air: 1.45, spin: 1080, flip: 720, height: 30 }).pts);
    assert.equal(capped.total, ok.pts + capped.pts);
    // guests and skiers off the mountains score nothing
    const g = await w.join(0, [p.x, 10, p.z]);
    g.ws.msg({ t: "ski", k: "trick", air: 1.45, spin: 360, height: 4 });
    assert.equal(sentOf(g.ws, "skiTrick").length, 0);
    assert.equal(w.ski.board().tricks.today[0].pts, ok.pts + capped.pts);
  } finally {
    w.done();
  }
});

test("the Send X Park: the Big Air sends three seconds and more, clean; the slopestyle's rails come in every profile and its three booters land; the superpipe's walls send you straight up and back in", () => {
  // the Big Air: straight at it, a long clean air; tucked all the inrun, three seconds and more, still clean
  const ba = M.byId.get("x-big-air"), [sk] = ba.kickers[0];
  const straight = skiDown("x-big-air", { until: sk + 260 }), tucked = skiDown("x-big-air", { until: sk + 260, input: (r) => ({ fwd: r.s.onSnow ? 1 : 0 }) });
  for (const [r, min] of [[straight, 2], [tucked, 3]]) {
    const big = r.tricks.find((t) => t.air > 1.2);
    assert.ok(big && big.air >= min && big.clean && r.crashes.length === 0, `the Big Air: ${JSON.stringify(r.tricks)} ${r.crashes}`);
  }
  assert.ok(tucked.maxH > 9, `high over the landing (${tucked.maxH.toFixed(1)} m)`);
  // the slopestyle: a rail garden (every profile), then three booters a straight run lands
  const ss = M.byId.get("x-slopestyle");
  assert.deepEqual([...new Set(M.rails.filter((r) => r.trail === ss.id).map((r) => r.prof))].sort(), [...RAIL_PROFILES].sort());
  const run = skiDown("x-slopestyle", { from: ss.kickers[0][0] - 60, input: (r) => ({ fwd: 0 }) });
  assert.equal(run.crashes.length, 0, `the slopestyle's booters: ${run.crashes}`);
  assert.ok(run.tricks.filter((t) => t.air > 1.4 && t.clean).length >= 3, `three clean airs (${JSON.stringify(run.tricks.map((t) => t.air))})`);
  // the superpipe: dug in (its walls stand PIPE_WALL over its floor), and up a wall you go straight up and come back in
  const P = M.byId.get("x-superpipe"), mid = M.along(P.id, P.len / 2), wall = M.along(P.id, P.len / 2, PIPE_HALF + 1);
  assert.ok(Math.abs(M.heightAt(wall.x, wall.z) - M.heightAt(mid.x, mid.z) - PIPE_WALL) < 0.6, "its walls' height");
  const ride = createRide({ heightAt: M.heightAt, normalAt: M.normalAt, railAt: M.railAt, pipeAt: M.pipeAt });
  const st = M.along(P.id, P.len / 2, -2);
  ride.place(st.x, M.heightAt(st.x, st.z), st.z, Math.atan2(st.ax + st.dx * 0.25, st.az + st.dz * 0.25), 13);
  let up = 0, outside = 0, landed = null;
  for (let t = 0; t < 6 && !landed; t += 1 / 60) {
    for (const e of ride.step(1 / 60, { steer: 0, fwd: 0 })) if (e.type === "land" && ride.s.air === 0 && up > 0.5) landed = e;
    const pa = M.pipeAt(ride.s.x, ride.s.z);
    if (!ride.s.onSnow) up = Math.max(up, ride.s.y - M.heightAt(ride.s.x, ride.s.z));
    if (!pa || Math.abs(pa.l) > PIPE_HALF + 0.5) outside++;
  }
  assert.ok(up > 1.5 && outside === 0 && landed, `vert: ${up.toFixed(1)} m up out of the pipe, back in (${outside} steps out over its deck)`);
});

test("rails and boxes: you lock on as you come (a 50-50 along it, a boardslide across it), press it, keep your balance or fall off its side; spin on and off; the server names what the moves show", async () => {
  const kink = M.rails.find((r) => r.prof === "kink" && r.kind === "rail");
  assert.ok(kink.pts.length === 4 && kink.pts[1].y === kink.pts[0].y && kink.pts[2].y < kink.pts[1].y, "a kink: level, down, level");
  const rb = M.rails.find((r) => r.prof === "rainbow");
  assert.ok(rb.pts[4].y > (rb.pts[0].y + rb.pts.at(-1).y) / 2 + 0.6, "a rainbow arches over the slope");
  // ride onto a rail from just up the slope of it, facing along it (or turned across it), holding a press or balancing
  const T = M.byId.get(kink.trail);
  function slide(r, { turn = 0, press = 0, balance = true } = {}) {
    const ride = createRide({ heightAt: M.heightAt, normalAt: M.normalAt, railAt: M.railAt });
    const dir = Math.atan2(r.pts[1].x - r.pts[0].x, r.pts[1].z - r.pts[0].z), back = 3;
    const x = r.pts[0].x - Math.sin(dir) * back, z = r.pts[0].z - Math.cos(dir) * back;
    ride.place(x, r.pts[0].y + 0.9, z, dir, 9);
    ride.s.onSnow = false;
    ride.s.vy = 0;
    ride.s.spin = turn;
    let trick = null, onIt = 0;
    for (let t = 0; t < 8 && !trick; t += 1 / 60) {
      const inp = { steer: ride.s.rail && balance ? Math.max(-1, Math.min(1, -ride.s.bal * 3)) : 0, fwd: ride.s.rail ? press : 0 };
      for (const e of ride.step(1 / 60, inp)) if (e.type === "land") trick = e.trick ?? { label: "", rail: 0 };
      if (ride.s.rail) onIt++;
    }
    return { trick, onIt };
  }
  const fifty = slide(kink);
  assert.ok(fifty.trick?.slide === "5050" && /^50-50 on the kinked rail/.test(fifty.trick.label) && fifty.trick.clean, `a 50-50 down the kink: ${JSON.stringify(fifty.trick)}`);
  const across = slide(kink, { turn: Math.PI / 2 });
  assert.ok(/slide on the kinked rail/.test(across.trick?.label) && ["board", "lip"].includes(across.trick.slide) && across.trick.clean, `across it, and square to land: ${JSON.stringify(across.trick)}`);
  const pressed = slide(kink, { press: 1 });
  assert.ok(/^Nose press/.test(pressed.trick?.label), `a nose press: ${pressed.trick?.label}`);
  const box = M.rails.find((r) => r.kind === "box" && r.prof === "flat");
  const fell = slide(M.rails.find((r) => r.hlen >= 15), { balance: false });
  assert.ok(fell.trick && !fell.trick.clean, `left to tip, you fall off its side (sketchy): ${JSON.stringify(fell.trick)}`);
  assert.ok(slide(box).trick?.label.includes("flat box"), "a flat box");
  // the server: a boardslide claimed along the rail is a 50-50; across it, it stands
  const w = setup();
  try {
    const a = await w.join(23, [kink.pts[0].x, kink.pts[0].y + 1, kink.pts[0].z]);
    const dir = Math.atan2(kink.pts[1].x - kink.pts[0].x, kink.pts[1].z - kink.pts[0].z);
    const glide = (ry0) => {
      for (let i = 0; i <= 16; i++) {
        const d = (kink.hlen * i) / 16, k = Math.min(kink.at.length - 2, kink.at.findIndex((v) => v >= d) - 1 < 0 ? 0 : kink.at.findIndex((v) => v >= d) - 1);
        const p = kink.pts[Math.max(0, k)], q = kink.pts[Math.max(1, k + 1)], f = Math.max(0, Math.min(1, (d - kink.at[Math.max(0, k)]) / (kink.at[Math.max(1, k + 1)] - kink.at[Math.max(0, k)])));
        a.at = [p.x + (q.x - p.x) * f, p.y + (q.y - p.y) * f, p.z + (q.z - p.z) * f];
        w.clock.advance(STEP);
        a.ws.msg({ t: "mv", p: a.at, ry: ry0, a: SKI_ANIM.ski });
      }
    };
    glide(dir);
    a.ws.msg({ t: "ski", k: "trick", air: 0, rail: 1.4, railKind: "rail", slide: "board", height: 0, clean: true });
    const along = sentOf(a.ws, "skiTrick").at(-1);
    assert.ok(along.ok && /^50-50 on the kinked rail/.test(along.label), `along it: ${along.label}`);
    w.clock.advance(3000);
    glide(dir + Math.PI / 2);
    a.ws.msg({ t: "ski", k: "trick", air: 0, rail: 1.4, railKind: "rail", slide: "lip", height: 0, clean: true });
    const lip = sentOf(a.ws, "skiTrick").at(-1);
    assert.ok(lip.ok && /^Lipslide on the kinked rail/.test(lip.label), `across it: ${lip.label}`);
  } finally {
    w.done();
  }
});

test("trick names: rails (spin on, slide, press, spin off), corks", () => {
  assert.equal(trickScore({ rail: 1.2, slide: "board", spinOn: 270, spin: 270, prof: "kink", railKind: "rail" }).label, "270 on Boardslide on the kinked rail to 270 out");
  assert.equal(trickScore({ rail: 1, slide: "5050", slideSw: true, prof: "down", railKind: "box" }).label, "Switch 50-50 on the down box");
  assert.equal(trickScore({ rail: 1, slide: "5050", press: 0.8, pressKind: 1, prof: "rainbow", railKind: "box", spin: 180 }).label, "Tail press on the rainbow box to 180 out");
  assert.equal(trickScore({ rail: 1, slide: "lip", spin: 90, prof: "flat", railKind: "rail" }).label, "Lipslide on the flat rail", "a slide across turns back square by itself: no spin off");
  const cork = trickScore({ air: 3, spin: 1080, flip: 720, height: 9 });
  assert.equal(cork.label, "Double Cork 1080");
  assert.ok(cork.pts > trickScore({ air: 3, spin: 1080, height: 9 }).pts + trickScore({ air: 3, flip: 720, height: 9 }).pts - trickScore({ air: 3, height: 9 }).pts);
  assert.equal(trickScore({ air: 2, spin: 720, flip: 360, board: true, spinDir: 1, stance: -1 }).label, "Backside Cork 720");
  assert.equal(trickScore({ air: 2, spin: 180, flip: 360 }).label, "Backflip 180", "a half spin with a flip isn't a cork");
});

test("snowboard: chosen at the Lodge and cleaned like the skis; its codes after the jet ski's; its feel, its grabs and spins; the server scores its air", async () => {
  // the gear: skis or a board, the board's every field in its list or range
  const d = defaultGear({});
  assert.equal(d.ride, "ski");
  const g = cleanGear({ ride: "board", board: { style: "freestyle", shape: "swallow", pattern: "flame", color: "#FF0000", len: 999, width: 1, bindings: "rear", bindColor: "#00ff00", stance: "goofy" } });
  assert.deepEqual([g.ride, g.board.style, g.board.shape, g.board.pattern, g.board.color, g.board.len, g.board.width, g.board.bindings, g.board.stance], ["board", "freestyle", "swallow", "flame", "#ff0000", GEAR.board.len[1], GEAR.board.width[0], "rear", "goofy"]);
  const bad = cleanGear({ ride: "sled", board: { stance: "sideways", shape: "round", len: "long" } });
  assert.deepEqual([bad.ride, bad.board.stance, bad.board.shape, bad.board.len], ["ski", "regular", "twin", d.board.len]);
  // its animation codes come after the jet ski's (17): riding, in the air, a crash, on a chairlift
  assert.deepEqual([BOARD_ANIM.ski, BOARD_ANIM.air, BOARD_ANIM.crash, BOARD_ANIM.lift], [18, 19, 20, 21]);
  assert.deepEqual(ANIMS.slice(17, 22), ["ride", "board", "boardAir", "boardCrash", "boardLift"]);
  // its feel: a board pops higher off the flat and turns quicker than skis
  const flat = { heightAt: () => 0, normalAt: (x, z, o) => ((o[0] = 0), (o[1] = 1), (o[2] = 0), o) };
  const hop = (kind) => {
    const r = createRide({ ...flat, kind });
    r.place(0, 0, 0, 0, 6);
    r.step(1 / 60, { steer: 0, fwd: 0, jump: true, grab: false });
    let top = 0;
    for (let i = 0; i < 90; i++) r.step(1 / 60, { steer: 0, fwd: 0, jump: false, grab: false }), (top = Math.max(top, r.s.y));
    return top;
  };
  assert.ok(hop("board") > hop("ski") * 1.15, "a board pops higher");
  const turn = (kind) => {
    const r = createRide({ ...flat, kind });
    r.place(0, 0, 0, 0, 4);
    for (let i = 0; i < 30; i++) r.step(1 / 60, { steer: 1, fwd: 0, jump: false, grab: false });
    return Math.abs(r.s.heading);
  };
  assert.ok(turn("board") > turn("ski"), "and turns quicker");
  const r = createRide({ ...flat });
  r.setKind("board", -1);
  assert.equal(r.kind, "board");
  // its tricks: board grabs, frontside or backside spins (by the way round and the stance)
  assert.match(trickScore({ air: 1, grab: 0.5, grabKind: 2, board: true }).label, /Method grab/);
  assert.match(trickScore({ air: 1, spin: 360, board: true, stance: 1, spinDir: 1 }).label, /Frontside 360/);
  assert.match(trickScore({ air: 1, spin: 360, board: true, stance: -1, spinDir: 1 }).label, /Backside 360/);
  assert.equal(trickScore({ air: 1, spin: 360, board: true }).pts, trickScore({ air: 1, spin: 360 }).pts, "the same points as on skis");
  // the server: a board's air (code 19) counts as air, its claim named the board's way
  const w = setup();
  try {
    const xl = PARK.kickers.find((k) => k[1] === "XL");
    const p = M.along("send-park", xl[0] + 12, xl[2]);
    const a = await w.join(23, [p.x, M.heightAt(p.x, p.z), p.z]);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: BOARD_ANIM.ski });
    const N = 22;
    for (let i = 1; i <= N; i++) {
      const k = i / N, q = M.along("send-park", xl[0] + 12 + 24 * k, xl[2]);
      a.at = [q.x, M.heightAt(q.x, q.z) + 4 * Math.sin(Math.PI * k) + 0.5, q.z];
      a.ry = Math.atan2(Math.sin(k * Math.PI * 2), Math.cos(k * Math.PI * 2));
      w.clock.advance(STEP);
      a.ws.msg({ t: "mv", p: a.at, ry: a.ry, a: i === N ? BOARD_ANIM.ski : BOARD_ANIM.air });
    }
    a.ws.msg({ t: "ski", k: "trick", air: 1.45, spin: 360, grab: 0.6, grabKind: 0, height: 4.4, clean: true, board: true, stance: 1, spinDir: -1 });
    const ok = sentOf(a.ws, "skiTrick").at(-1);
    assert.ok(ok.ok && /Backside 360/.test(ok.label) && /Indy grab/.test(ok.label), ok.label);
  } finally {
    w.done();
  }
});

test("Sky Gondolas: a line from the Send Town Sky Port to every ski area's Sky Dock, each with its own name; riding one is its own code", () => {
  assert.equal(GONDOLAS.length, M.areas.length);
  assert.deepEqual(new Set(GONDOLAS.map((g) => g.area)), new Set(M.areas.map((A) => A.id)), "one line to every area");
  for (const key of ["id", "name", "dock"]) assert.equal(new Set(GONDOLAS.map((g) => g[key])).size, GONDOLAS.length, `every line's ${key} its own`);
  for (const g of GONDOLAS) {
    assert.match(g.color, /^#[0-9a-f]{6}$/i);
    const A = M.areas.find((x) => x.id === g.area);
    assert.ok(A.spots.gondola && Math.abs(A.spots.gondola.y - A.spec.base) < 0.3, `${g.id}: its dock on ${A.id}'s plaza`);
  }
  // a cabin's floor and seat under its cable; the Sky Port's bays over Send Town's roofs (measured: none past 22 m near it)
  assert.ok(SKY_PORT.seat < SKY_PORT.floor && SKY_PORT.floor - SKY_PORT.seat > 0.3, "a seat over the cabin's floor");
  assert.ok(SKY_PORT.height - SKY_PORT.floor > 20, "the bays' cabins over the town's roofs");
  assert.ok(SKY_PORT.dockRope - SKY_PORT.floor > 1 && SKY_PORT.dockRope - SKY_PORT.floor < 2, "a dock's cabins at its loading deck");
  assert.equal(GONDOLA_ANIM, 22);
  assert.equal(ANIMS[GONDOLA_ANIM], "gondola");
});

test("Sky Gondolas in both worlds: Send Town's Sky Port by the Launchpad in the Playground; in Sendy Universe the palace's Ascension Deck, every line out from its rim high over the palace and the city", async () => {
  const { buildLayout } = await import("../../public/js/meta/layout.js");
  const { buildSpiral } = await import("../../public/js/meta/layout-spiral.js");
  const { MAP } = await import("../../public/js/engine/art/layout.js");
  const { locationsOf } = await import("../../tools/universe-twins.mjs");
  const read = (rel) => JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", rel), "utf8"));
  const { LOCATIONS, REGIONS } = locationsOf();
  const play = buildLayout(read("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS);
  const uni = buildSpiral(read("public/meta/universe3d.json"), LOCATIONS);
  const sd = summitDock(SKY.doc.bounds);
  assert.ok(Math.hypot(sd.x - M.plaza.gondola.x, sd.z - M.plaza.gondola.z) < 1e-6, "summitDock: Send Summit's dock without the mountains (the quirks keep off the Sky Port with it)");
  const at = skyPortOf(play, M.plaza.gondola);
  assert.equal(at.deck, null);
  assert.ok(Math.abs(Math.hypot(at.x - play.launchpad.x, at.z - play.launchpad.z) - 15) < 1e-9, "the Playground's: 15 m off the Launchpad, as it always was");
  assert.equal(at.town.name, "Send Town");
  // two lines' cabins rounding their wheels never meet: neighbouring bays (in either world) further apart than two
  // cabins' swing round a wheel
  for (const pt of [at, skyPortOf(uni, M.plaza.gondola)]) {
    const bays = GONDOLAS.map((G) => {
      const dk = M.areas.find((A) => A.id === G.area).spots.gondola, a = Math.atan2(dk.x - pt.x, dk.z - pt.z);
      return [pt.x + Math.sin(a) * pt.bayR, pt.z + Math.cos(a) * pt.bayR];
    });
    for (let i = 0; i < bays.length; i++)
      for (let j = i + 1; j < bays.length; j++) assert.ok(Math.hypot(bays[i][0] - bays[j][0], bays[i][1] - bays[j][1]) > 2 * (SKY_PORT.gap + SKY_PORT.cabin.reach), `${GONDOLAS[i].id} and ${GONDOLAS[j].id}'s bays far enough apart`);
  }
  const P = uni.palace, port = skyPortOf(uni, M.plaza.gondola), D = port.deck;
  assert.deepEqual([port.x, port.z, D], [P.x, P.z, P.deck], "the Universe's: the palace's Deck, where everyone arrives");
  assert.equal(port.y + SKY_PORT.height - SKY_PORT.floor, D.y, "a cabin's floor level with the Deck");
  assert.ok(port.bayR - SKY_PORT.gap - SKY_PORT.cabin.reach > D.r + 0.3, "a cabin round a bay's wheel clear of the Deck's rail");
  assert.equal(port.town.name, "Crystal Palace");
  // where you arrive on the Deck is off every line's way out (its bay's gantry and cabins past the rail there)
  const sp = uni.launchpad.spawn, sb = Math.atan2(sp.x - P.x, sp.z - P.z);
  for (const G of GONDOLAS) {
    const dk = M.areas.find((A) => A.id === G.area).spots.gondola, lb = Math.atan2(dk.x - P.x, dk.z - P.z);
    const off = Math.abs(((((sb - lb) * 180) / Math.PI + 540) % 360) - 180);
    assert.ok(off > 15, `where you arrive is ${off.toFixed(0)}° off the ${G.id}'s line`);
  }
  const sag = (L, k) => 0.012 * L * 4 * k * (1 - k);
  for (const G of GONDOLAS) {
    const dk = M.areas.find((A) => A.id === G.area).spots.gondola;
    let ux = dk.x - port.x, uz = dk.z - port.z;
    const d0 = Math.hypot(ux, uz);
    (ux /= d0), (uz /= d0);
    const bay = { x: port.x + ux * port.bayR, z: port.z + uz * port.bayR, y: port.y + SKY_PORT.height }, L = d0 - port.bayR, dockY = dk.y + SKY_PORT.dockRope;
    let rWas = 0, overCity = null;
    for (let h = 0; h <= L; h += 2) {
      const k = h / L, x = bay.x + ux * h, z = bay.z + uz * h, floor = bay.y + (dockY - bay.y) * k - sag(L, k) - SKY_PORT.floor, r = Math.hypot(x - P.x, z - P.z);
      assert.ok(r >= rWas - 1e-9 && r >= port.bayR - 1e-9, `${G.id}: never back in over the Deck`);
      rWas = r;
      for (const [tr, top] of P.tiers) if (r <= tr + 2) assert.ok(floor - top > 60, `${G.id}: high over the palace's tiers`);
      if (overCity === null && r >= 225) overCity = floor;
    }
    assert.ok(overCity > 60, `${G.id}: a cabin's floor ${overCity.toFixed(0)} m up at the city's edge`);
    // (from the palace's foot, as in Send Town, the Sunset Sky Ride's line ran through the palace's crown)
    if (G.id !== "sunset-sky-ride") continue;
    const lp = uni.launchpad, k0 = 15 / Math.hypot(M.plaza.gondola.x - lp.x, M.plaza.gondola.z - lp.z), ox = lp.x + (M.plaza.gondola.x - lp.x) * k0, oz = lp.z + (M.plaza.gondola.z - lp.z) * k0;
    const old = Math.min(...Array.from({ length: 400 }, (_, i) => Math.hypot(ox + (dk.x - ox) * (i / 399) - P.x, oz + (dk.z - oz) * (i / 399) - P.z)));
    assert.ok(old < P.deck.r, `from the palace's foot its line ran ${old.toFixed(0)} m from the palace's middle`);
  }
});

test("Sky Gondolas over the Send Sky Circuit, in both worlds: every line's cabins clear its deck by a car in the air, no tower on it; no chair lift near it", async () => {
  const { buildLayout } = await import("../../public/js/meta/layout.js");
  const { buildSpiral } = await import("../../public/js/meta/layout-spiral.js");
  const { MAP } = await import("../../public/js/engine/art/layout.js");
  const { locationsOf } = await import("../../tools/universe-twins.mjs");
  const { TRACK: T } = await import("../../public/js/meta/circuit/track.js");
  const read = (rel) => JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", rel), "utf8"));
  const { LOCATIONS, REGIONS } = locationsOf();
  const worlds = { playground: buildLayout(read("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS), universe: buildSpiral(read("public/meta/universe3d.json"), LOCATIONS) };
  const SP = SKY_PORT, n = {}, swing = 0.3; // (a cabin's floor swings this much lower at its corners, rocking on its hanger)
  for (const [world, Lyt] of Object.entries(worlds)) {
    const port = skyPortOf(Lyt, M.plaza.gondola);
    // (what's under a line, as the scene's colliders have it at the most: a 25 m roof anywhere on an island)
    const topAt = (x, z) => Math.max(M.heightAt(x, z), Lyt.islandAt(x, z) != null ? 25 : 0, 0);
    for (const G of GONDOLAS) {
      const dk = M.areas.find((A) => A.id === G.area).spots.gondola, a = Math.atan2(dk.x - port.x, dk.z - port.z);
      const bay = { x: port.x + Math.sin(a) * port.bayR, z: port.z + Math.cos(a) * port.bayR, y: port.y + SP.height };
      const r = gondolaRope({ bay, dock: { x: dk.x, z: dk.z, y: dk.y + SP.dockRope }, topAt, islandAt: (x, z) => Lyt.islandAt(x, z) != null, over: overTrack, high: Boolean(port.deck) });
      let crossed = 0;
      // both ropes, a cabin's whole width either side of each, every metre: over the deck and its barriers, its floor a
      // car's leap (TRACK_CLEAR.car) clear of the deck as banked and the barriers on it; its rope and roof higher still
      for (let h = 0; h <= r.L; h += 1)
        for (const o of [-SP.gap - SP.cabin.reach, -SP.gap, -SP.gap + SP.cabin.reach, SP.gap - SP.cabin.reach, SP.gap, SP.gap + SP.cabin.reach]) {
          const x = r.ux * h + r.wx * o + bay.x, z = r.uz * h + r.wz * o + bay.z, d = T.deckAt(x, z, -1, {});
          if (d.i < 0 || Math.abs(d.off) > T.half + 1) continue;
          crossed++;
          const floor = r.ropeAt(h) - SP.floor - 0.2 - swing;
          assert.ok(floor - (d.y + 1.1) >= TRACK_CLEAR.car, `${world} ${G.id}: its cabins ${(floor - d.y - 1.1).toFixed(1)} m over the track's deck and barriers ${h} m out`);
        }
      assert.ok(crossed > 0, `${world} ${G.id} crosses the track (the sweep sees it)`);
      for (const p of r.sup.filter((q) => q.tower)) {
        const x = bay.x + r.ux * p.h, z = bay.z + r.uz * p.h, d = T.nearest(x, z, -1, {});
        assert.ok(d.i < 0 || Math.abs(d.off) > T.half + TRACK_CLEAR.side - 1e-6, `${world} ${G.id}: a tower ${Math.abs(d.off).toFixed(1)} m off the track's line (off the deck and lanes)`);
        assert.equal(overTrack(x, z), -Infinity, `${world} ${G.id}: no tower on the deck or the apron`);
      }
      n[world] = (n[world] ?? 0) + 1;
    }
  }
  assert.deepEqual(n, { playground: GONDOLAS.length, universe: GONDOLAS.length });
  // the chair lifts are on the mountains, all of them well off the track
  for (const L of M.lifts)
    for (let dist = 0; dist <= L.len; dist += 5) {
      const c = L.centre(dist, {}), d = T.nearest(c.x, c.z, -1, {});
      assert.ok(d.i < 0 || Math.abs(d.off) > T.half + 40, `${L.id} ${Math.round(dist)} m up: ${Math.abs(d.off).toFixed(0)} m off the track`);
    }
});

test("Sky Gondola gates in the Ascension Deck's railing: the rail open at each line's way out (walk through to its E), closed between, each gate clear of the stair, the spawn, the Descend beacon and the portals", async () => {
  const THREE = await import("three");
  const { buildSpiral } = await import("../../public/js/meta/layout-spiral.js");
  const { createColliders } = await import("../../public/js/meta/collide.js");
  const { buildPalace } = await import("../../public/js/meta/palace.js");
  const { stairPath } = await import("../../public/js/meta/palace-stair.js");
  const { locationsOf } = await import("../../tools/universe-twins.mjs");
  const read = (rel) => JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", rel), "utf8"));
  const L = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS), C = createColliders(L);
  buildPalace(new THREE.Group(), L, C, {});
  const P = L.palace, D = P.deck, gates = deckGates(D), pol = (b, r) => [D.x + Math.sin((b * Math.PI) / 180) * r, D.z - Math.cos((b * Math.PI) / 180) * r];
  assert.equal(gates.length, GONDOLAS.length);
  // a gate is where its line leaves: the line's own bearing from the Deck's middle to its dock
  for (const g of gates) {
    const dk = M.areas.find((A) => A.id === GONDOLAS.find((G) => G.id === g.id).area).spots.gondola;
    const b = ((Math.atan2(dk.x - D.x, -(dk.z - D.z)) * 180) / Math.PI + 360) % 360;
    assert.ok(Math.abs(((b - g.b + 540) % 360) - 180) < 0.01, `${g.id}'s gate on its line`);
  }
  // walking out from the Deck's middle along each gate's bearing: nothing stops you short of the rail's edge, and its
  // E (index.js: DECK_GATE.rail + 0.6 in from the rim) is on the way
  const walk = (b, r1) => {
    const pos = new THREE.Vector3();
    for (let r = 13; r <= r1; r += 0.2) {
      const [x, z] = pol(b, r);
      pos.set(x, D.y, z);
      if (C.push(pos, 0.45, D.y, D.y + 1.8)) return r;
    }
    return null;
  };
  for (const g of gates) assert.equal(walk(g.b, D.r - 0.3), null, `${g.id}: walk through the gate (blocked at ${walk(g.b, D.r - 0.3)?.toFixed(1)} m)`);
  // between two gates (and off the stair's opening) the rail still stops you
  const stair = (P.stair ?? stairPath(P)).deckGap, all = [...gates.map((g) => g.b), (stair[0] + stair[1]) / 2].sort((a, b) => a - b);
  for (let i = 0; i < all.length; i++) {
    const b0 = all[i], b1 = i + 1 < all.length ? all[i + 1] : all[0] + 360, mid = (b0 + b1) / 2;
    assert.ok(walk(mid % 360, D.r + 0.5) !== null, `the rail closed at ${(mid % 360).toFixed(0)}°`);
  }
  // clear of what else stands on the Deck: the stair's opening, where you arrive, the Descend beacon, the portals
  const sp = L.launchpad.spawn, down = [D.x, D.z - (D.r - 5)];
  for (const g of gates) {
    assert.ok(Math.abs(((g.b - (stair[0] + stair[1]) / 2 + 540) % 360) - 180) > (stair[1] - stair[0]) / 2 + g.half + 2, `${g.id}: off the stair's opening`);
    const [ex, ez] = pol(g.b, D.r - DECK_GATE.rail - 0.6);
    assert.ok(Math.hypot(ex - sp.x, ez - sp.z) > 4.5, `${g.id}: its E away from where you arrive`);
    assert.ok(Math.hypot(ex - down[0], ez - down[1]) > 5.8, `${g.id}: away from the Descend beacon`);
    for (const p of L.portals.filter((q) => q.deck)) assert.ok(Math.hypot(ex - p.x, ez - p.z) > 4, `${g.id}: away from the ${p.id} portal`);
  }
});

test("Sky Gondola cabin (cabin.js): a Sendling in the widest piece of every slot sits inside it, sat on its bench; two cabins pass with room between; drawn in three", async () => {
  const { CABIN, cabinGeometries, insideAt } = await import("../../public/js/meta/ski/cabin.js");
  assert.equal(CABIN.floor, SKY_PORT.floor);
  assert.equal(CABIN.seat.y, -SKY_PORT.seat);
  // what a seated Sendling reaches round its root (m, measured in the cabin, its every vertex as posed: the widest
  // pieces of each slot, tools/cabin-fit-steps.js): its body, a tree-topper hat on it, a space suit's pack behind it,
  // a pebble pet at its left, a flag in its right hand, its boots
  const REACH = {
    body: [[-0.75, 0.75], [-0.11, 1.75], [-0.72, 0.42]],
    pack: [[-0.35, 0.35], [0, 1.1], [-1.19, -0.72]],
    pet: [[-1.51, -0.98], [0, 0.6], [-0.57, -0.25]],
    flag: [[0.73, 1.13], [-0.3, 1.0], [-0.3, 0.15]],
    boots: [[-0.46, 0.46], [-0.65, 0.2], [-0.2, 0.76]],
  };
  const Din = CABIN.d * 0.985 - 0.08, s = CABIN.seat;
  for (const [what, [[x0, x1], [y0, y1], [z0, z1]]] of Object.entries(REACH))
    for (const x of [x0, x1])
      for (const y of [y0, y1])
        for (const z of [z0, z1]) {
          const cx = s.x + x, cy = s.y + y, cz = s.z + z;
          assert.ok(cy > -CABIN.floor + 0.08 && cy < -CABIN.floor + CABIN.h - 0.08, `${what}: over the floor, under the ceiling (${cy.toFixed(2)})`);
          assert.ok(Math.abs(cz) < Din - 0.08 && Math.abs(cx) < insideAt(cz) - 0.08, `${what}: inside the walls at (${cx.toFixed(2)}, ${cz.toFixed(2)})`);
        }
  // the seat under the root: the back bench's top, its seat round the root
  assert.ok(Math.abs(-CABIN.floor + CABIN.bench.up - s.y) < 1e-9);
  assert.ok(CABIN.bench.back < s.z - 0.72 && CABIN.bench.back + CABIN.bench.depth > s.z, "the bench under the body, its back behind it");
  const { frame, glass, stripe } = cabinGeometries();
  for (const g of [frame, glass, stripe]) g.computeBoundingBox();
  assert.ok(frame.attributes.color, "the frame painted in its own colours (one draw)");
  assert.ok(frame.attributes.position.count < 5000, `a cabin's frame light enough to draw ~90 of (${frame.attributes.position.count} vertices)`);
  const wide = Math.max(...[frame, glass, stripe].map((g) => Math.max(-g.boundingBox.min.x, g.boundingBox.max.x)));
  assert.ok(wide <= SKY_PORT.cabin.reach + 1e-6, `its widest half (${wide.toFixed(2)} m) is SKY_PORT.cabin.reach`);
  assert.ok(Math.max(-frame.boundingBox.min.z, frame.boundingBox.max.z) <= SKY_PORT.cabin.d + 0.1);
  assert.ok(2 * SKY_PORT.gap - 2 * SKY_PORT.cabin.reach >= 0.4, "two cabins passing on a line's two ropes, 0.4 m or more apart");
  assert.ok(frame.boundingBox.max.y < 0.3 && frame.boundingBox.min.y > -CABIN.floor - 0.3, "hung from the grip");
});

test("GET/POST /api/rh/meta/ski: the boards with names; your gear saved (cleaned) and shown to your instance; guests can't save", async () => {
  const w = setup();
  const m = { ski: w.ski, facts: fakeFacts(), world: w.world, limit: rateLimiter(w.clock) };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if ((await skiRoute(m, req, res, url, { account: Number(req.headers["x-account"] ?? 0) })) === false) res.writeHead(404).end();
    } catch (e) {
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, account, body) => {
    const res = await fetch(base + "/api/rh/meta/ski", { method, headers: { "x-account": String(account), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    const lodge = M.plaza.lodge;
    const a = await w.join(31, [lodge.x, lodge.y, lodge.z]);
    const b = await w.join(32, [lodge.x + 2, lodge.y, lodge.z]);
    let r = await call("POST", 31, { gear: { suit: { style: "race", color: "#FF2BD6" }, skis: { len: 182 } } });
    assert.equal(r.status, 200);
    assert.equal(r.body.gear.suit.color, "#ff2bd6");
    assert.equal(r.body.gear.skis.len, 182);
    assert.equal(sentOf(b.ws, "look").at(-1).ski.suit.style, "race");
    assert.equal((await call("POST", 0, { gear: {} })).status, 401);
    assert.equal((await call("POST", 31, { gear: "nope" })).status, 400);
    r = await call("GET", 31);
    assert.equal(r.body.me.gear.suit.style, "race");
    assert.deepEqual(r.body.slalom, { all: [], today: [] });
    assert.ok(Array.isArray(r.body.tricks.today));
    assert.equal((await call("GET", 0)).body.me, undefined);
    void a;
  } finally {
    server.close();
    w.done();
  }
});

test("hopping on out on the line: by a chairlift (on the snow under it or flying by) a chair right there, by a gondola's cable a cabin; never in a station's own stretch", async () => {
  const { gondolaHop, HOP, liftHop, rideLeft } = await import("../../public/js/meta/ski/hop.js");
  for (const L of M.lifts) {
    const b = L.path[0], ux = -L.down[0], uz = -L.down[1], [ax, az] = L.across;
    const on = (dist, off = 0) => ({ x: b.x + ux * dist + ax * off, z: b.z + uz * dist + az * off });
    const mid = L.len / 2, p = on(mid, 6), c = L.centre(mid, {});
    const n = liftHop(L, p.x, M.heightAt(p.x, p.z), p.z);
    assert.ok(n && Math.abs(n.dist - mid) < 0.01, `${L.id}: on the snow 6 m off its line, halfway up`);
    assert.ok(Math.hypot(n.x - c.x, n.z - c.z) < 0.02 && Math.abs(n.y - c.y) < 0.05, `${L.id}: the hop is on the line itself`);
    assert.ok(liftHop(L, p.x, c.y + 2, p.z), `${L.id}: flying by, level with the chairs`);
    assert.equal(liftHop(L, p.x, c.y + HOP.lift.over + 1, p.z), null, `${L.id}: high over it`);
    const far = on(mid, HOP.lift.across + 1);
    assert.equal(liftHop(L, far.x, M.heightAt(far.x, far.z), far.z), null, `${L.id}: too far to the side`);
    for (const d of [LIFT.load, HOP.lift.ends - 1, L.len - HOP.lift.ends + 1]) {
      const q = on(d);
      assert.equal(liftHop(L, q.x, M.heightAt(q.x, q.z), q.z), null, `${L.id}: ${d} m up is a station's own (its loading spot or its top)`);
    }
  }
  // a gondola's line: 600 m out from its bay along +x, the rope 40 m up (a cabin's floor SKY_PORT.seat under it)
  const g = { bay: { x: 0, z: 0, y: 24 }, ux: 1, uz: 0, wx: 0, wz: 1, L: 600, ropeAt: () => 40 };
  assert.deepEqual(gondolaHop(g, 300, 38, 3), { h: 300, x: 300, z: 0, y: 40 });
  assert.ok(gondolaHop(g, 300, 40 - SKY_PORT.seat - HOP.gondola.under + 0.5, -9), "flying by just under the cabins");
  assert.equal(gondolaHop(g, 300, 10, 0), null, "on the ground far under it");
  assert.equal(gondolaHop(g, 300, 38, HOP.gondola.across + 1), null, "too far to the side");
  assert.equal(gondolaHop(g, 300, 40 + HOP.gondola.over + 1, 0), null, "high over it");
  assert.equal(gondolaHop(g, HOP.gondola.ends - 1, 38, 0), null, "at the Sky Port: its own E");
  assert.equal(gondolaHop(g, 600 - HOP.gondola.ends + 1, 38, 0), null, "at the dock: its kiosk's E");
  assert.equal(rideLeft(() => 2, 0, 10), 5);
  assert.equal(rideLeft(() => 2, 0, 10.5), 5.25);
});

// the owner, 2026-12-08: "When hitting E on Gondola, make sure users are allowed to pick where they want to go first
// before riding": every gondola boarding spot asks where to (meta.stopCard, stop-card.js) before rideGondola; the card
// frees the mouse and owns its Esc like a portal's card
test("gondola: E asks where to first, at every boarding spot", async () => {
  const META = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/js");
  const src = (f) => readFileSync(path.join(META, f), "utf8");
  const ski = src("meta/ski/index.js");
  const spots = [...ski.matchAll(/meta\.interact\.add\(\{ id: `ski:(bay|dock|hop):\$\{[^}]+\}`[^\n]*|meta\.interact\.add\(\{ id: "ski:sky-port"[^\n]*/g)].map((m) => m[0]).filter((x) => !x.includes("ski:hop:${L.id}")); // (a chairlift: one stop, its top)
  assert.equal(spots.length, 4, "the Deck's gates, the docks' kiosks, out on a line, the Sky Port's foot");
  for (const s of spots) {
    assert.doesNotMatch(s, /onInteract: \(\) => rideGondola/, `straight into a cabin without asking: ${s.slice(0, 80)}`);
    assert.match(s, /onInteract: \(\) => (askPort|askDock|hopGondola)\(/, s.slice(0, 80));
  }
  assert.match(ski, /function askStops\(key, spec, ride\)[\s\S]*?card\.open\(/, "the card opens before the ride");
  assert.match(src("meta/controls.js"), /cursorUp = [^\n]*\.stop-card:not\(\[hidden\]\)/, "the cursor is free while it's up");
  assert.match(src("engine/input.js"), /overlay = [^\n]*\.stop-card:not\(\[hidden\]\)/, "its Esc is its own");
  // (all its stops in view on every screen: two beside each other, each with its ride's time and a word of what's there)
  const { AREAS } = await import("../../public/js/meta/ski/resort.js");
  for (const A of AREAS) assert.ok(A.say && A.say.length <= 13 && A.name.length <= 18, `${A.id}: "${A.say}" fits under its name on a phone`);
  assert.match(src("meta/stop-card.js"), /h\("span\.stop-card-time", s\.time\)[^\n]*s\.say \?\? s\.about/);
  const css = src("../css/meta-stops.css");
  assert.match(css, /\.stop-card-list \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(css, /text-overflow|ellipsis/, "nothing of it is cut off");
  const { rideTime } = await import("../../public/js/meta/ski/hop.js");
  assert.equal(rideTime(44.6), "45 s");
  assert.equal(rideTime(92.4), "92 s", "short: two lines of it fit a phone's card");
  assert.equal(rideTime(130), "2 min 10 s");
  assert.equal(rideTime(120), "2 min");
  assert.equal(rideTime(null), "");
});
