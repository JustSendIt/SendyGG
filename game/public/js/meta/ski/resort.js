// The mountains round the world as ground, and the Sendy Ski Resort carved into them (UNIVERSE.md §4 "The
// mountains and the ski resort"). Pure maths: no three.js and no DOM. The 3D client (ski/*.js, mountains.js)
// and the server (game/meta/ski.mjs) both read it, so both stand on the same snow, see the same gates and
// score a trick the same way.
//
// The resort has its own frame: `a` across the face (metres, + to the east of the lifts) and `d` out from the
// shore (metres; skiing downhill is going toward smaller d, toward the islands). Its face is a crest whose
// height and steepness change across `a`, from the gentle greens in the west to the summit and the experts'
// cliffs and chutes in the east; each trail is a corridor down it (groomed, flattened across, free of trees),
// with its features (kickers, cliff bands, chutes, moguls) added along it. Rails and boxes are objects, not
// ground. Outside the resort the three ranges (terrain.js) are ground too, every one of them.
//
//   const M = mountainsOf(skyDoc); M.heightAt(x, z); M.normalAt(x, z, out); M.trailAt(x, z); M.course; M.lifts
import { BASE, BEACH, GROW, LAYERS, layerGrid, layerHeight, noiseAt, polarWith, sandOf, shoreWith, smooth, WEST } from "../terrain.js";
import { quadSite } from "../atv/site.js";
import { normalizeHex } from "../../hex.js";
import { TRACK } from "../circuit/track.js";
import { pin as clamp, lerp } from "../../helpers.js";

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** The resort's place and shape (metres). */
export const RESORT = {
  bearing: 10 * DEG, // from the islands' centre out to it (x, z): north-east of Send Town
  shore: 640, // its d = 0: where the near range rises from the sea
  a0: -460, a1: 460, d0: -60, d1: 520, // its footprint in its own frame
  blend: 90, // metres it takes to melt into the ranges round it
  base: 6, // the plaza's height
  plaza: [12, 92], // d: the flat apron (the lodge, the lift bases, the gondola)
  ridge: 448, // d: the crest
  runIn: 25, // m over which the plaza's flat bends into the face
  sink: 45, // m the ranges' own meshes sit under the resort's snow (deeper than its tallest cliff and the grown faces' bends, so no rock pokes through)
};
// the snow's mesh spacing by quality tier (ski/scene.js), and the finer patches where the ground turns sharply
const SNOW_STEP = { 3: 3, 2: 4.2, 1: 5 }; // (the grown faces: GROW below)

// the crest's height across the face (a → m) and how the face bends (1: a steady grade; more: steeper near the top)
const TOP = [[-560, 40], [-440, 58], [-360, 66], [-285, 96], [-238, 110], [-185, 118], [-115, 126], [-45, 145], [25, 190], [140, 190], [210, 186], [290, 182], [360, 160], [440, 110], [560, 60]];
const BEND = [[-560, 1.1], [-360, 1.1], [-285, 1.05], [-115, 1.05], [-45, 1.1], [25, 1.25], [80, 1.3], [145, 1.5], [210, 1.4], [290, 1.5], [440, 1.2], [560, 1.1]];
/** A table's value at x: flat at each point, smooth between (the zones' plateaus). */
function table(T, x) {
  if (x <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) {
    if (x <= T[i][0]) {
      const [x0, y0] = T[i - 1], [x1, y1] = T[i];
      const k = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * k * k * (3 - 2 * k);
    }
  }
  return T[T.length - 1][1];
}
/** 0 → 0 with a zero slope, then a slope of 1 past `w` (a soft corner). */
const softRamp = (u, w) => (u <= 0 ? 0 : u >= w ? u - w / 2 : (u * u) / (2 * w));

// --- the trails --------------------------------------------------------------------------------------------------
/** Difficulty → how it's marked (the signs' shapes and the edge stakes' colours). */
export const KINDS = {
  green: { label: "Green", sign: "●", color: "#2fd16b", order: 0 },
  blue: { label: "Blue", sign: "■", color: "#2f8bff", order: 1 },
  black: { label: "Black", sign: "◆", color: "#16121f", order: 2 },
  double: { label: "Double black", sign: "◆◆", color: "#16121f", order: 3 },
  park: { label: "Terrain park", sign: "▬", color: "#ff8a1f", order: 1.5 },
  race: { label: "Race course", sign: "⚑", color: "#9ee81f", ui: "#f4f6f0", order: 1.7 }, // (green on the mountain, white in the HUD)
  pipe: { label: "Superpipe", sign: "∪", color: "#ff8a1f", order: 1.6 },
  // Sendy's Shredlands' (mountain bikes, not skis)
  flow: { label: "Flow trail (bikes)", sign: "〰", color: "#2f8bff", order: 6 },
  jumps: { label: "Jump line (bikes)", sign: "⌒", color: "#ff8a1f", order: 6.5 },
  dh: { label: "Downhill (bikes, experts)", sign: "◆", color: "#16121f", order: 7 },
  cliffs: { label: "Cliffs (experts only)", sign: "◆◆", color: "#16121f", order: 4 },
  chutes: { label: "Chutes (experts only)", sign: "◆◆", color: "#16121f", order: 5 },
};
// pts: the centreline in (a, d), top first; w: the groomed core's width; sh: the shoulder it melts over;
// flat: how much of the face's tilt across it is cut away (1: a level bench, like a road across the face)
export const TRAILS = [
  { id: "sendy-street", name: "Sendy Street", kind: "green", pts: [[-362, 446], [-356, 320], [-348, 200], [-344, 96]], w: 46 },
  { id: "send-park", name: "Send Park", kind: "park", pts: [[-285, 430], [-285, 98]], w: 54, flat: 0.9, park: true },
  { id: "lime-line", name: "Lime Line", kind: "blue", pts: [[-186, 446], [-172, 340], [-196, 230], [-182, 96]], w: 40 },
  { id: "send-cup", name: "Send Cup Slalom", kind: "race", pts: [[-115, 434], [-115, 96]], w: 42, flat: 0.9 },
  { id: "neon-glide", name: "Neon Glide", kind: "blue", pts: [[-45, 446], [-52, 300], [-40, 96]], w: 36 },
  { id: "rocket-ridge", name: "Rocket Ridge", kind: "black", pts: [[80, 446], [86, 260], [78, 96]], w: 34 },
  { id: "send-wall", name: "Send Wall", kind: "double", pts: [[145, 446], [145, 214]], w: 28, moguls: true },
  { id: "the-drop", name: "The Drop", kind: "cliffs", pts: [[210, 446], [212, 206]], w: 40, cliffs: [[62, 8], [124, 11], [188, 6]] },
  { id: "glitch-chutes", name: "Glitch Chutes", kind: "chutes", pts: [[292, 446], [292, 292]], w: 70, sh: 10, flat: 0, chutes: [-22, 0, 22] },
  { id: "lodge-way", name: "Lodge Way", kind: "blue", pts: [[330, 300], [282, 214], [204, 160], [124, 122], [62, 98]], w: 28, flat: 1 },
];
// the park's kickers [s from the top, size, l across] and its rails and boxes [s, length, l, kind, profile]. A kicker:
// its lip's height (H) at the end of its ramp (L), a table (T), the landing falling away over D, its half-width. XXL is
// a big-air booter: the Send X Park's (a long inrun into a 7 m lip, three seconds and more in the air), its landing hill
// dug E m below the slope (a long steep landing, so a wide range of speeds comes down on it) and its runout rising back
// to the slope over R m (gently: no second lip where it meets the slope). SL: a slopestyle booter, the same build smaller
// (BT and BD: a bike park's dirt jumps: a tabletop, and a double, its lip and landing apart over a G m gap dug 1.2 m
// down; a bike's own lips are short and steep)
export const KICKERS = { BT: { H: 1.5, L: 3.4, T: 4, D: 6, hw: 2.6, side: 4.5 }, BD: { H: 1.9, L: 3.8, G: 4.5, T: 0, D: 6.5, hw: 2.6, side: 4.5 }, S: { H: 1.2, L: 4.5, T: 2, D: 8, hw: 3 }, M: { H: 2.2, L: 6.5, T: 4, D: 13, hw: 3.5 }, L: { H: 3.4, L: 8.5, T: 7, D: 18, hw: 4 }, XL: { H: 4.6, L: 10, T: 10, D: 24, hw: 4.5 }, SL: { H: 4, L: 14, T: 8, D: 70, E: 14, R: 70, hw: 8 }, XXL: { H: 7, L: 20, T: 14, D: 110, E: 22, R: 90, hw: 6 } };
/** How far a kicker reaches down its trail from its ramp's foot (m). */
export const kickerLen = (K) => K.L + (K.G ?? 0) + K.T + K.D + (K.R ?? 0);
// a bike trail's berms (banked turns: its banking per unit of its turn, at most `max`, eased in over `ease` m) and its
// rollers (bumps you pump through: height, wavelength); a downhill's rock garden (how rough, how big its rocks are)
export const BERM = { k: 22, max: 0.75, ease: 10, roller: [0.45, 15] };
export const ROCKS = { h: 0.45, size: 2.2 };
// a rail's or a box's shape along it: `down` with the slope (on just over the snow, off higher), `flat` level (off the
// end high over the falling snow), `kink` level then down then level, `rainbow` an arch, `gap` held up a metre clear of
// the snow (you hop onto it)
export const RAIL_PROFILES = ["down", "flat", "kink", "rainbow", "gap"];
// the Send X Superpipe's cross-section: a flat bottom, a transition (a circle's arc of radius R) up its walls to `max`
// (radians off level, near vertical), the deck at its top; dug into the trail, coming in over `ends` m at the top and
// out at the bottom
export const PIPE = { flat: 18, R: 8, max: (80 * Math.PI) / 180, ends: 45 };
/** The pipe's depth profile across it (|l| from its middle, m): metres up from its floor; its walls' height at the deck. */
export function pipeProfile(al) {
  const X = PIPE.R * Math.sin(PIPE.max), H = PIPE.R * (1 - Math.cos(PIPE.max)), u = al - PIPE.flat / 2;
  return u <= 0 ? 0 : u >= X ? H : PIPE.R - Math.sqrt(PIPE.R * PIPE.R - u * u);
}
export const PIPE_WALL = PIPE.R * (1 - Math.cos(PIPE.max)); // m from the floor to the deck
export const PIPE_HALF = PIPE.flat / 2 + PIPE.R * Math.sin(PIPE.max); // m from its middle to the top of a wall
export const PARK = {
  trail: "send-park",
  kickers: [[40, "S", -13], [44, "S", 13], [96, "M", 0], [150, "L", -9], [214, "XL", 6], [272, "M", -13]],
  rails: [[70, 14, 15, "box"], [124, 16, -15, "rail"], [186, 18, 16, "rail"], [246, 14, -17, "box"]],
};
// the Send Cup's gates: [s from the top, l across]; start and finish lines at s, across ±half
export const COURSE = { id: "send-cup", trail: "send-cup", start: { s: 12, half: 9 }, finish: { s: 292, half: 21 }, first: 24, every: 12.5, gates: 20, swing: 5.2, width: 4.6, penaltyMs: 2000, maxMs: 180_000 };
// the chairlifts: [a, d] at the bottom and the top
export const LIFTS = [
  { id: "summit-express", name: "Summit Express", base: [25, 104], top: [25, 438], color: "#c6f000" },
  { id: "bunny-chair", name: "Bunny Chair", base: [-238, 104], top: [-238, 436], color: "#9ee81f" },
];
// how every chairlift is built and runs (metres, m/s, s): its rope's half-gauge (each side's offset from the centre line),
// its height over the snow at the terminals and (at least) at the towers, how far a seat hangs under it and a rider's
// skis under the seat (or a board hanging from one foot, which reaches lower), the sag per metre of span, the terminals'
// speed (detachable chairs slow to load), how far a terminal's zone reaches, where you load past the bottom wheel, the
// metres between chairs, the skis' clearance out on the line. Each lift's own line speed makes the ride up `ride` s
// long: 30 s for a lift `rideLen[0]` m long or shorter, 60 s for one `rideLen[1]` m or longer, in proportion between;
// the chairs pick up speed out of a terminal (and ease into one) at `accel` m/s²
export const LIFT = { gauge: 1.7, station: 2.9, tower: 9.5, hang: 2.3, legs: 1.45, sag: 0.012, slow: 1.3, zone: 10, load: 3, spacing: 42, clear: 0.5, ride: [30, 60], rideLen: [600, 1000], accel: 2.2 };
/** How long the ride up a lift `len` m long takes (s): LIFT.ride, by its length. */
export const liftRideTime = (len) => LIFT.ride[0] + (LIFT.ride[1] - LIFT.ride[0]) * clamp((len - LIFT.rideLen[0]) / (LIFT.rideLen[1] - LIFT.rideLen[0]), 0, 1);
// the unloading deck at every lift's top (metres from the top station in its area's frame: back across the line, out to
// the unloading side, down the face, up toward the crest, and the melt into the snow round it): a level, groomed shelf
// you glide onto off the chair, then push off from to the run you want, as at a real lift
export const DECK = { back: 5, side: 26, down: 12, up: -1, blend: 14, off: [8.5, -3], glide: 2.6 }; // (off: where you step off, out past the canopy and the operator's hut)
// a summer area's start: the grass at the foot of its hill, from `below` m under its lifts' bottom stations (where the
// flat run-in off the plaza has bent into the climb) to `above` m over them: there, and only there, your bike goes on
export const BIKE_START = { below: 12, above: 14 };
// the Sky Gondolas: a line from the Send Town Sky Port (by the Launchpad) to every ski area's Sky Dock (its plaza's
// `gondola` spot), and back down (ski/scene.js builds them over the town and the sea, ski/index.js rides them)
export const GONDOLAS = [
  { id: "send-express", name: "Send Express", area: "send-summit", color: "#00e5ff", dock: "Summit Sky Dock" },
  { id: "neon-noodle", name: "Neon Noodle", area: "neon-bowl", color: "#9ee81f", dock: "Bowl Sky Dock" },
  { id: "glitch-glider", name: "Glitch Glider", area: "glacier-glitch", color: "#9fe0ff", dock: "Glacier Sky Dock" },
  { id: "comet-cruiser", name: "Comet Cruiser", area: "comet-ridge", color: "#ffe14a", dock: "Comet Sky Dock" },
  { id: "sunset-sky-ride", name: "Sendy's Sunset Sky Ride", area: "sunset-slopes", color: "#ff9a3c", dock: "Sunset Sky Dock" },
  { id: "thunder-rocket", name: "Shred Rocket", area: "thunder-wall", color: "#ffffff", dock: "Shredlands Sky Dock" },
];
// the Sky Port's bays (m over the ground, out from its pylon: far enough that two lines' cabins rounding their wheels
// never meet, 50° apart at the closest), each line's rope pair's half-gauge (two cabins pass with room between), how
// far a cabin's floor hangs under its rope and a seated rider's seat, the cabin's own outer half-width, half-depth and
// height inside (cabin.js: a Sendling in every piece it wears sits inside it, the owner, 2026-12-06), and `reach` its
// widest half (its ski rack); how clear of anything under it a cabin keeps, the terminals' speed and how far their slow
// zone reaches, the metres between cabins, and the rope's height at a dock. Each line runs its own speed so the ride
// takes `ride` s (45 s for a line `rideLen[0]` m long or shorter, 60 s at most, for one `rideLen[1]` m or longer), the
// cabins picking up speed out of a station (and easing into one) at `accel` m/s²
export const SKY_PORT = { name: "Send Town Sky Port", height: 25, radius: 10, gap: 2.0, floor: 4.05, seat: 3.27, cabin: { w: 1.62, d: 2.0, h: 2.7, reach: 1.77 }, clear: 2.5, slow: 1.5, zone: 9, spacing: 110, dockRope: 5.45, ride: [45, 60], rideLen: [600, 1600], accel: 1.6 };
/**
 * Where the Sky Port stands in a world (layout.js / layout-spiral.js), and where its gondolas come home (`town`): in Send
 * Town 15 m off the Launchpad toward Send Summit's Sky Dock, its bays SKY_PORT.radius round its pylon; in a world with a
 * palace in the middle (Sendy Universe's spiral) the palace's Ascension Deck, where everyone arrives (from its foot a
 * line ran into the palace): a bay for each line just past the Deck's rail (`bayR` from its middle: a cabin round its
 * wheel clears the rail), a cabin's floor
 * level with the Deck. (y: the pylon's foot, its bays SKY_PORT.height over it.)
 */
