// Sun Market: a desert market town at noon. Three lanes (the north lane under the old caravanserai, the market street
// through the middle, the south lane past the courtyards), a crystal-roofed market arcade where they meet, and a raised
// terrace that watches the north. Side 0 starts in the west yard, side 1 in the east; the charge's sites are in the east
// (A on the north lane, B at the east courtyard's well).
import { kit } from "./kit.js";

const K = kit({
  id: "market", name: "Sun Market", size: [120, 84],
  blurb: "A desert market town at noon: three lanes and a crystal arcade in the middle.",
  look: { time: "noon", sky: "#9cc6ec", horizon: "#efe3c8", fog: [70, 300], sun: [0.42, 0.85, 0.32], sunColor: "#fff0d2", sunI: 2.6, amb: 0.75, ground: "sand" },
});
K.edge({ h: 9, mat: "sandstone" });
const E = Math.PI / 2; // facing east (+x)

K.both((K) => {
  // ---- the spawn yard (x -60…-48): walled, three ways out ----
  K.wall(-60, -14, -48, -14, { h: 3.6, mat: "sandstone", gaps: [[7.5, 11.5, 3.6]] });
  K.wall(-60, 14, -48, 14, { h: 3.6, mat: "sandstone", gaps: [[7.5, 11.5, 3.6]] });
  K.wall(-48, -14, -48, 14, { h: 3.6, mat: "sandstone", gaps: [[11, 17, 3.6]] });
  K.crate(-50, -9).crate(-50.2, 9.4, 1.0).barrel(-59, -12.8).barrel(-58.3, 12.9, { mat: "green" });
  for (const [x, z] of [[-56, -6], [-56, -3], [-56, 0], [-56, 3], [-56, 6], [-58.5, -9], [-58.5, 9], [-53, -10.5], [-53, 10.5], [-58.5, 0]]) K.spawn(0, x, z, E);
  K.base(0, -54.5, 0);
  // ---- the north: the outer blocks, the back alley, the north lane (z -31…-24) ----
  K.box(-60, -42, -36, -31, 0, 7, "sandstone");
  K.box(-36, -42, -14, -31, 0, 5.2, "ochre");
  K.box(-27, -31, -24.5, -29.8, 0, 1, "planks"); // (a step of planks under a shuttered shop)
  K.prop("awning", -25.8, -30.6, { w: 4, d: 1.6, y: 2.6, color: "#c8553d" });
  K.crate(-58.6, -29.6).crate(-58.6, -28.3, 1.0).barrel(-46.8, -29.5, { mat: "rust" });
  K.stack(-56, -20.5);
  // ---- the house (x -44…-28, z -24…-12): two floors, doors on three sides, windows on the market street and the lane ----
  const HX0 = -44, HX1 = -28, HZ0 = -24, HZ1 = -12, F = 3.4, R = K.run(0, F);
  K.room(HX0, HZ0, HX1, HZ1, { h: F, mat: "plaster", roof: false, doors: { z0: [[4, 6]], z1: [[12.5, 14.5]], x0: [[4, 6]] }, windows: { z1: [[2.5, 4.5], [7, 9.5]], z0: [[10, 12]] } });
  // its stairs (along the north wall, up to the east) and the upper floor round their well
  K.stairs(HX0 + 1.2, HZ0 + 1.1, "+x", { w: 1.6, to: F, mat: "planks" });
  K.floor(HX0, HZ0 + 1.9, HX1, HZ1, F, { mat: "planks" });
  K.floor(HX0 + 1.2 + R, HZ0, HX1, HZ0 + 1.9, F, { mat: "planks" });
  K.box(HX0 + 1.2 + R - 0.2, HZ0 + 1.9, HX0 + 1.2 + R, HZ0 + 1.9 + 0.1, F, F + 1, "darkwood"); // (the well's rail)
  K.low(HX0 + 0.15, HZ0 + 1.95, HX0 + 1.2 + R - 0.2, HZ0 + 1.95, { h: 1.0, t: 0.1, y0: F, mat: "darkwood" });
  K.room(HX0, HZ0, HX1, HZ1, { y0: F, h: 3.0, mat: "plaster", roofMat: "terracotta", windows: { z1: [[2, 4.5, 2.2, 0.9], [6.5, 9, 2.2, 0.9], [11, 13.5, 2.2, 0.9]], z0: [[9.5, 12, 2.2, 0.9]], x1: [[4.5, 7.5, 2.2, 0.9]] } });
  K.crate(-30, -14.2, 1.0).crate(-41, -14, 1.1);
  K.crate(-31, -20, 1.0, { y: F }).crate(-42.5, -14.5, 1.0, { y: F });
  K.prop("awning", -36, -11.3, { w: 6, d: 1.6, y: 2.7, color: "#2f6f8f" });
  // ---- between the house and the middle: crates and a cart ----
  K.stack(-21, -18.5);
  K.crate(-16.5, -22.5, 1.1).crate(-25.5, -13.5, 1.0);
  K.car(-18.5, -12.5, 0, "orange");
  // ---- the market street (z -12…12): stalls and crates ----
  for (const [x, z] of [[-41, -5.5], [-41, 5.5], [-31, -1], [-22, -6.5], [-22, 6.5]]) {
    K.box(x - 1.3, z - 0.6, x + 1.3, z + 0.6, 0, 0.95, "darkwood");
    K.prop("awning", x, z, { w: 3.2, d: 2.2, y: 2.4, color: ["#c8553d", "#e0a93b", "#2f6f8f", "#6c8e3a", "#a34a6a"][Math.abs(Math.round(x + z)) % 5] });
  }
  K.crate(-35.5, 3.5).crate(-35.5, 4.7, 1.0).crate(-27, -8).barrel(-45.8, 10.6).barrel(-45.2, -10.8, { mat: "red" });
  // ---- the archway block (x -46…-32, z 12…26): a roofed passage through it from the street to the south lane ----
  K.box(-46, 12, -41, 26, 0, 6, "ochre");
  K.box(-37, 12, -32, 26, 0, 6, "ochre");
  K.box(-41, 12, -37, 26, 3.4, 6, "ochre");
  K.lamp(-39, 19, { h: 3.2, color: "#ffcf8a" });
  // ---- the courtyard (x -32…-14, z 12…26): a well, palms, a low wall on the street ----
  K.low(-32, 12.4, -25, 12.4, { mat: "sandstone" });
  K.box(-23.2, 17.8, -20.8, 20.2, 0, 1.0, "stone");
  K.tree(-28.5, 22.5).tree(-16.5, 14.8, { h: 7 });
  K.crate(-30.5, 24.5).crate(-17, 24.6, 1.0);
  // ---- the south lane (z 26…32) and its outer blocks ----
  K.box(-60, 32, -14, 42, 0, 7, "terracotta");
  K.prop("awning", -48, 32.6, { w: 5, d: 1.4, y: 2.8, color: "#e0a93b" });
  K.crate(-58.5, 30.5).stack(-55.5, 20.5).barrel(-46.6, 27, { mat: "yellow" });
  K.car(-26, 29, 0, "blue");
  // ---- the free-for-all's spawns (this half's) ----
  for (const [x, z, r] of [[-56, -25.5, 0], [-55, 23, Math.PI], [-36, -27.5, E], [-20, -14.5, E], [-36, 0, E], [-26, 18, E], [-31, 29, E], [-46.5, -18, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle (not mirrored) ----
// the old caravanserai's wall, and the raised terrace in front of it (stairs west, east and south)
K.box(-14, -42, 14, -34, 0, 9, "sandstone");
K.box(-9, -31, 9, -21, 0, 1.8, "stone");
K.stairs(-9 - K.run(0, 1.8), -26, "+x", { w: 2.4, to: 1.8, mat: "stone" });
K.stairs(9 + K.run(0, 1.8), -26, "-x", { w: 2.4, to: 1.8, mat: "stone" });
K.stairs(0, -21 + K.run(0, 1.8), "-z", { w: 3, to: 1.8, mat: "stone" });
K.low(-9, -30.8, 9, -30.8, { h: 1.0, t: 0.35, y0: 0, mat: "stone" });
K.box(-9, -31, 9, -30.6, 1.8, 2.8, "stone"); // (its parapet on the caravanserai's side)
K.crate(-4, -27.5, 1.2, { y: 1.8 }).crate(4.5, -24, 1.0, { y: 1.8 }).crate(5.6, -24, 1.0, { y: 1.8 });
K.tree(-12, -22.5, { h: 7.5 }).tree(12, -22.5, { h: 7.5 });
// the market arcade: columns round a crystal roof, a marble kiosk in the middle
for (const x of [-10, -6, -2, 2, 6, 10]) K.column(x, -7, 0.3, 5.6).column(x, 7, 0.3, 5.6);
for (const z of [-3, 3]) K.column(-10, z, 0.3, 5.6).column(10, z, 0.3, 5.6);
K.box(-10.4, -7.4, 10.4, 7.4, 5.6, 5.8, "crystal");
K.box(-2, -2, 2, 2, 0, 3, "marble");
K.palace("arcade", 0, 0, { w: 20.8, d: 14.8, y: 5.6 });
K.crate(-6.5, 4, 1.0).crate(6.5, -4, 1.0).bench(-6, -4.6).bench(6, 4.6);
// the north courtyard between them, and the plaza and the bazaar's colonnade in the south
K.stack(-6, -15.5).crate(7, -13, 1.1).car(1, -17.5, 0, "white");
K.box(-12, 32, 12, 42, 0, 6.5, "sandstone");
K.box(-12, 29, 12, 32, 3.2, 3.5, "planks");
for (const x of [-11.6, -7.8, -3.9, 0, 3.9, 7.8, 11.6]) K.column(x, 29.3, 0.22, 3.2, "darkwood");
K.low(-7, 19.5, -2, 19.5, { mat: "sandstone" }).low(2, 22.5, 7, 22.5, { mat: "sandstone" });
K.tree(0, 21, { h: 8 }).crate(-10, 25, 1.0).crate(10.5, 15, 1.1);
K.stack(-2.5, 27.4).box(1, 26.6, 4.4, 28.2, 0, 0.95, "darkwood").prop("awning", 2.7, 27.4, { w: 4, d: 2.2, y: 2.4, color: "#6c8e3a" }); // (the south lane's middle: no lane-long sightline)
K.lamp(-13, 10.5).lamp(13, -10.5);
for (const [x, z, r] of [[0, -14, 0], [0, -32.5, E], [0, -4.6, E], [0, 25, 0], [-5, 12, E], [5, -10, -E]]) K.spawn("ffa", x, z, r);
// the marks
K.site("A", 36, -27.5, 3.6).site("B", 22, 19, 4);
K.flag("A", -36, 0).flag("B", 0, -14).flag("C", 36, 0);
K.hill(0, -14).hill(-22, 19).hill(0, -26).hill(22, 19).hill(0, 22);
K.lane(0, -32.5).lane(0, -5).lane(0, 24);

export default K.done();
