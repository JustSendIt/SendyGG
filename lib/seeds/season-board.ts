/**
 * Only real players win a season (the owner, 2026-12-13): the game's own Send IDs (the owner's house mark, `rhSetHouse`)
 * hold no place on Season Hall's board, so the crowns and the pot go to the next players (LibSeasons, SEASONS.md "Only
 * players win"). Season XP keeps the board right by itself as it is earned. What it can't do is give a place a house
 * Send ID held to a player who was kept off the board and isn't earning now: `seasonPlace` does, for anyone.
 *
 * `seasonBoardCalls(read)` asks the chain whether the running season's board would change (an eth_call of
 * `seasonPlace` with every Send ID) and gives the one call that puts it right: [] when it is. game/upgrade.mjs runs it
 * with the owner's other steps, so a mark the owner sets between two updates is followed up by the next.
 */
export const SEASON_PLACE_MAX = 256; // SEASON_MAX_LOADOUTS: the most Send IDs one call takes

export async function seasonBoardCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>) {
  const now = await read("SeasonsViewFacet", "seasonNow").catch(() => null);
  const season = now ? BigInt(now[0]) : 0n;
  if (season === 0n) return []; // (no Season Hall on this world, or season 1 hasn't started)
  const count = Number(await read("RhAccountsViewFacet", "rhAccountCount"));
  const out: { key: string; label: string; contract: string; fn: string; args: unknown[]; what: string }[] = [];
  for (let first = 1; first <= count; first += SEASON_PLACE_MAX) {
    const ids = Array.from({ length: Math.min(SEASON_PLACE_MAX, count - first + 1) }, (_, i) => BigInt(first + i));
    const changed = BigInt(await read("SeasonsFacet", "seasonPlace", [season, ids]));
    if (changed > 0n) out.push({ key: `seasonBoard.${season}.${first}`, label: "Season Hall", contract: "SeasonsFacet", fn: "seasonPlace", args: [season, ids], what: `season ${season}'s board is the players' (${changed} move(s): the game's own Send IDs leave, players take their places)` });
  }
  return out;
}
