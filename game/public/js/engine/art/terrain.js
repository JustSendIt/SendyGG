// The 2D map's land: Sendy Universe from above, in two still pictures laid over each other, in the map's units
// (universe.js: 8 to the meter; everything stands where it stands in 3D).
//
//   far    what you see from high up: the mist beyond the world's edge, the snow mountains with their trails, lifts and
//          woods, the sea, the race track over it, the round land with its districts, the flower's roads, the palace's court
//   near   what shows as you come closer: grass and sand, the trees, flowers and rocks of each district, the lamps
//
// sheets.js draws them, with the buildings (towns.js) on top, so a move of the map only slides finished pictures. What
// moves on its own is life.js. Day, dusk and night: `time` is 0..1 (0 = midnight, 0.25 = dawn, 0.5 = noon, 0.75 = dusk).
//
//   drawFar(plan, time), drawNear(plan, time)   the pictures, as SVG text
//   phase(time) → { day, dusk, night } weights; outside(time): the color beyond the picture
import { INK, C, mat, mix, rng } from "./palette.js";
import { kit, r1 } from "./kit.js";
import { U } from "./universe.js";

// ---------------------------------------------------------------- time of day
const ss = (a, b, t) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
export function phase(time = 0.5) {
  const t = ((time % 1) + 1) % 1;
  const day = ss(0.2, 0.32, t) * (1 - ss(0.68, 0.8, t));
  const night = Math.min(1, Math.max(0, 1 - ss(0.14, 0.26, t) + ss(0.76, 0.88, t)));
  const dusk = Math.max(0, 1 - day - night);
  const s = day + dusk + night || 1;
  return { day: day / s, dusk: dusk / s, night: night / s };
}
/** For each part of the day: the veil laid over everything, how bright the lights and the stars are, and the mist beyond the edge. */
const LIGHT = {
  day: { veil: "#1b2c6e", dark: 0, lights: 0, stars: 0, out: "#4a4178", mist: "#8d83bd" },
  dusk: { veil: "#5a2470", dark: 0.34, lights: 0.75, stars: 0.5, out: "#2b2048", mist: "#5b4583" },
  night: { veil: "#060b33", dark: 0.56, lights: 1, stars: 1, out: "#0f0c24", mist: "#2a2355" },
};
function lightAt(time) {
  const w = phase(time), n = (k) => LIGHT.day[k] * w.day + LIGHT.dusk[k] * w.dusk + LIGHT.night[k] * w.night;
  const c = (k) => mix(mix(LIGHT.day[k], LIGHT.dusk[k], w.dusk / (w.day + w.dusk || 1)), LIGHT.night[k], w.night);
  return { veil: c("veil"), dark: n("dark"), lights: n("lights"), stars: n("stars"), out: c("out"), mist: c("mist") };
}
/** The color beyond the picture's edge (the map's container shows it when you zoom all the way out). */
export const outside = (time) => lightAt(time).out;

// ---------------------------------------------------------------- the file's lines as paths
/** One of the file's lines (a first point, then steps): as it is, a path with relative steps. */
const rel = (d, close = true) => `M${d[0]} ${d[1]}l${d.slice(2).join(" ")}${close ? "Z" : ""}`;
const shapes = (list) => list.map((d) => rel(d)).join("");
const open = (list) => list.map((d) => rel(d, false)).join("");
const dPts = (pts, close) => "M" + pts.map((p) => r1(p[0]) + " " + r1(p[1])).join("L") + (close ? "Z" : "");
const stroke = (color, w, o = "") => `fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${o}`;

