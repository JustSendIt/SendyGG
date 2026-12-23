// Long-term progression: achievements, the 7-day check-in calendar, the
// Starter Pass (30 cosmetic tiers unlocked by XP; the Forge Pass until 2026-12-08), the Ranking against the
// cast, cosmetics, and the "ready" badges buildings report. Pure logic over
// P (the save); hud.js draws it.
import { C, NET } from "../chain.js";
import { CAST, G, me } from "../game.js";
import { SFX } from "../sfx.js";
import { P, checkIn, checkInPay, checkedInToday, gainXP, levelOf, mastered, nextStreak, openQuests, save, today } from "../state.js";
import { toast } from "../ui.js";
import { burst, reveal } from "./juice.js";
import { cheer } from "./placekit.js";
import { RH, rhApi } from "../sendrh/rh.js";
import { UXP, myLevel } from "../meta/uxp.js";
import { worldWordNow } from "../nav.js";

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});

function meta() {
  P.meta ??= { achievements: {}, pass: {}, played: [], cosmetics: { frames: ["plain"], emotes: ["wave", "grin"], themes: ["classic"] }, equipped: { frame: "plain", theme: "classic", emote: "wave" } };
  return P.meta;
}

// --- the Codex: every function of every facet -------------------------------------------
// Functions only the diamond's owner may call (onlyOwner or
// LibDiamond.enforceIsContractOwner), from game/tools/owner-fns.mjs. On the
// testnet the owner is the world's deployer, so for everyone else those are
// refusals, never progress: they are marked "👑 owner only" and left out of
// the player's completion (until the player really does call one). The core's
// owner functions (cut, nominate, renounce) still count: every player plays
// them on a pocket diamond of their own.
// Send Town's role-gated functions are listed too: `moderator` (rhStrike, hides…)
// count as owner-only for a player who doesn't hold the role; `operator` (the
// game server's relay and vouches) and `selfOnly` (calls the
// diamond makes to itself) no player can make, so they never count until done.
let OWNER_FNS = new Set();
let MODERATOR_FNS = new Set();
let NOBODY_FNS = new Set();
fetch(new URL("../owner-fns.json", import.meta.url))
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => {
    if (Array.isArray(j?.functions)) OWNER_FNS = new Set(j.functions);
    if (Array.isArray(j?.moderator)) MODERATOR_FNS = new Set(j.moderator);
    NOBODY_FNS = new Set([...(j?.operator ?? []), ...(j?.selfOnly ?? [])]);
  })
  .catch(() => {});
const bare = (id) => String(id).replace(/^fn:/, "");
/** Whether the player holds SendRH's moderator role (the server reads it on-chain at sign-in). */
const playerModerates = () => Boolean(RH.session?.moderator);
/** "fn:Facet.name" (or "Facet.name") → whether only the diamond's owner may call it (a moderator's, for a player who isn't one). */
export const isOwnerOnly = (id) => OWNER_FNS.has(bare(id)) || (MODERATOR_FNS.has(bare(id)) && !playerModerates()) || NOBODY_FNS.has(bare(id));
/**
 * Rocket Run, retired (the owner, 2026-12-13): its functions are still on the diamond (a flight already up could land,
 * and past flights read as they did), but its launch is paused for good. They are offered nowhere, and count for a
 * player's completion only if they did them while it flew. Just Spin It (rhSpin…) shares the module and stays.
 */
export const isRetired = (id) => /^RhArcade(View)?Facet\.(?!rhSpin)/.test(bare(id));
/** Only the game server (the operator) or the diamond itself may call it: no player ever can. */
export const isNobodys = (id) => NOBODY_FNS.has(bare(id));
/** Who may call it, for labels: "owner" | "moderator" | "operator" (the game server) | null (anyone it lets in). */
export const roleOf = (id) => (OWNER_FNS.has(bare(id)) ? "owner" : MODERATOR_FNS.has(bare(id)) ? "moderator" : NOBODY_FNS.has(bare(id)) ? "operator" : null);
const ROLE_LABELS = {
  owner: ["👑 owner only", "Only the Send diamond's owner may call it: anyone else is refused"],
  moderator: ["🛡️ moderators", "Only SendRH's moderators (named by the owner) may call it"],
  operator: ["🤖 game server", "Only the game server (SendRH's operator) or the diamond itself calls it: players see it work, not call it"],
};
/** [chip text, tip] for a role-gated function, or null when anyone it lets in may call it. */
export const roleLabel = (id) => ROLE_LABELS[roleOf(id)] ?? null;
/** True when the player's address owns the world's diamond. */
export const playerOwnsWorld = () => Boolean(G.owner) && String(me()).toLowerCase() === String(G.owner).toLowerCase();
/**
 * The owner's desks are the Playground's alone (the owner, 2026-12-06: "Remove all owner desk functions in the main
 * world only keep them in the playground world"). The Playground (/playground, or a place's page in a tab that plays
 * it, as engine/questline.js storyHere reads it) keeps them as they were; Sendy Universe (/world, every place's page
 * over it) has none, for anyone, the diamond's owner too: its owner pulls the levers in the Playground.
 */
