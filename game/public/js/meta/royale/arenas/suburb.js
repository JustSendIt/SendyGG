// Cul-de-Sac: a quiet suburban street on a summer morning. Houses with gardens round a turning circle (front doors,
// back doors, a garage you can run through, an upstairs room with a window over the street), fences and hedges between
// the back gardens, a playground and a pool in the middle of the block. The circle's fountain wears a crystal lantern on
// a gilt post. The charge's sites: A in the east house's garage, B in the east back garden by the paddling pool.
import { kit } from "./kit.js";

const K = kit({
  id: "suburb", name: "Cul-de-Sac", size: [118, 84],
  blurb: "Houses round a turning circle: run the gardens, hold the upstairs windows.",
  look: { time: "morning", ground: "grass", skyline: { mat: "terracotta", h: [5, 9], gap: 6 } },
});
K.edge({ h: 2.2, mat: "darkwood" }); // (the back fences)
const E = Math.PI / 2;

/** A house: two floors; doors front (z1, the street side) and back, stairs inside up its west wall, a room upstairs. */
function house(K, x0, z0, x1, z1, { mat = "plaster", roof = "terracotta" } = {}) {
  const F = 3.0, R = K.run(0, F), w = x1 - x0;
  K.room(x0, z0, x1, z1, { h: F, mat, roof: false, doors: { z1: [[w / 2 - 0.8, w / 2 + 0.8]], z0: [[w - 3, w - 1.6]], x1: [[2, 3.4]] }, windows: { z1: [[1, 3], [w - 3, w - 1]], x0: [[3, 5]] } });
  K.stairs(x0 + 1.0, z0 + 0.4 + R, "-z", { w: 1.2, to: F, mat: "darkwood" });
  K.floor(x0 + 1.6, z0, x1, z1, F, { mat: "planks" });
  K.floor(x0, z0 + 0.4 + R, x0 + 1.6, z1, F, { mat: "planks" });
  K.room(x0, z0, x1, z1, { y0: F, h: 2.7, mat, roofMat: roof, windows: { z1: [[1.5, 3.5, 2.1, 0.9], [w - 3.5, w - 1.5, 2.1, 0.9]], z0: [[w / 2 - 1, w / 2 + 1, 2.1, 0.9]], x1: [[2, 4, 2.1, 0.9]] } });
  K.box(x1 - 3.6, z0 + 3.4, x1 - 1.4, z0 + 4.6, 0, 0.9, "white"); // (the kitchen's island)
  return K;
}

K.both((K) => {
  // the spawn (x -59…-49): the far end of the road in, a van and a hedge
  K.box(-50, -14, -49, -6, 0, 1.6, "moss").box(-50, 6, -49, 14, 0, 1.6, "moss");
  K.truck(-56, -10, 0, "white");
  for (const [x, z] of [[-56, -4], [-56, 0], [-56, 4], [-53, -6], [-53, -2], [-53, 2], [-53, 6], [-58.5, 7], [-52, 10], [-58.5, -3]]) K.spawn(0, x, z, E);
  K.base(0, -55, 0);
  // the north houses (fronts face the street at z -12): two houses, a garage between, back gardens to the fence
  house(K, -46, -26, -36, -16, { mat: "white" });
  K.room(-34, -24, -28, -16, { h: 2.8, mat: "white", roofMat: "steel", doors: { z1: [[0.8, 5.2, 2.4]], z0: [[2, 4]] } }); // (the garage, through)
  K.car(-31, -20, 1, "red");
  house(K, -26, -26, -16, -16, { mat: "brick", roof: "copper" });
  // the back gardens: fences between, a shed, a trampoline frame, the hedge along the back
  for (const x of [-47, -35, -27]) K.box(x - 0.06, -41, x + 0.06, -27, 0, 1.8, "darkwood");
  K.box(-46, -41, -15, -40, 0, 1.8, "moss");
  K.room(-44, -38, -40, -34, { h: 2.4, mat: "darkwood", roofMat: "darkwood", doors: { x1: [[1, 2.4]] } });
  K.box(-24, -36, -20, -32, 1.0, 1.1, "black").box(-31, -33, -29, -31, 0, 0.8, "planks");
  // the street (z -12…12): parked cars, mailboxes, a bin day
  K.car(-40, -10, 0, "blue").car(-22, 10, 0, "green");
  for (const x of [-41, -21]) K.post(x, -13.4, 0.08, 0, 1.1, "white");
  K.box(-30.5, 12.8, -29.5, 13.6, 0, 1.1, "green").box(-29.2, 12.8, -28.2, 13.6, 0, 1.1, "blue");
  // the south houses (fronts face the street at z 12)
  house(K, -46, 16, -36, 26, { mat: "ochre" });
  K.box(-33, 18, -27, 24, 0, 1.2, "moss"); // (a hedge block)
  house(K, -26, 16, -16, 26, { mat: "plaster", roof: "terracotta" });
  for (const x of [-47, -35, -15]) K.box(x - 0.06, 27, x + 0.06, 41, 0, 1.8, "darkwood");
  K.box(-34, 32, -28, 36, 0, 0.6, "blue"); // (a paddling pool's wall)
  K.tree(-42, 34, { kind: "leafy", h: 7 }).tree(-20, 33, { kind: "leafy", h: 6 });
  for (const [x, z, r] of [[-56, -30, E], [-56, 30, E], [-41, -30, E], [-30, -6, E], [-30, 6, E], [-40, 32, E], [-21, -38, E], [-21, 30, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the turning circle and its island, the playground (north block), the pool (south block) ----
K.box(-4, -4, 4, 4, 0, 0.5, "stone");
K.column(0, 0, 0.6, 1.2, "marble");
K.palace("lantern", 0, 0, { h: 3.6 });
K.tree(-3, -3, { kind: "leafy", h: 6 }).tree(3, 3, { kind: "leafy", h: 6 });
K.car(-8, 10, 0, "white").car(9, -10, 0, "orange");
// the playground: a climbing frame with a deck at 1.8 m, a slide, swings' frame
K.box(-4, -30, 4, -26, 1.65, 1.8, "planks");
for (const [x, z] of [[-4, -30], [4, -30], [-4, -26], [4, -26]]) K.post(x, z, 0.12, 0, 3, "darkwood");
K.stairs(-4 - K.run(0, 1.8), -28, "+x", { w: 1.2, to: 1.8, mat: "darkwood" });
K.box(4, -28.6, 9, -27.4, 0.4, 0.6, "red"); // (the slide)
K.box(-12, -40, 12, -38, 0, 1.8, "moss");
K.box(-12, -20, -8, -18, 0, 0.45, "darkwood").box(8, -20, 12, -18, 0, 0.45, "darkwood");
// the pool: its pool house and the deck
K.box(-8, 24, 8, 32, 0, 0.3, "tile");
K.room(-4, 34, 4, 40, { h: 2.8, mat: "white", roofMat: "steel", doors: { z0: [[3, 5]] }, windows: { x0: [[2, 4]], x1: [[2, 4]] } });
K.box(-12, 40, 12, 41.8, 0, 1.8, "moss");
for (const [x, z, r] of [[0, -14, 0], [0, 14, Math.PI], [-10, -33, E], [10, 36, -E], [-12, 2, E], [12, -2, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 31, -20, 3).site("B", 40, 36, 3.4);
K.flag("A", -31, 0).flag("B", 0, -22).flag("C", 31, 0);
K.hill(0, -22).hill(-31, -33).hill(0, 28).hill(31, 33).hill(0, 8);
K.lane(0, -34).lane(0, 8).lane(0, 33);

export default K.done();
