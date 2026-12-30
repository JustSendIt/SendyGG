// The heads-up display over every screen: who you are (avatar, title, level: a Send ID's is the game server's
// Sendy Universe level, meta/uxp.js; a guest's the page's own), your Send Power from SendRH.com (meta/power.js),
// your purse (shards, ledger SEND and ETH), the streak, the current objective
// with Go, and the menus: journal, trophies, the daily calendar, the Starter
// Pass, the Ranking, what's ready, and settings. Menus open as sheets
// from the right; M, J, Q and Esc work from the keyboard.
import { vrSettings } from "../vr/card.js";
import { C, LEDGER, call, ethAmount, ethBalance, fmtAmount, pendingTime, send, short } from "../chain.js";
import { CAST, G, act, me, nameCast, walletless } from "../game.js";
import { NET, Wallet, explorerLink, switchNet } from "../net.js";
import { SFX, setSpace } from "../sfx.js";
import { DEFAULT_NAME, P, checkInPay, checkedInToday, dailyQuests, levelOf, nextStreak, rankOf, save } from "../state.js";
import { clear, h, toast } from "../ui.js";
import { burst, countUp, pulse } from "./juice.js";
import { holdFocus, trapFocus } from "./focus.js";
import { LOCATIONS, placeOf } from "./locations.js";
import {
  PASS, PASS_XP, passXp, REROLL_COST, SHOP, achievementState, achievements, allBadges, buyCosmetic, calendar as calendarSlots, calendarDay, claimAllPass, claimPass, codexStats, cosmetics, dailyCheckIn, equip, equipped, notePlayed, passClaimed, passTier, ranking, rerollQuest,
} from "./meta.js";
import { Story } from "./story.js";
import { currentLoop, goLoop, loopObjective, onLoop, storyHere } from "./questline.js";
import { RH, rhRefresh, rhSignOut } from "../sendrh/rh.js";
import { RHX, Shell, accountSheet, bellSection, bellUnread, chainCheckInLine, checkInBoth, checkInWaiting, connectButtons, hudChip, hudWhoLine, readMe, rhName, rhReady, rhTick } from "../sendrh/shell.js";
import { frontDoor, homeHash, setFrontDoor, webgl2, worldIsHome } from "../meta/door.js";
import { Menu, menuButton } from "../meta/menu.js";
import { onlinePill } from "../meta/online.js";
import { powerMeter } from "../meta/power.js";
import { myLevel, onUxp, startUxp } from "../meta/uxp.js";
import { keepSendPowerFresh } from "../meta/sendpower.js";
import { CAPS, PERF, setPerf } from "../meta/perf.js";
import { SHAPES, XHAIR_DEFAULT, XHAIR_RANGE, XHAIR_SWATCHES, paintXhair, storeXhair, tidyXhair, xhairSvg } from "../meta/crosshair.js";
import { colorInput } from "../colorpick.js";
import { isGuest, signUp } from "./guest.js";
import { myRhPicture, withRhFace } from "../sendrh/face.js";
import { refreshNotice } from "./refresh.js";
import { go, reroute } from "../nav.js";
import { setUiHidden } from "./hideui.js";
import { inviteModeControl } from "../meta/invites.js"; // (and party invites reach you wherever you are in the app)
import "./rejoin.js"; // (a game of yours still on somewhere else: its Rejoin bar)
import { audioButton, audioControls } from "./audiobtn.js";
import { focusMark, keepScroll, refocus } from "./keepfocus.js";
import { resetWords } from "./dayclock.js";
import { goalLine, pickGoal } from "./nextgoal.js";
import { fmtN } from "./fmt.js";
import { ICON } from "../meta/icons.js";

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});

const el = h("header.hud", { "aria-label": "Game status" });
let bal = { send: null, eth: null };
let sheetOpen = null;

export function mountHud() {
  document.body.prepend(el);
  // the page and the map sit under the HUD, however tall it wraps
  // (on the next frame: --hud-h is also the HUD's min-height, so setting it inside the observer's callback
  // would resize what it observes and end in "ResizeObserver loop completed with undelivered notifications")
  new ResizeObserver(() => requestAnimationFrame(() => document.documentElement.style.setProperty("--hud-h", `${Math.ceil(el.getBoundingClientRect().height)}px`))).observe(el);
  draw();
  Story.onStory(draw);
  onLoop(() => draw()); // (a world's own loop, and its steps as you make them: engine/questline.js)
  // a Send ID's level is the server's (meta/uxp.js), and Send Power is SendRH.com's (meta/sendpower.js): both kept fresh
  startUxp();
  onUxp(() => draw());
  keepSendPowerFresh(() => draw());
  // Send Town's shell opens sheets and redraws the HUD through these
  Shell.open = (name) => (name === "account" && isGuest() ? signUp() : name ? openSheet(name, { force: true }) : closeSheet());
  Shell.redraw = () => {
    draw();
    if (sheetOpen?.name === "account") sheetOpen.redraw();
  };
  return el;
}

async function readBalances() {
  if (!P.world.modules.ledger || !G.diamond || walletless()) return;
  try {
    const [send, eth] = await Promise.all([LEDGER.balance(me(), 2n), LEDGER.balance(me(), 1n)]);
    const prev = bal;
    bal = { send, eth };
    return prev;
  } catch {}
}

/** Re-reads the purse and redraws (after every action and on the tick). */
export async function refreshHud() {
  const prev = await readBalances();
  await rhTick().catch(() => {}); // Send Town: the XP counter, the check-in and the bell
  draw(prev);
}

const fmtBig = (wei, d = 0) => fmtAmount(wei ?? 0n, 18, d);

