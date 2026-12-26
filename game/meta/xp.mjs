/**
 * Sendy Universe's one level (owner, 2026-12-04: "Sendy Universe all points earned go towards their level in the game").
 * A Send ID's Universe XP is counted here, by the game server, and it never goes down. It is the sum of:
 *
 *   (a) the chain's own rewards: the amount of every RhPointsAwarded event for the account (the game's ~100 action
 *       kinds, the daily check-in, ghosts, the in-game Wall, calls and follows), summed as the events come. The chain's
 *       points counter keeps running underneath (Season XP, Sendling XP and the Sendlands' quest steps
 *       read it), and its daily decay (RhPointsDecayed) never touches the sum. A walker of its own reads only these
 *       events, from a cursor kept in this store (uxp_meta `cursor`), a range at a time in one transaction with the
 *       sums; each account also keeps the place (block, log) of the last event it counted, so a cursor that goes back
 *       never counts one twice. An award SendRH.com's operator posted through the bridge (an RhSiteAwarded in the same
 *       transaction: SendRH.com's own, not the game's; the bridge is off today) is left out.
 *   (b) the scores this server keeps (SCORE_XP, the one table): sky rings, stars, ski runs and tricks, golf rounds, Sky
 *       Circuit laps, Send Sports wins, BASE jumps and AirDrop Party catches, and the Quirk Hunt's finds, Send Colosseum
 *       matches, Send Racing laps and Send Surfing waves (which the page counted as its own XP before). Each pays a fixed XP, up to a daily cap
 *       (UTC day) per kind, called by the module that kept the score, once, when it was new.
 *   (c) the XP the chain gave to something of the player's instead of to the player (EXTRA_XP, the one table; owner,
 *       2026-12-14: "make everything in the world give XP to the user's overall level, so leveling up a sendling helps
 *       level up your overall level, but each sendling gets their individual levels"): what their Sendlings earned, one
 *       for one, to the Send ID that earned it (the rider, who fed the treat, who the drop names, the builder), and the
 *       Season Hall's challenges. It is read from the same events by the same walker, never paid on the chain (an award
 *       there would also be season XP, and move places). A Sendling's own XP and level are only read.
 *
 * Part (c) began after the world did, so each row keeps what came up to the block it began at (`past`) apart from what
 * came since (`now`), and EXTRA_XP says which of the two counts. The walker first reads the whole past; then one
 * transaction puts the table in force (applyExtra) and writes what it gave each Send ID, before and after, in uxp_credit.
 * Until then nothing of (c) shows. A change to the table is applied the same way at the next start; one that would take
 * XP or a level from anyone is refused. To undo it: start a build without (c); its tables are the only ones it writes.
 *
 *   (d) the steps only the page sees (meta/steps.mjs STEP_XP, the one table; owner, 2026-12-14): the story's chapters, the
 *       campaign's steps, the Grand Tour, the Codex and the daily quests. The page says a step is done; this server pays
 *       only what the table says, each once (the daily ones once a UTC day), under a cap per kind and UTC day (a once-only
 *       step over it is owed, and paid as room opens), never for a step a save had done before (d) began on this store
 *       (the step switch: stepsAll), never as season XP. Kept in uxp_score as kind "page.<kind>", so (b)'s sums count it.
 *
 * The level is levelInfo(total) of public/js/meta/levels.js (the chain's own 381 levels and titles), never shown below
 * the account's floor (uxp_floor): at the switch (the first start of this build on a save: floorAll), every Send ID's
 * floor is the higher of its on-chain level then and the level its save showed (the HUD's old local level), so nobody
 * drops a level; a Send ID first seen later is floored at its on-chain level then (ensure). Guests without a Send ID
 * have no row here: their level stays the page's own. Nothing a page sends is ever counted but (d), and only by its table.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { AbiCoder, keccak256, encodeBytes32String, id as keccakId } from "ethers";
import { openText } from "../sendrh/atrest.mjs";
import { levelForXp, levelInfo } from "../public/js/meta/levels.js";
import { ACCOUNT_STEPS, STEP_XP, saveSteps, stepKey, stepValue } from "./steps.mjs";
const STEP_GRACE = 10 * 60_000;

/** topic0 of LibRhPoints' award event, and of the bridge's own (RhPointsSiteFacet). */
export const AWARDED = keccakId("RhPointsAwarded(uint256,bytes32,bytes32,uint256,uint256,uint256)").toLowerCase();
export const SITE_AWARDED = keccakId("RhSiteAwarded(uint256,bytes32,bytes32,uint256,uint256)").toLowerCase();

/**
 * The scores this server keeps, each a fixed XP up to `cap` times a UTC day per Send ID. One table, so the rules are
 * in one place (game/meta/test/xp.test.mjs checks every kind is paid by some module and every cap holds).
 */
export const SCORE_XP = Object.freeze({
  ring: { xp: 10, cap: 20, what: "a sky ring taken first (rings.mjs)" },
  star: { xp: 15, cap: 20, what: "a star: of space, a region's shards, a Glitchdex type (progress.star)" },
  skiRun: { xp: 10, cap: 10, what: "a finished slalom run (ski.mjs)" },
  skiTrick: { xp: 2, cap: 50, what: "a landed ski trick (ski.mjs)" },
  golfRound: { xp: 40, cap: 3, what: "a finished round of Send Golf (golf.mjs)" },
  circuitLap: { xp: 8, cap: 15, what: "a clean lap of the Send Sky Circuit (circuit.mjs)" },
  sportsWin: { xp: 25, cap: 5, what: "a Send Sports match won (sports.mjs)" },
  baseJump: { xp: 15, cap: 6, what: "a safe BASE jump off the Send Spire (peak.mjs)" },
  partyCatch: { xp: 5, cap: 20, what: "an AirDrop Party drop caught (party.mjs)" },
  // the other scores the server judges, so that everything earned in Sendy Universe counts
  quirkFind: { xp: 25, cap: 25, what: "a Quirk Hunt quirk found the first time (quirks.mjs: HUNT_XP)" },
  huntComplete: { xp: 150, cap: 1, what: "every Quirk Hunt quirk found (quirks.mjs: HUNT_ALL_XP)" },
  colosseumMatch: { xp: 20, cap: 6, what: "a Send Colosseum match played to its end (colosseum.mjs)" },
  colosseumWin: { xp: 30, cap: 6, what: "a Send Colosseum match won (colosseum.mjs)" },
  racingLap: { xp: 8, cap: 15, what: "a lap of a Send Racing race (racing.mjs)" },
  skiingRun: { xp: 12, cap: 12, what: "a run finished in a Send Skiing race (skiing.mjs)" },
  surfingWave: { xp: 8, cap: 15, what: "a wave of 5 or better in a Send Surfing heat (surfing.mjs)" },
  climbTop: { xp: 12, cap: 12, what: "a wall climbed to the top in a Send Climbing race (climbing.mjs)" },
  royaleMatch: { xp: 20, cap: 6, what: "a Send Royale match played (royale.mjs)" },
  royaleWin: { xp: 60, cap: 3, what: "a Send Royale match won: the last one, or team, standing (royale.mjs)" },
  arenaMatch: { xp: 12, cap: 8, what: "a Send Royale Arenas match played (royale.mjs)" },
  arenaWin: { xp: 25, cap: 5, what: "a Send Royale Arenas match won: your team, or you alone, on top (royale.mjs)" },
  skateLine: { xp: 4, cap: 25, what: "a Sendy Skate line of 2,000 points or more, landed (skate.mjs)" },
  skateSession: { xp: 15, cap: 6, what: "a Sendy Skate party session skated to its end (skate.mjs)" },
  skateWin: { xp: 40, cap: 3, what: "a Sendy Skate party session won: the highest total (skate.mjs)" },
  // the World Kit's quests (kitworlds.mjs): each step the server judged, once a world; a world's whole loop, once
  kitStep: { xp: 10, cap: 30, what: "a World Kit quest step done the first time (kitworlds.mjs)" },
  kitQuest: { xp: 100, cap: 3, what: "a World Kit world's whole quest done the first time (kitworlds.mjs)" },
});

