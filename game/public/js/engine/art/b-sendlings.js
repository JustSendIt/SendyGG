// Sendling Isle: the player's own character on the chain. A toy district on its own isle north-east of Send Town,
// on Send Town's ink paving and lime grid inside a gold coast (terrain.js), its buildings toys: plastic in the tint
// packs' candy colours (Grape Fizz, Bubblegum Pop, Mint Leaf, Sky High, Tangerine, Orange Soda), cream card and
// felt, lime and gold for Send. Eight places in two streets of four, one per Sendlings module or desk: the
// Hatchery (Toy Boxes and adoption), the Fitting Room (the wardrobe's sixteen slots), the Pocket (ERC-20s a Sendling
// carries), the Loom (the wardrobe's owner desk), the Toy Workshop, the Prize Booth, the Rally Stadium and the Buddy
// Board. And Bazaar Offers, the bid booth beside the Frontier's Bazaar, drawn in the Frontier's boards, tin and neon.
import { C, INK, mat, lit, shd } from "./palette.js";
import { P, r1 } from "./kit.js";
import { hot } from "./style.js";
import { PINK, CYAN, boards, boardsD, tin, plum, facade, padlock, tube } from "./b-frontier.js";

// ---------- materials ----------
const LAV = "#b69cff";
// the tint packs' candy colours (SENDLINGS.md "Names")
const TINT = { grape: "#9b6bff", bubble: "#ff8fc8", mint: "#6fe0a8", sky: "#6cc8ff", tang: "#ffc23a", soda: "#ff9a3c", berry: "#6f86ff" };
const tintM = (c) => mat(c, 0.24, 0.36);
const CREAM = mat("#fff3dc", 0.14, 0.28);
const INKW = mat("#2b2540", 0.2, 0.3);
const GOLD = mat(C.gold, 0.28, 0.36);
const WOOD = mat(C.woodL, 0.24, 0.36);
const STEEL = mat("#b9c2d4", 0.26, 0.34);
const CORK = mat("#c99a62", 0.2, 0.34);
const DARK = "#2a1d40";
const TAU = Math.PI * 2;

// ---------- shared pieces (screen coords unless noted) ----------
/**
 * A Sendling: Sendy's toy rocket-egg in a tint pack's colour, with its grin carved in. Body centre (cx, cy),
 * s = half-width. o.flame: a little rocket flame under it; o.wave: one arm up.
 */
function sendling(k, cx, cy, s, col, o = {}) {
  const h = s * 1.3;
  if (o.flame) {
    k.g("anim-flicker", () => {
      k.path(`M${r1(cx - s * 0.34)} ${r1(cy + h * 0.78)}Q${r1(cx)} ${r1(cy + h * 1.7)} ${r1(cx + s * 0.34)} ${r1(cy + h * 0.78)}Z`, C.flame, { sw: 1.1, nol: true });
      k.path(`M${r1(cx - s * 0.16)} ${r1(cy + h * 0.82)}Q${r1(cx)} ${r1(cy + h * 1.3)} ${r1(cx + s * 0.16)} ${r1(cy + h * 0.82)}Z`, C.flameL, { ns: true });
    }, { st: "transform-origin:50% 0%" });
  }
  if (o.arms) {
    const aw = Math.max(1.4, s * 0.2);
    k.line([[cx - s * 0.9, cy + h * 0.12], [cx - s * 1.4, cy - h * (o.wave ? 0.66 : -0.08)]], col, aw, { cap: "round" });
    k.line([[cx + s * 0.9, cy + h * 0.12], [cx + s * 1.4, cy + h * 0.16]], col, aw, { cap: "round" });
    k.circ(cx - s * 1.45, cy - h * (o.wave ? 0.72 : -0.08), s * 0.18, lit(col, 0.2));
    k.circ(cx + s * 1.45, cy + h * 0.18, s * 0.18, lit(col, 0.2));
  }
  const egg = `M${r1(cx)} ${r1(cy - h)}Q${r1(cx + s * 0.55)} ${r1(cy - h * 0.62)} ${r1(cx + s)} ${r1(cy + h * 0.1)}Q${r1(cx + s * 1.02)} ${r1(cy + h * 0.86)} ${r1(cx)} ${r1(cy + h * 0.86)}Q${r1(cx - s * 1.02)} ${r1(cy + h * 0.86)} ${r1(cx - s)} ${r1(cy + h * 0.1)}Q${r1(cx - s * 0.55)} ${r1(cy - h * 0.62)} ${r1(cx)} ${r1(cy - h)}Z`;
  k.shaded(egg, col, () => {
    k.ell(cx + s * 0.58, cy + h * 0.2, s * 0.62, h * 0.9, shd(col, 0.24), { ns: true });
    k.ell(cx - s * 0.42, cy - h * 0.32, s * 0.2, h * 0.3, lit(col, 0.65), { ns: true, op: 0.8 });
  }, { sw: o.sw ?? Math.max(1, Math.min(1.6, s * 0.16)) });
  k.flat(() => {
    const ey = cy - h * 0.08, ex = s * 0.36, er = s * 0.27;
    for (const sx of [-1, 1]) {
      if (s >= 5) {
        k.ell(cx + sx * ex, ey, er, er * 1.15, "#ffffff", { sc: INK, sw: Math.max(0.6, s * 0.07) });
        k.circ(cx + sx * ex + er * 0.22, ey + er * 0.12, er * 0.56, INK, { ns: true });
        k.circ(cx + sx * ex + er * 0.4, ey - er * 0.1, er * 0.2, "#ffffff", { ns: true });
      } else k.circ(cx + sx * ex, ey, Math.max(0.55, s * 0.17), INK, { ns: true });
      k.ell(cx + sx * s * 0.64, cy + h * 0.26, s * 0.15, s * 0.09, "#ff8fb0", { ns: true, op: 0.85 });
    }
    k.path(`M${r1(cx - s * 0.32)} ${r1(cy + h * 0.24)}Q${r1(cx)} ${r1(cy + h * 0.6)} ${r1(cx + s * 0.32)} ${r1(cy + h * 0.24)}Z`, INK, { ns: true });
  });
}
/** A heart: centre (x, y), s ≈ half width. */
function heart(k, x, y, s, col = C.pink, o = {}) {
  const d = `M${r1(x)} ${r1(y + s * 0.9)}Q${r1(x - s * 1.15)} ${r1(y + s * 0.05)} ${r1(x - s * 0.92)} ${r1(y - s * 0.45)}Q${r1(x - s * 0.6)} ${r1(y - s * 1.02)} ${r1(x)} ${r1(y - s * 0.42)}Q${r1(x + s * 0.6)} ${r1(y - s * 1.02)} ${r1(x + s * 0.92)} ${r1(y - s * 0.45)}Q${r1(x + s * 1.15)} ${r1(y + s * 0.05)} ${r1(x)} ${r1(y + s * 0.9)}Z`;
  k.path(d, col, { sw: o.sw ?? 1.1, nol: o.nol });
  if (s >= 2.5) k.flat(() => k.circ(x - s * 0.45, y - s * 0.38, s * 0.2, "#ffffff", { ns: true, op: 0.75 }));
}
/** A five-point star: centre (x, y), outer radius r. */
function star(k, x, y, r, col = C.gold, o = {}) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    return [x + rr * Math.cos(a), y + rr * Math.sin(a)];
  });
  k.poly(pts, col, { sw: o.sw ?? 1, nol: o.nol, ns: o.ns });
}
/** A ribbon bow (two loops and a knot), knot at (x, y), s = loop width. */
function bow(k, x, y, s, col) {
  for (const sx of [-1, 1]) k.path(`M${r1(x)} ${r1(y)}Q${r1(x + sx * s * 1.3)} ${r1(y - s * 1.1)} ${r1(x + sx * s * 1.1)} ${r1(y + s * 0.15)}Q${r1(x + sx * s * 0.6)} ${r1(y + s * 0.5)} ${r1(x)} ${r1(y)}Z`, col, { sw: 1.1 });
  k.circ(x, y, s * 0.3, shd(col, 0.2), { sw: 1 });
}
/** A small gift box standing at world (x, y, z): side a, a ribbon cross and a bow on top. */
function gift(k, x, y, z, a, col, rib = C.lime2) {
  const b = k.box(x - a / 2, y - a / 2, z, a, a, a * 0.8, tintM(col));
  k.flat(() => {
    k.fq(b.L, a * 0.4, 0, a * 0.6, a * 0.8, rib, { ns: true });
    k.fq(b.R, a * 0.4, 0, a * 0.6, a * 0.8, shd(rib, 0.3), { ns: true });
    k.wpoly([[x - a * 0.1, y - a / 2, z + a * 0.8], [x + a * 0.1, y - a / 2, z + a * 0.8], [x + a * 0.1, y + a / 2, z + a * 0.8], [x - a * 0.1, y + a / 2, z + a * 0.8]], lit(rib, 0.2), { ns: true });
  });
  const t = P(x, y, z + a * 0.8);
  bow(k, t[0], t[1], a * 0.28, rib);
  return b;
}
/** A capsule egg (a two-tone toy capsule) standing at (cx, cy): r = half-width. */
function capsule(k, cx, cy, r, top, bottom = "#fff6e6") {
  const h = r * 1.35;
  k.path(`M${r1(cx - r)} ${r1(cy)}Q${r1(cx - r)} ${r1(cy + h)} ${r1(cx)} ${r1(cy + h)}Q${r1(cx + r)} ${r1(cy + h)} ${r1(cx + r)} ${r1(cy)}Z`, bottom, { sw: 1.2 });
  k.path(`M${r1(cx - r)} ${r1(cy)}Q${r1(cx - r)} ${r1(cy - h)} ${r1(cx)} ${r1(cy - h)}Q${r1(cx + r)} ${r1(cy - h)} ${r1(cx + r)} ${r1(cy)}Z`, top, { sw: 1.2 });
  k.flat(() => {
    k.path(`M${r1(cx + r * 0.25)} ${r1(cy - h * 0.95)}Q${r1(cx + r)} ${r1(cy - h * 0.8)} ${r1(cx + r)} ${r1(cy)}L${r1(cx + r * 0.4)} ${r1(cy)}Z`, shd(top, 0.25), { ns: true });
    k.ell(cx - r * 0.45, cy - h * 0.5, r * 0.18, h * 0.22, "#ffffff", { ns: true, op: 0.7 });
    k.stroke([[cx - r, cy], [cx + r, cy]], INK, 1.2);
  });
}
/** A spring coil standing at (cx, cy) (screen), radius rx, height h, n turns. */
function coil(k, cx, cy, rx, h, n, col = STEEL.l) {
  const pts = [];
  const N = n * 14;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * n * TAU;
    pts.push([cx + rx * Math.cos(t), cy - (i / N) * h + rx * 0.38 * Math.sin(t)]);
  }
  k.line(pts, col, 2.2);
}
/** A price tag seen face-on hanging from (x, y), a $SEND coin printed on it. */
function priceTag(k, x, y, s, mark = C.lime2) {
  k.flat(() => k.stroke([[x, y], [x, y + s * 1.2]], "#f4e9d8", 0.9));
  const yy = y + s * 1.2;
  k.poly([[x, yy], [x + s, yy + s * 0.8], [x + s, yy + s * 2.6], [x - s, yy + s * 2.6], [x - s, yy + s * 0.8]], "#fff6e6", { sw: 1 });
  k.flat(() => {
    k.circ(x, yy + s * 0.6, s * 0.18, "#7a5a40", { ns: true });
    k.circ(x, yy + s * 1.65, s * 0.48, mark, { ns: true });
    k.circ(x, yy + s * 1.65, s * 0.48, "none", { sc: INK, sw: 0.7, nol: true });
  });
}

