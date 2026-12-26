// Roads charge your nitro (roadcharge.js) and glow as energy lanes (roadglow.js): on a road the gauge doesn't drain and
// refills fast, off it as ever, on foot and on a vehicle; the look follows the quality and reduced motion; the overlay is
// one mesh at a real height, no polygonOffset; the words say so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROAD_REFILL, energyLook, gaugeStep, onRoad, setRoads } from "../../public/js/meta/roadcharge.js";
import { ENERGY_Y, createCharge, laneChains, roadGlow } from "../../public/js/meta/roadglow.js";
import { DASH_Y, ROAD_Y, roadSurface } from "../../public/js/meta/road-surface.js";
import { NITRO, nitroStep } from "../../public/js/meta/rocket.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const ROADS = [[0, 0, 40, 0, "a", "b"], [40, 0, 80, 0, "b", "c", 2.4]];

test("roads: on one within half its width of its line (its own width, else the default), off it past that", () => {
  setRoads(ROADS, 4.6);
  assert.ok(onRoad(20, 2.2) && onRoad(20, -2.2) && onRoad(-1, 0));
  assert.ok(!onRoad(20, 2.4) && !onRoad(60, 1.3) && !onRoad(-3, 0));
  assert.ok(onRoad(60, 1.1), "the narrow one's own width");
  setRoads([]);
  assert.ok(!onRoad(20, 0), "no roads (a land): nowhere");
});

test("roads: a burn holds full on a road and runs out off it; a spent one refills four times as fast on one", () => {
  const s = { nitroT: NITRO.burn, coolT: 0 }, said = [];
  for (let i = 0; i < 300; i++) said.push(gaugeStep(s, 0.1, true, NITRO.burn, NITRO.cool));
  assert.equal(s.nitroT, NITRO.burn, "30 s on a road: still full");
  assert.ok(said.every((x) => x === ""));
  let n = 0;
  while (s.nitroT > 0 && n < 100) (said.push(gaugeStep(s, 0.1, false, NITRO.burn, NITRO.cool)), n++);
  assert.ok(Math.abs(n - NITRO.burn / 0.1) <= 1, `off it, it runs out as ever (${n} steps)`);
  assert.equal(said.filter((x) => x === "end").length, 1);
  assert.equal(s.coolT, NITRO.cool);
  n = 0;
  while (s.coolT > 0 && n < 200) (gaugeStep(s, 0.1, true, NITRO.burn, NITRO.cool) === "ready" && said.push("ready"), n++);
  assert.ok(Math.abs(n - NITRO.cool / ROAD_REFILL / 0.1) <= 1, `on a road it refills in ${n / 10} s`);
  assert.ok(said.includes("ready"));
  const off = { nitroT: 0, coolT: NITRO.cool };
  for (let i = 0; i < 10; i++) gaugeStep(off, 0.1, false, NITRO.burn, NITRO.cool);
  assert.ok(Math.abs(off.coolT - (NITRO.cool - 1)) < 1e-9, "off a road it recharges as ever");
});

test("roads: a vehicle's nitro (rocket.js nitroStep, the player's own gauge) lasts on a road too, not in the air over one", () => {
  setRoads(ROADS, 4.6);
  const events = [], bus = { emit: (e) => events.push(e) };
  const s = { nitroT: 0, coolT: 0 };
  assert.equal(nitroStep(s, { nitro: true }, 0.1, bus, { x: 10, y: 0.4, z: 0 }), true);
  for (let i = 0; i < 100; i++) nitroStep(s, {}, 0.1, bus, { x: 10 + i * 0.6, y: 0.4, z: 0 });
  assert.equal(s.nitroT, NITRO.burn, "10 s down the road on a bike: still burning");
  for (let i = 0; i < 40; i++) nitroStep(s, {}, 0.1, bus, { x: 10, y: 6, z: 0 });
  assert.equal(s.nitroT, 0, "in the air over it: it runs out");
  assert.ok(events.includes("nitroStart") && events.includes("nitroEnd"));
  setRoads([]);
});

test("roads: on foot (player.js) the gauge is the same step, and nothing makes nitro faster", () => {
  const p = src("public/js/meta/player.js");
  assert.match(p, /s\.road = !s\.flying && pos\.y < 1 && onRoad\(pos\.x, pos\.z\);\n\s+let gauge = null;\n\s+if \(!s\.flying\) gauge = gaugeStep\(s, dt, s\.road, TUNE\.nitro, TUNE\.nitroCool\);/);
  assert.match(p, /nitroWalk: 14, \/\/ m\/s on foot/);
  assert.match(p, /nitroFly: 30, \/\/ m\/s flying/);
  assert.ok(!/nitroT - dt/.test(p), "no drain of its own left");
  assert.ok(!/nitroT - dt/.test(src("public/js/meta/rocket.js")));
});

