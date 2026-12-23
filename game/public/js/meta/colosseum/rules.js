// The Send Colosseum's rules and shape, shared by the page (js/meta/colosseum/) and the server (game/meta/colosseum.mjs,
// realm.mjs's open pit): pure, no three.js, Node tests import it.
//
// The stadium (UNIVERSE.md §4 "The Send Colosseum"): an elliptical amphitheatre in a land of its own (/colosseum), its
// long axis east–west. The sand is an ellipse `SAND` (semi-axes a × b metres round `CENTER`); the podium wall rings it
// PODIUM.h high; the stands rise behind in tiers (`TIERS`); the facade's four storeys close it at `OUTER`.
//
// A fight: a party (six letters, one code space with Send Sports and Send Golf) picks a mode and a number of rounds:
// - duel: two fighters, one on one;
// - ffa: free-for-all, up to eight, the last one standing takes the round;
// - teams: two teams (Lime and Magenta) of up to four, the last team standing takes the round.
// A round: COUNT_MS on the trapdoors (no blows), then the fight, ROUND_MS at most; a round nobody finishes goes to the
// most health left. The match goes to the first to win `need(rounds)` rounds, else after its rounds the most round
// wins (then knockouts, then damage); a tie is a draw.

export const CENTER = { x: 120, z: 120 };
export const LAND_SIZE = [240, 240];
export const SAND = { a: 24, b: 16 };
export const PODIUM = { h: 3.6, t: 1.2 };
export const TIERS = { first: 4.2, n: 10, depth: 0.9, rise: 0.5 }; // the walkable lower stands, from the sand's edge out
export const OUTER = { off: 30, h: 27 }; // the facade: this far out from the sand's edge, this tall
export const GATES = { e: { ang: 0 }, w: { ang: Math.PI } }; // the two great gates (the long axis' ends), into the tunnels
export const MODES = {
  duel: { name: "Duel", icon: "⚔️", min: 2, max: 2, teams: false, blurb: "One on one" },
  ffa: { name: "Free-for-all", icon: "🔥", min: 2, max: 8, teams: false, blurb: "Everyone for themselves, last one standing" },
  teams: { name: "Team fight", icon: "🛡️", min: 2, max: 8, teams: true, blurb: "Lime against White, last team standing" },
};
export const MODE_IDS = Object.keys(MODES);
export const ROUNDS = [1, 3, 5];
export const TEAMS = [
  { id: 0, name: "Lime", color: "#9ee81f" },
  { id: 1, name: "White", color: "#f4f6f0" },
];
export const COUNT_MS = 4000; // on the trapdoors before the gong
export const ROUND_MS = 90_000; // a round's longest
export const BREAK_MS = 5000; // the round's result before the next
/** Game XP for a party's match (install.js; state.js gainXP, as quirks and rings give it; never Send Power): the first perDay a day. */
export const FIGHT_XP = { played: 20, won: 30, ko: 5, perDay: 6 };
export const FIGHT = { melee: 5, spell: 20, gapMs: 150, freshMs: 5000, capMult: 8, floor: 0.25, maxY: 2.5, fledMs: 3000 }; // (maxY: a jump's aerial cut still counts; the stands start at 3.6 m)

/** The rounds a match needs to be won (best of n). */
export const need = (rounds) => Math.floor(rounds / 2) + 1;

/** (x, z) in the sand's ellipse, `pad` metres in from its edge (a negative pad: past it). */
export function inSand(x, z, pad = 0) {
  const dx = x - CENTER.x, dz = z - CENTER.z, a = SAND.a - pad, b = SAND.b - pad;
  return a > 0 && b > 0 && (dx * dx) / (a * a) + (dz * dz) / (b * b) < 1;
}
/** A fighter down in the sand (not up in the stands, nor flying over it). */
export const onSand = (x, z, y = 0) => inSand(x, z) && y < FIGHT.maxY;

/** A point on the ellipse `off` metres out from the sand's edge at angle `ang` (0 east, π/2 south): [x, z]. */
export function ring(ang, off = 0) {
  return [CENTER.x + Math.cos(ang) * (SAND.a + off), CENTER.z + Math.sin(ang) * (SAND.b + off)];
}

/**
 * The trapdoors the fighters rise from, n of them (the hypogeum's lifts): two face to face for a duel, a ring for a
 * free-for-all, each team's on its own half (Lime west, Magenta east). → [[x, z, yaw facing the middle]]
 */
