// Send Skiing's ten courses (UNIVERSE.md §4 "Send Skiing"): each a mountain side of its own, as pure maths (no three.js,
// no DOM: the server's game/meta/skiing.mjs judges every run on the same snow, and node tests ski them all). The skiing
// itself is Sendy Universe's own (meta/ski/ride.js, unchanged): a course is only the ground it skis on.
//
// A course runs down +z from its start wand (z = 0) to its finish line (z = length): a centre line that sways (`bends`),
// a pitch that changes on the way (`pitch`), a groomed piste (`half` m either side) in a shallow dish with banks beyond
// it, berms in the bends, rollers, kickers and drops, trees beside it (and, in the glades, on it), and gates: two poles
// `width` m apart, one side then the other. A gate counts when you ski between its poles; a missed gate adds
// RULES.penaltyMs to your time (the Send Cup's rule), more than half of them missed is no time at all.
//
//   const K = courseOf("bunny");  K.heightAt(x, z)  K.normalAt(x, z, out)  K.treeAt(x, z)  K.gates  K.slots  K.xLine(z)
//   judgeGates(K, next, ax, az, bx, bz, hit) → next      the gates a move goes by, in order
import { KICKERS, PIPE, PIPE_HALF, PIPE_WALL, kickerLen, pipeProfile, trickScore } from "../meta/ski/resort.js";
import { rinkOf, rinkSlots } from "./skate.js";
import { motorSlots, trackOf } from "./motor.js";
import { pin as clamp, smooth, lehmer as rngOf, seedOf, hash2 } from "../helpers.js";

const TAU = Math.PI * 2;
const rad = (d) => (d * Math.PI) / 180;
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v) * 2 - 1;
}
const fbm3 = (x, z) => (noise(x, z) + noise(x * 2.03 + 17.3, z * 2.03 - 9.1) * 0.5 + noise(x * 4.12 + 34.6, z * 4.12 - 18.2) * 0.25) / 1.75;

/** A change to a course's ground, its gates or its trees bumps this: the board keeps each version's times apart. */
export const COURSES_VERSION = 1;
export const RULES = {
  penaltyMs: 2000, // a missed gate (the Send Cup's: meta/ski/resort.js COURSE.penaltyMs)
  slack: 0.35, // m outside a pole that still counts (a ski's width)
  slots: 8, // racers side by side at the start
  slotGap: 2.3,
  slotZ: -1.4, // where they stand, behind the wand
  deck: 30, // m of flat start deck behind the wand
  ramp: 16, // m of start ramp, at least `rampDeg` steep
  rampDeg: 24,
  runout: 170, // m of ground past the finish: flat, then uphill, so everyone stops
  side: 96, // m either side of the centre line the mountain is made for
  back: 6, // m back up the hill from the furthest down you've been (downhill.js): a carve's swing, never a second go
  out: 84, // past this from the centre line you're off the course (the page puts you back on it)
  floorV: 34, // m/s: no run averages more from a standing start (ride.js SKI.maxSpeed is 33 on the snow)
  introMs: 6500, // before the count of every race: the helicopter sets the racers down at the start (heli.js)
};
/** The trail marks, as a ski area signs them. */
export const LEVELS = {
  green: { name: "Green", mark: "🟢", rank: 1, tip: "Gentle and wide" },
  blue: { name: "Blue", mark: "🟦", rank: 2, tip: "Faster, with real turns" },
  black: { name: "Black", mark: "◆", rank: 3, tip: "Steep and tight" },
  double: { name: "Double black", mark: "◆◆", rank: 4, tip: "Experts only" },
  park: { name: "Park", mark: "🟧", rank: 5, tip: "Tricks: the best score takes it" },
};

/**
 * The ten courses, easiest first. All original: their names, their lines and their gates.
 * - length (m, start to finish), pitch [[share of the way down, degrees]…], half (m: the piste's half width, a number or
 *   [[share, m]…]), bends [[m across, m from one to the next, phase]…], berm (how much the bends bank), dish (m the
 *   piste's edge is over its middle), bank (how steep the sides rise)
 * - rollers [[from z, to z, m from crest to crest, m high]…], kickers [[z, m across from the centre line, m high, kind]…]
 *   (kind "kick": a ramp that throws you up; "drop": a ledge you fall off)
 * - gates { first, every (m: a number, or a pattern), swing (m off the centre line, one side then the other), width, last }
 * - trees { gap (m of clear snow beside the piste), density (0–1), islands (every nth gate has trees on its far side) }
 */
