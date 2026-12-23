// Send Valley (east): riverside town — plaster, timber, painted roofs, water and neon.
import { C, INK, mat, lit, shd, mix } from "./palette.js";
import { P, lerp, ellD, r1, arcPts } from "./kit.js";
const P0 = P;
import { hot } from "./style.js";

export const plaster = mat(C.plaster, 0.16, 0.3);
export const cream = mat("#f1e8d4", 0.18, 0.3);
export const white = mat("#eef1f8", 0.12, 0.26);
export const stone = mat("#b3abc2", 0.24, 0.34);
export const stoneW = mat("#cdb894", 0.24, 0.34);
export const wood = mat(C.wood, 0.26, 0.36);
export const woodL = mat(C.woodL, 0.26, 0.36);
export const roofT = mat(C.roofT, 0.26, 0.36);
export const roofB = mat("#4f6fd0", 0.26, 0.36);
export const roofG = mat("#2f8a52", 0.26, 0.36);
export const roofP = mat(C.roofP, 0.26, 0.36);
export const roofBr = mat("#8d5b3b", 0.26, 0.36);
export const gold = mat(C.gold, 0.28, 0.3);
export const lime = mat(C.lime, 0.3, 0.34);
export const steelB = mat("#a9b6c9", 0.28, 0.36);

export function timber(k, F, len, h, posts) {
  k.flat(() => {
    k.fq(F, 0, h - 2.5, len, h, C.woodD, { ns: true });
    k.fq(F, 0, 0, len, 2.5, C.woodD, { ns: true });
    for (const u of posts) k.fq(F, u - 1.3, 0, u + 1.3, h, C.woodD, { ns: true });
  });
}
/** Frustum (tapered cylinder) body with optional horizontal stripes. */
export function frustum(k, cx, cy, z, r0, r1_, h, m, stripes) {
  const R0 = r0 * 1.414, R1 = r1_ * 1.414, [bx, by] = P(cx, cy, z), ty = by - h;
  const d = `M${r1(bx - R1)} ${r1(ty)}L${r1(bx - R0)} ${r1(by)}A${r1(R0)} ${r1(R0 / 2)} 0 0 0 ${r1(bx + R0)} ${r1(by)}L${r1(bx + R1)} ${r1(ty)}A${r1(R1)} ${r1(R1 / 2)} 0 0 1 ${r1(bx - R1)} ${r1(ty)}Z`;
  k.shaded(d, m.l, () => {
    if (stripes) {
      for (const [a, b, c] of stripes) {
        const Ra = R0 + (R1 - R0) * a, Rb = R0 + (R1 - R0) * b;
        const pa = arcPts(bx, by - h * a, Ra + 2, (Ra + 2) / 2, Math.PI, 0, 10), pb = arcPts(bx, by - h * b, Rb + 2, (Rb + 2) / 2, 0, Math.PI, 10);
        k.poly([...pa, ...pb], c, { ns: true });
      }
    }
    k.poly([[bx + R1 * 0.4, ty - 20], [bx + R0 * 1.3, ty - 20], [bx + R0 * 1.3, by + R0], [bx + R0 * 0.4, by + R0]], m.base ? INK : INK, { ns: true, op: 0.22 });
    k.poly([[bx - R1 * 0.72, ty - 20], [bx - R1 * 0.55, ty - 20], [bx - R0 * 0.55, by + R0], [bx - R0 * 0.72, by + R0]], "#ffffff", { ns: true, op: 0.22 });
  });
  return { top: [bx, ty], R1 };
}
/** Pagoda roof: hip roof with sagging eaves and upturned corners. */
export function pagoda(k, half, z, ov, h, m, cx = 0, cy = 0) {
  const e = half + ov, t = half * 0.3;
  const P = (x, y, zz) => P0(x + cx, y + cy, zz);
  const eave = (ax, ay, bx, by, n = 8) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const f = i / n;
      return P(ax + (bx - ax) * f, ay + (by - ay) * f, z + 5 - 6 * Math.sin(Math.PI * f));
    });
  const T = (x, y) => P(x, y, z + h);
  const back = [...eave(-e, -e, e, -e), T(t, -t), T(-t, -t)];
  const left = [...eave(-e, e, -e, -e), T(-t, -t), T(-t, t)];
  k.poly(back, m.t);
  k.poly(left, m.t);
  const fe = eave(-e, e, e, e), re = eave(e, e, e, -e);
  k.poly([...fe, ...[...fe].reverse().map(([x, y]) => [x, y + 3.5])], C.gold);
  k.poly([...re, ...[...re].reverse().map(([x, y]) => [x, y + 3.5])], C.goldD);
  k.poly([...fe, T(t, t), T(-t, t)], m.l);
  k.poly([...re, T(t, -t), T(t, t)], m.r);
  k.flat(() => {
    for (const f of [0.35, 0.65]) {
      k.stroke(fe.map((p) => lerp(p, lerp(T(-t, t), T(t, t), 0.5), f * 0.0)).map((p, i, a) => lerp(p, i < a.length / 2 ? T(-t, t) : T(t, t), f)), m.lo, 1.3, { op: 0.6 });
    }
  });
  k.wpoly([[-t, -t, z + h], [t, -t, z + h], [t, t, z + h], [-t, t, z + h]], m.t);
  return [P(-e, e, z + 5), P(e, e, z + 5), P(e, -e, z + 5), T(0, 0)];
}
export function lantern(k, x, y, c = C.gold) {
  k.line([[x, y - 6], [x, y]], INK, 0.8, { noink: true });
  k.glow(x, y + 5, 12, 12, c, 0.75, { cls: "anim-glow" });
  k.ell(x, y + 5, 3.6, 4.6, c, { sw: 1.4 });
}

// ---------- helpers used by the buildings below ----------
/** Draw fn inside the plane of face F as an animatable group: local x = u, local y = -v (so rotations stay in the face). */
function faceG(k, F, cls, fn, o = {}) {
  const O = F(0, 0), U = F(1, 0), V = F(0, 1);
  const m = [U[0] - O[0], U[1] - O[1], O[0] - V[0], O[1] - V[1], O[0], O[1]].map(r1);
  k.raw(`<g transform="matrix(${m.join(" ")})">`);
  k.g(cls, fn, o);
  k.raw("</g>");
}
/** A capsule outline (one chain link) centred at (cx, cy), half-length a, radius r, at angle deg (screen). */
const linkD = (cx, cy, a, r, deg) => {
  const t = (deg * Math.PI) / 180, ux = Math.cos(t), uy = Math.sin(t), nx = -uy, ny = ux;
  const p = (s, q) => `${r1(cx + ux * s + nx * q)} ${r1(cy + uy * s + ny * q)}`;
  return `M${p(-a, -r)}L${p(a, -r)}A${r1(r)} ${r1(r)} 0 0 1 ${p(a, r)}L${p(-a, r)}A${r1(r)} ${r1(r)} 0 0 1 ${p(-a, -r)}Z`;
};
/** A ballot box standing at world (x, y, z): pink box, ink slot, a ticked paper half in. */
function ballotBox(k, x, y, z, s = 1, col = C.pink) {
  const m = mat(col, 0.26, 0.36);
  const b = k.box(x - 5 * s, y - 4 * s, z, 10 * s, 8 * s, 9 * s, m);
  k.flat(() => {
    k.stroke([b.T(2.5 * s, 4 * s), b.T(7.5 * s, 4 * s)], INK, 1.8 * s);
    k.fpoly(b.L, [[3 * s, 4 * s], [4.4 * s, 2.6 * s], [7 * s, 6 * s]], "none", { sc: "#ffffff", sw: 1.4 * s });
  });
  return b;
}
/** A gold padlock in screen coords, body centre (cx, cy), scale s. */
function padlock(k, cx, cy, s = 1) {
  k.line(arcPts(cx, cy - 3 * s, 4.2 * s, 5.4 * s, Math.PI, Math.PI * 2, 8), C.steel, 2.2 * s);
  k.poly([[cx - 6.4 * s, cy - 3 * s], [cx + 6.4 * s, cy - 3 * s], [cx + 6.4 * s, cy + 6.4 * s], [cx - 6.4 * s, cy + 6.4 * s]], C.gold, { sw: 1.6 });
  k.flat(() => {
    k.poly([[cx + 2.4 * s, cy - 3 * s], [cx + 6.4 * s, cy - 3 * s], [cx + 6.4 * s, cy + 6.4 * s], [cx + 2.4 * s, cy + 6.4 * s]], C.goldD, { ns: true });
    k.circ(cx, cy + 0.8 * s, 1.5 * s, INK, { ns: true });
    k.poly([[cx - 0.8 * s, cy + 1.2 * s], [cx + 0.8 * s, cy + 1.2 * s], [cx + 1.1 * s, cy + 4.4 * s], [cx - 1.1 * s, cy + 4.4 * s]], INK, { ns: true });
  });
}
/** A little mine cart at world (x, y) painted col, heaped with load(top) drawn by the caller. */
function cart(k, x, y, col, load) {
  const m = mat(col, 0.26, 0.38);
  const b = k.box(x - 7, y - 5, 3, 14, 10, 7, m);
  k.flat(() => {
    k.fstroke(b.L, [[1, 5.4], [13, 5.4]], m.lo, 1.2);
    k.fstroke(b.R, [[1, 5.4], [9, 5.4]], shd(m.r, 0.2), 1.2);
  });
  for (const u of [3, 11]) {
    const w = b.L(u, 0.5);
    k.circ(w[0], w[1], 3, C.iron, { sw: 1.4 });
  }
  if (load) load(P(x, y, 10));
  return b;
}

