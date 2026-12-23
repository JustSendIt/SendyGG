// How each of Send Surfing's ten spots is lit and what its land is made of, in the shared look (engine/cinema.js moods,
// engine/land.js landMaterial). The sun stands where spots.js puts it; the sea's colors are the spot's own.
import { smooth } from "../helpers.js";

const deg = 180 / Math.PI;
/** A spot's sun as cinema.js takes it: [bearing°, height°, color, strength]. */
export const sunOf = (look, color = look.sunColor, k = 3.6) => {
  const [x, y, z] = look.sun, l = Math.hypot(x, y, z);
  return [Math.atan2(x, z) * deg, Math.asin(y / l) * deg, color, k];
};
/**
 * mood: a cinema mood and what's its own; night 0 … 1; see [m, m] where the haze starts and ends; land: landMaterial's
 * recipe; foam: how bright the whitewater stands (1 as the sun has it).
 */
export const LOOKS = {
  sunrise: {
    mood: ["sunset", { color: "#ffcb98", k: 4, cover: 0.52, zenith: "#3f78bd", horizon: "#ffcfa6", glow: "#ffa35e", lit: "#ffe3cb", shade: "#8b7f9f", ground: "#3f7c80", fog: "#f3c7a6", hemi: ["#d3dcf6", "#2f8f8a", 0.62], exposure: 1.04 }], see: [240, 3400],
    land: { rockM: 3, a: ["Grass004", 0.4, "#4f8537", "#8a9a48"], b: ["Ground054", 0.36, "#93795a"], rock: ["#9a8672", "#51453a"], beds: 0.35, steep: [0.3, 0.5], shore: 0, beach: "#ecd0a0", bare: 0.35, sheen: 0.3, under: ["#3d5426", "#59552f"] },
  },
  lagoon: {
    mood: ["day", { k: 3.7, cover: 0.42, zenith: "#1a63bf", horizon: "#b4def0", ground: "#1f8f96", fog: "#bfe0ec", hemi: ["#d2ecff", "#2ba89c", 0.7], exposure: 1.06 }], see: [320, 3800],
    land: { rockM: 3, a: ["Grass004", 0.4, "#2f6f2a", "#5d9636"], b: ["Ground054", 0.36, "#6d5a3c"], rock: ["#6f7560", "#363c30"], beds: 0.2, bedsM: 9, steep: [0.52, 0.72], shore: 0, beach: "#f6e8c6", bare: 0.25, sheen: 0.35, under: ["#34481f", "#3d4a28"] },
  },
  pier: {
    mood: ["sunset", { color: "#ffb877", k: 4.2, cover: 0.6, zenith: "#2f4a92", horizon: "#ffa066", glow: "#ff8140", lit: "#ffc79a", shade: "#6a5a88", ground: "#33607c", fog: "#f2a679", hemi: ["#c6c8f0", "#3a7a8c", 0.62], exposure: 1.06 }], night: 0.34, see: [220, 2600],
    land: { rockM: 3, a: ["Grass004", 0.4, "#6d7d42", "#9a9254"], b: ["Ground054", 0.36, "#94795c"], rock: ["#a58f7c", "#5a4b40"], beds: 0.35, shore: 0, beach: "#dfbe92", bare: 0.4 },
  },
  dunes: {
    mood: ["golden", { color: "#ffe3b6", k: 4.1, cover: 0.14, zenith: "#2c74c0", horizon: "#f2dcb8", glow: "#ffd9a0", ground: "#2f8078", fog: "#eccfa2", hemi: ["#dfe9ff", "#4d9a86", 0.62], exposure: 1 }], see: [280, 3200],
    land: { rockM: 3, a: ["Ground093C", 0.24, "#e08a45", "#f0a75e"], b: ["Ground093C", 0.5, "#c06f34"], rock: ["#c98a58", "#80492c"], beds: 0.6, steep: [0.9, 0.99], shore: 0, beach: "#e8b47c", bare: 0.15 },
  },
  pines: {
    mood: ["day", { color: "#e8eef0", k: 2, cover: 0.95, zenith: "#8b9da8", horizon: "#c2cdd0", glow: "#eef3f2", lit: "#dfe7e8", shade: "#8e9ca3", ground: "#345a55", fog: "#b4c1c4", hemi: ["#dfe9ee", "#3c6a60", 1.05], env: 1, exposure: 1.04, grade: [0.98, 0.34] }], see: [26, 620],
    land: { rockM: 3, a: ["Grass004", 0.4, "#33552e", "#5a6f3a"], b: ["Ground054", 0.4, "#54493a"], rock: ["#6a6d6b", "#2b2f30"], beds: 0.35, bedsM: 4, steep: [0.26, 0.42], shore: 0, beach: "#8f877a", bare: 0.4, wet: 0.35 },
  },
  neon: {
    mood: ["night", { color: "#aebcff", k: 1.1, cover: 0.5, zenith: "#04040f", horizon: "#2a1c4e", glow: "#3f2466", lit: "#41346a", shade: "#0f0c20", ground: "#0c1a30", fog: "#1c1536", hemi: ["#8f96e6", "#1c4a72", 0.95], env: 1.2, exposure: 1.2, grade: [1.1, 0.34], stars: 1 }], night: 1, see: [120, 1900],
    land: { rockM: 3, a: ["Concrete034", 0.33, "#2c2e38", "#353845"], b: ["Asphalt031", 0.5, "#23252d"], rock: ["#3b3a4a", "#1c1b26"], shore: 0, beach: "#5b5068", bare: 0.2, wet: 0.6, slabs: 1.5 },
  },
  volcano: {
    mood: ["sunset", { color: "#ffbd86", k: 3.4, cover: 0.66, zenith: "#364264", horizon: "#e08f66", glow: "#ff7a3a", lit: "#d9a58c", shade: "#54485c", ground: "#24404a", fog: "#b98068", hemi: ["#c4c4dc", "#2c6670", 0.66], exposure: 1.08 }], see: [200, 2900],
    land: { rockM: 3, a: ["Ground093C", 0.3, "#3a3436", "#4a4242"], b: ["Gravel043", 0.4, "#2a2628"], rock: ["#4c4546", "#191617"], beds: 0.3, bedsM: 6, steep: [0.16, 0.34], shore: 0, beach: "#393437", bare: 0.5 },
  },
  glacier: {
    mood: ["sunset", { color: "#ffd8d8", k: 3, cover: 0.3, zenith: "#223f74", horizon: "#e6bccb", glow: "#ff9fa4", lit: "#ffe2e4", shade: "#8390b8", ground: "#2f7f9c", fog: "#c0c6de", hemi: ["#cfdcff", "#4fb2cc", 0.8], env: 0.95, exposure: 1.06, stars: 0 }], see: [240, 3200], aurora: true, sun: [-0.62, 0.3, -0.72],
    land: { rockM: 3, a: ["Snow014", 0.3, "#dfe9f5", "#f0f5fc"], b: ["Snow014", 0.6, "#c6dcee"], rock: ["#d3edf8", "#7ab9da"], beds: 0.45, bedsM: 16, steep: [0.56, 0.82], snow: -80, snowC: "#eef4fb", bare: 0.2 },
  },
  cathedral: {
    mood: ["day", { k: 3.7, cover: 0.58, zenith: "#235aa6", horizon: "#c6dcea", ground: "#4b7f8a", fog: "#c4d7e2", hemi: ["#d6e8ff", "#8fa79c", 0.66], exposure: 1.04 }], see: [340, 4200], sun: [-0.52, 0.66, -0.7],
    land: { rockM: 3, a: ["Grass004", 0.4, "#5b8c3c", "#8fa04e"], b: ["Ground054", 0.36, "#9c8b68"], rock: ["#efe8d6", "#a89d86"], beds: 0.95, bedsM: 5, steep: [0.24, 0.4], shore: 0, beach: "#eae0c8", bare: 0.3, sheen: 0.25 },
  },
  moon: {
    mood: ["night", { color: "#ffffff", k: 3.6, cover: 0, zenith: "#010207", horizon: "#070a1a", glow: "#0c1230", lit: "#000", shade: "#000", ground: "#23264a", fog: "#0b0e22", hemi: ["#93a2e6", "#4b49b0", 0.55], env: 1, exposure: 1.12, grade: [1.04, 0.32], stars: 1 }], night: 0.75, see: [500, 4600],
    land: { rockM: 3, a: ["Ground093C", 0.26, "#8d8e99", "#a7a8b2"], b: ["Gravel043", 0.4, "#7a7b86"], rock: ["#a3a4ae", "#4c4d58"], beds: 0.1, steep: [0.4, 0.62], shore: 0, beach: "#8f909c", bare: 0.4 },
  },
};
/** A spot's look as cinema.js setMood takes it: [name, patch]. */
export function moodOf(spot) {
  const [name, { color, k, ...patch }] = (LOOKS[spot.id] ?? LOOKS.sunrise).mood;
  return [name, { ...patch, sun: sunOf({ ...spot.look, ...(LOOKS[spot.id]?.sun ? { sun: LOOKS[spot.id].sun } : {}) }, color, k) }]; // (sun: out to sea instead, where the cliffs are what it should light and the wave is lit through)
}

