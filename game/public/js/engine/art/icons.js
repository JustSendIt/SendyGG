// UI icon set on a 24-unit grid: chunky filled shapes, ink outline, one cel
// shade (lower right) and a rim highlight (upper left), SendRH colours.
//   ICONS[name](size = 24) → <svg> string (every call gets unique ids)
import { INK, C, shd, lit } from "./palette.js";
import { round2 as n1 } from "../../helpers.js";

const O = INK;
let U = 0;
const wrap = (size, body, label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke-linecap="round" stroke-linejoin="round" class="icon"${label ? ` aria-hidden="true" data-icon="${label}"` : ""}>${body}</svg>`;
const circ = (cx, cy, r) => `M${n1(cx - r)} ${n1(cy)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0Z`;
const ell = (cx, cy, rx, ry) => `M${n1(cx - rx)} ${n1(cy)}a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(2 * rx)} 0a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(-2 * rx)} 0Z`;
const rr = (x, y, w, h, r) => {
  const [a, b, c, d] = [x + r, x + w - r, y + r, y + h - r].map(n1), X = n1(x + w), Y = n1(y + h);
  return `M${a} ${y}H${b}A${r} ${r} 0 0 1 ${X} ${c}V${d}A${r} ${r} 0 0 1 ${b} ${Y}H${a}A${r} ${r} 0 0 1 ${x} ${d}V${c}A${r} ${r} 0 0 1 ${a} ${y}Z`;
};
const polar = (cx, cy, pts) => "M" + pts.map(([a, r]) => `${n1(cx + r * Math.cos(a))} ${n1(cy + r * Math.sin(a))}`).join("L") + "Z";
const star = (cx, cy, R, r, n = 5) => polar(cx, cy, Array.from({ length: n * 2 }, (_, i) => [-Math.PI / 2 + (i * Math.PI) / n, i % 2 ? r : R]));

/** Shaded, outlined fill. o.k: shade where x + y > k (default 25). */
function S(d, base, o = {}) {
  const id = "ic" + (++U).toString(36);
  const k = o.k ?? 25, sh = o.shade ?? shd(base, 0.32);
  return (
    `<clipPath id="${id}"><path d="${d}"${o.rule ? ` clip-rule="${o.rule}"` : ""}/></clipPath><path d="${d}" fill="${base}"${o.rule ? ` fill-rule="${o.rule}"` : ""}/>` +
    `<g clip-path="url(#${id})">${o.noShade ? "" : `<path d="M${k} -2L40 -2L40 40L-2 40L-2 ${k}Z" fill="${sh}"/>`}${o.noHi ? "" : `<path d="${d}" stroke="#ffffff" stroke-width="1.7" opacity=".55" transform="translate(1 1)"/>`}${o.inner || ""}</g>` +
    `<path d="${d}" stroke="${O}" stroke-width="${o.sw ?? 1.6}"${o.rule ? ` fill-rule="${o.rule}"` : ""}/>`
  );
}
/** Flat fill, no outline. */
const F = (d, fill, op) => `<path d="${d}" fill="${fill}"${op != null ? ` opacity="${op}"` : ""}/>`;
/** Bold stroke with an ink casing. */
const L = (d, col, w = 2.2) => `<path d="${d}" stroke="${O}" stroke-width="${w + 2.2}"/><path d="${d}" stroke="${col}" stroke-width="${w}"/>`;
/** Thin ink line. */
const I = (d, w = 1.4, col = O) => `<path d="${d}" stroke="${col}" stroke-width="${w}"/>`;
/** Several shapes merged under one outline (outline pass, then fills). */
const UN = (ds, base, o = {}) => {
  const id = "ic" + (++U).toString(36);
  const all = ds.join("");
  return `<path d="${all}" stroke="${O}" stroke-width="3.2" fill="${O}"/><clipPath id="${id}"><path d="${all}"/></clipPath><path d="${all}" fill="${base}"/><g clip-path="url(#${id})"><path d="M${o.k ?? 25} -2L40 -2L40 40L-2 40L-2 ${o.k ?? 25}Z" fill="${o.shade ?? shd(base, 0.32)}"/><path d="${all}" stroke="#ffffff" stroke-width="1.6" opacity=".5" transform="translate(1 1)"/></g>`;
};
const spark = (x, y, s, c = "#ffffff") => F(`M${x} ${y - s}Q${x + s * 0.2} ${y - s * 0.2} ${x + s} ${y}Q${x + s * 0.2} ${y + s * 0.2} ${x} ${y + s}Q${x - s * 0.2} ${y + s * 0.2} ${x - s} ${y}Q${x - s * 0.2} ${y - s * 0.2} ${x} ${y - s}Z`, c);
const glow = (cx, cy, r, c) => {
  const id = "ic" + (++U).toString(36);
  return `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity=".8"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id})"/>`;
};

