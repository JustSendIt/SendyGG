// Game UI components every location's Play tab builds from, so the whole
// realm looks and feels like one game: station cards, verbs (the action
// buttons, with their sound and juice), meters, live countdowns, a stage for
// animations, speech bubbles and reward rows.
import { NET, onTx, pendingTime } from "../chain.js";
import { CAST, act, me } from "../game.js";
import { SFX } from "../sfx.js";
import { confetti, h } from "../ui.js";
import { burst, flyTo, floatText, pulse } from "./juice.js";
import { ownerOnlyHere } from "./meta.js";
import { answered, cheer, failNote, pressed } from "./placekit.js";

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});
function celebrate(label = "") {
  confetti(innerWidth / 2, innerHeight / 3);
  Music?.sting("victory");
  cheer({ kind: "win", title: "You did it!", sub: label, tier: "small" }); // (Sendy pops in at the edge: engine/celebrate.js)
}

/** A card for one thing to do in a building. */
export function station({ icon = "✨", title, desc = "", tags = [], timer = null, locked = null, actions = [], children = [], wide = false, glow = false } = {}) {
  return h(
    `section.station${wide ? ".station-wide" : ""}${glow ? ".station-glow" : ""}${locked ? ".station-locked" : ""}`,
    h(
      "div.station-head",
      h("div.station-icon", { "aria-hidden": "true", html: String(icon).startsWith("<") ? icon : null }, String(icon).startsWith("<") ? null : icon),
      h("div.station-titles", h("h3.station-title.display", title), desc ? h("p.station-desc", desc) : null),
    ),
    tags.length ? h("div.station-tags", tags.filter(Boolean).map((t) => h(`span.chip${t.kind ? "." + t.kind : ""}`, t.tip ? { "data-tip": t.tip } : {}, t.text))) : null,
    timer,
    children,
    locked ? h("p.station-lock", "🔒 ", locked) : null,
    actions.length ? h("div.station-actions", actions.filter(Boolean)) : null,
  );
}

/**
 * The game's action button. run() does the chain work (sendAs …); the verb
 * wraps it in act() for toasts, XP, quests and the Codex, then plays juice:
 *   fx: "coins" | "gems" | "sparks" | "confetti" | "magic" | "smoke" | null
 *   fly: { icon, to } flies icons from the button to a HUD element (e.g. "#hud-send")
 *   float: text or (result) => text, floated above the button
 *   win: true, or (result) => boolean for a win that depends on the result (confetti + fanfare)
 *   fn: "Facet.function" — tagged on the button for the tutorial spotlight
 *   step: a campaign step id (or several) the story's "Go" should point at this button for
 *   local: true for a time-machine verb; it is hidden on the testnet, which runs on real time
 */
export function verb(label, tip, run, o = {}) {
  const b = h(
    `button.btn.verb.btn-${o.kind ?? "primary"}${o.big ? ".verb-big" : ""}`,
    { type: "button", "data-tip": tip, "data-fn": o.fn ? [o.fn].flat().join(" ") : null, "data-step": o.step ? [o.step].flat().join(" ") : null, disabled: o.disabled || null },
    o.icon ? h("span.verb-icon", { "aria-hidden": "true" }, o.icon) : null,
    h("span.verb-label", label),
    o.sub ? h("small.verb-sub", o.sub) : null,
  );
  // a verb that can't be pressed says why: a native title, and the words beside it (engine/placekit.js tellWhy)
  if (o.disabled) {
    b.title = o.why ?? tip;
    if (o.why) b.dataset.why = o.why;
  }
  // a time-machine verb: the testnet runs on real time, so it isn't there
  if (o.local && !NET.timeMachine) {
    b.hidden = true;
    return b;
  }
  // someone else's function (the diamond's owner's, a role the player lacks): not there on a shared world, and nobody's
  // past the Playground (meta.js)
  if (o.fn && [o.fn].flat().every(ownerOnlyHere)) {
    b.hidden = true;
    b.dataset.ownerFn = "";
    return b;
  }
  b.addEventListener("pointerenter", () => SFX.play("hover"));
  b.addEventListener("click", async () => {
    if (b.classList.contains("busy")) return;
    b.classList.add("busy");
    const mark = pressed(b); // the numbers on show before the move, for its before → after
    const r = await act(o.done ?? label, run, { near: b, xp: o.xp, quest: o.quest, questAmount: o.questAmount, feature: o.feature, win: o.win === true, sound: o.sound, okText: o.okText, expectRevert: o.expectRevert, revertText: o.revertText, onFail: (f) => failNote(b, f) });
    const ok = r !== null && r !== undefined;
    // after a move the place redraws, sometimes seconds later: until then a second press would repeat it
    if (ok) settled(b).then(() => (b.classList.remove("busy"), answered(b, mark, true)));
    else b.classList.remove("busy"), answered(b, mark, false);
    if (ok) {
      if (typeof o.win === "function" && o.win(r)) celebrate(typeof (o.done ?? label) === "string" ? (o.done ?? label) : ""); // a win that depends on what happened
      if (o.fx) burst(b, { kind: o.fx, count: o.fxCount ?? 26 });
      else if (!o.fly && b.isConnected) burst(b, { kind: "sparks", count: 9 }); // every move that worked answers with a little light
      pulse(b);
      if (o.fly) flyTo(b, o.fly.to, { icon: o.fly.icon ?? "🪙", count: o.fly.count ?? 8 });
      if (o.float) floatText(b, typeof o.float === "function" ? o.float(r) : o.float, { kind: o.floatKind ?? "gain" });
      o.after?.(r, b);
    }
  });
  return b;
}