export const ownerDesksHere = () => location.pathname === "/playground" || worldWordNow() === "playground";
/**
 * Past the Playground nobody plays with the owner's functions, and in it, on a shared world (sendy.gg's practice
 * world, the testnet), everyone but the diamond's owner plays without them: a function only the owner may call (or a
 * role the player doesn't hold, or only the game server) is hidden, not offered and then refused. The core's own (cut,
 * nominate, renounce) stay: every player plays them on a pocket diamond of their own (the Cutting Lab, the Crown).
 */
export const hidesOwnerFns = () => !ownerDesksHere() || ((NET.public || NET.testnet) && !playerOwnsWorld());
/** "Facet.name" (or "fn:…"): hidden here as someone else's to call (hidesOwnerFns). */
export function ownerOnlyHere(id) {
  if (!hidesOwnerFns() || !isOwnerOnly(id)) return false;
  return !(C.world?.core?.facets ?? []).includes(bare(id).split(".")[0]);
}
/**
 * "Facet.name": its Codex form (and the Menu's way to it) isn't here. A form always calls the Send diamond itself, so
 * past the Playground the core's owner functions go too (a pocket diamond's are at the Cutting Lab and the Crown).
 */
export const ownerFormHidden = (id) => isRetired(id) || ownerOnlyHere(id) || (!ownerDesksHere() && isOwnerOnly(id));
/** Whether a Codex id counts toward the player's completion (see above). */
export function counts(id) {
  if (mastered(id)) return true;
  if (isNobodys(id) || isRetired(id)) return false;
  if (MODERATOR_FNS.has(bare(id)) && !playerModerates() && !(!NET.testnet || playerOwnsWorld())) return false;
  if (!NET.testnet || playerOwnsWorld() || !isOwnerOnly(id)) return true;
  return (C.world?.core?.facets ?? []).includes(String(id).replace(/^fn:/, "").split(".")[0]);
}

/** Every function name of a module's facets, as Codex ids. */
export function moduleFns(mod) {
  return mod.facets.flatMap((f) => (C.ifaces[f] ? C.ifaces[f].fragments.filter((x) => x.type === "function").map((x) => `fn:${f}.${x.name}`) : []));
}
export function codexStats() {
  let all = 0;
  let done = 0;
  let owner = 0;
  const core = C.world?.core ? [{ facets: C.world.core.facets }] : [];
  for (const mod of [...core, ...(C.world?.modules ?? [])]) {
    for (const id of moduleFns(mod)) {
      if (!counts(id)) {
        owner++;
        continue;
      }
      all++;
      if (mastered(id)) done++;
    }
  }
  return { all, done, pct: all ? done / all : 0, ownerOnly: owner };
}
export function moduleMastery(id) {
  const mod = C.world.modules.find((m) => m.id === id);
  if (!mod) return { all: 0, done: 0, pct: 0, ownerOnly: 0 };
  const every = [...new Set(moduleFns(mod))];
  const fns = every.filter(counts);
  const done = fns.filter(mastered).length;
  return { all: fns.length, done, pct: fns.length ? done / fns.length : 0, ownerOnly: every.length - fns.length };
}

// --- achievements ------------------------------------------------------------------------
const tiers = (prefix, icon, values, title, desc, get) =>
  values.map((v, i) => ({ id: `${prefix}-${v}`, icon, title: title(v, i), desc: desc(v), check: () => get() >= v, rarity: ["common", "rare", "epic", "legendary", "legendary"][i] ?? "rare" }));

