// The buildings' shared screen kit: what every place's page (engine/scene.js) and every action button (ui-game.js
// verb, screens/kit.js doBtn and live) share, so all the buildings read and answer the same way.
//
//   glance()        the strip under a building's name: the one main thing to do there, what it costs, what it gives,
//                   and whether you can do it now; when you can't, what is missing and the button that takes you to it
//   onePrimary()    one lime button a page: the main action. Every other lime button becomes the white secondary
//   tellWhy()       every disabled control carries its reason: a native title, and words beside a disabled verb
//   keepPlace()     a part of the page that rebuilds (a timer, a move) keeps its inner scroll positions and the focus
//   readouts() / showChanges()   what a move changed, before → after, on the numbers it changed and in one line
//   failNote()      a failure in plain words beside the button that was pressed, with its next step
//   stepStart() / stepsDone()   the step a move is on while it runs ("Step 2: Deposit $SEND into the ledger")
//   pressed() / answered()      a button's whole answer, the two calls every action button makes around its move
//
// The choices themselves (which button is the main one, what counts as a change, a failure's next step) are plain
// functions in placekit-core.js, tested in game/meta/test/placekit.test.mjs.
import { h, toast } from "../ui.js";
import { SIGN_UP_LABEL, SIGN_UP_TIP } from "./guest-words.js";
import { PURPOSE } from "./place-purpose.js";
import { changeLine, diffReadouts, nowLine, pickMain, plainLabel } from "./placekit-core.js";
import { reducedMotion as still } from "../helpers.js";

const shown = (el) => Boolean(el) && !el.hidden && el.getClientRects().length > 0;
const off = (b) => b.disabled || b.getAttribute("aria-disabled") === "true";

// --- the main action ------------------------------------------------------------------------------------------
/** The page's one main action (a button), or null: placekit-core.js pickMain over what is on show. */
export function mainOf(body) {
  const cands = [...body.querySelectorAll("button, a.btn")].filter((b) => shown(b) && b.matches(".verb-big, .btn-primary, [data-main]") && !b.closest(".place-note"));
  const i = pickMain(cands.map((b) => ({ main: "main" in b.dataset, big: b.classList.contains("verb-big"), glow: Boolean(b.closest(".station-glow")), primary: b.classList.contains("btn-primary"), enabled: !off(b) })));
  return i >= 0 ? cands[i] : null;
}

/**
 * One lime button on the page: the main action (none while `lime` is false: the way in is the glance's own button, a
 * guest's sign-up say). Every other lime button is marked data-second, which the stylesheet draws as the white
 * secondary; the page's own classes are left alone, so a layer that makes a verb its lead or takes that back still
 * works, and a button that becomes the main one turns lime again. Gold, danger and the other kinds stay as they are.
 * Returns the main action.
 */
export function onePrimary(body, { lime = true, main = mainOf(body) } = {}) {
  for (const b of body.querySelectorAll(".btn-primary, [data-second]")) {
    if (b.closest(".place-note")) continue;
    const second = b.classList.contains("btn-primary") && !(lime && b === main);
    if (second !== "second" in b.dataset) second ? (b.dataset.second = "") : delete b.dataset.second;
  }
  return main;
}

// --- disabled controls say why --------------------------------------------------------------------------------
let whyN = 0;
/**
 * Every disabled control in `root` says why: a native title (its own reason, else its tip), and for a verb or a full
 * button the words beside it, tied to it for a screen reader. A control that came back loses its note.
 */
export function tellWhy(root) {
  for (const note of root.querySelectorAll(".ctl-why")) {
    const c = note.previousElementSibling;
    if (!c || !off(c)) note.remove();
  }
  for (const c of root.querySelectorAll("button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled='true']")) {
    // (a disabled control gets no pointer events, so the game's own tips never show on it: the native title does)
    const said = c.dataset.why || (c.title && c.title !== c.dataset.tip ? c.title : "");
    if (!c.title) c.title = said || c.dataset.tip || "Not available right now";
    // the words beside it: only a real reason, only where a line fits under the control, and not when the station's
    // own lock line already says it
    const big = said && c.matches(".verb, .btn:not(.btn-sm)") && shown(c) && /^(flex|inline-flex|block|flow-root)$/.test(getComputedStyle(c.parentElement).display);
    if (!big || c.nextElementSibling?.classList.contains("ctl-why") || c.closest(".station")?.querySelector(".station-lock")) continue;
    const why = said;
    const id = `ctl-why-${++whyN}`;
    c.after(h("small.ctl-why", { id }, why));
    c.setAttribute("aria-describedby", id);
  }
}