/** Resolves once the page around button b has redrawn after a move (b gone, or its part quiet for 250 ms), or after 3 s. */
function settled(b) {
  return new Promise((done) => {
    const root = b.closest(".scene-body") ?? b.parentElement;
    if (!root) return done();
    let quiet = 0;
    const end = () => (clearTimeout(cap), clearTimeout(quiet), mo.disconnect(), done());
    const cap = setTimeout(end, 3000);
    const mo = new MutationObserver(() => {
      if (!b.isConnected) return end();
      clearTimeout(quiet);
      quiet = setTimeout(end, 250);
    });
    mo.observe(root, { childList: true, subtree: true });
  });
}

/** A labelled bar: kind hp | mp | xp | gold | green | ice | red. */
export function meter({ label, value = 0, max = 100, kind = "green", text = null, icon = null, tip = null } = {}) {
  const v = Number(value);
  const m = Number(max);
  const pct = m > 0 ? Math.max(0, Math.min(100, (100 * v) / m)) : 0;
  return h(
    `div.meter.meter-${kind}`,
    tip ? { "data-tip": tip } : {},
    h("div.meter-label", icon ? h("span.meter-icon", icon) : null, h("span", label), h("b.meter-val", text ?? `${Math.round(v).toLocaleString("en-US")} / ${Math.round(m).toLocaleString("en-US")}`)),
    h("div.meter-track", h("i.meter-fill", { style: { width: `${pct}%` } })),
  );
}

let chainClock = { t: 0, at: 0 };
let clockGen = 0; // bumped by every move: a read that started before one is stale
let clockRead = null; // one read at a time, however many countdowns ask
onTx(() => ((chainClock.at = 0), clockGen++)); // a transaction or a time-machine jump moves the clock
async function chainNow() {
  if (!chainClock.at || Date.now() - chainClock.at > 5000) {
    const gen = clockGen;
    clockRead ??= pendingTime()
      .then((t) => {
        if (gen === clockGen) chainClock = { t, at: Date.now() };
      })
      .finally(() => (clockRead = null));
    await clockRead.catch(() => {});
  }
  return chainClock.t + (Date.now() - (chainClock.at || Date.now())) / 1000;
}

/**
 * A live countdown to a chain timestamp ("Ready in 3m 12s" → "Ready!"),
 * against the chain's clock (the time machine moves it). onReady runs once.
 */
export function countdown(until, { prefix = "Ready in", ready = "Ready!", onReady, tip = null } = {}) {
  const el = h("span.countdown.chip", tip ? { "data-tip": tip } : {}, "…");
  el._cd = { until: Number(until), prefix, ready, onReady, fired: false, last: -1, seen: false };
  counters.add(el);
  if (!ticker) ticker = setInterval(tickCountdowns, 250);
  queueMicrotask(tickCountdowns);
  return el;
}