export function achievements() {
  const list = [];
  for (const mod of C.world?.modules ?? []) {
    list.push({ id: `mod-${mod.id}`, icon: "🚪", title: `First visit: ${mod.title}`, desc: "Use it once.", check: () => moduleMastery(mod.id).done > 0, rarity: "common" });
    list.push({ id: `master-${mod.id}`, icon: "💎", title: `Master of ${mod.title}`, desc: "Use everything it can do.", check: () => { const m = moduleMastery(mod.id); return m.all > 0 && m.done === m.all; }, rarity: "epic" });
  }
  list.push(...tiers("codex", "📚", [10, 25, 50, 75, 100], (v) => ["Codex Apprentice", "Codex Journeyman", "Codex Adept", "Codex Master", "Codex Grandmaster"][[10, 25, 50, 75, 100].indexOf(v)], (v) => `Use ${v}% of everything the world can do.`, () => codexStats().pct * 100));
  list.push(...tiers("level", "⭐", [5, 10, 20, 30], (v) => `Level ${v}`, (v) => `Reach level ${v}.`, () => levelOf(P.xp).level));
  list.push(...tiers("streak", "🔥", [3, 7, 30], (v) => `${v}-day streak`, (v) => `Check in ${v} days in a row.`, () => P.streak.best));
  list.push(...tiers("raids", "🛡️", [1, 10, 25], (v) => (v === 1 ? "Raid repelled" : `${v} raids repelled`), (v) => `Fend off ${v} Rug Raid${v > 1 ? "s" : ""}.`, () => P.stats.raids));
  list.push(...tiers("txs", "⛓️", [10, 100, 500, 1000], (v) => `${v} moves`, (v) => `Make ${v} moves in the buildings.`, () => P.stats.txs));
  list.push(...tiers("reverts", "🧯", [5, 25], (v) => (v === 5 ? "Learning from failure" : "Fearless"), (v) => `Be told no ${v} times, and try again.`, () => P.stats.reverts));
  // the world is built before anyone plays: trophies are for using it, never for its existing
  list.push({ id: "explorer", icon: "🧭", title: "Explorer of the Realm", desc: "Do something in every building of the world.", check: () => (C.world?.modules ?? []).length > 0 && (C.world?.modules ?? []).every((m) => moduleMastery(m.id).done > 0), rarity: "legendary" });
  list.push({ id: "pocket", icon: "💠", title: "Jeweler", desc: "Forge a pocket diamond of your own.", check: () => (P.pockets?.length ?? 0) > 0, rarity: "common" });
  list.push({ id: "legendary-pocket", icon: "🌟", title: "Unbreakable", desc: "Forge a legendary diamond and watch its core refuse to be cut out.", check: () => mastered("immutable"), rarity: "epic" });
  // Send Town (SendRH on the diamond): P.rh is what the shell last read from the chain
  if (C.world?.modules?.some((m) => m.id === "rhAccounts")) {
    const rh = () => P.rh ?? {};
    list.push({ id: "rh-sendid", icon: "🆔", title: "Send ID", desc: "Get your Send ID in Send Town.", check: () => Number(rh().id) > 0 || mastered("rh-joined"), rarity: "common" });
    list.push({ id: "rh-signin", icon: "🔑", title: "Relayed", desc: "Sign in to Send Town, so your taps there need no pop-ups.", check: () => mastered("rh-signin"), rarity: "common" });
    list.push({ id: "rh-checkin", icon: "⚡", title: "Showing up", desc: "Check in on-chain for XP.", check: () => mastered("rh-checkin") || mastered("fn:RhPointsFacet.rhCheckIn"), rarity: "common" });
    list.push(...tiers("rh-level", "⚡", [5, 10, 25, 50], (v) => `Level ${v}`, (v) => `Reach level ${v} in Sendy Universe: everything you earn here is XP toward it.`, () => Number(rh().level ?? 0)));
    list.push(...tiers("rh-ghosts", "👻", [1, 10, 25, 50, 100], (v) => ({ 1: "First ghost", 10: "Ghost hunter", 25: "Ghostbuster", 50: "Spirit seeker", 100: "Every last ghost" })[v], (v) => (v === 1 ? "Catch a ghost hiding in Sendy Universe." : `Catch ${v} of the 100 ghosts.`), () => Number(rh().ghosts ?? 0)));
  }
  // switching characters is a practice-chain thing: on the testnet you are your wallet
  if (!NET.testnet && !NET.visitor) list.push({ id: "cast", icon: "🎭", title: "Many faces", desc: "Play as four different characters.", check: () => meta().played.length >= 4, rarity: "rare" });
  return list;
}

