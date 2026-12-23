// The Kingdom district: Omni-Kingdoms' heroes, quests, training, monsters,
// the arena, gear, crafting, the shop, treasures and the hero market, all as
// facets of the Send diamond.
import { renderDistrict } from "./district.js";
import { PANELS } from "./kingdom-panels.js";

export function render(root) {
  renderDistrict(root, {
    group: "Kingdoms",
    emoji: "🏰",
    title: "The Kingdom",
    intro: "Omni-Kingdoms' RPG, ported into your diamond: mint heroes, train them, send them on quests, fight monsters and each other, and craft, buy and trade gear. Every reward is SEND, paid from the Kingdom's pot.",
    panels: PANELS,
  });
}
