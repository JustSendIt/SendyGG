// The small helpers everything shares, one copy of each: the pages, the lands, the sports and the server's own rules.
// This file imports nothing and does nothing when it loads, so any module can use it without pulling anything else in
// or making an import cycle, and the server loads it too. Two that look alike but answer differently somewhere (which
// bound wins, −0) stay two, and each says where. game/meta/test/helpers.test.mjs holds every one of them to the copies
// it replaced. A number written "1,200" is engine/fmt.js fmtN.

// ---- holding a number in a range
/** x held to lo…hi. Where lo > hi, lo wins; −0 held at 0 comes back as 0. */
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/** x held to lo…hi by comparing: x itself when it's inside (−0 too). Where lo > hi, an x of lo or more gives hi. */
export const pin = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
/** x held to 0…1, as clamp holds it. */
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** x held to 0…1, as pin holds it. */
export const pin01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** x held to −r…r. */
export const clampAbs = (x, r) => Math.max(-r, Math.min(r, x));

// ---- easing and mixing
/** 0 at a, 1 at b, smooth at both ends and held past them. */
export const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The same curve for a t already in 0…1 (not held). */
export const smoothT = (t) => t * t * (3 - 2 * t);
/** The same curve for a t held to 0…1. */
export const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Quick, then settling: 0 at 0, 1 at 1. */
export const easeOut = (t) => 1 - (1 - t) * (1 - t);
/** From a to b, t of the way. */
export const lerp = (a, b, t) => a + (b - a) * t;
/** The same for three numbers at once: a color, a point. */
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** From a towards b over dt seconds at rate k, the same at any frame rate. */
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

// ---- angles and the ground
/** An angle brought to −π…π. */
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// Don't move the layouts' own segDist copies onto these two: they ask it so often that one shared copy made the world load
// about half a second slower (measured 2026-12-14). These stay for pages a browser saved that afternoon, which ask for them.
/** How far the point (px, pz) is from the line a–b, ends included. */
export const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
/** The same distance, subtracted in another order: it can differ from segDist in the last bit, and saved layouts count on it. */
export const segGap = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

// ---- rounding, and a note's pitch
/** To one decimal. */
export const round1 = (x) => Math.round(x * 10) / 10;
/** To two decimals. */
export const round2 = (x) => Math.round(x * 100) / 100;
/** A MIDI note's pitch in Hz (69 is the A at 440). */
export const hzOf = (note) => 440 * 2 ** ((note - 69) / 12);

// ---- chance, seeded and not
/** Anything from a up to b. */
export const between = (a, b) => a + Math.random() * (b - a);
/** One of the list. */
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** A random source with a seed, the same run of 0…1 every time (mulberry32). Layouts everyone must see alike come from it. */
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Another seeded source (Lehmer's): the race and ski courses are laid with this one. */
export function lehmer(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
/** A seed from a word. */
export const seedOf = (str) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
/** 0…1 for a place on the ground, always the same one for it. */
export function hash2(x, z) {
  let h = (x * 374761393 + z * 668265263) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** 32 random bytes as 0x… (the browser's own crypto). */
export const randomHex32 = () => "0x" + [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");

// ---- numbers from the chain, and words
/** A number from whatever came back (a bigint, a string); nothing is 0. */
export const num = (v) => Number(v ?? 0);
/** Rounded, then written "1,200". */
export const whole = (n) => Math.round(n).toLocaleString("en-US");
/** Basis points as a multiple: 12500 → "1.25x". */
export const timesOf = (bps) => `${(Number(bps) / 10000).toLocaleString("en-US", { maximumFractionDigits: 2 })}x`;
/** A whole amount plus so many basis points of itself, rounded down. */
export const plusBps = (amount, bps) => (BigInt(amount) * (10000n + BigInt(bps))) / 10000n;
/** The same text, capitals aside: two addresses. */
export const sameText = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
/** 0x1234…abcd, or a dash for none. */
export const shortAddr = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
/** Milliseconds as "1:05", rounded up, never below 0:00. */
export const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** Text safe to put in HTML, between tags or in a "…" attribute (a ' is left alone: never in a '…' one). */
export const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** The same with ' too, as number codes; nothing is "". */
export const escCode = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- time, the player's wishes, and shapes
/** Resolves after so many milliseconds. */
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Seconds since the page opened. */
export const seconds = () => performance.now() / 1000;
/** True when the player (or the OS) asked for less motion. */
export const reducedMotion = () => document.documentElement.classList.contains("motion-off") || matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A three.js shape with only its position, normal and color, unindexed, so it can be merged with others. */
export const plainGeo = (geo) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "color") g.deleteAttribute(k);
  return g;
};
