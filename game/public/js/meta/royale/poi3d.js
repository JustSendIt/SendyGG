// Send Royale's thirty places to fight over, drawn (royale/pois.js: each one's kit, set down where its match put it,
// map.pois). Each is a group in its own frame, twice over. Near you it's the place itself: its boxes and posts as made,
// worn things (solids.js) in the arenas' photo surfaces (arena-tex.js), whatever a wall, a stair or a car wears (trim.js),
// and what makes it that place (poi-dress.js: a hull, a wheel, a volcano), fused to a mesh a finish. Across the island
// it's its plain boxes and shapes, a few thousand triangles. The near one is made ahead of you, a step a frame.
//
//   const P = createPois3d({ scene, map, phone, tier })
//   P.update(dt, t, x, z)   every frame
//   P.settle(x, z)          the near ones made at once (a picture, a test)
//   P.stats()               { built, shown, near, ms }
//   P.dispose()
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { poiDef } from "./pois.js";
import { MATS } from "./arenas/kit.js";
import { matOf, TEX } from "./arena-tex.js";
import { adderTo, raise, surfaces, turnAll } from "./placed.js";
import { DRESS, dresser } from "./poi-dress.js";

const NONE = MATS.indexOf("none");
/** One box's faces (the underside only where it's off the ground) with world-metre UVs. */
function pushBox([x0, z0, x1, z1, y0, y1], P, N, U, I, scale) {
  const faces = [
    [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], 0],
    [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], 1],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], 1],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], 2],
    [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], 2],
  ];
  if (y0 > 0.02) faces.push([[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], 0]);
  for (const [n, cs, ax] of faces) {
    const b = P.length / 3;
    for (const [x, y, z] of cs) {
      P.push(x, y, z);
      N.push(n[0], n[1], n[2]);
      U.push((ax === 1 ? z : x) / scale, (ax === 0 ? z : y) / scale);
    }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
}
function geo(P, N, U, I) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}
/** A colour on every vertex (the shapes merge by finish, each keeping its own colour). */
function tint(g, hex, stripes = null) {
  const c = new THREE.Color(hex), c2 = stripes ? new THREE.Color(stripes) : null, pos = g.attributes.position, a = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = c2 && Math.floor(Math.atan2(pos.getZ(i), pos.getX(i)) / (Math.PI / 6) + 12) % 2 ? c2 : c;
    a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}
/** A shape's geometry in its own frame (its middle at the origin), before its turn and its place. */
function shapeGeo(s, phone) {
  const q = phone ? 0.6 : 1, seg = (n) => Math.max(6, Math.round(n * q));
  switch (s.kind) {
    case "sphere": return new THREE.SphereGeometry(s.r, seg(18), seg(12));
    case "cone": return new THREE.ConeGeometry(s.r, s.h, s.seg ?? seg(18));
    case "cyl": return new THREE.CylinderGeometry(s.r, s.r, s.h, seg(18));
    case "torus": return new THREE.TorusGeometry(s.R, s.t, seg(8), seg(28));
    case "box": return new THREE.BoxGeometry(s.w, s.h, s.d);
    case "glow": return new THREE.SphereGeometry(s.r, seg(12), seg(8));
    case "dish": {
      const pts = [];
      for (let i = 0; i <= 8; i++) { const x = (i / 8) * s.r; pts.push(new THREE.Vector2(x, (x * x) / (s.r * 2.2))); }
      return new THREE.LatheGeometry(pts, seg(20));
    }
    case "wheel": { // a Ferris wheel: its rim, spokes and cars, turning about z
      const parts = [new THREE.TorusGeometry(s.R, 0.28, 6, seg(40)), new THREE.TorusGeometry(s.R * 0.35, 0.18, 6, seg(20))];
      for (let k = 0; k < s.n; k++) {
        const a = (k / s.n) * Math.PI * 2;
        parts.push(new THREE.BoxGeometry(0.18, s.R, 0.18).translate(0, s.R / 2, 0).rotateZ(a));
        parts.push(new THREE.BoxGeometry(1.6, 1.4, 1.6).translate(Math.cos(a) * s.R, Math.sin(a) * s.R - 0.9, 0));
      }
      return mergeGeometries(parts.map((g) => g.toNonIndexed()));
    }
    case "blades": { // a windmill's hub and three blades, turning about z
      const parts = [new THREE.SphereGeometry(1.1, 10, 8)];
      for (let k = 0; k < 3; k++) parts.push(new THREE.BoxGeometry(0.9, s.R, 0.25).translate(0, s.R / 2 + 0.6, 0).rotateZ((k / 3) * Math.PI * 2));
      return mergeGeometries(parts.map((g) => g.toNonIndexed()));
    }
    default: return null;
  }
}
const FIN = {
  solid: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, name: "poi-solid" }),
  glass: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.45, depthWrite: false, name: "poi-glass" }),
  glow: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, name: "poi-glow" }),
  beam: () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, name: "poi-beam" }),
  coin: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.85, name: "poi-coin" }),
};
const finOf = (s) => (s.beam ? "beam" : s.glow || s.kind === "glow" ? "glow" : s.glass ? "glass" : s.coin ? "coin" : "solid");

