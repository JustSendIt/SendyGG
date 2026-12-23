// The Kingdom (west): castle-town buildings in warm stone, timber and royal violet roofs,
// with the Send brand in the accents: lime $SEND coins, the ETH gem, gold trims and Sendy.
// Every building acts out its contract: heroes step out of the Hero Hall's portal, the
// summoning beam lifts a hero, the dummy takes the hit, the portcullis lifts, and so on.
import { C, INK, mat, lit, shd } from "./palette.js";
import { P, ellD, r1, dPoly, archUV } from "./kit.js";
import { hot } from "./style.js";

const stoneW = mat("#cdb894", 0.24, 0.34);
const stoneG = mat("#a9a3bb", 0.24, 0.34);
const plaster = mat(C.plaster, 0.16, 0.3);
const wood = mat(C.wood, 0.26, 0.36);
const woodL = mat(C.woodL, 0.26, 0.36);
const roofP = mat(C.roofP, 0.26, 0.36);
const roofT = mat(C.roofT, 0.26, 0.36);
const gold = mat(C.gold, 0.28, 0.3);
const steel = mat("#9aa6bd", 0.28, 0.36);
const iron = mat(C.iron, 0.3, 0.3);
const slateRoof = mat("#4a5470", 0.26, 0.34);
const SKIN = "#f2c79a";
const SILVER = "#eef2fa";
const q = (p) => r1(p[0]) + " " + r1(p[1]);

function bricks(k, F, len, h, m, step = 7) {
  k.flat(() => {
    for (let v = step; v < h - 1; v += step) {
      k.fstroke(F, [[1, v], [len - 1, v]], m, 1, { op: 0.45 });
      for (let u = (v / step) % 2 ? 5 : 11; u < len - 1; u += 12) k.fstroke(F, [[u, v - step], [u, v]], m, 1, { op: 0.4 });
    }
  });
}
function timber(k, F, len, h, posts) {
  k.flat(() => {
    k.fq(F, 0, h - 2.5, len, h, C.woodD, { ns: true });
    k.fq(F, 0, 0, len, 2.5, C.woodD, { ns: true });
    for (const u of posts) k.fq(F, u - 1.3, 0, u + 1.3, h, C.woodD, { ns: true });
  });
}
/** Heater shield on a face, centre cu/cv, half-width s (crossed swords on the field). */
function shield(k, F, cu, cv, s, field = C.red) {
  const sh = (sc) => [[-1, 0.9], [1, 0.9], [1, 0], [0.55, -0.75], [0, -1.05], [-0.55, -0.75], [-1, 0]].map(([a, b]) => [cu + a * s * sc, cv + b * s * sc]);
  k.fpoly(F, sh(1.18), C.gold);
  k.fpoly(F, sh(1), field, { ns: true });
  k.flat(() => {
    k.fstroke(F, [[cu - s * 0.6, cv + s * 0.6], [cu + s * 0.6, cv - s * 0.6]], SILVER, 1.8);
    k.fstroke(F, [[cu + s * 0.6, cv + s * 0.6], [cu - s * 0.6, cv - s * 0.6]], SILVER, 1.8);
  });
}
function torch(k, x, y, z) {
  const b = P(x, y, z);
  k.line([b, [b[0], b[1] - 14]], C.woodD, 2.4);
  k.glow(b[0], b[1] - 20, 11, 11, C.gold, 0.75, { cls: "anim-glow" });
  k.g("anim-flicker", () => k.path(`M${r1(b[0] - 3.5)} ${r1(b[1] - 15)}Q${r1(b[0] - 4)} ${r1(b[1] - 21)} ${r1(b[0])} ${r1(b[1] - 26)}Q${r1(b[0] + 4)} ${r1(b[1] - 21)} ${r1(b[0] + 3.5)} ${r1(b[1] - 15)}Z`, C.gold, { sw: 1.4 }), { st: "transform-origin:50% 100%" });
}
/** A four-point star (the mint glyph), screen coords. */
function star4(k, x, y, s, fill, o = {}) {
  const t = s * 0.22;
  k.path(`M${r1(x)} ${r1(y - s)}Q${r1(x + t)} ${r1(y - t)} ${r1(x + s)} ${r1(y)}Q${r1(x + t)} ${r1(y + t)} ${r1(x)} ${r1(y + s)}Q${r1(x - t)} ${r1(y + t)} ${r1(x - s)} ${r1(y)}Q${r1(x - t)} ${r1(y - t)} ${r1(x)} ${r1(y - s)}Z`, fill, o);
}
/** A faceted gem (Kingdom treasure, not ETH), screen coords: centre (cx, cy), half-size s. */
function gem(k, cx, cy, s, col, o = {}) {
  k.poly([[cx - s, cy - s * 0.3], [cx - s * 0.5, cy - s], [cx + s * 0.5, cy - s], [cx + s, cy - s * 0.3], [cx, cy + s]], col, o);
  k.flat(() => {
    k.poly([[cx - s, cy - s * 0.3], [cx + s, cy - s * 0.3], [cx, cy + s]], shd(col, 0.28), { ns: true });
    k.poly([[cx - s * 0.5, cy - s], [cx, cy - s * 0.3], [cx - s, cy - s * 0.3]], lit(col, 0.55), { ns: true });
  });
}
/** A hanging price tag, screen coords: string top at (x, y), s = scale; mark(cx, cy) draws its price. */
function priceTag(k, x, y, s, fill, mark) {
  k.flat(() => k.stroke([[x, y], [x, y + 4 * s]], INK, 1.2));
  k.poly([[x, y + 3 * s], [x + 5.5 * s, y + 7.5 * s], [x + 5.5 * s, y + 18 * s], [x - 5.5 * s, y + 18 * s], [x - 5.5 * s, y + 7.5 * s]], fill, { sw: 1.4 });
  k.flat(() => {
    k.poly([[x + 1.5 * s, y + 7.5 * s], [x + 5.5 * s, y + 7.5 * s], [x + 5.5 * s, y + 18 * s], [x + 1.5 * s, y + 18 * s]], shd(fill, 0.18), { ns: true, op: 0.7 });
    k.circ(x, y + 6.4 * s, 1.1 * s, INK, { ns: true });
  });
  if (mark) mark(x, y + 13 * s);
}
/** A small potion bottle standing at (x, y) in screen coords. */
function potion(k, x, y, s, col, o = {}) {
  const sw = o.sw ?? 1.2;
  k.poly([[x - 1.1 * s, y - 5.4 * s], [x + 1.1 * s, y - 5.4 * s], [x + 1.1 * s, y - 7.6 * s], [x - 1.1 * s, y - 7.6 * s]], "#dff3ff", { sw });
  k.circ(x, y - 2.8 * s, 2.9 * s, col, { sw });
  k.flat(() => {
    k.circ(x - 0.9 * s, y - 3.6 * s, 0.8 * s, "#ffffff", { ns: true, op: 0.75 });
    k.poly([[x - 1.2 * s, y - 7.6 * s], [x + 1.2 * s, y - 7.6 * s], [x + 1.4 * s, y - 9 * s], [x - 1.4 * s, y - 9 * s]], C.woodL, { sw: 0.8 });
  });
}
/**
 * A chunky little hero, screen coords: feet at (x, y), s = scale (1 ≈ 30 px tall with the sword).
 * o.dir (1 faces right), o.tunic, o.cape (false = none), o.helm, o.weapon (false = none), o.shield, o.flat (thin edges, for tiny figures).
 */
function heroFig(k, x, y, s = 1, o = {}) {
  const d = o.dir ?? 1;
  const T = (dx, dy) => [r1(x + dx * s * d), r1(y + dy * s)];
  const Tn = (dx, dy) => [r1(x + dx * s), r1(y + dy * s)];
  const sw = o.flat ? r1(Math.max(0.8, 1.1 * s)) : r1(Math.max(1, 1.5 * s));
  const tunic = o.tunic || C.roofB;
  const draw = () => {
    if (o.cape !== false) k.poly([T(-3.8, -16), T(3.8, -16), T(6.4, -3.5), T(-6.4, -3.5)], o.cape || C.red, { sw });
    k.poly([T(-3.6, 0), T(-0.5, 0), T(0, -4), T(0.5, 0), T(3.6, 0), T(3.2, -8), T(-3.2, -8)], "#3a2f4a", { sw });
    k.poly([T(-4.6, -16.5), T(4.6, -16.5), T(5.4, -6.5), T(-5.4, -6.5)], tunic, { sw });
    k.flat(() => {
      k.poly([Tn(1.2, -16.5), Tn(4.6, -16.5), Tn(5.4, -6.5), Tn(1.8, -6.5)], shd(tunic, 0.3), { ns: true });
      k.stroke([Tn(-5.2, -9.8), Tn(5.2, -9.8)], o.belt || C.gold, r1(1.6 * s));
    });
    k.circ(...T(0, -20.6), r1(4.1 * s), SKIN, { sw });
    if (o.helm !== false) k.path(`M${q(T(-4.6, -19.8))}Q${q(T(-4.8, -26.6))} ${q(T(0, -26.6))}Q${q(T(4.8, -26.6))} ${q(T(4.6, -19.8))}Z`, o.helm || "#c9d2e4", { sw });
    k.flat(() => {
      for (const ex of [-1.2, 1.8]) k.circ(...T(ex, -19.4), r1(0.75 * s), INK, { ns: true });
    });
    if (o.weapon !== false) {
      k.poly([T(4, -14), T(4.8, -15.6), T(8.6, -18.8), T(7.6, -17)], SKIN, { sw });
      k.flat(() => {
        k.poly([T(7, -17.6), T(9, -18.4), T(13.4, -30.6), T(11.4, -29.8)], SILVER, { sw: r1(Math.max(0.8, 1.1 * s)) });
        k.poly([T(5.4, -19.8), T(6.4, -20.8), T(11, -16.4), T(10, -15.4)], C.gold, { sw: r1(Math.max(0.8, 1.1 * s)) });
      });
    }
    if (o.shield !== false) {
      k.poly([T(-9.8, -15.4), T(-3, -15.4), T(-3, -10.4), T(-6.4, -6), T(-9.8, -10.4)], o.shield || C.gold, { sw });
      k.flat(() => k.circ(...T(-6.4, -11.6), r1(1.7 * s), o.boss || C.lime2, { ns: true }));
    }
  };
  if (o.flat) k.flat(draw);
  else draw();
}

