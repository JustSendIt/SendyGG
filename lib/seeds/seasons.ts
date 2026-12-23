/**
 * Starting state for Season Hall (contracts/seasons/): season 1 started when
 * the module was cut in (SeasonsInit), so this seed sets the standing
 * challenges every season plays until the owner gives one its own, gives
 * Season 2 its own list ahead of time (season2Challenges), marks the
 * player's moves relayable (rhSetRelayable: the claims, the Send ID
 * challenges, equipping and the vault's withdrawals to the account's own
 * wallets; never the pot's SEND), and on the practice chain
 * funds a small season pot from the owner's ledger SEND so the pot can be
 * played through with the time machine.
 *
 * Every challenge reads a real view of this world for the player, by
 * staticcall (SEASONS.md, "Challenges"). Each step reads the chain first and
 * sends only what is missing; keys are `seed.season.<step>`.
 */
import { CHECK_IN, TEN_GHOSTS } from "./rocket.ts";
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

const E18 = 10n ** 18n;
const MAX = (1n << 256n) - 1n;
const ETH = 1n;
const SEND = 2n;
const KIND_LP = 1n;
const KIND_TREASURE = 8n;
const makeId = (kind: bigint, sub: bigint) => (kind << 248n) | sub;
const big = (v: unknown) => BigInt(v as bigint);

// Challenge argument modes (LibSeasons): the Send ID (else the wallet), a second argument, follow the offset.
export const ACCOUNT = 1;
export const EXTRA = 2;
export const DEREF = 4;

/** The practice chain's season pot: enough to show every rank's share. */
const LOCAL_POT = 1_000_000n * E18;

/** One challenge, as the seed writes it and the Hall's catalogue names it. */
export interface ChallengeSpec {
  key: string;
  region: "forge" | "kingdom" | "valley" | "frontier" | "town" | "world";
  title: string;
  contract: string;
  fn: string;
  mode: number;
  word: number;
  week: number;
  xp: number;
  arg: bigint;
  min: bigint;
}

/**
 * The standing set: at least one challenge in every region, opening across the
 * season's first six weeks, worth 12,150 season XP in all (about 20 days of
 * daily play at the default 600 a day). `ids` are what only the world knows:
 * the SEND/ETH pool's LP id and the Gem's treasure id.
 */
export function standingChallenges(ids: { lp: bigint; gem: bigint }): ChallengeSpec[] {
  return [
    // Forge Peak
    { key: "bank", region: "forge", title: "Keep 1,000 SEND in the Ledger Bank", contract: "LedgerFacet", fn: "balanceOf", mode: EXTRA, word: 0, week: 1, xp: 450, arg: SEND, min: 1_000n * E18 },
    // the Kingdom
    { key: "hero", region: "kingdom", title: "Own a hero", contract: "HeroViewFacet", fn: "heroIdsOf", mode: DEREF, word: 0, week: 1, xp: 750, arg: 0n, min: 1n },
    { key: "gem", region: "kingdom", title: "Bring back a Gem from a gem quest", contract: "LedgerFacet", fn: "balanceOf", mode: EXTRA, word: 0, week: 3, xp: 1_200, arg: makeId(KIND_TREASURE, ids.gem), min: 1n },
    // Send Valley
    { key: "lp", region: "valley", title: "Hold SEND/ETH pool shares", contract: "LedgerFacet", fn: "balanceOf", mode: EXTRA, word: 0, week: 2, xp: 750, arg: makeId(KIND_LP, ids.lp), min: 1n },
    { key: "vesend", region: "valley", title: "Lock SEND for veSEND voting power", contract: "StakingViewFacet", fn: "stakeVotingPower", mode: 0, word: 0, week: 2, xp: 1_200, arg: 0n, min: 1n },
    // the Frontier
    { key: "vault", region: "frontier", title: "Lock something in the Lock Vault", contract: "LockVaultViewFacet", fn: "lockVaultLocksOf", mode: DEREF, word: 0, week: 4, xp: 750, arg: 0n, min: 1n },
    { key: "restake", region: "frontier", title: "Restake for restaking power", contract: "RestakingViewFacet", fn: "restakingPowerOf", mode: 0, word: 0, week: 5, xp: 1_200, arg: 0n, min: 1n },
    // Send Town
    { key: "avatar", region: "town", title: "Give your Send ID an avatar", contract: "RhAccountsViewFacet", fn: "rhAccountProfile", mode: ACCOUNT, word: 0, week: 1, xp: 450, arg: 0n, min: 1n },
    { key: "post", region: "town", title: "Post on a wall", contract: "RhSocialViewFacet", fn: "rhSocialProfile", mode: ACCOUNT, word: 0, week: 1, xp: 450, arg: 0n, min: 1n },
    CHECK_IN, // (it took "Fly Rocket Run"'s place when Rocket Run retired, 2026-12-13: lib/seeds/rocket.ts)
    { key: "ghost", region: "town", title: "Find a ghost", contract: "RhPointsViewFacet", fn: "rhEggs", mode: ACCOUNT | DEREF, word: 2, week: 2, xp: 450, arg: 0n, min: 1n },
    { key: "community", region: "town", title: "Join a community", contract: "RhCommunityViewFacet", fn: "rhCommunitiesOf", mode: ACCOUNT | DEREF, word: 0, week: 3, xp: 750, arg: 0n, min: 1n },
    { key: "call", region: "town", title: "Make a Send Call", contract: "RhCallsViewFacet", fn: "rhCallsOfCount", mode: ACCOUNT, word: 0, week: 4, xp: 750, arg: 0n, min: 1n },
    { key: "squad", region: "town", title: "Join a Send Squad", contract: "RhSquadViewFacet", fn: "rhSquadMemberOf", mode: ACCOUNT | DEREF, word: 0, week: 5, xp: 750, arg: 0n, min: 1n },
    { key: "level", region: "town", title: "Reach on-chain XP level 20 (Rocket Rider)", contract: "RhPointsViewFacet", fn: "rhPoints", mode: ACCOUNT | DEREF, word: 3, week: 6, xp: 1_800, arg: 0n, min: 20n },
  ];
}