let lastLevel = null;
// a phone: the chapter's row folds to a small "📜 Go ▶" pill OBJ_OPEN_MS after its step changes (a tap opens it again,
// and it folds again after a while), so it doesn't stand over the game
const phone = matchMedia("(max-width: 760px), (pointer: coarse)");
export const OBJ_OPEN_MS = 6000;
let objKey = null, objOpenUntil = 0, objT = null;
function foldObjective() {
  const row = el.querySelector(".hud-obj");
  if (!row) return;
  clearTimeout(objT);
  const left = objOpenUntil - Date.now();
  const stays = Boolean(currentLoop()?.first); // (a land whose next step is the way through it: always said in words)
  const fold = phone.matches && left <= 0 && !stays;
  row.classList.toggle("hud-obj-stay", stays && phone.matches);
  row.classList.toggle("hud-obj-min", fold);
  // (the words are a button of their own: on a phone it folds and unfolds the row, and says which it is)
  const words = row.querySelector(".hud-obj-txt");
  if (phone.matches) words?.setAttribute("aria-expanded", String(!fold));
  else words?.removeAttribute("aria-expanded");
  if (phone.matches && left > 0) objT = setTimeout(foldObjective, left + 20);
}
/** The row's words, pressed: on a phone the row folds or unfolds; with a mouse or keys, the Journal (all its steps). */
function onObjectiveTap(e) {
  if (!phone.matches) return void openSheet("journal", { force: true });
  if (currentLoop()?.first) return void goLoop();
  objOpenUntil = e.currentTarget.closest(".hud-obj").classList.contains("hud-obj-min") ? Date.now() + OBJ_OPEN_MS + 2000 : 0;
  foldObjective();
}
/** The quest row: its words (a button; whole on every screen, on two lines if they must) and its Go. */
function objectiveRow(cls, tip, chapter, step, goTip, onGo = goObjective, icon = null) {
  return h(
    `div.hud-obj${cls}`,
    { role: "group", "aria-label": "Your next step" },
    // (icon: what the row folds to on a phone, in place of the story's 📜: a goal's own, so a check-in is a flame)
    h("button.hud-obj-txt", { type: "button", "data-tip": `${tip} Press for the Journal.`, "aria-label": `${chapter}: ${step}`, "data-icon": icon, onclick: onObjectiveTap }, h("small.hud-obj-ch", chapter), h("span.hud-obj-step", step)),
    goTip ? h("button.btn.btn-primary.btn-sm.hud-go", { type: "button", "data-tip": goTip, onclick: () => onGo() }, "Go ▶") : null,
  );
}
// the two nodes that stay themselves through every redraw (each keeps its own state): slotted in once the rest is built
const slot = (name) => h("span.hud-slot", { "data-slot": name, hidden: true });
let lastDrawn = null; // what the last redraw put on screen: a redraw that would put up the same thing changes nothing
/** The level by your name: a Send ID's from the server (Universe XP, never going down), else the page's own. */
function shownLevel() {
  const s = myLevel();
  if (!s) return { ...levelOf(P.xp), server: false };
  const into = Math.max(0, s.xp - s.at), need = s.next ? Math.max(1, s.next - s.at) : 1;
  return { level: s.level, into: s.next ? Math.min(into, need) : need, need, title: s.title, server: true, xp: s.xp };
}
function draw(prev) {
  const lv = shownLevel();
  if (lastLevel !== null && lv.level > lastLevel) Music?.sting("levelup");
  lastLevel = lv.level;
  const eq = equipped();
  // the quest row: this world's own loop (engine/questline.js), or the chapters in the Playground (their own), or none
  const lo = loopObjective(), story = !lo && storyHere(), o = story ? Story.objective() : null;
  const title = lv.server ? lv.title : P.story?.title ?? rankOf(lv.level);
  const ready = allBadges();
  const noWallet = walletless(); // signed in to Send Town with email only: no wallet, no ledger purse
  const unclaimed = PASS.filter((t) => t.tier <= passTier() && !passClaimed(t.tier)).length;
  document.documentElement.dataset.theme = eq.theme ?? "classic";

  const sendEl = h("b#hud-send.hud-num", bal.send == null ? "—" : fmtBig(bal.send));
  const ethEl = h("b#hud-eth.hud-num", bal.eth == null ? "—" : fmtBig(bal.eth, 3));
  const kids = [
    h(
      "button.hud-me",
      { type: "button", "data-tip": `${CAST[P.player].name()}: ${title}. Level ${lv.level}, ${lv.into.toLocaleString("en-US")}/${lv.need.toLocaleString("en-US")} XP to the next${lv.server ? ": everything you earn in Sendy Universe counts, and your level never goes down" : ""}. Click for your account${rhReady() ? " (your Send ID)" : ""}.`, onclick: () => (rhReady() && Menu.registered("account") ? Menu.registered("account")() : openSheet(rhReady() ? "account" : "cast")) },
      // your SendRH.com picture when you signed in with it (sendrh/face.js), else the cast's face
      withRhFace(h(`span.hud-avatar.frame-${eq.frame ?? "plain"}`, { "aria-hidden": "true" }, CAST[P.player].emoji, h("i.hud-ring", { style: { "--p": `${Math.round((100 * lv.into) / lv.need)}` } })), myRhPicture()),
      h("span.hud-who", h("b.hud-name", CAST[P.player].name()), h("small.hud-title", `Lv ${lv.level} · ${title}`), hudWhoLine()),
    ),
    RH.account > 0 ? hudChip() : null, // without a Send ID the meter below says "Get your Send ID"
    powerMeter(),
    (currentLoop()?.first ? null : checkInFirst()) ?? (lo // (a land with a next step of its own on the ground keeps the strip for it: the 🔥 still asks)
      ? objectiveRow(".hud-obj-loop", `${lo.world} · ${lo.title}, ${lo.done ? "complete" : `step ${lo.n + 1} of ${lo.total}`}: ${lo.step.title}. ${lo.step.text ?? ""}`, lo.kicker ?? `${lo.world} · ${lo.title}`, lo.step.title, lo.done ? null : "Take me there (Q)")
      : o
        ? objectiveRow("", `Chapter ${o.chapter.n}, ${o.chapter.title}: ${o.step.title}. ${o.step.text}`, `Chapter ${o.chapter.n} · ${o.chapter.title}`, o.step.title, "Take me there and show me what to press (Q)")
        : story
          ? (goalRow() ?? objectiveRow("", "Every chapter is done.", "The story is complete", "Daily quests, the Starter Pass and the Codex await", null))
          : goalRow()),
    h(
      `div.hud-purse${noWallet ? ".rh-nowallet" : ""}`,
      h("button.hud-pill", { type: "button", "data-tip": "Diamond shards: from check-ins, quests, chapters, achievements and level-ups", onclick: () => openSheet("pass") }, h("span", { "aria-hidden": "true" }, "💎 "), h("span.sr-only", "Diamond shards: "), h("b#hud-shards.hud-num", String(P.shards))),
      h(
        `button.hud-pill.hud-net${NET.testnet ? ".is-testnet" : ""}`,
        {
          type: "button",
          "data-tip": noWallet ? `Robinhood Chain Testnet, signed in with email as ${rhName()} (no wallet): connect one to play the places that move money` : NET.testnet ? `Robinhood Chain Testnet, as your wallet ${me()}: the faucets, your balances and the cast` : "The practice chain on this Mac (with a time machine). Click to switch to the testnet",
          onclick: () => openSheet("wallet"),
        },
        noWallet ? "✉️ " : NET.testnet ? "🌐 " : "🧪 ",
        h("b", noWallet ? "No wallet" : NET.testnet ? short(me()) : "Practice"),
      ),
      P.world.modules.ledger && !noWallet ? h("span.hud-pill", { tabindex: "0", "data-tip": "Your SEND in the game's bank (the Ledger Bank holds it)" }, h("span", { "aria-hidden": "true" }, "🪙 "), h("span.sr-only", "SEND: "), sendEl) : null,
      P.world.modules.ledger && !noWallet ? h("span.hud-pill", { tabindex: "0", "data-tip": "Your ETH in the game's bank (the Ledger Bank holds it)" }, h("span", { "aria-hidden": "true" }, "Ξ "), h("span.sr-only", "ETH: "), ethEl) : null,
      h(
        `button.hud-pill.hud-streak${checkInWaiting() ? ".hud-alert" : ""}`,
        { type: "button", "data-tip": checkInWaiting() ? (checkedInToday() ? "Your Send ID's XP check-in is open: one press" : "Today's check-in reward is waiting") : `Daily streak: ${P.streak.count} days (best ${P.streak.best}). ${resetWords()}`, onclick: () => openSheet("calendar") },
        h("span", { "aria-hidden": "true" }, "🔥 "),
        h("span.sr-only", "Daily streak, days: "),
        h("b", String(P.streak.count)),
      ),
    ),
    h(
      "nav.hud-menu",
      { "aria-label": "Menus" },
      menuButton(),
      slot("online"),
      worldIsHome()
        ? menuBtn("🌐", "The map (M): the places, or a land's own map; from a page, back to the 3D world", () => (document.body.dataset.view === "world" ? (window.meta?.action ? window.meta.action("map") : Menu.open("places")) : go(homeHash())), "hud-map")
        : menuBtn("🗺️", "World map (M)", () => (go("map")), "hud-map"),
      menuBtn("📜", "Journal: the story and today's quests (J)", () => openSheet("journal"), "hud-journal"),
      menuBtn("🔔", "What's ready around Sendy Universe, and your Send Town notifications", () => openSheet("ready"), "hud-bell", ready.length + bellUnread()),
      menuBtn("🏆", "Trophies", () => openSheet("trophies"), "hud-trophy"),
      menuBtn(ICON.pass, "Starter Pass", () => openSheet("pass"), "hud-pass", unclaimed),
      menuBtn("🏅", "Ranking", () => openSheet("ranking"), "hud-rank"),
      menuBtn("ℹ️", "About Sendy Universe: the guide, the white paper and Sendy's tour", () => (go("about")), "hud-about"),
      slot("audio"), // 🎵 music, 🔊 game sounds, 🔇 mute all (engine/audiobtn.js)
      menuBtn("⚙️", "Settings", () => openSheet("settings"), "hud-settings"),
      menuBtn("🙈", "Hide the buttons on the screen (U): the 👁 in the corner brings them back", () => setUiHidden(true), "hud-hide"),
    ),
  ].filter(Boolean);
  // The bar is redrawn on a 15-second tick and after every action. A redraw that would put up exactly what is there
  // changes nothing (so a button under the keyboard's focus, or under a finger, is never swapped for its twin); one
  // that does change something gives focus back to the same control, and the phone dock keeps its sideways scroll.
  const now = kids.map((k) => k.outerHTML).join("");
  const changed = now !== lastDrawn || !el.childElementCount;
  if (changed) {
    const mark = focusMark(el), scroll = keepScroll(el, [".hud-menu", ".hud-purse"]);
    clear(el, kids);
    for (const s of el.querySelectorAll(".hud-slot")) s.replaceWith(s.dataset.slot === "online" ? onlinePill() : hudAudio());
    lastDrawn = now;
    scroll();
    refocus(el, mark);
  }
  // the chapter's row: open a while each time its step changes, then folded (a phone)
  const key = o ? `${o.chapter.n}:${o.step.title}` : "done";
  if (key !== objKey) (objKey = key), (objOpenUntil = Date.now() + OBJ_OPEN_MS);
  foldObjective();
  if (changed && prev && prev.send != null && bal.send != null && prev.send !== bal.send) {
    const from = Number(fmtAmount(prev.send, 18, 0).replace(/,/g, ""));
    const to = Number(fmtAmount(bal.send, 18, 0).replace(/,/g, ""));
    if (Number.isFinite(from) && Number.isFinite(to)) countUp(sendEl, from, to, { format: (n) => Math.round(n).toLocaleString("en-US") });
    pulse(sendEl.parentElement);
    if (bal.send > prev.send) SFX.play("coins");
  }
  // a sheet with forms in it (your account; settings, whose sliders and name field every save would
  // otherwise replace mid-drag or mid-word) redraws only when asked, never on the tick
  if (sheetOpen && sheetOpen.name !== "account" && sheetOpen.name !== "settings") sheetOpen.redraw?.();
}

