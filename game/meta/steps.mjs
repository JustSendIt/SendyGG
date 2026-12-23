/**
 * Part (d) of the overall level (meta/xp.mjs; owner, 2026-12-14: "make everything in the world give XP to the user's
 * overall level"): the steps only the page sees. The story's chapters, the campaign's steps, the Grand Tour, the Codex
 * (a contract function used the first time, and the function of the day) and the daily quests. The page tells this server
 * a step is done (POST /api/rh/meta/step); the server can't see it happen, so it pays only what this table says: each
 * once (the daily ones, once a UTC day), under a cap per kind and UTC day, never to a guest, never for a step a save had
 * done before this part began (no back-pay), and never as season XP (it isn't checked, so it decides no place or prize).
 * What the page shows (+XP) is the page's own; these tables are what counts. test/steps.test.mjs reads the page's data
 * (engine/story.js CHAPTERS, campaign.js, state.js QUEST_POOL, meta/tour-stops.js) and holds these to it.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { FINALE, STOPS, STOP_XP } from "../public/js/meta/tour-stops.js";

/** A story chapter finished: 150 + 50 × its number (engine/story.js). */
export const CHAPTER_XP = Object.freeze({
  spark: 200, kingdom: 250, arms: 300, valley: 350, harvest: 400, council: 450, finance: 500,
  town: 550, lab: 600, crown: 650, legends: 700, frontier: 750, boomtown: 800,
});
/** A campaign step done (campaign.js; a step with no xp pays 50). Not the owner's own (OWNER_STEPS): no player can do them. */
export const CAMPAIGN_XP = Object.freeze({
  faucet: 60, deposit: 80, loupe: 50, hallmarks: 50, void: 50, "k-hero": 80,
  "k-train": 40, "k-wake": 30, "k-quest": 50, "k-quest-end": 50, "k-fight": 60, "k-shop": 40,
  "k-equip": 40, "k-craft": 60, "k-treasure": 50, "k-arena": 60, "k-settle": 50, "k-daily": 30,
  "k-market": 60, "f-lp": 60, "f-swap": 50, "f-stake": 70, "f-farm": 60, "f-vote": 60,
  "f-bribe": 50, "f-curve": 50, "f-referral": 30, "f-fees": 40, "f-revenue": 50, "f-twap": 30,
  "f-grant": 50, "f-bounty": 50, "f-drop": 50, "f-premium": 40, "f-ladder": 50, "f-nftpool": 60,
  "f-nftloan": 60, "f-card": 30, pocket: 60, "lab-add": 60, "lab-power": 40, "lab-echo": 40,
  "lab-replace": 70, "lab-remove": 60, "lab-init": 60, "lab-multi": 60, "lab-atomic": 60, "crown-nominate": 50,
  "crown-accept": 70, "crown-back": 70, raid: 60, immutable: 90, seal: 80, "fr-sequencer": 40,
  "fr-vesting": 50, "fr-airdrop": 50, "fr-lockVault": 40, "fr-rugEscrow": 60, "fr-aggregator": 40, "fr-auction": 50,
  "fr-crier": 30, "fr-stats": 30, "fr-lending": 60, "fr-lendVault": 60, "fr-bnpl": 50, "fr-restaking": 60,
  "fr-harvest": 60, "fr-stream": 50, "fr-positionMarket": 50, "fr-bazaar": 40, "fr-feeLocker": 50, "rh-join": 80,
  "rh-signin": 40, "rh-checkin": 40, "rh-post": 50, "rh-follow": 40, "rh-community": 50, "rh-call": 60,
  "rh-ghost": 60, "rh-season": 60,
});
/** A daily quest done (state.js QUEST_POOL). */
export const QUEST_XP = Object.freeze({
  visit: 40, talk: 60, warp: 25, guide: 50, emote: 40, photo: 60, hero: 50,
  train: 40, fight: 70, arena: 60, craft: 50, gold: 30, swap: 60, lp: 60,
  stake: 70, claim: 40, farm: 60, vote: 60, launch: 60, drop: 50, nft: 70,
});
/**
 * The campaign's step that is the Send ID's, not a save's (campaign.js TOWN: "Get your Send ID"): every Send ID there is
 * at the step switch has had it, whether or not a save of its own recorded it. ("Sign in to Send Town" is had only where
 * a save shows a sign-in: a player who first signs in after the switch earns it then.)
 */
