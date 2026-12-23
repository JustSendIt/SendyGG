// Keyboard focus for windows that open over the page (public/js/engine/focus.js): trapFocus moves focus in, keeps Tab
// inside, makes what is behind inert and puts focus back on release; keepFocus keeps the keyboard's place across a
// rebuild. The choices are plain functions; the trap itself is run here against a small stand-in for the document.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KEEP, behind, holdFocus, keepFocus, nextStop, sameSpot, trapDepth, trapFocus } from "../../public/js/engine/focus.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");

test("focus: Tab wraps at the window's edges and comes in from outside", () => {
  const [a, b, c] = ["a", "b", "c"];
  assert.equal(nextStop([a, b, c], c), a, "Tab on the last stop goes to the first");
  assert.equal(nextStop([a, b, c], a, true), c, "Shift+Tab on the first goes to the last");
  assert.equal(nextStop([a, b, c], b), null, "in the middle the browser moves by itself");
  assert.equal(nextStop([a, b, c], b, true), null);
  assert.equal(nextStop([a, b, c], "outside"), a, "focus behind the window comes in at the start");
  assert.equal(nextStop([a, b, c], "outside", true), c);
  assert.equal(nextStop([a], a), a, "one stop keeps it");
  assert.equal(nextStop([], null), null, "nothing to tab to: the window itself holds focus");
});

test("focus: everything that is not the window or an ancestor of it is behind it", () => {
  const node = (name, ...children) => {
    const n = { name, children, parentElement: null };
    for (const c of children) c.parentElement = n;
    return n;
  };
  const card = node("card"), backdrop = node("backdrop");
  const modal = node("modal", backdrop, card);
  const hud = node("hud"), screen = node("screen"), toasts = node("toasts");
  const body = node("body", hud, screen, toasts, modal);
  const html = node("html", node("head"), body);
  assert.deepEqual(behind(modal, html).map((n) => n.name), ["hud", "screen", "toasts"], "the modal's siblings; the head is above the stop");
  assert.deepEqual(behind(card, html).map((n) => n.name), ["backdrop", "hud", "screen", "toasts"], "a card inside it: its own backdrop too");
  assert.deepEqual(behind(modal, html, (n) => n.name === "toasts").map((n) => n.name), ["hud", "screen"], "what is kept stays usable");
  assert.deepEqual(behind(body, html), [], "the body has nothing behind it up to the stop");
});

test("focus: after a rebuild the keyboard is on the control that stands where the old one stood", () => {
  const now = [{ id: "", name: "Claim" }, { id: "row-7", name: "Open" }, { id: "", name: "Open" }, { id: "", name: "Claim" }];
  assert.equal(sameSpot({ id: "row-7", name: "Open", index: 3 }, now), 1, "the same id wins");
  assert.equal(sameSpot({ id: "", name: "Claim", index: 3 }, now), 3, "the same name, at the nearest turn");
  assert.equal(sameSpot({ id: "", name: "Claim", index: 1 }, now), 0);
  assert.equal(sameSpot({ id: "gone", name: "Gone", index: 9 }, now), 3, "else the same turn, kept inside the list");
  assert.equal(sameSpot({ id: "", name: "", index: -1 }, now), 0);
  assert.equal(sameSpot({ id: "x", name: "y", index: 0 }, []), -1);
  assert.equal(sameSpot(null, now), -1);
});

