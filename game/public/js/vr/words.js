// What to press, in your controllers' own words: a key's name on a HUD, a how-to card or the Actions card → the button
// that does the same in what you're doing now ("E" is your right trigger on foot, your right grip in a firefight). Read
// from the game's own table of controls (meta/bindings.js), so a new key is named right by itself. Pure: vr.test.mjs.
import { resolve } from "../meta/bindings.js";
import { HELD } from "./map.js";

/** A game page's own controls, where bindings.js has no table of them: [[inputs], what it does]. */
export const PAGE_KEYS = {
  racing: [[["KeyW", "Pad:RT"], "gas"], [["KeyS", "Pad:LT"], "brake, then reverse"], [["Space", "Pad:A"], "handbrake"], [["KeyW×2", "KeyN", "Pad:RB"], "nitro"], [["KeyR", "Pad:B"], "back on the road"], [["KeyC"], "the next camera"]],
  skiing: [[["KeyW", "Pad:RT"], "tuck: go faster"], [["KeyS", "Pad:LT"], "slow down"], [["Space", "Pad:A"], "jump"], [["KeyE·hold", "KeyE", "Pad:X"], "grab (in the air)"], [["KeyR", "Pad:B"], "back on the course"], [["KeyC"], "the next camera"]],
  surfing: [[["KeyW", "Pad:RT"], "pump for speed"], [["KeyS", "Pad:LT"], "slow down for the tube"], [["Space", "Pad:A"], "pop up, and jump off the lip"], [["KeyE·hold", "ShiftLeft", "Pad:X"], "grab the rail"], [["KeyQ", "Pad:B"], "let this wave go"]],
  climbing: [[["Space", "Pad:A"], "leap"]],
  kingdomsea: [[["KeyW", "Pad:RT"], "more sail"], [["KeyS", "Pad:LT"], "less sail"], [["ShiftLeft", "Pad:RB"], "a gust: go faster"], [["KeyF", "Space", "Pad:A"], "dock, or take the treasure"], [["KeyC"], "the next camera"]],
};
/** A page → its table in bindings.js. */
const PAGE_MODE = { golf: "golf", soccer: "soccer", bowling: "bowling", basketball: "basketball", hockey: "sports", tennis: "sports", volleyball: "sports", baseball: "sports", football: "sports" };
/** What you're doing here, as rows of { input, does }. */
export const rowsOf = (mode, page) => (mode ? resolve(mode) : PAGE_MODE[page] ? resolve(PAGE_MODE[page]) : (PAGE_KEYS[page] ?? []).flatMap(([inputs, does]) => inputs.map((input) => ({ input, does }))));

/** The controls a layout names (map.js), as they're printed on them: for a right hand that aims, and for a left one. */
const RIGHT = { RT: "Right trigger", RG: "Right grip", LT: "Left trigger", LG: "Left grip", A: "A", B: "B", X: "X", Y: "Y", L3: "Left stick pressed", R3: "Right stick pressed", LS: "Left stick", RS: "Right stick", grips: "Both grips", arm: "Your arms", body: "Your body" };
const LEFT = { RT: "Left trigger", RG: "Left grip", LT: "Right trigger", LG: "Right grip", A: "X", B: "Y", X: "A", Y: "B", L3: "Right stick pressed", R3: "Left stick pressed", LS: "Right stick", RS: "Left stick", grips: "Both grips", arm: "Your arms", body: "Your body" };
/** Bare hands: a pinch, and the other hand pinched and drawn. Everything else is on the ☰'s card. */
const BARE = { RT: "Pinch", LS: "Other hand: pinch and draw", body: "Your body" };
export const namesFor = (hand = "right") => (hand === "bare" ? BARE : hand === "left" ? LEFT : RIGHT);
const ORDER = ["RT", "RG", "LT", "LG", "A", "B", "X", "Y", "L3", "R3"];
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, Back: 8, Start: 9, L3: 10, R3: 11, RSpress: 11, Dleft: 14, Dright: 15 };

