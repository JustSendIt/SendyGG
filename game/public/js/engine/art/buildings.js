// SEND: Diamond Realm — the 77 buildings, as code-drawn SVG.
//
//   BUILDINGS[id] = { w, h, anchor: [fx, fy], anchorPx: [ax, ay], name, region, concept, draw(state) }
//   state: "built" | "scaffold" (under construction) | "ruin" (locked, not yet built)
//
// w × h is the SVG's viewBox (and its default pixel size). anchor is the ground
// point under the building's footprint centre, as fractions of w and h (the
// map places that point on MAP.locations[id]); anchorPx is the same point in
// viewBox units. Animatable parts are groups with anim-* classes; ART_CSS has
// the keyframes (inject it once). Every draw() call gets unique ids, so the
// same building can be inlined many times in one document.
import { INK, C, mat, lit, shd, mix, desat } from "./palette.js";
import { kit, P } from "./kit.js";
import { FORGE } from "./b-forge.js";
import { KINGDOM } from "./b-kingdom.js";
import { VALLEY } from "./b-valley.js";
import { VALLEY2 } from "./b-valley2.js";
import { FRONTIER } from "./b-frontier.js";
import { FRONTIER2 } from "./b-frontier2.js";
import { TOWN } from "./b-town.js";
import { SENDLINGS } from "./b-sendlings.js";
import { FIT } from "./fit.js";
import { CAT_OF, famOf, token, hot } from "./style.js";

const PH = 9; // plate thickness

// Every building stands on a Send tile: an ink slab (the site's dark card) whose top is the
// region's ground and whose front edges carry a rim light in the building's family colour.
const REG = {
  forge: { top: "#46505c", deco: "crack" },
  kingdom: { top: "#74ad48", deco: "grass" },
  valley: { top: "#93c83f", deco: "grass" },
  frontier: { top: "#e8b18a", deco: "sand" },
  town: { top: "#4a5142", deco: "grid" },
  sendlings: { top: "#4a5142", deco: "grid" },
};
const SLAB = mat("#1d2218", 0.14, 0.3);

