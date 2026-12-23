// Curated Kingdom panels, keyed by world module id. Each one is a game
// screen for its module; the Workshop card below it keeps a raw form for
// every function. The active hero is picked once (in Heroes, or from the hero
// bar at the top of each module) and used everywhere.
import { arenaPanel, monsterPanel, questPanel, trainPanel } from "./kingdom/adventure.js";
import { heroDropPanel, heroPanel } from "./kingdom/heroes.js";
import { craftPanel, equipPanel, shopPanel, treasureDropPanel, treasurePanel } from "./kingdom/items.js";
import { exchangePanel } from "./kingdom/market.js";

export const PANELS = {
  hero: heroPanel,
  heroDrop: heroDropPanel,
  train: trainPanel,
  quest: questPanel,
  monster: monsterPanel,
  arena: arenaPanel,
  treasure: treasurePanel,
  equip: equipPanel,
  shop: shopPanel,
  craft: craftPanel,
  treasureDrop: treasureDropPanel,
  exchange: exchangePanel,
};
