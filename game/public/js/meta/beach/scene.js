// Sendy Beach drawn (beach/layout.js says where): umbrellas, towels, loungers, sandcastles with their buckets and spades,
// coolers, rows of striped beach huts, palm clumps (palm.js), volleyball courts, lifeguard towers,
// surf racks, cornhole boards and tetherball poles, in the toy finish (mats.js). Every kind is one model, unit-sized with
// its foot at the origin and its front (+z) to the sea, coloured per vertex; its pure-white parts take each one's own
// accent (the instance colour), so a striped umbrella or hut comes in every colour from one mesh.
//
// The ring is cut into sectors by bearing, each one a few InstancedMeshes (one a kind) streamed by distance
// (stream.js: built when you come near, one sector a frame at most, let go a while after you leave); colliders for the
// solid ones are added once (huts, towers, loungers and castles can be stood on).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { glowColor, neon, paint, withRim, PAL } from "../mats.js";
import { PALM_NEON, palmGeos } from "../palm.js";
import { plainGeo as clean } from "../../helpers.js";

const TAU = Math.PI * 2;
const OFF = "#f4f1e8"; // (off-white: stays white; pure #ffffff takes the accent)
const ACC = "#ffffff";
/** The sectors round the ring (by bearing) and how near a sector's things are drawn (m, before the tier's and the render distance's scale). */
export const BEACH_DRAW = { sectors: 36, near: 210 };

