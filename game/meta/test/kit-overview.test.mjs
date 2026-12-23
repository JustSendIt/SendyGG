/**
 * The editor's view from above (public/js/kit/overview.js): the whole world framed, every corner of its bounds (each
 * island, piece, character and the spawn, ground to the tallest top) inside the part of the screen the editor's panel
 * leaves free, for a small world and a big one, on a wide screen and a phone; and where a Sendling goes back to after
 * editing (where it stood, else the nearest free spot).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { blankWorld, normalise, LIMITS } from "../../public/js/kit/format.js";
import { worldBounds, frameView, cornersOf, footprint, freeSpot, FULL } from "../../public/js/kit/overview.js";
import { sizeOf } from "../../public/js/kit/catalogue.js";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "kit");
const showcase = (slug) => normalise(JSON.parse(readFileSync(path.join(DIR, `${slug}.json`), "utf8"))).doc;
// the free part of the screen (NDC): the 1280 × 900 side panel (390 px on the right, the top bar 130 px), the
// 390 × 844 bottom sheet (52vh over a 68 px dock, the top bar 110 px), the sheet folded, and no panel at all
const ndcX = (px, W) => (px / W) * 2 - 1, ndcY = (py, H) => 1 - (py / H) * 2;
const SCREENS = [
  { name: "1280 side panel", aspect: 1280 / 900, free: { x0: -1, x1: ndcX(1280 - 390 - 20, 1280), y0: ndcY(900 - 12, 900), y1: ndcY(130, 900) } },
  { name: "390 bottom sheet", aspect: 390 / 844, free: { x0: -1, x1: 1, y0: ndcY(844 - 68 - 0.52 * 844 - 6, 844), y1: ndcY(110, 844) } },
  { name: "390 sheet folded", aspect: 390 / 844, free: { x0: -1, x1: 1, y0: ndcY(844 - 68 - 120, 844), y1: ndcY(110, 844) } },
  { name: "whole screen", aspect: 16 / 9, free: FULL },
];
function small() {
  const doc = normalise(blankWorld("Tiny")).doc;
  doc.objects.push({ id: "hut", kind: "kit", ref: "room", x: 6, y: 0, z: -4, ry: 30, s: 1 }, { id: "lamp", kind: "prop", ref: sizeOfFirstProp(), x: -5, y: 0, z: 3, ry: 0, s: 1 });
  return normalise(doc).doc;
}
function sizeOfFirstProp() {
  const doc = showcase("robinhood");
  return doc.objects.find((o) => o.kind === "prop")?.ref ?? "lamp";
}
/** A world out to the edges: islands at the far corners, a tall piece at one. */
function big() {
  const doc = normalise(blankWorld("Huge")).doc;
  const c = LIMITS.coord - 90;
  doc.islands = [
    { id: "a", name: "A", x: -c, z: -c, r: 90, biome: "commons", plants: "some" },
    { id: "b", name: "B", x: c, z: -c, r: 90, biome: "commons", plants: "some" },
    { id: "c", name: "C", x: c, z: c, r: 90, biome: "commons", plants: "some" },
    { id: "d", name: "D", x: -c, z: c, r: 90, biome: "commons", plants: "some" },
  ];
  doc.bridges = [];
  doc.objects = [{ id: "tall", kind: "kit", ref: "keep", x: c + 40, y: 20, z: c + 40, ry: 45, s: 2 }];
  return normalise(doc).doc;
}

/** Every point that must show: the bounds' corners and each piece's footprint at its foot and its top. */
function mustShow(doc) {
  const pts = cornersOf(worldBounds(doc));
  for (const o of doc.objects) {
    const top = (o.y ?? 0) + sizeOf(o.kind, o.ref)[2] * (o.s ?? 1);
    for (const [x, z] of footprint(o)) pts.push(new THREE.Vector3(x, o.y ?? 0, z), new THREE.Vector3(x, top, z));
  }
  for (const i of doc.islands) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) pts.push(new THREE.Vector3(i.x + dx * i.r, 0, i.z + dz * i.r));
  for (const n of doc.npcs) pts.push(new THREE.Vector3(n.x, 1.6, n.z));
  return pts;
}

