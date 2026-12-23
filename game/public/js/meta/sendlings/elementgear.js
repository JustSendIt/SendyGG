// The element sets' wearables, drawn (contracts/sendlings/ELEMENTS.md "The element sets", elements.js): each element has
// a piece for every slot, real wardrobe copies its holder puts on or not, and a worn one is drawn here in its element's
// own materials at the wearer's gear tier, shaped by the skill-tree branch it took there. Tier 0 is the plain base set
// (bare iron, a dry shell, bare stone, still cloth, bare copper, plain glass: no glow, no power); every tier adds to the
// real element: fire is flame over a red-to-yellow gradient with embers rising, water is see-through running water with
// foam, earth is faceted rock with crystal veins, air is pale wind ribbons with drifting motes, lightning is copper with
// jagged bolts, ice is faceted ice with frost. The trail is particles (social/trails.js) and the Vehicle wrap skins the
// ride (wrapskin.js); every other piece is built here, measured on the Sendling it goes on so it sits flush: bands hug the
// hull's own radius, cuffs the arm's and the leg's, goggles ring the eyes on the hull, marks lie on its surface.
//
//   buildElementPiece(avatar, { element, slot, tier, style })   → { obj, attach } or null (no Sendling rig yet)
//
// `slot` is the catalogue's (body, face, eyes, head, handLeft, hand, back, feet, pet); `attach` the avatar attachment it
// hangs on (avatar.hangObject): "body" for the pieces built in the hull's own space, a hand's for its cuff, "pet" for the
// pet. A pair of feet pieces hangs at the body and its two halves (…_Leg_L, …_Leg_R) ride the legs in their own space.
// Each piece animates itself as it is drawn (onBeforeRender), so no frame hook is needed.
import * as THREE from "three";
import { ELEMENTS } from "./elements.js";
import { seconds as clock } from "../../helpers.js";

/** The set's slots drawn here (the trail and the Vehicle wrap are drawn elsewhere). */
export const DRAWN = ["body", "face", "eyes", "head", "handLeft", "hand", "back", "feet", "pet"];
const UP = new THREE.Vector3(0, 1, 0);

/** Builds element `element`'s piece for `slot`, at gear tier `tier` (0–9) of branch `style` (0/1), to fit `avatar`. */
export function buildElementPiece(avatar, opts) {
  const fit = ELEMENTS[opts?.element] && fitOf(avatar);
  const built = fit && buildPiece(avatar, fit, opts);
  if (!built) return null;
  keepOut(built.obj, fit); // (what flies free round it flows round the Sendling, never through it)
  return built;
}
function buildPiece(avatar, fit, { element, slot, tier = 0, style = 0, side = null }) {
  const E = ELEMENTS[element];
  tier = Math.max(0, Math.min(9, tier | 0));
  style = style ? 1 : 0;
  if (slot === "hand" || slot === "handLeft") {
    const at = side ?? (slot === "hand" ? "hand" : "handL");
    const arm = fit.arms[at];
    if (!arm) return null;
    const obj = bracer(E, tier, style, arm, slot === "hand");
    obj.userData.grip = [at]; // (avatar.js: that arm takes a ride's bar a little wider, the cuff clear of the belly)
    return { obj, attach: at };
  }
  if (slot === "pet") return { obj: pet(E, tier, style), attach: "pet" };
  if (slot === "back") {
    // on the back's own attachment, so a coat's back push (avatar.setBackPush) carries it out over the coat as well
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.copy(fit.bodyToAttach("back"));
    g.add(mantle(E, tier, style, fit));
    return { obj: g, attach: "back" };
  }
  if (slot === "feet") {
    const g = new THREE.Group();
    for (const s of ["L", "R"]) {
      const leg = fit.legs[s];
      if (!leg) continue;
      const half = greave(E, tier, style, leg, s);
      half.name = `elementFeet_Leg_${s}`; // rides that leg (avatar.hangObject), built in its own space
      g.add(half);
    }
    g.userData.grip = ["legs"]; // (avatar.js: a superman's legs go a little wider, the greaves clear of the belly)
    return { obj: g, attach: "body" };
  }
  const make = { body: sash, face: marks, eyes: goggles, head: crown }[slot];
  if (!make) return null;
  // built in the hull's own space, hung on the body's attachment: the one constant transform between them
  const inner = make(E, tier, style, fit);
  const give = inner.getObjectByName("elementBody_give");
  if (give) {
    // (what stands off a body piece's back steps aside while a back piece is on: that sits on the band itself)
    const shows = (o) => o.visible && (o.isMesh || o.children.some(shows));
    inner.getObjectByName("elementBody_Seat").onBeforeRender = () => (give.visible = !(avatar.attach?.back && shows(avatar.attach.back)));
  }
  const g = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.matrix.copy(fit.bodyToAttach("body"));
  g.add(inner);
  if (slot === "eyes") g.userData.grip = ["hand", "handL"]; // (avatar.js: a rider's mittens on the bars stay clear of the frame)
  return { obj: g, attach: "body" };
}

// --- measuring the Sendling --------------------------------------------------------------------------------------
const FITS = new WeakMap();
const HULL = /^(Tint_Primary|Tint_Accent)$/; // the hull's own surfaces (not its eyes, mouth, fin, nozzle or the raised blush on its cheeks)
const MOUTH = /^(Sendling_MouthInner|Tongue)$/; // the grin, carved into the hull
const BIN = 0.005;
const SOLID = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); // (for raycasting the Sendling's own parts from inside)
const FACE = { t0: -1.75, dt: Math.PI / 180, nt: 201, y0: 0.62, dy: 0.005, ny: 181 }; // the face's measured grid (turn, height)
const SHELL = { dy: 0.01, ny: 241, dt: Math.PI / 45, nt: 90 }; // the body's reach by height (from 0) and turn (from -π)

/**
 * What a piece fits to, measured on the avatar's rig (in each part's own space, so a pose never moves it): R(y) the
 * hull's radius about its upright axis at height y (the Sendling is round: one radius a height, cut exactly from its
 * surfaces), the top of the hull, where the grin's bottom is, what of the Sendling's own stands out of the hull (its
 * fin, its nozzle, its blush: `stands`, so a band leaves a gap round them), each leg's axis and radius just above the
 * foot, each arm's axis and radius at the mitten, the mitten's radius. The rig is measured once an avatar; the face
 * (`face`: the eyes, pupils, brows and whatever lids and lashes its eye shape gives it, look.js applyEyes) every
 * call, so a piece built after the eyes change fits the new ones. Null until the Sendling model is in.
 */
export function fitOf(avatar) {
  let rig = FITS.get(avatar);
  if (!rig) {
    rig = measureRig(avatar);
    if (!rig) return null;
    FITS.set(avatar, rig);
  }
  return { ...rig, face: measureFace(avatar, rig) };
}

const named = (root, suffix) => {
  let hit = null;
  root?.traverse((o) => (hit ||= o.name === suffix || o.name.endsWith(`_${suffix}`) ? o : null));
  return hit;
};
/** Each vertex of mesh `o` in the space `space` (a matrix taking world to that space). */
function eachVert(o, space, fn) {
  const m = space.clone().multiply(o.matrixWorld), pos = o.geometry.attributes.position, p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) fn(p.fromBufferAttribute(pos, i).applyMatrix4(m));
}
/** Each triangle of mesh `o` in that space. */
function eachTri(o, space, fn) {
  const m = space.clone().multiply(o.matrixWorld), pos = o.geometry.attributes.position, idx = o.geometry.index;
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = (idx ? idx.count : pos.count) / 3;
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k).applyMatrix4(m);
    fn(v[0], v[1], v[2]);
  }
}

function measureRig(avatar) {
  const root = avatar?.root;
  const body = named(root, "Body");
  if (!body || !avatar.attach?.body) return null;
  root.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const hull = [], others = [];
  body.traverse((o) => {
    if (!o.isMesh || !/_Body\d*(_\d+)?$/.test(o.name)) return;
    const mat = o.material?.name ?? "";
    if (HULL.test(mat)) hull.push(o);
    else if (!MOUTH.test(mat)) others.push(o);
  });
  // the hull's radius by height: each of its triangles cut at every height it spans, the farthest of the cuts
  const prof = new Float32Array(Math.ceil(2.4 / BIN));
  for (const o of hull) {
    eachTri(o, toBody, (a, b, c) => {
      const lo = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) / BIN)), hi = Math.min(prof.length - 1, Math.floor(Math.max(a.y, b.y, c.y) / BIN));
      for (let i = lo; i <= hi; i++) {
        const y = i * BIN;
        for (const [p, q] of [[a, b], [b, c], [c, a]]) {
          if ((p.y - y) * (q.y - y) > 0) continue;
          const k = q.y === p.y ? 0 : (y - p.y) / (q.y - p.y);
          const r = Math.hypot(p.x + (q.x - p.x) * k, p.z + (q.z - p.z) * k);
          if (r > prof[i]) prof[i] = r;
        }
      }
    });
  }
  let top = 0, bottom = Infinity;
  prof.forEach((r, i) => r > 0.02 && ((top = i * BIN), (bottom = Math.min(bottom, i * BIN))));
  const R = (y) => {
    const f = Math.max(0, Math.min(prof.length - 1.001, y / BIN)), i = Math.floor(f);
    return prof[i] + (prof[i + 1] - prof[i]) * (f - i);
  };
  // how high the hull's top is at a distance from its axis (for what sits on the head)
  const headY = (r) => {
    for (let i = Math.floor(top / BIN); i > 0; i--) if (prof[i] >= r) return i * BIN;
    return top;
  };
  // what of the Sendling's own stands out of the hull: its fin, its nozzle, the blush on its cheeks (points on their
  // surfaces, about a centimetre apart)
  const stands = [];
  for (const o of others) {
    eachTri(o, toBody, (a, b, c) => {
      const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.01));
      for (let i = 0; i <= n; i++) {
        for (let j = 0; i + j <= n; j++) {
          const p = a.clone().multiplyScalar(1 - (i + j) / n).addScaledVector(b, i / n).addScaledVector(c, j / n);
          const r = Math.hypot(p.x, p.z);
          if (r > R(p.y) - 0.006) stands.push({ y: p.y, t: Math.atan2(p.x, p.z), r });
        }
      }
    });
  }
  // how far out the Sendling's own body reaches at each height and turn (the hull, and its fin, nozzle and blush
  // standing out of it): what flies free round a piece keeps outside it (keepOut)
  const shell = new Float32Array(SHELL.ny * SHELL.nt);
  for (let i = 0; i < SHELL.ny; i++) shell.fill(R(i * SHELL.dy), i * SHELL.nt, (i + 1) * SHELL.nt);
  for (const st of stands) {
    const i0 = Math.round(st.y / SHELL.dy), j0 = Math.round((st.t + Math.PI) / SHELL.dt);
    for (let i = Math.max(0, i0 - 1); i <= Math.min(SHELL.ny - 1, i0 + 1); i++) {
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const k = i * SHELL.nt + (((j % SHELL.nt) + SHELL.nt) % SHELL.nt);
        if (st.r > shell[k]) shell[k] = st.r;
      }
    }
  }
  // whether a point (height y, turn t, out r) is inside one of them (their surfaces crossed an odd number of times
  // on the way out): the nozzle stands out of the hull's underside, so what lies on the hull there would go through it
  const probes = others.map((o) => {
    const p = new THREE.Mesh(o.geometry, SOLID);
    p.matrixAutoUpdate = false;
    p.matrixWorld.copy(toBody).multiply(o.matrixWorld);
    return p;
  });
  const crossings = new Map(), ray = new THREE.Raycaster();
  const inStand = (y, t, r) => {
    const key = `${Math.round(y / 0.002)}:${Math.round(t / 0.01)}`;
    let hits = crossings.get(key);
    if (!hits) {
      const ty = Math.round(y / 0.002) * 0.002, tt = Math.round(t / 0.01) * 0.01;
      ray.set(new THREE.Vector3(0, ty, 0), new THREE.Vector3(Math.sin(tt), 0, Math.cos(tt)));
      ray.far = 3;
      hits = probes.map((p) => ray.intersectObject(p, false).map((h) => Math.hypot(h.point.x, h.point.z)));
      crossings.set(key, hits);
    }
    return hits.some((list) => list.filter((h) => h > r).length % 2 === 1);
  };
  // the grin's bottom, at the front
  let mouthLo = Infinity; // (the lowest of all of it: the grin's lining and the tongue in it)
  body.traverse((o) => {
    if (!o.isMesh || !MOUTH.test(o.material?.name ?? "")) return;
    eachVert(o, toBody, (q) => Math.abs(Math.atan2(q.x, q.z)) < 0.9 && (mouthLo = Math.min(mouthLo, q.y)));
  });
  if (!Number.isFinite(mouthLo)) mouthLo = 0.5;
  // the legs: the axis of each (in the leg's own space) and its radius just above the foot
  const legs = {};
  for (const s of ["L", "R"]) {
    const node = named(root, `Leg_${s}`);
    if (!node) continue;
    const toLeg = node.matrixWorld.clone().invert();
    const leg = [], foot = [];
    node.traverse((o) => {
      if (!o.isMesh) return;
      const list = /_2$/.test(o.name) ? foot : leg;
      eachVert(o, toLeg, (q) => list.push(q.clone()));
    });
    if (!leg.length) continue;
    leg.sort((u, w) => u.y - w.y);
    const lo = centroid(leg.slice(0, leg.length >> 2)), hi = centroid(leg.slice(-(leg.length >> 2)));
    const dir = hi.clone().sub(lo).normalize(); // up the leg
    const footTop = foot.length ? Math.max(...foot.map((q) => q.y)) : lo.y;
    const c = lo.clone().add(dir.clone().multiplyScalar((footTop + 0.05 - lo.y) / Math.max(0.2, dir.y))); // (low: a leg lifted in a stride goes up into the belly)
    // (a leg is a low cylinder: its vertices are at its two ends, so its radius is the farthest any is from the axis)
    let r = 0;
    for (const q of leg) {
      const d = q.clone().sub(c);
      r = Math.max(r, d.sub(dir.clone().multiplyScalar(d.dot(dir))).length());
    }
    legs[s] = { node, c, dir, r: Math.max(r, 0.05) };
  }
  // the arms, in each hand's own space: the way up the arm from the mitten, its radius there, the mitten's radius, and
  // the way toward the body (across the arm: what grows on a cuff grows the other way)
  const arms = {};
  for (const [at, s] of [["hand", "R"], ["handL", "L"]]) {
    const node = avatar.attach[at], arm = named(root, `Arm_${s}`), hand = named(root, `Hand_${s}`);
    if (!node || !arm?.isMesh) continue;
    const toHand = node.matrixWorld.clone().invert();
    const pts = [];
    eachVert(arm, toHand, (q) => pts.push(q.clone()));
    let mitt = 0.13;
    if (hand?.isMesh) {
      mitt = 0;
      eachVert(hand, toHand, (q) => (mitt = Math.max(mitt, q.length())));
    }
    const dir = centroid(pts).normalize();
    const at0 = mitt + 0.03;
    // (an arm is a low cylinder too: its radius is the farthest any vertex is from its axis, its rounded end aside)
    let r = 0;
    for (const q of pts) {
      const along = q.dot(dir);
      if (along > mitt * 0.6) r = Math.max(r, q.clone().sub(dir.clone().multiplyScalar(along)).length());
    }
    const axis = new THREE.Vector3(0, node.getWorldPosition(new THREE.Vector3()).applyMatrix4(toBody).y, 0).applyMatrix4(body.matrixWorld).applyMatrix4(toHand);
    const inward = axis.sub(dir.clone().multiplyScalar(axis.dot(dir))).normalize();
    arms[at] = { dir, r: Math.max(r, 0.05), mitt, at: at0, side: s === "L" ? -1 : 1, inward };
  }
  // from the hull's space to an attachment's, the attachment at home (a back pushed out over a body piece, avatar.js
  // setBackPush, moves the piece with it rather than into it)
  const bodyToAttach = (slot) => {
    const a = avatar.attach[slot];
    a.parent.updateWorldMatrix(true, false);
    const local = new THREE.Matrix4().compose(a.userData.home ?? a.position, a.quaternion, a.scale);
    return a.parent.matrixWorld.clone().multiply(local).invert().multiply(body.matrixWorld);
  };
  return { body, R, top, bottom, headY, stands, inStand, shell, mouthLo, legs, arms, bodyToAttach };
}
const centroid = (list) => list.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, list.length));

