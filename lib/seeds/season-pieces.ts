// Season Hall's wardrobe pieces (contracts/seasons/libraries/LibSeasonWardrobe.sol): for each week of a season, the
// wardrobe type each of item idx 4–9 mints (body, face, left hand, right hand, pet, Vehicle wrap), picked from the
// wardrobe catalogue the same way on every world: one-slot pieces only (no two-handed toys), the week's rarity as the
// tier (weeks 1–3 common … week 13 legendary; never cosmic, whose supply is a handful), no piece twice in a season,
// and 0 for a slot whose pieces run out (the catalogue has one wrap outside the events: week 1's). Idx 5 is a face
// piece since 2026-12-02 (it was the eyes': Season Hall's own face items are the eyewear), the Hall's own face pieces
// (catalogue `hall: "face"`) first. Since 2026-12-04 a week also hands out a pair of shoes (module shoeSlot, item idx
// 10: the catalogue's `feet` pieces, picked the same way). The wardrobe seed names the season running now and the next
// one; the deploy's upgrade does the same on a world built before (game/upgrade.mjs).
import { id as selectorOf } from "ethers";

import { CATALOGUE } from "./wardrobe.ts";

/** Item idx 4–9 → the catalogue `slot`s whose pieces go there (an either-hand "hand" piece goes in either hand). */
export const PIECE_FITS: Record<number, string[]> = { 4: ["body"], 5: ["face"], 6: ["handLeft", "hand"], 7: ["hand"], 8: ["pet"], 9: ["wrap"] };
export const PIECE_SLOTS = ["body", "face", "handLeft", "handRight", "pet", "wrap"] as const;
/** The items a week opens once Season Hall has its pieces: its own four, then the six. */
export const ITEMS_PER_WEEK = 10;
/**
 * The XP curve's days (SeasonsInit's FIRST_DAYS100, WEEK_DAYS100, WEEK_SQ_DAYS100, IDX_DAYS100: firstDays100,
 * weekDays100, weekSqDays100, idxDays100), as sendy.gg asked them until the test mode of 2026-11-25 set them all to 0.
 */
export const XP_DAYS100 = [50n, 550n, 14n, 50n] as const;

/** `season`'s pieces, weeks 1–13 by row, idx 4–9 by column (a type id, or 0). */
export function seasonPieces(season: number): number[][] {
  const pool = CATALOGUE.fits.filter((t) => t.tier <= 4 && !(t.slots && t.slots.length > 1) && !t.event); // (an event's pieces are its own: lib/seeds/presents.ts)
  const used = new Set<number>();
  const rows: number[][] = [];
  for (let week = 1; week <= 13; week++) {
    const tier = Math.min(4, Math.floor((week - 1) / 3));
    const row: number[] = [];
    for (let idx = 4; idx <= 9; idx++) {
      const fit = pool.filter((t) => PIECE_FITS[idx].includes(t.slot) && !used.has(t.id));
      // the week's tier, else the nearest below it, else any left; at a tier, the Hall's own pieces (`hall`) first
      let cands: typeof fit = [];
      for (let k = tier; k >= 0 && !cands.length; k--) {
        const at = fit.filter((t) => t.tier === k);
        cands = at.some((t) => t.hall) ? at.filter((t) => t.hall) : at;
      }
      if (!cands.length) cands = fit;
      cands.sort((a, b) => a.id - b.id);
      const pick = cands.length ? cands[(season * 7 + week * 3 + idx) % cands.length] : null;
      if (pick) used.add(pick.id);
      row.push(pick ? pick.id : 0);
    }
    rows.push(row);
  }
  return rows;
}

/** Season Hall's item idx for a week's shoes (module shoeSlot, contracts/sendlings/libraries/LibShoeSlot.sol). */
export const SHOES_IDX = 10;

/**
 * `season`'s shoes, weeks 1–13 (a type id, or 0): the catalogue's `feet` pieces picked as the six pieces are (the
 * week's tier, else the nearest below it, else any left; no pair twice a season), one pair a week.
 */
export function seasonShoes(season: number): number[] {
  const pool = CATALOGUE.fits.filter((t) => t.slot === "feet" && t.tier <= 4 && !t.event);
  const used = new Set<number>();
  const out: number[] = [];
  for (let week = 1; week <= 13; week++) {
    const tier = Math.min(4, Math.floor((week - 1) / 3));
    const fit = pool.filter((t) => !used.has(t.id));
    let cands: typeof fit = [];
    for (let k = tier; k >= 0 && !cands.length; k--) cands = fit.filter((t) => t.tier === k);
    if (!cands.length) cands = fit;
    cands.sort((a, b) => a.id - b.id);
    const pick = cands.length ? cands[(season * 7 + week * 3 + SHOES_IDX) % cands.length] : null;
    if (pick) used.add(pick.id);
    out.push(pick ? pick.id : 0);
  }
  return out;
}

/** One owner call Season Hall still needs on a world: its step key, the facet and function, its arguments, in words. */
export interface HallCall {
  key: string;
  contract: string;
  fn: string;
  args: unknown[];
  what: string;
}

