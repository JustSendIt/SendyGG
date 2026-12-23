// The element sets' wearables fit every Sendling (contracts/sendlings/ELEMENTS.md "The element sets"; the owner,
// 2026-12-06: "fix the element wearables so they fit well on all sendlings"). Here the game's own avatar (avatar.js,
// the real Sendling model, its clips and its procedural poses) wears each of the 66 pieces, built by elementgear.js at
// the plain base tier and at the top tier of both branches, through every eye shape (look.js applyEyes: the kit's
// lids and lashes) and posed as the game poses it: standing, walking, running, riding (seated, stood on the pedals,
// no hands, superman, can-can), skiing (carving, snowplough, skating, in the air), seated (chairlift, gondola) and
// swimming. Every vertex of every part is measured where it is drawn, never a box's corners:
//   - nothing sinks into the Sendling: each vertex is outside its surface (the hull, the face's eyes, pupils, brows,
//     blush, mouth, and that eye shape's lids and lashes), measured along the ray from the hull's axis (and, under the
//     belly and over the head where the surface slopes, across the slope); the loose embers, motes, sparks
//     and drops (`userData.fx`) may only graze it as they drift past;
//   - what lies on the body lies flush (`userData.flush` parts: at most 0.014 m off it, t_body.py FLUSH);
//   - nothing crosses an arm, a mitten, a leg or a foot in any pose (where a limb comes out of the hull, within
//     clip.py's JOINT of its pivot, is the hull's);
//   - the goggles ring each eye with its lids and lashes inside their lens;
//   - the trail, the pet and the Vehicle wrap go where every other piece of their slot goes (a pet: a companion,
//     pets/companion.js, like every other pet).
// The combinations (each piece beside every other wardrobe piece) are the wearables audit's: clip.py and fitsearch.py
// fit them in models/wardrobe/fit.json, which sendlings-fit.test.mjs and fit-pairs.test.mjs check.
// ELEMENT_FIT_REPORT=<file> writes every measurement.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public");
// (the game's modules run here as in the browser: fetch reads public/, and the clock is the test's own)
const RealRequest = globalThis.Request;
globalThis.Request = class extends RealRequest {
  constructor(u, o) {
    super(typeof u === "string" ? new URL(u, "http://local/") : u, o);
  }
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (req) => {
  const u = new URL(typeof req === "string" ? req : req.url, "http://local/");
  if (u.host !== "local") return realFetch(req);
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  return fs.existsSync(f) ? new Response(fs.readFileSync(f), { status: 200 }) : new Response("", { status: 404 });
};
globalThis.ProgressEvent ??= class extends Event {
  constructor(t, o = {}) {
    super(t);
    Object.assign(this, o);
  }
};
let NOW = 0;
performance.now = () => NOW * 1000;

const THREE = await import("three");
const { createAvatar } = await import("../../public/js/meta/avatar.js");
const { applyEyes } = await import("../../public/js/meta/sendlings/look.js");
const { DRAWN, buildElementPiece, disposeTree, fitOf } = await import("../../public/js/meta/sendlings/elementgear.js");
const { ELEMENTS } = await import("../../public/js/meta/sendlings/elements.js");
const MAN = JSON.parse(fs.readFileSync(path.join(PUB, "models/wardrobe/manifest.json"), "utf8")).items;
const LOOKS = JSON.parse(fs.readFileSync(path.join(PUB, "meta/sendling-looks.json"), "utf8"));

const SINK = 0.004; // m a vertex may sit under the surface (the hull's facets, the measuring grid)
const FLUSH = 0.014; // m a part lying on the body may stand off it (t_body.py FLUSH)
const BAND = 0.03; // m a greave's band stands off its leg (elementgear.js greave: its shell and rims)
const FX_SINK = 0.015; // m a loose ember, mote, spark or drop may graze into the body (as it drifts past, never through)
const JOINT = { Arm: 0.16, Leg: 0.11 }; // clip.py: within this of its pivot a limb is coming out of the hull
const SETS = [
  [0, 0],
  [9, 0],
  [9, 1],
]; // [tier, branch]: the plain base set, and the top tier of each branch (each tier only adds to the one before)

// --- the poses, as the game makes them (avatar.js update): a frame is every rig node's transform at a moment ----------
const POSES_ONLY = process.env.ELEMENT_FIT_POSES?.split(","); // (while working on some poses: ELEMENT_FIT_POSES=superman)
const POSES = [
  ["standing", { speed: 0 }, 4, 2],
  ["walking", { speed: 3 }, 6, 0.83],
  ["running", { speed: 8, run: true }, 6, 0.57],
  ["riding, seated", { jet: true, speed: 6 }, 2, 1],
  ["riding, stood on the pedals", { jet: true, jetStand: 1, speed: 6 }, 2, 1],
  ["riding, no hands", { jet: true, jetPose: "nohands", jetPoseK: 1, speed: 6 }, 1, 1],
  ["riding, superman", { jet: true, jetPose: "superman", jetPoseK: 1, speed: 6 }, 1, 1],
  ["riding, can-can", { jet: true, jetPose: "cancan", jetPoseK: 1, speed: 6 }, 1, 1],
  ["skiing, carving", { ski: 1, skiEdge: 0.6, speed: 10, turn: 0.6 }, 2, 1],
  ["skiing, snowplough", { ski: 1, skiBrake: 1, speed: 3 }, 1, 1],
  ["skiing, skating", { ski: 1, skiPush: true, speed: 3 }, 4, 1],
  ["skiing, in the air", { ski: 2, grounded: false, vy: 2, speed: 8 }, 2, 0.6],
  ["seated, chairlift", { ski: 4 }, 1, 1],
  ["seated, gondola", { ski: 4, cabin: true }, 1, 1],
  ["swimming", { swim: 2, speed: 2 }, 6, 2],
];
const REST = { speed: 0, run: false, grounded: true, vy: 0, turn: 0, fly: false, float: false, swim: 0, ski: 0, skiEdge: 0, skiBrake: 0, skiPush: false, board: false, jet: false, jetStand: 0, jetPose: null, jetPoseK: 0, cabin: false };

let setup = null;
async function world() {
  if (setup) return setup;
  const av = createAvatar({ shadows: false });
  await av.ready;
  await applyEyes(av, { eyeShape: band("Classic").min, eyeColour: 50 });
  av.hangObject("dressed", "body", new THREE.Group()); // (dressed: the arms keep to their band, avatar.js keepArms)
  const root = av.root, body = root.getObjectByName("Sendling_Body");
  const nodes = [];
  root.traverse((o) => nodes.push(o));
  // (twice: as a dressed Sendling moves, and with a cuff round each wrist or goggles on, whose arms take a ride's bars wider)
  let t = 0;
  const capture = () => {
    const frames = [];
    for (const [name, m, n, span] of POSES.filter(([name]) => !POSES_ONLY || POSES_ONLY.some((w) => name.includes(w)))) {
      av.setMotion({ ...REST, ...m });
      for (let i = 0; i < 90; i++) av.update(1 / 60, (t += 1 / 60));
      for (let k = 0; k < n; k++) {
        for (let i = 0, steps = Math.max(1, Math.round((span / n) * 60)); i < steps; i++) av.update(1 / 60, (t += 1 / 60));
        root.updateMatrixWorld(true);
        frames.push({ name, t, state: nodes.map((o) => [o, o.position.clone(), o.quaternion.clone(), o.scale.clone(), o.visible]) });
      }
    }
    av.setMotion(REST);
    for (let i = 0; i < 90; i++) av.update(1 / 60, (t += 1 / 60));
    return frames;
  };
  const frames = capture();
  // (posed again as the game poses a Sendling wearing cuffs, goggles or greaves: avatar.js, a piece's `userData.grip`)
  for (const w of ["hand", "handL"]) av.hangObject(`cuff-${w}`, w, Object.assign(new THREE.Group(), { userData: { grip: [w, "legs"] } }));
  const cuffFrames = capture();
  for (const w of ["hand", "handL"]) av.unhang(`cuff-${w}`);
  av.unhang("dressed");
  // the limbs: each part's own geometry, for "is this point inside it" (each is convex: a cylinder, a mitten, a foot)
  const limbs = [];
  for (const side of ["L", "R"]) {
    for (const [part, kind, pivot] of [
      [`Sendling_Arm_${side}`, "Arm", `Sendling_Shoulder_${side}`],
      [`Sendling_Hand_${side}`, "Arm", `Sendling_Shoulder_${side}`],
      [`Sendling_Leg_${side}_1`, "Leg", `Sendling_Leg_${side}`],
      [`Sendling_Leg_${side}_2`, "Leg", `Sendling_Leg_${side}`],
    ]) {
      const mesh = root.getObjectByName(part);
      assert.ok(mesh?.isMesh, `the Sendling has its ${part}`);
      const planes = convex(mesh.geometry);
      // (a mitten has a thumb: not convex, so whether a point is in it is counted along rays instead)
      limbs.push({ name: part.replace("Sendling_", ""), kind, mesh, pivot: root.getObjectByName(pivot), planes, solid: /Hand/.test(part) ? solidOf(mesh.geometry) : null });
    }
  }
  // (each leg's axis and radius, in its own space: elementgear.js measures them so)
  const legs = Object.fromEntries(Object.values(fitOf(av).legs).map((l) => [l.node.name, l]));
  setup = { av, root, body, frames, cuffFrames, limbs, legs, base: surface(body, partsOf(body, root, false), { y0: 0.25, y1: 1.85, dy: 0.005, t0: -180, t1: 180, dt: 2 }), eyes: new Map() };
  for (const f of [...frames, ...cuffFrames]) pose(setup, f), (f.marks = limbMarks(setup));
  return setup;
}
const band = (name) => LOOKS.eyeShape.bands.find((b) => b.name === name);

/** Puts frame `f` back on the avatar (every node's transform), at its moment. */
function pose(S, f) {
  for (const [o, p, q, s, v] of f.state) o.position.copy(p), o.quaternion.copy(q), o.scale.copy(s), (o.visible = v);
  NOW = f.t;
  S.root.updateMatrixWorld(true);
}

/** A convex part's faces as planes (normal, offset), merged; throws if the part isn't convex. */
function convex(geo) {
  const pos = geo.attributes.position, idx = geo.index;
  const tri = (i) => [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i * 3 + k) : i * 3 + k));
  const n = (idx ? idx.count : pos.count) / 3, planes = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c] = tri(i);
    const nrm = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (nrm.lengthSq() < 1e-12) continue;
    nrm.normalize();
    const d = nrm.dot(a);
    if (!planes.some((p) => p.n.dot(nrm) > 0.9999 && Math.abs(p.d - d) < 1e-4)) planes.push({ n: nrm, d });
  }
  // (every vertex is on or behind every face: a convex part)
  const v = new THREE.Vector3();
  let worst = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    for (const p of planes) worst = Math.max(worst, p.n.dot(v) - p.d);
  }
  return { planes, worst };
}
/** A part that isn't convex (a mitten), for counting crossings along rays in its own space. */
function solidOf(geo) {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  m.updateMatrixWorld(true);
  return m;
}
const RAYS = [new THREE.Vector3(1, 0.13, 0.07), new THREE.Vector3(-0.11, 1, 0.05), new THREE.Vector3(0.06, -0.09, 1)].map((v) => v.normalize());
const limbRay = new THREE.Raycaster();
/** How far point `p` (the limb's own space) is in limb L: > 0 inside (a convex part: to its nearest face; a mitten:
 *  inside along most of three rays, to its nearest surface along them), else 0. */