export const COURSES = [
  {
    id: "bunny", name: "Bunny Send", emoji: "🐰", level: "green", style: "First turns", theme: "morning",
    blurb: "A wide, gentle hill with big friendly gates: learn to carve here.",
    length: 760, pitch: [[0, 12], [0.35, 10.5], [0.7, 12.5], [1, 9]], half: 21, bends: [[9, 430, 0.4]], dish: 0.9,
    gates: { first: 70, every: 48, swing: 5, width: 9.5 }, trees: { gap: 9, density: 0.45 },
  },
  {
    id: "meadow", name: "Sendy Meadows", emoji: "🌼", level: "green", style: "Rolling cruiser", theme: "noon",
    blurb: "Soft S-bends over rolling meadows, with a few little waves to float over.",
    length: 940, pitch: [[0, 12], [0.3, 13.5], [0.55, 10.5], [0.8, 14], [1, 10]], half: 18, bends: [[17, 520, 1.1], [5, 210, 0]], dish: 0.8,
    rollers: [[330, 450, 40, 0.5], [690, 790, 38, 0.45]],
    gates: { first: 70, every: 44, swing: 6, width: 8.5 }, trees: { gap: 7, density: 0.5 },
  },
  {
    id: "pines", name: "Whispering Pines", emoji: "🌲", level: "blue", style: "Giant slalom", theme: "snowfall",
    blurb: "A giant slalom down a corridor of pines: keep your rhythm and stay out of the trees.",
    length: 980, pitch: [[0, 15], [0.25, 16.5], [0.5, 14], [0.75, 17.5], [1, 13]], half: 13.5, bends: [[22, 470, 0.5], [6, 180, 2]], dish: 0.7,
    gates: { first: 64, every: 35, swing: 5.2, width: 7 }, trees: { gap: 3, density: 0.85 },
  },
  {
    id: "corduroy", name: "Corduroy Cruiser", emoji: "〰️", level: "blue", style: "Super-G", theme: "golden",
    blurb: "Fresh corduroy and long fast arcs: tuck the straights, set an edge early.",
    length: 1150, pitch: [[0, 16], [0.2, 17.5], [0.45, 15], [0.7, 18.5], [1, 14]], half: 19, bends: [[34, 640, 0], [9, 260, 1]], dish: 0.8, berm: 1.2,
    gates: { first: 80, every: 62, swing: 8.5, width: 9 }, trees: { gap: 6, density: 0.6 },
  },
  {
    id: "rollers", name: "Roller Coaster", emoji: "🎢", level: "blue", style: "Ski cross", theme: "bluebird",
    blurb: "Banked turns, rollers and three kickers, everyone on the hill at once.",
    length: 1060, pitch: [[0, 15], [0.3, 17], [0.6, 14.5], [0.85, 17], [1, 13]], half: 14, bends: [[25, 310, 0.2]], dish: 0.8, berm: 1.9,
    rollers: [[110, 215, 34, 0.5], [470, 575, 36, 0.55], [790, 880, 34, 0.5]],
    kickers: [[330, 0, 1.0, "kick"], [660, 0, 1.15, "kick"], [950, 0, 1.05, "kick"]],
    gates: { first: 74, every: 52, swing: 1.5, width: 9 }, trees: { gap: 5, density: 0.55 },
  },
  {
    id: "slalom", name: "Send Slalom", emoji: "🚩", level: "black", style: "Slalom", theme: "night",
    blurb: "Tight gates, one after another, under the floodlights. Quick feet: every miss costs two seconds.",
    length: 720, pitch: [[0, 19], [0.3, 21], [0.6, 19.5], [0.85, 22], [1, 17]], half: 13, bends: [[6, 520, 0.3]], dish: 0.6,
    gates: { first: 50, every: [19, 19, 19, 17, 17, 21], swing: 3.1, width: 5.6 }, trees: { gap: 6, density: 0.5 },
  },
  {
    id: "glades", name: "Twilight Glades", emoji: "🌌", level: "black", style: "Tree run", theme: "dusk",
    blurb: "Stands of pines grow right on the run: the gates thread between them at dusk.",
    length: 1180, pitch: [[0, 19], [0.25, 21.5], [0.5, 19], [0.75, 22.5], [1, 16]], half: 21, bends: [[18, 540, 2]], dish: 0.8,
    gates: { first: 72, every: 41, swing: 8, width: 7.2 }, trees: { gap: 2, density: 0.9, islands: { every: 1, r: 4.6, n: 7 } },
  },
  {
    id: "glacier", name: "Glacier Run", emoji: "🧊", level: "black", style: "Super-G", theme: "glacier",
    blurb: "High on the ice, above the trees: long, steep and very fast, with rolls where the glacier breaks.",
    length: 1560, pitch: [[0, 21], [0.2, 23.5], [0.4, 20.5], [0.62, 25], [0.82, 22], [1, 17]], half: 22, bends: [[46, 760, 0], [13, 330, 1.3]], dish: 1, berm: 1.1,
    rollers: [[520, 640, 44, 0.9], [1120, 1230, 40, 0.85]],
    gates: { first: 90, every: 70, swing: 10.5, width: 10 }, trees: { gap: 30, density: 0 },
  },
  {
    id: "cornice", name: "Cornice Drop", emoji: "🪂", level: "double", style: "Steeps and drops", theme: "storm",
    blurb: "A narrow chute through the storm with four ledges to drop. Land it straight.",
    length: 1400, pitch: [[0, 25], [0.2, 28], [0.4, 25.5], [0.6, 29.5], [0.8, 27], [1, 19]], half: 11.5, bends: [[19, 390, 0], [6, 150, 1]], dish: 0.6,
    kickers: [[285, 0, 1.8, "drop"], [590, 0, 2.2, "drop"], [905, 0, 2.0, "drop"], [1190, 0, 2.4, "drop"]],
    gates: { first: 70, every: 39, swing: 4.4, width: 7.4 }, trees: { gap: 1.5, density: 0.9 },
  },
  {
    id: "fullsend", name: "The Full Send", emoji: "🚀", level: "double", style: "Downhill", theme: "alpenglow",
    blurb: "The big one: two kilometres flat out, three huge jumps and a compression that bites.",
    length: 2150, pitch: [[0, 27], [0.14, 31], [0.3, 27], [0.46, 32], [0.56, 20], [0.68, 30], [0.86, 28], [1, 19]], half: 14.5, bends: [[52, 820, 0.4], [17, 360, 2], [5, 150, 0]], dish: 0.8, berm: 1.3,
    rollers: [[1180, 1290, 46, 0.9]],
    kickers: [[430, 0, 1.15, "kick"], [1010, 0, 1.3, "kick"], [1730, 0, 1.2, "kick"]],
    gates: { first: 100, every: 86, swing: 8.5, width: 9.5 }, trees: { gap: 4, density: 0.7 },
  },
];
/**
 * The park events (event "park": tricks for points, not gates against the clock), on the ski mountains' own kickers,
 * rails, boxes and superpipe (meta/ski/resort.js KICKERS, RAIL_PROFILES, PIPE), scored by its own trickScore.
 * - (everything stands on one straight line down the middle: a hard turn between features would pump the speed up)
 * - park.kickers [[z of the ramp's foot, size, m across]…], park.rails [[z, m long, m across, "rail" | "box", profile]…],
 *   park.pipe [z it starts, z it ends]
 * - format: how a run's tricks add up (parkScore): "features" the best trick on each feature; "air" the best two
 *   tricks that differ; "pipe" the best four hits
 */
export const PARK_EVENTS = [
  {
    id: "slopestyle", name: "Send Slopestyle", emoji: "🏂", level: "park", style: "Slopestyle", theme: "bluebird", event: "park", format: "features",
    blurb: "Three rails, then three big kickers. Your best trick on each one counts.",
    length: 810, pitch: [[0, 17], [0.24, 14.5], [0.32, 17], [1, 17.5]], half: 23, dish: 0.25, rampDeg: 20,
    park: { rails: [[62, 14, 0, "box", "down"], [124, 16, 0, "rail", "kink"], [186, 13, 0, "box", "rainbow"]], kickers: [[255, "SL", 0], [420, "SL", 0], [585, "SL", 0]] },
    trees: { gap: 10, density: 0.4 },
  },
  {
    id: "bigair", name: "Send Big Air", emoji: "🚀", level: "park", style: "Big air", theme: "night", event: "park", format: "air",
    blurb: "Two huge kickers under the lights. Your two best tricks count, and they can't be the same one.",
    length: 690, pitch: [[0, 24], [0.2, 22], [1, 21]], half: 22, dish: 0.2, rampDeg: 26,
    park: { kickers: [[125, "XXL", 0], [372, "XXL", 0]] },
    trees: { gap: 12, density: 0.35 },
  },
  {
    id: "superpipe", name: "Send Superpipe", emoji: "〰️", level: "park", style: "Superpipe", theme: "golden", event: "park", format: "pipe",
    blurb: "Wall to wall down a 6.6 meter pipe. Your four best hits count: go high and land clean.",
    length: 560, pitch: [[0, 17], [0.14, 5], [0.3, 4], [1, 3.5]], half: 25, dish: 0, rampDeg: 16,
    park: { pipe: [24, 520] },
    trees: { gap: 12, density: 0.35 },
  },
  {
    // moguls: bump fields and two airs; the turns through the bumps, the airs and the clock all score (MOGUL_RULES)
    id: "moguls", name: "Send Moguls", emoji: "🥊", level: "park", style: "Moguls", theme: "morning", event: "park", format: "moguls",
    blurb: "Bumps top to bottom and two airs. Quick turns, clean tricks and a fast clock all score.",
    length: 330, pitch: [[0, 21], [1, 21]], half: 16, dish: 0.15, rampDeg: 21, par: 42_000,
    park: { kickers: [[96, "M", 0], [216, "M", 0]], bumps: { bands: [[22, 92], [126, 212], [246, 312]], A: 0.07, dig: 0.42, every: 3.8, lane: 3.4, half: 10 } },
    trees: { gap: 9, density: 0.45 },
  },
  {
    // aerials: two steep kickers that throw you up, not out (OWN_KICKERS): flips and twists
    id: "aerials", name: "Send Aerials", emoji: "🤸", level: "park", style: "Aerials", theme: "alpenglow", event: "park", format: "air", flips: true,
    blurb: "Two steep kickers that throw you straight up. Flip, twist and land it: two different jumps count.",
    length: 480, pitch: [[0, 23], [0.3, 22], [0.36, 5], [0.47, 5], [0.53, 21], [1, 22]], half: 20, dish: 0.2, rampDeg: 24,
    park: { kickers: [[40, "AIR1", 0], [268, "AIR2", 0]] },
    trees: { gap: 11, density: 0.4 },
  },
  {
    id: "railjam", name: "Send Rail Jam", emoji: "🛤️", level: "park", style: "Rail jam", theme: "dusk", event: "park", format: "features",
    blurb: "Six rails and boxes, every shape. Slide, press and spin off: the best on each one counts.",
    length: 480, pitch: [[0, 16], [1, 14.5]], half: 21, dish: 0.25, rampDeg: 20,
    park: { rails: [[58, 14, 0, "box", "flat"], [120, 16, 0, "rail", "down"], [184, 18, 0, "rail", "kink"], [248, 13, 0, "box", "rainbow"], [312, 12, 0, "rail", "gap"], [376, 18, 0, "box", "kink"]] },
    trees: { gap: 9, density: 0.45 },
  },
];
/** How a park run's tricks add up: the hits that count in the pipe (`hitGap` m apart at least), the tricks in big air. */
export const PARK_RULES = { pipeHits: 4, airBest: 2, minPts: 30, hitGap: 8 };
/**
 * Moguls: a turn is a swing of the skis from `turnDeg` one side of the fall line to the other, in a bump field, on the
 * snow, `turnGap` m or more down the hill from the last one; each is worth `turnPts`, up to `turnMax` of them; and every second under the course's par is worth `speedPts`,
 * up to `speedMax`.
 */
