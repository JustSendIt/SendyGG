// Forge Peak: the seven core buildings around the Send diamond. Obsidian ink, steel, glass and
// marble; lime magma, diamond blue and gold. These are the most on-brand buildings on the map.
import { C, INK, mat, lit, shd } from "./palette.js";
import { P, arcPts, ellD, r1, dPoly } from "./kit.js";
import { hot } from "./style.js";

const gold = mat(C.gold, 0.28, 0.3);
const marble = mat("#e9e3f2", 0.2, 0.3);
const steel = mat("#7d88a0", 0.26, 0.36);
const obsid = mat("#2b2f3d", 0.3, 0.36);
const obsidL = mat("#3a3f52", 0.28, 0.34);
const DIA = { hi: "#f2fbff", l: C.diaL, m: C.dia, d: "#57b6e8", dd: C.diaD };
const LIMEGEM = { hi: "#f7ffd8", l: "#e6ff8a", m: C.lime2, d: C.lime, dd: C.limeD };

// ---------- local helpers ----------
const kf = (name, stops) => `@keyframes ${name}{${stops}}`;

/**
 * SVG matrix that maps a local frame (x right, y down, origin at face point (cu, cv)) onto
 * face F, so circles drawn locally lie flat in the wall and rotate in its plane.
 */
const faceM = (F, cu, cv) => {
  const o = F(cu, cv), a = F(cu + 1, cv), b = F(cu, cv - 1);
  return `matrix(${r1(a[0] - o[0])} ${r1(a[1] - o[1])} ${r1(b[0] - o[0])} ${r1(b[1] - o[1])} ${r1(o[0])} ${r1(o[1])})`;
};
/** Draw fn (local coords, flat) in face F's plane around (cu, cv). Keep local extents small. */
function onFace(k, F, cu, cv, fn) {
  k.raw(`<g transform="${faceM(F, cu, cv)}">`);
  k.flat(fn);
  k.raw(`</g>`);
}
/** A screen-space group that turns about (cx, cy): its fill-box is centred on the pivot. */
function turner(k, cls, cx, cy, r, fn, st) {
  k.g(cls, () => {
    k.pivot(cx, cy, r);
    fn();
  }, st ? { st } : {});
}

/**
 * The Send diamond, turning: facet bands slide across its crown and pavilion (a skew about the
 * apex and the culet keeps every facet edge pointing at them), under fixed light from the
 * top-left. (cx, cy) = centre of the girdle, s = half width. o.cls adds classes to both bands.
 */
function turnGem(k, cx, cy, s, o = {}) {
  const G = (x, y) => [cx + x * s, cy + y * s];
  const c = o.colors || DIA;
  const sil = [G(-1, 0), G(-0.58, -0.56), G(0.58, -0.56), G(1, 0), G(0, 1.18)];
  const extra = o.cls ? " " + o.cls : "";
  k.shaded(dPoly(sil), c.m, () => {
    const A = G(0, -4 / 3), B = G(0, 1.18);
    k.g("anim-forge-gc" + extra, () => k.flat(() => {
      for (let i = -4; i < 4; i++) k.poly([A, G(i * 0.5, 0), G((i + 1) * 0.5, 0)], i % 2 ? c.l : c.hi, { sc: c.d, sw: 0.8 });
    }), { st: o.st });
    k.g("anim-forge-gp" + extra, () => k.flat(() => {
      for (let i = -4; i < 4; i++) k.poly([B, G(i * 0.5, 0), G((i + 1) * 0.5, 0)], i % 2 ? c.m : c.d, { sc: c.dd, sw: 0.8 });
    }), { st: o.st });
    // the light stays put while the facets move: bright on the left, deep on the right
    k.flat(() => {
      k.poly([G(-1.1, -0.7), G(1.1, -0.7), G(1.1, 1.3), G(-1.1, 1.3)], k.grad([[0, "#ffffff", 0.55], [0.38, "#ffffff", 0], [0.62, C.diaDD, 0], [1, C.diaDD, 0.55]], { x1: 0, y1: 0, x2: 1, y2: 0 }), { ns: true });
      k.poly([G(-1.1, -0.7), G(1.1, -0.7), G(1.1, -0.56), G(-1.1, -0.56)], "#ffffff", { ns: true, op: 0.5 });
    });
  });
  k.flat(() => {
    k.stroke([G(-0.58, -0.56), G(0.58, -0.56)], "#ffffff", 1.6, { op: 0.9 });
    k.stroke([G(-1, 0), G(1, 0)], INK, 1.3, { op: 0.5 });
    k.stroke([G(-0.82, -0.2), G(-0.5, -0.5)], "#ffffff", Math.max(1.2, s * 0.07), { op: 0.85 });
  });
}
const GEM_CSS =
  `.anim-forge-gc,.anim-forge-gp{transform-box:fill-box;animation:sa-forge-gc 5s linear infinite}` +
  `.anim-forge-gc{transform-origin:50% 0%}.anim-forge-gp{transform-origin:50% 100%;animation-name:sa-forge-gp}` +
  kf("sa-forge-gc", "0%{transform:skewX(0deg)}25%{transform:skewX(10.62deg)}50%{transform:skewX(20.56deg)}75%{transform:skewX(29.36deg)}100%{transform:skewX(36.87deg)}") +
  kf("sa-forge-gp", "0%{transform:skewX(0deg)}25%{transform:skewX(-11.97deg)}50%{transform:skewX(-22.95deg)}75%{transform:skewX(-32.43deg)}100%{transform:skewX(-40.27deg)}");

/** A small brilliant-cut gem (no glow, no sparks): girdle centre (cx, cy), half width s. */
function miniGem(k, cx, cy, s, c = DIA) {
  const G = (x, y) => [cx + x * s, cy + y * s];
  k.poly([G(-1, 0), G(-0.58, -0.56), G(0.58, -0.56), G(1, 0), G(0, 1.18)], c.m, { sw: 1.6 });
  k.flat(() => {
    k.poly([G(-1, 0), G(-0.58, -0.56), G(-0.2, -0.56), G(-0.3, 0)], c.hi, { ns: true });
    k.poly([G(0.3, 0), G(0.58, -0.56), G(1, 0), G(0, 1.18)], c.d, { ns: true });
    k.poly([G(-1, 0), G(-0.3, 0), G(0, 1.18)], c.l, { ns: true });
  });
}

/** A small gold crown in screen coords: (cx, cy) = bottom centre of its band, s = band radius. */
function miniCrown(k, cx, cy, s) {
  const ry = s * 0.42, hb = s * 0.62, top = cy - hb;
  k.ell(cx, top, s, ry, C.goldD);
  for (const a of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const ang = a * Math.PI, px = cx + s * Math.cos(ang), py = top + ry * Math.sin(ang);
    k.poly([[px - s * 0.24, py + 1], [px, py - s * 0.78], [px + s * 0.24, py + 1]], C.gold, { sw: 1.4 });
    k.circ(px, py - s * 0.84, Math.max(1.2, s * 0.13), C.goldL, { sw: 1 });
  }
  k.path(`M${r1(cx - s)} ${r1(top)}L${r1(cx - s)} ${r1(cy)}A${r1(s)} ${r1(ry)} 0 0 0 ${r1(cx + s)} ${r1(cy)}L${r1(cx + s)} ${r1(top)}A${r1(s)} ${r1(ry)} 0 0 1 ${r1(cx - s)} ${r1(top)}Z`, C.gold, { sw: 1.6 });
  k.flat(() => {
    k.path(`M${r1(cx + s * 0.35)} ${r1(top + ry * 0.94)}L${r1(cx + s * 0.35)} ${r1(cy + ry * 0.94)}A${r1(s)} ${r1(ry)} 0 0 0 ${r1(cx + s)} ${r1(cy)}L${r1(cx + s)} ${r1(top)}A${r1(s)} ${r1(ry)} 0 0 1 ${r1(cx + s * 0.35)} ${r1(top + ry * 0.94)}Z`, C.goldD, { ns: true, op: 0.6 });
    k.circ(cx - s * 0.45, cy - hb * 0.45 + ry * 0.8, Math.max(1.1, s * 0.14), C.lime2, { ns: true });
    k.circ(cx, cy - hb * 0.45 + ry, Math.max(1.2, s * 0.16), C.dia, { ns: true });
    k.circ(cx + s * 0.45, cy - hb * 0.45 + ry * 0.8, Math.max(1.1, s * 0.14), C.lime2, { ns: true });
  });
}

