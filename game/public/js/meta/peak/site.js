// The Send Spire (UNIVERSE.md §4 "The Send Spire"): a new peak in the gap between the caps of Send Summit and Neon Bowl,
// where nothing stood. A tower of granite on the ski field with one sheer face turned to the islands, five ledges across
// it, climbing routes up it (holds for hands and feet, bolts, anchors), a summit with a BASE exit prow over the face,
// and a landing zone on the field below. Pure maths: no three.js and no DOM. The 3D client (peak/*.js) draws it, stands
// on it and climbs it; the server (game/meta/peak.mjs) checks a BASE jump's exit and landing against the same numbers.
//
// The solid is a heightfield in the spire's own polar frame: at each bearing θ round its axis and height y it reaches
// out ρ(θ, y) m, and ρ never grows going up (no overhangs), so its top at any (x, z) is the highest y it still reaches
// there. The face is a plane (the slab's layback in its lower left aside) `D(u, y)` m out from the axis toward the
// islands; where it meets the rounded back it ends in two arêtes. Each ledge is where the face steps back.
//
//   const S = spireOf();  S.heightAt(x, z)  S.rhoAt(x, z, y)  S.facePoint(u, y, out)  S.faceNormal(u, y, out)
//   S.routes, S.holds (per route), S.bolts, S.exit, S.lz, S.base, S.top
import { pin as clamp, smooth, lerp, mulberry as rng } from "../../helpers.js";

export const CENTER = [12, -4]; // the islands' center (sky.json bounds' middle), as the ski resort's
/** The codes the world relays for you here (game/meta/world.mjs ANIMS 80–85, after the fight's; peak.mjs reads a BASE jump from them). */
export const PEAK_ANIM = { climb: 80, dyno: 81, freefall: 82, track: 83, canopy: 84, crash: 85 };
const DEG = Math.PI / 180, TAU = Math.PI * 2;

/** Its place and shape (metres; y absolute). */
export const SPIRE = {
  id: "send-spire",
  name: "Send Spire",
  region: "ski", // (on the ski field: the mountains' region)
  bearing: 50, // from the islands' center: between Send Summit (10°) and Neon Bowl (83°), clear of both areas' slopes
  r: 1200, // its axis, m out
  base: 50, // the base ledge's height: every climb starts here (over the field's snow all along the routes' feet)
  top: 590, // the summit's rim (the prow's deck); the edge's top is 840 and the ranges' cap 790
  dome: 2.6, // the summit's crown over its rim
  face: { d0: 62, d1: 37 }, // the face's distance from the axis at the base and at the summit (it leans back 1°, its ledges aside)
  slab: { h: 26, out: 9, from: 30, to: 38 }, // the slab: its foot stands `out` m further out, laid back over its first `h` m, for u past `from` (full by `to`)
  back: { r0: 98, r1: 47, rough: 0.09 }, // the rounded back's radius, base to summit, and how broken it is
  apron: { face: 7, other: 2.5, run: 1.45, down: 42 }, // the base ledge in front of the face (m), round the rest; the scree's run per m down; how deep it goes
  // the face's ledges: m over the base and m deep (the face steps back by that much there); none crosses the prow's fall
  // line (|u| < gap[0], full past gap[1]), so a BASE jump drops past clean rock
  ledges: [
    { h: 30, w: 3.6, name: "Slab Ledge" },
    { h: 128, w: 3, name: "Crack Ledge" },
    { h: 236, w: 3, name: "Sky Ledge" },
    { h: 342, w: 3.2, name: "Eagle Ledge" },
    { h: 446, w: 3, name: "Last Ledge" },
  ],
  gap: [7, 10],
  exit: { out: 11, half: 1.6, thick: 1.8, back: 6 }, // the BASE prow at u = 0: reaches `out` m past the face (past the rock's lean all the way down), `half` m each side
  lz: { out: 260, r: 36, rings: [6, 14, 24, 36] }, // the landing zone: m out from the face's foot toward the islands, its radius and target rings
  nt: 288, // the table's bearings round
};