// ---------------------------------------------------------------- what grows and stands about (drawn once, used many times)
function propKit(fn, seed, color) {
  const k = kit({ seed, color });
  fn(k);
  return k;
}
const tree = (s, kind, col) => (k) => k.tree(0, 0, 0, s, kind, col);
const PROPS = {
  oak: tree(1.6, "round", "#3f8f3a"), oak2: tree(1.35, "round", "#2f7a3e"), maple: tree(1.45, "round", "#e0862f"), birch: tree(1.35, "round", "#a8cf4a"),
  leafy: tree(1.55, "round", "#6dbb3c"), pine: tree(1.6, "pine", "#235c2c"), pine2: tree(1.3, "pine", "#2d6b3a"), cherry: tree(1.45, "round", "#ee8fc0"),
  apple: (k) => { k.tree(0, 0, 0, 1.4, "round", "#5fae3c"); k.flat(() => { for (const [x, y] of [[-9, -34], [3, -42], [9, -30], [-2, -27], [-12, -26]]) k.circ(x, y, 2.6, C.red, { sw: 1 }); }); },
  bush: (k) => k.bush(0, 0, 0, 8, "#4f9a3a"),
  azalea: (k) => { k.bush(0, 0, 0, 8, "#4f9a3a"); k.flat(() => { for (const [x, y] of [[-6, -7], [0, -11], [6, -7], [2, -5], [-3, -3]]) k.circ(x, y, 2.2, "#ff8fc6", { sw: 0.8 }); }); },
  hedge: (k) => k.sphere(0, -8, 10, 9, mat("#4f9a3a", 0.3, 0.4)),
  tulips: (k) => { for (const [x, y, c] of [[-9, 1, C.red], [-3, -2, C.gold], [3, 2, "#ff8fc6"], [9, -1, "#ffffff"], [0, 6, C.vio]]) { k.flat(() => k.stroke([[x, y], [x, y - 6]], C.greenD, 1.6)); k.path(`M${x - 2.6} ${y - 6}Q${x - 3} ${y - 12} ${x} ${y - 10}Q${x + 3} ${y - 12} ${x + 2.6} ${y - 6}Q${x} ${y - 3.4} ${x - 2.6} ${y - 6}Z`, c, { sw: 1 }); } },
  flowers: (k) => { for (const [x, y, c] of [[-7, 0, "#ff8fc6"], [4, -3, "#ffffff"], [0, 5, C.gold], [9, 3, "#ff8fc6"], [-3, -5, C.gold]]) k.circ(x, y - 2, 2.4, c, { sw: 0.9 }); },
  lilies: (k) => { for (const [x, y] of [[-6, 0], [5, -2], [0, 4]]) { k.flat(() => k.stroke([[x, y], [x, y - 5]], C.greenD, 1.4)); k.circ(x, y - 7, 2.8, "#ffffff", { sw: 1 }); k.flat(() => k.circ(x, y - 7, 1, C.gold, { ns: true })); } },
  rock: (k) => { k.rock(0, 0, 0, 9, "#9a94ad"); k.rock(10, 6, 0, 5, "#9a94ad"); },
  slate: (k) => { k.rock(0, 0, 0, 11, "#5f6d78"); k.rock(-10, 7, 0, 6, "#5f6d78"); },
  redrock: (k) => { k.rock(0, 0, 0, 11, "#c0705a"); k.rock(12, 6, 0, 6, "#c0705a"); },
  crystal: (k) => crystal(k, C.dia), crystalV: (k) => crystal(k, "#c9b8ff"),
  cactus: (k) => cactus(k, 1.25, true), cactus2: (k) => cactus(k, 0.95, false),
  palm: (k) => palm(k, 1.25), palm2: (k) => palm(k, 1),
  hay: (k) => { k.cyl(0, 0, 0, 7, 9, mat("#e2bd55", 0.26, 0.34), { bands: [0.3, 0.7] }); },
  bench: (k) => { const w = mat(C.woodL, 0.24, 0.36); k.box(-10, -3, 4, 20, 6, 2.4, w); for (const x of [-7, 7]) k.line([k.P(x, 0, 0), k.P(x, 0, 4)], INK, 1.8); k.box(-10, -3, 6.4, 20, 1.8, 7, w); },
  lamp: (k) => lantern(k, "#ffe9a8"), lampL: (k) => lantern(k, "#eaff9c"),
};
/** A street lamp: an iron post, a lantern of pale glass (its light is laid over it by the hour: drawNear). */
function lantern(k, glass) {
  k.line([[0, 0], [0, -30]], C.iron, 2.8);
  k.ell(0, 0, 5, 2.6, C.iron);
  k.poly([[-4.6, -30], [4.6, -30], [6, -40], [-6, -40]], glass);
  k.poly([[-7.4, -40], [7.4, -40], [0, -47]], C.iron);
}
function palm(k, s) {
  const t = mat("#b98a55", 0.26, 0.36);
  k.path(`M${-3 * s} 1Q${-2 * s} ${-20 * s} ${3 * s} ${-36 * s}L${7 * s} ${-35 * s}Q${3 * s} ${-18 * s} ${3 * s} 1Z`, t.l);
  k.flat(() => { for (let i = 1; i < 6; i++) k.stroke([[(-2.4 + i * 0.9) * s, -6 * i * s], [(3 + i * 0.7) * s, -6 * i * s]], t.lo, 1.2); });
  const [x, y] = [5 * s, -37 * s];
  for (const [a, l, c] of [[2.9, 21, "#2f8a4a"], [0.3, 21, "#2f8a4a"], [3.6, 20, "#46a85c"], [-0.5, 20, "#3a9a52"], [4.4, 17, "#5cc070"], [5.1, 16, "#5cc070"]]) {
    const ex = x + Math.cos(a) * l * s, ey = y + Math.sin(a) * l * s * 0.62 + 7 * s, mx = x + Math.cos(a) * l * 0.55 * s, my = y + Math.sin(a) * l * 0.55 * s - 6 * s;
    k.path(`M${r1(x)} ${r1(y)}Q${r1(mx)} ${r1(my - 4 * s)} ${r1(ex)} ${r1(ey)}Q${r1(mx)} ${r1(my + 5 * s)} ${r1(x)} ${r1(y + 2 * s)}Z`, c, { sw: 1.4 });
  }
  k.flat(() => { for (const dx of [-2.4, 2.4]) k.circ(x + dx * s, y + 3 * s, 2.4 * s, "#8a5a34", { sw: 1 }); });
}
function cactus(k, s, flower) {
  const m = mat("#4c9a5c", 0.3, 0.42);
  const cap = (x, y0, y1, w) => `M${r1(x - w)} ${r1(y0)}L${r1(x - w)} ${r1(y1 + w)}Q${r1(x - w)} ${r1(y1)} ${r1(x)} ${r1(y1)}Q${r1(x + w)} ${r1(y1)} ${r1(x + w)} ${r1(y1 + w)}L${r1(x + w)} ${r1(y0)}Z`;
  const part = (d, x, w) => k.shaded(d, m.l, () => {
    k.poly([[x + w * 0.2, -60 * s], [x + w + 3, -60 * s], [x + w + 3, 6], [x + w * 0.2, 6]], m.r, { ns: true });
    k.poly([[x - w * 0.62, -60 * s], [x - w * 0.3, -60 * s], [x - w * 0.3, 6], [x - w * 0.62, 6]], m.hi, { ns: true, op: 0.5 });
  });
  k.poly([[-3 * s, -10 * s], [-10 * s, -10 * s], [-10 * s, -15 * s], [-3 * s, -15 * s]], m.l);
  part(cap(-10 * s, -10 * s, -24 * s, 3 * s), -10 * s, 3 * s);
  k.poly([[3 * s, -15 * s], [10 * s, -15 * s], [10 * s, -20 * s], [3 * s, -20 * s]], m.r);
  part(cap(10 * s, -15 * s, -28 * s, 2.8 * s), 10 * s, 2.8 * s);
  part(cap(0, 1, -36 * s, 4.3 * s), 0, 4.3 * s);
  if (flower) k.circ(0, -36 * s - 1.6, 3, "#ff8fc6", { sw: 1 });
}
function crystal(k, col) {
  const m = mat(col, 0.35, 0.4);
  k.glow(0, -10, 22, 19, col, 0.55);
  for (const [dx, h, w] of [[-8, 19, 4.6], [8, 16, 4.2], [0, 29, 5.8]]) {
    k.poly([[dx - w, 0], [dx - w, -h + 4], [dx, -h - 2], [dx + w, -h + 4], [dx + w, 0], [dx, 2]], m.l);
    k.flat(() => { k.poly([[dx, -h - 2], [dx + w, -h + 4], [dx + w, 0], [dx, 2]], m.r, { ns: true }); k.poly([[dx - w + 1, -h + 4], [dx - 0.5, -h], [dx - 0.5, -h + 10], [dx - w + 1, -h + 12]], "#ffffff", { ns: true, op: 0.5 }); });
  }
}

