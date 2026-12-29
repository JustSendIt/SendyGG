// The ski wear on a Sendling (UNIVERSE.md §4 "The mountains and the ski resort"): a snowsuit, a helmet or a hat, goggles,
// sleeves, ski pants, ski boots and mittens, made from the Sendling's own surfaces so they fit any of them. Each piece is
// that part of the body pushed out a few centimetres along its own (smoothed) normals, painted in the suit's colours
// (vertex colours) and hung on the same node, so it follows every squash, lean and swing. The suit leaves the face open
// (cut round where the eyes, brows, mouth and cheeks really are, with a trim round the opening); the helmet comes down to
// just over the brows and lower at the back, and tucks the crest under it. Realistic pieces (a quilted puffer, a
// hardshell, a race suit, a one-piece, a retro 80s suit, vented helmets, a knit beanie) and the goofy ones people wear on
// the mountain (dino, shark and unicorn onesies, a banana, a hot dog, a tuxedo, a tutu; mohawk, jester, bear ears,
// propeller and Santa hats) are all built here.
//
//   const F = measureBody(avatar);            once per model: the body's profile, the face, the limbs
//   const W = dressUp(F, gear);               { meshes: [[mesh, parent]], deco (in the body's frame), spin, sparkle, dispose() }
import * as THREE from "three";
import { clamp, smooth, wrapAngle as wrapA, mix3 as mixC } from "../../helpers.js";

const TAU = Math.PI * 2;

// --- materials, shared by every skier -------------------------------------------------------------------------------
const MATS = new Map();
/**
 * Every piece has the wardrobe's top (cosmic) tier's finish (assets-src/blender/wardrobe/wkit.py Finish: "cosmic holo with
 * neon, gems and sparkles"): the fabric and the shells are holo (a clear-coated, iridescent plastic lit a little from
 * inside by its own colour), the piping and trims are neon, the hardware chrome or gold, the badges gems.
 * cloth / puffy / hard / satin / knit: vertex-coloured holo (each its own sheen); gloss / solid: holo in one colour;
 * neon / glow: lit tubes; gem: a cut stone; chrome / gold / metal: hardware; lens / visor / fur / tulle / flat as they say.
 */
