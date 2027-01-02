// The world's chat dock (public/js/meta/social/chat.js) over a tiny stand-in DOM: NPCs never write in
// it, it hides to a pill that counts what you missed (remembered per browser), and the history doesn't
// jump while you read old lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const SRC = new URL("../../public/js/meta/social/", import.meta.url);

// --- a stand-in DOM: just what chat.js touches ----------------------------------------------------------
class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = "";
    this.children = [];
    this.parentElement = null;
    this.attrs = {};
    this.dataset = {};
    this.style = { props: {}, setProperty: (k, v) => (this.style.props[k] = v), getPropertyValue: (k) => this.style.props[k] ?? "" };
    this.listeners = {};
    this.hidden = false;
    this.text = "";
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.clientHeight = 0;
    this.offsetHeight = 20;
    this.tabIndex = -1;
    this.value = "";
    this.disabled = false;
    const self = this;
    this.classList = {
      list: () => self.className.split(/\s+/).filter(Boolean),
      add: (...c) => (self.className = [...new Set([...self.classList.list(), ...c])].join(" ")),
      remove: (...c) => (self.className = self.classList.list().filter((x) => !c.includes(x)).join(" ")),
      toggle: (c, on = !self.classList.contains(c)) => (on ? self.classList.add(c) : self.classList.remove(c), on),
      contains: (c) => self.classList.list().includes(c),
    };
  }
  set textContent(v) {
    this.children.forEach((c) => (c.parentElement = null));
    this.children = [];
    this.text = String(v ?? "");
  }
  get textContent() {
    return this.text + this.children.map((c) => c.textContent).join("");
  }
  set innerHTML(v) {
    this.textContent = String(v).replace(/<[^>]*>/g, "");
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n == null) throw new TypeError("append(null) would print 'null'");
      const e = typeof n === "string" ? Object.assign(new El("#text"), { text: n }) : n;
      e.parentElement?.children.splice(e.parentElement.children.indexOf(e), 1);
      e.parentElement = this;
      this.children.push(e);
    }
  }
  prepend(...nodes) {
    const kids = this.children;
    this.children = [];
    this.append(...nodes);
    this.children.push(...kids);
  }
  replaceChildren(...nodes) {
    this.textContent = "";
    this.append(...nodes);
  }
  remove() {
    if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener() {}
  fire(type, ev = {}) {
    for (const fn of this.listeners[type] ?? []) fn({ type, target: this, preventDefault() {}, stopPropagation() {}, detail: 1, ...ev });
  }
  click() {
    this.fire("click");
  }
  focus() {}
  blur() {}
  scrollTo({ top }) {
    this.scrollTop = Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight));
  }
  scrollBy({ top }) {
    this.scrollTo({ top: this.scrollTop + top });
  }
  contains(e) {
    for (let n = e; n; n = n.parentElement) if (n === this) return true;
    return false;
  }
  closest() {
    return null;
  }
  get all() {
    return [this, ...this.children.flatMap((c) => c.all)];
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  querySelectorAll(sel) {
    const m = sel.startsWith(".") ? (e) => e.classList.contains(sel.slice(1)) : (e) => e.tagName === sel.toUpperCase();
    return this.all.slice(1).filter(m);
  }
}

function setupDom({ storage = new Map(), storageThrows = false, phone = false } = {}) {
  const html = new El("html");
  globalThis.document = { createElement: (t) => new El(t), documentElement: html, activeElement: null, querySelector: () => null };
  const onWindow = [];
  globalThis.addEventListener = (type, fn) => onWindow.push([type, fn]);
  globalThis.__keydown = (ev) => onWindow.filter(([t]) => t === "keydown").forEach(([, fn]) => fn({ preventDefault() {}, defaultPrevented: false, target: { closest: () => null }, ...ev }));
  globalThis.requestAnimationFrame = (fn) => fn();
  globalThis.matchMedia = () => ({ matches: phone });
  const ls = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      if (storageThrows) throw new Error("SecurityError: storage is off");
      return ls;
    },
  });
  return storage;
}

const { createChat } = await import(new URL("chat.js", SRC));

function makeChat(opts = {}) {
  const storage = setupDom(opts);
  const layer = new El("div");
  const holds = [];
  const meta = { controls: { hold: (w) => holds.push(w), release: (w) => holds.splice(holds.indexOf(w), 1) }, host: new El("div"), flags: { running: true, visible: true, under: false } };
  const sent = [];
  const chat = createChat({ meta, layer, send: (m) => (sent.push(m), true), who: () => ({ guest: false, signedIn: true, hasId: true }) });
  const log = chat.els.log;
  return { chat, layer, log, storage, sent, holds, lines: () => log.children.filter((c) => c.classList.contains("meta-chat-line")) };
}