function inLimb(L, p) {
  if (!L.solid) return Math.max(0, depthIn(L.planes.planes, p));
  let odd = 0, near = Infinity;
  for (const d of RAYS) {
    for (const dir of [d, d.clone().negate()]) {
      limbRay.set(p, dir);
      const hits = limbRay.intersectObject(L.solid, false);
      if (dir === d && hits.length % 2) odd++;
      if (hits.length) near = Math.min(near, hits[0].distance);
    }
  }
  return odd >= 2 ? near : 0;
}
/** How far point `p` (the part's own space) is inside a convex part: > 0 inside, by its distance to the nearest face. */
function depthIn(planes, p) {
  let d = Infinity;
  for (const pl of planes) {
    const out = pl.n.dot(p) - pl.d;
    if (out >= 0) return 0;
    d = Math.min(d, -out);
  }
  return d;
}

/**
 * The Sendling's surfaces, measured along rays out from the hull's axis (its body's own space): for each height and
 * turn, where each of its parts is crossed. A closed part (the hull, the fin, the nozzle, the blush, an eye, a pupil, a
 * brow, a lash) holds a point if a ray out from the point crosses it an odd number of times; an open one lying on
 * another (an eye shape's lid) holds everything under it.
 */
function surface(body, groups, { y0, y1, dy, t0, t1, dt }) {
  const rows = Math.round((y1 - y0) / dy) + 1, cols = Math.round((t1 - t0) / dt) + 1;
  const hits = new Array(rows * cols), outer = new Float32Array(rows * cols);
  const side = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const probes = [];
  groups.forEach(({ meshes }, gi) =>
    meshes.forEach((m) => {
      const p = new THREE.Mesh(m.geometry, side);
      p.matrixAutoUpdate = false;
      p.matrixWorld.copy(m.matrixWorld);
      p.userData.g = gi;
      probes.push(p);
    }),
  );
  const ray = new THREE.Raycaster();
  const toBody = body.matrixWorld.clone().invert();
  const o = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const th = THREE.MathUtils.degToRad(t0 + j * dt), y = y0 + i * dy;
      o.set(0, y, 0).applyMatrix4(body.matrixWorld);
      d.set(Math.sin(th), 0, Math.cos(th)).transformDirection(body.matrixWorld);
      ray.set(o, d);
      ray.far = 3;
      const list = [];
      let far = 0;
      for (const h of ray.intersectObjects(probes, false)) {
        q.copy(h.point).applyMatrix4(toBody);
        const r = Math.hypot(q.x, q.z);
        list.push([h.object.userData.g, r]);
        far = Math.max(far, r);
      }
      hits[i * cols + j] = list;
      outer[i * cols + j] = far;
    }
  }
  const cell = (y, th) => {
    const i = Math.round((y - y0) / dy), j = Math.round((THREE.MathUtils.radToDeg(th) - t0) / dt);
    return i < 0 || j < 0 || i >= rows || j >= cols ? -1 : i * cols + j;
  };
  /** How deep a point is in the Sendling on one ray (0: outside every part). */
  const along = (k, r) => {
    let deep = 0;
    groups.forEach(({ open }, gi) => {
      let n = 0, exit = Infinity, far = 0;
      for (const [g, h] of hits[k]) if (g === gi) (far = Math.max(far, h)), h > r && (n++, (exit = Math.min(exit, h)));
      if (open ? far > r : n % 2) deep = Math.max(deep, (open ? far : exit) - r);
    });
    return deep;
  };
  return {
    rows, cols, y0, dy, t0, dt, outer, cell,
    /** How deep point (y, turn, r) is in the Sendling: on all four rays round it, the least (an edge never counts). */
    depth(y, th, r) {
      const fi = (y - y0) / dy, fj = (THREE.MathUtils.radToDeg(th) - t0) / dt;
      if (fi < 0 || fj < 0 || fi > rows - 1 || fj > cols - 1) return 0;
      const i0 = Math.floor(fi), j0 = Math.floor(fj);
      let d = Infinity;
      for (const i of [i0, Math.min(rows - 1, i0 + 1)]) for (const j of [j0, Math.min(cols - 1, j0 + 1)]) d = Math.min(d, along(i * cols + j, r));
      // (under the belly and over the head the surface slopes or lies flat: the way out there is down or up as well as
      // out; from how far each is, how deep the point is across the slope between them)
      if (d > 0.002) {
        const j = Math.round(fj), at = (i) => along(i * cols + j, r);
        let v = Infinity;
        for (let i = i0; i >= 0 && y - (y0 + i * dy) < 3 * d; i--) if (!at(i)) (v = y - (y0 + i * dy)), (i = -1);
        for (let i = i0 + 1; i < rows && y0 + i * dy - y < Math.min(v, 3 * d); i++) if (!at(i)) (v = y0 + i * dy - y), (i = rows);
        if (v < Infinity) d = (d * v) / Math.hypot(d, v);
      }
      return d;
    },
    /** How far out the Sendling's outermost surface is there (0 off the map). */
    out(y, th) {
      const k = cell(y, th);
      return k < 0 ? 0 : outer[k];
    },
  };
}
/** The Sendling's own parts, grouped: each closed part apart (an eye shape's lids are open, lying on the eye). */
function partsOf(body, root, face) {
  const by = (re) => {
    const list = [];
    (face ? root : body).traverse((o) => o.isMesh && re.test(o.name) && list.push(o));
    return list;
  };
  if (!face)
    return [
      { name: "hull", meshes: body.children.filter((o) => o.isMesh && /_Body001(_1|_5)?$/.test(o.name)) },
      ...["_2", "_3", "_4"].map((k) => ({ name: { _2: "fin", _3: "nozzle", _4: "blush" }[k], meshes: body.children.filter((o) => o.isMesh && o.name.endsWith(`Body001${k}`)) })),
    ];
  const out = [];
  for (const s of ["L", "R"]) for (const part of ["Eye", "Pupil", "Shine", "Brow"]) out.push({ name: `${part}_${s}`, meshes: by(new RegExp(`^Sendling_${part}_${s}$`)) });
  root.traverse((o) => o.isMesh && o.userData.sendlingKit && out.push({ name: o.name, meshes: [o], open: /^(Lid|Lash|Iris)/.test(o.name) }));
  return out.filter((g) => g.meshes.length);
}

