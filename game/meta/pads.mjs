/**
 * Sendy's Universe: the rocket launch pads (UNIVERSE.md §4 "Launch pads", §6), for one chain.
 *
 * A pad (sky.json `pads`) blasts a player straight up into space: stand on it, the client counts down
 * 3… 2… 1… Send It!, and it launches you far faster than any climb the world otherwise allows (30 m/s).
 * The server lets that climb through only for a launch it has seen begin: it watches the moves it kept,
 * and a Send ID standing on a pad for the dwell (less a little for the network) whose next move rises
 * may climb at up to LAUNCH_RISE for LAUNCH_MS, straight up the pad's column (its radius + COLUMN m),
 * to the pad's top (+30 m). Nothing the client says turns it on: a fast climb anywhere else, or before
 * the dwell, is clamped as before. Across moves keep their usual limit. A launch that begins goes to
 * the player's instance as `{t:"launch", id, pad}`, so others see the pad roar.
 */
export const LAUNCH_RISE = 130; // m/s up during a launch (the client's peaks at about 110)
export const LAUNCH_MS = 15_000; // how long a launch may climb that fast
export const COLUMN = 6; // m past the pad's radius a launch may drift
const NET_SLACK = 400; // ms of the dwell the network may eat

/**
 * @param o.sky    rings.mjs loadSky()
 * @param o.twins  { id: [x, y, z] }: each pad's twin in Sendy Universe (universe-twins.json `pads`)
 * @param o.own    { district: { p: [x, y, z] } }: Sendy Universe's own pads (universe-twins.json `launch`)
 */
export function createLaunchPads({ sky, twins = {}, own = {} }) {
  const P = sky.doc.pads;
  const list = [...(P?.list ?? []), ...Object.entries(twins).map(([id, p]) => ({ id: `u:${id}`, p })), ...Object.entries(own).map(([id, q]) => ({ id: `u:${id}`, p: q.p }))];
  const flat = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
  /** The pad the feet at p stand on, or null. */
  const padAt = (p) => list.find((pad) => flat(p, pad.p) <= P.r + 0.6 && Math.abs(p[1] - pad.p[1]) <= 1.2) ?? null;
  return {
    padAt,
    /**
     * The fastest climb this move (from → to) may make, in m/s: LAUNCH_RISE for a launch under way, or one that
     * begins now from a pad the player stood on for the dwell; 0 otherwise (the world's own limit holds).
     */
    lift(pl, from, to, t) {
      const L = pl.launch;
      if (L) {
        if (t < L.until && to[1] <= P.top + 30 && flat(to, L.pad.p) <= P.r + COLUMN) return LAUNCH_RISE;
        pl.launch = null; // over: out of the column, past the top, or out of time
        return 0;
      }
      const on = pl.onPad;
      if (on && t - on.since >= P.dwell * 1000 - NET_SLACK && to[1] > from[1] + 0.05 && flat(to, on.pad.p) <= P.r + COLUMN) {
        pl.launch = { pad: on.pad, until: t + LAUNCH_MS, fresh: true };
        pl.onPad = null;
        return LAUNCH_RISE;
      }
      return 0;
    },
    /** Every move the world kept: standing on a pad starts its clock (the server's, from the moves it kept). */
    seen(pl, p, t) {
      if (pl.launch) return;
      const pad = padAt(p);
      if (!pad) pl.onPad = null;
      else if (pl.onPad?.pad !== pad) pl.onPad = { pad, since: t };
    },
  };
}
