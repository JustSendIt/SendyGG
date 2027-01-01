// The New Year fireworks, 2027 (the owner, 2026-12-31: "an elaborate fire work show that can be played easily in the
// Sendy Universe anytime during the first month of 2027 … 10 minutes long … detailed and fun and lights up the skies
// all around"): the show's score. Pure: from a start time everybody has the same show, so a world watches it together
// and whoever joins late is where the others are. sky.js draws it, sound.js plays it, index.js starts it.
//
//   buildScore({ x, z })     every shell, fountain, waterfall and racing rocket, in the order they leave the ground
//   ACTS, actAt(t)           its parts, with their names and music
//   SWARM, swarmAt(t)        what the lights in the sky show: the clock, 10…1, words, shapes
//   nightAt(t)               how dark the show makes the sky (0 the real hour, 1 night)
//   MIDNIGHTS, midnightNear  the shows that start by themselves on New Year's Eve, one for each US time zone

import { JANUARY_ENDS, NEW_YEAR } from "../../engine/holidays.js";

/** The whole show, and the second of it that is midnight: it starts a minute before the year does. */
export const SECS = 600, MIDNIGHT = 60;
/** When it can be played: from the second Sendmas ends until January 2027 does (engine/holidays.js). */
export const WINDOW = { from: NEW_YEAR, to: JANUARY_ENDS };
export const openAt = (ms) => ms >= WINDOW.from && ms < WINDOW.to;

/** Midnights with a show of their own, by the clock of each: it begins MIDNIGHT seconds before. */
export const MIDNIGHTS = [
  ["Eastern", Date.UTC(2027, 0, 1, 5)],
  ["Central", Date.UTC(2027, 0, 1, 6)],
  ["Mountain", Date.UTC(2027, 0, 1, 7)],
  ["Pacific", Date.UTC(2027, 0, 1, 8)],
  ["Alaska", Date.UTC(2027, 0, 1, 9)],
  ["Hawaii", Date.UTC(2027, 0, 1, 10)],
].map(([zone, at]) => ({ zone, at, start: at - MIDNIGHT * 1000 }));
/** The self-starting show that is on at `ms`, or null. */
export const midnightNear = (ms) => MIDNIGHTS.find((m) => ms >= m.start && ms < m.start + SECS * 1000) ?? null;
/** The next one still to come, or null. */
export const nextMidnight = (ms) => MIDNIGHTS.find((m) => m.start > ms) ?? null;

/** Its parts. music: [a theme of engine/audio/themes.js, how full (0…2)]. */
export const ACTS = [
  { at: 0, id: "countdown", name: "The countdown", music: ["night", 0.6] },
  { at: 34, id: "ready", name: "Get ready", music: ["night", 1.4] },
  { at: 60, id: "midnight", name: "Happy New Year!", music: ["victory", 2] },
  { at: 110, id: "colors", name: "All the colors", music: ["title", 1.6] },
  { at: 170, id: "shapes", name: "Pictures in the sky", music: ["shop", 1.5] },
  { at: 235, id: "rain", name: "Golden rain", music: ["valley", 1.1] },
  { at: 300, id: "space", name: "Planets and rockets", music: ["forge", 1.7] },
  { at: 360, id: "thunder", name: "Thunder and crackle", music: ["battle", 1.8] },
  { at: 420, id: "auld", name: "Auld Lang Syne", music: ["auld", 1] },
  { at: 460, id: "auld2", name: "Auld Lang Syne", music: ["auld", 1.8] },
  { at: 500, id: "finale", name: "The grand finale", music: ["victory", 2] },
  { at: 585, id: "sunrise", name: "A new year begins", music: null },
];
export function actAt(t) {
  let a = ACTS[0];
  for (const b of ACTS) if (b.at <= t) a = b;
  return a;
}

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (a, b, x) => ((x = clamp((x - a) / (b - a))), x * x * (3 - 2 * x));
/** The sky goes dark as the clock lights up, and comes back to its real hour as the last sparks fall. */
export const nightAt = (t) => (t < 0 ? 0 : ease(1, 22, t) * (1 - ease(587, 611, t)));