export function skyPortOf(layout, summitDock) {
  const deck = layout.palace?.deck ?? null;
  if (deck) return { x: deck.x, z: deck.z, y: deck.y + SKY_PORT.floor - SKY_PORT.height, deck, bayR: deck.r + SKY_PORT.gap + SKY_PORT.cabin.reach + 0.45, town: { name: "Crystal Palace", port: "Crystal Palace Sky Port", where: "on the Ascension Deck" } };
  const lp = layout.launchpad, d = Math.hypot(summitDock.x - lp.x, summitDock.z - lp.z) || 1;
  return { x: lp.x + ((summitDock.x - lp.x) / d) * 15, z: lp.z + ((summitDock.z - lp.z) / d) * 15, y: 0, deck: null, bayR: SKY_PORT.radius, town: { name: "Send Town", port: SKY_PORT.name, where: "by Town Center" } };
}
/**
 * Send Summit's Sky Dock { x, z } (mountainsOf's M.plaza.gondola) from sky.json's island `bounds`, without building the
 * mountains: where skyPortOf looks for the Sky Port off the Launchpad, for code that has no mountains (the quirks).
 */
export function summitDock([bx0, bz0, bx1, bz1]) {
  return skyDockOf(AREAS[0], [(bx0 + bx1) / 2, (bz0 + bz1) / 2]);
}
/** An area's Sky Dock { x, z } round the islands' centre [cx, cz] (sky.json bounds' middle), without the mountains. */
function skyDockOf(A, [cx, cz]) {
  const b = A.bearing * DEG, [a, d] = A.spots.gondola, r = A.shore + d;
  return { x: cx + Math.cos(b) * r - Math.sin(b) * a, z: cz + Math.sin(b) * r + Math.cos(b) * a };
}
/**
 * The boarding gates in the Ascension Deck's railing (the owner, 2026-12-07: "make entrances to the gondolas in the
 * railings on the ascension deck so users know they can enter the gondolas"): one in each line's way out, where its
 * bay's wheel stands past the rail. For each line: its id, `b` its bearing from the Deck's middle (degrees clockwise
 * from north, as palace.js has it), `half` the opening's half-width (degrees, at the rail) and `w` its width (m). The
 * palace leaves the rail open there (palace.js); the gate, its sign and mat, the platform out to the cabins and the
 * E to ride are the gondolas' (scene.js, index.js).
 */
export const DECK_GATE = { w: 2.8, rail: 0.4 };
export function deckGates(deck) {
  const rr = deck.r - DECK_GATE.rail;
  return GONDOLAS.map((G) => {
    const dk = skyDockOf(AREAS.find((A) => A.id === G.area), [deck.x, deck.z]);
    const b = (((Math.atan2(dk.x - deck.x, -(dk.z - deck.z)) * 180) / Math.PI) % 360 + 360) % 360;
    return { id: G.id, b, half: ((DECK_GATE.w / 2 / rr) * 180) / Math.PI, w: DECK_GATE.w };
  });
}
/** How long a Sky Gondola ride along a line `len` m long takes (s): SKY_PORT.ride, by its length, never over a minute. */
/**
 * Over the Send Sky Circuit (circuit/track.js; the owner, 2026-12-06: "make sure the gondola does not pass through the
 * race track"): the height a Sky Gondola cabin's floor must keep over (x, z), or -Infinity off it. Over the deck and its
 * barriers (with `side` m to spare each side) its floor clears the deck as banked by `car` m, a car flying off a crest;
 * over the garage's apron, the garage's roof by `roof`. No tower stands where this is set (scene.js gondolaRope).
 */
export const TRACK_CLEAR = { car: 8, side: 8, roof: 4 };
const nearTrack = {};
export function overTrack(x, z) {
  const T = TRACK, n = T.nearest(x, z, -1, nearTrack);
  if (n.i < 0) return -Infinity;
  const off = Math.abs(n.off), ap = T.apron;
  if (off <= T.half + TRACK_CLEAR.side) return n.y + off * Math.abs(Math.tan(n.bank)) + 1.1 + TRACK_CLEAR.car;
  if (ap.garage && n.s >= ap.s0 - TRACK_CLEAR.side && n.s <= ap.s1 + TRACK_CLEAR.side && n.off * ap.side <= T.half + ap.depth + TRACK_CLEAR.side) return ap.y + ap.garage.h + TRACK_CLEAR.roof;
  return -Infinity;
}
/**
 * A Sky Gondola line's rope from its bay to its dock (scene.js builds and draws it, the tests sweep it), held clear of
 * what's under it. `topAt(x, z)`: the highest thing there; `islandAt(x, z)`: no tower stands on an island; `over(x, z)`:
 * a height a cabin's floor must clear there, and no tower either (overTrack). A line from a low bay (Send Town's Sky
 * Port) climbs to a tall first tower just past the last island it crosses, high enough that a cabin's floor clears every
 * roof and tree under it, then spans the sea to the dock (another tower where a span would sag too low: over the sea or
 * the mountains, never on an island or the track); one from a palace's Deck (`high`) starts high over its city: no first
 * tower. Returns { L, N, at(i), ux, uz, wx, wz, sup: [{ h, y, tower }], ropeAt(h), need, island, keep }.
 */
export function gondolaRope({ bay, dock, topAt, islandAt, over = () => -Infinity, high = false }) {
  const SP = SKY_PORT, sagOf = (span) => 0.012 * span;
  let ux = dock.x - bay.x, uz = dock.z - bay.z;
  const L = Math.hypot(ux, uz);
  (ux /= L), (uz /= L);
  const wx = -uz, wz = ux; // across the line: the outbound cable is +gap this way
  // what's under the line every 4 m (across both cables and a cabin's width), and how high the rope has to be there
  const N = Math.ceil(L / 4), need = new Float32Array(N + 1), island = new Uint8Array(N + 1), keep = new Uint8Array(N + 1);
  const across = SP.gap + SP.cabin.reach;
  for (let i = 0; i <= N; i++) {
    const h = (L * i) / N, x = bay.x + ux * h, z = bay.z + uz * h;
    let top = -Infinity, floor = -Infinity;
    for (const o of [-across, -SP.gap, 0, SP.gap, across]) {
      top = Math.max(top, topAt(x + wx * o, z + wz * o));
      floor = Math.max(floor, over(x + wx * o, z + wz * o));
    }
    // (in a terminal's last 16 m the cabins come down to its deck to load: that's where they're meant to be low)
    need[i] = Math.max(h < 16 || h > L - 16 ? -Infinity : top + SP.floor + SP.clear, floor + SP.floor + 0.25);
    island[i] = islandAt(x, z) ? 1 : 0;
    keep[i] = floor > -Infinity ? 1 : 0;
  }
  const at = (i) => (L * i) / N;
  const sup = [{ h: 0, y: bay.y }, { h: L, y: dock.y }];
  const ropeAt = (h) => {
    let i = 1;
    while (i < sup.length - 1 && sup[i].h < h) i++;
    const a = sup[i - 1], b = sup[i], k = Math.min(1, Math.max(0, (h - a.h) / (b.h - a.h)));
    return a.y + (b.y - a.y) * k - sagOf(b.h - a.h) * 4 * k * (1 - k);
  };
  // the first tower, just past the last island the line crosses on its way out: tall enough to carry it over all of them
  let iSea = -1;
  for (let i = N - 1; i > 0 && iSea < 0; i--) if (island[i] && at(i) < L * 0.6) iSea = i + 1;
  if (iSea < 0) for (let i = Math.ceil(30 / (L / N)); i <= N - 5 && iSea < 0; i++) if (!island[i] && !island[i + 1] && !island[i + 2]) iSea = i;
  while (iSea > 0 && iSea < N && keep[iSea]) iSea++; // (never on the track)
  if (iSea > 0 && iSea < N && !high) {
    const h1 = Math.min(L - 40, at(iSea) + 10);
    let T = 28;
    for (let i = 1; i <= N && at(i) < h1; i++) {
      const k = at(i) / h1, sg = sagOf(h1) * 4 * k * (1 - k);
      T = Math.max(T, (need[i] + sg - bay.y * (1 - k)) / k);
    }
    sup.splice(1, 0, { h: h1, y: T, tower: true });
  }
  // then wherever a span still dips too low: a tower where it dips most (over the sea or the mountains, off the track)
  for (let pass = 0; pass < 16; pass++) {
    let worst = 0, wi = -1;
    for (let i = 0; i <= N; i++) {
      const short = need[i] - ropeAt(at(i));
      if (short > worst) (worst = short), (wi = i);
    }
    if (wi < 0) break;
    let ti = -1;
    for (let d = 0; d < 24 && ti < 0; d++) for (const j of [wi - d, wi + d]) if (j > 0 && j < N && !island[j] && !keep[j] && ti < 0) ti = j;
    if (ti < 0) {
      // over an island (or the track) with no sea or mountain near to stand a tower on: the span's towers stand taller
      let k = 1;
      while (k < sup.length - 1 && sup[k].h < at(wi)) k++;
      const ends = [sup[k - 1], sup[k]].filter((p) => p.tower);
      if (!ends.length) break;
      for (const p of ends) p.y += worst + 2;
      continue;
    }
    const h = at(ti), y = Math.max(need[ti], need[wi]) + 2 + sagOf(60); // (as tall as the dip it's there for: a track it stands off)
    const near = sup.find((p) => p.tower && Math.abs(p.h - h) < 20);
    if (near) near.y = Math.max(near.y + 1, y); // (one tower there already: it stands taller)
    else sup.push({ h, y, tower: true }), sup.sort((p, q) => p.h - q.h);
  }
  return { L, N, at, ux, uz, wx, wz, sup, ropeAt, need, island, keep };
}
export const gondolaRideTime = (len) => SKY_PORT.ride[0] + (SKY_PORT.ride[1] - SKY_PORT.ride[0]) * clamp((len - SKY_PORT.rideLen[0]) / (SKY_PORT.rideLen[1] - SKY_PORT.rideLen[0]), 0, 1);
// what stands on the plaza (a, d): the lodge, where the gondola from Send Town arrives and leaves
export const PLAZA = { lodge: [-96, 52], arrive: [-60, 34], gondola: [-34, 24], board: [-128, 86] };
// the base lodges (the Sendy Ski Lodge's A-frame, a little smaller): two at the foot of every area's hill, each on the
// plaza below one of its lifts' bottom stations ([a, d, the lift it's named after]), clear of the trails' run-outs,
// the Sky Dock and its line, the gear hut and its racks, and the sea (Send Summit's second is its Lodge: PLAZA.lodge).
// Its glass front and deck look up the mountain to the lifts; you go in (E: the gear) at its door on the deck's side.
export const LODGE = { W: 18, D: 13, H: 11 }; // (the Sendy Ski Lodge's: 22 × 16 × 13)

