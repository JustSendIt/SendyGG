// Settings → VR view, and the same choices on the Actions card inside VR: how you go in, what you see from, how you
// turn, how gentle it is, and what your controllers do.
import { h } from "../ui.js";
import { offer, vr, vrStyles } from "./boot.js";
import { trapFocus } from "../engine/focus.js";
import { layoutOf } from "./map.js";
import { CHOICES, VP, onPref, setPref } from "./prefs.js";
import { opens, sayRows } from "./words.js";

const SHOW = [["foot", "On foot"], ["fight", "Fighting"], ["guns", "Send Royale and its Arenas"], ["drive", "Bikes, ATVs, snowmobiles and jet skis"], ["car", "Driving a car"], ["board", "Skateboarding"], ["slope", "The Universe's snow"], ["swell", "The Universe's waves"], ["race", "Racing"], ["snow", "Skiing"], ["wave", "Surfing"], ["climb", "Climbing"], ["racket", "Tennis"], ["plate", "Baseball"], ["bat", "Volleyball"], ["sport", "Basketball, football, hockey"], ["soccer", "Soccer"], ["bowl", "Bowling"], ["swing", "Golf"]];

/** A layout's controls, as a list. */
const controls = (L, hand = VP.hand) => h("dl.vr-ctl", ...sayRows(L, hand).flatMap(([k, v]) => [h("dt", k), h("dd", v)]));

/** Every choice, as rows of buttons. inside: on the card in VR (no Enter button there; the controls of what you're doing, by the names of the hand you have). */
export function vrChoices({ inside = false, layout = null, hand = VP.hand } = {}) {
  const rows = Object.entries(CHOICES).filter(([k]) => !(inside && k === "offer")).map(([k, c]) => {
    const btns = c.values.map(([v, text]) => h("button", { type: "button", "data-tip": `${c.label}: ${text}`, onclick: () => (setPref(k, v), paint()) }, text));
    const paint = () => btns.forEach((b, i) => ((b.className = `btn btn-sm ${VP[k] === c.values[i][0] ? "btn-primary" : "btn-ghost"}`), b.setAttribute("aria-pressed", String(VP[k] === c.values[i][0]))));
    paint();
    return h("div.gfx-field", { "data-tip": c.tip }, h("span", c.label), h("div.row.gfx-row", { role: "group", "aria-label": c.label }, ...btns), h("small.dim", c.tip));
  });
  return h("div.vr-choices", ...rows, layout ? h("div.gfx-field.vr-now", h("span", hand === "bare" ? "Your hands now" : "Your controllers now"), controls(layout, hand)) : null);
}

/** What Settings shows under "VR view". */
export function vrSettings() {
  vrStyles();
  offer();
  const say = h("p.dim", { "aria-live": "polite" }), go = h("button.btn.btn-primary", { type: "button", "data-tip": "Step inside: the world and its games, all around you", onclick: () => (vr.on ? vr.leave() : vr.enter()) }, "🥽 Enter VR");
  const paint = () => {
    say.textContent = vr.on ? "You're in VR." : vr.here ? "Your headset is ready." : "Open sendy.gg in your headset's own browser (Meta Quest, Pico and more), or plug a headset into this computer, and the Enter VR button shows by itself.";
    go.textContent = vr.on ? "✕ Leave VR" : vr.starting ? "🥽 Starting…" : vr.here && vr.broke ? "🥽 Reload for VR" : vr.here && vr.loading ? "🥽 Getting ready…" : "🥽 Enter VR";
    go.disabled = !vr.on && (vr.starting || !vr.here || vr.loading);
  };
  paint();
  const off = vr.change(() => (say.isConnected ? paint() : off()));
  const list = h("div.vr-ctls"), more = h("small.dim"), pick = h("select", { "aria-label": "Controls for", "data-tip": "What your controllers do in each game", onchange: () => tell() }, ...SHOW.map(([v, t]) => h("option", { value: v }, t)));
  // (golf by arm is a game of its own: with your arms off it's the button swing)
  const tell = () => (list.replaceChildren(controls(layoutOf(pick.value === "swing" && VP.arms === "off" ? "golf" : pick.value, VP))), (more.textContent = `Look at your other wrist and ${opens(pick.value, VP.hand, "touch the ☰")}: your map, score, chat and Menu open there.`));
  // (two short halves, so neither needs a scroll: your choices, and what your controllers do)
  const halves = [["Your view", "How you see, turn and swing in VR", vrChoices()], ["Your controllers", "What every button does, game by game", h("div.vr-half", h("label.field", pick), list, more)]];
  const tabs = halves.map(([name, tip], i) => h("button", { type: "button", role: "tab", "data-tip": tip, onclick: () => show(i) }, name));
  const show = (n) => (tell(), halves.forEach(([, , body], i) => ((body.hidden = i !== n), (tabs[i].className = `btn btn-sm ${i === n ? "btn-primary" : "btn-ghost"}`), tabs[i].setAttribute("aria-selected", String(i === n)))));
  show(0);
  return h("div.vr-set", h("div.vr-go", say, go), h("div.row.vr-tabs", { role: "tablist", "aria-label": "VR view" }, ...tabs), ...halves.map(([, , body]) => body));
}

/** The same on a game's own page, which has no Settings: a card over it (its Menu's VR view: engine/pagemenu.js). */
export function openVr() {
  if (document.querySelector(".vr-card")) return;
  let free = null;
  // (the game behind it reads the same keys: Enter on a button here is no swing there)
  const mine = (e) => e.key !== "Escape" && e.key !== "Tab" && (e.stopPropagation(), card.contains(e.target) || e.preventDefault());
  const close = () => (free?.(), above.disconnect(), removeEventListener("keydown", mine, true), veil.remove());
  const card = h("div.vr-acts.vr-card", { role: "dialog", "aria-modal": "true", "aria-label": "VR view" }, h("div.va-top", h("b.vr-title", "🥽 VR view"), h("button.va-x", { type: "button", "data-tip": "Close this card", onclick: () => close() }, "Close")), vrSettings());
  const veil = h("div.vr-veil", { onclick: (e) => e.target === veil && close() }, card);
  document.body.append(veil);
  addEventListener("keydown", mine, true);
  // (the game puts its results, or a card of its own, over this one: it makes way, never left where nothing can close it)
  const above = new MutationObserver(() => veil.inert && close());
  above.observe(veil, { attributes: true, attributeFilter: ["inert"] });
  free = trapFocus(card, { onEscape: close, initial: card.querySelector(".va-x") });
}
