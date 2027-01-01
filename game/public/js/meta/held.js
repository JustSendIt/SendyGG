// What a Sendling does with each hand piece: the move it makes when you use it (avatar.js use(): a sword slashes, a
// hammer slams, a wand flicks and casts, a guitar strums, a sparkler waves), what that throws off (itemuse.js) and how
// it fights (combat/: its swing's style and its charged skill). Pure data:
// node tests import it (game/meta/test/held.test.mjs checks every hand piece in the wardrobe has a kind here).
//
//   kindOf(typeId)            the piece's kind ("sword", "hammer", "drink"…), or null
//   KIND[kind]                { move, fx, style, skill, two, hue }
//   MOVES[move]               the move's keys (below), its length and the moment it lands
//   typeOfUrl(url)            a wardrobe GLB's type id (/models/wardrobe/243.glb -> 243), or null
//   useCodeOf(hand)           the animation code others see (105 the right hand, 106 the left)

/** Each hand piece's kind, by wardrobe type id (assets-src/blender/wardrobe/recipes.py: its template and kind). */
export const HELD = {
  // the element sets' hand pieces: each element's left and right
  394: "embercuff", 395: "embercuff", 405: "tidecuff", 406: "tidecuff", 416: "stonefist", 417: "stonefist",
  427: "windcuff", 428: "windcuff", 438: "voltcuff", 439: "voltcuff", 449: "frostcuff", 450: "frostcuff",
  3: "balloon", 6: "snowball", 9: "tincan", 12: "drink", 17: "cube", 20: "plush", 23: "shield", 26: "hammer", 29: "sign",
  32: "flag", 38: "coin", 41: "piggy", 44: "egg", 47: "pillow", 51: "gem", 58: "squirter", 64: "wand", 65: "wand",
  69: "rake", 70: "saw", 75: "sign", 76: "coin", 79: "skateboard", 82: "snack", 83: "cleaver", 89: "pickaxe", 92: "drink",
  93: "pillow", 96: "squirter", 99: "parasol", 100: "purse", 103: "wand", 106: "axe", 107: "axe", 110: "flag",
  113: "glowstick", 116: "drink", 118: "drink", 119: "drink", 120: "drink", 121: "drink", 122: "drink", 123: "drink",
  126: "sparkler", 130: "sign", 133: "sign", 137: "gem", 144: "sceptre", 154: "drink", 161: "grabber", 164: "controller",
  165: "drink", 172: "laptop", 177: "bubbles", 183: "hook", 185: "ball", 189: "lasso", 207: "sign", 211: "jar",
  214: "coin", 217: "guitar", 226: "bow", 228: "axe", 231: "bow", 236: "fan", 243: "sword", 244: "shield", 247: "sword",
  250: "setsquare", 255: "nailgun", 258: "hammer", 262: "brush", 263: "palette", 267: "staff", 273: "seeds",
  277: "tentacle", 284: "staff", 301: "phone", 308: "candycane", 309: "gift", 310: "globe", 321: "bell", 322: "drink",
  323: "snack", 336: "sword", 337: "bottle", 338: "trident", 340: "spyglass", 342: "map", 345: "watch",
  347: "binoculars", 351: "compass", 353: "shield", 354: "axe", 365: "flag", 373: "shield", 374: "ball",
  // the New Year Hunt's (January 2027)
  459: "sparkler", 462: "drink", 468: "popper",
};