/** The routes up the face: across at `u` (m, + to the climber's right), from `y0` to `y1` m over the base. */
export const ROUTES = [
  { id: "send-slab", name: "Send Slab", grade: "5.6", u: 46, y0: 0, y1: 30, style: "slab", blurb: "Big holds and friction on the slab's low angle: learn your feet" },
  { id: "diamond-crack", name: "Diamond Hands Crack", grade: "5.9", u: 16, y0: 0, y1: 128, style: "crack", blurb: "Hand jams up a splitter crack to Crack Ledge: steady, pumpy, long" },
  { id: "rug-pull", name: "Rug Pull", grade: "5.11c", u: -33, y0: 0, y1: 30, style: "crimp", blurb: "Thin crimps and two dynos on vertical granite: chalk up and commit" },
  { id: "big-send", name: "The Big Send", grade: "5.10b", u: -16, y0: 0, y1: 540, style: "big", blurb: "Six pitches, every ledge, all the way to the summit and the BASE exit" },
];
/** A hold's kind: how well it holds (q 0..1), how much it rests you, how much chalk matters, its size (m). */
export const HOLDS = {
  jug: { q: 1, rest: 0.85, fric: 0.2, size: 0.2 },
  lip: { q: 1, rest: 0.9, fric: 0.1, size: 0.24 }, // a ledge's edge: mantle onto it
  edge: { q: 0.75, rest: 0.4, fric: 0.35, size: 0.13 },
  crack: { q: 0.82, rest: 0.5, fric: 0.3, size: 0.16 }, // a hand jam
  pinch: { q: 0.6, rest: 0.25, fric: 0.5, size: 0.13 },
  pocket: { q: 0.58, rest: 0.25, fric: 0.35, size: 0.1 },
  sloper: { q: 0.55, rest: 0.2, fric: 1, size: 0.2 },
  crimp: { q: 0.45, rest: 0.1, fric: 0.6, size: 0.08 },
  foot: { q: 0.3, rest: 0, fric: 0.5, size: 0.07, footOnly: true }, // a smear or a nub: feet only
};
/** Where the haul line runs up the face (u, m: between The Big Send and Rug Pull). */
export const HAUL_U = -25;
/** The face's two walls between ledges, by its route: the bolts every `bolt` m, an anchor at the top of each pitch. */
export const PROTECT = { bolt: 3, first: 2.6 };

const seedOf = (id) => {
  let h = 0x5e2d;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
};
// value noise (smooth, 0..1) for the back's breaks
function hash(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(i, j), hash(i + 1, j), ux), lerp(hash(i, j + 1), hash(i + 1, j + 1), ux), uy);
}

const cache = new Map();
/** The spire round the islands' centre (cx, cz): its solid, its face, its routes and holds. */
export function spireOf(cx = CENTER[0], cz = CENTER[1]) {
  const key = `${cx},${cz}`;
  if (cache.has(key)) return cache.get(key);
  const S = build(cx, cz);
  cache.set(key, S);
  return S;
}