// ---------------------------------------------------------------- the far picture
/** A mountain as a painted ski map draws it: its lit face, its face in shade, the ridge in ink, its foot fading into the snow. */
function peak(x, y, h, w, R, id, tall = true) {
  const side = (s) => Array.from({ length: 6 }, (_, i) => { const t = (i + 1) / 6, j = (R() - 0.5) * 0.09 + (i % 2 ? 0.045 : -0.035); return [x + s * w * Math.min(1, t ** 1.12 + j * 0.6), y - h * Math.max(0, (1 - t) ** 1.12 + (t < 0.95 ? j : 0))]; });
  const L = side(-1), Q = side(1), top = [x, y - h];
  const cut = [0.16, 0.05, 0.2, 0.1, 0.26, 0.2].map((c, i) => [x + w * (c + (R() - 0.5) * 0.07) * (0.35 + i * 0.16), y - h * (1 - (i + 1) / 6)]);
  const lit = [...[...L].reverse(), top, ...cut], dark = [top, ...Q, ...[...cut].reverse()];
  const crack = (pts, f) => pts.map((p, i) => (i ? [p[0] + f * w * 0.2, p[1] + h * 0.03] : p));
  return (
    `<path d="${dPts(lit, true)}" fill="url(#${id}lit)"/><path d="${dPts(dark, true)}" fill="url(#${id}shade)"/>` +
    `<path d="${dPts([top, ...cut.slice(0, 5)])}${dPts(crack(L.slice(1, 4), 0.7))}${dPts(crack(Q.slice(0, 3), -0.6))}" ${stroke("#7f88c8", tall ? 13 : 9, ' opacity=".55"')}/>` +
    `<path d="${dPts([...[...L].reverse(), top, ...Q])}" ${stroke(INK, tall ? 21 : 15)}/>`
  );
}
/** The compass rose, its north the Send rocket. */
function compass(k, R0) {
  k.circ(0, 0, R0 + 6, C.ink2, { op: 0.9 });
  k.flat(() => {
    k.circ(0, 0, R0, "none", { sc: C.lime2, sw: 2.4, nol: true, op: 0.9 });
    k.circ(0, 0, R0 - 9, "none", { sc: C.lime2, sw: 1, nol: true, op: 0.45 });
    for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, r0 = R0 - (i % 4 ? 4 : 9); k.stroke([[Math.cos(a) * r0, Math.sin(a) * r0], [Math.cos(a) * R0, Math.sin(a) * R0]], C.lime2, i % 4 ? 1 : 2, { op: 0.8 }); }
  });
  const star = (a, len, w, col, shade) => { const ca = Math.cos(a), sa = Math.sin(a), tip = [ca * len, sa * len]; k.poly([[0, 0], [-sa * w, ca * w], tip], col); k.flat(() => k.poly([[0, 0], [sa * w, -ca * w], tip], shade, { ns: true })); };
  for (let i = 0; i < 4; i++) star(Math.PI / 4 + (i * Math.PI) / 2, R0 * 0.62, 7, C.gold, C.goldD);
  for (let i = 1; i < 4; i++) star(-Math.PI / 2 + (i * Math.PI) / 2, R0 * 0.86, 9, "#e8eef5", "#9aa8b8");
  k.rocket(0, -4, 13, { flame: false });
  k.circ(0, 8, 4, C.lime2);
}
/** A small chalet (the lodges that aren't a landmark of their own) and a lift's station with its roof in the lift's color. */
function chalet(k) {
  const w = mat("#a86a3c", 0.26, 0.36), b = k.box(-34, -22, 0, 68, 44, 30, w);
  k.win(b.L, 8, 9, 15, 13); k.win(b.L, 45, 9, 15, 13); k.door(b.L, 27, 14, 21);
  k.gableX(-34, -22, 30, 68, 44, 28, mat("#f3f1ff", 0.5, 0.2), w, { ov: 9, th: 5 });
}
const station = (color) => (k) => { k.box(-26, -20, 0, 52, 40, 26, mat("#e8e6f4", 0.4, 0.3)); k.box(-34, -28, 26, 68, 56, 10, mat(color === "#16121f" ? "#3a3550" : color, 0.3, 0.34)); };