/**
 * Part (c): the XP the chain gave a player's Sendling, or their season alone, and whether it counts toward the player's
 * level: `past`, what came before part (c) began; `now`, what comes after. Not here, because it is nobody's new XP: a
 * send-off (one Sendling's XP moved to another). SENDLING_REASONS names every Sendling XP reason of the contracts.
 */
export const EXTRA_XP = Object.freeze({
  rideAlong: { past: true, now: true, what: "a Sendling's share of what its player earned (SendlingRideSettled: the rider)" },
  treat: { past: true, now: true, what: "an XP treat (SendlingTreatFed: who fed it)" },
  drop: { past: true, now: true, what: "an XP drop (SendlingXpDropClaimed: the Send ID its list names)" },
  workshop: { past: true, now: true, what: "a workshop build's XP for the builder's Sendling (WorkshopBuildDelivered: the builder)" },
  start: { past: false, now: false, what: "the level a Sendling was adopted at: rolled, not earned (SendlingAdopted: who adopted it)" },
  challenge: { past: false, now: true, what: "a Season Hall challenge (SeasonChallengeClaimed: season XP alone until now)" },
});
/** Every Sendling XP reason of the contracts (its bytes32 as text): the kind of EXTRA_XP it is, or null (never counted). */
export const SENDLING_REASONS = Object.freeze({ rideAlong: "rideAlong", treat: "treat", drop: "drop", "workshop.build": "workshop", start: "start", sendOff: null });

/**
 * Season XP moves with the overall XP (owner, 2026-12-14: "have the XP totals be correlated to the overall XP total of
 * the User's account"), from the day this build first ran on a store (`seasonFrom`) and never before it. The chain
 * already counts part (a) as season XP (LibRhPoints' hook) and Season Hall's challenges; this server posts the rest of
 * what counts (SEASON_XP) through the operator's seasonServerCredit (contracts/seasons/SeasonServerCreditFacet.sol): each
 * post once (its ref), at most the chain's day cap per Send ID, never for a house account. Ride-along XP is never posted:
 * it is paid from season XP itself, so posting it would compound. What a post couldn't fit in a day goes the next.
 */
export const SEASON_XP = Object.freeze({
  score: { what: "every score this server keeps (SCORE_XP), each under its own daily cap" },
  treat: { what: "an XP treat fed (EXTRA_XP.treat)" },
  drop: { what: "an XP drop claimed (EXTRA_XP.drop)" },
  workshop: { what: "a workshop build (EXTRA_XP.workshop)" },
});
/** Never posted as season XP, and why. */
export const SEASON_LEFT_OUT = Object.freeze({
  chain: "part (a): the chain's own awards are season XP already",
  challenge: "Season Hall's challenges are season XP already",
  rideAlong: "it is paid from season XP: posting it would compound",
  start: "never earned",
});
/** The Starter Pass: 30 tiers of 1,200 XP (public/js/engine/meta.js PASS), the page XP a save had at the switch at most. */
export const PASS_STEP = 1200;
export const PASS_TIERS = 30;
/** House accounts (RH_FLAG_HOUSE): play, but hold no season place and get no season XP from this server. */
const HOUSE = 16;
const SEASON_BATCH = 100;

