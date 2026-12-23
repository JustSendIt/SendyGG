// How surfing feels, in one place: the numbers Send Surfing's rider (surfing/rider.js), its camera and its spray use, and
// Sendy Universe's surfboard with them (meta/surf/board.js, meta/surf/index.js). Change a number here and both change.
// (pure data and small sums: no three.js, no DOM; the server's NPC surfers ride with it too)
export const FEEL = {
  // --- the rail: how the board leans into a turn and how fast it comes round
  leanIn: 9, // 1/s: how fast you roll onto the rail ...
  leanOut: 6.5, // ... and back off it (slower: a turn draws out)
  turn: 1.15, // rad/s of turn at a crawl with the rail fully in ...
  turnV: 0.2, // ... and this much more per m/s
  turnMax: 3.9, // rad/s at most
  whip: 0.85, // held hard over, a turn tightens by this share more ...
  whipT: 0.55, // ... in this long (s): a carve, then a snap
  scrub: 0.17, // 1/s of speed a full-lean turn costs
  // --- speed
  drag: 0.035, // 1/s
  drag2: 0.027, // 1/m
  pump: 2.3, // m/s² pumping (W, the stick forward)
  squeeze: 2.1, // m/s a loaded bottom turn gives back as you come off the rail
  stall: 1.25, // 1/s: a hand in the face, the tail sunk (S)
  tubeDrag: 2.2, // m/s² the tube holds you back, more each second you stay
  // --- the air
  airMin: 3.1, // m/s up the face at the lip to leave it
  pop: 2.1, // m/s more from the jump
  spin: 8.2, // rad/s of spin in the air
  tuck: 1.35, // × as fast with a grab
  land: 0.95, // rad off your line that still lands clean
  landMax: 1.6, // ... and that lands at all
  // --- the camera: low and close behind, wider and closer to the water the faster you go, leaning with you
  cam: { back: 4.6, up: 0.95, out: 3.5, ahead: 2.6, fov: 64, fovV: 1.15, fovMax: 80, lag: 5.5, turnLag: 3.2, roll: 0.2, tubeBack: 3.6, tubeFov: 84, shake: 0.05 },
  // --- the spray off the rail: drops a second at full lean per m/s, how fast they leave, how long they hang
  spray: { rate: 26, speed: 0.62, up: 0.55, life: 0.95 },
};
/** The rail's lean this frame, eased toward `want` (−1 … 1). */
export const railLean = (lean, want, dt, F = FEEL) => lean + (want - lean) * (1 - Math.exp(-dt * (Math.abs(want) > Math.abs(lean) || want * lean < 0 ? F.leanIn : F.leanOut)));
/** How fast a board at V m/s comes round (rad/s) with the rail at `lean`, held over for `held` s. */
export const railTurn = (lean, V, held = 0, F = FEEL) => lean * Math.min(F.turnMax, F.turn + F.turnV * V) * (1 + F.whip * Math.min(1, held / F.whipT));
