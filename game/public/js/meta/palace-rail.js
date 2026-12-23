// The Crystal Palace's balustrade (the owner, 2026-12-06: "make the railings of the crystal palace smooth and
// consistent and fancy intricate design"): one design round the Ascension Deck, every terrace, both sides of the Grand
// Stair, its balconies, the walk onto the third terrace and across the stair's end. A moulded gilt handrail and a
// stone plinth swept smooth along each run (round its curves to within 7 mm of true, easing over where a flight meets
// a landing), a lit line under the handrail, turned stone balusters with a gilt collar between them, and every few
// metres (and wherever a flight meets a landing) a pedestal: a raised panel on each face with a gilt lozenge, a
// moulded cap, a gilt finial with a lit crystal on its point.
//
// What it costs: the handrails, plinths, lit lines and pedestals go into palace.js's merged stone, gold and neon; the
// balusters and finials are instanced (three draws, in palace.js's LOD: only from near enough to see them), the
// balusters turned in full within RAIL.near m of the camera and as a plain four-sided vase past it (re-sorted as you
// move). Nothing here stops you: palace.js and palace-stair.js keep the colliders.
//   const rails = balustrade(); rails.run(pts, knots) …; rails.build({ St, Au, Ne, parent, stoneMat, goldMat }) → { split(camera), lines }
//   arcPts(r, b0, b1, y, cx, cz) · linePts(a, b, y) · stairRuns(path) → runs of points along a rail's foot (palace-local)
//   prepare(pts) → the line a run's rail is swept along (for the tests)
import * as THREE from "three";
import { paint } from "./mats.js";
import { plainGeo as strip } from "../helpers.js";

const D2R = Math.PI / 180;
export const RAIL = {
  h: 1.15, // the handrail's top over the floor (the colliders' height)
  plinth: 0.2, // the plinth's top: the balusters stand on it
  cap: 1.02, // the handrail's underside: the balusters' tops
  spacing: 0.42, // balusters, middle to middle
  bay: 4.2, // pedestals, about this far apart
  post: 0.34, // a pedestal's die across
  off: 0.12, // the stair's rails, out past its edge (as its colliders)
  near: 26, // m: balusters turned in full nearer than this
  ease: 0.9, // m each way: a rail's rise eased over a change of slope
  round: 0.5, // m each way: its line eased round a tight bend (where a landing steps in to the next tier)
  sag: 0.007, // m: how far a swept rail may stray from true between its joints
  ds: 0.25, // m: a run's points, this far apart at most
};
const STONE = "#f6f3ec", IVORY = "#efe9dc", GOLD = "#f0cf7c";

/** The handrail's section (u across, v up from its underside; anticlockwise, `1` a smooth corner): a flat underside,
 *  a bead, a crease, a rounded top. */
const CAP = mirror([[0.07, 0, 0], [0.122, 0.034, 1], [0.106, 0.066, 0], [0.115, 0.096, 1], [0.066, 0.134, 1], [0, 0.143, 1]]);
/** The plinth's (v up from the floor; open underneath): a deep base, a cove, a fillet. */
const PLINTH = { pts: [[0.17, -0.16, 0], [0.17, 0.07, 0], [0.135, 0.11, 1], [0.125, 0.2, 0], [-0.125, 0.2, 0], [-0.135, 0.11, 1], [-0.17, 0.07, 0], [-0.17, -0.16, 0]], closed: false };
const LIT = [[0, -0.03, 1], [0.026, 0.015, 1], [-0.026, 0.015, 1]];
/** The balusters, turned (radius, height over the plinth; `1` gilt): a drum, a vase, a gilt collar at its neck, a bulb,
 *  a block under the handrail. */
const TURNED = [[0.064, 0], [0.064, 0.05], [0.05, 0.075], [0.066, 0.2], [0.066, 0.29], [0.036, 0.44], [0.026, 0.535], [0.026, 0.535, 1], [0.046, 0.565, 1], [0.028, 0.595, 1], [0.028, 0.595], [0.05, 0.7], [0.062, 0.745], [0.062, 0.82]];
const PLAIN = [[0.054, 0], [0.06, 0.22], [0.026, 0.52], [0.05, 0.72], [0.05, 0.82]];
const FINIAL = [[0.12, 0], [0.12, 0.025], [0.06, 0.05], [0.04, 0.085], [0.088, 0.16], [0.07, 0.235], [0.03, 0.27], [0.05, 0.3], [0.02, 0.34], [0.006, 0.46]];
export const POST_TOP = 1.22; // (a pedestal's cap)