function plate(k, def, state, fam) {
  const [pw, pd] = def.plate;
  const r = REG[def.region] ?? REG.valley;
  const top = state === "scaffold" ? mix(r.top, "#a8865a", 0.55) : r.top;
  const sm = SLAB;
  const fx = (pw + pd) / 2;
  k.under(`<ellipse cx="0" cy="${PH + 4}" rx="${fx + 10}" ry="${fx / 2 + 6}" fill="${INK}" opacity=".32"/>`);
  const b = k.box(-pw / 2, -pd / 2, -PH, pw, pd, PH, sm, { ct: top });
  const rim = state === "built" ? fam.color : state === "scaffold" ? C.gold : "#8a8f80";
  k.flat(() => {
    // the slab: seams, then the rim light along its top front edges (the tile's family colour)
    for (let u = 13; u < pw - 4; u += 18) k.fstroke(b.L, [[u, 1.5], [u, PH - 3.5]], sm.lo, 1.1, { op: 0.8 });
    for (let u = 11; u < pd - 4; u += 18) k.fstroke(b.R, [[u, 1.5], [u, PH - 3.5]], shd(sm.r, 0.35), 1.1, { op: 0.8 });
    const edge = [P(-pw / 2, pd / 2, -2), P(pw / 2, pd / 2, -2), P(pw / 2, -pd / 2, -2)];
    k.stroke(edge, rim, 5, { op: 0.22 });
    k.stroke(edge, rim, 1.8, { op: 0.95 });
    k.stroke([P(-pw / 2, pd / 2, -PH + 1.2), P(pw / 2, pd / 2, -PH + 1.2), P(pw / 2, -pd / 2, -PH + 1.2)], rim, 1, { op: 0.35 });
    k.fstroke(b.L, [[1, PH - 0.9], [pw - 1, PH - 0.9]], lit(top, 0.3), 1.4);
    k.fstroke(b.R, [[1, PH - 0.9], [pd - 1, PH - 0.9]], lit(top, 0.12), 1.4);
    const z = 0, i = 5;
    k.wpoly([[-pw / 2 + i, -pd / 2 + i, z], [pw / 2 - i, -pd / 2 + i, z], [pw / 2 - i, pd / 2 - i, z], [-pw / 2 + i, pd / 2 - i, z]], lit(top, 0.08), { ns: true });
    if (state === "scaffold") {
      for (let j = 0; j < 14; j++) {
        const x = k.rnd(-pw / 2 + 6, pw / 2 - 6), y = k.rnd(-pd / 2 + 6, pd / 2 - 6), [sx, sy] = P(x, y, 0);
        k.ell(sx, sy, k.rnd(3, 7), k.rnd(1.5, 3), shd(top, 0.18), { ns: true, op: 0.7 });
      }
    } else if (r.deco === "sand") {
      // pebbles and dry tufts; a pink neon trim on the front edges once built
      for (let j = 0; j < 14; j++) {
        const x = k.rnd(-pw / 2 + 5, pw / 2 - 5), y = k.rnd(-pd / 2 + 5, pd / 2 - 5), [sx, sy] = P(x, y, 0);
        if (j % 3) k.ell(sx, sy, k.rnd(1.6, 3), k.rnd(0.9, 1.6), shd(top, 0.22), { ns: true, op: 0.8 });
        else k.stroke([[sx - 2.5, sy - 3], [sx, sy], [sx + 2.5, sy - 3.5]], j % 2 ? "#a8745a" : lit(top, 0.4), 1.3);
      }
    } else if (r.deco === "grid") {
      // Send Town's paving: the site's lime grid, with a few lighter slabs
      for (let u = -pw / 2 + 15; u < pw / 2 - 4; u += 15) k.stroke([P(u, -pd / 2 + 5, 0), P(u, pd / 2 - 5, 0)], C.lime2, 0.9, { op: state === "ruin" ? 0.15 : 0.32 });
      for (let v = -pd / 2 + 15; v < pd / 2 - 4; v += 15) k.stroke([P(-pw / 2 + 5, v, 0), P(pw / 2 - 5, v, 0)], C.lime2, 0.9, { op: state === "ruin" ? 0.15 : 0.32 });
      for (let j = 0; j < 5; j++) {
        const x = -pw / 2 + 5 + 15 * Math.floor(k.rnd(0, (pw - 10) / 15)), y = -pd / 2 + 5 + 15 * Math.floor(k.rnd(0, (pd - 10) / 15));
        k.wpoly([[x + 1, y + 1, 0], [x + 14, y + 1, 0], [x + 14, y + 14, 0], [x + 1, y + 14, 0]], lit(top, 0.1), { ns: true, op: 0.7 });
      }
    } else if (r.deco === "grass") {
      for (let j = 0; j < 16; j++) {
        const x = k.rnd(-pw / 2 + 5, pw / 2 - 5), y = k.rnd(-pd / 2 + 5, pd / 2 - 5), [sx, sy] = P(x, y, 0);
        k.stroke([[sx - 2.5, sy - 3], [sx, sy], [sx + 2.5, sy - 3.5]], j % 3 ? shd(top, 0.25) : lit(top, 0.35), 1.3);
      }
    } else {
      const glow = state === "ruin" ? shd(top, 0.3) : C.lime2;
      for (let j = 0; j < 5; j++) {
        let x = k.rnd(-pw / 2 + 8, pw / 2 - 8), y = k.rnd(-pd / 2 + 8, pd / 2 - 8);
        const pts = [P(x, y, 0)];
        for (let s = 0; s < 3; s++) {
          x += k.rnd(-9, 9);
          y += k.rnd(-9, 9);
          pts.push(P(Math.max(-pw / 2 + 4, Math.min(pw / 2 - 4, x)), Math.max(-pd / 2 + 4, Math.min(pd / 2 - 4, y)), 0));
        }
        k.stroke(pts, glow, 1.4, { op: state === "ruin" ? 0.7 : 0.75 });
      }
    }
  });
  return b;
}

