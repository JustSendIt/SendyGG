// The Frontier, second half: the pooled vault, the shrine, the stream, the Send Marketplace
// (the Bazaar's tents: every market under one roof since 2026-12-04), the route finder and the stats hall
// (shared pieces live in b-frontier.js; anything new is kept in this file).
import { C, INK, mat, lit, shd } from "./palette.js";
import { P, r1, arcPts, dLine } from "./kit.js";
import { hot } from "./style.js";
import { PINK, CYAN, LIME, sandst, boards, boardsD, tin, plum, gold, white, stube, tube, facade, padlock, cylD, stripedCyl, stripedCone } from "./b-frontier.js";

// ---------- local pieces ----------
const ETH = C.eth, ETHD = C.ethD, ETHL = "#c9d6ff";
const VELVET = mat("#a8324a", 0.26, 0.36);
/** Rotate-and-place: maps local (x, y) (y down) to screen, about (cx, cy) by deg. */
const rot = (cx, cy, deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return (x, y) => [cx + x * c - y * s, cy + x * s + y * c];
};
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** A small ETH gem (three fills): centre (x, y), s = half height. */
function gemS(k, x, y, s, o = {}) {
  const w = s * 0.62;
  k.poly([[x, y - s], [x + w, y + 0.12 * s], [x, y + s], [x - w, y + 0.12 * s]], ETH, { sw: o.sw ?? 1.2, nol: o.nol });
  k.flat(() => {
    k.poly([[x, y - s], [x + w, y + 0.12 * s], [x, y + s], [x, y + 0.44 * s]], ETHD, { ns: true, op: 0.8 });
    k.poly([[x, y - s], [x - w, y + 0.12 * s], [x, y + 0.44 * s]], ETHL, { ns: true });
  });
}

/** A framed NFT (a hero portrait) seen face-on: centre (x, y), half-width s. pal = [backdrop, hero, glint]. */
function nft(k, x, y, s, pal, o = {}) {
  const w = s, h = s * 1.22, iw = w * 0.74, ih = h * 0.8;
  k.poly(rect(x - w, y - h, 2 * w, 2 * h), o.frame || C.gold, { sw: o.sw ?? 1.4 });
  k.flat(() => {
    k.poly(rect(x - iw, y - ih, 2 * iw, 2 * ih), pal[0], { ns: true });
    k.path(`M${r1(x - iw * 0.86)} ${r1(y + ih)}Q${r1(x - iw * 0.8)} ${r1(y + ih * 0.18)} ${r1(x)} ${r1(y + ih * 0.16)}Q${r1(x + iw * 0.8)} ${r1(y + ih * 0.18)} ${r1(x + iw * 0.86)} ${r1(y + ih)}Z`, pal[1], { ns: true });
    k.circ(x, y - ih * 0.28, iw * 0.44, pal[1], { ns: true });
    k.poly([[x - iw * 0.46, y - ih * 0.36], [x + iw * 0.46, y - ih * 0.36], [x + iw * 0.4, y - ih * 0.2], [x - iw * 0.4, y - ih * 0.2]], INK, { ns: true, op: 0.85 });
    k.circ(x + iw * 0.18, y - ih * 0.28, Math.max(0.7, iw * 0.1), pal[2], { ns: true });
    k.stroke([[x - w + 1.1, y + h - 1.5], [x - w + 1.1, y - h + 1.1], [x + w - 1.5, y - h + 1.1]], C.goldL, 1, { op: 0.85 });
  });
}

/** A price tag seen face-on, hanging from its string at (x, y): angled like the market glyph. mark = coin colour. */
function tag(k, x, y, s, deg, mark = LIME) {
  const T = rot(x, y, deg);
  k.flat(() => k.stroke([[x, y - s * 1.4], T(0, 0)], "#f4e9d8", 0.9));
  const sh = [[0, -s * 0.2], [s * 0.9, s * 0.7], [s * 0.9, s * 2.6], [-s * 0.9, s * 2.6], [-s * 0.9, s * 0.7]];
  k.poly(sh.map(([a, b]) => T(a, b)), "#fff6e6", { sw: 1 });
  k.flat(() => {
    const h = T(0, s * 0.55);
    k.circ(h[0], h[1], s * 0.2, "#7a5a40", { ns: true });
    const c = T(0, s * 1.65);
    k.circ(c[0], c[1], s * 0.5, mark, { ns: true });
    k.circ(c[0], c[1], s * 0.5, "none", { sc: INK, sw: 0.7, nol: true });
  });
}

/** A relic: a lime-glazed amphora (a locked veSEND position) with a gold band, the S mark and a padlock. Base at (x, y). */
function relic(k, x, y, s, col = "#9fd400", o = {}) {
  const m = mat(col, 0.3, 0.4);
  const X = (a) => r1(x + a * s), Y = (b) => r1(y - b * s);
  const d = `M${X(-3)} ${Y(0)}Q${X(-9)} ${Y(6)} ${X(-8)} ${Y(13)}Q${X(-7)} ${Y(19)} ${X(-3)} ${Y(20)}L${X(-3)} ${Y(24)}L${X(3)} ${Y(24)}L${X(3)} ${Y(20)}Q${X(7)} ${Y(19)} ${X(8)} ${Y(13)}Q${X(9)} ${Y(6)} ${X(3)} ${Y(0)}Z`;
  k.shaded(d, m.l, () => {
    k.ell(x + 6.5 * s, y - 12 * s, 6 * s, 14 * s, m.r, { ns: true });
    k.ell(x - 4.4 * s, y - 14 * s, 1.5 * s, 3.8 * s, m.hi, { ns: true, op: 0.85 });
    k.poly([[x - 10 * s, y - 18 * s], [x + 10 * s, y - 18 * s], [x + 10 * s, y - 16.4 * s], [x - 10 * s, y - 16.4 * s]], C.gold, { ns: true });
  });
  k.ell(x, y - 24 * s, 3.4 * s, 1.4 * s, m.lo, { sw: 1.2 });
  if (s >= 0.9) k.flat(() => k.sMark(x - 0.6 * s, y - 11 * s, 3.2 * s, shd(col, 0.55)));
  if (o.lock !== false) padlock(k, x + (o.lockX ?? 0) * s, y - (o.lockY ?? 5.5) * s, 0.4 * s);
}