/** A half section (right side, top last on the middle line) made whole: its left side mirrored back down. */
function mirror(half, closed = true) {
  const left = half.slice(0, -1).reverse().map(([u, v, s]) => [-u, v, s]);
  return { pts: [...half, ...left], closed };
}

const pol = (b, r, cx = 0, cz = 0) => [cx + Math.sin(b * D2R) * r, cz - Math.cos(b * D2R) * r];

/** Points along an arc of radius r round (cx, cz), bearings b0 → b1 (°, clockwise from north), at height y. */
export function arcPts(r, b0, b1, y, cx = 0, cz = 0) {
  const n = Math.max(1, Math.ceil((Math.abs(b1 - b0) * D2R * r) / RAIL.ds)), out = [];
  for (let i = 0; i <= n; i++) {
    const [x, z] = pol(b0 + ((b1 - b0) * i) / n, r, cx, cz);
    out.push([x, y, z]);
  }
  return out;
}

/** Points along a straight run from a to b ([x, z]) at height y. */
export function linePts(a, b, y) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / RAIL.ds)), out = [];
  for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, y, a[1] + ((b[1] - a[1]) * i) / n]);
  return out;
}

/**
 * The Grand Stair's rails (palace-stair.js stairPath, palace-local): each side's closed lengths joined into runs along
 * its true curve (not the chords it's walked on), RAIL.off past its edge, a pedestal wanted wherever a flight meets a
 * landing. → [{ pts, knots }]
 */
export function stairRuns(path) {
  const hw = path.hw, runs = [];
  const at = (l, t, side) => {
    const b = (l.b0 + l.sweep * t) * D2R, r = l.R0 + (l.R1 - l.R0) * t * t * (3 - 2 * t), dr = (l.R1 - l.R0) * 6 * t * (1 - t), db = l.sweep * D2R;
    const sb = Math.sin(b), cb = Math.cos(b), ux = cb * r * db + sb * dr, uz = sb * r * db - cb * dr, k = Math.hypot(ux, uz), o = (hw + RAIL.off) * side;
    return [sb * r - (uz / k) * o, l.y0 + (l.y1 - l.y0) * t, -cb * r + (ux / k) * o]; // (n = (-uz, ux): the inner side)
  };
  for (const side of [1, -1]) {
    let cur = null;
    for (const s of path.segs) {
      if (side > 0 ? s.openIn : s.openOut) {
        if (cur) runs.push(cur);
        cur = null;
        continue;
      }
      cur ??= { pts: [], knots: [] };
      const l = path.legs[s.leg], t0 = s.a.leg === s.leg ? (s.a.b - l.b0) / l.sweep : 0, t1 = (s.c.b - l.b0) / l.sweep;
      if (s.a.leg !== s.leg && cur.pts.length) cur.knots.push(cur.pts.length - 1);
      const e0 = at(l, t0, side), e1 = at(l, t1, side), n = Math.max(1, Math.ceil((Math.hypot(e1[0] - e0[0], e1[2] - e0[2]) * 1.2) / RAIL.ds)); // (a side's length, not the middle's)
      for (let j = cur.pts.length ? 1 : 0; j <= n; j++) cur.pts.push(at(l, t0 + ((t1 - t0) * j) / n, side));
    }
    if (cur) runs.push(cur);
  }
  return runs;
}

/** A run made ready: its points eased (its rise over a change of slope, its line round a tight bend), how far along
 *  each is (s, level), which way it runs (tx, tz). */