// --- the ski areas round the ring ----------------------------------------------------------------------------------
// Send Summit (above) is the first; five more stand round the ring of mountains, each in its own frame and with its own
// face (`top`: the crest's height across it, `bend`: how it steepens near the top), its trails spread over the grades
// (a trail carries its own features: a park's kickers and rails, cliffs, chutes, moguls), two chairlifts, and a plaza by
// the sea with a gear hut and a Sky Gondola kiosk home to Send Town. Their footprints never meet (the tests hold it).
const SMALL = { shore: 640, a0: -200, a1: 200, d0: -60, d1: 380, blend: 50, base: 6, plaza: [12, 64], ridge: 360, runIn: 25, trees: 1100, treeline: 165 };
const SPOTS = { hut: [-128, 34], arrive: [-30, 30], gondola: [40, 22], board: [140, 40] };
export const AREAS = [
  { id: "send-summit", name: "Send Summit", blurb: "The Lodge, the Send Cup, every grade from Sendy Street to The Drop", say: "Every grade", ...RESORT, bearing: 10, top: TOP, bend: BEND, trees: 2600, treeline: 172, trails: TRAILS, lifts: LIFTS, spots: PLAZA, lodge: true, lodges: [[-230, 64, "bunny-chair"]], clear: [[-150, -40, -Infinity, 128]] },
  {
    id: "neon-bowl", name: "Neon Bowl", blurb: "Blues and blacks round a glowing bowl, and a cliff band", say: "Blues, blacks", bearing: 83, ...SMALL, spots: SPOTS, lodges: [[-98, 44, "bowl-lift"], [108, 44, "neon-chair"]],
    top: [[-260, 70], [-150, 95], [-95, 120], [-40, 152], [60, 156], [108, 150], [155, 158], [260, 80]],
    bend: [[-260, 1.1], [-150, 1.1], [-40, 1.2], [60, 1.2], [155, 1.3], [260, 1.1]],
    trails: [
      { id: "bowl-rim", name: "Bowl Rim", kind: "blue", pts: [[-150, 352], [-140, 220], [-152, 72]], w: 36 },
      { id: "neon-pipe", name: "Neon Pipe", kind: "black", pts: [[-40, 354], [-30, 210], [-44, 72]], w: 30 },
      { id: "violet-vertical", name: "Violet Vertical", kind: "black", pts: [[60, 354], [64, 72]], w: 28 },
      { id: "bowl-drop", name: "Bowl Drop", kind: "cliffs", pts: [[155, 352], [155, 170]], w: 34, cliffs: [[60, 7], [125, 9]] },
    ],
    lifts: [
      { id: "bowl-lift", name: "Bowl Lift", base: [-95, 76], top: [-95, 346], color: "#00e5ff" },
      { id: "neon-chair", name: "Neon Chair", base: [108, 76], top: [108, 346], color: "#9ee81f" },
    ],
  },
  {
    id: "glacier-glitch", name: "Glacier Glitch", blurb: "Experts: ice chutes, a mogul wall, a black and a blue way down", say: "Experts", bearing: 135, ...SMALL, spots: SPOTS, lodges: [[-70, 44, "glacier-lift"], [114, 44, "frost-chair"]],
    top: [[-260, 90], [-180, 150], [-120, 176], [-20, 170], [70, 150], [116, 120], [165, 97], [260, 70]],
    bend: [[-260, 1.3], [-120, 1.4], [-20, 1.4], [70, 1.2], [165, 1.1], [260, 1.1]],
    trails: [
      { id: "ice-chutes", name: "Ice Chutes", kind: "chutes", pts: [[-120, 354], [-120, 190]], w: 60, sh: 10, flat: 0, chutes: [-18, 0, 18] },
      { id: "glitch-wall", name: "Glitch Wall", kind: "double", pts: [[-20, 356], [-20, 150]], w: 28, moguls: true },
      { id: "frost-line", name: "Frost Line", kind: "black", pts: [[70, 354], [78, 210], [66, 72]], w: 30 },
      { id: "glacier-glide", name: "Glacier Glide", kind: "blue", pts: [[165, 300], [172, 180], [160, 72]], w: 36 },
    ],
    lifts: [
      { id: "glacier-lift", name: "Glacier Lift", base: [-70, 76], top: [-70, 346], color: "#9fe0ff" },
      { id: "frost-chair", name: "Frost Chair", base: [116, 76], top: [116, 330], color: "#c6f000" },
    ],
  },
  {
    id: "sunset-slopes", name: "Sunset Slopes", blurb: "Greens and a little park, low in the pass where the sun goes down", say: "Easy greens", bearing: 239, ...SMALL, ridge: 340, spots: SPOTS, lodges: [[-96, 44, "sunset-chair"], [104, 44, "dusk-lift"]], treeline: 120,
    top: [[-260, 40], [-150, 52], [-40, 52], [60, 75], [150, 74], [260, 45]],
    bend: [[-260, 1.05], [260, 1.05]],
    trails: [
      { id: "sunset-strip", name: "Sunset Strip", kind: "green", pts: [[-150, 330], [-140, 200], [-150, 72]], w: 46 },
      { id: "pink-path", name: "Pink Path", kind: "green", pts: [[-40, 334], [-50, 72]], w: 44 },
      { id: "little-sends", name: "Little Sends", kind: "park", pts: [[60, 330], [60, 76]], w: 44, flat: 0.9, park: true, kickers: [[40, "S", -8], [92, "S", 8], [150, "M", 0], [206, "M", -6]], rails: [[120, 12, 12, "box"], [178, 14, -12, "rail"]] },
      { id: "dusk-run", name: "Dusk Run", kind: "blue", pts: [[150, 330], [160, 200], [146, 72]], w: 36 },
    ],
    lifts: [
      { id: "sunset-chair", name: "Sunset Chair", base: [-95, 76], top: [-95, 326], color: "#ff9a3c" },
      { id: "dusk-lift", name: "Dusk Lift", base: [105, 76], top: [105, 326], color: "#9ee81f" },
    ],
  },
  {
    // the Send X Park: a slopestyle course (a rail garden, then three booters), the Big Air (one XXL booter at the end of
    // a long inrun) and a superpipe, the way the pros ride them; Comet Tail the blue way down
    id: "comet-ridge", name: "Comet Ridge", blurb: "The Send X Park: slopestyle, the Big Air and a superpipe", say: "Big Air", bearing: 187, ...SMALL, spots: SPOTS, lodges: [[4, 44, "comet-chair"], [108, 44, "meteor-lift"]],
    top: [[-260, 70], [-150, 95], [-55, 82], [55, 92], [155, 100], [260, 80]],
    bend: [[-260, 1.1], [-150, 1.1], [-55, 1.05], [55, 1.05], [155, 1.05], [260, 1.1]],
    trails: [
      { id: "comet-tail", name: "Comet Tail", kind: "blue", pts: [[-150, 352], [-160, 210], [-145, 72]], w: 38 },
      {
        id: "x-slopestyle", name: "Send X Slopestyle", kind: "park", pts: [[-55, 350], [-55, 76]], w: 56, flat: 0.92, park: true, xpark: true,
        rails: [[10, 14, -15, "box", "down"], [12, 12, 13, "rail", "flat"], [28, 16, -13, "rail", "kink"], [30, 13, 14, "box", "rainbow"], [46, 18, 0, "rail", "kink"], [62, 12, -15, "box", "flat"], [64, 10, 15, "rail", "gap"]],
        kickers: [[92, "SL", 0], [148, "SL", 0], [204, "SL", 0]],
      },
      { id: "x-big-air", name: "Send X Big Air", kind: "park", pts: [[55, 350], [55, 76]], w: 44, flat: 0.95, park: true, xpark: true, kickers: [[140, "XXL", 0]] },
      { id: "x-superpipe", name: "Send X Superpipe", kind: "pipe", pts: [[155, 334], [155, 96]], w: 42, sh: 8, flat: 1, pipe: true },
    ],
    lifts: [
      { id: "comet-chair", name: "Comet Chair", base: [5, 76], top: [5, 346], color: "#ffe14a" },
      { id: "meteor-lift", name: "Meteor Lift", base: [104, 76], top: [104, 346], color: "#ffffff" },
    ],
  },
  {
    // Sendy's Shredlands (the bike park; ids from when it was Thunder Wall): a summer mountain (dirt trails through grass and rock, no snow, no skis) for mountain bikes:
    // a flow trail swinging down the face in banked turns (berms) over rollers, a dirt-jump line of tabletops and doubles,
    // and a downhill line with drops and a rock garden; the lifts carry you and your bike up
    id: "thunder-wall", name: "Sendy's Shredlands", blurb: "Mountain bikes: a flow trail, a dirt-jump line and a downhill", say: "Bike park", bearing: 291, ...SMALL, spots: SPOTS, lodges: [[8, 44, "thunder-lift"], [96, 44, "storm-chair"]], summer: true,
    top: [[-260, 86], [-200, 104], [-50, 106], [40, 93], [130, 102], [200, 108], [260, 80]],
    bend: [[-260, 1.15], [260, 1.15]],
    trails: [
      {
        id: "thunder-flow", name: "Send It Flow", kind: "flow", w: 7, sh: 6, flat: 1, berms: true, rollers: true,
        // (each bend two points apart, so it sweeps round a wide berm rather than snapping back)
        pts: [[-60, 352], [-160, 336], [-182, 324], [-160, 312], [-80, 300], [-58, 288], [-80, 276], [-160, 264], [-182, 252], [-160, 240], [-80, 228], [-58, 216], [-80, 204], [-160, 192], [-182, 180], [-160, 168], [-80, 156], [-58, 144], [-80, 132], [-150, 110], [-110, 76]],
      },
      { id: "lightning-jumps", name: "Huck Yeah Jumps", kind: "jumps", pts: [[40, 352], [40, 78]], w: 12, sh: 8, flat: 0.95, kickers: [12, 26, 40, 54, 68, 84, 100, 116, 134, 152, 170, 190, 210, 230].map((s, i) => [s, i % 3 === 0 ? "BT" : "BD", 0]) },
      { id: "storm-dh", name: "Gnar Gnar DH", kind: "dh", pts: [[152, 354], [166, 290], [146, 222], [166, 152], [150, 78]], w: 7, sh: 6, flat: 0.6, rough: true, cliffs: [[40, 1.6], [96, 2.4], [150, 1.5], [204, 2.6]] },
    ],
    lifts: [
      { id: "thunder-lift", name: "Shred Lift", base: [8, 76], top: [8, 346], color: "#ffffff" },
      { id: "storm-chair", name: "Roost Chair", base: [100, 76], top: [100, 346], color: "#2f8bff" },
    ],
  },
];

// --- the mountains, grown: the biggest in the world ----------------------------------------------------------------
// Every area above was laid out at a third of its size. Here each one grows GROW× out from the top of its plaza and GROW×
// up, so its grades stay what they were (a green is still a green) while its runs are GROW× as long and its summit
// GROW× as high: Send Summit's crest from 190 m to 558 m, its trails about a kilometre. Everything along a trail (cliff
// bands, kickers, rails, the Send Cup's gates) spreads out down the longer run; what stands on the plazas stays put, and
// what stands by the crest (the trails' tops, the lifts' top stations) keeps its few metres from it.
export { GROW }; // (terrain.js: the ranges grew with them)
const lineLen = (pts) => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
for (const A of AREAS) {
  // d: the plaza as it was, GROW× from there to 20 m under the crest, those last 20 m as they were, GROW× past it
  const P = A.plaza[1], R = A.ridge, R2 = P + (R - 20 - P) * GROW + 20, hh = (h) => A.base + (h - A.base) * GROW;
  const dd = (d) => (d <= P ? d : d <= R - 20 ? P + (d - P) * GROW : d <= R ? R2 - (R - d) : R2 + (d - R) * GROW);
  for (const k of ["ridge", "d1"]) A[k] = dd(A[k]);
  A.top = A.top.map(([a, h]) => [a, hh(h)]);
  A.treeline = hh(A.treeline);
  A.trees = Math.round(A.trees * 1.8);
  if (A.clear) A.clear = A.clear.map(([a0, a1, d0, d1]) => [a0, a1, d0, dd(d1)]);
  for (const L of A.lifts) (L.base = [L.base[0], dd(L.base[1])]), (L.top = [L.top[0], dd(L.top[1])]);
  for (const T of A.trails) {
    const was = lineLen(T.pts);
    T.pts = T.pts.map(([a, d]) => [a, dd(d)]);
    const k = lineLen(T.pts) / was, at = (s) => Math.round(s * k * 10) / 10;
    if (T.cliffs) T.cliffs = T.cliffs.map(([s0, h]) => [at(s0), h]);
    if (T.kickers) T.kickers = T.kickers.map(([s0, ...r]) => [at(s0), ...r]);
    if (T.rails) T.rails = T.rails.map(([s0, ...r]) => [at(s0), ...r]);
    if (T.id === PARK.trail) (PARK.kickers = PARK.kickers.map(([s0, ...r]) => [at(s0), ...r])), (PARK.rails = PARK.rails.map(([s0, ...r]) => [at(s0), ...r]));
    if (T.id === COURSE.trail) Object.assign(COURSE, { start: { ...COURSE.start, s: at(COURSE.start.s) }, finish: { ...COURSE.finish, s: at(COURSE.finish.s) }, first: at(COURSE.first), every: at(COURSE.every) });
  }
}

/** The world's edge (edge.js): every area's crest `past` m past its top, joined corner to corner by bearing ([[x, z], …]). */
export function edgeCorners(cx, cz, past = 6) {
  const pts = [];
  for (const A of [...AREAS].sort((p, q) => p.bearing - q.bearing)) {
    const b = A.bearing * DEG, ux = Math.cos(b), uz = Math.sin(b), r = A.shore + A.ridge + past;
    // (a, d) in the area's frame (buildArea's toWorld): a across, a quarter turn on from its bearing
    for (const a of [A.a0, A.a1]) pts.push([cx + ux * r - uz * a, cz + uz * r + ux * a]);
  }
  return pts;
}

// --- the ski field: the whole ring this side of the edge, between and round the areas -----------------------------
// From the sea up to one crest that runs round the ring just inside the edge (the areas' own crests, joined by straight
// lines: `edgeCorners` with no `past`), so every mountain joins the next; spurs and valleys run down it to the shore,
// mountains stand out of its slopes and peaks along its crest. Past the crest it falls away and melts into the ranges
// (terrain.js) over `blend` m. Beside an area it comes to the area's own face over `meet` m, so an area's sides meet it
// with no wall (and no trench at a wall's foot). Snow all over it (mountains.js draws it from `in` to `out`): skis come
// on anywhere.
export const FIELD = {
  meet: 800, // m beside an area over which the field comes to the area's face
  shore: 650, // m out: where the slopes come out of the sea
  in: 560, out: 2320, // the mesh's radii (it covers the whole ring this side of the ranges' own)
  blend: 390, // m past the crest to the ranges
  bump: 150, // m the crest rises between two areas (less in the west pass)
  crest: 90, // m its peaks stand over it
  valley: 60, // m from a spur's top to a valley's floor, mid-slope
  waves: 30, // spurs (and valleys) round the ring
  peaks: 140, // m the mountains on the slopes stand
  cols: 960, rows: 170, // its mesh at tier 3 (terrain.js layerGrid)
};
const FIELD_N = 1440; // its crest's table: one entry a quarter degree

// --- trick scoring (the server re-scores with what it checked) ---------------------------------------------------
export const SPINS = { 180: "180", 360: "360", 540: "540", 720: "720", 900: "900", 1080: "1080", 1260: "1260", 1440: "1440" };
export const GRABS = ["Mute", "Japan", "Safety", "Tip", "Tail"];
export const BOARD_GRABS = ["Indy", "Melon", "Method", "Stalefish", "Nose"]; // (on a snowboard)
export const TRICK = { minAir: 0.45, sendAir: 1.2, sendHeight: 5, sendPts: 300, maxSpinRate: 900, maxFlipRate: 540, flipAir: 0.75, cap: 5000 };
/** A rail's or box's profile by name, as a trick names it (RAIL_PROFILES). */
const PROF_NAMES = { down: "down", flat: "flat", kink: "kinked", rainbow: "rainbow", gap: "gap" };
export const SLIDES = ["", "5050", "board", "lip"];
/**
 * A trick's points and its name. air: s in the air; spin, flip: degrees turned (whole halves and wholes count);
 * grab: s held; grabKind 0..4 (GRABS, or BOARD_GRABS on a board); height: the most air under you (m over the snow);
 * clean: landed square (a sketchy landing halves it); switch: landed backwards. On a snowboard (board) a spin is
 * frontside or backside by its way round (spinDir) and your stance (1 regular, −1 goofy). A spin with a flip in it is a
 * cork (off its axis: a Double Cork 1080).
 * On a rail or a box (rail: s on it): its kind and profile (prof), the slide (a 50-50, switch or not, a boardslide or a
 * lipslide across it), a press held on a 50-50 (s, pressKind 0 the nose, 1 the tail), the spin on (spinOn, degrees, from
 * the air before) and `spin` is then the spin off: "270 on Boardslide on the kinked rail to 270 out".
 */
