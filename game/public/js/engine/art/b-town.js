// Send Town: SendRH.com's home on the map, a neon social district east of the Valley.
// Ink paving with the site's lime grid; cream, ink-glass and dark steel; lime neon and gold
// trims; pink for hearts and reactions. Fifteen places, one per SendRH feature group
// (ids fixed by the game brief): the ID office, the Power tower, the Wall, the plaza, the
// halls, squads and forum, the calls exchange, the meme market, the arcade, the
// ghost gallery, the moderators' lodge and the kiosk that points off the map to SendRH.com;
// and Season Hall, the seasons module's home, in the heart of the hub below the plaza.
import { C, INK, mat, lit, shd } from "./palette.js";
import { P, r1 } from "./kit.js";
import { hot } from "./style.js";

// ---------- materials ----------
const CREAM = mat("#f2efe2", 0.14, 0.28);
const INKW = mat("#2b3125", 0.2, 0.3);
const INKD = mat("#1d2218", 0.16, 0.28);
const LIME = mat(C.lime2, 0.3, 0.36);
const GOLD = mat(C.gold, 0.28, 0.36);
const STEEL = mat("#8d98ad", 0.22, 0.32);
const STONE = mat("#d8d2c0", 0.16, 0.3);
const WOOD = mat(C.woodL, 0.24, 0.36);
const WOODD = mat(C.wood, 0.24, 0.36);
const SCREEN = "#10140c";
const SKIN = ["#f0c49a", "#c98a5a", "#8a5a3a", "#f6d6b8"];
const SHIRT = [C.lime2, C.gold, C.pink, C.cyan, "#f4f7ff", C.eth];
const TAU = Math.PI * 2;

// ---------- shared pieces (screen coords unless noted) ----------
/** A heart: centre (x, y), s ≈ half width. */
function heart(k, x, y, s, col = C.pink, o = {}) {
  const d = `M${r1(x)} ${r1(y + s * 0.9)}Q${r1(x - s * 1.15)} ${r1(y + s * 0.05)} ${r1(x - s * 0.92)} ${r1(y - s * 0.45)}Q${r1(x - s * 0.6)} ${r1(y - s * 1.02)} ${r1(x)} ${r1(y - s * 0.42)}Q${r1(x + s * 0.6)} ${r1(y - s * 1.02)} ${r1(x + s * 0.92)} ${r1(y - s * 0.45)}Q${r1(x + s * 1.15)} ${r1(y + s * 0.05)} ${r1(x)} ${r1(y + s * 0.9)}Z`;
  k.path(d, col, { sw: o.sw ?? 1.2, nol: o.nol });
  if (s >= 2.5) k.flat(() => k.circ(x - s * 0.45, y - s * 0.38, s * 0.2, "#ffffff", { ns: true, op: 0.75 }));
}
/** A small person standing with feet at (x, y); s = scale (1 ≈ 14 px tall). */
function person(k, x, y, s, shirt, skin = SKIN[0], o = {}) {
  const w = 3.2 * s, h = 8 * s;
  k.path(`M${r1(x - w)} ${r1(y)}L${r1(x - w * 0.9)} ${r1(y - h * 0.72)}Q${r1(x)} ${r1(y - h * 1.02)} ${r1(x + w * 0.9)} ${r1(y - h * 0.72)}L${r1(x + w)} ${r1(y)}Z`, shirt, { sw: 1.1 });
  k.circ(x, y - h - 2.6 * s, 2.7 * s, skin, { sw: 1.1 });
  if (o.hair) k.flat(() => k.path(`M${r1(x - 2.7 * s)} ${r1(y - h - 2.4 * s)}Q${r1(x)} ${r1(y - h - 6.6 * s)} ${r1(x + 2.7 * s)} ${r1(y - h - 2.4 * s)}Z`, o.hair, { ns: true }));
}
/** A speech bubble with three dots; tail at (x, y), the bubble above it. */
function bubble(k, x, y, s = 1, col = "#ffffff") {
  const w = 9 * s, h = 6 * s, bx = x + 2 * s, by = y - 3 * s - h;
  k.path(`M${r1(bx - w)} ${r1(by)}Q${r1(bx - w)} ${r1(by - h)} ${r1(bx)} ${r1(by - h)}Q${r1(bx + w)} ${r1(by - h)} ${r1(bx + w)} ${r1(by)}Q${r1(bx + w)} ${r1(by + h)} ${r1(bx)} ${r1(by + h)}L${r1(x)} ${r1(y)}L${r1(bx - 3 * s)} ${r1(by + h * 0.9)}Q${r1(bx - w)} ${r1(by + h * 0.7)} ${r1(bx - w)} ${r1(by)}Z`, col, { sw: 1.1 });
  k.flat(() => { for (const dx of [-4, 0, 4]) k.circ(bx + dx * s, by, 1.1 * s, INK, { ns: true }); });
}
/** A friendly ghost: centre (cx, cy), s = half width. */
function ghost(k, cx, cy, s, o = {}) {
  const X = (a) => r1(cx + a * s), Y = (b) => r1(cy + b * s);
  const d = `M${X(-1)} ${Y(0.8)}L${X(-1)} ${Y(-0.1)}Q${X(-1)} ${Y(-1.25)} ${X(0)} ${Y(-1.25)}Q${X(1)} ${Y(-1.25)} ${X(1)} ${Y(-0.1)}L${X(1)} ${Y(0.8)}Q${X(0.66)} ${Y(0.48)} ${X(0.33)} ${Y(0.82)}Q${X(0)} ${Y(0.5)} ${X(-0.33)} ${Y(0.82)}Q${X(-0.66)} ${Y(0.48)} ${X(-1)} ${Y(0.8)}Z`;
  k.shaded(d, o.color || "#f4f7ff", () => {
    k.ell(cx + s * 0.55, cy, s * 0.6, s * 1.4, o.shade || "#cfc6ea", { ns: true });
  }, { sw: o.sw });
  k.flat(() => {
    for (const sx of [-1, 1]) k.ell(cx + sx * s * 0.36, cy - s * 0.3, s * 0.17, s * 0.24, INK, { ns: true });
    k.path(`M${X(-0.26)} ${Y(0.06)}Q${X(0)} ${Y(0.3)} ${X(0.26)} ${Y(0.06)}`, "none", { sc: INK, sw: Math.max(0.8, s * 0.12) });
    for (const sx of [-1, 1]) k.ell(cx + sx * s * 0.62, cy + s * 0.02, s * 0.15, s * 0.09, o.cheek || C.lime2, { ns: true, op: 0.9 });
  });
}
/** A meme coin seen face-on: frog, dog or cat (a face in ink on its colour). */
function memeCoin(k, cx, cy, r, kind = "frog", o = {}) {
  const face = { frog: "#5bd16a", dog: "#ffa94a", cat: C.pink, send: C.lime2 }[kind];
  const edge = shd(face, 0.35), e = Math.max(1.4, r * 0.24);
  k.path(`M${r1(cx - r)} ${r1(cy)}L${r1(cx - r)} ${r1(cy + e)}A${r1(r)} ${r1(r)} 0 0 0 ${r1(cx + r)} ${r1(cy + e)}L${r1(cx + r)} ${r1(cy)}Z`, edge, { sw: o.sw ?? 1.1, nol: o.nol });
  k.circ(cx, cy, r, face, { sw: o.sw ?? 1.1, nol: o.nol });
  if (r < 3) return;
  k.flat(() => {
    if (kind === "send") return k.sMark(cx, cy, r * 0.62, INK);
    const ey = cy - r * 0.12;
    if (kind === "frog") for (const sx of [-1, 1]) { k.circ(cx + sx * r * 0.36, ey - r * 0.2, r * 0.26, "#ffffff", { ns: true }); k.circ(cx + sx * r * 0.36, ey - r * 0.18, r * 0.12, INK, { ns: true }); }
    else for (const sx of [-1, 1]) k.circ(cx + sx * r * 0.32, ey, r * 0.12, INK, { ns: true });
    if (kind === "dog") for (const sx of [-1, 1]) k.poly([[cx + sx * r * 0.5, cy - r * 0.86], [cx + sx * r * 0.86, cy - r * 0.5], [cx + sx * r * 0.62, cy - r * 0.28]], shd(face, 0.3), { ns: true });
    if (kind === "cat") for (const sx of [-1, 1]) k.poly([[cx + sx * r * 0.28, cy - r * 0.62], [cx + sx * r * 0.62, cy - r * 0.92], [cx + sx * r * 0.7, cy - r * 0.4]], shd(face, 0.3), { ns: true });
    k.path(`M${r1(cx - r * 0.3)} ${r1(cy + r * 0.24)}Q${r1(cx)} ${r1(cy + r * 0.5)} ${r1(cx + r * 0.3)} ${r1(cy + r * 0.24)}`, "none", { sc: INK, sw: Math.max(0.7, r * 0.12) });
  });
}
/** Neon: a glowing tube along a screen polyline (flat: a soft wide pass, the colour, a white core). */
function neon(k, pts, col, w = 2, o = {}) {
  k.flat(() => {
    k.stroke(pts, col, w * 3, { op: 0.28, cls: o.cls });
    k.stroke(pts, col, w);
    k.stroke(pts, "#ffffff", Math.max(0.6, w * 0.35), { op: 0.85 });
  });
}
/** A string of bulbs along a sagging line from a to b (screen). Returns the bulb points. */
function festoon(k, a, b, sag, n) {
  const pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * sag]; });
  k.flat(() => k.stroke(pts, INK, 1.1, { op: 0.9 }));
  return pts.slice(1, -1);
}