/** The turning page's transform at angle th (degrees from +y, about the spine along x): skews keep it interpolable through edge-on. */
const pageT = (th) => {
  const c = Math.cos((th * Math.PI) / 180), s = Math.sin((th * Math.PI) / 180);
  return `skewY(26.565deg) scaleY(${(c - s).toFixed(3)}) skewX(${((Math.atan(-c) * 180) / Math.PI).toFixed(2)}deg)`;
};
/** A loose page hinged on a book's spine at screen point S (spine along world x): L long, W wide. Raw markup, no outline pass. */
function pageTurner(k, S, L, W, cls) {
  const c = Math.cos((128 * Math.PI) / 180), s = Math.sin((128 * Math.PI) / 180);
  const R = r1(Math.hypot(L / 2, W) + 1);
  let inner = `<circle cx="0" cy="0" r="${R}" fill="none" stroke="none" data-nobox="1"/>`;
  inner += `<path d="M${-L / 2} 0L${L / 2} 0L${L / 2} ${W - 2}Q${L / 2} ${W} ${L / 2 - 3} ${W}L${-L / 2} ${W}Z" fill="${k.cf("#fffaf0")}" stroke="${INK}" stroke-width="1.8" data-nobox="1"/>`;
  for (const v of [6, 10.5, 15, 19.5]) inner += `<path d="M${-L / 2 + 5} ${v}L${L / 2 - 6} ${v}" fill="none" stroke="${k.cf("#c9b78f")}" stroke-width="1.5" data-nobox="1"/>`;
  k.raw(`<g transform="translate(${r1(S[0])} ${r1(S[1])})"><g class="${cls}" transform="skewY(26.565) scale(1 ${(c - s).toFixed(3)}) skewX(${((Math.atan(-c) * 180) / Math.PI).toFixed(2)})">${inner}</g></g>`);
}

/** A Forge Peak crystal (pointed hexagonal prism) standing at world (x, y, z). Screen h = height, w = half width. */
function crystal(k, x, y, z, h, w, col = C.dia) {
  const [bx, by] = P(x, y, z);
  const m = mat(col, 0.3, 0.38);
  k.poly([[bx - w, by - w * 0.3], [bx - w, by - h * 0.72], [bx, by - h], [bx + w, by - h * 0.72], [bx + w, by - w * 0.3], [bx, by + w * 0.2]], m.l);
  k.flat(() => {
    k.poly([[bx, by - h], [bx + w, by - h * 0.72], [bx + w, by - w * 0.3], [bx, by + w * 0.2], [bx + w * 0.15, by - h * 0.7]], m.r, { ns: true });
    k.poly([[bx - w * 0.62, by - h * 0.7], [bx - w * 0.34, by - h * 0.84], [bx - w * 0.34, by - w * 0.4], [bx - w * 0.62, by - w * 0.3]], m.hi, { ns: true, op: 0.8 });
  });
}

