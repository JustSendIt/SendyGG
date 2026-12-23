// Airfield: a military airfield at dawn. Two great hangars face each other across the apron (each with a cargo plane
// parked inside, a mezzanine office up a stair), fuel bowsers and baggage carts out on the concrete, the control tower's
// base in the middle with its stairs to a deck. The tower's cab is a crystal lantern on gilt mullions. The charge's
// sites: A in the east hangar under the plane's wing, B at the east fuel farm.
import { kit } from "./kit.js";

const K = kit({
  id: "hangar", name: "Airfield", size: [128, 88],
  blurb: "Two hangars, a parked cargo plane in each and a tower to hold.",
  look: { time: "dawn", ground: "concrete", skyline: { mat: "grass", h: [1, 3], gap: 30 } },
});
K.edge({ h: 3, mat: "steel" });
const E = Math.PI / 2;

K.both((K) => {
  // the spawn (x -64…-54): behind the hangar, a perimeter road and a guard hut
  K.room(-62, -14, -58, -10, { h: 2.7, mat: "white", roofMat: "steel", doors: { x1: [[1, 2.6]] }, windows: { z1: [[1, 3]] } });
  for (const [x, z] of [[-59, -4], [-59, 0], [-59, 4], [-56, -6], [-56, -2], [-56, 2], [-56, 6], [-62, 2], [-62, -2], [-61, 8]]) K.spawn(0, x, z, E);
  K.base(0, -58, 0);
  // the hangar (x -50…-22, z -30…10): big doors east, a side door south and north, a mezzanine office on its west wall
  const X0 = -50, X1 = -22, Z0 = -30, Z1 = 10, H = 11;
  K.wall(X0, Z0, X1, Z0, { h: H, t: 0.4, mat: "steel", gaps: [[12, 15]] });
  K.wall(X0, Z1, X1, Z1, { h: H, t: 0.4, mat: "steel", gaps: [[6, 9], [20, 23]] });
  K.wall(X0, Z0, X0, Z1, { h: H, t: 0.4, mat: "steel", gaps: [[18, 22]] });
  K.wall(X1, Z0, X1, Z1, { h: H, t: 0.4, mat: "steel", gaps: [[4, 36, 8]] }); // (the great doors, open)
  K.floor(X0 - 0.2, Z0 - 0.2, X1 + 0.2, Z1 + 0.2, H + 0.3, { mat: "steel", t: 0.3 });
  // the mezzanine: an office at 3.6 m on the west wall's north end, a stair up from the floor
  const M = 3.6;
  K.floor(X0 + 0.2, Z0 + 0.2, X0 + 8, Z0 + 12, M, { mat: "planks", t: 0.25 });
  K.room(X0 + 0.2, Z0 + 0.2, X0 + 8, Z0 + 8, { y0: M, h: 2.7, t: 0.15, mat: "white", roofMat: "steel", doors: { z1: [[5, 6.6]] }, windows: { x1: [[1.5, 6, 2.3, 0.9]], z1: [[1, 4, 2.3, 0.9]] } });
  // (its gilt rail, open where the stair comes up on its east edge)
  K.low(X0 + 8, Z0 + 8, X0 + 8, Z0 + 9.2, { h: 1.0, t: 0.08, y0: M, mat: "gold" }).low(X0 + 8, Z0 + 10.8, X0 + 8, Z0 + 12, { h: 1.0, t: 0.08, y0: M, mat: "gold" }).low(X0 + 0.2, Z0 + 12, X0 + 8, Z0 + 12, { h: 1.0, t: 0.08, y0: M, mat: "gold" });
  K.stairs(X0 + 8 + K.run(0, M), Z0 + 10, "-x", { w: 1.4, to: M, mat: "steel" });
  // the plane: a fuselage you can't enter (a long block), wings to hide under, a tail
  K.box(-46, -6.6, -26, -3.4, 1.4, 4.8, "white");
  K.box(-40, -18, -36, 8, 3.6, 4.0, "white"); // (the wings, overhead)
  K.box(-30, -7, -26, -3, 4.8, 8.5, "white"); // (the tail fin)
  K.box(-38.6, -6, -37.4, -4, 0, 1.4, "black"); // (the gear)
  K.crate(-46, 4, 1.2).crate(-44.8, 4.3, 1.0).stack(-30, 5).crate(-34, -27, 1.2).box(-44, -27.8, -40, -26.4, 0, 1.4, "steel");
  // out north: a fuel bowser, the fuel farm's tanks and a blast wall
  K.truck(-38, -36, 0, "white");
  for (const x of [-56, -50]) K.post(x, -38, 2.2, 0, 4, "white");
  K.box(-30, -42, -24, -36, 0, 2.6, "concrete");
  // out south: baggage carts, a tug, an equipment shed
  K.box(-44, 16, -40, 18, 0, 1.2, "yellow").box(-37, 16, -33, 18, 0, 1.2, "yellow").car(-28, 22, 0, "yellow");
  K.room(-58, 22, -46, 34, { h: 4, mat: "steel", roofMat: "steel", doors: { x1: [[2, 5], [8, 10]], z0: [[3, 5]] }, windows: { z1: [[4, 8]] } });
  K.crate(-54, 30, 1.2).crate(-50, 26, 1.0);
  K.box(-40, 30, -30, 32, 0, 1.0, "sandbag");
  for (const [x, z, r] of [[-60, -30, E], [-60, 20, E], [-36, -20, E], [-44, -2, E], [-36, 22, E], [-52, 28, E], [-27, -32, E], [-30, 38, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the apron and the control tower ----
K.room(-6, -6, 6, 6, { h: 4, mat: "concrete", roofMat: "concrete", doors: { x0: [[4.5, 7.5]], x1: [[4.5, 7.5]], z1: [[1, 3]] }, windows: { z0: [[3, 9]] } });
K.stairs(-4, 6 + K.run(0, 4.25), "-z", { w: 1.6, to: 4.25, mat: "steel" }); // (outside, up to the roof deck)
K.low(-6, -6, 6, -6, { h: 1.0, t: 0.1, y0: 4.25, mat: "gold" }).low(-6, -6, -6, 6, { h: 1.0, t: 0.1, y0: 4.25, mat: "gold" }).low(6, -6, 6, 6, { h: 1.0, t: 0.1, y0: 4.25, mat: "gold" });
K.palace("lantern", 0, 0, { h: 7.4 });
K.box(-12, -22, -8, -18, 0, 1.2, "crate").box(8, 18, 12, 22, 0, 1.2, "crate");
K.truck(0, -28, 1, "white").truck(0, 28, 1, "white");
K.box(-14, 34, 14, 36, 0, 2.4, "concrete").box(-14, -36, 14, -34, 0, 2.4, "concrete");
K.lamp(-12, 10, { h: 7, color: "#ffc070" }).lamp(12, -10, { h: 7, color: "#ffc070" });
for (const [x, z, r] of [[0, -14, 0], [0, 14, Math.PI], [-10, -30, E], [10, 30, -E], [-14, 2, E], [14, -2, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 36, -11, 3.6).site("B", 38, -38, 3.6);
K.flag("A", -36, -4).flag("B", 0, 12).flag("C", 36, -4);
K.hill(0, 12).hill(-36, 24).hill(0, -22).hill(36, 24).hill(0, -12);
K.lane(0, -40).lane(0, 10).lane(0, 40);

export default K.done();
