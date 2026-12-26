// How each place of Send Climbing looks, in the shared style (engine/cinema.js's light, engine/land.js's ground): pure data.
//   mood    cinema.js's mood and what's changed in it (the sun's bearing is from straight out of the wall: 0 … ±75 lights it)
//   see     the fog, near and far (m)
//   face    the wall's own surface (face.js): kind, the rock you can hold [lit, shaded], the smooth parts [two colors], the
//           photo in it [scan, 1/m, how much], its beds, how rough each is, what's in its cracks
//   holds   the holds' colors (a gym's are plastic, a cliff's its own stone)
//   land    the ground round it, as landMaterial takes it
export const LOOKS = {
  arena: {
    mood: ["night", { sun: [-34, 54, "#f4f8ff", 3.4], zenith: "#04080f", horizon: "#173049", glow: "#22506a", cover: 0.35, ground: "#12281a", hemi: ["#c6d8f2", "#4a7038", 0.95], fog: "#10202e", exposure: 1.18, stars: 1 }], night: 1, see: [120, 900],
    face: { kind: "panel", rock: ["#f3f5ee", "#cfd6c9"], slick: ["#0f4a24", "#0a3319"], trim: "#c6f000", scan: ["Plaster002", 0.9, 0.5], rough: [0.78, 0.16] },
    holds: ["#c6f000", "#1fb35a", "#36d1ff", "#ffb300", "#ff7a3d", "#ffffff"], gym: true,
    land: { a: ["Grass004", 0.4, "#3f8a35", "#5da044"], b: ["Ground054", 0.36, "#7a654c"], rock: ["#8c8880", "#57544d"], bare: 0.1 },
  },
  canyon: {
    mood: ["sunset", { sun: [-46, 24, "#ffc993", 4.3], zenith: "#35589a", horizon: "#ffb27c", glow: "#ff8f4a", lit: "#ffd0a4", shade: "#7b6484", ground: "#a35c36", cover: 0.42, fog: "#f0ad82", hemi: ["#cfd6f6", "#b06a42", 0.6], exposure: 1.02 }], see: [260, 3000],
    face: { kind: "rock", rock: ["#d98a55", "#8a4526"], slick: ["#74382a", "#43201a"], scan: ["Rock064", 0.42, 0.8], beds: 0.85, bedsM: 1.5, rough: [0.95, 0.4], streak: 0.55 },
    holds: ["#e19a66", "#c9763f", "#b9683a", "#efb486"],
    land: { rockM: 1.6, a: ["Ground093C", 0.3, "#c9773f", "#dc9460"], b: ["Gravel043", 0.4, "#a8643b"], rock: ["#d48451", "#864325"], beds: 0.85, bedsM: 6, steep: [0.3, 0.5], bare: 0.5 },
  },
  seacliff: {
    mood: ["day", { sun: [42, 46, "#fff4e2", 3.7], zenith: "#1a60ba", horizon: "#b8def2", ground: "#8a9a8c", cover: 0.4, fog: "#c3e2ee", hemi: ["#dcecfa", "#a08f70", 0.55], exposure: 0.98 }], see: [320, 3600],
    face: { kind: "rock", rock: ["#dccba8", "#93805f"], slick: ["#7f8f84", "#54685f"], scan: ["Rock064", 0.45, 0.7], beds: 0.4, bedsM: 2.6, rough: [0.94, 0.26], wet: 0.5, streak: 0.4 },
    holds: ["#fbf6ea", "#e2d9c2", "#d4c9ae", "#efe7d4"],
    land: { rockM: 1.4, a: ["Grass004", 0.4, "#5b8c3c", "#93a552"], b: ["Ground054", 0.36, "#a4926c"], rock: ["#f0e9d8", "#a69b84"], beds: 0.5, bedsM: 5, steep: [0.26, 0.44], shore: -2.4, beach: "#f2e4c2", bare: 0.3, sheen: 0.25 },
  },
  temple: {
    mood: ["golden", { sun: [-38, 44, "#ffe9c2", 3.6], zenith: "#2f74b8", horizon: "#e0e6cf", ground: "#3f6b2c", cover: 0.5, fog: "#cfdcbf", hemi: ["#dff0ff", "#4f7a35", 0.66], exposure: 1.06 }], see: [90, 1500],
    face: { kind: "block", rock: ["#b9ae90", "#6f6a55"], slick: ["#2f8f6b", "#1c5e49"], trim: "#e8b93c", scan: ["Rock064", 0.6, 0.75], block: [1.3, 0.65], rough: [0.92, 0.2], moss: 0.75 },
    holds: ["#c6bb9d", "#a89d80", "#948b70", "#d2c8ab"], vines: true,
    land: { rockM: 2, a: ["Grass004", 0.4, "#3c6f28", "#6b8f38"], b: ["Ground054", 0.36, "#6a5539"], rock: ["#8f8a70", "#4e4a3a"], beds: 0.25, steep: [0.4, 0.6], bare: 0.35, sheen: 0.3 },
  },
  icefall: {
    mood: ["golden", { sun: [50, 26, "#ffe2c8", 3.5], zenith: "#245a9c", horizon: "#dfe4f0", glow: "#ffd2a8", lit: "#fff2e6", shade: "#8b9cc0", ground: "#c2d2e2", cover: 0.34, fog: "#cddbea", hemi: ["#d6e6ff", "#a8c8e2", 0.8], exposure: 0.98 }], see: [220, 2600],
    face: { kind: "ice", rock: ["#f4f9ff", "#b4d2e8"], slick: ["#5fb9e6", "#1f6fae"], scan: ["Snow014", 0.5, 0.7], rough: [0.72, 0.07] },
    holds: ["#ffffff", "#e4f2fc", "#d2e8f7", "#f4fbff"],
    land: { rockM: 1.6, a: ["Snow014", 0.3, "#e6eef7", "#f4f8fd"], b: ["Snow014", 0.6, "#cfdff0"], rock: ["#8f949c", "#4d525c"], beds: 0.35, bedsM: 7, steep: [0.36, 0.52], snow: -80, snowC: "#f1f6fc", bare: 0.15 },
  },
  granite: {
    mood: ["golden", { sun: [-50, 25, "#ffd0a0", 4.4], zenith: "#2d5ea6", horizon: "#ffd3ac", glow: "#ffab6a", lit: "#ffe0c2", shade: "#8088ae", ground: "#8a7c66", cover: 0.38, fog: "#dcc9c4", hemi: ["#d2def8", "#8f7d62", 0.62], exposure: 1.04 }], see: [380, 4200],
    face: { kind: "rock", rock: ["#bcbcbe", "#6d6e76"], slick: ["#d6d3cf", "#a09f9f"], scan: ["Rock064", 0.36, 0.85], beds: 0.08, bedsM: 9, cracks: 1, rough: [0.94, 0.3], streak: 0.85 },
    holds: ["#cfc9be", "#aaa59c", "#8f8b85", "#dbd6cc"],
    land: { rockM: 2.6, a: ["Grass004", 0.4, "#4b7434", "#80924a"], b: ["Ground054", 0.36, "#7d6a4e"], rock: ["#c0bab0", "#66635f"], beds: 0.12, steep: [0.3, 0.48], snow: 520, bare: 0.35, sheen: 0.2 },
  },
  skyline: {
    mood: ["night", { sun: [-30, 48, "#b9c8ff", 1.5], zenith: "#04050f", horizon: "#2b2050", glow: "#43286c", lit: "#443870", shade: "#0f0d22", ground: "#151a30", cover: 0.45, fog: "#1a1734", hemi: ["#98a2f0", "#28406e", 1], env: 1.1, exposure: 1.22, grade: [1.08, 0.32], stars: 1 }], night: 1, see: [140, 1500],
    face: { kind: "tower", rock: ["#5d6472", "#343944"], slick: ["#1b2a44", "#0c1424"], trim: "#9ee81f", scan: ["Concrete034", 0.5, 0.6], rough: [0.7, 0.06] },
    holds: ["#8f98a8", "#737c8c", "#aab3c2", "#c6f000"], gym: true,
    land: { a: ["Asphalt031", 0.5, "#23262f", "#2b2e39"], b: ["Asphalt031", 0.5, "#1e2028"], rock: ["#3b3a4a", "#1c1b26"], bare: 0.1, wet: 0.7, turf: false },
  },
  volcano: {
    mood: ["sunset", { sun: [-54, 30, "#ffd2b0", 2.8], zenith: "#2d2a40", horizon: "#8f4c3c", glow: "#ff6a2a", lit: "#b58478", shade: "#3b3040", ground: "#3c2420", cover: 0.72, fog: "#7a3f34", hemi: ["#aab2cc", "#7c4634", 0.7], exposure: 1.1, grade: [1.06, 0.32] }], night: 0.35, see: [130, 1900],
    face: { kind: "column", rock: ["#5a5457", "#201c1f"], slick: ["#171214", "#0b0809"], scan: ["Rock064", 0.5, 0.8], rough: [0.92, 0.55], hot: "#ff5a14" },
    holds: ["#7d7375", "#5f5658", "#8b8082", "#4f484a"],
    land: { rockM: 1.6, a: ["Ground093C", 0.3, "#3a3234", "#4c4244"], b: ["Gravel043", 0.4, "#2a2426"], rock: ["#544a4b", "#1c1719"], beds: 0.3, bedsM: 5, steep: [0.2, 0.38], bare: 0.5 },
  },
  crystal: {
    mood: ["night", { sun: [-34, 50, "#e8e2ff", 2.7], hall: false, zenith: "#020308", horizon: "#0c0a22", glow: "#1b1440", cover: 0, lit: "#000", shade: "#000", ground: "#1a2050", fog: "#0b0a20", hemi: ["#a3a8c8", "#35636a", 0.8], env: 0.8, exposure: 1.2, grade: [1.08, 0.36], stars: 0 }], night: 1, see: [60, 420],
    face: { kind: "crystal", rock: ["#55535f", "#1c1b24"], slick: ["#5a3fd0", "#1fc7d6"], scan: ["Rock064", 0.55, 0.8], rough: [0.88, 0.06], hot: "#8fe8ff" },
    holds: ["#8d86c9", "#5fd6e8", "#a99cf0", "#7a78b0"],
    land: { rockM: 1.2, a: ["Ground093C", 0.4, "#34315a", "#3f3c6c"], b: ["Gravel043", 0.4, "#28254a"], rock: ["#5d5a86", "#211f3c"], beds: 0.1, steep: [0.2, 0.4], bare: 0.4 },
  },
  moon: {
    mood: ["night", { sun: [-52, 30, "#ffffff", 4.4], zenith: "#010207", horizon: "#04060f", glow: "#0a0f24", lit: "#000", shade: "#000", cover: 0, ground: "#55565f", fog: "#0a0c18", hemi: ["#8fa0dc", "#75767f", 0.42], env: 0.9, exposure: 1.06, grade: [1.02, 0.3], stars: 1 }], night: 0.6, see: [900, 6000],
    face: { kind: "rock", rock: ["#a6a6ad", "#54555e"], slick: ["#30313a", "#191a21"], scan: ["Rock064", 0.4, 0.8], beds: 0.12, bedsM: 7, rough: [0.97, 0.58] },
    holds: ["#c3c4cc", "#9b9ca6", "#83848e", "#d5d6de"],
    land: { rockM: 2.4, a: ["Ground093C", 0.26, "#8d8e99", "#a7a8b2"], b: ["Gravel043", 0.4, "#7a7b86"], rock: ["#aeafb8", "#50515b"], beds: 0.1, steep: [0.34, 0.54], bare: 0.4 },
  },
};
/** A place's light as cinema.js's setMood takes it. */
export const moodOf = (id) => (LOOKS[id] ?? LOOKS.arena).mood;
