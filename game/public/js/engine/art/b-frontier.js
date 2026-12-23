// The Frontier (the south isle across the strait): a neon boomtown of adobe,
// weathered boards, tin and red sandstone, false fronts and boardwalks, lit in
// pink and cyan neon.
import { C, INK, mat, lit, shd, mix } from "./palette.js";
import { P, ellD, r1, arcPts } from "./kit.js";
import { hot } from "./style.js";

export const PINK = "#ff7bd5";
export const CYAN = C.cyan;
export const LIME = C.lime2;
export const adobe = mat("#e8b48c", 0.18, 0.3);
export const sandst = mat("#d39868", 0.24, 0.34);
export const boards = mat("#b47a4e", 0.26, 0.36);
export const boardsD = mat("#8c5a3a", 0.26, 0.36);
export const tin = mat("#a9b4c8", 0.28, 0.36);
export const plum = mat("#6a3f8c", 0.26, 0.36);
export const steel = mat("#7d88a0", 0.26, 0.36);
export const iron = mat("#4a4f60", 0.3, 0.32);
export const gold = mat(C.gold, 0.28, 0.3);
export const brick = mat("#b8604e", 0.24, 0.34);
export const white = mat("#eef1f8", 0.12, 0.26);
export const rockM = mat("#b9705a", 0.26, 0.38);
export const teal = mat(C.roofT, 0.26, 0.36);
export const night = mat("#2e2446", 0.2, 0.34);
export const brass = mat("#c9a050", 0.26, 0.34);

// ---------- shared pieces ----------
/** Neon tube along a face polyline: soft glow, tube, hot core. */
export function tube(k, F, uvs, color, w = 2, glow = true) {
  k.flat(() => {
    k.fstroke(F, uvs, color, w + 4.5, { op: 0.28, cls: glow ? "anim-glow" : "" });
    k.fstroke(F, uvs, color, w);
    k.fstroke(F, uvs, "#ffffff", Math.max(0.8, w * 0.4), { op: 0.85 });
  });
}
/** Neon tube in screen coords. */
export function stube(k, pts, color, w = 2, glow = true) {
  k.flat(() => {
    k.stroke(pts, color, w + 4.5, { op: 0.28, cls: glow ? "anim-glow" : "" });
    k.stroke(pts, color, w);
    k.stroke(pts, "#ffffff", Math.max(0.8, w * 0.4), { op: 0.85 });
  });
}
/** A boomtown false front: a thin wall across the front at y, rising over the roof in steps. Returns F(x, z). */
export function facade(k, x0, x1, y, h, top, m, o = {}) {
  const w = x1 - x0, s = w * (o.step ?? 0.24), mid = h + (top - h) * 0.5;
  const prof = [[x0, 0], [x1, 0], [x1, mid], [x1 - s, mid], [x1 - s, top], [x0 + s, top], [x0 + s, mid], [x0, mid]];
  const F = k.prismY(prof, y - 3, y, m);
  k.flat(() => k.stroke(prof.slice(2).map(([x, z]) => P(x, y, z - 1.4)), o.trim || lit(m.l, 0.45), 1.6, { op: 0.9 }));
  return F;
}
/** Small iso cube in screen coords: front-bottom corner at (x, y), side a. */
export function scube(k, x, y, a, m) {
  k.poly([[x, y], [x - a, y - a / 2], [x - a, y - a * 1.5], [x, y - a]], m.l);
  k.poly([[x, y], [x + a, y - a / 2], [x + a, y - a * 1.5], [x, y - a]], m.r);
  k.poly([[x, y - a], [x - a, y - a * 1.5], [x, y - a * 2], [x + a, y - a * 1.5]], m.t);
}
export function padlock(k, x, y, s = 1, col = C.gold) {
  k.line(arcPts(x, y - 6 * s, 4 * s, 5.5 * s, Math.PI, Math.PI * 2, 8), "#c9d0de", 2 * s);
  k.poly([[x - 6 * s, y - 6 * s], [x + 6 * s, y - 6 * s], [x + 6 * s, y + 4 * s], [x - 6 * s, y + 4 * s]], col);
  k.flat(() => {
    k.poly([[x + 1.8 * s, y - 6 * s], [x + 6 * s, y - 6 * s], [x + 6 * s, y + 4 * s], [x + 1.8 * s, y + 4 * s]], shd(col, 0.3), { ns: true });
    k.circ(x, y - 2 * s, 1.4 * s, INK, { ns: true });
    k.poly([[x - 0.7 * s, y - 1.6 * s], [x + 0.7 * s, y - 1.6 * s], [x + 1 * s, y + 1.8 * s], [x - 1 * s, y + 1.8 * s]], INK, { ns: true });
  });
}
/** Vertical cylinder outline path (as kit.cyl draws it). */
export function cylD(cx, cy, z, r, h) {
  const R = r * 1.414, [bx, by] = P(cx, cy, z), ty = by - h;
  return { d: `M${r1(bx - R)} ${r1(ty)}L${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}L${r1(bx + R)} ${r1(ty)}A${r1(R)} ${r1(R / 2)} 0 0 1 ${r1(bx - R)} ${r1(ty)}Z`, bx, by, ty, R };
}
/** Cylinder with vertical stripes cB over cA. */
export function stripedCyl(k, cx, cy, z, r, h, cA, cB, n = 12) {
  const { d, bx, by, ty, R } = cylD(cx, cy, z, r, h);
  k.shaded(d, cA, () => {
    for (let i = 0; i < n; i += 2) {
      const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI;
      k.poly([...arcPts(bx, by, R, R / 2, a0, a1, 4), ...arcPts(bx, ty, R, R / 2, a1, a0, 4)], cB, { ns: true });
    }
    k.poly([[bx + R * 0.45, ty - R], [bx + R * 1.3, ty - R], [bx + R * 1.3, by + R], [bx + R * 0.45, by + R]], INK, { ns: true, op: 0.2 });
    k.poly([[bx - R * 0.8, ty - R], [bx - R * 0.62, ty - R], [bx - R * 0.62, by + R], [bx - R * 0.8, by + R]], "#ffffff", { ns: true, op: 0.25 });
  });
  return { bx, by, ty, R };
}
/** Cone with stripes; returns the apex. */
export function stripedCone(k, cx, cy, z, r, h, cA, cB, n = 12) {
  const R = r * 1.414, [bx, by] = P(cx, cy, z), ax = bx, ay = by - h;
  k.ell(bx, by + 1, R + 2, (R + 2) / 2, shd(cA, 0.5));
  k.shaded(`M${r1(ax)} ${r1(ay)}L${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}Z`, cA, () => {
    for (let i = 0; i < n; i += 2) k.poly([[ax, ay], ...arcPts(bx, by, R, R / 2, (i / n) * Math.PI, ((i + 1) / n) * Math.PI, 4)], cB, { ns: true });
    k.poly([[ax, ay - 2], [bx + R * 1.3, by + R], [bx + R * 0.25, by + R]], INK, { ns: true, op: 0.22 });
    k.poly([[ax, ay - 2], [bx - R * 0.5, by + R], [bx - R * 0.72, by + R]], "#ffffff", { ns: true, op: 0.3 });
  });
  return [ax, ay];
}
/** Seven-segment-ish digits for neon signs (0..1 box, y down). */
export const DIGIT = {
  0: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  1: [[[0.3, 0.2], [0.6, 0], [0.6, 1]]],
  3: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.25, 0.5], [1, 0.5]]],
};
export const HOURGLASS = [[[0, 0], [1, 0], [0, 1], [1, 1], [0, 0]]];

// ---------- first-half helpers (local) ----------
/** Seven-segment strokes for the neon countdowns (0..1 box, y down). */
const SEG7 = {
  0: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  2: [[[0, 0], [1, 0], [1, 0.5], [0, 0.5], [0, 1], [1, 1]]],
  3: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.2, 0.5], [1, 0.5]]],
  9: [[[1, 0.5], [0, 0.5], [0, 0], [1, 0], [1, 1], [0, 1]]],
};
/** Points of an ellipse (screen) whose rx axis points along angle ang (radians), from a0 to a1. */
const rell = (cx, cy, rx, ry, ang, n = 16, a0 = 0, a1 = Math.PI * 2) => {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  return Array.from({ length: n + (a1 - a0 < Math.PI * 2 - 0.01 ? 1 : 0) }, (_, i) => {
    const t = a0 + ((a1 - a0) * i) / n, x = rx * Math.cos(t), y = ry * Math.sin(t);
    return [cx + x * ca - y * sa, cy + x * sa + y * ca];
  });
};
/** A ripe (gold) $SEND coin seen face-on. */
const goldCoin = (k, x, y, r, o = {}) => k.sendCoin(x, y, r, { face: C.gold, edge: C.goldD, ...o });
/** An ETH gem in the kit's brand colours. */
const eth = (k, x, y, s, o) => k.ethGem(x, y, s, o);
const limeM = mat(C.lime2, 0.3, 0.36);
/** A slim chain along a screen polyline: an ink core, steel links, the link holes (reads at 120 px, stays light at 512). */
const slimChain = (k, pts, col = "#e4e9f2") => k.flat(() => {
  k.stroke(pts, INK, 5.4);
  k.stroke(pts, col, 3.2, { dash: "3.6 1.4" });
  k.stroke(pts, shd(col, 0.55), 0.9, { dash: "1.8 3.2", st: "stroke-dashoffset:-0.9" });
});
const leafM = mat("#4f9a3a", 0.3, 0.42);
const stucco = mat("#f1d9b0", 0.16, 0.3);

