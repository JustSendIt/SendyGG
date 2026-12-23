// The Crystal Palace's districts each grow a biome of their own (the owner, 2026-12-05: "each district is a different
// biome with different natural elements ... like the natural grass and flowers and trees and bushes etc from the sendy
// universe so the districts are more lively"). Sendy Universe's islands have theirs already (props.js PLAN, flora.js
// MIX, grass.js GRASS_LOOK, trees.js PICK, islands.js LOOKS); a district's comes from here, and every one of those
// reads it, so the same plants grow, sway in the wind, bend round you and shake as you brush them.
//
//   ground   its land's colours (islands.js LOOKS: top, lip, rock, rock2, road) and its beach's sand
//   pattern  the ground's own pattern (islands.js landMaterial: 0 meadow, 1 slate cracks, 3 rippled sand, 4 crystal paving)
//   plan     what props.js scatters: [kind, count] (tree, pine, bush: trees.js; crystal, rock, palm, cactus; flower: the
//            spots flora.js grows its drifts round)
//   trees    which species a tree, pine or bush becomes ([species, weight]: trees.js speciesFor)
//   flowers  flora.js's mix of species (weights); drift: every centre a drift (as the Frontier's), not one in three
//   grass    grass.js's meadow look (density per m², root and tip colours, blade scale), or null for none
// Pure data: the tests read it too.