/**
 * The face as it is now: each eye (its centre, half sizes, facing, how far its front stands), the points eyewear has
 * to go round and over (`cover`: the eyes, pupils and shines, the eye shape's lids and lashes, the brows), and how far
 * out the face reaches at each turn and height round them (`at(t, y)`: the hull, or what stands on it there: an eye, a
 * lid, a lash, a brow, the blush), measured a few centimetres round every point so nothing between two is missed.
 */
function measureFace(avatar, rig) {
  const root = avatar.root, body = rig.body;
  root.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const cover = [], all = [];
  const eyes = ["L", "R"].map((s) => {
    const eye = named(root, `Eye_${s}`);
    if (!eye?.isMesh) return null;
    const box = new THREE.Box3(), pts = [];
    eachVert(eye, toBody, (q) => (box.expandByPoint(q), pts.push(q.clone())));
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const n = new THREE.Vector3(c.x, 0, c.z).normalize();
    let front = 0;
    // (the eye with all it carries: pupil, shine, an eye shape's lids and lashes)
    eye.traverse((part) => part.isMesh && eachVert(part, toBody, (q) => (cover.push(q.clone()), (front = Math.max(front, q.clone().sub(c).dot(n))))));
    return { c, a: size.x / 2, b: size.y / 2, n, front, pts };
  });
  for (const s of ["L", "R"]) {
    const brow = named(root, `Brow_${s}`);
    if (brow?.isMesh) eachVert(brow, toBody, (q) => cover.push(q.clone()));
  }
  all.push(...cover);
  for (const s of rig.stands) if (s.y > FACE.y0 && Math.abs(s.t) < 1.75) all.push(new THREE.Vector3(Math.sin(s.t) * s.r, s.y, Math.cos(s.t) * s.r));
  const grid = new Float32Array(FACE.nt * FACE.ny);
  for (let j = 0; j < FACE.ny; j++) {
    const r = rig.R(FACE.y0 + j * FACE.dy);
    for (let i = 0; i < FACE.nt; i++) grid[j * FACE.nt + i] = r;
  }
  const RHO = 0.03;
  for (const q of all) {
    const r = Math.hypot(q.x, q.z), t = Math.atan2(q.x, q.z);
    const di = Math.ceil(RHO / Math.max(0.1, r) / FACE.dt), dj = Math.ceil(RHO / FACE.dy);
    const ci = Math.round((t - FACE.t0) / FACE.dt), cj = Math.round((q.y - FACE.y0) / FACE.dy);
    for (let j = Math.max(0, cj - dj); j <= Math.min(FACE.ny - 1, cj + dj); j++) {
      for (let i = Math.max(0, ci - di); i <= Math.min(FACE.nt - 1, ci + di); i++) {
        const k = j * FACE.nt + i;
        if (r > grid[k]) grid[k] = r;
      }
    }
  }
  const at = (t, y) => {
    const fi = (t - FACE.t0) / FACE.dt, fj = (y - FACE.y0) / FACE.dy;
    if (fi < 0 || fj < 0 || fi > FACE.nt - 1 || fj > FACE.ny - 1) return rig.R(y);
    const i0 = Math.floor(fi), j0 = Math.floor(fj), i1 = Math.min(FACE.nt - 1, i0 + 1), j1 = Math.min(FACE.ny - 1, j0 + 1);
    return Math.max(grid[j0 * FACE.nt + i0], grid[j0 * FACE.nt + i1], grid[j1 * FACE.nt + i0], grid[j1 * FACE.nt + i1]);
  };
  return { eyes, cover, at };
}

// --- shapes that hug the hull --------------------------------------------------------------------------------------
/** A point `lift` off the hull at angle `t` (0 the front, +x at π/2) and height `y`, and the hull's outward normal there. */
function onHull(fit, t, y, lift = 0) {
  const r = fit.R(y) + lift, dr = (fit.R(y + 0.01) - fit.R(y - 0.01)) / 0.02;
  const n = new THREE.Vector3(Math.sin(t), -dr, Math.cos(t)).normalize();
  return { p: new THREE.Vector3(Math.sin(t) * r, y, Math.cos(t) * r), n };
}
/** A flat thing laid on the hull there: its +z out of the hull, its +y up the hull. */
function laid(obj, fit, t, y, lift = 0.004, spin = 0) {
  const { p, n } = onHull(fit, t, y, lift);
  obj.position.copy(p);
  const x = new THREE.Vector3().crossVectors(UP, n).normalize(), yv = new THREE.Vector3().crossVectors(n, x);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, yv, n));
  if (spin) obj.rotateZ(spin);
  return obj;
}
/**
 * A band round the hull: from height y0 - w/2 to y0 + w/2 at the front, rising `rise` toward the back (a sash: the
 * front of a Sendling is all face, so a band crosses it below the grin) and leaning `tilt` to one side (up at angle
 * π/2, down at 3π/2; level across the front, under the grin), lying `lift` off the hull with a rim `thick` deep, round all of it or angles `from`..`to`. Where
 * something of the Sendling's own stands out of the hull in its way (its fin, its nozzle, its blush) it leaves a gap
 * (`gaps` false: none), its ends closed, so nothing passes through it. `step` is how tall its rows are at most.
 */
const bandY = (o, t) => o.y0 + ((o.rise ?? 0) + (o.tilt ?? 0) * Math.sin(t)) * (1 - Math.cos(t)) * 0.5; // (level across the face, under the grin)
function hullBand(fit, { y0, w, tilt = 0, rise = 0, lift = 0.004, thick = 0.01, from = 0, to = Math.PI * 2, seg = 120, gaps = true, step = 0.03 }) {
  const o = { y0, rise, tilt };
  const pos = [], uv = [], idx = [];
  const ring = (t, dy, out) => {
    const y = bandY(o, t) + dy, r = fit.R(y) + lift + out;
    return [Math.sin(t) * r, y, Math.cos(t) * r];
  };
  // the rows a step: inner bottom, then the outer face (as many rows as its height needs to follow the hull's curve),
  // then inner top (the inner rows sit on the hull)
  const vseg = Math.max(1, Math.ceil(w / step));
  const rows = [[-w / 2, 0], ...Array.from({ length: vseg + 1 }, (_, j) => [-w / 2 + (w * j) / vseg, thick]), [w / 2, 0]];
  const nr = rows.length;
  const full = to - from >= Math.PI * 2 - 1e-6;
  const spans = gaps ? openSpans(from, to, bandGaps(fit, o, w, lift + thick, from, to)) : [[from, to]];
  for (const [a, b] of spans) {
    const whole = full && spans.length === 1;
    const n = Math.max(2, Math.ceil((seg * (b - a)) / (Math.PI * 2)));
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = a + ((b - a) * i) / n;
      rows.forEach(([dy, out], k) => {
        pos.push(...ring(t, dy, out));
        uv.push((t - from) / (to - from), k / (nr - 1));
      });
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < nr - 1; k++) {
      const p = base + i * nr + k, q = base + (i + 1) * nr + k;
      idx.push(p, q, q + 1, p, q + 1, p + 1);
    }
    if (whole) continue;
    // its two ends closed: the cut across the band, a fan from its inner bottom
    for (const [t, flip] of [[a, true], [b, false]]) {
      const c = pos.length / 3;
      rows.forEach(([dy, out], k) => {
        pos.push(...ring(t, dy, out));
        uv.push(0, k / (nr - 1));
      });
      for (let k = 1; k < nr - 1; k++) idx.push(...(flip ? [c, c + k + 1, c + k] : [c, c + k, c + k + 1]));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
/** The turns (within from..to) where something of the Sendling's own stands out of the hull through a band there. */
function bandGaps(fit, o, w, out, from, to) {
  const gaps = [], far = new Set();
  for (const s of fit.stands) {
    let t = s.t;
    while (t < from) t += Math.PI * 2;
    while (t > to) t -= Math.PI * 2;
    if (t < from) continue;
    if (Math.abs(s.y - bandY(o, t)) > w / 2 + 0.006) continue;
    const R = fit.R(s.y);
    if (s.r > R + out + 0.02) {
      far.add(Math.round(t / 0.01)); // (far out over the band: the fin's tip hanging over it, or the nozzle through it)
      continue;
    }
    const pad = 0.014 / Math.max(0.05, R);
    gaps.push([t - pad, t + pad]);
  }
  // what stands far out over the band is either hanging over it (the fin's tip) or going through it (the nozzle, out of
  // the hull's underside): through it, where the band would be inside it, it leaves a gap there too
  for (const k of far) {
    const t = k * 0.01;
    for (const dy of [-w / 2, 0, w / 2]) {
      const y = bandY(o, t) + dy;
      if (!fit.inStand?.(y, t, fit.R(y) + out * 0.5)) continue;
      const pad = 0.014 / Math.max(0.05, fit.R(y)) + 0.01;
      gaps.push([t - pad, t + pad]);
      break;
    }
  }
  gaps.sort((p, q) => p[0] - q[0]);
  const merged = [];
  for (const g of gaps) {
    const last = merged[merged.length - 1];
    if (last && g[0] <= last[1] + 0.01) last[1] = Math.max(last[1], g[1]);
    else merged.push([...g]);
  }
  return merged;
}
/** from..to less the gaps: the spans a band is drawn over (a span narrower than a few centimetres is left out). */
function openSpans(from, to, gaps) {
  const spans = [];
  let at = from;
  for (const [a, b] of gaps) {
    if (a > at) spans.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
  }
  if (at < to) spans.push([at, to]);
  // (a full ring cut once: its two ends join across the start)
  if (gaps.length && to - from >= Math.PI * 2 - 1e-6 && spans.length > 1 && spans[0][0] === from && spans[spans.length - 1][1] === to) {
    const last = spans.pop();
    spans[0] = [last[0] - Math.PI * 2, spans[0][1]];
  }
  return spans.filter(([a, b]) => b - a > 0.06);
}
/** Whether turn t is in one of the gaps (or within `pad` of one). */
const inGap = (gaps, t, pad = 0) => gaps.some(([a, b]) => [t, t + Math.PI * 2, t - Math.PI * 2].some((u) => u > a - pad && u < b + pad));
const two = (m) => ((m.side = THREE.DoubleSide), m);
/** Marks a part that lies on the body (flush: the fit audit holds it to t_body.py's FLUSH off it). */
const flushed = (o) => ((o.userData.flush = true), o);

/** A material that wakes with the tier: the base set's own at tier 0, then glowing in the element's colour. */
function wakeMat(E, tier, style) {
  const m = baseMat(E);
  if (tier && m.emissive) {
    m.emissive.set(style ? E.palette.hot : E.palette.body);
    m.emissiveIntensity = 0.04 + 0.05 * tier;
  }
  return m;
}

// --- materials ---------------------------------------------------------------------------------------------------
/** The plain base set's material, by element: dark iron, shell, stone, cloth, copper, glass. */
function baseMat(E) {
  const c = new THREE.Color(E.palette.metal);
  switch (E.id) {
    case "water":
      return new THREE.MeshStandardMaterial({ color: "#c9b79a", roughness: 0.55, metalness: 0 }); // a shell band
    case "earth":
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0, flatShading: true });
    case "air":
      return new THREE.MeshStandardMaterial({ color: "#e9edf0", roughness: 0.9, metalness: 0 }); // cloth
    case "lightning":
      return new THREE.MeshStandardMaterial({ color: "#b8733d", roughness: 0.35, metalness: 0.9 }); // copper
    case "ice":
      return new THREE.MeshStandardMaterial({ color: "#e4f3fb", roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.7, flatShading: true }); // glass
    default:
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.8 }); // iron
  }
}