// --- the models ------------------------------------------------------------------------------------------------------------
/** A part: geometry g painted `color`, turned (rx, ry, rz), then moved to (x, y, z). */
function part(g, color, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  return paint(clean(g), color);
}
/** Colours each triangle of g by its middle's angle round y: n stripes, a then b. */
function stripes(g, n, a, b) {
  const p = g.attributes.position, ca = new THREE.Color(a), cb = new THREE.Color(b), col = new Float32Array(p.count * 3);
  for (let t = 0; t < p.count; t += 3) {
    const mx = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3, mz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3;
    const c = Math.floor((((Math.atan2(mz, mx) + TAU) % TAU) / TAU) * n) % 2 ? cb : ca;
    for (let v = t; v < t + 3; v++) (col[v * 3] = c.r), (col[v * 3 + 1] = c.g), (col[v * 3 + 2] = c.b);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
const cyl = (rt, rb, h, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const merge = (parts) => mergeGeometries(parts);

const MODELS = {
  umbrella: () => {
    const canopy = stripes(clean(new THREE.ConeGeometry(1.45, 0.5, 16, 1)), 8, ACC, OFF).translate(0, 2.25, 0);
    return merge([part(cyl(0.035, 0.035, 2.4, 6), OFF, [0, 1.2, 0]), canopy, part(new THREE.SphereGeometry(0.06, 6, 4), ACC, [0, 2.52, 0]), part(cyl(0.12, 0.14, 0.06, 8), "#cfc7b4", [0, 0.03, 0])]);
  },
  towel: () => merge([part(box(0.95, 0.025, 1.85), ACC, [0, 0.013, 0]), part(box(0.96, 0.03, 0.16), OFF, [0, 0.014, 0.6]), part(box(0.96, 0.03, 0.16), OFF, [0, 0.014, -0.6])]),
  lounger: () => {
    // (feet to the sea, +z; the backrest raised behind)
    const g = [part(box(0.66, 0.07, 1.25), ACC, [0, 0.34, 0.3]), part(box(0.66, 0.07, 0.75), ACC, [0, 0.58, -0.55], [0.75, 0, 0])];
    for (const [x, z] of [[-0.3, 0.85], [0.3, 0.85], [-0.3, -0.3], [0.3, -0.3]]) g.push(part(cyl(0.025, 0.025, 0.32, 5), OFF, [x, 0.16, z]));
    g.push(part(box(0.7, 0.04, 0.04), OFF, [0, 0.3, 0.92]), part(box(0.04, 0.7, 0.04), OFF, [-0.31, 0.36, -0.72]), part(box(0.04, 0.7, 0.04), OFF, [0.31, 0.36, -0.72]));
    return merge(g);
  },
  castle: () => {
    const sand = "#d8bd86", dark = "#c4a46d";
    const g = [part(cyl(1.15, 1.35, 0.25, 14), dark, [0, 0.12, 0]), part(cyl(0.42, 0.5, 0.75, 10), sand, [0, 0.62, 0]), part(cyl(0.3, 0.42, 0.25, 10), sand, [0, 1.12, 0])];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + TAU / 8, x = Math.cos(a) * 0.82, z = Math.sin(a) * 0.82;
      g.push(part(cyl(0.2, 0.27, 0.5, 8), sand, [x, 0.5, z]), part(new THREE.ConeGeometry(0.22, 0.25, 8), dark, [x, 0.87, z]));
      const b = a + TAU / 8, wx = Math.cos(b) * 0.6, wz = Math.sin(b) * 0.6;
      g.push(part(box(0.9, 0.28, 0.12), sand, [wx, 0.39, wz], [0, -b + Math.PI / 2, 0]));
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      g.push(part(box(0.12, 0.12, 0.12), sand, [Math.cos(a) * 0.36, 1.3, Math.sin(a) * 0.36]));
    }
    g.push(part(cyl(0.012, 0.012, 0.5, 4), OFF, [0, 1.5, 0]), part(box(0.02, 0.16, 0.26), ACC, [0, 1.66, 0.13]));
    return merge(g);
  },
  bucket: () => {
    const g = [part(cyl(0.17, 0.13, 0.26, 12), ACC, [0, 0.13, 0]), part(new THREE.TorusGeometry(0.16, 0.012, 4, 10, Math.PI), OFF, [0, 0.26, 0], [0, Math.PI / 2, 0])];
    g.push(part(cyl(0.015, 0.015, 0.55, 5), "#ffe14a", [0.35, 0.02, 0.05], [0, 0, Math.PI / 2]), part(box(0.16, 0.02, 0.2), "#ffe14a", [0.68, 0.02, 0.05]));
    return merge(g);
  },
  cooler: () => merge([part(box(0.62, 0.36, 0.4), ACC, [0, 0.18, 0]), part(box(0.64, 0.08, 0.42), OFF, [0, 0.4, 0]), part(box(0.3, 0.03, 0.05), OFF, [0, 0.46, 0])]),
  hut: () => {
    const g = [];
    for (let i = 0; i < 5; i++) g.push(part(box(0.44, 2.3, 2.0), i % 2 ? OFF : ACC, [-0.88 + i * 0.44, 1.4, 0]));
    g.push(part(box(1.3, 0.12, 2.3), OFF, [-0.6, 2.87, 0], [0, 0, 0.55]), part(box(1.3, 0.12, 2.3), OFF, [0.6, 2.87, 0], [0, 0, -0.55]));
    // the gables: a triangular prism under the roof, front to back
    g.push(paint(clean(new THREE.CylinderGeometry(1.27, 1.27, 2.0, 3).rotateX(-Math.PI / 2).scale(1, 0.35, 1).translate(0, 2.77, 0)), ACC));
    g.push(part(box(1.0, 0.04, 0.04), OFF, [0, 2.75, 1.13]), part(box(2.2, 0.02, 0.02), OFF, [0, 3.18, 0]));
    g.push(part(box(0.78, 1.7, 0.04), "#3a2b4a", [0, 1.1, 1.01]), part(new THREE.CircleGeometry(0.16, 10), "#9fe0ff", [0, 2.25, 1.02]));
    g.push(part(box(2.4, 0.1, 2.3), "#a8825a", [0, 0.25, 0.1]), part(box(1.0, 0.08, 0.5), "#a8825a", [0, 0.1, 1.35]));
    for (const [x, z] of [[-1.05, -0.9], [1.05, -0.9], [-1.05, 1.05], [1.05, 1.05]]) g.push(part(cyl(0.06, 0.06, 0.3, 5), "#8a6a45", [x, 0.12, z]));
    return merge(g);
  },
  volley: () => {
    const g = [part(cyl(0.06, 0.07, 2.6, 8), OFF, [-4.8, 1.3, 0]), part(cyl(0.06, 0.07, 2.6, 8), OFF, [4.8, 1.3, 0])];
    g.push(part(box(9.4, 0.9, 0.02), "#1d2719", [0, 1.98, 0]), part(box(9.4, 0.08, 0.04), OFF, [0, 2.45, 0]), part(box(9.4, 0.04, 0.03), OFF, [0, 1.52, 0]));
    for (let i = -4; i <= 4; i++) g.push(part(box(0.02, 0.9, 0.025), "#2c3a26", [i, 1.98, 0]));
    // the court's lines on the sand (8 m by 16), in its accent
    for (const x of [-4, 4]) g.push(part(box(0.07, 0.02, 16), ACC, [x, 0.03, 0]));
    for (const z of [-8, 8]) g.push(part(box(8.07, 0.02, 0.07), ACC, [0, 0.03, z]));
    g.push(part(new THREE.SphereGeometry(0.11, 10, 8), "#ffe14a", [1.4, 0.11, -3.2]));
    return merge(g);
  },
  tower: () => {
    const g = [];
    for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) g.push(part(cyl(0.07, 0.09, 2.25, 6), OFF, [x * 1.04, 1.1, z * 1.04], [z * 0.035, 0, -x * 0.035]));
    g.push(part(box(2.0, 0.12, 2.1), "#a8825a", [0, 2.2, 0.05]), part(box(1.6, 1.25, 1.3), ACC, [0, 2.9, -0.2]), part(box(1.0, 0.6, 0.04), "#9fe0ff", [0, 3.05, 0.46]));
    g.push(part(box(2.1, 0.1, 1.9), OFF, [0, 3.6, -0.15]), part(box(0.05, 0.9, 2.0), OFF, [-0.98, 2.7, 0.05]), part(box(0.05, 0.9, 2.0), OFF, [0.98, 2.7, 0.05]));
    // the ladder down the front, a flag, the ring buoy
    for (const x of [-0.3, 0.3]) g.push(part(box(0.05, 2.4, 0.05), OFF, [x, 1.1, 1.45], [-0.32, 0, 0]));
    for (let i = 0; i < 6; i++) g.push(part(box(0.6, 0.04, 0.05), OFF, [0, 0.2 + i * 0.36, 1.73 - i * 0.12]));
    g.push(part(cyl(0.02, 0.02, 1.5, 4), OFF, [0.85, 4.3, -0.8]), part(box(0.02, 0.4, 0.6), ACC, [0.85, 4.8, -0.5]));
    g.push(part(new THREE.TorusGeometry(0.26, 0.07, 6, 14), "#ff3b3b", [-0.6, 2.65, 0.5]));
    return merge(g);
  },
  rack: () => {
    const g = [part(box(0.08, 1.9, 0.08), "#8a6a45", [-1.4, 0.95, -0.3], [0.18, 0, 0]), part(box(0.08, 1.9, 0.08), "#8a6a45", [1.4, 0.95, -0.3], [0.18, 0, 0])];
    g.push(part(box(2.9, 0.08, 0.08), "#8a6a45", [0, 1.75, -0.45]), part(box(2.9, 0.08, 0.08), "#8a6a45", [0, 0.25, 0.05]));
    const boards = [ACC, OFF, ACC, "#ffb340"];
    boards.forEach((c, i) => {
      const b = new THREE.CapsuleGeometry(0.24, 1.6, 4, 8).scale(1, 1, 0.16);
      g.push(part(b, c, [-1.0 + i * 0.66, 1.15, -0.12], [-0.22, 0, 0]), part(box(0.03, 1.7, 0.012), OFF, [-1.0 + i * 0.66, 1.15, -0.06], [-0.22, 0, 0]));
    });
    return merge(g);
  },
  cornhole: () => {
    const g = [part(box(0.62, 0.05, 1.22), ACC, [0, 0.19, 0], [0.25, 0, 0]), part(new THREE.CircleGeometry(0.08, 12), "#141a12", [0, 0.3, -0.33], [-Math.PI / 2 + 0.25, 0, 0])];
    g.push(part(box(0.04, 0.33, 0.04), OFF, [-0.28, 0.16, -0.55]), part(box(0.04, 0.33, 0.04), OFF, [0.28, 0.16, -0.55]));
    for (const [x, z, c] of [[0.12, 0.1, ACC], [-0.15, 0.25, OFF], [0.4, 0.9, ACC]]) g.push(part(box(0.15, 0.04, 0.15), c, [x, z === 0.9 ? 0.02 : 0.27 - z * 0.25, z]));
    return merge(g);
  },
  tether: () => {
    const top = 3.0, ball = [0.55, 1.6, 0.3];
    const g = [part(cyl(0.045, 0.05, top, 6), OFF, [0, top / 2, 0]), part(cyl(0.18, 0.22, 0.08, 10), "#cfc7b4", [0, 0.04, 0])];
    const dx = ball[0], dy = ball[1] - top, dz = ball[2], L = Math.hypot(dx, dy, dz);
    const rope = new THREE.CylinderGeometry(0.008, 0.008, L, 4).translate(0, -L / 2, 0);
    rope.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(dx, dy, dz).normalize())).translate(0, top, 0);
    g.push(paint(clean(rope), OFF), part(new THREE.SphereGeometry(0.13, 10, 8), ACC, ball));
    return merge(g);
  },
  palm: () => palmGeos("light").satin,
};
// each kind's colliders, in its own frame (y over its foot): boxes [hw, hd, y1, walk] or circles [r, y1]
const SOLID = {
  umbrella: { circle: [0.1, 2.4] },
  lounger: { box: [0.36, 0.95, 0.42, true] },
  castle: { circle: [0.9, 0.85, true] },
  cooler: { box: [0.32, 0.22, 0.44, true] },
  hut: { box: [1.2, 1.15, 3.3, true] },
  palm: { circle: [0.3, 5] },
  tower: { box: [1.05, 1.05, 3.65, true] },
  rack: { box: [1.45, 0.5, 1.8, false] },
  cornhole: { box: [0.32, 0.62, 0.32, true] },
  tether: { circle: [0.06, 3] },
};
const TALL = new Set(["umbrella", "hut", "palm", "tower", "volley", "rack"]); // (they cast shadows on the better tiers)

