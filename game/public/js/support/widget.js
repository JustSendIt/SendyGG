// Sendy and the 🛟 Support button, floating on every page of the site (the owner, 2026-12-10: "Make the support button a
// simple small button that users can click on from where they are on the site and next to that button as the main feature
// have sendy … as a helper guide that users can ask questions to about the game"). Sendy opens the chat (chat.js), 🛟
// the feedback form (form.js); both open in one panel beside him (a sheet from the bottom on a phone), with the page
// still there behind it. Drag him anywhere along either edge and he stays there. The 🙈 (engine/hideui.js) hides him
// with the other buttons.
//
// Every page loads it on its own (<script type="module" src="/js/support/widget.js">, or an import): plain DOM, its own
// stylesheet (css/support.css), and no more of the game than the keyboard's focus rules.
import { trapDepth, trapFocus } from "../engine/focus.js";
import { feedbackForm } from "./form.js";
import { sendyChat } from "./chat.js";
import { deviceOf, el, keep, style } from "./kit.js";
import { pageWord, whereAmI } from "./where.js";

const SPOT = "sg.spot"; // this browser: where he was dragged to: { side: "l" | "r", y: 0…1 }
const MET = "sg.met"; // …and that he has said hello
const still = matchMedia("(prefers-reduced-motion: reduce)");

let root = null, dock = null, panel = null, sendyBtn = null, supportBtn = null;
let view = null, release = null, anim = null, chat = null, body = null;
let here = { at: 0, list: [] }; // where they were as the pointer came to the buttons (a pop-up may close on the press)

const look = () => (here = { at: performance.now(), list: whereAmI() });
const nowhere = () => (performance.now() - here.at < 4000 ? here.list : look().list);
const narrow = () => innerWidth < 640 || innerHeight < 480;

/** Puts the pair on the page (once). */
export function mountSupport() {
  if (root || typeof document === "undefined") return;
  style();
  sendyBtn = el("button", { type: "button", class: "sg-sendy", "aria-label": "Ask Sendy", "aria-expanded": "false", "data-tip": "Ask Sendy anything about the game" }, el("img", { src: "/img/sendy/sendy-still.png", alt: "", width: "64", height: "64", draggable: "false" }), el("span", { class: "sg-tag" }, "Ask Sendy"));
  supportBtn = el("button", { type: "button", class: "sg-help", "aria-label": "Support: give feedback", "aria-expanded": "false", "data-tip": "Support: tell us about a bug or an idea, from right where you are" }, el("span", { "aria-hidden": "true" }, "🛟"), el("span", { class: "sg-help-word" }, "Support"));
  dock = el("div", { class: "sg-dock", role: "group", "aria-label": "Help" }, sendyBtn, supportBtn);
  panel = el("section", { class: "sg-panel", role: "dialog", "aria-modal": "false", "aria-label": "Help", hidden: "" });
  root = el("div", { class: "sg-root", "data-focus-keep": "" }, dock, panel);
  if (pageWord()) root.dataset.page = pageWord();
  document.body.append(root);

  dock.addEventListener("pointerover", (e) => e.pointerType !== "touch" && look());
  dock.addEventListener("focusin", look);
  addEventListener("pointerdown", (e) => dock.contains(e.target) && (e.pointerType === "touch" || performance.now() - here.at > 4000) && look(), true);
  sendyBtn.addEventListener("click", () => !dragged && (view === "chat" ? close() : openSendy()));
  supportBtn.addEventListener("click", () => !dragged && (view === "form" ? close() : openSupport()));
  sendyBtn.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && act("wave"));
  // what is typed here is never a key of the game's (Escape and Tab are the window's own: engine/focus.js)
  for (const t of ["keydown", "keyup", "keypress"]) root.addEventListener(t, (e) => e.key !== "Escape" && e.key !== "Tab" && e.stopPropagation());
  for (const t of ["wheel", "contextmenu", "dblclick"]) root.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  // (a link of his to somewhere in the game: on a phone the sheet gets out of the way)
  panel.addEventListener("click", (e) => e.target.closest("a[href]") && narrow() && setTimeout(close, 0));
  drag();
  place();
  addEventListener("resize", () => (place(), fit()));
  visualViewport?.addEventListener("resize", fit);
  visualViewport?.addEventListener("scroll", fit);
  new ResizeObserver(() => view === "form" && fit()).observe(panel); // (the form grows as features are added to it)
  addEventListener("support:open", (e) => (e.detail?.view === "sendy" ? openSendy(e.detail?.q) : openSupport(e.detail ?? {})));
  hello();
}

