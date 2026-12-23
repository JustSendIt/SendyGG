// The simple front: what every building's page opens on (the owner, 2026-12-13: "simplify all of the building function
// UI's so they are as simple and intuitive as possible with as straight forward descriptions and little reading as
// possible so users know exactly what to do when they pull up the building function UI"). One card: the building's
// name, one short line of what you do here, what that takes (an amount, a pick), one big button, what it costs, and
// "More", which opens the whole page as it always was (its tabs, its sections, every other action and explanation).
//
// Nothing is drawn twice or re-parented: the card is the page itself with everything but its lead section out of sight.
// The lead is the section holding the page's main action (placekit.js mainOf over the whole page), so a page that
// redraws as you play (a hero called, a lock opened) moves its card on by itself. Marks a play layer may use:
//   data-front       stays on the card though it is beside the lead, or a kind of thing the card leaves out
//   data-more        inside the lead, but only for "More"
//   data-front-lead  the section to show when nothing on the page is a main action (something to read)
//   data-front-warn  its value takes the place of the card's warning line (the same thing, with the number in it)
//   data-front-warn-first  the same, while something else comes first (no amount on the card yet)
//   data-front-do    on the lead or in it: its value takes the place of the card's line (you have a hero now: not "make one")
//   data-front-cost  beside it: what that takes, "" for nothing to say
//   data-first       a button that goes somewhere you must go first (its value: the building): it stands alone
// place-purpose.js holds the words: do, cost, warn (what can't be undone), more (what in the lead waits behind "More"),
// whole (a page that is all one thing: a market's shelves), look (a guest sees the lead too, above the sign-up).
import { NET } from "../chain.js";
import { h } from "../ui.js";
import { SIGN_UP_LABEL, SIGN_UP_TIP } from "./guest-words.js";
import { FIRST, PURPOSE } from "./place-purpose.js";
import { coinsHere, costUnseen, firstStep, plainLabel } from "./placekit-core.js";
import { mainOf } from "./placekit.js";

const laidOut = (el) => Boolean(el) && !el.hidden && el.getClientRects().length > 0;

/** Opens the whole page when `el` is on it but not on its simple card (a pointer to a button: the story's, the Menu's). */
export function openFor(el) {
  const scene = el?.closest?.(".scene.is-front");
  if (!scene || laidOut(el)) return false;
  scene.dispatchEvent(new CustomEvent("front:more"));
  return true;
}

/**
 * The simple front of one building's page. o: { scene, body, id, full (open whole: a tab or a button was asked for),
 * go(route), signUp(), connectWallet(), nameOf(id), onChange() (the view was switched: lay the page out again) }.
 * Returns { on(), foot, less, refresh(line), measure(f), more(), destroy() }.
 */
