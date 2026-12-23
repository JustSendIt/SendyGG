// The ten places you surf in Send Surfing (UNIVERSE.md §4 "Send Surfing"), and a heat's rules: pure data (no three.js, no
// DOM), read by the page, the server (game/meta/surfing.mjs) and the tests. Every place is made up for Sendy's world.
//
// A place's `wave`: H (m, a set's usual wave), c (m/s it comes in), peel (m/s it breaks along the shore), tube (m the tube
// runs behind the breaking point), sections (m/s the peel speeds up and slows down by), life (s a wave runs for).
// `dir`: which way you ride it as you face the beach (1 a left, −1 a right). `g`: gravity (m/s²). `level` 1–5.
// `look` is what the page draws it with (scene.js): the time of day, the water, the sky, the shore.
export const SPOTS_VERSION = 1;
export const SPOTS = [
  {
    id: "sunrise", name: "Sunrise Point", emoji: "🌅", level: 1, dir: -1, g: 9.81,
    blurb: "Soft, slow and long, peeling past the palms as the sun comes up. The place to learn.",
    wave: { H: 1.7, c: 5.2, peel: 6.1, tube: 3, sections: 0.5, life: 30 },
    look: { sun: [-0.62, 0.2, 0.55], sunColor: "#ffd2a0", sunPower: 2.6, zenith: "#4f86c6", horizon: "#ffc9a3", haze: "#ffb98f", ground: "#7a6a70", cloud: 0.45, cloudColor: "#ffd9c2", deep: "#0b5a72", shallow: "#38b8ad", glow: "#7fe8c4", foam: "#fff4ea", wind: 0.5, shore: "palms", sand: "#e9c999", rock: "#7d6656", green: "#4f8f46" },
  },
  {
    id: "lagoon", name: "Lime Lagoon", emoji: "🏝️", level: 2, dir: 1, g: 9.81,
    blurb: "Glass-clear water over coral, under green peaks: a friendly tube on every wave.",
    wave: { H: 2.1, c: 6, peel: 7, tube: 10, sections: 0.8, life: 28 },
    look: { sun: [0.45, 0.78, -0.3], sunColor: "#fff3d6", sunPower: 3.2, zenith: "#1f6fd0", horizon: "#bfe6f5", haze: "#d5eef5", ground: "#5a8a86", cloud: 0.5, cloudColor: "#ffffff", deep: "#046a8c", shallow: "#25d0c0", glow: "#9dffd8", foam: "#ffffff", wind: 0.35, shore: "peaks", sand: "#f4e6c4", rock: "#4b5a44", green: "#3f8f3a" },
  },
  {
    id: "pier", name: "Boardwalk Pier", emoji: "🎡", level: 2, dir: -1, g: 9.81,
    blurb: "Punchy city peaks beside the pier at sunset, with a big wheel turning over the sand.",
    wave: { H: 2, c: 6, peel: 7.3, tube: 5, sections: 1.5, life: 25 },
    look: { sun: [0.55, 0.13, -0.6], sunColor: "#ffb066", sunPower: 3, zenith: "#3d4f9a", horizon: "#ff9a5a", haze: "#ff9e6b", ground: "#5b4660", cloud: 0.55, cloudColor: "#ffb48a", deep: "#1b3f66", shallow: "#3f8f9c", glow: "#ffc27a", foam: "#ffeede", wind: 0.6, shore: "city", sand: "#d9b48a", rock: "#6b5b63", green: "#5b7a4a" },
  },
  {
    id: "dunes", name: "Endless Dunes", emoji: "🏜️", level: 3, dir: 1, g: 9.81,
    blurb: "A sand-bottom left that runs forever beside giant orange dunes. Tuck in and stay in.",
    wave: { H: 2.3, c: 6.4, peel: 8.6, tube: 22, sections: 0.7, life: 35 },
    look: { sun: [-0.5, 0.42, -0.5], sunColor: "#ffe3b8", sunPower: 3.3, zenith: "#3f86c9", horizon: "#f3d9b5", haze: "#ecc79a", ground: "#a07a55", cloud: 0.12, cloudColor: "#fff0dc", deep: "#0d5b66", shallow: "#3fa79a", glow: "#c8f0b0", foam: "#fff8ec", wind: 0.8, shore: "dunes", sand: "#e08a45", rock: "#a8683c", green: "#8a8a4a" },
  },
  {
    id: "pines", name: "Misty Pines", emoji: "🌲", level: 3, dir: -1, g: 9.81,
    blurb: "Cold grey-green walls out of the fog, between sea stacks and a dark pine forest.",
    wave: { H: 2.7, c: 6.8, peel: 8, tube: 8, sections: 1.7, life: 27 },
    look: { sun: [0.3, 0.5, 0.5], sunColor: "#dfe8ea", sunPower: 1.7, zenith: "#8fa3ad", horizon: "#c9d3d4", haze: "#c3cecf", ground: "#5c6a68", cloud: 0.9, cloudColor: "#e6ecec", deep: "#12403f", shallow: "#3f7f70", glow: "#8fd0b0", foam: "#f2f6f4", wind: 0.4, shore: "pines", sand: "#9c9488", rock: "#454a4c", green: "#274a35", fog: 0.0042 },
  },
  {
    id: "neon", name: "Neon Harbor", emoji: "🌃", level: 3, dir: 1, g: 9.81,
    blurb: "Night surf under the Sendy skyline: the wave glows where you cut it.",
    wave: { H: 2.2, c: 6.3, peel: 7.6, tube: 9, sections: 1.4, life: 27 },
    look: { sun: [-0.4, 0.55, 0.45], sunColor: "#a9b8ff", sunPower: 1.15, zenith: "#0a0a26", horizon: "#3a1a5e", haze: "#40205f", ground: "#120a24", cloud: 0.35, cloudColor: "#5a3a86", deep: "#071a3a", shallow: "#0f5f86", glow: "#00e5ff", foam: "#cfe8ff", wind: 0.4, shore: "skyline", sand: "#4a3d5c", rock: "#2c2440", green: "#1f4a4a", stars: 1, night: 1, bio: 1 },
  },
  {
    id: "volcano", name: "Lava Ledge", emoji: "🌋", level: 4, dir: -1, g: 9.81,
    blurb: "A thick slab heaving onto black rock under a live volcano. Drop late, stand tall.",
    wave: { H: 3.3, c: 7.6, peel: 8.8, tube: 15, sections: 1.5, life: 24 },
    look: { sun: [0.6, 0.24, 0.35], sunColor: "#ffc08a", sunPower: 2.7, zenith: "#3b4668", horizon: "#e58a62", haze: "#b9705a", ground: "#33282c", cloud: 0.6, cloudColor: "#b98a80", deep: "#0a3a4e", shallow: "#1f8f92", glow: "#ffb070", foam: "#fff1e6", wind: 0.7, shore: "volcano", sand: "#2c282b", rock: "#231f22", green: "#3a5a34" },
  },
  {
    id: "glacier", name: "Glacier Bay", emoji: "🧊", level: 4, dir: 1, g: 9.81,
    blurb: "Ice-blue tubes between bergs, green lights in the sky. The wetsuit is not optional.",
    wave: { H: 2.9, c: 7, peel: 8.8, tube: 13, sections: 1.6, life: 25 },
    look: { sun: [-0.55, 0.17, -0.4], sunColor: "#ffd9e0", sunPower: 2.1, zenith: "#22406e", horizon: "#e2b6c8", haze: "#bfc7dd", ground: "#8fa3b8", cloud: 0.25, cloudColor: "#f0dbe6", deep: "#0a3f63", shallow: "#4fb8d0", glow: "#b8f5ff", foam: "#ffffff", wind: 0.6, shore: "glacier", sand: "#c9d6e2", rock: "#56657a", green: "#7f97a8", aurora: 1, stars: 0.35 },
  },
  {
    id: "cathedral", name: "Cathedral Giants", emoji: "⛰️", level: 5, dir: -1, g: 9.81,
    blurb: "Moving mountains off white cliffs and a stone arch. Speed is your only friend.",
    wave: { H: 7.2, c: 10.4, peel: 11, tube: 9, sections: 1.4, life: 27 },
    look: { sun: [0.5, 0.6, 0.35], sunColor: "#fff0d8", sunPower: 3, zenith: "#2a63ad", horizon: "#cfe0ea", haze: "#cddbe4", ground: "#77858c", cloud: 0.65, cloudColor: "#ffffff", deep: "#0a3c5c", shallow: "#2f93a0", glow: "#a0f0d8", foam: "#ffffff", wind: 1, shore: "cliffs", sand: "#e6ddc8", rock: "#e4dcc8", green: "#5f8f48" },
  },
  {
    id: "moon", name: "Moon Tide", emoji: "🌙", level: 4, dir: 1, g: 4.4,
    blurb: "The only sea on the Moon. Hardly any gravity, so hit the lip and stay up there.",
    wave: { H: 3.4, c: 5, peel: 6.6, tube: 14, sections: 1, life: 28 },
    look: { sun: [-0.35, 0.5, -0.65], sunColor: "#ffffff", sunPower: 3.3, zenith: "#02030a", horizon: "#0d1230", haze: "#141a3c", ground: "#3a3a44", cloud: 0, cloudColor: "#ffffff", deep: "#141a5a", shallow: "#5a5ae0", glow: "#c6a0ff", foam: "#f0ecff", wind: 0.2, shore: "moon", sand: "#b9bac4", rock: "#8a8b96", green: "#8a8b96", stars: 1, night: 0.6, earth: 1 },
  },
];
export const SPOT_IDS = SPOTS.map((s) => s.id);
export const spotOf = (id) => SPOTS.find((s) => s.id === id) ?? SPOTS[0];
/** What a list shows of a place. */
export const spotCard = (s) => ({ id: s.id, name: s.name, emoji: s.emoji, level: s.level, blurb: s.blurb, dir: s.dir });
export const LEVEL_NAMES = ["", "Easy", "Friendly", "Solid", "Heavy", "Giant"];

