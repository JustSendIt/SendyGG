// "More below" (the owner, 2026-12-06: "… the rest of what needs to be scrolled to is easily anchored to on that page
// through a button at the bottom of the page or prompt them simply to read more"): a sheet, a card or a page with more
// below its fold shows one small button on its bottom edge, "More below: <the next heading> ↓". A press (or Enter) brings
// that heading up; at the end it goes. It floats over the scroller (it never goes into another screen's DOM), one per
// scroller, and moves with it. Reduced motion: a jump, not a glide. Every page loads it with the tips (ui.js, pagemenu.js).

/** What scrolls: the world's sheets and Menu, the engine's sheets, the launch pad's cards and panels, the modals (and the page). */
export const MORE_SCROLLERS = ".meta-sheet-body, .sheet-body, .meta-menu-scroll, .lp-card, .lp-panel, .lp-guide-card, .modal-card";
const HEADS = "h2, h3, h4, legend, summary, [data-anchor]";
/** A heading's name for the button: whole, or its part after the last colon, or nothing when neither fits. */
export function moreName(text, max = 24) {
  const name = String(text ?? "").replace(/\s+/g, " ").trim().replace(/^[^\p{L}\p{N}]+/u, "");
  if (name.length <= max) return name;
  const tail = name.split(": ").at(-1).trim();
  return tail.length <= max ? tail : "";
}
const SLACK = 32; // px of content under the fold that don't count as "more"

function install() {
  if (window.__sendyMore) return;
  window.__sendyMore = true;
  const css = document.createElement("style");
  css.textContent = `
  .more-below { position: fixed; z-index: 2147482000; display: inline-flex; align-items: center; gap: 0.35rem; max-width: min(320px, calc(100vw - 24px));
    padding: 0.32rem 0.8rem; border-radius: 999px; border: 1.5px solid #7e9a00; background: #f4f6f0; color: #141a12; cursor: pointer;
    font: 800 max(var(--text-floor, 14px), 0.8rem)/1.2 Rubik, system-ui, sans-serif; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
    white-space: nowrap; transform: translateX(-50%); }
  .more-below:hover { background: #ffffff; border-color: #c6f000; }
  .more-below:focus-visible { outline: 3px solid #c6f000; outline-offset: 2px; }
  .more-below[hidden] { display: none; }
  html.ui-off .more-below { display: none; }
  body:has(> #toast-zone > *) > .more-below { visibility: hidden; }`; // (a message shows at the same edge: it comes first)
  document.head.append(css);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const pins = new Map(); // scroller (or the page) → its button
  const page = document.scrollingElement;

  // how far down a button may sit: the screen's bottom, or the top of a phone's bottom dock (the HUD's ☰ 🔔 🔊 🙈, which
  // stays usable under everything; --dock-h is a calc() that doesn't parse, so the dock itself is measured)
  const floor = () => {
    const dock = document.querySelector(".hud-menu");
    if (!dock || getComputedStyle(dock).position !== "fixed") return innerHeight;
    const d = dock.getBoundingClientRect();
    return d.height > 0 && d.top > 0 && d.top < innerHeight ? d.top : innerHeight;
  };
  const nextHead = (sc, bottom) => [...sc.querySelectorAll(HEADS)].find((hd) => hd.getBoundingClientRect().top > bottom - 12 && hd.offsetParent);
  // the next heading's name when it fits whole ("Sendy Universe: The Ascension" goes by its last part), else just "More below"
  const label = (hd) => {
    const name = hd ? moreName(hd.textContent) : "";
    return name ? `More below: ${name}` : "More below";
  };
  function pinFor(sc) {
    let b = pins.get(sc);
    if (!b) {
      b = document.createElement("button");
      b.type = "button";
      b.className = "more-below";
      b.dataset.tip = "Scroll down to the next part (the rest is below)";
      b.addEventListener("click", () => {
        const low = floor();
        const r = sc === page ? { top: 0, bottom: low } : sc.getBoundingClientRect();
        const view = { top: r.top, bottom: Math.min(r.bottom, low) };
        const hd = nextHead(sc, view.bottom);
        const behavior = reduced.matches || document.documentElement.classList.contains("motion-off") ? "auto" : "smooth";
        if (hd) hd.scrollIntoView({ block: "start", behavior });
        else (sc === page ? window : sc).scrollBy({ top: (view.bottom - view.top) * 0.8, behavior });
      });
      document.body.append(b);
      pins.set(sc, b);
    }
    return b;
  }
  function update() {
    const live = new Set();
    const low = floor();
    for (const sc of document.querySelectorAll(MORE_SCROLLERS)) {
      if (!sc.isConnected || !(sc.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true)) continue;
      const more = sc.scrollHeight - sc.clientHeight - sc.scrollTop;
      if (sc.scrollHeight - sc.clientHeight < SLACK * 2 || more < SLACK) continue;
      const r = sc.getBoundingClientRect();
      const bottom = Math.min(r.bottom, low); // (its fold: the screen's bottom or the dock's top, whichever is higher)
      if (bottom - Math.max(r.top, 0) < 120) continue; // (too little of it on screen above the dock to point into)
      live.add(sc);
      const b = pinFor(sc);
      const text = `${label(nextHead(sc, bottom))} ↓`;
      if (b.textContent !== text) (b.textContent = text), b.setAttribute("aria-label", text);
      b.style.left = `${Math.round(r.left + r.width / 2)}px`;
      b.style.top = `${Math.round(bottom - 44)}px`;
      b.hidden = false;
    }
    // the page itself (the About pages): a long read gets one at the bottom of the screen
    if (!live.size && page && page.scrollHeight - innerHeight > SLACK * 2 && page.scrollHeight - innerHeight - page.scrollTop > SLACK && getComputedStyle(document.body).overflowY !== "hidden") {
      live.add(page);
      const b = pinFor(page);
      const text = `${label(nextHead(document.body, low))} ↓`;
      if (b.textContent !== text) (b.textContent = text), b.setAttribute("aria-label", text);
      b.style.left = "50%";
      b.style.top = `${Math.round(low - 48)}px`;
      b.hidden = false;
    }
    for (const [sc, b] of pins) if (!live.has(sc)) (b.hidden = true), !sc.isConnected && (b.remove(), pins.delete(sc));
  }
  let raf = 0;
  const soon = () => raf || (raf = requestAnimationFrame(() => ((raf = 0), update())));
  addEventListener("scroll", soon, true);
  addEventListener("resize", soon);
  addEventListener("click", () => setTimeout(soon, 80), true); // (another tab of the same card: its own next heading)
  setInterval(update, 1000); // (a sheet opening, content arriving late: no DOM observer, the 3D HUD rewrites its text every frame)
  update();
}

if (typeof document !== "undefined") {
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install, { once: true });
}
