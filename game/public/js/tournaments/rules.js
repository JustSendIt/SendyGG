// Send Tournaments' rules (owner, 2026-12-23): a party of up to eight plays 3, 5 or 10 of the games one after another.
// Two players toss a coin and three or more roll dice for who picks the first game; then the pick goes round the party,
// a game each. One on one, a game's point goes to its winner; with more players each place earns points; the most points
// after the last game wins the party. Pure (no DOM, no clock, `random` passed in): the page, the server and the tests
// all read these same rules.

/** How long a tournament is: every game of it is played. */
export const LENGTHS = [
  { games: 3, name: "Best of 3", blurb: "Three games" },
  { games: 5, name: "Best of 5", blurb: "Five games" },
  { games: 10, name: "10-game gauntlet", tab: "Gauntlet", blurb: "Ten games" },
];
export const lengthOf = (n) => LENGTHS.find((l) => l.games === Number(n)) ?? LENGTHS[0];
/** Players in a tournament, the computer's included. */
export const PLAYERS_MIN = 2;
export const PLAYERS_MAX = 8;

const die = (random) => 1 + (Math.floor(random() * 6) % 6);

/**
 * Who picks first, and the order the pick goes round in after that.
 *   two players: a coin. The caller (the second player, unless they're the computer's) called `call`.
 *     → { kind: "coin", caller, call, side, order }
 *   three or more: a die each, high to low. Players level on a roll roll again between themselves, until the order is whole.
 *     → { kind: "dice", rolls: [{ id, rolls: [6, 2] }], order }
 */
export function openingToss(ids, { random = Math.random, call = "heads", caller = ids[1] } = {}) {
  if (ids.length < PLAYERS_MIN) throw new Error("a toss needs two players");
  if (ids.length === 2) {
    const said = call === "tails" ? "tails" : "heads", side = random() < 0.5 ? "heads" : "tails";
    const other = ids.find((id) => id !== caller), first = side === said ? caller : other;
    return { kind: "coin", caller, call: said, side, order: [first, first === caller ? other : caller] };
  }
  const rolls = new Map(ids.map((id) => [id, []]));
  const settle = (group) => {
    if (group.length < 2) return group;
    // (this round's rolls, by themselves: those level here roll again before the ones after them are sorted)
    const now = new Map(group.map((id) => [id, die(random)]));
    for (const [id, v] of now) rolls.get(id).push(v);
    return [...new Set(now.values())].sort((a, b) => b - a).flatMap((v) => settle(group.filter((id) => now.get(id) === v)));
  };
  const order = settle([...ids]);
  return { kind: "dice", rolls: order.map((id) => ({ id, rolls: rolls.get(id) })), order };
}

/** Whose pick game `n` (from 0) is: round the order, past anyone who has gone. */
export function pickerOf(order, n, gone = () => false) {
  for (let k = 0; k < order.length; k++) {
    const id = order[(n + k) % order.length];
    if (!gone(id)) return id;
  }
  return null;
}

/**
 * The points of one game. `places`: [{ id, place }] (1 the best; level players share a place; null: they never played it).
 *   two players: 1 to the winner alone; a tie gives nobody the point.
 *   more: with N players a place earns N + 1 − place (8 players: 8, 7, 6 …). Level players each get their place's points.
 *   never played it: 0.
 */
export function pointsFor(places) {
  const n = places.length, out = {};
  const first = places.filter((p) => p.place === 1).length;
  for (const p of places) {
    if (p.place == null) out[p.id] = 0;
    else if (n === 2) out[p.id] = p.place === 1 && first === 1 ? 1 : 0;
    else out[p.id] = Math.max(0, n + 1 - p.place);
  }
  return out;
}

/** The standings after `games` ([{ places, points }]): most points, then most games won, then most seconds …; level players share a place. */
export function standings(ids, games) {
  const rows = ids.map((id) => {
    const at = games.map((g) => g.places.find((p) => p.id === id)?.place ?? null);
    return { id, points: games.reduce((n, g) => n + (g.points[id] ?? 0), 0), wins: at.filter((p) => p === 1).length, seconds: at.filter((p) => p === 2).length };
  });
  const cmp = (a, b) => b.points - a.points || b.wins - a.wins || b.seconds - a.seconds;
  rows.sort(cmp);
  rows.forEach((r, k) => (r.place = k && cmp(rows[k - 1], r) === 0 ? rows[k - 1].place : k + 1));
  return rows;
}

/** After the last game: who plays a tiebreaker (level at the top on everything), or null when there's a champion. */
export function tiebreak(ids, games) {
  const top = standings(ids, games).filter((r) => r.place === 1);
  return top.length > 1 ? top.map((r) => r.id) : null;
}
