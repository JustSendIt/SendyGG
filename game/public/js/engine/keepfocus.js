// Keeping the keyboard's place through a redraw (the interface audit, 2026-12-08: the HUD is rebuilt on a timer and
// after every action, and whatever had focus was thrown away, so Tab started again from the top of the page).
//
//   const mark = focusMark(root);   // before the nodes are replaced: what has focus inside root (null: nothing)
//   …replace root's children…
//   refocus(root, mark);            // after: the same control in the new nodes takes focus again
//
// A control is found again by its id, else by what kind it is (tag and first two classes) and which one of that kind
// it was; if that kind is gone, nothing is focused (never a neighbour: a press must not land on another button).
// keepScroll(root, selectors) does the same for scrollers inside root. Pure DOM, no state: game/meta/test/shell-fixes.test.mjs.

export const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

const kindOf = (el) => (el.id ? `#${el.id}` : `${el.tagName}.${el.classList?.[0] ?? ""}.${el.classList?.[1] ?? ""}`);

/** What has focus inside `root` (null: nothing there), to hand to refocus() once root is redrawn. */
export function focusMark(root, doc = globalThis.document) {
  const a = doc?.activeElement;
  if (!a || a === doc.body || !root?.contains?.(a) || a === root) return null;
  const kind = kindOf(a);
  const same = [...root.querySelectorAll(FOCUSABLE)].filter((x) => kindOf(x) === kind);
  const mark = { kind, nth: Math.max(0, same.indexOf(a)) };
  // a text field keeps its caret too
  if (typeof a.selectionStart === "number") (mark.sel = [a.selectionStart, a.selectionEnd]), (mark.value = a.value);
  return mark;
}

/** Gives focus back to the control `mark` names, in root's new nodes. Returns the element, or null. */
export function refocus(root, mark) {
  if (!mark || !root) return null;
  const same = [...root.querySelectorAll(FOCUSABLE)].filter((x) => kindOf(x) === mark.kind);
  const to = same[mark.nth] ?? null;
  if (!to || to.disabled) return null;
  to.focus({ preventScroll: true });
  if (mark.sel && typeof to.setSelectionRange === "function" && to.value === mark.value) {
    try {
      to.setSelectionRange(mark.sel[0], mark.sel[1]);
    } catch {}
  }
  return to;
}

/** Where root's scrollers (`selectors`, and root itself) stand; call the result after the redraw to put them back. */
export function keepScroll(root, selectors = []) {
  const read = (sel) => (sel ? root.querySelector(sel) : root);
  const was = [null, ...selectors].map((sel) => {
    const e = read(sel);
    return e ? [sel, e.scrollTop, e.scrollLeft] : null;
  });
  return () => {
    for (const w of was) {
      if (!w) continue;
      const e = read(w[0]);
      if (e) (e.scrollTop = w[1]), (e.scrollLeft = w[2]);
    }
  };
}