/**
 * n coins riding along a screen polyline, drawn as round-capped dashes (pathLength = n, so the
 * coins sit exactly one unit apart and a dash offset of -1 moves each to the next coin's place).
 */
function coinDash(k, pts, n, o = {}) {
  const d = dLine(pts), w = o.w ?? 7;
  const lay = o.layers || [[INK, w + 3], [C.limeD, w], [C.lime2, w * 0.7]];
  for (const [c, sw] of lay) k.raw(`<path d="${d}" pathLength="${n}" fill="none" stroke="${k.cf(c)}" stroke-width="${r1(sw)}" stroke-linecap="round" stroke-dasharray="0.001 0.999"/>`);
}

/** A tin pail on the ground at world (x, y): a veSEND position's bucket, lime-banded, padlocked, holding ETH. */
function pail(k, x, y, fill) {
  const c = k.cyl(x, y, 0, 6, 10, tin, { bands: [0.55], bandColor: LIME, bandW: 2, cap: "#3a3550" });
  k.flat(() => {
    k.ell(c.top[0], c.top[1] + 0.6, c.R * 0.8, c.R * 0.36, ETH, { ns: true });
    k.ell(c.top[0] - 1.6, c.top[1] + 0.2, c.R * 0.3, c.R * 0.12, "#ffffff", { ns: true, op: 0.7 });
  });
  if (fill) gemS(k, c.top[0] + 1.5, c.top[1] - 2.4, 2.8);
  padlock(k, c.base[0] - 1, c.base[1] - 3.4, 0.3);
  return c;
}