export const FRONTIER = {
  vesting: {
    name: "Vesting Orchard",
    region: "frontier",
    concept: "A giant hourglass stands over an orchard: lime $SEND sand still to vest waits in its top bulb and falls into a gold heap below, while trees grow from a bare sapling at the cliff to a big tree whose lime coins ripen to gold and drop into the claim basket.",
    size: [280, 300], plate: [98, 92], mass: [72, 60, 50], wall: "#b47a4e",
    css:
      `.anim-vesting-ripen{animation:vesting-ripen 6s ease-in-out infinite}` +
      `@keyframes vesting-ripen{0%,10%{opacity:0}55%,88%{opacity:1}100%{opacity:0}}` +
      `.anim-vesting-fall{animation:vesting-fall 6s ease-in infinite}` +
      `@keyframes vesting-fall{0%,52%{transform:translateY(0);opacity:0}56%{opacity:1}74%{transform:translateY(19px);opacity:1}86%,100%{transform:translateY(19px);opacity:0}}` +
      `.act-vesting-shake{transform-box:fill-box;transform-origin:50% 100%}` +
      `${hot(".act-vesting-shake")}{animation:vesting-shake .45s ease-in-out infinite}` +
      `@keyframes vesting-shake{0%,100%{transform:rotate(0)}25%{transform:rotate(-3deg)}75%{transform:rotate(3deg)}}` +
      `.act-vesting-rain{opacity:0}` +
      `${hot(".act-vesting-rain")}{animation:vesting-rain .9s ease-in infinite}` +
      `@keyframes vesting-rain{0%{transform:translateY(-4px);opacity:0}15%{opacity:1}80%{transform:translateY(20px);opacity:1}100%{transform:translateY(22px);opacity:0}}`,
    body(k) {
      // orchard furrows in the sand
      k.flat(() => {
        for (const [x0, x1, y] of [[-18, 44, 12], [-20, 40, 26], [-16, 30, 38]]) k.stroke([P(x0, y, 0), P(x1, y, 0)], shd("#e8b18a", 0.2), 2.6, { op: 0.55 });
        let d = "";
        for (const [x, y] of [[-8, 38], [4, 38], [16, 38], [26, 26], [-6, 12]]) {
          const [sx, sy] = P(x, y - 1, 0);
          d += `M${r1(sx)} ${r1(sy)}L${r1(sx)} ${r1(sy - 5)}M${r1(sx)} ${r1(sy - 2.5)}L${r1(sx - 2.6)} ${r1(sy - 4.6)}M${r1(sx)} ${r1(sy - 3.5)}L${r1(sx + 2.6)} ${r1(sy - 5.8)}`;
        }
        k.raw(`<path d="${d}" fill="none" stroke="${k.cf("#4f9a3a")}" stroke-width="1.5"/>`);
      });
      // ---- the giant hourglass on its plinth (back) ----
      const hx = -33, hy = -23;
      const pl = k.box(hx - 11, hy - 11, 0, 22, 22, 10, sandst);
      k.fq(pl.L, 1.5, 1.5, 20.5, 8.5, "#2a1d33", { sw: 1.2 });
      tube(k, pl.L, [[3, 3], [8, 3], [8, 4.6], [19, 7.4]], LIME, 1.1, false); // the vesting curve: cliff, then linear
      const capM = mat("#7a4a2c", 0.26, 0.36);
      k.cyl(hx, hy, 10, 11.5, 4, capM);
      const [bx, by] = P(hx, hy, 14), G = 50, ty = by - G, wy = by - G / 2, Rg = 12;
      const gd =
        `M${r1(bx - Rg)} ${r1(by)}Q${r1(bx - Rg - 1.5)} ${r1(wy + 8)} ${r1(bx - 2.2)} ${r1(wy + 1.4)}L${r1(bx - 2.2)} ${r1(wy - 1.4)}` +
        `Q${r1(bx - Rg - 1.5)} ${r1(wy - 8)} ${r1(bx - Rg)} ${r1(ty)}L${r1(bx + Rg)} ${r1(ty)}Q${r1(bx + Rg + 1.5)} ${r1(wy - 8)} ${r1(bx + 2.2)} ${r1(wy - 1.4)}` +
        `L${r1(bx + 2.2)} ${r1(wy + 1.4)}Q${r1(bx + Rg + 1.5)} ${r1(wy + 8)} ${r1(bx + Rg)} ${r1(by)}A${r1(Rg)} ${r1(Rg / 2)} 0 0 1 ${r1(bx - Rg)} ${r1(by)}Z`;
      k.shaded(gd, "#e4f6fc", () => {
        k.poly([[bx + 3, ty - 2], [bx + Rg + 3, ty - 2], [bx + Rg + 3, by + 8], [bx + 3, by + 8]], "#bfe0ee", { ns: true });
        // top bulb: lime sand, still to vest
        k.poly([[bx - 20, wy - 13], [bx + 20, wy - 13], [bx + 20, wy + 2], [bx - 20, wy + 2]], C.lime2, { ns: true });
        k.poly([[bx + 3, wy - 13], [bx + 20, wy - 13], [bx + 20, wy + 2], [bx + 3, wy + 2]], C.lime, { ns: true });
        k.ell(bx, wy - 13, 10, 2.6, lit(C.lime2, 0.45), { ns: true });
        // bottom bulb: the gold heap that has vested
        k.path(`M${r1(bx - 20)} ${r1(by + 8)}L${r1(bx - 20)} ${r1(by - 4)}Q${r1(bx - 7)} ${r1(by - 5)} ${r1(bx)} ${r1(by - 13)}Q${r1(bx + 7)} ${r1(by - 5)} ${r1(bx + 20)} ${r1(by - 4)}L${r1(bx + 20)} ${r1(by + 8)}Z`, C.gold, { ns: true });
        k.path(`M${r1(bx)} ${r1(by - 13)}Q${r1(bx + 7)} ${r1(by - 5)} ${r1(bx + 20)} ${r1(by - 4)}L${r1(bx + 20)} ${r1(by + 8)}L${r1(bx + 2)} ${r1(by + 8)}Z`, C.goldD, { ns: true, op: 0.55 });
        // glass glints
        k.poly([[bx - 8.5, ty + 3], [bx - 6, ty + 3], [bx - 7.5, wy - 7], [bx - 9.8, wy - 8]], "#ffffff", { ns: true, op: 0.75 });
        k.poly([[bx - 9.6, wy + 8], [bx - 7.2, wy + 7], [bx - 7.6, by - 7], [bx - 10, by - 6]], "#ffffff", { ns: true, op: 0.6 });
      });
      k.flat(() => k.stroke([[bx, wy], [bx, by - 12]], C.goldL, 1.6, { dash: "2.2 2.6", cls: "anim-flow" }));
      for (const s of [-1, 1]) k.line([[bx + s * 14.5, by + 3], [bx + s * 14.5, ty]], C.woodD, 2.6);
      k.cyl(hx, hy, 14 + G, 11.5, 4.5, capM);
      const R = 11.5 * 1.414;
      stube(k, arcPts(bx, by + 2, R, R / 2, 0.15, Math.PI - 0.15, 10), PINK, 1.2, false);
      stube(k, arcPts(bx, ty - 2.2, R, R / 2, 0.15, Math.PI - 0.15, 10), PINK, 1.2, false);
      // finial: a $SEND coin turning on top
      const fy = ty - 4.5;
      k.line([[bx, fy], [bx, fy - 6]], C.gold, 2);
      k.g("anim-coinspin", () => k.sendCoin(bx, fy - 13, 6.5));

      // ---- the orchard: the cliff (a bare sapling), a young tree, a ripe tree ----
      const tree = (x, y, s) => {
        const [tx, tyy] = P(x, y, 0);
        k.line([[tx, tyy], [tx, tyy - 12 * s]], C.woodD, 3 * s + 0.8);
        k.sphere(tx - 7 * s, tyy - 15 * s, 8.5 * s, 7.5 * s, leafM, { hi: false });
        k.sphere(tx + 7 * s, tyy - 16 * s, 8.5 * s, 7.5 * s, leafM, { hi: false });
        k.sphere(tx, tyy - 23 * s, 10.5 * s, 9.5 * s, leafM);
        return [tx, tyy];
      };
      const sp = P(-15, 27, 0);
      k.line([sp, [sp[0], sp[1] - 9]], C.woodD, 2.2);
      k.sphere(sp[0], sp[1] - 12, 5.5, 4.8, leafM);
      const mk = P(-19, 36, 0);
      k.line([mk, [mk[0], mk[1] - 15]], C.woodL, 1.8);
      k.poly([[mk[0], mk[1] - 15], [mk[0] + 8, mk[1] - 12.5], [mk[0], mk[1] - 10]], PINK, { sw: 1.2 });
      const yt = tree(8, 26, 1.02);
      for (const [dx, dy] of [[-9, -15], [8, -14], [1, -26]]) k.sendCoin(yt[0] + dx, yt[1] + dy, 3.6);
      // the ripe tree shakes on hover
      const bs = 1.62;
      const big = P(22, -14, 0);
      k.g("act-vesting-shake", () => {
        tree(22, -14, bs);
        for (const [dx, dy] of [[-10, -13], [-6, -27], [4, -18], [12, -24]]) goldCoin(k, big[0] + dx * bs, big[1] + dy * bs, 3.8);
        const rip = [[-1, -32], [-12, -21], [8, -11]];
        for (const [dx, dy] of rip) k.sendCoin(big[0] + dx * bs, big[1] + dy * bs, 3.8);
        k.g("anim-vesting-ripen", () => {
          for (const [dx, dy] of rip) goldCoin(k, big[0] + dx * bs, big[1] + dy * bs, 3.8, { nol: true });
        });
      });
      // the claim basket under it
      const bk = k.cyl(40, -8, 0, 6.5, 8, mat("#c98a52", 0.26, 0.36), { bands: [0.3, 0.65], bandColor: C.woodD, bandW: 1.3, cap: "#5a3620" });
      goldCoin(k, bk.top[0] - 3.5, bk.top[1] - 0.5, 3.6, { squash: 0.6 });
      goldCoin(k, bk.top[0] + 3.5, bk.top[1] + 0.5, 3.6, { squash: 0.6 });
      goldCoin(k, bk.top[0], bk.top[1] - 3, 3.6, { squash: 0.6 });
      // a ripe coin drops into the basket
      const dropX = bk.top[0], dropY = bk.top[1] - 22;
      k.g("anim-vesting-fall", () => goldCoin(k, dropX, dropY, 3.4));
      k.g("act-vesting-rain", () => {
        for (const [dx, dy] of [[-16, -4], [-4, -10], [6, -2]]) goldCoin(k, big[0] + dx, big[1] + dy - 10, 3.4);
      });
      k.spark(big[0] - 12, big[1] - 50, 4, C.goldL, { cls: "anim-twinkle" });
    },
  },

  airdrop: {
    name: "Airdrop Tower",
    region: "frontier",
    concept: "A pink lattice tower carrying a lime $SEND tank: a hatch in its side lets $SEND coins out on parachutes that drift down to a lime landing target, where the claimed coins pile up beside a Merkle-proof claim board.",
    size: [250, 420], plate: [88, 88], mass: [36, 36, 150], wall: "#8d98ad",
    css:
      `.act-airdrop-burst{opacity:0;transform-box:fill-box;transform-origin:50% 0%}` +
      `${hot(".act-airdrop-burst")}{animation:airdrop-burst 1.6s ease-out infinite}` +
      `@keyframes airdrop-burst{0%{transform:translate(var(--fx),var(--fy)) scale(.25);opacity:0}12%{opacity:1}80%{opacity:1}100%{transform:translate(0,14px) scale(1);opacity:0}}` +
      `.act-airdrop-hatch{transform-box:fill-box;transform-origin:0% 50%}` +
      `${hot(".act-airdrop-hatch")}{animation:airdrop-hatch .8s ease-in-out infinite alternate}` +
      `@keyframes airdrop-hatch{from{transform:rotate(0)}to{transform:rotate(-55deg)}}`,
    body(k) {
      const T = 112, c0 = -10, legC = "#e0609e";
      const at = (sx, sy, z) => {
        const r = 16 - 7 * (z / T);
        return P(c0 + sx * r, c0 + sy * r, z);
      };
      const leg = (sx, sy) => k.line([at(sx, sy, 0), at(sx, sy, T)], legC, 2.8);
      const braces = (a, b, col, w) => k.flat(() => {
        const zig = (p, q) => Array.from({ length: 7 }, (_, i) => at(...(i % 2 ? q : p), (i * T) / 6));
        k.stroke(zig(a, b), col, w);
        k.stroke(zig(b, a), col, w);
      });
      // the landing target painted on the ground
      const tg = [24, 18];
      k.flat(() => {
        for (const [r, col, op] of [[17, INK, 0.3], [15, C.lime2, 0.95], [11, INK, 0.8], [7, C.lime2, 1], [3, INK, 0.85]]) k.disc(tg[0], tg[1], 0, r, col, { ns: true, op });
      });
      // the tower
      leg(-1, -1);
      braces([-1, -1], [1, -1], shd(legC, 0.4), 1.3);
      braces([-1, -1], [-1, 1], shd(legC, 0.4), 1.3);
      leg(-1, 1);
      leg(1, -1);
      braces([-1, 1], [1, 1], legC, 1.6);
      braces([1, 1], [1, -1], shd(legC, 0.2), 1.6);
      leg(1, 1);
      k.box(c0 - 14, c0 - 14, T, 28, 28, 4, steel);
      k.flat(() => {
        const rim = [P(c0 - 14, c0 + 14, T + 4), P(c0 + 14, c0 + 14, T + 4), P(c0 + 14, c0 - 14, T + 4)];
        k.stroke(rim, PINK, 4.5, { op: 0.3 });
        k.stroke(rim, PINK, 1.6);
      });
      // the $SEND tank: lime, ink bands, the Send mark
      const tk = k.cyl(c0, c0, T + 4, 11, 26, limeM, { bands: [0.14, 0.86], bandColor: C.limeDD, bandW: 2 });
      const [ex, ey] = [tk.base[0] - 2, tk.base[1] - 7];
      k.circ(ex, ey, 7.6, INK, { sw: 1.4 });
      k.flat(() => {
        k.circ(ex, ey, 6.2, "none", { sc: C.lime2, sw: 1.1, nol: true });
        k.sMark(ex, ey, 4.4, C.lime2);
      });
      const ap = k.cone(c0, c0, T + 30, 13, 15, plum, { brim: 2 });
      k.glow(ap[0], ap[1] - 2, 13, 11, C.lime2, 0.8, { cls: "anim-glow" });
      k.flag(c0, c0, T + 45, 12, PINK, { pennant: true, w: 12, h: 8 });
      // the drop hatch on the tank's right side
      const hb = [tk.base[0] + tk.R - 1, tk.base[1] - 14];
      k.poly([[hb[0] - 3, hb[1] - 5], [hb[0] + 9, hb[1] - 2], [hb[0] + 9, hb[1] + 6], [hb[0] - 3, hb[1] + 5]], tin.r);
      k.flat(() => k.ell(hb[0] + 9, hb[1] + 2, 2, 4, INK, { ns: true }));
      k.g("act-airdrop-hatch", () => k.poly([[hb[0] + 9, hb[1] - 2.5], [hb[0] + 12, hb[1] - 1], [hb[0] + 12, hb[1] + 7], [hb[0] + 9, hb[1] + 6.5]], C.gold, { sw: 1.2 }));
      // coins drifting down on parachutes
      const pay = (r) => ({ payload: (px, py) => k.sendCoin(px, py + 1, r) });
      const drop = (cx, cy, s, col, delay) => k.g("anim-drop", () => k.parachute(cx, cy, s, col, pay(s * 0.45)), { st: `animation-delay:-${delay}s` });
      drop(50, -128, 12.5, C.lime2, 0);
      drop(-52, -104, 11.5, CYAN, 2);
      drop(58, -70, 11, PINK, 4);
      // hover: a burst out of the hatch
      const hx = hb[0] + 12, hy = hb[1] + 2;
      for (const [cx, cy, col] of [[30, -106, C.lime2], [74, -112, PINK], [62, -152, C.lime2]]) {
        k.g("act-airdrop-burst", () => k.parachute(cx, cy, 10, col, pay(4.6)), { st: `--fx:${r1(hx - cx)}px;--fy:${r1(hy - cy)}px` });
      }
      // the claim board: a Merkle tree with one lit proof path
      for (const y of [-11, -27]) k.line([P(32, y, 0), P(32, y, 12)], C.woodD, 2.2);
      const bd = k.box(31, -30, 10, 3, 22, 18, night);
      const F = bd.R;
      const N = { r: [11, 14.5], a: [5.5, 10], b: [16.5, 10], l0: [3, 4.5], l1: [8, 4.5], l2: [14, 4.5], l3: [19, 4.5] };
      k.flat(() => {
        for (const [p, q] of [["r", "a"], ["a", "l0"], ["a", "l1"], ["b", "l3"]]) k.fstroke(F, [N[p], N[q]], CYAN, 1.2, { op: 0.9 });
      });
      tube(k, F, [N.l2, N.b, N.r], PINK, 1.2, false);
      k.flat(() => {
        for (const [n, uv] of Object.entries(N)) k.fcirc(F, uv[0], uv[1], 1.5, n === "l2" || n === "b" || n === "r" ? PINK : CYAN, { ns: true }, 8);
      });
      // claimed coins on the target
      k.coinStack(tg[0] - 4, tg[1] + 2, 0, 3, 4.2);
      k.coinStack(tg[0] + 6, tg[1] - 3, 0, 2, 4.2);
      const cl = P(tg[0] + 3, tg[1] + 8, 0);
      k.path(`M${r1(cl[0] - 9)} ${r1(cl[1])}Q${r1(cl[0] - 6)} ${r1(cl[1] - 7)} ${r1(cl[0])} ${r1(cl[1] - 5)}Q${r1(cl[0] + 6)} ${r1(cl[1] - 8)} ${r1(cl[0] + 9)} ${r1(cl[1] - 1)}Q${r1(cl[0])} ${r1(cl[1] + 3)} ${r1(cl[0] - 9)} ${r1(cl[1])}Z`, C.lime2, { sw: 1.4 });
      k.flat(() => k.stroke([[cl[0] - 4, cl[1] - 4], [cl[0] - 2, cl[1] + 0.5]], C.limeD, 1.2));
    },
  },

  lockVault: {
    name: "Lock Vault",
    region: "frontier",
    concept: "The vault is a giant padlock: an iron block with a steel shackle arched over its roof, its double doors crossed with chains under a gold padlock, and a calendar tag hanging in the shackle counting the days down to the unlock in cyan neon.",
    size: [260, 300], plate: [92, 88], mass: [60, 50, 52], wall: "#4a4f60",
    css:
      `.anim-lockvault-a{animation:lockvault-a 6s steps(1,end) infinite}` +
      `@keyframes lockvault-a{0%{opacity:1}50%{opacity:0}}` +
      `.anim-lockvault-b{opacity:0;animation:lockvault-b 6s steps(1,end) infinite}` +
      `@keyframes lockvault-b{0%{opacity:0}50%{opacity:1}}`,
    body(k) {
      k.box(-28, -36, 0, 62, 56, 6, sandst);
      const b = k.box(-24, -32, 6, 54, 48, 44, iron);
      const F = b.L, Rf = b.R;
      k.flat(() => {
        // rivet rows and brass corner straps
        for (const v of [3, 41]) {
          k.fstroke(F, [[2.5, v], [52, v]], iron.hi, 1.9, { dash: "0.1 5" });
          k.fstroke(Rf, [[2.5, v], [46, v]], iron.t, 1.9, { dash: "0.1 5" });
        }
        k.fq(Rf, 0, 0, 2.6, 44, C.brass, { ns: true });
        k.fq(F, 51.4, 0, 54, 44, lit(C.brass, 0.15), { ns: true });
      });
      // the double doors
      const door = "#97a3bb";
      k.fq(F, 7, 0, 47, 34, C.brass);
      k.fq(F, 9.5, 0, 26.6, 31.5, door);
      k.fq(F, 27.4, 0, 44.5, 31.5, door);
      k.flat(() => {
        for (const [u0, u1] of [[9.5, 26.6], [27.4, 44.5]]) {
          k.fq(F, u0 + 2.5, 17.5, u1 - 2.5, 28.5, shd(door, 0.22), { sc: shd(door, 0.5), sw: 1 });
          k.fq(F, u0 + 2.5, 3, u1 - 2.5, 14.5, shd(door, 0.22), { sc: shd(door, 0.5), sw: 1 });
          k.fstroke(F, [[u0 + 1, 31], [u1 - 1, 31]], lit(door, 0.5), 1.2);
        }
        k.fstroke(F, [[27, 0], [27, 31.5]], INK, 1.6);
        k.fstroke(F, [[24.6, 11], [24.6, 20]], C.gold, 1.6);
        k.fstroke(F, [[29.4, 11], [29.4, 20]], C.gold, 1.6);
      });
      // lintel with a lime neon bar
      k.fq(F, 5.5, 34, 48.5, 38.5, C.brass);
      tube(k, F, [[8, 36.2], [46, 36.2]], LIME, 1.3, false);
      // the chains, crossed over both doors
      k.g("act-shake", () => {
        slimChain(k, [F(10, 29.5), F(44, 3)]);
        slimChain(k, [F(10, 3), F(44, 29.5)]);
        k.flat(() => { for (const uv of [[9.5, 30], [44.5, 2.5], [9.5, 2.5], [44.5, 30]]) k.fcirc(F, uv[0], uv[1], 1.8, C.goldL, { sc: INK, sw: 1 }, 8); });
      });
      const pc = F(27, 16.5);
      k.g("act-swing", () => {
        padlock(k, pc[0], pc[1] + 4, 1.4);
        k.spark(pc[0] - 7, pc[1] - 3, 4, "#ffffff", { cls: "anim-twinkle" });
      });
      // the right face: a barred window glowing with locked $SEND
      const wc = Rf(23.5, 20.5);
      k.glow(wc[0], wc[1], 22, 20, C.lime2, 0.35, { cls: "lit" });
      k.fq(Rf, 15.5, 11.5, 31.5, 29.5, C.iron);
      k.fq(Rf, 17, 13, 30, 28, "#1c2410", { ns: true });
      k.flat(() => {
        for (const [i, dx] of [[0, -2.5], [1, -2.5], [2, -2.5], [3, -2.5], [0, 4], [1, 4]]) k.ell(wc[0] + dx, wc[1] + 5 - i * 2.6, 4, 1.7, i % 2 ? C.lime : C.lime2, { sc: INK, sw: 0.8 });
        k.ell(wc[0] + 4, wc[1] + 5 - 2 * 2.6, 4, 1.7, C.lime2, { sc: INK, sw: 0.8 });
        k.sMark(wc[0] + 4, wc[1] + 5 - 2 * 2.6, 1.5, C.limeDD, 0.45);
        for (const u of [20.2, 23.5, 26.8]) k.fstroke(Rf, [[u, 13], [u, 28]], C.ink3, 1.8);
        k.fstroke(Rf, [[17, 20.5], [30, 20.5]], C.ink3, 1.4);
      });
      // the roof slab and its lime neon edge
      k.box(-26, -34, 50, 58, 52, 4, mat("#3a3f4c"));
      k.flat(() => {
        const e = [P(-26, 18, 54), P(32, 18, 54), P(32, -34, 54)];
        k.stroke(e, C.lime2, 4, { op: 0.3 });
        k.stroke(e, C.lime2, 1.4);
      });
      // the shackle: the whole vault is a padlock
      const sY = -8, sC = 4, sR = 22, sZ = 62;
      const steelS = mat("#c9d0de", 0.3, 0.36);
      k.cyl(sC - sR, sY, 54, 5, 3, steelS);
      k.cyl(sC + sR, sY, 54, 5, 3, steelS);
      const arc = Array.from({ length: 15 }, (_, i) => {
        const t = Math.PI - (i / 14) * Math.PI;
        return P(sC + sR * Math.cos(t), sY, sZ + sR * Math.sin(t));
      });
      const shk = [P(sC - sR, sY, 57), ...arc, P(sC + sR, sY, 57)];
      k.line(shk, "#c9d0de", 8);
      k.flat(() => {
        k.stroke(shk.map(([x, y]) => [x + 1.2, y + 1.6]), "#8d97ad", 2.6, { op: 0.9 });
        k.stroke(shk.slice(1, 9).map(([x, y]) => [x - 1.4, y - 1.2]), "#ffffff", 1.6, { op: 0.75 });
      });
      // the calendar tag hanging in the shackle, counting down
      const top = P(sC, sY, sZ + sR - 3);
      k.g("anim-sway", () => {
        k.line([[top[0], top[1]], [top[0], top[1] + 6]], C.gold, 1.4);
        const G = k.face(sC - 8, sY + 1, sZ - 4, 1, 0, 16, 18);
        k.fq(G, 0, 0, 16, 17, "#f6f1ff", { sw: 1.6 });
        k.flat(() => {
          k.fq(G, 0, 12.5, 16, 17, PINK, { ns: true });
          k.fq(G, 1.5, 1.5, 14.5, 11, "#2a1d33", { ns: true });
        });
        for (const u of [4.5, 11.5]) k.fcirc(G, u, 17, 1.3, C.iron, { sw: 1 }, 8);
        k.g("anim-lockvault-a", () => {
          k.neon(G, SEG7[3], 2.8, 3, 4.4, 6.8, CYAN, { w1: 3.4, w2: 1.7 });
          k.neon(G, SEG7[0], 9, 3, 4.4, 6.8, CYAN, { w1: 3.4, w2: 1.7 });
        });
        k.g("anim-lockvault-b", () => {
          k.neon(G, SEG7[2], 2.8, 3, 4.4, 6.8, CYAN, { w1: 3.4, w2: 1.7 });
          k.neon(G, SEG7[9], 9, 3, 4.4, 6.8, CYAN, { w1: 3.4, w2: 1.7 });
        });
      });
      k.lamp(40, -22, 0, { h: 24, color: CYAN });
    },
  },

  rugEscrow: {
    name: "Launch Escrow",
    region: "frontier",
    concept: "A glass safe holds a launch's $SEND and its rocket in plain sight and pays them out tranche by tranche down a chute into the team's mine cart, beside a promise scroll with its milestones ticked off; the rug out front is chained so nobody can pull it.",
    size: [280, 300], plate: [100, 92], mass: [70, 56, 50], wall: "#c9a050",
    body(k) {
      const x0 = -42, y0 = -40, w = 40, d = 38, z0 = 6, H = 44;
      k.box(x0 - 3, y0 - 3, 0, w + 6, d + 6, z0, iron);
      // inside: dark glass walls, $SEND stacks and the launch's rocket
      const B1 = k.face(x0, y0 + d, z0, 0, -1, d, H), B2 = k.face(x0, y0, z0, 1, 0, w, H);
      k.fq(B1, 0, 0, d, H, "#173a47", { ns: true });
      k.fq(B2, 0, 0, w, H, "#1f4b5b", { ns: true });
      k.flat(() => k.fstroke(B2, [[0, 22], [w, 22]], "#2f6f84", 1.4));
      k.coinStack(x0 + 7, y0 + 8, z0, 4, 4.4);
      k.coinStack(x0 + 24, y0 + 7, z0, 5, 4.4);
      k.coinStack(x0 + 31, y0 + 18, z0, 3, 4.4);
      const rp = P(x0 + 12, y0 + 26, z0);
      k.disc(x0 + 12, y0 + 26, z0, 7.5, C.ink3, { sw: 1.2 });
      k.rocket(rp[0], rp[1] - 11, 12.5, { flame: false });
      // the glass: right pane, then the door pane (it swings open on hover)
      const FL = k.face(x0, y0 + d, z0, 1, 0, w, H), FR = k.face(x0 + w, y0 + d, z0, 0, -1, d, H);
      k.fq(FR, 0, 0, d, H, C.dia, { nol: true, ns: true, op: 0.22 });
      k.flat(() => {
        k.fpoly(FR, [[5, 6], [10, 6], [24, 40], [19, 40]], "#ffffff", { ns: true, op: 0.35 });
      });
      k.g("act-open", () => {
        k.fq(FL, 0, 0, w, H, C.dia, { nol: true, ns: true, op: 0.26 });
        k.flat(() => {
          k.fpoly(FL, [[4, 8], [9, 8], [20, 40], [15, 40]], "#ffffff", { ns: true, op: 0.45 });
          k.fpoly(FL, [[12, 8], [14, 8], [25, 40], [23, 40]], "#ffffff", { ns: true, op: 0.3 });
          k.fstroke(FL, [[1, 1], [w - 1, 1], [w - 1, H - 1], [1, H - 1], [1, 1]], C.brass, 1.6);
        });
        k.fcirc(FL, w - 5.5, 20, 4.4, C.gold, { sw: 1.4 }, 16);
        k.flat(() => {
          k.fcirc(FL, w - 5.5, 20, 2.8, C.ink3, { ns: true }, 12);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI;
            k.fstroke(FL, [[w - 5.5 - 4 * Math.cos(a), 20 - 4 * Math.sin(a)], [w - 5.5 + 4 * Math.cos(a), 20 + 4 * Math.sin(a)]], C.goldL, 1.2);
          }
        });
      });
      for (const [px, py] of [[x0, y0 + d], [x0 + w, y0], [x0 + w, y0 + d]]) k.box(px - 2, py - 2, z0, 4, 4, H, brass);
      k.box(x0 - 3, y0 - 3, z0 + H, w + 6, d + 6, 5, brass);
      k.box(x0 + 4, y0 + 4, z0 + H + 5, w - 8, d - 8, 2.5, iron);
      const tp = P(x0 + w / 2, y0 + d / 2, z0 + H + 7.5);
      k.sendCoin(tp[0], tp[1] - 1, 10, { squash: 0.5 });
      k.flat(() => k.stroke([P(x0 - 3, y0 + d + 3, z0 + H + 1.5), P(x0 + w + 3, y0 + d + 3, z0 + H + 1.5), P(x0 + w + 3, y0 - 3, z0 + H + 1.5)], C.gold, 1.6));
      k.spark(P(x0 + 6, y0 + d, z0 + 36)[0], P(x0 + 6, y0 + d, z0 + 36)[1], 4.5, "#ffffff", { cls: "anim-twinkle" });
      // the payout chute and the team's cart on its rails
      k.flat(() => {
        for (const y of [-26, -14]) k.stroke([P(6, y, 0), P(46, y, 0)], C.iron, 1.8);
        for (let x = 9; x < 46; x += 6) k.stroke([P(x, -28, 0), P(x, -12, 0)], C.woodD, 1.6);
      });
      const c0 = P(-2, -20, 16), c1 = P(16, -20, 13);
      k.line([c0, c1], tin.r, 5);
      k.flat(() => k.stroke([c0, c1], tin.lo, 2));
      const cart = k.box(18, -27, 3, 15, 13, 9, mat("#6a5a50", 0.26, 0.36));
      k.box(17, -28, 12, 17, 15, 1.6, gold);
      for (const u of [3, 12]) k.fcirc(cart.L, u, 0.5, 2.6, C.ink3, { sw: 1.2 }, 10);
      const ct = P(25.5, -20.5, 13.6);
      k.flat(() => {
        k.ell(ct[0], ct[1] + 0.6, 9.5, 3.8, C.goldD, { ns: true });
        k.ell(ct[0] - 1, ct[1] - 0.4, 7.5, 2.8, C.gold, { ns: true });
      });
      for (const [dx, dy] of [[-4.5, 0], [4, 1]]) goldCoin(k, ct[0] + dx, ct[1] + dy - 1, 3.8, { squash: 0.55, nol: true });
      k.g("act-hop", () => k.sendCoin(ct[0], ct[1] - 3.5, 3.8, { squash: 0.55 }));
      for (const [del] of [[0], [1.6]]) {
        k.g("anim-roll", () => k.sendCoin(c0[0] + 1, c0[1] - 4.5, 4, { nol: true }), { st: `--rx:${r1(ct[0] - c0[0] - 1)}px;--ry:${r1(ct[1] - c0[1] + 1)}px;animation-delay:-${del}s` });
      }
      // the promise scroll: milestones ticked off one by one
      for (const x of [-13, 3]) k.line([P(x, 24, 0), P(x, 24, 10)], C.woodD, 2.2);
      const sb = k.box(-16, 22, 8, 22, 2, 20, boardsD);
      const S = sb.L;
      k.fq(S, 2.5, 2.5, 19.5, 17.5, "#fff3dc", { sw: 1.2 });
      k.fline(S, [[1.5, 17.8], [20.5, 17.8]], C.woodL, 2.2);
      k.fline(S, [[1.5, 2.2], [20.5, 2.2]], C.woodL, 2.2);
      k.flat(() => {
        for (const [v, done] of [[13.6, true], [9.6, true], [5.6, false]]) {
          k.fq(S, 4.5, v - 1.6, 7.5, v + 1.4, "#ffffff", { sc: INK, sw: 0.8 });
          k.fstroke(S, [[9.5, v], [17.5, v]], "#a89a8c", 1.1);
          if (done) k.fstroke(S, [[4.8, v - 0.2], [5.9, v - 1.4], [8.2, v + 2.2]], C.limeD, 1.4);
        }
      });
      // the rug, rolled and chained
      const ring = Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return [31 + 5.5 * Math.cos(a), 5.5 + 5.5 * Math.sin(a)];
      });
      const rug = mat("#c8484a", 0.28, 0.36);
      const E = k.prismX(ring, 12, 38, rug);
      k.flat(() => {
        for (const t of [0.15, 0.85]) k.stroke([P(12 + 26 * t, 25.5, 5.5), P(12 + 26 * t, 31, 11), P(12 + 26 * t, 36.4, 7)], C.gold, 1.8, { op: 0.9 });
        k.stroke([E(31, 5.5), E(33, 6.4), E(32, 8.6), E(29.6, 7.8), E(29, 4.5), E(32, 2.6), E(35, 5.5)], shd("#c8484a", 0.45), 1.2);
      });
      k.chain([P(22, 25.5, 9), P(22, 36.5, 9)], { link: 4, w: 1.6 });
      k.chain([P(29, 25.5, 9), P(29, 36.5, 9)], { link: 4, w: 1.6 });
      const pk = P(25.5, 36.5, 7);
      padlock(k, pk[0], pk[1], 0.6);
    },
  },

  sequencer: {
    name: "Sequencer Beacon",
    region: "frontier",
    concept: "A striped radio mast on a red mesa, topped by a big lime status beacon (lime while the sequencer is up) that pings signal rings over the realm; a dish sweeps the sky, and transactions queue up in order at the shack below, whose panel shows lime up and red down.",
    size: [250, 430], plate: [88, 88], mass: [44, 44, 150], wall: "#b9705a",
    css:
      `.act-sequencer-flash{opacity:0;transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-sequencer-flash")}{animation:sequencer-flash .55s ease-out infinite}` +
      `@keyframes sequencer-flash{0%{opacity:1;transform:scale(.5)}100%{opacity:0;transform:scale(1.7)}}`,
    body(k) {
      // the mesa
      const prof = [[-34, 0], [38, 0], [36, 8], [32, 12], [31, 22], [-22, 22], [-28, 16], [-32, 14], [-34, 6]];
      const F = k.prismY(prof, -38, 12, rockM, { front: rockM.l });
      k.flat(() => {
        k.stroke([F(-33, 7), F(36, 7)], rockM.lo, 1.4, { op: 0.7 });
        k.stroke([F(-29, 15), F(32, 15)], rockM.lo, 1.2, { op: 0.6 });
        k.stroke([F(-22, 21), F(31, 21)], lit("#b9705a", 0.4), 1.6, { op: 0.8 });
      });
      for (const x of [-4, 2]) k.line([P(x, 13, 0), P(x, 13, 24)], C.woodD, 1.6);
      k.flat(() => { for (let z = 4; z < 24; z += 4.5) k.stroke([P(-4, 13, z), P(2, 13, z)], C.woodL, 1.4); });
      // the mast: red and white, tapering
      const mx = 14, my = -18, Z0 = 22, Z1 = 158;
      const A = (s, z) => {
        const r = 6 - 3.2 * ((z - Z0) / (Z1 - Z0));
        return P(mx + s * r, my - s * r, z);
      };
      for (const s of [-1, 1]) {
        k.line([A(s, Z0), A(s, Z1)], "#f2f4fa", 2.4);
        k.flat(() => { for (let z = Z0 + 17; z < Z1; z += 34) k.stroke([A(s, z), A(s, Math.min(Z1, z + 17))], C.red, 2.4); });
      }
      k.flat(() => {
        const zz = [];
        for (let z = Z0, i = 0; z <= Z1; z += 8.5, i++) zz.push(A(i % 2 ? 1 : -1, z));
        k.stroke(zz, C.red, 1.3);
      });
      // the dish (sweeps the sky)
      k.box(mx - 6, my - 6, 112, 12, 12, 2.5, iron);
      const dm = P(mx, my, 122);
      k.g("anim-sweep", () => {
        k.line([dm, [dm[0] - 12, dm[1] + 2]], C.iron, 2.2);
        const dc = [dm[0] - 19, dm[1]];
        k.ell(dc[0], dc[1], 9, 17, "#dfe5f2");
        k.flat(() => {
          k.ell(dc[0] - 1.5, dc[1], 7, 14, "#b9c3d6", { ns: true });
          k.ell(dc[0] - 3.2, dc[1] - 5, 2.2, 4.4, "#ffffff", { ns: true, op: 0.8 });
        });
        k.line([dc, [dc[0] - 13, dc[1] - 2]], C.iron, 1.4);
        k.circ(dc[0] - 13.5, dc[1] - 2, 2.2, CYAN);
      }, { st: "transform-origin:100% 50%;animation-duration:6s" });
      // the status beacon: lime is up
      const cap = k.cyl(mx, my, Z1, 4.5, 3, iron);
      const bc = [cap.top[0], cap.top[1] - 8];
      k.glow(bc[0], bc[1], 20, 18, C.lime2, 0.9, { cls: "anim-glow" });
      k.flat(() => { for (const dx of [-6, 0, 6]) k.stroke([[bc[0] + dx, cap.top[1]], [bc[0] + dx * 0.9, bc[1] - 7]], C.iron, 1.4); });
      k.sphere(bc[0], bc[1], 6.2, 6.2, mat(C.lime2, 0.4, 0.3));
      k.flat(() => k.stroke([[bc[0] - 7, bc[1] - 7.5], [bc[0] + 7, bc[1] - 7.5]], C.iron, 2));
      k.line([[bc[0], bc[1] - 8], [bc[0], bc[1] - 15]], C.iron, 1.4);
      for (const [i, s] of [[0, 1], [1, 1.7]]) {
        k.g("anim-ping", () => k.ell(bc[0], bc[1], 15 * s, 7.5 * s, "none", { sc: C.lime2, sw: 2.2, nol: true }), { st: `animation-delay:-${i * 1.2}s` });
      }
      k.g("act-sequencer-flash", () => {
        k.circ(bc[0], bc[1], 12, "none", { sc: "#ffffff", sw: 2.4, nol: true });
        k.circ(bc[0], bc[1], 7, "#f4ffd0", { ns: true, nol: true, op: 0.85 });
      });
      // the shack, its status panel and the queue of transactions
      const sh = k.box(-20, -8, 22, 22, 18, 14, boards);
      k.flat(() => { for (let v = 3.5; v < 14; v += 3.5) k.fstroke(sh.R, [[1, v], [17, v]], shd(boards.r, 0.3), 1, { op: 0.5 }); });
      k.door(sh.R, 9, 6.5, 11);
      k.fq(sh.L, 2, 2.5, 20, 12, "#14121e", { sw: 1.4 });
      tube(k, sh.L, [[3, 7], [7, 7], [9, 10.5], [11, 4], [13, 9], [14.5, 7], [17, 7]], LIME, 1.1, false);
      k.gableX(-20, -8, 36, 22, 18, 7, mat("#8d96aa"), boards, { ov: 3, rows: [] });
      // up/down lamps on a pole
      const lp = P(-24, 6, 22);
      k.line([lp, [lp[0], lp[1] - 18]], C.iron, 2);
      k.poly([[lp[0] - 4.5, lp[1] - 33], [lp[0] + 4.5, lp[1] - 33], [lp[0] + 4.5, lp[1] - 17], [lp[0] - 4.5, lp[1] - 17]], "#14121e", { sw: 1.4 });
      k.g("anim-glow", () => k.glow(lp[0], lp[1] - 29, 9, 8, C.lime2, 0.8));
      k.circ(lp[0], lp[1] - 29, 2.8, C.lime2, { sw: 1 });
      k.circ(lp[0], lp[1] - 21, 2.8, "#5a2328", { sw: 1 });
      // transactions, in order, into the shack
      const txm = [mat(PINK, 0.3, 0.36), mat(CYAN, 0.3, 0.36), mat(C.lime2, 0.3, 0.36), mat(C.gold, 0.3, 0.36)];
      for (let i = 3; i >= 0; i--) {
        const p = P(7 + i * 6, 2, 22);
        scube(k, p[0], p[1], 3.4, txm[i]);
      }
      // the grace-period sign
      k.neon(sh.R, HOURGLASS, 2.5, 3, 4.5, 7, PINK, { w1: 3.5, w2: 1.8 });
    },
  },

  lending: {
    name: "Credit Union",
    region: "frontier",
    concept: "A boomtown bank with a temple false front (pilasters, a pediment with a $SEND medallion) and a health gauge on its roof: $SEND drops into a funnel and slides into the teller window, ETH slides out the other side into a tray, and the gauge needle hovers above the red liquidation zone.",
    size: [270, 330], plate: [96, 90], mass: [62, 50, 70], wall: "#f1d9b0",
    css:
      `.act-lending-grille{transform-box:fill-box;transform-origin:50% 0%}` +
      `${hot(".act-lending-grille")}{animation:lending-grille .9s ease-in-out infinite alternate}` +
      `@keyframes lending-grille{from{transform:scaleY(1)}to{transform:scaleY(.12)}}`,
    body(k) {
      k.box(-32, -40, 0, 66, 54, 3, sandst);
      const b = k.box(-28, -36, 3, 58, 42, 28, stucco, { ct: "#8d96aa" });
      k.box(-29, -37, 31, 60, 44, 2, mat("#6a3f8c", 0.26, 0.36));
      k.win(b.R, 7, 8, 9, 13, { arch: true });
      k.win(b.R, 25, 8, 9, 13, { arch: true });
      // the health gauge on the roof: lime is safe, red is liquidation
      const gp = P(4, -14, 33);
      k.line([gp, [gp[0], gp[1] - 26]], C.iron, 2.8);
      k.line([[gp[0] - 6, gp[1] - 6], [gp[0], gp[1] - 14], [gp[0] + 6, gp[1] - 6]], C.iron, 1.6);
      const gc = [gp[0], gp[1] - 38];
      k.circ(gc[0], gc[1], 15, C.gold, { sw: 1.6 });
      k.dial(gc[0], gc[1], 13, { zones: [[C.red, 200, 238], [C.gold, 238, 274], [C.lime2, 274, 340]], at: 300, sw: 1.2 });
      // the false front: a temple face with a pediment
      const F = k.prismY([[-30, 0], [32, 0], [32, 34], [1, 52], [-30, 34]], 6, 9, stucco);
      k.flat(() => {
        k.fq(F, -30, 0, 32, 3, sandst.l, { ns: true });
        k.fpoly(F, [[-27, 35.5], [29, 35.5], [1, 49.5]], lit("#f1d9b0", 0.25), { ns: true });
        k.fstroke(F, [[-30, 34], [1, 52], [32, 34]], C.gold, 2);
        k.fstroke(F, [[-30, 33.6], [32, 33.6]], C.gold, 1.4);
      });
      for (const x of [-24.5, -14, 16, 26.5]) {
        k.fq(F, x - 2.6, 3, x + 2.6, 29.5, "#fff6e4", { sw: 1.2 });
        k.flat(() => k.fq(F, x + 1, 3.4, x + 2.3, 29, "#e2cba4", { ns: true }));
        k.fq(F, x - 3.6, 29, x + 3.6, 31.6, C.gold, { sw: 1 });
      }
      tube(k, F, [[-29.5, 32.6], [31.5, 32.6]], CYAN, 1, false);
      const md = F(1, 41);
      k.circ(md[0], md[1], 6.6, C.gold, { sw: 1.4 });
      k.sendCoin(md[0], md[1] - 0.6, 5);
      const ak = F(1, 52);
      k.circ(ak[0], ak[1] - 2.5, 2.6, C.goldL, { sw: 1.2 });
      // the teller window: a teller inside, a brass grille that rolls up on hover
      k.farch(F, -8, 5, 18, 19, C.brass);
      k.farch(F, -6.2, 6.4, 14.4, 16, "#ffcf5a");
      const tp = F(1, 12.5);
      k.flat(() => {
        k.path(`M${r1(tp[0] - 5)} ${r1(tp[1] + 5)}Q${r1(tp[0] - 4.5)} ${r1(tp[1] - 1)} ${r1(tp[0])} ${r1(tp[1] - 1)}Q${r1(tp[0] + 4.5)} ${r1(tp[1] - 1)} ${r1(tp[0] + 5)} ${r1(tp[1] + 5)}Z`, "#6a3f8c", { ns: true });
        k.circ(tp[0], tp[1] - 4, 2.6, "#f2c7a0", { ns: true });
        k.path(`M${r1(tp[0] - 3)} ${r1(tp[1] - 5.6)}L${r1(tp[0] + 3)} ${r1(tp[1] - 5.6)}L${r1(tp[0] + 2)} ${r1(tp[1] - 7.6)}L${r1(tp[0] - 2)} ${r1(tp[1] - 7.6)}Z`, C.limeD, { ns: true });
      });
      k.g("act-lending-grille", () => {
        k.flat(() => {
          for (let x = -4.6; x < 8.5; x += 2.6) k.fstroke(F, [[x, 6.6], [x, 21]], C.brass, 1.2);
          k.fstroke(F, [[-6.2, 14], [8.2, 14]], C.brass, 1.2);
        });
      });
      k.box(-9, 9, 5.5, 20, 4, 2, brass);
      // in: $SEND drops into the funnel and slides into the window; out: ETH slides down to the tray
      const fp = P(-20, 13, 25), fsp = P(-20, 13, 19);
      k.line([P(-20, 9, 22), P(-20, 13, 22)], C.iron, 2);
      const inA = [fsp[0] + 1, fsp[1] + 1.5], inB = F(-8.5, 8.5), outA = F(10.5, 8.5), outB = P(34, 18, 3);
      const chute = (a, bb, col, dot) => {
        k.line([a, bb], C.ink3, 5.5);
        k.flat(() => {
          k.stroke([a, bb], shd(col, 0.25), 2.2, { op: 0.7 });
          k.stroke([a, bb], dot, 3.6, { dash: "0.1 7", cls: "anim-stream" });
        });
      };
      chute(inA, inB, C.lime2, C.lime2);
      chute(outA, [outB[0] - 2, outB[1] - 5], C.eth, "#c9d6ff");
      k.path(`M${r1(fp[0] - 8)} ${r1(fp[1])}L${r1(fp[0] + 8)} ${r1(fp[1])}L${r1(fsp[0] + 2.5)} ${r1(fsp[1])}L${r1(fsp[0] - 2.5)} ${r1(fsp[1])}Z`, tin.l);
      k.flat(() => k.path(`M${r1(fp[0] + 2)} ${r1(fp[1])}L${r1(fp[0] + 8)} ${r1(fp[1])}L${r1(fsp[0] + 2.5)} ${r1(fsp[1])}L${r1(fsp[0])} ${r1(fsp[1])}Z`, tin.r, { ns: true }));
      k.ell(fp[0], fp[1], 8, 3.2, C.limeD, { sw: 1.2 });
      k.sendCoin(fp[0] - 2.6, fp[1] - 1.5, 3.6, { squash: 0.6 });
      k.sendCoin(fp[0] + 3, fp[1] - 0.6, 3.6, { squash: 0.6 });
      const arrow = (a, bb, col) => {
        const L = Math.hypot(bb[0] - a[0], bb[1] - a[1]), ux = (bb[0] - a[0]) / L, uy = (bb[1] - a[1]) / L;
        k.poly([[bb[0] + ux * 3, bb[1] + uy * 3], [bb[0] - ux * 4 - uy * 4.5, bb[1] - uy * 4 + ux * 4.5], [bb[0] - ux * 4 + uy * 4.5, bb[1] - uy * 4 - ux * 4.5]], col, { sw: 1.2 });
      };
      arrow(inA, [inB[0] - 3.5, inB[1] - 3], C.lime2);
      // the tray of ETH
      k.box(30, 14, 0, 11, 9, 3, brass);
      const tc = P(35.5, 18.5, 3);
      eth(k, tc[0] - 4, tc[1] - 3, 4);
      eth(k, tc[0] + 4, tc[1] - 2, 3.6);
      k.g("act-hop", () => eth(k, tc[0], tc[1] - 7, 4.6));
    },
  },

  harvest: {
    name: "Harvest Silo",
    region: "frontier",
    concept: "A tall tin silo with a lime loop sign: a steep conveyor carries the harvest of $SEND coins back up into its top, fed by a lime combine harvester working the rows of coin crops, the auto-compounding loop.",
    size: [280, 380], plate: [98, 92], mass: [72, 56, 96], wall: "#a9b4c8",
    css:
      `.act-harvest-pop{opacity:0;transform-box:fill-box;transform-origin:50% 100%}` +
      `${hot(".act-harvest-pop")}{animation:harvest-pop 1s ease-out infinite}` +
      `@keyframes harvest-pop{0%{transform:translateY(8px) scale(.5);opacity:0}20%{opacity:1}100%{transform:translateY(-22px) scale(1);opacity:0}}`,
    body(k) {
      // the second, smaller silo
      k.cyl(-40, -2, 0, 9, 58, tin, { bands: [0.25, 0.5, 0.75], bandColor: tin.lo, bandW: 1.3 });
      k.cone(-40, -2, 58, 10.5, 13, plum, { brim: 2 });
      // the main silo
      const s1 = k.cyl(-18, -26, 0, 16, 86, tin, { bands: [0.2, 0.4, 0.6, 0.8], bandColor: tin.lo, bandW: 1.4 });
      k.flat(() => k.path(`M${r1(s1.top[0] - s1.R)} ${r1(s1.top[1] + 3)}A${r1(s1.R)} ${r1(s1.R / 2)} 0 0 0 ${r1(s1.top[0] + s1.R)} ${r1(s1.top[1] + 3)}`, "none", { sc: C.lime2, sw: 3 }));
      const dt = k.dome(-18, -26, 86, 16, 14, plum, { ribs: 4 });
      k.box(-12, -28, 92, 7, 7, 6, tin);
      // the loop sign: harvest goes back in
      const lc = [s1.base[0] - 1, s1.base[1] - 52];
      k.g("anim-glow", () => {
        stube(k, arcPts(lc[0], lc[1], 9, 9, -0.35, Math.PI * 1.55, 14), C.lime2, 1.7, false);
        const ae = [lc[0] + 9 * Math.cos(-0.35), lc[1] + 9 * Math.sin(-0.35)];
        k.flat(() => k.poly([[ae[0] - 4.5, ae[1] - 3.5], [ae[0] + 4, ae[1] - 3.5], [ae[0] + 0.5, ae[1] + 4]], C.lime2, { sc: INK, sw: 1 }));
      });
      void dt;
      // the conveyor up into the silo top
      const c0 = P(40, -40, 4), c1 = P(-7, -27, 96);
      const along = (t) => [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t];
      for (const t of [0.22, 0.55]) {
        const p = along(t), g = P(40 - 47 * t, -40 + 13 * t, 0);
        k.line([[p[0] - 1, p[1] + 3], [g[0] - 6, g[1]]], C.iron, 1.8);
        k.line([[p[0] + 1, p[1] + 3], [g[0] + 6, g[1]]], C.iron, 1.8);
      }
      k.line([c0, c1], "#2a2f3a", 7);
      k.flat(() => {
        k.stroke([[c0[0] + 2.4, c0[1] + 1], [c1[0] + 2.4, c1[1] + 1]], C.gold, 1.2, { op: 0.9 });
        k.stroke([c0, c1], C.lime2, 4, { dash: "0.1 8", cls: "anim-stream" });
      });
      k.box(36, -44, 0, 9, 9, 6, gold);
      // the field: rows of $SEND coin crops
      k.flat(() => {
        for (const [y, x0, x1] of [[16, -22, 8], [25, -22, 12], [34, -20, 16]]) {
          k.stroke([P(x0, y + 2, 0), P(x1, y + 2, 0)], "#a8745a", 3, { op: 0.55 });
          let d = "";
          const heads = [];
          for (let x = x0 + 2; x < x1; x += 6) {
            const p = P(x, y, 0);
            d += `M${r1(p[0])} ${r1(p[1])}L${r1(p[0])} ${r1(p[1] - 9)}M${r1(p[0])} ${r1(p[1] - 4)}L${r1(p[0] - 3.5)} ${r1(p[1] - 7)}M${r1(p[0])} ${r1(p[1] - 6)}L${r1(p[0] + 3.5)} ${r1(p[1] - 9)}`;
            heads.push([p[0], p[1] - 11]);
          }
          k.raw(`<path d="${d}" fill="none" stroke="#4f9a3a" stroke-width="1.5"/>`);
          for (const [hx, hy] of heads) k.ell(hx, hy, 2.4, 2.4, C.lime2, { sc: INK, sw: 0.9 });
        }
      });
      // the combine harvester (lime), shaking on hover
      k.g("act-shake", () => {
        const hm = limeM;
        const hd = k.box(4, 0, 2, 7, 24, 6, gold);
        void hd;
        const ring = Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return [6 + 4.2 * Math.cos(a), 11 + 4.2 * Math.sin(a)];
        });
        const RF = k.prismY(ring, 0, 25, mat("#c74a45", 0.26, 0.36));
        k.flat(() => { for (const a of [0.3, 1.9, 3.5, 5.1]) k.stroke([RF(6 + 4.2 * Math.cos(a), 11 + 4.2 * Math.sin(a)), P(6 + 4.2 * Math.cos(a), 0, 11 + 4.2 * Math.sin(a))], C.goldL, 1.1, { op: 0.8 }); });
        const bd = k.box(11, 3, 4, 24, 16, 13, hm);
        k.fcirc(bd.L, 18, 4, 6, C.ink3, { sw: 1.4 }, 14);
        k.fcirc(bd.L, 5, 3, 4.2, C.ink3, { sw: 1.4 }, 12);
        k.flat(() => {
          k.fcirc(bd.L, 18, 4, 2.4, C.gold, { ns: true }, 10);
          k.fcirc(bd.L, 5, 3, 1.8, C.gold, { ns: true }, 8);
          k.fstroke(bd.L, [[0.5, 11], [23.5, 11]], C.limeDD, 1.4);
        });
        const cb = k.box(13, 6, 17, 9, 10, 9, hm);
        k.win(cb.L, 1.5, 2, 6, 5.5, { glass: CYAN, frame: C.iron, plain: true, halo: false });
        k.win(cb.R, 1.5, 2, 7, 5.5, { glass: CYAN, frame: C.iron, plain: true, halo: false });
        k.box(12.5, 5.5, 26, 10, 11, 1.6, mat(C.ink4));
        // the unloading arm toward the conveyor
        k.line([P(30, 8, 17), P(34, -30, 22)], C.limeD, 3);
        k.line([P(31, 6, 17), P(31, 6, 28)], C.iron, 2);
      });
      const ex = P(31, 6, 28);
      k.g("anim-smoke", () => k.circ(ex[0] + 1, ex[1] - 6, 4.2, "#ddd6ea", { sw: 1.6, nol: true }));
      // hover: coins pop back out of the silo top
      const st = P(-18, -26, 100);
      for (const [dx, del] of [[-8, 0], [2, 0.35], [10, 0.7]]) {
        k.g("act-harvest-pop", () => k.sendCoin(st[0] + dx, st[1] - 6, 3.6), { st: `animation-delay:-${del}s` });
      }
    },
  },

  feeLocker: {
    name: "Fee Locker",
    region: "frontier",
    concept: "A brass wall of lockers where the LP is locked for good (bottles of liquidity behind glass, a padlock and a lime neon infinity on the roof), while a trough off its side keeps paying the fees it earns into a row of five mailboxes.",
    size: [260, 310], plate: [92, 88], mass: [58, 48, 56], wall: "#c9a050",
    css:
      `.anim-feelocker-drop{animation:feelocker-drop 2.4s ease-in infinite}` +
      `@keyframes feelocker-drop{0%{transform:translateY(0);opacity:0}15%{opacity:1}70%{transform:translateY(var(--dy));opacity:1}85%,100%{transform:translateY(var(--dy));opacity:0}}`,
    body(k) {
      const b = k.box(-40, -34, 0, 54, 28, 48, steel);
      const L = b.L, Rf = b.R;
      // the locker grid, front and side
      k.flat(() => {
        for (let c = 0; c < 6; c++) {
          for (let r = 0; r < 5; r++) {
            if (c >= 2 && c <= 3 && r >= 1 && r <= 3) continue;
            if (c === 5 && r === 3) continue;
            const u = 1.2 + c * 8.8, v = 1.6 + r * 9.2;
            k.fq(L, u, v, u + 8, v + 8.4, r % 2 ? brass.l : lit(brass.l, 0.12), { sw: 1 });
            k.fcirc(L, u + 6.2, v + 4.2, 0.9, INK, { ns: true }, 6);
          }
        }
        for (let c = 0; c < 3; c++) {
          for (let r = 0; r < 5; r++) {
            const u = 1.4 + c * 8.6, v = 1.6 + r * 9.2;
            k.fq(Rf, u, v, u + 8, v + 8.4, r % 2 ? brass.r : lit(brass.r, 0.1), { sw: 1 });
          }
        }
      });
      // the one that opens on hover: a fee coin inside
      const ou = 1.2 + 5 * 8.8, ov = 1.6 + 3 * 9.2;
      k.fq(L, ou, ov, ou + 8, ov + 8.4, "#1b1426", { sw: 1 });
      const oc = L(ou + 4, ov + 4.2);
      goldCoin(k, oc[0], oc[1], 2.8, { nol: true });
      k.g("act-open", () => {
        k.fq(L, ou, ov, ou + 8, ov + 8.4, lit(brass.l, 0.12), { sw: 1 });
        k.flat(() => k.fcirc(L, ou + 6.2, ov + 4.2, 0.9, INK, { ns: true }, 6));
      });
      // the big locker: LP bottles behind glass, padlocked for good
      k.fq(L, 18.4, 10.4, 37.2, 38.8, brass.t, { sw: 1.6 });
      k.fq(L, 20.2, 12.2, 35.4, 37, "#163847");
      const shelf = (v) => k.flat(() => k.fstroke(L, [[20.6, v], [35, v]], "#2f6f84", 1.4));
      shelf(13.2);
      shelf(25.4);
      const bottle = (u, v, liq) => {
        const [x, y] = L(u, v), s = 0.9;
        const d = `M${r1(x - 3 * s)} ${r1(y)}L${r1(x - 3 * s)} ${r1(y - 6 * s)}Q${r1(x - 3 * s)} ${r1(y - 8.5 * s)} ${r1(x - 1.2 * s)} ${r1(y - 9 * s)}L${r1(x - 1.2 * s)} ${r1(y - 11.5 * s)}L${r1(x + 1.2 * s)} ${r1(y - 11.5 * s)}L${r1(x + 1.2 * s)} ${r1(y - 9 * s)}Q${r1(x + 3 * s)} ${r1(y - 8.5 * s)} ${r1(x + 3 * s)} ${r1(y - 6 * s)}L${r1(x + 3 * s)} ${r1(y)}Z`;
        k.shaded(d, "#d8f4ff", () => {
          k.poly([[x - 5, y + 2], [x + 5, y + 2], [x + 5, y - 5.5 * s], [x - 5, y - 5.5 * s]], liq, { ns: true });
          k.poly([[x + 1, y + 2], [x + 5, y + 2], [x + 5, y - 5.5 * s], [x + 1, y - 5.5 * s]], shd(liq, 0.3), { ns: true });
          k.poly([[x - 2.4, y - 1], [x - 1.4, y - 1], [x - 1.4, y - 8], [x - 2.4, y - 8]], "#ffffff", { ns: true, op: 0.7 });
        }, { sw: 1.4 });
        k.flat(() => k.poly([[x - 1.4, y - 11.5 * s], [x + 1.4, y - 11.5 * s], [x + 1.1, y - 13 * s], [x - 1.1, y - 13 * s]], C.woodL, { ns: true }));
      };
      bottle(23.6, 25.6, C.lime2);
      bottle(29.6, 25.6, CYAN);
      bottle(23.6, 13.4, CYAN);
      bottle(29.6, 13.4, C.lime2);
      k.flat(() => k.fpoly(L, [[21.5, 36], [24, 36], [32, 13.5], [29.5, 13.5]], "#ffffff", { ns: true, op: 0.22 }));
      const pk = L(36.6, 15);
      padlock(k, pk[0], pk[1] + 2, 1.15);
      // the roof: a lime neon infinity (locked forever)
      k.box(-41, -35, 48, 56, 30, 3, mat("#5a6378"));
      for (const x of [-20, -4]) k.line([P(x, -21.5, 51), P(x, -21.5, 56)], C.iron, 1.8);
      const sg = k.box(-24, -23, 55, 24, 3, 13, night);
      const inf = Array.from({ length: 25 }, (_, i) => {
        const t = (i / 24) * Math.PI * 2, q = 1 + Math.sin(t) ** 2;
        return [12 + (8.5 * Math.cos(t)) / q, 6.5 + (8.5 * Math.sin(t) * Math.cos(t)) / q];
      });
      k.g("anim-glow", () => tube(k, sg.L, inf, C.lime2, 1.5, false));
      // the fee pipe and trough, paying out into five mailboxes
      const zt = (y) => 36 - ((y + 28) / 64) * 10;
      k.line([P(14, -28, 40), P(22, -28, 38), P(30, -28, zt(-28))], tin.r, 4.4);
      k.cyl(14.5, -28, 37.5, 2.4, 5, tin);
      const t0 = P(30, -28, zt(-28)), t1 = P(30, 37, zt(37));
      k.line([t0, t1], tin.l, 5.4);
      k.flat(() => {
        k.stroke([t0, t1], tin.lo, 2.4);
        k.stroke([t0, t1], C.gold, 3.6, { dash: "0.1 6.5", cls: "anim-stream" });
      });
      const mails = [[-22, PINK], [-8, CYAN], [6, C.lime2], [20, C.gold], [34, mix(C.roofT, "#ffffff", 0.25)]];
      const flags = [];
      mails.forEach(([y, col], i) => {
        const mm = mat(col, 0.28, 0.36);
        k.line([P(30, y, 0), P(30, y, 9)], C.woodD, 2.4);
        k.line([P(30, y, zt(y)), P(30, y, 16.5)], tin.r, 1.6);
        const mb = k.box(26.5, y - 3.5, 9, 7, 7, 7, mm);
        k.flat(() => {
          k.fq(mb.R, 1.4, 1.2, 5.6, 5.4, shd(col, 0.42), { ns: true });
          k.fcirc(mb.R, 4.6, 3.3, 0.6, INK, { ns: true }, 6);
          k.wpoly([[28.5, y - 0.8, 16], [32, y - 0.8, 16], [32, y + 0.8, 16], [28.5, y + 0.8, 16]], INK, { ns: true });
        });
        flags.push(P(27.5, y + 3.5, 12));
        if (i === 1 || i === 3) {
          const dp = P(30, y, zt(y) - 2.5);
          k.g("anim-feelocker-drop", () => goldCoin(k, dp[0], dp[1], 2.6, { nol: true }), { st: `--dy:${r1(zt(y) - 2.5 - 17)}px;animation-delay:-${i * 0.6}s` });
        }
      });
      k.g("act-pop", () => {
        for (const p of flags) {
          k.line([p, [p[0], p[1] - 7]], C.iron, 1.1, { noink: true });
          k.poly([[p[0], p[1] - 7], [p[0] - 4.5, p[1] - 5.5], [p[0], p[1] - 4]], C.red, { sw: 1 });
        }
      });
      k.lamp(-14, 24, 0, { h: 24, color: C.lime2 });
    },
  },

  crier: {
    name: "Town Crier",
    region: "frontier",
    concept: "The boomtown bandstand wears a giant lime megaphone on its roof: the crier rings his bell inside, sound rings blast from the horn, news sheets fly up, and a pink ticker runs round the roof band.",
    size: [280, 360], plate: [96, 96], mass: [64, 64, 90], wall: "#e8b48c",
    css:
      `.act-crier-blast{opacity:0;transform-box:fill-box;transform-origin:0% 50%}` +
      `${hot(".act-crier-blast")}{animation:crier-blast .8s ease-out infinite}` +
      `@keyframes crier-blast{0%{opacity:1;transform:scale(.4)}100%{opacity:0;transform:scale(1.5)}}`,
    body(k) {
      const ox = -6, oy = -6;
      k.slab(ox, oy, 0, 30, 7, adobe);
      const posts = Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        return [ox + 25 * Math.cos(a), oy + 25 * Math.sin(a)];
      }).sort((p, q) => p[0] + p[1] - (q[0] + q[1]));
      const post = ([x, y]) => k.line([P(x, y, 7), P(x, y, 31)], C.cream, 2.6);
      posts.filter(([x, y]) => x + y < ox + oy).forEach(post);
      posts.filter(([x, y]) => x + y >= ox + oy).forEach(post);
      // railing on the front arc
      const [rx, ry] = P(ox, oy, 7);
      const RR = 30 * 1.414 * 0.92;
      k.flat(() => {
        for (let i = 0; i <= 14; i++) {
          const a = 0.05 * Math.PI + (i / 14) * 0.9 * Math.PI, p = [rx + RR * Math.cos(a), ry + (RR / 2) * Math.sin(a)];
          k.stroke([p, [p[0], p[1] - 8]], C.cream, 1.6);
        }
      });
      k.path(`M${r1(rx - RR * Math.cos(0.05 * Math.PI))} ${r1(ry + (RR / 2) * Math.sin(0.05 * Math.PI) - 8)}A${r1(RR)} ${r1(RR / 2)} 0 0 0 ${r1(rx + RR * Math.cos(0.05 * Math.PI))} ${r1(ry + (RR / 2) * Math.sin(0.05 * Math.PI) - 8)}`, "none", { sc: C.cream, sw: 2, nol: true });
      // roof band with the news ticker, then the roof
      const band = k.cyl(ox, oy, 31, 29, 8, mat("#2a1d33", 0.15, 0.3));
      k.flat(() => {
        const arc = arcPts(band.base[0], band.base[1] - 4, band.R, band.R / 2, 0.1, Math.PI - 0.1, 16);
        k.stroke(arc, PINK, 4.5, { op: 0.25 });
        k.stroke(arc, PINK, 2, { dash: "3.2 2.4", cls: "anim-flow" });
      });
      const ap = k.cone(ox, oy, 39, 32, 30, plum, { curve: 0.3, rows: [0.5] });
      // the giant megaphone on its swivel
      const sw = [ap[0], ap[1] - 6];
      k.line([[ap[0], ap[1] + 2], sw], C.iron, 3);
      k.g("act-shake", () => {
        const M = [sw[0] - 3, sw[1] - 4], Bc = [sw[0] + 34, sw[1] - 21];
        const ang = Math.atan2(Bc[1] - M[1], Bc[0] - M[0]), nx = -Math.sin(ang), ny = Math.cos(ang);
        const body = [[M[0] - nx * 3.5, M[1] - ny * 3.5], [Bc[0] - nx * 13, Bc[1] - ny * 13], [Bc[0] + nx * 13, Bc[1] + ny * 13], [M[0] + nx * 3.5, M[1] + ny * 3.5]];
        k.poly(body, C.lime2);
        k.flat(() => {
          k.poly([[M[0], M[1]], [Bc[0], Bc[1]], body[2], body[3]], C.lime, { ns: true });
          k.poly([[M[0] - nx * 2.4, M[1] - ny * 2.4], [Bc[0] - nx * 9.5, Bc[1] - ny * 9.5], [Bc[0] - nx * 11.5, Bc[1] - ny * 11.5], [M[0] - nx * 3.2, M[1] - ny * 3.2]], lit(C.lime2, 0.6), { ns: true, op: 0.8 });
          const t = 0.42, b0 = [M[0] + (Bc[0] - M[0]) * t, M[1] + (Bc[1] - M[1]) * t], hw = 3.5 + 9.5 * t;
          k.stroke([[b0[0] - nx * hw, b0[1] - ny * hw], [b0[0] + nx * hw, b0[1] + ny * hw]], C.gold, 2);
        });
        k.poly(rell(Bc[0], Bc[1], 5.5, 14, ang, 16), C.gold, { sw: 1.6 });
        k.flat(() => k.poly(rell(Bc[0] + 0.8, Bc[1], 3.8, 11.2, ang, 14), C.ink3, { ns: true }));
        k.circ(M[0], M[1], 3.4, C.goldD, { sw: 1.2 });
        const sc = [M[0] + (Bc[0] - M[0]) * 0.68 + nx * 1.5, M[1] + (Bc[1] - M[1]) * 0.68 + ny * 1.5];
        k.circ(sc[0], sc[1], 4.8, INK, { sw: 1 });
        k.flat(() => k.sMark(sc[0], sc[1], 3.2, C.lime2));
        // sound rings
        const ring = (s, col) => k.stroke(rell(Bc[0] + Math.cos(ang) * 6 * s, Bc[1] + Math.sin(ang) * 6 * s, 6 * s, 15 * s, ang, 10, -1.1, 1.1), col, 2.2);
        for (const [i, s, col] of [[0, 1, CYAN], [1, 1.45, PINK]]) {
          k.g("anim-ping", () => k.flat(() => ring(s, col)), { st: `animation-delay:-${i * 1.2}s;transform-origin:0% 50%` });
        }
        k.g("act-crier-blast", () => k.flat(() => { ring(1.9, C.lime2); ring(2.4, CYAN); }));
      });
      // news sheets flying up
      const sheet = (x, y, rot, del, head) => k.g("anim-rise", () => {
        const pts = rell(x, y, 5, 6.5, rot, 4, Math.PI / 4, Math.PI * 2 + Math.PI / 4).slice(0, 4);
        k.poly(pts, "#fff6e6", { sw: 1.2 });
        k.flat(() => {
          const [a, bq, c, dq] = pts;
          const L = (t, u) => [a[0] + (bq[0] - a[0]) * u + (dq[0] - a[0]) * t, a[1] + (bq[1] - a[1]) * u + (dq[1] - a[1]) * t];
          k.stroke([L(0.25, 0.2), L(0.25, 0.8)], head, 2);
          for (const t of [0.5, 0.7]) k.stroke([L(t, 0.2), L(t, 0.8)], "#9a8a8a", 1);
          void c;
        });
      }, { st: `animation-delay:-${del}s;animation-duration:3.2s` });
      sheet(-34, -66, -0.3, 0, PINK);
      sheet(-14, -100, 0.25, 1.1, C.lime2);
      sheet(-44, -96, 0.15, 2.2, CYAN);
      // the crier on his soapbox, ringing out the news
      const sbx = k.crate(11, 25, 0, 9, boards);
      k.flat(() => k.sMark(...sbx.L(4.5, 4.5), 2.6, C.lime2));
      const cs = 0.92, cp = P(11, 25, 9);
      const X = (d) => r1(cp[0] + d * cs), Y = (d) => r1(cp[1] + d * cs);
      k.path(`M${X(-6.5)} ${Y(0)}L${X(-5)} ${Y(-17)}Q${X(0)} ${Y(-20)} ${X(5)} ${Y(-17)}L${X(6.5)} ${Y(0)}Z`, C.red);
      k.flat(() => {
        k.stroke([[X(-4.6), Y(-16)], [X(4.4), Y(-3)]], C.lime2, 2 * cs);
        k.stroke([[X(0), Y(-18)], [X(0), Y(-2)]], C.gold, 1.2, { dash: "0.1 3.4" });
      });
      k.circ(+X(0), +Y(-23), 4.6 * cs, "#f2c7a0");
      k.poly([[+X(-8), +Y(-25)], [+X(0), +Y(-33)], [+X(8), +Y(-25)], [+X(0), +Y(-27)]], "#2a1d33");
      k.line([[+X(5), +Y(-14)], [+X(10), +Y(-22)]], C.red, 2.4);
      k.g("anim-swing", () => {
        k.path(`M${X(7)} ${Y(-22)}Q${X(7)} ${Y(-30)} ${X(12)} ${Y(-30)}Q${X(17)} ${Y(-30)} ${X(17)} ${Y(-22)}Z`, C.gold);
        k.circ(+X(12), +Y(-21), 1.3, C.goldD, { sw: 0.8 });
      }, { st: "animation-duration:1.2s" });
      // the A-frame headline board out front
      const ab = P(36, 18, 0);
      k.poly([[ab[0] - 7, ab[1] + 2], [ab[0] - 3, ab[1] - 17], [ab[0] + 7, ab[1] - 15], [ab[0] + 9, ab[1] + 4]], boards.l);
      k.flat(() => {
        k.poly([[ab[0] - 4.6, ab[1] - 0.5], [ab[0] - 1.8, ab[1] - 14.6], [ab[0] + 6, ab[1] - 13], [ab[0] + 7.4, ab[1] + 1.4]], "#fff6e6", { ns: true });
        k.poly([[ab[0] - 2.4, ab[1] - 11.8], [ab[0] - 1.8, ab[1] - 14.6], [ab[0] + 6, ab[1] - 13], [ab[0] + 6.5, ab[1] - 10.2]], PINK, { ns: true });
        for (const t of [0, 3.5]) k.stroke([[ab[0] - 2.6 + t * 0.15, ab[1] - 7 + t], [ab[0] + 5.6 + t * 0.15, ab[1] - 5.6 + t]], "#9a8a8a", 1);
      });
      k.sendCoin(ab[0] + 1.6, ab[1] - 4.5, 2.6);
    },
  },
};
