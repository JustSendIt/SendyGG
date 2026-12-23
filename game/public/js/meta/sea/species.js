// The deep sea's 19 creatures (UNIVERSE.md §4 "The sea"): the best-known animals of the ocean, each kept to its own
// band of depth, from the surface down to the deep floor. Pure data and maths (the tests run it); sea/creatures.js
// draws and moves them. band: [top, bottom] m under the sea's rest level (the shelf's sand is about 19 m down, the deep
// floor about 118). bed: lives on the floor. where: "reef" on the shelf by an island, "shelf" over it, "open" out past
// it, "deep" over the deep floor. n: how many on the best graphics (phones get fewer), group: how many share a home.
// len: m nose to tail (or across); speed: m/s cruising; far: m from the camera past which it isn't drawn or moved.
export const SPECIES = [
  { id: "dolphin", name: "Bottlenose dolphin", icon: "🐬", band: [0.4, 8], where: "open", n: 20, group: 5, len: 2.6, speed: 4.2, far: 150, note: "pods at the surface, leaping; swim far out and they come to help" },
  { id: "orca", name: "Orca", icon: "🐳", band: [1, 35], where: "open", n: 8, group: 4, len: 7, speed: 3.4, far: 170, note: "a family pod cruising the open sea" },
  { id: "humpback", name: "Humpback whale", icon: "🐋", band: [2, 45], where: "open", n: 5, group: 1, len: 14, speed: 2.2, far: 220, note: "huge and slow; it comes up to blow, then sounds" },
  { id: "turtle", name: "Green sea turtle", icon: "🐢", band: [2, 17], where: "shelf", n: 14, group: 1, len: 1.1, speed: 0.9, far: 70, note: "glides over the shelf, unbothered" },
  { id: "jelly", name: "Jellyfish", icon: "🪼", band: [3, 30], where: "shelf", n: 48, group: 6, len: 0.5, speed: 0.25, far: 60, note: "glowing bells drifting in the blue" },
  { id: "manta", name: "Manta ray", icon: "🪁", band: [6, 35], where: "open", n: 10, group: 2, len: 5, speed: 1.6, far: 120, note: "a 5 m wingspan, flying through the water" },
  { id: "whaleshark", name: "Whale shark", icon: "🦈", band: [4, 40], where: "open", n: 5, group: 1, len: 10, speed: 1.3, far: 180, note: "the biggest fish in the sea, spotted, gentle, filter-feeding" },
  { id: "puffer", name: "Pufferfish", icon: "🐡", band: [8, 18], where: "reef", n: 20, group: 2, len: 0.35, speed: 0.5, far: 45, note: "puffs up, spikes and all, when you swim close" },
  { id: "clownfish", name: "Clownfish", icon: "🐠", band: [15, 19.5], where: "reef", n: 64, group: 4, len: 0.14, speed: 0.6, far: 40, note: "orange and white, darting in and out of their anemones" },
  { id: "seahorse", name: "Seahorse", icon: "🌿", band: [12, 19.5], where: "reef", n: 24, group: 2, len: 0.3, speed: 0.12, far: 35, note: "upright, tail curled, bobbing by the reefs" },
  { id: "stingray", name: "Stingray", icon: "🔷", band: [17, 45], where: "shelf", bed: true, n: 16, group: 1, len: 1.6, speed: 0.8, far: 70, note: "glides just over the sand, the shelf to the slope" },
  { id: "starfish", name: "Starfish", icon: "⭐", band: [17, 60], where: "shelf", bed: true, n: 90, group: 3, len: 0.32, speed: 0.01, far: 40, note: "on the sand, the shelf and down the slope" },
  { id: "crab", name: "Crab", icon: "🦀", band: [17, 70], where: "shelf", bed: true, n: 40, group: 2, len: 0.35, speed: 0.35, far: 40, note: "scuttling sideways over the floor" },
  { id: "greatwhite", name: "Great white shark", icon: "🦈", band: [10, 60], where: "open", n: 8, group: 1, len: 5, speed: 2.1, far: 130, note: "circles past for a look; nothing here bites" },
  { id: "hammerhead", name: "Hammerhead shark", icon: "🦈", band: [20, 70], where: "open", n: 24, group: 6, len: 3.6, speed: 1.8, far: 120, note: "a school down the slope" },
  { id: "octopus", name: "Octopus", icon: "🐙", band: [25, 90], where: "open", bed: true, n: 14, group: 1, len: 1.5, speed: 0.4, far: 50, note: "on the slope's floor, arms curling" },
  { id: "lobster", name: "Lobster", icon: "🦞", band: [40, 110], where: "open", bed: true, n: 36, group: 2, len: 0.5, speed: 0.25, far: 40, note: "deep blue, picking along the floor of the slope and the deep" },
  { id: "squid", name: "Squid", icon: "🦑", band: [50, 100], where: "deep", n: 48, group: 6, len: 1.6, speed: 1.4, far: 70, note: "twilight-zone hunters with glowing spots" },
  { id: "angler", name: "Anglerfish", icon: "🏮", band: [90, 125], where: "deep", n: 20, group: 1, len: 0.9, speed: 0.3, far: 45, note: "in the dark at the bottom, its lure glowing" },
];
export const BY_ID = Object.fromEntries(SPECIES.map((s) => [s.id, s]));

/** How many of a species on a quality tier (3 best .. 1 phones). */
export const countOn = (sp, tier) => Math.max(sp.group, Math.round(sp.n * (tier >= 3 ? 1 : tier === 2 ? 0.7 : 0.45)));

/**
 * Is (off, depth) a home for species sp: off m from the nearest island, the floor `depth` m down there? A floor
 * creature needs its band to hold the floor; a swimmer needs water deep enough for the top of its band (and the
 * right part of the sea).
 */
export function homeFits(sp, off, depth) {
  const [top, bot] = sp.band;
  if (sp.bed) return depth >= top && depth <= bot && off > 6;
  if (depth < top + 3) return false;
  switch (sp.where) {
    case "reef": return off > 4 && off < 26;
    case "shelf": return off > 5 && off < 70;
    case "open": return off > 55;
    case "deep": return depth > 85;
  }
  return true;
}

/** The depth band species sp swims in over a floor `depth` m down: [top, bottom] m under the surface (a floor creature: on it). */
export function bandOver(sp, depth) {
  if (sp.bed) return [depth, depth];
  const clear = Math.max(0.6, sp.len * 0.35);
  const bot = Math.min(sp.band[1], depth - clear);
  return [Math.min(sp.band[0], bot), bot];
}
