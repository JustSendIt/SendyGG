// What stands all round you in a headset while a place loads (public/js/vr/surround.js): a film of that very place.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import * as THREE from "three";
import { FRAME, NEAR, createSurround } from "../../public/js/vr/surround.js";

const tool = readFileSync(new URL("../../tools/loading-clips/round.js", import.meta.url), "utf8");
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} and ${b}`);

test("a film's picture is read just as the tool lays it: six sides, six maps of how far, nothing of a neighbor bleeding in", () => {
  const window = { FILM: {}, setTimeout };
  vm.runInNewContext(tool, { window, performance: { now() {} } });
  const { SIDES } = window.FILM, W = 3840, H = 2160;
  assert.deepEqual([...SIDES].map((s) => s[0]), ["front", "right", "back", "left", "up", "down"], "in sideOf's order: 0 to 5");
  // (the shader's own numbers: where a side's middle is, and how far it goes from there)
  const nums = (from, to) => (FRAME.slice(FRAME.indexOf(from), FRAME.indexOf(to, FRAME.indexOf(from))).match(/\d+\.\d+/g) ?? []).map(Number);
  const [, , , , sideW, sideH, one, three, half] = nums("if (s.z < 3.5)", ";\n"), thirds = one / three, [upX, upY, , , , upW, upH, upCell, upRow] = nums("return vec2(0.3333333333", ";\n"), [farX, farY, , , , farW, farH, farCell, farRow] = nums("return vec2(0.75", ";\n");
  for (const [n, [name, box, small]] of SIDES.entries()) {
    const flat = n < 4, at = flat ? [((n % 3) + 0.5) * thirds, ((n > 2) + 0.5) * half] : [upX + (n - 4 + 0.5) * upCell, upY + 0.5 * upRow], reach = flat ? [sideW * thirds, sideH * half] : [upW * upCell, upH * upRow];
    near(at[0], box[0] + box[2] / 2, `${name}, across`), near(at[1], box[1] + box[3] / 2, `${name}, down`);
    // (a side runs 8 px past its edge, a map of how far 4: the shader stays that far inside)
    near(reach[0], box[2] / 2 - 8 / W, `${name}'s width`), near(reach[1], box[3] / 2 - 8 / H, `${name}'s height`);
    near(farX + ((n % 2) + 0.5) * farCell, small[0] + small[2] / 2, `${name}'s map, across`), near(farY + (Math.floor(n / 2) + 0.5) * farRow, small[1] + small[3] / 2, `${name}'s map, down`);
    near(farW * farCell, small[2] / 2 - 4 / W, `${name}'s map's width`), near(farH * farRow, small[3] / 2 - 4 / H, `${name}'s map's height`);
  }
  assert.match(tool, new RegExp(`z >= 1\\.0 \\? 0\\.0 : ${NEAR} / m`), "and a meter means the same to both");
});

/** A film of a place, whose files come when the test says so; the browser's own video and pictures, pretended. */
function place(t, { broken = false } = {}) {
  const log = [], wait = () => { let ok, no; const p = new Promise((r, j) => ((ok = r), (no = j))); return { p, ok, no }; }, still = wait(), clip = wait();
  const video = () => ({ readyState: 0, currentTime: 0, videoWidth: 3840, videoHeight: 2160, play: async () => void log.push("play"), pause: () => log.push("pause"), load: () => log.push("load"), removeAttribute: (k) => log.push(`-${k}`) });
  const made = [], was = { document: globalThis.document, createImageBitmap: globalThis.createImageBitmap, make: URL.createObjectURL, let: URL.revokeObjectURL };
  globalThis.document = { createElement: (tag) => (assert.equal(tag, "video"), made.push(video()), made.at(-1)) };
  globalThis.createImageBitmap = async () => ({ width: 2880, height: 1620, close: () => log.push("still let go") });
  URL.createObjectURL = () => "blob:1";
  URL.revokeObjectURL = (u) => log.push(`revoke ${u}`);
  t.after(() => ((globalThis.document = was.document), (globalThis.createImageBitmap = was.createImageBitmap), (URL.createObjectURL = was.make), (URL.revokeObjectURL = was.let)));
  const settle = () => new Promise(setImmediate);
  return {
    log, made, film: { name: "golf", still: () => still.p, clip: () => clip.p },
    still: async () => (broken ? still.no(new Error("404")) : still.ok({}), await settle()),
    clip: async (blob = {}) => (clip.ok(blob), await settle()),
  };
}
const HEAD = new THREE.Vector3(0, 1.6, 0);

test("the still first, coming out of the room's own color; then the film moves, each new picture of it once", async (t) => {
  const P = place(t), said = [], S = createSurround({ say: (w) => said.push(w) }), u = S.mesh.material.uniforms;
  assert.deepEqual([S.up, S.none, S.mesh.visible, S.stats], [false, true, false, null], "none asked for");
  S.show(P.film);
  assert.deepEqual([S.up, S.none, S.mesh.visible], [false, false, false], "one on its way: the room's plain color till then, not its deck");
  await P.still();
  assert.deepEqual([S.up, S.mesh.visible, said], [true, true, ["film"]]);
  const first = u.map.value;
  assert.deepEqual([first.flipY, first.generateMipmaps, first.colorSpace], [false, false, THREE.NoColorSpace]);
  assert.equal(u.here.value, 0);
  S.update(0.1, HEAD);
  assert.ok(u.here.value > 0.3 && u.here.value < 0.4);
  S.update(1, HEAD);
  assert.equal(u.here.value, 1);
  await P.clip();
  const [v] = P.made;
  assert.ok(v.muted && v.loop && v.playsInline);
  S.update(0.01, HEAD);
  assert.equal(u.map.value, first, "till it has a picture");
  let gone = 0;
  first.addEventListener("dispose", () => gone++);
  (v.readyState = 4), (v.currentTime = 0.03);
  S.update(0.01, HEAD);
  const moving = u.map.value, at = moving.version;
  assert.ok(moving !== first && gone === 1, "in the still's stead, and the still's memory is let go of");
  assert.deepEqual([said, S.stats.moves, S.stats.w], [["film", "clip"], true, 3840]);
  assert.equal(u.here.value, 1, "no fade again");
  S.update(0.01, HEAD);
  assert.equal(moving.version, at, "the same picture isn't sent twice");
  v.currentTime = 0.07;
  S.update(0.01, HEAD);
  assert.equal(moving.version, at + 1);
  S.show(P.film);
  assert.equal(u.map.value, moving, "asked for every frame: nothing begins again");
});

test("the place itself is there: the film goes at once, with its decoder and all its memory", async (t) => {
  const P = place(t), S = createSurround(), u = S.mesh.material.uniforms;
  S.show(P.film), await P.still(), await P.clip();
  (P.made[0].readyState = 4), (P.made[0].currentTime = 0.03), S.update(0.01, HEAD);
  let gone = 0;
  u.map.value.addEventListener("dispose", () => gone++);
  P.log.length = 0;
  S.show(null);
  assert.deepEqual([gone, S.up, S.none, S.mesh.visible, u.here.value], [1, false, true, false, 0]);
  assert.deepEqual(P.log, ["pause", "-src", "load", "revoke blob:1"]);
  S.update(0.01, HEAD), S.show(null), S.dispose();
});

test("let go of before its files came: nothing of it shows, and nothing stays behind", async (t) => {
  const P = place(t), S = createSurround();
  S.show(P.film), S.show(null);
  await P.still(), await P.clip();
  assert.deepEqual([S.up, S.mesh.visible, P.made.length, P.log], [false, false, 0, ["still let go"]]);
  // a line too slow for the clip (loading.js says null): the still stays
  const Q = place(t), T = createSurround();
  T.show(Q.film), await Q.still(), await Q.clip(null);
  T.update(1, HEAD);
  assert.deepEqual([T.up, Q.made.length], [true, 0]);
});

test("a picture that never comes: the room's own deck stands there (lobby.js builds it when there's none), and a clip that still comes shows", async (t) => {
  const P = place(t, { broken: true }), S = createSurround();
  S.show(P.film);
  await P.still();
  assert.deepEqual([S.up, S.none], [false, true]);
  await P.clip();
  (P.made[0].readyState = 4), (P.made[0].currentTime = 0.03), S.update(0.01, HEAD);
  assert.deepEqual([S.up, S.mesh.visible], [true, true]);
});

test("you may lean round what's near you; a step away, and the place comes along", async (t) => {
  const P = place(t), S = createSurround();
  S.show(P.film), await P.still();
  S.update(0.01, new THREE.Vector3(0.15, 1.55, 0));
  assert.deepEqual(S.spot.toArray(), [0, 1.6, 0], "a lean: seen from beside where it was taken");
  S.update(0.01, new THREE.Vector3(1, 1.6, 0));
  near(S.spot.x, 1 - 0.22, "never farther than that");
  const Q = place(t);
  S.show(Q.film);
  assert.deepEqual(S.spot.toArray(), [0, 1.6, 0], "the next one: from the middle again");
});