/**
 * Flame: a cone whose colour runs from the element's base at the root through its body to its tip, flickering with
 * noise and fading to nothing at the top (added light, so it glows like real fire against the dark). `heat` 0..1 moves
 * the colours toward the white-hot core.
 */
function flameMat(E, heat = 0) {
  const p = E.palette;
  const uniforms = {
    uTime: { value: 0 },
    uBase: { value: new THREE.Color(p.base) },
    uBody: { value: new THREE.Color(p.body).lerp(new THREE.Color(p.tip), heat * 0.35) },
    uTip: { value: new THREE.Color(p.tip).lerp(new THREE.Color(p.core), heat * 0.6) },
    uAlpha: { value: 0.95 },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; varying float vSeed; uniform float uTime;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vSeed = instanceMatrix[3].x * 37.0 + instanceMatrix[3].z * 91.0;
          vec4 p = instanceMatrix * vec4(position, 1.0);
        #else
          vSeed = 0.0;
          vec4 p = vec4(position, 1.0);
        #endif
        float sway = sin(uTime * 7.0 + vSeed + position.y * 9.0) * 0.012 * uv.y;
        p.x += sway; p.z += sway * 0.6;
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vSeed; uniform float uTime; uniform vec3 uBase; uniform vec3 uBody; uniform vec3 uTip; uniform float uAlpha;
      float n(float x) { return fract(sin(x) * 43758.5453); }
      void main() {
        float y = vUv.y;
        float flick = 0.75 + 0.25 * sin(uTime * 13.0 + vSeed + y * 6.0) + 0.15 * (n(floor(uTime * 24.0) + vSeed) - 0.5);
        vec3 c = mix(uBase, uBody, smoothstep(0.0, 0.45, y));
        c = mix(c, uTip, smoothstep(0.45, 0.95, y));
        float a = (1.0 - smoothstep(0.55, 1.0, y)) * flick * uAlpha;
        gl_FragColor = vec4(c * (1.5 + 0.8 * (1.0 - y)), a);
      }`,
  });
}

/** Glowing stuff that isn't flame: embers, arcs, crystal veins, motes (added light). */
const glowMat = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });

// (water and ice are lit see-through surfaces with a little glow of their own, not refraction: a refracting material
// needs an environment to bend, and most worlds draw none, so it came out dark)
/** Clear water: see-through blue with a bright wet highlight, glowing faintly from within. */
const waterMat = (E, style) => new THREE.MeshStandardMaterial({ color: style ? "#bff2e9" : E.palette.tip, emissive: style ? "#2a9d8f" : E.palette.body, emissiveIntensity: 0.35, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.62, depthWrite: false });

/**
 * Running water on a tube: see-through blue, brighter at its edges (where you look through more of it), with pale
 * streaks of foam flowing along it (`dir` 1 or -1).
 */
function flowMat(E, style, dir = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDeep: { value: new THREE.Color(style ? "#1d7f74" : E.palette.base) }, uBody: { value: new THREE.Color(style ? "#7fe0cf" : E.palette.body) }, uFoam: { value: new THREE.Color(E.palette.core) }, uDir: { value: dir } },
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; uniform float uDir; uniform vec3 uDeep; uniform vec3 uBody; uniform vec3 uFoam;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);
        float flow = vUv.x * 26.0 - uTime * 3.0 * uDir + sin(vUv.y * 12.566 + uTime * 1.7) * 0.9;
        float foam = smoothstep(0.82, 1.0, 0.5 + 0.5 * sin(flow)) * (0.6 + 0.4 * sin(vUv.y * 25.13 + flow * 0.3));
        vec3 c = mix(uBody, uDeep, 0.35 - 0.35 * fres) + uFoam * (foam * 0.7 + fres * 0.35);
        gl_FragColor = vec4(c, 0.5 + 0.35 * fres + 0.3 * foam);
      }`,
  });
}

/** Clear ice: faceted, paler and more solid than water, with a cold glow in its cracks. */
const iceMat = (E, style) => new THREE.MeshStandardMaterial({ color: style ? "#e6dcff" : E.palette.tip, emissive: style ? E.palette.hot : E.palette.body, emissiveIntensity: 0.3, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.82, flatShading: true });

/** Rock: faceted, dark to sandy, rough. */
const rockMat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, flatShading: true });

// --- pieces ------------------------------------------------------------------------------------------------------
/** An instanced set of `n` copies of `geo` placed by `place(i, m)` (a Matrix4 to set), animated by `tick(i, t, m)`. */
function swarm(geo, mat, n, place, tick = null) {
  const im = new THREE.InstancedMesh(geo, mat, n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) place(i, m), im.setMatrixAt(i, m);
  im.instanceMatrix.needsUpdate = true;
  im.frustumCulled = false;
  if (tick || mat.uniforms?.uTime) {
    let last = -1;
    im.onBeforeRender = () => {
      const t = clock();
      if (mat.uniforms?.uTime) mat.uniforms.uTime.value = t;
      if (!tick || t - last < 1 / 40) return;
      last = t;
      for (let i = 0; i < n; i++) tick(i, t, m), im.setMatrixAt(i, m);
      im.instanceMatrix.needsUpdate = true;
    };
  }
  return im;
}
const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
const compose = (m, x, y, z, rx, ry, rz, sx, sy = sx, sz = sx) => m.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz));
/** Adds child to parent and gives back the child (Object3D.add gives back the parent). */
const put = (parent, child) => (parent.add(child), child);
/** Marks loose effects (embers, motes, sparks, drops): they fly free, so the fit audit measures only the solid parts. */
const fx = (o) => ((o.userData.fx = true), o);
const rnd = (i, k = 1) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// --- body: a sash, belt or harness hugging the hull, and its seat -------------------------------------------------
/**
 * Every body piece lies flush on the hull (t_body.py FLUSH: its inside 4 mm off it) and has a seat: the hull's
 * underside covered from the bottom up under its front edge, the legs and the nozzle coming out through it (t_body.py
 * seat(); the owner, 2026-12-04: a body piece covers the area between the legs). Its band runs under the grin at the
 * front and rises up the back, clear of the legs and under the arms; it leaves a gap round the fin.
 */
function sash(E, tier, style, fit) {
  const g = new THREE.Group();
  const add = (geo, mat, flush = true) => {
    const m = new THREE.Mesh(geo, two(mat));
    if (flush) m.userData.flush = true;
    g.add(m);
    return mat;
  };
  const W = 0.05, Y0 = fit.mouthLo - 0.006 - W / 2; // (its top edge just under the grin)
  const glowEdge = (o, color, alpha) => {
    // a glowing seam along both edges of a band (the ember seams, the charged edges)
    for (const dy of [-1, 1]) add(hullBand(fit, { ...o, y0: o.y0 + (dy * o.w) / 2, w: 0.008, lift: (o.lift ?? 0.004) + 0.006, thick: 0.002 }), glowMat(color, alpha), false);
  };
  g.add(seat(E, fit, Y0));
  // what stands well off the back (flames, ribbons): it steps aside under a back piece, which sits on the band itself
  // (buildElementPiece; clip.py's push is the band's: element-meshes.mjs leaves this out)
  const give = put(g, new THREE.Group());
  give.name = "elementBody_give";
  give.userData.give = true;
  /** Copies placed round the back half of a band, none in its gaps (the fin): t from π - spread to π + spread. */
  const alongBack = (o, n, spread, fn) => {
    const gaps = bandGaps(fit, o, o.w, 0.06, 0, Math.PI * 2);
    const at = [];
    for (let i = 0; i < n; i++) {
      const t = Math.PI - spread + (i / Math.max(1, n - 1)) * spread * 2;
      if (!inGap(gaps, t, 0.05)) at.push(t);
    }
    return at.map(fn);
  };
  switch (E.id) {
    case "fire": {
      // Ember Sash: forged iron round the waist below the grin, rising up the back; its seams glow ember-red as the
      // tier rises, and flames lick along its top across the back
      const o = { y0: Y0, w: W, rise: 0.36, tilt: 0.08, thick: 0.012 };
      add(hullBand(fit, o), wakeMat(E, tier, style));
      if (tier) glowEdge(o, style ? E.palette.tip : E.palette.body, 0.25 + tier * 0.07);
      if (tier >= 3) {
        const at = alongBack(o, Math.min(14, tier + 2), 1.1, (t) => t);
        give.add(swarm(new THREE.ConeGeometry(0.022, 1, 7, 4, true).translate(0, 0.5, 0), flameMat(E, tier / 9), at.length, (i, m) => {
          // (each leans out with the hull, which widens above the band: a flame stood straight up would go into it)
          const t = at[i], { p, n: nn } = onHull(fit, t, bandY(o, t) + o.w / 2, 0.026);
          m.compose(p, q.setFromUnitVectors(UP, nn.clone().multiplyScalar(0.8).add(UP).normalize()), s.set(1, (style ? 0.06 : 0.09) + tier * 0.008, 1));
        }));
      }
      if (tier >= 6) put(g, embers(E, 8 + tier, 0.55, 0.9)).position.y = 0.5;
      break;
    }
    case "water": {
      // Tide Sash: a shell cord at first, then a band of running water rising up the back; a second current crosses it
      // from tier 4
      const o = { y0: Y0, w: 0.045, rise: 0.34, tilt: -0.08, thick: 0.014 };
      add(hullBand(fit, o), tier ? flowMat(E, style, 1) : baseMat(E));
      if (tier >= 4) add(hullBand(fit, { ...o, tilt: 0.08, w: 0.04, lift: 0.006 }), flowMat(E, style, -1));
      if (tier >= 2) g.add(droplets(E, style, fit, o, 3 + tier));
      break;
    }
    case "earth": {
      // Stoneplate Belt: stone plates round the waist with gaps between, rising up the back; amber seams glow under
      // them, quartz grows from it at the sides and back from tier 5
      const o = { y0: Y0, w: W, rise: 0.3 };
      const n = 14, gap = 0.035;
      for (let i = 0; i < n; i++) {
        const from = (i / n) * Math.PI * 2 + gap / 2, to = ((i + 1) / n) * Math.PI * 2 - gap / 2;
        add(hullBand(fit, { ...o, lift: 0.004, thick: 0.02, from, to, seg: 10 }), rockMat(style ? "#5d6b3e" : i % 2 ? E.palette.body : E.palette.tip));
      }
      if (tier >= 2) add(hullBand(fit, { ...o, w: 0.026, lift: 0.004, thick: 0.012 }), glowMat(style ? E.palette.hot : E.palette.core, 0.2 + tier * 0.06));
      if (tier >= 5) {
        const at = alongBack(o, 2 + tier, 2.1, (t) => t);
        g.add(swarm(new THREE.OctahedronGeometry(0.018, 0).scale(0.6, 1.7, 0.6), glowMat(style ? E.palette.hot : "#f6efe2", 0.9), at.length, (i, m) => {
          const t = at[i], { p, n: nn } = onHull(fit, t, bandY(o, t) + o.w / 2, 0.03);
          m.compose(p, q.setFromUnitVectors(UP, nn.clone().add(UP).normalize()), s.set(1, 1, 1));
        }));
      }
      break;
    }
    case "air": {
      // Gale Sash: still cloth round the waist, rising up the back; wind ribbons stream back from it as the tier rises
      const o = { y0: Y0, w: W, rise: 0.34, tilt: 0.1, thick: 0.006 };
      add(hullBand(fit, o), wakeMat(E, tier, style));
      if (tier >= 2) {
        const k = Math.min(3, 1 + Math.floor(tier / 3));
        alongBack(o, k * 2, 0.55, (t, j) => give.add(streamer(fit, o, t, 0.22 + tier * 0.025, glowMat(style ? E.palette.hot : E.palette.tip, 0.35 + tier * 0.04), style ? 0.9 : 2, j)));
      }
      if (tier >= 5) put(g, motes(E.palette[style ? "hot" : "tip"], 6 + tier, 0.68, 1.2)).position.y = 0.8;
      break;
    }
    case "lightning": {
      // Coil Harness: a copper belt below the grin rising up the back, two straps up the back to the shoulders and a
      // capacitor badge between them over the fin; arcs leap from strap to strap from tier 2
      const o = { y0: Y0, w: 0.04, rise: 0.3, thick: 0.01 };
      add(hullBand(fit, o), wakeMat(E, tier, style));
      for (const t0 of [Math.PI - 0.5, Math.PI + 0.38]) {
        const y = bandY(o, t0 + 0.06), top = 1.2;
        add(hullBand(fit, { y0: (y + top) / 2, w: top - y, thick: 0.01, from: t0, to: t0 + 0.12, seg: 6 }), wakeMat(E, tier, style));
      }
      const badge = laid(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20).rotateX(Math.PI / 2), wakeMat(E, tier, style)), fit, Math.PI, 1.0, 0.012);
      badge.userData.flush = true;
      g.add(badge);
      const core = laid(new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), tier ? glowMat(E.palette[style ? "core" : "tip"], 0.4 + tier * 0.06) : baseMat(E)), fit, Math.PI, 1.0, 0.024);
      g.add(core);
      if (tier >= 2) {
        const ends = [onHull(fit, Math.PI - 0.44, 1.15, 0.03).p, onHull(fit, Math.PI + 0.44, 1.15, 0.03).p];
        g.add(arcs(E.palette[style ? "core" : "tip"], 1 + Math.floor(tier / 3), 0, style ? 0.3 : 1, { ends, w: 0.006 }));
      }
      break;
    }
    case "ice": {
      // Frost Sash: plain glass, then clear ice round the waist, rising up the back; icicles hang from its lower edge
      // across the back, more each tier
      const o = { y0: Y0, w: W, rise: 0.36, tilt: -0.08, thick: 0.014 };
      add(hullBand(fit, o), tier ? iceMat(E, style) : baseMat(E));
      if (tier) {
        const at = alongBack(o, Math.min(18, 2 + tier * 2), 1.1, (t) => t);
        g.add(swarm(new THREE.ConeGeometry(0.012, 1, 6, 1).rotateX(Math.PI).translate(0, -0.5, 0), iceMat(E, style), at.length, (i, m) => {
          const t = at[i], y = bandY(o, t) - o.w / 2 + 0.004;
          const { p } = onHull(fit, t, y, 0.03);
          compose(m, p.x, p.y, p.z, 0, 0, 0, 1, 0.03 + rnd(i) * 0.02 + tier * 0.004, 1);
        }));
      }
      if (tier >= 5) put(g, motes("#ffffff", 6 + tier, 0.66, 0.5)).position.y = 0.8;
      break;
    }
  }
  return g;
}

