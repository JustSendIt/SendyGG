// Sendy Skate's drawing (three.js): the park's pieces from their own shapes (park.js: every ramp, bank, kicker and
// the mega ramp drawn from the same profile the board rides on, so what you see is what you skate), smooth round every
// curve, in real concrete, ramp sheets, granite and steel (surfaces.js); the big wooden ramps stand on their scaffolding;
// the bowls are sunk in the slab; copings, rails on their posts, guard rails round the high decks; and your skateboard
// (deck.js's graphic under it, your grip, trucks and wheels). Nothing here moves the board: physics.js does.
import * as THREE from "three";
import { atOnce } from "../../engine/breath.js";
import { drawDeck, normLook } from "./deck.js";
import { crisp } from "../../crisp.js";
import { rocketOne } from "../rocket.js";
import { arcUp } from "./park.js";
import { MURAL, parkMaterials } from "./surfaces.js";

// --- the pieces -------------------------------------------------------------------------------------------------------
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** Everything gathered a material at a time: one draw each, however many pieces a park has. */
function gather() {
  const by = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = V(), n = V(), nm = new THREE.Matrix3();
  const at = (key) => by.get(key) ?? by.set(key, { P: [], N: [], U: [] }).get(key);
  const e1 = V(), e2 = V();
  return {
    by,
    /** Four corners round a face, their normals (one for all, or one each) and uvs in meters; the side it shows is its normals'. */
    quad(key, p, N, uv) {
      const B = at(key), each = Array.isArray(N[0]) ? N : [N, N, N, N];
      e1.set(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]), e2.set(p[3][0] - p[1][0], p[3][1] - p[1][1], p[3][2] - p[1][2]), e1.cross(e2);
      const o = e1.x * each[0][0] + e1.y * each[0][1] + e1.z * each[0][2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const i of o) B.P.push(...p[i]), B.N.push(...each[i]), B.U.push(...uv[i]);
    },
    /** A three.js geometry, moved to `pos` and turned; its uv times k. */
    geo(key, g0, pos, quat = null, k = [1, 1]) {
      const g = g0.index ? g0.toNonIndexed() : g0, B = at(key), p = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      m4.compose(pos, quat ?? q.identity(), v.set(1, 1, 1)), nm.getNormalMatrix(m4);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m4), n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
        B.P.push(v.x, v.y, v.z), B.N.push(n.x, n.y, n.z), B.U.push(U ? U.getX(i) * k[0] : 0, U ? U.getY(i) * k[1] : 0);
      }
    },
    /** A round bar from a to b with round ends. */
    bar(key, a, b, r = 0.035, sides = 14, caps = true) {
      const d = V().subVectors(b, a), l = d.length();
      if (l < 1e-3) return;
      const turn = new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(l));
      this.geo(key, new THREE.CylinderGeometry(r, r, l, sides, 1, true), V().addVectors(a, b).multiplyScalar(0.5), turn, [r * 6.28, l]);
      if (caps) for (const p of [a, b]) this.geo(key, new THREE.SphereGeometry(r, sides, 8), p);
    },
    /** A block w (across) by h by d (along yaw), its middle at pos. */
    box(key, pos, w, h, d, yaw = 0) { this.geo(key, new THREE.BoxGeometry(w, h, d), pos, new THREE.Quaternion().setFromAxisAngle(UP, yaw), [Math.max(w, d), h]); },
  };
}

/** Where a piece's top is sampled along its u: evenly round every curve, and at each side of a break. */
function samplesOf(P) {
  const p = P.p, out = [];
  const arc = (R, ue, step = 0.13) => { const a1 = Math.asin(Math.min(1, ue / R)), n = Math.max(4, Math.ceil((R * a1) / step)); for (let i = 0; i <= n; i++) out.push(i === n ? ue : R * Math.sin((a1 * i) / n)); };
  switch (p.kind) {
    case "quarter": arc(p.R, p._ue); out.push(p._ue + 1e-4, p._ue + (p.deck ?? 2)); break;
    case "kicker": {
      const H = p.R * (1 - Math.cos(((p.deg ?? 30) * Math.PI) / 180)), ue = arcUp(p.R, H).ue;
      arc(p.R, ue, 0.1);
      if (p.table) out.push(ue + 1e-4, ue + p.table);
      if (p.back) out.push(ue + (p.table ?? 0) + 1e-4, ue + (p.table ?? 0) + p.back);
      break;
    }
    case "bank": out.push(0, p.L); if ((p.deck ?? 0) > 0) out.push(p.L + 1e-4, p.L + p.deck); break;
    case "profile": { const L = p.prof.len, [g0, g1] = p.prof.gap; for (let u = 0; u < L; u += 0.3) if (Math.abs(u - g0) > 0.02 && Math.abs(u - g1) > 0.02) out.push(u); out.push(g0 - 1e-3, g0 + 1e-3, g1 - 1e-3, g1 + 1e-3, L); out.sort((a, b) => a - b); break; }
    case "box": { const d2 = (p.d ?? 2) / 2; out.push(-d2, d2); break; }
    default: break;
  }
  return out;
}

