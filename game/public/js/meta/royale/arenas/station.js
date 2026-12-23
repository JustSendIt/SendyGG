// Polar Station: a snowbound research station on a bright, cold morning. Prefab labs on stilts (stairs up, a crawl
// space under), fuel tanks, a radar mast, snowdrifts and parked snowcats. In the middle the station's greenhouse,
// glazed in crystal on a gilt frame, round the hydroponic beds. The charge's sites: A at the drill shed, B in the
// east lab's yard by the generators.
import { kit } from "./kit.js";

const K = kit({
  id: "station", name: "Polar Station", size: [118, 82],
  blurb: "Labs on stilts in the snow, a crystal greenhouse in the middle.",
  look: { time: "morning", ground: "snow", lat: 64, skyline: { mat: "snow", h: [6, 18], gap: 12 } },
});
K.edge({ h: 7, mat: "steel" });
const E = Math.PI / 2;

/** A prefab lab on stilts: a floor at y, walls with doors and windows, stairs to the door on its south side. */
function lab(K, x0, z0, x1, z1, { y = 1.2, doors = {}, windows = {}, stair = "z1", sx = 2 } = {}) {
  for (const [x, z] of [[x0 + 0.4, z0 + 0.4], [x1 - 0.4, z0 + 0.4], [x0 + 0.4, z1 - 0.4], [x1 - 0.4, z1 - 0.4], [(x0 + x1) / 2, z0 + 0.4], [(x0 + x1) / 2, z1 - 0.4]]) K.post(x, z, 0.14, 0, y, "steel");
  K.floor(x0, z0, x1, z1, y, { mat: "steel", t: 0.2 });
  K.room(x0, z0, x1, z1, { y0: y, h: 2.9, mat: "white", roofMat: "steel", doors, windows });
  const run = K.run(0, y);
  if (stair === "z1") K.stairs(x0 + sx, z1 + run, "-z", { w: 1.4, to: y, mat: "steel" });
  else if (stair === "z0") K.stairs(x0 + sx, z0 - run, "+z", { w: 1.4, to: y, mat: "steel" });
  return K;
}