// --- a rebuild keeps your place -------------------------------------------------------------------------------
const addr = (root, n) => {
  // a node's address inside root: its own mark when it has one, else its tag and classes and its turn among the like
  if (n.id) return { sel: `#${CSS.escape(n.id)}`, i: 0 };
  const mark = n.dataset?.fn ? `[data-fn="${CSS.escape(n.dataset.fn)}"]` : n.getAttribute?.("aria-label") ? `[aria-label="${CSS.escape(n.getAttribute("aria-label"))}"]` : "";
  const sel = `${n.tagName.toLowerCase()}${[...n.classList].filter((c) => !/^(busy|is-|selected|focus|changed)/.test(c)).map((c) => `.${CSS.escape(c)}`).join("")}${mark}`;
  let i = 0;
  try {
    i = Math.max(0, [...root.querySelectorAll(sel)].indexOf(n));
  } catch {
    return null;
  }
  return { sel, i, text: mark ? null : plainLabel(n.textContent).slice(0, 40) };
};
const find = (root, a) => {
  if (!a) return null;
  try {
    const all = [...root.querySelectorAll(a.sel)];
    return (a.text ? all.find((n) => plainLabel(n.textContent).slice(0, 40) === a.text) : null) ?? all[a.i] ?? null;
  } catch {
    return null;
  }
};
/**
 * Remembers where the player is inside `el` before it rebuilds: every inner scroller's offsets, the focused control
 * and a text box's caret. Returns the restore, to call once the new content is in (it puts back what still exists).
 */
export function keepPlace(el) {
  const scrolls = [];
  for (const n of el.querySelectorAll("*")) if (n.scrollTop > 0 || n.scrollLeft > 0) scrolls.push({ a: addr(el, n), top: n.scrollTop, left: n.scrollLeft });
  const act = document.activeElement;
  const focus = act && act !== document.body && el.contains(act) && act !== el ? { a: addr(el, act), start: safe(() => act.selectionStart), end: safe(() => act.selectionEnd) } : null;
  return () => {
    for (const s of scrolls) {
      const n = find(el, s.a);
      if (n) (n.scrollTop = s.top), (n.scrollLeft = s.left);
    }
    if (focus && !el.contains(document.activeElement)) {
      const n = find(el, focus.a);
      if (n && !n.disabled && shown(n)) {
        n.focus({ preventScroll: true });
        if (focus.start != null) safe(() => n.setSelectionRange(focus.start, focus.end));
      }
    }
  };
}
const safe = (f) => {
  try {
    return f();
  } catch {
    return null;
  }
};

// --- what a move changed: before → after ----------------------------------------------------------------------
const READOUTS = [
  [".stat", ".stat-label", ".stat-value"],
  [".meter", ".meter-label > span:not(.meter-icon)", ".meter-val"],
  [".tile", ".k", ".v"],
];
/** The numbers on show in `root` (stats, meters, number tiles) and in the purse: [{ key, label, value, el }]. */
export function readouts(root) {
  const out = [];
  const seen = new Map();
  const push = (label, value, el, where = "") => {
    if (!label || !value) return;
    const base = `${where}|${label}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ key: n > 1 ? `${base}#${n}` : base, label, value, el });
  };
  if (root)
    for (const [box, l, v] of READOUTS)
      for (const el of root.querySelectorAll(box)) {
        const label = el.querySelector(l)?.textContent.trim(), value = el.querySelector(v);
        if (value) push(label, value.textContent.trim(), value, el.closest(".station")?.querySelector(".station-title")?.textContent.trim() ?? "");
      }
  for (const [id, label] of [["hud-send", "SEND in your ledger"], ["hud-eth", "ETH in your ledger"], ["hud-shards", "Diamond shards"]]) {
    const el = document.getElementById(id);
    if (el) push(label, el.textContent.trim(), el, "purse");
  }
  return out;
}
/**
 * Marks what changed since `before` (readouts(root) taken before the move): each changed number flashes and keeps
 * "was …" beside it for a while, and the changes come back as lines for the move's answer. Call it once the page has
 * redrawn.
 */
