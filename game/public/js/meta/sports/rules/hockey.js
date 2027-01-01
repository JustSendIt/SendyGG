// Send Hockey (pure): ice hockey's rink (60 × 26 m, 8.5 m corners, boards all round, the nets 4 m in from the ends
// with play behind them), 6 a side as the professionals play it, a goalie and five skaters, three 3-minute periods, face-offs at centre ice, then
// 2 minutes of sudden-death overtime and a shootout. Skaters glide (ice: slow to start, slow to stop), a stick's reach
// takes the puck, C body-checks it loose. Offside at the blue lines (the puck goes into the zone first) and icing (a dump
// from your own half over the far goal line untouched) are face-offs; no penalties or power plays (an arcade call). The
// engine is goalgame.js.
import { G, clamp } from "../core.js";
import { goalGame, rinkSdf } from "./goalgame.js";

export const SPORT = {
  id: "hockey", name: "Send Hockey", emoji: "🏒", sizes: [6, 6], real: 6, minutes: 12, draws: false,
  blurb: "Six a side on the ice, three 3-minute periods, overtime and a shootout",
  help: { A: "Shoot (hold for a slapshot) · Poke check", B: "Pass · Switch player", C: "Body check", RUN: "Skate hard" },
};
const RINK = { L: 60, W: 26, goalW: 1.83, goalH: 1.22, goalZ: 26, rc: 8.5, box: [3.6, 1.8] };
const NET = 1.0; // the net's depth behind the line
const game = goalGame({
  id: "hockey", sizes: [1, 6], field: () => ({ ...RINK }), keeperFrom: 2, duelKeeper: true, blueLine: 7.62, icing: true, postR: 0.03, longShots: 0.3, periods: 3, periodS: 180, otS: 120, shootout: true,
  ball: { r: 0.03, g: G, drag: 0.004, rest: 0.15, grip: 0.95, roll: 0.12, stick: 0.8 },
  spec: { walk: 5.5, run: 10, accel: 2.6, decel: 1.2, turn: 6 },
  reach: 1.1, reachY: 0.6, gap: 1.0, shot: [16, 38], pass: [9, 26, 0.6], chargeS: 0.8, lob: false, curl: false, outs: false, check: true, puck: true,
  hand: { arm: 3.2, base: 5, k: 3.1, shot: 4.6, far: 34 }, // (by hand: how far off a blade reaches; the puck's speed off a swing; how fast one is a shot, and from how far)
  circle: 4.5, range: 17, boxW: 3.6, boxDepth: 1.8, gkReach: 1.1, save: { rookie: 0.8, pro: 0.88, legend: 0.93 }, catchBelow: 14, goals: 5.5,
  lift: (power, d, chip) => (power > 0.8 ? (power - 0.8) * 4 : 0.25) + chip * 1.2,
  keepIn(S, a) {
    const [d, nx, nz] = rinkSdf(RINK.W / 2, RINK.L / 2, RINK.rc, a.x, a.z);
    if (d > -0.6) {
      a.x -= nx * (d + 0.6);
      a.z -= nz * (d + 0.6);
      const vn = a.vx * nx + a.vz * nz;
      if (vn > 0) (a.vx -= vn * nx * 1.3), (a.vz -= vn * nz * 1.3);
    }
  },
  // the boards bounce the puck back (a little slower), and the nets' sides and backs are solid
  walls(S, b, was) {
    const [d, nx, nz] = rinkSdf(RINK.W / 2, RINK.L / 2, RINK.rc, b.x, b.z);
    if (d > 0.4) return S.restartAt?.(S, "faceoff", 1 - Math.max(0, S.lastSide), Math.sign(b.x || 1) * 6.7, Math.sign(b.z || 1) * 20); // over the glass: a face-off at the nearest dot
    if (d > -b.r && b.y < 2.4) {
      b.x -= nx * (d + 0.03);
      b.z -= nz * (d + 0.03);
      const vn = b.vx * nx + b.vz * nz;
      if (vn > 0) (b.vx -= 1.7 * vn * nx), (b.vz -= 1.7 * vn * nz);
      S.events.push({ e: "boards" });
    }
    for (const gz of [RINK.goalZ, -RINK.goalZ]) {
      const s = Math.sign(gz), inBox = (p) => Math.abs(p.x) < RINK.goalW / 2 + 0.05 && (p.z - gz) * s > -0.02 && (p.z - gz) * s < NET && p.y < RINK.goalH;
      if (!inBox(b) || inBox(was)) continue;
      if ((was.z - gz) * s >= NET) (b.z = gz + s * (NET + 0.05)), (b.vz = Math.abs(b.vz) * s * 0.4);
      else if (Math.abs(was.x) >= RINK.goalW / 2) (b.x = Math.sign(was.x) * (RINK.goalW / 2 + 0.08)), (b.vx = -b.vx * 0.4);
    }
  },
});
export const { create, wake, step, snap, result, liveP, dirOf, goalZ, calls, call, mouth, offStroke, BALL, HAND } = game;
export const field = () => RINK;