// ---------- the buildings ----------
export const TOWN = {
  idoffice: {
    name: "Send ID Office",
    region: "town",
    concept: "A cream civic office crowned by a giant Send ID card (photo, chip, lime header and a lime hologram with the S). A queue rope leads to the door under a lime awning, a ticket machine hands out queue tickets, five wallets hang on the side (up to five linked) and a gold mailbox takes invites.",
    size: [260, 300], plate: [92, 88], mass: [56, 44, 70], wall: "#f2efe2",
    body(k) {
      const b = k.box(-30, -30, 0, 56, 44, 32, CREAM);
      k.box(-32, -32, 32, 60, 48, 4, INKW, { rim: true });
      k.flat(() => {
        k.fq(b.L, 0, 0, 56, 2.5, shd(CREAM.l, 0.25), { ns: true });
        k.fq(b.R, 0, 0, 44, 2.5, shd(CREAM.r, 0.25), { ns: true });
        k.fstroke(b.L, [[0, 28], [56, 28]], C.lime2, 2);
        k.fstroke(b.R, [[0, 28], [44, 28]], C.limeD, 2);
      });
      // windows and the door, under a lime awning
      k.win(b.L, 5, 9, 11, 10, { glass: "#bfe3ff", frame: INKW.l, haloOp: 0.3 });
      k.win(b.L, 40, 9, 11, 10, { glass: "#bfe3ff", frame: INKW.l, haloOp: 0.3 });
      k.fq(b.L, 21, 0, 35, 20, INKW.l);
      k.fq(b.L, 23, 0, 33, 18, "#bfe3ff", { ns: true });
      k.flat(() => { k.fstroke(b.L, [[28, 0], [28, 18]], INKW.l, 1.2); k.fstroke(b.L, [[23, 9], [33, 9]], INKW.l, 1); });
      const aw = [P(19, 14, 23), P(37, 14, 23), P(37, 22, 18), P(19, 22, 18)];
      k.poly(aw, C.lime2);
      k.flat(() => { for (let i = 1; i < 6; i += 2) k.poly([P(19 + i * 3, 14, 23), P(22 + i * 3, 14, 23), P(22 + i * 3, 22, 18), P(19 + i * 3, 22, 18)], "#f4ffcc", { ns: true }); });
      k.poly([P(19, 22, 18), P(37, 22, 18), P(37, 22, 16), P(19, 22, 16)], C.limeD);
      // the service window on the side, and the five linked wallets above it
      k.fq(b.R, 6, 6, 22, 16, INKW.l);
      k.fq(b.R, 7.5, 7.5, 20.5, 15, "#ffe9a8", { ns: true });
      k.fq(b.R, 5, 5, 23, 6.5, C.gold);
      ["#ff7bd5", C.lime2, C.gold, "#8ea6ff", "#45e5ff"].forEach((c, i) => {
        const u = 26 + i * 3.4;
        k.fq(b.R, u, 17, u + 2.8, 21.5, c, { sw: 1 });
        k.flat(() => k.fq(b.R, u + 0.4, 19, u + 2.4, 19.8, shd(c, 0.45), { ns: true }));
      });
      // the giant Send ID card on the roof (it pops on hover, and a gold tick shows)
      k.g("act-pop", () => {
        for (const x of [-20, 16]) k.box(x, -15, 36, 3, 3, 5, STEEL);
        const cb = k.box(-27, -16, 40, 52, 3, 38, INKD);
        const F0 = cb.L, F = (u, v) => F0(u * 52 / 46, v * 38 / 34);
        k.fq(F, 1.6, 1.6, 44.4, 32.4, "#f6f3e6", { ns: true });
        k.fq(F, 1.6, 25, 44.4, 32.4, C.lime2, { ns: true });
        k.flat(() => {
          const c = F(7, 28.7);
          k.sendCoin(c[0], c[1], 2.6);
          for (const [u0, u1] of [[13, 30], [32, 38]]) k.fq(F, u0, 27.6, u1, 29.6, INK, { ns: true, op: 0.85 });
          // the photo: a member's portrait
          k.fq(F, 4.5, 5, 18, 22.5, "#bfe3ff", { ns: true });
          k.fpoly(F, [[5.5, 5], [17, 5], [15.5, 11], [11.25, 13], [7, 11]], C.lime2, { ns: true });
          k.fcirc(F, 11.25, 16.5, 3.6, SKIN[0], { ns: true }, 12);
          k.fpoly(F, [[7.6, 17.5], [8.4, 20.6], [11.25, 21.6], [14.1, 20.6], [14.9, 17.5], [13.5, 19.6], [9, 19.6]], "#5a3a22", { ns: true });
          // lines, the chip and the Send ID number (as bars)
          for (const [v, u1] of [[20, 40], [16.5, 36], [13, 31]]) k.fq(F, 21, v, u1, v + 1.8, "#9aa48c", { ns: true });
          k.fq(F, 21, 4.5, 28, 9.5, C.gold, { ns: true });
          k.flat(() => { k.fstroke(F, [[24.5, 4.5], [24.5, 9.5]], C.goldD, 0.8); k.fstroke(F, [[21, 7], [28, 7]], C.goldD, 0.8); });
          for (const u of [31, 33.5, 36]) k.fq(F, u, 4.5, u + 1.4, 8.5, INK, { ns: true });
        });
        // the lime hologram with the S (it shimmers)
        k.g("anim-glow", () => {
          const hc = F(39.5, 12);
          k.circ(hc[0], hc[1] + 1, 4.6, C.lime2, { sw: 1.1 });
          k.flat(() => { k.sMark(hc[0], hc[1] + 1, 2.8, INK); k.circ(hc[0] - 1.6, hc[1] - 1, 1.1, "#ffffff", { ns: true, op: 0.9 }); });
        }, { st: "animation-duration:2.2s" });
        // the lanyard clip
        const t0 = F(23, 34);
        k.poly([[t0[0] - 3, t0[1]], [t0[0] + 3, t0[1]], [t0[0] + 3, t0[1] - 5], [t0[0] - 3, t0[1] - 5]], STEEL.l, { sw: 1.1 });
        k.flat(() => k.circ(t0[0], t0[1] - 2.6, 1.2, INK, { ns: true }));
      });
      k.g("act-show", () => {
        const c = P(25, -16, 82);
        k.circ(c[0], c[1], 6.4, C.gold, { sw: 1.4 });
        k.flat(() => k.stroke([[c[0] - 3, c[1]], [c[0] - 0.8, c[1] + 2.4], [c[0] + 3.2, c[1] - 2.6]], INK, 1.8));
      });
      // the queue: brass posts with a lime rope, and the ticket machine
      const q = [P(4, 30, 0), P(16, 30, 0), P(16, 20, 0)];
      for (const p of q) k.line([p, [p[0], p[1] - 12]], C.brass, 2);
      k.flat(() => {
        k.stroke([[q[0][0], q[0][1] - 10], [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2 - 7], [q[1][0], q[1][1] - 10]], C.lime2, 1.8);
        k.stroke([[q[1][0], q[1][1] - 10], [(q[1][0] + q[2][0]) / 2, (q[1][1] + q[2][1]) / 2 - 7], [q[2][0], q[2][1] - 10]], C.lime2, 1.8);
      });
      for (const p of q) k.circ(p[0], p[1] - 13, 1.8, C.goldL, { sw: 1 });
      const tm = k.box(30, 20, 0, 8, 8, 16, LIME);
      k.fq(tm.L, 1.5, 9, 6.5, 13, SCREEN);
      k.flat(() => k.fq(tm.L, 2, 6, 6, 7, INK, { ns: true }));
      const ts = tm.L(4, 6.5);
      k.g("anim-rise", () => k.poly([[ts[0] - 2.4, ts[1]], [ts[0] + 2.4, ts[1]], [ts[0] + 2.4, ts[1] - 6], [ts[0] - 2.4, ts[1] - 6]], "#fff6e6", { sw: 1 }), { st: "animation-duration:3.4s" });
      // the invite mailbox
      const mb = P(38, -16, 0);
      k.line([mb, [mb[0], mb[1] - 16]], INKW.l, 2.4);
      k.box(35, -19, 16, 7, 6, 7, GOLD);
      const env = P(38.5, -13, 21);
      k.poly([[env[0] - 4, env[1] - 2], [env[0] + 3, env[1] - 4], [env[0] + 4, env[1] + 1], [env[0] - 3, env[1] + 3]], "#ffffff", { sw: 1 });
      k.flat(() => k.stroke([[env[0] - 4, env[1] - 2], [env[0] + 0.2, env[1] + 0.4], [env[0] + 3, env[1] - 4]], C.pink, 0.9));
    },
  },

  power: {
    name: "Send Power Tower",
    region: "town",
    concept: "A giant Send Power meter: a glass column rising from a lime bulb, filled with lime power to the current level, ringed in gold level bands and crowned by a lime lightning bolt. A podium of the top three stands at its foot, a check-in calendar beside it, and a boost stack of chevrons on its post.",
    size: [260, 400], plate: [90, 90], mass: [40, 40, 150], wall: "#2b3125",
    css: `.anim-power-fill{transform-box:fill-box;transform-origin:50% 100%;animation:power-fill 4.8s ease-in-out infinite}
@keyframes power-fill{0%,100%{transform:scaleY(.86)}55%{transform:scaleY(1)}}
${hot(".anim-power-fill")}{animation-duration:1.2s}`,
    body(k) {
      const cx = -2, cy = -6;
      k.slab(cx, cy, 0, 26, 5, INKW, { top: "#4a5142" });
      k.flat(() => { const [bx, by] = P(cx, cy, 5); k.ell(bx, by, 26 * 1.414 * 0.86, 26 * 0.707 * 0.86, "none", { sc: C.gold, sw: 1.6, op: 0.9 }); });
      // the column: a dark glass tube on a lime bulb
      const tube = k.cyl(cx, cy, 20, 8, 104, mat("#26302a", 0.2, 0.3), { cap: "#3a4a3e" });
      const [bx, by] = P(cx, cy, 16);
      k.glow(bx, by - 2, 26, 20, C.lime2, 0.45);
      k.sphere(bx, by, 17, 15, LIME);
      k.flat(() => k.sMark(bx - 2, by + 1, 6, shd(C.lime2, 0.55)));
      // the power inside the tube: it breathes up and down
      const R = tube.R;
      const top = P(cx, cy, 98)[1], bot = P(cx, cy, 22)[1];
      k.g("anim-power-fill", () => {
        k.path(`M${r1(bx - R * 0.62)} ${r1(top)}L${r1(bx - R * 0.62)} ${r1(bot)}L${r1(bx + R * 0.62)} ${r1(bot)}L${r1(bx + R * 0.62)} ${r1(top)}Z`, C.lime2, { nol: true, sw: 1.2 });
        k.flat(() => {
          k.ell(bx, top, R * 0.62, R * 0.24, lit(C.lime2, 0.5), { sw: 1 });
          k.stroke([[bx - R * 0.32, top + 4], [bx - R * 0.32, bot - 2]], "#f4ffcc", 1.6, { op: 0.8 });
        });
      });
      // level bands and notches
      k.flat(() => {
        for (const z of [46, 70, 94, 118]) {
          const y = P(cx, cy, z)[1];
          k.path(`M${r1(bx - R)} ${r1(y)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(y)}`, "none", { sc: C.gold, sw: 2.4 });
          k.stroke([[bx - R - 4, y + 1], [bx - R, y]], C.gold, 2);
        }
        for (let z = 34; z < 122; z += 6) {
          const y = P(cx, cy, z)[1];
          if ((z - 46) % 24) k.stroke([[bx - R - 2, y + 0.5], [bx - R + 1, y]], "#9aa48c", 1);
        }
        k.stroke([[bx + R * 0.5, P(cx, cy, 120)[1]], [bx + R * 0.5, bot - 2]], "#ffffff", 1.2, { op: 0.35 });
      });
      // the crown and the bolt
      k.cyl(cx, cy, 124, 10, 6, GOLD, { bands: [0.5], bandColor: C.goldD, bandW: 1.2 });
      const [tx, ty] = P(cx, cy, 130);
      k.glow(tx, ty - 18, 18, 18, C.lime2, 0.7, { cls: "anim-glow" });
      k.g("act-pop", () => {
        k.poly([[tx + 4, ty - 40], [tx - 9, ty - 15], [tx - 1, ty - 15], [tx - 5, ty + 1], [tx + 10, ty - 24], [tx + 2, ty - 24], [tx + 7, ty - 40]], C.lime2, { sw: 1.6 });
        k.flat(() => k.poly([[tx + 4, ty - 40], [tx + 7, ty - 40], [tx + 2, ty - 24], [tx - 0.5, ty - 24]], "#f4ffcc", { ns: true, op: 0.8 }));
      });
      k.g("act-rise", () => {
        for (const [dx, dy, s] of [[-12, -30, 3], [13, -38, 2.4], [-4, -50, 2]]) k.spark(tx + dx, ty + dy, s * 1.6, C.lime2, { cls: "" });
      });
      // the podium of the top three (the boards): the winner hops on hover
      const pod = [[16, 9, mat("#dfe6f2", 0.2, 0.3), C.pink], [27, 13, GOLD, C.lime2], [38, 6, mat("#d9935a", 0.22, 0.34), C.cyan]];
      for (const [x, h, m] of pod) k.box(x - 5, 13, 0, 10, 10, h, m);
      pod.forEach(([x, h, , c], i) => {
        const f = P(x, 18, h);
        if (i === 1) k.g("act-hop", () => person(k, f[0], f[1], 1.15, c, SKIN[1], { hair: INK }));
        else person(k, f[0], f[1], 1.1, c, SKIN[i ? 2 : 0], { hair: "#5a3a22" });
      });
      // the daily check-in calendar
      const cal = k.box(-14, 24, 0, 10, 8, 13, CREAM);
      k.fq(cal.L, 0, 9, 10, 13, C.lime2);
      k.flat(() => { const c = cal.L(5, 4.5); k.stroke([[c[0] - 2.4, c[1]], [c[0] - 0.6, c[1] + 2], [c[0] + 2.8, c[1] - 2.6]], C.limeD, 1.8); });
      // the boost stack on its post
      const bp = P(32, -30, 0);
      k.line([bp, [bp[0], bp[1] - 46]], INKW.l, 2.6);
      [[C.lime2, 0], [C.gold, 9], [C.pink, 18]].forEach(([c, dz]) => {
        const y = bp[1] - 22 - dz;
        k.poly([[bp[0] - 8, y + 3], [bp[0], y - 3], [bp[0] + 8, y + 3], [bp[0] + 8, y + 7], [bp[0], y + 1], [bp[0] - 8, y + 7]], c, { sw: 1.2 });
      });
    },
  },

  wall: {
    name: "The Send Wall",
    region: "town",
    concept: "A giant feed screen on a stage, like a phone stood on its end: a lime tab bar, posts with avatars, lines and reactions scrolling up, hearts and rockets floating off its edge, and a composer lectern with a glowing post button where two members look up at the feed.",
    size: [280, 320], plate: [96, 82], mass: [70, 10, 92], wall: "#2b3125",
    css: `.anim-wall-feed{animation:wall-feed 12s cubic-bezier(.6,0,.3,1) infinite}
@keyframes wall-feed{0%,17%{transform:translateY(0)}25%,42%{transform:translateY(-19.6px)}50%,67%{transform:translateY(-39.2px)}75%,92%{transform:translateY(-58.8px)}100%{transform:translateY(-78.4px)}}
${hot(".anim-wall-feed")}{animation-duration:3s}`,
    body(k) {
      // the stage
      const st = k.box(-42, -16, 0, 80, 26, 7, INKW, { rim: true });
      k.flat(() => { for (let u = 6; u < 80; u += 10) k.fstroke(st.L, [[u, 1.5], [u, 5.5]], C.lime2, 1.4, { op: 0.8 }); });
      // the screen: a tall ink slab, its face the feed
      for (const x of [-30, 22]) k.box(x, -10, 7, 6, 4, 8, STEEL);
      const sc = k.box(-38, -12, 13, 72, 5, 94, INKD);
      const F = sc.L;
      const U0 = 4, U1 = 68, V0 = 5, V1 = 80;
      k.fq(F, U0 - 1, V0 - 1, U1 + 1, 89, C.ink3, { ns: true });
      const scr = [F(U0, V0), F(U1, V0), F(U1, V1), F(U0, V1)];
      const card = (v, i) => {
        const c = [C.lime2, C.gold, C.pink, C.cyan][i % 4];
        k.fq(F, U0 + 3, v, U1 - 3, v + 16, "#2c3426", { ns: true });
        k.fstroke(F, [[U0 + 3, v + 16], [U1 - 3, v + 16]], C.lime2, 0.8, { op: 0.6 });
        const a = F(U0 + 9, v + 11);
        k.circ(a[0], a[1], 3.6, c, { ns: true });
        k.fq(F, U0 + 15, v + 11, U0 + 15 + 20 + ((i * 7) % 12), v + 13, "#f2f6ec", { ns: true });
        k.fq(F, U0 + 15, v + 7, U1 - 10 - ((i * 5) % 14), v + 8.6, "#9aa48c", { ns: true });
        k.fq(F, U0 + 15, v + 4, U1 - 18 + ((i * 3) % 8), v + 5.6, "#9aa48c", { ns: true });
        const h = F(U1 - 12, v + 3.6);
        heart(k, h[0], h[1], 2, C.pink, { nol: true, sw: 0.6 });
        k.fq(F, U1 - 9, v + 3, U1 - 5, v + 4.4, C.pink, { ns: true, op: 0.9 });
      };
      k.shaded(`M${scr.map((p) => r1(p[0]) + " " + r1(p[1])).join("L")}Z`, SCREEN, () => {
        k.g("anim-wall-feed", () => {
          for (let i = 0; i < 8; i++) card(V1 - 19.6 * (i + 1) + 2, i % 4);
        });
      });
      // the tab bar: Top lit, then New and Following
      k.fq(F, U0, V1 + 0.5, U1, 88, "#1d2218", { ns: true });
      k.flat(() => {
        [[U0 + 3, U0 + 20, C.lime2], [U0 + 23, U0 + 38, "#56604a"], [U0 + 41, U0 + 61, "#56604a"]].forEach(([u0, u1, c]) => k.fq(F, u0, V1 + 2.5, u1, V1 + 6.5, c, { ns: true }));
      });
      // its lime neon edge
      neon(k, [F(0.8, 0.8), F(71.2, 0.8), F(71.2, 93.2), F(0.8, 93.2), F(0.8, 0.8)], C.lime2, 1.6);
      // reactions float off the screen's edge
      const e = F(U1 + 1, 64);
      k.g("anim-rise", () => heart(k, e[0] + 6, e[1] - 2, 4.6), { st: "animation-duration:3.2s" });
      k.g("anim-rise", () => k.rocket(e[0] + 4, e[1] + 22, 4, { flame: false, deg: 20 }), { st: "animation-duration:3.2s;animation-delay:-1.6s" });
      // on hover: a burst of hearts
      k.g("act-rise", () => {
        for (const [dx, dy, s] of [[-30, -6, 4], [-10, -16, 5], [14, -4, 4.4]]) heart(k, e[0] + dx, e[1] + dy - 40, s);
      });
      // the composer lectern with its post button, and two members watching
      const lc = k.box(24, 18, 0, 10, 8, 14, CREAM);
      k.poly([P(23, 17, 14), P(35, 17, 14), P(35, 27, 18), P(23, 27, 18)], INKW.t);
      const pb = P(29, 22, 16.6);
      k.g("act-pop", () => { k.ell(pb[0], pb[1], 4.4, 2.4, C.lime2, { sw: 1.2 }); k.flat(() => k.ell(pb[0] - 1, pb[1] - 0.6, 1.8, 0.8, "#ffffff", { ns: true, op: 0.8 })); });
      k.flat(() => k.fq(lc.L, 2, 9, 8, 11, C.lime2, { ns: true }));
      const p1 = P(6, 30, 0), p2 = P(14, 26, 0);
      person(k, p1[0], p1[1], 1, C.pink, SKIN[1], { hair: "#3a2416" });
      person(k, p2[0], p2[1], 1, C.cyan, SKIN[0], { hair: "#c98a52" });
    },
  },

  plaza: {
    name: "Frens Plaza",
    region: "town",
    concept: "A round paved plaza under strings of lime and gold lights: a two-tier fountain whose lime statue of a member holds up a gold follow badge (+), water arcing into the basin, benches where friends sit and chat, a watchlist board of gold stars and a Conviction Play pedestal with a coin and a rising arrow.",
    size: [280, 300], plate: [96, 92], mass: [60, 60, 50], wall: "#d8d2c0",
    css: `.anim-plaza-twinkle{animation:plaza-twinkle 1.8s steps(1,end) infinite}
@keyframes plaza-twinkle{0%{opacity:1}50%{opacity:.25}}`,
    body(k) {
      const cx = 2, cy = -4;
      k.slab(cx, cy, 0, 42, 2.5, mat("#d9d3bd", 0.14, 0.28));
      const [px, py] = P(cx, cy, 2.5);
      k.flat(() => {
        for (const f of [0.95, 0.62]) k.ell(px, py, 42 * 1.414 * f, 42 * 0.707 * f, "none", { sc: f > 0.9 ? C.gold : "#bdb49a", sw: f > 0.9 ? 2 : 1.4, op: 0.95 });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          k.stroke([[px + Math.cos(a) * 42 * 1.414 * 0.62, py + Math.sin(a) * 42 * 0.707 * 0.62], [px + Math.cos(a) * 42 * 1.414 * 0.94, py + Math.sin(a) * 42 * 0.707 * 0.94]], "#bdb49a", 1.2);
        }
      });
      // the festoon poles and their lights (the plaza's canopy)
      const poles = [[-38, -40], [42, -36], [44, 22]].map(([x, y]) => { const b = P(x, y, 0); k.line([b, [b[0], b[1] - 58]], INKW.l, 2.4); k.circ(b[0], b[1] - 59, 2, C.gold); return [b[0], b[1] - 56]; });
      const bulbs = [...festoon(k, poles[0], poles[1], 12, 9), ...festoon(k, poles[1], poles[2], 10, 8)];
      k.flat(() => bulbs.forEach((p, i) => k.circ(p[0], p[1] + 2.4, 1.9, i % 2 ? C.gold : C.lime2, { sw: 0.8 })));
      k.g("anim-plaza-twinkle", () => bulbs.forEach((p, i) => { if (i % 2) k.circ(p[0], p[1] + 2.4, 4.2, C.goldL, { nol: true, ns: true, op: 0.5 }); }));
      // benches with friends chatting
      const bench = (x, y, alongX) => {
        const w = alongX ? [16, 5] : [5, 16];
        k.box(x - w[0] / 2, y - w[1] / 2, 4, w[0], w[1], 2, WOOD);
        for (const [dx, dy] of alongX ? [[-6, 0], [6, 0]] : [[0, -6], [0, 6]]) k.line([P(x + dx, y + dy, 0), P(x + dx, y + dy, 4)], INK, 1.6);
        k.box(alongX ? x - 8 : x - 4, alongX ? y - 4 : y - 8, 6, alongX ? 16 : 1.5, alongX ? 1.5 : 16, 6, WOOD);
      };
      bench(34, -2, false);
      bench(14, 32, true);
      const s1 = P(8, 32, 5), s2 = P(18, 32, 5);
      person(k, s1[0], s1[1], 0.95, C.lime2, SKIN[2], { hair: INK });
      person(k, s2[0], s2[1], 0.95, C.gold, SKIN[0], { hair: "#c98a52" });
      bubble(k, s1[0] + 4, s1[1] - 16, 0.9);
      const s3 = P(34, -4, 5);
      person(k, s3[0], s3[1], 0.95, C.pink, SKIN[1], { hair: "#5a3a22" });
      // the fountain: two tiers of water, a gold column, the statue with the follow badge
      const stoneM = mat("#cfc8dc", 0.2, 0.32);
      k.slab(cx, cy, 2.5, 25, 8, stoneM, { top: "#3fb7d9" });
      const [wx, wy] = P(cx, cy, 10.5);
      k.flat(() => { k.ell(wx - 7, wy - 2, 16, 4.6, "#8de3f5", { ns: true, op: 0.6 }); k.ell(wx, wy, 25 * 1.414 * 0.9, 25 * 0.707 * 0.9, "none", { sc: "#1d6f9a", sw: 1.2, op: 0.8 }); });
      k.slab(cx, cy, 10.5, 12, 9, stoneM, { top: "#3fb7d9" });
      k.cyl(cx, cy, 19.5, 3.6, 22, GOLD, { bands: [0.5], bandColor: C.goldD, bandW: 1.2 });
      const [sx, sy] = P(cx, cy, 41.5);
      k.g("anim-flow", () => {
        for (const s of [-1, 1]) for (const t of [0.6, 1]) k.raw(`<path d="M${r1(sx + s * 3)} ${r1(sy + 2)}Q${r1(sx + s * 18 * t)} ${r1(sy - 8)} ${r1(sx + s * 26 * t)} ${r1(wy - 1)}" fill="none" stroke="${k.cf("#8de3f5")}" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round"/>`);
      }, { st: "animation-duration:.9s" });
      // the statue: a lime member with arms up
      const Z = 1.35;
      k.path(`M${r1(sx - 6 * Z)} ${r1(sy)}L${r1(sx - 5 * Z)} ${r1(sy - 12 * Z)}Q${r1(sx)} ${r1(sy - 16 * Z)} ${r1(sx + 5 * Z)} ${r1(sy - 12 * Z)}L${r1(sx + 6 * Z)} ${r1(sy)}Z`, C.lime2, { sw: 1.4 });
      k.flat(() => k.path(`M${r1(sx + 1)} ${r1(sy)}L${r1(sx + 1.5)} ${r1(sy - 14 * Z)}Q${r1(sx + 4 * Z)} ${r1(sy - 14 * Z)} ${r1(sx + 5 * Z)} ${r1(sy - 12 * Z)}L${r1(sx + 6 * Z)} ${r1(sy)}Z`, C.limeD, { ns: true, op: 0.6 }));
      k.line([[sx - 4.5 * Z, sy - 11 * Z], [sx - 10 * Z, sy - 22 * Z]], C.lime2, 3.4, { cap: "round" });
      k.line([[sx + 4.5 * Z, sy - 11 * Z], [sx + 9 * Z, sy - 21 * Z]], C.lime2, 3.4, { cap: "round" });
      k.sphere(sx, sy - 20 * Z, 6.6, 6.6, LIME);
      k.flat(() => { k.circ(sx - 2.4, sy - 20.5 * Z, 1.1, INK, { ns: true }); k.circ(sx + 2.4, sy - 20.5 * Z, 1.1, INK, { ns: true }); k.path(`M${r1(sx - 2.4)} ${r1(sy - 18 * Z)}Q${r1(sx)} ${r1(sy - 16.4 * Z)} ${r1(sx + 2.4)} ${r1(sy - 18 * Z)}`, "none", { sc: INK, sw: 1 }); });
      k.g("act-pop", () => {
        const bxy = [sx + 9 * Z + 4, sy - 30 * Z];
        k.glow(bxy[0], bxy[1], 14, 14, C.gold, 0.6);
        k.circ(bxy[0], bxy[1], 7.6, C.gold, { sw: 1.5 });
        k.flat(() => { k.stroke([[bxy[0] - 4, bxy[1]], [bxy[0] + 4, bxy[1]]], INK, 2.4); k.stroke([[bxy[0], bxy[1] - 4], [bxy[0], bxy[1] + 4]], INK, 2.4); });
      });
      k.g("act-rise", () => { heart(k, sx - 16, sy - 40, 4); heart(k, sx + 2, sy - 52, 3.4); });
      // the watchlist board (gold stars) and the Conviction Play pedestal
      const wb = P(-34, -6, 0);
      k.line([wb, [wb[0], wb[1] - 20]], INKW.l, 2.2);
      k.poly([[wb[0] - 7, wb[1] - 36], [wb[0] + 7, wb[1] - 33], [wb[0] + 7, wb[1] - 16], [wb[0] - 7, wb[1] - 19]], INKW.l, { sw: 1.2 });
      k.flat(() => {
        for (let i = 0; i < 3; i++) {
          const c = [wb[0] - 3, wb[1] - 31 + i * 5 + 0.6];
          k.poly(Array.from({ length: 10 }, (_, j) => { const a = -Math.PI / 2 + (j / 10) * TAU, rr = j % 2 ? 0.9 : 2.1; return [c[0] + rr * Math.cos(a), c[1] + rr * Math.sin(a)]; }), C.gold, { ns: true });
          k.stroke([[c[0] + 3, c[1] + 0.4], [c[0] + 8, c[1] + 1.2]], "#9aa48c", 1.1);
        }
      });
      const cp = k.box(26, -32, 0, 9, 9, 10, CREAM);
      const ct = cp.T(4.5, 4.5);
      k.sendCoin(ct[0], ct[1] - 6, 5);
      k.poly([[ct[0] + 7, ct[1] - 2], [ct[0] + 10, ct[1] - 12], [ct[0] + 13, ct[1] - 2]], C.lime2, { sw: 1.1 });
    },
  },

  halls: {
    name: "Community Halls",
    region: "town",
    css: `.anim-halls-lamps{animation:halls-lamps 3s steps(1,end) infinite}
@keyframes halls-lamps{0%{opacity:1}70%{opacity:.35}}`,
    concept: "Three gabled halls in a row, one community each, with long banners in lime, ETH blue and frog green hanging from their gables. Ten holder lamps run along the cornice: seven lit, because a community goes live at ten verified holders.",
    size: [290, 300], plate: [98, 86], mass: [72, 40, 44], wall: "#f2efe2",
    body(k) {
      const b = k.box(-40, -28, 0, 72, 40, 26, CREAM);
      const cols = [C.lime2, C.eth, "#5bd16a"];
      const roofs = [mat("#a8ce00", 0.28, 0.36), mat("#6f86e6", 0.26, 0.36), mat("#e86bbf", 0.26, 0.36)];
      k.flat(() => { k.fq(b.L, 0, 0, 72, 2.5, shd(CREAM.l, 0.22), { ns: true }); k.fq(b.R, 0, 0, 40, 2.5, shd(CREAM.r, 0.22), { ns: true }); });
      for (let i = 0; i < 3; i++) {
        const x0 = -40 + i * 24;
        k.gableY(x0, -28, 26, 24, 40, 18, roofs[i], CREAM, { ov: 2, rows: [0.5] });
        // the gable's round window, in its community's colour
        const g = P(x0 + 12, 12, 35);
        k.circ(g[0], g[1], 3.8, "#fff6e6", { sw: 1.2 });
        k.flat(() => k.circ(g[0], g[1], 2, shd(roofs[i].l, 0.2), { ns: true }));
        k.door(b.L, 8 + i * 24, 8, 13, { frame: INKW.l, color: shd(roofs[i].l, 0.45) });
      }
      // the windows on the side
      k.win(b.R, 8, 10, 8, 9, { glass: "#ffe9a8", frame: INKW.l, arch: true, haloOp: 0.3 });
      k.win(b.R, 24, 10, 8, 9, { glass: "#ffe9a8", frame: INKW.l, arch: true, haloOp: 0.3 });
      // the banner poles in front, one per community: their banners sway (and swing on hover)
      cols.forEach((c, i) => {
        const x = -30 + i * 24, base = P(x, 20, 0), top = P(x, 20, 58);
        k.line([base, top], INKW.l, 2.2);
        k.circ(top[0], top[1] - 1.5, 2.2, C.gold);
        k.line([[top[0], top[1] + 3], [top[0] + 9, top[1] + 7.5]], INKW.l, 1.6);
        k.g(`anim-sway act-swing`, () => {
          const w = 6.4, h = 30, y0 = top[1] + 6, ax = top[0] + 7;
          k.poly([[ax - w, y0], [ax + w, y0 + 0.5], [ax + w, y0 + h], [ax, y0 + h - 4], [ax - w, y0 + h - 0.5]], c, { sw: 1.3 });
          k.flat(() => k.poly([[ax + w * 0.3, y0 + 0.3], [ax + w, y0 + 0.5], [ax + w, y0 + h], [ax + w * 0.3, y0 + h - 2.8]], shd(c, 0.25), { ns: true }));
          const e = [ax, y0 + 11];
          if (i === 0) k.sendCoin(e[0], e[1], 4.2);
          else if (i === 1) k.ethGem(e[0], e[1], 5.2);
          else memeCoin(k, e[0], e[1], 4.2, "frog");
          k.flat(() => k.stroke([[ax - w + 1, y0 + 2], [ax + w - 1, y0 + 2.5]], C.gold, 1.3));
        }, { st: `animation-delay:-${(i * 1.3).toFixed(1)}s` });
      });
      // the ten holder lamps along the cornice: seven lit (on hover, all ten)
      const lamp = (i) => b.L(4 + i * 7.1, 23.5);
      k.flat(() => { for (let i = 0; i < 10; i++) { const p = lamp(i); k.circ(p[0], p[1], 1.9, i < 7 ? C.lime2 : "#56604a", { sc: INK, sw: 0.8 }); } });
      k.g("anim-halls-lamps", () => { for (let i = 0; i < 7; i++) { const p = lamp(i); k.circ(p[0], p[1], 3.8, C.lime2, { ns: true, nol: true, op: 0.4 }); } });
      k.g("act-show", () => { for (let i = 7; i < 10; i++) { const p = lamp(i); k.circ(p[0], p[1], 2.2, C.lime2, { sw: 0.9 }); k.circ(p[0], p[1], 4.2, "#f4ffcc", { ns: true, nol: true, op: 0.5 }); } });
      // a members' notice board out front
      const nb = P(36, 2, 0);
      for (const dx of [-6, 6]) k.line([[nb[0] + dx, nb[1]], [nb[0] + dx, nb[1] - 16]], WOODD.l, 2);
      k.poly([[nb[0] - 9, nb[1] - 26], [nb[0] + 9, nb[1] - 23], [nb[0] + 9, nb[1] - 13], [nb[0] - 9, nb[1] - 16]], C.cream, { sw: 1.2 });
      k.flat(() => { for (const [dx, c] of [[-5, C.pink], [0, C.lime2], [5, C.gold]]) k.poly([[nb[0] + dx - 2, nb[1] - 23 + dx * 0.16], [nb[0] + dx + 2, nb[1] - 22.4 + dx * 0.16], [nb[0] + dx + 2, nb[1] - 17.4 + dx * 0.16], [nb[0] + dx - 2, nb[1] - 18 + dx * 0.16]], c, { ns: true }); });
    },
  },

  squads: {
    name: "Squad HQ",
    region: "town",
    concept: "A clubhouse with a gold corner tower flying the squad's lime flag, a big lime shield crest with the S over the door, a scoreboard of squad points on the side, a gate padlocked for good, and three members in matching shirts out front.",
    size: [270, 340], plate: [92, 88], mass: [50, 42, 60], wall: "#ece7d6",
    body(k) {
      const W = mat("#ece7d6", 0.14, 0.28);
      const b = k.box(-32, -28, 0, 48, 40, 32, W);
      k.flat(() => {
        k.fq(b.L, 0, 0, 48, 3, "#3a4032", { ns: true });
        k.fq(b.R, 0, 0, 40, 3, "#2c3224", { ns: true });
        k.fstroke(b.L, [[0, 16], [48, 16]], C.lime2, 1.6);
        k.fstroke(b.R, [[0, 16], [40, 16]], C.limeD, 1.6);
      });
      const hr = k.hip(-32, -28, 32, 48, 40, 16, mat("#7e9a00", 0.28, 0.36), { ov: 3 });
      k.circ(hr.apex[0], hr.apex[1] - 1, 2.4, C.gold);
      // the corner tower and the squad flag
      k.cyl(16, -26, 0, 9, 54, GOLD, { bands: [0.3, 0.6], bandColor: C.goldD, bandW: 1.4 });
      const ap = k.cone(16, -26, 54, 11, 18, LIME, { brim: 1 });
      k.line([ap, [ap[0], ap[1] - 30]], INKW.l, 2);
      k.g("anim-flag", () => {
        const t = [ap[0], ap[1] - 30];
        k.poly([[t[0], t[1]], [t[0] + 24, t[1] + 4], [t[0] + 19, t[1] + 9], [t[0] + 24, t[1] + 15], [t[0], t[1] + 13]], C.lime2, { sw: 1.4 });
        k.flat(() => k.sMark(t[0] + 9, t[1] + 7, 3.6, INK));
      }, { st: "transform-origin:0% 50%" });
      k.circ(ap[0], ap[1] - 31, 2, C.gold);
      // windows and the door
      k.win(b.L, 5, 20, 8, 8, { glass: "#ffe9a8", frame: INKW.l, haloOp: 0.3 });
      k.win(b.L, 35, 20, 8, 8, { glass: "#ffe9a8", frame: INKW.l, haloOp: 0.3 });
      k.fq(b.L, 18, 3, 30, 14, INKW.l);
      k.fq(b.L, 19.5, 3, 28.5, 12.5, "#4f6200", { ns: true });
      // the crest: a lime shield with the S, over the door (it pops on hover)
      const cr = b.L(24, 23);
      k.g("act-pop", () => {
        const s = 8.6;
        const d = `M${r1(cr[0] - s)} ${r1(cr[1] - s)}L${r1(cr[0] + s)} ${r1(cr[1] - s + 4)}L${r1(cr[0] + s)} ${r1(cr[1] + 3)}Q${r1(cr[0] + s)} ${r1(cr[1] + s + 4)} ${r1(cr[0])} ${r1(cr[1] + s + 7)}Q${r1(cr[0] - s)} ${r1(cr[1] + s + 2)} ${r1(cr[0] - s)} ${r1(cr[1] - 1)}Z`;
        k.path(d, C.gold, { sw: 1.4 });
        const s2 = s - 2.2;
        k.flat(() => k.path(`M${r1(cr[0] - s2)} ${r1(cr[1] - s2 + 0.4)}L${r1(cr[0] + s2)} ${r1(cr[1] - s2 + 4.2)}L${r1(cr[0] + s2)} ${r1(cr[1] + 3)}Q${r1(cr[0] + s2)} ${r1(cr[1] + s2 + 4)} ${r1(cr[0])} ${r1(cr[1] + s2 + 6)}Q${r1(cr[0] - s2)} ${r1(cr[1] + s2 + 2)} ${r1(cr[0] - s2)} ${r1(cr[1] - 1)}Z`, C.lime2, { ns: true }));
        k.flat(() => k.sMark(cr[0], cr[1] + 2, 4.4, INK));
      });
      // the scoreboard of squad points
      k.fq(b.R, 6, 18, 34, 30, INKD.l);
      k.fq(b.R, 7.5, 19.5, 32.5, 28.5, SCREEN, { ns: true });
      [[10, 6, C.lime2], [17, 4.4, C.gold], [24, 3, C.pink]].forEach(([u, h, c], i) => {
        k.g("anim-beat", () => k.fq(b.R, u, 20.5, u + 4, 20.5 + h * 1.2, c, { ns: true }), { st: `animation-delay:-${(i * 0.45).toFixed(2)}s;animation-duration:2.6s` });
      });
      // the gate, padlocked for good
      for (const x of [0, 22]) k.box(x - 2, 28, 0, 4, 4, 16, INKW);
      k.flat(() => { for (let x = 3; x < 20; x += 3.4) k.stroke([P(x, 30, 1), P(x, 30, 12)], C.gold, 1.4); k.stroke([P(2, 30, 12), P(20, 30, 12)], C.gold, 1.8); k.stroke([P(2, 30, 3), P(20, 30, 3)], C.gold, 1.6); });
      const lk = P(11, 31, 7);
      k.path(`M${r1(lk[0] - 2)} ${r1(lk[1] - 2)}L${r1(lk[0] - 2)} ${r1(lk[1] - 4.4)}A2 2 0 0 1 ${r1(lk[0] + 2)} ${r1(lk[1] - 4.4)}L${r1(lk[0] + 2)} ${r1(lk[1] - 2)}`, "none", { sc: STEEL.l, sw: 1.4 });
      k.poly([[lk[0] - 3, lk[1] - 2], [lk[0] + 3, lk[1] - 2], [lk[0] + 3, lk[1] + 3], [lk[0] - 3, lk[1] + 3]], C.gold, { sw: 1 });
      // three members in the squad's colours (they hop on hover)
      k.g("act-hop", () => {
        for (const [x, y, s] of [[28, 20, 1], [36, 14, 1], [34, 26, 1]]) { const f = P(x, y, 0); person(k, f[0], f[1], s, C.lime2, SKIN[(x + y) % 4], { hair: x % 2 ? INK : "#c98a52" }); }
      });
    },
  },

  forum: {
    name: "The Forum",
    region: "town",
    concept: "An amphitheatre: stone tiers in a half bowl full of members, a colonnade along its rim, and a stage with a speaker's rostrum between two ballot urns, lime for the first round and gold for the second, with ballots dropping in.",
    size: [290, 290], plate: [100, 92], mass: [70, 60, 40], wall: "#d8d2c0",
    body(k) {
      const c = [6, -8];
      const a0 = Math.PI * 0.8, a1 = Math.PI * 1.7;
      const arc = (r, z, n = 16, rev = false) => {
        const pts = Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return P(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z); });
        return rev ? pts.reverse() : pts;
      };
      const tiers = [[34, 42, 20], [26, 34, 15], [18, 26, 10], [11, 18, 5]];
      // the back wall under the top tier
      k.poly([...arc(42, 20), ...arc(42, 0, 16, true)], STONE.r);
      const crowd = [];
      for (const [ri, ro, z] of tiers) {
        k.poly([...arc(ro, z), ...arc(ri, z, 16, true)], STONE.t);
        k.poly([...arc(ri, z), ...arc(ri, z - 5, 16, true)], STONE.l);
        k.flat(() => k.stroke(arc(ri, z), lit(STONE.t, 0.4), 1.2, { op: 0.9 }));
        for (let i = 1; i < 9; i++) if ((i + z) % 3) crowd.push([(ri + ro) / 2, a0 + ((a1 - a0) * (i + 0.5 * (z % 2))) / 9, z]);
      }
      // the tiers' end walls
      for (const a of [a0, a1]) {
        const u = [Math.cos(a), Math.sin(a)];
        const q = (r, z) => P(c[0] + r * u[0], c[1] + r * u[1], z);
        k.poly([q(11, 0), q(42, 0), q(42, 20), q(34, 20), q(34, 15), q(26, 15), q(26, 10), q(18, 10), q(18, 5), q(11, 5)], a === a0 ? STONE.l : STONE.r);
      }
      // the crowd: members on the tiers (a few cheer on hover)
      const head = ([r, a, z], i) => {
        const p = P(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z);
        k.circ(p[0], p[1] - 5, 3.2, SHIRT[i % SHIRT.length], { sw: 1 });
        k.circ(p[0], p[1] - 9.4, 2.3, SKIN[i % 4], { sw: 1 });
      };
      crowd.sort((p, q) => (Math.cos(p[1]) + Math.sin(p[1])) * p[0] - (Math.cos(q[1]) + Math.sin(q[1])) * q[0]);
      crowd.forEach((p, i) => { if (i % 4 !== 1) head(p, i); });
      k.g("act-hop", () => crowd.forEach((p, i) => { if (i % 4 === 1) head(p, i); }));
      // the colonnade along the rim
      for (let i = 0; i < 6; i++) {
        const a = a0 + 0.12 + ((a1 - a0 - 0.24) * i) / 5;
        k.cyl(c[0] + 45 * Math.cos(a), c[1] + 45 * Math.sin(a), 20, 2.4, 24, CREAM);
      }
      const archi = arc(45, 46, 20);
      k.line(archi, CREAM.t, 5);
      k.flat(() => k.stroke(archi.map(([x, y]) => [x, y + 2]), shd(CREAM.l, 0.2), 1.2));
      // the stage, the rostrum and the two ballot urns
      k.slab(c[0] + 12, c[1] + 12, 0, 12, 3, STONE);
      const rb = k.box(c[0] + 9, c[1] + 9, 3, 7, 6, 10, mat("#6a48c4", 0.24, 0.34));
      k.flat(() => k.fq(rb.L, 1, 4, 6, 7, C.gold, { ns: true }));
      const urn = (x, y, col, n, delay) => {
        k.cyl(x, y, 0, 6, 12, mat(col, 0.28, 0.36), { bands: [0.75], bandColor: shd(col, 0.4), bandW: 1.4 });
        k.dome(x, y, 12, 6, 4, mat(col, 0.28, 0.36));
        const t = P(x, y, 15.5);
        k.flat(() => { k.stroke([[t[0] - 3, t[1] + 0.6], [t[0] + 3, t[1] - 0.6]], INK, 1.6); for (let i = 0; i < n; i++) k.circ(P(x, y, 6)[0] - 2 + i * 4 - (n - 1) * 0, P(x, y, 6)[1] + 0.5, 1.4, INK, { ns: true }); });
        k.g("anim-drop", () => {
          k.poly([[t[0] - 3, t[1] - 14], [t[0] + 3, t[1] - 15], [t[0] + 3.4, t[1] - 7], [t[0] - 2.6, t[1] - 6]], "#ffffff", { sw: 1 });
          k.flat(() => k.stroke([[t[0] - 1.4, t[1] - 10.5], [t[0] - 0.2, t[1] - 9], [t[0] + 1.8, t[1] - 12]], C.limeD, 1));
        }, { st: `animation-duration:4.4s;animation-delay:-${delay}s` });
        return t;
      };
      urn(-6, 26, C.lime2, 1, 0);
      const u2 = urn(32, 12, C.gold, 2, 2.2);
      k.g("act-pop", () => {
        k.circ(u2[0], u2[1] - 24, 6, C.lime2, { sw: 1.4 });
        k.flat(() => k.stroke([[u2[0] - 3, u2[1] - 24], [u2[0] - 0.8, u2[1] - 21.6], [u2[0] + 3.2, u2[1] - 26.6]], INK, 1.8));
      });
    },
  },

  calls: {
    name: "Calls Exchange",
    region: "town",
    concept: "A trading floor in a cream temple front: an LED ticker runs across its frieze, a giant chart board on the roof shows lime candles climbing toward a gold X ladder, a trading bell hangs at its side, and a big lime Send It button waits on a pedestal out front.",
    size: [290, 330], plate: [98, 88], mass: [64, 38, 60], wall: "#f2efe2",
    body(k) {
      const b = k.box(-38, -26, 0, 64, 36, 26, CREAM);
      // steps and columns
      k.box(-40, 10, 0, 68, 6, 2.5, STONE);
      k.box(-40, 16, 0, 68, 3, 1.2, STONE);
      k.flat(() => k.fq(b.L, 0, 0, 64, 26, shd(CREAM.l, 0.18), { ns: true }));
      k.fq(b.L, 26, 0, 38, 16, INKW.l);
      k.fq(b.L, 27.5, 0, 36.5, 14.5, "#ffe9a8", { ns: true });
      for (let i = 0; i < 6; i++) k.cyl(-35 + i * 12, 13, 2.5, 2.3, 19.5, CREAM);
      // the frieze, with its LED ticker
      const fr = k.box(-40, 8, 22, 68, 8, 7, CREAM);
      k.fq(fr.L, 2, 1.4, 66, 5.6, SCREEN);
      k.g("anim-flow", () => {
        k.fstroke(fr.L, [[3, 3.5], [65, 3.5]], C.lime2, 2.2, { dash: "4 3 1.5 4" });
      }, { st: "animation-duration:1.4s" });
      k.flat(() => { for (let u = 9; u < 64; u += 13) k.fq(fr.L, u, 2.2, u + 1.6, 4.8, C.red, { ns: true, op: 0.9 }); });
      // the pediment over it
      k.gableY(-40, -26, 29, 68, 42, 13, mat("#e9e3cf", 0.18, 0.34), CREAM, { ov: 2, rows: [0.5] });
      k.flat(() => k.stroke([P(-42, 18, 28.4), P(30, 18, 28.4)], C.gold, 1.6));
      const pc = P(-6, 16, 33.5);
      k.sendCoin(pc[0], pc[1], 4.6);
      // the chart board on the roof, with the X ladder
      for (const x of [-22, 12]) k.box(x, -12, 34, 3, 3, 12, STEEL);
      const cb = k.box(-28, -14, 46, 48, 3, 34, INKD);
      const F = cb.L;
      k.fq(F, 2, 2, 46, 32, SCREEN, { ns: true });
      k.flat(() => { for (const v of [10, 18, 26]) k.fstroke(F, [[2, v], [46, v]], "#ffffff", 0.6, { op: 0.15 }); });
      const candles = [[6, 6, 11, 1], [11, 9, 13, 0], [16, 8, 15, 1], [21, 12, 18, 1], [26, 15, 17, 0], [31, 16, 22, 1]];
      k.flat(() => {
        for (const [u, lo, hi, up] of candles) {
          k.fstroke(F, [[u + 1.2, lo - 2], [u + 1.2, hi + 2]], up ? C.lime2 : C.red, 0.8);
          k.fq(F, u, lo, u + 2.4, hi, up ? C.lime2 : C.red, { ns: true });
        }
      });
      k.g("anim-beat", () => { k.fq(F, 36, 18, 38.4, 26, C.lime2, { ns: true }); k.fstroke(F, [[37.2, 16], [37.2, 28]], C.lime2, 0.8); }, { st: "transform-origin:50% 100%;animation-duration:2.4s" });
      // the X ladder: gold rails, three rungs, more dots up each rung
      k.flat(() => {
        k.fstroke(F, [[40.5, 4], [40.5, 30]], C.gold, 1.2);
        k.fstroke(F, [[44.5, 4], [44.5, 30]], C.gold, 1.2);
        [[9, 1], [18, 2], [27, 3]].forEach(([v, n]) => { k.fstroke(F, [[40.5, v], [44.5, v]], C.gold, 1.6); for (let i = 0; i < n; i++) { const d = F(39 - i * 1.6, v + 2); k.circ(d[0], d[1], 0.7, C.goldL, { ns: true }); } });
      });
      k.g("act-rise", () => {
        const a = F(36, 27), b2 = F(43, 33);
        k.line([a, b2], C.lime2, 2.2);
        k.poly([[b2[0] + 3, b2[1] - 3], [b2[0] - 4, b2[1] - 1], [b2[0], b2[1] + 4]], C.lime2, { sw: 1 });
      });
      neon(k, [F(0.6, 0.6), F(47.4, 0.6), F(47.4, 33.4), F(0.6, 33.4), F(0.6, 0.6)], C.lime2, 1.3);
      // the trading bell on its bracket
      const bb = P(28, -6, 44);
      k.line([P(26, -6, 30), bb, [bb[0] + 8, bb[1] - 4]], INKW.l, 1.8);
      k.g("act-swing", () => {
        const t = [bb[0] + 8, bb[1] - 3];
        k.path(`M${r1(t[0] - 5)} ${r1(t[1] + 9)}Q${r1(t[0] - 5)} ${r1(t[1])} ${r1(t[0])} ${r1(t[1])}Q${r1(t[0] + 5)} ${r1(t[1])} ${r1(t[0] + 5)} ${r1(t[1] + 9)}Z`, C.gold, { sw: 1.2 });
        k.circ(t[0], t[1] + 10, 1.4, C.goldD, { sw: 0.8 });
      });
      // the Send It button on its pedestal
      const pd = k.cyl(36, 26, 0, 6.4, 11, INKW, { cap: INKW.t });
      k.glow(pd.top[0], pd.top[1] - 2, 14, 10, C.lime2, 0.6, { cls: "anim-glow" });
      k.ell(pd.top[0], pd.top[1] - 1.8, 7, 3.4, C.limeD, { sw: 1.2 });
      k.ell(pd.top[0], pd.top[1] - 3.6, 6.8, 3.3, C.lime2, { sw: 1 });
      k.flat(() => { k.ell(pd.top[0] - 2, pd.top[1] - 4.4, 2.6, 1, "#ffffff", { ns: true, op: 0.8 }); const r0 = [pd.top[0] + 0.5, pd.top[1] - 3.6]; k.poly([[r0[0], r0[1] - 2.4], [r0[0] + 2.6, r0[1] + 0.6], [r0[0] - 2.6, r0[1] + 0.6]], INK, { ns: true }); });
    },
  },

  trading: {
    name: "The Trading Desk",
    region: "town",
    concept: "An ink block trimmed in lime with a big candle chart on its roof (SendRH.com's Market Data), a Fear & Greed dial on a post by the door, its needle hunting, and two balls on a stand, green for long and pink for short; a paper plane circles over it.",
    size: [280, 330], plate: [94, 86], mass: [60, 38, 60], wall: "#2b3125",
    css: `.act-trading-needle{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-trading-needle")}{animation:trading-needle 1.6s ease-in-out infinite alternate}
@keyframes trading-needle{from{transform:rotate(-30deg)}to{transform:rotate(34deg)}}`,
    body(k) {
      const b = k.box(-34, -26, 0, 58, 36, 28, INKW);
      // lime trims, the lit door and windows
      k.flat(() => { for (const v of [1, 26]) k.fq(b.L, 0, v, 58, v + 1.6, C.lime2, { ns: true }); });
      k.fq(b.L, 22, 0, 36, 17, C.lime2);
      k.fq(b.L, 23.6, 0, 34.4, 15.4, "#0c100a", { ns: true });
      for (const u of [6, 44]) k.win(b.L, u, 9, 9, 10, { glass: "#ffe9a8", frame: C.lime2, haloOp: 0.3 });
      k.box(-36, -28, 28, 62, 40, 2, LIME);
      // the chart on the roof
      for (const x of [-22, 8]) k.box(x, -12, 30, 3, 3, 6, STEEL);
      const cb = k.box(-28, -14, 35, 46, 3, 32, INKD), F = cb.L;
      k.fq(F, 2, 2, 44, 30, SCREEN, { ns: true });
      k.flat(() => {
        for (const v of [9, 16, 23]) k.fstroke(F, [[2, v], [44, v]], "#ffffff", 0.6, { op: 0.15 });
        for (const [u, lo, hi, up] of [[5, 8, 13, 1], [10, 11, 16, 1], [15, 10, 14, 0], [20, 12, 19, 1], [25, 15, 18, 0], [30, 16, 23, 1], [35, 20, 26, 1]]) {
          k.fstroke(F, [[u + 1.2, lo - 2], [u + 1.2, hi + 2]], up ? C.lime2 : C.pink, 0.8);
          k.fq(F, u, lo, u + 2.4, hi, up ? C.lime2 : C.pink, { ns: true });
        }
      });
      neon(k, [F(0.6, 0.6), F(45.4, 0.6), F(45.4, 31.4), F(0.6, 31.4), F(0.6, 0.6)], C.lime2, 1.3);
      // the paper plane over it
      const pp = P(10, -10, 78);
      k.g("anim-bob", () => {
        k.poly([[pp[0] - 9, pp[1] + 4], [pp[0] + 12, pp[1] - 5], [pp[0] - 5, pp[1] - 7]], "#ffffff", { sw: 1.2 });
        k.flat(() => k.stroke([[pp[0] - 5, pp[1] - 1], [pp[0] + 12, pp[1] - 5]], "#b9c2b0", 1));
      });
      // the Fear & Greed dial on its post
      const d = P(-30, 24, 0);
      k.line([[d[0], d[1]], [d[0], d[1] - 20]], INKW.l, 2.4);
      const c = [d[0], d[1] - 26];
      k.circ(c[0], c[1], 8.6, C.gold, { sw: 1.3 });
      k.circ(c[0], c[1], 7, "#fff6e6", { nol: true });
      k.flat(() => {
        [C.pink, C.gold, C.lime2].forEach((col, i) => {
          const a0 = Math.PI + (i * Math.PI) / 3 + 0.08, a1 = a0 + Math.PI / 3 - 0.16;
          k.stroke([0, 0.5, 1].map((t) => [c[0] + Math.cos(a0 + (a1 - a0) * t) * 5, c[1] + Math.sin(a0 + (a1 - a0) * t) * 5]), col, 2.2);
        });
        k.circ(c[0], c[1], 1.1, INK, { ns: true });
      });
      k.g("act-trading-needle", () => k.flat(() => k.stroke([[c[0], c[1]], [c[0] + 2.6, c[1] - 4.4]], INK, 1.2)));
      // long or short: two balls on a stand
      const st = k.cyl(30, 26, 0, 10, 4, INKW, { cap: INKW.t });
      k.circ(st.top[0] - 3, st.top[1] - 6, 6.2, C.lime2, { sw: 1.3 });
      k.circ(st.top[0] + 6, st.top[1] - 3, 3.8, C.pink, { sw: 1.2 });
      k.flat(() => { k.circ(st.top[0] - 5, st.top[1] - 8.4, 1.5, "#ffffff", { ns: true, op: 0.8 }); k.circ(st.top[0] + 5, st.top[1] - 4.4, 0.9, "#ffffff", { ns: true, op: 0.8 }); });
    },
  },

  memes: {
    name: "Meme Market",
    region: "town",
    concept: "Market stalls under lime and pink awnings, their counters lined with glass jars of frog, dog and cat coins, crowned by a giant coin jar. A faucet drips test coins into a pail and a swap sign turns on its pole: here the testnet's meme coins come from the tap and change hands.",
    size: [280, 320], plate: [96, 90], mass: [64, 50, 50], wall: "#d9935a",
    body(k) {
      const jar = (x, y, z, r, h, kinds, o = {}) => {
        const c = k.cyl(x, y, z, r, h, mat("#d3eef8", 0.2, 0.24), { cap: "#e8f7ff" });
        const [bx, by] = P(x, y, z);
        const R = r * 1.414;
        k.flat(() => {
          const n = Math.max(2, Math.round(h / 4.6)), cols = R > 8 ? 3 : 2;
          const face = { frog: "#5bd16a", dog: "#ffa94a", cat: C.pink, send: C.lime2 };
          for (let i = 0; i < n; i++) for (let j = 0; j < cols; j++) {
            const kind = kinds[(i + j) % kinds.length];
            const cxp = bx + (j - (cols - 1) / 2) * R * 0.55 + (i % 2) * 1.5, cyp = by - 3 - i * (h / n) * 0.82;
            if (cyp < c.top[1] + 2) continue;
            const rr = Math.max(2.2, R * 0.28);
            if (i === n - 1 && R > 8) memeCoin(k, cxp, cyp, rr, kind, { nol: true, sw: 0.7 });
            else k.circ(cxp, cyp, rr, face[kind], { sc: shd(face[kind], 0.45), sw: 0.8, nol: true });
          }
          k.stroke([[bx - R * 0.66, c.top[1] + 3], [bx - R * 0.66, by - 2]], "#ffffff", 1.4, { op: 0.7 });
        });
        k.cyl(x, y, z + h, r * 0.86, 2.4, o.lid || GOLD);
        return c;
      };
      // the giant jar on its plinth (the market's crown)
      const pl = k.box(-14, -36, 0, 22, 20, 18, mat("#d9935a", 0.22, 0.34));
      k.flat(() => k.fq(pl.L, 0, 13, 22, 16, C.lime2, { ns: true }));
      const big = jar(-3, -26, 18, 12, 32, ["frog", "dog", "cat", "send"], { lid: GOLD });
      k.g("anim-coinspin", () => memeCoin(k, big.top[0], big.top[1] - 9, 6, "frog"), { st: "animation-duration:3.6s" });
      // two stalls
      const stall = (x0, y0, w, d, col, kinds) => {
        const ct = k.box(x0, y0, 0, w, d, 12, mat("#f2efe2", 0.14, 0.28));
        k.flat(() => { for (let u = 2; u < w; u += 6) k.fq(ct.L, u, 0.5, u + 3, 11.5, shd(col, 0.1), { ns: true, op: 0.5 }); });
        for (const [dx, dy] of [[0, 0], [w, 0], [0, -d], [w, -d]]) k.line([P(x0 + dx, y0 + d + dy, 12), P(x0 + dx, y0 + d + dy, 30)], WOODD.l, 1.8);
        kinds.forEach((kd, i) => jar(x0 + 5 + i * ((w - 10) / Math.max(1, kinds.length - 1)), y0 + d / 2, 12, 3.4, 9, [kd], { lid: mat(col, 0.3, 0.36) }));
        // the striped awning, sloping to the front
        const A = [P(x0 - 2, y0 - 2, 32), P(x0 + w + 2, y0 - 2, 32), P(x0 + w + 2, y0 + d + 5, 26), P(x0 - 2, y0 + d + 5, 26)];
        k.poly(A, col);
        k.flat(() => { for (let i = 0; i < 6; i += 2) { const t0 = i / 6, t1 = (i + 1) / 6; const L = (t) => [A[0][0] + (A[1][0] - A[0][0]) * t, A[0][1] + (A[1][1] - A[0][1]) * t], R2 = (t) => [A[3][0] + (A[2][0] - A[3][0]) * t, A[3][1] + (A[2][1] - A[3][1]) * t]; k.poly([L(t0), L(t1), R2(t1), R2(t0)], "#fff6e6", { ns: true }); } });
        k.poly([A[3], A[2], [A[2][0], A[2][1] + 3], [A[3][0], A[3][1] + 3]], shd(col, 0.3));
        return ct;
      };
      stall(-36, -8, 26, 14, C.lime2, ["frog", "dog"]);
      stall(10, -14, 28, 14, C.pink, ["cat", "frog", "dog"]);
      // the swap sign on its pole
      const sp = P(36, -32, 0);
      k.line([sp, [sp[0], sp[1] - 54]], INKW.l, 2.4);
      const sc = [sp[0], sp[1] - 60];
      k.circ(sc[0], sc[1], 9, C.lime2, { sw: 1.5 });
      k.g("act-spin", () => {
        k.pivot(sc[0], sc[1], 8);
        k.flat(() => {
          k.path(`M${r1(sc[0] - 5.4)} ${r1(sc[1] - 0.6)}A5.4 5.4 0 0 1 ${r1(sc[0] + 4)} ${r1(sc[1] - 3.6)}`, "none", { sc: INK, sw: 1.8 });
          k.poly([[sc[0] + 5.6, sc[1] - 6], [sc[0] + 5.8, sc[1] - 1.6], [sc[0] + 1.6, sc[1] - 2.6]], INK, { ns: true });
          k.path(`M${r1(sc[0] + 5.4)} ${r1(sc[1] + 0.6)}A5.4 5.4 0 0 1 ${r1(sc[0] - 4)} ${r1(sc[1] + 3.6)}`, "none", { sc: INK, sw: 1.8 });
          k.poly([[sc[0] - 5.6, sc[1] + 6], [sc[0] - 5.8, sc[1] + 1.6], [sc[0] - 1.6, sc[1] + 2.6]], INK, { ns: true });
        });
      });
      // the faucet over a pail: test coins drip from the tap
      const fp = P(32, 26, 0);
      k.line([fp, [fp[0], fp[1] - 28]], C.steelD, 2.6);
      k.line([[fp[0], fp[1] - 26], [fp[0] - 9, fp[1] - 26], [fp[0] - 9, fp[1] - 22]], STEEL.l, 3);
      k.circ(fp[0] - 1, fp[1] - 30, 2.6, C.red, { sw: 1 });
      const pail = k.cyl(26, 32, 0, 5, 7, STEEL, { cap: "#3a4032" });
      k.flat(() => memeCoin(k, pail.top[0], pail.top[1] + 0.5, 2.8, "dog", { nol: true, sw: 0.6 }));
      k.g("anim-roll", () => memeCoin(k, fp[0] - 9, fp[1] - 19, 2.6, "frog"), { st: "--rx:0px;--ry:9px;animation-duration:1.8s" });
      // on hover: coins hop from jar to jar (a swap)
      const h1 = P(-30, -1, 22), h2 = P(16, -7, 22);
      k.g("act-hop", () => memeCoin(k, h1[0], h1[1] - 4, 3.2, "frog"));
      k.g("act-hop", () => memeCoin(k, h2[0], h2[1] - 4, 3.2, "cat"), { st: "animation-delay:-.35s" });
    },
  },

  arcade: {
    name: "Send Arcade",
    region: "town",
    concept: "A giant slot machine as a building: a plum cabinet under a gold marquee arch of chasing bulbs, three reels showing the $SEND coin, the rocket and a lucky seven, a tray of $SEND coins below, and a big lever with a red ball on its side.",
    size: [260, 360], plate: [90, 88], mass: [44, 32, 90], wall: "#4a2a6e",
    css: `.anim-arcade-reel{animation:arcade-reel 5s cubic-bezier(.5,0,.3,1) infinite}
@keyframes arcade-reel{0%,70%{transform:translateY(0)}86%,100%{transform:translateY(-22.5px)}}
${hot(".anim-arcade-reel")}{animation:arcade-reel .5s linear infinite}
.act-arcade-pull{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-arcade-pull")}{animation:arcade-pull 1.2s ease-in-out infinite}
@keyframes arcade-pull{0%,100%{transform:rotate(0)}30%,55%{transform:rotate(38deg)}}
.anim-arcade-chase{animation:arcade-chase 1s steps(1,end) infinite}
@keyframes arcade-chase{0%{opacity:1}50%{opacity:.12}}`,
    body(k) {
      const PLUM = mat("#5a2f86", 0.24, 0.36);
      const cab = k.box(-26, -18, 0, 42, 30, 58, PLUM);
      k.flat(() => {
        k.fq(cab.L, 0, 0, 42, 3, INK, { ns: true, op: 0.5 });
        k.fq(cab.R, 0, 0, 30, 3, INK, { ns: true, op: 0.5 });
        k.fstroke(cab.L, [[1.5, 3], [1.5, 57]], C.pink, 1.6);
        k.fstroke(cab.L, [[40.5, 3], [40.5, 57]], C.pink, 1.6);
      });
      // the marquee arch: gold, with chasing bulbs round its edge
      const prof = Array.from({ length: 13 }, (_, i) => { const a = Math.PI - (i / 12) * Math.PI; return [-5 + 21 * Math.cos(a), 58 + 17 * Math.sin(a)]; });
      const front = k.prismY(prof, -18, 12, GOLD);
      const rim = Array.from({ length: 15 }, (_, i) => { const a = Math.PI - ((i + 0.5) / 15) * Math.PI; return front(-5 + 18 * Math.cos(a), 58 + 14 * Math.sin(a)); });
      const inner = Array.from({ length: 13 }, (_, i) => { const a = Math.PI - (i / 12) * Math.PI; return front(-5 + 14 * Math.cos(a), 59 + 10 * Math.sin(a)); });
      k.poly(inner, "#2a1640", { sw: 1.2 });
      const sb = front(-5, 64);
      k.sendCoin(sb[0], sb[1], 6.4);
      k.flat(() => rim.forEach((p, i) => k.circ(p[0], p[1], 1.8, i % 2 ? C.lime2 : C.pink, { sc: INK, sw: 0.7 })));
      k.g("anim-arcade-chase", () => rim.forEach((p, i) => { if (i % 2) k.circ(p[0], p[1], 3.6, "#f4ffcc", { ns: true, nol: true, op: 0.6 }); }));
      k.g("anim-arcade-chase", () => rim.forEach((p, i) => { if (!(i % 2)) k.circ(p[0], p[1], 3.6, "#ffd0f0", { ns: true, nol: true, op: 0.6 }); }), { st: "animation-delay:-.5s" });
      // the reels: three windows, each rolling its symbols
      const F = cab.L;
      k.fq(F, 4, 26, 38, 46, C.gold, { sw: 1.4 });
      const sym = (i, cxp, cyp) => {
        const kind = i % 3;
        if (kind === 0) k.sendCoin(cxp, cyp, 3.6, { nol: true, sw: 0.8 });
        else if (kind === 1) k.rocket(cxp, cyp + 1, 2.6, { flame: false, deg: 30 });
        else k.flat(() => k.path(`M${r1(cxp - 3)} ${r1(cyp - 4)}L${r1(cxp + 3.4)} ${r1(cyp - 4)}L${r1(cxp - 0.6)} ${r1(cyp + 4.4)}L${r1(cxp - 3)} ${r1(cyp + 4.4)}L${r1(cxp + 0.2)} ${r1(cyp - 1.6)}L${r1(cxp - 3)} ${r1(cyp - 1.6)}Z`, C.red, { sc: INK, sw: 0.7 }));
      };
      for (let j = 0; j < 3; j++) {
        const u0 = 6 + j * 10.7, u1 = u0 + 9.4;
        const win = [F(u0, 28), F(u1, 28), F(u1, 44), F(u0, 44)];
        k.shaded(`M${win.map((p) => r1(p[0]) + " " + r1(p[1])).join("L")}Z`, "#fff6e6", () => {
          k.g("anim-arcade-reel", () => {
            for (let i = -1; i < 5; i++) { const c = F((u0 + u1) / 2, 36 - i * 7.5); sym(i + j + 3, c[0], c[1]); }
          }, { st: `animation-delay:-${(j * 0.25).toFixed(2)}s` });
        });
      }
      k.flat(() => k.fstroke(F, [[5, 36], [37, 36]], C.red, 1, { op: 0.8 }));
      // buttons, the coin slot and the payout tray
      [[10, C.lime2], [17, C.gold], [24, C.pink]].forEach(([u, c]) => { const p = F(u, 21); k.ell(p[0], p[1], 2.6, 1.6, c, { sw: 0.9 }); });
      k.fq(F, 30, 18, 35, 23, INK);
      k.fq(F, 31.6, 19, 33.4, 22, C.gold, { ns: true });
      const tr = k.box(-20, 12, 2, 28, 5, 6, GOLD);
      k.flat(() => k.fq(tr.L, 2, 1.5, 26, 5, INK, { ns: true, op: 0.6 }));
      for (const [u, dv] of [[6, 0], [11, 1], [16, 0], [21, 0.6]]) { const c = tr.T(u, 2.5); k.sendCoin(c[0], c[1] - dv, 2.8, { nol: true, sw: 0.7 }); }
      // the lever (it pulls on hover)
      const lv = P(16, -6, 28);
      k.box(16, -10, 22, 4, 8, 8, STEEL);
      k.g("act-arcade-pull", () => {
        k.line([[lv[0] + 3, lv[1]], [lv[0] + 10, lv[1] - 30]], STEEL.l, 2.8);
        k.circ(lv[0] + 10.5, lv[1] - 32, 4.4, C.red, { sw: 1.3 });
        k.flat(() => k.circ(lv[0] + 9, lv[1] - 33.6, 1.4, "#ffffff", { ns: true, op: 0.8 }));
      });
      // a stool and a player out front
      k.cyl(-8, 26, 0, 3.4, 8, INKW, { cap: C.pink });
      const pl = P(2, 30, 0);
      person(k, pl[0], pl[1], 1, C.lime2, SKIN[3], { hair: "#5a3a22" });
    },
  },

  ghosts: {
    name: "Ghost Gallery",
    region: "town",
    concept: "A crooked little violet museum with a mansard roof and a leaning tower, its arched windows glowing lime with friendly ghosts peeking out. A ghost floats in a glass case out front, portraits of the collection hang on its side, and more friendly ghosts drift round the roof.",
    size: [270, 340], plate: [90, 88], mass: [48, 38, 64], wall: "#7d68a8",
    body(k) {
      const V = mat("#7d68a8", 0.22, 0.36), RF = mat("#3b2a6e", 0.26, 0.36);
      const b = k.box(-30, -26, 0, 46, 38, 28, V);
      k.flat(() => {
        k.fq(b.L, 0, 0, 46, 3, shd(V.l, 0.3), { ns: true });
        k.fq(b.R, 0, 0, 38, 3, shd(V.r, 0.3), { ns: true });
        for (let v = 7; v < 28; v += 7) { k.fstroke(b.L, [[0, v], [46, v]], shd(V.l, 0.15), 1, { op: 0.7 }); k.fstroke(b.R, [[0, v], [38, v]], shd(V.r, 0.15), 1, { op: 0.7 }); }
      });
      // the mansard roof with dormers
      k.hip(-30, -26, 28, 46, 38, 20, RF, { ov: 3 });
      for (const u of [8, 28]) {
        const d = k.box(-30 + u, 6, 31, 9, 6, 9, V);
        k.gableY(-30 + u, 6, 40, 9, 6, 5, RF, V, { ov: 1, rows: [] });
        k.fq(d.L, 2, 1, 7, 7, C.lime2, { sw: 1 });
      }
      // the leaning tower with a ghost weathervane
      k.cyl(25, -17, 0, 8, 58, V, { bands: [0.5], bandColor: shd(V.l, 0.3) });
      const ap = k.cone(25, -17, 58, 10, 26, RF, { curve: 0.4, brim: 1.5 });
      const tw = P(25, -17, 40);
      const TF = (u, v) => [tw[0] - 3 + u, tw[1] - v];
      k.win(TF, 0, 0, 6, 8, { glass: C.lime2, frame: INK, arch: true, halo: false, plain: true });
      k.line([ap, [ap[0] + 3, ap[1] - 12]], INK, 1.6);
      ghost(k, ap[0] + 4, ap[1] - 16, 3.6, { sw: 1 });
      // lime-lit arched windows, a ghost peeking from each
      for (const u of [4, 32]) {
        k.win(b.L, u, 8, 9, 13, { glass: C.lime2, frame: INK, arch: true, haloOp: 0.4, plain: true });
        const g = b.L(u + 4.5, 13);
        ghost(k, g[0], g[1], 2.6, { sw: 0.9 });
      }
      // the arched door, glowing
      k.farch(b.L, 17.5, 0, 11, 17, INK);
      k.farch(b.L, 19, 0, 8, 15, "#2a1d33", { ns: true });
      k.g("act-rise", () => { const g = b.L(23, 8); ghost(k, g[0], g[1], 5); }, { st: "animation-duration:1.4s" });
      // the collection: portraits on the side wall
      for (const [u, c] of [[3, C.lime2], [13, C.gold]]) {
        k.fq(b.R, u, 9, u + 8, 22, C.gold, { sw: 1.2 });
        k.fq(b.R, u + 1.2, 10.4, u + 6.8, 20.6, "#2a1d33", { ns: true });
        const g = b.R(u + 4, 15.5);
        k.flat(() => ghost(k, g[0], g[1], 2.4, { cheek: c, sw: 0.7 }));
      }
      // the glass case out front
      const cs = k.box(16, 18, 0, 12, 12, 8, mat("#2a1d33", 0.2, 0.3));
      k.poly([P(16, 30, 8), P(28, 30, 8), P(28, 30, 24), P(16, 30, 24)], "#d8f4ff", { op: 0.35, sw: 1.2 });
      k.poly([P(28, 30, 8), P(28, 18, 8), P(28, 18, 24), P(28, 30, 24)], "#b8dcf0", { op: 0.3, sw: 1.2 });
      const gc = P(22, 24, 16);
      ghost(k, gc[0], gc[1], 4, { sw: 1 });
      k.poly([P(16, 18, 24), P(28, 18, 24), P(28, 30, 24), P(16, 30, 24)], "#e8f7ff", { op: 0.45, sw: 1.2 });
      k.flat(() => { k.stroke([P(17.5, 30, 10), P(17.5, 30, 22)], "#ffffff", 1.4, { op: 0.8 }); k.fq(cs.L, 2, 2, 10, 5, C.gold, { ns: true }); });
      // friendly ghosts drifting round the roof (they hop on hover)
      const g1 = P(-30, -6, 54), g2 = P(-6, -30, 70);
      k.g("anim-bob act-hop", () => ghost(k, g1[0] - 6, g1[1] - 4, 8.4), { st: "animation-duration:3.6s" });
      k.g("anim-float act-hop", () => ghost(k, g2[0] + 2, g2[1] - 6, 6.8), { st: "animation-delay:-1.4s" });
      k.g("anim-glow", () => { const c = b.L(23, 8); k.glow(c[0], c[1], 10, 12, C.lime2, 0.55); }, { st: "animation-duration:3.2s" });
    },
  },

  lodge: {
    name: "Moderators' Lodge",
    region: "town",
    concept: "A timber watch-house with a lookout tower whose lantern sweeps the town, a gold sheriff's star on its gable, a strike board of three slots (two red strikes, one to go) and a curtained window for hidden posts. A giant gavel stands ready on its sound block and bangs on hover.",
    size: [270, 360], plate: [90, 88], mass: [44, 36, 60], wall: "#c98a52",
    css: `.act-lodge-bang{transform-box:fill-box;transform-origin:50% 50%}
${hot(".act-lodge-bang")}{animation:lodge-bang 1s cubic-bezier(.5,0,.6,1) infinite}
@keyframes lodge-bang{0%,20%{transform:rotate(0)}55%{transform:rotate(30deg)}66%{transform:rotate(0)}72%{transform:rotate(5deg)}78%,100%{transform:rotate(0)}}`,
    body(k) {
      const ROOF = mat("#3d5a3a", 0.26, 0.36);
      // the lookout tower (back)
      const tw = k.box(-8, -42, 0, 14, 14, 60, WOODD);
      k.flat(() => { for (let v = 6; v < 60; v += 6) { k.fstroke(tw.L, [[0, v], [14, v]], shd(WOODD.l, 0.25), 1); k.fstroke(tw.R, [[0, v], [14, v]], shd(WOODD.r, 0.25), 1); } });
      const lc = k.box(-10, -44, 60, 18, 18, 12, mat("#2b3125", 0.2, 0.3));
      k.fq(lc.L, 2, 2, 16, 10, "#f4ffcc", { sw: 1 });
      k.fq(lc.R, 2, 2, 16, 10, "#d8f070", { sw: 1 });
      const lamp = lc.L(9, 6);
      k.glow(lamp[0] + 6, lamp[1], 14, 10, C.lime2, 0.7, { cls: "anim-glow" });
      k.hip(-10, -44, 72, 18, 18, 10, ROOF, { ov: 2.5 });
      // the lantern's beam sweeps the town
      k.g("anim-sweep", () => {
        const o = [lamp[0] + 8, lamp[1]];
        k.poly([o, [o[0] + 62, o[1] - 20], [o[0] + 66, o[1] + 4]], C.lime2, { nol: true, ns: true, op: 0.22 });
        k.poly([o, [o[0] + 62, o[1] - 12], [o[0] + 64, o[1] - 2]], "#f4ffcc", { nol: true, ns: true, op: 0.3 });
      }, { st: "transform-origin:0% 50%;animation-duration:6s" });
      // the cabin: logs, a green gable roof, the star on its gable
      const b = k.box(-30, -24, 0, 44, 36, 24, WOOD);
      k.flat(() => { for (let v = 4; v < 24; v += 4) { k.fstroke(b.L, [[0, v], [44, v]], shd(WOOD.l, 0.28), 1.2); k.fstroke(b.R, [[0, v], [36, v]], shd(WOOD.r, 0.28), 1.2); } });
      k.gableX(-30, -24, 24, 44, 36, 16, ROOF, WOOD, { ov: 4 });
      const sc = P(14, -6, 32);
      k.poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i / 10) * TAU, rr = i % 2 ? 2.6 : 6; return [sc[0] + rr * Math.cos(a), sc[1] + rr * Math.sin(a)]; }), C.gold, { sw: 1.2 });
      // the strike board: two red strikes, one slot to go (it shakes on hover)
      k.g("act-shake", () => {
        k.fq(b.L, 4, 8, 22, 18, INKD.l, { sw: 1.2 });
        k.flat(() => {
          k.fq(b.L, 4, 17, 22, 18, C.gold, { ns: true });
          [6, 12, 18].forEach((u, i) => {
            const c = b.L(u + 1, 12.5);
            k.circ(c[0], c[1], 2.6, i < 2 ? "#3a1416" : "#3a4032", { ns: true });
            if (i < 2) { k.stroke([[c[0] - 1.8, c[1] - 1.8], [c[0] + 1.8, c[1] + 1.8]], C.red, 1.4); k.stroke([[c[0] + 1.8, c[1] - 1.8], [c[0] - 1.8, c[1] + 1.8]], C.red, 1.4); }
          });
        });
      });
      // the door, and a curtained window (hidden posts)
      k.fq(b.L, 28, 0, 37, 15, WOODD.l);
      k.flat(() => k.fcirc(b.L, 35, 7, 0.9, C.gold, { ns: true }));
      k.win(b.R, 10, 8, 12, 9, { glass: "#ffe9a8", frame: WOODD.l, plain: true, haloOp: 0.35 });
      k.flat(() => { k.fpoly(b.R, [[10, 8], [17, 8], [14, 17], [10, 17]], C.pink, { ns: true, op: 0.9 }); k.fstroke(b.R, [[10, 17.3], [22, 17.3]], WOODD.l, 1.2); });
      // the giant gavel on its sound block (it bangs on hover)
      k.cyl(26, 20, 0, 9, 5, WOODD, { cap: lit(WOODD.l, 0.2) });
      const hb = P(26, 20, 5);
      k.g("act-lodge-bang", () => {
        const hc = [hb[0] - 3, hb[1] - 12], pv = [hc[0] + 32, hc[1] - 17];
        const L = Math.hypot(pv[0] - hc[0], pv[1] - hc[1]), d = [(pv[0] - hc[0]) / L, (pv[1] - hc[1]) / L], n = [-d[1], d[0]];
        k.pivot(pv[0], pv[1], L + 12);
        k.line([[hc[0] + d[0] * 6, hc[1] + d[1] * 6], pv], WOODD.l, 4);
        k.circ(pv[0], pv[1], 2.8, WOODD.l, { sw: 1 });
        const q = (a, b) => [hc[0] + n[0] * a + d[0] * b, hc[1] + n[1] * a + d[1] * b];
        k.poly([q(-13, -7), q(13, -7), q(13, 7), q(-13, 7)], C.gold, { sw: 1.6 });
        k.flat(() => { for (const a of [-8.5, 8.5]) k.stroke([q(a, -7), q(a, 7)], C.goldD, 2.2); k.stroke([q(-12, -5), q(12, -5)], C.goldL, 1.4, { op: 0.8 }); });
      });
    },
  },

  kiosk: {
    name: "SendRH.com Kiosk",
    region: "town",
    concept: "A round info booth with a lime dome and a big info sign, posters of the website's tools (scanner, tracker, market, charts) round its drum, and a tall signpost whose lime arrow, carrying the Send rocket, points east off the map to SendRH.com.",
    size: [270, 340], plate: [88, 88], mass: [40, 40, 60], wall: "#2b3125",
    css: `.anim-kiosk-chev{animation:kiosk-chev 1.8s steps(1,end) infinite;opacity:.25}
@keyframes kiosk-chev{0%,33%{opacity:1}34%,100%{opacity:.25}}
.act-kiosk-go{transform-box:fill-box}
${hot(".act-kiosk-go")}{animation:kiosk-go .8s ease-in-out infinite alternate}
@keyframes kiosk-go{from{transform:translateX(0)}to{transform:translateX(7px)}}`,
    body(k) {
      const cx = -6, cy = 2;
      k.slab(cx, cy, 0, 24, 4, INKW, { top: "#4a5142" });
      const dr = k.cyl(cx, cy, 4, 16, 30, INKW, { bands: [0.12, 0.92], bandColor: C.lime2, bandW: 1.6, nocap: true });
      const [bx, by] = P(cx, cy, 4), R = dr.R;
      // the counter window, and the tools' posters round the drum
      k.poly([[bx - 8, by - 10], [bx + 8, by - 10], [bx + 8, by - 24], [bx - 8, by - 24]], "#ffe9a8", { sw: 1.2 });
      k.flat(() => k.poly([[bx - 8, by - 22], [bx + 8, by - 22], [bx + 8, by - 24], [bx - 8, by - 24]], C.lime2, { ns: true }));
      const poster = (x, kind) => {
        const y0 = by - 10, y1 = by - 25, w = 4.6;
        k.poly([[x - w, y0], [x + w, y0], [x + w, y1], [x - w, y1]], "#f4f7ff", { sw: 1 });
        const c = [x, (y0 + y1) / 2];
        k.flat(() => {
          if (kind === 0) { k.circ(c[0] - 0.6, c[1] - 1, 2.4, "none", { sc: INK, sw: 1.1 }); k.stroke([[c[0] + 1.2, c[1] + 0.8], [c[0] + 3, c[1] + 3]], INK, 1.4); }
          else if (kind === 1) { k.circ(c[0], c[1], 3, "none", { sc: C.limeD, sw: 0.9 }); k.circ(c[0], c[1], 1.4, "none", { sc: C.limeD, sw: 0.9 }); k.stroke([[c[0], c[1]], [c[0] + 2.4, c[1] - 1.8]], INK, 1); }
          else if (kind === 2) { for (const [dx, h] of [[-2.4, 2], [0, 3.6], [2.4, 5]]) k.stroke([[c[0] + dx, c[1] + 3], [c[0] + dx, c[1] + 3 - h]], C.limeD, 1.6); }
          else k.stroke([[c[0] - 3.4, c[1] + 2.4], [c[0] - 1, c[1]], [c[0] + 0.6, c[1] + 1.2], [c[0] + 3.4, c[1] - 2.6]], C.pink, 1.2);
        });
      };
      poster(bx - R * 0.78, 0);
      poster(bx + R * 0.78, 2);
      // the lime dome and the info sign
      k.dome(cx, cy, 34, 17, 13, LIME);
      const top = P(cx, cy, 34);
      k.line([[top[0], top[1] - 12], [top[0], top[1] - 26]], INKW.l, 2.2);
      const ic = [top[0], top[1] - 34];
      k.circ(ic[0], ic[1], 8.4, C.lime2, { sw: 1.5 });
      k.flat(() => {
        k.circ(ic[0], ic[1] - 3.6, 1.5, INK, { ns: true });
        k.poly([[ic[0] - 1.4, ic[1] - 1], [ic[0] + 1.4, ic[1] - 1], [ic[0] + 1.4, ic[1] + 4.6], [ic[0] - 1.4, ic[1] + 4.6]], INK, { ns: true });
        k.circ(ic[0] - 3, ic[1] - 4.4, 1.4, "#ffffff", { ns: true, op: 0.8 });
      });
      // the signpost: an arrow pointing east, off the map, to SendRH.com
      const sp = P(26, -22, 0), H = 96;
      k.line([sp, [sp[0], sp[1] - H]], INKW.l, 3);
      k.circ(sp[0], sp[1] - H - 2, 2.4, C.gold);
      k.g("act-kiosk-go", () => {
        const y = sp[1] - H + 10, x0 = sp[0] - 12, x1 = sp[0] + 40;
        k.poly([[x0, y], [x1 - 10, y - 2], [x1 - 10, y - 8], [x1 + 6, y + 4], [x1 - 10, y + 16], [x1 - 10, y + 10], [x0, y + 12]], C.lime2, { sw: 1.6 });
        k.flat(() => k.poly([[x0, y + 8], [x1 - 10, y + 7], [x1 - 10, y + 10], [x0, y + 12]], C.limeD, { ns: true }));
        k.rocket(x0 + 8, y + 5.5, 4.2, { flame: false, deg: 90 });
        for (let i = 0; i < 3; i++) {
          const cxp = x0 + 20 + i * 7;
          k.g("anim-kiosk-chev", () => k.flat(() => k.stroke([[cxp - 2, y - 0.6], [cxp + 2, y + 5], [cxp - 2, y + 10.6]], INK, 2.2)), { st: `animation-delay:${(i * 0.6).toFixed(1)}s` });
        }
        // a gold board under it: the site's name, drawn as a lime S and bars
        const yb = y + 20;
        k.poly([[x0 + 4, yb], [x1 - 6, yb - 1.5], [x1 - 6, yb + 8], [x0 + 4, yb + 9.5]], C.gold, { sw: 1.3 });
        k.flat(() => {
          k.sendCoin(x0 + 10, yb + 4.5, 3.2, { nol: true, sw: 0.8 });
          for (const [u0, u1] of [[16, 30], [32, 38]]) k.stroke([[x0 + u0, yb + 4.6 - u0 * 0.03], [x0 + u1, yb + 4.6 - u1 * 0.03]], INK, 2);
        });
      });
      // a bench by the booth
      k.box(14, 16, 4, 16, 5, 2, WOOD);
      for (const dx of [-6, 6]) k.line([P(22 + dx, 18, 0), P(22 + dx, 18, 4)], INK, 1.6);
      k.box(14, 16, 6, 16, 1.5, 6, WOOD);
    },
  },

  season: {
    name: "Season Hall",
    region: "town",
    concept: "A season-pass trophy tower: a cream hall whose side carries the 13-week track (lime lights for the weeks gone, the next one blinking, a gold star at week 13), a two-step ink podium on its roof, and a giant gold trophy cup with a $SEND coin on its bowl. A plinth shows the week's item (a party hat, floating) beside a stack of $SEND, the season pot.",
    size: [260, 320], plate: [92, 88], mass: [52, 44, 60], wall: "#f2efe2",
    css: `.anim-season-next{animation:season-next 1.6s steps(1,end) infinite}
@keyframes season-next{0%,49%{opacity:1}50%,100%{opacity:.25}}
.act-season-cup{transform-box:fill-box;transform-origin:50% 100%}
${hot(".act-season-cup")}{animation:season-cup .9s cubic-bezier(.3,1.6,.5,1) infinite alternate}
@keyframes season-cup{from{transform:translateY(0) scale(1)}to{transform:translateY(-9px) scale(1.05)}}`,
    body(k) {
      // the hall
      const b = k.box(-28, -30, 0, 52, 44, 24, CREAM);
      k.box(-30, -32, 24, 56, 48, 4, INKW, { rim: true });
      k.flat(() => {
        k.fq(b.L, 0, 0, 52, 2.5, shd(CREAM.l, 0.25), { ns: true });
        k.fq(b.R, 0, 0, 44, 2.5, shd(CREAM.r, 0.25), { ns: true });
        k.fstroke(b.L, [[0, 21], [52, 21]], C.gold, 2);
        k.fstroke(b.R, [[0, 21], [44, 21]], C.goldD, 2);
      });
      // the door under a gold arch, and two windows
      k.farch(b.L, 19, 0, 15, 17, C.gold);
      k.farch(b.L, 21, 0, 11, 14.5, "#ffe9a8", { ns: true });
      k.flat(() => k.fstroke(b.L, [[26.5, 0], [26.5, 13]], C.goldD, 1.1));
      k.win(b.L, 5, 8, 9, 9, { glass: "#bfe3ff", frame: INKW.l, haloOp: 0.3 });
      k.win(b.L, 39, 8, 9, 9, { glass: "#bfe3ff", frame: INKW.l, haloOp: 0.3 });
      // the season-pass track on the side: thirteen weeks, lit to the next one, a gold star at the end
      k.fq(b.R, 3, 7, 41, 16, INKD.l);
      for (let w = 0; w < 13; w++) {
        const u = 4.3 + w * 2.85;
        if (w < 7) k.fq(b.R, u, 9, u + 2.2, 14, C.lime2, { ns: true });
        else if (w === 7) k.g("anim-season-next", () => k.fq(b.R, u, 9, u + 2.2, 14, C.lime2, { ns: true }));
        else if (w < 12) k.fq(b.R, u, 9, u + 2.2, 14, "#3a4232", { ns: true });
      }
      k.flat(() => {
        const st = b.R(39, 11.5);
        k.poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 1.5 : 3.4; return [st[0] + r * Math.cos(a), st[1] + r * Math.sin(a)]; }), C.gold, { ns: true });
      });
      // the podium: two ink steps with lime neon edges
      const s1 = k.box(-19, -23, 28, 34, 30, 12, INKW);
      const s2 = k.box(-13, -17, 40, 22, 18, 10, INKD);
      k.flat(() => {
        k.stroke([s1.L(0, 12), s1.L(34, 12), s1.R(30, 12)], C.lime2, 1.6);
        k.stroke([s2.L(0, 10), s2.L(22, 10), s2.R(18, 10)], C.lime2, 1.6);
        for (const [F, len] of [[s1.L, 34], [s1.R, 30]]) for (let u = 4; u < len - 2; u += 6) k.fq(F, u, 4, u + 3, 7, C.gold, { ns: true, op: 0.85 });
      });
      // the trophy: it hops on hover
      const [tx, ty] = P(-2, -8, 50);
      k.glow(tx, ty - 34, 30, 26, C.gold, 0.5, { cls: "anim-glow" });
      k.g("act-season-cup", () => {
        // foot and stem
        k.poly([[tx - 13, ty], [tx + 13, ty], [tx + 10, ty - 6], [tx - 10, ty - 6]], GOLD.r, { sw: 1.4 });
        k.flat(() => k.poly([[tx - 13, ty], [tx - 1, ty], [tx - 1, ty - 6], [tx - 10, ty - 6]], GOLD.l, { ns: true }));
        k.poly([[tx - 3.4, ty - 6], [tx + 3.4, ty - 6], [tx + 2.6, ty - 18], [tx - 2.6, ty - 18]], GOLD.l, { sw: 1.2 });
        k.ell(tx, ty - 18, 7, 2.6, GOLD.t, { sw: 1.1 });
        // the handles
        for (const sx of [-1, 1]) k.line([[tx + sx * 17, ty - 52], [tx + sx * 27, ty - 50], [tx + sx * 28, ty - 38], [tx + sx * 17, ty - 30]], C.gold, 3.4);
        // the bowl
        const top = ty - 56, bot = ty - 20, R = 20;
        const bowl = `M${r1(tx - R)} ${r1(top)}Q${r1(tx - R)} ${r1(bot - 4)} ${r1(tx - 3)} ${r1(bot)}L${r1(tx + 3)} ${r1(bot)}Q${r1(tx + R)} ${r1(bot - 4)} ${r1(tx + R)} ${r1(top)}A${r1(R)} ${r1(R / 3.2)} 0 0 1 ${r1(tx - R)} ${r1(top)}Z`;
        k.shaded(bowl, GOLD.l, () => {
          k.poly([[tx + R * 0.3, top - 8], [tx + R * 1.2, top - 8], [tx + R * 1.2, bot + 4], [tx + R * 0.3, bot + 4]], GOLD.r, { ns: true });
          k.poly([[tx - R * 0.74, top], [tx - R * 0.5, top], [tx - R * 0.18, bot], [tx - R * 0.34, bot]], GOLD.hi, { ns: true, op: 0.7 });
        }, { sw: 1.6 });
        k.ell(tx, top, R, R / 3.2, shd(C.gold, 0.45), { sw: 1.4 });
        k.flat(() => k.ell(tx + 2, top + 1.4, R * 0.8, R / 4.4, shd(C.gold, 0.62), { ns: true }));
        k.sendCoin(tx - 1, ty - 37, 7.2, { sw: 1.2 });
      });
      k.spark(tx - 14, ty - 60, 4, "#fff8dc");
      k.spark(tx + 19, ty - 44, 3, "#fff8dc");
      // the hover's confetti over the cup
      k.g("act-show", () => {
        for (const [dx, dy, c] of [[-24, -74, C.lime2], [-8, -84, C.pink], [10, -80, C.cyan], [26, -70, C.gold], [0, -92, C.lime2]]) {
          k.flat(() => k.poly([[tx + dx - 2, ty + dy], [tx + dx + 2, ty + dy - 1.4], [tx + dx + 2.6, ty + dy + 1.6], [tx + dx - 1.4, ty + dy + 3]], c, { ns: true }));
        }
      });
      // a lime pennant on the hall's back corner
      k.flag(22, -30, 28, 30, C.lime2, { pennant: true, w: 16, h: 10, emblem: C.gold, pole: INKW.l });
      // the plinth with the week's item: a party hat that floats
      const pl = k.box(28, 10, 0, 10, 10, 10, INKW);
      k.flat(() => k.fstroke(pl.L, [[0, 8.5], [10, 8.5]], C.lime2, 1.4));
      const ph = P(33, 15, 12);
      k.glow(ph[0], ph[1] - 4, 10, 8, C.pink, 0.45);
      k.g("anim-float", () => {
        k.poly([[ph[0] - 5.5, ph[1] - 2], [ph[0] + 5.5, ph[1] - 2], [ph[0], ph[1] - 17]], C.pink, { sw: 1.3 });
        k.flat(() => {
          k.stroke([[ph[0] - 3.6, ph[1] - 6.5], [ph[0] + 3.6, ph[1] - 6.5]], C.gold, 1.2);
          k.stroke([[ph[0] - 1.8, ph[1] - 11.5], [ph[0] + 1.8, ph[1] - 11.5]], C.lime2, 1.2);
        });
        k.circ(ph[0], ph[1] - 18, 2.4, C.lime2, { sw: 1 });
      });
      // the season pot: a stack of $SEND by the door
      k.coinStack(36, -14, 0, 4, 5);
    },
  },
};
