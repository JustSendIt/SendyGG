// The equipment on each ground, full size and in detail (venue.js; soccer's goals are goalnet.js's own):
//   hoops     a padded stand, its arm and braces, a framed glass board, a steel rim and a net that swishes
//   tennis    a net that sags to its strap, posts with a crank, the umpire's chair, a bench each side
//   volley    a taped net, striped antennas, padded posts, the referee's stand
//   hockey    white boards with a kick plate and a cap rail, panes of glass between posts, goals with nets
//   football  padded goosenecks and uprights with a ribbon on top, pylons at the end zones' corners
//   slugger   round foul poles with their screens, the backstop's net, bases, dugouts with a bench
//   const W = yield* wareSteps(sport, into)   → { group, goals: [createGoal …], update(dt, ball (the ground's frame), radius) } | null
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp } from "../../helpers.js";
import { createGoal, threads } from "./goalnet.js";
import { coreSamples } from "./scene.js";

const INK = "#141d16", STEEL = "#c9d1ca", WHITE = "#f4f7f0", LIME = "#9ee81f", GREEN = "#1f8a45", PAD = "#17673a";
const V = (a) => new THREE.Vector3(...a);

/** A box with its edges and corners rounded off by r: each corner of a finely cut cube is an eighth of a ball. */
function roundBox(w, h, d, r, cuts = 3) {
  const n = cuts * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed(), p = g.attributes.position, q = g.attributes.normal, N = new THREE.Vector3(), half = 0.5 / n;
  for (let i = 0; i < p.count; i++) {
    const s = [Math.sign(p.getX(i)), Math.sign(p.getY(i)), Math.sign(p.getZ(i))];
    N.set(p.getX(i) - s[0] * half, p.getY(i) - s[1] * half, p.getZ(i) - s[2] * half).normalize();
    p.setXYZ(i, s[0] * (w / 2 - r) + N.x * r, s[1] * (h / 2 - r) + N.y * r, s[2] * (d / 2 - r) + N.z * r), q.setXYZ(i, N.x, N.y, N.z);
  }
  return g;
}
/** A kit of parts, gathered by what they're made of: pads and paint, bare metal, glass, nets. */
function kitOf() {
  const lists = { soft: [], metal: [], glass: [] }, nets = [];
  const add = (kind, geo, hex) => {
    const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new THREE.Color(hex), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    lists[kind].push(g);
  };
  return {
    box: (hex, w, h, d, x, y, z, { r = 0.02, kind = "soft", ry = 0, rx = 0 } = {}) => add(kind, roundBox(w, h, d, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).rotateX(rx).rotateY(ry).translate(x, y, z), hex),
    rod: (hex, a, b, r, { kind = "metal", r2 = r } = {}) => {
      const A = V(a), B = V(b), L = A.distanceTo(B), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      add(kind, new THREE.CylinderGeometry(r2, r, L, 20).applyQuaternion(q).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex);
    },
    pipe: (hex, pts, r, { kind = "metal", closed = false, n = 40 } = {}) => add(kind, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V), closed, "centripetal"), n, r, 14, closed), hex),
    add,
    /** A net stretched between a top and a bottom edge, each a function of 0 … 1 → [x, y, z]; w, h its size in metres. */
    net(top, foot, w, h, { gap = 0.1, color = "#ffffff", mm = 1.6, n = 40, near = 0 } = {}) {
      const pos = [], uv = [], idx = [];
      for (let j = 0; j <= 6; j++) for (let i = 0; i <= n; i++) {
        const a = top(i / n), b = foot(i / n), k = j / 6;
        pos.push(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k), uv.push((i / n) * w, k * h);
        if (i < n && j < 6) { const q = j * (n + 1) + i; idx.push(q, q + n + 1, q + 1, q + 1, q + n + 1, q + n + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)), g.setIndex(idx), g.computeVertexNormals();
      const m = new THREE.Mesh(g, threads(gap, color, mm, near));
      m.renderOrder = 2;
      nets.push(m);
      return m;
    },
    *build(group, each = (m) => m) {
      const made = (list, mat, o = {}) => list.length && group.add(Object.assign(new THREE.Mesh(mergeGeometries(list), each(mat)), { castShadow: true, receiveShadow: true, ...o }));
      made(lists.soft, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
      yield;
      made(lists.metal, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.75 }));
      yield;
      made(lists.glass, new THREE.MeshPhysicalMaterial({ vertexColors: true, transparent: true, opacity: 0.14, roughness: 0.03, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }), { castShadow: false, receiveShadow: false, renderOrder: 3 });
      for (const m of nets) group.add(m);
    },
  };
}