/**
 * What a world's Season Hall still needs (each checked against the chain, so a second run finds nothing): its rules
 * at ITEMS_PER_WEEK items a week once it serves its pieces and the wardrobe is in (from the season running now, or the
 * last change already scheduled, on), the XP curve back (XP_DAYS100) where its days are all 0 (the practice chain's
 * test mode of 2026-11-25, which the owner took back on 2026-12-04: every item asks its season XP again), and the
 * pieces of the season running now and the next one where none are named yet. `read(contract, fn, args)` calls the
 * diamond; a view this world doesn't serve rejects.
 */
export async function seasonHallCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>): Promise<HallCall[]> {
  const big = (x: unknown) => BigInt(x as bigint);
  const v = await read("SeasonsViewFacet", "seasonRules").catch(() => null);
  if (!v) return [];
  const ru = v.rules;
  const season = big(v.season);
  // the pieces need the new Season Hall (seasonPieces) and the wardrobe's catalogue on this diamond
  const types = await read("WardrobeViewFacet", "wardrobeConfig").then((c: any) => Number(c.types)).catch(() => 0);
  const served = types > 0 && (await read("SeasonsViewFacet", "seasonPieces", [season]).then(() => true).catch(() => false));
  const calls: HallCall[] = [];
  const days = [ru.firstDays100, ru.weekDays100, ru.weekSqDays100, ru.idxDays100].map(big);
  const noXp = days.every((x) => x === 0n);
  const want = [served ? ITEMS_PER_WEEK : Number(ru.itemsPerWeek), big(ru.dayXp), ...(noXp ? XP_DAYS100 : days)];
  const have = [Number(ru.itemsPerWeek), big(ru.dayXp), ...days];
  // (a later change the owner has scheduled stands: it isn't overwritten with this season's)
  const later = [...v.scheduled].map(big).some((x) => x > season);
  if (!later && want.some((x, i) => String(x) !== String(have[i]))) {
    const from = season;
    const how = [want[0] !== have[0] ? `${want[0]} items a week` : "", noXp ? "season XP back (every item asks its XP again)" : ""].filter(Boolean).join(", ");
    calls.push({ key: "rules", contract: "SeasonsAdminFacet", fn: "seasonSetRules", args: [from, want], what: `rules from season ${from}: ${how}` });
  }
  if (served) {
    for (const s of [season, season + 1n]) {
      const rows: unknown[][] = await read("SeasonsViewFacet", "seasonPieces", [s]);
      if (rows.some((r) => r.some((x) => Number(x) !== 0))) {
        // named before idx 5 was a face piece: the weeks not open yet get this catalogue's rows (a week open now keeps
        // its piece, and a claim made stays made)
        const now = await read("SeasonsViewFacet", "seasonNow").catch(() => null);
        const first = s === season ? Number(now?.week ?? 13) + 1 : 1;
        const pieces = seasonPieces(Number(s));
        if (first > 13 || pieces.flat().some((t) => t > types)) continue;
        const w = pieces.findIndex((row, i) => i + 1 >= first && Number(rows[i][1]) !== row[1]);
        if (w < 0) continue;
        const from = Math.max(first, w + 1);
        calls.push({ key: `pieces.${s}.face`, contract: "SeasonsAdminFacet", fn: "seasonSetPieces", args: [s, from, pieces.slice(from - 1)], what: `season ${s}'s face pieces from week ${from} (idx 5: a face piece, not an eyes one)` });
        continue;
      }
      const pieces = seasonPieces(Number(s));
      if (pieces.flat().some((t) => t > types)) continue; // a catalogue this world hasn't added yet: the wardrobe seed does
      calls.push({ key: `pieces.${s}`, contract: "SeasonsAdminFacet", fn: "seasonSetPieces", args: [s, 1, pieces], what: `season ${s}'s wardrobe pieces (${pieces.flat().filter(Boolean).length} for body, face, hands, pet and Vehicle wrap)` });
    }
  }
  // its shoes (module shoeSlot: a pair a week, item idx 10), once the module and the catalogue's shoes are in: the
  // season running now and the next where none are named, and the claim relayed for a Send ID (no pop-up)
  const shoes = types > 0 && (await read("ShoeSlotViewFacet", "seasonShoes", [season]).then(() => true).catch(() => false));
  if (shoes) {
    const claim = selectorOf("seasonClaimShoes(uint256)").slice(0, 10);
    if (!(await read("RhAccountsViewFacet", "rhIsRelayable", [claim]).catch(() => true)))
      calls.push({ key: "shoes.relayable", contract: "RhAccountsAdminFacet", fn: "rhSetRelayable", args: [[claim], true], what: "the shoes' claim relayed for a Send ID (seasonClaimShoes)" });
    for (const s of [season, season + 1n]) {
      const have: unknown[] = await read("ShoeSlotViewFacet", "seasonShoes", [s]);
      if (have.some((x) => Number(x) !== 0)) continue;
      const pairs = seasonShoes(Number(s));
      if (!pairs.some(Boolean) || pairs.some((t) => t > types)) continue; // (the catalogue's shoes not added here yet)
      calls.push({ key: `shoes.${s}`, contract: "ShoeSlotAdminFacet", fn: "seasonSetShoes", args: [s, 1, pairs], what: `season ${s}'s shoes (${pairs.filter(Boolean).length}, a pair a week)` });
    }
  }
  return calls;
}