/** The face's surfaces with this eye shape's lids and lashes on (and the eyes, pupils and brows). */
async function eyeSurface(S, b) {
  if (S.eyes.has(b.name)) return S.eyes.get(b.name);
  await applyEyes(S.av, { eyeShape: b.min, eyeColour: 50 });
  S.root.updateMatrixWorld(true);
  const m = surface(S.body, partsOf(S.body, S.root, true), { y0: 0.7, y1: 1.45, dy: 0.005, t0: -100, t1: 100, dt: 1.2 });
  S.eyes.set(b.name, m);
  return m;
}

/**
 * Where, in this frame, each limb is in the Sendling's body itself (a chairlift's rider's arms reach forward through
 * its cheeks): for each spot of the body's surface, a bit for each limb holding it.
 */
function limbMarks(S) {
  const B = S.base, marks = new Uint8Array(B.rows * B.cols);
  const limbs = S.limbs.map((L, bit) => ({ ...L, bit, inv: L.mesh.matrixWorld.clone().invert(), box: new THREE.Box3().setFromObject(L.mesh).expandByScalar(0.01) }));
  const p = new THREE.Vector3(), l = new THREE.Vector3();
  for (let i = 0; i < B.rows; i++) {
    for (let j = 0; j < B.cols; j++) {
      const k = i * B.cols + j, r = B.outer[k];
      if (!r) continue;
      const th = THREE.MathUtils.degToRad(B.t0 + j * B.dt);
      p.set(Math.sin(th) * r, B.y0 + i * B.dy, Math.cos(th) * r).applyMatrix4(S.body.matrixWorld);
      for (const L of limbs) if (L.box.containsPoint(p) && inLimb(L, l.copy(p).applyMatrix4(L.inv)) > 0) marks[k] |= 1 << L.bit;
    }
  }
  return marks;
}
/** Whether limb `bit` is in the body within a few centimetres of spot (y, turn). */
function marked(S, marks, y, th, bits, reach = 3) {
  const B = S.base, k = B.cell(y, th);
  if (k < 0) return false;
  const i0 = Math.floor(k / B.cols), j0 = k % B.cols;
  for (let i = Math.max(0, i0 - reach); i <= Math.min(B.rows - 1, i0 + reach); i++) for (let j = Math.max(0, j0 - reach); j <= Math.min(B.cols - 1, j0 + reach); j++) if (marks[i * B.cols + j] & bits) return true;
  return false;
}