export function showChanges(root, before, { max = 4, ms = 9000 } = {}) {
  const after = readouts(root);
  const changes = diffReadouts(before, after, max);
  const byKey = new Map(after.map((r) => [r.key, r]));
  for (const c of changes) {
    const el = byKey.get(c.key)?.el;
    if (!el || !shown(el) || el.id.startsWith("hud-")) continue; // (the purse counts up on its own)
    el.parentElement?.querySelector(":scope > .was")?.remove();
    const was = h("small.was", { "aria-hidden": "true" }, `was ${c.from}`);
    el.after(was);
    el.classList.remove("changed");
    void el.offsetWidth; // (start the flash again when the same number changes twice)
    el.classList.add("changed");
    setTimeout(() => (was.remove(), el.classList.remove("changed")), ms);
  }
  return changes.map(changeLine);
}

// --- a failure, beside the button ------------------------------------------------------------------------------
/**
 * A note under the row the pressed button `b` sits in: what went wrong in plain words, and the next step as a button
 * when there is somewhere to go. The next press of anything in that row takes it away. Returns the note.
 */
export function failNote(b, { text, say = "", label = null, onGo = null } = {}) {
  const row = b?.closest?.(".station-actions, .row, .pl-idoffice-need, .modal-actions") ?? b?.parentElement;
  if (!row?.isConnected) return null;
  clearNote(row);
  const note = h(
    "div.place-note.place-note-bad",
    { role: "note" }, // (the toast is what a screen reader hears; this stays beside the button)
    h("span.place-note-ico", { "aria-hidden": "true" }, "⛔"),
    h("span.place-note-text", h("b", text), say ? ` ${say}` : ""),
    label && onGo ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `${label}: takes you there`, onclick: onGo }, `${label} →`) : null,
    h("button.place-note-x", { type: "button", "aria-label": "Dismiss this note", "data-tip": "Takes this note away", onclick: () => note.remove() }, "✕"),
  );
  // a station's own action row is pinned at its foot (sections): the note goes in it, so it is in view with the button,
  // straight after the button that was pressed (in the row's own order: on a phone the main action leads it), on a line
  // of its own
  if (row.matches(".station-actions")) {
    const at = b.parentElement === row ? b : null;
    if (at) (at.after(note), (note.style.order = getComputedStyle(at).order));
    else row.append(note);
  } else row.after(note);
  note.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  return note;
}
/** Takes the failure note under a button's row away (a new press answers afresh). */
export function clearNote(rowOrButton) {
  const row = rowOrButton?.matches?.(".station-actions, .row, .pl-idoffice-need, .modal-actions") ? rowOrButton : (rowOrButton?.closest?.(".station-actions, .row, .pl-idoffice-need, .modal-actions") ?? rowOrButton?.parentElement);
  const next = row?.nextElementSibling;
  if (next?.classList.contains("place-note")) next.remove();
  for (const n of row?.children ?? []) if (n.classList.contains("place-note")) n.remove();
}

// --- the step a move is on --------------------------------------------------------------------------------------
// The strip that says what a running move is doing: stepStart(label) when a transaction sets out ("Step 2: Deposit
// $SEND into the ledger"), stepsDone(ok) when the move ends. One strip, under the HUD; a screen reader hears each step.
let pill = null;
let pillT = 0;
let stepN = 0;
export function stepStart(label) {
  clearTimeout(pillT);
  stepN++;
  pill ??= h("div#act-steps", { role: "status", "aria-live": "polite" });
  if (!pill.isConnected) document.body.append(pill);
  pill.className = "is-on";
  pill.replaceChildren(h("span.act-steps-spin", { "aria-hidden": "true" }), h("span", `Step ${stepN}: ${label}`));
}
/** The move ended: the strip says so and goes. Returns how many steps it had. */
export function stepsDone(ok = true) {
  const sent = stepN;
  stepN = 0;
  if (!pill?.isConnected) return sent;
  if (!sent) return pill.remove(), sent;
  pill.className = ok ? "is-on is-ok" : "is-on is-bad";
  pill.replaceChildren(h("span", { "aria-hidden": "true" }, ok ? "✓" : "✕"), h("span", ok ? (sent === 1 ? "Done" : `All ${sent} steps done`) : sent === 1 ? "Not done" : `Stopped at step ${sent}`));
  clearTimeout(pillT);
  pillT = setTimeout(() => pill?.remove(), ok ? 1400 : 2600);
  return sent;
}