export const MOGUL_RULES = { turnDeg: 10, turnGap: 1, turnPts: 25, turnMax: 32, speedPts: 30, speedMax: 400 };
/**
 * Head to head: two courses side by side (`lanes`: m from the centre line to each one's own), the same gates in each;
 * a racer skis either, and the clock decides.
 */
export const DUELS = [
  {
    id: "dual", name: "Send Dual Slalom", emoji: "⚔️", level: "blue", style: "Dual slalom", theme: "bluebird", group: "duel", lanes: 7,
    blurb: "Two courses side by side, red and blue. Pick a lane and beat the skier next to you.",
    length: 620, pitch: [[0, 17], [0.5, 19], [1, 16]], half: 26, dish: 0.2, rampDeg: 22,
    gates: { first: 46, every: 19, swing: 2.6, width: 5.6 }, trees: { gap: 8, density: 0.5 },
  },
];
/**
 * Nordic: cross-country courses that roll (a pitch under 0 is a climb), skied on the legs (nordic.js): wide gates to
 * ski through, nothing to turn round. `ranges` [z, kind]: a biathlon's shooting ranges (nordic.js RANGE).
 */
export const NORDIC = [
  {
    id: "nordic", name: "Send Nordic Sprint", emoji: "💨", level: "blue", style: "Cross-country sprint", theme: "morning", group: "nordic", nordic: true,
    blurb: "Flats, two climbs and two fast descents. Hold W to push, and save your legs for the last climb.",
    length: 700, pitch: [[0, 2.5], [0.1, 1], [0.16, -5], [0.27, -5], [0.32, 6.5], [0.42, 5], [0.48, 1], [0.56, -6], [0.68, -6], [0.73, 7.5], [0.84, 4.5], [0.9, 0.5], [1, 1]], half: 8, dish: 0.06, rampDeg: 3, floorV: 11,
    gates: { first: 70, every: 90, swing: 0, width: 11 }, trees: { gap: 7, density: 0.7 },
  },
  {
    id: "biathlon", name: "Send Biathlon", emoji: "🎯", level: "black", style: "Biathlon", theme: "bluebird", group: "nordic", nordic: true,
    blurb: "Ski hard, then stop on the mat and shoot five targets, twice. Wait for steady sights: a miss costs 10 seconds.",
    length: 780, pitch: [[0, 2.5], [0.08, 1], [0.13, -5], [0.22, -5], [0.26, 5.5], [0.31, 0], [0.4, 0], [0.45, 5], [0.52, 1], [0.58, -6], [0.67, -5], [0.71, 0], [0.79, 0], [0.83, 6.5], [0.92, 3], [1, 1]], half: 9, dish: 0.05, rampDeg: 3, floorV: 11,
    gates: { first: 70, every: 96, swing: 0, width: 12 }, ranges: [[280, "prone"], [590, "standing"]], trees: { gap: 8, density: 0.6 },
  },
];
/** The ten race courses (gates against the clock), without the park events. */
export const RACES = COURSES.slice();
/**
 * Ski jumping: one hill (jump.js). `hill`: where the table ends (`lip`, m down the course), the table's length, the K
 * point and the hill size (m along the landing hill from the lip) and the points a metre. `queue`: everyone starts
 * from the same gate, one behind the other, and goes in turn (`gapMs` apart).
 */
export const JUMPS = [
  {
    id: "skijump", name: "Send Ski Jump", emoji: "🦅", level: "black", style: "Ski jumping", theme: "bluebird", event: "park", format: "jump", group: "jump", queue: true, gapMs: 3500,
    blurb: "One jump each, in turn. Time the take-off, hold the V, land a telemark: distance and style points.",
    length: 300, rampDeg: 0, floorV: 22, half: [[0, 5], [0.24, 4.5], [0.3, 15], [1, 18]], dish: 0.25, trees: { gap: 9, density: 0.55 },
    pitch: [[0, 0], [0.03, 0], [0.05, 35], [0.185, 35], [0.236, 11], [0.26, 11], [0.266, 19], [0.31, 30], [0.38, 36.5], [0.5, 35], [0.545, 33], [0.72, 0], [1, 0]],
    hill: { lip: 78, table: 6.5, k: 90, hs: 100, perM: 2 },
  },
];
/**
 * Sliding: three ice tracks, a sled each (sled.js). `chute`: the trough cut into the hill ({ w: half its width, wall:
 * its depth }, m); `sled`: bob, luge or skeleton. One sled at a time: everyone starts from the same block, `gapMs`
 * apart, each on their own clock (`stack`: the places are one place). No gates: the track is the course.
 */