/** Unlocks every newly met achievement with a toast and sound; returns those unlocked. */
export function checkAchievements() {
  const m = meta();
  const fresh = achievements().filter((a) => !m.achievements[a.id] && safe(a.check));
  for (const a of fresh) {
    m.achievements[a.id] = Date.now();
    P.shards += a.rarity === "legendary" ? 30 : a.rarity === "epic" ? 15 : 5;
  }
  if (!fresh.length) return fresh;
  // one toast per trophy, unless a save with history unlocks a pile at once
  if (fresh.length <= 3) for (const a of fresh) toast(`🏆 Achievement: ${a.title}`, { kind: "gold", ms: 3600 });
  else toast(`🏆 ${fresh.length} achievements unlocked: open the trophy case`, { kind: "gold", ms: 4200 });
  SFX.play("achievement");
  Music?.sting?.("achievement");
  burst(document.querySelector("#hud-trophy"), { kind: "stars", count: 20 });
  // Sendy celebrates the milestone (engine/celebrate.js): a cut scene for a rare one (every function of a building,
  // an epic or a legendary), a pop at the edge for the rest; never a pile at once
  if (fresh.length <= 3) {
    const top = fresh.find((a) => a.rarity === "legendary" || a.rarity === "epic" || a.id.startsWith("master-")) ?? fresh[0];
    const big = top.rarity === "legendary" || top.rarity === "epic" || top.id.startsWith("master-");
    cheer({ kind: big ? "perfect" : "done", title: top.title, sub: big ? "Achievement unlocked" : "Achievement", tier: big ? "big" : "small" });
  }
  save();
  return fresh;
}
const safe = (f) => {
  try {
    return f();
  } catch {
    return false;
  }
};
export const achievementState = () => meta().achievements;

// --- daily check-in calendar -----------------------------------------------------------------
const CHEST = { 3: 12, 5: 20, 7: 40 };
/** Today's slot in the 7-day cycle (1..7): after checking in, today's; before, the one a check-in would claim. */
export const calendarDay = () => ((Math.max(1, nextStreak()) - 1) % 7) + 1;
/** The seven days of this cycle with what each really pays (checkInPay plus the chests below). */
export function calendar() {
  const base = nextStreak() - calendarDay();
  return [1, 2, 3, 4, 5, 6, 7].map((day) => {
    const pay = checkInPay(base + day);
    const chest = CHEST[day];
    return {
      day,
      icon: day === 7 ? "👑" : chest ? "🎁" : "💎",
      text: `${pay.shards + (chest ?? 0)} 💎 + ${pay.xp} XP${day === 7 ? " + a Sendy emote" : chest ? " (chest)" : ""}`,
    };
  });
}

/** Checks in (once a day) with the calendar's reward and a chest on days 3, 5 and 7. */
export async function dailyCheckIn(near) {
  if (checkedInToday()) return false;
  checkIn(near);
  const d = calendarDay();
  if (d === 3 || d === 5 || d === 7) Music?.sting("chest");
  if (d === 3 || d === 5) {
    P.shards += CHEST[d];
    await reveal({ title: `Day ${d} chest`, subtitle: `+${CHEST[d]} 💎 shards`, icon: "🎁", rarity: d === 5 ? "epic" : "rare" });
  }
  if (d === 7) {
    const emote = unlockNext("emotes", EMOTES);
    P.shards += CHEST[7];
    await reveal({ title: "Grand chest!", subtitle: emote ? `New Sendy emote: ${emote}` : `+${CHEST[7]} 💎 shards`, icon: "👑", rarity: "legendary", note: `+${CHEST[7]} 💎 shards` });
  }
  save();
  return true;
}