K.both((K) => {
  // the spawn camp (x -59…-48): a windbreak of crates and drums, three ways out
  K.wall(-59, -12, -48, -12, { h: 2.4, mat: "orange", t: 0.2, gaps: [[6, 10, 2.4]] });
  K.wall(-59, 12, -48, 12, { h: 2.4, mat: "orange", t: 0.2, gaps: [[6, 10, 2.4]] });
  K.wall(-48, -12, -48, 12, { h: 2.4, mat: "orange", t: 0.2, gaps: [[9.5, 14.5, 2.4]] });
  K.truck(-56, -8.6, 0, "orange");
  for (const [x, z] of [[-55, -4], [-55, 0], [-55, 4], [-52, -6], [-52, -2], [-52, 2], [-52, 6], [-57.5, 8.5], [-50, 9.5], [-50, -9.5]]) K.spawn(0, x, z, E);
  K.base(0, -54, 0);
  // the north: the drill shed's lab and the fuel tanks
  lab(K, -44, -36, -30, -26, { doors: { z1: [[1.2, 2.8]], x1: [[3, 4.6]] }, windows: { z1: [[6, 9]], x0: [[3, 6]] }, sx: 2 });
  for (const x of [-56, -51]) K.post(x, -34, 2, 0, 3.4, "white");
  K.box(-58.5, -30.6, -48.5, -30.2, 0, 1.1, "steel");
  K.crate(-26, -30, 1.2).crate(-25.6, -28.8, 1.0).barrel(-40, -23, { mat: "red" }).barrel(-39.3, -22.6, { mat: "red" });
  K.box(-36, -22, -31, -20, 0, 1.4, "snow"); // (a drift)
  // the west lab (x -40…-26, z -10…2): on stilts, a crawl space under it
  lab(K, -40, -10, -26, 2, { doors: { z1: [[1.2, 2.8]], x1: [[5, 6.6]], z0: [[10, 11.6]] }, windows: { x0: [[3, 7]], z0: [[3, 6]], z1: [[8, 11]] } });
  K.box(-25.6, -6.4, -24, -2.6, 0, 1.2, "steel").stairs(-24, -4.5, "+x", { w: 1.6, from: 0, to: 1.2, mat: "steel" }); // (the east door's landing, a short flight)
  K.box(-38, -9.6, -36.6, -8.2, 1.2, 2.2, "crate"); // (a crate inside)
  K.car(-20, -14, 1, "red");
  // the south: snowcats, drifts, the radio hut
  K.truck(-42, 20, 0, "red").truck(-32, 30, 0, "yellow");
  K.room(-24, 14, -17, 22, { h: 2.8, mat: "white", roofMat: "steel", doors: { x1: [[2, 3.6]], x0: [[5, 6.6]] }, windows: { z0: [[2, 5]] } });
  K.box(-50, 22, -46, 25, 0, 1.2, "snow").box(-28, 22, -25, 24, 0, 1.0, "snow").box(-46, 6, -43, 8, 0, 1.3, "snow");
  K.stack(-38, 10).crate(-18, 32, 1.2);
  K.box(-59, 34, -14, 41, 0, 3.2, "snow");
  for (const [x, z, r] of [[-56, -26, E], [-55, 22, E], [-33, -18, E], [-33, -14, E], [-44, 11, E], [-30, 18, E], [-46, 32, E], [-20, 26, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the radar mast's yard (north), the greenhouse, the generators' lane (south) ----
K.post(0, -33, 0.5, 0, 16, "steel");
K.box(-8, -40, 8, -36, 0, 3, "white").box(-8, -36, -6, -32, 0, 1.2, "crate").box(6, -36, 8, -32, 0, 1.2, "crate");
K.box(-12, -26, -9, -23, 0, 1.3, "snow").box(9, -27, 12, -24, 0, 1.3, "snow");
// the greenhouse: a glazed hall, doors on all four sides, beds inside
K.wall(-10, -12, 10, -12, { h: 4, t: 0.12, mat: "glass", gaps: [[8, 12, 2.6]] });
K.wall(-10, 12, 10, 12, { h: 4, t: 0.12, mat: "glass", gaps: [[8, 12, 2.6]] });
K.wall(-10, -12, -10, 12, { h: 4, t: 0.12, mat: "glass", gaps: [[10, 14, 2.6]] });
K.wall(10, -12, 10, 12, { h: 4, t: 0.12, mat: "glass", gaps: [[10, 14, 2.6]] });
for (const [x, z] of [[-10, -12], [10, -12], [-10, 12], [10, 12], [0, -12], [0, 12], [-10, 0], [10, 0]]) K.column(x, z, 0.14, 4, "gold");
K.box(-10.2, -12.2, 10.2, 12.2, 4, 4.1, "crystal");
K.palace("arcade", 0, 0, { w: 20.4, d: 24.4, y: 4.1 });
for (const [x0, z0] of [[-7.5, -9], [3.5, -9], [-7.5, 5.5], [3.5, 5.5]]) K.box(x0, z0, x0 + 4, z0 + 3.5, 0, 0.9, "dirt");
K.box(-1, -4, 1, 4, 0, 0.9, "dirt");
K.lamp(-12, 14, { h: 4 }).lamp(12, -14, { h: 4 });
// the generators' lane
K.box(-6, 22, -1, 26, 0, 2.2, "yellow").box(1, 26, 6, 30, 0, 2.2, "yellow");
K.box(-12, 34, 12, 41, 0, 3, "snow");
K.truck(-8, 31, 0, "white");
for (const [x, z, r] of [[0, -20, 0], [0, 19, Math.PI], [-3, -29, E], [4, 23, -E], [-14, -6, E], [14, 6, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 37, -24, 3.6).site("B", 30, 22, 3.8);
K.flag("A", -33, 12).flag("B", 0, 0).flag("C", 33, 12);
K.hill(0, -28).hill(-21, 26).hill(0, 0).hill(21, 26).hill(0, 20);
K.lane(0, -29).lane(0, -1).lane(0, 18);

export default K.done();