/** Which control in this layout is a pad input ("Pad:X", "Pad:X·hold"), in words; null when none is. */
export function wayIn(input, L, hand = "right") {
  if (!input.startsWith("Pad:")) {
    const own = ORDER.find((n) => L[n] === input); // (a key this layout presses by itself: a car's item)
    return (own && namesFor(hand)[own]) || null;
  }
  const N = namesFor(hand), [k, how = ""] = input.slice(4).split(/(?=×|·)/);
  if (k === "LS") return N.LS;
  if (k === "RS") return N.RS ? `${N.RS}, or your head` : "Your own head";
  if (k === "Dpad") return N.RS && L.L3 === PAD.Dleft && L.R3 === PAD.Dright ? `${N.L3}, ${N.R3.toLowerCase()}` : null;
  // (the gas and the brake, where a trigger is the stick's own up and down)
  const at = (k === "RT" && L.RT === "+" && "RT") || (k === "LT" && L.LT === "-" && "LT") || ORDER.find((n) => L[n] === PAD[k]);
  return at && N[at] ? N[at] + (how === "×2" ? " twice" : how ? " (hold)" : "") : null;
}

/** Keys with a pad button of another name's: what they do is on it all the same. */
const SAME = { soccer: { Enter: "Pad:Y" }, royale: { KeyE: "Pad:X", KeyR: "Pad:X", KeyQ: "Pad:LT", KeyZ: "Pad:Dleft", KeyX: "Pad:Dright" }, arenas: { KeyE: "Pad:X", KeyR: "Pad:X", KeyQ: "Pad:LT" }, basketball: { Space: "Pad:A", KeyE: "Pad:X", KeyQ: "Pad:B" } };
const CODES = { space: "Space", shift: "ShiftLeft", enter: "Enter", tab: "Tab", esc: "Escape", escape: "Escape", click: "Mouse:click", "right click": "Mouse:right", "/": "Slash", "right-click": "Mouse:right", scroll: "Mouse:wheel" };
const codeOf = (k) => CODES[k.toLowerCase()] ?? (/^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : null);
const STEER = /^(WASD|W A S D|A D|◀ ▶|← →|A\/D|Arrows)$/i;

/** A key as it's written ("E", "W / ↑", "W W", "A D", "Click / J") → what does it on your controllers, or null. */
export function keyWay(label, rows, L, { hand = "right", mode = null } = {}) {
  const say = label.trim(), N = namesFor(hand);
  // (only a card in the middle says so, on the button that leaves it: B does that wherever you point, and a bare hand pinches it)
  if (/^esc(ape)?$/i.test(say)) return N.B ?? N.RT;
  const steer = (L.arms === "pull" && N.grips) || N.LS;
  if (STEER.test(say)) return steer;
  const does = (input) => rows.filter((x) => x.input === input).flatMap((x) => rows.filter((y) => y.does === x.does).map((y) => wayIn(y.input, L, hand))).find(Boolean) ?? null;
  // (a key that's only ever held, bowling's Space: its button, and the words round it say "hold")
  const by = (code) => does(code) ?? (SAME[mode]?.[code] ? wayIn(SAME[mode][code], L, hand) : null) ?? does(`${code}·hold`)?.replace(/ \(hold\)$/, "") ?? null;
  for (const part of say.split(/\s*\/\s*/)) {
    const whole = codeOf(part);
    if (whole) {
      // (where a trigger is the stick's own up or down, that's the gas and the brake)
      const w = /^w$/i.test(part) && L.RT === "+" ? N.RT : /^s$/i.test(part) && L.LT === "-" ? N.LT : by(whole);
      if (w) return w;
      if (/^[ws]$/i.test(part)) return steer;
      continue;
    }
    const keys = part.split(/\s+/).map(codeOf);
    if (keys.length === 2 && keys.every(Boolean)) {
      const w = keys[0] === keys[1] ? by(`${keys[0]}×2`) : [by(keys[0]), by(keys[1])].every(Boolean) ? `${by(keys[0])}, ${by(keys[1]).toLowerCase()}` : null;
      if (w) return w;
      if (/^[WS] [WS]$/i.test(part)) return N.LS;
    }
  }
  return null;
}