// the HUD's 🔊: one button, moved into every redraw
let audioBtn = null;
const hudAudio = () => (audioBtn ??= Object.assign(audioButton({ className: "hud-btn", keep: true }), { id: "hud-audio" }));

function menuBtn(icon, tip, onclick, id, count = 0) {
  return h(`button#${id}.hud-btn`, { type: "button", "data-tip": tip, "aria-label": tip, onclick }, icon, count ? h("span.hud-count", String(count)) : null);
}

/** Where a daily quest's Go button leads (state.js QUEST_POOL `go`): a Menu tab, a Menu entry, a page, a place, or the world with a hint. */
function questGo(q) {
  const to = q.go ?? (q.needs?.length ? { loc: placeOf(q.needs[0]) } : null);
  if (!to) return;
  closeSheet();
  if (to.menu) Menu.open(to.menu);
  else if (to.feature) (Menu.registered(to.feature) ?? Menu.open)();
  else if (to.route) go(to.route);
  else if (to.loc) Menu.openPlace(to.loc);
  else if (to.world) {
    if (document.body.dataset.view !== "world") go(homeHash());
    toast(to.world, { ms: 5200 });
  }
}
const questGoTip = (q) => {
  const to = q.go ?? (q.needs?.length ? { loc: placeOf(q.needs[0]) } : null);
  return !to ? null : to.menu ? "Open the Menu's places" : to.feature ? "Open Chat, Frens & NPCs" : to.route === "about" ? "Open the guide" : to.loc ? `Go to ${LOCATIONS[to.loc]?.name ?? "the place"}` : "Back to the world";
};
/** The one next goal (engine/nextgoal.js), from what this player has open now: the HUD's strip, the Journal and the launch pad show it. */
export function nextGoal() {
  const guest = isGuest(), lv = shownLevel();
  const unclaimed = PASS.filter((t) => t.tier <= passTier() && !passClaimed(t.tier)).length;
  return pickGoal({ guest, checkedIn: !checkInWaiting(), streakNext: nextStreak(), checkInXp: checkedInToday() ? 0 : checkInPay(nextStreak()).xp, quests: dailyQuests(), unclaimed, level: lv.level, xpLeft: lv.need - lv.into });
}
/** Does what the goal asks for. */
export function goGoal(g = nextGoal()) {
  if (!g) return;
  if (g.kind === "signup") return void (closeSheet(), signUp());
  if (g.kind === "quest") return questGo(g.quest);
  openSheet(g.kind === "checkin" ? "calendar" : g.kind === "pass" ? "pass" : "journal", { force: true });
}
/** Today's check-in comes first on the strip, ahead of any quest line, until it is done: one press opens it. (The
 *  sheet used to open by itself on arrival, over whatever you came to do: the interface audit, 2026-12-08.) */
const checkInFirst = () => (P.world.diamond && nextGoal()?.kind === "checkin" ? goalRow() : null);
const GOAL_GO = { signup: "Sign up free: one screen, no wallet", checkin: "Open the check-in", pass: "Open your pass rewards", level: null };
function goalRow() {
  const g = nextGoal();
  if (!g) return null;
  const goTip = g.kind === "quest" ? questGoTip(g.quest) : GOAL_GO[g.kind];
  return objectiveRow(".hud-obj-goal", `Your next goal: ${g.text}${g.reward ? ` (${g.reward})` : ""}.`, "Next goal", `${g.icon} ${g.text}`, goTip, () => goGoal(g), g.icon);
}
/** The same goal as a card, for a sheet. */
function goalCard() {
  const g = nextGoal();
  if (!g) return null;
  const goTip = g.kind === "quest" ? questGoTip(g.quest) : GOAL_GO[g.kind];
  return h(
    "div.goal-card",
    { role: "group", "aria-label": "Your next goal" },
    h("div", h("small.goal-k", "Next goal"), h("b.goal-t", `${g.icon} ${g.text}`), g.reward ? h("span.chip.green", g.reward) : null),
    goTip ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": goTip, onclick: () => goGoal(g) }, "Go ▶") : null,
  );
}

export function goObjective() {
  if (currentLoop()) return void (closeSheet(), goLoop()); // (this world's own loop first: engine/questline.js)
  const o = storyHere() ? Story.objective() : null;
  if (!o) return;
  closeSheet();
  Story.go(o.step);
}

// --- sheets ---------------------------------------------------------------------------------
const SHEETS = { journal, trophies, calendar, pass, ranking: rankingSheet, settings, cast: castSheet, ready: readySheet, wallet: walletSheet, account: accountSheet };

export function openSheet(name, { force = false } = {}) {
  if (sheetOpen?.name === name) return force ? sheetOpen.redraw() : closeSheet();
  closeSheet(true);
  Menu.closePanel(); // one sheet at a time: the side sheet or the Menu's panel, never both
  const body = h("div.sheet-body");
  const titleEl = h(`h2#sheet-title-${name}.sheet-title.display`); // (the sheet is named by its title: "Journal", never its key)
  const wrap = h(
    "aside.sheet",
    { role: "dialog", "aria-modal": "false", "aria-labelledby": `sheet-title-${name}`, "data-sheet": name },
    h("div.sheet-head", titleEl, h("button.btn.btn-ghost.btn-sm.sheet-x", { type: "button", "data-tip": "Close (Esc)", "aria-label": "Close", onclick: () => closeSheet() }, "✕")),
    body,
  );
  document.body.append(wrap);
  requestAnimationFrame(() => wrap.classList.add("open"));
  SFX.play("open");
  // a redraw (the HUD's tick, a move of yours) keeps your place: how far the sheet is scrolled and which control the
  // keyboard is on (engine/focus.js)
  const redraw = () => {
    const { title, content, wide = false } = SHEETS[name]();
    const top = body.scrollTop, back = holdFocus(body);
    if (titleEl.textContent !== title) titleEl.textContent = title;
    wrap.classList.toggle("sheet-wide", wide); // (Settings: a wide card with its sections as tabs, css/engine.css)
    clear(body, content);
    body.scrollTop = top;
    back?.();
  };
  sheetOpen = { name, wrap, redraw };
  redraw();
  // a sheet beside the page, not over it: the keyboard goes in, Escape closes it, and closing puts the keyboard back
  // on the button that opened it; the page stays usable
  sheetOpen.release = trapFocus(wrap, { modal: false, initial: () => wrap.querySelector(".sheet-body button:not(:disabled), .sheet-body a[href]"), onEscape: () => closeSheet() });
}
export function closeSheet(quiet) {
  if (!sheetOpen) return false;
  const w = sheetOpen.wrap;
  w.classList.remove("open");
  setTimeout(() => w.remove(), 260);
  sheetOpen.release?.();
  sheetOpen = null;
  if (!quiet) SFX.play("close");
  return true;
}
export const isSheetOpen = () => Boolean(sheetOpen);

function journal() {
  const chs = Story.chapters();
  const qs = dailyQuests();
  const st = P.story ?? { titles: [] };
  const cur = Story.objective();
  return {
    title: "Journal",
    content: [
      goalCard(),
      h("h3.sheet-sub", "Today's quests"),
      h(
        "div.stack",
        qs.map((q) =>
          h(
            `div.quest${q.done ? ".done" : ""}`,
            h("span.check", q.done ? "✓" : ""),
            h("div", h("div", q.text), h("div.bar", h("i", { style: { width: `${(100 * q.progress) / q.target}%` } }))),
            h(
              "div.quest-side",
              h("span.chip.green", `+${q.xp}`),
              q.done || !questGoTip(q) ? null : h("button.btn.btn-primary.btn-sm.quest-go", { type: "button", "data-tip": questGoTip(q), "aria-label": `Go: ${q.text}`, onclick: () => questGo(q) }, "Go ▶"),
              q.done ? null : h("button.chip.btnlike", { type: "button", disabled: P.shards < REROLL_COST || null, "data-tip": `Swap this quest for another, for ${REROLL_COST} 💎`, title: P.shards < REROLL_COST ? `Needs ${REROLL_COST} 💎` : null, onclick: () => { if (rerollQuest(q.id)) { draw(); sheetOpen?.redraw(); } } }, `🎲 ${REROLL_COST} 💎`),
            ),
          ),
        ),
      ),
      h("p.dim.sheet-note", `Three new quests each day, things to do around Sendy Universe. Finish all three for a bonus. ${resetWords()}.`),
      // this world's own main quest loop first (engine/questline.js); the chapters are the Playground's
      loopSection(),
      // (the Playground is @send's alone on the public game: anyone else hears nothing of its chapters)
      storyHere() ? h("h3.sheet-sub", "The story") : NET.playground ? h("p.dim.sheet-note", "The chapters (the story) are the Playground's: play them there, your progress all kept.") : null,
      !storyHere() ? null : chs.map((c) =>
        h(
          `details.chapter${c.complete ? ".complete" : ""}`,
          { open: cur?.chapter.id === c.id },
          h("summary", h("span.chapter-n", c.complete ? "👑" : String(c.n)), h("b", c.title), c.side ? h("span.chip", { "data-tip": "A side chapter: play it any time, alongside the main story" }, "Side") : null, h("span.spacer"), h("span.chip", `${c.done}/${c.steps.length}`)),
          h(
            "div.stack.chapter-steps",
            c.steps.map((s) =>
              h(
                `div.chapter-step${s.done() ? ".done" : ""}`,
                h("span", s.done() ? "✅" : cur?.step.id === s.id ? "▶" : "⬜"),
                h("div", h("b", s.title), h("div.dim", s.text), h("small.mute", `📍 ${s.loc === "map" ? "The world map" : LOCATIONS[s.loc]?.name ?? s.loc}`)),
                s.done() ? null : h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Take me there", onclick: () => { closeSheet(); Story.go(s); } }, "Go"),
              ),
            ),
            h("small.mute", `Reward: the title “${c.reward.title}” and ${c.reward.shards} 💎`),
          ),
        ),
      ),
      st.titles?.length
        ? [
            h("h3.sheet-sub", "Your titles"),
            h(
              "div.row.wrap",
              st.titles.map((t) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.title === t), "data-tip": "Wear this title", onclick: () => { P.story.title = t; save(); draw(); } }, t)),
            ),
          ]
        : null,
    ],
  };
}

