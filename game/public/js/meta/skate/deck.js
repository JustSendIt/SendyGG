// Your skateboard's look (Sendy Skate, UNIVERSE.md "Sendy Skate"): the deck's graphic, drawn here on a canvas, and the
// colours of the deck, its two inks, the grip tape, the wheels and the trucks, every one yours to pick. One look, kept in
// this browser (send.skate.board), the same at /skate and on the Universe's skate island, and sent to the players skating
// with you (the server checks it: game/meta/skate.mjs `lookOk`).
//
// A graphic draws on the deck's underside, W x H pixels (the nose at the top), with your three colours: c.base (the
// deck), c.ink, c.ink2; rand() is seeded per graphic so it draws the same every time. The set is thirty paintings of
// Sendy, each in a different art style from history: a studio render of the toy, cave painting, Egyptian wall painting,
// Greek black-figure, Byzantine mosaic, an illuminated page, stained glass, ink wash, woodblock, a sketchbook codex,
// Baroque oil, Impressionism, Art Nouveau, Fauvism, Cubism, woodcut, Constructivism, Bauhaus, Art Deco, Surrealism, Pop
// Art, a psychedelic poster, Op Art, Swiss type, tattoo flash, pixel art, synthwave, wildstyle graffiti, vaporwave and
// manga. Sendy is always the game's own Sendy (sendyParts / sendy below). Every composition is our own: no one else's
// artworks, characters, logos or names.

const HEX = /^#[0-9a-f]{6}$/i;
export const LOOK_KEYS = ["base", "ink", "ink2", "grip", "wheels", "trucks"];
export const DEFAULT_LOOK = { graphic: "studio", base: "#1f1238", ink: "#9ee81f", ink2: "#00e5ff", grip: "#141414", wheels: "#f4f6f0", trucks: "#b9bec7" };
/** Colour swatches the picker offers first (any colour can still be picked). */
export const SWATCHES = ["#9ee81f", "#c6f000", "#00e5ff", "#ffb340", "#f4f6f0", "#1f1238", "#141414", "#ff5a3c", "#7a5cff", "#2ad18f", "#ffd84a", "#3a7bff", "#b9bec7", "#8b5a2b", "#ff8fc7", "#6b6f78"];

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const hash = (str) => [...str].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

// --- the drawing kit ----------------------------------------------------------------------------------------------------
// Every graphic draws in the deck's own size (W wide, H tall; u = W / 120, so a line is as thick on a phone's thumbnail as
// on the board's texture), in your three colours and mixes of them: c.base tints the ground or the frame, c.ink and
// c.ink2 are the accents. Sendy keeps his own lime.
const TAU = Math.PI * 2;
const FONT = '"Arial Black", "Arial Rounded MT Bold", Impact, "Inter", "Helvetica Neue", Arial, sans-serif';
const INK = "#101014";
function rgbOf(h) {
  const n = parseInt(String(h).slice(1), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** a, b: #rrggbb; t 0..1 → the colour between them. */
function mix(a, b, t) {
  const A = rgbOf(a), B = rgbOf(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
const alpha = (h, a) => { const [r, g, b] = rgbOf(h); return `rgba(${r},${g},${b},${a})`; };
const dark = (h, t = 0.5) => mix(h, "#000000", t);
const light = (h, t = 0.5) => mix(h, "#ffffff", t);
/** True for a light colour (so what's drawn on it goes dark). */
const isLight = (h) => { const [r, g, b] = rgbOf(h); return r * 0.3 + g * 0.59 + b * 0.11 > 150; };
function glow(g, col, blur) { g.shadowColor = col; g.shadowBlur = blur; }
function noGlow(g) { g.shadowBlur = 0; g.shadowColor = "transparent"; }
function ring(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.stroke(); }
function disc(g, x, y, r) { g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.fill(); }
function oval(g, x, y, rx, ry, rot = 0) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU); }
function seg(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
function path(g, pts, close = true) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); }
function poly(g, pts) { path(g, pts); g.fill(); }
function ngon(n, x, y, R, rot = -Math.PI / 2) { return Array.from({ length: n }, (_, i) => [x + Math.cos(rot + (i * TAU) / n) * R, y + Math.sin(rot + (i * TAU) / n) * R]); }
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
/** A star of n points, radii r1 (out) and r2 (in). */
function starPts(x, y, r1, r2, n = 5, rot = -Math.PI / 2) { return Array.from({ length: n * 2 }, (_, i) => { const R = i % 2 ? r2 : r1, a = rot + (i * Math.PI) / n; return [x + Math.cos(a) * R, y + Math.sin(a) * R]; }); }
/** A filled shape with the street's thick black outline. */
function inked(g, fill, lw) { g.fillStyle = fill; g.fill(); g.strokeStyle = INK; g.lineWidth = lw; g.lineJoin = "round"; g.stroke(); }

function dotRing(g, x, y, R, n, d) { for (let i = 0; i < n; i++) disc(g, x + Math.cos((i * TAU) / n) * R, y + Math.sin((i * TAU) / n) * R, d); }

// The walls ---------------------------------------------------------------------------------------------------------------
/** Grime and speckle over a wall: soot from the ground up, dust, chips. */
function grime(g, W, H, r, u) {
  const gr = g.createLinearGradient(0, H * 0.55, 0, H);
  gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,0.35)");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.18)" : "rgba(255,255,255,0.08)"; disc(g, r() * W, r() * H, (0.2 + r() * 0.6) * u); }
}
/** A brick wall in the deck's colour. */
function bricks(g, W, H, c, r, u) {
  const bh = 7 * u, bw = 17 * u;
  g.fillStyle = mix(c.base, "#8a8478", 0.25); g.fillRect(0, 0, W, H);
  for (let j = 0, y = 0; y < H; j++, y += bh) for (let x = j % 2 ? -bw / 2 : 0; x < W; x += bw) {
    g.fillStyle = mix(c.base, r() < 0.5 ? "#000000" : "#ffffff", r() * 0.16);
    g.fillRect(x + 0.6 * u, y + 0.6 * u, bw - 1.2 * u, bh - 1.2 * u);
    g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(x + 0.6 * u, y + 0.6 * u, bw - 1.2 * u, 0.8 * u);
  }
  grime(g, W, H, r, u);
}

// The paint ---------------------------------------------------------------------------------------------------------------
/** Paint that ran: drips down from (x, y). */
function drips(g, x, y, w, n, col, r, u, len = 22) {
  g.fillStyle = col; g.strokeStyle = col; g.lineCap = "round";
  for (let i = 0; i < n; i++) { const dx = x + r() * w, L = (4 + r() * len) * u, t = (0.8 + r() * 1.4) * u; g.lineWidth = t; seg(g, dx, y, dx, y + L); disc(g, dx, y + L, t * 0.85); }
  g.lineCap = "butt";
}
/** Spray dots round a spot, as a can spits. */
function splat(g, x, y, R, n, col, r, u) { g.fillStyle = col; for (let i = 0; i < n; i++) { const a = r() * TAU, d = R * Math.sqrt(r()); disc(g, x + Math.cos(a) * d, y + Math.sin(a) * d, (0.25 + r() * 0.9) * u); } }
/** A soft sprayed cloud of colour. */
function mist(g, x, y, R, col, a = 0.5) { const rg = g.createRadialGradient(x, y, 0, x, y, R); rg.addColorStop(0, alpha(col, a)); rg.addColorStop(1, alpha(col, 0)); g.fillStyle = rg; g.fillRect(x - R, y - R, R * 2, R * 2); }
/**
 * Graffiti letters: `text` centred at (x, y), turned by rot, as big as fits maxW × maxH (in the turned frame): a black 3D
 * block behind, a thick outline, a two-ink fill with a white shine on top, an overspray glow and drips.
 */
function piece(g, text, x, y, maxW, maxH, rot, o, r, u) {
  const { a, b, line = INK, block = INK, depth = 0.09, skew = -0.12, shine = true, drip = 4, haze = null } = o;
  g.save(); g.translate(x, y); g.rotate(rot); g.transform(1, 0, skew, 1, 0, 0);
  let px = maxH;
  g.font = `900 ${px}px ${FONT}`;
  const w = g.measureText(text).width;
  if (w > maxW) px = (px * maxW) / w;
  g.font = `900 ${px}px ${FONT}`;
  g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  const tw = Math.min(maxW, w * (px / maxH));
  if (haze) { glow(g, haze, px * 0.5); }
  const d = Math.max(2, Math.round(px * depth / (0.6 * u)));
  g.fillStyle = block; g.strokeStyle = block; g.lineWidth = px * 0.2;
  for (let k = d; k > 0; k--) { g.strokeText(text, k * 0.6 * u, k * 0.6 * u); }
  noGlow(g);
  g.strokeStyle = line; g.lineWidth = px * 0.2; g.strokeText(text, 0, 0);
  const gr = g.createLinearGradient(0, -px / 2, 0, px / 2);
  gr.addColorStop(0, light(a, 0.25)); gr.addColorStop(0.45, a); gr.addColorStop(0.55, b); gr.addColorStop(1, dark(b, 0.25));
  if (shine) { g.fillStyle = "rgba(255,255,255,0.85)"; g.fillText(text, -px * 0.03, -px * 0.05); }
  g.fillStyle = gr; g.fillText(text, 0, px * 0.02);
  g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = px * 0.025; g.lineCap = "round";
  for (let i = 0; i < 4; i++) { const sx = -tw / 2 + tw * (0.1 + r() * 0.8), sy = -px * 0.26; seg(g, sx, sy, sx + px * 0.08, sy - px * 0.03); }
  g.lineCap = "butt";
  if (drip) drips(g, -tw / 2 + tw * 0.08, px * 0.38, tw * 0.84, drip, b, r, u, 14);
  g.restore();
}
/** A quick tag: thin hand-sprayed letters, no fill. */
function tag(g, text, x, y, px, rot, col) {
  g.save(); g.translate(x, y); g.rotate(rot); g.transform(1, 0, -0.35, 1, 0, 0);
  g.font = `italic 900 ${px}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  g.strokeStyle = col; g.lineWidth = px * 0.1; g.lineJoin = "round"; g.strokeText(text, 0, 0);
  g.restore();
}
/** Plain bold text (on a sticker, a screen, a sign). */
function say(g, text, x, y, px, col, rot = 0, font = FONT) {
  g.save(); g.translate(x, y); g.rotate(rot); g.font = `900 ${px}px ${font}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = col; g.fillText(text, 0, 0); g.restore();
}
/** A comic speech bubble with its words. */
function bubble(g, x, y, w, h, tx, ty, text, px, u) {
  g.beginPath(); g.ellipse(x, y, w / 2, h / 2, 0, 0, TAU); g.moveTo(x - w * 0.12, y + h * 0.4); g.lineTo(tx, ty); g.lineTo(x + w * 0.05, y + h * 0.45);
  inked(g, "#ffffff", 1.2 * u);
  say(g, text, x, y, px, INK);
}
/** A burst behind something, like a comic's BAM. */
function burst(g, x, y, R, col, u, n = 14) { path(g, starPts(x, y, R, R * 0.7, n, 0.2)); inked(g, col, 1.2 * u); }

// The cast: Sendy, Sendlings and Glitchlings, drawn our own street way --------------------------------------------------
// Sendy, as the game's own 3D toy: a lime drop with a sharp tip, big glossy eyes that look a little inward, little
// curved brows, pink blush, a wide open D of a mouth with a pink tongue, stubby arms with ball hands, two rocket fins
// slanting down, a stack of nozzle rings and an orange-and-gold flame. Drawn in unit space (the body 1 tall, its middle
// at 0, 0) and scaled; every part is a Path2D so a style can fill it its own way (tiles, hatching, glass...).
const SENDY_PAL = {
  body: "#9ee81f", hi: "#d4ff4a", lo: "#5fa312", glow: "#f2ff3c", rim: "#e9ffb0",
  limb: "#a8e626", hand: "#c9f53a", fin: "#86c81c", finLo: "#4f8c10",
  ring: "#4a6a16", ringHi: "#a6c850",
  white: "#ffffff", pupil: "#0d0f0a", brow: "#3e5e12", cheek: "#ff8fb1", mouth: "#1d0c10", tongue: "#ff79a6",
  flame: "#ff8a1e", flameHi: "#ffd23a", flameLo: "#ff5a14",
};
/** The parts of Sendy in unit space. o: { mood, arms: [l, r] (radians from straight down), fins, flame, look: -1..1 }. */
function sendyParts(o = {}) {
  const { mood = "happy", arms = [0.75, 0.75], fins = true, flame = true } = o;
  const P = {};
  const body = new Path2D();
  body.moveTo(0, -0.5);
  body.bezierCurveTo(0.1, -0.42, 0.33, -0.26, 0.33, 0.04);
  body.bezierCurveTo(0.33, 0.33, 0.19, 0.5, 0, 0.5);
  body.bezierCurveTo(-0.19, 0.5, -0.33, 0.33, -0.33, 0.04);
  body.bezierCurveTo(-0.33, -0.26, -0.1, -0.42, 0, -0.5);
  P.body = body;
  // arms (a short tube from the shoulder) and their ball hands
  P.arms = []; P.hands = [];
  for (const [sg, a] of [[-1, arms[0]], [1, arms[1]]]) {
    const sx = sg * 0.27, sy = 0.1, L = 0.22, hx = sx + sg * Math.sin(a) * L, hy = sy + Math.cos(a) * L;
    const nx = Math.cos(a) * 0.035 * sg, ny = -Math.sin(a) * 0.035; // the tube's half width, across it
    const arm = new Path2D(); arm.moveTo(sx + nx, sy + ny); arm.lineTo(hx + nx, hy + ny); arm.lineTo(hx - nx, hy - ny); arm.lineTo(sx - nx, sy - ny); arm.closePath();
    const hand = new Path2D(); hand.arc(hx, hy, 0.072, 0, Math.PI * 2);
    P.arms.push(arm); P.hands.push({ path: hand, x: hx, y: hy, side: sg });
  }
  // rocket fins: thin slabs slanting down and out from the body's sides
  P.fins = [];
  if (fins) for (const sg of [-1, 1]) {
    const f = new Path2D(); f.moveTo(sg * 0.25, 0.2); f.lineTo(sg * 0.43, 0.5); f.lineTo(sg * 0.38, 0.53); f.lineTo(sg * 0.2, 0.3); f.closePath();
    P.fins.push(f);
  }
  // the nozzle: a stack of rings under the drop
  P.rings = [];
  for (let i = 0; i < 2; i++) { const p = new Path2D(); p.ellipse(0, 0.545 + i * 0.04, 0.085 - i * 0.01, 0.026, 0, 0, Math.PI * 2); P.rings.push(p); }
  if (flame) {
    const f = new Path2D(); f.moveTo(-0.075, 0.6); f.quadraticCurveTo(-0.085, 0.8, 0, 1.0); f.quadraticCurveTo(0.085, 0.8, 0.075, 0.6); f.quadraticCurveTo(0, 0.575, -0.075, 0.6); f.closePath();
    const fh = new Path2D(); fh.moveTo(-0.075, 0.6); fh.quadraticCurveTo(-0.085, 0.8, 0, 1.0); fh.lineTo(0, 0.585); fh.quadraticCurveTo(-0.04, 0.585, -0.075, 0.6); fh.closePath();
    P.flame = f; P.flameHi = fh;
  }
  // the face
  const ey = -0.03, ex = 0.155, erx = 0.1, ery = 0.118, lk = o.look ?? 0;
  P.eyes = []; P.pupils = []; P.glints = []; P.lids = []; P.brows = []; P.cheeks = [];
  const closed = mood === "sleep" || mood === "bliss" || mood === "flat";
  for (const sg of [-1, 1]) {
    const wink = mood === "wink" && sg > 0;
    if (closed || wink || mood === "cool" || mood === "love" || mood === "dizzy") {
      const lid = new Path2D();
      if (mood === "flat") { lid.moveTo(sg * ex - 0.075, ey); lid.lineTo(sg * ex + 0.075, ey); }
      else if (closed || wink) { lid.moveTo(sg * ex - 0.075, ey + 0.01); lid.quadraticCurveTo(sg * ex, ey - 0.05, sg * ex + 0.075, ey + 0.01); }
      P.lids.push(lid);
    } else {
      const e = new Path2D(); e.ellipse(sg * ex, ey, erx, ery, 0, 0, Math.PI * 2); P.eyes.push(e);
      const pr = mood === "shock" ? 0.03 : 0.05, px = sg * ex - sg * 0.03 + lk * 0.03, py = ey + 0.012;
      const pu = new Path2D(); pu.arc(px, py, pr, 0, Math.PI * 2); P.pupils.push(pu);
      const gl = new Path2D(); gl.arc(px - pr * 0.35, py - pr * 0.4, pr * 0.32, 0, Math.PI * 2); gl.arc(px + pr * 0.4, py + pr * 0.35, pr * 0.13, 0, Math.PI * 2); P.glints.push(gl);
      const top = new Path2D(); top.arc(sg * ex - sg * 0.055, ey - ery * 0.72, 0.024, 0, Math.PI * 2); top.arc(sg * ex - sg * 0.02, ey - ery * 0.86, 0.017, 0, Math.PI * 2); P.glints.push(top);
    }
    const b = new Path2D(), by = ey - ery - (mood === "shock" ? 0.06 : mood === "grin" ? 0.035 : 0.045);
    const tilt = mood === "grin" || mood === "cool" ? -0.02 : mood === "shock" ? 0.015 : 0;
    b.moveTo(sg * (ex - 0.06), by + tilt); b.quadraticCurveTo(sg * ex, by - 0.014, sg * (ex + 0.065), by + 0.004);
    P.brows.push(b);
    const ch = new Path2D(); ch.ellipse(sg * 0.24, 0.085, 0.032, 0.024, 0, 0, Math.PI * 2); P.cheeks.push(ch);
  }
  if (mood === "cool") { // shades: two dark lenses on a bar
    const s = new Path2D(); s.moveTo(-0.29, ey - 0.06); s.lineTo(0.29, ey - 0.06); s.lineTo(0.27, ey - 0.02); s.lineTo(0.24, ey + 0.06); s.quadraticCurveTo(0.16, ey + 0.09, 0.06, ey + 0.05); s.lineTo(0.03, ey - 0.02); s.lineTo(-0.03, ey - 0.02); s.lineTo(-0.06, ey + 0.05); s.quadraticCurveTo(-0.16, ey + 0.09, -0.24, ey + 0.06); s.lineTo(-0.27, ey - 0.02); s.closePath();
    P.shades = s;
  }
  if (mood === "love") for (const sg of [-1, 1]) { const h = new Path2D(), hx = sg * ex, hy = ey, k = 0.05; h.moveTo(hx, hy + k * 1.3); h.bezierCurveTo(hx - k * 2, hy, hx - k * 0.8, hy - k * 1.5, hx, hy - k * 0.4); h.bezierCurveTo(hx + k * 0.8, hy - k * 1.5, hx + k * 2, hy, hx, hy + k * 1.3); P.eyes.push(h); }
  if (mood === "dizzy") for (const sg of [-1, 1]) { const sp = new Path2D(); for (let t = 0; t < 14; t += 0.3) { const rr = 0.006 * t, x = sg * ex + Math.cos(t) * rr, y = ey + Math.sin(t) * rr; t ? sp.lineTo(x, y) : sp.moveTo(x, y); } P.lids.push(sp); }
  // the mouth: a wide D, open; small and round in shock; a smile line when cool or asleep
  const my = 0.145;
  const m = new Path2D(), t = new Path2D();
  if (mood === "shock") { m.ellipse(0, my + 0.06, 0.055, 0.07, 0, 0, Math.PI * 2); t.ellipse(0, my + 0.1, 0.035, 0.02, 0, 0, Math.PI * 2); }
  else if (mood === "sleep" || mood === "flat" || mood === "cool") { P.smile = new Path2D(); if (mood === "flat") { P.smile.moveTo(-0.07, my + 0.04); P.smile.lineTo(0.07, my + 0.04); } else { P.smile.moveTo(-0.09, my + 0.03); P.smile.quadraticCurveTo(0, my + 0.1, 0.09, my + 0.03); } }
  else {
    const w = mood === "grin" ? 0.19 : mood === "bliss" ? 0.12 : 0.165, d = mood === "grin" ? 0.15 : mood === "bliss" ? 0.09 : 0.145;
    m.moveTo(-w, my); m.quadraticCurveTo(0, my - 0.012, w, my); m.bezierCurveTo(w * 0.97, my + d * 0.8, w * 0.55, my + d, 0, my + d); m.bezierCurveTo(-w * 0.55, my + d, -w * 0.97, my + d * 0.8, -w, my); m.closePath();
    t.ellipse(0, my + d * 0.74, w * 0.55, d * 0.24, 0, 0, Math.PI * 2);
    if (mood === "grin") { P.teeth = new Path2D(); P.teeth.moveTo(-w * 0.92, my + 0.004); P.teeth.quadraticCurveTo(0, my - 0.008, w * 0.92, my + 0.004); P.teeth.lineTo(w * 0.8, my + 0.035); P.teeth.quadraticCurveTo(0, my + 0.03, -w * 0.8, my + 0.035); P.teeth.closePath(); }
  }
  if (!P.smile) { P.mouth = m; P.tongue = t; }
  return P;
}
/**
 * Sendy at (x, y) (the body's middle), s tall (the drop, tip to bottom; the flame hangs about half again below).
 * o: { mood: happy | grin | wink | cool | sleep | bliss | flat | shock | love | dizzy, arms, fins, flame, look, lean,
 *      style: "toy" (the game's glossy look) | "flat" (flat colours, inked) | "line" (outlines only),
 *      pal: colours to swap in (see SENDY_PAL), line: the outline colour, lw: its width in px, hands(g, side, x, y) }.
 */
function sendy(g, x, y, s, o = {}) {
  const style = o.style || "toy";
  const C = { ...SENDY_PAL, ...(o.pal || {}) };
  const P = sendyParts(o);
  const line = o.line ?? (style === "toy" ? null : "#101014");
  const lw = (o.lw ?? Math.max(0.6, s * 0.022)) / s;
  g.save(); g.translate(x, y); g.rotate(o.lean || 0); g.scale(s, s);
  g.lineJoin = "round"; g.lineCap = "round";
  const fillP = (p, f) => { g.fillStyle = f; g.fill(p); };
  const strokeP = (p, col = line, w = lw) => { if (!col) return; g.strokeStyle = col; g.lineWidth = w; g.stroke(p); };
  const lin = (x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([t, c]) => gr.addColorStop(t, c)); return gr; };
  const rad = (x0, y0, r0, x1, y1, r1, stops) => { const gr = g.createRadialGradient(x0, y0, r0, x1, y1, r1); stops.forEach(([t, c]) => gr.addColorStop(t, c)); return gr; };
  const toy = style === "toy", flat = style === "flat";
  const part = (p, toyFill, flatFill) => { if (style !== "line") fillP(p, toy ? toyFill : flatFill); strokeP(p); };
  // flame and nozzle
  if (P.flame) {
    part(P.flame, lin(0, 0.6, 0, 1, [[0, C.flameHi], [0.35, C.flame], [1, C.flameLo]]), C.flame);
    if (style !== "line") { fillP(P.flameHi, toy ? lin(-0.08, 0, 0, 0, [[0, C.flameHi], [1, alpha(C.flameHi, 0.6)]]) : C.flameHi); }
    if (toy) { g.save(); g.globalCompositeOperation = "lighter"; fillP(P.flame, rad(0, 0.62, 0, 0, 0.66, 0.16, [[0, "rgba(255,240,180,0.55)"], [1, "rgba(255,160,40,0)"]])); g.restore(); }
  }
  for (let i = P.rings.length - 1; i >= 0; i--) part(P.rings[i], lin(-0.09, 0, 0.09, 0, [[0, C.ring], [0.35, C.ringHi], [0.6, C.ring], [1, dark(C.ring, 0.4)]]), C.ring);
  // fins, then arms and hands, behind the drop
  for (const f of P.fins) part(f, lin(0, 0.2, 0, 0.53, [[0, C.fin], [1, C.finLo]]), C.fin);
  for (const a of P.arms) part(a, lin(-0.5, 0, 0.5, 0, [[0, light(C.limb, 0.2)], [0.5, C.limb], [1, dark(C.limb, 0.2)]]), C.limb);
  for (const h of P.hands) {
    part(h.path, rad(h.x - 0.03, h.y - 0.03, 0.005, h.x, h.y, 0.08, [[0, light(C.hand, 0.6)], [0.5, C.hand], [1, dark(C.hand, 0.3)]]), C.hand);
    if (toy) { fillP(new Path2D(`M ${h.x - 0.035} ${h.y - 0.02} a 0.018 0.012 -0.6 1 0 0.001 0`), "rgba(255,255,255,0.7)"); }
  }
  // the drop
  if (style !== "line") {
    if (toy) {
      fillP(P.body, lin(-0.32, 0, 0.32, 0, [[0, C.hi], [0.35, C.body], [0.8, mix(C.body, C.lo, 0.45)], [1, C.lo]]));
      g.save(); g.clip(P.body);
      fillP(P.body, rad(0, 0.5, 0.02, 0, 0.42, 0.4, [[0, alpha(C.glow, 0.95)], [0.55, alpha(C.glow, 0.35)], [1, alpha(C.glow, 0)]]));
      fillP(P.body, lin(0, -0.5, 0, -0.1, [[0, alpha(C.hi, 0.75)], [1, alpha(C.hi, 0)]]));
      // soft key light, top left, and a cool rim on the right edge
      g.fillStyle = rad(-0.13, -0.18, 0, -0.13, -0.18, 0.24, [[0, "rgba(255,255,255,0.45)"], [1, "rgba(255,255,255,0)"]]); g.fillRect(-0.5, -0.6, 1, 1.2);
      g.strokeStyle = alpha(C.rim, 0.65); g.lineWidth = 0.022; g.save(); g.translate(-0.012, 0); g.stroke(P.body); g.restore();
      g.restore();
      // the gloss streak
      fillP(new Path2D("M -0.2 -0.19 C -0.18 -0.31 -0.1 -0.4 -0.05 -0.43 C -0.09 -0.36 -0.15 -0.27 -0.17 -0.16 Z"), "rgba(255,255,255,0.55)");
    } else fillP(P.body, C.body);
  }
  strokeP(P.body, line, lw * 1.25);
  // the face
  for (const c of P.cheeks) if (style !== "line") fillP(c, C.cheek);
  for (const e of P.eyes) {
    if (o.mood === "love") { part(e, "#ff3a6e", "#ff3a6e"); continue; }
    if (toy) { fillP(e, "#ffffff"); g.save(); g.clip(e); g.fillStyle = rad(0, 0.06, 0.02, 0, -0.06, 0.2, [[0, "rgba(70,100,60,0.28)"], [0.6, "rgba(70,100,60,0)"], [1, "rgba(70,100,60,0)"]]); g.fillRect(-0.5, -0.3, 1, 0.5); g.restore(); }
    else part(e, "#fff", C.white);
    if (toy) strokeP(e, alpha(C.lo, 0.35), 0.006);
  }
  for (const p of P.pupils) { part(p, rad(0, 0, 0, 0, 0, 0.05, [[0, "#1b2230"], [1, C.pupil]]), C.pupil); if (style === "line") { g.fillStyle = line; g.fill(p); } }
  for (const gl of P.glints) if (style !== "line") fillP(gl, "#ffffff");
  if (P.shades) { fillP(P.shades, toy ? lin(0, -0.1, 0, 0.1, [[0, "#2a2a33"], [0.5, "#0b0b10"], [1, "#2a2a33"]]) : C.pupil); if (toy) fillP(new Path2D("M -0.22 -0.075 L -0.16 -0.075 L -0.2 0.02 L -0.24 0.02 Z"), "rgba(255,255,255,0.35)"); strokeP(P.shades); }
  g.strokeStyle = style === "line" ? line : C.brow; g.lineWidth = Math.max(lw * 1.2, 0.016);
  for (const b of P.brows) g.stroke(b);
  g.strokeStyle = style === "line" ? line : C.pupil; g.lineWidth = Math.max(lw * 1.3, 0.016);
  for (const l of P.lids) g.stroke(l);
  if (P.mouth) {
    part(P.mouth, lin(0, 0.14, 0, 0.3, [[0, "#2a1016"], [1, C.mouth]]), C.mouth);
    g.save(); g.clip(P.mouth); if (style !== "line") fillP(P.tongue, C.tongue); strokeP(P.tongue, style === "line" ? line : null, lw * 0.8); if (P.teeth && style !== "line") fillP(P.teeth, "#ffffff"); g.restore();
    if (toy) fillP(new Path2D("M -0.08 0.165 Q 0 0.16 0.08 0.165 L 0.07 0.172 Q 0 0.168 -0.07 0.172 Z"), "rgba(255,255,255,0.12)");
  }
  if (P.smile) { g.strokeStyle = style === "line" ? line : C.mouth; g.lineWidth = Math.max(lw * 1.4, 0.02); g.stroke(P.smile); }
  g.restore();
  if (o.hands) for (const h of P.hands) { const c = Math.cos(o.lean || 0), sn = Math.sin(o.lean || 0); o.hands(g, h.side, x + (h.x * c - h.y * sn) * s, y + (h.x * sn + h.y * c) * s); }
}

/** A Sendling: Sendly Isle's round toy friend, in colour col, at (x, y), s tall, with its two little ears and feet. */
function sendling(g, x, y, s, col, o = {}) {
  const { mood = "happy", rot = 0, npc = false } = o;
  g.save(); g.translate(x, y); g.rotate(rot);
  const lw = Math.max(0.7, s * 0.04);
  for (const sg of [-1, 1]) { oval(g, sg * s * 0.2, s * 0.45, s * 0.14, s * 0.08); inked(g, dark(col, 0.25), lw); }
  for (const sg of [-1, 1]) { g.beginPath(); g.ellipse(sg * s * 0.26, -s * 0.38, s * 0.1, s * 0.16, sg * 0.4, 0, TAU); inked(g, col, lw); }
  const bg = g.createRadialGradient(-s * 0.12, -s * 0.12, s * 0.05, 0, 0, s * 0.55);
  bg.addColorStop(0, light(col, 0.45)); bg.addColorStop(0.6, col); bg.addColorStop(1, dark(col, 0.3));
  oval(g, 0, 0, s * 0.42, s * 0.46); inked(g, bg, lw * 1.2);
  oval(g, 0, s * 0.12, s * 0.24, s * 0.2); g.fillStyle = alpha("#ffffff", 0.35); g.fill();
  if (npc) {
    g.fillStyle = INK; for (const sg of [-1, 1]) disc(g, sg * s * 0.13, -s * 0.08, s * 0.035);
    g.strokeStyle = INK; g.lineWidth = lw; seg(g, -s * 0.08, s * 0.08, s * 0.08, s * 0.08);
  } else {
    for (const sg of [-1, 1]) { oval(g, sg * s * 0.14, -s * 0.08, s * 0.09, s * 0.11); inked(g, "#ffffff", lw); g.fillStyle = INK; disc(g, sg * s * 0.14 + s * 0.02, -s * 0.06, s * 0.05); g.fillStyle = "#fff"; disc(g, sg * s * 0.14, -s * 0.09, s * 0.017); }
    g.fillStyle = "#ff8fb1"; for (const sg of [-1, 1]) { oval(g, sg * s * 0.27, s * 0.06, s * 0.05, s * 0.03); g.fill(); }
    if (mood === "shock") { oval(g, 0, s * 0.14, s * 0.05, s * 0.07); inked(g, "#3a1020", lw); }
    else { g.beginPath(); g.arc(0, s * 0.1, s * 0.08, 0.15, Math.PI - 0.15); inked(g, "#3a1020", lw); }
  }
  g.restore();
}
/** A Glitchling: a pixel-edged critter from the neon grass, its outline split red and blue the way a glitch shows. */
function glitchling(g, x, y, s, col, r) {
  const P = []; for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU, R = s * (0.42 + (i % 3 === 0 ? 0.06 : 0) + r() * 0.04); P.push([Math.round((x + Math.cos(a) * R) / (s * 0.06)) * s * 0.06, Math.round((y + Math.sin(a) * R * 1.05) / (s * 0.06)) * s * 0.06]); }
  g.fillStyle = "rgba(255,40,90,0.7)"; g.save(); g.translate(-s * 0.05, 0); poly(g, P); g.restore();
  g.fillStyle = "rgba(0,220,255,0.7)"; g.save(); g.translate(s * 0.05, 0); poly(g, P); g.restore();
  path(g, P); inked(g, col, Math.max(0.7, s * 0.04));
  g.strokeStyle = INK; g.lineWidth = s * 0.04; seg(g, x, y - s * 0.45, x + s * 0.1, y - s * 0.65); g.fillStyle = "#fff3a0"; disc(g, x + s * 0.1, y - s * 0.67, s * 0.06);
  oval(g, x, y - s * 0.05, s * 0.18, s * 0.2); inked(g, "#ffffff", s * 0.04);
  g.fillStyle = INK; g.fillRect(x - s * 0.06, y - s * 0.08, s * 0.12, s * 0.12);
  g.fillStyle = "#ffffff"; g.fillRect(x - s * 0.04, y - s * 0.07, s * 0.04, s * 0.04);
  g.fillStyle = INK; for (let i = -2; i <= 2; i++) g.fillRect(x + i * s * 0.06 - s * 0.02, y + s * 0.22 + (i % 2 ? s * 0.03 : 0), s * 0.04, s * 0.04);
}
/** The SEND coin: a gold disc with the Send S and its rocket. */
function coin(g, x, y, R, u) {
  const cg = g.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R);
  cg.addColorStop(0, "#fff6b0"); cg.addColorStop(0.6, "#ffcc33"); cg.addColorStop(1, "#b07a10");
  g.beginPath(); g.arc(x, y, R, 0, TAU); inked(g, cg, Math.max(0.8, R * 0.08));
  g.strokeStyle = "#b07a10"; g.lineWidth = R * 0.06; ring(g, x, y, R * 0.8);
  say(g, "S", x, y + R * 0.05, R * 1.2, "#8a5a00");
}
/** A skateboard from below, wheels and all, along angle rot. */
function board(g, x, y, L, rot, col, u) {
  g.save(); g.translate(x, y); g.rotate(rot);
  rrect(g, -L / 2, -L * 0.13, L, L * 0.26, L * 0.13); inked(g, col, 1 * u);
  g.fillStyle = "#b9bec7"; for (const sx of [-0.3, 0.3]) g.fillRect(sx * L - L * 0.03, -L * 0.17, L * 0.06, L * 0.34);
  for (const sx of [-0.3, 0.3]) for (const sy of [-0.17, 0.17]) { g.beginPath(); g.arc(sx * L, sy * L, L * 0.06, 0, TAU); inked(g, "#f4f6f0", 0.8 * u); }
  g.restore();
}
/** Little sparkle crosses. */
function sparkles(g, pts, col, u) { g.fillStyle = col; for (const [x, y, s] of pts) { const k = s * u; poly(g, [[x, y - k], [x + k * 0.25, y], [x, y + k], [x - k * 0.25, y]]); poly(g, [[x - k, y], [x, y - k * 0.25], [x + k, y], [x, y + k * 0.25]]); } }

// --- the graphics -----------------------------------------------------------------------------------------------------
// Painter A: Studio render, cave painting, Egyptian wall painting, Greek black-figure, Byzantine mosaic, illuminated page.

// ---------------------------------------------------------------------------------------------------------------------
// shared helpers
// Sendy's drop outline (unit space), sampled evenly by arc length: [[x, y, nx, ny], ...] (n = outward normal)
function pA_bodyOutline(n) {
  const B = [[[0, -0.5], [0.1, -0.42], [0.33, -0.26], [0.33, 0.04]], [[0.33, 0.04], [0.33, 0.33], [0.19, 0.5], [0, 0.5]],
    [[0, 0.5], [-0.19, 0.5], [-0.33, 0.33], [-0.33, 0.04]], [[-0.33, 0.04], [-0.33, -0.26], [-0.1, -0.42], [0, -0.5]]];
  const fine = [];
  for (const [a, b, c, d] of B) for (let i = 0; i < 100; i++) {
    const t = i / 100, m = 1 - t;
    fine.push([m * m * m * a[0] + 3 * m * m * t * b[0] + 3 * m * t * t * c[0] + t * t * t * d[0], m * m * m * a[1] + 3 * m * m * t * b[1] + 3 * m * t * t * c[1] + t * t * t * d[1]]);
  }
  const L = [0];
  for (let i = 1; i <= fine.length; i++) { const p = fine[i % fine.length], q = fine[i - 1]; L.push(L[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1])); }
  const tot = L[L.length - 1], out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const want = (k / n) * tot;
    while (L[j + 1] < want) j++;
    const p = fine[j % fine.length], q = fine[(j + 1) % fine.length];
    const dx = q[0] - p[0], dy = q[1] - p[1], dl = Math.hypot(dx, dy) || 1;
    out.push([p[0], p[1], dy / dl, -dx / dl]);
  }
  return { pts: out, len: tot };
}
// a soft additive light blob
function pA_bloom(g, x, y, R, col, a) { g.save(); g.globalCompositeOperation = "lighter"; mist(g, x, y, R, col, a); g.restore(); }
// a slightly irregular square tile (tessera) centred at x, y
function pA_tess(g, x, y, s, rot, r) {
  const h = s / 2, c = Math.cos(rot), sn = Math.sin(rot), j = s * 0.12;
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    const px = (k === 0 || k === 3 ? -h : h) + (r() - 0.5) * j, py = (k < 2 ? -h : h) + (r() - 0.5) * j;
    const X = x + px * c - py * sn, Y = y + px * sn + py * c;
    k ? g.lineTo(X, Y) : g.moveTo(X, Y);
  }
  g.closePath(); g.fill();
}
// pick from a list of colours
function pA_pick(r, list) { return list[Math.floor(r() * list.length) % list.length]; }

// ---------------------------------------------------------------------------------------------------------------------
// 1. STUDIO SENDY: the glossy toy on a turntable plinth, synthwave stage
function pA_mountains(g, W, hz, side, c, u, r) {
  const pts = [[side < 0 ? -2 * u : W + 2 * u, hz]];
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = side < 0 ? t * W * 0.42 : W - t * W * 0.42;
    const hgt = (i === n ? 0 : (0.25 + r() * 0.75) * (1 - t * 0.7)) * W * 0.22;
    pts.push([x, hz - hgt]);
  }
  pts.push([side < 0 ? W * 0.46 : W * 0.54, hz]);
  const mg = g.createLinearGradient(0, hz - W * 0.22, 0, hz);
  mg.addColorStop(0, mix("#0a0618", c.base, 0.3)); mg.addColorStop(1, mix("#05030e", c.base, 0.15));
  g.fillStyle = mg; path(g, pts); g.fill();
  g.save(); g.strokeStyle = alpha(light(c.ink2, 0.2), 0.35); g.lineWidth = 0.35 * u;
  for (let i = 1; i < pts.length - 1; i++) { const [x, y] = pts[i]; seg(g, x, y, x + (r() - 0.5) * W * 0.1, hz); }
  path(g, pts.slice(1, -1), false); g.strokeStyle = alpha(c.ink2, 0.25); g.lineWidth = 2.4 * u; g.stroke(); g.strokeStyle = alpha(light(c.ink2, 0.3), 0.95); g.lineWidth = 0.6 * u; g.stroke();
  g.restore();
}
function pA_plinth(g, cx, pt, rx, ry, ph, c, u) {
  // side of the cylinder
  const sg = g.createLinearGradient(cx - rx, 0, cx + rx, 0);
  const m = mix("#2b2840", c.base, 0.35);
  sg.addColorStop(0, "#060509"); sg.addColorStop(0.18, m); sg.addColorStop(0.36, light(m, 0.55)); sg.addColorStop(0.42, "#f4f2ff");
  sg.addColorStop(0.5, light(m, 0.3)); sg.addColorStop(0.8, dark(m, 0.4)); sg.addColorStop(1, "#040306");
  g.beginPath(); g.moveTo(cx - rx, pt); g.lineTo(cx - rx, pt + ph); g.ellipse(cx, pt + ph, rx, ry, 0, Math.PI, 0, true); g.lineTo(cx + rx, pt); g.closePath();
  g.fillStyle = sg; g.fill();
  // fine machined bands on the side
  g.save(); g.clip();
  for (let i = 1; i < 6; i++) { g.strokeStyle = i % 2 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.25)"; g.lineWidth = 0.3 * u; g.beginPath(); g.ellipse(cx, pt + (ph * i) / 6, rx, ry, 0, 0, Math.PI); g.stroke(); }
  g.restore();
  // LED strip round the side
  g.save(); glow(g, c.ink, 8 * u); g.strokeStyle = light(c.ink, 0.35); g.lineWidth = 1.1 * u;
  g.beginPath(); g.ellipse(cx, pt + ph * 0.62, rx * 0.995, ry, 0, 0.05, Math.PI - 0.05); g.stroke(); noGlow(g); g.restore();
  // top: glossy black with turntable grooves
  const tg = g.createRadialGradient(cx - rx * 0.2, pt - ry * 0.4, rx * 0.05, cx, pt, rx);
  tg.addColorStop(0, mix("#3a3450", c.base, 0.3)); tg.addColorStop(0.7, "#0c0a14"); tg.addColorStop(1, "#1d1a2a");
  oval(g, cx, pt, rx, ry); g.fillStyle = tg; g.fill();
  g.save(); oval(g, cx, pt, rx, ry); g.clip();
  g.lineWidth = 0.25 * u;
  for (let k = 0.3; k < 1; k += 0.07) { g.strokeStyle = `rgba(255,255,255,${0.05 + (k * 7 % 1) * 0.05})`; oval(g, cx, pt, rx * k, ry * k); g.stroke(); }
  // specular sheen across the top
  const sh = g.createLinearGradient(cx - rx, pt - ry, cx + rx * 0.3, pt + ry);
  sh.addColorStop(0, "rgba(255,255,255,0)"); sh.addColorStop(0.45, "rgba(255,255,255,0.16)"); sh.addColorStop(0.55, "rgba(255,255,255,0)");
  g.fillStyle = sh; g.fillRect(cx - rx, pt - ry, rx * 2, ry * 2);
  g.restore();
  g.save(); glow(g, c.ink2, 10 * u); g.strokeStyle = light(c.ink2, 0.3); g.lineWidth = 0.9 * u; oval(g, cx, pt, rx * 0.86, ry * 0.86); g.stroke(); noGlow(g); g.restore();
  g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 0.5 * u; g.beginPath(); g.ellipse(cx, pt, rx, ry, 0, 0.15, Math.PI - 0.15); g.stroke();
}
function pA_studio(g, W, H, c, r) {
  const u = W / 120, cx = W / 2, hz = H * 0.5;
  const s = W * 0.74, y0 = hz - H * 0.075, pt = y0 + s * 1.04, rx = W * 0.37, ry = W * 0.075, ph = W * 0.09;
  // the void sky
  const sky = g.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, mix("#05030e", c.base, 0.14)); sky.addColorStop(0.5, mix("#05030e", c.base, 0.42));
  sky.addColorStop(0.85, mix(mix(c.base, "#05030e", 0.35), c.ink2, 0.28)); sky.addColorStop(1, mix(mix(c.base, "#05030e", 0.2), c.ink2, 0.5));
  g.fillStyle = sky; g.fillRect(0, 0, W, hz + 1);
  for (let i = 0; i < 9; i++) mist(g, r() * W, r() * hz * 0.9, (20 + r() * 30) * u, r() < 0.5 ? c.ink2 : c.ink, 0.09);
  for (let i = 0; i < 160; i++) { const y = r() * hz * 0.95; g.fillStyle = `rgba(255,255,255,${(0.2 + r() * 0.7) * (1 - y / hz)})`; disc(g, r() * W, y, (0.15 + r() * 0.45) * u); }
  sparkles(g, [[W * 0.12, H * 0.27, 2.2], [W * 0.9, H * 0.23, 1.6], [W * 0.27, H * 0.11, 1.4], [W * 0.7, H * 0.09, 1.8]], "rgba(255,255,255,0.85)", u);
  // striped sunset sun
  const R = W * 0.56, sunTop = mix("#ffe25a", c.ink, 0.25), sunBot = mix("#ff2f86", c.ink2, 0.3);
  mist(g, cx, hz - R * 0.4, R * 1.7, sunBot, 0.35);
  g.save(); g.beginPath(); g.rect(0, 0, W, hz); g.clip();
  const sg = g.createLinearGradient(0, hz - R, 0, hz);
  sg.addColorStop(0, light(sunTop, 0.3)); sg.addColorStop(0.45, sunTop); sg.addColorStop(1, sunBot);
  g.fillStyle = sg; disc(g, cx, hz, R);
  g.fillStyle = sky;
  for (let i = 0; i < 7; i++) { const y = hz - R * 0.62 + i * R * 0.095, th = R * (0.012 + i * 0.011); g.fillRect(cx - R - 2, y, R * 2 + 4, th); }
  g.restore();
  pA_mountains(g, W, hz, -1, c, u, r); pA_mountains(g, W, hz, 1, c, u, r);
  // the glossy floor
  const fl = g.createLinearGradient(0, hz, 0, H);
  fl.addColorStop(0, mix(mix("#05030e", c.base, 0.35), c.ink2, 0.12)); fl.addColorStop(0.4, mix("#05030e", c.base, 0.22)); fl.addColorStop(1, "#020106");
  g.fillStyle = fl; g.fillRect(0, hz, W, H - hz);
  // reflection of the sun, the plinth and Sendy on the floor
  const yb = pt + ph + ry;
  g.save(); g.beginPath(); g.rect(0, hz, W, H - hz); g.clip();
  g.globalAlpha = 0.18; g.fillStyle = sunBot; g.fillRect(cx - R * 0.8, hz, R * 1.6, H * 0.02);
  g.globalAlpha = 0.4;
  g.translate(0, 2 * yb); g.scale(1, -1);
  pA_plinth(g, cx, pt, rx, ry, ph, c, u);
  sendy(g, cx, y0, s, { mood: "grin", arms: [2.55, 2.55] });
  g.restore();
  const fo = g.createLinearGradient(0, yb, 0, Math.min(H, yb + s * 1.7));
  fo.addColorStop(0, alpha("#030208", 0.05)); fo.addColorStop(0.5, alpha("#030208", 0.45)); fo.addColorStop(1, alpha("#030208", 0.97));
  g.fillStyle = fo; g.fillRect(0, yb, W, H - yb);
  // the sun's broken reflection on the glossy floor
  g.save(); g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 14; i++) {
    const y = hz + H * 0.005 + i * i * H * 0.0016, w = R * (1.5 - i * 0.07) * (0.7 + r() * 0.3);
    g.fillStyle = alpha(mix(sunBot, sunTop, i / 18), 0.22 * (1 - i / 14)); g.fillRect(cx - w / 2, y, w, (0.4 + i * 0.12) * u);
  }
  g.restore();
  // the grid
  g.save(); g.globalCompositeOperation = "lighter";
  const gl = g.createLinearGradient(0, hz, 0, H);
  gl.addColorStop(0, alpha(c.ink, 0.05)); gl.addColorStop(0.25, alpha(c.ink, 0.55)); gl.addColorStop(1, alpha(light(c.ink, 0.2), 0.95));
  const N = 16;
  for (const [wk, ak] of [[4, 0.18], [1, 1]]) {
    g.globalAlpha = ak; g.strokeStyle = gl;
    g.beginPath(); for (let k = -16; k <= 16; k++) { g.moveTo(cx + k * W * 0.012, hz); g.lineTo(cx + k * W * 0.2, H); } g.lineWidth = 0.55 * u * wk; g.stroke();
    for (let i = 1; i <= N; i++) { const y = hz + (H - hz) * (Math.pow(1.3, i) - 1) / (Math.pow(1.3, N) - 1); g.lineWidth = (0.3 + 0.7 * i / N) * u * wk; seg(g, 0, y, W, y); }
  }
  g.globalAlpha = 1;
  // horizon line and haze
  g.strokeStyle = light(c.ink2, 0.5); g.lineWidth = 0.7 * u; glow(g, c.ink2, 8 * u); seg(g, 0, hz, W, hz); noGlow(g);
  g.restore();
  const hzh = g.createLinearGradient(0, hz - H * 0.05, 0, hz + H * 0.04);
  hzh.addColorStop(0, alpha(c.ink2, 0)); hzh.addColorStop(0.55, alpha(light(c.ink2, 0.3), 0.3)); hzh.addColorStop(1, alpha(c.ink2, 0));
  g.fillStyle = hzh; g.fillRect(0, hz - H * 0.05, W, H * 0.09);
  // spotlight cones from the rig
  g.save(); g.globalCompositeOperation = "lighter";
  for (const [x0, col] of [[W * 0.04, c.ink2], [W * 0.96, c.ink]]) {
    const cg = g.createLinearGradient(x0, H * 0.12, cx, pt);
    cg.addColorStop(0, alpha(col, 0.28)); cg.addColorStop(1, alpha(col, 0));
    g.fillStyle = cg; poly(g, [[x0 - 2 * u, H * 0.12], [x0 + 2 * u, H * 0.12], [cx + (x0 < cx ? rx * 0.4 : rx * 1.1), pt + ry], [cx - (x0 < cx ? rx * 1.1 : rx * 0.4), pt + ry]]);
    mist(g, x0, H * 0.12, 6 * u, "#ffffff", 0.9);
  }
  g.restore();
  // the plinth, its pool of light, the flame's glow on it
  pA_bloom(g, cx, pt + ph + ry * 0.5, rx * 1.5, c.ink, 0.25);
  pA_plinth(g, cx, pt, rx, ry, ph, c, u);
  pA_bloom(g, cx, pt, rx * 0.6, "#ff9a30", 0.5);
  // rim light round Sendy
  const P = sendyParts({ mood: "grin", arms: [2.55, 2.55] });
  g.save(); g.translate(cx, y0); g.scale(s, s);
  g.globalCompositeOperation = "lighter"; g.lineJoin = "round";
  for (const [dx, col] of [[0.018, c.ink2], [-0.018, c.ink]]) for (const [w, a] of [[0.16, 0.05], [0.1, 0.08], [0.055, 0.14], [0.025, 0.35]]) {
    g.save(); g.translate(dx, 0); g.strokeStyle = alpha(light(col, 0.2), a); g.lineWidth = w; g.stroke(P.body); g.restore();
  }
  g.restore();
  sendy(g, cx, y0, s, { mood: "grin", arms: [2.55, 2.55] });
  // studio gloss: a second softbox highlight and rim streaks
  g.save(); g.translate(cx, y0); g.scale(s, s); g.clip(P.body);
  g.globalCompositeOperation = "lighter";
  const rl = g.createLinearGradient(0.2, 0, 0.34, 0); rl.addColorStop(0, "rgba(0,0,0,0)"); rl.addColorStop(1, alpha(c.ink2, 0.55));
  g.fillStyle = rl; g.fillRect(0.15, -0.5, 0.2, 1);
  const ll = g.createLinearGradient(-0.34, 0, -0.22, 0); ll.addColorStop(0, alpha(c.ink, 0.5)); ll.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = ll; g.fillRect(-0.35, -0.5, 0.15, 1);
  g.fillStyle = "rgba(255,255,255,0.25)"; g.beginPath(); g.ellipse(0.17, -0.2, 0.025, 0.09, 0.45, 0, TAU); g.fill();
  g.restore();
  pA_bloom(g, cx, y0 + s * 0.75, s * 0.35, "#ffb040", 0.35);
  // floating SEND coins, tilted
  for (const [x, y, k, sx] of [[0.13, 0.34, 6.5, 0.45], [0.88, 0.31, 7.5, 0.8], [0.85, 0.6, 5, 0.3], [0.15, 0.6, 5.5, 0.7], [0.3, 0.22, 4, 0.9], [0.74, 0.2, 4.5, 0.55]]) {
    g.save(); g.translate(W * x, H * y); g.rotate((r() - 0.5) * 0.8); g.scale(sx, 1);
    mist(g, 0, 0, k * u * 2, "#ffb340", 0.35); coin(g, 0, 0, k * u, u);
    g.restore();
    sparkles(g, [[W * x + k * u * 0.5, H * y - k * u * 0.6, 1.6]], "#fffbe0", u);
  }
  // chrome title
  const ty = H * 0.17, tp = W * 0.24;
  g.save(); g.translate(cx, ty); g.transform(1, 0, -0.18, 1, 0, 0);
  g.font = `900 ${tp}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  let tw = g.measureText("SENDY").width; const sc = Math.min(1, (W * 0.78) / tw); g.scale(sc, sc);
  glow(g, c.ink2, 10 * u); g.strokeStyle = dark(c.ink2, 0.5); g.lineWidth = tp * 0.16; g.lineJoin = "round"; g.strokeText("SENDY", 0, tp * 0.05); noGlow(g);
  const ch = g.createLinearGradient(0, -tp / 2, 0, tp / 2);
  ch.addColorStop(0, "#1a2a6a"); ch.addColorStop(0.2, "#bfe8ff"); ch.addColorStop(0.48, "#ffffff"); ch.addColorStop(0.5, "#3a1c40");
  ch.addColorStop(0.62, mix("#ff4fa0", c.ink2, 0.4)); ch.addColorStop(1, "#fff0c0");
  g.fillStyle = ch; g.fillText("SENDY", 0, 0);
  g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = tp * 0.02; g.strokeText("SENDY", 0, 0);
  g.restore();
  sparkles(g, [[cx - W * 0.3, ty - W * 0.07, 2.6], [cx + W * 0.28, ty + W * 0.05, 2]], "#ffffff", u);
  // lens flare from the key light
  const fx = W * 0.86, fy = H * 0.13;
  g.save(); g.globalCompositeOperation = "lighter";
  mist(g, fx, fy, 16 * u, "#ffffff", 0.7); mist(g, fx, fy, 5 * u, "#ffffff", 1);
  const st = g.createLinearGradient(0, 0, W, 0); st.addColorStop(0, alpha(c.ink2, 0)); st.addColorStop(fx / W, alpha(light(c.ink2, 0.5), 0.7)); st.addColorStop(1, alpha(c.ink2, 0));
  g.fillStyle = st; oval(g, fx - W * 0.1, fy, W * 0.75, 0.6 * u); g.fill();
  for (const [t, rr, col, a] of [[0.35, 7, c.ink, 0.12], [0.6, 3.5, c.ink2, 0.2], [0.95, 11, c.ink2, 0.08], [1.35, 5, c.ink, 0.14]]) {
    const gx = fx + (cx - fx) * t * 1.4, gy = fy + (hz - fy) * t * 1.1;
    g.fillStyle = alpha(light(col, 0.5), a * 0.6); path(g, ngon(6, gx, gy, rr * u, 0.3)); g.fill();
    g.strokeStyle = alpha(light(col, 0.5), a * 1.6); g.lineWidth = 0.4 * u; path(g, ngon(6, gx, gy, rr * u, 0.3)); g.stroke();
  }
  g.restore();
  // spare coins lying on the stage floor
  for (const [x, y, k] of [[0.2, 0.79, 7], [0.78, 0.83, 8], [0.62, 0.9, 6], [0.3, 0.92, 9]]) {
    g.save(); g.translate(W * x, H * y); g.scale(1, 0.38);
    g.fillStyle = "rgba(0,0,0,0.5)"; disc(g, 1 * u, 3 * u, k * u * 1.05);
    g.fillStyle = "#8a5a10"; disc(g, 0, 2.2 * u, k * u); coin(g, 0, 0, k * u, u);
    g.restore();
    pA_bloom(g, W * x, H * y, k * u * 1.6, "#ffb340", 0.2);
  }
  // depth-of-field bokeh, foreground and far
  for (let i = 0; i < 9; i++) {
    const top = i < 3, x = r() * W, y = top ? H * (0.03 + r() * 0.08) : H * (0.8 + r() * 0.18), R2 = (top ? 4 + r() * 6 : 8 + r() * 14) * u;
    pA_bloom(g, x, y, R2, r() < 0.5 ? c.ink : c.ink2, top ? 0.2 : 0.26);
    g.strokeStyle = alpha(light(r() < 0.5 ? c.ink : c.ink2, 0.4), 0.12); g.lineWidth = 0.5 * u; ring(g, x, y, R2 * 0.7);
  }
  // film grain
  for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.12)"; g.fillRect(r() * W, r() * H, 0.6 * u, 0.6 * u); }
  // vignette
  const vg = g.createRadialGradient(cx, H * 0.45, W * 0.4, cx, H * 0.45, H * 0.62);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. FIRST SEND: a prehistoric cave wall
// a hand silhouette path (fingers spread), pointing up, s across
function pA_handPath(g, x, y, s, rot) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
  g.beginPath(); g.roundRect(-0.21, -0.12, 0.42, 0.42, 0.14); g.roundRect(-0.15, 0.1, 0.3, 0.55, 0.05);
  for (const [fx, fy, a, L] of [[-0.2, 0.1, -0.95, 0.34], [-0.14, -0.07, -0.26, 0.46], [-0.03, -0.1, -0.06, 0.52], [0.08, -0.09, 0.12, 0.47], [0.17, -0.04, 0.34, 0.36]]) {
    g.save(); g.translate(fx, fy); g.rotate(a); g.roundRect(-0.05, -L, 0.1, L + 0.1, 0.05); g.restore();
  }
  g.restore();
}
// a sprayed hand stencil: pigment blown round a hand, the rock left bare inside
function pA_handStencil(g, x, y, s, rot, col, rock, r, u) {
  const sg = g.createRadialGradient(x, y - s * 0.08, s * 0.2, x, y - s * 0.08, s * 0.95);
  sg.addColorStop(0, alpha(col, 0.95)); sg.addColorStop(0.45, alpha(col, 0.8)); sg.addColorStop(0.75, alpha(col, 0.3)); sg.addColorStop(1, alpha(col, 0));
  g.fillStyle = sg; g.fillRect(x - s, y - s * 1.1, s * 2, s * 2.1);
  for (let i = 0; i < 320; i++) { const a = r() * TAU, d = s * (0.3 + Math.pow(r(), 0.6) * 0.55); g.fillStyle = alpha(col, 0.35 + r() * 0.5); disc(g, x + Math.cos(a) * d, y - s * 0.05 + Math.sin(a) * d * 1.1, (0.2 + r() * 0.6) * u); }
  pA_handPath(g, x, y, s, rot); g.fillStyle = rock; g.fill();
}
// a running Sendling as a cave painter draws a beast: round body, ears, legs mid-gallop
function pA_caveSendling(g, x, y, s, col, dir, ph, outline, u) {
  g.save(); g.translate(x, y); g.scale(dir, 1);
  g.fillStyle = col; g.strokeStyle = col; g.lineCap = "round"; g.lineJoin = "round";
  g.lineWidth = s * 0.11;
  const k = Math.sin(ph);
  // legs: front pair reaching, back pair pushing
  for (const [lx, a] of [[0.18, 0.7 + k * 0.3], [0.1, 0.35 - k * 0.2], [-0.16, -0.55 - k * 0.25], [-0.24, -0.2 + k * 0.2]]) {
    const kx = lx * s + Math.sin(a) * s * 0.22, ky = s * 0.26 + Math.cos(a) * s * 0.12;
    g.beginPath(); g.moveTo(lx * s, s * 0.18); g.lineTo(kx, ky); g.lineTo(kx + Math.sin(a * 1.4) * s * 0.18, ky + s * 0.2); g.stroke();
  }
  // ears
  for (const ex of [-0.1, 0.12]) { g.beginPath(); g.ellipse(ex * s, -s * 0.34, s * 0.06, s * 0.13, ex * 3, 0, TAU); outline ? g.stroke() : g.fill(); }
  // body
  g.beginPath(); g.ellipse(0, 0, s * 0.36, s * 0.3, -0.12, 0, TAU);
  if (outline) { g.lineWidth = s * 0.07; g.stroke(); } else g.fill();
  // eye and arm
  g.fillStyle = outline ? col : alpha("#000000", 0.55); disc(g, s * 0.16, -s * 0.06, s * 0.04);
  g.lineWidth = s * 0.07; seg(g, s * 0.2, s * 0.05, s * 0.42, -s * 0.06);
  g.restore();
}
function pA_crack(g, x, y, len, ang, u, r, depth = 0) {
  const pts = [[x, y]];
  let px = x, py = y, a = ang;
  for (let i = 0; i < 10; i++) { a += (r() - 0.5) * 0.9; px += Math.cos(a) * len / 10; py += Math.sin(a) * len / 10; pts.push([px, py]); }
  g.strokeStyle = "rgba(255,240,215,0.2)"; g.lineWidth = (1.1 - depth * 0.4) * u; g.save(); g.translate(0.6 * u, 0.6 * u); path(g, pts, false); g.stroke(); g.restore();
  g.strokeStyle = "rgba(20,10,5,0.6)"; g.lineWidth = (0.9 - depth * 0.35) * u; path(g, pts, false); g.stroke();
  if (depth < 1) for (let i = 0; i < 2; i++) { const p = pts[2 + Math.floor(r() * 7)]; pA_crack(g, p[0], p[1], len * 0.4, a + (r() < 0.5 ? 1 : -1) * (0.6 + r()), u, r, depth + 1); }
}
function pA_cave(g, W, H, c, r) {
  const u = W / 120, cx = W / 2;
  const rock = mix("#9c7a56", c.base, 0.33), rockD = dark(rock, 0.35), rockL = light(rock, 0.25);
  const base = g.createLinearGradient(0, 0, W * 0.3, H);
  base.addColorStop(0, mix(rock, rockD, 0.4)); base.addColorStop(0.3, rock); base.addColorStop(0.55, mix(rock, rockL, 0.4)); base.addColorStop(0.8, rock); base.addColorStop(1, rockD);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  const ochre = "#d08a34", red = "#a83a22", char = "#1a120d", bone = "#efe2c6";
  const pig1 = mix(red, c.ink, 0.38), pig2 = mix(ochre, c.ink2, 0.38);
  // hand stencils sprayed straight onto the bare wall
  pA_handStencil(g, W * 0.24, H * 0.17, W * 0.3, -0.3, red, base, r, u);
  pA_handStencil(g, W * 0.8, H * 0.385, W * 0.26, 0.35, pig2, base, r, u);
  pA_handStencil(g, W * 0.2, H * 0.66, W * 0.27, -0.15, pig1, base, r, u);
  pA_handStencil(g, W * 0.82, H * 0.77, W * 0.22, 0.4, char, base, r, u);
  // mineral stains: iron runs and white calcite
  for (let i = 0; i < 14; i++) {
    const x = r() * W, y = r() * H, L = (20 + r() * 70) * u, w = (1 + r() * 4) * u;
    const sg = g.createLinearGradient(0, y, 0, y + L);
    const col = r() < 0.6 ? "#7a3a14" : "#f2ead8";
    sg.addColorStop(0, alpha(col, 0)); sg.addColorStop(0.2, alpha(col, 0.22)); sg.addColorStop(1, alpha(col, 0));
    g.fillStyle = sg; g.fillRect(x, y, w, L);
  }
  // dots and tally marks: the oldest count of sends
  g.fillStyle = alpha(red, 0.85);
  for (let i = 0; i < 9; i++) disc(g, W * (0.5 + i * 0.045), H * 0.135 + Math.sin(i) * u, 1.8 * u);
  g.strokeStyle = alpha(char, 0.8); g.lineCap = "round"; g.lineWidth = 1.4 * u;
  for (let i = 0; i < 7; i++) seg(g, W * (0.52 + i * 0.05), H * 0.155, W * (0.52 + i * 0.05) + u, H * 0.175);
  g.strokeStyle = alpha(char, 0.8); seg(g, W * 0.5, H * 0.17, W * 0.88, H * 0.162);
  // herd running across the top
  const herd = [[0.2, 0.245, 0.2, pig2, false], [0.42, 0.235, 0.17, char, true], [0.6, 0.25, 0.22, red, false], [0.82, 0.24, 0.16, ochre, false], [0.33, 0.285, 0.15, pig1, false], [0.72, 0.29, 0.18, char, true], [0.52, 0.3, 0.12, ochre, false]];
  for (const [x, y, k, col] of herd) pA_caveSendling(g, W * x, H * y, W * k * 1.25, alpha(col, 0.9), 1, r() * 6, false, u);
  // motion lines behind the herd
  g.strokeStyle = alpha(char, 0.5); g.lineWidth = 0.8 * u;
  for (let i = 0; i < 5; i++) { const y = H * (0.23 + i * 0.016); seg(g, W * 0.04, y, W * 0.1, y); }
  // a dotted aura round the great painted Sendy
  const sx = cx, sy = H * 0.46, s = W * 0.78;
  g.fillStyle = alpha(red, 0.75);
  for (let k = 0; k < 2; k++) for (let i = 0; i < 46; i++) { const a = (i / 46) * TAU, R1 = s * (0.58 + k * 0.08); disc(g, sx + Math.cos(a) * R1 * 0.85, sy + s * 0.05 + Math.sin(a) * R1, (1.3 - k * 0.3) * u); }
  // the great painted Sendy: rare green mineral, ochre limbs, charcoal line
  const green = mix("#7fa83a", SENDY_PAL.body, 0.45);
  const pal = { body: green, limb: ochre, hand: mix(ochre, "#f0c060", 0.4), fin: red, ring: char, white: bone, pupil: char, brow: char, cheek: mix(red, "#ff8f8f", 0.4), mouth: char, tongue: mix(red, "#ff7aa0", 0.35), flame: mix(ochre, red, 0.4), flameHi: "#f0c050" };
  g.save(); g.globalAlpha = 0.93;
  sendy(g, sx, sy, s, { style: "flat", mood: "happy", arms: [2.2, 2.45], pal, line: char, lw: 1.5 * u });
  g.restore();
  // the painter's loose second contour and shading strokes
  const P = sendyParts({ mood: "happy", arms: [2.2, 2.45] });
  g.save(); g.translate(sx + 0.8 * u, sy + 0.5 * u); g.scale(s, s);
  g.strokeStyle = alpha(char, 0.45); g.lineWidth = 1 * u / s; g.stroke(P.body);
  g.restore();
  g.save(); g.translate(sx, sy); g.scale(s, s); g.clip(P.body);
  g.strokeStyle = alpha(mix(green, "#2a3a10", 0.6), 0.55); g.lineWidth = 2.2 * u / s; g.lineCap = "round";
  for (let i = 0; i < 9; i++) { const y = -0.2 + i * 0.075; g.beginPath(); g.moveTo(0.33, y); g.quadraticCurveTo(0.24, y + 0.03, 0.2, y + 0.1); g.stroke(); }
  g.fillStyle = alpha(bone, 0.25); g.beginPath(); g.ellipse(-0.17, -0.18, 0.05, 0.14, 0.4, 0, TAU); g.fill();
  g.restore();
  // pigment worn off where the stone shows through
  for (let i = 0; i < 900; i++) { const X = sx + (r() - 0.5) * s, Y = sy + (r() - 0.45) * s * 1.55; g.fillStyle = alpha(r() < 0.5 ? rock : rockL, 0.25 + r() * 0.35); const k = (0.3 + r() * 1.1) * u; g.fillRect(X, Y, k, k * (0.5 + r())); }
  // a lower herd going the other way, and a glitchy beast in charcoal
  const herd2 = [[0.28, 0.8, 0.19, red, false], [0.5, 0.82, 0.16, char, true], [0.68, 0.795, 0.2, pig2, false], [0.4, 0.855, 0.14, ochre, false], [0.6, 0.86, 0.13, pig1, false]];
  for (const [x, y, k, col] of herd2) pA_caveSendling(g, W * x, H * y, W * k * 1.3, alpha(col, 0.9), -1, r() * 6, false, u);
  // spiral and zig-zag signs
  g.strokeStyle = alpha(pig2, 0.85); g.lineWidth = 1.3 * u; g.beginPath();
  for (let t = 0; t < 18; t += 0.2) { const rr = t * 0.45 * u, x = W * 0.86 + Math.cos(t) * rr, y = H * 0.63 + Math.sin(t) * rr; t ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  g.strokeStyle = alpha(red, 0.8); g.beginPath();
  for (let i = 0; i < 8; i++) g.lineTo(W * (0.08 + i * 0.022), H * 0.5 + (i % 2 ? 3 : -3) * u);
  g.stroke();
  g.fillStyle = alpha(char, 0.75); for (let i = 0; i < 12; i++) disc(g, W * (0.3 + (i % 6) * 0.07), H * (0.72 + Math.floor(i / 6) * 0.018), 1.3 * u);
  // bumps and hollows of the rock, lit by the torch from the upper left: the paint follows them
  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * H, R = (5 + r() * 18) * u, rot = r() * 3;
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, 0.45 + r() * 0.5);
    const dg = g.createRadialGradient(R * 0.25, R * 0.3, 0, R * 0.25, R * 0.3, R);
    dg.addColorStop(0, alpha(rockD, 0.2)); dg.addColorStop(1, alpha(rockD, 0));
    g.fillStyle = dg; g.fillRect(-R, -R, R * 2.5, R * 2.5);
    const bg = g.createRadialGradient(-R * 0.2, -R * 0.25, 0, -R * 0.2, -R * 0.25, R * 0.8);
    bg.addColorStop(0, alpha(rockL, 0.2)); bg.addColorStop(1, alpha(rockL, 0));
    g.fillStyle = bg; g.fillRect(-R, -R, R * 2, R * 2); g.restore();
  }
  // cracks through rock and paint
  for (let i = 0; i < 6; i++) pA_crack(g, r() * W, r() * H, (30 + r() * 50) * u, r() * TAU, u, r);
  // grain: pigment soaked unevenly into the stone
  for (let i = 0; i < 2600; i++) { const t = r(); g.fillStyle = t < 0.45 ? alpha(rockD, 0.35) : t < 0.8 ? alpha(rockL, 0.28) : alpha(rock, 0.6); const k = (0.3 + r() * 0.9) * u; g.fillRect(r() * W, r() * H, k, k); }
  // torchlight
  pA_bloom(g, cx, H * 0.46, W * 0.9, "#ff9a40", 0.16);
  const vg = g.createRadialGradient(cx, H * 0.47, W * 0.35, cx, H * 0.47, H * 0.58);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(0.7, "rgba(15,5,0,0.35)"); vg.addColorStop(1, "rgba(10,3,0,0.8)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. SUN BARGE: an Egyptian wall painting on papyrus
const pA_EG = { black: "#17120d", red: "#b8442a", gold: "#d9a52e", white: "#f5ecd6", green: "#3f8a4a", pap: "#e8d3a2" };
// an invented glyph (Sendy-world signs only), centred at x, y, size k
function pA_glyph(g, kind, x, y, k, fill, u) {
  const E = pA_EG; g.save(); g.translate(x, y); g.lineJoin = "round"; g.lineCap = "round";
  const lw = Math.max(0.6, 0.55 * u);
  const ink = () => { g.fillStyle = fill; g.fill(); g.strokeStyle = E.black; g.lineWidth = lw; g.stroke(); };
  if (kind === 0) { // rocket
    g.beginPath(); g.moveTo(0, -k * 0.5); g.quadraticCurveTo(k * 0.22, -k * 0.2, k * 0.14, k * 0.25); g.lineTo(-k * 0.14, k * 0.25); g.quadraticCurveTo(-k * 0.22, -k * 0.2, 0, -k * 0.5); ink();
    g.beginPath(); g.moveTo(-k * 0.14, k * 0.05); g.lineTo(-k * 0.3, k * 0.35); g.lineTo(-k * 0.12, k * 0.25); ink();
    g.beginPath(); g.moveTo(k * 0.14, k * 0.05); g.lineTo(k * 0.3, k * 0.35); g.lineTo(k * 0.12, k * 0.25); ink();
    g.beginPath(); g.moveTo(-k * 0.08, k * 0.3); g.lineTo(0, k * 0.5); g.lineTo(k * 0.08, k * 0.3); g.closePath(); g.fillStyle = E.red; g.fill();
  } else if (kind === 1) { // drop
    g.beginPath(); g.moveTo(0, -k * 0.45); g.bezierCurveTo(k * 0.3, -k * 0.1, k * 0.3, k * 0.4, 0, k * 0.4); g.bezierCurveTo(-k * 0.3, k * 0.4, -k * 0.3, -k * 0.1, 0, -k * 0.45); ink();
    g.fillStyle = E.black; disc(g, -k * 0.07, k * 0.08, k * 0.04); disc(g, k * 0.07, k * 0.08, k * 0.04);
  } else if (kind === 2) { // coin
    g.beginPath(); g.arc(0, 0, k * 0.32, 0, TAU); ink(); g.strokeStyle = E.black; g.lineWidth = lw; ring(g, 0, 0, k * 0.18); g.fillStyle = E.black; disc(g, 0, 0, k * 0.06);
  } else if (kind === 3) { // waves
    g.strokeStyle = fill; g.lineWidth = lw * 2;
    for (let j = -1; j <= 1; j++) { g.beginPath(); for (let i = 0; i <= 6; i++) g.lineTo(-k * 0.42 + i * k * 0.14, j * k * 0.22 + (i % 2 ? -k * 0.07 : k * 0.07)); g.stroke(); }
  } else if (kind === 4) { // eye
    g.beginPath(); g.moveTo(-k * 0.42, 0); g.quadraticCurveTo(0, -k * 0.32, k * 0.42, 0); g.quadraticCurveTo(0, k * 0.28, -k * 0.42, 0); g.fillStyle = E.white; g.fill(); g.strokeStyle = E.black; g.lineWidth = lw * 1.4; g.stroke();
    g.fillStyle = fill; disc(g, 0, 0, k * 0.12); g.fillStyle = E.black; disc(g, 0, 0, k * 0.06);
  } else if (kind === 5) { // star
    path(g, starPts(0, 0, k * 0.4, k * 0.16, 5)); ink();
  } else if (kind === 6) { // skateboard
    g.beginPath(); g.roundRect(-k * 0.45, -k * 0.1, k * 0.9, k * 0.16, k * 0.08); ink();
    g.fillStyle = E.black; disc(g, -k * 0.26, k * 0.16, k * 0.07); disc(g, k * 0.26, k * 0.16, k * 0.07);
  } else if (kind === 7) { // summit
    path(g, [[-k * 0.45, k * 0.3], [0, -k * 0.4], [k * 0.45, k * 0.3]]); ink();
    path(g, [[-k * 0.13, -k * 0.2], [0, -k * 0.4], [k * 0.13, -k * 0.2], [0, -k * 0.13]]); g.fillStyle = E.white; g.fill();
  } else if (kind === 8) { // sendling head
    g.beginPath(); g.ellipse(-k * 0.16, -k * 0.25, k * 0.07, k * 0.13, -0.4, 0, TAU); ink(); g.beginPath(); g.ellipse(k * 0.16, -k * 0.25, k * 0.07, k * 0.13, 0.4, 0, TAU); ink();
    g.beginPath(); g.ellipse(0, k * 0.04, k * 0.3, k * 0.28, 0, 0, TAU); ink(); g.fillStyle = E.black; disc(g, -k * 0.1, 0, k * 0.04); disc(g, k * 0.1, 0, k * 0.04);
  } else { // flame
    g.beginPath(); g.moveTo(0, -k * 0.45); g.quadraticCurveTo(k * 0.35, 0, k * 0.15, k * 0.4); g.lineTo(-k * 0.15, k * 0.4); g.quadraticCurveTo(-k * 0.35, 0, 0, -k * 0.45); ink();
  }
  g.restore();
}
// the classic block border: coloured segments between black lines
function pA_blockBand(g, x0, x1, y, h, cols, u) {
  g.fillStyle = pA_EG.black; g.fillRect(x0, y, x1 - x0, h);
  const n = Math.max(4, Math.round((x1 - x0) / (h * 1.6))), w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(x0 + i * w + 0.35 * u, y + 0.5 * u, w - 0.7 * u, h - 1 * u); g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(x0 + i * w + 0.35 * u, y + 0.5 * u, w - 0.7 * u, h * 0.2); }
}
// a lotus in profile: fanned petals with sepals
function pA_lotus(g, x, y, k, petal, sepal, u) {
  const E = pA_EG;
  g.lineWidth = Math.max(0.6, 0.5 * u); g.strokeStyle = E.black;
  for (const a of [-0.55, 0.55, -0.27, 0.27, 0]) { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(k * 0.16, -k * 0.5, 0, -k); g.quadraticCurveTo(-k * 0.16, -k * 0.5, 0, 0); g.fillStyle = Math.abs(a) > 0.4 ? sepal : petal; g.fill(); g.stroke(); g.restore(); }
  g.beginPath(); g.moveTo(x - k * 0.3, y - k * 0.1); g.quadraticCurveTo(x, y + k * 0.25, x + k * 0.3, y - k * 0.1); g.closePath(); g.fillStyle = sepal; g.fill(); g.stroke();
}
function pA_egypt(g, W, H, c, r) {
  const u = W / 120, cx = W / 2, E = pA_EG;
  const lapis = mix(c.ink, "#1d3f9a", 0.3), turq = mix(c.ink2, "#1fa6a0", 0.3);
  const frame = c.base, fr = 6 * u;
  // frame band in the deck colour, with gold fillets
  g.fillStyle = frame; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 300; i++) { g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.07)"; g.fillRect(r() * W, r() * H, 0.8 * u, 0.8 * u); }
  // papyrus panel
  g.save(); rrect(g, fr, fr, W - fr * 2, H - fr * 2, W / 2 - fr); g.clip();
  g.fillStyle = E.pap; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 1.1 * u) { g.fillStyle = `rgba(120,80,30,${0.03 + r() * 0.07})`; g.fillRect(0, y, W, 0.45 * u); }
  for (let x = 0; x < W; x += 1.6 * u) { g.fillStyle = `rgba(255,250,230,${0.04 + r() * 0.08})`; g.fillRect(x, 0, 0.4 * u, H); }
  for (let i = 0; i < 6; i++) { const y = r() * H; g.fillStyle = "rgba(90,55,20,0.06)"; g.fillRect(0, y, W, (2 + r() * 4) * u); }
  const ed = g.createLinearGradient(0, 0, W, 0); ed.addColorStop(0, "rgba(110,60,20,0.35)"); ed.addColorStop(0.15, "rgba(110,60,20,0)"); ed.addColorStop(0.85, "rgba(110,60,20,0)"); ed.addColorStop(1, "rgba(110,60,20,0.35)");
  g.fillStyle = ed; g.fillRect(0, 0, W, H);
  // starry ceiling under the nose
  const ce = H * 0.115;
  g.fillStyle = mix(lapis, "#0e1a40", 0.35); g.fillRect(0, 0, W, ce);
  g.fillStyle = E.gold;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const x = W * (0.1 + i * 0.16 + (j % 2) * 0.08), y = ce - (j + 0.6) * W * 0.11; if (y > 0) poly(g, starPts(x, y, 2.6 * u, 1 * u, 5)); }
  pA_blockBand(g, 0, W, ce, 4 * u, [E.red, lapis, E.gold, turq], u);
  // winged sun disc over everything
  const wy = H * 0.165, dr = W * 0.075;
  for (const sg of [-1, 1]) {
    const rows = [[lapis, 0.46, 0.05], [turq, 0.4, 0.035], [E.red, 0.33, 0.03], [E.gold, 0.25, 0.025]];
    rows.forEach(([col, span, th], k) => {
      const y1 = wy - dr * 0.3 + k * W * 0.032, x0 = cx + sg * dr * 0.7, x1 = cx + sg * W * span;
      g.beginPath(); g.moveTo(x0, y1); g.quadraticCurveTo((x0 + x1) / 2, y1 - W * 0.03, x1, y1 + W * 0.02); g.lineTo(x1, y1 + W * th + W * 0.02); g.quadraticCurveTo((x0 + x1) / 2, y1 + W * th - W * 0.02, x0, y1 + W * th); g.closePath();
      g.fillStyle = col; g.fill(); g.strokeStyle = E.black; g.lineWidth = 0.55 * u; g.stroke();
      g.save(); g.clip(); g.lineWidth = 0.4 * u;
      for (let x = x0; sg * (x1 - x) > 0; x += sg * W * 0.025) seg(g, x, y1 - W * 0.05, x + sg * W * 0.01, y1 + W * 0.1);
      g.restore();
    });
  }
  g.beginPath(); g.arc(cx, wy, dr, 0, TAU); const dg = g.createRadialGradient(cx - dr * 0.3, wy - dr * 0.3, 0, cx, wy, dr); dg.addColorStop(0, "#f6c040"); dg.addColorStop(1, E.red);
  g.fillStyle = dg; g.fill(); g.strokeStyle = E.black; g.lineWidth = 0.8 * u; g.stroke();
  g.strokeStyle = E.gold; g.lineWidth = 0.6 * u; ring(g, cx, wy, dr * 0.75);
  pA_blockBand(g, 0, W, H * 0.215, 4 * u, [lapis, E.gold, E.red, turq, E.green], u);
  // the main register: Sendy riding the sun barge between columns of glyphs
  const top = H * 0.215 + 4 * u, wt = H * 0.6 - W * 0.1, kb = wt - W * 0.004, ht = kb - W * 0.055, s = W * 0.7, sy = ht + W * 0.03 - s * 0.5;
  const colBot = ht - W * 0.2;
  for (const [x0, x1, seed] of [[W * 0.06, W * 0.2, 0], [W * 0.8, W * 0.94, 3]]) {
    g.strokeStyle = E.black; g.lineWidth = 0.6 * u; seg(g, x0, top, x0, colBot); seg(g, x1, top, x1, colBot); seg(g, x0, colBot, x1, colBot);
    const k = (x1 - x0) * 0.78, n = Math.floor((colBot - top) / (k * 1.15));
    const gap = (colBot - top) / n;
    for (let i = 0; i < n; i++) { const kind = (i * 3 + seed + Math.floor(r() * 2)) % 9; pA_glyph(g, kind, (x0 + x1) / 2, top + gap * (i + 0.5), k, [lapis, turq, E.red, E.gold, E.green][(i + seed) % 5], u); }
  }
  // the canopy behind him, a sun disc with its rays
  const cl = W * 0.235, cw = W * 0.53, ctop = top + W * 0.035;
  g.fillStyle = alpha(turq, 0.22); g.fillRect(cl, ctop, cw, ht - ctop);
  g.strokeStyle = E.black; g.lineWidth = 0.6 * u; g.strokeRect(cl, ctop, cw, ht - ctop);
  for (let i = 0; i < 13; i++) { g.fillStyle = [E.red, lapis, E.gold][i % 3]; g.fillRect(cl + i * cw / 13 + 0.3 * u, ctop, cw / 13 - 0.6 * u, W * 0.035); }
  g.fillStyle = E.black; g.fillRect(cl, ctop + W * 0.035, cw, 0.5 * u);
  const dsy = Math.min(sy - s * 0.66, ctop + W * 0.16);
  g.save(); g.beginPath(); g.rect(cl, ctop + W * 0.04, cw, ht - ctop); g.clip();
  g.strokeStyle = alpha(E.gold, 0.7); g.lineWidth = 0.5 * u;
  for (let i = -8; i <= 8; i++) seg(g, cx, dsy, cx + i * W * 0.07, ht);
  g.fillStyle = E.gold; for (let i = -8; i <= 8; i++) { const t = 0.86, x = cx + i * W * 0.07 * t, y = dsy + (ht - dsy) * t; disc(g, x, y, 0.9 * u); }
  g.restore();
  g.beginPath(); g.arc(cx, dsy, W * 0.07, 0, TAU); const dg2 = g.createRadialGradient(cx - W * 0.02, dsy - W * 0.02, 0, cx, dsy, W * 0.07); dg2.addColorStop(0, "#f8cf50"); dg2.addColorStop(1, E.gold);
  g.fillStyle = dg2; g.fill(); g.strokeStyle = E.black; g.lineWidth = 0.7 * u; g.stroke();
  g.save(); g.beginPath(); g.rect(0, 0, W, kb - W * 0.01); g.clip();
  sendy(g, cx, sy, s, { style: "flat", mood: "happy", arms: [2.75, 2.75], line: E.black, lw: 1.4 * u });
  g.restore();
  // the reed barge: a long crescent of bound papyrus
  const hl = W * 0.03, hr = W * 0.97, ey = ht - W * 0.2;
  const hull = new Path2D();
  hull.moveTo(hl, ey);
  hull.bezierCurveTo(W * 0.1, kb, W * 0.2, kb, W * 0.3, kb); hull.lineTo(W * 0.7, kb); hull.bezierCurveTo(W * 0.8, kb, W * 0.9, kb, hr, ey);
  hull.lineTo(hr - W * 0.025, ey + W * 0.01);
  hull.bezierCurveTo(W * 0.86, ht, W * 0.8, ht, W * 0.7, ht); hull.lineTo(W * 0.3, ht); hull.bezierCurveTo(W * 0.2, ht, W * 0.14, ht, hl + W * 0.025, ey + W * 0.01);
  hull.closePath();
  g.fillStyle = mix("#c9a24a", E.gold, 0.4); g.fill(hull);
  g.save(); g.clip(hull);
  g.strokeStyle = alpha(E.black, 0.45); g.lineWidth = 0.3 * u;
  for (let k = 1; k < 4; k++) { g.save(); g.translate(0, (k * (kb - ht)) / 4); g.stroke(hull); g.restore(); }
  for (let x = W * 0.08; x < W * 0.95; x += W * 0.06) { g.fillStyle = E.black; g.fillRect(x, ey - W * 0.05, 0.4 * u, H); g.fillStyle = turq; g.fillRect(x + 0.4 * u, ey - W * 0.05, 1.2 * u, H); g.fillStyle = E.black; g.fillRect(x + 1.6 * u, ey - W * 0.05, 0.4 * u, H); }
  g.restore();
  g.strokeStyle = E.black; g.lineWidth = 0.9 * u; g.stroke(hull);
  // papyrus-umbel prow and stern
  for (const sg of [-1, 1]) {
    const x = sg < 0 ? hl + W * 0.012 : hr - W * 0.012, y = ey + W * 0.004;
    g.save(); g.translate(x, y); g.rotate(-sg * 0.55);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-W * 0.06, -W * 0.08); g.quadraticCurveTo(0, -W * 0.115, W * 0.06, -W * 0.08); g.closePath();
    g.fillStyle = E.green; g.fill(); g.strokeStyle = E.black; g.lineWidth = 0.6 * u; g.stroke();
    for (let i = -2; i <= 2; i++) seg(g, 0, 0, i * W * 0.025, -W * 0.095);
    g.restore();
  }
  // steering oar
  g.strokeStyle = E.black; g.lineWidth = 1 * u; seg(g, W * 0.78, ht - W * 0.08, W * 0.9, kb + W * 0.07);
  g.fillStyle = E.red; g.beginPath(); g.ellipse(W * 0.9, kb + W * 0.06, W * 0.012, W * 0.04, -0.5, 0, TAU); g.fill(); g.lineWidth = 0.5 * u; g.stroke();
  // the water
  const wb = H * 0.6;
  g.save(); g.beginPath(); g.rect(0, wt, W, wb - wt); g.clip();
  g.fillStyle = mix(lapis, "#2a6bb0", 0.4); g.fillRect(0, wt, W, wb - wt);
  g.strokeStyle = E.black; g.lineWidth = 0.55 * u;
  for (let y = wt + 2.2 * u; y < wb + 3 * u; y += 3.2 * u) { g.beginPath(); for (let x = 0, i = 0; x <= W + 3 * u; x += 3 * u, i++) g.lineTo(x, y + (i % 2 ? -1.1 : 1.1) * u); g.stroke(); }
  g.restore();
  g.strokeStyle = E.black; g.lineWidth = 1 * u; g.stroke(hull);
  pA_blockBand(g, 0, W, wb, 4 * u, [E.red, E.gold, lapis, turq], u);
  // procession of Sendlings bearing SEND coins
  const r2t = wb + 4 * u, r2b = H * 0.7, pk = Math.min(W * 0.16, (r2b - r2t) * 0.5), py = r2b - pk * 0.62;
  g.strokeStyle = E.black; g.lineWidth = 0.6 * u; seg(g, 0, r2b - 0.5 * u, W, r2b - 0.5 * u);
  const cols = [turq, E.red, lapis, E.gold];
  for (let i = 0; i < 4; i++) {
    const x = W * (0.15 + i * 0.235);
    pA_glyph(g, 2, x, py - pk * 0.85, pk * 0.65, E.gold, u);
    sendling(g, x, py, pk, cols[i]);
    pA_glyph(g, [0, 1, 5, 7][i], x + W * 0.105, py - pk * 0.2, pk * 0.45, cols[(i + 2) % 4], u);
  }
  pA_blockBand(g, 0, W, r2b, 4 * u, [lapis, E.red, turq, E.gold, E.green], u);
  // lotus and papyrus border
  const r3t = r2b + 4 * u, r3b = H * 0.795, lk = Math.min(W * 0.14, (r3b - r3t) * 0.55), ly = r3b - lk * 0.75;
  for (let i = 0; i < 6; i++) {
    const x = W * (0.09 + i * 0.165), bud = i % 2;
    g.strokeStyle = E.green; g.lineWidth = 1.2 * u; seg(g, x, ly, x, r3b);
    if (bud) { g.beginPath(); g.moveTo(x, ly - lk * 0.8); g.quadraticCurveTo(x + lk * 0.3, ly - lk * 0.2, x, ly); g.quadraticCurveTo(x - lk * 0.3, ly - lk * 0.2, x, ly - lk * 0.8); g.fillStyle = turq; g.fill(); g.strokeStyle = E.black; g.lineWidth = 0.5 * u; g.stroke(); }
    else pA_lotus(g, x, ly, lk, mix(E.white, c.ink2, 0.35), lapis, u);
  }
  pA_blockBand(g, 0, W, r3b, 4 * u, [E.gold, lapis, E.red, turq], u);
  // a name ring: SENDY written in invented glyphs, flanked by little rockets
  const r4t = r3b + 4 * u, ry0 = r4t + W * 0.13, rw = W * 0.56, rh = W * 0.15;
  g.fillStyle = E.white; rrect(g, cx - rw / 2, ry0 - rh / 2, rw, rh, rh / 2); g.fill();
  g.strokeStyle = E.black; g.lineWidth = 1.2 * u; g.stroke(); g.strokeStyle = E.red; g.lineWidth = 0.6 * u; rrect(g, cx - rw / 2 + 1.5 * u, ry0 - rh / 2 + 1.5 * u, rw - 3 * u, rh - 3 * u, rh / 2 - 1.5 * u); g.stroke();
  g.fillStyle = E.black; g.fillRect(cx + rw / 2, ry0 - rh * 0.4, 1.2 * u, rh * 0.8);
  [1, 3, 8, 2, 0].forEach((kd, i) => pA_glyph(g, kd, cx - rw * 0.34 + i * rw * 0.17, ry0, rh * 0.62, [lapis, turq, E.red, E.gold, E.green][i], u));
  pA_glyph(g, 0, W * 0.12, ry0, W * 0.11, E.red, u); pA_glyph(g, 0, W * 0.88, ry0, W * 0.11, lapis, u);
  // a chequer of tiles down to the tail
  const r5 = ry0 + rh / 2 + W * 0.06;
  const dado = [E.gold, E.black, E.red, E.black, lapis, E.black, E.white, E.black, turq, E.black];
  for (let j = 0, y = r5; y < H; j++) { const h = (j % 2 ? 0.8 : 3.2) * u; g.fillStyle = dado[j % dado.length]; g.fillRect(0, y, W, h); y += h; }
  g.restore();
  // inner frame edge
  g.strokeStyle = E.gold; g.lineWidth = 1 * u; rrect(g, fr - 0.5 * u, fr - 0.5 * u, W - fr * 2 + u, H - fr * 2 + u, W / 2 - fr); g.stroke();
  g.strokeStyle = E.black; g.lineWidth = 0.5 * u; rrect(g, fr, fr, W - fr * 2, H - fr * 2, W / 2 - fr); g.stroke();
  g.strokeStyle = alpha(isLight(frame) ? E.black : E.gold, 0.5); g.lineWidth = 0.5 * u; rrect(g, fr * 0.45, fr * 0.45, W - fr * 0.9, H - fr * 0.9, W / 2 - fr * 0.45); g.stroke();
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. OLYMPIC SEND: Greek black-figure pottery
// running meander (Greek key) between two lines
function pA_meander(g, x0, x1, y, h, col, u) {
  g.strokeStyle = col; g.lineWidth = h * 0.13; g.lineJoin = "miter"; g.lineCap = "square";
  seg(g, x0, y, x1, y); seg(g, x0, y + h, x1, y + h);
  const k = h * 0.7, top = y + h * 0.15;
  for (let x = x0 + h * 0.15; x + k <= x1; x += k * 1.05) {
    path(g, [[x, top + k], [x, top], [x + k * 0.85, top], [x + k * 0.85, top + k * 0.65], [x + k * 0.38, top + k * 0.65], [x + k * 0.38, top + k * 0.33]], false); g.stroke();
  }
  g.lineCap = "butt";
}
// a palmette: a fan of petals springing from a little heart
function pA_palmette(g, x, y, k, dir, col) {
  g.fillStyle = col;
  for (let i = -3; i <= 3; i++) { const a = i * 0.32; g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.ellipse(0, -dir * k * 0.55, k * 0.09, k * 0.42, 0, 0, TAU); g.fill(); g.restore(); }
  g.beginPath(); g.arc(x, y, k * 0.16, 0, TAU); g.fill();
}
// a Sendling athlete in black silhouette, incised
function pA_bfRunner(g, x, y, s, dir, slip, inc, add, ph, u) {
  g.save(); g.translate(x, y); g.scale(dir, 1);
  g.strokeStyle = slip; g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = s * 0.12;
  const legs = [[0.12, 0.9 + ph * 0.2, 0.5], [-0.1, -0.8, -0.2]];
  for (const [lx, a, b] of legs) { const kx = lx * s + Math.sin(a) * s * 0.28, ky = s * 0.34 + Math.cos(a) * s * 0.14; g.beginPath(); g.moveTo(lx * s, s * 0.25); g.lineTo(kx, ky); g.lineTo(kx + Math.sin(b) * s * 0.26, ky + s * 0.24); g.stroke(); }
  g.lineWidth = s * 0.09;
  g.beginPath(); g.moveTo(s * 0.25, -s * 0.02); g.lineTo(s * 0.45, -s * 0.2); g.lineTo(s * 0.55, -s * 0.38); g.stroke();
  g.beginPath(); g.moveTo(-s * 0.25, s * 0.02); g.lineTo(-s * 0.45, s * 0.16); g.lineTo(-s * 0.6, s * 0.05); g.stroke();
  g.fillStyle = slip;
  for (const ex of [-0.15, 0.17]) { g.beginPath(); g.ellipse(ex * s, -s * 0.4, s * 0.07, s * 0.15, ex * 2.5, 0, TAU); g.fill(); }
  g.beginPath(); g.ellipse(0, 0, s * 0.33, s * 0.36, 0, 0, TAU); g.fill();
  // incised detail
  g.strokeStyle = inc; g.lineWidth = Math.max(0.5, 0.4 * u);
  for (const ex of [-0.09, 0.13]) ring(g, ex * s, -s * 0.07, s * 0.055);
  g.fillStyle = inc; for (const ex of [-0.09, 0.13]) disc(g, ex * s + s * 0.015, -s * 0.07, s * 0.02);
  g.beginPath(); g.arc(s * 0.02, s * 0.06, s * 0.1, 0.2, Math.PI - 0.2); g.stroke();
  g.beginPath(); g.arc(0, 0, s * 0.27, 1.9, 3.6); g.stroke();
  g.beginPath(); g.arc(0, 0, s * 0.23, 2.2, 3.3); g.stroke();
  g.fillStyle = add; disc(g, -s * 0.2, s * 0.06, s * 0.04); disc(g, s * 0.22, s * 0.06, s * 0.04);
  g.restore();
}
function pA_blackFigure(g, W, H, c, r) {
  const u = W / 120, cx = W / 2;
  const terra = mix("#c8662c", c.base, 0.2), slip = mix("#100b08", c.base, 0.1), inc = light(terra, 0.12);
  const add = mix("#8e2a1c", c.ink, 0.35), addW = mix("#f0e2c4", c.ink2, 0.2);
  // the clay, shaded like the belly of a pot
  const bg = g.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, dark(terra, 0.5)); bg.addColorStop(0.18, dark(terra, 0.12)); bg.addColorStop(0.4, light(terra, 0.08)); bg.addColorStop(0.65, terra); bg.addColorStop(0.88, dark(terra, 0.2)); bg.addColorStop(1, dark(terra, 0.55));
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 2.2 * u) { g.fillStyle = `rgba(${r() < 0.5 ? "255,220,180" : "60,20,0"},${0.02 + r() * 0.03})`; g.fillRect(0, y, W, 0.6 * u); }
  // lip and neck in glossy slip
  g.fillStyle = slip; g.fillRect(0, 0, W, H * 0.1);
  g.fillStyle = c.base; g.fillRect(0, H * 0.075, W, H * 0.012); g.fillStyle = alpha("#000000", 0.3); g.fillRect(0, H * 0.085, W, H * 0.002);
  const ty = H * 0.1;
  // tongues hanging from the neck
  const tw = W / 11;
  for (let i = 0; i < 11; i++) { g.fillStyle = i % 2 ? add : slip; g.beginPath(); g.moveTo(i * tw + 0.4 * u, ty); g.lineTo(i * tw + 0.4 * u, ty + W * 0.035); g.arc(i * tw + tw / 2, ty + W * 0.035, tw / 2 - 0.4 * u, Math.PI, 0, true); g.lineTo(i * tw + tw - 0.4 * u, ty); g.fill(); }
  // palmette and lotus chain
  const py = ty + H * 0.052;
  g.strokeStyle = slip; g.lineWidth = 0.9 * u;
  for (let i = 0; i < 4; i++) {
    const x = W * (0.125 + i * 0.25), up = i % 2 === 0;
    pA_palmette(g, x, up ? py + W * 0.05 : py - W * 0.05, W * 0.15, up ? 1 : -1, slip);
    g.beginPath(); g.moveTo(x, up ? py + W * 0.05 : py - W * 0.05); g.bezierCurveTo(x + W * 0.08, up ? py + W * 0.09 : py - W * 0.09, x + W * 0.17, up ? py - W * 0.09 : py + W * 0.09, x + W * 0.25, up ? py - W * 0.05 : py + W * 0.05); g.stroke();
  }
  pA_meander(g, W * 0.02, W * 0.98, py + H * 0.034, W * 0.09, slip, u);
  // main panel: Sendy leaping his board, a rosette field and his name
  const top = py + H * 0.034 + W * 0.12, gl = H * 0.6, s = W * 0.64, sx = cx + W * 0.02, lean = 0.1;
  const sy = top + Math.max(0, (gl - top - s * 1.5 - W * 0.16) / 2) + s * 0.55;
  const P = sendyParts({ mood: "grin", arms: [2.3, 2.7] });
  // the board, kicked out below him
  const bx = cx, byy = sy + s * 1.12;
  g.save(); g.translate(bx, byy); g.rotate(-0.12);
  g.fillStyle = slip; g.beginPath(); g.moveTo(-W * 0.38, -W * 0.05); g.quadraticCurveTo(-W * 0.34, W * 0.01, -W * 0.28, W * 0.01); g.lineTo(W * 0.28, W * 0.01); g.quadraticCurveTo(W * 0.34, W * 0.01, W * 0.38, -W * 0.05); g.lineTo(W * 0.37, -W * 0.06); g.quadraticCurveTo(W * 0.33, -W * 0.015, W * 0.28, -W * 0.015); g.lineTo(-W * 0.28, -W * 0.015); g.quadraticCurveTo(-W * 0.33, -W * 0.015, -W * 0.37, -W * 0.06); g.closePath(); g.fill();
  for (const wx of [-0.22, 0.22]) { g.fillStyle = slip; g.fillRect(W * wx - W * 0.03, W * 0.01, W * 0.06, W * 0.025); disc(g, W * wx, W * 0.055, W * 0.04); g.strokeStyle = inc; g.lineWidth = 0.4 * u; ring(g, W * wx, W * 0.055, W * 0.022); }
  g.fillStyle = add; g.fillRect(-W * 0.25, -W * 0.008, W * 0.5, W * 0.01);
  g.restore();
  // speed lines incised in the field? no: black-figure keeps a bare field, with dot rosettes
  g.fillStyle = slip;
  for (const [x, y] of [[0.14, 0.03], [0.86, 0.1], [0.12, 0.5], [0.88, 0.58], [0.2, 0.9], [0.83, 0.95]]) { const X = W * x, Y = top + W * y * 1.4; disc(g, X, Y, 1.4 * u); for (let i = 0; i < 6; i++) disc(g, X + Math.cos(i * TAU / 6) * 2.6 * u, Y + Math.sin(i * TAU / 6) * 2.6 * u, 0.9 * u); }
  // the name, painted down beside him in dots and letters
  g.save(); g.fillStyle = slip; g.font = `700 ${W * 0.075}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle";
  [..."SENDY"].forEach((ch, i) => g.fillText(ch, W * 0.1, top + W * 0.25 + i * W * 0.1));
  [..."SEND"].forEach((ch, i) => { g.fillText(ch, W * 0.9, top + W * 0.32 + i * W * 0.1); });
  g.restore();
  // Sendy in black slip
  g.save(); g.translate(sx, sy); g.rotate(lean); g.scale(s, s);
  g.fillStyle = slip;
  for (const p of [P.flame, ...P.rings, ...P.fins, ...P.arms, ...P.hands.map((h) => h.path), P.body]) g.fill(p);
  const lw = (0.42 * u) / s;
  g.strokeStyle = inc; g.lineWidth = lw; g.lineCap = "round"; g.lineJoin = "round";
  // incised lines: contours, fins, nozzle, flame, hands
  g.save(); g.scale(0.9, 0.92); g.translate(0, 0.015); g.stroke(P.body); g.restore();
  g.save(); g.scale(0.8, 0.84); g.translate(0, 0.03); g.beginPath(); g.arc(0, 0.1, 0.3, 0.5, 2.6); g.stroke(); g.restore();
  for (const f of P.fins) { g.save(); g.stroke(f); g.restore(); }
  for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(sg * 0.26, 0.27); g.lineTo(sg * 0.39, 0.48); g.stroke(); }
  for (const p of P.rings) g.stroke(p);
  for (const dx of [-0.035, 0, 0.035]) { g.beginPath(); g.moveTo(dx, 0.63); g.quadraticCurveTo(dx * 1.6, 0.78, dx * 0.4, 0.92); g.stroke(); }
  for (const h of P.hands) { g.beginPath(); g.arc(h.x, h.y, 0.045, 0, TAU); g.stroke(); }
  for (const a of P.arms) g.stroke(a);
  // face: added white eyes, incised brows, added red tongue
  for (const e of P.eyes) { g.fillStyle = addW; g.fill(e); g.stroke(e); }
  for (const p of P.pupils) { g.fillStyle = slip; g.fill(p); }
  g.fillStyle = addW; for (const gl of P.glints) g.fill(gl);
  g.lineWidth = lw * 2; for (const b of P.brows) g.stroke(b);
  g.lineWidth = lw; g.stroke(P.mouth);
  g.save(); g.clip(P.mouth); g.fillStyle = add; g.fill(P.tongue); g.fillStyle = addW; if (P.teeth) g.fill(P.teeth); g.restore();
  for (const ch of P.cheeks) { g.fillStyle = add; g.fill(ch); }
  // incised gloss highlight strokes
  g.beginPath(); g.moveTo(-0.2, -0.19); g.bezierCurveTo(-0.18, -0.31, -0.1, -0.4, -0.05, -0.43); g.stroke();
  g.beginPath(); g.moveTo(-0.23, -0.12); g.quadraticCurveTo(-0.24, -0.02, -0.22, 0.05); g.stroke();
  g.restore();
  // a ground line
  g.fillStyle = slip; g.fillRect(W * 0.04, gl, W * 0.92, 0.9 * u);
  pA_meander(g, W * 0.02, W * 0.98, gl + W * 0.03, W * 0.09, slip, u);
  // frieze of Sendling athletes
  const fy = (gl + W * 0.12 + H * 0.755) / 2 + W * 0.02;
  for (let i = 0; i < 3; i++) pA_bfRunner(g, W * (0.2 + i * 0.3), fy, W * 0.22, 1, slip, inc, add, i, u);
  g.fillStyle = addW; g.strokeStyle = slip; g.lineWidth = 0.5 * u;
  for (let i = 0; i < 3; i++) { const x = W * (0.2 + i * 0.3) + W * 0.12, y = fy - W * 0.1; g.beginPath(); g.arc(x, y, W * 0.035, 0, TAU); g.fill(); g.stroke(); }
  g.fillStyle = slip; g.fillRect(0, H * 0.755, W, 1.4 * u);
  // rays rising from the foot
  const ry = H * 0.762, rh = H * 0.085;
  g.fillStyle = slip;
  for (let i = 0; i < 9; i++) { const x = W * (i / 8); poly(g, [[x - W * 0.055, ry + rh], [x, ry], [x + W * 0.055, ry + rh]]); }
  g.fillRect(0, ry + rh, W, H - ry - rh);
  g.fillStyle = c.base; g.fillRect(0, ry + rh + W * 0.035, W, W * 0.05); g.fillStyle = add; g.fillRect(0, ry + rh + W * 0.1, W, 1 * u);
  // worn slip: flecks where the black chipped
  for (let i = 0; i < 500; i++) { g.fillStyle = alpha(terra, 0.35); const k = (0.2 + r() * 0.5) * u; g.fillRect(r() * W, r() * H, k, k); }
  // the glaze sheen over the curve of the pot
  const sh = g.createLinearGradient(0, 0, W, 0);
  sh.addColorStop(0, "rgba(255,255,255,0)"); sh.addColorStop(0.28, "rgba(255,255,255,0)"); sh.addColorStop(0.34, "rgba(255,245,230,0.2)"); sh.addColorStop(0.42, "rgba(255,255,255,0)"); sh.addColorStop(0.75, "rgba(255,255,255,0)"); sh.addColorStop(0.8, "rgba(255,245,230,0.07)"); sh.addColorStop(0.86, "rgba(255,255,255,0)");
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  const ed = g.createLinearGradient(0, 0, W, 0);
  ed.addColorStop(0, "rgba(0,0,0,0.45)"); ed.addColorStop(0.15, "rgba(0,0,0,0)"); ed.addColorStop(0.85, "rgba(0,0,0,0)"); ed.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = ed; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. GOLDEN SEND: a Byzantine mosaic
// tiles in rows over a box; col(x, y) picks each tile's colour (null leaves the grout)
function pA_tileRows(g, x0, y0, x1, y1, t, col, r) {
  for (let j = 0, y = y0 + t / 2; y < y1 + t / 2; j++, y += t) for (let x = x0 + t / 2 + (j % 2) * t * 0.45 - t * 0.5; x < x1 + t / 2; x += t) {
    const X = x + (r() - 0.5) * t * 0.12, Y = y + (r() - 0.5) * t * 0.12, f = col(X, Y);
    if (!f) continue;
    g.fillStyle = f; pA_tess(g, X, Y, t * (0.8 + r() * 0.1), (r() - 0.5) * 0.18, r);
  }
}
// tiles in concentric rings round (x, y), radii r0..r1; col(rad, ang) picks the colour
function pA_tileRings(g, x, y, r0, r1, t, col, r, a0 = 0, a1 = TAU) {
  for (let R = Math.max(t * 0.5, r0 + t / 2); R < r1; R += t) {
    const n = Math.max(1, Math.round(((a1 - a0) * R) / t));
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + 0.5) / n) * (a1 - a0) + (r() - 0.5) * 0.02, f = col(R, a);
      if (!f) continue;
      g.fillStyle = f; pA_tess(g, x + Math.cos(a) * R, y + Math.sin(a) * R, t * (0.8 + r() * 0.1), a + (r() - 0.5) * 0.15, r);
    }
  }
}
// Sendy built of tesserae, following his forms
function pA_mosaicSendy(g, x, y, s, t0, r) {
  const o = { mood: "happy", arms: [2.35, 2.35] };
  const P = sendyParts(o), C = SENDY_PAL, t = t0 / s;
  g.save(); g.translate(x, y); g.scale(s, s);
  const grout = "#1c2410";
  const fillTiles = (p, colFn, pad = 0.1) => { g.save(); g.clip(p); g.fillStyle = grout; g.fill(p); pA_tileRows(g, -0.6, -0.6, 0.6, 1.05, t, colFn, r); g.restore(); };
  // flame and nozzle
  fillTiles(P.flame, (X, Y) => { const k = (Y - 0.6) / 0.4 + (r() - 0.5) * 0.25; return k < 0.3 ? pA_pick(r, ["#ffe066", "#ffd23a", "#fff2a0"]) : k < 0.65 ? pA_pick(r, ["#ff9a1e", "#ffb02e", "#ff8a1e"]) : pA_pick(r, ["#ff5a14", "#e8401a", "#ff6a20"]); });
  for (const p of P.rings) fillTiles(p, (X) => (X < -0.02 ? pA_pick(r, ["#a6c850", "#7f9e30"]) : pA_pick(r, ["#4a6a16", "#3a5410", "#5a7a20"])));
  for (const f of P.fins) fillTiles(f, (X, Y) => pA_pick(r, Y < 0.38 ? ["#86c81c", "#9ad62a", "#78b418"] : ["#4f8c10", "#5e9c16", "#3f7a0c"]));
  for (const a of P.arms) fillTiles(a, () => pA_pick(r, ["#a8e626", "#98d61e", "#b8f03a"]));
  for (const h of P.hands) { g.save(); g.clip(h.path); g.fillStyle = grout; g.fill(h.path); pA_tileRings(g, h.x, h.y, 0, 0.08, t * 0.9, (R, a) => (R > 0.05 ? pA_pick(r, ["#7fb018", "#8cc020"]) : Math.cos(a + 2.3) > 0.3 && R > 0.02 ? "#f4ffd0" : pA_pick(r, ["#c9f53a", "#d6ff5a", "#b8e630"])), r); g.restore(); }
  // the drop: rows of tiles following the outline inward (andamento)
  g.save(); g.clip(P.body); g.fillStyle = grout; g.fill(P.body);
  const O = pA_bodyOutline(240), cy0 = 0.08;
  for (let k = 0; k < 40; k++) {
    const f = 1 - (k + 0.5) * t / 0.5;
    if (f <= 0.04) break;
    const n = Math.max(3, Math.round((O.len * f) / t));
    for (let i = 0; i < n; i++) {
      const p = O.pts[Math.floor((i / n) * O.pts.length)];
      const X = p[0] * f, Y = cy0 + (p[1] - cy0) * f + (k === 0 ? 0 : 0);
      const lum = -X * 1.4 - (Y + 0.1) * 1.1 + (r() - 0.5) * 0.35;
      const glowB = Y > 0.25 && Math.abs(X) < 0.18;
      const gloss = Math.hypot((X + 0.13) / 0.06, (Y + 0.3) / 0.13) < 1;
      let col;
      if (k === 0) col = pA_pick(r, ["#3e6a0e", "#4a7a12", "#355c0c"]);
      else if (gloss) col = pA_pick(r, ["#ffffff", "#f4ffd8", "#eaffc0"]);
      else if (glowB) col = pA_pick(r, ["#e8ff50", "#f2ff3c", "#d4ff4a"]);
      else if (lum > 0.2) col = pA_pick(r, ["#d4ff4a", "#c6f53a", "#e0ff70"]);
      else if (lum > -0.3) col = pA_pick(r, ["#9ee81f", "#a8f02a", "#94dc1a"]);
      else col = pA_pick(r, ["#6fb016", "#5fa312", "#7cbc1c"]);
      g.fillStyle = col; pA_tess(g, X, Y, t * 0.86, Math.atan2(p[3], p[2]), r);
    }
  }
  pA_tileRings(g, 0, cy0, 0, 0.05, t, () => pA_pick(r, ["#9ee81f", "#a8f02a"]), r);
  g.restore();
  // face
  for (const ch of P.cheeks) { g.save(); g.clip(ch); g.fillStyle = grout; g.fill(ch); pA_tileRows(g, -0.35, 0.03, 0.35, 0.14, t * 0.8, () => pA_pick(r, ["#ff8fb1", "#ff9fc0", "#f07aa0"]), r); g.restore(); }
  for (let i = 0; i < P.eyes.length; i++) {
    const e = P.eyes[i], sg = i ? 1 : -1, ex = sg * 0.155, ey = -0.03;
    g.save(); g.clip(e); g.fillStyle = "#c8ccbc"; g.fill(e);
    pA_tileRings(g, ex, ey, 0, 0.13, t * 0.85, (R) => (R > 0.1 ? "#16200c" : pA_pick(r, ["#ffffff", "#f2f2ea", "#e8eee0"])), r);
    g.restore();
  }
  for (let i = 0; i < P.pupils.length; i++) { const sg = i ? 1 : -1, px = sg * 0.155 - sg * 0.03, py = -0.018; g.fillStyle = "#0d0f0a"; g.fill(P.pupils[i]); pA_tileRings(g, px, py, 0, 0.045, t * 0.7, () => pA_pick(r, ["#0d0f0a", "#1b2230", "#202020"]), r); g.fillStyle = "#ffffff"; pA_tess(g, px - 0.016, py - 0.018, t * 0.85, 0.3, r); }
  g.fillStyle = "#ffffff"; for (const gl of P.glints) { /* tiny top glints as single tiles */ }
  for (const sg of [-1, 1]) { const ex = 0.155; for (let k = 0; k < 5; k++) { const tt = k / 4, bx = sg * (ex - 0.06 + tt * 0.125), by = -0.03 - 0.118 - 0.045 - Math.sin(tt * Math.PI) * 0.01; g.fillStyle = pA_pick(r, ["#3e5e12", "#2e4a0c"]); pA_tess(g, bx, by, t * 0.75, 0, r); } }
  g.save(); g.clip(P.mouth); g.fillStyle = "#120608"; g.fill(P.mouth);
  pA_tileRows(g, -0.2, 0.13, 0.2, 0.31, t * 0.8, (X, Y) => { const inT = Math.hypot(X / 0.09, (Y - 0.252) / 0.035) < 1; return inT ? pA_pick(r, ["#ff79a6", "#ff8fb6", "#f06a98"]) : pA_pick(r, ["#2a1016", "#1d0c10", "#33141c"]); }, r);
  g.restore();
  g.restore();
}
// fast background tiles: unrotated, slightly varied squares in offset rows
function pA_tileGrid(g, x0, y0, x1, y1, t, col, r) {
  for (let j = 0, y = y0; y < y1; j++, y += t) for (let x = x0 - (j % 2) * t * 0.5; x < x1; x += t) {
    const k = t * (0.84 + r() * 0.1), X = x + (r() - 0.5) * t * 0.1, Y = y + (r() - 0.5) * t * 0.1, f = col(X + t / 2, Y + t / 2);
    if (!f) continue;
    g.fillStyle = f; g.fillRect(X + (t - k) / 2, Y + (t - k) / 2, k, k * (0.9 + r() * 0.12));
  }
}
// a tiled rosette: petals in one ink, rim in the other
function pA_rosette(g, x, y, R, t, ink1, ink2, r) {
  g.fillStyle = "#2e2416"; disc(g, x, y, R + 0.6 * t);
  pA_tileRings(g, x, y, 0, R, t, (rad, a) => (rad > R - t * 1.1 ? pA_pick(r, ink2) : rad > R - t * 2.1 ? pA_pick(r, ["#ffffff", "#f4efe2"]) : Math.cos(a * 8) > 0.35 - rad / R ? pA_pick(r, ink1) : rad < t * 1.5 ? pA_pick(r, ["#a02a24", "#7a1a1a"]) : pA_pick(r, ["#ffffff", "#f4efe2", "#fff4c0"])), r);
}
function pA_mosaic(g, W, H, c, r) {
  const u = W / 120, cx = W / 2, t = 3.25 * u;
  g.fillStyle = "#2e2416"; g.fillRect(0, 0, W, H);
  const gold = ["#d6a43a", "#e8bb4c", "#f4d062", "#c99634", "#ddb048", "#fbe08a", "#b88a2c", "#f0c858"];
  const baseT = [c.base, mix(c.base, "#000000", 0.18), mix(c.base, "#ffffff", 0.12), mix(c.base, "#000000", 0.3)];
  const ink1 = [c.ink, dark(c.ink, 0.2), light(c.ink, 0.15)], ink2 = [c.ink2, dark(c.ink2, 0.2), light(c.ink2, 0.15)];
  const white = ["#f4efe2", "#ffffff", "#e8e0cc"], red = ["#7a1a1a", "#9a2620", "#8a1e1c"];
  const colL = W * 0.235, colR = W * 0.765, colW = W * 0.1, springY = H * 0.3, colBot = H * 0.72;
  const sx = cx, sy = H * 0.45, s = W * 0.56;
  const dPill = (x, y) => { const yy = Math.max(W / 2, Math.min(H - W / 2, y)); return W / 2 - Math.hypot(x - W / 2, y - yy); };
  pA_tileGrid(g, 0, 0, W, H, t, (x, y) => {
    const d = dPill(x, y);
    if (d < 6.5 * u) return pA_pick(r, baseT);
    if (d < 12.5 * u) { if (d < 7.8 * u || d > 11.3 * u) return pA_pick(r, white); const k = Math.floor((y + (d - 6.5 * u) * 2.2) / (t * 1.9)) % 3; return k === 0 ? pA_pick(r, ink1) : k === 1 ? pA_pick(r, ink2) : pA_pick(r, baseT); }
    if (d < 14 * u) return pA_pick(r, red);
    for (const xc of [colL, colR]) if (Math.abs(x - xc) < colW / 2 && y > springY + 5 * u && y < colBot) {
      const k = Math.floor((y + (x - xc) * 1.8) / (t * 1.5)) % 4;
      return k === 0 ? pA_pick(r, ink1) : k === 2 ? pA_pick(r, ink2) : pA_pick(r, white);
    }
    const L = Math.hypot((x - sx) / W, (y - sy) / (W * 1.7)), q = r();
    const tile = pA_pick(r, gold);
    return q < 0.05 ? "#fff6c8" : L < 0.5 && q < 0.35 ? light(tile, 0.18) : L > 0.85 && q < 0.45 ? dark(tile, 0.18) : tile;
  }, r);
  // capitals and bases
  for (const xc of [colL, colR]) {
    g.fillStyle = "#2e2416"; g.fillRect(xc - colW, springY - 2 * u, colW * 2, 8 * u); g.fillRect(xc - colW * 0.8, colBot, colW * 1.6, 5 * u);
    pA_tileGrid(g, xc - colW, springY - 2 * u, xc + colW, springY + 6 * u, t * 0.8, (x, y) => (Math.abs(x - xc) > colW * (0.55 + (y - springY + 2 * u) / (16 * u)) + 0.5 * u ? null : y < springY + 1 * u ? pA_pick(r, white) : pA_pick(r, ["#3f8a4a", "#2e7a3a", "#56a05a", "#f2cd5c"])), r);
    pA_tileGrid(g, xc - colW * 0.8, colBot, xc + colW * 0.8, colBot + 5 * u, t * 0.8, () => pA_pick(r, ["#f4efe2", "#ddd4bc", "#c9962e"]), r);
  }
  // the arch
  const ar = (colR - colL) / 2, ab = 10 * u;
  g.fillStyle = "#2e2416"; g.beginPath(); g.arc(cx, springY, ar + ab / 2 + 0.5 * u, Math.PI, 0); g.arc(cx, springY, ar - ab / 2 - 0.5 * u, 0, Math.PI, true); g.closePath(); g.fill();
  pA_tileRings(g, cx, springY, ar - ab / 2, ar + ab / 2, t * 0.9, (R, a) => {
    const rr = (R - (ar - ab / 2)) / ab;
    if (rr < 0.2 || rr > 0.82) return pA_pick(r, white);
    const k = Math.floor(((a - Math.PI) / Math.PI) * 12) % 2;
    return Math.abs(rr - 0.5) < 0.1 ? pA_pick(r, red) : k ? pA_pick(r, ink1) : pA_pick(r, ink2);
  }, r, Math.PI, TAU);
  // the halo
  const hx = sx, hy = sy - s * 0.12, hr = s * 0.64;
  g.fillStyle = "#2e2416"; disc(g, hx, hy, hr + 0.5 * u);
  pA_tileRings(g, hx, hy, 0, hr, t * 0.9, (R, a) => {
    if (R > hr - t * 1.1) return pA_pick(r, red);
    if (R > hr - t * 2.1) return Math.floor((a * 18) / Math.PI) % 3 === 0 ? "#ffffff" : pA_pick(r, ink2);
    if (R > hr - t * 3.1) return pA_pick(r, white);
    return pA_pick(r, R < hr * 0.5 ? ["#fff4c0", "#fbe38a", "#fff8dc"] : ["#fbe38a", "#f2cd5c", "#fff0a8"]);
  }, r);
  pA_mosaicSendy(g, sx, sy, s, t * 0.8, r);
  // the floor beneath him: two Sendlings and a heap of SEND coins
  const fx0 = colL + colW / 2, fx1 = colR - colW / 2, fy = H * 0.645;
  g.fillStyle = "#2e2416"; g.fillRect(fx0, fy - 1 * u, fx1 - fx0, colBot - fy + 1 * u);
  pA_tileGrid(g, fx0, fy, fx1, colBot, t, (x, y) => (y - fy < t ? pA_pick(r, white) : (Math.floor(x / (t * 3)) + Math.floor(y / (t * 3))) % 2 ? pA_pick(r, ink2.map((q) => mix(q, "#2e7a3a", 0.45))) : pA_pick(r, ["#2e7a3a", "#3f8a4a", "#24602e"])), r);
  const fk = Math.min(W * 0.12, (colBot - fy) * 0.8);
  sendling(g, W * 0.33, colBot - fk * 0.62, fk, mix("#ff8fc7", c.ink2, 0.3));
  sendling(g, W * 0.67, colBot - fk * 0.62, fk, mix("#00e5ff", c.ink, 0.3));
  coin(g, cx - fk * 0.3, colBot - fk * 0.4, fk * 0.3, u); coin(g, cx + fk * 0.32, colBot - fk * 0.42, fk * 0.32, u); coin(g, cx, colBot - fk * 0.75, fk * 0.32, u);
  g.save(); g.beginPath(); g.rect(fx0, fy + t, fx1 - fx0, colBot - fy - t); g.clip();
  g.strokeStyle = "rgba(46,36,22,0.8)"; g.lineWidth = 0.4 * u; g.beginPath();
  for (let y = fy + t, j = 0; y < colBot; y += t * 0.75, j++) { g.moveTo(0, y); g.lineTo(W, y); for (let x = (j % 2) * t * 0.37; x < W; x += t * 0.75) { g.moveTo(x, y); g.lineTo(x, y + t * 0.75); } }
  g.stroke(); g.restore();
  // lintel with the inscription
  const iy = colBot + 5 * u, ih = W * 0.19;
  g.fillStyle = "#2e2416"; g.fillRect(W * 0.12, iy, W * 0.76, ih);
  pA_tileGrid(g, W * 0.12, iy + 0.5 * u, W * 0.88, iy + ih, t * 0.85, (x, y) => (y - iy < t || iy + ih - y < t * 0.9 ? pA_pick(r, red) : pA_pick(r, white)), r);
  g.save(); g.font = `900 ${W * 0.115}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#4a1414"; g.fillText("SENDY", cx, iy + ih * 0.53);
  g.beginPath(); g.rect(W * 0.12, iy + t, W * 0.76, ih - 2 * t); g.clip();
  g.strokeStyle = "rgba(60,45,30,0.75)"; g.lineWidth = 0.4 * u; g.beginPath();
  for (let y = iy + t, j = 0; y < iy + ih; y += t * 0.7, j++) { g.moveTo(0, y); g.lineTo(W, y); for (let x = (j % 2) * t * 0.35; x < W; x += t * 0.7) { g.moveTo(x, y); g.lineTo(x, y + t * 0.7); } }
  g.stroke(); g.restore();
  // rosettes at nose and tail, a wave scroll between
  pA_rosette(g, cx, H * 0.12, W * 0.11, t * 0.8, ink1, ink2, r);
  const wy = iy + ih + (H * 0.86 - iy - ih) * 0.35;
  g.fillStyle = "#2e2416"; g.fillRect(W * 0.14, wy - 4 * u, W * 0.72, 8 * u);
  pA_tileGrid(g, W * 0.14, wy - 4 * u, W * 0.86, wy + 4 * u, t * 0.8, (x, y) => { const v = Math.sin((x / W) * TAU * 3) * 2.5 * u; return y < wy + v ? pA_pick(r, ink1) : pA_pick(r, white); }, r);
  pA_rosette(g, cx, Math.max(H * 0.87, wy + W * 0.17), W * 0.1, t * 0.8, ink2, ink1, r);
  // glints where the gold catches the light
  g.save(); g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 50; i++) { const x = r() * W, y = r() * H; if (dPill(x, y) > 14 * u) mist(g, x, y, (2 + r() * 4) * u, "#fff0b0", 0.28); }
  g.restore();
  const vg = g.createRadialGradient(sx, sy, W * 0.3, sx, sy, H * 0.65);
  vg.addColorStop(0, "rgba(255,240,200,0.06)"); vg.addColorStop(1, "rgba(20,10,0,0.3)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------------------------------------------------------------
// 6. BOOK OF SENDS: a medieval illuminated manuscript page
// fake script: rows of minims, ascenders and round letters (no real words)
function pA_script(g, x0, x1, y, xh, col, r) {
  g.fillStyle = col;
  let x = x0;
  while (x < x1 - xh * 2) {
    const n = 2 + Math.floor(r() * 6);
    if (x + n * xh * 0.62 > x1) break;
    for (let i = 0; i < n; i++) {
      const w = xh * 0.3, t = r();
      if (t < 0.12) { g.fillRect(x, y - xh * 1.7, w, xh * 1.7); }
      else if (t < 0.2) { g.fillRect(x, y - xh, w, xh * 1.6); }
      else if (t < 0.32) { g.fillRect(x, y - xh, w, xh); g.fillRect(x + xh * 0.32, y - xh, w, xh); g.fillRect(x, y - xh, xh * 0.6, w * 0.6); x += xh * 0.3; }
      else g.fillRect(x, y - xh, w, xh);
      g.beginPath(); g.moveTo(x - xh * 0.06, y - xh); g.lineTo(x + w * 0.5, y - xh * 1.15); g.lineTo(x + w + xh * 0.04, y - xh); g.lineTo(x + w * 0.5, y - xh * 0.9); g.fill();
      g.beginPath(); g.moveTo(x - xh * 0.04, y); g.lineTo(x + w * 0.5, y - xh * 0.1); g.lineTo(x + w + xh * 0.08, y); g.lineTo(x + w * 0.5, y + xh * 0.12); g.fill();
      x += xh * 0.6;
    }
    x += xh * 0.75;
  }
}
// two gold strands interlacing along a curve f(t) -> [x, y, nx, ny], over and under in turn
function pA_interlace(g, f, n, amp, w, edge, fillC) {
  const steps = n * 24;
  const pt = (i, ph) => { const t = i / steps, [x, y, nx, ny] = f(t), o = amp * Math.sin(t * n * TAU + ph); return [x + nx * o, y + ny * o]; };
  const strand = (a, b, ph) => { g.beginPath(); for (let i = a; i <= b; i++) { const [x, y] = pt(i, ph); i === a ? g.moveTo(x, y) : g.lineTo(x, y); } g.strokeStyle = edge; g.lineWidth = w; g.stroke(); g.strokeStyle = fillC; g.lineWidth = w * 0.55; g.stroke(); };
  g.lineCap = "butt"; g.lineJoin = "round";
  // pieces from peak to peak, each holding one crossing in its middle
  const half = 12;
  for (let k = 0; k <= n * 2; k++) {
    const a = Math.max(0, k * half - half / 2), b = Math.min(steps, k * half + half / 2);
    if (b <= a) continue;
    if (k % 2) { strand(a, b, 0); strand(a, b, Math.PI); } else { strand(a, b, Math.PI); strand(a, b, 0); }
  }
}
// gold leaf: a burnished gradient with a raised edge
function pA_gold(g, x0, y0, x1, y1) {
  const gg = g.createLinearGradient(x0, y0, x1, y1);
  gg.addColorStop(0, "#8a5a10"); gg.addColorStop(0.3, "#f6d66a"); gg.addColorStop(0.45, "#fff6c8"); gg.addColorStop(0.6, "#d9a632"); gg.addColorStop(1, "#7a4c0c");
  return gg;
}
// an ivy leaf for the vine scroll
function pA_ivy(g, x, y, k, rot, col, u) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-k * 0.6, -k * 0.2, -k * 0.5, -k * 0.8, 0, -k); g.bezierCurveTo(k * 0.5, -k * 0.8, k * 0.6, -k * 0.2, 0, 0);
  g.fillStyle = col; g.fill(); g.strokeStyle = "#2e1e14"; g.lineWidth = 0.45 * u; g.stroke();
  g.restore();
}
function pA_illuminated(g, W, H, c, r) {
  const u = W / 120, cx = W / 2;
  const brown = "#2e1e14", red = "#b02a1e", vell = "#efe2c2";
  const blue = mix(c.ink, "#24408e", 0.35), rose = mix(c.ink2, "#b8343c", 0.3), green = "#3f7a3a";
  // tooled binding margin in the deck colour
  g.fillStyle = c.base; g.fillRect(0, 0, W, H);
  g.strokeStyle = alpha(isLight(c.base) ? "#6a4a20" : "#e0b050", 0.45); g.lineWidth = 0.5 * u;
  for (let y = 0; y < H; y += 6 * u) { seg(g, 0, y, 4 * u, y + 3 * u); seg(g, W, y, W - 4 * u, y + 3 * u); }
  const m = 5.5 * u;
  // the vellum page
  g.save(); rrect(g, m, m, W - 2 * m, H - 2 * m, W / 2 - m); g.clip();
  g.fillStyle = vell; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) mist(g, r() * W, r() * H, (8 + r() * 25) * u, r() < 0.6 ? "#c8a878" : "#fff8e4", 0.12);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(110,80,40,${0.05 + r() * 0.1})`; g.fillRect(r() * W, r() * H, 0.5 * u, 0.5 * u); }
  const ae = g.createLinearGradient(0, 0, W, 0); ae.addColorStop(0, "rgba(120,80,30,0.4)"); ae.addColorStop(0.1, "rgba(120,80,30,0)"); ae.addColorStop(0.9, "rgba(120,80,30,0)"); ae.addColorStop(1, "rgba(120,80,30,0.45)");
  g.fillStyle = ae; g.fillRect(0, 0, W, H);
  const ae2 = g.createLinearGradient(0, 0, 0, H); ae2.addColorStop(0, "rgba(120,80,30,0.4)"); ae2.addColorStop(0.08, "rgba(120,80,30,0)"); ae2.addColorStop(0.92, "rgba(120,80,30,0)"); ae2.addColorStop(1, "rgba(120,80,30,0.45)");
  g.fillStyle = ae2; g.fillRect(0, 0, W, H);
  // ruling
  g.strokeStyle = "rgba(160,90,70,0.18)"; g.lineWidth = 0.3 * u; seg(g, W * 0.2, 0, W * 0.2, H); seg(g, W * 0.86, 0, W * 0.86, H);
  // the bar border down the left with the vine scroll
  const bx = W * 0.115;
  g.fillStyle = pA_gold(g, bx - 1.5 * u, 0, bx + 1.5 * u, 0); g.fillRect(bx - 1.2 * u, H * 0.08, 2.4 * u, H * 0.84);
  g.fillStyle = blue; g.fillRect(bx - 2.6 * u, H * 0.08, 1.2 * u, H * 0.84); g.fillStyle = rose; g.fillRect(bx + 1.2 * u, H * 0.08, 1.2 * u, H * 0.84);
  g.fillStyle = "#ffffff"; for (let y = H * 0.09; y < H * 0.92; y += 3 * u) { disc(g, bx - 2 * u, y, 0.3 * u); disc(g, bx + 1.8 * u, y + 1.5 * u, 0.3 * u); }
  // vine scroll curling off the bar: ivy leaves, gold dots with pen whiskers
  g.strokeStyle = brown; g.lineWidth = 0.55 * u;
  for (let i = 0; i < 14; i++) {
    const y = H * (0.1 + i * 0.06), sg = i % 2 ? 1 : -1, x1 = bx + sg * 5 * u;
    g.beginPath(); g.moveTo(bx, y); g.bezierCurveTo(bx + sg * 8 * u, y - 2 * u, x1 + sg * 2 * u, y + 7 * u, x1, y + 6 * u); g.stroke();
    if (sg < 0) pA_ivy(g, x1, y + 6 * u, 4 * u, -2.2, i % 4 === 0 ? pA_gold(g, x1 - 3 * u, y, x1 + 3 * u, y + 8 * u) : i % 4 === 2 ? blue : rose, u);
    else { g.fillStyle = pA_gold(g, x1 - 2 * u, y, x1 + 2 * u, y + 9 * u); disc(g, x1 + 1.5 * u, y + 7 * u, 1.5 * u); g.strokeStyle = brown; g.lineWidth = 0.25 * u; for (let k = 0; k < 4; k++) seg(g, x1 + 1.5 * u, y + 7 * u, x1 + 1.5 * u + Math.cos(k * 1.4) * 3.2 * u, y + 7 * u + Math.sin(k * 1.4) * 3.2 * u); g.lineWidth = 0.55 * u; }
  }
  // the great initial: a gold-edged S in a knotwork frame over a diaper ground
  const px0 = W * 0.2, pw = W * 0.66, py0 = H * 0.085, ph = pw;
  g.fillStyle = blue; g.fillRect(px0, py0, pw, ph);
  g.save(); g.beginPath(); g.rect(px0, py0, pw, ph); g.clip();
  const dk = pw / 7;
  g.strokeStyle = pA_gold(g, px0, py0, px0 + pw, py0 + ph); g.lineWidth = 0.6 * u;
  for (let i = -8; i < 16; i++) { seg(g, px0 + i * dk, py0, px0 + i * dk + ph, py0 + ph); seg(g, px0 + i * dk, py0, px0 + i * dk - ph, py0 + ph); }
  for (let i = -1; i < 9; i++) for (let j = -1; j < 16; j++) { const x = px0 + i * dk + (j % 2) * dk / 2, y = py0 + j * dk / 2; g.fillStyle = rose; disc(g, x, y + dk / 4 - dk / 4, 1.1 * u); g.fillStyle = "#fff2c0"; disc(g, x, y, 0.4 * u); }
  g.restore();
  // knotwork frame
  const fw = 5 * u;
  g.fillStyle = brown; g.fillRect(px0 - fw, py0 - fw, pw + fw * 2, fw); g.fillRect(px0 - fw, py0 + ph, pw + fw * 2, fw); g.fillRect(px0 - fw, py0, fw, ph); g.fillRect(px0 + pw, py0, fw, ph);
  const gold1 = "#f0c850";
  pA_interlace(g, (t) => [px0 + t * pw, py0 - fw / 2, 0, 1], 6, fw * 0.28, fw * 0.4, brown, gold1);
  pA_interlace(g, (t) => [px0 + t * pw, py0 + ph + fw / 2, 0, 1], 6, fw * 0.28, fw * 0.4, brown, gold1);
  pA_interlace(g, (t) => [px0 - fw / 2, py0 + t * ph, 1, 0], 6, fw * 0.28, fw * 0.4, brown, gold1);
  pA_interlace(g, (t) => [px0 + pw + fw / 2, py0 + t * ph, 1, 0], 6, fw * 0.28, fw * 0.4, brown, gold1);
  for (const [x, y] of [[px0 - fw, py0 - fw], [px0 + pw, py0 - fw], [px0 - fw, py0 + ph], [px0 + pw, py0 + ph]]) { g.fillStyle = pA_gold(g, x, y, x + fw, y + fw); g.fillRect(x, y, fw, fw); g.fillStyle = red; disc(g, x + fw / 2, y + fw / 2, fw * 0.22); }
  // the S itself: a ribbon of two arcs, filled with interlace, edged in gold leaf
  const Sx = px0 + pw / 2, Sy = py0 + ph / 2, Sk = ph * 0.86, R0 = 0.25 * Sk, th = 0.12 * Sk;
  const a0 = -0.12 * Math.PI, a1 = 1.12 * Math.PI;
  const Spath = new Path2D();
  Spath.arc(Sx, Sy - R0, R0 + th / 2, a0, Math.PI / 2, true);
  Spath.arc(Sx, Sy + R0, R0 - th / 2, -Math.PI / 2, a1, false);
  Spath.arc(Sx, Sy + R0, R0 + th / 2, a1, -Math.PI / 2, true);
  Spath.arc(Sx, Sy - R0, R0 - th / 2, Math.PI / 2, a0, false);
  Spath.closePath();
  g.save(); g.translate(1.2 * u, 1.6 * u); g.fillStyle = "rgba(30,15,5,0.45)"; g.fill(Spath); g.restore();
  g.fillStyle = rose; g.fill(Spath);
  g.save(); g.clip(Spath);
  const sf = (t) => { // centreline of the S
    if (t < 0.5) { const a = a0 - (t / 0.5) * (a0 + 1.5 * Math.PI) * -1; const aa = a0 + (t / 0.5) * (Math.PI / 2 - TAU - a0); return [Sx + Math.cos(aa) * R0, Sy - R0 + Math.sin(aa) * R0, Math.cos(aa), Math.sin(aa)]; }
    const aa = -Math.PI / 2 + ((t - 0.5) / 0.5) * (a1 + Math.PI / 2); return [Sx + Math.cos(aa) * R0, Sy + R0 + Math.sin(aa) * R0, Math.cos(aa), Math.sin(aa)];
  };
  pA_interlace(g, sf, 9, th * 0.22, th * 0.32, brown, gold1);
  g.restore();
  g.strokeStyle = brown; g.lineWidth = 2.6 * u; g.stroke(Spath);
  g.strokeStyle = pA_gold(g, Sx - Sk / 2, Sy - Sk / 2, Sx + Sk / 2, Sy + Sk / 2); g.lineWidth = 1.5 * u; g.stroke(Spath);
  for (const [x, y] of [[Sx + Math.cos(a0) * R0, Sy - R0 + Math.sin(a0) * R0], [Sx + Math.cos(a1) * R0, Sy + R0 + Math.sin(a1) * R0]]) {
    g.fillStyle = brown; disc(g, x, y, th * 0.85); g.fillStyle = pA_gold(g, x - th, y - th, x + th, y + th); disc(g, x, y, th * 0.72); g.fillStyle = red; disc(g, x, y, th * 0.3);
  }
  // little Sendlings tucked into the S's bowls
  sendling(g, Sx + R0 * 0.15, Sy - R0, Sk * 0.17, mix(c.ink2, "#ffffff", 0.2));
  sendling(g, Sx - R0 * 0.15, Sy + R0, Sk * 0.17, mix(c.ink, "#ffd060", 0.25), { rot: 0.2 });
  // text block: lines of script, a red rubric
  let ty = py0 + ph + fw + 6 * u;
  const lh = 5.2 * u;
  for (let i = 0; i < 3; i++, ty += lh) pA_script(g, W * 0.2, W * 0.86, ty, 1.9 * u, brown, r);
  // the miniature: Sendy under a pointed arch on a diaper ground
  const mx0 = W * 0.2, mx1 = W * 0.86, mt = ty + 2 * u, mb = H * 0.735, mw = mx1 - mx0;
  const arch = new Path2D();
  { const Rr = mw * 0.65, mid = (mx0 + mx1) / 2, dy = Math.sqrt(Rr * Rr - (Rr - mw / 2) ** 2), sp = mt + dy, cl = mx0 + Rr, cr = mx1 - Rr;
    const tl = Math.atan2(-dy, mid - cl), tr = Math.atan2(-dy, mid - cr);
    arch.moveTo(mx0, mb); arch.lineTo(mx0, sp); arch.arc(cl, sp, Rr, Math.PI, tl + TAU); arch.arc(cr, sp, Rr, tr + TAU, TAU); arch.lineTo(mx1, mb); arch.closePath(); }
  g.save(); g.clip(arch);
  const ck = mw / 6;
  const dB = dark(blue, 0.25), dR = dark(rose, 0.2);
  for (let i = 0; i < 7; i++) for (let j = 0; j * ck < mb - mt + ck; j++) {
    const x = mx0 + i * ck + ck / 2, y = mt + j * ck + ck / 2;
    g.fillStyle = (i + j) % 2 ? dR : dB; g.fillRect(x - ck / 2, y - ck / 2, ck, ck);
    g.fillStyle = (i + j) % 2 ? alpha("#ffffff", 0.55) : "#f6d66a";
    for (let k = 0; k < 4; k++) disc(g, x + Math.cos(k * Math.PI / 2) * ck * 0.14, y + Math.sin(k * Math.PI / 2) * ck * 0.14, ck * 0.1);
    g.fillStyle = (i + j) % 2 ? "#f6d66a" : dR; disc(g, x, y, ck * 0.07);
  }
  g.strokeStyle = "rgba(246,214,106,0.6)"; g.lineWidth = 0.35 * u;
  for (let i = 0; i <= 7; i++) seg(g, mx0 + i * ck, mt, mx0 + i * ck, mb);
  for (let j = 0; j * ck < mb - mt + ck; j++) seg(g, mx0, mt + j * ck, mx1, mt + j * ck);
  // gold stars and a gold sun-disc halo behind him
  const msx = (mx0 + mx1) / 2, ms = mw * 0.74, msy = mb - ms * 1.06 - 4 * u;
  const hy2 = msy - ms * 0.14, hr2 = ms * 0.56;
  g.fillStyle = pA_gold(g, msx - hr2, hy2 - hr2, msx + hr2, hy2 + hr2); disc(g, msx, hy2, hr2);
  g.strokeStyle = brown; g.lineWidth = 0.6 * u; ring(g, msx, hy2, hr2); ring(g, msx, hy2, hr2 * 0.9);
  g.fillStyle = "rgba(120,70,10,0.55)"; for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; disc(g, msx + Math.cos(a) * hr2 * 0.95, hy2 + Math.sin(a) * hr2 * 0.95, 0.45 * u); }
  g.strokeStyle = "rgba(120,70,10,0.35)"; g.lineWidth = 0.4 * u; for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; seg(g, msx + Math.cos(a) * hr2 * 0.55, hy2 + Math.sin(a) * hr2 * 0.55, msx + Math.cos(a) * hr2 * 0.85, hy2 + Math.sin(a) * hr2 * 0.85); }
  // a green hillock with little flowers
  g.fillStyle = green; g.beginPath(); g.moveTo(mx0, mb); g.quadraticCurveTo(msx, mb - 18 * u, mx1, mb); g.closePath(); g.fill();
  g.strokeStyle = "#2a5a28"; g.lineWidth = 0.4 * u; for (let i = 0; i < 18; i++) { const x = mx0 + r() * mw, y = mb - r() * 7 * u; seg(g, x, y, x + (r() - 0.5) * 2 * u, y - 2.5 * u); }
  for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? "#ffffff" : rose; disc(g, mx0 + r() * mw, mb - 1 * u - r() * 6 * u, 0.9 * u); }
  sendy(g, msx, msy, ms, { style: "flat", mood: "happy", arms: [2.1, 2.5], line: brown, lw: 1.1 * u });
  // white lead highlights, the illuminator's touch
  const MP = sendyParts({ mood: "happy", arms: [2.1, 2.5] });
  g.save(); g.translate(msx, msy); g.scale(ms, ms); g.clip(MP.body);
  g.strokeStyle = "rgba(255,255,240,0.7)"; g.lineWidth = 0.6 * u / ms; g.lineCap = "round";
  for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(-0.26 + i * 0.025, -0.12 + i * 0.04); g.quadraticCurveTo(-0.24 + i * 0.03, -0.3 + i * 0.03, -0.1 + i * 0.03, -0.42 + i * 0.03); g.stroke(); }
  g.strokeStyle = "rgba(40,60,10,0.35)"; g.lineWidth = 0.5 * u / ms;
  for (let i = 0; i < 7; i++) { const y = -0.1 + i * 0.07; seg(g, 0.2, y, 0.32, y + 0.05); }
  g.restore();
  sparkles(g, [[mx0 + 7 * u, mt + mw * 0.45, 2.2], [mx1 - 7 * u, mt + mw * 0.5, 2.2], [mx0 + 9 * u, mb - 26 * u, 1.6], [mx1 - 9 * u, mb - 30 * u, 1.6]], "#ffe680", u);
  g.restore();
  // arch frame: brown, gold leaf, a coloured inner band with pearls
  g.strokeStyle = brown; g.lineWidth = 4.2 * u; g.stroke(arch);
  g.strokeStyle = pA_gold(g, mx0, mt, mx1, mb); g.lineWidth = 2.8 * u; g.stroke(arch);
  g.save(); g.clip(arch); g.strokeStyle = blue; g.lineWidth = 4 * u; g.stroke(arch); g.setLineDash([0.1 * u, 2.2 * u]); g.lineCap = "round"; g.strokeStyle = "#ffffff"; g.lineWidth = 0.9 * u; g.stroke(arch); g.setLineDash([]); g.restore();
  // the rubric and more script
  ty = mb + 8 * u;
  g.save(); g.font = `700 ${4.6 * u}px Georgia, "Times New Roman", serif`; g.fillStyle = red; g.textBaseline = "alphabetic";
  g.fillText("SEND IT", W * 0.2, ty); const rw = g.measureText("SEND IT").width; g.restore();
  pA_script(g, W * 0.2 + rw + 2 * u, W * 0.86, ty, 1.9 * u, brown, r);
  ty += lh;
  for (let i = 0; i < 5; i++, ty += lh) pA_script(g, W * 0.2, W * (0.86 - (i === 4 ? 0.25 : 0)), ty, 1.9 * u, brown, r);
  // a small blue initial with red penwork
  const iy = ty - lh * 4.6;
  g.fillStyle = blue; g.font = `700 ${7 * u}px Georgia, serif`; g.fillText("S", W * 0.135, iy);
  g.strokeStyle = red; g.lineWidth = 0.3 * u; for (let i = 0; i < 6; i++) seg(g, W * 0.16, iy - 6 * u + i * 1.2 * u, W * 0.19, iy - 6 * u + i * 1.2 * u);
  // drolleries in the margins
  sendling(g, W * 0.07, H * 0.47, W * 0.075, mix(c.ink, "#ffffff", 0.15), { rot: -0.3 });
  sendling(g, W * 0.92, H * 0.31, W * 0.07, mix(c.ink2, "#ffffff", 0.1), { rot: 0.3 });

  g.strokeStyle = brown; g.lineWidth = 0.5 * u;
  g.beginPath(); g.moveTo(W * 0.86, H * 0.76); g.bezierCurveTo(W * 0.96, H * 0.74, W * 0.98, H * 0.7, W * 0.92, H * 0.66); g.stroke();
  pA_ivy(g, W * 0.92, H * 0.66, 3.4 * u, 0.4, blue, u); pA_ivy(g, W * 0.96, H * 0.72, 3 * u, 1.2, pA_gold(g, W * 0.94, H * 0.7, W * 0.98, H * 0.73), u);
  g.beginPath(); g.moveTo(W * 0.86, H * 0.36); g.bezierCurveTo(W * 0.95, H * 0.35, W * 0.95, H * 0.29, W * 0.9, H * 0.27); g.stroke();
  // bas-de-page: a vine across the foot, a Sendling chasing a Glitchling along it
  const vy = Math.max(ty + 6 * u, H * 0.865);
  g.strokeStyle = brown; g.lineWidth = 0.7 * u; g.beginPath();
  for (let i = 0; i <= 40; i++) { const x = W * (0.14 + i * 0.018), y = vy + Math.sin(i * 0.6) * 2.2 * u; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  for (let i = 0; i < 9; i++) {
    const x = W * (0.19 + i * 0.075), y = vy + Math.sin(((x / W - 0.14) / 0.018) * 0.6) * 2.2 * u, up = i % 2;
    if (i % 3 === 1) { g.fillStyle = pA_gold(g, x - 2 * u, y - 2 * u, x + 2 * u, y + 2 * u); disc(g, x, y + (up ? -4 : 4) * u, 1.4 * u); g.strokeStyle = brown; g.lineWidth = 0.25 * u; for (let k = 0; k < 3; k++) seg(g, x, y + (up ? -4 : 4) * u, x + Math.cos(k * 2.1 + 0.5) * 3 * u, y + (up ? -4 : 4) * u + Math.sin(k * 2.1 + 0.5) * 3 * u); }
    else pA_ivy(g, x, y, 3.6 * u, up ? -0.4 : Math.PI + 0.4, i % 3 === 0 ? blue : rose, u);
  }
  sendling(g, W * 0.33, vy - 4.5 * u, W * 0.075, mix(c.ink, "#ffd060", 0.2), { rot: 0.15 });
  glitchling(g, W * 0.7, vy - 4.5 * u, W * 0.075, mix(c.ink2, "#7a5cff", 0.4), r);
  g.strokeStyle = alpha(brown, 0.6); g.lineWidth = 0.4 * u; for (let i = 0; i < 3; i++) seg(g, W * (0.4 + i * 0.03), vy - 6 * u - i * u, W * (0.43 + i * 0.03), vy - 6 * u - i * u);
  g.restore();
  g.strokeStyle = isLight(c.base) ? "#8a6a30" : "#d8b050"; g.lineWidth = 0.7 * u; rrect(g, m, m, W - 2 * m, H - 2 * m, W / 2 - m); g.stroke();
}

const PART_A = [
  { id: "studio", name: "Studio Sendy", draw(g, W, H, c, r) { pA_studio(g, W, H, c, r); } },
  { id: "cave", name: "First Send", draw(g, W, H, c, r) { pA_cave(g, W, H, c, r); } },
  { id: "egypt", name: "Sun Barge", draw(g, W, H, c, r) { pA_egypt(g, W, H, c, r); } },
  { id: "blackFigure", name: "Olympic Send", draw(g, W, H, c, r) { pA_blackFigure(g, W, H, c, r); } },
  { id: "mosaic", name: "Golden Send", draw(g, W, H, c, r) { pA_mosaic(g, W, H, c, r); } },
  { id: "illuminated", name: "Book of Sends", draw(g, W, H, c, r) { pA_illuminated(g, W, H, c, r); } },
];

// ===== Painter B: stained glass, ink wash, woodblock, codex, baroque, impressionism =====

// --- shared little helpers ---
// pick one item of a list
function pB_pick(r, a) { return a[Math.floor(r() * a.length) % a.length]; }
// a closed Path2D through points
function pB_pp(pts) { const p = new Path2D(); pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; }
// bounding box [x, y, w, h] of points
function pB_bb(pts) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c - a, d - b]; }
// colour along a list of [t, colour] stops
function pB_stops(st, t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [t0, c0] = st[i - 1], [t1, c1] = st[i]; return mix(c0, c1, (t - t0) / Math.max(1e-6, t1 - t0)); }
  return st[st.length - 1][1];
}

// ===================================================================================== 1. STAINED GLASS
// one pane of glass: its colour, a luminous centre, darker edges and mottled tone
function pB_glass(g, p, bb, col, r, rule = "nonzero", soft = 1) {
  const [x, y, w, h] = bb, cx = x + w / 2, cy = y + h / 2, M = Math.max(w, h), R = M * 0.72 + 1;
  g.fillStyle = col; g.fill(p, rule);
  const rg = g.createRadialGradient(cx - w * 0.12, cy - h * 0.15, 0, cx, cy, R);
  rg.addColorStop(0, `rgba(255,255,235,${soft < 1 ? 0.16 : 0.42})`); rg.addColorStop(0.5, "rgba(255,255,255,0.02)"); rg.addColorStop(1, `rgba(0,0,12,${0.5 * soft})`);
  g.fillStyle = rg; g.fill(p, rule);
  // mottled tone: a soft blot of darker or paler glass
  const mx = x + r() * w, my = y + r() * h, mr = (0.25 + r() * 0.4) * M + 0.5, dk = r() < 0.55;
  if (r() < 0.45) return;
  const mg = g.createRadialGradient(mx, my, 0, mx, my, mr);
  mg.addColorStop(0, dk ? `rgba(0,0,16,${(0.14 + r() * 0.1) * soft})` : `rgba(255,255,240,${0.14 + r() * 0.1})`); mg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = mg; g.fill(p, rule);
}
// lead came over a pane's edge: dark, with the came's raised middle
function pB_lead(g, p, lw, hi = true) {
  g.lineJoin = "round"; g.lineCap = "round";
  g.strokeStyle = "#14110e"; g.lineWidth = lw; g.stroke(p);
  if (hi) { g.strokeStyle = "rgba(140,132,118,0.5)"; g.lineWidth = lw * 0.26; g.stroke(p); }
}
// an equilateral pointed (lancet) arch: outer apex yA, bottom yB, inset d
function pB_lancet(x0, yA, w, yB, d) {
  const ys = yA + w * 0.866, rho = w - d, p = new Path2D();
  const ta = Math.atan2(-Math.sqrt(Math.max(0, rho * rho - w * w / 4)), -w / 2) + TAU;
  p.moveTo(x0 + d, yB - d); p.lineTo(x0 + d, ys);
  p.arc(x0 + w, ys, rho, Math.PI, ta); p.arc(x0, ys, rho, Math.PI - ta, 0); p.lineTo(x0 + w - d, yB - d); p.closePath();
  return p;
}
// points along a lancet's outline at inset d, every `step`
function pB_lancetPts(x0, yA, w, yB, d, step) {
  const ys = yA + w * 0.866, rho = w - d, out = [];
  const ta = Math.atan2(-Math.sqrt(Math.max(0, rho * rho - w * w / 4)), -w / 2) + TAU;
  const dense = [];
  for (let y = yB - d; y > ys; y -= step / 4) dense.push([x0 + d, y]);
  for (let a = Math.PI; a < ta; a += step / 4 / rho) dense.push([x0 + w + Math.cos(a) * rho, ys + Math.sin(a) * rho]);
  for (let a = Math.PI - ta + TAU; a < TAU; a += step / 4 / rho) dense.push([x0 + Math.cos(a) * rho, ys + Math.sin(a) * rho]);
  for (let y = ys; y < yB - d; y += step / 4) dense.push([x0 + w - d, y]);
  let acc = step / 2;
  for (let i = 1; i < dense.length; i++) {
    const [ax, ay] = dense[i - 1], [bx, by] = dense[i], L = Math.hypot(bx - ax, by - ay);
    acc += L; if (acc >= step) { acc -= step; out.push([bx, by, Math.atan2(by - ay, bx - ax)]); }
  }
  return out;
}
// dressed stone wall: ashlar courses, tone per block, pitting
function pB_stone(g, W, H, col, r, u) {
  g.fillStyle = col; g.fillRect(0, 0, W, H);
  const bh = 9 * u;
  for (let j = 0, y = 0; y < H; j++, y += bh) {
    let x = -r() * 14 * u;
    while (x < W) {
      const bw = (12 + r() * 12) * u;
      g.fillStyle = mix(col, r() < 0.5 ? "#000000" : "#fff6e0", r() * 0.14); g.fillRect(x + 0.5 * u, y + 0.5 * u, bw - 1 * u, bh - 1 * u);
      g.fillStyle = "rgba(255,250,235,0.08)"; g.fillRect(x + 0.5 * u, y + 0.5 * u, bw - 1 * u, 0.7 * u);
      g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x + 0.5 * u, y + bh - 1.2 * u, bw - 1 * u, 0.7 * u);
      x += bw;
    }
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.6 ? "rgba(0,0,0,0.16)" : "rgba(255,250,230,0.1)"; disc(g, r() * W, r() * H, (0.15 + r() * 0.45) * u); }
}
// a petal of the rose window, pointing out along angle a
function pB_petal(cx, cy, ri, ro, a, ha) {
  const P = (rr, t) => [cx + Math.cos(t) * rr, cy + Math.sin(t) * rr], p = new Path2D();
  const rm = ri + (ro - ri) * 0.45;
  p.moveTo(...P(ri, a - ha * 0.55));
  p.lineTo(...P(rm, a - ha));
  p.quadraticCurveTo(...P(ro * 0.96, a - ha * 1.02), ...P(ro, a));
  p.quadraticCurveTo(...P(ro * 0.96, a + ha * 1.02), ...P(rm, a + ha));
  p.lineTo(...P(ri, a + ha * 0.55));
  p.arc(cx, cy, ri, a + ha * 0.55, a - ha * 0.55, true);
  p.closePath();
  return p;
}
// the rose window: stone tracery, a central drop, twelve petals and twelve oculi
function pB_rose(g, cx, cy, R, pal, stone, r, u) {
  const lw = 1.7 * u;
  // stone wheel and mouldings
  g.fillStyle = "rgba(0,0,0,0.35)"; disc(g, cx + 1 * u, cy + 1.5 * u, R * 1.08);
  const sg = g.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.2, cx, cy, R * 1.1);
  sg.addColorStop(0, light(stone, 0.2)); sg.addColorStop(1, dark(stone, 0.25));
  g.fillStyle = sg; disc(g, cx, cy, R * 1.08);
  g.strokeStyle = dark(stone, 0.45); g.lineWidth = 0.8 * u; ring(g, cx, cy, R * 1.08); ring(g, cx, cy, R * 0.99);
  g.strokeStyle = light(stone, 0.3); g.lineWidth = 0.5 * u; ring(g, cx, cy, R * 1.03);
  // a ring of little stone balls on the outer moulding
  g.fillStyle = light(stone, 0.15); for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; disc(g, cx + Math.cos(a) * R * 1.035, cy + Math.sin(a) * R * 1.035, 0.8 * u); }
  const panes = [];
  const n = 12, ri = R * 0.33, ro = R * 0.76, rs = R * 0.55;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / n) * TAU, p = pB_petal(cx, cy, ri, ro, a, (Math.PI / n) * 0.8);
    const bb = [cx + Math.cos(a) * (ri + ro) / 2 - R * 0.25, cy + Math.sin(a) * (ri + ro) / 2 - R * 0.25, R * 0.5, R * 0.5];
    // reveal shadow round the opening
    g.save(); g.strokeStyle = "rgba(0,0,0,0.45)"; g.lineWidth = 2.6 * u; g.translate(0.6 * u, 0.9 * u); g.stroke(p); g.restore();
    pB_glass(g, p, bb, i % 2 ? pal[0] : pal[1], r);
    g.save(); g.clip(p); const ann = new Path2D(); ann.arc(cx, cy, R, 0, TAU); ann.arc(cx, cy, rs, 0, TAU, true);
    pB_glass(g, ann, bb, i % 2 ? pal[2] : pal[3], r); g.restore();
    const cut = new Path2D(); cut.arc(cx, cy, rs, a - 0.3, a + 0.3);
    panes.push(p, cut);
    // painted grisaille vein down the petal
    g.strokeStyle = "rgba(20,10,5,0.35)"; g.lineWidth = 0.5 * u; seg(g, cx + Math.cos(a) * ri * 1.1, cy + Math.sin(a) * ri * 1.1, cx + Math.cos(a) * ro * 0.88, cy + Math.sin(a) * ro * 0.88);
    // the oculus between this petal and the next
    const b = a + Math.PI / n, ox = cx + Math.cos(b) * R * 0.86, oy = cy + Math.sin(b) * R * 0.86, orr = R * 0.105;
    const op = new Path2D(); op.arc(ox, oy, orr, 0, TAU);
    g.fillStyle = "rgba(0,0,0,0.45)"; disc(g, ox + 0.5 * u, oy + 0.8 * u, orr + 1 * u);
    pB_glass(g, op, [ox - orr, oy - orr, orr * 2, orr * 2], i % 2 ? pal[4] : pal[2], r);
    const od = new Path2D(); od.arc(ox, oy, orr * 0.42, 0, TAU);
    pB_glass(g, od, [ox - orr, oy - orr, orr * 2, orr * 2], pal[3], r);
    panes.push(op, od);
  }
  // the central roundel with a little Sendy drop
  const rc = R * 0.3, cp = new Path2D(); cp.arc(cx, cy, rc, 0, TAU);
  g.fillStyle = "rgba(0,0,0,0.45)"; disc(g, cx + 0.6 * u, cy + 0.9 * u, rc + 1.2 * u);
  pB_glass(g, cp, [cx - rc, cy - rc, rc * 2, rc * 2], pal[4], r);
  const s = rc * 1.25, P = sendyParts({ fins: false, flame: false });
  g.save(); g.translate(cx, cy + rc * 0.08); g.scale(s, s);
  pB_glass(g, P.body, [-0.33, -0.5, 0.66, 1], SENDY_PAL.body, r);
  for (const e of P.eyes) { g.fillStyle = "#f4f8ff"; g.fill(e); }
  for (const p of P.pupils) { g.fillStyle = "#0d0f0a"; g.fill(p); }
  g.fillStyle = "#2a0810"; g.fill(P.mouth); g.save(); g.clip(P.mouth); g.fillStyle = "#ff79a6"; g.fill(P.tongue); g.restore();
  pB_lead(g, P.body, lw * 0.8 / s);
  g.restore();
  // rays of gold between roundel and petals
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + ((i + 0.5) / n) * TAU, p = pB_pp([[cx + Math.cos(a - 0.12) * rc * 1.12, cy + Math.sin(a - 0.12) * rc * 1.12], [cx + Math.cos(a) * ri * 1.28, cy + Math.sin(a) * ri * 1.28], [cx + Math.cos(a + 0.12) * rc * 1.12, cy + Math.sin(a + 0.12) * rc * 1.12]]);
    pB_glass(g, p, [cx - R * 0.4, cy - R * 0.4, R * 0.8, R * 0.8], pal[3], r); panes.push(p);
  }
  for (const p of panes) pB_lead(g, p, lw);
  pB_lead(g, cp, lw * 1.2);
  // carved cusp ring and the iron hub
  g.strokeStyle = dark(stone, 0.35); g.lineWidth = 0.9 * u; ring(g, cx, cy, rc * 1.14);
}
// Sendy built of glass pieces, with lead, facet cuts and painted features
function pB_glassSendy(g, x, y, s, r, u, mood) {
  const P = sendyParts({ mood, arms: [0.75, 0.75] }), lw = (2.1 * u) / s;
  const C = SENDY_PAL;
  g.save(); g.translate(x, y); g.scale(s, s);
  const glassP = (p, col, bb) => { pB_glass(g, p, bb || [-0.5, -0.5, 1, 1], col, r, "nonzero", 0.35); };
  // flame: two pieces, and a cut across
  glassP(P.flame, C.flame, [-0.1, 0.58, 0.2, 0.42]); glassP(P.flameHi, C.flameHi, [-0.1, 0.58, 0.1, 0.42]);
  const fcut = new Path2D(); fcut.moveTo(-0.08, 0.76); fcut.quadraticCurveTo(0, 0.8, 0.08, 0.74);
  for (let i = P.rings.length - 1; i >= 0; i--) glassP(P.rings[i], i ? C.ringHi : C.ring, [-0.09, 0.52, 0.18, 0.06]);
  for (const f of P.fins) glassP(f, C.fin, [-0.45, 0.2, 0.9, 0.33]);
  for (const a of P.arms) glassP(a, C.limb, [-0.5, 0.05, 1, 0.3]);
  for (const h of P.hands) glassP(h.path, C.hand, [h.x - 0.08, h.y - 0.08, 0.16, 0.16]);
  for (const p of [P.flame, P.flameHi, fcut, ...P.rings, ...P.fins, ...P.arms, ...P.hands.map((h) => h.path)]) pB_lead(g, p, lw * 0.85);
  // the drop, cut into facets of different lime glass
  const F = [
    [[[-0.5, -0.6], [0.5, -0.6], [0.5, -0.33], [0.05, -0.3], [-0.5, -0.27]], light(C.hi, 0.15)],
    [[[-0.5, -0.27], [0.05, -0.3], [0.5, -0.33], [0.5, 0.12], [0.06, 0.6], [-0.5, 0.6]], mix(C.body, C.hi, 0.25)],
    [[[0.5, 0.12], [0.06, 0.6], [0.5, 0.6]], mix(C.body, C.glow, 0.25)],
    [[[-0.5, 0.14], [-0.06, 0.6], [-0.5, 0.6]], mix(C.body, C.glow, 0.5)],
  ];
  g.save(); g.clip(P.body);
  const cuts = [];
  for (const [pts, col] of F) { const p = pB_pp(pts); glassP(p, col, pB_bb(pts)); cuts.push(p); }
  for (const p of cuts) pB_lead(g, p, lw * 0.85);
  g.restore();
  // painted shading (grisaille) on the drop's right side
  g.save(); g.clip(P.body);
  const sh = g.createLinearGradient(-0.33, 0, 0.33, 0); sh.addColorStop(0, "rgba(255,255,220,0.18)"); sh.addColorStop(0.6, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(20,40,0,0.22)");
  g.fillStyle = sh; g.fillRect(-0.4, -0.6, 0.8, 1.2); g.restore();
  // face pieces
  for (const e of P.eyes) glassP(e, "#eef4fb", [-0.27, -0.15, 0.54, 0.24]);
  for (const c of P.cheeks) glassP(c, C.cheek, [-0.28, 0.06, 0.56, 0.05]);
  if (P.mouth) { glassP(P.mouth, "#3a0a16", [-0.17, 0.13, 0.34, 0.16]); g.save(); g.clip(P.mouth); glassP(P.tongue, C.tongue, [-0.1, 0.2, 0.2, 0.08]); g.restore(); }
  // painted pupils, glints, brows (vitreous paint)
  for (const p of P.pupils) { g.fillStyle = "#0d0c0a"; g.fill(p); }
  for (const gl of P.glints) { g.fillStyle = "#ffffff"; g.fill(gl); }
  g.strokeStyle = "#1a1408"; g.lineWidth = 0.022; for (const b of P.brows) g.stroke(b);
  for (const l of P.lids) g.stroke(l);
  // the lead network over everything
  const all = [...P.eyes, ...P.cheeks];
  if (P.mouth) all.push(P.mouth, P.tongue);
  for (const p of all) pB_lead(g, p, lw * 0.85);
  pB_lead(g, P.body, lw * 1.25);
  g.restore();
}

// ===================================================================================== 2. INK WASH
// a jagged ridge line by midpoint displacement
function pB_ridge(x0, y0, xp, yp, x1, y1, rough, r, lv = 5) {
  let pts = [[x0, y0], [xp, yp], [x1, y1]];
  let d = rough;
  for (let k = 0; k < lv; k++) {
    const nx = [];
    for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; nx.push(pts[i], [(ax + bx) / 2 + (r() - 0.5) * d * 0.4, (ay + by) / 2 + (r() - 0.5) * d]); }
    nx.push(pts[pts.length - 1]); pts = nx; d *= 0.55;
  }
  return pts;
}
// a mountain in graded ink: wash from the ridge down into mist, dry-brush contour, texture strokes and moss dots
function pB_inkMount(g, pts, baseY, ink, a, r, u, o = {}) {
  const top = Math.min(...pts.map((p) => p[1]));
  const gr = g.createLinearGradient(0, top, 0, baseY);
  gr.addColorStop(0, alpha(ink, a)); gr.addColorStop(0.45, alpha(ink, a * 0.55)); gr.addColorStop(1, alpha(ink, 0));
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineTo(pts[pts.length - 1][0], baseY); g.lineTo(pts[0][0], baseY); g.closePath();
  g.fillStyle = gr; g.fill();
  if (o.tint) { const tg = g.createLinearGradient(0, top, 0, top + (baseY - top) * 0.5); tg.addColorStop(0, alpha(o.tint, 0.3)); tg.addColorStop(1, alpha(o.tint, 0)); g.fillStyle = tg; g.fill(); }
  if (o.snow) { // leave the peak's snow as bare paper with a few strokes beneath
    g.save(); g.clip(); const sg = g.createLinearGradient(0, top, 0, top + o.snow); sg.addColorStop(0, alpha(o.paper, 0.95)); sg.addColorStop(0.7, alpha(o.paper, 0.6)); sg.addColorStop(1, alpha(o.paper, 0)); g.fillStyle = sg; g.fillRect(0, top, 9999, o.snow); g.restore();
  }
  // texture strokes (hemp-fibre) hanging down from the ridge
  g.lineCap = "round";
  const tex = o.tex ?? 1;
  for (let i = 1; i < pts.length - 1; i++) {
    if (r() > 0.55 * tex) continue;
    const [x, y] = pts[i], L = (4 + r() * 14) * u * (o.scale || 1), sl = (pts[i + 1][1] - pts[i - 1][1]) / Math.max(1, pts[i + 1][0] - pts[i - 1][0]);
    g.strokeStyle = alpha(ink, a * (0.5 + r() * 0.5)); g.lineWidth = (0.3 + r() * 0.6) * u;
    g.beginPath(); g.moveTo(x, y + r() * 2 * u); g.quadraticCurveTo(x - sl * L * 0.3 + (r() - 0.5) * 3 * u, y + L * 0.5, x - sl * L * 0.5, y + L); g.stroke();
  }
  // dry-brush contour along the ridge
  for (let k = 0; k < 2; k++) {
    g.strokeStyle = alpha(ink, Math.min(1, a * (k ? 0.6 : 1.4))); g.lineWidth = (k ? 0.4 : 0.9) * u * (o.scale || 1);
    g.beginPath(); pts.forEach(([x, y], i) => { const j = (r() - 0.5) * 0.6 * u; i ? g.lineTo(x + j, y + j + k * 0.8 * u) : g.moveTo(x, y + k * 0.8 * u); }); g.stroke();
  }
  // moss dots
  g.fillStyle = alpha(ink, Math.min(1, a * 1.6));
  for (let i = 0; i < pts.length; i += 2) if (r() < 0.35 * tex) { const [x, y] = pts[i]; disc(g, x + (r() - 0.5) * 2 * u, y + r() * 2 * u, (0.4 + r() * 0.7) * u); }
  g.lineCap = "butt";
}
// a band of mist: paper colour washing over everything below it
function pB_mistBand(g, W, y, h, paper) {
  const gr = g.createLinearGradient(0, y - h, 0, y + h);
  gr.addColorStop(0, alpha(paper, 0)); gr.addColorStop(0.5, alpha(paper, 0.92)); gr.addColorStop(1, alpha(paper, 0));
  g.fillStyle = gr; g.fillRect(0, y - h, W, h * 2);
}
// one invented brush glyph in a cell of size s at (x, y) (its middle)
function pB_glyph(g, x, y, s, col, r) {
  g.strokeStyle = col; g.fillStyle = col; g.lineCap = "round"; g.lineJoin = "round";
  const n = 4 + Math.floor(r() * 3), w = s * 0.075;
  // a frame stroke first: a left drop-hook or a top bar with a tail, then inner marks
  for (let i = 0; i < n; i++) {
    const k = r(), x0 = x + (r() - 0.5) * s * 0.55, y0 = y + (r() - 0.5) * s * 0.55;
    g.lineWidth = w * (0.8 + r() * 0.6);
    g.beginPath();
    if (k < 0.22) { g.moveTo(x - s * 0.32, y0); g.quadraticCurveTo(x, y0 - s * 0.08, x + s * 0.3, y0 + s * 0.04); g.lineTo(x + s * 0.22, y0 + s * 0.14); }
    else if (k < 0.4) { g.moveTo(x0, y - s * 0.36); g.quadraticCurveTo(x0 + s * 0.06, y, x0 - s * 0.04, y + s * 0.34); g.quadraticCurveTo(x0 - s * 0.12, y + s * 0.38, x0 - s * 0.18, y + s * 0.28); }
    else if (k < 0.55) { const rr = s * (0.08 + r() * 0.06); g.moveTo(x0, y0 - rr * 1.8); g.quadraticCurveTo(x0 + rr * 1.2, y0, x0, y0 + rr); g.quadraticCurveTo(x0 - rr * 1.2, y0, x0, y0 - rr * 1.8); } // a little drop
    else if (k < 0.68) { g.arc(x0, y0, s * (0.07 + r() * 0.06), 0, TAU); } // a coin
    else if (k < 0.84) { g.moveTo(x0 - s * 0.16, y0 - s * 0.16); g.quadraticCurveTo(x0 + s * 0.1, y0 - s * 0.05, x0 + s * 0.18, y0 + s * 0.2); }
    else { g.stroke(); oval(g, x0, y0, s * 0.06, s * 0.04, r() * 3); g.fill(); continue; }
    g.stroke();
  }
  g.lineCap = "butt";
}
// a red seal: a square stamp with a carved border and invented glyphs
function pB_seal(g, x, y, s, col, r) {
  g.save(); g.translate(x, y); g.rotate((r() - 0.5) * 0.06);
  g.fillStyle = col; rrect(g, -s / 2, -s / 2, s, s, s * 0.08); g.fill();
  g.strokeStyle = "#f3e7cf"; g.lineWidth = s * 0.06; rrect(g, -s * 0.4, -s * 0.4, s * 0.8, s * 0.8, s * 0.04); g.stroke();
  for (let i = 0; i < 4; i++) pB_glyph(g, (i % 2 ? 0.18 : -0.18) * s, (i < 2 ? -0.18 : 0.18) * s, s * 0.34, "#f3e7cf", r);
  // worn ink: specks of missing red
  g.fillStyle = "rgba(243,231,207,0.5)"; for (let i = 0; i < 14; i++) disc(g, (r() - 0.5) * s, (r() - 0.5) * s, s * 0.02 * (1 + r()));
  g.restore();
}
// a twisted pine: gnarled trunk with bark, tiered branches and fans of needles
function pB_pine(g, x, y, h, lean, ink, wash, r, u) {
  const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([x + Math.sin(t * 5.5 + 0.3) * h * 0.11 + lean * Math.pow(t, 1.4) * h, y - t * h * (1 - 0.35 * t)]); }
  g.lineCap = "round"; g.lineJoin = "round";
  for (let i = 0; i < pts.length - 1; i++) { g.strokeStyle = alpha(ink, 0.85); g.lineWidth = (4.2 - i * 0.32) * u; seg(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); }
  g.strokeStyle = alpha("#f2ead6", 0.55); g.lineWidth = 0.5 * u;
  for (let i = 0; i < 18; i++) { const k = Math.floor(r() * 8), [px, py] = pts[k]; oval(g, px + (r() - 0.5) * 1.5 * u, py - r() * h * 0.08, 0.9 * u, 0.5 * u, r()); g.stroke(); }
  const fan = (fx, fy, R) => {
    g.fillStyle = alpha(wash, 0.35); oval(g, fx, fy, R * 1.1, R * 0.45); g.fill();
    g.strokeStyle = alpha(ink, 0.8); g.lineWidth = 0.4 * u;
    for (let k = 0; k < 15; k++) { const a = Math.PI + 0.25 + (k / 14) * (Math.PI - 0.5); seg(g, fx, fy, fx + Math.cos(a) * R, fy + Math.sin(a) * R * 0.6); }
  };
  for (let i = 3; i < pts.length; i += 1) {
    const [px, py] = pts[i], side = i % 2 ? 1 : -1, L = h * (0.18 + r() * 0.15) * (1 - i / 14);
    g.strokeStyle = alpha(ink, 0.85); g.lineWidth = 1.1 * u;
    const ex = px + side * L, ey = py + (r() - 0.6) * h * 0.05;
    g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo((px + ex) / 2, py - h * 0.04, ex, ey); g.stroke();
    fan(ex, ey, (4 + r() * 3) * u); fan((px + ex) / 2, py - h * 0.03, (3 + r() * 2) * u);
  }
  fan(pts[10][0], pts[10][1], 6 * u);
  g.lineCap = "butt";
}

// a rounded shan-shui peak: a tall column with a domed top, lumpy shoulders (returns its ridge, base to base)
function pB_peak(cx, hw, top, base, r, o = {}) {
  const n = o.n || 40, p = o.p || 2, q = o.q || 0.5, ph = r() * 6, ph2 = r() * 6, pts = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n, prof = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), p)), q);
    const bump = 1 + ((o.lump ?? 0.06) * Math.sin(t * 7 + ph) + 0.025 * Math.sin(t * 17 + ph2) + (r() - 0.5) * 0.012) * Math.min(1, Math.abs(t) * 3 + 0.2);
    pts.push([cx + t * hw + (o.skew || 0) * (1 - Math.abs(t)) * hw, base - (base - top) * prof * bump]);
  }
  return pts;
}
// an ink mass: graded wash, darker shaded side, wet blooms, texture strokes inside, dry contour, moss dots
function pB_inkMass(g, pts, base, ink, a, r, u, o = {}) {
  const top = Math.min(...pts.map((p) => p[1])), Hh = base - top;
  const shape = new Path2D(); pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y))); shape.lineTo(pts[pts.length - 1][0], base + 1); shape.lineTo(pts[0][0], base + 1); shape.closePath();
  if (o.paperFill) { g.fillStyle = o.paperFill; g.fill(shape); }
  const gr = g.createLinearGradient(0, top, 0, base);
  gr.addColorStop(0, alpha(ink, a)); gr.addColorStop(0.35, alpha(ink, a * 0.5)); gr.addColorStop(0.75, alpha(ink, a * 0.15)); gr.addColorStop(1, alpha(ink, 0));
  g.fillStyle = gr; g.fill(shape);
  g.save(); g.clip(shape);
  const x0 = pts[0][0], x1 = pts[pts.length - 1][0];
  const sg = g.createLinearGradient(x0, 0, x1, 0); sg.addColorStop(0, alpha(ink, a * 0.55)); sg.addColorStop(0.45, alpha(ink, 0)); sg.addColorStop(1, alpha(ink, a * 0.2));
  g.fillStyle = sg; g.fillRect(x0, top, x1 - x0, Hh);
  if (o.tint) { const tg = g.createLinearGradient(0, top, 0, top + Hh * 0.6); tg.addColorStop(0, alpha(o.tint, 0.32)); tg.addColorStop(1, alpha(o.tint, 0)); g.fillStyle = tg; g.fillRect(x0, top, x1 - x0, Hh); }
  if (o.snow) { const sn = g.createLinearGradient(0, top, 0, top + o.snow); sn.addColorStop(0, alpha(o.paper, 0.97)); sn.addColorStop(0.6, alpha(o.paper, 0.75)); sn.addColorStop(1, alpha(o.paper, 0)); g.fillStyle = sn; g.fillRect(x0, top, x1 - x0, o.snow); }
  // wet blooms along the ridge
  for (let i = 0; i < (o.blooms ?? 7); i++) { const [x, y] = pB_pick(r, pts); mist(g, x, y + Hh * 0.1 * r(), (4 + r() * 10) * u * (o.scale || 1), ink, a * 0.22); }
  // hemp-fibre texture strokes, hanging from the ridge, fading down
  const tex = Math.round((o.tex ?? 1) * 70);
  g.lineCap = "round";
  for (let i = 0; i < tex; i++) {
    const k = 1 + Math.floor(r() * (pts.length - 2)), [x, y] = pts[k], side = Math.sign(x - (x0 + x1) / 2) || 1;
    const d = Math.pow(r(), 1.6) * Hh * 0.55, L = (3 + r() * 8) * u * (o.scale || 1), fade = 1 - d / (Hh * 0.6);
    const sx = x - side * r() * 3 * u, sy = y + d + 1 * u;
    g.strokeStyle = alpha(ink, a * (0.35 + r() * 0.6) * fade); g.lineWidth = (0.25 + r() * 0.55) * u;
    g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + side * L * 0.25, sy + L * 0.5, sx + side * L * 0.15, sy + L); g.stroke();
  }
  g.restore();
  // dry-brush contour along the ridge (two hairs) and moss dots
  for (let k = 0; k < 2; k++) {
    g.strokeStyle = alpha(ink, Math.min(1, a * (k ? 0.55 : 1.3))); g.lineWidth = (k ? 0.35 : 0.85) * u * (o.scale || 1);
    g.beginPath(); pts.forEach(([x, y], i) => { const j = (r() - 0.5) * 0.5 * u; i ? g.lineTo(x + j, y + j + k * 0.7 * u) : g.moveTo(x, y + k * 0.7 * u); }); g.stroke();
  }
  g.fillStyle = alpha(ink, Math.min(1, a * 1.5));
  for (let i = 2; i < pts.length - 2; i++) if (r() < 0.25 * (o.moss ?? 1)) { const [x, y] = pts[i]; for (let k = 0; k < 3; k++) disc(g, x + (r() - 0.5) * 3 * u, y + r() * 2.5 * u, (0.35 + r() * 0.6) * u); }
  // tiny trees on the ridges: a stem and a few dabs
  if (o.trees) for (let i = 0; i < o.trees; i++) {
    const [x, y] = pts[2 + Math.floor(r() * (pts.length - 4))], th = (2.5 + r() * 3) * u;
    if (y < top + Hh * 0.18) continue;
    g.strokeStyle = alpha(ink, a * 1.2); g.lineWidth = 0.35 * u; seg(g, x, y, x, y - th);
    for (let k = 0; k < 5; k++) { g.fillStyle = alpha(ink, a * (0.8 + r() * 0.6)); oval(g, x + (r() - 0.5) * 1.6 * u, y - th * (0.3 + k * 0.15), 0.9 * u, 0.45 * u, (r() - 0.5) * 0.6); g.fill(); }
  }
  g.lineCap = "butt";
}

// ===================================================================================== 3. UKIYO-E
// seigaiha: overlapping rows of concentric scale-waves, two flat colours and a keyline
function pB_seigaiha(g, x0, y0, x1, y1, R, cA, cB, line, u) {
  g.strokeStyle = line; g.lineWidth = 0.45 * u;
  for (let j = 0, y = y0; y <= y1 + R; j++, y += R * 0.5) for (let k = 0; k < 4; k++) {
    const rr = R * (1 - k * 0.23); g.beginPath();
    for (let x = x0 - R + (j % 2) * R; x <= x1 + R; x += R * 2) { g.moveTo(x - rr, y); g.arc(x, y, rr, Math.PI, TAU); g.closePath(); }
    g.fillStyle = k % 2 ? cB : cA; g.fill(); g.stroke();
  }
}
// one band of woodblock waves: pointed crests with curling claw foam, striations inside, optional scale pattern
function pB_waveBand(g, W, H, yT, A, wl, ph, cTop, cBot, foam, line, r, u, o = {}) {
  const pts = [], step = 1.5 * u;
  for (let x = -step; x <= W + step; x += step) pts.push([x, yT + A * Math.pow(Math.abs(Math.sin(Math.PI * x / wl + ph)), 0.75)]);
  const band = new Path2D(); pts.forEach(([x, y], i) => (i ? band.lineTo(x, y) : band.moveTo(x, y))); band.lineTo(W + step, H); band.lineTo(-step, H); band.closePath();
  const gr = g.createLinearGradient(0, yT, 0, yT + (o.depth || A * 3)); gr.addColorStop(0, cTop); gr.addColorStop(1, cBot);
  g.fillStyle = gr; g.fill(band);
  g.save(); g.clip(band);
  if (o.scales) pB_seigaiha(g, 0, yT + A * 1.2, W, H, o.scales, alpha(cBot, 1), alpha(mix(cBot, cTop, 0.5), 1), alpha(line, 0.6), u);
  // striations parallel to the crest
  for (let k = 1; k <= (o.lines ?? 5); k++) {
    g.strokeStyle = alpha(k % 2 ? foam : line, 0.55 - k * 0.07); g.lineWidth = (k % 2 ? 0.7 : 0.45) * u;
    g.beginPath(); pts.forEach(([x, y], i) => { const yy = y + k * 2.3 * u + Math.sin(x * 0.05 + k) * 0.6 * u; i ? g.lineTo(x, yy) : g.moveTo(x, yy); }); g.stroke();
  }
  g.restore();
  g.strokeStyle = line; g.lineWidth = 0.9 * u; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  // claw foam on each crest, curling to the right
  if (o.claws !== false) for (let k = -1; k < W / wl + 1; k++) {
    const cx = (k - ph / Math.PI) * wl, cy = yT, R = A * (o.claw || 0.55);
    if (cx < -wl || cx > W + wl) continue;
    g.fillStyle = foam; g.strokeStyle = line; g.lineWidth = 0.5 * u;
    g.beginPath(); g.moveTo(cx - R * 1.6, cy + R * 0.9); g.quadraticCurveTo(cx - R * 0.9, cy - R * 0.2, cx + R * 0.1, cy - R * 0.55); g.quadraticCurveTo(cx + R * 0.9, cy - R * 0.5, cx + R * 1.1, cy + R * 0.2); g.quadraticCurveTo(cx + R * 0.2, cy + R * 0.2, cx - R * 0.2, cy + R * 0.8); g.closePath(); g.fill(); g.stroke();
    for (let f = 0; f < 7; f++) {
      const a = -2.9 + f * 0.5, fx = cx + Math.cos(a) * R * 1.05, fy = cy + R * 0.1 + Math.sin(a) * R * 0.85, fr = R * (0.26 + 0.06 * Math.sin(f * 2.3));
      g.beginPath(); g.arc(fx, fy, fr, a - 0.4, a + Math.PI * 1.25); g.quadraticCurveTo(fx - Math.cos(a) * fr * 0.4, fy - Math.sin(a) * fr * 0.4, fx + Math.cos(a - 0.4) * fr, fy + Math.sin(a - 0.4) * fr); g.closePath();
      g.fillStyle = foam; g.fill(); g.strokeStyle = line; g.lineWidth = 0.5 * u; g.stroke();
      g.fillStyle = alpha(line, 0.8); disc(g, fx + Math.cos(a + 2.2) * fr * 0.35, fy + Math.sin(a + 2.2) * fr * 0.35, fr * 0.18);
    }
    g.fillStyle = foam; for (let d = 0; d < 7; d++) { const a = -2.4 + r() * 2.2, dd = R * (1.2 + r() * 0.6); disc(g, cx + Math.cos(a) * dd, cy + Math.sin(a) * dd * 0.8, (0.35 + r() * 0.5) * u); }
  }
}
// a cherry blossom: five notched petals, keyline, a dark centre with stamens
function pB_blossom(g, x, y, R, col, line, rot, u) {
  g.save(); g.translate(x, y); g.rotate(rot);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU; g.save(); g.rotate(a);
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-R * 0.55, -R * 0.3, -R * 0.45, -R * 1.0, -R * 0.12, -R * 1.0); g.lineTo(0, -R * 0.85); g.lineTo(R * 0.12, -R * 1.0); g.bezierCurveTo(R * 0.45, -R * 1.0, R * 0.55, -R * 0.3, 0, 0);
    g.fillStyle = col; g.fill(); g.strokeStyle = line; g.lineWidth = 0.45 * u; g.stroke(); g.restore();
  }
  g.fillStyle = mix(col, "#a0103a", 0.55); disc(g, 0, 0, R * 0.28);
  g.strokeStyle = mix(col, "#7a0a2a", 0.7); g.lineWidth = 0.3 * u;
  for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; seg(g, 0, 0, Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.5); }
  g.restore();
}
// the Send Jet Ski from the side, bow to the right: hull, stripe, seat, lettering
function pB_jetski(g, x, y, L, hull, stripe, line, u) {
  g.save(); g.translate(x, y); g.lineJoin = "round";
  const P = new Path2D();
  P.moveTo(-L * 0.5, -L * 0.1); P.lineTo(L * 0.18, -L * 0.12); P.quadraticCurveTo(L * 0.42, -L * 0.12, L * 0.52, -L * 0.03);
  P.quadraticCurveTo(L * 0.4, L * 0.1, L * 0.12, L * 0.12); P.lineTo(-L * 0.46, L * 0.09); P.quadraticCurveTo(-L * 0.52, L * 0.0, -L * 0.5, -L * 0.1); P.closePath();
  g.fillStyle = hull; g.fill(P);
  g.save(); g.clip(P);
  g.fillStyle = stripe; g.beginPath(); g.moveTo(-L * 0.6, L * 0.01); g.lineTo(L * 0.6, -L * 0.04); g.lineTo(L * 0.6, L * 0.02); g.lineTo(-L * 0.6, L * 0.05); g.fill();
  g.fillStyle = dark(hull, 0.35); g.fillRect(-L * 0.6, L * 0.075, L * 1.2, L * 0.06);
  g.restore();
  g.strokeStyle = line; g.lineWidth = 1 * u; g.stroke(P);
  // seat
  g.beginPath(); g.moveTo(-L * 0.36, -L * 0.105); g.quadraticCurveTo(-L * 0.25, -L * 0.17, -L * 0.04, -L * 0.115); g.closePath(); g.fillStyle = "#2a1d18"; g.fill(); g.stroke();
  // the hood and steering console at the bow
  g.beginPath(); g.moveTo(L * 0.04, -L * 0.118); g.quadraticCurveTo(L * 0.14, -L * 0.2, L * 0.3, -L * 0.13); g.quadraticCurveTo(L * 0.2, -L * 0.11, L * 0.04, -L * 0.118); g.closePath();
  g.fillStyle = dark(hull, 0.2); g.fill(); g.stroke();
  g.fillStyle = "rgba(255,255,255,0.6)"; g.beginPath(); g.moveTo(L * 0.1, -L * 0.14); g.quadraticCurveTo(L * 0.16, -L * 0.175, L * 0.22, -L * 0.15); g.lineTo(L * 0.2, -L * 0.145); g.quadraticCurveTo(L * 0.16, -L * 0.16, L * 0.11, -L * 0.135); g.fill();
  g.font = `900 ${L * 0.07}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = line; g.fillText("SEND", L * 0.02, -L * 0.055);
  g.restore();
}

// ===================================================================================== 4. CODEX
// hatching inside a clip, leaving a lit oval clear (unit space or pixels)
function pB_hatchIn(g, clipP, lx, ly, lr, ang, sp, lw, col, ext = 2) {
  g.save(); g.clip(clipP);
  if (lr > 0) { const m = new Path2D(); m.rect(lx - ext * 4, ly - ext * 4, ext * 8, ext * 8); m.ellipse(lx, ly, lr, lr * 1.15, 0, 0, TAU); g.clip(m, "evenodd"); }
  g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
  const ca = Math.cos(ang), sa = Math.sin(ang);
  for (let d = -ext; d <= ext; d += sp) { g.moveTo(lx - ca * ext * 2 - sa * d, ly - sa * ext * 2 + ca * d); g.lineTo(lx + ca * ext * 2 - sa * d, ly + sa * ext * 2 + ca * d); }
  g.stroke(); g.restore();
}
// one cursive word written right to left (invented mirror script); returns its width
function pB_word(g, x, y, n, px, r) {
  g.beginPath(); let cx = x; g.moveTo(cx, y);
  for (let i = 0; i < n; i++) {
    const t = r(), w = px * (0.42 + r() * 0.2), sl = px * 0.22;
    if (t < 0.3) { g.quadraticCurveTo(cx - w * 0.2 + sl, y - px * 0.55, cx - w * 0.5, y - px * 0.5); g.quadraticCurveTo(cx - w * 0.8, y - px * 0.45, cx - w, y); }
    else if (t < 0.5) { g.quadraticCurveTo(cx - w * 0.1, y - px * 0.5, cx - w * 0.5, y - px * 0.5); g.quadraticCurveTo(cx - w * 0.95, y - px * 0.5, cx - w * 0.6, y); g.quadraticCurveTo(cx - w * 0.8, y + px * 0.05, cx - w, y); }
    else if (t < 0.68) { g.quadraticCurveTo(cx - w * 0.1 + sl * 2, y - px * 1.1, cx - w * 0.4 + sl * 2.4, y - px * 1.15); g.quadraticCurveTo(cx - w * 0.6 + sl, y - px * 0.6, cx - w, y); }
    else if (t < 0.82) { g.quadraticCurveTo(cx - w * 0.3, y + px * 0.1, cx - w * 0.4 - sl, y + px * 0.65); g.quadraticCurveTo(cx - w * 0.6 - sl, y + px * 0.3, cx - w, y); }
    else { g.quadraticCurveTo(cx - w * 0.5, y - px * 0.35, cx - w, y); }
    cx -= w;
  }
  g.stroke();
  return x - cx;
}
// a block of cramped mirror-script notes, right-aligned at xr
function pB_script(g, xr, y, width, lines, lh, px, col, r, u) {
  g.strokeStyle = col; g.lineWidth = Math.max(0.5, px * 0.13); g.lineCap = "round"; g.lineJoin = "round";
  for (let l = 0; l < lines; l++) {
    let x = xr - (l === 0 ? 0 : r() * px), yy = y + l * lh;
    const end = xr - width * (l === lines - 1 ? 0.4 + r() * 0.4 : 0.92 + r() * 0.08);
    while (x > end + px * 2) { const n = 2 + Math.floor(r() * 5); const w = pB_word(g, x, yy, n, px, r); x -= w + px * (0.5 + r() * 0.4); }
  }
  g.lineCap = "butt";
}
// aged paper: tone, fibres, edge burn, stains and foxing
function pB_agedPaper(g, W, H, paper, r, u) {
  g.fillStyle = paper; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 18; i++) mist(g, r() * W, r() * H, (10 + r() * 30) * u, r() < 0.5 ? "#fff6dc" : "#8a6a3a", 0.08);
  g.strokeStyle = "rgba(110,80,40,0.07)"; g.lineWidth = 0.3 * u;
  for (let i = 0; i < 300; i++) { const x = r() * W, y = r() * H, a = r() * TAU, L = (1 + r() * 4) * u; seg(g, x, y, x + Math.cos(a) * L, y + Math.sin(a) * L); }
  const vg = g.createRadialGradient(W / 2, H / 2, W * 0.4, W / 2, H / 2, H * 0.55);
  vg.addColorStop(0, "rgba(90,55,20,0)"); vg.addColorStop(1, "rgba(90,55,20,0.4)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  const eg = g.createLinearGradient(0, 0, W, 0); eg.addColorStop(0, "rgba(90,55,20,0.3)"); eg.addColorStop(0.1, "rgba(90,55,20,0)"); eg.addColorStop(0.9, "rgba(90,55,20,0)"); eg.addColorStop(1, "rgba(90,55,20,0.3)");
  g.fillStyle = eg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 3; i++) { const x = W * (0.2 + r() * 0.6), y = H * (0.15 + r() * 0.7), R = (8 + r() * 10) * u; mist(g, x, y, R, "#8a5a24", 0.1); g.strokeStyle = "rgba(120,75,30,0.16)"; g.lineWidth = 0.8 * u; g.beginPath(); g.ellipse(x, y, R * 0.8, R * 0.75, r(), 0.3, TAU - 0.4); g.stroke(); }
  for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(${120 + r() * 40},${70 + r() * 30},30,${0.1 + r() * 0.25})`; disc(g, r() * W, r() * H, (0.2 + r() * 0.8) * u); }
}

// ===================================================================================== 5. BAROQUE
// points along a pill (the deck's own shape) inset by d, every step px: [x, y, tangent angle]
function pB_pillPts(W, H, d, step) {
  const R = W / 2 - d, cx = W / 2, yT = d + R, yB = H - d - R, out = [];
  const L1 = Math.PI * R, L2 = yB - yT, tot = 2 * L1 + 2 * L2;
  for (let s = 0; s < tot; s += step) {
    let x, y, a;
    if (s < L1) { const t = Math.PI + s / R; x = cx + Math.cos(t) * R; y = yT + Math.sin(t) * R; a = t + Math.PI / 2; }
    else if (s < L1 + L2) { x = W - d; y = yT + (s - L1); a = Math.PI / 2; }
    else if (s < 2 * L1 + L2) { const t = (s - L1 - L2) / R; x = cx + Math.cos(t) * R; y = yB + Math.sin(t) * R; a = t + Math.PI / 2; }
    else { x = d; y = yB - (s - 2 * L1 - L2); a = -Math.PI / 2; }
    out.push([x, y, a]);
  }
  return out;
}
function pB_pill(W, H, d) { const p = new Path2D(); p.roundRect(d, d, W - 2 * d, H - 2 * d, W / 2 - d); return p; }
// a billowing cloud: overlapping puffs lit from above, shadowed below
function pB_cloud(g, x, y, w, h, lit, shade, r) {
  for (let i = 0; i < 16; i++) {
    const px = x + (r() - 0.5) * w, py = y + (r() - 0.5) * h * 0.6, R = h * (0.28 + r() * 0.3);
    const gr = g.createRadialGradient(px - R * 0.3, py - R * 0.45, R * 0.1, px, py + R * 0.1, R);
    gr.addColorStop(0, lit); gr.addColorStop(0.55, mix(lit, shade, 0.35)); gr.addColorStop(0.85, alpha(mix(lit, shade, 0.75), 0.6)); gr.addColorStop(1, alpha(mix(lit, shade, 0.8), 0));
    g.fillStyle = gr; disc(g, px, py, R);
  }
}
// a feathered wing: three rows of long feathers fanned out (side -1 left, 1 right)
function pB_wing(g, x, y, s, side, u) {
  g.save(); g.translate(x, y); g.scale(side, 1);
  const rows = [[8, 1.0, -1.55, -0.3, 0.13], [7, 0.68, -1.4, -0.35, 0.15], [6, 0.4, -1.3, -0.45, 0.17]];
  for (const [n, k, a0, a1, wd] of rows) {
    const L = s * k, w = L * wd;
    for (let i = n - 1; i >= 0; i--) {
      const a = a0 + (i / (n - 1)) * (a1 - a0), Li = L * (0.8 + 0.2 * Math.sin((i / (n - 1)) * Math.PI));
      g.save(); g.rotate(a);
      const f = new Path2D(); f.moveTo(0, 0); f.bezierCurveTo(Li * 0.3, -w, Li * 0.8, -w * 0.8, Li, 0); f.bezierCurveTo(Li * 0.8, w * 0.45, Li * 0.3, w * 0.75, 0, 0); f.closePath();
      const gr = g.createLinearGradient(0, 0, Li, 0); gr.addColorStop(0, "#b89670"); gr.addColorStop(0.35, "#f2e2c4"); gr.addColorStop(1, "#fffaf0");
      g.fillStyle = gr; g.fill(f); g.strokeStyle = "rgba(100,64,30,0.5)"; g.lineWidth = 0.3 * u; g.stroke(f);
      g.strokeStyle = "rgba(120,80,40,0.35)"; seg(g, Li * 0.05, 0, Li * 0.85, -w * 0.1);
      g.restore();
    }
  }
  g.restore();
}
// velvet: a fold gradient across a span, many alternating darks and lights
function pB_velvet(g, x0, x1, y0, y1, col, n, horiz) {
  const gr = horiz ? g.createLinearGradient(x0, 0, x1, 0) : g.createLinearGradient(0, y0, 0, y1);
  for (let i = 0; i <= n * 2; i++) { const t = i / (n * 2), k = i % 2 ? 0.25 + 0.1 * Math.sin(i * 1.7) : 0; gr.addColorStop(t, i % 2 ? light(col, 0.22 + 0.08 * Math.sin(i)) : dark(col, 0.55 + 0.15 * Math.sin(i * 2.1) + k)); }
  return gr;
}
// one carved acanthus leaf with a curl, in local frame (x along the moulding), lit gold over a dark undercut
function pB_acanthus(g, k, hi, mid, dk) {
  const leaf = new Path2D();
  leaf.moveTo(-k, 0); leaf.bezierCurveTo(-k * 0.7, -k * 0.55, -k * 0.35, -k * 0.2, -k * 0.2, -k * 0.5); leaf.bezierCurveTo(-k * 0.05, -k * 0.15, k * 0.2, -k * 0.6, k * 0.35, -k * 0.35);
  leaf.bezierCurveTo(k * 0.5, -k * 0.1, k * 0.75, -k * 0.5, k * 0.85, -k * 0.15); leaf.quadraticCurveTo(k * 0.5, k * 0.35, -k, 0); leaf.closePath();
  const curl = new Path2D(); curl.arc(k * 0.82, k * 0.05, k * 0.28, Math.PI, Math.PI * 2.7); curl.arc(k * 0.82, k * 0.05, k * 0.12, Math.PI * 2.7, Math.PI * 1.2, true);
  g.save(); g.translate(k * 0.07, k * 0.1); g.fillStyle = dk; g.fill(leaf); g.strokeStyle = dk; g.lineWidth = k * 0.16; g.stroke(curl); g.restore();
  g.fillStyle = mid; g.fill(leaf); g.strokeStyle = mid; g.lineWidth = k * 0.13; g.stroke(curl);
  g.strokeStyle = hi; g.lineWidth = k * 0.06; g.beginPath(); g.moveTo(-k * 0.85, -k * 0.05); g.quadraticCurveTo(0, -k * 0.3, k * 0.7, -k * 0.2); g.stroke();
}

// ===================================================================================== 6. IMPRESSIONISM
// points and outward normals along Sendy's drop outline (unit space)
function pB_dropOutline(n) {
  const C = [[[0, -0.5], [0.1, -0.42], [0.33, -0.26], [0.33, 0.04]], [[0.33, 0.04], [0.33, 0.33], [0.19, 0.5], [0, 0.5]], [[0, 0.5], [-0.19, 0.5], [-0.33, 0.33], [-0.33, 0.04]], [[-0.33, 0.04], [-0.33, -0.26], [-0.1, -0.42], [0, -0.5]]];
  const out = [];
  for (const [p0, p1, p2, p3] of C) for (let i = 0; i < n; i++) {
    const t = i / n, mt = 1 - t, b = (k) => mt * mt * mt * p0[k] + 3 * mt * mt * t * p1[k] + 3 * mt * t * t * p2[k] + t * t * t * p3[k];
    const d = (k) => 3 * mt * mt * (p1[k] - p0[k]) + 6 * mt * t * (p2[k] - p1[k]) + 3 * t * t * (p3[k] - p2[k]);
    const dx = d(0), dy = d(1), L = Math.hypot(dx, dy) || 1;
    out.push([b(0), b(1), dy / L, -dx / L]);
  }
  return out;
}
// one brush dab: a short rounded stroke
function pB_dab(g, x, y, len, w, a, col) {
  const ca = Math.cos(a), sa = Math.sin(a), l = len / 2, h = w / 2;
  g.fillStyle = col; g.beginPath();
  g.moveTo(x - l * ca - h * 0.2 * sa, y - l * sa + h * 0.2 * ca);
  g.lineTo(x + (h - l) * ca + h * sa, y + (h - l) * sa - h * ca);
  g.lineTo(x + (l - h * 0.6) * ca + h * 0.85 * sa, y + (l - h * 0.6) * sa - h * 0.85 * ca);
  g.lineTo(x + l * ca, y + l * sa);
  g.lineTo(x + (l - h * 0.8) * ca - h * sa, y + (l - h * 0.8) * sa + h * ca);
  g.lineTo(x + (h * 0.6 - l) * ca - h * 0.9 * sa, y + (h * 0.6 - l) * sa + h * 0.9 * ca);
  g.fill();
}

const PART_B = [
  // -------------------------------------------------------------------------------- Gothic stained glass
  {
    id: "stainedGlass", name: "Rose Window",
    draw(g, W, H, c, r) {
      const u = W / 120, ex = H / W - 3.5;
      const stone = mix(c.base, "#8c8273", isLight(c.base) ? 0.25 : 0.42);
      pB_stone(g, W, H, stone, r, u);
      const ruby = "#c8102e", gold = "#f4b72c", cob = mix(dark(c.ink2, 0.22), "#1a2a9c", 0.18), emer = mix(c.ink, "#10804a", 0.4);
      const pal = [mix(c.ink, "#ffffff", 0.05), c.ink2, ruby, gold, cob, emer];
      // light spilling from the glass onto the stone
      g.save(); g.globalCompositeOperation = "lighter";
      mist(g, W / 2, W * 0.56, W * 0.6, c.ink2, 0.14); mist(g, W / 2, H * 0.5, W * 0.8, c.ink, 0.1);
      g.restore();
      pB_rose(g, W / 2, W * 0.56, W * 0.38, pal, stone, r, u);
      // the lancet
      const lx = W * 0.1, lw = W * 0.8, la = W * 1.04, lb = H - W * 0.3, bw = W * 0.07;
      const outer = pB_lancet(lx, la, lw, lb, 0), inner = pB_lancet(lx, la, lw, lb, bw);
      g.save(); g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 5 * u; g.translate(0.8 * u, 1.2 * u); g.stroke(outer); g.restore();
      g.save(); g.strokeStyle = light(stone, 0.35); g.lineWidth = 1.2 * u; g.translate(-0.8 * u, -0.8 * u); g.stroke(outer); g.restore();
      // border band of ruby glass with diamonds
      pB_glass(g, outer, [lx, la, lw, lb - la], mix(ruby, c.ink2, 0.15), r);
      const dpts = pB_lancetPts(lx, la, lw, lb, bw / 2, bw * 1.15), dps = [];
      dpts.forEach(([x, y, a], i) => {
        const k = bw * 0.42, ca = Math.cos(a), sa = Math.sin(a);
        const pts = [[x + ca * k, y + sa * k], [x - sa * k * 0.75, y + ca * k * 0.75], [x - ca * k, y - sa * k], [x + sa * k * 0.75, y - ca * k * 0.75]];
        const p = pB_pp(pts); pB_glass(g, p, pB_bb(pts), [gold, pal[0], c.ink2, gold, emer][i % 5], r); dps.push(p);
      });
      // the field: irregular quarries of deep glass
      g.save(); g.clip(inner);
      const cols = 5, cw = lw / cols, ch = 16 * u, rows = Math.ceil((lb - la) / ch) + 1, GP = [];
      for (let j = 0; j <= rows; j++) { GP.push([]); for (let i = 0; i <= cols; i++) GP[j].push([lx + i * cw + (i && i < cols ? (r() - 0.5) * cw * 0.5 : 0), la + j * ch + (r() - 0.5) * ch * 0.5]); }
      const field = [];
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const pts = [GP[j][i], GP[j][i + 1], GP[j + 1][i + 1], GP[j + 1][i]], t = r();
        const col = t < 0.5 ? mix(cob, "#000010", r() * 0.22) : t < 0.74 ? mix(c.ink2, cob, 0.35 + r() * 0.4) : t < 0.88 ? mix(ruby, "#000000", r() * 0.3) : t < 0.95 ? emer : gold;
        const p = pB_pp(pts); pB_glass(g, p, pB_bb(pts), col, r); field.push(p);
      }
      for (const p of field) pB_lead(g, p, 1.7 * u);
      // Sendy, his halo of glass rays behind him
      const s = W * (0.62 + ex * 0.16), cy = la + W * 0.25 + s * 0.5, hy = cy - s * 0.02, hr = s * 0.62;
      const halo = [];
      for (let i = 0; i < 16; i++) {
        const a0 = (i / 16) * TAU, a1 = ((i + 1) / 16) * TAU, pts = [[W / 2, hy], [W / 2 + Math.cos(a0) * hr, hy + Math.sin(a0) * hr], [W / 2 + Math.cos(a1) * hr, hy + Math.sin(a1) * hr]];
        const p = pB_pp(pts); pB_glass(g, p, pB_bb(pts), i % 2 ? mix(gold, "#fff2b0", 0.4) : mix(c.ink2, "#ffffff", 0.35), r); halo.push(p);
      }
      for (let i = 0; i < 24; i++) {
        const a0 = (i / 24) * TAU, a1 = ((i + 1) / 24) * TAU, p = new Path2D();
        p.arc(W / 2, hy, hr * 1.14, a0, a1); p.arc(W / 2, hy, hr, a1, a0, true); p.closePath();
        pB_glass(g, p, [W / 2 - hr, hy - hr, hr * 2, hr * 2], i % 2 ? ruby : gold, r); halo.push(p);
      }
      for (const p of halo) pB_lead(g, p, 1.6 * u);
      pB_glassSendy(g, W / 2, cy, s, r, u, "happy");
      // banner with SEND IT
      const by = cy + s * 1.08, bwid = lw * 0.78;
      const ban = new Path2D();
      ban.moveTo(W / 2 - bwid / 2, by - 5 * u); ban.quadraticCurveTo(W / 2, by - 9 * u, W / 2 + bwid / 2, by - 5 * u);
      ban.lineTo(W / 2 + bwid / 2, by + 6 * u); ban.quadraticCurveTo(W / 2, by + 2 * u, W / 2 - bwid / 2, by + 6 * u); ban.closePath();
      const tails = [];
      for (const sg of [-1, 1]) { const pts = [[W / 2 + sg * bwid / 2, by - 4 * u], [W / 2 + sg * (bwid / 2 + 8 * u), by - 1 * u], [W / 2 + sg * (bwid / 2 + 4 * u), by + 3 * u], [W / 2 + sg * (bwid / 2 + 8 * u), by + 8 * u], [W / 2 + sg * bwid / 2, by + 6 * u]]; const p = pB_pp(pts); pB_glass(g, p, pB_bb(pts), mix(gold, "#a06a10", 0.3), r); tails.push(p); }
      pB_glass(g, ban, [W / 2 - bwid / 2, by - 9 * u, bwid, 15 * u], "#f6ecc8", r);
      g.save(); g.font = `bold ${7.5 * u}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#2a1608";
      g.translate(W / 2, by - 1 * u); g.fillText("SEND  IT", 0, 0); g.restore();
      for (const p of [ban, ...tails]) pB_lead(g, p, 1.6 * u);
      // the lower medallion: a skateboard in glass
      const mTop = by + 10 * u, mBot = lb - bw - 2 * u, mR = Math.min(W * 0.21, (mBot - mTop) / 2), mY = (mTop + mBot) / 2;
      if (mR > 8 * u) {
        const mp = new Path2D(); mp.arc(W / 2, mY, mR, 0, TAU);
        const mr = new Path2D(); mr.arc(W / 2, mY, mR, 0, TAU); mr.arc(W / 2, mY, mR * 0.82, 0, TAU, true);
        pB_glass(g, mp, [W / 2 - mR, mY - mR, mR * 2, mR * 2], mix(c.ink2, "#ffffff", 0.25), r);
        pB_glass(g, mr, [W / 2 - mR, mY - mR, mR * 2, mR * 2], ruby, r, "evenodd");
        const L = mR * 1.3, dk = new Path2D(); dk.roundRect(W / 2 - L / 2, mY - L * 0.12, L, L * 0.24, L * 0.12);
        pB_glass(g, dk, [W / 2 - L / 2, mY - L * 0.12, L, L * 0.24], pal[0], r);
        const wh = [];
        for (const sx of [-0.3, 0.3]) for (const sy of [-0.17, 0.17]) { const p = new Path2D(); p.arc(W / 2 + sx * L, mY + sy * L * 1.05, L * 0.065, 0, TAU); pB_glass(g, p, [W / 2 + sx * L - 4 * u, mY + sy * L - 4 * u, 8 * u, 8 * u], gold, r); wh.push(p); }
        for (const p of [mp, dk, ...wh]) pB_lead(g, p, 1.6 * u);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, p = new Path2D(); p.moveTo(W / 2 + Math.cos(a) * mR * 0.82, mY + Math.sin(a) * mR * 0.82); p.lineTo(W / 2 + Math.cos(a) * mR, mY + Math.sin(a) * mR); pB_lead(g, p, 1.3 * u); }
        pB_lead(g, mr, 1.6 * u);
      }
      // iron saddle bars across the light, clear of his face
      const bars = [cy - s * 0.34, cy + s * 0.56, mTop - 1 * u];
      for (const yb of bars) { g.fillStyle = "#0e0c0a"; g.fillRect(lx, yb - 0.9 * u, lw, 1.8 * u); g.fillStyle = "rgba(160,150,135,0.35)"; g.fillRect(lx, yb - 0.9 * u, lw, 0.5 * u); }
      g.restore();
      for (const p of dps) pB_lead(g, p, 1.4 * u, false);
      pB_lead(g, inner, 2.2 * u); pB_lead(g, outer, 2.6 * u);
      // the sill and a carved quatrefoil band below
      g.fillStyle = dark(stone, 0.25); g.fillRect(lx - 2 * u, lb, lw + 4 * u, 3 * u); g.fillStyle = light(stone, 0.25); g.fillRect(lx - 2 * u, lb, lw + 4 * u, 0.8 * u);
      // a soft cast of coloured light and age over the whole
      g.save(); g.globalCompositeOperation = "lighter"; mist(g, W / 2, cy, s * 0.7, "#fff3c0", 0.08); g.restore();
    },
  },
  // -------------------------------------------------------------------------------- Chinese ink-wash landscape
  {
    id: "inkWash", name: "Misty Summit",
    draw(g, W, H, c, r) {
      const u = W / 120, ink = "#1c1a17";
      // the silk mount in the deck's colour, with a woven brocade of little cloud scrolls
      g.fillStyle = c.base; g.fillRect(0, 0, W, H);
      const lt = isLight(c.base), bro = lt ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)";
      g.strokeStyle = bro; g.lineWidth = 0.5 * u;
      for (let y = 4 * u, j = 0; y < H; y += 7 * u, j++) for (let x = (j % 2) * 5 * u; x < W; x += 10 * u) { g.beginPath(); g.arc(x, y, 1.8 * u, Math.PI, TAU); g.arc(x + 1.8 * u, y, 1.8 * u, Math.PI, 0, true); g.stroke(); }
      const px0 = W * 0.1, px1 = W * 0.9, py0 = W * 0.62, py1 = H - W * 0.5, pw = px1 - px0, ph = py1 - py0;
      // the two hanging ribbons on the heaven panel
      for (const fx of [0.36, 0.64]) { g.fillStyle = mix(c.base, lt ? "#000000" : "#ffffff", 0.14); g.fillRect(W * fx - 2.5 * u, 0, 5 * u, py0 - 4 * u); g.fillStyle = mix(c.base, "#000000", 0.3); g.fillRect(W * fx - 2.5 * u, py0 - 7 * u, 5 * u, 1 * u); }
      // thin gold bands round the painting
      g.fillStyle = mix("#c9a45a", c.base, 0.2); g.fillRect(px0 - 3 * u, py0 - 3 * u, pw + 6 * u, ph + 6 * u);
      g.fillStyle = mix(c.base, "#000000", 0.3); g.fillRect(px0 - 1.6 * u, py0 - 1.6 * u, pw + 3.2 * u, ph + 3.2 * u);
      // the paper
      const paper = mix("#efe5cc", c.base, 0.07);
      g.save(); g.beginPath(); g.rect(px0, py0, pw, ph); g.clip();
      const pg = g.createLinearGradient(0, py0, 0, py1); pg.addColorStop(0, light(paper, 0.18)); pg.addColorStop(1, mix(paper, "#c8b48a", 0.22));
      g.fillStyle = pg; g.fillRect(px0, py0, pw, ph);
      g.strokeStyle = "rgba(120,96,60,0.07)"; g.lineWidth = 0.3 * u;
      for (let i = 0; i < 260; i++) { const x = px0 + r() * pw, y = py0 + r() * ph, a = r() * TAU, L = (1 + r() * 4) * u; seg(g, x, y, x + Math.cos(a) * L, y + Math.sin(a) * L); }
      const X = (t) => px0 + pw * t, Y = (t) => py0 + ph * t;
      const tint = mix(c.ink2, "#5f8f8a", 0.5);
      // far ranges, pale, half lost in the sky
      pB_inkMass(g, pB_peak(X(0.86), pw * 0.26, Y(0.2), Y(0.42), r, { p: 1.6, q: 0.7 }), Y(0.42), ink, 0.14, r, u, { tex: 0.3, tint, scale: 0.6, moss: 0.3 });
      pB_inkMass(g, pB_peak(X(0.08), pw * 0.22, Y(0.26), Y(0.44), r, { p: 1.6, q: 0.7 }), Y(0.44), ink, 0.13, r, u, { tex: 0.3, tint, scale: 0.6, moss: 0.3 });
      // Send Summit: a tall snowy column with its shoulders
      pB_inkMass(g, pB_peak(X(0.62), pw * 0.18, Y(0.17), Y(0.5), r, { p: 2.2, q: 0.45 }), Y(0.5), ink, 0.4, r, u, { tex: 0.8, tint, trees: 3, paperFill: alpha(paper, 0.6) });
      pB_inkMass(g, pB_peak(X(0.44), pw * 0.2, Y(0.05), Y(0.52), r, { p: 2.4, q: 0.4, skew: 0.15 }), Y(0.52), ink, 0.62, r, u, { tex: 1.4, tint, snow: ph * 0.06, paper, paperFill: alpha(paper, 0.85) });
      pB_inkMass(g, pB_peak(X(0.25), pw * 0.15, Y(0.24), Y(0.52), r, { p: 2, q: 0.5 }), Y(0.52), ink, 0.5, r, u, { tex: 1, tint, trees: 4, paperFill: alpha(paper, 0.7) });
      // a pavilion tucked on the shoulder
      const pvx = X(0.27), pvy = Y(0.245);
      g.fillStyle = alpha(ink, 0.85); g.beginPath(); g.moveTo(pvx - 5 * u, pvy); g.quadraticCurveTo(pvx, pvy - 1.5 * u, pvx + 5 * u, pvy); g.lineTo(pvx + 3 * u, pvy - 2 * u); g.lineTo(pvx - 3 * u, pvy - 2 * u); g.closePath(); g.fill();
      g.fillRect(pvx - 3 * u, pvy, 0.5 * u, 2.6 * u); g.fillRect(pvx + 2.5 * u, pvy, 0.5 * u, 2.6 * u);
      pB_mistBand(g, W, Y(0.5), ph * 0.06, paper);
      // middle cliffs, and the waterfall dropping between them
      const wfX = X(0.7);
      pB_inkMass(g, pB_peak(X(0.86), pw * 0.17, Y(0.42), Y(0.68), r, { p: 3, q: 0.4 }), Y(0.68), ink, 0.7, r, u, { tex: 1.3, tint, trees: 5, paperFill: paper });
      pB_inkMass(g, pB_peak(X(0.5), pw * 0.18, Y(0.47), Y(0.68), r, { p: 3, q: 0.4 }), Y(0.68), ink, 0.62, r, u, { tex: 1.1, tint, trees: 4, paperFill: paper });
      g.fillStyle = alpha(paper, 0.97); g.beginPath(); g.moveTo(wfX - 2.6 * u, Y(0.44)); g.lineTo(wfX + 2.4 * u, Y(0.44)); g.lineTo(wfX + 3.6 * u, Y(0.64)); g.lineTo(wfX - 3.8 * u, Y(0.64)); g.fill();
      g.strokeStyle = alpha(ink, 0.3); g.lineWidth = 0.3 * u;
      for (let i = 0; i < 8; i++) { const x = wfX - 2.2 * u + i * 0.6 * u; seg(g, x, Y(0.45) + r() * 3 * u, x + (i - 4) * 0.12 * u, Y(0.63) - r() * 5 * u); }
      g.strokeStyle = alpha(ink, 0.75); g.lineWidth = 0.6 * u; seg(g, wfX - 2.8 * u, Y(0.44), wfX - 3.9 * u, Y(0.6)); seg(g, wfX + 2.6 * u, Y(0.44), wfX + 3.7 * u, Y(0.6));
      pB_mistBand(g, W, Y(0.67), ph * 0.05, paper);
      // foreground: the pine's boulder on the left and Sendy's ledge on the right
      const ledgeY = Y(0.8), sx = X(0.64);
      pB_inkMass(g, pB_peak(X(0.13), pw * 0.24, Y(0.66), Y(0.95), r, { p: 2.5, q: 0.35, lump: 0.1 }), Y(0.97), ink, 0.85, r, u, { tex: 1.6, paperFill: paper, blooms: 9 });
      pB_inkMass(g, pB_peak(X(0.68), pw * 0.33, ledgeY, Y(0.96), r, { p: 5, q: 0.25, lump: 0.02 }), Y(0.98), ink, 0.8, r, u, { tex: 1.5, paperFill: paper, blooms: 9 });
      // axe-cut strokes on the rock faces
      g.strokeStyle = alpha(ink, 0.5); g.lineCap = "round";
      for (let i = 0; i < 26; i++) { const x = r() < 0.5 ? X(0.02 + r() * 0.25) : X(0.42 + r() * 0.5), y = Y(0.84 + r() * 0.1); g.lineWidth = (0.6 + r() * 1.2) * u; seg(g, x, y, x - (2 + r() * 3) * u, y + (2 + r() * 4) * u); }
      g.lineCap = "butt";
      pB_pine(g, X(0.1), Y(0.7), ph * 0.27, 0.95, ink, tint, r, u);
      // Sendy on the ledge: a lime wash under quick ink line
      const s = W * 0.34, scy = ledgeY - s * 1.0;
      g.save(); g.globalAlpha = 0.62;
      sendy(g, sx, scy, s, { style: "flat", line: null, mood: "happy", arms: [0.6, 2.5], pal: { body: mix("#b4ee3a", paper, 0.2), fin: mix("#8acc30", paper, 0.3), limb: "#a8e040", hand: "#c4f060", ring: "#7a9a50", flame: "#ff9a40", flameHi: "#ffd060" } });
      g.restore();
      sendy(g, sx, scy, s, { style: "line", line: alpha(ink, 0.92), lw: 0.8 * u, mood: "happy", arms: [0.6, 2.5] });
      g.save(); g.translate(sx, scy); g.scale(s, s); g.clip(sendyParts({}).body);
      g.strokeStyle = alpha(ink, 0.2); g.lineWidth = 0.012; for (let i = 0; i < 9; i++) seg(g, 0.2 + i * 0.016, -0.2, 0.17 + i * 0.016, 0.5);
      g.restore();
      // water: bare paper, ripples, a tiny boat with a Sendling aboard
      g.strokeStyle = alpha(ink, 0.3); g.lineWidth = 0.4 * u;
      
      pB_mistBand(g, W, Y(0.985), ph * 0.06, paper);
      const bx = X(0.36), byy = Y(0.958);
      g.fillStyle = alpha(ink, 0.85); g.beginPath(); g.moveTo(bx - 7 * u, byy - 1 * u); g.quadraticCurveTo(bx, byy + 2.2 * u, bx + 7 * u, byy - 1.4 * u); g.quadraticCurveTo(bx, byy + 0.5 * u, bx - 7 * u, byy - 1 * u); g.fill();
      g.strokeStyle = alpha(ink, 0.8); g.lineWidth = 0.45 * u; seg(g, bx + 4 * u, byy - 0.8 * u, bx - 3 * u, byy - 9 * u);
      g.fillStyle = alpha(mix(c.ink, "#a0c060", 0.4), 0.6); disc(g, bx - 1 * u, byy - 2.1 * u, 1.7 * u);
      g.strokeStyle = alpha(ink, 0.9); g.lineWidth = 0.4 * u; ring(g, bx - 1 * u, byy - 2.1 * u, 1.7 * u); ring(g, bx - 2.1 * u, byy - 4 * u, 0.55 * u); ring(g, bx + 0.1 * u, byy - 4 * u, 0.55 * u);
      g.strokeStyle = alpha(ink, 0.3); g.lineWidth = 0.35 * u; for (let i = 0; i < 4; i++) seg(g, bx - (6 + i * 3) * u, byy + (0.8 + i * 0.6) * u, bx - (2 + i * 2) * u, byy + (0.8 + i * 0.6) * u);
      for (let i = 0; i < 9; i++) { const x = X(0.15 + r() * 0.75), y = Y(0.965 + r() * 0.03); seg(g, x, y, x + (3 + r() * 6) * u, y); }
      // a flight of birds
      g.strokeStyle = alpha(ink, 0.7); g.lineWidth = 0.45 * u;
      for (let i = 0; i < 5; i++) { const x = X(0.1 + i * 0.045), y = Y(0.12 + (i % 2) * 0.01 + i * 0.006); g.beginPath(); g.moveTo(x - 1.4 * u, y); g.quadraticCurveTo(x - 0.6 * u, y - 0.9 * u, x, y); g.quadraticCurveTo(x + 0.6 * u, y - 0.9 * u, x + 1.4 * u, y); g.stroke(); }
      // the poem: columns of invented brush glyphs and the seals
      const gs = pw * 0.075, gx = X(0.9);
      for (let i = 0; i < 6; i++) pB_glyph(g, gx, Y(0.03) + gs * 0.6 + i * gs * 1.1, gs, alpha(ink, 0.88), r);
      for (let i = 0; i < 4; i++) pB_glyph(g, gx - gs * 1.15, Y(0.03) + gs * 1.0 + i * gs * 1.1, gs * 0.8, alpha(ink, 0.8), r);
      const sealRed = mix("#c22a1e", c.ink, 0.12);
      pB_seal(g, gx, Y(0.03) + gs * 7.4, gs * 1.0, alpha(sealRed, 0.9), r);
      pB_seal(g, X(0.93), Y(0.955), gs * 0.85, alpha(sealRed, 0.82), r);
      // age: soft foxing
      for (let i = 0; i < 10; i++) mist(g, px0 + r() * pw, py0 + r() * ph, (3 + r() * 9) * u, "#9a7a40", 0.07);
      g.restore();
      // scroll rods at the ends
      for (const [yy, hh] of [[py0 - 8 * u, 2 * u], [py1 + 5 * u, 2.5 * u]]) { const rg = g.createLinearGradient(0, yy, 0, yy + hh); rg.addColorStop(0, "#6b4a26"); rg.addColorStop(0.5, "#b0844a"); rg.addColorStop(1, "#3e2812"); g.fillStyle = rg; g.fillRect(W * 0.05, yy, W * 0.9, hh); }
    },
  },
  // -------------------------------------------------------------------------------- Japanese woodblock print
  {
    id: "ukiyoe", name: "Wave Rider",
    draw(g, W, H, c, r) {
      const u = W / 120, line = "#2a1d18";
      const paper = "#f1e3c3", prus = mix("#1f4f8a", c.ink2, 0.22), deep = mix(prus, "#0c1a33", 0.45), pale = mix(prus, paper, 0.6);
      // the print's margin in the deck colour, then the paper
      g.fillStyle = c.base; g.fillRect(0, 0, W, H);
      const m = 4 * u; g.save(); g.beginPath(); g.roundRect(m, m, W - 2 * m, H - 2 * m, (W - 2 * m) / 2); g.clip();
      g.fillStyle = paper; g.fillRect(0, 0, W, H);
      const hy = H * 0.42;
      // bokashi sky: a band of colour at the top graded into the paper
      const skyC = mix(c.ink2, "#1f4f8a", 0.35), sky = g.createLinearGradient(0, 0, 0, hy); sky.addColorStop(0, skyC); sky.addColorStop(0.28, mix(skyC, paper, 0.5)); sky.addColorStop(0.55, paper); sky.addColorStop(1, mix(paper, "#f4c9a0", 0.6));
      g.fillStyle = sky; g.fillRect(0, 0, W, hy);
      // the sun, with mist bars drawn across it
      const sunR = W * 0.27, sunX = W * 0.6, sunY = W * 1.02, sunC = mix("#d6361f", c.ink, 0.28);
      const sg2 = g.createRadialGradient(sunX, sunY, sunR * 0.55, sunX, sunY, sunR); sg2.addColorStop(0, sunC); sg2.addColorStop(1, dark(sunC, 0.18));
      g.fillStyle = sg2; disc(g, sunX, sunY, sunR);
      const bar = (x, y, w, h, col) => { g.fillStyle = col; rrect(g, x, y, w, h, h / 2); g.fill(); };
      bar(W * 0.3, sunY + sunR * 0.15, W * 0.85, 4.5 * u, mix(paper, "#f3b7a0", 0.4));
      bar(W * -0.1, sunY + sunR * 0.55, W * 0.7, 3.5 * u, mix(paper, "#f3b7a0", 0.25));
      bar(W * 0.45, sunY - sunR * 0.55, W * 0.7, 3 * u, mix(paper, "#f3b7a0", 0.3));
      // birds
      g.strokeStyle = line; g.lineWidth = 0.6 * u;
      for (let i = 0; i < 4; i++) { const x = W * (0.25 + i * 0.07), y = W * (1.45 + (i % 2) * 0.05); g.beginPath(); g.moveTo(x - 2 * u, y - 0.5 * u); g.quadraticCurveTo(x - 0.8 * u, y - 1.4 * u, x, y); g.quadraticCurveTo(x + 0.8 * u, y - 1.4 * u, x + 2 * u, y - 0.5 * u); g.stroke(); }
      // the far sea and a low islet with three pines
      const sea = g.createLinearGradient(0, hy, 0, H); sea.addColorStop(0, pale); sea.addColorStop(0.3, prus); sea.addColorStop(1, deep);
      g.fillStyle = sea; g.fillRect(0, hy, W, H - hy);
      g.fillStyle = mix(prus, "#2a3a4a", 0.4); g.beginPath(); g.moveTo(W * 0.02, hy); g.quadraticCurveTo(W * 0.12, hy - 6 * u, W * 0.3, hy); g.fill();
      for (const tx of [0.1, 0.15, 0.2]) { g.fillStyle = "#26302a"; g.fillRect(W * tx - 0.3 * u, hy - 8 * u, 0.6 * u, 5 * u); oval(g, W * tx, hy - 8 * u, 2.2 * u, 1 * u); g.fill(); oval(g, W * tx, hy - 6.5 * u, 2.8 * u, 1 * u); g.fill(); }
      g.strokeStyle = alpha(paper, 0.55); g.lineWidth = 0.45 * u;
      for (let k = 0; k < 9; k++) { const y = hy + (k * k * 0.5 + 1.5) * u; g.beginPath(); for (let x = 0; x <= W; x += 3 * u) { const yy = y + Math.sin(x * 0.12 + k * 1.7) * 0.6 * u; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); }
      // a far wave band behind the rider
      pB_waveBand(g, W, H, H * 0.49, 5 * u, W * 0.3, 0.6, mix(prus, paper, 0.3), prus, paper, line, r, u, { lines: 3, claw: 0.8 });
      // Sendy on the Send Jet Ski, leaning into the ride; his flame blasts out past the stern
      const s = W * 0.5, sx = W * 0.4, sy = H * 0.5, L = W * 0.78, jx = W * 0.66, jy = sy + W * 0.335;
      g.strokeStyle = line; g.lineWidth = 1.8 * u; g.lineCap = "round";
      let grip = null;
      sendy(g, sx, sy, s, { style: "flat", line, lw: 1.1 * u, mood: "grin", lean: 0.5, arms: [0.6, 1.45], hands: (gg, side, hx, hy2) => { if (side > 0) grip = [hx, hy2]; } });
      // a white wake churned up by the flame behind the stern
      g.fillStyle = paper; g.strokeStyle = line; g.lineWidth = 0.5 * u;
      for (let i = 0; i < 30; i++) { const x = W * (0.02 + r() * 0.26), y = jy + (r() * 8 - 1) * u - (W * 0.28 - (x - W * 0.02)) * r() * 0.15; disc(g, x, y, (0.6 + r() * 1.3) * u); g.stroke(); }
      pB_jetski(g, jx, jy, L, mix(c.ink2, "#f4f4f4", 0.2), mix(c.ink, "#ffffff", 0.08), line, u);
      if (grip) { g.strokeStyle = line; g.lineWidth = 1.6 * u; seg(g, jx + L * 0.12, jy - L * 0.115, grip[0] + 2 * u, grip[1]); g.lineWidth = 1.2 * u; seg(g, grip[0] - 1 * u, grip[1] - 2 * u, grip[0] + 5 * u, grip[1] + 1.5 * u); g.fillStyle = "#2a1d18"; disc(g, grip[0] + 5 * u, grip[1] + 1.5 * u, 1.1 * u); }
      // front waves: bands with claws, the last full of scale-waves
      pB_waveBand(g, W, H, jy + L * 0.07, 6 * u, W * 0.36, 1.4, mix(prus, paper, 0.2), prus, paper, line, r, u, { lines: 4, claw: 0.8 });
      pB_waveBand(g, W, H, H * 0.68, 12 * u, W * 0.52, 0.3, mix(prus, paper, 0.12), deep, paper, line, r, u, { lines: 6, claw: 0.85, depth: 30 * u });
      // a long boat of Sendlings rowing hard over the swell
      g.save(); g.translate(W * 0.55, H * 0.75); g.rotate(-0.12);
      const bl = W * 0.66;
      for (let i = 0; i < 3; i++) { const ox = -bl * 0.26 + i * bl * 0.21; g.strokeStyle = line; g.lineWidth = 0.9 * u; seg(g, ox, -2 * u, ox - 9 * u, 8 * u); sendling(g, ox, -5.5 * u, 10 * u, [mix(c.ink, "#ffffff", 0.2), "#ff9ec0", mix(c.ink2, "#ffffff", 0.2)][i]); }
      g.beginPath(); g.moveTo(-bl * 0.5, -3 * u); g.quadraticCurveTo(-bl * 0.2, 1 * u, bl * 0.42, -1 * u); g.lineTo(bl * 0.5, -5 * u); g.quadraticCurveTo(bl * 0.4, 3 * u, 0, 3.5 * u); g.quadraticCurveTo(-bl * 0.4, 3 * u, -bl * 0.5, -3 * u); g.closePath();
      g.fillStyle = "#8a5a32"; g.fill(); g.strokeStyle = line; g.lineWidth = 0.8 * u; g.stroke();
      g.strokeStyle = alpha("#f1e3c3", 0.5); g.lineWidth = 0.4 * u; seg(g, -bl * 0.42, -1.2 * u, bl * 0.4, -0.2 * u);
      g.restore();
      pB_waveBand(g, W, H, H * 0.78, 14 * u, W * 0.66, 2.0, prus, deep, paper, line, r, u, { lines: 4, scales: 7 * u, claw: 0.8, depth: 30 * u });
      // the cherry branch reaching in from the right, in front of the sun
      const br = [[W * 1.04, W * 0.6], [W * 0.86, W * 0.76], [W * 0.74, W * 0.86], [W * 0.62, W * 1.1], [W * 0.48, W * 1.3]];
      g.strokeStyle = "#3a2418"; g.lineCap = "round";
      for (let i = 0; i < br.length - 1; i++) { g.lineWidth = (5.4 - i * 1.1) * u; seg(g, br[i][0], br[i][1], br[i + 1][0], br[i + 1][1]); }
      const twigs = [[1, -0.6, 14], [2, 0.5, 12], [3, -0.9, 10], [1, 0.9, 10], [2, -1.4, 9]];
      const tips = [];
      for (const [k, a, l] of twigs) { const [bx, by] = br[k], ex = bx + Math.cos(a + 2.3) * l * u, ey = by + Math.sin(a + 2.3) * l * u; g.lineWidth = 1.1 * u; seg(g, bx, by, ex, ey); tips.push([ex, ey]); }
      g.strokeStyle = alpha("#f6e9d2", 0.35); g.lineWidth = 0.5 * u; for (let i = 0; i < br.length - 1; i++) seg(g, br[i][0], br[i][1] - 0.8 * u, br[i + 1][0], br[i + 1][1] - 0.8 * u);
      const pink = mix("#f7c1cf", c.ink2, 0.12);
      const spots = [...br.slice(1), ...tips, [W * 0.8, W * 0.7], [W * 0.68, W * 0.98], [W * 0.56, W * 1.22]];
      for (const [bx, by] of spots) for (let k = 0; k < 4; k++) {
        const x = bx + (r() - 0.5) * 9 * u, y = by + (r() - 0.5) * 7 * u;
        if (r() < 0.25) { g.fillStyle = mix(pink, "#c0305a", 0.5); oval(g, x, y, 1 * u, 1.4 * u, r()); g.fill(); g.strokeStyle = line; g.lineWidth = 0.35 * u; g.stroke(); }
        else pB_blossom(g, x, y, (2.6 + r() * 1.6) * u, k % 2 ? pink : light(pink, 0.4), line, r() * TAU, u);
      }
      // the title cartouche with invented glyphs, and the seal
      const cx0 = W * 0.13, cy0 = W * 0.6, cw = W * 0.15, chh = W * 0.62;
      g.fillStyle = mix("#f4e2a0", c.ink, 0.12); g.fillRect(cx0, cy0, cw, chh);
      g.strokeStyle = deep; g.lineWidth = 1 * u; g.strokeRect(cx0, cy0, cw, chh); g.lineWidth = 0.4 * u; g.strokeRect(cx0 + 1.2 * u, cy0 + 1.2 * u, cw - 2.4 * u, chh - 2.4 * u);
      for (let i = 0; i < 5; i++) pB_glyph(g, cx0 + cw / 2, cy0 + cw * 0.55 + i * cw * 0.95, cw * 0.62, line, r);
      pB_seal(g, cx0 + cw / 2, cy0 + chh + cw * 0.6, cw * 0.7, mix("#c42a1a", c.ink, 0.15), r);
      for (let i = 0; i < 2; i++) pB_glyph(g, W * 0.86, H * 0.86 + i * 5 * u, 4.5 * u, alpha(line, 0.8), r);
      g.restore();
      // woodgrain and paper texture over the whole print
      g.strokeStyle = "rgba(90,60,30,0.06)"; g.lineWidth = 0.5 * u;
      for (let i = 0; i < 34; i++) { const x0 = r() * W, ph2 = r() * 6, amp = (0.6 + r() * 1.6) * u; g.beginPath(); for (let y = 0; y <= H; y += 14 * u) { const x = x0 + Math.sin(y * 0.01 + ph2) * amp * 3 + Math.sin(y * 0.05) * amp * 0.3; y ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
      for (let i = 0; i < 300; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,250,235,0.12)" : "rgba(60,40,20,0.08)"; disc(g, r() * W, r() * H, (0.2 + r() * 0.5) * u); }
      g.strokeStyle = dark(c.base, 0.3); g.lineWidth = 0.8 * u; g.beginPath(); g.roundRect(m, m, W - 2 * m, H - 2 * m, (W - 2 * m) / 2); g.stroke();
    },
  },
  // -------------------------------------------------------------------------------- Renaissance sketchbook page
  {
    id: "codex", name: "Codex Sendy",
    draw(g, W, H, c, r) {
      const u = W / 120, sep = "#3b2310", chalk = mix("#b0482a", c.ink, 0.35), paper = mix("#ead8b0", c.base, 0.14);
      pB_agedPaper(g, W, H, paper, r, u);
      const sepA = (a) => alpha(sep, a), chA = (a) => alpha(chalk, a);
      // --- the proportion study: circle, square, Sendy with two arm poses, measurements
      const pcx = W * 0.5, pcy = W * 0.86, S = W * 0.5, pR = W * 0.32;
      g.strokeStyle = chA(0.55); g.lineWidth = 0.4 * u; seg(g, pcx, pcy - pR * 1.15, pcx, pcy + pR * 1.1); seg(g, pcx - pR * 1.1, pcy, pcx + pR * 1.1, pcy);
      g.strokeStyle = sepA(0.9); g.lineWidth = 0.9 * u; ring(g, pcx, pcy - W * 0.01, pR); ring(g, pcx + 0.4 * u, pcy - W * 0.01 + 0.3 * u, pR);
      g.strokeRect(pcx - S / 2, pcy - S / 2 + W * 0.03, S, S);
      g.lineWidth = 0.35 * u;
      for (let i = 0; i <= 8; i++) { const t = i / 8; seg(g, pcx - S / 2 + S * t, pcy + S / 2 + W * 0.03, pcx - S / 2 + S * t, pcy + S / 2 + W * 0.03 + (i % 4 ? 1.5 : 3) * u); seg(g, pcx - S / 2, pcy - S / 2 + W * 0.03 + S * t, pcx - S / 2 - (i % 4 ? 1.5 : 3) * u, pcy - S / 2 + W * 0.03 + S * t); }
      const ps = W * 0.3;
      g.save(); g.globalAlpha = 0.6; sendy(g, pcx, pcy - ps * 0.15, ps, { style: "line", line: chalk, lw: 0.5 * u, arms: [2.5, 2.5], mood: "happy" }); g.restore();
      sendy(g, pcx, pcy - ps * 0.15, ps, { style: "line", line: sepA(0.95), lw: 0.8 * u, arms: [1.57, 1.57], mood: "happy" });
      g.strokeStyle = sepA(0.7); g.lineWidth = 0.35 * u;
      const ay = pcy + S / 2 + W * 0.03 + 6 * u; seg(g, pcx - S / 2, ay, pcx + S / 2, ay);
      for (const sg of [-1, 1]) { path(g, [[pcx + sg * S / 2, ay], [pcx + sg * (S / 2 - 2 * u), ay - 1 * u], [pcx + sg * (S / 2 - 2 * u), ay + 1 * u]]); g.fillStyle = sepA(0.7); g.fill(); }
      pB_script(g, pcx + W * 0.1, ay + 4 * u, W * 0.2, 1, 3 * u, 2.6 * u, sepA(0.85), r, u);
      // --- notes under the study
      pB_script(g, W * 0.9, H * 0.3, W * 0.74, 4, 4.8 * u, 3 * u, sepA(0.9), r, u);
      // --- the big front study, hatched
      const bs = W * (0.58 + (H / W - 3.5) * 0.1), bx = W * 0.42, by = H * 0.47;
      const P = sendyParts({ mood: "grin", arms: [0.7, 0.95] });
      g.save(); g.translate(bx, by); g.scale(bs, bs);
      // red chalk construction underdrawing
      g.strokeStyle = chA(0.5); g.lineWidth = 0.006;
      seg(g, 0, -0.62, 0, 1.08); seg(g, -0.45, -0.03, 0.45, -0.03); seg(g, -0.4, 0.145, 0.4, 0.145);
      ring(g, 0, 0.06, 0.38); oval(g, 0, 0.04, 0.33, 0.47); g.stroke();
      g.strokeStyle = chA(0.35); seg(g, -0.33, 0.5, 0.33, 0.5); seg(g, 0, -0.5, 0.36, 0.06); seg(g, 0, -0.5, -0.36, 0.06);
      // cast shadow on the ground, hatched
      const sh = new Path2D(); sh.ellipse(0.08, 1.12, 0.34, 0.06, 0, 0, TAU);
      pB_hatchIn(g, sh, 0, 0, 0, 0.5, 0.022, 0.004, sepA(0.55));
      // red chalk tone, rubbed in on the shadow side
      g.save(); g.clip(P.body); const tg = g.createRadialGradient(-0.14, -0.18, 0.05, 0, 0, 0.62); tg.addColorStop(0, chA(0)); tg.addColorStop(0.5, chA(0.12)); tg.addColorStop(1, chA(0.45)); g.fillStyle = tg; g.fillRect(-0.5, -0.6, 1, 1.2); g.restore();
      for (const p of [...P.fins, ...P.arms, ...P.hands.map((h) => h.path), P.flame]) { g.fillStyle = chA(0.2); g.fill(p); }
      // hatching: body shade, then cross-hatch in the deepest shade
      const fl = [...P.fins, ...P.arms, ...P.hands.map((h) => h.path), P.flame, ...P.rings];
      for (const p of fl) pB_hatchIn(g, p, -0.2, -0.1, 0.15, 0.95, 0.024, 0.004, sepA(0.55));
      pB_hatchIn(g, P.body, -0.12, -0.16, 0.36, 0.95, 0.02, 0.0048, sepA(0.7));
      pB_hatchIn(g, P.body, -0.16, -0.22, 0.5, -0.55, 0.024, 0.004, sepA(0.6));
      pB_hatchIn(g, P.body, -0.2, -0.28, 0.62, 0.2, 0.03, 0.0032, sepA(0.45));
      // keep the eyes and mouth clean, then hatch the mouth's dark
      for (const e of P.eyes) { g.fillStyle = paper; g.fill(e); }
      g.fillStyle = paper; g.fill(P.mouth);
      const mo = new Path2D(); mo.addPath(P.mouth); mo.addPath(P.tongue);
      g.save(); g.clip(P.mouth); pB_hatchIn(g, mo, 0, 0, 0, 0.9, 0.012, 0.004, sepA(0.85)); pB_hatchIn(g, mo, 0, 0, 0, -0.7, 0.014, 0.0035, sepA(0.7)); g.fillStyle = paper; g.fill(P.tongue); g.restore();
      g.restore();
      // the ink contour, gone over twice
      for (let k = 0; k < 2; k++) sendy(g, bx + (k ? 0.4 * u : 0), by + (k ? 0.3 * u : 0), bs, { style: "line", line: sepA(k ? 0.5 : 0.95), lw: (k ? 0.5 : 1.05) * u, mood: "grin", arms: [0.7, 0.95] });
      g.save(); g.translate(bx, by); g.scale(bs, bs); for (const gl of P.glints) { g.fillStyle = paper; g.fill(gl); }
      g.strokeStyle = sepA(0.6); g.lineWidth = 0.004; for (const ch of P.cheeks) { g.save(); g.clip(ch); for (let k = -3; k <= 3; k++) seg(g, -0.4, 0.085 + k * 0.01, 0.4, 0.075 + k * 0.01); g.restore(); }
      g.restore();
      // --- small studies down the right margin: an eye, a hand, a flame
      const rx = W * 0.83;
      const ey = H * 0.365, er = W * 0.09;
      g.save(); g.translate(rx, ey); g.scale(er / 0.118, er / 0.118); g.translate(-0.155, 0.03);
      const E = sendyParts({}); const eye = E.eyes[1], pup = E.pupils[1];
      g.strokeStyle = sepA(0.9); g.lineWidth = 0.006; g.stroke(eye); g.stroke(eye);
      pB_hatchIn(g, pup, 0, 0, 0, 0.8, 0.006, 0.0035, sepA(0.9)); pB_hatchIn(g, pup, 0, 0, 0, -0.7, 0.007, 0.003, sepA(0.8));
      g.fillStyle = paper; g.fill(E.glints[2]); g.stroke(pup);
      pB_hatchIn(g, eye, 0.13, -0.06, 0.09, 0.4, 0.012, 0.0025, sepA(0.35));
      g.strokeStyle = sepA(0.8); g.lineWidth = 0.008; g.stroke(E.brows[1]);
      g.restore();
      const hy = H * 0.52, hr = W * 0.06;
      g.strokeStyle = sepA(0.9); g.lineWidth = 0.8 * u; ring(g, rx, hy, hr);
      const hb = new Path2D(); hb.arc(rx, hy, hr, 0, TAU); pB_hatchIn(g, hb, rx - hr * 0.35, hy - hr * 0.35, hr * 0.55, 0.9, 1.1 * u, 0.3 * u, sepA(0.6), W * 0.3);
      const hs = new Path2D(); hs.ellipse(rx + hr * 0.3, hy + hr * 1.15, hr * 0.9, hr * 0.22, 0, 0, TAU); pB_hatchIn(g, hs, rx, hy + hr, 0, 0.3, 0.9 * u, 0.25 * u, sepA(0.5), W * 0.3);
      g.strokeStyle = chA(0.55); g.lineWidth = 0.3 * u; seg(g, rx - hr * 1.3, hy - hr * 1.3, rx + hr * 0.3, hy + hr * 0.3);
      const fy = H * 0.6;
      for (let k = 0; k < 3; k++) {
        const fx = rx - W * 0.075 + k * W * 0.075, fs = W * (0.42 - k * 0.08);
        g.save(); g.translate(fx, fy - fs * 0.62); g.scale(fs, fs);
        const F = sendyParts({}); g.strokeStyle = k === 1 ? chA(0.8) : sepA(0.9); g.lineWidth = 0.014; g.stroke(F.flame); g.stroke(F.flameHi); for (const rg of F.rings) g.stroke(rg);
        if (k !== 1) pB_hatchIn(g, F.flame, -0.04, 0.7, 0.05, 1.2, 0.02, 0.006, sepA(0.5));
        g.restore();
      }
      pB_script(g, W * 0.97, H * 0.67, W * 0.34, 3, 4 * u, 2.6 * u, sepA(0.85), r, u);
      // --- the flying machine: a rocket skateboard with bat-wing frames
      const mx = W * 0.5, my = H * 0.765, ML = W * 0.7;
      g.save(); g.translate(mx, my); g.rotate(-0.12);
      g.strokeStyle = sepA(0.92); g.lineWidth = 0.8 * u; g.lineCap = "round"; g.lineJoin = "round";
      // wings: radiating ribs with scalloped membrane, either side
      for (const sg of [-1, 1]) {
        const ox = sg * ML * 0.18, oy = -ML * 0.05, ribs = [];
        for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + sg * (0.35 + i * 0.28), L2 = ML * (0.42 - i * 0.04); ribs.push([ox + Math.cos(a) * L2, oy + Math.sin(a) * L2 * 0.8]); }
        for (const [x2, y2] of ribs) seg(g, ox, oy, x2, y2);
        g.beginPath(); g.moveTo(...ribs[0]); for (let i = 1; i < ribs.length; i++) { const [ax, ay] = ribs[i - 1], [bx2, by2] = ribs[i]; g.quadraticCurveTo((ax + bx2) / 2 * 0.86 + ox * 0.14, (ay + by2) / 2 * 0.86 + oy * 0.14, bx2, by2); } g.lineTo(ox, oy + ML * 0.03); g.stroke();
        const wp = new Path2D(); wp.moveTo(ox, oy); ribs.forEach((p) => wp.lineTo(...p)); wp.closePath();
        pB_hatchIn(g, wp, ox + sg * ML * 0.1, oy - ML * 0.25, ML * 0.12, sg * 0.5 + 1.2, 1.1 * u, 0.25 * u, sepA(0.4), W);
        g.strokeStyle = chA(0.6); g.lineWidth = 0.4 * u; ring(g, ox, oy, 2.5 * u); g.strokeStyle = sepA(0.92); g.lineWidth = 0.8 * u;
      }
      // the deck in perspective, trucks and wheels
      g.beginPath(); g.moveTo(-ML * 0.5, 0); g.quadraticCurveTo(-ML * 0.55, -ML * 0.06, -ML * 0.44, -ML * 0.06); g.lineTo(ML * 0.44, -ML * 0.06); g.quadraticCurveTo(ML * 0.55, -ML * 0.06, ML * 0.5, 0); g.quadraticCurveTo(ML * 0.45, ML * 0.03, ML * 0.4, ML * 0.03); g.lineTo(-ML * 0.4, ML * 0.03); g.quadraticCurveTo(-ML * 0.45, ML * 0.03, -ML * 0.5, 0); g.closePath(); g.stroke();
      g.fillStyle = paper; g.fill(); g.stroke();
      for (const sx2 of [-0.3, 0.3]) { seg(g, sx2 * ML, ML * 0.03, sx2 * ML, ML * 0.07); for (const dz of [-0.06, 0.06]) { ring(g, sx2 * ML + dz * ML, ML * 0.09, ML * 0.035); ring(g, sx2 * ML + dz * ML, ML * 0.09, ML * 0.012); } }
      // the rocket slung underneath, with a gear and a nozzle
      g.beginPath(); g.ellipse(0, ML * 0.16, ML * 0.26, ML * 0.045, 0, 0, TAU); g.fillStyle = paper; g.fill(); g.stroke();
      const rk = new Path2D(); rk.ellipse(0, ML * 0.16, ML * 0.26, ML * 0.045, 0, 0, TAU); pB_hatchIn(g, rk, -ML * 0.05, ML * 0.13, ML * 0.04, 0.2, 0.9 * u, 0.25 * u, sepA(0.55), W);
      for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(k * ML * 0.08, ML * 0.16, ML * 0.008, ML * 0.045, 0, -Math.PI / 2, Math.PI / 2); g.stroke(); }
      g.beginPath(); g.moveTo(-ML * 0.26, ML * 0.13); g.lineTo(-ML * 0.33, ML * 0.11); g.lineTo(-ML * 0.33, ML * 0.21); g.lineTo(-ML * 0.26, ML * 0.19); g.stroke();
      g.strokeStyle = chA(0.75); for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(-ML * 0.34, ML * (0.13 + k * 0.016)); g.quadraticCurveTo(-ML * 0.42, ML * (0.12 + k * 0.02), -ML * (0.5 + r() * 0.06), ML * (0.13 + k * 0.016)); g.stroke(); }
      g.strokeStyle = sepA(0.8); const gx = ML * 0.3, gy = ML * 0.2; ring(g, gx, gy, ML * 0.05); ring(g, gx, gy, ML * 0.015);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; seg(g, gx + Math.cos(a) * ML * 0.05, gy + Math.sin(a) * ML * 0.05, gx + Math.cos(a) * ML * 0.065, gy + Math.sin(a) * ML * 0.065); }
      g.restore();
      // the flight path, dashed, and measurements
      g.strokeStyle = chA(0.6); g.lineWidth = 0.4 * u; g.setLineDash([2 * u, 1.6 * u]);
      g.beginPath(); g.moveTo(W * 0.12, H * 0.86); g.quadraticCurveTo(W * 0.3, H * 0.66, W * 0.88, H * 0.7); g.stroke(); g.setLineDash([]);
      pB_script(g, W * 0.88, H * 0.845, W * 0.66, 4, 4.4 * u, 2.9 * u, sepA(0.88), r, u);
      // a wheel study in the left margin: rim, bearing, spokes of light and a section
      const wx = W * 0.17, wy = H * 0.615, wr = W * 0.07;
      g.strokeStyle = sepA(0.9); g.lineWidth = 0.7 * u; ring(g, wx, wy, wr); ring(g, wx, wy, wr * 0.62); ring(g, wx, wy, wr * 0.22);
      const wp = new Path2D(); wp.arc(wx, wy, wr, 0, TAU); wp.arc(wx, wy, wr * 0.62, 0, TAU, true);
      pB_hatchIn(g, wp, wx, wy, 0, 0.7, 1 * u, 0.28 * u, sepA(0.5), W * 0.3);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; disc(g, wx + Math.cos(a) * wr * 0.42, wy + Math.sin(a) * wr * 0.42, wr * 0.07); }
      g.strokeStyle = chA(0.6); g.lineWidth = 0.35 * u; seg(g, wx - wr * 1.3, wy, wx + wr * 1.3, wy); seg(g, wx, wy - wr * 1.3, wx, wy + wr * 1.3);
      g.strokeStyle = sepA(0.8); g.lineWidth = 0.5 * u; g.strokeRect(wx - wr * 0.35, wy + wr * 1.35, wr * 0.7, wr * 0.5);
      pB_script(g, wx + wr * 1.2, wy + wr * 2.3, wr * 2.4, 2, 3.4 * u, 2.2 * u, sepA(0.8), r, u);
      // a thumbprint smudge of red chalk and a drip of ink
      mist(g, W * 0.72, H * 0.9, 7 * u, chalk, 0.2);
      g.fillStyle = sepA(0.55); disc(g, W * 0.76, H * 0.25, 1.3 * u); disc(g, W * 0.79, H * 0.255, 0.5 * u); disc(g, W * 0.745, H * 0.262, 0.4 * u);
    },
  },
  // -------------------------------------------------------------------------------- Baroque oil painting
  {
    id: "baroque", name: "Gilded Send",
    draw(g, W, H, c, r) {
      const u = W / 120, fw = 11 * u;
      const goldHi = "#fff1b8", gold = "#e3b24c", goldMid = "#b8852a", goldDk = mix("#4a2c08", c.base, 0.35);
      const bg = mix(c.base, "#160d06", isLight(c.base) ? 0.45 : 0.6);
      g.save(); g.clip(pB_pill(W, H, fw - 0.5 * u));
      // the dark ground and the golden heaven opening above
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      const gx = W * 0.5, gy = H * 0.2;
      const sky = g.createRadialGradient(gx, gy, 0, gx, gy, W * 0.95);
      sky.addColorStop(0, "#fffbe6"); sky.addColorStop(0.22, "#ffe08a"); sky.addColorStop(0.5, "#e0a040"); sky.addColorStop(0.75, alpha(mix("#7a3e10", bg, 0.4), 0.8)); sky.addColorStop(1, alpha(bg, 0));
      g.fillStyle = sky; g.fillRect(0, 0, W, H * 0.62);
      // rays
      g.save(); g.globalCompositeOperation = "lighter";
      for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU + 0.1, b = a + 0.06 + r() * 0.05; g.fillStyle = `rgba(255,220,140,${0.05 + r() * 0.05})`; path(g, [[gx, gy], [gx + Math.cos(a) * H, gy + Math.sin(a) * H], [gx + Math.cos(b) * H, gy + Math.sin(b) * H]]); g.fill(); }
      g.restore();
      // cloud banks round the opening
      const cl = "#fff3d6", cs = mix("#9a7458", bg, 0.25);
      pB_cloud(g, W * 0.12, H * 0.27, W * 0.4, W * 0.3, cl, cs, r); pB_cloud(g, W * 0.9, H * 0.3, W * 0.4, W * 0.32, cl, cs, r);
      pB_cloud(g, W * 0.1, H * 0.4, W * 0.4, W * 0.26, mix(cl, "#e0a060", 0.2), cs, r); pB_cloud(g, W * 0.92, H * 0.43, W * 0.4, W * 0.26, mix(cl, "#e0a060", 0.2), cs, r);
      g.save(); g.globalCompositeOperation = "lighter"; for (const [x, y] of [[W * 0.15, H * 0.24], [W * 0.85, H * 0.27], [W * 0.5, H * 0.08]]) mist(g, x, y, W * 0.25, "#ffdca0", 0.25); g.restore();
      pB_cloud(g, W * 0.5, H * 0.1, W * 0.6, W * 0.2, "#fff4dc", mix("#c08040", bg, 0.3), r);
      // winged Sendlings, flying in from both sides
      const cher = [[W * 0.27, H * 0.255, -0.25, "#ffc7a6"], [W * 0.74, H * 0.215, 0.3, mix(c.ink2, "#ffe6f0", 0.55)]];
      for (const [x, y, rot, col] of cher) {
        const ss = W * 0.17;
        pB_wing(g, x - ss * 0.3, y - ss * 0.05, ss * 1.05, -1, u); pB_wing(g, x + ss * 0.3, y - ss * 0.08, ss * 1.05, 1, u);
        sendling(g, x, y, ss, col, { rot });
      }
      // a beam of light falling on Sendy, and a warm pool behind him
      const sx = W * 0.5, sy = H * 0.5, s = W * (0.7 + (H / W - 3.5) * 0.1);
      g.save(); g.globalCompositeOperation = "lighter";
      const bm = g.createLinearGradient(W * 0.1, H * 0.1, sx, sy); bm.addColorStop(0, "rgba(255,230,170,0.22)"); bm.addColorStop(1, "rgba(255,230,170,0.04)");
      g.fillStyle = bm; path(g, [[W * 0.02, H * 0.08], [W * 0.3, H * 0.08], [sx + s * 0.6, sy + s * 0.6], [sx - s * 0.7, sy + s * 0.4]]); g.fill();
      g.restore();
      mist(g, sx, sy, s * 0.95, "#ffcc70", 0.35);
      // the marble ledge with a fallen cloth in the second ink and a spill of SEND coins
      const ly = sy + s * 1.06;
      const mg = g.createLinearGradient(0, ly, 0, ly + 5 * u); mg.addColorStop(0, "#e8dccb"); mg.addColorStop(1, "#a59682");
      g.fillStyle = mg; g.fillRect(0, ly, W, 5 * u);
      const mf = g.createLinearGradient(0, ly + 5 * u, 0, H); mf.addColorStop(0, "#8a7a66"); mf.addColorStop(0.5, "#5a4c3e"); mf.addColorStop(1, dark(bg, 0.3));
      g.fillStyle = mf; g.fillRect(0, ly + 5 * u, W, H);
      g.strokeStyle = "rgba(90,70,60,0.35)"; g.lineWidth = 0.4 * u;
      for (let i = 0; i < 7; i++) { g.beginPath(); let x = r() * W, y = ly + r() * 4 * u; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.3) * 8 * u; y += (r() - 0.5) * 2 * u; g.lineTo(x, Math.max(ly, y)); } g.stroke(); }
      g.strokeStyle = "rgba(230,215,195,0.14)"; g.lineWidth = 0.5 * u;
      for (let i = 0; i < 10; i++) { g.beginPath(); let x = r() * W, y = ly + 8 * u + r() * (H - ly) * 0.6; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 10 * u; y += r() * 5 * u; g.lineTo(x, y); } g.stroke(); }
      // a carved panel on the plinth with SEND inlaid in gold
      const py0 = ly + 9 * u, pph = Math.min(H * 0.17, H - W * 0.42 - py0);
      if (pph > 8 * u) {
        g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(W * 0.14, py0, W * 0.72, pph);
        g.strokeStyle = "rgba(230,215,195,0.35)"; g.lineWidth = 0.6 * u; g.strokeRect(W * 0.14, py0, W * 0.72, pph); g.strokeRect(W * 0.16, py0 + 1.6 * u, W * 0.68, pph - 3.2 * u);
        g.save(); g.font = `bold ${Math.min(pph * 0.5, 11 * u)}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillStyle = "rgba(0,0,0,0.5)"; g.fillText("S E N D", W / 2 + 0.5 * u, py0 + pph / 2 + 0.6 * u);
        const tg2 = g.createLinearGradient(0, py0, 0, py0 + pph); tg2.addColorStop(0, goldHi); tg2.addColorStop(0.5, gold); tg2.addColorStop(1, goldMid);
        g.fillStyle = tg2; g.fillText("S E N D", W / 2, py0 + pph / 2); g.restore();
        for (const sg of [-1, 1]) { const ax = W / 2 + sg * W * 0.27, ay = py0 + pph / 2; g.strokeStyle = goldMid; g.lineWidth = 0.5 * u; g.beginPath(); g.arc(ax - sg * W * 0.05, ay, W * 0.07, sg > 0 ? -0.9 : Math.PI - 0.9 + 1.8, sg > 0 ? 0.9 : Math.PI + 0.9 - 1.8 + 1.8, false); g.stroke();
          for (let k = 0; k < 7; k++) { const a = -0.9 + k * 0.3, px = ax - sg * W * 0.05 + sg * Math.cos(a) * W * 0.07, py = ay + Math.sin(a) * W * 0.07; for (const sd of [-1, 1]) { g.save(); g.translate(px, py); g.rotate(a * sg + (sg > 0 ? 0 : Math.PI) + sd * 0.6 + Math.PI / 2 * sg); g.fillStyle = sd > 0 ? gold : goldMid; oval(g, 1.4 * u, 0, 1.6 * u, 0.7 * u); g.fill(); g.restore(); } } }
      }
      // his shadow and the flame's glow on the marble
      g.fillStyle = "rgba(20,10,0,0.45)"; oval(g, sx + s * 0.15, ly + 2 * u, s * 0.4, 2.2 * u); g.fill();
      mist(g, sx, ly + 1 * u, s * 0.35, "#ffb040", 0.35);
      const v2 = mix(c.ink2, "#401020", 0.35);
      g.fillStyle = pB_velvet(g, W * 0.68, W, 0, 0, v2, 4, true);
      g.beginPath(); g.moveTo(W * 0.66, ly - 1.5 * u); g.quadraticCurveTo(W * 0.85, ly - 4 * u, W, ly - 3 * u); g.lineTo(W, ly + 20 * u); g.quadraticCurveTo(W * 0.9, ly + 15 * u, W * 0.84, ly + 19 * u); g.quadraticCurveTo(W * 0.8, ly + 9 * u, W * 0.72, ly + 6 * u); g.quadraticCurveTo(W * 0.68, ly + 3 * u, W * 0.66, ly - 1.5 * u); g.fill();
      g.strokeStyle = gold; g.lineWidth = 0.9 * u; g.beginPath(); g.moveTo(W * 0.84, ly + 19 * u); g.quadraticCurveTo(W * 0.9, ly + 15 * u, W, ly + 20 * u); g.stroke();
      g.fillStyle = gold; disc(g, W * 0.84, ly + 20.5 * u, 1.2 * u);
      for (const [cx2, cy2, cr] of [[W * 0.31, ly + 0.5 * u, 6], [W * 0.4, ly + 1.2 * u, 5.5], [W * 0.35, ly - 3 * u, 5.5], [W * 0.62, ly + 1 * u, 4.5], [W * 0.25, ly + 1.5 * u, 4.5]]) { g.fillStyle = "rgba(0,0,0,0.4)"; oval(g, cx2 + 1 * u, cy2 + 2 * u, cr * u, cr * 0.35 * u); g.fill(); coin(g, cx2, cy2, cr * u, u); }
      // Sendy in the spotlight, then the chiaroscuro shadow on his far side
      sendy(g, sx, sy, s, { mood: "grin", arms: [2.6, 0.75], look: 0.2 });
      g.save(); g.translate(sx, sy); g.scale(s, s);
      const P = sendyParts({ mood: "grin", arms: [2.6, 0.75] });
      const shd = g.createLinearGradient(-0.33, -0.3, 0.38, 0.3); shd.addColorStop(0, "rgba(40,20,0,0)"); shd.addColorStop(0.5, "rgba(40,20,0,0)"); shd.addColorStop(1, "rgba(30,14,0,0.62)");
      g.save(); g.clip(P.body); g.fillStyle = shd; g.fillRect(-0.5, -0.6, 1, 1.2); g.restore();
      for (const p of [...P.fins, ...P.arms, ...P.hands.map((h) => h.path)]) { g.fillStyle = shd; g.fill(p); }
      g.restore();
      // the heavy velvet: a swag across the top with gold fringe, and a curtain down the left, tied back
      const vel = mix(c.ink, "#5a0a14", 0.2);
      const sw = (x) => { const t = (x - W * 0.04) / (W * 0.92); return 1 - Math.pow(2 * t - 1, 2); };
      const y0 = H * 0.11, th = W * 0.12, dr1 = W * 0.06, dr2 = W * 0.13;
      const swag = new Path2D(); for (let x = 0; x <= W; x += 2 * u) swag.lineTo(x, y0 + dr1 * sw(x) - th * 0.6); for (let x = W; x >= 0; x -= 2 * u) swag.lineTo(x, y0 + dr2 * sw(x) + th * 0.4); swag.closePath();
      const curt = new Path2D(); curt.moveTo(0, 0); curt.lineTo(W * 0.32, 0); curt.quadraticCurveTo(W * 0.24, H * 0.25, W * 0.13, H * 0.43); curt.quadraticCurveTo(W * 0.24, H * 0.58, W * 0.3, H * 0.76); curt.lineTo(0, H * 0.78); curt.closePath();
      g.fillStyle = pB_velvet(g, 0, W * 0.32, 0, 0, vel, 5, true); g.fill(curt);
      g.save(); g.clip(curt); const cg = g.createLinearGradient(0, 0, W * 0.3, 0); cg.addColorStop(0, "rgba(0,0,0,0.5)"); cg.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = cg; g.fillRect(0, 0, W * 0.35, H);
      g.strokeStyle = alpha(light(vel, 0.5), 0.35); g.lineWidth = 0.6 * u; for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(W * (0.03 + k * 0.045), 0); g.quadraticCurveTo(W * (0.05 + k * 0.025), H * 0.3, W * 0.12, H * 0.43); g.quadraticCurveTo(W * (0.04 + k * 0.04), H * 0.6, W * (0.03 + k * 0.045), H * 0.78); g.stroke(); }
      g.restore();
      g.fillStyle = "rgba(0,0,0,0.4)"; g.save(); g.translate(1.5 * u, 2.5 * u); g.fill(swag); g.restore();
      g.fillStyle = pB_velvet(g, 0, W, 0, 0, vel, 7, true); g.fill(swag);
      g.save(); g.clip(swag);
      for (let k = 0; k < 9; k++) { const t = k / 8; g.strokeStyle = k % 2 ? alpha(light(vel, 0.45), 0.4) : alpha(dark(vel, 0.7), 0.6); g.lineWidth = (k % 2 ? 0.8 : 2.2) * u; g.beginPath(); for (let x = 0; x <= W; x += 3 * u) { const yy = y0 - th * 0.6 + (th) * t + (dr1 + (dr2 - dr1) * t) * sw(x); x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); }
      g.restore();
      g.strokeStyle = gold; g.lineWidth = 0.7 * u; g.fillStyle = gold;
      for (let x = W * 0.04; x <= W * 0.96; x += 2.2 * u) { const yy = y0 + dr2 * sw(x) + th * 0.4; seg(g, x, yy, x, yy + 4 * u); disc(g, x, yy + 4.4 * u, 0.6 * u); }
      g.lineWidth = 1.4 * u; g.beginPath(); for (let x = 0; x <= W; x += 2 * u) { const yy = y0 + dr2 * sw(x) + th * 0.4; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke();
      // the tie-back rope and tassel
      g.strokeStyle = goldMid; g.lineWidth = 2.4 * u; g.beginPath(); g.moveTo(0, H * 0.42); g.quadraticCurveTo(W * 0.08, H * 0.44, W * 0.15, H * 0.43); g.stroke();
      g.strokeStyle = goldHi; g.lineWidth = 0.6 * u; for (let k = 0; k < 6; k++) seg(g, W * k * 0.025, H * 0.42 + 0.8 * u, W * k * 0.025 + 1.4 * u, H * 0.42 - 0.8 * u);
      g.fillStyle = gold; oval(g, W * 0.15, H * 0.435, 2.4 * u, 2.6 * u); g.fill(); g.strokeStyle = goldMid; g.lineWidth = 0.6 * u;
      for (let k = -4; k <= 4; k++) seg(g, W * 0.15 + k * 0.45 * u, H * 0.44, W * 0.15 + k * 0.7 * u, H * 0.44 + 10 * u);
      // oil-paint texture, then the craquelure and an old varnish
      for (let i = 0; i < 900; i++) { const a = r() * Math.PI, L = (2 + r() * 4) * u; g.strokeStyle = r() < 0.5 ? "rgba(255,240,210,0.05)" : "rgba(20,10,0,0.07)"; g.lineWidth = (0.8 + r() * 1.2) * u; const x = r() * W, y = r() * H; seg(g, x, y, x + Math.cos(a) * L, y + Math.sin(a) * L); }
      g.lineCap = "round"; g.strokeStyle = "rgba(25,14,4,0.28)"; g.lineWidth = 0.28 * u;
      g.beginPath();
      for (let i = 0; i < 140; i++) { let x = r() * W, y = r() * H, a = r() * TAU; g.moveTo(x, y); for (let k = 0; k < 7; k++) { a += (r() - 0.5) * 1.6; x += Math.cos(a) * 4 * u; y += Math.sin(a) * 4 * u; g.lineTo(x, y); } }
      g.stroke(); g.lineCap = "butt";
      g.fillStyle = "rgba(120,80,20,0.1)"; g.fillRect(0, 0, W, H);
      const vg = g.createRadialGradient(sx, sy, s * 0.4, sx, sy, H * 0.62); vg.addColorStop(0, "rgba(10,5,0,0)"); vg.addColorStop(1, "rgba(10,5,0,0.55)");
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
      // the frame's shadow on the canvas
      g.strokeStyle = "rgba(0,0,0,0.55)"; g.lineWidth = 4 * u; g.stroke(pB_pill(W, H, fw - 0.5 * u));
      g.restore();
      // ---- the carved and gilded frame
      const band = new Path2D(); band.addPath(pB_pill(W, H, 0)); band.addPath(pB_pill(W, H, fw));
      const fg = g.createLinearGradient(0, 0, W, H * 0.25);
      for (let i = 0; i <= 10; i++) fg.addColorStop(i / 10, [goldMid, gold, goldHi, gold, goldMid, goldDk, goldMid, gold, goldHi, gold, goldMid][i]);
      g.fillStyle = fg; g.fill(band, "evenodd");
      const mould = (d, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.stroke(pB_pill(W, H, d)); };
      mould(0.6 * u, goldDk, 1.2 * u); mould(1.8 * u, goldHi, 0.8 * u); mould(2.8 * u, goldDk, 0.6 * u); mould(3.4 * u, alpha(goldHi, 0.5), 0.4 * u);
      mould(8.6 * u, goldDk, 0.6 * u); mould(fw - 0.4 * u, goldDk, 1 * u); mould(fw - 1.3 * u, goldHi, 0.5 * u);
      // the acanthus run round the frame
      for (const [x, y, a] of pB_pillPts(W, H, 5.9 * u, 9 * u)) { g.save(); g.translate(x, y); g.rotate(a); pB_acanthus(g, 3.6 * u, goldHi, gold, goldDk); g.restore(); }
      // a row of pearls on the inner moulding
      for (const [x, y] of pB_pillPts(W, H, 9.6 * u, 2.1 * u)) { g.fillStyle = goldDk; disc(g, x + 0.25 * u, y + 0.3 * u, 0.85 * u); g.fillStyle = gold; disc(g, x, y, 0.8 * u); g.fillStyle = goldHi; disc(g, x - 0.25 * u, y - 0.3 * u, 0.3 * u); }
      // a shell cartouche at the crown and the foot
      for (const [cx2, cy2, fl] of [[W / 2, fw * 0.55, 1], [W / 2, H - fw * 0.55, -1]]) {
        g.save(); g.translate(cx2, cy2); g.scale(1, fl);
        for (let i = 0; i < 9; i++) { const a = Math.PI + 0.2 + (i / 8) * (Math.PI - 0.4); g.fillStyle = i % 2 ? gold : goldHi; path(g, [[0, 4 * u], [Math.cos(a - 0.12) * 9 * u, 4 * u + Math.sin(a - 0.12) * 9 * u], [Math.cos(a + 0.12) * 9 * u, 4 * u + Math.sin(a + 0.12) * 9 * u]]); g.fill(); g.strokeStyle = goldDk; g.lineWidth = 0.4 * u; g.stroke(); }
        g.fillStyle = goldMid; disc(g, 0, 4 * u, 1.6 * u); g.restore();
      }
    },
  },
  // -------------------------------------------------------------------------------- Impressionist beach at dusk
  {
    id: "impressionism", name: "Sendy Beach at Dusk",
    draw(g, W, H, c, r) {
      const u = W / 120, hz = H * 0.42, sh = H * 0.74;
      const shade = mix(c.base, "#3a2a6a", 0.5);
      const skyS = [[0, mix(c.ink2, "#4a3a8a", 0.45)], [0.32, mix("#c87ab0", c.ink2, 0.25)], [0.62, "#f59a9a"], [0.84, "#ffb366"], [1, "#ffdc90"]];
      const seaS = [[0, "#ffc27a"], [0.12, mix("#c49ad0", c.ink2, 0.2)], [0.35, mix("#4f62c4", c.ink2, 0.3)], [0.7, mix(mix("#2f44a0", shade, 0.35), c.ink2, 0.22)], [0.9, mix("#4ab8b0", c.ink2, 0.25)], [1, "#efd3a2"]];
      const sandS = [[0, "#eccb94"], [0.4, "#f7dca6"], [1, mix("#e2b07a", c.base, 0.12)]];
      // the underpainting
      const ug = g.createLinearGradient(0, 0, 0, H);
      for (const [t, col] of skyS) ug.addColorStop(t * hz / H, col);
      for (const [t, col] of seaS) ug.addColorStop((hz + t * (sh - hz)) / H, col);
      for (const [t, col] of sandS) ug.addColorStop(Math.min(1, (sh + t * (H - sh)) / H), col);
      g.fillStyle = ug; g.fillRect(0, 0, W, H);
      g.lineCap = "round";
      const sunX = W * 0.62, sunY = hz - 7 * u;
      // the sky: thousands of dabs in broken colour, clouds lit from below
      for (let i = 0; i < 2050; i++) {
        const y = r() * hz, x = r() * W, t = y / hz;
        let col = pB_stops(skyS, t + (r() - 0.5) * 0.14);
        const f = r(); if (f < 0.04) col = mix(light(c.ink2, 0.3), col, 0.4); else if (f < 0.08) col = mix("#fff0c8", col, 0.3); else if (f < 0.1) col = mix(c.ink, col, 0.5);
        else col = mix(col, r() < 0.5 ? "#ffffff" : shade, r() * 0.12);
        pB_dab(g, x, y, (3.5 + r() * 4) * u, (1.4 + r() * 1.1) * u, (r() - 0.5) * 0.5 - 0.15, alpha(col, 0.75));
      }
      for (const [cy0, cx0, cwid] of [[0.16, 0.3, 0.5], [0.24, 0.75, 0.45], [0.31, 0.25, 0.4]]) for (let i = 0; i < 90; i++) {
        const x = W * cx0 + (r() - 0.5) * W * cwid, y = H * cy0 + (r() - 0.5) * 6 * u;
        pB_dab(g, x, y, (4 + r() * 5) * u, (1.2 + r() * 1.2) * u, (r() - 0.5) * 0.3, alpha(r() < 0.5 ? "#ffd2a0" : r() < 0.5 ? "#f29ab4" : mix(c.ink2, "#7a5aa0", 0.5), 0.8));
      }
      // the low sun and its glow
      mist(g, sunX, sunY, W * 0.4, "#ffe0a0", 0.5);
      for (let i = 0; i < 120; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 8 * u; pB_dab(g, sunX + Math.cos(a) * d, sunY + Math.sin(a) * d * 0.9, (2 + r() * 2) * u, (1 + r()) * u, r() * 3, alpha(r() < 0.5 ? "#fff6d0" : "#ffe27a", 0.9)); }
      // the sea: horizontal dashes, and the sun's broken reflection
      for (let i = 0; i < 2050; i++) {
        const y = hz + r() * (sh - hz), x = r() * W, t = (y - hz) / (sh - hz);
        let col = pB_stops(seaS, t + (r() - 0.5) * 0.12);
        const f = r(); if (f < 0.06) col = mix("#ffd9a0", col, 0.3); else if (f < 0.11) col = mix(light(c.ink2, 0.25), col, 0.3); else if (f < 0.15) col = mix(shade, col, 0.4);
        pB_dab(g, x, y, (3 + r() * 6) * u * (0.6 + t * 0.6), (0.8 + r() * 0.8) * u * (0.7 + t * 0.6), (r() - 0.5) * 0.12, alpha(col, 0.85));
      }
      for (let i = 0; i < 380; i++) {
        const y = hz + Math.pow(r(), 1.3) * (sh - hz) * 0.9, sp = 2 * u + (y - hz) * 0.16, x = sunX + (r() + r() + r() - 1.5) * sp;
        pB_dab(g, x, y, (2 + r() * 5) * u, (0.8 + r() * 0.7) * u, 0, alpha(pB_pick(r, ["#fff4c8", "#ffd870", "#ffb350", "#ffe9a8"]), 0.9));
      }
      // the shore: foam lines and the wet glaze of sand
      for (let i = 0; i < 260; i++) { const x = r() * W, y = sh - 3 * u + Math.sin(x * 0.05) * 1.5 * u + r() * 4 * u; pB_dab(g, x, y, (3 + r() * 5) * u, (0.7 + r() * 0.7) * u, (r() - 0.5) * 0.1, alpha(r() < 0.7 ? "#fffaf0" : "#bfe8e6", 0.85)); }
      // the sand
      for (let i = 0; i < 1300; i++) {
        const y = sh + r() * (H - sh), x = r() * W, t = (y - sh) / (H - sh);
        let col = pB_stops(sandS, t + (r() - 0.5) * 0.2); const f = r();
        if (f < 0.08) col = mix(mix(shade, "#b090c8", 0.5), col, 0.35); else if (f < 0.15) col = "#fff0d0"; else if (f < 0.19) col = "#f0a070";
        pB_dab(g, x, y, (2.5 + r() * 3.5) * u, (1.1 + r() * 1) * u, (r() - 0.5) * 0.8, alpha(col, 0.85));
      }
      // parasols on the sand, with their violet shadows
      const parasol = (px, py, R, c1, c2, tilt) => {
        for (let i = 0; i < 70; i++) { const a = r() * TAU, d = Math.sqrt(r()); pB_dab(g, px + R * 0.3 + Math.cos(a) * d * R * 1.1, py + R * 0.95 + Math.sin(a) * d * R * 0.22, (2 + r() * 3) * u, 1.3 * u, 0, alpha(mix(shade, "#8a6ab0", 0.3), 0.6)); }
        g.save(); g.translate(px, py); g.rotate(tilt);
        pB_dab(g, 0, R * 0.48, R * 1.0, 1 * u, Math.PI / 2, alpha("#4a3020", 0.9));
        const dome = new Path2D(); dome.moveTo(-R, 0); dome.quadraticCurveTo(-R * 0.9, -R * 0.62, 0, -R * 0.66); dome.quadraticCurveTo(R * 0.9, -R * 0.62, R, 0);
        for (let k = 0; k < 6; k++) dome.quadraticCurveTo(R * (1 - (k + 0.5) / 3), R * 0.12, R * (1 - (k + 1) / 3), 0);
        dome.closePath();
        g.save(); g.clip(dome);
        for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? c2 : c1; path(g, [[0, -R * 0.66], [-R + (k / 6) * 2 * R, R * 0.2], [-R + ((k + 1) / 6) * 2 * R, R * 0.2]]); g.fill(); }
        for (let i = 0; i < 110; i++) { const x = (r() - 0.5) * 2 * R, y = -R * 0.66 + r() * R * 0.8, k = Math.floor((x + R) / (R / 3)); const base = k % 2 ? c2 : c1; pB_dab(g, x, y, (2 + r() * 2.5) * u, (1 + r() * 0.8) * u, -0.6 + (x / R) * 0.9, alpha(r() < 0.5 ? light(base, 0.2) : dark(base, 0.15), 0.55)); }
        g.strokeStyle = alpha(dark(c1, 0.4), 0.8); g.lineWidth = 0.8 * u; g.stroke(dome);
        const lg = g.createLinearGradient(-R, 0, R, 0); lg.addColorStop(0, "rgba(255,230,180,0.2)"); lg.addColorStop(0.6, "rgba(0,0,0,0)"); lg.addColorStop(1, alpha(shade, 0.3)); g.fillStyle = lg; g.fillRect(-R, -R, 2 * R, 2 * R);
        g.restore(); g.restore();
      };
      parasol(W * 0.22, H * 0.81, W * 0.21, mix(c.ink, "#e03050", 0.15), "#fff4e0", -0.15);
      parasol(W * 0.82, H * 0.885, W * 0.18, mix(c.ink2, "#2050c0", 0.15), "#fff4e0", 0.18);
      // Sendlings at play on the sand, softened with dabs
      for (const [x, y, col, sz] of [[W * 0.52, H * 0.86, mix(c.ink, "#ffffff", 0.2), 0.1], [W * 0.64, H * 0.84, "#ff9ec0", 0.085], [W * 0.34, H * 0.92, light(c.ink2, 0.2), 0.11]]) {
        const ss = W * sz; for (let i = 0; i < 20; i++) pB_dab(g, x + (r() - 0.3) * ss, y + ss * 0.55 + r() * 2 * u, 2.5 * u, 1.2 * u, 0, alpha(mix(shade, "#9a7ab8", 0.3), 0.5));
        sendling(g, x, y, ss, col);
        for (let i = 0; i < 14; i++) { const a = r() * TAU; pB_dab(g, x + Math.cos(a) * ss * 0.4, y + Math.sin(a) * ss * 0.42, 1.8 * u, 1 * u, a + 1.57, alpha(r() < 0.5 ? light(col, 0.3) : col, 0.55)); }
      }
      // Sendy in the shallows with his board: his reflection first
      const sx = W * 0.5, sy = H * 0.555, s = W * (0.6 + (H / W - 3.5) * 0.1);
      for (let i = 0; i < 160; i++) { const y = sy + s * 0.55 + r() * (sh - sy - s * 0.55), x = sx + (r() - 0.5) * s * 0.7 * (1 - (y - sy) / (sh - sy) * 0.4); pB_dab(g, x, y, (2 + r() * 4) * u, (0.7 + r() * 0.6) * u, 0, alpha(pB_pick(r, ["#9ee81f", "#d4ff4a", "#5fa312", "#ffb340", "#ff8a1e"]), 0.55)); }
      let hand = null;
      sendy(g, sx, sy, s, { mood: "happy", arms: [0.55, 0.35], look: -0.2, hands: (gg, side, hx, hy2) => { if (side > 0) hand = [hx, hy2]; } });
      if (hand) {
        g.save(); g.translate(hand[0] + s * 0.06, hand[1] - s * 0.12); g.rotate(0.32);
        const BL = s * 1.0, BW = BL * 0.27, bc = mix(c.ink2, "#ff8050", 0.15);
        g.fillStyle = "#b9bec7"; for (const yy of [-0.3, 0.3]) g.fillRect(-BW * 0.62, yy * BL - BW * 0.09, BW * 1.24, BW * 0.18);
        g.fillStyle = "#f4efe4"; for (const yy of [-0.3, 0.3]) for (const xx of [-0.62, 0.62]) { rrect(g, xx * BW - BW * 0.13, yy * BL - BW * 0.2, BW * 0.26, BW * 0.4, BW * 0.1); g.fill(); }
        g.fillStyle = bc; rrect(g, -BW / 2, -BL / 2, BW, BL, BW / 2); g.fill();
        g.fillStyle = mix(c.ink, "#ffe060", 0.2); g.fillRect(-BW * 0.12, -BL * 0.42, BW * 0.24, BL * 0.84);
        for (let i = 0; i < 46; i++) { const y = (r() - 0.5) * BL * 0.92, x = (r() - 0.5) * BW * 0.8; pB_dab(g, x, y, (2 + r() * 2) * u, 1 * u, 1.5 + (r() - 0.5) * 0.4, alpha(r() < 0.5 ? light(bc, 0.3) : dark(bc, 0.25), 0.6)); }
        g.fillStyle = alpha("#ffe0a0", 0.35); rrect(g, -BW / 2, -BL / 2, BW * 0.3, BL, BW / 2); g.fill();
        g.fillStyle = "#b9bec7"; for (const yy of [-0.3, 0.3]) g.fillRect(-BW * 0.62, yy * BL - BW * 0.06, BW * 0.14, BW * 0.12);
        g.restore();
        // his hand over the board
        g.fillStyle = "#c9f53a"; disc(g, hand[0], hand[1], s * 0.07); g.fillStyle = "rgba(255,255,255,0.5)"; disc(g, hand[0] - s * 0.02, hand[1] - s * 0.02, s * 0.02);
      }
      // soft dabs of light and shade over his body (keeping his face clear), and broken edges
      g.save(); g.translate(sx, sy); g.scale(s, s);
      const P = sendyParts({ mood: "happy", arms: [0.55, 0.35] });
      g.save(); g.clip(P.body);
      for (let i = 0; i < 170; i++) {
        const x = (r() - 0.5) * 0.66, y = -0.5 + r() * 1.0;
        if (Math.abs(x) < 0.29 && y > -0.2 && y < 0.32) continue;
        const lit = x < 0.08 && y < 0.25, col = y > 0.3 ? pB_pick(r, ["#f2ff3c", "#d4ff4a", "#ffd870"]) : lit ? pB_pick(r, ["#d4ff4a", "#e9ffb0", "#ffd7a0", "#b8f02a"]) : pB_pick(r, ["#86c81c", "#9ee81f", mix("#5fa312", "#f59a9a", 0.3)]);
        pB_dab(g, x, y, 0.06 + r() * 0.06, 0.025 + r() * 0.015, Math.atan2(y, x) + 1.57 + (r() - 0.5) * 0.5, alpha(col, 0.42));
      }
      g.restore();
      for (const [x, y, nx, ny] of pB_dropOutline(14)) { if (r() < 0.4) continue; pB_dab(g, x + nx * 0.01, y + ny * 0.01, 0.05 + r() * 0.04, 0.02, Math.atan2(ny, nx) + 1.57, alpha(r() < 0.5 ? "#c6f000" : pB_pick(r, ["#ffc27a", "#f59a9a", "#5fa312"]), 0.45)); }
      g.restore();
      // splash and steam where his flame meets the water
      for (let i = 0; i < 40; i++) { const a = Math.PI + r() * Math.PI, d = r() * s * 0.22; pB_dab(g, sx + Math.cos(a) * d, sy + s * 0.98 + Math.sin(a) * d * 0.35, (1.5 + r() * 2.5) * u, (0.8 + r() * 0.6) * u, a + 1.57, alpha(r() < 0.6 ? "#fffaf0" : "#ffd870", 0.8)); }
      // the canvas weave showing through, and a soft vignette
      g.lineCap = "butt";
      g.fillStyle = "rgba(60,40,30,0.05)"; for (let y = 0; y < H; y += 1.4 * u) g.fillRect(0, y, W, 0.45 * u);
      g.fillStyle = "rgba(255,250,235,0.06)"; for (let y = 0.7 * u; y < H; y += 1.4 * u) g.fillRect(0, y, W, 0.3 * u);
      const vg = g.createRadialGradient(W / 2, H * 0.5, W * 0.5, W / 2, H * 0.5, H * 0.6); vg.addColorStop(0, alpha(shade, 0)); vg.addColorStop(1, alpha(shade, 0.35));
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
    },
  },
];

// ===== Painter C: Art Nouveau, Fauvism, Cubism, Woodcut, Constructivism, Bauhaus =====

// a point on a cubic bezier p = [[x,y] x4] at t
function pC_bz(p, t) {
  const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
}
// a tapered ribbon along a cubic bezier (w0 at the start, w1 at the end); leaves the path open for fill/stroke
function pC_ribbon(g, p, w0, w1, n = 28) {
  const L = [], R = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = pC_bz(p, Math.max(0, t - 0.01)), b = pC_bz(p, Math.min(1, t + 0.01)), q = pC_bz(p, t);
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const w = (w0 + (w1 - w0) * t) / 2;
    L.push([q[0] - dy * w, q[1] + dx * w]); R.push([q[0] + dy * w, q[1] - dx * w]);
  }
  g.beginPath(); L.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  for (let i = R.length - 1; i >= 0; i--) g.lineTo(R[i][0], R[i][1]);
  g.closePath();
}
// Sendy's drop outline as points in unit space (same curves as the kit's body)
function pC_drop(n = 96) {
  const B = [
    [[0, -0.5], [0.1, -0.42], [0.33, -0.26], [0.33, 0.04]], [[0.33, 0.04], [0.33, 0.33], [0.19, 0.5], [0, 0.5]],
    [[0, 0.5], [-0.19, 0.5], [-0.33, 0.33], [-0.33, 0.04]], [[-0.33, 0.04], [-0.33, -0.26], [-0.1, -0.42], [0, -0.5]],
  ];
  const out = []; const k = Math.round(n / 4);
  for (const b of B) for (let i = 0; i < k; i++) out.push(pC_bz(b, i / k));
  return out;
}
// Sendy's face in unit space (context already at his middle, scaled to his height), coloured by F
function pC_face(g, P, F) {
  const lw = F.lw || 0.02;
  g.lineJoin = "round"; g.lineCap = "round";
  if (F.cheek) { g.fillStyle = F.cheek; for (const p of P.cheeks) g.fill(p); }
  for (const e of P.eyes) { g.fillStyle = F.white; g.fill(e); if (F.line) { g.strokeStyle = F.line; g.lineWidth = lw; g.stroke(e); } }
  g.fillStyle = F.pupil; for (const p of P.pupils) g.fill(p);
  g.fillStyle = F.glint || "#ffffff"; for (const p of P.glints) g.fill(p);
  g.strokeStyle = F.brow; g.lineWidth = Math.max(lw * 1.1, 0.02); for (const b of P.brows) g.stroke(b);
  g.strokeStyle = F.pupil; for (const l of P.lids) g.stroke(l);
  if (P.mouth) {
    g.fillStyle = F.mouth; g.fill(P.mouth);
    g.save(); g.clip(P.mouth); g.fillStyle = F.tongue; g.fill(P.tongue); if (P.teeth) { g.fillStyle = F.white; g.fill(P.teeth); } g.restore();
    if (F.mouthLine) { g.strokeStyle = F.mouthLine; g.lineWidth = F.mouthLw || lw; g.stroke(P.mouth); }
  }
  if (P.smile) { g.strokeStyle = F.mouth; g.lineWidth = 0.024; g.stroke(P.smile); }
}
// paper grain: n tiny flecks, dark and light
function pC_grain(g, W, H, r, u, n, dk = 0.07, lt = 0.08) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.55 ? `rgba(40,25,10,${dk * (0.4 + r())})` : `rgba(255,255,245,${lt * (0.4 + r())})`;
    const s = (0.3 + r() * 0.8) * u; g.fillRect(r() * W, r() * H, s, s * (0.5 + r()));
  }
}
// a lens-shaped leaf from (x,y) along rot, with its vein
function pC_leaf(g, x, y, len, wid, rot, fill, line, lw) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.9, len, 0); g.bezierCurveTo(len * 0.7, wid * 0.7, len * 0.3, wid * 0.9, 0, 0); g.closePath();
  g.fillStyle = fill; g.fill(); g.strokeStyle = line; g.lineWidth = lw; g.stroke();
  g.lineWidth = lw * 0.6; g.beginPath(); g.moveTo(len * 0.05, 0); g.quadraticCurveTo(len * 0.5, -wid * 0.15, len * 0.9, 0); g.stroke();
  g.restore();
}
// a curling tendril: spiral polyline
function pC_curl(g, x, y, r0, turns, dir, rot) {
  g.beginPath();
  const n = Math.ceil(turns * 24);
  for (let i = 0; i <= n; i++) { const t = i / n, a = rot + dir * t * turns * TAU, rr = r0 * (1 - t * 0.85); const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); }
  g.stroke();
}
// an Art Nouveau lily: curled petals opening along rot (rot 0 = opening upward)
function pC_lily(g, x, y, s, rot, fill, fill2, line, gold, lw) {
  g.save(); g.translate(x, y); g.rotate(rot); g.lineJoin = "round"; g.lineCap = "round";
  const petal = (a, len, wid, curl, col) => {
    g.save(); g.rotate(a); g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(wid, -len * 0.3, wid * 1.1, -len * 0.8, curl, -len);
    g.bezierCurveTo(-wid * 0.2, -len * 0.75, -wid * 0.7, -len * 0.35, 0, 0);
    g.fillStyle = col; g.fill(); g.strokeStyle = line; g.lineWidth = lw; g.stroke();
    g.lineWidth = lw * 0.5; g.beginPath(); g.moveTo(0, -len * 0.08); g.quadraticCurveTo(wid * 0.5, -len * 0.5, curl * 0.8, -len * 0.92); g.stroke();
    g.restore();
  };
  petal(-0.55, s, s * 0.32, s * 0.28, fill2); petal(0.55, s, -s * 0.32, -s * 0.28, fill2);
  petal(0, s * 1.05, s * 0.3, s * 0.12, fill2);
  g.strokeStyle = gold; g.lineWidth = lw * 0.8;
  for (const a of [-0.35, -0.12, 0.12, 0.35]) { const ex = Math.sin(a) * s * 1.15, ey = -Math.cos(a) * s * 1.15; seg(g, 0, -s * 0.1, ex, ey); g.fillStyle = gold; disc(g, ex, ey, s * 0.06); }
  petal(-1.05, s * 0.9, s * 0.34, s * 0.42, fill); petal(1.05, s * 0.9, -s * 0.34, -s * 0.42, fill);
  g.fillStyle = fill; g.beginPath(); g.ellipse(0, s * 0.05, s * 0.16, s * 0.22, 0, 0, TAU); g.fill(); g.strokeStyle = line; g.lineWidth = lw; g.stroke();
  g.restore();
}
// a stylised Nouveau rose: rounded petals round a spiral heart
function pC_rose(g, x, y, R, fill, fill2, line, gold, lw) {
  g.save(); g.translate(x, y); g.lineJoin = "round";
  for (let i = 0; i < 6; i++) { g.save(); g.rotate((i * TAU) / 6 + 0.3); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(R * 0.7, -R * 0.4, R * 0.6, -R * 1.1, 0, -R); g.bezierCurveTo(-R * 0.6, -R * 1.1, -R * 0.7, -R * 0.4, 0, 0); g.fillStyle = fill; g.fill(); g.strokeStyle = line; g.lineWidth = lw; g.stroke(); g.restore(); }
  g.fillStyle = fill2; disc(g, 0, 0, R * 0.55); g.strokeStyle = line; g.lineWidth = lw; ring(g, 0, 0, R * 0.55);
  g.strokeStyle = gold; g.lineWidth = lw * 1.2; pC_curl(g, 0, 0, R * 0.45, 2, 1, 0);
  g.restore();
}
// a band of mosaic tesserae between radii r0 and r1, angles a0..a1
function pC_tess(g, x, y, r0, r1, rows, a0, a1, cols, r, grout) {
  for (let k = 0; k < rows; k++) {
    const th = (r1 - r0) / rows, rr = r0 + th * (k + 0.5), n = Math.max(3, Math.round(((a1 - a0) * rr) / th));
    for (let i = 0; i < n; i++) {
      const da = (a1 - a0) / n, a = a0 + da * (i + 0.5) + (r() - 0.5) * da * 0.12, h = da * 0.42, ri = rr - th * 0.42, ro = rr + th * 0.42;
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      poly(g, [[x + Math.cos(a - h) * ri, y + Math.sin(a - h) * ri], [x + Math.cos(a + h) * ri, y + Math.sin(a + h) * ri], [x + Math.cos(a + h) * ro, y + Math.sin(a + h) * ro], [x + Math.cos(a - h) * ro, y + Math.sin(a - h) * ro]]);
    }
  }
}
// one loose brush stroke: a fat, taper-ended touch of paint along a slight curve, with a bristle streak
function pC_brush(g, x, y, len, w, a, col, r) {
  const ca = Math.cos(a), sa = Math.sin(a), bend = (r() - 0.5) * len * 0.3, sk = (r() - 0.5) * 0.4;
  const pt = (t, o) => { const along = (t - 0.5) * len, off = bend * 4 * t * (1 - t) + o; return [x + ca * along - sa * off, y + sa * along + ca * off]; };
  const prof = (t) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.18) * w * 0.5;
  g.beginPath();
  const N = 7;
  for (let i = 0; i <= N; i++) { const t = i / N, [px, py] = pt(t, prof(t) * (1 + sk)); i ? g.lineTo(px, py) : g.moveTo(px, py); }
  for (let i = N; i >= 0; i--) { const t = i / N, [px, py] = pt(t, -prof(t) * (1 - sk)); g.lineTo(px, py); }
  g.closePath(); g.fillStyle = col; g.fill();
  g.strokeStyle = "rgba(255,255,255,0.16)"; g.lineWidth = w * 0.14; g.beginPath(); const [a0, b0] = pt(0.12, -w * 0.18), [a1, b1] = pt(0.5, -w * 0.2), [a2, b2] = pt(0.88, -w * 0.16); g.moveTo(a0, b0); g.quadraticCurveTo(a1, b1, a2, b2); g.stroke();
}
// fill a Path2D region with loose brushwork in a set of colours
function pC_paint(g, p, cols, r, u, n, ang, len, w, bx) {
  g.save(); g.clip(p); g.fillStyle = cols[0]; g.fill(p); g.lineCap = "round";
  const [x0, y0, x1, y1] = bx;
  for (let i = 0; i < n; i++) {
    const k = 1 + Math.floor(r() * (cols.length - 1)), col = r() < 0.3 ? cols[k] : mix(cols[0], cols[k] || cols[0], 0.25 + r() * 0.6), sz = 0.55 + r() * 0.9;
    pC_brush(g, x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), len * sz, w * (0.6 + r() * 0.5) * Math.sqrt(sz), ang + (r() - 0.5) * 0.7, col, r);
  }
  g.restore();
}
// a Path2D from points
function pC_P(pts) { const p = new Path2D(); pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; }

// ---------------------------------------------------------------- Art Nouveau
function pC_nouveau(g, W, H, c, r) {
  const u = W / 120, cx = W / 2;
  const gold = "#c9a04a", goldHi = "#f0d68c", goldLo = "#8c6a26", sep = "#3a2616";
  const A = mix(c.ink, "#7f8656", 0.32), B = mix(c.ink2, "#6c7c84", 0.38), cream = "#efe3c2";
  const parch = mix(cream, c.base, 0.22);
  const frameDark = !isLight(c.base);
  // frame in the deck colour, with gold dots
  g.fillStyle = c.base; g.fillRect(0, 0, W, H);
  const m = 9 * u, R = W / 2 - m;
  const panel = new Path2D(); panel.arc(cx, W / 2, R, Math.PI, 0); panel.lineTo(W - m, H - W / 2); panel.arc(cx, H - W / 2, R, 0, Math.PI); panel.closePath();
  // frame ornament: a running gold leaf-and-berry border
  g.strokeStyle = alpha(frameDark ? goldHi : goldLo, 0.6); g.fillStyle = alpha(frameDark ? goldHi : goldLo, 0.6); g.lineWidth = 0.5 * u;
  for (const fx of [m * 0.5, W - m * 0.5]) {
    g.beginPath(); for (let y = W / 2; y <= H - W / 2; y += u) { const x = fx + Math.sin(y / (6 * u)) * m * 0.22; y === W / 2 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke();
    for (let y = W / 2; y < H - W / 2; y += 6 * u * Math.PI) { disc(g, fx, y, 0.8 * u); g.beginPath(); g.ellipse(fx + m * 0.22, y + 4.7 * u, 0.7 * u, 1.6 * u, 0.5, 0, TAU); g.fill(); g.beginPath(); g.ellipse(fx - m * 0.22, y + 14.1 * u, 0.7 * u, 1.6 * u, -0.5, 0, TAU); g.fill(); }
  }
  g.save(); g.clip(panel);
  // parchment ground with a soft light round the halo
  g.fillStyle = parch; g.fillRect(0, 0, W, H);
  const hy = H * 0.335, HR = W * 0.455;
  const lg = g.createRadialGradient(cx, hy, HR * 0.5, cx, hy, H * 0.6); lg.addColorStop(0, alpha("#fff8e0", 0.35)); lg.addColorStop(1, alpha(sep, 0.12));
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  // fine gold rays from the halo
  g.strokeStyle = alpha(goldLo, 0.28); g.lineWidth = 0.4 * u;
  for (let i = 0; i < 90; i++) { const a = (i / 90) * TAU; seg(g, cx + Math.cos(a) * HR, hy + Math.sin(a) * HR, cx + Math.cos(a) * H, hy + Math.sin(a) * H); }
  // a lattice of tiny quatrefoils over the ground
  g.fillStyle = alpha(mix(goldLo, A, 0.3), 0.22);
  for (let j = 0, y = W * 0.3; y < H * 0.7; j++, y += 7 * u) for (let x = (j % 2) * 3.5 * u; x < W; x += 7 * u) {
    for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(x + Math.cos(k * Math.PI / 2) * 1.2 * u, y + Math.sin(k * Math.PI / 2) * 1.2 * u, 1.1 * u, 0.7 * u, k * Math.PI / 2, 0, TAU); g.fill(); }
  }
  // mosaic arch at the nose
  const tcol = [A, mix(A, cream, 0.35), B, mix(B, cream, 0.3), gold, goldHi, mix(B, sep, 0.3)];
  g.fillStyle = mix(sep, parch, 0.35); g.beginPath(); g.arc(cx, W / 2, R, Math.PI, TAU); g.arc(cx, W / 2, R - 9 * u, TAU, Math.PI, true); g.fill();
  pC_tess(g, cx, W / 2, R - 9 * u, R - 0.6 * u, 3, Math.PI, TAU, tcol, r);
  g.strokeStyle = gold; g.lineWidth = 0.9 * u; g.beginPath(); g.arc(cx, W / 2, R - 9.6 * u, Math.PI, TAU); g.stroke();
  // a small rosette window in the arch
  const ry = W / 2 - R * 0.42;
  g.fillStyle = mix(B, sep, 0.25); disc(g, cx, ry, 8 * u);
  for (let i = 0; i < 8; i++) { g.save(); g.translate(cx, ry); g.rotate((i * TAU) / 8); g.beginPath(); g.ellipse(0, -4 * u, 1.8 * u, 3.6 * u, 0, 0, TAU); g.fillStyle = i % 2 ? goldHi : mix(A, cream, 0.3); g.fill(); g.restore(); }
  g.fillStyle = gold; disc(g, cx, ry, 1.8 * u); g.strokeStyle = gold; g.lineWidth = 0.8 * u; ring(g, cx, ry, 8 * u);

  // the halo: gold rims, a mosaic band, a floral wheel
  g.fillStyle = mix(sep, B, 0.3); disc(g, cx, hy, HR + 1.6 * u);
  pC_tess(g, cx, hy, HR * 0.8, HR, 3, 0, TAU, [B, mix(B, cream, 0.25), mix(B, sep, 0.25), gold, goldHi, mix(A, cream, 0.2)], r);
  const ig = g.createRadialGradient(cx, hy - HR * 0.2, HR * 0.1, cx, hy, HR * 0.8);
  ig.addColorStop(0, mix(cream, B, 0.25)); ig.addColorStop(1, mix(B, cream, 0.35));
  g.fillStyle = ig; disc(g, cx, hy, HR * 0.8);
  for (let i = 0; i < 18; i++) {
    g.save(); g.translate(cx, hy); g.rotate((i * TAU) / 18);
    g.beginPath(); g.moveTo(0, -HR * 0.3); g.bezierCurveTo(HR * 0.1, -HR * 0.45, HR * 0.08, -HR * 0.68, 0, -HR * 0.77); g.bezierCurveTo(-HR * 0.08, -HR * 0.68, -HR * 0.1, -HR * 0.45, 0, -HR * 0.3);
    g.fillStyle = i % 2 ? mix(A, cream, 0.15) : mix(B, sep, 0.12); g.fill(); g.strokeStyle = goldLo; g.lineWidth = 0.6 * u; g.stroke();
    g.beginPath(); g.moveTo(0, -HR * 0.36); g.lineTo(0, -HR * 0.7); g.strokeStyle = alpha(goldHi, 0.8); g.lineWidth = 0.4 * u; g.stroke();
    g.fillStyle = goldHi; disc(g, 0, -HR * 0.785, 0.9 * u);
    g.restore();
  }
  g.strokeStyle = gold; g.lineWidth = 1.1 * u; ring(g, cx, hy, HR * 0.8); ring(g, cx, hy, HR + 0.6 * u);
  g.strokeStyle = sep; g.lineWidth = 0.6 * u; ring(g, cx, hy, HR + 1.6 * u);
  g.lineWidth = 0.5 * u; g.strokeStyle = goldLo; ring(g, cx, hy, HR * 0.3);

  // whiplash ribbons of smoke flowing out of the flame like long hair, curling at the ends
  const ft = hy + W * 0.56;
  for (let k = 5; k >= 0; k--) for (const sg of [-1, 1]) {
    const p = [[cx + sg * 1.5 * u, ft], [cx + sg * W * (0.02 + 0.03 * k), ft + H * (0.05 + 0.004 * k)], [cx + sg * W * (0.46 - 0.015 * k), ft + H * (0.0 + 0.01 * k)], [cx + sg * W * (0.3 - 0.035 * k), ft + H * (0.075 + 0.012 * k)]];
    pC_ribbon(g, p, (4.5 - k * 0.45) * u, 0.7 * u);
    g.fillStyle = k % 2 ? mix(B, cream, 0.2 + k * 0.04) : mix(A, cream, 0.15 + k * 0.03); g.fill(); g.strokeStyle = sep; g.lineWidth = 0.5 * u; g.stroke();
    const e = p[3], d = pC_bz(p, 0.97), ang = Math.atan2(e[1] - d[1], e[0] - d[0]);
    g.strokeStyle = k % 2 ? mix(B, sep, 0.3) : gold; g.lineWidth = 0.8 * u;
    pC_curl(g, e[0] + Math.cos(ang + sg * 1.57) * 2.6 * u, e[1] + Math.sin(ang + sg * 1.57) * 2.6 * u, 2.6 * u, 1.1, sg, ang - sg * 1.57 + Math.PI);
  }
  g.fillStyle = goldHi;
  for (let i = 0; i < 26; i++) { const a2 = r() * Math.PI, d2 = W * (0.12 + r() * 0.3); disc(g, cx + Math.cos(a2) * d2 * (r() < 0.5 ? -1 : 1), ft + H * 0.02 + Math.sin(a2) * H * 0.06, (0.5 + r() * 0.6) * u); }

  pC_rose(g, cx, H * 0.632, 5.5 * u, mix(A, cream, 0.3), mix(B, cream, 0.1), sep, gold, 0.5 * u);
  for (const sg of [-1, 1]) pC_leaf(g, cx + sg * 4 * u, H * 0.636, 9 * u, 2.6 * u, sg < 0 ? Math.PI - 0.25 : 0.25, mix(A, cream, 0.1), sep, 0.5 * u);
  // whiplash stems with leaves, roses and lilies, crossing the halo's sides
  const stemCol = mix(A, sep, 0.4), leafCol = mix(A, cream, 0.1), leaf2 = mix(A, sep, 0.15);
  for (const sg of [-1, 1]) {
    const X = (f) => cx + sg * f * W;
    const p = [[X(0.27), H * 0.66], [X(0.52), H * 0.5], [X(0.24), H * 0.3], [X(0.29), H * 0.125]];
    const p2 = [[X(0.27), H * 0.66], [X(0.12), H * 0.6], [X(0.44), H * 0.58], [X(0.33), H * 0.47]];
    const p3 = [[X(0.27), H * 0.66], [X(0.45), H * 0.62], [X(0.3), H * 0.2], [X(0.1), H * 0.15]];
    for (const [pp, w0] of [[p3, 1.8], [p2, 2.6], [p, 3.8]]) { pC_ribbon(g, pp, w0 * u, 0.7 * u); g.fillStyle = stemCol; g.fill(); g.strokeStyle = sep; g.lineWidth = 0.55 * u; g.stroke(); }
    for (const [t, side, len] of [[0.1, 1, 16], [0.24, -1, 14], [0.4, 1, 13], [0.56, -1, 12], [0.72, 1, 10], [0.86, -1, 8]]) {
      const a = pC_bz(p, t), b = pC_bz(p, t + 0.02), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      pC_leaf(g, a[0], a[1], len * u, 3.8 * u, ang - side * sg * 0.95, side > 0 ? leafCol : leaf2, sep, 0.55 * u);
    }
    g.strokeStyle = stemCol; g.lineWidth = 0.8 * u;
    let q = pC_bz(p, 0.33); pC_curl(g, q[0] + sg * 5 * u, q[1], 4.5 * u, 1.4, sg, Math.PI);
    q = pC_bz(p3, 0.55); pC_curl(g, q[0] - sg * 4 * u, q[1], 3.5 * u, 1.4, -sg, 0);
    const e = p[3]; pC_lily(g, e[0], e[1], 11 * u, sg * 0.3, mix(cream, A, 0.1), mix(B, cream, 0.35), sep, gold, 0.55 * u);
    const e3 = p3[3]; pC_lily(g, e3[0], e3[1], 7 * u, -sg * 0.5, mix(cream, B, 0.15), mix(A, cream, 0.3), sep, gold, 0.5 * u);
    const e2 = p2[3]; pC_rose(g, e2[0], e2[1], 7.5 * u, mix(A, cream, 0.25), mix(B, cream, 0.1), sep, gold, 0.55 * u);
  }

  // Sendy, flat litho colour with a contour line and soft shading
  const sx = cx, sy = hy + W * 0.005, s = W * 0.6;
  sendy(g, sx, sy, s, { style: "flat", mood: "happy", arms: [0.95, 0.95], line: sep, lw: 1.1 * u, pal: { body: "#a6dd34", limb: "#a9df38", hand: "#c4ee52", fin: "#86bb2a", ring: "#5b7a22", flame: "#f0902a", flameHi: "#ffd060" } });
  const P = sendyParts({ mood: "happy", arms: [0.95, 0.95] });
  g.save(); g.translate(sx, sy); g.scale(s, s); g.clip(P.body);
  const sh = g.createLinearGradient(-0.33, -0.3, 0.33, 0.4); sh.addColorStop(0, "rgba(255,255,220,0.35)"); sh.addColorStop(0.55, "rgba(255,255,220,0)"); sh.addColorStop(1, "rgba(40,60,10,0.28)");
  g.fillStyle = sh; g.fillRect(-0.5, -0.6, 1, 1.2);
  g.restore();
  g.save(); g.translate(sx, sy); g.scale(s, s);
  pC_face(g, P, { white: "#fffaf0", pupil: "#1a120c", glint: "#ffffff", brow: sep, cheek: "#f0889c", mouth: "#2a1010", tongue: "#f07898", line: sep, lw: 0.014 });
  g.restore();

  // the title panel
  const py0 = H * 0.66, py1 = H * 0.835, px0 = m + 5 * u, px1 = W - m - 5 * u;
  const tp = new Path2D(); tp.moveTo(px0, py0 + 8 * u); tp.quadraticCurveTo(cx, py0 - 8 * u, px1, py0 + 8 * u); tp.lineTo(px1, py1 - 5 * u); tp.quadraticCurveTo(cx, py1 + 4 * u, px0, py1 - 5 * u); tp.closePath();
  g.fillStyle = mix(sep, B, 0.2); g.fill(tp);
  g.save(); g.clip(tp);
  const pg = g.createLinearGradient(0, py0, 0, py1); pg.addColorStop(0, mix(B, cream, 0.3)); pg.addColorStop(1, mix(B, sep, 0.3));
  g.fillStyle = pg; g.fillRect(px0, py0 - 10 * u, px1 - px0, py1 - py0 + 20 * u);
  g.strokeStyle = alpha(goldHi, 0.25); g.lineWidth = 0.4 * u;
  for (let i = -10; i < 30; i++) { const x = px0 + i * 4 * u; seg(g, x, py0 - 10 * u, x + 30 * u, py1 + 10 * u); }
  g.restore();
  g.strokeStyle = gold; g.lineWidth = 1.2 * u; g.stroke(tp); g.strokeStyle = sep; g.lineWidth = 0.5 * u; g.stroke(tp);
  // lettering: tall flowing serif, each letter on an arching baseline
  const word = "SENDY", ty = (py0 + py1) / 2 + 1 * u, step = (px1 - px0 - 8 * u) / word.length;
  for (let i = 0; i < word.length; i++) {
    const lx = px0 + 4 * u + step * (i + 0.5), off = Math.cos(((i - 2) / 2) * 0.9) * -3 * u;
    g.save(); g.translate(lx, ty + off); g.rotate((i - 2) * 0.05); g.scale(1, 1.75);
    g.font = `italic 700 ${step * 1.18}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineJoin = "round"; g.strokeStyle = sep; g.lineWidth = 2.4 * u / 1.3; g.strokeText(word[i], 0, 0);
    const lg2 = g.createLinearGradient(0, -step * 0.5, 0, step * 0.5); lg2.addColorStop(0, goldHi); lg2.addColorStop(1, gold);
    g.fillStyle = lg2; g.fillText(word[i], 0, 0);
    g.restore();
  }
  // whiplash flourish under the word, and corner curls
  g.strokeStyle = goldHi; g.lineWidth = 0.9 * u; g.lineCap = "round";
  g.beginPath(); g.moveTo(px0 + 6 * u, py1 - 9 * u); g.bezierCurveTo(cx - 20 * u, py1 - 2 * u, cx + 10 * u, py1 - 16 * u, px1 - 6 * u, py1 - 8 * u); g.stroke();
  pC_curl(g, px0 + 9 * u, py0 + 9 * u, 3.5 * u, 1.3, 1, Math.PI); pC_curl(g, px1 - 9 * u, py0 + 9 * u, 3.5 * u, 1.3, -1, 0);
  // the tail: mosaic arch and a roundel
  const ty2 = H - W / 2;
  g.fillStyle = mix(sep, parch, 0.35); g.beginPath(); g.arc(cx, ty2, R, 0, Math.PI); g.arc(cx, ty2, R - 9 * u, Math.PI, 0, true); g.fill();
  pC_tess(g, cx, ty2, R - 9 * u, R - 0.6 * u, 3, 0, Math.PI, tcol, r);
  g.strokeStyle = gold; g.lineWidth = 0.9 * u; g.beginPath(); g.arc(cx, ty2, R - 9.6 * u, 0, Math.PI); g.stroke();
  const ry2 = ty2 + R * 0.4;
  g.fillStyle = mix(A, sep, 0.25); disc(g, cx, ry2, 7.5 * u);
  for (let i = 0; i < 6; i++) { g.save(); g.translate(cx, ry2); g.rotate((i * TAU) / 6); g.beginPath(); g.ellipse(0, -3.6 * u, 1.7 * u, 3.3 * u, 0, 0, TAU); g.fillStyle = i % 2 ? goldHi : mix(B, cream, 0.3); g.fill(); g.restore(); }
  g.fillStyle = gold; disc(g, cx, ry2, 1.6 * u); g.strokeStyle = gold; g.lineWidth = 0.8 * u; ring(g, cx, ry2, 7.5 * u);
  pC_grain(g, W, H, r, u, 900, 0.06, 0.06);
  g.restore();
  // gold edge lines round the panel
  g.strokeStyle = gold; g.lineWidth = 1.3 * u; g.stroke(panel);
  g.strokeStyle = alpha(frameDark ? goldHi : goldLo, 0.7); g.lineWidth = 0.5 * u;
  g.save(); g.translate(cx, H / 2); g.scale((W - 2 * m + 5 * u) / (W - 2 * m), (H - 2 * m + 5 * u) / (H - 2 * m)); g.translate(-cx, -H / 2); g.stroke(panel); g.restore();
}


// ---------------------------------------------------------------- Fauvism
// Sendy over his on-model flat shape, painted in loose strokes with complementary shadows
function pC_fauveSendy(g, x, y, s, lean, r, u, hot) {
  const o = { style: "flat", mood: "grin", arms: [1.0, 2.45], lean, line: "#1b2a9e", lw: 1.7 * u,
    pal: { body: "#9fe023", limb: "#a6e22a", hand: "#d8f53a", fin: "#2fae4a", ring: "#3a3ab0", flame: "#ff7a1a", flameHi: "#ffe03a" } };
  sendy(g, x, y, s, o);
  const P = sendyParts(o);
  g.save(); g.translate(x, y); g.rotate(lean); g.scale(s, s); g.lineCap = "round";
  g.save(); g.clip(P.body);
  for (let i = 0; i < 55; i++) {
    const px = -0.34 + r() * 0.68, py = -0.5 + r() * 1.0, lit = -px * 1.4 - py * 0.7 + (r() - 0.5) * 0.3;
    const shade = px > 0.14 || py > 0.36;
    const col = lit > 0.3 ? (r() < 0.5 ? "#e8ff5a" : "#fff27a") : shade && lit < -0.15 ? (r() < 0.5 ? "#3a52d8" : "#7a3ad0") : lit < 0 ? (r() < 0.5 ? "#6fcc2a" : "#3fb85a") : (r() < 0.5 ? "#a8e828" : "#c4f03a");
    pC_brush(g, px, py, 0.17, 0.085, Math.atan2(py, px) + Math.PI / 2, col, r);
  }
  g.restore();
  for (const h of P.hands) { g.save(); g.clip(h.path); for (let i = 0; i < 6; i++) pC_brush(g, h.x + (r() - 0.5) * 0.1, h.y + (r() - 0.5) * 0.1, 0.06, 0.03, r() * 3, r() < 0.5 ? "#f6ff6a" : "#7ac02a", r); g.restore(); }
  if (P.flame) { g.save(); g.clip(P.flame); for (let i = 0; i < 16; i++) pC_brush(g, (r() - 0.5) * 0.14, 0.62 + r() * 0.36, 0.1, 0.035, Math.PI / 2 + (r() - 0.5) * 0.4, [hot.yel, hot.org, hot.ver, "#ffb0d0"][Math.floor(r() * 4)], r); g.restore(); }
  g.strokeStyle = "#1b2a9e"; g.lineWidth = 0.03; g.stroke(P.body);
  g.strokeStyle = alpha(hot.ver, 0.75); g.lineWidth = 0.012; g.save(); g.translate(0.012, 0.006); g.stroke(P.body); g.restore();
  pC_face(g, P, { white: "#fffdf2", pupil: "#141a5a", glint: "#ffffff", brow: "#1b2a9e", cheek: "#ff4f8a", mouth: "#5a0a2a", tongue: "#ff6aa0", line: "#1b2a9e", lw: 0.022, mouthLine: "#1b2a9e" });
  g.restore();
}
// a little painted house: front wall, shaded side wall, roof, windows
function pC_house(g, x, base, w, h, wall, roof, side, r, u, line) {
  const sw = w * 0.35, rh = h * (0.45 + r() * 0.25);
  g.save(); g.translate(x, base); g.rotate((r() - 0.5) * 0.12); g.translate(-x, -base);
  g.lineJoin = "round"; g.lineCap = "round";
  const fr = pC_P([[x, base], [x, base - h], [x + w, base - h], [x + w, base]]);
  const sd = pC_P([[x + w, base], [x + w, base - h], [x + w + sw, base - h - sw * 0.4], [x + w + sw, base - sw * 0.4]]);
  const rf = pC_P([[x - 1.5 * u, base - h], [x + w / 2, base - h - rh], [x + w + 1.5 * u, base - h]]);
  const rs = pC_P([[x + w / 2, base - h - rh], [x + w + sw + 1 * u, base - h - sw * 0.4], [x + w + 1.5 * u, base - h]]);
  pC_paint(g, fr, [wall, mix(wall, "#ffffff", 0.3), mix(wall, "#ff8f60", 0.25)], r, u, 7, 1.4, 10 * u, 4.5 * u, [x, base - h, x + w, base]);
  pC_paint(g, sd, [side, mix(side, "#000000", 0.2)], r, u, 4, 1.6, 9 * u, 4 * u, [x + w, base - h - sw, x + w + sw, base]);
  pC_paint(g, rf, [roof, mix(roof, "#ffffff", 0.25), mix(roof, "#ffd21e", 0.3)], r, u, 6, 0.6, 10 * u, 4 * u, [x - 2 * u, base - h - rh, x + w + 2 * u, base - h]);
  g.fillStyle = mix(roof, "#000000", 0.3); g.fill(rs);
  const nwin = w > 16 * u ? 2 : 1;
  for (let k = 0; k < nwin; k++) { const wx = x + w * (nwin === 1 ? 0.5 : 0.28 + k * 0.44); pC_brush(g, wx, base - h * 0.62, 3.5 * u, 3.4 * u, 1.57, r() < 0.4 ? "#ffe03a" : "#1b2a9e", r); }
  pC_brush(g, x + w * 0.45, base - h * 0.18, h * 0.3, 3 * u, 1.57, line, r);
  g.strokeStyle = line; g.lineWidth = 1.1 * u;
  path(g, [[x + (r() - 0.5) * u, base], [x, base - h], [x + w / 2, base - h - rh], [x + w + sw + 1 * u, base - h - sw * 0.4], [x + w + sw, base - sw * 0.4]], false); g.stroke();
  seg(g, x + w, base - h, x + w + (r() - 0.5) * u, base);
  g.restore();
}
function pC_fauve(g, W, H, c, r) {
  const u = W / 120, cx = W / 2;
  const hot = { org: "#ff7a1a", mag: "#ff2e88", ver: "#e8341c", cob: "#2340d0", emer: "#12a058", yel: "#ffd21e", vio: "#7a2ad0", tur: "#18c8b8", pink: "#ff8fb0" };
  const I1 = c.ink, I2 = c.ink2, line = "#1b2a9e";
  // sky in hot bands
  const bands = [
    [0, 0.14, [mix(I2, hot.tur, 0.3), mix(I2, "#ffffff", 0.25), hot.tur, mix(I2, hot.cob, 0.25)]],
    [0.12, 0.27, [hot.yel, mix(hot.yel, "#ffffff", 0.4), hot.org, mix(I2, hot.yel, 0.5)]],
    [0.25, 0.39, [hot.org, hot.pink, hot.mag, mix(hot.org, hot.yel, 0.5)]],
    [0.37, 0.52, [mix(c.base, hot.mag, 0.5), hot.vio, mix(c.base, hot.vio, 0.35), hot.mag]],
  ];
  for (const [a, b, cols] of bands) {
    const p = new Path2D(); const ya = a ? H * a : -8 * u; p.moveTo(0, ya); for (let x = 0; x <= W + 6 * u; x += 6 * u) p.lineTo(x, ya + Math.sin(x * 0.07 + a * 9) * 3 * u); p.lineTo(W, H * b + 4 * u); p.lineTo(0, H * b + 4 * u); p.closePath();
    pC_paint(g, p, cols, r, u, 82, 0.08, 25 * u, 8.5 * u, [-6 * u, H * a - 4 * u, W + 6 * u, H * b + 6 * u]);
  }
  // the sun, ringed in its complement
  const sux = W * 0.74, suy = H * 0.15, sr = W * 0.14;
  g.lineCap = "round";
  for (let i = 0; i < 34; i++) { const a = (i / 34) * TAU + r() * 0.2, k = 1.3 + r() * 0.6; pC_brush(g, sux + Math.cos(a) * sr * k, suy + Math.sin(a) * sr * k, 13 * u, 5.5 * u, a + Math.PI / 2 + (r() - 0.5) * 0.6, [hot.ver, '#fff2a0', hot.pink, hot.yel, hot.org][Math.floor(r() * 5)], r); }
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; pC_brush(g, sux + Math.cos(a) * sr * 1.02, suy + Math.sin(a) * sr * 1.02, 9 * u, 3.6 * u, a + Math.PI / 2, i % 3 ? hot.emer : hot.tur, r); }
  { const p = new Path2D(); p.arc(sux, suy, sr * 0.95, 0, TAU); pC_paint(g, p, [hot.yel, hot.org, "#fff08a", hot.ver], r, u, 22, 0.6, 12 * u, 5 * u, [sux - sr, suy - sr, sux + sr, suy + sr]); }
  // far hills in the deck colour and violet
  const hill = (y0, amp, fr, ph) => { const p = new Path2D(); p.moveTo(0, H); p.lineTo(0, y0); for (let x = 0; x <= W + 4 * u; x += 4 * u) p.lineTo(x, y0 - Math.abs(Math.sin(x * fr + ph)) * amp); p.lineTo(W + 4 * u, H); p.closePath(); return p; };
  const h1 = hill(H * 0.5, H * 0.06, 0.012 / u * 2, 0.5);
  pC_paint(g, h1, [mix(c.base, hot.vio, 0.45), mix(c.base, hot.cob, 0.45), hot.vio, mix(c.base, hot.mag, 0.3)], r, u, 60, -0.3, 22 * u, 8 * u, [0, H * 0.42, W, H * 0.6]);
  g.strokeStyle = hot.cob; g.lineWidth = 1.8 * u; g.beginPath(); for (let x = 0; x <= W; x += 4 * u) { const yy = H * 0.5 - Math.abs(Math.sin(x * 0.024 / u + 0.5)) * H * 0.06; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke();
  const h2 = hill(H * 0.575, H * 0.05, 0.02 / u * 2, 2.1);
  pC_paint(g, h2, [mix(I1, hot.emer, 0.45), hot.emer, mix(I1, hot.yel, 0.4), mix(hot.emer, hot.cob, 0.4)], r, u, 55, 0.3, 22 * u, 8 * u, [0, H * 0.5, W, H * 0.66]);
  g.strokeStyle = hot.ver; g.lineWidth = 1.4 * u; g.beginPath(); for (let x = 0; x <= W; x += 4 * u) { const yy = H * 0.575 - Math.abs(Math.sin(x * 0.04 / u + 2.1)) * H * 0.05; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke();
  // a vermilion field strip
  const fld = new Path2D(); fld.moveTo(0, H * 0.615); fld.quadraticCurveTo(cx, H * 0.585, W, H * 0.62); fld.lineTo(W, H * 0.7); fld.lineTo(0, H * 0.7); fld.closePath();
  pC_paint(g, fld, [hot.ver, hot.org, hot.mag, mix(hot.ver, hot.yel, 0.4)], r, u, 40, 0.4, 20 * u, 7 * u, [0, H * 0.58, W, H * 0.7]);
  // Send Town: two rows of houses, and a tower with the SEND coin
  const walls = [hot.yel, hot.pink, hot.tur, "#ffe0a0", mix(I2, "#ffffff", 0.3), mix(I1, "#ffffff", 0.35)], roofs = [hot.ver, hot.cob, hot.mag, hot.emer, hot.vio];
  const towerX = W * 0.66;
  g.fillStyle = hot.org; g.fillRect(towerX, H * 0.53, 11 * u, H * 0.14); g.fillStyle = hot.vio; g.fillRect(towerX + 11 * u, H * 0.535, 4 * u, H * 0.135);
  g.fillStyle = hot.cob; poly(g, [[towerX - 2 * u, H * 0.53], [towerX + 6.5 * u, H * 0.49], [towerX + 15 * u, H * 0.53]]);
  coin(g, towerX + 5.5 * u, H * 0.555, 4 * u, u);
  for (const [base, hmin, cnt] of [[H * 0.69, 14, 7], [H * 0.775, 20, 6]]) {
    let x = -8 * u + r() * 6 * u;
    for (let k = 0; k < cnt && x < W; k++) {
      const w = (14 + r() * 10) * u, h = (hmin + r() * 10) * u, wl = walls[Math.floor(r() * walls.length)];
      let rf = roofs[Math.floor(r() * roofs.length)];
      pC_house(g, x, base + (r() - 0.5) * 3 * u, w, h, wl, rf, mix(wl, r() < 0.5 ? hot.vio : hot.cob, 0.55), r, u, line);
      x += w + (1 + r() * 6) * u;
    }
  }
  // foreground: a winding road, grass, a tree, a board on the road
  const gr = new Path2D(); gr.rect(0, H * 0.785, W, H * 0.22);
  pC_paint(g, gr, [mix(I1, hot.emer, 0.35), hot.emer, mix(I1, hot.yel, 0.35), "#1f7a40"], r, u, 75, -1.0, 18 * u, 7 * u, [0, H * 0.78, W, H]);
  const road = new Path2D(); road.moveTo(W * 0.44, H * 0.785); road.lineTo(W * 0.56, H * 0.785); road.quadraticCurveTo(W * 0.85, H * 0.87, W * 0.8, H); road.lineTo(W * 0.15, H); road.quadraticCurveTo(W * 0.3, H * 0.86, W * 0.44, H * 0.785); road.closePath();
  pC_paint(g, road, ["#ff9a6a", hot.pink, "#ffc070", mix(hot.pink, hot.cob, 0.35)], r, u, 50, 0.1, 20 * u, 7 * u, [0, H * 0.78, W, H]);
  g.save(); g.lineJoin = 'round'; g.strokeStyle = alpha(hot.cob, 0.9); g.lineWidth = 2.6 * u; g.stroke(road); g.strokeStyle = alpha(hot.vio, 0.8); g.lineWidth = 1 * u; g.translate(1.2 * u, 0.6 * u); g.stroke(road); g.restore();
  g.fillStyle = hot.ver; for (let i = 0; i < 40; i++) { const x = r() * W, y = H * (0.8 + r() * 0.15); if (g.isPointInPath(road, x, y)) continue; disc(g, x, y, (0.8 + r()) * u); }
  // the tree
  const tx = W * 0.14, ty = H * 0.74;
  g.lineCap = "round"; g.strokeStyle = hot.ver; g.lineWidth = 5 * u; seg(g, tx, H * 0.86, tx + 2 * u, ty); g.strokeStyle = hot.vio; g.lineWidth = 2 * u; seg(g, tx + 2 * u, H * 0.86, tx + 3.5 * u, ty);
  for (let i = 0; i < 46; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 15 * u; pC_brush(g, tx + Math.cos(a) * d * 1.2, ty - 6 * u + Math.sin(a) * d, 11 * u, 5 * u, a + Math.PI / 2 + (r() - 0.5), [hot.emer, mix(I1, hot.emer, 0.3), hot.cob, hot.yel, '#1f7a40'][Math.floor(r() * 5)], r); }
  board(g, W * 0.52, H * 0.885, 30 * u, -0.25, mix(I2, hot.mag, 0.3), u);
  // Sendy, painted, flying over the town
  pC_fauveSendy(g, W * 0.44, H * 0.305, W * 0.6, 0.14, r, u, hot);
  // canvas weave
  g.fillStyle = "rgba(255,255,255,0.08)"; for (let y = 0; y < H; y += 1.8 * u) g.fillRect(0, y, W, 0.45 * u);
  g.fillStyle = "rgba(0,0,0,0.07)"; for (let x = 0; x < W; x += 1.8 * u) g.fillRect(x, 0, 0.45 * u, H);
  pC_grain(g, W, H, r, u, 300, 0.08, 0.1);
}

// ---------------------------------------------------------------- Cubism
// a torn paper scrap: a jagged-edged rectangle (local coords, centred)
function pC_torn(g, w, h, r, u) {
  const pts = [], st = 2.5 * u;
  for (let x = -w / 2; x < w / 2; x += st) pts.push([x, -h / 2 + (r() - 0.5) * 1.4 * u]);
  for (let y = -h / 2; y < h / 2; y += st) pts.push([w / 2 + (r() - 0.5) * 1.4 * u, y]);
  for (let x = w / 2; x > -w / 2; x -= st) pts.push([x, h / 2 + (r() - 0.5) * 1.4 * u]);
  for (let y = h / 2; y > -h / 2; y -= st) pts.push([-w / 2 + (r() - 0.5) * 1.4 * u, y]);
  return pC_P(pts);
}
// a triangle facet with passage shading and the odd hatched patch
function pC_facet(g, t, col, dk, r, u) {
  const [a, b, c2] = t, mx = (b[0] + c2[0]) / 2, my = (b[1] + c2[1]) / 2;
  const gr = g.createLinearGradient(a[0], a[1], mx, my);
  gr.addColorStop(0, light(col, 0.22)); gr.addColorStop(0.55, col); gr.addColorStop(1, dark(col, 0.3));
  path(g, t); g.fillStyle = gr; g.fill();
  if (r() < 0.35) {
    g.save(); path(g, t); g.clip(); g.strokeStyle = alpha(r() < 0.5 ? dk : "#f4ead2", 0.2); g.lineWidth = 0.7 * u;
    const ang = r() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang), cx = (a[0] + b[0] + c2[0]) / 3, cy = (a[1] + b[1] + c2[1]) / 3;
    g.beginPath(); for (let k = -20; k <= 20; k++) { const ox = -sa * k * 1.8 * u, oy = ca * k * 1.8 * u; g.moveTo(cx + ox - ca * 9 * u, cy + oy - sa * 9 * u); g.lineTo(cx + ox + ca * 9 * u, cy + oy + sa * 9 * u); } g.stroke();
    g.restore();
  }
  g.strokeStyle = alpha(dk, 0.55 + r() * 0.3); g.lineWidth = (0.5 + r() * 0.7) * u;
  const e = Math.floor(r() * 3), p0 = t[e], p1 = t[(e + 1) % 3]; seg(g, p0[0], p0[1], p1[0], p1[1]);
}
function pC_cubism(g, W, H, c, r) {
  const u = W / 120, cx = W / 2;
  const pal = ["#b8904f", "#7a5c3a", "#948f80", "#cdbf9e", "#5a4630", "#a8966c", "#6c6a58"].map((x) => mix(x, c.base, 0.3));
  const dk = mix("#2a2018", c.base, 0.2);
  const acc = mix(c.ink, "#b08a50", 0.5), acc2 = mix(c.ink2, "#9a978c", 0.6);
  // the ground: a warm grey-ochre wash
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, pal[5]); bg.addColorStop(0.5, pal[1]); bg.addColorStop(1, pal[6]);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // overlapping planes, each lit on one edge and shaded on the other, edges only partly drawn
  for (let i = 0; i < 78; i++) {
    const rad = Math.pow(r(), 0.8), ang0 = r() * TAU, x = W / 2 + Math.cos(ang0) * rad * W * 0.75, y = H * 0.45 + Math.sin(ang0) * rad * H * 0.55, w = (12 + r() * 34) * u, h = (18 + r() * 60) * u, a = [0, 0.1, -0.12, 0.78, -0.6][Math.floor(r() * 5)] + (r() - 0.5) * 0.1;
    const pick = r(), col = pick < 0.05 ? acc : pick < 0.09 ? acc2 : pal[Math.floor(r() * pal.length)];
    g.save(); g.translate(x, y); g.rotate(a);
    const sk = (r() - 0.5) * w * 0.5, q = [[-w / 2 + sk, -h / 2], [w / 2 + sk, -h / 2], [w / 2 - sk, h / 2], [-w / 2 - sk, h / 2]];
    const gr = g.createLinearGradient(-w / 2, 0, w / 2, 0); const flip = r() < 0.5;
    gr.addColorStop(0, alpha(flip ? light(col, 0.25) : dark(col, 0.3), 0.88)); gr.addColorStop(0.6, alpha(col, 0.75)); gr.addColorStop(1, alpha(flip ? dark(col, 0.25) : light(col, 0.2), 0.55));
    path(g, q); g.fillStyle = gr; g.fill();
    g.strokeStyle = alpha(dk, 0.6); g.lineWidth = (0.5 + r() * 0.6) * u; const e = Math.floor(r() * 4);
    g.beginPath(); g.moveTo(q[e][0], q[e][1]); g.lineTo(q[(e + 1) % 4][0], q[(e + 1) % 4][1]); if (r() < 0.5) g.lineTo(q[(e + 2) % 4][0], q[(e + 2) % 4][1]); g.stroke();
    if (r() < 0.25) { g.save(); path(g, q); g.clip(); g.strokeStyle = alpha(dk, 0.18); g.lineWidth = 0.6 * u; g.beginPath(); for (let k = -h; k < h; k += 1.8 * u) { g.moveTo(-w, k); g.lineTo(w, k + w * 0.6); } g.stroke(); g.restore(); }
    g.restore();
  }
  // fragments of arcs
  g.strokeStyle = alpha(dk, 0.55); g.lineWidth = 0.8 * u;
  for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(r() * W, r() * H, (8 + r() * 26) * u, r() * TAU, r() * TAU + 1 + r() * 1.5); g.stroke(); }
  // newsprint scrap
  g.save(); g.translate(W * 0.36, H * 0.16); g.rotate(-0.13);
  const nw = W * 0.62, nh = H * 0.13, np = pC_torn(g, nw, nh, r, u);
  g.fillStyle = "rgba(0,0,0,0.25)"; g.save(); g.translate(1 * u, 1.2 * u); g.fill(np); g.restore();
  g.fillStyle = mix("#e3d9bf", c.base, 0.08); g.fill(np);
  g.save(); g.clip(np);
  g.font = `700 ${6.5 * u}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#2a2420"; g.fillText("SEND TOWN", 0, -nh / 2 + 6 * u);
  g.fillStyle = "#2a2420"; g.fillRect(-nw / 2 + 3 * u, -nh / 2 + 10.5 * u, nw - 6 * u, 0.5 * u); g.fillRect(-nw / 2 + 3 * u, -nh / 2 + 11.6 * u, nw - 6 * u, 0.25 * u);
  const colW = (nw - 8 * u) / 3;
  for (let k = 0; k < 3; k++) { const x0 = -nw / 2 + 4 * u + k * (colW + 0.5 * u); for (let y = -nh / 2 + 14 * u; y < nh / 2 - 2 * u; y += 1.9 * u) { if (r() < 0.08) continue; g.fillStyle = "rgba(40,34,30,0.75)"; g.fillRect(x0, y, colW * (r() < 0.15 ? 0.4 + r() * 0.4 : 0.92), 0.8 * u); } }
  g.fillStyle = "#e3d9bf"; g.fillRect(nw * 0.08, -nh / 2 + 15 * u, colW * 0.9, 13 * u); g.strokeStyle = "rgba(40,34,30,0.6)"; g.lineWidth = 0.4 * u;
  for (let k = 0; k < 14; k++) seg(g, nw * 0.08 + k * colW * 0.065, -nh / 2 + 15 * u, nw * 0.08 + k * colW * 0.065 - 4 * u, -nh / 2 + 28 * u);
  g.restore(); g.restore();
  // wood-grain scrap
  g.save(); g.translate(W * 0.7, H * 0.63); g.rotate(0.38);
  const ww = W * 0.5, wh = H * 0.075; const wp = pC_torn(g, ww, wh, r, u);
  g.fillStyle = "rgba(0,0,0,0.25)"; g.save(); g.translate(1 * u, 1.2 * u); g.fill(wp); g.restore();
  g.fillStyle = mix("#9a6a3a", c.base, 0.1); g.fill(wp); g.save(); g.clip(wp); g.strokeStyle = "rgba(60,30,10,0.55)"; g.lineWidth = 0.5 * u;
  for (let k = 0; k < 16; k++) { const y0 = -wh / 2 + (k / 16) * wh; g.beginPath(); for (let x = -ww / 2; x <= ww / 2; x += 2 * u) { const yy = y0 + Math.sin(x / (9 * u) + k * 0.6) * 1.4 * u + Math.exp(-((x - ww * 0.15) ** 2) / (80 * u * u)) * 3 * u * Math.sign(k - 8); x === -ww / 2 ? g.moveTo(x, yy) : g.lineTo(x, yy); } g.stroke(); }
  g.fillStyle = "rgba(60,30,10,0.6)"; oval(g, ww * 0.15, 0, 3 * u, 1.6 * u); g.fill();
  g.restore(); g.restore();
  // charcoal lines and a big circle behind
  g.strokeStyle = alpha(dk, 0.45); g.lineWidth = 0.7 * u;
  for (let i = 0; i < 4; i++) { const x = r() * W, a = 1.2 + r() * 0.7; seg(g, x - Math.cos(a) * H, H * 0.5 - Math.sin(a) * H, x + Math.cos(a) * H, H * 0.5 + Math.sin(a) * H); }
  const SX = cx, SY = H * 0.43, S = W * 0.72;
  g.fillStyle = alpha(dk, 0.28); g.beginPath(); g.arc(SX + 0.05 * S, SY - 0.02 * S, W * 0.43, -Math.PI / 2 + 0.4, Math.PI / 2 + 0.4); g.fill();
  g.strokeStyle = dk; g.lineWidth = 1.2 * u; ring(g, SX + 0.05 * S, SY - 0.02 * S, W * 0.43); ring(g, SX + 0.08 * S, SY - 0.02 * S, W * 0.36);
  // the board, split into planes seen from two sides
  g.save(); g.translate(W * 0.45, H * 0.705); g.rotate(-0.4);
  const bl = W * 0.78, bw = W * 0.19, deck = new Path2D(); deck.roundRect(-bl / 2, -bw / 2, bl, bw, bw / 2);
  g.save(); g.clip(deck); g.fillStyle = mix("#9a7a4a", c.base, 0.2); g.fillRect(-bl / 2, -bw, bl, bw * 2);
  g.fillStyle = alpha("#fff4d8", 0.2); g.fillRect(-bl / 2, -bw / 2, bl, bw * 0.3); g.strokeStyle = alpha(dk, 0.25); g.lineWidth = 0.5 * u; for (let k = -bw; k < bw; k += 1.6 * u) seg(g, -bl / 2, k, bl / 2, k + 3 * u); g.restore();
  g.strokeStyle = dk; g.lineWidth = 0.9 * u; g.stroke(deck);
  g.save(); g.beginPath(); g.moveTo(0, -bw * 2); g.lineTo(bl * 0.1, bw * 2); g.lineTo(bl, bw * 2); g.lineTo(bl, -bw * 2); g.closePath(); g.clip();
  g.translate(2 * u, 4 * u); g.rotate(0.12); g.fillStyle = mix("#6a5438", c.base, 0.2); g.fill(deck); g.stroke(deck);
  g.fillStyle = "#a19d90"; g.fillRect(bl * 0.28 - 2 * u, -bw * 0.75, 4 * u, bw * 1.5); g.strokeRect(bl * 0.28 - 2 * u, -bw * 0.75, 4 * u, bw * 1.5);
  for (const wy of [-bw * 0.75, bw * 0.75]) { g.fillStyle = "#e9dfc6"; disc(g, bl * 0.28, wy, 3.4 * u); g.strokeStyle = dk; ring(g, bl * 0.28, wy, 3.4 * u); ring(g, bl * 0.28 + 1.5 * u, wy, 3.4 * u); }
  g.restore();
  g.strokeStyle = dk; g.lineWidth = 1 * u; seg(g, 0, -bw * 0.9, bl * 0.05, bw * 0.9);
  g.restore();
  // cardboard scrap with a stencilled SEND
  g.save(); g.translate(W * 0.47, H * 0.8); g.rotate(-0.06);
  const cw = W * 0.74, ch = H * 0.06, cp = pC_torn(g, cw, ch, r, u);
  g.fillStyle = "rgba(0,0,0,0.25)"; g.save(); g.translate(1 * u, 1.2 * u); g.fill(cp); g.restore();
  const card = mix("#c9b183", c.base, 0.12); g.fillStyle = card; g.fill(cp);
  g.font = `900 ${ch * 0.78}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  const tw = g.measureText("SEND").width, sc = Math.min(1, (cw * 0.86) / tw);
  g.save(); g.scale(sc, 1); g.fillStyle = mix(dk, c.ink, 0.25); g.fillText("SEND", 0, ch * 0.04);
  g.fillStyle = card; for (let k = 0; k < 4; k++) { const lx = -tw / 2 + (k + 0.5) * (tw / 4); g.fillRect(lx - 0.6 * u / sc, -ch * 0.5, 1.2 * u / sc, ch); }
  g.restore(); g.restore();
  // the SEND coin, split in two
  const kx = W * 0.8, ky = H * 0.29, kr = 8 * u;
  coin(g, kx, ky, kr, u);
  g.save(); g.beginPath(); g.rect(kx, ky - kr * 1.5, kr * 2, kr * 3); g.clip(); g.fillStyle = "#b5a47e"; disc(g, kx, ky, kr * 1.1); coin(g, kx + 2.5 * u, ky - 3 * u, kr, u); g.fillStyle = alpha(dk, 0.3); g.fillRect(kx, ky - kr * 1.5, kr * 2, kr * 3); g.restore();
  // Sendy, seen from several sides at once
  const body0 = mix(SENDY_PAL.body, "#a8925a", 0.36);
  const pals = [
    { body: body0, limb: body0, hand: mix(SENDY_PAL.hand, "#c4a060", 0.25), fin: mix(SENDY_PAL.fin, "#8a6a44", 0.3), ring: "#5a4a30", flame: "#d9822a", flameHi: "#f0c050" },
  ];
  const shard = (pts, dx, dy, rot, kx2, ky2, tint, shadeA) => {
    const P = pC_P(pts.map(([x, y]) => [SX + x * S, SY + y * S]));
    g.save(); g.clip(P);
    g.save(); g.translate(SX + dx * S, SY + dy * S); g.rotate(rot); g.scale(kx2, ky2);
    const pl = { ...pals[0] }; if (tint) { pl.body = mix(pl.body, tint[0], tint[1]); pl.limb = pl.body; pl.hand = mix(pl.hand, tint[0], tint[1]); pl.fin = mix(pl.fin, tint[0], tint[1]); }
    sendy(g, 0, 0, S, { style: "flat", mood: "happy", arms: [0.8, 0.8], line: dk, lw: 1.1 * u, pal: pl });
    g.restore();
    const xs = pts.map((p) => SX + p[0] * S), ys = pts.map((p) => SY + p[1] * S);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const gr = g.createLinearGradient(shadeA ? x0 : x1, y0, shadeA ? x1 : x0, y1);
    gr.addColorStop(0, "rgba(255,248,225,0.22)"); gr.addColorStop(0.5, "rgba(0,0,0,0)"); gr.addColorStop(1, alpha(dk, 0.32));
    g.fillStyle = gr; g.fill(P);
    g.restore();
    g.strokeStyle = dk; g.lineWidth = 1.1 * u; g.lineJoin = "round"; g.stroke(P);
  };
  shard([[-0.75, 0.38], [-0.36, 0.27], [-0.05, 0.4], [0.3, 0.33], [0.8, 0.46], [0.8, 0.98], [-0.75, 1.14]], 0.07, 0.02, -0.14, 1, 1, ["#c49a5c", 0.35], 1);
  shard([[-0.75, -0.3], [-0.47, -0.32], [-0.3, -0.19], [-0.36, 0.27], [-0.75, 0.38]], -0.13, 0.03, 0.06, 0.72, 1, ["#6a5438", 0.4], 0);
  shard([[0.33, -0.1], [0.8, -0.28], [0.8, 0.46], [0.3, 0.33]], 0.3, 0.0, 0.03, 0.5, 1.05, ["#a19d90", 0.35], 1);
  shard([[-0.47, -0.66], [0.45, -0.66], [0.33, -0.1], [0.12, -0.24], [-0.3, -0.19], [-0.47, -0.32]], 0.1, -0.05, 0.13, 1.05, 1, ["#e0d2a8", 0.3], 0);
  shard([[-0.3, -0.19], [0.12, -0.24], [0.33, -0.1], [0.3, 0.33], [-0.05, 0.4], [-0.36, 0.27]], 0, 0, 0, 1, 1, null, 1);
  // facet planes across the face area, light and shade
  g.save(); path(g, [[SX - 0.3 * S, SY - 0.19 * S], [SX + 0.12 * S, SY - 0.24 * S], [SX + 0.03 * S, SY + 0.05 * S]]); g.fillStyle = "rgba(255,250,225,0.16)"; g.fill();
  path(g, [[SX + 0.33 * S, SY - 0.1 * S], [SX + 0.3 * S, SY + 0.33 * S], [SX + 0.1 * S, SY + 0.36 * S]]); g.fillStyle = alpha(dk, 0.22); g.fill(); g.restore();
  // charcoal hatching modelling the drop's shaded side
  { const P0 = sendyParts({ mood: "happy", arms: [0.8, 0.8] }); g.save(); g.translate(SX, SY); g.scale(S, S); g.clip(P0.body); g.beginPath(); g.rect(0.25, -0.6, 0.4, 1.2); g.rect(-0.35, 0.31, 0.7, 0.3); g.clip(); g.strokeStyle = alpha(dk, 0.22); g.lineWidth = 0.005; g.beginPath(); for (let k = -1; k < 1; k += 0.02) { g.moveTo(k, -0.6); g.lineTo(k + 0.35, 0.6); } g.stroke(); g.restore(); }
  // a second eye, larger, on its own facet
  shard([[-0.72, -0.56], [-0.26, -0.66], [-0.4, -0.27]], -0.29, -0.47, -0.2, 1.5, 1.5, ["#d6cbb0", 0.15], 0);
  // an accent plane cutting across
  g.save(); g.globalCompositeOperation = "multiply"; g.fillStyle = alpha(acc, 0.55);
  poly(g, [[SX + 0.33 * S, SY - 0.1 * S], [W, SY - 0.42 * S], [W, SY + 0.05 * S], [SX + 0.3 * S, SY + 0.33 * S]]); g.restore();
  pC_grain(g, W, H, r, u, 900, 0.09, 0.07);
}

// ---------------------------------------------------------------- Woodcut
// one gouge cut: a tapered wedge, wide (w) at (x0,y0), pointed at (x1,y1), with a slight bow
function pC_gouge(g, x0, y0, x1, y1, w, bow = 0) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, mx = (x0 + x1) / 2 + nx * bow, my = (y0 + y1) / 2 + ny * bow;
  g.beginPath(); g.moveTo(x0 + nx * w / 2, y0 + ny * w / 2); g.quadraticCurveTo(mx + nx * w * 0.3, my + ny * w * 0.3, x1, y1); g.quadraticCurveTo(mx - nx * w * 0.3, my - ny * w * 0.3, x0 - nx * w / 2, y0 - ny * w / 2); g.closePath(); g.fill();
}
// Sendy carved: black block, white gouges following the drop's form, a paper cut-line round him
function pC_carvedSendy(g, x, y, s, K, P, r) {
  const o = { mood: "grin", arms: [0.55, 2.5] };
  const S = sendyParts(o);
  g.save(); g.translate(x, y); g.scale(s, s); g.lineJoin = "round"; g.lineCap = "round";
  // paper cut-line round the whole figure
  g.fillStyle = P; g.strokeStyle = P; g.lineWidth = 0.05;
  for (const p of [S.body, ...S.fins, ...S.arms, ...S.hands.map((h) => h.path), ...S.rings, S.flame]) { g.stroke(p); g.fill(p); }
  // fins, arms, hands, nozzle
  for (const [i, f] of S.fins.entries()) { g.fillStyle = K; g.fill(f); g.save(); g.clip(f); g.fillStyle = P; const sg = i ? 1 : -1; for (let k = 0; k < 4; k++) pC_gouge(g, sg * (0.22 + k * 0.045), 0.25 + k * 0.01, sg * (0.33 + k * 0.03), 0.52, 0.016); g.restore(); }
  for (const a of S.arms) { g.fillStyle = K; g.fill(a); }
  g.strokeStyle = P; g.lineWidth = 0.008;
  for (const h of S.hands) { g.fillStyle = K; g.fill(h.path); g.beginPath(); g.arc(h.x, h.y, 0.045, Math.PI * 1.05, Math.PI * 1.6); g.stroke(); }
  for (const p of S.rings) { g.fillStyle = K; g.fill(p); g.strokeStyle = P; g.lineWidth = 0.01; g.stroke(p); }
  // the flame: paper (the colour block prints here) with black flicker cuts
  g.save(); g.clip(S.flame); g.fillStyle = K; for (let k = 0; k < 5; k++) { const fx = -0.05 + k * 0.025; pC_gouge(g, fx, 0.6, fx * 0.4, 0.8 + (k % 2) * 0.1, 0.014); } g.restore();
  g.strokeStyle = K; g.lineWidth = 0.014; g.stroke(S.flame);
  // the drop
  g.fillStyle = K; g.fill(S.body);
  g.save(); g.clip(S.body); g.fillStyle = P;
  const pts = pC_drop(120), n = pts.length, lx = -0.72, ly = -0.69;
  g.strokeStyle = P; g.lineCap = "round";
  for (let lev = 1; lev <= 10; lev++) {
    const f = 1 - lev * 0.088, cx0 = 0.04, cy0 = 0.1;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1, nx = ty / tl, ny = -tx / tl;
      const lit = nx * lx + ny * ly, w = 0.024 * Math.max(0, lit + 0.12) * (1 - lev * 0.06);
      if (w < 0.0035) continue;
      g.lineWidth = w; seg(g, cx0 + (a[0] - cx0) * f, cy0 + (a[1] - cy0) * f, cx0 + (b[0] - cx0) * f, cy0 + (b[1] - cy0) * f);
    }
  }
  // a shine cut, top left
  pC_gouge(g, -0.2, -0.16, -0.06, -0.42, 0.035, -0.02);
  g.restore();
  g.strokeStyle = P; g.lineWidth = 0.012; g.stroke(S.body);
  // the face
  pC_face(g, S, { white: P, pupil: K, glint: P, brow: P, cheek: P, mouth: K, tongue: P, line: K, lw: 0.02, mouthLine: P, mouthLw: 0.026 });
  g.restore();
  return S;
}
function pC_woodcut(g, W, H, c, r) {
  const u = W / 120, cx = W / 2, lt = isLight(c.base);
  const K = lt ? "#15120f" : mix(c.base, "#000000", 0.45), P = mix("#ece2cc", c.base, lt ? 0.35 : 0.1);
  const A = isLight(c.ink) ? mix(c.ink, "#c08020", 0.15) : c.ink;
  const sy = H * 0.31, s = W * 0.64, HR = W * 0.43;
  g.fillStyle = P; g.fillRect(0, 0, W, H);
  // the sky block, carved with rays bursting from behind Sendy
  g.fillStyle = K; g.fillRect(0, 0, W, H * 0.62);
  g.fillStyle = P;
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * TAU + 0.03, far = H * 0.7, wd = (i % 2 ? 2.2 : 4.6) * u, near = HR + (i % 2 ? 10 : 2) * u;
    pC_gouge(g, cx + Math.cos(a) * far, sy + Math.sin(a) * far, cx + Math.cos(a) * near, sy + Math.sin(a) * near, wd * 3, (r() - 0.5) * 3 * u);
  }
  g.fillStyle = K; disc(g, cx, sy, HR + 4 * u);
  g.fillStyle = P; disc(g, cx, sy, HR);
  g.fillStyle = K; for (let i = 0; i < 64; i++) { const a = (i / 64) * TAU; pC_gouge(g, cx + Math.cos(a) * (HR + 0.5 * u), sy + Math.sin(a) * (HR + 0.5 * u), cx + Math.cos(a) * (HR - (3 + (i % 3) * 2) * u), sy + Math.sin(a) * (HR - (3 + (i % 3) * 2) * u), 1.8 * u); }
  // carved cloud bands and stars in the nose
  g.fillStyle = P;
  { const mx = W * 0.5, my = H * 0.1, mr = 9 * u;
    g.fillStyle = K; disc(g, mx, my, mr * 2.3);
    g.strokeStyle = P; for (let k = 0; k < 3; k++) { g.lineWidth = (1.2 - k * 0.3) * u; g.beginPath(); g.arc(mx, my, mr * (1.35 + k * 0.32), Math.PI * 0.75, Math.PI * 2.05); g.stroke(); }
    g.fillStyle = P; disc(g, mx, my, mr); g.fillStyle = K; disc(g, mx + mr * 0.45, my - mr * 0.2, mr * 0.85);
    g.fillStyle = K; for (let k = 0; k < 4; k++) pC_gouge(g, mx - mr * 0.85, my - mr * 0.3 + k * mr * 0.3, mx - mr * 0.35, my - mr * 0.2 + k * mr * 0.3, 0.8 * u); }
  for (const [fx, fy, k] of [[0.18, 0.2, 3], [0.82, 0.14, 2.5], [0.1, 0.42, 2], [0.9, 0.45, 2.4], [0.7, 0.05, 1.8]]) poly(g, starPts(fx * W, fy * H, k * u, k * 0.3 * u, 4, 0.2));
  // the town's glow: below the sky the block is cut away to paper, scored with dark streaks
  const vx = cx, vy = H * 0.5;
  g.fillStyle = P; poly(g, [[0, H * 0.58], [W * 0.25, H * 0.52], [W * 0.5, H * 0.5], [W * 0.75, H * 0.52], [W, H * 0.58], [W, H * 0.9], [0, H * 0.9]]);
  g.fillStyle = K;
  for (let i = 0; i < 30; i++) { const a = Math.PI * (0.08 + (i / 29) * 0.84), far = H * 0.5; pC_gouge(g, vx + Math.cos(a) * far, vy + Math.sin(a) * far, vx + Math.cos(a) * 12 * u, vy + Math.sin(a) * 12 * u, (1.2 + (i % 3)) * u); }
  // the street: a paper wedge to the far end, scored across
  g.fillStyle = P; poly(g, [[vx - 3 * u, vy + 14 * u], [vx + 3 * u, vy + 14 * u], [W * 0.78, H], [W * 0.22, H]]);
  g.fillStyle = K;
  for (let k = 0; k < 22; k++) { const t = Math.pow((k + 1) / 22, 1.6), y = vy + 14 * u + t * (H - vy - 14 * u), half = 3 * u + t * W * 0.28; for (let j = 0; j < 2; j++) { const x = vx - half + r() * half * 1.6, l = (3 + t * 12) * u; pC_gouge(g, x, y, x + l, y + (r() - 0.5) * 1.5 * u, (0.6 + t * 2.2) * u); } }
  // leaning buildings: black fronts with paper windows, paper sides toward the street scored with cuts
  const wins = [], ey = (f) => vy + 14 * u + (H * 0.97 - vy - 14 * u) * f, ex = (f, sg) => vx + sg * (3 * u + W * 0.29 * f);
  for (const f of [0.2, 0.42, 0.68, 1.0]) for (const sg of [-1, 1]) {
    const f2 = Math.max(0.02, f - 0.16), yb = ey(f), yb2 = ey(f2), xe = ex(f, sg), xe2 = ex(f2, sg);
    const h = (34 + 78 * f) * u * (0.9 + r() * 0.25), h2 = h * (0.55 + 0.45 * (f2 / f)), lean = sg * (6 + 16 * f) * u, lean2 = lean * 0.7;
    const sq = [[xe, yb], [xe2, yb2], [xe2 + lean2, yb2 - h2], [xe + lean, yb - h]];
    g.fillStyle = P; path(g, sq); g.fill();
    g.save(); path(g, sq); g.clip(); g.fillStyle = K;
    for (let k = 0; k < 12; k++) { const t = (k + 0.5) / 12, ya = yb - h * t, yc = yb2 - h2 * t; pC_gouge(g, xe + lean * t, ya, xe2 + lean2 * t, yc, (0.5 + f * 1.4) * u); }
    g.restore();
    const ox = sg * W * 0.7, step = (r() < 0.5 ? 1 : -1) * (3 + r() * 5) * u;
    const fq = [[xe, yb], [xe + lean, yb - h], [xe + lean + sg * W * 0.12, yb - h - 4 * u], [xe + lean + sg * W * 0.2, yb - h + step], [xe + lean + ox, yb - h + step], [xe + ox, yb]];
    g.fillStyle = K; path(g, fq); g.fill();
    g.strokeStyle = P; g.lineWidth = (0.8 + f * 0.6) * u; g.lineJoin = "miter"; path(g, [[xe, yb], [xe + lean, yb - h], [xe + lean + sg * W * 0.12, yb - h - 4 * u], [xe + lean + sg * W * 0.2, yb - h + step], [xe + lean + ox, yb - h + step]], false); g.stroke();
    path(g, [[xe2 + lean2, yb2 - h2], [xe + lean, yb - h]], false); g.stroke();
    const rows = Math.round(4 + f * 5);
    for (let row = 0; row < rows; row++) for (let col = 0; col < 4; col++) {
      if (r() < 0.25) continue;
      const t = (row + 0.7) / (rows + 0.6), fx = (col + 0.35) / 4.2, wx = xe + lean * t + sg * fx * W * 0.42, wy = yb - h * t, ww = sg * (2.6 + f * 2.2) * u, wh = (2.8 + f * 2.2) * u;
      const wq = [[wx, wy], [wx + ww, wy - sg * 0.4 * u], [wx + ww + lean * 0.06, wy - wh], [wx + lean * 0.06, wy - wh + sg * 0.4 * u]];
      g.fillStyle = P; path(g, wq); g.fill(); if (r() < 0.3) wins.push(wq);
    }
  }
  // a carved skateboard on the street, and a black kerb at the tail flicked with cuts
  g.save(); g.translate(cx + 2 * u, H * 0.83); g.rotate(-0.2); g.fillStyle = K; for (const wx of [-10, 10]) for (const wy of [-5, 5]) disc(g, wx * u, wy * u, 2.6 * u); g.fillStyle = P; for (const wx of [-10, 10]) for (const wy of [-5, 5]) disc(g, wx * u, wy * u, 1.3 * u); g.fillStyle = K; g.fillRect(-11 * u, -5 * u, 2 * u, 10 * u); g.fillRect(9 * u, -5 * u, 2 * u, 10 * u); rrect(g, -17 * u, -3.6 * u, 34 * u, 7.2 * u, 3.6 * u); g.fill(); g.strokeStyle = P; g.lineWidth = 0.8 * u; g.stroke(); g.fillStyle = P; pC_gouge(g, -13 * u, -1.4 * u, 13 * u, -1.8 * u, 1.1 * u); g.restore();
  g.fillStyle = K; poly(g, [[0, H * 0.93], [W * 0.35, H * 0.91], [W * 0.65, H * 0.915], [W, H * 0.93], [W, H], [0, H]]);
  g.fillStyle = P; for (let i = 0; i < 30; i++) { const x = r() * W, y = H * (0.935 + r() * 0.06); pC_gouge(g, x, y, x + (r() - 0.5) * 6 * u, y - 3.5 * u, 1.3 * u); }
  // the colour block's sun disc, printed a hair off register
  g.save(); g.globalCompositeOperation = "multiply"; g.fillStyle = A; disc(g, cx + 0.9 * u, sy - 0.7 * u, HR - 1 * u); g.restore();
  // Sendy, carved
  const S = pC_carvedSendy(g, cx, sy, s, K, P, r);
  // wood grain through the black, and ink-starved specks
  g.strokeStyle = alpha(P, 0.09); g.lineWidth = 0.45 * u;
  for (let k = 0; k < 34; k++) { const x0 = (k / 34) * W; g.beginPath(); for (let y = 0; y <= H; y += 8 * u) { const xx = x0 + Math.sin(y / (40 * u) + k * 0.7) * 3 * u + Math.sin(y / (11 * u) + k) * 0.6 * u; y ? g.lineTo(xx, y) : g.moveTo(xx, y); } g.stroke(); }
  g.fillStyle = alpha(P, 0.35); for (let i = 0; i < 260; i++) g.fillRect(r() * W, r() * H, (0.3 + r() * 0.7) * u, (0.3 + r() * 1.6) * u);
  g.fillStyle = alpha(K, 0.25); for (let i = 0; i < 200; i++) g.fillRect(r() * W, r() * H, (0.2 + r() * 0.5) * u, (0.2 + r() * 0.5) * u);
  // the colour block, printed a hair off register: the sun disc, the flame, cheeks, tongue, a few lit windows
  g.save(); g.globalCompositeOperation = "multiply"; g.fillStyle = A; g.translate(0.9 * u, -0.7 * u);
  for (const wq of wins) { path(g, wq); g.fill(); }
  g.save(); g.translate(cx, sy); g.scale(s, s); g.fill(S.flame); for (const ch of S.cheeks) g.fill(ch); g.fill(S.tongue); g.restore();
  g.restore();
  // print border
  g.strokeStyle = K; g.lineWidth = 1.6 * u; g.beginPath(); g.roundRect(4 * u, 4 * u, W - 8 * u, H - 8 * u, W / 2 - 4 * u); g.stroke();
}

// ---------------------------------------------------------------- Constructivism
// a halftone close-up of Sendy's face: dots sized by tone, in a rotated frame (fx,fy centre, fw x fh, rot), face scale S2
function pC_halftone(g, fx, fy, fw, fh, rot, S2, d, ink, ground, r) {
  const P = sendyParts({ mood: "grin" });
  const cols = Math.ceil(fw / d) + 1, rows = Math.ceil(fh / d) + 1, tones = new Float32Array(cols * rows);
  const ox = -0.02, oy = 0.06; // the face's middle in unit space sits at the frame's middle
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const lx = -fw / 2 + i * d + (j % 2) * d * 0.5, ly = -fh / 2 + j * d, ux = lx / S2 + ox, uy = ly / S2 + oy;
    let t = 0.1;
    if (g.isPointInPath(P.body, ux, uy)) {
      t = 0.32 + 0.4 * Math.max(0, Math.min(1, (ux + 0.3) / 0.62)) + 0.1 * uy;
      for (const sg of [-1, 1]) {
        if (((ux - sg * 0.24) / 0.034) ** 2 + ((uy - 0.085) / 0.026) ** 2 < 1) t = 0.55;
        const ex = (ux - sg * 0.155) / 0.1, ey = (uy + 0.03) / 0.118;
        if (ex * ex + ey * ey < 1) { t = 0.02; if (Math.hypot(ux - sg * 0.125, uy + 0.018) < 0.05) t = Math.hypot(ux - sg * 0.125 + 0.018, uy + 0.038) < 0.016 ? 0 : 0.96; }
        if (Math.abs(uy - (-0.193 - sg * 0 + (ux - sg * 0.155) ** 2 * 1.4)) < 0.014 && Math.abs(ux - sg * 0.155) < 0.065) t = 0.95;
      }
      if (g.isPointInPath(P.mouth, ux, uy)) { t = 0.92; if (((ux) / 0.105) ** 2 + ((uy - 0.256) / 0.036) ** 2 < 1) t = 0.45; if (P.teeth && g.isPointInPath(P.teeth, ux, uy)) t = 0.04; }
    }
    tones[j * cols + i] = t;
  }
  g.restore();
  g.save(); g.translate(fx, fy); g.rotate(rot);
  g.fillStyle = ground; g.fillRect(-fw / 2, -fh / 2, fw, fh);
  g.beginPath(); g.rect(-fw / 2, -fh / 2, fw, fh); g.clip();
  g.fillStyle = ink; g.beginPath();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const t = tones[j * cols + i]; if (t < 0.03) continue;
    const rr = d * 0.6 * Math.sqrt(t), x = -fw / 2 + i * d + (j % 2) * d * 0.5, y = -fh / 2 + j * d;
    g.moveTo(x + rr, y); g.arc(x, y, rr, 0, TAU);
  }
  g.fill();
  g.restore();
}
function pC_constructivist(g, W, H, c, r) {
  const u = W / 120, cx = W / 2, K = "#141210", Pp = mix("#ece1c6", c.base, 0.06);
  const R = c.ink, R2 = mix(c.ink, "#000000", 0.2), lt = isLight(c.base);
  g.fillStyle = Pp; g.fillRect(0, 0, W, H);
  // paper stains
  for (let i = 0; i < 10; i++) mist(g, r() * W, r() * H, (10 + r() * 30) * u, "#b89a60", 0.08);
  // the big diagonal plane in the deck colour
  const a = -0.55, dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx, hw = W * 0.34, pcx = W * 0.5, pcy = H * 0.52;
  const slab = [[pcx - dx * H + nx * hw, pcy - dy * H + ny * hw], [pcx + dx * H + nx * hw, pcy + dy * H + ny * hw], [pcx + dx * H - nx * hw, pcy + dy * H - ny * hw], [pcx - dx * H - nx * hw, pcy - dy * H - ny * hw]];
  g.fillStyle = c.base; poly(g, slab);
  if (lt) { g.strokeStyle = K; g.lineWidth = 1 * u; path(g, slab); g.stroke(); }
  g.save(); g.translate(pcx + nx * hw * 0.78, pcy + ny * hw * 0.78); g.rotate(a); g.fillStyle = lt ? K : Pp;
  for (let x = -H; x < H; x += 4 * u) g.fillRect(x, -1.2 * u, 2.2 * u, 2.4 * u);
  g.restore();
  // a red sun crossed by a black bar
  const sux = W * 0.64, suy = H * 0.135, sr = W * 0.3;
  g.fillStyle = R; disc(g, sux, suy, sr);
  g.save(); g.translate(sux, suy); g.rotate(a); g.fillStyle = K; g.fillRect(-W, -5 * u, W * 2, 10 * u); g.fillStyle = Pp; g.fillRect(-W, 7 * u, W * 2, 1.4 * u); g.restore();
  // thin construction lines with end dots
  g.strokeStyle = K; g.lineWidth = 0.6 * u; g.fillStyle = K;
  for (const [x0, y0, x1, y1] of [[0.05, 0.27, 0.95, 0.06], [0.1, 0.95, 0.9, 0.72], [0.08, 0.41, 0.3, 0.33]]) { seg(g, x0 * W, y0 * H, x1 * W, y1 * H); disc(g, x0 * W, y0 * H, 1.3 * u); disc(g, x1 * W, y1 * H, 1.3 * u); }
  // the halftone photo fragment
  const hx = W * 0.54, hy = H * 0.77, hwid = W * 0.86, hh = H * 0.15;
  g.save(); g.translate(hx + 1.5 * u, hy + 1.5 * u); g.rotate(a * 0.35); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(-hwid / 2, -hh / 2, hwid, hh); g.restore();
  pC_halftone(g, hx, hy, hwid, hh, a * 0.35, W * 1.05, 2.3 * u, K, mix(Pp, R, 0.28), r);
  g.save(); g.translate(hx, hy); g.rotate(a * 0.35); g.strokeStyle = K; g.lineWidth = 1.6 * u; g.strokeRect(-hwid / 2, -hh / 2, hwid, hh); g.restore();
  // SEND IT on a black diagonal bar
  g.save(); g.translate(W * 0.5, H * 0.645); g.rotate(a);
  g.fillStyle = K; g.fillRect(-W, -10 * u, W * 2, 20 * u); g.fillStyle = R; g.fillRect(-W, 11.5 * u, W * 2, 3 * u);
  g.font = `900 ${17 * u}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  const tw = g.measureText("SEND IT").width, sc = Math.min(1, (W * 1.0) / tw);
  g.save(); g.scale(sc, 1); g.fillStyle = Pp; g.fillText("SEND IT", 0, 1 * u); g.restore();
  g.restore();
  // Sendy shouting into a megaphone, lightning flying out of it
  const sx = W * 0.34, sy = H * 0.44, s = W * 0.58, lean = -0.08, th = -0.82, L = 0.64;
  const n0 = [0.2, 0.2], dir = [Math.cos(th), Math.sin(th)], nrm = [-dir[1], dir[0]], wE = [n0[0] + dir[0] * L, n0[1] + dir[1] * L];
  const toW = (p) => { const cl = Math.cos(lean), sl = Math.sin(lean); return [sx + (p[0] * cl - p[1] * sl) * s, sy + (p[0] * sl + p[1] * cl) * s]; };
  const bell = toW(wE);
  g.lineJoin = "miter"; g.lineCap = "butt";
  // lightning bolts fanning out of the bell
  const BOLT = [[0.3, 0], [0.78, 0], [0.56, 0.38], [0.84, 0.38], [0.22, 1], [0.4, 0.52], [0.12, 0.52]];
  for (let i = 0; i < 5; i++) {
    const aa = th + lean - 1.05 + i * 0.36, len = H * (i % 2 ? 0.085 : 0.12), bw = len * 0.62, st = 5 * u;
    g.save(); g.translate(bell[0] + Math.cos(aa) * st, bell[1] + Math.sin(aa) * st); g.rotate(aa - Math.PI / 2);
    g.fillStyle = i % 2 ? R : K; poly(g, BOLT.map(([x, y]) => [(x - 0.48) * bw, y * len])); g.restore();
  }
  const o = { style: "flat", mood: "grin", arms: [0.7, 2.29], lean, line: K, lw: 1.3 * u };
  sendy(g, sx, sy, s, o);
  const SP = sendyParts(o);
  g.save(); g.translate(sx, sy); g.rotate(lean); g.scale(s, s);
  const cone = [[n0[0] + nrm[0] * 0.035, n0[1] + nrm[1] * 0.035], [wE[0] + nrm[0] * 0.2, wE[1] + nrm[1] * 0.2], [wE[0] - nrm[0] * 0.2, wE[1] - nrm[1] * 0.2], [n0[0] - nrm[0] * 0.035, n0[1] - nrm[1] * 0.035]];
  g.fillStyle = Pp; poly(g, cone); g.strokeStyle = K; g.lineWidth = 0.022; path(g, cone); g.stroke();
  const bandA = 0.72, b0 = [n0[0] + dir[0] * L * bandA, n0[1] + dir[1] * L * bandA], bw0 = 0.04 + 0.16 * bandA;
  g.fillStyle = R; poly(g, [[b0[0] + nrm[0] * bw0, b0[1] + nrm[1] * bw0], [wE[0] + nrm[0] * 0.2, wE[1] + nrm[1] * 0.2], [wE[0] - nrm[0] * 0.2, wE[1] - nrm[1] * 0.2], [b0[0] - nrm[0] * bw0, b0[1] - nrm[1] * bw0]]);
  g.fillStyle = Pp; poly(g, [[n0[0] + dir[0] * 0.1 + nrm[0] * 0.03, n0[1] + dir[1] * 0.1 + nrm[1] * 0.03], [n0[0] + dir[0] * 0.5 + nrm[0] * 0.13, n0[1] + dir[1] * 0.5 + nrm[1] * 0.13], [n0[0] + dir[0] * 0.5 + nrm[0] * 0.1, n0[1] + dir[1] * 0.5 + nrm[1] * 0.1], [n0[0] + dir[0] * 0.1 + nrm[0] * 0.015, n0[1] + dir[1] * 0.1 + nrm[1] * 0.015]]);
  g.beginPath(); g.ellipse(wE[0], wE[1], 0.05, 0.205, th, 0, TAU); g.fillStyle = mix(R, "#000000", 0.35); g.fill(); g.strokeStyle = K; g.lineWidth = 0.02; g.stroke();
  const h = SP.hands[1]; g.fillStyle = "#c9f53a"; g.fill(h.path); g.strokeStyle = K; g.lineWidth = 0.022; g.stroke(h.path);
  g.restore();
  // a ring and a stack of bars up in the empty paper
  g.strokeStyle = K; g.lineWidth = 2.2 * u; ring(g, W * 0.2, H * 0.215, 9 * u); g.fillStyle = R; disc(g, W * 0.2, H * 0.215, 4 * u);
  g.save(); g.translate(W * 0.12, H * 0.34); g.rotate(a); g.fillStyle = K; for (let k = 0; k < 4; k++) g.fillRect(-14 * u, k * 3.2 * u, (28 - k * 6) * u, 1.8 * u); g.restore();
  // blocks, a red wedge, stencil numerals
  g.fillStyle = K; g.save(); g.translate(W * 0.17, H * 0.3); g.rotate(a); g.fillRect(-5 * u, -5 * u, 10 * u, 10 * u); g.restore();
  g.fillStyle = R; poly(g, [[W * 0.03, H * 0.5], [W * 0.16, H * 0.555], [W * 0.03, H * 0.6]]);
  g.fillStyle = K; g.save(); g.translate(W * 0.84, H * 0.565); g.rotate(a); g.fillRect(-12 * u, -1.6 * u, 24 * u, 3.2 * u); g.fillRect(-12 * u, 2.6 * u, 16 * u, 1.4 * u); g.restore();
  g.save(); g.translate(W * 0.32, H * 0.915); g.rotate(a * 0.35);
  g.font = `900 ${20 * u}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = K; g.fillText("01", 0, 0);
  g.fillStyle = Pp; for (const bx of [-8.2, 6.6]) g.fillRect(bx * u, -11 * u, 1.2 * u, 22 * u);
  g.restore();
  g.save(); g.translate(W * 0.72, H * 0.905); g.rotate(a * 0.35); g.fillStyle = R; disc(g, 0, 0, 8 * u); g.fillStyle = K; g.beginPath(); g.arc(0, 0, 7 * u, -Math.PI / 2, Math.PI / 2); g.fill(); g.restore();
  // a block of small type set on the diagonal, and a perforated strip along the plane's lower edge
  g.save(); g.translate(W * 0.74, H * 0.5); g.rotate(a); g.fillStyle = lt ? K : Pp;
  for (let i = 0; i < 6; i++) { let x = -12 * u; while (x < 12 * u) { const w = (1.5 + r() * 4) * u; if (x + w > 12 * u) break; g.fillRect(x, i * 2.4 * u, w, 1.1 * u); x += w + 0.9 * u; } }
  g.restore();
  // paper: fold crease, grain, worn edges
  g.fillStyle = "rgba(255,255,255,0.14)"; g.fillRect(0, H * 0.5, W, 0.6 * u); g.fillStyle = "rgba(0,0,0,0.08)"; g.fillRect(0, H * 0.5 + 0.6 * u, W, 0.8 * u);
  pC_grain(g, W, H, r, u, 1200, 0.1, 0.12);
}

// ---------------------------------------------------------------- Bauhaus
// one geometric letter (S, E, N, D, Y) built from bars and arcs in a w x h cell at (x, y)
function pC_glyph(g, ch, x, y, w, h, col) {
  const t = w * 0.27;
  g.save(); g.fillStyle = col; g.strokeStyle = col; g.lineWidth = t; g.lineCap = "butt";
  if (ch === "E") { g.fillRect(x, y, t, h); g.fillRect(x, y, w, t); g.fillRect(x, y + h / 2 - t / 2, w * 0.78, t); g.fillRect(x, y + h - t, w, t); }
  else if (ch === "N") { g.fillRect(x, y, t, h); g.fillRect(x + w - t, y, t, h); poly(g, [[x, y], [x + t * 1.15, y], [x + w, y + h], [x + w - t * 1.15, y + h]]); }
  else if (ch === "D") { g.fillRect(x, y, t, h); g.fillRect(x, y, w * 0.4, t); g.fillRect(x, y + h - t, w * 0.4, t); g.beginPath(); g.ellipse(x + w * 0.4, y + h / 2, w * 0.6 - t / 2, h / 2 - t / 2, 0, -Math.PI / 2, Math.PI / 2); g.stroke(); }
  else if (ch === "Y") { poly(g, [[x, y], [x + t * 1.1, y], [x + w / 2 + t * 0.2, y + h * 0.5], [x + w / 2 - t * 0.9, y + h * 0.55]]); poly(g, [[x + w, y], [x + w - t * 1.1, y], [x + w / 2 - t * 0.2, y + h * 0.5], [x + w / 2 + t * 0.9, y + h * 0.55]]); g.fillRect(x + w / 2 - t / 2, y + h * 0.48, t, h * 0.52); }
  else if (ch === "S") {
    const rx = w / 2 - t / 2, ry = h / 4 - t / 4;
    g.beginPath(); g.ellipse(x + w / 2, y + t / 2 + ry, rx, ry, 0, -0.05, Math.PI * 0.5, true); g.stroke();
    g.beginPath(); g.ellipse(x + w / 2, y + h - t / 2 - ry, rx, ry, 0, -Math.PI * 0.5, Math.PI * 1.05); g.stroke();
  }
  g.restore();
}
function pC_bauhaus(g, W, H, c, r) {
  const u = W / 120, k = W / 6, OW = mix("#eee8d8", c.base, 0.08), K = "#17161a", lt = isLight(c.base);
  const C1 = c.ink, C2 = c.ink2, B = c.base;
  const edge = (fn) => { if (lt) { g.strokeStyle = K; g.lineWidth = 0.8 * u; fn(); g.stroke(); } };
  g.fillStyle = OW; g.fillRect(0, 0, W, H);
  // the grid
  g.strokeStyle = "rgba(20,20,30,0.09)"; g.lineWidth = 0.4 * u;
  for (let x = k; x < W; x += k) seg(g, x, 0, x, H);
  for (let y = k / 2; y < H; y += k) seg(g, 0, y, W, y);
  // nose: a big circle, a black quarter-circle, a bar and a square
  const ny = W * 0.44;
  g.fillStyle = B; g.fillRect(0, 0, W, ny - 1.5 * k); 
  g.fillStyle = C2; disc(g, 3.7 * k, ny, 2.05 * k);
  g.fillStyle = K; g.beginPath(); g.moveTo(0, ny + 1.6 * k); g.arc(0, ny + 1.6 * k, 2.6 * k, -Math.PI / 2, 0); g.closePath(); g.fill();
  g.fillStyle = C1; g.fillRect(4.6 * k, ny + 1.15 * k, 0.9 * k, 0.9 * k);
  g.strokeStyle = K; g.lineWidth = 0.35 * u; for (let i = 1; i <= 3; i++) { g.beginPath(); g.arc(3.7 * k, ny, 2.05 * k + i * 1.4 * u, Math.PI * 0.55, Math.PI * 1.45); g.stroke(); }
  g.fillStyle = K; disc(g, 3.7 * k, ny, 0.12 * k);
  g.fillStyle = K; g.fillRect(0, ny + 2.25 * k, W, 0.16 * k);
  g.strokeStyle = K; g.lineWidth = 0.5 * u; seg(g, 0.4 * k, ny + 2.7 * k, 5.6 * k, ny - 2.2 * k);
  // Sendy's panel: a square in the deck colour, a ring, a black half-disc under him
  const slack = Math.max(0, H - 21 * k) / 4;
  const sy = 21 * k * 0.37 + slack, s = W * 0.68, top = sy - 2.6 * k;
  g.fillStyle = B; g.fillRect(0.5 * k, top, 5 * k, 5.2 * k); edge(() => { g.beginPath(); g.rect(0.5 * k, top, 5 * k, 5.2 * k); });
  g.fillStyle = OW; disc(g, 3 * k, sy, 2.2 * k);
  g.strokeStyle = K; g.lineWidth = 0.7 * u; ring(g, 3 * k, sy, 2.2 * k); ring(g, 3 * k, sy, 2.45 * k);
  g.fillStyle = K; g.beginPath(); g.arc(3 * k, top + 5.2 * k, 1.5 * k, Math.PI, TAU); g.closePath(); g.fill();
  g.fillStyle = C2; g.beginPath(); g.moveTo(5.5 * k, top); g.arc(5.5 * k, top, 1.2 * k, Math.PI / 2, Math.PI); g.closePath(); g.fill();
  g.fillStyle = C1; disc(g, 0.9 * k, top + 0.4 * k, 0.28 * k); disc(g, 0.9 * k, top + 1.1 * k, 0.28 * k); g.fillStyle = K; disc(g, 0.9 * k, top + 1.8 * k, 0.28 * k);
  sendy(g, 3 * k, sy, s, { style: "flat", mood: "happy", arms: [0.85, 0.85], line: K, lw: 1.2 * u });
  // construction lines over him: the drop's triangle, its circles, the fins' axes
  g.save(); g.strokeStyle = alpha(lt ? K : OW, 0.45); g.lineWidth = 0.35 * u; g.setLineDash([2 * u, 1.4 * u]);
  path(g, [[3 * k, sy - 0.5 * s], [3 * k + 0.43 * s, sy + 0.5 * s], [3 * k - 0.43 * s, sy + 0.5 * s]]); g.stroke();
  ring(g, 3 * k, sy + 0.04 * s, 0.4 * s); seg(g, 3 * k, sy - 0.66 * s, 3 * k, sy - 0.5 * s); seg(g, 3 * k - 0.62 * s, sy + 0.04 * s, 3 * k - 0.34 * s, sy + 0.04 * s); seg(g, 3 * k + 0.34 * s, sy + 0.04 * s, 3 * k + 0.62 * s, sy + 0.04 * s);
  g.setLineDash([]); g.restore();
  // a bar with a triangle and a row of dots
  const by = top + 5.6 * k + slack * 0.8;
  g.fillStyle = K; g.fillRect(0, by, W, 0.32 * k);
  g.fillStyle = C2; poly(g, [[3.6 * k, by], [5.6 * k, by], [5.6 * k, by - 1.4 * k]]);
  g.fillStyle = B; for (let i = 0; i < 4; i++) { disc(g, (0.5 + i * 0.55) * k, by + 0.75 * k, 0.2 * k); edge(() => { g.beginPath(); g.arc((0.5 + i * 0.55) * k, by + 0.75 * k, 0.2 * k, 0, TAU); }); }
  // SENDY, constructed, with its guide circles
  const ly = by + 1.35 * k + slack * 0.7, lw = 0.9 * k, lh = 1.65 * k, gap = (W - 5 * lw) / 6;
  g.strokeStyle = "rgba(20,20,30,0.25)"; g.lineWidth = 0.35 * u;
  for (let i = 0; i < 5; i++) { const lx = gap + i * (lw + gap); ring(g, lx + lw / 2, ly + lh / 4, lw / 2); ring(g, lx + lw / 2, ly + lh * 0.75, lw / 2); }
  seg(g, 0, ly, W, ly); seg(g, 0, ly + lh, W, ly + lh); seg(g, 0, ly + lh / 2, W, ly + lh / 2);
  "SENDY".split("").forEach((ch, i) => pC_glyph(g, ch, gap + i * (lw + gap), ly, lw, lh, i === 2 ? C1 : K));
  // the tail: a 2x2 field of quarter circles, a stack of half-discs, a final half-moon in the tail's curve
  const qy = ly + lh + 0.7 * k + slack * 0.8, q = 1.45 * k, qx = 0.5 * k;
  const quads = [[C1, 0], [K, 1], [B, 3], [C2, 2]];
  quads.forEach(([col, rot], i) => {
    const x0 = qx + (i % 2) * q, y0 = qy + Math.floor(i / 2) * q, corners = [[x0, y0 + q], [x0, y0], [x0 + q, y0], [x0 + q, y0 + q]], [ccx, ccy] = corners[rot];
    g.fillStyle = col; g.beginPath(); g.moveTo(ccx, ccy); g.arc(ccx, ccy, q, -Math.PI / 2 + rot * Math.PI / 2, rot * Math.PI / 2); g.closePath(); g.fill();
    if (col === B) edge(() => { g.beginPath(); g.moveTo(ccx, ccy); g.arc(ccx, ccy, q, -Math.PI / 2 + rot * Math.PI / 2, rot * Math.PI / 2); g.closePath(); });
  });
  g.strokeStyle = K; g.lineWidth = 0.5 * u; g.strokeRect(qx, qy, q * 2, q * 2);
  for (let i = 0; i < 3; i++) { g.fillStyle = [C2, K, C1][i]; g.beginPath(); g.arc(4.4 * k, qy + 0.5 * k + i * 0.95 * k, 0.75 * k, Math.PI, TAU); g.closePath(); g.fill(); }
  g.fillStyle = K; g.fillRect(3.55 * k, qy + 2.95 * k, 1.7 * k, 0.14 * k);
  g.fillStyle = "rgba(20,20,30,0.55)"; for (let i = 0; i < 5; i++) g.fillRect(3.55 * k, qy + 3.2 * k + i * 1.6 * u, (1.7 - (i % 3) * 0.35) * k, 0.6 * u);
  g.strokeStyle = K; g.lineWidth = 0.4 * u; seg(g, qx, qy - 0.35 * k, qx + 2 * q, qy - 0.35 * k); seg(g, qx, qy - 0.5 * k, qx, qy - 0.2 * k); seg(g, qx + 2 * q, qy - 0.5 * k, qx + 2 * q, qy - 0.2 * k);
  const ty = H - W / 2;
  g.fillStyle = B; g.beginPath(); g.arc(3 * k, ty, 3 * k, 0, Math.PI); g.closePath(); g.fill();
  g.fillStyle = C2; g.beginPath(); g.arc(3 * k, ty + 0.3 * k, 1.6 * k, 0, Math.PI); g.closePath(); g.fill();
  g.fillStyle = OW; disc(g, 3 * k, ty + 1.9 * k, 0.35 * k);
  pC_grain(g, W, H, r, u, 700, 0.05, 0.08);
}

const PART_C = [
  { id: "artNouveau", name: "Nouveau Sendy", draw(g, W, H, c, r) { pC_nouveau(g, W, H, c, r); } },
  { id: "fauvism", name: "Wild Colours", draw(g, W, H, c, r) { pC_fauve(g, W, H, c, r); } },
  { id: "cubism", name: "Facets", draw(g, W, H, c, r) { pC_cubism(g, W, H, c, r); } },
  { id: "woodcut", name: "Woodcut", draw(g, W, H, c, r) { pC_woodcut(g, W, H, c, r); } },
  { id: "constructivist", name: "Megaphone", draw(g, W, H, c, r) { pC_constructivist(g, W, H, c, r); } },
  { id: "bauhaus", name: "Form & Send", draw(g, W, H, c, r) { pC_bauhaus(g, W, H, c, r); } },
];

// ===== Painter D: Art Deco, Surrealism, Pop Art, Psychedelia, Op Art, Swiss Style =====================================

// --- shared colour helpers -------------------------------------------------------------------------------------------
// hex -> [h, s, l] (0..1)
function pD_hsl(hex) {
  const [r, gg, b] = rgbOf(hex).map((v) => v / 255);
  const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (gg - b) / d + (gg < b ? 6 : 0) : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4; h /= 6;
  }
  return [h, s, l];
}
// [h, s, l] -> hex
function pD_fromHsl(h, s, l) {
  h = ((h % 1) + 1) % 1;
  const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return "#" + [f(0), f(8), f(4)].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
}
// a saturated version of a colour at lightness l
function pD_vivid(hex, l = 0.55) { const [h, s] = pD_hsl(hex); return pD_fromHsl(h, Math.max(s, 0.78), l); }
// the complementary hue, vivid
function pD_comp(hex, l = 0.55) { const [h, s] = pD_hsl(hex); return pD_fromHsl(h + 0.5, Math.max(s, 0.78), l); }
// fine film grain
function pD_grain(g, W, H, r, u, n, a) {
  for (let k = 0; k < 2; k++) {
    g.fillStyle = k ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`; g.beginPath();
    for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H, s = (0.2 + r() * 0.45) * u; g.rect(x, y, s, s); }
    g.fill();
  }
}
// a rounded-rect path (left radius rl, right radius rr) added to the current path
function pD_rr(g, x, y, w, h, rl, rr) {
  g.moveTo(x + rl, y); g.lineTo(x + w - rr, y); g.arcTo(x + w, y, x + w, y + h, rr); g.lineTo(x + w, y + h - rr);
  g.arcTo(x + w, y + h, x, y + h, rr); g.lineTo(x + rl, y + h); g.arcTo(x, y + h, x, y, rl); g.lineTo(x, y + rl);
  g.arcTo(x, y, x + w, y, rl); g.closePath();
}

// --- 1. Art Deco ------------------------------------------------------------------------------------------------------
// banded metallic gold gradient
function pD_gold(g, x0, y0, x1, y1, a = 1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  [[0, "#6a4110"], [0.18, "#d9a84a"], [0.36, "#fff0bc"], [0.5, "#c58f2c"], [0.68, "#f6d985"], [0.86, "#a8731f"], [1, "#5f3a0c"]]
    .forEach(([t, cc]) => gr.addColorStop(t, a === 1 ? cc : alpha(cc, a)));
  return gr;
}
// one geometric deco letter, filled with the current fillStyle; top-left (x, y), box w x h, stem t, hairline b
function pD_decoGlyph(g, ch, x, y, w, h, t, b) {
  const R = (a, bb, cc, d) => g.rect(x + a, y + bb, cc, d);
  g.beginPath();
  if (ch === "E") { R(0, 0, t, h); R(0, 0, w, b); R(0, h / 2 - b / 2, w * 0.8, b); R(0, h - b, w, b); g.fill(); }
  else if (ch === "T") { R(0, 0, w, b); R(w / 2 - t / 2, 0, t, h); g.fill(); }
  else if (ch === "N") { R(0, 0, t * 0.8, h); R(w - t * 0.8, 0, t * 0.8, h); g.moveTo(x, y); g.lineTo(x + t, y); g.lineTo(x + w, y + h); g.lineTo(x + w - t, y + h); g.closePath(); g.fill(); }
  else if (ch === "D") { pD_rr(g, x, y, w, h, 0, w * 0.5); pD_rr(g, x + t, y + b, w - 2 * t, h - 2 * b, 0, (w - 2 * t) * 0.5); g.fill("evenodd"); }
  else if (ch === "O") { pD_rr(g, x, y, w, h, w / 2, w / 2); pD_rr(g, x + t, y + b, w - 2 * t, h - 2 * b, (w - 2 * t) / 2, (w - 2 * t) / 2); g.fill("evenodd"); }
  else if (ch === "W") {
    const P = (pts) => { g.moveTo(x + pts[0][0], y + pts[0][1]); for (const [px, py] of pts.slice(1)) g.lineTo(x + px, y + py); g.closePath(); };
    P([[0, 0], [t * 0.95, 0], [w * 0.27 + t / 2, h], [w * 0.27 - t / 2, h]]);
    P([[w * 0.27 - b / 2, h], [w * 0.27 + b / 2, h], [w * 0.5 + b / 2, 0], [w * 0.5 - b / 2, 0]]);
    P([[w * 0.5 - t / 2, 0], [w * 0.5 + t / 2, 0], [w * 0.73 + t / 2, h], [w * 0.73 - t / 2, h]]);
    P([[w * 0.73 - b / 2, h], [w * 0.73 + b / 2, h], [w, 0], [w - b, 0]]);
    g.fill();
  } else if (ch === "S") {
    const h1 = h / 2 + b / 2;
    for (const [yy, ex] of [[0, [x + w / 2, y + h1 * 0.42, w, h1 * 0.58 - b]], [h / 2 - b / 2, [x - 1, y + h / 2 - b / 2 + b, w / 2 + 1, h1 * 0.58 - b]]]) {
      g.save(); g.beginPath(); g.rect(x - 2, y - 2, w + 4, h + 4); g.rect(ex[0], ex[1], ex[2], ex[3]); g.clip("evenodd");
      const ro = Math.min(w, h1) / 2, ri = Math.min(w - 2 * t, h1 - 2 * b) / 2;
      g.beginPath(); pD_rr(g, x, y + yy, w, h1, ro, ro); pD_rr(g, x + t, y + yy + b, w - 2 * t, h1 - 2 * b, ri, ri); g.fill("evenodd");
      g.restore();
    }
  }
}
// a deco word centred at cx, top y: gold letters with a dark relief shadow
function pD_decoWord(g, word, cx, y, w, h, gap, u, shadow) {
  const wid = (ch) => (ch === "W" ? w * 1.45 : ch === " " ? w * 0.5 : w);
  const total = [...word].reduce((s, ch) => s + wid(ch), 0) + gap * (word.length - 1);
  const t = w * 0.27, b = Math.max(0.9 * u, h * 0.085);
  for (const pass of [0, 1]) {
    let x = cx - total / 2;
    for (const ch of word) {
      if (ch !== " ") {
        if (pass === 0) { g.fillStyle = shadow; pD_decoGlyph(g, ch, x + 0.9 * u, y + 0.9 * u, wid(ch), h, t, b); }
        else { g.fillStyle = pD_gold(g, x, y, x + wid(ch) * 0.6, y + h); pD_decoGlyph(g, ch, x, y, wid(ch), h, t, b); }
      }
      x += wid(ch) + gap;
    }
  }
}
// a stylised deco cloud: flat base, stacked round lobes, parallel contour lines
function pD_decoCloud(g, x, y, w, fill, line, u, flip) {
  const lobes = flip ? [[0.78, 0.2], [0.5, 0.27], [0.22, 0.17]] : [[0.22, 0.2], [0.5, 0.27], [0.78, 0.17]];
  const shape = (k) => {
    g.beginPath(); g.moveTo(x - w / 2 + k, y);
    for (const [fx, fr] of lobes) { const R = Math.max(0.5, w * fr - k); g.arc(x - w / 2 + w * fx, y, R, Math.PI, 0); }
    g.lineTo(x + w / 2 - k, y); g.closePath();
  };
  shape(0); g.fillStyle = fill; g.fill(); g.strokeStyle = line; g.lineWidth = 1.3 * u; g.stroke();
  g.lineWidth = 0.6 * u;
  for (let k = 2.2 * u; k < w * 0.15; k += 2.2 * u) { g.save(); shape(0); g.clip(); shape(k); g.stroke(); g.restore(); }
  g.lineWidth = 0.9 * u; seg(g, x - w / 2 - 3 * u, y, x + w / 2 + 3 * u, y);
}
// a row of zigzag chevrons pointing up
function pD_zig(g, x0, x1, y, h, n) {
  const step = (x1 - x0) / n; g.beginPath(); g.moveTo(x0, y);
  for (let i = 0; i < n; i++) { g.lineTo(x0 + step * (i + 0.5), y - h); g.lineTo(x0 + step * (i + 1), y); }
  g.stroke();
}

// --- 2. Surrealism ----------------------------------------------------------------------------------------------------
// a soft shadow ellipse cast on the ground
function pD_shadow(g, x, y, rx, ry, a) {
  g.save(); g.translate(x, y); g.scale(1, ry / rx);
  const rg = g.createRadialGradient(0, 0, 0, 0, 0, rx); rg.addColorStop(0, `rgba(30,18,40,${a})`); rg.addColorStop(0.6, `rgba(30,18,40,${a * 0.6})`); rg.addColorStop(1, "rgba(30,18,40,0)");
  g.fillStyle = rg; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill(); g.restore();
}
// the flame turned into a long silk ribbon with twists
function pD_ribbon(g, x0, y0, len, w0, u, sway) {
  const N = 90, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = x0 + Math.sin(t * 5.2) * len * 0.2 * Math.min(1, t * 2.2) * sway + t * t * len * 0.12 * sway, y = y0 + t * len;
    pts.push([x, y, t]);
  }
  for (let i = 0; i < N; i++) {
    const [xa, ya, ta] = pts[i], [xb, yb, tb] = pts[i + 1];
    const tw = (t) => Math.cos(t * 10.5 + 0.4) * w0 * (1 - t * 0.55);
    const wa = tw(ta), wb = tw(tb);
    const front = (wa + wb) > 0;
    const m = Math.abs(wa + wb) / (2 * w0);
    g.fillStyle = front ? mix("#ff8a1e", "#ffd23a", Math.min(1, m * 1.2)) : mix("#c6400e", "#ff6a1c", m);
    poly(g, [[xa - wa, ya], [xa + wa, ya], [xb + wb, yb + 0.4], [xb - wb, yb + 0.4]]);
  }
  g.strokeStyle = "rgba(120,30,0,0.35)"; g.lineWidth = 0.35 * u;
  for (const sg of [-1, 1]) { g.beginPath(); pts.forEach(([x, y, t], i) => { const w = Math.cos(t * 10.5 + 0.4) * w0 * (1 - t * 0.55) * sg; i ? g.lineTo(x + w, y) : g.moveTo(x + w, y); }); g.stroke(); }
}

// --- 3. Pop Art -------------------------------------------------------------------------------------------------------
// a Ben-Day dot field on a 45-degree screen; rad(x, y) gives each dot's radius
function pD_benday(g, x, y, w, h, step, col, rad) {
  g.fillStyle = col; g.beginPath();
  const cx = x + w / 2, cy = y + h / 2, n = Math.ceil(Math.hypot(w, h) / step / 2) + 1, ca = Math.SQRT1_2;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const px = cx + (i - j) * ca * step, py = cy + (i + j) * ca * step;
    if (px < x - step || px > x + w + step || py < y - step || py > y + h + step) continue;
    const rr = rad(px, py); if (rr <= 0.05) continue;
    g.moveTo(px + rr, py); g.arc(px, py, rr, 0, TAU);
  }
  g.fill();
}
// a comic panel: clipped to the inner pill and its own box, with a heavy black border
function pD_panel(g, pill, x, y, w, h, lw, fn) {
  g.save(); g.clip(pill); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(); g.restore();
  g.save(); g.clip(pill); g.strokeStyle = INK; g.lineWidth = lw; g.strokeRect(x, y, w, h); g.restore();
  g.save(); g.beginPath(); g.rect(x - lw, y - lw, w + 2 * lw, h + 2 * lw); g.clip(); g.strokeStyle = INK; g.lineWidth = lw * 2; g.stroke(pill); g.restore();
}
// a one-ink plate palette for an offset silkscreen pass
function pD_plate(col) { const o = {}; for (const k of Object.keys(SENDY_PAL)) o[k] = col; return o; }
// big comic lettering with a black outline and a drop-block
function pD_popWord(g, text, x, y, px, rot, fill, block, u) {
  g.save(); g.translate(x, y); g.rotate(rot); g.transform(1, 0, -0.18, 1, 0, 0);
  g.font = `italic 900 ${px}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = px * 0.16;
  for (let k = 1; k <= 5; k++) { g.strokeText(text, k * 0.55 * u, k * 0.55 * u); }
  g.fillStyle = block; g.strokeStyle = INK; g.lineWidth = px * 0.11; g.strokeText(text, 0, 0); g.fillText(text, 0, 0);
  g.fillStyle = fill; g.fillText(text, 0, 0);
  g.fillStyle = "rgba(255,255,255,0.85)"; g.save(); g.beginPath(); g.rect(-1000, -px * 0.5, 2000, px * 0.22); g.clip(); g.fillText(text, -px * 0.02, -px * 0.02); g.restore();
  g.restore();
}

// --- 4. Psychedelia ---------------------------------------------------------------------------------------------------
// a word squeezed and bulged into an envelope by horizontal slices: half(t) = half width at t (0 top, 1 bottom), wave(t) = x shift
function pD_warpWord(g, text, cx, y0, h, half, wave, fill, line, lw, u) {
  g.save(); g.font = `900 100px ${FONT}`; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.lineJoin = "round";
  const tw = g.measureText(text).width, cap = 72, sy = h / cap, N = Math.max(30, Math.ceil(h / (0.7 * u)));
  for (const pass of [0, 2]) {
    for (let j = -3; j < N + 3; j++) {
      const t0 = j / N, tc = Math.max(0, Math.min(1, (j + 0.5) / N)), sx = (half(tc) * 2) / tw;
      const ya = Math.floor(y0 + t0 * h), yb = Math.ceil(y0 + (t0 + 1 / N) * h) + 1; g.save(); g.beginPath(); g.rect(cx - 4000, ya, 8000, yb - ya); g.clip();
      g.translate(cx + wave(tc), y0); g.scale(sx, sy); g.translate(0, cap);
      if (pass === 0) { g.strokeStyle = line; g.lineWidth = (lw * 2.2) / sy; g.strokeText(text, 0, 0); }
      else if (pass === 1) { g.strokeStyle = fill[2]; g.lineWidth = (lw * 0.9) / sy; g.strokeText(text, 0, 0); }
      else { const gr = g.createLinearGradient(0, -cap, 0, 0); gr.addColorStop(0, fill[0]); gr.addColorStop(1, fill[1]); g.fillStyle = gr; g.fillText(text, 0, 0); }
      g.restore();
    }
  }
  // the centres of each letter along the bottom, for drips
  const out = []; let acc = -tw / 2; const sx1 = (half(1) * 2) / tw;
  for (const ch of text) { const cw = g.measureText(ch).width; out.push(cx + wave(1) + (acc + cw / 2) * sx1); acc += cw; }
  g.restore();
  return out;
}
// one paisley in unit space (round end at the bottom, curling tip at the top right)
function pD_paisleyPath() {
  const p = new Path2D(); p.moveTo(0.5, 0.25); p.arc(0, 0.25, 0.5, 0, Math.PI);
  p.bezierCurveTo(-0.52, -0.35, 0.05, -0.55, 0.5, -1.0); p.bezierCurveTo(0.34, -0.62, 0.56, -0.25, 0.5, 0.25); p.closePath(); return p;
}
// a paisley with nested rings, dots and a dotted outline
function pD_paisley(g, x, y, s, rot, cols, dotCol, u) {
  const P = pD_paisleyPath();
  g.save(); g.translate(x, y); g.rotate(rot);
  for (let k = 0; k < 4; k++) {
    const sc = s * (1 - k * 0.22);
    g.save(); g.translate(0, 0.25 * s * k * 0.22); g.scale(sc, sc);
    g.fillStyle = cols[k % cols.length]; g.fill(P); g.strokeStyle = INK; g.lineWidth = (0.7 * u) / sc; g.stroke(P);
    g.restore();
  }
  g.save(); g.scale(s * 1.12, s * 1.12); g.translate(0, -0.03); g.setLineDash([0.001, (1.6 * u) / (s * 1.12)]); g.lineCap = "round"; g.strokeStyle = dotCol; g.lineWidth = (0.9 * u) / (s * 1.12); g.stroke(P); g.restore();
  g.fillStyle = dotCol; disc(g, 0, s * 0.25 + s * 0.66 * 0.25, s * 0.08);
  g.restore();
}
// a wavy closed loop around (cx, cy): radius R, vertical stretch k
function pD_wavyLoop(g, cx, cy, R, k, amp, f1, ph) {
  g.beginPath();
  for (let i = 0; i <= 180; i++) {
    const a = (i / 180) * TAU, rr = R * (1 + amp * Math.sin(f1 * a + ph) + amp * 0.5 * Math.sin((f1 * 2 + 1) * a - ph * 1.3));
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * k; i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
}

// --- 5. Op Art --------------------------------------------------------------------------------------------------------
// lens warp: points within R of (cx, cy) are pushed out (p < 1, a swelling) or pulled in (p > 1)
function pD_lens(x, y, cx, cy, R, p) {
  const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
  if (d >= R || d < 1e-6) return [x, y];
  const f = (R * Math.pow(d / R, p)) / d; return [cx + dx * f, cy + dy * f];
}

// --- 6. Swiss Style ---------------------------------------------------------------------------------------------------
const pD_SWISS = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", Inter, sans-serif';
// a line of text, left aligned, in the Swiss face
function pD_txt(g, s, x, y, px, col, wt = 400, align = "left") {
  g.font = `${wt} ${px}px ${pD_SWISS}`; g.textAlign = align; g.textBaseline = "alphabetic"; g.fillStyle = col; g.fillText(s, x, y);
}

const PART_D = [
  // ===================================================================================================================
  {
    id: "artDeco", name: "Send Tower",
    draw(g, W, H, c, r) {
      const u = W / 120, cx = W / 2, lb = isLight(c.base);
      // night sky
      const skyT = lb ? mix(c.base, "#cdbb92", 0.35) : dark(c.base, 0.6), skyB = lb ? c.base : mix(c.base, "#000000", 0.1);
      const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, skyT); sky.addColorStop(0.7, skyB); sky.addColorStop(1, mix(skyB, c.ink2, lb ? 0.12 : 0.18));
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      // fine gold pinstripes
      g.strokeStyle = lb ? "rgba(140,98,30,0.22)" : "rgba(230,190,100,0.13)"; g.lineWidth = 0.35 * u;
      g.beginPath(); for (let x = 1.1 * u; x < W; x += 2.4 * u) { g.moveTo(x, 0); g.lineTo(x, H); } g.stroke();
      // stars
      for (let i = 0; i < 26; i++) { const x = W * (0.08 + r() * 0.84), y = H * (0.02 + r() * 0.3); sparkles(g, [[x, y, 0.8 + r() * 1.4]], lb ? "#a9781f" : "#ffe7a3", u); }
      const T0 = W * 1.22, baseY = H - W * 1.07, L = baseY - T0;
      // searchlight beams
      g.save(); if (!lb) g.globalCompositeOperation = "lighter";
      for (const [sx, tx, tw] of [[cx - 0.2 * W, cx + 0.55 * W, 0.2 * W], [cx + 0.2 * W, cx - 0.55 * W, 0.2 * W], [cx - 0.36 * W, cx - 0.05 * W, 0.12 * W], [cx + 0.36 * W, cx + 0.05 * W, 0.12 * W]]) {
        const ty = H * 0.04, gr = g.createLinearGradient(sx, baseY, tx, ty);
        gr.addColorStop(0, alpha(lb ? c.ink2 : light(c.ink2, 0.5), lb ? 0.3 : 0.34)); gr.addColorStop(1, alpha(c.ink2, 0));
        g.fillStyle = gr; poly(g, [[sx - 1.5 * u, baseY], [sx + 1.5 * u, baseY], [tx + tw / 2, ty], [tx - tw / 2, ty]]);
      }
      g.restore();
      // the sunburst fan, rising from the spire tip
      const fy = T0, FR = W * 0.8, N = 30, enamel = lb ? mix(c.ink, "#1d1d28", 0.35) : mix(c.ink, skyT, 0.45);
      g.save(); g.beginPath(); g.rect(0, 0, W, fy); g.clip();
      for (let i = 0; i < N; i++) {
        const a0 = Math.PI + (i * Math.PI) / N, a1 = a0 + Math.PI / N, Rr = i % 2 ? FR * 0.74 : FR;
        g.beginPath(); g.moveTo(cx, fy); g.arc(cx, fy, Rr, a0 + 0.012, a1 - 0.012); g.closePath();
        if (i % 2 === 0) { const gr = g.createRadialGradient(cx, fy, 0, cx, fy, Rr); gr.addColorStop(0, "rgba(255,240,190,0.95)"); gr.addColorStop(0.45, "rgba(226,170,70,0.85)"); gr.addColorStop(1, "rgba(150,96,24,0.55)"); g.fillStyle = gr; }
        else g.fillStyle = alpha(enamel, 0.92);
        g.fill();
      }
      g.lineWidth = 0.5 * u; g.strokeStyle = "rgba(120,78,16,0.8)";
      for (let i = 0; i <= N; i++) { const a = Math.PI + (i * Math.PI) / N; seg(g, cx, fy, cx + Math.cos(a) * FR, fy + Math.sin(a) * FR); }
      for (const [rr, w] of [[0.28, 1.6], [0.34, 0.6], [0.56, 0.6], [0.6, 1.4]]) { g.strokeStyle = pD_gold(g, cx - FR, fy - FR, cx + FR, fy); g.lineWidth = w * u; g.beginPath(); g.arc(cx, fy, FR * rr, Math.PI, TAU); g.stroke(); }
      g.fillStyle = pD_gold(g, cx - FR * 0.2, fy - FR * 0.2, cx + FR * 0.2, fy); g.beginPath(); g.arc(cx, fy, FR * 0.2, Math.PI, TAU); g.fill();
      // zigzag between rings
      g.strokeStyle = pD_gold(g, cx - FR, fy, cx + FR, fy); g.lineWidth = 0.6 * u; g.beginPath();
      for (let i = 0; i <= 60; i++) { const a = Math.PI + (i / 60) * Math.PI, rr = FR * (i % 2 ? 0.43 : 0.49); const x = cx + Math.cos(a) * rr, y = fy + Math.sin(a) * rr; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
      g.restore();
      g.fillStyle = pD_gold(g, 0, fy, W, fy); g.fillRect(0, fy - 0.4 * u, W, 1.4 * u); g.fillRect(0, fy + 2 * u, W, 0.5 * u);
      // the tower
      const tc = lb ? mix(c.base, "#191822", 0.86) : mix(c.base, "#08080f", 0.5);
      const body = (x0, x1, y0, y1) => {
        const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, light(tc, 0.22)); gr.addColorStop(0.35, mix(tc, "#ffffff", 0.06)); gr.addColorStop(0.5, tc); gr.addColorStop(1, dark(tc, 0.5));
        g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      };
      const lit = mix("#ffd98a", c.ink2, 0.3);
      // the rest of Send Town: stepped towers behind, in shadow
      for (const [fx, hw, ft] of [[0.12, 0.1, 0.42], [0.88, 0.1, 0.5], [0.25, 0.09, 0.6], [0.75, 0.09, 0.66]]) {
        const bxc = W * fx, bw = W * hw, top = T0 + ft * L, bc = lb ? mix(tc, c.base, 0.35) : mix(tc, skyB, 0.35);
        for (let k = 0; k < 3; k++) {
          const w2 = bw * (1 - k * 0.28), y2 = top + (2 - k) * 0 - k * 5 * u;
          g.fillStyle = mix(bc, "#000000", 0.1 * k); g.fillRect(bxc - w2, y2, w2 * 2, baseY - y2);
          g.fillStyle = pD_gold(g, bxc - w2, 0, bxc + w2, 0, 0.7); g.fillRect(bxc - w2, y2, w2 * 2, 0.6 * u);
        }
        g.fillStyle = pD_gold(g, bxc - 1, 0, bxc + 1, 0, 0.8); g.fillRect(bxc - 0.3 * u, top - 22 * u, 0.6 * u, 8 * u);
        for (let y = top + 3 * u; y < baseY - 2 * u; y += 3 * u) for (let x = bxc - bw + 1.5 * u; x < bxc + bw - 1.5 * u; x += 3 * u) if (r() < 0.22) { g.fillStyle = alpha(lit, 0.6); g.fillRect(x, y, 1.2 * u, 1.5 * u); }
        g.strokeStyle = alpha("#e3b45a", 0.35); g.lineWidth = 0.35 * u; for (let x = bxc - bw + 2 * u; x < bxc + bw; x += 4 * u) seg(g, x, top + 2 * u, x, baseY);
      }
      const tiers = [[0.76, 1.0, 0.35], [0.56, 0.76, 0.27], [0.38, 0.56, 0.2], [0.22, 0.38, 0.135]];
      for (const [f0, f1, hw] of tiers.slice().reverse()) {
        const x0 = cx - hw * W, x1 = cx + hw * W, y0 = T0 + f0 * L, y1 = T0 + f1 * L;
        body(x0, x1, y0, y1);
        // windows between the fins
        const nF = Math.max(3, Math.round((x1 - x0) / (5.2 * u))), fw = (x1 - x0) / nF;
        g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(x0, y0, x1 - x0, y1 - y0);
        for (let k = 0; k < nF; k++) for (let y = y0 + 5 * u; y < y1 - 2.5 * u; y += 3.4 * u) {
          const on = r() < 0.32; g.fillStyle = on ? alpha(lit, 0.75 + r() * 0.25) : alpha(light(tc, 0.15), 0.6);
          g.fillRect(x0 + k * fw + fw * 0.28, y, fw * 0.44, 1.9 * u);
        }
        // vertical fins
        for (let k = 0; k <= nF; k++) { const x = x0 + k * fw, w = k === 0 || k === nF ? 1.2 * u : 0.7 * u; g.fillStyle = pD_gold(g, x - w, 0, x + w, 0); g.fillRect(x - w / 2, y0 + 2 * u, w, y1 - y0 - 2 * u); }
        g.fillStyle = pD_gold(g, cx - 1.6 * u, 0, cx + 1.6 * u, 0); g.fillRect(cx - 1.1 * u, y0 + 2 * u, 2.2 * u, y1 - y0 - 2 * u);
        // corner step blocks (wedding-cake setbacks)
        const sw = Math.min(6 * u, (x1 - x0) * 0.14);
        for (const sg of [-1, 1]) { const ex = sg < 0 ? x0 : x1 - sw; body(ex, ex + sw, y0 - 4.5 * u, y0); g.fillStyle = pD_gold(g, ex, 0, ex + sw, 0); g.fillRect(ex - 0.3 * u, y0 - 5 * u, sw + 0.6 * u, 0.9 * u); }
        // the ledge and its chevron band
        g.fillStyle = pD_gold(g, x0, y0, x1, y0 + 2 * u); g.fillRect(x0 - 1.5 * u, y0, x1 - x0 + 3 * u, 1.7 * u);
        g.fillStyle = alpha(enamel, 0.95); g.fillRect(x0, y0 + 1.7 * u, x1 - x0, 3.2 * u);
        g.strokeStyle = pD_gold(g, x0, 0, x1, 0); g.lineWidth = 0.6 * u; pD_zig(g, x0, x1, y0 + 4.7 * u, 2.6 * u, Math.round((x1 - x0) / (3.2 * u)));
      }
      // crown: three stacked steps with arched lights
      const cTop = T0 + 0.1 * L, cBot = T0 + 0.22 * L;
      for (let k = 0; k < 3; k++) {
        const hw = W * (0.105 - k * 0.022), y0 = cBot - ((k + 1) * (cBot - cTop)) / 3, y1 = cBot - (k * (cBot - cTop)) / 3;
        body(cx - hw, cx + hw, y0, y1);
        g.fillStyle = pD_gold(g, cx - hw, y0, cx + hw, y0); g.fillRect(cx - hw - 0.8 * u, y0, 2 * hw + 1.6 * u, 1.1 * u);
        const na = 3 + (2 - k) * 2, aw = (2 * hw) / na;
        for (let i = 0; i < na; i++) { const ax = cx - hw + aw * (i + 0.5), ah = (y1 - y0) * 0.55; g.fillStyle = alpha(lit, 0.9); g.beginPath(); g.moveTo(ax - aw * 0.22, y1 - 0.8 * u); g.lineTo(ax - aw * 0.22, y1 - ah + aw * 0.22); g.arc(ax, y1 - ah + aw * 0.22, aw * 0.22, Math.PI, 0); g.lineTo(ax + aw * 0.22, y1 - 0.8 * u); g.fill(); }
      }
      // spire
      g.fillStyle = pD_gold(g, cx - 2 * u, 0, cx + 2 * u, 0); poly(g, [[cx, T0 - 1 * u], [cx + 2.3 * u, cTop], [cx - 2.3 * u, cTop]]);
      for (let k = 0; k < 4; k++) { const y = cTop - (k + 1) * (cTop - T0) * 0.16, w = 2.6 * u * (1 - k * 0.18); g.fillRect(cx - w, y, 2 * w, 0.8 * u); }
      // stylised clouds in front of the lower tiers
      const cf = lb ? mix(c.base, "#ffffff", 0.6) : mix(skyB, "#c8c0e8", 0.28), cl = lb ? "#9a6c1c" : "#e3b45a";
      pD_decoCloud(g, W * 0.15, T0 + 0.62 * L, W * 0.46, cf, cl, u, false);
      pD_decoCloud(g, W * 0.86, T0 + 0.83 * L, W * 0.42, cf, cl, u, true);
      pD_decoCloud(g, W * 0.9, T0 + 0.33 * L, W * 0.3, cf, cl, u, true);
      // the plaque: SEND TOWN
      const pT = baseY, pB = baseY + W * 0.52, px0 = W * 0.1, px1 = W * 0.9, st = 3 * u;
      const plq = [[px0 + st * 2, pT], [px1 - st * 2, pT], [px1 - st * 2, pT + st], [px1 - st, pT + st], [px1 - st, pT + st * 2], [px1, pT + st * 2], [px1, pB - st * 2], [px1 - st, pB - st * 2], [px1 - st, pB - st], [px1 - st * 2, pB - st], [px1 - st * 2, pB], [px0 + st * 2, pB], [px0 + st * 2, pB - st], [px0 + st, pB - st], [px0 + st, pB - st * 2], [px0, pB - st * 2], [px0, pT + st * 2], [px0 + st, pT + st * 2], [px0 + st, pT + st], [px0 + st * 2, pT + st]];
      const eg = g.createLinearGradient(0, pT, 0, pB); eg.addColorStop(0, dark(c.ink, 0.78)); eg.addColorStop(0.5, dark(c.ink, 0.55)); eg.addColorStop(1, dark(c.ink, 0.82));
      path(g, plq); g.fillStyle = eg; g.fill(); g.strokeStyle = pD_gold(g, px0, pT, px1, pB); g.lineWidth = 1.6 * u; g.stroke();
      g.lineWidth = 0.4 * u; g.strokeStyle = "rgba(255,226,150,0.25)"; g.beginPath(); for (let x = px0 + 4 * u; x < px1 - 3 * u; x += 1.6 * u) { g.moveTo(x, pT + 3 * u); g.lineTo(x, pB - 3 * u); } g.stroke();
      g.strokeStyle = pD_gold(g, px0, pT, px1, pB); g.lineWidth = 0.5 * u; g.strokeRect(px0 + 3.4 * u, pT + 3.4 * u, px1 - px0 - 6.8 * u, pB - pT - 6.8 * u);
      const lh = (pB - pT) * 0.31, lw = lh * 0.58;
      pD_decoWord(g, "SEND", cx, pT + (pB - pT) * 0.13, lw, lh, 2.4 * u, u, "rgba(0,0,0,0.55)");
      pD_decoWord(g, "TOWN", cx, pT + (pB - pT) * 0.56, lw, lh, 2.4 * u, u, "rgba(0,0,0,0.55)");
      // chevron stack in the tail
      g.strokeStyle = pD_gold(g, 0, 0, W, 0); g.lineWidth = 0.9 * u;
      for (let k = 0; k < 9; k++) { const y = pB + 6 * u + k * 4.2 * u, hw = W * 0.34; g.beginPath(); g.moveTo(cx - hw, y + 5 * u); g.lineTo(cx, y); g.lineTo(cx + hw, y + 5 * u); g.stroke(); }
      // the geometric frame
      g.save(); g.lineJoin = "miter";
      for (const [ins, w] of [[3.4, 1.4], [6, 0.5]]) { const k = ins * u; rrect(g, k, k, W - 2 * k, H - 2 * k, W / 2 - k); g.strokeStyle = pD_gold(g, 0, 0, W, H * 0.3); g.lineWidth = w * u; g.stroke(); }
      for (const sg of [-1, 1]) for (const yy of [H * 0.42, H * 0.62]) { const x = sg < 0 ? 4.7 * u : W - 4.7 * u; g.fillStyle = pD_gold(g, x - 2 * u, yy - 4 * u, x + 2 * u, yy + 4 * u); poly(g, [[x, yy - 5 * u], [x + 1.8 * u, yy], [x, yy + 5 * u], [x - 1.8 * u, yy]]); }
      g.restore();
      // Sendy launching off the spire, in a gold halo
      const sy = W * 0.66, s = W * 0.56;
      mist(g, cx, sy, s * 0.75, lb ? "#ffe6a0" : "#ffd27a", lb ? 0.5 : 0.4);
      sendy(g, cx, sy, s, { mood: "grin", arms: [2.15, 2.15] });
    },
  },
  // ===================================================================================================================
  {
    id: "surreal", name: "Dream Send",
    draw(g, W, H, c, r) {
      const u = W / 120, cx = W / 2, hz = H * 0.64, lb = isLight(c.base);
      // dream sky tinted by the deck colour
      const sT = lb ? mix(c.base, "#5d6fa0", 0.45) : mix(c.base, "#0a1030", 0.2), sM = mix(c.base, "#6f86b8", lb ? 0.55 : 0.5), sL = mix(c.base, "#f6dcb0", 0.75);
      const sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, sT); sky.addColorStop(0.5, sM); sky.addColorStop(0.86, mix(sM, sL, 0.7)); sky.addColorStop(1, sL);
      g.fillStyle = sky; g.fillRect(0, 0, W, hz + 1);
      mist(g, W * 0.05, hz, W * 0.9, "#ffe2b0", 0.5);
      // long smooth cloud bars
      for (let i = 0; i < 7; i++) {
        const y = H * (0.08 + r() * 0.42), x = W * (r() * 1.0), w = W * (0.3 + r() * 0.45), h = (1.4 + r() * 2.6) * u;
        g.save(); g.translate(x, y); g.scale(1, h / w);
        const cg = g.createRadialGradient(0, -w * 0.15, 0, 0, 0, w); cg.addColorStop(0, alpha("#fff6e6", 0.5)); cg.addColorStop(0.5, alpha("#f0dcc8", 0.22)); cg.addColorStop(1, alpha("#f0dcc8", 0));
        g.fillStyle = cg; disc(g, 0, 0, w); g.restore();
      }
      // the eye-moon
      const mx = W * 0.58, my = W * 0.8, mR = W * 0.28;
      mist(g, mx, my, mR * 2.1, "#fff4d8", 0.45);
      const mg = g.createRadialGradient(mx - mR * 0.45, my - mR * 0.35, mR * 0.1, mx, my, mR);
      mg.addColorStop(0, "#fffaec"); mg.addColorStop(0.55, "#ece0c4"); mg.addColorStop(1, "#a89eac");
      g.fillStyle = mg; disc(g, mx, my, mR);
      for (let i = 0; i < 9; i++) { const a = r() * TAU, d = mR * (0.55 + r() * 0.35), cr = mR * (0.04 + r() * 0.07); g.fillStyle = "rgba(110,95,110,0.18)"; disc(g, mx + Math.cos(a) * d, my + Math.sin(a) * d, cr); g.fillStyle = "rgba(255,255,255,0.25)"; disc(g, mx + Math.cos(a) * d - cr * 0.25, my + Math.sin(a) * d - cr * 0.25, cr * 0.6); }
      const ew = mR * 1.32, eh = mR * 0.62, ey = my + mR * 0.04;
      const almond = () => { g.beginPath(); g.moveTo(mx - ew / 2, ey); g.quadraticCurveTo(mx, ey - eh * 1.15, mx + ew / 2, ey); g.quadraticCurveTo(mx, ey + eh * 1.0, mx - ew / 2, ey); g.closePath(); };
      almond(); const sg2 = g.createRadialGradient(mx, ey, 0, mx, ey, ew / 2); sg2.addColorStop(0, "#ffffff"); sg2.addColorStop(0.7, "#ecebf0"); sg2.addColorStop(1, "#c7b8bf"); g.fillStyle = sg2; g.fill();
      g.save(); almond(); g.clip();
      const ix = mx - mR * 0.1, iy = ey + eh * 0.12, iR = eh * 0.5, irisC = mix(pD_vivid(c.ink2, 0.5), "#4a6fa0", 0.25);
      const ig = g.createRadialGradient(ix, iy, iR * 0.2, ix, iy, iR); ig.addColorStop(0, light(irisC, 0.35)); ig.addColorStop(0.6, irisC); ig.addColorStop(1, dark(irisC, 0.6));
      g.fillStyle = ig; disc(g, ix, iy, iR);
      g.strokeStyle = alpha(dark(irisC, 0.5), 0.5); g.lineWidth = 0.3 * u; for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; seg(g, ix + Math.cos(a) * iR * 0.45, iy + Math.sin(a) * iR * 0.45, ix + Math.cos(a) * iR * 0.95, iy + Math.sin(a) * iR * 0.95); }
      g.fillStyle = "#0b0a10"; disc(g, ix, iy, iR * 0.44); g.fillStyle = "rgba(255,255,255,0.9)"; disc(g, ix - iR * 0.3, iy - iR * 0.32, iR * 0.16); disc(g, ix + iR * 0.25, iy + iR * 0.2, iR * 0.06);
      const lid = g.createLinearGradient(0, ey - eh, 0, ey); lid.addColorStop(0, "rgba(90,60,80,0.45)"); lid.addColorStop(1, "rgba(90,60,80,0)"); g.fillStyle = lid; g.fillRect(mx - ew, ey - eh, ew * 2, eh);
      g.restore();
      g.strokeStyle = "#5a4450"; g.lineWidth = 0.8 * u; almond(); g.stroke();
      g.lineWidth = 0.5 * u; g.strokeStyle = "rgba(90,68,80,0.6)"; g.beginPath(); g.moveTo(mx - ew * 0.42, ey - eh * 0.42); g.quadraticCurveTo(mx, ey - eh * 1.35, mx + ew * 0.44, ey - eh * 0.4); g.stroke();
      g.strokeStyle = "#3e2c38"; g.lineWidth = 0.45 * u;
      for (let i = 1; i < 12; i++) { const t = i / 12, x = (1 - t) * (1 - t) * (mx - ew / 2) + 2 * (1 - t) * t * mx + t * t * (mx + ew / 2), y = (1 - t) * (1 - t) * ey + 2 * (1 - t) * t * (ey - eh * 1.15) + t * t * ey; const a = -Math.PI / 2 + (t - 0.5) * 1.6; seg(g, x, y, x + Math.cos(a) * 2.2 * u, y + Math.sin(a) * 2.2 * u); }
      // distant mesas in the haze
      g.fillStyle = alpha(mix(sM, "#8a7aa0", 0.4), 0.7);
      poly(g, [[0, hz], [0, hz - 7 * u], [W * 0.08, hz - 8 * u], [W * 0.12, hz - 5 * u], [W * 0.2, hz - 4.5 * u], [W * 0.24, hz]]);
      poly(g, [[W * 0.62, hz], [W * 0.66, hz - 6 * u], [W * 0.8, hz - 6.5 * u], [W * 0.84, hz - 3 * u], [W, hz - 3.5 * u], [W, hz]]);
      // the plain
      const gc1 = mix("#e7c999", c.base, 0.1), gc2 = mix("#6b4630", c.base, 0.3);
      const gg = g.createLinearGradient(0, hz, 0, H); gg.addColorStop(0, gc1); gg.addColorStop(0.35, mix(gc1, gc2, 0.4)); gg.addColorStop(1, gc2);
      g.fillStyle = gg; g.fillRect(0, hz, W, H - hz);
      g.strokeStyle = "rgba(80,50,30,0.12)"; g.lineWidth = 0.4 * u;
      for (let i = -8; i <= 8; i++) seg(g, cx + i * W * 0.02, hz, cx + i * W * 0.4, H);
      for (let k = 1; k < 14; k++) { const y = hz + (H - hz) * Math.pow(k / 14, 1.8); seg(g, 0, y, W, y); }
      g.strokeStyle = "rgba(255,240,210,0.35)"; g.lineWidth = 0.6 * u; seg(g, 0, hz + 0.3 * u, W, hz + 0.3 * u);
      // cast shadows: all long, all to the right (the sun sits low beyond the left edge)
      const sy = W * 1.6, s = W * 0.52, sxS = W * 0.43;
      pD_shadow(g, sxS + W * 0.3, hz + (H - hz) * 0.24, W * 0.42, 2.6 * u, 0.45);
      // dry cracks in the foreground
      g.lineCap = "round";
      for (let i = 0; i < 22; i++) { let x = r() * W, y = hz + (H - hz) * (0.3 + r() * 0.7); const k = (y - hz) / (H - hz); g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 5; j++) { x += (r() - 0.3) * 14 * u * k; y += (r() - 0.5) * 3 * u * k; g.lineTo(x, y); } g.strokeStyle = `rgba(60,35,25,${0.3 * k + 0.1})`; g.lineWidth = (0.3 + k * 0.6) * u; g.stroke(); g.save(); g.translate(0, 0.6 * u * k + 0.2 * u); g.strokeStyle = `rgba(255,235,200,${0.25 * k})`; g.lineWidth = 0.3 * u; g.stroke(); g.restore(); }
      g.lineCap = "butt";
      // the coin, balanced on its rim on a pebble
      const ppx = W * 0.3, ppy = hz + (H - hz) * 0.64, R = W * 0.2, tilt = 0.45;
      pD_shadow(g, ppx + W * 0.38, ppy + 0.6 * u, W * 0.42, 2.4 * u, 0.55);
      // the floating staircase to the sky door
      const dW = W * 0.19, dH = W * 0.36, dx = W * 0.79, dB = hz - W * 0.36;
      pD_shadow(g, W * 0.75, hz + (H - hz) * 0.08, W * 0.45, 1.8 * u, 0.35);
      const n = 9, x0 = W * 0.05, y0 = hz - W * 0.05, x1 = dx - dW / 2, sw = (x1 - x0) / n, sh = (y0 - dB) / n, D = [2.6 * u, -2.2 * u];
      const stone = mix("#d8c6a6", c.base, 0.12), prof = [[x0, y0 + 2 * u]];
      for (let k = 0; k < n; k++) { prof.push([x0 + k * sw, y0 - (k + 1) * sh]); prof.push([x0 + (k + 1) * sw, y0 - (k + 1) * sh]); }
      prof.push([x1, dB + 4 * u]);
      for (let k = 0; k < n; k++) {
        const ax = x0 + k * sw, ay = y0 - (k + 1) * sh;
        g.fillStyle = mix(stone, "#ffffff", 0.35); poly(g, [[ax, ay], [ax + sw, ay], [ax + sw + D[0], ay + D[1]], [ax + D[0], ay + D[1]]]);
        g.fillStyle = mix(stone, "#fff1d0", 0.55); poly(g, [[ax, ay], [ax, ay + sh], [ax + D[0], ay + sh + D[1]], [ax + D[0], ay + D[1]]]);
      }
      const pg = g.createLinearGradient(x0, y0, x1, dB); pg.addColorStop(0, mix(stone, "#3a2a3a", 0.45)); pg.addColorStop(1, mix(stone, "#3a2a3a", 0.25));
      path(g, prof); g.fillStyle = pg; g.fill(); g.strokeStyle = "rgba(60,40,50,0.4)"; g.lineWidth = 0.4 * u; g.stroke();
      // a tiny Sendling climbing
      sendling(g, x0 + sw * 6.5, y0 - 7 * sh - 2.4 * u, 4.4 * u, pD_vivid(c.ink, 0.6));
      // the door: a frame standing in the sky, opening on a daylit elsewhere
      const dl = dx - dW / 2, dt = dB - dH;
      g.fillStyle = "#3b2c33"; g.fillRect(dl - 2 * u, dt - 2 * u, dW + 4 * u, dH + 2.6 * u);
      g.fillStyle = mix("#6b5048", c.base, 0.15); g.fillRect(dl - 1.2 * u + D[0] * 0.5, dt - 1.2 * u + D[1] * 0.5, dW + 2.4 * u, dH + 1.2 * u);
      const og = g.createLinearGradient(0, dt, 0, dB); og.addColorStop(0, "#5fa6ff"); og.addColorStop(0.7, "#bfe2ff"); og.addColorStop(1, "#fff5dc");
      g.fillStyle = og; g.fillRect(dl, dt, dW, dH);
      g.fillStyle = "rgba(255,255,255,0.95)"; for (const [ox, oy, orr] of [[0.3, 0.3, 0.16], [0.5, 0.26, 0.2], [0.72, 0.32, 0.13], [0.45, 0.62, 0.1], [0.62, 0.6, 0.14]]) disc(g, dl + dW * ox, dt + dH * oy, dW * orr);
      g.fillStyle = "rgba(255,255,255,0.18)"; poly(g, [[dl, dB], [dl + dW, dB], [dl + dW + 10 * u, dB + 4 * u], [dl - 6 * u, dB + 4 * u]]);
      // the open door leaf swung out to the right
      const lf = [[dl + dW, dt], [dl + dW + dW * 0.42, dt + 3.5 * u], [dl + dW + dW * 0.42, dB - 1 * u], [dl + dW, dB]];
      const lgr = g.createLinearGradient(dl + dW, 0, dl + dW * 1.42, 0); lgr.addColorStop(0, "#7a5a4a"); lgr.addColorStop(1, "#3e2c30");
      g.fillStyle = lgr; poly(g, lf); g.strokeStyle = "rgba(255,230,200,0.3)"; g.lineWidth = 0.4 * u;
      for (const [a, b] of [[0.08, 0.45], [0.55, 0.92]]) { const q = (t, k) => [lf[0][0] + (lf[1][0] - lf[0][0]) * k, lf[0][1] + (lf[1][1] - lf[0][1]) * k + (dB - dt) * t]; path(g, [q(a, 0.2), q(a, 0.8), q(b, 0.8), q(b, 0.2)]); g.stroke(); }
      g.fillStyle = "#e8c070"; disc(g, lf[1][0] - dW * 0.1, (dt + dB) / 2 + 2 * u, 0.8 * u);
      // the coin itself: thick gold, tilted, impossibly at rest
      g.save(); g.translate(ppx, ppy); g.rotate(tilt);
      for (let k = 7; k > 0; k--) { g.save(); g.translate(-k * 0.45 * u, -R); g.scale(0.6, 1); g.fillStyle = k === 7 ? "#5a3a08" : mix("#a06a10", "#e0a83a", k / 7); disc(g, 0, 0, R); g.restore(); }
      g.save(); g.translate(0, -R); g.scale(0.6, 1); coin(g, 0, 0, R, u); g.restore();
      g.restore();
      g.fillStyle = "#6f5a52"; oval(g, ppx, ppy + 0.4 * u, 2.4 * u, 1.3 * u); g.fill(); g.fillStyle = "rgba(255,255,255,0.3)"; oval(g, ppx - 0.6 * u, ppy - 0.1 * u, 1 * u, 0.5 * u); g.fill();
      // Sendlings far out on the plain, with long shadows
      for (const [fx, fy, fs, col] of [[0.72, 0.1, 4.2, c.ink2], [0.85, 0.2, 5.6, "#ff8fc7"], [0.6, 0.06, 3.2, c.ink], [0.7, 0.42, 7.5, c.ink]]) {
        const x = W * fx, y = hz + (H - hz) * fy, ss = fs * u;
        pD_shadow(g, x + ss * 2.2, y + ss * 0.48, ss * 2.4, ss * 0.2, 0.6);
        sendling(g, x, y, ss, pD_vivid(col, 0.6));
      }
      // pebbles
      for (let i = 0; i < 26; i++) { const y = hz + (H - hz) * Math.pow(r(), 0.7), sz = (0.3 + ((y - hz) / (H - hz)) * 1.6) * u * (0.6 + r()), x = r() * W; g.fillStyle = "rgba(40,22,30,0.3)"; oval(g, x + sz * 2, y + sz * 0.3, sz * 2.4, sz * 0.35); g.fill(); g.fillStyle = mix("#8a6a58", "#d8b890", r()); oval(g, x, y, sz, sz * 0.7); g.fill(); }
      // Sendy floats, calm, the flame become a ribbon
      pD_ribbon(g, sxS, sy + s * 0.6, H * 0.2, s * 0.075, u, -1);
      mist(g, sxS, sy, s * 0.8, "#fff6d8", 0.3);
      sendy(g, sxS, sy, s, { mood: "bliss", flame: false, arms: [0.5, 0.62], lean: -0.04 });
      // eerie vignette and grain
      const vg = g.createRadialGradient(cx, H * 0.45, W * 0.4, cx, H * 0.45, H * 0.62); vg.addColorStop(0, "rgba(10,5,20,0)"); vg.addColorStop(1, "rgba(10,5,20,0.4)");
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
      pD_grain(g, W, H, r, u, 1400, 0.06);
    },
  },
  // ===================================================================================================================
  {
    id: "popArt", name: "Pow!",
    draw(g, W, H, c, r) {
      const u = W / 120, cx = W / 2, lw = 2 * u, gap = 3.2 * u, m = 3.6 * u;
      const A = pD_vivid(c.ink, 0.55), B = pD_vivid(c.ink2, 0.58), Ac = pD_comp(c.ink, 0.6), Bc = pD_comp(c.ink2, 0.55);
      g.fillStyle = c.base; g.fillRect(0, 0, W, H);
      const pill = new Path2D(); pill.roundRect(m, m, W - 2 * m, H - 2 * m, W / 2 - m);
      const x0 = m, wF = W - 2 * m;
      const y1 = W * 1.0, gTop = H - W * 0.42 - (wF - gap) - gap, gBot = H - W * 0.42;
      // panel 1: the SEND! burst
      pD_panel(g, pill, x0, 0, wF, y1, lw, () => {
        g.fillStyle = light(B, 0.75); g.fillRect(0, 0, W, y1);
        const bx = cx, by = y1 * 0.6;
        pD_benday(g, x0, 0, wF, y1, 3.2 * u, B, (x, y) => Math.min(1.5 * u, (Math.hypot(x - bx, y - by) / W) * 2.6 * u));
        g.strokeStyle = INK; g.lineWidth = 0.6 * u; for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU + r() * 0.05; seg(g, bx + Math.cos(a) * W * 0.4, by + Math.sin(a) * W * 0.4, bx + Math.cos(a) * W, by + Math.sin(a) * W); }
        path(g, starPts(bx, by, W * 0.46, W * 0.3, 13, 0.15)); g.fillStyle = INK; g.save(); g.translate(1.5 * u, 1.5 * u); g.fill(); g.restore();
        path(g, starPts(bx, by, W * 0.46, W * 0.3, 13, 0.15)); inked(g, Ac, 1.4 * u);
        path(g, starPts(bx, by, W * 0.34, W * 0.24, 13, 0.4)); inked(g, "#fff8e0", 1 * u);
        pD_popWord(g, "SEND!", bx, by + 0.5 * u, W * 0.26, -0.12, A, dark(A, 0.35), u);
      });
      // panel 2: Sendy in action
      const p2t = y1 + gap, p2b = gTop - gap, p2h = p2b - p2t;
      pD_panel(g, pill, x0, p2t, wF, p2h, lw, () => {
        g.fillStyle = "#fffdf4"; g.fillRect(0, p2t, W, p2h);
        const sx = cx + 4 * u, sy = p2t + p2h * 0.55, s = Math.min(W * 0.66, p2h * 0.5);
        pD_benday(g, x0, p2t, wF, p2h, 3 * u, B, (x, y) => 0.25 * u + Math.min(1.25 * u, (Math.hypot(x - sx, (y - sy) * 0.6) / W) * 2.2 * u));
        g.fillStyle = INK; g.beginPath();
        for (let i = 0; i < 64; i++) { const a = (i / 64) * TAU + r() * 0.04, r0 = s * (0.55 + r() * 0.25), wdt = 0.012 + r() * 0.02; g.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0); g.lineTo(sx + Math.cos(a - wdt) * W * 1.4, sy + Math.sin(a - wdt) * W * 1.4); g.lineTo(sx + Math.cos(a + wdt) * W * 1.4, sy + Math.sin(a + wdt) * W * 1.4); g.closePath(); }
        g.fill();
        // misregistered colour pass, then the key line, then halftone shading on the body
        const o = { mood: "grin", arms: [2.4, 1.2], lean: 0.08 };
        sendy(g, sx + 2.2 * u, sy + 1.5 * u, s, { ...o, style: "flat", line: "rgba(0,0,0,0)", pal: pD_plate(Ac) });
        sendy(g, sx, sy, s, { ...o, style: "flat", line: INK, lw: 1.5 * u });
        const bp = sendyParts(o).body;
        g.save(); g.translate(sx, sy); g.rotate(0.08); g.scale(s, s); g.clip(bp); g.setTransform(1, 0, 0, 1, 0, 0);
        pD_benday(g, sx - s * 0.4, sy - s * 0.55, s * 0.9, s * 1.1, 2 * u, "rgba(40,90,10,0.6)", (x, y) => { const d = (x - sx) / s - 0.2 + (y - sy) / s * 0.15; return d > 0 ? Math.min(1.1 * u, d * 9 * u) : 0; });
        g.restore();
        g.save(); g.translate(sx, sy); g.rotate(0.08); g.scale(s, s); g.strokeStyle = INK; g.lineWidth = (1.5 * u * 1.25) / s; g.stroke(bp); g.restore();
        bubble(g, x0 + wF * 0.33, p2t + p2h * 0.14, wF * 0.56, p2h * 0.15, sx - s * 0.15, sy - s * 0.42, "SEND IT!", Math.min(W * 0.085, p2h * 0.07), u);
        g.strokeStyle = INK; g.lineWidth = 0.7 * u; for (let i = 0; i < 3; i++) seg(g, sx + s * 0.42 + i * 2 * u, sy - s * 0.5 - i * 1.2 * u, sx + s * 0.52 + i * 2.6 * u, sy - s * 0.64 - i * 1.5 * u);
      });
      // panel 3: four Sendy heads, four ink schemes, silkscreen offset
      const cw = (wF - gap) / 2;
      const schemes = [[B, A], [A, Ac], [Ac, B], [INK, pD_vivid(c.ink, 0.62)]];
      schemes.forEach(([bg, body], i) => {
        const px = x0 + (i % 2) * (cw + gap), py = gTop + Math.floor(i / 2) * (cw + gap);
        pD_panel(g, pill, px, py, cw, cw, lw, () => {
          g.fillStyle = bg; g.fillRect(px, py, cw, cw);
          pD_benday(g, px, py, cw, cw, 2.6 * u, alpha(i === 3 ? "#ffffff" : dark(bg, 0.35), 0.45), (x, y) => 0.3 * u + ((y - py) / cw) * 0.9 * u);
          const pal = { body, limb: body, hand: light(body, 0.3), fin: dark(body, 0.2), brow: dark(body, 0.6), ring: dark(body, 0.5), cheek: "#ff6f9a" };
          const hx = px + cw / 2, hy = py + cw * 0.56, hs = cw * 1.28;
          sendy(g, hx + 2 * u, hy + 1.5 * u, hs, { mood: ["happy", "wink", "grin", "shock"][i], pal: pD_plate(schemes[(i + 1) % 4][1]), style: "flat", line: "rgba(0,0,0,0)" });
          sendy(g, hx, hy, hs, { mood: ["happy", "wink", "grin", "shock"][i], pal, style: "flat", line: INK, lw: 1.3 * u });
        });
      });
      // tail: a little POW panel
      pD_panel(g, pill, x0, gBot + gap, wF, H, lw, () => {
        g.fillStyle = A; g.fillRect(0, gBot, W, H);
        pD_benday(g, x0, gBot, wF, H - gBot, 2.6 * u, dark(A, 0.3), () => 0.8 * u);
        burst(g, cx, gBot + gap + W * 0.17, W * 0.2, "#fff8e0", u, 12);
        pD_popWord(g, "POW", cx, gBot + gap + W * 0.17, W * 0.14, 0.1, Bc, dark(Bc, 0.3), u);
      });
    },
  },
  // ===================================================================================================================
  {
    id: "psychedelic", name: "Far Out",
    draw(g, W, H, c, r) {
      const u = W / 120, cx = W / 2, lb = isLight(c.base);
      const A = pD_vivid(c.ink, 0.55), B = pD_vivid(c.ink2, 0.55), Ac = pD_comp(c.ink, 0.55), Bc = pD_comp(c.ink2, 0.52);
      const deep = c.base, deepD = lb ? mix(c.base, "#1a0a2a", 0.85) : dark(c.base, 0.45);
      const sy = H * 0.6;
      // concentric wavy colour bands, stretched down the deck
      const seq = [A, Ac, deep, B, Bc, deepD, Ac, A, deep, Bc, B, deepD];
      const maxR = Math.hypot(W * 0.6, H * 0.62 / 1.9);
      let k = 0;
      for (let R = maxR; R > W * 0.05; R -= 6.2 * u, k++) {
        pD_wavyLoop(g, cx, sy, R, 1.9, 0.05 + 0.02 * Math.sin(k), 6, k * 0.55); g.fillStyle = seq[k % seq.length]; g.fill();
        if (k % 3 === 0) { g.save(); g.setLineDash([0.001, 1.8 * u]); g.lineCap = "round"; g.strokeStyle = alpha("#ffffff", 0.7); g.lineWidth = 0.75 * u; g.stroke(); g.restore(); }
      }
      // radiating wavy aura: a rippling sunburst inside a wavy halo
      const r1 = W * 0.56;
      pD_wavyLoop(g, cx, sy, r1, 1.2, 0.035, 10, 1.1); g.fillStyle = INK; g.fill();
      g.save(); pD_wavyLoop(g, cx, sy, r1 - 1.4 * u, 1.2, 0.035, 10, 1.1); g.clip();
      g.fillStyle = deepD; g.fillRect(0, 0, W, H);
      const NRY = 22;
      for (let i = 0; i < NRY; i++) {
        const a0 = (i / NRY) * TAU, wd = TAU / NRY / 2, edge = (rr, off) => a0 + off + 0.13 * (rr / r1) * Math.sin(rr / u * 0.13 + i * 0.4) + 0.35 * (rr / r1);
        g.beginPath();
        for (let j = 0; j <= 30; j++) { const rr = (j / 30) * r1 * 1.3; const a = edge(rr, 0); const x = cx + Math.cos(a) * rr, y = sy + Math.sin(a) * rr * 1.2; j ? g.lineTo(x, y) : g.moveTo(x, y); }
        for (let j = 30; j >= 0; j--) { const rr = (j / 30) * r1 * 1.3; const a = edge(rr, wd); g.lineTo(cx + Math.cos(a) * rr, sy + Math.sin(a) * rr * 1.2); }
        g.closePath(); g.fillStyle = i % 2 ? B : A; g.fill();
      }
      pD_wavyLoop(g, cx, sy, W * 0.36, 1.2, 0.03, 10, 0.4); g.strokeStyle = INK; g.lineWidth = 3.4 * u; g.stroke(); g.strokeStyle = Ac; g.lineWidth = 2 * u; g.stroke(); g.setLineDash([0.001, 1.6 * u]); g.lineCap = "round"; g.strokeStyle = "#ffffff"; g.lineWidth = 0.7 * u; g.stroke(); g.setLineDash([]);
      g.restore();
      pD_wavyLoop(g, cx, sy, r1 + 1.6 * u, 1.2, 0.035, 10, 1.1); g.setLineDash([0.001, 1.8 * u]); g.lineCap = "round"; g.strokeStyle = "#ffffff"; g.lineWidth = 0.9 * u; g.stroke(); g.setLineDash([]); g.lineCap = "butt";
      // paisleys and swirls in the tail
      const tY = H - W * 0.95;
      pD_paisley(g, W * 0.3, tY, W * 0.2, -0.5, [Ac, B, A, deep], "#ffffff", u);
      pD_paisley(g, W * 0.74, tY + W * 0.22, W * 0.17, 2.6, [B, Ac, Bc, A], "#ffffff", u);
      pD_paisley(g, W * 0.78, sy - W * 0.62, W * 0.12, 0.9, [Bc, A, B, deep], "#ffffff", u);
      pD_paisley(g, W * 0.2, sy + W * 0.32, W * 0.11, -2.4, [A, Bc, Ac, deep], "#ffffff", u);
      for (const [x, y, R, col, dir] of [[W * 0.14, sy - W * 0.45, W * 0.1, Bc, 1], [W * 0.86, sy + W * 0.5, W * 0.09, Ac, -1], [W * 0.5, H - W * 0.68, W * 0.08, B, 1]]) {
        g.strokeStyle = INK; g.lineCap = "round";
        for (const [lw, cc] of [[2.4, INK], [1.4, col]]) { g.strokeStyle = cc; g.lineWidth = lw * u; g.beginPath(); for (let t = 0; t < 16; t += 0.2) { const rr = R * (t / 16), a = t * dir; const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; t ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke(); }
      }
      // Sendy in the middle of it all
      mist(g, cx, sy, W * 0.42, "#ffffff", 0.55);
      sendy(g, cx, sy, W * 0.56, { mood: "love", arms: [2.0, 2.0] });
      // the lettering block: SEND / IT melting into a bulb
      const bcy = W * 1.0, brx = W * 0.47, bry = W * 0.7;
      pD_wavyLoop(g, cx, bcy, brx, bry / brx, 0.03, 11, 0.3); g.fillStyle = INK; g.save(); g.translate(1.2 * u, 1.5 * u); g.fill(); g.restore();
      pD_wavyLoop(g, cx, bcy, brx, bry / brx, 0.03, 11, 0.3); g.fillStyle = deepD; g.fill(); g.strokeStyle = Bc; g.lineWidth = 1.6 * u; g.stroke();
      pD_wavyLoop(g, cx, bcy, brx * 0.94, bry / brx, 0.03, 11, 0.3); g.save(); g.setLineDash([0.001, 1.7 * u]); g.lineCap = "round"; g.strokeStyle = "#ffffff"; g.lineWidth = 0.8 * u; g.stroke(); g.restore();
      const env = (y) => { const d = (y - bcy) / (bry * 0.95); return brx * 0.86 * Math.sqrt(Math.max(0.04, 1 - d * d)); };
      const t1 = bcy - bry * 0.8, h1 = bry * 0.7, t2 = t1 + h1 + 2.2 * u, h2 = bry * 0.72;
      pD_warpWord(g, "SEND", cx, t1, h1, (t) => env(t1 + t * h1) * (0.98 + 0.06 * Math.sin(t * Math.PI)), (t) => Math.sin(t * 5) * 1.2 * u, [light(A, 0.25), A, Ac], INK, 1.3 * u, u);
      const xs = pD_warpWord(g, "IT", cx, t2, h2, (t) => env(t2 + t * h2) * 0.74 * (1 + 0.3 * Math.sin(t * Math.PI)), (t) => -Math.sin(t * 4) * 1.5 * u, [light(B, 0.25), B, Bc], INK, 1.3 * u, u);
      // melting drips under IT
      g.lineCap = "round";
      for (const x of xs) for (let d = 0; d < 2; d++) {
        const dx = x + (d ? 1 : -1) * (0.6 + r()) * 1.4 * u, L = (d ? 5 + r() * 5 : 9 + r() * 7) * u, y = t2 + h2 - 2 * u;
        for (const [lw, cc] of [[3.6, INK], [2.2, B]]) { g.strokeStyle = cc; g.lineWidth = lw * u; seg(g, dx, y, dx, y + L); g.fillStyle = cc; disc(g, dx, y + L, lw * 0.62 * u); }
      }
      g.lineCap = "butt";
    },
  },
  // ===================================================================================================================
  {
    id: "opArt", name: "Optical",
    draw(g, W, H, c, r) {
      const u = W / 120, cx = W / 2, lb = isLight(c.base);
      const D = lb ? "#121216" : c.base, L = lb ? c.base : "#f3f1ea";
      g.fillStyle = L; g.fillRect(0, 0, W, H);
      const zA = W * 1.18, zC = H - W * 1.12;
      // top: a chequer grid swelling into a sphere
      const bcx = cx, bcy = zA * 0.56, bR = W * 0.62, cs = 8 * u;
      g.save(); g.beginPath(); g.rect(0, 0, W, zA); g.clip(); g.fillStyle = D; g.beginPath();
      const nx = Math.ceil(W / cs) + 2, ny = Math.ceil(zA / cs) + 2, ox = cx - (nx / 2) * cs, oy = bcy - Math.round(ny / 2) * cs;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny + 2; j++) {
        if ((i + j) % 2) continue;
        const X = ox + i * cs, Y = oy + j * cs, pts = [];
        for (let s = 0; s < 4; s++) pts.push([X + (cs * s) / 4, Y]);
        for (let s = 0; s < 4; s++) pts.push([X + cs, Y + (cs * s) / 4]);
        for (let s = 0; s < 4; s++) pts.push([X + cs - (cs * s) / 4, Y + cs]);
        for (let s = 0; s < 4; s++) pts.push([X, Y + cs - (cs * s) / 4]);
        pts.forEach(([x, y], q) => { const [a, b] = pD_lens(x, y, bcx, bcy, bR, 0.5); q ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath();
      }
      g.fill(); g.restore();
      // middle: horizontal stripes that bend around Sendy, plus a slow wave
      const sy = (zA + zC) / 2, p = 3.4 * u, R1 = W * 0.95;
      const warp = (x, y) => { let [a, b] = pD_lens(x, y, cx, sy, R1, 0.4); b += Math.sin(a / W * TAU * 1.2 + b * 0.012) * 2.2 * u * Math.max(0, Math.abs(b - sy) / (zC - sy)); return [a, b]; };
      g.save(); g.beginPath(); g.rect(0, zA, W, zC - zA); g.clip(); g.fillStyle = D; g.beginPath();
      const NX = 40;
      for (let y = zA - 6 * p, i = 0; y < zC + 6 * p; y += p, i++) {
        if (i % 2) continue;
        for (let s = 0; s <= NX; s++) { const [a, b] = warp((s / NX) * W * 1.2 - W * 0.1, y); s ? g.lineTo(a, b) : g.moveTo(a, b); }
        for (let s = NX; s >= 0; s--) { const [a, b] = warp((s / NX) * W * 1.2 - W * 0.1, y + p); g.lineTo(a, b); }
        g.closePath();
      }
      g.fill(); g.restore();
      // bottom: moire from two sets of concentric rings
      const my = zC + (H - zC) * 0.42;
      g.save(); g.beginPath(); g.rect(0, zC, W, H - zC); g.clip(); g.strokeStyle = D; g.lineWidth = 1.15 * u;
      for (const ox2 of [-5 * u, 5 * u]) { g.beginPath(); for (let rr = 1.5 * u; rr < W * 1.1; rr += 3 * u) { g.moveTo(cx + ox2 + rr, my); g.arc(cx + ox2, my, rr, 0, TAU); } g.stroke(); }
      g.restore();
      // crisp zone dividers
      for (const y of [zA, zC]) { g.fillStyle = D; g.fillRect(0, y - 1.4 * u, W, 2.8 * u); g.fillStyle = L; g.fillRect(0, y - 0.25 * u, W, 0.5 * u); }
      // the eye: an eccentric ring tunnel
      const eR = W * 0.36, sY = sy - W * 0.07, NR = 15;
      g.fillStyle = D; disc(g, cx, sy, eR + 2.2 * u);
      for (let k = NR; k >= 1; k--) { const t = k / NR, rr = eR * Math.pow(t, 0.85); g.fillStyle = k % 2 ? L : D; disc(g, cx + (1 - t) * 4 * u, sy - (1 - t) * 7 * u, rr); }
      g.strokeStyle = pD_vivid(c.ink, 0.55); g.lineWidth = 2.6 * u; ring(g, cx, sy, eR + 3.6 * u);
      g.strokeStyle = D; g.lineWidth = 0.8 * u; ring(g, cx, sy, eR + 5.6 * u);
      sendy(g, cx, sY, W * 0.47, { mood: "dizzy", arms: [1.25, 1.25] });
    },
  },
  // ===================================================================================================================
  {
    id: "swiss", name: "Swiss Grid",
    draw(g, W, H, c, r) {
      const u = W / 120, lb = isLight(c.base);
      const paper = lb ? c.base : "#f2f0eb", field = lb ? "#17171b" : c.base, ink = "#111114";
      const onField = isLight(field) ? ink : paper, acc = c.ink;
      const m = 9 * u, colW = (W - 2 * m) / 6, yF = H * 0.56;
      g.fillStyle = paper; g.fillRect(0, 0, W, H);
      g.fillStyle = field; g.fillRect(0, 0, W, yF);
      // hairline grid ticks
      g.strokeStyle = alpha(onField, 0.22); g.lineWidth = 0.25 * u;
      for (let i = 0; i <= 6; i++) seg(g, m + i * colW, W * 0.32, m + i * colW, W * 0.38);
      // the circle composition
      const ccx = W * 0.645, ccy = (W * 0.62 + yF - W * 0.45) / 2, cR = W * 0.26;
      g.fillStyle = acc; disc(g, W * 0.9, ccy + cR * 1.05, W * 0.19);
      g.fillStyle = paper; disc(g, ccx, ccy, cR);
      g.strokeStyle = onField; g.lineWidth = 0.4 * u; ring(g, ccx, ccy, cR + 5 * u);
      g.beginPath(); g.arc(ccx, ccy, cR + 9 * u, Math.PI * 1.05, Math.PI * 1.55); g.stroke();
      seg(g, ccx, ccy - cR - 14 * u, ccx, ccy - cR - 5 * u); seg(g, ccx + cR + 5 * u, ccy, W, ccy);
      g.fillStyle = onField; disc(g, ccx, ccy - cR - 5 * u, 1.1 * u); disc(g, ccx + cR + 5 * u, ccy, 1.1 * u);
      g.fillStyle = acc; disc(g, ccx - cR * 0.78, ccy - cR * 0.78, 2.4 * u);
      sendy(g, ccx, ccy - cR * 0.08, W * 0.43, { style: "flat", mood: "happy", lw: 0.8 * u, arms: [1.0, 1.0] });
      // huge SEND, flush left, reading upward, cropped by the deck edge; colour flips across the field edge
      const capH = W * 0.5, px = capH / 0.716, bx = capH * 0.74, by0 = H - W * 0.56;
      const word = (col) => {
        g.save(); g.translate(bx, by0); g.rotate(-Math.PI / 2);
        g.font = `700 ${px}px ${pD_SWISS}`; g.textAlign = "left"; g.textBaseline = "alphabetic"; g.fillStyle = col;
        let x = 0; for (const ch of "SEND") { g.fillText(ch, x, 0); x += g.measureText(ch).width - px * 0.045; }
        g.restore();
      };
      g.save(); g.beginPath(); g.rect(0, 0, W, yF); g.clip(); word(onField); g.restore();
      g.save(); g.beginPath(); g.rect(0, yF, W, H); g.clip(); word(lb ? ink : field); g.restore();
      // small columns of text
      const tx = m + colW * 3, tc = ink, mute = alpha(ink, 0.6);
      let ty = yF + 9 * u;
      g.fillStyle = acc; g.fillRect(tx, yF + 3.2 * u, colW * 0.9, 1.2 * u);
      pD_txt(g, "SENDY SKATE", tx, ty, 4.4 * u, tc, 700); ty += 5 * u;
      for (const s of ["SEND TOWN", "SEASON 1"]) { pD_txt(g, s, tx, ty, 3.4 * u, tc, 400); ty += 4.2 * u; }
      g.strokeStyle = ink; g.lineWidth = 0.3 * u; seg(g, tx, ty - 1.5 * u, W - m, ty - 1.5 * u); ty += 2.5 * u;
      for (const [a, b] of [["DECK", "06"], ["GRID", "6 × 12"], ["RIDE", "FLIP"], ["SEND", "REPEAT"]]) { pD_txt(g, a, tx, ty, 2.5 * u, mute, 400); pD_txt(g, b, tx + colW * 1.4, ty, 2.5 * u, tc, 700); ty += 3.4 * u; }
      ty += 3 * u; seg(g, tx, ty - 2.5 * u, W - m, ty - 2.5 * u);
      for (const s of ["FRI 20.00 PARK", "SAT 14.00 PLAZA", "SUN 11.00 SUMMIT"]) { pD_txt(g, s, tx, ty, 2.4 * u, tc, 400); ty += 3.2 * u; }
      // big index numeral and a field label
      pD_txt(g, "1", W - m, H - W * 0.62, W * 0.2, lb ? ink : field, 700, "right");
      g.fillStyle = acc; g.fillRect(W - m - W * 0.13, H - W * 0.6, W * 0.13, 1.2 * u);
      pD_txt(g, "No. 06", W - m, W * 0.3, 2.8 * u, onField, 700, "right");
      pD_txt(g, "SEND", m + colW * 2, W * 0.3, 2.8 * u, onField, 400);
      g.strokeStyle = alpha(onField, 0.6); g.lineWidth = 0.3 * u; seg(g, m + colW * 2, W * 0.31 + 1.5 * u, W - m, W * 0.31 + 1.5 * u);
    },
  },
];

// ===== Painter E: Flash, 16-Bit Send, Neon Grid, Wildstyle, Aesthetic, Manga Panel =====

// Sendy's own unit space: run fn with the context at his middle, leaned and scaled by s (as sendy() does).
function pE_at(g, x, y, s, lean, fn) { g.save(); g.translate(x, y); g.rotate(lean || 0); g.scale(s, s); fn(); g.restore(); }
// Sendy's drop outline, shifted by (ox, oy); with rect, inside a big square (for even-odd "everything but" fills).
function pE_body(ox = 0, oy = 0, rect = false) {
  const p = new Path2D(); if (rect) p.rect(-3, -3, 6, 6);
  p.moveTo(ox, oy - 0.5);
  p.bezierCurveTo(ox + 0.1, oy - 0.42, ox + 0.33, oy - 0.26, ox + 0.33, oy + 0.04);
  p.bezierCurveTo(ox + 0.33, oy + 0.33, ox + 0.19, oy + 0.5, ox, oy + 0.5);
  p.bezierCurveTo(ox - 0.19, oy + 0.5, ox - 0.33, oy + 0.33, ox - 0.33, oy + 0.04);
  p.bezierCurveTo(ox - 0.33, oy - 0.26, ox - 0.1, oy - 0.42, ox, oy - 0.5);
  p.closePath(); return p;
}
// Every solid part of Sendy (for silhouettes and clips), in unit space.
function pE_silhouette(P) { const all = [P.body, ...P.fins, ...P.arms, ...P.hands.map((h) => h.path), ...P.rings]; if (P.flame) all.push(P.flame); return all; }

// ---------------------------------------------------------------- Flash (American traditional tattoo) ------------------
// The tattoo palette, tinted by the player's inks.
function pE_flashPal(c) {
  return {
    red: mix("#c8201a", c.ink, 0.14), redD: dark(mix("#c8201a", c.ink, 0.14), 0.45),
    green: mix("#2f8a2a", c.ink, 0.38), greenD: dark(mix("#2f8a2a", c.ink, 0.38), 0.5),
    yellow: mix("#f3b62a", c.ink2, 0.22), blue: mix("#1d4a9a", c.ink2, 0.42), blueD: dark(mix("#1d4a9a", c.ink2, 0.42), 0.45),
    cream: "#f7ecd2", skin: "#f2c9a0", ink: "#14110e",
  };
}
// Aged flash paper inset in the deck colour: foxing, creases, a coffee ring, pinholes and tape.
function pE_flashPaper(g, W, H, c, r, u) {
  const m = 6 * u;
  g.save();
  // the deck colour shows as a border with a pinstripe
  g.strokeStyle = alpha(isLight(c.base) ? "#000000" : "#ffffff", 0.25); g.lineWidth = 0.6 * u;
  rrect(g, m * 0.45, m * 0.45, W - m * 0.9, H - m * 0.9, (W - m * 0.9) / 2); g.stroke();
  g.fillStyle = "rgba(0,0,0,0.35)"; rrect(g, m + 0.8 * u, m + 1.2 * u, W - 2 * m, H - 2 * m, (W - 2 * m) / 2); g.fill();
  rrect(g, m, m, W - 2 * m, H - 2 * m, (W - 2 * m) / 2); g.clip();
  const pc = mix("#f0e2bf", c.base, 0.1);
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, light(pc, 0.15)); gr.addColorStop(0.5, pc); gr.addColorStop(1, mix(pc, "#c9a46a", 0.35));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // browned edges
  for (const [x0, x1] of [[0, 14 * u], [W, W - 14 * u]]) { const eg = g.createLinearGradient(x0, 0, x1, 0); eg.addColorStop(0, "rgba(120,72,20,0.35)"); eg.addColorStop(1, "rgba(120,72,20,0)"); g.fillStyle = eg; g.fillRect(0, 0, W, H); }
  // paper fibre and foxing
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "110,70,30" : "255,250,235"},${0.05 + r() * 0.1})`; g.fillRect(r() * W, r() * H, (0.3 + r() * 2.5) * u, 0.25 * u); }
  for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, R = (0.6 + r() * 3.5) * u; mist(g, x, y, R, "#8a5a22", 0.18 + r() * 0.2); }
  // a coffee ring
  g.strokeStyle = "rgba(120,74,28,0.22)"; g.lineWidth = 1.6 * u; ring(g, W * 0.72, H * 0.9, 15 * u); g.lineWidth = 0.6 * u; ring(g, W * 0.72, H * 0.9, 13.4 * u);
  // creases: folded in three
  for (const f of [0.34, 0.67]) { g.fillStyle = "rgba(90,60,20,0.16)"; g.fillRect(0, H * f, W, 0.6 * u); g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(0, H * f + 0.6 * u, W, 0.5 * u); }
  g.restore();
}
// A strip of yellowed tape at (x, y), turned rot.
function pE_tape(g, x, y, w, h, rot, u) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = "rgba(226,200,130,0.72)"; g.beginPath(); g.moveTo(-w / 2, -h / 2);
  for (let i = 0; i <= 6; i++) g.lineTo(-w / 2 + (w * i) / 6, -h / 2 + (i % 2 ? 0.5 : -0.3) * u);
  g.lineTo(w / 2, h / 2); for (let i = 6; i >= 0; i--) g.lineTo(-w / 2 + (w * i) / 6, h / 2 + (i % 2 ? -0.4 : 0.3) * u); g.closePath(); g.fill();
  g.strokeStyle = "rgba(160,120,50,0.35)"; g.lineWidth = 0.4 * u; g.stroke();
  g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(-w / 2, -h / 2 + h * 0.15, w, h * 0.18);
  g.restore();
}
// Bold black line round the current path, the tattooist's outline.
function pE_ink(g, fill, lw) { if (fill) { g.fillStyle = fill; g.fill(); } g.strokeStyle = "#14110e"; g.lineWidth = lw; g.lineJoin = "round"; g.lineCap = "round"; g.stroke(); }
// White highlight dashes, as the flash artist leaves them.
function pE_shine(g, pts, u, w = 1.1) { g.strokeStyle = "#fffdf4"; g.lineWidth = w * u; g.lineCap = "round"; for (const [x1, y1, x2, y2] of pts) seg(g, x1, y1, x2, y2); }
// A leaf: pointed oval, vein, black shading on one half.
function pE_leaf(g, x, y, L, a, F, u) {
  g.save(); g.translate(x, y); g.rotate(a);
  const p = new Path2D(); p.moveTo(0, 0); p.quadraticCurveTo(L * 0.5, -L * 0.42, L, 0); p.quadraticCurveTo(L * 0.5, L * 0.42, 0, 0); p.closePath();
  g.fillStyle = F.green; g.fill(p);
  g.save(); g.clip(p); g.fillStyle = F.greenD; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * 0.5, L * 0.12, L, 0); g.lineTo(L, L); g.lineTo(0, L); g.fill(); g.restore();
  g.strokeStyle = F.ink; g.lineWidth = 1.3 * u; g.lineJoin = "round"; g.stroke(p);
  g.lineWidth = 0.8 * u; g.beginPath(); g.moveTo(L * 0.08, 0); g.quadraticCurveTo(L * 0.5, -L * 0.05, L * 0.85, 0); g.stroke();
  pE_shine(g, [[L * 0.3, -L * 0.18, L * 0.5, -L * 0.22]], u, 0.8);
  g.restore();
}
// A traditional rose: scalloped bloom, a cup with a spiral heart, petal folds, dark shading and leaves.
function pE_rose(g, x, y, R, F, u, rot = 0) {
  g.save(); g.translate(x, y); g.rotate(rot);
  for (const [a, k] of [[-2.5, 1], [0.35, 1.05], [2.2, 0.85]]) pE_leaf(g, Math.cos(a) * R * 0.7, Math.sin(a) * R * 0.7, R * 1.05 * k, a, F, u);
  const bloom = new Path2D(), n = 7;
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (i * TAU) / n, a0 = a - TAU / n, px = Math.cos(a) * R, py = Math.sin(a) * R * 0.92;
    if (!i) bloom.moveTo(px, py); else { const am = (a + a0) / 2; bloom.quadraticCurveTo(Math.cos(am) * R * 1.28, Math.sin(am) * R * 1.18, px, py); }
  }
  bloom.closePath();
  g.fillStyle = F.red; g.fill(bloom);
  g.save(); g.clip(bloom);
  const sg = g.createRadialGradient(-R * 0.3, -R * 0.4, R * 0.3, 0, 0, R * 1.3); sg.addColorStop(0, alpha(F.redD, 0)); sg.addColorStop(0.6, alpha(F.redD, 0.4)); sg.addColorStop(1, F.redD);
  g.fillStyle = sg; g.fillRect(-R * 1.4, -R * 1.4, R * 2.8, R * 2.8);
  g.restore();
  g.strokeStyle = F.ink; g.lineWidth = 1.5 * u; g.lineJoin = "round"; g.stroke(bloom);
  // petal folds below the cup
  g.lineWidth = 1.1 * u; g.lineCap = "round";
  for (const [yy, w] of [[0.38, 0.8], [0.66, 0.55]]) { g.beginPath(); g.moveTo(-R * w, R * (yy - 0.25)); g.quadraticCurveTo(0, R * (yy + 0.22), R * w, R * (yy - 0.25)); g.stroke(); }
  for (const sg2 of [-1, 1]) { g.beginPath(); g.moveTo(sg2 * R * 0.95, -R * 0.1); g.quadraticCurveTo(sg2 * R * 0.62, R * 0.2, sg2 * R * 0.2, R * 0.12); g.stroke(); }
  // the cup and its spiral heart
  oval(g, 0, -R * 0.18, R * 0.55, R * 0.36); g.fillStyle = light(F.red, 0.12); g.fill(); g.stroke();
  g.save(); oval(g, 0, -R * 0.18, R * 0.55, R * 0.36); g.clip(); g.fillStyle = F.redD; oval(g, R * 0.05, -R * 0.32, R * 0.42, R * 0.2); g.fill(); g.restore();
  g.beginPath(); for (let t = 0; t < 9; t += 0.2) { const rr = R * 0.035 * t, px = Math.cos(t) * rr * 1.2, py = -R * 0.2 + Math.sin(t) * rr * 0.65; t ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
  pE_shine(g, [[-R * 0.62, -R * 0.55, -R * 0.4, -R * 0.75], [-R * 0.3, R * 0.25, -R * 0.1, R * 0.32], [R * 0.25, -R * 0.42, R * 0.4, -R * 0.36]], u);
  g.restore();
}
// A ribbon banner with forked tails, arched by bend, lettered in black.
function pE_banner(g, cx, cy, w, h, bend, text, F, u, fill = "#f7ecd2", txt = "#14110e") {
  const hw = w / 2, yAt = (x) => cy - bend * (1 - ((x - cx) / hw) ** 2), slope = (x) => (bend * 2 * (x - cx)) / (hw * hw);
  g.save(); g.lineJoin = "round";
  for (const sg of [-1, 1]) {
    const ex = cx + sg * hw, ey = yAt(ex), x0 = cx + sg * (hw - h * 0.6), x1 = cx + sg * (hw + h * 1.25), ty = ey + h * 0.5;
    path(g, [[x0, ty - h / 2], [x1, ty - h / 2 - h * 0.18], [x1 - sg * h * 0.5, ty + h * 0.05], [x1, ty + h / 2 + h * 0.18], [x0, ty + h / 2]]);
    pE_ink(g, mix(fill, "#a0703a", 0.35), 1.3 * u);
    g.strokeStyle = F.ink; g.lineWidth = 0.7 * u; seg(g, x0 + sg * h * 0.9, ty - h * 0.25, x1 - sg * h * 0.7, ty - h * 0.3);
    path(g, [[ex - sg * h * 0.55, ey + h / 2], [ex, ey + h / 2], [ex, ty + h / 2]]); pE_ink(g, F.ink, 1.2 * u);
  }
  g.beginPath();
  for (let i = 0; i <= 24; i++) { const x = cx - hw + (w * i) / 24; g.lineTo(x, yAt(x) - h / 2); }
  for (let i = 24; i >= 0; i--) { const x = cx - hw + (w * i) / 24; g.lineTo(x, yAt(x) + h / 2); }
  g.closePath(); pE_ink(g, fill, 1.4 * u);
  // a shaded underside
  g.strokeStyle = alpha("#a0703a", 0.45); g.lineWidth = h * 0.16; g.beginPath();
  for (let i = 1; i < 24; i++) { const x = cx - hw + (w * i) / 24; g.lineTo(x, yAt(x) + h * 0.36); } g.stroke();
  // letters along the arch
  const px = h * 0.66; g.font = `900 ${px}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  const ws = [...text].map((ch) => g.measureText(ch).width + px * 0.08), tw = ws.reduce((a, b) => a + b, 0), sc = Math.min(1, (w * 0.82) / tw);
  let x = cx - (tw * sc) / 2;
  [...text].forEach((ch, i) => { const cxh = x + (ws[i] * sc) / 2; g.save(); g.translate(cxh, yAt(cxh) + h * 0.04); g.rotate(Math.atan(slope(cxh))); g.scale(sc, 1); g.fillStyle = txt; g.fillText(ch, 0, 0); g.restore(); x += ws[i] * sc; });
  g.restore();
}
// A classic heart shape path centred at (x, y), w wide.
function pE_heartPath(x, y, w) {
  const p = new Path2D(), k = w / 2;
  p.moveTo(x, y + k * 0.95); p.bezierCurveTo(x - k * 0.55, y + k * 0.5, x - k * 1.05, y + k * 0.05, x - k, y - k * 0.38);
  p.bezierCurveTo(x - k * 0.95, y - k * 0.95, x - k * 0.15, y - k * 1.05, x, y - k * 0.45);
  p.bezierCurveTo(x + k * 0.15, y - k * 1.05, x + k * 0.95, y - k * 0.95, x + k, y - k * 0.38);
  p.bezierCurveTo(x + k * 1.05, y + k * 0.05, x + k * 0.55, y + k * 0.5, x, y + k * 0.95); p.closePath(); return p;
}
// A five-point nautical-style star, each point split light and dark.
function pE_nStar(g, x, y, R, c1, c2, u) {
  const O = ngon(5, x, y, R), I = ngon(5, x, y, R * 0.42, -Math.PI / 2 + Math.PI / 5);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = c1; path(g, [[x, y], O[i], I[(i + 4) % 5]]); g.fill();
    g.fillStyle = c2; path(g, [[x, y], O[i], I[i]]); g.fill();
  }
  path(g, starPts(x, y, R, R * 0.42, 5)); pE_ink(g, null, 1.2 * u);
  g.lineWidth = 0.7 * u; for (let i = 0; i < 5; i++) seg(g, x, y, O[i][0], O[i][1]);
}
// A lightning bolt from (x, y) pointing along a, L long.
function pE_bolt(g, x, y, L, a, F, u) {
  g.save(); g.translate(x, y); g.rotate(a);
  const w = L * 0.2;
  path(g, [[0, -L / 2], [w * 0.9, -L / 2], [w * 0.15, -L * 0.06], [w * 0.85, -L * 0.06], [-w * 0.25, L / 2], [0, L * 0.06], [-w * 0.7, L * 0.06]]);
  pE_ink(g, F.yellow, 1.3 * u);
  g.save(); g.clip(); g.fillStyle = dark(F.yellow, 0.35); g.fillRect(w * 0.2, -L / 2, w, L); g.restore();
  path(g, [[0, -L / 2], [w * 0.9, -L / 2], [w * 0.15, -L * 0.06], [w * 0.85, -L * 0.06], [-w * 0.25, L / 2], [0, L * 0.06], [-w * 0.7, L * 0.06]]); pE_ink(g, null, 1.3 * u);
  pE_shine(g, [[w * 0.1, -L * 0.42, w * 0.45, -L * 0.42]], u, 0.8);
  g.restore();
}
// A feathered wing for the winged coin, sg = -1 left / 1 right.
function pE_wing(g, x, y, S, sg, F, u) {
  g.save(); g.translate(x, y); g.scale(sg, 1);
  for (let row = 2; row >= 0; row--) {
    const n = 5 - row, len = S * (1 - row * 0.22);
    for (let i = n - 1; i >= 0; i--) {
      const a = -0.85 + (i / (n - 1 || 1)) * 1.1 + row * 0.05, L = len * (1 - i * 0.07);
      g.save(); g.rotate(a);
      g.beginPath(); g.moveTo(0, -S * 0.07); g.quadraticCurveTo(L * 0.6, -S * 0.16, L, 0); g.quadraticCurveTo(L * 0.6, S * 0.14, 0, S * 0.07); g.closePath();
      pE_ink(g, row === 0 ? "#fffaf0" : row === 1 ? mix(F.cream, F.yellow, 0.3) : F.yellow, 1.1 * u);
      g.strokeStyle = F.ink; g.lineWidth = 0.5 * u; seg(g, L * 0.25, 0, L * 0.85, 0);
      g.restore();
    }
  }
  g.restore();
}
// A swallow-like bird in flight, facing right (dir -1 faces left).
function pE_bird(g, x, y, S, dir, F, u) {
  g.save(); g.translate(x, y); g.scale(S * dir, S); const lw = (1.3 * u) / S;
  const ink = (f) => { g.fillStyle = f; g.fill(); g.strokeStyle = F.ink; g.lineWidth = lw; g.lineJoin = "round"; g.stroke(); };
  // far wing
  g.beginPath(); g.moveTo(0.05, 0.08); g.quadraticCurveTo(-0.05, 0.45, -0.35, 0.62); g.quadraticCurveTo(-0.12, 0.3, -0.18, 0.12); g.closePath(); ink(F.blueD);
  // tail
  path(g, [[-0.3, 0.0], [-0.98, -0.22], [-0.62, 0.05], [-0.98, 0.3], [-0.3, 0.1]]); ink(F.blueD);
  // body
  oval(g, 0.02, 0.05, 0.38, 0.14, -0.08); ink(F.blue);
  g.save(); oval(g, 0.02, 0.05, 0.38, 0.14, -0.08); g.clip(); g.fillStyle = F.red; g.fillRect(-0.4, 0.07, 0.8, 0.3); g.fillStyle = F.cream; g.fillRect(0.12, 0.05, 0.3, 0.3); g.restore();
  oval(g, 0.02, 0.05, 0.38, 0.14, -0.08); g.strokeStyle = F.ink; g.lineWidth = lw; g.stroke();
  // head and beak
  g.beginPath(); g.arc(0.36, -0.03, 0.13, 0, TAU); ink(F.blue);
  g.save(); g.beginPath(); g.arc(0.36, -0.03, 0.13, 0, TAU); g.clip(); g.fillStyle = F.red; g.fillRect(0.3, 0.0, 0.3, 0.2); g.restore();
  g.beginPath(); g.arc(0.36, -0.03, 0.13, 0, TAU); g.stroke();
  path(g, [[0.47, -0.06], [0.62, -0.01], [0.47, 0.02]]); ink(F.ink);
  g.fillStyle = F.ink; g.beginPath(); g.arc(0.39, -0.055, 0.035, 0, TAU); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(0.4, -0.065, 0.012, 0, TAU); g.fill();
  // near wing, swept up
  g.beginPath(); g.moveTo(0.12, -0.04); g.quadraticCurveTo(0.02, -0.5, -0.42, -0.78); g.quadraticCurveTo(-0.22, -0.4, -0.16, -0.02); g.closePath(); ink(F.blue);
  g.save(); g.clip(); g.fillStyle = F.blueD; g.beginPath(); g.moveTo(0.2, -0.04); g.quadraticCurveTo(0.0, -0.5, -0.5, -0.8); g.lineTo(0.3, -0.8); g.fill(); g.restore();
  g.beginPath(); g.moveTo(0.12, -0.04); g.quadraticCurveTo(0.02, -0.5, -0.42, -0.78); g.quadraticCurveTo(-0.22, -0.4, -0.16, -0.02); g.closePath(); g.strokeStyle = F.ink; g.lineWidth = lw; g.stroke();
  g.lineWidth = lw * 0.6; for (const t of [0.3, 0.5, 0.7]) seg(g, -0.05 - t * 0.25, -0.1 - t * 0.2, -0.12 - t * 0.3, -0.2 - t * 0.45);
  g.strokeStyle = "#fffdf4"; g.lineWidth = lw * 0.8; seg(g, -0.1, 0.0, 0.15, -0.03);
  g.restore();
}
// A big square with Sendy's eyes, cheeks and open mouth cut out (even-odd), so shading can skip his face.
function pE_faceHoles(grin) {
  const k = new Path2D(); k.rect(-3, -3, 6, 6);
  for (const sg of [-1, 1]) { k.moveTo(sg * 0.155 + 0.112, -0.03); k.ellipse(sg * 0.155, -0.03, 0.112, 0.13, 0, 0, TAU); k.closePath(); k.moveTo(sg * 0.24 + 0.04, 0.085); k.ellipse(sg * 0.24, 0.085, 0.04, 0.032, 0, 0, TAU); k.closePath(); }
  const w = (grin ? 0.19 : 0.165) + 0.012, d = (grin ? 0.15 : 0.145) + 0.012, my = 0.14;
  k.moveTo(-w, my); k.quadraticCurveTo(0, my - 0.012, w, my); k.bezierCurveTo(w * 0.97, my + d * 0.8, w * 0.55, my + d, 0, my + d); k.bezierCurveTo(-w * 0.55, my + d, -w * 0.97, my + d * 0.8, -w, my); k.closePath();
  return k;
}
// Sendy as a flash piece: flat colours, a heavy outline, a solid black shading crescent and whip-shaded stipple.
function pE_flashSendy(g, x, y, s, F, r, u, o = {}) {
  const lean = o.lean || 0;
  sendy(g, x, y, s, { mood: o.mood || "grin", arms: o.arms || [0.9, 0.9], style: "flat", line: F.ink, lw: 2.4 * u, lean });
  pE_at(g, x, y, s, lean, () => {
    const body = pE_body(), keep = pE_faceHoles(o.mood === "grin" || !o.mood);
    g.save(); g.clip(body); g.clip(keep, "evenodd");
    g.fillStyle = mix(SENDY_PAL.lo, "#000000", 0.45); g.fill(pE_body(-0.085, -0.04, true), "evenodd");
    // whip shading: dots thinning out from the dark edge
    g.fillStyle = mix(SENDY_PAL.lo, "#000000", 0.35);
    g.beginPath();
    for (let i = 0; i < 2400; i++) {
      const px = -0.33 + r() * 0.66, py = -0.45 + r() * 0.95, edge = px * 0.9 + py * 0.55;
      if (r() > (edge - 0.08) * 1.6) continue;
      const rr = 0.003 + r() * 0.004; g.moveTo(px + rr, py); g.arc(px, py, rr, 0, TAU);
    }
    g.fill();
    g.restore();
    g.strokeStyle = F.ink; g.lineWidth = (2.4 * u * 1.25) / s; g.stroke(body);
    // highlight dashes on the drop
    g.strokeStyle = "#fffdf4"; g.lineCap = "round"; g.lineWidth = 0.028;
    g.beginPath(); g.moveTo(-0.22, -0.17); g.quadraticCurveTo(-0.18, -0.32, -0.06, -0.42); g.stroke();
    g.lineWidth = 0.02; seg(g, -0.26, -0.06, -0.255, -0.02);
  });
}
// A skateboard flash piece: a deck with flame decals and big wheels, with motion dashes.
function pE_flashBoard(g, x, y, L, rot, F, u) {
  g.save(); g.translate(x, y); g.rotate(rot);
  const h = L * 0.24;
  g.strokeStyle = F.ink; g.lineWidth = 1.1 * u; g.lineCap = "round";
  for (const [dy, l] of [[-0.25, 0.22], [0, 0.32], [0.25, 0.2]]) seg(g, -L * 0.62 - l * L * 0.4, dy * h, -L * 0.62, dy * h);
  for (const sx of [-0.3, 0.3]) { g.fillStyle = "#b9bec7"; g.fillRect(sx * L - L * 0.04, h * 0.35, L * 0.08, h * 0.35); for (const sz of [-1, 1]) { g.beginPath(); g.arc(sx * L + sz * L * 0.075, h * 0.75, h * 0.26, 0, TAU); pE_ink(g, F.cream, 1.1 * u); g.fillStyle = F.ink; disc(g, sx * L + sz * L * 0.075, h * 0.75, h * 0.07); } }
  rrect(g, -L / 2, -h / 2, L, h * 0.8, h * 0.4); pE_ink(g, F.blue, 1.4 * u);
  g.save(); rrect(g, -L / 2, -h / 2, L, h * 0.8, h * 0.4); g.clip();
  for (let i = 0; i < 4; i++) { const fx = -L * 0.38 + i * L * 0.06; g.beginPath(); g.moveTo(fx, -h / 2); g.quadraticCurveTo(fx + L * 0.2, -h * 0.2 + (i % 2) * h * 0.1, fx + L * (0.32 + i * 0.05), -h * 0.1 + (i % 2 ? 0.12 : -0.05) * h); g.quadraticCurveTo(fx + L * 0.18, h * 0.05, fx, h * 0.3); g.closePath(); pE_ink(g, i % 2 ? F.yellow : F.red, 0.9 * u); }
  g.restore();
  rrect(g, -L / 2, -h / 2, L, h * 0.8, h * 0.4); pE_ink(g, null, 1.4 * u);
  pE_shine(g, [[-L * 0.36, -h * 0.32, -L * 0.1, -h * 0.32]], u, 0.9);
  g.restore();
}
// A Sendling in a heart, the flash way.
function pE_heartPiece(g, x, y, w, F, r, u) {
  const hp = pE_heartPath(x, y, w);
  g.fillStyle = F.red; g.fill(hp);
  g.save(); g.clip(hp); g.fillStyle = F.redD;
  const hp2 = new Path2D(); hp2.rect(x - w, y - w, w * 2, w * 2); hp2.addPath(pE_heartPath(x - w * 0.08, y - w * 0.07, w)); g.fill(hp2, "evenodd");
  g.restore();
  g.strokeStyle = F.ink; g.lineWidth = 1.6 * u; g.lineJoin = "round"; g.stroke(hp);
  g.save(); g.translate(0, 0); pE_shine(g, [[x - w * 0.36, y - w * 0.32, x - w * 0.22, y - w * 0.42], [x + w * 0.22, y - w * 0.36, x + w * 0.3, y - w * 0.3]], u); g.restore();
  sendling(g, x, y - w * 0.02, w * 0.5, mix("#7fd0ff", F.blue, 0.4), {});
}

function pE_deckTattoo(g, W, H, c, r) {
  const u = W / 120, F = pE_flashPal(c);
  pE_flashPaper(g, W, H, c, r, u);
  // little flash fillers: dots and sparkles scattered round the designs
  g.save();
  const cy = H * 0.37, s = W * 0.6;
  // behind the hero: a halo of rays and two crossed bolts
  g.save(); g.translate(W / 2, cy);
  for (let i = 0; i < 24; i++) { const a = (i * TAU) / 24; g.fillStyle = i % 2 ? alpha(F.yellow, 0.9) : alpha(F.red, 0.18); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, W * 0.47, a, a + TAU / 48); g.closePath(); g.fill(); }
  g.restore();
  g.strokeStyle = F.ink; g.lineWidth = 1.4 * u; ring(g, W / 2, cy, W * 0.47);
  g.lineWidth = 0.6 * u; ring(g, W / 2, cy, W * 0.44);
  dotRing(g, W / 2, cy, W * 0.455, 60, 0.45 * u);
  pE_bolt(g, W * 0.17, cy + W * 0.12, W * 0.42, -0.35, F, u);
  pE_bolt(g, W * 0.83, cy + W * 0.12, W * 0.42, 0.35, F, u);
  // roses at his flanks, where the banner ends
  pE_rose(g, W * 0.2, cy + s * 0.86, W * 0.14, F, u, -0.3);
  pE_rose(g, W * 0.8, cy + s * 0.86, W * 0.14, F, u, 0.4);
  pE_flashSendy(g, W / 2, cy, s, F, r, u, { mood: "grin", arms: [0.55, 2.6] });
  pE_banner(g, W / 2, cy + s * 0.78, W * 0.66, W * 0.13, W * 0.05, "SEND IT", F, u);
  // top: the winged SEND coin
  const ty = H * 0.115;
  pE_wing(g, W / 2 - W * 0.09, ty, W * 0.3, -1, F, u); pE_wing(g, W / 2 + W * 0.09, ty, W * 0.3, 1, F, u);
  coin(g, W / 2, ty, W * 0.11, u);
  g.strokeStyle = F.ink; g.lineWidth = 1.3 * u; ring(g, W / 2, ty, W * 0.11);
  pE_shine(g, [[W / 2 - W * 0.06, ty - W * 0.07, W / 2 - W * 0.02, ty - W * 0.09]], u);
  // lower: a bird, the Sendling heart with its banner, and stars
  const ly = H * 0.71;
  pE_bird(g, W * 0.3, H * 0.6, W * 0.26, 1, F, u);
  pE_nStar(g, W * 0.8, H * 0.6, W * 0.09, F.blue, F.ink, u);
  pE_heartPiece(g, W / 2, ly + W * 0.06, W * 0.5, F, r, u);
  pE_banner(g, W / 2, ly + W * 0.25, W * 0.5, W * 0.1, -W * 0.03, "FRENS", F, u);
  pE_flashBoard(g, W * 0.5, H * 0.905, W * 0.54, -0.2, F, u);
  pE_nStar(g, W * 0.21, H * 0.835, W * 0.08, F.red, F.cream, u);
  pE_rose(g, W * 0.79, H * 0.835, W * 0.08, F, u, 0.2);
  // filler sparkles and dots
  const fill = [[0.16, 0.2], [0.84, 0.2], [0.12, 0.66], [0.9, 0.7], [0.5, 0.58], [0.12, 0.78], [0.88, 0.79], [0.38, 0.93], [0.62, 0.93]];
  for (const [fx, fy] of fill) { g.fillStyle = F.ink; sparkles(g, [[W * fx, H * fy, 2.4]], F.ink, u); disc(g, W * fx + 4 * u, H * fy + 3 * u, 0.6 * u); }
  // flash numbers
  g.fillStyle = alpha(F.ink, 0.7); g.font = `italic ${4 * u}px Georgia, "Times New Roman", serif`; g.textAlign = "left";
  [["1", 0.2, 0.07], ["2", 0.1, 0.33], ["3", 0.16, 0.565], ["4", 0.3, 0.665], ["5", 0.13, 0.84]].forEach(([t, fx, fy]) => g.fillText(t, W * fx, H * fy));
  g.restore();
  // tape and pinholes over it all
  pE_tape(g, W * 0.18, H * 0.075, 18 * u, 6 * u, -0.7, u); pE_tape(g, W * 0.82, H * 0.075, 18 * u, 6 * u, 0.7, u);
  pE_tape(g, W * 0.18, H * 0.925, 18 * u, 6 * u, 0.7, u); pE_tape(g, W * 0.82, H * 0.925, 18 * u, 6 * u, -0.7, u);
  for (const [px, py] of [[0.5, 0.035], [0.06, 0.5], [0.94, 0.5]]) { g.fillStyle = "rgba(60,40,20,0.75)"; disc(g, W * px, H * py, 0.9 * u); g.strokeStyle = "rgba(255,255,255,0.4)"; g.lineWidth = 0.4 * u; ring(g, W * px, H * py, 1.4 * u); }
}

// ---------------------------------------------------------------- 16-Bit Send (console pixel art) --------------------
// A 3x5 pixel font (some glyphs wider) for the HUD.
const pE_FONT = {
  "0": ["111", "101", "101", "101", "111"], "1": ["01", "11", "01", "01", "01"], "2": ["111", "001", "111", "100", "111"], "3": ["111", "001", "011", "001", "111"],
  "4": ["101", "101", "111", "001", "001"], "5": ["111", "100", "111", "001", "111"], "6": ["111", "100", "111", "101", "111"], "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"], "9": ["111", "101", "111", "001", "111"], S: ["111", "100", "111", "001", "111"], C: ["111", "100", "100", "100", "111"],
  O: ["111", "101", "101", "101", "111"], R: ["110", "101", "110", "101", "101"], E: ["111", "100", "110", "100", "111"], N: ["1001", "1101", "1011", "1001", "1001"],
  D: ["110", "101", "101", "101", "110"], T: ["111", "010", "010", "010", "010"], W: ["10001", "10001", "10101", "11011", "10001"], X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"], I: ["111", "010", "010", "010", "111"], M: ["10001", "11011", "10101", "10001", "10001"], U: ["101", "101", "101", "101", "111"],
  P: ["111", "101", "111", "100", "100"], L: ["100", "100", "100", "100", "111"], "+": ["000", "010", "111", "010", "000"], "-": ["000", "000", "111", "000", "000"], " ": ["00", "00", "00", "00", "00"],
};
// Pixel text at cell size q, its left edge at x (or centred), top at y; a one-cell drop shadow in sh.
function pE_ptext(g, str, x, y, q, col, sh, center = true) {
  const gl = [...str].map((ch) => pE_FONT[ch] || pE_FONT[" "]), w = gl.reduce((a, b) => a + b[0].length + 1, -1) * q;
  let cx = center ? Math.round((x - w / 2) / q) * q : x;
  for (const rows of gl) {
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== "1") return; if (sh) { g.fillStyle = sh; g.fillRect(cx + (i + 1) * q, y + (j + 1) * q, q, q); } }));
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== "1") return; g.fillStyle = col; g.fillRect(cx + i * q, y + j * q, q, q); }));
    cx += (rows[0].length + 1) * q;
  }
}
// A sprite from rows of palette keys (. = empty), its top-left cell at (i, j) on the p grid.
function pE_spr(g, rows, i0, j0, p, pal) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { const col = pal[ch]; if (!col) return; g.fillStyle = col; g.fillRect((i0 + i) * p, (j0 + j) * p, p + 0.4, p + 0.4); }));
}
// Sendy rasterised onto the pixel grid from his real parts, shaded in 16-bit ramps and outlined in darker shades.
function pE_pixSendy(g, cx, cy, s, p, lean, mood) {
  const P = sendyParts({ mood, arms: [2.3, 0.5] }), C = SENDY_PAL;
  const i0 = Math.floor((cx - 0.75 * s) / p), i1 = Math.ceil((cx + 0.75 * s) / p), j0 = Math.floor((cy - 0.8 * s) / p), j1 = Math.ceil((cy + 1.1 * s) / p);
  const NW = i1 - i0 + 1, NH = j1 - j0 + 1, grid = new Array(NW * NH).fill(null);
  const cs = Math.cos(-lean), sn = Math.sin(-lean);
  g.save(); const T = g.getTransform(); g.setTransform(1, 0, 0, 1, 0, 0); g.lineWidth = 0.04;
  const inP = (pa, x, y) => g.isPointInPath(pa, x, y);
  for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) {
    const X = (i0 + i + 0.5) * p - cx, Y = (j0 + j + 0.5) * p - cy, x = (X * cs - Y * sn) / s, y = (X * sn + Y * cs) / s;
    let col = null;
    if (Math.abs(x) < 0.36 && y > -0.52 && y < 0.52 && inP(P.body, x, y)) {
      col = C.body;
      if (x > 0.15 + y * 0.12) col = mix(C.body, C.lo, 0.55);
      if (x > 0.25 + y * 0.05) col = C.lo;
      if ((x + 0.13) ** 2 + (y + 0.2) ** 2 < 0.012 || y < -0.36) col = C.hi;
      if (y > 0.36 && x < 0.18) col = mix(C.glow, C.body, 0.3);
      if (y > -0.42 && y < -0.25 && Math.abs(x + 0.12 + (y + 0.33) * 0.9) < 0.028) col = "#ffffff";
      if (y > -0.2 && y < 0.31) {
        if (P.cheeks.some((q) => inP(q, x, y))) col = C.cheek;
        if (P.eyes.some((q) => inP(q, x, y))) { col = y > 0.04 ? "#d8e8c8" : "#ffffff"; if (P.pupils.some((q) => inP(q, x, y))) col = C.pupil; if (P.glints.some((q) => inP(q, x, y))) col = "#ffffff"; }
        if (P.mouth && inP(P.mouth, x, y)) col = inP(P.tongue, x, y) ? C.tongue : C.mouth;
      }
      if (y < -0.1 && y > -0.24 && P.brows.some((q) => g.isPointInStroke(q, x, y))) col = C.brow;
    } else if (P.hands.some((h) => inP(h.path, x, y))) { const h = P.hands.find((q) => inP(q.path, x, y)); col = (x - h.x) + (y - h.y) < -0.03 ? light(C.hand, 0.4) : (x - h.x) + (y - h.y) > 0.04 ? dark(C.hand, 0.2) : C.hand; }
    else if (P.arms.some((q) => inP(q, x, y))) col = C.limb;
    else if (P.fins.some((q) => inP(q, x, y))) col = y > 0.38 ? C.finLo : C.fin;
    else if (P.rings.some((q) => inP(q, x, y))) col = x < -0.02 ? C.ringHi : C.ring;
    else if (P.flame && inP(P.flame, x, y)) col = Math.abs(x) < 0.03 && y < 0.85 ? "#fff3b0" : y > 0.84 ? C.flameLo : inP(P.flameHi, x, y) ? C.flameHi : C.flame;
    grid[j * NW + i] = col;
  }
  g.setTransform(T);
  // outline: empty cells touching a filled one take that colour's dark shade
  const out = grid.slice();
  for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) {
    if (grid[j * NW + i]) continue;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => (i + a >= 0 && i + a < NW && j + b >= 0 && j + b < NH ? grid[(j + b) * NW + i + a] : null)).find((q) => q);
    if (nb) out[j * NW + i] = mix(nb, "#0a0a14", 0.72);
  }
  for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) { const col = out[j * NW + i]; if (!col) continue; g.fillStyle = col; g.fillRect((i0 + i) * p, (j0 + j) * p, p + 0.4, p + 0.4); }
  g.restore();
}
// A pixel skateboard: deck, trucks and wheels, rasterised turned by rot (a kickflip frame).
function pE_pixBoard(g, cx, cy, L, rot, p, deck) {
  const cs = Math.cos(-rot), sn = Math.sin(-rot), R = L * 0.62;
  const cells = [];
  for (let j = Math.floor((cy - R) / p); j <= Math.ceil((cy + R) / p); j++) for (let i = Math.floor((cx - R) / p); i <= Math.ceil((cx + R) / p); i++) {
    const X = (i + 0.5) * p - cx, Y = (j + 0.5) * p - cy, x = X * cs - Y * sn, y = X * sn + Y * cs;
    let col = null;
    const hx = L / 2 - L * 0.1;
    if (Math.abs(y) < L * 0.06 && (Math.abs(x) < hx || (Math.abs(x) - hx) ** 2 + y * y < (L * 0.07) ** 2)) col = y < -L * 0.02 ? "#2a2a30" : y > L * 0.03 ? dark(deck, 0.35) : deck;
    for (const sx of [-0.3, 0.3]) { if (Math.abs(x - sx * L) < L * 0.05 && y > L * 0.06 && y < L * 0.1) col = "#b9bec7"; for (const sz of [-1, 1]) if ((x - sx * L - sz * L * 0.06) ** 2 + (y - L * 0.13) ** 2 < (L * 0.045) ** 2) col = "#f4f6f0"; }
    if (col) cells.push([i, j, col]);
  }
  const key = new Set(cells.map(([i, j]) => i + "," + j));
  for (const [i, j] of cells) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!key.has(i + a + "," + (j + b))) { g.fillStyle = "#0a0a14"; g.fillRect((i + a) * p, (j + b) * p, p + 0.4, p + 0.4); }
  for (const [i, j, col] of cells) { g.fillStyle = col; g.fillRect(i * p, j * p, p + 0.4, p + 0.4); }
}
function pE_deckPixel(g, W, H, c, r) {
  const u = W / 120, NC = 48, p = W / NC, NR = Math.ceil(H / p);
  const lightSky = isLight(c.base);
  const cell = (i, j, col) => { g.fillStyle = col; g.fillRect(i * p, j * p, p + 0.4, p + 0.4); };
  const span = (i0, i1, j, col) => { g.fillStyle = col; g.fillRect(i0 * p, j * p, (i1 - i0 + 1) * p + 0.4, p + 0.4); };
  const bayer = [[0, 2], [3, 1]];
  // the sky: six bands, dithered between
  const top = lightSky ? mix(c.base, c.ink2, 0.35) : mix("#06041a", c.base, 0.5), bot = lightSky ? mix(c.base, c.ink, 0.45) : mix(c.ink2, c.base, 0.35);
  const mid = lightSky ? mix(top, bot, 0.5) : mix(mix(c.base, "#6a2a9a", 0.4), c.ink2, 0.15);
  const SK = [0, 1, 2, 3, 4, 5].map((k) => (k < 3 ? mix(top, mid, k / 2.5) : mix(mid, bot, (k - 2.5) / 2.5)));
  const skyRows = Math.round(NR * 0.66);
  for (let j = 0; j < skyRows; j++) {
    const f = (j / skyRows) * 5, k = Math.min(4, Math.floor(f)), fr = f - k;
    span(0, NC - 1, j, SK[k]);
    if (fr > 0.55) { const lv = (fr - 0.55) / 0.45 * 4; g.fillStyle = SK[k + 1]; for (let i = 0; i < NC; i++) if (bayer[j % 2][i % 2] < lv) g.fillRect(i * p, j * p, p + 0.4, p + 0.4); }
  }
  // stars and twinkles in the high sky
  const starC = lightSky ? "#ffffff" : light(c.ink2, 0.6);
  for (let n = 0; n < 60; n++) { const i = Math.floor(r() * NC), j = Math.floor(r() * skyRows * 0.45); cell(i, j, alpha(starC, 0.5 + r() * 0.5)); }
  for (let n = 0; n < 7; n++) { const i = 2 + Math.floor(r() * (NC - 4)), j = 8 + Math.floor(r() * skyRows * 0.35); for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) cell(i + a, j + b, a || b ? alpha(starC, 0.6) : "#ffffff"); }
  // the Holo Moon with dithered glow
  const mi = 35, mj = Math.round(NR * 0.2), mR = 6;
  for (let j = -mR - 3; j <= mR + 3; j++) for (let i = -mR - 3; i <= mR + 3; i++) {
    const d = Math.hypot(i, j);
    if (d <= mR) { let col = (i + j) < -3 ? light(c.ink2, 0.7) : (i + j) > 4 ? mix(c.ink2, c.base, 0.35) : light(c.ink2, 0.4); if ((j + 20) % 4 === 0) col = mix(col, "#ff8fe0", 0.35); cell(mi + i, mj + j, col); }
    else if (d <= mR + 2.5 && (i + j + 100) % 2 === 0) cell(mi + i, mj + j, alpha(light(c.ink2, 0.5), 0.35));
  }
  for (const [a, b, rr] of [[-2, -1, 1], [2, 2, 1.5], [1, -3, 0.8]]) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (Math.hypot(i, j) <= rr) cell(mi + a + i, mj + b + j, mix(c.ink2, c.base, 0.45));
  // clouds
  const CLOUD = ["....1111......", "..11222211....", ".1222222221111", "122222222222221", ".33333333333331"];
  const cp = { "1": light(SK[2], 0.45), "2": light(SK[2], 0.7), "3": light(SK[2], 0.25) };
  pE_spr(g, CLOUD, 3, Math.round(NR * 0.25), p, cp); pE_spr(g, CLOUD, 30, Math.round(NR * 0.31), p, cp);
  // an AirDrop crate drifting down under its striped parachute
  const ai = 8, aj = Math.round(NR * 0.33);
  const CHUTE = ["....111111....", "..1122112211..", ".122112211221.", "12211221122112", "3............3", ".3..........3.", "..3........3..", "...3......3...", "....3....3....", ".....4444.....", ".....4554.....", ".....4444....."];
  pE_spr(g, CHUTE, ai, aj, p, { "1": c.ink, "2": light(c.ink, 0.6), "3": alpha("#e8e8e8", 0.8), "4": "#a8641e", "5": "#ffc83a" });
  // far mountains: Send Summit with snow
  const far = mix(SK[3], lightSky ? "#506080" : "#2a1a50", 0.45), farLo = dark(far, 0.25), snow = lightSky ? "#ffffff" : light(c.ink2, 0.75);
  const baseJ = Math.round(NR * 0.62);
  const peaks = [[4, 22], [15, 32], [26, 24], [37, 34], [47, 20]];
  for (let i = 0; i < NC; i++) {
    let h = 0, pk = peaks[0]; for (const q of peaks) { const hh = q[1] - Math.abs(i - q[0]) * 1.15; if (hh > h) { h = hh; pk = q; } }
    h = Math.round(h); const topJ = baseJ - h, shade = i > pk[0];
    for (let j = topJ; j < baseJ; j++) {
      let col = shade ? farLo : far;
      if (pk[1] - h < 7 && j - topJ < 3 + ((i * 7) % 3)) col = shade ? mix(snow, far, 0.35) : snow;
      if (!shade && j - topJ === 0) col = light(col, 0.2);
      cell(i, j, col);
    }
  }
  // Send Town skyline
  const city = lightSky ? mix(c.base, "#3a4a6a", 0.55) : mix(c.base, "#000000", 0.35), cityHi = mix(city, c.ink2, 0.25);
  let bi = -1; const cityJ = Math.round(NR * 0.66);
  while (bi < NC) {
    const bw = 3 + Math.floor(r() * 5), bh = 6 + Math.floor(r() * 12);
    for (let i = bi; i < bi + bw; i++) for (let j = cityJ - bh; j < cityJ; j++) cell(i, j, i === bi ? cityHi : city);
    for (let i = bi + 1; i < bi + bw - 1; i += 2) for (let j = cityJ - bh + 2; j < cityJ - 1; j += 2) if (r() < 0.55) cell(i, j, r() < 0.5 ? light(c.ink2, 0.3) : mix("#ffc83a", c.ink, 0.3));
    if (r() < 0.4) { for (let j = 1; j < 4; j++) cell(bi + Math.floor(bw / 2), cityJ - bh - j, city); cell(bi + Math.floor(bw / 2), cityJ - bh - 4, "#ff4a5a"); }
    bi += bw;
  }
  // a rooftop billboard
  // near hills with round trees
  const hill = lightSky ? mix(c.ink, "#2a5a2a", 0.55) : mix(c.base, "#0c2a18", 0.5), hillHi = mix(hill, c.ink, 0.3);
  const hillJ = Math.round(NR * 0.74);
  for (let i = 0; i < NC; i++) { const h = Math.round(4 + 3 * Math.sin(i * 0.35) + 2 * Math.sin(i * 0.9 + 1)); for (let j = hillJ - h; j < hillJ + 2; j++) cell(i, j, j === hillJ - h ? hillHi : hill); }
  for (let t = 0; t < 7; t++) { const ti = 2 + t * 7 + Math.floor(r() * 3), tj = hillJ - 8; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (i * i + j * j <= 5) cell(ti + i, tj + j, i + j < -1 ? hillHi : dark(hill, 0.2)); for (let j = 3; j < 7; j++) cell(ti, tj + j, "#3a2410"); }
  // the ground: neon-edged grass over brick tiles
  const gJ = Math.round(NR * 0.86), brick = mix(c.base, "#8a4a2a", lightSky ? 0.5 : 0.55), mortar = dark(brick, 0.45);
  for (let j = hillJ + 2; j < NR; j++) span(0, NC - 1, j, j < gJ ? dark(hill, 0.35) : brick);
  const fJ = hillJ + 3, fence = lightSky ? mix(c.base, "#5a6070", 0.6) : mix(c.base, "#8a8aa8", 0.35);
  for (let i = 0; i < NC; i++) { cell(i, fJ, fence); cell(i, fJ + 5, fence); if (i % 4 === 0) for (let j = fJ - 1; j < fJ + 9; j++) cell(i, j, light(fence, 0.15)); else if ((i + Math.floor(i / 2)) % 2) for (let j = fJ + 1; j < fJ + 5; j++) if ((i + j) % 2 === 0) cell(i, j, dark(fence, 0.2)); }
  for (let i = 0; i < NC; i++) { const h = 2 + Math.round(1.5 + 1.5 * Math.sin(i * 0.7) + (r() < 0.3 ? 1 : 0)); for (let j = gJ - h; j < gJ; j++) cell(i, j, j === gJ - h ? hillHi : (i + j) % 3 ? hill : dark(hill, 0.25)); }
  for (let n = 0; n < 10; n++) cell(Math.floor(r() * NC), gJ - 2 - Math.floor(r() * 2), r() < 0.5 ? "#ff8fc7" : "#fff3a0");
  for (let i = 0; i < NC; i++) { cell(i, gJ, c.ink); cell(i, gJ + 1, (i % 3) ? dark(c.ink, 0.3) : c.ink); }
  for (let j = gJ + 2; j < NR; j++) for (let i = 0; i < NC; i++) if ((j - gJ - 2) % 4 === 3 || (i + ((Math.floor((j - gJ - 2) / 4)) % 2) * 3) % 6 === 0) cell(i, j, mortar); else if ((j - gJ - 2) % 4 === 0) cell(i, j, light(brick, 0.15));
  // a quarter pipe on the left with a metal coping, and a grind rail on the right
  const RR = 22, wood = mix("#d89050", c.ink2, 0.15), woodD = dark(wood, 0.3);
  for (let i = 0; i < RR; i++) {
    const h = Math.round(RR - Math.sqrt(RR * RR - (RR - i - 0.5) ** 2));
    for (let j = gJ - h; j < gJ; j++) cell(i, j, (j - (gJ - h)) < 1 ? light(wood, 0.3) : (i + j) % 5 === 0 ? woodD : wood);
  }
  for (let j = gJ - RR - 1; j < gJ; j++) cell(0, j, woodD);
  span(0, 1, gJ - RR - 1, "#d8dde6"); cell(2, gJ - RR, "#8a909a");
  for (let i = 30; i < 48; i++) { cell(i, gJ - 6, "#eef2f8"); cell(i, gJ - 5, "#8a909a"); }
  for (const ii of [32, 45]) for (let j = gJ - 4; j < gJ; j++) cell(ii, j, "#5a606a");
  // Sendlings watching from the rail end
  const SL = [".1...1.", "1211121", "1222221", "1232321", "1222221", ".12221.", ".4...4."];
  pE_spr(g, SL, 40, gJ - 13, p, { "1": "#0a0a14", "2": mix("#ff8fc7", c.ink2, 0.2), "3": "#0a0a14", "4": "#0a0a14" });
  // coins in an arc from the ramp lip to Sendy
  const COIN = [[".1111.", "122221", "123321", "123321", "122221", ".1111."], ["..11..", ".1221.", ".1231.", ".1231.", ".1221.", "..11.."], ["..1...", "..1...", "..2...", "..2...", "..1...", "..1..."]];
  const cpal = { "1": "#8a5a00", "2": "#ffc83a", "3": "#fff3a0" };
  [[4, 0.64, 0], [7, 0.585, 1], [11, 0.54, 2], [39, 0.43, 0], [41, 0.5, 1], [38, 0.57, 2]].forEach(([ci, cj, f]) => pE_spr(g, COIN[f], ci, Math.round(NR * cj), p, cpal));
  pE_ptext(g, "+500", 36 * p, Math.round(NR * 0.395) * p, p * 0.5, "#ffffff", "#0a0a14", false);
  // Sendy mid-trick: speed streaks, a flame trail, the board flipping under him
  const sx = W * 0.5, sy = H * 0.5, s = 30 * p, lean = -0.32;
  for (let n = 0; n < 9; n++) { const j = Math.round((sy - s * 0.3) / p) + n * 3, i1 = Math.round((sx - s * 0.5) / p) - (n % 3), len = 3 + (n * 7) % 6; span(i1 - len, i1, j, alpha("#ffffff", 0.55)); }
  for (let n = 0; n < 26; n++) { const t = r(); const i = Math.round((sx + s * 0.45) / p + t * 8 + (r() - 0.5) * 3), j = Math.round((sy + s * 0.95) / p + t * 10 + (r() - 0.5) * 3); cell(i, j, r() < 0.5 ? "#ffd23a" : "#ff8a1e"); }
  pE_pixSendy(g, sx, sy, s, p, lean, "grin");
  pE_pixBoard(g, sx + s * 0.32, sy + s * 1.08, s * 0.95, 0.55, p, c.ink2);
  for (const [a, b] of [[-0.25, 1.25], [0.85, 0.9]]) { const i = Math.round((sx + s * a) / p), j = Math.round((sy + s * b) / p); cell(i, j, "#ffffff"); cell(i + 1, j, alpha("#ffffff", 0.6)); cell(i, j + 1, alpha("#ffffff", 0.6)); }
  // the HUD
  const q = p * 0.5, hy = Math.round(NR * 0.075) * p;
  g.fillStyle = alpha("#0a0a14", 0.55); g.fillRect(W * 0.12, hy - 2 * q, W * 0.76, 21 * q);
  g.fillStyle = alpha("#ffffff", 0.6); g.fillRect(W * 0.12, hy - 2 * q, W * 0.76, q * 0.6); g.fillRect(W * 0.12, hy + 18.4 * q, W * 0.76, q * 0.6);
  pE_ptext(g, "SCORE 128500", W / 2, hy, q, "#ffffff", "#0a0a14");
  const HRT = [".11.11.", "1221111", "1211111", "1111111", ".11111.", "..111..", "...1..."];
  for (let k = 0; k < 3; k++) pE_spr(g, HRT, Math.round((W * 0.17) / q) + k * 8, Math.round((hy + 7 * q) / q), q, { "1": k < 2 ? "#ff3a5a" : "#5a2a3a", "2": "#ffffff" });
  pE_spr(g, COIN[0], Math.round((W * 0.6) / q), Math.round((hy + 7.5 * q) / q), q, cpal);
  pE_ptext(g, "X27", W * 0.6 + 8 * q, hy + 8 * q, q, "#ffffff", "#0a0a14", false);
  pE_ptext(g, "SEND TOWN 1-1", W / 2, hy + 15 * q, q * 0.6, light(c.ink, 0.3), null);
  // a CRT-ish row darkening keeps it crisp but alive
  g.fillStyle = "rgba(0,0,0,0.08)"; for (let j = 0; j < NR; j++) g.fillRect(0, j * p + p * 0.82, W, p * 0.18);
}

// ---------------------------------------------------------------- Neon Grid (synthwave) ---------------------------------
// A neon stroke: a wide soft pass then a bright core, added with "lighter".
function pE_neon(g, col, w, draw) {
  g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round"; g.lineJoin = "round";
  g.strokeStyle = alpha(col, 0.16); g.lineWidth = w * 5; draw(); g.strokeStyle = alpha(col, 0.35); g.lineWidth = w * 2.4; draw();
  g.strokeStyle = col; g.lineWidth = w; draw(); g.strokeStyle = alpha("#ffffff", 0.7); g.lineWidth = w * 0.4; draw();
  g.restore();
}
// A data pillar: a dark glass box with neon edges, lime digital rain of made-up glyphs inside.
function pE_pillar(g, x, yb, w, h, side, col, rain, r, u) {
  const d = w * 0.35 * side, dy = -w * 0.18;
  const front = [[x - w / 2, yb - h], [x + w / 2, yb - h], [x + w / 2, yb], [x - w / 2, yb]];
  const sx = side > 0 ? x + w / 2 : x - w / 2, sideF = [[sx, yb - h], [sx + d, yb - h + dy], [sx + d, yb + dy], [sx, yb]];
  const topF = [[x - w / 2, yb - h], [x + w / 2, yb - h], [x + w / 2 + d, yb - h + dy], [x - w / 2 + d, yb - h + dy]];
  g.fillStyle = "rgba(4,6,18,0.82)"; poly(g, front);
  const fg = g.createLinearGradient(0, yb - h, 0, yb); fg.addColorStop(0, alpha(rain, 0.04)); fg.addColorStop(1, alpha(rain, 0.22)); g.fillStyle = fg; poly(g, front); g.fillStyle = "rgba(10,14,40,0.85)"; poly(g, sideF); g.fillStyle = alpha(col, 0.25); poly(g, topF);
  // rain
  g.save(); path(g, front); g.clip(); g.globalCompositeOperation = "lighter";
  const cw = 1.9 * u, ch = 2.3 * u;
  for (let cx = x - w / 2 + cw * 0.3; cx < x + w / 2 - cw * 0.5; cx += cw) {
    const head = yb - h + r() * h * 1.1, len = (10 + r() * 24) * ch;
    for (let y = head; y > head - len && y > yb - h; y -= ch) {
      if (y > yb) continue;
      const t = (head - y) / len, a = y === head ? 1 : 0.25 + (1 - t) * 0.75;
      g.fillStyle = y === head ? alpha("#f4ffe0", 1) : alpha(rain, a);
      const k = Math.floor(r() * 6);
      // invented glyphs: little bars and ticks
      g.fillRect(cx, y, cw * 0.75, u * 0.5);
      if (k & 1) g.fillRect(cx, y, u * 0.5, ch * 0.75);
      if (k & 2) g.fillRect(cx + cw * 0.3, y + ch * 0.25, u * 0.5, ch * 0.5);
      if (k & 4) g.fillRect(cx, y + ch * 0.55, cw * 0.75, u * 0.5);
    }
  }
  g.restore();
  pE_neon(g, col, 0.5 * u, () => { path(g, front); g.stroke(); path(g, sideF); g.stroke(); path(g, topF); g.stroke(); });
}
function pE_deckSynth(g, W, H, c, r) {
  const u = W / 120, hy = H * 0.47;
  const night = mix("#05030e", c.base, 0.35), neonA = isLight(c.ink) ? c.ink : light(c.ink, 0.1), neonB = c.ink2;
  const hot = mix("#ff2fa0", c.ink2, 0.35), sunTop = mix("#ffe14a", c.ink, 0.3), sunBot = mix("#ff2f8e", c.ink2, 0.3);
  // sky
  const sk = g.createLinearGradient(0, 0, 0, hy);
  sk.addColorStop(0, dark(night, 0.3)); sk.addColorStop(0.5, night); sk.addColorStop(0.85, mix(night, hot, 0.35)); sk.addColorStop(1, mix(night, sunBot, 0.6));
  g.fillStyle = sk; g.fillRect(0, 0, W, hy);
  if (isLight(c.base)) { g.fillStyle = alpha(c.base, 0.18); g.fillRect(0, 0, W, hy); }
  // stars
  for (let i = 0; i < 160; i++) { const y = r() * hy * 0.8; g.fillStyle = alpha(r() < 0.2 ? light(neonB, 0.5) : "#ffffff", 0.3 + r() * 0.7 * (1 - y / hy)); g.fillRect(r() * W, y, (0.3 + r() * 0.6) * u, (0.3 + r() * 0.6) * u); }
  sparkles(g, [[W * 0.16, H * 0.24, 2], [W * 0.86, H * 0.21, 1.6], [W * 0.75, H * 0.31, 1.2], [W * 0.24, H * 0.33, 1.1]], "#ffffff", u);
  // the Holo Moon, a neon crescent, and shooting stars
  const mx = W * 0.8, my = H * 0.27, mR = 8 * u;
  g.save(); g.beginPath(); g.arc(mx, my, mR, 0, TAU); g.arc(mx + mR * 0.45, my - mR * 0.25, mR * 0.85, 0, TAU, true); g.fillStyle = alpha(light(neonB, 0.6), 0.85); g.fill("evenodd"); g.restore();
  pE_neon(g, neonB, 0.35 * u, () => { g.beginPath(); g.arc(mx, my, mR * 1.5, 0, TAU); g.stroke(); });
  pE_neon(g, light(neonB, 0.4), 0.3 * u, () => { g.beginPath(); g.moveTo(W * 0.12, H * 0.23); g.lineTo(W * 0.3, H * 0.27); g.moveTo(W * 0.55, H * 0.21); g.lineTo(W * 0.64, H * 0.23); g.stroke(); });
  // the striped sun
  const sR = W * 0.44, scx = W / 2, scy = hy - sR * 0.3;
  mist(g, scx, scy, sR * 1.9, hot, 0.45); mist(g, scx, scy, sR * 1.3, sunTop, 0.25);
  g.save(); g.beginPath(); g.arc(scx, scy, sR, 0, TAU); g.clip();
  const sg = g.createLinearGradient(0, scy - sR, 0, hy); sg.addColorStop(0, light(sunTop, 0.4)); sg.addColorStop(0.3, sunTop); sg.addColorStop(0.62, mix("#ff8a3a", c.ink, 0.15)); sg.addColorStop(1, sunBot);
  g.fillStyle = sg;
  const sTop = scy - sR, sSpan = hy - sTop, solid = sTop + sSpan * 0.38;
  g.fillRect(scx - sR, sTop, sR * 2, solid - sTop);
  for (let y = solid + 0.7 * u; y < hy;) { const t = (y - sTop) / sSpan, gap = 0.7 * u + (t - 0.38) * 6 * u, band = Math.max(1.4 * u, 6 * u - (t - 0.38) * 7 * u); g.fillRect(scx - sR, y, sR * 2, band); y += band + gap; }
  g.restore();
  // wireframe mountains, far then near
  const mtn = (base, pts, col, fillCol, wl) => {
    const P = pts.map(([fx, fy]) => [W * fx, base - fy * W]);
    g.fillStyle = fillCol; path(g, [[P[0][0], base], ...P, [P[P.length - 1][0], base]]); g.fill();
    g.save(); path(g, [[P[0][0], base], ...P, [P[P.length - 1][0], base]]); g.clip();
    pE_neon(g, col, wl * 0.5, () => { g.beginPath(); for (let i = 0; i < P.length; i++) { g.moveTo(P[i][0], P[i][1]); g.lineTo(P[i][0] + (i % 2 ? -1 : 1) * W * 0.04, base); if (i) { g.moveTo(P[i][0], P[i][1]); g.lineTo((P[i - 1][0] + P[i][0]) / 2, base - (base - Math.max(P[i - 1][1], P[i][1])) * 0.35); } } g.stroke(); });
    g.restore();
    pE_neon(g, col, wl, () => { path(g, P, false); g.stroke(); });
  };
  mtn(hy, [[-0.1, 0.05], [0.06, 0.2], [0.18, 0.1], [0.28, 0.22], [0.4, 0.08], [0.5, 0.11], [0.6, 0.06], [0.72, 0.24], [0.84, 0.12], [0.95, 0.2], [1.1, 0.05]], mix(neonB, hot, 0.4), alpha(dark(night, 0.2), 0.94), 0.5 * u);
  mtn(hy, [[-0.1, 0.02], [0.04, 0.12], [0.14, 0.05], [0.22, 0.14], [0.34, 0.03], [0.66, 0.03], [0.78, 0.13], [0.88, 0.06], [1.0, 0.11], [1.1, 0.02]], neonB, dark(night, 0.45), 0.65 * u);
  // the grid sea
  const gg = g.createLinearGradient(0, hy, 0, H); gg.addColorStop(0, mix(night, hot, 0.25)); gg.addColorStop(0.15, dark(night, 0.4)); gg.addColorStop(1, dark(night, 0.6));
  g.fillStyle = gg; g.fillRect(0, hy, W, H - hy);
  // the sun's reflection on the sea
  g.save(); g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 14; i++) { const ry = hy + (i + 1) ** 1.5 * 1.6 * u, rw = sR * (0.8 - i * 0.045); g.fillStyle = alpha(sunBot, 0.22 - i * 0.012); g.fillRect(scx - rw, ry, rw * 2, 0.9 * u); }
  g.restore();
  const vx = W / 2;
  pE_neon(g, neonA, 0.45 * u, () => {
    g.beginPath();
    for (let i = -14; i <= 14; i++) { g.moveTo(vx + i * W * 0.012, hy); g.lineTo(vx + i * W * 0.22, H * 1.05); }
    for (let n = 1; n < 22; n++) { const t = (n / 22) ** 2.3, yy = hy + (H - hy) * t * 1.05; g.moveTo(0, yy); g.lineTo(W, yy); }
    g.stroke();
  });
  pE_neon(g, light(hot, 0.3), 0.8 * u, () => seg(g, 0, hy, W, hy));
  // data pillars on the grid
  pE_pillar(g, W * 0.3, hy + 2 * u, 3.2 * u, 20 * u, -1, neonB, neonA, r, u);
  pE_pillar(g, W * 0.71, hy + 2.5 * u, 3.6 * u, 24 * u, 1, neonB, neonA, r, u);
  pE_pillar(g, W * 0.1, H * 0.64, 13 * u, 95 * u, -1, neonB, neonA, r, u);
  pE_pillar(g, W * 0.9, H * 0.69, 14 * u, 110 * u, 1, neonB, neonA, r, u);
  // Sendy rides out of the sunset: glow trails back to the horizon, then him and his board
  const sx = W * 0.5, sy = H * 0.63, s = W * 0.6, by = sy + s * 0.72;
  g.save(); g.globalCompositeOperation = "lighter";
  for (const [dx, col] of [[-0.4, neonA], [0.4, neonB]]) {
    const x0 = sx + dx * s, tg = g.createLinearGradient(0, by, 0, hy);
    tg.addColorStop(0, alpha(col, 0.85)); tg.addColorStop(1, alpha(col, 0));
    g.fillStyle = tg; path(g, [[x0 - 3 * u, by + 2 * u], [x0 + 3 * u, by + 2 * u], [vx + dx * 8 * u + 0.3 * u, hy], [vx + dx * 8 * u - 0.3 * u, hy]]); g.fill();
    const tg2 = g.createLinearGradient(0, by, 0, hy); tg2.addColorStop(0, alpha("#ffffff", 0.9)); tg2.addColorStop(0.6, alpha("#ffffff", 0)); g.fillStyle = tg2;
    path(g, [[x0 - 0.8 * u, by + 2 * u], [x0 + 0.8 * u, by + 2 * u], [vx + dx * 8 * u, hy], [vx + dx * 8 * u, hy]]); g.fill();
  }
  mist(g, sx, by, s * 0.7, neonB, 0.3);
  g.restore();
  sendy(g, sx, sy, s, { mood: "grin", arms: [1.9, 1.95], lean: 0 });
  // the board, seen nose-on, with glowing wheels and an underglow
  g.save(); g.translate(sx, by);
  mist(g, 0, 4 * u, s * 0.55, neonA, 0.5);
  for (const sg2 of [-1, 1]) { g.fillStyle = "#c9ccd6"; g.fillRect(sg2 * s * 0.28 - 1.2 * u, 0, 2.4 * u, 4 * u); g.save(); glow(g, neonA, 8 * u); g.fillStyle = light(neonA, 0.5); oval(g, sg2 * s * 0.3, 5 * u, 3 * u, 3.6 * u); g.fill(); g.restore(); noGlow(g); }
  const dg = g.createLinearGradient(-s * 0.45, 0, s * 0.45, 0); dg.addColorStop(0, dark(c.base, 0.3)); dg.addColorStop(0.5, light(night, 0.25)); dg.addColorStop(1, dark(c.base, 0.4));
  rrect(g, -s * 0.48, -3.5 * u, s * 0.96, 5.5 * u, 2.7 * u); g.fillStyle = dg; g.fill();
  g.fillStyle = alpha(neonA, 0.8); g.fillRect(-s * 0.3, -1.3 * u, s * 0.6, 0.9 * u);
  pE_neon(g, neonB, 0.5 * u, () => { rrect(g, -s * 0.48, -3.5 * u, s * 0.96, 5.5 * u, 2.7 * u); g.stroke(); });
  g.restore();
  // a neon SEND coin lying on the grid, and its reflection of Sendy
  g.save(); g.translate(W / 2, H * 0.875); g.scale(1, 0.32);
  pE_neon(g, mix("#ffcc33", sunTop, 0.4), 0.9 * u, () => { ring(g, 0, 0, W * 0.2); ring(g, 0, 0, W * 0.16); });
  g.restore();
  pE_neon(g, mix("#ffcc33", sunTop, 0.4), 0.7 * u, () => { g.save(); g.translate(W / 2, H * 0.875); g.scale(1, 0.32); g.font = `900 ${W * 0.22}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.strokeText("S", 0, W * 0.01); g.restore(); });
  sparkles(g, [[W * 0.32, H * 0.86, 1.6], [W * 0.68, H * 0.89, 2]], "#ffffff", u);
  // floating neon triangles
  for (const [fx, fy, R, a, col] of [[0.16, 0.42, 5, 0.3, neonA], [0.86, 0.37, 4, -0.4, neonB], [0.12, 0.8, 6, 0.8, neonB], [0.88, 0.84, 5, 0.1, neonA]]) pE_neon(g, col, 0.4 * u, () => { path(g, ngon(3, W * fx, H * fy, R * u, a)); g.stroke(); });
  // speed streaks
  pE_neon(g, light(neonB, 0.3), 0.35 * u, () => { g.beginPath(); for (const [fx, fy, l] of [[0.14, 0.55, 12], [0.86, 0.58, 10], [0.2, 0.71, 9], [0.82, 0.74, 13]]) { g.moveTo(W * fx, H * fy); g.lineTo(W * fx + (fx < 0.5 ? -1 : 1) * 0, H * fy - l * u); } g.stroke(); });
  // chrome SENDY with a neon underline swoosh
  const ty = H * 0.15, px = W * 0.25;
  g.save(); g.translate(W / 2, ty); g.transform(1, 0, -0.18, 1, 0, 0);
  g.font = `italic 900 ${px}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  const tw = g.measureText("SENDY").width, sc = Math.min(1, (W * 0.82) / tw); g.scale(sc, 1);
  for (let k2 = 6; k2 > 0; k2--) { g.fillStyle = mix(dark(night, 0.5), hot, 0.15 + k2 * 0.04); g.fillText("SENDY", 0, k2 * 0.45 * u); }
  g.lineJoin = "round"; g.strokeStyle = dark(night, 0.6); g.lineWidth = 2.4 * u; g.strokeText("SENDY", 0, 0);
  const cg = g.createLinearGradient(0, -px * 0.42, 0, px * 0.42);
  cg.addColorStop(0, "#ffffff"); cg.addColorStop(0.25, light(mix("#7fc8ff", neonB, 0.35), 0.3)); cg.addColorStop(0.49, mix("#2a3fa0", neonB, 0.2)); cg.addColorStop(0.51, mix("#3a1840", night, 0.3));
  cg.addColorStop(0.62, mix("#a04a20", hot, 0.25)); cg.addColorStop(0.85, mix("#ffd27a", sunTop, 0.3)); cg.addColorStop(1, "#ffffff");
  g.fillStyle = cg; g.fillText("SENDY", 0, 0);
  g.strokeStyle = alpha("#ffffff", 0.85); g.lineWidth = 0.45 * u; g.strokeText("SENDY", 0, 0);
  g.restore();
  sparkles(g, [[W * 0.28, ty - px * 0.32, 3.2], [W * 0.73, ty + px * 0.2, 2.4]], "#ffffff", u);
  pE_neon(g, neonA, 0.7 * u, () => { g.beginPath(); g.moveTo(W * 0.14, ty + px * 0.62); g.bezierCurveTo(W * 0.4, ty + px * 0.48, W * 0.62, ty + px * 0.62, W * 0.88, ty + px * 0.42); g.stroke(); });
  pE_neon(g, neonB, 0.35 * u, () => { g.beginPath(); g.moveTo(W * 0.24, ty + px * 0.76); g.bezierCurveTo(W * 0.45, ty + px * 0.66, W * 0.62, ty + px * 0.74, W * 0.8, ty + px * 0.6); g.stroke(); });
  // scanlines and a vignette
  g.fillStyle = "rgba(0,0,0,0.1)"; for (let yy = 0; yy < H; yy += 1.6 * u) g.fillRect(0, yy, W, 0.5 * u);
  const vg = g.createRadialGradient(W / 2, H / 2, W * 0.4, W / 2, H / 2, H * 0.6); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- Wildstyle (street wall) -------------------------------
// A fat graffiti arrow from (x0, y0) to (x1, y1): black 3D block, outline, two-ink fill, a shine.
function pE_arrow(g, x0, y0, x1, y1, w, a, b, u, bend = 0) {
  const L = Math.hypot(x1 - x0, y1 - y0), an = Math.atan2(y1 - y0, x1 - x0);
  g.save(); g.translate(x0, y0); g.rotate(an);
  const shape = () => { g.beginPath(); g.moveTo(0, -w / 2); g.quadraticCurveTo(L * 0.4, -w / 2 + bend, L - w * 1.6, -w / 2); g.lineTo(L - w * 1.7, -w * 1.25); g.lineTo(L, 0); g.lineTo(L - w * 1.7, w * 1.25); g.lineTo(L - w * 1.6, w / 2); g.quadraticCurveTo(L * 0.4, w / 2 + bend, 0, w / 2); g.closePath(); };
  g.fillStyle = INK; g.strokeStyle = INK; g.lineJoin = "miter"; g.lineWidth = w * 0.35;
  for (let k = 5; k > 0; k--) { g.save(); g.rotate(-an); g.translate(k * 0.55 * u, k * 0.55 * u); g.rotate(an); shape(); g.fill(); g.stroke(); g.restore(); }
  shape(); g.stroke();
  const gr = g.createLinearGradient(0, -w * 1.2, 0, w * 1.2); gr.addColorStop(0, light(a, 0.3)); gr.addColorStop(0.5, a); gr.addColorStop(0.52, b); gr.addColorStop(1, dark(b, 0.2));
  g.fillStyle = gr; shape(); g.fill();
  g.strokeStyle = "rgba(255,255,255,0.8)"; g.lineWidth = w * 0.14; g.lineCap = "round"; seg(g, w * 0.4, -w * 0.2, L * 0.45, -w * 0.2 + bend * 0.4);
  g.restore();
}
// A wheat-pasted poster, half torn, with a peeled corner; face(g, w, h) prints it.
function pE_poster(g, x, y, w, h, rot, r, u, paper, face) {
  g.save(); g.translate(x, y); g.rotate(rot);
  const torn = () => { g.beginPath(); g.moveTo(-w / 2, -h / 2); g.lineTo(w / 2, -h / 2); g.lineTo(w / 2, h * 0.1); for (let i = 0; i <= 10; i++) g.lineTo(w / 2 - (w * i) / 10, h * (0.25 + (i % 2 ? 0.12 : 0) + r() * 0.15)); g.lineTo(-w / 2, -h / 2); g.closePath(); };
  // an older poster's scraps underneath
  g.fillStyle = mix(paper, "#c8b890", 0.5); g.fillRect(-w / 2 - 1.5 * u, -h / 2 + 2 * u, w * 0.6, h * 0.95);
  g.fillStyle = "rgba(0,0,0,0.3)"; torn(); g.save(); g.translate(0.8 * u, 1 * u); g.fill(); g.restore();
  torn(); g.fillStyle = paper; g.fill(); g.save(); g.clip(); g.translate(-w / 2, -h / 2); face(g, w, h); g.restore();
  // paste wrinkles
  g.strokeStyle = "rgba(0,0,0,0.12)"; g.lineWidth = 0.4 * u; for (let i = 0; i < 6; i++) { const yy = -h / 2 + r() * h * 0.6; seg(g, -w / 2, yy, w / 2, yy + (r() - 0.5) * 4 * u); }
  // the peeled corner
  g.fillStyle = "rgba(0,0,0,0.25)"; poly(g, [[w / 2, -h / 2], [w / 2 - w * 0.3, -h / 2], [w / 2, -h / 2 + w * 0.3]]);
  g.fillStyle = mix(paper, "#ffffff", 0.3); poly(g, [[w / 2 - w * 0.3, -h / 2], [w / 2, -h / 2 + w * 0.3], [w / 2 - w * 0.22, -h / 2 + w * 0.22]]);
  g.restore();
}
// A crack in the wall: a wandering dark line with a lit edge.
function pE_crack(g, x, y, len, a, r, u) {
  const pts = [[x, y]]; let cx = x, cy = y;
  for (let i = 0; i < 9; i++) { a += (r() - 0.5) * 1.1; cx += Math.cos(a) * len / 9; cy += Math.sin(a) * len / 9; pts.push([cx, cy]); }
  g.strokeStyle = "rgba(255,255,255,0.18)"; g.lineWidth = 0.6 * u; g.save(); g.translate(0.5 * u, 0.5 * u); path(g, pts, false); g.stroke(); g.restore();
  g.strokeStyle = "rgba(0,0,0,0.6)"; g.lineWidth = 0.7 * u; path(g, pts, false); g.stroke();
  const [bx, by] = pts[4]; g.lineWidth = 0.45 * u; seg(g, bx, by, bx + Math.cos(a + 1) * len * 0.3, by + Math.sin(a + 1) * len * 0.3);
}
// A chrome throw-up: round bubble letters, fat black outline, silver fill, a crisp inner line.
function pE_throwie(g, text, x, y, px, rot, fillA, fillB, u) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.font = `900 ${px}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  g.strokeStyle = INK; g.lineWidth = px * 0.42; g.strokeText(text, 0.8 * u, 1 * u); g.strokeText(text, 0, 0);
  g.strokeStyle = fillB; g.lineWidth = px * 0.28; g.strokeText(text, 0, 0);
  const gr = g.createLinearGradient(0, -px / 2, 0, px / 2); gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.45, fillA); gr.addColorStop(0.5, dark(fillA, 0.3)); gr.addColorStop(1, light(fillA, 0.2));
  g.fillStyle = gr; g.fillText(text, 0, 0);
  g.strokeStyle = INK; g.lineWidth = px * 0.05; g.strokeText(text, 0, 0);
  g.restore();
}
function pE_deckGraffiti(g, W, H, c, r) {
  const u = W / 120, a = c.ink, b = c.ink2;
  bricks(g, W, H, c, r, u);
  // buffed patches where older pieces were painted over
  for (let i = 0; i < 5; i++) { g.fillStyle = alpha(mix(c.base, i % 2 ? "#ffffff" : "#000000", 0.12), 0.9); g.fillRect(r() * W * 0.7 - W * 0.1, r() * H, (25 + r() * 40) * u, (18 + r() * 30) * u); }
  for (let i = 0; i < 7; i++) pE_crack(g, r() * W, r() * H, (14 + r() * 20) * u, r() * TAU, r, u);
  // old tags under everything
  const tagCol = [light(b, 0.3), light(a, 0.2), "#f4f6f0", INK, mix(a, b, 0.5)];
  ["SENDY", "FRENS", "S3ND", "ISLE", "RALLY", "SEND", "FRENS", "SENDY", "GG"].forEach((t, i) => tag(g, t, W * (0.15 + r() * 0.7), H * (0.05 + (i / 9) * 0.9 + r() * 0.04), (5 + r() * 5) * u, -0.3 + r() * 0.5, alpha(tagCol[i % 5], 0.75)));
  // posters peeling on the lower wall
  pE_poster(g, W * 0.2, H * 0.83, 34 * u, 46 * u, -0.06, r, u, "#efe9d8", (g2, w, h) => { g2.fillStyle = mix(b, "#20202a", 0.3); g2.fillRect(0, 0, w, h * 0.3); say(g2, "SEND", w / 2, h * 0.16, w * 0.3, "#f4f6f0"); say(g2, "TOWN", w / 2, h * 0.4, w * 0.26, INK); coin(g2, w / 2, h * 0.66, w * 0.16, u); });
  pE_poster(g, W * 0.84, H * 0.5, 30 * u, 40 * u, 0.08, r, u, "#e8e2f0", (g2, w, h) => { g2.fillStyle = mix(a, "#ffffff", 0.2); g2.fillRect(0, 0, w, h); sendling(g2, w / 2, h * 0.32, w * 0.42, mix("#ff8fc7", b, 0.2)); say(g2, "FRENS", w / 2, h * 0.65, w * 0.22, INK); });
  // the piece: a wildstyle SEND running up the deck
  const cx = W / 2, cy = H * 0.275, L = H * 0.36;
  g.save(); g.translate(cx, cy); g.rotate(-Math.PI / 2);
  // the cloud behind it
  const blobs = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; blobs.push([-L * 0.52 + t * L * 1.04, -W * 0.27 + Math.sin(i * 1.7) * W * 0.03, W * (0.09 + (i % 3) * 0.022)]); blobs.push([-L * 0.52 + t * L * 1.04, W * 0.27 + Math.cos(i * 1.3) * W * 0.03, W * (0.09 + ((i + 1) % 3) * 0.022)]); }
  const blob = (grow) => { for (const [bx, by, br] of blobs) disc(g, bx, by, br + grow); g.fillRect(-L * 0.52 - grow, -W * 0.27 - grow, L * 1.04 + grow * 2, W * 0.54 + grow * 2); };
  g.fillStyle = INK; g.save(); g.translate(1.2 * u, 1.2 * u); blob(2.6 * u); g.restore(); blob(2.6 * u);
  g.fillStyle = "#f4f6f0"; blob(1.4 * u);
  const cg = g.createLinearGradient(-L * 0.6, 0, L * 0.6, 0); cg.addColorStop(0, dark(b, 0.62)); cg.addColorStop(0.5, dark(mix(a, b, 0.5), 0.72)); cg.addColorStop(1, dark(a, 0.62));
  g.fillStyle = cg; blob(0);
  g.save(); g.beginPath(); for (const [bx, by, br] of blobs) { g.moveTo(bx + br, by); g.arc(bx, by, br, 0, TAU); } g.rect(-L * 0.52, -W * 0.27, L * 1.04, W * 0.54); g.clip();
  g.fillStyle = alpha(light(b, 0.3), 0.3); for (let yy = -W * 0.4; yy < W * 0.4; yy += 2.6 * u) for (let xx = -L * 0.6 + (Math.round(yy / (2.6 * u)) % 2) * 1.3 * u; xx < L * 0.6; xx += 2.6 * u) disc(g, xx, yy, (0.25 + 0.6 * Math.abs(xx) / L) * u);
  for (let i = 0; i < 18; i++) sparkles(g, [[(r() - 0.5) * L, (r() - 0.5) * W * 0.6, 1 + r() * 1.5]], alpha("#ffffff", 0.7), u);
  g.restore();
  // arrows behind the letters
  pE_arrow(g, -L * 0.28, -W * 0.1, -L * 0.56, -W * 0.34, 7.5 * u, b, a, u);
  pE_arrow(g, L * 0.02, W * 0.15, -L * 0.14, W * 0.4, 6.5 * u, a, b, u, 2 * u);
  // the letters, overlapping, each turned its own way
  const letters = [["S", -0.36, 0.04, -0.14, 1.0], ["E", -0.13, -0.05, 0.1, 0.92], ["N", 0.12, 0.05, -0.08, 0.98], ["D", 0.37, -0.03, 0.12, 1.04]];
  for (const [ch, fx, fy, rot, k] of letters) piece(g, ch, L * fx, W * fy, L * 0.32 * k, W * 0.62 * k, rot, { a, b, drip: 0, depth: 0.07, skew: -0.18 }, r, u);
  // arrows in front, bursting out
  pE_arrow(g, L * 0.3, -W * 0.18, L * 0.6, -W * 0.38, 7 * u, a, b, u, -2 * u);
  pE_arrow(g, L * 0.4, W * 0.12, L * 0.64, W * 0.3, 6.5 * u, b, a, u);
  pE_arrow(g, -L * 0.4, W * 0.18, -L * 0.62, W * 0.34, 6 * u, a, b, u);
  sparkles(g, [[-L * 0.46, -W * 0.22, 4], [L * 0.2, -W * 0.27, 3], [L * 0.5, W * 0.25, 3.4], [-L * 0.05, W * 0.28, 2.6]], "#ffffff", u);
  g.restore();
  // drips running down the deck from the piece
  drips(g, W * 0.12, H * 0.42, W * 0.25, 4, b, r, u, 16);
  drips(g, W * 0.6, H * 0.45, W * 0.25, 3, a, r, u, 12);
  // the crown above it
  const kx = W / 2, ky = H * 0.052;
  g.save(); g.strokeStyle = mix("#ffd84a", a, 0.2); g.lineWidth = 1.8 * u; g.lineJoin = "round"; g.lineCap = "round";
  path(g, [[kx - 12 * u, ky + 5 * u], [kx - 14 * u, ky - 6 * u], [kx - 6 * u, ky], [kx, ky - 9 * u], [kx + 6 * u, ky], [kx + 14 * u, ky - 6 * u], [kx + 12 * u, ky + 5 * u]]); g.stroke();
  seg(g, kx - 12 * u, ky + 8 * u, kx + 12 * u, ky + 8 * u);
  g.fillStyle = mix("#ffd84a", a, 0.2); for (const [dx, dy] of [[-14, -8.5], [0, -12], [14, -8.5]]) disc(g, kx + dx * u, ky + dy * u, 1.8 * u);
  g.restore();
  // Sendy as a character piece: haze, a fat outline, overspray and drips
  const sx = W * 0.52, sy = H * 0.64, s = W * 0.66;
  mist(g, sx, sy, s * 0.95, b, 0.55); mist(g, sx - s * 0.2, sy + s * 0.3, s * 0.6, a, 0.35);
  splat(g, sx, sy, s * 0.62, 180, alpha(b, 0.7), r, u);
  // a thick black outline sprayed first, then the flat fill
  pE_at(g, sx, sy, s, -0.1, () => { g.lineJoin = "round"; g.strokeStyle = INK; g.lineWidth = 0.09; for (const pth of pE_silhouette(sendyParts({ arms: [2.5, 0.8] }))) g.stroke(pth); });
  sendy(g, sx, sy, s, { mood: "wink", arms: [2.5, 0.8], style: "flat", line: INK, lw: 2.6 * u, lean: -0.1 });
  pE_at(g, sx, sy, s, -0.1, () => {
    g.save(); g.clip(pE_body()); g.fillStyle = alpha(SENDY_PAL.lo, 0.85); g.fill(pE_body(-0.06, -0.02, true), "evenodd"); g.restore();
    g.strokeStyle = INK; g.lineWidth = 0.028; g.stroke(pE_body());
    g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineCap = "round"; g.lineWidth = 0.03; g.beginPath(); g.moveTo(-0.24, -0.12); g.quadraticCurveTo(-0.2, -0.3, -0.07, -0.42); g.stroke();
    g.lineWidth = 0.022; seg(g, -0.27, -0.03, -0.27, 0.01);
  });
  drips(g, sx - s * 0.12, sy + s * 0.46, s * 0.2, 3, SENDY_PAL.body, r, u, 10);
  bubble(g, W * 0.24, H * 0.5, W * 0.4, W * 0.2, W * 0.36, H * 0.545, "SEND IT!", W * 0.075, u);
  // throw-up on the bottom
  pE_throwie(g, "SND", W * 0.62, H * 0.885, W * 0.2, -0.08, "#d8dce4", b, u);
  tag(g, "SENDY", W * 0.62, H * 0.935, 5 * u, -0.1, INK);
  // overspray speckle over the wall
  for (let i = 0; i < 6; i++) { const ox = r() * W, oy = r() * H; if (Math.abs(oy - sy) < s * 0.8 && Math.abs(ox - sx) < s * 0.5) continue; splat(g, ox, oy, 8 * u, 30, alpha(i % 2 ? a : b, 0.5), r, u); }
  grime(g, W, H, r, u);
}

// ---------------------------------------------------------------- Aesthetic (vaporwave) ---------------------------------
// An old operating-system window: bevelled frame, a gradient title bar with its name and three buttons; content() fills it.
function pE_win(g, x, y, w, h, title, u, bar1, bar2, face, content) {
  const bevel = (x0, y0, w0, h0, inset) => { g.fillStyle = inset ? "#5a566a" : "#ffffff"; g.fillRect(x0, y0, w0, 0.6 * u); g.fillRect(x0, y0, 0.6 * u, h0); g.fillStyle = inset ? "#ffffff" : "#4a465a"; g.fillRect(x0, y0 + h0 - 0.6 * u, w0, 0.6 * u); g.fillRect(x0 + w0 - 0.6 * u, y0, 0.6 * u, h0); };
  g.save();
  g.fillStyle = "rgba(20,0,40,0.3)"; g.fillRect(x + 1.6 * u, y + 1.8 * u, w, h);
  g.fillStyle = face; g.fillRect(x, y, w, h); bevel(x, y, w, h, false);
  const tb = 6 * u, bg = g.createLinearGradient(x, 0, x + w, 0); bg.addColorStop(0, bar1); bg.addColorStop(1, bar2);
  g.fillStyle = bg; g.fillRect(x + 1.2 * u, y + 1.2 * u, w - 2.4 * u, tb);
  g.fillStyle = "#ffffff"; g.font = `bold ${3.6 * u}px "Courier New", monospace`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(title, x + 3 * u, y + 1.2 * u + tb / 2);
  for (let i = 0; i < 3; i++) {
    const bx = x + w - 1.8 * u - (i + 1) * 4.6 * u, by = y + 1.9 * u, bs = 4.2 * u;
    g.fillStyle = face; g.fillRect(bx, by, bs, bs * 0.95); bevel(bx, by, bs, bs * 0.95, false);
    g.strokeStyle = "#1a1a24"; g.lineWidth = 0.6 * u;
    if (i === 0) { seg(g, bx + bs * 0.28, by + bs * 0.28, bx + bs * 0.72, by + bs * 0.68); seg(g, bx + bs * 0.72, by + bs * 0.28, bx + bs * 0.28, by + bs * 0.68); }
    else if (i === 1) g.strokeRect(bx + bs * 0.25, by + bs * 0.25, bs * 0.5, bs * 0.45);
    else seg(g, bx + bs * 0.28, by + bs * 0.7, bx + bs * 0.65, by + bs * 0.7);
  }
  const cx = x + 1.8 * u, cy = y + tb + 2.4 * u, cw = w - 3.6 * u, ch = h - tb - 4.2 * u;
  g.save(); g.beginPath(); g.rect(cx, cy, cw, ch); g.clip(); content(cx, cy, cw, ch); g.restore();
  bevel(cx, cy, cw, ch, true);
  g.restore();
}
// Text with a chromatic split: cyan left, magenta right, then the face colour.
function pE_chroma(g, text, x, y, px, col, u, font = FONT, spacing = 0) {
  g.save(); g.font = `900 ${px}px ${font}`; g.textAlign = "center"; g.textBaseline = "middle";
  const draw = (dx, f) => { g.fillStyle = f; if (!spacing) { g.fillText(text, x + dx, y); return; } const n = text.length; [...text].forEach((ch, i) => g.fillText(ch, x + dx + (i - (n - 1) / 2) * spacing, y)); };
  g.globalCompositeOperation = "source-over"; draw(-0.9 * u, "rgba(0,240,255,0.8)"); draw(0.9 * u, "rgba(255,40,190,0.8)"); draw(0, col);
  g.restore();
}
// A palm silhouette: a curved ringed trunk and drooping serrated fronds.
function pE_palm(g, x, yb, h, lean, col, u, r) {
  const tx = x + lean * h, ty = yb - h;
  g.save(); g.strokeStyle = col; g.fillStyle = col; g.lineCap = "round";
  g.lineWidth = 3.2 * u; g.beginPath(); g.moveTo(x, yb); g.quadraticCurveTo(x + lean * h * 0.2, yb - h * 0.6, tx, ty); g.stroke();
  for (let t = 0.06; t < 1; t += 0.06) { const qx = (1 - t) ** 2 * x + 2 * (1 - t) * t * (x + lean * h * 0.2) + t * t * tx, qy = (1 - t) ** 2 * yb + 2 * (1 - t) * t * (yb - h * 0.6) + t * t * ty; g.lineWidth = 0.6 * u; seg(g, qx - 2.2 * u, qy, qx + 2.2 * u, qy - 0.8 * u); }
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.4 + (r() - 0.5) * 0.15, L = h * (0.36 + r() * 0.1), droop = 0.25 + Math.abs(i - 4) * 0.1;
    const ex = tx + Math.cos(a) * L, ey = ty + Math.sin(a) * L * 0.45 + L * droop, mx = tx + Math.cos(a) * L * 0.6, my = ty + Math.sin(a) * L * 0.6 - L * 0.12;
    g.lineWidth = 1.3 * u; g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
    for (let k = 2; k < 14; k++) {
      const t = k / 14, px = (1 - t) ** 2 * tx + 2 * (1 - t) * t * mx + t * t * ex, py = (1 - t) ** 2 * ty + 2 * (1 - t) * t * my + t * t * ey;
      const dx = 2 * (1 - t) * (mx - tx) + 2 * t * (ex - mx), dy = 2 * (1 - t) * (my - ty) + 2 * t * (ey - my), da = Math.atan2(dy, dx), l = L * 0.13 * (1 - t * 0.6);
      g.lineWidth = 0.75 * u; seg(g, px, py, px + Math.cos(da + 0.9) * l, py + Math.sin(da + 0.9) * l + l * 0.3); seg(g, px, py, px + Math.cos(da - 0.9) * l, py + Math.sin(da - 0.9) * l + l * 0.3);
    }
  }
  for (let i = 0; i < 3; i++) disc(g, tx + (i - 1) * 1.6 * u, ty + 1.5 * u, 1.3 * u);
  g.restore();
}
// Sendy carved in white marble: veined, softly shaded, lit pink from one side and teal from the other.
function pE_marbleSendy(g, x, y, s, r, u, keyCol, rimCol) {
  const P = sendyParts({ mood: "happy", arms: [0.62, 0.62] }), sil = pE_silhouette(P);
  const M = { hi: "#fbf9fb", base: "#e9e4ec", mid: "#cfc7d6", lo: "#a69cb2", vein: "rgba(110,98,128,0.5)" };
  // chromatic ghost behind
  for (const [dx, col] of [[-1.8, "rgba(0,235,255,0.55)"], [1.8, "rgba(255,50,190,0.55)"]]) pE_at(g, x + dx * u, y, s, 0, () => { g.fillStyle = col; for (const q of sil) g.fill(q); });
  pE_at(g, x, y, s, 0, () => {
    const lin = (x0, x1, stops) => { const gr = g.createLinearGradient(x0, 0, x1, 0); stops.forEach(([t, c2]) => gr.addColorStop(t, c2)); return gr; };
    // flame and nozzle as carved stone
    g.fillStyle = lin(-0.09, 0.09, [[0, M.hi], [0.5, M.base], [1, M.lo]]); g.fill(P.flame);
    g.fillStyle = alpha(M.hi, 0.9); g.fill(P.flameHi);
    for (let i = P.rings.length - 1; i >= 0; i--) { g.fillStyle = lin(-0.09, 0.09, [[0, M.base], [0.4, M.hi], [1, M.lo]]); g.fill(P.rings[i]); g.strokeStyle = M.lo; g.lineWidth = 0.008; g.stroke(P.rings[i]); }
    for (const f of P.fins) { g.fillStyle = lin(-0.45, 0.45, [[0, M.hi], [1, M.mid]]); g.fill(f); g.strokeStyle = M.lo; g.lineWidth = 0.008; g.stroke(f); }
    for (const a of P.arms) { g.fillStyle = M.base; g.fill(a); g.strokeStyle = M.lo; g.lineWidth = 0.007; g.stroke(a); }
    for (const h of P.hands) { const rg = g.createRadialGradient(h.x - 0.03, h.y - 0.03, 0.005, h.x, h.y, 0.08); rg.addColorStop(0, M.hi); rg.addColorStop(0.6, M.base); rg.addColorStop(1, M.lo); g.fillStyle = rg; g.fill(h.path); }
    // the drop
    g.fillStyle = lin(-0.33, 0.33, [[0, M.hi], [0.4, M.base], [0.8, M.mid], [1, M.lo]]); g.fill(P.body);
    g.save(); g.clip(P.body);
    const rg = g.createRadialGradient(-0.12, -0.2, 0, -0.12, -0.2, 0.3); rg.addColorStop(0, "rgba(255,255,255,0.7)"); rg.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = rg; g.fillRect(-0.5, -0.6, 1, 1.2);
    g.fillStyle = lin(-0.33, 0.33, [[0, alpha(keyCol, 0.3)], [0.4, alpha(keyCol, 0)], [0.75, alpha(rimCol, 0)], [1, alpha(rimCol, 0.45)]]); g.fillRect(-0.5, -0.6, 1, 1.2);
    // veins: soft broad drifts and fine dark threads
    for (let i = 0; i < 12; i++) {
      let vx = -0.4 + r() * 0.3, vy = -0.5 + r() * 1.0, a = -0.5 + r() * 1.0;
      const broad = i < 4;
      g.strokeStyle = broad ? "rgba(150,135,170,0.16)" : i % 2 ? "rgba(130,118,150,0.3)" : "rgba(100,88,120,0.42)"; g.lineWidth = broad ? 0.04 : 0.003 + r() * 0.005; g.beginPath(); g.moveTo(vx, vy);
      for (let k = 0; k < 16; k++) { a += (r() - 0.5) * 0.5; vx += Math.cos(a) * 0.05; vy += Math.sin(a) * 0.05; g.lineTo(vx, vy); if (!broad && r() < 0.12) { const bx = vx, by = vy; g.lineTo(bx + Math.cos(a + 0.8) * 0.06, by + Math.sin(a + 0.8) * 0.06); g.moveTo(bx, by); } }
      g.stroke();
    }
    g.strokeStyle = "rgba(90,80,110,0.25)"; g.lineWidth = 0.05; g.stroke(P.body);
    g.restore();
    g.strokeStyle = M.lo; g.lineWidth = 0.008; g.stroke(P.body);
    // the carved face
    for (const c2 of P.cheeks) { g.fillStyle = "rgba(255,150,200,0.35)"; g.fill(c2); }
    for (const e of P.eyes) { g.fillStyle = M.hi; g.fill(e); g.save(); g.clip(e); g.fillStyle = "rgba(110,95,130,0.35)"; g.beginPath(); g.ellipse(0, -0.12, 0.5, 0.1, 0, 0, TAU); g.fill(); g.restore(); g.strokeStyle = M.lo; g.lineWidth = 0.01; g.stroke(e); }
    for (const p2 of P.pupils) { g.fillStyle = "#7e748e"; g.fill(p2); g.strokeStyle = "#5e546c"; g.lineWidth = 0.008; g.stroke(p2); }
    for (const gl of P.glints) { g.fillStyle = "rgba(255,255,255,0.9)"; g.fill(gl); }
    g.strokeStyle = "#8a7f9a"; g.lineWidth = 0.018; for (const b of P.brows) g.stroke(b);
    const mg = g.createLinearGradient(0, 0.14, 0, 0.3); mg.addColorStop(0, "#4a4058"); mg.addColorStop(1, "#7a6e8a"); g.fillStyle = mg; g.fill(P.mouth);
    g.save(); g.clip(P.mouth); g.fillStyle = "#c7a3bd"; g.fill(P.tongue); g.restore();
    g.strokeStyle = M.lo; g.lineWidth = 0.008; g.stroke(P.mouth);
  });
}
function pE_deckVapor(g, W, H, c, r) {
  const u = W / 120, hz = H * 0.635;
  const pink = mix("#ff9fd8", c.ink2, 0.3), teal = mix("#62f0e0", c.ink, 0.3), lav = mix("#b79cff", c.base, 0.25);
  // sky tinted by the deck colour
  const sk = g.createLinearGradient(0, 0, 0, hz);
  sk.addColorStop(0, mix(mix("#3a1a6a", c.base, 0.45), lav, 0.2)); sk.addColorStop(0.45, mix(lav, c.base, 0.2)); sk.addColorStop(0.8, mix(pink, c.base, 0.12)); sk.addColorStop(1, light(mix(pink, "#ffd0a0", 0.4), 0.2));
  g.fillStyle = sk; g.fillRect(0, 0, W, hz);
  for (let i = 0; i < 70; i++) { g.fillStyle = alpha("#ffffff", 0.3 + r() * 0.5); g.fillRect(r() * W, r() * hz * 0.6, 0.5 * u, 0.5 * u); }
  // the sliced sunset sun
  const sR = W * 0.4, scx = W / 2, scy = hz - sR * 0.55;
  mist(g, scx, scy, sR * 1.6, pink, 0.45);
  g.save(); g.beginPath(); g.arc(scx, scy, sR, 0, TAU); g.clip();
  const sg = g.createLinearGradient(0, scy - sR, 0, scy + sR); sg.addColorStop(0, mix("#fff0a0", teal, 0.15)); sg.addColorStop(0.5, mix("#ff9a6a", pink, 0.4)); sg.addColorStop(1, pink);
  g.fillStyle = sg;
  const s0 = scy - sR * 0.1; g.fillRect(scx - sR, scy - sR, sR * 2, s0 - (scy - sR));
  for (let yy = s0, k = 0; yy < scy + sR; k++) { const bh = Math.max(1 * u, 4.5 * u - k * 0.5 * u); g.fillRect(scx - sR, yy + 0.9 * u + k * 0.25 * u, sR * 2, bh); yy += bh + 0.9 * u + k * 0.5 * u; }
  g.restore();
  // a far wireframe grid rising behind (the sunset grid)
  g.save(); g.strokeStyle = alpha(teal, 0.35); g.lineWidth = 0.4 * u;
  for (let i = 0; i < 7; i++) { const yy = hz - (i + 1) ** 1.6 * 2.4 * u; seg(g, 0, yy, W, yy); }
  g.restore();
  // palms
  const palmCol = mix("#2a0f3a", c.base, 0.3);
  pE_palm(g, W * 0.06, hz + 22 * u, H * 0.3, 0.18, palmCol, u, r);
  pE_palm(g, W * 0.96, hz + 26 * u, H * 0.26, -0.22, palmCol, u, r);
  pE_palm(g, W * 0.18, hz + 6 * u, H * 0.16, -0.1, alpha(palmCol, 0.6), u, r);
  // the floor: a neon grid far off, a glossy checkerboard near
  const vx = W / 2, K = H * 1.04 - hz, yNear = H * 0.73, zSplit = K / (yNear - hz), T = W * 0.24;
  const fg = g.createLinearGradient(0, hz, 0, H); fg.addColorStop(0, mix("#2a0a40", c.base, 0.3)); fg.addColorStop(1, mix("#120420", c.base, 0.3));
  g.fillStyle = fg; g.fillRect(0, hz, W, H - hz);
  g.save(); g.strokeStyle = alpha(pink, 0.9); g.lineWidth = 0.45 * u; g.beginPath();
  for (let i = -24; i <= 24; i++) { g.moveTo(vx, hz); g.lineTo(vx + (i * T) / zSplit, yNear); }
  for (let z = zSplit; z < 60; z *= 1.25) { const yy = hz + K / z; g.moveTo(0, yy); g.lineTo(W, yy); }
  g.stroke(); g.restore();
  const cA = mix("#fdf2fb", c.base, 0.12), cB = mix(mix("#3a1a5a", c.ink2, 0.2), c.base, 0.25);
  for (let k = 0; k < 14; k++) {
    const z0 = 1 + k * 0.55, z1 = z0 + 0.55; if (z0 >= zSplit) break; const ze = Math.min(z1, zSplit);
    const y0 = hz + K / z0, y1 = hz + K / ze;
    for (let i = -10; i < 10; i++) { g.fillStyle = (i + k) % 2 ? cA : cB; path(g, [[vx + (i * T) / z0, y0], [vx + ((i + 1) * T) / z0, y0], [vx + ((i + 1) * T) / ze, y1], [vx + (i * T) / ze, y1]]); g.fill(); }
  }
  const gl = g.createLinearGradient(0, yNear, 0, H); gl.addColorStop(0, alpha(pink, 0.35)); gl.addColorStop(0.5, alpha(teal, 0.12)); gl.addColorStop(1, "rgba(0,0,0,0.25)");
  g.fillStyle = gl; g.fillRect(0, yNear, W, H - yNear);
  // the column plinth
  const sx = W / 2, sy = H * 0.36, s = W * 0.66, cap = sy + s * 0.94, base = H * 0.82, M = (x0, x1) => { const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, "#fbf9fb"); gr.addColorStop(0.35, "#e9e4ec"); gr.addColorStop(0.8, "#bdb3c8"); gr.addColorStop(1, "#9a8fab"); return gr; };
  const cw = W * 0.3;
  g.fillStyle = "rgba(20,0,40,0.3)"; oval(g, sx, base + 1.5 * u, cw * 0.9, 3 * u); g.fill();
  g.fillStyle = M(sx - cw * 0.75, sx + cw * 0.75); g.fillRect(sx - cw * 0.75, base - 6 * u, cw * 1.5, 6 * u);
  rrect(g, sx - cw * 0.62, base - 10 * u, cw * 1.24, 4.2 * u, 2 * u); g.fill(); rrect(g, sx - cw * 0.56, base - 13 * u, cw * 1.12, 3.4 * u, 1.7 * u); g.fill();
  g.fillStyle = M(sx - cw / 2, sx + cw / 2); g.fillRect(sx - cw / 2, cap + 9 * u, cw, base - 13 * u - cap - 9 * u);
  g.strokeStyle = "rgba(110,95,130,0.4)"; g.lineWidth = 0.7 * u; for (let i = 1; i < 7; i++) { const fx = sx - cw / 2 + (cw * i) / 7; seg(g, fx, cap + 10 * u, fx, base - 14 * u); }
  g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = 0.4 * u; for (let i = 1; i < 7; i++) { const fx = sx - cw / 2 + (cw * i) / 7 - 0.8 * u; seg(g, fx, cap + 10 * u, fx, base - 14 * u); }
  // the capital: a slab with spiral volutes
  g.fillStyle = M(sx - cw * 0.85, sx + cw * 0.85); rrect(g, sx - cw * 0.85, cap + 2 * u, cw * 1.7, 4 * u, 1 * u); g.fill(); g.fillRect(sx - cw * 0.62, cap + 6 * u, cw * 1.24, 3 * u);
  for (const sg2 of [-1, 1]) { const vx2 = sx + sg2 * cw * 0.72, vy = cap + 7 * u; g.fillStyle = "#e9e4ec"; disc(g, vx2, vy, 3.6 * u); g.strokeStyle = "#8a7f9a"; g.lineWidth = 0.6 * u; g.beginPath(); for (let t = 0; t < 15; t += 0.3) { const rr = 3.3 * u * (1 - t / 16); g.lineTo(vx2 + Math.cos(t * sg2) * rr, vy + Math.sin(t * sg2) * rr); } g.stroke(); }
  // the socle under the bust
  g.fillStyle = M(sx - cw * 0.55, sx + cw * 0.55); g.fillRect(sx - cw * 0.55, cap - 4 * u, cw * 1.1, 6.2 * u);
  g.strokeStyle = "rgba(110,95,130,0.5)"; g.lineWidth = 0.5 * u; g.strokeRect(sx - cw * 0.55, cap - 4 * u, cw * 1.1, 6.2 * u);
  g.fillStyle = "#5e546c"; g.font = `bold ${2.6 * u}px Georgia, "Times New Roman", serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("S E N D Y", sx, cap - 0.9 * u);
  g.save(); g.beginPath(); g.rect(0, 0, W, cap - 4 * u); g.clip();
  pE_marbleSendy(g, sx, sy, s, r, u, pink, teal);
  g.restore();
  // the send.exe window, high up
  const barA = mix("#1a1a8a", c.ink2, 0.3), barB = mix("#1a1a8a", c.ink, 0.5), face = mix("#c3c0cc", c.base, 0.12);
  pE_win(g, W * 0.1, H * 0.075, W * 0.8, H * 0.12, "send.exe", u, barA, barB, face, (x0, y0, w0, h0) => {
    const cg = g.createLinearGradient(0, y0, 0, y0 + h0); cg.addColorStop(0, mix("#0c0620", c.base, 0.3)); cg.addColorStop(1, mix("#3a1060", pink, 0.25)); g.fillStyle = cg; g.fillRect(x0, y0, w0, h0);
    pE_chroma(g, "SENDY", x0 + w0 / 2, y0 + h0 * 0.38, h0 * 0.36, "#ffffff", u, FONT, w0 * 0.19);
    g.fillStyle = "#ffffff"; g.fillRect(x0 + w0 * 0.1, y0 + h0 * 0.7, w0 * 0.8, h0 * 0.14);
    g.fillStyle = "#1a1a24"; g.fillRect(x0 + w0 * 0.1 + 0.5 * u, y0 + h0 * 0.7 + 0.5 * u, w0 * 0.8 - u, h0 * 0.14 - u);
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? teal : pink; g.fillRect(x0 + w0 * 0.1 + 1 * u + i * w0 * 0.047, y0 + h0 * 0.7 + 1 * u, w0 * 0.04, h0 * 0.14 - 2 * u); }
  });
  // a dialog box low down
  pE_win(g, W * 0.38, H * 0.845, W * 0.5, H * 0.075, "dialog", u, barA, barB, face, (x0, y0, w0, h0) => {
    g.fillStyle = face; g.fillRect(x0, y0, w0, h0);
    coin(g, x0 + 6 * u, y0 + h0 * 0.42, 4 * u, u);
    g.fillStyle = "#1a1a24"; g.font = `bold ${3.4 * u}px "Courier New", monospace`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText("SEND IT?", x0 + 12 * u, y0 + h0 * 0.3);
    g.fillStyle = face; g.fillRect(x0 + w0 * 0.55, y0 + h0 * 0.55, w0 * 0.36, h0 * 0.36); g.strokeStyle = "#1a1a24"; g.lineWidth = 0.5 * u; g.strokeRect(x0 + w0 * 0.55, y0 + h0 * 0.55, w0 * 0.36, h0 * 0.36);
    g.fillStyle = "#1a1a24"; g.textAlign = "center"; g.fillText("OK", x0 + w0 * 0.73, y0 + h0 * 0.74);
  });
  // floating wireframe shapes: a teal pyramid and a pink globe, chroma-split
  for (const [dx, col] of [[-0.8, "rgba(0,240,255,0.6)"], [0.8, "rgba(255,40,190,0.6)"], [0, "#ffffff"]]) {
    g.save(); g.strokeStyle = col; g.lineWidth = 0.5 * u; g.translate(dx * u, 0);
    const px0 = W * 0.17, py0 = H * 0.27, R = 9 * u;
    path(g, [[px0, py0 - R], [px0 - R * 0.9, py0 + R * 0.6], [px0 + R * 0.9, py0 + R * 0.6]]); g.stroke(); seg(g, px0, py0 - R, px0 + R * 0.25, py0 + R * 0.25); seg(g, px0 + R * 0.25, py0 + R * 0.25, px0 - R * 0.9, py0 + R * 0.6); seg(g, px0 + R * 0.25, py0 + R * 0.25, px0 + R * 0.9, py0 + R * 0.6);
    const gx = W * 0.84, gy = H * 0.29, G = 8 * u;
    ring(g, gx, gy, G); for (const k of [0.35, 0.7]) { oval(g, gx, gy, G * k, G); g.stroke(); oval(g, gx, gy, G, G * k); g.stroke(); }
    g.restore();
  }
  // a pastel holo coin and sparkles
  sparkles(g, [[W * 0.18, H * 0.3, 3], [W * 0.84, H * 0.26, 2.4], [W * 0.8, H * 0.5, 2], [W * 0.2, H * 0.56, 1.8], [W * 0.22, H * 0.9, 2.2]], "#ffffff", u);
  // glitch bands and scanlines
  for (let i = 0; i < 6; i++) { const yy = r() * H, hh = (0.6 + r() * 2.2) * u; g.fillStyle = alpha(i % 2 ? teal : pink, 0.3); g.fillRect(0, yy, W, hh); g.fillStyle = alpha("#ffffff", 0.35); g.fillRect(r() * W * 0.5, yy, W * (0.2 + r() * 0.4), 0.35 * u); }
  for (let i = 0; i < 10; i++) { g.fillStyle = alpha(r() < 0.5 ? "#00f0ff" : "#ff30c0", 0.4); g.fillRect(r() * W, r() * H, (2 + r() * 8) * u, (0.4 + r() * 1.2) * u); }
  g.fillStyle = "rgba(20,0,40,0.12)"; for (let yy = 0; yy < H; yy += 1.4 * u) g.fillRect(0, yy, W, 0.5 * u);
}

// ---------------------------------------------------------------- Manga Panel (black and white) -------------------------
// Screentone: a 45-degree dot lattice over a box, each dot's radius from rad(x, y) (0 skips it), filled in one path.
function pE_tone(g, x0, y0, x1, y1, step, rad, col = INK) {
  const T = g.getTransform(), sc = Math.hypot(T.a, T.b) || 1, small = 1.2 / sc;
  g.beginPath();
  for (let j = 0, y = y0; y <= y1; j++, y += step * 0.5) for (let x = x0 + (j % 2) * step * 0.5; x <= x1; x += step) {
    const rr = rad(x, y); if (rr <= step * 0.08) continue;
    if (rr < small) { const k = rr * 0.89; g.rect(x - k, y - k, 2 * k, 2 * k); } else { g.moveTo(x + rr, y); g.arc(x, y, rr, 0, TAU); }
  }
  g.fillStyle = col; g.fill();
}
// Focus lines: black wedges pointing in at (cx, cy) from beyond R1, stopping short of an empty middle.
function pE_focus(g, cx, cy, R0, R1, n, r, u, col = INK) {
  g.fillStyle = col; g.beginPath();
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + r() * 0.05, w = (0.004 + r() * 0.012), Ri = R0 * (0.85 + r() * 0.6); g.moveTo(cx + Math.cos(a - w) * R1, cy + Math.sin(a - w) * R1); g.lineTo(cx + Math.cos(a) * Ri, cy + Math.sin(a) * Ri); g.lineTo(cx + Math.cos(a + w) * R1, cy + Math.sin(a + w) * R1); g.closePath(); }
  g.fill();
}
// Speed lines running along angle a across a box (thin tapered strokes).
function pE_speed(g, x0, y0, w, h, a, n, r, u) {
  g.save(); g.translate(x0 + w / 2, y0 + h / 2); g.rotate(a); g.fillStyle = INK;
  const D = Math.hypot(w, h) / 2;
  for (let i = 0; i < n; i++) { const y = (r() - 0.5) * 2 * D, L = D * (0.4 + r() * 1.2), x = (r() - 0.5) * 2 * D, t = (0.15 + r() * 0.45) * u; g.beginPath(); g.moveTo(x - L / 2, y); g.lineTo(x + L / 2, y - t); g.lineTo(x + L / 2, y + t); g.closePath(); g.fill(); }
  g.restore();
}
// Manga sound effects: big angular letters, each tilted and growing, white-rimmed and black-lined.
function pE_sfx(g, text, x, y, px, rot, fill, u, grow = 0.12) {
  g.save(); g.translate(x, y); g.rotate(rot); g.lineJoin = "miter"; g.miterLimit = 3; g.textAlign = "center"; g.textBaseline = "middle";
  const n = text.length, sizes = [...text].map((_, i) => px * (1 + (i - (n - 1) / 2) * grow));
  g.font = `900 ${px}px ${FONT}`;
  const ws = [...text].map((ch, i) => g.measureText(ch).width * (sizes[i] / px) * 0.86);
  const tw = ws.reduce((a, b) => a + b, 0);
  const pos = []; let cx = -tw / 2; for (let i = 0; i < n; i++) { pos.push(cx + ws[i] / 2); cx += ws[i]; }
  for (const pass of [0, 1, 2]) for (let i = 0; i < n; i++) {
    g.save(); g.translate(pos[i], (i % 2 ? 1 : -1) * px * 0.05); g.rotate((i % 2 ? 1 : -1) * 0.08); g.transform(1, 0, -0.2, 1, 0, 0);
    g.font = `900 ${sizes[i]}px ${FONT}`;
    if (pass === 0) { g.strokeStyle = "#ffffff"; g.lineWidth = sizes[i] * 0.34; g.strokeText(text[i], 0, 0); }
    else if (pass === 1) { g.strokeStyle = INK; g.lineWidth = sizes[i] * 0.16; g.strokeText(text[i], 0, 0); }
    else { g.fillStyle = fill; g.fillText(text[i], 0, 0); }
    g.restore();
  }
  g.restore();
}
// Sendy inked for manga: white under-fill, screentone shading, black mouth, hatched blush, the line pass, sparkly eyes.
function pE_mangaSendy(g, x, y, s, o, r, u, accent) {
  const P = sendyParts(o), lean = o.lean || 0;
  pE_at(g, x, y, s, lean, () => {
    g.fillStyle = "#ffffff"; for (const q of pE_silhouette(P)) g.fill(q);
    // flame in the one accent colour, white core
    g.fillStyle = accent; g.fill(P.flame); g.fillStyle = "rgba(255,255,255,0.75)"; g.fill(P.flameHi);
    // tone on the shadow side of the drop and on the fins
    const dot = 0.022;
    g.save(); g.clip(P.body);
    pE_tone(g, -0.35, -0.55, 0.36, 0.55, dot, (px, py) => { const e = px * 0.95 + py * 0.45 - 0.08; if (e < 0) return 0; if (py > -0.2 && py < 0.32 && px < 0.27) return 0; return Math.min(0.0105, 0.003 + e * 0.04); });
    g.restore();
    for (const f of P.fins) { g.save(); g.clip(f); pE_tone(g, -0.5, 0.1, 0.5, 0.6, dot * 0.9, () => 0.006); g.restore(); }
    g.fillStyle = INK; g.fill(P.mouth);
    g.save(); g.clip(P.tongue); g.fillStyle = "#ffffff"; g.fill(P.tongue); pE_tone(g, -0.2, 0.1, 0.2, 0.35, 0.016, () => 0.0055); g.restore();
    g.strokeStyle = INK; g.lineWidth = 0.008; g.lineCap = "round";
    for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) seg(g, sg * 0.24 + (k - 1) * 0.022 - 0.008, 0.07, sg * 0.24 + (k - 1) * 0.022 + 0.012, 0.1);
  });
  sendy(g, x, y, s, { ...o, style: "line", line: INK, lw: Math.max(1, s * 0.016) });
  pE_at(g, x, y, s, lean, () => { g.fillStyle = "#ffffff"; for (const gl of P.glints) g.fill(gl); });
}
function pE_deckManga(g, W, H, c, r) {
  const u = W / 120, paper = mix("#fbfaf4", c.base, 0.05), accent = isLight(c.ink) ? dark(c.ink, 0.15) : c.ink;
  g.fillStyle = c.base; g.fillRect(0, 0, W, H);
  // the inset page edge every panel is cut to
  const m = 3.5 * u, edge = new Path2D(); edge.roundRect ? edge.roundRect(m, m, W - 2 * m, H - 2 * m, (W - 2 * m) / 2) : edge.rect(m, m, W - 2 * m, H - 2 * m);
  const gut = 2.2 * u;
  const panel = (pts, fn) => {
    const pp = new Path2D(); pts.forEach(([px, py], i) => (i ? pp.lineTo(px, py) : pp.moveTo(px, py))); pp.closePath();
    g.save(); g.clip(edge); g.clip(pp); g.fillStyle = paper; g.fillRect(0, 0, W, H); fn(); g.restore();
    g.save(); g.strokeStyle = INK; g.lineWidth = 2.6 * u; g.lineJoin = "miter";
    g.save(); g.clip(edge); g.stroke(pp); g.restore(); g.save(); g.clip(pp); g.stroke(edge); g.restore(); g.restore();
  };
  const L = 0, R = W;
  const y1a = H * 0.255, y1b = H * 0.225, y2a = H * 0.385, y2b = H * 0.365, y3a = H * 0.775, y3b = H * 0.8;
  // panel 1: Send Town, Sendy rolling up to the ramp
  panel([[L, 0], [R, 0], [R, y1b - gut / 2], [L, y1a - gut / 2]], () => {
    pE_tone(g, 0, 0, W, H * 0.25, 3 * u, (px, py) => Math.max(0, 1.2 * u * (1 - py / (H * 0.17))));
    // skyline in line art with hatched shade
    const by = H * 0.215;
    let bx = -2 * u; let k = 0;
    while (bx < W) { const bw = (10 + r() * 12) * u, bh = (18 + r() * 26) * u; g.fillStyle = "#ffffff"; g.fillRect(bx, by - bh, bw, bh); g.strokeStyle = INK; g.lineWidth = 0.6 * u; g.strokeRect(bx, by - bh, bw, bh);
      g.lineWidth = 0.35 * u; for (let yy = by - bh + 2 * u; yy < by; yy += 1.2 * u) seg(g, bx + bw * 0.7, yy, bx + bw, yy - 0.6 * u);
      g.fillStyle = INK; for (let wy = by - bh + 3 * u; wy < by - 3 * u; wy += 4 * u) for (let wx = bx + 2 * u; wx < bx + bw * 0.62; wx += 3.4 * u) g.fillRect(wx, wy, 1.6 * u, 2 * u);
      bx += bw + 1 * u; k++; }
    g.fillStyle = "#ffffff"; g.fillRect(0, by, W, H * 0.05); g.strokeStyle = INK; g.lineWidth = 0.7 * u; seg(g, 0, by, W, by);
    pE_speed(g, 0, H * 0.13, W * 0.55, H * 0.1, 0, 26, r, u);
    pE_mangaSendy(g, W * 0.5, H * 0.17, W * 0.24, { mood: "happy", arms: [1.2, 1.2], lean: 0.12 }, r, u, accent);
    g.save(); g.translate(W * 0.53, H * 0.2); g.rotate(0.12); g.fillStyle = "#ffffff"; g.strokeStyle = INK; g.lineWidth = 0.7 * u; rrect(g, -12 * u, -1.6 * u, 24 * u, 3.2 * u, 1.6 * u); g.fill(); g.stroke(); for (const sx of [-7, 7]) { g.beginPath(); g.arc(sx * u, 2.8 * u, 1.6 * u, 0, TAU); g.fill(); g.stroke(); } g.restore();
    bubble(g, W * 0.3, H * 0.085, W * 0.36, W * 0.17, W * 0.4, H * 0.13, "LET'S GO!", W * 0.06, u);
  });
  // panel 2a: close-up on his determined eyes; 2b: a Sendling gasps
  const sp = W * 0.64;
  panel([[L, y1a + gut / 2], [sp + 4 * u, y1a + gut / 2 - (y1a - y1b) * 0.64], [sp - 4 * u, y2a + gut / 2 - (y2a - y2b) * 0.6 - gut], [L, y2a - gut / 2]], () => {
    const ey = (y1a + y2a) / 2 + 1 * u, ex = W * 0.32, es = W * 1.05;
    g.fillStyle = "#ffffff"; g.fillRect(0, y1b, W, y2a - y1b);
    pE_speed(g, 0, y1b, W * 0.7, y2a - y1b, 0, 40, r, u);
    pE_at(g, ex, ey + es * 0.05, es, 0, () => {
      const P = sendyParts({ mood: "grin" });
      g.fillStyle = "#ffffff"; g.fill(P.body);
      g.save(); g.clip(P.body); pE_tone(g, -0.4, -0.5, 0.4, 0.4, 0.02, (px, py) => (Math.abs(px) > 0.2 ? Math.min(0.007, (Math.abs(px) - 0.2) * 0.06) : 0)); g.restore();
      g.strokeStyle = INK; g.lineWidth = 0.012; g.stroke(P.body);
      for (const e of P.eyes) { g.fillStyle = "#ffffff"; g.fill(e); g.lineWidth = 0.012; g.stroke(e); }
      for (const p2 of P.pupils) { g.fillStyle = INK; g.fill(p2); }
      g.save(); for (const e of P.eyes) { g.save(); g.clip(e); pE_tone(g, -0.3, -0.2, 0.3, -0.05, 0.016, (px, py) => 0.005 * (1 - (py + 0.2) / 0.15)); g.restore(); } g.restore();
      g.fillStyle = "#ffffff"; for (const gl of P.glints) g.fill(gl);
      // determined brows: heavy and slanting in
      g.strokeStyle = INK; g.lineCap = "round"; g.lineWidth = 0.03; for (const sg of [-1, 1]) seg(g, sg * 0.24, -0.205, sg * 0.07, -0.16);
      g.lineWidth = 0.008; for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) seg(g, sg * (0.25 + k * 0.012), 0.02 + k * 0.01, sg * (0.27 + k * 0.012), 0.05 + k * 0.01);
    });
    g.fillStyle = INK; for (const [dx, dy] of [[0.58, -0.02], [0.05, 0.03]]) { const x0 = W * dx, y0 = (y1a + y2a) / 2 + H * dy; poly(g, [[x0, y0 - 3 * u], [x0 + 1.6 * u, y0 + 1 * u], [x0, y0 + 2.4 * u], [x0 - 1.6 * u, y0 + 1 * u]]); }
  });
  panel([[sp + 4 * u + gut, y1a + gut / 2 - (y1a - y1b) * 0.64], [R, y1b + gut / 2], [R, y2b - gut / 2], [sp - 4 * u + gut, y2a + gut / 2 - (y2a - y2b) * 0.6 - gut]], () => {
    const cx = W * 0.82, cy = (y1b + y2b) / 2 + 2 * u;
    pE_focus(g, cx, cy, 9 * u, 40 * u, 70, r, u);
    sendling(g, cx, cy + 2 * u, 14 * u, "#e8e8e8", { mood: "shock" });
    say(g, "!?", cx + 7 * u, cy - 9 * u, 7 * u, INK);
  });
  // panel 3: the big landing
  panel([[L, y2a + gut / 2], [R, y2b + gut / 2], [R, y3b - gut / 2], [L, y3a - gut / 2]], () => {
    const cx = W * 0.52, cy = H * 0.565;
    pE_tone(g, 0, y2b, W, y3b, 3.6 * u, (px, py) => { const d = Math.hypot(px - cx, (py - cy) * 0.6) / W; return Math.max(0, Math.min(1.45 * u, (d - 0.25) * 3.4 * u)); });
    pE_focus(g, cx, cy, W * 0.42, H * 0.5, 190, r, u);
    // motion arcs of the board's flip
    g.save(); g.strokeStyle = INK; g.lineCap = "round";
    for (let k = 0; k < 7; k++) { g.lineWidth = (0.4 + k * 0.12) * u; g.beginPath(); g.arc(cx + W * 0.05, cy + W * 0.5, W * (0.32 + k * 0.025), Math.PI * 1.05, Math.PI * 1.45); g.stroke(); }
    g.restore();
    const s = W * 0.62;
    // the board under him, mid-flip
    g.save(); g.translate(cx + s * 0.05, cy + s * 0.8); g.rotate(-0.28);
    g.fillStyle = "#ffffff"; g.strokeStyle = INK; g.lineWidth = 1.1 * u; rrect(g, -s * 0.5, -s * 0.07, s, s * 0.14, s * 0.07); g.fill(); g.stroke();
    g.save(); rrect(g, -s * 0.5, -s * 0.07, s, s * 0.14, s * 0.07); g.clip(); pE_tone(g, -s * 0.5, -s * 0.07, s * 0.5, s * 0.07, 1.6 * u, () => 0.5 * u); g.restore();
    for (const sx of [-0.32, 0.32]) { g.fillStyle = "#ffffff"; g.fillRect(sx * s - 1.5 * u, s * 0.07, 3 * u, 2.5 * u); g.strokeRect(sx * s - 1.5 * u, s * 0.07, 3 * u, 2.5 * u); for (const sz of [-1, 1]) { g.beginPath(); g.arc(sx * s + sz * 3.5 * u, s * 0.07 + 4 * u, 2.6 * u, 0, TAU); g.fill(); g.stroke(); } }
    g.restore();
    pE_mangaSendy(g, cx, cy, s, { mood: "grin", arms: [2.4, 1.0], lean: -0.15 }, r, u, accent);
    // sweat drop and impact marks
    g.strokeStyle = INK; g.lineWidth = 0.9 * u; g.lineCap = "round";
    for (const [a, l] of [[-2.4, 9], [-2.1, 6], [-0.6, 8], [-0.95, 5]]) seg(g, cx + Math.cos(a) * s * 0.55, cy - s * 0.1 + Math.sin(a) * s * 0.55, cx + Math.cos(a) * (s * 0.55 + l * u), cy - s * 0.1 + Math.sin(a) * (s * 0.55 + l * u));
    pE_sfx(g, "WHOOSH", W * 0.36, y2a + H * 0.06, W * 0.14, -0.22, INK, u, 0.1);
  });
  // panel 4: touchdown, SEND!
  panel([[L, y3a + gut / 2], [R, y3b + gut / 2], [R, H], [L, H]], () => {
    const cx = W * 0.5, cy = H * 0.885;
    pE_tone(g, 0, y3a, W, H, 3.1 * u, (px, py) => Math.max(0, 1.1 * u * ((py - y3a) / (H - y3a))));
    pE_focus(g, cx, cy, W * 0.28, W * 0.9, 120, r, u);
    path(g, starPts(cx, cy, W * 0.36, W * 0.22, 16, 0.1)); g.fillStyle = "#ffffff"; g.fill(); g.strokeStyle = INK; g.lineWidth = 0.8 * u; g.stroke();
    for (const sg of [-1, 1]) sendling(g, cx + sg * W * 0.33, cy + W * 0.12, 13 * u, "#efefef", { mood: "happy" });
    pE_sfx(g, "SEND!", cx, cy - 1 * u, W * 0.17, -0.1, accent, u, 0.14);
  });
  // paper grain over the page
  g.fillStyle = "rgba(0,0,0,0.05)"; for (let i = 0; i < 300; i++) g.fillRect(r() * W, r() * H, 0.4 * u, 0.4 * u);
}

const PART_E = [
  { id: "tattoo", name: "Flash", draw(g, W, H, c, r) { pE_deckTattoo(g, W, H, c, r); } },
  { id: "pixel", name: "16-Bit Send", draw(g, W, H, c, r) { pE_deckPixel(g, W, H, c, r); } },
  { id: "synthwave", name: "Neon Grid", draw(g, W, H, c, r) { pE_deckSynth(g, W, H, c, r); } },
  { id: "graffiti", name: "Wildstyle", draw(g, W, H, c, r) { pE_deckGraffiti(g, W, H, c, r); } },
  { id: "vaporwave", name: "Aesthetic", draw(g, W, H, c, r) { pE_deckVapor(g, W, H, c, r); } },
  { id: "manga", name: "Manga Panel", draw(g, W, H, c, r) { pE_deckManga(g, W, H, c, r); } },
];

export const GRAPHICS = [
  ...PART_A, ...PART_B, ...PART_C, ...PART_D, ...PART_E,
  { id: "plain", name: "Blank Deck", draw() {} },
];

export const GRAPHIC_IDS = GRAPHICS.map((x) => x.id);
const byId = new Map(GRAPHICS.map((x) => [x.id, x]));

/** A look made safe: a known graphic and six #rrggbb colours (anything else falls back to the default's). */
export function normLook(o) {
  const L = { ...DEFAULT_LOOK };
  if (o && typeof o === "object") {
    if (byId.has(o.graphic)) L.graphic = o.graphic;
    for (const k of LOOK_KEYS) if (typeof o[k] === "string" && HEX.test(o[k])) L[k] = o[k].toLowerCase();
  }
  return L;
}
/** True for a look the server would take as is. */
export const lookOk = (o) => Boolean(o) && byId.has(o.graphic) && LOOK_KEYS.every((k) => typeof o[k] === "string" && HEX.test(o[k]));

/** Draws the deck's underside: the base colour, the graphic, a little wear at the nose and tail. */
export function drawDeck(g, W, H, look) {
  const L = normLook(look);
  g.save();
  g.fillStyle = L.base;
  g.fillRect(0, 0, W, H);
  const gr = byId.get(L.graphic);
  gr.draw(g, W, H, { base: L.base, ink: L.ink, ink2: L.ink2 }, seeded(hash(L.graphic)));
  // the wood's ply showing where the nose and tail scrape
  g.globalAlpha = 0.25;
  g.fillStyle = "#d9b27a";
  const ply = Math.max(2, Math.round(W * 0.04));
  g.fillRect(0, 0, W, ply);
  g.fillRect(0, H - ply, W, ply);
  g.restore();
}

const KEY = "send.skate.board";
export function loadLook() {
  try {
    return normLook(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return { ...DEFAULT_LOOK };
  }
}
export function saveLook(look) {
  const L = normLook(look);
  try {
    localStorage.setItem(KEY, JSON.stringify(L));
  } catch {}
  return L;
}
/** A random look: a graphic and colours from the swatches (the picker's 🎲). */
export function randomLook(rand = Math.random) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  return normLook({ graphic: pick(GRAPHIC_IDS), base: pick(SWATCHES), ink: pick(SWATCHES), ink2: pick(SWATCHES), grip: pick(["#141414", "#1f1238", "#2b2b2b", "#9ee81f"]), wheels: pick(SWATCHES), trucks: pick(["#b9bec7", "#6b6f78", "#ffb340", "#141414"]) });
}
