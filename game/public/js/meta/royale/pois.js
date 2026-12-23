// Send Royale's thirty places to fight over (the owner, 2026-12-22: "less open space with nothing in it. Fill it with 30
// of your most fun and craziest point of interest locations ... new not just based on assets we have made before ...
// good fighting angles for gun play"). Every match has all thirty, each somewhere new (royale/map.js lays them out with
// the towns): written with the arenas' kit (arenas/kit.js: boxes, posts, rooms, stairs), so the page draws, the page's
// colliders stop and the match server traces shots against the very same boxes. A deck's top is a floor (map.floorAt);
// a shape is only drawn (royale/poi3d.js), with a box of "none" (stops you, isn't drawn) under it where it should stop you.
//
//   POIS                      [{ id, name, r, build(K) }]   r: the ground levelled for it (its place's radius)
//   poiDef(id)                its kit output: { boxes, posts, marks: { loot, chests, rides, pads, shapes, lights } }
//
// Its frame: (0, 0) its middle, x east, z south, its ground at y 0 (the place's level). Pure: no DOM, no three.js.
import { kit, STEP, TREAD } from "./arenas/kit.js";

const PI = Math.PI;
/** How long a flight up h metres runs. */
const run = (h) => Math.ceil(h / STEP - 1e-6) * TREAD;

/** A deck: its slab's top at y, legs at its corners, a waist-high wall round it with gaps (by side, from its low end). */
function deck(K, [x0, z0, x1, z1], y, { mat = "concrete", leg = mat, rail = 1.05, gaps = {}, legs = true, open = [], t = 0.3 } = {}) {
  K.floor(x0, z0, x1, z1, y, { mat, t });
  if (legs && y > 1) for (const [x, z] of [[x0 + 0.3, z0 + 0.3], [x1 - 0.3, z0 + 0.3], [x0 + 0.3, z1 - 0.3], [x1 - 0.3, z1 - 0.3]]) K.box(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0, y - t, leg);
  if (!rail) return K;
  const o = { h: rail, t: 0.2, y0: y, mat };
  if (!open.includes("z0")) K.wall(x0, z0 + 0.1, x1, z0 + 0.1, { ...o, gaps: gaps.z0 ?? [] });
  if (!open.includes("z1")) K.wall(x0, z1 - 0.1, x1, z1 - 0.1, { ...o, gaps: gaps.z1 ?? [] });
  if (!open.includes("x0")) K.wall(x0 + 0.1, z0 + 0.2, x0 + 0.1, z1 - 0.2, { ...o, gaps: gaps.x0 ?? [] });
  if (!open.includes("x1")) K.wall(x1 - 0.1, z0 + 0.2, x1 - 0.1, z1 - 0.2, { ...o, gaps: gaps.x1 ?? [] });
  return K;
}
/** A flight up to a box's side (x0 z0 x1 z1) at `at` along it, its top at y (from `from`); the gap its rail needs there. */
function flight(K, [x0, z0, x1, z1], side, at, y, { w = 1.6, mat = "concrete", from = 0 } = {}) {
  const L = run(y - from);
  if (side === "z0") K.stairs(at, z0 - L, "+z", { w, from, to: y, mat });
  else if (side === "z1") K.stairs(at, z1 + L, "-z", { w, from, to: y, mat });
  else if (side === "x0") K.stairs(x0 - L, at, "+x", { w, from, to: y, mat });
  else K.stairs(x1 + L, at, "-x", { w, from, to: y, mat });
  const lo = side[0] === "z" ? x0 : z0 + 0.2;
  return [at - w / 2 - 0.15 - lo, at + w / 2 + 0.15 - lo];
}
/**
 * A stair tower: a solid core with four flights climbing round it (each n steps), its top 4·n·STEP up and walkable,
 * corner landings between the flights (the last flight's top step is beside the core's top). Returns its top's height and the core's half-width.
 */
function tower(K, cx, cz, n, { mat = "concrete", core = mat, rail = true } = {}) {
  const h = n * STEP, L = n * TREAD, a = L / 2, w = 1.6, top = 4 * h;
  K.box(cx - a, cz - a, cx + a, cz + a, 0, top, core);
  K.stairs(cx - a, cz + a + w / 2, "+x", { w, from: 0, to: h, mat }); // south side, east
  K.box(cx + a, cz + a, cx + a + w, cz + a + w, 0, h, mat); // its landing
  K.stairs(cx + a + w / 2, cz + a, "-z", { w, from: h, to: 2 * h, mat }); // east side, north
  K.box(cx + a, cz - a - w, cx + a + w, cz - a, 0, 2 * h, mat);
  K.stairs(cx + a, cz - a - w / 2, "-x", { w, from: 2 * h, to: 3 * h, mat }); // north side, west
  K.box(cx - a - w, cz - a - w, cx - a, cz - a, 0, 3 * h, mat);
  K.stairs(cx - a - w / 2, cz - a, "+z", { w, from: 3 * h, to: top, mat }); // west side, south: its last step onto the core
  if (rail) {
    K.wall(cx - a, cz - a + 0.1, cx + a, cz - a + 0.1, { h: 1.05, t: 0.2, y0: top, mat });
    K.wall(cx + a - 0.1, cz - a + 0.2, cx + a - 0.1, cz + a - 0.2, { h: 1.05, t: 0.2, y0: top, mat });
  }
  return { top, a };
}
/** A slab with a hole cut in it (a stairwell): up to four boxes round the hole. */
function slab(K, [x0, z0, x1, z1], y, [hx0, hz0, hx1, hz1], { mat = "concrete", t = 0.3 } = {}) {
  K.box(x0, z0, x1, hz0, y - t, y, mat);
  K.box(x0, hz1, x1, z1, y - t, y, mat);
  K.box(x0, hz0, hx0, hz1, y - t, y, mat);
  K.box(hx1, hz0, x1, hz1, y - t, y, mat);
}
/** A round thing to look at that stops you: a shape over a post of "none". */
function ball(K, x, y, z, r, color, o = {}) {
  K.shape("sphere", x, y, z, { r, color, ...o });
  K.post(x, z, r * 0.86, Math.max(0, y - r * 0.8), y + r * 0.8, "none");
}

