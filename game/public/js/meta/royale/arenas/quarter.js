// Old Quarter: an old European quarter in the afternoon. Cobbled lanes between brick townhouses, a café with a room
// upstairs over the north lane, the high street through the middle, flower-lined courts in the south; a square in the
// middle with a fountain, a church on its north side (its rose window a crystal lantern) and a clock tower to climb in
// the south. The charge's sites: A in the church's east aisle, B under the market hall's arches.
import { kit } from "./kit.js";

const K = kit({
  id: "quarter", name: "Old Quarter", size: [116, 80],
  blurb: "Cobbled lanes, a church on the square and a clock tower to climb.",
  look: { time: "afternoon", ground: "cobble", skyline: { mat: "brick", h: [9, 20], gap: 2 } },
});
K.edge({ h: 10, mat: "brick" });
const E = Math.PI / 2;

K.both((K) => {
  // the spawn yard (x -58…-47): a walled garden, three gates
  K.wall(-58, -12, -47, -12, { h: 3, mat: "brick", gaps: [[6, 9.5, 3]] });
  K.wall(-58, 12, -47, 12, { h: 3, mat: "brick", gaps: [[6, 9.5, 3]] });
  K.wall(-47, -12, -47, 12, { h: 3, mat: "brick", gaps: [[9.5, 14.5, 3]] });
  K.tree(-56.5, -10.2, { kind: "leafy", h: 6 }).tree(-56.5, 10.2, { kind: "leafy", h: 6 });
  for (const [x, z] of [[-54, -6], [-54, -3], [-54, 0], [-54, 3], [-54, 6], [-51, -8.5], [-51, 8.5], [-56.5, -4.5], [-56.5, 4.5], [-50, 0]]) K.spawn(0, x, z, E);
  K.base(0, -52.5, 0);
  // the north: townhouses, then the north lane (z -27…-21)
  K.box(-58, -40, -40, -27, 0, 11, "brick");
  K.box(-40, -40, -26, -30, 0, 9, "stone");
  K.box(-26, -40, -14, -32, 0, 12, "brick");
  K.crate(-38.5, -28.6, 1.0).barrel(-27, -29.2, { mat: "green" }).bench(-33, -29);
  // the café (x -40…-26, z -21…-11): a room downstairs, a room upstairs, stairs inside
  const CX0 = -40, CX1 = -26, CZ0 = -21, CZ1 = -11, F = 3.3, R = K.run(0, F);
  K.room(CX0, CZ0, CX1, CZ1, { h: F, mat: "plaster", roof: false, doors: { z0: [[3, 5]], z1: [[9, 11]], x1: [[4, 6]] }, windows: { z0: [[7, 10]], z1: [[2, 5]] } });
  K.stairs(CX0 + 1.1, CZ1 - 1.0, "+x", { w: 1.5, to: F, mat: "darkwood" });
  K.floor(CX0, CZ0, CX1, CZ1 - 1.8, F, { mat: "planks" });
  K.floor(CX0 + 1.1 + R, CZ1 - 1.8, CX1, CZ1, F, { mat: "planks" });
  K.low(CX0 + 0.15, CZ1 - 1.85, CX0 + 1.1 + R, CZ1 - 1.85, { h: 1.0, t: 0.1, y0: F, mat: "darkwood" });
  K.room(CX0, CZ0, CX1, CZ1, { y0: F, h: 3, mat: "plaster", roofMat: "terracotta", windows: { z0: [[2, 4.5, 2.2, 0.9], [8, 10.5, 2.2, 0.9]], x1: [[3, 6, 2.2, 0.9]], z1: [[6, 8.5, 2.2, 0.9]] } });
  K.box(-38, -14, -36.5, -12.5, 0, 0.75, "darkwood").box(-30, -18, -28.5, -16.5, 0, 0.75, "darkwood");
  K.prop("awning", -33, -21.9, { w: 6, d: 1.6, y: 2.7, color: "#7a2f2f" });
  // the high street (z -8…8): a covered passage, a shop's display, a delivery van
  K.box(-46, -8, -40, -3, 0, 4, "stone");
  K.box(-34, 3, -26, 8, 0, 3.6, "brick");
  K.box(-34, 2.6, -26, 3, 3.2, 3.6, "darkwood"); // (the shop's canopy: a ledge over the street)
  K.truck(-20, -4.5, 0, "white");
  K.crate(-37, 5.5, 1.0).crate(-23, 1.5, 1.1).barrel(-44, 6, { mat: "blue" });
  K.lamp(-36, -9.5, { h: 4 }).lamp(-24, 9.5, { h: 4 });
  // the south courts (z 11…27): planters, a gazebo-less court, an alley
  K.low(-46, 13, -36, 13, { h: 0.9, mat: "stone" }).low(-30, 13, -20, 13, { h: 0.9, mat: "stone" });
  K.box(-44, 17, -40, 21, 0, 0.8, "moss").box(-28, 18, -24, 22, 0, 0.8, "moss");
  K.tree(-42, 19, { kind: "leafy", h: 7 }).tree(-26, 20, { kind: "leafy", h: 7 });
  K.room(-36, 16, -31, 25, { h: 3.2, mat: "brick", roofMat: "terracotta", doors: { x0: [[2, 4]], x1: [[5, 7]] }, windows: { z1: [[1.5, 3.5]] } });
  K.stack(-48, 22).crate(-19, 24, 1.0);
  // the south lane (z 27…31) and the townhouses past it
  K.box(-58, 31, -14, 40, 0, 10, "brick");
  K.car(-40, 29, 0, "green");
  for (const [x, z, r] of [[-55, -24, E], [-55, 24, E], [-45, -24, E], [-33, -6, E], [-44, 0, E], [-38, 22, E], [-22, 15, E], [-24, -25, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the square ----
// the church on the north side: a nave with a door south, side doors east and west, columns inside, the rose window
K.room(-14, -40, 14, -18, { h: 9, mat: "stone", roofMat: "terracotta", doors: { z1: [[12, 16, 4.2]], x0: [[14, 16.5]], x1: [[14, 16.5]] }, windows: { z1: [[3, 5, 6.5, 3], [23, 25, 6.5, 3]] } });
for (const x of [-7, 0, 7]) K.column(x, -32, 0.45, 9, "stone").column(x, -25, 0.45, 9, "stone");
K.box(-3, -38.5, 3, -36.5, 0, 1.1, "marble"); // (the altar)
K.box(-12, -30, -9, -27, 0, 0.5, "darkwood").box(9, -30, 12, -27, 0, 0.5, "darkwood").box(-12, -24, -9, -21, 0, 0.5, "darkwood").box(9, -24, 12, -21, 0, 0.5, "darkwood");
K.palace("lantern", 0, -16.6, { h: 3.4 });
// the fountain, benches and the café tables round it
K.box(-3, -3, 3, 3, 0, 0.7, "stone");
K.column(0, 0, 0.45, 2.6, "marble");
K.bench(-7, -6).bench(7, 6).bench(-7, 6, 1).bench(7, -6, 1);
K.crate(-10, 10, 1.0).crate(10, -10, 1.0);
// the market hall's arches (south-east) and the clock tower (south-west), its stairs to a balcony at 4.5 m
for (const x of [2, 7, 12]) K.pillar(x, 14, 0.8, 4.2, "stone").pillar(x, 22, 0.8, 4.2, "stone");
K.box(1.5, 13.5, 14, 22.5, 4.2, 4.6, "terracotta");
K.room(-13, 14, -5, 22, { h: 4.5, mat: "brick", roof: false, doors: { x1: [[3, 5]], z0: [[1, 3]] }, windows: { z1: [[3, 5]] } });
K.stairs(-12, 21.2, "+x", { w: 1.4, to: 4.5, mat: "stone" });
K.floor(-13, 14, -5, 20.4, 4.5, { mat: "planks" });
K.room(-12, 15, -6, 18.5, { y0: 4.5, h: 5, mat: "brick", roofMat: "copper", windows: { x0: [[1, 3.5, 2.4, 1]], x1: [[1, 3.5, 2.4, 1]], z0: [[1.5, 4.5, 2.4, 1]] }, doors: { z1: [[0.5, 2]] } });
K.box(-14, 29, 14, 40, 0, 9, "stone");
K.car(0, 26, 0, "red");
K.lamp(-9, 9).lamp(9, -9);
for (const [x, z, r] of [[0, -12, 0], [0, 10, Math.PI], [-4, -29, E], [4.5, 18, -E], [-9, 25, E], [9, -8, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 9, -28, 3.4).site("B", 8, 18, 3.6);
K.flag("A", -33, 0).flag("B", 0, 7).flag("C", 33, 0);
K.hill(0, -28).hill(-33, 20).hill(0, 8).hill(33, 20).hill(0, -12);
K.lane(0, -12).lane(0, 9).lane(0, 26);

export default K.done();
