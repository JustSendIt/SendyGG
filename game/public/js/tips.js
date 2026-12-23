// Button tips on desktop (the owner, 2026-12-06: "Add short descriptions of buttons that pop up on hover … for all buttons
// on desktop view so users know quickly and easily what the button they are clicking on is"). One bubble for the whole
// page, after the way sendrh.com does it (JustSendIt public/tips.js):
//   - the words are the control's data-tip (what it DOES); an icon-only control with only an aria-label shows that;
//   - shown after a short hover, and at once when the keyboard (Tab, the arrows) moves focus to it; hidden on leave, a
//     press, scroll, resize or Esc (a screen focusing its own first button shows nothing);
//   - kept inside the screen, above the control (below when there's no room above), never on top of it;
//   - only where there's a fine, hovering pointer (a mouse): on touch nothing ever pops up over the game;
//   - a disabled control keeps its native title (no pointer or focus events reach it, so the bubble can't).
//   - what isn't a control but carries a tip (INFO_TARGETS: a pill that only shows a number, a trophy, a chip, a ticked
//     setting's label) gets the same bubble on hover and on keyboard focus, and on a touch screen a tap on it shows its
//     words for a few seconds: the one place a tip is the only explanation (the interface audit, 2026-12-08). A control's
//     tap is still only its action.
// Every page loads it: the app through ui.js, Golf, Sports and Racing and the Kingdom Realm's pages by a <script> tag.
// game/meta/test/tips.test.mjs certifies that every control TIP_TARGETS reaches carries a data-tip.

/** What gets a tip: the same set the coverage test checks (class TOKEN matching, so a.btn is not a.oauth-btn). */
export const TIP_TARGETS = 'button, a.btn, [role="button"], [role="tab"], input[type="button"], input[type="submit"]';

/** What else may show a tip: anything carrying a data-tip that isn't one of the controls above, and a label round a
 *  ticked setting that carries one (the label's words are what the pointer is on). */
export const INFO_TARGETS = "[data-tip], label:has(> input[data-tip])";
const TOUCH_MS = 3600; // how long a tapped tip stays on a touch screen

const HOVER_DELAY = 350; // long enough that sweeping across a toolbar doesn't strobe
const GAP = 10; // clear air between the control and the bubble, so it never covers it
const EDGE = 8; // kept this far inside the screen

/**
 * A tip on a building's simple card (engine/front.js): what the button does, without the contract function's name
 * ("bribeDeposit(gauge, …): moves your SEND …" → "Moves your SEND …"), or null when nothing plain is left.
 */
export function plainTip(t) {
  const fn = "[a-z]\\w*[A-Z]\\w*(?:\\([^)]*\\))?";
  const s = t
    .replace(new RegExp(`^${fn}(?:(?:,| then| and| or) ${fn})*:\\s*`), "")
    .replace(/\s*\([^()]*\b[a-z]+[A-Z]\w*[^()]*\)/g, "");
  const first = s.split(/(?<=[.!?])\s/)[0].replace(/:$/, ".");
  return /\b[a-z]+[A-Z]\w*/.test(first) ? null : first.charAt(0).toUpperCase() + first.slice(1);
}

/** The words a control's tip shows, or null. */
export function tipFor(el) {
  const d = el.getAttribute("data-tip")?.trim();
  if (d) return el.closest?.(".is-front") ? plainTip(d) : d;
  if (el.tagName === "LABEL") return el.querySelector(":scope > input[data-tip]")?.getAttribute("data-tip")?.trim() || null;
  const al = el.getAttribute("aria-label")?.trim();
  return al && !/[A-Za-z]/.test(el.textContent ?? "") ? al : null; // (an icon-only control's name stands in)
}

