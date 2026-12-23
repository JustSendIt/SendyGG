// Deep Line: a subway station under the city. Two platforms either side of the tracks (sunk 1.2 m: hop down, climb out
// at the ramps), a parked train with its doors open, the ticket hall above the west end, stairs and the ticket
// barriers, tiled passages round the back. The concourse's roof is a crystal vault on iron ribs. The charge's sites: A on
// the east platform by the train's head, B in the east ticket hall.
import { kit } from "./kit.js";

const K = kit({
  id: "subway", name: "Deep Line", size: [116, 72],
  blurb: "A subway station: two platforms, a parked train and the tiled halls behind.",
  look: { time: "noon", ground: "tile", indoor: 4.6, skyline: false },
});
const CEIL = 4.6, PIT = 1.2;
K.box(-58, -36, 58, 36, CEIL, CEIL + 0.4, "concrete"); // (the ceiling, over everything)
K.edge({ h: CEIL, mat: "tile" });
const E = Math.PI / 2;
// the tracks' pit runs east–west through the middle (z -4…4): the platforms are boxes PIT high either side
K.box(-58, -36, 58, -4, 0, PIT, "tile"); // the north platform level (all of it)
K.box(-58, 4, 58, 36, 0, PIT, "tile"); // the south platform level
const T = PIT; // (everything below stands on the platform level)

K.both((K) => {
  // the spawn hall (x -58…-46): the street stairs come down here (a wall of them), out north and south
  K.wall(-46, -36, -46, -12, { h: CEIL - T, t: 0.3, y0: T, mat: "tile", gaps: [[8, 12, 2.6]] });
  K.wall(-46, 12, -46, 36, { h: CEIL - T, t: 0.3, y0: T, mat: "tile", gaps: [[12, 16, 2.6]] });
  K.box(-58, -36, -54, -24, T, CEIL, "concrete").box(-58, 24, -54, 36, T, CEIL, "concrete");
  for (const [x, z] of [[-51, -9], [-51, -6], [-51, 6], [-51, 9], [-48, -8], [-48, 8], [-55, -10], [-55, 10], [-53, -14], [-53, 14]]) K.spawn(0, x, z, E);
  K.base(0, -52, 0);
  // the spawn's way across the pit: a footbridge at platform level and ramps down into the pit
  K.box(-58, -4, -46, 4, 0, PIT, "concrete");
  K.stairs(-46 + K.run(0, PIT), -2.5, "-x", { w: 2.4, from: 0, to: PIT, mat: "concrete" }); // (steps down into the pit)
  // the north passages (z -36…-20): the tiled corridor, a kiosk, the barriers
  K.wall(-46, -20, -18, -20, { h: CEIL - T, t: 0.3, y0: T, mat: "tile", gaps: [[4, 7], [14, 18], [24, 27]] });
  K.box(-40, -32, -34, -28, T, T + 2.6, "white"); // (the kiosk)
  for (const x of [-30, -28.5, -27, -25.5]) K.box(x - 0.15, -26, x + 0.15, -23, T, T + 1.0, "steel");
  K.box(-22, -35.6, -18, -30, T, T + 2, "steel"); // (vending)
  // the north platform (z -20…-4): benches, pillars, a map board
  for (const x of [-42, -34, -26, -18]) K.column(x, -12, 0.45, CEIL - T, "tile");
  for (const x of [-38, -22]) K.box(x - 0.9, -16.3, x + 0.9, -15.8, T, T + 0.45, "darkwood");
  K.box(-30.5, -8.5, -29.5, -6.5, T, T + 2.2, "white");
  // the south passages and platform, a different shape: a service room, crates of track parts
  K.room(-44, 22, -32, 34, { h: CEIL - T - 0.01, t: 0.3, y0: T, mat: "tile", roof: false, doors: { x1: [[2, 4], [8, 10]], z0: [[5, 7]] } });
  K.crate(-40, 30, 1.2, { y: T }).crate(-36, 26, 1.0, { y: T });
  K.wall(-30, 20, -18, 20, { h: CEIL - T, t: 0.3, y0: T, mat: "tile", gaps: [[3, 6]] });
  for (const x of [-42, -34, -26, -18]) K.column(x, 12, 0.45, CEIL - T, "tile");
  K.box(-38.9, 15.8, -37.1, 16.3, T, T + 0.45, "darkwood").box(-24, 7, -21, 8.4, T, T + 1.1, "crate");
  // in the pit on this side: a work trolley and ballast heaps; ladders (steps) up at both platforms
  K.box(-36, -2, -32, 2, 0, 1.0, "steel").box(-26, -3.6, -24.4, -1, 0, 0.6, "gravel");
  K.stairs(-40, 4 - K.run(0, PIT), "+z", { w: 1.4, from: 0, to: PIT, mat: "steel" });
  K.stairs(-20, -4 + K.run(0, PIT), "-z", { w: 1.4, from: 0, to: PIT, mat: "steel" });
  for (const [x, z, r] of [[-52, -30, E], [-52, 30, E], [-38, -24, E], [-30, -12, E], [-38, 28, E], [-26, 16, E], [-30, 0, E], [-26, -31, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the parked train (x -14…14 on the north track), the concourse over it ----
K.box(-14, -3.6, 14, -0.4, 0.3, 3.7, "steel"); // the train's body (shut: a solid block)
K.box(-14, -3.6, 14, -0.4, 3.7, 3.9, "white");
K.box(-6, 1.2, 6, 3.6, 0, 0.9, "gravel"); // (a ballast heap on the south track)
// the concourse's crystal vault and its gilt-railed balcony at the middle, north and south
K.palace("arcade", 0, 0, { w: 26, d: 8, y: CEIL - 0.3 });
K.low(-12, -4.2, -2, -4.2, { h: 1.0, t: 0.1, y0: T, mat: "gold" }).low(2, 4.2, 12, 4.2, { h: 1.0, t: 0.1, y0: T, mat: "gold" });
// the middle halls: the north ticket hall (barriers), the south one (a shop)
K.room(-10, -34, 10, -22, { h: CEIL - T - 0.01, t: 0.3, y0: T, mat: "tile", roof: false, doors: { z1: [[3, 6], [14, 17]], x0: [[4, 7]], x1: [[4, 7]] } });
for (const x of [-4, -2, 0, 2, 4]) K.box(x - 0.15, -29, x + 0.15, -26, T, T + 1.0, "steel");
K.room(-8, 22, 8, 34, { h: CEIL - T - 0.01, t: 0.3, y0: T, mat: "tile", roof: false, doors: { z0: [[2, 5], [11, 14]], x0: [[6, 8]], x1: [[6, 8]] } });
K.box(-3, 28, 3, 30, T, T + 1.1, "white");
for (const x of [-14, 14]) K.column(x, -12, 0.45, CEIL - T, "tile").column(x, 12, 0.45, CEIL - T, "tile");
for (let x = -50; x <= 50; x += 10) for (const z of [-28, -12, 12, 28]) K.light(x, CEIL - 0.03, z);
for (const [x, z, r] of [[0, -16, 0], [0, 16, Math.PI], [-16, -28, E], [16, 28, -E], [-18, 0, E], [18, 1.5, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 30, -12, 3.6).site("B", 30, 28, 3.6);
K.flag("A", -30, -12).flag("B", 0, 16).flag("C", 30, -12);
K.hill(0, -16).hill(-30, 16).hill(0, 1.8).hill(30, 16).hill(0, -28);
K.lane(0, -16).lane(0, 1.8).lane(0, 16);

export default K.done();