/** The hull's underside from its bottom up to `top`, flush (rows, each leaving gaps round the nozzle and fin). */
function seat(E, fit, top) {
  const mat = two(new THREE.MeshStandardMaterial({ color: SEAT[E.id] ?? "#3a3330", roughness: 0.85, metalness: E.id === "lightning" ? 0.5 : 0 }));
  const geos = [];
  const lo = fit.bottom + 0.004, n = Math.max(2, Math.ceil((top - lo) / 0.012));
  for (let i = 0; i < n; i++) {
    const a = lo + ((top - lo) * i) / n, b = lo + ((top - lo) * (i + 1)) / n;
    geos.push(hullBand(fit, { y0: (a + b) / 2, w: b - a, lift: 0.006, thick: 0.004, step: 0.012, seg: 72 }));
  }
  const m = new THREE.Mesh(mergeGeos(geos), mat);
  m.name = "elementBody_Seat"; // (the legs come out through it, as out of a sleeve: t_body.py seat, clip.py)
  m.userData.flush = m.userData.seat = true;
  return m;
}
const SEAT = { fire: "#3b2a22", water: "#24414d", earth: "#5a4a3a", air: "#d9dfe4", lightning: "#4a3322", ice: "#cfe0ea" };
/** One geometry of several (positions, uvs, indices). */
function mergeGeos(list) {
  const pos = [], uv = [], idx = [];
  for (const g of list) {
    const base = pos.length / 3;
    pos.push(...g.attributes.position.array);
    uv.push(...g.attributes.uv.array);
    for (const i of g.index.array) idx.push(base + i);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A wind ribbon streaming back from a band at turn t, `len` long, swaying (behind the body: never by the arms). */
function streamer(fit, o, t, len, mat, speed, j) {
  const from = onHull(fit, t, bandY(o, t), 0.012).p;
  const out = new THREE.Vector3(Math.sin(t), 0, Math.cos(t));
  const pts = [];
  for (let k = 0; k <= 8; k++) {
    const u = k / 8;
    pts.push(from.clone().addScaledVector(out, len * u * 0.35).add(new THREE.Vector3(0, -0.05 * u * u, -len * u)).add(new THREE.Vector3(Math.sin(u * 5 + j) * 0.02 * u, 0, 0)));
  }
  const pivot = new THREE.Group();
  pivot.position.copy(from);
  const rib = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.sub(from))), 40, 0.006, 6, false), mat);
  rib.onBeforeRender = () => (pivot.rotation.y = Math.sin(clock() * speed + j) * 0.12);
  pivot.add(rib);
  return pivot;
}

/** Droplets running round a band, beading and dripping. */
function droplets(E, style, fit, o, n) {
  return fx(swarm(new THREE.SphereGeometry(0.012, 10, 8), waterMat(E, style), n, () => {}, (i, t, m) => {
    const a = (t * 0.6 + i / n) * Math.PI * 2;
    const { p } = onHull(fit, a, bandY(o, a) + o.w / 2 + 0.01, 0.02);
    compose(m, p.x, p.y, p.z, 0, 0, 0, 1, 1, 1.25);
  }));
}

// --- face: marks painted on the cheeks -----------------------------------------------------------------------------
function marks(E, tier, style, fit) {
  const g = new THREE.Group();
  const ink = (color, glowColor) => {
    // (both sides: a shape's winding decides which way it faces, and a mark lies flat on the hull either way)
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    if (tier && glowColor) (m.emissive = new THREE.Color(glowColor)), (m.emissiveIntensity = 0.08 + tier * 0.09);
    return m;
  };
  const shapeGeo = (draw) => {
    const sh = new THREE.Shape();
    draw(sh);
    return new THREE.ShapeGeometry(sh, 8);
  };
  // the marks of one cheek, mirrored on the other: [geometry, angle off the front, height, spin] (on the side of the
  // cheek, above the band round the waist, 0.62–0.68, and beside the blush)
  let parts = [], mat;
  switch (E.id) {
    case "fire": {
      // Soot Warpaint: three soot flames up each cheek, their tips glowing as the tier rises
      mat = ink("#2a1a14", style ? E.palette.tip : E.palette.body);
      const flame = (h) => shapeGeo((sh) => {
        sh.moveTo(0, 0);
        sh.bezierCurveTo(0.03, 0.01, 0.018, h * 0.5, 0.004, h);
        sh.bezierCurveTo(-0.006, h * 0.6, -0.03, h * 0.3, 0, 0);
      });
      parts = [[flame(0.11), 1.12, 0.71, -0.15], [flame(0.14), 1.22, 0.7, -0.05], [flame(0.1), 1.32, 0.72, 0.1]];
      break;
    }
    case "water": {
      // Tidemark Paint: two wave lines across each cheek
      mat = ink(style ? "#2a9d8f" : E.palette.body, E.palette.tip);
      const wave = () => shapeGeo((sh) => {
        const pts = [];
        for (let i = 0; i <= 16; i++) pts.push(new THREE.Vector2(-0.07 + i * 0.00875, Math.sin(i * 0.8) * 0.012));
        sh.moveTo(pts[0].x, pts[0].y - 0.006);
        for (const q2 of pts) sh.lineTo(q2.x, q2.y - 0.006);
        for (const q2 of [...pts].reverse()) sh.lineTo(q2.x, q2.y + 0.006);
      });
      parts = [[wave(), 1.2, 0.74, 0], [wave(), 1.22, 0.8, 0]];
      break;
    }
    case "earth": {
      // Clay Markings: three ochre dots and a chevron below them
      mat = ink(style ? "#6f7d3c" : "#a4552d", style ? E.palette.hot : E.palette.core);
      const dot = new THREE.CircleGeometry(0.016, 14);
      const chevron = shapeGeo((sh) => {
        sh.moveTo(-0.05, 0.02);
        sh.lineTo(0, -0.02);
        sh.lineTo(0.05, 0.02);
        sh.lineTo(0.05, 0.004);
        sh.lineTo(0, -0.036);
        sh.lineTo(-0.05, 0.004);
      });
      parts = [[dot, 1.12, 0.83, 0], [dot, 1.22, 0.84, 0], [dot, 1.32, 0.83, 0], [chevron, 1.22, 0.75, 0]];
      break;
    }
    case "air": {
      // Breeze Marks: a swirl of wind on each cheek
      mat = ink("#f4f8fb", style ? E.palette.hot : E.palette.base);
      const swirl = shapeGeo((sh) => {
        const out = [], inn = [];
        for (let i = 0; i <= 40; i++) {
          const a = i * 0.19, r = 0.006 + i * 0.0013;
          out.push(new THREE.Vector2(Math.cos(a) * (r + 0.004), Math.sin(a) * (r + 0.004)));
          inn.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
        }
        sh.moveTo(out[0].x, out[0].y);
        for (const q2 of out) sh.lineTo(q2.x, q2.y);
        for (const q2 of inn.reverse()) sh.lineTo(q2.x, q2.y);
      });
      parts = [[swirl, 1.2, 0.77, 0]];
      break;
    }
    case "lightning": {
      // Static Marks: a zigzag bolt down each cheek, crackling brighter with the tier
      mat = ink(style ? "#e8f4ff" : "#6f8bff", E.palette.tip);
      const bolt = shapeGeo((sh) => {
        sh.moveTo(0.01, 0.07);
        sh.lineTo(-0.02, 0.005);
        sh.lineTo(0.004, 0.005);
        sh.lineTo(-0.012, -0.07);
        sh.lineTo(0.024, 0.012);
        sh.lineTo(0, 0.012);
        sh.lineTo(0.026, 0.07);
      });
      parts = [[bolt, 1.2, 0.77, 0.15]];
      break;
    }
    case "ice": {
      // Rime Marks: a six-armed rime crystal on each cheek
      mat = ink("#eef9ff", style ? E.palette.hot : E.palette.body);
      const arm = shapeGeo((sh) => {
        sh.moveTo(-0.004, 0);
        sh.lineTo(-0.004, 0.04);
        sh.lineTo(-0.014, 0.05);
        sh.lineTo(-0.004, 0.047);
        sh.lineTo(0, 0.058);
        sh.lineTo(0.004, 0.047);
        sh.lineTo(0.014, 0.05);
        sh.lineTo(0.004, 0.04);
        sh.lineTo(0.004, 0);
      });
      parts = [0, 1, 2, 3, 4, 5].map((k) => [arm, 1.2, 0.77, (k * Math.PI) / 3]);
      break;
    }
  }
  for (const sideK of [-1, 1]) for (const [geo, t, y, spin] of parts) g.add(flushed(laid(new THREE.Mesh(geo, mat), fit, sideK * t, y, 0.004, sideK * spin)));
  if (tier >= 6 && E.id === "fire") put(g, embers(E, 4 + tier, 0.5, 0.4)).position.y = 0.65;
  return g;
}

// --- eyes: one frame round both eyes on the face, a lens over them, a strap round the back ---------------------------
/**
 * Eyewear fitted to the face it goes on (fit.face: this eye shape's lids and lashes, the brows): the frame runs round
 * everything on the eyes, resting on whatever is under it (the hull, the blush), and the lens bows out over it all,
 * clear of the pupils' fronts and the lashes' tips. A Sendling's eyes all but touch in the middle, so one frame goes
 * round both (ski goggles, a diver's mask, a visor); the two-lens pairs have a bar down the middle over the lens.
 */