// --- a pressed button's whole answer ----------------------------------------------------------------------------
/** Where a button's move shows: the place's page, a window, else what holds the button. */
const stageOf = (b) => b.closest?.(".scene-body, .modal-card, .sheet, .meta-sheet") ?? b.parentElement ?? document.body;
/**
 * Before a button's move runs: its old failure note goes, it says it is busy, and the numbers on show are read.
 * Returns what answered() needs.
 */
export function pressed(b) {
  clearNote(b);
  b.setAttribute("aria-busy", "true");
  const root = stageOf(b);
  return { root, before: readouts(root) };
}
/**
 * After the move, once the page has redrawn: a success marks every number it changed (before → after) and says them
 * in one line; either way the button is no longer busy.
 */
export function answered(b, mark, ok) {
  b.removeAttribute("aria-busy");
  if (!ok || !mark) return;
  // (the purse in the HUD redraws on its own reads: give them a moment; a phone shows one toast at a time, so the
  // move's own "done" keeps its turn first)
  setTimeout(
    () => {
      const lines = showChanges(mark.root?.isConnected ? mark.root : document.body, mark.before);
      if (lines.length) toast(h("span.toast-changes", h("b", "Changed: "), lines.join(" · ")), { ms: 5200 });
    },
    matchMedia("(max-width: 760px), (pointer: coarse)").matches ? 1700 : 450,
  );
}

// --- the glance: what this building is for, and whether you can do it now ----------------------------------------
/**
 * The strip under a building's name. o: { id, name, body (the tab's content), state() → { guest, walletless, broke,
 * waiting }, onPlay() (shows the Play tab; resolves once it is drawn), go(route), signUp(), connectWallet(), onLine(line) }.
 * Returns { el, refresh() }: refresh re-reads the page's main action and the player's state (the scene calls it as
 * the page redraws) and keeps the page to one lime button.
 */