export function trickScore({ air = 0, spin = 0, flip = 0, flipDir = 1, grab = 0, grabKind = 0, rail = 0, railKind = "rail", height = 0, clean = true, sw = false, board = false, stance = 1, spinDir = 1, slide = "", slideSw = false, press = 0, pressKind = 0, spinOn = 0, prof = "down" } = {}) {
  const parts = [];
  let pts = 0, elements = 0;
  const onRail = rail >= 0.3;
  const spins = onRail ? 0 : Math.floor((Math.abs(spin) + 40) / 180), flips = Math.floor((Math.abs(flip) + 70) / 360);
  const side = (dir) => (board ? `${dir * stance > 0 ? "Frontside" : "Backside"} ` : "");
  if (onRail) {
    // the slide, its press, the spin on and off (a slide across the rail turns 90 by itself: it's 270 that counts)
    const across = slide === "board" || slide === "lip";
    const on = Math.floor((Math.abs(spinOn) + 35) / 90) * 90, off = Math.floor((Math.abs(spin) + 35) / 90) * 90;
    const need = across ? 270 : 180, pressed = !across && press >= 0.3;
    const name = pressed ? (pressKind ? "Tail press" : "Nose press") : slide === "board" ? "Boardslide" : slide === "lip" ? "Lipslide" : slide === "5050" ? "50-50" : railKind === "box" ? "Box slide" : "Rail slide";
    pts += Math.round((60 + 140 * Math.min(rail, 3)) * (slide === "lip" ? 1.5 : across ? 1.25 : 1));
    if (pressed) pts += Math.round(60 + 90 * Math.min(press, 2));
    if (prof === "kink" || prof === "rainbow" || prof === "gap") pts += 80;
    if (on >= need) pts += 70 * ((on - need) / 90 + 2);
    if (off >= need) pts += 70 * ((off - need) / 90 + 2);
    const what = slide ? ` on the ${PROF_NAMES[prof] ?? "down"} ${railKind === "box" ? "box" : "rail"}` : "";
    parts.push(`${on >= need ? `${on} on ` : ""}${slideSw && !across ? "Switch " : ""}${name}${what}${off >= need ? ` to ${off} out` : ""}`);
    elements++;
  }
  const fn = (n) => (n === 2 ? "Double " : n === 3 ? "Triple " : n > 3 ? `${n}× ` : "");
  const deg = (n) => SPINS[Math.min(8, n) * 180] ?? `${n * 180}`;
  if (flips > 0 && spins >= 2) {
    // a cork: the spin and the flip in one off-axis rotation
    pts += 380 * flips + (flips > 1 ? 220 * (flips - 1) : 0) + 100 * spins + (spins > 2 ? 40 * (spins - 2) : 0) + 150 * flips;
    parts.push(`${side(spinDir)}${fn(flips)}Cork ${deg(spins)}`);
    elements += 2;
  } else {
    if (flips > 0) {
      pts += 380 * flips + (flips > 1 ? 220 * (flips - 1) : 0);
      parts.push(`${fn(flips)}${flipDir < 0 ? "Frontflip" : "Backflip"}`);
      elements++;
    }
    if (spins > 0) {
      pts += 100 * spins + (spins > 2 ? 40 * (spins - 2) : 0);
      parts.push(`${side(spinDir)}${deg(spins)}`);
      elements++;
    }
  }
  if (grab >= 0.25) {
    pts += Math.round(80 + 120 * Math.min(grab, 2));
    const names = board ? BOARD_GRABS : GRABS;
    parts.push(`${names[grabKind] ?? names[0]} grab`);
    elements++;
  }
  if (air >= 0.6) pts += Math.round(60 * Math.min(air, 6));
  if (height >= 2.5) pts += Math.round(30 * Math.min(height, 30));
  if (elements > 1) pts = Math.round(pts * (1 + 0.25 * (elements - 1)));
  if (sw && (spins > 0 || flips > 0)) (pts += 50), parts.unshift("Switch");
  if (!clean) pts = Math.round(pts / 2);
  pts = Math.min(TRICK.cap, pts);
  const send = air >= TRICK.sendAir || height >= TRICK.sendHeight || pts >= TRICK.sendPts;
  if (!parts.length) parts.push(air >= 1.6 ? "Huge air" : height >= TRICK.sendHeight ? "Cliff drop" : air >= 0.6 ? "Big air" : "Air");
  return { pts, label: parts.join(" "), send, elements };
}

// --- the gear (the Ski Lodge): styles, sizes and colours, checked the same on both sides ------------------------
export const GEAR = {
  ride: ["ski", "board"], // what you ride: skis, or a snowboard (sideways on it, your stance)
  board: { style: ["allmtn", "freestyle", "freeride", "powder", "retro"], shape: ["twin", "directional", "swallow"], pattern: ["solid", "stripe", "split", "fade", "flame", "checker"], len: [130, 170, 154], width: [235, 285, 255], bindings: ["strap", "rear"], stance: ["regular", "goofy"] },
  skis: { style: ["allmtn", "race", "twin", "powder", "retro"], pattern: ["solid", "stripe", "split", "fade", "flame", "checker"], len: [140, 200, 170], width: [70, 130, 95] },
  poles: { style: ["straight", "bent", "neon"] },
  // the boots (ski/wear.js skiBoot): an everyday all-mountain boot first (everyone's to start with), a freeride boot with
  // a walk mode, a race boot (tall, four buckles), a retro rear-entry, a snowboarder's soft laced boot
  boots: { style: ["allmtn", "freeride", "race", "retro", "soft"] },
  // (after the real ones, the fun ones people wear on the mountain: ski/wear.js builds them all)
  suit: { style: ["puffer", "shell", "race", "onesie", "retro", "dino", "shark", "unicorn", "banana", "hotdog", "tux", "tutu"], fit: ["slim", "regular", "baggy"] },
  helmet: { style: ["classic", "race", "visor", "pom", "horns", "none", "mohawk", "jester", "bear", "propeller", "santa"], size: [0.85, 1.25, 1] },
  goggles: { style: ["round", "square", "wide", "retro", "none"], size: [0.8, 1.3, 1] },
};
/** The labels the Lodge shows for each style and pattern. */
export const GEAR_NAMES = {
  allmtn: "All-mountain", race: "Race", twin: "Twin-tip", powder: "Powder", retro: "Retro", solid: "Solid", stripe: "Stripe", split: "Split", fade: "Fade", flame: "Flames", checker: "Checker",
  straight: "Straight", bent: "Race bend", neon: "Neon", puffer: "Puffer", shell: "Shell", onesie: "Onesie", slim: "Slim", regular: "Regular", baggy: "Baggy",
  classic: "Classic", visor: "Visor", pom: "Pom-pom beanie", horns: "Viking horns", none: "None", round: "Round", square: "Square", wide: "Wide",
  dino: "🦖 Dino onesie", shark: "🦈 Shark onesie", unicorn: "🦄 Unicorn onesie", banana: "🍌 Banana suit", hotdog: "🌭 Hot dog suit", tux: "🤵 Tuxedo", tutu: "🩰 Tutu",
  mohawk: "Mohawk helmet", jester: "🃏 Jester hat", bear: "🐻 Bear-ear helmet", propeller: "Propeller beanie", santa: "🎅 Santa hat",
  soft: "Soft (snowboard)", ski: "⛷️ Skis", board: "🏂 Snowboard", freestyle: "Freestyle", freeride: "Freeride", directional: "Directional", swallow: "Swallowtail", strap: "Straps", rear: "Rear-entry", regular: "Regular (left foot first)", goofy: "Goofy (right foot first)",
};
/** A starting look in a player's own colours. */
export function defaultGear(colors = {}) {
  const p = normalizeHex(colors.primary) ?? "#9ee81f";
  const s = normalizeHex(colors.secondary) ?? "#111410";
  const a = normalizeHex(colors.accent) ?? "#ffb340";
  return {
    v: 1,
    ride: "ski",
    skis: { style: "allmtn", pattern: "stripe", color: p, color2: a, len: 170, width: 95 },
    board: { style: "allmtn", shape: "twin", pattern: "stripe", color: p, color2: a, len: 154, width: 255, bindings: "strap", bindColor: s, stance: "regular" },
    poles: { style: "straight", color: s },
    // (everyday all-mountain boots, a charcoal shell and the cuff and straps in your own colour: never race boots)
    boots: { style: "allmtn", color: "#30343f", color2: p },
    // (the suit in your second colour, so it shows against your own; a white helmet)
    suit: { style: "puffer", fit: "regular", color: s, color2: a, trim: p },
    helmet: { style: "classic", color: "#f4f1ea", color2: a, size: 1 },
    goggles: { style: "wide", frame: s, lens: "#ff9a3c", size: 1 },
  };
}
/** A gear object made safe: every field there and in range (an unknown style is the first one). null when it isn't an object. */
export function cleanGear(g, colors) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return null;
  const d = defaultGear(colors);
  const pick = (v, list, def) => (typeof v === "string" && list.includes(v) ? v : def);
  const col = (v, def) => normalizeHex(v) ?? def; // (#RGB or #RRGGBB from the picker, kept as #rrggbb)
  const num = (v, [lo, hi, def], step) => (typeof v === "number" && Number.isFinite(v) ? Math.round(clamp(v, lo, hi) / step) * step : def);
  const sub = (k) => (g[k] && typeof g[k] === "object" && !Array.isArray(g[k]) ? g[k] : {});
  const sk = sub("skis"), bo = sub("board"), po = sub("poles"), bt = sub("boots"), su = sub("suit"), he = sub("helmet"), go = sub("goggles");
  const B = GEAR.board, db = d.board;
  return {
    v: 1,
    ride: pick(g.ride, GEAR.ride, d.ride),
    board: { style: pick(bo.style, B.style, db.style), shape: pick(bo.shape, B.shape, db.shape), pattern: pick(bo.pattern, B.pattern, db.pattern), color: col(bo.color, db.color), color2: col(bo.color2, db.color2), len: num(bo.len, B.len, 1), width: num(bo.width, B.width, 1), bindings: pick(bo.bindings, B.bindings, db.bindings), bindColor: col(bo.bindColor, db.bindColor), stance: pick(bo.stance, B.stance, db.stance) },
    skis: { style: pick(sk.style, GEAR.skis.style, d.skis.style), pattern: pick(sk.pattern, GEAR.skis.pattern, d.skis.pattern), color: col(sk.color, d.skis.color), color2: col(sk.color2, d.skis.color2), len: num(sk.len, GEAR.skis.len, 1), width: num(sk.width, GEAR.skis.width, 1) },
    poles: { style: pick(po.style, GEAR.poles.style, d.poles.style), color: col(po.color, d.poles.color) },
    // (no boots saved, as everyone's gear was before there were any to choose: the all-mountain default, whatever the suit)
    boots: { style: pick(bt.style, GEAR.boots.style, d.boots.style), color: col(bt.color, d.boots.color), color2: col(bt.color2, d.boots.color2) },
    suit: { style: pick(su.style, GEAR.suit.style, d.suit.style), fit: pick(su.fit, GEAR.suit.fit, d.suit.fit), color: col(su.color, d.suit.color), color2: col(su.color2, d.suit.color2), trim: col(su.trim, d.suit.trim) },
    helmet: { style: pick(he.style, GEAR.helmet.style, d.helmet.style), color: col(he.color, d.helmet.color), color2: col(he.color2, d.helmet.color2), size: num(he.size, GEAR.helmet.size, 0.01) },
    goggles: { style: pick(go.style, GEAR.goggles.style, d.goggles.style), frame: col(go.frame, d.goggles.frame), lens: col(go.lens, d.goggles.lens), size: num(go.size, GEAR.goggles.size, 0.01) },
  };
}

// --- the animation codes on the world socket (game/meta/world.mjs ANIMS) ------------------------------------------
// (nitro on the snow and in the air: 61–62 on skis, 63–64 on a board, after the motorbikes')
export const SKI_ANIM = { ski: 13, air: 14, crash: 15, lift: 16, nitro: 61, nitroAir: 62 };
// on a snowboard (after the jet ski's 17): riding, in the air, a crash, on a chairlift
export const BOARD_ANIM = { ski: 18, air: 19, crash: 20, lift: 21, nitro: 63, nitroAir: 64 };
/** Is code a in the air on skis or a board (nitro lit or not)? Is it nitro lit? */
export const skiAirCode = (a) => a === SKI_ANIM.air || a === BOARD_ANIM.air || a === SKI_ANIM.nitroAir || a === BOARD_ANIM.nitroAir;
export const skiNitroCode = (a) => a >= SKI_ANIM.nitro && a <= BOARD_ANIM.nitroAir;
// sat in a Sky Gondola's cabin
export const GONDOLA_ANIM = 22;

