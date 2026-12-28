// Typing and picking in VR, as cards on the page (so the screen in front of you shows them, and the pointer presses
// them): a keyboard for a code or a name, and a list for a menu of choices.
import { h } from "../ui.js";

/** A box you type in (none of the kinds that are pressed or slid): with the cursor in it a headset's own keyboard comes up. */
export const isText = (el) => Boolean(!el?.readOnly && (el?.matches?.("textarea") || (el?.matches?.("input") && /^(text|search|email|password|number|tel|url|)$/.test(el.type))));
let now = null, typing = false, there = null;
/**
 * Whether the cursor may go to that box (session.js asks: in VR none takes it by itself). You pick it; or you're typing, and
 * it takes over (a page drawn anew as you type has a new box); or it stood there as you pressed something, and
 * that's the answer (no price yet).
 */
export const picked = (el) => now === el || typing || there?.get(el) === el.value;
export function pick(el) {
  now = el;
  try {
    el.focus?.({ preventScroll: true });
  } finally {
    now = null;
  }
  typing = isText(document.activeElement);
}
/** Each frame: you're typing as long as a box has the cursor (a headset's Done takes it out). */
export const stillTyping = () => typing && (typing = isText(document.activeElement));
/** A press; → the box its answer put the cursor in, or null. */
export function answerOf(press) {
  const was = document.activeElement;
  there = new Map([...document.querySelectorAll("input, textarea")].filter((e) => isText(e) && e.getClientRects().length).map((e) => [e, e.value]));
  try {
    press();
  } finally {
    there = null;
  }
  const at = document.activeElement;
  return at !== was && isText(at) ? at : null;
}

const NUMBERS = ["1234567890", ".-"];
const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM", ".,?!'@-_/:"];

export function createKeys() {
  let card = null, field = null, low = false, list = null, typed = "", shown = null;
  /** A number as it's typed: the field itself would drop a "0." for not being one yet, so it's kept here, and shown. */
  const worth = (t) => parseFloat(t) || 0;
  const number = (s) => {
    if (worth(typed) !== worth(field.value)) typed = field.value; // (a Max button, say, wrote in it meanwhile)
    const next = s === null ? typed.slice(0, -1) : typed + (s === "," ? "." : s);
    if (!/^-?\d*\.?\d*$/.test(next)) return;
    typed = next;
    shown.textContent = typed || "0";
    field.value = /\d/.test(typed) ? typed.replace(/\.$/, "").replace(/^(-?)\./, (_, minus) => `${minus}0.`) : "";
    field.dispatchEvent(new InputEvent("input", { bubbles: true, data: s, inputType: s === null ? "deleteContentBackward" : "insertText" }));
  };
  const put = (s) => {
    if (!field?.isConnected) {
      if (!isText(document.activeElement)) return api.close();
      api.open(document.activeElement); // (the page has drawn itself anew: on in the new box)
    }
    if (shown) return number(s);
    const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? a, max = field.maxLength > 0 ? field.maxLength : 1e6;
    const v = s === null ? field.value.slice(0, a === b ? Math.max(0, a - 1) : a) + field.value.slice(b) : (field.value.slice(0, a) + s + field.value.slice(b)).slice(0, max);
    const at = s === null ? (a === b ? Math.max(0, a - 1) : a) : Math.min(v.length, a + s.length);
    field.value = v;
    try {
      field.setSelectionRange(at, at);
    } catch {} // (an email field has no caret to place)
    field.dispatchEvent(new InputEvent("input", { bubbles: true, data: s, inputType: s === null ? "deleteContentBackward" : "insertText" }));
  };
  const key = (label, tip, fn, cls = "") => h(`button.vr-key${cls}`, { type: "button", "data-tip": tip, "aria-label": tip, onpointerdown: (e) => e.preventDefault(), onclick: fn }, label);
  const enter = () => {
    const f = field;
    api.close();
    for (const type of ["keydown", "keyup"]) f?.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    f?.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const draw = () =>
    card.replaceChildren(
      ...(shown ? [shown] : []),
      ...(shown ? NUMBERS : ROWS).map((r) => h("div.vr-row", ...[...r].map((c) => (low ? c.toLowerCase() : c)).map((c) => key(c, c, () => put(c))))),
      h("div.vr-row", ...(shown ? [] : [key("⇧", "Capital letters or small ones", () => ((low = !low), draw())), key("Space", "A space", () => put(" "), ".vr-key-wide")]), key("⌫", "Take the last letter off", () => put(null)), key("Done", "Finish typing", enter, ".vr-key-go")),
    );
  const api = {
    /** The headset has a keyboard of its own: it comes up by itself when a field is picked. */
    system: false,
    get isOpen() {
      return Boolean(card);
    },
    open(el) {
      field = el;
      if (this.system || el.readOnly) return;
      low = !/code/i.test(`${el.className} ${el.name} ${el.placeholder}`) && el.type !== "tel";
      (typed = el.value), (shown = el.type === "number" ? h("output.vr-typed", { "aria-live": "off" }, typed || "0") : null);
      if (!card) document.body.append((card = h("div.vr-keys", { role: "group", "aria-label": "Keyboard" })));
      draw();
    },
    /** A <select>'s choices, as a list to press. */
    choose(sel) {
      list?.remove();
      const shut = () => (list?.remove(), (list = null));
      const pick = (o) => (shut(), (sel.value = o.value), sel.dispatchEvent(new Event("input", { bubbles: true })), sel.dispatchEvent(new Event("change", { bubbles: true })));
      list = h("div.vr-list", { role: "listbox", "aria-label": sel.getAttribute("aria-label") ?? "Pick one" }, ...[...sel.options].filter((o) => !o.disabled).map((o) => h("button.vr-key", { type: "button", role: "option", "aria-selected": String(o.selected), "data-tip": o.textContent.trim(), onclick: () => pick(o) }, o.textContent.trim())), h("button.vr-key.vr-key-go", { type: "button", "data-tip": "Keep it as it is", onclick: shut }, "Close"));
      document.body.append(list);
    },
    close() {
      card?.remove();
      list?.remove();
      card = field = list = shown = null;
    },
  };
  return api;
}
