// Keyboard focus for anything that opens over the page: a modal, a sheet, a panel, a card, the launch pad.
//
//   const release = trapFocus(el, { initial, onEscape });
//   …
//   release();
//
// trapFocus(el) moves focus into `el`, keeps Tab and Shift+Tab inside it, makes everything behind it inert (the
// `inert` attribute plus aria-hidden="true", so neither a keyboard nor a screen reader reaches it), and release() undoes
// all of that and puts focus back on whatever had it when the trap began (the button that opened the window).
//
//   initial     where focus lands: an element, a selector inside el, or a function returning an element. Without it
//               (or when it finds nothing): the first control of el that takes Tab, else el itself
//   onEscape    called when Escape is pressed while this is the top trap; the key then goes no further (the page behind
//               never also "goes back"). Usually: the window's own close, which calls release()
//   returnTo    where focus goes on release when what opened the window is gone (an element, or a function)
//   keep        more selectors that stay usable behind the trap (always kept: the toasts, the step strip, the tips,
//               and anything marked data-focus-keep)
//   modal       false for a window beside the page that leaves the page usable (a side sheet, role="dialog" with
//               aria-modal="false"): focus still moves in and comes back, and Escape is still its own while focus is
//               inside it, but nothing behind is made inert and Tab is left alone
//
// Traps stack: a window opened from inside another takes the keys until it is released, then the one below has them
// again. A window taken off the page without its release being called is released by itself. Escape is answered after
// the control it was pressed in (a field that uses Escape and calls preventDefault keeps it).
//
// A window that rebuilds its own content keeps its trap, and its place:
//
//   const back = holdFocus(el);   // before the rebuild: remembers which control has focus
//   …replace what is inside el…
//   back?.();                     // after: focus is on the control that now stands where that one stood
//
// (keepFocus(el, rebuild) is the same in one call.)
//
// The choices are plain functions (nextStop, behind, sameSpot), tested without a browser in
// game/meta/test/focus.test.mjs; nothing here touches the document until it is called.

/** What takes Tab inside a window: links, buttons, fields, and anything given a tab stop. */
export const TABBABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]';
/** What stays usable behind every trap: the page's own announcements and anything that asks to be kept. */
export const KEEP = "#toast-zone, #act-steps, #tip-bubble, #fx-canvas, [data-focus-keep]";

/**
 * Where Tab goes next. stops: the window's tab stops in order; active: the one that has focus (or anything else);
 * back: Shift+Tab. Returns the stop to focus, or null to let the browser move on by itself (focus is inside and not
 * at an edge). With no stops there is nothing to move to: null, and the caller keeps focus on the window.
 */
export function nextStop(stops, active, back = false) {
  if (!stops.length) return null;
  const i = stops.indexOf(active);
  if (i < 0) return back ? stops[stops.length - 1] : stops[0]; // focus is outside (or on the window itself): come in
  if (back && i === 0) return stops[stops.length - 1];
  if (!back && i === stops.length - 1) return stops[0];
  return null;
}

/**
 * Everything behind a window: for `el` and each of its ancestors below `top`, the siblings that are not it. `kept(node)`
 * says which to leave alone. Works on anything with parentElement and children (the tests use plain objects).
 */
export function behind(el, top, kept = () => false) {
  const out = [];
  for (let node = el; node && node !== top; node = node.parentElement) {
    const parent = node.parentElement;
    if (!parent || parent === top) break; // (top's own children are not looked at: the page's <head>)
    for (const sib of parent.children) if (sib !== node && !kept(sib)) out.push(sib);
  }
  return out;
}

/**
 * The control in a rebuilt list that stands where `was` stood: the same id, else the same name (aria-label, else its
 * words) at the nearest turn, else the same turn among the controls. was: { id, name, index }; now: [{ id, name }].
 * Returns an index into `now`, or -1.
 */
export function sameSpot(was, now) {
  if (!was || !now.length) return -1;
  if (was.id) {
    const i = now.findIndex((n) => n.id === was.id);
    if (i >= 0) return i;
  }
  if (was.name) {
    let best = -1;
    now.forEach((n, i) => {
      if (n.name === was.name && (best < 0 || Math.abs(i - was.index) < Math.abs(best - was.index))) best = i;
    });
    if (best >= 0) return best;
  }
  return Math.min(Math.max(was.index, 0), now.length - 1);
}

const stack = []; // the open traps, the top one last
let listening = false;

const usable = (n) => !n.disabled && n.getAttribute?.("aria-hidden") !== "true" && !n.closest?.("[inert]") && (n.getClientRects?.().length ?? 1) > 0;
/** The tab stops of `el`, in order (what Tab reaches: shown, enabled, not tabindex="-1"). */
export function stopsOf(el) {
  return [...el.querySelectorAll(TABBABLE)].filter((n) => n.tabIndex >= 0 && usable(n) && (n.tagName !== "INPUT" || n.type !== "radio" || n.checked || !el.querySelector(`input[type="radio"][name="${n.name}"]:checked`)));
}
const nameOf = (n) => (n.getAttribute?.("aria-label") || n.textContent || n.value || "").replace(/\s+/g, " ").trim().slice(0, 60);