// --- snowfall: the same on every screen (the server's clock), at random-looking times ---------------------------------
// Each 25 minutes may bring one fall (45% do), 3 to 7 minutes long, starting anywhere in them; a fall fills every track in
// and lays the powder deep again (ski/powder.js), and tracks left after it fill in over 10 minutes on their own.
export const SNOWFALL = { slotMs: 25 * 60_000, chance: 0.45, minMs: 3 * 60_000, maxMs: 7 * 60_000, rampMs: 40_000, fillMs: 10 * 60_000 };
function slotRand(n, salt) {
  let h = Math.imul((n | 0) ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** The fall in 25-minute slot n: { start, end } (ms), or null. */
export function fallIn(n) {
  const F = SNOWFALL;
  if (slotRand(n, 1) >= F.chance) return null;
  const dur = F.minMs + slotRand(n, 2) * (F.maxMs - F.minMs);
  const start = n * F.slotMs + slotRand(n, 3) * (F.slotMs - dur);
  return { start, end: start + dur };
}
/** The snowfall at ms: { k (how hard it's snowing now, 0..1), last (the latest fall begun: { start, end }, or null), next (ms the next begins) }. */
export function snowfallAt(ms) {
  const F = SNOWFALL, n = Math.floor(ms / F.slotMs);
  let last = null, next = null;
  for (let i = n; i > n - 48 && !last; i--) {
    const f = fallIn(i);
    if (f && f.start <= ms) last = f;
  }
  for (let i = n; i < n + 48 && next == null; i++) {
    const f = fallIn(i);
    if (f && f.start > ms) next = f.start;
  }
  const k = last && ms < last.end ? Math.min(1, (ms - last.start) / F.rampMs, (last.end - ms) / F.rampMs) : 0;
  return { k: Math.max(0, k), last, next };
}

// --- the mountains of one sky (sky.json): heights, the areas' frames, trails, the course, the lifts -----------------
const cache = new WeakMap();
/** The mountains for sky.json's doc (cached per doc). */
export function mountainsOf(doc) {
  if (cache.has(doc)) return cache.get(doc);
  const m = build(doc);
  cache.set(doc, m);
  return m;
}

/** Grid lines from lo to hi every `step`, finer inside each [centre, half-width, step] zone. */
function lines(lo, hi, step, zones = []) {
  if (!zones.length) {
    const n = Math.max(1, Math.round((hi - lo) / step));
    return Array.from({ length: n + 1 }, (_, i) => (i === n ? hi : lo + i * step));
  }
  const out = [];
  let t = lo;
  while (t < hi - 1e-6) {
    out.push(t);
    let st = step;
    for (const [c, w, fs] of zones) {
      if (t >= c - w && t < c + w) st = Math.min(st, fs);
      else if (t < c - w && t + st > c - w) st = Math.min(st, c - w - t); // land on the zone's edge
    }
    t += st;
  }
  out.push(hi);
  return out;
}
const seedOf = (id) => {
  let h = 0x5e4d17;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h | 0;
};

/**
 * One ski area: its frame (`a` across its face, `d` out from the shore), its face, trails and their features, lifts,
 * plaza spots, forest and snow plan. `rangesAt` is the ring round it (what it melts into).
 */
function buildArea(A, { cx, cz, rangesAt }) {
  const bearing = A.bearing * DEG;
  const ux = Math.cos(bearing), uz = Math.sin(bearing);
  const wx = -uz, wz = ux; // across (a), a quarter turn from out (d)
  const toLocal = (x, z, out = [0, 0]) => {
    const dx = x - cx, dz = z - cz;
    out[0] = dx * wx + dz * wz;
    out[1] = dx * ux + dz * uz - A.shore;
    return out;
  };
  const toWorld = (a, d, out = [0, 0]) => {
    const r = A.shore + d;
    out[0] = cx + ux * r + wx * a;
    out[1] = cz + uz * r + wz * a;
    return out;
  };
  // the bare face (no trails) at (a, d)
  const span = A.ridge - A.plaza[1] - A.runIn / 2;
  function face(a, d) {
    const B = A.base;
    if (d < A.plaza[0]) return B - 0.3 * softRamp(A.plaza[0] - d, 10);
    const T = table(A.top, a);
    if (d <= A.ridge) {
      const t = clamp(softRamp(d - A.plaza[1], A.runIn) / span, 0, 1);
      return B + (T - B) * Math.pow(t, table(A.bend, a));
    }
    return T - 0.6 * softRamp(d - A.ridge, 30);
  }
  /** How much the area owns (a, d): 1 inside, melting to 0 into the ring round it. */
  function mask(a, d) {
    const B = A.blend;
    if (a <= A.a0 - B || a >= A.a1 + B || d <= A.d0 - 40 || d >= A.d1 + B) return 0;
    return smooth(A.a0 - B, A.a0, a) * (1 - smooth(A.a1, A.a1 + B, a)) * (1 - smooth(A.d1, A.d1 + B, d)) * smooth(A.d0 - 40, A.d0, d);
  }

  // the trails, prepared: centrelines smoothed and resampled every 4 m, each with its length so far and its box
  const trails = A.trails.map((T) => {
    const pts = smoothLine(T.pts, 4);
    const s = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const sh = T.sh ?? 16, reach = T.w / 2 + sh;
    let a0 = Infinity, a1 = -Infinity, d0 = Infinity, d1 = -Infinity;
    for (const [a, d] of pts) (a0 = Math.min(a0, a)), (a1 = Math.max(a1, a)), (d0 = Math.min(d0, d)), (d1 = Math.max(d1, d));
    const own = T.id === PARK.trail ? { kickers: PARK.kickers, rails: PARK.rails } : {};
    // (a bike trail's turns, for its berms: how fast it turns at each point toward + l, per m, eased over its neighbours)
    if (T.berms) {
      const k = pts.map((p, i) => {
        if (i === 0 || i === pts.length - 1) return 0;
        const a = pts[i - 1], b = pts[i + 1], t1 = [p[0] - a[0], p[1] - a[1]], t2 = [b[0] - p[0], b[1] - p[1]];
        const l1 = Math.hypot(...t1), l2 = Math.hypot(...t2);
        return (t1[0] * t2[1] - t1[1] * t2[0]) / (l1 * l2) / ((l1 + l2) / 2);
      });
      own.curv = k.map((_, i) => {
        let sum = 0, n = 0;
        for (let j = Math.max(0, i - 3); j <= Math.min(k.length - 1, i + 3); j++) (sum += k[j]), n++;
        return sum / n;
      });
    }
    return { ...T, ...own, area: A.id, kindInfo: KINDS[T.kind], line: pts, s, len: s[s.length - 1], sh, reach, flat: T.flat ?? 0.6, box: [a0 - reach, d0 - reach, a1 + reach, d1 + reach] };
  });
  const byId = new Map(trails.map((t) => [t.id, t]));
  // (the mountains ask for a trail's nearest point a million times while they're built. Its line goes in runs of 8 stretches,
  // each with the box it lies in: a run whose box is further off than the best so far can't hold it. All else is as if every
  // stretch had been looked at in turn, to the last digit: meta/test/ski-nearest.test.mjs)
  const RUN = 8;
  for (const T of trails) {
    const P = T.line, n = P.length - 1, runs = new Float64Array(Math.ceil(n / RUN) * 4);
    let bend = 1; // (the cosine of its sharpest turn from one stretch to the next)
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / RUN) * 4, [a0, d0] = P[i], [a1, d1] = P[i + 1];
      if (i % RUN === 0) (runs[r] = runs[r + 1] = Infinity), (runs[r + 2] = runs[r + 3] = -Infinity);
      (runs[r] = Math.min(runs[r], a0, a1)), (runs[r + 1] = Math.min(runs[r + 1], d0, d1)), (runs[r + 2] = Math.max(runs[r + 2], a0, a1)), (runs[r + 3] = Math.max(runs[r + 3], d0, d1));
      if (i + 1 < n) bend = Math.min(bend, ((a1 - a0) * (P[i + 2][0] - a1) + (d1 - d0) * (P[i + 2][1] - d1)) / (Math.hypot(a1 - a0, d1 - d0) * Math.hypot(P[i + 2][0] - a1, P[i + 2][1] - d1)));
    }
    // (from how far off, squared, its corridor is surely 0: its reach, a little more round the outside of a turn, and past its ends)
    T.runs = runs;
    T.far = bend > 0.1 ? Math.max((T.reach / bend) ** 2, T.reach ** 2 + 144) * 1.001 + 0.01 : Infinity;
  }
  /** The nearest point of trail T's centreline to (a, d), if it's within √`most`: writes { s, l, ca, cd, ta, td, dist } to `o`. */
  function nearest(T, a, d, o, most) {
    const P = T.line, n = P.length, { runs } = T;
    let best = Infinity, near = most, at = 0, K = 0;
    for (let r = 0, i0 = 1; i0 < n; r += 4, i0 += RUN) {
      const ga = a < runs[r] ? runs[r] - a : a > runs[r + 2] ? a - runs[r + 2] : 0, gd = d < runs[r + 1] ? runs[r + 1] - d : d > runs[r + 3] ? d - runs[r + 3] : 0;
      if (ga * ga + gd * gd > near) continue;
      for (let i = i0, end = Math.min(n, i0 + RUN); i < end; i++) {
        const p = P[i - 1], q = P[i], a0 = p[0], d0 = p[1], ea = q[0] - a0, ed = q[1] - d0;
        const k = clamp(((a - a0) * ea + (d - d0) * ed) / (ea * ea + ed * ed), 0, 1);
        const da = a - (a0 + ea * k), dd = d - (d0 + ed * k), D = da ** 2 + dd ** 2;
        if (D < best) (best = D), (at = i), (K = k), (near = Math.min(near, D * 1.000001 + 1e-6)); // (a hair more: what's as near by the last digit is looked at too)
      }
    }
    if (!(best <= most)) return false;
    const [a0, d0] = P[at - 1], [a1, d1] = P[at], ea = a1 - a0, ed = d1 - d0, L = Math.sqrt(ea * ea + ed * ed);
    o.s = T.s[at - 1] + L * K;
    o.ca = a0 + ea * K;
    o.cd = d0 + ed * K;
    o.ta = ea / L;
    o.td = ed / L;
    // past either end the distance runs on along the line (the corridor ends square)
    o.along = K <= 0 && at === 1 ? ((a - a0) * ea + (d - d0) * ed) / L : K >= 1 && at === n - 1 ? ((a - a1) * ea + (d - d1) * ed) / L : 0;
    o.l = o.ta * (d - o.cd) - o.td * (a - o.ca); // + is to the skier's right going down
    o.dist = Math.abs(o.l);
    return true;
  }
  const NP = { s: 0, l: 0, ca: 0, cd: 0, ta: 0, td: 0, dist: 0, along: 0 };
  /** How much of trail T's corridor (a, d) is in: 1 in the groomed core, melting to 0 over the shoulder; fills NP. */
  function corridor(T, a, d) {
    if (a < T.box[0] || a > T.box[2] || d < T.box[1] || d > T.box[3]) return 0;
    if (!nearest(T, a, d, NP, T.far) || NP.along < -12 || NP.along > 12) return 0;
    const endK = 1 - smooth(0, 12, Math.abs(NP.along));
    return (1 - smooth(T.w / 2, T.reach, NP.dist)) * endK;
  }

  // features along a trail, in its own (s, l): metres up (+) or down (−) from the corridor's own surface
  function kickerAdd(u, K) {
    if (u <= 0) return 0;
    if (u < K.L) return K.H * (u / K.L) ** 2;
    if (K.G) {
      // a double: off the lip's back into a pit 1.2 m down, up the landing's back wall, then down its landing
      const g = u - K.L, back = K.H * 0.92;
      if (g < K.G / 2) return K.H + (-1.2 - K.H) * smooth(0, 1.2, g);
      if (g < K.G) return -1.2 + (back + 1.2) * smooth(K.G - 1.4, K.G, g);
      return back * (1 - smooth(0, K.D, g - K.G));
    }
    if (u < K.L + K.T) return K.H;
    const E = K.E ?? 0, e = K.L + K.T + K.D;
    if (u < e) return K.H - (K.H + E) * smooth(K.L + K.T, e, u);
    return E ? -E * (1 - smooth(e, e + K.R, u)) : 0;
  }
  function features(T, s, l) {
    let add = 0;
    if (T.cliffs)
      for (const [sk, S] of T.cliffs) {
        if (s < sk - 46 || s > sk + 46) continue;
        const up = (S / 2) * (1 - smooth(0, 40, sk - s)), dn = -(S / 2) * (1 - smooth(0, 40, s - sk));
        add += lerp(up, dn, smooth(sk - 0.45, sk + 0.45, s)) * (1 - smooth(T.w / 2 - 4, T.w / 2 + 6, Math.abs(l)));
      }
    if (T.chutes) {
      const env = smooth(0, 15, s) * (1 - smooth(T.len - 25, T.len, s));
      let c = 0;
      for (const L of T.chutes) c = Math.max(c, 1 - smooth(3.5, 6, Math.abs(l - L)));
      const outer = 1 - smooth(T.w / 2 - 6, T.w / 2 + 2, Math.abs(l));
      add += env * (5 * (1 - c) * outer - 4 * c);
    }
    if (T.moguls) {
      const k = smooth(8, 20, s) * (1 - smooth(T.len - 20, T.len - 6, s)) * (1 - smooth(T.w / 2 - 3, T.w / 2, Math.abs(l)));
      add += k * 0.42 * Math.sin((s / 5.5 + 0.25 * Math.sin(l / 9)) * Math.PI * 2) * Math.sin((l / 5 + s / 11) * Math.PI * 2);
    }
    if (T.kickers)
      for (const [sk, size, lk] of T.kickers) {
        const K = KICKERS[size];
        const u = s - sk;
        if (u <= 0 || u > kickerLen(K)) continue;
        add += kickerAdd(u, K) * (1 - smooth(K.hw, K.hw + (K.side ?? 1.5), Math.abs(l - lk))); // (a dirt jump's flanks shaped wide and gentle)
      }
    // the superpipe: dug into the trail, its floor PIPE_WALL down, coming in at the top and out at the bottom
    if (T.pipe) add += (pipeProfile(Math.abs(l)) - PIPE_WALL) * smooth(0, PIPE.ends, s) * (1 - smooth(T.len - PIPE.ends, T.len, s));
    // a bike trail: banked through its turns (the outside of the turn up), rollers on its straights; a rock garden
    if (T.curv) {
      const f = clamp((s / T.len) * (T.curv.length - 1), 0, T.curv.length - 1), i = Math.floor(f), k = T.curv[i] + (T.curv[Math.min(T.curv.length - 1, i + 1)] - T.curv[i]) * (f - i);
      const bank = clamp(k * BERM.k, -BERM.max, BERM.max) * smooth(0, BERM.ease, s) * (1 - smooth(T.len - BERM.ease, T.len, s));
      add -= bank * l * (1 - smooth(T.w / 2, T.w / 2 + T.sh, Math.abs(l))); // (fading over its shoulder: no shelf, no lip)
      if (T.rollers) add += BERM.roller[0] * Math.sin((s / BERM.roller[1]) * Math.PI * 2) * (1 - Math.min(1, Math.abs(bank) / (BERM.max * 0.4))) * smooth(20, 40, s) * (1 - smooth(T.len - 40, T.len - 20, s));
    }
    if (T.rough) add += ROCKS.h * 2 * (noiseAt(s / ROCKS.size, l / ROCKS.size, 77) - 0.5) * (1 - smooth(T.w / 2 - 1, T.w / 2 + 2, Math.abs(l))) * smooth(10, 30, s);
    return add;
  }

  // the lifts' unloading decks (DECK): each level with the face where you step off, melting into the snow round it
  // (each stops short of the trails either side, so their tops stay as they were, and melts in before the crest)
  const decks = A.lifts.map((L) => {
    const [ta, td] = L.top, B = DECK.blend, d0 = td - DECK.down, d1 = td + DECK.up;
    let a0 = ta - DECK.back, a1 = ta + DECK.side;
    for (const T of trails)
      for (const [ca, cd] of T.line) {
        if (cd < d0 - B - T.reach || cd > d1 + B + T.reach) continue;
        if (ca - T.reach > ta) a1 = Math.min(a1, ca - T.reach - B);
        else if (ca + T.reach < ta) a0 = Math.max(a0, ca + T.reach + B);
      }
    return { a0, a1: Math.max(a1, ta + DECK.off[0] + 8), d0, d1, bu: clamp(A.ridge - 2 - d1, 6, B), h: face(ta + DECK.off[0], td + DECK.off[1]) };
  });
  const deckAt = (D, a, d) => {
    const B = DECK.blend;
    if (a <= D.a0 - B || a >= D.a1 + B || d <= D.d0 - B || d >= D.d1 + D.bu) return 0;
    return smooth(D.a0 - B, D.a0, a) * (1 - smooth(D.a1, D.a1 + B, a)) * smooth(D.d0 - B, D.d0, d) * (1 - smooth(D.d1, D.d1 + D.bu, d));
  };
  // the snow's height: the face, the trails cut into it (flattened across, their features), the lifts' decks, the
  // undulations off-piste
  function snowAt(a, d, x, z, info = null) {
    const f = face(a, d);
    let h = f, groomed = 0, best = null, bestW = 0;
    for (const T of trails) {
      const w = corridor(T, a, d);
      if (w <= 0) continue;
      const fc = face(NP.ca, NP.cd);
      const target = lerp(f, fc, T.flat) + features(T, NP.s, NP.l);
      h = lerp(h, target, w);
      groomed = Math.max(groomed, w);
      if (w > bestW) (bestW = w), (best = T), info && ((info.s = NP.s), (info.l = NP.l));
    }
    for (const D of decks) {
      const w = deckAt(D, a, d);
      if (w > 0) (h = lerp(h, D.h, w)), (groomed = Math.max(groomed, w));
    }
    const rough = smooth(A.plaza[1], A.plaza[1] + 40, d) * (1 - 0.85 * groomed);
    if (rough > 0) h += rough * ((noiseAt(x / 37, z / 37, 5) - 0.5) * 3.2 + (noiseAt(x / 13, z / 13, 6) - 0.5) * 1.0);
    if (info) (info.trail = bestW > 0.5 ? best : null), (info.groomed = groomed);
    return shoreWith(Math.hypot(x - cx, z - cz), h); // (Sendy Beach along its foot: terrain.js BEACH)
  }
  const LOC = [0, 0];
  /** The ground's height at world (x, z) where this area is (melting into the ring at its edges). */
  function heightAt(x, z) {
    const [a, d] = toLocal(x, z, LOC);
    const m = mask(a, d);
    const hr = m < 1 ? rangesAt(x, z) : 0;
    if (m <= 0) return hr;
    const r = snowAt(a, d, x, z);
    return m >= 1 ? r : hr + (r - hr) * m;
  }
  function normalAt(x, z, out = [0, 1, 0], e = 0.5) {
    const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz, n = Math.hypot(nx, ny, nz);
    out[0] = nx / n;
    out[1] = ny / n;
    out[2] = nz / n;
    return out;
  }
  /** A trail's centreline point at s, and its across axis, in world terms: { x, z, ax, az, dx, dz } (dx, dz: downhill). */
  function along(T, s, l = 0) {
    const P = T.line;
    let i = 1;
    while (i < P.length - 1 && T.s[i] < s) i++;
    const k = clamp((s - T.s[i - 1]) / (T.s[i] - T.s[i - 1]), 0, 1);
    const a = lerp(P[i - 1][0], P[i][0], k), d = lerp(P[i - 1][1], P[i][1], k);
    const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    const ta = (P[i][0] - P[i - 1][0]) / L, td = (P[i][1] - P[i - 1][1]) / L;
    // + l is to the right going down: (a, d) + l·(-td, ta)
    const [x, z] = toWorld(a - td * l, d + ta * l);
    const dx = wx * ta + ux * td, dz = wz * ta + uz * td;
    return { x, z, dx, dz, ax: -dz, az: dx, a: a - td * l, d: d + ta * l };
  }

  // rails and boxes down a trail, each a line of points (x, z, y: its top) shaped by its profile (RAIL_PROFILES): `down`
  // from just over the snow (you ride onto it) to higher at the end (you drop off); `flat` level; `kink` level, down,
  // level; `rainbow` an arch over the slope; `gap` held clear of the snow (you hop on)
  const rails = trails.flatMap((T) =>
    (T.rails ?? []).map(([s, len, l, kind, prof = "down"], i) => {
      const at = (k) => {
        const p = along(T, s + len * k, l);
        return { x: p.x, z: p.z, g: heightAt(p.x, p.z) };
      };
      const ks = prof === "rainbow" ? [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1] : prof === "kink" ? [0, 0.3, 0.7, 1] : [0, 1];
      const P = ks.map(at), g0 = P[0].g, g1 = P.at(-1).g;
      const yDown = (k, y0) => lerp(y0, Math.max(g1 + 0.55, y0 - len * 0.6), k);
      const pts = P.map((p, j) => {
        const k = ks[j];
        let y;
        if (prof === "flat") y = g0 + 0.3;
        else if (prof === "kink") y = k <= 0.3 ? g0 + 0.3 : P[2].g + 0.6;
        else if (prof === "rainbow") y = lerp(g0 + 0.3, g1 + 0.6, k) + 0.9 * Math.sin(Math.PI * k);
        else if (prof === "gap") y = yDown(k, g0 + 1.1);
        else y = yDown(k, g0 + 0.2);
        return { x: p.x, z: p.z, y };
      });
      // its horizontal length so far at each point
      const at0 = [0];
      for (let j = 1; j < pts.length; j++) at0.push(at0[j - 1] + Math.hypot(pts[j].x - pts[j - 1].x, pts[j].z - pts[j - 1].z));
      const a = [pts[0].x, pts[0].z], b = [pts.at(-1).x, pts.at(-1).z];
      return { id: `${T.id}:${kind}${i}`, kind, prof, trail: T.id, pts, at: at0, hlen: at0.at(-1), a, b, y0: pts[0].y, y1: pts.at(-1).y, len, hw: kind === "box" ? 0.45 : 0.16 };
    }),
  );

  // the lifts: a haul rope round a bullwheel at each terminal and over towers between them, in world terms (LIFT). The
  // rope runs low through the terminals (a seat at knee height to load and unload) and high over the towers, sagging a
  // little in each span; a tower stands taller wherever a rider's skis would otherwise come near the snow.
  const lifts = A.lifts.map((L) => {
    const [ba, bd] = L.base, [ta, td] = L.top;
    const n = Math.max(2, Math.round(Math.hypot(ta - ba, td - bd) / 46));
    const path = [];
    for (let i = 0; i <= n; i++) {
      const k = i / n, a = lerp(ba, ta, k), d = lerp(bd, td, k);
      const [x, z] = toWorld(a, d);
      const g = heightAt(x, z);
      path.push({ x, z, g, y: g + (i === 0 || i === n ? LIFT.station : LIFT.tower), tower: i > 0 && i < n });
    }
    // distances along the line (horizontal) to each point
    const at = [0];
    for (let i = 1; i < path.length; i++) at.push(at[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
    const total = at.at(-1);
    const ropeY = (i, k) => lerp(path[i - 1].y, path[i].y, k) - LIFT.sag * (at[i] - at[i - 1]) * 4 * k * (1 - k);
    for (let pass = 0; pass < 60; pass++) {
      let raised = false;
      for (let i = 1; i < path.length && !raised; i++)
        for (let k = 0.04; k < 1; k += 0.04) {
          const h = at[i - 1] + (at[i] - at[i - 1]) * k;
          if (h < LIFT.zone || h > total - LIFT.zone) continue; // the terminals: skis on the snow is how you load
          const x = lerp(path[i - 1].x, path[i].x, k), z = lerp(path[i - 1].z, path[i].z, k);
          if (ropeY(i, k) - LIFT.hang - LIFT.legs >= heightAt(x, z) + LIFT.clear + 0.15) continue; // (a little over: the samples are 2 m apart)
          const T = path[i].tower ? path[i] : path[i - 1];
          T.y += 1;
          raised = true;
          break;
        }
      if (!raised) break;
    }
    /** The rope's centre line `dist` m along it from the bottom terminal (horizontal metres): { x, y, z }. */
    const centre = (dist, out) => {
      const h = clamp(dist, 0, total);
      let i = 1;
      while (i < path.length - 1 && at[i] < h) i++;
      const k = clamp((h - at[i - 1]) / (at[i] - at[i - 1]), 0, 1);
      out.x = lerp(path[i - 1].x, path[i].x, k);
      out.z = lerp(path[i - 1].z, path[i].z, k);
      out.y = ropeY(i, k);
      return out;
    };
    // the loop the chairs ride: up one side (+across), round the top wheel, down the other, round the bottom wheel
    const r = LIFT.gauge, wheel = Math.PI * r, loopLen = 2 * total + 2 * wheel;
    const upRy = Math.atan2(ux, uz);
    const top = path.at(-1), bot = path[0];
    /** A chair's grip on the loop at s (0..loopLen): { x, y, z, face (its yaw), up (on the way up), terminal (0..1) }. */
    function onLoop(s, out = {}) {
      s = ((s % loopLen) + loopLen) % loopLen;
      if (s < total || (s >= total + wheel && s < 2 * total + wheel)) {
        const up = s < total, h = up ? s : total - (s - total - wheel), side = up ? r : -r;
        centre(h, out);
        out.x += wx * side;
        out.z += wz * side;
        out.face = up ? upRy : upRy + Math.PI;
        out.up = up;
        out.terminal = 1 - smooth(LIFT.zone - 4, LIFT.zone + 4, Math.min(h, total - h));
        return out;
      }
      // round a bullwheel (level, at the terminal's rope height): from one side to the other
      const atTop = s < 2 * total, f = (atTop ? s - total : s - 2 * total - wheel) / wheel, C = atTop ? top : bot;
      const ang = Math.PI * f, along = atTop ? 1 : -1, across = atTop ? 1 : -1;
      out.x = C.x + wx * r * Math.cos(ang) * across + ux * r * Math.sin(ang) * along;
      out.z = C.z + wz * r * Math.cos(ang) * across + uz * r * Math.sin(ang) * along;
      out.y = C.y;
      out.face = (atTop ? upRy : upRy + Math.PI) + ang; // turning with the wheel: up → across → down (and back at the bottom)
      out.up = false;
      out.terminal = 1;
      return out;
    }
    /** How fast a rope running `line` m/s out on the line carries a chair at s on the loop (detachable: slow through the terminals). */
    const speedWith = (line, s) => {
      s = ((s % loopLen) + loopLen) % loopLen;
      if (s >= total && s < total + wheel) return LIFT.slow;
      if (s >= 2 * total + wheel) return LIFT.slow;
      const h = s < total ? s : total - (s - total - wheel);
      return Math.min(line, Math.sqrt(LIFT.slow * LIFT.slow + 2 * LIFT.accel * Math.max(0, Math.min(h, total - h) - (LIFT.zone - 4))));
    };
    // its line speed: the one that carries you from the loading spot to the top's in liftRideTime (a few halvings)
    const rideWith = (line) => {
      let t = 0;
      for (let s = LIFT.load; s < total - LIFT.load; s += 0.5) t += 0.5 / speedWith(line, s + 0.25);
      return t;
    };
    const want = liftRideTime(total);
    let lo = 1, hi = 60;
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      if (rideWith(m) > want) lo = m;
      else hi = m;
    }
    const line = (lo + hi) / 2;
    const speedAt = (s) => speedWith(line, s);
    // the time round the loop (a table every 0.5 m), so chairs evenly spaced in time bunch up in the terminals as they do
    const ds = 0.5, steps = Math.ceil(loopLen / ds), time = new Float64Array(steps + 1);
    for (let i = 1; i <= steps; i++) time[i] = time[i - 1] + ds / speedAt((i - 0.5) * ds);
    const loopT = time[steps];
    /** Where on the loop a chair is `tau` s after passing s = 0. */
    function sAtTime(tau) {
      tau = ((tau % loopT) + loopT) % loopT;
      let lo = 0, hi = steps;
      while (lo < hi - 1) {
        const m = (lo + hi) >> 1;
        if (time[m] <= tau) lo = m;
        else hi = m;
      }
      return (lo + (tau - time[lo]) / (time[hi] - time[lo] || 1)) * ds;
    }
    let len = 0;
    for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y, path[i].z - path[i - 1].z);
    // you load on the up side just past the bottom wheel, and leave the chair just before the top one, out to the side
    const [bx, bz] = toWorld(ba + r, bd + LIFT.load);
    const [dx, dz] = toWorld(ta + DECK.off[0], td + DECK.off[1]);
    return {
      ...L, area: A.id, path, len: total, speed: line, rideT: want, loopLen, loopT, chairs: Math.max(4, Math.floor(loopLen / LIFT.spacing)), onLoop, speedAt, sAtTime, centre,
      board: { x: bx, z: bz, y: heightAt(bx, bz) }, drop: { x: dx, z: dz, y: heightAt(dx, dz) }, down: [-ux, -uz], across: [wx, wz], upRy, ropeLen: len,
    };
  });

  // places on the plaza, in world terms (y on the snow)
  const spots = {};
  for (const [k, [a, d]] of Object.entries(A.spots)) {
    const [x, z] = toWorld(a, d);
    spots[k] = { x, z, y: heightAt(x, z) };
  }
  // facing the face from the plaza (the ry a player stands at to look up the mountain)
  const upRy = Math.atan2(ux, uz);
  // the base lodges (LODGE): each facing up the mountain like the Sendy Ski Lodge, its door just past its deck
  const lodges = (A.lodges ?? []).map(([a, d, lift], i) => {
    const [x, z] = toWorld(a, d), [dx, dz] = toWorld(a, d + LODGE.D / 2 + 6.2);
    return { id: `${A.id}:${i}`, area: A.id, name: `${lifts.find((L) => L.id === lift)?.name ?? A.name} Lodge`, at: [a, d], x, z, y: heightAt(x, z), ry: upRy, door: { x: dx, z: dz, y: heightAt(dx, dz) }, ...LODGE };
  });

  // the trees: seeded, so every screen grows the same forest; never on a trail, a lift line, the plaza or a cliff
  function trees(limit = A.trees ?? 1100) {
    const out = [];
    let seed = seedOf(A.id);
    if (A.id === "send-summit") seed = 0x5e4d17; // (its forest as it always stood)
    const rnd = () => ((seed = (seed + 0x6d2b79f5) | 0), (((seed ^ (seed >>> 15)) * (1 | seed)) >>> 0) / 4294967296);
    const N = [0, 1, 0];
    for (let n = 0; n < limit * 3 && out.length < limit; n++) {
      const a = lerp(A.a0 - 40, A.a1 + 40, rnd()), d = lerp(A.plaza[1] + 4, A.ridge + 50, rnd());
      if ((A.clear ?? []).some(([a0, a1, d0, d1]) => a > a0 && a < a1 && d > d0 && d < d1)) continue; // (the lodge's terrace keeps its view)
      let clear = true;
      for (const T of trails) if (corridor(T, a, d) > 0) { clear = false; break; }
      if (!clear) continue;
      if (A.lifts.some((L) => Math.abs(a - L.base[0]) < 9)) continue;
      // (nor by where you step off at a lift's top: a pine's boughs were round you there)
      if (A.lifts.some((L) => Math.hypot(a - L.top[0] - DECK.off[0], d - L.top[1] - DECK.off[1]) < 7)) continue;
      const [x, z] = toWorld(a, d);
      const h = heightAt(x, z);
      if (h > A.treeline || mask(a, d) < 0.6) continue; // the treeline, and the area's edges
      normalAt(x, z, N, 1);
      if (N[1] < 0.72) continue; // too steep: rock
      const dense = 0.35 + 0.65 * smooth(30, 90, h) * (1 - smooth(A.treeline - 32, A.treeline, h));
      if (rnd() > dense) continue;
      out.push({ x, z, y: h, s: 0.75 + rnd() * 0.7, k: rnd(), area: A.id });
    }
    return out;
  }

  // --- the snow's mesh plan (ski/scene.js): a grid over the area and its blend, finer patches where the ground turns
  // sharply (a park's kickers, cliff faces, chutes' walls)
  const SNOW = { a0: A.a0 - A.blend, a1: A.a1 + A.blend, d0: A.d0 - 40, d1: A.d1 + A.blend }; // (to where its mask ends, all round)
  const atS = (T, s) => {
    let i = 1;
    while (i < T.s.length - 1 && T.s[i] < s) i++;
    const f = clamp((s - T.s[i - 1]) / (T.s[i] - T.s[i - 1] || 1), 0, 1);
    return [lerp(T.line[i - 1][0], T.line[i][0], f), lerp(T.line[i - 1][1], T.line[i][1], f)];
  };
  /** The snow's grids for a quality tier (or "far": one coarse grid, no patches): [{ as, ds, holes }], the big one first. */
  function snowPlan(tier) {
    const step = tier === "far" ? 14 : SNOW_STEP[tier] ?? SNOW_STEP[3];
    const big0 = { as: lines(SNOW.a0, SNOW.a1, step), ds: lines(SNOW.d0, SNOW.d1, step) };
    if (tier === "far") return [{ ...big0, holes: [] }];
    const snapLo = (v, o) => o + Math.floor((v - o) / step) * step, snapHi = (v, o) => o + Math.ceil((v - o) / step) * step;
    const box = (a0, a1, d0, d1) => ({ a0: snapLo(a0, SNOW.a0), a1: Math.min(SNOW.a1, snapHi(a1, SNOW.a0)), d0: snapLo(d0, SNOW.d0), d1: Math.min(SNOW.d1, snapHi(d1, SNOW.d0)) });
    // a trail's own corridor (its centreline's extent, its width either side) and m more
    const ext = (T, m) => box(T.box[0] + T.reach - T.w / 2 - m, T.box[2] - T.reach + T.w / 2 + m, T.box[1] + T.reach - 6, T.box[3] - T.reach + 6);
    // the park's spacing, the other patches' between their sharp lines (phones get fewer triangles)
    const [fine, open] = { 3: [0.5, 1], 2: [0.8, 1.3], 1: [1, 1.6] }[tier] ?? [0.5, 1];
    const patches = [];
    // a fine patch over every kicker (its ramp, its table and its landing; side by side ones merged, below), and the
    // superpipe's (its walls' columns at the park's spacing, its rows at the others')
    const kick = [];
    for (const T of trails) {
      for (const [sk, size, lk] of T.kickers ?? []) {
        const K = KICKERS[size], [a0, d0] = atS(T, sk - 4), [a1, d1] = atS(T, sk + kickerLen(K) + 4), m = K.hw + (K.side ?? 1.5) + 4;
        kick.push(box(Math.min(a0, a1) + lk - m, Math.max(a0, a1) + lk + m, Math.min(d0, d1), Math.max(d0, d1)));
      }
      if (T.pipe) {
        const b = ext(T, 4);
        patches.push({ ...b, as: lines(b.a0, b.a1, fine), ds: lines(b.d0, b.d1, open) });
      }
      // a bike trail's berms and rocks (finer than the face round it)
      if ((T.curv || T.rough) && !T.cliffs && !T.chutes) {
        const b = ext(T, 4), st = T.rough ? fine : open;
        patches.push({ ...b, as: lines(b.a0, b.a1, st), ds: lines(b.d0, b.d1, st) });
      }
      // cliffs run across a trail going down d: its rows bunch at each face (0.9 m deep)
      if (T.cliffs) {
        const b = ext(T, 8), st = T.rough ? fine : open; // (a downhill's drops in a rock garden: finer all over)
        patches.push({ ...b, as: lines(b.a0, b.a1, st), ds: lines(b.d0, b.d1, st, T.cliffs.flatMap(([sk]) => { const d = atS(T, sk)[1]; return [[d, 1, 0.1], [d, 3, 0.4]]; })) });
      }
      // chutes run down d too: their walls are lines along it, so its columns bunch at each one
      if (T.chutes) {
        const b = ext(T, 8);
        patches.push({ ...b, as: lines(b.a0, b.a1, open, T.chutes.map((L) => [T.line[0][0] + L, 6.5, 0.35])), ds: lines(b.d0, b.d1, open) });
      }
    }
    // (kickers' patches that meet are one)
    for (let merged = true; merged; ) {
      merged = false;
      for (let i = 0; i < kick.length && !merged; i++)
        for (let j = i + 1; j < kick.length && !merged; j++) {
          const p = kick[i], q = kick[j];
          if (p.a0 <= q.a1 && q.a0 <= p.a1 && p.d0 <= q.d1 && q.d0 <= p.d1) {
            kick[i] = { a0: Math.min(p.a0, q.a0), a1: Math.max(p.a1, q.a1), d0: Math.min(p.d0, q.d0), d1: Math.max(p.d1, q.d1) };
            kick.splice(j, 1);
            merged = true;
          }
        }
    }
    for (const b of kick) if (!patches.some((p) => p.a0 < b.a1 && b.a0 < p.a1 && p.d0 < b.d1 && b.d0 < p.d1)) patches.push({ ...b, as: lines(b.a0, b.a1, fine), ds: lines(b.d0, b.d1, fine) });
    // each trail's top: where its corridor begins, cut into a face that's steep across (a park's wide flat top cuts the
    // steepest banks: finer); two tops that meet are one patch, at the finer spacing (unless a patch is there already)
    const tops = trails.map((T) => {
      const [ta, td] = T.line[0];
      return { ...box(ta - T.reach - 2, ta + T.reach + 2, td - 24, td + T.sh + 4), st: T.park ? fine : open };
    });
    for (let merged = true; merged; ) {
      merged = false;
      for (let i = 0; i < tops.length && !merged; i++)
        for (let j = i + 1; j < tops.length && !merged; j++) {
          const p = tops[i], q = tops[j];
          if (p.a0 < q.a1 && q.a0 < p.a1 && p.d0 < q.d1 && q.d0 < p.d1) {
            tops[i] = { a0: Math.min(p.a0, q.a0), a1: Math.max(p.a1, q.a1), d0: Math.min(p.d0, q.d0), d1: Math.max(p.d1, q.d1), st: Math.min(p.st, q.st) };
            tops.splice(j, 1);
            merged = true;
          }
        }
    }
    for (const b of tops) {
      if (patches.some((p) => p.a0 < b.a1 && b.a0 < p.a1 && p.d0 < b.d1 && b.d0 < p.d1)) continue;
      patches.push({ a0: b.a0, a1: b.a1, d0: b.d0, d1: b.d1, as: lines(b.a0, b.a1, b.st), ds: lines(b.d0, b.d1, b.st) });
    }
    // the lifts' decks: where the level shelf melts into the face (unless a trail's patch is there already)
    for (const D of decks) {
      const b = box(D.a0 - DECK.blend, D.a1 + DECK.blend, D.d0 - DECK.blend, D.d1 + D.bu);
      if (patches.some((p) => p.a0 < b.a1 && b.a0 < p.a1 && p.d0 < b.d1 && b.d0 < p.d1)) continue;
      patches.push({ ...b, as: lines(b.a0, b.a1, open), ds: lines(b.d0, b.d1, open) });
    }
    return [{ ...big0, holes: patches.map(({ a0, a1, d0, d1 }) => ({ a0, a1, d0, d1 })) }, ...patches.map((p) => ({ as: p.as, ds: p.ds, holes: [] }))];
  }
  // a summer area's start (BIKE_START): the band of d across the foot of its hill, round its lifts' bottom stations
  const baseD = A.lifts.map((L) => L.base[1]), start = A.summer && baseD.length ? [Math.min(...baseD) - BIKE_START.below, Math.max(...baseD) + BIKE_START.above] : null;

  return {
    id: A.id,
    name: A.name,
    blurb: A.blurb,
    say: A.say, // (a word or two of it, for a ride's "Where to?")
    spec: A,
    bearing,
    toLocal,
    toWorld,
    mask,
    face,
    snowAt,
    heightAt,
    normalAt,
    corridor,
    /** What the last `corridor` call found: the nearest point of its trail (s, l, …). */
    nearestOf: NP,
    trails,
    byId,
    along,
    rails,
    lifts,
    spots,
    lodges,
    upRy,
    trees,
    snow: SNOW,
    snowPlan,
    lodge: Boolean(A.lodge),
    inPlaza: (a, d) => d < A.plaza[1] + 2 && d > A.plaza[0] - 30 && a > A.a0 + 40 && a < A.a1 - 40,
    inStart: (a, d) => Boolean(start) && d > start[0] && d < start[1] && mask(a, d) > 0.5,
    // (a summer area's hill: from its start up, its trails, lift tops and slopes; not its plaza or the flat grass round it)
    inHill: (a, d) => Boolean(start) && d > start[0] && mask(a, d) > 0.35,
    onFace: (a, d) => mask(a, d) > 0.02 && d > A.plaza[0] - 20,
    corners: [toWorld(A.a0, A.d0), toWorld(A.a1, A.d0), toWorld(A.a1, A.d1), toWorld(A.a0, A.d1)],
  };
}