export const ACCOUNT_STEPS = Object.freeze(["rh-join"]);
/** The Codex's named masteries that pay (state.js master(id, …, xp) with a name): the rest pay nothing on the page either. */
export const CODEX_NAMED = Object.freeze({ crier: 30, "crown-accept": 30, "crown-back": 30, hallmarks: 30, "lab-echo": 30, loupe: 30, stats: 30, time: 15, void: 30 });
/** A contract function used the first time (game.js master(fnId, …, 5)). */
export const CODEX_FN_XP = 5;
export const TOUR_STOP_XP = STOP_XP;
export const TOUR_XP = FINALE.xp;
const TOUR_STOPS = new Set(STOPS.map((s) => s.place));

/**
 * Each kind: once (a step pays once, ever) or daily (once a UTC day), and its cap: how many it pays a UTC day. A once-only
 * step over the day's cap is kept, owed, and paid on a later day as room opens (oldest first); a daily one over it isn't.
 */
export const STEP_XP = Object.freeze({
  chapter: { once: true, cap: 3, what: "a story chapter finished (CHAPTER_XP: 150 + 50 × its number)" },
  campaign: { once: true, cap: 15, what: "a campaign step done (CAMPAIGN_XP)" },
  tourStop: { once: true, cap: 20, what: `a Grand Tour stop finished (${STOP_XP} XP each, ${STOPS.length} stops)` },
  tour: { once: true, cap: 1, what: `the whole Grand Tour (${FINALE.xp} XP)` },
  codex: { once: true, cap: 30, what: `a contract function used the first time (${CODEX_FN_XP} XP), or a named Codex mastery (CODEX_NAMED: 15 or 30)` },
  fotd: { daily: true, cap: 1, what: "the Codex's function of the day (60 XP)" },
  quest: { daily: true, cap: 3, what: "a daily quest done (QUEST_XP)" },
  quests: { daily: true, cap: 1, what: "all three of the day's quests done (150 XP), once three were paid that day" },
});
export const FOTD_XP = 60;
export const QUESTS_XP = 150;

const ID = /^[A-Za-z0-9:._-]{1,96}$/;
/**
 * What a step pays by the table: its XP, or 0 for a kind or an id the table doesn't know. `codexFns`: the Set of
 * "fn:Facet.name" a player can use (codexFns below).
 */
export function stepValue(kind, id, codexFns = new Set()) {
  if (!Object.hasOwn(STEP_XP, kind) || (kind !== "tour" && kind !== "fotd" && kind !== "quests" && !(typeof id === "string" && ID.test(id)))) return 0;
  switch (kind) {
    case "chapter": return Object.hasOwn(CHAPTER_XP, id) ? CHAPTER_XP[id] : 0;
    case "campaign": return Object.hasOwn(CAMPAIGN_XP, id) ? CAMPAIGN_XP[id] : 0;
    case "tourStop": return TOUR_STOPS.has(id) ? TOUR_STOP_XP : 0;
    case "tour": return TOUR_XP;
    case "codex": return Object.hasOwn(CODEX_NAMED, id) ? CODEX_NAMED[id] : Object.hasOwn(CODEX_OTHER, id) ? CODEX_OTHER[id] : codexFns.has(id) ? CODEX_FN_XP : 0;
    case "fotd": return FOTD_XP;
    case "quest": return Object.hasOwn(QUEST_XP, id) ? QUEST_XP[id] : 0;
    case "quests": return QUESTS_XP;
  }
  return 0;
}
/** The record key of a step: once-only by its id, daily by its UTC day (and the quest's id). */
export const stepKey = (kind, id, day) => (STEP_XP[kind]?.daily ? `${day}${kind === "quest" ? ":" + id : ""}` : kind === "tour" ? "tour" : String(id));

/**
 * The steps a save had done ([kind, key] pairs), for the switch (no back-pay): its chapters, campaign steps, tour stops
 * and finale, Codex masteries, and today's (`day`) function of the day, quests and the all-three bonus.
 */