const SLIDE = { event: "race", format: "sled", group: "sliding", stack: true, gapMs: 4000, dish: 0, berm: 0, bank: 0.2, rampDeg: 0, trees: { gap: 7, density: 0.6 } };
export const SLIDES = [
  {
    ...SLIDE, id: "bobsled", name: "Send Bobsled", emoji: "🛷", level: "blue", style: "Bobsled", theme: "bluebird", sled: "bob",
    blurb: "Push off, jump in and steer the heavy sled down the ice. It forgives a wall, but not two.",
    length: 1180, half: 7, chute: { w: 2.1, wall: 2.9 }, floorV: 25.5,
    pitch: [[0, 10], [0.05, 9], [0.12, 6], [0.3, 5.5], [0.5, 5.2], [0.7, 4.8], [0.88, 4.2], [1, 2.5]],
    bends: [[5.6, 190, 0.4], [1.9, 97, 2.1]],
  },
  {
    ...SLIDE, id: "skeleton", name: "Send Skeleton", emoji: "🧊", level: "black", style: "Skeleton", theme: "bluebird", sled: "skeleton",
    blurb: "Sprint, dive on head first and steer with a lean. Stay off the walls and the ice does the rest.",
    length: 1120, half: 7, chute: { w: 1.8, wall: 2.6 }, floorV: 25,
    pitch: [[0, 11], [0.05, 9.5], [0.12, 6.2], [0.32, 5.6], [0.55, 5.2], [0.75, 4.8], [0.9, 4], [1, 2.5]],
    bends: [[5, 170, 2.6], [2.1, 88, 0.3]],
  },
  {
    ...SLIDE, id: "luge", name: "Send Luge", emoji: "⚡", level: "double", style: "Luge", theme: "bluebird", sled: "luge",
    blurb: "Feet first and the fastest thing on the mountain. The lightest touch steers it; anything more costs you.",
    length: 1240, half: 7, chute: { w: 1.7, wall: 2.6 }, floorV: 26.5,
    pitch: [[0, 12], [0.045, 10], [0.11, 6.6], [0.3, 5.8], [0.52, 5.4], [0.74, 5], [0.9, 4.2], [1, 2.5]],
    bends: [[4.6, 160, 1.2], [2.3, 82, 3.4]],
  },
];
/**
 * The ice ovals (skate.js): flat ice in a snowy bowl, skated anticlockwise, everyone off the line at once, so many laps
 * back to it. `rink` { S: a straight's length, R: the turns' radius, w: half the track's width, laps }; the ground's
 * `length` is only as long as the oval needs.
 */
const ICE = { event: "race", format: "skate", group: "ice", pitch: [[0, 0], [1, 0]], rampDeg: 0, dish: 0, bank: 0.5, berm: 0, trees: { gap: 8, density: 0.6 } };
export const RINKS = [
  {
    ...ICE, id: "speedskate", name: "Send Speed Skating", emoji: "⛸️", level: "blue", style: "Long track", theme: "bluebird",
    blurb: "Two laps of the big oval at full stretch. Stride, hold a low line and spend your sprint where it counts.",
    rink: { S: 112, R: 27, w: 4.5, laps: 2 }, half: 38, floorV: 16.3,
  },
  {
    ...ICE, id: "shorttrack", name: "Send Short Track", emoji: "⛸️", level: "black", style: "Short track", theme: "dusk",
    blurb: "Five laps of a tight oval, all at once. Slow in, hug the blocks, sprint out, or the pads have you.",
    rink: { S: 28.85, R: 8.25, w: 3.5, laps: 5 }, half: 18, floorV: 13.2,
  },
];
/**
 * Curling (curling.js): one sheet on the flat, its hack `curl.z0` m in front of the start. Two sides of four, sixteen
 * stones in turn; the server plays every one. Won on points (a park event's rule: the best count takes it).
 */
export const CURLS = [
  { ...ICE, id: "curling", name: "Send Curling", emoji: "🥌", level: "blue", style: "Curling", theme: "glacier", event: "park", format: "curl",
    blurb: "Four a side, 16 stones. Set the broom, pick weight and turn, call the sweep: nearest the button scores.",
    curl: { z0: 5 }, length: 64, half: 15, floorV: 5, maxMs: 12 * 60_000 },
];
/**
 * Snow cross (motor.js): a closed track of groomed snow on the flat, a straight each side and a banked turn at each
 * end, table-tops to clear and a run of rollers, fenced both sides. Everyone off one line at once, so many laps back
 * to it. `motor`: what's ridden ("sled": a Send Snowmobile; "bike": a snow bike); `track` { S, R, w, laps, line: the
 * start and finish, m along the home straight, berm: the turns' banking (m), lumps: [[d, "table", up, top, down, h] |
 * [d, "rollers", n, gap, h]] }.
 */
const CROSS = { event: "race", format: "motor", group: "motor", pitch: [[0, 0], [1, 0]], rampDeg: 0, dish: 0, bank: 0.5, berm: 0, trees: { gap: 9, density: 0.6 } };
export const CROSSES = [
  {
    ...CROSS, id: "snowcross", name: "Send Snow Cross", emoji: "🏁", level: "black", style: "Snowmobiles", theme: "bluebird", motor: "sled",
    blurb: "Four laps on snowmobiles, all at once. Clear the table-tops, float the rollers, rail the banked turns.",
    track: { S: 120, R: 22, w: 7, laps: 4, line: 30, berm: 2.6, lumps: [[52, "table", 8, 8, 12, 1.6], [197, "rollers", 4, 8, 0.45], [245, "table", 9, 10, 14, 1.9]] }, half: 40, floorV: 36,
  },
  {
    ...CROSS, id: "snowbike", name: "Send Snow Bike Cross", emoji: "🏍️", level: "double", style: "Snow bikes", theme: "dusk", motor: "bike",
    blurb: "Four laps on snow bikes: a ski in front, a track behind. Tighter turns, less grip: brake early.",
    track: { S: 100, R: 18, w: 6, laps: 4, line: 26, berm: 2.4, lumps: [[44, "table", 7, 7, 11, 1.5], [163, "rollers", 4, 7, 0.4], [207, "table", 8, 8, 12, 1.7]] }, half: 35, floorV: 32,
  },
];
COURSES.push(...PARK_EVENTS, ...DUELS, ...NORDIC, ...JUMPS, ...SLIDES, ...RINKS, ...CURLS, ...CROSSES);
/** The groups the lobby shows the courses in. */
export const GROUPS = [
  { id: "race", name: "Races", tab: "Races", emoji: "🏁", list: RACES },
  { id: "park", name: "Park and freestyle", tab: "Park", emoji: "🏂", list: PARK_EVENTS },
  { id: "duel", name: "Head to head", tab: "Duel", emoji: "⚔️", list: DUELS },
  { id: "nordic", name: "Nordic", tab: "Nordic", emoji: "🎯", list: NORDIC },
  { id: "jump", name: "Ski jumping", tab: "Jump", emoji: "🦅", list: JUMPS },
  { id: "sliding", name: "Sliding", tab: "Sleds", emoji: "🛷", list: SLIDES },
  { id: "ice", name: "Ice", tab: "Ice", emoji: "⛸️", list: [...RINKS, ...CURLS] },
  { id: "motor", name: "Snow cross", tab: "Motor", emoji: "🏍️", list: CROSSES },
];
export const COURSE_IDS = COURSES.map((c) => c.id);
export const courseById = (id) => COURSES.find((c) => c.id === id) ?? null;

// a kicker's ramp (m long, m to each side) and the gate-free snow after it (m: its flight and the landing); a drop spans the piste
const KICK = { kick: { len: 14, hw: 6, clear: 78 }, drop: { len: 30, hw: 30, clear: 60 } };
const LIP = 1.2; // m from a lip's top back down to the snow
const SIZE_WORD = { S: "small", M: "medium", L: "large", XL: "big", SL: "big", XXL: "huge", AIR1: "single", AIR2: "double" };
// kickers of this game's own (the rest are the ski mountains': resort.js KICKERS): an aerials kicker stands steep, to
// throw you up more than out, onto a long steep landing
const OWN_KICKERS = { AIR1: { H: 3.0, L: 7, T: 4, D: 58, E: 17, R: 50, hw: 3 }, AIR2: { H: 3.9, L: 8.5, T: 5, D: 78, E: 23, R: 55, hw: 3 } };