export function prepare(pts) {
  const n = pts.length, X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n), S = new Float64Array(n), TX = new Float64Array(n), TZ = new Float64Array(n);
  const S0 = new Float64Array(n);
  for (let i = 1; i < n; i++) S0[i] = S0[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
  const end0 = S0[n - 1];
  // each point's x, y or z the mean over w m each way along the run (less near an end, so its ends stay put), from
  // the integral of the line through them
  const ease = (k, w0, out) => {
    const I = new Float64Array(n);
    for (let i = 1; i < n; i++) I[i] = I[i - 1] + ((pts[i - 1][k] + pts[i][k]) / 2) * (S0[i] - S0[i - 1]);
    const integ = (s) => {
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (S0[m] <= s) lo = m;
        else hi = m;
      }
      const L = S0[hi] - S0[lo], d = Math.min(L, Math.max(0, s - S0[lo])), a = pts[lo][k], b = pts[hi][k];
      return I[lo] + a * d + (L > 0 ? ((b - a) * d * d) / (2 * L) : 0);
    };
    for (let i = 0; i < n; i++) {
      const w = Math.min(w0, S0[i], end0 - S0[i]);
      out[i] = w > 1e-3 ? (integ(S0[i] + w) - integ(S0[i] - w)) / (2 * w) : pts[i][k];
    }
  };
  ease(0, RAIL.round, X), ease(1, RAIL.ease, Y), ease(2, RAIL.round, Z);
  for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
  const end = S[n - 1];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = X[b] - X[a], dz = Z[b] - Z[a], k = Math.hypot(dx, dz) || 1;
    (TX[i] = dx / k), (TZ[i] = dz / k);
  }
  /** where s along it puts you: [x, y, z, tx, tz] */
  const at = (s) => {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (S[m] <= s) lo = m;
      else hi = m;
    }
    const t = S[hi] > S[lo] ? Math.min(1, Math.max(0, (s - S[lo]) / (S[hi] - S[lo]))) : 0, f = (A) => A[lo] + (A[hi] - A[lo]) * t;
    const tx = f(TX), tz = f(TZ), k = Math.hypot(tx, tz) || 1;
    return [f(X), f(Y), f(Z), tx / k, tz / k];
  };
  // the points a swept rail needs: the ends, and wherever the line between would stray more than RAIL.sag from true
  const keep = [0];
  for (let a = 0, j = 2; j < n; j++) {
    let off = 0;
    const ax = X[a], ay = Y[a], az = Z[a], dx = X[j] - ax, dy = Y[j] - ay, dz = Z[j] - az, L2 = dx * dx + dy * dy + dz * dz || 1;
    for (let k = a + 1; k < j && off <= RAIL.sag; k++) {
      const px = X[k] - ax, py = Y[k] - ay, pz = Z[k] - az, t = (px * dx + py * dy + pz * dz) / L2;
      off = Math.max(off, Math.hypot(px - dx * t, py - dy * t, pz - dz * t));
    }
    if (off > RAIL.sag) keep.push((a = j - 1));
  }
  if (n > 1) keep.push(n - 1);
  return { n, X, Y, Z, S, TX, TZ, end, at, keep };
}

/** A section swept along a run's kept points, `dv` up: level across (its frame the run's level sideways and up). */
function sweep(R, { pts, closed }, dv) {
  const m = pts.length, E = closed ? m : m - 1, en = [];
  for (let e = 0; e < E; e++) {
    const [u0, v0] = pts[e], [u1, v1] = pts[(e + 1) % m], l = Math.hypot(u1 - u0, v1 - v0);
    en.push([(v1 - v0) / l, -(u1 - u0) / l]);
  }
  // each edge's ends: its own normal at a crisp corner, the mean with its neighbour's at a smooth one
  const vn = (e, k, nb) => {
    const ok = pts[k][2] && nb >= 0 && nb < E, a = en[e], b = ok ? en[nb] : a, x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const ends = en.map((_, e) => [vn(e, e, closed ? (e + E - 1) % E : e - 1), vn(e, (e + 1) % m, closed ? (e + 1) % E : e + 1)]);
  const K = R.keep, pos = new Float32Array((K.length - 1) * E * 18), nor = new Float32Array(pos.length);
  let o = 0;
  const put = (i, u, v, nu, nv) => {
    const nx = -R.TZ[i], nz = R.TX[i]; // (level, sideways)
    pos[o] = R.X[i] + nx * u;
    pos[o + 1] = R.Y[i] + v + dv;
    pos[o + 2] = R.Z[i] + nz * u;
    nor[o] = nx * nu;
    nor[o + 1] = nv;
    nor[o + 2] = nz * nu;
    o += 3;
  };
  for (let q = 0; q < K.length - 1; q++) {
    const i = K[q], j = K[q + 1];
    for (let e = 0; e < E; e++) {
      const [u0, v0] = pts[e], [u1, v1] = pts[(e + 1) % m], [n0, n1] = ends[e];
      // (A: i at e's start, B: i at its end, C: j at its end, D: j at its start; faces out as A C B, A D C)
      put(i, u0, v0, ...n0), put(j, u1, v1, ...n1), put(i, u1, v1, ...n1);
      put(i, u0, v0, ...n0), put(j, u0, v0, ...n0), put(j, u1, v1, ...n1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return g;
}

/** A turned shape round y (TURNED's form: [radius, y, gilt?]), `sides` round, its gilt rings painted gold. */
function turned(profile, sides, y0 = 0, phase = 0) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y + y0)), sides, phase);
  paint(g, STONE);
  const c = g.attributes.color, gold = new THREE.Color(GOLD), P = profile.length;
  for (let i = 0; i < c.count; i++) if (profile[i % P][2]) c.setXYZ(i, gold.r, gold.g, gold.b);
  return strip(g);
}