// ---------- under construction ----------
function scaffold(k, def) {
  const [mw, md, mh] = def.mass;
  const x0 = -mw / 2, y0 = -md / 2, x1 = mw / 2, y1 = md / 2;
  const wood = mat(C.woodL, 0.25, 0.35), plank = mat("#d8a35f", 0.25, 0.35);
  const wm = mat(def.wall || C.stone);
  const sh = Math.min(140, Math.max(36, mh * 0.72));
  const levels = Math.max(2, Math.round(sh / 22));
  const g = 6;
  const pole = (x, y) => k.line([P(x, y, 0), P(x, y, sh)], C.woodL, 2.6);
  // crane at the back-left corner
  const cx = x0 - 4, cy = y0 - 4, ch = Math.max(sh + 12, 46);
  const ym = mat(C.gold, 0.25, 0.35);
  k.box(cx - 4, cy - 4, 0, 8, 8, 4, mat(C.iron));
  const T = (z) => P(cx, cy, z);
  k.line([P(cx - 2.5, cy + 2.5, 0), P(cx - 2.5, cy + 2.5, ch)], C.gold, 2.4);
  k.line([P(cx + 2.5, cy - 2.5, 0), P(cx + 2.5, cy - 2.5, ch)], C.gold, 2.4);
  k.flat(() => {
    for (let z = 0; z < ch - 6; z += 10) k.stroke([P(cx - 2.5, cy + 2.5, z), P(cx + 2.5, cy - 2.5, z + 10)], C.goldD, 1.4);
  });
  const jibEnd = P(cx + mw * 0.95, cy + md * 0.75, ch), jibBack = P(cx - 22, cy - 16, ch);
  k.line([jibBack, T(ch), jibEnd], C.gold, 3);
  k.line([T(ch + 9), jibEnd], C.goldD, 1.2, { noink: true });
  k.line([T(ch + 9), jibBack], C.goldD, 1.2, { noink: true });
  k.line([T(ch - 2), T(ch + 9)], C.gold, 2.4);
  k.box(cx - 30, cy - 22, ch - 10, 10, 8, 9, mat(C.iron));
  k.box(cx - 3, cy - 3, ch - 8, 9, 8, 8, ym);
  // back scaffold row (behind the walls)
  for (const t of [0, 0.5, 1]) {
    pole(x0 - g, y0 - g + (md + 2 * g) * t);
    pole(x0 - g + (mw + 2 * g) * t, y0 - g);
  }
  // foundation + walls rising
  k.box(x0 - 3, y0 - 3, 0, mw + 6, md + 6, 4, mat("#a39d94"));
  const hb = Math.max(10, Math.min(mh * 0.34, 34));
  const wb = k.box(x0, y0, 4, mw, md, hb, wm);
  k.flat(() => {
    for (let v = 6; v < hb; v += 7) {
      k.fstroke(wb.L, [[1, v], [mw - 1, v]], wm.lo, 1, { op: 0.6 });
      k.fstroke(wb.R, [[1, v], [md - 1, v]], shd(wm.r, 0.3), 1, { op: 0.6 });
    }
  });
  // a few unfinished blocks on top
  for (let i = 0; i < 4; i++) {
    const bx = x0 + 4 + ((mw - 14) * i) / 3, by = y1 - 8;
    if (i % 2 === 0) k.box(bx, by, 4 + hb, 10, 6, 6, wm);
  }
  // planks + braces
  for (let l = 1; l <= levels; l++) {
    const z = (sh * l) / levels;
    k.box(x0 - g - 3, y1 + g - 3, z - 2.5, mw + 2 * g + 6, 6, 2.5, plank);
    k.box(x1 + g - 3, y0 - g - 3, z - 2.5, 6, md + 2 * g + 3, 2.5, plank);
  }
  for (const t of [0, 0.5, 1]) {
    pole(x0 - g + (mw + 2 * g) * t, y1 + g);
    if (t < 1) pole(x1 + g, y0 - g + (md + 2 * g) * t);
  }
  k.flat(() => {
    for (let l = 0; l < levels; l++) {
      const z0 = (sh * l) / levels, z1 = (sh * (l + 1)) / levels;
      k.stroke([P(x0 - g, y1 + g, z0 + 2), P(x0 - g + (mw + 2 * g) / 2, y1 + g, z1 - 3)], C.woodD, 1.8);
      k.stroke([P(x1 + g, y1 + g - (md + 2 * g) / 2, z0 + 2), P(x1 + g, y0 - g, z1 - 3)], C.woodD, 1.8);
    }
  });
  // hook with a hanging beam
  const hx = jibEnd[0] - 6, hy = jibEnd[1] + 3;
  k.g("anim-bob", () => {
    k.line([[hx, hy], [hx, hy + 40]], C.iron, 1.2, { noink: true });
    k.poly([[hx - 13, hy + 40], [hx + 13, hy + 46], [hx + 13, hy + 50], [hx - 13, hy + 44]], plank.l);
  }, { st: "animation-duration:4s" });
  // construction sign + props
  const sx = x1 + 2, sy = y1 + 12;
  const sb = P(sx, sy, 0);
  k.line([sb, [sb[0], sb[1] - 22]], C.woodD, 2.2);
  k.line([[sb[0] + 18, sb[1] - 9], [sb[0] + 18, sb[1] - 26]], C.woodD, 2.2);
  const s0 = [sb[0] - 4, sb[1] - 36];
  k.poly([s0, [s0[0] + 28, s0[1] + 7], [s0[0] + 28, s0[1] + 23], [s0[0], s0[1] + 16]], C.gold);
  k.flat(() => {
    for (let i = 0; i < 4; i++) k.poly([[s0[0] + 2 + i * 7, s0[1] + 16.5 + i * 1.75], [s0[0] + 6 + i * 7, s0[1] + 17.5 + i * 1.75], [s0[0] + 10 + i * 7, s0[1] + 19.5 + i * 1.75 - 0.5], [s0[0] + 6 + i * 7, s0[1] + 18.5 + i * 1.75]], INK, { ns: true, op: 0.9 });
    // hammer glyph
    k.line([[s0[0] + 9, s0[1] + 13], [s0[0] + 17, s0[1] + 6]], C.woodDD, 2, { noink: true });
    k.poly([[s0[0] + 14, s0[1] + 3], [s0[0] + 21, s0[1] + 6], [s0[0] + 19, s0[1] + 10], [s0[0] + 13, s0[1] + 7]], INK, { ns: true });
  });
  const cnx = x0 + 6, cny = y1 + 16;
  const [qx, qy] = P(cnx, cny, 0);
  k.poly([[qx - 5, qy], [qx + 5, qy], [qx + 1.4, qy - 13], [qx - 1.4, qy - 13]], "#ff8a2a");
  k.flat(() => k.poly([[qx - 3.2, qy - 5], [qx + 3.2, qy - 5], [qx + 2.4, qy - 8], [qx - 2.4, qy - 8]], "#ffffff", { ns: true }));
  // lumber pile
  for (let i = 0; i < 3; i++) k.box(x1 - 4 + i * 0.5, y0 + 6 + i * 5, i * 2.6, 22, 4, 2.6, plank);
}

