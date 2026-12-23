// Lily pads on the sea (public/js/meta/sea/lilyplan.js, sea/lilies.js), in both worlds: Sendy Universe's islands
// (layout3d.json) and the Crystal Palace's districts (universe3d.json). The paths stand where no bridge is and clear of
// everything past the islands; every hop of every path is made by player.js itself (a walk and a run, on the waves, from
// one shore to the other, never once in the water); a pad bounces you like a cloud, never faster than the server lets
// anyone climb; and the frogs have homes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLayout, segDist } from "../../public/js/meta/layout.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { MAP } from "../../public/js/engine/art/layout.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { CROSSINGS, LILY, bounceReach, fieldMinOf, keepOutsOf, padBounce, padHits, planLilies } from "../../public/js/meta/sea/lilyplan.js";
import { apexOf } from "../../public/js/meta/cloudsky.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { createPlayer, TUNE } from "../../public/js/meta/player.js";
import { createSwim } from "../../public/js/meta/swim.js";
import { WATER_Y, waveHeight } from "../../public/js/meta/waves.js";
import { stadiumsOf } from "../../public/js/meta/sports/stadiums.js";
import { COURSE } from "../../public/js/meta/jetski/course.js";
import { BEACH } from "../../public/js/meta/terrain.js";

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const { LOCATIONS, REGIONS } = locationsOf();
const WORLDS = {
  "Sendy Universe": buildLayout(rd("../../public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS),
  "Crystal Palace": buildSpiral(rd("../../public/meta/universe3d.json"), LOCATIONS),
};
// (round the stadiums each world has: the Universe keeps only the Colosseum out at sea, stadiumsOf)
const keepOutOf = (L) => keepOutsOf({ stadiums: stadiumsOf(L), course: COURSE, beach: BEACH });
const PLANS = Object.fromEntries(Object.entries(WORLDS).map(([name, L]) => [name, planLilies(L, { keepOut: keepOutOf(L) })]));
const MAX_RISE = Number(/maxRise: num\("META_MAX_RISE", (\d+)\)/.exec(readFileSync(new URL("../world.mjs", import.meta.url), "utf8"))[1]);
const DT = 1 / 60;

for (const [name, L] of Object.entries(WORLDS)) {
  const plan = PLANS[name];
  const fmin = fieldMinOf(L);
  test(`lily pads (${name}): 3–4 paths, each between its two islands, none where a bridge is or past the islands (one land: none)`, () => {
    const want = CROSSINGS[L.kind === "spiral" ? "spiral" : "islands"];
    // (Sendy Universe is one land, the owner 2026-12-06: no water between its districts, nothing to hop across)
    if (L.kind === "spiral") return assert.deepEqual([want.length, plan.paths.length], [0, 0]);
    assert.ok(want.length >= 3 && want.length <= 4);
    assert.deepEqual(plan.paths.map((p) => p.id), want.map((c) => c.id), "every crossing fits");
    for (const p of plan.paths) {
      assert.ok(p.pads.length >= LILY.minPads, `${p.id}: ${p.pads.length} pads`);
      // its ends are on its two islands' ground, at the water
      assert.equal(L.regionAt(p.a.x, p.a.z), p.from, `${p.id} starts on ${p.from}`);
      assert.equal(L.regionAt(p.b.x, p.b.z), p.to, `${p.id} ends on ${p.to}`);
      for (const e of [p.a, p.b]) assert.ok(e.y > WATER_Y && e.y <= 0, `${p.id}: an end stands on the ground (${e.y.toFixed(2)})`);
      if (L.groundAt) for (const e of [p.a, p.b]) assert.ok(e.y < -1, `${p.id}: lands on the beach's sand at the water (${e.y.toFixed(2)})`);
    }
    // no two crossings are the same pair
    assert.equal(new Set(plan.paths.map((p) => [p.from, p.to].sort().join())).size, plan.paths.length);
  });

  test(`lily pads (${name}): every pad floats on open water, apart, off every bridge and clear of the stadiums, the jet ski course and Sendy Beach`, () => {
    assert.ok(plan.pads.length > 60 && plan.pads.length < 200, `${plan.pads.length} pads`);
    for (const p of plan.pads) {
      for (const b of L.bridges) assert.ok(segDist(p.x, p.z, b.ax, b.az, b.bx, b.bz) - b.width / 2 - p.r >= LILY.clear.bridge - 1e-6, `pad ${p.i} (${p.kind}) is ${LILY.clear.bridge} m off the ${b.from}–${b.to} bridge`);
      for (const s of stadiumsOf(L)) assert.ok(Math.hypot(p.x - s.at[0], p.z - s.at[1]) > s.R + LILY.clear.keepOut, `pad ${p.i} clear of ${s.name}`);
      for (const g of [...COURSE.gates, ...COURSE.ramps]) assert.ok(Math.hypot(p.x - g.x, p.z - g.z) > 30, `pad ${p.i} clear of the jet ski course`);
      assert.ok(Math.hypot(p.x - 12, p.z + 4) < BEACH.r - LILY.clear.beach, `pad ${p.i} well off Sendy Beach and its surf breaks`);
      // on the water, not the land (a beach's sand under it: under the water, the waves' troughs aside)
      assert.ok(fmin(p.x, p.z) > 0, `pad ${p.i} on the water`);
      if (L.groundAt) assert.ok(L.groundAt(p.x, p.z) <= WATER_Y - LILY.deep + 1e-6, `pad ${p.i} over ${(WATER_Y - L.groundAt(p.x, p.z)).toFixed(2)} m of water`);
      else assert.ok(fmin(p.x, p.z) >= p.r + LILY.rock - 1e-6, `pad ${p.i} off the rock`);
      for (const q of plan.pads) if (q.i > p.i) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= p.r + q.r + 0.1, `pads ${p.i} and ${q.i} apart`);
    }
    // the bridges themselves: still every one there was (the paths are new ways across, never in a bridge's place)
    const pairs = L.bridges.map((b) => [b.from, b.to].sort().join("–"));
    for (const p of plan.paths) assert.ok(!pairs.includes([p.from, p.to].sort().join("–")) || L.bridges.every((b) => p.pads.every((i) => segDist(plan.pads[i].x, plan.pads[i].z, b.ax, b.az, b.bx, b.bz) > 20)), `${p.id} is far from the bridge between the same two`);
  });

  test(`lily pads (${name}): a path's pads are a bounce apart, every hop in reach at a walk`, () => {
    const walk = bounceReach(padBounce(0), TUNE.walk);
    assert.ok(walk > 3.9, `a walk's bounce carries you ${walk.toFixed(2)} m`);
    for (const p of plan.paths) {
      const ps = p.pads.map((i) => plan.pads[i]);
      for (let k = 1; k < ps.length; k++) {
        const d = Math.hypot(ps[k].x - ps[k - 1].x, ps[k].z - ps[k - 1].z), gap = d - ps[k].r - ps[k - 1].r;
        assert.ok(gap >= 0.6, `${p.id} ${k}: ${gap.toFixed(2)} m of water between pads (each its own hop)`);
        assert.ok(d <= walk + ps[k].r - 0.4, `${p.id} ${k}: ${d.toFixed(2)} m middle to middle, a walk's bounce lands on it`);
      }
      const on = Math.hypot(ps[0].x - p.a.x, ps[0].z - p.a.z) - ps[0].r, off = Math.hypot(ps.at(-1).x - p.b.x, ps.at(-1).z - p.b.z) - ps.at(-1).r;
      assert.ok(on > 0.2 && on < 2.6, `${p.id}: ${on.toFixed(2)} m from the shore to its first pad`);
      assert.ok(off > 0.2 && off < 2.6, `${p.id}: ${off.toFixed(2)} m from its last pad ashore`);
    }
  });

  test(`lily pads (${name}): every frog has a home among its group's pads`, () => {
    assert.ok(plan.frogs.length >= 12 && plan.frogs.length <= 40, `${plan.frogs.length} frogs`);
    for (const p of plan.paths) assert.equal(plan.frogs.filter((f) => plan.groups[f.group].id === `path:${p.id}`).length, LILY.frogsPerPath);
    for (const f of plan.frogs) assert.ok(plan.groups[f.group].pads.includes(f.pad));
    for (const g of plan.groups) {
      for (const [i, nb] of Object.entries(g.nb)) for (const j of nb) assert.ok(g.nb[j].includes(Number(i)), `${g.id}: ${i} and ${j} are each other's neighbours`);
      assert.ok(g.pads.some((i) => g.nb[i].length), `${g.id}: somewhere to hop`);
    }
    assert.ok(plan.pads.filter((p) => p.flower).length >= 10, "water lilies in flower");
  });

  // player.js on the world's own ground (the islands, a beach's sand), the sea on its waves, the pads as lilies.js hooks them
  const rig = (t0 = 0, run = false) => {
    const colliders = createColliders(L);
    const events = [];
    const bus = { emit: (n, e = {}) => events.push({ name: n, ...e, p: e.p ? { x: e.p.x, y: e.p.y, z: e.p.z } : null }) };
    const player = createPlayer({ colliders, layout: L, bus });
    let clock = t0;
    const surfaceAt = (x, z) => waveHeight(x, z, clock);
    const hits = padHits(plan.pads, surfaceAt);
    const ret = { id: -1, top: 0, bounce: (h, held, pound) => padBounce(h, held, pound, plan.pads[ret.id].rim) };
    player.hooks.pad = (x, z, y0, y1) => {
      const i = hits.hit(x, z, y0, y1);
      return i < 0 ? null : ((ret.id = i), (ret.top = hits.out.top), ret);
    };
    player.hooks.padBelow = (x, z, y) => hits.below(x, z, y);
    const swim = createSwim({ player, ocean: { surfaceAt, seabedAt: () => -21, rockAt: () => false, fieldMin: fmin }, colliders, layout: L, bus });
    player.hooks.swim = swim.update;
    player.hooks.surface = surfaceAt;
    const input = { move: { x: 0, y: 0 }, runNow: run, jump: false, jumpHeld: false, pound: false, descendHeld: false, nitro: false };
    const step = (camYaw) => {
      clock += DT;
      player.update(DT, input, camYaw);
      input.jump = input.pound = false;
    };
    return { player, events, input, step, swim, hits, surfaceAt };
  };

  for (const [how, run, t0] of [["a walk", false, 0], ["a run", true, 37.3]]) {
    test(`lily pads (${name}): every path hopped end to end at ${how}, on the waves, never once in the water`, () => {
      for (const p of plan.paths) {
        const w = rig(t0, run);
        const pads = p.pads.map((i) => plan.pads[i]);
        w.player.place(p.a.x, p.a.y + 0.05, p.a.z);
        let k = 0, aim = 0; // the next pad still to come (k = pads.length: the far shore), and the one it's making for
        let jumped = false, ok = false, secs = 0;
        const bouncedOn = new Set();
        // off a pad: for the furthest pad (or the shore) a bounce carries you to at this pace, easing off the stick for a
        // nearer one, as a player picks by eye
        const reach = bounceReach(LILY.bounce.min, run ? TUNE.run : TUNE.walk);
        let mag = 1;
        const pick = () => {
          const me = w.player.pos;
          aim = k;
          for (let j = k; j < pads.length; j++) if (Math.hypot(pads[j].x - me.x, pads[j].z - me.z) <= reach + 0.3) aim = j;
          // (up an island's rim: from the last pad, its bounce the higher; onto a beach's sand from wherever it's in reach)
          if (aim === pads.length - 1 && Math.hypot(p.b.x - me.x, p.b.z - me.z) <= reach + 1 && (p.b.y < -0.5 || k === pads.length)) aim = pads.length;
          const tg = aim < pads.length ? pads[aim] : p.b;
          mag = aim < pads.length ? Math.min(1, Math.max(0.25, Math.hypot(tg.x - me.x, tg.z - me.z) / reach)) : 1;
        };
        for (let n = 0; n < 60 * 40 && !ok; n++) {
          const tgt = aim < pads.length ? pads[aim] : p.b;
          const dx = tgt.x - w.player.pos.x, dz = tgt.z - w.player.pos.z, d = Math.hypot(dx, dz);
          // steer for its middle (letting go once over it), and a jump off the shore: nothing held after that
          w.input.move.y = d > 0.25 ? mag : 0;
          w.input.jumpHeld = false;
          if (!jumped && w.player.state.grounded && Math.hypot(w.player.pos.x - p.a.x, w.player.pos.z - p.a.z) > 0.3) (w.input.jump = true), (jumped = true), (w.input.jumpHeld = true);
          const before = w.events.length;
          w.step(Math.atan2(-dx, -dz));
          secs += DT;
          for (const e of w.events.slice(before)) {
            if (e.name === "padBounce") {
              bouncedOn.add(e.pad);
              const at = p.pads.indexOf(e.pad);
              if (at >= 0) (k = Math.max(k, at + 1)), pick();
              assert.ok(e.v <= LILY.bounce.max + 1e-9);
              if (plan.pads[e.pad].rim) assert.ok(e.v >= LILY.rim, "an end pad under a rim throws you over it");
            }
            assert.notEqual(e.name, "swimStart", `${p.id} at ${how}: in the water at pad ${k} (${w.player.pos.x.toFixed(1)}, ${w.player.pos.y.toFixed(2)}, ${w.player.pos.z.toFixed(1)})`);
            assert.notEqual(e.name, "cloudBounce");
          }
          if (k >= pads.length - 1 && w.player.state.grounded && L.regionAt(w.player.pos.x, w.player.pos.z) === p.to && w.player.pos.y > WATER_Y) ok = true;
        }
        assert.ok(ok, `${p.id} at ${how}: ashore on ${p.to} (made it to pad ${k} of ${pads.length})`);
        // a walk lands on every pad; a run may skip one (its bounce carries further) but never two
        if (!run) assert.equal(p.pads.filter((i) => bouncedOn.has(i)).length, pads.length, `${p.id}: every pad at a walk`);
        else assert.ok(p.pads.every((i, j) => j === 0 || bouncedOn.has(i) || bouncedOn.has(p.pads[j - 1])), `${p.id}: never two pads skipped at a run`);
        assert.ok(secs < 30, `${p.id}: across in ${secs.toFixed(1)} s`);
      }
    });
  }

  test(`lily pads (${name}): a pad is a trampoline like a cloud: as high as the fall earned, higher held or pounded; down through it flying; up through it from the water`, () => {
    const pd = plan.paths.length ? plan.pads[plan.paths[0].pads[1]] : [...plan.pads].sort((a, b) => b.r - a.r)[0]; // (one land: a cluster's biggest)
    const w = rig(0);
    // a drop onto it: a padBounce at the fall's speed, never a landing, never a cloud's
    w.player.fly(true);
    w.player.place(pd.x, -2.2 + 6, pd.z, 0, true);
    w.player.fly(false);
    let peak = -Infinity, first = null;
    for (let n = 0; n < 60 * 4 && !first; n++) {
      w.step(0);
      first = w.events.find((e) => e.name === "padBounce");
    }
    assert.ok(first, "bounced");
    assert.equal(first.pad, pd.i);
    assert.ok(Math.abs(first.v - padBounce(first.fallH)) < 1e-9 && first.fallH > 5.5, `fell ${first.fallH.toFixed(2)} m, up at ${first.v.toFixed(1)} m/s`);
    for (let n = 0; n < 60 * 2 && !(w.player.vel.y < 0 && peak > first.top + 1); n++) w.step(0), (peak = Math.max(peak, w.player.pos.y));
    assert.ok(Math.abs(peak - first.top - apexOf(first.v)) < 0.5, `up ${(peak - first.top).toFixed(2)} m (${apexOf(first.v).toFixed(2)} expected)`);
    // left alone: hops at the pad's least, for good (never a landing, never into the water)
    for (let n = 0; n < 60 * 8; n++) w.step(0);
    const later = w.events.filter((e) => e.name === "padBounce");
    assert.ok(later.length >= 5 && later.at(-1).v === LILY.bounce.min, `${later.length} bounces, the last at ${later.at(-1).v.toFixed(1)} m/s`);
    assert.ok(!w.events.some((e) => e.name === "land" || e.name === "swimStart" || e.name === "cloudBounce"));
    // jump held: higher every time, up to the pad's most; a pound adds its own
    w.input.jumpHeld = true;
    for (let n = 0; n < 60 * 8; n++) w.step(0);
    const held = w.events.filter((e) => e.name === "padBounce").at(-1);
    assert.equal(held.v, LILY.bounce.max);
    assert.ok(Math.abs(padBounce(5, false, true) - padBounce(5) - LILY.bounce.pound) < 1e-9 && Math.abs(padBounce(5, true) - padBounce(5) - LILY.bounce.pump) < 1e-9);
    // flying down through it: no bounce, into the sea
    const f = rig(0);
    f.player.fly(true);
    f.player.place(pd.x, 2, pd.z, 0, true);
    f.input.descendHeld = true;
    for (let n = 0; n < 60 * 3; n++) f.step(0);
    assert.ok(!f.events.some((e) => e.name === "padBounce"), "flies through");
    // from the water under it, a hop up through it, then down onto it: a bounce
    const s = rig(0);
    s.player.place(pd.x + 0.2, WATER_Y - 1.2, pd.z, 0, true);
    for (let n = 0; n < 60 * 2; n++) s.step(0);
    assert.ok(s.swim.swimming, "swimming under it");
    s.input.jump = true;
    s.input.jumpHeld = true;
    s.step(0);
    s.player.vel.y = Math.max(s.player.vel.y, 8.6); // (lilies.js lifts a hop out beside a pad this much)
    for (let n = 0; n < 60 * 2; n++) s.step(0);
    assert.ok(s.events.some((e) => e.name === "padBounce" && e.pad === pd.i), "up onto it from the water");
  });
}

test("lily pads: the bounce is a cloud's, lower, and never faster than the server lets anyone climb (no server rule needed)", () => {
  const B = LILY.bounce;
  let last = 0;
  for (const h of [0, 1, 2, 3, 5, 8, 12, 30, 200]) {
    const v = padBounce(h);
    assert.ok(v >= last && v >= B.min && v <= B.max, `${h} m → ${v.toFixed(1)} m/s`);
    last = v;
  }
  assert.equal(padBounce(0), B.min, "a pad always throws you");
  assert.ok(apexOf(padBounce(6)) < 6, "left alone, a bounce comes back lower than the fall");
  assert.equal(padBounce(500, true, true), B.max);
  assert.ok(B.max < MAX_RISE - 5, `the fastest bounce (${B.max} m/s) is well under the server's climb limit (${MAX_RISE} m/s)`);
  assert.ok(apexOf(B.min) > 2.2 + 0.6, `a bounce left alone climbs higher than an island's rim (${apexOf(B.min).toFixed(2)} m up)`);
  assert.ok(apexOf(LILY.rim) > 2.2 + 2 && LILY.rim < B.max, `an end pad under a rim throws you well over it (${apexOf(LILY.rim).toFixed(2)} m up)`);
  assert.equal(padBounce(0, false, false, true), LILY.rim);
  assert.equal(padBounce(500, true, true, true), B.max);
  // only Sendy Universe's paths end under a rim: the Crystal Palace's come ashore on a beach's sand
  assert.ok(PLANS["Sendy Universe"].paths.every((p) => [p.pads[0], p.pads.at(-1)].every((i) => PLANS["Sendy Universe"].pads[i].rim)));
  assert.ok(PLANS["Crystal Palace"].pads.every((p) => !p.rim));
  assert.ok(apexOf(B.max) < 10, `the biggest climbs ${apexOf(B.max).toFixed(1)} m`);
  // a cloud's own and a pad's are told apart: player.js sends a pad's as "padBounce", which the clouds and the weather never hear
  const src = readFileSync(new URL("../../public/js/meta/player.js", import.meta.url), "utf8");
  assert.match(src, /bounceOff\(lily, input, "padBounce"\)/);
  for (const f of ["clouds.js", "weather/quirks.js"]) assert.doesNotMatch(readFileSync(new URL(`../../public/js/meta/${f}`, import.meta.url), "utf8"), /padBounce/);
});