/** The Journal's section for this world's own loop (engine/questline.js): its steps, done and to do, its Go. */
function loopSection() {
  const loop = currentLoop(), lo = loopObjective();
  if (!loop || !lo) return null;
  if (loop.section) return [h("h3.sheet-sub", lo.world), loop.section({ close: () => closeSheet() })]; // (a loop with its own map: meta/tour.js)
  const steps = loop.steps ?? [];
  return [
    h("h3.sheet-sub", `${lo.world}: ${lo.title}`),
    steps.length
      ? h(
          "div.stack.chapter-steps",
          steps.map((s) => {
            const done = loop.done?.(s.id), cur = lo.step.id === s.id;
            return h(`div.chapter-step${done ? ".done" : ""}`, h("span", done ? "✅" : cur ? "▶" : "⬜"), h("div", h("b", cur ? lo.step.title : s.title), cur ? h("div.dim", s.text ?? "") : null), cur ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Take me there", onclick: () => (closeSheet(), goLoop()) }, "Go") : null);
          }),
        )
      : h("div.stack", h("div.chapter-step", h("span", lo.done ? "✅" : "▶"), h("div", h("b", lo.step.title), h("div.dim", lo.step.text ?? "")), lo.done ? null : h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Close this and head to this step", onclick: () => (closeSheet(), goLoop()) }, "Go"))),
  ];
}

function trophies() {
  const list = achievements();
  const got = achievementState();
  const n = list.filter((a) => got[a.id]).length;
  const cs = codexStats();
  return {
    title: `Trophies ${n}/${list.length}`,
    wide: true, // (a collection of near two hundred: five across on a wide screen)
    content: [
      h("div.tiles", h("div.tile", h("div.k", "Codex"), h("div.v", `${cs.done}/${cs.all}`)), h("div.tile", h("div.k", "Moves made"), h("div.v", String(P.stats.txs))), h("div.tile", h("div.k", "Raids repelled"), h("div.v", String(P.stats.raids)))),
      h(
        "div.trophy-grid",
        list
          .sort((a, b) => Boolean(got[b.id]) - Boolean(got[a.id]))
          .map((a) => h(`div.trophy.rarity-${a.rarity}${got[a.id] ? ".got" : ""}`, { "data-tip": a.desc }, h("span.trophy-icon", got[a.id] ? a.icon : "🔒"), h("b", a.title), h("small", a.desc))),
      ),
    ],
  };
}

function calendar() {
  const done = checkedInToday();
  const waiting = checkInWaiting();
  const day = calendarDay();
  return {
    title: "Daily check-in",
    content: [
      h("div.forge-streak", h("span.forge-flame", "🔥"), h("div", h("div.forge-days", String(P.streak.count)), h("div.dim", `day streak · best ${P.streak.best}`))),
      h(
        "div.cal",
        calendarSlots().map((c) => {
          const past = done ? c.day <= day : c.day < day;
          const now = !done && c.day === day;
          return h(`div.cal-day${past ? ".claimed" : ""}${now ? ".today" : ""}${c.day === 7 ? ".grand" : ""}`, h("small", `Day ${c.day}`), h("span.cal-icon", past ? "✅" : c.icon), h("small", c.text));
        }),
      ),
      h(
        "div.row",
        { style: { marginTop: "1rem" } },
        h(
          "button.btn.btn-primary.verb-big",
          {
            type: "button",
            disabled: !waiting || null,
            "data-fn": "RhPointsFacet.rhCheckIn",
            "data-step": "rh-checkin",
            "data-tip": !waiting ? `Come back after the day turns to keep the streak going. ${resetWords()}` : `${done ? "" : "Claim today's reward: XP, shards, and a chest on days 3, 5 and 7. "}${RHX.checkin?.open ? "The same press also checks in your Send ID for XP (sent for you: no pop-up)." : ""}`.trim(),
            onclick: async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              if (await checkInBoth(b, dailyCheckIn)) burst(b, { kind: "coins", count: 30 });
              draw();
              sheetOpen?.redraw();
            },
          },
          !waiting ? "✅ Checked in today" : done ? "⚡ Check in for XP" : "🎁 Check in",
        ),
      ),
      chainCheckInLine(),
      h("p.sheet-note.day-reset", { role: "note" }, `⏳ ${resetWords()}. Miss a day and the streak starts again.${NET.timeMachine ? " The time machine moves the chain's clock, not the calendar." : ""}`),
    ],
  };
}

function pass() {
  const tier = passTier();
  const intoTier = tier >= 30 ? PASS_XP : passXp() % PASS_XP;
  const claimable = PASS.filter((t) => t.tier <= tier && !passClaimed(t.tier)).length;
  const cos = cosmetics();
  const eq = equipped();
  return {
    title: "Starter Pass",
    content: [
      h("p.dim", `Every ${fmtN(PASS_XP)} XP unlocks a tier. Rewards are cosmetic: shards, Sendy emotes, avatar frames and map themes. Shards come only from playing; nothing here costs money.`),
      h("div.meter.meter-gold", h("div.meter-label", h("span", `Tier ${tier}/30`), h("b.meter-val", tier >= 30 ? "Complete" : `${intoTier}/${PASS_XP} XP`)), h("div.meter-track", h("i.meter-fill", { style: { width: `${tier >= 30 ? 100 : (100 * intoTier) / PASS_XP}%` } }))),
      claimable > 1 ? h("button.btn.btn-gold.btn-sm", { type: "button", "data-tip": `Claim all ${claimable} unlocked tiers at once`, onclick: async () => { await claimAllPass(); draw(); sheetOpen?.redraw(); } }, `🎁 Claim all ${claimable}`) : null,
      h(
        "div.pass-track",
        PASS.map((t) => {
          const open = t.tier <= tier;
          const claimed = passClaimed(t.tier);
          return h(
            `div.pass-tier${open ? ".open" : ""}${claimed ? ".claimed" : ""}${t.tier % 10 === 0 ? ".big" : ""}`,
            h("small", `Tier ${t.tier}`),
            h("span.pass-icon", claimed ? "✅" : open ? t.reward.icon : "🔒"),
            h("small", t.reward.text),
            open && !claimed
              ? h("button.btn.btn-gold.btn-sm", { type: "button", "data-tip": `Claim: ${t.reward.text}`, onclick: async () => { await claimPass(t.tier); draw(); sheetOpen?.redraw(); } }, "Claim")
              : null,
          );
        }),
      ),
      h("h3.sheet-sub", "Shard shop"),
      h("p.dim", `You have ${P.shards} 💎. Shards also pay for skipping time inside buildings and for re-rolling a daily quest.`),
      h(
        "div.pass-track",
        SHOP.filter((it) => !cos[it.kind].includes(it.id)).map((it) =>
          h(
            `div.pass-tier.open${P.shards < it.cost ? ".short" : ""}`,
            h("span.pass-icon", it.icon),
            h("small", it.text),
            h("button.btn.btn-gold.btn-sm", { type: "button", disabled: P.shards < it.cost || null, "data-tip": `Buy for ${it.cost} 💎`, title: P.shards < it.cost ? `Needs ${it.cost} 💎` : null, onclick: () => { if (buyCosmetic(it)) { draw(); sheetOpen?.redraw(); } } }, `${it.cost} 💎`),
          ),
        ),
      ),
      h("h3.sheet-sub", "Your look"),
      h("div.kicker", "Avatar frame"),
      h("div.row.wrap", cos.frames.map((f) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(eq.frame === f), "data-tip": `Wear the ${f} frame`, onclick: () => { equip("frame", f); draw(); sheetOpen?.redraw(); } }, f))),
      h("div.kicker", "Map theme"),
      h("div.row.wrap", cos.themes.map((f) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(eq.theme === f), "data-tip": `Paint the map ${f}`, onclick: () => { equip("theme", f); draw(); sheetOpen?.redraw(); } }, f))),
      h("div.kicker", "Sendy's emotes"),
      h("div.row.wrap", cos.emotes.map((f) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(eq.emote === f), "data-tip": `Sendy greets you with “${f}”`, onclick: () => { equip("emote", f); sheetOpen?.redraw(); } }, f))),
    ],
  };
}

