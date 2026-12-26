// Send Royale's drop as the page runs it (public/js/meta/royale/drop.js), on a stand-in world: out of the hatch, the glider
// open, put away by hand and open again; what the button says it does is what it does; put away, it never opens by
// itself; the server's late word on it is let by, and one that never heard is put right; down without it, no fuss.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : /Gradient|Pattern/.test(String(k)) ? () => ({ addColorStop() {}, setTransform() {} }) : () => {}, set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] }, documentElement: { classList: { contains: () => true } } };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.requestAnimationFrame ??= () => 0;
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { createDrop } = await import("../../public/js/meta/royale/drop.js");
const { DROP, rocketAt } = await import("../../public/js/meta/royale/rules.js");

/** The drop on a flat island 20 m up, its clock in the test's hand. */
function stand() {
  const player = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), state: { yaw: 0, grounded: true }, hooks: {} }, scene = new THREE.Scene(), cam = { state: { pitch: 1, aimedAt: -1e9 }, deck: null };
  const avatar = { root: new THREE.Group(), motion: {} };
  const meta = { player, avatar, engine: { camera: new THREE.PerspectiveCamera(60, 1.6), scene }, cam: { state: cam.state, deck: (o) => (cam.deck = o), airborne() {}, shake() {} } };
  const map = { center: [2048, 2048], SEA_Y: 0, heightAt: () => 20, floorAt: () => 20 };
  const plan = { rocket: { from: [0, 2048], to: [4096, 2048], y: DROP.rocketY, ms: 58_000, jumpFrom: 0.2, jumpTo: 0.8 } };
  const told = [], drop = createDrop({ meta, scene, map, plan, low: true });
  drop.on({ jump: () => told.push("jump"), glide: () => told.push("glide"), stow: () => told.push("stow") });
  let now = 1000, tm = 0;
  const real = performance.now;
  performance.now = () => now;
  const run = (s, jump = false) => { for (let k = 0, n = Math.round(s * 30); k < n; k++) { now += 1000 / 30; tm += 1 / 30; drop.update(1 / 30, tm, tm, false); player.hooks.sport?.(1 / 30, { move: { x: 0, y: 0 }, jump: jump && k === 0 }, 0); } };
  return { drop, player, cam, told, run, press: () => run(1 / 30, true), at: (t) => (tm = t), over: () => rocketAt(plan, tm).over, done: () => ((performance.now = real), drop.dispose()) };
}

test("royale drop: the hatch, the glider open, away by hand and open again; each press does what the button says", () => {
  const S = stand(), { drop, player, told } = S;
  try {
    drop.board();
    S.run(1);
    assert.equal(drop.state, "rocket");
    assert.equal(drop.can, null, "the hatch is shut out at sea");
    S.press(), S.run(1);
    assert.deepEqual([drop.state, told.length], ["rocket", 0], "and a press does nothing");
    S.at(20), S.run(0.5);
    assert.ok(S.over() && drop.can === "jump" && S.cam.deck, "over the island: drop");
    S.press(), S.run(1);
    assert.deepEqual([drop.state, told], ["fall", ["jump"]]);
    assert.equal(S.cam.deck, null, "the view lets go of the ship");
    assert.ok(player.pos.y < DROP.rocketY + DROP.deckY && player.pos.y > DROP.rocketY - 90, `out under it (${player.pos.y})`);
    S.run(4);
    assert.equal(drop.can, "open");
    S.press();
    assert.deepEqual([drop.state, drop.can], ["glide", "stow"]);
    S.press();
    assert.equal(drop.state, "glide", "a second press on its heels isn't a put-away");
    S.run(0.5), S.press();
    assert.deepEqual([drop.state, drop.stowed, told.at(-1)], ["fall", true, "stow"]);
    S.run(1);
    assert.ok(player.vel.y < -30, "and falls on, faster");
    S.press(), S.run(0.5), S.press();
    assert.deepEqual(told, ["jump", "glide", "stow", "glide", "stow"]);
    // under the height it opens by itself: shut, till it's down
    let low = false;
    for (let k = 0; k < 900 && drop.state !== "ground"; k++) { S.run(1 / 30); if (drop.up < DROP.glideAt - 20) low = true; assert.notEqual(drop.state, "glide"); }
    assert.ok(low && drop.state === "ground" && Math.abs(player.pos.y - 20) < 0.1, `down without it (${drop.state}, ${player.pos.y}, ${low})`);
    assert.ok(S.cam.state.pitch < 0.6, `and looking ahead, not at your feet (${S.cam.state.pitch.toFixed(2)})`);
  } finally { S.done(); }
});

test("royale drop: under ten meters it stays open; left alone it opens by itself", () => {
  const S = stand(), { drop, player } = S;
  try {
    drop.board(), S.at(20), S.run(0.3), S.press(), S.run(1);
    for (let k = 0; k < 1500 && drop.state === "fall"; k++) S.run(1 / 30);
    assert.ok(drop.state === "glide" && drop.up > DROP.glideAt - 5 && !drop.stowed, "by itself");
    while (drop.up > DROP.stowAt - 0.2) S.run(1 / 30);
    assert.equal(drop.can, null);
    S.press();
    assert.equal(drop.state, "glide");
    S.run(3);
    assert.equal(drop.state, "ground");
  } finally { S.done(); }
});

test("royale drop: the server's late word is let by; one that never heard the put-away is put right; a forced jump goes straight out", () => {
  const S = stand(), { drop } = S;
  try {
    drop.board(), S.at(20), S.run(0.3);
    drop.serverSays("fall");
    assert.deepEqual([drop.state, S.cam.deck], ["fall", null], "off the ship by the server");
    S.run(3), S.press(), S.run(0.5), drop.serverSays("glide"), S.press();
    drop.serverSays("glide"); // (sent before it heard)
    S.run(0.3), drop.serverSays("fall"), S.run(2);
    assert.deepEqual([drop.state, drop.stowed], ["fall", true], "it heard: still away");
    S.press(), S.run(0.5), drop.serverSays("glide"), S.press(), drop.serverSays("glide"), S.run(2);
    assert.equal(drop.state, "glide", "it never heard: the wing is still out there, so it is here too");
  } finally { S.done(); }
});