const topic = (sig) => keccakId(sig).toLowerCase();
/** topic0 of the events part (c) reads. */
export const EXTRA_EVENTS = Object.freeze({
  rode: topic("SendlingRideSettled(uint256,uint256,uint256,uint256,uint256)"),
  xp: topic("SendlingXp(uint256,uint256,uint256,bytes32)"),
  fed: topic("SendlingTreatFed(uint256,uint256,uint8)"),
  dropped: topic("SendlingXpDropClaimed(uint256,uint256,uint256,uint256)"),
  adopted: topic("SendlingAdopted(uint256,uint256,uint8,uint8,uint8[6],uint256)"),
  built: topic("WorkshopBuildDelivered(uint256,uint256,address,uint256,bool)"),
  challenge: topic("SeasonChallengeClaimed(uint256,uint256,uint256,uint256,uint256)"),
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS uxp_meta (k TEXT PRIMARY KEY, v TEXT);
-- (a) the chain's rewards, summed; block/ix: the last event counted (never counted again)
CREATE TABLE IF NOT EXISTS uxp_chain (account INTEGER PRIMARY KEY, xp INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, block INTEGER NOT NULL DEFAULT -1, ix INTEGER NOT NULL DEFAULT -1);
-- (b) the server's scores, a row per kind and UTC day (n: how many, xp: what they paid, capped)
CREATE TABLE IF NOT EXISTS uxp_score (account INTEGER NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, xp INTEGER NOT NULL, PRIMARY KEY (account, kind, day));
-- the level a Send ID is never shown below (chain: its on-chain level then, save: its save's old local level)
CREATE TABLE IF NOT EXISTS uxp_floor (account INTEGER PRIMARY KEY, level INTEGER NOT NULL, chain INTEGER, save INTEGER, at INTEGER NOT NULL);
-- (c) the XP of the player's Sendlings and challenges, by kind (EXTRA_XP): up to the block it began at, and since; block/ix as above
CREATE TABLE IF NOT EXISTS uxp_extra (account INTEGER NOT NULL, kind TEXT NOT NULL, past INTEGER NOT NULL DEFAULT 0, now INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, block INTEGER NOT NULL DEFAULT -1, ix INTEGER NOT NULL DEFAULT -1, PRIMARY KEY (account, kind));
-- who adopted each Sendling (a start level given later, by an upgrade, names no player)
CREATE TABLE IF NOT EXISTS uxp_adopter (id TEXT PRIMARY KEY, account INTEGER NOT NULL);
-- what putting EXTRA_XP in force gave each Send ID (rules: that table; why: the XP by kind), never changed after
-- the season XP this server owes the chain (SEASON_XP): what each Send ID earned since seasonFrom, by UTC day and kind
CREATE TABLE IF NOT EXISTS uxp_season (account INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, xp INTEGER NOT NULL, PRIMARY KEY (account, day, kind));
-- each post of it (seasonServerCredit): its ref, once; state: pending (kept before it goes), done, or house (never sent)
CREATE TABLE IF NOT EXISTS uxp_season_post (ref TEXT PRIMARY KEY, account INTEGER NOT NULL, day TEXT NOT NULL, seq INTEGER NOT NULL, amount INTEGER NOT NULL, season INTEGER NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL);
-- the Starter Pass from the switch: base, the page XP a save had then (at most the whole pass); at_xp, the overall XP then
CREATE TABLE IF NOT EXISTS uxp_pass (account INTEGER PRIMARY KEY, base INTEGER NOT NULL, at_xp INTEGER NOT NULL, at INTEGER NOT NULL);
-- every Starter Pass tier a Send ID claimed, kept for good (the saves' claims at the switch, and every claim since)
CREATE TABLE IF NOT EXISTS uxp_pass_claim (account INTEGER NOT NULL, tier INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, tier));
-- (d) each page step this server has heard of, once: paid, owed (over the day's cap: paid as room opens) or had (done in a
-- save before (d) began: never paid); day: the UTC day it was paid on, or heard on
CREATE TABLE IF NOT EXISTS uxp_step (account INTEGER NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, xp INTEGER NOT NULL, state TEXT NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, kind, key));
CREATE INDEX IF NOT EXISTS uxp_step_owed ON uxp_step (state, account, at);
CREATE TABLE IF NOT EXISTS uxp_credit (rules TEXT NOT NULL, account INTEGER NOT NULL, before INTEGER NOT NULL, added INTEGER NOT NULL, after INTEGER NOT NULL, level_before INTEGER NOT NULL, level_after INTEGER NOT NULL, why TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (rules, account));
`;

const TOO_BIG = /more than|too many|limit|exceed|range|timeout|timed out|response size|10000/i;
const utcDay = (t) => new Date(t).toISOString().slice(0, 10);
const lc = (s) => String(s ?? "").toLowerCase();

const ZERO = 0n;
const word = (data, i) => BigInt("0x" + (String(data ?? "0x").slice(2 + 64 * i, 2 + 64 * (i + 1)) || "0"));
const textOf = (hex) => Buffer.from(String(hex ?? "").replace(/^0x/, ""), "hex").toString("latin1").replace(/\0+$/, "");

/**
 * The credits of part (c) in a range's logs: [{ kind, account, amount, block, ix }], and who adopted which Sendling
 * ([id, account]). A SendlingXp names no player, so it is matched inside its own transaction: the treat's eater and the
 * adopted Sendling are named by the event after it, the builder by the one before. `adopterOf(id)`: who adopted a
 * Sendling earlier (an upgrade gave it a start level later), or null.
 */
export function extraCredits(logs, adopterOf = () => null) {
  const E = EXTRA_EVENTS;
  const out = [];
  const adopted = [];
  const before = new Map(); // id -> account, adopted in this range
  let tx = null;
  let waiting = new Map(); // `${kind}:${id}` -> the XP seen in this transaction with no player named yet
  let builder = null;
  const give = (kind, account, amount, l) => out.push({ kind, account, amount, block: l.block, ix: l.ix });
  const settle = () => {
    // a start level with no adoption beside it: an upgrade's, for a Sendling adopted before
    for (const [k, w] of waiting) if (k.startsWith("start:")) give("start", before.get(w.id) ?? BigInt(adopterOf(w.id) ?? 0), w.amount, w);
    waiting = new Map();
    builder = null;
  };
  const rows = logs.map((l) => ({ t: lc(l.topics?.[0]), topics: l.topics, data: l.data, tx: lc(l.transactionHash), block: Number(BigInt(l.blockNumber)), ix: Number(BigInt(l.logIndex)) })).sort((a, b) => a.block - b.block || a.ix - b.ix);
  for (const l of rows) {
    if (l.tx !== tx) settle(), (tx = l.tx);
    const arg = (i) => BigInt(l.topics[i]);
    if (l.t === E.rode) give("rideAlong", arg(2), word(l.data, 2), l);
    else if (l.t === E.dropped) give("drop", arg(3), word(l.data, 0), l);
    else if (l.t === E.challenge) give("challenge", arg(3), word(l.data, 0), l);
    else if (l.t === E.built) builder = arg(2);
    else if (l.t === E.xp) {
      const kind = SENDLING_REASONS[textOf(l.topics[2])];
      const id = String(arg(1));
      if (kind === "workshop" && builder !== null) give("workshop", builder, word(l.data, 0), l);
      else if (kind === "treat" || kind === "start") {
        const had = waiting.get(`${kind}:${id}`);
        waiting.set(`${kind}:${id}`, { id, amount: word(l.data, 0) + (had?.amount ?? ZERO), block: l.block, ix: l.ix });
      }
    } else if (l.t === E.fed || l.t === E.adopted) {
      const kind = l.t === E.fed ? "treat" : "start";
      const id = String(arg(1));
      if (kind === "start") adopted.push([id, arg(2)]), before.set(id, arg(2));
      const w = waiting.get(`${kind}:${id}`);
      if (w) give(kind, arg(2), w.amount, l), waiting.delete(`${kind}:${id}`);
    }
  }
  settle();
  const real = (a) => a > ZERO && a <= BigInt(Number.MAX_SAFE_INTEGER);
  return { credits: out.filter((x) => real(x.account) && x.amount > ZERO).sort((a, b) => a.block - b.block || a.ix - b.ix), adopted: adopted.filter(([, a]) => real(a)) };
}

/** The HUD's old local level of a save's XP (public/js/state.js levelOf: 200 + 150·(L − 1) XP from L to L + 1). */
export function legacyLevel(xp) {
  let L = 1;
  let left = Math.max(0, Math.floor(Number(xp) || 0));
  let need = 200;
  while (left >= need && L < 100_000) {
    left -= need;
    L++;
    need = 200 + 150 * (L - 1);
  }
  return L;
}

/**
 * The levels the saves showed before the switch: Map(Send ID → the highest old local level of any save that is its).
 * The practice world's visitors' saves (<save>/visitors/saves/<wallet>.json) and the testnet's players'
 * (<save>/players/<wallet>.json, acct-<Send ID>.json), each opened with the save's keyring. `accountOf(wallet)`: the
 * chain's rhAccountOf. `saveId`: the world's (a save from an earlier world is not this world's player).
 */
export async function savedLevels({ saveDir, keys, accountOf, saveId = null }) {
  const out = new Map();
  const dirs = [path.join(saveDir, "visitors", "saves"), path.join(saveDir, "players")];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      const m = /^(0x[0-9a-f]{40}|acct-([1-9][0-9]{0,15}))\.json$/.exec(f);
      if (!m) continue;
      let save = null;
      try {
        const text = openText(keys, readFileSync(path.join(dir, f), "utf8"));
        save = text ? JSON.parse(text) : null;
      } catch {
        continue; // a save this ring can't open isn't counted
      }
      if (!save || !(Number(save.xp) > 0) || (saveId && save.saveId && lc(save.saveId) !== lc(saveId))) continue;
      let account = m[2] ? Number(m[2]) : 0;
      if (!account) account = Number(await accountOf(m[1]).catch(() => 0n));
      if (!(account > 0)) continue;
      out.set(account, Math.max(out.get(account) ?? 1, legacyLevel(save.xp)));
    }
  }
  return out;
}

/**
 * The steps every save had done (meta/steps.mjs saveSteps): Map(Send ID → [[kind, key], …]), for the step switch (no
 * back-pay). `day`: the UTC day of the switch (a save's daily steps of that day count as done). A save that can't be
 * read or makes no sense is skipped (logged by `log`); a wallet whose Send ID the chain can't say throws, so the switch
 * waits and reads again rather than miss its steps.
 */
export async function savedSteps({ saveDir, keys, accountOf, saveId = null, day, codexFns = null, log = () => {} }) {
  const out = new Map();
  for (const dir of [path.join(saveDir, "visitors", "saves"), path.join(saveDir, "players")]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      const m = /^(0x[0-9a-f]{40}|acct-([1-9][0-9]{0,15}))\.json$/.exec(f);
      if (!m) continue;
      let save = null;
      try {
        const text = openText(keys, readFileSync(path.join(dir, f), "utf8"));
        save = text ? JSON.parse(text) : null;
      } catch {
        continue;
      }
      if (!save || (saveId && save.saveId && lc(save.saveId) !== lc(saveId))) continue;
      let steps;
      try {
        steps = saveSteps(save, day, codexFns);
      } catch (e) {
        log(`universe xp: the step switch skips ${f}: ${e.message}`);
        continue;
      }
      if (!steps.length) continue;
      let account = m[2] ? Number(m[2]) : 0;
      if (!account) account = Number(await accountOf(m[1])); // (the chain didn't answer: throws, and the switch waits)
      if (!(account > 0)) continue;
      out.set(account, [...(out.get(account) ?? []), ...steps]);
    }
  }
  return out;
}

/**
 * The Starter Pass the saves had at the switch: Map(Send ID → { xp, claimed }): the highest page XP of any save that is
 * its (at most the whole pass, PASS_STEP × PASS_TIERS), and every tier any of them claimed. The same saves and rules as
 * savedLevels.
 */
export async function savedPasses({ saveDir, keys, accountOf, saveId = null }) {
  const out = new Map();
  const dirs = [path.join(saveDir, "visitors", "saves"), path.join(saveDir, "players")];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      const m = /^(0x[0-9a-f]{40}|acct-([1-9][0-9]{0,15}))\.json$/.exec(f);
      if (!m) continue;
      let save = null;
      try {
        const text = openText(keys, readFileSync(path.join(dir, f), "utf8"));
        save = text ? JSON.parse(text) : null;
      } catch {
        continue;
      }
      if (!save || (saveId && save.saveId && lc(save.saveId) !== lc(saveId))) continue;
      const xp = Math.min(PASS_STEP * PASS_TIERS, Math.max(0, Math.floor(Number(save.xp) || 0)));
      const claimed = Object.keys(save.meta?.pass ?? {}).map(Number).filter((t) => Number.isInteger(t) && t >= 1 && t <= PASS_TIERS);
      if (!xp && !claimed.length) continue;
      let account = m[2] ? Number(m[2]) : 0;
      if (!account) account = Number(await accountOf(m[1]).catch(() => 0n));
      if (!(account > 0)) continue;
      const was = out.get(account) ?? { xp: 0, claimed: [] };
      out.set(account, { xp: Math.max(was.xp, xp), claimed: [...new Set([...was.claimed, ...claimed])].sort((a, b) => a - b) });
    }
  }
  return out;
}

/** The ref of a season post: (account, UTC day, its number that day), so a post sent again is the same post. */
export function seasonRef(account, day, seq) {
  const dayNo = Math.floor(Date.parse(day + "T00:00:00Z") / 86_400_000);
  return keccak256(AbiCoder.defaultAbiCoder().encode(["bytes32", "uint256", "uint256", "uint256"], [encodeBytes32String("season.server"), BigInt(account), BigInt(dayNo), BigInt(seq)]));
}

/**
 * @param o.db      the meta store (store.mjs openStore: db.tx)
 * @param o.chain   the net's rhChain (ready, blockNumber, logs, view, has)
 * @param o.saved   async () => Map(Send ID → its save's old local level): what floorAll reads at the switch
 * @param o.savedStep async (day, codexFns) => Map(Send ID → [[kind, key], …]): the steps its saves had done (savedSteps)
 * @param o.codex   () => Set of "fn:Facet.name" a player can use (meta/steps.mjs codexFns), read once, when first asked
 */
export function createUniverseXp({ db, chain, clock = Date.now, log = () => {}, saved = async () => new Map(), savedPass = async () => new Map(), savedStep = async () => new Map(), codex = () => new Set(), intervalMs = 3000, extra = EXTRA_XP, postMs = 10 * 60_000 }) {
  db.exec(SCHEMA);
  const q = {
    meta: db.prepare("SELECT v FROM uxp_meta WHERE k = ?"),
    setMeta: db.prepare("INSERT INTO uxp_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"),
    add: db.prepare(
      "INSERT INTO uxp_chain (account, xp, n, block, ix) VALUES (?, ?, 1, ?, ?) ON CONFLICT(account) DO UPDATE SET xp = xp + excluded.xp, n = n + 1, block = excluded.block, ix = excluded.ix WHERE block < excluded.block OR (block = excluded.block AND ix < excluded.ix)",
    ),
    chainOf: db.prepare("SELECT xp FROM uxp_chain WHERE account = ?"),
    scoreOf: db.prepare("SELECT COALESCE(SUM(xp), 0) AS xp FROM uxp_score WHERE account = ?"),
    dayRow: db.prepare("SELECT n, xp FROM uxp_score WHERE account = ? AND kind = ? AND day = ?"),
    putDay: db.prepare("INSERT INTO uxp_score (account, kind, day, n, xp) VALUES (?, ?, ?, 1, ?) ON CONFLICT(account, kind, day) DO UPDATE SET n = n + 1, xp = xp + excluded.xp"),
    today: db.prepare("SELECT kind, n, xp FROM uxp_score WHERE account = ? AND day = ?"),
    floorOf: db.prepare("SELECT level FROM uxp_floor WHERE account = ?"),
    floorAt: db.prepare("SELECT at FROM uxp_floor WHERE account = ?"),
    putFloor: db.prepare(
      "INSERT INTO uxp_floor (account, level, chain, save, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET level = MAX(level, excluded.level), chain = COALESCE(excluded.chain, chain), save = COALESCE(excluded.save, save)",
    ),
    resetChain: db.prepare("DELETE FROM uxp_chain"),
    addExtra: db.prepare(
      "INSERT INTO uxp_extra (account, kind, past, now, n, block, ix) VALUES (?, ?, ?, ?, 1, ?, ?) ON CONFLICT(account, kind) DO UPDATE SET past = past + excluded.past, now = now + excluded.now, n = n + 1, block = excluded.block, ix = excluded.ix WHERE block < excluded.block OR (block = excluded.block AND ix < excluded.ix)",
    ),
    adopt: db.prepare("INSERT INTO uxp_adopter (id, account) VALUES (?, ?) ON CONFLICT(id) DO NOTHING"),
    adopter: db.prepare("SELECT account FROM uxp_adopter WHERE id = ?"),
    extraRows: db.prepare("SELECT kind, past, now FROM uxp_extra WHERE account = ?"),
    extraAccounts: db.prepare("SELECT DISTINCT account FROM uxp_extra ORDER BY account"),
    credit: db.prepare("INSERT INTO uxp_credit (rules, account, before, added, after, level_before, level_after, why, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    credited: db.prepare("SELECT COALESCE(SUM(added), 0) AS xp FROM uxp_credit WHERE account = ?"),
    resetExtra: [db.prepare("DELETE FROM uxp_extra"), db.prepare("DELETE FROM uxp_adopter"), db.prepare("DELETE FROM uxp_credit")],
    addSeason: db.prepare("INSERT INTO uxp_season (account, day, kind, xp) VALUES (?, ?, ?, ?) ON CONFLICT(account, day, kind) DO UPDATE SET xp = xp + excluded.xp"),
    seasonOwed: db.prepare(
      "SELECT e.account, e.day, e.xp - COALESCE(p.sent, 0) AS owed FROM (SELECT account, day, SUM(xp) AS xp FROM uxp_season GROUP BY account, day) e LEFT JOIN (SELECT account, day, SUM(amount) AS sent FROM uxp_season_post GROUP BY account, day) p ON p.account = e.account AND p.day = e.day WHERE e.xp - COALESCE(p.sent, 0) > 0 ORDER BY e.day, e.account",
    ),
    seasonPosts: db.prepare("SELECT COUNT(*) AS n FROM uxp_season_post WHERE account = ? AND day = ?"),
    putPost: db.prepare("INSERT INTO uxp_season_post (ref, account, day, seq, amount, season, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    pending: db.prepare("SELECT ref, account, day, seq, amount FROM uxp_season_post WHERE state = 'pending' ORDER BY at, account"),
    postDone: db.prepare("UPDATE uxp_season_post SET state = 'done', season = ? WHERE ref = ?"),
    seasonOf: db.prepare("SELECT kind, SUM(xp) AS xp FROM uxp_season WHERE account = ? GROUP BY kind"),
    seasonSent: db.prepare("SELECT state, SUM(amount) AS xp FROM uxp_season_post WHERE account = ? GROUP BY state"),
    resetSeason: [db.prepare("DELETE FROM uxp_season"), db.prepare("DELETE FROM uxp_season_post")],
    passOf: db.prepare("SELECT base, at_xp, at FROM uxp_pass WHERE account = ?"),
    putPass: db.prepare("INSERT INTO uxp_pass (account, base, at_xp, at) VALUES (?, ?, ?, ?) ON CONFLICT(account) DO NOTHING"),
    passRows: db.prepare("SELECT account, base, at_xp FROM uxp_pass"),
    setPass: db.prepare("UPDATE uxp_pass SET base = ?, at_xp = ? WHERE account = ?"),
    claims: db.prepare("SELECT tier FROM uxp_pass_claim WHERE account = ? ORDER BY tier"),
    claim: db.prepare("INSERT INTO uxp_pass_claim (account, tier, at) VALUES (?, ?, ?) ON CONFLICT(account, tier) DO NOTHING"),
    creditSince: db.prepare("SELECT COALESCE(SUM(added), 0) AS xp FROM uxp_credit WHERE account = ? AND at >= ?"),
    stepRow: db.prepare("SELECT state FROM uxp_step WHERE account = ? AND kind = ? AND key = ?"),
    putStep: db.prepare("INSERT INTO uxp_step (account, kind, key, xp, state, day, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account, kind, key) DO NOTHING"),
    owed: db.prepare("SELECT kind, key, xp FROM uxp_step WHERE state = 'owed' AND account = ? ORDER BY at, kind, key"),
    owedAccounts: db.prepare("SELECT DISTINCT account FROM uxp_step WHERE state = 'owed'"),
    payOwed: db.prepare("UPDATE uxp_step SET state = 'paid', day = ? WHERE account = ? AND kind = ? AND key = ? AND state = 'owed'"),
    stepsOf: db.prepare("SELECT kind, state, COUNT(*) AS n, COALESCE(SUM(xp), 0) AS xp FROM uxp_step WHERE account = ? GROUP BY kind, state"),
    owedOf: db.prepare("SELECT kind, key, xp FROM uxp_step WHERE state = 'owed' AND account = ? AND kind = ? ORDER BY at, key LIMIT ?"),
    owedKinds: db.prepare("SELECT DISTINCT kind FROM uxp_step WHERE state = 'owed' AND account = ?"),
    pruneDaily: db.prepare("DELETE FROM uxp_step WHERE kind IN ('fotd', 'quest', 'quests') AND day < ?"),
    resetSteps: db.prepare("DELETE FROM uxp_step"),
  };
  const meta = { get: (k) => q.meta.get(k)?.v ?? null, set: (k, v) => q.setMeta.run(k, String(v)) };
  // the season switch, once per store: { at, block }: the time this build first ran on it, and the head its walker first
  // read to (set by the first tick). Nothing earned before it is ever posted as season XP.
  const seasonFrom = () => {
    const v = meta.get("seasonFrom");
    return v ? JSON.parse(v) : null;
  };
  if (!seasonFrom()) meta.set("seasonFrom", JSON.stringify({ at: clock(), block: null }));
  const seasonOn = (at) => at >= Number(seasonFrom()?.at ?? Infinity);
  // part (c)'s table as it is in force on this store: { kind: [past, now] }, or null until the past is read (applyExtra)
  const wanted = JSON.stringify(Object.fromEntries(Object.entries(extra).map(([k, r]) => [k, [r.past ? 1 : 0, r.now ? 1 : 0]])));
  let inForce = null;
  let board$ = null;
  function useRules(text) {
    inForce = text ? JSON.parse(text) : null;
    const kinds = (i) => Object.entries(inForce ?? {}).filter(([, r]) => r[i]).map(([k]) => `'${k.replace(/[^A-Za-z]/g, "")}'`).join(", ");
    board$ = db.prepare(
      `SELECT account, SUM(x) AS xp FROM (SELECT account, xp AS x FROM uxp_chain UNION ALL SELECT account, xp AS x FROM uxp_score UNION ALL SELECT account, past * (kind IN (${kinds(0)})) + now * (kind IN (${kinds(1)})) AS x FROM uxp_extra) GROUP BY account HAVING SUM(x) > 0 ORDER BY SUM(x) DESC, account ASC LIMIT ?`,
    );
  }
  useRules(meta.get("extraRules"));
  /** A Send ID's XP of part (c) under a table, by kind: { kind: xp }, the ones with any. */
  const extraBy = (account, rules = inForce) => Object.fromEntries((rules ? q.extraRows.all(Number(account)) : []).map((r) => [r.kind, Number(r.past) * (rules[r.kind]?.[0] ?? 0) + Number(r.now) * (rules[r.kind]?.[1] ?? 0)]).filter(([, xp]) => xp > 0));
  const extraOf = (account, rules = inForce) => Object.values(extraBy(account, rules)).reduce((s, xp) => s + xp, 0);
  let span = Math.min(chain.adapter?.logSpan ?? 100_000, 200_000);
  const maxSpan = span;
  let running = null;
  let timer = null;
  let stopped = false;
  let lastError = null;
  let lastRefusal = null;
  const ensuring = new Map(); // account -> the floor read in flight
  let flooring = null; // the switch's run in flight
  let passing = null; // the pass switch's run in flight
  let stepping = null; // the step switch's
  let stepRetryAt = 0; // when the step switch may try again
  let settledDay = null; // the UTC day owed page steps were last paid on (the tick's)
  const settledOn = new Map(); // Send ID → the UTC day its owed page steps were last paid on
  let posting = null; // a season post in flight
  let postTimer = null;

  /** The Send ID's Universe XP and level: { xp, chain, scores, extra, floor, level, title, at, next }. */
  function of(account, rules = inForce) {
    const a = Number(account);
    if (!(a > 0)) return null;
    const chainXp = Number(q.chainOf.get(a)?.xp ?? 0);
    const scores = Number(q.scoreOf.get(a)?.xp ?? 0);
    const floor = Number(q.floorOf.get(a)?.level ?? 1);
    const more = extraOf(a, rules);
    return { ...levelInfo(chainXp + scores + more, floor), chain: chainXp, scores, extra: more, floor };
  }
  /** What putting part (c) in force gave this Send ID at once (uxp_credit): no level-up it made is one to celebrate. */
  const credited = (account) => Number(q.credited.get(Number(account))?.xp ?? 0);
  /** The same Send ID as `of`, without that: what a page from before part (c) is told, so it celebrates nothing. */
  function withoutCredit(account) {
    const x = of(account);
    const less = x ? credited(account) : 0;
    return less ? { ...x, ...levelInfo(x.xp - less, x.floor), extra: x.extra - less } : x;
  }
  /**
   * Puts this build's EXTRA_XP in force once the whole past is read: one transaction, with a row in uxp_credit for each
   * Send ID it gives XP to. Refused when it would take XP or a level from anyone. True once this build's is in force.
   */
  function applyExtra() {
    if (meta.get("extraRules") === wanted) return true;
    const next = JSON.parse(wanted);
    const rows = [];
    for (const { account } of q.extraAccounts.all()) {
      const a = of(account), b = of(account, next);
      if (b.xp < a.xp || b.level < a.level) {
        if (lastRefusal !== wanted) log(`universe xp: this build's extra XP would take some from Send ID #${account}: left as it was`);
        lastRefusal = wanted;
        return false;
      }
      if (b.xp > a.xp) rows.push([account, a.xp, b.xp - a.xp, b.xp, a.level, b.level, JSON.stringify(extraBy(account, next))]);
    }
    db.tx(() => {
      for (const r of rows) q.credit.run(wanted, ...r, clock());
      meta.set("extraRules", wanted);
    });
    useRules(wanted);
    if (rows.length) log(`universe xp: extra XP in force: ${rows.reduce((s, r) => s + r[2], 0)} XP to ${rows.length} Send ID${rows.length === 1 ? "" : "s"}, ${rows.filter((r) => r[5] > r[4]).length} up a level or more`);
    return true;
  }
  /** What a presence card or a nameplate shows: { level, title } (strings and numbers only: safe in JSON). */
  const plate = (account) => {
    const x = of(account);
    return x ? { level: x.level, title: x.title } : null;
  };

  /**
   * A score the server kept (SCORE_XP[kind]), for a Send ID, now: the XP it paid (0 past the day's cap, for a guest, or
   * for a kind the table doesn't know). The module calls it once, when the score was new.
   */
  function score(account, kind, at = clock()) {
    const a = Number(account);
    const rule = Object.hasOwn(SCORE_XP, kind) ? SCORE_XP[kind] : null;
    if (!(a > 0) || !rule) return 0;
    const day = utcDay(at);
    return db.tx(() => {
      const row = q.dayRow.get(a, kind, day);
      const n = Number(row?.n ?? 0);
      const pay = n >= rule.cap ? 0 : rule.xp;
      q.putDay.run(a, kind, day, pay);
      if (pay > 0 && seasonOn(at)) q.addSeason.run(a, day, "score", pay); // (SEASON_XP: the chain is told by postSeason)
      return pay;
    });
  }
  /** Today's scores of a Send ID: { kind: { n, xp, cap } } (the Tower's "today" line; a page step's kind is "page.<kind>"). */
  function today(account, at = clock()) {
    const out = {};
    for (const r of q.today.all(Number(account), utcDay(at))) out[r.kind] = { n: Number(r.n), xp: Number(r.xp), cap: SCORE_XP[r.kind]?.cap ?? STEP_XP[r.kind.replace(/^page\./, "")]?.cap ?? 0 };
    return out;
  }

  // --- (d) the page's steps (meta/steps.mjs) ---------------------------------------------------------------------------
  let codexSet = null;
  const fns = () => (codexSet ??= codex());
  const stepDay = (a, kind, day) => Number(q.dayRow.get(a, `page.${kind}`, day)?.n ?? 0);
  /**
   * A step the page says a Send ID did (STEP_XP[kind], `id`): { xp } paid now, { xp: 0, owed: true } when the day's cap
   * is reached (a once-only step: paid as room opens), or { xp: 0, why } (a guest, a kind or id the table doesn't know,
   * a step heard before or a save had done, the daily cap, the all-three bonus before three quests, or before the switch).
   */
  function step(account, kind, id, at = clock(), pageDay = null) {
    const a = Number(account);
    const rule = Object.hasOwn(STEP_XP, kind) ? STEP_XP[kind] : null;
    if (!(a > 0)) return { xp: 0, why: "guest" };
    if (!rule) return { xp: 0, why: "kind" };
    if (!meta.get("stepped")) return { xp: 0, why: "not yet" };
    const xp = stepValue(kind, id, fns());
    if (!xp) return { xp: 0, why: "id" };
    // a daily step is the page's UTC day's when that is within 10 minutes of this server's clock: one done just before
    // 00:00 that arrives just after it, or a device clock a few minutes fast (each day still pays once, under its cap)
    const near = pageDay && (pageDay === utcDay(at - STEP_GRACE) || pageDay === utcDay(at + STEP_GRACE));
    const day = rule.daily && near ? pageDay : utcDay(at), key = stepKey(kind, id, day);
    const later = settleSteps(a, at); // (owed steps first: oldest first)
    const out = db.tx(() => {
      if (q.stepRow.get(a, kind, key)) return { xp: 0, why: "once" };
      if (kind === "quests" && stepDay(a, "quest", day) < STEP_XP.quest.cap) return { xp: 0, why: "three first" };
      if (stepDay(a, kind, day) >= rule.cap) {
        if (!rule.once) return { xp: 0, why: "cap" };
        q.putStep.run(a, kind, key, xp, "owed", day, at);
        return { xp: 0, owed: true };
      }
      q.putStep.run(a, kind, key, xp, "paid", day, at);
      q.putDay.run(a, `page.${kind}`, day, xp); // (never season XP: nobody checked it)
      return { xp };
    });
    return later ? { ...out, later } : out;
  }
  /**
   * Pays a Send ID's owed steps, oldest first, as far as today's caps allow: the XP it paid. Once a UTC day per Send ID:
   * a step is owed only when its day's cap is full, so room opens on a later day and never again the same day.
   */
  function settleSteps(account, at = clock()) {
    const a = Number(account), day = utcDay(at);
    if (settledOn.get(a) === day) return 0;
    if (settledOn.size > 50_000) settledOn.clear(); // (a day's worth at most matters)
    const paid = db.tx(() => {
      let paid = 0;
      for (const { kind } of q.owedKinds.all(a)) {
        const room = (STEP_XP[kind]?.cap ?? 0) - stepDay(a, kind, day);
        if (room <= 0) continue;
        for (const r of q.owedOf.all(a, kind, room)) {
          q.payOwed.run(day, a, r.kind, r.key);
          q.putDay.run(a, `page.${r.kind}`, day, Number(r.xp));
          paid += Number(r.xp);
        }
      }
      return paid;
    });
    settledOn.set(a, day); // (only once it went through: a busy store tries again on the next step or tick)
    return paid;
  }
  /** A Send ID's page steps: { kind: { paid, owed, had: n } } (counts), and the XP paid and owed. */
  function stepsOf(account) {
    const out = {};
    for (const r of q.stepsOf.all(Number(account))) ((out[r.kind] ??= { paid: 0, owed: 0, had: 0 })[r.state] = Number(r.n));
    return out;
  }
  /**
   * The step switch, once per store, after the level switch (floored): every step a save had done (its chapters, campaign
   * steps, tour stops, Codex masteries, and the day's quests and function of the day) is kept as had, never paid, so (d)
   * pays only steps done from now on. Waits (and runs again later) when the saves can't be read; true once done.
   */
  async function stepsAll() {
    if (meta.get("stepped")) return true;
    const day = utcDay(clock());
    let before, count = 0;
    try {
      before = await savedStep(day, fns());
      // the campaign's Send ID steps are the account's, not a save's: every Send ID there is now has had them
      if (chain.has?.("rhAccountCount")) count = Number(await chain.view("rhAccountCount", []));
    } catch (e) {
      log(`universe xp: the saves' steps couldn't be read (${e.message}): the step switch waits`);
      return false;
    }
    let n = 0;
    db.tx(() => {
      for (const [a, steps] of before) for (const [kind, key] of steps) if (kind !== "codex" || stepValue("codex", key, fns())) n += q.putStep.run(a, kind, key, 0, "had", day, clock()).changes;
      for (let a = 1; a <= count; a++) for (const id of ACCOUNT_STEPS) n += q.putStep.run(a, "campaign", id, 0, "had", day, clock()).changes;
      meta.set("stepped", JSON.stringify({ at: clock(), accounts: before.size, sendIds: count, steps: n }));
    });
    log(`universe xp: the step switch: ${n} step${n === 1 ? "" : "s"} ${before.size} Send ID${before.size === 1 ? "" : "s"}' saves had done are kept, never paid`);
    return true;
  }

  /** The chain's level for a Send ID now (rhPoints, or rhPointsOf + the table), or null when it can't be read. */
  async function chainLevel(account) {
    try {
      if (chain.has?.("rhPoints")) {
        const v = await chain.view("rhPoints", [account]);
        return Number(v.level ?? v[3]);
      }
      if (chain.has?.("rhPointsOf")) return levelForXp(Number(await chain.view("rhPointsOf", [account])));
      return 1;
    } catch {
      return null;
    }
  }
  // --- the Starter Pass from the switch -------------------------------------------------------------------------------
  /** A Send ID's pass row, made the first time it's asked for after the pass switch (base 0: page XP counts no more). */
  function passRow(account) {
    const a = Number(account);
    let row = q.passOf.get(a);
    if (!row && meta.get("passed")) {
      q.putPass.run(a, 0, of(a).xp, clock());
      row = q.passOf.get(a);
    }
    return row ?? null;
  }
  /**
   * A Send ID's Starter Pass: the page XP its saves had at the switch, plus the overall XP it gained since (never the
   * XP a later table change gave at once for the past: uxp_credit). { xp, open (the tiers it may claim), into, step,
   * tiers, claimed (every tier it ever claimed, kept for good) }, or null before the switch (the page counts it then).
   */
  function pass(account) {
    const a = Number(account);
    if (!(a > 0)) return null;
    const row = passRow(a);
    if (!row) return null;
    const lump = Number(q.creditSince.get(a, Number(row.at))?.xp ?? 0);
    const xp = Number(row.base) + Math.max(0, of(a).xp - Number(row.at_xp) - lump);
    const open = Math.min(PASS_TIERS, Math.floor(xp / PASS_STEP));
    return { xp, open, into: open >= PASS_TIERS ? PASS_STEP : xp % PASS_STEP, step: PASS_STEP, tiers: PASS_TIERS, claimed: q.claims.all(a).map((r) => Number(r.tier)) };
  }
  /** Claims tier `tier` for a Send ID once its pass has reached it: the pass after (a tier claimed before: as it is), or null. */
  function claimPass(account, tier) {
    const a = Number(account), t = Number(tier);
    if (!(a > 0) || !Number.isInteger(t) || t < 1 || t > PASS_TIERS) return null;
    const p = pass(a);
    if (!p) return null;
    if (p.claimed.includes(t)) return p;
    if (t > p.open) return null;
    q.claim.run(a, t, clock());
    return pass(a);
  }
  /**
   * The pass switch, once per store, after the walker has read to the head: every Send ID the chain has starts its
   * pass from its saves' page XP (the highest; at most the whole pass) and its overall XP now, and keeps every tier its
   * saves claimed. Stops (and runs again later) when the chain can't be read; true once done.
   */
  async function passAll() {
    if (meta.get("passed")) return true;
    const world = await chain.ready();
    if (!world?.diamond || !chain.has?.("rhAccountCount")) return false;
    let count;
    try {
      count = Number(await chain.view("rhAccountCount", []));
    } catch {
      return false;
    }
    const before = await savedPass().catch((e) => (log(`universe xp: the saves' Starter Passes couldn't be read (${e.message}): each starts at 0`), new Map()));
    db.tx(() => {
      for (let a = 1; a <= count; a++) {
        const s = before.get(a);
        q.putPass.run(a, Math.min(PASS_STEP * PASS_TIERS, Number(s?.xp ?? 0)), of(a).xp, clock());
        for (const t of s?.claimed ?? []) q.claim.run(a, t, clock());
      }
      meta.set("passed", JSON.stringify({ at: clock(), accounts: count, fromSaves: before.size }));
    });
    log(`universe xp: the Starter Pass switch: ${count} Send ID${count === 1 ? "" : "s"} (${before.size} with a save's pass)`);
    return true;
  }

  // --- season XP to the chain (SEASON_XP) -----------------------------------------------------------------------------
  /** What a Send ID earned towards its season since the switch, and what of it went to the chain: { earned, posted, pending, house }. */
  function seasonOf(account) {
    const a = Number(account);
    const earned = q.seasonOf.all(a).reduce((s, r) => s + Number(r.xp), 0);
    const by = Object.fromEntries(q.seasonSent.all(a).map((r) => [r.state, Number(r.xp)]));
    return { earned, posted: by.done ?? 0, pending: by.pending ?? 0, house: by.house ?? 0 };
  }
  const houseOf = async (a) => {
    try {
      return (Number((await chain.view("rhAccount", [a])).flags) & HOUSE) !== 0;
    } catch {
      return null;
    }
  };
  /**
   * One season post: posts kept before they went are checked (landed: done) or sent again as they were; then what each
   * Send ID is owed, up to what the chain's day cap still takes today (the rest goes another day), at most 100 rows.
   * A house account's is marked and never sent. Each post is written before it goes, so a restart never posts twice.
   * Answers the rows sent.
   */
  async function postSeason() {
    if (!(await chain.deployed?.("seasonServerCredit"))) return 0;
    const now = await chain.view("seasonNow", []);
    const season = Number(now?.season ?? now?.[0] ?? 0);
    if (!(season > 0)) return 0;
    const again = [];
    for (const r of q.pending.all()) {
      const seen = await chain.view("seasonServerCreditRefSeen", [r.ref]).catch(() => null);
      if (seen === null) return 0;
      if (seen) q.postDone.run(season, r.ref);
      else again.push({ account: Number(r.account), amount: Number(r.amount), ref: r.ref });
    }
    const room = new Map(), house = new Map(), fresh = [];
    for (const o of q.seasonOwed.all()) {
      if (again.length + fresh.filter((f) => f.state === "pending").length >= SEASON_BATCH) break;
      const a = Number(o.account);
      if (!house.has(a)) house.set(a, await houseOf(a));
      if (house.get(a) === null) continue;
      if (house.get(a)) {
        fresh.push({ a, day: o.day, amount: Number(o.owed), state: "house" });
        continue;
      }
      if (!room.has(a)) {
        const t = await chain.view("seasonServerCreditToday", [a]).catch(() => null);
        if (!t) continue;
        const left = Number(t.cap ?? t[1]) - Number(t.paid ?? t[0]) - again.filter((r) => r.account === a).reduce((s, r) => s + r.amount, 0);
        room.set(a, Math.max(0, left));
      }
      const amount = Math.min(Number(o.owed), room.get(a));
      if (amount <= 0) continue;
      room.set(a, room.get(a) - amount);
      fresh.push({ a, day: o.day, amount, state: "pending" });
    }
    if (fresh.length)
      db.tx(() => {
        for (const f of fresh) {
          const seq = Number(q.seasonPosts.get(f.a, f.day).n);
          f.ref = seasonRef(f.a, f.day, seq);
          q.putPost.run(f.ref, f.a, f.day, seq, f.amount, season, f.state, clock());
        }
      });
    const rows = [...again, ...fresh.filter((f) => f.state === "pending").map((f) => ({ account: f.a, amount: f.amount, ref: f.ref }))];
    if (!rows.length) return 0;
    const hash = await chain.send("seasonServerCredit", [season, rows.map((r) => [r.account, r.amount, r.ref])], "operator");
    const rc = await chain.receipt?.(hash).catch(() => null);
    if (Number(rc?.status) === 1) db.tx(() => rows.forEach((r) => q.postDone.run(season, r.ref)));
    return rows.length;
  }
  function postNow() {
    posting ??= postSeason()
      .catch((e) => (log(`universe xp: the season post: ${e.message}`), 0))
      .finally(() => (posting = null));
    return posting;
  }

  /** A Send ID first seen after the switch: floored at its on-chain level now, once. */
  function ensure(account) {
    const a = Number(account);
    if (!(a > 0) || q.floorOf.get(a)) return Promise.resolve(of(a));
    if (ensuring.has(a)) return ensuring.get(a);
    const p = (async () => {
      const L = await chainLevel(a);
      if (L !== null && !q.floorOf.get(a)) q.putFloor.run(a, Math.max(1, L), L, null, clock());
      passRow(a);
      return of(a);
    })().finally(() => ensuring.delete(a));
    ensuring.set(a, p);
    return p;
  }
  /**
   * The switch, once per save: every Send ID the chain has is floored at the higher of its on-chain level now and its
   * save's old local level. Stops (and runs again later) when the chain can't be read; true once done.
   */
  async function floorAll() {
    if (meta.get("floored")) return true;
    const world = await chain.ready();
    if (!world?.diamond || !chain.has?.("rhAccountCount")) return false;
    let count;
    try {
      count = Number(await chain.view("rhAccountCount", []));
    } catch {
      return false;
    }
    const before = await saved().catch((e) => (log(`universe xp: the saves' levels couldn't be read (${e.message}): floored at the chain's alone`), new Map()));
    const rows = [];
    for (let a = 1; a <= count; a++) {
      const L = await chainLevel(a);
      if (L === null) return false; // the chain didn't answer: the whole switch runs again later
      const s = before.get(a) ?? null;
      rows.push([a, Math.max(1, L, s ?? 1), L, s]);
    }
    db.tx(() => {
      for (const [a, level, L, s] of rows) q.putFloor.run(a, level, L, s, clock());
      meta.set("floored", JSON.stringify({ at: clock(), accounts: count, fromSaves: before.size }));
    });
    log(`universe xp: the switch floored ${count} Send ID${count === 1 ? "" : "s"} (${before.size} with an older save level)`);
    return true;
  }

  // --- (a) the chain's rewards, and (c) what it gave the player's Sendlings and season ------------------------------
  const num = (k) => {
    const v = meta.get(k);
    return v === null || v === "" ? null : Number(v);
  };
  const cursor = () => num("cursor");
  const TOPICS = [AWARDED, SITE_AWARDED, ...Object.values(EXTRA_EVENTS)];
  /**
   * One pass: every event of (a) and (c) from the cursor to the head, summed per account. Answers the events counted.
   * (c) has a cursor of its own (`extraCursor`): behind (a)'s on a store from before it, or after a build without it ran.
   * The two are read together from the one further back; nothing is counted twice (each row keeps its last event).
   */
  async function tick() {
    const world = await chain.ready();
    if (!world?.diamond) return 0;
    const start = Number(world.startBlock ?? 0);
    // another world on this store (a redeployed testnet diamond): its rewards are another world's Send IDs'
    const id = `${lc(world.diamond)}@${start}`;
    const was = meta.get("world");
    if (was !== id) {
      db.tx(() => {
        if (was) {
          // the Starter Pass keeps what it gained in the old world (folded into its base), then counts on from the new
          const gained = q.passRows.all().map((r) => [Number(r.account), Number(r.base) + Math.max(0, of(Number(r.account)).xp - Number(r.at_xp))]);
          q.resetChain.run();
          for (const x of q.resetExtra) x.run();
          for (const x of q.resetSeason) x.run(); // another world's season: nothing owed to this one
          q.resetSteps.run(); // another world's Send IDs: its page steps are read again from the saves (the step switch)
          meta.set("stepped", "");
          settledOn.clear();
          for (const k of ["cursor", "extraCursor", "extraFrom", "extraRules"]) meta.set(k, "");
          for (const [a, base] of gained) q.setPass.run(base, of(a).xp, a);
          meta.set("seasonFrom", JSON.stringify({ at: Number(seasonFrom()?.at ?? clock()), block: start - 1 }));
        }
        meta.set("world", id);
      });
      useRules(meta.get("extraRules"));
      if (was) log(`universe xp: a new world (${id}): the chain's rewards are counted again from block ${start}`);
    }
    if (!flooring && !meta.get("floored")) flooring = floorAll().catch((e) => log(`universe xp: the switch: ${e.message}`)).finally(() => (flooring = null));
    const head = await chain.blockNumber();
    if (num("extraFrom") === null) meta.set("extraFrom", head); // the last block of `past`: where part (c) began, once
    const began = num("extraFrom");
    if (seasonFrom().block === null) meta.set("seasonFrom", JSON.stringify({ ...seasonFrom(), block: head })); // the season switch's block, once
    const seasonBlock = Number(seasonFrom().block);
    const at = cursor(), extraAt = num("extraCursor");
    let from = at === null || extraAt === null ? start : Math.min(at, extraAt) + 1;
    let counted = 0;
    while (from <= head && !stopped) {
      const end = Math.min(head, from + span - 1);
      let logs;
      try {
        logs = await chain.logs(from, end, [TOPICS]);
      } catch (e) {
        if (TOO_BIG.test(String(e?.message)) && span > 1) {
          span = Math.max(1, Math.floor(span / 2));
          continue;
        }
        throw e;
      }
      const live = (logs ?? []).filter((l) => !l.removed);
      const site = new Set(live.filter((l) => lc(l.topics?.[0]) === SITE_AWARDED).map((l) => lc(l.transactionHash)));
      const awards = live
        .filter((l) => lc(l.topics?.[0]) === AWARDED && !site.has(lc(l.transactionHash)))
        .map((l) => ({ account: BigInt(l.topics[1]), amount: BigInt("0x" + (String(l.data).slice(2 + 64, 2 + 128) || "0")), block: Number(BigInt(l.blockNumber)), ix: Number(BigInt(l.logIndex)) }))
        .filter((x) => x.account > 0n && x.account <= BigInt(Number.MAX_SAFE_INTEGER) && x.amount > 0n)
        .sort((a, b) => a.block - b.block || a.ix - b.ix);
      const more = extraCredits(live, (a) => q.adopter.get(a)?.account ?? null);
      db.tx(() => {
        for (const x of awards) counted += q.add.run(Number(x.account), Number(x.amount), x.block, x.ix).changes;
        for (const [a, account] of more.adopted) q.adopt.run(a, Number(account));
        for (const x of more.credits) {
          const n = q.addExtra.run(Number(x.account), x.kind, x.block <= began ? Number(x.amount) : 0, x.block <= began ? 0 : Number(x.amount), x.block, x.ix).changes;
          counted += n;
          // season XP it owes the chain (SEASON_XP; never ride-along, challenges or start levels): earned after the switch
          if (n && x.block > seasonBlock && Object.hasOwn(SEASON_XP, x.kind)) q.addSeason.run(Number(x.account), utcDay(clock()), x.kind, Number(x.amount));
        }
        meta.set("cursor", Math.max(cursor() ?? end, end));
        meta.set("extraCursor", end);
      });
      from = end + 1;
      if (span < maxSpan) span = Math.min(maxSpan, span * 2);
    }
    if ((num("extraCursor") ?? -1) >= began) applyExtra();
    // the Starter Pass's switch, once the walker has read to the head (so each pass starts from the overall XP then)
    if (!passing && !meta.get("passed") && meta.get("floored") && !stopped) passing = passAll().catch((e) => log(`universe xp: the pass switch: ${e.message}`)).finally(() => (passing = null));
    if (!stepping && !meta.get("stepped") && meta.get("floored") && !stopped && clock() >= stepRetryAt) {
      stepping = stepsAll()
        .then((done) => (stepRetryAt = done ? 0 : clock() + 5 * 60_000)) // (a switch that couldn't read waits 5 minutes)
        .catch((e) => ((stepRetryAt = clock() + 5 * 60_000), log(`universe xp: the step switch: ${e.message}`)))
        .finally(() => (stepping = null));
    }
    // a new UTC day: owed page steps are paid as its room opens, and old days' daily records go
    if (meta.get("stepped") && settledDay !== utcDay(clock())) {
      settledDay = utcDay(clock());
      for (const r of q.owedAccounts.all()) {
        try {
          settleSteps(r.account);
        } catch (e) {
          settledDay = null; // (the next tick tries the rest again)
          log(`universe xp: owed page steps for #${r.account}: ${e.message}`);
        }
      }
      q.pruneDaily.run(utcDay(clock() - 3 * 86_400_000));
    }
    return counted;
  }
  function poke() {
    running ??= tick()
      .then((n) => ((lastError = null), n))
      .catch((e) => {
        if (String(e?.message) !== String(lastError?.message)) log(`universe xp: ${e.message}`);
        lastError = e;
        return 0;
      })
      .finally(() => (running = null));
    return running;
  }
  function start() {
    stopped = false;
    const loop = async () => {
      await poke();
      if (!stopped) (timer = setTimeout(loop, intervalMs)), timer.unref?.();
    };
    timer = setTimeout(loop, 50);
    timer.unref?.();
    const post = async () => {
      await postNow();
      if (!stopped) (postTimer = setTimeout(post, postMs)), postTimer.unref?.();
    };
    postTimer = setTimeout(post, Math.min(postMs, 60_000));
    postTimer.unref?.();
  }
  async function stop() {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(postTimer);
    await running?.catch(() => {});
    await posting?.catch(() => {});
    await passing?.catch(() => {});
  }
  /** The top `n` Send IDs by Universe XP: [{ account, xp, level, title }]. */
  function board(n = 20) {
    return board$.all(Math.max(1, Math.min(100, Number(n) || 20))).map((r) => {
      const x = of(Number(r.account));
      return { account: Number(r.account), xp: x.xp, level: x.level, title: x.title };
    });
  }

  /** When the game first knew this Send ID (its floor's time: the switch, or its first hello or page since), or null. */
  const seenAt = (account) => q.floorAt.get(Number(account))?.at ?? null;
  return { of, withoutCredit, credited, extraBy, plate, score, step, stepsOf, stepsAll, settleSteps, today, ensure, seenAt, floorAll, tick, poke, start, stop, board, cursor, pass, claimPass, passAll, seasonOf, postSeason, postNow, status: () => ({ cursor: cursor(), span, error: lastError?.message ?? null, floored: meta.get("floored") }) };
}