// ---------- locked ruin ----------
function ruin(k, def) {
  const [mw, md, mh] = def.mass;
  const x0 = -mw / 2, y0 = -md / 2, x1 = mw / 2, y1 = md / 2;
  const wm = mat(def.wall || C.stone, 0.22, 0.34);
  // cracked foundation
  k.box(x0 - 2, y0 - 2, 0, mw + 4, md + 4, 3.5, mat("#9a978f"));
  // broken back walls: columns of uneven height along the back edges
  const n = Math.max(4, Math.round(mw / 9));
  const hmax = Math.min(46, Math.max(16, mh * 0.42));
  for (let i = 0; i < n; i++) {
    const t = i / n, hh = hmax * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.9 + 0.4))) * (1 - t * 0.55);
    k.box(x0 + (mw * i) / n, y0, 3.5, mw / n + 0.4, 7, hh, wm);
  }
  const m2 = Math.max(3, Math.round(md / 10));
  for (let i = m2 - 1; i >= 1; i--) {
    const t = i / m2, hh = hmax * (0.3 + 0.6 * Math.abs(Math.cos(i * 2.3))) * (1 - t * 0.6);
    k.box(x0, y0 + (md * i) / m2, 3.5, 7, md / m2 + 0.4, hh, wm);
  }
  // fallen column
  const fc = mat("#cfcabe", 0.22, 0.34);
  k.prismX([[-3, 0], [3, 0], [3, 5.5], [-3, 5.5]].map(([a, b]) => [a + y1 - 12, b + 3.5]), x0 + 12, x0 + 34, fc);
  // rubble
  for (let i = 0; i < 9; i++) {
    const x = k.rnd(x0 - 4, x1 + 6), y = k.rnd(y0 + 8, y1 + 10);
    k.rock(x, y, 2, k.rnd(3.5, 7.5), def.wall || C.stone);
  }
  // weeds
  k.flat(() => {
    for (let i = 0; i < 8; i++) {
      const [sx, sy] = P(k.rnd(x0, x1 + 8), k.rnd(y0, y1 + 8), 3.5);
      k.stroke([[sx - 3, sy - 4], [sx, sy], [sx + 1, sy - 6], [sx, sy], [sx + 3.5, sy - 4]], "#7f8f5a", 1.4);
    }
  });
}