// --- Sendy himself: his still picture, and his moves (engine/sendy2d.js) once anyone comes near -----------------------
async function act(id) {
  if (still.matches) return;
  try {
    anim ??= import("../engine/sendy2d.js").then(({ sendy2d }) => {
      const s = sendy2d(64);
      s.el.classList.add("sg-anim");
      sendyBtn.querySelector("img").after(s.el);
      return s;
    });
    const s = await anim;
    if (s.busy) return;
    s.busy = true;
    sendyBtn.classList.add("acting");
    await s.play(id);
    s.busy = false;
    sendyBtn.classList.remove("acting");
  } catch {
    sendyBtn.classList.remove("acting");
  }
}
/** The first time in this browser: a wave and a word, once the page has settled. */
function hello() {
  if (keep.get(MET)) return;
  const when = () => {
    if (view || !dock.isConnected || document.hidden || dock.getClientRects().length === 0 || window.SendyLoading?.isOpen || trapDepth()) return setTimeout(when, 4000);
    const b = el("div", { class: "sg-hello", "aria-hidden": "true" }, "Questions? Ask me!");
    dock.append(b);
    if (b.getBoundingClientRect().left < 4) b.classList.add("flip"); // (a page that keeps him on its left edge: the words run the other way)
    if (covers(b)) return b.remove(), setTimeout(when, 4000); // (a phone's launch pad: Play is right there; he waits for room)
    keep.set(MET, 1);
    act("wave");
    setTimeout(() => b.classList.add("out"), 5200);
    setTimeout(() => b.remove(), 5700);
  };
  setTimeout(when, 6000);
}
/** Does this bubble lie over what someone's saying, or something to press? (It takes no pointer itself, so the page under it answers.) */
function covers(b) {
  const r = b.getBoundingClientRect();
  // (someone in the world is talking there: their words first)
  for (const s of document.querySelectorAll(".meta-bubble:not([hidden])")) { const q = s.getBoundingClientRect(); if (q.width && getComputedStyle(s).visibility !== "hidden" && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) return true; }
  for (const fx of [0.04, 0.35, 0.65, 0.96])
    for (const fy of [0.1, 0.9]) if (document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy)?.closest("button, a[href], input, select, textarea, summary")) return true;
  return false;
}
/** Lights the Support button beside him: he didn't know. */
function point(on) {
  for (const b of [supportBtn, panel.querySelector(".sg-tab-form")]) b?.classList.toggle("sg-lit", Boolean(on));
}

// --- the panel ---------------------------------------------------------------------------------------------------------
function open(which, build, title) {
  const was = document.activeElement;
  document.exitPointerLock?.();
  release?.();
  release = null;
  view = which;
  const tab = (id, icon, name, tip, go) => el("button", { type: "button", class: `sg-tab sg-tab-${id}${which === id ? " on" : ""}`, "aria-pressed": String(which === id), "data-tip": tip, onclick: () => view !== id && go() }, el("span", { "aria-hidden": "true" }, icon), ` ${name}`);
  body = el("div", { class: "sg-body" });
  const part = build();
  body.append(part.el);
  panel.replaceChildren(
    el(
      "header",
      { class: "sg-head" },
      el("img", { src: "/img/sendy/sendy-still.png", alt: "", width: "44", height: "44" }),
      el("div", { class: "sg-tabs", role: "group", "aria-label": "Help" }, tab("chat", "💬", "Ask Sendy", "Ask Sendy anything about the game", () => openSendy()), tab("form", "🛟", "Support", "Tell us about a bug or an idea", () => openSupport())),
      el("button", { type: "button", class: "sg-close", "aria-label": "Close", "data-tip": "Close (Esc)", onclick: close }, "✕"),
    ),
    body,
  );
  panel.setAttribute("aria-label", title);
  panel.hidden = false;
  panel.dataset.view = which;
  root.classList.add("open");
  sendyBtn.setAttribute("aria-expanded", String(which === "chat"));
  supportBtn.setAttribute("aria-expanded", String(which === "form"));
  point(false);
  fit();
  const back = panel.contains(was) || dock.contains(was) || !was || was === document.body ? (which === "chat" ? sendyBtn : supportBtn) : was;
  // beside the page it leaves the page usable; over another window (a modal one) it takes the keys till it closes
  release = trapFocus(panel, { modal: trapDepth() > 0, onEscape: close, returnTo: back, initial: deviceOf() === "desktop" ? (which === "chat" ? ".sg-q" : ".sg-text") : ".sg-close" });
  part.shown?.();
  return part;
}
export function close() {
  if (!view) return;
  view = null;
  panel.hidden = true;
  root.classList.remove("open");
  sendyBtn.setAttribute("aria-expanded", "false");
  supportBtn.setAttribute("aria-expanded", "false");
  release?.();
  release = null;
  panel.replaceChildren();
  point(false);
}
/** Sendy's chat; `q` is asked straight away. */
export function openSendy(q = null) {
  mountSupport();
  chat = open("chat", () => sendyChat({ onSupport: (question) => openSupport({ text: question ? `${question}\n` : "", kind: "question" }), act: (id) => void act(id), point }), "Ask Sendy");
  act("wave");
  if (q) chat.ask(q);
}
/** The feedback form, about where they are now. */
export function openSupport({ text = "", kind = null, where = null } = {}) {
  mountSupport();
  const list = where ?? nowhere();
  open("form", () => feedbackForm({ where: list, text, kind, onSent: () => void act("cheer") }), "Support: give feedback");
}

