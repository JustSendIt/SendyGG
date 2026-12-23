/**
 * Sendy's Universe: bouncing off the clouds (UNIVERSE.md §4 "Clouds", §6), for one chain.
 *
 * The clouds (sky.json `clouds`) drift over the world on the UTC clock, the same for every player and for the
 * server: public/js/meta/cloudsky.js is the maths both sides run. Fall onto one and it throws you back up, as fast
 * as `clouds.bounce.max` (44 m/s) after a long fall: faster than the world otherwise lets anyone climb (30 m/s, see
 * world.mjs LIMITS.maxRise). The server lets that climb through only right above a cloud, the way it lets a launch
 * pad's blast through only on a pad (pads.mjs): a kept move that rises from inside a cloud's bounce zone (its
 * footprint grown by SKEW m, from its base to ZONE_ABOVE m over its top, never on a pad's column, never a cloud that
 * has faded out at the edge of the sky) starts a bounce, and for BOUNCE_MS the Send ID may climb at up to
 * BOUNCE_RISE, no higher than that cloud's top plus the highest bounce (+ a few metres). A fast climb anywhere else,
 * or past the bounce's height, is clamped as before; across moves keep their usual limit. Nothing the client says
 * turns it on: where the clouds are is the server's own reckoning from its clock.
 */
import { apexOf, cloudsOf } from "../public/js/meta/cloudsky.js";

export const BOUNCE_RISE = 70; // m/s up while a bounce climbs (the client's peak is 44: room for packets that bunch up)
export const BOUNCE_MS = 2500; // how long after it starts a bounce may climb that fast (it slows under gravity in about 0.6 s)
export const ZONE_ABOVE = 6; // m over a cloud's top: the last kept move before the climb is never further up than this
export const SKEW_S = 4; // s a player's clock may be off the server's (clouds.js sets its clock by the server's when it's over a second off)

/** @param o.sky  rings.mjs loadSky() (its doc has the clouds); clock: ms, the server's own */
export function createCloudBounce({ sky, clock = Date.now }) {
  const C = cloudsOf(sky.doc);
  if (!C) return null;
  const apex = apexOf(C.bounce.max) + ZONE_ABOVE; // the highest a bounce takes you over the top it left
  const fastest = Math.max(...C.list.map((c) => c.speed));
  const pad = fastest * SKEW_S + 2;
  /** The cloud whose bounce zone holds the feet at p at server time t (ms), or null. */
  const zoneAt = (p, t) => {
    C.place(t / 1000);
    return C.zone(p, pad, ZONE_ABOVE);
  };
  return {
    clouds: C,
    zoneAt,
    /**
     * The fastest climb this move (from → to, feet) may make, in m/s: BOUNCE_RISE for a bounce under way, or one that
     * begins now because the last kept position was right above a cloud; 0 otherwise (the world's own limit holds).
     */
    lift(pl, from, to, t = clock()) {
      const b = pl.cloudBounce;
      if (b) {
        if (t < b.until && to[1] <= b.top + apex) return BOUNCE_RISE;
        pl.cloudBounce = null; // over: out of time, or higher than any bounce goes
      }
      if (to[1] <= from[1] + 0.05) return 0;
      const c = zoneAt(from, t);
      if (!c) return 0;
      pl.cloudBounce = { cloud: c.id, top: c.y + c.hMax, until: t + BOUNCE_MS };
      return to[1] <= pl.cloudBounce.top + apex ? BOUNCE_RISE : 0;
    },
  };
}