// A kind: `move` (MOVES), `fx` what the use throws off (itemuse.js FX), `hue` its colour, `two` both
// hands on it when used, `style` its fight swing (blade, blunt, thrust, cast, shield, toy) and `skill` its charged
// move in a fight (combat/index.js SKILLS).
const K = (move, fx, hue, style = "toy", skill = "spin", o = {}) => ({ move, fx, hue, style, skill, two: false, ...o });
export const KIND = {
  // the element sets' cuffs and gauntlets (ELEMENTS.md "The element sets"): worn on the wrist, used as their element
  embercuff: K("cast", "sparkle", "#ff5a1a", "cast", "burst"),
  tidecuff: K("cast", "splash", "#1fa3c7", "cast", "burst"),
  stonefist: K("slam", "rocks", "#8a7560", "blunt", "slam"),
  windcuff: K("fan", "breeze", "#d7eefc"),
  voltcuff: K("cast", "glow", "#8ff3ff", "cast", "burst"),
  frostcuff: K("cast", "snow", "#bfe8ff", "cast", "burst"),
  sword: K("slash", "slash", "#bff4ff", "blade", "spin"),
  candycane: K("slash", "candy", "#ff4a5e", "blade", "spin"),
  tentacle: K("whip", "jelly", "#ff7ae0", "blade", "spin"),
  pillow: K("bonk", "feathers", "#ffffff", "toy", "spin"),
  cleaver: K("chop", "slash", "#e8f2ff", "blade", "spin"),
  axe: K("chop", "chop", "#ffb340", "blunt", "slam"),
  saw: K("saw", "chips", "#d9a066", "blade", "spin"),
  hammer: K("slam", "slam", "#ffe14a", "blunt", "slam"),
  pickaxe: K("slam", "rocks", "#c9c2b8", "blunt", "slam", { two: true }),
  trident: K("thrust", "splash", "#6ae8ff", "thrust", "lunge"),
  hook: K("thrust", "slash", "#e8f2ff", "thrust", "lunge"),
  grabber: K("thrust", "pinch", "#ff4a5e", "thrust", "lunge"),
  rake: K("rake", "leaves", "#9ee81f", "thrust", "lunge", { two: true }),
  wand: K("cast", "stars", "#c6f000", "cast", "burst"),
  staff: K("cast", "stars", "#6fd8ff", "cast", "burst"),
  sceptre: K("cast", "stars", "#ffd23a", "cast", "burst"),
  flag: K("wave", "confetti", "#c6f000"),
  glowstick: K("wave", "glow", "#7dff8a"),
  sparkler: K("wave", "sparkle", "#ffe14a"),
  fan: K("fan", "breeze", "#ffd1f0"),
  sign: K("pump", "confetti", "#ff2bd6"),
  popper: K("pump", "confetti", "#ffc53d"), // (held up high: pop, and pop again)
  balloon: K("throw", "splash", "#4fc3ff"),
  snowball: K("throw", "snow", "#f4f8ff"),
  ball: K("throw", "bounce", "#ff4a5e"),
  coin: K("flip", "coins", "#ffd23a"),
  skateboard: K("flip", "kickflip", "#ff7a2a"),
  gem: K("show", "shine", "#bff4ff"),
  egg: K("show", "shine", "#ffd23a"),
  cube: K("show", "glow", "#7dffea"),
  setsquare: K("show", "shine", "#ffe14a"),
  compass: K("show", "shine", "#ffd23a"),
  watch: K("show", "shine", "#ffd23a"),
  bottle: K("show", "bubbles", "#9fe0ff"),
  gift: K("show", "confetti", "#ff2bd6"),
  globe: K("shake", "snow", "#f4f8ff"),
  bell: K("shake", "jingle", "#ffd23a"),
  piggy: K("shake", "coins", "#ffb0e0"),
  jar: K("shake", "candy", "#ff7ae0"),
  purse: K("shake", "coins", "#ff2bd6"),
  seeds: K("shake", "seeds", "#9ee81f"),
  drink: K("sip", "bubbles", "#9fe0ff"),
  snack: K("sip", "hearts", "#ff7ae0"),
  plush: K("hug", "hearts", "#ff7ae0", "toy", "spin", { two: true }),
  squirter: K("shoot", "splash", "#4fc3ff", "cast", "burst"),
  bubbles: K("shoot", "bubbles", "#bff4ff", "cast", "burst"),
  nailgun: K("shoot", "zap", "#ffe14a", "cast", "burst"),
  bow: K("bow", "arrow", "#ff7a2a", "cast", "burst", { two: true }),
  guitar: K("strum", "notes", "#ff2bd6", "blunt", "slam", { two: true }),
  controller: K("tap", "pixels", "#c6f000", "toy", "spin", { two: true }),
  laptop: K("tap", "pixels", "#6fd8ff", "toy", "spin", { two: true }),
  phone: K("selfie", "flash", "#ffffff"),
  tincan: K("talk", "notes", "#c9c2b8"),
  spyglass: K("look", "shine", "#ffd23a"),
  binoculars: K("look", "shine", "#9fe0ff", "toy", "spin", { two: true }),
  map: K("read", "shine", "#e8d8a8", "toy", "spin", { two: true }),
  brush: K("paint", "paint", "#ff2bd6"),
  palette: K("show", "paint", "#ffd23a"),
  parasol: K("twirl", "petals", "#ffb0e0"),
  lasso: K("twirl", "loop", "#ff4a5e"),
  shield: K("block", "ring", "#bff4ff", "shield", "rush"),
};

