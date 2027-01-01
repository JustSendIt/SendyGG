/**
 * Has a player really travelled to where they stand?
 *
 * The world socket lets one move "land anywhere" after a warp (a `region` message: every Menu warp, door, lift and
 * respawn sends one) and after hello. (So does walking or flying over a district's border: its next move is a step like
 * any other, never a leap, world.mjs inStride.) A drop of an AirDrop Party and a present are for whoever gets to them,
 * so a warp onto one, then a single step, must not count as getting there (it used to: world.mjs kept one flag that the
 * first step lifted). Now a leap starts a count again: until the player's kept moves since it add up to TRAVEL.m metres
 * and TRAVEL.ms have passed, they are "not settled" and take nothing that asks for it (party.mjs, presents.mjs). A
 * player who leaps more than TRAVEL.leaps times inside TRAVEL.windowMs waits TRAVEL.manyMs after each further one.
 *
 * Ordinary play never notices: a Menu warp lands at a region's arrival, a walk or a flight away from any drop or
 * present; and a page that comes back to where the server last saw its Send ID (a reload, a deploy's refresh) is as
 * settled as it was when it left (world.mjs `back`).
 */
export const TRAVEL = { ms: 3000, m: 10, leaps: 3, windowMs: 60_000, manyMs: 20_000, backM: 3 };

/** A leap's landing at `t` (`back`: where the server last saw this Send ID settled, so nothing starts again). */
export function leapt(pl, t, { back = false } = {}) {
  const tr = (pl.travel ??= { at: t, m: 0, leaps: [] });
  if (back) return void Object.assign(tr, { at: -Infinity, m: Infinity });
  tr.leaps = tr.leaps.filter((x) => t - x < TRAVEL.windowMs);
  tr.leaps.push(t);
  tr.at = t;
  tr.m = 0;
}
/** A move the server kept, feet `from` → `to`: its metres count toward being settled. */
export function stepped(pl, from, to) {
  const tr = pl.travel;
  if (tr && tr.m < TRAVEL.m) tr.m += Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
}
/** Settled at `t`: far enough and long enough since the last leap. (A player the world never placed has no count: true.) */
export function settled(pl, t) {
  const tr = pl?.travel;
  if (!tr) return true;
  const many = tr.leaps.filter((x) => t - x < TRAVEL.windowMs).length > TRAVEL.leaps;
  return tr.m >= TRAVEL.m && t - tr.at >= (many ? TRAVEL.manyMs : TRAVEL.ms);
}
/** Is `p` in `region` within TRAVEL.backM of `spot` ({ region, p })? */
export const backAt = (spot, region, p) => Boolean(spot) && spot.region === region && Math.hypot(p[0] - spot.p[0], p[1] - spot.p[1], p[2] - spot.p[2]) <= TRAVEL.backM;
