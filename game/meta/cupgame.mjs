/**
 * A game played for Send Tournaments (tournaments.mjs), the part every game server shares. A tournament opens a party of
 * its own in the game that was picked (each server's `cup.open`), sends everyone there with a pass, and hears who came
 * where when it's over. What a room keeps of it is plain data (R.cup), so it outlives a restart with the room (keep.mjs):
 *
 *   R.cup   { key, seats: [{ seat, name, npc, colors }], who: { the game's own id for a player: their seat }, by, inAt }
 *
 * A game server's side of it (`cup` on what it returns; tournaments.mjs asks nothing else of it):
 *   cup.games            the launch pad's ids it plays (launchplan.js LAUNCH_SPORTS)
 *   cup.most(game)       the most players one of its games takes
 *   cup.ways(game)       how it can be played: its modes, courses, lengths (public/js/tournaments/ways.js; [] for one way)
 *   cup.open({ game, key, seats, level, way })   → the party's code (level: easy | normal | hard; way: one of its ways)
 *   cup.has(code) · cup.drop(code)          is it still there · it's called off
 * and it calls cups.begun(key, ms) once it's on (ms: how long it can take at most) and cups.over(key, [{ seat, place }]) once, at the end (place 1 the best; null: they never played it).
 * A game that can go on long after one of them is out says so as it happens: cups.fell(key, seat) (a battle royale). So does
 * one that can't let anybody in once it's on, of whoever wasn't there yet: cups.fell(key, seat, true) (every other game lets
 * them in late, or keeps their place for them).
 */
import { settle } from "../public/js/tournaments/ways.js";

export const CUPGAME = {
  joinMs: 75_000, // the game waits this long for everyone's page
  breathMs: 3_000, // …and once all of them are there, a breath
  afterMs: 60_000, // its results stay up this long (its players are on their way back by then)
};
/** What only a party's own players decide, and a tournament has decided already. */
export const CUP_OFF = new Set(["ready", "stake", "locked", "anyway", "lock", "set", "team", "side"]);
export const CUP_LEVELS = ["easy", "normal", "hard"];
export const NOT_YOURS = "That's a Send Tournaments game: join the tournament with its own code.";

/** The way a game's opened in, whole and its own: `way` as the tournament has it (a part that's missing or unknown: the standard, or drawn). */
export const cupWay = (ways, way, seats, random = Math.random) => settle(ways, way, seats.length, { random }) ?? settle(ways, null, 2, { random });

export const cupOf = ({ key, seats }, t) => ({ key, seats: seats.map(({ seat, name, npc = null, colors = null }) => ({ seat, name, npc, colors })), who: {}, by: t + CUPGAME.joinMs, inAt: 0, told: false });
/** The computer players in it: [{ seat, name, npc (their id in the cast), colors }]. */
export const cupNpcs = (R) => R.cup?.seats.filter((s) => s.npc) ?? [];
export const cupPeople = (R) => R.cup?.seats.filter((s) => !s.npc) ?? [];
/** May this page into the room? A tournament's game takes its own players alone, and they only in their own. → why not, or "" */
export const cupNo = (R, pl) => (R.cup && pl.cup?.key !== R.cup.key ? NOT_YOURS : "");
/** `pl` has a place in the room: `id` is what the game calls them. */
export function cupIn(R, id, pl) {
  if (R.cup && pl.cup?.key === R.cup.key) R.cup.who[id] = pl.cup.seat;
}
export const seatOf = (R, id) => R.cup?.who[id] ?? null;
/** Time to begin? `here`: how many of its people's pages are there now. */
export function cupReady(R, here, t) {
  const C = R.cup;
  if (here >= cupPeople(R).length) return (C.inAt ||= t), t - C.inAt >= CUPGAME.breathMs;
  C.inAt = 0;
  return here > 0 && t >= C.by;
}
/** It's on: it takes `ms` at most (a game that hasn't ended by itself by then is called, as it stands: cupLate). */
export function cupOn(R, ms, cups, t) {
  if (!R.cup) return;
  R.cup.ends = t + ms;
  cups?.begun?.(R.cup.key, ms);
}
export const cupLate = (R, t) => Boolean(R.cup?.ends && t >= R.cup.ends);
/** Nobody came at all: the game's off. */
export const cupEmpty = (R, here, t) => !here && t >= R.cup.by;
/** One alone came (`ids`: who's there) to a game nobody gets into late, and no computer player's in the tournament: it's theirs, whatever they'd play. → was it? */
export function cupAlone(R, ids, cups) {
  if (ids.length !== 1 || cupNpcs(R).length) return false;
  cupOver(R, [{ id: ids[0] }], cups);
  return true;
}
/**
 * It's over: `rows` best first, [{ id (the game's own) or npc (their cast id), place? }]; without a `place`, the order is
 * the place. Everyone of the tournament's not among them never played it.
 */
export function cupOver(R, rows, cups) {
  const C = R.cup;
  if (!C || C.told) return;
  C.told = true;
  const at = new Map();
  rows.forEach((r, k) => {
    const seat = r.npc != null ? C.seats.find((s) => s.npc === r.npc)?.seat : (r.seat ?? seatOf(R, r.id));
    if (seat != null && !at.has(seat)) at.set(seat, r.place === undefined ? k + 1 : r.place);
  });
  // (a game's own extra computer players take no place of the tournament's: 1, 4, 5 → 1, 2, 3; level ones stay level)
  const real = [...at.values()].filter((p) => p != null).sort((a, b) => a - b);
  cups?.over(C.key, C.seats.map((s) => { const p = at.get(s.seat) ?? null; return { seat: s.seat, place: p == null ? null : real.indexOf(p) + 1 }; }));
}
/** Places for a list, best first by `cmp`; level ones share one. (`out`: never finished, no place.) */
export function cupRank(list, cmp) {
  const rows = [...list].sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || cmp(a, b));
  rows.forEach((r, k) => (r.place = r.out ? null : k && !rows[k - 1].out && cmp(rows[k - 1], r) === 0 ? rows[k - 1].place : k + 1));
  return rows;
}
/** Two sides for a team game: everyone shuffled, then one to each side in turn. → Map(seat → 0 | 1) */
export function cupSides(seats, random = Math.random) {
  const list = [...seats];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  // (the people first, so two of them are never on one side against computer players)
  list.sort((a, b) => Boolean(a.npc) - Boolean(b.npc));
  return new Map(list.map((s, k) => [s.seat, k % 2]));
}