const EDGE = 0.07; // the painted stripe down each side of a ramp, m
/** One piece drawn out along its u: its top, its sides (to the ground, or a skirt `skirt` m deep over its scaffolding), its ends. */
function extrudePiece(G, P, { top, side, stripe = true, skirt = 0 }) {
  const us = samplesOf(P), W2 = (P.p.w ?? 8) / 2, h2 = Math.hypot(P.rx, P.rz) || 1, right = [P.rx / h2, 0, P.rz / h2], left = right.map((v) => -v), ahead = [P.fx, 0, P.fz], back = [-P.fx, 0, -P.fz];
  const at = (u) => { const [x, z] = P.toW(u, 0); return P.at(x, z); };
  const pt = (u, w, y) => { const [x, z] = P.toW(u, w); return [x, y, z]; };
  const nor = (r) => { const l = Math.hypot(r[1], 1, r[2]); return [-r[1] / l, 1 / l, -r[2] / l]; };
  const foot = (h) => (skirt ? Math.max(0, h - skirt) : 0);
  const face = (u, h, n) => h > 0.04 && G.quad(side, [pt(u, -W2, foot(h)), pt(u, W2, foot(h)), pt(u, W2, h), pt(u, -W2, h)], n, [[0, foot(h)], [2 * W2, foot(h)], [2 * W2, h], [0, h]]);
  let prev = null, s = 0;
  for (let i = 0; i < us.length; i++) {
    const u = us[i], r = at(u);
    if (!r) { if (prev) face(prev.u, prev.h, ahead); prev = null; continue; }
    const h = skirt ? Math.max(0.014, r[0]) : r[0]; // (a sheet's thickness over the slab, never level with it)
    if (!prev) face(u, h, back);
    if (prev && u - prev.u > 5e-4) {
      // (each stretch by the slope just inside it: a break stays a break, a curve stays round)
      const e = (u - prev.u) * 0.02, n0 = nor(at(prev.u + e) ?? r), n1 = nor(at(u - e) ?? r), l = Math.hypot(u - prev.u, h - prev.h), s1 = s + l;
      G.quad(top, [pt(prev.u, -W2, prev.h), pt(prev.u, W2, prev.h), pt(u, W2, h), pt(u, -W2, h)], [n0, n0, n1, n1], [[0, s], [2 * W2, s], [2 * W2, s1], [0, s1]]);
      if (skirt && Math.max(foot(prev.h), foot(h)) > 0.02) G.quad(side, [pt(prev.u, -W2, foot(prev.h)), pt(prev.u, W2, foot(prev.h)), pt(u, W2, foot(h)), pt(u, -W2, foot(h))], n0.map((v) => -v), [[0, s], [2 * W2, s], [2 * W2, s1], [0, s1]]);
      for (const [w, n] of [[-W2, left], [W2, right]]) {
        G.quad(side, [pt(prev.u, w, foot(prev.h)), pt(u, w, foot(h)), pt(u, w, h), pt(prev.u, w, prev.h)], n, [[prev.u, foot(prev.h)], [u, foot(h)], [u, h], [prev.u, prev.h]]);
        if (!stripe || Math.max(h, prev.h) < 0.02) continue;
        const w1 = w - Math.sign(w) * EDGE, lift = (y, n) => y + 0.005 * n[1];
        G.quad("edge", [pt(prev.u, w, lift(prev.h, n0)), pt(prev.u, w1, lift(prev.h, n0)), pt(u, w1, lift(h, n1)), pt(u, w, lift(h, n1))], [n0, n0, n1, n1], [[0, 0], [0, 0], [0, 0], [0, 0]]);
      }
      s = s1;
    } else if (prev && Math.abs(h - prev.h) > 0.04) face(u, Math.max(h, prev.h), h > prev.h ? back : ahead);
    prev = { u, h };
    if (i === us.length - 1) face(u, h, ahead);
  }
  // the steel plate where a ramp meets the floor, so a wheel never finds the join
  if (["quarter", "kicker", "bank"].includes(P.kind) && !(P.p.guard)) {
    const y = (u) => (at(Math.max(0, u))?.[0] ?? 0) + 0.006, U = [-0.16, 0, 0.12, 0.24];
    for (let i = 0; i < 3; i++) { const r = nor(at(Math.max(0.001, (U[i] + U[i + 1]) / 2)) ?? [0, 0, 0]); G.quad("plate", [pt(U[i], -W2, i ? y(U[i]) : 0.001), pt(U[i], W2, i ? y(U[i]) : 0.001), pt(U[i + 1], W2, y(U[i + 1])), pt(U[i + 1], -W2, y(U[i + 1]))], r, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
    for (let w = -W2 + 0.2; w < W2; w += 0.4) { const [x, z] = P.toW(-0.09, w); G.geo("steel", new THREE.CylinderGeometry(0.011, 0.011, 0.006, 8), V(x, 0.006, z)); }
  }
}

/** The scaffolding a hollow ramp stands on: posts every 2.4 m in three rows, ledgers every 2 m, braces across, ribs under its skin. */
function scaffold(P, pipes, ribs) {
  const W2 = P.p.w / 2, u0 = 0, u1 = P.p.kind === "profile" ? P.p.prof.len : P.p._ue + (P.p.deck ?? 2), step = 2.4, rows = [-W2 + 0.12, 0, W2 - 0.12];
  const h = (u) => { const [x, z] = P.toW(u, 0), r = P.at(x, z); return r ? r[0] - 0.34 : 0; }, pt = (u, w, y) => { const [x, z] = P.toW(u, w); return V(x, y, z); };
  const n = Math.floor((u1 - u0 - 0.3) / step);
  for (let i = 0; i <= n; i++) {
    const u = u0 + 0.15 + i * step, hu = h(u), next = i < n ? h(u + step) : 0;
    if (hu < 0.5) continue;
    for (const w of rows) pipes.push([pt(u, w, 0), pt(u, w, hu)]);
    for (let y = 0.2, k = 0; y < hu; y += 2, k++) {
      pipes.push([pt(u, rows[0], y), pt(u, rows[2], y)]);
      if (y < next) for (const w of rows) pipes.push([pt(u, w, y), pt(u + step, w, y)]);
      if (Math.min(hu, next) > y + 2 && (i + k) % 2 === 0) for (const w of [rows[0], rows[2]]) pipes.push([pt(u, w, y), pt(u + step, w, y + 2)]);
      if (hu > y + 2 && (i + k) % 3 === 0) pipes.push([pt(u, rows[k % 2], y), pt(u, rows[1 + (k % 2)], y + 2)]);
    }
  }
  for (let u = 0.3; u < u1; u += 0.61) { const y = h(u); if (y > 0.4) { const [x, z] = P.toW(u, 0); ribs.push({ x, y: y - 0.02, z, ry: P.p.ry, w: P.p.w - 0.1 }); } }
}

/** A bowl: rings round its own rounded rectangle, floor to lip, and the slab round it up to its box. */
function bowlOf(G, P, box) {
  const p = P.p, A = arcUp(p.R, p.H), a = p.a, b = p.b, rc = Math.min(p.rc ?? 2, a, b), dirs = [], n = 14;
  for (let q = 0; q < 4; q++) for (let k = 0; k <= n; k++) { const t = ((q + k / n) * Math.PI) / 2; dirs.push([(q === 0 || q === 3 ? 1 : -1) * (a - rc), (q < 2 ? 1 : -1) * (b - rc), Math.cos(t), Math.sin(t)]); }
  dirs.push(dirs[0]);
  const a1 = Math.asin(Math.min(1, A.ue / p.R)), rings = [-rc, -rc * 0.5, 0], M = Math.ceil((p.R * a1) / 0.14);
  for (let i = 1; i <= M; i++) rings.push(i === M ? A.ue : p.R * Math.sin((a1 * i) / M));
  const w3 = (u, w, y) => { const [x, z] = P.toW(u, w); return [x, y, z]; }, hAt = (d) => (d <= 0 ? -A.H : -A.H + A.at(d)[0]), sAt = (d) => (d <= 0 ? 0 : A.at(d)[1]);
  const pt = (D, d) => w3(D[0] + D[2] * (rc + d), D[1] + D[3] * (rc + d), hAt(d));
  const nor = (D, d) => { const s = sAt(d), u = -s * D[2], w = -s * D[3], l = Math.hypot(s, 1); return [(u * P.fx + w * P.rx) / l, 1 / l, (u * P.fz + w * P.rz) / l]; };
  let along = 0;
  for (let i = 0; i + 1 < rings.length; i++) {
    const d0 = rings[i], d1 = rings[i + 1], l = Math.hypot(d1 - d0, hAt(d1) - hAt(d0));
    let round = 0;
    for (let k = 0; k + 1 < dirs.length; k++) {
      const D = dirs[k], E = dirs[k + 1], w = Math.hypot(E[0] + E[2] * (rc + 1) - D[0] - D[2] * (rc + 1), E[1] + E[3] * (rc + 1) - D[1] - D[3] * (rc + 1));
      G.quad("ramp", [pt(D, d0), pt(E, d0), pt(E, d1), pt(D, d1)], [nor(D, d0), nor(E, d0), nor(E, d1), nor(D, d1)], [[round, along], [round + w, along], [round + w, along + l], [round, along + l]]);
      round += w;
    }
    along += l;
  }
  // its coping, round as the lip is
  const lip = dirs.slice(0, -1).map((D) => V(...pt(D, A.ue)).add(V(0, 0.012, 0)));
  G.geo("steel", new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lip, true, "centripetal"), 260, 0.05, 14, true), V());
  const c = [[a - rc, b - rc], [-(a - rc), b - rc], [-(a - rc), -(b - rc)], [a - rc, -(b - rc)]];
  G.quad("ramp", c.map(([u, w]) => w3(u, w, -A.H)), [0, 1, 0], c.map(([u, w]) => [u + 20, w + 20]));
  // the slab between the lip and the box the ground left out
  const S = new THREE.Shape([[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, z]) => new THREE.Vector2(x, z)));
  S.holes.push(new THREE.Path(dirs.slice(0, -1).map((D) => { const [x, , z] = pt(D, A.ue); return new THREE.Vector2(x, z); })));
  const sg = new THREE.ShapeGeometry(S).toNonIndexed(), q = sg.attributes.position;
  for (let i = 0; i < q.count; i += 3) { const T = [0, 1, 2].map((k) => [q.getX(i + k), 0, q.getY(i + k)]); G.quad("ground", [T[0], T[1], T[2], T[2]], [0, 1, 0], T.concat([T[2]]).map((t) => [t[0], t[2]])); }
}

