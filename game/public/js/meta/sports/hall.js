// An indoor ground's roof from the inside (venue.js: hockey, basketball): dark panelled deck, steel trusses with their
// webs, purlins between them, a catwalk ring, rows of high-bay lights aimed at the floor, and a scoreboard hung over the
// middle, four screens and a ring of lights round its foot, on cables.
//
//   const H = yield* hallSteps(st, { top, map, melt })   → { group, lampSpots }
//   `map`: the big screens' picture (gatehouse.js tex); `melt`: what's near the camera steps aside (venue.js)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);
/** A round steel bar from a to b. */
function bar(out, a, b, r) {
  const L = A.fromArray(a).distanceTo(B.fromArray(b));
  Q.setFromUnitVectors(UP, B.clone().sub(A).divideScalar(L));
  out.push(new THREE.CylinderGeometry(r, r, L, 7, 1, true).applyMatrix4(M.compose(A.clone().add(B).multiplyScalar(0.5), Q, ONE)));
}

/** In short steps (engine/breath.js). */
export function* hallSteps(st, { top, map, melt = (m) => m }) {
  const b = st.bowl, g = new THREE.Group(), rx = b.ax + b.depth + 1.25, rz = b.az + b.depth + 1.25, rise = b.roof - top, steel = [], lampSpots = [];
  // how far out the deck is at height y (its plan is an oval)
  const reach = (y) => Math.sqrt(Math.max(0, 1 - ((y - top) / rise) ** 2));
  const deck = new THREE.SphereGeometry(1, 72, 20, 0, Math.PI * 2, 0, Math.PI / 2).scale(rx, rise, rz).translate(0, top - 0.05, 0);
  const skin = new THREE.MeshStandardMaterial({ color: "#26332a", roughness: 0.92, side: THREE.BackSide });
  skin.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vDeck;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDeck = position;");
    // corrugated sheets, a seam every four metres
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vDeck;").replace("#include <color_fragment>", `#include <color_fragment>
      float w = fwidth(vDeck.x) + 1e-4, seam = smoothstep(0.03, 0.03 + 2.0 * fwidth(vDeck.z) + 0.01, abs(fract(vDeck.z / 4.0) - 0.5) * 4.0);
      diffuseColor.rgb *= mix(1.0, 0.82 + 0.18 * sin(vDeck.x * 20.0), smoothstep(0.12, 0.03, w)) * mix(0.55, 1.0, seam);`);
  };
  skin.customProgramCacheKey = () => "hallDeck1";
  const roof = new THREE.Mesh(deck, skin);
  roof.name = "hall-deck";
  g.add(roof);

  // the trusses: across the hall, a bay of about 5.5 m apart
  const y0 = top + rise * 0.3, y1 = top + rise * 0.3 + 1.5, bays = Math.max(4, Math.round((rz * 1.7) / 5.5)), zs = [];
  for (let i = 0; i <= bays; i++) zs.push(-rz * 0.85 + (i / bays) * rz * 1.7);
  const spans = zs.map((z) => rx * Math.sqrt(Math.max(0, reach(y1) ** 2 - (z / rz) ** 2)));
  for (const [i, z] of zs.entries()) {
    yield;
    const X = spans[i] - 0.3;
    if (X < 3) continue;
    bar(steel, [-X, y0, z], [X, y0, z], 0.075);
    bar(steel, [-X, y1, z], [X, y1, z], 0.075);
    const n = Math.max(4, Math.round((2 * X) / 1.9));
    for (let k = 0; k < n; k++) {
      const x0 = -X + (k / n) * 2 * X, x1 = -X + ((k + 1) / n) * 2 * X, m = (x0 + x1) / 2;
      bar(steel, [x0, y0, z], [m, y1, z], 0.035), bar(steel, [m, y1, z], [x1, y0, z], 0.035);
    }
    // a row of lights under every truss, over the floor and a little beyond it
    const W = Math.min(X - 1, b.ax + 3), c = Math.max(2, Math.round(W / 2.4));
    if (Math.abs(z) < b.az + 4) for (let k = -c; k <= c; k++) lampSpots.push([(k / c) * W, y0 - 0.42, z, (k / c) * W * 0.6, 0, z * 0.8]);
  }
  yield;
  // the purlins that tie them, and the catwalk's two rails down either side
  for (const f of [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]) {
    const x = f * rx * 0.9, Z = rz * Math.sqrt(Math.max(0, reach(y1) ** 2 - (x / rx) ** 2)) - 0.4;
    if (Z > 3) bar(steel, [x, y1 + 0.06, -Z], [x, y1 + 0.06, Z], 0.05);
  }
  const walk = [];
  for (const s of [-1, 1]) {
    const x = s * Math.min(b.ax + 2.5, rx * 0.62), Z = Math.min(b.az + 6, rz * 0.72);
    walk.push(new THREE.BoxGeometry(0.9, 0.06, Z * 2).translate(x, y0 + 0.12, 0));
    for (const e of [-0.45, 0.45]) for (const h of [0.6, 1.1]) bar(steel, [x + e, y0 + 0.12 + h, -Z], [x + e, y0 + 0.12 + h, Z], 0.022);
  }
  const metal = melt(new THREE.MeshStandardMaterial({ color: "#8d9a90", roughness: 0.45, metalness: 0.7 }), "hallSteel", 5);
  g.add(new THREE.Mesh(mergeGeometries(steel), metal), new THREE.Mesh(mergeGeometries(walk), melt(new THREE.MeshStandardMaterial({ color: "#1a241d", roughness: 0.8 }), "hallWalk", 5)));

  yield;
  // the scoreboard over the middle: four screens in a dark case, lights round its foot, four cables
  const w = Math.min(6.4, b.ax * 0.42), h = w * 0.5, y = Math.max(top - 1.2, y0 - 4.6), cased = [], faces = [], ropes = [], glow = [];
  cased.push(new THREE.BoxGeometry(w + 0.3, 0.22, w + 0.3).translate(0, y + h / 2 + 0.11, 0), new THREE.BoxGeometry(w + 0.3, 0.22, w + 0.3).translate(0, y - h / 2 - 0.11, 0), new THREE.BoxGeometry(w - 0.1, h, w - 0.1).translate(0, y, 0));
  for (let k = 0; k < 4; k++) {
    const turn = (q) => q.rotateY((k * Math.PI) / 2);
    faces.push(turn(new THREE.PlaneGeometry(w - 0.1, h - 0.06).translate(0, 0, w / 2)).translate(0, y, 0));
    glow.push(turn(new THREE.BoxGeometry(w + 0.34, 0.07, 0.03).translate(0, 0, w / 2 + 0.16)).translate(0, y - h / 2 - 0.11, 0), turn(new THREE.BoxGeometry(w + 0.34, 0.07, 0.03).translate(0, 0, w / 2 + 0.16)).translate(0, y + h / 2 + 0.11, 0));
    cased.push(turn(new THREE.BoxGeometry(0.16, h, 0.16).translate(w / 2 + 0.02, 0, w / 2 + 0.02)).translate(0, y, 0));
    const sx = k & 1 ? 1 : -1, sz = k & 2 ? 1 : -1;
    bar(ropes, [sx * w * 0.4, y + h / 2, sz * w * 0.4], [sx * w * 0.55, y0, sz * w * 0.55], 0.018);
  }
  const near = 9;
  g.add(
    new THREE.Mesh(mergeGeometries(cased), melt(new THREE.MeshStandardMaterial({ color: "#0f1711", roughness: 0.4, metalness: 0.6 }), "hallCase", near)),
    new THREE.Mesh(mergeGeometries(faces), melt(new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.3, 1.3, 1.3) }), "hallScreen", near)),
    new THREE.Mesh(mergeGeometries(glow), melt(new THREE.MeshBasicMaterial({ color: new THREE.Color("#c6f000").multiplyScalar(1.8) }), "hallGlow", near)),
    new THREE.Mesh(mergeGeometries(ropes), metal),
  );
  g.traverse((o) => (o.castShadow = false));
  return { group: g, lampSpots };
}
