// What's asked for every tree, flower and square metre of a world while it's built, by a look-up instead of by going through
// everything: the same answers, to the last bit, as the long way gives (road-surface.js, layout-spiral.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contours, segDist } from "../../public/js/meta/layout.js";
import { linesWithin, roadNear, roadSurface } from "../../public/js/meta/road-surface.js";
import { worldLayout } from "../../public/js/meta/world-layout.js";
import { WORLDS } from "../../public/js/meta/worlds.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

const { LOCATIONS, REGIONS } = locationsOf();
const read = (f) => readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
const json = JSON.parse(read(WORLDS.universe.json));
const L = worldLayout(WORLDS.universe.layout, json, LOCATIONS, null, REGIONS);
const roads = Object.values(L.roads).flat();
let seed = 41;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const spot = () => [L.land.x0 + rnd() * L.land.w, L.land.z0 + rnd() * L.land.h];
const nearest = (segs, x, z) => segs.reduce((d, s) => Math.min(d, segDist(x, z, s[0], s[1], s[2], s[3])), Infinity);

test("how far the nearest road is, and whether one's within any distance", () => {
  assert.ok(roads.length > 3000, `${roads.length} pieces of road`);
  const near = roadNear(roads), within = linesWithin(roads);
  let on = 0;
  for (let n = 0; n < 2500; n++) {
    const [x, z] = spot(), d = nearest(roads, x, z);
    assert.equal(near(x, z) < 8 ? near(x, z) : 99, d < 8 ? d : 99, `at ${x}, ${z}`);
    for (const r of [0.2, 2.9, 4.5, 11, 27]) assert.equal(within(x, z, r), d < r, `${r} m round ${x}, ${z}`), (on += d < r);
    // (right at its edge, too)
    if (d < 40) assert.equal(within(x, z, d), false), assert.equal(within(x, z, d + 1e-9), true);
  }
  assert.ok(on > 1000, "some of them are");
  // long lines across many cells, and none at all
  const long = [[-300, -20, 280, 145], [0, 0, 0, 0], [13, -200, 13, 200]], by = linesWithin(long);
  for (let n = 0; n < 2000; n++) {
    const x = rnd() * 700 - 350, z = rnd() * 500 - 250, r = rnd() * 30;
    assert.equal(by(x, z, r), nearest(long, x, z) < r);
  }
  assert.equal(linesWithin([])(1, 2, 50), false);
});

