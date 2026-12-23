// The Kingdom Realm's features on the Universe's engine: the seam each area's economy plugs into (the second builder's:
// shops, crafting, the fossil dig, the farm plots and the clubhouse blocks, the sea). The Colosseum's two words (arena,
// stands) are a land of their own now, the Send Colosseum (land/colosseum.js, js/meta/colosseum/), so they have none. realm-install.js runs every installer listed for the area once the land, its art, its fight and its players
// are up, and runs each returned hook with the land's own.
//
//   FEATURES[area] = [async (host) => hook]       area: world (the overworld's five) | cave | cave_b1 | cave_b2 |
//                                                 workshop | clubhouse
//   host: { meta, hud, layer, spec, grid, art, fight, presence, toast, floatText, goTo(word, state), addAction(entry) }
//     spec.grid       the area's tile grid (realm/areas/grid.js: blocked, placed, the queries, the plots' rectangles)
//     art             realm/areas/art.js (signs, gates, minimap, the batch's builders are its own)
//     fight           realm-foes.js (hook: the combat layer, its ctx; foes; field: xp, kills, coins; pause())
//     presence        the area's room on the realm socket (channel: on/send; players; chatLine)
//     addAction(e)    an E action, as interact.add takes one ({ id, at, radius, verb, label, onInteract }) → off()
//   host: also realm (realm-state.js: the save, the bag, loot, gear, the server's calls), card (the land card), tag(x,
//   y, z, html, o) (a sign over the world), tip(key, text) (a line on the card), action(id) (one E entry whose words
//   change: .set({ verb, label, run }) or null), addMenu(entry), setWhere(name), presence.command(fn), setExtra(fn)
//   hook: { beforeFight(dt, t) (takes a click before the fight sees it), update(dt, t), afterPlayer(dt, t),
//           escape() → true when it closed something, dispose() }
//   (your hero's HUD, the bag and the potions, realm-player.js, start in every area before these)
//
// Where each feature hangs:
//   world      the shops (realm-shops.js: the named buildings in `placed`, shops.js SHOPS), the farm plots, their crops,
//              buildings, blocks and clubhouse doors (realm-farm.js)
//   workshop   the crafting table and the hatch's Fossil Dig (realm-shops.js)
//   clubhouse  its owner's name and commands (realm-farm.js; the blocks are built on the plot outside, as before)
//   (the sea: the docks' "Set sail" goes to /kingdomsea, still its own page: realm/sea3d)
import { installShops } from "./realm-shops.js";
import { installFarm } from "./realm-farm.js";

export const FEATURES = {
  world: [installShops, installFarm],
  cave: [],
  cave_b1: [],
  cave_b2: [],
  workshop: [installShops],
  clubhouse: [installFarm],
};
/** The features key of an area (the overworld's five are one land). */
export const featureKey = (area) => (["fields", "city", "woods", "docks", "avenues"].includes(area) ? "world" : area);
