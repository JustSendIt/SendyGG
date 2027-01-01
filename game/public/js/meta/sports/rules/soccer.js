// Send Soccer (pure): football's real rules on a real pitch (105 × 68 m, 7.32 × 2.44 m goals), 11 a
// side as the professionals play it, a keeper and ten (a kept match of a smaller side has a smaller pitch), two 4-minute halves (ends changed at the break), throw-ins,
// corners and goal kicks, offside from seven a side up (the second-last defender's line when the pass is played), fouls
// (a missed tackle that takes the man) given as free kicks and as penalties in the box, the posts and the crossbar,
// then 2 minutes of golden goal; still level, it's a draw. No cards (an arcade call). The engine is goalgame.js.
import { G, clamp } from "../core.js";
import { goalGame } from "./goalgame.js";
export { gaugeOf, sweetSpot } from "./goalgame.js"; // (the shot meter: what the page draws is what the rules judge)

export const SPORT = {
  id: "soccer", name: "Send Soccer", emoji: "⚽", sizes: [11, 11], real: 11, minutes: 10, draws: true,
  blurb: "11 a side on a full pitch, two 4-minute halves, golden goal",
  help: { A: "Shoot: hold, let go in the green · Tackle", B: "Pass (hold: into space) · Switch, hold: chase", C: "Lob · Slide tackle", RUN: "Sprint" },
};
export function field(size) {
  if (size >= 9) return { L: 105, W: 68, goalW: 7.32, goalH: 2.44, goalZ: 52.5, box: [40.3, 16.5] };
  if (size >= 6) return { L: 75, W: 50, goalW: 6.4, goalH: 2.2, goalZ: 37.5, box: [30, 12] };
  return { L: 50, W: 32, goalW: 5, goalH: 2, goalZ: 25, box: [18, 8] };
}
const game = goalGame({
  id: "soccer", sizes: [1, 11], field, keeperFrom: 2, duelKeeper: true, offside: 7, fouls: true, postR: 0.06, longShots: 0.3, periods: 2, periodS: 240, otS: 120, shootout: false,
  pro: true, // (soccer's own controls and feel: goalgame.js)
  ball: { r: 0.11, g: G, drag: 0.012, rest: 0.55, grip: 0.8, roll: 0.45, stick: 0.8 },
  spec: { walk: 4.6, run: 8, accel: 6, decel: 7, turn: 11, thrust: [17, 8, 13] },
  reach: 0.7, reachY: 1.0, gap: 1.0, feet: 0.64, shot: [12, 30], pass: [7, 24, 0.55], chargeS: 0.9, lob: true, curl: true, outs: true, check: false,
  hand: { arm: 2.4, base: 5, k: 3.7, shot: 4.4, far: 38 }, // (by hand: a leg swings as your arm does. How far off; the ball's speed off a swing; how fast one is a shot, and from how far)
  circle: 9.15, range: 20, boxW: 40.3, boxDepth: 16.5, gkReach: 1.9, save: { rookie: 0.72, pro: 0.84, legend: 0.92 }, catchBelow: 17, goals: (size) => (size >= 9 ? 4 : size >= 6 ? 7 : 9),
  lift(power, d, chip) {
    const t = d / (12 + 18 * clamp(power, 0, 1)), y = 0.3 + 1.5 * power + (power > 1 ? (power - 1) * 6 : 0) + chip * 1.4;
    return (y - 0.11 + 0.5 * G * t * t) / t;
  },
  keepIn(S, a) {
    a.x = clamp(a.x, -S.F.W / 2 - 3, S.F.W / 2 + 3);
    a.z = clamp(a.z, -S.F.L / 2 - 3, S.F.L / 2 + 3);
  },
});
export const { create, wake, step, snap, result, liveP, dirOf, goalZ, calls, call, mouth, offStroke, offThrow, BALL, HAND } = game;