function rankingSheet() {
  const rows = ranking();
  return {
    title: "Ranking",
    content: [
      h("p.dim", `Everyone scores the same way: one point for each move that went through, out of the last ${P.feed.length} the game recorded.`),
      h(
        "ol.rank",
        rows.map((r, i) => h(`li.rank-row${r.you ? ".you" : ""}`, h("span.rank-n", ["🥇", "🥈", "🥉"][i] ?? String(i + 1)), h("span.rank-face", r.emoji), h("b", r.name), h("span.spacer"), h("span.chip", r.score.toLocaleString("en-US")))),
      ),
    ],
  };
}

function readySheet() {
  const list = allBadges();
  return {
    title: "What's ready",
    content: [bellSection(), rhReady() ? h("h3.sheet-sub", "Around Sendy Universe") : null, readyList(list)],
  };
}
function readyList(list) {
  return list.length
      ? h(
          "div.stack",
          list.map((b) =>
            h(
              "div.ready-row",
              h("span.ready-icon", LOCATIONS[b.loc]?.emoji ?? "✨"),
              h("div", h("b", LOCATIONS[b.loc]?.name ?? b.loc), h("div.dim", b.text ?? `${b.count} ready`)),
              h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Go there", onclick: () => { closeSheet(); go(`loc/${b.loc}`); } }, "Go"),
            ),
          ),
        )
      : h("p.dim", "Nothing is waiting right now. Quests, training, locks and loans show up here when they are ready.");
}

function castSheet() {
  if (NET.testnet || NET.visitor) {
    return {
      title: "The cast",
      content: [
        h("p.dim", NET.visitor ? "On the shared practice world you are your own account. The cast are the game's characters: the server plays their side (a rival bids, a borrower takes your offer) once you're signed in with a Send ID." : "On the testnet you are your own wallet. The cast are the game's characters: the server plays their side (a rival bids, a borrower takes your offer) from their own testnet wallets."),
        h(
          "div.stack",
          CAST.map((c, i) => h(`div.cast-row${i === 0 ? ".on" : ""}`, { "data-tip": c.role }, h("span.cast-face", c.emoji), h("span", h("b", c.name()), C.accounts[i] && G.owner && C.accounts[i] === G.owner ? " 👑" : "", h("div.dim", i === 0 ? (walletless() ? `You: ✉️ ${rhName()} (no wallet)` : `You: ${short(me())}`) : `${c.role} · ${short(C.accounts[i])}`)))),
        ),
      ],
    };
  }
  return {
    title: "Play as",
    content: [
      h("p.dim", "Each character is one of the chain's built-in accounts. Only the diamond's owner can build and cut; play as the others to trade with yourself, and to watch the contracts refuse them."),
      h(
        "div.stack",
        CAST.map((c, i) =>
          h(
            `button.cast-row${i === P.player ? ".on" : ""}`,
            {
              type: "button",
              "data-tip": c.role,
              onclick: async () => {
                P.player = i;
                notePlayed(i);
                save();
                SFX.play("select");
                closeSheet();
                // a Send Town wallet session belongs to the old character's wallet: the new one signs in for itself
                if (RH.session.signedIn && RH.session.kind === "wallet" && String(RH.session.wallet).toLowerCase() !== String(me()).toLowerCase()) await rhSignOut().catch(() => {});
                else await rhRefresh().catch(() => {});
                await readMe(true).catch(() => {});
                refreshHud();
                reroute();
              },
            },
            h("span.cast-face", c.emoji),
            h("span", h("b", c.name()), C.accounts[i] && G.owner && C.accounts[i] === G.owner ? " 👑" : "", h("div.dim", c.role)),
          ),
        ),
      ),
    ],
  };
}