/** A heat's length (s) that a host can pick, and its ways to win. */
export const HEATS = [120, 180, 300];
export const FORMATS = {
  heat: { name: "Best two waves", emoji: "🏆", blurb: "Every wave is scored out of 10. Your best two count." },
  jam: { name: "Jam", emoji: "🔥", blurb: "Every wave counts. The most points in all wins." },
  tubes: { name: "Tube time", emoji: "🌀", blurb: "Only time in the tube counts. The most seconds wins." },
  airs: { name: "Air show", emoji: "🚀", blurb: "Only airs count. Your best three win it." },
};
export const FORMAT_IDS = Object.keys(FORMATS);
export const RULES = { slots: 8, countMs: 3000, placeMs: 1200, maxWaves: 40 };

// --- the boards (their shapes and colours are Sendy Universe's: meta/surf/scene.js; this is what a seat keeps of one) ---
export const BOARD_KINDS = ["short", "fish", "long"], BOARD_COLOURS_N = 5;
/** A surfer's board as it's kept and sent: { kind, colour (0 …), stance (1 left foot forward, −1 right) }. */
export function cleanBoard(b) {
  const kind = BOARD_KINDS.includes(b?.kind) ? b.kind : BOARD_KINDS[0], colour = Number.isInteger(b?.colour) && b.colour >= 0 && b.colour < BOARD_COLOURS_N ? b.colour : 0;
  return { kind, colour, stance: b?.stance === -1 ? -1 : 1 };
}