const BUILD = {
  *hoops(K, W) {
    W.hoops = [];
    for (const s of [-1, 1]) {
      const z = (d) => s * d;
      // the stand: a weighted base in its padding, a leaning mast, the arm and its brace
      K.box(PAD, 1.15, 0.42, 1.9, 0, 0.23, z(15.35), { r: 0.08 });
      K.box(PAD, 0.52, 2.05, 0.44, 0, 1.2, z(14.72), { r: 0.11, rx: s * 0.05 });
      K.box(LIME, 0.53, 0.09, 0.45, 0, 1.62, z(14.74), { r: 0.03, rx: s * 0.05 });
      K.rod(INK, [0, 1.9, z(14.75)], [0, 3.2, z(14.55)], 0.11, { r2: 0.09 });
      yield;
      K.pipe(INK, [[0, 3.0, z(14.6)], [0, 3.42, z(14.3)], [0, 3.5, z(13.6)], [0, 3.45, z(12.93)]], 0.085);
      for (const x of [-1, 1]) K.rod(INK, [x * 0.08, 2.35, z(14.68)], [x * 0.5, 3.1, z(12.9)], 0.032), K.rod(INK, [x * 0.07, 3.42, z(14.0)], [x * 0.55, 3.78, z(12.88)], 0.026);
      yield;
      // the board: glass in a steel frame, a pad along its foot, the square over the rim
      K.box("#dff3ff", 1.76, 1.01, 0.03, 0, 3.425, z(12.8), { r: 0.01, kind: "glass" });
      for (const y of [2.91, 3.94]) K.box(STEEL, 1.84, 0.045, 0.06, 0, y, z(12.8), { kind: "metal", r: 0.012 });
      for (const x of [-0.9, 0.9]) K.box(STEEL, 0.045, 1.07, 0.06, x, 3.425, z(12.8), { kind: "metal", r: 0.012 });
      yield;
      K.box(GREEN, 1.88, 0.09, 0.1, 0, 2.89, z(12.8), { r: 0.04 });
      for (const x of [-0.295, 0.295]) K.box(WHITE, 0.05, 0.45, 0.012, x, 3.31, z(12.778), { r: 0.004 });
      for (const y of [3.095, 3.525]) K.box(WHITE, 0.64, 0.05, 0.012, 0, y, z(12.778), { r: 0.004 });
      yield;
      // the rim, its plate and braces
      const at = z(12.425);
      K.add("metal", new THREE.TorusGeometry(0.2286, 0.0105, 14, 48).rotateX(Math.PI / 2).translate(0, 3.05, at), LIME);
      K.box(LIME, 0.16, 0.12, 0.16, 0, 3.02, z(12.71), { kind: "metal", r: 0.015 });
      for (const x of [-1, 1]) K.rod(LIME, [x * 0.06, 2.99, z(12.72)], [x * 0.14, 3.04, z(12.6)], 0.009);
      yield;
      // its net: twelve loops narrowing to the foot, free to swing and to stretch
      const g = new THREE.CylinderGeometry(0.222, 0.128, 0.44, 48, 10, true).translate(0, -0.22, 0), p = g.attributes.position, u = g.attributes.uv;
      for (let i = 0; i < p.count; i++) { const k = -p.getY(i) / 0.44, r = 0.128 + 0.094 * (1 - k) ** 1.7, a = Math.atan2(p.getX(i), p.getZ(i)); p.setX(i, Math.sin(a) * r), p.setZ(i, Math.cos(a) * r); u.setXY(i, u.getX(i) * 12 + k * 3, u.getX(i) * 12 - k * 3); } // (slanted: diamonds)
      g.computeVertexNormals();
      const net = new THREE.Mesh(g, threads(1, "#ffffff", 34));
      net.position.set(0, 3.045, at), (net.renderOrder = 2), W.group.add(net);
      W.hoops.push({ net, x: 0, z: at, swing: [0, 0], v: [0, 0], pull: 0, pv: 0 });
      yield;
    }
  },
  *tennis(K) {
    const sag = (u) => 0.914 + 0.156 * Math.abs(2 * u - 1) ** 2, x = (u) => -6.4 + 12.8 * u;
    K.net((u) => [x(u), sag(u) - 0.05, 0], (u) => [x(u), 0.04, 0], 12.8, 0.9, { gap: 0.045, color: "#1a241d", mm: 1.3, n: 60 });
    // the white band folded over the cord, the strap in the middle
    const tape = [];
    for (let i = 0; i <= 24; i++) tape.push([x(i / 24), sag(i / 24) - 0.02, 0]);
    for (let i = 0; i < 24; i++) { const [a, b] = [tape[i], tape[i + 1]]; K.box(WHITE, Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.012, 0.065, 0.024, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, { r: 0.01 }); yield; }
    K.box(WHITE, 0.05, 0.9, 0.022, 0, 0.45, 0, { r: 0.008 });
    for (const s of [-1, 1]) {
      K.rod(GREEN, [s * 6.42, 0, 0], [s * 6.42, 1.09, 0], 0.045, { kind: "soft" });
      K.add("metal", new THREE.SphereGeometry(0.052, 20, 12).translate(s * 6.42, 1.1, 0), STEEL);
      K.rod(STEEL, [s * 6.42, 0.72, 0.04], [s * 6.42, 0.72, 0.15], 0.012), K.rod(STEEL, [s * 6.42, 0.72, 0.15], [s * 6.42, 0.6, 0.15], 0.01);
      yield;
    }
    // the umpire's chair: four splayed legs, rungs, the seat, its arms and a shade over it
    const cx = -7.9, top = 1.85, leg = (dx, dz) => K.rod(WHITE, [cx + dx * 1.5, 0, dz * 1.5], [cx + dx, top, dz], 0.03, { kind: "soft" });
    for (const dx of [-0.32, 0.32]) for (const dz of [-0.32, 0.32]) leg(dx, dz);
    for (let k = 1; k < 6; k++) { const y = k * 0.31, w = 0.48 - (0.16 * y) / top; K.rod(STEEL, [cx + w, y, -w], [cx + w, y, w], 0.018); }
    yield;
    K.box(GREEN, 0.74, 0.07, 0.7, cx, top + 0.03, 0, { r: 0.03 }), K.box(GREEN, 0.07, 0.72, 0.7, cx - 0.36, top + 0.42, 0, { r: 0.03 });
    yield;
    for (const dz of [-0.36, 0.36]) K.pipe(WHITE, [[cx - 0.34, top + 0.36, dz], [cx + 0.2, top + 0.36, dz], [cx + 0.34, top + 0.26, dz], [cx + 0.34, top, dz]], 0.02, { kind: "soft" }), K.rod(STEEL, [cx - 0.38, top, dz], [cx - 0.38, top + 1.65, dz], 0.016);
    yield;
    K.box(LIME, 1.15, 0.04, 1.0, cx + 0.06, top + 1.67, 0, { r: 0.018 });
    for (const s of [-1, 1]) yield, bench(K, -7.9, s * 3.4, 1.7, Math.PI / 2);
  },
  *volley(K) {
    K.net((u) => [-4.85 + 9.7 * u, 2.41, 0], (u) => [-4.85 + 9.7 * u, 1.45, 0], 9.7, 0.96, { gap: 0.1, color: "#141d16", mm: 1.7 });
    K.box(WHITE, 9.75, 0.07, 0.022, 0, 2.4, 0, { r: 0.01 }), K.box(WHITE, 9.75, 0.05, 0.02, 0, 1.46, 0, { r: 0.009 });
    for (const s of [-1, 1]) {
      K.box(WHITE, 0.05, 0.98, 0.024, s * 4.5, 1.93, 0, { r: 0.008 });
      yield;
      for (let k = 0; k < 18; k++) K.rod(k % 2 ? WHITE : GREEN, [s * 4.52, 1.44 + k * 0.1, 0.02], [s * 4.52, 1.54 + k * 0.1, 0.02], 0.009, { kind: "soft" });
      K.rod(STEEL, [s * 5.35, 0, 0], [s * 5.35, 2.55, 0], 0.05);
      yield;
      K.box(PAD, 0.3, 1.95, 0.3, s * 5.35, 1.0, 0, { r: 0.13 }), K.box(LIME, 0.305, 0.08, 0.305, s * 5.35, 1.7, 0, { r: 0.038 });
      for (const y of [2.4, 1.46]) K.rod(STEEL, [s * 4.85, y, 0], [s * 5.33, y, 0], 0.007);
    }
    yield;
    // the referee's stand by one post
    const x = 6.25;
    for (const dx of [-0.35, 0.35]) for (const dz of [-0.35, 0.35]) K.rod(WHITE, [x + dx * 1.35, 0, dz * 1.35], [x + dx, 1.25, dz], 0.028, { kind: "soft" });
    K.box(INK, 0.86, 0.06, 0.86, x, 1.28, 0, { r: 0.025 });
    for (let k = 1; k < 4; k++) K.rod(STEEL, [x + 0.46 - k * 0.03, k * 0.32, -0.4], [x + 0.46 - k * 0.03, k * 0.32, 0.4], 0.017);
    K.pipe(WHITE, [[x + 0.38, 1.3, -0.4], [x + 0.38, 2.15, -0.4], [x - 0.38, 2.2, -0.4], [x - 0.4, 2.2, 0], [x - 0.38, 2.2, 0.4], [x + 0.38, 2.15, 0.4], [x + 0.38, 1.3, 0.4]], 0.02, { kind: "soft", n: 90 });
  },
  *hockey(K, W) {
    const S = coreSamples({ ax: 13, az: 30, rc: 8.5 }, 20), P = S.map((s) => [s[0] + s[2] * 8.5, s[1] + s[3] * 8.5, s[2], s[3]]);
    // the boards: a rounded section carried round the rink; the kick plate and the cap rail each its own colour
    const ring = (section, hex, kind = "soft") => {
      const pos = [], idx = [], m = section.length;
      P.forEach(([x, z, nx, nz]) => section.forEach(([d, y]) => pos.push(x + nx * d, y, z + nz * d)));
      for (let i = 0; i < P.length; i++) for (let j = 0; j + 1 < m; j++) { const a = i * m + j, b = ((i + 1) % P.length) * m + j; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx);
      const o = g.toNonIndexed();
      o.computeVertexNormals(), o.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((o.attributes.position.count) * 2), 2));
      K.add(kind, o, hex);
    };
    const both = (sec, hex, kind) => (ring(sec, hex, kind), ring([...sec].reverse(), hex, kind)); // (seen from inside and out)
    yield;
    both([[0, 0.2], [0, 1.02]], WHITE), yield, both([[-0.012, 0], [-0.012, 0.2], [0, 0.205]], LIME), both([[-0.03, 1.02], [-0.035, 1.05], [-0.02, 1.075], [0.1, 1.075], [0.115, 1.05], [0.11, 1.02], [-0.03, 1.02]], GREEN), both([[0.1, 0], [0.1, 1.02]], INK);
    yield;
    both([[0.035, 1.07], [0.035, 2.75]], "#dff3ff", "glass");
    yield;
    // a post between every two panes, about 2.4 m apart
    let far = 0;
    P.forEach((p, i) => {
      const q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (; far < L; far += 2.4) { const k = far / L, x = p[0] + (q[0] - p[0]) * k + p[2] * 0.04, z = p[1] + (q[1] - p[1]) * k + p[3] * 0.04; K.box(STEEL, 0.035, 1.72, 0.035, x, 1.92, z, { kind: "metal", r: 0.008, ry: Math.atan2(p[2], p[3]) }); }
      far -= L;
    });
    for (const s of [-1, 1]) {
      const G = createGoal({ w: 1.83, h: 1.22, d: 1.0, r: 0.03, gap: 0.06, color: GREEN, thread: "#ffffff" });
      G.group.position.set(0, 0.045, s * 26), (G.group.rotation.y = s > 0 ? 0 : Math.PI);
      W.goals.push(G), W.group.add(G.group);
    }
  },
  *football(K, W) {
    for (const s of [-1, 1]) {
      const z = s * 60 * 0.9144, gold = "#d7f53a";
      K.box(PAD, 0.62, 2.0, 0.62, 0, 1.0, z + s * 1.95, { r: 0.26 }), K.box(LIME, 0.63, 0.1, 0.63, 0, 1.7, z + s * 1.95, { r: 0.045 });
      yield;
      K.pipe(gold, [[0, 0, z + s * 1.95], [0, 2.1, z + s * 1.95], [0, 2.85, z + s * 1.6], [0, 3.05, z + s * 0.9], [0, 3.05, z]], 0.085, { kind: "soft", n: 60 });
      K.rod(gold, [-2.88, 3.05, z], [2.88, 3.05, z], 0.075, { kind: "soft" });
      for (const x of [-2.82, 2.82]) K.rod(gold, [x, 3.05, z], [x, 13.7, z], 0.05, { kind: "soft" }), K.add("soft", new THREE.PlaneGeometry(0.06, 0.9, 1, 6).translate(x + 0.1, 13.4, z), LIME);
      yield;
      // pylons where the end zone's lines meet
      for (const x of [-24.38, 24.38]) for (const e of [50, 60]) K.box("#c6f000", 0.11, 0.46, 0.11, x + Math.sign(x) * 0.06, 0.25, s * e * 0.9144, { r: 0.03 });
    }
  },
  *slugger(K) {
    const home = -44;
    for (const s of [-1, 1]) {
      const x = s * 62 * Math.SQRT1_2 * 0.98, z = home + 62 * 0.98 * 0.9;
      K.rod("#d7f53a", [x, 0, z], [x, 14, z], 0.1, { kind: "soft" });
      K.net(() => [x - s * 0.1, 13.9, z], () => [x - s * 0.1, 3, z], 0.8, 10.9, { gap: 0.09, color: "#d7f53a", mm: 3, n: 2 });
      yield;
      // a dugout: a sunk bench behind a rail, a roof on posts
      const dx = s * 13.5, dz = home + 3.2, ry = s * -0.78;
      const put = (hex, w, h, d, lx, ly, lz, o = {}) => K.box(hex, w, h, d, dx + Math.cos(ry) * lx + Math.sin(ry) * lz, ly, dz - Math.sin(ry) * lx + Math.cos(ry) * lz, { ...o, ry });
      put(PAD, 8, 0.16, 2.4, 0, 2.35, -1.2, { r: 0.07 }), put(LIME, 8.02, 0.1, 0.06, 0, 2.35, 0.02, { r: 0.02 }), put(INK, 8, 2.3, 0.14, 0, 1.15, -2.3);
      yield;
      for (const e of [-3.9, 0, 3.9]) put(STEEL, 0.09, 2.3, 0.09, e, 1.15, -0.1, { kind: "metal" });
      put("#8a5a33", 7.4, 0.08, 0.42, 0, 0.5, -1.75, { r: 0.03 }), put("#8a5a33", 7.4, 0.4, 0.06, 0, 0.85, -1.98, { r: 0.02 });
      for (const y of [0.55, 1.05]) put(STEEL, 7.8, 0.05, 0.05, 0, y, 0, { kind: "metal", r: 0.02 });
    }
    yield;
    // the backstop: a tall net bowed round behind the plate, held by cables between five posts
    const arc = (u) => { const a = -0.62 + 1.24 * u; return [Math.sin(a) * 15, home + 6.5 - Math.cos(a) * 15]; };
    K.net((u) => { const [x, z] = arc(u); return [x, 8, z]; }, (u) => { const [x, z] = arc(u); return [x, 0.9, z]; }, 18.6, 7.1, { gap: 0.11, color: "#dfe7df", mm: 1.4, near: 16 });
    for (let k = 0; k <= 4; k++) { const [x, z] = arc(k / 4); K.rod(STEEL, [x, 0, z - 0.05], [x, 8.1, z - 0.05], 0.06); }
    yield;
    for (let k = 0; k < 14; k++) { yield; const a = arc(k / 14), b = arc((k + 1) / 14); K.rod(STEEL, [a[0], 8, a[1]], [b[0], 8, b[1]], 0.02), K.box(PAD, Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.05, 0.95, 0.16, (a[0] + b[0]) / 2, 0.48, (a[1] + b[1]) / 2, { r: 0.06, ry: -Math.atan2(b[1] - a[1], b[0] - a[0]) }); }
    for (const [x, z] of [[15.56, -28.44], [0, -12.89], [-15.56, -28.44]]) K.box(WHITE, 0.42, 0.1, 0.42, x, 0.075, z, { r: 0.04, ry: Math.PI / 4 });
    yield;
    // the plate, set flush; the mound's rubber
    const p = new THREE.Shape([[0, -0.3], [0.215, -0.09], [0.215, 0.15], [-0.215, 0.15], [-0.215, -0.09]].map(([x, z]) => new THREE.Vector2(x, z)));
    K.add("soft", new THREE.ExtrudeGeometry(p, { depth: 0.03, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.075, home), WHITE);
    K.box(WHITE, 0.6, 0.06, 0.15, 0, 0.07, -29.2, { r: 0.02 });
  },
};
function bench(K, x, z, w, ry) {
  const put = (hex, a, b, c, lx, ly, lz, o = {}) => K.box(hex, a, b, c, x + Math.cos(ry) * lx + Math.sin(ry) * lz, ly, z - Math.sin(ry) * lx + Math.cos(ry) * lz, { ...o, ry });
  for (const d of [-0.14, 0, 0.14]) put(GREEN, w, 0.035, 0.12, 0, 0.46, d, { r: 0.015 });
  for (const y of [0.66, 0.82]) put(GREEN, w, 0.12, 0.03, 0, y, -0.24, { r: 0.012 });
  for (const e of [-1, 1]) put(STEEL, 0.05, 0.44, 0.38, e * (w / 2 - 0.2), 0.22, 0, { kind: "metal", r: 0.015 }), put(STEEL, 0.05, 0.5, 0.04, e * (w / 2 - 0.2), 0.68, -0.21, { kind: "metal", r: 0.012 });
}

