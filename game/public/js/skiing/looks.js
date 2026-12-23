// Send Skiing's ten scenes (scene.js): each its light (a mood of engine/cinema.js and what this one changes: the sun's
// bearing round the hill, 0 straight down it, and its height, °), how far you see (m), its snow in the light and in the
// shade, its rock, how much forest the far hills wear, and what falls through it.
//   air: m of far air that hides two thirds of what's behind it   night: 0 day … 1 night   flakes: falling snow 0 … 1
//   lamps: floodlights beside the piste   ice: blue ice through the snow   aurora: over a night
export const THEMES = {
  morning: {
    mood: ["golden", { sun: [58, 20, "#ffe2b8", 3.5], zenith: "#3f7cc4", horizon: "#f3e0cc", glow: "#ffd9a4", cover: 0.34, lit: "#fff4e6", shade: "#a3abc4", ground: "#c9d3e6", env: 0.62, hemi: ["#cfe0ff", "#cdd6ea", 0.42], fog: "#e2dcdc", exposure: 0.8, grade: [1.08, 0.26] }],
    see: [420, 3400], air: 5200, night: 0, snow: "#f6f7fb", shade: "#dbe4f3", rock: ["#8e867c", "#4a4642"], wood: 0.9,
  },
  noon: {
    mood: ["day", { sun: [24, 47, "#fff6e6", 3.5], zenith: "#1f66be", horizon: "#b7d8f0", glow: "#fff2d4", cover: 0.42, ground: "#ccd7ea", env: 0.6, hemi: ["#c6dcff", "#ccd6e8", 0.42], fog: "#cfe2f2", exposure: 0.76, grade: [1.1, 0.24] }],
    see: [560, 4600], air: 7200, night: 0, snow: "#f6f8fc", shade: "#dae4f3", rock: ["#8b867e", "#474542"], wood: 1,
  },
  snowfall: {
    mood: ["day", { sun: [-25, 40, "#f2f4f8", 1.25], zenith: "#a9b4c0", horizon: "#d8dfe7", glow: "#eceff2", cover: 0.9, lit: "#e6ebf0", shade: "#b0bac5", ground: "#d3dbe3", env: 0.95, hemi: ["#e6edf5", "#cfd6df", 0.8], fog: "#d3dbe4", exposure: 0.86, grade: [1.03, 0.28] }],
    see: [60, 760], air: 900, night: 0, snow: "#f3f5f8", shade: "#dbe2eb", rock: ["#86837f", "#4b4a49"], wood: 0.6, flakes: 0.55,
  },
  golden: {
    mood: ["sunset", { sun: [-40, 24, "#ffc98a", 4.1], zenith: "#2f66b0", horizon: "#ffd3a0", glow: "#ffa95e", cover: 0.4, lit: "#ffe0b4", shade: "#8286a4", ground: "#e2c9b0", env: 0.7, hemi: ["#bcd0f8", "#d2cbd4", 0.5], fog: "#ecccae", exposure: 0.9, grade: [1.1, 0.28] }],
    see: [420, 3800], air: 5000, night: 0, snow: "#faf7f3", shade: "#d9e0f0", rock: ["#97806c", "#4b3f3a"], wood: 0.9,
  },
  bluebird: {
    mood: ["day", { sun: [44, 37, "#fff3dc", 3.7], zenith: "#0f56b4", horizon: "#a3cff0", glow: "#fff4dc", cover: 0.14, ground: "#c4daee", env: 0.58, hemi: ["#b9d4ff", "#cbd6ea", 0.4], fog: "#bfd9f0", exposure: 0.76, grade: [1.12, 0.24] }],
    see: [700, 5600], air: 8600, night: 0, snow: "#f7f9fd", shade: "#d9e4f5", rock: ["#8a857d", "#454341"], wood: 1,
  },
  night: {
    mood: ["night", { sun: [-34, 58, "#eef3ff", 2.5], zenith: "#040a1c", horizon: "#16294a", glow: "#2a4a74", cover: 0.22, lit: "#33466e", shade: "#0a1228", ground: "#2c3a58", env: 0.8, hemi: ["#7f9ad6", "#3a4a70", 0.42], fog: "#101d3a", exposure: 0.95, grade: [1.1, 0.34], stars: 1 }],
    see: [110, 1700], air: 2600, night: 1, snow: "#eef2fb", shade: "#c4d0ea", rock: ["#5c6070", "#2b2e3a"], wood: 0.8, aurora: true, lamps: true,
  },
  dusk: {
    mood: ["sunset", { sun: [-46, 21, "#ffdcae", 1.7], zenith: "#11305f", horizon: "#f0c291", glow: "#ffa962", cover: 0.3, lit: "#eec39c", shade: "#3a5076", ground: "#8ea9c0", env: 0.8, hemi: ["#76aeea", "#7ba6c8", 1.0], fog: "#8fa9c4", exposure: 0.95, grade: [1.1, 0.32], stars: 0.6 }],
    see: [280, 2900], air: 3600, night: 0.5, snow: "#edf4f8", shade: "#bfd6ea", rock: ["#6a6a74", "#343744"], wood: 0.85,
  },
  glacier: {
    mood: ["day", { sun: [-30, 41, "#fffaf0", 3.6], zenith: "#0f5fb8", horizon: "#b4e0f6", glow: "#ffffff", cover: 0.22, ground: "#c3dfee", env: 0.62, hemi: ["#b9dcff", "#c4dbea", 0.42], fog: "#c3e2f4", exposure: 0.76, grade: [1.12, 0.24] }],
    see: [700, 6000], air: 9000, night: 0, snow: "#f5fafd", shade: "#d3e6f4", rock: ["#7b828c", "#3d434d"], wood: 0.1, ice: "#8cbfd6",
  },
  storm: {
    mood: ["day", { sun: [10, 38, "#e6ebf2", 0.95], zenith: "#8d98a4", horizon: "#b6bfc9", glow: "#c9ced4", cover: 0.92, lit: "#b9c2cc", shade: "#8c97a4", ground: "#b4bcc6", env: 1, hemi: ["#d3dce6", "#b4bcc8", 0.85], fog: "#b3bdc8", exposure: 0.88, grade: [1.02, 0.36] }],
    see: [24, 340], air: 420, night: 0.15, snow: "#eceff4", shade: "#d3dbe5", rock: ["#74757a", "#404247"], wood: 0.5, flakes: 1,
  },
  alpenglow: {
    mood: ["sunset", { sun: [42, 22, "#ffcb98", 3.8], zenith: "#28509a", horizon: "#ffcf9c", glow: "#ff9f62", cover: 0.34, lit: "#ffceae", shade: "#6a749c", ground: "#dec6ac", env: 0.74, hemi: ["#a6c0f5", "#c2c2cf", 0.56], fog: "#e6c3a2", exposure: 0.9, grade: [1.12, 0.3], stars: 0.2 }],
    see: [520, 4600], air: 5600, night: 0.2, snow: "#fbf6f3", shade: "#d3dcf0", rock: ["#8a7366", "#46403f"], wood: 0.85,
  },
};