export function front(o) {
  const P = PURPOSE[o.id] ?? {};
  let full = Boolean(o.full);
  let play = true; // only the Play tab has a simple front: the Workbench and the Codex are the whole page
  let lead = null;
  let main = null; // the page's main action, found over the whole page (measure)
  const firstText = h("p.front-first-text");
  const firstBtn = h("button.btn.btn-primary.verb-big.front-go", { type: "button", "data-tip": "What to do first" });
  const first = h("div.front-first", { hidden: true }, firstText, firstBtn);
  const cost = P.cost ? h("span.front-cost", h("b", "Cost: "), P.cost) : null;
  const warn = P.warn ? h("span.front-warn", P.warn) : null;
  // what can't be undone, with its number when the page knows it ("Leaving early costs 25%: 250,000 SEND"). While
  // something else comes first the amount isn't on the card, so neither is the number that goes with it
  const tellWarn = () => {
    const d = o.body.querySelector("[data-front-warn]")?.dataset;
    const told = warn && ((o.scene.classList.contains("is-first") ? d?.frontWarnFirst : d?.frontWarn) || P.warn);
    if (warn && warn.textContent !== told) warn.textContent = told;
    // ("the price shown", while none is)
    const now = on() ? (lead?.closest("[data-front-do]") ?? lead?.querySelector("[data-front-do]"))?.dataset : null;
    const c = now?.frontCost ?? (o.scene.classList.contains("is-first") && !o.scene.classList.contains("is-look") ? costUnseen(P.cost) : P.cost);
    const line = o.scene.querySelector(".scene-blurb"), does = now?.frontDo ?? P.do;
    if (line && does && line.textContent !== does) line.textContent = does;
    if (cost && cost.lastChild.data !== c) (cost.hidden = !c), (cost.lastChild.data = c);
  };
  const facts = h(
    "p.front-facts",
    cost,
    warn,
    coinsHere(P) ? h("span.front-practice", { "data-tip": NET.testnet ? "Everything here uses the test network's coins" : "Everything here uses the game's practice coins" }, NET.testnet ? "Test money, not real" : "Practice money, not real") : null,
  );
  const more = h("button.btn.btn-ghost.front-more", { type: "button", "aria-expanded": "false", "data-tip": "Everything else you can do here, and how it works", onclick: () => (set(true), less.focus({ preventScroll: true })) }, "More ▾");
  const less = h("button.btn.btn-ghost.btn-sm.front-less", { type: "button", hidden: true, "data-tip": "Back to the simple view", onclick: () => (set(false), more.focus({ preventScroll: true })) }, "▴ Less");
  const foot = h("div.front-foot", { hidden: true }, first, facts, more);
  const on = () => play && !full;
  const set = (v) => {
    if (full === v) return;
    full = v;
    draw();
    o.onChange?.();
  };
  const onMore = () => set(true);
  o.scene.addEventListener("front:more", onMore);

  function unmark() {
    for (const el of o.body.querySelectorAll(".front-off, .front-on, .front-keep, .front-lead, .front-acts, .front-flat, .front-main")) el.classList.remove("front-off", "front-on", "front-keep", "front-lead", "front-acts", "front-flat", "front-main");
    lead = null;
  }
  function mark() {
    main = mainOf(o.body);
    unmark();
    if (P.whole) return tellWarn(), trim(o.body);
    // the section with the main action in it; nothing to press: the one marked to read, else the page's first
    const top = (el) => { while (el && el.parentElement !== o.body) el = el.parentElement; return el; };
    lead = main ? main.closest("section.station") ?? top(main) : [...o.body.querySelectorAll("[data-front-lead]")].find(laidOut) ?? [...o.body.querySelectorAll("section.station")].find(laidOut) ?? null;
    tellWarn();
    if (!lead) return;
    lead.classList.add("front-lead");
    for (let el = lead; el && el !== o.body; el = el.parentElement) {
      el.classList.add("front-on");
      for (const sib of el.parentElement.children) if (sib !== el && !sib.matches("[data-front]")) sib.classList.add("front-off");
    }
    // the way down to the main action stays, whatever the card leaves out round it
    for (let el = main; el && el !== lead; el = el.parentElement) el.classList.add("front-keep");
    main?.classList.add("front-main");
    lead.classList.toggle("front-acts", Boolean(main)); // (something to press: the characters' lines and the meters can wait)
    trim(lead);
  }
  /** What in `root` waits behind "More": the parts marked data-more, and the building's own list (place-purpose.js more). */
  function trim(root) {
    for (const el of root.querySelectorAll(["[data-more]", P.more].filter(Boolean).join(", "))) {
      if (el.matches("[data-front]") || (main && el.contains(main))) continue;
      el.classList.add("front-off");
      // (what stood beside it, at any depth, has the whole width now; a row of numbers or buttons stays a row)
      if (el.matches(".stat, .chip, .reward, .loot, .field, .row, li, small, [class*=-person]")) continue;
      for (let row = el.parentElement; row && row !== root; row = row.parentElement) if (!row.matches(".row, .station-actions, .grid, li")) row.classList.add("front-flat");
    }
  }
  const draw = () => {
    const s = on();
    o.scene.classList.toggle("is-front", s);
    o.scene.classList.toggle("is-whole", s && Boolean(P.whole));
    foot.hidden = !s;
    less.hidden = s || !play;
    more.setAttribute("aria-expanded", String(full));
    if (!s) unmark(), tellWarn(), o.scene.classList.remove("is-first", "is-look");
  };
  return {
    on,
    foot,
    less,
    more: () => set(true),
    /** The page's main action, as measure() last found it over the whole page. */
    main: () => (main?.isConnected ? main : null),
    /** Which tab is drawn: only Play has a simple front. */
    tab(isPlay) {
      play = isPlay;
      draw();
    },
    /** Finds the lead afresh, over the whole page (the card's own hiding set aside while it looks: nothing paints between). */
    measure() {
      if (!on()) return;
      const at = o.body.scrollTop;
      o.scene.classList.remove("is-front");
      mark();
      o.scene.classList.add("is-front");
      if (o.body.scrollTop !== at) o.body.scrollTop = at;
    },
    /** The page redrew something the card stands on: its button, its lead, or a part that waits behind "More" (cheap). */
    stale() {
      if (!on() || P.whole) return false;
      if (!main) return Boolean(o.body.querySelector(".verb-big, .btn-primary, [data-main]"));
      if (!main.isConnected || !lead?.isConnected) return true;
      if (!main.closest(".station-glow") && o.body.querySelector(".station-glow .verb-big:not(:disabled)")) return true; // (the page's lead section landed after another)
      return Boolean(P.more) && [...lead.querySelectorAll(P.more)].some((el) => !el.matches(".front-off, [data-front]") && !el.contains(main));
    },
    /** The player's state (placekit-core.js nowLine): can't do it yet → the one button is what to do first, and goes there. */
    refresh(line) {
      if (!on()) return;
      // (the page's own main action may be the way to somewhere else you must go first: the same one line, one button)
      const own = main?.isConnected && "first" in main.dataset ? main : null;
      const f = firstStep(line, { to: P.to, nameOf: o.nameOf, signUp: SIGN_UP_LABEL, look: P.look }) ?? (own ? { action: "own", text: FIRST[own.dataset.first] ?? FIRST[""], label: plainLabel(own.querySelector(".verb-label")?.textContent ?? own.textContent).replace(/\s*[→▶]$/, ""), tip: own.dataset.tip } : null);
      first.hidden = !f;
      o.scene.classList.toggle("is-first", Boolean(f));
      o.scene.classList.toggle("is-look", f?.action === "signup" && Boolean(P.look));
      tellWarn();
      if (!f) return;
      if (firstText.textContent !== f.text) firstText.textContent = f.text;
      if (firstBtn.textContent !== f.label) firstBtn.textContent = f.label;
      firstBtn.dataset.tip = f.action === "signup" ? SIGN_UP_TIP : f.tip;
      for (const k of ["step", "fn"]) f.action === "own" && own.dataset[k] ? (firstBtn.dataset[k] = own.dataset[k]) : delete firstBtn.dataset[k];
      firstBtn.onclick = () => (f.action === "own" ? own.click() : f.action === "signup" ? o.signUp?.() : f.action === "wallet" ? o.connectWallet?.() : o.go?.(f.route));
    },
    destroy: () => o.scene.removeEventListener("front:more", onMore),
  };
}