function stairsOf(G, P) {
  const p = P.p, r = p.H / p.n, t = p.t ?? 0.32, w = p.w ?? 4;
  for (let i = 0; i < p.n; i++) {
    const h = p.H - r * (i + 1);
    if (h <= 0.001) continue;
    const [x, z] = P.toW(t * (i + 0.5), 0), [nx, nz] = P.toW(t * (i + 1) - 0.045, 0);
    G.box("concSide", V(x, h / 2, z), w, h, t, p.ry);
    G.box("edge", V(nx, h + 0.002, nz), w, 0.012, 0.07, p.ry); // (each step's nosing painted, as a real set's is)
  }
}

function railOf(G, L) {
  const a = V(...L.a), b = V(...L.b), len = a.distanceTo(b);
  G.bar("steel", a, b, 0.036, 16);
  const n = Math.max(2, Math.ceil(len / 2.6) + 1);
  for (let i = 0; i < n; i++) {
    const q = a.clone().lerp(b, (i + (i === 0 ? 0.06 : i === n - 1 ? -0.06 : 0)) / (n - 1));
    if (q.y < 0.08) continue;
    G.bar("steel", V(q.x, 0, q.z), q, 0.028, 12, false);
    G.geo("plate", new THREE.CylinderGeometry(0.085, 0.09, 0.014, 18), V(q.x, 0.007, q.z));
    for (let k = 0; k < 4; k++) G.geo("steel", new THREE.CylinderGeometry(0.011, 0.011, 0.014, 6), V(q.x + 0.062 * Math.cos(k * 1.571 + 0.78), 0.02, q.z + 0.062 * Math.sin(k * 1.571 + 0.78)));
  }
}

