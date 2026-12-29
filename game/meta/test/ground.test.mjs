// The Kingdom Realm's painted ground (realm/areas/ground.js) and who paints it (ground-paint.js): smooth edges, every
// piece exactly once, by helper threads or by the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { realmAreas } from "../../public/realm/areas/data.js";
import { areaGrid, wander } from "../../public/realm/areas/grid.js";
import { groundOf, soften } from "../../public/realm/areas/ground.js";
import { paintGround } from "../../public/realm/areas/ground-paint.js";

const gridOf = (area) => areaGrid(realmAreas({ plot: "1" }), area);

test("ground: the pieces cover the whole map, and each is painted full, the same every time", () => {
  for (const area of ["fields", "arena", "workshop"]) {
    const g = gridOf(area), G = groundOf(g);
    assert.equal(G.w, g.W * 32);
    assert.equal(G.pieces.reduce((n, p) => n + p.w * p.h, 0), G.w * G.h, area);
  }
  const a = groundOf(gridOf("arena")).paint(1), b = groundOf(gridOf("arena")).paint(1);
  assert.equal(Buffer.compare(Buffer.from(a.rgba), Buffer.from(b.rgba)), 0);
  assert.equal(a.glow, null);
  let clear = 0;
  for (let i = 3; i < a.rgba.length; i += 4) if (a.rgba[i] !== 255) clear++;
  assert.equal(clear, 0);
  assert.notEqual(groundOf(gridOf("arena")).key, groundOf(gridOf("fields")).key);
});

test("ground: a path's and a shore's edge wander without a corner in them, and what stands where goes by the old steps", () => {
  let most = 0, jump = 0, step = 0;
  for (let y = 0; y < 60; y += 0.5) for (let x = 0; x < 200; x += 0.5) {
    const v = wander(x, y, 3, true), w = wander(x + 0.5, y, 3, true);
    most = Math.max(most, Math.abs(v)); jump = Math.max(jump, Math.abs(v - w));
    step = Math.max(step, Math.abs(wander(x, y, 3) - wander(x + 0.5, y, 3)));
    if (x % 4 < 3.5) assert.equal(wander(x, y, 3), wander(x + 0.5, y, 3)); // (one step for every four pixels)
  }
  assert.ok(most <= 0.65 && most > 0.4, `${most}`);
  assert.ok(jump < 0.25 && step > 0.8, `${jump} ${step}`);
  // on the docks: where the color changes from one dot to the next it's rarely by a hard step (3 of 4 were, once)
  const G = groundOf(gridOf("fields")), { rgba } = G.paint(18), p = G.pieces[18];
  let soft = 0, hard = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0, i = y * p.w * 4; x < p.w - 1; x++, i += 4) {
    const d = Math.abs(rgba[i] - rgba[i + 4]) + Math.abs(rgba[i + 1] - rgba[i + 5]) + Math.abs(rgba[i + 2] - rgba[i + 6]);
    if (d > 90) hard++; else if (d > 24) soft++;
  }
  assert.ok(soft > 10000 && hard < soft * 0.15, `${hard} hard steps, ${soft} soft ones`);
});

test("ground: soften blends where two colors meet and leaves the rest alone", () => {
  const w = 9, h = 7, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(x < 4 ? [100, 100, 100, 255] : [200, 200, 200, 255], (y * w + x) * 4);
  soften(d, w, h);
  assert.deepEqual([...Array(w)].map((_, x) => d[(3 * w + x) * 4]), [100, 100, 100, 125, 175, 200, 200, 200, 200]);
  assert.equal(d[(3 * w + 3) * 4 + 3], 255);
});

// a stand-in for the page's helper threads: how each behaves is up to the test
const hands = (way) => { const made = []; return { made, make: () => { const w = { sent: [], terminate() { w.gone = true; }, postMessage(m) { w.sent.push(m); queueMicrotask(() => !w.gone && way(w, m, made.indexOf(w))); } }; made.push(w); return w; } }; };
const fake = (n) => { const mine = []; return { mine, key: "k1", pieces: Array.from({ length: n }, () => ({})), paint: (i) => (mine.push(i), { rgba: `page ${i}` }) }; };
const good = (w, m) => w.onmessage({ data: m.from ? { key: "k1" } : { i: m.i, rgba: `thread ${m.i}` } });

test("ground: helper threads paint every piece once, a few waiting for each, and are let go", async () => {
  const G = fake(20), T = hands(good), got = [];
  await paintGround(G, { area: "docks" }, (i, p) => got.push([i, p.rgba]), { threads: 3, make: T.make });
  assert.deepEqual(got.map(([i]) => i).sort((a, b) => a - b), [...Array(20).keys()]);
  assert.ok(got.every(([i, s]) => s === `thread ${i}`) && !G.mine.length);
  assert.equal(T.made.length, 3);
  assert.ok(T.made.every((w) => w.gone && w.sent[0].from.area === "docks"));
  const slow = hands((w, m) => m.from && good(w, m)), wait = paintGround(fake(20), {}, () => {}, { threads: 2, make: slow.make, late: 30, rest: async () => {} });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(slow.made.map((w) => w.sent.length - 1), [3, 3]);
  await wait;
});

test("ground: the page paints what the threads can't", async () => {
  const run = async (n, from, o) => { const G = fake(n), got = []; await paintGround(G, from, (i) => got.push(i), { rest: async () => {}, ...o }); assert.deepEqual([...got].sort((a, b) => a - b), [...Array(n).keys()]); return G.mine.length; };
  assert.equal(await run(7, null), 7); // (a grid nobody can build again)
  assert.equal(await run(7, {}, { make: () => { throw new Error("no Worker"); } }), 7);
  const broken = hands((w) => w.onerror({}));
  assert.equal(await run(7, {}, { threads: 2, make: broken.make }), 7);
  const other = hands((w, m) => w.onmessage({ data: m.from ? { key: "another layout" } : { i: m.i } }));
  assert.equal(await run(7, {}, { threads: 2, make: other.make }), 7);
  // one breaks on its second piece: the other takes over what it had
  let n = 0;
  const half = hands((w, m, k) => (k === 0 && !m.from && ++n === 2 ? w.onmessage({ data: { error: "out of memory" } }) : good(w, m)));
  assert.equal(await run(12, {}, { threads: 2, make: half.make }), 0);
  // none ever answers: the page has done it all after a while, and nothing comes twice
  const mute = hands(() => {});
  assert.equal(await run(5, {}, { threads: 2, make: mute.make, late: 20 }), 5);
  assert.ok(mute.made.every((w) => w.gone));
});