const SNOW = ["#d6dffa", "#dde5fc", "#e4eafd", "#eaeffe", "#f0f4ff", "#f7f9ff", "#fdfdff"];
let FAR = null;
/** Everything of the far picture that doesn't change with the hour. */
function farStatic(plan) {
  if (FAR?.plan === plan) return FAR;
  const { data: D, X, Y, mid } = plan, M = D.mountains, R = rng(20261229);
  const land = `transform="translate(${X(0)} ${Y(0)}) scale(${U / 10})"`, hills = `transform="translate(${X(0)} ${Y(0)}) scale(${U})"`; // (the file's units: 0.1 m, 1 m)
  const defs = [], L = [];
  const put = (id, fn, seed, color) => { const k = propKit(fn, seed, color); defs.push(k.defs().replace(/^<defs>|<\/defs>$/g, ""), `<g id="§${id}">${k.body()}</g>`); };
  const lines = { track: rel(D.track.line), lanes: open(D.roads.lanes), doors: open(D.roads.doors), shore: shapes(D.shore) };
  defs.push(`<path id="§shore" d="${lines.shore}"/><path id="§lanes" d="${lines.lanes}"/><path id="§track" d="${lines.track}"/><path id="§snow" d="${shapes(M.bands[0].d)}" fill-rule="evenodd"/>`);
  const edge = dPts(D.edge.map(([x, z]) => [X(x), Y(z)]), true);
  defs.push(`<clipPath id="§edge"><path d="${edge}"/></clipPath><clipPath id="§on"><path d="${lines.shore}"/></clipPath>`);
  defs.push(`<linearGradient id="§lit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".62" stop-color="#eef2ff"/><stop offset="1" stop-color="#e6ecfd" stop-opacity="0"/></linearGradient>`);
  defs.push(`<linearGradient id="§shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3bbe8"/><stop offset=".62" stop-color="#c3cbf0"/><stop offset="1" stop-color="#dbe2fa" stop-opacity="0"/></linearGradient>`);
  defs.push(`<radialGradient id="§sea" cx="${mid[0]}" cy="${mid[1]}" r="${640 * U}" gradientUnits="userSpaceOnUse"><stop offset=".5" stop-color="#3fc3d2"/><stop offset=".57" stop-color="#249fc6"/><stop offset=".72" stop-color="#1a78b4"/><stop offset=".9" stop-color="#17609d"/><stop offset="1" stop-color="#2f86bd"/></radialGradient>`);

  // --- the sea, and the snow coming down to it all round
  L.push(`<g clip-path="url(#§edge)"><rect width="${plan.width}" height="${plan.height}" fill="url(#§sea)"/>`);
  L.push(`<g ${hills}><use href="#§snow" ${stroke("#8fe3ee", 62, ' opacity=".2"')}/><use href="#§snow" ${stroke("#c9f4f8", 30, ' opacity=".35"')}/><use href="#§snow" ${stroke("#ffffff", 11, ' opacity=".85"')}/><use href="#§snow" fill="${SNOW[0]}"/>`);
  M.bands.slice(1).forEach((b, i) => L.push(`<path d="${shapes(b.d)}" fill="${SNOW[i]}" fill-rule="evenodd"/>`));
  if (M.summer.length) L.push(`<path d="${shapes(M.summer)}" fill="#93cc5c" fill-rule="evenodd"/>`);
  M.shade.forEach((s, i) => L.push(`<path d="${shapes(s)}" fill="#5a65c4" opacity="${[0.14, 0.17, 0.2][i]}" fill-rule="evenodd"/>`));
  L.push(`<path d="${shapes(M.glow)}" fill="#ffffff" opacity=".6" fill-rule="evenodd"/></g>`);
  // the highest mountains, drawn standing up, the farthest first
  const tops = M.peaks.flatMap(([x, z, h]) => { const H = 700 + h * U * 0.42, W2 = H * 0.95; return [[x, z - 6, H * 0.6, W2 * 0.62, -0.86], [x, z - 4, H * 0.68, W2 * 0.66, 0.9], [x, z, H, W2, 0]].map(([a, b, hh, ww, side]) => [X(a) + side * W2, Y(b), hh, ww, side === 0]); });
  L.push(`<g class="map-peaks">`);
  for (const [x, y, h, w, tall] of tops.sort((a, b) => a[1] - b[1])) L.push(peak(x, y, h, w, R, "§", tall));
  L.push(`</g>`);
  // the trails: the groomed snow, then a line in the grade's color; dirt on the summer mountain
  L.push(`<g ${hills}>`);
  const summer = new Set(M.resorts.filter((r) => r.summer).map((r) => r.id));
  for (const t of M.trails) { const d = rel(t.line, false), dirt = summer.has(t.area); L.push(`<path d="${d}" ${stroke(dirt ? "#6f4a2c" : "#c3cdf3", t.wide + (dirt ? 5 : 4))}/><path d="${d}" ${stroke(dirt ? "#c08a58" : "#ffffff", t.wide)}/>`); }
  for (const t of M.trails) { const d = rel(t.line, false); L.push(`<path d="${d}" ${stroke(INK, 6.4)}/><path d="${d}" ${stroke(t.color === "#16121f" ? "#2c2742" : t.color, 3.8)}/>`); }
  for (const [ax, az, bx, bz, color] of M.lifts) L.push(`<path d="M${ax} ${az}L${bx} ${bz}" ${stroke(INK, 3)}/><path d="M${ax} ${az}L${bx} ${bz}" fill="none" stroke="${color === "#16121f" ? "#6d62a0" : color}" stroke-width="1.8" stroke-dasharray="11 7"/>`);
  L.push(`</g>`);
  // the Quadlands' dirt, with its tracks and jumps
  const Q = D.quad.corners.map(([x, z]) => [X(x), Y(z)]), at = (u, v) => [0, 1].map((i) => (Q[0][i] * (1 - u) + Q[3][i] * u) * (1 - v) + (Q[1][i] * (1 - u) + Q[2][i] * u) * v);
  L.push(`<path d="${dPts(Q, true)}" fill="#9a6438" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/><path d="${dPts([at(0.06, 0.05), at(0.94, 0.05), at(0.94, 0.95), at(0.06, 0.95)], true)}" fill="#b0763f"/>`);
  const loop = [[0.2, 0.14], [0.8, 0.14], [0.84, 0.36], [0.5, 0.44], [0.82, 0.6], [0.8, 0.86], [0.2, 0.86], [0.17, 0.6], [0.42, 0.5], [0.18, 0.36]].map(([u, v]) => at(u, v));
  L.push(`<path d="${dPts(loop, true)}" ${stroke("#6f4526", 62)}/><path d="${dPts(loop, true)}" ${stroke("#d8a468", 44)}/><path d="${dPts(loop, true)}" fill="none" stroke="#a8713c" stroke-width="5" stroke-dasharray="26 18"/>`);
  for (const [u, v] of [[0.5, 0.14], [0.66, 0.4], [0.5, 0.86], [0.18, 0.72]]) { const [x, y] = at(u, v); L.push(`<path d="M${r1(x - 44)} ${r1(y + 16)}L${r1(x - 20)} ${r1(y - 26)}L${r1(x + 20)} ${r1(y - 26)}L${r1(x + 44)} ${r1(y + 16)}Z" fill="#c98a52" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`); }
  // the Spire's landing ring
  const [tx, tz, tr] = D.spire.zone;
  for (const [f, c] of [[1.07, INK], [1, C.lime2], [0.72, "#ffffff"], [0.46, "#ff7bd5"], [0.2, "#ffffff"]]) L.push(`<circle cx="${X(tx)}" cy="${Y(tz)}" r="${r1(tr * U * f)}" fill="${c}"/>`);
  // the woods, lift stations and small lodges, the farthest first
  for (const [id, c] of [["pine", "#33685c"], ["pineS", "#2f7a3e"]]) defs.push(`<g id="§${id}"><path d="M0 -104L30 -54H17L42 -10H8V8H-8V-10H-42L-17 -54H-30Z" fill="${c}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M0 -104L30 -54H17L42 -10H8V8H0Z" fill="${mix(c, "#141a12", 0.32)}"/>${id === "pine" ? `<path d="M0 -104L17 -76Q6 -70 0 -78Q-8 -68 -17 -76ZM-17 -54L-28 -36Q-14 -30 -6 -40Z" fill="#ffffff"/>` : ""}</g>`);
  put("chalet", chalet, 31);
  const marks = new Set(plan.landmarks.map((l) => `${Math.round(l.x)},${Math.round(l.y)}`));
  const green = (x, z) => { const S = M.resorts.find((r) => r.summer); return S && Math.hypot(x - S.foot[0], z - S.foot[1]) < 1000 && x > S.foot[0] - 160; };
  const stand = M.trees.map(([x, z], i) => [Y(z), `<use href="#§${green(x, z) && z < -560 ? "pineS" : "pine"}" transform="translate(${r1(X(x))} ${r1(Y(z))}) scale(${r1(1.25 + (i % 5) * 0.14)})"/>`]);
  M.lodges.forEach(([x, z]) => { if (!marks.has(`${Math.round(X(x))},${Math.round(Y(z))}`)) stand.push([Y(z), `<g transform="translate(${r1(X(x))} ${r1(Y(z))}) scale(2.4)"><use href="#§chalet"/></g>`]); });
  const cols = [...new Set(M.lifts.map((l) => l[4]))];
  cols.forEach((c, i) => put(`st${i}`, station(c), 60 + i));
  for (const l of M.lifts) for (const [x, z] of [[l[0], l[1]], [l[2], l[3]]]) stand.push([Y(z), `<g transform="translate(${r1(X(x))} ${r1(Y(z))}) scale(1.7)"><use href="#§st${cols.indexOf(l[4])}"/></g>`]);
  L.push(`<g class="map-woods">${stand.sort((a, b) => a[0] - b[0]).map((s) => s[1]).join("")}</g>`);

  // --- on the sea: its waves, the race track on its pillars, Skate Island's and the Colosseum's surf, the jet ski course
  const track = [], S = D.skate, K = D.colosseum;
  { let x = 0, z = 0; for (let i = 0; i < D.track.line.length; i += 2) track.push([(x += D.track.line[i]) / 10, (z += D.track.line[i + 1]) / 10]); }
  let waves = "";
  for (let i = 0; i < 900; i++) {
    const a = R() * Math.PI * 2, r = 344 + Math.sqrt(R()) * 262, x = D.center[0] + Math.cos(a) * r, z = D.center[1] + Math.sin(a) * r;
    if (track.some((p) => Math.hypot(p[0] - x, p[1] - z) < 34) || Math.hypot(x - S.x, z - S.z) < 66 || Math.hypot(x - K.x, z - K.z) < 56 || (z > 312 && Math.abs(x) < 180 && z < 480 && R() < 0.6)) continue;
    const w = 20 + R() * 22;
    waves += `M${r1(X(x))} ${r1(Y(z))}q${r1(w / 2)} ${r1(-w * 0.42)} ${r1(w)} 0q${r1(w / 2)} ${r1(w * 0.42)} ${r1(w)} 0`;
  }
  L.push(`<path d="${waves}" ${stroke("#d6f4ff", 5, ' opacity=".34"')}/>`);
  const apron = dPts(D.track.apron.map(([x, z]) => [X(x), Y(z)]), true), wide = D.track.wide * 10;
  L.push(`<g transform="translate(0 46)" opacity=".3"><g ${land}><use href="#§track" ${stroke("#062a4a", wide)}/></g><path d="${apron}" fill="#062a4a"/></g>`);
  L.push(`<path d="${apron}" fill="#3a4147" stroke="${INK}" stroke-width="18" stroke-linejoin="round"/>`);
  L.push(`<g ${land}><use href="#§track" ${stroke(INK, wide + 22)}/><use href="#§track" ${stroke("#ffffff", wide)}/><use href="#§track" fill="none" stroke="#e8443a" stroke-width="${wide}" stroke-dasharray="46 46"/><use href="#§track" ${stroke("#343b41", wide - 44)}/><use href="#§track" fill="none" stroke="#f4f7ff" stroke-width="7" stroke-dasharray="60 60" opacity=".85"/></g>`);
  L.push(`<path d="${apron}" fill="#3a4147"/>`);
  // the start: a checkered band across the track
  { const [sx, sz] = D.track.start; let b = 0; track.forEach((p, i) => { if (Math.hypot(p[0] - sx, p[1] - sz) < Math.hypot(track[b][0] - sx, track[b][1] - sz)) b = i; });
    const p = track[b], q = track[(b + 1) % track.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l; let c = "";
    for (let i = -4; i < 4; i++) for (let j = 0; j < 2; j++) if ((i + j) & 1) { const o = (u, v) => [X(p[0] - uz * u * 3.7 + ux * v * 3.7), Y(p[1] + ux * u * 3.7 + uz * v * 3.7)]; c += dPts([o(i, j), o(i + 1, j), o(i + 1, j + 1), o(i, j + 1)], true); }
    const o = (u, v) => [X(p[0] - uz * u * 3.7 + ux * v * 3.7), Y(p[1] + ux * u * 3.7 + uz * v * 3.7)];
    L.push(`<path d="${dPts([o(-4, 0), o(4, 0), o(4, 2), o(-4, 2)], true)}" fill="#ffffff"/><path d="${c}" fill="${INK}"/>`); }
  // surf round the two small islands; the Colosseum's sand and its bridge
  const [bx0, bz0, bx1, bz1] = S.box.map((v) => v * U), sk = (g) => `<rect x="${r1(X(S.x) + bx0 - g)}" y="${r1(Y(S.z) + bz0 - g)}" width="${r1(bx1 - bx0 + 2 * g)}" height="${r1(bz1 - bz0 + 2 * g + 20)}" rx="${26 + g}"`;
  L.push(`${sk(78)} fill="#8fe3ee" opacity=".22"/>${sk(40)} fill="#c9f4f8" opacity=".35"/>${sk(16)} fill="#ffffff" opacity=".8"/>`);
  const kx = X(K.x), kz = Y(K.z), kr = K.r * U;
  for (const [g, c, o] of [[86, "#8fe3ee", 0.25], [46, "#c9f4f8", 0.4], [18, "#ffffff", 0.85]]) L.push(`<circle cx="${kx}" cy="${kz}" r="${kr + g}" fill="${c}" opacity="${o}"/>`);
  L.push(`<circle cx="${kx}" cy="${kz + 16}" r="${kr}" fill="#c2a36c" stroke="${INK}" stroke-width="14"/><circle cx="${kx}" cy="${kz}" r="${kr}" fill="#f2dfb0" stroke="${INK}" stroke-width="7"/>`);
  // the jet ski course: its line, two buoys to a gate, the ramps
  const G = D.course.gates;
  L.push(`<path d="${dPts(G.map((g) => [X(g[0]), Y(g[1])]), true)}" fill="none" stroke="#d6f4ff" stroke-width="9" stroke-dasharray="30 26" opacity=".6"/>`);
  for (const [x, z, dx, dz, w] of G) for (const s of [-1, 1]) L.push(`<g transform="translate(${r1(X(x - dz * s * w * 0.5))} ${r1(Y(z + dx * s * w * 0.5))})"><ellipse cy="5" rx="19" ry="9" fill="#d6f4ff" opacity=".6"/><path d="M-10 4L0 -32L10 4Z" fill="${s > 0 ? "#ff8a2a" : "#ffffff"}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/></g>`);
  for (const [x, z, dx, dz, l] of D.course.ramps) { const h = 2.2, e = (u, v) => [X(x + dx * u - dz * v), Y(z + dz * u + dx * v)], a = e(-l / 2, -h), b = e(-l / 2, h), c = e(l / 2, h), d = e(l / 2, -h); const up = (p) => [p[0], p[1] - 26]; L.push(`<path d="${dPts([a, b, c, up(c), up(d), a], true)}" fill="#c2408f" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="${dPts([a, b, up(c), up(d)], true)}" fill="#ff7bd5" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`); }

  // --- the round land: its shade on the water, the surf, the beach (each district's own sand), the districts
  L.push(`<g transform="translate(0 40)" opacity=".28"><g ${land}><use href="#§shore" fill="#06304a"/></g></g>`);
  L.push(`<g ${land}><use href="#§shore" ${stroke("#8fe3ee", 330, ' opacity=".22"')}/><use href="#§shore" ${stroke("#c9f4f8", 170, ' opacity=".34"')}/><use href="#§shore" ${stroke("#ffffff", 62, ' opacity=".9"')}/></g>`);
  L.push(`<g transform="translate(0 17)"><g ${land}><use href="#§shore" fill="#b99a68" stroke="${INK}" stroke-width="20" stroke-linejoin="round"/></g></g>`);
  L.push(`<g ${land}><use href="#§shore" fill="#f2dfb0" stroke="${INK}" stroke-width="11"/><g clip-path="url(#§on)">`);
  const parts = Object.values(D.parts);
  for (const p of parts) L.push(`<path d="${shapes(p.shape)}" fill="${p.sand}" stroke="${p.sand}" stroke-width="420" stroke-linejoin="round"/>`);
  for (const p of parts) L.push(`<path d="${shapes(p.shape)}" fill="${p.ground}" stroke="${p.ground}" stroke-width="3" fill-rule="evenodd"/>`);
  for (const p of parts) L.push(`<path d="${shapes(p.shape)}" ${stroke(p.lip, 14, ' opacity=".55"')}/>`);
  L.push(`</g>`);
  // a lighter lawn inside each ring of the flower
  for (const [x, z] of D.crossings) { const p = D.parts[plan.districtAt(X(x), Y(z))]; if (Math.hypot(x - D.center[0], z - D.center[1]) > 20) L.push(`<circle cx="${r1(x * 10)}" cy="${r1(z * 10)}" r="198" fill="${p.lip}" opacity=".5"/>`); }
  L.push(`</g>`);
  // the palace's court: white stone, ring by ring, on the dark ground that reaches out to the six crossings round it
  const cx = X(D.center[0]), cz = Y(D.center[1]), pr = D.palace.r * U;
  L.push(`<path d="${dPts(Array.from({ length: 6 }, (_, i) => [cx + Math.cos((i * Math.PI) / 3) * 90 * U, cz + Math.sin((i * Math.PI) / 3) * 90 * U]), true)}" fill="#2b2942"/>`);
  L.push(`<circle cx="${cx}" cy="${cz}" r="${pr + 15}" fill="${INK}"/><circle cx="${cx}" cy="${cz}" r="${pr + 6}" fill="#d8d2ee"/><circle cx="${cx}" cy="${cz}" r="${pr - 6}" fill="#fbfaff"/>`);
  let joints = "";
  for (let r = 60; r < pr - 10; r += 46) joints += `M${cx - r} ${cz}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2, r0 = i % 4 === 0 ? 60 : i % 2 === 0 ? 198 : 336; joints += `M${r1(cx + Math.cos(a) * r0)} ${r1(cz + Math.sin(a) * r0)}L${r1(cx + Math.cos(a) * (pr - 8))} ${r1(cz + Math.sin(a) * (pr - 8))}`; }
  L.push(`<path d="${joints}" ${stroke("#cfc7ea", 3.4)}/>`);
  // the roads: ink, their dark surface, and (over the night's veil) their light
  const w = D.roads.wide * 10;
  L.push(`<g ${land}><path d="${lines.doors}" ${stroke(INK, 40)}/><path d="${lines.doors}" ${stroke("#d9d2c0", 26)}/><use href="#§lanes" ${stroke(INK, w + 11)}/><use href="#§lanes" ${stroke("#26301f", w)}/><use href="#§lanes" ${stroke("#3a4a2c", w - 16)}/><use href="#§lanes" ${stroke("#26301f", w - 22)}/></g>`);
  // the bridge to the Colosseum
  for (const [ax, az, bx, bz, wd] of D.bridges) { const b = `M${X(ax)} ${Y(az)}L${X(bx)} ${Y(bz)}`, dx = (bx - ax) * U, dz = (bz - az) * U, l = Math.hypot(dx, dz), nx = (-dz / l) * wd * U * 0.5, nz = (dx / l) * wd * U * 0.5; let planks = "";
    for (let i = 1; i < l / 18; i++) { const t = (i * 18) / l, x = X(ax) + dx * t, y = Y(az) + dz * t; planks += `M${r1(x - nx * 0.8)} ${r1(y - nz * 0.8)}L${r1(x + nx * 0.8)} ${r1(y + nz * 0.8)}`; }
    L.push(`<path d="${b}" transform="translate(0 14)" stroke="${INK}" stroke-width="${wd * U + 14}" fill="none"/><path d="${b}" stroke="${INK}" stroke-width="${wd * U + 12}" fill="none"/><path d="${b}" stroke="#ffffff" stroke-width="${wd * U}" fill="none"/><path d="${planks}" ${stroke("#cfc7ea", 3)}/>`); }
  // the gondolas' ropes, from the palace out to the mountains
  for (const g of M.gondolas) { const d = `M${r1(X(g.a[0]))} ${r1(Y(g.a[1]))}L${r1(X(g.b[0]))} ${r1(Y(g.b[1]))}`; L.push(`<path d="${d}" ${stroke(INK, 13, ' opacity=".6"')}/><path d="${d}" ${stroke(g.color, 7)}/>`); }
  // the compass, on the open sea in the north-west
  const ck = propKit((k) => compass(k, 58), 99);
  defs.push(ck.defs().replace(/^<defs>|<\/defs>$/g, ""));
  L.push(`<g class="map-compass" transform="translate(${X(D.center[0] - 292)} ${Y(D.center[1] - 300)}) scale(4.6)">${ck.body()}</g>`);
  L.push(`</g>`); // (inside the edge)

  // the world's edge: mist rolling in over it
  const dots = []; for (let i = 0; i < 420; i++) dots.push([R() * plan.width, R() * plan.height, R()]);
  const puffs = [];
  D.edge.forEach((p, i) => { const q = D.edge[(i + 1) % D.edge.length], n = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 95); for (let j = 0; j < n; j++) { const t = (j + R() * 0.6) / n; puffs.push([X(p[0] + (q[0] - p[0]) * t) + (R() - 0.5) * 380, Y(p[1] + (q[1] - p[1]) * t) + (R() - 0.5) * 380, 300 + R() * 420]); } });
  // make every id of the drawing its own, once per picture
  const uniq = (s) => s.replace(/(id="|url\(#|href="#)(sa[0-9a-z]+)/g, "$1§$2");
  FAR = { plan, defs: uniq(defs.join("")), body: uniq(L.join("")), edge, dots, puffs, land };
  return FAR;
}
let N = 0;
/** The whole world from above, as one SVG. */
export function drawFar(plan, time = 0.5) {
  const F = farStatic(plan), l = lightAt(time), id = "tf" + (++N).toString(36), { width: W, height: H } = plan;
  const stars = l.stars > 0.03 ? `<path d="${F.dots.map(([x, y]) => `M${r1(x)} ${r1(y)}h.1`).join("")}" ${stroke("#ffffff", 26, ` opacity="${r1(l.stars * 0.8 * 10) / 10}"`)}/>` : "";
  const D = plan.data, court = [plan.X(D.center[0]), plan.Y(D.center[1])];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${F.defs.replaceAll("§", id)}` +
    `<radialGradient id="${id}mist"><stop offset="0" stop-color="${l.mist}" stop-opacity=".8"/><stop offset=".55" stop-color="${l.mist}" stop-opacity=".42"/><stop offset="1" stop-color="${l.mist}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}aura"><stop offset="0" stop-color="#ffffff" stop-opacity=".7"/><stop offset=".5" stop-color="#cfe4ff" stop-opacity=".24"/><stop offset="1" stop-color="#cfe4ff" stop-opacity="0"/></radialGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="${l.out}"/>${stars}` +
    F.body.replaceAll("§", id) +
    `<path d="${F.edge}" ${stroke(l.mist, 420, ' opacity=".18"')}/><path d="${F.edge}" ${stroke(l.mist, 220, ' opacity=".28"')}/>` +
    `<g fill="url(#${id}mist)">${F.puffs.map(([x, y, r]) => `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(r * 1.3)}" ry="${r1(r * 0.7)}"/>`).join("")}</g>` +
    (l.dark > 0.005 ? `<path d="${F.edge}" fill="${l.veil}" opacity="${l.dark.toFixed(3)}"/>` : "") +
    // the lights: the roads' lime line with its glow, the palace's shine
    `<g ${F.land}><use href="#${id}lanes" ${stroke(C.lime2, 60, ` opacity="${(0.05 + 0.16 * l.lights).toFixed(3)}"`)}/><use href="#${id}lanes" ${stroke(C.lime2, 26, ` opacity="${(0.1 + 0.24 * l.lights).toFixed(3)}"`)}/><use href="#${id}lanes" ${stroke(C.lime2, 8, ` opacity="${(0.78 + 0.22 * l.lights).toFixed(3)}"`)}/></g>` +
    `<circle cx="${court[0]}" cy="${court[1]}" r="980" fill="url(#${id}aura)" opacity="${(0.12 + 0.5 * l.lights).toFixed(3)}"/>` +
    `</svg>`
  );
}

