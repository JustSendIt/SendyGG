// The Actions card in VR: everything a keyboard does in what you're doing right now, as buttons to point at. A
// controller has a dozen buttons and some modes have thirty things to do, so what the controllers don't reach is here
// (and what they do, with its button named). Drawn from the game's own table of controls (meta/bindings.js), so a new
// key shows up here by itself. The 🎮 on your wrist's hologram opens it, or the ☰ there while a menu is up.
import { h } from "../ui.js";
import { onPage } from "../onpage.js";
import { LAYOUTS, layoutOf } from "./map.js";
import { vrChoices } from "./card.js";
import { VP } from "./prefs.js";
import { actions, named, namesFor, rowsOf } from "./words.js";

/** Which of bindings.js's modes you're in, from the world itself. */
export function modeOf({ api, player, controls, cam }) {
  const st = player.state, s = cam.state, land = api.land ?? null, seen = onPage;
  if (land === "royale" || land === "arenas") return s.deck ? "freefall" : land;
  if (st.inCar || s.chase) return "car";
  if (st.mount === "skate") return "skate";
  if (st.mount === "surf") return "surf";
  if (st.mount === "ski" || st.ski) return "ski";
  if (st.mount) return "ride";
  if (s.wall) return "climb";
  if (s.airborne) return "freefall";
  if (st.swim) return "swim";
  if (seen(".dlg.open:not(.dlg-min)")) return "talk";
  if (land && controls.state.fight) return land === "sendlands" ? land : !/^realm/.test(land) ? "land" : seen(".realm-building") ? "farm-build" : seen(".realm-bar:not([hidden])") ? "farm" : "realm";
  if (controls.state.fight) return "stance";
  if (player.flying) return "fly";
  if (player.gravityScale === 0) return "zero";
  return "foot";
}

const KEY = { Space: " ", ShiftLeft: "Shift", ShiftRight: "Shift", BracketLeft: "[", BracketRight: "]" };
const word = (code) => KEY[code] ?? (/^Key/.test(code) ? code.slice(3).toLowerCase() : /^Digit/.test(code) ? code.slice(5) : code);
/** Presses a key as a keyboard would: "KeyG", "KeyW×2" (twice), "KeyE·hold", "KeyS+Space" (together). */
export function pressKey(input, { held = false, to = document.body, wait = (fn, ms) => setTimeout(fn, ms) } = {}) {
  const [codes, how = ""] = input.split(/(?=×|·)/), all = codes.split("+"), long = held || how === "·hold" ? 1000 : 90;
  const send = (type) => {
    for (const code of type === "keyup" ? [...all].reverse() : all) to.dispatchEvent(new KeyboardEvent(type, { code, key: word(code), bubbles: true, cancelable: true, shiftKey: type === "keydown" && all.some((c) => /^Shift/.test(c)) }));
  };
  const one = (after) => (send("keydown"), wait(() => (send("keyup"), after?.()), long));
  if (how === "×2") one(() => wait(() => one(), 70));
  else one();
}

export function createActs({ leave, recenter, turnAround }) {
  let card = null;
  const close = () => (card?.remove(), (card = null));
  const btn = (cls, tip, fn, ...kids) => h(`button.${cls}`, { type: "button", "data-tip": tip, onclick: fn }, ...kids);
  const go = (fn) => () => (close(), fn());
  function menu() {
    const own = document.querySelector(".pm-btn");
    if (own) own.click();
    else pressKey("Tab");
  }
  function open(mode, layout, hand) {
    const L = layoutOf(layout === "menu" ? "foot" : layout, VP) ?? LAYOUTS.foot, page = location.pathname.split("/")[1], list = actions(rowsOf(mode, page), L, hand);
    // (golf's swing is timed: the card's quick press would only nudge the ball)
    if (page === "golf") for (const a of list) if (a.key === "Space") (a.key = null), (a.way ??= namesFor(hand).RT);
    const item = (a) => {
      const [name, line] = named(a.does), held = /\bheld\b|\bhold\b/.test(a.does);
      if (a.keys) return h("div.va-many", h("b", name), h("div", ...a.keys.map((k) => btn("va-n", `${name}: ${word(k)}`, go(() => pressKey(k)), word(k)))));
      const way = a.way ? h("i", a.way) : null;
      return a.key ? btn("va-item", a.does, go(() => pressKey(a.key, { held })), h("b", name), line && h("small", line), way) : h("div.va-item.va-note", h("b", name), line && h("small", line), way);
    };
    const top = h("div.va-top", btn("va-big", "The Menu: every place and game", go(menu), "☰ Menu"), btn("va-big", "Put yourself in the middle again, looking ahead", go(recenter), "⌖ Recenter"), btn("va-big", "Face the other way", go(turnAround), "↩ Turn around"), btn("va-big", "How VR feels: your view, turning, comfort", () => choices(), "⚙ VR view"), btn("va-big", "Back to the flat screen", go(leave), "✕ Leave VR"), btn("va-x", "Close this card", close, "Close"));
    const grid = h("div.va-grid", ...list.filter((a) => a.key).map(item)), notes = list.filter((a) => !a.key);
    if (notes.length) grid.append(...notes.map(item));
    const body = list.length ? [grid] : [];
    const choices = () => card.replaceChildren(top, h("div.va-choices", vrChoices({ inside: true, layout: L, hand })));
    card = h("div.vr-acts", { role: "dialog", "aria-label": "Actions" }, top, ...body);
    document.body.append(card);
  }
  return {
    get isOpen() {
      return Boolean(card);
    },
    close,
    /** The page's own Menu. */
    menu,
    /** hand: whose names the buttons go by ("bare": your own hands, which have only a pinch). */
    toggle: (mode, layout, hand = VP.hand) => (card ? close() : open(mode, layout, hand)),
  };
}
