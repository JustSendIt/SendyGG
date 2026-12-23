// Sendy's chess (the Send Arcade's free board: ./board.js): a small search over SendRH.com's own rules (./rules.js), for
// practice. Pure, and it stops by the clock it's given. Three levels:
//   gentle   looks one move ahead, and wanders now and then
//   steady   two moves ahead
//   sharp    as far as it can see in its time (four at most)
import { inCheck, legal, make } from "./rules.js";

export const LEVELS = { gentle: { name: "Gentle", depth: 1, ms: 80, stray: 0.3 }, steady: { name: "Steady", depth: 2, ms: 250, stray: 0 }, sharp: { name: "Sharp", depth: 4, ms: 600, stray: 0 } };
const WORTH = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100_000;

/** How good a position is for white, in hundredths of a pawn: the pieces, and where they stand. */
export function weigh(pos) {
  let s = 0;
  for (let i = 0; i < 64; i++) {
    const p = pos.b[i];
    if (p === "") continue;
    const t = p.toLowerCase(), w = p !== t, f = i & 7, up = w ? 7 - (i >> 3) : i >> 3; // up: rows from its own side
    const mid = 3.5 - Math.max(Math.abs(f - 3.5), Math.abs((i >> 3) - 3.5)); // 0 at the rim, 3 in the middle
    let v = WORTH[t];
    if (t === "p") v += up * 4 + (f > 1 && f < 6 ? mid * 6 : 0) + (up >= 5 ? 20 : 0);
    else if (t === "n") v += mid * 10 - 12;
    else if (t === "b") v += mid * 6;
    else if (t === "q") v += mid * 2;
    else if (t === "r") v += up === 6 ? 18 : 0;
    else v += up === 0 && (f < 3 || f > 5) ? 22 : 0; // (the king, tucked away)
    s += w ? v : -v;
  }
  return s;
}
const forMover = (pos) => (pos.turn === "w" ? weigh(pos) : -weigh(pos));
/** Likely the best first: the biggest captures by the smallest pieces, promotions. */
const order = (pos, moves) => moves.map((m) => [m, (m.cap ? WORTH[m.cap.toLowerCase()] * 10 - WORTH[pos.b[m.from].toLowerCase()] : 0) + (m.promo === "q" ? 8000 : 0)]).sort((a, b) => b[1] - a[1]).map(([m]) => m);

class OutOfTime extends Error {}
function search(pos, depth, alpha, beta, ply, st) {
  if ((++st.n & 63) === 0 && st.clock() > st.until) throw new OutOfTime();
  const quiet = depth <= 0;
  if (quiet) {
    // the captures played out, so it never stops halfway through a trade
    const stand = forMover(pos);
    if (stand >= beta || depth <= -4) return stand;
    if (stand > alpha) alpha = stand;
  }
  const moves = legal(pos);
  if (!moves.length) return inCheck(pos) ? -MATE + ply : 0;
  if (pos.half >= 100) return 0;
  for (const m of order(pos, quiet ? moves.filter((x) => x.cap || x.promo === "q") : moves)) {
    const v = -search(make(pos, m), depth - 1, -beta, -alpha, ply + 1, st);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

/** Sendy's move at this level, or null when there is none. `rnd` and `clock` for the tests. */
export function pick(pos, level = "steady", { rnd = Math.random, clock = Date.now } = {}) {
  const L = LEVELS[level] ?? LEVELS.steady, moves = legal(pos);
  if (!moves.length) return null;
  if (L.stray && rnd() < L.stray) return moves[Math.floor(rnd() * moves.length) % moves.length];
  const st = { n: 0, clock, until: clock() + L.ms };
  let list = order(pos, moves), best = list[0];
  for (let d = 1; d <= L.depth; d++) {
    try {
      let alpha = -Infinity;
      const scored = [];
      for (const m of list) {
        const v = -search(make(pos, m), d - 1, -Infinity, -alpha, 1, st);
        scored.push([m, v]);
        if (v > alpha) alpha = v;
      }
      scored.sort((a, b) => b[1] - a[1]);
      list = scored.map(([m]) => m);
      best = list[0];
      if (scored[0][1] > MATE - 100) break;
    } catch (e) {
      if (!(e instanceof OutOfTime)) throw e;
      break;
    }
  }
  return best;
}