/** A guard rail along the back of a high deck (a thin piece of its own in park.js, `guard`: the board meets it too). */
function guardOf(G, P) {
  const p = P.p, W = p.w / 2, y1 = p.h, y0 = p.guard, pt = (w, y) => { const [x, z] = P.toW(0, w); return V(x, y, z); };
  for (const y of [y1, (y0 + y1) / 2 + 0.05]) G.bar("steel", pt(-W, y), pt(W, y), 0.026, 12);
  const n = Math.max(1, Math.round(p.w / 1.8));
  for (let i = 0; i <= n; i++) G.bar("steel", pt(-W + (2 * W * i) / n, y0), pt(-W + (2 * W * i) / n, y1), 0.026, 12, false);
  const [x, z] = P.toW(0, 0);
  G.box("side", V(x, y0 + 0.08, z), p.w, 0.16, 0.03, p.ry);
}

/**
 * The whole park: the slab over `size` (open where the bowls are sunk), every piece, the copings and rails. look: what
 * surfaces.js paints with ({ low, mask, art }). → a group to add to the scene (and dispose()).
 */
export const buildParkMeshes = (park, o) => atOnce(parkInSteps(park, o));
/** The same a step at a time (engine/breath.js inSteps()). */
export function* parkInSteps(park, { size = null, origin = [0, 0], cell = 8, look = {} } = {}) {
  const mats = parkMaterials(look), G = gather(), root = new THREE.Group(), holes = [], pipes = [], ribs = [];
  let murals = 0;
  root.name = "skatepark";
  for (const P of park.pieces) if (P.kind === "bowl") {
    // (the ground leaves each bowl's box out, grown to whole cells)
    const b = P.box, lo = (v, o) => Math.floor((v - o - 0.2) / cell) * cell + o, hi = (v, o) => Math.ceil((v - o + 0.2) / cell) * cell + o, box = [lo(b[0], origin[0]), lo(b[1], origin[1]), hi(b[2], origin[0]), hi(b[3], origin[1])];
    holes.push(box), bowlOf(G, P, box);
    yield;
  }
  if (size) for (let z = 0; z < size[1]; z += cell) for (let x = 0; x < size[0]; x += cell) {
    const X = origin[0] + x, Z = origin[1] + z;
    if (holes.some((h) => X + cell > h[0] + 0.01 && X < h[2] - 0.01 && Z + cell > h[1] + 0.01 && Z < h[3] - 0.01)) continue;
    G.quad("ground", [[X, 0, Z], [X, 0, Z + cell], [X + cell, 0, Z + cell], [X + cell, 0, Z]], [0, 1, 0], [[X, Z], [X, Z + cell], [X + cell, Z + cell], [X + cell, Z]]);
  }
  for (const P of park.pieces) {
    const p = P.p;
    yield;
    if (p.kind === "rail" || p.kind === "bowl" || p.hide) continue;
    if (p.guard) { guardOf(G, P); continue; }
    if (p.kind === "stairs") { stairsOf(G, P); continue; }
    // the big ramps (the mega ramp, a vert ramp's quarters) in ramp sheets, the tallest on their scaffolding; the rest poured,
    // their edges painted; ledges and hubbas in granite
    const wooden = p.kind === "profile" || (p.kind === "quarter" && (p.H ?? 0) >= 3), tall = p.kind === "profile" || (p.H ?? 0) >= 6, ledge = p.kind === "box" && (p.w ?? 9) < 1.2;
    extrudePiece(G, P, { top: wooden ? "skatelite" : ledge ? "granite" : p.kind === "box" && p.paint ? "paint" : "ramp", side: wooden ? "side" : ledge ? "granite" : "concSide", stripe: !ledge && !(p.kind === "box" && p.grind === false), skirt: tall ? 0.3 : 0 });
    if (tall) scaffold(P, pipes, ribs);
    if (p.kind === "quarter" && !tall && p.H >= 1.6) {
      const [x, z] = P.toW(p._ue + (p.deck ?? 2) + 0.012, 0), g = new THREE.PlaneGeometry(p.w - 0.3, p.H - 0.24), U = g.attributes.uv, k = (p.w - 0.3) / (p.H - 0.24) / MURAL[2], o = ((P.i * 0.37) % 1) * Math.max(0, 1 - k);
      for (let i = 0; i < U.count; i++) U.setXY(i, o + U.getX(i) * Math.min(1, k), (murals % MURAL[3] + U.getY(i)) / MURAL[3]);
      murals++, G.geo("mural", g, V(x, 0.12 + (p.H - 0.24) / 2, z), new THREE.Quaternion().setFromAxisAngle(UP, p.ry));
    }
  }
  for (const L of park.lines) {
    yield;
    if (L.kind === "rail") railOf(G, L);
    else if (L.kind === "coping" && park.pieces[L.piece].kind !== "bowl") G.bar("steel", V(L.a[0], L.a[1] + 0.012, L.a[2]), V(L.b[0], L.b[1] + 0.012, L.b[2]), 0.05, 16);
    else if (L.kind === "ledge" || L.kind === "edge") {
      // steel angle let into the edge: what trucks lock onto
      const a = V(...L.a), b = V(...L.b), d = b.clone().sub(a), l = d.length(), turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.divideScalar(l || 1));
      G.geo("steel", new THREE.BoxGeometry(0.055, 0.055, l), a.add(b).multiplyScalar(0.5).add(V(0, -0.022, 0)), turn);
    }
  }
  for (const [key, B] of G.by) {
    yield;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(B.P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(B.N, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(B.U, 2));
    const m = new THREE.Mesh(g, mats[key]);
    (m.name = key === "ground" ? "skate-ground" : `skate-${key}`), (m.castShadow = key !== "ground" && key !== "edge" && key !== "plate"), (m.receiveShadow = true), (m.matrixAutoUpdate = false);
    root.add(m);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), d = V();
  yield;
  if (pipes.length) {
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.032, 0.032, 1, 8, 1, true), mats.frame, pipes.length);
    pipes.forEach(([a, b], i) => { d.subVectors(b, a); const l = d.length(); im.setMatrixAt(i, m4.compose(V().addVectors(a, b).multiplyScalar(0.5), q.setFromUnitVectors(UP, d.divideScalar(l)), V(1, l, 1))); });
    (im.castShadow = im.receiveShadow = true), (im.name = "skate-scaffold"), im.computeBoundingSphere(), root.add(im);
  }
  if (ribs.length) {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.14, 0.045), mats.concSide, ribs.length);
    im.material = mats.rib;
    ribs.forEach((r, i) => im.setMatrixAt(i, m4.compose(V(r.x, r.y, r.z), q.setFromAxisAngle(UP, r.ry), V(r.w, 1, 1))));
    (im.receiveShadow = true), (im.name = "skate-ribs"), im.computeBoundingSphere(), root.add(im);
  }
  root.userData.mats = mats;
  root.dispose = () => { root.traverse((o) => { if (o.geometry) o.geometry.dispose(); }), mats.dispose(); };
  return root;
}

