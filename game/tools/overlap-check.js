// The page's overlaps (the owner, 2026-12-06: "Make sure there are no overlaps of UI"): every visible control and every
// visible piece of text, boxed, and every pair whose boxes cross. A pair is fine when one holds the other (a button and
// its label), or when one sits in a layer that is meant to cover the page (a sheet, the Menu, a dialog, the tip, the
// loader, a toast, Sendy's talk box) and the other is under it. Text is boxed by its own glyph runs, not its element.
// Paste-in for playtest.mjs step files (tools/route-sweep-steps.js uses it): defines overlapCheck() → { n, pairs }.
function overlapCheck({ min = 4 } = {}) {
  const LAYER = '.meta-sheet.open, .meta-menu.open, .sheet.open, .dlg.open, .modal, [role="dialog"], [aria-modal="true"], .meta-talk.open, .tip-bubble, .more-below, .sl-load, .lp-wrap, .title-screen'; // (a toast is checked: it must not cover a control)
  const CONTROL = 'button, a.btn, a[href], [role="button"], [role="tab"], input:not([type="hidden"]), select, textarea, summary';
  const SKIP = ".meta-labels, .meta-labels *, canvas, svg *, [aria-hidden='true'], .tip-bubble *";
  const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : "") + ` "${(e.getAttribute("aria-label") || e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 22)}"`;
  const onScreen = (r) => r.width >= 2 && r.height >= 2 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  const seen = (e) => e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true;
  // a box clipped away by a scrolling or overflow-hidden ancestor isn't on screen
  const clip = (e, r, self = false) => {
    let out = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let a = self ? e : e.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (/(auto|scroll|hidden|clip)/.test(s.overflow + s.overflowX + s.overflowY)) {
        const c = a.getBoundingClientRect();
        out = { left: Math.max(out.left, c.left), top: Math.max(out.top, c.top), right: Math.min(out.right, c.right), bottom: Math.min(out.bottom, c.bottom) };
      }
    }
    return out.right - out.left >= 2 && out.bottom - out.top >= 2 ? out : null;
  };
  const items = [];
  for (const e of document.querySelectorAll(CONTROL)) {
    if (e.matches(SKIP) || !seen(e)) continue;
    const r = e.getBoundingClientRect();
    if (!onScreen(r)) continue;
    const b = clip(e, r);
    if (b) items.push({ e, b, kind: "control" });
  }
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textEls = new Map();
  for (let n; (n = tw.nextNode());) {
    if (!/[\p{L}\p{N}]/u.test(n.nodeValue)) continue;
    const e = n.parentElement;
    if (!e || e.matches(SKIP) || e.closest(CONTROL) || !seen(e)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (!onScreen(r)) continue;
      const u = textEls.get(e) ?? { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      textEls.set(e, { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) });
    }
  }
  for (const [e, r] of textEls) {
    const b = clip(e, { ...r, width: r.right - r.left, height: r.bottom - r.top }, true); // (its own overflow clips its text too: an ellipsis)
    if (b) items.push({ e, b, kind: "text" });
  }
  const layerOf = (e) => e.closest(LAYER);
  const pairs = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const A = items[i], B = items[j];
      const w = Math.min(A.b.right, B.b.right) - Math.max(A.b.left, B.b.left), hgt = Math.min(A.b.bottom, B.b.bottom) - Math.max(A.b.top, B.b.top);
      if (w < min || hgt < min) continue;
      if (A.e.contains(B.e) || B.e.contains(A.e)) continue;
      // a small control set on a bigger one (the minimap's + and −, a badge on a button) is meant to sit there
      const area = (x) => (x.right - x.left) * (x.bottom - x.top), inside = (x, y) => x.left >= y.left - 1 && x.top >= y.top - 1 && x.right <= y.right + 1 && x.bottom <= y.bottom + 1;
      if (A.kind === "control" && B.kind === "control" && ((inside(A.b, B.b) && area(B.b) >= 4 * area(A.b)) || (inside(B.b, A.b) && area(A.b) >= 4 * area(B.b)))) continue;
      const la = layerOf(A.e), lb = layerOf(B.e);
      if (la !== lb && (!la || !lb || !la.contains(lb) && !lb.contains(la))) continue; // (one is in a layer over the other)
      // what's actually painted at the middle of the shared box: if neither, the pair is hidden by something else
      const x = (Math.max(A.b.left, B.b.left) + Math.min(A.b.right, B.b.right)) / 2, y = (Math.max(A.b.top, B.b.top) + Math.min(A.b.bottom, B.b.bottom)) / 2;
      const top = document.elementFromPoint(x, y);
      if (top && !A.e.contains(top) && !B.e.contains(top) && !top.contains(A.e) && !top.contains(B.e) && top.closest(LAYER) && top.closest(LAYER) !== la) continue;
      pairs.push({ a: name(A.e), b: name(B.e), kinds: `${A.kind}/${B.kind}`, w: Math.round(w), h: Math.round(hgt), at: [Math.round(x), Math.round(y)] });
    }
  return { n: items.length, pairs };
}
