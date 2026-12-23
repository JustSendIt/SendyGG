// Which part of Sendy Universe each building stands in, for the words on its card, its page, the Menu's search and what
// the characters say (the server reads this too: game/meta/npc/corpus.mjs). It's public/meta/universe3d.json's own
// grouping, kept here so a page can say it before (or without) the 3D world: meta/test/place-district.test.mjs holds the
// two together. Pure data: the tests read it in Node.

import { districtName } from "./worlds.js";

const PLACES = {
  palace: "season idoffice power kiosk crier",
  heights: "forge watchtower crown sequencer twap lab codex chronicle stats",
  gardens: "sendling wardrobe workshop pocket loom daycare rental",
  fair: "arcade rally ghosts prizeDraw",
  commons: "plaza forum bounty gauge wall halls squads referral lodge bribe grant",
  quarter: "amm aggregator curve market uri premium memes calls drop trading",
  farms: "stream ladder pol harvest restaking farm staking revenue feeRouter feeLocker",
  treasury: "airdrop rugEscrow lending ledger nftLoan lendVault lockVault vesting",
  keep: "quest realm treasureDrop heroDrop arena hero train monster treasure equip shop craft",
};

/** Place id -> its district's id (worlds.js DISTRICTS). */
export const DISTRICT_OF = Object.fromEntries(Object.entries(PLACES).flatMap(([d, ids]) => ids.split(" ").map((id) => [id, d])));

/** The district a building stands in, by name ("Market Quarter"), or null for a place that isn't a building. */
export const placeDistrict = (id) => districtName(DISTRICT_OF[id]);

const WHERE = { palace: "at the Crystal Palace", fair: "at the Fun Fair", quarter: "in the Market Quarter", farms: "at Send Farms", treasury: "on Bank Street" };
/** Where a building is, as a sentence says it: "in the Market Quarter", "on Bank Street"; or null. */
export const inDistrict = (id) => WHERE[DISTRICT_OF[id]] ?? (DISTRICT_OF[id] ? `in ${placeDistrict(id)}` : null);