function build(doc) {
  const [bx0, bz0, bx1, bz1] = doc.bounds;
  const R = doc.reach;
  const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
  const excess = (x, z) => Math.max(bx0 - x, x - bx1, bz0 - z, z - bz1, 0);
  const floorAt = (x, z) => {
    const e = excess(x, z);
    return e <= R.margin ? -Infinity : R.from + (e - R.margin) / R.slope;
  };
  // the ranges as they stand past the field: the highest layer at (x, z)
  function layersAt(x, z) {
    let h = BASE;
    for (const L of LAYERS) {
      const v = layerHeight(L, x, z, cx, cz); // (no airspace floor over them now: they stay under RING.cap)
      if (v > h) h = v;
    }
    return h;
  }
  // the field's crest round the ring (FIELD): its radius and height at every quarter degree. On an area's span its own
  // crest (its `top` across it); between two, from the one's end to the other's, rising in the middle (less in the pass)
  const crest = edgeCorners(cx, cz, 0), nC = crest.length;
  const byBearing = [...AREAS].sort((p, q) => p.bearing - q.bearing);
  const RC = new Float32Array(FIELD_N), HC = new Float32Array(FIELD_N), RE = new Float32Array(FIELD_N);
  for (let i = 0; i < FIELD_N; i++) {
    const th = (i / FIELD_N) * TAU, ux = Math.cos(th), uz = Math.sin(th);
    for (let k = 0; k < nC; k++) {
      const [ax, az] = crest[k], [bx, bz] = crest[(k + 1) % nC];
      // the ray from the centre (t > 0) across this side (0 <= u <= 1)
      const ex = bx - ax, ez = bz - az, den = ux * ez - uz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - cx) * ez - (az - cz) * ex) / den, u = ((ax - cx) * uz - (az - cz) * ux) / den;
      if (t <= 0 || u < -1e-9 || u > 1 + 1e-9) continue;
      RC[i] = t;
      const A = byBearing[k >> 1];
      if (k % 2 === 0) HC[i] = table(A.top, lerp(A.a0, A.a1, u));
      else {
        const B = byBearing[((k >> 1) + 1) % byBearing.length], w = u * u * (3 - 2 * u);
        let da = th - WEST;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        const pass = 1 - 0.72 * Math.exp(-Math.pow(da / 0.5, 2));
        HC[i] = lerp(table(A.top, A.a1), table(B.top, B.a0), w) + FIELD.bump * pass * Math.sin(Math.PI * u) * (0.55 + 0.45 * noiseAt(ux * 6, uz * 6, 501));
      }
      break;
    }
    RE[i] = RC[i] + 6;
  }
  const crestAt = (th, T) => {
    const f = ((th / TAU) * FIELD_N + FIELD_N) % FIELD_N, i = Math.floor(f), k = f - i;
    return T[i] + (T[(i + 1) % FIELD_N] - T[i]) * k;
  };
  /**
   * The ring's ground at (x, z) round the areas: the field this side of its crest, melting into the ranges past it.
   * (Inside an area's mask its own face takes over: buildArea's heightAt.)
   */
  // beside an area the field comes to its bare face at its edge (FIELD.meet): where two areas' reaches overlap, to both
  let beside = []; // (the areas, once built)
  const LOC3 = [0, 0];
  // (it's the field's lie of the land that gives way: its spurs, valleys and mountains stand on as they were, fading out
  // only toward the area's own edge)
  const FB = { base: 0, land: false, e: 0 };
  // Sendy's Quadlands (atv/site.js): the field levelled under the ATV park, in a gap between two areas (once they're built)
  let quad = null;
  function rangesAt(x, z) {
    const h = rangesRaw(x, z);
    return shoreWith(Math.hypot(x - cx, z - cz), quad ? quad.pad(x, z, h) : h); // (Sendy Beach round the foot of it all)
  }
  function rangesRaw(x, z) {
    const h = fieldAt(x, z, FB);
    if (FB.e > 120) return h; // (past the crest it falls away on its own)
    let ws = 0, hs = 0, near = Infinity;
    for (const A of beside) {
      const S = A.spec;
      A.toLocal(x, z, LOC3);
      const a = LOC3[0], d = LOC3[1], side = Math.max(S.a0 - a, 0, a - S.a1);
      if (side >= FIELD.meet || d < S.plaza[0] - 40 || d > S.ridge + 120) continue;
      // (from the plaza up to its crest; past the crest the field falls away on its own)
      const w = (1 - smooth(0, FIELD.meet, side)) * smooth(S.plaza[0] - 40, S.plaza[0], d) * (1 - smooth(S.ridge, S.ridge + 120, d));
      if (w <= 0) continue;
      ws += w;
      hs += w * A.face(a, d);
      near = Math.min(near, side);
    }
    if (ws <= 0) return h;
    const k = Math.min(1, ws) * (1 - smooth(0, 120, FB.e)), base = FB.base;
    const out = base + (hs / ws - base) * k + (h - base) * (1 - k * (1 - smooth(0, FIELD.meet / 2, near)));
    return FB.land ? Math.max(out, 2.5) : out;
  }
  /** The field's own ground at (x, z) (before it meets the areas); its lie of the land, without its spurs, valleys and mountains, in `parts.base`. */
  function fieldAt(x, z, parts = {}) {
    const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz);
    parts.land = false;
    parts.e = -Infinity;
    if (r < FIELD.in) return (parts.base = BASE);
    const th = Math.atan2(dz, dx), Rc = crestAt(th, RC), e = r - Rc;
    parts.e = e;
    if (e >= FIELD.blend) return (parts.base = layersAt(x, z));
    const ux = dx / r, uz = dz / r;
    // the crest's height here, with its peaks
    const cp = noiseAt(ux * 3.6 + 31, uz * 3.6 - 17, 503);
    const top = crestAt(th, HC) + FIELD.crest * Math.pow(Math.max(0, cp * 1.6 - 0.6), 1.4);
    if (e > 0) {
      const fall = top - 0.45 * softRamp(e, 120);
      const k = smooth(10, FIELD.blend, e);
      return (parts.base = k > 0 ? fall + (layersAt(x, z) - fall) * k : fall);
    }
    const s = (r - FIELD.shore) / (Rc - FIELD.shore);
    if (s <= 0) return (parts.base = Math.max(BASE, -4 + (r - FIELD.shore) * 0.5));
    let h = -4 + (top + 4) * Math.pow(s, 1.25);
    parts.base = h;
    const mid = Math.pow(4 * s * (1 - s), 0.7);
    // spurs and valleys down the slope: waves round the ring (`waves` of them, about 300–500 m apart), each wandering a
    // little and of its own depth, rounded at the top and at the bottom (never a knife edge, never a slot)
    const ph = FIELD.waves * th + 1.8 * noiseAt(ux * 3 + 11, uz * 3 - 7, 509) + 1.4 * noiseAt(x / 600, z / 600, 507);
    h += FIELD.valley * mid * (0.5 * Math.cos(ph) - 0.1) * (0.55 + 0.45 * noiseAt(ux * 5 - 2, uz * 5 + 3, 511));
    // mountains standing out of the slopes
    const m = noiseAt(x / 640 + 3.3, z / 640 - 1.7, 513);
    h += FIELD.peaks * Math.pow(Math.max(0, m * 1.7 - 0.7), 1.5) * Math.pow(Math.sin(Math.PI * s), 0.7);
    // land from just up the shore (no pools of sea up in the valleys)
    parts.land = s > 0.12;
    return s > 0.12 ? Math.max(h, 2.5) : h;
  }
  /** The field's mesh height at (x, z) (mountains.js): the ground, sunk under an area's snow where one is. */
  function fieldSunk(x, z) {
    const A = areaAt(x, z, LOC2);
    if (!A) return rangesAt(x, z); // (an area's mask is over 0 wherever areaAt names it)
    const k = A.mask(LOC2[0], LOC2[1]);
    // (near the area's edge it lies on the area's own ground, a hair under it, and sinks only further in: a field triangle
    // reaching over the snow's edge keeps its corners on the snow, so the two meet with no step, no gap and no lump)
    return A.heightAt(x, z) - 0.6 * smooth(0, 0.15, k) - RESORT.sink * smooth(0.15, 0.6, k);
  }
  /** The field's mesh as mountains.js draws it at quality `tier` (its triangles, not its maths) at (x, z). */
  const FIELD_L = { id: "field", R0: FIELD.in, R1: FIELD.out, cols: FIELD.cols, rows: FIELD.rows };
  function fieldMeshAt(x, z, tier) {
    const { cols, rows } = layerGrid(FIELD_L, tier);
    return polarWith(FIELD_L, cols, rows, (c, r, X, Z) => fieldSunk(X, Z), x, z, cx, cz) ?? fieldSunk(x, z);
  }
  /**
   * An area's snow mesh vertex at (a, d) (ski/scene.js builds every grid of it from these, at quality `tier`): its snow,
   * melting into the ring's ground over its blend, and over the last few metres to its edge onto the field's mesh as
   * drawn, so the two meet with no step and no gap (the field lies a hair under the snow there: fieldSunk).
   */
  function snowVertex(A, a, d, x, z, info, tier) {
    const m = A.mask(a, d);
    const r = m > 0 ? A.snowAt(a, d, x, z, info) : 0;
    const hr = m < 1 ? rangesAt(x, z) : 0;
    const h = m >= 1 ? r : m <= 0 ? hr : hr + (r - hr) * m;
    const e = 1 - smooth(0, 0.15, m);
    return e > 0 ? h + (fieldMeshAt(x, z, tier) + 0.6 * smooth(0, 0.15, m) - h) * e : h;
  }
  /** How snowy the field is at (x, z): all of it this side of the edge, melting into the ranges' look past it. */
  const fieldCover = (x, z) => {
    const dx = x - cx, dz = z - cz;
    return 1 - smooth(15, 110, Math.hypot(dx, dz) - crestAt(Math.atan2(dz, dx), RE));
  };
  const areas = AREAS.map((A) => buildArea(A, { cx, cz, rangesAt }));
  beside = areas;
  quad = quadSite(cx, cz, rangesRaw);
  const summit = areas[0];
  const P = [0, 0];
  /** The area whose ground (x, z) is in (its blend included), with its (a, d) in `out`; null out on the bare ring. */
  function areaAt(x, z, out = P) {
    for (const A of areas) {
      A.toLocal(x, z, out);
      if (A.mask(out[0], out[1]) > 0) return A;
    }
    return null;
  }
  const L2 = [0, 0];
  /** The ground's height at world (x, z) on every mountain (the sea's floor out past them: BASE). */
  function heightAt(x, z) {
    const A = areaAt(x, z, L2);
    return A ? A.heightAt(x, z) : rangesAt(x, z);
  }
  /** A summer area's ground at (x, z) (Sendy's Shredlands': dirt and grass, no snow, no skis)? */
  function summerAt(x, z) {
    const A = areaAt(x, z, L2);
    return Boolean(A?.spec.summer) && A.mask(L2[0], L2[1]) > 0.35;
  }
  /** A summer area's start (BIKE_START: the grass at the foot of its hill, by its lifts' loading spots)? */
  function bikeStartAt(x, z) {
    const A = areaAt(x, z, L2);
    return Boolean(A?.spec.summer) && A.inStart(L2[0], L2[1]);
  }
  /** A summer area's hill (its start and everything up from it: the trails, the lifts' tops, the slopes)? Your bike's. */
  function bikeHillAt(x, z) {
    const A = areaAt(x, z, L2);
    return Boolean(A?.spec.summer) && A.inHill(L2[0], L2[1]);
  }
  /** The ground's normal there (unit, up), from the heights 0.5 m round it. */
  function normalAt(x, z, out = [0, 1, 0], e = 0.5) {
    const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz, n = Math.hypot(nx, ny, nz);
    out[0] = nx / n;
    out[1] = ny / n;
    out[2] = nz / n;
    return out;
  }
  const trails = areas.flatMap((A) => A.trails);
  const byId = new Map(trails.map((t) => [t.id, t]));
  const areaOf = new Map(areas.flatMap((A) => A.trails.map((T) => [T.id, A])));
  /** Which trail (x, z) is on, and where along it: { trail, s, l, groomed, area } (trail null off-piste). */
  function trailAt(x, z) {
    const info = { trail: null, s: 0, l: 0, groomed: 0, area: null };
    const loc = [0, 0];
    const A = areaAt(x, z, loc);
    if (A && A.mask(loc[0], loc[1]) > 0.5) (info.area = A), A.snowAt(loc[0], loc[1], x, z, info);
    return info;
  }
  /** On the mountains at all: an area's face, the ring standing out of the sea, or Sendy Beach round its foot. */
  const onMountains = (x, z) => {
    if ((x - cx) ** 2 + (z - cz) ** 2 >= BEACH.r * BEACH.r) return true;
    const loc = [0, 0];
    const A = areaAt(x, z, loc);
    return (A && A.onFace(loc[0], loc[1])) || rangesAt(x, z) > 1.5;
  };
  /** How much the ground at (x, z) is Sendy Beach's sand (terrain.js sandOf): 1 on it, 0 off it (no skis on the sand). */
  const sandAt = (x, z) => {
    const r = Math.hypot(x - cx, z - cz);
    return r > BEACH.r + BEACH.reach[1] ? 0 : sandOf(r, heightAt(x, z));
  };
  /** On an area's plaza (you walk there; skis come on past it). */
  const inPlaza = (x, z) => {
    const loc = [0, 0];
    for (const A of areas) if ((A.toLocal(x, z, loc), A.inPlaza(loc[0], loc[1]))) return true;
    return false;
  };
  const along = (trailId, s, l = 0) => areaOf.get(trailId).along(byId.get(trailId), s, l);

  // the course (Send Summit's Send Cup): start line, gates (their two poles), finish line, in world (x, z)
  const course = (() => {
    const C = COURSE;
    const line = (s, half) => {
      const c = along(C.trail, s);
      return { s, a: [c.x - c.ax * half, c.z - c.az * half], b: [c.x + c.ax * half, c.z + c.az * half], c: [c.x, c.z], down: [c.dx, c.dz] };
    };
    const gates = [];
    for (let i = 0; i < C.gates; i++) {
      const s = C.first + C.every * i, l = (i % 2 ? 1 : -1) * C.swing;
      const g = along(C.trail, s, l);
      gates.push({ i, s, l, red: i % 2 === 0, a: [g.x - g.ax * (C.width / 2), g.z - g.az * (C.width / 2)], b: [g.x + g.ax * (C.width / 2), g.z + g.az * (C.width / 2)], c: [g.x, g.z] });
    }
    const hut = along(C.trail, 3);
    return { ...C, startLine: line(C.start.s, C.start.half), finishLine: line(C.finish.s, C.finish.half), gateList: gates, hut: { x: hut.x, z: hut.z, y: heightAt(hut.x, hut.z), dx: hut.dx, dz: hut.dz } };
  })();

  const rails = areas.flatMap((A) => A.rails);
  /**
   * The rail under (x, z) whose top is within reach of feet at y: { rail, top, k (0..1 along it), d (m along it), dx, dz
   * (its way along there, level) } or null.
   */
  function railAt(x, z, y, below = 0.35, above = 0.7) {
    for (const r of rails) {
      if (Math.abs(x - r.pts[0].x) > r.hlen + 2 && Math.abs(z - r.pts[0].z) > r.hlen + 2) continue;
      for (let i = 1; i < r.pts.length; i++) {
        const p = r.pts[i - 1], q = r.pts[i], ex = q.x - p.x, ez = q.z - p.z, L2 = ex * ex + ez * ez, L = Math.sqrt(L2);
        const k = ((x - p.x) * ex + (z - p.z) * ez) / L2;
        if (k < 0 || k > 1) continue;
        if (Math.hypot(x - p.x - ex * k, z - p.z - ez * k) > r.hw + 0.25) continue;
        const top = lerp(p.y, q.y, k);
        if (y >= top - below && y <= top + above) return { rail: r, top, k: (r.at[i - 1] + L * k) / r.hlen, d: r.at[i - 1] + L * k, dx: ex / L, dz: ez / L };
      }
    }
    return null;
  }
  /** A rail's point d m along it (level): { x, y, z, dx, dy, dz (its way along there, unit, dy up) }. */
  function railPoint(r, d, out = {}) {
    let i = 1;
    while (i < r.pts.length - 1 && r.at[i] < d) i++;
    const p = r.pts[i - 1], q = r.pts[i], L = r.at[i] - r.at[i - 1], k = clamp((d - r.at[i - 1]) / L, 0, 1);
    out.x = lerp(p.x, q.x, k);
    out.y = lerp(p.y, q.y, k);
    out.z = lerp(p.z, q.z, k);
    const ex = q.x - p.x, ey = q.y - p.y, ez = q.z - p.z, n = Math.hypot(ex, ey, ez);
    out.dx = ex / n;
    out.dy = ey / n;
    out.dz = ez / n;
    out.seg = i - 1;
    return out;
  }
  const pipes = trails.filter((T) => T.pipe);
  /** The superpipe at (x, z): { T, l (m across from its middle, + right going down), ax, az (the way + l is, level), wall (0 on its floor, 1 at its lip) } or null. */
  function pipeAt(x, z) {
    for (const T of pipes) {
      const A = areaOf.get(T.id), Q = A.toLocal(x, z, [0, 0]), w = A.corridor(T, Q[0], Q[1]);
      const o = A.nearestOf;
      if (w <= 0.5 || o.s < 0 || o.s > T.len) continue;
      const p = A.along(T, o.s);
      // (along()'s ax, az point the other way from + l)
      return { T, l: o.l, ax: -p.ax, az: -p.az, wall: clamp((Math.abs(o.l) - PIPE.flat / 2) / (PIPE_HALF - PIPE.flat / 2), 0, 1) };
    }
    return null;
  }
  const lifts = areas.flatMap((A) => A.lifts);
  /** A point `dist` metres along lift L's rope (its centre line, horizontal metres) from the bottom: { x, y, z, k } (k: 0..1). */
  function liftAt(L, dist, out = { x: 0, y: 0, z: 0, k: 0 }) {
    L.centre(dist, out);
    out.k = clamp(dist / L.len, 0, 1);
    return out;
  }

  // --- what's drawn, and so what you stand on ------------------------------------------------------------------------------
  // Each area's snow mesh (ski/scene.js) samples heightAt on a grid, with finer patches where the ground turns sharply;
  // under it the ring's meshes (mountains.js) sink RESORT.sink m. Off the snow the ring's meshes are the ground (coarser
  // than their maths: `groundWith` takes what's drawn there), so feet and the camera never end up in rock.
  const LOC2 = [0, 0];
  /**
   * A range's vertex height at (x, z) (mountains.js draws these): its own past the field's mesh, and out of sight under
   * it (the sea's floor) within it, rising back to its own over its last 25 m (where the field is the ranges' own).
   */
  function sunk(L, x, z) {
    const r = Math.hypot(x - cx, z - cz);
    if (r <= FIELD.out - 25) return BASE;
    const h = layerHeight(L, x, z, cx, cz);
    return r >= FIELD.out ? h : BASE + (h - BASE) * smooth(FIELD.out - 25, FIELD.out, r);
  }
  const inBox = (b, a, d) => a >= b.a0 && a <= b.a1 && d >= b.d0 && d <= b.d1;
  /**
   * The ground as drawn: the higher of an area's snow triangles (`snowAt(area, a, d)`: snowSurface over its built grids)
   * and the ring's (`surfaceAt(x, z)`: mountains.js `ranges.surfaceAt`); off the snow, the ring's. Both are coarser than
   * the noise they sample (by metres on rough ground), so this, not heightAt, is what you stand on.
   */
  function groundWith(surfaceAt, snowAt) {
    const Q = [0, 0];
    return (x, z) => {
      const r = surfaceAt(x, z);
      for (const A of areas) {
        A.toLocal(x, z, Q);
        if (inBox(A.snow, Q[0], Q[1])) return Math.max(r, snowAt(A, Q[0], Q[1]));
      }
      return r;
    };
  }

  return {
    center: [cx, cz],
    floorAt,
    sunk,
    /** The ski field's mesh (mountains.js): its polar grid (`L`, like a range's), heights and snow. */
    field: { L: FIELD_L, heightAt: fieldSunk, cover: fieldCover, meshAt: fieldMeshAt },
    snowVertex,
    /** The field's crest round the ring at bearing th (radians, atan2(z, x)): { r, h } (its peaks left out). */
    crestAt: (th) => ({ r: crestAt(th, RC), h: crestAt(th, HC) }),
    areas,
    /** Sendy's Quadlands: the ATV park's site (atv/site.js quadSite: its pad is in rangesAt, its dirt is its own). */
    quad,
    areaAt,
    groundWith,
    heightAt,
    normalAt,
    rangesAt,
    rangesRaw,
    trailAt,
    onMountains,
    inPlaza,
    along,
    mask: (x, z) => {
      const A = areaAt(x, z, LOC2);
      return A ? A.mask(LOC2[0], LOC2[1]) : 0;
    },
    trails,
    byId,
    areaOf,
    course,
    rails,
    railAt,
    railPoint,
    pipeAt,
    summerAt,
    sandAt,
    bikeStartAt,
    bikeHillAt,
    lifts,
    liftAt,
    lodges: areas.flatMap((A) => A.lodges), // (every area's base lodges; Send Summit's Lodge is M.plaza.lodge)
    trees: () => areas.flatMap((A) => A.trees()),
    // Send Summit's (the first area: the Lodge, the Send Cup)
    summit,
    plaza: summit.spots,
    upRy: summit.upRy,
    toLocal: summit.toLocal,
    toWorld: summit.toWorld,
    snow: summit.snow,
    snowPlan: summit.snowPlan,
    corners: summit.corners,
  };
}