const counters = new Set();
let ticker = 0;
async function tickCountdowns() {
  const now = await chainNow();
  for (const el of counters) {
    const c = el._cd;
    if (!el.isConnected) {
      if (c.seen) counters.delete(el); // shown once and gone: done
      continue;
    }
    const left = Math.ceil(c.until - now);
    if (!c.seen && left <= 0) c.fired = true; // already past when drawn: shows "ready", rings nothing
    c.seen = true;
    if (left === c.last) continue;
    c.last = left;
    if (left <= 0) {
      el.textContent = c.ready;
      el.classList.add("is-ready");
      if (!c.fired) {
        c.fired = true;
        SFX.play("notify");
        c.onReady?.();
      }
    } else {
      el.classList.remove("is-ready");
      el.textContent = `${c.prefix} ${fmtLeft(left)}`;
    }
  }
  if (!counters.size) {
    clearInterval(ticker);
    ticker = 0;
  }
}
export const fmtLeft = (s) => (s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

/** A box for animations (fights, reveals, pours) with helpers for points inside it. */
export function stage({ height = 220, cls = "" } = {}) {
  const el = h(`div.stage-box${cls ? "." + cls : ""}`, { style: { minHeight: `${height}px` } });
  el.fx = {
    at(px = 50, py = 50) {
      const r = el.getBoundingClientRect();
      return { x: r.left + (r.width * px) / 100, y: r.top + (r.height * py) / 100 };
    },
    burst(px, py, o) {
      burst(el.fx.at(px, py), o);
    },
    text(px, py, t, o) {
      floatText(el.fx.at(px, py), t, o);
    },
  };
  return el;
}

/** A speech bubble from a character: who = cast index | { name, emoji }. */
export function say(who, text) {
  const c = typeof who === "number" ? { name: CAST[who].name(), emoji: CAST[who].emoji } : who;
  return h("div.say", h("span.say-face", { "aria-hidden": "true" }, c.emoji), h("div.say-bubble", h("b", c.name), " ", text));
}

/** A row of rewards: [{ icon, text, kind }]. */
export function rewards(items) {
  return h("div.rewards", items.filter(Boolean).map((r) => h(`span.reward${r.kind ? "." + r.kind : ""}`, h("span.reward-icon", r.icon), r.text)));
}

/** Loads a stylesheet once (a play layer keeps its own CSS in css/play/<id>.css). */
export function useCss(href) {
  const url = new URL(href, location.href).href;
  if (![...document.styleSheets].some((s) => s.href === url) && !document.querySelector(`link[href="${href}"]`)) {
    document.head.append(h("link", { rel: "stylesheet", href }));
  }
}

/** The responsive grid stations sit in (wide stations span it). */
export const grid = (...kids) => h("div.play-grid", kids);

/** The fold a building's owner-only levers sit in: a <details> whose summary starts with this (scene.js takes it off past the Playground). */
export const OWNER_DESK = "👑 Owner's desk";
/**
 * Takes the owner's desks off a place's page (meta.js ownerDesksHere: they're the Playground's alone): every
 * "👑 Owner's desk" fold, every fold or station whose moves are all someone else's (verb() hid them), and those moves
 * themselves (a place that shows a shortcut only to the owner unhides its button), now and as the page redraws.
 * Returns the stop.
 */
export function dropOwnerDesks(root) {
  const ownersOnly = (el) => {
    const verbs = [...el.querySelectorAll("button.verb")];
    return verbs.some((b) => "ownerFn" in b.dataset) && verbs.every((b) => b.hidden || "ownerFn" in b.dataset);
  };
  const sweep = () => {
    for (const d of root.querySelectorAll("details")) if (d.querySelector(":scope > summary")?.textContent.trimStart().startsWith(OWNER_DESK) || ownersOnly(d)) d.remove();
    for (const s of root.querySelectorAll("section.station")) if (ownersOnly(s)) s.remove();
    for (const b of root.querySelectorAll("button.verb[data-owner-fn]")) b.remove();
  };
  sweep();
  const mo = new MutationObserver(sweep);
  mo.observe(root, { childList: true, subtree: true });
  return () => mo.disconnect();
}

/** A big readout: a number with a label, e.g. stat({ label: "In the vault", value: "1,000,000", unit: "SEND", icon: "🪙" }). */
export function stat({ label, value, unit = "", icon = null, kind = "", tip = null } = {}) {
  return h(`div.stat${kind ? ".stat-" + kind : ""}`, tip ? { "data-tip": tip } : {}, icon ? h("span.stat-icon", { "aria-hidden": "true" }, icon) : null, h("div.stat-body", h("small.stat-label", label), h("b.stat-value", value, unit ? h("small.stat-unit", " ", unit) : null)));
}

/** Preset chips that fill an amount input: presets(field.input, [["1M", "1000000"], ["Max", () => "…"]]). */
export function presets(input, list) {
  return h(
    "div.presets",
    list.map(([label, v]) =>
      h("button.chip.btnlike", { type: "button", "data-tip": `Fill in ${label}`, onclick: async () => { input.value = typeof v === "function" ? await v() : v; input.dispatchEvent(new Event("input", { bubbles: true })); SFX.play("tap"); } }, label),
    ),
  );
}

/** A collectible tile (an item, a hero, a position): rarity common | rare | epic | legendary. */
export function tile({ icon, title, sub = "", rarity = "common", tip = null, onclick = null, selected = false, badge = null } = {}) {
  const tag = onclick ? "button.loot" : "div.loot";
  return h(
    `${tag}.rarity-${rarity}${selected ? ".selected" : ""}`,
    { type: onclick ? "button" : null, "data-tip": tip ?? (sub ? `${title}: ${sub}` : title), onclick, "aria-pressed": onclick ? String(selected) : null },
    h("span.loot-icon", { "aria-hidden": "true", html: String(icon).startsWith("<") ? icon : null }, String(icon).startsWith("<") ? null : icon),
    h("b.loot-title", title),
    sub ? h("small.loot-sub", sub) : null,
    badge ? h("span.loot-badge", badge) : null,
  );
}

/** The cast as clickable portraits; onPick(i) gets the cast index. skip = indexes to leave out. */
export function castPicker({ value = null, skip = [], onPick, label = "Who?" } = {}) {
  let cur = value;
  const row = h("div.cast-pick", { role: "radiogroup", "aria-label": label });
  const draw = () =>
    row.replaceChildren(
      ...CAST.map((c, i) => (skip.includes(i) ? null : h("button.cast-chip", { type: "button", role: "radio", "aria-checked": String(i === cur), "data-tip": `${c.name()}: ${c.role}`, onclick: () => { cur = i; draw(); SFX.play("select"); onPick?.(i); } }, h("span", c.emoji), h("small", c.name())))).filter(Boolean),
    );
  draw();
  row.read = () => cur;
  return row;
}

/** True when the current player owns the diamond (owner desks show only then). */
export { me };
export { pulse };
