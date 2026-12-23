// Every Sendling's stats as the game shows them (contracts/sendlings/SENDLINGSTATS.md): the Sendlands' thirteen
// skills with what its wearables add, its level and the level it started at, its base Shine (its base rarity score)
// and its Frenship (a point a day of play) with its clock. One reader and a few small pieces for every place a Sendling's stats appear:
// the 🧸 sheet (panel.js), the Sendling bar (hud.js), the launch pad (launch.js) and the first present's reveal.
//
//   statsOf(id)         sendlingStatsOf, as plain numbers: { level, xp, baseLevel, startXp, baseShine, shine, pats,
//                       lastPat, nextPatAt, nextPointAt, fallsFrom, falling, skills[13], boosts[13], pieces[16],
//                       gearBoosts[13], element, elementName, tier, gearTier, gearStyle, toPick, nextTierAt, picked[9],
//                       branch[9] } (pieces: { skill, boost } a slot, null where nothing raises a skill; skills count
//                       what it wears and its element gear; element null without the elements module); null without
//                       the stats module
//   choiceLevels(id)    an opened box's ten choices: [{ level, baseShine }]
//   SKILLS              [{ id, name, icon }] in the contract's order (the Sendlands' catalogue's)
//   typeSkill(typeId)   { skill, boost } a wardrobe type raises (the chain's table, read once a page)
//   seasonSkill(slot, rarity)  the same for a Season Hall item
//   skillsEl(s)         the thirteen as a grid: icon, name, value and "+n" from what it wears
//   playOf(id)          its Frenship and play clock (module sendlingPlay); frenshipText(s, p, now) one line on it
import { h } from "../../ui.js";
import * as C from "./chain.js";
import { ELEMENTS, gearOf } from "./elements.js";
import { num as n } from "../../helpers.js";

/** The Sendlands' skills, in LibSendlingStats' order (game/public/meta/citadel-catalogue.json `skills`). */
export const SKILLS = [
  ["attack", "Attack", "⚔️"],
  ["defence", "Defense", "🛡️"],
  ["magic", "Magic", "✨"],
  ["vitality", "Vitality", "❤️"],
  ["hashing", "Hashing", "⛏️"],
  ["farming", "Farming", "🌱"],
  ["fishing", "Fishing", "🎣"],
  ["forging", "Forging", "🔨"],
  ["trading", "Trading", "⚖️"],
  ["warding", "Warding", "🔮"],
  ["validating", "Validating", "🗼"],
  ["bridging", "Bridging", "🌉"],
  ["spirit", "Spirit", "🕯️"],
].map(([id, name, icon]) => ({ id, name, icon }));
/** What a worn piece adds to its skill, by tier (common .. cosmic): LibSendlingStats.boostOfTier. */
export const TIER_BOOST = [1, 2, 3, 5, 8, 13];
const NO_SKILL = 255;

/** Sendling `id`'s stats, or null (no stats module on this world, or not an adopted Sendling). */
export async function statsOf(id) {
  if (!C.hasStats()) return null;
  const [v, el] = await Promise.all([C.statsViewOf(id).catch(() => null), C.hasElements() ? C.elementViewOf(id).catch(() => null) : null]);
  if (!v) return null;
  // its element gear's skill-tree picks raise skills too (ELEMENTS.md): the totals here are the chain's two views summed
  const gear = el ? [...el.boosts].map(n) : Array(SKILLS.length).fill(0);
  return {
    level: n(v.level),
    xp: n(v.xp),
    baseLevel: n(v.baseLevel),
    startXp: n(v.startXp),
    baseShine: n(v.baseShine),
    shine: n(v.shine),
    pats: n(v.pats),
    frenship: n(v.pats), // (the score's name now: Frenship, SENDLINGSTATS.md)
    lastPat: n(v.lastPat),
    nextPatAt: n(v.nextPatAt),
    nextPointAt: n(v.nextPointAt),
    fallsFrom: n(v.fallsFrom),
    falling: Boolean(v.falling),
    skills: [...v.skills].map((x, k) => n(x) + gear[k]),
    boosts: [...v.boosts].map(n),
    gearBoosts: gear,
    pieces: [...v.pieceSkill].map((sk, i) => (n(sk) === NO_SKILL ? null : { skill: n(sk), boost: n(v.pieceBoost[i]) })),
    ...elementOf(el),
  };
}

/** The element part of statsOf from a sendlingElementOf view (none: element null). */
export function elementOf(el) {
  if (!el) return { element: null, elementName: "", tier: 0, gearTier: 0, gearStyle: 0, toPick: 0, nextTierAt: 0, picked: [], branch: [] };
  const { gear, style } = gearOf(el);
  return {
    element: n(el.element),
    elementName: ELEMENTS[n(el.element)]?.name ?? String(el.name ?? ""),
    tier: n(el.tier), // the gear tier its level reached
    gearTier: gear, // the tier its gear shows: the highest picked (0: the plain base set, which does nothing)
    gearStyle: style,
    toPick: n(el.toPick),
    nextTierAt: n(el.nextTierAt),
    picked: [...el.picked].map(Boolean),
    branch: [...el.branch].map(n),
  };
}