function install() {
  if (window.__sendyTips) return;
  window.__sendyTips = true;
  const desktop = matchMedia("(hover: hover) and (pointer: fine)");
  const css = document.createElement("style");
  css.textContent = `
  .tip-bubble { position: fixed; z-index: 2147483600; left: 0; top: 0; max-width: min(300px, calc(100vw - 16px)); padding: 0.45rem 0.7rem;
    border-radius: 12px; background: #f4f6f0; color: #141a12; border: 1.5px solid #7e9a00; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
    font: 700 max(var(--text-floor, 14px), 0.85rem)/1.35 Rubik, system-ui, sans-serif; letter-spacing: 0; text-transform: none;
    pointer-events: none; opacity: 0; transform: translateY(3px); transition: opacity 0.12s ease, transform 0.12s ease; }
  .tip-bubble.is-on { opacity: 1; transform: none; }
  .tip-bubble[hidden] { display: none; }
  @media (prefers-reduced-motion: reduce) { .tip-bubble { transition: none; transform: none; } }
  html.motion-off .tip-bubble { transition: none; transform: none; }`;
  document.head.append(css);
  const bubble = document.createElement("div");
  bubble.className = "tip-bubble";
  bubble.id = "tip-bubble";
  bubble.setAttribute("role", "tooltip");
  bubble.hidden = true;
  document.body.append(bubble);
  let current = null, timer = 0;

  function place(el) {
    const r = el.getBoundingClientRect();
    bubble.hidden = false;
    const b = bubble.getBoundingClientRect();
    const roomAbove = r.top - GAP - b.height >= EDGE, roomBelow = r.bottom + GAP + b.height <= innerHeight - EDGE;
    let top;
    if (roomAbove) top = r.top - GAP - b.height;
    else if (roomBelow) top = r.bottom + GAP;
    else {
      // no room above or below (a tall control): beside it, on the roomier side, still clear of it
      const right = innerWidth - r.right >= r.left;
      bubble.style.left = `${Math.round(right ? Math.min(r.right + GAP, innerWidth - EDGE - b.width) : Math.max(EDGE, r.left - GAP - b.width))}px`;
      bubble.style.top = `${Math.round(Math.max(EDGE, Math.min(r.top + r.height / 2 - b.height / 2, innerHeight - EDGE - b.height)))}px`;
      return;
    }
    const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - b.width / 2, innerWidth - EDGE - b.width));
    bubble.style.left = `${Math.round(left)}px`;
    bubble.style.top = `${Math.round(top)}px`;
  }
  function show(el) {
    const text = tipFor(el);
    if (!text || !el.isConnected) return;
    // one description, not two: a live control's native title would pop up beside ours (a disabled one keeps it)
    if (el.title && !el.disabled) (el.dataset.tipTitle ??= el.title), el.removeAttribute("title");
    current = el;
    bubble.textContent = text;
    place(el);
    el.setAttribute("aria-describedby", "tip-bubble");
    requestAnimationFrame(() => current === el && bubble.classList.add("is-on"));
  }
  function hide() {
    clearTimeout(timer);
    if (current?.getAttribute("aria-describedby") === "tip-bubble") current.removeAttribute("aria-describedby");
    current = null;
    bubble.classList.remove("is-on");
    bubble.hidden = true;
  }
  const targetOf = (t) => {
    if (!(t instanceof Element)) return null;
    const el = t.closest(TIP_TARGETS) ?? t.closest(INFO_TARGETS);
    return el && !el.disabled && tipFor(el) ? el : null;
  };
  const anyTarget = `${TIP_TARGETS}, ${INFO_TARGETS}`;

  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse" || !desktop.matches) return;
    const el = targetOf(e.target);
    if (el === current) return;
    hide();
    if (el) timer = setTimeout(() => show(el), HOVER_DELAY);
  });
  document.addEventListener("pointerout", (e) => {
    if (!current && !timer) return;
    const to = e.relatedTarget instanceof Element ? e.relatedTarget.closest(anyTarget) : null;
    if (to !== current) hide();
  });
  // keyboard focus: only when the player moved it (Tab, the arrows), not when a screen focuses its first button itself
  let navKeyAt = 0;
  document.addEventListener("keydown", (e) => (navKeyAt = /^(Tab|Arrow|Home$|End$|Page)/.test(e.key) ? performance.now() : 0), true);
  document.addEventListener("focusin", (e) => {
    if (!desktop.matches || performance.now() - navKeyAt > 1000) return;
    const el = targetOf(e.target);
    if (el) (hide(), show(el));
  });
  document.addEventListener("focusout", () => hide());
  document.addEventListener("pointerdown", () => hide(), true);
  // a touch screen: a tap on something that only shows a value (never a control, a field or a link) says what it is
  document.addEventListener("click", (e) => {
    if (desktop.matches || !(e.target instanceof Element)) return;
    if (e.target.closest(`${TIP_TARGETS}, a, input, select, textarea, label, summary`)) return;
    const el = e.target.closest("[data-tip]");
    if (!el || !tipFor(el)) return;
    hide();
    show(el);
    timer = setTimeout(hide, TOUCH_MS);
  });
  document.addEventListener("keydown", (e) => e.key === "Escape" && current && hide(), true);
  addEventListener("scroll", () => current && hide(), true);
  addEventListener("resize", () => current && hide());
  desktop.addEventListener?.("change", () => !desktop.matches && hide());
}

if (typeof document !== "undefined") {
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install, { once: true });
}