// ---------- reusable pieces ----------
const coin = (cx, cy, r, base = C.gold, glyph = "") => S(circ(cx, cy, r), base, { k: cx + cy + 1, inner: `<path d="${circ(cx, cy, r * 0.68)}" stroke="${shd(base, 0.4)}" stroke-width="1.3"/>` }) + glyph;
const gemShape = (cx, cy, s) => {
  const P = (x, y) => `${n1(cx + x * s)} ${n1(cy + y * s)}`;
  const out = `M${P(-1, -0.3)}L${P(-0.55, -0.85)}L${P(0.55, -0.85)}L${P(1, -0.3)}L${P(0, 1)}Z`;
  return (
    F(out, C.dia) +
    F(`M${P(-1, -0.3)}L${P(-0.55, -0.85)}L${P(-0.45, -0.3)}Z`, "#f2fbff") +
    F(`M${P(-0.55, -0.85)}L${P(-0.2, -0.85)}L${P(0, -0.3)}L${P(-0.45, -0.3)}Z`, C.diaL) +
    F(`M${P(0.2, -0.85)}L${P(0.55, -0.85)}L${P(1, -0.3)}L${P(0.45, -0.3)}Z`, "#57b6e8") +
    F(`M${P(-1, -0.3)}L${P(-0.45, -0.3)}L${P(0, 1)}Z`, C.diaL) +
    F(`M${P(0.45, -0.3)}L${P(1, -0.3)}L${P(0, 1)}Z`, C.diaD) +
    F(`M${P(0, -0.3)}L${P(0.45, -0.3)}L${P(0, 1)}Z`, "#57b6e8") +
    I(`M${P(-1, -0.3)}H${n1(cx + s)}`, 1, shd(C.diaD, 0.3)) +
    `<path d="${out}" stroke="${O}" stroke-width="1.6"/>`
  );
};
const arrowDown = (x, y0, y1, col) => L(`M${x} ${y0}V${y1}M${x - 3} ${y1 - 3}L${x} ${y1}L${x + 3} ${y1 - 3}`, col, 2.2);
const arrowUp = (x, y0, y1, col) => L(`M${x} ${y0}V${y1}M${x - 3} ${y1 + 3}L${x} ${y1}L${x + 3} ${y1 + 3}`, col, 2.2);
const coinStack = (n = 3) => {
  let s = "";
  for (let i = 0; i < n; i++) {
    const y = 20 - i * 3.2;
    s += S(`M5 ${y}a7 2.6 0 0 0 14 0v-2.6a7 2.6 0 0 0 -14 0Z`, C.goldD, { noHi: true, k: 40 }) + S(ell(12, y - 2.6, 7, 2.6), C.gold, { noShade: true, sw: 1.4 });
  }
  return s;
};
const vault = (col = "#8d98ad") => S(rr(4, 9, 16, 12.5, 2), col, { inner: "" }) + S(circ(12, 15.2, 3.6), C.gold, { k: 28 }) + I("M12 13.2V17.2M10 15.2H14", 1.2, shd(C.gold, 0.5));
const flask = (liquid) =>
  S(`M10 3h4v5.2a7 7 0 1 1 -4 0Z`, "#d8f2ff", {
    k: 30,
    inner: F("M2 14.5H22V24H2Z", liquid) + F("M15 14.5H22V24H15Z", shd(liquid, 0.3)) + F(ell(9.2, 13.2, 1.6, 2.4), "#ffffff", 0.8),
  }) + S(rr(9.2, 1.4, 5.6, 3, 1), C.woodL, { noShade: true, sw: 1.4 });
const sword = (flip = false) => {
  const fx = (d) => (flip ? `<g transform="matrix(-1 0 0 1 24 0)">${d}</g>` : d);
  return fx(
    S("M3.4 3.4L7.4 4.1L15.6 12.3L12.3 15.6L4.1 7.4Z", "#dfe5f2", { k: 21 }) +
      I("M4.4 4.4L13.5 13.5", 1, "#9aa6bd") +
      L("M10.6 17.6L17.6 10.6", C.gold, 2.4) +
      L("M15.9 15.9L19.6 19.6", C.woodD, 2.6) +
      S(circ(20.4, 20.4, 1.5), C.gold, { noHi: true }),
  );
};
const heater = "M12 2.6L20 5.4V11C20 16 16.6 19.6 12 21.6C7.4 19.6 4 16 4 11V5.4Z";
const gear = (() => {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (const [da, r] of [[-0.27, 7.2], [-0.17, 9.6], [0.17, 9.6], [0.27, 7.2]]) pts.push([a + da, r]);
  }
  return polar(12, 12, pts);
})();