/** n points evenly spaced round a closed outline ([u, v] pairs), starting at its first. */
function evenly(pts, n) {
  const len = [0];
  for (let i = 1; i <= pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i % pts.length]];
    len.push(len[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = len[pts.length], out = [];
  for (let k = 0, j = 0; k < n; k++) {
    const want = (total * k) / n;
    while (len[j + 1] < want) j++;
    const [a, b] = [pts[j], pts[(j + 1) % pts.length]], f = (want - len[j]) / Math.max(1e-9, len[j + 1] - len[j]);
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}
function goggles(E, tier, style, fit) {
  const g = new THREE.Group();
  const FRAME = { fire: "#b08a4a", water: "#2d4a55", earth: E.palette.body, air: "#dfe6ec", lightning: "#b8733d", ice: "#f1ede4" }[E.id];
  const LENS = { fire: "#8a5a2e", water: style ? "#3cc7b0" : "#3aa6c9", earth: "#e8e0d2", air: "#bfe4ff", lightning: style ? "#e8fbff" : "#7fe9ff", ice: "#cfe9ff" }[E.id];
  const frameMat = E.id === "earth" ? rockMat(FRAME) : new THREE.MeshStandardMaterial({ color: FRAME, roughness: E.id === "water" ? 0.7 : 0.35, metalness: E.id === "water" || E.id === "ice" ? 0 : 0.85 });
  if (tier && frameMat.emissive) (frameMat.emissive = new THREE.Color(style ? E.palette.hot : E.palette.body)), (frameMat.emissiveIntensity = 0.03 + tier * 0.045);
  const lensMat = new THREE.MeshStandardMaterial({ color: LENS, roughness: 0.05, metalness: 0.2, transparent: true, opacity: E.id === "fire" ? 0.38 : 0.28, depthWrite: false, side: THREE.DoubleSide });
  if (tier) (lensMat.emissive = new THREE.Color(LENS)), (lensMat.emissiveIntensity = 0.02 + tier * 0.02);
  const face = fit.face;
  if (!face.cover.length) return g;
  const tube = 0.015, RREF = 0.52, N = 96; // (a slim frame: a rider's mittens on the bars come up beside the cheeks)
  // the outline round everything the lens covers, on the face (turn × height, the turn in metres round the hull):
  // the convex outline of it all pushed out by the frame's clearance (each of N support lines, met by the next)
  const flat = face.cover.map((q) => [Math.atan2(q.x, q.z) * RREF, q.y]);
  const clear = tube * 1.1 + 0.006;
  const sup = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, d = [Math.cos(a), Math.sin(a)];
    let h = -Infinity;
    for (const [u, v] of flat) h = Math.max(h, u * d[0] + v * d[1]);
    sup.push({ d, h: h + clear });
  }
  const corners = sup.map((p, i) => {
    const r = sup[(i + 1) % N], det = p.d[0] * r.d[1] - p.d[1] * r.d[0];
    return [(p.h * r.d[1] - r.h * p.d[1]) / det, (p.d[0] * r.h - r.d[0] * p.h) / det];
  });
  // N points evenly round it (support lines meeting at one corner give the same point again and again, and a spline
  // through repeated points overshoots: the frame would dip into the face)
  const outline = evenly(corners, N);
  const mid = outline.reduce((a, [u, v]) => [a[0] + u / N, a[1] + v / N], [0, 0]);
  // what is under a point of the face, and the frame's centre over it (resting on it)
  const under = (u, y) => Math.max(face.at(u / RREF, y), fit.R(y - tube), fit.R(y + tube));
  const onFace = (u, y, out) => {
    const t = u / RREF, r = under(u, y) + out;
    return new THREE.Vector3(Math.sin(t) * r, y, Math.cos(t) * r);
  };
  const ring = outline.map(([u, v]) => onFace(u, v, tube + 0.003));
  const frame = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring, true), 160, tube, 8, true), frameMat);
  frame.name = "gogglesFrame";
  g.add(frame);
  // the lens: from the frame's middle line, bowing out to clear the farthest thing under it by 12 mm, and everything
  // under each point of it by 8 mm
  let apex = 0;
  for (const q of face.cover) apex = Math.max(apex, Math.hypot(q.x, q.z));
  apex += 0.012;
  const S = 12, pos = [], idx = [];
  const lensR = (i, k) => {
    const sk = k / S, [u0, v0] = outline[i % N];
    const u = mid[0] + (u0 - mid[0]) * sk, v = mid[1] + (v0 - mid[1]) * sk;
    const rim = ring[i % N].clone().setY(0).length();
    return { u, v, r: Math.max(under(u, v) + 0.008, rim + (apex - rim) * (1 - sk * sk)) };
  };
  for (let i = 0; i < N; i++) {
    for (let k = 0; k <= S; k++) {
      const { u, v, r } = lensR(i, k), t = u / RREF;
      pos.push(Math.sin(t) * r, v, Math.cos(t) * r);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < S; k++) {
    const a = i * (S + 1) + k, b = ((i + 1) % N) * (S + 1) + k;
    idx.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  lg.setIndex(idx);
  lg.computeVertexNormals();
  const lens = new THREE.Mesh(lg, lensMat);
  lens.name = "gogglesLens";
  g.add(lens);
  // a pair (forge goggles, quartz lenses): a bar down the middle, over the lens
  if (E.id === "fire" || E.id === "earth") {
    const top = outline.reduce((a, p) => (Math.abs(p[0]) < 0.06 && p[1] > a ? p[1] : a), mid[1]);
    const bot = outline.reduce((a, p) => (Math.abs(p[0]) < 0.06 && p[1] < a ? p[1] : a), mid[1]);
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const y = bot + ((top - bot) * k) / 10;
      // (the lens's own radius here: from its middle along the line straight up or down)
      const up = y >= mid[1];
      const i = up ? N / 4 : (3 * N) / 4;
      const span = Math.abs((outline[i][1] - mid[1]) || 1), sk = Math.min(1, Math.abs(y - mid[1]) / span);
      const rim = ring[i].clone().setY(0).length();
      const r = Math.max(under(0, y) + 0.008, rim + (apex - rim) * (1 - sk * sk)) + 0.014;
      pts.push(new THREE.Vector3(0, y, r));
    }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 6, false), frameMat));
  }
  // the element along the frame's top: embers, drops, quartz, wind, sparks, frost
  if (tier >= 3) {
    const n = 3 + tier;
    const topIdx = ring.map((p, i) => i).filter((i) => outline[i][1] > mid[1] + 0.05);
    const at = (i) => ring[topIdx[Math.floor((i / n) * topIdx.length)]];
    const lean = (p) => new THREE.Vector3(p.x, 0, p.z).normalize().multiplyScalar(0.6).add(UP).normalize();
    if (E.id === "earth" || E.id === "ice") g.add(swarm(new THREE.OctahedronGeometry(0.014, 0).scale(0.6, 1.8, 0.6), E.id === "ice" ? iceMat(E, style) : glowMat(style ? E.palette.hot : E.palette.core, 0.9), n, (i, m) => m.compose(at(i).clone().addScaledVector(lean(at(i)), tube + 0.02), q.setFromUnitVectors(UP, lean(at(i))), s.set(1, 1, 1))));
    else if (E.id === "water") g.add(fx(swarm(new THREE.SphereGeometry(0.01, 8, 6), waterMat(E, style), n, () => {}, (i, t, m) => compose(m, at(i).x, at(i).y - ((t * 0.4 + rnd(i)) % 1) * 0.08, at(i).z + 0.03, 0, 0, 0, 1, 1.2, 1))));
    else if (E.id === "fire") g.add(swarm(new THREE.ConeGeometry(0.01, 1, 6, 3, true).translate(0, 0.5, 0), flameMat(E, tier / 9), n, (i, m) => m.compose(at(i).clone().addScaledVector(lean(at(i)), tube), q.setFromUnitVectors(UP, lean(at(i))), s.set(1, 0.04 + tier * 0.004, 1))));
    else if (E.id === "air") put(g, motes(E.palette.tip, n, 0.3, 1.5)).position.set(0, mid[1], apex);
  }
  if (E.id === "lightning" && tier >= 2) {
    const ends = [-1, 1].map((sx) => onFace(mid[0] + sx * 0.2, mid[1] + 0.1, 0).setLength(apex + 0.01).setY(mid[1] + 0.1));
    g.add(arcs(E.palette[style ? "core" : "tip"], 1 + Math.floor(tier / 4), 0, 0.8, { ends, w: 0.005 }));
  }
  // the strap round the back of the head, at the frame's sides' height, from one side of the frame to the other
  let right = 0, left = 0;
  outline.forEach(([u], i) => (u > outline[right][0] && (right = i), u < outline[left][0] && (left = i)));
  const y = (outline[right][1] + outline[left][1]) / 2, from = outline[right][0] / RREF - 0.02, to = Math.PI * 2 + outline[left][0] / RREF + 0.02;
  const strap = new THREE.Mesh(hullBand(fit, { y0: y, w: 0.045, thick: 0.008, from, to, seg: 80 }), two(new THREE.MeshStandardMaterial({ color: E.id === "air" ? "#c9d3db" : "#3a3330", roughness: 0.8 })));
  strap.name = "gogglesStrap";
  strap.userData.flush = true;
  g.add(strap);
  return g;
}

// --- head: a crown round the top of the hull ------------------------------------------------------------------------
function crown(E, tier, style, fit) {
  const g = new THREE.Group();
  const y0 = fit.top - 0.16, r0 = fit.R(y0) + 0.004;
  const band = { y0, w: 0.05, thick: 0.012 };
  const n = 6 + Math.floor(tier / 2) * 2;
  const around = (i, k = n) => {
    const t = (i / k) * Math.PI * 2;
    return { t, x: Math.sin(t) * (r0 + 0.006), z: Math.cos(t) * (r0 + 0.006), y: y0 + band.w / 2 };
  };
  switch (E.id) {
    case "fire": {
      // Flame Circlet: an iron band; from tier 1 a ring of flames along it, taller every tier
      g.add(flushed(new THREE.Mesh(hullBand(fit, band), two(wakeMat(E, tier, style)))));
      if (tier) g.add(swarm(new THREE.ConeGeometry(0.02, 1, 7, 4, true).translate(0, 0.5, 0), flameMat(E, tier / 9), n, (i, m) => {
        const a = around(i);
        compose(m, a.x, a.y, a.z, 0, 0, 0, 1, (style ? 0.05 : 0.07) + tier * 0.012, 1);
      }));
      if (tier >= 8) put(g, embers(E, 10, 0.25, 0.45)).position.y = y0;
      break;
    }
    case "water": {
      // Spray Halo: a shell band; from tier 1 a ring of running water floats above the head, spray round it
      g.add(flushed(new THREE.Mesh(hullBand(fit, band), two(baseMat(E)))));
      if (tier) {
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.16 + tier * 0.006, 0.014 + tier * 0.0015, 10, 48).rotateX(Math.PI / 2), flowMat(E, style));
        halo.position.y = fit.top + 0.12;
        halo.onBeforeRender = () => {
          halo.material.uniforms.uTime.value = clock();
          halo.position.y = fit.top + 0.12 + Math.sin(clock() * 1.6) * 0.012;
        };
        g.add(halo);
      }
      if (tier >= 3) g.add(fx(swarm(new THREE.SphereGeometry(0.009, 8, 6), waterMat(E, style), 4 + tier, () => {}, (i, t, m) => {
        const a = t * 0.8 + i * 1.3, life = (t * 0.7 + rnd(i)) % 1;
        compose(m, Math.cos(a) * 0.17, fit.top + 0.12 - life * 0.18, Math.sin(a) * 0.17, 0, 0, 0, 1 - life * 0.5);
      })));
      break;
    }
    case "earth": {
      // Crystal Crown: a stone band; quartz points grow from it, more and brighter each tier, a heart-stone at 9
      g.add(flushed(new THREE.Mesh(hullBand(fit, band), two(rockMat(E.palette.body)))));
      const k = tier ? n : 4;
      // (each stands on the band's top, its foot out over the band's face: leaning out, never back into the head)
      const sy = 0.8 + tier * 0.06, h = 0.022 * 2.2 * sy;
      g.add(swarm(new THREE.OctahedronGeometry(0.022, 0).scale(0.6, 2.2, 0.6), tier ? glowMat(style ? E.palette.hot : tier >= 9 ? E.palette.core : "#f3ead8", 0.4 + tier * 0.06) : rockMat(E.palette.tip), k, (i, m) => {
        const a = around(i, k), out = 1 + (Math.sin(0.2) * h + 0.004) / Math.hypot(a.x, a.z);
        compose(m, a.x * out, a.y + 0.004 + h * Math.cos(0.2), a.z * out, Math.cos(a.t) * 0.2, 0, -Math.sin(a.t) * 0.2, 1, sy, 1);
      }));
      if (tier >= 9) {
        // (its lower point stands off the brow of the head too, which curves out under it)
        const heart = laid(new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), glowMat(E.palette.core, 0.95)), fit, 0, y0 + 0.04, 0.035 + 0.02);
        g.add(heart);
      }
      break;
    }
    case "air": {
      // Cloud Crest: a cloth band; a crest of cloud grows on the crown, puffing bigger each tier
      g.add(flushed(new THREE.Mesh(hullBand(fit, band), two(wakeMat(E, tier, style)))));
      const puffs = 3 + tier;
      const cloud = new THREE.MeshStandardMaterial({ color: style ? "#fff4d6" : "#ffffff", roughness: 1, transparent: true, opacity: tier ? 0.92 : 0.8, emissive: style ? E.palette.hot : E.palette.base, emissiveIntensity: tier * 0.03 });
      // (each puff rests on the head where it is, drifting round the crown: never sunk into it)
      const rest = (d, r) => {
        let y = 0;
        for (let k = -4; k <= 4; k++) {
          const f = (k / 4) * 0.95, rr = Math.abs(d + f * r);
          y = Math.max(y, fit.headY(rr) + r * Math.sqrt(1 - f * f));
        }
        return y;
      };
      g.add(swarm(new THREE.SphereGeometry(1, 16, 12), cloud, puffs, () => {}, (i, t, m) => {
        const a = (i / puffs) * Math.PI * 2 + t * 0.15;
        const r = (0.06 + rnd(i) * 0.05) * (0.8 + tier * 0.03);
        compose(m, Math.cos(a) * 0.09, rest(0.09, r) + 0.004 + rnd(i, 2) * 0.04 + Math.sin(t + i) * 0.005, Math.sin(a) * 0.09, 0, 0, 0, r);
      }));
      break;
    }
    case "lightning": {
      // Storm Crown: a copper crown with points; arcs leap between them from tier 2, a ball of skyfire at 9
      g.add(flushed(new THREE.Mesh(hullBand(fit, band), two(wakeMat(E, tier, style)))));
      g.add(swarm(new THREE.ConeGeometry(0.016, 0.08, 6), wakeMat(E, tier, style), n, (i, m) => {
        const a = around(i);
        compose(m, a.x, a.y + 0.035, a.z, 0, 0, 0, 1);
      }));
      if (tier >= 2) put(g, arcs(E.palette[style ? "core" : "tip"], 1 + Math.floor(tier / 3), r0 + 0.01, 1, { w: 0.005 })).position.y = y0 + 0.07;
      if (tier >= 9) put(g, new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), glowMat(E.palette.tip, 0.85))).position.y = fit.top + 0.12;
      break;
    }
    case "ice": {
      // Snow Crown: a glass band; hexagonal ice spikes rise from it, taller each tier
      g.add(flushed(new THREE.Mesh(hullBand(fit, band), two(tier ? iceMat(E, style) : baseMat(E)))));
      if (tier) g.add(swarm(new THREE.CylinderGeometry(0.003, 0.014, 1, 6).translate(0, 0.5, 0), iceMat(E, style), n, (i, m) => {
        const a = around(i);
        compose(m, a.x, a.y, a.z, Math.cos(a.t) * 0.15, 0, -Math.sin(a.t) * 0.15, 1, 0.04 + rnd(i) * 0.03 + tier * 0.01, 1);
      }));
      if (tier >= 7) put(g, motes("#ffffff", 10, 0.3, 0.5)).position.y = fit.top;
      break;
    }
  }
  return g;
}

