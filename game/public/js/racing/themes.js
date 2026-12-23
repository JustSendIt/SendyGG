// Send Racing's ten places (UNIVERSE.md §4 "Send Racing"): each theme's light (over engine/cinema.js's moods), its ground
// (engine/land.js's recipe), its relief, its road, its water and how far you see. What stands round each is dressing.js's.
import { smooth, lerp, hash2 } from "../helpers.js";

// value noise and its fractal sum (deterministic: the same hills on every screen)
export function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v) * 2 - 1;
}
export function fbm(x, z, oct = 4) {
  let a = 0, amp = 1, f = 1, n = 0;
  for (let k = 0; k < oct; k++) (a += noise(x * f + k * 17.3, z * f - k * 9.1) * amp), (n += amp), (amp *= 0.5), (f *= 2.03);
  return a / n;
}
/** Ridges and the gullies between them, 0 … 1. */
export function ridge(x, z, oct = 5) {
  let a = 0, amp = 1, f = 1, n = 0, w = 1;
  for (let k = 0; k < oct; k++) {
    const v = (1 - Math.abs(noise(x * f + k * 11.7, z * f - k * 5.3))) ** 2 * w;
    (a += v * amp), (n += amp), (amp *= 0.5), (f *= 2.07), (w = Math.min(1, v * 1.6));
  }
  return a / n;
}
const flat = () => 0;

/**
 * mood: a cinema mood and what's its own; night 0 … 1 (neon, headlights, lit windows); see [m, m] where the haze starts
 * and ends; land: engine/land.js landMaterial's recipe; relief(x, z, d) m over the road's own country, d m from the road;
 * blend: m over which the ground leaves the road's height; far(x, z) m the country beyond rises; flatY: a level town.
 */