/** Every solid vertex of a hung piece where it is drawn now (its parts on the limbs too), in world space. */
function solidVerts(S, key) {
  const out = [];
  const roots = [S.av.hung[key], ...(S.av.hungParts?.[key] ?? [])].filter(Boolean);
  const v = new THREE.Vector3(), m = new THREE.Matrix4();
  // (drawn: each part's own animation runs as it is drawn, where it is drawn, as the renderer runs it)
  S.root.updateMatrixWorld(true);
  for (const r of roots) r.traverse((o) => o.onBeforeRender?.());
  S.root.updateMatrixWorld(true);
  for (const r of roots) {
    if (!visibleUp(r)) continue; // (a leg hidden on a chairlift's seat: what rides it hides with it)
    const walk = (o, flush, seat, rides, fx) => {
      if (!o.visible) return;
      const f = flush || Boolean(o.userData.flush), st = seat || Boolean(o.userData.seat), x = fx || Boolean(o.userData.fx);
      if (o.isMesh) {
        const pos = o.geometry.attributes.position;
        const n = o.isInstancedMesh ? o.count : 1;
        for (let k = 0; k < n; k++) {
          if (o.isInstancedMesh) o.getMatrixAt(k, m), m.premultiply(o.matrixWorld);
          else m.copy(o.matrixWorld);
          for (let i = 0; i < pos.count; i++) out.push({ p: v.fromBufferAttribute(pos, i).applyMatrix4(m).clone(), o, flush: f, seat: st, rides, fx: x });
        }
      }
      for (const c of o.children) walk(c, f, st, rides, x);
    };
    walk(r, false, false, riderBits(S, r), false);
  }
  return out;
}
/** The limbs a hung part rides (its root is under that limb's pivot: it moves with it), as bits of S.limbs. */
function riderBits(S, r) {
  let bits = 0;
  S.limbs.forEach((L, i) => {
    for (let p = r.parent; p; p = p.parent) if (p === L.pivot) return void (bits |= 1 << i);
  });
  return bits;
}