// --- hands: a cuff round the wrist, hugging the arm where it meets the mitten -------------------------------------------
/**
 * A bracer: a cuff round the arm just above the mitten, its axis the arm's (in the hand's own space), sized to the arm;
 * from tier 1 the element grows on it, more each tier. The right hand's piece (`crest`) carries its emblem on the mitten.
 */
const AWAY_TURN = (40 * Math.PI) / 180, AWAY_SPAN = (140 * Math.PI) / 180;
function bracer(E, tier, style, arm, crest) {
  const side = arm.side;
  const g = new THREE.Group();
  // (no wider round the forearm than the mitten, and at the wrist, just clear of the mitten's top: riding a bike or a
  // chairlift the forearm comes close by the belly)
  const tube = 0.018, R = arm.r + tube + 0.003;
  const cuff = new THREE.Group();
  cuff.position.copy(arm.dir).multiplyScalar(arm.mitt + tube + 0.004);
  cuff.quaternion.setFromUnitVectors(UP, arm.dir);
  g.add(cuff);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 10, 32), wakeMat(E, tier, style));
  ring.rotation.x = Math.PI / 2;
  cuff.add(ring);
  if (crest) g.add(emblem(E, tier, style, arm));
  if (tier === 0) return g; // the plain base set: it does nothing, and looks it
  const n = Math.min(14, 2 + tier + (style ? 0 : 1));
  const RR = R + 0.006;
  // what grows on a cuff grows out on the side away from the body, leaning toward the hand (never up the arm into the
  // shoulder, nor in at the hull): turns round the cuff within 70° of `away`, in the cuff's own space. Away is the
  // outer side at rest turned 40° toward the back of the hand: the side every pose leaves clear (holding a bike's
  // bars or a chairlift's, the forearm's lower, inner side comes by the belly; element-fit.test.mjs)
  const off = arm.inward.clone().negate().applyQuaternion(cuff.quaternion.clone().invert());
  const away = Math.atan2(off.z, off.x) - side * AWAY_TURN;
  const outTurn = (i, k) => away + (k > 1 ? i / (k - 1) - 0.5 : 0) * AWAY_SPAN;
  const outward = (a, lean) => new THREE.Vector3(Math.cos(a), -lean, Math.sin(a)).normalize();
  switch (E.id) {
    case "fire": {
      const h = 0.05 + tier * 0.011 * (style ? 0.7 : 1.15); // Blaze runs tall; Forge-heart low and molten
      const at = (i, m, k) => {
        const a = outTurn(i, n), d = outward(a, 0.45);
        m.compose(v.set(Math.cos(a) * RR, 0, Math.sin(a) * RR), q.setFromUnitVectors(UP, d), s.set(1, h * k, 1));
      };
      cuff.add(swarm(new THREE.ConeGeometry(0.018, 1, 7, 4, true).translate(0, 0.5, 0), flameMat(E, tier / 9), n, (i, m) => at(i, m, 1), (i, t, m) => at(i, m, 0.75 + 0.35 * Math.abs(Math.sin(t * 6 + i * 1.7)))));
      if (tier >= 3) put(cuff, embers(E, 6 + tier * 2, 0.1, 0.25 + tier * 0.03)).position.set(Math.cos(away) * RR, 0, Math.sin(away) * RR);
      break;
    }
    case "water": {
      // (a second ring of running water beside the cuff, toward the hand: no wider round the arm than the cuff itself)
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(R, Math.min(tube, 0.01 + tier * 0.0015), 12, 40), flowMat(E, style));
      ring2.rotation.x = Math.PI / 2;
      ring2.position.y = -(tube + Math.min(tube, 0.01 + tier * 0.0015) + 0.002);
      ring2.onBeforeRender = () => {
        ring2.material.uniforms.uTime.value = clock();
        ring2.rotation.z = clock() * 1.6 * side;
      };
      cuff.add(ring2);
      cuff.add(swarm(new THREE.SphereGeometry(style ? 0.008 : 0.011, 10, 8), waterMat(E, style), n, () => {}, (i, t, m) => {
        // (round the outer half and back: a drop runs over the top of the cuff, never in at the body)
        const a = away + Math.sin(t * (1.2 + 0.1 * i) + (i / n) * 6.283) * 1.4;
        compose(m, Math.cos(a) * (RR + 0.02), Math.sin(t * 2 + i) * 0.004 * tier, Math.sin(a) * (RR + 0.02), 0, 0, 0, 1, style ? 1 : 1.25, 1);
      }));
      break;
    }
    case "earth": {
      // rocks set in the cuff's outer half (each its own size out from it: none sinks into the arm, none faces the body)
      const rock = 0.016 + tier * 0.0014;
      cuff.add(swarm(new THREE.DodecahedronGeometry(rock, 0), rockMat(style ? "#5f6b3a" : E.palette.body), n, (i, m) => {
        const k = 0.8 + 0.4 * rnd(i, 4), a = outTurn(i, n), rr = R + tube * 0.3 + rock * k;
        compose(m, Math.cos(a) * rr, (rnd(i) - 0.5) * 0.02, Math.sin(a) * rr, rnd(i, 2) * 3, rnd(i, 3) * 3, 0, k);
      }));
      if (tier >= 6) {
        const k = Math.min(8, tier - 4);
        cuff.add(swarm(new THREE.OctahedronGeometry(0.012, 0).scale(0.6, 1.8, 0.6), glowMat(style ? E.palette.hot : E.palette.core, 0.9), k, (i, m) => {
          const a = outTurn(i, k), d = outward(a, 0.3);
          m.compose(v.set(Math.cos(a) * (RR + rock * 1.4), 0.02, Math.sin(a) * (RR + rock * 1.4)), q.setFromUnitVectors(UP, d), s.set(1, 1, 1));
        }));
      }
      break;
    }
    case "air": {
      // ribbons of wind over the cuff's outer half (sweeping to and fro there, never round in at the body)
      for (let k = 0; k < Math.min(3, 1 + Math.floor(tier / 3)); k++) {
        const arc = Math.PI * (0.55 + (0.25 * tier) / 9);
        const rib = new THREE.Mesh(new THREE.TorusGeometry(RR + 0.012 + k * 0.012, 0.004, 6, 32, arc), glowMat(style ? E.palette.hot : E.palette.tip, 0.35 + tier * 0.04));
        const turn = new THREE.Group();
        turn.rotation.x = (k - 1) * 0.35;
        rib.rotation.x = Math.PI / 2;
        turn.add(rib);
        const mid = away - arc / 2; // (the torus's arc runs from its x axis; laid flat, its turn a is the cuff's)
        rib.onBeforeRender = () => (rib.rotation.z = mid + Math.sin(clock() * (style ? 2 : 4.5) + k) * (Math.PI - arc) * 0.5 * side);
        rib.rotation.z = mid;
        cuff.add(turn);
      }
      if (tier >= 3) cuff.add(motes(E.palette[style ? "hot" : "tip"], 4 + tier, 0.14, style ? 0.6 : 1.6));
      break;
    }
    case "lightning": {
      // (a copper wire wound on the cuff's hand side: no further up the forearm, nor out from it, than the cuff)
      const coil = new THREE.Mesh(new THREE.TorusGeometry(R + tube * 0.6, 0.006, 6, 40), new THREE.MeshStandardMaterial({ color: "#b8733d", roughness: 0.3, metalness: 1, emissive: E.palette.body, emissiveIntensity: 0.15 * tier }));
      coil.rotation.x = Math.PI / 2;
      coil.position.y = -tube * 0.7;
      cuff.add(coil);
      cuff.add(arcs(E.palette[style ? "core" : "tip"], 1 + Math.floor(tier / 2), RR, style ? 0.25 : 0.9, { w: 0.005 }));
      break;
    }
    case "ice": {
      cuff.add(swarm(new THREE.ConeGeometry(0.008, 1, 5, 1).translate(0, 0.5, 0), iceMat(E, style), n, (i, m) => {
        const a = outTurn(i, n), d = outward(a, 0.35);
        m.compose(v.set(Math.cos(a) * RR, 0, Math.sin(a) * RR), q.setFromUnitVectors(UP, d), s.set(1, (style ? 0.03 : 0.045) + tier * 0.005, 1));
      }));
      if (tier >= 4) cuff.add(motes("#ffffff", 3 + tier, 0.13, 0.4));
      break;
    }
  }
  return g;
}

/** The right hand's emblem, laid on top of the mitten: a flame, a shell, a stone plate, a feather, a coil, a crystal. */
function emblem(E, tier, style, arm) {
  const m = wakeMat(E, tier, style);
  let o;
  switch (E.id) {
    case "fire": {
      const sh = new THREE.Shape();
      sh.moveTo(0, -0.035);
      sh.bezierCurveTo(0.035, -0.02, 0.02, 0.02, 0.004, 0.045);
      sh.bezierCurveTo(-0.004, 0.02, -0.035, 0.0, 0, -0.035);
      o = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: false }), tier ? flameGlow(E, tier) : m);
      break;
    }
    case "water":
      o = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1), tier ? waterMat(E, style) : m);
      break;
    case "earth":
      o = new THREE.Mesh(new THREE.DodecahedronGeometry(0.035, 0).scale(1.2, 0.35, 1), rockMat(style ? "#5d6b3e" : E.palette.body));
      break;
    case "air": {
      const sh = new THREE.Shape();
      sh.moveTo(0, -0.045);
      sh.quadraticCurveTo(0.03, 0, 0, 0.045);
      sh.quadraticCurveTo(-0.022, 0, 0, -0.045);
      o = new THREE.Mesh(new THREE.ShapeGeometry(sh, 8), two(m));
      break;
    }
    case "lightning":
      o = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.05, 10).translate(0, 0.025, 0), m);
      if (tier) o.add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8).translate(0, 0.055, 0), glowMat(E.palette.tip, 0.9)));
      break;
    default:
      o = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0).scale(0.7, 1.4, 0.7), tier ? iceMat(E, style) : m);
  }
  const g = new THREE.Group();
  g.add(o);
  g.position.set(0, arm.mitt + 0.004, 0); // on top of the mitten
  if (E.id !== "lightning" && E.id !== "ice") g.rotation.x = -Math.PI / 2; // (flat things lie on it)
  return g;
}
const flameGlow = (E, tier) => new THREE.MeshStandardMaterial({ color: E.palette.body, emissive: E.palette.tip, emissiveIntensity: 0.3 + tier * 0.08, roughness: 0.5 });