test("whose ground it is, and how far inside", () => {
  const { x: cx, z: cz } = L.palace, sites = [...L.places.values()].filter((p) => !p.palace);
  const rb = L.palace.rb, dist = (p, x, z) => (x - p.x) ** 2 + (z - p.z) ** 2;
  const best = (list, x, z) => list.reduce((b, p) => (dist(p, x, z) < dist(b, x, z) ? p : b));
  for (let n = 0; n < 4000; n++) {
    const [x, z] = spot(), home = (x - cx) ** 2 + (z - cz) ** 2 <= rb * rb;
    assert.equal(L.regionAt(x, z), home ? L.palace.id : best(sites, x, z).region, `at ${x}, ${z}`);
  }
  // each part's own field, on its grid: the land's, or how far past its own ground it is (m)
  for (const r of L.regionIds) {
    const g = L.islands[r], own = sites.filter((p) => p.region === r), others = sites.filter((p) => p.region !== r);
    for (let n = 0; n < 700; n++) {
      const i = Math.floor(rnd() * g.w), j = Math.floor(rnd() * g.h), x = g.x0 + i * g.res, z = g.z0 + j * g.res, land = L.land.f[(j + g.dj) * L.land.w + i + g.di];
      if (land > 30) continue;
      const d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2);
      // (halfway between two of them, as the flower's evenness has it on whole lines: either will do)
      const even = (list) => list.filter((p) => dist(p, x, z) === dist(best(list, x, z), x, z));
      const cuts = r === L.palace.id ? [d - rb] : even(own).flatMap((a) => even(others).map((o) => Math.max(rb - d, (dist(a, x, z) - dist(o, x, z)) / (2 * Math.hypot(a.x - o.x, a.z - o.z)))));
      const is = g.f[j * g.w + i], may = cuts.map((c) => Math.fround(Math.max(land, c - L.beach.in)));
      assert.ok(may.includes(is), `${r} at ${x}, ${z}: ${is}, not ${may}`);
    }
    // (and which square metres of the beach are its own to draw: by their middles)
    const S = L.shoreOf(r), at = [0.5 * g.res, 0.5 * g.res], out = (x, z) => (r === L.palace.id ? Math.sqrt((x - cx) ** 2 + (z - cz) ** 2) > rb : (x - cx) ** 2 + (z - cz) ** 2 < rb * rb || best(sites, x, z).region !== r);
    let mine = 0;
    for (let n = 0; n < 700; n++) {
      const i = Math.floor(rnd() * g.w), j = Math.floor(rnd() * g.h), x = g.x0 + i * g.res + at[0], z = g.z0 + j * g.res + at[1], d = sites.map((p) => dist(p, x, z)).sort((a, b) => a - b);
      if (r !== L.palace.id && d[1] - d[0] < 1e-6) continue; // (halfway: whose it is, either may say)
      assert.equal(S.own[j * g.w + i], out(x, z) ? 0 : 1, `${r}: ${x}, ${z}`), (mine += S.own[j * g.w + i]);
    }
    assert.ok(mine > 100, `${r}: ${mine} of 700 are its own`);
  }
});

test("an outline goes round what's inside, square by square, wherever the field crosses", () => {
  // the plain way: each square asked for its four corners, its sides kept in a list by their number
  const plain = ({ w, h, f, x0, z0, res }, level) => {
    const v = (i, j) => f[j * w + i] - level, to = new Map(), at = new Map();
    const side = (i, j, down) => {
      const id = `${i},${j},${down}`, a = v(i, j), b = down ? v(i, j + 1) : v(i + 1, j), t = a / (a - b);
      return at.set(id, down ? [x0 + i * res, z0 + (j + t) * res] : [x0 + (i + t) * res, z0 + j * res]), id;
    };
    const ways = { 1: ["LT"], 2: ["TR"], 3: ["LR"], 4: ["RB"], 5: ["LT", "RB"], 6: ["TB"], 7: ["LB"], 8: ["BL"], 9: ["BT"], 10: ["TR", "BL"], 11: ["BR"], 12: ["RL"], 13: ["RT"], 14: ["TL"] };
    for (let j = 0; j < h - 1; j++)
      for (let i = 0; i < w - 1; i++) {
        const S = { T: () => side(i, j, 0), B: () => side(i, j + 1, 0), L: () => side(i, j, 1), R: () => side(i + 1, j, 1) };
        for (const [p, q] of ways[(v(i, j) < 0) + (v(i + 1, j) < 0) * 2 + (v(i + 1, j + 1) < 0) * 4 + (v(i, j + 1) < 0) * 8] ?? []) to.set(S[p](), S[q]());
      }
    const loops = [], seen = new Set();
    for (const start of to.keys()) {
      const loop = [];
      for (let p = start; p && !seen.has(p); p = to.get(p)) seen.add(p), loop.push(at.get(p));
      const area = loop.reduce((s, [x, z], k) => s + x * loop[(k + 1) % loop.length][1] - loop[(k + 1) % loop.length][0] * z, 0) / 2;
      if (loop.length >= 8 && Math.abs(area) > 30) loops.push(loop);
    }
    return loops;
  };
  const raw = { smooth: 0, tol: -1 }; // (every point of it: none left out for lying in line with its neighbors)
  let n = 0;
  const same = (g, level, o = raw) => {
    const is = contours(g, level, o);
    assert.deepEqual(is, plain(g, level)), (n += is.length);
  };
  for (let t = 0; t < 60; t++) {
    const w = 12 + Math.floor(rnd() * 60), h = 12 + Math.floor(rnd() * 60), a = rnd() * 0.5, b = rnd() * 0.5, res = [0.35, 1, 2.5][t % 3];
    // waves; whole numbers, some of them the level itself; and a distance, where most of it needn't be looked at
    const discs = Array.from({ length: 5 }, () => [rnd() * w * res, rnd() * h * res, 4 + rnd() * 9]);
    const at = [(i, j) => Math.sin(i * a) * Math.cos(j * b), (i, j) => Math.round(3 * Math.sin(i * a + j * b)), (i, j) => Math.min(3 * res, ...discs.map(([x, z, r]) => Math.hypot(i * res - x, j * res - z) - r))][Math.floor(t / 3) % 3];
    const g = { w, h, x0: rnd() * 50 - 25, z0: rnd() * 50 - 25, res, f: Float32Array.from({ length: w * h }, (_, k) => at(k % w, Math.floor(k / w))) };
    same(g, 0), same(g, 0.3);
    if (Math.floor(t / 3) % 3 === 2) same(g, 0, { ...raw, steep: res });
  }
  assert.ok(n > 150, `${n} outlines`);
});