// --- a stand-in document: just what the trap reads and writes -----------------------------------------------------
function world() {
  const listeners = new Set();
  const doc = {
    activeElement: null,
    addEventListener: (type, fn) => listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
    // a key press: every listener in turn (the capture one first, as it was added first); o.used = the control it
    // was pressed in used the key itself and called preventDefault
    key(key, o = {}) {
      const e = { key, shiftKey: Boolean(o.shift), defaultPrevented: Boolean(o.used), prevented: false, stopped: false, preventDefault() { this.prevented = this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
      for (const fn of [...listeners]) fn(e);
      return e;
    },
    listeners,
  };
  class El {
    constructor(tag, o = {}) {
      Object.assign(this, { tagName: tag.toUpperCase(), children: [], parentElement: null, attrs: new Map(), inert: false, disabled: false, tab: false, keep: false, id: "", textContent: "", shown: true }, o);
      this.tabIndex = this.tab ? 0 : -1;
    }
    append(...kids) {
      for (const k of kids) (k.parentElement = this), this.children.push(k);
      return this;
    }
    remove() {
      const p = this.parentElement;
      if (p) p.children.splice(p.children.indexOf(this), 1);
      this.parentElement = null;
      if (doc.activeElement === this || this.contains(doc.activeElement)) doc.activeElement = doc.body;
    }
    get all() {
      return this.children.flatMap((c) => [c, ...c.all]);
    }
    get isConnected() {
      return this === doc.body || Boolean(this.parentElement?.isConnected);
    }
    contains(n) {
      return n === this || this.all.includes(n);
    }
    querySelectorAll() {
      return this.all.filter((n) => n.tab); // (the trap only ever asks for tab stops)
    }
    querySelector(sel) {
      return this.all.find((n) => n.id && sel === `#${n.id}`) ?? null;
    }
    matches(sel) {
      return sel.startsWith(KEEP) && this.keep;
    }
    closest() {
      for (let n = this; n; n = n.parentElement) if (n.inert) return n;
      return null;
    }
    getClientRects() {
      return this.shown ? [1] : [];
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === "tabindex") this.tabIndex = Number(v);
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    focus() {
      doc.activeElement = this;
    }
  }
  const html = new El("html");
  doc.body = new El("body");
  html.append(new El("head"), doc.body);
  return { doc, El };
}

test("focus: a trap moves focus in, makes what is behind inert, keeps Tab inside, and gives focus back", () => {
  const { doc, El } = world();
  globalThis.document = doc;
  try {
    const opener = new El("button", { tab: true, textContent: "Open" });
    const hud = new El("div").append(opener);
    const screen = new El("main");
    screen.setAttribute("aria-hidden", "false");
    const toasts = new El("div", { keep: true });
    const x = new El("button", { tab: true, textContent: "Close" }), ok = new El("button", { tab: true, id: "ok", textContent: "OK" }), off = new El("button", { tab: true, disabled: true });
    const modal = new El("div").append(x, off, ok);
    doc.body.append(hud, screen, toasts, modal);
    opener.focus();

    let escaped = 0;
    const release = trapFocus(modal, { initial: "#ok", onEscape: () => escaped++ });
    assert.equal(trapDepth(), 1);
    assert.equal(doc.activeElement, ok, "focus lands on the asked-for control");
    assert.deepEqual([hud.inert, screen.inert, toasts.inert, modal.inert], [true, true, false, false], "behind is inert; the toasts and the window are not");
    assert.deepEqual([hud.getAttribute("aria-hidden"), screen.getAttribute("aria-hidden"), toasts.getAttribute("aria-hidden")], ["true", "true", null]);
    assert.equal(modal.getAttribute("tabindex"), "-1", "the window itself can hold focus");

    // Tab on the last stop wraps to the first; a disabled control is not a stop
    let e = doc.key("Tab");
    assert.deepEqual([doc.activeElement, e.prevented], [x, true]);
    e = doc.key("Tab", { shift: true });
    assert.deepEqual([doc.activeElement, e.prevented], [ok, true]);
    // Escape is the window's, and goes no further
    e = doc.key("Escape");
    assert.deepEqual([escaped, e.stopped, e.prevented], [1, true, true]);
    // a field that used Escape itself (closed its own list) keeps it: the window stays
    e = doc.key("Escape", { used: true });
    assert.deepEqual([escaped, e.stopped], [1, false]);
    // a rebuild that removed the focused control: refocus() comes back inside
    ok.remove();
    assert.equal(doc.activeElement, doc.body);
    release.refocus();
    assert.equal(doc.activeElement, x, "the asked-for one is gone: the first stop");

    release();
    assert.equal(trapDepth(), 0);
    assert.deepEqual([hud.inert, screen.inert], [false, false]);
    assert.deepEqual([hud.getAttribute("aria-hidden"), screen.getAttribute("aria-hidden")], [null, "false"], "each one's own aria-hidden is put back");
    assert.equal(doc.activeElement, opener, "focus is back on what opened the window");
    assert.equal(doc.listeners.size, 0, "no listener is left behind");
    release(); // (twice is harmless)
  } finally {
    delete globalThis.document;
  }
});

test("focus: traps stack, and a window with no control holds focus itself", () => {
  const { doc, El } = world();
  globalThis.document = doc;
  try {
    const opener = new El("button", { tab: true });
    const page = new El("main").append(opener);
    const first = new El("button", { tab: true }), sheet = new El("aside").append(first);
    const card = new El("div"); // no control at all
    doc.body.append(page, sheet);
    opener.focus();
    let below = 0, above = 0;
    const releaseSheet = trapFocus(sheet, { onEscape: () => below++ });
    assert.equal(doc.activeElement, first);
    doc.body.append(card);
    const releaseCard = trapFocus(card, { onEscape: () => above++ });
    assert.equal(doc.activeElement, card, "nothing to tab to: the window holds focus");
    assert.deepEqual([page.inert, sheet.inert, card.inert], [true, true, false]);
    doc.key("Escape");
    assert.deepEqual([below, above], [0, 1], "only the top window answers Escape");
    const e = doc.key("Tab");
    assert.deepEqual([doc.activeElement, e.prevented], [card, true]);
    releaseCard();
    assert.deepEqual([page.inert, sheet.inert], [true, false], "the sheet below is usable again; the page is still behind it");
    assert.equal(doc.activeElement, first, "focus is back in the sheet, where it was");
    doc.key("Escape");
    assert.deepEqual([below, above], [1, 1]);
    // what opened the sheet is gone by the time it closes: returnTo
    const home = new El("button", { tab: true });
    doc.body.append(home);
    opener.remove();
    const again = trapFocus(sheet, { returnTo: () => home });
    releaseSheet();
    again();
    assert.equal(doc.activeElement, first, "released with focus still on a live control of its own: it stays");
    assert.equal(page.inert, false);
  } finally {
    delete globalThis.document;
  }
});

test("focus: focus that had fallen back to a container (the page's <main>) gives way to returnTo on release", () => {
  const { doc, El } = world();
  globalThis.document = doc;
  try {
    const main = new El("main"), card = new El("button", { tab: true }), zoom = new El("div"), close = new El("button", { tab: true });
    main.append(card);
    zoom.append(close);
    doc.body.append(main, zoom);
    main.focus(); // (the page redrew while the card was read: focus fell back to the page itself)
    const release = trapFocus(zoom, { returnTo: () => card });
    assert.equal(doc.activeElement, close);
    release();
    assert.equal(doc.activeElement, card, "back on the card, not on the page's container");
    // an opener that is a real control still wins over returnTo
    const other = new El("button", { tab: true });
    main.append(other);
    other.focus();
    const again = trapFocus(zoom, { returnTo: () => card });
    again();
    assert.equal(doc.activeElement, other);
  } finally {
    delete globalThis.document;
  }
});

test("focus: a window beside the page takes focus and gives it back, and leaves the page usable", () => {
  const { doc, El } = world();
  globalThis.document = doc;
  try {
    const opener = new El("button", { tab: true }), other = new El("button", { tab: true });
    const page = new El("main").append(opener, other);
    const first = new El("button", { tab: true }), last = new El("button", { tab: true }), sheet = new El("aside").append(first, last);
    doc.body.append(page, sheet);
    opener.focus();
    let closed = 0;
    const release = trapFocus(sheet, { modal: false, onEscape: () => closed++ });
    assert.equal(doc.activeElement, first, "focus moves into the sheet");
    assert.deepEqual([page.inert, page.getAttribute("aria-hidden")], [false, null], "the page is not made inert");
    last.focus();
    let e = doc.key("Tab");
    assert.deepEqual([doc.activeElement, e.prevented], [last, false], "Tab is the browser's: it may leave the sheet");
    doc.key("Escape");
    assert.equal(closed, 1, "Escape with focus inside is the sheet's");
    other.focus();
    e = doc.key("Escape");
    assert.deepEqual([closed, e.stopped], [1, false], "with focus on the page, Escape is the page's");
    first.focus();
    release();
    assert.equal(doc.activeElement, opener, "focus is back on what opened it");
    // a window that left the page without its release is let go of at the next key or the next trap
    const card = new El("div").append(new El("button", { tab: true }));
    doc.body.append(card);
    trapFocus(card);
    assert.equal(page.inert, true);
    card.remove();
    doc.key("Tab");
    assert.deepEqual([trapDepth(), page.inert, doc.listeners.size], [0, false, 0]);
  } finally {
    delete globalThis.document;
  }
});

test("focus: keepFocus keeps the keyboard's place across a rebuild", () => {
  const { doc, El } = world();
  globalThis.document = doc;
  try {
    const list = new El("div");
    const row = (name) => new El("button", { tab: true, textContent: name });
    list.append(row("Claim day 1"), row("Claim day 2"), row("Claim day 3"));
    doc.body.append(list);
    list.children[1].focus();
    const out = keepFocus(list, () => {
      for (const c of [...list.children]) c.remove();
      list.append(row("Claim day 2"), row("Claim day 3"), row("Claim day 4"));
      return "drawn";
    });
    assert.equal(out, "drawn");
    assert.equal(doc.activeElement, list.children[0], "the same control by name, though its turn changed");
    // focus elsewhere: the rebuild is all it does
    const other = new El("button", { tab: true });
    doc.body.append(other);
    other.focus();
    keepFocus(list, () => list.children[0].remove());
    assert.equal(doc.activeElement, other);
  } finally {
    delete globalThis.document;
  }
});

test("focus: without a document the helper does nothing, and its file touches none at load", () => {
  const release = trapFocus({}, {});
  assert.equal(typeof release, "function");
  release();
  release.refocus();
  assert.equal(keepFocus({}, () => 7), 7);
  holdFocus({})();
  const src = readFileSync(path.join(PUBLIC, "js/engine/focus.js"), "utf8");
  assert.ok(!/^import /m.test(src), "no imports: any page can load it alone");
});
