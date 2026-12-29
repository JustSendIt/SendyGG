// lobbycard.js: one layout for every game's lobby, ready room and "over" card (the eight sports, golf, racing).
// The owner, 2026-12-08: "Reduce scrolling on the entire site, use your space and elements more wisely."
//
//   lobbyCard({ id: "sport.lobby", head: [title, blurb], panes: [{ id: "play", label: "▶ Play", kids: [...] }, ...], foot: [...] })
//
// - The page never scrolls, and neither does the card: it is a head, a body of panes and a foot, as tall as the screen
//   at most. A pane whose list is long scrolls inside itself; the foot (the main action: Ready, Tee off, Race now)
//   stays in view.
// - A wide screen shows the panes side by side (the line-up beside the settings, the board beside the play box). A
//   phone shows one pane at a time under a segmented control; the pane you were on is kept through a redraw.
// - Plain DOM and no import: each page builds the children with its own helpers. The styles are in css/golf.css (the
//   sheet the sport, golf and racing pages share): .gf-card, .gf-card-head, .gf-card-tabs, .gf-card-body, .gf-pane,
//   .gf-card-foot.

import { holdFocus } from "./focus.js";

const TAB = new Map(); // the pane each card shows on a phone: id → pane id
const SCROLL = new Map(); // where each pane was scrolled to, kept through a redraw: "card/pane" → px

const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids.flat()) if (k != null && k !== "" && k !== false) e.append(k);
  return e;
};

/** A control's words with a tail that phones leave out (.gf-aside): brief("←", " Back to the Universe"). Say it all in its aria-label or its tip. */
export const brief = (text, rest) => [text, el("span", "gf-aside", rest)];

/** The pane a card shows on a phone (its first, until one is picked). */
export const tabOf = (id, panes) => (panes.some((p) => p.id === TAB.get(id)) ? TAB.get(id) : panes[0]?.id ?? "");
/** Show pane `pane` of card `id` (the next draw too): a page sends the player to the pane that needs them. */
export const showTab = (id, pane) => TAB.set(id, pane);

/**
 * The card: `head` and `foot` are lists of nodes; each pane is `{ id, label, kids, wide }` (`wide`: twice the width of
 * the others on a wide screen); `wrap` is a class for the backdrop. Returns the `.gf-lobby` element to put on the page.
 */
export function lobbyCard({ id = "card", head = [], panes = [], foot = [], cls = "", wrap = "" } = {}) {
  const live = panes.filter((p) => p && p.kids?.some((k) => k != null && k !== "" && k !== false));
  const now = tabOf(id, live);
  const sections = live.map((p) => {
    const s = el("section", `gf-pane${p.id === now ? " on" : ""}${p.wide ? " wide" : ""}`, ...p.kids);
    s.dataset.pane = p.id;
    s.setAttribute("aria-label", p.name ?? String(p.label ?? "").replace(/^[^\p{L}\p{N}]+/u, ""));
    s.addEventListener("scroll", () => SCROLL.set(`${id}/${p.id}`, s.scrollTop), { passive: true });
    return s;
  });
  const tabs = live.length > 1
    ? el("div", "gf-card-tabs", ...live.map((p) => {
        const b = el("button", "gf-btn sm gf-card-tab", p.label);
        b.type = "button";
        b.dataset.tip = `Show ${p.name ?? String(p.label ?? "").replace(/^[^\p{L}\p{N}]+/u, "")}`;
        b.setAttribute("aria-pressed", String(p.id === now));
        b.onclick = () => {
          TAB.set(id, p.id);
          for (const s of sections) s.classList.toggle("on", s.dataset.pane === p.id);
          for (const t of tabs.children) t.setAttribute("aria-pressed", String(t === b));
        };
        return b;
      }))
    : null;
  if (tabs) tabs.setAttribute("role", "group"), tabs.setAttribute("aria-label", "Sections");
  const card = el("div", `gf-lobby-card gf-panel gf-card${cls ? ` ${cls}` : ""}`, head.length ? el("div", "gf-card-head", ...head) : null, tabs, el("div", "gf-card-body", ...sections), foot.length ? el("div", "gf-card-foot", ...foot) : null);
  card.dataset.panes = String(live.length);
  card.dataset.card = id;
  // (a redraw keeps each pane where it was scrolled to: the room redraws on every update)
  queueMicrotask(() => {
    for (const s of sections) {
      const y = SCROLL.get(`${id}/${s.dataset.pane}`);
      if (y) s.scrollTop = y;
    }
  });
  return el("div", `gf-lobby${wrap ? ` ${wrap}` : ""}`, card);
}

/**
 * Puts a lobby card on `screen` in place of what is there (lobbyCard's options). Keyboard focus keeps its place through
 * a redraw of the same card (engine/focus.js holdFocus: the control that stands where the focused one stood). A card
 * that has just opened takes focus: its main action when the keyboard was in the card it replaces, else the card
 * itself (the next Tab is its first control, and a key held from play presses nothing).
 */
export function mountCard(screen, o = {}) {
  const id = o.id ?? "card", old = screen.hidden ? null : screen.querySelector(".gf-card"), same = old?.dataset.card === id;
  const at = document.activeElement, inside = Boolean(at && at !== document.body && screen.contains(at));
  const onCard = same && at === old; // (focus is on the card itself: it stays there, on the new one)
  const back = same && !onCard ? holdFocus(screen) : null;
  screen.replaceChildren(lobbyCard(o));
  if (onCard) return takeFocus(screen, { was: null });
  if (same) return void back?.();
  takeFocus(screen, { main: inside, was: at, inside });
}
/**
 * A card that has just been put on the page takes focus (`root`: the card or what holds it): the card itself, or its
 * main action with `main`. Left alone when focus is in a window of its own (the page Menu, a results sheet).
 */
export function takeFocus(root, { main = false, was = document.activeElement, inside = false } = {}) {
  const elsewhere = was && was !== document.body && !inside && was.isConnected !== false && was.offsetParent !== null;
  if (elsewhere) return;
  const card = root.classList?.contains("gf-card") ? root : root.querySelector(".gf-card");
  if (!card) return;
  card.tabIndex = -1;
  const go = main ? card.querySelector(".gf-card-foot .primary:not([disabled]), .gf-pane.on .primary:not([disabled])") : null;
  (go ?? card).focus({ preventScroll: true });
}

/**
 * A party's lock in its ready room. `locked` is the server's word (true or false; absent on a server with no lock:
 * then nothing is shown). The host gets the toggle (`onLock(on)` asks the server); everyone else the word "Locked"
 * while it is. A locked party lets nobody new in, to play or to watch.
 */
export function lockOf({ locked, host = false, onLock = () => {} } = {}) {
  if (typeof locked !== "boolean") return null;
  if (!host) {
    if (!locked) return null;
    const s = el("span", "gf-locked", "🔒 Locked");
    s.setAttribute("title", "The host has locked this party: nobody new can join or watch");
    return s;
  }
  const b = el("button", "gf-btn sm gf-lock", brief(...(locked ? ["🔒 Locked", " · tap to unlock"] : ["🔓 Open", " · tap to lock"])));
  b.type = "button";
  b.id = "gf-lock"; // (one a page: a redraw's focus keeper finds it by id, as its words change with every tap)
  b.setAttribute("aria-pressed", String(locked));
  b.dataset.tip = locked ? "Unlock the party: new players and watchers can join again" : "Lock the party: nobody new can join or watch";
  b.onclick = () => onLock(!locked);
  return b;
}