export const KINGDOM = {
  hero: {
    name: "Hero Hall",
    region: "kingdom",
    concept: "A timber guild hall whose gable front is one tall glowing portal, where a new hero stands ready to step out, under a gold mint star; the long side flies the three class banners (sword, dagger, staff) and the Kingdom pot by the steps brims with $SEND.",
    size: [280, 300], plate: [98, 86], mass: [54, 58, 78], wall: C.plaster,
    css: `.act-hero-out{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-hero-out")}{animation:hero-out 1.5s cubic-bezier(.3,0,.3,1) infinite alternate}
@keyframes hero-out{0%,15%{transform:translate(0,0) scale(1)}70%,100%{transform:translate(-9px,9px) scale(1.12)}}`,
    body(k) {
      const X0 = -20, Y0 = -32, W = 50, D = 54, Z0 = 5, WH = 34, RH = 30, pu = W / 2;
      k.box(X0 - 3, Y0 - 3, 0, W + 6, D + 6, Z0, stoneW);
      // steps up to the portal
      k.box(X0 + pu - 17, Y0 + D + 3, 0, 34, 5, 2.5, stoneW);
      k.box(X0 + pu - 15, Y0 + D + 3, 2.5, 30, 2.5, 2.5, stoneW);
      const b = k.box(X0, Y0, Z0, W, D, WH, plaster);
      timber(k, b.L, W, WH, [0, W]);
      timber(k, b.R, D, WH, [0, 18, 36, D]);
      k.gableY(X0, Y0, Z0 + WH, W, D, RH, roofP, plaster, { ov: 5 });
      // the three class banners on the long wall: sword, dagger, staff
      const F = b.R;
      [[9, C.red], [27, "#2e8b57"], [45, C.roofB]].forEach(([uc, col], i) => {
        k.banner(F, uc - 6, WH - 2, 12, 24, col);
        k.flat(() => {
          if (i === 0) {
            k.fstroke(F, [[uc, 17], [uc, 28]], SILVER, 2.6);
            k.fstroke(F, [[uc - 3.4, 16.5], [uc + 3.4, 16.5]], C.gold, 2.2);
            k.fstroke(F, [[uc, 13], [uc, 16]], C.woodDD, 2.2);
          } else if (i === 1) {
            k.fpoly(F, [[uc - 1.8, 17.5], [uc + 1.8, 17.5], [uc, 25.5]], SILVER, { ns: true });
            k.fstroke(F, [[uc - 3, 16.8], [uc + 3, 16.8]], C.gold, 2.2);
            k.fstroke(F, [[uc, 13.5], [uc, 16.2]], C.woodDD, 2.2);
          } else {
            k.fstroke(F, [[uc - 1.8, 12], [uc + 1, 24]], C.woodL, 2.2);
            k.fcirc(F, uc + 1.3, 25.8, 2.7, C.dia, { ns: true }, 10);
            k.fcirc(F, uc + 0.7, 26.4, 1, "#ffffff", { ns: true }, 6);
          }
        });
      });
      // the portal: a stone frame, a lime neon rim, violet-to-lime light inside
      const G = k.face(X0, Y0 + D, Z0, 1, 0, W, 70);
      k.farch(G, pu - 17.5, 0, 35, 51, stoneW.t);
      k.fq(G, pu - 3, 47.4, pu + 3, 52.6, C.gold, { sw: 1.2 });
      const arch = dPoly(archUV(pu - 14, 0, 28, 46, 12).map(([u, v]) => G(u, v)));
      k.shaded(arch, "#5b2fc4", () => {
        const c = G(pu, 18);
        k.g("anim-glow", () => k.glow(c[0], c[1] + 4, 22, 27, C.lime2, 0.95), { st: "animation-duration:3s" });
        k.glow(c[0], c[1] + 7, 9, 13, "#ffffff", 0.9);
      });
      k.flat(() => {
        const rim = archUV(pu - 14.8, 0, 29.6, 47, 12).slice(1).concat([[pu - 14.8, 0]]);
        k.fstroke(G, rim, C.lime2, 5, { op: 0.3 });
        k.fstroke(G, rim, C.lime2, 2);
      });
      // a new hero, ready to step out
      k.g("act-hero-out", () => heroFig(k, ...G(pu + 0.5, 0.6), 1.1, { tunic: C.roofB }));
      for (const [u, v, s, c] of [[pu - 12, 38, 4.4, C.lime2], [pu + 12.5, 30, 3.6, "#ffffff"], [pu + 4, 54, 3.8, C.goldL]]) {
        const p = G(u, v);
        k.spark(p[0], p[1], s, c, { cls: "anim-twinkle" });
      }
      // the gold mint star on the gable
      const ap = P(X0 + pu, Y0 + D + 5, Z0 + WH + RH);
      k.line([ap, [ap[0], ap[1] - 6]], C.goldD, 2);
      star4(k, ap[0], ap[1] - 14, 11, C.gold);
      k.flat(() => star4(k, ap[0] - 0.6, ap[1] - 14.6, 5, C.goldL, { ns: true }));
      // the Kingdom pot, brimming with $SEND
      const pot = k.cyl(40, 32, 0, 6.6, 9, iron, { bands: [0.82], bandColor: C.gold, bandW: 2, cap: "#2a2430" });
      const [tx, ty] = pot.top;
      k.path(`M${r1(tx - 8.6)} ${r1(ty)}Q${r1(tx - 5)} ${r1(ty - 8)} ${r1(tx)} ${r1(ty - 7.5)}Q${r1(tx + 5)} ${r1(ty - 8)} ${r1(tx + 8.6)} ${r1(ty)}Z`, C.lime2, { sw: 1.6 });
      k.flat(() => k.path(`M${r1(tx + 1)} ${r1(ty - 7.4)}Q${r1(tx + 5)} ${r1(ty - 8)} ${r1(tx + 8.6)} ${r1(ty)}L${r1(tx + 1)} ${r1(ty)}Z`, C.lime, { ns: true }));
      k.sendCoin(tx - 3.4, ty - 4.4, 3.6);
      k.g("anim-hop", () => k.sendCoin(tx + 2.6, ty - 13, 4), { st: "animation-duration:2.4s" });
    },
  },

  heroDrop: {
    name: "Summoning Circle",
    region: "kingdom",
    concept: "A round dais ringed by violet crystals around a lime rune circle, with a pillar of light topped by a floating gold mint star; at its side a lectern holds the allowlist scroll, ticked and sealed with the S.",
    size: [260, 300], plate: [92, 92], mass: [72, 72, 48], wall: "#a9a3bb",
    css: `.act-heroDrop-rise{opacity:0;transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-heroDrop-rise")}{animation:heroDrop-rise 2.2s ease-out infinite}
@keyframes heroDrop-rise{0%{opacity:0;transform:translateY(16px) scale(.55)}25%{opacity:1}70%{opacity:1;transform:translateY(-26px) scale(1)}100%{opacity:0;transform:translateY(-34px) scale(1)}}`,
    body(k) {
      const DX = -4, DY = -7, DR = 30;
      k.slab(DX, DY, 0, DR + 4, 3, mat("#958ea8", 0.22, 0.34));
      k.slab(DX, DY, 3, DR, 4, mat("#b7b0c9", 0.22, 0.34));
      const [cx, cy] = P(DX, DY, 7), RX = DR * 1.414, RY = DR * 0.707;
      k.g("anim-glow", () => k.flat(() => {
        for (const [rr, c, w] of [[0.86, C.lime2, 2], [0.64, C.vio, 2], [0.34, C.lime2, 1.8]]) {
          k.ell(cx, cy, RX * rr, RY * rr, "none", { sc: c, sw: w * 3, op: 0.22 });
          k.ell(cx, cy, RX * rr, RY * rr, "none", { sc: c, sw: w });
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.3, a2 = a + (Math.PI * 2) / 3;
          k.stroke([[cx + RX * 0.64 * Math.cos(a), cy + RY * 0.64 * Math.sin(a)], [cx + RX * 0.64 * Math.cos(a2), cy + RY * 0.64 * Math.sin(a2)]], C.vio, 1.3, { op: 0.8 });
        }
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2, p = [cx + RX * 0.75 * Math.cos(a), cy + RY * 0.75 * Math.sin(a)];
          k.stroke([[p[0] - 2, p[1] - 1], [p[0] + 2, p[1] + 1]], C.lime2, 1.5);
        }
      }), { st: "animation-duration:3.2s" });
      // crystals round the rim
      const cm = mat("#9b6bff", 0.32, 0.4);
      const crystal = (x, y, h, cw) => {
        const [bx, by] = P(x, y, 7), tip = by - h - cw * 2.1;
        k.poly([[bx - cw, by - 1.5], [bx, by + 1], [bx, by - h], [bx - cw, by - h - 2.5]], cm.l);
        k.poly([[bx, by + 1], [bx + cw, by - 1.5], [bx + cw, by - h - 2.5], [bx, by - h]], cm.r);
        k.poly([[bx - cw, by - h - 2.5], [bx, by - h], [bx, tip]], cm.hi);
        k.poly([[bx, by - h], [bx + cw, by - h - 2.5], [bx, tip]], cm.t);
        k.flat(() => k.stroke([[bx - cw * 0.5, by - 3], [bx - cw * 0.5, by - h * 0.8]], C.lime2, 1.3, { op: 0.9 }));
      };
      const xs = [0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        return [DX + 25 * Math.cos(a), DY + 25 * Math.sin(a), 18 + ((i * 5) % 3) * 6];
      }).sort((p, q2) => p[0] + p[1] - (q2[0] + q2[1]));
      for (const [x, y, h] of xs.filter(([x, y]) => x + y < DX + DY)) crystal(x, y, h, 5);
      // the pillar of light
      k.flat(() => k.poly([[cx - 15, cy], [cx + 15, cy], [cx + 9, cy - 138], [cx - 9, cy - 138]], k.grad([[0, C.vio, 0.7], [0.55, C.vio, 0.22], [1, C.vio, 0]], { x1: 0, y1: 1, x2: 0, y2: 0 }), { ns: true }));
      k.g("anim-glow", () => k.flat(() => k.poly([[cx - 6, cy], [cx + 6, cy], [cx + 3, cy - 118], [cx - 3, cy - 118]], k.grad([[0, "#ffffff", 0.9], [0.45, C.lime2, 0.55], [1, C.lime2, 0]], { x1: 0, y1: 1, x2: 0, y2: 0 }), { ns: true })), { st: "animation-duration:2s" });
      k.glow(cx, cy, 30, 15, C.vio, 0.7);
      for (const [dy, dl] of [[-8, 0], [-38, 1.4]]) {
        k.g("anim-rise", () => k.flat(() => k.ell(cx, cy + dy, 13, 4.6, "none", { sc: C.lime2, sw: 1.6 })), { st: `animation-delay:-${dl}s` });
      }
      // a hero rises in the beam (hover)
      k.g("act-heroDrop-rise", () => heroFig(k, cx, cy - 16, 0.9, { tunic: C.roofP, cape: C.gold, shield: C.lime2, boss: C.gold }));
      // the floating mint star
      const st = [cx, cy - 92];
      k.glow(st[0], st[1], 22, 22, C.lime2, 0.55);
      k.g("anim-float", () => {
        star4(k, st[0], st[1], 13, C.gold);
        k.flat(() => star4(k, st[0] - 0.8, st[1] - 0.8, 6, C.goldL, { ns: true }));
      });
      k.spark(st[0] - 17, st[1] + 9, 3.6, C.lime2);
      k.spark(st[0] + 16, st[1] - 7, 3, "#ffffff");
      for (const [x, y, h] of xs.filter(([x, y]) => x + y >= DX + DY)) crystal(x, y, h, 5);
      // the lectern with the allowlist scroll
      const L = P(37, -13, 0);
      k.line([[L[0] - 6, L[1] + 2], [L[0] + 6, L[1] - 1]], C.woodD, 2.4);
      k.line([L, [L[0], L[1] - 20]], C.woodD, 3);
      k.poly([[L[0] - 10, L[1] - 21], [L[0] + 8, L[1] - 28], [L[0] + 10, L[1] - 24], [L[0] - 8, L[1] - 17]], C.woodL);
      k.poly([[L[0] - 8, L[1] - 20], [L[0] + 6.5, L[1] - 26], [L[0] + 7.5, L[1] - 9], [L[0] - 7, L[1] - 3]], C.cream, { sw: 1.4 });
      k.ell(L[0], L[1] - 5.6, 8.2, 2.6, lit(C.cream, 0.2), { sw: 1.4 });
      k.flat(() => {
        for (let i = 0; i < 3; i++) {
          const y0 = L[1] - 18 + i * 4.4, x0 = L[0] - 5.5;
          k.stroke([[x0, y0], [x0 + 7, y0 - 2.6]], "#8a7f6a", 1.2);
          k.stroke([[x0 + 8.5, y0 - 2.6], [x0 + 9.6, y0 - 1.4], [x0 + 11.4, y0 - 4.6]], C.limeD, 1.5);
        }
      });
      k.circ(L[0] + 3, L[1] - 7.5, 3, C.gold, { sw: 1.2 });
      k.flat(() => k.sMark(L[0] + 3, L[1] - 7.5, 1.9, C.goldD));
    },
  },

  train: {
    name: "Training Grounds",
    region: "kingdom",
    concept: "A fenced sand yard round a big straw training dummy with a lime bullseye; a violet-striped tent with a campfire where a heart floats up (rest heals), a meditator on a violet mat under a floating mana orb, and a weapon rack.",
    size: [280, 260], plate: [98, 98], mass: [70, 62, 40], wall: C.wood,
    css: `.anim-train-rock{transform-box:fill-box;transform-origin:50% 100%;animation:train-rock 3.6s ease-in-out infinite}
@keyframes train-rock{0%,100%{transform:rotate(-2.5deg)}50%{transform:rotate(2.5deg)}}
${hot(".act-train-whack")}{animation:train-whack .9s ease-out infinite}
@keyframes train-whack{0%{transform:rotate(0)}14%{transform:rotate(-16deg)}34%{transform:rotate(9deg)}54%{transform:rotate(-5deg)}74%,100%{transform:rotate(0)}}
${hot(".act-train-pow")}{transform-box:fill-box;transform-origin:50% 50%;animation:train-pow .9s ease-out infinite}
@keyframes train-pow{0%,8%{transform:scale(.3);opacity:0}16%{transform:scale(1.15);opacity:1}40%{transform:scale(1);opacity:1}60%,100%{transform:scale(.8);opacity:0}}
.act-train-pow{opacity:0}`,
    body(k) {
      const yard = "#e2c58c";
      k.flat(() => {
        k.wpoly([[-42, -44, 0], [44, -44, 0], [44, 18, 0], [38, 28, 0], [-36, 28, 0], [-42, 20, 0]], yard, { ns: true });
        for (let i = 0; i < 12; i++) {
          const [sx, sy] = P(k.rnd(-38, 40), k.rnd(-40, 22), 0);
          k.ell(sx, sy, k.rnd(2, 4.5), k.rnd(1, 2), shd(yard, 0.15), { ns: true, op: 0.8 });
        }
      });
      // fence along the back edges
      const fx = -46, fy = -46;
      k.line([P(fx, 12, 9), P(fx, fy, 9), P(46, fy, 9)], C.woodL, 2.2);
      k.line([P(fx, 12, 4.5), P(fx, fy, 4.5), P(46, fy, 4.5)], C.woodL, 2.2);
      for (const [x, y] of [[fx, 12], [fx, -10], [fx, -28], [fx, fy], [-26, fy], [-4, fy], [18, fy]]) k.line([P(x, y, 0), P(x, y, 12)], C.woodD, 2.6);
      k.flag(40, fy, 0, 40, C.lime2, { emblem: C.goldD });
      // the rest tent with a bedroll
      const tf = k.prismY([[15, 0], [41, 0], [28, 21]], -44, -20, mat("#f3dfae", 0.18, 0.24));
      k.flat(() => {
        for (const y of [-40, -32, -24]) k.stroke([P(28, y, 21), P(41, y, 0)], C.roofP, 3);
        for (const u of [19.5, 36.5]) k.fstroke(tf, [[28, 21], [u, 0]], C.roofP, 3);
      });
      k.fpoly(tf, [[22, 0], [34, 0], [28, 13.5]], "#3b2a1e");
      k.flat(() => k.fpoly(tf, [[23.5, 0], [32.5, 0], [32.5, 3], [23.5, 3]], C.roofP, { ns: true }));
      k.flag(28, -20, 21, 9, C.lime2, { pennant: true, w: 10, h: 6 });
      // campfire: heal
      const cf = P(31, -7, 0);
      k.flat(() => {
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          k.ell(cf[0] + Math.cos(a) * 8, cf[1] + Math.sin(a) * 4, 2.6, 1.7, stoneG.l, { sw: 1 });
        }
      });
      k.line([[cf[0] - 6, cf[1] + 1], [cf[0] + 6, cf[1] - 2]], C.woodD, 2.4);
      k.line([[cf[0] - 5, cf[1] - 2], [cf[0] + 5, cf[1] + 1.5]], C.wood, 2.4);
      k.glow(cf[0], cf[1] - 6, 16, 12, C.gold, 0.6);
      k.g("anim-flicker", () => {
        k.path(`M${r1(cf[0] - 5)} ${r1(cf[1] - 1)}Q${r1(cf[0] - 6)} ${r1(cf[1] - 9)} ${r1(cf[0])} ${r1(cf[1] - 16)}Q${r1(cf[0] + 6)} ${r1(cf[1] - 9)} ${r1(cf[0] + 5)} ${r1(cf[1] - 1)}Z`, "#ff8a2a", { sw: 1.4 });
        k.flat(() => k.path(`M${r1(cf[0] - 2.5)} ${r1(cf[1] - 1.5)}Q${r1(cf[0] - 3)} ${r1(cf[1] - 6)} ${r1(cf[0])} ${r1(cf[1] - 10)}Q${r1(cf[0] + 3)} ${r1(cf[1] - 6)} ${r1(cf[0] + 2.5)} ${r1(cf[1] - 1.5)}Z`, C.flameL, { ns: true }));
      }, { st: "transform-origin:50% 100%" });
      k.g("anim-rise", () => {
        const h0 = [cf[0], cf[1] - 30];
        k.path(`M${r1(h0[0])} ${r1(h0[1] + 5)}L${r1(h0[0] - 5)} ${r1(h0[1])}Q${r1(h0[0] - 7)} ${r1(h0[1] - 4)} ${r1(h0[0] - 3.4)} ${r1(h0[1] - 5)}Q${r1(h0[0] - 1)} ${r1(h0[1] - 5.4)} ${r1(h0[0])} ${r1(h0[1] - 3)}Q${r1(h0[0] + 1)} ${r1(h0[1] - 5.4)} ${r1(h0[0] + 3.4)} ${r1(h0[1] - 5)}Q${r1(h0[0] + 7)} ${r1(h0[1] - 4)} ${r1(h0[0] + 5)} ${r1(h0[1])}Z`, C.red, { sw: 1.4 });
      }, { st: "animation-duration:3.2s" });
      // weapon rack
      for (const y of [-8, 10]) k.line([P(-42, y, 0), P(-42, y, 17)], C.woodD, 2.4);
      k.line([P(-42, -10, 15), P(-42, 12, 15)], C.woodD, 2.4);
      [[-5, SILVER, "sword"], [1, C.woodL, "spear"], [7, C.woodL, "axe"]].forEach(([y, col, kind]) => {
        const a = P(-39, y, 0), t = P(-43.5, y, 24);
        k.line([a, t], col, 1.8);
        if (kind === "sword") k.line([P(-40.4, y - 2.5, 7), P(-40.4, y + 2.5, 7)], C.gold, 1.6);
        if (kind === "spear") k.poly([[t[0] - 1.6, t[1] + 1], [t[0] + 1.8, t[1] + 1], [t[0], t[1] - 6]], SILVER, { sw: 1.2 });
        if (kind === "axe") k.path(`M${r1(t[0] - 0.5)} ${r1(t[1] + 1)}Q${r1(t[0] + 7)} ${r1(t[1] - 1)} ${r1(t[0] + 6)} ${r1(t[1] + 8)}Q${r1(t[0] + 3)} ${r1(t[1] + 5)} ${r1(t[0] - 0.2)} ${r1(t[1] + 6)}Z`, SILVER, { sw: 1.2 });
      });
      // the big training dummy
      const b = P(0, -5, 0), straw = mat("#e6c06a", 0.3, 0.38), ds = 1.28;
      const D = (dx, dy) => [r1(b[0] + dx * ds), r1(b[1] + dy * ds)];
      k.line([D(-8, 3), D(8, -3)], C.woodD, 3.4);
      k.line([D(-8, -3), D(8, 3)], C.woodD, 3.4);
      k.g("anim-train-rock act-train-whack", () => {
        k.line([D(0, 0), D(0, -46)], C.woodD, 4.2);
        k.line([D(-15, -34), D(15, -34)], C.woodD, 3.6);
        k.sphere(...D(-15.5, -34), 3.4 * ds, 3.4 * ds, straw, { hi: false });
        k.sphere(...D(15.5, -34), 3.4 * ds, 3.4 * ds, straw, { hi: false });
        k.sphere(...D(0, -26), 10 * ds, 13 * ds, straw);
        k.flat(() => {
          k.stroke([D(-9, -18), D(9, -18)], C.woodD, 1.6);
          k.stroke([D(-9.6, -34), D(9.6, -34)], C.woodD, 1.6);
          k.circ(...D(0.5, -26), 6 * ds, C.red, { sw: 1.2 });
          k.circ(...D(0.5, -26), 4.2 * ds, C.cream, { ns: true });
          k.circ(...D(0.5, -26), 2.7 * ds, C.lime2, { ns: true });
          k.sMark(...D(0.5, -26), 1.6 * ds, INK);
        });
        k.sphere(...D(0, -44), 6.5 * ds, 6.5 * ds, straw, { hi: false });
        k.poly([D(-7, -46), D(7, -46), D(5.5, -53), D(-5.5, -53)], steel.l);
        k.flat(() => {
          k.poly([D(1.5, -46), D(7, -46), D(5.5, -53), D(1.5, -53)], steel.r, { ns: true });
          for (const ex of [-2.6, 2.6]) {
            k.stroke([D(ex - 1.3, -43.5), D(ex + 1.3, -41)], INK, 1.4);
            k.stroke([D(ex + 1.3, -43.5), D(ex - 1.3, -41)], INK, 1.4);
          }
        });
      });
      k.g("act-train-pow", () => {
        star4(k, ...D(-17, -40), 9, C.flameL);
        k.flat(() => {
          star4(k, ...D(-17, -40), 4, "#ffffff", { ns: true });
          k.path(`M${q(D(-31, -54))}Q${q(D(-31, -34))} ${q(D(-19, -28))}`, "none", { sc: "#ffffff", sw: 2.4, op: 0.85 });
        });
      });
      // meditation: a mat, a meditator and the floating mana orb
      k.flat(() => {
        k.wpoly([[4, 26, 0], [20, 26, 0], [20, 38, 0], [4, 38, 0]], C.roofP, { sw: 1.2 });
        k.wpoly([[6, 28, 0], [18, 28, 0], [18, 36, 0], [6, 36, 0]], "none", { sc: C.gold, sw: 1 });
      });
      const m0 = P(12, 32, 0), robe = mat("#5a7fd6", 0.26, 0.36);
      k.ell(m0[0], m0[1] - 2.5, 7.4, 3.2, robe.r);
      k.path(`M${r1(m0[0] - 6)} ${r1(m0[1] - 3)}Q${r1(m0[0] - 4.5)} ${r1(m0[1] - 15)} ${r1(m0[0])} ${r1(m0[1] - 15.5)}Q${r1(m0[0] + 4.5)} ${r1(m0[1] - 15)} ${r1(m0[0] + 6)} ${r1(m0[1] - 3)}Z`, robe.l);
      k.circ(m0[0], m0[1] - 18, 3.6, SKIN);
      k.flat(() => {
        k.path(`M${r1(m0[0] - 4)} ${r1(m0[1] - 17)}Q${r1(m0[0] - 4.5)} ${r1(m0[1] - 23)} ${r1(m0[0])} ${r1(m0[1] - 23)}Q${r1(m0[0] + 4.5)} ${r1(m0[1] - 23)} ${r1(m0[0] + 4)} ${r1(m0[1] - 17)}Q${r1(m0[0])} ${r1(m0[1] - 20)} ${r1(m0[0] - 4)} ${r1(m0[1] - 17)}Z`, robe.r, { sw: 1 });
        k.stroke([[m0[0] - 1.8, m0[1] - 17.6], [m0[0] - 0.6, m0[1] - 17.6]], INK, 0.9);
        k.stroke([[m0[0] + 0.6, m0[1] - 17.6], [m0[0] + 1.8, m0[1] - 17.6]], INK, 0.9);
      });
      k.g("anim-float", () => {
        const o = [m0[0], m0[1] - 31];
        k.glow(o[0], o[1], 11, 11, C.cyan, 0.6);
        k.sphere(o[0], o[1], 4.6, 4.6, mat("#56b8ff", 0.35, 0.4));
        k.flat(() => star4(k, o[0] + 0.6, o[1] + 0.6, 2.2, "#ffffff", { ns: true }));
      }, { st: "animation-duration:3s" });
    },
  },

  quest: {
    name: "Adventurers' Gate",
    region: "kingdom",
    concept: "A castle gate between two violet-spired towers flying lime pennants; their banners show the two kinds of quest ($SEND coin, treasure gem). The portcullis hangs half raised over a lime-lit road with a gold map route; a quest board of posters and an open reward chest stand by the road.",
    size: [280, 320], plate: [100, 84], mass: [76, 34, 90], wall: "#cdb894",
    css: `${hot(".act-quest-lift")}{animation:quest-lift 1.6s ease-in-out infinite alternate}
@keyframes quest-lift{0%,10%{transform:translateY(0)}80%,100%{transform:translateY(-15px)}}`,
    body(k) {
      // the road out of the gate, with a gold route like a map
      k.flat(() => {
        k.wpoly([[-11, 8, 0], [11, 8, 0], [15, 42, 0], [-13, 42, 0]], "#d8c9a2", { ns: true });
        for (let i = 0; i < 4; i++) {
          const [sx, sy] = P(k.rnd(-9, 11), k.rnd(11, 40), 0);
          k.ell(sx, sy, k.rnd(2, 3.4), k.rnd(1, 1.6), "#b9a98a", { ns: true });
        }
        k.stroke([P(0, 10, 0), P(3, 22, 0), P(-2, 31, 0), P(2, 41, 0)], C.goldD, 1.6, { dash: "3 3" });
      });
      const tower = (x, mark) => {
        const t = k.box(x, -14, 0, 22, 26, 58, stoneW);
        bricks(k, t.L, 22, 58, stoneW.lo, 11);
        bricks(k, t.R, 26, 58, shd(stoneW.r, 0.3), 19);
        k.win(t.L, 7, 40, 8, 10, { arch: true });
        k.banner(t.L, 5, 34, 12, 20, C.purple);
        const e = t.L(11, 25);
        if (mark === "coin") k.sendCoin(e[0], e[1], 4.2);
        else gem(k, e[0], e[1], 4.4, C.pink);
        k.box(x - 2, -16, 58, 26, 30, 4, stoneW);
        k.cone(x + 11, -1, 62, 15, 40, roofP, { curve: 0.6, brim: 2, rows: [0.5] });
        k.flag(x + 11, -1, 100, 18, C.lime2, { pennant: true, w: 16 });
      };
      tower(-38, "coin");
      // the gate wall, arch and portcullis
      const g = k.box(-16, -10, 0, 32, 18, 44, stoneW);
      bricks(k, g.L, 32, 44, stoneW.lo, 13)
      const arch = dPoly(archUV(4, 0, 24, 32, 10).map(([u, v]) => g.L(u, v)));
      k.shaded(arch, "#2a2238", () => {
        const far = g.L(16, 10);
        k.glow(far[0], far[1], 22, 20, C.lime2, 0.8);
        k.fpoly(g.L, [[6, 0], [26, 0], [21, 9], [11, 9]], "#c9e07a", { ns: true, op: 0.8 });
        k.g("act-quest-lift", () => {
          for (let u = 7; u < 27; u += 4) k.fstroke(g.L, [[u, 17], [u, 34]], C.iron, 1.8);
          for (const v of [21, 25, 29, 33]) k.fstroke(g.L, [[5, v], [27, v]], C.iron, 1.5);
          for (let u = 7; u < 27; u += 4) k.fpoly(g.L, [[u - 1, 17.4], [u + 1, 17.4], [u, 14.8]], C.iron, { ns: true });
        });
      });
      k.farch(g.L, 2, 0, 28, 35, "none", { sw: 3 });
      // gold plaque with a compass star above the arch
      k.fpoly(g.L, [[11, 36.5], [21, 36.5], [21, 42.5], [11, 42.5]], C.gold, { sw: 1.4 });
      k.flat(() => {
        const c = g.L(16, 39.5);
        star4(k, c[0], c[1], 3.2, C.goldD, { ns: true });
      });
      for (let i = 0; i < 4; i++) k.box(-16 + i * 9, 3, 44, 5, 5, 6, stoneW);
      tower(16, "gem");
      // quest board: a $SEND quest, a gem quest and a map
      for (const y of [25, 4]) k.line([P(45, y, 0), P(45, y, 33)], C.woodD, 2.8);
      const bd = k.box(44, 3, 12, 2, 24, 19, woodL);
      const F = bd.R;
      k.flat(() => {
        const paper = [[1.5, 3.5, 7.5, 14, C.cream], [9, 5, 15, 15.5, "#f6e9b8"], [16.5, 3, 22.5, 13.5, "#efe0b6"]];
        for (const [u0, v0, u1, v1, c] of paper) k.fq(F, u0, v0, u1, v1, c, { sw: 1 });
      });
      { const c = F(4.5, 9.5); k.sendCoin(c[0], c[1], 3.6); }
      { const c = F(12, 10.5); gem(k, c[0], c[1], 3.4, C.pink, { sw: 1.2 }); }
      k.flat(() => {
        k.fstroke(F, [[17.5, 5], [19, 8], [18, 10.5], [21, 12]], C.redD, 1.1, { dash: "1.6 1.4" });
        k.fstroke(F, [[20.4, 11.2], [21.8, 12.8]], C.red, 1.3);
        k.fstroke(F, [[21.8, 11.2], [20.4, 12.8]], C.red, 1.3);
      });
      k.prismX([[1, 31], [29, 31], [15, 37]], 42, 48, wood);
      // the reward chest, open, with $SEND inside
      const cb = k.box(26, 30, 0, 11, 7, 6, wood);
      k.flat(() => k.fq(cb.L, 4.5, 2, 6.5, 5, C.gold, { ns: true }));
      const ct = P(31.5, 33.5, 6);
      k.path(`M${r1(ct[0] - 8)} ${r1(ct[1] + 1)}Q${r1(ct[0] - 4)} ${r1(ct[1] - 5)} ${r1(ct[0] + 1)} ${r1(ct[1] - 4)}Q${r1(ct[0] + 6)} ${r1(ct[1] - 5)} ${r1(ct[0] + 9)} ${r1(ct[1] - 1)}Z`, C.gold, { sw: 1.3 });
      k.prismX([[26, 6], [30, 6], [30, 15], [26, 13]], 26, 37, wood);
      k.g("anim-hop", () => k.sendCoin(ct[0] + 1, ct[1] - 9, 3.8), { st: "animation-duration:2.2s" });
      torch(k, -17, 13, 14);
      torch(k, 17, 13, 14);
    },
  },

  monster: {
    name: "Monster Lair",
    region: "kingdom",
    concept: "A horned rock mound whose cave mouth is a fanged maw, red eyes blinking in the dark and purple smoke puffing out; outside lie bones, a glinting hoard of gold and $SEND, and a luck meter on a post.",
    size: [280, 270], plate: [100, 92], mass: [76, 64, 56], wall: "#6b5f7d",
    body(k) {
      const rk = mat("#6e637f", 0.26, 0.4), moss = mat(C.green, 0.3, 0.4), bone = "#f2ead6";
      const boulder = (cx, cy, rx, ry, m) => {
        const pts = [[-1, 0.15], [-0.95, -0.45], [-0.6, -0.92], [-0.1, -1.05], [0.45, -0.9], [0.88, -0.5], [1, 0.05], [0.7, 0.42], [-0.6, 0.42]].map(([a, b]) => [cx + a * rx, cy + b * ry]);
        k.poly(pts, m.l);
        k.flat(() => {
          k.poly([[cx + 0.05 * rx, cy - 0.45 * ry], [cx + 0.45 * rx, cy - 0.9 * ry], [cx + 0.88 * rx, cy - 0.5 * ry], [cx + rx, cy + 0.05 * ry], [cx + 0.7 * rx, cy + 0.42 * ry], [cx + 0.2 * rx, cy + 0.42 * ry]], m.r, { ns: true });
          k.poly([[cx - 0.95 * rx, cy - 0.45 * ry], [cx - 0.6 * rx, cy - 0.92 * ry], [cx - 0.1 * rx, cy - 1.05 * ry], [cx + 0.45 * rx, cy - 0.9 * ry], [cx + 0.05 * rx, cy - 0.45 * ry], [cx - 0.5 * rx, cy - 0.3 * ry]], m.t, { ns: true });
        });
        k.path(`M${pts.map(q).join("L")}Z`, "none", { nol: true });
      };
      const ox = 6, oy = 0;
      // horns behind the crown of the mound
      const horn = (bx, by, dir) => {
        const tip = [bx + dir * 24, by - 34];
        k.path(`M${r1(bx - 7 * dir)} ${r1(by + 4)}Q${r1(bx - 8 * dir)} ${r1(by - 22)} ${q(tip)}Q${r1(bx + dir * 4)} ${r1(by - 18)} ${r1(bx + 7 * dir)} ${r1(by + 2)}Z`, bone);
        k.flat(() => {
          for (const t of [0.3, 0.55]) k.stroke([[bx - 7 * dir + (tip[0] - bx + 7 * dir) * t * 0.7, by + 4 - 30 * t], [bx + 7 * dir + (tip[0] - bx - 7 * dir) * t * 0.85, by + 2 - 22 * t]], "#c9bc9c", 1.6);
        });
      };
      horn(ox - 24, oy - 78, -1);
      horn(ox + 26, oy - 80, 1);
      boulder(ox - 32, oy - 12, 30, 30, rk);
      boulder(ox + 36, oy - 12, 30, 30, rk);
      boulder(ox + 2, oy - 40, 54, 48, rk);
      k.flat(() => {
        for (const [dx, dy, rx, ry] of [[-12, -84, 20, 7], [22, -78, 13, 5.5], [-40, -42, 11, 4.5], [44, -40, 11, 4.5]]) k.ell(ox + dx, oy + dy, rx, ry, moss.l, { sw: 1.6 });
        for (const [dx, dy] of [[-20, -83], [-5, -86], [24, -77]]) k.ell(ox + dx, oy + dy - 1, 5, 2, moss.hi, { ns: true });
      });
      // the maw: dark mouth, glowing eyes, fangs (the jaws shake on hover)
      const m0 = [ox, oy - 22];
      const mouth = `M${m0[0] - 30} ${m0[1] + 18}Q${m0[0] - 32} ${m0[1] - 26} ${m0[0]} ${m0[1] - 30}Q${m0[0] + 32} ${m0[1] - 26} ${m0[0] + 30} ${m0[1] + 18}Z`;
      k.path(mouth, "#1a0f24");
      k.glow(m0[0], m0[1] - 2, 26, 18, C.vio, 0.5);
      k.g("act-shake", () => {
        k.g("anim-blink", () => {
          for (const s of [-1, 1]) {
            k.glow(m0[0] + s * 9, m0[1] - 6, 9, 6, C.red, 0.9);
            k.ell(m0[0] + s * 9, m0[1] - 6, 4.8, 2.8, C.red, { ns: true });
            k.ell(m0[0] + s * 9 - 1, m0[1] - 6.6, 1.7, 1, "#ffd6d6", { ns: true });
          }
        }, { st: "animation-duration:3.8s" });
        for (let i = 0; i < 6; i++) {
          const x = m0[0] - 24 + i * 9.6, top = m0[1] - 24 + Math.abs(i - 2.5) * 2.4;
          k.poly([[x - 4, top - 2], [x + 4, top - 2], [x, top + (i % 2 ? 9 : 13)]], bone, { sw: 1.4 });
        }
        for (let i = 0; i < 5; i++) {
          const x = m0[0] - 19 + i * 9.5, bot = m0[1] + 17;
          k.poly([[x - 3.6, bot + 1], [x + 3.6, bot + 1], [x, bot - (i % 2 ? 8 : 11)]], bone, { sw: 1.4 });
        }
      });
      k.path(mouth, "none", { nol: true, sw: 2.6 });
      // nostrils above the maw, puffing purple smoke
      for (const [dx, dl] of [[-8, 0], [10, 1.6]]) {
        const n = [m0[0] + dx, m0[1] - 38];
        k.flat(() => k.ell(n[0], n[1], 3.6, 2, "#2a1d36", { sw: 1.2 }));
        k.g("anim-smoke", () => {
          const c = [n[0] + dx * 0.5, n[1] - 9];
          k.circ(c[0] - 3.4, c[1] + 1, 3.4, "#c4b3e0", { sw: 1.3, nol: true });
          k.circ(c[0] + 3.4, c[1] + 1.4, 3, "#c4b3e0", { sw: 1.3, nol: true });
          k.circ(c[0], c[1] - 2, 4.4, lit("#c4b3e0", 0.3), { sw: 1.3, nol: true });
        }, { st: `animation-delay:-${dl}s;animation-duration:3.2s;opacity:.92` });
      }
      k.flat(() => k.glow(ox - 2, oy + 8, 44, 12, "#b98cff", 0.45));
      // the hoard: gold, $SEND and a gem
      const tp = P(44, 2, 0);
      k.path(`M${r1(tp[0] - 16)} ${r1(tp[1] + 2)}Q${r1(tp[0] - 9)} ${r1(tp[1] - 12)} ${r1(tp[0])} ${r1(tp[1] - 11)}Q${r1(tp[0] + 10)} ${r1(tp[1] - 12)} ${r1(tp[0] + 16)} ${r1(tp[1] + 2)}Z`, C.gold, { sw: 1.6 });
      k.flat(() => {
        for (const [dx, dy] of [[-9, -2], [-3, -6], [5, -4], [10, -1], [-1, -1]]) {
          k.ell(tp[0] + dx, tp[1] + dy, 3.2, 1.6, C.goldL, { sw: 0.9 });
        }
      });
      gem(k, tp[0] - 8, tp[1] - 9, 3.4, C.red, { sw: 1.2 });
      k.sendCoin(tp[0] + 4, tp[1] - 12, 4.2);
      k.spark(tp[0] + 12, tp[1] - 16, 4.2, "#ffffff", { cls: "anim-twinkle" });
      // the luck meter
      const lp = P(46, -20, 0);
      k.line([lp, [lp[0], lp[1] - 18]], C.woodD, 2.6);
      k.dial(lp[0], lp[1] - 24, 7, { at: 300, zones: [[C.red, 200, 250], [C.gold, 250, 300], [C.lime2, 300, 340]] });
      // bones and a skull
      const boneAt = (x, y, a) => {
        const p = P(x, y, 0), dx = Math.cos(a) * 7, dy = Math.sin(a) * 3.5;
        k.line([[p[0] - dx, p[1] - dy], [p[0] + dx, p[1] + dy]], bone, 2.4);
        for (const s of [-1, 1]) k.circ(p[0] + s * dx, p[1] + s * dy, 2.1, bone, { sw: 1.4 });
      };
      boneAt(-6, 32, 0.4);
      boneAt(28, 40, -0.5);
      const sk = P(12, 34, 0);
      k.path(`M${sk[0] - 6} ${sk[1] - 2}Q${sk[0] - 7} ${sk[1] - 13} ${sk[0]} ${sk[1] - 13}Q${sk[0] + 7} ${sk[1] - 13} ${sk[0] + 6} ${sk[1] - 2}L${sk[0] + 3} ${sk[1] - 2}L${sk[0] + 3} ${sk[1] + 1}L${sk[0] - 3} ${sk[1] + 1}L${sk[0] - 3} ${sk[1] - 2}Z`, bone, { sw: 1.6 });
      k.flat(() => {
        k.circ(sk[0] - 2.4, sk[1] - 7, 1.7, INK, { ns: true });
        k.circ(sk[0] + 2.4, sk[1] - 7, 1.7, INK, { ns: true });
      });
    },
  },

  arena: {
    name: "The Colosseum",
    region: "kingdom",
    concept: "A round two-tier colosseum of warm stone: inside, two heroes clash over a $SEND wager on a gold pedestal while the crowd fills the far seats; flags ring the rim and a crossed-swords shield hangs over the grand gate.",
    size: [300, 270], plate: [106, 106], mass: [80, 80, 36], wall: "#cdb894",
    css: `.anim-arena-a{animation:arena-a 1.6s ease-in-out infinite}
.anim-arena-b{animation:arena-b 1.6s ease-in-out infinite}
@keyframes arena-a{0%,100%{transform:translate(0,0)}40%{transform:translate(3px,-1.5px)}50%{transform:translate(3.4px,0)}}
@keyframes arena-b{0%,45%,100%{transform:translate(0,0)}85%{transform:translate(-3px,-1.5px)}92%{transform:translate(-3.4px,0)}}
${hot(".act-arena-cheer")}{animation:arena-cheer .45s ease-in-out infinite alternate}
@keyframes arena-cheer{from{transform:translateY(0)}to{transform:translateY(-2.6px)}}`,
    body(k) {
      const r = 41, h = 32, R = r * 1.414, [bx, by] = P(0, 0, 0), ty = by - h;
      const wall = mat("#d4bf98", 0.24, 0.36);
      for (const [a, col] of [[3.45, C.purple], [4.15, C.lime2], [4.85, C.red], [5.55, C.purple]]) {
        k.flag(r * Math.cos(a) * 0.98, r * Math.sin(a) * 0.98, h, 22, col, { w: 14, h: 9, emblem: C.gold });
      }
      k.shaded(ellD(bx, ty, R, R / 2), wall.t, () => {
        k.shaded(ellD(bx, ty + 1, R * 0.86, R * 0.43), "#8d6f58", () => {
          const seats = ["#b39272", "#c9a882", "#b39272", "#c9a882"];
          for (let i = 0; i < 4; i++) {
            const rr = R * (0.86 - i * 0.1);
            k.ell(bx, ty + 5 + i * 5, rr, rr / 2, seats[i], { sw: 1.4 });
          }
          // the crowd on the far seats
          const heads = [C.red, C.gold, C.lime2, C.dia, C.pink, SKIN, "#ffffff", C.vio];
          k.g("act-arena-cheer", () => k.flat(() => {
            for (let i = 0; i < 3; i++) {
              const rr = R * (0.82 - i * 0.1), n = 10 - i * 2;
              for (let j = 0; j < n; j++) {
                const th = Math.PI + 0.3 + ((Math.PI - 0.6) * (j + 0.5 * (i % 2))) / (n - 0.5);
                k.circ(bx + rr * Math.cos(th), ty + 3 + i * 5 + (rr / 2) * Math.sin(th), 1.9, heads[(i * 3 + j * 5) % heads.length], { sw: 0.8 });
              }
            }
          }));
          k.ell(bx, ty + 26, R * 0.44, R * 0.22, "#ecd3a0", { sw: 1.6 });
          k.ell(bx - 4, ty + 26, R * 0.12, R * 0.06, shd("#ecd3a0", 0.15), { ns: true });
        });
      });
      const body = `M${r1(bx - R)} ${r1(ty)}L${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}L${r1(bx + R)} ${r1(ty)}A${r1(R)} ${r1(R / 2)} 0 0 1 ${r1(bx - R)} ${r1(ty)}Z`;
      const S = (th, z) => [bx + R * Math.cos(th), by + (R / 2) * Math.sin(th) - z];
      k.shaded(body, wall.l, () => {
        k.poly([[bx + R * 0.5, ty - R], [bx + R * 1.3, ty - R], [bx + R * 1.3, by + R], [bx + R * 0.5, by + R]], wall.r, { ns: true });
        k.path(`M${r1(bx - R)} ${r1(by - 17)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by - 17)}`, "none", { sc: wall.lo, sw: 2.4 });
        for (const [z0, z1, n] of [[3, 15, 9], [19.5, 29, 11]]) {
          for (let i = 0; i < n; i++) {
            const th = 0.18 + ((Math.PI - 0.36) * (i + 0.5)) / n, d = 0.085;
            if (z0 < 5 && Math.abs(th - Math.PI * 0.62) < 0.12) continue;
            const pts = [S(th - d, z0), S(th + d, z0)];
            for (let j = 0; j <= 6; j++) {
              const f = (j / 6) * Math.PI;
              pts.push(S(th + d * Math.cos(f), z1 - 3.5 + 3.5 * Math.sin(f)));
            }
            k.poly(pts, Math.cos(th) > 0.35 ? "#3a2a35" : "#4a3540", { sw: 1.3 });
          }
        }
      });
      // grand gate with a crossed-swords shield above
      const th = Math.PI * 0.62, d = 0.15;
      const gp = [S(th - d, 0), S(th + d, 0)];
      for (let j = 0; j <= 8; j++) {
        const f = (j / 8) * Math.PI;
        gp.push(S(th + d * Math.cos(f), 14 + 5 * Math.sin(f)));
      }
      k.poly(gp, "#2a1d2c");
      const gc = S(th, 8);
      k.glow(gc[0], gc[1], 14, 10, C.gold, 0.55, { cls: "anim-glow" });
      k.flat(() => { for (let i = -2; i <= 2; i++) k.stroke([S(th + i * 0.05, 0.5), S(th + i * 0.05, 15)], C.iron, 1.3); });
      const sc = S(th, 25);
      shield(k, (u, v) => [sc[0] + u, sc[1] - v], 0, 0, 5.6, C.red);
      for (let i = 0; i < 13; i++) {
        const t = 0.1 + ((Math.PI - 0.2) * i) / 12, p = S(t, h);
        k.poly([[p[0] - 3, p[1]], [p[0] + 3, p[1]], [p[0] + 3, p[1] - 4], [p[0] - 3, p[1] - 4]], wall.t, { sw: 1.4 });
      }
      // the wager on its pedestal, and the two fighters trading blows
      const fl = [bx, ty + 23];
      k.poly([[fl[0] - 2.6, fl[1]], [fl[0] + 2.6, fl[1]], [fl[0] + 2, fl[1] - 6], [fl[0] - 2, fl[1] - 6]], C.gold, { sw: 1.2 });
      k.sendCoin(fl[0], fl[1] - 11, 4.6, { sw: 1.3 });
      k.g("anim-arena-a", () => heroFig(k, fl[0] - 13, fl[1] + 1, 0.6, { tunic: C.red, cape: C.gold, flat: true }));
      k.g("anim-arena-b", () => heroFig(k, fl[0] + 13, fl[1] + 0.5, 0.6, { dir: -1, tunic: C.roofB, cape: C.purple, shield: C.dia, flat: true }));
    },
  },

  treasure: {
    name: "Treasure Vault",
    region: "kingdom",
    concept: "A vault built as a giant iron-banded treasure chest with a round gold vault wheel for a lock; the lid stands ajar over a heap of gold, $SEND and gems. At its side, the trade-up altar: three small shards stream into one glowing orb.",
    size: [280, 280], plate: [98, 88], mass: [66, 46, 60], wall: C.wood,
    css: `${hot(".act-treasure-lid")}{transform-box:fill-box;transform-origin:85% 0%;animation:treasure-lid 1.2s ease-in-out infinite alternate}
@keyframes treasure-lid{from{transform:translateY(0) rotate(0)}to{transform:translateY(-6px) rotate(3deg)}}`,
    body(k) {
      const plank = mat("#a8693a", 0.26, 0.36);
      const b = k.box(-32, -22, 0, 64, 44, 30, plank);
      k.flat(() => {
        for (const v of [7.5, 15, 22.5]) {
          k.fstroke(b.L, [[1, v], [63, v]], plank.lo, 1.4);
          k.fstroke(b.R, [[1, v], [43, v]], shd(plank.r, 0.35), 1.4);
        }
      });
      for (const u of [0, 59]) k.fq(b.L, u, 0, u + 5, 30, gold.l);
      for (const u of [0, 39]) k.fq(b.R, u, 0, u + 5, 30, gold.r);
      k.flat(() => { for (const u of [2.5, 61.5]) for (const v of [4, 15, 26]) k.fcirc(b.L, u, v, 0.9, C.goldD, { ns: true }, 6); });
      // the round vault wheel for a lock
      k.fcirc(b.L, 32, 14.5, 10, C.gold, {}, 22);
      k.flat(() => {
        k.fcirc(b.L, 32, 14.5, 8, C.goldD, { ns: true }, 20);
        k.fcirc(b.L, 32, 14.5, 6.6, gold.t, { ns: true }, 20);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI + 0.4;
          k.fstroke(b.L, [[32 - Math.cos(a) * 6.4, 14.5 - Math.sin(a) * 6.4], [32 + Math.cos(a) * 6.4, 14.5 + Math.sin(a) * 6.4]], C.iron, 1.6);
        }
        k.fcirc(b.L, 32, 14.5, 1.8, C.iron, { ns: true }, 10);
      });
      k.door(b.R, 16, 12, 20, { frame: C.gold, lit: true });
      // the hoard under the lid
      const top = P(0, 0, 30);
      k.glow(top[0], top[1] + 4, 50, 24, C.gold, 0.7);
      k.flat(() => k.wpoly([[-31, -21, 30], [31, -21, 30], [31, 21, 30], [-31, 21, 30]], "#3d2414", { ns: true }));
      const fe = (x) => P(x, 21, 30);
      k.path(`M${r1(fe(-30)[0])} ${r1(fe(-30)[1])}Q${r1(fe(-10)[0])} ${r1(fe(-10)[1] - 16)} ${r1(fe(4)[0])} ${r1(fe(4)[1] - 12)}Q${r1(fe(22)[0])} ${r1(fe(22)[1] - 18)} ${r1(fe(31)[0])} ${r1(fe(31)[1])}Z`, C.gold);
      k.flat(() => {
        for (let i = 0; i < 8; i++) {
          const p = fe(-26 + i * 7.4);
          k.ell(p[0] + k.rnd(-2, 2), p[1] - k.rnd(3, 9), 3.2, 1.7, i % 3 ? C.goldL : C.goldD, { sw: 0.9 });
        }
      });
      for (const x of [-16, 14]) { const p = fe(x); k.sendCoin(p[0], p[1] - 10, 3.8); }
      { const p = fe(-2); gem(k, p[0], p[1] - 13, 3.6, C.red, { sw: 1.2 }); }
      { const p = fe(24); gem(k, p[0], p[1] - 9, 3.2, C.dia, { sw: 1.2 }); }
      // the lid, ajar (it lifts on hover)
      k.g("act-treasure-lid", () => {
        const hinge = [-22, 30], ang = 0.26;
        const rot = ([y, z]) => {
          const dy = y - hinge[0], dz = z - hinge[1];
          return [hinge[0] + dy * Math.cos(ang) - dz * Math.sin(ang), hinge[1] + dy * Math.sin(ang) + dz * Math.cos(ang)];
        };
        const prof = [];
        for (let i = 0; i <= 12; i++) {
          const t = Math.PI - (i / 12) * Math.PI;
          prof.push(rot([22.5 * Math.cos(t), 30 + 19 * Math.sin(t)]));
        }
        k.prismX(prof, -33, 33, plank, { front: plank.r });
        k.flat(() => {
          for (const f of [0.3, 0.55, 0.78]) {
            const i = Math.round(f * 12);
            k.stroke([P(-31, prof[i][0], prof[i][1]), P(29, prof[i][0], prof[i][1])], plank.lo, 1.4);
          }
        });
        for (const x of [-33, 29]) k.prismX(prof, x, x + 4, gold, { front: gold.r });
        const lp = P(0, prof[11][0], prof[11][1]);
        k.poly([[lp[0] - 3.6, lp[1] - 2], [lp[0] + 3.6, lp[1] - 2], [lp[0] + 3.6, lp[1] + 4], [lp[0], lp[1] + 6.4], [lp[0] - 3.6, lp[1] + 4]], C.gold, { sw: 1.4 });
      });
      // treasure rising out of the chest (hover)
      k.g("act-show act-rise", () => {
        k.ethGem(top[0] - 6, top[1] - 6, 6);
        k.sendCoin(top[0] + 8, top[1] - 2, 4);
      });
      for (const [dx, dy, s, c] of [[-34, -4, 5, "#ffffff"], [30, -10, 4, C.goldL], [-12, -24, 4.2, C.lime2]]) k.spark(top[0] + dx, top[1] + dy, s, c, { cls: "anim-twinkle" });
      // spilled coins
      k.flat(() => {
        for (const [x, y] of [[-20, 30], [-12, 34], [6, 36], [-20, 39], [20, 33]]) {
          const p = P(x, y, 0);
          k.ell(p[0], p[1] - 1, 4, 2.2, C.gold, { sw: 1.2 });
          k.ell(p[0] - 0.8, p[1] - 1.6, 1.8, 0.8, C.goldL, { ns: true });
        }
      });
      { const p = P(-4, 38, 0); k.sendCoin(p[0], p[1] - 3, 3.6); }
      // the trade-up altar: three shards feed one orb
      const A = [42, -8];
      k.cyl(A[0], A[1], 0, 4.4, 12, stoneG, { bands: [0.15, 0.85] });
      k.slab(A[0], A[1], 12, 7.5, 2.5, stoneG);
      const at = P(A[0], A[1], 14.5), orb = [at[0], at[1] - 20];
      const shards = [[-8, 0, C.red], [0, 4, C.lime2], [8, 0, C.dia]];
      k.g("anim-flow", () => k.flat(() => {
        for (const [dx, dy] of shards) k.stroke([[at[0] + dx, at[1] + dy - 3], [orb[0] + dx * 0.3, orb[1] + 3]], C.lime2, 1.6, { dash: "2 3" });
      }));
      for (const [dx, dy, c] of shards) gem(k, at[0] + dx, at[1] + dy - 2.5, 2.6, c, { sw: 1.1 });
      k.glow(orb[0], orb[1], 11, 11, C.vio, 0.6);
      k.g("anim-pulse", () => {
        k.sphere(orb[0], orb[1], 5.4, 5.4, mat("#b98cff", 0.35, 0.4));
        k.flat(() => star4(k, orb[0] + 0.8, orb[1] + 0.8, 2.4, "#ffffff", { ns: true }));
      });
    },
  },

  equip: {
    name: "The Armory",
    region: "kingdom",
    concept: "A stone armory whose roof is a giant knight's helmet with a lime plume; its side wall is a rack of the seven gear slots, and out front an armor stand wears breastplate, shield and sword, waiting for the helmet on the stool beside it.",
    size: [260, 310], plate: [92, 92], mass: [62, 56, 84], wall: "#a9a3bb",
    css: `.act-equip-don{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-equip-don")}{animation:equip-don 1.7s cubic-bezier(.3,0,.3,1) infinite alternate}
@keyframes equip-don{0%,8%{transform:translate(0,0)}50%{transform:translate(-7px,-46px)}78%,100%{transform:translate(-12px,-35px)}}`,
    body(k) {
      const b = k.box(-30, -28, 0, 60, 56, 30, stoneG);
      bricks(k, b.L, 60, 30, stoneG.lo, 7.5);
      bricks(k, b.R, 56, 30, shd(stoneG.r, 0.3), 7.5);
      k.door(b.L, 20, 14, 20, { lit: true });
      k.win(b.L, 6, 10, 8, 11, { arch: true });
      // the seven gear slots on the side wall
      const F = b.R;
      k.fq(F, 7, 4.5, 49, 27, C.woodD, { sw: 1.6 });
      const slot = (u, v, icon) => {
        k.fq(F, u, v, u + 8.4, v + 8.4, "#2b2f3c", { sw: 1 });
        const c = F(u + 4.2, v + 4.2);
        k.flat(() => icon(c[0], c[1]));
      };
      const icons = [
        (x, y) => k.path(`M${x - 3} ${y + 2}Q${x - 3} ${y - 3.4} ${x} ${y - 3.4}Q${x + 3} ${y - 3.4} ${x + 3} ${y + 2}Z`, "#c9d2e4", { sw: 0.8 }),
        (x, y) => k.poly([[x - 3, y - 3], [x + 3, y - 3], [x + 2.4, y + 2], [x, y + 3.4], [x - 2.4, y + 2]], "#c9d2e4", { sw: 0.8 }),
        (x, y) => { k.stroke([[x - 2.4, y + 3], [x + 2.4, y - 3.4]], SILVER, 1.6); k.stroke([[x - 2.6, y + 0.4], [x - 0.2, y + 2.6]], C.gold, 1.4); },
        (x, y) => k.poly([[x - 3, y - 3], [x + 3, y - 3], [x + 3, y + 0.5], [x, y + 3.4], [x - 3, y + 0.5]], C.lime2, { sw: 0.8 }),
        (x, y) => k.poly([[x - 2, y - 3.4], [x + 0.6, y - 3.4], [x + 0.6, y + 0.6], [x + 3, y + 1.2], [x + 3, y + 3], [x - 2, y + 3]], C.wood, { sw: 0.8 }),
        (x, y) => { k.circ(x, y + 0.6, 2.4, "none", { sc: C.gold, sw: 1.4 }); k.circ(x, y - 2, 1.2, C.dia, { sw: 0.6 }); },
        (x, y) => { k.path(`M${x - 2.6} ${y - 3}Q${x} ${y + 1} ${x + 2.6} ${y - 3}`, "none", { sc: C.gold, sw: 1 }); k.ethGem(x, y + 1.4, 2.2); },
      ];
      [[9, 16.5], [18.6, 16.5], [28.2, 16.5], [37.8, 16.5], [13.8, 6.6], [23.4, 6.6], [33, 6.6]].forEach(([u, v], i) => slot(u, v, icons[i]));
      k.box(-32, -30, 30, 64, 60, 5, stoneG);
      k.flag(26, -26, 35, 22, C.red, { pennant: true, w: 15 });
      // the helmet roof, with a lime plume
      const z = 35, R = 27 * 1.414, hh = 50, [bx, by] = P(0, 0, z);
      const plume = mat(C.lime2, 0.3, 0.36);
      k.g("anim-sway", () => {
        k.path(`M${bx - 4} ${by - hh + 2}Q${bx - 10} ${by - hh - 34} ${bx + 26} ${by - hh - 30}Q${bx + 48} ${by - hh - 24} ${bx + 50} ${by - hh + 6}Q${bx + 34} ${by - hh - 12} ${bx + 8} ${by - hh + 4}Z`, plume.l);
        k.flat(() => {
          k.path(`M${bx + 10} ${by - hh - 6}Q${bx + 34} ${by - hh - 18} ${bx + 48} ${by - hh + 4}Q${bx + 32} ${by - hh - 10} ${bx + 10} ${by - hh - 6}Z`, plume.r, { ns: true });
          k.path(`M${bx + 2} ${by - hh - 14}Q${bx + 24} ${by - hh - 27} ${bx + 42} ${by - hh - 12}`, "none", { sc: plume.hi, sw: 2.4 });
        });
      }, { st: "transform-origin:10% 100%" });
      k.dome(0, 0, z, 27, hh, steel, { ribs: 0 });
      k.flat(() => {
        k.path(`M${bx - 2} ${by + R / 2 - 1}Q${bx - 6} ${by - hh * 0.5} ${bx - 1} ${by - hh}`, "none", { sc: C.gold, sw: 4 });
        const vy = by - hh * 0.38;
        k.path(`M${r1(bx - R * 0.93)} ${r1(vy - 4)}Q${r1(bx)} ${r1(vy + 16)} ${r1(bx + R * 0.93)} ${r1(vy - 4)}L${r1(bx + R * 0.95)} ${r1(vy + 5)}Q${r1(bx)} ${r1(vy + 26)} ${r1(bx - R * 0.95)} ${r1(vy + 5)}Z`, "#2b2f3c", { sw: 1.6 });
        for (let i = 0; i < 7; i++) {
          const t = -0.75 + (i / 6) * 1.5, x = bx + R * 0.8 * t, yy = vy + 10 - Math.abs(t) * 5;
          k.stroke([[x, yy + 14 - Math.abs(t) * 3], [x, yy + 20 - Math.abs(t) * 3]], "#3a4050", 2.2);
        }
        k.path(`M${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}`, "none", { sc: C.gold, sw: 3.4 });
      });
      // the armour stand
      const S = P(25, 36, 0);
      k.slab(25, 36, 0, 5.5, 2, wood);
      k.line([[S[0], S[1] - 2], [S[0], S[1] - 39]], C.woodD, 3);
      k.line([[S[0] - 10, S[1] - 31], [S[0] + 10, S[1] - 31]], C.woodD, 2.6);
      k.circ(S[0], S[1] - 39.5, 1.8, C.woodD, { sw: 1.2 });
      // sword, point down, leaning on its right
      k.line([[S[0] + 12, S[1] - 1], [S[0] + 12, S[1] - 22]], SILVER, 2);
      k.line([[S[0] + 9, S[1] - 22], [S[0] + 15, S[1] - 22]], C.gold, 2);
      k.line([[S[0] + 12, S[1] - 23], [S[0] + 12, S[1] - 28]], C.woodD, 2);
      // breastplate, pauldrons, tassets
      k.path(`M${S[0] - 8} ${S[1] - 32}L${S[0] + 8} ${S[1] - 32}L${S[0] + 7} ${S[1] - 21}Q${S[0]} ${S[1] - 15} ${S[0] - 7} ${S[1] - 21}Z`, steel.l);
      k.flat(() => {
        k.path(`M${S[0] + 1} ${S[1] - 32}L${S[0] + 8} ${S[1] - 32}L${S[0] + 7} ${S[1] - 21}Q${S[0] + 4} ${S[1] - 17.6} ${S[0] + 1} ${S[1] - 17.2}Z`, steel.r, { ns: true });
        k.stroke([[S[0] - 6, S[1] - 31], [S[0], S[1] - 28.5], [S[0] + 6, S[1] - 31]], C.gold, 1.4);
      });
      k.poly([[S[0] - 6, S[1] - 18], [S[0] + 6, S[1] - 18], [S[0] + 7.5, S[1] - 11], [S[0] - 7.5, S[1] - 11]], steel.r);
      for (const s of [-1, 1]) k.ell(S[0] + s * 8.6, S[1] - 31.5, 4.2, 3, steel.t);
      // shield on its left arm, lime with the S
      const sh = [S[0] - 14, S[1] - 22];
      k.poly([[sh[0] - 6, sh[1] - 7], [sh[0] + 6, sh[1] - 7], [sh[0] + 6, sh[1] + 1], [sh[0], sh[1] + 8], [sh[0] - 6, sh[1] + 1]], C.gold);
      k.flat(() => {
        k.poly([[sh[0] - 4.6, sh[1] - 5.6], [sh[0] + 4.6, sh[1] - 5.6], [sh[0] + 4.6, sh[1] + 0.6], [sh[0], sh[1] + 6.2], [sh[0] - 4.6, sh[1] + 0.6]], C.lime2, { ns: true });
        k.sMark(sh[0], sh[1] - 0.6, 3.2, INK);
      });
      // boots at its foot
      for (const s of [-1, 1]) k.path(`M${S[0] + s * 4 - 2} ${S[1] - 9}L${S[0] + s * 4 + 1.6} ${S[1] - 9}L${S[0] + s * 4 + 1.6} ${S[1] - 4.5}L${S[0] + s * 4 + 4.4} ${S[1] - 3.6}L${S[0] + s * 4 + 4.4} ${S[1] - 1.6}L${S[0] + s * 4 - 2} ${S[1] - 1.6}Z`, C.wood, { sw: 1.3 });
      // the stool and the helmet that hops onto the stand (hover)
      k.box(31.5, 31.5, 0, 6, 6, 7, wood);
      const hp = P(34.5, 34.5, 7);
      k.g("act-equip-don", () => {
        const [x, y] = hp;
        k.path(`M${x - 5.4} ${y}Q${x - 5.6} ${y - 9} ${x} ${y - 9.2}Q${x + 5.6} ${y - 9} ${x + 5.4} ${y}Z`, steel.l);
        k.flat(() => {
          k.path(`M${x + 1} ${y - 9}Q${x + 5.6} ${y - 9} ${x + 5.4} ${y}L${x + 1} ${y}Z`, steel.r, { ns: true });
          k.stroke([[x - 4, y - 4], [x + 4.4, y - 4]], "#2b2f3c", 1.6);
        });
        k.path(`M${x - 1} ${y - 9}Q${x + 2} ${y - 16} ${x + 8} ${y - 13}Q${x + 4} ${y - 11} ${x + 2} ${y - 8}Z`, C.lime2, { sw: 1.3 });
      });
    },
  },

  shop: {
    name: "General Store",
    region: "kingdom",
    concept: "A timber-framed shop crowned by a giant bottle of bubbling lime potion with a gold $SEND price tag tied round its neck; under a lime-striped awning, a counter of potions, a side shelf of bottles, and crates and a barrel of swords out front.",
    size: [260, 280], plate: [92, 88], mass: [52, 46, 70], wall: C.plaster,
    body(k) {
      const X0 = -22, Y0 = -32, W = 48, D = 44, H = 36, Y1 = Y0 + D;
      const b = k.box(X0, Y0, 0, W, D, H, plaster);
      timber(k, b.L, W, H, [0, 31, W]);
      timber(k, b.R, D, H, [0, D]);
      // shop counter window full of potions
      k.fq(b.L, 3, 5, 28, 21, "#3b2a1e");
      k.flat(() => {
        k.fq(b.L, 4, 10.6, 27, 11.6, C.woodL, { ns: true });
        k.fq(b.L, 4, 17, 27, 18, C.woodL, { ns: true });
        k.glow(...b.L(15.5, 13), 18, 10, C.gold, 0.45);
      });
      [[6.5, "#ff4f6d"], [11, "#56b8ff"], [15.5, C.lime2], [20, C.vio], [24.5, C.gold]].forEach(([u, c]) => {
        const p = b.L(u, 11.6);
        potion(k, p[0], p[1], 0.8, c, { sw: 0.9 });
      });
      k.fq(b.L, 2, 3, 29, 5.4, C.woodL);
      // the door (it opens on hover)
      k.fq(b.L, 32, 0, 43.5, 22.5, C.woodD);
      k.flat(() => {
        const c = b.L(37.8, 7);
        k.glow(c[0], c[1], 9, 12, C.gold, 0.8);
      });
      k.g("act-open", () => {
        k.fq(b.L, 33.1, 0, 42.5, 21.4, C.wood, { sw: 1.4 });
        k.flat(() => {
          k.fstroke(b.L, [[36.2, 0.6], [36.2, 20.8]], C.woodD, 1.1);
          k.fstroke(b.L, [[39.4, 0.6], [39.4, 20.8]], C.woodD, 1.1);
          k.fcirc(b.L, 40.9, 8.5, 0.9, C.gold, { ns: true }, 6);
        });
      });
      // side shelf of bottles on the right wall
      const F = b.R;
      for (const v of [10, 21]) k.fq(F, 6, v - 1.4, 38, v, C.woodD, { sw: 1.2 });
      [[9.5, 10, C.red], [17.5, 10, C.lime2], [25.5, 10, "#56b8ff"], [33.5, 10, C.gold], [13.5, 21, C.vio], [21.5, 21, "#ff4f6d"], [29.5, 21, C.lime2]].forEach(([u, v, c]) => {
        const p = F(u, v);
        potion(k, p[0], p[1], 0.85, c, { sw: 1 });
      });
      // roof and the giant potion sign: lime brew, a gold price tag round its neck
      const hp = k.hip(X0, Y0, H, W, D, 14, roofT, { ov: 4 });
      const fc = [hp.apex[0], hp.apex[1] - 16], glass = "#e6f6ff", brew = mat(C.lime2, 0.3, 0.36);
      k.poly([[fc[0] - 5.2, fc[1] - 12], [fc[0] + 5.2, fc[1] - 12], [fc[0] + 5.2, fc[1] - 26], [fc[0] - 5.2, fc[1] - 26]], glass);
      k.shaded(ellD(fc[0], fc[1], 19, 17.5), glass, () => {
        k.path(`M${r1(fc[0] - 21)} ${r1(fc[1] - 3)}Q${r1(fc[0] - 6)} ${r1(fc[1] + 2)} ${r1(fc[0] + 4)} ${r1(fc[1] - 3)}Q${r1(fc[0] + 13)} ${r1(fc[1] - 7)} ${r1(fc[0] + 21)} ${r1(fc[1] - 4)}L${r1(fc[0] + 21)} ${r1(fc[1] + 20)}L${r1(fc[0] - 21)} ${r1(fc[1] + 20)}Z`, brew.l, { ns: true });
        k.ell(fc[0] + 12, fc[1] + 6, 11, 15, brew.r, { ns: true });
        k.path(`M${r1(fc[0] - 18)} ${r1(fc[1] - 2.4)}Q${r1(fc[0] - 6)} ${r1(fc[1] + 2.4)} ${r1(fc[0] + 4)} ${r1(fc[1] - 2.4)}Q${r1(fc[0] + 12)} ${r1(fc[1] - 6)} ${r1(fc[0] + 18)} ${r1(fc[1] - 3.6)}`, "none", { sc: brew.hi, sw: 2 });
        k.ell(fc[0] - 8.5, fc[1] - 7.5, 3.8, 5.4, "#ffffff", { ns: true, op: 0.85 });
        k.circ(fc[0] - 4, fc[1] + 7, 2, brew.hi, { ns: true });
        k.circ(fc[0] + 3, fc[1] + 11, 1.4, brew.hi, { ns: true });
      });
      k.poly([[fc[0] - 6.8, fc[1] - 26], [fc[0] + 6.8, fc[1] - 26], [fc[0] + 6.8, fc[1] - 29.2], [fc[0] - 6.8, fc[1] - 29.2]], glass, { sw: 1.4 });
      k.poly([[fc[0] - 4.6, fc[1] - 29.2], [fc[0] + 4.6, fc[1] - 29.2], [fc[0] + 5.8, fc[1] - 37], [fc[0] - 5.8, fc[1] - 37]], C.woodL);
      k.flat(() => k.poly([[fc[0] + 1, fc[1] - 29.2], [fc[0] + 4.6, fc[1] - 29.2], [fc[0] + 5.8, fc[1] - 37], [fc[0] + 1.2, fc[1] - 37]], C.wood, { ns: true }));
      for (const [dx, dl] of [[-2.5, 0], [3, 1.3]]) {
        k.g("anim-rise", () => k.circ(fc[0] + dx, fc[1] - 41, 2.2, lit(C.lime2, 0.45), { sw: 1.1 }), { st: `animation-delay:-${dl}s;animation-duration:2.6s` });
      }
      k.flat(() => k.stroke([[fc[0] + 5, fc[1] - 20], [fc[0] + 15, fc[1] - 16]], INK, 1.3));
      k.g("anim-swing", () => priceTag(k, fc[0] + 15, fc[1] - 16.5, 1.15, C.gold, (x, y) => k.sendCoin(x, y - 0.5, 4.2)), { st: "animation-duration:3s" });
      // striped awning over the counter
      const n = 8, u0 = 1, u1 = 30;
      for (let i = 0; i < n; i++) {
        const ua = u0 + ((u1 - u0) * i) / n, ub = u0 + ((u1 - u0) * (i + 1)) / n;
        k.poly([P(X0 + ua, Y1, 32), P(X0 + ub, Y1, 32), P(X0 + ub, Y1 + 8, 27), P(X0 + ua, Y1 + 8, 27)], i % 2 ? C.cream : C.lime2, { sw: 1.4 });
      }
      for (let i = 0; i < n; i++) {
        const ua = u0 + ((u1 - u0) * i) / n, ub = u0 + ((u1 - u0) * (i + 1)) / n;
        const a = P(X0 + ua, Y1 + 8, 27), c = P(X0 + ub, Y1 + 8, 27);
        k.path(`M${r1(a[0])} ${r1(a[1])}Q${r1((a[0] + c[0]) / 2)} ${r1((a[1] + c[1]) / 2 + 4.6)} ${r1(c[0])} ${r1(c[1])}Z`, i % 2 ? C.cream : C.lime2, { sw: 1.4 });
      }
      // goods out front: a crate stack, a barrel of swords
      k.crate(-15, 25, 0, 10);
      k.crate(-14, 25, 10, 8, mat("#c98a52"));
      k.barrel(42, 26, 0, 1.1);
      const bt = P(42, 26, 13.2);
      for (const [dx, tilt] of [[-2.4, -2], [1, 1], [3.2, 3]]) k.line([[bt[0] + dx, bt[1]], [bt[0] + dx + tilt, bt[1] - 12]], SILVER, 1.6);
      k.flat(() => { for (const [dx, tilt] of [[-2.4, -2], [1, 1], [3.2, 3]]) k.stroke([[bt[0] + dx + tilt * 0.1 - 2, bt[1] - 2], [bt[0] + dx + tilt * 0.1 + 2, bt[1] - 2]], C.gold, 1.6); });
    },
  },

  craft: {
    name: "The Blacksmith",
    region: "kingdom",
    concept: "A stone smithy with a tall smoking chimney and a glowing furnace; out front the smith hammers a glowing blade on the anvil in a shower of sparks, beside a cauldron of bubbling lime brew and a lectern with the open recipe book.",
    size: [270, 330], plate: [94, 88], mass: [64, 50, 104], wall: "#cdb894",
    css: `.anim-craft-hammer{transform-box:fill-box;transform-origin:50% 50%;animation:craft-hammer 1.5s cubic-bezier(.5,0,.6,1) infinite}
@keyframes craft-hammer{0%,40%{transform:rotate(0)}52%{transform:rotate(-66deg)}58%{transform:rotate(-60deg)}100%{transform:rotate(0)}}
${hot(".act-craft-hammer")}{animation-duration:.6s}
.act-craft-burst{opacity:0}
${hot(".act-craft-burst")}{transform-box:fill-box;transform-origin:50% 100%;animation:craft-burst .6s ease-out infinite}
@keyframes craft-burst{0%,45%{transform:scale(.3);opacity:0}55%{opacity:1}100%{transform:scale(1.3);opacity:0}}`,
    body(k) {
      // chimney (back-left)
      const ch = k.box(-34, -42, 0, 16, 16, 88, stoneW);
      bricks(k, ch.L, 16, 88, stoneW.lo, 8);
      bricks(k, ch.R, 16, 88, shd(stoneW.r, 0.3), 8);
      k.box(-36, -44, 88, 20, 20, 5, stoneW);
      const ct = P(-26, -34, 93);
      k.flat(() => k.ell(ct[0], ct[1], 10, 5, "#3a2a22", { ns: true }));
      k.smoke(ct[0], ct[1] - 8, { color: "#b9b2c8", s: 1.25 });
      // the smithy
      const b = k.box(-20, -38, 0, 38, 36, 30, stoneW);
      bricks(k, b.L, 38, 30, stoneW.lo, 7.5);
      bricks(k, b.R, 36, 30, shd(stoneW.r, 0.3), 7.5);
      k.gableX(-20, -38, 30, 38, 36, 18, slateRoof, stoneW, { ov: 5 });
      k.win(b.R, 14, 12, 9, 9, { glass: "#ffb35a" });
      // furnace mouth
      const fm = b.L(11, 8);
      k.glow(fm[0], fm[1], 22, 17, C.flame, 0.85, { cls: "anim-glow" });
      k.farch(b.L, 3.5, 0, 15, 17, "#ff9a3a");
      k.flat(() => {
        k.farch(b.L, 5, 0, 12, 12, C.gold, { ns: true });
        k.farch(b.L, 7.5, 0, 7, 7, "#fff0b0", { ns: true });
      });
      // hanging sign: hammer over anvil
      const sp = P(18, -2, 27);
      k.line([sp, [sp[0] + 12, sp[1] - 6]], C.iron, 2);
      k.line([[sp[0] + 10, sp[1] - 5], [sp[0] + 10, sp[1] + 1]], C.iron, 1, { noink: true });
      k.poly([[sp[0] + 1, sp[1] + 1], [sp[0] + 19, sp[1] - 3], [sp[0] + 19, sp[1] + 11], [sp[0] + 1, sp[1] + 15]], C.woodL);
      k.flat(() => {
        k.path(`M${sp[0] + 4} ${sp[1] + 11}L${sp[0] + 16} ${sp[1] + 8}L${sp[0] + 14} ${sp[1] + 5}L${sp[0] + 6} ${sp[1] + 7}Z`, INK, { ns: true });
        k.stroke([[sp[0] + 8, sp[1] + 5], [sp[0] + 13, sp[1] - 0.5]], INK, 1.4);
        k.poly([[sp[0] + 11, sp[1] - 1.5], [sp[0] + 15.5, sp[1] - 2.6], [sp[0] + 16, sp[1] + 0.4], [sp[0] + 11.6, sp[1] + 1.5]], INK, { ns: true });
      });
      // the anvil on its stump, with a glowing blade
      k.cyl(0, 18, 0, 7.5, 7, wood, { cap: woodL.t });
      const an = mat("#4a4f5e", 0.3, 0.32);
      k.prismY([[-7, 0], [7, 0], [4, 3], [3, 6], [8, 8], [9, 11, mat("#8e98b2")], [-6, 11], [-12, 10], [-4, 8], [-3, 6], [-5, 3]].map(([x, z, m]) => [x * 1.3, z * 1.3 + 7, m]), 13.5, 22.5, an);
      const bl = P(0, 18, 21.4);
      k.poly([[bl[0] - 11, bl[1] + 2.6], [bl[0] + 9, bl[1] - 1.8], [bl[0] + 9, bl[1] - 4], [bl[0] - 11, bl[1] + 0.4]], "#ff9a3a", { sw: 1.3 });
      k.flat(() => k.stroke([[bl[0] - 9, bl[1] + 0.8], [bl[0] + 7, bl[1] - 2.6]], C.flameL, 1.3));
      k.g("anim-glow", () => {
        for (const [dx, dy, s, c] of [[-8, -12, 3.6, C.flameL], [5, -17, 3, C.gold], [11, -9, 3.2, C.lime2], [-2, -22, 2.4, "#ffffff"]]) k.spark(bl[0] + dx, bl[1] + dy, s, c, { cls: "" });
      }, { st: "animation-duration:1.5s" });
      k.g("act-craft-burst", () => {
        for (let i = 0; i < 7; i++) {
          const a = Math.PI * (1.05 + (i / 6) * 0.9), rr = 16 + (i % 2) * 6;
          k.spark(bl[0] + Math.cos(a) * rr, bl[1] - 4 + Math.sin(a) * rr * 0.9, 3.4, i % 2 ? C.gold : C.flameL, { cls: "" });
        }
      });
      // the smith and his hammer
      const sf = P(16, 6, 0), ss = 1.2;
      heroFig(k, sf[0], sf[1], ss, { dir: -1, tunic: "#c99258", cape: false, helm: "#4a2f22", weapon: false, shield: false, belt: C.woodD });
      const pv = [sf[0] - 4 * ss, sf[1] - 14 * ss];
      k.g("anim-craft-hammer act-craft-hammer", () => {
        k.pivot(pv[0], pv[1], 30);
        const hd = [pv[0] + 1.7, pv[1] - 22];
        k.line([[pv[0], pv[1]], [hd[0], hd[1] + 2]], C.woodL, 2.4);
        k.poly([[hd[0] - 6.5, hd[1] - 3.4], [hd[0] + 5.5, hd[1] - 3.8], [hd[0] + 5.5, hd[1] + 3.4], [hd[0] - 6.5, hd[1] + 3.8]], steel.l);
        k.flat(() => k.poly([[hd[0] + 1, hd[1] - 3.6], [hd[0] + 5.5, hd[1] - 3.8], [hd[0] + 5.5, hd[1] + 3.4], [hd[0] + 1, hd[1] + 3.6]], steel.r, { ns: true }));
        k.circ(pv[0], pv[1], 2, SKIN, { sw: 1.2 });
      });
      // the cauldron of lime brew
      const cp = P(38, 10, 0);
      k.flat(() => {
        k.path(`M${r1(cp[0] - 5)} ${r1(cp[1] + 1)}Q${r1(cp[0] - 3)} ${r1(cp[1] - 6)} ${r1(cp[0])} ${r1(cp[1] - 7)}Q${r1(cp[0] + 3)} ${r1(cp[1] - 6)} ${r1(cp[0] + 5)} ${r1(cp[1] + 1)}Z`, C.flame, { sw: 1 });
      });
      const cau = k.cyl(38, 10, 4, 7.5, 9, iron, { bands: [0.85], bandColor: C.goldD, bandW: 1.6, nocap: true });
      k.shaded(ellD(cau.top[0], cau.top[1], cau.R, cau.R / 2), C.limeD, () => {
        k.ell(cau.top[0] - 1.5, cau.top[1] + 1, cau.R * 0.82, cau.R * 0.34, C.lime2, { ns: true });
      });
      k.g("anim-rise", () => {
        k.circ(cau.top[0] - 3, cau.top[1] - 3, 2.2, C.lime2, { sw: 1.1 });
        k.circ(cau.top[0] + 3.5, cau.top[1] - 8, 1.6, lit(C.lime2, 0.4), { sw: 1 });
      }, { st: "animation-duration:2.2s" });
      // the recipe lectern
      const L = P(40, -12, 0);
      k.line([L, [L[0], L[1] - 15]], C.woodD, 2.8);
      k.line([[L[0] - 5, L[1] + 1.5], [L[0] + 5, L[1] - 1.5]], C.woodD, 2.2);
      k.poly([[L[0] - 9, L[1] - 15], [L[0], L[1] - 20], [L[0] + 1, L[1] - 15.5], [L[0] - 8, L[1] - 10.5]], C.cream, { sw: 1.3 });
      k.poly([[L[0], L[1] - 20], [L[0] + 9, L[1] - 17], [L[0] + 9, L[1] - 12.5], [L[0] + 1, L[1] - 15.5]], lit(C.cream, 0.3), { sw: 1.3 });
      k.flat(() => {
        for (let i = 0; i < 3; i++) k.stroke([[L[0] - 7, L[1] - 13.6 - i * 1.6 + i * 0.1], [L[0] - 1.6, L[1] - 16.5 - i * 1.6]], "#8a7f6a", 0.9);
        k.circ(L[0] + 4.6, L[1] - 15.6, 1.9, C.lime2, { sw: 0.8 });
        k.stroke([[L[0] + 3, L[1] - 13], [L[0] + 7.4, L[1] - 12.2]], "#8a7f6a", 0.9);
      });
    },
  },

  treasureDrop: {
    name: "Sky Dock",
    region: "kingdom",
    concept: "A timber dock on stilts with a violet-and-gold balloon moored above it, the $SEND coin on its envelope and Sendy waving from the basket; crates of treasure float down on lime parachutes to a gold landing mark, where an opened crate spills its coins.",
    size: [270, 410], plate: [90, 90], mass: [52, 52, 170], wall: C.wood,
    css: `.act-treasureDrop-more{opacity:0}
${hot(".act-treasureDrop-more")}{transform-box:fill-box;transform-origin:50% 0%;animation:sa-drop 2.6s linear infinite}`,
    body(k) {
      // landing ground: a gold mark and an opened crate
      const lz = P(36, -16, 0);
      k.flat(() => {
        k.ell(lz[0], lz[1], 15, 7.5, "none", { sc: C.gold, sw: 1.8, op: 0.9 });
        k.stroke([[lz[0] - 7, lz[1] - 3.5], [lz[0] + 7, lz[1] + 3.5]], C.gold, 2.4);
        k.stroke([[lz[0] + 7, lz[1] - 3.5], [lz[0] - 7, lz[1] + 3.5]], C.gold, 2.4);
      });
      const post = (x, y) => k.box(x - 2.5, y - 2.5, 0, 5, 5, 56, woodL);
      post(-20, -20); post(20, -20); post(-20, 20);
      k.flat(() => {
        for (const z of [8, 30]) {
          k.stroke([P(-20, 20, z), P(20, 20, z + 20)], C.woodD, 2);
          k.stroke([P(20, 20, z), P(20, -20, z + 20)], C.woodD, 2);
        }
      });
      post(20, 20);
      k.line([P(-8, 24, 0), P(-8, 24, 58)], C.woodD, 2);
      k.line([P(0, 24, 0), P(0, 24, 58)], C.woodD, 2);
      k.flat(() => { for (let z = 6; z < 58; z += 7) k.stroke([P(-8, 24, z), P(0, 24, z)], C.woodL, 1.8); });
      k.box(-26, -26, 56, 52, 52, 5, woodL);
      k.flat(() => { for (let u = 6; u < 52; u += 6) k.stroke([P(-26 + u, -26, 61), P(-26 + u, 26, 61)], C.woodD, 1, { op: 0.6 }); });
      const dh = k.box(-22, -22, 61, 20, 16, 14, wood);
      k.win(dh.L, 6, 4, 8, 7, {});
      k.gableX(-22, -22, 75, 20, 16, 8, mat(C.roofP, 0.26, 0.36), wood, { ov: 3, rows: [] });
      for (const [x, y] of [[24, -24], [24, 0], [24, 24], [0, 24], [-24, 24]]) k.line([P(x, y, 61), P(x, y, 70)], C.woodD, 1.8);
      k.line([P(24, -24, 69), P(24, 24, 69), P(-24, 24, 69)], C.woodD, 1.8);
      k.lamp(18, 18, 61, { h: 18 });
      k.crate(8, -10, 61, 10);
      k.flag(-24, -24, 61, 24, C.lime2, { pennant: true, w: 16, dir: -1 });
      // the opened crate at the landing mark
      const oc = P(30, 4, 0);
      k.crate(30, 4, 0, 9);
      k.path(`M${r1(oc[0] - 6)} ${r1(oc[1] - 9)}Q${r1(oc[0])} ${r1(oc[1] - 15)} ${r1(oc[0] + 6)} ${r1(oc[1] - 9)}Z`, C.gold, { sw: 1.2 });
      k.sendCoin(oc[0] + 1, oc[1] - 14, 3.4);
      // mooring ropes
      const bc = P(4, 4, 92);
      for (const [x, y] of [[-18, 16], [20, -14]]) k.line([P(x, y, 62), [bc[0] + (x > 0 ? 10 : -10), bc[1]]], "#e8d6a8", 1.2, { noink: true });
      // the balloon, Sendy in the basket
      k.g("anim-bob", () => {
        const c = [bc[0], bc[1] - 82], rx = 46, ry = 50;
        k.line([[bc[0] - 10, bc[1] - 6], [c[0] - 26, c[1] + 36]], "#e8d6a8", 1.2, { noink: true });
        k.line([[bc[0] + 10, bc[1] - 6], [c[0] + 26, c[1] + 36]], "#e8d6a8", 1.2, { noink: true });
        k.sendy(bc[0] + 1, bc[1] - 12, 5.4, { flame: false, wave: true });
        k.poly([[bc[0] - 12, bc[1] - 8], [bc[0] + 12, bc[1] - 8], [bc[0] + 10, bc[1] + 6], [bc[0] - 10, bc[1] + 6]], "#c98a52");
        k.flat(() => {
          for (let i = 1; i < 4; i++) k.stroke([[bc[0] - 12 + i * 6, bc[1] - 8], [bc[0] - 11 + i * 5.5, bc[1] + 6]], C.woodD, 1);
          k.stroke([[bc[0] - 11, bc[1] - 2], [bc[0] + 11, bc[1] - 2]], C.woodD, 1);
        });
        const env = `M${c[0] - 14} ${c[1] + ry - 4}Q${c[0] - rx * 1.05} ${c[1] + ry * 0.45} ${c[0] - rx} ${c[1] - 4}Q${c[0] - rx} ${c[1] - ry} ${c[0]} ${c[1] - ry}Q${c[0] + rx} ${c[1] - ry} ${c[0] + rx} ${c[1] - 4}Q${c[0] + rx * 1.05} ${c[1] + ry * 0.45} ${c[0] + 14} ${c[1] + ry - 4}Z`;
        k.shaded(env, C.purple, () => {
          for (const t of [-0.66, 0.66]) k.ell(c[0] + t * rx, c[1], rx * 0.2, ry * 1.2, C.gold, { ns: true });
          k.ell(c[0] + rx * 0.9, c[1] + ry * 0.1, rx * 0.55, ry * 1.3, C.night, { ns: true, op: 0.4 });
          k.ell(c[0] - rx * 0.45, c[1] - ry * 0.55, rx * 0.18, ry * 0.14, "#ffffff", { ns: true, op: 0.55 });
          k.path(`M${c[0] - rx} ${c[1] + 18}Q${c[0]} ${c[1] + 32} ${c[0] + rx} ${c[1] + 18}`, "none", { sc: C.goldD, sw: 3 });
        });
        k.sendCoin(c[0] - 2, c[1] - 6, 15, { sw: 1.6 });
        k.poly([[c[0] - 14, c[1] + ry - 4], [c[0] + 14, c[1] + ry - 4], [c[0] + 9, c[1] + ry + 3], [c[0] - 9, c[1] + ry + 3]], C.goldD);
      });
      // crates floating down on lime parachutes
      const chute = (x, y, s, cls, st) => k.g(cls, () => k.parachute(x, y, s, C.lime2, { payload: "crate" }), { st });
      chute(lz[0] - 6, lz[1] - 58, 9, "anim-drop", "animation-duration:6s");
      chute(lz[0] + 22, lz[1] - 72, 7.5, "anim-drop", "animation-duration:6s;animation-delay:-3s");
      chute(lz[0] + 8, lz[1] - 96, 8, "act-treasureDrop-more", "");
      chute(lz[0] + 30, lz[1] - 44, 7, "act-treasureDrop-more", "animation-delay:-1.3s");
    },
  },

  realm: {
    name: "The Realm Gate",
    region: "kingdom",
    concept: "Two stone gate towers under violet roofs hold a swirling lime-and-violet portal, the way into the Kingdom Realm; crossed swords and a shield hang over the arch, lime banners fly from the towers and Sendy waves a hero through.",
    size: [270, 330], plate: [96, 70], mass: [64, 40, 96], wall: "#cdb894",
    css: `.act-realm-swirl{transform-box:fill-box;transform-origin:50% 50%}
${hot(".act-realm-swirl")}{animation:realm-swirl 2.4s linear infinite}
@keyframes realm-swirl{to{transform:rotate(360deg)}}`,
    body(k) {
      // two towers and the lintel between them
      for (const x of [-34, 18]) {
        const t = k.box(x, -16, 0, 16, 32, 72, stoneW);
        k.win(t.L, 5, 44, 6, 9, {});
        k.gableX(x - 2, -18, 72, 20, 36, 14, roofP, stoneW, { ov: 2, rows: [] });
        k.flag(x + 8, -16, 86, 22, C.lime2, { pennant: true, w: 16, dir: x < 0 ? -1 : 1 });
      }
      k.box(-18, -12, 56, 36, 24, 12, stoneG);
      // the portal: a ring of runes round a turning lime and violet swirl
      const c = P(0, 12, 28);
      k.ell(c[0], c[1], 17, 26, C.night, { op: 0.95 });
      k.g("act-realm-swirl", () => {
        k.ell(c[0], c[1], 14, 22, C.purple, { op: 0.9 });
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          k.stroke([[c[0], c[1]], [c[0] + Math.cos(a) * 12, c[1] + Math.sin(a) * 19]], C.lime2, 2.2, { noink: true });
        }
        k.ell(c[0], c[1], 5, 8, C.lime2, { op: 0.95 });
      });
      k.ell(c[0], c[1], 17, 26, "none", { sc: C.gold, sw: 2.2 });
      // crossed swords and a shield over the arch
      const s = P(0, -12, 64);
      k.flat(() => {
        k.stroke([[s[0] - 10, s[1] - 8], [s[0] + 10, s[1] + 6]], SILVER, 2.4);
        k.stroke([[s[0] + 10, s[1] - 8], [s[0] - 10, s[1] + 6]], SILVER, 2.4);
      });
      k.path(`M${r1(s[0] - 6)} ${r1(s[1] - 5)}h12v6q0 6 -6 9q-6 -3 -6 -9z`, C.gold, { sw: 1.2 });
      k.sendCoin(s[0], s[1] - 1, 2.6);
      // Sendy at the gate, waving a hero in
      k.g("anim-bob", () => k.sendy(c[0] + 30, c[1] + 22, 4.6, { flame: false, wave: true }));
    },
  },
};