// ---------- per-building motion (prefixed by the building id; hover rules via hot()) ----------
const AMM_CSS = `
.anim-amm-wheel{transform-box:fill-box;transform-origin:50% 50%;animation:amm-spin 10s linear infinite}
@keyframes amm-spin{to{transform:rotate(360deg)}}
.anim-amm-beam{transform-box:fill-box;transform-origin:50% 50%;animation:amm-beam 4.4s ease-in-out infinite}
@keyframes amm-beam{0%,100%{transform:rotate(-3.5deg)}50%{transform:rotate(3.5deg)}}
.anim-amm-panl{animation:amm-panl 4.4s ease-in-out infinite}
@keyframes amm-panl{0%,100%{transform:translateY(2.6px)}50%{transform:translateY(-2.6px)}}
.anim-amm-panr{animation:amm-panr 4.4s ease-in-out infinite}
@keyframes amm-panr{0%,100%{transform:translateY(-2.6px)}50%{transform:translateY(2.6px)}}
${hot(".anim-amm-wheel")}{animation-duration:2.4s}
${hot(".anim-amm-beam")}{animation:amm-beam-x 1.2s ease-in-out infinite}
@keyframes amm-beam-x{0%,100%{transform:rotate(-11deg)}50%{transform:rotate(11deg)}}
${hot(".anim-amm-panl")}{animation:amm-panl-x 1.2s ease-in-out infinite}
@keyframes amm-panl-x{0%,100%{transform:translateY(8px)}50%{transform:translateY(-8px)}}
${hot(".anim-amm-panr")}{animation:amm-panr-x 1.2s ease-in-out infinite}
@keyframes amm-panr-x{0%,100%{transform:translateY(-8px)}50%{transform:translateY(8px)}}
.act-amm-coin,.act-amm-gem{opacity:0}
${hot(".act-amm-coin")}{animation:amm-hop 1.2s ease-in-out infinite}
${hot(".act-amm-gem")}{animation:amm-hop 1.2s ease-in-out -.6s infinite}
@keyframes amm-hop{0%{transform:translate(0,4px);opacity:0}10%{opacity:1}50%{transform:translate(calc(var(--hx) / 2),-26px)}88%{opacity:1}100%{transform:translate(var(--hx),4px);opacity:0}}
`;
const TWAP_CSS = `
.anim-twap-scope{transform-box:fill-box;transform-origin:50% 50%;animation:twap-scope 6s ease-in-out infinite}
@keyframes twap-scope{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(9deg)}}
.act-twap-flash,.act-twap-flash2{opacity:0}
.act-twap-flash{transform-box:fill-box;transform-origin:50% 50%}
${hot(".act-twap-flash")}{animation:twap-flash 1.6s ease-out infinite}
${hot(".act-twap-flash2")}{animation:twap-flash2 1.6s ease-out infinite}
${hot(".anim-twap-scope")}{animation-play-state:paused}
@keyframes twap-flash{0%{opacity:0;transform:scale(.3)}8%{opacity:1;transform:scale(1.1)}35%{opacity:0;transform:scale(1.4)}100%{opacity:0}}
@keyframes twap-flash2{0%,6%{opacity:0}14%{opacity:1}45%,100%{opacity:0}}
`;
const REF_CSS = `
.act-referral-flag{transform-box:fill-box;transform-origin:0% 0%}
${hot(".act-referral-flag")}{animation:referral-flag 1.6s cubic-bezier(.3,1.6,.5,1) infinite}
@keyframes referral-flag{0%,15%{transform:rotate(0deg)}35%,85%{transform:rotate(-95deg)}100%{transform:rotate(0deg)}}
.act-referral-mail{opacity:0}
${hot(".act-referral-mail")}{animation:referral-mail 1.6s ease-out infinite}
@keyframes referral-mail{0%,30%{opacity:0;transform:translateY(8px)}45%{opacity:1}85%{opacity:1;transform:translateY(-6px)}100%{opacity:0;transform:translateY(-8px)}}
`;
const REV_CSS = `
.anim-revenue-epoch{transform-box:fill-box;transform-origin:50% 50%;animation:revenue-epoch 6s ease-in-out infinite}
@keyframes revenue-epoch{0%,42%{transform:rotate(0deg)}50%,92%{transform:rotate(180deg)}100%{transform:rotate(360deg)}}
.act-revenue-bucket{opacity:0}
${hot(".act-revenue-bucket")}{animation:revenue-bucket 1.8s ease-out infinite}
@keyframes revenue-bucket{0%{opacity:0;transform:translateY(12px)}20%{opacity:1}55%,85%{opacity:1;transform:translateY(-4px)}100%{opacity:0;transform:translateY(-4px)}}
`;
const POL_CSS = `
.anim-pol-buy{animation:pol-buy 2.6s ease-in infinite}
@keyframes pol-buy{0%{transform:translateY(-14px);opacity:0}20%{opacity:1}70%{opacity:1}100%{transform:translateY(8px);opacity:0}}
.act-pol-gush{opacity:0;transition:opacity .25s ease}
${hot(".act-pol-gush")}{opacity:1}
`;
const FEE_CSS = `
.anim-feeRouter-grind{animation:sa-flow 2.4s linear infinite}
.anim-feeRouter-in{animation:sa-stream 1.4s linear infinite}
.anim-feeRouter-out{animation:feeRouter-out 1.2s linear infinite}
@keyframes feeRouter-out{to{stroke-dashoffset:-12}}
${hot(".anim-feeRouter-grind")}{animation-duration:.5s}
${hot(".anim-feeRouter-out")}{animation-duration:.45s}
${hot(".anim-feeRouter-in")}{animation-duration:.6s}
`;
const STAKE_CSS = `
${hot(".act-staking-flare")}{animation:staking-flare .9s ease-in-out infinite}
@keyframes staking-flare{0%,100%{transform:scale(1)}50%{transform:scale(1.32)}}
`;
const FARM_CSS = `
.anim-farm-bob,.anim-farm-bob2{animation:farm-bob 2.8s ease-in-out infinite}
.anim-farm-bob2{animation-direction:reverse}
@keyframes farm-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.4px)}}
`;
const GAUGE_CSS = `
.anim-gauge-needle{transform-box:fill-box;transform-origin:50% 50%;animation:gauge-needle 5s ease-in-out infinite}
@keyframes gauge-needle{0%,100%{transform:rotate(-24deg)}30%{transform:rotate(10deg)}55%{transform:rotate(-4deg)}78%{transform:rotate(26deg)}}
${hot(".act-gauge-swing")}{animation:gauge-swing 1.6s cubic-bezier(.4,1.6,.5,1) infinite}
@keyframes gauge-swing{0%,100%{transform:rotate(-30deg)}45%,70%{transform:rotate(58deg)}}
.act-gauge-ballot{opacity:0}
${hot(".act-gauge-ballot")}{animation:gauge-ballot 1.6s ease-in infinite}
@keyframes gauge-ballot{0%{opacity:0;transform:translateY(-12px)}15%{opacity:1}55%{opacity:1;transform:translateY(0)}75%,100%{opacity:0;transform:translateY(8px)}}
`;
const BRIBE_CSS = `
.anim-bribe-jiggle{transform-box:fill-box;transform-origin:50% 0%;animation:bribe-jiggle 2.4s ease-in-out infinite}
@keyframes bribe-jiggle{0%,60%,100%{transform:rotate(0deg)}66%{transform:rotate(-7deg)}72%{transform:rotate(6deg)}78%{transform:rotate(-4deg)}84%{transform:rotate(2deg)}}
${hot(".act-bribe-hop")}{animation:bribe-hop 1.3s ease-in-out infinite}
@keyframes bribe-hop{0%,100%{transform:translate(0,0)}45%{transform:translate(calc(var(--bx) * .5),-12px)}70%,80%{transform:translate(var(--bx),var(--by))}}
`;