export function wearMat(kind, hex = "#ffffff") {
  const key = `${kind}:${hex}`;
  let m = MATS.get(key);
  if (m) return m;
  const c = new THREE.Color(hex);
  const V = { vertexColors: true, color: 0xffffff };
  // the holo: clear-coated, iridescent, and glowing a little in its own colour (the wardrobe's 'holo' stuff: emit 0.32)
  const HOLO = { clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.7, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 520] };
  const holo = (o, glow) => {
    const h = new THREE.MeshPhysicalMaterial({ ...HOLO, ...o });
    if (o.vertexColors) {
      // (its own vertex colour lights it from inside, as the wardrobe's holo emits its colour)
      h.userData.emVert = glow;
      h.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * ${glow.toFixed(3)};`);
      };
      h.customProgramCacheKey = () => `skiHolo${glow}`;
    } else {
      h.emissive = c.clone();
      h.emissiveIntensity = glow;
    }
    return h;
  };
  m =
    kind === "cloth" ? holo({ ...V, roughness: 0.42, metalness: 0.1 }, 0.26)
    : kind === "puffy" ? holo({ ...V, roughness: 0.22, metalness: 0.18 }, 0.32)
    : kind === "hard" ? holo({ ...V, roughness: 0.12, metalness: 0.24 }, 0.3)
    : kind === "satin" ? holo({ ...V, roughness: 0.3, metalness: 0.2 }, 0.3)
    : kind === "knit" ? new THREE.MeshPhysicalMaterial({ ...V, roughness: 0.85, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color("#ffffff") })
    : kind === "gloss" || kind === "solid" ? holo({ color: c, roughness: kind === "gloss" ? 0.14 : 0.3, metalness: 0.2 }, 0.3)
    : kind === "lens" ? new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.9, roughness: 0.05, emissive: c.clone().multiplyScalar(0.45), iridescence: 1, iridescenceIOR: 1.6, side: THREE.DoubleSide })
    : kind === "visor" ? new THREE.MeshStandardMaterial({ color: c, metalness: 0.6, roughness: 0.05, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, emissive: c.clone().multiplyScalar(0.25) })
    : kind === "neon" || kind === "glow" || kind === "neonflat" ? new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: kind === "glow" ? 0.9 : 1.6, roughness: 0.4, side: kind === "neonflat" ? THREE.DoubleSide : THREE.FrontSide })
    : kind === "gem" ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.04, metalness: 0.1, clearcoat: 1, emissive: c.clone(), emissiveIntensity: 0.5, flatShading: true, iridescence: 0.5 })
    : kind === "chrome" ? new THREE.MeshStandardMaterial({ color: new THREE.Color("#eef1f7"), metalness: 1, roughness: 0.1 })
    : kind === "gold" ? new THREE.MeshStandardMaterial({ color: new THREE.Color("#ffb340"), metalness: 1, roughness: 0.18, emissive: new THREE.Color("#ffb340"), emissiveIntensity: 0.12 })
    : kind === "fur" ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 1, sheen: 1, sheenColor: c.clone().lerp(new THREE.Color("#ffffff"), 0.5), emissive: c.clone(), emissiveIntensity: 0.12 })
    : kind === "metal" ? new THREE.MeshStandardMaterial({ color: c, metalness: 1, roughness: 0.14 })
    : kind === "tulle" ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.5, transparent: true, opacity: 0.85, side: THREE.DoubleSide, iridescence: 1, emissive: c.clone(), emissiveIntensity: 0.25 })
    : holo({ color: c, roughness: 0.3, metalness: 0.2, side: kind === "flat" ? THREE.DoubleSide : THREE.FrontSide }, 0.3);
  m.name = `SkiWear_${kind}`;
  MATS.set(key, m);
  return m;
}
const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const shade = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// --- the body, measured -------------------------------------------------------------------------------------------------
const FACE_NAME = /_(Eye_[LR]|Brow_[LR]|Mouth)$/;
const FACE_MAT = /^(Blush|Sendling_MouthInner|Eye_White|Tongue)$/;
const BODY_MAT = /^(Tint_Primary|Sendy_Body)$/;
const matName = (o) => [o.material].flat()[0]?.name ?? "";
const OWN = /^(Sendling|Sendy)_/, ROOTS = /^(Sendling|Sendy|Scene)$/;
/**
 * Whether `o` is the creature's own (its body, limbs, face): every one of those, and every node over it up to the
 * model, is named Sendling_… or Sendy_…. A worn piece hangs under Attach_/fit-/hung- groups, or moves onto a limb under
 * its own name. (Only these are measured: on 2026-12-06 a pet's eyes counted as the face, measured from the ground
 * up, and the trim round the face ran 160 m into the sky.)
 */
export function ownPart(model, o) {
  if (!OWN.test(o.name)) return false;
  for (let p = o; p; p = p.parent) {
    if (p === model) return true;
    if (p.userData?.skiWear || (p.name && !OWN.test(p.name) && !ROOTS.test(p.name))) return false;
  }
  return false;
}

function pointsIn(mesh, M) {
  const p = mesh.geometry.attributes.position, out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(M);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  return out;
}

/**
 * The Sendling's body in its own node's frame (y up, the face toward +z): its axis, height, a radius for every angle and
 * height (R), points on it and its normals (Q, N), the face's opening, where a helmet's rim goes, and its limbs.
 * null when the model has no body to fit to.
 */
/** Which way is up, and which way out to its side, in a limb's own frame as it hangs now. */
function hangs(m) {
  m.updateWorldMatrix(true, false);
  const inv = m.matrixWorld.clone().invert();
  return [new THREE.Vector3(0, 1, 0).transformDirection(inv), new THREE.Vector3(Math.sign(m.position.x) || 1, 0, 0).transformDirection(inv)];
}
export function measureBody(avatar) {
  const model = avatar.model;
  if (!model) return null;
  const own = (o) => ownPart(model, o);
  let body = null;
  model.traverse((o) => {
    if (o.isMesh && own(o) && BODY_MAT.test(matName(o)) && !/_(Arm|Hand|Leg)_/.test(o.name) && (!body || o.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = o;
  });
  if (!body) return null;
  const node = body.parent;
  model.updateMatrixWorld(true);
  avatar.root.updateMatrixWorld(true);
  // (a mesh's frame to the body node's, from the local transforms between them: world matrices can be a frame out of
  // step after a warp, and a suit built from them lands metres off)
  const inNode = (o) => {
    const m = new THREE.Matrix4();
    let p = o;
    for (; p && p !== node; p = p.parent) (p.updateMatrix(), m.premultiply(p.matrix));
    if (p === node) return m;
    // (not under the body: through the world, never the world's own frame)
    o.updateWorldMatrix(true, false);
    return m.copy(node.matrixWorld).invert().multiply(o.matrixWorld);
  };
  const ws = new THREE.Vector3(), rs = new THREE.Vector3();
  node.getWorldScale(ws);
  avatar.root.getWorldScale(rs);
  const unit = ws.x / (rs.x || 1); // metres per unit of the body's frame
  const pts = pointsIn(body, inNode(body));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    x0 = Math.min(x0, pts[i]), (x1 = Math.max(x1, pts[i]));
    y0 = Math.min(y0, pts[i + 1]), (y1 = Math.max(y1, pts[i + 1]));
    z0 = Math.min(z0, pts[i + 2]), (z1 = Math.max(z1, pts[i + 2]));
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = y1 - y0;
  // the profile: the furthest point from the axis at each angle (NT round) and height (NY up), gaps filled from the
  // neighbours
  const NT = 48, NY = Math.max(24, Math.round(H / 0.025)), dy = H / NY;
  const tbl = new Float32Array(NT * (NY + 1)).fill(-1);
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i] - cx, z = pts[i + 2] - cz, r = Math.hypot(x, z);
    const ti = ((Math.round((Math.atan2(x, z) / TAU) * NT) % NT) + NT) % NT, yi = clamp(Math.round((pts[i + 1] - y0) / dy), 0, NY);
    tbl[yi * NT + ti] = Math.max(tbl[yi * NT + ti], r);
  }
  for (let pass = 0; pass < 6; pass++)
    for (let yi = 0; yi <= NY; yi++)
      for (let ti = 0; ti < NT; ti++) {
        if (tbl[yi * NT + ti] >= 0) continue;
        let s = 0, n = 0;
        for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const yj = yi + a, tj = (ti + b + NT) % NT;
          if (yj < 0 || yj > NY) continue;
          const r = tbl[yj * NT + tj];
          if (r >= 0) (s += r), n++;
        }
        if (n) tbl[yi * NT + ti] = s / n;
      }
  for (let i = 0; i < tbl.length; i++) if (tbl[i] < 0) tbl[i] = 0;
  tbl.fill(0, NY * NT, (NY + 1) * NT); // (the very top is a point)
  const R = (th, y) => {
    const ft = (((th / TAU) * NT) % NT + NT) % NT, fy = clamp((y - y0) / dy, 0, NY);
    const t0 = Math.floor(ft), t1 = (t0 + 1) % NT, a = ft - t0, j0 = Math.min(NY, Math.floor(fy)), j1 = Math.min(NY, j0 + 1), b = fy - j0;
    const r0 = tbl[j0 * NT + t0] * (1 - a) + tbl[j0 * NT + t1] * a, r1 = tbl[j1 * NT + t0] * (1 - a) + tbl[j1 * NT + t1] * a;
    return r0 * (1 - b) + r1 * b;
  };
  const P = (th, y, out = new THREE.Vector3()) => {
    const r = R(th, y);
    return out.set(cx + r * Math.sin(th), y, cz + r * Math.cos(th));
  };
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3();
  /** The outward normal at (th, y). */
  const N = (th, y, out = new THREE.Vector3()) => {
    const e = 0.04, h = Math.min(0.02, H * 0.02);
    P(th + e, y, A).sub(P(th - e, y, B));
    P(th, Math.min(y1, y + h), C).sub(P(th, Math.max(y0, y - h), D));
    out.crossVectors(A, C);
    if (out.lengthSq() < 1e-10) return out.set(0, y > y0 + H / 2 ? 1 : -1, 0);
    return out.normalize();
  };
  /** A point `off` metres out from the body along its normal. */
  const Q = (th, y, off = 0, out = new THREE.Vector3()) => P(th, y, out).addScaledVector(N(th, y, D), off / unit);
  // the face: every point of the eyes, brows, mouth and cheeks, as (angle, height)
  const face = [];
  let browTop = -Infinity;
  model.traverse((o) => {
    if (!o.isMesh || !own(o) || !(FACE_NAME.test(o.name) || FACE_MAT.test(matName(o)))) return;
    const q = pointsIn(o, inNode(o));
    for (let i = 0; i < q.length; i += 3) {
      if (!(q[i + 1] >= y0 && q[i + 1] <= y1)) continue; // (a face is on the body, never over or under it)
      face.push([Math.atan2(q[i] - cx, q[i + 2] - cz), q[i + 1]]);
      if (/Brow/.test(o.name)) browTop = Math.max(browTop, q[i + 1]);
    }
  });
  let faceLo = y0 + H * 0.3, faceHi = y0 + H * 0.82;
  const FB = 40, fbin = new Float32Array(FB + 1).fill(-1);
  if (face.length) {
    faceLo = Math.min(...face.map((f) => f[1]));
    faceHi = Math.max(...face.map((f) => f[1]));
    for (const [t, y] of face) {
      const i = clamp(Math.round(((y - faceLo) / (faceHi - faceLo || 1)) * FB), 0, FB);
      fbin[i] = Math.max(fbin[i], Math.abs(wrapA(t)));
    }
  } else fbin.fill(0.9);
  if (!Number.isFinite(browTop)) browTop = faceHi;
  const yA = Math.max(y0, faceLo - 0.04 / unit), yB = Math.min(y1, Math.max(browTop, faceHi) + 0.03 / unit);
  /** How far round from the front the face's opening reaches at height y (0 outside it). */
  const openAt = (y) => {
    if (y <= yA || y >= yB) return 0;
    const f = ((y - faceLo) / (faceHi - faceLo || 1)) * FB, reach = Math.ceil((0.05 / unit / (faceHi - faceLo || 1)) * FB);
    let m = 0;
    for (let i = Math.floor(f) - reach; i <= Math.ceil(f) + reach; i++) if (i >= 0 && i <= FB) m = Math.max(m, fbin[i]);
    const ends = Math.sqrt(clamp(Math.min(y - yA, yB - y) / (0.05 / unit), 0, 1));
    return (m + 0.13) * ends;
  };
  const open = (th, y) => Math.abs(wrapA(th)) < openAt(y);
  // the helmet's rim: just over the brows at the front, lower round the sides and back (as a real one sits)
  const rimFront = Math.min(y1 - H * 0.12, browTop + 0.03 / unit), rimDrop = H * 0.24;
  const rim = (th) => rimFront - (rimDrop * (1 - Math.cos(th))) / 2;
  // the limbs and the bits a suit or helmet tucks away
  const parts = { arms: [], hands: [], legs: [], feet: [], fin: [], crest: null };
  model.traverse((o) => {
    if (!o.isMesh || !own(o)) return;
    if (/_Arm_[LR]$/.test(o.name)) parts.arms.push(o);
    else if (/_Hand_[LR]$/.test(o.name)) parts.hands.push(o);
    else if (/_Leg_[LR]_\d+$/.test(o.name) || /_Leg_[LR]$/.test(o.parent?.name ?? "")) (/Accent/.test(matName(o)) ? parts.feet : parts.legs).push(o);
    else if (o.parent === node && o !== body && /Tint_Accent/.test(matName(o))) parts.crest = o;
    else if (o.parent === node && o !== body && /Tint_Secondary/.test(matName(o))) {
      const b = new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position);
      if (b.max.z < cz) parts.fin.push(o); // a fin down the back: under the suit
    }
  });
  // everything of the creature's own (the body, its limbs, its face) in the node's frame: ski wear stays near it
  const box = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)), bv = new THREE.Vector3();
  for (const o of [...parts.arms, ...parts.hands, ...parts.legs, ...parts.feet]) {
    const q = pointsIn(o, inNode(o));
    for (let i = 0; i < q.length; i += 3) if (Number.isFinite(q[i] + q[i + 1] + q[i + 2])) box.expandByPoint(bv.set(q[i], q[i + 1], q[i + 2]));
  }
  const hung = new Map([...parts.arms, ...parts.hands].map((m) => [m, hangs(m)]));
  return { avatar, node, body, unit, cx, cz, x0, x1, y0, y1, z0, z1, H, R, P, N, Q, open, openAt, yA, yB, faceLo, faceHi, browTop, rimFront, rim, inNode, box, own, hung, ...parts };
}

// --- a piece over a surface: the surface pushed out along its smoothed normals ----------------------------------------
function welded(P, I) {
  // smoothed normals: each face's (area-weighted) normal summed onto every vertex at the same spot
  const key = (i) => `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`;
  const nv = P.length / 3, ids = new Int32Array(nv), map = new Map();
  for (let i = 0; i < nv; i++) {
    const k = key(i);
    if (!map.has(k)) map.set(k, map.size);
    ids[i] = map.get(k);
  }
  const acc = new Float32Array(map.size * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    a.fromArray(P, I[t] * 3);
    b.fromArray(P, I[t + 1] * 3).sub(a);
    c.fromArray(P, I[t + 2] * 3).sub(a);
    b.cross(c);
    for (let k = 0; k < 3; k++) {
      const w = ids[I[t + k]] * 3;
      acc[w] += b.x;
      acc[w + 1] += b.y;
      acc[w + 2] += b.z;
    }
  }
  const N = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const w = ids[i] * 3, l = Math.hypot(acc[w], acc[w + 1], acc[w + 2]) || 1;
    N[i * 3] = acc[w] / l;
    N[i * 3 + 1] = acc[w + 1] / l;
    N[i * 3 + 2] = acc[w + 2] / l;
  }
  return { N, ids };
}
function subdivide(P, N, I) {
  // each triangle into four, the new points halfway along its edges (shared between neighbours)
  const P2 = [...P], N2 = [...N], I2 = [], mid = new Map();
  const at = (a, b) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (mid.has(k)) return mid.get(k);
    const i = P2.length / 3;
    for (let j = 0; j < 3; j++) P2.push((P[a * 3 + j] + P[b * 3 + j]) / 2);
    const nx = N[a * 3] + N[b * 3], ny = N[a * 3 + 1] + N[b * 3 + 1], nz = N[a * 3 + 2] + N[b * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
    N2.push(nx / l, ny / l, nz / l);
    mid.set(k, i);
    return i;
  };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2], ab = at(a, b), bc = at(b, c), ca = at(c, a);
    I2.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { P: P2, N: N2, I: I2 };
}
/**
 * A garment over `mesh` (geometry in the mesh's frame; M takes it to the body's): every vertex pushed out thick(p, n)
 * metres, painted paint(p, n) ([r, g, b]), keeping the triangles keep(centre) keeps; p, n and the centre in the body's
 * frame. Or, for a clean edge, `inside(p)` and `snap(p)`: a triangle with any corner inside is kept, and its corners
 * outside are moved onto the edge. `sub` splits every triangle into four first (for quilting and clean edges).
 */
export function overSurface(F, mesh, { thick, paint, keep = null, inside = null, snap = null, snapNormal = null, after = null, sub = 0, M = null }) {
  const src = mesh.geometry, pos = src.attributes.position;
  let P = Array.from(pos.array), I = src.index ? Array.from(src.index.array) : [...Array(pos.count).keys()];
  let { N } = welded(P, I);
  for (let s = 0; s < sub; s++) ({ P, N, I } = subdivide(P, Array.from(N), I));
  M ??= F.inNode(mesh);
  const nm = new THREE.Matrix3().getNormalMatrix(M);
  const ws = new THREE.Vector3(), rs = new THREE.Vector3();
  mesh.getWorldScale(ws);
  F.avatar.root.getWorldScale(rs);
  const per = (rs.x || 1) / (ws.x || 1); // mesh units per metre
  const nv = P.length / 3, out = new Float32Array(nv * 3), col = new Float32Array(nv * 3), Bp = new Float32Array(nv * 3);
  const v = new THREE.Vector3(), n = new THREE.Vector3(), Minv = snap ? M.clone().invert() : null;
  const Mt = snapNormal ? new THREE.Matrix3().setFromMatrix4(M).transpose() : null; // (a normal in the body's frame to the mesh's)
  const isIn = inside ? new Uint8Array(nv) : null;
  for (let i = 0; i < nv; i++) {
    v.fromArray(P, i * 3).applyMatrix4(M);
    n.fromArray(N, i * 3).applyMatrix3(nm).normalize();
    if (inside) {
      isIn[i] = inside(v) ? 1 : 0;
      if (!isIn[i] && snap) {
        // onto the edge (in the mesh's own frame too)
        snap(v);
        const l = v.clone().applyMatrix4(Minv);
        P[i * 3] = l.x;
        P[i * 3 + 1] = l.y;
        P[i * 3 + 2] = l.z;
        if (snapNormal) {
          // (pushed out along the surface's own normal where it now is, not the one it was moved from: a corner brought
          // down from the top of the head would otherwise go out along an upward normal, back into the body below)
          n.copy(snapNormal(v));
          const ln = n.clone().applyMatrix3(Mt).normalize();
          N[i * 3] = ln.x;
          N[i * 3 + 1] = ln.y;
          N[i * 3 + 2] = ln.z;
        }
      }
    }
    Bp[i * 3] = v.x;
    Bp[i * 3 + 1] = v.y;
    Bp[i * 3 + 2] = v.z;
    const t = thick(v, n) * per;
    for (let j = 0; j < 3; j++) out[i * 3 + j] = P[i * 3 + j] + N[i * 3 + j] * t;
    if (after) {
      // a last shaping of the pushed-out corner (in the mesh's frame): a boot's flat sole
      AFTER.set(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
      after(AFTER, v, n);
      out[i * 3] = AFTER.x;
      out[i * 3 + 1] = AFTER.y;
      out[i * 3 + 2] = AFTER.z;
    }
    const c = paint(v, n);
    col[i * 3] = c[0];
    col[i * 3 + 1] = c[1];
    col[i * 3 + 2] = c[2];
  }
  const kept = [];
  const cen = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    if (inside && !(isIn[I[t]] || isIn[I[t + 1]] || isIn[I[t + 2]])) continue;
    if (keep) {
      cen.set(0, 0, 0);
      for (let k = 0; k < 3; k++) (cen.x += Bp[I[t + k] * 3] / 3), (cen.y += Bp[I[t + k] * 3 + 1] / 3), (cen.z += Bp[I[t + k] * 3 + 2] / 3);
      if (!keep(cen)) continue;
    }
    kept.push(I[t], I[t + 1], I[t + 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(out, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setIndex(kept);
  g.computeVertexNormals();
  return g;
}

const AFTER = new THREE.Vector3(), AFTER2 = new THREE.Vector3(), Z0 = new THREE.Vector3(0, 0, 1);

// --- shapes for the trimmings ---------------------------------------------------------------------------------------------
const G = {
  ball: new THREE.SphereGeometry(1, 16, 12),
  cone: new THREE.ConeGeometry(1, 1, 14),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  box: new THREE.BoxGeometry(1, 1, 1),
  disc: new THREE.CylinderGeometry(1, 1, 1, 24),
  ring: new THREE.TorusGeometry(1, 0.12, 8, 28),
  gem: new THREE.OctahedronGeometry(1, 0), // (a cut stone, the wardrobe's gems)
  star: starGeo(), // (the cosmic tier's four-point star, 1 across, 0.3 deep, facing +z)
};
function starGeo() {
  const sh = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 2, r = i % 2 ? 0.14 : 0.5;
    i ? sh.lineTo(r * Math.cos(a), r * Math.sin(a)) : sh.moveTo(r * Math.cos(a), r * Math.sin(a));
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.04, bevelSegments: 1 });
  g.translate(0, 0, -0.09);
  return g;
}
const mesh = (geo, m, s, p, r) => {
  const o = new THREE.Mesh(geo, m);
  if (s) Array.isArray(s) ? o.scale.set(...s) : o.scale.setScalar(s);
  if (p) o.position.copy(p);
  if (r) o.quaternion.copy(r);
  o.castShadow = true;
  return o;
};
const Y = new THREE.Vector3(0, 1, 0);
/** A rotation taking +y to the normal n (and +z towards `fwd`, when given). */
function upTo(n, fwd = null) {
  const q = new THREE.Quaternion().setFromUnitVectors(Y, n);
  if (fwd) {
    const z = new THREE.Vector3(0, 0, 1).applyQuaternion(q), f = fwd.clone().addScaledVector(n, -fwd.dot(n)).normalize();
    if (f.lengthSq() > 1e-6) {
      const ang = Math.atan2(new THREE.Vector3().crossVectors(z, f).dot(n), z.dot(f));
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(n, ang));
    }
  }
  return q;
}
/** A tube along points (the body's frame). */
function tube(pts, r, m, closed = false, seg = 0) {
  const c = new THREE.CatmullRomCurve3(pts, closed, "centripetal");
  const o = new THREE.Mesh(new THREE.TubeGeometry(c, seg || Math.max(12, pts.length * 4), r, 8, closed), m);
  o.castShadow = true;
  return o;
}
/** A loop round the body at `rimY(th)`, `off` m out. */
function loop(F, rimY, off, n = 64) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * TAU - Math.PI;
    pts.push(F.Q(th, rimY(th), off));
  }
  return pts;
}

/**
 * A layer laid over the garment given real depth: walls round its open edges, `depth` (the geometry's own units) in along
 * its normals, down to what it's laid on, in a darker shade of its own colours: a panel sewn on, a pocket, a strap, as
 * the wardrobe's pieces are modelled (never a colour painted on). Non-indexed; the top keeps its smooth normals.
 */
function walled(g, depth, dark = 0.72) {
  if (!g) return g;
  if (!g.attributes.normal) g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, I = g.index ? g.index.array : null;
  const n = I ? I.length : P.count;
  // (corners at one place are one corner, however the source mesh split them for its seams)
  const ids = new Map(), canon = new Int32Array(P.count);
  for (let i = 0; i < P.count; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    if (!ids.has(k)) ids.set(k, i);
    canon[i] = ids.get(k);
  }
  const edges = new Map();
  for (let t = 0; t < n; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = I ? I[t + e] : t + e, b = I ? I[t + ((e + 1) % 3)] : t + ((e + 1) % 3), ca = canon[a], cb = canon[b];
      if (ca === cb) continue;
      const k = ca < cb ? `${ca}_${cb}` : `${cb}_${ca}`, r = edges.get(k);
      r ? r.n++ : edges.set(k, { a, b, n: 1 });
    }
  const pos = [], nor = [], col = [];
  const put = (i, k = 1) => {
    pos.push(P.getX(i), P.getY(i), P.getZ(i));
    nor.push(N.getX(i), N.getY(i), N.getZ(i));
    col.push(C ? C.getX(i) * k : k, C ? C.getY(i) * k : k, C ? C.getZ(i) * k : k);
  };
  for (let t = 0; t < n; t++) put(I ? I[t] : t);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), A2 = new THREE.Vector3(), B2 = new THREE.Vector3(), f = new THREE.Vector3(), e1 = new THREE.Vector3();
  for (const { a, b, n: c } of edges.values()) {
    if (c !== 1) continue;
    A.fromBufferAttribute(P, a), B.fromBufferAttribute(P, b);
    A2.copy(A).addScaledVector(f.fromBufferAttribute(N, a), -depth), B2.copy(B).addScaledVector(f.fromBufferAttribute(N, b), -depth);
    f.subVectors(A2, A).cross(e1.subVectors(B, A)).normalize();
    for (const q of [A, A2, B, B, A2, B2]) pos.push(q.x, q.y, q.z), nor.push(f.x, f.y, f.z);
    const ka = C ? [C.getX(a), C.getY(a), C.getZ(a)] : [1, 1, 1], kb = C ? [C.getX(b), C.getY(b), C.getZ(b)] : [1, 1, 1];
    for (const k of [ka, ka, kb, kb, ka, kb]) col.push(k[0] * dark, k[1] * dark, k[2] * dark);
  }
  const w = new THREE.BufferGeometry();
  w.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  w.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  w.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return w;
}
/**
 * A buckle, `s` units to the metre, facing +z (its long side along y): a frame of four bars round a slot, a prong across,
 * a cam lever hinged at its foot, standing a little proud; the wardrobe's gold or chrome hardware.
 */
function buckle(s, w, h, frameM, leverM = null) {
  const g = new THREE.Group(), b = 0.004 * s, d = 0.005 * s;
  const bar = (sx, sy, x, y, z = d / 2, m = frameM, sz = d) => g.add(mesh(G.box, m, [sx, sy, sz], new THREE.Vector3(x, y, z)));
  bar(w * s, b, 0, (h * s) / 2 - b / 2);
  bar(w * s, b, 0, -(h * s) / 2 + b / 2);
  bar(b, h * s, (w * s) / 2 - b / 2, 0);
  bar(b, h * s, -(w * s) / 2 + b / 2, 0);
  bar(w * s * 0.9, b * 0.7, 0, 0, d * 0.7); // (the prong's bar)
  if (leverM) {
    // the lever: a plate over the frame, tipped up from its hinge at the foot
    const lv = mesh(G.box, leverM, [w * s * 0.86, h * s * 1.1, d * 0.9], new THREE.Vector3(0, (h * s * 1.1) / 2, 0));
    const hinge = new THREE.Group();
    hinge.position.set(0, -(h * s) / 2, d * 1.6);
    hinge.rotation.x = -0.32;
    hinge.add(lv);
    hinge.add(mesh(G.cyl, frameM, [d * 0.7, w * s * 1.04, d * 0.7], new THREE.Vector3(0, 0, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)));
    g.add(hinge);
  }
  return g;
}

// --- the looks ------------------------------------------------------------------------------------------------------------
/** Suits: how thick (m, regular fit), the material, whether the trousers match the jacket, and the colours they force. */
export const SUITS = {
  puffer: { t: 0.04, mat: "puffy", pants: "color2" },
  shell: { t: 0.022, mat: "cloth", pants: "color2" },
  race: { t: 0.01, mat: "hard", pants: "color" },
  onesie: { t: 0.028, mat: "cloth", pants: "color" },
  retro: { t: 0.024, mat: "puffy", pants: "color" },
  dino: { t: 0.032, mat: "cloth", pants: "color" },
  shark: { t: 0.032, mat: "cloth", pants: "color" },
  unicorn: { t: 0.032, mat: "cloth", pants: "color" },
  banana: { t: 0.055, mat: "puffy", pants: "color", force: { color: "#ffe135", color2: "#7a5a1e" } },
  hotdog: { t: 0.035, mat: "cloth", pants: "color", force: { color: "#c2452b", color2: "#e9b46a", trim: "#ffd21f" } },
  tux: { t: 0.016, mat: "cloth", pants: "color", force: { color: "#16131d", color2: "#f4f1ea" } },
  tutu: { t: 0.022, mat: "cloth", pants: "color2" },
};
const FIT = { slim: 0.7, regular: 1, baggy: 1.45 };
/** Hats: a hard helmet or a soft knit one, and its shell's thickness (m). */
export const HATS = {
  classic: { t: 0.045, mat: "hard" },
  race: { t: 0.045, mat: "hard" },
  visor: { t: 0.045, mat: "hard" },
  pom: { t: 0.03, mat: "knit" },
  horns: { t: 0.045, mat: "hard" },
  mohawk: { t: 0.045, mat: "hard" },
  jester: { t: 0.03, mat: "knit" },
  bear: { t: 0.045, mat: "hard" },
  propeller: { t: 0.028, mat: "knit" },
  santa: { t: 0.03, mat: "knit", force: { color: "#d42a2a", color2: "#f6f2ec" } },
};

/**
 * The boots (GEAR.boots), each a ski boot over the foot and up the shin: how far up the shin the cuff comes (its share of
 * the leg over the foot), the straps over the instep (where along the foot: 1 the toe, -1 the heel) and round the cuff (0
 * its foot, 1 its top), a walk-mode switch on the cuff's spine, a rear-entry's lever, laces, the shell's finish.
 * All-mountain is everyone's to start with: a lower, softer cuff, one strap over the instep and one round the cuff.
 */
export const BOOTS = {
  allmtn: { cuff: 0.42, instep: [0.12], ring: [0.55], power: true, walk: true, mat: "satin" },
  freeride: { cuff: 0.56, instep: [0.12], ring: [0.32, 0.7], power: true, walk: true, mat: "satin" },
  race: { cuff: 0.62, instep: [0.18, -0.06], ring: [0.3, 0.68], power: true, mat: "hard" },
  retro: { cuff: 0.5, instep: [], ring: [], rear: true, mat: "hard" },
  soft: { cuff: 0.5, instep: [], ring: [], laces: true, mat: "cloth", soft: true },
};

/**
 * A ski boot over a Sendling's foot (and the bottom of its leg), every part in the leg's own frame (the foot's and the
 * leg's parent): a shell over the foot with a flat sole, a toe lug and a heel lug for the binding to clamp (not on a soft
 * boot), a cuff up the shin with the liner's lip, and the style's straps (BOOTS). Every strap is a band of the shell
 * itself pushed out a few millimetres more, so it lies flush on the boot whatever the foot's shape, and its buckle is a
 * thin plate laid on the strap at the boot's outside. Returns { parts (meshes: the shell, the cuff, then the rest, each
 * with userData.bootPart, and bootFoot on the foot's: the shell and what's on it, the lugs), soleY, toeZ, heelZ, x,
 * z, width, cuffTop, ankle (where it flexes: the top of the foot, mid-shin), style }.
 */
export function skiBoot(foot, leg, { style = "allmtn", shell, accent, trim = null, unit = 1 }) {
  const B = BOOTS[style] ?? BOOTS.allmtn;
  const toLeg = (m) => m.matrix.clone(); // (a mesh's frame to its parent's: the leg's)
  const fb = new THREE.Box3().setFromBufferAttribute(foot.geometry.attributes.position).applyMatrix4(foot.matrix);
  const fc = fb.getCenter(new THREE.Vector3()), fs = fb.getSize(new THREE.Vector3());
  const lb = leg ? new THREE.Box3().setFromBufferAttribute(leg.geometry.attributes.position).applyMatrix4(leg.matrix) : fb.clone();
  const lc = lb.getCenter(new THREE.Vector3()), ls = lb.getSize(new THREE.Vector3());
  const side = Math.sign(foot.parent?.position.x || 1); // the outside of this foot (buckles go there)
  const soleY = fb.min.y - 0.008 / unit, T = 0.03 / unit, FLUSH = 0.004, STRAP = 0.0055; // (a stripe, a strap: this much over the shell)
  const cuffTop = fb.max.y + Math.max(0.06 / unit, (lb.max.y - fb.max.y) * B.cuff);
  const parts = [];
  // (`foot`: it's on the foot, so it turns with the ski at the ankle, ski/gear.js; the rest is on the shin)
  const tag = (o, kind, foot = false) => ((o.userData.bootPart = kind), (o.userData.bootFoot = foot), (o.castShadow = true), parts.push(o), o);
  const dark = rgb("#17151c"), lace = rgb("#f2efe6");
  const shellMat = wearMat(B.mat);
  // the shell over the foot: thin under the sole, which is flat; the sole dark, the toe and heel a darker cap
  const footFrame = toLeg(foot);
  const footF = { avatar: { root: foot }, inNode: () => footFrame };
  const shellThick = (p, n) => (n.y < -0.3 ? 0.022 : 0.03) + 0.008 * smooth(fc.y, fb.max.y, p.y); // (the bottom pushed down past the sole, then flattened onto it)
  const square = (q) => {
    // (the foot's frame is the leg's, here) the round foot squared off into a boot's footprint (a squircle round its
    // middle, the toe box and the heel square), the sole flattened
    const hx = fs.x / 2 + T, hz = fs.z / 2 + T, dx = (q.x - fc.x) / hx, dz = (q.z - fc.z) / hz;
    const r2 = Math.hypot(dx, dz), r4 = Math.sqrt(Math.sqrt(dx ** 4 + dz ** 4));
    if (r4 > 1e-6) {
      const k = 1 + (r2 / r4 - 1) * 0.85;
      q.x = fc.x + dx * k * hx;
      q.z = fc.z + dz * k * hz;
    }
    if (q.y < soleY) q.y = soleY;
  };
  const shellGeo = overSurface(footF, foot, {
    M: footFrame,
    thick: shellThick,
    paint: (p) => (p.y < soleY + 0.03 / unit ? dark : Math.abs(p.z - fc.z) > fs.z * 0.36 ? shade(shell, B.soft ? 0.6 : 0.78) : shell),
    after: square,
  });
  shellGeo.applyMatrix4(footFrame);
  tag(new THREE.Mesh(shellGeo, shellMat), "shell", true);
  // the cuff: a collar up the shin in the second colour, its spine darker (a soft boot's padded)
  const cuffThick = (p) => T + 0.006 * smooth(cuffTop - 0.05 / unit, cuffTop, p.y);
  let cuffGeo = null;
  if (leg) {
    const legFrame = toLeg(leg);
    cuffGeo = overSurface({ avatar: { root: leg }, inNode: () => legFrame }, leg, {
      M: legFrame,
      thick: cuffThick,
      paint: (p) => (p.z < lc.z - ls.z * 0.32 ? shade(accent, B.rear ? 0.45 : 0.7) : accent),
      inside: (p) => p.y < cuffTop,
      snap: (p) => (p.y = cuffTop),
    });
    cuffGeo.applyMatrix4(legFrame);
    tag(new THREE.Mesh(cuffGeo, B.soft ? wearMat("cloth") : shellMat), "cuff");
    // the liner's soft lip just over the top (a soft boot's padded collar, thicker)
    // (lit in the suit's trim, as the rarest wearables' trims are)
    const lip = new THREE.Mesh(G.ring, wearMat("neon", `#${new THREE.Color(...(trim ?? accent)).getHexString()}`));
    lip.scale.set(ls.x / 2 + T * 0.9, ls.z / 2 + T * 0.9, (B.soft ? 0.2 : 0.12) / unit);
    lip.rotation.x = Math.PI / 2;
    lip.position.set(lc.x, cuffTop + 0.006 / unit, lc.z);
    tag(lip, "lip");
  }
  // what's laid on the shell and the cuff (straps, the side stripes, laces): bands of their own surfaces, FLUSH over them
  // (a strap stands a little prouder than a stripe or a lace, and has walls down to the boot: a real band of webbing)
  const on = (geo, planes, color, kind, mat = wearMat("hard")) => {
    const strap = kind === "strap", g = bandOf(geo, planes, (strap ? STRAP : FLUSH) / unit, color);
    return g ? tag(new THREE.Mesh(strap ? walled(g, (STRAP - 0.001) / unit, 0.6) : g, mat), kind, geo === shellGeo) : null;
  };
  /**
   * A ski boot's buckle in three parts over its plate (`at`, the plate's point and normal, `along` its long side): the cam
   * lever hinged at one end and tipped up off the strap, the wire bail from its hinge to the ladder, and the ladder's rungs.
   */
  const hardware = (at, along, foot, gold) => {
    const n = at.n, a = (along ?? new THREE.Vector3().crossVectors(UP, n)).clone().addScaledVector(n, -(along ?? new THREE.Vector3().crossVectors(UP, n)).dot(n)).normalize();
    const q = upTo(n, a);
    const lever = new THREE.Mesh(G.box, gold ? wearMat("gold") : wearMat("gloss", `#${new THREE.Color(...accent).getHexString()}`));
    lever.scale.set(0.019 / unit, 0.006 / unit, 0.04 / unit);
    lever.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.26));
    lever.position.copy(at.p).addScaledVector(n, 0.0085 / unit).addScaledVector(a, 0.006 / unit);
    tag(lever, "buckleLever", foot);
    const hinge = new THREE.Mesh(G.cyl, wearMat("chrome"));
    hinge.scale.set(0.0035 / unit, 0.02 / unit, 0.0035 / unit);
    hinge.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
    hinge.position.copy(at.p).addScaledVector(n, 0.006 / unit).addScaledVector(a, -0.011 / unit);
    tag(hinge, "buckleHinge", foot);
    const bail = new THREE.Mesh(G.ring, wearMat("chrome"));
    bail.scale.set(0.009 / unit, 0.014 / unit, 0.02 / unit);
    bail.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - 0.2));
    bail.position.copy(at.p).addScaledVector(n, 0.005 / unit).addScaledVector(a, -0.022 / unit);
    tag(bail, "buckleBail", foot);
    for (let r = 0; r < 3; r++) {
      const rung = new THREE.Mesh(G.box, wearMat("chrome"));
      rung.scale.set(0.014 / unit, 0.003 / unit, 0.003 / unit);
      rung.quaternion.copy(q);
      rung.position.copy(at.p).addScaledVector(n, (STRAP + 0.0015) / unit).addScaledVector(a, -(0.032 + r * 0.007) / unit);
      tag(rung, "buckleRung", foot);
    }
  };
  /** A thin plate laid on the boot at a point of a strap's (`sink`: how far that is over the boot) or the cuff's own. */
  const plate = (at, along, [w, l, t], hex, kind, sink = 0, foot = false) => {
    const o = new THREE.Mesh(G.box, hex === "accent" ? wearMat("gloss", `#${new THREE.Color(...accent).getHexString()}`) : hex === "gold" ? wearMat("gold") : wearMat("chrome"));
    o.scale.set(w / unit, t / unit, l / unit);
    o.quaternion.copy(upTo(at.n, along ?? new THREE.Vector3().crossVectors(UP, at.n).normalize()));
    o.position.copy(at.p).addScaledVector(at.n, (t / 2 - sink) / unit);
    return tag(o, kind, foot);
  };
  const UP = new THREE.Vector3(0, 1, 0);
  // a stripe down each side of the shell in the second colour (not on a soft boot)
  const sy = [fc.y - fs.y * 0.07, fc.y + fs.y * 0.03];
  if (!B.soft) for (const sd of [-1, 1]) on(shellGeo, [["y", sy[0], 1], ["y", sy[1], -1], ["x", fc.x + sd * fs.x * 0.3, sd], ["z", fc.z - fs.z * 0.3, 1], ["z", fc.z + fs.z * 0.3, -1]], accent, "stripe", wearMat("neon", `#${new THREE.Color(...accent).getHexString()}`));
  // the straps over the instep: a band of the shell across the foot's top, from one side's middle to the other's, in the
  // cuff's colour (the cuff's straps in the shell's: two-tone, so each shows), its buckle on the outside
  for (const k of B.instep) {
    const z = fc.z + (fs.z / 2) * k, hw = 0.011 / unit;
    const s = on(shellGeo, [["z", z - hw, 1], ["z", z + hw, -1], ["y", fc.y - fs.y * 0.05, 1]], shade(accent, 0.92), "strap");
    const at = s && furthest(s.geometry, (p) => side * (p.x - fc.x) + (p.y - fc.y) * 0.6);
    if (at) plate(at, UP, [0.02, 0.024, 0.004], "#c9ced8", "buckle", STRAP, true), hardware(at, UP, true, false);
  }
  if (cuffGeo) {
    // the straps round the cuff, and the power strap round its top (dark), each buckled on the outside
    const rings = B.ring.map((k) => [fb.max.y + (cuffTop - fb.max.y) * k, 0.01 / unit, shade(shell, 0.92)]);
    if (B.power) rings.push([cuffTop - 0.022 / unit, 0.013 / unit, dark]);
    rings.forEach(([y, hw, c], i) => {
      const s = on(cuffGeo, [["y", y - hw, 1], ["y", y + hw, -1]], c, "strap");
      const at = s && furthest(s.geometry, (p) => side * (p.x - lc.x) + (p.z - lc.z) * 0.5);
      // (the top strap's buckle gold, with a gem set in it: the cosmic tier's mark on the boot)
      const top = i === rings.length - 1;
      if (at) plate(at, null, top ? [0.024, 0.028, 0.005] : [0.02, 0.024, 0.004], top ? "gold" : "#c9ced8", "buckle", STRAP), hardware(at, null, false, top);
      if (at && top) {
        const gem = new THREE.Mesh(G.gem, wearMat("gem", `#${new THREE.Color(...accent).getHexString()}`));
        gem.scale.set(0.011 / unit, 0.011 / unit, 0.007 / unit);
        gem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), at.n);
        gem.position.copy(at.p).addScaledVector(at.n, 0.016 / unit);
        tag(gem, "gem");
      }
    });
    // the walk-mode switch on the cuff's spine (halfway up), or a rear-entry's big lever on the back (two-thirds up)
    const back = (yk, hw) => {
      const y = fb.max.y + (cuffTop - fb.max.y) * yk;
      const band = bandOf(cuffGeo, [["y", y - hw, 1], ["y", y + hw, -1]], 0, dark);
      return band && furthest(band, (p) => -(p.z - lc.z) - Math.abs(p.x - lc.x) * 2);
    };
    if (B.walk) {
      const at = back(0.5, 0.012 / unit);
      if (at) plate(at, UP, [0.016, 0.03, 0.004], "accent", "switch");
    }
    if (B.rear) {
      const at = back(0.55, 0.02 / unit);
      if (at) plate(at, UP, [0.036, 0.05, 0.005], "accent", "lever");
    }
  }
  if (cuffGeo) {
    // the cuff's hinge at the ankle either side: a chrome rivet with a dark washer; the liner's tongue up out of the front
    for (const sd of [-1, 1]) {
      const n = new THREE.Vector3(sd, 0, 0), p = new THREE.Vector3(lc.x + sd * (Math.max(ls.x, fs.x * 0.8) / 2 + T * 0.95), fb.max.y + 0.006 / unit, lc.z - ls.z * 0.06);
      tag(mesh(G.disc, wearMat("solid", "#17151c"), [0.016 / unit, 0.004 / unit, 0.016 / unit], p, upTo(n)), "rivet");
      tag(mesh(G.ball, wearMat("chrome"), [0.009 / unit, 0.005 / unit, 0.009 / unit], p.clone().addScaledVector(n, 0.003 / unit), upTo(n)), "rivet");
    }
    const tongue = mesh(G.ball, wearMat("solid", `#${new THREE.Color(...shade(accent, 0.55)).getHexString()}`), [ls.x * 0.32, 0.03 / unit, 0.022 / unit], new THREE.Vector3(lc.x, cuffTop + 0.012 / unit, lc.z + ls.z / 2 + T * 0.55));
    tag(tongue, "tongue");
  }
  // a soft boot's laces: white strips across the instep and up the front of the cuff
  if (B.laces) {
    for (let i = 0; i < 4; i++) {
      const z = fc.z - fs.z * 0.02 + fs.z * 0.09 * i, hw = 0.004 / unit;
      on(shellGeo, [["z", z - hw, 1], ["z", z + hw, -1], ["x", fc.x - fs.x * 0.17, 1], ["x", fc.x + fs.x * 0.17, -1], ["y", fc.y + fs.y * 0.1, 1]], lace, "lace");
    }
    if (cuffGeo)
      for (const k of [0.25, 0.5, 0.75]) {
        const y = fb.max.y + (cuffTop - fb.max.y) * k, hw = 0.004 / unit;
        on(cuffGeo, [["y", y - hw, 1], ["y", y + hw, -1], ["x", lc.x - ls.x * 0.17, 1], ["x", lc.x + ls.x * 0.17, -1], ["z", lc.z + ls.z * 0.1, 1]], lace, "lace");
      }
  }
  // the lugs the binding clamps: square blocks at the toe and the heel, on the sole (a soft boot has none)
  if (!B.soft) {
    const lugM = wearMat("solid", "#26232d");
    for (const [z, d] of [[fb.max.z + 0.012 / unit, 1], [fb.min.z - 0.012 / unit, -1]]) {
      const lug = new THREE.Mesh(G.box, lugM);
      lug.scale.set(fs.x * 0.42, 0.045 / unit, 0.05 / unit);
      lug.position.set(fc.x, soleY + 0.0225 / unit, z - (d * 0.02) / unit);
      tag(lug, "lug", true);
    }
  }
  return { parts, soleY, toeZ: fb.max.z + 0.03 / unit, heelZ: fb.min.z - 0.03 / unit, x: fc.x, z: fc.z, width: fs.x + 2 * T, cuffTop, ankle: new THREE.Vector3(lc.x, fb.max.y, lc.z), style: BOOTS[style] ? style : "allmtn" };
}