export function glance(o) {
  const P = PURPOSE[o.id] ?? null;
  const text = h("span.place-now-text");
  const acts = h("div.place-now-acts");
  const now = h("div.place-now", { role: "status", "aria-live": "polite" }, text, acts);
  const fact = (k, v, cls = "") => h(`div.place-fact${cls}`, h("dt", k), h("dd", { title: v }, v));
  const el = h(
    "section.place-glance",
    { "aria-label": `${o.name}: what you do here` },
    P ? h("dl.place-facts", fact("Costs", P.cost), fact("Gives", P.gives)) : null,
    now,
  );
  let last = "";
  const jump = async () => {
    await o.onPlay?.();
    const b = mainOf(o.body());
    if (!b) return;
    for (let d = b.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])")) d.open = true;
    b.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
    b.focus({ preventScroll: true });
    b.classList.remove("place-point");
    void b.offsetWidth;
    b.classList.add("place-point");
    setTimeout(() => b.classList.remove("place-point"), 2200);
  };
  const button = (kind, label, tip, onclick) => h(`button.btn.btn-${kind}.btn-sm`, { type: "button", "data-tip": tip, onclick }, label);
  // "Take me to it" is only for a main action that is out of view (another section, or further down its own): while
  // the button itself is on show there is nothing to be taken to, and no second control for the same thing
  let jumpBtn = null;
  const seen = () => {
    if (!jumpBtn) return;
    const b = mainOf(o.body());
    jumpBtn.hidden = Boolean(b) && inView(b);
  };
  async function refresh() {
    const body = o.body();
    const s = (await o.state?.()) ?? {};
    const lime = !((s.guest && !P?.free) || (P?.to && !(o.main ? (o.main() ?? mainOf(body)) : mainOf(body))) || (s.broke && P?.pay === "send") || s.lacks);
    const main = onePrimary(body, { lime, main: o.main?.() }); // (the simple front found it over the whole page: front.js)
    tellWhy(body);
    const line = nowLine({
      guest: s.guest,
      free: P?.free,
      walletless: s.walletless,
      broke: s.broke,
      lacks: s.lacks,
      waiting: s.waiting,
      pay: P?.pay === "send" ? "send" : null,
      to: P?.to,
      hasMain: Boolean(main),
      mainLabel: main ? plainLabel(main.dataset.main || (main.querySelector(".verb-label")?.textContent ?? main.textContent)) : "", // (data-main="…" names a main action that is not a plain button: a card, say)
      mainEnabled: main ? !off(main) : false,
      mainWhy: main ? main.dataset.why || main.title || main.closest(".station")?.querySelector(".station-lock")?.textContent.replace(/^🔒\s*/, "") || "" : "",
    });
    o.onLine?.(line); // (the simple front's "do this first": front.js)
    const sig = JSON.stringify(line) + (main ? "1" : "0");
    if (sig === last) return void seen();
    last = sig;
    el.dataset.state = line.state;
    // (a phone shows only the first sentence, beside the button; the rest is for a wider screen)
    const cut = line.text.indexOf(". "), first = cut > 0 ? line.text.slice(0, cut + 1) : line.text, more = cut > 0 ? line.text.slice(cut + 2) : "";
    text.replaceChildren(first, more ? h("span.place-now-more", ` ${more}`) : "");
    const show = main ? button("ghost", "Show me ↓", "Scrolls to the main thing to do here and puts the keyboard on it", jump) : null;
    show?.classList.add("place-jump");
    acts.replaceChildren(
      ...[
        line.action === "signup" ? button("primary", SIGN_UP_LABEL, SIGN_UP_TIP, () => o.signUp?.()) : null,
        line.action === "signup" ? show : null,
        line.action === "wallet" ? button("primary", "Connect a wallet", "Connect your own wallet: it signs the moves that spend coins", () => o.connectWallet?.()) : null,
        line.action === "ledger" ? button("primary", "Get free test SEND →", "The Ledger Bank's faucet gives test SEND once a day; deposit it there and come back", () => o.go?.("loc/ledger/play")) : null,
        line.action === "adopt" ? button("primary", "Go to the Hatchery →", "Open your free Toy Box and adopt a Sendling", () => o.go?.("loc/sendling/play")) : null,
        line.action === "elsewhere" && P?.to ? button("primary", `Go to ${o.nameOf?.(P.to) ?? "the right place"} →`, "Takes you to the building where this is yours to do", () => o.go?.(`loc/${P.to}/play`)) : null,
        line.action === "jump" ? button("ghost", line.state === "ready" ? "Take me to it ↓" : "Show me ↓", "Scrolls to the main thing to do here and puts the keyboard on it", jump) : null,
      ].filter(Boolean),
    );
    jumpBtn = [...acts.children].find((b) => /↓$/.test(b.textContent)) ?? null;
    seen();
  }
  return { el, refresh, jump, seen };
}

/**
 * Sendy celebrates a milestone of yours: engine/celebrate.js, the one celebration kit of the games and the buildings
 * (loaded on first use). req: { kind, title, sub, tier }; "small" is a pop at the edge that never takes a press,
 * "big" a short cut scene any key skips.
 */
export function cheer(req) {
  import("./celebrate.js").then((m) => m.celebrate(req)).catch(() => {});
}

/** Wholly inside the window and inside every scrolling box it sits in (what a player can see without scrolling). */
export function inView(el) {
  if (!shown(el)) return false;
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) return false;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowY === "visible" && cs.overflowX === "visible") continue;
    const q = p.getBoundingClientRect();
    if (r.top < q.top - 1 || r.bottom > q.bottom + 1 || r.left < q.left - 1 || r.right > q.right + 1) return false;
  }
  return true;
}

