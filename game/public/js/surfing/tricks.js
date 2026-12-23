// What a wave is worth in Send Surfing: the moves the judges count, and a wave's score out of 10. Pure (no three.js, no
// DOM): the page scores your wave as you ride it, and the server scores the same list again before it counts
// (game/meta/surfing.mjs), so a page can't make a wave up.
import { round2 } from "../helpers.js";

/** Each move: its name, its points (× 0.6 to 1.4 by how well it's done, q 0–1), and the least time it takes (s). */
export const MOVES = {
  drop: { name: "Perfect drop", pts: 0.6, secs: 0.3 },
  bottom: { name: "Bottom turn", pts: 0.3, secs: 0.35 },
  carve: { name: "Carve", pts: 0.5, secs: 0.35 },
  snap: { name: "Snap", pts: 1.1, secs: 0.3 },
  smack: { name: "Lip smack", pts: 1.6, secs: 0.3 },
  cutback: { name: "Cutback", pts: 1.4, secs: 0.5 },
  round: { name: "Roundhouse cutback", pts: 2.2, secs: 0.8 },
  carve360: { name: "Carving 360", pts: 2.4, secs: 0.8 },
  floater: { name: "Floater", pts: 1.4, secs: 0.4 },
  air: { name: "Air", pts: 1.5, secs: 0.45, air: true },
  air180: { name: "Air reverse", pts: 2.1, secs: 0.5, air: true },
  air360: { name: "Air 360", pts: 3, secs: 0.55, air: true },
  air540: { name: "Air 540", pts: 4, secs: 0.7, air: true },
  air720: { name: "Air 720", pts: 5.2, secs: 0.85, air: true },
  flip: { name: "Backflip", pts: 4.2, secs: 0.7, air: true },
  grab: { name: "Grab", pts: 0.8, secs: 0, air: true },
  tube: { name: "Tube", pts: 8, secs: 0.5 }, // (q: its seconds out of TUBE_MAX)
  spit: { name: "Spat out", pts: 1.3, secs: 0 },
  claw: { name: "Hand drag", pts: 0.5, secs: 0 },
};
export const MOVE_IDS = Object.keys(MOVES);
export const TUBE_MAX = 7; // s of tube that q = 1 is
const AGAIN = [1, 0.7, 0.45, 0.28, 0.18, 0.1]; // the same move again on one wave is worth less ...
const NEXT = 0.82; // ... and so is each move after your best: a wave is judged on its big moments
const K = 13.5; // points for a wave of 6.3

/** A list of moves [{ id, q }] → { pts, score (0–10), tube (s), airs: [each air's score out of 10, best first] }. */
export function scoreWave(list) {
  const seen = {}, airs = [], all = [];
  let tube = 0, kinds = 0, air = null;
  for (const m of list) {
    const M = MOVES[m.id];
    if (!M) continue;
    const n = seen[m.id] ?? 0, q = Math.max(0, Math.min(1, m.q ?? 0.5));
    seen[m.id] = n + 1;
    if (!n) kinds++;
    const base = m.id === "tube" ? M.pts * q : M.pts * (0.6 + 0.8 * q);
    all.push(base * (AGAIN[n] ?? 0.05));
    if (m.id === "tube") tube += q * TUBE_MAX;
    if (m.id === "grab") air && (air.p += base);
    else if (M.air) airs.push((air = { p: base }));
  }
  let pts = 0, k = 1;
  for (const p of all.sort((a, b) => b - a)) (pts += p * k), (k *= NEXT);
  pts *= 1 + 0.035 * Math.max(0, kinds - 1); // (a wave with a bit of everything)
  return { pts: round2(pts), score: round2(10 * (1 - Math.exp(-pts / K))), tube: round2(tube), airs: airs.map((a) => round2(10 * (1 - Math.exp(-a.p / 3.4)))).sort((a, b) => b - a) };
}
/**
 * The server's look at a wave a page says it rode: { ok, why, score, tube, airs, best (its best move's name) }.
 * list: [[id, q, t (s into the ride)], …]; secs: how long the server saw it on that wave.
 */
export function checkWave(list, secs) {
  const no = (why) => ({ ok: false, why });
  if (!Array.isArray(list) || list.length > 120) return no("not a wave");
  if (!Number.isFinite(secs) || secs < 0) return no("no time");
  let last = -1, busy = 0;
  const moves = [];
  for (const m of list) {
    if (!Array.isArray(m) || m.length !== 3) return no("not a move");
    const [id, q, t] = m;
    if (!Object.hasOwn(MOVES, id) || !Number.isFinite(q) || q < 0 || q > 1 || !Number.isFinite(t) || t < 0) return no("not a move");
    if (t < last - 0.01) return no("out of order");
    if (t > secs + 1.5) return no("longer than the ride");
    busy += id === "tube" ? q * TUBE_MAX : MOVES[id].secs;
    last = t;
    moves.push({ id, q });
  }
  if (busy > secs + 1.5) return no("more than fits in the ride");
  // (a grab, a hand drag or being spat out comes with something: never on its own, never twice for one)
  const n = (id) => moves.filter((m) => m.id === id).length, airs = moves.filter((m) => MOVES[m.id].air && m.id !== "grab").length;
  if (n("grab") > airs || n("spit") > n("tube") || n("claw") > n("tube") || n("drop") > 1) return no("a move with nothing to go with");
  const s = scoreWave(moves);
  const top = moves.reduce((a, m) => (!a || worth(m) > worth(a) ? m : a), null);
  return { ok: true, ...s, best: top ? MOVES[top.id].name : "" };
}
const worth = (m) => MOVES[m.id].pts * (m.id === "tube" ? m.q : 0.6 + 0.8 * m.q);

/** A heat's total by its format, from each wave's { score, tube, airs }: { total, waves: [the ones that count, by index] }. */
export function heatTotal(format, waves) {
  const best = (n, key) => waves.map((w, i) => [key(w), i]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, n);
  let pick;
  if (format === "airs") {
    const all = waves.flatMap((w, i) => w.airs.map((a) => [a, i])).sort((a, b) => b[0] - a[0]).slice(0, 3);
    return { total: round2(all.reduce((s, x) => s + x[0], 0)), waves: [...new Set(all.map((x) => x[1]))] };
  }
  if (format === "tubes") pick = best(99, (w) => w.tube);
  else if (format === "jam") pick = best(99, (w) => w.score);
  else pick = best(2, (w) => w.score);
  return { total: round2(pick.reduce((s, x) => s + x[0], 0)), waves: pick.map((x) => x[1]) };
}
/** A total as it's written. */
export const fmtTotal = (format, n) => (format === "tubes" ? `${(n ?? 0).toFixed(1)} s` : (n ?? 0).toFixed(2));