/** The rarity (1–10) and base Shine of each of opened box `id`'s ten choices, or null (no stats module). */
export async function choiceLevels(id) {
  if (!C.hasStats()) return null;
  const r = await C.statsChoicesOf(id).catch(() => null);
  return r ? [...r[0]].map((l, i) => ({ level: n(l), baseShine: n(r[1][i]) })) : null;
}

let typeTable = null;
/** { skill, boost } wardrobe type `typeId` raises when worn, or null (no stats module, or no such type). */
export async function typeSkill(typeId) {
  if (!C.hasStats()) return null;
  typeTable ??= (async () => {
    const out = [];
    for (let from = 1; from < 5_000; from += 500) {
      const [skills, boosts] = await C.typeSkillsFrom(from);
      skills.forEach((sk, i) => (out[from + i] = { skill: n(sk), boost: n(boosts[i]) }));
      if (skills.length < 500) break;
    }
    return out;
  })().catch(() => ((typeTable = null), []));
  return (await typeTable)[Number(typeId)] ?? null;
}

const SEASON_BOOST = { common: 1, uncommon: 2, rare: 3, epic: 5, legendary: 8, laurel: 3, bronze: 5, silver: 8, gold: 13 };
/** { skill, boost } a Season Hall item worn in wardrobe slot `slot` raises, by its rarity (or crown) name:
 *  LibSendlingStats.skillOfSeasonSlot (head Magic, eyewear Warding, back Bridging, trail Spirit) and boostOfShine. */
export function seasonSkill(slot, rarity) {
  const skill = slot === 3 ? 2 : slot === 1 || slot === 2 ? 9 : slot === 6 ? 11 : 12;
  const boost = SEASON_BOOST[String(rarity ?? "common").toLowerCase()] ?? 1;
  return { skill, boost };
}

/** "⚔️ Attack +3": what a wearable adds, for its label or tip. */
export const boostText = (b) => (b ? `${SKILLS[b.skill]?.icon ?? ""} ${SKILLS[b.skill]?.name ?? "?"} +${b.boost}` : "");

/** The thirteen skills as a grid: each its icon, name and value, with "+n" where what it wears (and its element gear) raises it. */
export function skillsEl(s, { compact = false } = {}) {
  const gear = s.gearBoosts ?? [];
  return h(
    `div.sl-skills${compact ? ".is-compact" : ""}`,
    { role: "list", "aria-label": "Skills" },
    SKILLS.map((k, i) => {
      const worn = s.boosts[i] ?? 0;
      const own = gear[i] ?? 0;
      const up = worn + own;
      const tip = `${k.name} ${s.skills[i]}: every Sendling starts at ${s.skills[i] - up}${worn ? `, what it wears adds ${worn}` : ""}${own ? `, its ${s.elementName} gear adds ${own}` : ""} (each wearable raises one skill, more the rarer it is)`;
      return h(
        "span.sl-skill",
        { role: "listitem", "data-tip": tip },
        h("i", { "aria-hidden": "true" }, k.icon),
        h("b", String(s.skills[i]), up ? h("em.sl-skill-up", ` +${up}`) : null),
        compact ? null : h("small", k.name),
      );
    }),
  );
}

/** When `t` (unix seconds) falls, as the player's clock shows it: "7:00 PM" today, "Sun 7:00 PM" within the week,
 *  else "Sat, Dec 12, 7:00 PM". */
export function whenText(t, now = Date.now() / 1000) {
  const d = new Date(t * 1000);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (t - now < 20 * 3600 && d.getDate() === new Date(now * 1000).getDate()) return time;
  const day = d.toLocaleDateString("en-US", t - now < 6 * 86400 ? { weekday: "short" } : { weekday: "short", month: "short", day: "numeric" });
  return `${day} ${time}`;
}

/** Frenship and its clock (SendlingPlayFacet.sendlingPlayOf), as plain values, or null (no play module, or not adopted):
 *  { frenship, playedToday, gameXpToday, falling, fallsFrom, nextDayAt, streakDays, active } */
export async function playOf(id) {
  if (!C.hasPlay()) return null;
  const v = await C.playViewOf(id).catch(() => null);
  if (!v) return null;
  return { frenship: n(v.frenship), playedToday: Boolean(v.playedToday), gameXpToday: n(v.gameXpToday), falling: Boolean(v.falling), fallsFrom: n(v.fallsFrom), nextDayAt: n(v.nextDayAt), streakDays: n(v.streakDays), active: Boolean(v.active) };
}

/** One line on its Frenship: how much, whether today's play has counted, whether a week without play has started it
 *  falling. `p` is playOf's (or null: the stats view's `pats`), `now` the chain's clock (unix seconds). */
export function frenshipText(s, p, now) {
  const f = p ? p.frenship : s.pats;
  const head = `${f} Frenship`;
  if (p?.falling || (!p && s.falling)) return `${head} · falling 1 a day: play to stop it`;
  if (p?.playedToday) return `${head} · today's play counted ✓`;
  const keep = p && p.fallsFrom > now ? ` · kept until ${whenText(p.fallsFrom, now)}` : "";
  return `${head} · play today for a point${keep}`;
}

/** The Frenship rule, for tips. */
export const FRENSHIP_RULE = "Frenship: a point each day you play and earn XP with this Sendling as yours (one a day); a week without play and it falls 1 a day, never below 0";
