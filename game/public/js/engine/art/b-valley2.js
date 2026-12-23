// Send Valley, the south: the council, the billboard, the launchpad, the club, the rocket pad,
// the lighthouse, the pawn shop, the bank and the card museum (shared pieces live in b-valley.js).
import { C, INK, mat, lit, shd, mix } from "./palette.js";
import { P, lerp, ellD, r1, arcPts, dLine } from "./kit.js";
import { hot } from "./style.js";
import { cream, white, stone, wood, woodL, roofT, gold, frustum } from "./b-valley.js";

const TAU = Math.PI * 2;
const ink = mat(C.ink4, 0.16, 0.3);

/** A chunky check mark in screen coords, centred near (cx, cy); s ≈ half its width. */
function tick(k, cx, cy, s, color = C.lime2, o = {}) {
  const p = (x, y) => [cx + x * s, cy + y * s];
  k.poly([p(-0.95, -0.1), p(-0.55, -0.5), p(-0.2, -0.15), p(0.6, -0.95), p(1.0, -0.55), p(-0.2, 0.65)], color, o);
}
/** A padlock in screen coords: body centre (cx, cy), s ≈ half its width. */
function padlock(k, cx, cy, s, color = C.gold) {
  k.line(arcPts(cx, cy - s * 0.4, s * 0.6, s * 0.85, Math.PI, TAU, 8), C.steel, Math.max(1.2, s * 0.3));
  k.poly([[cx - s, cy - s * 0.42], [cx + s, cy - s * 0.42], [cx + s, cy + s * 0.85], [cx - s, cy + s * 0.85]], color, { sw: Math.max(1, s * 0.22) });
  k.flat(() => {
    k.poly([[cx + s * 0.35, cy - s * 0.42], [cx + s, cy - s * 0.42], [cx + s, cy + s * 0.85], [cx + s * 0.35, cy + s * 0.85]], shd(color, 0.3), { ns: true });
    k.circ(cx, cy + s * 0.08, s * 0.22, INK, { ns: true });
    k.poly([[cx - s * 0.1, cy + s * 0.12], [cx + s * 0.1, cy + s * 0.12], [cx + s * 0.14, cy + s * 0.55], [cx - s * 0.14, cy + s * 0.55]], INK, { ns: true });
  });
}
/** The Send "S" mark (as kit.sMark) rotated by deg about its centre. */
function sMarkR(k, cx, cy, s, color = INK, deg = 0) {
  const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const p = (x, y) => `${r1(cx + (x * ca - y * sa) * s)} ${r1(cy + (x * sa + y * ca) * s)}`;
  const d = `M${p(0.62, -0.62)}Q${p(0.3, -0.98)} ${p(-0.14, -0.94)}Q${p(-0.7, -0.86)} ${p(-0.66, -0.36)}Q${p(-0.62, 0.02)} ${p(-0.02, 0.1)}Q${p(0.3, 0.14)} ${p(0.3, 0.36)}Q${p(0.28, 0.56)} ${p(0.02, 0.56)}Q${p(-0.34, 0.56)} ${p(-0.58, 0.28)}L${p(-0.8, 0.62)}Q${p(-0.4, 1)} ${p(0.06, 0.98)}Q${p(0.72, 0.94)} ${p(0.72, 0.36)}Q${p(0.7, -0.08)} ${p(0.06, -0.2)}Q${p(-0.24, -0.26)} ${p(-0.22, -0.44)}Q${p(-0.2, -0.6)} ${p(0.02, -0.6)}Q${p(0.26, -0.6)} ${p(0.42, -0.4)}Z`;
  k.raw(`<path d="${d}" fill="${k.cf(color)}" stroke="none"/>`);
}
/** Gold-on-ink hazard ring on a round pad top (screen centre px, py; R = world radius). */
function hazard(k, px, py, R, n = 16, c = C.gold, a = 0.82, b = 0.96) {
  k.flat(() => {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, a1 = ((i + 0.5) / n) * TAU;
      k.poly([...arcPts(px, py, R * 1.414 * b, R * 0.707 * b, a0, a1, 3), ...arcPts(px, py, R * 1.414 * a, R * 0.707 * a, a1, a0, 3)], c, { ns: true });
    }
  });
}
/** A gold pot brimming with $SEND coins, standing at screen (x, y) (the pot's foot). */
function coinPot(k, x, y, s = 1) {
  const w = 11 * s, h = 13 * s, ry = 4.4 * s;
  const d = `M${r1(x - w)} ${r1(y - h)}Q${r1(x - w * 1.2)} ${r1(y + 1)} ${r1(x)} ${r1(y + 1)}Q${r1(x + w * 1.2)} ${r1(y + 1)} ${r1(x + w)} ${r1(y - h)}A${r1(w)} ${r1(ry)} 0 0 0 ${r1(x - w)} ${r1(y - h)}Z`;
  k.shaded(d, C.gold, () => {
    k.ell(x + w * 0.62, y - h * 0.3, w * 0.62, h, C.goldD, { ns: true, op: 0.7 });
    k.ell(x - w * 0.55, y - h * 0.55, w * 0.18, h * 0.3, C.goldL, { ns: true, op: 0.9 });
  });
  k.ell(x, y - h, w, ry, C.goldD, { sw: 1.6 });
  k.ell(x, y - h - 1.2 * s, w * 0.84, ry * 0.8, C.lime, { ns: true });
  k.flat(() => k.ell(x - w * 0.15, y - h - 2 * s, w * 0.5, ry * 0.4, C.lime2, { ns: true }));
  k.sendCoin(x - w * 0.42, y - h - 2.6 * s, 3.4 * s, { squash: 0.55 });
  k.sendCoin(x + w * 0.38, y - h - 2.2 * s, 3.4 * s, { squash: 0.55 });
}
/** A gold picture frame on screen polygon corners [tl, tr, br, bl] with an inner inset t (0..0.5). */
const quadIn = (q, t) => {
  const c = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
  return q.map((p) => lerp(p, c, t));
};