// ---------------------------------------------------------------- the near picture
/** What each district grows (how thick, and of what: [kind, how often, room it takes in m]), after the 3D world's biomes. */
const GROWS = {
  heights: { thick: 0.95, of: [["pine", 5, 3.4], ["pine2", 5, 3], ["slate", 3, 2.6], ["crystal", 1.6, 2.6], ["bush", 0.6, 2]] },
  gardens: { thick: 1, of: [["cherry", 5, 3.6], ["apple", 2, 3.6], ["azalea", 3, 2], ["tulips", 5, 2], ["leafy", 1.4, 3.6]] },
  fair: { thick: 0.62, of: [["palm", 5, 3.6], ["palm2", 4, 3.2], ["rock", 0.7, 2.4], ["flowers", 0.7, 2]] },
  commons: { thick: 0.95, of: [["oak", 4, 3.8], ["maple", 2.4, 3.6], ["birch", 2.6, 3.4], ["bush", 1.6, 2], ["flowers", 2.4, 2]] },
  quarter: { thick: 0.9, of: [["apple", 6, 4], ["leafy", 1.4, 3.6], ["bush", 1, 2], ["flowers", 2, 2]] },
  farms: { thick: 0.85, of: [["flowers", 7, 1.8], ["tulips", 2, 2], ["hay", 1.4, 2.2], ["leafy", 1.4, 3.8], ["birch", 0.8, 3.4]] },
  treasury: { thick: 0.72, of: [["cactus", 4, 2.8], ["cactus2", 4, 2.4], ["redrock", 3, 2.8], ["palm2", 1.4, 3.2]] },
  keep: { thick: 1.15, of: [["oak", 4, 3.8], ["oak2", 4, 3.4], ["pine2", 3, 3], ["birch", 1.4, 3.4], ["rock", 1, 2.4], ["bush", 1.2, 2]] },
};
const LIME_LAMPS = new Set(["quarter", "treasury", "commons"]);