// a window that left the page without its release: let go of it (what it made inert would otherwise stay so)
const prune = () => {
  for (const t of [...stack]) if (t.el.isConnected === false) t.release();
};
// Tab: the top modal window keeps it (before the page's own keys)
function onTab(e) {
  if (e.key !== "Tab") return;
  prune();
  const top = stack.findLast((t) => t.modal);
  if (!top) return;
  const stops = stopsOf(top.el);
  const to = nextStop(stops, document.activeElement, e.shiftKey);
  if (to) {
    e.preventDefault();
    to.focus();
  } else if (!stops.length || !top.el.contains(document.activeElement)) {
    e.preventDefault();
    top.el.focus();
  }
}
// Escape: the top window's (a modal one always; one beside the page while focus is inside it), after the control it
// was pressed in has had it, and then it goes no further (the page behind never also "goes back")
function onEsc(e) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  prune();
  const top = stack.findLast((t) => t.modal || t.el.contains(document.activeElement));
  if (!top) return;
  e.stopPropagation();
  if (!top.onEscape) return;
  e.preventDefault();
  top.onEscape(e);
}

/**
 * Traps focus in `el` (see the top of this file). Returns release(), which also carries release.refocus() (put focus
 * back inside after a rebuild) and release.el.
 */
export function trapFocus(el, { initial = null, onEscape = null, returnTo = null, keep = "", modal = true } = {}) {
  if (typeof document === "undefined" || !el) return Object.assign(() => {}, { refocus() {}, el });
  prune();
  const opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  const keepSel = keep ? `${KEEP}, ${keep}` : KEEP;
  // what is behind: inert, and hidden from a screen reader (each one's old state is put back on release; one already
  // inert, say by the trap below this one, is left as it is)
  const hidden = [];
  if (modal) {
    for (const node of behind(el, document.body.parentElement, (n) => n.matches?.(keepSel) || n.tagName === "SCRIPT" || n.tagName === "STYLE" || n.tagName === "LINK")) {
      if (node.inert) continue;
      hidden.push([node, node.getAttribute("aria-hidden")]);
      node.inert = true;
      node.setAttribute("aria-hidden", "true");
    }
  }
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1"); // (so the window itself can hold focus when it has no control)
  const trap = { el, onEscape, modal, release: () => release() };
  stack.push(trap);
  if (!listening) {
    listening = true;
    document.addEventListener("keydown", onTab, true);
    document.addEventListener("keydown", onEsc);
  }
  const refocus = () => {
    if (stack[stack.length - 1] !== trap || el.contains(document.activeElement)) return;
    let to = typeof initial === "function" ? initial() : typeof initial === "string" ? el.querySelector(initial) : initial;
    if (!to || !el.contains(to) || !usable(to)) to = stopsOf(el)[0] ?? el;
    to.focus({ preventScroll: true });
  };
  refocus();
  // taken off the page by something other than its own close: released all the same
  const gone = typeof MutationObserver === "function" && el.parentNode ? new MutationObserver(() => el.isConnected || release()) : null;
  gone?.observe(el.parentNode, { childList: true });
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    gone?.disconnect();
    const i = stack.indexOf(trap);
    if (i >= 0) stack.splice(i, 1);
    for (const [node, was] of hidden) {
      node.inert = false;
      if (was === null) node.removeAttribute("aria-hidden");
      else node.setAttribute("aria-hidden", was);
    }
    if (!stack.length && listening) {
      listening = false;
      document.removeEventListener("keydown", onTab, true);
      document.removeEventListener("keydown", onEsc);
    }
    // back to what opened it (when that is gone: returnTo), unless focus has already been put somewhere of its own
    const inside = el.contains(document.activeElement) || document.activeElement === document.body || !document.activeElement;
    if (!inside) return;
    // (an opener that is only a container focus fell back to, the page's own <main> say, gives way to returnTo)
    const alt = typeof returnTo === "function" ? returnTo() : returnTo;
    const control = opener && (opener.tabIndex >= 0 || opener.matches?.("button, a[href], input, select, textarea, summary, [role='button']"));
    const back = opener?.isConnected && usable(opener) && (control || !alt) ? opener : alt;
    back?.focus?.({ preventScroll: true });
  };
  return Object.assign(release, { refocus, el });
}

/**
 * Before a rebuild of what is inside `el`: remembers the control that has focus. Returns the function to call after
 * the rebuild, which puts focus on the control that stands where that one stood (sameSpot), with a text box's caret.
 * When focus is not inside `el` it remembers nothing and the returned function does nothing.
 */
export function holdFocus(el) {
  if (typeof document === "undefined" || !el) return () => {};
  const act = document.activeElement;
  if (!act || act === el || !el.contains(act)) return () => {};
  const was = { id: act.id || "", name: nameOf(act), index: [...el.querySelectorAll(TABBABLE)].indexOf(act), start: caret(act, "selectionStart"), end: caret(act, "selectionEnd") };
  return () => {
    if (el.contains(document.activeElement)) return; // (the rebuild kept it, or put focus somewhere itself)
    const now = [...el.querySelectorAll(TABBABLE)].filter(usable);
    const to = now[sameSpot(was, now.map((n) => ({ id: n.id || "", name: nameOf(n) })))];
    if (!to) return void (stack[stack.length - 1]?.el === el && el.focus({ preventScroll: true }));
    to.focus({ preventScroll: true });
    if (was.start != null) {
      try {
        to.setSelectionRange(was.start, was.end);
      } catch {}
    }
  };
}
/** holdFocus around rebuild(): runs it and puts focus back in place. Returns what rebuild() returned. */
export function keepFocus(el, rebuild) {
  const back = holdFocus(el);
  const out = rebuild();
  back();
  return out;
}
const caret = (n, k) => {
  try {
    return n[k] ?? null;
  } catch {
    return null;
  }
};

/** How many traps are open (the tests, and a window that wants to know whether it is the top one). */
export const trapDepth = () => stack.length;