/** Measures a hung piece in the current frame: how deep it sinks, how far its flush parts float, what limb it crosses. */
function measure(S, key, face, what, into, marks) {
  const toBody = S.body.matrixWorld.clone().invert();
  const vs = solidVerts(S, key);
  const limbs = S.limbs.map((L, bit) => ({ ...L, bit, inv: L.mesh.matrixWorld.clone().invert(), piv: L.pivot.getWorldPosition(new THREE.Vector3()), box: new THREE.Box3().setFromObject(L.mesh), on: L.mesh.visible && visibleUp(L.mesh) }));
  const q = new THREE.Vector3(), l = new THREE.Vector3();
  const gaps = new Map(); // a flush part's closest approach to the body round it (by turn and height)
  for (const { p, o, flush, seat, rides, fx } of vs) {
    q.copy(p).applyMatrix4(toBody);
    const r = Math.hypot(q.x, q.z), th = Math.atan2(q.x, q.z);
    const deep = Math.max(S.base.depth(q.y, th, r), face?.depth(q.y, th, r) ?? 0);
    // the loose embers, motes, sparks and drops: they drift and fly, but never through the Sendling itself
    if (fx) {
      if (deep > FX_SINK && !(rides && marked(S, marks, q.y, th, rides))) note(into, "loose bits pass through the body", deep, what, `${o.name || o.type} at y ${q.y.toFixed(3)}, ${Math.round(THREE.MathUtils.radToDeg(th))}°`);
      continue;
    }
    // (a part riding a limb goes where the limb goes: where the pose itself puts that limb in the body, so is the part;
    // a leg's, as deep as the leg's own surface right under it is, and its own thickness over that)
    if (deep > SINK && !(rides && (deep <= SINK + legSunk(S, p, rides, toBody) || marked(S, marks, q.y, th, rides)))) note(into, "sink", deep, what, `${o.name || o.type} at y ${q.y.toFixed(3)}, ${Math.round(THREE.MathUtils.radToDeg(th))}°`);
    const s = S.base.out(q.y, th);
    if (flush && s > 0 && !seat) {
      const cell = `${o.uuid}:${Math.round(THREE.MathUtils.radToDeg(th) / 6)}:${Math.round(q.y / 0.03)}`;
      gaps.set(cell, Math.min(gaps.get(cell) ?? Infinity, r - s));
    }
    for (const L of limbs) {
      // (its own limb too: a cuff round the forearm never into the mitten, a greave never into its leg)
      if (!L.on || !L.box.containsPoint(p) || p.distanceTo(L.piv) < JOINT[L.kind]) continue;
      if (seat && L.kind === "Leg") continue; // (the legs come out through a seat: t_body.py)
      const d = inLimb(L, l.copy(p).applyMatrix4(L.inv));
      if (d <= 0.002) continue;
      // (lying on the body where the pose itself puts this limb into the body: the limb's crossing, not the piece's)
      if (r < s + FLUSH + 0.006 && marked(S, marks, q.y, th, 1 << L.bit)) continue;
      note(into, `crosses ${L.name}`, d, what, `${o.name || o.type} at y ${q.y.toFixed(3)}, ${Math.round(THREE.MathUtils.radToDeg(th))}°`);
    }
  }
  // (a band's inner rows lie on the body at its edges, its face over them: a spot floats when nothing of that part
  // within a cell of it lies on the body)
  for (const [cell, g] of gaps) {
    if (g <= FLUSH + 0.002) continue;
    const [id, a, b] = cell.split(":"), near = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.push(gaps.get(`${id}:${+a + i}:${+b + j}`) ?? Infinity);
    const m = Math.min(...near);
    if (m > FLUSH + 0.002) note(into, "floats", m, what, `${a}:${b}`);
  }
}
const visibleUp = (o) => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};
/**
 * How deep in the body the pose puts the leg a part rides, right under point p (world): the leg's surface between p and
 * the leg's axis, how deep that is, and how far p stands off that surface (a greave's band, up to BAND of it, where
 * the leg there is at the body: a ring round a leg pressed to the belly touches it by its own thickness; what stands
 * off further, spikes, flames, rocks, may not).
 */