// ---------- registry ----------
const DEFS = { ...FORGE, ...KINGDOM, ...VALLEY, ...VALLEY2, ...FRONTIER, ...FRONTIER2, ...TOWN, ...SENDLINGS };
const ghostCache = new Map();

const PAD = 3;
/** viewBox size + anchor: tight around the art (FIT), else the def's nominal size. */
function geom(id) {
  const f = FIT[id];
  if (f) return { W: f[2] - f[0] + 2 * PAD, H: f[3] - f[1] + 2 * PAD, ax: -f[0] + PAD, ay: -f[1] + PAD };
  const d = DEFS[id], [W, H] = d.size, [pw, pd] = d.plate;
  return { W, H, ax: W / 2, ay: H - ((pw + pd) / 4 + PH + 8) };
}

/** Where a building's signpost stands (world x, y on its plate): the plate's left corner unless the def says otherwise. */
export const signSpot = (id) => {
  const d = DEFS[id], [pw, pd] = d.plate;
  return d.signAt ?? [-pw / 2 + 8, pd / 2 - 8];
};

function render(id, state) {
  const def = DEFS[id];
  const { W, H, ax, ay } = geom(id);
  const ruinMode = state === "ruin";
  const cat = CAT_OF[id], fam = famOf(cat);
  const k = kit({ seed: [...id].reduce((s, c) => s * 33 + c.charCodeAt(0), 5) & 0xffff, color: ruinMode ? (c) => (c[0] === "#" ? mix(desat(c, 0.82), "#5f6474", 0.3) : c) : undefined });
  plate(k, def, state, fam);
  const sign = () => {
    if (!cat) return;
    const [sx, sy] = signSpot(id);
    k.g("bld-sign", () => k.signpost((cx, cy, r) => token(k, cat, cx, cy, r), sx, sy, { h: def.signH ?? 30, r: 13, ground: (REG[def.region] ?? REG.valley).top }));
  };
  if (state === "built") {
    def.body(k);
    sign();
  }
  else {
    let olm = ghostCache.get(id);
    if (!olm) {
      const g = kit({ seed: 1 });
      def.body(g);
      olm = g.olList();
      ghostCache.set(id, olm);
    }
    if (state === "scaffold") {
      k.ghost(olm, { fill: C.dia, rim: C.dia, fillOp: 0.1, rimOp: 0.75, dash: "4 4", scan: true });
      scaffold(k, def);
    } else {
      k.ghost(olm, { fill: "#c9cfdc", rim: "#e6ebf5", fillOp: 0.1, rimOp: 0.8, dash: "8 6" });
      ruin(k, def);
    }
    sign(); // the sign is up before the building: you can read what it will be
  }
  return k.svg({ w: W, h: H, ax, ay, attrs: ` data-building="${id}" data-state="${state}" class="bld-svg bld-${state}"` });
}

export const BUILDING_IDS = Object.keys(DEFS);

export const BUILDINGS = Object.fromEntries(
  BUILDING_IDS.map((id) => {
    const d = DEFS[id];
    const { W, H, ax, ay } = geom(id);
    return [id, {
      w: W, h: H,
      anchor: [+(ax / W).toFixed(4), +(ay / H).toFixed(4)],
      anchorPx: [ax, ay],
      name: d.name, region: d.region, concept: d.concept,
      draw: (state = "built") => render(id, state === "scaffold" || state === "ruin" ? state : "built"),
    }];
  }),
);

/**
 * Keyframes for the anim-* groups (idle life) and the act-* groups (they play only while the
 * building is hovered or focused: the building acts out its function), plus the reduced-motion
 * off switches. Inject once. See STYLE.md for what each one is for.
 */
