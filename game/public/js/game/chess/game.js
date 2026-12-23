// A game of chess as it's kept: its moves ("e2e4 e7e5 …"), played again by the rules (./rules.js). Pure.
import { find, key, legal, make, outcome, san, start, uci } from "./rules.js";

/** A game from its moves ("e2e4 e7e5 …"), each checked by the rules: what's legal is kept, the rest dropped. */
export function replay(moves) {
  let pos = start();
  const G = { pos, moves: [], sans: [], seen: new Map([[key(pos), 1]]), last: null };
  for (const text of String(moves ?? "").split(" ").filter(Boolean).slice(0, 600)) {
    if (!play(G, text)) break;
  }
  return G;
}
/** Plays a move in the game, if it's legal. */
export function play(G, text) {
  if (over(G)) return false;
  const ms = legal(G.pos), m = find(G.pos, text, ms);
  if (!m) return false;
  G.sans.push(san(G.pos, m, ms));
  G.pos = make(G.pos, m);
  G.moves.push(uci(m));
  G.last = m;
  const k = key(G.pos);
  G.seen.set(k, (G.seen.get(k) ?? 0) + 1);
  return true;
}
export const over = (G) => outcome(G.pos, G.seen.get(key(G.pos)) ?? 1);
