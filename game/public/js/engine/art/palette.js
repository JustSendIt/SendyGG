// SendRH art palette + colour maths shared by the building, terrain and icon art.
// Ink backgrounds, acid lime, gold, diamond blue; warm red sparingly; deep greens,
// purples and teals for the night. Shadows lean purple, light leans warm.

export const INK = "#050604";

export const C = {
  ink: INK, ink2: "#14170f", ink3: "#22261b", ink4: "#2c3224", ink5: "#3a4032",
  lime: "#a8ce00", lime2: "#c6f000", limeD: "#7e9a00", limeDD: "#4f6200",
  gold: "#ffb340", goldL: "#ffd27a", goldD: "#e07b00", brass: "#d99a2b",
  dia: "#9fe0ff", diaL: "#d8f4ff", diaD: "#2a7fb0", diaDD: "#164d73",
  red: "#ff5d5d", redD: "#c23b3b", mag: "#ff3ba7", vio: "#a45cff", cyan: "#45e5ff",
  purple: "#6a48c4", purpleD: "#3b2a6e", plum: "#8a3f9e", night: "#1a1238",
  teal: "#1f9a8f", tealL: "#3fcab5", tealD: "#135f63",
  green: "#3f8f3a", greenD: "#235c2c", greenL: "#6dbb3c", moss: "#58792c",
  grassK: "#6fae45", grassV: "#8cc43f", grassF: "#4d5a52",
  stone: "#a59fb6", stoneL: "#cfc8dc", stoneD: "#6c6680",
  sand: "#d9bf8c", sandL: "#efdcb0", cobble: "#b9a98a",
  slate: "#454c63", slateD: "#2b3042", obsid: "#232633",
  wood: "#a5683a", woodL: "#c98a52", woodD: "#6d4227", woodDD: "#4a2b18",
  plaster: "#f2e4c4", cream: "#fff3d6", white: "#f4f7ff",
  roofR: "#c74a45", roofB: "#3d6fc4", roofT: "#22897d", roofP: "#6b46b8",
  steel: "#8d98ad", steelD: "#525b70", iron: "#3a3f4c",
  water: "#3fb7d9", waterL: "#8de3f5", waterD: "#1e6f9a",
  glass: "#ffcf5a", glassL: "#fff0b0",
  // Send brand accents (SendRH.com tokens): neon pink / cyan, the ETH gem, the rocket's flame
  pink: "#ff7bd5", pinkD: "#c2408f", eth: "#8ea6ff", ethD: "#3c4fb0", flame: "#ff8a2a", flameL: "#ffe066",
};

const cache = new Map();
export function hx(h) {
  let v = cache.get(h);
  if (!v) {
    v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    cache.set(h, v);
  }
  return v;
}
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
export const toHex = (a) => "#" + a.map((v) => clamp(v).toString(16).padStart(2, "0")).join("");

/** a → b by t (0..1). Non-hex colours (url(), none) pass through. */
export function mix(a, b, t) {
  if (a[0] !== "#" || b[0] !== "#") return a;
  const A = hx(a), B = hx(b);
  return toHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}
export const LIGHT = "#fff8dc";
export const SHADE = "#141a12";
export const lit = (h, t = 0.25) => mix(h, LIGHT, t);
export const shd = (h, t = 0.3) => mix(h, SHADE, t);

/** Cel material: t = top (lit), l = left/front face, r = right face (shade), hi / lo extras. */
const mats = new Map();
export function mat(base, a = 0.24, b = 0.34) {
  const key = base + a + b;
  let m = mats.get(key);
  if (!m) {
    m = { t: lit(base, a), l: base, r: shd(base, b), hi: lit(base, Math.min(0.85, a * 2.3)), lo: shd(base, Math.min(0.85, b * 1.7)), base };
    mats.set(key, m);
  }
  return m;
}

/** Desaturate toward a cool stone grey (for ruins). */
export function desat(h, t = 0.78) {
  if (!h || h[0] !== "#") return h;
  const [r, g, b] = hx(h);
  const y = 0.3 * r + 0.59 * g + 0.11 * b;
  const k = (v) => (v + (y - v) * t) * 0.86 + 10;
  return toHex([k(r) - 2, k(g), k(b) + 6]);
}

/** Small deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = typeof seed === "string" ? [...seed].reduce((s, c) => (s * 31 + c.charCodeAt(0)) | 0, 7) : seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