export const VALLEY2 = {
  grant: {
    name: "Grants Council",
    region: "valley",
    concept: "A teal-domed council rotunda crowned with a giant lime tick, a pink ballot box at its heart, a long milestone scroll of ticks hung in front with a pennant over every paid milestone, and a gold funding pot of $SEND.",
    size: [270, 310], plate: [94, 94], mass: [70, 70, 80], wall: C.cream,
    body(k) {
      const col = mat("#f6eedb", 0.15, 0.3), dm = mat(C.roofT, 0.28, 0.36), st2 = mat("#d4cce0", 0.2, 0.32);
      const cx = -6, cy = -8, R = 22, Z0 = 8, CH = 28;
      k.slab(cx, cy, 0, 32, 5, stone);
      k.slab(cx, cy, 5, 28, 3, st2);
      const ring = [...Array(8)].map((_, i) => {
        const a = (i / 8) * TAU + TAU / 16;
        return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
      });
      const dep = ([x, y]) => x + y - cx - cy;
      const back = ring.filter((p) => dep(p) < 0).sort((p, q) => dep(p) - dep(q));
      const front = ring.filter((p) => dep(p) >= 0).sort((p, q) => dep(p) - dep(q));
      const column = ([x, y]) => k.cyl(x, y, Z0, 2.8, CH, col, { bands: [0.07, 0.93], bandColor: C.goldD, bandW: 1.2 });
      back.forEach(column);
      // the council's ballot box at the heart of the rotunda
      const pk = mat(C.pink, 0.24, 0.36);
      const bb = k.box(cx - 6, cy - 6, Z0, 12, 12, 11, pk);
      k.flat(() => k.fstroke(bb.L, [[1, 8.5], [11, 8.5]], C.pinkD, 1.4));
      const sl = bb.T(6, 6);
      k.poly([[sl[0] - 4, sl[1] + 1], [sl[0] - 3, sl[1] - 11], [sl[0] + 5, sl[1] - 12], [sl[0] + 4, sl[1]]], "#fffaf0", { sw: 1.2 });
      tick(k, sl[0] + 0.5, sl[1] - 6, 2.6, C.limeD, { ns: true, nol: true });
      front.forEach(column);
      k.cyl(cx, cy, Z0 + CH, R + 4, 6, col, { bands: [0.5], bandColor: C.gold, bandW: 1.6, nocap: true });
      const top = k.dome(cx, cy, Z0 + CH + 6, R + 2, 31, dm, { ribs: 6 });
      // the finial: a giant lime tick
      k.line([[top[0], top[1] + 2], [top[0], top[1] - 7]], C.gold, 2.6);
      k.circ(top[0], top[1] - 8, 3, C.goldL);
      k.glow(top[0] + 2, top[1] - 20, 16, 14, C.lime2, 0.5);
      tick(k, top[0] + 2.4, top[1] - 19.5, 11, C.lime2);
      k.flat(() => tick(k, top[0] + 1.6, top[1] - 20.6, 7, lit(C.lime2, 0.55), { ns: true, op: 0.55 }));
      k.spark(top[0] + 16, top[1] - 32, 4, "#ffffff");
      // the milestone scroll: a checklist hanging from the entablature, three ticked, one to go
      const sa = Math.PI * 0.62, sp = P(cx + 26 * Math.cos(sa), cy + 26 * Math.sin(sa), Z0 + CH);
      const sx = sp[0], sy = sp[1] + 1, sw = 21, sh = 44;
      k.g("anim-sway", () => {
        k.poly([[sx - sw / 2, sy], [sx + sw / 2, sy], [sx + sw / 2 + 1, sy + sh], [sx - sw / 2 + 1, sy + sh]], "#fbf3dc");
        k.flat(() => {
          k.poly([[sx + sw / 2 - 5, sy], [sx + sw / 2, sy], [sx + sw / 2 + 1, sy + sh], [sx + sw / 2 - 4, sy + sh]], "#ecdcb8", { ns: true });
          for (let i = 0; i < 4; i++) {
            const yy = sy + 7 + i * 9.4, x0 = sx - sw / 2 + 3.4 + i * 0.1;
            k.poly([[x0, yy - 2.8], [x0 + 5.6, yy - 2.8], [x0 + 5.6, yy + 2.8], [x0, yy + 2.8]], "#ffffff", { sw: 1 });
            if (i < 3) tick(k, x0 + 3, yy - 0.4, 3.4, C.limeD, { ns: true });
            k.stroke([[x0 + 8, yy - 1], [x0 + 16, yy - 1]], "#b9a479", 1.3);
            k.stroke([[x0 + 8, yy + 1.8], [x0 + 13, yy + 1.8]], "#cdbb93", 1.1);
          }
          k.circ(sx + 5, sy + sh - 3.6, 2.8, C.pink, { sw: 0.9 });
        });
        for (const [y0, w] of [[sy, 2], [sy + sh, 3]]) {
          k.line([[sx - sw / 2 - 2, y0 + 0.5 * (w - 2)], [sx + sw / 2 + 2 + (w - 2), y0 + 0.5 * (w - 2)]], C.woodD, 3.6);
          for (const e of [-1, 1]) k.circ(sx + e * (sw / 2 + 3) + (w - 2) * 0.5, y0 + 0.5 * (w - 2), 2.2, C.gold, { sw: 1.2 });
        }
      }, { st: "animation-duration:5s" });
      // the funding pot pays the milestones one by one: a coin rolls out to the next flag
      const pp = P(34, 12, 0);
      const fl = [[36, -4], [38, -20], [40, -36]].map(([x, y]) => P(x, y, 0));
      k.flat(() => k.stroke([[pp[0] + 6, pp[1] - 2], ...fl.map(([x, y]) => [x, y])], C.limeD, 2.2, { dash: "1.5 4", op: 0.8 }));
      k.g("act-pop", () => {
        fl.forEach(([x, y], i) => {
          if (i < 2) k.sendCoin(x - 4, y - 1.4, 3.2, { squash: 0.55 });
          const t = [x, y - 24];
          k.line([[x, y], t], C.woodD, 1.8);
          k.poly([[t[0], t[1] - 1], [t[0] + 12, t[1] + 3.4], [t[0], t[1] + 8]], i < 2 ? C.lime2 : "#fffaf0", { sw: 1.3 });
          k.flat(() => {
            if (i < 2) tick(k, t[0] + 4.4, t[1] + 3.8, 2, C.limeDD, { ns: true });
            else k.circ(t[0] + 4, t[1] + 3.6, 1.4, C.pink, { ns: true });
          });
          k.circ(t[0], t[1] - 1.6, 1.8, C.gold, { sw: 1 });
        });
      });
      coinPot(k, pp[0], pp[1], 1.05);
      k.g("anim-roll", () => k.sendCoin(pp[0] + 9, pp[1] - 3.6, 3.4), { st: `--rx:${r1(fl[2][0] - pp[0] - 13)}px;--ry:${r1(fl[2][1] - pp[1] + 1)}px;animation-duration:4.2s` });
    },
  },

  bounty: {
    name: "Bounty Billboard",
    region: "valley",
    concept: "A big lime-neon billboard on timber legs: a meme poster beside a gold prize rosette and a row of $SEND reward coins, a pink megaphone shouting from its top, a gold reward bag swinging from its arm and an entry box stuffed with memes.",
    size: [290, 290], plate: [96, 86], mass: [72, 20, 70], wall: C.wood,
    body(k) {
      for (const x of [-28, 20]) k.box(x, -12, 0, 6, 6, 32, woodL);
      k.flat(() => k.stroke([P(-25, -6, 6), P(23, -6, 28)], C.woodD, 2));
      // the board (shakes on hover)
      k.g("act-shake", () => {
        const bd = k.box(-38, -14, 30, 76, 4, 44, wood);
        const F = bd.L;
        k.fq(F, 2, 2, 74, 42, "#f7eed6");
        k.flat(() => {
          // header band with gold stars
          k.fq(F, 2, 35, 74, 42, C.pink, { ns: true });
          for (let u = 8; u < 72; u += 8) {
            const s = F(u, 38.5);
            k.poly([[s[0], s[1] - 3], [s[0] + 1, s[1] - 1], [s[0] + 3, s[1]], [s[0] + 1, s[1] + 1], [s[0], s[1] + 3], [s[0] - 1, s[1] + 1], [s[0] - 3, s[1]], [s[0] - 1, s[1] - 1]], C.goldL, { ns: true });
          }
          // the meme: a smug frog on a sky panel, top and bottom caption bars
          k.fq(F, 5, 5, 36, 32, "#9fd8f5", { sw: 1.2 });
          k.fq(F, 8, 28, 33, 30, "#ffffff", { ns: true, op: 0.9 });
          k.fq(F, 8, 7, 33, 9, "#ffffff", { ns: true, op: 0.9 });
          const fc = F(20.5, 18);
          k.ell(fc[0], fc[1] + 1, 10, 7.5, C.greenL, { sw: 1.4 });
          k.ell(fc[0] - 5, fc[1] - 5, 4, 3.6, C.greenL, { sw: 1.2 });
          k.ell(fc[0] + 5, fc[1] - 5, 4, 3.6, C.greenL, { sw: 1.2 });
          for (const s of [-1, 1]) {
            k.ell(fc[0] + s * 5, fc[1] - 5, 2.6, 2, "#ffffff", { ns: true });
            k.ell(fc[0] + s * 5 + 0.6, fc[1] - 4.6, 1.2, 1.1, INK, { ns: true });
            k.stroke([[fc[0] + s * 5 - 2.6, fc[1] - 5.6], [fc[0] + s * 5 + 2.6, fc[1] - 5.6]], C.green, 1.3);
          }
          k.path(`M${r1(fc[0] - 7)} ${r1(fc[1] + 1.5)}Q${r1(fc[0])} ${r1(fc[1] + 6.5)} ${r1(fc[0] + 7)} ${r1(fc[1] + 0.5)}`, "none", { sc: C.redD, sw: 1.6 });
          // the prize: a gold rosette and a row of $SEND
          const rc = F(55, 24);
          k.poly([[rc[0] - 4, rc[1] + 2], [rc[0] - 7, rc[1] + 13], [rc[0] - 3, rc[1] + 10], [rc[0] - 1, rc[1] + 14], [rc[0] + 1, rc[1] + 3]], C.pink, { sw: 1.2 });
          k.poly([[rc[0] + 4, rc[1] + 2], [rc[0] + 7, rc[1] + 13], [rc[0] + 3, rc[1] + 10], [rc[0] + 1, rc[1] + 14], [rc[0] - 1, rc[1] + 3]], C.pinkD, { sw: 1.2 });
          k.poly(Array.from({ length: 16 }, (_, i) => {
            const a = (i / 16) * TAU, rr = i % 2 ? 6.4 : 8.2;
            return [rc[0] + rr * Math.cos(a), rc[1] + rr * Math.sin(a)];
          }), C.gold, { sw: 1.2 });
          k.circ(rc[0], rc[1], 4.4, C.goldL, { sw: 1 });
          tick(k, rc[0] + 0.3, rc[1] + 0.3, 2.6, C.goldD, { ns: true });
        });
        for (let i = 0; i < 3; i++) {
          const c = F(44 + i * 11, 8.5);
          k.sendCoin(c[0], c[1], 4.2);
        }
        // neon frame
        const fr = [F(1, 1), F(75, 1), F(75, 43), F(1, 43)];
        k.flat(() => {
          k.poly(fr, "none", { sc: C.lime2, sw: 6, op: 0.3, cls: "anim-glow" });
          k.poly(fr, "none", { sc: C.lime2, sw: 2.2 });
          k.poly(fr, "none", { sc: "#f4ffcc", sw: 0.8 });
        });
        // the megaphone shouting from the board's top
        const m = F(12, 44);
        k.line([m, [m[0] - 2, m[1] - 8]], C.iron, 2);
        const mt = [m[0] - 3, m[1] - 10];
        k.poly([[mt[0] + 3, mt[1] - 3], [mt[0] + 5, mt[1] + 2], [mt[0] - 9, mt[1] - 2], [mt[0] - 13, mt[1] - 16]], C.pink);
        k.ell(mt[0] - 11, mt[1] - 9, 3.4, 7.6, C.pinkD, { sw: 1.6 });
        k.flat(() => k.ell(mt[0] - 11.5, mt[1] - 9, 1.8, 5, INK, { ns: true, op: 0.6 }));
        k.g("anim-ping", () => {
          k.path(`M${r1(mt[0] - 18)} ${r1(mt[1] - 20)}Q${r1(mt[0] - 24)} ${r1(mt[1] - 9)} ${r1(mt[0] - 18)} ${r1(mt[1] + 1)}`, "none", { sc: C.pink, sw: 2, nol: true });
          k.path(`M${r1(mt[0] - 23)} ${r1(mt[1] - 24)}Q${r1(mt[0] - 31)} ${r1(mt[1] - 9)} ${r1(mt[0] - 23)} ${r1(mt[1] + 5)}`, "none", { sc: C.pink, sw: 2, nol: true, op: 0.7 });
        }, { st: "animation-duration:2.2s" });
      });
      // the reward bag on an arm
      const a0 = P(38, -10, 64), a1 = [a0[0] + 13, a0[1] - 6];
      k.line([a0, a1], C.iron, 2.2);
      k.g("anim-swing act-swing", () => {
        const h = [a1[0] - 2, a1[1] + 1];
        k.line([h, [h[0], h[1] + 7]], C.goldD, 1.2, { noink: true });
        const c = [h[0], h[1] + 19];
        k.path(`M${r1(c[0] - 3)} ${r1(c[1] - 11)}Q${r1(c[0] - 12)} ${r1(c[1] - 4)} ${r1(c[0] - 10)} ${r1(c[1] + 6)}Q${r1(c[0])} ${r1(c[1] + 11)} ${r1(c[0] + 10)} ${r1(c[1] + 6)}Q${r1(c[0] + 12)} ${r1(c[1] - 4)} ${r1(c[0] + 3)} ${r1(c[1] - 11)}Z`, C.gold);
        k.flat(() => k.path(`M${r1(c[0] + 2)} ${r1(c[1] - 10)}Q${r1(c[0] + 11)} ${r1(c[1] - 4)} ${r1(c[0] + 9.5)} ${r1(c[1] + 6)}Q${r1(c[0] + 5)} ${r1(c[1] + 9)} ${r1(c[0] + 1)} ${r1(c[1] + 9.6)}Q${r1(c[0] + 6)} ${r1(c[1])} ${r1(c[0] + 2)} ${r1(c[1] - 10)}Z`, C.goldD, { ns: true }));
        k.poly([[c[0] - 5, c[1] - 13], [c[0] + 5, c[1] - 13], [c[0] + 3, c[1] - 9], [c[0] - 3, c[1] - 9]], C.goldD, { sw: 1.2 });
        k.sendCoin(c[0] - 0.5, c[1] + 0.5, 4.6);
      });
      // the entry box, stuffed with memes
      const eb = k.box(18, 12, 0, 16, 12, 14, mat(C.pink, 0.24, 0.36));
      k.flat(() => {
        k.fstroke(eb.L, [[1, 10], [15, 10]], C.pinkD, 1.4);
        const s = eb.T(8, 6);
        k.stroke([[s[0] - 7, s[1] + 3.5], [s[0] + 7, s[1] - 3.5]], INK, 2.4);
      });
      const st = eb.T(8, 6);
      k.poly([[st[0] - 6, st[1] + 2], [st[0] - 8, st[1] - 9], [st[0] + 1, st[1] - 12], [st[0] + 2, st[1] - 2]], "#ffffff", { sw: 1.2 });
      k.flat(() => k.circ(st[0] - 3.4, st[1] - 6, 2.2, C.greenL, { sw: 0.8 }));
      k.poly([[st[0] + 1, st[1] - 1], [st[0] + 4, st[1] - 11], [st[0] + 11, st[1] - 8], [st[0] + 7, st[1] + 0.5]], "#fff3d6", { sw: 1.2 });
      k.flat(() => k.circ(st[0] + 6.6, st[1] - 6, 2, C.gold, { sw: 0.8 }));
    },
  },

  drop: {
    name: "NFT Gallery",
    region: "valley",
    concept: "A white-cube gallery under an ink roof with a lime neon edge: a row of framed PFPs from one collection across its front, the last still behind a reveal curtain, and a rooftop launch pad where a lime rocket carries a framed picture up and away.",
    size: [290, 300], plate: [100, 92], mass: [64, 52, 50], wall: "#eef1f8",
    body(k) {
      const b = k.box(-32, -26, 0, 62, 50, 30, white);
      const F = b.L;
      // the collection: four frames of the same PFP in different colours
      const pfp = (u, bg, skin, hat) => {
        k.fq(F, u, 10, u + 12, 25, C.gold);
        k.flat(() => {
          k.fq(F, u + 1.6, 11.6, u + 10.4, 23.4, bg, { ns: true });
          const c = F(u + 6, 17.5);
          k.path(`M${r1(c[0] - 4.6)} ${r1(c[1] + 8)}Q${r1(c[0] - 4.4)} ${r1(c[1] + 2.4)} ${r1(c[0])} ${r1(c[1] + 2.6)}Q${r1(c[0] + 4.6)} ${r1(c[1] + 2.8)} ${r1(c[0] + 4.6)} ${r1(c[1] + 9)}Z`, shd(bg, 0.45), { ns: true });
          k.circ(c[0], c[1] - 1, 3.6, skin, { sw: 1 });
          k.circ(c[0] + 1.4, c[1] - 1.4, 0.9, INK, { ns: true });
          k.circ(c[0] - 1.2, c[1] - 1.2, 0.9, INK, { ns: true });
          k.poly([[c[0] - 4, c[1] - 3.4], [c[0] + 4, c[1] - 4.4], [c[0] + 1, c[1] - 7.4]], hat, { ns: true });
        });
      };
      pfp(3, C.vio, "#f2c9a0", C.lime2);
      pfp(17, C.tealL, C.lime2, C.mag);
      pfp(31, C.pink, "#c9b0ff", C.gold);
      // the fourth: revealed art behind a curtain that opens on hover
      pfp(45, C.ink3, C.gold, C.lime2);
      k.flat(() => k.spark(F(51, 17)[0] + 5, F(51, 17)[1] - 7, 3, C.goldL, { cls: "" }));
      k.g("act-hide", () => {
        k.fpoly(F, [[46.4, 23.6], [55.6, 23.6], [55.6, 11.4], [53, 12.6], [51, 11.4], [49, 12.6], [46.4, 11.4]], C.purple, { sw: 1.2 });
        k.flat(() => {
          for (const u of [49, 53]) k.fstroke(F, [[u, 23], [u, 12.6]], shd(C.purple, 0.3), 1);
          const q = F(51, 17.6);
          k.path(`M${r1(q[0] - 2)} ${r1(q[1] - 2.4)}Q${r1(q[0] - 2)} ${r1(q[1] - 5)} ${r1(q[0] + 0.4)} ${r1(q[1] - 5)}Q${r1(q[0] + 2.8)} ${r1(q[1] - 5)} ${r1(q[0] + 2.6)} ${r1(q[1] - 2.6)}Q${r1(q[0] + 2.4)} ${r1(q[1] - 1)} ${r1(q[0] + 0.6)} ${r1(q[1] - 0.2)}L${r1(q[0] + 0.6)} ${r1(q[1] + 1.2)}`, "none", { sc: C.lime2, sw: 1.6, nol: true });
          k.circ(q[0] + 0.6, q[1] + 3.4, 0.9, C.lime2, { ns: true });
        });
      });
      // side: glass door and a glass wall with art inside
      const G = b.R;
      k.fq(G, 4, 0, 46, 22, "#26304a");
      k.flat(() => {
        k.fq(G, 8, 7, 15, 17, C.lime2, { ns: true });
        k.fq(G, 19, 5, 29, 15, C.gold, { ns: true });
        k.fq(G, 33, 8, 41, 18, C.pink, { ns: true });
        k.fpoly(G, [[4, 22], [16, 22], [4, 10]], "#ffffff", { ns: true, op: 0.2 });
        for (const u of [17, 31]) k.fstroke(G, [[u, 0], [u, 22]], "#c9cfdd", 1.6);
      });
      // white roof, lime neon edge
      const r = k.box(-36, -30, 30, 70, 58, 3.5, mat("#f4f6fb", 0.1, 0.26));
      k.g("anim-glow", () => k.flat(() => {
        k.fstroke(r.L, [[0, 1.6], [70, 1.6]], C.lime2, 4.4, { op: 0.45 });
        k.fstroke(r.R, [[0, 1.6], [58, 1.6]], C.lime2, 4.4, { op: 0.45 });
      }));
      k.flat(() => {
        k.fstroke(r.L, [[0, 1.6], [70, 1.6]], C.limeD, 1.8);
        k.fstroke(r.R, [[0, 1.6], [58, 1.6]], C.limeD, 1.8);
      });
      // the rooftop launch pad and its little gantry
      const gx = -16, gy = 4;
      for (const d of [-2.6, 2.6]) k.line([P(gx + d, gy - d, 33.5), P(gx + d, gy - d, 78)], C.ink3, 2.2);
      k.flat(() => { for (let z = 36; z < 76; z += 8) k.stroke([P(gx - 2.6, gy + 2.6, z), P(gx + 2.6, gy - 2.6, z + 8), P(gx - 2.6, gy + 2.6, z + 8)], C.steelD, 1.2); });
      for (const z of [52, 66]) k.line([P(gx, gy, z), P(gx + 12, gy - 4, z)], C.ink3, 1.8);
      const bt = P(gx, gy, 80);
      k.glow(bt[0], bt[1], 8, 8, C.lime2, 0.8, { cls: "anim-glow" });
      k.circ(bt[0], bt[1], 2.6, C.lime2);
      k.slab(5, -5, 33.5, 13, 3.5, ink);
      const pc = P(5, -5, 37);
      hazard(k, pc[0], pc[1], 13, 14, C.gold, 0.68, 0.94);
      // the rocket carrying a framed picture (lifts on hover)
      k.g("act-drop-lift", () => {
        const s = 16, rx = pc[0], ry = pc[1] - s * 0.9 - 1;
        k.rocket(rx, ry, s);
        const t = [rx, ry - s * 1.6];
        k.line([[t[0], t[1] + 2], [t[0], t[1] - 5]], C.iron, 1.8);
        const q = [[t[0] - 13, t[1] - 30], [t[0] + 13, t[1] - 32], [t[0] + 13, t[1] - 6], [t[0] - 13, t[1] - 4]];
        k.poly(q, C.gold, { sw: 1.6 });
        k.flat(() => {
          const qi = quadIn(q, 0.15);
          k.poly(qi, C.mag, { ns: true });
          const c = [(qi[0][0] + qi[2][0]) / 2, (qi[0][1] + qi[2][1]) / 2];
          k.path(`M${r1(c[0] - 7.4)} ${r1(c[1] + 9.4)}Q${r1(c[0] - 7)} ${r1(c[1] + 2.4)} ${r1(c[0])} ${r1(c[1] + 2.8)}Q${r1(c[0] + 7)} ${r1(c[1] + 3)} ${r1(c[0] + 7.4)} ${r1(c[1] + 9.4)}Z`, shd(C.mag, 0.45), { ns: true });
          k.circ(c[0], c[1] - 1.6, 5, C.lime2, { sw: 1 });
          k.circ(c[0] - 1.8, c[1] - 2, 1.1, INK, { ns: true });
          k.circ(c[0] + 1.9, c[1] - 2.2, 1.1, INK, { ns: true });
          k.poly([[c[0] - 5.4, c[1] - 4.4], [c[0] + 5.4, c[1] - 5.8], [c[0] + 1.4, c[1] - 9.8]], C.gold, { ns: true });
          k.stroke([qi[0], lerp(qi[0], qi[1], 0.5)], "#ffffff", 1.1, { op: 0.6 });
        });
      });
    },
    css: `.act-drop-lift{transform-box:fill-box}
${hot(".act-drop-lift")}{animation:drop-lift 1.8s cubic-bezier(.45,0,.55,1) infinite}
@keyframes drop-lift{0%,100%{transform:translateY(0)}10%{transform:translate(-.8px,.6px)}20%{transform:translate(.8px,0)}60%{transform:translateY(-22px)}}`,
  },

  premium: {
    name: "Premium Club",
    region: "valley",
    concept: "An ink-black members' club trimmed in lime neon like the site's cards, with a lime neon hourglass, a gold door, a velvet rope and a pass stand (pay in $SEND or ETH, or show a locked pass); on its roof a giant day-pass calendar flips, and two searchlights sweep the sky.",
    size: [280, 330], plate: [96, 90], mass: [60, 48, 80], wall: "#2c3224",
    body(k) {
      // searchlights (behind)
      for (const [x, dir, delay] of [[-22, -1, 0], [20, 1, -2.5]]) {
        const p = P(x, -20, 33);
        k.g("anim-sweep", () => {
          k.flat(() => k.poly([[p[0] - 1, p[1]], [p[0] + dir * 50 - 11, p[1] - 140], [p[0] + dir * 50 + 11, p[1] - 140], [p[0] + 1, p[1]]], k.grad([[0, "#ffffff", 0.42], [1, C.lime2, 0]], { x1: 0, y1: 1, x2: 0, y2: 0 }), { ns: true }));
        }, { st: `transform-origin:${dir < 0 ? 100 : 0}% 100%;animation-delay:${delay}s` });
        k.ell(p[0], p[1] + 1, 4, 2.2, C.iron);
      }
      const b = k.box(-30, -24, 0, 58, 44, 30, ink);
      const L = b.L, Rf = b.R;
      // lime neon trims (the site's glowing card edge)
      k.g("anim-glow", () => k.flat(() => {
        k.fstroke(L, [[0, 28.5], [58, 28.5]], C.lime2, 5, { op: 0.35 });
        k.fstroke(Rf, [[0, 28.5], [44, 28.5]], C.lime2, 5, { op: 0.35 });
        k.neon(L, [[[0, 0], [1, 0], [0, 1], [1, 1], [0, 0]]], 5, 9, 9, 13, C.lime2, { w1: 7, w2: 3 });
      }), { st: "animation-duration:3.2s" });
      k.flat(() => {
        k.fstroke(L, [[0, 28.5], [58, 28.5]], "#e6ff8a", 1.5);
        k.fstroke(Rf, [[0, 28.5], [44, 28.5]], "#e6ff8a", 1.5);
        k.fstroke(L, [[0, 2], [58, 2]], C.gold, 1.4);
        k.fstroke(Rf, [[0, 2], [44, 2]], C.gold, 1.4);
        // the hourglass's sand
        k.fpoly(L, [[7.5, 20], [11.5, 20], [9.5, 16.5]], C.goldL, { ns: true });
        k.fpoly(L, [[7.2, 10], [11.8, 10], [9.5, 12.5]], C.goldL, { ns: true });
      });
      // windows on the side
      k.win(Rf, 7, 11, 10, 12, { glass: C.lime2, frame: C.ink2, plain: true, haloOp: 0.3 });
      k.win(Rf, 25, 11, 10, 12, { glass: C.gold, frame: C.ink2, plain: true, haloOp: 0.3 });
      // the door, the carpet, the rope
      k.fq(L, 26, 0, 40, 21, C.gold);
      k.fq(L, 28, 0, 38, 19, "#120a20", { ns: true });
      const dg = L(33, 8);
      k.glow(dg[0], dg[1], 9, 10, C.gold, 0.55, { cls: "anim-glow" });
      k.g("act-show", () => k.glow(dg[0], dg[1] - 2, 14, 15, C.goldL, 0.9));
      k.flat(() => {
        k.fcirc(L, 36.3, 9, 0.9, C.gold, { ns: true }, 6);
        k.wpoly([[-3, 20, 0], [7, 20, 0], [8, 42, 0], [-4, 42, 0]], C.plum, { ns: true });
        k.stroke([P(-3, 20, 0.2), P(-4, 42, 0.2)], C.gold, 1.2);
        k.stroke([P(7, 20, 0.2), P(8, 42, 0.2)], C.gold, 1.2);
      });
      k.wpoly([[-5, 20, 24], [9, 20, 24], [9, 29, 21], [-5, 29, 21]], C.lime2);
      k.flat(() => k.stroke([P(-5, 29, 21), P(9, 29, 21)], C.limeD, 2));
      const rp = [P(-10, 32, 0), P(14, 32, 0)];
      for (const p of rp) {
        k.line([p, [p[0], p[1] - 11]], C.gold, 2.2);
        k.circ(p[0], p[1] - 12, 2.4, C.goldL);
      }
      const r0 = [rp[0][0] + 1, rp[0][1] - 9], r1_ = [rp[1][0] - 1, rp[1][1] - 9];
      k.g("act-open", () => {
        k.path(`M${r1(r0[0])} ${r1(r0[1])}Q${r1((r0[0] + r1_[0]) / 2)} ${r1((r0[1] + r1_[1]) / 2 + 8)} ${r1(r1_[0])} ${r1(r1_[1])}`, "none", { sc: C.plum, sw: 2.6 });
      });
      // the pass stand: $SEND, ETH, or a locked pass
      const ps = P(36, 26, 0);
      k.line([ps, [ps[0], ps[1] - 14]], C.gold, 1.8);
      k.poly([[ps[0] - 9, ps[1] - 30], [ps[0] + 9, ps[1] - 26], [ps[0] + 9, ps[1] - 12], [ps[0] - 9, ps[1] - 16]], C.ink3, { sw: 1.4 });
      k.flat(() => k.poly([[ps[0] - 9, ps[1] - 30], [ps[0] + 9, ps[1] - 26], [ps[0] + 9, ps[1] - 12], [ps[0] - 9, ps[1] - 16]], "none", { sc: C.gold, sw: 1.2 }));
      k.sendCoin(ps[0] - 4.4, ps[1] - 23, 3.2);
      k.ethGem(ps[0] + 4.4, ps[1] - 20.6, 4.2);
      // the roof and the day-pass calendar
      const rf = k.box(-32, -26, 30, 62, 48, 3, mat(C.ink3, 0.14, 0.3));
      k.flat(() => {
        k.fstroke(rf.L, [[0, 1.5], [62, 1.5]], C.lime2, 1.4);
        k.fstroke(rf.R, [[0, 1.5], [48, 1.5]], C.lime2, 1.4);
      });
      for (const x of [-14, 12]) k.line([P(x, -4, 33), P(x, -4, 38)], C.ink3, 2.4);
      const cal = k.box(-20, -8, 36, 40, 4, 30, mat("#fbf6ea", 0.1, 0.3));
      const Cf = cal.L;
      k.fq(Cf, 0, 22, 40, 30, C.gold);
      k.flat(() => {
        k.fq(Cf, 0, 22, 40, 23.4, C.goldD, { ns: true });
        for (const u of [9, 31]) {
          const p = Cf(u, 29);
          k.ell(p[0], p[1] - 1, 1.8, 4, "none", { sc: C.ink3, sw: 1.6 });
        }
      });
      const grid = (lime) => {
        for (let row = 0; row < 3; row++) for (let c = 0; c < 6; c++) {
          const u = 3.4 + c * 5.8, v = 15 - row * 5.6, on = row * 6 + c === lime;
          k.fq(Cf, u, v, u + 4.2, v + 4.2, on ? C.lime2 : row * 6 + c < lime ? "#d9d2c0" : "#ebe5d5", { ns: !on, sw: 1 });
        }
      };
      k.flat(() => grid(9));
      k.g("anim-premium-flip", () => {
        k.fq(Cf, 1.2, 1.4, 38.8, 21.8, "#fffdf6", { sw: 1.2 });
        k.flat(() => {
          grid(8);
          k.fq(Cf, 1.2, 1.4, 38.8, 3.4, "#e9e2cf", { ns: true });
        });
      });
    },
    css: `.anim-premium-flip{transform-box:fill-box;transform-origin:50% 0%;animation:premium-flip 6s ease-in infinite}
@keyframes premium-flip{0%,72%{transform:scaleY(1);opacity:1}86%{transform:scaleY(0);opacity:1}87%,99%{transform:scaleY(0);opacity:0}100%{transform:scaleY(1);opacity:0}}`,
  },

  curve: {
    name: "Rocket Pad",
    region: "valley",
    concept: "Sendy waits on an ink launch pad ringed in gold hazard stripes, beside an ink gantry with countdown lights and an S flag. A steel bonding-curve rail climbs ever steeper past the pad with $SEND coins riding it up to a gold graduation star.",
    size: [280, 430], plate: [96, 96], mass: [60, 60, 170], wall: "#9a9ca8",
    body(k) {
      const pad = mat("#2c3224", 0.2, 0.32);
      const cx = 2, cy = -4;
      k.slab(cx, cy, 0, 34, 6, pad);
      const [px, py] = P(cx, cy, 6);
      hazard(k, px, py, 34, 18, C.gold, 0.84, 0.97);
      k.flat(() => {
        k.ell(px, py, 34 * 1.414 * 0.74, 34 * 0.707 * 0.74, "none", { sc: C.lime2, sw: 1.6, op: 0.9 });
        k.ell(px, py, 34 * 1.414 * 0.56, 34 * 0.707 * 0.56, "#191c14", { ns: true });
      });
      // the gantry (back left): ink lattice, countdown lights, beacon and an S flag
      const gx = -34, gy = -6, gh = 118;
      for (const [dx, dy] of [[-4, 4], [4, -4]]) k.line([P(gx + dx, gy + dy, 6), P(gx + dx, gy + dy, gh)], C.ink3, 3);
      k.flat(() => {
        for (let z = 8; z < gh - 4; z += 12) {
          k.stroke([P(gx - 4, gy + 4, z), P(gx + 4, gy - 4, z + 12)], C.steelD, 1.3);
          k.stroke([P(gx + 4, gy - 4, z), P(gx - 4, gy + 4, z + 12)], C.steelD, 1.3);
          k.stroke([P(gx - 4, gy + 4, z), P(gx + 4, gy - 4, z)], C.ink5, 1.6);
        }
        for (const z of [30, 70, 104]) k.stroke([P(gx - 4.5, gy + 4.5, z), P(gx - 4.5, gy + 4.5, z + 6)], C.lime2, 2);
      });
      for (const z of [44, 86]) k.line([P(gx + 3, gy, z), P(-10, -2, z)], C.ink3, 2.2);
      const lt = (z, c) => { const p = P(gx + 5, gy + 5, z); k.circ(p[0], p[1], 2.8, c, { sw: 1.2 }); };
      lt(64, C.red); lt(56, C.gold); lt(48, C.lime2);
      const bt = P(gx, gy, gh + 3);
      k.glow(bt[0], bt[1], 12, 11, C.lime2, 0.85, { cls: "anim-glow" });
      k.circ(bt[0], bt[1], 3.4, C.lime2);
      k.line([P(gx - 4, gy + 4, gh), P(gx - 4, gy + 4, gh + 16)], C.ink3, 1.6);
      k.g("anim-flag", () => {
        const t = P(gx - 4, gy + 4, gh + 16);
        k.poly([[t[0], t[1]], [t[0] - 17, t[1] + 2], [t[0] - 14, t[1] + 6.5], [t[0] - 17, t[1] + 11], [t[0], t[1] + 10]], C.lime2, { sw: 1.4 });
        k.flat(() => sMarkR(k, t[0] - 6.5, t[1] + 5, 3, INK));
      }, { st: "transform-origin:100% 50%" });
      // the bonding-curve rail: flat, then ever steeper, coins riding up it
      const at = (t) => [44 - 4 * t, 18 - 58 * t, 3 + 112 * Math.pow(t, 2.7)];
      const rail = Array.from({ length: 15 }, (_, i) => P(...at(i / 14)));
      for (const t of [0.45, 0.65, 0.82, 0.95]) {
        const [x, y, z] = at(t);
        k.line([P(x, y, 0), P(x, y, z - 2)], C.steelD, 2);
      }
      k.flat(() => {
        for (const [ta, tb] of [[0.45, 0.65], [0.65, 0.82], [0.82, 0.95]]) {
          const [xa, ya, za] = at(ta), [xb, yb] = at(tb);
          k.stroke([P(xa, ya, za - 3), P(xb, yb, 2)], C.steelD, 1.2);
        }
      });
      k.line(rail, C.steel, 4.5);
      k.flat(() => k.stroke(rail.map(([x, y]) => [x, y - 1.2]), "#dfe6f2", 1.2, { op: 0.9 }));
      const rd = dLine(rail);
      k.g("anim-stream act-curve-fast", () => {
        k.raw(`<path d="${rd}" fill="none" stroke="${k.cf(INK)}" stroke-width="8.4" stroke-linecap="round" stroke-dasharray="0.1 9.9"/>`);
        k.raw(`<path d="${rd}" fill="none" stroke="${k.cf(C.lime2)}" stroke-width="5.6" stroke-linecap="round" stroke-dasharray="0.1 9.9"/>`);
      }, { st: "animation-duration:2.4s" });
      // the graduation star at the top of the curve
      const top = rail[rail.length - 1];
      k.glow(top[0], top[1] - 6, 14, 14, C.gold, 0.7);
      k.g("anim-pulse", () => {
        k.pivot(top[0], top[1] - 7, 9);
        k.poly(Array.from({ length: 10 }, (_, i) => {
          const a = -Math.PI / 2 + (i / 10) * TAU, rr = i % 2 ? 3.8 : 8.6;
          return [top[0] + rr * Math.cos(a), top[1] - 7 + rr * Math.sin(a)];
        }), C.gold, { sw: 1.4 });
        k.flat(() => k.circ(top[0] - 1.6, top[1] - 9, 1.6, C.goldL, { ns: true }));
      });
      // the launch mount, then Sendy (lift-off on hover)
      k.cyl(cx, cy, 6, 9, 9, mat(C.ink3, 0.2, 0.3), { cap: C.ink4 });
      const mt = P(cx, cy, 15);
      k.glow(mt[0], mt[1] + 4, 18, 10, C.flame, 0.7, { cls: "anim-glow" });
      for (const s of [-1, 1]) k.line([[mt[0] + s * 9, mt[1] + 2], [mt[0] + s * 15, mt[1] - 14]], C.ink3, 2.2);
      k.g("act-curve-lift", () => {
        const s = 29;
        k.sendy(mt[0], mt[1] - s * 1.3 * 0.86 + 1, s, { wave: true });
      });
      // smoke billows round the pad (they puff on hover)
      k.g("act-pop", () => {
        for (const [dx, dy, r] of [[-30, 10, 8], [-17, 15, 9.5], [16, 15, 9], [29, 10, 7.5], [-40, 4, 6]]) k.circ(px + dx, py + dy, r, "#efecf6", { sw: 1.6 });
        k.flat(() => {
          for (const [dx, dy, r] of [[-17, 14, 6], [16, 14, 5.6]]) k.circ(px + dx - 2, py + dy - 2.4, r * 0.6, "#ffffff", { ns: true, op: 0.9 });
        });
      });
    },
    css: `.act-curve-lift{transform-box:fill-box}
${hot(".act-curve-lift")}{animation:curve-lift 2.4s cubic-bezier(.5,0,.75,.5) infinite}
@keyframes curve-lift{0%{transform:translate(0,0);opacity:1}6%{transform:translate(-1px,1px)}12%{transform:translate(1px,0)}18%{transform:translate(-1px,1px)}24%{transform:translate(0,0)}70%{transform:translate(0,-46px);opacity:1}84%{transform:translate(0,-60px);opacity:0}85%{transform:translate(0,0);opacity:0}100%{transform:translate(0,0);opacity:1}}
${hot(".act-curve-fast")}{animation-duration:.6s}`,
  },

  ladder: {
    name: "The Lighthouse",
    region: "valley",
    concept: "A cream-and-teal lighthouse whose lamp is a spinning $SEND coin, with its door chained and padlocked. A gold ladder of lock lengths leans on it, padlocks growing bigger rung by rung, and a pot of $SEND at its foot is shared by those who keep their word.",
    size: [270, 440], plate: [90, 90], mass: [44, 44, 180], wall: "#f3e7cf",
    body(k) {
      for (const [x, y, s] of [[-30, -8, 8], [30, -24, 7], [-10, 32, 6], [34, 12, 5]]) k.rock(x, y, 0, s, "#7d7a8e");
      const cx = 0, cy = -4;
      k.slab(cx, cy, 0, 21, 7, stone);
      frustum(k, cx, cy, 7, 15, 10, 112, mat("#f6ecd6", 0.15, 0.3), [[0.02, 0.18, C.roofT], [0.36, 0.52, C.roofT], [0.7, 0.86, C.roofT]]);
      const tb = P(cx, cy, 7);
      k.win(k.face(5.9, 4.9, 62, 1, 0, 6, 14), 0.5, 0, 5, 9, { arch: true, plain: true, glass: C.glass });
      // the chained door
      const d0 = [tb[0], tb[1] + 11];
      k.path(`M${r1(d0[0] - 9.5)} ${r1(d0[1])}L${r1(d0[0] - 9.5)} ${r1(d0[1] - 17)}Q${r1(d0[0])} ${r1(d0[1] - 29)} ${r1(d0[0] + 9.5)} ${r1(d0[1] - 17)}L${r1(d0[0] + 9.5)} ${r1(d0[1])}Z`, C.stoneD);
      k.path(`M${r1(d0[0] - 7)} ${r1(d0[1])}L${r1(d0[0] - 7)} ${r1(d0[1] - 16)}Q${r1(d0[0])} ${r1(d0[1] - 25)} ${r1(d0[0] + 7)} ${r1(d0[1] - 16)}L${r1(d0[0] + 7)} ${r1(d0[1])}Z`, C.woodD);
      k.flat(() => { for (const dx of [-2.4, 2.4]) k.stroke([[d0[0] + dx, d0[1]], [d0[0] + dx, d0[1] - 20]], C.woodDD, 1.2); });
      k.g("act-shake", () => {
        k.chain([[d0[0] - 12, d0[1] - 19], [d0[0] + 12, d0[1] - 2]], { link: 5.4, color: C.steel, w: 2 });
        k.chain([[d0[0] + 12, d0[1] - 19], [d0[0] - 12, d0[1] - 2]], { link: 5.4, color: C.steel, w: 2 });
        padlock(k, d0[0], d0[1] - 10, 5.6, C.gold);
      });
      // the pot everyone shares
      const pp = P(22, 20, 0);
      coinPot(k, pp[0], pp[1], 0.85);
      // gallery + lamp room (the lamp is a $SEND coin)
      k.slab(cx, cy, 119, 16, 4, ink);
      const gt = P(cx, cy, 123);
      k.g("anim-sweep", () => {
        k.flat(() => k.poly([[gt[0] - 4, gt[1] - 14], [gt[0] - 128, gt[1] - 58], [gt[0] - 128, gt[1] - 10]], k.grad([[0, "#f4ffb0", 0.7], [1, C.lime2, 0]], { x1: 1, y1: 0, x2: 0, y2: 0 }), { ns: true }));
      }, { st: "transform-origin:100% 91.7%" });
      k.g("anim-sweep", () => {
        k.flat(() => k.poly([[gt[0] + 4, gt[1] - 14], [gt[0] + 118, gt[1] - 60], [gt[0] + 118, gt[1] - 12]], k.grad([[0, "#f4ffb0", 0.6], [1, C.lime2, 0]], { x1: 0, y1: 0, x2: 1, y2: 0 }), { ns: true }));
      }, { st: "transform-origin:0% 95.8%;animation-delay:-2.5s" });
      k.glow(gt[0], gt[1] - 10, 26, 22, C.lime2, 0.7);
      k.cyl(cx, cy, 123, 9, 17, mat(C.dia, 0.4, 0.22), { cap: C.diaL });
      k.g("anim-coinspin", () => k.sendCoin(gt[0], gt[1] - 8.5, 6.4), { st: "animation-duration:3.6s" });
      k.flat(() => { for (const dx of [-9, 0, 9]) k.stroke([[gt[0] + dx, gt[1] + 3.5], [gt[0] + dx, gt[1] - 14.5]], C.iron, 1.3, { op: 0.8 }); });
      k.flat(() => {
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI, p = [gt[0] + 22 * Math.cos(a), gt[1] + 11 * Math.sin(a)];
          k.stroke([p, [p[0], p[1] - 6]], C.lime2, 1.4);
        }
        k.path(`M${gt[0] - 22} ${gt[1] - 6}A22 11 0 0 0 ${gt[0] + 22} ${gt[1] - 6}`, "none", { sc: C.lime2, sw: 1.8 });
      });
      const top = k.dome(cx, cy, 140, 11, 17, mat(C.roofT, 0.28, 0.36), { ribs: 4 });
      k.line([[top[0], top[1] + 2], [top[0], top[1] - 9]], C.gold, 2.2);
      k.circ(top[0], top[1] - 10, 2.6, C.gold);
      // the ladder of lock lengths: 7 days at the bottom, 4 years at the top
      const lb = P(30, -2, 0), ltp = P(12, -8, 118);
      const n = [-(ltp[1] - lb[1]), ltp[0] - lb[0]], nl = Math.hypot(n[0], n[1]);
      const off = (p, s) => [p[0] + (n[0] / nl) * s, p[1] + (n[1] / nl) * s];
      const R0 = [off(lb, -4), off(ltp, -4)], R1 = [off(lb, 4), off(ltp, 4)];
      k.flat(() => { for (let t = 0.06; t < 0.98; t += 0.075) k.stroke([lerp(R0[0], R0[1], t), lerp(R1[0], R1[1], t)], C.goldD, 2); });
      k.line(R0, C.gold, 2.2);
      k.line(R1, C.gold, 2.2);
      k.g("act-shake", () => {
        [[0.2, 3.2], [0.42, 4], [0.64, 5], [0.86, 6.2]].forEach(([t, s]) => {
          const h = lerp(R1[0], R1[1], t);
          k.line([h, [h[0] + 3, h[1] + 3]], C.steel, 1, { noink: true });
          padlock(k, h[0] + 4 + s, h[1] + 4 + s * 1.2, s, C.dia);
        });
      }, { st: "animation-delay:-.3s" });
    },
  },

  nftLoan: {
    name: "Valley Bank",
    region: "valley",
    concept: "A cream bank with a columned portico under a teal pediment whose medallion is a ticking deadline clock. At the side teller window an ETH gem hops out onto the ledge, and in front a gilded cage holds the borrower's hero card under a padlock as collateral.",
    size: [280, 310], plate: [98, 92], mass: [66, 50, 72], wall: "#f1e8d4",
    body(k) {
      k.box(-34, -28, 0, 64, 54, 4, cream);
      const b = k.box(-30, -24, 4, 56, 38, 28, cream);
      k.flat(() => { for (let v = 6; v < 28; v += 6) k.fstroke(b.R, [[0.5, v], [37.5, v]], shd("#f1e8d4", 0.2), 1, { op: 0.6 }); });
      k.door(b.L, 23, 11, 20, { lit: true, color: C.roofT, frame: C.gold });
      k.win(b.L, 6, 8, 8, 13, { arch: true });
      k.win(b.L, 43, 8, 8, 13, { arch: true });
      // the teller window: the flap slides open on hover, an ETH gem hops out onto the ledge
      const R = b.R;
      k.fq(R, 18, 8, 34, 24, C.gold);
      k.fq(R, 19.6, 9.6, 32.4, 22.4, "#2a2440", { ns: true });
      k.flat(() => {
        const c = R(26, 15);
        k.glow(c[0], c[1], 8, 8, C.goldL, 0.5);
        k.ell(c[0], c[1] - 1, 2.6, 3, "#f2c9a0", { ns: true });
        k.path(`M${r1(c[0] - 4)} ${r1(c[1] + 6)}Q${r1(c[0])} ${r1(c[1] + 1)} ${r1(c[0] + 4)} ${r1(c[1] + 6)}Z`, C.roofT, { ns: true });
      });
      k.g("act-open", () => {
        k.fq(R, 19.6, 9.6, 32.4, 22.4, C.woodL, { sw: 1.2 });
        k.flat(() => { for (const v of [12.8, 16, 19.2]) k.fstroke(R, [[20.4, v], [31.6, v]], C.wood, 1.2); });
      });
      k.box(26, -10, 10, 5, 16, 2, gold);
      const lg = P(28.5, -18, 12);
      k.g("anim-hop", () => k.ethGem(lg[0], lg[1] - 6.5, 6), { st: "animation-duration:2.4s" });
      k.g("act-hop", () => k.flat(() => {
        const a = P(29, -4, 13);
        k.poly([[a[0] - 3, a[1] - 1.6], [a[0] + 2, a[1] - 4], [a[0] + 2, a[1] - 6.6], [a[0] + 6, a[1] - 2], [a[0] + 2, a[1] + 2.6], [a[0] + 2, a[1]], [a[0] - 3, a[1] + 2.4]], C.lime2, { sw: 1 });
      }));
      // the portico
      for (const x of [-22, -8, 6, 20]) k.cyl(x, 21, 4, 2.8, 26, cream, { bands: [0.06, 0.94], bandColor: C.goldD, bandW: 1.2 });
      k.box(-33, -27, 32, 62, 52, 4, cream);
      k.flat(() => k.fstroke(k.face(-33, 25, 32, 1, 0, 62, 4), [[0, 2], [62, 2]], C.gold, 1.6));
      k.gableY(-33, -27, 36, 62, 52, 25, roofT, cream, { ov: 3, rows: [0.5] });
      // the deadline clock in the pediment
      const gf = k.face(-33, 25, 36, 1, 0, 62, 25);
      const cc = gf(31, 9.4);
      k.circ(cc[0], cc[1], 8.4, C.gold, { sw: 1.6 });
      k.circ(cc[0], cc[1], 6.6, C.cream, { ns: true });
      k.flat(() => {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU, r0 = i % 3 ? 5.4 : 4.6;
          k.stroke([[cc[0] + Math.cos(a) * r0, cc[1] + Math.sin(a) * r0], [cc[0] + Math.cos(a) * 6.2, cc[1] + Math.sin(a) * 6.2]], INK, i % 3 ? 0.7 : 1.1);
        }
        k.stroke([[cc[0], cc[1]], [cc[0] - 2.6, cc[1] - 2]], INK, 1.6);
        k.path(`M${r1(cc[0])} ${r1(cc[1] - 6.6)}A6.6 6.6 0 0 1 ${r1(cc[0] + 6.6)} ${r1(cc[1])}`, "none", { sc: C.red, sw: 1.6, op: 0.85 });
      });
      k.g("anim-tick", () => {
        k.pivot(cc[0], cc[1], 6);
        k.poly([[cc[0] - 1, cc[1]], [cc[0], cc[1] - 5.8], [cc[0] + 1, cc[1]]], INK, { ns: true, nol: true });
      }, { st: "animation-duration:12s" });
      k.flat(() => k.circ(cc[0], cc[1], 1.1, C.gold, { ns: true }));
      // the collateral cage, holding a hero card under a padlock
      const gc = P(41, 18, 0);
      k.ell(gc[0], gc[1], 12, 6, C.goldD, { sw: 1.6 });
      k.ell(gc[0], gc[1] - 2, 12, 6, C.gold);
      const q = [[gc[0] - 6, gc[1] - 23], [gc[0] + 6, gc[1] - 24.6], [gc[0] + 6, gc[1] - 5], [gc[0] - 6, gc[1] - 3.4]];
      k.poly(q, C.gold, { sw: 1.3 });
      k.flat(() => {
        const qi = quadIn(q, 0.16);
        k.poly(qi, C.purple, { ns: true });
        const c = lerp(qi[0], qi[2], 0.5);
        k.ell(c[0], c[1] - 1.4, 2.4, 2.6, "#f2c9a0", { sw: 0.8 });
        k.path(`M${r1(c[0] - 3.6)} ${r1(c[1] + 5)}Q${r1(c[0])} ${r1(c[1] + 0.4)} ${r1(c[0] + 3.6)} ${r1(c[1] + 4.8)}Z`, C.roofB, { ns: true });
        k.poly([[c[0] - 2.4, c[1] - 3.6], [c[0] - 1.2, c[1] - 6], [c[0], c[1] - 4.2], [c[0] + 1.2, c[1] - 6], [c[0] + 2.4, c[1] - 3.6]], C.gold, { ns: true });
      });
      const top = [gc[0], gc[1] - 30];
      k.flat(() => {
        for (let i = 0; i <= 6; i++) {
          const a = (i / 6) * Math.PI, x = gc[0] + 11.4 * Math.cos(a), yb = gc[1] - 2 + 5.6 * Math.sin(a);
          k.stroke([[x, yb], [x, top[1] + 6 + Math.abs(Math.cos(a)) * 2], [top[0] + (x - gc[0]) * 0.3, top[1] - 1]], INK, 2.4);
          k.stroke([[x, yb], [x, top[1] + 6 + Math.abs(Math.cos(a)) * 2], [top[0] + (x - gc[0]) * 0.3, top[1] - 1]], C.gold, 1.2);
        }
      });
      k.path(`M${r1(gc[0] - 11.4)} ${r1(top[1] + 7)}A11.4 5.6 0 0 0 ${r1(gc[0] + 11.4)} ${r1(top[1] + 7)}`, "none", { sc: C.goldD, sw: 2.2, nol: true });
      k.circ(top[0], top[1] - 2, 2.4, "none", { sc: C.gold, sw: 1.6 });
      padlock(k, gc[0] + 1, gc[1] - 9, 3.6, C.gold);
    },
  },

  uri: {
    name: "Card Museum",
    region: "valley",
    concept: "A pale-stone museum crowned with a fan of five giant on-chain cards (a hero, the ETH gem, a $SEND coin, the rocket and a sword), each with its art and stat bars; in front, a magnifying lens reads a card in a glass case.",
    size: [280, 330], plate: [100, 90], mass: [70, 50, 80], wall: "#e6e0f0",
    body(k) {
      const ms = mat("#e6e0f0", 0.16, 0.3);
      k.box(-34, -28, 0, 68, 48, 4, ms);
      const b = k.box(-31, -25, 4, 62, 42, 26, ms);
      k.door(b.L, 26, 11, 19, { lit: true, color: C.purpleD, frame: C.gold });
      for (const u of [7, 46]) k.win(b.L, u, 6, 9, 15, { arch: true, glass: C.dia, frame: "#8a7fb0" });
      k.win(b.R, 14, 6, 9, 15, { arch: true, glass: C.dia, frame: "#8a7fb0" });
      k.banner(b.L, 19, 25, 5, 12, C.vio, { emblem: C.gold });
      k.banner(b.L, 40, 25, 5, 12, C.lime, { emblem: C.ink3 });
      k.box(-33, -27, 30, 66, 46, 4, mat("#cfc6e0", 0.18, 0.3));
      k.box(-22, -17, 34, 44, 28, 5, ms);
      // the card fan
      const pv = (() => { const p = P(0, -3, 39); return [p[0], p[1] + 5]; })();
      k.glow(pv[0], pv[1] - 46, 48, 34, C.gold, 0.5);
      const cards = [
        [-46, "#c3c8d4", C.stoneD, "hero"],
        [-23, C.dia, C.diaDD, "eth"],
        [0, C.vio, C.purpleD, "send"],
        [23, C.gold, C.goldD, "rocket"],
        [46, C.lime2, C.greenD, "sword"],
      ];
      const card = ([deg, border, bg, art]) => {
        const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
        const T = (x, y) => [r1(pv[0] + x * ca - y * sa), r1(pv[1] + x * sa + y * ca)];
        const w = 15, h0 = -6, h1 = -60;
        k.poly([T(-w, h0), T(w, h0), T(w, h1), T(-w, h1)], border, { sw: 1.8 });
        k.flat(() => {
          k.poly([T(-w + 3, h0 - 3), T(w - 3, h0 - 3), T(w - 3, h1 + 3), T(-w + 3, h1 + 3)], "#fffaf0", { ns: true });
          k.poly([T(-w + 5, h1 + 26), T(w - 5, h1 + 26), T(w - 5, h1 + 5), T(-w + 5, h1 + 5)], bg, { ns: true });
          const c = T(0, h1 + 15.5);
          if (art === "eth") {
            const g = (x, y) => T(x, h1 + 15.5 + y);
            k.poly([g(0, -8), g(5, 1), g(0, 8), g(-5, 1)], C.eth, { ns: true });
            k.poly([g(0, -8), g(-5, 1), g(0, 3.6)], "#c9d6ff", { ns: true });
            k.poly([g(0, 3.6), g(5, 1), g(0, 8)], C.ethD, { ns: true });
          } else if (art === "send") {
            k.circ(c[0], c[1], 7.4, C.lime2, { ns: true });
            k.circ(c[0], c[1], 5.8, "none", { sc: lit(C.lime2, 0.5), sw: 1 });
            sMarkR(k, c[0], c[1], 4.6, INK, deg);
          } else if (art === "rocket") {
            const g = (x, y) => T(x, h1 + 15.5 + y);
            k.poly([g(-3, 7), g(3, 7), g(0, 12)], C.flame, { ns: true });
            k.poly([g(-3.4, 3), g(-6.6, 8), g(-3, 7)], C.limeD, { ns: true });
            k.poly([g(3.4, 3), g(6.6, 8), g(3, 7)], C.limeD, { ns: true });
            k.poly([g(0, -9), g(3.4, -4), g(3.4, 7), g(-3.4, 7), g(-3.4, -4)], C.lime2, { ns: true });
            const w0 = g(0, -1.5);
            k.circ(w0[0], w0[1], 1.8, "#ffffff", { ns: true });
          } else if (art === "sword") {
            const g = (x, y) => T(x, h1 + 15.5 + y);
            k.poly([g(-1.4, 5), g(-1.4, -7), g(0, -10), g(1.4, -7), g(1.4, 5)], "#e8ecf5", { ns: true });
            k.poly([g(-5, 5), g(5, 5), g(5, 7), g(-5, 7)], C.gold, { ns: true });
            k.poly([g(-1, 7), g(1, 7), g(1, 10.5), g(-1, 10.5)], C.woodD, { ns: true });
          } else {
            const g = (x, y) => T(x, h1 + 15.5 + y);
            k.circ(...T(0, h1 + 13), 3.6, "#f2c9a0", { ns: true });
            k.poly([g(-6, 10), g(-4, 4), g(4, 4), g(6, 10)], C.roofB, { ns: true });
            k.poly([g(-3.4, -5), g(-2, -8), g(0, -6), g(2, -8), g(3.4, -5)], C.gold, { ns: true });
          }
          [[C.lime2, 0.8], [C.gold, 0.55], [C.pink, 0.35]].forEach(([bc, f], i) => {
            const yy = h1 + 32 + i * 6;
            k.stroke([T(-w + 6, yy), T(w - 6, yy)], "#e2dcea", 2.4);
            k.stroke([T(-w + 6, yy), T(-w + 6 + (2 * w - 12) * f, yy)], bc, 2.4);
          });
        });
      };
      k.g("anim-uri-sway", () => {
        k.pivot(pv[0], pv[1], 74);
        k.g("act-uri-fanL", () => { k.pivot(pv[0], pv[1], 74); card(cards[0]); card(cards[1]); });
        card(cards[2]);
        k.g("act-uri-fanR", () => { k.pivot(pv[0], pv[1], 74); card(cards[3]); card(cards[4]); });
      });
      k.spark(pv[0] + 40, pv[1] - 70, 5, "#ffffff");
      k.spark(pv[0] - 42, pv[1] - 62, 4, C.goldL);
      // the lens reading a card in its glass case
      const cs = k.box(30, 10, 0, 14, 12, 9, mat(C.woodD, 0.26, 0.36));
      const ct = cs.T(7, 6);
      k.poly([[ct[0] - 7, ct[1] - 1], [ct[0] + 4, ct[1] - 4], [ct[0] + 6, ct[1] - 1], [ct[0] - 5, ct[1] + 2]], C.gold, { sw: 1 });
      k.flat(() => k.poly([[ct[0] - 4.6, ct[1] - 1], [ct[0] + 3.4, ct[1] - 3], [ct[0] + 4.6, ct[1] - 1], [ct[0] - 3.4, ct[1] + 1]], C.mag, { ns: true }));
      k.wpoly([[30, 10, 9], [44, 10, 9], [44, 22, 9], [30, 22, 9]], C.dia, { op: 0.35, sw: 1.2 });
      const lc = [ct[0] + 10, ct[1] - 16];
      k.line([[lc[0] + 4, lc[1] + 6], [lc[0] + 11, lc[1] + 16]], C.woodD, 3);
      k.circ(lc[0], lc[1], 7.6, C.gold, { sw: 1.6 });
      k.circ(lc[0], lc[1], 5.8, C.diaL, { ns: true });
      k.flat(() => {
        k.circ(lc[0], lc[1], 3, C.mag, { ns: true, op: 0.55 });
        k.path(`M${r1(lc[0] - 3.6)} ${r1(lc[1] - 1)}Q${r1(lc[0] - 3)} ${r1(lc[1] - 3.6)} ${r1(lc[0] - 0.6)} ${r1(lc[1] - 4)}`, "none", { sc: "#ffffff", sw: 1.2 });
      });
    },
    css: `.anim-uri-sway{transform-box:fill-box;transform-origin:50% 50%;animation:uri-sway 5s ease-in-out infinite}
@keyframes uri-sway{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}
.act-uri-fanL,.act-uri-fanR{transform-box:fill-box;transform-origin:50% 50%}
${hot(".act-uri-fanL")}{animation:uri-fanL 1.2s ease-in-out infinite alternate}
${hot(".act-uri-fanR")}{animation:uri-fanR 1.2s ease-in-out infinite alternate}
@keyframes uri-fanL{from{transform:rotate(0)}to{transform:rotate(-15deg)}}
@keyframes uri-fanR{from{transform:rotate(0)}to{transform:rotate(15deg)}}`,
  },
};
