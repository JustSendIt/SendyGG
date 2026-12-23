// What you see from a room's doorway (the owner, 2026-12-08: "upgrade every inside of every building with intricate
// design that relate to the functions of each building"; the review: the centrepiece is the room's point, so it is
// the first thing you see from the door, not a few pixels over the counter's top). For every room, built as the game
// builds it (rooms-in.js) and looked at from rooms-in.js's DOOR_VIEW on a wide screen (1440×900) and on a phone
// (390×844): its centrepiece's box fills at least a fifth of the view's height and stands nearly all inside the frame
// (or, close up in a small room, fills the frame), and no counter or other piece of furniture between it and the door
// hides more than a tenth of it (sight lines from the eye to points over its front, tested against every solid's box).
// Boxes and rays, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { DOOR_VIEW, createRooms } from "../../public/js/meta/rooms-in.js";
import { HUT_FIT, lodgeFit } from "../../public/js/meta/ski/houses.js";
import { LODGE } from "../../public/js/meta/ski/resort.js";
import { scaleAt, solidOf } from "../../tools/room-fit.mjs";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, f), "utf8"));
const MAN = read("public/models/meta/manifest.json").landmarks;
const FITS = read("public/models/meta/rooms.json");
const L = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS);
const SHARE = 0.2, IN_FRAME = 0.8, FILLS = 0.6, COVER = 0.1;
const SCREENS = [["1440×900", 1440 / 900, DOOR_VIEW.fov.wide], ["390×844", 390 / 844, DOOR_VIEW.fov.tall]];

/** A box's rectangle on the screen (NDC, -1..1), as projected and as clipped to the frame. */
function rect(b, cam) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const v = new THREE.Vector3();
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
    v.set(x, y, z).project(cam);
    (x0 = Math.min(x0, v.x)), (x1 = Math.max(x1, v.x)), (y0 = Math.min(y0, v.y)), (y1 = Math.max(y1, v.y));
  }
  const clip = { x0: Math.max(-1, x0), x1: Math.min(1, x1), y0: Math.max(-1, y0), y1: Math.min(1, y1) };
  return { full: { x0, x1, y0, y1 }, clip };
}
const area = (r) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
/** The share of sight lines from the eye to a grid over the box's front (the face toward the door) that meet one of
 *  the boxes first. */
function hidden(eye, box, solids) {
  const ray = new THREE.Ray(), to = new THREE.Vector3(), hit = new THREE.Vector3();
  let n = 0, blocked = 0;
  for (let i = 0; i <= 8; i++)
    for (let j = 0; j <= 8; j++) {
      to.set(box.min.x + ((box.max.x - box.min.x) * i) / 8, box.min.y + ((box.max.y - box.min.y) * j) / 8, box.max.z);
      const far = eye.distanceTo(to);
      ray.set(eye, to.clone().sub(eye).normalize());
      n++;
      if (solids.some((b) => ray.intersectBox(b, hit) && eye.distanceTo(hit) < far - 0.05)) blocked++;
    }
  return blocked / n;
}

test("rooms view: from the doorway, every room's centrepiece is big, in frame and in the clear (wide screen and phone)", () => {
  const C = createColliders(L), rooms = createRooms({ root: new THREE.Group(), colliders: C, interact: { add: () => () => {} }, player: { pos: new THREE.Vector3() }, open: () => {}, fits: FITS });
  for (const [id, f] of Object.entries(FITS)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e), all = solidOf(e.file, { all: true }), d = solidOf(e.file).door, mid = new THREE.Box3();
    for (const t of all.tris) for (const q of t) if (q[1] >= 0.85 && q[1] <= 6) mid.expandByPoint(new THREE.Vector3(...q));
    rooms.attach({ p, cat: e.category, fam: "#c6f000", body: null }, { k, door: new THREE.Vector3(...d), mid, entry: e, baked: null });
  }
  // (and the ski lodges and gear huts, up on the mountains: rooms-in.js house())
  for (const [id, centre, fit] of [["lodge", "ski-lodge", lodgeFit(LODGE)], ["sendy-lodge", "ski-lodge", lodgeFit({ W: 22, D: 16, H: 13 })], ["hut", "gear-hut", HUT_FIT]]) rooms.house({ id, name: id, centre, x: 5000, y: 6, z: 0, ry: 0.7, ...fit });
  const bad = [];
  let n = 0;
  for (const r of rooms.list) {
    rooms.build(r);
    const id = r.pl.p.id, v = r.room.view, D = r.fz1 - r.fz0, ax = v.ax;
    assert.ok(v.cg && !v.centre.isEmpty(), `${id}: no centrepiece`);
    // its moving parts where they are 3 s in (as in the pictures), with its still part
    for (const m of r.room.movers) m.step(m.mesh, 3);
    const box = v.centre.clone(), parts = [];
    v.cg.updateMatrix();
    for (const m of v.cg.children) {
      m.updateMatrix();
      m.geometry.computeBoundingBox();
      const pb = m.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(v.cg.matrix, m.matrix));
      parts.push(pb);
      if (!(pb.max.x - pb.min.x < 0.06 && pb.max.z - pb.min.z < 0.06)) box.union(pb);
    }
    const eyeZ = D / 2 - DOOR_VIEW.in;
    for (const [screen, aspect, fov] of SCREENS) {
      const cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 200);
      cam.position.set(ax, DOOR_VIEW.eye, eyeZ);
      cam.lookAt(ax, DOOR_VIEW.lookY, -D / 2 + DOOR_VIEW.lookIn);
      cam.updateMatrixWorld();
      const c = rect(box, cam), tall = (c.clip.y1 - c.clip.y0) / 2, inFrame = area(c.clip) / area(c.full);
      if (tall < SHARE) bad.push(`${id} (${screen}): its centrepiece fills ${Math.round(tall * 100)}% of the view's height`);
      // (nearly all of it in the frame, unless it's close up in a small room and fills most of the view's height)
      if (inFrame < IN_FRAME && tall < FILLS) bad.push(`${id} (${screen}): only ${Math.round(inFrame * 100)}% of its centrepiece in the frame`);
      // and every moving part of it in the frame
      for (const pb of parts) {
        const q = pb.getCenter(new THREE.Vector3()).project(cam);
        if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1) bad.push(`${id} (${screen}): a moving part of its centrepiece out of the frame`);
      }
    }
    // what stands between it and the door (its own solids and the room's shell aside)
    const solids = v.boxes.filter((s) => s.who !== "centre").map((s) => new THREE.Box3(new THREE.Vector3(s.x - s.w / 2, 0, s.z - s.d / 2), new THREE.Vector3(s.x + s.w / 2, s.h, s.z + s.d / 2)));
    const eye = new THREE.Vector3(ax, DOOR_VIEW.eye, eyeZ), covered = hidden(eye, box, solids);
    if (covered > COVER) bad.push(`${id}: ${Math.round(covered * 100)}% of its centrepiece hidden behind what stands in front of it`);
    for (const pb of parts) if (hidden(eye, pb, solids) > 0.5) bad.push(`${id}: a moving part of its centrepiece hidden behind what stands in front of it`);
    rooms.drop(r);
    n++;
  }
  assert.ok(n >= 60, `${n} rooms`);
  assert.deepEqual(bad, [], bad.join("\n"));
});