function build(cx, cz) {
  const P = SPIRE, b = P.bearing * DEG;
  const C = [cx + Math.cos(b) * P.r, cz + Math.sin(b) * P.r]; // its axis
  const n = [-Math.cos(b), -Math.sin(b)]; // the face's way out: toward the islands
  const t = [-n[1], n[0]]; // across the face (u): to a climber's right as they face the rock
  const thC = Math.atan2(n[1], n[0]);
  const H = P.top - P.base;
  const steps = P.ledges.map((L) => ({ ...L, y: P.base + L.h }));
  const stepped = steps.reduce((s, L) => s + L.w, 0);

  // --- the face: how far out it stands at (u, y), and the back round it ------------------------------------------------
  /** How much of the ledges reach across u (none in the prow's fall line). */
  const ledgeK = (u) => smooth(P.gap[0], P.gap[1], Math.abs(u));
  /** The face plane's distance from the axis at height y (the taper, plus every ledge still above you), across its ledges. */
  function faceD0(y, k = 1) {
    let d = lerp(P.face.d0 - stepped, P.face.d1, clamp((y - P.base) / H, 0, 1));
    for (const L of steps) if (y < L.y) d += L.w * k;
    return d;
  }
  /** The face's distance at (u, y): the plane and its ledges, with the slab laid back (~70°) out in front of it on its right. */
  function faceD(u, y) {
    const d = faceD0(y, ledgeK(u)), k = (y - P.base) / P.slab.h;
    if (k >= 1) return d;
    return d + P.slab.out * (1 - Math.max(0, k)) * smooth(P.slab.from, P.slab.to, u);
  }
  /** The back's radius at bearing th (rad, the spire's own) and height y. */
  function backR(th, y) {
    const k = clamp((y - P.base) / H, 0, 1);
    const r = lerp(P.back.r1, P.back.r0, Math.pow(1 - k, 1.35));
    const f = vnoise(((th / TAU) * 14 + 40) % 14, y / 46) - 0.5, g = vnoise(((th / TAU) * 37 + 7) % 37, y / 13 + 9) - 0.5;
    return r * (1 + P.back.rough * (f * 1.6 + g * 0.6));
  }
  /** How far the spire reaches at bearing th, height y (before the table's no-overhang pass). */
  function rawRho(th, y) {
    if (y > P.top) {
      const dy = y - P.top;
      return dy >= P.dome ? 0 : rawRho(th, P.top) * Math.sqrt(1 - dy / P.dome);
    }
    let da = th - thC;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const yy = Math.max(y, P.base);
    let r = backR(th, yy);
    if (Math.abs(da) < 80 * DEG) {
      // the plane: solve ρ cos(da) = D(u, y) with u = ρ sin(da)
      let rr = faceD0(yy) / Math.cos(da);
      for (let i = 0; i < 3; i++) rr = faceD(rr * Math.sin(da), yy) / Math.cos(da);
      r = Math.min(r, rr);
    }
    if (y < P.base) {
      const onFace = 1 - smooth(40 * DEG, 70 * DEG, Math.abs(da));
      r += lerp(P.apron.other, P.apron.face, onFace) + (P.base - y) * P.apron.run;
    }
    return r;
  }

  // --- the table: rows of heights (each ledge's edge twice), ρ at every bearing, made never to grow going up ------------
  const Y = [];
  for (let y = P.base - P.apron.down; y < P.base - 0.05; y += 6) Y.push(y);
  Y.push(P.base - 0.05, P.base);
  const marks = steps.map((L) => L.y).concat(P.base + P.slab.h);
  let y = P.base;
  while (y < P.top) {
    let next = Math.min(P.top, y + (y < P.base + P.slab.h + 4 ? 1.5 : 4));
    for (const m of marks) if (m > y + 1e-6 && m < next + 1e-6) next = m;
    if (steps.some((L) => Math.abs(L.y - next) < 1e-6)) Y.push(next - 0.05);
    Y.push(next);
    y = next;
  }
  for (const k of [0.3, 0.6, 0.85, 1]) Y.push(P.top + P.dome * k);
  const NT = P.nt, NY = Y.length;
  const R = new Float32Array(NT * NY);
  for (let i = 0; i < NT; i++) {
    const th = (i / NT) * TAU;
    for (let j = 0; j < NY; j++) R[i * NY + j] = rawRho(th, Y[j]);
    for (let j = NY - 2; j >= 0; j--) R[i * NY + j] = Math.max(R[i * NY + j], R[i * NY + j + 1]);
  }
  const rMax = Math.max(...R);
  const col = { i0: 0, i1: 0, a: 0 };
  const colOf = (th) => {
    let f = (th / TAU) * NT;
    f = ((f % NT) + NT) % NT;
    col.i0 = Math.floor(f) % NT;
    col.i1 = (col.i0 + 1) % NT;
    col.a = f - Math.floor(f);
    return col;
  };
  const rc = (c, j) => R[c.i0 * NY + j] * (1 - c.a) + R[c.i1 * NY + j] * c.a;

  /** The spire's top at (x, z) (its solid's highest y there), or -Infinity off it. */
  function heightAt(x, z) {
    const dx = x - C[0], dz = z - C[1], d2 = dx * dx + dz * dz;
    if (d2 > rMax * rMax) return -Infinity;
    const d = Math.sqrt(d2), c = colOf(Math.atan2(dz, dx));
    if (rc(c, 0) < d) return -Infinity;
    let lo = 0, hi = NY - 1; // the last row reaching d: lo
    if (rc(c, hi) >= d) return Y[hi];
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (rc(c, m) >= d) lo = m;
      else hi = m;
    }
    const a = rc(c, lo), bb = rc(c, hi);
    return Y[lo] + ((Y[hi] - Y[lo]) * (a - d)) / Math.max(1e-9, a - bb);
  }
  /** How far the solid reaches from the axis toward (x, z) at height y (0 over the summit, its apron's foot under it). */
  function rhoAt(x, z, yy) {
    const c = colOf(Math.atan2(z - C[1], x - C[0]));
    if (yy <= Y[0]) return rc(c, 0);
    if (yy >= Y[NY - 1]) return 0;
    let lo = 0, hi = NY - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (Y[m] <= yy) lo = m;
      else hi = m;
    }
    return lerp(rc(c, lo), rc(c, hi), (yy - Y[lo]) / (Y[hi] - Y[lo]));
  }
  /** The table's ρ at bearing column i (0..nt-1), row j: the mesh's vertices. */
  const rhoIJ = (i, j) => R[(((i % NT) + NT) % NT) * NY + j];

  // --- the face's frame ----------------------------------------------------------------------------------------------
  /** The point on the face at (u, y) (world x, y, z); out is any { x, y, z }. */
  function facePoint(u, yy, out = { x: 0, y: 0, z: 0 }) {
    const d = faceD(u, yy);
    out.x = C[0] + n[0] * d + t[0] * u;
    out.y = yy;
    out.z = C[1] + n[1] * d + t[1] * u;
    return out;
  }
  /** The face's outward normal at (u, y) (unit). */
  function faceNormal(u, yy, out = { x: 0, y: 0, z: 0 }) {
    const e = 0.25;
    const du = (faceD(u + e, yy) - faceD(u - e, yy)) / (2 * e), dy = (faceD(u, yy + e) - faceD(u, yy - e)) / (2 * e);
    // f(p) = (p - C)·n − D(u, y): its gradient is n − ∂D/∂u t − ∂D/∂y ŷ
    let nx = n[0] - du * t[0], ny = -dy, nz = n[1] - du * t[1];
    const L = Math.hypot(nx, ny, nz);
    out.x = nx / L;
    out.y = ny / L;
    out.z = nz / L;
    return out;
  }
  /** The face's frame coordinates of a world point: { u, w } (w: m out from the face plane at that height). */
  function toFace(x, z, yy) {
    const dx = x - C[0], dz = z - C[1], u = dx * t[0] + dz * t[1];
    return { u, w: dx * n[0] + dz * n[1] - faceD(u, yy) };
  }
  /** Half the face's width at height y (where the plane meets the back: its arêtes), a little in from them. */
  function faceHalf(yy) {
    const d = faceD0(yy);
    let r = Infinity;
    for (let k = -4; k <= 4; k++) r = Math.min(r, backR(thC + k * 0.08, Math.max(yy, P.base)));
    return Math.sqrt(Math.max(0, r * r - d * d)) - 2;
  }
  /** The face's angle from the horizontal at (u, y) (degrees: 90 vertical, under it a slab). */
  const steepAt = (u, yy) => {
    const N = faceNormal(u, yy);
    return 90 - Math.asin(clamp(N.y, -1, 1)) / DEG;
  };
  /** The ledge whose shelf is at y (within 0.6 m), or null; with u, only where it reaches across. */
  const ledgeAt = (yy, u = 20) => (ledgeK(u) > 0.5 ? steps.find((L) => Math.abs(yy - L.y) < 0.6) ?? null : null);
  /** The highest ledge (or the base) at or under y across u: where a fall off the wall there stops. */
  const floorAt = (u, yy) => steps.reduce((f, L) => (L.y <= yy + 1e-6 && L.y > f && ledgeK(u) > 0.5 ? L.y : f), P.base);

  // --- the routes: holds for hands and feet, bolts, anchors -----------------------------------------------------------
  const routes = ROUTES.map((Rt) => buildRoute(Rt));
  function buildRoute(Rt) {
    const rand = rng(seedOf(Rt.id));
    const y0 = P.base + Rt.y0, y1 = P.base + Rt.y1;
    const wig = 1.5 + rand() * 1.5, per = 14 + rand() * 10, ph = rand() * TAU;
    const line = (yy) => Rt.u + wig * Math.sin((yy - y0) / per + ph);
    const holds = [];
    const put = (u, yy, kind, extra = {}) => holds.push({ i: holds.length, u, y: yy, kind, ...HOLDS[kind], ...extra });
    const S1 = { slab: [0.5, 0.8], crack: [0.45, 0.75], crimp: [0.55, 0.9], big: [0.5, 0.85] }[Rt.style];
    const pick = (yy) => {
      const r = rand();
      const st = Rt.style === "big" ? ["crack", "crimp", "slab", "slab"][Math.floor(((yy - y0) / 91) % 4)] : Rt.style;
      if (st === "slab") return r < 0.45 ? "jug" : r < 0.75 ? "edge" : r < 0.9 ? "sloper" : "pinch";
      if (st === "crack") return r < 0.62 ? "crack" : r < 0.8 ? "edge" : r < 0.92 ? "jug" : "pinch";
      return r < 0.45 ? "crimp" : r < 0.62 ? "edge" : r < 0.75 ? "pocket" : r < 0.88 ? "sloper" : "jug";
    };
    // the cruxes a dyno crosses: a blank stretch with a jug at its top (Rug Pull's two; one on each of the Big Send's
    // steep pitches)
    const blanks = Rt.style === "crimp" ? [[9.5, 10.8], [19, 20.3]] : Rt.style === "big" ? [[60, 61.3], [170, 171.3], [290, 291.3], [400, 401.3]] : [];
    const blank = (h) => blanks.find(([a, bb]) => h > a - 0.35 && h < bb) ?? null;
    let side = rand() < 0.5 ? -1 : 1;
    for (let yy = y0 + 0.5; yy < y1 - 0.25; ) {
      const h = yy - y0, L = ledgeAt(yy);
      const bl = blank(h);
      if (bl) {
        // a good hold to launch from, a jug straight over it past the blank
        const u = line(y0 + bl[0]);
        put(u - 0.12, y0 + bl[0] - 0.25, "edge", { launch: true });
        put(u + 0.12, y0 + bl[0] - 0.2, "edge", { launch: true });
        put(u, y0 + bl[1], "jug", { dyno: true });
        yy = y0 + bl[1] + 0.6;
        continue;
      }
      if (!L) {
        const u = line(yy) + side * (0.18 + rand() * 0.26);
        put(u, yy, pick(yy));
        // the hand line's second hold sometimes (a choice of two)
        if (rand() < 0.35) put(line(yy) - side * (0.2 + rand() * 0.25), yy + 0.1 + rand() * 0.2, pick(yy));
      }
      side = -side;
      yy += lerp(S1[0], S1[1], rand());
    }
    // feet: small edges and nubs along the line, closer together, and good ones on the slab
    side = 1;
    for (let yy = y0 + 0.15; yy < y1 - 0.8; ) {
      if (!blank(yy - y0 + 0.4) && !ledgeAt(yy)) put(line(yy) + side * (0.14 + rand() * 0.2), yy, rand() < 0.75 ? "foot" : "edge");
      side = -side;
      yy += 0.32 + rand() * 0.28;
    }
    // each ledge it crosses (and its top): a lip all the way along to mantle onto
    for (const Lg of steps) if (Lg.y > y0 + 1 && Lg.y <= y1 + 0.1) for (const du of [-0.45, 0, 0.45]) put(line(Lg.y) + du, Lg.y, "lip", { ledge: Lg.name });
    holds.sort((p, q) => p.y - q.y);
    holds.forEach((h, i) => (h.i = i));
    const bolts = [];
    for (let yy = y0 + PROTECT.first; yy < y1 - 1.2; yy += PROTECT.bolt) if (!ledgeAt(yy) && !steps.some((Lg) => yy > Lg.y - 1.2 && yy < Lg.y + 0.6)) bolts.push({ u: line(yy) + 0.55, y: yy });
    // anchors at the top of each pitch (every ledge it reaches, and its top)
    const anchors = steps.filter((Lg) => Lg.y > y0 + 1 && Lg.y <= y1 + 0.1).map((Lg) => ({ u: line(Lg.y) + 0.9, y: Lg.y + 1.1, ledge: Lg.name }));
    if (!anchors.length || anchors[anchors.length - 1].y < y1) anchors.push({ u: line(y1) + 0.9, y: y1 - 0.3, ledge: null });
    return { ...Rt, y0, y1, line, holds, bolts, anchors, pitches: anchors.length, height: y1 - y0 };
  }

  // --- the BASE exit, the landing zone -------------------------------------------------------------------------------
  const dTop = faceD0(P.top);
  const exitTip = facePoint(0, P.top);
  exitTip.x += n[0] * P.exit.out;
  exitTip.z += n[1] * P.exit.out;
  const exit = {
    // the prow: a box from `back` m inside the face's rim to `out` m past it, its deck at the summit's rim
    box: { x: C[0] + n[0] * (dTop + (P.exit.out - P.exit.back) / 2), z: C[1] + n[1] * (dTop + (P.exit.out - P.exit.back) / 2), hw: P.exit.half, hd: (P.exit.out + P.exit.back) / 2, y0: P.top - P.exit.thick, y1: P.top, ry: Math.atan2(n[0], n[1]) },
    tip: exitTip, // its end (where you stand to jump: face the way out, dir)
    stand: { x: exitTip.x - n[0] * 0.9, y: P.top, z: exitTip.z - n[1] * 0.9 },
    dir: [n[0], n[1]],
    yaw: Math.atan2(n[0], n[1]), // (the avatar's yaw: atan2 of its forward x, z)
  };
  const foot = facePoint(0, P.base);
  const lz = { x: foot.x + n[0] * P.lz.out, z: foot.z + n[1] * P.lz.out, r: P.lz.r, rings: P.lz.rings };
  /** The walk-up spots: the base ledge in front of the face (between Diamond Hands Crack and Send Slab), the summit by the prow. */
  const baseSpot = facePoint(20, P.base);
  baseSpot.x += n[0] * 3.2;
  baseSpot.z += n[1] * 3.2;
  const summitSpot = { x: C[0] + n[0] * (dTop - 7), y: P.top, z: C[1] + n[1] * (dTop - 7) };

  return {
    spec: P, center: C, n, t, thC, base: P.base, top: P.top, rMax, rows: Y, nt: NT, rhoIJ, heightAt, rhoAt,
    faceD, faceD0, facePoint, faceNormal, toFace, faceHalf, steepAt, ledges: steps, ledgeAt, floorAt, ledgeK,
    routes, routeById: (id) => routes.find((r) => r.id === id) ?? null, exit, lz, baseSpot, summitSpot,
    /** True when (x, z) is within m metres of the spire's footprint (its apron's foot). */
    near: (x, z, m = 0) => (x - C[0]) ** 2 + (z - C[1]) ** 2 < (rMax + m) ** 2,
  };
}