/** The panel beside the pair (on a phone: a sheet from the bottom, above the keyboard). */
function fit() {
  if (!view) return;
  const vv = window.visualViewport;
  const low = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
  root.classList.toggle("sheet", narrow());
  if (narrow()) return void (panel.style.cssText = `bottom:${low}px;max-height:${Math.round((vv?.height ?? innerHeight) * 0.86)}px`);
  const d = dock.getBoundingClientRect(), w = Math.min(400, innerWidth - 24), tall = Math.min(620, innerHeight - low - 24);
  const right = d.left + d.width / 2 > innerWidth / 2;
  const left = right ? Math.max(12, Math.min(d.left, innerWidth - 12) - 12 - w) : Math.min(innerWidth - w - 12, d.right + 12);
  const top = Math.max(12, Math.min(innerHeight - low - tall - 12, d.top + d.height / 2 - tall / 2));
  panel.style.cssText = `left:${Math.round(left)}px;top:${Math.round(top)}px;width:${w}px;height:${view === "chat" ? tall : "auto"}${view === "chat" ? "px" : ""};max-height:${Math.round(innerHeight - low - top - 12)}px`;
  if (view === "form") {
    panel.style.maxHeight = `${Math.round(innerHeight - low - 24)}px`;
    const t = Math.max(12, Math.min(innerHeight - low - panel.offsetHeight - 12, d.top + d.height / 2 - panel.offsetHeight / 2));
    panel.style.top = `${Math.round(t)}px`;
  }
}

// --- dragging him along an edge ----------------------------------------------------------------------------------------
let dragged = false;
function place() {
  const s = keep.get(SPOT);
  root.classList.toggle("moved", Boolean(s));
  if (!s || (s.side !== "l" && s.side !== "r") || !(s.y >= 0 && s.y <= 1)) return void (dock.style.cssText = "");
  root.classList.toggle("left", s.side === "l");
  root.classList.toggle("right", s.side === "r");
  const h = dock.offsetHeight || 70;
  dock.style.cssText = `top:${Math.round(8 + s.y * Math.max(0, innerHeight - h - 16))}px;bottom:auto;`;
}
function drag() {
  let from = null;
  dock.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const r = dock.getBoundingClientRect();
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
    dragged = false;
  });
  addEventListener("pointermove", (e) => {
    if (!from || e.pointerId !== from.id) return;
    if (!dragged && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) return;
    if (!dragged) (dragged = true), close(), root.classList.add("dragging");
    const x = Math.max(4, Math.min(innerWidth - from.w - 4, e.clientX - from.dx)), y = Math.max(4, Math.min(innerHeight - from.h - 4, e.clientY - from.dy));
    dock.style.cssText = `left:${x}px;right:auto;top:${y}px;bottom:auto;`;
  });
  const end = (e) => {
    if (!from || e.pointerId !== from.id) return;
    const f = from;
    from = null;
    root.classList.remove("dragging");
    if (!dragged) return;
    const r = dock.getBoundingClientRect();
    keep.set(SPOT, { side: r.left + r.width / 2 < innerWidth / 2 ? "l" : "r", y: Math.max(0, Math.min(1, (r.top - 8) / Math.max(1, innerHeight - f.h - 16))) });
    place();
    setTimeout(() => (dragged = false), 60); // (the click this press ends with isn't one)
  };
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}

if (typeof document !== "undefined") document.body ? mountSupport() : addEventListener("DOMContentLoaded", mountSupport);