/** The beach's material: the toy finish, vertex colours, its pure-white parts in each one's own accent. */
function accentMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
  m.name = "beach";
  withRim(m, PAL.white, 0.22);
  const rim = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    rim(sh, r);
    sh.vertexShader = sh.vertexShader.replace(
      "#include <color_vertex>",
      `vColor = vec4(1.0);
      vColor.rgb *= color;
      #ifdef USE_INSTANCING_COLOR
        if (min(color.r, min(color.g, color.b)) > 0.995) vColor.rgb = instanceColor.rgb;
      #endif`,
    );
  };
  m.customProgramCacheKey = () => "beachAccent";
  return m;
}

/**
 * Draws layout L (beach/layout.js) into scene; meta: world.js's api (stream, colliders, engine). Returns
 * { group, sectors, geos, stats(), dispose() }.
 */
export function buildBeach(L, meta) {
  const group = new THREE.Group();
  group.name = "sendy-beach";
  meta.scene.add(group);
  const mat = accentMaterial(), palmLights = neon("#ffffff", 1, { vertexColors: true, name: "beach-palm" });
  const geos = {};
  const geo = (kind) => (geos[kind] ??= MODELS[kind]());
  const [cx, cz] = L.center, N = BEACH_DRAW.sectors;
  // the sectors: each thing goes in the one its bearing falls in
  const sectors = Array.from({ length: N }, (_, i) => ({ i, byKind: new Map(), box: [Infinity, Infinity, -Infinity, -Infinity], meshes: [] }));
  for (const it of L.items) {
    const th = (Math.atan2(it.z - cz, it.x - cx) + TAU) % TAU, S = sectors[Math.floor((th / TAU) * N) % N];
    if (!S.byKind.has(it.kind)) S.byKind.set(it.kind, []);
    S.byKind.get(it.kind).push(it);
    const b = S.box;
    (b[0] = Math.min(b[0], it.x - it.r)), (b[1] = Math.min(b[1], it.z - it.r)), (b[2] = Math.max(b[2], it.x + it.r)), (b[3] = Math.max(b[3], it.z + it.r));
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  function buildSector(S) {
    const shadows = (meta.engine?.tier ?? 3) >= 2;
    for (const [kind, list] of S.byKind) {
      const im = new THREE.InstancedMesh(geo(kind), mat, list.length);
      im.name = `beach-${kind}-${S.i}`;
      list.forEach((it, k) => {
        q.setFromAxisAngle(up, it.ry);
        im.setMatrixAt(k, m4.compose(p.set(it.x, it.y, it.z), q, s.setScalar(it.s)));
        im.setColorAt(k, col.set(it.c));
      });
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = shadows && TALL.has(kind);
      S.meshes.push(im);
      group.add(im);
      if (kind === "palm") {
        // their neon: the rings up the trunk and the coconuts, stood where they stand
        const lights = new THREE.InstancedMesh(palmGeos("light", glowColor(PALM_NEON.magenta)).neon, palmLights, list.length);
        lights.name = `beach-palm-lights-${S.i}`;
        lights.instanceMatrix = im.instanceMatrix;
        lights.computeBoundingSphere();
        S.meshes.push(lights);
        group.add(lights);
      }
    }
  }
  function dropSector(S) {
    for (const im of S.meshes) im.removeFromParent(), im.dispose();
    S.meshes.length = 0;
  }
  for (const S of sectors) {
    if (!S.byKind.size) continue;
    S.entry = meta.stream.add({
      id: `beach-${S.i}`,
      bounds: S.box,
      y: 8,
      near: BEACH_DRAW.near,
      build: () => buildSector(S),
      show: (st) => {
        for (const im of S.meshes) im.visible = st === "full";
      },
      drop: () => dropSector(S),
    });
  }
  // the solid ones: stood on, walked round
  const cols = [];
  for (const it of L.items) {
    const D = SOLID[it.kind];
    if (!D) continue;
    if (D.box) {
      const [hw, hd, y1, walk] = D.box;
      cols.push(meta.colliders.box({ x: it.x, z: it.z, ry: it.ry, hw: hw * it.s, hd: hd * it.s, y0: it.y - 0.3, y1: it.y + y1 * it.s, walk, tag: `beach-${it.kind}` }));
    } else {
      const [r, y1, walk = false] = D.circle;
      cols.push(meta.colliders.circle({ x: it.x, z: it.z, r: r * it.s, y0: it.y - 0.3, y1: it.y + y1 * it.s, walk, tag: `beach-${it.kind}` }));
    }
  }
  for (const it of L.items.filter((i) => i.kind === "volley"))
    for (const x of [-4.8, 4.8]) cols.push(meta.colliders.circle({ x: it.x + Math.cos(it.ry) * x, z: it.z - Math.sin(it.ry) * x, r: 0.09, y0: it.y - 0.3, y1: it.y + 2.6, tag: "beach-volley" }));
  return {
    group,
    sectors,
    geos,
    colliders: cols,
    /** Tests and the console: what's drawn now. */
    stats() {
      const full = sectors.filter((S) => S.meshes.length && S.meshes[0].visible);
      return { items: L.items.length, balls: L.balls.length, sectors: sectors.filter((S) => S.byKind.size).length, full: full.length, meshes: full.reduce((n, S) => n + S.meshes.length, 0), instances: full.reduce((n, S) => n + S.meshes.reduce((k, m) => k + m.count, 0), 0) };
    },
    dispose() {
      for (const S of sectors) S.entry?.remove?.(), dropSector(S);
      for (const c of cols) meta.colliders.remove(c);
      for (const g of Object.values(geos)) g.dispose();
      group.removeFromParent();
    },
  };
}