export const FORGE = {
  forge: {
    name: "The Diamond Forge",
    region: "forge",
    concept: "The heart of the realm: a black obsidian anvil on a lime-magma dais, magma glowing in its cracks and an S hallmark on its flank, with the Send diamond floating and turning above it on a lime beam. A giant power hammer hangs from a gold-banded post, ready to strike, and Sendy, the forge-keeper, waves from the front.",
    size: [270, 350], plate: [94, 94], mass: [70, 48, 120], wall: C.slate,
    css:
      GEM_CSS +
      `.act-forge-strike{transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-forge-strike")}{animation:sa-forge-strike 1.1s cubic-bezier(.45,0,.55,1) infinite}` +
      kf("sa-forge-strike", "0%,100%{transform:rotate(0deg)}38%{transform:rotate(9deg)}55%{transform:rotate(-9deg)}61%{transform:rotate(-7.6deg)}66%{transform:rotate(-9deg)}") +
      `.act-forge-burst{opacity:0;transform-box:fill-box;transform-origin:50% 100%}` +
      `${hot(".act-forge-burst")}{animation:sa-forge-burst 1.1s linear infinite}` +
      kf("sa-forge-burst", "0%,56%{opacity:0;transform:scale(.3)}60%{opacity:1;transform:scale(.75)}80%{opacity:.9;transform:scale(1.15)}92%,100%{opacity:0;transform:scale(1.3)}") +
      `.anim-forge-ember{transform-box:fill-box;transform-origin:50% 100%;animation:sa-forge-ember 3.4s ease-out infinite}` +
      kf("sa-forge-ember", "0%{transform:translateY(4px);opacity:0}15%{opacity:1}100%{transform:translateY(-34px);opacity:0}"),
    body(k) {
      const face = mat("#a3adc6", 0.34, 0.3);
      // the power hammer's post (behind the anvil)
      const post = k.box(34, -30, 0, 9, 9, 76, obsidL);
      k.flat(() => {
        for (const v of [8, 48, 68]) {
          k.fq(post.L, 0, v, 9, v + 3, C.gold, { ns: true });
          k.fq(post.R, 0, v, 9, v + 3, C.goldD, { ns: true });
        }
        k.fstroke(post.L, [[1.5, 12], [1.5, 46]], C.lime2, 1.4, { op: 0.8 });
      });
      // the magma dais
      k.slab(0, -2, 0, 34, 7, obsid, { top: "#3b4150" });
      k.flat(() => {
        const [bx, by] = P(0, -2, 3.5), R = 34 * 1.414;
        const front = arcPts(bx, by, R, R / 2, Math.PI * 0.08, Math.PI * 0.92, 12);
        k.g("anim-glow", () => {
          k.stroke(front, C.lime2, 5, { op: 0.35 });
          const t = P(0, -2, 7);
          k.ell(t[0], t[1], R * 0.86, R * 0.43, "none", { sc: C.lime2, sw: 4, op: 0.25 });
        });
        k.stroke(front, C.lime2, 1.6);
        const t = P(0, -2, 7);
        k.ell(t[0], t[1], R * 0.86, R * 0.43, "none", { sc: C.lime2, sw: 1.3, op: 0.8 });
      });
      // the anvil: heel left, horn pointing right
      const zb = 7;
      const prof = [[-26, 0], [26, 0], [21, 8], [12, 12], [11, 26], [22, 30], [37, 34], [51, 39], [33, 41, face], [24, 41, face], [-28, 41, face], [-33, 41], [-33, 33], [-15, 28], [-12, 12], [-21, 8]].map(([x, z, m]) => (m ? [x, z + zb, m] : [x, z + zb]));
      const A = k.prismY(prof, -14, 14, mat("#3e445c", 0.32, 0.36));
      k.flat(() => {
        // hot lime cracks and the S hallmark on the flank
        const cracks = [[[-23, 9], [-17, 13], [-12, 10]], [[15, 10], [20, 15], [27, 14]], [[-31, 41], [-25, 37], [-18, 39], [-15, 35]], [[32, 40], [38, 37], [44, 40]]];
        k.g("anim-glow", () => {
          for (const c of cracks) k.stroke(c.map(([u, v]) => A(u, v + zb)), C.lime2, 4.4, { op: 0.4 });
          const s = A(0, 19 + zb);
          k.circ(s[0], s[1], 8.5, C.lime2, { ns: true, op: 0.22 });
        });
        for (const c of cracks) k.stroke(c.map(([u, v]) => A(u, v + zb)), C.lime2, 1.5);
        k.stroke([A(-31, 40.4 + zb), A(33, 40.4 + zb), A(50, 38.6 + zb)], "#ffffff", 1.4, { op: 0.55 });
      });
      onFace(k, A, 0, 19 + zb, () => {
        k.circ(0, 0, 6.6, C.ink2, { sc: C.gold, sw: 1.4 });
        k.sMark(0, 0, 5, C.lime2);
      });
      // crystals at the right corner, and Sendy, the forge-keeper, waving at the front
      crystal(k, 43, -6, 0, 17, 4.2, C.diaL);
      crystal(k, 41, 4, 0, 25, 5.4, C.dia);
      const sd = P(29, 35, 0);
      k.ell(sd[0], sd[1], 11, 4.2, INK, { ns: true, op: 0.3 });
      k.sendy(sd[0], sd[1] - 12, 8.6, { flame: false, wave: true });
      // the floating Send diamond, turning, on a lime beam out of the anvil
      const top = P(-2, 0, zb + 41);
      const gc = [top[0], top[1] - 82];
      k.flat(() => {
        k.poly([[top[0] - 13, top[1] + 2], [top[0] + 13, top[1] + 2], [gc[0] + 6, gc[1] + 34], [gc[0] - 6, gc[1] + 34]], k.grad([[0, C.lime2, 0.75], [1, C.lime2, 0]]), { ns: true, cls: "anim-glow" });
        k.ell(top[0], top[1] + 1, 15, 6, C.lime2, { ns: true, op: 0.55 });
      });
      k.glow(gc[0], gc[1] + 6, 50, 46, C.dia, 0.6);
      k.g("anim-float", () => {
        turnGem(k, gc[0], gc[1], 31);
        k.spark(gc[0] - 30, gc[1] - 18, 6, "#ffffff", { cls: "" });
        k.spark(gc[0] + 36, gc[1] - 4, 4.4, C.lime2, { cls: "" });
      }, { st: "animation-duration:4.4s" });
      // embers rising off the anvil face
      for (const [i, [u, du]] of [[-14, 5], [8, -4]].entries()) {
        k.g("anim-forge-ember", () => {
          const e = P(u, 0, zb + 44);
          k.circ(e[0], e[1], 1.8, C.lime2, { sw: 1, nol: true });
          k.circ(e[0] + du, e[1] - 9, 1.4, C.gold, { sw: 1, nol: true });
          k.circ(e[0] - du * 0.6, e[1] - 18, 1.2, "#e6ff8a", { sw: 1, nol: true });
        }, { st: `animation-delay:-${(i * 1.7).toFixed(1)}s` });
      }
      // the power hammer: its helve pivots on the post's gold axle, the head hangs over the anvil
      const pv = P(38.5, -25.5, 76);
      const hd = { x: 11, y: -7, z: zb + 47, w: 14, d: 14, h: 22 };
      const hc = P(hd.x + hd.w / 2, hd.y + hd.d / 2, hd.z + hd.h * 0.55);
      const R = Math.hypot(hc[0] - pv[0], hc[1] - pv[1]) + 24;
      turner(k, "act-forge-strike", pv[0], pv[1], R, () => {
        const back = [pv[0] + 13, pv[1] - 2];
        k.line([hc, back], C.woodL, 6);
        k.flat(() => k.stroke([[hc[0] + 6, hc[1] - 1.6], [back[0], back[1] - 1.8]], lit(C.woodL, 0.45), 1.3, { op: 0.85 }));
        k.sphere(back[0] + 4, back[1] - 1, 6, 6, mat(C.lime2, 0.3, 0.32));
        const head = k.box(hd.x, hd.y, hd.z, hd.w, hd.d, hd.h, mat("#8a95ad", 0.32, 0.38), { rim: true });
        k.flat(() => {
          for (const v of [4, 15]) {
            k.fq(head.L, 0, v, hd.w, v + 3, C.gold, { ns: true });
            k.fq(head.R, 0, v, hd.d, v + 3, C.goldD, { ns: true });
          }
          k.fq(head.L, 0, 0, hd.w, 1.6, "#ffffff", { ns: true, op: 0.35 });
        });
      });
      k.circ(pv[0], pv[1], 4.4, C.gold);
      k.flat(() => k.circ(pv[0] - 1.2, pv[1] - 1.2, 1.5, C.goldL, { ns: true }));
      // the strike's burst of sparks (hover)
      k.g("act-forge-burst", () => {
        const s0 = P(18, 0, zb + 41);
        k.flat(() => {
          for (const [dx, dy, r, c] of [[-24, -10, 6.5, C.lime2], [-14, -22, 4.6, "#ffffff"], [26, -8, 6, C.gold], [18, -22, 4.4, C.lime2], [-30, 2, 3.6, C.gold], [32, 4, 3.4, "#ffffff"]]) k.spark(s0[0] + dx, s0[1] + dy, r, c, { cls: "" });
          k.ell(s0[0], s0[1] + 1, 16, 5, C.lime2, { ns: true, op: 0.55 });
        });
      });
    },
  },

  lab: {
    name: "The Cutting Lab",
    region: "forge",
    concept: "A round obsidian workshop under a big glass bell jar, where a pocket diamond turns on a gold lathe against a spinning cutting wheel; a copper chimney puffs lime smoke, a lime flask bubbles outside and fresh pocket diamonds wait on a gold tray.",
    size: [250, 300], plate: [86, 86], mass: [58, 50, 70], wall: "#3a3f52",
    css:
      `${hot(".act-lab-fast")}{animation-duration:.8s}` +
      `.act-lab-sparks{opacity:0;transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-lab-sparks")}{animation:sa-lab-sparks .45s linear infinite}` +
      kf("sa-lab-sparks", "0%{opacity:0;transform:scale(.5) rotate(-10deg)}20%{opacity:1}75%{opacity:1}100%{opacity:0;transform:scale(1.2) rotate(8deg)}"),
    body(k) {
      const copper = mat("#d27f3e", 0.3, 0.32), iron = mat(C.iron, 0.3, 0.36);
      // the crooked copper chimney (behind)
      k.cyl(18, -30, 0, 4.6, 44, copper, { bands: [0.3, 0.75] });
      k.cyl(20, -32, 44, 4.3, 24, copper, { bands: [0.5] });
      const ct = k.cyl(22, -34, 68, 5.6, 6, copper, { cap: shd("#d27f3e", 0.6) });
      k.smoke(ct.top[0], ct.top[1] - 8, { color: "#d9f59a", s: 0.95 });
      // the round obsidian workshop
      const dc = [-3, -7], dr = 24, dh = 30;
      const drum = k.cyl(dc[0], dc[1], 0, dr, dh, obsidL, { bands: [0.12], bandColor: shd("#3a3f52", 0.5) });
      const [bx, by] = drum.base, Rd = drum.R;
      k.flat(() => {
        // lime neon band under the eave
        const band = arcPts(bx, by - dh + 4, Rd, Rd / 2, Math.PI * 0.04, Math.PI * 0.96, 14);
        k.stroke(band, C.lime2, 4.5, { op: 0.3 });
        k.stroke(band, C.lime2, 1.6);
      });
      // a door and two portholes on the curve
      const dx = bx - Rd * 0.42, dyb = by + (Rd / 2) * Math.sqrt(1 - 0.42 * 0.42);
      k.glow(dx, dyb - 9, 13, 10, C.gold, 0.35);
      const arch = (w, h, b) => `M${r1(dx - w)} ${r1(dyb + b)}L${r1(dx - w)} ${r1(dyb - h + w)}Q${r1(dx - w)} ${r1(dyb - h)} ${r1(dx)} ${r1(dyb - h)}Q${r1(dx + w)} ${r1(dyb - h)} ${r1(dx + w)} ${r1(dyb - h + w)}L${r1(dx + w)} ${r1(dyb + b + 2)}Z`;
      k.path(arch(7.5, 23, 0), C.gold);
      k.path(arch(5.2, 20, 0), C.woodD, { sw: 1.4 });
      k.flat(() => {
        k.stroke([[dx, dyb - 19], [dx, dyb + 1]], C.woodDD, 1.2);
        k.circ(dx + 2.8, dyb - 9, 1.2, C.goldL, { ns: true });
      });
      for (const t of [0.04, 0.4]) {
        const px = bx + Rd * t, py = by + (Rd / 2) * Math.sqrt(1 - t * t) - 18;
        k.glow(px, py, 9, 8, C.lime2, 0.4, { cls: "lit" });
        k.ell(px, py, 4.2 * Math.sqrt(1 - t * t * 0.6), 4.6, C.lime2, { sc: INK, sw: 1.6 });
        k.flat(() => k.ell(px, py, 4.2 * Math.sqrt(1 - t * t * 0.6) + 1.2, 5.8, "none", { sc: C.gold, sw: 1.4 }));
      }
      // gold ring the bell jar stands on
      k.slab(dc[0], dc[1], dh, dr + 1.5, 3, gold);
      // inside the bell jar: dark glass back, the lathe, the gem, the cutting wheel
      const z0 = dh + 3, Rg = 23 * 1.414, hh = 58, [gx, gy] = P(dc[0], dc[1], z0);
      const dome = `M${r1(gx - Rg)} ${r1(gy)}A${r1(Rg)} ${r1(hh)} 0 0 1 ${r1(gx + Rg)} ${r1(gy)}A${r1(Rg)} ${r1(Rg / 2)} 0 0 1 ${r1(gx - Rg)} ${r1(gy)}Z`;
      k.path(dome, "#24364c");
      k.flat(() => {
        k.glow(gx - 2, gy - 22, 26, 24, C.lime2, 0.45);
        k.path(`M${r1(gx - Rg)} ${r1(gy)}A${r1(Rg)} ${r1(Rg / 2)} 0 0 1 ${r1(gx + Rg)} ${r1(gy)}`, "none", { sc: C.goldD, sw: 2.4, op: 0.8 });
      });
      k.cyl(dc[0], dc[1], z0, 7, 3, gold);
      const gc = [gx - 4, gy - 29];
      k.line([[gx - 3, gy - 4], [gc[0], gc[1] + 12]], C.gold, 2.2);
      turnGem(k, gc[0], gc[1], 14, { cls: "act-lab-fast", colors: LIMEGEM });
      // the cutting wheel on its arm, touching the gem's right side
      const wc = [gc[0] + 25, gc[1] - 1], wr = 9.5;
      k.line([[gx + 25, gy + 5], [gx + 25, wc[1] + 7], wc], C.steel, 2.6);
      turner(k, "anim-spin act-spin", wc[0], wc[1], wr, () => {
        k.circ(wc[0], wc[1], wr, "#c9d2e4", { sw: 1.8 });
        k.flat(() => {
          k.circ(wc[0], wc[1], wr - 1.2, "none", { sc: C.lime2, sw: 1.6 });
          for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 4;
            k.stroke([[wc[0] - Math.cos(a) * (wr - 2.4), wc[1] - Math.sin(a) * (wr - 2.4)], [wc[0] + Math.cos(a) * (wr - 2.4), wc[1] + Math.sin(a) * (wr - 2.4)]], C.iron, 1.4);
          }
          k.circ(wc[0], wc[1], 2, C.gold, { ns: true });
        });
      }, "animation-duration:3s");
      // the glass: highlights and gold ribs over the contents
      k.flat(() => {
        k.path(dome, k.grad([[0, C.diaL, 0.45], [0.5, C.dia, 0.12], [1, C.diaD, 0.4]], { x1: 0, y1: 0, x2: 1, y2: 0.4 }), { ns: true });
        for (const t of [-0.55, 0.55]) k.path(`M${r1(gx + Rg * t)} ${r1(gy + (Rg / 2) * Math.sqrt(1 - t * t))}Q${r1(gx + Rg * t * 1.06)} ${r1(gy - hh * 0.92)} ${r1(gx)} ${r1(gy - hh)}`, "none", { sc: C.goldD, sw: 1.5 });
        k.path(`M${r1(gx - Rg * 0.74)} ${r1(gy - hh * 0.28)}Q${r1(gx - Rg * 0.66)} ${r1(gy - hh * 0.84)} ${r1(gx - Rg * 0.12)} ${r1(gy - hh * 0.96)}`, "none", { sc: "#ffffff", sw: 3.2, op: 0.8 });
        k.path(`M${r1(gx + Rg * 0.5)} ${r1(gy - hh * 0.62)}Q${r1(gx + Rg * 0.66)} ${r1(gy - hh * 0.42)} ${r1(gx + Rg * 0.7)} ${r1(gy - hh * 0.2)}`, "none", { sc: "#ffffff", sw: 1.6, op: 0.5 });
      });
      k.path(`M${r1(gx - Rg)} ${r1(gy)}A${r1(Rg)} ${r1(Rg / 2)} 0 0 0 ${r1(gx + Rg)} ${r1(gy)}`, "none", { sc: C.gold, sw: 3.4, nol: true });
      // sparks where the wheel bites (hover)
      k.g("act-lab-sparks", () => {
        k.flat(() => {
          const cp = [gc[0] + 15, gc[1] - 1];
          k.pivot(cp[0], cp[1], 17);
          for (const [ddx, ddy, r, c] of [[4, -11, 4.4, "#ffffff"], [12, 6, 4, C.lime2], [2, 12, 3.4, C.gold], [14, -5, 3, C.gold], [-6, -12, 3, C.lime2]]) k.spark(cp[0] + ddx, cp[1] + ddy, r, c, { cls: "" });
        });
      });
      k.circ(gx, gy - hh - 3, 4, C.gold);
      k.spark(gx - Rg - 4, gy - hh + 4, 7, C.lime2, { cls: "anim-twinkle" });
      // the flask on its iron stand, bubbling
      const fb = P(33, 6, 0);
      k.cyl(33, 6, 0, 8, 3.5, iron);
      const fc = [fb[0], fb[1] - 18];
      k.glow(fc[0], fc[1], 20, 18, C.lime2, 0.5, { cls: "lit" });
      k.poly([[fc[0] - 3.6, fc[1] - 10], [fc[0] + 3.6, fc[1] - 10], [fc[0] + 3.6, fc[1] - 24], [fc[0] - 3.6, fc[1] - 24]], "#cdeefc");
      k.shaded(ellD(fc[0], fc[1], 12.5, 12), "#cdeefc", () => {
        k.path(`M${r1(fc[0] - 14)} ${r1(fc[1] - 1)}Q${r1(fc[0])} ${r1(fc[1] - 4)} ${r1(fc[0] + 14)} ${r1(fc[1] - 2)}L${r1(fc[0] + 14)} ${r1(fc[1] + 14)}L${r1(fc[0] - 14)} ${r1(fc[1] + 14)}Z`, C.lime2, { ns: true });
        k.poly([[fc[0] + 4, fc[1] - 14], [fc[0] + 14, fc[1] - 14], [fc[0] + 14, fc[1] + 14], [fc[0] + 7, fc[1] + 14]], C.limeD, { ns: true, op: 0.45 });
        k.ell(fc[0] - 5, fc[1] - 5, 3.2, 2.4, "#ffffff", { ns: true, op: 0.85 });
      });
      k.poly([[fc[0] - 4.6, fc[1] - 24], [fc[0] + 4.6, fc[1] - 24], [fc[0] + 3.8, fc[1] - 28.5], [fc[0] - 3.8, fc[1] - 28.5]], C.woodL);
      k.g("anim-rise", () => {
        k.circ(fc[0] - 3, fc[1] - 2, 2, "#f4ffd0", { sw: 1, nol: true });
        k.circ(fc[0] + 3, fc[1] - 8, 1.5, "#f4ffd0", { sw: 1, nol: true });
        k.circ(fc[0] + 0.5, fc[1] - 33, 2.2, "#e8ffb0", { sw: 1, nol: true });
      }, { st: "animation-duration:2.2s" });
      // fresh pocket diamonds on a gold tray by the door
      const tb = P(8, 27, 0);
      k.box(1, 22, 0, 15, 10, 3, gold);
      for (const [ddx, ddy, s] of [[-5, -6, 4], [2, -7.5, 4.6], [8, -5, 3.6]]) miniGem(k, tb[0] + ddx, tb[1] + ddy, s, LIMEGEM);
    },
  },

  crown: {
    name: "Crown Hall",
    region: "forge",
    concept: "A white-marble hall whose roof is a giant gold crown with lime and diamond jewels and the turning Send diamond on top. Out front, on a two-step plinth at the end of the carpet, a small crown waits on a velvet cushion: the two-step crown, which lifts off on hover to change hands.",
    size: [260, 300], plate: [92, 92], mass: [64, 54, 84], wall: "#e9e3f2",
    css:
      `.act-crown-lift{transform-box:fill-box;transform-origin:50% 100%}` +
      `${hot(".act-crown-lift")}{animation:sa-crown-lift 1.8s cubic-bezier(.3,0,.3,1) infinite}` +
      kf("sa-crown-lift", "0%,100%{transform:translateY(0) rotate(0deg)}35%,65%{transform:translateY(-15px) rotate(-7deg)}50%{transform:translateY(-17px) rotate(-5deg)}") +
      `.act-crown-glint{opacity:0}${hot(".act-crown-glint")}{animation:sa-glow .9s ease-in-out infinite}`,
    body(k) {
      const velvet = mat(C.purple, 0.3, 0.38), plush = mat(C.pinkD, 0.32, 0.36);
      // the hall, set back to leave a forecourt
      const b = k.box(-30, -32, 0, 60, 46, 30, marble);
      k.flat(() => {
        k.fq(b.L, 24, 0, 36, 21, shd(C.purple, 0.25));
      });
      k.door(b.L, 24.5, 11, 20, { color: C.purpleD, frame: C.gold, lit: true });
      k.win(b.R, 8, 11, 9, 13, { arch: true, frame: C.goldD });
      k.win(b.R, 29, 11, 9, 13, { arch: true, frame: C.goldD });
      k.banner(b.R, 20, 27, 7, 16, C.purple, { emblem: C.lime2 });
      // portico: steps, columns, gold frieze
      k.box(-16, 14, 0, 32, 9, 2.6, marble);
      for (const x of [-24, -12, 12, 24]) k.cyl(x, 19, 0, 3.2, 30, marble, { bands: [0.08, 0.92], bandColor: C.goldD, bandW: 1.6 });
      const fr = k.box(-33, -35, 30, 66, 57, 6, gold);
      k.flat(() => {
        for (let u = 5; u < 64; u += 8) k.fq(fr.L, u, 1.5, u + 3.5, 4.5, C.goldD, { ns: true });
        k.fstroke(fr.L, [[0, 5.4], [66, 5.4]], C.goldL, 1.2);
        k.fstroke(fr.L, [[0, 0.8], [66, 0.8]], C.lime2, 1.6);
        k.fstroke(fr.R, [[0, 0.8], [57, 0.8]], C.lime2, 1.6, { op: 0.8 });
      });
      // the crown roof
      const z = 36, r = 25, R = r * 1.414, hb = 15;
      const [bx, by] = P(0, -10, z), ty = by - hb;
      const spike = (a, front) => {
        const p = [bx + R * Math.cos(a), ty + (R / 2) * Math.sin(a)];
        const w = 0.32;
        const l = [bx + R * Math.cos(a - w), ty + (R / 2) * Math.sin(a - w)], rr = [bx + R * Math.cos(a + w), ty + (R / 2) * Math.sin(a + w)];
        const tip = [p[0], p[1] - 21];
        k.poly([l, tip, rr], front ? gold.l : gold.r);
        if (front) k.flat(() => k.poly([tip, rr, [p[0], p[1]]], gold.r, { ns: true }));
        k.circ(tip[0], tip[1] - 2, 3.2, front ? C.goldL : gold.r);
        if (front) k.circ(p[0], p[1] - 6.5, 3, Math.abs(Math.cos(a)) < 0.3 ? C.lime2 : C.dia);
      };
      k.ell(bx, ty, R, R / 2, gold.lo);
      for (const a of [Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75]) spike(a, false);
      k.dome(0, -10, z + hb - 4, 21, 30, velvet);
      k.cyl(0, -10, z, r, hb, gold, { nocap: true, bands: [0.5], bandColor: C.goldD, bandW: 1.4 });
      for (const a of [Math.PI * 0.06, Math.PI * 0.3, Math.PI * 0.5, Math.PI * 0.7, Math.PI * 0.94]) spike(a, true);
      for (const a of [0.4, 1.2, 2, 2.7]) k.circ(bx + R * Math.cos(a), by + (R / 2) * Math.sin(a) - hb * 0.45, 2.3, a < 1.6 ? C.lime2 : C.dia, { sw: 1.4 });
      k.spark(bx - R * 0.55, ty - 2, 5.5, "#ffffff", { cls: "anim-twinkle" });
      k.spark(bx + R * 0.7, ty + 4, 4.6, C.lime2, { cls: "anim-twinkle" });
      // the Send diamond on top, turning
      const top = [bx, ty - 30];
      k.line([[top[0], top[1] + 4], [top[0], top[1] - 5]], C.gold, 3);
      k.glow(top[0], top[1] - 14, 18, 16, C.dia, 0.6);
      k.g("anim-float", () => turnGem(k, top[0], top[1] - 15, 10));
      // the two-step plinth at the end of the carpet
      k.flat(() => {
        k.wpoly([[-5, 14.5], [5, 14.5], [5, 24], [-5, 24]], C.pinkD);
        k.stroke([P(-5, 14.5, 0.3), P(-5, 23, 0.3)], C.gold, 1.2);
        k.stroke([P(5, 14.5, 0.3), P(5, 23, 0.3)], C.gold, 1.2);
      });
      k.box(-9, 24, 0, 18, 17, 3.6, marble);
      k.box(-6.5, 26.5, 3.6, 13, 12, 3.6, marble);
      const pd = k.box(-4, 29, 7.2, 8, 7, 11, marble);
      k.flat(() => k.fq(pd.L, 0, 8.5, 8, 10.5, C.gold, { ns: true }));
      k.box(-5, 28, 18.2, 10, 9, 1.6, gold);
      // velvet cushion with gold tassels
      const [cx, cy] = P(0, 32.5, 19.8), cw = 12;
      const cush = (dy) => `M${r1(cx - cw * 1.35)} ${r1(cy + dy)}Q${r1(cx - cw * 0.6)} ${r1(cy - cw * 0.5 + dy)} ${r1(cx)} ${r1(cy - cw * 0.7 + dy)}Q${r1(cx + cw * 0.6)} ${r1(cy - cw * 0.5 + dy)} ${r1(cx + cw * 1.35)} ${r1(cy + dy)}Q${r1(cx + cw * 0.6)} ${r1(cy + cw * 0.5 + dy)} ${r1(cx)} ${r1(cy + cw * 0.7 + dy)}Q${r1(cx - cw * 0.6)} ${r1(cy + cw * 0.5 + dy)} ${r1(cx - cw * 1.35)} ${r1(cy + dy)}Z`;
      k.path(cush(0), plush.r);
      k.path(cush(-3.2), plush.l);
      k.flat(() => {
        k.ell(cx - 4, cy - 5.2, 5, 2, plush.hi, { ns: true, op: 0.6 });
        for (const [tx, ty2] of [[-cw * 1.35, -1.6], [cw * 1.35, -1.6], [0, cw * 0.7 - 1.6]]) k.circ(cx + tx, cy + ty2 + 2, 1.7, C.gold, { sw: 1 });
      });
      // the crown on the cushion (lifts on hover)
      k.glow(cx, cy - 12, 18, 15, C.gold, 0.55);
      k.g("act-crown-lift", () => miniCrown(k, cx, cy - 4.5, 8));
      k.g("act-crown-glint", () => k.flat(() => k.spark(cx + 9, cy - 20, 5, "#ffffff", { cls: "" })));
    },
  },

  ledger: {
    name: "The Ledger Bank",
    region: "forge",
    concept: "A riveted steel bank that is almost all vault door: a giant brass-ringed round door with a gold spoked wheel. A gold chute carries a $SEND coin and an ETH gem into its side, a brass faucet drips lime $SEND into a cup, and a big $SEND coin spins on the roof.",
    size: [260, 290], plate: [92, 92], mass: [62, 56, 60], wall: "#7d88a0",
    css:
      `${hot(".act-ledger-hop")}{transform-box:fill-box;transform-origin:50% 100%;animation:sa-hop .8s cubic-bezier(.3,0,.4,1) infinite}` +
      `.anim-ledger-drip{transform-box:fill-box;transform-origin:50% 0%;animation:sa-ledger-drip 2.6s ease-in infinite}` +
      kf("sa-ledger-drip", "0%{transform:translateY(0) scale(.3);opacity:0}25%{transform:translateY(0) scale(1);opacity:1}70%{transform:translateY(9px) scale(1);opacity:1}85%,100%{transform:translateY(10px) scale(.7);opacity:0}"),
    body(k) {
      const b = k.box(-30, -30, 0, 60, 52, 40, steel);
      k.flat(() => {
        // plate seams and rivet lines
        for (const u of [17, 35]) k.fstroke(b.R, [[u, 1], [u, 39]], steel.lo, 1.4);
        for (const [F, len, col] of [[b.L, 60, steel.hi], [b.R, 52, steel.lo]]) {
          for (let u = 3; u < len - 1; u += 6.5) {
            k.fcirc(F, u, 2.6, 0.9, col, { ns: true }, 6);
            k.fcirc(F, u, 37.4, 0.9, col, { ns: true }, 6);
          }
        }
        k.fstroke(b.L, [[0, 39], [60, 39]], C.dia, 3, { op: 0.35 });
        k.fstroke(b.R, [[0, 39], [52, 39]], C.dia, 3, { op: 0.3 });
      });
      // the vault door: brass ring, bolts, steel door, gold spoked wheel (spins on hover)
      const F = b.L, cu = 30, cv = 19.5;
      k.flat(() => k.fcirc(F, cu, cv, 20.6, C.ink3, { ns: true }, 30));
      k.fcirc(F, cu, cv, 18.5, C.brass, {}, 30);
      k.fcirc(F, cu, cv, 15, "#cfd6e6", {}, 30);
      k.flat(() => {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          k.fcirc(F, cu + 16.8 * Math.cos(a), cv + 16.8 * Math.sin(a), 1.05, C.goldL, { ns: true }, 6);
        }
        k.fcirc(F, cu, cv, 12, "#a9b3c8", { ns: true }, 26);
        k.fcirc(F, cu, cv, 12, "none", { sc: "#eef2fa", sw: 1.2 }, 26);
        k.fq(F, cu + 15.5, cv - 6, cu + 19.5, cv + 6, C.iron, { ns: true });
      });
      onFace(k, F, cu, cv, () => {
        k.g("act-spin", () => k.flat(() => {
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI + 0.3, c = Math.cos(a) * 10.5, s = Math.sin(a) * 10.5;
            k.line([[-c, -s], [c, s]], C.gold, 2.6);
            k.circ(c, s, 2.1, C.goldL, { sw: 1.4 });
            k.circ(-c, -s, 2.1, C.goldL, { sw: 1.4 });
          }
          k.circ(0, 0, 4.4, C.gold, { sw: 1.6 });
          k.circ(0, 0, 1.7, C.goldD, { ns: true });
        }));
      });
      // a barred window on the side
      k.win(b.R, 5, 18, 9, 12, { glass: C.dia, frame: C.iron, plain: true });
      k.flat(() => {
        for (const t of [2.5, 5, 7]) k.fstroke(b.R, [[5 + t, 18], [5 + t, 30]], C.iron, 1.4);
      });
      // the deposit chute: a hopper on a post feeds coins down into a slot in the side
      const slot = b.R(44, 21);
      k.fq(b.R, 39, 18.5, 49, 23.5, C.ink2);
      k.box(41, -42, 0, 4, 4, 32, mat(C.steelD));
      const h0 = P(43, -40, 33);
      k.line([[h0[0] - 2, h0[1] + 1], [slot[0] + 3, slot[1]]], C.goldD, 7);
      k.flat(() => k.stroke([[h0[0] - 2, h0[1] - 0.6], [slot[0] + 3, slot[1] - 1.6]], C.goldL, 1.6, { op: 0.9 }));
      k.poly([[h0[0] - 10, h0[1] - 12], [h0[0] + 10, h0[1] - 12], [h0[0] + 4, h0[1] + 1], [h0[0] - 4, h0[1] + 1]], C.gold);
      k.flat(() => {
        k.ell(h0[0], h0[1] - 12, 10, 3, C.goldD, { ns: true });
        k.poly([[h0[0] + 2, h0[1] - 12], [h0[0] + 10, h0[1] - 12], [h0[0] + 4, h0[1] + 1], [h0[0] + 1, h0[1] + 1]], C.goldD, { ns: true, op: 0.5 });
      });
      const rx = r1(slot[0] + 3 - h0[0]), ry = r1(slot[1] - h0[1]);
      k.g("anim-roll", () => k.sendCoin(h0[0], h0[1] - 6, 4.6), { st: `--rx:${rx}px;--ry:${ry}px;animation-duration:3.2s` });
      k.g("anim-roll", () => k.ethGem(h0[0], h0[1] - 7, 5.2), { st: `--rx:${rx}px;--ry:${ry}px;animation-duration:3.2s;animation-delay:-1.6s` });
      // the faucet tap: drips $SEND into a cup
      const tp = b.R(16, 13);
      k.poly([[tp[0] - 1, tp[1] - 2.5], [tp[0] + 8, tp[1] - 6.5], [tp[0] + 9.5, tp[1] - 3], [tp[0] + 1, tp[1] + 1.5]], C.brass);
      k.poly([[tp[0] + 6.5, tp[1] - 5], [tp[0] + 10, tp[1] - 6.5], [tp[0] + 10, tp[1] - 1], [tp[0] + 7.5, tp[1] + 0.5]], C.brass);
      k.line([[tp[0] + 3, tp[1] - 4.5], [tp[0] + 3, tp[1] - 10]], C.brass, 2);
      k.circ(tp[0] + 3, tp[1] - 11, 2.4, C.red, { sw: 1.4 });
      k.cyl(40, 6, 0, 4.4, 6, mat("#dfe5f0", 0.2, 0.32), { cap: C.lime2 });
      k.g("anim-ledger-drip", () => k.flat(() => k.sendCoin(tp[0] + 8.7, tp[1] + 3, 2.6)));
      // roof: cornice, plinth and the big $SEND coin, spinning
      const top = k.box(-32, -32, 40, 64, 56, 5, mat(C.steelD));
      k.flat(() => {
        k.fstroke(top.L, [[0, 1], [64, 1]], C.lime2, 1.6);
        k.fstroke(top.R, [[0, 1], [56, 1]], C.lime2, 1.6, { op: 0.8 });
      });
      k.box(-22, -22, 45, 42, 38, 5, steel);
      k.cyl(-1, -3, 50, 6, 5, gold);
      const cz = P(-1, -3, 55);
      const cc = [cz[0], cz[1] - 17];
      k.glow(cc[0], cc[1], 26, 24, C.lime2, 0.45);
      k.g("act-ledger-hop", () => {
        k.g("anim-coinspin", () => k.sendCoin(cc[0], cc[1], 14));
      });
      k.spark(cc[0] + 18, cc[1] - 12, 4.4, "#ffffff", { cls: "anim-twinkle" });
      // gold bars by the door
      for (const [x, y, z] of [[8, 29, 0], [18, 29, 0], [13, 29, 3.6]]) k.box(x, y, z, 9, 4.6, 3.6, gold);
    },
  },

  watchtower: {
    name: "The Watchtower",
    region: "forge",
    concept: "A slim obsidian lookout with lime neon edges, whose cabin is one giant watching eye: a gold-rimmed lens with a lime iris. A searchlight sweeps the sky, a red siren tops the roof, and at its foot a console of pause levers stands ready, one per building.",
    size: [240, 380], plate: [80, 80], mass: [34, 34, 150], wall: "#454b62",
    css:
      `.act-watch-siren{transform-box:fill-box;transform-origin:50% 100%}` +
      `${hot(".act-watch-siren")}{animation:sa-watch-siren .5s ease-in-out infinite alternate}` +
      kf("sa-watch-siren", "from{transform:scale(1)}to{transform:scale(1.35)}") +
      `.act-watch-ring{opacity:0;transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-watch-ring")}{animation:sa-ping .7s ease-out infinite}` +
      `.act-watch-lever{transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-watch-lever")}{animation:sa-watch-lever 1s ease-in-out infinite alternate}` +
      kf("sa-watch-lever", "from{transform:rotate(0deg)}to{transform:rotate(-48deg)}"),
    body(k) {
      const tower = mat("#454b62", 0.3, 0.36);
      const neon = (F, u, v0, v1, op = 1) => {
        k.fstroke(F, [[u, v0], [u, v1]], C.lime2, 4, { op: 0.3 * op });
        k.fstroke(F, [[u, v0], [u, v1]], C.lime2, 1.5, { op });
      };
      for (const [x, y, s] of [[24, 28, 6], [-26, -2, 5], [30, -24, 4.5]]) k.rock(x, y, 0, s, "#4f566e");
      // plinth and lower shaft
      k.box(-16, -16, 0, 32, 32, 6, mat("#4c5266"));
      const lo = k.box(-13, -13, 6, 26, 26, 68, tower);
      k.flat(() => {
        for (let v = 12; v < 68; v += 12) {
          k.fstroke(lo.L, [[1, v], [25, v]], tower.lo, 1.2, { op: 0.6 });
          k.fstroke(lo.R, [[1, v], [25, v]], shd(tower.r, 0.3), 1.2, { op: 0.6 });
        }
        neon(lo.L, 26, 2, 66);
      });
      k.door(lo.L, 8, 10, 17, { color: C.ink3, frame: C.gold, lit: true });
      k.win(lo.R, 10, 34, 6, 13, { arch: true, glass: C.dia, frame: C.iron, plain: true });
      k.win(lo.L, 10, 44, 6, 13, { arch: true, glass: C.dia, frame: C.iron, plain: true });
      // gallery and upper shaft
      const gal = k.box(-17, -17, 74, 34, 34, 4, mat(C.steelD));
      k.flat(() => {
        k.fstroke(gal.L, [[0, 4], [34, 4]], C.gold, 1.6);
        k.fstroke(gal.R, [[0, 4], [34, 4]], C.goldD, 1.6);
      });
      const up = k.box(-11, -11, 78, 22, 22, 30, tower);
      k.flat(() => neon(up.L, 22, 2, 28));
      // the lookout cabin: one great eye
      const cab = k.box(-16, -16, 108, 32, 32, 36, mat("#5a6280", 0.28, 0.36));
      k.flat(() => {
        k.fstroke(cab.L, [[0, 1.5], [32, 1.5]], C.gold, 1.6);
        k.fstroke(cab.R, [[0, 1.5], [32, 1.5]], C.goldD, 1.6);
      });
      k.win(cab.R, 5, 8, 8, 13, { glass: C.dia, frame: C.iron, plain: true, haloOp: 0.3 });
      k.win(cab.R, 19, 8, 8, 13, { glass: C.dia, frame: C.iron, plain: true, haloOp: 0.3 });
      const ec = cab.L(16, 14.5), lamp = ec;
      k.glow(ec[0], ec[1], 26, 21, C.lime2, 0.5, { cls: "lit" });
      k.g("anim-sweep", () => {
        k.flat(() => {
          k.poly([[lamp[0], lamp[1] - 2], [lamp[0] - 92, lamp[1] - 64], [lamp[0] - 62, lamp[1] - 94]], k.grad([[0, "#ffffff", 0.55], [1, C.diaL, 0]], { x1: 1, y1: 1, x2: 0, y2: 0 }), { ns: true });
          k.poly([[lamp[0], lamp[1] - 2], [lamp[0] - 86, lamp[1] - 70], [lamp[0] - 70, lamp[1] - 86]], k.grad([[0, "#ffffff", 0.6], [1, "#ffffff", 0]], { x1: 1, y1: 1, x2: 0, y2: 0 }), { ns: true });
        });
      }, { st: "transform-origin:100% 100%" });
      onFace(k, cab.L, 16, 14.5, () => {
        k.circ(0, 0, 12.4, C.gold, { sw: 1.8 });
        k.circ(0, 0, 9.8, "#e8f7ff", { sw: 1.4 });
        k.g("anim-blink", () => k.flat(() => {
          k.circ(0, 0, 6.2, C.lime2, { sc: C.limeD, sw: 1.2 });
          k.circ(0, 0, 3, INK, { ns: true });
          k.circ(-2.1, -2.3, 1.5, "#ffffff", { ns: true });
        }));
        k.path(`M-8.2 -4.6Q-4 -8.8 2.6 -8.2`, "none", { sc: "#ffffff", sw: 1.6, op: 0.8 });
      });
      // roof, the searchlight and the siren
      const rf = k.hip(-16, -16, 144, 32, 32, 20, obsid, { ov: 3 });
      k.flat(() => {
        const ze = 144 - (3 * 20) / 16;
        k.stroke([P(-19, 19, ze), P(19, 19, ze), P(19, -19, ze)], C.lime2, 1.6);
      });
      const t = rf.apex;
      k.line([[t[0], t[1] + 2], [t[0], t[1] - 4]], C.gold, 2.6);
      k.g("act-watch-ring", () => k.flat(() => k.ell(t[0], t[1] - 10, 13, 9, "none", { sc: C.red, sw: 2.4 })));
      k.g("act-watch-siren", () => {
        k.glow(t[0], t[1] - 10, 15, 13, C.red, 0.75);
        k.path(`M${r1(t[0] - 5.5)} ${r1(t[1] - 4)}L${r1(t[0] - 5.5)} ${r1(t[1] - 10)}Q${r1(t[0] - 5.5)} ${r1(t[1] - 16)} ${r1(t[0])} ${r1(t[1] - 16)}Q${r1(t[0] + 5.5)} ${r1(t[1] - 16)} ${r1(t[0] + 5.5)} ${r1(t[1] - 10)}L${r1(t[0] + 5.5)} ${r1(t[1] - 4)}Z`, C.red);
        k.flat(() => k.path(`M${r1(t[0] - 3)} ${r1(t[1] - 6)}L${r1(t[0] - 3)} ${r1(t[1] - 10)}Q${r1(t[0] - 3)} ${r1(t[1] - 13.5)} ${r1(t[0])} ${r1(t[1] - 13.5)}`, "none", { sc: "#ffd0d0", sw: 1.6 }));
        k.poly([[t[0] - 7, t[1] - 4], [t[0] + 7, t[1] - 4], [t[0] + 7, t[1] - 1.5], [t[0] - 7, t[1] - 1.5]], C.iron, { sw: 1.4 });
      });
      // the pause console at the foot: a row of levers
      const con = k.box(19, 2, 0, 9, 22, 11, mat(C.ink4, 0.3, 0.36));
      k.flat(() => k.fq(con.R, 2, 4, 20, 8.5, C.ink2));
      for (const [i, u] of [4.5, 9.5, 14.5, 19.5].entries()) {
        const base = P(23.5, 24 - u, 11);
        const up = i === 2;
        const lever = () => {
          const tip = up ? [base[0] + 3, base[1] - 11] : [base[0] - 5, base[1] - 9];
          k.line([base, tip], C.steel, 1.8);
          k.circ(tip[0], tip[1], 2.3, i === 1 ? C.red : C.lime2, { sw: 1.4 });
        };
        if (i === 3) turner(k, "act-watch-lever", base[0], base[1], 14, lever);
        else lever();
      }
      k.flat(() => {
        for (const u of [4.5, 9.5, 14.5, 19.5]) {
          const p = con.R(u, 6.2);
          k.circ(p[0], p[1], 1.1, u === 9.5 ? C.red : C.lime2, { ns: true });
        }
      });
    },
  },

  chronicle: {
    name: "The Chronicle",
    region: "forge",
    concept: "A warm-marble clock tower that keeps the chain's time: two big gold clock faces whose lime second hands tick, a long pendulum swinging behind a tall glass window, and an open belfry with a gold bell under a diamond-blue spire.",
    size: [240, 390], plate: [84, 84], mass: [44, 44, 170], wall: "#e6d3ad",
    css:
      `.act-chron-bell{transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-chron-bell")}{animation:sa-swing .55s ease-in-out infinite}` +
      `.act-chron-ring{opacity:0;transform-box:fill-box;transform-origin:50% 50%}` +
      `${hot(".act-chron-ring")}{animation:sa-ping .8s ease-out infinite}`,
    body(k) {
      const wm = mat("#e6d3ad", 0.24, 0.34), trim = mat("#b88f5a", 0.24, 0.34), spire = mat(C.diaD, 0.3, 0.38);
      const quoins = (F, w, h) => k.flat(() => {
        for (let v = 3; v < h - 3; v += 10) {
          k.fq(F, 0, v, 3.5, v + 5, lit("#e6d3ad", 0.35), { ns: true });
          k.fq(F, w - 3.5, v + 5, w, v + 10, shd("#e6d3ad", 0.12), { ns: true });
        }
      });
      // plinth and base with the door
      k.box(-18, -18, 0, 36, 36, 4, trim);
      const base = k.box(-17, -17, 4, 34, 34, 22, wm);
      k.door(base.L, 11, 12, 17, { lit: true, frame: C.gold });
      k.win(base.R, 11.5, 7, 11, 9, {});
      k.box(-19, -19, 26, 38, 38, 3, trim);
      // the shaft: a tall window with the pendulum
      const sh = k.box(-15, -15, 29, 30, 30, 60, wm);
      quoins(sh.L, 30, 60);
      k.farch(sh.L, 7.5, 5, 15, 50, C.gold);
      k.farch(sh.L, 9, 6.5, 12, 47, "#28344c");
      k.flat(() => {
        const g = sh.L(15, 30);
        k.glow(g[0], g[1], 12, 26, C.gold, 0.35, { cls: "lit" });
      });
      onFace(k, sh.L, 15, 49, () => {
        k.g("anim-swing", () => k.flat(() => {
          k.stroke([[0, 0], [0, 30]], C.gold, 1.6);
          k.circ(0, 33, 4.6, C.gold, { sw: 1.4 });
          k.circ(-1.4, 31.6, 1.4, C.goldL, { ns: true });
        }), { st: "animation-duration:2s" });
        k.circ(0, 0, 1.6, C.goldD, { ns: true });
      });
      k.win(sh.R, 11, 30, 8, 14, { arch: true });
      // the clock stage: two big faces with ticking lime second hands
      k.box(-17, -17, 89, 34, 34, 3, trim);
      const cl = k.box(-18, -18, 92, 36, 36, 30, wm);
      for (const [F, i] of [[cl.L, 0], [cl.R, 1]]) {
        const c = F(18, 15);
        k.glow(c[0], c[1], 22, 22, C.cream, 0.45, { cls: "lit" });
        k.fcirc(F, 18, 15, 14, C.gold, {}, 30);
        k.fcirc(F, 18, 15, 11.6, C.cream, { ns: true }, 30);
        onFace(k, F, 18, 15, () => {
          for (let j = 0; j < 12; j++) {
            const a = (j / 12) * Math.PI * 2, r0 = j % 3 ? 9.4 : 8.2;
            k.stroke([[r0 * Math.cos(a), r0 * Math.sin(a)], [10.6 * Math.cos(a), 10.6 * Math.sin(a)]], INK, j % 3 ? 1 : 1.8);
          }
          k.stroke([[0, 0], [i ? -4.6 : 4, i ? -3 : 3.6]], INK, 2.4);
          k.stroke([[0, 0], [i ? 1.6 : -2, -8.4]], INK, 1.7);
          k.g("anim-tick", () => k.flat(() => {
            k.pivot(0, 0, 9.6);
            k.stroke([[0, 2.4], [0, -9.2]], C.limeD, 1.2);
            k.circ(0, -9.2, 1.1, C.lime2, { ns: true });
          }), { st: `animation-delay:-${i ? 23 : 7}s` });
          k.circ(0, 0, 1.6, C.goldD, { ns: true });
        });
      }
      k.flat(() => {
        k.fstroke(cl.L, [[0, 29], [36, 29]], C.lime2, 1.6);
        k.fstroke(cl.R, [[0, 29], [36, 29]], C.lime2, 1.6, { op: 0.8 });
      });
      k.box(-19, -19, 122, 38, 38, 3, trim);
      // the open belfry and its bell (rings on hover)
      const bf = k.box(-15, -15, 125, 30, 30, 28, wm);
      quoins(bf.L, 30, 28);
      k.farch(bf.L, 6, 3, 18, 19, "#2a1f3a");
      k.farch(bf.R, 6, 3, 18, 19, "#2a1f3a");
      const bc = bf.L(15, 18);
      k.glow(bc[0], bc[1] + 4, 14, 12, C.gold, 0.45);
      k.g("act-chron-ring", () => k.flat(() => k.ell(bc[0], bc[1] + 5, 16, 11, "none", { sc: C.goldL, sw: 2 })));
      k.g("act-chron-bell", () => {
        k.pivot(bc[0], bc[1], 12);
        k.line([[bc[0], bc[1]], [bc[0], bc[1] + 2]], C.iron, 1.6);
        k.path(`M${r1(bc[0] - 7)} ${r1(bc[1] + 11)}Q${r1(bc[0] - 6)} ${r1(bc[1] + 1)} ${r1(bc[0])} ${r1(bc[1] + 1)}Q${r1(bc[0] + 6)} ${r1(bc[1] + 1)} ${r1(bc[0] + 7)} ${r1(bc[1] + 11)}Z`, C.gold);
        k.flat(() => {
          k.path(`M${r1(bc[0] + 1)} ${r1(bc[1] + 2)}Q${r1(bc[0] + 6)} ${r1(bc[1] + 3)} ${r1(bc[0] + 6.6)} ${r1(bc[1] + 10.6)}L${r1(bc[0] + 2)} ${r1(bc[1] + 10.6)}Z`, C.goldD, { ns: true, op: 0.6 });
          k.circ(bc[0], bc[1] + 12, 1.8, C.goldD, { ns: true });
        });
      });
      // the diamond-blue spire with a gold finial and a lime orb
      const sp = k.hip(-16, -16, 153, 32, 32, 46, spire, { ov: 1.5, th: 3, rows: false });
      const a = sp.apex;
      k.flat(() => k.stroke([P(-17.5, 17.5, 149), [a[0], a[1] + 2]], lit(C.diaD, 0.4), 1.4, { op: 0.7 }));
      k.line([[a[0], a[1] + 2], [a[0], a[1] - 14]], C.gold, 2.6);
      k.circ(a[0], a[1] - 6, 3.2, C.gold);
      k.circ(a[0], a[1] - 17, 4, C.lime2);
      k.flat(() => k.circ(a[0] - 1.2, a[1] - 18.2, 1.3, "#ffffff", { ns: true }));
    },
  },

  codex: {
    name: "The Codex Library",
    region: "forge",
    concept: "A dark violet library whose whole roof is a giant open book bound in lime: cream pages full of lines, a lime ribbon bookmark and glyph sparks rising off the pages. One page stands mid-turn and flutters; on hover the pages turn over the spine.",
    size: [270, 290], plate: [94, 94], mass: [68, 52, 74], wall: "#4b3f78",
    css:
      `.anim-codex-page{transform-box:fill-box;transform-origin:50% 50%;animation:sa-codex-flutter 3.6s ease-in-out infinite}` +
      kf("sa-codex-flutter", `0%,100%{transform:${pageT(128)}}50%{transform:${pageT(112)}}`) +
      `${hot(".act-codex-turn")}{animation:sa-codex-turn 1.7s linear infinite}` +
      kf("sa-codex-turn", [[0, 164, 0], [8, 164, 1], [16, 145, 1], [24, 122, 1], [32, 100, 1], [40, 80, 1], [48, 58, 1], [56, 38, 1], [64, 16, 1], [82, 16, 1], [92, 16, 0], [100, 16, 0]].map(([t, a, o]) => `${t}%{transform:${pageT(a)};opacity:${o}}`).join("")),
    body(k) {
      const wall = mat("#4b3f78", 0.26, 0.36), cover = mat(C.lime2, 0.28, 0.34);
      // the library hall
      const b = k.box(-24, -28, 0, 58, 46, 28, wall);
      k.flat(() => {
        for (const u of [0, 56]) k.fq(b.L, u, 0, u + 2, 28, lit("#4b3f78", 0.18), { ns: true });
        k.fq(b.R, 44, 0, 46, 28, shd("#4b3f78", 0.2), { ns: true });
      });
      k.door(b.L, 23, 12, 20, { lit: true, color: C.woodDD, frame: C.gold });
      for (const u of [6, 42]) k.win(b.L, u, 8, 9, 15, { arch: true });
      for (const u of [8, 28]) k.win(b.R, u, 8, 9, 15, { arch: true });
      const cn = k.box(-26, -30, 28, 62, 50, 4, gold);
      k.flat(() => k.fstroke(cn.L, [[0, 1], [62, 1]], C.goldD, 1.4));
      // the book: lime cover, then the page block with its open V
      const zb = 32, zs = 39, yc = -5;
      k.box(-28, -33, zb, 66, 56, 4, cover);
      const pg = mat("#fff4d8", 0.15, 0.22);
      const surf = [[0, 0], [5, 2], [11, 4], [18, 5.4], [24, 5.2], [28, 3.6]];
      const hAt = (d) => {
        for (let i = 1; i < surf.length; i++) if (d <= surf[i][0]) return surf[i - 1][1] + ((surf[i][1] - surf[i - 1][1]) * (d - surf[i - 1][0])) / (surf[i][0] - surf[i - 1][0]);
        return surf[surf.length - 1][1];
      };
      const prof = [[yc + 28, zb + 4], [yc - 28, zb + 4], ...surf.slice().reverse().map(([d, h]) => [yc - d, zs + h, pg]), ...surf.slice(1).map(([d, h]) => [yc + d, zs + h, pg])];
      k.prismX(prof, -25, 35, pg, { front: "#f6e6c2" });
      k.flat(() => {
        // lines of text on both pages, and the page edges
        for (const sg of [-1, 1]) for (const d of [6, 11, 15.5, 20, 24.5]) k.stroke([P(-21, yc + sg * d, zs + hAt(d) + 0.4), P(31, yc + sg * d, zs + hAt(d) + 0.4)], "#bba67a", 1.6);
        for (let z = zb + 5.4; z < zs + 3.4; z += 1.8) k.stroke([P(-25, yc + 28, z), P(35, yc + 28, z)], "#d9c49a", 1, { op: 0.9 });
        k.stroke([P(35, yc, zs + 0.4), P(-25, yc, zs + 0.4)], shd("#fff4d8", 0.35), 1.4);
      });
      // the lime ribbon bookmark over the front edge
      k.g("anim-sway", () => {
        k.poly([P(33, yc + 1.5, zs + 0.6), P(33, yc - 2.5, zs + 0.6), P(38.5, yc - 2.5, zb - 10), P(38.5, yc - 0.5, zb - 7.5), P(38.5, yc + 1.5, zb - 10)], C.lime2, { sw: 1.6 });
      }, { st: "animation-duration:5s" });
      // a page that lifts in the breeze (idle) and turns over the spine (hover)
      pageTurner(k, P(5, yc, zs + 0.3), 56, 26, "anim-codex-page act-codex-turn");
      // glyph sparks rising off the pages
      for (const [i, [x, y, c]] of [[-6, yc + 12, C.lime2], [20, yc - 14, C.gold]].entries()) {
        k.g("anim-rise", () => {
          const p = P(x, y, zs + 14);
          k.flat(() => {
            k.spark(p[0], p[1], 4.4, c, { cls: "" });
            k.spark(p[0] + 7, p[1] - 9, 2.6, "#ffffff", { cls: "" });
          });
        }, { st: `animation-duration:3.4s;animation-delay:-${(i * 1.7).toFixed(1)}s` });
      }
      // a stack of giant books by the side door
      for (const [c, z] of [[C.diaD, 0], [C.gold, 6], [C.pinkD, 12]]) {
        const bb = k.box(38, 14, z, 13, 20, 6, mat(c));
        k.flat(() => {
          k.fq(bb.L, 1.2, 1.4, 11.8, 4.6, "#fff4d8", { ns: true });
          k.fstroke(bb.R, [[3, 3], [17, 3]], lit(c, 0.4), 1.2);
        });
      }
    },
  },
};
