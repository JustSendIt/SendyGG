/**
 * The starting state a fresh world needs before a player who is not the owner
 * can play a module: anything only the owner may set up (a pool, a collection,
 * a reward schedule). One file per area; each seed's steps have stable keys
 * (`seed.<id>.<step>`), so a resumed deploy skips what is done.
 *
 * A seed returns what the game should know about what it made (ids, amounts),
 * which lands in the world manifest under `seeds.<id>`.
 */
import type { SeedContext } from "../forge-world.ts";
import { CORE_SEEDS } from "./core.ts";
import { FARMS_SEEDS, twapBootstrap } from "./farms.ts";
import { FRONTIER_SEEDS, lendingOracle } from "./frontier.ts";
import { KINGDOMS_SEEDS } from "./kingdoms.ts";
import { PARTY_SEEDS } from "./party.ts";
import { RENTAL_SEEDS } from "./rental.ts";
import { ROCKET_SEEDS } from "./rocket.ts";
import { SEASONS_SEEDS } from "./seasons.ts";
import { SENDRH_SEEDS } from "./sendrh.ts";
import { SENDLING_SEEDS } from "./sendling.ts";
import { WARDROBE_SEEDS } from "./wardrobe.ts";
import { PRESENTS_SEEDS } from "./presents.ts";
import { SUNKEN_SEEDS } from "./sunken.ts";
import { WEARABLES_SEEDS } from "./wearables.ts";
import { PRIZE_DRAW_SEEDS } from "./prizeDraw.ts";
import { RALLY_SEEDS } from "./rally.ts";
import { REALM_SEEDS } from "./realm.ts";
import { CITADEL_SEEDS } from "./citadel.ts";
import { SENDLING_POCKET_SEEDS } from "./sendlingPocket.ts";
import { DAY_CARE_SEEDS } from "./dayCare.ts";
import { SENDLING_STATS_SEEDS } from "./sendlingStats.ts";
import { SENDLING_ELEMENTS_SEEDS } from "./sendlingElements.ts";
import { SENDLING_ELEMENT_SETS_SEEDS } from "./sendlingElementSets.ts";
import { WORKSHOP_SEEDS } from "./workshop.ts";

export interface Seed {
  id: string;
  run(ctx: SeedContext): Promise<unknown>;
}

// Season Hall's challenges read the pool and the Gem the farms and kingdoms seeds make, and mark SendRH relays.
// Rocket Run's retirement reads the challenges Season Hall's seed set.
// AirDrop Parties price their floor on a SEND/WETH pair from the factory SendRH's calls name.
// Borrow a Buddy marks its relayable moves (rhAccounts is cut in before it).
// The oracle's bootstrap waits ~45 min of real time on the testnet: it goes last, after everything that doesn't need it,
// and the Credit Union's check that its four snapshots are in comes after it (a resumed deploy finishes them).
export const SEEDS: Seed[] = [...CORE_SEEDS, ...KINGDOMS_SEEDS, ...FARMS_SEEDS, ...FRONTIER_SEEDS, ...SENDRH_SEEDS, ...SEASONS_SEEDS, ...ROCKET_SEEDS, ...PARTY_SEEDS, ...SENDLING_SEEDS, ...RENTAL_SEEDS, ...WARDROBE_SEEDS, ...PRESENTS_SEEDS, ...SUNKEN_SEEDS, ...WEARABLES_SEEDS, ...WORKSHOP_SEEDS, ...PRIZE_DRAW_SEEDS, ...RALLY_SEEDS, ...SENDLING_POCKET_SEEDS, ...REALM_SEEDS, ...CITADEL_SEEDS, ...DAY_CARE_SEEDS, ...SENDLING_STATS_SEEDS, ...SENDLING_ELEMENTS_SEEDS, ...SENDLING_ELEMENT_SETS_SEEDS, twapBootstrap, lendingOracle];