// --- the lie of the land: its height d m in from the water at x along the shore --------------------------------------------
const fract = (v) => v - Math.floor(v), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Noise of one spot's own, from its random numbers: { n2, fbm, ridge } (0 … 1). */
export function hillNoise(rnd) {
  const L = Float32Array.from({ length: 4096 }, () => rnd());
  const at = (p, q) => L[(((q & 63) << 6) | (p & 63)) >>> 0];
  const n2 = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const fbm = (x, y, o = 4) => {
    let s = 0, a = 0.5, f = 1;
    for (let k = 0; k < o; k++) (s += a * n2(x * f + k * 17.3, y * f + k * 9.1)), (a *= 0.5), (f *= 2.03);
    return s;
  };
  const ridge = (x, y, o = 6) => {
    let s = 0, a = 0.5, f = 1, w = 1;
    for (let k = 0; k < o; k++) {
      const v = 1 - Math.abs(2 * n2(x * f + k * 13.7, y * f + k * 5.3) - 1), q = v * v * w;
      (s += a * q), (w = clamp(q * 1.6, 0, 1)), (a *= 0.5), (f *= 2.05);
    }
    return s;
  };
  return { n2, fbm, ridge };
}
const beach = (d) => (d < 0 ? d * 0.17 - 0.1 : d * 0.045 - 0.1 * (1 - smooth(0, 3, d)));
/**
 * kind (spots.js look.shore) → { h(x, d) m, beach: how deep the sand runs, bend(x): how far the coast comes out to sea (m) }.
 * mid: the middle of where the waves run, half: half that run; dir. Past the break at either end the coast swings out to
 * headlands, so a ride down the line has land to run at.
 */
