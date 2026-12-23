// The Kingdom buildings whose feature the Kingdom Realm plays in 3D (contracts/realm/REALM.md "The Kingdom's
// buildings"): each one's Play tab opens with a door into its own area of the realm, where the same feature is a
// real-time fight, a shop counter or a crafting table. The on-chain half stays in the building and at the Realm Gate.
import { h } from "../ui.js";
import { NET } from "../chain.js";
import { REALM_HUB, realmAreaPath } from "../routes.js";

/** building id -> [realm area, the door's title, what waits there] */
export const REALM_DOORS = {
  hero: ["hub", "🧑‍🎨 Your Realm hero", "Make a knight, mage, ranger or rogue for the Kingdom Realm, then walk Kingdom City from Hero Hall."],
  train: ["fields", "🌾 Train in Kingdom Fields", "Slimes, shrooms and bats to practice your combos, dodges and spells on, in real time."],
  quest: ["woods", "🌲 Adventure in Kingdom Woods", "The deep woods between the city and the docks: goblins, bats and a long way round."],
  monster: ["cave", "⛏️ Down into the Monster Lair", "Three floors: the Mine, the Crystal Tunnels and the Hollow, where the Crystal Golem and the Spider Queen wait."],
  arena: ["arena", "🏟️ Into the Colosseum pit", "Fight other heroes and the house Gladiator while the sand throws fireballs, quicksand and boulders; or watch from the stands."],
  equip: ["city", "🛡️ The Armory in Kingdom City", "Try on every piece in 3D: commons are free, the rest are yours on the diamond."],
  shop: ["city", "🛒 The General Store in Kingdom City", "Potions, wands and seeds for coins; gear for SEND at the Realm Gate."],
  craft: ["workshop", "⚒️ Tilda's table at the Blacksmith", "Brew potions from monster parts, and dig fossils under the hatch."],
  treasureDrop: ["docks", "⛵ Kingdom Docks", "Boats in the bay, fish under the quay, and the open sea."],
};

/** The realm link for an area ("hub" is the hero maker): one word (routes.js); the realm follows this tab's chain (net.js). */
export const realmLink = (area) => (area === "hub" ? `/${REALM_HUB}` : realmAreaPath(area));

/** The door a building's Play tab opens with, or null. */
export function realmDoorFor(id) {
  const d = REALM_DOORS[id];
  // (the Kingdom Realm is the Send account's alone on the public game, the owner 2026-12-15: no door for anyone else;
  // the Colosseum's pit is a game of its own and stays open)
  if (!d || (!NET.ownerLands && d[0] !== "arena")) return null;
  const [area, title, sub] = d;
  return h(
    "div.card.flat.realm-door",
    { style: { display: "flex", gap: "0.8rem", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", marginBottom: "0.8rem" } },
    h("div", h("b", title), h("p.dim", { style: { margin: "0.2rem 0 0" } }, sub)),
    h("a.btn", { href: realmLink(area), "data-tip": "Opens the Kingdom Realm (3D). Your hero and gear come with you." }, "⚔️ Enter the Realm"),
  );
}