function legSunk(S, p, rides, toBody) {
  const l = new THREE.Vector3(), f = new THREE.Vector3(), w = new THREE.Vector3();
  let most = 0;
  S.limbs.forEach((L, i) => {
    const leg = S.legs[L.pivot.name];
    if (!(rides & (1 << i)) || !leg) return;
    l.copy(p).applyMatrix4(leg.node.matrixWorld.clone().invert());
    f.copy(leg.dir).multiplyScalar(l.clone().sub(leg.c).dot(leg.dir)).add(leg.c);
    w.subVectors(l, f);
    const rho = w.length();
    if (rho < 1e-6) return;
    const on = f.addScaledVector(w, Math.min(rho, leg.r) / rho).applyMatrix4(leg.node.matrixWorld).applyMatrix4(toBody);
    const d = S.base.depth(on.y, Math.atan2(on.x, on.z), Math.hypot(on.x, on.z));
    most = Math.max(most, d + Math.min(BAND, Math.max(0, rho - leg.r)));
  });
  return most;
}
function note(into, kind, d, what, where) {
  const k = (into[kind] ??= { n: 0, worst: 0, at: null });
  k.n++;
  if (d > k.worst) (k.worst = +d.toFixed(4)), (k.at = `${what}: ${where}`);
}

const ONLY = process.env.ELEMENT_FIT_ONLY?.split(","); // (while working on some slots: ELEMENT_FIT_ONLY=hand,handLeft)
const pieces = () => {
  const out = [];
  for (const [id, it] of Object.entries(MAN)) {
    if (!it.element || !DRAWN.includes(it.slot) || (ONLY && !ONLY.includes(it.slot))) continue;
    const e = ELEMENTS.findIndex((x) => x.id === it.element);
    // (the right hand's piece is either-hand: it is worn in the left too)
    for (const side of it.slot === "hand" ? ["hand", "handL"] : [null]) out.push({ id: Number(id), name: it.name, slot: it.slot, e, side });
  }
  return out;
};

const report = {};
test("every element piece is measured: the 54 drawn here, the 6 trails and the 6 Vehicle wraps elsewhere", () => {
  const all = Object.entries(MAN).filter(([, it]) => it.element);
  assert.equal(all.length, 66);
  assert.equal(all.filter(([, it]) => DRAWN.includes(it.slot)).length, 54);
  assert.deepEqual([...new Set(all.filter(([, it]) => !DRAWN.includes(it.slot)).map(([, it]) => it.slot))].sort(), ["trail", "wrap"]);
});

test("the limbs measured are convex, and the surface is the Sendling's", async () => {
  const S = await world();
  for (const L of S.limbs) if (!L.solid) assert.ok(L.planes.worst < 0.005, `${L.name} is convex (${L.planes.worst}: its quads are not quite flat)`);
  // a mitten: its middle is in it, a point a hand's breadth off it is not
  for (const L of S.limbs.filter((x) => x.solid)) {
    L.mesh.geometry.computeBoundingBox();
    const c = L.mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    assert.ok(inLimb(L, c) > 0.03, `${L.name}: its middle is in it`);
    assert.equal(inLimb(L, c.clone().add(new THREE.Vector3(0.4, 0, 0))), 0, `${L.name}: beside it is not`);
  }
  // the hull at its widest, about 0.52 m out at 1 m up; its top about 1.79
  const w = S.base.out(1.0, 0.0);
  assert.ok(w > 0.48 && w < 0.56, `the hull at 1 m (${w})`);
  assert.ok(S.frames.length > 30, `the poses (${S.frames.length} frames)`);
});

