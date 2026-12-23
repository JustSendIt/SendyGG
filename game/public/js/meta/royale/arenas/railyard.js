// Rail Yard: a freight yard in the rain at dusk. Lines of boxcars and tank cars on the tracks (gaps between them to
// slip through, a ladder up onto a boxcar's roof), the signal box on its stilts, a long goods shed with loading docks,
// the turntable's pit in the middle with the old roundhouse wall behind. The signal box's lamp is a crystal lantern on
// a gilt post. The charge's sites: A at the east goods shed's dock, B by the east tank cars.
import { kit } from "./kit.js";

const K = kit({
  id: "railyard", name: "Rail Yard", size: [124, 84],
  blurb: "Boxcars in the rain: slip between them or climb on top.",
  look: { time: "dusk", ground: "gravel", rain: true, skyline: { mat: "brick", h: [8, 18], gap: 8 } },
});
K.edge({ h: 6, mat: "brick" });
const E = Math.PI / 2;
const boxcar = (K, x, z, mat, len = 12) => K.box(x - len / 2, z - 1.5, x + len / 2, z + 1.5, 0.9, 4.2, mat).box(x - len / 2 + 1, z - 1.2, x + len / 2 - 1, z + 1.2, 0, 0.9, "black");
const tank = (K, x, z, mat = "black") => K.box(x - 6, z - 1.4, x + 6, z + 1.4, 1.0, 3.8, mat).box(x - 5, z - 1.1, x + 5, z + 1.1, 0, 1.0, "black");

K.both((K) => {
  // the spawn (x -62…-52): the yard office's car park, a fence with three gates
  K.wall(-52, -42, -52, -16, { h: 2.4, t: 0.12, mat: "steel", gaps: [[20, 24, 2.4]] });
  K.wall(-52, 16, -52, 42, { h: 2.4, t: 0.12, mat: "steel", gaps: [[2, 6, 2.4]] });
  K.room(-62, -12, -56, -6, { h: 3, mat: "brick", roofMat: "steel", doors: { x1: [[2, 3.6]] }, windows: { z1: [[2, 4]] } });
  K.car(-58, 9, 0, "blue");
  for (const [x, z] of [[-58, -2], [-58, 2], [-55, -4], [-55, 0], [-55, 4], [-60.5, 4], [-60.5, -2], [-54, 9], [-54, -9], [-57, 13]]) K.spawn(0, x, z, E);
  K.base(0, -57, 0);
  // the north: the goods shed (x -48…-24, z -42…-30) with its loading dock (a 1.2 m platform) on the yard side
  K.room(-48, -42, -24, -32, { h: 5, mat: "brick", roofMat: "steel", doors: { z1: [[3, 7, 3.4], [15, 19, 3.4]], x1: [[3, 5]] }, windows: { x0: [[3, 7, 4, 2.4]] } });
  K.box(-48, -32, -24, -29, 0, 1.2, "concrete");
  K.stairs(-46, -29 + K.run(0, 1.2), "-z", { w: 1.6, to: 1.2, mat: "concrete" }).stairs(-26, -29 + K.run(0, 1.2), "-z", { w: 1.6, to: 1.2, mat: "concrete" });
  K.crate(-36, -30.5, 1.2, { y: 1.2 }).crate(-30, -31, 1.0, { y: 1.2 }).stack(-42, -38).crate(-28, -38, 1.2);
  // the tracks: three lines east–west (z -20, -8, 8, 20 on this side), cars on them with gaps
  boxcar(K, -40, -20, "red"); boxcar(K, -24, -20, "rust", 10);
  tank(K, -44, -8); boxcar(K, -27, -8, "blue", 10);
  boxcar(K, -42, 8, "green"); tank(K, -26, 8, "rust");
  boxcar(K, -36, 20, "yellow", 14);
  // a ladder up onto the yellow boxcar's roof (steps up its west end)
  K.stairs(-43 - K.run(0, 4.2), 20, "+x", { w: 1.2, to: 4.2, mat: "steel" });
  // the south: sleepers stacked, a crane's base, the scrap heap
  K.box(-48, 28, -42, 31, 0, 1.3, "darkwood").box(-34, 30, -30, 34, 0, 2.6, "yellow").box(-24, 27, -19, 31, 0, 1.6, "rust");
  K.box(-62, 36, -14, 42, 0, 5, "brick");
  K.lamp(-50, -26, { h: 6, color: "#ffc070" }).lamp(-20, 14, { h: 6, color: "#ffc070" }).lamp(-46, 26, { h: 6, color: "#ffc070" });
  for (const [x, z, r] of [[-58, -30, E], [-58, 30, E], [-36, -26, E], [-34, -14, E], [-34, 0, E], [-34, 14, E], [-40, 26, E], [-20, -36, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the turntable (a ring wall you can hide behind), the signal box (north), the roundhouse wall (south) ----
K.wall(-7, -7, 7, -7, { h: 1.0, t: 0.4, mat: "concrete", gaps: [[5, 9, 1]] });
K.wall(-7, 7, 7, 7, { h: 1.0, t: 0.4, mat: "concrete", gaps: [[5, 9, 1]] });
K.wall(-7, -7, -7, 7, { h: 1.0, t: 0.4, mat: "concrete", gaps: [[5, 9, 1]] });
K.wall(7, -7, 7, 7, { h: 1.0, t: 0.4, mat: "concrete", gaps: [[5, 9, 1]] });
K.box(-6, -1, 6, 1, 0, 0.5, "steel"); // (the turntable's bridge)
// the signal box: a room on stilts at 3 m, a stair up its west side
const SB = 3;
for (const [x, z] of [[-4, -30], [4, -30], [-4, -24], [4, -24]]) K.post(x, z, 0.2, 0, SB, "darkwood");
K.floor(-4.4, -30.4, 4.4, -23.6, SB, { mat: "planks" });
K.room(-4.4, -30.4, 4.4, -23.6, { y0: SB, h: 2.6, t: 0.15, mat: "darkwood", roofMat: "terracotta", doors: { x0: [[2.4, 4]] }, windows: { z1: [[1, 7.6, 2.3, 1.0]], x1: [[1, 5.6, 2.3, 1.0]], z0: [[1, 7.6, 2.3, 1.0]] } });
K.stairs(-4.4 - K.run(0, SB), -27, "+x", { w: 1.4, to: SB, mat: "darkwood" });
K.palace("lantern", 5.4, -22.6, { h: 6.2 });
K.box(-14, 34, 14, 42, 0, 5, "brick");
for (const x of [-10, -4, 2, 8]) K.box(x, 31, x + 3, 34, 0, 4, "brick"); // (the roundhouse's broken bays)
boxcar(K, 0, 20, "red", 10);
K.box(-12, -14, -9, -11, 0, 1.2, "crate").box(9, 11, 12, 14, 0, 1.2, "crate");
K.lamp(-12, -20, { h: 6, color: "#ffc070" }).lamp(12, 22, { h: 6, color: "#ffc070" });
for (const [x, z, r] of [[0, -14, 0], [0, 14, Math.PI], [-10, -34, E], [10, 28, -E], [-14, 2, E], [14, -2, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 36, -27, 3.6).site("B", 30, 2, 3.6);
K.flag("A", -36, 0).flag("B", 0, 0).flag("C", 36, 0);
K.hill(0, 0).hill(-36, -27).hill(0, 26).hill(36, -27).hill(0, -16);
K.lane(0, -36).lane(0, 0).lane(0, 26);

export default K.done();