// --- sections: a building's stations side by side, never taller than the window ------------------------------------
const COL = 330; // the narrowest a station is drawn (a phone's own width decides there)
/** Scrolls each panel between `el` and `stop` (itself included) just far enough to show `el`, its top kept in view. */
function bringUp(el, stop) {
  for (let p = el.parentElement; p && stop.contains(p); p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    const box = p.getBoundingClientRect(), m = el.getBoundingClientRect();
    if (m.bottom > box.bottom - 4) {
      p.scrollTop += Math.max(0, Math.min(m.bottom - box.bottom + 12, m.top - box.top - 8));
      // (a sliver of under 24 px left showing of the block above the main action's own scrolls away too, so the panel
      // starts on a clean edge, as long as the main action's top stays in view)
      let own = el;
      while (own.parentElement && own.parentElement !== p) own = own.parentElement;
      const prev = own.previousElementSibling;
      if (prev) {
        const top = p.getBoundingClientRect().top, left = prev.getBoundingClientRect().bottom - top, d = own.getBoundingClientRect().top - top;
        if (left > 0 && left < 24 && d > 0 && el.getBoundingClientRect().top - d >= top) p.scrollTop += d;
      }
    } else if (m.top < box.top) p.scrollTop -= box.top - m.top + 12;
  }
}
const FRESH = 15000; // ms a newly drawn page may still be turned to its main action's station (its reads can be slow)
/**
 * Lays a building's stations out so its page never scrolls. The grid that holds the stations becomes one row that
 * fills what is left of the window: as many stations in view as fit (four on a wide screen, three on a laptop, one on
 * a phone), each scrolling inside itself when it is tall, its action row pinned at its foot. The rail lists the
 * stations as chips; a chip brings its station into view (on a phone: a segmented control instead of a long page).
 * The rail hides itself while every station is in view at once.
 *
 *   const sec = sections(body, { onMove });   // sec.rail goes beside the page's tabs
 *   sec.refresh();                            // after the page draws or redraws (cheap; safe to call often)
 *   sec.destroy();
 *
 * Nothing is taken out of the page or re-parented: a station off to the side is only scrolled away, so "Take me to
 * it", the story's pointer and the Menu's search still find its buttons and bring them into view. A body with no
 * grid of two or more stations is left as it is (it scrolls inside its own panel).
 */