export function landOf(kind, { rnd, mid, dir, half = 170 }) {
  const { fbm, ridge } = hillNoise(rnd), R = (a, b) => a + (b - a) * rnd();
  const CR = kind === "moon" ? Array.from({ length: 60 }, () => { const r = 10 + 120 * rnd() ** 3; return [mid + R(-1500, 1500), R(50 + r, 1200), r]; }) : [];
  const craters = (x, d) => {
    let y = 0;
    for (const [cx, cd, r] of CR) {
      const q = Math.hypot(x - cx, d - cd) / r;
      if (q < 1.7) y += r * (q < 1 ? 0.24 * (q ** 3 - 1) + 0.13 : 0.13 * (1 - smooth(1, 1.7, q)));
    }
    return y;
  };
  const cone = (x, d) => Math.hypot(x - mid - dir * 260, d - 900);
  const OUT = { city: 260, skyline: 330, moon: 300, dunes: 420 }[kind] ?? 520;
  const bend = (x) => { const e = Math.abs(x - mid) - half; return smooth(260, 1500, e) * OUT + smooth(120, 420, e) * 46 * (fbm(x * 0.006, 5) - 0.42); };
  const out = (h) => (x, z) => { const e = Math.abs(x - mid), d = z + bend(x); return h(x, d) - 0.00006 * Math.max(0, e - 1700) ** 1.75 * smooth(-10, 120, d); };
  const T = {
    palms: { h: (x, d) => beach(d) + smooth(40, 210, d) * (9 + 52 * fbm(x * 0.0052, d * 0.005)) + smooth(260, 900, d) * 250 * ridge(x * 0.0017, d * 0.0019), beach: 46 },
    peaks: { h: (x, d) => beach(d) + smooth(34, 160, d) * (14 + 38 * fbm(x * 0.008, d * 0.008)) + smooth(90, 620, d) * 760 * ridge(x * 0.0021 + 3, d * 0.0017) ** 1.2 * (0.82 + 0.3 * ridge(x * 0.013, d * 0.0024, 3)), beach: 34 },
    city: { h: (x, d) => beach(Math.min(d, 62)) + smooth(62, 66, d) * 1.6 + smooth(620, 1300, d) * 300 * ridge(x * 0.0014, d * 0.0016), beach: 64 },
    // (dunes: long crests with a sharp edge, their lee side steep)
    dunes: { h: (x, d) => { const w = x * 0.0034 + d * 0.0016 + 0.8 * fbm(x * 0.0018, d * 0.0028), p = fract(w), c = p < 0.68 ? (p / 0.68) ** 1.35 : 1 - ((p - 0.68) / 0.32) ** 0.82; return beach(d) + smooth(24, 300, d) * (150 * (0.22 + 0.78 * c) * (0.5 + 0.8 * fbm(x * 0.0016, 3 + d * 0.0009))) + smooth(30, 80, d) * 1.6 * fbm(x * 0.05, d * 0.05, 3); }, beach: 30 },
    pines: { h: (x, d) => beach(d) * 0.8 + smooth(22, 48, d + 16 * (fbm(x * 0.02, 4) - 0.5)) * (16 + 26 * fbm(x * 0.012, 1.5)) + smooth(60, 700, d) * (60 + 260 * fbm(x * 0.0026, d * 0.0026)), beach: 26 },
    skyline: { h: (x, d) => (d < 12 ? beach(d) : 3.4 + smooth(700, 1400, d) * 160 * fbm(x * 0.002, d * 0.002)), beach: 12 },
    volcano: { h: (x, d) => { const c = cone(x, d), a = Math.atan2(d - 900, x - mid - dir * 260); return beach(d) + smooth(18, 90, d) * (5 + 26 * ridge(x * 0.013, d * 0.013)) + 720 * Math.max(0, 1 - c / 980) ** 1.75 * (0.84 + 0.3 * ridge(a * 2.4 + 9, c * 0.0012 + 1.3)) - 190 * Math.max(0, 1 - c / 92) ** 0.8; }, beach: 18 },
    glacier: { h: (x, d) => beach(d) + smooth(10, 20, d + 16 * (fbm(x * 0.02, 2) - 0.4)) * (24 + 40 * fbm(x * 0.013, d * 0.004, 5)) + smooth(200, 900, d) * 820 * ridge(x * 0.0017 + 9, d * 0.0019) ** 1.2, beach: 10 },
    cliffs: { h: (x, d) => beach(d) * 0.6 + smooth(16, 27, d + 30 * (fbm(x * 0.011, 2) - 0.5) + 6 * (fbm(x * 0.07, 7, 2) - 0.4)) * (74 + 58 * fbm(x * 0.0042, 4)) + smooth(30, 600, d) * 70 * fbm(x * 0.004, d * 0.004), beach: 14 },
    moon: { h: (x, d) => beach(d) + smooth(20, 260, d) * (6 + 30 * fbm(x * 0.006, d * 0.006)) + smooth(240, 1000, d) * 520 * fbm(x * 0.0022, d * 0.0022) ** 1.4 * 1.6 + smooth(30, 90, d) * craters(x, d), beach: 40 },
  }[kind] ?? null;
  const L = T ?? { h: (x, d) => beach(d), beach: 30 };
  return { h: out(L.h), bend, beach: L.beach, fbm, ridge };
}