/** A park kicker's height over the snow d m past its ramp's foot (the ski mountains' own shape: resort.js kickerAdd). */
function kickAdd(d, K) {
  if (d <= 0) return 0;
  if (d < K.L) return K.H * (d / K.L) ** 2;
  if (d < K.L + K.T) return K.H;
  const E = K.E ?? 0, e = K.L + K.T + K.D;
  if (d < e) return K.H - (K.H + E) * smooth(K.L + K.T, e, d);
  return E ? -E * (1 - smooth(e, e + K.R, d)) : 0;
}

function build(def) {
  // (an ice oval: the ground is as long as the oval and a margin at each end)
  const oval = def.rink ?? def.track ?? null; // (an ice oval, a snow-cross track: the ground is as long as it needs)
  const R = RULES, L = oval ? Math.ceil(28 + oval.S + 2 * (oval.R + oval.w)) : def.length, rng = rngOf(seedOf(def.id));
  // (a snow-cross track: its middle on the course's own, the home straight down one side; its lumps and banks are the ground's)
  const track = def.track ? trackOf({ ...def.track, x0: -def.track.R, z0: 14 + def.track.R + def.track.w }) : null;
  const z0 = -R.deck - 26, z1 = L + R.runout + 26, N = Math.ceil(z1 - z0) + 2;
  // --- the pitch down the hill, and the height it adds up to (a table a metre apart, read with a Hermite curve) ----------
  const knots = def.pitch, lastDeg = knots[knots.length - 1][1];
  const pitchAt = (z) => {
    if (z <= -2) return 0;
    if (z >= L) {
      const d = z - L;
      return d < 55 ? lastDeg * (1 - smooth(0, 55, d)) : -7.5 * smooth(55, 100, d); // the run-out: flat, then back uphill
    }
    const f = z / L;
    let i = 1;
    while (i < knots.length - 1 && knots[i][0] < f) i++;
    const a = knots[i - 1], b = knots[i];
    let deg = a[1] + (b[1] - a[1]) * smooth(a[0], b[0], f);
    deg += (Math.max(deg, def.rampDeg ?? R.rampDeg) - deg) * (1 - smooth(R.ramp * 0.5, R.ramp * 1.6, z)); // the start ramp
    return deg * smooth(-2, 3, z);
  };
  const S = new Float32Array(N), H = new Float64Array(N);
  for (let i = 0; i < N; i++) S[i] = -Math.tan(rad(pitchAt(z0 + i)));
  for (let i = 1; i < N; i++) H[i] = H[i - 1] + (S[i - 1] + S[i]) / 2;
  const hFin = H[Math.round(L - z0)];
  for (let i = 0; i < N; i++) H[i] -= hFin; // (the finish line is height 0)
  const base = (z) => {
    const f = clamp(z - z0, 0, N - 1.001), i = f | 0, t = f - i, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * H[i] + (t3 - 2 * t2 + t) * S[i] + (-2 * t3 + 3 * t2) * H[i + 1] + (t3 - t2) * S[i + 1];
  };
  // --- the centre line: straight out of the start, then its bends; straight on past the finish ----------------------------
  const bends = def.bends ?? [];
  const sway = (z) => {
    let x = 0;
    for (const [A, lam, ph] of bends) x += A * Math.sin((TAU * z) / lam + ph);
    return x * smooth(24, 120, z);
  };
  const xL = sway(L), dxL = (sway(L) - sway(L - 0.5)) / 0.5;
  const cx = (z) => (z <= L ? sway(z) : xL + dxL * 40 * (1 - Math.exp(-(z - L) / 40)));
  const curve = (z) => {
    if (z >= L || z <= 24) return 0;
    let c = 0;
    for (const [A, lam, ph] of bends) c -= A * (TAU / lam) ** 2 * Math.sin((TAU * z) / lam + ph);
    return c * smooth(24, 120, z) * (1 - smooth(L - 60, L, z));
  };
  // --- the piste's half width: room for everyone at the start, a wide corral at the finish ------------------------------
  const startHalf = def.queue || def.stack ? 0 : (R.slots * R.slotGap) / 2 + 3.2, hk = typeof def.half === "number" ? null : def.half;
  const halfAt = (z) => {
    let w = def.half;
    if (hk) {
      const f = clamp(z / L, 0, 1);
      let i = 1;
      while (i < hk.length - 1 && hk[i][0] < f) i++;
      w = hk[i - 1][1] + (hk[i][1] - hk[i - 1][1]) * smooth(hk[i - 1][0], hk[i][0], f);
    }
    w = Math.max(w, startHalf * (1 - smooth(34, 96, z)));
    return w + Math.max(0, 17 - w) * smooth(L - 46, L + 6, z);
  };
  const dish = def.dish ?? 0.8, bank = def.bank ?? 0.5, bermK = 16 * (def.berm ?? 1);
  const chute = def.chute ? { w: 1.9, wall: 2.6, ...def.chute } : null;
  const chuteK = (z) => (z > R.slotZ - 3 && z < L + R.runout - 30 ? 1 : smooth(R.slotZ - 8, R.slotZ - 3, z) * (1 - smooth(L + R.runout - 30, L + R.runout - 12, z)));
  if (chute) chute.from = R.slotZ - 8, chute.to = L + R.runout - 12;
  const rollers = def.rollers ?? [];
  const kickers = (def.kickers ?? []).map(([z, u, h, kind = "kick"]) => ({ z, u, h, kind, ...KICK[kind] }));
  // a park's own: kickers (each from its ramp's foot to the end of its landing), the superpipe dug into the piste
  const park = def.park ?? null;
  const kickerOf = (size) => KICKERS[size] ?? OWN_KICKERS[size];
  const jumps = (park?.kickers ?? []).map(([z, size, u = 0]) => ({ z, u, size, K: kickerOf(size), len: kickerLen(kickerOf(size)), lip: z + kickerOf(size).L }));
  const pipe = park?.pipe ? { from: park.pipe[0], to: park.pipe[1] } : null;
  // moguls: bands of bumps down the piste, each line of them half a bump out of step with the one beside it. What is
  // skied (heightAt) is the line a skier's legs make of them, crest to crest: `A` m of rise at each. The troughs between
  // are only drawn (digAt: `dig` m down), as the legs take them up.
  const bumps = park?.bumps ?? null;
  const bumpAt = (z) => Boolean(bumps) && bumps.bands.some((b) => z > b[0] && z < b[1]);
  /** A bump field's shape at (u across, z): 0 in a trough to 1 on a crest, and how much of a field is there (0 at its ends and sides). */
  function bumpShape(u, z, out) {
    out[0] = out[1] = 0;
    if (!bumps || Math.abs(u) >= bumps.half + bumps.lane) return out;
    for (let k = 0; k < bumps.bands.length; k++) {
      const b = bumps.bands[k];
      if (z <= b[0] || z >= b[1]) continue;
      const q = u / bumps.lane + 64, li = Math.floor(q), lu = q - li, ph = (z - b[0]) / bumps.every + (li & 1 ? 0.5 : 0);
      out[0] = 0.5 * (1 - Math.cos(TAU * ph)) * Math.sin(Math.PI * lu) ** 2;
      out[1] = smooth(b[0], b[0] + 5, z) * (1 - smooth(b[1] - 5, b[1], z)) * (1 - smooth(bumps.half, bumps.half + bumps.lane, Math.abs(u)));
    }
    return out;
  }
  const BS = [0, 0];
  /** How far under the skied snow the drawn snow is at (x, z): a mogul field's troughs (0 anywhere else). */
  const digAt = (x, z) => (track ? track.digAt(x, z) : bumps ? ((bumpShape(x - cx(z), z, BS), BS[1] * (1 - BS[0]) * bumps.dig)) : 0);
  const lanes = def.lanes ?? 0;
  function heightAt(x, z) {
    const u = x - cx(z), a = Math.abs(u), w = halfAt(z), e = a - w;
    let y = base(z);
    if (track) y += track.heightAt(x, z);
    // the dish and the banks beside it
    y += e <= 0 ? dish * (a / w) ** 2 : dish + ((2 * dish) / w) * e + (bank * e * e) / (e + 7);
    // a bend banks: its outside is higher
    const c = curve(z);
    if (c) y -= clamp(c * bermK, -0.24, 0.24) * u * (1 - smooth(w, w + 12, a));
    const lat = e <= 2 ? 1 : 1 - smooth(2, 12, e);
    if (lat > 0) {
      for (let k = 0; k < rollers.length; k++) {
        const r = rollers[k];
        if (z <= r[0] || z >= r[1]) continue;
        y += r[3] * 0.5 * (1 - Math.cos((TAU * (z - r[0])) / r[2])) * smooth(r[0], r[0] + r[2] * 0.5, z) * (1 - smooth(r[1] - r[2] * 0.5, r[1], z)) * lat;
      }
    }
    for (let k = 0; k < kickers.length; k++) {
      const q = kickers[k], dz = z - q.z;
      if (dz < -q.len || dz > LIP) continue;
      const du = Math.abs(u - q.u);
      if (du > q.hw + 3) continue;
      const t = (dz + q.len) / q.len;
      y += q.h * (dz > 0 ? 1 - dz / LIP : q.kind === "drop" ? t * t * (3 - 2 * t) : t * t) * (1 - smooth(q.hw, q.hw + 3, du));
    }
    for (let k = 0; k < jumps.length; k++) {
      const q = jumps[k], d = z - q.z;
      if (d <= 0 || d > q.len) continue;
      const du = Math.abs(u - q.u), side = q.K.side ?? 1.5;
      if (du < q.K.hw + side) y += kickAdd(d, q.K) * (1 - smooth(q.K.hw, q.K.hw + side, du));
    }
    if (bumps && a < bumps.half + bumps.lane) (bumpShape(u, z, BS), (y += bumps.A * BS[0] * BS[1]));
    // an ice track: a trough cut into the hill, steeper the higher up its walls (sled.js)
    // (it begins just behind the start block and runs out with the run-out)
    if (chute && a < chute.w) y -= chute.wall * (1 - (a / chute.w) ** 2) * chuteK(z);
    if (pipe && z > pipe.from && z < pipe.to) y += (pipeProfile(a) - PIPE_WALL) * smooth(pipe.from, pipe.from + PIPE.ends, z) * (1 - smooth(pipe.to - PIPE.ends, pipe.to, z));
    // off the piste: rough ground
    if (e > 1) y += fbm3(x / 27, z / 27) * 1.7 * smooth(1, 19, e);
    return y;
  }
  // --- a park's rails and boxes: each a line of points (x, z, y: its top) shaped by its profile, as the ski mountains'
  // are (resort.js): `down` from just over the snow to higher at its end, `flat` level, `kink` level, down, level,
  // `rainbow` an arch, `gap` held clear of the snow (you hop on)
  const lerp = (a, b, k) => a + (b - a) * k;
  const rails = (park?.rails ?? []).map(([z, len, u, kind = "rail", prof = "down"], i) => {
    const at = (k) => ({ x: cx(z + len * k) + u, z: z + len * k, g: heightAt(cx(z + len * k) + u, z + len * k) });
    const ks = prof === "rainbow" ? [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1] : prof === "kink" ? [0, 0.3, 0.7, 1] : [0, 1];
    const Q = ks.map(at), g0 = Q[0].g, g1 = Q.at(-1).g;
    const yDown = (k, y0) => lerp(y0, Math.max(g1 + 0.55, y0 - len * 0.6), k);
    const pts = Q.map((q, j) => {
      const k = ks[j];
      const y = prof === "flat" ? g0 + 0.3 : prof === "kink" ? (k <= 0.3 ? g0 + 0.3 : Q[2].g + 0.6) : prof === "rainbow" ? lerp(g0 + 0.3, g1 + 0.6, k) + 0.9 * Math.sin(Math.PI * k) : prof === "gap" ? yDown(k, g0 + 1.1) : yDown(k, g0 + 0.2);
      return { x: q.x, z: q.z, y };
    });
    const at0 = [0];
    for (let j = 1; j < pts.length; j++) at0.push(at0[j - 1] + Math.hypot(pts[j].x - pts[j - 1].x, pts[j].z - pts[j - 1].z));
    return { id: `${def.id}:${kind}${i}`, kind, prof, pts, at: at0, hlen: at0.at(-1), a: [pts[0].x, pts[0].z], b: [pts.at(-1).x, pts.at(-1).z], y0: pts[0].y, y1: pts.at(-1).y, len, z, u, hw: kind === "box" ? 0.45 : 0.16 };
  });
  /** The rail or box under feet at (x, z, y) (ride.js railAt): { rail, top, k, d, dx, dz } or null. */
  function railAt(x, z, y, below = 0.35, above = 0.7) {
    for (const r of rails) {
      if (z < r.z - 1 || z > r.z + r.len + 1) continue;
      for (let i = 1; i < r.pts.length; i++) {
        const p = r.pts[i - 1], q = r.pts[i], ex = q.x - p.x, ez = q.z - p.z, L2 = ex * ex + ez * ez, Ls = Math.sqrt(L2);
        const k = ((x - p.x) * ex + (z - p.z) * ez) / L2;
        if (k < 0 || k > 1) continue;
        if (Math.hypot(x - p.x - ex * k, z - p.z - ez * k) > r.hw + 0.25) continue;
        const top = lerp(p.y, q.y, k);
        if (y >= top - below && y <= top + above) return { rail: r, top, k: (r.at[i - 1] + Ls * k) / r.hlen, d: r.at[i - 1] + Ls * k, dx: ex / Ls, dz: ez / Ls };
      }
    }
    return null;
  }
  /** The superpipe at (x, z) (ride.js pipeAt): { l (m across from its middle), ax, az (the way + l is), wall (0 on its floor, 1 at its lip) } or null. */
  function pipeAt(x, z) {
    if (!pipe || z < pipe.from || z > pipe.to) return null;
    const l = x - cx(z), al = Math.abs(l);
    return al > PIPE_HALF + 4 ? null : { T: pipe, l, ax: 1, az: 0, wall: clamp((al - PIPE.flat / 2) / (PIPE_HALF - PIPE.flat / 2), 0, 1) };
  }
  // a park's features in order down the hill: what a trick is scored on (parkScore), and what the line runs over
  const features = [
    ...rails.map((r) => ({ kind: r.kind, prof: r.prof, name: `${PROF_WORD[r.prof]} ${r.kind}`, z0: r.z - 6, z1: r.z + r.len + 14, on: r.z, u: r.u })),
    ...jumps.map((q) => ({ kind: "kicker", size: q.size, name: `${SIZE_WORD[q.size] ?? "big"} kicker`, z0: q.z - 3, z1: q.z + q.len, on: q.lip, u: q.u })),
  ].sort((a, b) => a.z0 - b.z0);
  features.forEach((f, i) => (f.i = i));
  function normalAt(x, z, out, eps = 0.15) {
    const dx = heightAt(x - eps, z) - heightAt(x + eps, z), dz = heightAt(x, z - eps) - heightAt(x, z + eps), n = Math.hypot(dx, 2 * eps, dz);
    out[0] = dx / n;
    out[1] = (2 * eps) / n;
    out[2] = dz / n;
    return out;
  }
  // --- the gates --------------------------------------------------------------------------------------------------------
  const G = def.gates ?? { first: L, every: 50 }, pattern = Array.isArray(G.every) ? G.every : [G.every], gates = [];
  for (let n = 0, z = G.first; z < L - (G.last ?? 46); z += pattern[n++ % pattern.length]) {
    if (kickers.some((q) => z > q.z - 30 && z < q.z + q.clear)) continue; // (no gate where you're in the air, or just down)
    const i = gates.length, side = i % 2 ? 1 : -1, w = G.width, u = clamp(side * G.swing, -(halfAt(z) - w / 2 - 1.2), halfAt(z) - w / 2 - 1.2) - lanes, x = cx(z) + u;
    // (head to head: this is the first lane's gate, and `alt` the same gate in the other lane)
    gates.push({ i, z, u, x, w, side, a: [x - w / 2, z], b: [x + w / 2, z], ...(lanes ? { alt: [x + 2 * lanes - w / 2, x + 2 * lanes + w / 2] } : {}) });
  }
  // --- the line a racer skis: through the gates, the turn's top at each (m off the centre line at z) -------------------------
  // (a park's: straight onto each feature from 22 m above it, and straight off it)
  const P = [[z0, -lanes, 0], [8, -lanes, 0], ...gates.map((g) => [g.z, g.u, g.side * g.w]), ...features.flatMap((f) => [[f.on - 22, f.u, 0], [f.z1 - 4, f.u, 0]]), [L, -lanes, 0], [z1, -lanes, 0]];
  /** How far off the centre line the racing line is at z (`inside`: a share of each gate's width nearer its inner pole; `lane` 1: a head-to-head's other course). */
  function uLine(z, inside = 0, lane = 0) {
    let lo = 0, hi = P.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (P[m][0] <= z) lo = m;
      else hi = m;
    }
    const a = P[lo], b = P[hi], ua = a[1] - a[2] * inside, ub = b[1] - b[2] * inside;
    return ua + (ub - ua) * smooth(a[0], b[0], z) + (lane ? 2 * lanes : 0);
  }
  const xLine = (z, inside = 0, lane = 0) => cx(z) + uLine(z, inside, lane);
  // --- the trees: a forest beside the piste, and the glades' stands on it (never on the racing line, a gate or the start) ---
  const T = def.trees ?? { gap: 6, density: 0.5 }, trees = [], cells = new Map(), CELL = 6;
  const cellKey = (x, z) => (Math.floor(x / CELL) + 2048) * 8192 + Math.floor(z / CELL) + 2048;
  const clearOf = (x, z, m) => Math.abs(x - xLine(z)) > m && Math.abs(x - xLine(z, 0.3)) > m && (!lanes || Math.abs(x - xLine(z, 0, 1)) > m) && gates.every((g) => Math.abs(z - g.z) > 5 || x < g.a[0] - 1.6 || x > g.b[0] + 1.6);
  function plant(x, z, s) {
    const t = { x, z, y: heightAt(x, z), r: 0.42, s };
    trees.push(t);
    const k0 = cellKey(x - t.r, z - t.r), k1 = cellKey(x + t.r, z - t.r), k2 = cellKey(x - t.r, z + t.r), k3 = cellKey(x + t.r, z + t.r);
    for (const k of new Set([k0, k1, k2, k3])) cells.get(k)?.push(t) ?? cells.set(k, [t]);
  }
  if (T.density > 0) {
    for (let zi = z0 + 4; zi < z1 - 4; zi += 7) {
      for (let ui = -77; ui < 77; ui += 7) {
        const z = zi + rng() * 7, u = ui + rng() * 7, keep = rng(), s = 0.75 + rng() * 0.8;
        const e = Math.abs(u) - halfAt(z), gap = T.gap + 14 * (1 - smooth(-8, 40, z)) + 10 * smooth(L - 30, L + 10, z); // (clear round the start and the finish)
        if (e < gap || keep > T.density * (0.35 + 0.65 * smooth(gap, gap + 16, e))) continue;
        plant(cx(z) + u, z, s);
      }
    }
  }
  if (T.islands) {
    const I = T.islands;
    for (const g of gates) {
      if (g.i % I.every || g.i < 1 || g.i > gates.length - 2) continue;
      const cu = -g.side * (Math.abs(g.u) + I.r * 0.4), cz = g.z;
      for (let k = 0; k < I.n; k++) {
        const a = rng() * TAU, d = Math.sqrt(rng()) * I.r, x = cx(cz) + cu + Math.cos(a) * d, z = cz + Math.sin(a) * d * 1.5, s = 0.8 + rng() * 0.6;
        if (clearOf(x, z, 3.6) && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.6)) plant(x, z, s);
      }
    }
  }
  /** "tree" where a trunk stands (ride.js treeAt: the crash's why), else false. */
  function treeAt(x, z) {
    const list = cells.get(cellKey(x, z));
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const t = list[i], dx = x - t.x, dz = z - t.z;
      if (dx * dx + dz * dz < t.r * t.r) return "tree";
    }
    return false;
  }
  // --- the start: eight across behind the wand, the middle first --------------------------------------------------------------
  const order = [3, 4, 2, 5, 1, 6, 0, 7];
  // (an ice oval: its middle on the course's own, its home straight down the left, the line half way along it; the start
  // in two rows behind the line)
  const rink = track ? track.rink : def.rink ? rinkOf({ ...def.rink, x0: -def.rink.R, z0: 14 + def.rink.R + def.rink.w, line: def.rink.S / 2 }) : null;
  const slots = rink ? (track ? motorSlots(rink, R.slots) : rinkSlots(rink, R.slots)).map((g) => ({ ...g, y: heightAt(g.x, g.z) })) : order.map((k, n) => {
    // (a queue: one behind the other at the gate, the first to go in front; a stack: one place, each in their turn)
    const x = def.queue || def.stack ? 0 : (k - (R.slots - 1) / 2) * R.slotGap, z = R.slotZ - (def.queue ? n * 1.5 : 0);
    return { n, x, z, y: heightAt(x, z), heading: 0 };
  });
  // --- a jump hill: metres along the snow from the table's end (what a jump is measured in), and back ------------------------
  let hill = null;
  if (def.hill) {
    const D = [0];
    for (let z = def.hill.lip; z < L; z += 0.5) D.push(D.at(-1) + Math.hypot(0.5, base(z + 0.5) - base(z)));
    const distAt = (z) => {
      const f = clamp((z - def.hill.lip) / 0.5, 0, D.length - 1.001), i = f | 0;
      return D[i] + (D[i + 1] - D[i]) * (f - i);
    };
    const zAt = (d) => {
      let i = 0;
      while (i < D.length - 2 && D[i + 1] < d) i++;
      return def.hill.lip + (i + clamp((d - D[i]) / (D[i + 1] - D[i]), 0, 1)) * 0.5;
    };
    hill = { ...def.hill, distAt, zAt, kz: zAt(def.hill.k), hsz: zAt(def.hill.hs) };
  }
  // --- how fast the line can be skied (m/s at z, 2 m apart): from its bends, eased back up the hill to brake in time -------
  const PN = Math.ceil(L / 2) + 2, pace = new Float32Array(PN);
  for (let i = 0; i < PN; i++) {
    const z = i * 2, d1 = (xLine(z + 3, 0.15) - xLine(z - 3, 0.15)) / 6, d2 = (xLine(z + 3, 0.15) - 2 * xLine(z, 0.15) + xLine(z - 3, 0.15)) / 9;
    const k = Math.abs(d2) / (1 + d1 * d1) ** 1.5;
    pace[i] = Math.min(34, Math.sqrt(15 / Math.max(k, 1e-4)));
  }
  for (let i = PN - 2; i >= 0; i--) pace[i] = Math.min(pace[i], Math.sqrt(pace[i + 1] ** 2 + 2 * 2.2 * 2));
  const paceAt = (z) => pace[clamp(Math.round(z / 2), 0, PN - 1)];
  const fh = halfAt(L) + 5;
  return {
    id: def.id, def, L, z0, z1, drop: base(0) - base(L), minMs: Math.round((((rink ? rink.laps * rink.len : L)) / (def.floorV ?? R.floorV)) * 1000), rink, curl: def.curl ?? null, maxMs: def.maxMs ?? 0, track, motor: def.motor ?? null, blockedAt: track?.blockedAt ?? null,
    event: def.event ?? "race", format: def.format ?? null,
    heightAt, normalAt, treeAt, railAt, pipeAt, cx, halfAt, uLine, xLine, paceAt, base,
    gates, trees, slots, kickers, rollers, rails, jumps, pipe, features, bumps, bumpAt, digAt, lanes, par: def.par ?? null, hill, chute, sled: def.sled ?? null, gapMs: def.gapMs ?? 0, bend: curve, nordic: Boolean(def.nordic), ranges: (def.ranges ?? []).map(([z, kind], i) => ({ i, z, kind })),
    finish: { z: L, a: [cx(L) - fh, L], b: [cx(L) + fh, L] },
  };
}