export function saveSteps(save, day, codexFns = null) {
  const out = [];
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}); // (a save is what its page wrote: any shape)
  const s = obj(save);
  for (const id of Object.keys(obj(obj(s.story).chapters))) if (Object.hasOwn(CHAPTER_XP, id)) out.push(["chapter", id]);
  const done = obj(s.done);
  if (done["rh-signin"] && !done["camp:rh-signin"]) out.push(["campaign", "rh-signin"]); // (signed in before: the campaign settles it next)
  for (const k of Object.keys(done)) {
    if (k.startsWith("camp:")) Object.hasOwn(CAMPAIGN_XP, k.slice(5)) && out.push(["campaign", k.slice(5)]);
    else if (stepValue("codex", k, codexFns ?? new Set(k.startsWith("fn:") ? [k] : []))) out.push(["codex", k]); // (one the table pays; with no list, any function)
  }
  const tour = obj(obj(s.loops).tour);
  for (const place of Object.keys(obj(tour.done))) if (TOUR_STOPS.has(place)) out.push(["tourStop", place]);
  if (tour.finale) out.push(["tour", "tour"]);
  const d = obj(obj(s.days)[day]);
  if (obj(d.fotd).claimed) out.push(["fotd", day]);
  for (const q of Array.isArray(d.quests) ? d.quests : []) if (obj(q).done && typeof q.id === "string" && Object.hasOwn(QUEST_XP, q.id)) out.push(["quest", `${day}:${q.id}`]);
  if (d.bonus) out.push(["quests", day]);
  return out;
}

/**
 * The Codex's other contract functions, beside the diamond's, with what the page pays for each (master(fnId(…), near, xp)):
 * the faucet, the token, a meme's pair and token (the player's own launch), and the Watchtower's pause check.
 */
export const CODEX_OTHER = Object.freeze({ "fn:SendFaucet.drip": 5, "fn:MockSendToken.approve": 5, "fn:MockV2Pair.swapExactIn": 5, "fn:TestMemeToken.transferOwnership": 5, "fn:AdminFacet.adminIsPaused": 2 });
/** The Lab's own facets, cut into a player's pocket diamond (game/play/lab.js), besides the diamond's core facets. */
export const POCKET_FACETS = Object.freeze(["ExampleFacetA", "ExampleFacetB"]);
/**
 * The contract functions a player can use, as the Codex names them ("fn:Facet.name"): every function of the world's
 * module facets that changes something, but the owner's, a moderator's and the operator's (game/public/js/owner-fns.json);
 * every such function of the diamond's core facets and the Lab's (POCKET_FACETS), which a player sends to a pocket
 * diamond of their own (they are its owner). (CODEX_OTHER's are priced apart.)
 */
export function codexFns(root) {
  const out = new Set();
  try {
    const world = JSON.parse(readFileSync(path.join(root, "lib", "world.json"), "utf8"));
    const roles = JSON.parse(readFileSync(path.join(root, "game", "public", "js", "owner-fns.json"), "utf8"));
    const closed = new Set([...(roles.functions ?? []), ...(roles.moderator ?? []), ...(roles.operator ?? []), ...(roles.selfOnly ?? [])]);
    const facets = new Set(Object.values(world.modules ?? {}).flatMap((m) => m.facets ?? []));
    const pocket = new Set([...(world.core?.facets ?? []), ...POCKET_FACETS]);
    const art = new Map();
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && path.basename(dir).endsWith(".sol")) art.set(e.name.slice(0, -5), p);
      }
    };
    const dir = path.join(root, "artifacts", "contracts");
    if (existsSync(dir)) walk(dir);
    for (const f of new Set([...facets, ...pocket])) {
      const p = art.get(f);
      if (!p) continue;
      for (const x of JSON.parse(readFileSync(p, "utf8")).abi ?? []) {
        // one that changes something (a read masters nothing on the page), and a player's: on the world, not a role's; on
        // their own pocket diamond, any
        if (x.type !== "function" || x.stateMutability === "view" || x.stateMutability === "pure") continue;
        if (pocket.has(f) || !closed.has(`${f}.${x.name}`)) out.add(`fn:${f}.${x.name}`);
      }
    }
  } catch {}
  return out;
}