test("roads: the energy is on at every quality; with reduced motion it glows steadily and nothing flows", () => {
  assert.deepEqual(energyLook(false), { on: true, flow: true });
  assert.deepEqual(energyLook(true), { on: true, flow: false });
  // (the owner, 2026-12-10: "Add back in the etheric road designs": nothing about the quality may put it out)
  assert.match(src("public/js/meta/world.js"), /energyLook\(reduced\)/);
  // and Sendy Universe's roads are dark glass under it, so its light shows by day
  assert.match(src("public/js/meta/islands.js"), /c\.set\(layout\.palace \? ETHER :/);
  const glow = roadGlow(ROADS, roadSurface(ROADS, { w: 4.6 }), 4.6);
  glow.update(12, { on: true, flow: false }, 1);
  assert.equal(glow.material.uniforms.uFlow.value, 0);
  assert.equal(glow.material.uniforms.uT.value, 0, "reduced motion: time stands still in it");
  glow.update(12, { on: false, flow: false }, 0);
  assert.equal(glow.visible, false);
  const scene = { add() {} }, ch = createCharge({ scene });
  ch.begin(1, { on: false, flow: false }, 0);
  ch.add("me", { x: 0, y: 0, z: 0 }, true, true, 0.1);
  ch.end();
  assert.equal(ch.mesh.visible, false, "off: no charge drawn");
});

test("roads: one overlay mesh at a real height over the road and its dashes, no polygonOffset; lanes chain end to end", () => {
  assert.ok(ENERGY_Y - DASH_Y >= 0.02 && DASH_Y > ROAD_Y);
  const arc = [];
  for (let k = 0; k < 30; k++) {
    const t0 = (k * 2 * Math.PI) / 180, t1 = ((k + 1) * 2 * Math.PI) / 180;
    arc.push([Math.sin(t0) * 105, -Math.cos(t0) * 105, Math.sin(t1) * 105, -Math.cos(t1) * 105, "arc:o", "arc:o", 4.6]);
  }
  const shuffled = [...arc.slice(15), ...arc.slice(0, 15)];
  const ch = laneChains(shuffled, 4.6);
  assert.equal(ch.length, 1, "an arc's runs are one lane");
  assert.equal(ch[0].pts.length, 31);
  const glow = roadGlow(arc, roadSurface(arc, { w: 4.6 }), 4.6);
  assert.equal(glow.material.polygonOffset, false);
  assert.equal(glow.material.depthWrite, false);
  const ys = new Set();
  const pos = glow.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) ys.add(pos.getY(i));
  assert.deepEqual([...ys], [Math.fround(ENERGY_Y)]);
  const ch2 = createCharge({ scene: { add() {} } });
  for (let i = 0; i < 10; i++) (ch2.begin(1, { on: true, flow: true }, 0), ch2.add("me", { x: i * 0.2, y: 0, z: 0 }, true, false, 0.1), ch2.end());
  assert.equal(ch2.mesh.count, 1);
  assert.ok(Math.abs(ch2.mesh.geometry.attributes.aK.array[0] - 0.5) < 1e-9, "on a road, no nitro: half the charge");
  // off the road it fades over a second
  for (let i = 0; i < 5; i++) (ch2.begin(1, { on: true, flow: true }, 0), ch2.add("me", { x: 0, y: 0, z: 9 }, false, false, 0.1), ch2.end());
  assert.ok(Math.abs(ch2.mesh.geometry.attributes.aK.array[0] - 0) < 1e-9 || ch2.mesh.count === 0);
});

test("roads: the words players read say a road keeps nitro going", () => {
  assert.match(src("public/js/meta/controls.js"), /Nitro: 3 seconds faster than anything; flying or on a road it never runs out/);
  assert.match(src("public/js/engine/hud.js"), /on a road it lasts as long as you stay on it/);
  assert.match(src("public/js/engine/about-content.js"), /on foot it's three seconds \(longer on a road\)/);
  assert.match(src("public/js/meta/world.js"), /Roads charge your nitro: boost for as long as you stay on them/);
});

test("no NaN from the road shaders: every pow() base is clamped (a NaN pixel, spread by bloom, blacked out the frame)", () => {
  const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/js/meta/roadglow.js"), "utf8");
  const shaders = src.split("/* glsl */").slice(1).map((s) => s.slice(0, s.indexOf("`;", 1)).replace(/\/\/.*$/gm, "")); // (code only, not its comments)
  assert.ok(shaders.length >= 3, "the lane and charge shaders are found");
  const pows = shaders.flatMap((s) => [...s.matchAll(/\bpow\(/g)].map((m) => s.slice(m.index + 4, m.index + 16)));
  assert.ok(pows.length >= 2, "the charge column's pow() calls are found");
  for (const arg of pows) assert.match(arg, /^max\(0\.0, /, `pow(${arg}…) clamps its base`);
  // and nothing else that can make a NaN or an Inf: no sqrt/log/inversesqrt/normalize, no division but by a constant
  for (const s of shaders) {
    assert.doesNotMatch(s, /\b(sqrt|log2?|inversesqrt|normalize|atan|asin|acos)\(/, "no NaN-prone function in a road shader");
    for (const m of s.matchAll(/\/\s*([^\s/*])/g)) assert.match(m[1], /[0-9]/, "a road shader divides only by a constant");
  }
});

test("the charge column skips a position that isn't a number (no NaN matrix) and a bad dt", () => {
  const scene = { add() {}, remove() {} };
  const ch = createCharge({ scene, max: 4 });
  ch.begin(1, { on: true, flow: true }, 0);
  ch.add("nan", { x: NaN, y: 0, z: 0 }, true, true, 0.016);
  ch.add("inf", { x: 1, y: Infinity, z: 0 }, true, true, 0.016);
  ch.add("ok", { x: 1, y: 0, z: 2 }, true, true, NaN);
  ch.add("ok2", { x: 1, y: 0, z: 2 }, true, true, 0.5);
  ch.end();
  assert.equal(ch.mesh.count, 1, "only the good one is drawn");
  const e = new Float32Array(16);
  ch.mesh.instanceMatrix.array.slice(0, 16).forEach((v, i) => (e[i] = v));
  assert.ok([...e].every(Number.isFinite), "its matrix is all numbers");
});