/** Keys in a sentence ("W throttle · E steps off", "press E to…"). "A" and "I" alone are words, and so is a letter in a name. */
const KEYS = /(?<![\p{L}\p{N}@#$'’.-])(W A S D|WASD|A\/D|Z\/X|W W|Shift\+Space|Space|Shift|[B-HJ-Z])(?![\p{L}\p{N}'’-])/gu;
/** What stands right before one: nothing, a mark or an emoji, or a word that asks for a press. */
const ASKS = /(^|[^\p{L}\p{N}\s.]\s*|\b(?:press|hold|tap|double-tap|and|then|or)\s)$/iu;
/**
 * A hint's sentence with your controllers' buttons for its keys. say: keyWay for what you're doing now. A part of a list
 * ("… · …") whose key has no button here is left out, and so is a bracket's; a lone "press L" is the Actions card, which has every key.
 */
export function phrase(text, say) {
  const swap = (part) => {
    let lost = false;
    const out = part.replace(KEYS, (key, _, at) => {
      const before = part.slice(0, at), ask = before.match(ASKS);
      if (!ask) return key;
      const ways = key.split("+").map(say);
      if (!ways.every(Boolean)) return (lost = true), / $/.test(ask[0]) && /\p{L}/u.test(ask[0]) ? "🎮 Actions on your wrist" : key;
      const way = ways.join(" + "), long = way.length > 2, verb = /(press|hold|tap) $/i.test(ask[0]);
      return long && /[\p{L}\p{N},(]\s*$/u.test(before) ? (verb && !/^Both/.test(way) ? "your " : "") + way.toLowerCase() : way;
    });
    return { out, lost };
  };
  const parts = text.replace(/\bAny key( or a click)?\b/, "Any button").split(" · ").map((part) => {
    // a bracket first: the touch button's ("(or ⚡)") goes, and one whose key has no button
    const bare = part.replace(/ or [↑↓←→]/g, "").replace(/ \(([^()]*)\)/g, (all, inside) => (/^or [^\p{L}\p{N}]+$/u.test(inside) || swap(inside).lost ? "" : all));
    return swap(bare);
  });
  const kept = parts.length > 1 ? parts.filter((p) => !p.lost) : parts;
  return kept.map((p) => p.out).join(" · ");
}

/** What opens the hologram on your wrist: the ☰ there, or that hand's top button held (where a layout has no hold of its own on it). */
export const opens = (layout, hand = "right", menu = "☰") => (HELD.has(layout) || hand === "bare" ? menu : `${menu} or hold ${namesFor(hand).Y}`);

/** A layout's controls as rows for a card: [["Right trigger", "Use what's in front of you"], …]. */
export const sayRows = (L, hand = "right") => Object.entries(L.say).filter(([k]) => hand !== "bare" || BARE[k]).map(([k, v]) => [namesFor(hand)[k] ?? k, v]);

const KEYED = /^(Key|Digit|Space|Enter|Tab|Escape|Shift|Arrow|Bracket)/;
/** On the card's own top row already, or your own head's; a clip records the flat screen, which stands still in VR; and a lock-on is for a view that doesn't aim. */
const HERE = /^(close what's open|the Menu$|show the controls|camera:|record a clip|lock on)/;
const MOVES = /^(Key[WASD]|Arrow(Up|Down|Left|Right))$/;

/**
 * What a mode's keys do, for the card: [{ does, key (to press), keys (several: a row of numbers), way (the controller's
 * own button) }]. Walking and looking are left out: that's your sticks and your head.
 */
export function actions(rows, L, hand = "right") {
  const by = new Map();
  for (const r of rows) by.set(r.does, [...(by.get(r.does) ?? []), r.input]);
  const out = [];
  for (const [does, inputs] of by) {
    const keys = inputs.filter((k) => KEYED.test(k)), way = inputs.map((k) => wayIn(k, L, hand)).find(Boolean) ?? null;
    const free = keys.filter((k) => !MOVES.test(k));
    if (keys.length && !free.length) continue;
    if (HERE.test(does)) continue;
    if (!keys.length) {
      if (way) out.push({ does, key: null, keys: null, way });
      continue;
    }
    const digits = free.filter((k) => k.startsWith("Digit"));
    out.push({ does, key: free[0], keys: digits.length > 2 ? digits : null, way });
  }
  const last = new Set(resolve("world").map((r) => r.does)); // (what you're doing first, then what's the same everywhere)
  return [...out.filter((a) => !last.has(a.does)), ...out.filter((a) => last.has(a.does))];
}
/** "the prompt: go in, talk, use" → "The prompt", "go in, talk, use": a button's name and its line. */
export function named(does) {
  const at = does.search(/[:;(]| \(/), head = (at < 0 ? does : does.slice(0, at)).trim(), tail = at < 0 ? "" : does.slice(at).replace(/^[\s:;(]+/, "").replace(/\)$/, "").trim();
  return [head.charAt(0).toUpperCase() + head.slice(1), tail];
}