for (const [label, make] of [["a small world", small], ["a big world", big], ["Robinhood World", () => showcase("robinhood")], ["Arbitrum World", () => showcase("arbitrum")]]) {
  test(`kit overview: ${label} is wholly in view from above, in the part of the screen the editor leaves free`, () => {
    const doc = make();
    const b = worldBounds(doc);
    const span = Math.max(b.x1 - b.x0, b.z1 - b.z0);
    for (const sc of SCREENS) {
      const f = frameView(b, { aspect: sc.aspect, fov: 55, free: sc.free });
      const cam = new THREE.PerspectiveCamera(55, sc.aspect, 0.25, 1e6);
      cam.position.set(f.x, f.y, f.z);
      cam.lookAt(f.x + f.dir.x, f.y + f.dir.y, f.z + f.dir.z);
      cam.updateMatrixWorld();
      assert.ok(f.y > b.y1, `${sc.name}: the camera is above the world (${f.y.toFixed(0)} m)`);
      const v = new THREE.Vector3();
      let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
      for (const p of mustShow(doc)) {
        v.copy(p).project(cam);
        assert.ok(v.z < 1 && v.x >= sc.free.x0 - 1e-6 && v.x <= sc.free.x1 + 1e-6 && v.y >= sc.free.y0 - 1e-6 && v.y <= sc.free.y1 + 1e-6, `${sc.name}: (${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}) is off the free part (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
        (x0 = Math.min(x0, v.x)), (x1 = Math.max(x1, v.x)), (y0 = Math.min(y0, v.y)), (y1 = Math.max(y1, v.y));
      }
      // and it fills it (no tiny world in the middle of a big screen): one side or the other nearly spans the free part
      const fill = Math.max((x1 - x0) / (sc.free.x1 - sc.free.x0), (y1 - y0) / (sc.free.y1 - sc.free.y0));
      assert.ok(fill > 0.7, `${sc.name}: the world fills only ${(fill * 100).toFixed(0)}% of the free part`);
      assert.ok(f.dist < span * 6 + 200, `${sc.name}: ${f.dist.toFixed(0)} m away for a world ${span.toFixed(0)} m across`);
    }
  });
}

test("kit overview: back from editing, a Sendling stands where it was, or the nearest free spot", () => {
  // a flat island with one wall box from x 0 to 4 (z -2..2), 3 m tall
  const box = { x: 2, z: 0, hw: 2, hd: 2, y0: 0, y1: 3 };
  const colliders = {
    ground: (x, z) => (Math.hypot(x, z) < 30 ? 0 : -Infinity),
    push(p, r, footY, headY) {
      if (box.y1 <= footY + 0.55 || box.y0 >= headY) return false;
      const qx = Math.max(box.x - box.hw, Math.min(box.x + box.hw, p.x)), qz = Math.max(box.z - box.hd, Math.min(box.z + box.hd, p.z));
      return (p.x - qx) ** 2 + (p.z - qz) ** 2 < r * r;
    },
  };
  assert.deepEqual(freeSpot(colliders, { x: -5, y: 0, z: 0 }), { x: -5, y: 0, z: 0 }, "free: where it stood");
  const s = freeSpot(colliders, { x: 1, y: 0, z: 0 });
  assert.ok(s && !colliders.push(s, 0.42, 0, 1.75), "blocked: somewhere free");
  assert.ok(Math.hypot(s.x - 1, s.z) <= 1.6, `the nearest free spot (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) is close by`);
  assert.equal(freeSpot(colliders, { x: 100, y: 0, z: 0 }, { max: 10 }), null, "no ground anywhere near: none");
});