// A move: `dur` s, `peak` s (when its effect goes off), `keys` [t, mainTh, mainUp, offTh, offUp] (an arm's direction:
// th radians from straight ahead toward its own side, up the rise; null: that arm is left alone), `item`
// [t, rx, rz, ry, lift, scale, spin] the wrist's turn about the grip (the piece in the hand: rx tips its top
// forward, rz inward, ry about itself), then the piece alone: lift (m up off the grip), size (0: gone from the hand,
// a throw in flight) and spin (about its own x, or its upright with `spinAxis: "y"`: a coin flipped, a parasol
// twirled), and `body`: { squash: [t, k],
// hop: [t0, t1, h], lean: [t, v]…, twist: [t, v]… }. Keys ease smoothly between their times; mirrored for the left
// hand. Rest is th 1.57, up -0.84 (the arm 40° below level, out to the side).
const R = [1.57, -0.84];
export const MOVES = {
  // a sword: drawn back high on its own side, a fast cut down and across, the follow-through
  slash: {
    dur: 0.62, peak: 0.22,
    keys: [[0, ...R, null, null], [0.14, 1.75, 0.75, null, null], [0.24, -0.55, -0.2, null, null], [0.36, -0.7, -0.35, null, null], [0.62, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.14, -0.7, -0.6, 0, 0, 1], [0.24, 1.35, 0.7, 0, 0, 1], [0.36, 1.5, 0.8, 0, 0, 1], [0.62, 0, 0, 0, 0, 1]],
    body: { twist: [[0, 0], [0.14, 0.35], [0.26, -0.45], [0.62, 0]], squash: [0.22, 0.25] },
  },
  whip: {
    dur: 0.7, peak: 0.3,
    keys: [[0, ...R, null, null], [0.16, 1.3, 1.1, null, null], [0.3, 0.1, -0.1, null, null], [0.42, -0.4, -0.3, null, null], [0.7, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.16, -1.1, -0.3, 0, 0, 1], [0.3, 1.5, 0.2, 0.6, 0, 1], [0.42, 1.2, 0.6, -0.6, 0, 1], [0.7, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.16, -0.12], [0.32, 0.18], [0.7, 0]], squash: [0.3, 0.2] },
  },
  // a pillow fight: a big round-house bonk
  bonk: {
    dur: 0.66, peak: 0.3,
    keys: [[0, ...R, null, null], [0.18, 2.1, 0.4, null, null], [0.3, 0.1, 0.1, null, null], [0.42, -0.6, -0.1, null, null], [0.66, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.18, -0.4, -0.9, 0, 0, 1], [0.3, 1.1, 0.9, 0, 0, 1], [0.42, 1.2, 1.1, 0, 0, 1], [0.66, 0, 0, 0, 0, 1]],
    body: { twist: [[0, 0], [0.18, 0.5], [0.32, -0.5], [0.66, 0]], squash: [0.3, 0.35] },
  },
  // an axe or a cleaver: raised over the head, a chop straight down in front
  chop: {
    dur: 0.72, peak: 0.3,
    keys: [[0, ...R, null, null], [0.2, 0.55, 2.6, null, null], [0.3, 0.1, -0.35, null, null], [0.44, 0.1, -0.45, null, null], [0.72, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.2, -0.8, 0.2, 0, 0, 1], [0.3, 1.6, 0.2, 0, 0, 1], [0.44, 1.7, 0.2, 0, 0, 1], [0.72, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.2, -0.16], [0.32, 0.26], [0.5, 0.2], [0.72, 0]], squash: [0.3, 0.45] },
  },
  // a hammer: wound right up behind, a big slam into the ground before you (the ground shakes)
  slam: {
    dur: 0.86, peak: 0.38,
    keys: [[0, ...R, null, null], [0.26, 0.9, 3.2, null, null], [0.38, 0.05, -0.6, null, null], [0.56, 0.05, -0.7, null, null], [0.86, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.26, -1.3, 0.1, 0, 0, 1], [0.38, 1.9, 0.15, 0, 0, 1], [0.56, 1.95, 0.15, 0, 0, 1], [0.86, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.26, -0.22], [0.4, 0.34], [0.6, 0.28], [0.86, 0]], hop: [0.04, 0.36, 0.22], squash: [0.38, 0.7] },
  },
  // a trident or a hook: drawn back at the hip, a jab straight out ahead
  thrust: {
    dur: 0.58, peak: 0.24,
    keys: [[0, ...R, null, null], [0.14, 2.3, -0.2, null, null], [0.24, 0.15, 0.08, null, null], [0.36, 0.15, 0.08, null, null], [0.58, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.14, 1.35, 0, 0, 0, 1], [0.24, 1.55, 0.15, 0, 0.12, 1], [0.36, 1.55, 0.15, 0, 0.12, 1], [0.58, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.14, -0.1], [0.24, 0.24], [0.58, 0]], squash: [0.24, 0.2] },
  },
  // a rake: both hands on it, a long sweep across the ground
  rake: {
    dur: 0.9, peak: 0.42,
    keys: [[0, ...R, ...R], [0.2, 0.7, 0.3, -0.3, 0.2], [0.42, -0.2, -0.45, 0.5, -0.4], [0.6, -0.3, -0.5, 0.6, -0.45], [0.9, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.2, 0.6, 0.9, 0, 0, 1], [0.42, 1.3, -0.4, 0, 0, 1], [0.6, 1.35, -0.6, 0, 0, 1], [0.9, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.42, 0.22], [0.9, 0]], twist: [[0, 0], [0.2, 0.3], [0.5, -0.3], [0.9, 0]] },
  },
  saw: {
    dur: 0.9, peak: 0.3,
    keys: [[0, ...R, null, null], [0.15, 0.4, -0.1, null, null], [0.3, 0.1, -0.15, null, null], [0.45, 0.4, -0.1, null, null], [0.6, 0.1, -0.15, null, null], [0.9, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.15, 1.45, 0.3, 0, 0, 1], [0.3, 1.45, 0.3, 0, 0.1, 1], [0.45, 1.45, 0.3, 0, 0, 1], [0.6, 1.45, 0.3, 0, 0.1, 1], [0.9, 0, 0, 0, 0, 1]],
    body: { squash: [0.3, 0.15] },
  },
  // a wand or a staff: a little lift, then a sharp flick of the tip at what's ahead
  cast: {
    dur: 0.6, peak: 0.24,
    keys: [[0, ...R, null, null], [0.14, 0.95, 1.7, null, null], [0.24, 0.3, 0.5, null, null], [0.38, 0.3, 0.42, null, null], [0.6, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.14, -0.7, -0.2, 0.6, 0, 1], [0.24, 1.3, 0.1, -0.4, 0, 1], [0.38, 1.15, 0.1, -0.4, 0, 1], [0.6, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.14, -0.06], [0.24, 0.14], [0.6, 0]], squash: [0.24, 0.18] },
  },
  // a flag, a glow stick, a sparkler: held up high and waved side to side
  wave: {
    dur: 1.1, peak: 0.3,
    keys: [[0, ...R, null, null], [0.16, 0.7, 2.4, null, null], [0.36, 1.2, 2.0, null, null], [0.56, 0.4, 2.2, null, null], [0.76, 1.2, 2.0, null, null], [1.1, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.16, 0, 0.1, 0, 0, 1], [0.36, 0, -0.55, 0, 0, 1], [0.56, 0, 0.55, 0, 0, 1], [0.76, 0, -0.55, 0, 0, 1], [0.92, 0, 0.3, 0, 0, 1], [1.1, 0, 0, 0, 0, 1]],
    body: { hop: [0.04, 0.3, 0.12], twist: [[0, 0], [0.36, 0.15], [0.56, -0.15], [0.76, 0.15], [1.1, 0]] },
  },
  fan: {
    dur: 0.9, peak: 0.25,
    keys: [[0, ...R, null, null], [0.15, -0.2, 0.35, null, null], [0.3, 0.25, 0.4, null, null], [0.45, -0.2, 0.35, null, null], [0.6, 0.25, 0.4, null, null], [0.9, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.15, 0.3, 0.2, 0.9, 0, 1], [0.3, 0.3, -0.3, 1.5, 0, 1], [0.45, 0.3, 0.2, 0.9, 0, 1], [0.6, 0.3, -0.3, 1.5, 0, 1], [0.9, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.3, -0.12], [0.9, 0]] },
  },
  // a sign: pumped up overhead, twice
  pump: {
    dur: 0.9, peak: 0.2,
    keys: [[0, ...R, null, null], [0.18, 0.9, 3.0, null, null], [0.34, 1.0, 1.2, null, null], [0.5, 0.9, 3.0, null, null], [0.9, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.18, 0, 0, 0, 0.08, 1], [0.34, 0, 0, 0, 0, 1], [0.5, 0, 0, 0, 0.08, 1], [0.9, 0, 0, 0, 0, 1]],
    body: { hop: [0.02, 0.22, 0.16], squash: [0.5, 0.25] },
  },
  // a ball: wound back, thrown ahead (it flies off, itemuse.js; a fresh one in the hand after)
  throw: {
    dur: 0.8, peak: 0.28,
    keys: [[0, ...R, null, null], [0.18, 1.9, 1.1, null, null], [0.28, 0.35, 0.45, null, null], [0.4, 0.15, 0.0, null, null], [0.8, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.27, 0, 0, 0, 0, 1], [0.28, 0, 0, 0, 0, 0], [0.62, 0, 0, 0, 0, 0], [0.8, 0, 0, 0, 0, 1]],
    body: { twist: [[0, 0], [0.18, 0.4], [0.3, -0.35], [0.8, 0]], lean: [[0, 0], [0.18, -0.1], [0.3, 0.2], [0.8, 0]], squash: [0.28, 0.3] },
  },
  // a coin or a skateboard: tossed up spinning and caught
  flip: {
    dur: 1.0, peak: 0.2,
    keys: [[0, ...R, null, null], [0.14, 0.6, 0.1, null, null], [0.22, 0.6, 0.6, null, null], [0.72, 0.6, 0.1, null, null], [0.8, 0.6, 0.0, null, null], [1.0, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1, 0], [0.2, 0, 0, 0, 0, 1, 0], [0.46, 0, 0, 0, 0.9, 1, 6.283], [0.74, 0, 0, 0, 0, 1, 12.566], [1.0, 0, 0, 0, 0, 1, 12.566]],
    body: { squash: [0.76, 0.3], lean: [[0, 0], [0.46, -0.12], [0.8, 0]] },
  },
  // a gem, an egg, a gift: held up high for all to see, a little turn in the light
  show: {
    dur: 1.0, peak: 0.3,
    keys: [[0, ...R, null, null], [0.24, 0.6, 3.4, null, null], [0.76, 0.6, 3.4, null, null], [1.0, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1, 0], [0.24, 0, 0, 0, 0.04, 1.15, 0], [0.76, 0, 0, 0, 0.04, 1.15, 6.283], [1.0, 0, 0, 0, 0, 1, 6.283]],
    spinAxis: "y",
    body: { hop: [0.05, 0.3, 0.2], squash: [0.3, 0.3] },
  },
  // a snow globe, a bell, a piggy bank: shaken hard beside the head
  shake: {
    dur: 0.9, peak: 0.22,
    keys: [[0, ...R, null, null], [0.14, 0.8, 1.2, null, null], [0.24, 0.8, 0.6, null, null], [0.34, 0.8, 1.2, null, null], [0.44, 0.8, 0.6, null, null], [0.54, 0.8, 1.2, null, null], [0.64, 0.8, 0.6, null, null], [0.9, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.14, 0, 0.3, 0, 0, 1], [0.24, 0, -0.3, 0, 0, 1], [0.34, 0, 0.3, 0, 0, 1], [0.44, 0, -0.3, 0, 0, 1], [0.54, 0, 0.3, 0, 0, 1], [0.64, 0, -0.3, 0, 0, 1], [0.9, 0, 0, 0, 0, 1]],
    body: { twist: [[0, 0], [0.24, 0.08], [0.44, -0.08], [0.64, 0.08], [0.9, 0]] },
  },
  // a drink or a snack: up to the mouth, tipped back, a happy squash after
  sip: {
    dur: 1.1, peak: 0.55,
    keys: [[0, ...R, null, null], [0.3, -0.35, 0.05, null, null], [0.72, -0.4, 0.2, null, null], [1.1, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.3, -0.25, 0.5, 0, 0, 1], [0.55, -0.45, 1.05, 0, 0, 1], [0.72, -0.45, 1.05, 0, 0, 1], [1.1, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.55, -0.16], [0.8, 0]], squash: [0.86, 0.4] },
  },
  // a plush: both arms round it, a big squeeze
  hug: {
    dur: 1.0, peak: 0.35,
    keys: [[0, ...R, ...R], [0.3, -0.2, -0.15, -0.2, -0.15], [0.7, -0.25, -0.15, -0.25, -0.15], [1.0, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.3, 0.2, 0.9, 0, 0, 1], [0.5, 0.2, 0.9, 0, 0, 0.88], [0.7, 0.2, 0.9, 0, 0, 1], [1.0, 0, 0, 0, 0, 1]],
    body: { squash: [0.35, 0.55], twist: [[0, 0], [0.4, 0.15], [0.6, -0.15], [1.0, 0]] },
  },
  // a squirt pistol, a bubble blaster: aimed out ahead, two shots with a kick
  shoot: {
    dur: 0.8, peak: 0.2,
    keys: [[0, ...R, null, null], [0.16, 0.1, 0.12, null, null], [0.22, 0.1, 0.3, null, null], [0.36, 0.1, 0.12, null, null], [0.42, 0.1, 0.3, null, null], [0.56, 0.1, 0.12, null, null], [0.8, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.16, 1.45, 0, 0, 0, 1], [0.22, 1.1, 0, 0, 0, 1], [0.36, 1.45, 0, 0, 0, 1], [0.42, 1.1, 0, 0, 0, 1], [0.56, 1.45, 0, 0, 0, 1], [0.8, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.22, -0.08], [0.3, 0], [0.42, -0.08], [0.8, 0]] },
  },
  // a bow: held out ahead, the other hand draws the string back to the cheek, and lets go
  bow: {
    dur: 1.0, peak: 0.58,
    keys: [[0, ...R, ...R], [0.22, 0.0, 0.22, -0.1, 0.25], [0.56, 0.0, 0.22, 1.2, 0.3], [0.62, 0.0, 0.22, 1.7, 0.35], [1.0, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.22, 0.1, 1.45, 0, 0, 1], [0.56, 0.1, 1.45, 0, 0, 1], [0.62, 0.25, 1.45, 0, 0, 1], [1.0, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.56, -0.08], [0.64, 0.06], [1.0, 0]], squash: [0.58, 0.2] },
  },
  // a guitar: swung across the belly, the neck in the other hand, two big strums
  strum: {
    dur: 1.2, peak: 0.36,
    keys: [[0, ...R, ...R], [0.2, 0.2, 0.15, -0.6, -0.1], [0.36, 0.15, -0.45, -0.6, -0.1], [0.52, 0.2, 0.15, -0.6, -0.1], [0.68, 0.15, -0.45, -0.6, -0.1], [0.9, 0.2, 0.1, -0.6, -0.1], [1.2, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.2, 0.4, 1.25, 0, 0, 1], [0.9, 0.4, 1.25, 0, 0, 1], [1.2, 0, 0, 0, 0, 1]],
    body: { hop: [0.34, 0.5, 0.1], lean: [[0, 0], [0.36, -0.14], [0.6, 0.05], [0.7, -0.14], [1.2, 0]], squash: [0.68, 0.3] },
  },
  // a controller or a laptop: both hands on it in front, button mashing
  tap: {
    dur: 1.0, peak: 0.3,
    keys: [[0, ...R, ...R], [0.2, -0.05, -0.25, -0.05, -0.25], [0.3, -0.05, -0.35, -0.05, -0.2], [0.4, -0.05, -0.2, -0.05, -0.35], [0.5, -0.05, -0.35, -0.05, -0.2], [0.6, -0.05, -0.2, -0.05, -0.35], [0.76, -0.05, -0.25, -0.05, -0.25], [1.0, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.2, 0.9, 0.5, 0, 0, 1], [0.76, 0.9, 0.5, 0, 0, 1], [1.0, 0, 0, 0, 0, 1]],
    body: { hop: [0.55, 0.75, 0.12], lean: [[0, 0], [0.3, 0.12], [0.76, 0.12], [1.0, 0]] },
  },
  // a phone: held up high for a selfie, a flash
  selfie: {
    dur: 1.0, peak: 0.42,
    keys: [[0, ...R, null, null], [0.28, -0.2, 1.3, null, null], [0.7, -0.2, 1.3, null, null], [1.0, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.28, -0.5, 0.4, 2.6, 0, 1], [0.7, -0.5, 0.4, 2.6, 0, 1], [1.0, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.4, -0.1], [1.0, 0]], squash: [0.42, 0.25] },
  },
  // a tin-can phone: held to the ear, a chat
  talk: {
    dur: 1.0, peak: 0.3,
    keys: [[0, ...R, null, null], [0.26, 0.5, 1.5, null, null], [0.74, 0.5, 1.5, null, null], [1.0, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.26, 0, -0.4, 0, 0, 1], [0.74, 0, -0.4, 0, 0, 1], [1.0, 0, 0, 0, 0, 1]],
    body: { twist: [[0, 0], [0.3, 0.2], [0.5, -0.1], [0.74, 0.2], [1.0, 0]] },
  },
  // a spyglass or binoculars: up to the eye, a look round
  look: {
    dur: 1.2, peak: 0.3,
    keys: [[0, ...R, ...R], [0.28, -0.3, 0.45, -0.3, 0.45], [0.92, -0.3, 0.45, -0.3, 0.45], [1.2, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.28, 0, 0, -1.5, 0, 1], [0.92, 0, 0, -1.5, 0, 1], [1.2, 0, 0, 0, 0, 1]], // (it lies along the arm: turned to point ahead)
    body: { twist: [[0, 0], [0.3, 0], [0.55, 0.35], [0.8, -0.35], [1.0, 0], [1.2, 0]] },
  },
  // a map: unrolled before the face in both hands, turned to read, a look up and round
  read: {
    dur: 1.2, peak: 0.4,
    keys: [[0, ...R, ...R], [0.26, -0.15, 0.05, -0.15, 0.05], [0.94, -0.15, 0.05, -0.15, 0.05], [1.2, ...R, ...R]],
    item: [[0, 0, 0, 0, 0, 1], [0.26, 0.25, 0, 3.14, 0, 1], [0.94, 0.25, 0, 3.14, 0, 1], [1.2, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.4, 0.12], [0.9, 0.12], [1.2, 0]], twist: [[0, 0], [0.6, 0.12], [0.8, -0.12], [1.2, 0]] },
  },
  // a paint brush: three quick dabs ahead, the paint flying
  paint: {
    dur: 0.9, peak: 0.2,
    keys: [[0, ...R, null, null], [0.14, 0.4, 0.5, null, null], [0.2, 0.0, 0.1, null, null], [0.34, 0.5, 0.6, null, null], [0.4, -0.1, 0.2, null, null], [0.54, 0.4, 0.4, null, null], [0.6, 0.1, 0.0, null, null], [0.9, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.14, 0.4, 0, 0, 0, 1], [0.2, 1.3, 0, 0, 0, 1], [0.34, 0.4, 0, 0, 0, 1], [0.4, 1.3, 0, 0, 0, 1], [0.54, 0.4, 0, 0, 0, 1], [0.6, 1.3, 0, 0, 0, 1], [0.9, 0, 0, 0, 0, 1]],
    body: { squash: [0.6, 0.2] },
  },
  // a parasol or a lasso: up over the head, twirled round
  twirl: {
    dur: 1.1, peak: 0.3,
    keys: [[0, ...R, null, null], [0.22, 0.6, 3.0, null, null], [0.86, 0.6, 3.0, null, null], [1.1, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1, 0], [0.22, 0, 0, 0, 0, 1, 0], [0.86, 0, 0, 0, 0, 1, 12.566], [1.1, 0, 0, 0, 0, 1, 12.566]],
    spinAxis: "y",
    body: { hop: [0.2, 0.5, 0.14], twist: [[0, 0], [0.86, 0.6], [1.1, 0]] },
  },
  // a shield: raised before you, then shoved out (a bash)
  block: {
    dur: 0.72, peak: 0.34,
    keys: [[0, ...R, null, null], [0.16, -0.2, 0.25, null, null], [0.34, -0.25, 0.12, null, null], [0.5, -0.25, 0.12, null, null], [0.72, ...R, null, null]],
    item: [[0, 0, 0, 0, 0, 1], [0.16, 0, 0.1, 1.4, 0, 1], [0.34, 0.15, 0.1, 1.4, 0.04, 1], [0.5, 0.15, 0.1, 1.4, 0.04, 1], [0.72, 0, 0, 0, 0, 1]],
    body: { lean: [[0, 0], [0.16, -0.08], [0.34, 0.22], [0.72, 0]], squash: [0.34, 0.3] },
  },
};