/**
 * The snow's surface from its built grids (M.snowPlan's, each with its vertex heights H at j * as.length + i): a patch's
 * triangles where one is, else the big grid's; split on the (i+1, j)–(i, j+1) diagonal like ski/scene.js. → (a, d) => h.
 */
export function snowSurface([big, ...patches]) {
  const order = [...patches, big];
  const cell = (arr, v) => {
    let lo = 0, hi = arr.length - 2;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (arr[m] <= v) lo = m;
      else hi = m - 1;
    }
    return lo;
  };
  return (a, d) => {
    for (const { as, ds, H } of order) {
      if (a < as[0] || a > as[as.length - 1] || d < ds[0] || d > ds[ds.length - 1]) continue;
      const i = cell(as, a), j = cell(ds, d), n = as.length;
      const u = (a - as[i]) / (as[i + 1] - as[i]), v = (d - ds[j]) / (ds[j + 1] - ds[j]);
      const h0 = H[j * n + i], h1 = H[j * n + i + 1], h2 = H[(j + 1) * n + i], h3 = H[(j + 1) * n + i + 1];
      return u + v <= 1 ? h0 + u * (h1 - h0) + v * (h2 - h0) : h3 + (1 - u) * (h2 - h3) + (1 - v) * (h1 - h3);
    }
    return -Infinity;
  };
}