export const BIOMES = {
  // the palace's own island: pearl paving and a crystal garden, clipped hedges and white lilies
  palace: {
    name: "Crystal garden",
    ground: { top: "#eeeaf8", lip: "#ffffff", rock: "#8d88b0", rock2: "#4a456c", road: "#f6f3ff", sand: "#f3eee6" },
    pattern: 4,
    plan: [["crystal", 18], ["bush", 26], ["flower", 40]],
    trees: { bush: [["boxwood", 1]] },
    flowers: { lily: 3, daisy: 1 },
    grass: null,
  },
  // Forge Heights: an alpine height, short grey-green turf and shingle, pines and boulders, crystals breaking through
  heights: {
    name: "Alpine heights",
    ground: { top: "#7a8f78", lip: "#9aae94", rock: "#3b3563", rock2: "#211c44", road: "#4a4866", sand: "#b9bcc4" },
    pattern: 0,
    plan: [["pine", 64], ["rock", 34], ["crystal", 14], ["bush", 14], ["flower", 40]],
    trees: { pine: [["pine", 1]], bush: [["shrub", 1]] },
    flowers: { lily: 2, pom: 1 },
    grass: { density: 1.1, root: "#4f6e4a", tip: "#a9c48e", scale: [0.5, 0.9] },
  },
  // Sendling Gardens: blossom and bloom, cherries and apples over beds of tulips
  gardens: {
    name: "Blossom gardens",
    ground: { top: "#79c94a", lip: "#a3e266", rock: "#7a5240", rock2: "#4a2f2c", road: "#f1e4c1", sand: "#f2dfb0" },
    pattern: 0,
    plan: [["tree", 34], ["bush", 60], ["flower", 240]],
    trees: { tree: [["cherry", 0.6], ["apple", 0.4]], bush: [["azalea", 0.5], ["hideout", 0.25], ["boxwood", 0.25]] },
    flowers: { tulip: 3, pom: 3, daisy: 2, poppy: 1 },
    grass: { density: 2.4, root: "#4f9e38", tip: "#b8ee70", scale: [0.55, 1.0] },
  },
  // the Fun Fair: a palm boardwalk on warm sand
  fair: {
    name: "Palm boardwalk",
    ground: { top: "#e6cc90", lip: "#f4e1b2", rock: "#a8754e", rock2: "#6b4430", road: "#b98a5e", sand: "#f0d9a0" },
    pattern: 3,
    plan: [["palm", 38], ["bush", 14], ["rock", 8], ["flower", 30]],
    trees: { bush: [["shrub", 0.6], ["azalea", 0.4]] },
    flowers: { lily: 2, poppy: 1 },
    flowerDrift: true,
    grass: { density: 0.25, root: "#a7a25e", tip: "#efe3a8", scale: [0.5, 0.85] },
  },
  // Frens Commons: parkland, big shade trees and open lawns
  commons: {
    name: "Parkland",
    ground: { top: "#86cf55", lip: "#ace86e", rock: "#6c5440", rock2: "#3f2e2a", road: "#efe2c0", sand: "#efdcaa" },
    pattern: 0,
    plan: [["tree", 48], ["bush", 40], ["rock", 6], ["flower", 140]],
    trees: { tree: [["oak", 0.45], ["maple", 0.35], ["birch", 0.2]], bush: [["shrub", 0.5], ["boxwood", 0.25], ["hideout", 0.25]] },
    flowers: { daisy: 3, tulip: 2, lily: 1 },
    grass: { density: 2.6, root: "#4c9a36", tip: "#b2ea6a", scale: [0.6, 1.1] },
  },
  // the Market Quarter: an orchard round the stalls
  quarter: {
    name: "Orchard",
    ground: { top: "#97cc4a", lip: "#bfe76a", rock: "#76583e", rock2: "#45332a", road: "#f3e6c4", sand: "#efdcaa" },
    pattern: 0,
    plan: [["tree", 44], ["bush", 28], ["flower", 110]],
    trees: { tree: [["apple", 0.6], ["cherry", 0.2], ["maple", 0.2]], bush: [["shrub", 0.6], ["azalea", 0.4]] },
    flowers: { daisy: 2, poppy: 2, pom: 1 },
    grass: { density: 2.2, root: "#5aa438", tip: "#c6f06a", scale: [0.6, 1.1] },
  },
  // Send Farms: a wildflower meadow, long grass and poppies, a few old trees
  farms: {
    name: "Wildflower meadow",
    ground: { top: "#a2d04c", lip: "#c6ea6e", rock: "#7a5a3c", rock2: "#4a3428", road: "#d9c08c", sand: "#ecd8a4" },
    pattern: 0,
    plan: [["tree", 20], ["bush", 26], ["flower", 300]],
    trees: { tree: [["apple", 0.5], ["oak", 0.5]], bush: [["shrub", 0.6], ["hideout", 0.4]] },
    flowers: { poppy: 3, daisy: 3, pom: 1, tulip: 1 },
    grass: { density: 3.0, root: "#62a83a", tip: "#d4f27a", scale: [0.7, 1.25] },
  },
  // Bank Street: a red-rock desert, cacti, palms by the water and sun-baked boulders
  treasury: {
    name: "Red-rock desert",
    ground: { top: "#e4a283", lip: "#f3c0a4", rock: "#9a4d58", rock2: "#5c2a3f", road: "#c97b66", sand: "#f1c7a4" },
    pattern: 3,
    plan: [["cactus", 46], ["palm", 16], ["rock", 36], ["flower", 30]],
    trees: {},
    flowers: { lily: 2, poppy: 1 },
    flowerDrift: true,
    grass: { density: 0.3, root: "#c27e6a", tip: "#ffdcc0", scale: [0.6, 1.0] },
  },
  // the Kingdom Keep: an old forest, oaks and birches under tall pines
  keep: {
    name: "Old forest",
    ground: { top: "#5aa83c", lip: "#7fcf52", rock: "#6a4a38", rock2: "#3e2a24", road: "#e2d2a4", sand: "#e9d6a6" },
    pattern: 0,
    plan: [["tree", 70], ["pine", 44], ["bush", 60], ["rock", 12], ["flower", 120]],
    trees: { tree: [["oak", 0.5], ["birch", 0.3], ["maple", 0.2]], pine: [["pine", 1]], bush: [["shrub", 0.4], ["azalea", 0.2], ["hideout", 0.4]] },
    flowers: { tulip: 2, daisy: 2, pom: 2, poppy: 1 },
    grass: { density: 2.8, root: "#3f9a3c", tip: "#a8ec6c", scale: [0.65, 1.15] },
  },
};

/** A district's biome, or null (an island of Sendy Universe has its own). */
const OWN = {}; // a kit world's islands (js/kit/): each its own biome, by region (setBiome)
export const biomeOf = (region) => OWN[region] ?? BIOMES[region] ?? null;
/** A region's biome (a kit world's island: one of BIOMES, its plants thinned or thickened), or null for none. */
export function setBiome(region, biome) {
  if (biome) OWN[region] = biome;
  else delete OWN[region];
}
