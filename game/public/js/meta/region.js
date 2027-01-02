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

/** The part of the world under you as its server names it: space, the mountains, the stadiums or the Send Sky Circuit when you're there (meta.netRegion), else the district you stand in; null over the sea. */
export function partUnder(meta) {
  const p = meta.player.pos;
  return meta.netRegion?.() ?? meta.layout.islandAt?.(p.x, p.z) ?? null;
}
/** The one the server should have you in: that, or over the sea the nearest. Never the HUD's region: fallen off the Moon that's still "moon", a name the server doesn't know. */
export function serverRegion(meta) {
  const p = meta.player.pos;
  return partUnder(meta) ?? meta.layout.regionAt?.(p.x, p.z) ?? "town";
}