const PROF_WORD = { down: "Down", flat: "Flat", kink: "Kinked", rainbow: "Rainbow", gap: "Gap" };

const built = new Map();
/** A course, built once: its ground, gates, trees and start (see the top of the file). */
export function courseOf(id) {
  const def = courseById(id) ?? COURSES[0];
  if (!built.has(def.id)) built.set(def.id, build(def));
  return built.get(def.id);
}
/** What a page lists a course by. */
export const courseCard = (c) => {
  const K = courseOf(c.id);
  return { id: c.id, name: c.name, emoji: c.emoji, level: c.level, style: c.style, blurb: c.blurb, length: Math.round(K.L), drop: Math.round(K.drop), gates: K.gates.length, event: K.event, ...(K.event === "park" ? { format: K.format, features: K.features.length } : {}) };
};

// --- a park run's score ---------------------------------------------------------------------------------------------------
/** The feature a trick that began at z is on (its index in K.features), or −1: the open snow between them. */
export function featureAt(K, z) {
  for (const f of K.features) if (z >= f.z0 && z <= f.z1) return f.i;
  return -1;
}
/**
 * A park run's score from its tricks [{ f (featureAt), z (where it left the snow), pts, label }…], by the event's format, and the tricks that
 * counted (best first). "features": the best trick on each feature; "air": the best PARK_RULES.airBest tricks, no two the
 * same; "pipe": the best PARK_RULES.pipeHits, each at its own place down the pipe (z). A trick under PARK_RULES.minPts is a hop, not a trick.
 */