/** A wardrobe GLB's type id from its url (/models/wardrobe/243.glb), else null. */
export function typeOfUrl(url) {
  const m = /\/wardrobe\/(\d+)\.glb(?:$|\?)/.exec(String(url ?? ""));
  return m ? Number(m[1]) : null;
}
/** The piece's kind, or null when it isn't a hand piece we know. */
export const kindOf = (typeId) => HELD[typeId] ?? null;
/** The kind's spec, by type id (null for none). */
export const heldOf = (typeId) => KIND[HELD[typeId]] ?? null;
/** The animation code others see while you use the piece in that hand (game/meta/world.mjs ANIMS "use", "useL"). */
export const USE_ANIM = { R: 105, L: 106 };
export const useCodeOf = (hand) => (hand === "L" ? USE_ANIM.L : USE_ANIM.R);
/** How long a code is held so a snapshot sees it (s), and how soon a piece can be used again (s). */
export const USE_HOLD = 0.4;
export const useCooldown = (move) => Math.max(0.45, (MOVES[move]?.dur ?? 0.6) * 0.8);

/** A key list's value at t (smooth between keys; a null column leaves the value null). */
export function sampleKeys(keys, t, col, out = null) {
  const n = keys.length;
  if (!n) return out;
  if (t <= keys[0][0]) return keys[0][col] ?? out;
  for (let i = 1; i < n; i++) {
    const b = keys[i];
    if (t > b[0]) continue;
    const a = keys[i - 1], va = a[col], vb = b[col];
    if (va == null || vb == null) return vb ?? va ?? out;
    const k = (t - a[0]) / Math.max(1e-4, b[0] - a[0]), s = k * k * (3 - 2 * k);
    return va + (vb - va) * s;
  }
  return keys[n - 1][col] ?? out;
}
