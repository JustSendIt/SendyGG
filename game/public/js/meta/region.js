// The region the HUD names: the minimap, the "Now entering" banner, and the music.
// The islands come from the layout. The Send Moon's top is a region too
// (you land on it), named here so the minimap does not keep the island you left.
// It is not a shard of the world: above y 250 you are still in space with every
// other flyer (space.js `netRegion`, game/meta/world.mjs `SKY_REGION`).

// "Send Moon" matches Send Town and Send Valley, and it fits inside the minimap's circle.
export const MOON_REGION = { id: "moon", name: "Send Moon", color: "#d7c4ff", music: "night" };
/** The club inside the hollow moon (holomoon.js): its own banner; its own beat plays over the soundtrack (ducked). */
export const CLUB_REGION = { id: "holomoon", name: "Holo Moon", color: "#ff2bd6", music: "night" };

/**
 * The region under you right now. In the club inside the Moon that is the Holo
 * Moon; on the Moon's top, the Moon, even though no island is there. Otherwise
 * the island id, or null over the sea. Null means "keep the region you were in"
 * (the same as walking off an island).
 */
export function hudRegion(onMoon, island, inClub = false) {
  return inClub ? CLUB_REGION.id : onMoon ? MOON_REGION.id : island || null;
}