/** What the lights in the sky draw, from … to (s): a word, a number or a picture's name (sky.js draws each). */
export const SWARM = [
  [6, 49.6, "clock"],
  ...Array.from({ length: 10 }, (_, i) => [50 + i, 51 + i, String(10 - i)]),
  [60, 75, "2027"],
  [75, 94, "HAPPY|NEW YEAR"],
  [176, 188, "smile"],
  [188, 200, "rocket"],
  [200, 212, "heart"],
  [212, 226, "diamond"],
  [262, 284, "SEND IT!"],
  [306, 322, "planet"],
  [322, 340, "rocket"],
  [424, 440, "heart"],
  [440, 458, "FRENS"],
  [462, 496, "2027"],
  [540, 556, "star"],
  [556, 572, "2027"],
  [572, 592, "HAPPY|NEW YEAR"],
];
export const PICTURES = [...new Set(SWARM.map((s) => s[2]))];
export function swarmAt(t) {
  for (let i = 0; i < SWARM.length; i++) if (t >= SWARM[i][0] && t < SWARM[i][1]) return { i, from: SWARM[i][0], to: SWARM[i][1], what: SWARM[i][2] };
  return null;
}

// ---------------------------------------------------------------------------------------------------- the shells
/** How a shell's stars fly (sky.js's shader has one path for each). */
export const KIND = { ball: 0, ring: 1, palm: 2, shape: 3, saturn: 4, spiral: 5, cross: 6, fall: 7, fountain: 8, flyer: 9 };
/** What its stars do besides: crackle at the end, twinkle, a second color in its heart, gold dust off their tails. */
export const DOES = { crackle: 1, strobe: 2, core: 4, dust: 8 };
/** drag and fall (m/s²) shape the flight, life (s), tail (s of flight it shows), wide (m), n stars, loud 0…1. */
export const SHELLS = {
  peony: { kind: KIND.ball, drag: 2.2, fall: 5, life: 2.7, tail: 0.13, wide: 0.95, n: 140, does: 0, loud: 0.8 },
  core: { kind: KIND.ball, drag: 2.1, fall: 5, life: 2.9, tail: 0.15, wide: 0.95, n: 144, does: DOES.core, loud: 0.85 },
  chrys: { kind: KIND.ball, drag: 1.55, fall: 4.5, life: 3.5, tail: 0.62, wide: 0.8, n: 132, does: 0, loud: 0.9 },
  kamuro: { kind: KIND.ball, drag: 1.3, fall: 7, life: 5, tail: 1.05, wide: 0.72, n: 144, does: DOES.dust, loud: 1 },
  willow: { kind: KIND.ball, drag: 1.05, fall: 9.5, life: 6.4, tail: 1.7, wide: 0.62, n: 112, does: DOES.dust, loud: 0.9 },
  crackle: { kind: KIND.ball, drag: 1.9, fall: 5, life: 3.2, tail: 0.3, wide: 0.7, n: 110, does: DOES.crackle, loud: 0.85 },
  strobe: { kind: KIND.ball, drag: 2.1, fall: 3.2, life: 4.2, tail: 0.06, wide: 1.05, n: 104, does: DOES.strobe, loud: 0.7 },
  ring: { kind: KIND.ring, drag: 2, fall: 3, life: 2.7, tail: 0.2, wide: 1.05, n: 72, does: 0, loud: 0.6 },
  palm: { kind: KIND.palm, drag: 1.15, fall: 8.5, life: 3.7, tail: 1.05, wide: 1.35, n: 108, does: DOES.dust, loud: 0.9 },
  shape: { kind: KIND.shape, drag: 2.6, fall: 1.3, life: 4.1, tail: 0.05, wide: 1.7, n: 144, does: 0, loud: 0.55 },
  saturn: { kind: KIND.saturn, drag: 2.1, fall: 2.6, life: 3.7, tail: 0.18, wide: 0.95, n: 144, does: 0, loud: 0.8 },
  spiral: { kind: KIND.spiral, drag: 1.7, fall: 1.8, life: 4.4, tail: 0.24, wide: 0.95, n: 144, does: 0, loud: 0.6 },
  cross: { kind: KIND.cross, drag: 1.6, fall: 5, life: 3.1, tail: 0.36, wide: 0.9, n: 112, does: 0, loud: 0.7 },
  salute: { kind: KIND.ball, drag: 3.4, fall: 4, life: 0.75, tail: 0.1, wide: 1.1, n: 52, does: DOES.strobe, loud: 1 },
  mine: { kind: KIND.palm, drag: 1.4, fall: 11, life: 2.2, tail: 0.6, wide: 0.9, n: 72, does: 0, loud: 0.45 },
  fall: { kind: KIND.fall, drag: 0.6, fall: 10, life: 30, tail: 0.5, wide: 0.5, n: 144, does: 0, loud: 0 },
  fountain: { kind: KIND.fountain, drag: 0.5, fall: 13, life: 40, tail: 0.22, wide: 0.38, n: 90, does: 0, loud: 0 },
  flyer: { kind: KIND.flyer, drag: 1, fall: 2, life: 15, tail: 0.2, wide: 1.5, n: 144, does: DOES.dust, loud: 0.5 },
};
/** What a shape shell draws (sky.js has their outlines). */
export const SHAPES = ["heart", "star", "diamond", "rocket", "smile", "crown", "flake"];

