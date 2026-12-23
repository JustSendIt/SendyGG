// Dusk Port: a container port as the sun goes down. Stacks of containers two high (stairs up some of them), a crane's
// legs over the middle, a warehouse with a gantry along its north wall, the quay's bollards and a fuel truck. Lamps
// come on along the lanes. The harbour master's crystal lantern stands by the gate. The charge's sites: A on the
// container deck in the north-east, B in the east warehouse's loading bay.
import { kit } from "./kit.js";

const K = kit({
  id: "port", name: "Dusk Port", size: [124, 84],
  blurb: "Containers two high at sundown: climb them, or fight the lanes between.",
  look: { time: "dusk", ground: "asphalt", skyline: { mat: "steel", h: [6, 16], gap: 10 } },
});
K.edge({ h: 8, mat: "concrete" });
const E = Math.PI / 2, C = ["red", "blue", "green", "orange", "yellow", "rust"];
const col = (i) => C[Math.abs(i) % C.length];

K.both((K) => {
  // the spawn yard (x -62…-50): a fenced truck park
  K.wall(-62, -13, -50, -13, { h: 2.6, mat: "steel", t: 0.15, gaps: [[6, 10, 2.6]] });
  K.wall(-62, 13, -50, 13, { h: 2.6, mat: "steel", t: 0.15, gaps: [[6, 10, 2.6]] });
  K.wall(-50, -13, -50, 13, { h: 2.6, mat: "steel", t: 0.15, gaps: [[10, 16, 2.6]] });
  K.truck(-58, -9, 0, "white");
  for (const [x, z] of [[-57, -4], [-57, 0], [-57, 4], [-54, -6], [-54, -2], [-54, 2], [-54, 6], [-60.5, 7], [-52, 10.5], [-52, -10.5]]) K.spawn(0, x, z, E);
  K.base(0, -56, 0);
  K.lamp(-50.6, -12, { h: 6, color: "#ffc070" }).lamp(-50.6, 12, { h: 6, color: "#ffc070" });
  // the north stacks (z -42…-24): rows of containers, two high in places, stairs up to a deck
  for (const [i, x] of [-46, -38, -30].entries()) {
    K.container(x, -38.5, 0, col(i));
    K.container(x, -38.5, 0, col(i + 2), { y: 2.6 });
    K.container(x + 1.5, -33.2, 0, col(i + 4));
  }
  K.stairs(-28, -31.98 + K.run(0, 2.6), "-z", { w: 1.4, to: 2.6, mat: "steel" }); // (up onto the end container)
  K.container(-22.5, -27.5, 1, "blue").container(-48, -27, 0, "red");
  K.crate(-42, -27.5, 1.2).barrel(-35, -28.6, { mat: "yellow" }).barrel(-34.3, -28, { mat: "yellow" });
  // the warehouse (x -46…-26, z -18…-6): big doors north and south, a gantry along its north wall
  K.room(-46, -18, -26, -6, { h: 7, mat: "steel", roofMat: "steel", doors: { z0: [[7, 12, 4.5]], z1: [[4, 8, 4.5], [13, 16, 3]], x1: [[4, 7]] }, windows: { x0: [[3, 9, 6, 4.4]] } });
  K.floor(-45.85, -17.85, -26.15, -15.6, 3.6, { mat: "steel", t: 0.15 });
  K.stairs(-44.8, -15.6 + K.run(0, 3.6), "-z", { w: 1.4, to: 3.6, mat: "steel" });
  K.low(-43.4, -15.55, -26.15, -15.55, { h: 1.05, t: 0.08, y0: 3.6, mat: "black" });
  K.crate(-40, -10, 1.2).stack(-33, -12).crate(-29, -8.4, 1.0).box(-38, -14.5, -35, -13.5, 0, 1.1, "darkwood");
  // the middle lane (z -6…6) on this side: a forklift lane, a crate stack and a container across
  K.container(-20, 1.5, 1, "orange");
  K.crate(-44, 3, 1.2).crate(-43, 4.2, 1.0).barrel(-32, -4.8, { mat: "blue" });
  // the south quay (z 8…42): containers in a checker, a fuel truck, the water's edge (a kerb and bollards)
  for (const [i, [x, z, r]] of [[-44, 14, 0], [-36, 21, 1], [-28, 13, 0], [-44, 28, 0], [-26, 29, 1]].entries()) K.container(x, z, r, col(i + 1));
  K.stairs(-47.05 - K.run(0, 2.6), 14.4, "+x", { w: 1.4, to: 2.6, mat: "steel" }); // (up onto the quay's end container)
  K.truck(-34, 34, 0, "yellow");
  K.box(-62, 38, -14, 42, 0, 0.35, "concrete");
  for (const x of [-56, -46, -36, -26, -16]) K.barrel(x, 37.2, { mat: "black" });
  K.lamp(-38, 6.5, { h: 6, color: "#ffc070" }).lamp(-20, -22.5, { h: 6, color: "#ffc070" });
  for (const [x, z, r] of [[-58, -26, E], [-58, 28, E], [-38, -26, E], [-36, 0, E], [-36, -12, E], [-30, 21, E], [-40, 36, E], [-20, 18, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the crane's legs and the harbour master's office ----
for (const [x, z] of [[-9, -22], [9, -22], [-9, 22], [9, 22]]) K.box(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 0, 14, "yellow");
K.box(-9.8, -22.8, 9.8, -21.2, 14, 15.5, "yellow").box(-9.8, 21.2, 9.8, 22.8, 14, 15.5, "yellow");
K.box(-9.8, -22, -8.2, 22, 14, 15.5, "yellow").box(8.2, -22, 9.8, 22, 14, 15.5, "yellow");
K.container(0, -8, 0, "blue").container(0, 9, 0, "green");
K.stairs(-3.05 - K.run(0, 2.6), -8, "+x", { w: 1.4, to: 2.6, mat: "steel" }); // (up onto the middle container)
K.container(-4, 0.5, 1, "yellow");
K.crate(4.5, 0, 1.2).crate(5.7, 0.4, 1.0).barrel(6.5, -3, { mat: "red" });
K.room(-6, -40, 6, -30, { h: 3.4, mat: "white", roofMat: "steel", doors: { z1: [[5, 7]], x0: [[3, 5]], x1: [[3, 5]] }, windows: { z1: [[1.5, 4], [8, 10.5]] } });
K.palace("lantern", 0, -28.4, { h: 3.2 });
K.container(-6, 30, 0, "orange").crate(6, 31, 1.2).stack(8, 34);
K.lamp(-13, -2, { h: 7, color: "#ffc070" }).lamp(13, 2, { h: 7, color: "#ffc070" }).lamp(3, 18, { h: 7, color: "#ffc070" });
for (const [x, z, r] of [[0, -18, 0], [0, 18, Math.PI], [-12, -30, E], [12, 30, -E], [7, -10, -E], [-7, 12, E]]) K.spawn("ffa", x, z, r);
K.site("A", 36, -27, 3.6).site("B", 34, -10, 3.4);
K.flag("A", -36, 0).flag("B", 0, 16).flag("C", 36, 0);
K.hill(0, 16).hill(-30, -27).hill(0, -18).hill(30, 22).hill(0, 1);
K.lane(0, -27).lane(0, 2).lane(0, 26);

export default K.done();
