// Shared pieces of the Kingdom panels: a view cache that empties on every
// transaction, the chain clock (the pending block, which is the time the next
// transaction will see), live countdowns, the player's heroes and the active
// hero (picked once, used by every module), the hero bar, friendly revert
// messages, result banners, cast helpers and allowlist (Merkle) trees.
import { C, NET, TOKEN, TxError, ZeroAddress, call, ethAmount, evmBlockNumber, fmtAmount, nameAddress, nameOf, onTx, pendingTime } from "../../chain.js";
import { CAST, G, castOf, me, refreshAll, sendAs, view, who } from "../../game.js";
import { P } from "../../state.js";
import { btn, clear, confetti, h } from "../../ui.js";
import { showModule } from "../district.js";
import { doBtn as kitBtn, fmtCur, fmtEth, fmtSend, live, refuse, span } from "../kit.js";
import { concat, keccak256 } from "/vendor/ethers.min.js";
import { ensureSend } from "../farms/common.js";
import { num as n } from "../../helpers.js";
export { n };

export { C, CAST, G, P, TOKEN, ZeroAddress, castOf, me, nameOf, refuse, who };

// --- reads ------------------------------------------------------------------------
const cache = new Map();
const big = (k, v) => (typeof v === "bigint" ? `${v}n` : v);
/** A cached view: re-read after any transaction (or after 4 s). */
export function v(contract, fn, args = []) {
  const k = `${contract}.${fn}${JSON.stringify(args, big)}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 4000) return hit.p;
  const p = view(contract, fn, args).catch((e) => {
    cache.delete(k);
    throw e;
  });
  cache.set(k, { p, at: Date.now() });
  return p;
}
export const has = (mod) => Boolean(P.world.modules[mod]);

// --- the chain clock ---------------------------------------------------------------
// The local chain mines a block per transaction, so the LATEST block's time
// stands still between transactions. The pending block carries the time the
// next transaction will be mined at: that is the honest "now" for timers.
let clk = { t: 0, at: 0 };
onTx(() => {
  cache.clear();
  clk.at = 0;
});
export async function chainNow() {
  if (!clk.at || Date.now() - clk.at > 5000) {
    clk = { t: await pendingTime(), at: Date.now() };
  }
  return nowSync();
}
export const nowSync = () => (clk.at ? clk.t + Math.floor((Date.now() - clk.at) / 1000) : Math.floor(Date.now() / 1000));
/** "in 3m" / "now" for a chain timestamp, against the clock last read. */
export const whenText = (ts) => {
  const d = n(ts) - nowSync();
  return d > 0 ? `in ${span(d)}` : "now";
};
export const agoText = (ts) => (n(ts) ? `${span(Math.max(1, nowSync() - n(ts)))} ago` : "never");

// One ticker drives every countdown on screen; when one reaches zero the
// panel re-reads the chain so its buttons switch to "ready".
const timers = new Set();
let ticking = 0;
let refreshSoon = 0;
function tick() {
  for (const t of timers) {
    if (!t.el.isConnected) {
      timers.delete(t);
      continue;
    }
    const left = t.at - nowSync();
    t.el.textContent = left > 0 ? `${t.before}${span(left)}${t.after}` : t.done;
    t.el.classList.toggle("is-ready", left <= 0);
    if (left <= 0 && !t.fired) {
      t.fired = true;
      clearTimeout(refreshSoon);
      refreshSoon = setTimeout(() => refreshAll(), 400);
    }
  }
  if (!timers.size) {
    clearInterval(ticking);
    ticking = 0;
  }
}
/** A live countdown chip to chain time `at`. */
export function timer(at, { before = "ready in ", after = "", done = "✅ ready now", cls = "chip.gold", tip } = {}) {
  const el = h(`span.${cls}.kd-timer`, { "data-tip": tip ?? (NET.timeMachine ? "Counted against the chain's clock; the time machine moves it" : "Counted against the chain's clock, which runs on real time") });
  const t = { el, at: n(at), before, after, done, fired: n(at) <= nowSync() };
  timers.add(t);
  const left = t.at - nowSync();
  el.textContent = left > 0 ? `${before}${span(left)}${after}` : done;
  el.classList.toggle("is-ready", left <= 0);
  if (!ticking) ticking = setInterval(tick, 1000);
  return el;
}

/**
 * kit.live(), but a 15-second tick never redraws a region while the player is
 * typing in one of its fields (the redraw would wipe what they typed).
 */
export function region(draw, tag) {
  return live(async (el) => {
    const a = document.activeElement;
    if (el.childNodes.length && a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return undefined;
    await chainNow().catch(() => {});
    return draw(el);
  }, tag);
}
/** Remembers a field's value across redraws under `key`. */
const kept = new Map();
export function keep(key, f) {
  const el = f.input ?? f.sel;
  if (kept.has(key)) el.value = kept.get(key);
  el.addEventListener("input", () => kept.set(key, el.value));
  el.addEventListener("change", () => kept.set(key, el.value));
  return f;
}

// --- names and codes --------------------------------------------------------------
export const CLASSES = [
  { name: "Warrior", emoji: "⚔️", blurb: "Tough: extra health and defense" },
  { name: "Assassin", emoji: "🥷", blurb: "Fast: extra agility, so shorter cooldowns" },
  { name: "Mage", emoji: "🧙", blurb: "Magic and mana: fights magic monsters" },
  { name: "Paladin", emoji: "🛡️", blurb: "13 in every stat; only from a Scroll drop" },
];
export const STATUS = {
  0: { t: "Idle", cls: "green", e: "😌" },
  1: { t: "Resting", cls: "ice", e: "🛌" },
  2: { t: "On a gold quest", cls: "gold", e: "🗺️" },
  3: { t: "Meditating", cls: "ice", e: "🧘" },
  4: { t: "In the arena", cls: "red", e: "🏟️" }, // hosting, or a challenger waiting to be settled
  5: { t: "On a gem quest", cls: "gold", e: "💎" },
  99: { t: "Listed for sale", cls: "", e: "🏷️" },
};
export const statusOf = (s) => STATUS[n(s)] ?? { t: `Status ${s}`, cls: "", e: "❔" };
export const statusChip = (s) => {
  const st = statusOf(s);
  return h(`span.chip${st.cls ? "." + st.cls : ""}`, { "data-tip": `${st.t}: what the hero is doing right now (its status on chain)` }, `${st.e} `, h("span.kd-st-t", st.t));
};
export const SLOTS = [
  { name: "Head", e: "🪖" },
  { name: "Body", e: "🥋" },
  { name: "Left hand", e: "🗡️" },
  { name: "Right hand", e: "🎸" },
  { name: "Pants", e: "👖" },
  { name: "Feet", e: "👢" },
  { name: "Neck", e: "📿" },
];
/** The one stat table: level-ups, gear and crafting all use these codes. Health and mana are the maximums. */
export const STATS = ["strength", "max health", "agility", "magic", "defense", "max mana", "luck"];
export const GEAR_STATS = STATS;
export const LEVEL_STATS = STATS;
export const EFFECTS = ["material", "heals", "restores mana"];
const MONSTER_EMOJI = { slime: "🟢", goblin: "👺", "orc brute": "👹", troll: "🧌", wisp: "✨", shade: "🌑", lich: "💀", "goblin chief": "🤴", "wisp queen": "🧚", dragon: "🐉" };
export const monsterEmoji = (name, kind) => MONSTER_EMOJI[String(name).toLowerCase()] ?? ["👾", "🔮", "💰"][n(kind)] ?? "👾";
const TREASURE_EMOJI = { gem: "💎", dragonscale: "🐉", goblinear: "👂", wispessence: "✨", kybershard: "🔷", gravityorb: "🔮", dscale: "🐉", gorb: "🔮" };
export const treasureEmoji = (name) => TREASURE_EMOJI[String(name).toLowerCase().replace(/[^a-z]/g, "")] ?? "🏺";
export const gearEmoji = (slot) => SLOTS[n(slot)]?.e ?? "🧰";
export const itemEmoji = (effect) => ["🧱", "🧪", "🔮"][n(effect)] ?? "🧪";

// --- heroes --------------------------------------------------------------------------
const heroNames = new Map();
export const heroName = (id) => heroNames.get(n(id)) ?? `Hero #${id}`;
const FIELDS = ["level", "xp", "status", "strength", "health", "currentHealth", "magic", "mana", "maxMana", "agility", "luck", "wisdom", "haki", "perception", "defense", "name", "uri", "male", "heroClass", "gear", "bornAt"];
/** A hero record as a plain object with `id`. */
export function heroObj(id, r) {
  const o = { id: n(id) };
  for (const f of FIELDS) o[f] = r[f];
  o.gear = [...r.gear].map(n);
  for (const f of FIELDS) if (typeof o[f] === "bigint") o[f] = Number(o[f]);
  heroNames.set(o.id, o.name);
  return o;
}
export async function heroesOf(addr = me()) {
  if (!has("hero")) return [];
  const ids = [...(await v("HeroViewFacet", "heroIdsOf", [addr]))];
  if (!ids.length) return [];
  const rs = await v("HeroViewFacet", "heroGetMany", [ids]);
  return ids.map((id, i) => heroObj(id, rs[i]));
}
export async function heroById(id) {
  return heroObj(id, await v("HeroViewFacet", "heroGet", [BigInt(id)]));
}
/**
 * The hero ids a realm-wide board reads: every hero on the practice chain, the
 * newest HERO_WINDOW on the testnet, which every player shares (a board there
 * says so).
 */
export const HERO_WINDOW = 200;
export function heroWindow(count) {
  const k = NET.testnet ? Math.min(n(count), HERO_WINDOW) : n(count);
  return Array.from({ length: k }, (_, i) => BigInt(n(count) - k + i + 1));
}
/** Every hero in the world (the newest HERO_WINDOW on the testnet), with its holder. */
export async function allHeroes() {
  const count = n(await v("HeroViewFacet", "heroCount"));
  if (!count) return [];
  const ids = heroWindow(count);
  const [rs, owners] = await Promise.all([v("HeroViewFacet", "heroGetMany", [ids]), Promise.all(ids.map((id) => v("HeroViewFacet", "heroOwnerOf", [id])))]);
  return ids.map((id, i) => ({ ...heroObj(id, rs[i]), owner: owners[i] }));
}

// The active hero: picked once per account and reused by every module.
const pick = new Map();
const pickKey = (addr) => `kingdom.hero.${String(addr).toLowerCase()}`;
function readPick(addr) {
  if (pick.has(addr)) return pick.get(addr);
  try {
    return Number(localStorage.getItem(pickKey(addr)) || 0);
  } catch {
    return 0;
  }
}
export function setActive(id) {
  pick.set(me(), n(id));
  try {
    localStorage.setItem(pickKey(me()), String(n(id)));
  } catch {}
  refreshAll();
}
/** { heroes, hero } for the player: `hero` is the active one (or null). */
export async function active() {
  const heroes = await heroesOf();
  const want = readPick(me());
  const hero = heroes.find((x) => x.id === want) ?? heroes[0] ?? null;
  return { heroes, hero };
}

export const classOf = (hero) => CLASSES[n(hero.heroClass)] ?? CLASSES[0];
export const xpNeed = (hero) => hero.level * 10;
export function meter(label, now, max, kind = "", tip) {
  const pctv = max > 0 ? Math.max(0, Math.min(100, (100 * now) / max)) : 0;
  return h("div.kd-meter", { "data-tip": tip ?? label }, h("span.kd-meter-k", label), h(`div.bar${kind ? "." + kind : ""}`, h("i", { style: { width: `${pctv}%` } })), h("b.kd-meter-v", `${now}/${max}`));
}
export const heroMeters = (hero) => [
  meter("❤️ HP", hero.currentHealth, hero.health, "red", "Current health out of max health. Quests, monsters and fights cost health; rest or drink a potion to heal."),
  meter("🔮 MP", hero.mana, hero.maxMana, "ice", "Mana out of max mana. Magic monsters and mana recipes spend it; meditate or drink a mana potion."),
  meter("⭐ XP", Math.min(hero.xp, xpNeed(hero)), xpNeed(hero), "gold", `xp toward the next level (level ${hero.level} costs ${xpNeed(hero)} xp)`),
];

/** Switches the district to another Kingdom module. */
export const goModule = (id) => showModule(id);

/** The strip at the top of a module: the active hero, and a switch. */
export function heroBar({ need = "", what = "this" } = {}) {
  return region(async () => {
    const { heroes, hero } = await active();
    if (!hero) {
      const cfg = has("hero") ? await v("HeroViewFacet", "heroConfig") : null;
      return h(
        "div.msg.warn",
        h("h4", "You need a hero first"),
        `${need || `Heroes do everything in ${what}.`} Mint one${cfg ? ` for ${fmtEth(cfg.mintPrice, 3)}` : ""} in the Heroes module.`,
        " ",
        btn("🦸 Go to Heroes", "Opens the hero roster, where you mint and pick heroes", () => goModule("hero"), { kind: "gold" }),
      );
    }
    const cls = classOf(hero);
    return h(
      `div.kd-bar.kd-c${n(hero.heroClass)}`,
      h("div.kd-bar-face", { "aria-hidden": "true" }, cls.emoji),
      h(
        "div.kd-bar-main",
        h(
          "div.row",
          h("b.kd-bar-name", hero.name),
          h("span.chip.gold", { "data-tip": "The hero's level" }, `Lv ${hero.level}`),
          statusChip(hero.status),
          h("span.dim", `${cls.name} #${hero.id}`),
          hero.xp >= xpNeed(hero) ? h("button.chip.btnlike", { type: "button", "data-tip": `${hero.name} has the ${xpNeed(hero)} xp a level costs: level up in Heroes`, onclick: () => goModule("hero") }, "⬆️ Ready to level up") : null,
        ),
        h("div.kd-bar-meters", heroMeters(hero)),
      ),
      heroes.length > 1
        ? h(
            "div.kd-bar-pick",
            h("span.kicker", "Active hero"),
            h(
              "div.row",
              { style: { display: "contents" } },
              heroes.map((x) =>
                h(
                  "button.chip.btnlike",
                  { type: "button", "aria-pressed": String(x.id === hero.id), "data-tip": `Makes ${x.name} your active hero in every Kingdom module`, onclick: () => setActive(x.id) },
                  `${classOf(x).emoji} ${x.name}`,
                ),
              ),
            ),
          )
        : null,
    );
  });
}

/** kit.doBtn(), dimmed when `o.wait` says the action isn't ready yet (it still runs, so the contract can explain why). */
export const doBtn = (label, tip, run, o = {}) => kitBtn(label, tip, run, { ...o, cls: [o.cls, o.wait && "kd-wait"].filter(Boolean).join(".") });

// --- results ------------------------------------------------------------------------
/** A banner that keeps the last thing that happened (outside the live regions). */
export function resultBox() {
  const el = h("div.kd-result", { "aria-live": "polite" });
  el.show = ({ tone = "win", title, lines = [], celebrate = false }) => {
    clear(el, h(`div.msg.${tone}`, h("h4", title), lines.filter(Boolean).map((l) => h("div", l))));
    if (celebrate) confetti(innerWidth / 2, innerHeight / 3);
    el.scrollIntoView?.({ block: "nearest" });
  };
  return el;
}

// --- sends ----------------------------------------------------------------------------
const cur = (id, amt) => (BigInt(id) === TOKEN.ETH || BigInt(id) === TOKEN.SEND ? fmtCur(amt, id) : `${amt}`);
const slotName = (s) => SLOTS[n(s)]?.name.toLowerCase() ?? `slot ${s}`;
const FRIENDLY = {
  KdNoSuchHero: ([id]) => `There is no hero #${id}.`,
  KdNotHeroOwner: ([id, a]) => `${nameOf(a)} doesn't hold ${heroName(id)} (a listed hero sits in the market's escrow).`,
  KdHeroBusy: ([id, s]) => `${heroName(id)} is busy: ${statusOf(s).t.toLowerCase()}. Finish that first.`,
  HeroBadName: () => "Names are 3 to 10 characters when minting (4 to 9 when renaming), with no quotes or backslashes.",
  HeroNameTaken: ([name]) => `"${name}" is taken: every hero name is unique (and case-sensitive).`,
  HeroNotEnoughXp: ([id, xp, need]) => `${heroName(id)} has ${xp} xp; the next level costs ${need}.`,
  HeroSoldOut: ([cap]) => `All ${cap} heroes of the paid mint exist.`,
  HeroZeroRecipient: () => "A hero needs someone to mint it to.",
  HeroBadClass: ([c]) => `Class ${c} doesn't exist here.`,
  HeroBadStat: ([s]) => `Stat ${s} isn't one a level-up can raise.`,
  HeroDropAlreadyClaimed: ([d, a]) => `${nameOf(a)} already claimed a hero from drop #${d}: one per account.`,
  HeroDropClosed: ([d]) => `Drop #${d} is closed (its allowlist was cleared).`,
  HeroDropNoSuchDrop: ([d]) => `There is no hero drop #${d}.`,
  HeroDropNotAllowlisted: ([d, a]) => `${nameOf(a)} isn't on drop #${d}'s allowlist.`,
  HeroDropNotPaladinDrop: ([d]) => `Paladins only come from a drop named "Scroll"; drop #${d} isn't one.`,
  TrainCoolingDown: ([id, at]) => `${heroName(id)} needs a breather: the next meditation can start ${whenText(at)}.`,
  TrainHealthFull: ([id]) => `${heroName(id)} is already at full health.`,
  TrainManaFull: ([id]) => `${heroName(id)} already has full mana.`,
  TrainNotTraining: ([id]) => `${heroName(id)} isn't in that training session.`,
  TrainTooEarly: ([id, at]) => `${heroName(id)} isn't done yet: ready ${whenText(at)}.`,
  QuestBudgetSpent: ([q]) => `Quest #${q} has spent its budget. The owner can refill it.`,
  QuestCoolingDown: ([id, at]) => `${heroName(id)} can go on the next gem quest ${whenText(at)}.`,
  QuestLevelTooLow: ([id, lv, need]) => `${heroName(id)} is level ${lv}; this quest needs level ${need}.`,
  QuestNoSuchGoldQuest: ([q]) => `There is no gold quest #${q}.`,
  QuestNotEnoughHealth: ([id, hp, dmg]) => `${heroName(id)} has ${hp} health and the quest hits for ${dmg}: heal first (health must stay above the damage).`,
  QuestNotQuesting: ([id]) => `${heroName(id)} isn't on that kind of quest.`,
  QuestTooEarly: ([id, at]) => `${heroName(id)} is still on the road: back ${whenText(at)}.`,
  QuestTimeTooLong: ([t, max]) => `A quest can take at most ${span(n(max))} (asked ${span(n(t))}).`,
  KdRewardTooHigh: ([amt, max]) => `That's above the ${fmtSend(max, 0)} limit for rewards and caps (asked ${fmtSend(amt, 0)}).`,
  KdHeroSettlingIn: ([, readyAt]) => `This hero changed hands less than a day ago, so it earns no pot SEND until it has settled in (${whenText(readyAt)}).`,
  QuestWrongQuest: ([id, curQ, q]) => `${heroName(id)} is on quest #${curQ}, not #${q}.`,
  MonsterCoolingDown: ([id, at]) => `${heroName(id)} can face this monster again ${whenText(at)}.`,
  MonsterNoStake: ([id]) => `${heroName(id)} has no SEND staked.`,
  MonsterNoSuchMonster: ([k, m]) => `There is no ${["basic", "magic", "treasure"][n(k)] ?? ""} monster #${m}.`,
  MonsterNotEnoughHealth: ([id, hp, dmg]) => `${heroName(id)} has ${hp} health and this monster hits for ${dmg}: it would not survive. Heal first.`,
  MonsterNotEnoughMana: ([id, mp, cost]) => `${heroName(id)} has ${mp} mana; this fight costs ${cost}.`,
  MonsterTooStrong: ([id, pow, hp]) => `Too strong: it has ${hp} hp and ${heroName(id)} hits with ${pow}. Level up or gear up.`,
  MonsterStakeLocked: ([id, at]) => `${heroName(id)}'s stake is locked for 7 days after its last stake: it unlocks ${whenText(at)}.`,
  MonsterBadDropChance: ([c]) => `Luck per win is 0 to 100, not ${c}.`,
  ArenaCoolingDown: ([id, at]) => `${heroName(id)} can fight in this arena again ${whenText(at)}.`,
  ArenaDailyTooSoon: ([, , at]) => `Today's reward is claimed: the next one is ${whenText(at)} (once a day per account and per hero).`,
  ArenaEmpty: () => "Nobody is hosting this arena: enter it instead.",
  ArenaFeeTooHigh: ([b]) => `A fee of ${b} bps is above the 1,000 bps cap.`,
  ArenaNoSuchArena: ([, id]) => `There is no arena #${id} of that kind.`,
  ArenaNotEnoughSend: ([a, have, cost]) => `${nameOf(a)} has ${fmtSend(have)} in the diamond; this arena costs ${fmtSend(cost)}.`,
  ArenaNotHost: ([, , id]) => `${heroName(id)} isn't hosting that arena.`,
  ArenaOccupied: ([, , host]) => `${heroName(host)} is hosting already: challenge it instead.`,
  ArenaChallengePending: ([, , who_]) => `${heroName(who_)}'s challenge here hasn't been settled yet: settle it first.`,
  ArenaNoChallenge: () => "There is no challenge waiting here.",
  ArenaSettleTooEarly: ([, , from]) => `The dice need one more block: it can be settled from block ${from}.`,
  ArenaPotEmpty: () => "The Kingdom's pot is empty (or the daily reward is 0): the owner has to fund it first.",
  TreasureEmptyName: () => "A treasure needs a name.",
  TreasureNameTaken: ([name]) => `A treasure called "${name}" exists already.`,
  TreasureNoSuchSwap: ([s]) => `There is no treasure swap #${s}.`,
  TreasureSameTreasure: () => "A swap must turn one treasure into a different one.",
  TreasureSwapClosed: ([s]) => `Swap #${s} is closed.`,
  TreasureZeroAmount: () => "The amount must be at least 1.",
  KdNoSuchTreasure: ([id]) => `There is no treasure #${id}.`,
  EquipNoSuchGear: ([g]) => `There is no gear piece #${g}.`,
  EquipNotEquipped: ([id, g]) => `${heroName(id)} isn't wearing piece #${g}.`,
  EquipNotGearHolder: ([g, a]) => `${nameOf(a)} doesn't hold piece #${g} (worn gear sits in the armory's escrow).`,
  EquipSlotTaken: ([id, s, g]) => `${heroName(id)}'s ${slotName(s)} slot holds piece #${g}: take it off first.`,
  EquipBadEffect: ([e]) => `Effect ${e} doesn't exist (0 material, 1 heal, 2 mana).`,
  EquipBadSlot: ([s]) => `Slot ${s} doesn't exist (0 to 6).`,
  EquipBadStat: ([s]) => `Stat ${s} doesn't exist (0 to 6).`,
  EquipEmptyName: () => "It needs a name.",
  EquipNoSuchItem: ([i]) => `There is no item type #${i}.`,
  EquipNoSuchSchema: ([s]) => `There is no gear design #${s}.`,
  EquipSupplyBelowMinted: ([, sup, minted]) => `${minted} are minted already: the supply can't go below that (asked ${sup}).`,
  EquipSoldOut: ([, sup]) => `Sold out: all ${sup} of this design are minted.`,
  ShopBadKind: () => "An offer is gear (0) or an item (1).",
  ShopNoSuchOffer: ([o]) => `There is no offer #${o}.`,
  ShopNotAPotion: () => "That item isn't a potion: it can't be drunk.",
  ShopOfferClosed: ([o]) => `Offer #${o} is off the shelf.`,
  ShopTooMany: ([q, max]) => `At most ${max} gear pieces per purchase (asked ${q}).`,
  ShopZeroPrice: () => "A price must be above 0 (a free offer would be an open mint).",
  ShopZeroQuantity: () => "Buy at least one.",
  CraftNoSuchRecipe: ([r]) => `There is no recipe #${r}.`,
  CraftNotEnoughMana: ([id, mp, need]) => `${heroName(id)} has ${mp} mana; this recipe needs ${need}.`,
  CraftRecipeClosed: ([r]) => `Recipe #${r} is closed.`,
  CraftWrongGear: ([g, want]) => `Piece #${g} isn't a "${want}".`,
  CraftBadBook: ([b]) => `Book ${b} doesn't exist (0 basic, 1 mana, 2 advanced).`,
  CraftBadResult: ([k]) => `Result kind ${k} doesn't exist (0 upgrade, 1 new gear, 2 items).`,
  CraftBookCost: ([b]) => `That cost doesn't fit the ${["basic", "mana", "advanced"][n(b)] ?? ""} book: basic needs SEND (no mana, no treasure), mana needs mana, advanced needs a treasure.`,
  CraftUpgradeNeedsGear: () => "An upgrade recipe must name the gear it takes.",
  CraftZeroAmount: () => "Amounts must be at least 1.",
  TreasureDropAlreadyClaimed: ([d, a]) => `${nameOf(a)} already claimed drop #${d}.`,
  TreasureDropClosed: ([d]) => `Drop #${d} is closed.`,
  TreasureDropNoSuchDrop: ([d]) => `There is no treasure drop #${d}.`,
  TreasureDropNotAList: ([d]) => `Drop #${d} uses a Merkle allowlist, not an on-chain list.`,
  TreasureDropNotEligible: ([d, a]) => `${nameOf(a)} isn't on drop #${d}'s list.`,
  TreasureDropZeroAmount: () => "A drop must give at least 1.",
  ExchangeBadCurrency: () => "Prices are in SEND or ETH only.",
  ExchangeNoSuchListing: ([l]) => `Listing #${l} is gone (sold or delisted).`,
  ExchangeNotSeller: ([l, a]) => `${nameOf(a)} didn't list #${l}.`,
  ExchangeZeroPrice: () => "A price must be above 0.",
  LedgerInsufficientBalance: ([a, id, have, need]) =>
    BigInt(id) === TOKEN.SEND || BigInt(id) === TOKEN.ETH
      ? `${nameOf(a)} has ${cur(id, have)} in the diamond but needs ${cur(id, need)}. Deposit more with the buttons at the top.`
      : `${nameOf(a)} has ${have} of that and needs ${need}.`,
};
async function friendly(err) {
  if (!(err instanceof TxError)) return err;
  const [a, id, have, need] = err.decoded.args ?? [];
  if (err.decoded.name === "LedgerInsufficientBalance" && BigInt(id) !== TOKEN.SEND && BigInt(id) !== TOKEN.ETH) {
    // an item, gear piece or treasure: name it from the ledger's metadata
    const label = await view("LedgerFacet", "name", [id]).catch(() => "");
    err.decoded.text = `${nameOf(a)} has ${have} ${label || "of that"} and needs ${need}.`;
    return err;
  }
  if (FRIENDLY[err.decoded.name]) {
    try {
      err.decoded.text = FRIENDLY[err.decoded.name](err.decoded.args ?? []);
    } catch {}
  }
  return err;
}
/** sendAs() with Kingdom-flavoured revert messages. */
export async function tx(contract, fn, args = [], extra = {}) {
  await chainNow().catch(() => {});
  try {
    return await sendAs(contract, fn, args, extra);
  } catch (e) {
    throw await friendly(e);
  }
}
/** A send by one of the cast (index i), labelled with who acts. */
export const castTx = (i, contract, fn, args = [], extra = {}) => tx(contract, fn, args, { ...extra, from: C.accounts[i], label: `${who(i)}: ${extra.label ?? fn}` });
/** A view that may revert, wrapped like tx(). */
export async function tryView(contract, fn, args) {
  try {
    return await v(contract, fn, args);
  } catch (e) {
    throw await friendly(e);
  }
}

// --- the cast -------------------------------------------------------------------------
const CAST_HEROES = [
  { base: "Hero", cls: 0 },
  { base: "Rocket", cls: 1, male: true },
  { base: "Grabby", cls: 1, male: true },
  { base: "Jitters", cls: 2, male: true },
  { base: "Gemstone", cls: 0, male: true },
  { base: "Hayseed", cls: 0, male: true },
  { base: "Merlina", cls: 2, male: false },
  { base: "Hodlpepe", cls: 0, male: true },
];
/** The cast other than the player: [{ i, addr, label }]. */
export const rivals = () => CAST.map((_, i) => i).filter((i) => i !== (P.player ?? 0) && C.accounts[i]).map((i) => ({ i, addr: C.accounts[i], label: who(i) }));
export async function freeName(base) {
  for (let k = 0; k < 50; k++) {
    const name = (k ? `${base}${k + 1}` : base).slice(0, 10);
    if (await view("HeroViewFacet", "heroNameAvailable", [name])) return name;
  }
  throw refuse(`No free hero name starting "${base}" was found`);
}
// --- the testnet --------------------------------------------------------------------------
/**
 * The cast's free hero drop on the testnet (seed kingdomCast in
 * lib/seeds/kingdoms.ts): { drop, members }, or null. A hero costs 0.016 ETH
 * and each character lives on 0.003 test ETH, so there they call their hero
 * from this drop instead of minting it.
 */
export function castDrop() {
  const s = P.world?.seeds?.kingdomCast;
  return NET.testnet && s && typeof s === "object" && n(s.drop) && Array.isArray(s.members) ? s : null;
}
/** The most ETH one cast move spends on the testnet: they live on pocket money (TESTNET.md rule 6). */
export const castEthCap = () => ethAmount(1);
/** Refuses a cast move that would spend more ETH than a character spends on the testnet. */
export function castCanPay(i, wei, what = "this") {
  if (!NET.testnet || BigInt(wei ?? 0n) <= castEthCap()) return;
  throw refuse(`${who(i)} lives on test pocket money here and spends at most ${fmtEth(castEthCap(), 6)} a move: ${what} costs ${fmtEth(wei, 6)}`);
}
/** Whether character i can still call their free hero from the cast's drop (testnet only). */
export async function castCanCall(i) {
  const d = castDrop();
  if (!d || !C.accounts[i]) return false;
  if (!d.members.some((a) => String(a).toLowerCase() === C.accounts[i].toLowerCase())) return false;
  return !(await v("HeroDropFacet", "heroDropClaimed", [BigInt(d.drop), C.accounts[i]]));
}

/**
 * Character i gets a hero of their own: on the practice chain they mint it,
 * paying the ETH price from their wallet; on the testnet they call it from the
 * cast's free drop (heroDropClaim, sent by them), once each.
 */
export async function castMint(i) {
  const c = CAST_HEROES[i] ?? CAST_HEROES[0];
  const price = (await v("HeroViewFacet", "heroConfig")).mintPrice;
  if (NET.testnet && i !== 0) {
    // the cast call their hero from their free drop; the player (0) mints from their own wallet
    const d = castDrop();
    if (await castCanCall(i)) {
      const name = await freeName(c.base);
      const proof = merkle(d.members).proof(C.accounts[i]);
      const r = await castTx(i, "HeroDropFacet", "heroDropClaim", [BigInt(d.drop), proof, name, c.male ?? true, BigInt(c.cls)], { label: `calls ${name} from the cast's free drop` });
      return { r, name };
    }
    castCanPay(i, price, d ? `a second hero (their free one from the cast's drop is called)` : "a hero");
  }
  const name = await freeName(c.base);
  const r = await castTx(i, "HeroFacet", "heroMint", [name, c.male ?? true, BigInt(c.cls), C.accounts[i]], { value: price, label: `mints ${name}` });
  return { r, name };
}

/**
 * An idle hero character i can part with, to sell or to give away. On the
 * practice chain they mint one if none is idle. On the testnet a new hero
 * costs more than their pocket money, so they keep their last one: only a
 * second hero (one they bought from a player, say) is spare.
 */
export async function castSpare(i) {
  const a = C.accounts[i];
  const mine = await heroesOf(a);
  const idle = mine.filter((x) => n(x.status) === 0);
  if (NET.testnet) {
    if (mine.length >= 2 && idle.length) return idle[0];
    throw refuse(`${who(i)} keeps ${mine.length ? "their one hero" : "the one hero the cast's drop gives them"} for the Kingdom: on the testnet another costs ${fmtEth((await v("HeroViewFacet", "heroConfig")).mintPrice, 3)}, more than their pocket money. Sell them one of yours and they'll have one to spare.`);
  }
  if (idle.length) return idle[0];
  await castMint(i);
  const fresh = (await heroesOf(a)).find((x) => n(x.status) === 0);
  if (!fresh) throw refuse(`${who(i)} has no idle hero to part with`);
  return fresh;
}

/**
 * Sends an arena settlement once the contract will take it. A settle reads the
 * challenge block's hash, so it works from the next block on. On Robinhood
 * Chain `block.number` is the parent chain's block, about 12 s apart: until it
 * moves, the check (eth_estimateGas, which opens no wallet) says
 * ArenaSettleTooEarly, so this waits, reports { now, from } through onWait and
 * asks again. The practice chain mines the settle in the next block at once.
 */
export async function whenSettleable(send, { onWait, timeout = 180_000 } = {}) {
  const t0 = Date.now();
  for (;;) {
    try {
      return await send();
    } catch (e) {
      const early = e instanceof TxError && e.preflight && e.decoded?.name === "ArenaSettleTooEarly";
      if (!early || !NET.testnet || Date.now() - t0 > timeout) throw e;
      onWait?.({ now: await evmBlockNumber().catch(() => 0), from: n(e.decoded.args?.[2]) });
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
/** Makes sure character i has `amount` SEND in the ledger (depositing from their wallet). */
/** Tops cast member i's ledger SEND up to `amount` from their wallet (the faucet's drip on the testnet), or says plainly who is short. */
export async function castFund(i, amount) {
  await ensureSend(amount, C.accounts[i]);
}

// --- allowlists (Merkle trees over the cast) -------------------------------------------
// Drops store only a Merkle root. The proofs are rebuilt here from the cast:
// every subset of the eight characters is tried until one gives the root on
// chain, so the page shows exactly who is on the list without keeping any
// list of its own.
const leafOf = (addr) => keccak256(String(addr).toLowerCase());
const pairHash = (a, b) => (BigInt(a) < BigInt(b) ? keccak256(concat([a, b])) : keccak256(concat([b, a])));
export function merkle(addrs) {
  let level = addrs.map(leafOf).sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
  const layers = [level];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pairHash(level[i], level[i + 1]) : level[i]);
    layers.push(next);
    level = next;
  }
  return {
    root: level[0] ?? "0x" + "0".repeat(64),
    proof(addr) {
      let idx = layers[0].indexOf(leafOf(addr));
      if (idx < 0) return null;
      const out = [];
      for (const layer of layers.slice(0, -1)) {
        const sib = idx ^ 1;
        if (sib < layer.length) out.push(layer[sib]);
        idx >>= 1;
      }
      return out;
    },
  };
}
export const leafHex = leafOf;
let rootsBySubset = null;
/** The cast members whose tree has this root, or null when it is not a cast list. */
export function allowlistOf(root) {
  if (!rootsBySubset) {
    rootsBySubset = new Map();
    const accts = C.accounts.slice(0, CAST.length);
    for (let mask = 1; mask < 1 << accts.length; mask++) {
      const members = accts.filter((_, k) => mask & (1 << k));
      rootsBySubset.set(merkle(members).root.toLowerCase(), members);
    }
  }
  return rootsBySubset.get(String(root).toLowerCase()) ?? null;
}
/** Checkboxes for the cast; read() → addresses. */
export function castPicker(label, tip, preset = []) {
  const boxes = CAST.map((c, i) => {
    const input = h("input", { type: "checkbox", checked: preset.includes(i), "aria-label": `${c.name()} on the list`, "data-tip": `Puts ${c.name()} on the list` });
    return { i, input, el: h("label.kd-check", input, `${c.emoji} ${c.name()}`) };
  });
  return {
    el: h("fieldset.kd-cast", h("legend", { "data-tip": tip }, label), boxes.map((b) => b.el)),
    read: () => boxes.filter((b) => b.input.checked).map((b) => C.accounts[b.i]),
  };
}

// --- misc ---------------------------------------------------------------------------------
export const potChip = (pot) =>
  h(`span.chip.${pot > 0n ? "green" : "red"}`, { "data-tip": "The Kingdom's reward pot: quests, monsters and the arena's daily reward pay SEND out of it, never more than it holds" }, `🏺 Pot ${fmtSend(pot, 0)}`);
/**
 * The hero's daily SEND cap: gold quests and monster rewards together pay a
 * hero at most this much per UTC day (heroDailyCapLeft, heroDailyCap).
 */
export async function capInfo(heroId) {
  if (!has("hero")) return null;
  const [[left, resetsAt], cap, settledAt] = await Promise.all([
    v("HeroViewFacet", "heroDailyCapLeft", [BigInt(heroId)]),
    v("HeroViewFacet", "heroDailyCap"),
    v("HeroViewFacet", "heroSettledAt", [BigInt(heroId)]),
  ]);
  return { left, resetsAt, cap, settledAt };
}
export async function capChip(heroId, name) {
  const c = await capInfo(heroId);
  if (!c) return null;
  const tip = `Quests and monsters pay ${name ?? "a hero"} at most ${fmtSend(c.cap, 0)} a UTC day; a reward above what is left shrinks to it`;
  if (c.cap === 0n) return h("span.chip.red", { "data-tip": tip }, "💰 SEND rewards are off (cap 0)");
  if (c.settledAt > BigInt(Math.floor(await chainNow()))) {
    // A hero that changed hands earns no pot SEND for a day (heroSettledAt).
    return h(
      "span.row.kd-cap",
      h("span.chip.gold", { "data-tip": `${name ?? "This hero"} changed hands less than a day ago, so quests, monsters and the arena's daily reward pay it no SEND until it has settled in. That stops a hero being bought, cashed in and sold straight back.` }, "🧳 Settling in"),
      timer(c.settledAt, { before: "earns again in ", done: "earns again now", cls: "chip" }),
    );
  }
  return h(
    "span.row.kd-cap",
    h(`span.chip.${c.left > 0n ? "green" : "red"}`, { "data-tip": tip }, `💰 ${fmtSend(c.left, 0).replace(" SEND", "")} / ${fmtSend(c.cap, 0)} left today`),
    c.left < c.cap ? timer(c.resetsAt, { before: "resets in ", done: "resets now", cls: "chip" }) : null,
  );
}
/**
 * The contract's own limits, read by asking it: a static call (nothing is
 * sent) with an oversized value reverts KdRewardTooHigh(asked, max), and max
 * is the limit. Used in the owner tools only (the calls are onlyOwner).
 */
let limitCache = null;
export function limits() {
  if (limitCache) return limitCache;
  const huge = 2n ** 200n;
  const probe = (contract, fn, args) =>
    call(G.diamond, contract, fn, args, G.owner).then(
      () => null,
      (e) => (e instanceof TxError && e.decoded.name === "KdRewardTooHigh" ? BigInt(e.decoded.args[1]) : null),
    );
  limitCache = Promise.all([probe("QuestFacet", "questCreateGold", [huge, huge, 1n, 0n, 1n, "limit probe"]), probe("HeroFacet", "heroSetDailyCap", [huge])]).then(([reward, cap]) => ({ reward, cap }));
  return limitCache;
}
/** Appends the contract's limit (reward or cap) to a field's tip once it is known. */
export function withLimit(f, which) {
  const el = f.input ?? f.sel;
  limits().then((l) => {
    if (l[which] != null) el.dataset.tip = `${el.dataset.tip}; the contract allows at most ${fmtSend(l[which], 0)}`;
  });
  return f;
}
/** Fills a field from a chain read (wei amounts as whole tokens), unless the player typed in it first. */
export function prefill(f, read) {
  const el = f.input ?? f.sel;
  let touched = false;
  el.addEventListener("input", () => (touched = true));
  Promise.resolve()
    .then(read)
    .then((val) => {
      if (!touched && val != null) el.value = typeof val === "bigint" ? fmtAmount(val, 18, 6).replaceAll(",", "") : String(val);
    })
    .catch(() => {});
  return f;
}
export async function potWarning() {
  if (!has("hero")) return null;
  const pot = (await v("HeroViewFacet", "heroPot")).balance;
  if (pot > 0n) return null;
  return h("div.msg.warn", h("h4", "The reward pot is empty"), "SEND rewards pay out of the Kingdom's pot and are capped to what it holds, so right now they pay 0. ", isOwnerAddr() ? "You own the diamond: fund it in Heroes → Kingdom pot." : "The diamond's owner funds it.");
}
export const isOwnerAddr = (a = me()) => Boolean(G.owner) && String(a).toLowerCase() === String(G.owner).toLowerCase();
/** Names a module escrow account so it reads well everywhere. */
export const nameEscrow = (addr, label) => addr && nameAddress(addr, label);
/** Small "label: value" pair list. */
export const facts = (pairs) => h("div.kd-facts", pairs.filter(Boolean).map(([k, val, tip]) => h("div", tip ? { "data-tip": tip } : {}, h("span", k), h("b", val))));
export const youOr = (addr) => (String(addr).toLowerCase() === me().toLowerCase() ? "you" : nameOf(addr));