test("chat: NPC lines never reach the chat (bubbles over their heads only)", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { chat, lines } = makeChat();
  const heard = [];
  chat.onLine((p) => heard.push(p));
  assert.equal(chat.add("npc", "GM! The Forge is hot today.", "Rooster"), null);
  assert.equal(lines().length, 0);
  assert.equal(chat.lines.length, 0);
  assert.equal(heard.length, 0, "the Menu's chat tab hears nothing either");
  chat.add("chat", "gm", "@ana", 9);
  chat.add("sys", "You're in Send Town as @me.");
  chat.add("err", "Slow down a little: one line every 1.5 seconds.");
  assert.deepEqual(lines().map((p) => p.className), ["meta-chat-line is-chat", "meta-chat-line is-sys", "meta-chat-line is-err"]);
});

test("chat: the social wiring sends NPC barks to bubbles, never to the chat", () => {
  const index = fs.readFileSync(new URL("index.js", SRC), "utf8");
  const npcs = fs.readFileSync(new URL("npcs.js", SRC), "utf8");
  const npcCase = index.slice(index.indexOf('case "npc":'), index.indexOf("break;", index.indexOf('case "npc":')));
  assert.ok(npcCase.includes("npcs.bark("), "a bark is the NPC's bubble");
  assert.ok(!/chat\./.test(npcCase), "and nothing in the chat");
  assert.ok(!/onBark/.test(index) && !/onBark/.test(npcs), "no NPC → chat hook");
  for (const f of fs.readdirSync(SRC)) assert.ok(!/\.add\(\s*["']npc["']/.test(fs.readFileSync(new URL(f, SRC), "utf8")), `${f} adds no NPC chat line`);
});

test("chat: Hide folds it to a pill that counts what you missed; the pill (or the field) brings it back", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { chat, storage, holds } = makeChat();
  const { dock, pill } = chat.els;
  assert.equal(chat.hidden, false);
  assert.equal(pill.hidden, true);
  chat.setHidden(true);
  assert.equal(chat.hidden, true);
  assert.ok(dock.classList.contains("is-hidden"));
  assert.equal(pill.hidden, false);
  assert.equal(storage.get("meta.chat.hidden"), "1", "remembered in this browser");
  chat.add("chat", "gm", "@ana", 9);
  chat.add("chat", "wagmi", "@bo", 10);
  chat.add("you", "gm gm", "@me", 11); // your own line isn't news
  chat.add("sys", "You're in Send Town as @me."); // nor where you are
  assert.equal(chat.unread, 2);
  assert.match(pill.textContent, /2/);
  assert.match(pill.getAttribute("aria-label"), /2 new/);
  // opening the field (/ or the Chat button) brings it back too
  chat.open();
  assert.equal(chat.hidden, false);
  assert.equal(chat.isOpen, true);
  assert.deepEqual(holds, ["chat"], "typing takes the controls");
  assert.equal(chat.unread, 0);
  assert.equal(storage.get("meta.chat.hidden"), "0", "shown, and remembered so (a phone starts it folded otherwise)");
  // hiding while typing puts the field away and gives the controls back
  chat.setHidden(true);
  assert.equal(chat.isOpen, false);
  assert.deepEqual(holds, []);
  // the pill
  pill.click();
  assert.equal(chat.hidden, false);
  assert.equal(pill.hidden, true);
});

test("chat: a guest's way in is one button, with words short enough for a phone, over the chat and when Chat is pressed", () => {
  const went = [];
  const ways = { signIn: () => went.push("signIn"), signUp: () => went.push("signUp"), toIdOffice: () => went.push("toIdOffice") };
  const kinds = [
    [{ guest: true, noAccount: true }, "🔗 Sign in with SendRH.com", "signUp"], // (everybody who explores sendy.gg as a guest)
    [{ guest: true, hasId: true, signedIn: false }, "Sign in", "signIn"],
    [{ guest: true, sendrh: true }, "🔗 Sign in with SendRH.com", "signUp"],
    [{ guest: true }, "⤳ ID Office", "toIdOffice"],
  ];
  for (const [kind, long, goes] of kinds) {
    setupDom();
    const layer = new El("div"), w = { ...kind, ...ways };
    const meta = { controls: { hold() {}, release() {} }, host: new El("div"), flags: { running: true, visible: true, under: false } };
    const chat = createChat({ meta, layer, send: () => true, who: () => w });
    chat.setBanner(w);
    chat.open();
    for (const where of [".meta-guest-go", ".meta-chat-cta"]) {
      const [b, ...more] = layer.querySelectorAll(where);
      assert.ok(b && !more.length, `${where}: one button`);
      const [full, short] = [".meta-guest-long", ".meta-guest-short"].map((c) => b.querySelector(c)?.textContent);
      assert.equal(full, long);
      assert.match(short, /to chat$/, "the phone's words say what it's for: its sentence isn't shown there");
      assert.ok(short.length <= 24, `"${short}" fits a phone's column`);
      assert.ok(b.attrs["data-tip"], "and a tip");
    }
    went.length = 0;
    layer.querySelector(".meta-guest-go").listeners.click.at(-1)();
    layer.querySelector(".meta-chat-cta").listeners.click.at(-1)();
    assert.deepEqual(went, [goes, goes]);
  }
});

test("chat: on a phone the guest's sentence gives way to its button, and the reason box keeps its button in sight", () => {
  const css = fs.readFileSync(new URL("../../public/css/meta-social.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const block = (head) => { const i = css.indexOf(head); assert.ok(i >= 0, head); let d = 0, j = css.indexOf("{", i); const from = j; do { if (css[j] === "{") d++; if (css[j] === "}") d--; j++; } while (d); return css.slice(from, j); };
  const phone = block("@media (max-width: 760px), (pointer: coarse) {\n  .meta-social {");
  assert.match(phone, /\.meta-guest-icon, \.meta-guest-txt, \.meta-guest-long \{ display: none; \}/);
  assert.match(phone, /\.meta-guest-short \{ display: inline; \}/);
  const short = block("@media (pointer: coarse) and (orientation: portrait) and (max-height: 600px), (pointer: coarse) and (orientation: landscape) and (max-height: 460px) {\n  .meta-guest {");
  assert.match(short, /\.meta-chat-why:has\(> \.meta-chat-cta\) > span \{ display: none; \}/);
});

test("chat: T toggles it (shown: folds to its pill; hidden: back), never while you type in its field; / opens the field", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { chat, storage, holds } = makeChat();
  const input = chat.els.dock.querySelector(".meta-chat-input");
  assert.equal(chat.toggleKey(), true);
  assert.equal(chat.hidden, true, "T hides a shown chat");
  assert.equal(storage.get("meta.chat.hidden"), "1");
  chat.toggleKey();
  assert.equal(chat.hidden, false, "and brings a hidden one back");
  assert.equal(chat.isOpen, false, "showing isn't typing: the field stays shut");
  assert.equal(storage.get("meta.chat.hidden"), "0", "shown, and remembered so (a phone starts it folded otherwise)");
  // typing in the field: T is a letter (controls.js doesn't send it from a field; chat.js checks too)
  chat.open();
  document.activeElement = input;
  assert.equal(chat.toggleKey(), undefined);
  assert.equal(chat.hidden, false);
  assert.equal(chat.isOpen, true);
  chat.close();
  document.activeElement = null;
  // "/" from the world opens the field (bringing a hidden chat back); never from another field, a modal or a place's page
  chat.setHidden(true);
  globalThis.__keydown({ key: "/", target: { closest: () => ({}) } });
  assert.equal(chat.isOpen, false, "typed in some other field: just a slash");
  globalThis.__keydown({ key: "/", ctrlKey: true });
  assert.equal(chat.isOpen, false);
  globalThis.__keydown({ key: "/" });
  assert.equal(chat.hidden, false);
  assert.equal(chat.isOpen, true);
  assert.deepEqual(holds, ["chat"]);
  chat.close();
  const q = document.querySelector;
  document.querySelector = (sel) => (sel.includes(".meta-menu.open") ? {} : null);
  globalThis.__keydown({ key: "/" });
  assert.equal(chat.isOpen, false, "the Menu is up: not here");
  document.querySelector = q;
});

test("chat: a hidden chat stays hidden on the next visit; storage that throws changes nothing", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = makeChat({ storage: new Map([["meta.chat.hidden", "1"]]) });
  assert.equal(a.chat.hidden, true);
  assert.equal(a.chat.els.pill.hidden, false);
  const b = makeChat({ storageThrows: true });
  assert.equal(b.chat.hidden, false);
  b.chat.setHidden(true); // no throw
  assert.equal(b.chat.hidden, true);
  // a phone starts it folded to its pill (the screen is the game's), unless this browser opened it before
  assert.equal(makeChat({ phone: true }).chat.hidden, true, "a phone: folded");
  assert.equal(makeChat({ phone: true, storage: new Map([["meta.chat.hidden", "0"]]) }).chat.hidden, false, "a phone that opened it: open");
});

test("chat: new lines don't yank the history while you read older ones; ↓ Latest goes back down", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { chat, log } = makeChat();
  const { latest } = chat.els;
  chat.expand(true);
  assert.equal(log.tabIndex, 0, "the open history takes keyboard focus (PageUp/PageDown)");
  log.clientHeight = 200;
  log.scrollHeight = 1000;
  log.scrollTop = 800; // at the bottom
  chat.add("chat", "one", "@ana", 9);
  log.scrollHeight = 1020;
  assert.equal(latest.hidden, true);
  log.scrollTop = 300; // reading older lines
  log.fire("scroll");
  assert.equal(latest.hidden, false, "a way back down");
  chat.add("chat", "two", "@ana", 9);
  chat.add("chat", "three", "@ana", 9);
  assert.equal(log.scrollTop, 300, "the view stays where you're reading");
  assert.match(latest.textContent, /2 new/);
  latest.click();
  assert.equal(log.scrollTop, log.scrollHeight - log.clientHeight);
  assert.equal(latest.hidden, true);
  // PageUp / PageDown scroll the history when it has focus
  log.fire("keydown", { key: "PageUp" });
  assert.ok(log.scrollTop < 820);
  // folded, the dock always shows the newest lines
  chat.expand(false);
  log.scrollTop = 0;
  chat.add("chat", "four", "@ana", 9);
  assert.equal(log.scrollTop, log.scrollHeight);
});