export function parkScore(K, tricks, { turns = 0, ms = null } = {}) {
  const real = tricks.filter((t) => t.pts >= PARK_RULES.minPts).sort((a, b) => b.pts - a.pts);
  let counted;
  if (K.format === "moguls") {
    // the airs (the best on each kicker), the turns through the bumps, and the clock against the course's par
    const seen = new Set(), M = MOGUL_RULES;
    counted = real.filter((t) => t.f >= 0 && !seen.has(t.f) && seen.add(t.f));
    const turnPts = Math.min(M.turnMax, Math.max(0, turns | 0)) * M.turnPts, speedPts = ms == null || !K.par ? 0 : clamp(Math.round(((K.par - ms) / 1000) * M.speedPts), 0, M.speedMax);
    return { score: counted.reduce((n, t) => n + t.pts, 0) + turnPts + speedPts, counted, turnPts, speedPts };
  }
  if (K.format === "features") {
    const seen = new Set();
    counted = real.filter((t) => t.f >= 0 && !seen.has(t.f) && seen.add(t.f));
  } else if (K.format === "air") {
    const seen = new Set();
    counted = real.filter((t) => t.f >= 0 && !seen.has(t.label) && seen.add(t.label)).slice(0, PARK_RULES.airBest);
  } else {
    // (hits that left the snow within hitGap m of each other are one wall skied again: the best of them counts)
    counted = [];
    for (const t of real) if (counted.length < PARK_RULES.pipeHits && !counted.some((c) => Math.abs(c.z - t.z) < PARK_RULES.hitGap)) counted.push(t);
  }
  return { score: counted.reduce((n, t) => n + t.pts, 0), counted };
}
/**
 * One more heading (rad off the fall line) at z in a mogul field, on the snow: c { side, n, z } counts each swing across
 * it that is further down than the last one counted (a wiggle on one bump is one turn). Back: turns so far.
 */
