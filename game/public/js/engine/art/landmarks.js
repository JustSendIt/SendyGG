// The 2D map's landmarks: what stands in Sendy Universe besides the realm's buildings (universe.js `landmarks`), each a
// drawing with the kit in the same style and light. The Crystal Palace, the nine stadiums on the flower's outer rings
// (their stone, seats, roof and gem are the 3D ones': universe-map.json `arenas`), the Colosseum, Skate Island, the race
// track's garage, the jet ski dock, the ski lodges, the Send Spire, the Quadlands' gate and the Send Moon.
//
//   landmarkArt(plan, id) → { w, h, anchor: [fx, fy], svg }   (drawn once; anchor: the point that stands on the map)
import { C, INK, lit, mat, mix, shd } from "./palette.js";
import { kit, r1, svgBounds, ellD } from "./kit.js";

const TAU = Math.PI * 2;
/** The front half of a round wall in n bays: fn(x0, x1, y0, y1, i, light), y at the wall's foot, light 0 (left) … 1 (right). */
function bays(R, n, y, fn, sq = 0.5) {
  for (let i = 0; i < n; i++) {
    const a = Math.PI - (Math.PI * (i + 0.14)) / n, b = Math.PI - (Math.PI * (i + 0.86)) / n;
    fn(R * Math.cos(a), R * Math.cos(b), y + R * sq * Math.sin(a), y + R * sq * Math.sin(b), i, (i + 0.5) / n);
  }
}
/** An arched opening in a wall between two feet, from `lo` to `hi` above them. */
const archD = (x0, x1, y0, y1, lo, hi) => {
  const r = Math.min((hi - lo) * 0.45, Math.abs(x1 - x0) * 0.6);
  return `M${r1(x0)} ${r1(y0 - lo)}L${r1(x0)} ${r1(y0 - hi + r)}Q${r1((x0 + x1) / 2)} ${r1((y0 + y1) / 2 - hi - r * 0.55)} ${r1(x1)} ${r1(y1 - hi + r)}L${r1(x1)} ${r1(y1 - lo)}Z`;
};
/** A round storey: its wall, its arches (glass or dark), a cornice, and the flat top. */
function storey(k, y, R, h, m, o = {}) {
  const sq = o.sq ?? 0.5, ty = y - h;
  k.shaded(`M${r1(-R)} ${r1(ty)}L${r1(-R)} ${r1(y)}A${r1(R)} ${r1(R * sq)} 0 0 0 ${r1(R)} ${r1(y)}L${r1(R)} ${r1(ty)}A${r1(R)} ${r1(R * sq)} 0 0 1 ${r1(-R)} ${r1(ty)}Z`, m.l, () => {
    k.poly([[R * 0.4, ty - R], [R * 1.1, ty - R], [R * 1.1, y + R], [R * 0.4, y + R]], m.r, { ns: true });
    k.poly([[-R * 0.86, ty - R], [-R * 0.66, ty - R], [-R * 0.66, y + R], [-R * 0.86, y + R]], m.hi, { ns: true, op: 0.6 });
  });
  if (o.n) {
    bays(R, o.n, y, (x0, x1, y0, y1, i, light) => {
      if (Math.abs(x1 - x0) < 2.4) return;
      const c = o.glass ? mix(o.glass, light > 0.68 ? shd(o.glass, 0.5) : "#ffffff", light > 0.68 ? 0.6 : (1 - light) * 0.28) : light > 0.68 ? shd(o.open ?? "#3b3453", 0.35) : o.open ?? "#3b3453";
      k.flat(() => {
        k.path(archD(x0, x1, y0, y1, o.lo ?? h * 0.14, o.hi ?? h * 0.8), c, { sw: 1.6, cls: o.glass ? "lit" : undefined });
        if (o.glass && Math.abs(x1 - x0) > 9) k.stroke([[(x0 + x1) / 2, (y0 + y1) / 2 - (o.lo ?? h * 0.14)], [(x0 + x1) / 2, (y0 + y1) / 2 - (o.hi ?? h * 0.8)]], m.hi, 1.4, { op: 0.8 });
      });
    }, sq);
  }
  if (o.band) k.flat(() => k.path(`M${r1(-R)} ${r1(ty + 5)}A${r1(R)} ${r1(R * sq)} 0 0 0 ${r1(R)} ${r1(ty + 5)}`, "none", { sc: o.band, sw: 3 }));
  if (!o.open2) k.ell(0, ty, R, R * sq, o.top ?? m.t);
  return ty;
}
/** A rail round the front of a round edge: posts and a top bar. */
function rail(k, y, R, h, n, color, sq = 0.5) {
  k.flat(() => {
    for (let i = 0; i <= n; i++) {
      const a = Math.PI - (Math.PI * i) / n, x = R * Math.cos(a), yy = y + R * sq * Math.sin(a);
      k.stroke([[x, yy], [x, yy - h]], color, 1.6);
    }
    k.path(`M${r1(-R)} ${r1(y - h)}A${r1(R)} ${r1(R * sq)} 0 0 0 ${r1(R)} ${r1(y - h)}`, "none", { sc: INK, sw: 4.4 });
    k.path(`M${r1(-R)} ${r1(y - h)}A${r1(R)} ${r1(R * sq)} 0 0 0 ${r1(R)} ${r1(y - h)}`, "none", { sc: color, sw: 2.2 });
  });
}