// ---------- the set ----------
const DEF = {
  // currencies
  send: () =>
    coin(12, 12, 9.4, C.lime2) +
    S("M12 5.2c2.4 2.2 3.4 4.8 3 7.8l-1.3 1.6h-3.4l-1.3-1.6c-.4-3 .6-5.6 3-7.8Z", "#2f4a00", { noShade: true, noHi: true, sw: 1.2 }) +
    F(circ(12, 9.8, 1.3), C.lime2) +
    F("M10.6 15.4Q12 19.6 13.4 15.4Z", C.gold) +
    F("M9 11.6L7.4 14.6L9.4 14.2Z M15 11.6L16.6 14.6L14.6 14.2Z", "#2f4a00"),
  eth: () =>
    F("M12 2L5.5 12.2L12 15.6Z", C.diaL) + F("M12 2L18.5 12.2L12 15.6Z", C.dia) + F("M5.5 13.7L12 17.2L12 22Z", C.dia) + F("M18.5 13.7L12 17.2L12 22Z", C.diaD) +
    I("M12 2L18.5 12.2L12 15.6L5.5 12.2Z", 1.6) + I("M5.5 13.7L12 17.2L18.5 13.7L12 22Z", 1.6) + I("M12 2V15.6", 0.9, shd(C.diaD, 0.2)),
  gem: () => gemShape(12, 12.6, 9.4) + spark(19.5, 4.5, 2.2),
  xp: () => S("M12 2L20.6 7V17L12 22L3.4 17V7Z", C.vio, { k: 26 }) + L("M6.6 9.2L10.2 14.8M10.2 9.2L6.6 14.8", C.lime2, 1.9) + L("M12.8 14.8V9.2H15a1.9 1.9 0 0 1 0 3.8H12.8", C.lime2, 1.9),
  shard: () => S("M12 2L16.4 8.4L14.6 21.4H9.4L7.6 8.4Z", C.vio, { k: 24, inner: F("M12 2L12 21.4H9.4L7.6 8.4Z", lit(C.vio, 0.35)) }) + I("M7.6 8.4L12 10.4L16.4 8.4M12 10.4V21.4", 1, shd(C.vio, 0.4)) + spark(18.6, 15, 2),
  // stats
  hp: () => S("M12 20.6C4 15 2.4 10.6 4.1 7.4C5.9 4.1 10 4.5 12 7.6C14 4.5 18.1 4.1 19.9 7.4C21.6 10.6 20 15 12 20.6Z", C.red, { k: 24 }) + F(ell(7.6, 8.6, 1.6, 1.1), "#ffffff", 0.85),
  mp: () => S("M12 2.4C15.6 7 18.6 10.6 18.6 14.4A6.6 6.6 0 0 1 5.4 14.4C5.4 10.6 8.4 7 12 2.4Z", "#4f8dff", { k: 25 }) + spark(9.8, 13.6, 2.4),
  strength: () =>
    S("M3 20.6H16.4C19 20.6 20.4 19 20.2 16.4L19.6 8.6C19.5 6.6 18.5 4.4 16.4 4.2C14.4 4 13.4 5.4 13.6 7.2L14.2 11.6C12.8 9.6 10.6 9 8.6 9.8C7.4 10.3 6.6 11.4 6 12.6L3 13.2Z", C.gold, { k: 28 }) +
    I("M15.4 6.2L18.6 6M15 8.4L18.8 8.2", 1.1, shd(C.gold, 0.45)) + I("M7.4 14.6C9.6 12.4 12.6 12.6 14.4 14.4", 1.2, shd(C.gold, 0.45)),
  magic: () => L("M4 20.4L13.4 11", C.woodD, 2.6) + L("M12.2 12.2L13.8 10.6", C.gold, 2.8) + S(star(16.4, 7.4, 5.6, 2.4), C.vio, { k: 24 }) + spark(6.4, 6.4, 2.2, C.lime2) + spark(20, 15, 1.8, "#ffffff"),
  agility: () =>
    S("M3 14.4C6 7.2 13 4 21 4C19.2 7 17 8 14 8.6C17 9 18.6 9.6 19.2 10.2C16.2 12.2 13.6 12.6 11 12.6C13 13.4 14 14 14.4 14.8C11 17 7 17.6 3 14.4Z", C.diaL, { k: 24, shade: "#9fc6e6" }) +
    I("M6.6 12.6C9.6 10.4 13 9.2 17 8.4M9.6 13.6C11.4 13 12.8 12.8 14 12.6", 1, "#7aa6c8"),
  defense: () => S(heater, "#7d9bd6", { k: 25, inner: F("M12 2.6V21.6C7.4 19.6 4 16 4 11V5.4Z", lit("#7d9bd6", 0.18)) }) + S(circ(12, 11.4, 2.8), C.gold, { noHi: true }),
  luck: () =>
    UN([circ(8.4, 8.6, 4), circ(15.6, 8.6, 4), circ(8.4, 15.4, 4), circ(15.6, 15.4, 4)], "#3fbf4f") + I("M12 12L17.8 21.2", 2, C.greenD) + I("M8.4 8.6L12 12L15.6 8.6M8.4 15.4L12 12", 1, "#2a8a3a"),
  level: () => S("M12 2L20 5V12C20 17 16 20.6 12 22C8 20.6 4 17 4 12V5Z", C.gold, { k: 26 }) + L("M8 13.4L12 9.4L16 13.4", "#ffffff", 2) + L("M8 17.4L12 13.4L16 17.4", "#ffffff", 2),
  // actions
  swap: () => L("M5 9.6C6.2 5.6 10 4 13.6 4.6C15.6 5 17 6 18 7.6", C.lime2, 2.6) + S("M15.2 8.8L20.8 9.8L19.8 4Z", C.lime2, { noHi: true, sw: 1.4 }) + L("M19 14.4C17.8 18.4 14 20 10.4 19.4C8.4 19 7 18 6 16.4", C.gold, 2.6) + S("M8.8 15.2L3.2 14.2L4.2 20Z", C.gold, { noHi: true, sw: 1.4 }),
  stake: () => coinStack(3) + arrowDown(12, 1.8, 8.6, C.lime2),
  unstake: () => coinStack(3) + arrowUp(12, 9, 2, C.gold),
  vote: () => S("M8.6 2.6H15.6V12.6H8.6Z", "#ffffff", { k: 30 }) + L("M10 7.6L11.6 9.2L14.4 5.8", C.lime, 1.6) + S("M3.6 11H20.4V21H3.6Z", "#4f6fd0", { k: 26 }) + I("M8 11H16", 2.4) + I("M3.6 14.2H20.4", 1, shd("#4f6fd0", 0.4)),
  fight: () => sword(false) + sword(true),
  craft: () =>
    S("M3.6 13H18.4C18.4 15 16.4 16.2 14 16.2V18H16.4V20.6H7.6V18H10V16.2C6.8 16.2 4.6 15.2 3.6 13Z", "#5b6478", { k: 28 }) +
    L("M9.4 3.6L16.4 10.6", C.woodL, 2.4) + S("M14 2.4L19.4 7.8L17.4 9.8L12 4.4Z", "#b8c2d6", { noHi: true }) + spark(20.2, 13, 1.8, C.gold),
  buy: () => L("M9 8.2V6.6A3 3 0 0 1 15 6.6V8.2", C.goldD, 1.8) + S("M4.8 8H19.2L18 21H6Z", C.gold, { k: 26 }) + L("M12 11.6V17.6M9 14.6H15", "#ffffff", 2),
  sell: () => S("M3.6 13.2L11.6 5.2H19V12.6L11 20.6Z", C.gold, { k: 27 }) + F(circ(15.6, 8.6, 1.4), O) + L("M8.6 13.4L11.6 16.4M10.6 11.4L13.6 14.4", shd(C.gold, 0.5), 0.8) + I("M15.6 8.6C17 6 19 4.6 21 4.4", 1.2),
  claim: () => coin(12, 7.4, 4.6, C.gold) + S("M3 13.6H8L9.6 16.2H14.4L16 13.6H21V20.8H3Z", C.lime, { k: 28 }) + I("M7 2.6L8 4M17 2.6L16 4M12 0.8V2", 1.2, C.goldD),
  deposit: () => vault() + arrowDown(12, 1.6, 7.4, C.lime2),
  withdraw: () => vault() + arrowUp(12, 7.8, 1.6, C.gold),
  lock: () => L("M8 11V8A4 4 0 0 1 16 8V11", "#8d98ad", 2.4) + S(rr(5.2, 10.6, 13.6, 10.8, 2), C.gold, { k: 27 }) + F(circ(12, 15, 1.5), O) + F("M11.3 15.4H12.7L13 18.2H11Z", O),
  unlock: () => L("M16 11V8A4 4 0 0 0 8 8V6.8", "#8d98ad", 2.4) + S(rr(5.2, 10.6, 13.6, 10.8, 2), C.lime, { k: 27 }) + F(circ(12, 15, 1.5), O) + F("M11.3 15.4H12.7L13 18.2H11Z", O),
  launch: () =>
    S("M8 12.4L4.6 16.8L8.4 16.4Z", C.limeD, { noHi: true, sw: 1.4 }) + S("M16 12.4L19.4 16.8L15.6 16.4Z", C.limeD, { noHi: true, sw: 1.4 }) +
    S("M12 2.4C15.6 5 16.6 9 16.1 14L14.6 16.6H9.4L7.9 14C7.4 9 8.4 5 12 2.4Z", C.lime2, { k: 26 }) + S(circ(12, 9, 2), C.dia, { noShade: true, sw: 1.3 }) +
    S("M9.8 17.2Q12 23.4 14.2 17.2Z", "#ff8a2a", { noHi: true, sw: 1.3 }) + F("M11 17.4Q12 20.4 13 17.4Z", C.gold),
  lend: () => coin(7.6, 12, 5.2, C.gold) + L("M14 12H20.4M17.4 9L20.4 12L17.4 15", C.lime2, 2.2),
  borrow: () => coin(16.4, 12, 5.2, C.gold) + L("M10 12H3.6M6.6 9L3.6 12L6.6 15", C.lime2, 2.2),
  repay: () => L("M19.2 8.6A8 8 0 1 0 19.8 14.8", C.lime2, 2.2) + S("M16.6 8.8L20.8 9.4L21 5Z", C.lime2, { noHi: true, sw: 1.3 }) + coin(12, 12, 4.4, C.gold),
  build: () =>
    S("M3 12.4H16.6V21H3Z", "#c8714a", { k: 26 }) + I("M3 15.2H16.6M3 18.2H16.6M7.6 12.4V15.2M12 12.4V15.2M5.4 15.2V18.2M10 15.2V18.2M14.4 15.2V18.2M7.6 18.2V21M12 18.2V21", 1.1, shd("#c8714a", 0.5)) +
    L("M13.6 10.4L19.6 4.4", C.woodL, 2.4) + S("M17 1.8L22.2 7L20.4 8.8L15.2 3.6Z", "#b8c2d6", { noHi: true }),
  cut: () => gemShape(9.6, 14.2, 7) + L("M21 3L13.4 10.6", C.lime2, 1.8) + spark(13, 11, 2.6, "#ffffff") + spark(20.6, 3.2, 1.8, C.lime2),
  crown: () =>
    S("M3 7.6L7.6 12.4L12 4.6L16.4 12.4L21 7.6L19.2 18.4H4.8Z", C.gold, { k: 27 }) + S("M4.8 18.4H19.2V20.8H4.8Z", C.goldD, { noHi: true, sw: 1.4 }) +
    F(circ(12, 14.6, 1.6), C.red) + F(circ(7.8, 15.2, 1.2), C.dia) + F(circ(16.2, 15.2, 1.2), C.dia) + F(circ(3, 7.6, 1), C.goldL) + F(circ(21, 7.6, 1), C.goldL) + F(circ(12, 4.6, 1.1), C.goldL),
  raid: () =>
    S("M12 3C7 3 4.4 6.6 4.4 10.6C4.4 13 5.4 14.6 7 15.6V18.8H17V15.6C18.6 14.6 19.6 13 19.6 10.6C19.6 6.6 17 3 12 3Z", "#f2ead6", { k: 26 }) +
    F(circ(8.9, 10.8, 2.3), O) + F(circ(15.1, 10.8, 2.3), O) + F(circ(8.9, 10.8, 0.9), C.red) + F(circ(15.1, 10.8, 0.9), C.red) + F("M12 13.2L13 15.2H11Z", O) + I("M9.6 16.2V18.8M12 16.2V18.8M14.4 16.2V18.8", 1.2),
  quest: () => S("M12 1.8L22.2 12L12 22.2L1.8 12Z", C.purple, { k: 25 }) + L("M12 6.4V13.4", C.gold, 3) + S(circ(12, 17.2, 1.7), C.gold, { noHi: true, sw: 1.4 }),
  train: () => L("M5.6 12H18.4", "#8d98ad", 2.2) + S(rr(2.4, 8.6, 3, 6.8, 1), C.lime, { noHi: true }) + S(rr(5.2, 6.6, 3.4, 10.8, 1), C.lime, { k: 30 }) + S(rr(15.4, 6.6, 3.4, 10.8, 1), C.lime, { k: 36 }) + S(rr(18.6, 8.6, 3, 6.8, 1), C.lime, { noHi: true }),
  potion: () => flask(C.lime2),
  map: () =>
    S("M3 5.6L8.6 3.6L15.4 5.6L21 3.6V18.4L15.4 20.4L8.6 18.4L3 20.4Z", "#f2e6c8", { k: 30 }) + F("M8.6 3.6L15.4 5.6V20.4L8.6 18.4Z", "#e2d2ae") +
    I("M8.6 3.6V18.4M15.4 5.6V20.4", 1.1) + `<path d="M5.4 15.6C8 15 9 11 11.6 11.4C14 11.8 14.6 9 17 8.4" stroke="${C.red}" stroke-width="1.6" stroke-dasharray="1.6 1.8"/>` + L("M16.2 6.6L19 9.4M19 6.6L16.2 9.4", C.red, 1.6),
  journal: () =>
    S("M5 3H18A1.2 1.2 0 0 1 19.2 4.2V19.8A1.2 1.2 0 0 1 18 21H5Z", C.purple, { k: 27 }) + F("M17 4.2H19.2V19.8H17Z", "#f6e6c2") + I("M17 4.2V19.8", 1.1) + I("M7.4 3V21", 1.2, shd(C.purple, 0.45)) +
    S(circ(12.4, 10.4, 2.6), C.gold, { noHi: true, sw: 1.3 }) + S("M13.6 3V8.6L15 7.4L16.4 8.6V3Z", C.red, { noHi: true, sw: 1.2 }),
  trophy: () =>
    L("M7 6.4H4.6C4.6 9.6 6 11 8 11.2M17 6.4H19.4C19.4 9.6 18 11 16 11.2", C.goldD, 1.6) +
    S("M7 3.4H17V8C17 11.6 15 13.6 12 13.6C9 13.6 7 11.6 7 8Z", C.gold, { k: 23 }) + S("M10.8 13.4H13.2V17H10.8Z", C.goldD, { noHi: true, sw: 1.3 }) + S("M7.6 17H16.4V20.8H7.6Z", C.woodD, { noHi: true }) + spark(9.6, 6.4, 1.6),
  settings: () => S(`${gear}${circ(12, 12, 3)}`, "#9aa6bd", { k: 26, rule: "evenodd" }) + I(circ(12, 12, 3), 1.2),
  sound: () => S("M3.6 9.4H7.8L13 4.8V19.2L7.8 14.6H3.6Z", "#e8ecf5", { k: 24 }) + L("M16 9A4.2 4.2 0 0 1 16 15", C.lime2, 1.8) + L("M18.6 6.4A8 8 0 0 1 18.6 17.6", C.lime2, 1.8),
  music: () => L("M9.4 16.8V5.6L19 3.6V14.6", O, 1.8) + L("M9.4 8.2L19 6.2", O, 1.8) + S(ell(7, 17, 2.8, 2.2), C.lime2, { noHi: true }) + S(ell(16.6, 14.8, 2.8, 2.2), C.gold, { noHi: true }),
  back: () => S("M10.6 4.6L3.2 12L10.6 19.4V14.8H20.6V9.2H10.6Z", C.lime2, { k: 26 }),
  close: () => S("M5 7.6L7.6 5L12 9.4L16.4 5L19 7.6L14.6 12L19 16.4L16.4 19L12 14.6L7.6 19L5 16.4L9.4 12Z", C.red, { k: 25 }),
  timer: () =>
    S("M10 1.8H14V4.4H10Z", "#8d98ad", { noHi: true, sw: 1.3 }) + L("M18.6 5.6L20.2 4", "#8d98ad", 1.6) +
    S(circ(12, 13.6, 8), "#f4f6ff", { k: 28 }) + S("M12 13.6V7.6A6 6 0 0 1 17.2 10.6Z", C.lime2, { noHi: true, sw: 1 }) + L("M12 13.6L15.4 16", O, 1) + F(circ(12, 13.6, 1.3), O),
  chest: () =>
    S("M3.4 11H20.6V20.6H3.4Z", C.wood, { k: 27 }) + S("M3.4 11V8.6C3.4 5.6 6 4 9 4H15C18 4 20.6 5.6 20.6 8.6V11Z", C.woodL, { k: 25 }) +
    F("M6.4 4.4H8.4V20.6H6.4ZM15.6 4.4H17.6V20.6H15.6Z", C.gold) + I("M6.4 4.4V20.6M8.4 4.4V20.6M15.6 4.4V20.6M17.6 4.4V20.6", 0.8) + I("M3.4 11H20.6", 1.4) +
    S(rr(10, 9.4, 4, 4.6, 0.8), C.gold, { noHi: true, sw: 1.3 }) + F(circ(12, 11.4, 0.8), O),
  star: () => S(star(12, 12.6, 10, 4.4), C.gold, { k: 26 }),
  flame: () =>
    S("M12 2.4C13 6 17.6 8 17.6 14A5.6 5.6 0 0 1 6.4 14C6.4 10.4 8.4 9.4 9 7C10.4 8.4 10.8 10 10.6 11C12 9.4 12.6 6 12 2.4Z", "#ff8a2a", { k: 27 }) +
    F("M12 11C13 12.6 14.8 13.6 14.8 16A2.8 2.8 0 0 1 9.2 16C9.2 14.4 10.2 13.8 10.6 12.6C11.2 13.4 11.6 12.4 12 11Z", C.gold),
  // items
  sword: () => sword(false),
  helmet: () =>
    S("M10 4.2C10.6 1.8 15.8 1.4 18.4 3.4C16 3.2 14.4 3.6 13.2 4.8Z", C.red, { noHi: true, sw: 1.3 }) +
    S("M5 13C5 7.6 8 4.2 12 4.2C16 4.2 19 7.6 19 13V18C17.6 19.4 15 20.2 12 20.2C9 20.2 6.4 19.4 5 18Z", "#b8c2d6", { k: 25 }) +
    S("M5.6 11.2H18.4V13.8H5.6Z", "#3a4050", { noHi: true, noShade: true, sw: 1.2 }) + I("M12 4.4V11M9 15.4V18.4M12 15.4V18.8M15 15.4V18.4", 1.2, "#5b6478"),
  armor: () =>
    S("M6 4L9.6 5.6H14.4L18 4L20.6 7.6L18.6 10V17C18.6 19.6 15.6 21 12 21C8.4 21 5.4 19.6 5.4 17V10L3.4 7.6Z", "#b8c2d6", { k: 26 }) +
    I("M12 5.6V21M8 11.6C10.6 12.6 13.4 12.6 16 11.6", 1.2, "#6c7890") + L("M9.6 5.6Q12 8.6 14.4 5.6", C.gold, 1.4),
  shield: () => S(heater, C.roofR, { k: 25 }) + `<path d="${heater}" stroke="${C.gold}" stroke-width="1.8" transform="translate(12 12) scale(.76) translate(-12 -12)"/>` + S("M12 7.4L15.6 11.6L12 16L8.4 11.6Z", C.lime2, { noHi: true, sw: 1.3 }),
  boots: () => S("M7 3H13.4V12.8L19 14.8C20.4 15.3 21 16.6 21 17.8V20.6H5V15C6 13 7 11 7 8Z", "#9a5a32", { k: 27 }) + S("M6.4 3H14V6H6.4Z", C.gold, { noHi: true, sw: 1.3 }) + I("M5 18H21", 1.2, shd("#9a5a32", 0.5)),
  pants: () => S("M6 3.2H18L19.6 21H14L12 10.4L10 21H4.4Z", "#4f6fd0", { k: 25 }) + S("M6 3.2H18V6H6Z", C.gold, { noHi: true, sw: 1.3 }) + I("M12 6V10.4", 1.2, shd("#4f6fd0", 0.5)),
  amulet: () => L("M5.6 2.6Q12 14 18.4 2.6", C.gold, 1.6) + S(circ(12, 15.4, 5.4), C.gold, { k: 29 }) + gemShape(12, 15.4, 3.2),
  staff: () => L("M5 21L15.2 9", C.woodD, 2.6) + glow(17.4, 6.4, 6.4, C.vio) + S(circ(17.4, 6.4, 3.8), C.vio, { k: 23 }) + L("M14 9.6L13 7.2M15.6 10.4L18 11", C.gold, 1.4) + spark(21, 2.6, 1.6, C.lime2),
  guitar: () =>
    L("M13.6 10.4L20 4", C.woodD, 2.6) + S("M19 2.2L22.2 5.4L21 6.6L17.8 3.4Z", C.woodDD, { noHi: true, sw: 1.2 }) +
    UN([circ(8.8, 15.6, 5.4), circ(12.6, 11.8, 3.8)], "#ff8a2a", { k: 25 }) + F(circ(10.4, 14, 1.6), O) + I("M6.6 18.6L8.4 20.4M7 13.4L19.4 5", 0.6, "#fff6e0"),
  "potion-red": () => flask(C.red),
  "potion-blue": () => flask("#4f8dff"),
  scroll: () =>
    S("M6 5.6H18V18.4H6Z", "#f2e6c8", { k: 30 }) + S(rr(4.4, 3, 15.2, 3.6, 1.8), "#e2d2ae", { noHi: true, sw: 1.4 }) + S(rr(4.4, 17.2, 15.2, 3.6, 1.8), "#e2d2ae", { noHi: true, sw: 1.4 }) +
    I("M8.4 9.6H15.6M8.4 12H15.6M8.4 14.4H13", 1.1, "#a8946c") + S(circ(16, 15.6, 2.2), C.red, { noHi: true, sw: 1.2 }),
  "kyber-shard": () => glow(12, 12, 11, C.cyan) + S("M12 1.8L15.4 7.4L14 21.6H10L8.6 7.4Z", C.cyan, { k: 24, shade: "#1aa6c8" }) + F("M11.4 6L12.6 6L12.4 19H11.6Z", "#ffffff", 0.85) + spark(18.4, 6, 1.8),
  "gravity-orb": () =>
    `<path d="${ell(12, 13, 10.4, 3.4)}" stroke="${O}" stroke-width="3.4" transform="rotate(-18 12 13)"/><path d="${ell(12, 13, 10.4, 3.4)}" stroke="${C.lime2}" stroke-width="1.6" transform="rotate(-18 12 13)"/>` +
    S(circ(12, 12, 6.8), C.purpleD, { k: 23, shade: "#141a12", inner: F(circ(10, 10, 3.6), C.vio, 0.7) }) +
    `<path d="M2.11 16.21A10.4 3.4 -18 0 0 21.89 9.79" stroke="${O}" stroke-width="3.4"/><path d="M2.11 16.21A10.4 3.4 -18 0 0 21.89 9.79" stroke="${C.lime2}" stroke-width="1.6"/>`,
  "dragon-scale": () =>
    S("M12 2.6C17 5.6 19.6 10.4 18.6 15C17.6 19 14.6 21.2 12 21.2C9.4 21.2 6.4 19 5.4 15C4.4 10.4 7 5.6 12 2.6Z", "#e8553a", { k: 26 }) +
    I("M12 5.6V18.6M8 10.6Q12 13.6 16 10.6M7.4 14.6Q12 17.8 16.6 14.6", 1.2, "#9a2a1a") + F(ell(9.4, 8.4, 1.2, 2), "#ffd0a8", 0.8),
  "goblin-ear": () =>
    S("M3.6 7.6L20.4 3C19.4 8 17.4 11 15.8 13C16.8 16.2 15.2 19.6 11.6 20.6C8 21.2 6 18.6 6.4 15.6C6.8 13.6 8 12.6 9 11.6Z", "#6dbb3c", { k: 27 }) +
    F("M8.2 9.8L16.6 6.4C15.8 9 14.4 10.8 13 12.2C13.6 14.6 12.6 16.8 10.8 17.4C9.4 17.6 8.8 16.4 9.2 15.2C9.6 14 10.6 13.2 11 12.4Z", "#3f8f3a", 0.8) +
    L("M10.2 19.6A1.8 1.8 0 1 0 12.6 20.2", C.gold, 1.2),
  "wisp-essence": () =>
    glow(12, 14, 9, C.dia) + S("M9.4 3H14.6V6.6C17.8 7.8 19.4 10.4 19.4 13.6A7.4 7.4 0 0 1 4.6 13.6C4.6 10.4 6.2 7.8 9.4 6.6Z", "#e6f6ff", { k: 30, inner: F(`M12 8.6C13.4 11 16 12 16 15A4 4 0 0 1 8 15C8 13 9.6 12.4 10.4 11C11 12 11.6 11.2 12 8.6Z`, C.cyan) + F(circ(12, 15.6, 1.6), "#ffffff") }) +
    S(rr(8.6, 1.4, 6.8, 2.8, 1), C.woodL, { noShade: true, sw: 1.3 }),
  card: () => S(rr(5, 2.4, 14, 19.2, 2), C.gold, { k: 27 }) + S(rr(7, 4.4, 10, 15.2, 1), "#fffaf0", { noHi: true, noShade: true, sw: 1 }) + F("M7.6 5H16.4V11.6H7.6Z", C.purple) + gemShape(12, 8.4, 2.4) + I("M8.6 14H15.4M8.6 16.4H13.6", 1.1, "#a8a0c0"),
  "nft-frame": () =>
    S(rr(2.6, 4, 18.8, 16, 1.4), C.gold, { k: 27 }) + F("M5 6.4H19V17.6H5Z", "#9fe0ff") + F("M5 17.6L10 11L13 14.4L15 12.2L19 17.6Z", C.purple) + F(circ(15.8, 9.4, 1.8), C.goldL) +
    I("M5 6.4H19V17.6H5Z", 1.2),
  // rarity frames (borders to lay over an item icon)
  "frame-common": () => S(`${rr(1.2, 1.2, 21.6, 21.6, 4)}${rr(5, 5, 14, 14, 2.2)}`, "#c9ced9", { rule: "evenodd", k: 25 }),
  "frame-rare": () => S(`${rr(1.2, 1.2, 21.6, 21.6, 4)}${rr(5, 5, 14, 14, 2.2)}`, "#4f8dff", { rule: "evenodd", k: 25 }) + gemShape(12, 2.8, 2.6),
  "frame-epic": () =>
    S(`${rr(1.2, 1.2, 21.6, 21.6, 4)}${rr(5, 5, 14, 14, 2.2)}`, C.vio, { rule: "evenodd", k: 25 }) + I(rr(3.1, 3.1, 17.8, 17.8, 3), 0.8, "#e9d8ff") +
    [[3, 3], [21, 3], [3, 21], [21, 21]].map(([x, y]) => S(`M${x} ${y - 2}L${x + 2} ${y}L${x} ${y + 2}L${x - 2} ${y}Z`, C.mag, { noHi: true, sw: 1.1 })).join(""),
  "frame-legendary": () =>
    glow(12, 12, 12, C.gold) +
    S(`${rr(1.2, 1.2, 21.6, 21.6, 4)}${rr(5, 5, 14, 14, 2.2)}`, C.gold, { rule: "evenodd", k: 25 }) + I(rr(3.1, 3.1, 17.8, 17.8, 3), 0.8, "#fff0b0") +
    [[3, 3], [21, 3], [3, 21], [21, 21]].map(([x, y]) => S(circ(x, y, 1.8), C.red, { noHi: true, sw: 1.1 })).join("") +
    S(star(12, 2.4, 3, 1.3), C.goldL, { noHi: true, sw: 1.1 }) + spark(20.6, 12, 1.6) + spark(3.4, 12, 1.6),
};

/** name → (size = 24) → <svg> */
export const ICONS = Object.fromEntries(Object.entries(DEF).map(([name, fn]) => [name, (size = 24) => wrap(size, fn(), name)]));
export const ICON_NAMES = Object.keys(DEF);
/** Groups, for menus and docs. */
export const ICON_GROUPS = {
  currency: ["send", "eth", "gem", "xp", "shard"],
  stat: ["hp", "mp", "strength", "magic", "agility", "defense", "luck", "level"],
  action: ["swap", "stake", "unstake", "vote", "fight", "craft", "buy", "sell", "claim", "deposit", "withdraw", "lock", "unlock", "launch", "lend", "borrow", "repay", "build", "cut", "crown", "raid", "quest", "train", "potion", "map", "journal", "trophy", "settings", "sound", "music", "back", "close", "timer", "chest", "star", "flame"],
  item: ["sword", "helmet", "armor", "shield", "boots", "pants", "amulet", "staff", "guitar", "potion-red", "potion-blue", "scroll", "gem", "kyber-shard", "gravity-orb", "dragon-scale", "goblin-ear", "wisp-essence", "card", "nft-frame"],
  rarity: ["frame-common", "frame-rare", "frame-epic", "frame-legendary"],
};