/**
 * The band of a surface between planes (each [axis, value, side]: kept where (p[axis] − value) · side ≥ 0), pushed `push`
 * out along its own normals: a strap, a stripe or a lace laid on a boot, flush with it whatever its mesh's density (its
 * triangles cut at the planes, not kept or dropped whole), in one colour. null when nothing's between them.
 */
export function bandOf(geo, planes, push, color) {
  const P = geo.attributes.position, N = geo.attributes.normal, I = geo.index?.array ?? null, n = I ? I.length : P.count;
  const pos = [], nor = [];
  const vtx = (i) => ({ p: new THREE.Vector3().fromBufferAttribute(P, i), n: new THREE.Vector3().fromBufferAttribute(N, i) });
  for (let t = 0; t < n; t += 3) {
    let poly = [0, 1, 2].map((k) => vtx(I ? I[t + k] : t + k));
    for (const [ax, v, sd] of planes) {
      const cut = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length], da = (a.p[ax] - v) * sd, db = (b.p[ax] - v) * sd;
        if (da >= 0) cut.push(a);
        if (da >= 0 !== db >= 0) {
          const f = da / (da - db);
          cut.push({ p: a.p.clone().lerp(b.p, f), n: a.n.clone().lerp(b.n, f) });
        }
      }
      poly = cut;
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    for (let k = 1; k < poly.length - 1; k++)
      for (const q of [poly[0], poly[k], poly[k + 1]]) {
        const m = q.n.clone().normalize();
        pos.push(q.p.x + m.x * push, q.p.y + m.y * push, q.p.z + m.z * push);
        nor.push(m.x, m.y, m.z);
      }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  const col = new Float32Array(pos.length);
  for (let i = 0; i < col.length; i += 3) col.set(color, i);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
/** The vertex of a geometry (one its triangles use) furthest along `score`, with its normal: { p, n }, or null. */
function furthest(geo, score) {
  const P = geo.attributes.position, N = geo.attributes.normal, I = geo.index?.array ?? null, v = new THREE.Vector3();
  let best = -Infinity, at = -1;
  for (let k = 0, n = I ? I.length : P.count; k < n; k++) {
    const i = I ? I[k] : k, s = score(v.fromBufferAttribute(P, i));
    if (s > best) (best = s), (at = i);
  }
  return at < 0 ? null : { p: new THREE.Vector3().fromBufferAttribute(P, at), n: new THREE.Vector3().fromBufferAttribute(N, at).normalize() };
}

/** Everything worn: the shells (each with the node it hangs on) and the trimmings in the body's frame. */
export function dressUp(F, gear) {
  for (const steps = dressing(F, gear); ; ) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
/** The same a piece at a time (yields between them). */
export function* dressing(F, gear) {
  const out = { meshes: [], deco: new THREE.Group(), spin: null, crestDown: false };
  out.deco.name = "skiWear";
  const add = (geo, m, parent) => {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = true;
    o.userData.skiWear = true;
    out.meshes.push([o, parent]);
    return o;
  };
  const S = SUITS[gear.suit.style] ?? SUITS.puffer, fk = FIT[gear.suit.fit] ?? 1;
  const su = { ...gear.suit, ...(S.force ?? {}) };
  const C1 = rgb(su.color), C2 = rgb(su.color2), CT = rgb(su.trim);
  const style = gear.suit.style, unit = F.unit;
  const thAt = (p) => Math.atan2(p.x - F.cx, p.z - F.cz);
  const yn = (p) => (p.y - F.y0) / F.H;
  const T = S.t * fk;
  // --- the suit's body ---------------------------------------------------------------------------------------------------
  // A real ski jacket (the puffer, the shell, the race suit, the one-piece, the 80s suit; the tux and tutu over one): the
  // body from the hem up to a stand-up collar that scoops under the face at the front and comes up round the back of the
  // neck, as the wardrobe's jackets sit (t_body.py garment: a clean band of the hull, trimmed top and bottom); the head
  // bare for the helmet. The costumes (dino, shark, unicorn, banana, hot dog) are hooded onesies: everything but the face.
  const HOOD = ["dino", "shark", "unicorn", "banana", "hotdog"].includes(style);
  const HEM = 0.05; // (a jacket's hem: just over the legs, its trim round it; the pants on the legs)
  // the collar's line: under the face at every angle (its lowest point there, less a few centimetres), never over the
  // back of the neck, smoothed so it runs in one clean curve
  const NC = 96, collarTbl = new Float32Array(NC), neckY = F.y0 + F.H * 0.45, CM = 0.05 / unit;
  for (let i = 0; i < NC; i++) {
    const th = (i / NC) * TAU - Math.PI;
    let y = neckY;
    for (let k = 0; k <= 48; k++) {
      const yy = F.y0 + ((neckY + CM - F.y0) * k) / 48;
      if (F.open(th, yy)) { y = Math.min(y, yy - CM); break; }
    }
    collarTbl[i] = Math.max(F.y0 + F.H * 0.07, y);
  }
  {
    // (a few angles either way: the collar keeps clear of the face's edge rather than tracing it)
    const was = collarTbl.slice();
    for (let i = 0; i < NC; i++) for (let k = -6; k <= 6; k++) collarTbl[i] = Math.min(collarTbl[i], was[(i + k + NC) % NC]);
  }
  for (let pass = 0; pass < 10; pass++) {
    const was = collarTbl.slice();
    for (let i = 0; i < NC; i++) collarTbl[i] = Math.min(was[i], (was[(i + NC - 1) % NC] + 2 * was[i] + was[(i + 1) % NC]) / 4);
  }
  const collarAt = (th) => {
    const f = ((((th + Math.PI) / TAU) * NC) % NC + NC) % NC, i = Math.floor(f), a = f - i;
    return collarTbl[i] * (1 - a) + collarTbl[(i + 1) % NC] * a;
  };
  out.collarAt = HOOD ? null : collarAt;
  const COLLAR = 0.07 / unit; // the collar's height: it stands a little proud of the jacket
  const collarBoost = (p) => (HOOD ? 0 : 0.014 * fk * (1 - smooth(COLLAR * 0.6, COLLAR, collarAt(thAt(p)) - p.y)));
  // a puffer's baffles: stitched lines round it every 11 cm, the down puffed between
  const baffles = style === "puffer" || style === "retro";
  const quilt = (p) => (baffles ? 0.026 * fk * Math.pow(Math.abs(Math.sin((Math.PI * (p.y - F.y0) * unit) / 0.11)), 0.6) : 0);
  const bulge = (p) => (style === "banana" ? 0.04 * Math.sin(Math.PI * clamp(yn(p), 0, 1)) : 0);
  // the Sendling's own waist band (its crest's primitive, Tint_Accent) stands out of the body: a thin suit (a shell, a race
  // suit) goes out over it there, easing back over a few centimetres, so it never shows through
  let band = null;
  if (F.crest) {
    const pos = F.crest.geometry.attributes.position, M = F.inNode(F.crest), v = new THREE.Vector3(), q = new THREE.Vector3();
    let b0 = Infinity, b1 = -Infinity, most = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(M);
      if (v.y > F.y0 + F.H * 0.75) continue; // (the crest on top: a helmet tucks that)
      F.P(Math.atan2(v.x - F.cx, v.z - F.cz), v.y, q);
      const d = Math.hypot(v.x - F.cx, v.z - F.cz) - Math.hypot(q.x - F.cx, q.z - F.cz);
      if (d <= 0) continue;
      (b0 = Math.min(b0, v.y)), (b1 = Math.max(b1, v.y)), (most = Math.max(most, d * unit));
    }
    if (most > 0) band = { y0: b0, y1: b1, t: most + 0.008 };
  }
  const overBand = (p) => (band ? band.t * (1 - smooth(0.015 / unit, 0.055 / unit, Math.max(band.y0 - p.y, p.y - band.y1))) : 0);
  const bodyThick = (p) => Math.max(T + quilt(p) + bulge(p), overBand(p)) + collarBoost(p);
  const yokeY = F.y0 + F.H * 0.3; // a shell's shoulder yoke: the jacket's top in the second colour
  const bodyPaint = (p, n) => {
    const th = thAt(p), u = yn(p), front = Math.cos(th);
    const nearOpen = Math.abs(Math.abs(wrapA(th)) - F.openAt(p.y)) < 0.18 && p.y > F.yA && p.y < F.yB;
    const inCollar = !HOOD && collarAt(th) - p.y < COLLAR * 0.8;
    switch (style) {
      case "puffer": return inCollar ? shade(C1, 0.8) : shade(C1, 0.8 + 0.2 * Math.pow(Math.abs(Math.sin((Math.PI * (p.y - F.y0) * unit) / 0.11)), 0.6));
      // (the colour blocks are panels of their own laid over the jacket, with real depth: see "the panels" below)
      case "shell": return inCollar ? C2 : C1;
      case "race": return inCollar ? C2 : C1;
      case "onesie": return inCollar ? C2 : C1;
      case "retro": return inCollar ? CT : C1;
      case "dino": return front > 0.55 && u < 0.45 ? C2 : C1; // the belly
      case "shark": return front > 0.3 && u < 0.5 ? [0.95, 0.95, 0.97] : C1;
      case "unicorn": return C1;
      case "banana": return u > 0.93 || u < 0.05 ? C2 : u > 0.82 ? mixC(C1, [0.55, 0.8, 0.2], (u - 0.82) / 0.11) : shade(C1, 0.92 + 0.08 * Math.cos(th * 5));
      case "hotdog": return C1;
      case "tux": return front > 0.7 && !nearOpen ? C2 : C1; // the shirt front under the chin
      case "tutu": return inCollar ? C2 : C1;
      default: return C1;
    }
  };
  // (under a hat a hood stops just inside its rim, so neither shows through the other)
  const hatOn = Boolean(HATS[gear.helmet.style]), hatRim = (th) => F.rim(th) - (HATS[gear.helmet.style]?.mat === "knit" ? 0.02 / unit : 0) + 0.015 / unit;
  const bodyGeo = overSurface(F, F.body, {
    thick: bodyThick,
    paint: bodyPaint,
    sub: 1,
    inside: HOOD ? (p) => !F.open(thAt(p), p.y) && (!hatOn || p.y < hatRim(thAt(p))) : (p) => p.y < collarAt(thAt(p)) && !F.open(thAt(p), p.y),
    snap: (p) => {
      // a corner in the face's opening goes round to its edge; one up under a hat (or over a jacket's collar) comes down
      let th = thAt(p), y = p.y;
      if (HOOD && hatOn && y >= hatRim(th)) y = hatRim(th);
      if (!HOOD && y >= collarAt(th)) y = collarAt(th);
      const o = F.openAt(y);
      if (Math.abs(wrapA(th)) < o) th = Math.sign(wrapA(th) || 1) * o;
      F.P(th, y, p);
    },
    snapNormal: HOOD ? null : (p) => F.N(thAt(p), p.y),
  });
  add(bodyGeo, wearMat(S.mat), F.body);
  yield;
  // --- the panels: what a real jacket has sewn on, each a layer of its own with walls down to the jacket -------------------
  const trimM = wearMat("neon", su.trim);
  const bodyPer = (() => {
    const ws = new THREE.Vector3(), rs = new THREE.Vector3();
    F.body.getWorldScale(ws), F.avatar.root.getWorldScale(rs);
    return (rs.x || 1) / (ws.x || 1);
  })();
  const outOfFace = (p) => {
    // (a corner in the face's opening goes round to its edge, one over the collar down to it)
    let th = thAt(p), y = p.y;
    if (!HOOD) y = Math.min(y, collarAt(th) - 0.006 / unit);
    const o = F.openAt(y);
    if (Math.abs(wrapA(th)) < o) th = Math.sign(wrapA(th) || 1) * o;
    F.P(th, y, p);
  };
  const jacket = (th, y) => !F.open(th, y) && (HOOD || y < collarAt(th) - 0.006 / unit) && y > F.y0 + F.H * HEM;
  /** A panel over the jacket where inside(th, y), its corners outside moved by onto(th, y) → [th, y], `extra` m proud. */
  const panel = ({ inside, onto, extra, paint, mat = S.mat }) => {
    const g = overSurface(F, F.body, {
      thick: (p) => bodyThick(p) + extra,
      paint,
      sub: 1,
      inside: (p) => jacket(thAt(p), p.y) && inside(thAt(p), p.y),
      snap: (p) => {
        const [th, y] = onto(thAt(p), p.y);
        F.P(th, Math.max(y, F.y0 + F.H * HEM), p);
        outOfFace(p);
      },
      snapNormal: (p) => F.N(thAt(p), p.y),
    });
    if (!g.index.count) return null;
    return add(walled(g, (extra + 0.002) * bodyPer), wearMat(mat), F.body);
  };
  /** A neon (or other) piping along a line of the jacket, sampled as th(k), y(k) for k in 0..1, kept where the jacket is. */
  const piping = (thF, yF, off, r, m, steps = 48) => {
    let run = [];
    const flush = () => {
      if (run.length > 3) out.deco.add(tube(run, r / unit, m));
      run = [];
    };
    for (let i = 0; i <= steps; i++) {
      const k = i / steps, th = thF(k), y = yF(k);
      if (jacket(th, y)) run.push(F.Q(th, y, off({ y, th })));
      else flush();
    }
    flush();
  };
  const surf = ({ y, th }) => T + quilt({ y }) + collarBoost({ x: F.cx + Math.sin(th), y, z: F.cz + Math.cos(th) });
  if (style === "shell") {
    // a hardshell's shoulder yoke: a panel in the second colour, cut lower at the front, piped along its seam
    const seam = (th) => yokeY - 0.08 * F.H * Math.max(0, Math.cos(th));
    panel({ inside: (th, y) => y > seam(th), onto: (th, y) => [th, Math.max(y, seam(th))], extra: 0.01, paint: () => C2 });
    piping((k) => (k - 0.5) * TAU, (k) => seam((k - 0.5) * TAU), (q) => surf(q) + 0.01, 0.007, trimM, 96);
  }
  if (style === "race") {
    // a speed suit's sweep: a panel from the hip up over the shoulder in the second colour, lit along both its edges
    const a = Math.asin(0.62), ph = (th, y) => th + yn({ y }) * 7.5 - 1.2;
    const inB = (th, y) => Math.sin(ph(th, y)) > 0.62;
    const onto = (th, y) => {
      const f = ((ph(th, y) % TAU) + TAU) % TAU;
      // (to whichever edge is nearer, round the circle)
      const dA = wrapA(a - f), dB = wrapA(Math.PI - a - f);
      return [th + (Math.abs(dA) < Math.abs(dB) ? dA : dB), y];
    };
    panel({ inside: inB, onto, extra: 0.008, paint: () => C2, mat: "hard" });
    for (const c of [a, Math.PI - a])
      for (let kk = -2; kk <= 2; kk++) {
        const u0 = HEM, u1 = 0.62;
        piping((k) => c + 1.2 - (u0 + (u1 - u0) * k) * 7.5 + kk * TAU, (k) => F.y0 + F.H * (u0 + (u1 - u0) * k), (q) => surf(q) + 0.008, 0.006, trimM, 64);
      }
  }
  if (style === "retro") {
    // an 80s one-piece's chevron: a raised yoke from the chevron's point up, banded in the second colour and the trim, a
    // lit line along each band's edge
    const cOf = (th, y) => yn({ y }) + 0.256 * Math.abs(Math.sin(th / 2));
    const yAt = (th, c) => F.y0 + F.H * (c - 0.256 * Math.abs(Math.sin(th / 2)));
    panel({
      inside: (th, y) => cOf(th, y) > 0.3,
      onto: (th, y) => [th, Math.max(y, yAt(th, 0.3))],
      extra: 0.01,
      paint: (p) => {
        const c = cOf(thAt(p), p.y);
        return c > 0.44 ? C2 : c > 0.36 ? CT : C2;
      },
    });
    for (const c of [0.3, 0.36, 0.44]) piping((k) => (k - 0.5) * TAU, (k) => yAt((k - 0.5) * TAU, c), (q) => surf(q) + 0.01, c === 0.3 ? 0.008 : 0.005, trimM, 96);
  }
  yield;
  if (style === "onesie") {
    // a real belt round the waist: a band of the second colour standing proud, piped both edges, a gold buckle either side of
    // the face with a gem
    const yb = F.y0 + F.H * 0.2, hw = F.H * 0.032;
    panel({ inside: (th, y) => Math.abs(y - yb) < hw, onto: (th, y) => [th, clamp(y, yb - hw, yb + hw)], extra: 0.014, paint: () => shade(C2, 0.9), mat: "gloss" === S.mat ? "gloss" : "satin" });
    for (const e of [-1, 1]) piping((k) => (k - 0.5) * TAU, () => yb + e * hw, (q) => surf(q) + 0.014, 0.005, trimM, 96);
    for (const sx of [-1, 1]) {
      const th = sx * (F.openAt(yb) + 0.16), n = F.N(th, yb), p = F.Q(th, yb, T + 0.016);
      const bk = buckle(1 / unit, 0.05, 0.05, wearMat("gold"));
      bk.position.copy(p);
      bk.quaternion.setFromUnitVectors(Z0, n);
      out.deco.add(bk);
      out.deco.add(mesh(G.gem, wearMat("gem", su.trim), [0.012 / unit, 0.012 / unit, 0.008 / unit], p.clone().addScaledVector(n, 0.01 / unit), new THREE.Quaternion().setFromUnitVectors(Z0, n)));
    }
  }
  yield;
  if (["puffer", "shell", "race", "onesie", "retro"].includes(style)) {
    // hand-warmer pockets low on each side, under the arms: a patch sewn on, a flap over its top in the second colour, a
    // lit zip along the flap's foot with a gold pull, and a drawcord's toggle hanging from the hem below
    for (const sx of [-1, 1]) {
      const a0 = 1.0, a1 = 1.46, p0 = F.y0 + F.H * 0.075, p1 = F.y0 + F.H * 0.17, f0 = p1 - F.H * 0.035;
      const rect = (y0, y1) => ({
        inside: (th, y) => sx * th > a0 && sx * th < a1 && y > y0 && y < y1,
        onto: (th, y) => [sx * clamp(sx * th, a0, a1), clamp(y, y0, y1)],
      });
      panel({ ...rect(p0, p1), extra: 0.009, paint: () => shade(C1, 0.94) });
      panel({ ...rect(f0, p1 + F.H * 0.006), extra: 0.017, paint: () => C2 });
      for (const [y, off] of [[f0, 0.017], [p0, 0.009]]) piping((k) => sx * (a0 + 0.03 + (a1 - a0 - 0.06) * k), () => y, (q) => surf(q) + off, y === f0 ? 0.006 : 0.004, y === f0 ? trimM : wearMat("gloss", su.trim), 12);
      const pt = F.Q(sx * (a1 - 0.05), f0 - F.H * 0.012, T + quilt({ y: f0 }) + 0.022), n = F.N(sx * (a1 - 0.05), f0);
      out.deco.add(mesh(G.box, wearMat("gold"), [0.014 / unit, 0.03 / unit, 0.007 / unit], pt, new THREE.Quaternion().setFromUnitVectors(Z0, n)));
      // the hem's drawcord coming out at the side, and its toggle
      const th = sx * 1.75, yh = F.y0 + F.H * HEM, c0 = F.Q(th, yh, T + 0.012), c1 = F.Q(th + sx * 0.04, yh - 0.05 / unit, T + 0.03);
      out.deco.add(tube([c0, c0.clone().lerp(c1, 0.5).add(new THREE.Vector3(0, 0, 0)), c1], 0.0035 / unit, wearMat("gloss", su.trim)));
      out.deco.add(mesh(G.cyl, wearMat("gold"), [0.011 / unit, 0.026 / unit, 0.011 / unit], c1));
      out.deco.add(mesh(G.ball, wearMat("neon", su.trim), 0.007 / unit, c1.clone().add(new THREE.Vector3(0, -0.016 / unit, 0))));
    }
  }
  // the trim: a jacket's collar rolled in its trim colour, glossy as the wardrobe's trims are; a hood's edge round the face
  const piped = !HOOD, PIPE = 0.022 / unit;
  const rimPts = [];
  if (HOOD) {
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      const y = F.yA + ((F.yB - F.yA) * i) / steps;
      rimPts.push(F.Q(F.openAt(y), y, T * 0.8));
    }
    for (let i = steps - 1; i > 0; i--) {
      const y = F.yA + ((F.yB - F.yA) * i) / steps;
      rimPts.push(F.Q(-F.openAt(y), y, T * 0.8));
    }
    const furry = style === "dino" || style === "unicorn";
    const rimM = furry ? wearMat("fur", su.color2) : style === "shark" ? wearMat("solid", su.color) : wearMat("neon", su.trim);
    out.deco.add(tube(rimPts, (furry ? 0.04 : 0.024) / unit, rimM, true));
  } else {
    // (the collar's roll in the jacket's own fabric: its second colour on a colour-blocked jacket, never a line round the face)
    const ring = loop(F, (th) => collarAt(th) + 0.004 / unit, T + 0.014 * fk + 0.004, 96);
    for (const q of ring) rimPts.push(q);
    const collarHex = ["shell", "race", "tutu"].includes(style) ? su.color2 : style === "retro" ? su.trim : "#" + new THREE.Color(su.color).multiplyScalar(0.78).getHexString();
    // a stand-up collar: a fat roll in the jacket's own colour, piped in neon along its top as the wardrobe's 'high' collars are
    out.deco.add(tube(ring, PIPE * 1.5, wearMat("gloss", collarHex), true, 192));
    out.deco.add(tube(loop(F, (th) => collarAt(th) + PIPE * 1.35, T + 0.014 * fk + 0.004, 96), PIPE * 0.55, trimM, true, 192));
  }
  // a jacket's hem: its trim round the bottom, just over the legs (a one-piece's too, where the legs come out)
  if (piped) out.deco.add(tube(loop(F, () => F.y0 + F.H * HEM, T + 0.004), PIPE * 1.05, style === "race" ? wearMat("neon", su.color2) : trimM, true));
  // the zip: from the collar down the front to the hem (and its pull), chest pockets' zips, a ski pass on the left side
  yield;
  if (!["banana", "hotdog", "tux", "shark", "dino", "unicorn"].includes(style)) {
    const zip = [], zTop = HOOD ? F.yA : collarAt(0) + 0.004 / unit;
    for (let y = zTop; y > F.y0 + F.H * (HEM + 0.01); y -= F.H * 0.02) zip.push(F.Q(0, y, T + (baffles ? 0.018 * fk : 0) + collarBoost({ x: F.cx, y, z: F.cz + 1 }) + 0.006));
    if (zip.length > 2) {
      // a chrome zip down the front, a neon placket either side of it, a gold pull with a gem set in it
      out.deco.add(tube(zip, 0.009 / unit, wearMat("chrome")));
      for (const sx of [-1, 1]) out.deco.add(tube(zip.map((q) => q.clone().add(new THREE.Vector3((sx * 0.018) / unit, 0, -0.004 / unit))), 0.0055 / unit, trimM));
      out.deco.add(mesh(G.box, wearMat("gold"), [0.02 / unit, 0.044 / unit, 0.01 / unit], zip[1].clone().add(new THREE.Vector3(0, -0.012 / unit, 0.006 / unit))));
      out.deco.add(mesh(G.gem, wearMat("gem", su.trim), [0.011 / unit, 0.014 / unit, 0.007 / unit], zip[1].clone().add(new THREE.Vector3(0, -0.016 / unit, 0.013 / unit))));
    }
    // two zipped chest pockets either side (out past the face, where the jacket is), angled as a ski jacket's are
    for (const sx of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const th = sx * (1.25 + 0.3 * (k / 8)), y = F.y0 + F.H * (0.34 - 0.09 * (k / 8));
        if (y < collarAt(th) - 0.02 / unit && !F.open(th, y)) pts.push(F.Q(th, y, T + quilt({ y }) + 0.004));
      }
      if (pts.length > 3) {
        out.deco.add(tube(pts, 0.007 / unit, trimM));
        out.deco.add(mesh(G.box, wearMat("gold"), [0.014 / unit, 0.028 / unit, 0.008 / unit], pts.at(-1)));
      }
    }
    // the lift pass on its clip, on the left hip
    const th = -1.4, y = F.y0 + F.H * 0.2, n = F.N(th, y);
    const pass = mesh(G.box, wearMat("solid", "#f4f1ea"), [0.08 / unit, 0.055 / unit, 0.004 / unit], F.Q(th, y, T + quilt({ y }) + 0.008), upTo(new THREE.Vector3(0, 0, 1)));
    pass.lookAt(pass.position.clone().add(n));
    out.deco.add(pass);
    out.deco.add(mesh(G.box, wearMat("solid", "#ff2bd6"), [0.08 / unit, 0.012 / unit, 0.005 / unit], F.Q(th, y + 0.018 / unit, T + quilt({ y: y + 0.018 / unit }) + 0.01), pass.quaternion));
  }
  yield;
  if (["shell", "puffer", "onesie"].includes(style)) {
    // the hood, rolled down and lying on the collar at the back as a real ski jacket's does: a fat roll of the jacket's
    // fabric, fullest at the middle of the back and tapering toward the shoulders, piped along its edge
    const n = 15, hoodHex = style === "shell" ? su.color2 : su.color, edge = [];
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), th = Math.PI + (k - 0.5) * 2.3, full = Math.sin(k * Math.PI);
      const y = collarAt(th) + (PIPE * 1.2 + 0.03 * full) / unit, r = (0.022 + 0.034 * full) / unit;
      const p = F.Q(th, y, T + 0.02 * fk + 0.03 * full);
      const t = F.Q(th + 0.05, y, T + 0.02 * fk + 0.03 * full).sub(F.Q(th - 0.05, y, T + 0.02 * fk + 0.03 * full)).normalize();
      out.deco.add(mesh(G.ball, wearMat("puffy" === S.mat ? "gloss" : "solid", hoodHex), [r * 1.15, r, r * 1.9], p, new THREE.Quaternion().setFromUnitVectors(Z0, t)));
      edge.push(F.Q(th, y + r * 0.85, T + 0.02 * fk + 0.03 * full));
    }
    out.deco.add(tube(edge, 0.008 / unit, trimM));
  }
  // --- the cosmic tier's marks (the wardrobe's rarest pieces: a gem-set badge, and stars orbiting the feet) --------------
  const Z = new THREE.Vector3(0, 0, 1);
  if (!HOOD && style !== "tux") {
    // the back badge, where a third-person camera sees it: a holo disc in the second colour, a neon star on it, a gem
    const y = (F.y0 + F.H * HEM + collarAt(Math.PI)) / 2, n = F.N(Math.PI, y), o = T + quilt({ y }) + 0.004;
    const p = F.Q(Math.PI, y, o), qz = new THREE.Quaternion().setFromUnitVectors(Z, n);
    out.deco.add(mesh(G.disc, wearMat("gloss", su.color2), [0.085 / unit, 0.016 / unit, 0.085 / unit], p.clone().addScaledVector(n, 0.006 / unit), upTo(n)));
    out.deco.add(mesh(G.ring, wearMat("neon", su.trim), [0.085 / unit, 0.085 / unit, 0.12 / unit], p.clone().addScaledVector(n, 0.012 / unit), qz));
    out.deco.add(mesh(G.star, wearMat("neon", su.trim), [0.12 / unit, 0.12 / unit, 0.07 / unit], p.clone().addScaledVector(n, 0.018 / unit), qz));
    out.deco.add(mesh(G.gem, wearMat("gem", "#ffffff"), [0.018 / unit, 0.018 / unit, 0.012 / unit], p.clone().addScaledVector(n, 0.032 / unit), qz));
  }
  {
    // four little neon stars orbiting the feet, as every cosmic wearable's do (wkit.py sparkles): white, magenta, cyan, lemon
    const ring = new THREE.Group();
    ring.name = "skiSparkle";
    ring.position.set(F.cx, F.y0 - 0.1 / unit, F.cz);
    const cols = ["#ffffff", "#ff2bd6", "#00e5ff", "#fff35c"], rr = 0.66 / unit;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU, s = (i % 2 ? 0.06 : 0.085) / unit;
      const st = mesh(G.star, wearMat("neon", cols[i]), [s, s, s * 0.5], new THREE.Vector3(Math.sin(a) * rr, 0.03 * Math.sin(2 * a) / unit, Math.cos(a) * rr));
      st.rotation.y = a;
      st.castShadow = false;
      ring.add(st);
    }
    out.deco.add(ring);
    out.sparkle = ring;
  }
  // --- the costume's own parts --------------------------------------------------------------------------------------------
  const along = (th, y, off) => ({ p: F.Q(th, y, off), n: F.N(th, y) });
  const spikeRow = (from, to, count, size, m, th = Math.PI) => {
    for (let i = 0; i < count; i++) {
      const y = from + ((to - from) * i) / Math.max(1, count - 1);
      const { p, n } = along(th, y, T);
      const s = size * (1 - 0.45 * Math.abs(i / Math.max(1, count - 1) - 0.35));
      const k = mesh(G.cone, m, [(s * 0.55) / unit, s / unit, (s * 0.3) / unit], p.clone().addScaledVector(n, (s * 0.38) / unit), upTo(n, new THREE.Vector3(1, 0, 0)));
      out.deco.add(k);
    }
  };
  if (style === "dino") {
    spikeRow(hatOn ? F.rim(Math.PI) - 0.04 / unit : F.y1 - F.H * 0.05, F.y0 + F.H * 0.14, 7, 0.2, wearMat("gloss", su.color2));
    // the tail: a row of shrinking balls out behind and down to the snow
    const base = F.Q(Math.PI, F.y0 + F.H * 0.12, T);
    for (let i = 0; i < 6; i++) {
      const k = i / 5, r = (0.13 - 0.095 * k) / unit;
      out.deco.add(mesh(G.ball, wearMat("solid", su.color), r, base.clone().add(new THREE.Vector3(0, -0.06 * k * F.H, -(0.1 + 0.42 * k) / unit))));
      if (i % 2 === 0 && i < 5) out.deco.add(mesh(G.cone, wearMat("gloss", su.color2), [0.04 / unit, 0.08 / unit, 0.02 / unit], base.clone().add(new THREE.Vector3(0, r + 0.02 / unit - 0.06 * k * F.H, -(0.1 + 0.42 * k) / unit))));
    }
  }
  if (style === "shark") {
    // a dorsal fin up the back, a tail fin, gills either side, teeth round the face
    const fin = new THREE.Shape();
    fin.moveTo(0, 0);
    fin.quadraticCurveTo(0.05, 0.2, -0.16, 0.32);
    fin.quadraticCurveTo(-0.14, 0.12, -0.24, 0);
    fin.lineTo(0, 0);
    const finG = new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });
    finG.translate(0.12, 0, -0.02);
    const { p, n } = along(Math.PI, F.y0 + F.H * 0.58, T * 0.6);
    const f = mesh(finG, wearMat("solid", su.color), 1 / unit, p, upTo(n));
    f.rotateY(Math.PI / 2);
    out.deco.add(f);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      const th = sx * (1.55 + i * 0.12), y0 = F.y0 + F.H * 0.42, pts = [];
      for (let j = 0; j <= 4; j++) pts.push(F.Q(th, y0 + (j / 4) * F.H * 0.16, T + 0.004));
      out.deco.add(tube(pts, 0.008 / unit, wearMat("solid", "#22283a")));
    }
    const tail = new THREE.Shape();
    tail.moveTo(0, 0);
    tail.quadraticCurveTo(0.1, 0.12, 0.05, 0.3);
    tail.quadraticCurveTo(0.12, 0.12, 0.24, 0.05);
    tail.quadraticCurveTo(0.12, 0.02, 0, 0);
    const tailG = new THREE.ExtrudeGeometry(tail, { depth: 0.03, bevelEnabled: false });
    const tb = F.Q(Math.PI, F.y0 + F.H * 0.16, T);
    const tm = mesh(tailG, wearMat("solid", su.color), 1 / unit, tb.clone().add(new THREE.Vector3(0.015 / unit, 0, -0.08 / unit)));
    tm.rotation.set(0, -Math.PI / 2, 0.5);
    out.deco.add(tm);
    for (let i = 0; i < rimPts.length; i += 2) {
      const p = rimPts[i], toward = new THREE.Vector3(F.cx, p.y, F.cz + F.R(0, p.y) * 0.6).sub(p).normalize();
      out.deco.add(mesh(G.cone, wearMat("gloss", "#ffffff"), [0.022 / unit, 0.05 / unit, 0.022 / unit], p.clone().addScaledVector(toward, 0.02 / unit), new THREE.Quaternion().setFromUnitVectors(Y, toward)));
    }
  }
  if (style === "unicorn") {
    // a mane of rainbow tufts down the back
    const rainbow = ["#ff5c8a", "#ffb340", "#ffe14d", "#7be36b", "#4dc9ff", "#9b7bff", "#ff7bd5"];
    for (let i = 0; i < 7; i++) {
      const y = F.y1 - F.H * (0.08 + i * 0.075), { p, n } = along(Math.PI, y, T);
      out.deco.add(mesh(G.ball, wearMat("fur", rainbow[i]), [0.07 / unit, 0.06 / unit, 0.05 / unit], p.clone().addScaledVector(n, 0.03 / unit)));
    }
  }
  if (style === "hotdog") {
    // the bun either side, and a squiggle of mustard over the top
    const bunGeo = overSurface(F, F.body, {
      thick: () => 0.12 * fk,
      paint: (p) => shade(C2, 0.9 + 0.1 * Math.sin(p.y * 20)),
      keep: (c) => {
        const a = Math.abs(wrapA(thAt(c)));
        return a > 1.25 && a < 2.55 && yn(c) > 0.1 && yn(c) < 0.9;
      },
    });
    add(bunGeo, wearMat("puffy"), F.body);
    const must = [];
    for (let i = 0; i <= 30; i++) {
      const k = i / 30, y = F.y1 - 0.02 / unit - k * F.H * 0.75;
      must.push(F.Q(Math.PI + 0.25 * Math.sin(k * 26), y, T + 0.02));
    }
    out.deco.add(tube(must, 0.022 / unit, wearMat("gloss", su.trim)));
  }
  if (style === "tux") {
    // a bow tie under the chin, and two tails hanging down the back
    const { p, n } = along(0, F.yA - 0.02 / unit, T + 0.01);
    const bow = new THREE.Group();
    bow.position.copy(p);
    bow.quaternion.copy(upTo(n));
    bow.rotateX(-Math.PI / 2);
    const bm = wearMat("gloss", gear.suit.color === "#16131d" ? "#d42a2a" : gear.suit.color);
    for (const sx of [-1, 1]) bow.add(mesh(G.cone, bm, [0.05 / unit, 0.09 / unit, 0.03 / unit], new THREE.Vector3((sx * 0.045) / unit, 0, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (sx * Math.PI) / 2)));
    bow.add(mesh(G.ball, bm, 0.025 / unit));
    out.deco.add(bow);
    for (const sx of [-1, 1]) {
      const top = F.Q(Math.PI + sx * 0.22, F.y0 + F.H * 0.3, T + 0.005);
      out.deco.add(mesh(G.box, wearMat("solid", "#16131d"), [0.13 / unit, 0.32 / unit, 0.02 / unit], top.clone().add(new THREE.Vector3(0, -0.15 / unit, -0.02 / unit)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.25)));
    }
  }
  if (style === "tutu") {
    // a ring of tulle round the middle, two layers, its edge in scallops
    const yw = F.y0 + F.H * 0.26;
    for (const [lay, drop] of [[0, 0], [1, 0.05]]) {
      const pos = [], idx = [], n = 64;
      for (let i = 0; i <= n; i++) {
        const th = (i / n) * TAU, inner = F.Q(th, yw, T + 0.01), outR = (0.2 + 0.04 * lay + 0.035 * Math.sin(i * 1.5 * Math.PI)) / unit;
        const dir = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
        const o = inner.clone().addScaledVector(dir, outR).add(new THREE.Vector3(0, -(0.08 + drop) / unit, 0));
        pos.push(inner.x, inner.y + (lay * 0.02) / unit, inner.z, o.x, o.y, o.z);
        if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      out.deco.add(new THREE.Mesh(g, wearMat("tulle", lay ? su.trim : su.color2)));
    }
  }
  if (style === "banana") {
    // the stalk on top
    const top = new THREE.Vector3(F.cx, F.y1, F.cz);
    out.deco.add(mesh(G.cyl, wearMat("solid", "#6b4a1a"), [0.035 / unit, 0.16 / unit, 0.035 / unit], top.clone().add(new THREE.Vector3(0, (0.08 + T) / unit, -0.02 / unit)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.35)));
  }
  yield;
  // --- the hidden things: the fin under the suit --------------------------------------------------------------------
  // (and the Sendling's own feet, inside the boots' shells, which flex at the ankle away from them: ski/gear.js)
  out.hide = [...F.fin, ...F.feet];
  // --- sleeves, mittens, ski pants and boots --------------------------------------------------------------------------
  const sleeveC = style === "tux" ? rgb("#16131d") : C1, pantsC = S.pants === "color2" ? C2 : C1;
  // gloves: a real suit's are dark leather-look with a cuff in the jacket's colour; a costume's match it
  const realKit = !HOOD && style !== "tux";
  const mitC = style === "tux" ? rgb("#f4f1ea") : HOOD ? C1 : rgb("#2a2d36");
  const limbAxis = (m) => {
    // the limb's long axis (its own frame) and which end is the far one (the hand's or the foot's)
    const b = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const ax = s.x >= s.y && s.x >= s.z ? "x" : s.y >= s.z ? "y" : "z";
    return { b, s, c, ax };
  };
  /** The limb's frame: units per metre, and its radius at k along its axis (−1 the near end, 1 the far). */
  const limbOf = (m) => {
    const L = limbAxis(m), side = Math.sign(m.position.x) || 1, half = L.s[L.ax] / 2, ai = "xyz".indexOf(L.ax);
    const ws = new THREE.Vector3(), rs = new THREE.Vector3();
    m.getWorldScale(ws), F.avatar.root.getWorldScale(rs);
    const per = (rs.x || 1) / (ws.x || 1), P = m.geometry.attributes.position, v = new THREE.Vector3();
    const kOf = (p) => ((p[L.ax] - L.c[L.ax]) * side) / (half || 1);
    const radius = (k, w = 0.12) => {
      let r = 0;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i);
        if (Math.abs(kOf(v) - k) < w) v.setComponent(ai, L.c[L.ax]), (r = Math.max(r, v.distanceTo(L.c)));
      }
      return r || Math.max(...[0, 1, 2].filter((j) => j !== ai).map((j) => L.s.getComponent(j))) / 2;
    };
    const at = (k) => L.c.clone().setComponent(ai, L.c[L.ax] + side * half * k);
    const axis = new THREE.Vector3().setComponent(ai, side);
    // (the body's up and its outward side, in the limb's own frame, as it hung when you were measured)
    const [up, outw] = (F.hung?.get(m) ?? hangs(m)).map((v) => v.clone());
    up.addScaledVector(axis, -up.dot(axis)).normalize();
    return { L, side, half, per, kOf, radius, at, axis, up, outw };
  };
  /** A ring (a flattened torus) round a limb at k, `gap` m out from its surface, `w` m wide along it. */
  const limbRing = (m, Lm, k, gap, w, mat) => {
    const r = Lm.radius(k) + gap * Lm.per, o = new THREE.Mesh(G.ring, mat);
    o.scale.set(r, r, (w * Lm.per) / 0.24);
    o.position.copy(Lm.at(k));
    o.quaternion.setFromUnitVectors(Z0, Lm.axis);
    return o;
  };
  const onLimb = (m, o) => {
    if (!o.isMesh) {
      // (a group, a buckle: its pieces hung on the limb one by one, each where it sits in the group)
      o.updateMatrixWorld(true);
      const kids = [];
      o.traverse((c) => c.isMesh && kids.push(c));
      for (const c of kids) c.matrixWorld.decompose(c.position, c.quaternion, c.scale), c.removeFromParent(), onLimb(m, c);
      return o;
    }
    return (o.castShadow = true), (o.userData.skiWear = true), out.meshes.push([o, m]), o;
  };
  for (const arm of F.arms) {
    const Lm = limbOf(arm), { L } = Lm;
    // the sleeve in the jacket's colour, a puffer's baffles round it; then what's sewn on it, each with depth: a storm
    // cuff at the wrist with a tab across it, a shell's shoulder panel, a race suit's stripe down the arm
    const g = overSurface(F, arm, {
      M: new THREE.Matrix4(),
      thick: (p) => T * 0.8 + (baffles ? 0.012 * fk * Math.pow(Math.abs(Math.sin((Math.PI * p[L.ax] * unit) / 0.09)), 0.6) : 0),
      paint: () => sleeveC,
    });
    add(g, wearMat(S.mat), arm);
    const layer = (keep, extra, color, mat = S.mat) => {
      const lg = overSurface(F, arm, { M: new THREE.Matrix4(), thick: () => T * 0.8 + extra, paint: () => color, keep, sub: 1 });
      if (lg.index.count) add(walled(lg, (extra - T * 0.2 + 0.006) * Lm.per), wearMat(mat), arm);
    };
    // (the storm cuff: a darker band round the wrist, standing proud, piped at its edge; a gloss tab across it)
    const cuffK = 0.7;
    layer((c) => Lm.kOf(c) > cuffK, T + 0.012, HOOD ? sleeveC : shade(sleeveC, 0.62));
    onLimb(arm, limbRing(arm, Lm, cuffK, T * 0.8 + 0.012, 0.012, HOOD ? wearMat("gloss", su.color2) : trimM));
    if (!HOOD) {
      const k = (cuffK + 1) / 2, n = Lm.outw.clone().addScaledVector(Lm.axis, -Lm.outw.dot(Lm.axis)).normalize();
      const p = Lm.at(k).addScaledVector(n, Lm.radius(k) + (T + 0.026) * Lm.per);
      const tab = new THREE.Mesh(G.box, wearMat("gloss", su.color2));
      tab.scale.set(0.034 * Lm.per, 0.012 * Lm.per, 0.05 * Lm.per);
      tab.quaternion.copy(upTo(n, Lm.axis.clone().cross(n)));
      tab.position.copy(p);
      onLimb(arm, tab);
      const dot = new THREE.Mesh(G.gem, wearMat("gem", su.trim));
      dot.scale.setScalar(0.007 * Lm.per);
      dot.position.copy(p).addScaledVector(n, 0.008 * Lm.per);
      onLimb(arm, dot);
    }
    if (style === "shell") {
      layer((c) => Lm.kOf(c) < -0.35, T + 0.01, C2);
      onLimb(arm, limbRing(arm, Lm, -0.35, T * 0.8 + 0.01, 0.009, trimM));
    }
    if (style === "race") layer((c) => Math.abs(c.clone().sub(Lm.at(Lm.kOf(c))).normalize().dot(Lm.up)) > 0.88 && Lm.kOf(c) < cuffK, T + 0.008, C2, "hard");
    yield;
  }
  for (const hand of F.hands) {
    const Lm = limbOf(hand), { L } = Lm;
    // a real ski glove, built up: the glove itself, a gauntlet flaring over the sleeve's cuff, a cinch strap round it with
    // a buckle, padded knuckles in ridges across the back of the hand, a grippy palm, a leash loop at the wrist
    const g = overSurface(F, hand, { M: new THREE.Matrix4(), thick: () => 0.026, paint: () => mitC });
    add(g, wearMat("puffy"), hand);
    const gl = (keep, thick, paint, mat = "puffy", dark = 0.7) => {
      const lg = overSurface(F, hand, { M: new THREE.Matrix4(), thick, paint, keep, sub: 1 });
      if (lg.index.count) add(walled(lg, 0.012 * Lm.per, dark), wearMat(mat), hand);
    };
    const gaunt = realKit ? C1 : shade(mitC, 0.7);
    gl((c) => Lm.kOf(c) < -0.3, (p) => 0.036 + 0.026 * smooth(-0.3, -1, Lm.kOf(p)), () => gaunt, S.mat === "hard" ? "cloth" : S.mat);
    const toBack = (c) => c.clone().sub(Lm.at(Lm.kOf(c))).normalize().dot(Lm.up);
    gl((c) => Lm.kOf(c) > -0.05 && toBack(c) > 0.35, (p) => 0.034 + 0.008 * Math.pow(Math.abs(Math.sin(Lm.kOf(p) * 9)), 0.7), () => shade(mitC, 1.25), "puffy");
    gl((c) => Lm.kOf(c) > -0.1 && toBack(c) < -0.45, () => 0.03, () => shade(mitC, 0.55), "cloth");
    // the gauntlet's cinch strap and its buckle on the outside, the cuff's lit piping (the suit's trim)
    onLimb(hand, limbRing(hand, Lm, -0.58, 0.044, 0.016, wearMat("gloss", HOOD ? su.color2 : "#1d1b24")));
    onLimb(hand, limbRing(hand, Lm, -0.9, 0.05, 0.008, wearMat("neon", HOOD ? su.color2 : su.trim)));
    {
      const n = Lm.outw.clone().addScaledVector(Lm.axis, -Lm.outw.dot(Lm.axis)).normalize();
      const bk = buckle(Lm.per, 0.03, 0.026, wearMat("gold"));
      bk.position.copy(Lm.at(-0.58)).addScaledVector(n, Lm.radius(-0.58) + 0.052 * Lm.per);
      bk.quaternion.setFromUnitVectors(Z0, n);
      onLimb(hand, bk);
      // the leash loop under the wrist
      const lo = new THREE.Mesh(G.ring, wearMat("gloss", su.trim));
      const dn = Lm.up.clone().negate();
      lo.scale.set(0.022 * Lm.per, 0.03 * Lm.per, 0.25 * Lm.per * 0.4);
      lo.position.copy(Lm.at(-0.75)).addScaledVector(dn, Lm.radius(-0.75) + 0.07 * Lm.per);
      lo.quaternion.setFromUnitVectors(Z0, n);
      onLimb(hand, lo);
    }
    yield;
  }
  // ski boots (see skiBoot), the ones chosen at the Lodge: their cuffs come up the shin, so the pants stop at the cuff's top
  const bt = gear.boots ?? { style: "allmtn", color: "#30343f", color2: su.trim };
  const bootShell = rgb(bt.color), bootAccent = rgb(bt.color2);
  out.boots = [];
  for (const foot of F.feet) {
    const leg = F.legs.find((l) => l.parent === foot.parent) ?? null;
    const legInv = leg ? leg.matrix.clone().invert() : null;
    const boot = skiBoot(foot, leg, { style: bt.style, shell: bootShell, accent: bootAccent, trim: CT, unit });
    out.boots.push(boot);
    for (const o of boot.parts) (o.userData.skiWear = true), out.meshes.push([o, foot.parent]);
    if (!leg) continue;
    const g = overSurface(F, leg, {
      M: leg.matrix,
      thick: (p) => T * 0.75 + (style === "puffer" ? 0.01 * fk * Math.abs(Math.sin((Math.PI * p.y * unit) / 0.08)) : 0),
      paint: () => pantsC,
      inside: (p) => p.y > boot.cuffTop - 0.012 / unit,
      snap: (p) => (p.y = boot.cuffTop - 0.012 / unit),
      // (the cut edge's corners keep to the cuff's top, whichever way their normals pushed them)
      after: (q) => {
        const g = AFTER2.copy(q).applyMatrix4(leg.matrix);
        if (g.y >= boot.cuffTop - 0.015 / unit) return;
        g.y = boot.cuffTop - 0.015 / unit;
        q.copy(g.applyMatrix4(legInv));
      },
    });
    add(g, wearMat(S.mat === "hard" ? "cloth" : S.mat), leg);
    yield;
  }
  // --- the hat or helmet ---------------------------------------------------------------------------------------------
  const he = gear.helmet, HS = HATS[he.style];
  const hk = he.size ?? 1;
  const hc = { ...he, ...(HS?.force ?? {}) };
  const H1 = rgb(hc.color), H2 = rgb(hc.color2);
  let headOff = T; // how far out from the head whatever goes over it sits (the goggles)
  if (HS) {
    const ht = HS.t * (0.8 + 0.2 * hk);
    headOff = ht;
    const knit = HS.mat === "knit";
    const rimY = (th) => F.rim(th) - (knit ? 0.02 / unit : 0);
    const hatGeo = overSurface(F, F.body, {
      sub: 1,
      thick: (p) => {
        if (!knit) return ht;
        const above = (p.y - rimY(thAt(p))) * unit;
        return ht + 0.03 * (1 - smooth(0, 0.07, above)); // a beanie's rolled cuff
      },
      paint: (p) => {
        const th = thAt(p), u = (p.y - F.rimFront) / (F.y1 - F.rimFront || 1);
        if (knit) return Math.sin(p.y * unit * 90) > 0.6 ? shade(H1, 0.86) : (p.y - rimY(th)) * unit < 0.07 ? H2 : H1;
        if (he.style === "race") return Math.abs(wrapA(th)) < 0.18 || Math.abs(wrapA(th - Math.PI)) < 0.18 ? H2 : H1;
        if (he.style === "classic" || he.style === "bear") return u < 0.12 && Math.cos(th) > 0 ? H2 : H1;
        return H1;
      },
      inside: (p) => p.y > rimY(thAt(p)),
      snap: (p) => {
        const th = thAt(p);
        F.P(th, rimY(th), p);
      },
    });
    add(hatGeo, wearMat(HS.mat), F.body);
    // the crown: the body's surface stops where its crest grows, so the hat closes over it there
    let capR = 0;
    for (let i = 0; i < 12; i++) capR += F.R((i / 12) * TAU, F.y1 - 0.03 / unit) / 12;
    const capW = capR + (ht + 0.025) / unit;
    out.deco.add(mesh(G.ball, knit ? wearMat("fur", hc.color) : wearMat("gloss", hc.color), [capW, (0.03 + ht) / unit, capW], new THREE.Vector3(F.cx, F.y1 - 0.025 / unit, F.cz)));
    out.crestDown = he.style !== "mohawk";
    // the rim: a fat glossy band in its stripe colour, as the season pass's helmets wear theirs (a beanie's cuff is in its shape)
    if (!knit) out.deco.add(tube(loop(F, rimY, ht * 0.6), 0.032 / unit, wearMat("neon", hc.color2), true));
    else out.deco.add(tube(loop(F, (th) => rimY(th) + 0.072 / unit, ht + 0.012, 64), 0.012 / unit, wearMat("neon", hc.color2), true)); // (a lit line along the cuff's top)
    {
      // the cosmic tier's hardware: a gold badge set with a gem either side, and (on a hard shell) a neon stripe over the crown
      for (const sx of [-1, 1]) {
        const th = sx * 0.98, y = knit ? rimY(th) + 0.036 / unit : rimY(th) + (F.y1 - rimY(th)) * 0.66, n = F.N(th, y), p = F.Q(th, y, knit ? ht + 0.03 : ht);
        const qz = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        out.deco.add(mesh(G.disc, wearMat("gold"), [0.042 / unit, 0.012 / unit, 0.042 / unit], p, upTo(n)));
        out.deco.add(mesh(G.gem, wearMat("gem", hc.color2), [0.026 / unit, 0.026 / unit, 0.016 / unit], p.clone().addScaledVector(n, 0.014 / unit), qz));
      }
      if (!knit && he.style !== "mohawk") {
        const pts = [];
        for (let k = 0; k <= 10; k++) pts.push(F.Q(0, F.rimFront + 0.02 / unit + (F.y1 - 0.05 / unit - F.rimFront) * (k / 10), ht + 0.002));
        pts.push(new THREE.Vector3(F.cx, F.y1 + (0.008 + ht) / unit, F.cz));
        const yb = rimY(Math.PI) + 0.03 / unit;
        for (let k = 10; k >= 0; k--) pts.push(F.Q(Math.PI, yb + (F.y1 - 0.05 / unit - yb) * (k / 10), ht + 0.002));
        out.deco.add(tube(new THREE.CatmullRomCurve3(pts).getPoints(48), 0.014 / unit, wearMat("neon", he.style === "race" ? hc.color : hc.color2)));
      }
    }
    const crown = new THREE.Vector3(F.cx, F.y1 + ht / unit, F.cz);
    const along2 = (th, y) => ({ p: F.Q(th, y, ht), n: F.N(th, y) });
    if (he.style === "classic" || he.style === "bear" || he.style === "horns" || he.style === "mohawk") {
      // vents: slots along the crown front to back, as a real helmet's shell is cut, each in a dark recess
      for (const th of [-0.62, -0.24, 0.24, 0.62]) {
        const y = F.rimFront + (F.y1 - F.rimFront) * 0.62, { p, n } = along2(th, y);
        out.deco.add(mesh(G.box, wearMat("gloss", "#1a1424"), [0.026 / unit, 0.01 / unit, 0.1 / unit], p, upTo(n, new THREE.Vector3(0, 1, 0))));
      }
      for (const th of [Math.PI - 0.3, Math.PI + 0.3]) {
        const y = rimY(th) + (F.y1 - rimY(th)) * 0.45, { p, n } = along2(th, y);
        out.deco.add(mesh(G.box, wearMat("gloss", "#1a1424"), [0.024 / unit, 0.01 / unit, 0.08 / unit], p, upTo(n, new THREE.Vector3(0, 1, 0))));
      }
      // soft ear pads either side, in the stripe colour, edged dark; a goggle clip at the back
      for (const sx of [-1, 1]) {
        const th = sx * 1.45, y = rimY(th) - 0.01 / unit, { p, n } = along2(th, y);
        out.deco.add(mesh(G.disc, wearMat("solid", hc.color2), [0.075 / unit, 0.03 / unit, 0.085 / unit], p, upTo(n)));
        const ring = mesh(G.ring, wearMat("gloss", "#1a1424"), [0.07 / unit, 0.078 / unit, 0.18 / unit], p.clone().addScaledVector(n, 0.016 / unit), upTo(n));
        ring.rotateX(Math.PI / 2);
        out.deco.add(ring);
      }
      {
        const { p, n } = along2(Math.PI, rimY(Math.PI) + 0.06 / unit);
        out.deco.add(mesh(G.box, wearMat("gloss", "#1a1424"), [0.07 / unit, 0.012 / unit, 0.035 / unit], p, upTo(n, new THREE.Vector3(1, 0, 0))));
      }
    }
    if (he.style === "visor") {
      // a big mirrored visor over the eyes, from the rim down past them
      const pos = [], idx = [], ni = 24, nj = 6, yTop = F.rimFront, yBot = F.yA + (F.yB - F.yA) * 0.45;
      for (let j = 0; j <= nj; j++)
        for (let i = 0; i <= ni; i++) {
          const th = (i / ni - 0.5) * 2.3, y = yTop + ((yBot - yTop) * j) / nj, q = F.Q(th, y, 0.1 + 0.01 * Math.cos(th));
          pos.push(q.x, q.y, q.z);
          if (i < ni && j < nj) idx.push(j * (ni + 1) + i, (j + 1) * (ni + 1) + i, j * (ni + 1) + i + 1, j * (ni + 1) + i + 1, (j + 1) * (ni + 1) + i, (j + 1) * (ni + 1) + i + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      out.deco.add(new THREE.Mesh(g, wearMat("visor", gear.goggles.lens)));
    }
    if (he.style === "pom" || he.style === "propeller") {
      out.deco.add(mesh(G.ball, wearMat("knit"), 0.11 / unit, crown.clone().add(new THREE.Vector3(0, 0.06 / unit, 0))));
      out.deco.children.at(-1).material = wearMat("fur", he.color2);
      if (he.style === "propeller") {
        out.deco.children.at(-1).scale.setScalar(0.035 / unit);
        const prop = new THREE.Group();
        prop.position.copy(crown).add(new THREE.Vector3(0, 0.1 / unit, 0));
        prop.add(mesh(G.cyl, wearMat("metal", "#c9ced8"), [0.01 / unit, 0.1 / unit, 0.01 / unit], new THREE.Vector3(0, -0.05 / unit, 0)));
        for (const [sx, col] of [[-1, "#ff2bd6"], [1, "#00e5ff"]]) prop.add(mesh(G.box, wearMat("gloss", col), [0.2 / unit, 0.01 / unit, 0.045 / unit], new THREE.Vector3((sx * 0.1) / unit, 0, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), sx * 0.3)));
        out.deco.add(prop);
        out.spin = prop;
      }
    }
    if (he.style === "horns") {
      for (const sx of [-1, 1]) {
        const base = along2(sx * 1.2, F.rimFront + (F.y1 - F.rimFront) * 0.35);
        const pts = [base.p, base.p.clone().add(new THREE.Vector3((sx * 0.12) / unit, 0.06 / unit, 0)), base.p.clone().add(new THREE.Vector3((sx * 0.2) / unit, 0.2 / unit, 0.02 / unit)), base.p.clone().add(new THREE.Vector3((sx * 0.17) / unit, 0.32 / unit, 0.04 / unit))];
        const c = new THREE.CatmullRomCurve3(pts);
        for (let i = 0; i < 8; i++) {
          const k = i / 7, p = c.getPoint(k), d = c.getTangent(k);
          out.deco.add(mesh(G.cone, wearMat("gloss", "#f4ecd8"), [(0.05 * (1 - k * 0.85)) / unit, 0.07 / unit, (0.05 * (1 - k * 0.85)) / unit], p, new THREE.Quaternion().setFromUnitVectors(Y, d)));
        }
      }
    }
    if (he.style === "mohawk") {
      // the crest stays out, and a row of spikes over the top from front to back
      for (let i = 0; i < 7; i++) {
        const k = i / 6, th = k < 0.5 ? 0 : Math.PI, y = k < 0.5 ? F.rimFront + (F.y1 - F.rimFront) * (0.3 + k * 1.4) : F.y1 - (F.y1 - F.rimFront) * (k - 0.5) * 1.4;
        const { p, n } = along2(th, Math.min(y, F.y1 - 0.005 / unit));
        out.deco.add(mesh(G.cone, wearMat("gloss", he.color2), [0.035 / unit, (0.16 - 0.05 * Math.abs(k - 0.5)) / unit, 0.09 / unit], p.clone().addScaledVector(n, 0.06 / unit), upTo(n, new THREE.Vector3(0, 0, 1))));
      }
    }
    if (he.style === "bear") {
      for (const sx of [-1, 1]) {
        const { p, n } = along2(sx * 0.95, F.rimFront + (F.y1 - F.rimFront) * 0.6);
        const q = upTo(n, new THREE.Vector3(0, 0, 1));
        out.deco.add(mesh(G.ball, wearMat("solid", he.color), [0.1 / unit, 0.1 / unit, 0.04 / unit], p.clone().addScaledVector(n, 0.07 / unit), q));
        out.deco.add(mesh(G.ball, wearMat("solid", he.color2), [0.06 / unit, 0.06 / unit, 0.02 / unit], p.clone().addScaledVector(n, 0.08 / unit).add(new THREE.Vector3(0, 0, 0.025 / unit)), q));
      }
    }
    if (he.style === "jester") {
      const cols = [he.color, he.color2, he.color];
      [-1, 0, 1].forEach((sx, i) => {
        const base = along2(sx * 1.0 + (sx === 0 ? Math.PI : 0), F.rimFront + (F.y1 - F.rimFront) * 0.55).p;
        const pts = [base, base.clone().add(new THREE.Vector3((sx * 0.14) / unit, 0.16 / unit, (sx === 0 ? -0.1 : 0) / unit)), base.clone().add(new THREE.Vector3((sx * 0.3) / unit, 0.12 / unit, (sx === 0 ? -0.26 : 0) / unit)), base.clone().add(new THREE.Vector3((sx * 0.36) / unit, -0.02 / unit, (sx === 0 ? -0.33 : 0) / unit))];
        const c = new THREE.CatmullRomCurve3(pts);
        for (let j = 0; j < 9; j++) {
          const k = j / 8, p = c.getPoint(k), d = c.getTangent(k);
          out.deco.add(mesh(G.cone, wearMat("solid", cols[i]), [(0.12 * (1 - k * 0.75)) / unit, 0.07 / unit, (0.12 * (1 - k * 0.75)) / unit], p, new THREE.Quaternion().setFromUnitVectors(Y, d)));
        }
        out.deco.add(mesh(G.ball, wearMat("metal", "#ffcf3a"), 0.04 / unit, c.getPoint(1)));
      });
    }
    if (he.style === "santa") {
      // a long red tip flopping over to one side, its white pom on the end
      const base = crown.clone();
      const pts = [base, base.clone().add(new THREE.Vector3(0.04 / unit, 0.16 / unit, -0.04 / unit)), base.clone().add(new THREE.Vector3(0.2 / unit, 0.2 / unit, -0.1 / unit)), base.clone().add(new THREE.Vector3(0.34 / unit, 0.05 / unit, -0.12 / unit))];
      const c = new THREE.CatmullRomCurve3(pts);
      for (let j = 0; j < 10; j++) {
        const k = j / 9, p = c.getPoint(k), d = c.getTangent(k);
        out.deco.add(mesh(G.cone, wearMat("solid", hc.color), [(0.2 * (1 - k * 0.85)) / unit, 0.08 / unit, (0.2 * (1 - k * 0.85)) / unit], p, new THREE.Quaternion().setFromUnitVectors(Y, d)));
      }
      out.deco.add(mesh(G.ball, wearMat("fur", hc.color2), 0.065 / unit, c.getPoint(1)));
    }
  } else if (style === "unicorn" || style === "shark" || style === "dino") headOff = T;
  // a unicorn's horn and ears go on top of whatever's on the head
  if (style === "unicorn") {
    const top = he.style === "none" ? T : headOff;
    const { p, n } = { p: F.Q(0, F.rimFront + (F.y1 - F.rimFront) * 0.55, top), n: F.N(0, F.rimFront + (F.y1 - F.rimFront) * 0.55) };
    const hn = n.clone().add(new THREE.Vector3(0, 0.6, 0)).normalize();
    out.deco.add(mesh(G.cone, wearMat("metal", "#ffd36b"), [0.05 / unit, 0.26 / unit, 0.05 / unit], p.clone().addScaledVector(hn, 0.12 / unit), new THREE.Quaternion().setFromUnitVectors(Y, hn)));
    for (const sx of [-1, 1]) {
      const e = F.Q(sx * 0.9, F.rimFront + (F.y1 - F.rimFront) * 0.5, top), en = F.N(sx * 0.9, F.rimFront + (F.y1 - F.rimFront) * 0.5);
      out.deco.add(mesh(G.cone, wearMat("solid", su.color), [0.05 / unit, 0.11 / unit, 0.025 / unit], e.clone().addScaledVector(en, 0.05 / unit), new THREE.Quaternion().setFromUnitVectors(Y, en)));
    }
  }
  // --- goggles: pushed up on the helmet's front (or the hood's), over the brows, as people wear them on the lift: a foam
  // frame round a lens that bulges out like a real one, a nose notch, a wide strap round the back with a stripe -----------
  const go = gear.goggles;
  yield;
  if (go.style !== "none" && he.style !== "visor") {
    const gk = go.size ?? 1, off = headOff + 0.012;
    const g0 = F.rimFront + 0.005 / unit, gh = ((go.style === "square" ? 0.15 : go.style === "wide" ? 0.13 : 0.12) * gk) / unit, gw = (go.style === "wide" ? 1.12 : go.style === "square" ? 0.92 : 1.0) * gk;
    const frame = wearMat("gloss", go.frame), lensM = wearMat("lens", go.lens);
    // the strap: a flat band round the head (wider than a tube, as a real strap is), its middle stripe in the helmet's
    // stripe colour
    const mid = (th) => g0 + gh / 2 - (Math.abs(wrapA(th)) > gw ? ((Math.abs(wrapA(th)) - gw) / (Math.PI - gw)) * gh * 0.4 : 0);
    const ribbon = (w, o, depth, m) => {
      // a band round the head with real thickness: its face, its back, and its two edges, as a woven strap is
      const pos = [], idx = [], n = 96, ring = [];
      for (let i = 0; i <= n; i++) {
        const th = (i / n) * TAU - Math.PI;
        ring.push([F.Q(th, mid(th) - w / 2, o), F.Q(th, mid(th) + w / 2, o), F.Q(th, mid(th) + w / 2, o - depth), F.Q(th, mid(th) - w / 2, o - depth)]);
      }
      for (const q of ring) for (const c of q) pos.push(c.x, c.y, c.z);
      for (let i = 0; i < n; i++)
        for (let f = 0; f < 4; f++) {
          const a0 = i * 4 + f, a1 = i * 4 + ((f + 1) % 4), b0 = a0 + 4, b1 = a1 + 4;
          idx.push(a0, b0, a1, a1, b0, b1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const ng = g.toNonIndexed();
      ng.computeVertexNormals();
      out.deco.add(new THREE.Mesh(ng, m));
    };
    const stripeHex = he.style === "none" ? su.trim : hc.color2;
    ribbon(gh * 0.55, off + 0.004, 0.008, wearMat("solid", go.frame));
    ribbon(gh * 0.16, off + 0.0065, 0.004, wearMat("neon", stripeHex));
    // the strap's sliders either side (chrome, a gem on the left one) and the silicone grip lines inside the back
    for (const sx of [-1, 1]) {
      const th = sx * (gw + 0.62), y = mid(th), n = F.N(th, y), p = F.Q(th, y, off + 0.01);
      out.deco.add(mesh(G.box, wearMat("chrome"), [0.03 / unit, gh * 0.68, 0.01 / unit], p, new THREE.Quaternion().setFromUnitVectors(Z0, n)));
      out.deco.add(mesh(G.box, wearMat("solid", go.frame), [0.012 / unit, gh * 0.6, 0.012 / unit], p.clone().addScaledVector(n, 0.004 / unit), new THREE.Quaternion().setFromUnitVectors(Z0, n)));
    }
    if (go.style === "round" || go.style === "retro") {
      // two round lenses in thick rims (a retro pair's smaller), joined over the nose
      for (const sx of [-1, 1]) {
        const th = sx * 0.36 * gk, y = g0 + gh / 2, { p, n } = { p: F.Q(th, y, off + 0.012), n: F.N(th, y) };
        const r = ((go.style === "retro" ? 0.075 : 0.09) * gk) / unit;
        const lens = mesh(G.ball, lensM, [r, 0.035 / unit, r], p, upTo(n));
        out.deco.add(mesh(G.disc, wearMat("solid", "#1a1424"), [r * 1.18, 0.03 / unit, r * 1.18], p.clone().addScaledVector(n, -0.012 / unit), upTo(n))); // (the foam cup behind)
        out.deco.add(lens);
        const ring = mesh(G.ring, frame, [r * 1.02, r * 1.02, r * 2.6], p.clone().addScaledVector(n, 0.004 / unit), upTo(n));
        ring.rotateX(Math.PI / 2);
        out.deco.add(ring);
        const glow = mesh(G.ring, wearMat("neon", he.style === "none" ? su.trim : hc.color2), [r * 1.04, r * 1.04, r * 0.9], p.clone().addScaledVector(n, 0.026 / unit), upTo(n));
        glow.rotateX(Math.PI / 2);
        out.deco.add(glow);
      }
      out.deco.add(tube([F.Q(-0.2 * gk, g0 + gh * 0.55, off + 0.02), F.Q(0, g0 + gh * 0.62, off + 0.024), F.Q(0.2 * gk, g0 + gh * 0.55, off + 0.02)], 0.012 / unit, frame));
    } else {
      // one lens over the front, curved round the head and bulging out at its middle, a notch over the nose; the frame round
      // it a fat foam rim
      const notch = (th) => gh * 0.2 * Math.max(0, 1 - Math.abs(th) / 0.32) ** 1.5;
      const lo = (th) => g0 + notch(th), hi = () => g0 + gh;
      const pos = [], idx = [], ni = 28, nj = 6;
      for (let j = 0; j <= nj; j++)
        for (let i = 0; i <= ni; i++) {
          const th = (i / ni - 0.5) * 2 * gw, v = j / nj, y = lo(th) + (hi(th) - lo(th)) * v;
          const bulge = 0.028 * gk * Math.cos(((i / ni - 0.5) * Math.PI)) * Math.sin(v * Math.PI);
          const q = F.Q(th, y, off + 0.014 + bulge);
          pos.push(q.x, q.y, q.z);
          if (i < ni && j < nj) idx.push(j * (ni + 1) + i, (j + 1) * (ni + 1) + i, j * (ni + 1) + i + 1, j * (ni + 1) + i + 1, (j + 1) * (ni + 1) + i, (j + 1) * (ni + 1) + i + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      out.deco.add(new THREE.Mesh(g, lensM));
      const edge = [], nE = 40;
      for (let i = 0; i <= nE; i++) { const th = (i / nE - 0.5) * 2 * gw; edge.push(F.Q(th, lo(th), off + 0.014)); }
      for (let i = nE; i >= 0; i--) { const th = (i / nE - 0.5) * 2 * gw; edge.push(F.Q(th, hi(th), off + 0.014)); }
      out.deco.add(tube(edge, (go.style === "square" ? 0.026 : 0.03) / unit, frame, true, 160));
      // the foam behind the frame, wider and dark, its face against the helmet (the lens sits in a real frame's depth); the
      // vents along the frame's top, slots in the foam
      out.deco.add(tube(edge.map((q, i) => { const th = ((i <= nE ? i : 2 * nE + 1 - i) / nE - 0.5) * 2 * gw; return F.Q(th, q.y, off - 0.004); }), 0.036 / unit, wearMat("solid", "#1a1424"), true, 160));
      for (let i = 0; i < 7; i++) {
        const th = ((i + 0.5) / 7 - 0.5) * 1.7 * gw, y = hi(th) + 0.006 / unit, n = F.N(th, y);
        out.deco.add(mesh(G.box, wearMat("solid", "#0c0b10"), [0.05 * gk / unit, 0.008 / unit, 0.022 / unit], F.Q(th, y, off + 0.016), upTo(new THREE.Vector3(0, 1, 0).lerp(n, 0.3).normalize(), n)));
      }
      // a neon line round the frame's face, lit as the rarest wearables' trims are
      out.deco.add(tube(edge.map((q, i) => { const th = ((i <= nE ? i : 2 * nE + 1 - i) / nE - 0.5) * 2 * gw; return F.Q(th, q.y, off + 0.038); }), 0.008 / unit, wearMat("neon", he.style === "none" ? su.trim : hc.color2), true, 160));
      // the outriggers where the strap meets the frame, gold, each with a gem
      for (const sx of [-1, 1]) {
        const th = sx * (gw + 0.06), y = mid(th), { p, n } = { p: F.Q(th, y, off + 0.008), n: F.N(th, y) };
        out.deco.add(mesh(G.box, wearMat("gold"), [0.032 / unit, 0.014 / unit, gh * 0.72], p, upTo(n, new THREE.Vector3(0, 1, 0))));
        out.deco.add(mesh(G.gem, wearMat("gem", go.lens), [0.016 / unit, 0.016 / unit, 0.01 / unit], p.clone().addScaledVector(n, 0.012 / unit), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)));
      }
    }
  }
  yield;
  guardWear(F, out);
  out.dispose = () => {
    // (the shared shapes stay: rings, boxes, balls)
    const keep = new Set(Object.values(G));
    for (const [o] of out.meshes) if (!keep.has(o.geometry)) o.geometry.dispose?.();
    out.deco.traverse((o) => o.isMesh && !keep.has(o.geometry) && o.geometry.dispose?.());
  };

  return out;
}

/**
 * How far (m) any ski wear may reach past the creature's own parts (F.box: its body and limbs): a baggy dino suit's
 * tail, the furthest a real piece goes, is 0.46 m behind the body (ski-wear-bounds.test.mjs measures every style).
 */
export const WEAR_REACH = 0.7;
const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test)$/.test(globalThis.location?.hostname ?? "");
/**
 * Every vertex of the ski wear in the body's frame, against F.box grown by WEAR_REACH: a piece reaching past it (or
 * with a vertex that isn't a number) comes off and is named in out.dropped (and in the console in dev), so nobody ever
 * sees a spike, whatever went wrong in the measuring.
 */
export function guardWear(F, out) {
  if (!F.box) return;
  const box = F.box.clone().expandByScalar(WEAR_REACH / F.unit), v = new THREE.Vector3(), im = new THREE.Matrix4();
  const off = [];
  const check = (o, M) => {
    o.updateMatrix();
    const Mo = M.clone().multiply(o.matrix);
    const pos = (o.isMesh || o.isLine || o.isPoints) && o.geometry?.attributes?.position;
    if (pos) {
      let far = 0;
      const n = o.isInstancedMesh ? o.count : 1;
      for (let k = 0; k < n && far !== Infinity; k++) {
        if (o.isInstancedMesh) o.getMatrixAt(k, im);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          if (o.isInstancedMesh) v.applyMatrix4(im);
          v.applyMatrix4(Mo);
          if (!Number.isFinite(v.x + v.y + v.z)) {
            far = Infinity;
            break;
          }
          far = Math.max(far, box.distanceToPoint(v));
        }
      }
      if (far > 0) return void off.push({ o, far: far * F.unit });
    }
    for (const c of [...o.children]) check(c, Mo);
  };
  for (const [o, parent] of out.meshes) check(o, F.inNode(parent));
  out.deco.updateMatrix();
  for (const c of [...out.deco.children]) check(c, out.deco.matrix.clone());
  if (!off.length) return;
  const gone = new Set(off.map((d) => d.o));
  out.meshes = out.meshes.filter(([o]) => !gone.has(o));
  for (const b of out.boots ?? []) b.parts = b.parts.filter((o) => !gone.has(o));
  for (const { o } of off) o.removeFromParent();
  if (out.spin && gone.has(out.spin)) out.spin = null;
  if (out.sparkle && gone.has(out.sparkle)) out.sparkle = null;
  out.dropped = off.map(({ o, far }) => ({ name: o.name || o.geometry?.type || o.type, mat: [o.material].flat()[0]?.name ?? "", far: Number.isFinite(far) ? +far.toFixed(2) : "NaN" }));
  if (DEV) console.warn("ski wear: took off pieces reaching off the Sendling", out.dropped);
}

/**
 * Tucks a Sendling's crest under a helmet (its own copy of the crest's geometry, flattened onto the top of the head), or
 * puts it back. `F` from measureBody.
 */
export function tuckCrest(F, on) {
  const m = F.crest;
  if (!m) return;
  if (on) {
    if (m.userData.skiCrest) return;
    m.userData.skiCrest = m.geometry;
    const g = m.geometry.clone(), p = g.attributes.position, M = F.inNode(m), inv = M.clone().invert(), v = new THREE.Vector3();
    const cap = F.y1 - 0.04 / F.unit;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(M);
      if (v.y <= cap) continue;
      v.x = F.cx + (v.x - F.cx) * 0.4;
      v.z = F.cz + (v.z - F.cz) * 0.4;
      v.y = cap;
      v.applyMatrix4(inv);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    p.needsUpdate = true;
    m.geometry = g;
  } else if (m.userData.skiCrest) {
    m.geometry.dispose();
    m.geometry = m.userData.skiCrest;
    delete m.userData.skiCrest;
  }
}