export function pads(n, teams = null) {
  const out = [];
  const face = (x, z) => Math.atan2(CENTER.x - x, CENTER.z - z);
  if (teams) {
    for (const [i, t] of teams.entries()) {
      const k = teams.filter((u) => u === t).length, j = teams.slice(0, i).filter((u) => u === t).length;
      const x = CENTER.x + (t === 0 ? -1 : 1) * SAND.a * 0.55, z = CENTER.z + (k > 1 ? (j / (k - 1) - 0.5) * SAND.b * 0.9 : 0);
      out.push([x, z, face(x, z)]);
    }
    return out;
  }
  for (let i = 0; i < n; i++) {
    const ang = Math.PI + (i / n) * Math.PI * 2, x = CENTER.x + Math.cos(ang) * SAND.a * 0.6, z = CENTER.z + Math.sin(ang) * SAND.b * 0.6;
    out.push([x, z, face(x, z)]);
  }
  return out;
}
/** Every trapdoor the sand has (drawn whether a fight uses it or not): the ring of eight, and each team's four. */
export function allPads() {
  const seen = [];
  for (const p of [...pads(8), ...pads(8, [0, 0, 0, 0, 1, 1, 1, 1])]) if (!seen.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 2.5)) seen.push(p);
  return seen;
}

/**
 * Where a watcher sits: a spot on the lowest tiers, spread all round the stands (the golden angle), clear of the two
 * great gates (east, west) and the two boxes under their awnings (north, south). → [x, y, z, yaw]
 */
export function seat(i) {
  let ang = ((i * 0.6180339887) % 1) * Math.PI * 2;
  const near = (a, b, w) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < w;
  for (const [c, w] of [[0, 0.32], [Math.PI, 0.32], [Math.PI / 2, 0.2], [-Math.PI / 2, 0.2]]) if (near(ang, c, w)) ang = c + (ang >= c ? w : -w) * 1.05;
  const off = TIERS.first + 0.45 + (i % 3) * TIERS.depth;
  const [x, z] = ring(ang, off);
  return [x, PODIUM.h + (1 + (i % 3)) * TIERS.rise, z, Math.atan2(CENTER.x - x, CENTER.z - z)];
}

/**
 * Who is still in a round: the fighters standing, by side (a team, or each fighter their own side). → the sides with
 * anyone standing.
 */
export function sidesStanding(fighters, teams) {
  const s = new Set();
  for (const f of fighters) if (f.alive) s.add(teams ? `t${f.team}` : `f${f.key}`);
  return [...s];
}

/**
 * A round's winner: the one side left standing; at the bell (`timeUp`), the side with the most health left (a team:
 * its fighters' shares added up). → "t0" | "t1" | "f<key>" | "draw" | null (not over)
 */
export function roundWinner(fighters, teams, timeUp = false) {
  const left = sidesStanding(fighters, teams);
  if (left.length === 1) return left[0];
  if (!left.length) return "draw";
  if (!timeUp) return null;
  const share = new Map();
  for (const f of fighters) {
    if (!f.alive) continue;
    const k = teams ? `t${f.team}` : `f${f.key}`;
    share.set(k, (share.get(k) ?? 0) + Math.max(0, f.hp) / Math.max(1, f.mhp));
  }
  const best = [...share.entries()].sort((a, b) => b[1] - a[1]);
  return best.length > 1 && Math.abs(best[0][1] - best[1][1]) < 0.01 ? "draw" : best[0][0];
}

/**
 * The match's winner from the round wins so far, or null while it goes on. `wins`: side → rounds won; `played`;
 * `rounds` (best of); `tally`: side → { kos, dmg } for a tie after the last round.
 */
export function matchWinner(wins, played, rounds, tally = {}) {
  const sides = Object.keys(wins);
  const top = sides.find((s) => wins[s] >= need(rounds));
  if (top) return top;
  if (played < rounds) return null;
  const rank = (s) => [wins[s] ?? 0, tally[s]?.kos ?? 0, tally[s]?.dmg ?? 0];
  const sorted = sides.sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  });
  if (!sorted.length) return "draw";
  const [a, b] = [rank(sorted[0]), sorted[1] ? rank(sorted[1]) : [-1, -1, -1]];
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] ? "draw" : sorted[0];
}
