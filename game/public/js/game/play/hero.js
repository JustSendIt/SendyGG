// Hero Hall: Merlina's hall where heroes are called into the Kingdom.
//   The calling altar  heroMint: pick a class and a look, name the hero, pay 0.016 ETH
//   Your roster        hero cards: class art, HP/MP/XP, stats, level-ups, renames,
//                      settling in, today's SEND cap, the lineage scroll, gifts
//   The royal treasury the Kingdom pot every reward is paid from (owner funds it,
//                      owner sets each hero's daily cap)
//   The hall of heroes every hero in the realm, the cast recruiting rivals, and
//                      Merlina handing you one of hers (it settles in for a day)
//
// This file also exports the pieces the Kingdom's other hero buildings share
// (hero art, the active-hero strip, meters, a chain-clock countdown, the time
// machine skip), so the Training Grounds, the Gate, the Lair, the Colosseum
// and the Summoning Circle all show the same heroes the same way.
import { C, NET, chainTime, onTx, pendingTime, parseUnits, fmtAmount, nameOf, timeTravel } from "../../chain.js";
import { CAST, me, walletSend } from "../../game.js";
import { SFX } from "../../sfx.js";
import { P } from "../../state.js";
import { clear, h, modal } from "../../ui.js";
import { bal, eventOf, isOwner, live, refuse, TOKEN } from "../../screens/kit.js";
import { burst, flash, floatText, flyTo, pulse, reveal, shake } from "../../engine/juice.js";
import { reducedMotion, tween } from "../../engine/loop.js";
import { grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { ensureSend } from "../../screens/farms/common.js";
import { CLASSES, HERO_WINDOW, LEVEL_STATS, castCanCall, castDrop, castMint, castSpare, castTx, classOf, freeName, has, heroObj, heroWindow, n, setActive, statusOf, tx, v } from "../../screens/kingdom/common.js";
import { go } from "../../nav.js";

// =====================================================================================
// Shared pieces (imported by the other Kingdom hero buildings)
// =====================================================================================

export const fmt = (w, d = 0) => fmtAmount(w ?? 0n, 18, d);
export const wei = (input, what = "amount") => {
  try {
    return parseUnits(String(input.value || "0").trim(), 18);
  } catch {
    throw refuse(`"${input.value}" is not an ${what}`);
  }
};
const music = import("../../engine/music.js").then((m) => m.Music).catch(() => null);
/** A one-shot music cue (levelup | achievement | victory | defeat | chest | rocket | raid). */
export const sting = (name) => music.then((M) => M?.sting?.(name)).catch(() => {});
export const sleep = (ms) => new Promise((r) => setTimeout(r, reducedMotion() ? Math.min(ms, 60) : ms));
export const castName = (i) => CAST[i]?.name() ?? `#${i}`;
export const isMe = (addr) => String(addr ?? "").toLowerCase() === me().toLowerCase();

// --- the chain clock --------------------------------------------------------------------
// The pending block's time is "now" for every timer. It is re-read after every
// transaction and every time-machine jump, so a countdown flips the moment you skip.
let clock = { t: 0, at: 0 };
let gen = 0;
let reading = null; // one read at a time: the 250 ms ticker must not stack them up while the chain is slow
onTx(() => ((clock.at = 0), gen++));
async function readClock() {
  const g = gen;
  try {
    const t = await pendingTime();
    if (g === gen) clock = { t, at: Date.now() }; // a transaction landed meanwhile: the next look reads again
    return t;
  } finally {
    reading = null;
  }
}
export async function chainClock() {
  if (!clock.at || Date.now() - clock.at > 5000) return (reading ??= readClock());
  return clock.t + (Date.now() - clock.at) / 1000;
}
const clockSync = () => (clock.at ? clock.t + (Date.now() - clock.at) / 1000 : Date.now() / 1000);
export const fmtLeft = (s) => (s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

const cds = new Set();
let cdTicker = 0;
/**
 * A live countdown chip to a chain timestamp (the engine's countdown, on a
 * clock that is re-read after every transaction and time-machine jump).
 * onReady runs once, when it reaches zero while on screen.
 */
export function cdown(until, { prefix = "Ready in", ready = "Ready!", onReady, tip = NET.timeMachine ? "Counted on the chain's clock: the time machine moves it" : "Counted on the chain's clock, which runs on real time", cls = "" } = {}) {
  const el = h(`span.countdown.chip${cls ? "." + cls : ""}`, { "data-tip": tip }, "…");
  el._cd = { until: Number(until), prefix, ready, onReady, fired: Number(until) <= clockSync(), last: null };
  cds.add(el);
  if (!cdTicker) cdTicker = setInterval(tickCd, 250);
  queueMicrotask(tickCd);
  return el;
}
async function tickCd() {
  const now = await chainClock().catch(() => clockSync());
  for (const el of cds) {
    const c = el._cd;
    if (!el.isConnected) {
      if (c.last !== null) cds.delete(el);
      continue;
    }
    const left = Math.ceil(c.until - now);
    if (left === c.last) continue;
    c.last = left;
    if (left <= 0) {
      el.textContent = c.ready;
      el.classList.add("is-ready");
      if (!c.fired) {
        c.fired = true;
        SFX.play("notify");
        pulse(el, 1.25);
        try {
          c.onReady?.(el);
        } catch {}
      }
    } else {
      el.classList.remove("is-ready");
      el.textContent = `${c.prefix} ${fmtLeft(left)}`;
    }
  }
  if (!cds.size) {
    clearInterval(cdTicker);
    cdTicker = 0;
  }
}

/**
 * The time machine: a ghost verb that moves the private chain's clock to
 * `until` (no transaction to the diamond). It is a practice-chain verb
 * (local: true): the testnet runs on real time, so it is hidden there. A wait
 * whose big button it is uses skipOr(), which offers the next useful thing on
 * the testnet instead.
 */
export function skipVerb(until, label = "Skip ahead", o = {}) {
  return verb(
    label,
    "Time machine: moves your private chain's clock forward to this moment (it mines one empty block; nothing is sent to the diamond)",
    async () => {
      // the server moves the clock from the LATEST block's time, so measure from there
      const { time } = await chainTime();
      const s = Math.max(1, Math.ceil(Number(until) - time) + 1);
      await timeTravel(s);
      return { skipped: s };
    },
    { icon: "⏩", kind: o.kind ?? "ghost", big: o.big, step: o.step, sound: "time", done: "Time machine", float: (r) => `+${fmtLeft(r.skipped)}`, floatKind: "info", local: true },
  );
}

/**
 * A wait's big button. On the practice chain: the time machine to `until`. On
 * the testnet, where time is real: `alt`, the next useful thing (an element),
 * with a line saying to come back when the countdown beside it ends. The story
 * step moves onto it, so "Go ▶" never points at a skip that isn't there.
 */
export function skipOr(until, label, o = {}, alt = null) {
  if (NET.timeMachine) return skipVerb(until, label, o);
  return h("div.stack.pl-hero-wait", { "data-step": o.step ? [o.step].flat().join(" ") : null }, alt, h("small.dim", "Robinhood Chain runs on real time: come back when the countdown ends."));
}

/**
 * The next useful thing while `hero` waits on the testnet's clock: another of
 * your heroes that is idle, or a building that needs no hero (`place`).
 */
const WAIT_PLACES = {
  shop: ["shop", "Shop while you wait", "Gear and potions for SEND: they'll be waiting in your bag when your hero is free", "🛒"],
  quest: ["quest", "Quest while you wait", "This cooldown is only for the pit: the quest board takes the same hero right now", "🗺️"],
  monster: ["monster", "Fight while you wait", "The arena's cooldown doesn't stop the pit: monsters pay xp for the same hero right now", "🐉"],
  treasure: ["treasure", "Fuse while you wait", "Fuse treasures while you wait: no hero needed", "⚗️"],
};
export async function whileWaiting(hero, { place = "shop", big = true } = {}) {
  const other = (await myHeroes().catch(() => [])).find((x) => x.id !== n(hero?.id) && n(x.status) === 0);
  if (other) return uiBtn(`Play ${other.name} meanwhile`, `${other.name} is idle: make it your active hero and keep playing while ${hero?.name ?? "this one"} waits`, () => pickHero(other.id), { icon: "🦸", big });
  const [loc, label, tip, icon] = WAIT_PLACES[place] ?? WAIT_PLACES.shop;
  const b = goBtn(loc, label, tip, { icon, big });
  delete b.dataset.first; // (something to do while you wait, not something you need first: the countdown leads the card)
  return b;
}

/** On the testnet: opens the wallet sheet, whose faucet drips stand-in $SEND once a day (no transaction until you press Get there). */
export const faucetBtn = (o = {}) =>
  uiBtn(o.label ?? "Get test $SEND from the faucet", "Opens your wallet sheet (🌐 in the top bar): SendFaucet.drip sends stand-in $SEND to your wallet once a day", () => import("../../engine/hud.js").then((m) => m.openSheet("wallet")), { icon: "🚰", kind: "gold", ...o });
/**
 * Whether the player's vault and wallet together hold less $SEND than `need`,
 * so a deposit can't cover it (the stand-in keeps the real token's 1% fee).
 */
export async function sendShort(need) {
  const [vault, wallet] = await Promise.all([bal(TOKEN.SEND), walletSend(me()).catch(() => 0n)]);
  return vault + (wallet * 99n) / 100n < BigInt(need);
}

// --- controls that send nothing ----------------------------------------------------------------
/** A button that only changes what is shown (no transaction, so no toast): pick a monster, switch arena. */
export function uiBtn(label, tip, onclick, { icon = null, kind = "gold", big = false, step = null } = {}) {
  return h(
    `button.btn.verb.btn-${kind}${big ? ".verb-big" : ""}`,
    { type: "button", "data-tip": tip, "data-step": step ? [step].flat().join(" ") : null, onclick: (e) => (SFX.play("select"), onclick(e)) },
    icon ? h("span.verb-icon", { "aria-hidden": "true" }, icon) : null,
    h("span.verb-label", label),
  );
}
/** A button that walks to another building: the next useful thing when this one can't succeed right now. */
export const goBtn = (loc, label, tip, o = {}) => {
  const b = uiBtn(label, tip, () => (go(`loc/${loc}`)), { icon: "➡️", ...o });
  b.dataset.first = loc; // (as the page's main action, it is what to do first: engine/front.js)
  return b;
};

/** The owner's tools of a building, folded into one "👑 Owner's desk" at the bottom of the page (shown to everyone). */
export function ownerDesk(...stations) {
  const owner = isOwner();
  return h(
    "details.pl-hero-desk",
    h("summary", { "data-tip": owner ? "Settings only the diamond's owner can change: you are the owner" : "Settings only the diamond's owner can change. Try one and watch the contract refuse." }, h("span", "👑 Owner's desk"), h("small", owner ? "you hold the keys" : "owner only")),
    grid(...stations),
  );
}

/** The pot right now: { pot, empty } (heroPot). */
export async function potNow() {
  const p = await v("HeroViewFacet", "heroPot");
  return { pot: p.balance, empty: p.balance === 0n };
}
/** "Fill the pot" for an empty pot: the owner's verb lives in Hero Hall's treasury. */
export const potBtn = (o = {}) => goBtn("hero", isOwner() ? "Fill the pot at Hero Hall" : "See the pot at Hero Hall", "The Kingdom pot is empty, so rewards pay 0 SEND until the owner funds it (heroFundPot, in Hero Hall's treasury)", { icon: "🏺", kind: "ghost", ...o });

/**
 * The next useful thing for a hero that is busy: wake it when its session is
 * over (trainEndHealth / trainEndMana), or walk to where it is.
 */
export async function unblock(hero, { step = null, big = true, onDone } = {}) {
  const s = n(hero.status);
  const now = await chainClock();
  if (s === 1 || s === 3) {
    const p = await v("TrainFacet", "trainPreview", [BigInt(hero.id)]);
    const at = n(s === 1 ? p.healthReadyAt : p.manaReadyAt);
    if (at <= now)
      return verb(s === 1 ? `Wake ${hero.name} up` : `End ${hero.name}'s meditation`, `${s === 1 ? "trainEndHealth" : "trainEndMana"}: ${hero.name}'s session at the Training Grounds is over; ending it frees the hero${s === 1 ? " and adds the health" : " and adds the mana"}`, () => (s === 1 ? tx("TrainFacet", "trainEndHealth", [BigInt(hero.id)]) : tx("TrainFacet", "trainEndMana", [BigInt(hero.id)])), {
        icon: s === 1 ? "☀️" : "🌅", big, kind: "gold", step, fn: s === 1 ? "TrainFacet.trainEndHealth" : "TrainFacet.trainEndMana", xp: 25, quest: "train", sound: "powerup", fx: s === 1 ? "hearts" : "magic", done: `${hero.name} is back from training`, after: onDone,
      });
    return h("div.row", goBtn("train", `${hero.name} is ${s === 1 ? "resting" : "meditating"}: go to the Training Grounds`, `${hero.name} is busy at the Training Grounds until the session ends; then end it there`, { big, step }), cdown(at, { prefix: "free in", ready: "✅ free: end the session" }));
  }
  if (s === 2 || s === 5) return goBtn("quest", `${hero.name} is out on a quest: go to the Gate`, "Bring the hero home at the Adventurers' Gate when the road's timer is done", { big, step });
  if (s === 4) return goBtn("arena", `${hero.name} is in the arena: go to the Colosseum`, "Settle or leave the arena at the Colosseum", { big, step });
  if (s === 99) return goBtn("market", `${hero.name} is listed for sale: go to the Marketplace`, "Take its listing down from your Send Marketplace profile to use it again", { big, step });
  return null;
}

// --- hero art ---------------------------------------------------------------------------
/** Each class's colours: tunic, dark, cape, trim, metal. Paladin (3) only comes from a Scroll drop. */
export const CLASS_LOOK = [
  { body: "#c4473a", dark: "#6f241c", cape: "#8f1d1d", trim: "#ffd27a", metal: "#c9d2e3", glow: "#ff7a5c" },
  { body: "#5a3d8c", dark: "#2b1f45", cape: "#3a2763", trim: "#c9a6ff", metal: "#e2e6ee", glow: "#b98cff" },
  { body: "#2f6fd0", dark: "#173d7a", cape: "#1f4f9a", trim: "#9fe0ff", metal: "#9fe0ff", glow: "#45e5ff" },
  { body: "#f2f6ec", dark: "#9a7426", cape: "#2a5fb0", trim: "#ffb340", metal: "#ffd27a", glow: "#ffb340" },
];
const SKIN = ["#f6d3b3", "#e8b98f", "#c98c5e", "#8d5a3b"];
const HAIR = ["#3b2416", "#7a4a1e", "#d9a441", "#1d1d1d", "#b5482a"];

/** A hero drawn as SVG (a string, so reveal() can show it too): class, look (male/female) and a per-hero skin and hair. */
export function heroSvg({ heroClass = 0, male = true, id = 1 } = {}) {
  const k = Math.min(3, Math.max(0, n(heroClass)));
  const c = CLASS_LOOK[k];
  const skin = SKIN[n(id) % SKIN.length];
  const hair = HAIR[(n(id) * 7) % HAIR.length];
  const p = [];
  p.push(`<ellipse cx="50" cy="113" rx="25" ry="4.5" fill="#000" opacity=".38"/>`);
  p.push(`<path d="M35 52 Q50 46 65 52 L74 104 Q50 111 26 104 Z" fill="${c.cape}"/>`);
  if (!male) p.push(`<path d="M35 34 Q32 62 40 68 L60 68 Q68 62 65 34 Z" fill="${hair}"/>`);
  p.push(`<rect x="40" y="84" width="8.5" height="20" rx="3" fill="${c.dark}"/><rect x="51.5" y="84" width="8.5" height="20" rx="3" fill="${c.dark}"/>`);
  p.push(`<rect x="37.5" y="100" width="12.5" height="8" rx="3.5" fill="#3a2a1a"/><rect x="50" y="100" width="12.5" height="8" rx="3.5" fill="#3a2a1a"/>`);
  p.push(`<path d="M36 55 Q50 48 64 55 L66 88 Q50 94 34 88 Z" fill="${c.body}"/>`);
  if (k === 0) p.push(`<path d="M40 58 Q50 54 60 58 L60 72 Q50 76 40 72 Z" fill="${c.metal}" opacity=".9"/>`);
  if (k === 1) p.push(`<path d="M39 55 Q50 60 61 55 L63 61 Q50 65 37 61 Z" fill="${c.trim}" opacity=".9"/><path d="M58 60 L66 74" stroke="${c.trim}" stroke-width="3" stroke-linecap="round"/>`);
  if (k === 2) p.push(`<path d="M50 52 L50 90" stroke="${c.trim}" stroke-width="2"/><circle cx="50" cy="64" r="2.4" fill="${c.trim}"/>`);
  if (k === 3) p.push(`<path d="M50 57 L50 75 M43 64 L57 64" stroke="${c.trim}" stroke-width="3.2" stroke-linecap="round"/>`);
  p.push(`<rect x="35" y="78" width="30" height="5" rx="2" fill="${c.dark}"/><rect x="47.5" y="77.3" width="5" height="6.4" rx="1.2" fill="${c.trim}"/>`);
  // weapons (behind the hands)
  if (k === 0) p.push(`<path d="M73 77 L82 36" stroke="#e8eef8" stroke-width="4.2" stroke-linecap="round"/><path d="M82 36 L83.5 30" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/><path d="M66 76 L79 80" stroke="${c.trim}" stroke-width="3.2" stroke-linecap="round"/>`);
  if (k === 1) p.push(`<path d="M29 80 L20 66" stroke="#e8eef8" stroke-width="3.2" stroke-linecap="round"/><path d="M71 80 L80 66" stroke="#e8eef8" stroke-width="3.2" stroke-linecap="round"/>`);
  if (k === 2) p.push(`<path d="M74 106 L74 34" stroke="#7a4a1e" stroke-width="3.6" stroke-linecap="round"/><circle cx="74" cy="29" r="11" fill="${c.trim}" opacity=".22"/><circle cx="74" cy="29" r="6" fill="${c.trim}"/><circle cx="72" cy="27" r="2" fill="#fff"/>`);
  if (k === 3) p.push(`<path d="M74 86 L74 46" stroke="#7a4a1e" stroke-width="3.6" stroke-linecap="round"/><rect x="64" y="36" width="20" height="11" rx="2.5" fill="${c.metal}" stroke="${c.dark}" stroke-width="1.5"/>`);
  // arms and hands
  p.push(`<path d="M37.5 57 L29 79" stroke="${c.body}" stroke-width="8" stroke-linecap="round"/><path d="M62.5 57 L71 79" stroke="${c.body}" stroke-width="8" stroke-linecap="round"/>`);
  p.push(`<circle cx="29" cy="80" r="4.2" fill="${skin}"/><circle cx="71" cy="80" r="4.2" fill="${skin}"/>`);
  // shields (in front)
  if (k === 0) p.push(`<circle cx="26" cy="75" r="11.5" fill="${c.metal}" stroke="${c.dark}" stroke-width="2.2"/><circle cx="26" cy="75" r="4.2" fill="${c.trim}"/>`);
  if (k === 3) p.push(`<path d="M17 66 L35 66 L35 79 Q26 92 17 79 Z" fill="${c.cape}" stroke="${c.trim}" stroke-width="2.2"/><path d="M26 69 L26 85 M21 74 L31 74" stroke="${c.trim}" stroke-width="2.2"/>`);
  // head
  p.push(`<rect x="46" y="47" width="8" height="8" fill="${skin}"/><circle cx="50" cy="39" r="13" fill="${skin}"/>`);
  p.push(`<circle cx="45.5" cy="40" r="1.7" fill="#1a1410"/><circle cx="54.5" cy="40" r="1.7" fill="#1a1410"/>`);
  if (k !== 1) p.push(`<path d="M46.5 45.5 Q50 48.2 53.5 45.5" stroke="#5a2a1a" stroke-width="1.4" fill="none" stroke-linecap="round"/>`);
  if (k === 2 && male) p.push(`<path d="M40 44 Q50 64 60 44 Q50 50 40 44 Z" fill="#ececec"/>`);
  // hair and headgear
  if (k === 0) {
    p.push(`<path d="M36 39 Q36 22 50 22 Q64 22 64 39 L60 39 Q60 30 50 30 Q40 30 40 39 Z" fill="${c.metal}" stroke="${c.dark}" stroke-width="1"/><rect x="48.6" y="29" width="2.8" height="13" rx="1" fill="${c.metal}"/>`);
    p.push(`<path d="M50 22 Q55 8 68 12 Q59 15 55 24 Z" fill="${c.cape}"/>`);
  } else if (k === 1) {
    p.push(`<path d="M32 47 Q30 18 50 17 Q70 18 68 47 Q65 53 60 55 L60 40 Q60 30 50 30 Q40 30 40 40 L40 55 Q35 53 32 47 Z" fill="${c.body}"/>`);
    p.push(`<path d="M39.5 43 Q50 47 60.5 43 L60.5 49.5 Q50 53.5 39.5 49.5 Z" fill="${c.dark}"/>`);
  } else if (k === 2) {
    p.push(`<path d="M37.5 31 Q38 26 44 25 L56 25 Q62 26 62.5 31 Z" fill="${hair}"/>`);
    p.push(`<path d="M35 31 L57 1 L66 31 Z" fill="${c.body}"/><ellipse cx="50" cy="31" rx="20" ry="4.6" fill="${c.dark}"/><path d="M53 15 l1.4 3 3 .4 -2.2 2.1 .6 3 -2.8 -1.5 -2.8 1.5 .6 -3 -2.2 -2.1 3 -.4 z" fill="${c.trim}"/>`);
  } else {
    p.push(`<ellipse cx="50" cy="17" rx="12" ry="3.2" fill="none" stroke="${c.trim}" stroke-width="2.2"/>`);
    p.push(`<path d="M36 39 Q36 23 50 23 Q64 23 64 39 L60 38 Q60 31 50 31 Q40 31 40 38 Z" fill="${c.trim}" stroke="${c.dark}" stroke-width="1"/><path d="M36 33 L25 24 L29 36 Z" fill="#ffffff"/><path d="M64 33 L75 24 L71 36 Z" fill="#ffffff"/>`);
  }
  if (!male && k !== 1) p.push(`<path d="M36.5 36 Q35 52 38 56 L41 52 Q39 44 40 37 Z" fill="${hair}"/><path d="M63.5 36 Q65 52 62 56 L59 52 Q61 44 60 37 Z" fill="${hair}"/>`);
  return `<svg viewBox="0 0 100 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${p.join("")}</svg>`;
}

/** The hero as an element: art on a class-coloured glow. pose: "" | "rest" | "meditate" | "walk" | "ko" | "win". */
export function heroArt(hero, { size = 96, pose = "", label = true } = {}) {
  const k = Math.min(3, n(hero?.heroClass));
  return h(
    `div.pl-hero-art${pose ? ".pose-" + pose : ""}`,
    { style: `--sz:${size}px;--cls:${CLASS_LOOK[k].glow}`, role: label ? "img" : null, "aria-label": label ? `${hero?.name ?? "A hero"}, ${CLASSES[k].name}` : null },
    h("div.pl-hero-fig", { html: heroSvg(hero ?? {}) }),
  );
}

/** HP, MP and XP as the engine's meters. */
export function heroMeters(x, { xpNeed = n(x.level) * 10 } = {}) {
  return [
    meter({ label: "Health", icon: "❤️", kind: "hp", value: x.currentHealth, max: x.health, text: `${x.currentHealth} / ${x.health}`, tip: "Current health out of max health. Quests, monsters and arena fights cost health; rest at the Training Grounds to heal." }),
    meter({ label: "Mana", icon: "🔮", kind: "mp", value: x.mana, max: x.maxMana, text: `${x.mana} / ${x.maxMana}`, tip: "Mana out of max mana. Magic monsters spend it; meditate at the Training Grounds to restore it." }),
    meter({ label: "XP", icon: "⭐", kind: "xp", value: Math.min(x.xp, xpNeed), max: xpNeed, text: `${x.xp} / ${xpNeed}`, tip: `xp toward the next level: level ${x.level} costs ${xpNeed} xp (heroXpToLevel)` }),
  ];
}
export const statusTag = (x) => {
  const s = statusOf(x.status);
  return h(`span.chip${s.cls ? "." + s.cls : ""}`, { "data-tip": `${s.t}: what ${x.name} is doing right now (the hero's status on chain)` }, `${s.e} ${s.t}`);
};

/** The player's heroes, read straight from the hero module (heroIdsOf + heroGetMany). */
export async function myHeroes(addr = me()) {
  if (!has("hero")) return [];
  const ids = [...(await v("HeroViewFacet", "heroIdsOf", [addr]))];
  if (!ids.length) return [];
  const rs = await v("HeroViewFacet", "heroGetMany", [ids]);
  return ids.map((id, i) => heroObj(id, rs[i]));
}
const pickKey = (addr) => `kingdom.hero.${String(addr).toLowerCase()}`;
/** { heroes, hero }: the active hero is shared by every Kingdom building (the Workbench's pick). */
export async function activeHero() {
  const heroes = await myHeroes();
  let want = 0;
  try {
    want = Number(localStorage.getItem(pickKey(me())) || 0);
  } catch {}
  return { heroes, hero: heroes.find((x) => x.id === want) ?? heroes[0] ?? null };
}
/**
 * Makes `id` the active hero. Until the building has redrawn for the new hero,
 * its controls are dimmed and inert, so a press can't act on the old one.
 */
export function pickHero(id) {
  const body = document.querySelector(".scene-body");
  body?.classList.add("pl-hero-switching");
  clearTimeout(pickHero.t);
  pickHero.t = setTimeout(() => body?.classList.remove("pl-hero-switching"), 4000);
  pickHero.want = n(id);
  setActive(id);
}
/** Refuses when the active hero changed after this control was drawn (the building is still catching up). */
export async function guard(hero) {
  const { hero: now } = await activeHero();
  if (hero && now && now.id !== n(hero.id)) throw refuse(`Your active hero is ${now.name} now and this place is still catching up: press again in a moment`);
}
/** Marks a region stale (dimmed, inert) until it redraws. */
export const stale = (el) => el?.classList.add("pl-hero-stale");
export const fresh = (el) => el?.classList.remove("pl-hero-stale");

/** The "who's going" strip at the top of a hero building: the active hero, its meters, and a switch. */
export function heroStrip({ what = "this", extra } = {}) {
  return live(async () => {
    const { heroes, hero } = await activeHero();
    if (!hero) {
      const cfg = has("hero") ? await v("HeroViewFacet", "heroConfig") : null;
      return h(
        "div.pl-hero-strip.is-empty",
        h("div.pl-hero-ghost", { "aria-hidden": "true" }, "🦸"),
        h("div.stack", h("b.display", "You need a hero first"), h("p.dim", `Heroes do everything in ${what}. Merlina calls one into the Kingdom at Hero Hall${cfg ? ` for ${fmtAmount(cfg.mintPrice, 18, 3)} ETH` : ""}.`)),
        goBtn("hero", "Go to Hero Hall", "Walks to Hero Hall, where you mint your first hero (heroMint)", { icon: "🦸", step: "k-hero", big: true }),
      );
    }
    const cls = classOf(hero);
    const more = extra ? await extra(hero) : null;
    if (!pickHero.want || pickHero.want === hero.id) {
      pickHero.want = 0;
      setTimeout(() => document.querySelector(".scene-body")?.classList.remove("pl-hero-switching"), 600);
    }
    return h(
      `div.pl-hero-strip`,
      { style: `--cls:${CLASS_LOOK[Math.min(3, n(hero.heroClass))].glow}` },
      heroArt(hero, { size: 92, pose: poseOf(hero) }),
      h(
        "div.pl-hero-strip-main",
        h("div.row", h("b.pl-hero-name.display", hero.name), h("span.chip.gold", { "data-tip": "The hero's level" }, `Lv ${hero.level}`), statusTag(hero), h("span.dim", `${cls.emoji} ${cls.name} #${hero.id}`)),
        h("div.pl-hero-meters", heroMeters(hero)),
        more,
      ),
      heroes.length > 1
        ? h(
            "div.pl-hero-pick",
            { role: "group", "aria-label": "Active hero" },
            h("span.kicker", "Who goes"),
            heroes.map((x) =>
              h(
                "button.pl-hero-pickbtn",
                { type: "button", "aria-pressed": String(x.id === hero.id), "data-tip": `Makes ${x.name} your active hero in every Kingdom building (${statusOf(x.status).t.toLowerCase()})`, onclick: () => (SFX.play("select"), pickHero(x.id)) },
                heroArt(x, { size: 34, label: false }),
                h("span", x.name),
              ),
            ),
          )
        : null,
    );
  }, "div.stack.pl-hero-stripwrap");
}
/**
 * A hero building's page: the strip and the stations in one grid (so on a
 * phone the glowing main station can come first), then the owner's desk.
 */
export function layout(strip, stations, desk = null) {
  const g = grid(...[strip, ...stations].filter(Boolean));
  g.classList.add("pl-hero-grid");
  return [g, desk].filter(Boolean); // spread into append(): a null would be drawn as the text "null"
}
export const poseOf = (x) => ({ 1: "rest", 3: "meditate", 2: "walk", 5: "walk", 4: "guard" })[n(x?.status)] ?? "";

/** A cast member's idle hero, minting one for them (from their own wallet) first if they have none. */
export async function castHero(i, { idle = true } = {}) {
  let list = await myHeroes(C.accounts[i]);
  if (!list.length) {
    await castMint(i);
    list = await myHeroes(C.accounts[i]);
  }
  const pick = idle ? list.find((x) => n(x.status) === 0) : list[0];
  if (!pick) throw refuse(`${castName(i)} has no idle hero right now`);
  return pick;
}

/** The Kingdom pot as a chip (every reward is paid from it, never more than it holds). */
export async function potChip() {
  const pot = await v("HeroViewFacet", "heroPot");
  return h(`span.chip.${pot.balance > 0n ? "green" : "red"}`, { "data-tip": "The Kingdom's reward pot (heroPot): quests, monsters and the arena's daily reward pay SEND out of it, never more than it holds" }, `🏺 Pot ${fmt(pot.balance)} SEND`);
}
/** Today's SEND cap for a hero, or its settling-in countdown (heroDailyCapLeft, heroSettledAt). */
export async function capChip(x) {
  const [[left, resetsAt], cap, settledAt] = await Promise.all([v("HeroViewFacet", "heroDailyCapLeft", [BigInt(x.id)]), v("HeroViewFacet", "heroDailyCap"), v("HeroViewFacet", "heroSettledAt", [BigInt(x.id)])]);
  const now = await chainClock();
  if (n(settledAt) > now)
    return h(
      "span.row.pl-hero-cap",
      h("span.chip.gold", { "data-tip": `${x.name} changed hands less than a day ago, so it earns no pot SEND until it has settled in (heroSettledAt). That stops a hero being bought, cashed in and sold straight back.` }, "🧳 Settling in"),
      cdown(settledAt, { prefix: "earns in", ready: "✅ settled", tip: "When the hero may earn pot SEND again (heroSettledAt)" }),
    );
  if (cap === 0n) return h("span.chip.red", { "data-tip": "The owner set the daily cap to 0: quests and monsters pay no SEND" }, "💰 SEND rewards are off");
  return h(
    "span.row.pl-hero-cap",
    h(`span.chip.${left > 0n ? "green" : "red"}`, { "data-tip": `Gold quests and monsters pay ${x.name} at most ${fmt(cap)} SEND a UTC day; ${fmt(left)} is left today (heroDailyCapLeft). A reward above what is left shrinks to it.` }, `💰 ${fmt(left)} SEND left today`),
    left < cap ? cdown(resetsAt, { prefix: "resets in", ready: "reset", tip: "When the daily cap resets (00:00 UTC on chain)" }) : null,
  );
}

// --- the battle stage (the Monster Lair and the Colosseum) -----------------------------------
/**
 * Two fighters facing each other, each with a health bar, and the moves a fight
 * plays: lunge, hit (floating damage, shake, sparks), drain, knock-out, a banner
 * and a rolling die. Every number it shows is handed in by the caller, from the
 * chain's events and reads.
 */
export function battleStage({ cls = "" } = {}) {
  const el = h(`div.pl-hero-battle${cls ? "." + cls : ""}`);
  const side = (key) => {
    const bar = h("i");
    const txt = h("b");
    const name = h("span.pl-hero-battle-name");
    const fig = h("div.pl-hero-battle-fig");
    const wrap = h(`div.pl-hero-battle-side.side-${key}`, h("div.pl-hero-battle-hp", h("div.pl-hero-battle-hptop", name, txt), h("div.pl-hero-battle-track", bar)), fig);
    return { wrap, bar, txt, name, fig, hp: 0, max: 1 };
  };
  const S = { left: side("left"), right: side("right") };
  const vs = h("div.pl-hero-battle-vs", { "aria-hidden": "true" }, "VS");
  const banner = h("div.pl-hero-battle-banner", { role: "status", "aria-live": "polite" });
  const dice = h("div.pl-hero-battle-dice", { "aria-hidden": "true" }, "🎲");
  el.append(S.left.wrap, vs, S.right.wrap, dice, banner);
  const setHp = (s, hp, max) => {
    if (!max) {
      // nobody there: no bar to show
      s.hp = 0;
      s.max = 0;
      s.bar.style.width = "0";
      s.txt.textContent = "";
      return;
    }
    s.hp = hp;
    s.max = Math.max(1, max);
    s.bar.style.width = `${Math.max(0, Math.min(100, (100 * hp) / s.max))}%`;
    s.bar.classList.toggle("low", hp / s.max < 0.34);
    s.txt.textContent = `${Math.max(0, Math.round(hp))} / ${s.max}`;
  };
  el.busy = false;
  el.set = (key, { art, name, hp, max }) => {
    const s = S[key];
    clear(s.fig, art);
    s.name.textContent = name;
    setHp(s, hp, max);
    s.wrap.classList.remove("is-ko", "is-win");
  };
  el.clearBanner = () => {
    banner.className = "pl-hero-battle-banner";
    banner.textContent = "";
    dice.classList.remove("rolling");
  };
  el.lunge = async (key) => {
    const s = S[key];
    SFX.play("sword");
    if (!reducedMotion()) s.fig.animate([{ transform: "translateX(0)" }, { transform: `translateX(${key === "left" ? 46 : -46}%) scale(1.08)` }, { transform: "translateX(0)" }], { duration: 420, easing: "cubic-bezier(.3,1.4,.5,1)" });
    await sleep(210);
  };
  el.hit = (key, text, { kind = "loss", crit = false } = {}) => {
    const s = S[key];
    SFX.play(crit ? "crit" : "hit");
    shake(s.fig, crit ? 14 : 9, 320);
    shake(el, crit ? 6 : 3, 260);
    burst(s.fig, { kind: kind === "heal" ? "hearts" : "sparks", count: crit ? 26 : 14 });
    floatText(s.fig, text, { kind: crit ? "crit" : kind, big: true });
    if (!reducedMotion()) s.fig.animate([{ filter: "brightness(2.4) saturate(0)" }, { filter: "none" }], { duration: 260 });
  };
  el.drain = (key, to) => {
    const s = S[key];
    return tween(s.hp, to, 650, (val) => setHp(s, val, s.max));
  };
  el.ko = (key) => {
    S[key].wrap.classList.add("is-ko");
    burst(S[key].fig, { kind: "smoke", count: 22 });
    SFX.play("ko");
  };
  el.win = (key) => S[key].wrap.classList.add("is-win");
  el.banner = (text, kind = "win") => {
    banner.textContent = text;
    banner.className = `pl-hero-battle-banner show ${kind}`;
  };
  el.roll = async (ms = 900) => {
    dice.classList.add("rolling");
    SFX.play("tap");
    await sleep(ms);
    dice.classList.remove("rolling");
  };
  el.at = (key) => S[key].fig;
  return el;
}

// =====================================================================================
// Hero Hall
// =====================================================================================

const STAT_ICON = ["💪", "❤️", "🏃", "✨", "🛡️", "🔮", "🍀"];
const DEFAULT_STAT = [0, 2, 3, 1];
const NAMES = ["Aria", "Brann", "Kael", "Lyra", "Thorn", "Vex", "Zara", "Orin", "Nova", "Rook", "Ember", "Sable", "Wren", "Dax", "Ivy", "Juno"];
const START = [
  { str: 11, hp: 12, mag: 10, agi: 10, def: 11 },
  { str: 11, hp: 11, mag: 10, agi: 12, def: 10 },
  { str: 10, hp: 10, mag: 12, agi: 10, def: 10 },
];

export default {
  hostWho: 6,
  async host() {
    const heroes = await myHeroes().catch(() => []);
    if (!heroes.length) return "So you want a hero? Pick a class, give them a name, and I'll call them into the Kingdom. The ETH goes to the treasury.";
    const up = heroes.find((x) => x.xp >= x.level * 10);
    if (up) return `${up.name} has the xp for a new level. Come, choose what grows.`;
    return `${heroes.length} hero${heroes.length === 1 ? "" : "es"} answer${heroes.length === 1 ? "s" : ""} to you. Train them, send them out, and bring them back stronger.`;
  },
  intro: [
    { who: 6, text: "Merlina, keeper of Hero Hall. Every hero in the Kingdom was called through this altar." },
    { who: 6, text: "A warrior is tough, an assassin is quick, a mage hits with magic. Whichever you choose, it lives in the diamond's ledger as yours." },
    { act: "point", text: "Level-ups spend xp and refill health. And the pot over there pays every quest, every bounty, every daily purse. The owner keeps it full." },
  ],

  async ready() {
    if (!has("hero")) return null;
    const heroes = await myHeroes();
    // only what can be done right now: a level-up the xp pays for
    const up = heroes.filter((x) => x.xp >= x.level * 10);
    return up.length ? { count: up.length, text: `${up[0].name} can level up at Hero Hall` } : null;
  },

  async play(root, ctx) {
    useCss("css/play/hero.css");
    const [heroes, { empty }] = await Promise.all([myHeroes().catch(() => []), potNow().catch(() => ({ empty: false }))]);
    // the one glowing station: the altar with no hero, the treasury while the pot is dry, else the roster
    const main = !heroes.length ? "altar" : empty && isOwner() ? "pot" : "roster";
    const altar = altarStation(ctx, main === "altar", !heroes.length);
    const roster = rosterStation(ctx, main === "roster");
    const pot = treasuryStation(ctx, main === "pot");
    const order = main === "altar" ? [altar, roster, pot] : main === "pot" ? [pot, roster, altar] : [roster, pot, altar];
    root.append(...layout(null, [...order, hallStation(ctx)], ownerDesk(capStation())));
  },
};

// --- the calling altar: heroMint ------------------------------------------------------------
function altarStation(ctx, glow, first) {
  let cls = 0;
  let male = true;
  const nameIn = h("input.pl-hero-namein", { maxlength: 10, placeholder: "Name your hero", "aria-label": "Hero name", "data-tip": "3 to 10 characters, unique across every hero in Sendy Universe (heroNameAvailable checks it)" });
  const avail = h("span.chip", "type a name");
  const forSel = h(
    "select",
    { "aria-label": "Mint for", "data-tip": "Who receives the hero: you, or a gift to one of the characters (heroMint's `to`)" },
    CAST.map((c, i) => h("option", { value: String(i), selected: i === (ctx.P.player ?? 0) }, i === (ctx.P.player ?? 0) ? `${c.emoji} Me` : `${c.emoji} ${c.name()} (a gift)`)),
  );
  const preview = h("div.pl-hero-altar-art");
  const blurb = h("p.pl-hero-blurb");
  const drawPreview = () => {
    clear(preview, heroArt({ heroClass: cls, male, id: 7, name: nameIn.value || CLASSES[cls].name }, { size: 150, pose: "win" }));
    const s = START[cls];
    clear(blurb, h("b", `${CLASSES[cls].emoji} ${CLASSES[cls].name}: `), CLASSES[cls].blurb, ". ", h("span.dim", `Starts with 💪 ${s.str} · ❤️ ${s.hp} · ✨ ${s.mag} · 🏃 ${s.agi} · 🛡️ ${s.def}.`));
  };
  const classRow = h("div.pl-hero-classes", { role: "radiogroup", "aria-label": "Class" });
  const drawClasses = () =>
    clear(
      classRow,
      [0, 1, 2].map((i) =>
        h(
          "button.pl-hero-class",
          { type: "button", role: "radio", "aria-checked": String(i === cls), "data-tip": `${CLASSES[i].name}: ${CLASSES[i].blurb}`, style: `--cls:${CLASS_LOOK[i].glow}`, onclick: () => ((cls = i), SFX.play("select"), drawClasses(), drawPreview()) },
          heroArt({ heroClass: i, male, id: 3 + i }, { size: 64, label: false }),
          h("b", CLASSES[i].name),
        ),
      ),
    );
  const lookRow = h("div.row", { role: "radiogroup", "aria-label": "Look" });
  const drawLook = () =>
    clear(
      lookRow,
      [
        [true, "♂ Male"],
        [false, "♀ Female"],
      ].map(([m, label]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(male === m), "aria-pressed": String(male === m), "data-tip": "Picks the hero's picture (heroMint's `male`)", onclick: () => ((male = m), SFX.play("select"), drawLook(), drawClasses(), drawPreview()) }, label)),
    );
  let tmr = 0;
  const check = () => {
    clearTimeout(tmr);
    tmr = setTimeout(async () => {
      const nm = nameIn.value.trim();
      drawPreview();
      if (!nm) return clear(avail, "type a name"), (avail.className = "chip");
      const len = new TextEncoder().encode(nm).length;
      if (len < 3 || len > 10) return (avail.className = "chip red"), clear(avail, `${len} characters: 3 to 10 please`);
      if (/["\\\x00-\x1f\x7f]/.test(nm)) return (avail.className = "chip red"), clear(avail, "no quotes or backslashes");
      const ok = await v("HeroViewFacet", "heroNameAvailable", [nm]).catch(() => null);
      avail.className = `chip ${ok ? "green" : "red"}`;
      clear(avail, ok ? "✓ the name is free" : "✗ taken");
    }, 250);
  };
  nameIn.addEventListener("input", check);
  const suggest = h(
    "button.chip.btnlike",
    { type: "button", "data-tip": "Suggests a free name (checked with heroNameAvailable)", onclick: async () => {
      const base = NAMES[(Math.random() * NAMES.length) | 0];
      nameIn.value = await freeName(base).catch(() => base);
      SFX.play("tap");
      check();
    } },
    "🎲 Suggest",
  );
  drawClasses();
  drawLook();
  drawPreview();
  // a free name is ready to go, so the first press calls a hero (the player may type their own)
  const prefill = async () => {
    const base = NAMES[(Math.random() * NAMES.length) | 0];
    const nm = await freeName(base).catch(() => "");
    if (nm && !nameIn.value) {
      nameIn.value = nm;
      check();
    }
  };
  prefill();

  const facts = live(async () => {
    const [cfg, count, eth] = await Promise.all([v("HeroViewFacet", "heroConfig"), v("HeroViewFacet", "heroCount"), bal(TOKEN.ETH)]);
    return h(
      "div.pl-hero-facts",
      stat({ label: "Price", value: fmtAmount(cfg.mintPrice, 18, 3), unit: "ETH", icon: "Ξ", kind: "ice", tip: `heroConfig: paid to the diamond's treasury. ${eth >= cfg.mintPrice ? "Paid from your ETH in the vault." : "Sent with the call (your vault holds less)."}` }),
      stat({ label: "Called so far", value: `${n(count)} / ${n(cfg.mintCap).toLocaleString("en-US")}`, icon: "🦸", tip: "heroCount: heroes in Sendy Universe; the paid mint closes at its cap" }),
      stat({ label: "A level costs", value: `level × ${cfg.xpPerLevel}`, unit: "xp", icon: "⭐", kind: "xp", tip: "heroConfig.xpPerLevel" }),
    );
  });
  const mintBtn = verb(
    "Make my hero",
    "heroMint(name, male, class, to): mints a level-1 hero into the ledger. 0.016 ETH goes to the treasury, from your vault ETH or sent with the call.",
    async () => {
      const nm = nameIn.value.trim();
      if (!nm) throw refuse("Give your hero a name first (3 to 10 characters), or press 🎲 Suggest");
      const to = C.accounts[Number(forSel.value)];
      const [cfg, eth] = await Promise.all([v("HeroViewFacet", "heroConfig"), bal(TOKEN.ETH)]);
      const r = await tx("HeroFacet", "heroMint", [nm, male, BigInt(cls), to], { value: eth >= cfg.mintPrice ? 0n : cfg.mintPrice });
      const e = eventOf(r, "HeroMinted");
      const id = n(e?.heroId);
      const mine = isMe(e?.owner ?? to);
      flash("rgba(185,140,255,.4)", 420);
      burst(preview, { kind: "magic", count: 50 });
      await reveal({ title: nm, subtitle: `${CLASSES[cls].name} · level 1 · #${id}`, icon: heroSvg({ heroClass: cls, male, id }), rarity: "rare", note: mine ? "Answers to you now" : `A gift for ${nameOf(to)}` });
      if (mine && id) pickHero(id);
      nameIn.value = "";
      check();
      prefill();
      return r;
    },
    { icon: "🪄", big: first, kind: first ? "gold" : "ghost", fn: "HeroFacet.heroMint", step: "k-hero", xp: 50, sound: "launch", done: "A new hero answers the call" },
  );
  return station({
    icon: "🪄",
    title: "The calling altar",
    desc: "Pick a class and a look, name your hero, and Merlina calls them into the Kingdom: a level-1 hero in the diamond's ledger, paid in ETH like Omni-Kingdoms' heroes were.",
    wide: true,
    glow,
    children: [
      h("div.pl-hero-altar", preview, h("div.stack", classRow, lookRow, h("div.row.pl-hero-namerow", nameIn, suggest, avail), blurb, h("label.field", "Mint for", forSel))),
      facts,
    ],
    actions: [mintBtn],
  });
}

// --- the roster -------------------------------------------------------------------------------
function rosterStation(ctx, glow) {
  const body = live(async () => {
    const { heroes, hero } = await activeHero();
    if (!heroes.length) return h("div.pl-hero-none", say(6, "No heroes yet. Call your first one at the altar: quests, monsters and the Colosseum are waiting."));
    // heroGet for the active one (fresh), heroGetMany for the roster, heroXpToLevel each
    const ids = heroes.map((x) => BigInt(x.id));
    const [many, needs, caps, settles, now] = await Promise.all([
      v("HeroViewFacet", "heroGetMany", [ids]),
      Promise.all(ids.map((id) => v("HeroViewFacet", "heroXpToLevel", [id]))),
      Promise.all(heroes.map((x) => capChip(x))),
      Promise.all(ids.map((id) => v("HeroViewFacet", "heroSettledAt", [id]))),
      chainClock(),
    ]);
    const fresh = await v("HeroViewFacet", "heroGet", [BigInt(hero.id)]);
    const list = ids.map((id, i) => (n(id) === hero.id ? heroObj(id, fresh) : heroObj(id, many[i])));
    return h("div.pl-hero-roster", list.map((x, i) => heroCard(x, { isActive: x.id === hero.id, need: n(needs[i]), cap: n(settles[i]) > now ? h("div.row", caps[i], skipVerb(settles[i], "Skip the settling-in")) : caps[i] })));
  });
  return station({ icon: "🦸", title: "Your roster", desc: "Every hero you hold. The active one (★) goes on quests, into the lair and onto the sands. Spend xp on levels here: each level adds one point to a stat and refills health.", wide: true, glow, children: [body] });
}

/** What your hero does next, by its state (heroGet's status): the Hero Hall's one button once you have a hero. */
const NEXT = {
  0: ["quest", "Go on a quest", "🗺️"],
  1: ["train", "Check on the rest", "🛌"],
  2: ["quest", "Check on the quest", "🗺️"],
  3: ["train", "Check on the lesson", "🧘"],
  4: ["arena", "Check on the fight", "⚔️"],
  5: ["quest", "Check on the quest", "🗺️"],
  99: ["market", "See the listing", "🏷️"],
};
function nextBtn(x) {
  const [loc, label, icon] = NEXT[n(x.status)] ?? NEXT[0];
  const b = goBtn(loc, label, "Quests, training and fights give your hero xp: enough of it and they level up here", { icon, big: true });
  delete b.dataset.first; // (the next thing, not something you need first: the hero leads the card)
  b.dataset.main = "";
  return b;
}

function heroCard(x, { isActive, need, cap }) {
  const k = Math.min(3, n(x.heroClass));
  const cls = CLASSES[k];
  const ready = x.xp >= need;
  const statSel = h(
    "select",
    { "aria-label": `Stat for ${x.name}'s level-up`, "data-tip": "Which stat the level-up raises by one (heroLevelUp's `stat`)" },
    LEVEL_STATS.map((s, i) => h("option", { value: String(i), selected: i === DEFAULT_STAT[k] }, `${STAT_ICON[i]} ${s}`)),
  );
  const card = h("article.pl-hero-card", { style: `--cls:${CLASS_LOOK[k].glow}`, "aria-label": x.name });
  const levelBtn = verb(
    "Level up",
    `heroLevelUp(hero, stat): spends ${need} xp (level × 10) for +1 of the chosen stat and refills health${ready ? "" : `. ${x.name} has ${x.xp} xp, so the contract will refuse until it earns more.`}`,
    () => tx("HeroFacet", "heroLevelUp", [BigInt(x.id), BigInt(statSel.value)]),
    {
      icon: "⬆️",
      kind: "gold",
      big: true,
      sub: `${x.xp} / ${need} xp`,
      fn: "HeroFacet.heroLevelUp",
      xp: 40,
      sound: "levelup",
      fx: "stars",
      done: `${x.name} levelled up`,
      after: (r) => {
        const e = eventOf(r, "HeroLeveledUp");
        flash("rgba(255,179,64,.35)", 420);
        floatText(card.isConnected ? card : null, `LEVEL ${e?.newLevel ?? x.level + 1}!`, { kind: "crit", big: true });
        floatText(card.isConnected ? card : null, `+1 ${LEVEL_STATS[n(e?.stat)]}`, { kind: "gain" });
        sting("levelup");
      },
    },
  );
  if (isActive) {
    levelBtn.dataset.main = "";
    card.dataset.frontDo = ready ? `${x.name} is ready to level up` : `Meet ${x.name}. Quests and fights level them up`; // (engine/front.js: the card's line and cost, now you have a hero)
    card.dataset.frontCost = ready ? `${need} XP` : "";
  }
  const renameIn = h("input", { maxlength: 9, placeholder: "New name", "aria-label": `New name for ${x.name}`, "data-tip": "4 to 9 characters, unique; the old name is freed" });
  const giftSel = h("select", { "aria-label": "Give to", "data-tip": "Who receives the hero (and the gear it wears)" }, CAST.map((c, i) => (i === (P.player ?? 0) ? null : h("option", { value: String(i) }, `${c.emoji} ${c.name()}`))));
  clear(
    card,
    h(
      "div.pl-hero-portrait",
      heroArt(x, { size: 120, pose: poseOf(x) }),
      h("span.pl-hero-lvl", { "data-tip": "The hero's level" }, `Lv ${x.level}`),
      isActive ? h("span.pl-hero-star.chip.green", { "data-tip": "Your active hero: it is the one every Kingdom building uses" }, "★ Active") : null,
    ),
    h("div.pl-hero-cardhead", h("h4.pl-hero-name.display", x.name), statusTag(x)),
    h("p.dim.pl-hero-sub", `${cls.emoji} ${cls.name} · ${x.male ? "he" : "she"} · #${x.id}`),
    h("div.pl-hero-meters", heroMeters(x, { xpNeed: need })),
    cap,
    h(
      "div.pl-hero-stats",
      [
        ["💪", "Str", "Strength: the power that beats basic and treasure monsters, and the arena's attack", x.strength],
        ["✨", "Mag", "Magic: the power that beats magic monsters", x.magic],
        ["🏃", "Agi", "Agility: shortens quests, rests and cooldowns", x.agility],
        ["🛡️", "Def", "Defense: softens every hit", x.defense],
        ["🍀", "Luck", "Luck", x.luck],
        ["📖", "Wis", "Wisdom", x.wisdom],
        ["🔥", "Haki", "Haki", x.haki],
        ["👁️", "Per", "Perception", x.perception],
      ].map(([e, k2, tip, val]) => h("div", { "data-tip": `${tip}: ${val}` }, h("span", { "aria-hidden": "true" }, e), h("small", k2), h("b", String(val)))),
    ),
    ready
      ? h("div.pl-hero-levelrow", h("label.field", "Raise", statSel), levelBtn)
      : h(
          "div.pl-hero-levelrow",
          h("span.chip", { "data-tip": `heroXpToLevel: the next level costs ${need} xp (level × 10); heroLevelUp refuses until then` }, `⬆️ Level ${x.level + 1} at ${need} xp (${need - x.xp} to go)`),
          isActive ? nextBtn(x) : goBtn("monster", "Earn xp in the Monster Lair", "Every monster a hero beats pays xp; come back here to spend it on a level", { icon: "🐉", kind: "ghost" }),
        ),
    h(
      "div.station-actions",
      isActive ? null : verb("Make active", `Makes ${x.name} the hero every Kingdom building uses`, async () => (pickHero(x.id), true), { icon: "★", kind: "ghost", done: `${x.name} leads now`, sound: "select" }),
      verb("Lineage scroll", "Reads the hero's on-chain metadata (heroTokenUri), its ledger id (heroLedgerId) and holder (heroOwnerOf)", () => lineage(x), { icon: "📜", kind: "ghost", done: "The scroll unrolls", sound: "magic" }),
    ),
    h(
      "details.pl-hero-more",
      h("summary", { "data-tip": "Rename the hero or give it away" }, "Rename or give away"),
      h(
        "div.stack",
        h(
          "div.row",
          h("label.field", "New name", renameIn),
          verb("Rename", "heroChangeName(hero, name): 4 to 9 characters, unique; the old name is freed for anyone", () => {
            const nm = renameIn.value.trim();
            if (!nm) throw refuse("Type the new name first (4 to 9 characters)");
            return tx("HeroFacet", "heroChangeName", [BigInt(x.id), nm]);
          }, { icon: "✏️", kind: "ghost", fn: "HeroFacet.heroChangeName", xp: 15, sound: "stamp", done: "Renamed", fx: "sparks" }),
        ),
        h(
          "div.row",
          h("label.field", "Give to", giftSel),
          verb("Give hero", `Hands ${x.name} (and any gear it wears) to another character: a ledger transfer (LedgerFacet.transfer). It then settles in for a day before it earns pot SEND.`, async () => {
            const lid = await v("HeroViewFacet", "heroLedgerId", [BigInt(x.id)]);
            return tx("LedgerFacet", "transfer", [C.accounts[Number(giftSel.value)], lid, 1n], { label: `Give ${x.name}` });
          }, { icon: "🎁", kind: "ghost", xp: 10, sound: "swap", done: `${x.name} changed hands` }),
        ),
      ),
    ),
  );
  return card;
}

async function lineage(x) {
  const [uri, lid, owner] = await Promise.all([v("HeroViewFacet", "heroTokenUri", [BigInt(x.id)]), v("HeroViewFacet", "heroLedgerId", [BigInt(x.id)]), v("HeroViewFacet", "heroOwnerOf", [BigInt(x.id)])]);
  let meta = {};
  try {
    meta = JSON.parse(atob(String(uri).split(",")[1] ?? ""));
  } catch {}
  const hex = BigInt(lid).toString(16);
  modal(
    `📜 ${x.name}`,
    h(
      "div.stack.pl-hero-scroll",
      h("div.pl-hero-scrollart", heroArt(x, { size: 120 })),
      rewards([
        { icon: "🆔", text: `Ledger id 0x${hex.slice(0, 4)}…${hex.slice(-4)}`, kind: "ice" },
        { icon: "👤", text: `Held by ${nameOf(owner)}` },
      ]),
      meta.attributes ? h("table.t", h("tbody", meta.attributes.map((a) => h("tr", h("td", a.trait_type), h("td.num", String(a.value)))))) : null,
      meta.description ? h("p.dim", meta.description) : null,
      h("p.note-honest", "This is the hero's tokenURI JSON, built on chain (heroTokenUri). Its picture lives on IPFS, which this offline game doesn't fetch; the art here is drawn from its class and look."),
    ),
  );
  return true;
}

// --- the royal treasury: the Kingdom pot --------------------------------------------------------
function treasuryStation(ctx, glow) {
  const amount = h("input", { type: "number", min: 0, step: "any", value: "1000000", "aria-label": "SEND to put in the pot", "data-tip": "SEND moved from your vault into the pot, in whole tokens (the owner's vault is topped up from their wallet first)" });
  const urn = h("div.pl-hero-urn", { "aria-hidden": "true" }, "🏺");
  const body = live(async () => {
    const [pot, esc, cap] = await Promise.all([v("HeroViewFacet", "heroPot"), v("HeroViewFacet", "heroPotEscrow"), v("HeroViewFacet", "heroDailyCap")]);
    const empty = pot.balance === 0n;
    urn.classList.toggle("is-empty", empty);
    return h(
      "div.stack",
      h(
        "div.pl-hero-potgrid",
        urn,
        h(
          "div.pl-hero-facts",
          stat({ label: "In the pot", value: fmt(pot.balance), unit: "SEND", icon: "🪙", kind: empty ? "red" : "green", tip: "heroPot: SEND available for rewards right now" }),
          stat({ label: "Paid in", value: fmt(pot.totalFunded), unit: "SEND", icon: "⬇", tip: "All SEND ever paid in: the owner's funding plus shop, craft and arena fees" }),
          stat({ label: "Paid out", value: fmt(pot.totalPaid), unit: "SEND", icon: "⬆", tip: "All SEND ever paid out as rewards" }),
          stat({ label: "Daily cap per hero", value: fmt(cap), unit: "SEND", icon: "🧮", kind: "gold", tip: "heroDailyCap: gold quests and monsters together pay one hero at most this a UTC day (the arena's daily purse has its own once-a-day rule). The owner sets it at the Owner's desk below." }),
        ),
      ),
      empty ? say(6, `The pot is dry. Until ${isOwner() ? "you fill it" : "the owner fills it"}, gold quests and monster bounties pay 0 SEND and the arena's daily purse refuses.`) : null,
      h("small.mute", { "data-tip": esc }, `Held in the ledger by the pot's escrow account, ${nameOf(esc)} (heroPotEscrow). Nothing is minted: the pot only pays out SEND that was paid in.`),
    );
  });
  const owner = isOwner();
  return station({
    icon: "🏺",
    title: "The royal treasury",
    desc: "One pot pays every reward in the Kingdom: gold quests, monster bounties and the arena's daily purse. Shop, crafting and arena fees flow back in. Only the owner can pour SEND in by hand.",
    tags: [owner ? { text: "👑 You hold the keys", kind: "gold" } : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may fund the pot. Try it and watch the contract refuse." }],
    wide: true,
    glow,
    children: [h("div.pl-hero-treasury", body, h("div.pl-hero-decree", h("span.kicker", "👑 Fill the pot"), h("label.field", "Fund with (SEND)", amount), presets(amount, [["100K", "100000"], ["1M", "1000000"], ["10M", "10000000"]])))],
    actions: [
      verb("Fund the pot", `heroFundPot(amount): moves SEND from your vault into the pot (a short vault is topped up from your wallet first). It can only ever leave as rewards.${owner ? "" : " Only the owner may: the contract will refuse you, before anything is sent."}`, async () => {
        const w = wei(amount);
        if (w <= 0n) throw refuse("Put some SEND in the amount first");
        // only the owner deposits first: anyone else's call is refused, and should cost them nothing
        if (isOwner()) await ensureSend(w);
        return tx("HeroFacet", "heroFundPot", [w]);
      }, {
        icon: "🏺", kind: owner ? "gold" : "ghost", big: Boolean(glow && owner), fn: "HeroFacet.heroFundPot", step: "k-pot", xp: 30, sound: "coins", done: "The pot is fuller",
        after: (r, b) => {
          flyTo(document.querySelector("#hud-send") ?? b, urn, { icon: "🪙", count: 12 });
          setTimeout(() => burst(urn, { kind: "coins", count: 30 }), 700);
          ctx.host(6, "The pot rings with SEND again. Quests, bounties and the daily purse can pay out.");
        },
      }),
    ],
  });
}

/** The owner's lever on every hero's daily SEND (in the Owner's desk). */
function capStation() {
  const capIn = h("input", { type: "number", min: 0, step: "any", value: "", "aria-label": "Daily cap per hero", "data-tip": "The most SEND one hero may draw from the pot a UTC day through gold quests and monsters (0 turns them off)" });
  v("HeroViewFacet", "heroDailyCap").then((c) => {
    if (!capIn.value) capIn.value = fmtAmount(c, 18, 6).replaceAll(",", "");
  }).catch(() => {});
  const owner = isOwner();
  return station({
    icon: "🧮",
    title: "The royal decree",
    desc: "How much SEND one hero may draw from the pot each UTC day through gold quests and monsters together. Until the owner sets one it is 200,000 SEND (200 GOLD at the Kingdom's 1,000 SEND a GOLD).",
    tags: [owner ? { text: "👑 Your decree", kind: "gold" } : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may set the cap" }],
    children: [h("label.field", "Daily cap per hero (SEND)", capIn)],
    actions: [verb("Set the daily cap", `heroSetDailyCap(cap): the most SEND one hero may draw a UTC day from quests and monsters, up to the contract's limit.${owner ? "" : " Only the owner may: the contract will refuse you."}`, () => tx("HeroFacet", "heroSetDailyCap", [wei(capIn)]), { icon: "🧮", kind: "ghost", fn: "HeroFacet.heroSetDailyCap", xp: 15, sound: "stamp", done: "The cap is decreed" })],
  });
}

// --- the hall of heroes ------------------------------------------------------------------------
function hallStation(ctx) {
  let filter = null;
  const chips = h("div.cast-pick", { role: "radiogroup", "aria-label": "Show whose heroes" });
  const drawChips = () =>
    clear(
      chips,
      h("button.cast-chip", { type: "button", role: "radio", "aria-checked": String(filter === null), "data-tip": "Every hero in Sendy Universe", onclick: () => ((filter = null), drawChips(), board.redraw()) }, h("span", "🌍"), h("small", "Everyone")),
      CAST.map((c, i) => h("button.cast-chip", { type: "button", role: "radio", "aria-checked": String(filter === i), "data-tip": `Only ${c.name()}'s heroes (heroIdsOfRange)`, onclick: () => ((filter = i), SFX.play("select"), drawChips(), board.redraw()) }, h("span", c.emoji), h("small", c.name()))),
    );
  const board = live(async () => {
    const count = n(await v("HeroViewFacet", "heroCount"));
    if (!count) return say(6, "The hall is empty. Be the first name on its wall.");
    // every hero on the practice chain; the newest ones on the testnet, which every player shares
    const ids = heroWindow(count);
    const rs = await v("HeroViewFacet", "heroGetMany", [ids]);
    let list = ids.map((id, i) => heroObj(id, rs[i]));
    if (filter !== null) {
      const theirs = new Set([...(await v("HeroViewFacet", "heroIdsOfRange", [C.accounts[filter], ids[0], BigInt(count)]))].map(n));
      list = list.filter((x) => theirs.has(x.id));
    }
    list.sort((a, b) => b.level - a.level || b.xp - a.xp || a.id - b.id);
    list = list.slice(0, 12);
    const owners = await Promise.all(list.map((x) => v("HeroViewFacet", "heroOwnerOf", [BigInt(x.id)])));
    list = list.map((x, i) => ({ ...x, owner: owners[i] }));
    const t = n(await v("HeroViewFacet", "heroBlockTime"));
    return h(
      "div.stack",
      list.length
        ? h(
            "ol.pl-hero-board",
            list.slice(0, 12).map((x, i) =>
              h(
                "li",
                { "data-tip": `${x.name}: level ${x.level}, ${x.xp} xp, held by ${nameOf(x.owner)}` },
                h("span.pl-hero-rank", i < 3 ? ["🥇", "🥈", "🥉"][i] : String(i + 1)),
                heroArt(x, { size: 40, label: false }),
                h("span.pl-hero-bname", x.name, isMe(x.owner) ? h("small.good", " (you)") : h("small.dim", ` · ${nameOf(x.owner)}`)),
                h("b.pl-hero-blvl", `Lv ${x.level}`),
              ),
            ),
          )
        : h("p.dim", `${castName(filter)} holds no heroes yet.`),
      h("small.mute", `Ranked by level, then xp${ids.length < count ? `, among the newest ${HERO_WINDOW} of Sendy Universe's ${count.toLocaleString("en-US")} heroes` : ""}. Chain time ${new Date(t * 1000).toLocaleString("en-US")} (heroBlockTime).`),
    );
  });
  // On the testnet the cast call their one hero from the cast's free drop (a hero costs 0.016 ETH; they live on 0.003)
  const free = Boolean(castDrop());
  const recruits = live(async () => {
    const out = [];
    for (const i of [6, 1, 2, 4, 5, 3, 7]) {
      if (i === (ctx.P.player ?? 0) || !C.accounts[i]) continue;
      const ids = await v("HeroViewFacet", "heroIdsOf", [C.accounts[i]]);
      if (!ids.length && (!NET.testnet || (await castCanCall(i))))
        out.push(
          verb(
            `${castName(i)} recruits`,
            free
              ? `${castName(i)} calls a hero from the cast's free drop at the Summoning Circle (heroDropClaim, sent by them): a rival for the Colosseum, a buyer for the market`
              : `${castName(i)} mints a hero of their own (heroMint, sent by them from their wallet): a rival for the Colosseum, a buyer for the market`,
            async () => (await castMint(i)).r,
            { icon: CAST[i].emoji, kind: "ghost", xp: 10, sound: "launch", fx: "magic", done: `${castName(i)} called a hero` },
          ),
        );
    }
    return out.length ? h("div.stack", h("span.kicker", "Rivals without a hero"), h("div.station-actions", out)) : h("p.dim", "Every character has a hero. The Colosseum will be busy.");
  });
  // Merlina gives one of hers: on the practice chain she mints one first if she must; on the testnet only a spare
  const gift = verb("Ask Merlina for a hero", NET.testnet ? "Merlina gives you an idle hero she can spare (LedgerFacet.transfer, sent by her). It settles in for a day (heroSettledAt) before it earns pot SEND." : "Merlina mints a mage from her own wallet (heroMint, sent by her) if she has no idle hero, then gives it to you (LedgerFacet.transfer, sent by her). It settles in for a day (heroSettledAt) before it earns pot SEND.", async () => {
    const gift = await castSpare(6);
    const lid = await v("HeroViewFacet", "heroLedgerId", [BigInt(gift.id)]);
    const r = await castTx(6, "LedgerFacet", "transfer", [me(), lid, 1n], { label: `gives ${gift.name} to you` });
    await reveal({ title: gift.name, subtitle: `${CLASSES[Math.min(3, n(gift.heroClass))].name} · a gift from Merlina`, icon: heroSvg(gift), rarity: "epic", note: "Settles in for a day before it earns pot SEND" });
    return r;
  }, { icon: "🧙", kind: "ghost", xp: 20, sound: "chest", fx: "magic", done: "Merlina gave you a hero" });
  const giftNote = live(async () => {
    if (!NET.testnet) return h("span");
    const spare = (await myHeroes(C.accounts[6])).length >= 2;
    gift.hidden = !spare;
    return spare ? h("span") : h("small.dim", "On the testnet Merlina holds only the hero she called from the cast's drop, and keeps it for the Colosseum: another costs 0.016 ETH, more than her pocket money. Sell her one at the Exchange and she'll have one to give.");
  });
  drawChips();
  return station({
    icon: "🏛️",
    title: "The hall of heroes",
    desc: "Every hero in Sendy Universe, ranked. The cast recruit their own heroes here, and Merlina will hand you one of hers: a hero that changes hands settles in for a day before it earns pot SEND.",
    wide: true,
    children: [chips, board, recruits, giftNote],
    actions: [gift],
  });
}