export const VALLEY = {
  amm: {
    name: "Riverside Market",
    region: "valley",
    concept: "The Send DEX water mill: a cream mill house on the river whose big gold-rimmed wheel turns on a $SEND hub, and in front of it a giant brass balance that weighs $SEND coins against ETH gems.",
    size: [290, 280], plate: [108, 96], mass: [80, 60, 50], wall: C.plaster,
    css: AMM_CSS,
    body(k) {
      // the river runs in from the back-left edge and pools under the wheel
      const pc = P(-34, -22, 0);
      k.poly([P(-54, -40, 0), P(-30, -40, 0), P(-30, -8, 0), P(-54, -8, 0)], C.water, { nol: true });
      k.ell(pc[0], pc[1], 42, 19, C.water, { nol: true });
      k.flat(() => {
        k.ell(pc[0] - 6, pc[1] - 3, 28, 10, C.waterL, { ns: true, op: 0.35 });
        k.stroke([P(-52, -30, 0), P(-36, -30, 0)], C.waterL, 1.6, { op: 0.9, dash: "6 6", cls: "anim-flow" });
        k.path(`M${r1(pc[0] - 34)} ${r1(pc[1] + 5)}Q${r1(pc[0] - 16)} ${r1(pc[1] + 13)} ${r1(pc[0] + 8)} ${r1(pc[1] + 11)}`, "none", { sc: "#ffffff", sw: 1.6, op: 0.7, dash: "6 8", cls: "anim-flow", st: "animation-delay:-.5s" });
      });
      k.ell(pc[0], pc[1], 42, 19, "none", { nol: true, sw: 2 });
      // the mill house
      const b = k.box(-4, -46, 0, 38, 34, 38, cream);
      timber(k, b.L, 38, 38, [0, 19, 38]);
      timber(k, b.R, 34, 38, [0, 17, 34]);
      k.flat(() => {
        k.fq(b.L, 0, 18, 38, 20.5, C.woodD, { ns: true });
        k.fq(b.R, 0, 18, 34, 20.5, C.woodD, { ns: true });
      });
      k.door(b.L, 23, 10, 17, { lit: true });
      k.win(b.L, 25, 25, 8, 8, {});
      k.win(b.R, 6, 25, 8, 8, {});
      k.win(b.R, 20, 25, 8, 8, {});
      k.win(b.R, 12, 5, 9, 9, {});
      k.gableY(-4, -46, 38, 38, 34, 24, roofT, cream, { ov: 4 });
      k.line([P(15, -29, 62), P(15, -29, 78)], C.woodD, 2);
      k.g("anim-flag", () => {
        const t = P(15, -29, 78);
        k.poly([[t[0], t[1]], [t[0] + 18, t[1] + 4.5], [t[0], t[1] + 9.5]], C.lime2);
      }, { st: "transform-origin:0% 50%" });
      // the wheel, on the mill's side, in the pond
      const c = P(-32, -24, 32), Rw = 28;
      k.line([c, [c[0] + 34, c[1] + 4]], C.iron, 4);
      k.g("anim-amm-wheel", () => {
        k.pivot(c[0], c[1], Rw + 8);
        const ring = (r, col, w) => k.flat(() => {
          k.circ(c[0], c[1], r, "none", { sc: INK, sw: w + 3.4 });
          k.circ(c[0], c[1], r, "none", { sc: col, sw: w });
        });
        let sd = "", pd = "";
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.3;
          sd += `M${r1(c[0])} ${r1(c[1])}L${r1(c[0] + Rw * 0.74 * Math.cos(a))} ${r1(c[1] + Rw * 0.74 * Math.sin(a))}`;
        }
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
          const p = (r, t) => `${r1(c[0] + r * ca - t * sa)} ${r1(c[1] + r * sa + t * ca)}`;
          pd += `M${p(Rw * 0.72, -2.2)}L${p(Rw + 5, -2.2)}L${p(Rw + 5, 2.2)}L${p(Rw * 0.72, 2.2)}Z`;
        }
        k.path(pd, C.woodL, { sw: 1.4 });
        k.flat(() => {
          k.path(sd, "none", { sc: INK, sw: 5.4 });
          k.path(sd, "none", { sc: C.wood, sw: 2.6 });
        });
        ring(Rw * 0.74, C.wood, 2.6);
        ring(Rw, C.gold, 3);
        k.sendCoin(c[0], c[1], 7.4);
      });
      // the splash where the paddles meet the pond
      k.flat(() => {
        for (const [dx, dy, r] of [[-15, 31, 3.2], [-6, 34, 4.4], [4, 33, 3.8], [12, 30, 2.8]]) k.circ(c[0] + dx, c[1] + dy, r, "#ffffff", { sw: 1 });
      });
      // the balance in front: SEND coins on one pan, ETH gems on the other
      const pb = [30, 32];
      k.box(pb[0] - 7, pb[1] - 7, 0, 14, 14, 5, stone);
      k.cyl(pb[0], pb[1], 5, 3, 28, gold, { bands: [0.12, 0.88], bandColor: C.goldD, bandW: 1.6 });
      const pv = P(pb[0], pb[1], 37), Lb = 44, hang = 18;
      const pan = (cls, sx, fill) => k.g(cls, () => {
        const e = [pv[0] + sx * Lb, pv[1]], bc = [e[0], e[1] + hang];
        k.flat(() => {
          for (const dx of [-12, 0, 12]) k.stroke([e, [bc[0] + dx, bc[1]]], INK, 1.2);
        });
        k.path(`M${r1(bc[0] - 15)} ${r1(bc[1])}Q${r1(bc[0])} ${r1(bc[1] + 13)} ${r1(bc[0] + 15)} ${r1(bc[1])}Z`, C.goldD, { sw: 1.6 });
        k.ell(bc[0], bc[1], 15, 4.6, C.goldL, { sw: 1.4 });
        fill(bc);
      });
      pan("anim-amm-panl", -1, (bc) => {
        k.sendCoin(bc[0] - 5, bc[1] - 7, 7.4);
        k.sendCoin(bc[0] + 5.5, bc[1] - 5, 6.6);
      });
      pan("anim-amm-panr", 1, (bc) => {
        k.ethGem(bc[0] - 4.5, bc[1] - 10, 10.5);
        k.ethGem(bc[0] + 7, bc[1] - 7, 7.6);
      });
      k.g("anim-amm-beam", () => {
        k.pivot(pv[0], pv[1], Lb + 4);
        k.line([[pv[0] - Lb, pv[1]], [pv[0] + Lb, pv[1]]], C.gold, 4.2);
        for (const sx of [-1, 1]) k.circ(pv[0] + sx * Lb, pv[1], 3, C.goldL, { sw: 1.4 });
        k.poly([[pv[0] - 7, pv[1] + 2.5], [pv[0], pv[1] - 10], [pv[0] + 7, pv[1] + 2.5]], C.gold, { sw: 1.6 });
        k.circ(pv[0], pv[1] - 1, 3, C.lime2, { sw: 1.4 });
      });
      // hover: a SEND coin hops one way and an ETH gem the other (the swap)
      k.g("act-amm-coin", () => k.sendCoin(pv[0] - Lb, pv[1] + hang - 14, 6.6), { st: `--hx:${2 * Lb}px` });
      k.g("act-amm-gem", () => k.ethGem(pv[0] + Lb, pv[1] + hang - 16, 7.4), { st: `--hx:${-2 * Lb}px` });
    },
  },

  twap: {
    name: "Oracle Tower",
    region: "valley",
    concept: "A slim cream observatory tower ringed with lime light, a clock on its face and a teal dome whose brass telescope watches a floating $SEND coin and ETH gem; beside it a price board where a smooth lime TWAP line runs through the jagged spot price.",
    size: [230, 400], plate: [80, 80], mass: [32, 32, 160], wall: C.cream,
    css: TWAP_CSS,
    body(k) {
      const X = -10, Y = -12;
      const tw = mat("#f1e8d4", 0.16, 0.32);
      k.slab(X, Y, 0, 19, 5, stone);
      k.cyl(X, Y, 5, 12, 92, tw, { bands: [0.3, 0.66], bandColor: C.lime2, bandW: 2.6 });
      const base = P(X, Y, 0);
      // windows, door and the clock (time-weighted)
      for (const z of [34, 76]) {
        const p = [base[0] - 6, base[1] - z];
        k.path(`M${r1(p[0] - 3.4)} ${r1(p[1] + 5)}L${r1(p[0] - 3.4)} ${r1(p[1] - 2)}Q${r1(p[0])} ${r1(p[1] - 7)} ${r1(p[0] + 3.4)} ${r1(p[1] - 2)}L${r1(p[0] + 3.4)} ${r1(p[1] + 5.6)}Z`, C.glass, { sw: 1.6 });
      }
      const dp = [base[0] + 2, base[1] + 4];
      k.path(`M${r1(dp[0] - 5)} ${r1(dp[1] + 1)}L${r1(dp[0] - 5)} ${r1(dp[1] - 12)}Q${r1(dp[0])} ${r1(dp[1] - 19)} ${r1(dp[0] + 5)} ${r1(dp[1] - 12)}L${r1(dp[0] + 5)} ${r1(dp[1] + 3)}Z`, C.woodD, { sw: 1.6 });
      const ck = [base[0] + 1, base[1] - 56];
      k.circ(ck[0], ck[1], 8.4, C.cream, { sw: 1.8 });
      k.flat(() => {
        k.circ(ck[0], ck[1], 7, "none", { sc: C.gold, sw: 1.6 });
        for (let i = 0; i < 12; i += 3) {
          const a = (i / 12) * Math.PI * 2;
          k.stroke([[ck[0] + 5.6 * Math.cos(a), ck[1] + 5.6 * Math.sin(a)], [ck[0] + 4.2 * Math.cos(a), ck[1] + 4.2 * Math.sin(a)]], INK, 1);
        }
        k.stroke([[ck[0], ck[1] - 4.8], [ck[0], ck[1]], [ck[0] + 3.4, ck[1] + 1.6]], INK, 1.4);
      });
      // balcony + observatory dome with an open slit
      k.slab(X, Y, 97, 16, 4, stone);
      const bt = P(X, Y, 101);
      k.flat(() => {
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI;
          const p = [bt[0] + 22.6 * Math.cos(a), bt[1] + 11.3 * Math.sin(a)];
          k.stroke([p, [p[0], p[1] - 6]], C.gold, 1.6);
        }
      });
      k.flat(() => k.path(`M${r1(bt[0] - 22.6)} ${r1(bt[1] - 6)}A22.6 11.3 0 0 1 ${r1(bt[0] + 22.6)} ${r1(bt[1] - 6)}`, "none", { sc: C.gold, sw: 1.8 }));
      const ap = k.dome(X, Y, 101, 13, 24, roofT, { ribs: 4 });
      k.flat(() => {
        k.poly([[ap[0] - 2, ap[1] + 1], [ap[0] + 4, ap[1] + 1], [ap[0] + 10, bt[1] - 4], [ap[0] + 3, bt[1] - 2]], C.ink2, { ns: true });
        k.path(`M${r1(bt[0] - 22.6)} ${r1(bt[1] - 6)}A22.6 11.3 0 0 0 ${r1(bt[0] + 22.6)} ${r1(bt[1] - 6)}`, "none", { sc: C.gold, sw: 1.8 });
      });
      // the telescope sweeps the sky
      const tc = [ap[0] + 4, ap[1] + 12];
      k.g("anim-twap-scope", () => {
        k.pivot(tc[0], tc[1], 34);
        k.line([tc, [tc[0] + 27, tc[1] - 21]], C.brass, 6.4);
        k.flat(() => {
          for (const t of [0.35, 0.7]) k.stroke([[tc[0] + 27 * t - 2.4, tc[1] - 21 * t - 3], [tc[0] + 27 * t + 2.4, tc[1] - 21 * t + 3]], C.goldD, 2);
        });
        k.circ(tc[0] + 28, tc[1] - 22, 4.6, C.goldD, { sw: 1.6 });
        k.flat(() => k.circ(tc[0] + 28, tc[1] - 22, 2.6, C.diaL, { ns: true }));
      });
      // hover: the snapshot flash at the lens
      k.g("act-twap-flash", () => {
        const f = [tc[0] + 30, tc[1] - 24];
        k.glow(f[0], f[1], 16, 16, "#ffffff", 0.95);
        k.spark(f[0], f[1], 13, "#ffffff", { cls: "" });
      });
      // what it watches: the SEND / ETH price
      k.g("anim-float", () => {
        const s = [tc[0] + 46, tc[1] - 50];
        k.sendCoin(s[0] - 6, s[1] + 2, 7.4);
        k.ethGem(s[0] + 9, s[1] - 4, 8.4);
      });
      // the price board: jagged spot price, smooth lime TWAP line
      for (const y of [-22, 4]) k.line([P(30, y, 0), P(30, y, 12)], C.woodD, 2.4);
      const bd = k.box(28, -26, 10, 3, 34, 30, wood);
      const F = bd.R;
      k.fq(F, 2, 2, 32, 28, C.ink3);
      const spot = [[4, 9], [7, 15], [10, 8], [13, 18], [16, 13], [19, 22], [22, 15], [25, 23], [28, 19], [30, 25]];
      const avg = [[4, 11], [10, 12.4], [16, 15], [22, 18], [28, 20.4], [30, 21]];
      k.flat(() => {
        for (const v of [9, 16, 23]) k.fstroke(F, [[3, v], [31, v]], "#ffffff", 0.6, { op: 0.18 });
        k.fstroke(F, spot, C.pink, 1.4, { op: 0.9 });
        k.fstroke(F, avg, C.lime2, 4.4, { op: 0.35, cls: "anim-glow" });
        k.fstroke(F, avg, C.lime2, 2.2);
        const e = F(30, 21);
        k.circ(e[0], e[1], 2.2, C.gold, { ns: true, cls: "anim-glow" });
        for (let u = 6; u < 31; u += 6) k.fstroke(F, [[u, 3], [u, 5]], C.gold, 1.2);
      });
      k.g("act-twap-flash2", () => {
        k.flat(() => k.fq(F, 2, 2, 32, 28, "#ffffff", { ns: true, op: 0.5 }));
      });
      k.box(27, -27, 40, 5, 36, 3, roofT);
    },
  },

  referral: {
    name: "Crossroads Inn",
    region: "valley",
    concept: "A two-story timber inn at a crossroads, its sign a speech bubble with a chain link; a signpost points lime, gold and pink arrows to friends, and a line of $SEND coins rolls from the inn's door down the road to a friend's mailbox.",
    size: [280, 320], plate: [96, 90], mass: [62, 50, 80], wall: C.plaster,
    css: REF_CSS,
    body(k) {
      // the crossroads
      const road = "#dcc48f";
      k.flat(() => {
        k.wpoly([[-48, 8, 0], [48, 8, 0], [48, 20, 0], [-48, 20, 0]], road, { ns: true });
        k.wpoly([[16, -45, 0], [28, -45, 0], [28, 45, 0], [16, 45, 0]], road, { ns: true });
        k.wpoly([[-14, 0, 0], [-4, 0, 0], [-4, 8, 0], [-14, 8, 0]], road, { ns: true });
        for (const [a, b] of [[[-48, 8], [16, 8]], [[28, 8], [48, 8]], [[-48, 20], [16, 20]], [[28, 20], [48, 20]], [[16, -45], [16, 8]], [[28, -45], [28, 8]], [[16, 20], [16, 45]], [[28, 20], [28, 45]]]) k.stroke([P(a[0], a[1], 0), P(b[0], b[1], 0)], shd(road, 0.28), 1.2, { op: 0.8 });
      });
      // the inn
      const g = k.box(-42, -40, 0, 46, 40, 20, stoneW);
      k.door(g.L, 28, 10, 16, { lit: true });
      k.win(g.L, 7, 6, 10, 9, {});
      k.win(g.R, 14, 6, 10, 9, {});
      const u = k.box(-44, -42, 20, 50, 44, 19, plaster);
      timber(k, u.L, 50, 19, [0, 25, 50]);
      timber(k, u.R, 44, 19, [0, 22, 44]);
      k.win(u.L, 7, 5, 9, 9, { shutter: C.roofT });
      k.win(u.L, 34, 5, 9, 9, { shutter: C.roofT });
      k.win(u.R, 9, 5, 9, 9, { shutter: C.roofT });
      k.win(u.R, 27, 5, 9, 9, { shutter: C.roofT });
      k.box(-28, -32, 39, 9, 9, 32, stoneW);
      k.gableY(-44, -42, 39, 50, 44, 24, roofG, plaster, { ov: 5 });
      k.box(-29, -33, 69, 11, 11, 3, stoneW);
      const ch = P(-23.5, -27.5, 72);
      k.smoke(ch[0], ch[1] - 6);
      // the inn sign: a speech bubble with a chain link (share your link)
      const sp = P(-24, 2, 34), se = P(-24, 12, 34);
      k.line([sp, se], C.iron, 2);
      k.g("anim-sway", () => {
        const c = [se[0], se[1] + 12];
        k.line([se, [se[0], se[1] + 3]], C.iron, 1, { noink: true });
        k.path(`M${r1(c[0] - 10)} ${r1(c[1] - 7)}L${r1(c[0] + 10)} ${r1(c[1] - 7)}Q${r1(c[0] + 13)} ${r1(c[1] - 7)} ${r1(c[0] + 13)} ${r1(c[1] - 4)}L${r1(c[0] + 13)} ${r1(c[1] + 4)}Q${r1(c[0] + 13)} ${r1(c[1] + 7)} ${r1(c[0] + 10)} ${r1(c[1] + 7)}L${r1(c[0] + 1)} ${r1(c[1] + 7)}L${r1(c[0] - 5)} ${r1(c[1] + 12)}L${r1(c[0] - 4)} ${r1(c[1] + 7)}L${r1(c[0] - 10)} ${r1(c[1] + 7)}Q${r1(c[0] - 13)} ${r1(c[1] + 7)} ${r1(c[0] - 13)} ${r1(c[1] + 4)}L${r1(c[0] - 13)} ${r1(c[1] - 4)}Q${r1(c[0] - 13)} ${r1(c[1] - 7)} ${r1(c[0] - 10)} ${r1(c[1] - 7)}Z`, C.cream, { sw: 1.8 });
        k.flat(() => {
          k.path(linkD(c[0] - 3.4, c[1] + 0.8, 3.2, 2.6, -32), "none", { sc: INK, sw: 3.6 });
          k.path(linkD(c[0] + 3.4, c[1] - 0.8, 3.2, 2.6, -32), "none", { sc: INK, sw: 3.6 });
          k.path(linkD(c[0] - 3.4, c[1] + 0.8, 3.2, 2.6, -32), "none", { sc: C.lime2, sw: 1.6 });
          k.path(linkD(c[0] + 3.4, c[1] - 0.8, 3.2, 2.6, -32), "none", { sc: C.lime2, sw: 1.6 });
        });
      });
      // coins rolling from the inn door to the friend's mailbox
      for (let i = 0; i < 3; i++) {
        const p = P(-6, 14, 4.6);
        k.g("anim-roll", () => k.sendCoin(p[0], p[1], 4.6), { st: `--rx:44px;--ry:22px;animation-duration:3.3s;animation-delay:-${(i * 1.1).toFixed(1)}s` });
      }
      // the signpost of arrows at the crossing
      const pb = P(32, 4, 0);
      k.line([pb, [pb[0], pb[1] - 58]], C.woodD, 3.4);
      const board = (y0, dx, dy, c) => {
        const a = [pb[0], pb[1] - y0], L = 24;
        const e = [a[0] + dx * L, a[1] + dy * L];
        k.poly([[a[0] - dx * 3, a[1] - dy * 3 - 3.4], [e[0], e[1] - 3.4], [e[0] + dx * 6, e[1] + 1.6], [e[0], e[1] + 6.6], [a[0] - dx * 3, a[1] - dy * 3 + 6.6]], c);
        k.flat(() => k.stroke([[a[0] + dx * 2, a[1] + dy * 2 + 1.6], [e[0] - dx * 4, e[1] - dy * 4 + 1.6]], shd(c, 0.45), 1.4));
      };
      board(53, -0.9, -0.44, C.lime2);
      board(43, 0.9, 0.44, C.gold);
      board(33, -0.9, 0.44, C.pink);
      k.circ(pb[0], pb[1] - 60, 3, C.gold);
      // the friend's mailbox, flag down until a coin arrives
      for (const y of [8]) k.line([P(42, y, 0), P(42, y, 12)], C.woodD, 2.6);
      const mb = k.box(38, 4, 12, 9, 8, 7, mat(C.roofT, 0.26, 0.36));
      k.prismX([[4, 19], [12, 19], [12, 21], [10.8, 23.6], [8, 24.6], [5.2, 23.6], [4, 21]], 38, 47, mat(C.roofT, 0.26, 0.36));
      k.flat(() => {
        k.fq(mb.R, 2, 1.6, 6, 5.6, C.ink3, { ns: true });
      });
      const fh = P(47, 6, 17);
      k.g("act-referral-flag", () => {
        k.line([fh, [fh[0] + 10, fh[1] + 5]], C.iron, 1.4);
        k.poly([[fh[0] + 6, fh[1] + 3], [fh[0] + 11, fh[1] + 5.5], [fh[0] + 11, fh[1] + 10.5], [fh[0] + 6, fh[1] + 8]], C.lime2, { sw: 1.4 });
      });
      k.g("act-referral-mail", () => {
        const m = P(42, 6, 30);
        k.poly([[m[0] - 7, m[1] - 4], [m[0] + 7, m[1] - 4], [m[0] + 7, m[1] + 5], [m[0] - 7, m[1] + 5]], "#ffffff", { sw: 1.4 });
        k.flat(() => k.stroke([[m[0] - 7, m[1] - 4], [m[0], m[1] + 1], [m[0] + 7, m[1] - 4]], INK, 1.1));
        k.flat(() => k.circ(m[0], m[1] + 1.5, 2, C.pink, { ns: true }));
      });
    },
  },

  revenue: {
    name: "Revenue Well",
    region: "valley",
    concept: "A wishing well in a round stone basin, roofed in teal under an epoch hourglass that flips every round; ETH gems bubble up out of the well and glint in the pool, ready to be drawn up in the bucket.",
    size: [260, 280], plate: [92, 92], mass: [70, 70, 50], wall: "#b3abc2",
    css: REV_CSS,
    body(k) {
      // the basin
      k.cyl(0, 2, 0, 32, 8, stone, { nocap: true });
      const [bx, by] = P(0, 2, 8);
      k.ell(bx, by, 32 * 1.414, 16 * 1.414, stone.t);
      k.shaded(ellD(bx, by + 1, 28 * 1.414, 14 * 1.414), C.water, () => {
        k.ell(bx - 10, by - 6, 30, 11, C.waterL, { ns: true, op: 0.4 });
        for (const s of [0.62, 0.86]) k.ell(bx, by + 1, 28 * 1.414 * s, 14 * 1.414 * s, "none", { sc: C.waterL, sw: 1.3, op: 0.7 });
      });
      for (const [dx, dy, s] of [[-32, 4, 4.4], [28, 9, 3.8], [-14, 16, 3.6], [16, -9, 3.2]]) k.ethGem(bx + dx, by + dy, s, { sw: 1.2 });
      // the well
      const w = k.cyl(0, 2, 6, 14, 22, stoneW, { cap: "#5b4a3a", bands: [0.45], bandColor: shd("#cdb894", 0.25), bandW: 1.4 });
      k.flat(() => {
        k.ell(w.top[0], w.top[1], w.R * 0.8, w.R * 0.39, "#1e4f7a", { ns: true });
        k.glow(w.top[0], w.top[1], 16, 7, C.eth, 0.85);
      });
      // ETH bubbling up out of the well
      for (let i = 0; i < 3; i++) {
        k.g("anim-rise", () => k.ethGem(w.top[0] - 7 + i * 7, w.top[1] - 4 - (i % 2) * 3, 5, { sw: 1.2 }), { st: `animation-duration:3s;animation-delay:-${i}s` });
      }
      // posts, crank and roof
      for (const sx of [-1, 1]) k.line([P(sx * 12, 2 - sx * 12, 26), P(sx * 12, 2 - sx * 12, 66)], C.woodD, 3);
      const ax = [P(-12, 14, 54), P(12, -10, 54)];
      k.line(ax, C.woodL, 2.2);
      const rp = P(0, 2, 54);
      k.line([rp, [rp[0], rp[1] + 22]], "#e8d6a8", 1, { noink: true });
      // hover: the bucket comes up full of ETH
      k.g("act-revenue-bucket", () => {
        const q = [rp[0], rp[1] + 24];
        k.ethGem(q[0] - 2.4, q[1] - 5, 5.4, { sw: 1.2 });
        k.ethGem(q[0] + 3.6, q[1] - 3.6, 4.2, { sw: 1.2 });
        k.poly([[q[0] - 6, q[1]], [q[0] + 6, q[1]], [q[0] + 5, q[1] + 8], [q[0] - 5, q[1] + 8]], C.woodL, { sw: 1.4 });
        k.flat(() => k.stroke([[q[0] - 5.6, q[1] + 3.4], [q[0] + 5.6, q[1] + 3.4]], C.iron, 1.2));
      });
      k.g("act-spin", () => {
        const c = ax[1];
        k.pivot(c[0] + 4, c[1], 7);
        k.line([c, [c[0] + 6, c[1] + 2], [c[0] + 9, c[1] - 4]], C.iron, 1.8);
      });
      k.gableY(-14, -12, 66, 28, 28, 16, roofT, wood, { ov: 4, rows: [0.5] });
      const gf = P(14, 2, 70);
      k.sendCoin(gf[0] - 1, gf[1], 4.2);
      // the epoch hourglass on the ridge: it flips every round
      const hg = P(0, 2, 82);
      k.line([hg, [hg[0], hg[1] - 5]], C.goldD, 2.4);
      k.g("anim-revenue-epoch", () => {
        const c = [hg[0], hg[1] - 17], z = 1.3;
        const q = (x, y) => `${r1(c[0] + x * z)} ${r1(c[1] + y * z)}`;
        k.pivot(c[0], c[1], 11 * z);
        k.path(`M${q(-6, -8)}L${q(6, -8)}Q${q(6, -2)} ${q(1.2, 0)}Q${q(6, 2)} ${q(6, 8)}L${q(-6, 8)}Q${q(-6, 2)} ${q(-1.2, 0)}Q${q(-6, -2)} ${q(-6, -8)}Z`, C.diaL, { sw: 1.4 });
        k.flat(() => {
          k.path(`M${q(-3, -4.6)}L${q(3, -4.6)}Q${q(2, -1.6)} ${q(0, -1)}Q${q(-2, -1.6)} ${q(-3, -4.6)}Z`, C.lime2, { ns: true });
          k.path(`M${q(-5.4, 7.6)}Q${q(0, 2)} ${q(5.4, 7.6)}Z`, C.lime2, { ns: true });
          k.stroke([[c[0], c[1]], [c[0], c[1] + 5 * z]], C.lime2, 1.2);
        });
        for (const dy of [-9, 9]) k.path(`M${q(-7.5, dy - 1.4)}L${q(7.5, dy - 1.4)}L${q(7.5, dy + 1.4)}L${q(-7.5, dy + 1.4)}Z`, C.gold, { sw: 1.4 });
      });
      k.spark(bx - 28, by - 8, 4, C.diaL);
    },
  },

  pol: {
    name: "POL Reservoir",
    region: "valley",
    concept: "A concrete dam holding back a reservoir of liquidity where $SEND coins and ETH gems float; a gold hopper on the crest buys $SEND into it, spillways pour into the river, and the dam's center is a round vault-door sluice.",
    size: [300, 270], plate: [114, 88], mass: [96, 40, 40], wall: "#c9ccd6",
    css: POL_CSS,
    body(k) {
      const con = mat("#c9ccd6", 0.2, 0.34);
      const bank = mat("#7b5a3c", 0.22, 0.34);
      // the reservoir: liquidity, SEND and ETH afloat
      k.box(-56, -44, 0, 112, 38, 22, bank, { ct: C.water });
      k.flat(() => {
        const s = (x, y) => P(x, y, 22);
        k.wpoly([[-56, -44, 22], [56, -44, 22], [56, -39, 22], [-56, -39, 22]], C.greenL, { ns: true });
        k.stroke([s(-48, -30), s(40, -30)], C.waterL, 1.6, { op: 0.7, dash: "8 12", cls: "anim-flow" });
        k.stroke([s(-40, -18), s(48, -18)], C.waterL, 1.6, { op: 0.7, dash: "8 12", cls: "anim-flow", st: "animation-delay:-.6s" });
      });
      for (const [x, y] of [[-30, -24], [6, -32], [30, -16], [-8, -14]]) {
        const p = P(x, y, 22);
        k.sendCoin(p[0], p[1], 4.4, { squash: 0.5 });
      }
      for (const [x, y] of [[-18, -34], [20, -26], [44, -34]]) {
        const p = P(x, y, 22);
        k.ethGem(p[0], p[1] - 3, 4, { sw: 1.2 });
      }
      // the river below the dam
      k.wpoly([[-48, 6, 0], [57, 6, 0], [57, 28, 0], [-48, 28, 0]], C.water, { nol: true });
      k.flat(() => {
        k.stroke([P(-44, 17, 0), P(54, 17, 0)], C.waterL, 1.6, { op: 0.75, dash: "6 10", cls: "anim-flow" });
        k.stroke([P(-48, 28, 0), P(57, 28, 0)], C.waterL, 1.4, { op: 0.9 });
      });
      // the dam
      const DH = 32;
      const d = k.box(-57, -6, 0, 114, 10, DH, con);
      k.flat(() => { for (let u = 8; u < 112; u += 14) if (Math.abs(u + 1.2 - 57) > 16) k.fq(d.L, u, 0, u + 2.4, DH, con.r, { ns: true, op: 0.45 }); });
      for (const u of [18, 96]) {
        k.fq(d.L, u, 19, u + 12, 24, "#2a3542");
        k.flat(() => {
          k.fq(d.L, u + 1, 0, u + 11, 20, k.grad([[0, "#ffffff", 0.9], [1, C.waterL, 0.95]]), { ns: true });
          k.fstroke(d.L, [[u + 6, 19], [u + 6, 0]], C.water, 5, { dash: "5 6", cls: "anim-flow", op: 0.85 });
          const f = d.L(u + 6, 0);
          for (const [dx, dy, r] of [[-6, 2, 3.4], [0, 3.6, 4.4], [6, 2, 3.4]]) k.circ(f[0] + dx, f[1] + dy, r, "#ffffff", { sw: 1.1 });
        });
      }
      // the sluice: a round vault door in the dam (it opens on hover)
      const F = d.L, cu = 57, cv = 15;
      k.fcirc(F, cu, cv, 14.6, C.brass, {}, 26);
      k.fcirc(F, cu, cv, 12, "#1b2b3a", {}, 26);
      k.g("act-pol-gush", () => k.flat(() => {
        k.fq(F, cu - 6, 0, cu + 6, cv, k.grad([[0, "#ffffff", 0.95], [1, C.waterL, 0.9]]), { ns: true });
        const f = F(cu, 0);
        for (const [dx, dy, r] of [[-8, 3, 4], [0, 5, 5.4], [8, 3, 4]]) k.circ(f[0] + dx, f[1] + dy, r, "#ffffff", { sw: 1.1 });
      }));
      faceG(k, F, "act-open", () => {
        k.fcirc((u, v) => [u, -v], cu, cv, 12, lit("#9aa3b8", 0.15), { sw: 1.8, nol: true }, 26);
        k.flat(() => {
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            k.circ(cu + 10 * Math.cos(a), -cv + 10 * Math.sin(a), 0.9, C.steelD, { ns: true });
          }
        });
        k.g("act-spin", () => {
          k.pivot(cu, -cv, 8.4);
          let sd = "";
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI + 0.3;
            sd += `M${r1(cu - 7.4 * Math.cos(a))} ${r1(-cv - 7.4 * Math.sin(a))}L${r1(cu + 7.4 * Math.cos(a))} ${r1(-cv + 7.4 * Math.sin(a))}`;
          }
          k.path(sd, "none", { sc: INK, sw: 4.4 });
          k.path(sd, "none", { sc: C.gold, sw: 2.4 });
          k.circ(cu, -cv, 2.6, C.goldL, { sw: 1.2 });
        });
      });
      // walkway rail
      k.flat(() => {
        for (let x = -54; x <= 54; x += 6) k.stroke([P(x, 4, DH), P(x, 4, DH + 4)], C.iron, 1.2);
        k.stroke([P(-56, 4, DH + 4), P(56, 4, DH + 4)], C.iron, 1.6);
      });
      // the hopper on the crest, buying SEND into the reservoir
      for (const x of [-42, -30]) k.line([P(x, -1, DH), P(x, -1, DH + 14)], C.iron, 2.2);
      k.line([P(-36, -1, DH + 10), P(-36, -16, 23)], C.goldD, 3.2);
      frustum(k, -36, -1, DH + 12, 3.4, 11, 14, gold, [[0.72, 0.84, C.goldD]]);
      const hp = P(-36, -1, DH + 26);
      k.flat(() => {
        k.ell(hp[0], hp[1], 15.6, 7.8, "#6a4210", { ns: true });
        k.ell(hp[0] - 1, hp[1] + 1, 10.4, 4.8, C.lime2, { ns: true });
        k.sMark(hp[0] - 1, hp[1] + 0.8, 2.6, C.limeD, 0.5);
      });
      for (let i = 0; i < 2; i++) {
        k.g("anim-pol-buy", () => k.sendCoin(hp[0] + (i ? 4 : -3), hp[1] - 8 - i * 6, 4.6), { st: `animation-delay:-${(i * 1.3).toFixed(1)}s` });
      }
      // level gauge
      const gp = P(52, -8, 22);
      k.line([gp, [gp[0], gp[1] - 30]], C.iron, 3);
      k.flat(() => { for (let i = 0; i < 5; i++) k.stroke([[gp[0] + 1.5, gp[1] - 5 - i * 5.6], [gp[0] + 6, gp[1] - 5 - i * 5.6]], i < 4 ? C.lime2 : C.dia, 1.8); });
    },
  },

  feeRouter: {
    name: "The Fee Mill",
    region: "valley",
    concept: "A round stone grain mill that sorts the fees: a chute pours $SEND into the gold hopper on top, the millstones grind beneath it, and three chutes carry the coins down into three carts (stakers in lime, protocol liquidity in blue, treasury in gold).",
    size: [290, 300], plate: [100, 92], mass: [56, 48, 70], wall: "#cdb894",
    css: FEE_CSS,
    body(k) {
      const X = -10, Y = -16;
      const millM = mat("#cdb894", 0.24, 0.34), grind = mat("#9d97ad", 0.26, 0.36);
      // the right-hand cart sits behind the tower's chute
      const coinsIn = (c) => (p) => {
        k.ell(p[0], p[1] - 1, 9, 4.4, shd(c, 0.1), { sw: 1.4 });
        k.flat(() => k.ell(p[0] - 2, p[1] - 2.2, 4.6, 2, lit(c, 0.45), { ns: true }));
      };
      cart(k, 36, -18, C.gold, coinsIn(C.gold));
      // the mill tower
      const t = k.cyl(X, Y, 0, 17, 30, millM, { bands: [0.5], bandColor: shd("#cdb894", 0.3), bandW: 1.4 });
      const tb = P(X, Y, 0);
      k.path(`M${r1(tb[0] - 6)} ${r1(tb[1] + 22)}L${r1(tb[0] - 6)} ${r1(tb[1] + 10)}Q${r1(tb[0] - 1)} ${r1(tb[1] + 3)} ${r1(tb[0] + 4)} ${r1(tb[1] + 10)}L${r1(tb[0] + 4)} ${r1(tb[1] + 23.5)}Z`, C.woodD, { sw: 1.6 });
      void t;
      // the millstones, the shaft and the hopper
      k.slab(X, Y, 30, 18, 4, stone);
      k.cyl(X, Y, 34, 14, 6, grind);
      const ms = P(X, Y, 40);
      k.ell(ms[0], ms[1], 14 * 1.414, 7 * 1.414, grind.t);
      k.flat(() => {
        k.path(`M${r1(ms[0] - 19.8)} ${r1(ms[1] + 3)}A19.8 9.9 0 0 0 ${r1(ms[0] + 19.8)} ${r1(ms[1] + 3)}`, "none", { sc: shd("#9d97ad", 0.45), sw: 2, dash: "3 4", cls: "anim-feeRouter-grind" });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.4;
          k.stroke([[ms[0] + 5 * Math.cos(a), ms[1] + 2.5 * Math.sin(a)], [ms[0] + 17 * Math.cos(a), ms[1] + 8.5 * Math.sin(a)]], grind.lo, 1.2, { op: 0.7 });
        }
      });
      for (const sx of [-1, 1]) k.line([P(X + sx * 9, Y - sx * 9, 40), P(X + sx * 9, Y - sx * 9, 58)], C.woodD, 2.4);
      k.line([P(X, Y, 40), P(X, Y, 50)], C.iron, 3);
      k.g("act-shake", () => {
        frustum(k, X, Y, 48, 3.6, 13, 18, gold, [[0.7, 0.82, C.goldD]]);
        const hp = P(X, Y, 66);
        k.flat(() => {
          k.ell(hp[0], hp[1], 18.4, 9.2, "#6a4210", { ns: true });
          k.ell(hp[0] - 1, hp[1] + 1, 12, 5.4, C.lime2, { ns: true });
          k.sMark(hp[0] - 1, hp[1] + 0.6, 2.8, C.limeD, 0.5);
        });
      });
      // fees pour in down a chute from a trestle bin
      const ci = P(27, -44, 92), co = P(X + 4, Y - 6, 72);
      for (const x of [22, 32]) k.line([P(x, -44, 0), P(x, -44, 90)], C.woodD, 2.4);
      k.flat(() => {
        for (let z = 6; z < 80; z += 21) {
          k.stroke([P(22, -44, z), P(32, -44, z + 21)], C.woodD, 1.6);
          k.stroke([P(32, -44, z), P(22, -44, z + 21)], C.woodD, 1.6);
        }
      });
      k.line([ci, co], C.wood, 6.4);
      k.flat(() => k.stroke([ci, co], C.lime2, 3.4, { dash: "0.1 6", cls: "anim-feeRouter-in" }));
      k.flat(() => k.path(`M${r1(co[0])} ${r1(co[1])}L${r1(co[0] - 1)} ${r1(co[1] + 8)}`, "none", { sc: C.lime2, sw: 3.4, dash: "0.1 5", cls: "anim-feeRouter-in" }));
      const bin = k.box(20, -50, 88, 14, 12, 9, gold);
      k.flat(() => {
        k.wpoly([[21.5, -48.5, 97.1], [32.5, -48.5, 97.1], [32.5, -39.5, 97.1], [21.5, -39.5, 97.1]], "#6a4210", { ns: true });
        const tp = P(27, -44, 97.4);
        k.ell(tp[0], tp[1] + 0.6, 8.4, 4, C.lime2, { ns: true });
      });
      void bin;
      // three chutes split the flow into three carts
      const chute = (from, to, col, delay) => {
        k.line([from, to], C.wood, 6.4);
        k.flat(() => k.stroke([from, to], col, 3.4, { dash: "0.1 6", cls: "anim-feeRouter-out", st: `animation-delay:-${delay}s` }));
      };
      chute(P(X + 12, Y + 12, 22), P(30, -14, 15), C.gold, 0.4);
      cart(k, -14, 30, C.lime2, coinsIn(C.lime2));
      cart(k, 24, 24, C.dia, coinsIn(C.dia));
      chute(P(X - 2, Y + 16, 22), P(-12, 26, 15), C.lime2, 0);
      chute(P(X + 8, Y + 15, 22), P(20, 20, 15), C.dia, 0.8);
      // the sorted coins hop in the carts on hover
      k.g("act-pop", () => {
        for (const [x, y, c] of [[-14, 30, C.lime2], [24, 24, C.dia]]) {
          const p = P(x, y, 14);
          if (c === C.lime2) k.sendCoin(p[0] + 2, p[1] - 4, 4.6);
          else k.ethGem(p[0] + 1, p[1] - 5, 5, { sw: 1.2 });
        }
      });
    },
  },

  staking: {
    name: "Staking Temple",
    region: "valley",
    concept: "A three-tier jade pagoda behind a torii gate that is chained shut with a gold padlock; on its peak a lime veSEND crystal glows and pulses, brighter the longer you lock.",
    size: [270, 380], plate: [94, 94], mass: [66, 66, 130], wall: C.cream,
    css: STAKE_CSS,
    body(k) {
      const base = mat("#b3abc2", 0.22, 0.34), wallM = mat("#f3e7cf", 0.15, 0.3), jade = mat("#2aa08a", 0.28, 0.36);
      const O = -8;
      k.slab(O, O, 0, 33, 6, base);
      k.box(4, 4, 0, 16, 16, 3, base);
      const t1 = k.box(O - 20, O - 20, 6, 40, 40, 22, wallM);
      k.flat(() => {
        for (const u of [0, 37.5]) {
          k.fq(t1.L, u, 0, u + 2.5, 22, C.plum, { ns: true });
          k.fq(t1.R, u, 0, u + 2.5, 22, shd(C.plum, 0.2), { ns: true });
        }
      });
      const mg = t1.L(20, 10);
      k.glow(mg[0], mg[1], 16, 14, C.lime2, 0.55);
      k.fcirc(t1.L, 20, 10, 8.4, C.plum, {}, 24);
      k.fcirc(t1.L, 20, 10, 6.4, "#e6ff8a", { ns: true }, 24);
      k.win(t1.R, 9, 8, 7, 9, { glass: C.lime2, frame: C.plum });
      k.win(t1.R, 25, 8, 7, 9, { glass: C.lime2, frame: C.plum });
      pagoda(k, 20, 28, 9, 12, jade, O, O);
      const t2 = k.box(O - 13, O - 13, 37, 26, 26, 18, wallM);
      k.win(t2.L, 9, 5, 8, 8, { glass: C.lime2, frame: C.plum });
      k.win(t2.R, 9, 5, 8, 8, { glass: C.lime2, frame: C.plum });
      pagoda(k, 13, 55, 7, 10, jade, O, O);
      const t3 = k.box(O - 8, O - 8, 62, 16, 16, 13, wallM);
      k.win(t3.L, 5, 3, 6, 6, { glass: C.lime2, frame: C.plum, plain: true });
      const c3 = pagoda(k, 8, 75, 6, 9, jade, O, O);
      // the veSEND crystal on the peak: it glows brighter the longer you lock
      const a = c3[3];
      k.line([[a[0], a[1] + 1], [a[0], a[1] - 9]], C.gold, 3);
      k.ell(a[0], a[1] - 8, 8, 3.2, C.gold, { sw: 1.4 });
      const cc = [a[0], a[1] - 24];
      k.glow(cc[0], cc[1], 20, 24, C.lime2, 0.8, { cls: "anim-glow" });
      k.g("anim-pulse act-staking-flare", () => {
        k.poly([[cc[0], cc[1] - 17], [cc[0] + 8, cc[1] - 3], [cc[0] + 5, cc[1] + 13], [cc[0] - 5, cc[1] + 13], [cc[0] - 8, cc[1] - 3]], C.lime2, { sw: 1.6 });
        k.flat(() => {
          k.poly([[cc[0], cc[1] - 17], [cc[0] + 8, cc[1] - 3], [cc[0] + 5, cc[1] + 13], [cc[0] + 1, cc[1] + 13], [cc[0] + 1.5, cc[1] - 3]], C.limeD, { ns: true, op: 0.75 });
          k.poly([[cc[0], cc[1] - 17], [cc[0] - 8, cc[1] - 3], [cc[0] - 3, cc[1] - 3]], "#f2ffb0", { ns: true });
          k.stroke([[cc[0] - 8, cc[1] - 3], [cc[0] + 8, cc[1] - 3]], "#ffffff", 1, { op: 0.7 });
          k.sMark(cc[0] - 1, cc[1] + 3, 3.2, C.limeDD);
        });
      }, { st: "animation-duration:3s" });
      k.spark(cc[0] + 14, cc[1] - 14, 4, "#f2ffb0");
      // the torii gate, chained and padlocked
      const gl = P(20, 44, 0), gr = P(44, 20, 0), H = 30;
      const plum = mat(C.plum, 0.26, 0.36);
      for (const g of [gl, gr]) {
        k.poly([[g[0] - 3.2, g[1]], [g[0] + 3.2, g[1]], [g[0] + 2.6, g[1] - H], [g[0] - 2.6, g[1] - H]], plum.l);
        k.flat(() => k.poly([[g[0] + 0.8, g[1]], [g[0] + 3.2, g[1]], [g[0] + 2.6, g[1] - H], [g[0] + 0.8, g[1] - H]], plum.r, { ns: true }));
        k.poly([[g[0] - 4.4, g[1] + 1], [g[0] + 4.4, g[1] + 1], [g[0] + 4.4, g[1] - 4], [g[0] - 4.4, g[1] - 4]], C.ink3);
      }
      const y1 = gl[1] - H + 6, y0 = gl[1] - H - 2, mid0 = (gl[0] + gr[0]) / 2;
      k.poly([[gl[0] - 8, y1], [gr[0] + 8, y1], [gr[0] + 8, y1 + 4], [gl[0] - 8, y1 + 4]], plum.l);
      const kw = 20;
      k.path(`M${r1(gl[0] - kw)} ${r1(y0 - 6)}Q${r1(gl[0])} ${r1(y0 + 1)} ${r1(mid0)} ${r1(y0)}Q${r1(gr[0])} ${r1(y0 + 1)} ${r1(gr[0] + kw)} ${r1(y0 - 6)}L${r1(gr[0] + kw - 2)} ${r1(y0 + 2)}Q${r1(gr[0])} ${r1(y0 + 5.4)} ${r1(mid0)} ${r1(y0 + 4.8)}Q${r1(gl[0])} ${r1(y0 + 5.4)} ${r1(gl[0] - kw + 2)} ${r1(y0 + 2)}Z`, C.plum, { sw: 1.8 });
      k.flat(() => k.stroke([[gl[0] - kw + 2, y0 - 3.4], [gl[0], y0 + 0.2], [mid0, y0 - 0.4], [gr[0], y0 + 0.2], [gr[0] + kw - 2, y0 - 3.4]], C.goldL, 1.6));
      k.poly([[mid0 - 4, y1 - 0.5], [mid0 + 4, y1 - 0.5], [mid0 + 4, y0 + 4], [mid0 - 4, y0 + 4]], C.gold, { sw: 1.4 });
      const mid = [(gl[0] + gr[0]) / 2, gl[1] - 17];
      k.g("act-shake", () => {
        k.chain([[gl[0] + 3, y1 + 6], mid, [gr[0] - 3, gl[1] - 3]], { link: 5.4, w: 1.8 });
        k.chain([[gr[0] - 3, y1 + 6], mid, [gl[0] + 3, gl[1] - 3]], { link: 5.4, w: 1.8 });
        padlock(k, mid[0], mid[1] + 2, 1.15);
      });
      lantern(k, gl[0] - 9, y1 + 5, C.lime2);
      lantern(k, gr[0] + 9, y1 + 5, C.lime2);
    },
  },

  farm: {
    name: "The Fields",
    region: "valley",
    concept: "A gold barn with cream X doors and a lime-domed silo beside rows of crops whose fruit are $SEND coins; the coins bob on their stalks, and a basket of harvested coins waits at the barn door.",
    size: [300, 290], plate: [112, 98], mass: [80, 70, 60], wall: "#e3a03a",
    css: FARM_CSS,
    body(k) {
      const soil = "#7a5534";
      k.flat(() => {
        k.wpoly([[-32, -8, 0], [18, -8, 0], [18, 44, 0], [-32, 44, 0]], soil, { ns: true });
        for (const y of [2, 15, 28, 41]) k.wpoly([[-30, y - 2.4, 0], [16, y - 2.4, 0], [16, y + 2.4, 0], [-30, y + 2.4, 0]], shd(soil, 0.25), { ns: true });
      });
      // the barn
      const gm = mat("#e3a03a", 0.24, 0.36), rf = mat("#2c6e6a", 0.26, 0.36);
      k.box(0, -46, 0, 38, 36, 22, gm);
      const prof = [[-4, 21], [40, 21, rf], [36, 33, rf], [18, 43, rf], [0, 33, rf]];
      const F = k.prismY(prof, -48, -8, rf, { front: gm.l });
      k.flat(() => k.stroke([F(-4, 21), F(0, 33), F(18, 43), F(36, 33), F(40, 21)], C.cream, 2.2));
      const Lf = k.face(0, -10, 0, 1, 0, 38, 22);
      k.fq(Lf, 10, 0, 28, 17, gm.lo);
      k.flat(() => {
        k.fstroke(Lf, [[10.5, 0.5], [27.5, 16.5]], C.cream, 2);
        k.fstroke(Lf, [[27.5, 0.5], [10.5, 16.5]], C.cream, 2);
        k.fstroke(Lf, [[19, 0], [19, 17]], C.cream, 1.6);
        k.fpoly(Lf, [[10, 0], [28, 0], [28, 17], [10, 17]], "none", { sc: C.cream, sw: 2.2 });
      });
      k.fq(Lf, 14, 26, 24, 34, "#3b2a1a");
      k.flat(() => k.fpoly(Lf, [[14, 26], [24, 26], [23, 30], [19, 32], [15, 29]], "#f2d06a", { ns: true }));
      const Rf = k.face(38, -10, 0, 0, -1, 36, 22);
      k.win(Rf, 8, 9, 8, 7, { frame: C.cream });
      k.win(Rf, 22, 9, 8, 7, { frame: C.cream });
      // the silo with its lime dome
      k.cyl(47, -32, 0, 10, 54, steelB, { bands: [0.25, 0.5, 0.75] });
      const dt = k.dome(47, -32, 54, 10, 14, lime);
      const sb = P(47, -22.5, 36);
      k.sendCoin(sb[0] - 2, sb[1], 6.4);
      void dt;
      // harvest basket at the barn door
      const hb = P(22, -4, 0);
      k.path(`M${r1(hb[0] - 8)} ${r1(hb[1] - 6)}L${r1(hb[0] + 8)} ${r1(hb[1] - 6)}L${r1(hb[0] + 6)} ${r1(hb[1] + 2)}L${r1(hb[0] - 6)} ${r1(hb[1] + 2)}Z`, C.woodL, { sw: 1.6 });
      k.sendCoin(hb[0] - 3, hb[1] - 9, 4);
      k.sendCoin(hb[0] + 3, hb[1] - 8, 4);
      // the coin crops: leafy plants whose fruit are $SEND coins (they bob, and pop on hover)
      const rows = [4, 20, 36];
      rows.forEach((y, r) => {
        const xs = r === 2 ? [-14, 4] : [-24, -8, 8];
        for (const x of xs) {
          const p = P(x, y, 0);
          k.flat(() => k.stroke([[p[0], p[1]], [p[0], p[1] - 12]], C.greenD, 2.4));
          const m = mat(r % 2 ? C.greenL : "#58a83a", 0.28, 0.4);
          k.sphere(p[0] - 5, p[1] - 7, 6.4, 5, m, { hi: false });
          k.sphere(p[0] + 5, p[1] - 8, 6.4, 5, m, { hi: false });
          k.sphere(p[0], p[1] - 12, 6.8, 5.6, m);
        }
        k.g(r % 2 ? "anim-farm-bob act-pop" : "anim-farm-bob2 act-pop", () => {
          for (const x of xs) {
            const p = P(x, y, 0);
            k.sendCoin(p[0] - 1, p[1] - 21, 5.8, { nol: true });
          }
        }, { st: `animation-delay:-${(r * 0.45).toFixed(2)}s` });
      });
      // fence along the field's front
      k.flat(() => {
        k.stroke([P(-28, 48, 7), P(18, 48, 7)], C.woodD, 3.4);
        k.stroke([P(-28, 48, 7), P(18, 48, 7)], C.woodL, 1.8);
        k.stroke([P(-28, 48, 3.5), P(18, 48, 3.5)], C.woodD, 3.4);
        k.stroke([P(-28, 48, 3.5), P(18, 48, 3.5)], C.woodL, 1.8);
        for (let x = -28; x <= 18; x += 11.5) {
          k.stroke([P(x, 48, 0), P(x, 48, 9)], C.woodD, 3.6);
          k.stroke([P(x, 48, 0.5), P(x, 48, 8.5)], C.woodL, 1.8);
        }
      });
    },
  },

  gauge: {
    name: "Town Hall",
    region: "valley",
    concept: "A cream town hall whose tower carries a giant gauge dial: colored pool sectors and a needle that wobbles as the votes come in, a gold cupola and lime flag above, and a pink ballot box on the steps.",
    size: [300, 330], plate: [108, 90], mass: [80, 48, 100], wall: "#f1e8d4",
    css: GAUGE_CSS,
    body(k) {
      const b = k.box(-44, -34, 0, 84, 42, 26, cream);
      for (const u of [6, 18, 58, 70]) k.win(b.L, u, 11, 7, 10, { arch: true });
      for (const u of [8, 28]) k.win(b.R, u, 11, 8, 10, { arch: true });
      k.flat(() => { k.fq(b.L, 0, 8, 84, 9.5, shd("#f1e8d4", 0.15), { ns: true }); });
      k.hip(-44, -34, 26, 84, 42, 16, roofB, { ov: 5 });
      // the tower
      const t = k.box(-14, -22, 26, 28, 26, 40, cream);
      k.flat(() => { k.fq(t.L, 0, 37, 28, 40, C.gold, { ns: true }); k.fq(t.R, 0, 37, 26, 40, C.goldD, { ns: true }); });
      k.win(t.R, 9, 6, 8, 12, { arch: true });
      k.box(-16, -24, 66, 32, 30, 4, cream);
      k.cyl(0, -9, 70, 10, 10, cream, { bands: [0.5] });
      const top = k.dome(0, -9, 80, 11, 17, gold);
      k.line([top, [top[0], top[1] - 18]], C.woodD, 2);
      k.g("anim-flag", () => {
        const p = [top[0], top[1] - 18];
        k.poly([p, [p[0] + 18, p[1] + 2], [p[0] + 14, p[1] + 6], [p[0] + 18, p[1] + 11], [p[0], p[1] + 10]], C.lime2);
        k.flat(() => k.sMark(p[0] + 7, p[1] + 5.4, 2.6, C.limeDD));
      }, { st: "transform-origin:0% 50%" });
      // the giant gauge dial on the tower
      const c = t.L(14, 22), R = 19;
      k.line([[c[0], c[1] - R + 2], [c[0], c[1] - R - 4]], C.iron, 2);
      k.circ(c[0], c[1], R + 2.6, C.gold, { sw: 2 });
      k.flat(() => k.circ(c[0], c[1], R, "#2b3150", { ns: true }));
      const zones = [[C.dia, 180, 225], [C.pink, 225, 270], [C.gold, 270, 310], [C.lime2, 310, 360]];
      k.flat(() => {
        for (const [col, a0, a1] of zones) {
          const pts = [[c[0], c[1]], ...arcPts(c[0], c[1], R - 2, R - 2, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180, 6)];
          k.poly(pts, col, { sc: INK, sw: 1.2 });
        }
        k.circ(c[0], c[1], R * 0.42, "#2b3150", { ns: true });
        k.poly([[c[0] - R + 1, c[1]], [c[0] + R - 1, c[1]], [c[0] + R - 1, c[1] + 1.4], [c[0] - R + 1, c[1] + 1.4]], INK, { ns: true });
        for (let i = 0; i <= 8; i++) {
          const a = Math.PI + (Math.PI * i) / 8;
          k.stroke([[c[0] + Math.cos(a) * (R + 1), c[1] + Math.sin(a) * (R + 1)], [c[0] + Math.cos(a) * (R - 3), c[1] + Math.sin(a) * (R - 3)]], "#ffffff", 1, { op: 0.8 });
        }
      });
      k.g("anim-gauge-needle act-gauge-swing", () => {
        k.pivot(c[0], c[1], R - 2);
        k.poly([[c[0] - 2, c[1] + 1], [c[0] + 1, c[1] - R + 3], [c[0] + 2, c[1] + 1]], C.cream, { sw: 1.4 });
        k.circ(c[0], c[1], 3.4, C.lime2, { sw: 1.4 });
      });
      // the porch and the ballot box on the steps
      k.box(-14, 8, 0, 28, 10, 3, cream);
      for (const x of [-11, 11]) k.cyl(x, 15, 3, 2.4, 21, cream);
      k.box(-16, 6, 24, 32, 12, 3, cream);
      k.flat(() => k.wpoly([[-16, 18, 27.1], [16, 18, 27.1], [16, 12, 27.1], [-16, 12, 27.1]], C.pink, { ns: true, op: 0.9 }));
      k.door(b.L, 37, 14, 19, { lit: true, color: C.roofB, frame: C.gold });
      ballotBox(k, 22, 28, 0, 1.25);
      const bp = P(22, 28, 12);
      k.g("act-gauge-ballot", () => {
        k.poly([[bp[0] - 4, bp[1] - 1], [bp[0] + 4, bp[1] - 3.4], [bp[0] + 4, bp[1] - 14], [bp[0] - 4, bp[1] - 11.6]], "#ffffff", { sw: 1.2 });
        k.flat(() => k.stroke([[bp[0] - 2, bp[1] - 7], [bp[0], bp[1] - 5], [bp[0] + 2.6, bp[1] - 10]], C.limeD, 1.4));
      });
      k.flag(46, 2, 0, 40, C.pink, { emblem: C.cream });
    },
  },

  bribe: {
    name: "Bribe Tavern",
    region: "valley",
    concept: "A crooked purple-roofed tavern with a golden mug sign and a pink neon mug in the window; round the side, a hooded figure in the shady doorway holds out a jingling bag of $SEND toward a ballot box.",
    size: [280, 310], plate: [96, 90], mass: [60, 50, 70], wall: "#d8c3e6",
    css: BRIBE_CSS,
    body(k) {
      const wl = mat("#d8c3e6", 0.18, 0.32), rf = mat("#6b4c8a", 0.26, 0.36);
      const X0 = -40, X1 = 10, Y0 = -38, Y1 = 4, H = 29;
      const b = k.box(X0, Y0, 0, X1 - X0, Y1 - Y0, H, wl);
      timber(k, b.L, 50, H, [0, 17, 34, 50]);
      timber(k, b.R, 42, H, [0, 21, 42]);
      k.flat(() => k.fstroke(b.L, [[0, 4], [17, 22]], C.woodD, 2));
      k.door(b.L, 37, 10, 18, { lit: true });
      k.win(b.L, 5, 9, 10, 10, { glass: C.gold });
      k.win(b.L, 21, 9, 10, 10, { glass: C.gold });
      const nw = b.L(26, 14);
      k.flat(() => {
        const mug = `M${r1(nw[0] - 3)} ${r1(nw[1] - 3)}L${r1(nw[0] - 3)} ${r1(nw[1] + 4)}L${r1(nw[0] + 2)} ${r1(nw[1] + 6)}L${r1(nw[0] + 2)} ${r1(nw[1] - 1)}Z`;
        k.path(mug, "none", { sc: C.pink, sw: 3.6, op: 0.45, cls: "anim-glow" });
        k.path(mug, "none", { sc: "#ffe0f4", sw: 1.2 });
      });
      // the shady side door, ajar, with a violet glow inside
      k.fq(b.R, 25, 0, 36, 18, C.woodDD);
      k.fq(b.R, 26.5, 0, 34.5, 16.5, "#1a0f24");
      const sd = b.R(30.5, 8);
      k.flat(() => k.glow(sd[0], sd[1], 9, 12, C.vio, 0.6));
      k.fpoly(b.R, [[26.5, 0], [22.5, -2], [22.5, 14.5], [26.5, 16.5]], C.wood, { sw: 1.4 });
      // leaning chimney
      k.prismX([[-34, 27], [-26, 27], [-26, 69], [-34, 69]], -34, -26, stoneW);
      k.box(-35, -35, 63, 10, 10, 3, stoneW);
      // crooked roof: the ridge sags toward the right
      const ov = 5, x0 = X0 - ov, x1 = X1 + ov, yc = (Y0 + Y1) / 2, zr0 = H + 30, zr1 = H + 23;
      k.poly([P(x0, Y0 - ov, H - 3), P(x1, Y0 - ov, H - 5), P(x1, yc, zr1), P(x0, yc, zr0)], rf.t);
      k.poly([P(X1, Y0, H), P(X1, Y1, H), P(X1, yc, zr1 - 2)], wl.r);
      const fA = P(x0, Y1 + ov, H - 4), fB = P(x1, Y1 + ov, H - 6), R0 = P(x0, yc, zr0), R1 = P(x1, yc, zr1);
      k.poly([fA, fB, [fB[0], fB[1] + 4], [fA[0], fA[1] + 4]], rf.lo);
      k.path(`M${r1(fA[0])} ${r1(fA[1])}Q${r1((fA[0] + fB[0]) / 2)} ${r1((fA[1] + fB[1]) / 2 + 5)} ${r1(fB[0])} ${r1(fB[1])}L${r1(R1[0])} ${r1(R1[1])}Q${r1((R1[0] + R0[0]) / 2)} ${r1((R1[1] + R0[1]) / 2 + 4)} ${r1(R0[0])} ${r1(R0[1])}Z`, rf.l);
      k.flat(() => { for (const t of [0.33, 0.66]) k.stroke([lerp(fA, R0, t), lerp(fB, R1, t)], rf.r, 1.6); });
      const bB = P(x1, Y0 - ov, H - 5);
      k.poly([fB, R1, bB, [bB[0], bB[1] + 4], [R1[0], R1[1] + 4], [fB[0], fB[1] + 4]], rf.r);
      const ch = P(-30, -30, 69);
      k.smoke(ch[0] + 3, ch[1] - 8, { color: "#e0c8f0" });
      // the golden mug sign over the front door
      const sp = P(X0 + 15, Y1, 31), se = P(X0 + 15, Y1 + 10, 31);
      k.line([sp, se], C.iron, 2.2);
      k.g("anim-sway", () => {
        const s = [se[0] + 1, se[1] + 1];
        k.line([[s[0], s[1]], [s[0], s[1] + 4]], C.iron, 1, { noink: true });
        const m0 = [s[0], s[1] + 15];
        k.path(`M${m0[0] + 6} ${m0[1] - 6}Q${m0[0] + 13} ${m0[1] - 6} ${m0[0] + 12} ${m0[1]}Q${m0[0] + 11} ${m0[1] + 5} ${m0[0] + 6} ${m0[1] + 4}`, "none", { sc: C.goldD, sw: 3 });
        k.poly([[m0[0] - 7, m0[1] - 8], [m0[0] + 7, m0[1] - 8], [m0[0] + 6, m0[1] + 9], [m0[0] - 6, m0[1] + 9]], C.gold);
        k.flat(() => {
          k.poly([[m0[0] + 2.4, m0[1] - 8], [m0[0] + 7, m0[1] - 8], [m0[0] + 6, m0[1] + 9], [m0[0] + 2.4, m0[1] + 9]], C.goldD, { ns: true });
          k.stroke([[m0[0] - 3, m0[1] - 5], [m0[0] - 3, m0[1] + 6]], C.goldL, 1.8);
        });
        k.path(`M${m0[0] - 9} ${m0[1] - 7}Q${m0[0] - 10} ${m0[1] - 14} ${m0[0] - 3} ${m0[1] - 13}Q${m0[0]} ${m0[1] - 17} ${m0[0] + 4} ${m0[1] - 13}Q${m0[0] + 10} ${m0[1] - 14} ${m0[0] + 9} ${m0[1] - 7}Z`, "#fffaf0", { sw: 1.6 });
      });
      // barrels by the front
      k.barrel(-4, 16, 0, 1);
      k.barrel(6, 14, 0, 0.9);
      // the ballot box the bribe is meant for
      ballotBox(k, 34, 22, 0, 1.2);
      // the hooded figure in the side alley, holding out a bag of SEND
      const hf = P(24, -22, 0), z = 1.3;
      const q = (x, y) => `${r1(hf[0] + x * z)} ${r1(hf[1] + y * z)}`;
      k.ell(hf[0], hf[1] + 1, 13, 5, INK, { ns: true, op: 0.3, nol: true });
      k.path(`M${q(-9, 0)}Q${q(-10, -16)} ${q(-7, -24)}Q${q(-6, -34)} ${q(0, -35)}Q${q(7, -34)} ${q(7, -24)}Q${q(10, -16)} ${q(9, 0)}Q${q(0, 3)} ${q(-9, 0)}Z`, C.purpleD, { sw: 1.8 });
      k.flat(() => {
        k.path(`M${q(1, -34)}Q${q(7, -33)} ${q(7, -24)}Q${q(10, -16)} ${q(9, 0)}Q${q(4, 2)} ${q(2, 1)}Z`, shd(C.purpleD, 0.35), { ns: true });
        k.path(`M${q(-5.4, -21)}Q${q(-6, -30)} ${q(-1, -30.4)}Q${q(4, -30)} ${q(3.6, -21)}Q${q(-1, -18.6)} ${q(-5.4, -21)}Z`, "#0d0814", { ns: true });
        k.stroke([[hf[0] + 1 * z, hf[1] - 18 * z], [hf[0] + 2 * z, hf[1] - 2 * z]], shd(C.purpleD, 0.5), 1.2);
      });
      k.g("anim-blink", () => {
        k.flat(() => {
          k.circ(hf[0] - 3 * z, hf[1] - 25 * z, 1.4, C.lime2, { ns: true });
          k.circ(hf[0] + 0.8 * z, hf[1] - 25 * z, 1.4, C.lime2, { ns: true });
        });
      });
      k.line([[hf[0] - 5 * z, hf[1] - 16 * z], [hf[0] - 14 * z, hf[1] - 12 * z]], C.purpleD, 3.6);
      k.g("anim-bribe-jiggle act-bribe-hop", () => {
        const g = [hf[0] - 18 * z, hf[1] - 8 * z], y = (v) => r1(v);
        const Q = (x, yy) => `${y(g[0] + x * z)} ${y(g[1] + yy * z)}`;
        k.path(`M${Q(-6, 5)}Q${Q(-8, -3)} ${Q(-2, -6)}L${Q(-3, -9)}L${Q(3, -9)}L${Q(2, -6)}Q${Q(8, -3)} ${Q(6, 5)}Q${Q(0, 8)} ${Q(-6, 5)}Z`, C.gold, { sw: 1.6 });
        k.flat(() => {
          k.stroke([[g[0] - 3 * z, g[1] - 6.4 * z], [g[0] + 3 * z, g[1] - 6.4 * z]], C.goldD, 1.6);
          k.circ(g[0], g[1] + 0.5 * z, 3.6 * z, C.lime2, { ns: true });
          k.sMark(g[0], g[1] + 0.5 * z, 2.3 * z, INK);
        });
        k.sendCoin(g[0] + 7 * z, g[1] - 10 * z, 3.4);
      }, { st: "--bx:-10px;--by:26px" });
    },
  },

};
