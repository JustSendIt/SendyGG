// Glass Tower: an office floor thirty storeys up, late afternoon. Glass on every side, the city's towers outside.
// Rows of desks in the open plan, glass meeting rooms, a server room, the lift lobby in the middle, the kitchen and
// the copy room. The lift lobby's ceiling is a crystal lantern on gilt ribs. The charge's sites: A in the east desks,
// B in the east kitchen.
import { kit } from "./kit.js";

const K = kit({
  id: "tower", name: "Glass Tower", size: [104, 70],
  blurb: "An office floor thirty storeys up: desks, glass rooms and a long fall outside.",
  look: { time: "afternoon", ground: "asphalt", groundY: -96, indoor: 3.8, skyline: { mat: "glass", h: [10, 70], gap: 16 } },
});
const [W, D] = [104, 70], CEIL = 3.8;
K.box(-W / 2, -D / 2, W / 2, D / 2, -0.4, 0, "carpet"); // (the floor slab)
K.box(-W / 2, -D / 2, W / 2, D / 2, CEIL, CEIL + 0.4, "office"); // (the ceiling)
K.edge({ h: CEIL, mat: "glass" });
const E = Math.PI / 2;
const desk = (K, x, z, rot = 0) => (rot ? K.box(x - 0.4, z - 0.8, x + 0.4, z + 0.8, 0, 0.75, "white") : K.box(x - 0.8, z - 0.4, x + 0.8, z + 0.4, 0, 0.75, "white"));
const screen = (K, x0, z0, x1, z1) => K.box(x0, z0, x1, z1, 0, 1.3, "office"); // (a desk divider)

K.both((K) => {
  // the spawn end (x -52…-42): reception and the stair core's doors
  K.wall(-42, -35, -42, -8, { h: CEIL, mat: "plaster", t: 0.25, gaps: [[10, 13]] });
  K.wall(-42, 8, -42, 35, { h: CEIL, mat: "plaster", t: 0.25, gaps: [[14, 17]] });
  K.box(-47, -3, -45, 3, 0, 1.1, "marble"); // (the reception desk)
  for (const [x, z] of [[-49, -6], [-49, -2], [-49, 2], [-49, 6], [-44, -6], [-44, 6], [-50.5, -10], [-50.5, 10], [-46.5, -9], [-46.5, 9]]) K.spawn(0, x, z, E);
  K.base(0, -48, 0);
  // the north open plan (z -35…-14): rows of desks with dividers
  for (const x of [-38, -32, -26, -20]) {
    screen(K, x - 0.05, -32, x + 0.05, -24);
    for (const z of [-30.5, -27.5, -24.5]) desk(K, x - 1.2, z, 1).box(x - 2.5, z - 0.35, x - 1.9, z + 0.35, 0, 0.5, "black");
  }
  K.box(-41.6, -34.6, -36, -33.8, 0, 2, "darkwood"); // (filing)
  // the meeting rooms (glass) along the middle corridor's north side
  K.room(-38, -14, -30, -6, { h: CEIL, t: 0.1, mat: "glass", roof: false, doors: { z1: [[3, 5]], x0: [[2, 4]] } });
  K.box(-36, -12, -32, -8, 0, 0.75, "darkwood");
  K.room(-28, -14, -20, -6, { h: CEIL, t: 0.1, mat: "glass", roof: false, doors: { z1: [[3, 5]], x1: [[4, 6]] } });
  K.box(-26, -12, -22, -8, 0, 0.75, "darkwood");
  // the corridor (z -6…6): planters, a printer bay
  K.box(-40, 4, -37, 5.5, 0, 0.9, "moss").box(-24, -5.5, -21, -4, 0, 0.9, "moss");
  K.box(-30, 3.8, -27, 5.8, 0, 1.2, "white");
  // the south: the kitchen (x -40…-26, z 8…20) and the quiet room; the south open plan
  K.room(-40, 8, -26, 20, { h: CEIL, t: 0.2, mat: "plaster", roof: false, doors: { z0: [[2, 4], [10, 12]], x1: [[5, 7]] }, windows: { z0: [[5, 9, 2.4, 0.9]] } });
  K.box(-39.6, 17, -30, 19.6, 0, 0.95, "marble").box(-36, 11.5, -31, 13.5, 0, 0.95, "darkwood");
  for (const x of [-36, -28, -20]) {
    screen(K, x - 4, 26.95, x + 2, 27.05);
    for (const dx of [-3, 0]) (desk(K, x + dx, 25.6), desk(K, x + dx, 28.4));
  }
  K.box(-22, 9, -18, 13, 0, 1.0, "office"); // (a sofa block)
  for (const [x, z, r] of [[-38, -20, E], [-24, -20, E], [-34, 0, E], [-22, 2, E], [-33, 15.6, E], [-24, 23, E], [-40, 31, E], [-16, 30, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the lift lobby, the server room (north), the copy room (south) ----
K.room(-8, -8, 8, 8, { h: CEIL, t: 0.3, mat: "marble", roof: false, doors: { z0: [[6, 10]], z1: [[6, 10]], x0: [[5.5, 10.5]], x1: [[5.5, 10.5]] } });
for (const x of [-5, -1.5, 2]) K.box(x, -7.7, x + 2.6, -6.9, 0, CEIL, "steel"); // (the lifts' doors)
K.box(-3, 5.5, 3, 7.7, 0, CEIL, "steel");
K.palace("arcade", 0, 0, { w: 15.4, d: 15.4, y: CEIL - 0.2 });
K.box(-1.4, -1.4, 1.4, 1.4, 0, 1.0, "marble");
K.room(-10, -35, 10, -20, { h: CEIL, t: 0.2, mat: "plaster", roof: false, doors: { z1: [[3, 5], [15, 17]] }, windows: { z1: [[8, 12, 2.4, 1.0]] } });
for (const x of [-5, 0, 5]) K.box(x - 0.6, -32, x + 0.6, -24, 0, 2.1, "black");
K.room(-7, 20, 7, 30, { h: CEIL, t: 0.2, mat: "plaster", roof: false, doors: { z0: [[2, 4], [10, 12]], x0: [[4, 6]], x1: [[4, 6]] } });
K.box(-2.5, 24, 2.5, 26, 0, 1.2, "white");
for (const x of [-14, 14]) K.box(x - 1.5, -1.5, x + 1.5, 1.5, 0, 1.0, "moss");
for (const [x, z, r] of [[-12, 14, 0], [12, -14, 0], [-12, 22, 0], [12, 22, 1], [-14, -16, 1]]) desk(K, x, z, r);
for (let x = -44; x <= 44; x += 8) for (const z of [-28, -10, 10, 28]) K.light(x, CEIL - 0.03, z);
for (const [x, z, r] of [[0, -14, 0], [0, 14, Math.PI], [-14, -28, E], [14, 30, -E], [-12, 6, E], [12, -6, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 29, -28, 3.4).site("B", 29, 15, 3);
K.flag("A", -31, 0).flag("B", 0, -14).flag("C", 31, 0);
K.hill(0, 0).hill(-30, -20).hill(0, 24).hill(30, -2).hill(0, -27);
K.lane(0, -16).lane(0, 14).lane(0, 30);

export default K.done();