// --- the Starter Pass ----------------------------------------------------------------------
const PASS_STEP = 1200;
const EMOTES = ["cheer", "wink", "point", "vee", "twirl", "sendit", "giggle", "hug", "bliss", "peek"];
const FRAMES = ["bronze", "silver", "gold", "diamond", "neon", "royal"];
const THEMES = ["neon-night", "golden-hour", "frost", "synthwave"];
export const PASS = Array.from({ length: 30 }, (_, i) => {
  const tier = i + 1;
  let reward;
  if (tier % 10 === 0) reward = { kind: "theme", id: THEMES[tier / 10 - 1], icon: "🗺️", text: `Map theme: ${THEMES[tier / 10 - 1]}` };
  else if (tier % 5 === 0) reward = { kind: "frame", id: FRAMES[tier / 5 - 1], icon: "🖼️", text: `Avatar frame: ${FRAMES[tier / 5 - 1]}` };
  else if (tier % 3 === 0) reward = { kind: "emote", icon: "🚀", text: "A Sendy emote" };
  else reward = { kind: "shards", amount: 10 + tier * 2, icon: "💎", text: `${10 + tier * 2} shards` };
  return { tier, xp: tier * PASS_STEP, reward };
});
/**
 * A Send ID's Starter Pass is the game server's (game/meta/xp.mjs pass: its saves' page XP at the switch, then its overall
 * XP since), with every tier it ever claimed kept there; a guest's is the page's own (P.xp), as before.
 */
const serverPass = () => myLevel()?.pass ?? null;
/** The XP the pass counts: the server's for a Send ID, the page's for a guest. */
export const passXp = () => serverPass()?.xp ?? P.xp;
export const passTier = () => {
  const s = serverPass();
  return s ? Math.min(30, Number(s.open) || 0) : Math.min(30, Math.floor(P.xp / PASS_STEP));
};
export const passClaimed = (tier) => Boolean(meta().pass[tier]) || Boolean(serverPass()?.claimed?.includes(tier));
/** Tells the server about a claim (a Send ID's): true once it's kept there. A guest's needs no telling. */
async function keepClaim(tier) {
  if (!serverPass()) return true;
  try {
    const r = await rhApi("meta/pass/claim", { tier });
    if (r?.pass && UXP.me) UXP.me.pass = r.pass;
    return true;
  } catch (e) {
    toast(e?.status === 409 ? "That tier isn't open yet" : "The Starter Pass couldn't be reached: try again in a moment");
    return false;
  }
}

export const PASS_XP = PASS_STEP;
/** Applies one tier's reward; returns what it gave, in words. */
function grantTier(t) {
  meta().pass[t.tier] = Date.now();
  if (t.reward.kind === "shards") P.shards += t.reward.amount;
  if (t.reward.kind === "frame") unlock("frames", t.reward.id);
  if (t.reward.kind === "theme") unlock("themes", t.reward.id);
  if (t.reward.kind === "emote") return `New Sendy emote: ${unlockNext("emotes", EMOTES) ?? "all unlocked (+20 💎)"}`;
  return t.reward.text;
}
export async function claimPass(tier) {
  const t = PASS[tier - 1];
  if (!t || passTier() < tier || passClaimed(tier)) return false;
  if (!(await keepClaim(tier))) return false;
  const note = grantTier(t);
  save();
  await reveal({ title: `Starter Pass tier ${tier}`, subtitle: note, icon: t.reward.icon, rarity: tier % 10 === 0 ? "legendary" : tier % 5 === 0 ? "epic" : "rare" });
  return true;
}
/** Claims every unlocked tier at once, with one reveal for the lot. */
export async function claimAllPass() {
  const ready = PASS.filter((t) => t.tier <= passTier() && !passClaimed(t.tier));
  const open = [];
  for (const t of ready) if (await keepClaim(t.tier)) open.push(t);
  if (!open.length) return false;
  const notes = open.map(grantTier);
  save();
  const best = open.some((t) => t.tier % 10 === 0) ? "legendary" : open.some((t) => t.tier % 5 === 0) ? "epic" : "rare";
  await reveal({ title: `${open.length} Starter Pass tiers`, subtitle: notes.slice(0, 3).join(" · ") + (notes.length > 3 ? ` · and ${notes.length - 3} more` : ""), icon: "⚒️", rarity: best });
  return true;
}