/** In short steps (engine/breath.js), each of them onto `into`. */
export function* wareSteps(sport, into) {
  const make = BUILD[sport];
  if (!make) return null;
  const W = { group: new THREE.Group(), goals: [], hoops: null }, K = kitOf();
  W.group.name = "courtware";
  into.add(W.group);
  yield* make(K, W);
  yield;
  // (basketball's camera stands behind a basket: that one's stand is seen through, its board and rim stay)
  const uEye = { value: 0 }, through = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uEye = uEye;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPart;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPart = position;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vPart; uniform float uEye;").replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        if (abs(uEye) > 14.0 && vPart.z * sign(uEye) > 12.86 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > 0.22) discard;`);
    };
    m.customProgramCacheKey = () => "wareThrough1";
    return m;
  };
  yield* K.build(W.group, sport === "hoops" ? through : undefined);
  const was = new THREE.Vector3();
  return {
    group: W.group,
    goals: W.goals,
    /** The basketball nets: the ball going through one takes it along, then it swings itself still. */
    update(dt, ball, eye = null) {
      if (!W.hoops) return;
      uEye.value = eye?.z ?? 0;
      const step = Math.min(dt, 0.033);
      for (const h of W.hoops) {
        const dx = ball ? ball.x - h.x : 9, dz = ball ? ball.z - h.z : 9, d = Math.hypot(dx, dz), inside = ball && d < 0.36 && ball.y < 3.08 && ball.y > 2.45;
        const fall = ball ? clamp((was.y - ball.y) / Math.max(dt, 1e-3), 0, 9) : 0;
        const want = inside ? [dx * 1.3, dz * 1.3] : [0, 0], pull = inside ? 0.12 + 0.02 * fall : 0;
        for (const i of [0, 1]) (h.v[i] += ((want[i] - h.swing[i]) * 190 - h.v[i] * 7) * step), (h.swing[i] += h.v[i] * step);
        (h.pv += ((pull - h.pull) * 260 - h.pv * 9) * step), (h.pull += h.pv * step);
        h.net.rotation.set(-h.swing[1] * 1.6, 0, h.swing[0] * 1.6);
        h.net.scale.set(1 - h.pull * 0.5, 1 + h.pull, 1 - h.pull * 0.5);
      }
      if (ball) was.copy(ball);
    },
  };
}