// ---------------------------------------------------------------- the Crystal Palace
/** White stone and crystal, storey on storey, a ramp winding up the tower to the deck, and the spire. */
function palace(k) {
  const stone = mat("#f1eefb", 0.5, 0.2), step = mat("#ddd8f2", 0.4, 0.24), glass = "#a9d4ff", gold = C.gold;
  k.glow(0, -150, 330, 260, "#dfe9ff", 0.55);
  let y = 0;
  y = storey(k, y, 292, 9, step);
  y = storey(k, y, 278, 9, step);
  y = storey(k, y, 262, 52, stone, { n: 19, glass, band: gold });
  rail(k, y, 258, 10, 34, "#ffffff");
  y = storey(k, y, 214, 46, stone, { n: 17, glass: "#b9ccff", band: gold });
  rail(k, y, 210, 9, 28, "#ffffff");
  y = storey(k, y, 164, 46, stone, { n: 13, glass, band: gold });
  rail(k, y, 160, 9, 22, "#ffffff");
  // the court's gate: a tall arch with a gem over it
  k.path(archD(-34, 34, 128, 128, 0, 74), "#ffffff");
  k.path(archD(-24, 24, 128, 128, 0, 60), "#7f8fe8", { cls: "lit" });
  k.flat(() => { k.stroke([[0, 128], [0, 66]], "#dbe6ff", 2); k.stroke([[-24, 100], [24, 100]], "#dbe6ff", 2); });
  k.ethGem(0, 34, 17, { color: "#ff9fe0", light: "#ffd9f3", dark: "#e06fc0", deep: "#b84a9a" });
  // the tower: ribs of white stone with glass between, the ramp round it
  const T = 62, h = 112, ty = y - h;
  k.shaded(`M${-T} ${r1(ty)}L${-T - 10} ${r1(y)}A${T + 10} ${(T + 10) / 2} 0 0 0 ${T + 10} ${r1(y)}L${T} ${r1(ty)}A${T} ${T / 2} 0 0 1 ${-T} ${r1(ty)}Z`, "#cfe2ff", () => {
    k.poly([[T * 0.36, ty - 60], [T * 1.4, ty - 60], [T * 1.4, y + 60], [T * 0.36, y + 60]], "#9db4ee", { ns: true });
    k.poly([[-T * 0.9, ty - 60], [-T * 0.62, ty - 60], [-T * 0.68, y + 60], [-T, y + 60]], "#ffffff", { ns: true, op: 0.6 });
    for (let i = 0; i <= 9; i++) {
      const a = Math.PI - (Math.PI * i) / 9, c = Math.cos(a), s = Math.sin(a);
      k.stroke([[(T + 10) * c, y + ((T + 10) / 2) * s], [T * c, ty + (T / 2) * s]], i > 5 ? "#c9c3ec" : "#ffffff", 5);
    }
  });
  k.flat(() => {
    for (const [z0, z1] of [[14, 46], [52, 84]]) {
      const d = `M${-T - 15} ${r1(y - z0)}Q${-T + 4} ${r1(y - z0 + 32)} 0 ${r1(y - (z0 + z1) / 2 + 36)}Q${T - 4} ${r1(y - z1 + 34)} ${T + 13} ${r1(y - z1)}`;
      k.path(d, "none", { sc: INK, sw: 13 });
      k.path(d, "none", { sc: "#f7f4ff", sw: 9 });
      k.path(d, "none", { sc: gold, sw: 2 });
    }
  });
  // the deck, the crystal dome on it, and the spire with its rings
  k.path(`M-52 ${r1(ty + 6)}L-86 ${r1(ty - 12)}A86 40 0 0 0 86 ${r1(ty - 12)}L52 ${r1(ty + 6)}A52 26 0 0 1 -52 ${r1(ty + 6)}Z`, stone.r);
  k.ell(0, ty - 14, 86, 40, "#ffffff");
  rail(k, ty - 14, 84, 10, 16, gold, 0.47);
  k.dome(0, 0, -(ty - 16), 33, 44, mat("#bfe0ff", 0.5, 0.3), { ribs: 6 });
  const top = ty - 58;
  k.poly([[-9, top], [0, top - 92], [9, top]], "#f4f1ff");
  k.flat(() => k.poly([[1, top], [0, top - 92], [9, top]], "#b9b2e6", { ns: true }));
  for (const [z, r] of [[22, 25], [48, 16]]) { k.ell(0, top - z, r, r * 0.32, "none", { sc: INK, sw: 5.4, nol: true }); k.ell(0, top - z, r, r * 0.32, "none", { sc: gold, sw: 2.8, nol: true }); }
  k.glow(0, top - 92, 34, 34, "#ffd9f3", 0.9, { cls: "anim-glow" });
  k.spark(0, top - 94, 15, "#ffffff");
  // hedges and crystals round its foot
  for (const [a, r, kind] of [[0.12, 318, 0], [0.24, 322, 1], [0.36, 316, 0], [0.64, 316, 0], [0.76, 322, 1], [0.88, 318, 0]]) {
    const x = -Math.cos(a * Math.PI) * r, yy = Math.sin(a * Math.PI) * r * 0.5;
    if (kind) crystals(k, x, yy, "#c9b8ff");
    else k.sphere(x, yy - 9, 14, 12, mat("#58a94a", 0.3, 0.4));
  }
}
function crystals(k, x, y, col) {
  const m = mat(col, 0.4, 0.36);
  k.glow(x, y - 14, 26, 22, col, 0.55);
  for (const [dx, h, w] of [[-9, 20, 5], [9, 17, 4.6], [0, 31, 6.4]]) {
    k.poly([[x + dx - w, y], [x + dx - w, y - h + 5], [x + dx, y - h - 3], [x + dx + w, y - h + 5], [x + dx + w, y], [x + dx, y + 3]], m.l);
    k.flat(() => k.poly([[x + dx, y - h - 3], [x + dx + w, y - h + 5], [x + dx + w, y], [x + dx, y + 3]], m.r, { ns: true }));
  }
}