/**
 * Closes a patch's seam with the big grid round it (a snow plan's grids, as snowSurface takes them): its border's vertices
 * (on the big grid's lines) take the big grid's own triangles' heights there, so no slit opens between the two where the
 * patch's finer rows meet the big grid's longer edges. → the border's indices (their heights changed in place).
 */
export function sealPatch(patch, big) {
  const bigAt = snowSurface([big]), { as, ds, H } = patch, n = as.length, out = [];
  for (let j = 0; j < ds.length; j++)
    for (let i = 0; i < n; i++) {
      if (i > 0 && i < n - 1 && j > 0 && j < ds.length - 1) continue;
      const h = bigAt(as[i], ds[j]);
      if (Number.isFinite(h)) (H[j * n + i] = h), out.push(j * n + i);
    }
  return out;
}

/** A polyline rounded at its corners (Catmull-Rom through its points) and resampled about every `step` m. */
function smoothLine(pts, step) {
  if (pts.length < 3) {
    const [p, q] = pts, n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
    return Array.from({ length: n + 1 }, (_, i) => [lerp(p[0], q[0], i / n), lerp(p[1], q[1], i / n)]);
  }
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const c = (k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([c(0), c(1)]);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

/** Does the move from (x, z) a to b cross the segment p–q? Returns the fraction along a→b, or -1. */
export function crossAt(a, b, p, q) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = q[0] - p[0], sz = q[1] - p[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((p[0] - a[0]) * sz - (p[1] - a[1]) * sx) / den, u = ((p[0] - a[0]) * rz - (p[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}