export function createPois3d({ scene, map, phone = false, tier = 3 }) {
  const root = new THREE.Group();
  root.name = "royale-pois";
  scene.add(root);
  const S = surfaces({ low: phone || tier < 2 }), plain = new Map(), old = new Map();
  const plainFor = (i) => { const name = MATS[i]; return plain.get(name) ?? plain.set(name, matOf(name)).get(name); };
  const oldFor = (k) => old.get(k) ?? old.set(k, FIN[k]()).get(k);
  const padMat = new THREE.MeshBasicMaterial({ color: "#c8ff2e", transparent: true, opacity: 0.85, toneMapped: false, name: "poi-pad" });
  const padRing = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.6, toneMapped: false, name: "poi-pad-ring" });
  const SHOW = phone ? 520 : 900, NEAR = phone ? 130 : tier >= 3 ? 300 : 210, AHEAD = NEAR + (phone ? 50 : 130);
  const places = []; // [{ p, group, far, near, built, steps, spinners, movers, pads }]
  for (const p of map.pois ?? []) {
    const group = new THREE.Group();
    group.name = `poi-${p.poi}`;
    group.position.set(p.x, p.y, p.z);
    group.rotation.y = p.ang;
    group.visible = false;
    group.matrixAutoUpdate = false;
    group.updateMatrix();
    root.add(group);
    places.push({ p, group, built: false, far: null, near: null, steps: null, spinners: [], movers: [], pads: [] });
  }
  const adder = (g) => adderTo(g, { phone });
  const E3 = new THREE.Euler();
  const shaped = (s) => { const sg = shapeGeo(s, phone); if (!sg) return null; const g = tint(sg.index ? sg.toNonIndexed() : sg, s.color ?? "#ffffff", s.stripes); return s.rot ? g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(E3.set(s.rot[0], s.rot[1], s.rot[2]))) : g; };

  /** A place across the island: its plain boxes, posts and shapes. */
  function buildFar(E) {
    const D = poiDef(E.p.poi), g = (E.far = new THREE.Group()), add = adder(g);
    E.group.add(g);
    const by = new Map();
    for (const b of D.boxes) {
      if (b[6] === NONE) continue;
      if (!by.has(b[6])) by.set(b[6], { P: [], N: [], U: [], I: [] });
      const o = by.get(b[6]);
      pushBox(b, o.P, o.N, o.U, o.I, TEX[MATS[b[6]]]?.m ?? 2);
    }
    for (const [m, o] of by) add(geo(o.P, o.N, o.U, o.I), plainFor(m), { cast: false });
    const posts = new Map();
    for (const [x, z, r, y0, y1, m] of D.posts) if (m !== NONE) (posts.get(m) ?? posts.set(m, []).get(m)).push(new THREE.CylinderGeometry(r, r, y1 - y0, 8, 1, false).translate(x, (y0 + y1) / 2, z));
    for (const [m, list] of posts) add(mergeGeometries(list), plainFor(m), { cast: false });
    const still = new Map();
    for (const s of D.marks.shapes) {
      const geom = shaped(s), fin = finOf(s);
      if (!geom) continue;
      if (s.spin) {
        const pivot = new THREE.Group();
        pivot.position.set(s.x, s.y, s.z), g.add(pivot), pivot.add(new THREE.Mesh(geom, oldFor(fin)));
        E.spinners.push({ pivot, axis: s.axis ?? "y", w: s.spin });
      } else (still.get(fin) ?? still.set(fin, []).get(fin)).push(geom.translate(s.x, s.y, s.z));
    }
    for (const [fin, list] of still) add(mergeGeometries(list.map((x) => { for (const k of Object.keys(x.attributes)) if (!["position", "normal", "color"].includes(k)) x.deleteAttribute(k); return x; })), oldFor(fin), { cast: false });
    // the launch pads (near and far): a glowing disc and a ring that pulses
    const pad = adder(E.group);
    for (const q of D.marks.pads) {
      pad(new THREE.CylinderGeometry(q.r, q.r, 0.16, 24).translate(q.x, q.y + 0.08, q.z), padMat);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(q.r + 0.15, 0.07, 6, 28).rotateX(Math.PI / 2), padRing);
      ring.position.set(q.x, q.y + 0.2, q.z);
      E.group.add(ring);
      pad(new THREE.ConeGeometry(0.32, 0.8, 3).rotateX(Math.PI / 2).rotateY(q.yaw).translate(q.x + Math.sin(q.yaw) * q.r * 0.5, q.y + 0.22, q.z + Math.cos(q.yaw) * q.r * 0.5), padRing); // (an arrow toward where it throws you)
      E.pads.push({ ring, y: q.y });
    }
    E.built = true;
    g.updateMatrixWorld(true);
  }

  /** The place itself, a step at a time (each yield: a frame may pass). */
  function* steps(E) {
    const def = poiDef(E.p.poi), g = new THREE.Group(), D = dresser(def, { phone });
    g.visible = false;
    DRESS[E.p.poi]?.(D);
    yield;
    E.movers = yield* raise({ def, D, S, g, phone, shaped, finOf, alive: () => Boolean(root.parent) });
    E.near = g, E.group.add(g), g.updateMatrixWorld(true);
  }
  let shown = 0, near = 0, look = 0, slowest = 0, due = []; // (due: in view and not built yet, the nearest first)
  function sort(x, z) {
    (shown = near = 0), (due = []);
    for (const E of places) {
      const d = (E.d = Math.hypot(E.p.x - x, E.p.z - z) - E.p.r), see = d < SHOW;
      if (see && !E.built) due.push(E);
      if (d < AHEAD && !E.near && !E.steps) E.steps = steps(E);
      E.group.visible = see && E.built;
      if (!E.group.visible) continue;
      shown++;
      const on = Boolean(E.near) && d < NEAR + (E.near?.visible ? 25 : 0);
      if (E.near) E.near.visible = on;
      E.far.visible = !on;
      if (on) near++;
    }
    due.sort((p, q) => p.d - q.d);
  }
  const step = (E) => { if (E.steps.next().done) (E.steps = null), (look = 0); };
  return {
    root,
    update(dt, t, x, z) {
      if ((look -= dt) <= 0) (look = 0.5), sort(x, z);
      if (due.length) buildFar(due.shift()), (look = 0); // (one a picture: from the air a dozen come into view at once)
      let next = null;
      for (const E of places) if (E.steps && (!next || E.d < next.d)) next = E;
      if (next) { const t0 = performance.now(); step(next); slowest = Math.max(slowest, performance.now() - t0); }
      for (const E of places) {
        if (!E.group.visible) continue;
        if (E.near?.visible) turnAll(E.movers, t);
        else for (const S of E.spinners) S.pivot.rotation[S.axis] = t * S.w;
        for (const P of E.pads) { const k = 0.5 + 0.5 * Math.sin(t * 4); P.ring.position.y = P.y + 0.2 + k * 0.5; P.ring.scale.setScalar(1 + k * 0.25); }
      }
    },
    settle(x, z) { sort(x, z); for (const E of due) buildFar(E); for (const E of places) while (E.steps) step(E); sort(x, z); },
    stats: () => ({ built: places.filter((E) => E.built).length, shown, near, ms: +slowest.toFixed(1) }),
    dispose() {
      scene.remove(root);
      root.traverse((o) => { o.geometry?.dispose?.(); if (o.userData.own) o.material.map.dispose(), o.material.dispose(); });
      S.dispose();
      for (const m of [...plain.values(), ...old.values(), padMat, padRing]) m.dispose();
    },
  };
}