// --- back: a plate between the shoulders, and the mantle that grows from it ------------------------------------------
function mantle(E, tier, style, fit) {
  const g = new THREE.Group();
  // the plain plate every element's back piece starts as, lying on the hull
  const plate = flushed(laid(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 24).rotateX(Math.PI / 2), wakeMat(E, tier, style)), fit, Math.PI, 1.03, 0.012));
  g.add(plate);
  if (tier === 0) return g;
  // what grows from it stands out from the back (its roots clear of the hull), above the arms' reach
  const w = new THREE.Group();
  const back = onHull(fit, Math.PI, 1.03, 0.02).p;
  w.position.set(0, back.y + 0.12, back.z - 0.09);
  w.scale.setScalar(1.9);
  g.add(w);
  const k = 0.35 + tier * 0.09; // grows with every tier
  switch (E.id) {
    case "fire": {
      // flame wings: two fans of tall flame, a white-hot core from tier 8 (Phoenix at 9: wider)
      const n = 4 + tier;
      for (const sideK of [-1, 1]) {
        w.add(swarm(new THREE.ConeGeometry(0.04, 1, 7, 6, true).translate(0, 0.5, 0), flameMat(E, tier >= 8 ? 1 : tier / 12), n, (i, m) => {
          const a = 0.35 + (i / n) * (tier >= 9 ? 1.2 : 0.8);
          compose(m, sideK * 0.06, 0, 0, 0, 0, -sideK * a, 1, (0.35 + rnd(i) * 0.2) * k * (style ? 0.75 : 1), 1);
        }));
      }
      if (style || tier >= 6) w.add(embers(E, 8 + tier * 2, 0.25, 0.5));
      break;
    }
    case "water": {
      // a river arching over the back from hip to hip, its water running along it (a second, wilder one from tier 6)
      for (let r = 0; r < (tier >= 6 ? 2 : 1); r++) {
        const pts = [];
        const A = (0.33 + r * 0.06) * k;
        for (let i = 0; i <= 40; i++) {
          const th = (i / 40) * Math.PI;
          pts.push(new THREE.Vector3(Math.cos(th) * A, -0.05 + Math.sin(th) * A * 0.95, -0.1 - r * 0.05 - Math.sin(th) * 0.04));
        }
        const tb = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, (0.016 + tier * 0.002) * (r ? 0.7 : 1), 10, false), flowMat(E, style, r ? -1 : 1));
        tb.onBeforeRender = () => {
          tb.material.uniforms.uTime.value = clock();
          tb.rotation.z = Math.sin(clock() * 1.1 + r) * 0.06;
        };
        w.add(tb);
      }
      // (drops wheeling round behind the wings, upright: never round through the Sendling)
      if (tier >= 8) w.add(fx(swarm(new THREE.SphereGeometry(0.02, 12, 10), waterMat(E, style), 10, () => {}, (i, t, m) => compose(m, Math.cos(t + i * 0.63) * 0.35, 0.15 + Math.sin(t + i * 0.63) * 0.3, -0.06 + Math.sin(t * 1.7 + i) * 0.02, 0, 0, 0, 1))));
      break;
    }
    case "earth": {
      // rock shards wheeling round behind the back like small mountains (a ring standing upright behind it: never
      // through the body, clear of the arms)
      const n = 2 + tier, ringR = 0.16 + 0.05 * k;
      w.add(swarm(new THREE.DodecahedronGeometry(0.05, 0).scale(1, 1.6, 1), rockMat(style ? "#4f6b37" : E.palette.base), n, () => {}, (i, t, m) => {
        const a = t * 0.35 + (i / n) * 6.283;
        compose(m, Math.cos(a) * ringR, 0.06 + Math.sin(a) * ringR, -0.12 + Math.sin(t + i) * 0.01, i, i * 2, 0, 0.45 * k * (0.7 + 0.5 * rnd(i)));
      }));
      break;
    }
    case "air": {
      // wind wings: ribbons of wind sweeping back
      for (const sideK of [-1, 1]) for (let j = 0; j < Math.min(3, 1 + Math.floor(tier / 3)); j++) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.3 * k + j * 0.07, 0.008, 6, 56, Math.PI * 0.7), glowMat(style ? E.palette.hot : E.palette.tip, 0.5));
        rib.position.set(sideK * 0.1, 0.02, -0.12 - j * 0.03);
        rib.rotation.set(0, sideK * 0.6, sideK > 0 ? -0.3 : Math.PI + 0.3);
        rib.onBeforeRender = () => (rib.scale.y = 0.85 + 0.15 * Math.sin(clock() * (style ? 2 : 5) + j));
        w.add(rib);
      }
      // (the motes swirl round the wings behind it: a ring as wide as the body, never out in front of it or far off its sides)
      if (tier >= 8) w.add(motes("#ffffff", 16, 0.3, 1));
      break;
    }
    case "lightning": {
      // two copper-wound capacitor towers on the back with glowing terminals, bolts snapping between them
      const tower = new THREE.MeshStandardMaterial({ color: "#b8733d", metalness: 1, roughness: 0.3, emissive: E.palette.body, emissiveIntensity: 0.12 * tier });
      w.add(swarm(new THREE.CylinderGeometry(0.03, 0.036, 0.2, 12), tower, 2, (i, m) => compose(m, i ? 0.17 : -0.17, 0.1, -0.1, 0, 0, i ? -0.25 : 0.25, 0.6 + k * 0.4)));
      w.add(swarm(new THREE.SphereGeometry(0.03, 14, 10), glowMat(E.palette.tip, 0.9), 2, (i, m) => compose(m, i ? 0.195 : -0.195, 0.205, -0.1, 0, 0, 0, 1)));
      const ends = [new THREE.Vector3(-0.195, 0.205, -0.1), new THREE.Vector3(0.195, 0.205, -0.1)];
      if (tier >= 2) w.add(arcs(E.palette[style ? "core" : "tip"], 1 + Math.floor(tier / 3), 0, style ? 0.4 : 1.2, { ends, w: 0.007 }));
      break;
    }
    case "ice": {
      // ice crystal wings: long hexagonal prisms fanned out
      const n = 2 + tier;
      for (const sideK of [-1, 1]) {
        w.add(swarm(new THREE.CylinderGeometry(0.015, 0.028, 1, 6).translate(0, 0.5, 0), iceMat(E, style), n, (i, m) => {
          const a = 0.4 + (i / n) * 0.9;
          compose(m, sideK * 0.06, 0, 0, 0, 0, -sideK * a, 1, (0.22 + rnd(i) * 0.15) * k, 1);
        }));
      }
      if (tier >= 8) w.add(motes("#ffffff", 20, 0.3, 0.5)); // (round the wings, as the wind wings' are)
      break;
    }
  }
  return g;
}

// --- feet: a greave round each leg just above the foot --------------------------------------------------------------
function greave(E, tier, style, leg, s) {
  const g = new THREE.Group();
  const c = new THREE.Group();
  c.position.copy(leg.c);
  c.quaternion.setFromUnitVectors(UP, leg.dir);
  g.add(c);
  const R = leg.r + 0.006, h = 0.07;
  const sideK = s === "L" ? -1 : 1;
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.012, R + 0.016, h, 24, 1, true), two(E.id === "earth" ? rockMat(style ? "#5d6b3e" : E.palette.body) : E.id === "ice" && tier ? iceMat(E, style) : E.id === "water" && tier ? waterMat(E, style) : wakeMat(E, tier, style)));
  c.add(shell);
  for (const y of [-h / 2, h / 2]) c.add(new THREE.Mesh(new THREE.TorusGeometry(R + 0.014, 0.006, 8, 24).rotateX(Math.PI / 2).translate(0, y, 0), wakeMat(E, tier, style)));
  if (tier === 0) return g;
  const n = Math.min(12, 3 + tier);
  const RR = R + 0.02;
  // (what stands off the greave goes round its outer half: astride a ride the legs tuck under the belly, its inner and
  // upper sides against it, and a stride swings them under it; their outer sides stay clear in every pose)
  const away = sideK > 0 ? 0 : Math.PI;
  const outTurn = (i, k) => away + (k > 1 ? i / (k - 1) - 0.5 : 0) * AWAY_SPAN;
  const round = (i, k, r, y) => [Math.cos(outTurn(i, k)) * r, y, Math.sin(outTurn(i, k)) * r];
  switch (E.id) {
    case "fire":
      // (low flames: the leg goes up into the belly a little way over the greave)
      c.add(swarm(new THREE.ConeGeometry(0.014, 1, 6, 3, true).translate(0, 0.5, 0), flameMat(E, tier / 9), n, (i, m) => compose(m, ...round(i, n, RR, h / 2), 0, 0, 0, 1, 0.025 + tier * 0.003, 1), (i, t, m) => compose(m, ...round(i, n, RR, h / 2), 0, 0, 0, 1, (0.025 + tier * 0.003) * (0.7 + 0.4 * Math.abs(Math.sin(t * 7 + i))), 1)));
      if (tier >= 5) c.add(embers(E, 4 + tier, 0.08, 0.12));
      break;
    case "water": {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.019, 0.005, 10, 32).rotateX(Math.PI / 2), flowMat(E, style));
      ring.onBeforeRender = () => (ring.material.uniforms.uTime.value = clock());
      c.add(ring);
      if (tier >= 3) c.add(fx(swarm(new THREE.SphereGeometry(0.008, 8, 6), waterMat(E, style), n, () => {}, (i, t, m) => {
        const a = outTurn(i, n), life = (t * 0.8 + rnd(i)) % 1;
        compose(m, Math.cos(a) * RR, -life * 0.12, Math.sin(a) * RR, 0, 0, 0, 1 - life * 0.6);
      })));
      break;
    }
    case "earth":
      c.add(swarm(new THREE.DodecahedronGeometry(0.016, 0), rockMat(style ? "#5d6b3e" : E.palette.tip), n, (i, m) => compose(m, ...round(i, n, RR, (rnd(i) - 0.5) * h), i, i, 0, 1)));
      if (tier >= 6) c.add(swarm(new THREE.OctahedronGeometry(0.01, 0).scale(0.6, 1.8, 0.6), glowMat(style ? E.palette.hot : E.palette.core, 0.9), 4, (i, m) => compose(m, ...round(i, 4, RR, h / 2 + 0.01), 0, 0, 0, 1)));
      break;
    case "air": {
      // Featherstep: a little wing at each ankle's outer side, longer each tier, beating gently
      const wing = new THREE.Group();
      const feathers = Math.min(6, 2 + Math.floor(tier / 2));
      for (let i = 0; i < feathers; i++) {
        const sh = new THREE.Shape();
        const L = 0.06 + tier * 0.008 - i * 0.008;
        sh.moveTo(0, 0);
        sh.quadraticCurveTo(L * 0.5, 0.018, L, 0);
        sh.quadraticCurveTo(L * 0.5, -0.006, 0, 0);
        const f = new THREE.Mesh(new THREE.ShapeGeometry(sh, 6), two(new THREE.MeshStandardMaterial({ color: style ? "#fff4d6" : "#ffffff", roughness: 0.9, emissive: E.palette.base, emissiveIntensity: tier * 0.03 })));
        f.rotation.z = 0.25 + i * 0.22;
        wing.add(f);
      }
      wing.position.set(sideK * (RR + 0.004), 0, 0);
      wing.rotation.y = sideK > 0 ? Math.PI / 2 : -Math.PI / 2;
      wing.scale.x = sideK > 0 ? 1 : -1;
      wing.onBeforeRender = () => (wing.rotation.x = Math.sin(clock() * 6) * 0.25);
      c.add(wing);
      break;
    }
    case "lightning":
      c.add(new THREE.Mesh(new THREE.TorusGeometry(RR, 0.005, 6, 32).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#b8733d", metalness: 1, roughness: 0.3, emissive: E.palette.body, emissiveIntensity: 0.15 * tier })));
      c.add(arcs(E.palette[style ? "core" : "tip"], 1 + Math.floor(tier / 3), RR, 0.8, { w: 0.004 }));
      break;
    case "ice":
      // (frost spikes standing out from the greave, not up the leg: a leg kicked back would put them in the belly)
      c.add(swarm(new THREE.ConeGeometry(0.006, 1, 5, 1).translate(0, 0.5, 0), iceMat(E, style), n, (i, m) => {
        const a = outTurn(i, n);
        compose(m, Math.cos(a) * RR, h / 2 - 0.012, Math.sin(a) * RR, Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25, 1, 0.018 + tier * 0.0024, 1);
      }));
      break;
  }
  return g;
}