export const POIS = [
  {
    id: "rocketyard", name: "Rocket Graveyard", r: 44,
    build(K) {
      const hull = (x0, x1, z, mat, hole) => { // a fallen rocket you run through: a window one side, a hole torn in the other
        const L = x1 - x0;
        K.box(x0, z - 2.4, x1, z + 2.4, 0, 0.3, "steel");
        K.wall(x0, z - 2.3, x1, z - 2.3, { h: 3.9, t: 0.4, y0: 0.3, mat, gaps: [[hole, hole + 2.4, 2.2, 0.9]] });
        K.wall(x0, z + 2.3, x1, z + 2.3, { h: 3.9, t: 0.4, y0: 0.3, mat, gaps: [[L - hole - 3, L - hole, 2.6]] });
        K.box(x0, z - 2.5, x1, z + 2.5, 4.2, 4.6, mat);
        K.shape("cone", x1 + 2.6, 2.3, z, { r: 2.5, h: 5.2, rot: [0, 0, -PI / 2], color: "#eef1f6" });
        K.box(x1, z - 1.7, x1 + 3, z + 1.7, 0.3, 4, "none");
        K.shape("box", x0 - 0.5, 2.3, z, { w: 1, h: 7.6, d: 0.25, color: "#d4213d" });
        K.shape("box", x0 - 0.5, 2.3, z, { w: 1, h: 0.25, d: 7.6, color: "#d4213d" });
        K.box(x0 - 1, z - 0.15, x0, z + 0.15, 0, 6, "none");
        K.loot((x0 + x1) / 2 - 3, z, 0.3).loot((x0 + x1) / 2 + 3, z, 0.3);
      };
      hull(-28, -6, -16, "white", 6);
      hull(-10, 12, 8, "steel", 9);
      hull(6, 20, -12, "red", 4);
      // the launch gantry: a stair tower to 12 m, a pad up to its crown
      const T = tower(K, 22, 20, 10, { mat: "steel", core: "rust" });
      K.shape("box", 22, T.top + 6, 20, { w: 1, h: 12, d: 1, color: "#c9cfd8" });
      K.shape("glow", 22, T.top + 12.3, 20, { r: 0.6, color: "#ff4b3a" });
      K.loot(22, 20, T.top).chest(21, 21, T.top, PI);
      K.pad(0, 2.6, { up: 17, fwd: 4, yaw: 0 }); // onto the middle rocket's back
      K.loot(4, 8, 4.6);
      K.ride("atv", -24, 26, 0.4);
    },
  },
  {
    id: "bigsendy", name: "Big Sendy", r: 36,
    build(K) {
      K.room(-6, -6, 6, 6, { h: 4.5, mat: "green", roofMat: "black", doors: { z1: [[4.5, 7.5]], x0: [[5, 7]] }, windows: { x1: [[3, 5], [7, 9]] } });
      const g = flight(K, [-6, -6, 6, 6], "x1", -3.5, 4.75, { mat: "black" });
      K.wall(6 - 0.1, -6 + 0.2, 6 - 0.1, 6 - 0.2, { h: 1, t: 0.2, y0: 4.75, mat: "black", gaps: [g] });
      K.wall(-6, -6 + 0.1, 6, -6 + 0.1, { h: 1, t: 0.2, y0: 4.75, mat: "black" });
      // the head: a big round Sendy on the roof, looking south
      K.shape("sphere", 0, 10.6, 0, { r: 5.4, color: "#9cf23a" });
      K.post(0, 0, 4.4, 4.75, 15.6, "none");
      for (const s of [-1, 1]) {
        K.shape("sphere", s * 2, 11.6, 4.4, { r: 1.25, color: "#ffffff" });
        K.shape("sphere", s * 2, 11.6, 5.45, { r: 0.55, color: "#111418" });
      }
      K.shape("torus", 0, 9.1, 4.6, { R: 1.6, t: 0.22, rot: [0, 0, 0], color: "#111418" });
      K.shape("cyl", 0, 17, 0, { r: 0.12, h: 2.4, color: "#ffd23a" }).shape("glow", 0, 18.4, 0, { r: 0.5, color: "#c8ff2e" });
      K.loot(-3, -3).loot(3, 3).loot(-3, 3).chest(0, -4.8, 0, 0);
      K.loot(-4.5, 4.5, 4.75).loot(4.5, -4.5, 4.75);
      K.pad(-14, 0, { up: 13, fwd: 4, yaw: PI / 2 });
    },
  },
  {
    id: "gumball", name: "Gumball Hill", r: 34,
    build(K) {
      K.room(-8, -8, 8, 8, { h: 5, mat: "red", roofMat: "red", doors: { z1: [[6, 10]] }, windows: { x0: [[5, 8], [10, 13]], x1: [[5, 8], [10, 13]] } });
      const g = flight(K, [-8, -8, 8, 8], "x0", 4, 5.25, { mat: "red" });
      K.wall(-8 + 0.1, -8 + 0.2, -8 + 0.1, 8 - 0.2, { h: 1, t: 0.2, y0: 5.25, mat: "red", gaps: [g] });
      K.shape("sphere", 0, 11, 0, { r: 5.6, color: "#bfe8ff", glass: true });
      K.post(0, 0, 5.3, 5.25, 16.6, "none");
      const pop = ["#ff3f8e", "#ffd23a", "#3fd0ff", "#7cff4f", "#ff8a1f", "#b46bff"];
      for (let i = 0; i < 18; i++) { const a = i * 2.4, rr = 1.2 + (i % 5) * 0.8; K.shape("sphere", Math.cos(a) * rr, 7 + (i % 6) * 1.3, Math.sin(a) * rr, { r: 0.9, color: pop[i % 6] }); }
      K.shape("cyl", 0, 16.8, 0, { r: 1.6, h: 0.8, color: "#d81f4a" });
      // gumballs as big as you, rolled out across the hill
      const spots = [[-16, -10], [-18, 6], [-10, 16], [6, 17], [17, 10], [18, -6], [11, -17], [-4, -18]];
      spots.forEach(([x, z], i) => ball(K, x, 1.6, z, 1.6, pop[i % 6]));
      K.loot(-4, 0).loot(4, -4).chest(0, -6.6, 0, 0).loot(5.5, 5.5, 5.25).loot(-5.5, -5.5, 5.25).loot(-13, 12).loot(14, -12);
      K.pad(0, 13, { up: 13, fwd: 3, yaw: PI });
    },
  },
  {
    id: "dominoes", name: "Domino Run", r: 42,
    build(K) {
      // three snaking rows of dominoes taller than a house, a few already knocked flat, and the boxed set in the middle
      const dom = (x, z, alongX) => {
        if (alongX) K.box(x - 1.6, z - 0.5, x + 1.6, z + 0.5, 0, 6.4, "black");
        else K.box(x - 0.5, z - 1.6, x + 0.5, z + 1.6, 0, 6.4, "black");
        for (const k of [1.6, 4.8]) K.shape("cyl", x, k, z, { r: 0.42, h: 1.08, rot: alongX ? [PI / 2, 0, 0] : [0, 0, PI / 2], color: "#ffffff" });
      };
      for (let i = 0; i < 9; i++) dom(-30 + i * 4.2, -18 + Math.sin(i * 0.8) * 5, false);
      for (let i = 0; i < 7; i++) dom(-22 + i * 4.6, 16 + Math.cos(i * 0.9) * 4, false);
      for (let i = 0; i < 6; i++) dom(26 + Math.sin(i) * 3, -16 + i * 6, true);
      for (const [x, z] of [[-26, 2], [-14, 6], [12, -4]]) K.box(x - 3.2, z - 1.6, x + 3.2, z + 1.6, 0, 1, "black"); // knocked flat
      K.room(-6, -5, 6, 5, { h: 3.4, mat: "darkwood", roofMat: "darkwood", doors: { x0: [[3.5, 6.5]], x1: [[3.5, 6.5]] }, windows: { z0: [[2, 4], [8, 10]], z1: [[2, 4], [8, 10]] } });
      const g = flight(K, [-6, -5, 6, 5], "z1", 0, 3.65, { mat: "darkwood" });
      K.wall(-6, 5 - 0.1, 6, 5 - 0.1, { h: 1, t: 0.2, y0: 3.65, mat: "darkwood", gaps: [g] });
      K.loot(-3, 0).loot(3, 0).chest(0, -3.6, 0, 0).loot(4, -3, 3.65).loot(-28, -8).loot(8, 22).loot(30, 4);
      K.ride("bike", -30, 28, 1.2);
    },
  },
  {
    id: "geode", name: "Crystal Geode", r: 36,
    build(K) {
      // a ring of crystal spires round a sunken court, two stone terraces across it to shoot from
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * PI * 2 + 0.2, rr = 18 + (i % 3) * 2.2, x = Math.cos(a) * rr, z = Math.sin(a) * rr, h = 5 + (i % 4) * 2, r = 0.9 + (i % 3) * 0.35;
        K.post(x, z, r, 0, h, "crystal");
        K.shape("cone", x, h + r * 1.4, z, { r, h: r * 2.8, color: "#d6c4ff", glass: true });
      }
      for (const [a0, a1] of [[0.3, 1.3], [1.9, 2.9], [3.4, 4.4], [5.0, 6.0]]) {
        const m = (a0 + a1) / 2, x = Math.cos(m) * 9.5, z = Math.sin(m) * 9.5, alongX = Math.abs(Math.sin(m)) > 0.7;
        K.low(alongX ? x - 3 : x, alongX ? z : z - 3, alongX ? x + 3 : x, alongX ? z : z + 3, { h: 1.1, t: 0.6, mat: "stone" });
      }
      K.box(-1.6, -1.6, 1.6, 1.6, 0, 1, "marble");
      K.shape("sphere", 0, 2.6, 0, { r: 1.2, color: "#b98cff", glass: true }).shape("glow", 0, 2.6, 0, { r: 0.7, color: "#c9a4ff" });
      K.post(0, 0, 0.9, 1, 3.6, "none");
      for (const [cx, side] of [[-13, "x1"], [13, "x0"]]) {
        const B = [cx - 4, -6, cx + 4, 6], gg = flight(K, B, side, 3, 2.4, { mat: "stone" });
        deck(K, B, 2.4, { mat: "stone", gaps: { [side]: [gg] }, legs: false });
        K.box(B[0], B[1], B[2], B[3], 0, 2.1, "stone");
        K.loot(cx, -3, 2.4);
      }
      K.chest(0, 2.6, 0, PI).loot(5, 5).loot(-5, -5).loot(6, -6).loot(-6, 6);
    },
  },
  {
    id: "skybridge", name: "Sky Bridge", r: 40,
    build(K) {
      const A = tower(K, -16, 0, 10, { mat: "concrete", core: "office", rail: false }), B = tower(K, 16, 0, 10, { mat: "concrete", core: "office", rail: false });
      const y = A.top, x0 = -16 + A.a, x1 = 16 - B.a;
      K.floor(x0, -1.6, x1, 1.6, y, { mat: "steel" });
      K.wall(x0, -1.5, x1, -1.5, { h: 1.1, t: 0.2, y0: y, mat: "glass" });
      K.wall(x0, 1.5, x1, 1.5, { h: 1.1, t: 0.2, y0: y, mat: "glass" });
      K.box(-1, -1.4, 1, -0.4, y, y + 1.1, "steel").box(-6, 0.4, -5, 1.4, y, y + 1.1, "steel").box(5, 0.4, 6, 1.4, y, y + 1.1, "steel"); // cover on the span
      for (const x of [-16, 16]) K.shape("glow", x, y + 1.2, 0, { r: 0.35, color: "#c8ff2e" });
      K.chest(0, 0.6, y, 0).loot(-8, 0, y).loot(8, 0, y).loot(-16, 0, y).loot(16, 0, y);
      for (const [x, z] of [[-6, 10], [6, -10], [0, 14], [0, -14]]) K.crate(x, z, 1.4);
      K.loot(-4, 12).loot(4, -12).loot(0, 0);
    },
  },
  {
    id: "fair", name: "Ferris Fair", r: 46,
    build(K) {
      // the wheel turns; its loading deck, a row of booths, the bumper-car rink and the carousel
      K.shape("wheel", 0, 15, -24, { R: 12.5, n: 12, color: "#ff3f8e", spin: 0.12, axis: "z" });
      for (const s of [-1, 1]) {
        K.shape("box", s * 4.5, 7.4, -24, { w: 0.7, h: 16, d: 0.7, rot: [0, 0, s * 0.32], color: "#f4f4f8" });
        K.box(s * 7.5 - 1, -25, s * 7.5 + 1, -23, 0, 2.2, "none");
      }
      const D = [-6, -18, 6, -13];
      const g = flight(K, D, "z1", 0, 1.2, { mat: "planks" });
      deck(K, D, 1.2, { mat: "planks", gaps: { z1: [g] }, legs: false });
      K.box(D[0], D[1], D[2], D[3], 0, 0.9, "planks");
      for (let i = 0; i < 4; i++) {
        const x = -21 + i * 10;
        K.room(x - 2.5, 12, x + 2.5, 16, { h: 2.8, mat: i % 2 ? "yellow" : "blue", roofMat: "red", doors: { z0: [[1.2, 3.8, 1.9, 1.0]], z1: [[2, 3.2]] } });
        K.loot(x, 14.5);
      }
      for (const [x0, z0, x1, z1] of [[14, -8, 30, -7.5], [14, 5.5, 30, 6], [14, -7.5, 14.5, -1.2], [14, 1.2, 14.5, 5.5], [29.5, -7.5, 30, 5.5]]) K.box(x0, z0, x1, z1, 0, 0.9, "rubber");
      for (const [x, z] of [[18, -3], [24, 1], [21, 3.5], [26, -4]]) K.box(x - 1, z - 0.7, x + 1, z + 0.7, 0, 0.8, "paint");
      K.chest(22, -1, 0, 0).loot(17, 2).loot(27, 2);
      K.shape("cyl", -24, 4.2, -2, { r: 6, h: 0.6, color: "#ffd23a", spin: 0.6, axis: "y" }).shape("cone", -24, 5.6, -2, { r: 6.4, h: 2.4, color: "#ff3f8e", spin: 0.6, axis: "y" });
      K.post(-24, -2, 0.5, 0, 4, "gold");
      for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; K.post(-24 + Math.cos(a) * 4.2, -2 + Math.sin(a) * 4.2, 0.15, 0, 3.9, "gold"); }
      K.box(-30.5, -8.5, -17.5, 4.5, 0, 0.35, "planks");
      K.loot(-24, -6, 0.35).loot(0, -15.5, 1.2).loot(-10, 4).loot(8, 4);
      K.ride("moto", 34, 18, PI);
    },
  },
  {
    id: "windfarm", name: "Windmill Ridge", r: 46,
    build(K) {
      for (const [x, z, s] of [[-22, -14, 0.1], [4, -26, 0.13], [24, 8, 0.09]]) {
        K.post(x, z, 1.4, 0, 30, "white");
        K.shape("box", x, 30.8, z + 0.8, { w: 2.4, h: 2.2, d: 5.2, color: "#eef2f6" });
        K.shape("blades", x, 30.8, z + 3.6, { R: 13, color: "#f8fafc", spin: s * 9, axis: "z" });
        K.room(x - 2.6, z + 1.6, x + 2.6, z + 6.2, { h: 2.8, mat: "white", roofMat: "steel", doors: { z1: [[1.6, 3.4]] }, windows: { x0: [[1.5, 3]] } });
        K.loot(x, z + 4.2);
      }
      K.room(-6, 6, 6, 13, { h: 3.2, mat: "steel", roofMat: "concrete", doors: { x0: [[2.5, 4.5]], z0: [[8, 10]] }, windows: { z1: [[2, 5], [7, 10]], x1: [[2, 5]] } });
      K.chest(3.5, 11, 0, PI).loot(-3, 9.5).loot(2, 8);
      const T = tower(K, 22, -22, 8, { mat: "steel", core: "concrete" });
      K.loot(22, -22, T.top);
      for (const [x, z] of [[-10, 20], [-14, 24], [12, 24], [-30, 4], [30, -10]]) K.post(x, z, 1.2, 0, 2.4, "wood");
      K.loot(-12, 22).loot(30, -16);
      K.ride("atv", -34, 22, 0.9);
    },
  },
  {
    id: "shipwreck", name: "Shipwreck Cove", r: 40,
    build(K) {
      // a galleon run aground: its hold (in through the hole in its side), its deck, the captain's cabin, a crow's nest
      const y = 4.6;
      K.wall(-16, -5, 16, -5, { h: y, t: 0.5, mat: "darkwood", gaps: [[20, 23, 2.6]] });
      K.wall(-16, 5, 16, 5, { h: y, t: 0.5, mat: "darkwood", gaps: [[6, 10, 3]] });
      K.wall(-16, -4.75, -16, 4.75, { h: y, t: 0.5, mat: "darkwood" });
      K.wall(16, -4.75, 16, 4.75, { h: y, t: 0.5, mat: "darkwood", gaps: [[3.5, 6]] });
      slab(K, [-16.25, -5.25, 16.25, 5.25], y, [-12, -1, -8, 1], { mat: "planks" });
      K.stairs(-12 + run(y), 0, "-x", { w: 1.6, from: 0, to: y, mat: "planks" }); // up through the hatch from the hold
      K.wall(-16, -5.15, 16, -5.15, { h: 1.1, t: 0.2, y0: y, mat: "darkwood" });
      K.wall(-16, 5.15, 16, 5.15, { h: 1.1, t: 0.2, y0: y, mat: "darkwood" });
      K.room(6, -3.5, 13, 3.5, { y0: y, h: 2.6, mat: "darkwood", roofMat: "planks", doors: { x0: [[2.5, 4.5]] }, windows: { z0: [[2, 4]], z1: [[2, 4]] } });
      K.shape("cone", 19.5, 2.8, 0, { r: 4.6, h: 7, rot: [0, 0, -PI / 2], color: "#5a3d26" });
      K.box(16, -3, 20, 3, 0, 4.2, "none");
      for (const x of [-8, 3]) { K.post(x, 0, 0.35, y, y + 16, "darkwood"); K.shape("box", x, y + 9, 0, { w: 0.15, h: 7, d: 8, color: "#efe6d2", rot: [0, 0.08, 0] }); }
      deck(K, [-10, -1.4, -6, 1.4], y + 9, { mat: "darkwood", legs: false });
      K.post(-8, 0, 0.35, y, y + 9, "darkwood");
      K.pad(-3.4, 0, { y, up: 24, fwd: 2.6, yaw: -PI / 2 }); // up to the crow's nest
      K.loot(-12, -3).loot(0, 3).loot(10, -2).loot(-2, -3, y).loot(9.5, 0, y).chest(11.5, 2.2, y, PI).loot(-9, 0.8, y + 9);
      K.box(-26, 9, -22, 13, 0, 1.6, "wood").box(22, -14, 25, -11, 0, 1.2, "crate");
    },
  },
  {
    id: "chess", name: "Checkmate Square", r: 38,
    build(K) {
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) K.box(-16 + i * 4, -16 + j * 4, -12 + i * 4, -12 + j * 4, 0, 0.06, (i + j) % 2 ? "black" : "marble");
      const piece = (x, z, kind, dark) => {
        const c = dark ? "#1c1f26" : "#f3f1ea", m = dark ? "black" : "marble";
        const h = { pawn: 3.2, rook: 5, knight: 5.4, bishop: 6.4, queen: 7.6, king: 8.6 }[kind], r = kind === "pawn" ? 0.9 : 1.3;
        K.post(x, z, r, 0.06, h, m);
        K.shape("cyl", x, 0.5, z, { r: r + 0.5, h: 0.8, color: c });
        if (kind === "pawn") K.shape("sphere", x, h + 0.7, z, { r: 1, color: c });
        if (kind === "rook") K.shape("cyl", x, h + 0.5, z, { r: r + 0.4, h: 1, color: c });
        if (kind === "bishop") K.shape("cone", x, h + 1.1, z, { r: r + 0.2, h: 2.2, color: c });
        if (kind === "knight") K.shape("box", x, h + 0.8, z + 0.4, { w: 1.2, h: 2.4, d: 2.6, rot: [0.4, 0, 0], color: c });
        if (kind === "queen") K.shape("sphere", x, h + 0.9, z, { r: 1.2, color: c }).shape("torus", x, h + 0.2, z, { R: 1.4, t: 0.25, rot: [PI / 2, 0, 0], color: c });
        if (kind === "king") K.shape("box", x, h + 1.6, z, { w: 0.5, h: 2.4, d: 0.5, color: c }).shape("box", x, h + 2.1, z, { w: 1.8, h: 0.5, d: 0.5, color: c });
      };
      [[-14, -10, "rook", 1], [-6, -14, "knight", 1], [2, -10, "bishop", 1], [10, -14, "queen", 1], [-10, -2, "pawn", 1], [6, -2, "pawn", 1],
        [-10, 6, "pawn", 0], [2, 2, "pawn", 0], [-2, 10, "knight", 0], [10, 10, "rook", 0], [14, 2, "bishop", 0], [-14, 14, "queen", 0]].forEach(([x, z, k, d]) => piece(x, z, k, d));
      const B = [-6, 19, 6, 25], g = flight(K, B, "z0", 0, 2.4, { mat: "marble" });
      K.box(B[0], B[1], B[2], B[3], 0, 2.1, "marble");
      deck(K, B, 2.4, { mat: "marble", gaps: { z0: [g] }, legs: false });
      piece(0, 23, "king", 0);
      K.chest(-3.5, 23, 2.4, 0).loot(3.5, 21, 2.4).loot(-12, 0, 0.06).loot(12, -6, 0.06).loot(0, -6, 0.06).loot(-4, 4, 0.06).loot(6, 14, 0.06);
    },
  },
  {
    id: "crater", name: "Meteor Crater", r: 40,
    build(K) {
      // the rim, thrown up in jagged blocks with gaps to run through, and the meteor still glowing in the middle
      for (let i = 0; i < 16; i++) {
        if (i % 4 === 3) continue;
        const a = (i / 16) * PI * 2, rr = 17, x = Math.cos(a) * rr, z = Math.sin(a) * rr, h = 2.2 + (i % 3) * 0.9;
        K.box(x - 3, z - 3, x + 3, z + 3, 0, h, i % 2 ? "dirt" : "stone");
        if (i % 4 === 0) {
          const onX = Math.abs(Math.cos(a)) > 0.7, e = rr + 3 + run(h);
          K.stairs(onX ? Math.sign(x) * e : x, onX ? z : Math.sign(z) * e, onX ? (x > 0 ? "-x" : "+x") : (z > 0 ? "-z" : "+z"), { w: 1.6, from: 0, to: h, mat: "stone" });
        }
        if (i % 4 === 0) K.loot(x, z, h); else if (i % 2) K.loot(x * 0.74, z * 0.74);
      }
      K.shape("sphere", 0, 2.4, 0, { r: 3, color: "#3a2a22" }).shape("glow", 0, 2.6, 0, { r: 2.2, color: "#ff6a1f" });
      K.post(0, 0, 2.7, 0, 5, "none");
      for (const [x, z] of [[6, 2], [-5, 6], [-4, -7], [7, -5], [0, 9]]) K.box(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 0, 1.2, "stone");
      K.chest(0, 4.2, 0, PI).loot(-8, 0).loot(9, 4);
      K.light(0, 3, 0, "#ff7a2a", 2.4);
    },
  },
  {
    id: "pyramid", name: "Send Pyramid", r: 40,
    build(K) {
      // four tiers up to a gold cap; under the first, a pillared chamber with a door on every side
      const L = run(2.4), h1 = 14, h2 = h1 - L, h3 = h2 - L, h4 = h3 - L;
      K.room(-h1, -h1, h1, h1, { h: 2.15, mat: "sandstone", roofMat: "sandstone", doors: { z0: [[12, 16]], z1: [[12, 16]], x0: [[12, 16]], x1: [[12, 16]] } });
      for (const [x, z] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) K.pillar(x, z, 1, 2.15, "sandstone");
      K.box(-h2, -h2, h2, h2, 2.4, 4.8, "sandstone").box(-h3, -h3, h3, h3, 4.8, 7.2, "sandstone").box(-h4, -h4, h4, h4, 7.2, 9.6, "gold");
      K.stairs(0, h1 + L, "-z", { from: 0, to: 2.4, mat: "sandstone" }).stairs(0, h1, "-z", { from: 2.4, to: 4.8, mat: "sandstone" }).stairs(0, h2, "-z", { from: 4.8, to: 7.2, mat: "sandstone" }).stairs(0, h3, "-z", { from: 7.2, to: 9.6, mat: "sandstone" });
      K.stairs(0, -h1 - L, "+z", { from: 0, to: 2.4, mat: "sandstone" });
      K.shape("cone", 0, 11.1, 0, { r: 2.2, h: 3, rot: [0, PI / 4, 0], color: "#ffd23a", seg: 4 });
      K.post(0, 0, 1.4, 9.6, 12.5, "none");
      K.chest(0, 0, 0, 0).loot(-10, -10).loot(10, 10).loot(10, -10).loot(-10, 10).loot(-12.2, 12.2, 2.4).loot(8.6, -8.6, 4.8).loot(-2.6, 2.6, 9.6);
      K.light(0, 2, 0, "#ffcf7a", 1.6);
    },
  },
  {
    id: "satellite", name: "Satellite Crash", r: 38,
    build(K) {
      K.room(-4, -3, 4, 3, { h: 4.6, mat: "gold", roofMat: "steel", doors: { z1: [[2.5, 5, 2.8]] }, windows: { x0: [[1.5, 3]] } });
      K.box(-20, -2, -4.5, 2, 0, 0.45, "blue").box(4.5, -2.5, 19, 2.5, 0, 0.45, "blue"); // its solar wings, fallen flat
      K.box(-3, -1.5, 3, 1.5, 4.85, 6, "steel");
      K.shape("dish", 0, 8.5, 0, { r: 4, rot: [-0.6, 0.4, 0], color: "#e8ecf2" }).shape("cyl", 0, 7, 0, { r: 0.25, h: 2.2, color: "#9aa3b5" });
      for (let i = 0; i < 10; i++) { const a = i * 0.63, rr = 11 + (i % 3) * 2; K.box(Math.cos(a) * rr - 0.9, Math.sin(a) * rr - 0.9, Math.cos(a) * rr + 0.9, Math.sin(a) * rr + 0.9, 0, 0.6 + (i % 3) * 0.5, "dirt"); }
      for (const [x, z] of [[-9, 8], [10, -8], [-12, -7], [12, 9]]) K.crate(x, z, 1.3, { mat: "steel" });
      K.chest(0, -1.6, 0, 0).loot(2.5, 1).loot(-8, 0, 0.45).loot(14, 0, 0.45).loot(-10, 12).loot(10, -12);
      K.shape("glow", -2, 5.2, 3.2, { r: 0.4, color: "#ff3a3a" });
    },
  },
  {
    id: "drivein", name: "Drive-In Nights", r: 46,
    build(K) {
      K.box(-15, -30, 15, -29, 3, 15, "white");
      for (const x of [-13, -5, 5, 13]) K.box(x - 0.5, -29.5, x + 0.5, -28.5, 0, 3, "steel");
      K.shape("box", 0, 9, -28.4, { w: 29, h: 11.6, d: 0.1, color: "#9fd8ff", glow: true });
      const T = tower(K, 21, -27, 8, { mat: "steel", core: "black" });
      for (let row = 0; row < 3; row++) for (let c = 0; c < 5; c++) if ((row + c) % 3) K.car(-16 + c * 8, -14 + row * 9, 0, ["red", "blue", "yellow", "paint", "green"][(row + c) % 5]);
      K.room(-8, 18, 8, 25, { h: 3.2, mat: "red", roofMat: "white", doors: { z0: [[2, 4], [12, 14]] }, windows: { z0: [[6, 10, 2.2, 1.0]], x1: [[2, 5]] } });
      K.shape("box", 0, 4.4, 17.6, { w: 10, h: 1, d: 0.2, color: "#ff3f8e", glow: true });
      K.room(-24, 4, -18, 10, { h: 3, mat: "brick", roofMat: "concrete", doors: { x1: [[2, 4]] }, windows: { x0: [[2, 4, 2.2, 1.2]] } });
      K.chest(5, 23, 0, PI).loot(-5, 21).loot(-21, 7).loot(-12, -10).loot(4, 9).loot(0, -9.5).loot(21, -27, T.top);
      K.ride("car", -30, -8, PI / 2);
      K.ride("car", 30, 14, -PI / 2);
    },
  },
  {
    id: "mall", name: "Skeleton Mall", r: 40,
    build(K) {
      // an unfinished mall: three bare floors on columns, a flight up to each, half walls to fight behind
      const P = [-14, -10, 14, 10], run4 = run(4);
      slab(K, P, 4, [-10.5, 6, -10 + run4, 8]);
      slab(K, P, 8, [10 - run4 - 0.5, -8, 10, -6]);
      slab(K, P, 12, [-10.5, 6, -10 + run4, 8]);
      K.stairs(-10, 7, "+x", { from: 0, to: 4 });
      K.stairs(10 - run4, -7, "+x", { from: 4, to: 8 });
      K.stairs(-10, 7, "+x", { from: 8, to: 12 });
      for (const x of [-13.6, -7, 0, 7, 13.6]) for (const z of [-9.6, 0, 9.6]) if (!(z === 9.6 && x > -12 && x < -2)) K.pillar(x, z, 0.8, 12);
      for (const y of [4, 8]) {
        K.low(-14, -9.9, -4, -9.9, { y0: y, h: 1.1, t: 0.25 }).low(4, 9.9, 14, 9.9, { y0: y, h: 1.1, t: 0.25 }).low(13.9, -6, 13.9, 4, { y0: y, h: 1.1, t: 0.25 });
        K.box(-3, -2, 3, -1.6, y, y + 1.1, "concrete");
      }
      K.low(-14, -9.9, 14, -9.9, { y0: 12, h: 1.1, t: 0.25 }).low(-13.9, -9.6, -13.9, 5.5, { y0: 12, h: 1.1, t: 0.25 });
      for (const [x, z] of [[-6, -4], [6, 4], [9, -3]]) K.post(x, z, 0.06, 12, 14, "rust");
      K.shape("box", 8, 20, -4, { w: 1, h: 16, d: 1, color: "#ffb020" }).shape("box", 2, 27.6, -4, { w: 22, h: 0.9, d: 0.9, color: "#ffb020" });
      K.box(7.5, -4.5, 8.5, -3.5, 12, 27, "none");
      K.loot(-4, 2).loot(8, 6).loot(-8, -4, 4).loot(6, 2, 4).loot(-6, 4, 8).loot(4, -4, 8).chest(10, 4, 12, PI).loot(-8, -6, 12);
    },
  },
  {
    id: "treehouse", name: "Treehouse Woods", r: 40,
    build(K) {
      const T = [[-12, -10], [12, -10], [12, 10], [-12, 10]], y = 6;
      for (const [x, z] of T) {
        K.post(x, z, 1.6, 0, 15, "darkwood");
        K.shape("sphere", x, 16.5, z, { r: 6, color: "#3e8c3a" }).shape("sphere", x + 2, 19, z - 1, { r: 4, color: "#4fa846" });
        deck(K, [x - 3, z - 3, x + 3, z + 3], y, { mat: "planks", legs: false, gaps: { x0: [[2.1, 3.9]], x1: [[2.1, 3.9]], z0: [[2.3, 3.7]], z1: [[2.3, 3.7]] } });
      }
      // rope bridges round the ring, a flight up to two of the decks
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
        const [ax, az] = T[a], [bx, bz] = T[b];
        if (az === bz) { K.floor(Math.min(ax, bx) + 3, az - 0.7, Math.max(ax, bx) - 3, az + 0.7, y, { mat: "planks", t: 0.2 }); K.wall(Math.min(ax, bx) + 3, az - 0.75, Math.max(ax, bx) - 3, az - 0.75, { h: 1, t: 0.1, y0: y, mat: "wood" }); K.wall(Math.min(ax, bx) + 3, az + 0.75, Math.max(ax, bx) - 3, az + 0.75, { h: 1, t: 0.1, y0: y, mat: "wood" }); }
        else { K.floor(ax - 0.7, Math.min(az, bz) + 3, ax + 0.7, Math.max(az, bz) - 3, y, { mat: "planks", t: 0.2 }); K.wall(ax - 0.75, Math.min(az, bz) + 3, ax - 0.75, Math.max(az, bz) - 3, { h: 1, t: 0.1, y0: y, mat: "wood" }); K.wall(ax + 0.75, Math.min(az, bz) + 3, ax + 0.75, Math.max(az, bz) - 3, { h: 1, t: 0.1, y0: y, mat: "wood" }); }
      }
      K.stairs(-12, -13 - run(y), "+z", { from: 0, to: y, mat: "planks", w: 1.4 });
      K.stairs(12, 13 + run(y), "-z", { from: 0, to: y, mat: "planks", w: 1.4 });
      K.pad(-17.5, 10, { up: 21, fwd: 2.6, yaw: PI / 2 }); // up onto a deck from the woods
      K.loot(-10, -8, y).loot(10, -8, y).loot(-10, 12, y).loot(0, -10, y).chest(14, 12, y, PI).loot(0, 0).loot(-4, 6);
    },
  },
  {
    id: "radar", name: "Radar Array", r: 42,
    build(K) {
      for (const [x, z, a] of [[-20, -10, 0.4], [0, -22, 1.6], [20, -8, 2.6]]) {
        const B = [x - 3, z - 3, x + 3, z + 3], g = flight(K, B, "z1", x, 6, { mat: "steel" });
        deck(K, B, 6, { mat: "steel", gaps: { z1: [g] } });
        K.shape("dish", x, 11, z, { r: 5.5, rot: [-0.8, a, 0], color: "#eef1f5", spin: 0.15, axis: "y" });
        K.post(x, z, 0.4, 6, 9, "steel");
        K.loot(x + 1.5, z - 1.5, 6);
      }
      K.room(-6, 4, 6, 12, { h: 3, mat: "concrete", roofMat: "concrete", doors: { x0: [[3, 5]], x1: [[3, 5]] }, windows: { z0: [[2, 10, 1.7, 1.25]], z1: [[2, 10, 1.7, 1.25]] } });
      for (const [x0, z0, x1, z1] of [[-12, 16, -4, 16], [4, 16, 12, 16], [-14, 2, -14, 10], [14, 2, 14, 10]]) K.sandbags(x0, z0, x1, z1);
      K.post(9, 9, 0.3, 0, 24, "steel").shape("glow", 9, 24.4, 9, { r: 0.4, color: "#ff3a3a" });
      K.chest(0, 10.5, 0, PI).loot(-3, 6).loot(3, 6).loot(0, 20).loot(-18, 6);
    },
  },
  {
    id: "lighthouse", name: "Lighthouse Point", r: 34,
    build(K) {
      const n = 12, h = n * STEP, T = tower(K, 0, -4, n, { mat: "white", core: "white" });
      for (let k = 1; k < 4; k += 2) K.box(-T.a - 0.02, -4 - T.a - 0.02, T.a + 0.02, -4 + T.a + 0.02, k * h, (k + 1) * h, "red");
      K.shape("cyl", 0, T.top + 1.6, -4, { r: 2, h: 3.2, color: "#cfefff", glass: true }).shape("glow", 0, T.top + 1.6, -4, { r: 1, color: "#fff2a8" });
      K.shape("box", 0, T.top + 1.6, -4, { w: 0.4, h: 0.4, d: 30, color: "#fff6c8", glow: true, spin: 0.5, axis: "y", beam: true });
      K.shape("cone", 0, T.top + 4.2, -4, { r: 2.4, h: 2, color: "#c8102e" });
      K.room(6, 4, 14, 10, { h: 3, mat: "brick", roofMat: "terracotta", doors: { x0: [[2, 4]] }, windows: { z1: [[2, 4], [5, 7]] } });
      for (const [x, z] of [[-10, 8], [-14, -2], [10, -12], [-6, 14], [14, -4]]) K.box(x - 1.2, z - 1, x + 1.2, z + 1, 0, 1.4, "stone");
      K.chest(0, -4, T.top, 0).loot(9, 7).loot(12, 8).loot(-10, 0).loot(4, 12).loot(-8, -12);
    },
  },
  {
    id: "trainwreck", name: "Train Wreck", r: 46,
    build(K) {
      K.shape("box", 0, 0.04, 0, { w: 68, h: 0.08, d: 3.2, color: "#7d7a74" });
      const car = (x0, z0, x1, z1, mat) => {
        const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0;
        const d = [[1.5, 2.6], [L - 2.6, L - 1.5]], w = [[3.5, 5], [L / 2 - 0.8, L / 2 + 0.8], [L - 5, L - 3.5]];
        K.room(x0, z0, x1, z1, { h: 2.8, t: 0.2, mat, roofMat: "steel", doors: alongX ? { z0: d, z1: d } : { x0: d, x1: d }, windows: alongX ? { z0: w, z1: w } : { x0: w, x1: w } });
        K.loot((x0 + x1) / 2, (z0 + z1) / 2);
      };
      car(-32, -3, -20, 0.2, "red");
      car(-18, -1, -6, 2.2, "blue");
      car(-3.4, -8, -0.2, 4, "green");
      car(3, -5.5, 15, -2.3, "yellow");
      K.room(18, -2, 32, 1.6, { h: 3.2, t: 0.25, mat: "black", roofMat: "black", doors: { x0: [[1, 2.4]], z1: [[10, 12]] }, windows: { x1: [[1, 2.6, 2.4, 1.2]] } });
      K.shape("cyl", 22, 2.2, -0.2, { r: 1.9, h: 7, rot: [0, 0, PI / 2], color: "#24272e" }).shape("cyl", 19, 5.2, -0.2, { r: 0.6, h: 2, color: "#24272e" });
      K.stairs(-26, 0.2 + run(3.05), "-z", { from: 0, to: 3.05, mat: "steel", w: 1.4 });
      for (const [x, z] of [[-10, 8], [6, 6], [10, -12], [-24, -10]]) K.box(x - 2, z - 1.5, x + 2, z + 1.5, 0, 1.3, "black"); // spilled coal
      K.chest(29, 0, 0, PI).loot(-26, -1.4, 3.05).loot(0, 14).loot(-30, 10);
      K.ride("moto", 36, 16, 0);
    },
  },
  {
    id: "trenches", name: "Bunker Hill", r: 42,
    build(K) {
      const H = [-8, -8, 8, 8];
      K.box(H[0], H[1], H[2], H[3], 0, 2.4, "dirt");
      K.stairs(0, 8 + run(2.4), "-z", { from: 0, to: 2.4, mat: "dirt" }).stairs(0, -8 - run(2.4), "+z", { from: 0, to: 2.4, mat: "dirt" });
      for (const [x0, z0] of [[-6.5, -6.5], [1.5, 1.5]]) K.room(x0, z0, x0 + 5, z0 + 5, { y0: 2.4, h: 2.4, mat: "concrete", roofMat: "concrete", doors: { x1: [[1.8, 3.2]] }, windows: { z0: [[1, 4, 1.6, 1.15]], z1: [[1, 4, 1.6, 1.15]], x0: [[1, 4, 1.6, 1.15]] } });
      // zigzag trenches of sandbags all round the hill
      for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2, r0 = 16, r1 = 21; K.sandbags(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r0 + (Math.abs(Math.cos(a)) > 0.6 ? 0 : 6), Math.sin(a) * r0 + (Math.abs(Math.cos(a)) > 0.6 ? 6 : 0)); K.sandbags(Math.cos(a + 0.4) * r1, Math.sin(a + 0.4) * r1, Math.cos(a + 0.4) * r1 + 5, Math.sin(a + 0.4) * r1); }
      const T = tower(K, 22, -20, 8, { mat: "darkwood", core: "planks" });
      K.chest(4, 4, 2.4, 0).loot(-4, -4, 2.4).loot(-6, 6, 2.4).loot(22, -20, T.top).loot(-18, 0).loot(18, 6).loot(0, 22);
    },
  },
  {
    id: "balloons", name: "Balloon Fiesta", r: 42,
    build(K) {
      // a launch tower, three balloon baskets on bridges off its top and one out on its own (a pad gets you there)
      const T = tower(K, 0, 0, 10, { mat: "planks", core: "darkwood", rail: false }), y = T.top, a = T.a;
      const colors = ["#ff3f8e", "#ffd23a", "#3fd0ff", "#7cff4f"];
      const basket = (x, z, i) => {
        deck(K, [x - 2.5, z - 2.5, x + 2.5, z + 2.5], y, { mat: "wood", legs: false, gaps: { x0: [[1.5, 3.1]], x1: [[1.5, 3.1]], z0: [[1.7, 3.3]], z1: [[1.7, 3.3]] } });
        K.post(x, z, 0.12, 0, y - 0.3, "wood");
        K.shape("sphere", x, y + 10, z, { r: 5.5, color: colors[i], stripes: colors[(i + 1) % 4] }).shape("cone", x, y + 4.6, z, { r: 2.8, h: 3.6, rot: [PI, 0, 0], color: colors[i] });
        K.loot(x, z, y);
      };
      basket(12, 0, 0); K.floor(a, -0.7, 9.5, 0.7, y, { mat: "planks", t: 0.2 });
      basket(0, -12, 1); K.floor(-0.7, -9.5, 0.7, -a, y, { mat: "planks", t: 0.2 });
      basket(0, 14, 2); K.floor(-0.7, a, 0.7, 11.5, y, { mat: "planks", t: 0.2 });
      basket(-16, 0, 3);
      K.pad(-10.5, 0, { up: 30, fwd: 3.5, yaw: -PI / 2 }); // up to the lone balloon
      K.chest(-16, 1.5, y, 0).loot(6, 8).loot(-6, -8).loot(14, 14);
      K.ride("bike", 24, -20, 0.5);
    },
  },
  {
    id: "toybox", name: "Toy Box", r: 38,
    build(K) {
      const cols = ["red", "blue", "yellow", "green"];
      // a stack of letter blocks you climb, a rubber duck, a ring stacker and crayons taller than you
      [[-12, -6, 0], [-9, -6, 0], [-6, -6, 0], [-12, -3, 0], [-9, -3, 0], [-12, -6, 3], [-9, -6, 3], [-12, -3, 3]].forEach(([x, z, y], i) => K.box(x - 1.5, z - 1.5, x + 1.5, z + 1.5, y, y + 3, cols[i % 4]));
      K.stairs(-14.3, -4.5 + run(6), "-z", { from: 0, to: 6, mat: "yellow", w: 1.6 });
      ball(K, 12, 3, 8, 3.4, "#ffd23a");
      K.shape("sphere", 13.5, 7.4, 8, { r: 2.2, color: "#ffd23a" }).shape("cone", 15.6, 7.2, 8, { r: 0.8, h: 1.6, rot: [0, 0, -PI / 2], color: "#ff8a1f" }).shape("sphere", 14.4, 8.2, 9.6, { r: 0.35, color: "#111418" });
      K.post(10, -12, 0.5, 0, 8, "wood");
      ["#ff3f3f", "#ff8a1f", "#ffd23a", "#7cff4f", "#3fd0ff"].forEach((c, i) => K.shape("torus", 10, 0.7 + i * 1.3, -12, { R: 2.6 - i * 0.35, t: 0.6, rot: [PI / 2, 0, 0], color: c }));
      K.post(10, -12, 2.4, 0, 1.4, "none");
      [[-2, 14, "#ff3f3f"], [2, 15, "#3fd0ff"], [6, 13.5, "#7cff4f"]].forEach(([x, z, c]) => { K.post(x, z, 0.8, 0, 6, "none"); K.shape("cyl", x, 3, z, { r: 0.8, h: 6, color: c }).shape("cone", x, 6.9, z, { r: 0.8, h: 1.8, color: c }); });
      K.chest(-11.2, -5.6, 6, 0).loot(-6, -6, 3).loot(0, 0).loot(8, 2).loot(-14, 8).loot(14, -4);
    },
  },
  {
    id: "monoliths", name: "Monolith Ring", r: 36,
    build(K) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * PI * 2, x = Math.cos(a) * 15, z = Math.sin(a) * 15, alongX = Math.abs(Math.sin(a)) > 0.7;
        if (alongX) K.box(x - 1.2, z - 0.5, x + 1.2, z + 0.5, 0, 7, "stone"); else K.box(x - 0.5, z - 1.2, x + 0.5, z + 1.2, 0, 7, "stone");
      }
      for (const s of [-1, 1]) { K.box(-4, s * 15 - 0.6, -1.6, s * 15 + 0.6, 0, 7, "stone").box(1.6, s * 15 - 0.6, 4, s * 15 + 0.6, 0, 7, "stone").box(-4.4, s * 15 - 1.2, 4.4, s * 15 + 1.2, 7, 8, "stone"); }
      for (const s of [-1, 1]) K.pad(0, s * 11.4, { up: 23, fwd: 3, yaw: s > 0 ? 0 : PI }); // up onto a lintel
      K.box(-2, -1, 2, 1, 0, 1.1, "marble");
      K.shape("torus", 0, 0.05, 0, { R: 6, t: 0.18, rot: [PI / 2, 0, 0], color: "#9ff3ff", glow: true });
      K.chest(0, 2, 0, PI).loot(0, 15, 8).loot(0, -15, 8).loot(-8, 4).loot(8, -4).loot(-20, -14).loot(18, 16);
    },
  },
  {
    id: "elevator", name: "Space Elevator", r: 40,
    build(K) {
      K.post(0, 0, 1.2, 0, 140, "steel");
      K.shape("cyl", 0, 340, 0, { r: 0.5, h: 400, color: "#8ff6ff", glow: true });
      for (const [x, z, d] of [[0, -16, "z1"], [16, 0, "x0"], [0, 16, "z0"], [-16, 0, "x1"]]) {
        K.room(x - 3.5, z - 3.5, x + 3.5, z + 3.5, { h: 3.5, mat: "white", roofMat: "steel", doors: { [d]: [[2.5, 4.5]] }, windows: { [d]: [[0.6, 2]] } });
        K.loot(x, z);
      }
      const B = [-3, -3, 3, 3], g = flight(K, B, "x0", 0, 6, { mat: "steel" });
      deck(K, B, 6, { mat: "steel", gaps: { x0: [g] } });
      K.shape("torus", 0, 7.5, 0, { R: 3.4, t: 0.3, rot: [PI / 2, 0, 0], color: "#c8ff2e", glow: true, spin: 0.8, axis: "y" });
      K.pad(1.6, 1.6, { y: 6, up: 26, fwd: 0 });
      K.chest(-1.8, 1.8, 6, 0).loot(1.8, -1.8, 6).loot(-9, 9).loot(9, -9);
    },
  },
  {
    id: "volcano", name: "Lava Vent", r: 40,
    build(K) {
      // three tiers of black rock up to a rim, the crater floor inside it, lava glowing in the middle
      const L = run(2.4), o1 = 15, o2 = o1 - L, o3 = o2 - L, inner = o3 - 1.2;
      const ring = (o, i, y0, y1) => { K.box(-o, -o, o, -i, y0, y1, "black"); K.box(-o, i, o, o, y0, y1, "black"); K.box(-o, -i, -i, i, y0, y1, "black"); K.box(i, -i, o, i, y0, y1, "black"); };
      ring(o1, o2, 0, 2.4); ring(o2, o3, 0, 4.8); ring(o3, inner, 0, 7.2);
      K.box(-inner, -inner, inner, inner, 0, 4.8, "stone");
      K.stairs(0, o1 + L, "-z", { from: 0, to: 2.4, mat: "stone" }).stairs(0, o1, "-z", { from: 2.4, to: 4.8, mat: "stone" }).stairs(0, o2, "-z", { from: 4.8, to: 7.2, mat: "stone" });
      K.stairs(-inner + run(2.4), -2, "-x", { from: 4.8, to: 7.2, mat: "stone", w: 1.4 });
      K.shape("cyl", 0, 4.9, 0, { r: 2.6, h: 0.1, color: "#ff5a1a", glow: true }).shape("glow", 0, 5.2, 0, { r: 1.4, color: "#ffb02a" });
      K.post(0, 0, 2.3, 4.8, 6.2, "none");
      for (const [x, z] of [[-22, 6], [20, -10], [8, 22], [-14, -22]]) K.box(x - 1.5, z - 1.2, x + 1.5, z + 1.2, 0, 2, "black");
      K.chest(2.6, 2.6, 4.8, PI).loot(-3, 3, 4.8).loot(13.2, 13.2, 2.4).loot(-13.2, -13.2, 2.4).loot(9.6, -9.6, 4.8).loot(7.2, 3, 7.2).loot(-20, 12).loot(22, 4);
      K.light(0, 6, 0, "#ff6a1f", 2.2);
    },
  },
  {
    id: "robot", name: "Robot Graveyard", r: 44,
    build(K) {
      // a giant robot fallen on its back: into its chest by the neck, along its arms, a chest in its open hand
      K.room(-5, -3, 5, 3, { h: 4, mat: "steel", roofMat: "steel", doors: { x1: [[2, 4]] }, windows: { z0: [[3, 7, 2.2, 1.2]], z1: [[3, 7, 2.2, 1.2]] } });
      K.box(6, -2, 10, 2, 0, 3.5, "steel");
      K.shape("box", 10.1, 2.2, 0, { w: 0.1, h: 0.8, d: 3, color: "#ff3a3a", glow: true });
      for (const s of [-1, 1]) {
        K.box(-6, s * 4.8 - 0.8, 4, s * 4.8 + 0.8, 0, 1.6, "rust");
        K.stairs(4 + run(1.6), s * 4.8, "-x", { from: 0, to: 1.6, mat: "steel", w: 1.4 });
        K.box(-17, s * 1.5 - 1, -5, s * 1.5 + 1, 0, 2, "rust");
      }
      K.box(-11, -9, -7, -6.6, 0, 1.6, "rust").box(-11, -12, -10, -9, 0, 2.6, "rust").box(-8, -12, -7, -9, 0, 2.6, "rust");
      K.shape("box", 0, 4.4, 0, { w: 4, h: 0.8, d: 3, color: "#c8ff2e", glow: true });
      for (const [x, z] of [[14, 10], [-20, 12], [16, -12], [-22, -14], [0, 16]]) { K.crate(x, z, 1.3, { mat: "rust" }); K.barrel(x + 1.6, z + 0.4, { mat: "rust" }); }
      K.chest(-9, -10.5, 0, PI / 2).loot(-3, 0).loot(2, -1.5).loot(3, 1.5).loot(-2, 4.8, 1.6).loot(-2, -4.8, 1.6).loot(-14, 4, 0);
      K.ride("atv", 24, 20, 2.2);
    },
  },
  {
    id: "planecrash", name: "Cargo Crash", r: 46,
    build(K) {
      K.wall(-26, -3, -8, -3, { h: 4, t: 0.3, mat: "white", gaps: [[4, 6, 2.2, 1.2], [9, 11, 2.2, 1.2]] });
      K.wall(-26, 3, -8, 3, { h: 4, t: 0.3, mat: "white", gaps: [[6, 9, 2.6]] });
      K.wall(-26, -2.85, -26, 2.85, { h: 4, t: 0.3, mat: "white" });
      K.floor(-26.15, -3.15, -8, 3.15, 4.25, { mat: "white" });
      K.shape("cone", -29, 2, 0, { r: 3, h: 6, rot: [0, 0, PI / 2], color: "#f2f4f7" });
      K.box(-31, -1.8, -26, 1.8, 0, 3.6, "none");
      K.wall(0, -1, 16, -1, { h: 3.6, t: 0.3, mat: "white", gaps: [[5, 7, 2, 1.2]] });
      K.wall(0, 5, 16, 5, { h: 3.6, t: 0.3, mat: "white" });
      K.wall(16, -0.85, 16, 4.85, { h: 3.6, t: 0.3, mat: "white" });
      K.floor(0, -1.15, 16.15, 5.15, 3.85, { mat: "white" });
      K.box(13, 1.6, 16, 2.4, 3.85, 10, "white");
      K.box(-20, 3.15, -12, 20, 0, 0.45, "steel").box(-20, -20, -12, -3.15, 0, 0.45, "steel"); // its wings, broken off flat
      for (const z of [-12, 12]) { K.shape("cyl", -15, 1.6, z, { r: 1.4, h: 4, rot: [0, 0, PI / 2], color: "#9aa3b5" }); K.box(-17, z - 1.3, -13, z + 1.3, 0.45, 3, "none"); }
      for (const [x, z] of [[-4, 10], [-2, -10], [6, 12], [20, -8], [-34, 10]]) K.stack(x, z, 1.2);
      K.chest(-22, 0, 0, PI / 2).loot(-16, 1).loot(-11, -1).loot(5, 2).loot(12, 3).loot(-16, -16, 0.45).loot(-16, 16, 0.45).loot(-16, 10, 0.45);
      K.ride("atv", 26, 18, -0.8);
    },
  },
  {
    id: "stilts", name: "Stilt Village", r: 40,
    build(K) {
      // five shacks on stilts over the marsh, boardwalks between them
      const y = 3, H = [[-14, -10], [0, -14], [14, -10], [-10, 8], [10, 8]];
      H.forEach(([x, z], i) => {
        deck(K, [x - 4, z - 4, x + 4, z + 4], y, { mat: "planks", leg: "darkwood", rail: 0 });
        K.room(x - 2.5, z - 2.5, x + 2.5, z + 2.5, { y0: y, h: 2.6, mat: i % 2 ? "darkwood" : "wood", roofMat: "rust", doors: { x0: [[1.8, 3.2]], x1: [[1.8, 3.2]], z1: [[1.8, 3.2]] }, windows: { z0: [[1.5, 3.5]] } });
        K.loot(x, z, y);
        K.shape("glow", x + 3.6, y + 2.4, z + 3.6, { r: 0.25, color: "#ffcf7a" });
      });
      const walk = (x0, z0, x1, z1) => K.floor(x0, z0, x1, z1, y, { mat: "planks", t: 0.2 });
      walk(-10, -11, -4, -9); walk(4, -11, 10, -9); walk(-4, -15, 4, -13); walk(-11, -6, -9, 4); walk(9, -6, 11, 4); walk(-6, 7, 6, 9);
      walk(-4, -13, -2, -11); walk(2, -13, 4, -11);
      K.stairs(-14, -14 - run(y), "+z", { from: 0, to: y, mat: "planks", w: 1.4 }).stairs(10, 12 + run(y), "-z", { from: 0, to: y, mat: "planks", w: 1.4 });
      K.chest(1.5, -14, y, 0).loot(0, 0).loot(-20, 4).loot(20, -2);
      K.ride("bike", -24, 20, 0.3);
    },
  },
  {
    id: "vault", name: "Coin Vault", r: 36,
    build(K) {
      // a gold coin as tall as a house on its edge, and the vault behind it: bars stacked inside, a round door
      K.shape("cyl", 0, 8.2, -17, { r: 8, h: 1.4, rot: [PI / 2, 0, 0], color: "#ffcf3a", coin: true });
      K.box(-6, -17.7, 6, -16.3, 0, 13, "none").box(-8, -17.7, -6, -16.3, 3, 11, "none").box(6, -17.7, 8, -16.3, 3, 11, "none");
      K.room(-6, -6, 6, 6, { h: 4, t: 0.6, mat: "steel", roofMat: "steel", doors: { z1: [[4.5, 7.5, 3]] }, windows: { x0: [[5, 7, 2, 1.2]] } });
      K.shape("torus", 0, 1.6, 6.4, { R: 2.4, t: 0.35, rot: [0, 0, 0], color: "#c9cfd8" }).shape("cyl", 4.2, 1.6, 7.2, { r: 2.1, h: 0.4, rot: [PI / 2, 0, 0.5], color: "#aeb6c2" });
      const g = flight(K, [-6, -6, 6, 6], "x1", 2, 4.25, { mat: "steel" });
      K.wall(6 - 0.1, -6 + 0.2, 6 - 0.1, 6 - 0.2, { h: 1, t: 0.2, y0: 4.25, mat: "steel", gaps: [g] });
      for (const [x, z] of [[-3.5, -3.5], [3.5, -3.5], [-3.5, 2], [3.5, 2]]) K.box(x - 0.9, z - 0.5, x + 0.9, z + 0.5, 0, 1.0, "gold");
      K.chest(0, -4.5, 0, 0).chest(0, 0, 0, PI).loot(-4.5, 4.5).loot(4.5, 4.5).loot(-4, -4, 4.25).loot(4, 0, 4.25).loot(-12, 10);
      K.light(0, 3.4, 0, "#ffd98a", 1.4);
    },
  },
  {
    id: "billboards", name: "Neon Billboards", r: 40,
    build(K) {
      const cols = ["#ff3f8e", "#3fd0ff", "#c8ff2e", "#ffb020"];
      // four great signs on stilts, a catwalk behind each, a flight up to it
      [[-16, -14, 0], [16, -14, 0], [-16, 14, 1], [16, 14, 1]].forEach(([x, z, back], i) => {
        const f = back ? 1 : -1, zb = z - f * 1;
        K.box(x - 6, z - 0.2, x + 6, z + 0.2, 6.3, 12, "black");
        K.shape("box", x, 9.15, z + f * 0.25, { w: 11.4, h: 5.2, d: 0.08, color: cols[i], glow: true, sign: i });
        for (const s of [-4.5, 4.5]) K.box(x + s - 0.25, z - 0.25, x + s + 0.25, z + 0.25, 0, 6.3, "steel");
        const B = [x - 6, Math.min(zb - 0.8, zb + 0.8), x + 6, Math.max(zb - 0.8, zb + 0.8)];
        K.floor(B[0], B[1], B[2], B[3], 6, { mat: "steel", t: 0.2 });
        K.wall(B[0], back ? B[1] + 0.1 : B[3] - 0.1, B[2], back ? B[1] + 0.1 : B[3] - 0.1, { h: 1.05, t: 0.15, y0: 6, mat: "steel" });
        K.stairs(x + 6 + run(6), zb, "-x", { from: 0, to: 6, mat: "steel", w: 1.4 });
        K.loot(x - 2, zb, 6);
      });
      for (const [x0, z0, x1, z1] of [[-6, -2, 6, -2], [-6, 2, 6, 2], [-2, -8, -2, -4], [2, 4, 2, 8]]) K.low(x0, z0, x1, z1, { h: 1.1, t: 0.4, mat: "concrete" });
      K.chest(18, -13, 6, PI).loot(0, 0).loot(-8, 0).loot(8, 0).loot(0, 20);
      K.ride("car", -28, 0, PI / 2);
    },
  },
];

const cache = new Map();
/** A place's kit output (built once, in its own frame). */
export function poiDef(id) {
  if (cache.has(id)) return cache.get(id);
  const P = POIS.find((p) => p.id === id);
  if (!P) return null;
  const K = kit({ id: `poi-${id}`, name: P.name, size: [P.r * 2, P.r * 2] });
  P.build(K);
  const def = K.done();
  cache.set(id, def);
  return def;
}