export const FRONTIER2 = {
  lendVault: {
    name: "Pooled Vault",
    region: "frontier",
    concept: "A giant glass jar heaped with ETH gems on a teller's plinth: three funnels pour depositors' ETH down pipes into the pool, a teller window pays a gem out, and a borrower's NFT hangs chained and padlocked from a crane as collateral.",
    size: [260, 340], plate: [90, 90], mass: [56, 56, 84], wall: "#d39868",
    body(k) {
      const cx = -4, cy = -6;
      const glass = mat("#d3eef8", 0.2, 0.22);
      const neck = P(cx, cy, 74);
      // the pool's feeders: funnels on posts behind, each piping ETH into the jar's neck
      [[-34, -24, 104], [-14, -42, 112], [24, -38, 100]].forEach(([x, y, z], i) => {
        const top = P(x, y, z), sp = [top[0], top[1] + 14];
        k.line([P(x, y, 0), [top[0], top[1] + 10]], C.woodD, 2.4);
        k.line([sp, [neck[0] + (top[0] - neck[0]) * 0.1, neck[1] - 1]], tin.r, 3);
        k.path(`M${r1(top[0] - 9)} ${r1(top[1])}L${r1(top[0] - 2)} ${r1(top[1] + 11)}L${r1(top[0] - 2)} ${r1(top[1] + 14)}L${r1(top[0] + 2)} ${r1(top[1] + 14)}L${r1(top[0] + 2)} ${r1(top[1] + 11)}L${r1(top[0] + 9)} ${r1(top[1])}Z`, tin.l);
        k.flat(() => k.poly([[top[0] + 1.5, top[1]], [top[0] + 9, top[1]], [top[0] + 2, top[1] + 11]], tin.r, { ns: true }));
        k.ell(top[0], top[1], 9, 3.4, tin.t);
        k.flat(() => k.ell(top[0], top[1], 6.4, 2.1, C.ink3, { ns: true }));
        gemS(k, top[0], top[1] - 3, 4.2);
        k.g("anim-roll", () => gemS(k, sp[0], sp[1] + 1, 3.4), { st: `--rx:${r1(neck[0] - sp[0])}px;--ry:${r1(neck[1] - sp[1])}px;animation-duration:3.6s;animation-delay:-${(i * 1.2).toFixed(1)}s` });
      });
      // the teller's plinth
      const pl = k.box(-28, -30, 0, 48, 48, 15, sandst);
      k.flat(() => {
        for (const u of [4, 44]) k.fq(pl.L, u - 1.6, 1, u + 1.6, 14, lit(sandst.l, 0.25), { ns: true });
        for (const u of [6, 24, 42]) k.fq(pl.R, u - 1.6, 1, u + 1.6, 14, lit(sandst.r, 0.18), { ns: true });
      });
      // the teller window: ETH paid out to a borrower
      k.fq(pl.L, 13, 3, 35, 13, C.brass, { sw: 1.4 });
      k.fq(pl.L, 15, 4.5, 33, 11.5, "#2a1d33", { ns: true });
      k.flat(() => { for (let u = 18; u < 33; u += 3.6) k.fstroke(pl.L, [[u, 4.5], [u, 11.5]], C.goldD, 1); });
      k.fq(pl.L, 12, 1.5, 36, 3.2, C.gold);
      k.box(-30, -32, 15, 52, 52, 3, sandst);
      stube(k, [P(-30, 20, 16.5), P(22, 20, 16.5), P(22, -32, 16.5)], LIME, 1.3, false);
      const tw = pl.L(24, 3);
      k.g("act-hop", () => gemS(k, tw[0], tw[1] - 3.5, 4));
      // the jar, heaped with the pooled ETH
      const J = cylD(cx, cy, 18, 21, 42);
      k.glow(J.bx, J.by - 22, 34, 30, ETH, 0.45, { cls: "anim-glow" });
      k.shaded(J.d, glass.l, () => {
        k.path(`M${r1(J.bx - J.R)} ${r1(J.by - 30)}Q${r1(J.bx)} ${r1(J.by - 40)} ${r1(J.bx + J.R)} ${r1(J.by - 30)}L${r1(J.bx + J.R)} ${r1(J.by + 20)}L${r1(J.bx - J.R)} ${r1(J.by + 20)}Z`, "#6f86e6", { ns: true, op: 0.55 });
        const rows = [[-6, [-13, 0, 13], 6], [-2, [-21, -7, 7, 21], 7], [-15, [-14, 0, 14], 7], [-27, [-7, 8], 6.4]];
        for (const [yy, xs, s] of rows) for (const xx of xs) gemS(k, J.bx + xx, J.by + yy, s, { sw: 1 });
        k.g("anim-float", () => gemS(k, J.bx + 1, J.by - 38, 5.4, { sw: 1 }), { st: "animation-duration:2.6s" });
        k.poly([[J.bx + J.R * 0.42, J.ty - 20], [J.bx + J.R * 1.2, J.ty - 20], [J.bx + J.R * 1.2, J.by + 20], [J.bx + J.R * 0.42, J.by + 20]], "#7fb6d8", { ns: true, op: 0.4 });
      });
      k.flat(() => {
        k.stroke([[J.bx - J.R * 0.7, J.ty + 5], [J.bx - J.R * 0.7, J.by - 2]], "#ffffff", 3.2, { op: 0.75 });
        k.stroke([[J.bx - J.R * 0.48, J.ty + 8], [J.bx - J.R * 0.48, J.ty + 20]], "#ffffff", 1.4, { op: 0.6 });
        k.stroke([[J.bx + J.R * 0.6, J.ty + 8], [J.bx + J.R * 0.6, J.by - 6]], "#ffffff", 1.2, { op: 0.4 });
      });
      k.dome(cx, cy, 60, 21, 11, glass);
      k.cyl(cx, cy, 68, 12, 6, glass);
      // the lid (it pops on hover)
      k.g("act-pop", () => {
        k.cyl(cx, cy, 74, 13.6, 7, gold, { bands: [0.35, 0.7], bandColor: C.goldD, bandW: 1.2 });
        const lt = P(cx, cy, 81);
        k.sphere(lt[0], lt[1] - 2.6, 3.6, 3.2, gold);
      });
      // the collateral: a borrower's NFT hangs from a crane, chained and padlocked
      const cb = P(40, -32, 0), ct = P(40, -32, 66), ce = P(40, -13, 66);
      k.line([cb, ct], C.iron, 3);
      k.line([P(40, -32, 50), P(40, -20, 66)], C.iron, 1.8);
      k.line([ct, ce], C.iron, 3);
      k.circ(ct[0], ct[1], 2.2, C.gold);
      k.g("act-swing", () => {
        k.chain([[ce[0], ce[1] + 1], [ce[0], ce[1] + 11]], { link: 4, w: 1.4 });
        nft(k, ce[0], ce[1] + 24, 9.5, ["#2b1f4a", PINK, CYAN]);
        padlock(k, ce[0], ce[1] + 14, 0.5);
      });
    },
  },

  restaking: {
    name: "Compounding Shrine",
    region: "frontier",
    concept: "An open sandstone rotunda under a plum dome, ringed by a gold rail on which $SEND coins circle the shrine without end: a locked veSEND relic glows on the altar inside, and its harvested coins keep riding the ring back into it.",
    size: [260, 360], plate: [92, 92], mass: [62, 62, 100], wall: "#d39868",
    css: `.anim-restaking-orbit{animation:restaking-orbit 1.5s linear infinite}
@keyframes restaking-orbit{from{stroke-dashoffset:0}to{stroke-dashoffset:-1}}
${hot(".act-restaking-race")}{animation-duration:.32s}`,
    body(k) {
      const cx = 6, cy = -6, ringZ = 28, RR = 38;
      const rc = P(cx, cy, ringZ), ra = RR * 1.414, rb = RR * 0.707;
      const ring = (front) => {
        const pts = arcPts(rc[0], rc[1], ra, rb, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2, 28);
        // struts tie the rail to the pillars
        for (const a of front ? [Math.PI * 0.25, Math.PI * 0.75] : [Math.PI * 1.25, Math.PI * 1.75]) {
          k.line([[rc[0] + ra * 0.52 * Math.cos(a), rc[1] + rb * 0.52 * Math.sin(a)], [rc[0] + ra * Math.cos(a), rc[1] + rb * Math.sin(a)]], C.brass, 1.8);
        }
        k.line(pts, C.goldD, 2.4);
        k.g("anim-restaking-orbit act-restaking-race", () => coinDash(k, pts, 9, { w: 7.4 }));
      };
      ring(false);
      k.slab(cx, cy, 0, 30, 5, sandst);
      k.slab(cx, cy, 5, 25, 4, sandst);
      const cols = Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 12;
        return [cx + 20 * Math.cos(a), cy + 20 * Math.sin(a)];
      }).sort((p, q) => p[0] + p[1] - (q[0] + q[1]));
      const pillar = ([x, y]) => k.cyl(x, y, 9, 3.2, 40, sandst, { bands: [0.06, 0.94], bandColor: C.goldD, bandW: 1.4 });
      cols.filter(([x, y]) => x + y < cx + cy).forEach(pillar);
      // the altar and the locked veSEND relic, glowing as it compounds
      k.cyl(cx, cy, 9, 7, 5, sandst, { cap: lit(sandst.t, 0.2) });
      const al = P(cx, cy, 14);
      k.glow(al[0], al[1] - 14, 26, 24, LIME, 0.6, { cls: "anim-glow" });
      k.g("act-pop", () => relic(k, al[0], al[1], 0.95, "#a6dc00", { lockY: 6 }));
      cols.filter(([x, y]) => x + y >= cx + cy).forEach(pillar);
      // entablature, dome and the compounding sign on top
      k.cyl(cx, cy, 49, 24, 5, sandst, { bands: [0.5], bandColor: C.goldD, bandW: 1.3 });
      const top = k.dome(cx, cy, 54, 23, 26, plum, { ribs: 6 });
      k.line([[top[0], top[1] + 2], [top[0], top[1] - 7]], C.gold, 2.4);
      const fc = [top[0], top[1] - 17];
      for (const s of [0, Math.PI]) {
        k.line(arcPts(fc[0], fc[1], 12.5, 12.5, s + 0.5, s + Math.PI - 0.25, 8), C.gold, 2.6);
        const a = s + Math.PI - 0.25, e = [fc[0] + 12.5 * Math.cos(a), fc[1] + 12.5 * Math.sin(a)];
        const tx = -Math.sin(a), ty = Math.cos(a);
        k.poly([[e[0] + tx * 5.5, e[1] + ty * 5.5], [e[0] - ty * 4.4 - tx, e[1] + tx * 4.4 - ty], [e[0] + ty * 4.4 - tx, e[1] - tx * 4.4 - ty]], C.gold, { sw: 1.3 });
      }
      k.sendCoin(fc[0], fc[1], 7.4);
      // the front half of the ring passes in front of the pillars
      ring(true);
      // a stack of harvested $SEND on the step
      k.coinStack(36, 22, 0, 3, 4.2);
      k.coinStack(42, 12, 0, 2, 4.2);
    },
  },

  stream: {
    name: "Revenue Stream",
    region: "frontier",
    concept: "A timber water tower crowned with the ETH gem, with a ticking clock on its tank, pours into a raised sluice where ETH gems flow along second by second; spouts on the sluice's lip pour each share into a row of lime-banded, padlocked veSEND pails.",
    size: [270, 360], plate: [96, 90], mass: [64, 52, 96], wall: "#b47a4e",
    css: `.anim-stream-flow{animation:stream-flow 1.5s linear infinite}
@keyframes stream-flow{from{transform:translate(0,0)}to{transform:translate(12px,0px)}}
${hot(".act-stream-surge")}{animation-duration:.36s}`,
    body(k) {
      const tx = -24, ty = -22, Zl = 58;
      // the tower: four legs with cross braces, a deck, the tank and its roof
      const leg = ([a, b]) => k.line([P(tx + a, ty + b, 0), P(tx + a * 0.8, ty + b * 0.8, Zl)], C.woodD, 3);
      const xb = (p, q) => k.flat(() => {
        for (const [z0, z1] of [[4, 30], [30, 56]]) {
          k.stroke([P(tx + p[0], ty + p[1], z0), P(tx + q[0] * 0.85, ty + q[1] * 0.85, z1)], C.woodD, 1.6);
          k.stroke([P(tx + q[0], ty + q[1], z0), P(tx + p[0] * 0.85, ty + p[1] * 0.85, z1)], C.woodD, 1.6);
        }
      });
      leg([-12, -12]);
      xb([-12, -12], [12, -12]);
      xb([-12, -12], [-12, 12]);
      leg([12, -12]);
      leg([-12, 12]);
      xb([-12, 12], [12, 12]);
      xb([12, 12], [12, -12]);
      leg([12, 12]);
      k.box(tx - 14, ty - 14, Zl, 28, 28, 3, boardsD);
      const tk = k.cyl(tx, ty, Zl + 3, 15.5, 28, boards, { bands: [0.1, 0.9], bandColor: C.iron, bandW: 2 });
      k.flat(() => {
        const L = tk.base[0] - tk.R, Rr = tk.base[0] + tk.R;
        k.path(`M${r1(L)} ${r1(tk.base[1] - 21)}A${r1(tk.R)} ${r1(tk.R / 2)} 0 0 0 ${r1(Rr)} ${r1(tk.base[1] - 21)}`, "none", { sc: LIME, sw: 2.6 });
      });
      const ap = k.cone(tx, ty, Zl + 31, 17.5, 16, plum, { brim: 2 });
      gemS(k, ap[0], ap[1] - 7, 7);
      // the clock: its second hand ticks round once a minute
      const cc = [tk.base[0] - 2, tk.base[1] - 8];
      k.ell(cc[0], cc[1], 7.4, 7.4, C.cream, { sw: 1.4 });
      k.flat(() => {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          k.stroke([[cc[0] + 5.4 * Math.cos(a), cc[1] + 5.4 * Math.sin(a)], [cc[0] + 6.6 * Math.cos(a), cc[1] + 6.6 * Math.sin(a)]], INK, i % 3 ? 0.8 : 1.4);
        }
        k.stroke([cc, [cc[0] + 3, cc[1] + 1.6]], INK, 1.6);
      });
      k.g("anim-tick", () => {
        k.pivot(cc[0], cc[1], 6);
        k.stroke([cc, [cc[0], cc[1] - 5.8]], C.red, 1.2);
      });
      k.circ(cc[0], cc[1], 1.2, C.goldD, { ns: true });
      // the stream: a raised plank sluice running across the yard (level on screen, so it reads as one band)
      const A = [-8, 12], Ls = 46, hw = 7, zf = 10, zt = 16;
      const at = (t, o = 0) => [A[0] + t + o, A[1] - t + o];
      const W = (q, z) => P(q[0], q[1], z);
      // the tower's spout swings out over the head of the sluice and pours
      const head = at(3);
      const s0 = P(tx + 11, ty + 11, Zl + 8), s1 = W(head, Zl + 8), s2 = W(head, 40);
      k.line([s0, s1, s2], C.brass, 3.6);
      k.circ(s1[0] - 1, s1[1] - 3.8, 3.4, C.red, { sw: 1.2 });
      k.g("anim-flow act-stream-surge", () => k.flat(() => {
        const d = [[s2[0], s2[1] + 1], W(head, zt)];
        k.stroke(d, ETH, 6, { dash: "6 5" });
        k.stroke(d, "#ffffff", 2, { dash: "6 5" });
      }));
      for (const t of [2, 16, 30, 44]) for (const o of [-hw + 1.5, hw - 1.5]) k.line([W(at(t, o), 0), W(at(t, o), zf)], C.woodD, 2.4);
      const front = mat("#9f6a44", 0.26, 0.36);
      k.poly([W(at(0, hw), zf), W(at(Ls, hw), zf), W(at(Ls, hw), zt), W(at(0, hw), zt)], front.l);
      k.poly([W(at(Ls, hw), zf), W(at(Ls, -hw), zf), W(at(Ls, -hw), zt), W(at(Ls, hw), zt)], boards.r);
      k.poly([W(at(0, -hw), zt), W(at(Ls, -hw), zt), W(at(Ls, hw), zt), W(at(0, hw), zt)], boards.t);
      k.flat(() => { for (let t = 7; t < Ls; t += 8) k.stroke([W(at(t, hw), zf + 0.6), W(at(t, hw), zt - 0.6)], front.lo, 1, { op: 0.7 }); });
      const wp = [W(at(1.4, -hw + 1.6), zt), W(at(Ls - 1.6, -hw + 1.6), zt), W(at(Ls - 1.6, hw - 1.6), zt), W(at(1.4, hw - 1.6), zt)];
      const up = (q, d) => [q[0], q[1] - d];
      const clip = [wp[3], wp[2], up(wp[1], 16), up(wp[0], 16)];
      k.shaded("M" + clip.map((q) => r1(q[0]) + " " + r1(q[1])).join("L") + "Z", "none", () => {
        k.poly(wp, "#3f7fe0", { ns: true });
        k.flat(() => {
          k.stroke([W(at(2, -2.5), zt + 0.1), W(at(Ls - 2, -2.5), zt + 0.1)], "#a9c8ff", 1.3, { op: 0.75, dash: "6 8" });
          k.stroke([W(at(4, 3), zt + 0.1), W(at(Ls - 2, 3), zt + 0.1)], "#a9c8ff", 1, { op: 0.5, dash: "4 10" });
        });
        k.g("anim-stream-flow act-stream-surge", () => {
          for (let i = -1; i < 8; i++) {
            const p = W(at(3 + i * 6, 0.5), zt + 0.6);
            gemS(k, p[0], p[1] - 3.4, 4.6, { sw: 1.1 });
          }
        });
      }, { nol: true, sw: 0 });
      k.stroke([W(at(0, hw), zt), W(at(Ls, hw), zt)], boards.hi, 1.3);
      // spouts on the front lip pour each veSEND position its share into its pail
      const pails = [[5, 0], [14.5, 1], [24, 0], [33.5, 1]];
      for (const [t] of pails) {
        k.poly([W(at(t - 1.6, hw), zt - 0.5), W(at(t + 1.6, hw), zt - 0.5), W(at(t + 1.2, hw + 6), zt - 3), W(at(t - 1.2, hw + 6), zt - 3)], C.brass, { sw: 1.1 });
      }
      for (const [t, f] of pails) { const q = at(t, hw + 14); pail(k, q[0], q[1], f); }
      k.g("anim-flow act-stream-surge", () => k.flat(() => {
        for (const [t] of pails) {
          const d = [W(at(t, hw + 6.4), zt - 3.4), W(at(t, hw + 8.2), 10.5)];
          k.stroke(d, ETH, 3.2, { dash: "3 8" });
          k.stroke(d, "#ffffff", 1.1, { dash: "3 8" });
        }
      }), { st: "animation-delay:-.4s" });
    },
  },

  // the Send Marketplace (every market under one roof, 2026-12-04) on the 2D map: the Bazaar's striped tents, where it stood
  market: {
    name: "Send Marketplace",
    region: "frontier",
    concept: "A big pink-and-cream striped top with a cyan side tent and bunting, and out front a display rail where framed NFTs hang at fixed prices; an arrow sign by the path pays a $SEND coin to whoever brought the buyer.",
    size: [290, 330], plate: [100, 96], mass: [72, 72, 76], wall: "#ffc4e6",
    body(k) {
      // the side tent (cyan) behind
      stripedCyl(k, 32, -30, 0, 13, 14, "#e9fbff", CYAN, 10);
      stripedCone(k, 32, -30, 14, 16, 24, "#e9fbff", CYAN, 10);
      k.flag(32, -30, 37, 12, PINK, { w: 12, h: 8, pennant: true });
      // the big top
      const w = stripedCyl(k, -2, -8, 0, 30, 22, "#fff1dc", PINK, 14);
      const E = (a, z) => [w.bx + w.R * Math.cos(a), w.by + (w.R / 2) * Math.sin(a) - z];
      k.poly([E(0.64 * Math.PI, 0), E(0.36 * Math.PI, 0), E(0.36 * Math.PI, 15), E(0.5 * Math.PI, 20), E(0.64 * Math.PI, 15)], "#2a1838");
      const eg = E(0.5 * Math.PI, 8);
      k.glow(eg[0], eg[1], 20, 14, C.gold, 0.6, { cls: "anim-glow" });
      k.poly([E(0.66 * Math.PI, 0), E(0.6 * Math.PI, 0), E(0.52 * Math.PI, 19), E(0.64 * Math.PI, 17)], PINK, { sw: 1.4 });
      k.poly([E(0.34 * Math.PI, 0), E(0.4 * Math.PI, 0), E(0.48 * Math.PI, 19), E(0.36 * Math.PI, 17)], shd(PINK, 0.2), { sw: 1.4 });
      const ap = stripedCone(k, -2, -8, 22, 36, 52, "#fff1dc", PINK, 16);
      // scalloped valance round the front of the eave
      k.flat(() => {
        const [bx, by] = P(-2, -8, 22), R = 36 * 1.414;
        for (let i = 0; i < 9; i++) {
          const a0 = (i / 9) * Math.PI, a1 = ((i + 1) / 9) * Math.PI;
          const p0 = [bx + R * Math.cos(a0), by + (R / 2) * Math.sin(a0) + 1], p1 = [bx + R * Math.cos(a1), by + (R / 2) * Math.sin(a1) + 1];
          k.path(`M${r1(p0[0])} ${r1(p0[1])}Q${r1((p0[0] + p1[0]) / 2)} ${r1((p0[1] + p1[1]) / 2 + 6)} ${r1(p1[0])} ${r1(p1[1])}Z`, i % 2 ? PINK : C.gold, { sc: INK, sw: 1 });
        }
      });
      k.line([[ap[0], ap[1] + 2], [ap[0], ap[1] - 16]], C.woodD, 2.2);
      k.g("anim-flag", () => k.poly([[ap[0], ap[1] - 16], [ap[0] + 18, ap[1] - 12], [ap[0], ap[1] - 6]], LIME), { st: "transform-origin:0% 50%" });
      k.circ(ap[0], ap[1] - 17, 2.4, C.gold);
      // bunting to two poles
      for (const [x, y, dl] of [[-44, -10, 0], [44, -4, 1.3]]) {
        const pb = P(x, y, 0), pt = [pb[0], pb[1] - 44];
        k.line([pb, pt], C.woodD, 2.2);
        k.circ(pt[0], pt[1] - 1, 2, C.gold);
        const a = [ap[0] + (x < 0 ? -5 : 5), ap[1] + 14];
        const pts = Array.from({ length: 9 }, (_, i) => {
          const t = i / 8;
          return [a[0] + (pt[0] - a[0]) * t, a[1] + (pt[1] - a[1]) * t + Math.sin(t * Math.PI) * 6];
        });
        k.line(pts, "#f4e9d8", 1, { noink: true });
        k.g("anim-sway", () => k.flat(() => {
          for (let i = 1; i < 8; i++) {
            const p = pts[i];
            k.poly([[p[0] - 3.2, p[1]], [p[0] + 3.2, p[1]], [p[0], p[1] + 6.5]], [CYAN, LIME, PINK][i % 3], { sw: 0.8 });
          }
        }), { st: `animation-delay:-${dl}s;animation-duration:3.4s` });
      }
      // the display rail: framed NFTs for sale at a fixed price
      const r0 = P(-16, 32, 0), r1_ = P(32, 32, 0), Hh = 38;
      k.line([r0, [r0[0], r0[1] - Hh]], C.woodD, 2.6);
      k.line([r1_, [r1_[0], r1_[1] - Hh]], C.woodD, 2.6);
      k.line([[r0[0] - 2, r0[1] - Hh + 1], [r1_[0] + 2, r1_[1] - Hh - 1]], C.woodD, 3);
      const arts = [["#2b1f4a", PINK, CYAN], ["#14365a", LIME, PINK], ["#3a1d2a", C.gold, CYAN]];
      [0.2, 0.5, 0.8].forEach((t, i) => {
        const hx = r0[0] + (r1_[0] - r0[0]) * t, hy = r0[1] - Hh + (r1_[1] - r0[1]) * t + 1;
        k.g("act-swing", () => {
          k.line([[hx, hy], [hx - 4, hy + 6]], "#f4e9d8", 0.9, { noink: true });
          k.line([[hx, hy], [hx + 4, hy + 6]], "#f4e9d8", 0.9, { noink: true });
          nft(k, hx, hy + 16.5, 8.6, arts[i]);
          tag(k, hx + 8, hy + 24, 2.8, -24, i === 1 ? ETH : LIME);
        }, { st: `animation-delay:-${(i * 0.27).toFixed(2)}s` });
      });
      // the referral sign: an arrow pointing buyers in, paying its cut in $SEND
      const sp = P(42, 12, 0);
      k.line([sp, [sp[0], sp[1] - 30]], C.woodD, 2.4);
      k.poly([[sp[0] + 12, sp[1] - 33], [sp[0] - 6, sp[1] - 28], [sp[0] - 13, sp[1] - 23], [sp[0] - 6, sp[1] - 18], [sp[0] + 12, sp[1] - 23]], CYAN);
      k.flat(() => k.stroke([[sp[0] - 9, sp[1] - 23], [sp[0] + 10, sp[1] - 28.4]], "#ffffff", 1.2, { op: 0.8 }));
      k.sendCoin(sp[0] + 4, sp[1] - 41, 5.4);
    },
  },

  aggregator: {
    name: "Route Finder",
    region: "frontier",
    concept: "A slim sandstone surveyor's tower crowned by a giant brass compass whose lime needle hunts for the cheapest route; at its foot the road forks, left to the market's balance of $SEND and ETH, right to the rocket on its bonding curve.",
    size: [250, 400], plate: [88, 88], mass: [40, 40, 130], wall: "#d39868",
    css: `${hot(".act-aggregator-find")}{transform-origin:50% 50%;animation:aggregator-find 2.2s cubic-bezier(.2,.7,.3,1) infinite}
@keyframes aggregator-find{0%{transform:rotate(0deg)}55%{transform:rotate(-800deg)}70%{transform:rotate(-752deg)}82%,100%{transform:rotate(-765deg)}}`,
    body(k) {
      // the road: in from the front, forking to the market (left) and the curve (right)
      const road = (pts, wdt) => k.flat(() => {
        const sp = pts.map(([x, y]) => P(x, y, 0));
        k.stroke(sp, shd("#e8b18a", 0.16), wdt + 3);
        k.stroke(sp, lit("#e8b18a", 0.22), wdt);
      });
      road([[32, 38], [20, 20]], 9);
      road([[20, 20], [6, 23], [-9, 22]], 7);
      road([[20, 20], [25, 6], [27, -4]], 7);
      // the market: a balance trading $SEND for ETH
      const mb = P(-15, 21, 0), mt = [mb[0], mb[1] - 22];
      k.box(-19, 17, 0, 8, 8, 3, boardsD);
      k.line([[mb[0], mb[1] - 3], mt], C.brass, 2.2);
      k.line([[mt[0] - 12, mt[1] + 1.2], [mt[0] + 12, mt[1] - 1.2]], C.brass, 2);
      for (const sd of [-1, 1]) {
        const px = mt[0] + sd * 11, py = mt[1] - sd * 1.1;
        k.flat(() => { k.stroke([[px, py], [px - 3, py + 7]], INK, 0.8); k.stroke([[px, py], [px + 3, py + 7]], INK, 0.8); });
        k.ell(px, py + 7.5, 4.6, 1.8, C.brass, { sw: 1.1 });
        if (sd < 0) k.sendCoin(px, py + 3.4, 3.6);
        else gemS(k, px, py + 2.4, 3.6);
      }
      k.circ(mt[0], mt[1], 1.8, C.goldD);
      // the curve: a lime rail climbing to the rocket
      const cpts = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8;
        return P(24 + t * 18, -6 - t * 18, 4 + 30 * t * t);
      });
      for (const i of [3, 6, 8]) k.line([[cpts[i][0], cpts[i][1]], [cpts[i][0], P(24 + (i / 8) * 18, -6 - (i / 8) * 18, 0)[1]]], C.woodD, 1.6);
      k.line(cpts, LIME, 2.4);
      const rk = cpts[8];
      k.rocket(rk[0] + 3, rk[1] - 10, 8, { deg: 32 });
      // the tower
      k.slab(-8, -16, 0, 16, 4, sandst);
      const tw = k.cyl(-8, -16, 4, 11, 78, sandst, { bands: [0.32, 0.66], bandColor: shd("#d39868", 0.3), bandW: 2 });
      for (const z of [22, 46]) {
        const p = P(-8, -16, z);
        k.path(`M${r1(p[0] - 8)} ${r1(p[1] + 8)}L${r1(p[0] - 8)} ${r1(p[1])}Q${r1(p[0] - 5)} ${r1(p[1] - 5)} ${r1(p[0] - 2)} ${r1(p[1])}L${r1(p[0] - 2)} ${r1(p[1] + 9)}Z`, C.glass, { sw: 1.4 });
      }
      void tw;
      k.slab(-8, -16, 82, 16, 3, boardsD);
      const bt = P(-8, -16, 85);
      k.flat(() => {
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI, p = [bt[0] + 21.5 * Math.cos(a), bt[1] + 10.8 * Math.sin(a)];
          k.stroke([p, [p[0], p[1] - 6]], C.woodD, 1.5);
        }
      });
      k.ell(bt[0], bt[1] - 6, 21.5, 10.8, "none", { sc: C.woodD, sw: 1.8, nol: true });
      stube(k, arcPts(bt[0], bt[1] + 1.5, 22.6, 11.3, 0, Math.PI, 12), LIME, 1.2, false);
      // the compass: a brass ring and a rose, with the needle hunting for the best price
      const cc = [bt[0], bt[1] - 34];
      for (const s of [-1, 1]) k.line([[bt[0] + s * 7, bt[1] + 1], [cc[0] + s * 15, cc[1] + 13]], C.brass, 2.4);
      k.glow(cc[0], cc[1], 27, 27, C.gold, 0.4, { cls: "anim-glow" });
      k.circ(cc[0] + 3, cc[1] + 1, 23, C.goldD);
      k.circ(cc[0], cc[1], 23, C.brass);
      k.circ(cc[0], cc[1], 18.5, C.cream, { sw: 1.4 });
      k.flat(() => {
        const star = [];
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = i % 4 === 0 ? 16.5 : i % 2 ? 4.4 : 9;
          star.push([cc[0] + r * Math.cos(a), cc[1] + r * Math.sin(a)]);
        }
        k.poly(star, "#f1d9a6", { ns: true });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          k.circ(cc[0] + 20.8 * Math.cos(a), cc[1] + 20.8 * Math.sin(a), i % 2 ? 0.9 : 1.5, C.goldL, { ns: true });
        }
        k.circ(cc[0], cc[1] - 20.8, 2.2, LIME, { ns: true });
      });
      k.g("anim-needle act-aggregator-find", () => {
        k.pivot(cc[0], cc[1], 17);
        k.poly([[cc[0], cc[1] - 16.5], [cc[0] + 3.4, cc[1]], [cc[0] - 3.4, cc[1]]], LIME, { sw: 1.2 });
        k.poly([[cc[0], cc[1] + 16.5], [cc[0] + 3.4, cc[1]], [cc[0] - 3.4, cc[1]]], PINK, { sw: 1.2 });
      }, { st: "animation-duration:6s" });
      k.circ(cc[0], cc[1], 2.6, C.goldD);
      // the fork's signpost: the market lit (cheapest now), the curve dim
      const pb = P(20, 20, 0);
      k.line([pb, [pb[0], pb[1] - 50]], C.woodD, 3);
      const board = (y0, dir, col, on) => {
        const a = [pb[0], pb[1] - y0], e = [a[0] + dir * 11, a[1] + 2.5];
        k.poly([[a[0] - dir * 3, a[1] - 4], [e[0], e[1] - 4], [e[0] + dir * 6, e[1] + 1], [e[0], e[1] + 5.5], [a[0] - dir * 3, a[1] + 5.5]], on ? col : shd(col, 0.4));
        if (on) k.flat(() => k.stroke([[a[0] - dir, a[1] + 0.6], [e[0] + dir * 2, e[1] + 1]], "#ffffff", 1.2, { op: 0.75 }));
      };
      k.g("act-pop", () => board(46, -1, LIME, true));
      board(34, 1, PINK, false);
      k.circ(pb[0], pb[1] - 51, 2.4, C.gold);
    },
  },

  stats: {
    name: "Stats Hall",
    region: "frontier",
    concept: "A clean white hall whose roof is a giant bar chart, the bars rising left to right and topped with an ETH gem and a $SEND coin, with a neon line chart on its side and a pie-chart sign out front, all read straight from the chain.",
    size: [270, 330], plate: [96, 90], mass: [64, 52, 76], wall: "#eef1f8",
    css: `.anim-stats-beat{transform-box:fill-box;transform-origin:50% 100%;animation:stats-beat 2.6s ease-in-out infinite}
@keyframes stats-beat{0%,100%{transform:scaleY(1)}50%{transform:scaleY(1.1)}}
${hot(".act-stats-jump .anim-stats-beat")}{animation:stats-jump .55s cubic-bezier(.2,1.6,.4,1) infinite alternate}
@keyframes stats-jump{from{transform:scaleY(1)}to{transform:scaleY(1.22)}}`,
    body(k) {
      const b = k.box(-32, -28, 0, 60, 46, 24, white);
      k.fq(b.L, 2, 8, 58, 19, "#26304a");
      k.flat(() => {
        for (let u = 3; u < 57; u += 8) k.fq(b.L, u, 9, u + 6.5, 18, u > 18 && u < 34 ? "#26304a" : "#5fd6ef", { ns: true, op: 0.85 });
        k.fpoly(b.L, [[2, 19], [12, 19], [2, 11]], "#ffffff", { ns: true, op: 0.2 });
      });
      k.door(b.L, 22, 12, 17, { color: "#26304a", frame: "#8a92a6", lit: true });
      // the side screen: a neon line chart
      k.fq(b.R, 4, 4, 42, 21, "#120a20");
      k.flat(() => { for (const v of [9, 14, 19]) k.fstroke(b.R, [[6, v], [40, v]], "#3a3a5a", 0.8); });
      const pts = [[7, 8], [12, 11], [17, 9.5], [23, 14], [28, 13], [33, 17], [39, 19.5]];
      tube(k, b.R, pts, PINK, 1.3, false);
      k.flat(() => { for (const p of pts) k.fcirc(b.R, p[0], p[1], 1.1, CYAN, { ns: true }, 6); });
      k.box(-33, -29, 24, 62, 48, 3, mat("#c9cfdd", 0.15, 0.3));
      stube(k, [P(-33, 19, 25.5), P(29, 19, 25.5), P(29, -29, 25.5)], CYAN, 1.1, false);
      // the bar-chart roof: bars rising toward the back, pumping while the chain is read. The bars
      // only ever grow from their resting height, so a static ink silhouette of each (which the
      // scaffold and ruin ghosts are drawn from) always stays hidden behind them.
      const bars = [[16, CYAN], [24, PINK], [32, C.gold], [42, PINK], [54, LIME]];
      const none = { t: "none", l: "none", r: "none" };
      for (let i = bars.length - 1; i >= 0; i--) k.box(-6, 9 - i * 9.6, 27, 13, 7, bars[i][0], none, { ns: true });
      k.g("act-stats-jump", () => { for (let i = bars.length - 1; i >= 0; i--) {
        const [hh, col] = bars[i], y = 9 - i * 9.6;
        k.g("anim-stats-beat", () => {
          const bx = k.box(-6, y, 27, 13, 7, hh, mat(col, 0.3, 0.38));
          k.flat(() => k.fstroke(bx.L, [[0.6, hh - 1.2], [12.4, hh - 1.2]], "#ffffff", 1.1, { op: 0.65 }));
          const t = P(0.5, y + 3.5, 27 + hh);
          if (i === 3) gemS(k, t[0], t[1] - 7, 6.4);
          if (i === 4) k.sendCoin(t[0], t[1] - 8.5, 7.2);
        }, { st: `animation-delay:-${(i * 0.42).toFixed(2)}s` });
      } });
      // the chart's front ledge hides the bars' feet
      k.box(-8, 16.5, 27, 17, 2.5, 4, mat("#c9cfdd", 0.15, 0.3));
      // the pie-chart sign on its mast at the roof's front corner
      const pp = P(-24, 12, 27), pc = [pp[0], pp[1] - 30];
      k.line([pp, [pp[0], pp[1] - 18]], C.iron, 2.4);
      k.circ(pc[0] + 1.5, pc[1] + 1.5, 12.5, C.ink3);
      k.circ(pc[0], pc[1], 12.5, "#1a1230");
      k.flat(() => {
        k.poly([pc, ...arcPts(pc[0], pc[1], 10, 10, -Math.PI / 2, Math.PI * 0.3, 8)], PINK, { ns: true });
        k.poly([pc, ...arcPts(pc[0], pc[1], 10, 10, Math.PI * 0.3, Math.PI * 0.95, 6)], CYAN, { ns: true });
        k.poly([pc, ...arcPts(pc[0], pc[1], 10, 10, Math.PI * 0.95, Math.PI * 1.22, 4)], C.gold, { ns: true });
      });
      const off = [pc[0] - 2.2, pc[1] - 2.6];
      k.poly([off, ...arcPts(off[0], off[1], 10, 10, Math.PI * 1.22, Math.PI * 1.5, 4)], LIME, { sw: 1.2 });
    },
  },
};
