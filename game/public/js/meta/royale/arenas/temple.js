// Jungle Ruins: a temple city lost in the jungle, steamy afternoon. A stepped pyramid in the middle (climb its stairs
// for the view; a tunnel runs through its base), broken walls and fallen columns, a causeway over the moat in the
// north, vine-hung courts in the south. A crystal capstone crowns the pyramid on a gilt shrine. The charge's sites: A
// in the east sanctuary, B at the east well court.
import { kit } from "./kit.js";

const K = kit({
  id: "temple", name: "Jungle Ruins", size: [120, 84],
  blurb: "Climb the pyramid or take the tunnel under it: an old city in the trees.",
  look: { time: "afternoon", ground: "grass", lat: 18, skyline: { mat: "moss", h: [10, 24], gap: 0 } },
});
K.edge({ h: 9, mat: "moss" });
const E = Math.PI / 2;

K.both((K) => {
  // the spawn glade (x -60…-48): ruined walls round it
  K.wall(-60, -13, -48, -13, { h: 3, mat: "stone", t: 0.8, gaps: [[5, 9, 3]] });
  K.wall(-60, 13, -48, 13, { h: 3, mat: "stone", t: 0.8, gaps: [[5, 9, 3]] });
  K.wall(-48, -13, -48, 13, { h: 2.4, mat: "stone", t: 0.8, gaps: [[9, 17, 2.4]] });
  K.tree(-58, -10, { kind: "leafy", h: 9 }).tree(-58, 10, { kind: "leafy", h: 9 });
  for (const [x, z] of [[-55, -6], [-55, -3], [-55, 0], [-55, 3], [-55, 6], [-52, -8], [-52, 8], [-58, -3], [-58, 3], [-51, 0]]) K.spawn(0, x, z, E);
  K.base(0, -54, 0);
  // the north: the moat (a sunken channel would need a pit: it's a low wall and reeds instead) and the sanctuary
  K.room(-44, -38, -28, -26, { h: 4.2, t: 0.8, mat: "stone", roofMat: "moss", doors: { z1: [[3, 6], [10, 13]], x1: [[4, 7]] }, windows: { x0: [[4, 7, 2.4, 1.2]] } });
  K.column(-40, -32, 0.5, 4.2, "stone").column(-32, -32, 0.5, 4.2, "stone");
  K.box(-37.5, -36.6, -34.5, -35, 0, 1.0, "marble");
  K.low(-60, -22, -48, -22, { h: 1.1, t: 0.6, mat: "stone" });
  K.tree(-52, -30, { kind: "leafy", h: 10 }).tree(-22, -24, { kind: "leafy", h: 8 });
  K.box(-26, -42, -18, -34, 0, 6, "stone");
  // the middle band (z -16…16): fallen columns, a broken colonnade, a stair up a terrace
  for (const z of [-14, -7, 7, 14]) K.column(-34, z, 0.55, z % 14 ? 2.2 : 4.8, "stone");
  K.box(-30, -2, -22, -0.8, 0, 1.0, "stone"); // (a fallen column, lying)
  K.box(-46, -6, -40, 6, 0, 2.4, "stone"); // the terrace
  K.stairs(-40 + K.run(0, 2.4), 0, "-x", { w: 2.2, to: 2.4, mat: "stone" });
  K.low(-46, -6, -46, 6, { h: 1.0, t: 0.4, y0: 2.4, mat: "stone" });
  K.tree(-26, 10, { kind: "leafy", h: 8 }).tree(-38, -18, { kind: "leafy", h: 7 });
  // the south: the well court and its arches, a vine wall
  K.box(-40, 22, -32, 24, 0, 3.4, "moss").box(-40, 30, -32, 32, 0, 3.4, "moss");
  K.box(-37, 26, -35, 28, 0, 0.9, "stone"); // (the well)
  K.wall(-28, 18, -28, 36, { h: 3.2, t: 0.8, mat: "stone", gaps: [[4, 7], [12, 15]] });
  K.box(-60, 34, -14, 42, 0, 7, "moss");
  K.tree(-50, 26, { kind: "leafy", h: 9 }).tree(-20, 28, { kind: "leafy", h: 7 });
  K.box(-24, 20, -20, 22, 0, 1.2, "stone").box(-50, 18, -46, 20, 0, 1.0, "stone");
  for (const [x, z, r] of [[-56, -28, E], [-56, 26, E], [-36, -24, E], [-30, -10, E], [-44, 12, E], [-36, 20, E], [-22, 32, E], [-24, -30, E]]) K.spawn("ffa", x, z, r);
});

// ---- the middle: the pyramid (tiers of 2 m, stairs north and south, a tunnel through its base east–west) ----
for (const [i, h] of [[0, 2], [1, 4], [2, 6], [3, 8]]) {
  const r = 12 - i * 3.4; // (each ledge deeper than a flight's run)
  // the two bottom tiers leave the tunnel's way through (z -1.6…1.6, 2.8 m high): open to the sky where tier 0 runs out
  if (i < 2) K.box(-r, -r, r, -1.6, h - 2, h, "stone").box(-r, 1.6, r, r, h - 2, h, "stone");
  else K.box(-r, -r, r, r, h - 2, h, "stone");
  if (i === 1) K.box(-r, -1.6, r, 1.6, 2.8, h, "stone");
}
for (const s of [-1, 1]) for (let i = 0; i < 4; i++) K.stairs(0, s * (12 - i * 3.4 + K.run(0, 2)), s > 0 ? "-z" : "+z", { w: 3, from: i * 2, to: i * 2 + 2, mat: "stone" });
K.palace("lantern", 0, 0, { h: 9.6 });
K.box(-1, -1, 1, 1, 8, 9, "gold");
K.tree(-16, -16, { kind: "leafy", h: 10 }).tree(16, 16, { kind: "leafy", h: 10 }).tree(-16, 18, { kind: "leafy", h: 8 }).tree(16, -18, { kind: "leafy", h: 8 });
K.box(-6, -30, 6, -28, 0, 1.2, "stone").box(-6, 26, 6, 28, 0, 1.2, "stone");
K.column(-10, 26, 0.55, 3, "stone").column(10, -28, 0.55, 3, "stone");
K.box(-14, 34, 14, 42, 0, 6, "moss").box(-14, -42, 14, -36, 0, 5, "moss");
for (const [x, z, r] of [[0, -20, 0], [0, 20, Math.PI], [-12, -33, E], [12, 32, -E], [-16, 0, E], [16, 0, -E]]) K.spawn("ffa", x, z, r);
K.site("A", 36, -31, 3.4).site("B", 36, 27, 3.4);
K.flag("A", -36, 0).flag("B", 0, 0).flag("C", 36, 0);
K.hill(0, -20).hill(-36, 27).hill(0, 20).hill(36, -31).hill(0, 0);
K.lane(0, -33).lane(0, 0).lane(0, 31);

export default K.done();