const G = [1, 0.7, 0.2], A = [1, 0.46, 0.1], LIME = [0.72, 1, 0.04], GREEN = [0.12, 1, 0.34], W = [1, 0.96, 0.86], RED = [1, 0.17, 0.12], BLUE = [0.2, 0.46, 1], CYAN = [0.12, 0.9, 1], VIOLET = [0.56, 0.3, 1], PINK = [1, 0.3, 0.66];
export const COLORS = { G, A, LIME, GREEN, W, RED, BLUE, CYAN, VIOLET, PINK };

/** A small, fast source of chance that is the same everywhere (mulberry32). */
export function chance(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The rings the shells go up from, m from the land's middle: over the districts, over its shore, on the mountains. */
export const RINGS = { in: 165, out: 385, far: 880 };
const RAD = Math.PI / 180;

/**
 * The whole show. o.x, o.z: the land's middle; o.top: the height of the deck there (the waterfall runs off its edge),
 * o.deckR its radius. Each event: { at (s, when it bursts), rise (s on its way up), shell, x, y, z, from: [x, y, z],
 * size (m it opens to), c1, c2, pri (0 always, 1 usually, 2 only where the machine has room), look (an angle: it goes
 * up that far to the side of where you're looking, near you, instead of from its place), shape, seed }.
 */
export function buildScore({ x: cx = 0, z: cz = 0, top = 145, deckR = 40 } = {}) {
  const R = chance(20270101), out = [];
  const pick = (l) => l[Math.floor(R() * l.length)], among = (a, b) => a + (b - a) * R();
  const put = (at, shell, o) => {
    const S = SHELLS[shell];
    const az = (o.az ?? R() * 360) * RAD, r = o.r ?? RINGS.in;
    const x = o.x ?? cx + Math.sin(az) * r, z = o.z ?? cz - Math.cos(az) * r, y = o.y ?? among(195, 275);
    const up = S.kind === KIND.fall || S.kind === KIND.flyer ? 0 : S.kind === KIND.fountain ? 0 : o.rise ?? among(1.5, 2);
    out.push({ at, rise: up, shell, x, y, z, from: [x + among(-14, 14), o.ground ?? 1, z + among(-14, 14)], size: (o.size ?? 48) * (S.kind < KIND.fall && S.kind !== KIND.shape ? 1.2 : 1), c1: o.c1 ?? G, c2: o.c2 ?? o.c1 ?? G, pri: o.pri ?? 1, look: o.look ?? null, far: o.far ?? among(190, 290), shape: o.shape ?? null, life: o.life ?? S.life, seed: R(), quiet: o.quiet ?? false, az: o.az ?? 0 });
  };
  /** One in front of whoever watches, wherever they are and whichever way they look. */
  const seen = (at, shell, o = {}) => put(at, shell, { look: among(-46, 46), pri: 0, ...o });
  /** A run of shells round the land, one after another. */
  const chase = (at, n, step, shell, o = {}) => {
    const a0 = o.az ?? R() * 360, dir = o.dir ?? (R() < 0.5 ? 1 : -1);
    for (let i = 0; i < n; i++) put(at + i * step, shell, { ...o, az: a0 + (dir * i * (o.turn ?? 360)) / n, pri: i % 2 ? 2 : 1 });
  };
  const salvo = (at, n, shell, o = {}) => {
    for (let i = 0; i < n; i++) put(at + (o.jit ?? 0) * R(), shell, { ...o, az: (o.az ?? 0) + (i * 360) / n, pri: o.pri ?? (i % 2 ? 2 : 1) });
  };

  // 0:00 the countdown: fountains light up round the land, one by one; single stars go up, more and more
  for (let i = 0; i < 12; i++) put(6 + i * 2.6, "fountain", { az: i * 30, r: RINGS.in, y: 1, size: 34, life: 52 - i * 2.6, c1: i % 2 ? G : W, c2: G, pri: i % 2 ? 2 : 1 });
  for (let t = 14; t < 48; t += t < 32 ? 3.4 : 1.9) seen(t, "peony", { size: among(16, 26), c1: pick([G, W, LIME]), y: among(150, 210) });
  for (let i = 0; i < 10; i++) {
    seen(50 + i, "mine", { size: 26 + i * 2, c1: i % 2 ? LIME : G, c2: W, look: i % 2 ? 24 : -24, y: 130, rise: 0.8 });
    salvo(50 + i, 4, "mine", { az: i * 27, size: 30, c1: G, c2: W, y: 60, rise: 0.4, pri: 2 });
  }
  // 1:00 midnight: everything at once, all the way round
  put(60, "kamuro", { x: cx, z: cz, y: top + 165, size: 125, c1: G, c2: A, pri: 0, rise: 2.2, ground: top });
  salvo(60, 12, "kamuro", { az: 15, size: 72, c1: G, c2: A, y: 230 });
  salvo(60.35, 12, "peony", { r: RINGS.out, size: 66, c1: LIME, c2: W, y: 240 });
  salvo(61.1, 8, "chrys", { r: RINGS.far, size: 130, c1: W, c2: G, y: 520, ground: 230 });
  for (const [i, l] of [-38, 0, 38, -20, 20].entries()) seen(60 + i * 0.35, i % 2 ? "core" : "chrys", { look: l, size: 62, c1: pick([G, LIME, W]), c2: RED });
  for (let t = 62; t < 75; t += 0.5) seen(t, pick(["peony", "core", "chrys", "crackle"]), { size: among(40, 66), c1: pick([G, LIME, W, RED, BLUE, CYAN]), c2: pick([G, W, LIME]) });
  for (let t = 63; t < 76; t += 1.3) put(t, pick(["core", "chrys", "kamuro"]), { r: pick([RINGS.in, RINGS.out]), size: among(46, 74), c1: pick([G, LIME, RED, VIOLET]), c2: W });
  chase(77, 12, 0.45, "peony", { size: 52, c1: LIME, c2: G });
  chase(84, 12, 0.45, "core", { size: 54, c1: G, c2: RED, r: RINGS.out });
  for (let t = 75.4; t < 109; t += 0.7) seen(t, pick(["peony", "core", "ring", "chrys", "palm"]), { size: among(36, 60), c1: pick([G, LIME, CYAN, W, RED, GREEN]), c2: pick([W, G, VIOLET]) });
  salvo(98, 8, "palm", { size: 58, c1: G, c2: LIME });
  salvo(107, 8, "kamuro", { r: RINGS.out, size: 78, c1: G, c2: A, y: 260 });

  // 1:50 all the colors: ten seconds of each pair, running round the land
  const PAIRS = [[LIME, W], [BLUE, CYAN], [RED, G], [VIOLET, W], [A, G], [GREEN, LIME]];
  PAIRS.forEach(([c1, c2], k) => {
    const t0 = 111 + k * 9.8;
    chase(t0, 10, 0.42, "core", { size: 52, c1, c2, r: k % 2 ? RINGS.out : RINGS.in });
    chase(t0 + 4.6, 10, 0.42, k % 2 ? "ring" : "peony", { size: 48, c1: c2, c2: c1, r: k % 2 ? RINGS.in : RINGS.out });
    for (let t = t0; t < t0 + 8.8; t += 0.72) seen(t, pick(["peony", "core", "core", "ring", "chrys"]), { size: among(38, 62), c1, c2 });
    seen(t0 + 9.1, "chrys", { size: 82, c1, c2, look: 0, far: 280 });
    if (k % 2) salvo(t0 + 8.4, 5, "chrys", { r: RINGS.far, az: k * 24, size: 120, c1, c2, y: 500, ground: 230, pri: 2 });
  });

  // 2:50 pictures in the sky: shells that draw something, right in front of you
  const DRAWN = [["heart", RED, PINK], ["star", G, W], ["diamond", CYAN, W], ["rocket", W, A], ["smile", LIME, G], ["crown", G, A], ["flake", W, CYAN]];
  for (let i = 0; i < 26; i++) {
    const [shape, c1, c2] = DRAWN[i % DRAWN.length], t = 172 + i * 2.35;
    seen(t, "shape", { shape, c1, c2, size: among(34, 48), look: i % 2 ? among(8, 38) : among(-38, -8), y: among(150, 235), far: among(170, 230) });
    seen(t + 1.2, pick(["peony", "core"]), { size: among(26, 38), c1: c2, c2: c1, look: i % 2 ? among(-40, -14) : among(14, 40), y: among(170, 250) });
    if (i % 2) put(t + 0.8, "ring", { size: 42, c1: c2, c2: c1, r: RINGS.in });
    else put(t + 1.1, "peony", { size: 40, c1, c2: W, r: RINGS.out, pri: 2 });
  }
  salvo(233, 10, "core", { size: 60, c1: LIME, c2: G });

  // 3:55 golden rain: the deck's edge pours light, willows hang over everything
  for (let i = 0; i < 4; i++) put(236 + i * 0.6, "fall", { x: cx, z: cz, y: top, size: deckR, life: 54, c1: i % 2 ? W : G, c2: A, pri: i < 2 ? 0 : 1 });
  for (let t = 238; t < 296; t += 1.7) seen(t, pick(["willow", "kamuro", "willow"]), { size: among(52, 84), c1: pick([G, G, W]), c2: A, y: among(220, 300), far: among(200, 300) });
  for (let t = 239; t < 296; t += 2.9) put(t, "willow", { r: pick([RINGS.in, RINGS.out]), size: among(56, 84), c1: G, c2: A, y: among(225, 300) });
  for (let t = 246; t < 290; t += 7.5) salvo(t, 6, "strobe", { size: 44, c1: W, c2: W, az: t * 3, pri: 2 });
  salvo(296, 12, "kamuro", { size: 76, c1: G, c2: W, y: 250 });

  // 5:00 planets and rockets: ringed worlds, galaxies, and rockets racing each other round the mountains
  for (let i = 0; i < 6; i++) put(302 + i * 8.5, "flyer", { x: cx, z: cz, y: 185 + (i % 3) * 45, size: 300 + (i % 3) * 130, az: i * 67, life: 16, c1: pick([G, LIME, CYAN]), c2: A, pri: i % 2 ? 1 : 0 });
  for (let t = 302; t < 357; t += 1.2) seen(t, pick(["saturn", "spiral", "saturn", "ring", "strobe"]), { size: among(42, 64), c1: pick([VIOLET, CYAN, G, LIME, BLUE]), c2: pick([W, G, PINK, CYAN]) });
  for (let t = 304; t < 356; t += 3.1) put(t, pick(["spiral", "saturn"]), { r: pick([RINGS.in, RINGS.out]), size: 58, c1: pick([BLUE, VIOLET, CYAN]), c2: W });
  chase(330, 14, 0.4, "saturn", { size: 54, c1: G, c2: CYAN });
  salvo(357, 10, "spiral", { size: 64, c1: LIME, c2: W, r: RINGS.out });

  // 6:00 thunder and crackle, on the beat
  for (let i = 0; i < 57; i++) {
    const t = 361 + i;
    seen(t, i % 4 === 3 ? "palm" : i % 2 ? "cross" : "crackle", { size: among(38, 62), c1: pick([G, RED, LIME, A, W]), c2: pick([W, G, CYAN]) });
    if (i % 2) put(t + 0.5, pick(["crackle", "cross"]), { r: pick([RINGS.in, RINGS.out]), size: 54, c1: pick([G, GREEN, VIOLET, RED]), c2: G });
    if (i % 2 === 0) seen(t + 0.5, pick(["crackle", "chrys"]), { size: among(34, 50), c1: pick([G, LIME, CYAN]), c2: W });
    if (i % 8 === 7) for (let j = 0; j < 4; j++) seen(t + j * 0.42, "salute", { size: 26, c1: W, c2: W, look: -30 + j * 20, pri: 1 });
  }
  salvo(418, 12, "crackle", { size: 66, c1: G, c2: W });

  // 7:00 Auld Lang Syne: a bar is 2.5 s; gold and white open on each, the whole ring on every fourth
  for (let b = 0; b < 32; b++) {
    const t = 420 + b * 2.5, big = b % 4 === 0, late = b >= 16;
    seen(t + 0.02, big ? "kamuro" : b % 2 ? "chrys" : "peony", { size: big ? 86 : among(44, 60), c1: b % 2 ? W : G, c2: big ? A : LIME, look: big ? 0 : among(-40, 40), y: big ? 270 : among(190, 250) });
    seen(t + 1.25, late ? "core" : "peony", { size: 42, c1: pick([G, W, LIME]), c2: pick([W, G]) });
    if (late) seen(t + 1.9, "peony", { size: 40, c1: pick([LIME, W, G]), c2: W });
    if (big) salvo(t, late ? 12 : 6, late ? "chrys" : "willow", { size: 66, c1: G, c2: W, az: b * 11 });
    else if (late) put(t + 0.6, "core", { size: 54, c1: pick([G, RED, LIME]), c2: W, r: RINGS.out });
  }

  // 8:20 the grand finale: faster and faster, the mountains join in, then everything there is
  for (let t = 501; t < 583; t += t < 530 ? 0.56 : t < 556 ? 0.44 : 0.33) seen(t, pick(["core", "chrys", "peony", "crackle", "kamuro", "palm", "cross", "saturn"]), { size: among(44, 76), c1: pick([G, LIME, RED, W, CYAN, VIOLET, GREEN, BLUE]), c2: pick([W, G, LIME]), pri: R() < 0.7 ? 0 : 1 });
  for (let t = 502; t < 582; t += t < 540 ? 1.3 : 0.8) put(t, pick(["core", "chrys", "kamuro", "crackle"]), { r: pick([RINGS.in, RINGS.in, RINGS.out]), size: among(50, 80), c1: pick([G, LIME, RED, W, VIOLET]), c2: pick([W, G]) });
  for (let t = 508; t < 578; t += 5.5) salvo(t, 5, "chrys", { r: RINGS.far, az: t * 7, size: 135, c1: pick([G, LIME, W, RED]), c2: W, y: 540, ground: 230, pri: 2 });
  chase(540, 16, 0.3, "palm", { size: 56, c1: G, c2: LIME });
  chase(556, 16, 0.3, "kamuro", { size: 62, c1: G, c2: A, r: RINGS.out });
  for (let i = 0; i < 4; i++) put(560 + i * 0.4, "fall", { x: cx, z: cz, y: top, size: deckR, life: 24, c1: i % 2 ? LIME : G, c2: W, pri: i < 2 ? 1 : 2 });
  salvo(583.6, 14, "kamuro", { size: 84, c1: G, c2: W, y: 250, pri: 1 });
  salvo(584, 12, "kamuro", { r: RINGS.out, az: 15, size: 92, c1: G, c2: A, y: 280 });
  put(584.6, "willow", { x: cx, z: cz, y: top + 190, size: 170, c1: G, c2: W, pri: 0, rise: 2.6, ground: top });
  for (const l of [-34, 0, 34]) seen(584.2, "kamuro", { look: l, size: 88, c1: G, c2: W, far: 270, y: 280 });
  // 9:45 what's left falls as the light comes back
  for (const [i, t] of [588, 590.5, 593].entries()) seen(t, "willow", { size: 62 - i * 8, c1: W, c2: LIME });

  return out.sort((a, b) => a.at - a.rise - (b.at - b.rise));
}