/** The chain you play on: the wallet, the faucets and the cast's pocket money on the testnet. */
function walletSheet() {
  if (NET.visitor) {
    return {
      title: "Shared practice world",
      content: [
        h("p", "You're playing the shared practice world: a copy of the Send world on the game server, with free play money. Nothing here is real, and anyone can see your moves. It runs on real time: no time machine."),
        refreshNotice(), // a planned world refresh (engine/refresh.js): the date, from a week ahead
        h("p.dim", `Your practice account (${short(me())}) lives in this browser: clearing its site data starts a new one${NET.email ? ". Sign up with email to keep it" : ""}.`),
        NET.testnetReady ? h("button.btn.btn-primary", { type: "button", "data-tip": "Play the Send world deployed on Robinhood Chain Testnet with your own wallet", onclick: () => switchNet("testnet") }, "🌐 Play on Robinhood testnet") : null,
      ],
    };
  }
  if (!NET.testnet) {
    return {
      title: "Practice chain",
      content: [
        h("p", "You're playing on the practice chain: a private copy of the Send world inside the game server on this Mac. Every account is unlocked, nothing costs real money, and the time machine skips the waits."),
        NET.testnetReady
          ? h("button.btn.btn-primary", { type: "button", "data-tip": "Play the Send world deployed on Robinhood Chain Testnet with your own wallet", onclick: () => switchNet("testnet") }, "🌐 Play on Robinhood testnet")
          : h("p.dim", "The Send world isn't on Robinhood Chain Testnet yet (npm run deploy:game-testnet puts it there)."),
      ],
    };
  }
  if (walletless()) {
    return {
      title: "Connect a wallet",
      content: [
        h("p", `You're playing Send Town with your email account ${rhName()}, and no wallet. Your Send Town taps are sent for you, so they work without one.`),
        h("p.dim", "Everything else in Sendy Universe (the Ledger Bank, heroes, markets, Rocket Pad…) moves test SEND, ETH or items from your own wallet, so it asks for one. Connect a wallet and you'll play as it; you can link it to your Send ID from your account."),
        connectButtons(),
        (NET.nets.includes("local") ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": NET.public ? "Play the shared practice world: no wallet needed, free play money" : "Play the same world on the practice chain on this Mac", onclick: () => switchNet("local") }, NET.public ? "🧪 Practice (no wallet needed)" : "🧪 Practice chain") : null),
      ],
    };
  }
  const body = h("div.stack", h("p.dim", "Reading your wallet…"));
  const faucet = P.world.contracts.SendFaucet;
  const token = P.world.contracts.MockSendToken;
  const fmt = (wei, d = 4) => fmtAmount(wei ?? 0n, 18, d);
  const draw = async () => {
    const [eth, send$, next, drip, castEth] = await Promise.all([
      ethBalance(me()).catch(() => null),
      call(token, "MockSendToken", "balanceOf", [me()]).catch(() => null),
      call(faucet, "SendFaucet", "nextDripAt", [me()]).catch(() => 0n),
      call(faucet, "SendFaucet", "dripAmount", []).catch(() => 0n),
      Promise.all(C.accounts.slice(1).map((a) => ethBalance(a).catch(() => null))),
    ]);
    const now = await pendingTime().catch(() => Math.floor(Date.now() / 1000)); // the chain's clock (nextDripAt is on it), not this computer's
    const wait = Number(next) > now ? Number(next) - now : 0;
    const link = explorerLink("address", me());
    const low = ethAmount(0.5); // the cast need about half a game ETH each for gas and their own moves
    body.replaceChildren(
      h("div.wallet-who", h("b", Wallet.info?.name ?? "Your wallet"), " ", link ? h("a", { href: link, target: "_blank", rel: "noopener", "data-tip": "Your account on the testnet explorer" }, short(me())) : short(me())),
      h("div.wallet-bals", h("span", { "data-tip": "Test ETH in your wallet: it pays for gas, and for ETH you put in the ledger" }, "Ξ ", h("b", eth == null ? "—" : fmt(eth, 5)), " test ETH"), h("span", { "data-tip": "Stand-in $SEND in your wallet (outside the diamond)" }, "🪙 ", h("b", send$ == null ? "—" : fmt(send$, 0)), " test $SEND")),
      h("h4", "Get test money"),
      h(
        "a.btn.btn-ghost",
        { href: NET.faucet, target: "_blank", rel: "noopener", "data-tip": "Robinhood's testnet faucet: it asks you to prove you're human, then sends test ETH to the address you paste" },
        "🚰 Get test ETH (Robinhood faucet) ↗",
      ),
      h(
        "button.btn.btn-primary",
        {
          type: "button",
          disabled: wait > 0 || null,
          "data-tip": wait > 0 ? `SendFaucet.drip: once a day. Next in ${Math.ceil(wait / 3600)} h` : `SendFaucet.drip: ${fmt(drip, 0)} stand-in $SEND to your wallet, once a day`,
          onclick: () => act("Took test $SEND from the faucet", () => send({ from: me(), to: faucet, contract: "SendFaucet", fn: "drip", label: "🚰 SendFaucet.drip" }), { xp: 5 }).then(draw),
        },
        wait > 0 ? `🪙 Next $SEND in ${Math.ceil(wait / 3600)} h` : `🪙 Get ${fmt(drip, 0)} test $SEND`,
      ),
      h("h4", "The cast's pocket money"),
      h("p.dim", "The server signs the cast's moves from their own testnet wallets. If one runs low on test ETH, tip them a little from yours."),
      h(
        "div.stack",
        CAST.slice(1).map((c, j) => {
          const bal = castEth[j];
          return h(
            "div.wallet-cast",
            h("span", c.emoji, " ", h("b", c.name()), " ", h("small.dim", bal == null ? "—" : `${fmt(bal, 5)} ETH`)),
            bal != null && bal < low
              ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Send ${c.name()} ${fmt(ethAmount(2), 4)} test ETH from your wallet`, onclick: () => act(`Tipped ${c.name()}`, () => send({ from: me(), to: C.accounts[j + 1], data: "0x", value: ethAmount(2), label: `Tip ${c.name()} test ETH` }), {}).then(draw) }, "Tip")
              : null,
          );
        }),
      ),
      h(
        "div.row",
        (NET.nets.includes("local") ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": NET.public ? "Play the shared practice world: no wallet needed, free play money" : "Play the same world on the practice chain on this Mac", onclick: () => switchNet("local") }, NET.public ? "🧪 Practice (no wallet needed)" : "🧪 Practice chain") : null),
        h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Disconnect this wallet (each account is its own player)", onclick: () => (Wallet.forget(), location.reload()) }, "Disconnect"),
      ),
    );
  };
  draw();
  return { title: "Your wallet", content: [body], redraw: draw };
}

// "Confirm in your wallet": shown while the wallet's pop-up waits for the player
const walletWait = h("div.wallet-wait", { role: "status", "aria-live": "polite" }, "👛 Confirm in your wallet…");
addEventListener("forge:wallet", (e) => {
  if (!walletWait.isConnected) document.body.append(walletWait);
  walletWait.classList.toggle("on", e.detail?.phase === "asking");
});

/** Settings → Graphics: your aura, on or off (a switch that follows L as it's pressed). */
function auraSwitch(s) {
  const box = h("input", {
    type: "checkbox",
    role: "switch",
    checked: s.aura !== false,
    "data-tip": "Your Sendling's glow after dark (or anywhere dark), and its light on the ground, buildings and players round you. Off, the others see it off too. L (or a gamepad's Back) switches it any time",
    onchange: (e) => {
      s.aura = e.target.checked;
      save();
      dispatchEvent(new Event("meta:aura"));
      toast(e.target.checked ? "✨ Aura on" : "Aura off");
    },
  });
  const follow = () => (box.isConnected ? (box.checked = s.aura !== false) : removeEventListener("meta:aura", follow));
  addEventListener("meta:aura", follow);
  return h("label.check", box, " Your aura (L)");
}

function settings() {
  const s = P.settings;
  const name = h("input", { value: P.name, maxlength: 24, "aria-label": "Your name", placeholder: DEFAULT_NAME }); // (empty: what you are called until you choose)
  // the camera: free (follow and orbit), third person over the shoulder, first person; V cycles them (js/meta/camera.js)
  const VIEW_OPTS = [
    ["third", "Free camera", "The camera follows you and can orbit all the way around, overhead to underneath. Lock-on and auto-aim do the aiming."],
    ["shoulder", "Third person", "Over your shoulder, with a crosshair in the middle: click to look with the mouse (Esc lets go). Everything you aim goes where the crosshair points. V switches this too."],
    ["first", "First person", "Look through your own eyes, with a crosshair in the middle: click to look with the mouse (Esc lets go). V switches this too."],
  ];
  const viewBtns = VIEW_OPTS.map(([v, text, tip]) => {
    const b = h("button", { type: "button", "data-tip": tip }, text);
    b.onclick = () => { s.view = v; save(); toast(text); paintView(); };
    return b;
  });
  const [third, shoulder, first] = viewBtns;
  const paintView = () =>
    viewBtns.forEach((b, i) => {
      const on = (VIEW_OPTS.some(([v]) => v === s.view) ? s.view : "third") === VIEW_OPTS[i][0];
      b.className = `btn btn-sm ${on ? "btn-primary" : "btn-ghost"}`;
      b.setAttribute("aria-pressed", String(on));
    });
  paintView();
  // the crosshair in the aiming views (meta/crosshair.js): shape, colour, size, thickness, opacity and the dark outline,
  // previewed over snow, the night and a target. P.settings.xhair (none: the game's own); every change draws the
  // previews and the world's crosshair at once ("meta:crosshair"), and a finished pick saves
  let xh = tidyXhair(s.xhair);
  const marks = [];
  const tile = (kind, label) => {
    const mark = h(`span.xh-mark${kind === "hot" ? ".hot" : ""}`);
    marks.push(mark);
    return h("figure.xh-tile", h(`div.xh-scene.xh-${kind}`, mark), h("figcaption", label));
  };
  const xhPreview = h("div.xh-preview", { role: "group", "aria-label": "Crosshair preview" }, tile("snow", "On snow"), tile("night", "At night"), tile("hot", "On a target"));
  const shapeBtns = SHAPES.map(([id, name, tip]) =>
    h("button", { type: "button", "data-tip": tip, onclick: () => setXh({ shape: id }, true) }, h("span.xh-ico", { html: xhairSvg({ shape: id, size: 18, thick: 2 }, { mono: true }) }), name),
  );
  const pick = colorInput({ value: xh.color, label: "Crosshair color", tip: "Any color: the wheel, its brightness or a hex code" });
  pick.addEventListener("input", () => setXh({ color: pick.value }, false));
  pick.addEventListener("change", () => setXh({ color: pick.value }, true));
  const swatchBtns = XHAIR_SWATCHES.map(([c, name]) =>
    h("button.cpick-q", { type: "button", style: { "--c": c }, "aria-label": `Crosshair color: ${name}`, "data-tip": `${name} (${c})`, onclick: () => setXh({ color: c }, true) }),
  );
  const range = (key, label, fmt, tip) => {
    const [min, max, step] = XHAIR_RANGE[key];
    const out = h("b.xh-val");
    const input = h("input", { type: "range", min, max, step, "data-tip": tip, oninput: (e) => setXh({ [key]: Number(e.target.value) }, false), onchange: (e) => setXh({ [key]: Number(e.target.value) }, true) });
    const paint = () => {
      input.value = String(xh[key]);
      out.textContent = fmt(xh[key]);
    };
    return { el: h("label.field", h("span", label, " ", out), input), paint };
  };
  const xhRanges = [
    range("size", "Size", (v) => `${v} px`, "How big the crosshair is, across"),
    range("thick", "Thickness", (v) => `${v} px`, "How thick its lines and ring are"),
    range("alpha", "Opacity", (v) => `${Math.round(v * 100)}%`, "How solid it is: lower lets the world show through"),
  ];
  const outline = h("input", { type: "checkbox", "data-tip": "A thin dark edge round every line, so it reads over snow and sky as well as at night", onchange: (e) => setXh({ outline: e.target.checked }, true) });
  const paintXh = () => {
    marks.forEach((m) => paintXhair(m, xh));
    shapeBtns.forEach((b, i) => {
      const on = SHAPES[i][0] === xh.shape;
      b.className = `btn btn-sm ${on ? "btn-primary" : "btn-ghost"}`;
      b.setAttribute("aria-pressed", String(on));
    });
    swatchBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(XHAIR_SWATCHES[i][0] === xh.color)));
    if (pick.value !== xh.color) pick.value = xh.color;
    xhRanges.forEach((r) => r.paint());
    outline.checked = xh.outline;
  };
  const setXh = (patch, done, say) => {
    xh = storeXhair(s, { ...xh, ...patch });
    paintXh();
    dispatchEvent(new Event("meta:crosshair"));
    if (done) save();
    if (say) toast(say);
  };
  paintXh();
  // graphics: the quality level and the render distance (meta/view.js), applied to the 3D world as soon as they change
  const LEVEL_NAMES = ["", "Low", "Medium", "High", "Ultra"];
  const gfxNow = h("p.dim.gfx-now", { "aria-live": "polite" });
  const paintNow = () => {
    const e = window.meta?.engine, L = e?.look;
    // Auto: how much of the screen's own resolution the lag handler draws now, and what it has turned down
    const off = L ? [L.shadow < 1 && (L.shadow ? "softer shadows" : "no shadows"), !L.bloom && "no glow", L.grass < 1 && "less grass", L.dist < 1 && "a shorter view", L.slower > 1 && "every other frame of your fast screen"].filter(Boolean) : [];
    const auto = L ? ` (Auto: ${Math.round(L.scale * 100)}% of your screen's resolution${off.length ? `, ${off.join(", ")}` : ""}, from how smoothly it runs)` : "";
    gfxNow.textContent = e ? `Drawing at ${LEVEL_NAMES[e.level] ?? "High"}${auto} · render distance ${({ low: "Low", medium: "Medium", high: "High", ultra: "Ultra" })[s.dist ?? "high"]} · ${PERF.cap ? `capped at ${PERF.cap} FPS` : "unlimited FPS"}.` : "These apply in the 3D world.";
  };
  const choice = (key, def, label, opts) => {
    const btns = opts.map(([v, text, tip]) => h("button", { type: "button", "data-tip": tip }, text));
    const paint = () =>
      btns.forEach((b, i) => {
        const on = (s[key] ?? def) === opts[i][0];
        b.className = `btn btn-sm ${on ? "btn-primary" : "btn-ghost"}`;
        b.setAttribute("aria-pressed", String(on));
      });
    btns.forEach((b, i) => (b.onclick = () => {
      s[key] = opts[i][0];
      save();
      paint();
      dispatchEvent(new Event("meta:graphics"));
      toast(`${label}: ${opts[i][1]}`);
      setTimeout(paintNow, 50);
    }));
    paint();
    return h("div.row.gfx-row", { role: "group", "aria-label": label }, ...btns);
  };
  const quality = choice("gfx", "auto", "Graphics", [
    ["auto", "Auto", "The sharpest, fullest and smoothest picture your device can hold. When it can't keep up, Auto takes away what you'd miss least, and brings it back when there's room"],
    ["low", "Low", "No shadows or glow: the fastest, for older phones and laptops"],
    ["medium", "Medium", "Shadows and glow at standard sharpness"],
    ["high", "High", "A sharper picture and finer shadows"],
    ["ultra", "Ultra", "The sharpest picture (up to twice the pixels), the finest shadows, 8× anti-aliasing: for strong computers"],
  ]);
  const distance = choice("dist", "high", "Render distance", [
    ["low", "Low", "Trees, grass, buildings and other players drawn about half as far, in thicker haze: the biggest help against lag"],
    ["medium", "Medium", "Drawn three quarters as far"],
    ["high", "High", "The full distance (the game's own)"],
    ["ultra", "Ultra", "Drawn 1.6 times as far, the haze thinned: for strong computers"],
  ]);
  // the frame rate (js/meta/perf.js, kept in this browser): the cap and the counter, in the other lands too
  const capBtns = CAPS.map((c) => h("button", { type: "button", "data-tip": c ? `Never more than ${c} frames a second (saves battery and heat)` : "As many frames a second as your screen shows (the default)" }, c ? String(c) : "Unlimited"));
  const paintCap = () =>
    capBtns.forEach((b, i) => {
      const on = PERF.cap === CAPS[i];
      b.className = `btn btn-sm ${on ? "btn-primary" : "btn-ghost"}`;
      b.setAttribute("aria-pressed", String(on));
    });
  capBtns.forEach((b, i) => (b.onclick = () => {
    setPerf({ cap: CAPS[i] });
    paintCap();
    paintNow();
    toast(CAPS[i] ? `Frame rate capped at ${CAPS[i]} FPS` : "Frame rate: unlimited");
  }));
  paintCap();
  const fpsCap = h("div.row.gfx-row", { role: "group", "aria-label": "FPS cap" }, ...capBtns);
  paintNow();
  return {
    title: "Settings",
    wide: true,
    content: [
      tabSections(h(
        "div.stack",
        h("label.field", "Your name", name, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Saves your name", onclick: () => { P.name = name.value.trim() || DEFAULT_NAME; nameCast(); save(); draw(); toast("Name saved"); } }, "Save")),
        h("h3.sheet-sub", "Party invites"),
        h("p.dim", "Who can invite you into a game's party (Send Golf, Send Sports, Send Racing, Send Skiing, Send Royale, the Colosseum)."),
        inviteModeControl(),
        h("h3.sheet-sub", "Camera"),
        h("p.dim", "Free: drag orbits all the way around you. Third person sits over your shoulder and first person looks through your eyes, each with a crosshair in the middle that everything you aim follows. V switches between them."),
        h("div.row", third, shoulder, first),
        h("h3.sheet-sub", "Crosshair"),
        h("p.dim", "Your crosshair in Third person and First person, in every world and land: any color, shape and size. It saves with your settings, so your Send ID takes it to every device."),
        xhPreview,
        h("div.gfx-field", h("span", "Shape"), h("div.row.gfx-row.xh-shapes", { role: "group", "aria-label": "Crosshair shape" }, ...shapeBtns)),
        h("div.gfx-field", h("span", "Color"), h("div.xh-colour", pick, h("div.cpick-quick", { role: "group", "aria-label": "Quick crosshair colors" }, ...swatchBtns))),
        ...xhRanges.map((r) => r.el),
        h("label.check", outline, " Dark outline"),
        h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Back to the game's own: a lime ring round a white dot", onclick: () => setXh(XHAIR_DEFAULT, true, "Crosshair: the game's own") }, "↺ The game's own crosshair"),
        h("h3.sheet-sub", "Graphics"),
        h("p.dim", "Auto keeps the game smooth by itself, on any device. Pick a level to fix the sharpness, shadows and glow yourself; render distance sets how far the world is drawn."),
        h("div.gfx-field", h("span", "Quality"), quality),
        h("div.gfx-field", h("span", "Render distance"), distance),
        h("div.gfx-field", h("span", "FPS cap"), fpsCap),
        h(
          "label.check",
          h("input", { type: "checkbox", checked: PERF.fps, "data-tip": "A small frames-a-second counter at the top of the 3D world and the other lands", onchange: (e) => { setPerf({ fps: e.target.checked }); toast(e.target.checked ? "FPS counter on" : "FPS counter off"); } }),
          " Show FPS",
        ),
        // your aura in the dark (meta/aura.js): its glow and its light on the world near you; L (the gamepad's Back)
        // switches it too, and the box follows (the others see it off as well: social/link.js)
        auraSwitch(s),
        gfxNow,
        // VR (js/vr/): the way in, and how it feels
        h("h3.sheet-sub", "VR view"),
        vrSettings(),
        h("h3.sheet-sub", "Sound and motion"),
        h("p.dim", "The music is a calm, meditative zen garden score composed as you play, never the same twice: koto, shamisen and shakuhachi over quiet strings, low horns, woodwind and harp, on a slow, soft downbeat. It follows the place, the time of day and the fight, and answers what you do; its key moves through chakra-inspired notes from the root (C) to the crown (B), about four minutes each. Game sounds are everything else: your moves, the world around you and other players. The 🔊 on every page has these same switches, and they follow your Send ID."),
        audioControls(), // 🎵 Music (and the binaural beat), 🔊 Game sounds, 🔇 Mute all: engine/audiobtn.js
        h(
          "label.check",
          h("input", { type: "checkbox", checked: s.sound3d !== false, "data-tip": "Every sound in the world comes from where it is: left, right, ahead, behind, near or far (best with headphones)", onchange: (e) => { s.sound3d = e.target.checked; setSpace(s.sound3d); save(); } }),
          " 3D sound",
        ),
        h(
          "label.check",
          h("input", { type: "checkbox", checked: s.motion, "data-tip": "Ambient motion, particles and animated music", onchange: (e) => { s.motion = e.target.checked; document.documentElement.classList.toggle("motion-off", !s.motion); save(); } }),
          " Motion and ambience",
        ),
        // the weather in Sendy Universe (meta/weather/): the real weather where you play, or the game's own
        h("h3.sheet-sub", "Weather"),
        h(
          "label.check",
          h("input", {
            type: "checkbox",
            checked: s.weatherLocal !== false,
            "data-tip": "Sendy Universe's sky follows the real weather where you play (a rough area of about 20 km); off, it plays the game's own weather",
            onchange: (e) => {
              s.weatherLocal = e.target.checked;
              save();
              dispatchEvent(new Event("meta:weather"));
              toast(e.target.checked ? "Weather: from where you play" : "Weather: the game's own");
            },
          }),
          " Weather from where I play",
        ),
        h(
          "label.check",
          h("input", {
            type: "checkbox",
            checked: s.weatherDevice === true,
            "data-tip": "Asks your browser for this device's location once in a while, rounded to about 20 km before it leaves the page and never kept",
            onchange: (e) => {
              s.weatherDevice = e.target.checked;
              if (e.target.checked) s.weatherLocal = true;
              save();
              dispatchEvent(new Event("meta:weather"));
              toast(e.target.checked ? "Weather: this device's area (your browser will ask)" : "Weather: your connection's rough area");
            },
          }),
          " Use this device's location (closer weather)",
        ),
        h("p.dim", "Rain, snow, fog, storms, wind or sunshine come to Sendy Universe's clouds as they are where you play, and each weather gives a cloud bounce its own quirk. The game server looks the weather up for a rough area (about 20 km) from your connection's region or your time zone, and keeps none of it; this device's location is used only if you tick it, rounded before it leaves your browser. Weather data: MET Norway."),
        h("h3.sheet-sub", "Controls"),
        // riding in Third or First person: the view eases back to straight ahead after you look round (meta/ridecam.js)
        h(
          "label.check",
          h("input", {
            type: "checkbox",
            checked: s.rideCentre !== false,
            "data-tip": "On a ride in Third or First person, the view drifts back to straight ahead a moment after you stop looking round",
            onchange: (e) => {
              s.rideCentre = e.target.checked;
              save();
              toast(e.target.checked ? "Riding: the view re-centers" : "Riding: the view stays where you look");
            },
          }),
          " Re-center view when riding",
        ),
        h(
          "label.field",
          "Return speed",
          h("input", {
            type: "range",
            min: 1,
            max: 10,
            step: 1,
            value: String(s.rideReturn ?? 5),
            "data-tip": "How quickly the riding view drifts back to straight ahead: 1 lazy, 10 quick",
            oninput: (e) => {
              s.rideReturn = Number(e.target.value);
              save();
            },
          }),
        ),
        h(
          "dl.keys",
          [["Tab · Esc", "The Menu: every place and feature (Esc also closes and goes back)"], ["M", "The places (the classic map there)"], ["J", "Journal"], ["Q", "Go to the current objective"], ["WASD · arrows", "Walk in the 3D world; look around the classic map"], ["Drag", "Orbit the camera all the way around you"], ["V", "The camera: free, third person over the shoulder, or first person (also under Camera in Settings); in the last two a crosshair aims everything, and a click lets the mouse look (Esc lets go)"], ["Shift", "Run; flying, blast off (a kick of speed up to 20 m/s)"], ["W W", "Double-tap forward for nitro, faster than anything: flying, it lasts till you stop and lights again any time; on foot, 3 seconds, then 5 to recharge (the ⚡ gauge shows when; on a road it lasts as long as you stay on it); on skis, a board, a jet ski, a snowmobile, a motorbike or a mountain bike it lights the Send rocket (⚡ on a phone, RB on a gamepad; never in a timed run)"], ["A A · D D", "Double-tap left or right for a quick dodge that way: a burst to the side with a barrel roll, on foot, in the air or flying (in the Kingdom Realm, the Colosseum and the Sendlands, the dodge roll with its moment of invulnerability); on a ride or skis A and D steer as ever"], ["Space", "Jump, again in the air for a double jump; with S held, a ground-pound"], ["Space Space", "Double-tap to fly like a rocket: hold Space to climb, Shift to blast off; let go of everything and you sink gently; double-tap again to stop and float down (landings never hurt)"], ["C", "In the air, a ground-pound (flying, S or ↓ dives and ⤓ or gamepad B comes straight down)"], ["E · Enter", "Go in, talk, or press what the prompt names (a quirk, a button); hold it where the prompt says (a beach ball: hold to pick it up, tap to kick or throw)"], ["/", "The chat: type a line, Enter sends; /ignore #12 stops showing you Send ID #12's lines (/unignore #12 brings them back); /report #12 tells the moderators about them (or press the 🚩 on their line)"], ["T", "Hide the chat, or bring it back"], ["1–6", "Emotes: wave, dance, cheer, gm, WAGMI, sit"], ["H", "The key hints over the world, for a few seconds"], ["P", "Photo mode in the 3D world"], ["🌊", "In the sea: WASD swims (Shift faster), Space held swims up and a tap at the surface hops out (twice: rocket flight), S or ↓ dives forward and down, C held dives straight down, W W is a torpedo dash; swim into an island's edge (or press Space facing it) to climb out"], ["🚤 🛷 🏍️ 🚵", "Rides: E gets on a jet ski, a snowmobile, a motorbike or a mountain bike, and E again steps off (on a ride E only ever steps off: with a bike on a lift's loading spot, F takes you both up). W throttle (or pedal), S brake, A/D steer or lean, Space jumps a bump. In the air, on all of them (and an ATV), the turning is yours: A/D spin, W a backflip and S a front flip (the throttle held on from the ground only lifts the nose: press again to flip), Z/X roll (or hold C and steer), C held is a seat grab; nothing turns by itself, and you land as you're lined up"],
            ["⛷️", "Skis and boards (the Sendy Ski Resort): A/D carve, W tuck, S brake, Space hops (three times: fly), in the air spin and flip, C held grabs; the Lodge's How to ski has the rest"],
            ["🚀", "Launch pads: stand on one through 3… 2… 1… Send It! (step off or jump to stop it)"], ["+ / −", "Zoom the classic map"], ["🎮", "A gamepad works too: in the 3D world the left stick walks (full tilt runs), the right looks, A jumps (double-tap to fly, hold to climb), B pounds (flying, hold to come down), RB or a double flick of the stick forward is nitro, X goes in, Y the objective, Start is the Menu; in the sea A swims up and B dives; on pages the stick moves between buttons, A presses, B goes back"]].map(([k, v]) => [h("dt", h("kbd", k)), h("dd", v)]),
        ),
        h("h3.sheet-sub", "The world"),
        // the front door (it was a switch under the Menu's list): where Sendy Universe opens, the 3D world or the classic map
        h(
          "div.row.wrap",
          { role: "group", "aria-label": "Front door" },
          h("span.dim", "Front door:"),
          h("button.chip.btnlike", { type: "button", "aria-pressed": String(frontDoor() === "world"), disabled: !webgl2() || null, title: webgl2() ? null : "This browser can't draw the 3D world (no WebGL2)", "data-tip": "Walk Sendy's 3D world", onclick: () => (setFrontDoor("world"), closeSheet(), go("world")) }, "🌐 3D world"),
          h("button.chip.btnlike", { type: "button", "aria-pressed": String(frontDoor() !== "world"), "data-tip": "The same world from above: a 2D map you click through", onclick: () => (setFrontDoor("map"), closeSheet(), go("map")) }, "🗺️ Classic map"),
        ),
        h("p.dim", NET.testnet ? "Sendy Universe runs on Robinhood Chain Testnet: test tokens, never real money. Your progress is saved on the game server. The Chronicle lists everything that has happened there." : NET.public ? "A shared practice world: free play money, nothing here is real. Your progress is kept with your account." : "Your private chain and this save live in the game server's folder. The Chronicle has the time machine and the reset."),
        h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Go to the Chronicle", onclick: () => { closeSheet(); go("loc/chronicle/bench"); } }, "🕰️ Open the Chronicle"),
      )),
    ],
  };
}

// Settings is long (eight sections), so it shows one section at a time: a list of the sections (tabs) beside the
// one that is open, on a card wide enough that nothing in a section runs off it. The stack is still written flat (a
// heading, then its controls); what comes before the first heading is the "You" section. The section last open is
// kept in this browser, and through the sheet's own redraws.
const SET_TAB_KEY = "sendy.settings.tab";
let setTab = null;
let hintN = 0;
function tabSections(stack, first = "You") {
  // a checkbox's explanation goes on the page under its name: it was only in the box's hover tip, which a touch screen
  // and a keyboard never show (the tip stays for a mouse)
  for (const lab of stack.querySelectorAll("label.check")) {
    const box = lab.querySelector("input[data-tip]");
    if (!box || lab.querySelector(".check-hint")) continue;
    const id = `set-hint-${++hintN}`;
    lab.append(h("small.check-hint", { id }, box.dataset.tip));
    box.setAttribute("aria-describedby", id);
  }
  let groups = [{ name: first, kids: [] }];
  for (const el of [...stack.children]) {
    if (el.matches("h3.sheet-sub")) groups.push({ name: el.textContent.trim(), kids: [] });
    else groups.at(-1).kids.push(el);
  }
  groups = groups.filter((g) => g.kids.length);
  if (setTab == null) {
    try {
      setTab = localStorage.getItem(SET_TAB_KEY);
    } catch {}
  }
  if (!groups.some((g) => g.name === setTab)) setTab = groups[0].name;
  const tabEls = groups.map((g, i) => h("button.set-tab", { type: "button", role: "tab", id: `set-tab-${i}`, "aria-controls": `set-panel-${i}`, "data-tip": `Settings: ${g.name}`, onclick: () => select(i, false) }, g.name));
  const panels = groups.map((g, i) => h("div.set-panel.stack", { role: "tabpanel", id: `set-panel-${i}`, "aria-labelledby": `set-tab-${i}` }, ...g.kids));
  function select(i, focus) {
    setTab = groups[i].name;
    try {
      localStorage.setItem(SET_TAB_KEY, setTab);
    } catch {}
    paint();
    if (focus) tabEls[i].focus();
  }
  function paint() {
    groups.forEach((g, i) => {
      const on = g.name === setTab;
      tabEls[i].setAttribute("aria-selected", String(on));
      tabEls[i].tabIndex = on ? 0 : -1;
      panels[i].hidden = !on;
    });
  }
  paint();
  const list = h("div.set-tabs", { role: "tablist", "aria-label": "Settings sections" }, ...tabEls);
  // the arrow keys walk the list, Home and End jump to its ends (the tabs pattern)
  list.addEventListener("keydown", (e) => {
    const i = tabEls.indexOf(document.activeElement);
    if (i < 0) return;
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: groups.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    select((to + groups.length) % groups.length, true);
  });
  return h("div.set-wrap", list, h("div.set-panels", ...panels));
}