test("the land is cut back round what stands past it, exactly as far as that reaches", () => {
  // (the jet skis' course as it is keeps clear of the whole land: here some that don't)
  const K = { lines: [[-90, 318, 70, 326, 10]], circles: [[322, 40, 12]], boxes: [[-352, -40, -318, 25]] };
  const landWith = (keepOut) => worldLayout(WORLDS.universe.layout, { ...json, keepOut }, LOCATIONS, null, REGIONS).land;
  const whole = landWith({}), { w, h, x0, z0, res, f } = landWith(K);
  const boxGap = ([a, b, c, d], x, z) => Math.sqrt(Math.max(a - x, 0, x - c) ** 2 + Math.max(b - z, 0, z - d) ** 2);
  const gap = (x, z) => Math.min(...K.lines.map(([ax, az, bx, bz, r]) => segDist(x, z, ax, az, bx, bz) - r), ...K.circles.map(([a, b, r]) => Math.sqrt((x - a) ** 2 + (z - b) ** 2) - r), ...K.boxes.map((b) => boxGap(b, x, z)));
  let cut = 0;
  for (let k = 0; k < w * h; k++) {
    const d = gap(x0 + (k % w) * res, z0 + Math.floor(k / w) * res), want = d < 52 ? Math.fround(Math.max(whole.f[k], 12 - d)) : whole.f[k];
    if (f[k] !== want) assert.fail(`${f[k]}, not ${want}, ${d.toFixed(1)} m off`);
    cut += f[k] !== whole.f[k];
  }
  assert.ok(cut > 3000, `${cut} m² of it moved`);
});

test("a road's surface is traced from the exact distance to the nearest of its pieces", () => {
  const some = L.roads[L.regionIds[2]].slice(0, 160), half = (s) => (typeof s[6] === "number" ? s[6] : 4.6) / 2, off = (x, z) => Math.min(...some.map((s) => segDist(x, z, s[0], s[1], s[2], s[3]) - half(s)));
  const shapes = roadSurface(some);
  assert.ok(shapes.length > 0);
  for (const { outer, holes } of shapes) for (const loop of [outer, ...holes]) for (const [x, z] of loop) assert.ok(Math.abs(off(x, z)) < 0.12, `${off(x, z).toFixed(3)} m off its edge`);
});

test("who plants and places by them asks the look-up, never every road", () => {
  for (const f of ["world.js", "social/npcs.js", "xmas.js", "fun/quirk-place.js"]) assert.match(read(`js/meta/${f}`), /const onRoad = linesWithin\(/, f);
});