export function countTurn(c, heading, z = null) {
  const T = (MOGUL_RULES.turnDeg * Math.PI) / 180, a = Math.atan2(Math.sin(heading), Math.cos(heading)), side = a > T ? 1 : a < -T ? -1 : 0;
  if (!side || side === c.side) return c.n;
  c.side = side;
  if (z != null && c.z != null && z < c.z + MOGUL_RULES.turnGap) return c.n;
  if (z != null) c.z = z;
  return ++c.n;
}
export { trickScore };

/**
 * The gates a move from (ax, az) to (bx, bz) goes by, from gate `next` on, in order: hit(gate, passed, f) for each
 * (f: how far along the move), and the next gate's index back. A gate is passed between its poles, going down.
 */
export function judgeGates(K, next, ax, az, bx, bz, hit) {
  for (; next < K.gates.length; next++) {
    const g = K.gates[next];
    if (az >= g.z) {
      hit(g, false, 0); // (already below it: it was never skied)
      continue;
    }
    if (bz < g.z) break;
    const f = (g.z - az) / (bz - az), x = ax + (bx - ax) * f;
    // (head to head: either course's gap; the lane is the one skied, or the nearer one on a miss)
    const one = x >= g.a[0] - RULES.slack && x <= g.b[0] + RULES.slack, two = Boolean(g.alt) && x >= g.alt[0] - RULES.slack && x <= g.alt[1] + RULES.slack;
    hit(g, one || two, f, g.alt && (two || (!one && Math.abs(x - (g.alt[0] + g.alt[1]) / 2) < Math.abs(x - g.x))) ? 1 : 0);
  }
  return next;
}
/** How far along a move from az to bz the finish line is crossed (0–1), or -1. */
export const finishAt = (K, az, bz) => (az < K.L && bz >= K.L ? (K.L - az) / (bz - az) : -1);
/** Is (x, z) on the mountain (inside what the course is made for)? */
export const onCourse = (K, x, z) => z > K.z0 + 4 && z < K.z1 - 4 && Math.abs(x - K.cx(z)) < RULES.side;