export function sections(body, { onMove = null, off = null } = {}) {
  const rail = h("nav.place-rail", { "aria-label": "Sections of this page", hidden: true });
  const chips = new Map(); // station → its chip
  let stage = null;
  let list = [];
  let spyT = 0;
  let fresh = Date.now() + FRESH; // until when a newly drawn page may still be turned to its main action
  let auto = null; // the station this page last brought into view by itself
  let touched = false; // the player has moved the row themselves: nothing moves by itself after that
  const touch = () => (touched = true);
  const HANDS = ["wheel", "touchstart", "pointerdown", "keydown"];
  for (const ev of HANDS) body.addEventListener(ev, touch, { passive: true });
  // a section's name: a station's title; for anything else in the grid (a hero's strip), its aria-label or heading
  const wordsOf = (st) => (st.querySelector(":scope > .station-head .station-title")?.textContent ?? st.getAttribute("aria-label") ?? st.querySelector("h2, h3, h4")?.textContent ?? "").replace(/\s+/g, " ").trim();
  const iconOf = (st) => {
    const i = st.querySelector(":scope > .station-head .station-icon");
    return i && !i.firstElementChild ? i.textContent.trim() : "";
  };
  const stationsOf = (g) => [...g.children].filter((c) => c.matches("section.station") && shown(c));
  const partsOf = (g) => [...g.children].filter((c) => shown(c) && (c.matches("section.station") || wordsOf(c))); // (what gets a chip)
  // the grid with the most stations on show (two at least), not one inside a fold or inside another station
  const pick = () => {
    let best = null;
    let n = 1;
    for (const g of body.querySelectorAll(".play-grid")) {
      if (g.closest("details:not([open])") || g.closest(".station")) continue;
      const k = stationsOf(g).length;
      if (k > n) (best = g), (n = k);
    }
    return best;
  };
  const spy = () => {
    spyT = 0;
    if (!stage?.isConnected) return;
    const a = stage.getBoundingClientRect();
    let first = null;
    for (const st of list) {
      const chip = chips.get(st);
      if (!chip) continue;
      const r = st.getBoundingClientRect();
      const on = Math.min(r.right, a.right) - Math.max(r.left, a.left) >= Math.min(r.width, a.width) * 0.6;
      if (on) chip.setAttribute("aria-current", "true");
      else chip.removeAttribute("aria-current");
      if (on) first ??= chip;
    }
    // one stop for Tab in the rail (the arrow keys walk it), and the current chip kept in view in its own row
    const stop = chips.get(list.find((st) => chips.get(st) === document.activeElement)) ?? first ?? chips.get(list[0]);
    for (const c of chips.values()) c.tabIndex = c === stop ? 0 : -1;
    if (first && rail.scrollWidth > rail.clientWidth + 2 && (first.offsetLeft < rail.scrollLeft || first.offsetLeft + first.offsetWidth > rail.scrollLeft + rail.clientWidth)) rail.scrollLeft = Math.max(0, first.offsetLeft - 8);
    onMove?.();
  };
  const onScroll = () => (spyT ||= setTimeout(spy, 80));
  const show = (st, { smooth = true } = {}) => st?.scrollIntoView({ inline: "start", block: "nearest", behavior: smooth && !still() && !document.hidden ? "smooth" : "auto" });
  rail.addEventListener("keydown", (e) => {
    const all = list.map((st) => chips.get(st)).filter(Boolean);
    const i = all.indexOf(document.activeElement);
    const to = i < 0 ? -1 : e.key === "ArrowRight" ? (i + 1) % all.length : e.key === "ArrowLeft" ? (i - 1 + all.length) % all.length : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to].focus();
    all[to].click();
  });
  const unset = () => {
    if (!stage) return;
    stage.classList.remove("place-stage");
    stage.removeEventListener("scroll", onScroll);
    stage.style.removeProperty("--per");
    delete stage.dataset.per;
    for (const p of body.querySelectorAll(".place-pass")) p.classList.remove("place-pass");
    body.classList.remove("is-sections");
    stage = null;
  };
  function refresh() {
    const simple = Boolean(off?.()); // (the page is on its simple card, engine/front.js: one section, no row of them)
    const g = simple ? null : pick();
    if (g !== stage) {
      unset();
      if (g) {
        stage = g;
        g.classList.add("place-stage");
        for (let p = g.parentElement; p && p !== body; p = p.parentElement) p.classList.add("place-pass");
        body.classList.add("is-sections");
        g.addEventListener("scroll", onScroll, { passive: true });
        (fresh = Date.now() + FRESH), (auto = null), (touched = false);
      }
    }
    if (!stage) {
      if (chips.size) rail.replaceChildren(), chips.clear();
      list = [];
      rail.hidden = true;
      // a page with no row of stations scrolls in its own panel: while it is arriving, whatever holds the main action
      // scrolls just far enough to bring it into view (its top kept in view), and nothing moves once the player has
      const main = simple ? null : mainOf(body);
      if (main && !touched && Date.now() < fresh && !inView(main)) bringUp(main, body);
      return;
    }
    // how many stations stand side by side: what fits, and no more columns than there are to fill
    const gap = parseFloat(getComputedStyle(stage).columnGap) || 16;
    const now = partsOf(stage);
    const need = [...stage.children].filter(shown).reduce((n, st) => n + (st.classList.contains("station-wide") ? 2 : 1), 0);
    const per = Math.max(1, Math.min(4, need, Math.floor((stage.clientWidth + gap) / (COL + gap))));
    if (stage.dataset.per !== String(per)) (stage.dataset.per = String(per)), stage.style.setProperty("--per", String(per));
    // the chips: one per station, in order, named as the station is
    const main = mainOf(body);
    const sig = (st) => `${iconOf(st)} ${wordsOf(st)}`;
    if (now.length !== list.length || now.some((st, i) => st !== list[i] || chips.get(st)?.dataset.sig !== sig(st))) {
      const had = list.find((st) => chips.get(st) === document.activeElement);
      list = now;
      chips.clear();
      rail.replaceChildren(
        ...list.map((st) => {
          const name = wordsOf(st) || "Section";
          const chip = h("button.place-chip", { type: "button", "data-tip": `Shows “${name}”`, "data-sig": sig(st), onclick: () => (touch(), show(st)) }, iconOf(st) ? h("span.place-chip-i", { "aria-hidden": "true" }, iconOf(st)) : null, h("span.place-chip-t", name));
          chips.set(st, chip);
          return chip;
        }),
      );
      if (had && chips.get(had)) chips.get(had).focus({ preventScroll: true });
    }
    for (const [st, chip] of chips) {
      const has = Boolean(main) && st.contains(main);
      if (has !== "main" in chip.dataset) has ? (chip.dataset.main = "") : delete chip.dataset.main;
    }
    // the main action stays in view at the foot of its station while the station scrolls under it: its own action row
    // when that is short (a row taller than about half its station would cover what it acts on), else the main button
    // itself, wherever it sits in the station. The station's own action row stands down when it isn't the main's (two
    // things can't both sit at the foot). A tall row elsewhere is not pinned.
    const mst = main?.closest(".place-stage > *") ?? null;
    for (const el of stage.querySelectorAll("[data-lead]")) if (el !== main) delete el.dataset.lead;
    if (main && !("lead" in main.dataset)) main.dataset.lead = "";
    for (const st of list) {
      const row = st.querySelector(":scope > .station-actions");
      if (!row) continue;
      const tall = row.offsetHeight > st.clientHeight * 0.5 || (st === mst && !row.contains(main));
      if (tall !== "tall" in row.dataset) tall ? (row.dataset.tall = "") : delete row.dataset.tall;
    }
    // (a pinned thing can't leave its own parent's box: so what is pinned is the biggest block round the main action that
    // is still short, which travels as far as its parent lets it: the whole station when that block is the station's
    // own child, else the tall block it sits in)
    let pin = null;
    for (let el = main; mst && el && el !== mst; el = el.parentElement) {
      if (el.offsetHeight > mst.clientHeight * 0.45) break;
      pin = el;
    }
    if (pin?.matches(".station-actions") && pin.parentElement === mst && !("tall" in pin.dataset)) pin = null; // (the stylesheet pins it already)
    for (const el of stage.querySelectorAll("[data-pin]")) if (el !== pin) delete el.dataset.pin;
    if (pin && !("pin" in pin.dataset)) pin.dataset.pin = "";
    rail.hidden = !(stage.scrollWidth > stage.clientWidth + 8);
    // while the page is still arriving, the station with the main action is the one in view. Which button that is can
    // change as the page's reads land (a station's own lead may be drawn late), so this follows it, and stops for
    // good once the player moves the row themselves or the page has had a few seconds
    if (main && !touched && Date.now() < fresh) {
      const st = main.closest(".place-stage > *");
      if (st && st !== auto) {
        auto = st;
        const a = stage.getBoundingClientRect(), r = st.getBoundingClientRect();
        if (r.left < a.left - 1 || r.right > a.right + 1) show(st, { smooth: false });
      }
      // on a short screen what stands above the stations (a hero's strip, a notice) can push them under the foot of
      // the page: the page's own panel scrolls just far enough to bring the stations whole into view
      const b = body.getBoundingClientRect(), sr = stage.getBoundingClientRect();
      if (sr.bottom > b.bottom + 1 && sr.top > b.top) body.scrollTop += Math.min(sr.bottom - b.bottom, sr.top - b.top);
      // a main action nothing could pin (inside a scene that clips, or under a tall row): its station scrolls just far
      // enough to show it
      if (st && !inView(main)) {
        const box = st.getBoundingClientRect(), m = main.getBoundingClientRect();
        if (m.bottom > box.bottom - 4) st.scrollTop += m.bottom - box.bottom + 12;
        else if (m.top < box.top) st.scrollTop -= box.top - m.top + 12;
      }
    }
    spy();
  }
  // the window changes size (or the chips' row comes and goes): once things have settled, lay out again
  let roT = 0;
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => (roT ||= setTimeout(() => ((roT = 0), refresh()), 60))) : null;
  ro?.observe(body);
  return {
    rail,
    refresh,
    /** Starts over at the first station with the main action (a page drawn anew for another tab or place). */
    reset: () => ((fresh = Date.now() + FRESH), (auto = null), (touched = false)),
    destroy: () => (ro?.disconnect(), clearTimeout(roT), clearTimeout(spyT), unset(), HANDS.forEach((ev) => body.removeEventListener(ev, touch)), rail.remove()),
  };
}