test("every element piece, at every tier, sits on the Sendling without sinking into it, floating off it or crossing a limb, in every pose", async () => {
  const S = await world();
  await applyEyes(S.av, { eyeShape: band("Classic").min, eyeColour: 50 });
  const classic = await eyeSurface(S, band("Classic"));
  const bad = [];
  // (a pet is a companion of its own, as every pet is: pets/companion.js places it, beside you, in your lap on a ride,
  // perched on your head; the last test here)
  for (const P of pieces().filter((x) => x.slot !== "pet")) {
    for (const [tier, style] of SETS) {
      const what = `${P.id} ${P.name}${P.side === "handL" ? " (left hand)" : ""}, tier ${tier}${tier ? ` branch ${style}` : ""}`;
      const into = (report[what] = {});
      pose(S, S.frames[0]);
      const built = buildElementPiece(S.av, { element: P.e, slot: P.slot, tier, style, side: P.side });
      assert.ok(built, `${what} builds`);
      S.av.hangObject("w", built.attach, built.obj);
      for (const f of ["hand", "handLeft", "eyes", "feet"].includes(P.slot) ? S.cuffFrames : S.frames) {
        pose(S, f);
        measure(S, "w", classic, `${what}, ${f.name}`, into, f.marks);
      }
      S.av.unhang("w");
      disposeTree(built.obj);
      for (const [kind, k] of Object.entries(into)) bad.push(`${what}: ${kind} ×${k.n}, worst ${k.worst} m (${k.at})`);
    }
  }
  if (process.env.ELEMENT_FIT_REPORT) fs.writeFileSync(process.env.ELEMENT_FIT_REPORT, JSON.stringify(report, null, 1));
  assert.deepEqual(bad, []);
});

test("eyewear, face marks and headwear go round every eye shape, its lids and lashes, built as the eyes are drawn", async () => {
  const S = await world();
  const bad = [];
  const near = pieces().filter((P) => ["eyes", "face", "head"].includes(P.slot));
  for (const b of LOOKS.eyeShape.bands) {
    await applyEyes(S.av, { eyeShape: b.min, eyeColour: 50 });
    const m = await eyeSurface(S, b);
    const f = S.frames[0];
    pose(S, f);
    for (const P of near) {
      for (const [tier, style] of SETS) {
        const what = `${P.id} ${P.name}, tier ${tier}${tier ? ` branch ${style}` : ""}, ${b.name} eyes`;
        const into = (report[what] = {});
        const built = buildElementPiece(S.av, { element: P.e, slot: P.slot, tier, style });
        S.av.hangObject("w", built.attach, built.obj);
        measure(S, "w", m, what, into, f.marks);
        S.av.unhang("w");
        disposeTree(built.obj);
        for (const [kind, k] of Object.entries(into)) bad.push(`${what}: ${kind} ×${k.n}, worst ${k.worst} m (${k.at})`);
      }
    }
  }
  await applyEyes(S.av, { eyeShape: band("Classic").min, eyeColour: 50 });
  if (process.env.ELEMENT_FIT_REPORT) fs.writeFileSync(process.env.ELEMENT_FIT_REPORT, JSON.stringify(report, null, 1));
  assert.deepEqual(bad, []);
});

