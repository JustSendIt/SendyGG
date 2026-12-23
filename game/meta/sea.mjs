/**
 * The sea between the islands, as the world server sees it (UNIVERSE.md §4 "The sea", §6): which moves are swims.
 *
 * Swimming has three animation codes, after the ten of flight and nitro: 10 treading water, 11 swimming at the
 * surface, 12 under water (public/js/meta/swim.js, link.js animOf). The client's water rests at y -2.2 with waves
 * of about ±0.7 m (ocean.js WATER_Y, WAVES), and a swimmer's feet are always under it, so:
 *   - a swim code from a player whose feet are over the water (y > surface + waves) reads as idle;
 *   - a swim that follows a swim covers at most `maxSwim` m/s across (the torpedo dash is 10, a sprint 5.4,
 *     and 16.2 with the dolphins helping: 3×, sea/dolphins.js), tighter than the world's 40 (which is for nitro
 *     in flight); a dive in from a fall or a flight is the move before, so it keeps the world's limit;
 *   - nothing clamps a swimmer's depth: the shelf's sand is at about -21, the deep floor past it about -130 at
 *     its lowest (sea/deep.js), well inside the world's bounds (-200).
 */
export const SEA = {
  surface: -2.2, // the water's rest level (ocean.js WATER_Y)
  waves: 0.9, // its highest crest over that, with a margin
  swimFrom: 10, // the first swim code: 10 tread, 11 swim, 12 dive
  maxSwim: 18, // m/s across, swim after swim (3× a sprint with the dolphins, and a margin)
};

/** Is animation code `a` a swim? */
export const isSwim = (a) => Number.isInteger(a) && a >= SEA.swimFrom && a <= SEA.swimFrom + 2;

/** A move's animation code as kept: a swim code from feet over the water reads as idle (0). */
export const seaAnim = (a, p) => (isSwim(a) && p[1] > SEA.surface + SEA.waves ? 0 : a);

/** The most a move may cover across in `dt` s when it and the move before are both swims (else Infinity). */
export const swimReach = (aNow, aBefore, dt, slack) => (isSwim(aNow) && isSwim(aBefore) ? SEA.maxSwim * dt + slack : Infinity);