// ---------------------------------------------------------------- the stadiums
/** A sport's badge: its ball (or pin, puck, flag) on a round sign. */
function badge(k, id, x, y, r) {
  k.circ(x, y, r + 3.4, C.ink2);
  k.flat(() => k.circ(x, y, r + 1.4, "none", { sc: C.lime2, sw: 2 }));
  const f = (fn) => k.flat(fn), st = (p, c = INK, w = 1.5) => k.stroke(p.map(([a, b]) => [x + a * r, y + b * r]), c, w);
  const curve = (d, c, w = 1.5) => k.path(d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${r1(x + a * r)} ${r1(y + b * r)}`), "none", { sc: c, sw: w });
  if (id === "golf") return f(() => { k.circ(x, y, r - 1, "#3fd17a", { ns: true }); st([[-0.1, 0.7], [-0.1, -0.72]], "#ffffff", 2); k.poly([[x - r * 0.1, y - r * 0.72], [x + r * 0.62, y - r * 0.42], [x - r * 0.1, y - r * 0.12]], C.red, { sw: 1.2 }); k.ell(x - r * 0.1, y + r * 0.7, r * 0.42, r * 0.14, INK, { ns: true }); });
  if (id === "football") return f(() => { k.path(`M${r1(x - r * 0.86)} ${r1(y + r * 0.3)}Q${r1(x - r * 0.3)} ${r1(y - r * 0.8)} ${r1(x + r * 0.86)} ${r1(y - r * 0.3)}Q${r1(x + r * 0.3)} ${r1(y + r * 0.8)} ${r1(x - r * 0.86)} ${r1(y + r * 0.3)}Z`, "#a5582e", { sw: 1.4 }); st([[-0.32, 0.12], [0.32, -0.12]], "#ffffff", 2); for (const t of [-0.2, 0, 0.2]) st([[t - 0.07, -t * 0.38 - 0.18], [t + 0.07, -t * 0.38 + 0.18]], "#ffffff", 1.6); });
  if (id === "hockey") return f(() => { st([[-0.62, -0.62], [0.3, 0.5], [0.66, 0.5]], "#c98a52", 3.4); st([[0.62, -0.62], [-0.3, 0.5], [-0.66, 0.5]], "#e8c08a", 3.4); k.ell(x, y + r * 0.72, r * 0.3, r * 0.14, INK, { ns: true }); });
  if (id === "bowling") return f(() => {
    for (const dx of [0.42, -0.42]) { k.path(`M${r1(x + r * (dx - 0.2))} ${r1(y + r * 0.62)}Q${r1(x + r * (dx - 0.34))} ${r1(y + r * 0.05)} ${r1(x + r * (dx - 0.1))} ${r1(y - r * 0.35)}Q${r1(x + r * dx)} ${r1(y - r * 1)} ${r1(x + r * (dx + 0.1))} ${r1(y - r * 0.35)}Q${r1(x + r * (dx + 0.34))} ${r1(y + r * 0.05)} ${r1(x + r * (dx + 0.2))} ${r1(y + r * 0.62)}Z`, "#ffffff", { sw: 1.2 }); st([[dx - 0.12, -0.3], [dx + 0.12, -0.3]], C.red, 2); }
    k.circ(x, y + r * 0.34, r * 0.46, "#8e4fd8", { sw: 1.4 }); for (const [a, b] of [[-0.08, 0.14], [0.12, 0.12], [0.04, 0.32]]) k.circ(x + a * r, y + b * r, r * 0.07, INK, { ns: true });
  });
  const ball = { tennis: "#d6f000", basketball: "#ff8a3d", soccer: "#ffffff", baseball: "#ffffff", volleyball: "#ffd84a" }[id];
  k.flat(() => k.circ(x, y, r - 2, ball, { sw: 1.4 }));
  f(() => {
    if (id === "tennis") { curve("M-0.62 -0.6Q-0.1 0 -0.62 0.6", "#ffffff", 2.2); curve("M0.62 -0.6Q0.1 0 0.62 0.6", "#ffffff", 2.2); }
    if (id === "basketball") { st([[0, -0.84], [0, 0.84]]); st([[-0.84, 0], [0.84, 0]]); curve("M-0.58 -0.6Q-0.06 0 -0.58 0.6", INK); curve("M0.58 -0.6Q0.06 0 0.58 0.6", INK); }
    if (id === "baseball") { curve("M-0.55 -0.65Q-0.12 0 -0.55 0.65", C.red, 2); curve("M0.55 -0.65Q0.12 0 0.55 0.65", C.red, 2); }
    if (id === "soccer") { k.poly(Array.from({ length: 5 }, (_, i) => [x + Math.sin((i / 5) * TAU) * r * 0.32, y - Math.cos((i / 5) * TAU) * r * 0.32]), INK, { ns: true }); for (let i = 0; i < 5; i++) { const s = Math.sin((i / 5) * TAU), c = -Math.cos((i / 5) * TAU); st([[s * 0.32, c * 0.32], [s * 0.8, c * 0.8]]); } }
    if (id === "volleyball") { curve("M-0.8 -0.1Q0 -0.5 0.62 0.52", "#1a6fd0", 2.4); curve("M0.1 -0.82Q0.5 0 -0.45 0.68", "#1a6fd0", 2.4); curve("M0.8 -0.1Q0.1 0.1 -0.2 -0.76", "#1a6fd0", 2.4); }
  });
}
/** What's played on inside an open bowl: a floor in the sport's color, with its lines. */
function floorOf(k, id, y, rx, ry) {
  const L = (p, c = "#ffffff", w = 1.8) => k.stroke(p.map(([a, b]) => [a * rx, y + b * ry]), c, w);
  const fill = { golf: "#4fb84a", tennis: "#2f86c8", soccer: "#4fae3c", baseball: "#5cb84a", football: "#4a9e3e", volleyball: "#f3dba0" }[id] ?? "#8a8f9a";
  k.ell(0, y, rx, ry, fill, { sw: 1.6 });
  k.flat(() => {
    if (id === "baseball") { k.poly([[0, y + ry * 0.8], [rx * 0.52, y + ry * 0.1], [0, y - ry * 0.55], [-rx * 0.52, y + ry * 0.1]], "#c98a5a", { ns: true }); k.poly([[0, y + ry * 0.45], [rx * 0.28, y + ry * 0.1], [0, y - ry * 0.22], [-rx * 0.28, y + ry * 0.1]], "#5cb84a", { ns: true }); for (const [a, b] of [[0, 0.72], [0.46, 0.1], [0, -0.48], [-0.46, 0.1]]) k.circ(a * rx, y + b * ry, 2.2, "#ffffff", { ns: true }); return; }
    if (id === "golf") { k.ell(rx * 0.2, y - ry * 0.1, rx * 0.4, ry * 0.36, "#8be06a", { ns: true }); k.ell(-rx * 0.45, y + ry * 0.2, rx * 0.2, ry * 0.2, "#f2dfb0", { ns: true }); L([[0.22, -0.1], [0.22, -1.1]], "#ffffff", 1.8); k.poly([[rx * 0.22, y - ry * 1.1], [rx * 0.5, y - ry * 0.86], [rx * 0.22, y - ry * 0.62]], C.red, { sw: 1 }); return; }
    if (id === "football" || id === "soccer") for (const t of [-0.6, -0.2, 0.2, 0.6]) k.poly([[rx * (t - 0.1), y - ry * 0.7], [rx * (t + 0.1), y - ry * 0.7], [rx * (t + 0.1), y + ry * 0.7], [rx * (t - 0.1), y + ry * 0.7]], "#ffffff", { ns: true, op: 0.12 });
    L([[-0.72, -0.5], [0.72, -0.5], [0.72, 0.5], [-0.72, 0.5], [-0.72, -0.5]]);
    L([[0, -0.5], [0, 0.5]]);
    if (id === "soccer") k.ell(0, y, rx * 0.17, ry * 0.2, "none", { sc: "#ffffff", sw: 1.6 });
    if (id === "football") for (const t of [-0.48, -0.24, 0.24, 0.48]) L([[t, -0.5], [t, 0.5]], "#ffffff", 1.1);
    if (id === "tennis" || id === "volleyball") { k.stroke([[0, y - ry * 0.62], [0, y + ry * 0.5]], INK, 3.4); k.stroke([[0, y - ry * 0.62], [0, y + ry * 0.5]], "#ffffff", 1.8); }
  });
}
function stadium(k, a) {
  const S = mat(a.stone, 0.3, 0.3), M = mat(a.marble, 0.4, 0.24), W = Math.max(...a.half.slice(0, 2)) * 8 + 2, two = a.high > 8.2, sq = 0.52;
  k.ell(0, 5, W + 16, (W + 16) * sq, S.r);
  k.ell(0, 0, W + 16, (W + 16) * sq, S.t);
  let y = -2;
  if (a.roof === "vault") { // a long hall under a barrel roof
    const w = 78, d = 56, h = 34, wall = k.box(-w / 2 - 22, -d / 2 - 4, 2, w + 44, d + 8, h, S);
    k.flat(() => { for (let u = 8; u < w + 40; u += 16) k.farch(wall.L, u, 4, 9, 22, "#d9c6ff", { sw: 1.4, cls: "lit" }); for (let u = 8; u < d; u += 15) k.farch(wall.R, u, 4, 9, 22, "#a48ad8", { sw: 1.4 }); });
    const prof = Array.from({ length: 11 }, (_, i) => { const t = Math.PI * (1 - i / 10); return [Math.cos(t) * (d / 2 + 8), h + 2 + Math.sin(t) * 30]; });
    k.prismX(prof, -w / 2 - 26, w / 2 + 26, mat(a.seats[0], 0.34, 0.3), { front: M.l });
    k.flat(() => { for (const x of [-34, -12, 10, 32]) k.path(`M${prof.map(([yy, z]) => k.P(x, yy, z).map(r1).join(" ")).join("L")}`, "none", { sc: M.t, sw: 2.2, op: 0.75 }); });
    k.ethGem(...k.P(0, 0, h + 50), 13, { color: a.gem, light: lit(a.gem, 0.6), dark: shd(a.gem, 0.25), deep: shd(a.gem, 0.45) });
  } else {
    y = storey(k, y, W, two ? 25 : 32, S, { n: 13, open: shd(a.stone, 0.72), sq, band: a.seats[0] });
    if (two) y = storey(k, y, W - 4, 23, M, { n: 13, open: shd(a.stone, 0.66), sq, band: a.gem });
    // the seats, step by step down to the floor
    k.ell(0, y, W - 4, (W - 4) * sq, M.t);
    if (a.roof === "dome") {
      k.dome(0, 0, -(y + 1), (W - 10) / 1.414, W * 0.56, mat(mix(a.gem, "#ffffff", 0.35), 0.45, 0.32), { ribs: 9 });
      k.ethGem(0, y - W * 0.56 - 11, 13, { color: a.gem, light: lit(a.gem, 0.6), dark: shd(a.gem, 0.25), deep: shd(a.gem, 0.45) });
    } else {
      k.flat(() => {
        k.ell(0, y + 2, W - 12, (W - 12) * sq, a.seats[0], { sw: 1.4 });
        k.ell(0, y + 6, W - 21, (W - 21) * sq, a.seats[1], { sw: 1 });
        k.ell(0, y + 10, W - 30, (W - 30) * sq, a.seats[0], { sw: 1 });
      });
      floorOf(k, a.id, y + 14, W - 38, (W - 38) * sq);
      if (a.roof === "velarium") k.flat(() => { // sails stretched over the stands
        for (let i = 0; i < 16; i++) {
          const p = (t, r) => [Math.cos(t) * r, y + 2 + Math.sin(t) * r * sq], t0 = (i / 16) * TAU, t1 = ((i + 1) / 16) * TAU;
          k.poly([p(t0, W - 5), p(t1, W - 5), p(t1, W - 24), p(t0, W - 24)].map(([x, yy], j) => [x, yy - (j > 1 ? 8 : 0)]), i % 2 ? "#ffffff" : a.gem, { sw: 1.2, op: 0.94 });
        }
      });
    }
  }
  // the way in, and the sport's sign over it
  const gy = W * sq + 3;
  k.path(archD(-17, 17, gy, gy, 0, 36), M.l);
  k.path(archD(-10, 10, gy, gy, 0, 27), shd(a.stone, 0.75));
  for (const s of [-1, 1]) { k.line([[s * 24, gy - 2], [s * 24, gy - 44]], C.iron, 2); k.g("anim-flag", () => k.poly([[s * 24, gy - 44], [s * 24 + s * 15, gy - 39], [s * 24, gy - 33]], a.gem, { sw: 1.2 }), { st: `transform-origin:${s > 0 ? "0%" : "100%"} 50%` }); }
  badge(k, a.id, 0, gy - 47, 13);
}

// ---------------------------------------------------------------- the Send Colosseum
function colosseum(k, c) {
  const W = c.half[1] * 8 - 14, sq = 0.52, S = mat("#d9b88a", 0.32, 0.32), M = mat("#efd9b0", 0.34, 0.28);
  k.ell(0, 9, W + 26, (W + 26) * sq, shd("#d9b88a", 0.35));
  k.ell(0, 2, W + 26, (W + 26) * sq, "#ead2a4");
  let y = storey(k, 0, W, 46, S, { n: 21, open: "#5a3a2c", sq });
  y = storey(k, y, W - 5, 42, S, { n: 21, open: "#5a3a2c", sq });
  // the attic: whole to the left, broken away to the right
  k.flat(() => {
    const p = (t, h) => [Math.cos(t) * (W - 9), y + Math.sin(t) * (W - 9) * sq - h], top = [], foot = [];
    for (let i = 0; i <= 26; i++) { const t = Math.PI * (1.12 - i * 0.034), h = Math.min(30, 4 + i * 7) - (i > 17 ? (i - 17) * 3.2 : 0) - (i % 2 && i > 15 ? 5 : 0); top.push(p(t, Math.max(3, h))); foot.push(p(t, 0)); }
    k.poly([...top, ...foot.reverse()], M.l, { sw: 2.4 });
    for (let i = 1; i < 16; i += 2) { const t = Math.PI * (1.12 - i * 0.034), [x, yy] = p(t, 8); k.poly([[x - 3, yy], [x + 3, yy], [x + 3, yy - 11], [x - 3, yy - 11]], "#5a3a2c", { ns: true }); }
  });
  k.ell(0, y, W - 14, (W - 14) * sq, M.t);
  k.flat(() => { for (const [i, col] of [[24, "#c9a272"], [38, "#e6c998"], [52, "#c9a272"], [66, "#e6c998"]]) k.ell(0, y + (i - 24) * 0.36 + 3, W - i, (W - i) * sq, col, { sw: 1.4 }); });
  k.ell(0, y + 22, W - 84, (W - 84) * sq, "#f6dfae", { sw: 2 });
  k.flat(() => { k.ell(0, y + 22, (W - 84) * 0.42, (W - 84) * 0.42 * sq, "none", { sc: "#5aa83c", sw: 4 }); k.sMark(0, y + 22, 14, "#5aa83c", 0.56); });
  // green banners, torches and the gate
  const gy = W * sq + 2;
  k.path(archD(-34, 34, gy, gy, 0, 82), M.l);
  k.path(archD(-21, 21, gy, gy, 0, 62), "#4a2e24");
  k.flat(() => { for (let x = -15; x <= 15; x += 7.5) k.stroke([[x, gy], [x, gy - 52]], C.iron, 1.8); });
  for (const s of [-1, 1]) {
    k.poly([[s * 58 - 11, gy - 72], [s * 58 + 11, gy - 72], [s * 58 + 11, gy - 34], [s * 58, gy - 26], [s * 58 - 11, gy - 34]].map(([x, yy]) => [x, yy - 8]), "#2f8f4e");
    k.flat(() => k.sMark(s * 58, gy - 60, 8, C.gold));
    k.line([[s * 88, gy - 8], [s * 88, gy - 34]], C.woodD, 3);
    k.glow(s * 88, gy - 42, 18, 18, C.gold, 0.8, { cls: "anim-glow" });
    k.g("anim-flicker", () => k.path(`M${s * 88 - 5} ${r1(gy - 34)}Q${s * 88} ${r1(gy - 56)} ${s * 88 + 5} ${r1(gy - 34)}Z`, C.flame, { sw: 1.2 }));
  }
}

// ---------------------------------------------------------------- Skate Island
/** The slab from above, its real pieces where they are (skate/park.js islandPlan), each standing up a little. */
function skate(k, s) {
  const U = 8, [x0, z0, x1, z1] = s.box.map((v) => v * U), con = mat("#a9b0ad", 0.3, 0.3), wood = mat("#cfa06a", 0.3, 0.34), dark = "#6b736f";
  const R = 26, slab = (dy) => `M${x0 + R} ${z0 + dy}L${x1 - R} ${z0 + dy}Q${x1} ${z0 + dy} ${x1} ${z0 + R + dy}L${x1} ${z1 - R + dy}Q${x1} ${z1 + dy} ${x1 - R} ${z1 + dy}L${x0 + R} ${z1 + dy}Q${x0} ${z1 + dy} ${x0} ${z1 - R + dy}L${x0} ${z0 + R + dy}Q${x0} ${z0 + dy} ${x0 + R} ${z0 + dy}Z`;
  k.path(slab(30), con.lo);
  k.path(slab(15), con.r);
  k.path(slab(0), con.l);
  k.flat(() => {
    k.path(slab(0), "none", { sc: C.lime2, sw: 5 });
    for (let x = x0 + 84; x < x1 - 20; x += 84) k.stroke([[x, z0 + 6], [x, z1 - 6]], "#949c98", 2);
    for (let y = z0 + 80; y < z1 - 20; y += 80) k.stroke([[x0 + 6, y], [x1 - 6, y]], "#949c98", 2);
    // the painted mark in the plaza
    k.ell(-20, 40, 118, 92, "#9fca3a", { ns: true, op: 0.5 }); k.sMark(-20, 40, 62, "#1c2416", 1);
  });
  const block = (x, z, w, d, h, m = con) => { const a = x * U - (w * U) / 2, b = z * U - (d * U) / 2, ww = w * U, dd = d * U, hh = h * 13; k.poly([[a, b + dd - hh], [a + ww, b + dd - hh], [a + ww, b + dd], [a, b + dd]], m.r); k.poly([[a, b - hh], [a + ww, b - hh], [a + ww, b + dd - hh], [a, b + dd - hh]], m.t); };
  // the half pipe on the north side: two walls curving up to their decks, copings lit
  for (const e of [-1, 1]) {
    const xa = e * 1.2 * U, xb = e * 5.6 * U, xc = e * 8 * U, zt = -30 * U, zb = -18 * U;
    for (let i = 0; i < 5; i++) { const t0 = i / 5, t1 = (i + 1) / 5; k.poly([[xa + (xb - xa) * t0, zt - 40 * t0 * t0], [xa + (xb - xa) * t1, zt - 40 * t1 * t1], [xa + (xb - xa) * t1, zb - 40 * t1 * t1], [xa + (xb - xa) * t0, zb - 40 * t0 * t0]], e < 0 ? lit("#cfa06a", 0.12 + 0.1 * i) : shd("#cfa06a", 0.04 + 0.08 * i), { sw: 1 }); }
    k.poly([[xb, zt - 40], [xc, zt - 40], [xc, zb - 40], [xb, zb - 40]], wood.t);
    k.poly([[xb, zb - 40], [xc, zb - 40], [xc, zb], [xa, zb]], wood.r);
    k.flat(() => k.stroke([[xb, zt - 40], [xb, zb - 40]], C.lime2, 4));
  }
  // the bowl
  k.path(ellD(26 * U, 4 * U, 82, 68), con.t);
  k.flat(() => { k.ell(26 * U, 4 * U, 70, 56, dark, { sw: 2 }); k.ell(26 * U, 4 * U + 7, 58, 44, "#8b9490", { ns: true }); k.ell(26 * U, 4 * U + 12, 38, 27, "#a9b0ad", { ns: true }); k.ell(26 * U, 4 * U, 70, 56, "none", { sc: C.lime2, sw: 4 }); });
  // the street line: a box with a stair, ledges, a pad, a funbox, rails
  block(-22, -6, 12, 5, 1);
  k.flat(() => { for (let i = 0; i < 3; i++) k.poly([[-24.5 * U, -28 + i * 7], [-19.5 * U, -28 + i * 7], [-19.5 * U, -21 + i * 7], [-24.5 * U, -21 + i * 7]], i % 2 ? con.l : con.hi, { sw: 1.4 }); });
  block(-6, 4, 7, 0.9, 0.45, mat("#d96a4a", 0.3, 0.34));
  block(2, 10, 6, 2.4, 0.3, mat("#7a9ae0", 0.3, 0.34));
  block(-14, 14, 9, 3, 0.8, mat("#d6b13f", 0.3, 0.34));
  for (const [x, z, l] of [[-2, 16, 7], [-25, -2, 3]]) { const a = (x - l / 2) * U, b = (x + l / 2) * U, y = z * U; k.line([[a, y], [a, y - 12]], C.steelD, 2); k.line([[b, y], [b, y - 12]], C.steelD, 2); k.line([[a - 3, y - 12], [b + 3, y - 12]], C.steel, 3.4); }
  // a quarter pipe along the west edge, a kicker in the south
  for (let i = 0; i < 4; i++) k.poly([[-37 * U + i * 13, 17 * U - (3 - i) * 11], [-37 * U + (i + 1) * 13, 17 * U - Math.max(0, 2 - i) * 11], [-37 * U + (i + 1) * 13, 27 * U - Math.max(0, 2 - i) * 11], [-37 * U + i * 13, 27 * U - (3 - i) * 11]], lit("#cfa06a", 0.3 - i * 0.07), { sw: 1.2 });
  k.poly([[84, 21 * U - 18], [108, 21 * U - 18], [112, 24 * U], [80, 24 * U]], wood.t);
  // the Big Air in the north-east: the tower, the roll-in, the kicker, the gap and the landing, running west
  const bz = -12 * U, bw = 48, prof = [[39.5 * U, 118], [37 * U, 118], [33 * U, 62], [28 * U, 16], [25 * U, 7], [22 * U, 30]], land = [[18 * U, 34], [15 * U, 32], [9 * U, 0]];
  for (const run of [prof, land]) {
    k.poly([...run.map(([x, h]) => [x, bz + bw / 2 - h]), [run.at(-1)[0], bz + bw / 2], [run[0][0], bz + bw / 2]], wood.r);
    k.poly([...run.map(([x, h]) => [x, bz - bw / 2 - h]), ...[...run].reverse().map(([x, h]) => [x, bz + bw / 2 - h])], wood.t);
    k.flat(() => k.stroke(run.map(([x, h]) => [x, bz - h]), C.lime2, 5));
  }
  for (const [x, z] of [[-38, -32], [38, 30], [-38, 30]]) { const p = [x * U, z * U]; k.line([p, [p[0], p[1] - 58]], C.iron, 3); k.glow(p[0], p[1] - 62, 34, 26, C.lime2, 0.6, { cls: "anim-glow" }); k.poly([[p[0] - 11, p[1] - 70], [p[0] + 11, p[1] - 70], [p[0] + 9, p[1] - 57], [p[0] - 9, p[1] - 57]], "#f4ffd0"); }
}

// ---------------------------------------------------------------- the race track's garage
function garage(k) {
  const w = mat("#eef1ea", 0.4, 0.26), roof = mat("#9ee81f", 0.26, 0.3), b = k.box(-104, -34, 0, 208, 68, 44, w);
  k.flat(() => { for (let i = 0; i < 5; i++) { k.fq(b.L, 10 + i * 40, 0, 40 + i * 40, 30, i === 2 ? "#2b3125" : "#cfd6d8", { sw: 1.8 }); if (i !== 2) for (const v of [8, 16, 24]) k.fstroke(b.L, [[10 + i * 40, v], [40 + i * 40, v]], "#a9b3b6", 1.4); } k.fq(b.R, 12, 14, 54, 32, C.glass, { sw: 1.8, cls: "lit" }); });
  k.box(-112, -42, 44, 224, 84, 9, roof);
  k.box(-30, -20, 53, 60, 40, 22, w);
  k.box(-36, -26, 75, 72, 52, 6, roof);
  const F = k.face(-30, 20, 53, 1, 0, 60, 22);
  k.flat(() => k.fq(F, 6, 5, 54, 18, C.glass, { sw: 1.6, cls: "lit" }));
  // the finish flag
  const p = k.P(118, 46, 0);
  k.line([p, [p[0], p[1] - 92]], C.iron, 3);
  k.g("anim-flag", () => { k.poly([[p[0], p[1] - 92], [p[0] + 52, p[1] - 90], [p[0] + 52, p[1] - 56], [p[0], p[1] - 58]], "#ffffff"); k.flat(() => { for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) k.poly([[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, c]) => [p[0] + (i + a) * 8.66, p[1] - 92 + (j + c) * 8.5 + (i + a) * 0.3]), INK, { ns: true }); }); }, { st: "transform-origin:0% 50%" });
  for (const [x, y, c] of [[-62, 78, "#e8443a"], [4, 92, "#c6f000"], [70, 80, "#3d8fe0"]]) car(k, ...k.P(x, y, 0), c);
}
/** A race car, side on. */
export function car(k, x, y, col) {
  const m = mat(col, 0.34, 0.34);
  for (const dx of [-15, 15]) k.circ(x + dx, y - 5, 5.6, "#22261b", { sw: 1.4 });
  k.path(`M${r1(x - 27)} ${r1(y - 6)}Q${r1(x - 28)} ${r1(y - 13)} ${r1(x - 18)} ${r1(y - 14)}Q${r1(x - 8)} ${r1(y - 24)} ${r1(x + 4)} ${r1(y - 23)}Q${r1(x + 13)} ${r1(y - 21)} ${r1(x + 17)} ${r1(y - 14)}Q${r1(x + 28)} ${r1(y - 12)} ${r1(x + 28)} ${r1(y - 6)}Z`, m.l);
  k.flat(() => { k.path(`M${r1(x - 13)} ${r1(y - 14)}Q${r1(x - 6)} ${r1(y - 21)} ${r1(x + 3)} ${r1(y - 20)}Q${r1(x + 9)} ${r1(y - 19)} ${r1(x + 13)} ${r1(y - 14)}Z`, "#cfe9ff", { sw: 1.2 }); k.stroke([[x - 26, y - 9], [x + 27, y - 9]], m.hi, 1.6); });
  for (const dx of [-15, 15]) k.flat(() => k.circ(x + dx, y - 5, 2.2, "#cfd6d8", { ns: true }));
}

// ---------------------------------------------------------------- the jet ski dock
export function jetski(k, x, y, col) {
  const m = mat(col, 0.34, 0.34);
  k.path(`M${r1(x - 20)} ${r1(y - 8)}L${r1(x + 24)} ${r1(y - 9)}Q${r1(x + 16)} ${r1(y + 2)} ${r1(x - 14)} ${r1(y + 1)}Z`, m.l);
  k.flat(() => k.path(`M${r1(x - 17)} ${r1(y - 3)}L${r1(x + 18)} ${r1(y - 3)}L${r1(x + 14)} ${r1(y)}L${r1(x - 14)} ${r1(y)}Z`, m.r, { ns: true }));
  k.path(`M${r1(x - 13)} ${r1(y - 9)}Q${r1(x - 6)} ${r1(y - 17)} ${r1(x + 5)} ${r1(y - 12)}L${r1(x + 8)} ${r1(y - 9)}Z`, "#22261b");
  k.line([[x + 6, y - 11], [x + 1, y - 21]], C.iron, 2);
  k.line([[x - 3, y - 21], [x + 5, y - 21]], C.iron, 2.2);
}
function dock(k) {
  const w = mat(C.woodL, 0.26, 0.36), d = k.box(-64, -20, 4, 128, 40, 6, w);
  k.flat(() => { for (let i = 1; i < 12; i++) k.stroke([d.T(i * 10.6, 0), d.T(i * 10.6, 40)], w.r, 1.6); });
  const b = k.box(-34, -14, 10, 44, 28, 24, mat("#f4efe0", 0.3, 0.28));
  k.flat(() => { k.fq(b.L, 8, 8, 30, 20, "#8fe0f5", { sw: 1.6 }); k.fq(b.R, 8, 0, 20, 19, C.woodD, { sw: 1.4 }); });
  k.gableX(-34, -14, 34, 44, 28, 14, mat("#22a7c8", 0.3, 0.34), mat("#f4efe0", 0.3, 0.28));
  k.flag(48, 12, 10, 44, C.lime2);
  jetski(k, -78, 24, "#ff7bd5");
  jetski(k, 72, 58, "#c6f000");
  jetski(k, 8, 74, "#45e5ff");
}

// ---------------------------------------------------------------- the ski lodges
function lodge(k, summer) {
  const wall = mat("#a86a3c", 0.26, 0.36), stone = mat("#a9a2ba", 0.28, 0.34), roof = summer ? mat("#3f8f4a", 0.28, 0.34) : mat("#f3f1ff", 0.5, 0.2);
  k.box(-62, -40, 0, 124, 84, 13, stone);
  const b = k.box(-54, -32, 13, 108, 66, 42, wall);
  k.flat(() => { for (let v = 7; v < 42; v += 7) { k.fstroke(b.L, [[0, v], [108, v]], wall.r, 1.2); k.fstroke(b.R, [[0, v], [66, v]], wall.lo, 1.2); } });
  for (const u of [12, 74]) k.win(b.L, u, 13, 20, 17);
  k.door(b.L, 43, 20, 30, { lit: true });
  k.win(b.R, 12, 13, 15, 16); k.win(b.R, 40, 13, 15, 16);
  k.gableX(-54, -32, 55, 108, 66, 44, roof, wall, { ov: 13, th: 7 });
  k.box(22, -20, 82, 15, 15, 32, stone);
  if (!summer) k.box(20, -22, 114, 19, 19, 4, roof);
  k.smoke(...k.P(29, -12, 128), { s: 1.3 });
  if (!summer) for (const [x, y] of [[-78, 30], [-88, 14]]) { const p = k.P(x, y + 34, 0); k.line([p, [p[0] + 5, p[1] - 38]], x < -80 ? "#45e5ff" : C.lime2, 3.4, { cap: "round" }); }
  k.tree(80, -34, 0, 2.3, "pine", summer ? "#2f7a3e" : "#2d6b52");
  k.tree(-72, -58, 0, 1.9, "pine", summer ? "#3f8f3a" : "#2d6b52");
  k.flag(-62, 44, 0, 62, summer ? C.gold : C.lime2);
}

// ---------------------------------------------------------------- the Send Spire
/** A tower of gray rock with ledges, holds up its face, a snowy crown and a flag at the top. */
function spire(k) {
  const rock = mat("#8d8a9c", 0.3, 0.36);
  k.ell(0, 0, 470, 170, "#c9c3e6", { op: 0.9, nol: true, ns: true });
  const L = [[-420, 40], [-392, -70], [-330, -150], [-318, -290], [-262, -380], [-250, -560], [-196, -650], [-182, -800], [-120, -880]], R = [[126, -872], [176, -770], [196, -620], [258, -540], [270, -390], [336, -300], [350, -150], [410, -60], [430, 50]];
  const d = `M${L.map((p) => p.join(" ")).join("L")}Q-60 -960 0 -950Q70 -958 126 -872L${R.slice(1).map((p) => p.join(" ")).join("L")}Q250 170 0 176Q-260 168 -420 40Z`;
  k.shaded(d, rock.l, () => {
    k.poly([[70, -990], [500, -990], [500, 220], [150, 220], [96, -60], [150, -330], [84, -600]], rock.r, { ns: true });
    k.poly([[-440, 60], [-300, 90], [-240, -180], [-150, -420], [-120, -700], [-70, -930], [-200, -900], [-460, -200]], rock.t, { ns: true, op: 0.75 });
    // cracks and ledges
    for (const [y, a, b, dip] of [[-90, -400, 408, 60], [-262, -336, 332, 48], [-440, -270, 266, 40], [-618, -214, 206, 30], [-776, -176, 170, 24]]) {
      k.path(`M${a} ${y}Q0 ${y + dip * 2} ${b} ${y}L${b} ${y + 24}Q0 ${y + dip * 2 + 30} ${a} ${y + 26}Z`, rock.lo, { ns: true, op: 0.8 });
      k.path(`M${a} ${y - 3}Q0 ${y + dip * 2 - 3} ${b} ${y - 3}`, "none", { sc: "#f4f1ff", sw: 13 });
    }
    k.stroke([[-120, 130], [-96, -40], [-150, -210], [-92, -380], [-120, -560]], rock.lo, 7, { op: 0.6 });
    k.stroke([[210, 90], [170, -110], [222, -260]], rock.lo, 7, { op: 0.6 });
  });
  // the crown of snow, and the hollow top
  k.path("M-182 -800Q-150 -880 -120 -880Q-60 -960 0 -950Q70 -958 126 -872L176 -770Q150 -800 120 -782Q96 -740 62 -778Q30 -720 -8 -772Q-52 -726 -84 -784Q-128 -752 -182 -800Z", "#ffffff");
  k.ell(2, -884, 78, 26, "#6b6684");
  k.flat(() => k.ell(2, -878, 60, 17, "#4a4560", { ns: true }));
  // the climbing face: a wall of bright holds, a rope, somebody on the way up
  k.path("M-86 150Q-60 -20 -78 -240Q-92 -470 -46 -690L52 -690Q86 -470 72 -240Q60 -20 90 150Q0 172 -86 150Z", "#b9b4c9");
  k.flat(() => {
    const cols = [C.lime2, C.pink, C.gold, "#45e5ff"];
    for (let i = 0; i < 46; i++) { const y = 120 - i * 17.2, x = Math.sin(i * 2.4) * 46; k.ell(x, y, 9, 7, cols[i % 4], { sw: 2.4 }); }
    k.stroke([[8, -690], [20, -300], [4, 120]], C.gold, 3.4, { op: 0.9 });
  });
  k.sendy(16, -330, 30, { flame: false, wave: true });
  k.line([[0, -950], [0, -1092]], C.iron, 6);
  k.g("anim-flag", () => k.poly([[0, -1092], [104, -1066], [0, -1034]], C.lime2), { st: "transform-origin:0% 50%" });
}

// ---------------------------------------------------------------- the Quadlands' gate
function quad(k) {
  const wood = mat(C.wood, 0.26, 0.36);
  for (const x of [-86, 86]) k.box(x - 9, -9, 0, 18, 18, 86, wood);
  const F = k.face(-95, 9, 70, 1, 0, 190, 34);
  k.box(-95, -9, 70, 190, 18, 34, mat("#d9552e", 0.28, 0.34));
  k.flat(() => { for (let i = 0; i < 12; i++) k.fq(F, i * 15.83, i % 2 ? 26 : 30, (i + 1) * 15.83, i % 2 ? 30 : 34, i % 2 ? "#ffffff" : INK, { ns: true }); });
  const c = F(95, 13);
  k.sendCoin(c[0], c[1], 11);
  for (const [x, y] of [[-122, 40], [-106, 58], [124, -10], [110, 26]]) for (let i = 0; i < 3; i++) { const p = k.P(x, y, i * 8); k.ell(p[0], p[1] - 4, 15, 9, i % 2 ? "#ffffff" : "#22261b"); k.flat(() => k.ell(p[0], p[1] - 4, 6, 3.4, INK, { ns: true })); }
  const p = k.P(12, 92, 0); // a quad bike
  for (const dx of [-17, 17]) k.circ(p[0] + dx, p[1] - 9, 10, "#22261b");
  k.path(`M${r1(p[0] - 25)} ${r1(p[1] - 15)}L${r1(p[0] - 10)} ${r1(p[1] - 24)}L${r1(p[0] + 8)} ${r1(p[1] - 22)}L${r1(p[0] + 25)} ${r1(p[1] - 16)}L${r1(p[0] + 16)} ${r1(p[1] - 11)}L${r1(p[0] - 16)} ${r1(p[1] - 11)}Z`, C.lime2);
  k.line([[p[0] + 9, p[1] - 22], [p[0] + 4, p[1] - 35]], C.iron, 2.6);
  k.flag(-86, -9, 104, 34, C.lime2);
  k.flag(86, -9, 104, 34, C.gold);
}

// ---------------------------------------------------------------- the Send Moon, from below
function moon(k, D) {
  const R = D.r * 8, B = "#b9d6f4", pits = [[-0.42, -0.3, 0.2], [0.3, -0.46, 0.13], [0.46, 0.12, 0.17], [-0.2, 0.44, 0.15], [-0.62, 0.16, 0.1], [0.12, 0.7, 0.09], [0.02, -0.72, 0.08], [0.7, -0.24, 0.07], [-0.08, 0.02, 0.07]];
  k.glow(0, 0, R * 1.24, R * 1.24, "#cfe6ff", 0.55);
  k.shaded(ellD(0, 0, R, R), B, () => {
    k.ell(-R * 0.2, -R * 0.2, R * 0.86, R * 0.86, "#d3e6fb", { ns: true });
    k.path(`M${r1(R * 0.62)} ${r1(-R)}Q${r1(R * 0.9)} ${r1(R * 0.5)} ${r1(-R * 0.5)} ${r1(R)}L${r1(R)} ${r1(R)}L${r1(R)} ${r1(-R)}Z`, "#8fb0dc", { ns: true, op: 0.55 });
    for (const [x, y, r] of pits) {
      k.ell(x * R, y * R, r * R, r * R, "#93b4dd", { ns: true });
      k.ell(x * R + r * R * 0.14, y * R + r * R * 0.16, r * R * 0.84, r * R * 0.84, "#abcaec", { ns: true });
    }
  });
  k.sMark(R * 0.04, -R * 0.12, R * 0.2, "#5f86bd");
}

// ---------------------------------------------------------------- as sheets
const DRAW = {
  palace: (k) => palace(k),
  colosseum: (k, D) => colosseum(k, D.colosseum),
  skate: (k, D) => skate(k, D.skate),
  garage: (k) => garage(k),
  dock: (k) => dock(k),
  lodge: (k) => lodge(k, false),
  "lodge-summer": (k) => lodge(k, true),
  spire: (k) => spire(k),
  quad: (k) => quad(k),
  moon: (k, D) => moon(k, D.moon),
};
const made = new Map();
/** A landmark's drawing: { w, h, anchor (what of it stands on its point), svg }. */
export function landmarkArt(plan, art) {
  if (made.has(art)) return made.get(art);
  const k = kit({ seed: [...art].reduce((s, c) => s * 31 + c.charCodeAt(0), 11) & 0xffff });
  const D = plan.data, a = art.startsWith("stadium-") && D.arenas.find((q) => q.id === art.slice(8));
  if (a) stadium(k, a);
  else DRAW[art](k, D);
  const [x0, y0, x1, y1] = svgBounds(`<g>${k.body()}</g>`), pad = 4;
  const w = Math.ceil(x1 - x0 + 2 * pad), h = Math.ceil(y1 - y0 + 2 * pad), ax = r1(-x0 + pad), ay = r1(-y0 + pad);
  const out = { w, h, anchor: [ax / w, ay / h], svg: k.svg({ w, h, ax, ay, attrs: ' aria-hidden="true" focusable="false"' }) };
  made.set(art, out);
  return out;
}