/** Season 2, "Moontide" (game/public/meta/seasons/2.json): its items' ids start at 2 << 16. */
export const SEASON2 = 2n;
const S2_FIRST_HEAD = (2n << 16n) | (1n << 8n); // week 1's head: every Season 2 head id is at least this
const S2_FIRST_TRAIL = S2_FIRST_HEAD | 3n; // week 1's trail: every Season 2 trail id is at least this

/**
 * Season 2's own challenges: the standing set (every season plays it) and six more that use what the world
 * gained since Season 1. A challenge can only read a view of the diamond, so these are the parts of the new
 * world that are on-chain: AirDrop Parties (a catch lands in the catcher's AirDrop wallet, a host's open
 * party is on record), the season's own items worn (the loadout), ghosts found and the on-chain XP level.
 * The sky race, sky stars, swimming, launch pads and quirks live in the game server's own tables, not on the
 * diamond, so no challenge can read them (contracts/seasons/SEASONS.md, "Season 2").
 * `party` is false in a world built without AirDrop Parties (an optional module): its two are left out,
 * because seasonSetChallenges refuses a selector the diamond does not serve.
 * 21 challenges (at most 32), 15,300 season XP in all: the standing set's 12,150 and 3,150 more.
 */
export function season2Challenges(ids: { lp: bigint; gem: bigint }, o: { party: boolean } = { party: true }): ChallengeSpec[] {
  const own: ChallengeSpec[] = [
    { key: "catch", region: "world", title: "Catch an AirDrop Party drop (claim it before you redeem)", contract: "PartyViewFacet", fn: "partyWalletOf", mode: ACCOUNT, word: 1, week: 1, xp: 450, arg: 0n, min: E18 },
    { key: "hat", region: "town", title: "Wear a Moontide hat", contract: "SeasonsViewFacet", fn: "seasonLoadout", mode: ACCOUNT, word: 0, week: 1, xp: 300, arg: 0n, min: S2_FIRST_HEAD },
    { key: "trail", region: "town", title: "Leave a Moontide trail", contract: "SeasonsViewFacet", fn: "seasonLoadout", mode: ACCOUNT, word: 3, week: 2, xp: 300, arg: 0n, min: S2_FIRST_TRAIL },
    { key: "host", region: "world", title: "Host an AirDrop Party (claim it while the party is open)", contract: "PartyViewFacet", fn: "partyHostedBy", mode: ACCOUNT, word: 0, week: 3, xp: 750, arg: 0n, min: 1n },
    TEN_GHOSTS, // (in place of the Rocket Run flight cashed out at 2×: lib/seeds/rocket.ts)
    { key: "sergeant", region: "town", title: "Reach on-chain XP level 30 (Send Sergeant)", contract: "RhPointsViewFacet", fn: "rhPoints", mode: ACCOUNT | DEREF, word: 3, week: 8, xp: 900, arg: 0n, min: 30n },
  ];
  return [...standingChallenges(ids), ...own.filter((c) => o.party || c.contract !== "PartyViewFacet")];
}

/** A challenge spec as the contract takes it: [selector, mode, word, week, xp, arg, min]. */
export const challengeTuple = (iface: (name: string) => { getFunction(fn: string): { selector: string } | null }, c: ChallengeSpec) =>
  [iface(c.contract).getFunction(c.fn)!.selector, c.mode, c.word, c.week, c.xp, c.arg, c.min] as const;

