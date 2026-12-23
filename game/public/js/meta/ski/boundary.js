// The ski area boundary (UNIVERSE.md §4 "The mountains and the ski resort"): the world's edge on the tops of the ski
// mountains (edge.js: every area's crest, joined area to area), marked the way a resort marks its own: a rope line on
// orange and black poles every 12 m all the way round, just past where you stop, and an "Out of Bounds" sign every
// fifteen poles facing in. The orange glows a little, so it reads at night. Everything instanced: four draws for the
// whole line.
//
//   const B = createBoundary({ scene, center, groundAt }); B.dispose()
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { edgeOf } from "../edge.js";

const GAP = 12; // m between poles
const SIGN_EVERY = 15; // poles between signs
const POLE_H = 1.7;

/** A pole in bands of orange and black (vertex colours), its foot at the origin. */
function poleGeometry() {
  const parts = [];
  const bands = 6, h = POLE_H / bands;
  for (let i = 0; i < bands; i++) {
    const g = new THREE.CylinderGeometry(0.05, 0.055, h, 8).translate(0, h * (i + 0.5), 0).toNonIndexed();
    const c = new THREE.Color(i % 2 ? "#16121f" : "#ff7a1a");
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < col.length; k += 3) (col[k] = c.r), (col[k + 1] = c.g), (col[k + 2] = c.b);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

/** The sign's face: a canvas in the game's style (dark panel, orange frame, the words). */
function signTexture() {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const g = cv.getContext("2d");
  g.fillStyle = "#141a12";
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = "#ff7a1a";
  g.lineWidth = 14;
  g.strokeRect(7, 7, 498, 242);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#ff7a1a";
  g.font = "800 46px system-ui, sans-serif";
  g.fillText("⛔ SKI AREA BOUNDARY", 256, 86, 470);
  g.fillStyle = "#f4ecff";
  g.font = "800 60px system-ui, sans-serif";
  g.fillText("OUT OF BOUNDS", 256, 168, 470);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * @param o.scene     where it goes
 * @param o.center    the islands' centre [x, z] (the ring's)
 * @param o.groundAt  the ground as drawn (ski/scene.js): where each pole stands
 */
export function createBoundary({ scene, center: [cx, cz], groundAt }) {
  const group = new THREE.Group();
  group.name = "ski-boundary";
  scene.add(group);
  // the poles: along the edge, 0.7 m out past it (you're held at the line, never at the rope), a whole number of gaps
  // to each side and one on every corner (mitred: the line's corners pushed out along both sides' normals)
  const E = edgeOf(cx, cz), C = E.pts, nC = C.length, OUT = 0.7;
  const normal = (i) => {
    const [ax, az] = C[i], [bx, bz] = C[(i + 1) % nC], L = Math.hypot(bx - ax, bz - az);
    return [(bz - az) / L, -(bx - ax) / L];
  };
  const corner = C.map(([x, z], i) => {
    const [px, pz] = normal((i + nC - 1) % nC), [qx, qz] = normal(i), mx = px + qx, mz = pz + qz, k = OUT / Math.max(0.5, (mx * px + mz * pz) / Math.hypot(mx, mz)) / Math.hypot(mx, mz);
    return [x + mx * k, z + mz * k];
  });
  const pts = [];
  for (let i = 0; i < nC; i++) {
    const [ax, az] = corner[i], [bx, bz] = corner[(i + 1) % nC], m = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / GAP)), [nx, nz] = normal(i);
    for (let j = 0; j < m; j++) {
      const x = ax + ((bx - ax) * j) / m, z = az + ((bz - az) * j) / m, g = groundAt(x, z);
      pts.push({ x, z, y: Number.isFinite(g) ? g : 0, nx, nz });
    }
  }
  const n = pts.length;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  const glow = { emissive: new THREE.Color("#ff7a1a"), emissiveIntensity: 0.55 };
  // the poles
  const poles = new THREE.InstancedMesh(poleGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, ...glow, emissiveIntensity: 0.28 }), n);
  pts.forEach((p, i) => poles.setMatrixAt(i, m4.makeTranslation(p.x, p.y - 0.15, p.z)));
  // the rope: a slight sag between pole tops (two straight pieces per span)
  const rope = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.035, 0.035).translate(0.5, 0, 0), new THREE.MeshStandardMaterial({ color: "#ff7a1a", roughness: 0.6, ...glow }), n * 2);
  const topY = POLE_H - 0.22;
  for (let i = 0; i < n; i++) {
    const A = pts[i], B = pts[(i + 1) % n];
    const ya = A.y - 0.15 + topY, yb = B.y - 0.15 + topY;
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, my = (ya + yb) / 2 - 0.18;
    for (const [k, [x0, y0, z0], [x1, y1, z1]] of [[0, [A.x, ya, A.z], [mx, my, mz]], [1, [mx, my, mz], [B.x, yb, B.z]]]) {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz);
      q.setFromUnitVectors(v.set(1, 0, 0), new THREE.Vector3(dx, dy, dz).normalize());
      rope.setMatrixAt(i * 2 + k, m4.compose(v.set(x0, y0, z0), q, s.set(len, 1, 1)));
    }
  }
  // the signs: a panel on two posts, facing in (toward the islands), every SIGN_EVERY poles (between two of them)
  const signs = [];
  for (let i = 0; i < n; i += SIGN_EVERY) {
    const A = pts[i], B = pts[(i + 1) % n];
    const x = (A.x + B.x) / 2 - A.nx * 0.6, z = (A.z + B.z) / 2 - A.nz * 0.6, g = groundAt(x, z);
    signs.push({ x, z, y: Number.isFinite(g) ? g : A.y, ry: Math.atan2(-A.nx, -A.nz) });
  }
  const panelGeo = new THREE.PlaneGeometry(2.2, 1.1).translate(0, 2.35, 0.06);
  const panels = new THREE.InstancedMesh(panelGeo, new THREE.MeshStandardMaterial({ map: signTexture(), emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.5 }), signs.length);
  panels.material.emissiveMap = panels.material.map;
  const postGeo = mergeGeometries([-0.95, 0.95].map((px) => new THREE.CylinderGeometry(0.05, 0.05, 2.9, 6).translate(px, 1.45, 0)).concat([new THREE.BoxGeometry(2.3, 1.2, 0.05).translate(0, 2.35, 0)]).map((g) => g.toNonIndexed()));
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: "#16121f", roughness: 0.6 }), signs.length);
  signs.forEach((sg, i) => {
    q.setFromAxisAngle(Y, sg.ry);
    m4.compose(v.set(sg.x, sg.y - 0.2, sg.z), q, s.set(1, 1, 1));
    panels.setMatrixAt(i, m4);
    posts.setMatrixAt(i, m4);
  });
  for (const [mesh, name] of [[poles, "ski-boundary-poles"], [rope, "ski-boundary-rope"], [panels, "ski-boundary-signs"], [posts, "ski-boundary-posts"]]) {
    mesh.name = name;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return {
    group,
    poles: n,
    signs: signs.length,
    dispose() {
      group.removeFromParent();
      group.traverse((o) => (o.geometry?.dispose?.(), o.material?.map?.dispose?.()));
    },
  };
}