let NEAR = null;
/** Where everything of the near picture stands: found once, on the ground nothing else needs. */
function nearSpots(plan) {
  if (NEAR?.plan === plan) return NEAR;
  const { data: D, X, Y } = plan, [cx, cz] = D.center, R = rng(712), H = 344, N2 = 2 * H, used = new Uint8Array(N2 * N2);
  // how far the land reaches in each direction
  const reach = new Float32Array(360).fill(0);
  for (const d of D.shore) { let x = 0, z = 0; for (let i = 0; i < d.length; i += 2) { x += d[i]; z += d[i + 1]; const dx = x / 10 - cx, dz = z / 10 - cz, a = ((Math.atan2(dz, dx) * 180) / Math.PI + 360) % 360, r = Math.hypot(dx, dz); for (let j = -3; j <= 3; j++) { const k = (Math.round(a) + j + 360) % 360; if (!reach[k] || r < reach[k]) reach[k] = r; } } }
  const disc = (x, z, r, fn) => { const i0 = Math.floor(x - cx + H - r), i1 = Math.ceil(x - cx + H + r), j0 = Math.floor(z - cz + H - r), j1 = Math.ceil(z - cz + H + r); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { if (i < 0 || j < 0 || i >= N2 || j >= N2) continue; if (Math.hypot(i + 0.5 - (x - cx + H), j + 0.5 - (z - cz + H)) <= r && fn(j * N2 + i)) return true; } return false; };
  const take = (x, z, r) => disc(x, z, r, (k) => ((used[k] = 1), false)), free = (x, z, r) => !disc(x, z, r, (k) => used[k]);
  const onLand = (x, z, gap) => { const a = Math.round(((Math.atan2(z - cz, x - cx) * 180) / Math.PI + 360) % 360) % 360; return Math.hypot(x - cx, z - cz) < reach[a] - gap; };
  const walk = (lines, fn) => { for (const d of lines) { let x = d[0] / 10, z = d[1] / 10; for (let i = 2; i < d.length; i += 2) { const dx = d[i] / 10, dz = d[i + 1] / 10, l = Math.hypot(dx, dz) || 1, n = Math.max(1, Math.ceil(l)); for (let j = 0; j < n; j++) fn(x + (dx * j) / n, z + (dz * j) / n, dx / l, dz / l, l / n); x += dx; z += dz; } } };
  // what's taken: the roads, the paths to the doors, the buildings with the room their names need, the stadiums, the court
  walk(D.roads.lanes, (x, z) => take(x, z, 3.1));
  walk(D.roads.doors, (x, z) => take(x, z, 2));
  for (const p of Object.values(plan.places)) { const x = (p.x - plan.mid[0]) / U + cx, z = (p.y - plan.mid[1]) / U + cz, s = p.scale; take(x, z, 13 * s); take(x, z - 9 * s, 11 * s); take(x, z + 12 * s, 7 * s); }
  for (const a of D.arenas) take(a.x, a.z, 16), take(a.x, a.z - 7, 14);
  for (const [x, z] of D.portals) take(x, z, 4.5);
  take(cx, cz, D.palace.rb + 2);
  // the lamps along the roads
  const lamps = [], near = (x, z, r) => lamps.some((l) => Math.hypot(l[0] - x, l[1] - z) < r);
  let gone = 14;
  walk(D.roads.lanes, (x, z, dx, dz, l) => {
    if ((gone += l) < 23) return;
    for (const s of [1, -1]) { const lx = x - dz * s * 4.1, lz = z + dx * s * 4.1; if (free(lx, lz, 0.7) && onLand(lx, lz, 3) && !near(lx, lz, 17)) { lamps.push([lx, lz]); take(lx, lz, 1.6); gone = 0; return; } }
  });
  // trees, flowers and stones where there's room
  const items = [];
  for (let i = 0; i < 9000; i++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 322, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, u = R(), v = R(), w = R();
    if (!onLand(x, z, 7)) continue;
    if (!free(x, z, 0.5)) continue; // (most spots go here: whose land it is takes longer to find out)
    const id = plan.districtAt(X(x), Y(z)), G = GROWS[id];
    if (!G || u > G.thick * 0.62) continue;
    let k = v * G.of.reduce((s, o) => s + o[1], 0); const kind = G.of.find((o) => (k -= o[1]) <= 0) ?? G.of[0];
    if (!free(x, z, kind[2])) continue;
    take(x, z, kind[2] + 0.4);
    items.push([kind[0], x, z, 0.9 + w * 0.24]);
  }
  // a few palms on the beach, benches on the commons' and the gardens' lawns, crystals and hedges round the court
  for (let i = 0; i < 90; i++) { const a = (i / 90) * Math.PI * 2 + R() * 0.05, k = Math.round((a * 180) / Math.PI) % 360, r = reach[k] - 5 - R() * 2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, id = plan.districtAt(X(x), Y(z)); if (R() < 0.42 && id !== "heights") items.push([R() < 0.5 ? "palm" : "palm2", x, z, 0.95]); else if (id === "heights" && R() < 0.4) items.push(["slate", x, z, 1]); }
  for (let i = 0; i < 48; i++) { const a = ((i + 0.5) / 48) * Math.PI * 2, r = D.palace.rb - 7.5, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; let clear = true; walk(D.roads.lanes, (lx, lz) => { if (Math.hypot(lx - x, lz - z) < 4) clear = false; }); if (clear && Object.values(plan.places).every((p) => Math.hypot(X(x) - p.x, Y(z) - p.y) > 118 * p.scale + 14)) items.push([["crystalV", "hedge", "lilies"][i % 3], x, z, 1]); }
  for (let i = 0, n = 0; i < 700 && n < 34; i++) { const l = lamps[Math.floor(R() * lamps.length)], a = R() * Math.PI * 2, x = l[0] + Math.cos(a) * 4.6, z = l[1] + Math.sin(a) * 4.6; if (onLand(x, z, 5) && free(x, z, 1.9)) take(x, z, 2.2), items.push(["bench", x, z, 1]), n++; }
  for (const [x, z] of lamps) items.push([LIME_LAMPS.has(plan.districtAt(X(x), Y(z))) ? "lampL" : "lamp", x, z, 1]);
  items.sort((a, b) => a[2] - b[2]);
  NEAR = { plan, items, lamps };
  return NEAR;
}
/** Close up: the ground's own texture, everything that grows and stands about, the lamps' light. */
export function drawNear(plan, time = 0.5) {
  const { data: D, X, Y } = plan, F = farStatic(plan), S = nearSpots(plan), l = lightAt(time), id = "tn" + (++N).toString(36), { width: W, height: H } = plan;
  // (over a see-through picture no veil can lie: everything here is mixed towards it instead)
  const shade = l.dark < 0.005 ? (c) => c : (c) => mix(c, l.veil, l.dark), R = rng(40), defs = [], out = [];
  // the ground: tufts of grass, ripples in the sand
  const grass = (ground) => { let d = ""; for (let i = 0; i < 26; i++) { const x = r1(R() * 400), y = r1(10 + R() * 385), h = 7 + R() * 7; d += `M${x} ${y}l-3 ${r1(-h)}M${r1(x + 3)} ${y}l1 ${r1(-h - 3)}M${r1(x + 6)} ${y}l4 ${r1(-h)}`; } let dots = ""; for (let i = 0; i < 12; i++) dots += `M${r1(R() * 400)} ${r1(R() * 400)}h.1`; return `<path d="${d}" ${stroke(shade(mix(ground, "#1c4a1c", 0.42)), 2.6)}/><path d="${dots}" ${stroke(shade(mix(ground, "#ffffff", 0.42)), 6)}/>`; };
  const sand = (ground) => { let d = ""; for (let i = 0; i < 15; i++) { const x = R() * 330, y = 12 + i * 26, w = 24 + R() * 26; d += `M${r1(x)} ${r1(y)}q${r1(w / 2)} -9 ${r1(w)} 0t${r1(w)} 0`; } return `<path d="${d}" ${stroke(shade(mix(ground, "#8a5a34", 0.32)), 3)}/>`; };
  for (const [k, p] of Object.entries(D.parts)) { if (k === "palace") continue; defs.push(`<pattern id="${id}g-${k}" width="400" height="400" patternUnits="userSpaceOnUse">${k === "fair" || k === "treasury" ? sand(p.ground) : grass(p.ground)}</pattern>`); }
  const land = (d, u) => { let x = 0, z = 0; const pts = []; for (let i = 0; i < d.length; i += 2) pts.push([X((x += d[i]) * u), Y((z += d[i + 1]) * u)]); return dPts(pts, true); };
  for (const [k, p] of Object.entries(D.parts)) if (k !== "palace") out.push(`<path d="${p.shape.map((d) => land(d, 0.1)).join("")}" fill="url(#${id}g-${k})" fill-rule="evenodd" opacity=".8"/>`);
  // (the ground's texture keeps off the roads: their surface once more over it, and their light)
  const w = D.roads.wide * 10;
  defs.push(`<path id="${id}lanes" d="${open(D.roads.lanes)}"/>`);
  out.push(`<g ${F.land}><path d="${open(D.roads.doors)}" ${stroke(shade(INK), 40)}/><path d="${open(D.roads.doors)}" ${stroke(shade("#d9d2c0"), 26)}/><path d="${open(D.roads.doors)}" fill="none" stroke="${shade("#b3aa94")}" stroke-width="26" stroke-dasharray="2.5 11"/><use href="#${id}lanes" ${stroke(shade(INK), w + 11)}/><use href="#${id}lanes" ${stroke(shade("#26301f"), w)}/><use href="#${id}lanes" ${stroke(shade("#3d4d2e"), w - 12)}/><use href="#${id}lanes" ${stroke(shade("#26301f"), w - 16)}/><use href="#${id}lanes" ${stroke(C.lime2, 26, ` opacity="${(0.1 + 0.24 * l.lights).toFixed(3)}"`)}/><use href="#${id}lanes" ${stroke(C.lime2, 8)}/><use href="#${id}lanes" ${stroke("#f4ffd0", 2.6)}/></g>`);
  // the gates that carry you out: Golf and the Colosseum
  defs.push(`<radialGradient id="${id}warm"><stop offset="0" stop-color="${C.gold}" stop-opacity=".8"/><stop offset=".5" stop-color="${C.gold}" stop-opacity=".25"/><stop offset="1" stop-color="${C.gold}" stop-opacity="0"/></radialGradient><radialGradient id="${id}lime"><stop offset="0" stop-color="${C.lime2}" stop-opacity=".7"/><stop offset=".5" stop-color="${C.lime2}" stop-opacity=".22"/><stop offset="1" stop-color="${C.lime2}" stop-opacity="0"/></radialGradient>`);
  const kinds = [...new Set(S.items.map((i) => i[0]))], art = [];
  kinds.forEach((n, i) => { const k = propKit(PROPS[n], 40 + i, shade); art.push(k.defs().replace(/^<defs>|<\/defs>$/g, ""), `<g id="§p-${n}">${k.body()}</g>`); });
  const stand = S.items.map(([n, x, z, s]) => [z, s === 1 ? `<use href="#§p-${n}" x="${r1(X(x))}" y="${r1(Y(z))}"/>` : `<use href="#§p-${n}" transform="translate(${r1(X(x))} ${r1(Y(z))}) scale(${s.toFixed(2)})"/>`]);
  D.portals.forEach(([x, z, , color], i) => { const k = propKit((q) => gate(q, color), 80 + i, shade); art.push(k.defs().replace(/^<defs>|<\/defs>$/g, ""), `<g id="§gate${i}">${k.body()}</g>`); stand.push([z, `<use href="#§gate${i}" x="${r1(X(x))}" y="${r1(Y(z))}"/>`]); });
  out.push(`<g class="map-props">${stand.sort((a, b) => a[0] - b[0]).map((s) => s[1]).join("")}</g>`);
  const uniq = (s) => s.replace(/(id="|url\(#|href="#)(sa[0-9a-z]+)/g, "$1§$2");
  const glow = (lime) => S.lamps.filter(([x, z]) => LIME_LAMPS.has(plan.districtAt(X(x), Y(z))) === lime).map(([x, z]) => `<ellipse cx="${r1(X(x))}" cy="${r1(Y(z) - 34)}" rx="38" ry="30"/><ellipse cx="${r1(X(x))}" cy="${r1(Y(z) - 2)}" rx="40" ry="17"/>`).join("");
  const lit = `<g opacity="${(0.12 + 0.88 * l.lights).toFixed(3)}"><g fill="url(#${id}warm)">${glow(false)}</g><g fill="url(#${id}lime)">${glow(true)}</g></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs.join("")}${uniq(art.join("")).replaceAll("§", id)}</defs>${uniq(out.join("")).replaceAll("§", id)}${lit}</svg>`;
}
/** A stone arch with a swirl of light in it. */
function gate(k, color) {
  const s = mat("#cfc8dc", 0.3, 0.3);
  k.ell(0, 0, 27, 12, s.t);
  k.path("M-22 0L-22 -34Q-22 -58 0 -58Q22 -58 22 -34L22 0L13 0L13 -33Q13 -48 0 -48Q-13 -48 -13 -33L-13 0Z", s.l);
  k.path("M-13 0L-13 -33Q-13 -48 0 -48Q13 -48 13 -33L13 0Z", mix(color, "#ffffff", 0.2));
  k.flat(() => { k.path("M0 -24m-9 0a9 11 0 1 1 13 9a7 8 0 1 1 -8 -8", "none", { sc: "#ffffff", sw: 2.4 }); });
  k.glow(0, -26, 34, 38, color, 0.5);
}