export const THEMES = {
  city: {
    mood: ["golden", { sun: [-140, 34, "#ffe9c8", 3.6], cover: 0.42, ground: "#8d8778", exposure: 1.02 }], night: 0, see: [160, 1500],
    land: { a: ["Concrete034", 0.33, "#a19a8d", "#b1aa9c"], b: ["Gravel043", 0.5, "#8c867a"], slabs: 1.3, bare: 0, verge: 0 }, flatY: 2.15, blend: 18, relief: flat, far: flat,
    road: "asphalt", backdrop: "skyline",
  },
  alpine: {
    mood: ["day", { sun: [-112, 42, "#fff2dc", 3.8], cover: 0.4, exposure: 1.06, fog: "#b9d3ea" }], night: 0, see: [260, 3600],
    land: { a: ["Grass004", 0.4, "#4f8a33", "#7ba046"], b: ["Ground054", 0.36, "#8b7756"], rock: ["#a19c92", "#5a574f"], beds: 0.2, bedsM: 7, steep: [0.2, 0.36], snow: 165, bare: 0.3, sheen: 0.3 }, blend: 46,
    relief: (x, z, d) => smooth(26, 260, d) * (26 + 190 * ridge(x / 430, z / 430)) + smooth(10, 60, d) * 7 * fbm(x / 46, z / 46), far: (x, z) => 90 + 620 * ridge(x / 950 + 3, z / 950),
    road: "asphalt",
  },
  desert: {
    mood: ["golden", { sun: [-70, 36, "#ffe3b4", 4.1], cover: 0.16, zenith: "#2c74c0", horizon: "#f0dcb6", glow: "#ffd9a0", ground: "#c89a5c", fog: "#ecd3a6", hemi: ["#dfe9ff", "#b98c52", 0.6], exposure: 0.98 }], night: 0, see: [240, 2800],
    land: { a: ["Ground093C", 0.24, "#d8a861", "#e8c384"], b: ["Ground093C", 0.5, "#c08c4c"], rock: ["#c98a58", "#80492c"], beds: 0.6, bedsM: 4, steep: [0.34, 0.5], bare: 0.2, verge: 0.4 }, blend: 34,
    // (dunes: long crests, their lee side steep)
    relief: (x, z, d) => {
      const w = x * 0.8 + z * 0.6 + 60 * fbm(x / 260, z / 260, 3), p = ((w / 118) % 1 + 1) % 1, dune = p < 0.7 ? (p / 0.7) ** 1.4 : 1 - ((p - 0.7) / 0.3) ** 0.8;
      return smooth(16, 130, d) * dune * (13 + 11 * fbm(x / 210, z / 210, 3)) + 2.2 * fbm(x / 40, z / 40, 3);
    },
    far: (x, z) => 24 + 60 * ridge(x / 500, z / 900) + 240 * smooth(0.18, 0.3, fbm(x / 800 + 4, z / 800, 3)) * (0.8 + 0.2 * noise(x / 90, z / 90)),
    road: "sand",
  },
  coast: {
    mood: ["golden", { sun: [168, 30, "#ffe2b8", 3.8], cover: 0.5, ground: "#4f7436", exposure: 1.05 }], night: 0, see: [280, 3600],
    land: { a: ["Grass004", 0.4, "#5e8c3a", "#93a052"], b: ["Ground054", 0.36, "#a08a60"], rock: ["#b5a88c", "#6a6252"], beds: 0.5, bedsM: 3.5, steep: [0.22, 0.4], shore: 0, beach: "#e0cb9c", bare: 0.4, sheen: 0.25 }, blend: 30,
    relief: (x, z, d) => smooth(20, 220, d) * 64 * (0.35 + 0.65 * ridge(x / 300, z / 300, 4)) + 5 * fbm(x / 60, z / 60), far: (x, z) => 60 + 260 * ridge(x / 800, z / 800 + 7),
    sea: { level: 0, c: ["#3aa3a8", "#0b3f63"], side: (x, z) => z - (-300 + 25 * Math.sin(x / 110) + 14 * Math.sin(x / 47)) }, // (< 0: sea)
    road: "asphalt",
  },
  jungle: {
    mood: ["day", { sun: [-60, 52, "#fff0cc", 3.5], cover: 0.58, zenith: "#3f82b8", horizon: "#cfe3d2", glow: "#fff3c4", ground: "#2f5a24", fog: "#a9cbb4", hemi: ["#d6f0df", "#33502a", 0.75], exposure: 1.04 }], night: 0, see: [35, 760],
    land: { a: ["Grass004", 0.5, "#38702a", "#5b8a34"], b: ["Ground054", 0.4, "#7b4d2f"], rock: ["#7d8468", "#3f4a36"], beds: 0.25, steep: [0.3, 0.48], bare: 0.75, verge: 1, wet: 0.35, sheen: 0.3 }, blend: 20,
    relief: (x, z, d) => smooth(12, 150, d) * 62 * ridge(x / 210, z / 210, 4) + 3 * fbm(x / 34, z / 34), far: (x, z) => 60 + 330 * ridge(x / 620 + 9, z / 620),
    road: "dirt",
  },
  snow: {
    mood: ["night", { sun: [-125, 17, "#ffd3b0", 1.7], zenith: "#0b1838", horizon: "#5c7aa4", glow: "#ff9f6a", cover: 0.2, lit: "#6d7fa6", shade: "#1d2a48", stars: 1, ground: "#8fa3c2", env: 1, hemi: ["#a9c2f2", "#5f749c", 1.05], fog: "#5f7ba6", exposure: 1.12, grade: [1.08, 0.3] }],
    night: 0.55, see: [120, 2400],
    land: { a: ["Snow014", 0.3, "#dfe8f4", "#eef3fb"], b: ["Snow014", 0.6, "#cbd8ea"], rock: ["#8b93a3", "#434b5a"], beds: 0.25, steep: [0.3, 0.46], snow: -80, bare: 0.25, verge: 0.3 }, blend: 28,
    relief: (x, z, d) => smooth(20, 190, d) * 52 * ridge(x / 260, z / 260, 4) + 3 * fbm(x / 42, z / 42), far: (x, z) => 60 + 420 * ridge(x / 820, z / 820 + 3),
    road: "snow", aurora: true,
  },
  canal: {
    mood: ["golden", { sun: [-128, 27, "#ffdfb2", 3.8], cover: 0.55, ground: "#7d7466", exposure: 1.04 }], night: 0, see: [130, 1400],
    land: { a: ["PavingStones150", 0.3, "#8d8374", "#9b9080"], b: ["Bricks105", 0.4, "#8f6a52"], bare: 0.12, verge: 0 }, flatY: 2.2, blend: 10, relief: flat, far: flat,
    road: "cobbles", backdrop: "skyline",
  },
  neon: {
    mood: ["night", { sun: [-40, 56, "#9fb4ff", 0.7], zenith: "#03030c", horizon: "#241a46", glow: "#3b1f5e", cover: 0.62, lit: "#3a2f5c", shade: "#0c0a1c", ground: "#16171f", env: 1.15, hemi: ["#7f86d8", "#2a2a44", 0.75], fog: "#181431", exposure: 1.18, grade: [1.1, 0.34] }], night: 1, see: [60, 1100],
    land: { a: ["Concrete034", 0.33, "#2c2e38", "#353845"], b: ["Asphalt031", 0.5, "#23252d"], slabs: 1.5, bare: 0, verge: 0, wet: 0.9 }, flatY: 2.15, blend: 10, relief: flat, far: flat,
    road: "wet", backdrop: "towers", rain: true,
  },
  canyon: {
    mood: ["golden", { sun: [-74, 32, "#ffd9a6", 4.2], cover: 0.26, zenith: "#2768b4", horizon: "#f2d3ac", glow: "#ffbd80", ground: "#a5603a", fog: "#e8bf95", hemi: ["#d5e2ff", "#a8583a", 0.62], exposure: 1.0 }], night: 0, see: [260, 3200],
    land: { a: ["Ground054", 0.32, "#b86f43", "#cd8a58"], b: ["Ground093C", 0.4, "#a85c36"], rock: ["#d08457", "#7d3a24"], beds: 1, bedsM: 3.2, steep: [0.2, 0.34], bare: 0.5 }, blend: 24,
    // (walls: benches with cliffs between them, cut by side canyons)
    relief: (x, z, d) => {
      const u = smooth(30, 210, d + 26 * fbm(x / 70, z / 70, 3)), n = 5, k = u * n, i = Math.floor(k), step = (i + smooth(0.55, 1, k - i)) / n;
      return step * (70 + 46 * fbm(x / 260, z / 260, 3)) * (0.7 + 0.3 * smooth(-0.35, 0.1, fbm(x / 150, z / 150, 3))) + 2 * fbm(x / 26, z / 26, 3);
    },
    far: (x, z) => 40 + 200 * smooth(-0.05, 0.05, fbm(x / 640, z / 640, 3)) + 110 * smooth(0.2, 0.27, fbm(x / 460 + 9, z / 460, 3)),
    road: "redDirt",
  },
  harbour: {
    mood: ["day", { sun: [-28, 46, "#fff3dc", 3.7], cover: 0.3, zenith: "#1a66c0", horizon: "#b5dcf0", ground: "#a89c70", exposure: 1.04 }], night: 0, see: [280, 3400],
    land: { a: ["Ground054", 0.32, "#b3a06c", "#a5a35c"], b: ["Gravel043", 0.4, "#b7a583"], rock: ["#cbbd9e", "#857a64"], beds: 0.35, bedsM: 3, steep: [0.24, 0.42], shore: 0, beach: "#ecdcb2", bare: 0.4 }, blend: 26,
    relief: (x, z, d) => smooth(16, 180, d) * 46 * ridge(x / 250, z / 250, 4) + 3 * fbm(x / 44, z / 44), far: (x, z) => 40 + 240 * ridge(x / 700 + 5, z / 700),
    sea: { level: 0, c: ["#36b3bd", "#0b4d80"], side: (x, z) => 40 + 12 * Math.sin(x / 70) - z }, // (< 0: sea, to the south)
    road: "asphalt",
  },
};