// --- the board ----------------------------------------------------------------------------------------------------------
const DECK_L = 0.81, DECK_W = 0.21, DECK_T = 0.012;
/**
 * The board drawn at a Sendling's size, not a real one's: a Sendling's feet stand about 0.94 m apart, past both ends of
 * a real 81 cm deck, so the whole board (deck, trucks, wheels, rocket) is drawn 1.4× (a 1.13 m deck, 6 cm wheels).
 */
export const BOARD_SCALE = 1.4;
/** m over the ground the deck's top is (where your feet go: rider.js stands you there). */
export const DECK_STAND = (0.075 + DECK_T) * BOARD_SCALE;

function deckShape() {
  const s = new THREE.Shape(), l = DECK_L / 2, w = DECK_W / 2, r = w;
  s.moveTo(-w, -l + r);
  s.lineTo(-w, l - r);
  s.absarc(0, l - r, w, Math.PI, 0, true);
  s.lineTo(w, -l + r);
  s.absarc(0, -l + r, w, 0, Math.PI, true);
  return s;
}

/**
 * Your skateboard: { group, setLook(look), dispose() }. Its nose points along +z, its grip up (+y), the wheels' bottom
 * at y = 0: the rider stands on it at y ≈ 0.1.
 */
export function buildBoard(look, { px = 384 } = {}) {
  const group = new THREE.Group();
  group.name = "skateboard";
  group.scale.setScalar(BOARD_SCALE);
  const canvas = document.createElement("canvas");
  canvas.width = px; // 384: sharp enough for the fine detail in the deck paintings (another skater's board: smaller)
  canvas.height = px * 4;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.ExtrudeGeometry(deckShape(), { depth: DECK_T, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 10 });
  // the deck's shape lies in x-y: turn it so its length runs along z, its face up; kick the nose and tail
  geo.rotateX(Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), k = Math.max(0, Math.abs(z) - 0.27) / (DECK_L / 2 - 0.27);
    p.setY(i, p.getY(i) + k * k * 0.06);
  }
  geo.computeVertexNormals();
  // uv: the graphic down the underside, nose at the top of the canvas; the top has it too, turned so its words read right
  const uv = geo.attributes.uv, nm = geo.attributes.normal, over = (i, u) => (nm.getY(i) > 0.5 ? 1 - u : u);
  for (let i = 0; i < p.count; i++) uv.setXY(i, over(i, (p.getX(i) + DECK_W / 2) / DECK_W), (p.getZ(i) + DECK_L / 2) / DECK_L);
  const under = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 1 });
  // (the extrude's groups: 0 the caps (top and bottom), 1 the sides: the grip on top is drawn by a second, thin layer)
  const deck = new THREE.Mesh(geo, [under, under]);
  deck.position.y = 0.075;
  deck.castShadow = true;
  group.add(deck);
  const gripGeo = new THREE.ShapeGeometry(deckShape(), 10);
  gripGeo.rotateX(-Math.PI / 2);
  const gp = gripGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) { const z = gp.getZ(i), k = Math.max(0, Math.abs(z) - 0.27) / (DECK_L / 2 - 0.27); gp.setY(i, k * k * 0.06); }
  gripGeo.computeVertexNormals();
  const gripMesh = new THREE.Mesh(gripGeo, grip);
  gripMesh.position.y = 0.075 + 0.0005;
  gripMesh.scale.set(0.97, 1, 0.985);
  group.add(gripMesh);
  // trucks and wheels
  const truckMat = new THREE.MeshStandardMaterial({ color: 0xb9bec7, roughness: 0.35, metalness: 0.8 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f0, roughness: 0.5 });
  const wheelGeo = new THREE.CylinderGeometry(0.027, 0.027, 0.032, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const z of [-0.22, 0.22]) {
    const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.02, 0.03), truckMat);
    hanger.position.set(0, 0.03, z);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.06), truckMat);
    base.position.set(0, 0.058, z);
    group.add(hanger, base);
    for (const x of [-0.1, 0.1]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(x, 0.027, z);
      w.castShadow = true;
      group.add(w);
    }
  }
  // the rocket under the tail (W W lights it: rocket.js burn): nose forward, its nozzle just past the tail
  const rocket = rocketOne({ y: 0.042, z: -0.36, len: 0.2, r: 0.026 });
  group.add(rocket);
  group.userData.rocket = rocket;
  function setLook(l) {
    const L = normLook(l);
    const g = canvas.getContext("2d");
    drawDeck(g, canvas.width, canvas.height, L);
    tex.needsUpdate = true;
    grip.color.set(L.grip);
    wheelMat.color.set(L.wheels);
    truckMat.color.set(L.trucks);
    return L;
  }
  setLook(look);
  return {
    group,
    setLook,
    dispose() {
      group.traverse((o) => o.geometry?.dispose());
      for (const m of [under, grip, truckMat, wheelMat]) m.dispose();
      tex.dispose();
    },
  };
}

/** A deck's graphic drawn flat for the customizer's preview (a canvas of its own). */
export function deckPreview(canvas, look) {
  crisp(canvas, () => paintDeck(canvas, look));
}
function paintDeck(canvas, look) {
  const g = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  g.clearRect(0, 0, W, H);
  g.save();
  g.beginPath();
  const r = W / 2;
  g.moveTo(0, r);
  g.arc(r, r, r, Math.PI, 0);
  g.lineTo(W, H - r);
  g.arc(r, H - r, r, 0, Math.PI);
  g.closePath();
  g.clip();
  drawDeck(g, W, H, look);
  g.restore();
}