export const SENDLINGS = {
  sendling: {
    name: "The Hatchery",
    region: "sendlings",
    concept: "A giant Toy Box in bubblegum pink with a lime ribbon, its lid thrown open behind it: a Grape Fizz Sendling bounces out on a spring, a heart rising off it (a pat). In the side window wait the ten choices a box shows, ten little capsule eggs; sealed gift boxes are stacked by the side (more Toy Boxes, for SEND) and a stack of $SEND stands out front (Fuel).",
    size: [260, 340], plate: [92, 88], mass: [50, 44, 30], wall: TINT.bubble,
    css: `.act-sendling-pop{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-sendling-pop")}{animation:sendling-pop .8s cubic-bezier(.3,1.6,.5,1) infinite alternate}
@keyframes sendling-pop{from{transform:translateY(0) scale(1)}to{transform:translateY(-14px) scale(1.08)}}`,
    body(k) {
      const BOX = tintM(TINT.bubble);
      // the lid, thrown open: it stands up behind the box, with its own ribbon and a bow
      const lid = k.box(-28, -32, 28, 54, 5, 26, BOX);
      k.flat(() => {
        k.fq(lid.L, 24, 0, 30, 26, C.lime2, { ns: true });
        k.fstroke(lid.L, [[1, 24], [53, 24]], lit(TINT.bubble, 0.4), 1.4);
      });
      const bt = lid.T(27, 2.5);
      bow(k, bt[0], bt[1] - 1, 7, C.lime2);
      // the Toy Box, open at the top
      const b = k.box(-26, -26, 0, 50, 44, 28, BOX, { ct: DARK });
      k.flat(() => {
        // the inside walls, then the rim of the opening
        k.poly([b.T(1.5, 1.5), b.T(48.5, 1.5), [b.T(48.5, 1.5)[0], b.T(48.5, 1.5)[1] + 9], [b.T(1.5, 1.5)[0], b.T(1.5, 1.5)[1] + 9]], shd(TINT.bubble, 0.45), { ns: true });
        k.poly([b.T(1.5, 1.5), b.T(1.5, 42.5), [b.T(1.5, 42.5)[0], b.T(1.5, 42.5)[1] + 9], [b.T(1.5, 1.5)[0], b.T(1.5, 1.5)[1] + 9]], shd(TINT.bubble, 0.6), { ns: true });
        k.stroke([b.T(0, 0), b.T(50, 0), b.T(50, 44), b.T(0, 44), b.T(0, 0)], lit(TINT.bubble, 0.45), 1.8);
        // the ribbon: a band round the box (above the door) and one down the front
        k.fq(b.L, 0, 20, 50, 24, C.lime2, { ns: true });
        k.fq(b.R, 0, 20, 44, 24, shd(C.lime2, 0.3), { ns: true });
        k.fq(b.L, 22, 0, 28, 28, C.lime2, { ns: true });
        k.fstroke(b.L, [[22.5, 0], [22.5, 28]], lit(C.lime2, 0.5), 0.9);
      });
      // the door, in the lime frame of a place you can use
      k.farch(b.L, 4, 0, 14, 18, C.lime2);
      k.farch(b.L, 5.6, 0, 10.8, 15.6, "#3a2350", { ns: true });
      const dk = b.L(14, 7);
      k.flat(() => k.circ(dk[0], dk[1], 1, C.gold, { ns: true }));
      k.win(b.L, 34, 6, 10, 10, { round: true, glass: "#ffe9a8", frame: lit(TINT.bubble, 0.3), haloOp: 0.3, plain: true });
      // the side window: the ten choices a box shows, ten capsule eggs on two shelves
      k.fq(b.R, 4, 3, 40, 17.5, DARK, { sw: 1.3 });
      k.flat(() => {
        const cols = [TINT.grape, TINT.mint, TINT.sky, TINT.tang, TINT.soda, TINT.berry, TINT.bubble, C.lime2, "#f4f7ff", TINT.grape];
        for (let i = 0; i < 10; i++) {
          const row = Math.floor(i / 5), u = 8 + (i % 5) * 7, v = row ? 5 : 11.5;
          k.fstroke(b.R, [[u - 3, v - 1.2], [u + 3, v - 1.2]], shd(LAV, 0.2), 1);
          const c = b.R(u, v + 1.6);
          k.ell(c[0], c[1], 1.8, 2.3, cols[i], { sc: INK, sw: 0.6 });
        }
      });
      // the Sendling on its spring, bouncing out of the box (and popping higher on hover)
      const sp = P(-2, -6, 20);
      k.g("act-sendling-pop", () => {
        k.g("anim-bob", () => {
          coil(k, sp[0], sp[1], 5, 22, 4);
          sendling(k, sp[0], sp[1] - 34, 11, TINT.grape, { arms: true, wave: true });
        });
      });
      // a pat's heart rising off it, and sparkles
      k.g("anim-rise", () => heart(k, sp[0] + 18, sp[1] - 48, 4.4), { st: "animation-duration:3.2s" });
      k.spark(sp[0] - 20, sp[1] - 52, 3.6, "#fff8dc");
      k.spark(sp[0] + 22, sp[1] - 28, 2.8, "#fff8dc");
      // hover: a level-up star over it
      k.g("act-show", () => star(k, sp[0] - 15, sp[1] - 64, 6, C.gold));
      // more Toy Boxes, sealed, stacked by the side (bought with SEND)
      gift(k, 34, -22, 0, 13, TINT.sky);
      gift(k, 33, -22, 10.4, 9, TINT.tang, C.pink);
      // Fuel: a stack of $SEND out front
      k.coinStack(30, 26, 0, 4, 4.4);
    },
  },

  wardrobe: {
    name: "The Fitting Room",
    region: "sendlings",
    concept: "A giant mint wardrobe with a cream crown, one door swung wide on a rail of hanging outfits in the tint packs' colors, the other door a tall mirror, a drawer front of gold knobs, and a giant Grape Fizz top hat on its roof. Out front a gray Sendling dummy on a stand models a party hat, and a $SEND price tag swings from the crown.",
    size: [250, 370], plate: [90, 86], mass: [42, 30, 66], wall: TINT.mint,
    css: `.act-wardrobe-hat{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-wardrobe-hat")}{animation:wardrobe-hat .9s cubic-bezier(.3,1.6,.5,1) infinite alternate}
@keyframes wardrobe-hat{from{transform:translateY(0) rotate(0)}to{transform:translateY(-10px) rotate(-12deg)}}`,
    body(k) {
      const WARD = tintM(TINT.mint);
      k.box(-27, -25, 0, 48, 36, 4, INKW);
      const w = k.box(-24, -22, 4, 42, 30, 58, WARD);
      k.flat(() => {
        k.fq(w.L, 0, 0, 42, 2.5, shd(TINT.mint, 0.3), { ns: true });
        k.fq(w.R, 0, 0, 30, 2.5, shd(TINT.mint, 0.45), { ns: true });
      });
      // the closed door: a tall oval mirror in a gold frame
      k.fq(w.L, 22, 3, 40.5, 55, lit(TINT.mint, 0.12), { sw: 1.2 });
      k.fpoly(w.L, Array.from({ length: 20 }, (_, i) => [31.2 + 8.2 * Math.cos((i / 20) * TAU), 30 + 23 * Math.sin((i / 20) * TAU) * 0.62]), C.gold, { sw: 1.2 });
      k.fpoly(w.L, Array.from({ length: 20 }, (_, i) => [31.2 + 6.8 * Math.cos((i / 20) * TAU), 30 + 21 * Math.sin((i / 20) * TAU) * 0.62]), "#cfefff", { sw: 1 });
      k.flat(() => {
        k.fstroke(w.L, [[27.5, 22], [32.5, 38]], "#ffffff", 1.6, { op: 0.8 });
        k.fstroke(w.L, [[30, 20], [32, 25]], "#ffffff", 1, { op: 0.7 });
        const kn = w.L(23.6, 28);
        k.circ(kn[0], kn[1], 1.2, C.gold, { sc: INK, sw: 0.6 });
      });
      // the open half: the rail of outfits inside
      k.fq(w.L, 1.5, 3, 21, 55, DARK, { sw: 1.2 });
      k.flat(() => k.fstroke(w.L, [[2, 49], [20.5, 49]], C.gold, 1.6));
      const outfits = [[4.6, TINT.bubble, "dress"], [9.6, TINT.sky, "shirt"], [14.2, TINT.tang, "coat"], [18.4, TINT.grape, "shirt"]];
      outfits.forEach(([u, col, kind], i) => {
        k.g("anim-swing", () => {
          k.flat(() => k.fstroke(w.L, [[u, 49], [u, 46.5]], "#e8e8f0", 0.9));
          if (kind === "dress") k.fpoly(w.L, [[u - 1.6, 46.5], [u + 1.6, 46.5], [u + 3, 33], [u - 3, 33]], col, { sw: 1 });
          else if (kind === "coat") k.fpoly(w.L, [[u - 2.4, 46.5], [u + 2.4, 46.5], [u + 2.2, 31], [u - 2.2, 31]], col, { sw: 1 });
          else k.fpoly(w.L, [[u - 3, 46.5], [u + 3, 46.5], [u + 2.2, 37], [u - 2.2, 37]], col, { sw: 1 });
        }, { st: `animation-delay:-${(i * 0.6).toFixed(1)}s;animation-duration:3.4s` });
      });
      // the door swung wide on its left hinge: it stands out from the front, a long mirror on its inside
      const dr = k.box(-24, 8, 6, 2, 16, 55, WARD);
      k.flat(() => {
        k.fq(dr.R, 2.2, 6, 13.8, 49, "#cfefff", { ns: true });
        k.fstroke(dr.R, [[4, 18], [8, 40]], "#ffffff", 1.4, { op: 0.8 });
        k.fstroke(dr.R, [[1.5, 4], [14.5, 4]], C.gold, 1.2);
      });
      // drawers on the side, with gold knobs
      k.flat(() => {
        for (const v of [6, 16, 26]) {
          k.fq(w.R, 2.5, v, 27.5, v + 8, lit(TINT.mint, 0.1), { ns: true });
          k.fstroke(w.R, [[2.5, v], [27.5, v], [27.5, v + 8], [2.5, v + 8], [2.5, v]], shd(TINT.mint, 0.5), 1);
          const kn = w.R(15, v + 4);
          k.circ(kn[0], kn[1], 1.3, C.gold, { sc: INK, sw: 0.6 });
        }
      });
      // the crown: a cream cornice
      k.box(-26, -24, 62, 46, 34, 5, CREAM, { rim: true });
      // the hat: a giant Grape Fizz top hat with a lime band
      const HAT = tintM(TINT.grape);
      const hb = P(-3, -7, 67);
      k.g("act-wardrobe-hat", () => {
        k.ell(hb[0], hb[1], 26, 12, HAT.r, { sw: 1.6 });
        k.flat(() => k.ell(hb[0] - 2, hb[1] - 1, 21, 9, HAT.l, { ns: true }));
        const c = k.cyl(-3, -7, 67, 11.5, 26, HAT, { bands: [0.16], bandColor: C.lime2, bandW: 5, cap: HAT.t });
        k.flat(() => k.circ(c.top[0] - 6, c.base[1] - 6, 2.4, C.gold, { ns: true }));
      });
      k.spark(hb[0] + 20, hb[1] - 40, 3.4, "#fff8dc");
      // a $SEND price tag swinging from the crown's front corner
      const tg = P(20, 10, 62);
      k.g("anim-swing", () => priceTag(k, tg[0], tg[1], 4.2), { st: "animation-duration:3.2s" });
      // the dummy out front: a grey Sendling on a stand, modelling a party hat
      const dm = P(32, 24, 0);
      k.line([dm, [dm[0], dm[1] - 12]], INKW.l, 2.2);
      k.ell(dm[0], dm[1], 7, 3.2, INKW.r, { sw: 1.1 });
      sendling(k, dm[0], dm[1] - 22, 8, "#c9c3d8");
      k.g("anim-float", () => {
        k.poly([[dm[0] - 4.5, dm[1] - 31], [dm[0] + 4.5, dm[1] - 31], [dm[0] + 1, dm[1] - 45]], C.pink, { sw: 1.2 });
        k.flat(() => k.stroke([[dm[0] - 3, dm[1] - 35], [dm[0] + 3, dm[1] - 35]], C.gold, 1.2));
        k.circ(dm[0] + 1, dm[1] - 46, 2.2, C.lime2, { sw: 1 });
      });
    },
  },

  workshop: {
    name: "Toy Workshop",
    region: "sendlings",
    concept: "A sky-blue toy factory under a tangerine sawtooth roof with lit glazing, a chimney puffing, and a giant spring (a Spring Core) on its roof holding up a pink Capsule Egg. A lavender recycling bin takes old toys in at the side, and out front a workbench where a hammer builds a new Sendling-sized toy.",
    size: [270, 340], plate: [94, 88], mass: [52, 40, 40], wall: TINT.sky,
    css: `.act-workshop-egg{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-workshop-egg")}{animation:workshop-egg .7s cubic-bezier(.3,1.6,.5,1) infinite alternate}
@keyframes workshop-egg{from{transform:translateY(0)}to{transform:translateY(-12px)}}`,
    body(k) {
      const WALL = tintM(TINT.sky), ROOF = tintM(TINT.tang);
      // the chimney (behind), puffing
      k.box(-28, -22, 0, 7, 7, 48, mat("#b8604e", 0.24, 0.34));
      const ch = P(-24.5, -18.5, 48);
      k.smoke(ch[0], ch[1] - 4, { color: "#efe6ff" });
      const b = k.box(-30, -24, 0, 52, 40, 26, WALL);
      k.flat(() => {
        k.fq(b.L, 0, 0, 52, 3, CREAM.r, { ns: true });
        k.fq(b.R, 0, 0, 40, 3, shd(CREAM.r, 0.15), { ns: true });
        k.fstroke(b.L, [[0, 24], [52, 24]], CREAM.l, 2);
        k.fstroke(b.R, [[0, 24], [40, 24]], CREAM.r, 2);
      });
      // the sawtooth roof: three teeth, their glazing facing east and lit
      const T = 52 / 3, prof = [[-30, 26], [-30, 27.5]];
      for (let i = 1; i <= 3; i++) prof.push([-30 + T * i, 37], [-30 + T * i, i < 3 ? 27.5 : 26]);
      k.prismY(prof, -24, 16, ROOF);
      k.flat(() => {
        for (let i = 1; i <= 3; i++) {
          const x = -30 + T * i, z0 = 27.5, z1 = 37;
          const q = [P(x, -22, z0 + 0.5), P(x, 14, z0 + 0.5), P(x, 14, z1 - 0.8), P(x, -22, z1 - 0.8)];
          k.poly(q, "#ffe9a8", { ns: true, op: 0.95, cls: i === 3 ? "lit" : "" });
          for (let j = 1; j < 4; j++) k.stroke([P(x, -22 + j * 9, z0 + 0.5), P(x, -22 + j * 9, z1 - 0.8)], INK, 0.9);
        }
      });
      // the door and windows
      k.farch(b.L, 6, 0, 14, 19, C.lime2);
      k.farch(b.L, 7.6, 0, 10.8, 16.6, "#20304a", { ns: true });
      k.win(b.L, 27, 8, 9, 9, { glass: "#ffe9a8", frame: CREAM.l, haloOp: 0.3 });
      k.win(b.L, 40, 8, 9, 9, { glass: "#ffe9a8", frame: CREAM.l, haloOp: 0.3 });
      k.win(b.R, 6, 8, 10, 9, { glass: "#ffe9a8", frame: CREAM.r, haloOp: 0.25 });
      // the Spring Core on the roof, holding up a Capsule Egg (it pops on hover)
      const sb = P(-6, -4, 37);
      k.ell(sb[0], sb[1], 9, 4, STEEL.r, { sw: 1.3 });
      coil(k, sb[0], sb[1] - 1, 7, 30, 5, "#dfe6f2");
      k.ell(sb[0], sb[1] - 32, 9, 4, STEEL.l, { sw: 1.3 });
      k.g("act-workshop-egg", () => {
        k.g("anim-tip", () => capsule(k, sb[0], sb[1] - 44, 11, TINT.bubble), { st: "animation-duration:4.4s" });
      });
      k.spark(sb[0] + 18, sb[1] - 58, 3.4, "#fff8dc");
      // the recycling bin at the side: an old toy rolls down its chute into the wall
      const bin = k.box(26, -16, 0, 12, 12, 14, tintM(LAV));
      k.flat(() => {
        const c = bin.R(6, 7);
        // the three chasing arrows of recycling, as a ring of chevrons
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + (i * TAU) / 3, a2 = a + 1.4;
          k.stroke([[c[0] + 3.4 * Math.cos(a), c[1] + 3.4 * Math.sin(a)], [c[0] + 3.4 * Math.cos(a2), c[1] + 3.4 * Math.sin(a2)]], "#ffffff", 1.4);
        }
      });
      const ct = bin.T(6, 6);
      k.line([[ct[0], ct[1] - 2], [ct[0] - 12, ct[1] - 14]], STEEL.l, 3.4);
      k.g("anim-roll", () => k.circ(ct[0] + 2, ct[1] - 9, 3, TINT.soda, { sw: 1 }), { st: "--rx:-12px;--ry:-8px;animation-duration:2.8s" });
      // the workbench out front: a hammer builds a new toy
      const tb = k.box(4, 20, 0, 22, 10, 8, WOOD);
      k.flat(() => k.fq(tb.L, 2, 0, 20, 6.5, shd(C.woodL, 0.4), { ns: true, op: 0.6 }));
      const tp = tb.T(8, 5);
      sendling(k, tp[0], tp[1] - 7, 5, "#e8e4f0");
      const hm = tb.T(17, 4);
      k.g("anim-hammer", () => {
        k.pivot(hm[0] + 6, hm[1] - 2, 10);
        k.line([[hm[0] + 6, hm[1] - 2], [hm[0] - 2, hm[1] - 12]], C.woodL, 2);
        k.poly([[hm[0] - 6, hm[1] - 14], [hm[0], hm[1] - 15.5], [hm[0] + 1, hm[1] - 11], [hm[0] - 5, hm[1] - 9.5]], STEEL.l, { sw: 1 });
      });
      k.g("act-show", () => {
        for (const [dx, dy, c] of [[-4, -20, C.gold], [4, -24, C.lime2], [10, -18, "#fff8dc"]]) k.spark(tp[0] + dx, tp[1] + dy, 3, c, { cls: "" });
      });
    },
  },

  prizeDraw: {
    name: "Prize Booth",
    region: "sendlings",
    concept: "A fairground booth: a cream counter with bubblegum stripes under a pink hipped canopy with a scalloped valance, and on its roof a giant hexagonal raffle drum full of pink tickets turning on a gold stand. Gift-box prizes and a $SEND stack sit on the counter, and a ticket floats up to the drum.",
    size: [260, 330], plate: [92, 88], mass: [46, 34, 40], wall: "#fff3dc",
    body(k) {
      // the back wall with a prize shelf
      const back = k.box(-24, -22, 0, 44, 5, 30, tintM(TINT.berry));
      k.flat(() => k.fstroke(back.L, [[2, 15], [42, 15]], C.gold, 1.8));
      // the counter, in candy stripes
      const c = k.box(-24, -6, 0, 44, 22, 15, CREAM);
      k.flat(() => {
        for (let u = 2; u < 44; u += 6) k.fq(c.L, u, 0, u + 3, 15, TINT.bubble, { ns: true });
        for (let u = 2; u < 22; u += 6) k.fq(c.R, u, 0, u + 3, 15, shd(TINT.bubble, 0.25), { ns: true });
        k.fstroke(c.L, [[0, 13.5], [44, 13.5]], C.gold, 1.6);
      });
      // corner posts and the canopy
      for (const [x, y] of [[-23, -21], [19, -21], [-23, 15], [19, 15]]) k.line([P(x, y, 15), P(x, y, 34)], INKW.l, 2.2);
      k.hip(-26, -24, 34, 48, 42, 12, tintM(TINT.bubble), { ov: 3 });
      // the valance: scallops along the canopy's front edges
      k.flat(() => {
        const e0 = P(-29, 21, 33.4), e1 = P(25, 21, 33.4), e2 = P(25, -27, 33.4);
        for (const [a, bb, n] of [[e0, e1, 7], [e1, e2, 6]]) {
          for (let i = 0; i < n; i++) {
            const p0 = [a[0] + ((bb[0] - a[0]) * i) / n, a[1] + ((bb[1] - a[1]) * i) / n], p1 = [a[0] + ((bb[0] - a[0]) * (i + 1)) / n, a[1] + ((bb[1] - a[1]) * (i + 1)) / n];
            k.path(`M${r1(p0[0])} ${r1(p0[1])}Q${r1((p0[0] + p1[0]) / 2)} ${r1((p0[1] + p1[1]) / 2 + 6)} ${r1(p1[0])} ${r1(p1[1])}Z`, i % 2 ? "#fff3dc" : TINT.bubble, { sc: INK, sw: 1 });
          }
        }
      });
      // the raffle drum on the roof: a hexagonal cage of tickets on a gold stand, turning
      const dc = P(-2, -2, 46), R = 22;
      const top = P(-2, -2, 44.5);
      k.line([[top[0] - 14, top[1] + 4], [dc[0], dc[1] - 4 - 0]], C.gold, 3);
      k.line([[top[0] + 14, top[1] + 4], [dc[0], dc[1] - 4]], C.gold, 3);
      const cy = dc[1] - 22;
      k.g("anim-spin act-spin", () => {
        k.pivot(dc[0], cy, R + 2);
        const hex = Array.from({ length: 6 }, (_, i) => [dc[0] + R * Math.cos((i * TAU) / 6), cy + R * Math.sin((i * TAU) / 6)]);
        k.poly(hex, "#3a2350", { sw: 1.6, op: 0.92 });
        k.flat(() => {
          for (let i = 0; i < 6; i++) k.stroke([[dc[0], cy], hex[i]], C.gold, 1.4);
          const tk = [[-8, 5, TINT.bubble, 20], [3, 9, "#fff6e6", -15], [9, -3, TINT.bubble, 40], [-4, -8, C.lime2, -30], [-11, -2, "#fff6e6", 70], [5, 1, C.gold, 10]];
          for (const [dx, dy, col, deg] of tk) {
            const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), Q = (x, y) => [dc[0] + dx + x * ca - y * sa, cy + dy + x * sa + y * ca];
            k.poly([Q(-3.6, -2), Q(3.6, -2), Q(3.6, 2), Q(-3.6, 2)], col, { sc: INK, sw: 0.6 });
          }
        });
        k.path(`M${hex.map((p) => r1(p[0]) + " " + r1(p[1])).join("L")}Z`, "none", { sc: TINT.bubble, sw: 3.2 });
        k.circ(dc[0], cy, 3.2, C.gold, { sw: 1 });
      });
      k.line([[dc[0] + 4, cy], [dc[0] + 30, cy + 4]], STEEL.l, 2);
      k.circ(dc[0] + 31, cy + 4.4, 2.4, C.red, { sw: 1 });
      // the prizes on the counter: gift boxes and a $SEND stack
      gift(k, -14, 6, 15, 9, TINT.grape, C.lime2);
      gift(k, -4, 8, 15, 7, TINT.mint, C.pink);
      k.coinStack(10, 6, 15, 4, 3.8);
      // a ticket floating up to the drum (tickets are earned, never sold)
      const tf = P(16, 14, 22);
      k.g("anim-rise", () => {
        k.poly([[tf[0] - 5, tf[1] - 3], [tf[0] + 5, tf[1] - 1], [tf[0] + 5, tf[1] + 3], [tf[0] - 5, tf[1] + 1]], TINT.bubble, { sw: 1 });
        k.flat(() => k.stroke([[tf[0] - 1, tf[1] - 2], [tf[0] - 1, tf[1] + 2]], "#fff6e6", 0.9, { dash: "1 1" }));
      }, { st: "animation-duration:3.4s" });
      // hover: confetti over the drum
      k.g("act-show", () => {
        for (const [dx, dy, col] of [[-26, -58, C.lime2], [-10, -66, C.pink], [12, -62, CYAN], [26, -52, C.gold], [0, -74, C.lime2]]) {
          k.flat(() => k.poly([[dc[0] + dx - 2, dc[1] + dy], [dc[0] + dx + 2, dc[1] + dy - 1.4], [dc[0] + dx + 2.6, dc[1] + dy + 1.6], [dc[0] + dx - 1.4, dc[1] + dy + 3]], col, { ns: true }));
        }
      });
    },
  },

  rally: {
    name: "Rally Stadium",
    region: "sendlings",
    concept: "A round toy race track in lavender with white lanes and a green infield, three little Sendlings racing round it, two grandstands of fans in an L behind it, and high over the back corner a scoreboard of three beating bars (Shine in gold, Friendship in pink, XP in lime) under a star, a heart and a star. A three-step podium stands at the front corner with the winner on top, a $SEND stack for the pot, and a chequered flag waves by the start.",
    size: [290, 320], plate: [100, 92], mass: [70, 64, 26], wall: LAV,
    css: `.anim-rally-run{animation:rally-run 1.1s cubic-bezier(.3,0,.4,1) infinite}
@keyframes rally-run{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}`,
    body(k) {
      // two grandstands in an L behind the track, stepped, full of fans in the tint packs' colours
      const ST = tintM(TINT.berry);
      const fans = [TINT.bubble, TINT.mint, TINT.sky, TINT.tang, C.lime2];
      k.prismY([[-48, 0], [-48, 20], [-44, 20], [-44, 14], [-40, 14], [-40, 8], [-36, 8], [-36, 0]], -44, 14, ST);
      k.prismX([[-46, 0], [-46, 20], [-42, 20], [-42, 14], [-38, 14], [-38, 8], [-34, 8], [-34, 0]], -36, 40, ST);
      k.flat(() => {
        for (const [x, z] of [[-36, 8], [-40, 14], [-44, 20]]) k.stroke([P(x, -40, z), P(x, 14, z)], C.lime2, 1.3, { op: 0.9 });
        for (const [y, z] of [[-34, 8], [-38, 14], [-42, 20]]) k.stroke([P(-36, y, z), P(40, y, z)], C.lime2, 1.3, { op: 0.9 });
        let i = 0;
        for (const [x, z] of [[-37.5, 8], [-41.5, 14], [-45.5, 20]]) for (let y = -32; y <= 10; y += 7) { const p = P(x, y + (z % 7), z); k.circ(p[0], p[1] - 2.6, 2.1, fans[i++ % 5], { sc: INK, sw: 0.7 }); }
        for (const [y, z] of [[-35.5, 8], [-39.5, 14], [-43.5, 20]]) for (let x = -30; x <= 36; x += 7) { const p = P(x + (z % 5), y, z); k.circ(p[0], p[1] - 2.6, 2.1, fans[i++ % 5], { sc: INK, sw: 0.7 }); }
      });
      // the scoreboard high over the back corner: three bars that beat, under a star, a heart and a star
      for (const x of [-30, 10]) k.line([P(x, -46, 0), P(x, -46, 30)], INKW.l, 2.8);
      const brd = k.box(-34, -48, 28, 48, 3, 26, INKW);
      k.flat(() => k.fq(brd.L, 2, 2, 46, 24, "#141026", { ns: true }));
      [[9, C.gold, 0.9], [24, C.pink, 0.66], [39, C.lime2, 0.78]].forEach(([u, col, f], i) => {
        k.g("anim-beat", () => k.fq(brd.L, u - 4, 3.5, u + 4, 3.5 + 15 * f, col, { ns: true, nol: true }), { st: `animation-delay:-${(i * 0.45).toFixed(2)}s` });
      });
      k.flat(() => {
        const s1 = brd.L(9, 22.5), s2 = brd.L(24, 22.5), s3 = brd.L(39, 22.5);
        star(k, s1[0], s1[1], 3, C.gold, { nol: true });
        heart(k, s2[0], s2[1], 2.6, C.pink, { nol: true });
        star(k, s3[0], s3[1], 3, C.lime2, { nol: true });
      });
      // the track: a round slab with two lanes, the start line and the green infield
      const TX = -2, TY = 0;
      k.slab(TX, TY, 0, 30, 4, tintM("#7d6fae"), { top: lit(LAV, 0.25) });
      const [tx, ty] = P(TX, TY, 4);
      k.flat(() => {
        for (const r of [26.5, 22]) k.ell(tx, ty, r * 1.414, r * 0.707, "none", { sc: "#ffffff", sw: 1, op: 0.85, nol: true });
        k.ell(tx, ty, 17.5 * 1.414, 17.5 * 0.707, "#79b33e", { sc: INK, sw: 1.2 });
        k.ell(tx - 6, ty - 2, 8, 3, "#9fd44a", { ns: true, op: 0.6 });
        k.stroke([P(TX, TY + 18, 4), P(TX, TY + 30, 4)], "#ffffff", 2.4, { dash: "1.6 1.6" });
      });
      // three Sendlings racing round it
      [[0.62, TINT.bubble], [0.92, TINT.mint], [0.22, TINT.tang]].forEach(([t, col], i) => {
        const a = Math.PI * t, x = tx + 24.2 * 1.414 * Math.cos(a), y = ty + 24.2 * 0.707 * Math.sin(a);
        k.g("anim-rally-run", () => sendling(k, x, y - 7, 5.6, col), { st: `animation-delay:-${(i * 0.37).toFixed(2)}s` });
      });
      // the podium at the front corner: the winner on top (it hops on hover), the pot beside it
      const PD = tintM(TINT.grape);
      k.box(40, 16, 0, 8, 8, 7, PD);
      k.box(32, 24, 0, 8, 8, 12, GOLD);
      k.box(24, 32, 0, 8, 8, 4, PD);
      const w0 = P(36, 28, 12);
      k.g("act-hop", () => sendling(k, w0[0], w0[1] - 9, 6.4, TINT.sky, { arms: true, wave: true }));
      k.coinStack(44, 38, 0, 3, 4);
      // the chequered flag by the start
      const fp = P(28, 4, 0), ft = [fp[0], fp[1] - 52];
      k.line([fp, ft], INKW.l, 2.2);
      k.g("anim-flag", () => {
        k.poly([[ft[0], ft[1] + 1], [ft[0] + 18, ft[1] + 2], [ft[0] + 18, ft[1] + 13], [ft[0], ft[1] + 12]], "#ffffff", { sw: 1.2 });
        k.flat(() => {
          for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) if ((r + c) % 2) k.poly([[ft[0] + c * 4.5, ft[1] + 1 + r * 3.7 + c * 0.25], [ft[0] + (c + 1) * 4.5, ft[1] + 1 + r * 3.7 + (c + 1) * 0.25], [ft[0] + (c + 1) * 4.5, ft[1] + 1 + (r + 1) * 3.7 + (c + 1) * 0.25], [ft[0] + c * 4.5, ft[1] + 1 + (r + 1) * 3.7 + c * 0.25]], INK, { ns: true });
        });
      }, { st: "transform-origin:0% 50%" });
      k.circ(ft[0], ft[1] - 1, 2.4, C.gold);
      // hover: confetti over the podium
      k.g("act-show", () => {
        for (const [dx, dy, col] of [[-12, -34, C.lime2], [0, -42, C.pink], [12, -36, CYAN], [6, -50, C.gold]]) {
          k.flat(() => k.poly([[w0[0] + dx - 2, w0[1] + dy], [w0[0] + dx + 2, w0[1] + dy - 1.4], [w0[0] + dx + 2.6, w0[1] + dy + 1.6], [w0[0] + dx - 1.4, w0[1] + dy + 3]], col, { ns: true }));
        }
      });
    },
  },

  rental: {
    name: "Buddy Board",
    region: "sendlings",
    concept: "A cream rental office under a lavender gable, fronted by a giant cork notice board on two posts, taller than the roof: pinned listing cards, each with a little Sendling, a period and a price. On the roof turns a pie sign of the Fuel split (lister, renter, partner), a key hangs by the door, and two Sendlings out front wave each other over, one off for a borrow.",
    size: [270, 350], plate: [92, 88], mass: [46, 38, 34], wall: "#fff3dc",
    css: `.act-rental-go{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-rental-go")}{animation:rental-go 1s cubic-bezier(.3,0,.4,1) infinite}
@keyframes rental-go{0%,100%{transform:translate(0,0)}50%{transform:translate(-9px,-7px)}}`,
    body(k) {
      const ROOF = tintM(LAV);
      // the office
      const b = k.box(-24, -22, 0, 40, 34, 22, CREAM);
      k.gableX(-24, -22, 22, 40, 34, 13, ROOF, CREAM, { ov: 3 });
      k.flat(() => k.fq(b.L, 0, 0, 40, 2.5, CREAM.r, { ns: true }));
      k.farch(b.L, 4, 0, 13, 17, C.lime2);
      k.farch(b.L, 5.5, 0, 10, 14.6, "#3a2350", { ns: true });
      k.win(b.R, 6, 7, 9, 8, { glass: "#ffe9a8", frame: CREAM.r, haloOp: 0.25 });
      k.win(b.R, 20, 7, 9, 8, { glass: "#ffe9a8", frame: CREAM.r, haloOp: 0.25 });
      // a key on a hook by the door
      const kh = b.L(20, 13);
      k.g("anim-swing", () => {
        k.flat(() => k.stroke([[kh[0], kh[1]], [kh[0], kh[1] + 3]], C.gold, 1));
        k.circ(kh[0], kh[1] + 5, 2, C.gold, { sw: 0.9 });
        k.line([[kh[0], kh[1] + 7], [kh[0], kh[1] + 12], [kh[0] + 2, kh[1] + 12]], C.gold, 1.2);
      }, { st: "animation-duration:3s" });
      // the pie sign of the Fuel split, on a post on the roof
      const ps = P(-4, -5, 35);
      k.line([ps, [ps[0], ps[1] - 12]], INKW.l, 2);
      const pc = [ps[0], ps[1] - 22], pr = 10;
      k.circ(pc[0], pc[1], pr + 1.6, INKW.l, { sw: 1.3 });
      k.flat(() => {
        const slice = (a0, a1, col) => k.path(`M${r1(pc[0])} ${r1(pc[1])}L${r1(pc[0] + pr * Math.cos(a0))} ${r1(pc[1] + pr * Math.sin(a0))}A${pr} ${pr} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${r1(pc[0] + pr * Math.cos(a1))} ${r1(pc[1] + pr * Math.sin(a1))}Z`, col, { sc: INK, sw: 0.8 });
        slice(-Math.PI / 2, Math.PI / 2, C.gold);
        slice(Math.PI / 2, Math.PI * 1.3, C.lime2);
        slice(Math.PI * 1.3, Math.PI * 1.5, C.pink);
      });
      // the notice board: cork on two posts, taller than the roof, its cards pinned up
      const bx0 = 2, by0 = 20;
      for (const x of [bx0 + 3, bx0 + 37]) k.line([P(x, by0 + 1.5, 0), P(x, by0 + 1.5, 14)], WOOD.r, 3);
      const bd = k.box(bx0, by0, 12, 40, 3, 40, CORK);
      k.box(bx0 - 1.5, by0 - 1, 52, 43, 5, 3, tintM(LAV));
      k.flat(() => {
        k.fstroke(bd.L, [[0, 0.8], [40, 0.8], [40, 39.2], [0, 39.2], [0, 0.8]], WOOD.l, 2.2);
        for (let i = 0; i < 12; i++) {
          const p = bd.L(3 + ((i * 11) % 36), 3 + ((i * 7) % 34));
          k.circ(p[0], p[1], 0.7, shd(C.woodL, 0.5), { ns: true });
        }
      });
      const cards = [[3, 25, TINT.bubble, C.gold], [15.5, 26, TINT.mint, C.lime2], [28, 24.5, TINT.sky, C.pink], [4, 9.5, TINT.tang, C.lime2], [16.5, 10, TINT.grape, C.gold], [28.5, 11, TINT.soda, C.pink]];
      cards.forEach(([u, v, col, pin], i) => {
        const draw = () => {
          k.fq(bd.L, u, v, u + 9.5, v + 12.5, "#fff6e6", { sw: 1 });
          const f = bd.L(u + 4.75, v + 7.4);
          sendling(k, f[0], f[1], 3, col, { sw: 0.8 });
          k.flat(() => {
            k.fstroke(bd.L, [[u + 1.5, v + 2.4], [u + 7.5, v + 2.4]], INK, 0.8, { op: 0.6 });
            const c = bd.L(u + 7.6, v + 1.6);
            k.circ(c[0], c[1], 1.2, C.lime2, { ns: true });
          });
          const pn = bd.L(u + 4.75, v + 11.8);
          k.circ(pn[0], pn[1], 1.4, pin, { sc: INK, sw: 0.6 });
        };
        if (i === 2) k.g("anim-swing", draw, { st: "animation-duration:3.6s" });
        else if (i === 4) k.g("act-pop", draw);
        else if (i === 5) k.g("anim-swing", draw, { st: "animation-duration:4.2s;animation-delay:-1.3s" });
        else draw();
      });
      // two Sendlings out front: one waves the other over for a borrow (it walks over on hover)
      const s1 = P(-8, 34, 0), s2 = P(10, 40, 0);
      sendling(k, s1[0], s1[1] - 10, 7, TINT.bubble, { arms: true, wave: true });
      k.g("act-rental-go", () => k.g("anim-hop", () => sendling(k, s2[0], s2[1] - 10, 7, TINT.mint), { st: "animation-duration:2.4s" }));
    },
  },

  pocket: {
    name: "The Pocket",
    region: "sendlings",
    concept: "A small cream stall under a Grape Fizz gable, behind a big ink toy chest banded in gold with a gold lock plate: ERC-20s (a $SEND coin, a gold coin, a mint gem) drop in through its lid, and a Sky High Sendling stands by it, the chest's holder. The tokens sit in the chest, never in the stall: the pocket contract beside the diamond.",
    size: [240, 300], plate: [88, 80], mass: [38, 32, 30], wall: "#fff3dc",
    css: `.anim-pocket-coins{animation:pocket-coins 2.4s ease-in-out infinite}
@keyframes pocket-coins{0%,100%{transform:translate(0,-12px);opacity:1}55%{transform:translate(0,8px);opacity:1}70%,85%{transform:translate(0,8px);opacity:0}}
.act-pocket-lid{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-pocket-lid")}{animation:pocket-lid 1.3s ease-in-out infinite alternate}
@keyframes pocket-lid{0%,15%{transform:translate(0,0)}100%{transform:translate(-6px,-10px)}}
@media (prefers-reduced-motion:reduce){.anim-pocket-coins{animation:none}}`,
    body(k) {
      // the stall
      const st = k.box(-18, -20, 0, 30, 18, 16, CREAM);
      k.gableY(-18, -20, 16, 30, 18, 9, tintM(TINT.grape), CREAM, { ov: 3, rows: [0.5] });
      k.win(st.L, 9, 6, 12, 7, { glass: "#ffe9a8", frame: CREAM.r, haloOp: 0.25 });
      // the chest: ink, banded in gold, a gold lock plate
      const chest = k.box(-6, 2, 0, 26, 16, 13, INKW);
      k.flat(() => {
        k.fstroke(chest.L, [[1.6, 8.2], [24.4, 8.2]], C.gold, 2);
        k.fq(chest.L, 10, 2.4, 16, 6.6, C.gold, { ns: true });
        k.fstroke(chest.R, [[1, 8.2], [15, 8.2]], C.gold, 2);
      });
      k.g("act-pocket-lid", () => k.box(-7, 1, 13, 28, 18, 2.6, INKW));
      // ERC-20s dropping in through the lid
      const a = P(7, 10, 17);
      k.g("anim-pocket-coins", () => {
        k.sendCoin(a[0] - 8, a[1] - 4, 3.6);
        k.cyl(13, 11, 16, 2.2, 1.2, GOLD);
        k.cyl(1, 12, 16.5, 2, 1.2, tintM(TINT.mint));
      });
      // its holder: a Sendling by the chest
      const sp = P(26, 18, 0);
      k.g("anim-hop", () => sendling(k, sp[0], sp[1] - 10, 7, TINT.sky, { arms: true }), { st: "animation-duration:2.6s" });
    },
  },

  loom: {
    name: "The Loom",
    region: "sendlings",
    concept: "The owner's desk for the wardrobe's catalog: a cream weaving shed under a Tangerine gable with a toy loom frame out front, a mint felt warp strung on it. A shuttle runs the beam, and a finished wearable (a gold top hat) lifts off the frame. Its card of sixteen slots hangs on the shed, two of them ticked together: a kind that fills both hands.",
    size: [240, 300], plate: [90, 80], mass: [40, 34, 34], wall: "#fff3dc",
    css: `.anim-loom-shuttle{animation:loom-shuttle 2s ease-in-out infinite}
@keyframes loom-shuttle{0%,100%{transform:translate(-11px,0)}50%{transform:translate(11px,0)}}
.act-loom-made{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-loom-made")}{animation:loom-made 1.5s cubic-bezier(.3,0,.3,1) infinite alternate}
@keyframes loom-made{0%,18%{transform:translate(0,0)}100%{transform:translate(0,-12px)}}
@media (prefers-reduced-motion:reduce){.anim-loom-shuttle{animation:none}}`,
    body(k) {
      // the shed
      const sh = k.box(-20, -20, 0, 36, 22, 15, CREAM);
      k.gableY(-20, -20, 15, 36, 22, 10, tintM(TINT.tang), CREAM, { ov: 3, rows: [0.5] });
      // the card of sixteen slots on its wall: ten named, six spare, the two hands ticked together
      k.flat(() => {
        k.fq(sh.L, 4, 4, 32, 12, "#fff6e6", { sw: 0.9 });
        for (let i = 0; i < 16; i++) {
          const u = 5.4 + (i % 8) * 3.3, v = i < 8 ? 9.4 : 5.6;
          const on = i === 4 || i === 5;
          k.fq(sh.L, u, v, u + 2.3, v + 2.4, on ? C.lime2 : i < 10 ? TINT.grape : "#d9cfee", { sw: 0.5 });
        }
      });
      // the loom frame out front: two posts, a mint beam, a felt warp
      k.box(-10, 10, 0, 2.4, 2.4, 18, WOOD);
      k.box(8, 10, 0, 2.4, 2.4, 18, WOOD);
      k.box(-12, 9.2, 16, 22, 3.4, 2.2, tintM(TINT.mint));
      k.flat(() => {
        for (let i = 0; i < 6; i++) {
          const x = -7.6 + i * 3;
          k.line([P(x, 11.2, 2), P(x, 11.2, 16)], i % 2 ? C.pink : C.lime2, 0.9);
        }
      });
      k.g("anim-loom-shuttle", () => k.box(-4, 10.2, 7, 6.5, 2, 2.2, tintM(TINT.soda)));
      // the finished wearable lifts off the frame: a gold top hat
      const hp = P(-1, 11, 19);
      k.g("act-loom-made", () => {
        k.ell(hp[0], hp[1], 6, 2.2, C.gold, { sw: 1 });
        k.poly([[hp[0] - 3.6, hp[1]], [hp[0] - 3.2, hp[1] - 7], [hp[0] + 3.2, hp[1] - 7], [hp[0] + 3.6, hp[1]]], C.gold, { sw: 1 });
        k.flat(() => k.poly([[hp[0] - 3.5, hp[1] - 1.6], [hp[0] + 3.5, hp[1] - 1.6], [hp[0] + 3.4, hp[1] - 3], [hp[0] - 3.4, hp[1] - 3]], TINT.grape, { ns: true }));
      });
    },
  },

  daycare: {
    name: "Sendling Day Care",
    region: "sendlings",
    concept: "A cream nursery under a Bubblegum Pop gable with a round clock on it (the stay's paid time, its hand going round on hover), warm windows, and out front a gold-railed cot where a Strawberry Milk Sendling naps under its blanket while hearts and Zs drift up: it is patted every 12 hours while you're away.",
    size: [240, 300], plate: [90, 80], mass: [40, 34, 34], wall: "#fff3dc",
    css: `.anim-daycare-zz{animation:daycare-zz 3s ease-in-out infinite}
@keyframes daycare-zz{0%{transform:translate(0,4px);opacity:0}25%{opacity:1}100%{transform:translate(5px,-14px);opacity:0}}
.act-daycare-hand{transform-box:fill-box;transform-origin:0% 100%}
${hot(".act-daycare-hand")}{animation:daycare-hand 2s linear infinite}
@keyframes daycare-hand{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.anim-daycare-zz{animation:none}}`,
    body(k) {
      // the nursery
      const nu = k.box(-20, -20, 0, 34, 22, 15, CREAM);
      k.gableY(-20, -20, 15, 34, 22, 10, tintM(TINT.bubble), CREAM, { ov: 3, rows: [0.5] });
      k.win(nu.L, 5, 5, 11, 7, { glass: "#ffe9a8", frame: CREAM.r, haloOp: 0.3 });
      k.win(nu.L, 20, 5, 11, 7, { glass: "#ffe9a8", frame: CREAM.r, haloOp: 0.3 });
      // the clock of the paid time, on the gable
      const c = P(-3, -9, 22);
      k.circ(c[0], c[1], 6.2, "#fff6e6", { sw: 1.1 });
      k.flat(() => {
        for (let i = 0; i < 12; i++) {
          const a = (i * TAU) / 12;
          k.circ(c[0] + Math.cos(a) * 4.7, c[1] + Math.sin(a) * 4.7, i % 3 ? 0.35 : 0.6, INK, { ns: true });
        }
        k.stroke([[c[0], c[1]], [c[0] - 2.2, c[1] - 1.4]], INK, 1);
      });
      k.g("act-daycare-hand", () => k.flat(() => k.stroke([[c[0], c[1]], [c[0], c[1] - 4.2]], C.pink, 1)));
      // the cot out front: gold rails, a mint blanket, a Sendling napping
      k.box(-8, 8, 0, 22, 12, 4, WOOD);
      k.box(-9, 7, 0, 2, 14, 9, GOLD);
      k.box(13, 7, 0, 2, 14, 9, GOLD);
      const np = P(3, 14, 6);
      sendling(k, np[0], np[1] - 4, 6.4, "#ffb3c7");
      k.box(-6, 10, 4, 18, 9, 1.6, tintM(TINT.mint));
      // hearts and Zs drifting up while it naps
      k.g("anim-daycare-zz", () => {
        heart(k, np[0] + 9, np[1] - 16, 2.8, C.pink);
        k.flat(() => {
          for (const [dx, dy, z] of [[14, -22, 2.4], [18, -28, 1.8]]) k.stroke([[np[0] + dx, np[1] + dy], [np[0] + dx + z, np[1] + dy], [np[0] + dx, np[1] + dy + z], [np[0] + dx + z, np[1] + dy + z]], INK, 0.9);
        });
      });
    },
  },

  // the Frontier, beside the Bazaar's tents: drawn in the Frontier's own boards, tin and neon
};