const boxAt = (w, h, d, x, y, z) => strip(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
/** The pedestal's stone (x along the rail, z across, y up from the floor): its base, die, a raised panel on each face
 *  (one block through it), cap. */
function pedestal() {
  const p = RAIL.post;
  return [boxAt(p + 0.12, 0.32, p + 0.12, 0, 0, 0), boxAt(p, 0.92, p, 0, 0.62, 0), boxAt(p - 0.1, 0.6, p + 0.054, 0, 0.62, 0), boxAt(p + 0.1, 0.14, p + 0.1, 0, 1.15, 0)];
}
/** Its gilt: a finial on its cap, a lozenge on each panel. */
function finial() {
  const p = RAIL.post, loz = (s) => strip(new THREE.OctahedronGeometry(0.075).scale(0.8, 1, 0.35).translate(0, 0.62, s * (p / 2 + 0.035)));
  const parts = [turned(FINIAL, 8, POST_TOP), loz(1), loz(-1)];
  for (const g of parts) paint(g, GOLD);
  return parts;
}

export function balustrade() {
  const runs = [];
  return {
    /** A run of rail along `pts` ([x, y, z] at the floor, palace-local, RAIL.ds apart at most), a pedestal at each
     *  end, at each of `knots` (indices into pts), and evenly between them about RAIL.bay apart. */
    run(pts, knots = []) {
      if (pts.length > 1) runs.push({ R: prepare(pts), knots });
    },
    /** Into palace.js's merged meshes (St, Au, Ne push a geometry and its colour); the balusters and finials as
     *  instanced meshes on `parent`. split(camera) re-sorts the balusters by how near they are. */
    build({ St, Au, Ne, parent, stoneMat, goldMat }) {
      const posts = [], bals = [], cands = [], lines = [];
      // (where two runs meet or cross, what one has put there already stands for the other's: a pedestal within
      // 0.4 m of another, a baluster within 0.8 of a spacing of one, or by a pedestal)
      const grid = new Map(), key = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
      const clear = (p, r) => {
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++)
            for (const q of grid.get(key(p[0] + i, p[2] + j)) ?? []) if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < r) return false;
        return true;
      };
      const put = (list, p) => {
        list.push(p);
        const k = key(p[0], p[2]);
        grid.set(k, [...(grid.get(k) ?? []), p]);
      };
      for (const { R, knots } of runs) {
        St(sweep(R, PLINTH, 0), IVORY);
        Au(sweep(R, CAP, RAIL.cap), GOLD);
        Ne(sweep(R, { pts: LIT, closed: true }, RAIL.cap - 0.035));
        const marks = [0, ...knots.map((i) => R.S[i]).filter((s) => s > 0.5 && s < R.end - 0.5), R.end], at = [];
        lines.push({ R, posts: at });
        for (let k = 0; k < marks.length - 1; k++) {
          const s0 = marks[k], L = marks[k + 1] - s0, m = Math.max(1, Math.round(L / RAIL.bay));
          for (let j = k ? 1 : 0; j <= m; j++) at.push(s0 + (L * j) / m); // (every pedestal along it, a neighbour's too)
          for (let j = k ? 1 : 0; j <= m; j++) {
            const p = R.at(s0 + (L * j) / m);
            if (clear(p, 0.4)) put(posts, p);
          }
          for (let j = 0; j < m; j++) {
            const a = s0 + (L * j) / m + RAIL.post / 2, w = L / m - RAIL.post, q = Math.round(w / RAIL.spacing);
            for (let i = 0; i < q; i++) cands.push(R.at(a + (w * (i + 0.5)) / q));
          }
        }
      }
      for (const b of cands) if (clear(b, RAIL.spacing * 0.8)) put(bals, b);
      const mat = (o, [x, y, z, tx, tz]) => o.set(tx, 0, -tz, x, 0, 1, 0, y, tz, 0, tx, z, 0, 0, 0, 1); // (its x along the rail)
      const M = new THREE.Matrix4();
      // the pedestals: their stone with the rest of the palace's, a lit crystal on each finial's point
      const stone = pedestal().map((g) => paint(g, STONE));
      for (const p of posts) {
        mat(M, p);
        for (const g of stone) St(g.clone().applyMatrix4(M), STONE);
        Ne(strip(new THREE.OctahedronGeometry(0.065).translate(p[0], p[1] + POST_TOP + 0.5, p[2])));
      }
      const fin = new THREE.InstancedMesh(mergeAll(finial()), goldMat, posts.length);
      posts.forEach((p, i) => fin.setMatrixAt(i, mat(M, p)));
      // the balusters: all plain to begin with; split() turns the near ones
      const N = bals.length, at = new Float32Array(N * 3), mats = new Float32Array(N * 16);
      bals.forEach((b, i) => {
        at.set([b[0], b[1] + RAIL.plinth, b[2]], i * 3);
        mat(M, [b[0], b[1] + RAIL.plinth, b[2], b[3], b[4]]).toArray(mats, i * 16);
      });
      const hi = new THREE.InstancedMesh(turned(TURNED, 8), stoneMat, N), lo = new THREE.InstancedMesh(turned(PLAIN, 4, 0, Math.PI / 4), stoneMat, N);
      lo.instanceMatrix.array.set(mats);
      hi.count = 0;
      hi.visible = false;
      [[fin, "palace-rail-finials"], [hi, "palace-balusters"], [lo, "palace-balusters-plain"]].forEach(([m, name]) => {
        m.name = name;
        m.frustumCulled = false; // (round the whole palace: something of it is nearly always in view)
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        parent.add(m);
      });
      const cam = new THREE.Vector3(), last = new THREE.Vector3(Infinity, 0, 0), near2 = RAIL.near * RAIL.near;
      return {
        posts: posts.length,
        balusters: N,
        /** Each run as swept (prepare()) and how far along it each of its pedestals stands (xmasdeco.js: its garlands). */
        lines,
        split(camera) {
          parent.worldToLocal(camera.getWorldPosition(cam));
          if (cam.distanceToSquared(last) < 2) return; // (re-sorted every metre and a half you move)
          last.copy(cam);
          const H = hi.instanceMatrix.array, Lo = lo.instanceMatrix.array;
          let h = 0, l = 0;
          for (let i = 0; i < N; i++) {
            const dx = at[i * 3] - cam.x, dy = at[i * 3 + 1] - cam.y, dz = at[i * 3 + 2] - cam.z;
            if (dx * dx + dy * dy + dz * dz < near2) H.set(mats.subarray(i * 16, i * 16 + 16), 16 * h++);
            else Lo.set(mats.subarray(i * 16, i * 16 + 16), 16 * l++);
          }
          for (const [m, c] of [[hi, h], [lo, l]]) {
            m.count = c;
            m.visible = c > 0;
            m.instanceMatrix.clearUpdateRanges();
            m.instanceMatrix.addUpdateRange(0, c * 16);
            m.instanceMatrix.needsUpdate = true;
          }
        },
      };
    },
  };
}

function mergeAll(geos) {
  // (a handful of parts: positions, normals and colours end to end)
  const n = geos.reduce((s, g) => s + g.attributes.position.count, 0), out = new THREE.BufferGeometry();
  for (const k of ["position", "normal", "color"]) {
    const a = new Float32Array(n * 3);
    let o = 0;
    for (const g of geos) a.set(g.attributes[k].array, o), (o += g.attributes[k].array.length);
    out.setAttribute(k, new THREE.BufferAttribute(a, 3));
  }
  return out;
}