test("the trails, the pets and the Vehicle wraps go where every other piece of their slot goes", async () => {
  const { wardrobeLedgerId, wardrobeTrailOf } = await import("../../public/js/meta/sendlings/data.js");
  const { wrapOfLook, WRAPS } = await import("../../public/js/meta/wrap.js");
  const S = await world();
  const wear = (slot, type) => Array.from({ length: 16 }, (_, i) => (i === slot ? wardrobeLedgerId(type) : 0n));
  const of = (slot, element) => Object.entries(MAN).filter(([, it]) => it.slot === slot && Boolean(it.element) === element);
  const man = { items: MAN };
  // a trail: drawn behind the Sendling by trails.js (a map find's way), never hung on it
  const [mapFind] = of("trail", false);
  assert.ok(wardrobeTrailOf(wear(7, Number(mapFind[0])), man), "a map find's trail draws");
  for (const [id, it] of of("trail", true)) {
    assert.deepEqual(wardrobeTrailOf(wear(7, Number(id)), man), { key: it.trail, week: 1 }, `${it.name} draws as a trail`);
    assert.equal(buildElementPiece(S.av, { element: ELEMENTS.findIndex((x) => x.id === it.element), slot: "trail", tier: 9 }), null, `${it.name} hangs nothing`);
  }
  // a Vehicle wrap: the ride under the Sendling wears its skin (wrap.js), never the Sendling
  for (const [id, it] of of("wrap", true)) {
    assert.equal(await wrapOfLook({ worn: wear(9, Number(id)) }), it.wrap, `${it.name} skins the ride`);
    assert.ok(WRAPS[it.wrap], `${it.name}: its skin ${it.wrap}`);
    assert.equal(buildElementPiece(S.av, { element: ELEMENTS.findIndex((x) => x.id === it.element), slot: "wrap", tier: 9 }), null, `${it.name} hangs nothing`);
  }
  // a pet: a companion like every other pet (pets/companion.js: it follows you, rides with you, perches), of a kind
  // the pets know (pets/kinds.js: a kind in the table answers the same whether the piece floats or not), and taken
  // off with its slot
  const { petKind } = await import("../../public/js/meta/pets/kinds.js");
  pose(S, S.frames[0]);
  for (const [id, it] of of("pet", true)) {
    assert.deepEqual(petKind(Number(id), { floats: true }), petKind(Number(id), { floats: false }), `${it.name}: a kind of its own`);
    for (const [tier, style] of SETS) {
      const built = buildElementPiece(S.av, { element: ELEMENTS.findIndex((x) => x.id === it.element), slot: "pet", tier, style });
      assert.equal(built.attach, "pet", `${it.name} goes in the pet slot`);
      S.av.hangObject("w", built.attach, built.obj, { typeId: Number(id) });
      assert.equal(S.av.hung.w, built.obj, `${it.name} tier ${tier}: worn`);
      let under = false;
      for (let o = built.obj.parent; o; o = o.parent) under ||= o === S.av.attach.pet;
      assert.ok(!under && built.obj.parent, `${it.name} tier ${tier}: the companion's, not stuck at the pet's spot`);
      S.av.unhang("w");
      assert.ok(!built.obj.parent, `${it.name} tier ${tier}: off with its slot`);
      disposeTree(built.obj);
    }
  }
});

test("what stands well off a body piece's back steps aside under a back piece, and comes back once it is off", async () => {
  const S = await world();
  pose(S, S.frames[0]);
  const drawn = () => S.av.hung.w.getObjectByName("elementBody_Seat").onBeforeRender();
  for (const [e, name] of [[0, "the Ember Sash's flames"], [3, "the Gale Sash's ribbons"]]) {
    const built = buildElementPiece(S.av, { element: e, slot: "body", tier: 9, style: 0 });
    S.av.hangObject("w", built.attach, built.obj);
    const give = built.obj.getObjectByName("elementBody_give");
    assert.ok(give?.children.length, `${name} step aside`);
    drawn();
    assert.equal(give.visible, true, `${name} show with nothing on the back`);
    S.av.hangObject("b", "back", new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.1)));
    drawn();
    assert.equal(give.visible, false, `${name} step aside under a back piece`);
    S.av.unhang("b");
    drawn();
    assert.equal(give.visible, true, `${name} come back once it is off`);
    S.av.unhang("w");
    disposeTree(built.obj);
  }
});

test("every element piece at the top tier is a sensible size as drawn, and a back piece's sparks stay behind the Sendling", async () => {
  // (the pad card's sweep, tools/pad-card-steps.js: no piece over 2.6 m across. Crystal Wings' and Zephyr Wings' motes
  // once swirled a metre out from the back, round to the Sendling's front (0.54 m past its middle): a ring twice its
  // width. Now no back piece's sparks come more than 0.2 m past the middle, at any moment of their swirl.)
  const S = await world();
  pose(S, S.frames[0]);
  const realNow = Object.getOwnPropertyDescriptor(performance, "now");
  const bad = [];
  try {
    for (const P of pieces().filter((x) => x.side !== "handL")) {
      for (const style of [0, 1]) {
        const built = buildElementPiece(S.av, { element: P.e, slot: P.slot, tier: 9, style, side: P.side });
        S.av.hangObject("w", built.attach, built.obj);
        const all = new THREE.Box3(), sparks = new THREE.Box3();
        for (const t of [0.4, 1.7, 3.1, 4.6, 6.2]) {
          Object.defineProperty(performance, "now", { value: () => t * 1000, configurable: true, writable: true });
          for (const { p, fx } of solidVerts(S, "w")) (all.expandByPoint(p), fx && sparks.expandByPoint(p));
        }
        const s = all.getSize(new THREE.Vector3()), across = Math.max(s.x, s.y, s.z);
        const what = `${P.id} ${P.name}, tier 9 branch ${style}`;
        if (across > 2.6) bad.push(`${what}: ${across.toFixed(2)} m across`);
        if (P.slot === "back" && !sparks.isEmpty() && sparks.max.z > 0.2) bad.push(`${what}: its sparks reach ${sparks.max.z.toFixed(2)} m past the middle`);
        S.av.unhang("w");
        disposeTree(built.obj);
      }
    }
  } finally {
    if (realNow) Object.defineProperty(performance, "now", realNow);
    else delete performance.now;
  }
  assert.deepEqual(bad, []);
});