// --- the shard shop: something to spend shards on ----------------------------------------------
export const SHOP = [
  ...["bronze", "silver", "gold", "diamond", "neon", "royal"].map((id, i) => ({ kind: "frames", id, cost: 60 + i * 40, icon: "🖼️", text: `Avatar frame: ${id}` })),
  ...["neon-night", "golden-hour", "frost", "synthwave"].map((id, i) => ({ kind: "themes", id, cost: 150 + i * 50, icon: "🗺️", text: `Map theme: ${id}` })),
  ...EMOTES.map((id) => ({ kind: "emotes", id, cost: 45, icon: "🚀", text: `Sendy emote: ${id}` })),
];
export const REROLL_COST = 15;
/** Swaps one of today's unfinished quests for another the world can do, for shards. */
export function rerollQuest(id) {
  const day = P.days[today()];
  const q = day?.quests.find((x) => x.id === id && !x.done);
  if (!q || P.shards < REROLL_COST) return false;
  const taken = new Set(day.quests.map((x) => x.id));
  const open = openQuests().filter((t) => !taken.has(t.id)); // as dailyQuests draws them
  if (!open.length) return false;
  const pick = open[(Math.random() * open.length) | 0];
  Object.assign(q, { id: pick.id, progress: 0, done: false });
  P.shards -= REROLL_COST;
  SFX.play("tab");
  save();
  return true;
}
export function buyCosmetic(item) {
  const c = meta().cosmetics;
  if (c[item.kind].includes(item.id) || P.shards < item.cost) return false;
  P.shards -= item.cost;
  c[item.kind].push(item.id);
  SFX.play("purchase");
  save();
  return true;
}

function unlock(kind, id) {
  const c = meta().cosmetics;
  if (!c[kind].includes(id)) c[kind].push(id);
}
function unlockNext(kind, order) {
  const c = meta().cosmetics;
  const next = order.find((x) => !c[kind].includes(x));
  if (next) c[kind].push(next);
  else P.shards += 20;
  return next ?? null;
}
export const cosmetics = () => meta().cosmetics;
export const equipped = () => meta().equipped;
export function equip(kind, id) {
  meta().equipped[kind] = id;
  save();
}
export function notePlayed(i) {
  const m = meta();
  if (!m.played.includes(i)) m.played.push(i);
}

// --- time skips cost shards ------------------------------------------------------------------
/** What skipping `seconds` costs: 1 💎 per 6 hours, 1 to 20. */
export const skipCost = (seconds) => Math.min(20, Math.max(1, Math.ceil(seconds / 21600)));
C.timeToll = async (seconds) => {
  const cost = skipCost(seconds);
  if (P.shards < cost) {
    const e = new Error(`Skipping ahead costs ${cost} 💎 and you have ${P.shards}. Earn shards from quests, check-ins and chapters, or use the free tester's time machine in the Chronicle.`);
    e.userFacing = true;
    throw e;
  }
  P.shards -= cost;
  save();
  toast(`⏩ Skipped ahead: −${cost} 💎`, { kind: "gold" });
  return () => {
    P.shards += cost;
    save();
  };
};

// --- the Ranking: you against the cast -------------------------------------------------------
/** Everyone, you included, scored the same way: successful transactions in the recent chronicle (P.feed). */
export function ranking() {
  const tally = new Map();
  for (const f of P.feed) {
    if (f.ok === false || !f.from) continue;
    // by the face the chronicle names them with ("🧑‍🚀 Quinn"): a renamed player keeps their score, and a
    // player called "Send" or "Dave" isn't credited with Farmer Send's or Diamond Dave's moves
    const i = CAST.findIndex((c) => f.from.startsWith(`${c.emoji} `));
    if (i >= 0) tally.set(i, (tally.get(i) ?? 0) + 1);
  }
  const rows = CAST.map((c, i) => ({ i, emoji: c.emoji, name: c.name(), score: tally.get(i) ?? 0, you: i === P.player }));
  return rows.sort((a, b) => b.score - a.score || a.i - b.i);
}

// --- building badges ------------------------------------------------------------------------
const badges = new Map();
export function setBadge(loc, b) {
  if (b && (b.count || b.text)) badges.set(loc, b);
  else badges.delete(loc);
}
export const badgeOf = (loc) => badges.get(loc) ?? null;
export const allBadges = () => [...badges.entries()].map(([loc, b]) => ({ loc, ...b }));

export const Meta = { codexStats, moduleMastery, isOwnerOnly, counts, achievements, checkAchievements, achievementState, calendar, calendarDay, dailyCheckIn, PASS, passTier, passClaimed, claimPass, claimAllPass, buyCosmetic, SHOP, cosmetics, equipped, equip, notePlayed, ranking, setBadge, badgeOf, allBadges, gainXP };