// --- pet: a small creature of the element, hovering by the Sendling ------------------------------------------------
function pet(E, tier, style) {
  const g = new THREE.Group();
  const bob = new THREE.Group();
  g.add(bob);
  const k = 1.6 * (1 + tier * 0.03); // a pet's size beside a 1.8 m Sendling, a little bigger each tier
  bob.scale.setScalar(k);
  const eyesAt = (y, z, gap, r = 0.022) => {
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.3 }));
      e.position.set(sx * gap, y, z);
      const pu = new THREE.Mesh(new THREE.SphereGeometry(r * 0.55, 10, 8), new THREE.MeshStandardMaterial({ color: "#14110f", roughness: 0.2 }));
      pu.position.set(0, 0, r * 0.6);
      e.add(pu);
      bob.add(e);
    }
  };
  let float = 0.34, speed = 1.6;
  switch (E.id) {
    case "fire": {
      // Ember Sprite: a coal with a face, wreathed in flame from tier 1
      const coal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 1), new THREE.MeshStandardMaterial({ color: "#2b1a12", roughness: 0.9, flatShading: true, emissive: E.palette.body, emissiveIntensity: tier ? 0.15 + tier * 0.06 : 0.04 }));
      bob.add(coal);
      eyesAt(0.02, 0.08, 0.035);
      if (tier) {
        const n = 6 + tier;
        bob.add(swarm(new THREE.ConeGeometry(0.03, 1, 7, 4, true).translate(0, 0.5, 0), flameMat(E, tier / 9), n, (i, m) => compose(m, Math.cos((i / n) * 6.283) * 0.06, -0.02, Math.sin((i / n) * 6.283) * 0.06, 0, 0, 0, 1, 0.1 + tier * 0.015, 1)));
      }
      if (tier >= 4) bob.add(embers(E, 6 + tier, 0.08, 0.3));
      break;
    }
    case "water": {
      // Brook Newt: a little newt of water, its tail swishing
      const mat = tier ? waterMat(E, style) : new THREE.MeshStandardMaterial({ color: "#7fb9c9", roughness: 0.4 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.12, 6, 12).rotateX(Math.PI / 2), mat);
      bob.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12).scale(1, 0.8, 1.1), mat);
      head.position.set(0, 0.01, 0.11);
      bob.add(head);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.18, 10).rotateX(-Math.PI / 2), mat);
      tail.position.set(0, 0, -0.16);
      tail.onBeforeRender = () => (tail.rotation.y = Math.sin(clock() * 5) * 0.4);
      bob.add(tail);
      for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) put(bob, new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6).scale(1.4, 0.6, 1), mat)).position.set(x * 0.05, -0.04, z * 0.05);
      eyesAt(0.05, 0.15, 0.03, 0.016);
      float = 0.065;
      if (tier >= 3) bob.add(fx(swarm(new THREE.SphereGeometry(0.008, 8, 6), waterMat(E, style), 3 + tier, () => {}, (i, t, m) => {
        const life = (t * 0.6 + rnd(i)) % 1;
        compose(m, (rnd(i, 2) - 0.5) * 0.12, 0.06 + life * 0.15, (rnd(i, 3) - 0.5) * 0.2, 0, 0, 0, 1 - life);
      })));
      break;
    }
    case "earth": {
      // Pebble Golem: a stack of stones with arms, a crystal heart glowing from tier 3
      const st = rockMat(style ? "#6f7a52" : E.palette.body);
      const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08, 0).scale(1, 1.1, 0.85), st);
      bob.add(torso);
      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0), st);
      head.position.y = 0.12;
      bob.add(head);
      for (const sx of [-1, 1]) put(bob, new THREE.Mesh(new THREE.DodecahedronGeometry(0.035, 0).scale(0.8, 1.4, 0.8), st)).position.set(sx * 0.11, 0.0, 0);
      for (const sx of [-1, 1]) put(bob, new THREE.Mesh(new THREE.DodecahedronGeometry(0.035, 0), st)).position.set(sx * 0.045, -0.11, 0);
      eyesAt(0.13, 0.045, 0.022, 0.014);
      if (tier >= 3) put(bob, new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0), glowMat(style ? E.palette.hot : E.palette.core, 0.5 + tier * 0.05))).position.set(0, 0.01, 0.065);
      float = 0.16;
      speed = 0.8;
      break;
    }
    case "air": {
      // Wind Wisp: a soft cloud-white core with wind ribbons spinning round it
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.07, 18, 14), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, transparent: true, opacity: 0.9, emissive: style ? E.palette.hot : E.palette.base, emissiveIntensity: 0.1 + tier * 0.04 }));
      bob.add(core);
      eyesAt(0.01, 0.065, 0.026, 0.016);
      for (let j = 0; j < 1 + Math.floor(tier / 3); j++) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.1 + j * 0.025, 0.004, 6, 40, Math.PI * 1.3), glowMat(style ? E.palette.hot : E.palette.tip, 0.6));
        rib.rotation.x = Math.PI / 2 + j * 0.5;
        rib.onBeforeRender = () => (rib.rotation.z = clock() * 3 + j * 2);
        bob.add(rib);
      }
      if (tier >= 4) bob.add(motes(E.palette.tip, 4 + tier, 0.14, 1.5));
      float = 0.42;
      break;
    }
    case "lightning": {
      // Volt Mote: a ball of charge in a copper ring, sparks leaping off it
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 18, 14), tier ? glowMat(E.palette[style ? "core" : "tip"], 0.75) : new THREE.MeshStandardMaterial({ color: "#3d4250", roughness: 0.4, metalness: 0.6 }));
      bob.add(ball);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 8, 32), new THREE.MeshStandardMaterial({ color: "#b8733d", metalness: 1, roughness: 0.3 }));
      ring.onBeforeRender = () => (ring.rotation.x = clock() * 2);
      bob.add(ring);
      eyesAt(0.01, 0.055, 0.024, 0.015);
      if (tier) bob.add(arcs(E.palette.tip, 1 + Math.floor(tier / 3), 0.085, 1.2, { w: 0.004 }));
      float = 0.4;
      break;
    }
    case "ice": {
      // Snow Owlet: a round owl of snow with ear tufts, a beak, ice-tipped wings from tier 1
      const snow = new THREE.MeshStandardMaterial({ color: "#f7fbff", roughness: 0.95 });
      bob.add(new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 14).scale(1, 1.05, 0.95), snow));
      for (const sx of [-1, 1]) {
        put(bob, new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.04, 6), snow)).position.set(sx * 0.045, 0.09, 0.01);
        const wing = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8).scale(0.4, 1, 0.9), tier ? iceMat(E, style) : snow);
        wing.position.set(sx * 0.085, -0.005, -0.005);
        bob.add(wing);
      }
      put(bob, new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.025, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#d9a441", roughness: 0.6 }))).position.set(0, 0.0, 0.088);
      eyesAt(0.025, 0.07, 0.03, 0.02);
      if (tier >= 5) bob.add(motes("#ffffff", 4 + tier, 0.14, 0.5));
      float = 0.3;
      break;
    }
  }
  // it bobs as it hovers (driven by its first part's draw: a group itself is never drawn)
  float *= k;
  bob.position.y = float;
  bob.children[0].onBeforeRender = () => (bob.position.y = float + Math.sin(clock() * speed) * 0.025 * k);
  return g;
}

// --- small effects -----------------------------------------------------------------------------------------------
/** Embers: glowing specks that rise, drift and fade, again and again. */
function embers(E, n, r, h) {
  const geo = new THREE.SphereGeometry(0.004, 5, 4);
  return fx(swarm(geo, glowMat(E.palette.tip, 0.9), n, () => {}, (i, t, m) => {
    const life = (t * (0.6 + rnd(i) * 0.5) + rnd(i, 2)) % 1;
    const a = rnd(i, 3) * 6.283 + life * 1.5;
    compose(m, Math.cos(a) * r * (0.5 + life), life * h, Math.sin(a) * r * (0.5 + life), 0, 0, 0, 1 - life);
  }));
}

/** Motes: specks circling slowly (air's leaves of light, ice's snow, water's spray). */
function motes(color, n, r, speed) {
  return fx(swarm(new THREE.SphereGeometry(0.005, 5, 4), glowMat(color, 0.8), n, () => {}, (i, t, m) => {
    const a = t * speed * (0.5 + rnd(i)) + rnd(i, 2) * 6.283;
    compose(m, Math.cos(a) * r, Math.sin(t * 1.3 + i) * 0.06, Math.sin(a) * r, 0, 0, 0, 0.8 + 0.4 * Math.sin(t * 3 + i));
  }));
}

/**
 * Lightning arcs: jagged bolts of glowing segments (each a thin box, all one instanced mesh), crawling a stretch of a
 * ring of radius `r` (along it, never across: a ring goes round something) or between the two fixed `ends`, struck
 * afresh many times a second.
 */
function arcs(color, n, r, rate, { ends = null, w = 0.006 } = {}) {
  const SEG = 8;
  const im = fx(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glowMat(color, 0.95), n * SEG));
  im.frustumCulled = false;
  im.userData.arcs = true; // (keepOut bends each bolt's own points round the body, not its segments)
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), mid = new THREE.Vector3();
  const jag = (k) => (Math.random() - 0.5) * k;
  const keep = (p) => (im.userData.keep?.(p), p);
  let last = -1;
  im.onBeforeRender = () => {
    const t = clock();
    if (t - last < 1 / (12 + rate * 18)) return;
    last = t;
    im.userData.keepFrame?.();
    let o = 0;
    for (let a = 0; a < n; a++) {
      const a0 = rnd(a + Math.floor(t * rate * 6), 1) * 6.283, a1 = a0 + 0.5 + rnd(a, 2);
      const span = ends ? ends[0].distanceTo(ends[1]) : r * (a1 - a0);
      let prev = keep(ends ? ends[0].clone() : new THREE.Vector3(Math.cos(a0) * r, 0, Math.sin(a0) * r));
      for (let k = 1; k <= SEG; k++) {
        let next;
        if (ends) {
          next = ends[0].clone().lerp(ends[1], k / SEG);
          if (k < SEG) next.add(new THREE.Vector3(jag(span * 0.22), jag(span * 0.22), jag(span * 0.22)));
        } else {
          const u = a0 + ((a1 - a0) * k) / SEG, out = k < SEG ? r + Math.abs(jag(span * 0.3)) : r;
          next = new THREE.Vector3(Math.cos(u) * out, k < SEG ? jag(span * 0.22) : 0, Math.sin(u) * out);
        }
        keep(next);
        d.subVectors(next, prev);
        const len = d.length();
        mid.addVectors(prev, next).multiplyScalar(0.5);
        m.compose(mid, q.setFromUnitVectors(up, len > 1e-6 ? d.normalize() : up), s.set(w, len, w));
        im.setMatrixAt(o++, m);
        prev = next;
      }
    }
    im.instanceMatrix.needsUpdate = true;
    im.material.opacity = 0.65 + Math.random() * 0.35;
  };
  return im;
}

/**
 * Loose effects never fly through the Sendling: each time they move, an ember, mote, spark or drop that would be in its
 * body (the hull, its fin, nozzle and blush, the face with its eyes, brows, lids and lashes) is carried just outside,
 * the shortest way (straight out, or up over the head, or down under the belly), so they flow round it. A lightning
 * bolt's points are bent round it the same way.
 */
function keepOut(root, fit) {
  const outer = (y, t) => {
    const i = Math.round(y / SHELL.dy);
    if (i < 0 || i >= SHELL.ny) return 0;
    const j = ((Math.round((t + Math.PI) / SHELL.dt) % SHELL.nt) + SHELL.nt) % SHELL.nt;
    return Math.max(fit.shell[i * SHELL.nt + j], y > FACE.y0 && Math.abs(t) < 1.75 ? fit.face.at(t, y) : 0);
  };
  /** Moves body-space point v out of the body (pad clear of it) if it is in it; true if it moved. */
  const push = (v, pad) => {
    const r = Math.hypot(v.x, v.z), t = Math.atan2(v.x, v.z), o = outer(v.y, t);
    if (!o || r >= o + pad) return false;
    let best = o + pad - r, way = 0;
    for (const dir of [1, -1]) {
      for (let i = 1; i * SHELL.dy < best; i++) {
        if (outer(v.y + dir * i * SHELL.dy, t) + pad <= r) {
          (best = i * SHELL.dy), (way = dir);
          break;
        }
      }
    }
    if (way) v.y += way * best;
    else if (r < 1e-4) v.x = o + pad;
    else v.x *= (o + pad) / r, (v.z *= (o + pad) / r);
    return true;
  };
  root.traverse((o) => {
    if (!o.isInstancedMesh || !o.userData.fx) return;
    const toBody = new THREE.Matrix4(), back = new THREE.Matrix4(), p = new THREE.Vector3();
    let unit = 1;
    const frame = () => {
      toBody.copy(fit.body.matrixWorld).invert().multiply(o.matrixWorld);
      back.copy(toBody).invert();
      unit = toBody.getMaxScaleOnAxis();
    };
    if (o.userData.arcs) {
      o.userData.keepFrame = frame;
      o.userData.keep = (v) => push(p.copy(v).applyMatrix4(toBody), 0.006) && v.copy(p).applyMatrix4(back);
      return;
    }
    const tick = o.onBeforeRender;
    if (!tick) return;
    o.geometry.computeBoundingSphere();
    const size = o.geometry.boundingSphere.radius;
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), sc = new THREE.Vector3();
    o.onBeforeRender = function (...args) {
      const was = o.instanceMatrix.version;
      tick.apply(this, args);
      if (o.instanceMatrix.version === was) return;
      frame();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m.decompose(at, turn, sc);
        if (!push(p.copy(at).applyMatrix4(toBody), size * Math.max(sc.x, sc.y, sc.z) * unit + 0.006)) continue;
        o.setMatrixAt(i, m.compose(p.applyMatrix4(back), turn, sc));
      }
    };
  });
  return root;
}

/** Frees what a piece built (its geometries and materials) once it comes off. */
export function disposeTree(o) {
  o.traverse((x) => {
    x.geometry?.dispose?.();
    for (const m of [x.material].flat()) m?.dispose?.();
  });
}