const HOT = hot;
export const ART_CSS = `
.bld-art>svg,.art-fit{display:block;width:100%;height:100%;overflow:visible}
.anim-flag{transform-box:fill-box;animation:sa-flag 1.9s ease-in-out infinite}
@keyframes sa-flag{0%,100%{transform:skewY(0deg) scaleX(1)}50%{transform:skewY(-8deg) scaleX(.86)}}
.anim-smoke{transform-box:fill-box;transform-origin:50% 100%;animation:sa-smoke 3.3s ease-out infinite}
@keyframes sa-smoke{0%{transform:translateY(4px) scale(.5);opacity:0}25%{opacity:.95}100%{transform:translateY(-28px) scale(1.5);opacity:0}}
.anim-spin{transform-box:fill-box;transform-origin:50% 50%;animation:sa-spin 9s linear infinite}
@keyframes sa-spin{to{transform:rotate(360deg)}}
.anim-spin-r{transform-box:fill-box;transform-origin:50% 50%;animation:sa-spin 9s linear infinite reverse}
.anim-glow{animation:sa-glow 2.6s ease-in-out infinite}
@keyframes sa-glow{0%,100%{opacity:1}50%{opacity:.4}}
.anim-bob{animation:sa-bob 3.2s ease-in-out infinite}
@keyframes sa-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
.anim-float{animation:sa-float 3.6s ease-in-out infinite}
@keyframes sa-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.anim-sweep{transform-box:fill-box;animation:sa-sweep 5s ease-in-out infinite}
@keyframes sa-sweep{0%,100%{transform:rotate(-16deg)}50%{transform:rotate(16deg)}}
.anim-flicker{transform-box:fill-box;transform-origin:50% 0%;animation:sa-flicker .28s ease-in-out infinite alternate}
@keyframes sa-flicker{from{transform:scale(1,1)}to{transform:scale(.88,1.2)}}
.anim-flow{animation:sa-flow 1.2s linear infinite}
@keyframes sa-flow{to{stroke-dashoffset:-22}}
.anim-stream{animation:sa-stream 1.6s linear infinite}
@keyframes sa-stream{to{stroke-dashoffset:-32}}
.anim-sway{transform-box:fill-box;transform-origin:50% 0%;animation:sa-sway 4s ease-in-out infinite}
@keyframes sa-sway{0%,100%{transform:rotate(-2.5deg)}50%{transform:rotate(2.5deg)}}
.anim-ping{transform-box:fill-box;transform-origin:50% 50%;animation:sa-ping 2.4s ease-out infinite}
@keyframes sa-ping{0%{transform:scale(.55);opacity:.95}100%{transform:scale(1.35);opacity:0}}
.anim-fall{animation:sa-fall 4.8s steps(1,end) infinite}
@keyframes sa-fall{0%{transform:translateY(0)}20%{transform:translateY(4px)}40%{transform:translateY(8px)}60%{transform:translateY(12px)}80%{transform:translateY(16px)}100%{transform:translateY(0)}}
.anim-drift{animation:sa-drift 70s linear infinite alternate}
@keyframes sa-drift{to{transform:translateX(160px)}}
.anim-hop{transform-box:fill-box;transform-origin:50% 100%;animation:sa-hop 1.8s cubic-bezier(.3,0,.4,1) infinite}
@keyframes sa-hop{0%,55%,100%{transform:translateY(0) scale(1,1)}62%{transform:translateY(0) scale(1.12,.86)}78%{transform:translateY(-9px) scale(.94,1.08)}92%{transform:translateY(0) scale(1.06,.94)}}
.anim-tip{transform-box:fill-box;transform-origin:50% 50%;animation:sa-tip 3.4s ease-in-out infinite}
@keyframes sa-tip{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(7deg)}}
.anim-rise{transform-box:fill-box;transform-origin:50% 100%;animation:sa-rise 2.8s ease-out infinite}
@keyframes sa-rise{0%{transform:translateY(6px) scale(.6);opacity:0}20%{opacity:1}80%{opacity:1}100%{transform:translateY(-26px) scale(1);opacity:0}}
.anim-drop{transform-box:fill-box;transform-origin:50% 0%;animation:sa-drop 6s linear infinite}
@keyframes sa-drop{0%{transform:translate(0,-34px) rotate(-6deg);opacity:0}10%{opacity:1}30%{transform:translate(3px,-22px) rotate(5deg)}55%{transform:translate(-3px,-8px) rotate(-5deg)}80%{transform:translate(2px,6px) rotate(4deg);opacity:1}100%{transform:translate(0,14px) rotate(0deg);opacity:0}}
.anim-pulse{transform-box:fill-box;transform-origin:50% 50%;animation:sa-pulse 2.2s ease-in-out infinite}
@keyframes sa-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.14)}}
.anim-twinkle{transform-box:fill-box;transform-origin:50% 50%;animation:sa-twinkle 2.4s ease-in-out infinite}
@keyframes sa-twinkle{0%,100%{transform:scale(.3) rotate(0deg);opacity:0}50%{transform:scale(1) rotate(45deg);opacity:1}}
.anim-tick{transform-box:fill-box;transform-origin:50% 50%;animation:sa-spin 60s steps(60,end) infinite}
.anim-swing{transform-box:fill-box;transform-origin:50% 0%;animation:sa-swing 2.6s ease-in-out infinite}
@keyframes sa-swing{0%,100%{transform:rotate(-11deg)}50%{transform:rotate(11deg)}}
.anim-hammer{transform-box:fill-box;transform-origin:85% 85%;animation:sa-hammer 1.6s cubic-bezier(.5,0,.6,1) infinite}
@keyframes sa-hammer{0%,40%{transform:rotate(-34deg)}52%{transform:rotate(6deg)}58%{transform:rotate(0deg)}100%{transform:rotate(-34deg)}}
.anim-needle{transform-box:fill-box;transform-origin:50% 50%;animation:sa-needle 5s ease-in-out infinite}
@keyframes sa-needle{0%,100%{transform:rotate(-18deg)}30%{transform:rotate(14deg)}55%{transform:rotate(4deg)}75%{transform:rotate(22deg)}}
.anim-roll{animation:sa-roll 3.2s linear infinite}
@keyframes sa-roll{0%{transform:translate(0,0);opacity:0}12%{opacity:1}88%{opacity:1}100%{transform:translate(var(--rx,24px),var(--ry,12px));opacity:0}}
.anim-blink{transform-box:fill-box;transform-origin:50% 50%;animation:sa-blink 4.6s ease-in-out infinite}
@keyframes sa-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
.anim-shake{animation:sa-shake 2.8s ease-in-out infinite}
@keyframes sa-shake{0%,80%,100%{transform:translate(0,0)}84%{transform:translate(-1.2px,0)}88%{transform:translate(1.2px,-.6px)}92%{transform:translate(-1px,.4px)}96%{transform:translate(.8px,0)}}
.anim-beat{transform-box:fill-box;transform-origin:50% 100%;animation:sa-beat 1.4s ease-in-out infinite}
.anim-coinspin{transform-box:fill-box;transform-origin:50% 50%;animation:sa-coinspin 3s ease-in-out infinite}
@keyframes sa-coinspin{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.08)}}
.anim-orbit{transform-box:fill-box;transform-origin:50% 50%;animation:sa-spin 14s linear infinite}
@keyframes sa-beat{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.55)}}
.act-hop,.act-tip,.act-spin,.act-pop,.act-shake,.act-rise,.act-open,.act-swing{transform-box:fill-box}
${HOT(".act-hop")}{transform-origin:50% 100%;animation:sa-hop .7s cubic-bezier(.3,0,.4,1) infinite}
${HOT(".act-tip")}{transform-origin:50% 50%;animation:sa-tip 1s ease-in-out infinite}
${HOT(".act-spin")}{transform-origin:50% 50%;animation:sa-spin 1.2s linear infinite}
${HOT(".act-pop")}{transform-origin:50% 100%;animation:sa-pop .9s cubic-bezier(.2,2.2,.4,1) infinite alternate}
@keyframes sa-pop{from{transform:translateY(0) scale(1)}to{transform:translateY(-6px) scale(1.08)}}
${HOT(".act-shake")}{animation:sa-shake .6s ease-in-out infinite}
${HOT(".act-rise")}{transform-origin:50% 100%;animation:sa-rise 1.1s ease-out infinite}
${HOT(".act-open")}{transform-origin:0% 50%;animation:sa-open 1.4s ease-in-out infinite alternate}
@keyframes sa-open{from{transform:scaleX(1)}to{transform:scaleX(.25)}}
${HOT(".act-swing")}{transform-origin:50% 0%;animation:sa-swing .8s ease-in-out infinite}
${HOT(".act-show")}{opacity:1}
.act-show{opacity:0;transition:opacity .25s ease}
${HOT(".act-hide")}{opacity:0}
.act-hide{transition:opacity .25s ease}
${HOT(".bld-sign")}{transform-box:fill-box;transform-origin:50% 100%;animation:sa-pop .5s cubic-bezier(.2,2.2,.4,1) 1 both}
${Object.values(DEFS).map((d) => d.css || "").join("\n")}
@media (prefers-reduced-motion:reduce){[class*="anim-"],[class*="act-"],.bld-sign{animation:none!important}}
html.motion-off [class*="anim-"],html.motion-off [class*="act-"],html.motion-off .bld-sign{animation:none!important}
`;