/** Whether a list read from the chain is exactly `want` (field by field). */
export const sameList = (list: unknown[][], want: readonly (readonly unknown[])[]) =>
  list.length === want.length && list.every((c, i) => want[i].every((v, k) => String(c[k]).toLowerCase() === String(v).toLowerCase()));

/**
 * The player's moves the game server may relay: none moves SEND or ETH (the pot's claim is the wallet's own).
 * seasonWithdrawItem moves an item only from the account's vault to one of its own linked wallets.
 */
export const RELAYABLE = ["seasonClaimItem", "seasonClaimChallenge", "seasonEquip", "seasonClaimCrown", "seasonWithdrawItem"];

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
/** Whether the diamond serves `selector` (the loupe). */
const serves = async (ctx: SeedContext, selector: string) =>
  BigInt((await read<string>(ctx, "DiamondLoupeFacet", "facetAddress", [selector])) || 0) !== 0n;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.season.${key}`, { to: ctx.diamond, contract, fn, args });

export const season: Seed = {
  id: "season",
  async run(ctx) {
    const { r } = ctx;
    // what only this world knows: the SEND/ETH pool's LP id and the Gem's treasure id
    const pool = big(await read(ctx, "AmmFacet", "ammPoolOf", [ETH, SEND]));
    const gem = big(await read(ctx, "TreasureFacet", "treasureFind", ["Gem"]));
    if (!pool || !gem) throw new Error("the standing challenges need the SEND/ETH pool and the Gem (the farms and kingdoms seeds run first)");
    const specs = standingChallenges({ lp: pool, gem });
    const want = specs.map((c) => challengeTuple(r.iface, c));

    // the standing set: what every season without its own plays (season 1 has none of its own)
    const now = (await read<bigint[]>(ctx, "SeasonsViewFacet", "seasonNow"))[0];
    const [list] = await read<[unknown[][], boolean]>(ctx, "SeasonsViewFacet", "seasonChallenges", [now === 0n ? 1n : now]);
    if (!sameList(list, want)) await at(ctx, "standing", "SeasonsAdminFacet", "seasonSetStandingChallenges", [want]);

    // Season 2's own list, set ahead while season 2 has not ended (a world past it leaves it as it is). The
    // world's other parts must be cut in first: AirDrop Parties only when this world has them.
    let season2: { key: string; region: string; title: string; fn: string; week: number; xp: number }[] | null = null;
    if (now <= SEASON2) {
      const party = await serves(ctx, r.iface("PartyViewFacet").getFunction("partyWalletOf")!.selector);
      const s2 = season2Challenges({ lp: pool, gem }, { party });
      const want2 = s2.map((c) => challengeTuple(r.iface, c));
      const [list2, own2] = await read<[unknown[][], boolean]>(ctx, "SeasonsViewFacet", "seasonChallenges", [SEASON2]);
      if (!own2 || !sameList(list2, want2)) await at(ctx, "season2", "SeasonsAdminFacet", "seasonSetChallenges", [SEASON2, want2]);
      season2 = s2.map((c) => ({ key: c.key, region: c.region, title: c.title, fn: `${c.contract}.${c.fn}`, week: c.week, xp: c.xp }));
    }

    // the relay: claims, Send ID challenges, equipping and the vault's withdrawals go through the game server
    // with no pop-up. A world seeded before a move was added marks just that one, under its own step key.
    const sel = (fn: string) => r.iface("SeasonsFacet").getFunction(fn)!.selector;
    const missing: string[] = [];
    for (const fn of RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)]))) missing.push(fn);
    if (missing.length) await at(ctx, missing.length === RELAYABLE.length ? "relayable" : `relayable.${missing.join(".")}`, "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(sel), true]);

    // the practice chain: a pot for the season running now, from the owner's ledger SEND
    let pot = 0n;
    if (ctx.net === "local" && now > 0n) {
      pot = big((await read<Record<string, unknown>>(ctx, "SeasonsViewFacet", "seasonPot", [now])).funded);
      if (pot === 0n) {
        const have = big(await read(ctx, "LedgerFacet", "balanceOf", [r.deployer, SEND]));
        if (have < LOCAL_POT) {
          await r.send("seed.season.approve", { to: ctx.sendToken, contract: "MockSendToken", fn: "approve", args: [ctx.diamond, MAX] });
          await at(ctx, "deposit", "LedgerFacet", "ledgerDepositSend", [LOCAL_POT - have]);
        }
        await at(ctx, "pot", "SeasonsAdminFacet", "seasonFundPot", [now, LOCAL_POT]);
        pot = LOCAL_POT;
      }
    }
    return {
      season: Number(now),
      challenges: specs.map((c, i) => ({ id: i, key: c.key, region: c.region, title: c.title, fn: `${c.contract}.${c.fn}`, week: c.week, xp: c.xp })),
      relayable: RELAYABLE,
      pot: pot.toString(),
      season2,
    };
  },
};

export const SEASONS_SEEDS: Seed[] = [season];
