// Small UI kit in the sendrh.com manner: a DOM builder, toasts under the nav,
// confetti only for real wins, the "+N" pop, data-tip tooltips on every
// control, modals, and the matrix-tile pointer light on buttons.
import { SFX } from "./sfx.js";
import "./tips.js";
import "./morebelow.js";
import { trapFocus } from "./engine/focus.js";

/** h("button.btn.btn-primary", { onclick, "data-tip": "…" }, "Label", child, …) */
export function h(spec, attrs, ...kids) {
  if (attrs == null || typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null) kids.unshift(attrs);
    attrs = {};
  }
  const [tag, ...classes] = spec.split(".");
  const [name, idPart] = tag.split("#");
  const el = document.createElement(name || "div");
  if (idPart) el.id = idPart;
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className += (el.className ? " " : "") + v;
    else if (k === "style" && typeof v === "object") for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    else if (k === "html") el.innerHTML = v;
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export function clear(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false).map((k) => (k instanceof Node ? k : document.createTextNode(String(k)))));
  return el;
}

/** A button. kind: primary | gold | flame | ghost | rh | danger; tip is required (house rule: every control is described). */
export function btn(label, tip, onclick, { kind = "ghost", sm = true, disabled = false, cls = "" } = {}) {
  const b = h(`button.btn.btn-${kind}${sm ? ".btn-sm" : ""}${cls ? "." + cls : ""}`, { type: "button", "data-tip": tip, onclick });
  b.append(label);
  if (disabled) setDisabled(b, true);
  return b;
}
export function setDisabled(b, on) {
  b.disabled = on;
  if (on) b.title = b.dataset.tip ?? "";
  else b.removeAttribute("title");
}

// --- toasts ---------------------------------------------------------------
const zone = h("div#toast-zone", { role: "status", "aria-live": "polite", "aria-atomic": "false", "aria-relevant": "additions" });
document.body.append(zone);
// a phone (or any touch screen): toasts mustn't stand over the game. One at a time (the newest takes the place of the
// one before), never long (TOAST_PHONE_MS, whatever the caller asked), and a tap clears it at once
const phone = matchMedia("(max-width: 760px), (pointer: coarse)");
export const TOAST_PHONE_MS = { good: 2600, bad: 3600 };
export function toast(msg, { kind = "good", ms } = {}) {
  // a message that carries a button or a link is a question, not a notice: it stays until it's answered (ask, below)
  if (msg instanceof Element && msg.querySelector("button, a[href]")) return ask(msg, { kind });
  const small = phone.matches;
  let life = ms ?? (kind === "bad" ? 5200 : 2800);
  if (small) {
    life = Math.min(life, kind === "bad" ? TOAST_PHONE_MS.bad : TOAST_PHONE_MS.good);
    for (const old of [...zone.children]) if (!old.classList.contains("toast-ask")) old.remove(); // (a card waiting for an answer stays)
  }
  const t = h(`div.toast.toast-${kind}`, msg);
  zone.append(t);
  SFX.play(kind === "bad" ? "error" : "toast");
  const leave = () => {
    if (t.classList.contains("toast-leaving")) return;
    t.classList.add("toast-leaving");
    setTimeout(() => t.remove(), 300);
  };
  if (small) t.addEventListener("pointerdown", (e) => e.target.closest(".btn") || leave()); // (its own button still works)
  // With a mouse or keys the clock stops while the pointer rests on it or the keyboard is in it, and an error has a ✕
  // (the interface audit, 2026-12-08: an error sentence was gone in five seconds with no way to keep it). The pointer is
  // read from the page, so a toast still never takes a click from the game under it.
  let left = life - 300, since = performance.now(), timer = setTimeout(leave, left);
  if (small) return;
  const hold = () => (clearTimeout(timer), (left = Math.max(900, left - (performance.now() - since))));
  const run = () => ((since = performance.now()), clearTimeout(timer), (timer = setTimeout(leave, left)));
  held.set(t, { over: false, hold, run });
  t.addEventListener("focusin", hold);
  t.addEventListener("focusout", run);
  if (kind === "bad") t.append(h("button.toast-x", { type: "button", "aria-label": "Close this message", "data-tip": "Close", onclick: leave }, "✕"));
}
/** The toasts on screen that can be held (toast, above): each stops its clock while the pointer is over it. */
const held = new Map();
addEventListener(
  "pointermove",
  (e) => {
    if (!held.size) return;
    for (const [t, s] of held) {
      if (!t.isConnected) {
        held.delete(t);
        continue;
      }
      const r = t.getBoundingClientRect();
      const over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (over !== s.over) (s.over = over), over ? s.hold() : s.run();
    }
  },
  { passive: true },
);

/**
 * A prompt with buttons (a guest's "Sign up free", "Sign in to keep playing"): a small card where the toasts go that
 * stays until one of its buttons, its ✕ or Esc answers it, on every screen (the interface audit, 2026-12-08: on a phone
 * it was a toast gone in 2.6 seconds and cut to three lines, buttons and all). One at a time: asked again while it's
 * up, it only nudges. Plain toasts keep the phone's rule (one at a time, never long).
 */
export function ask(msg, { kind = "good" } = {}) {
  const words = (msg instanceof Node ? msg.textContent : String(msg)).trim();
  const up = zone.querySelector(".toast-ask");
  if (up && up.dataset.words === words) {
    up.classList.remove("toast-nudge");
    void up.offsetWidth; // (restarts the nudge)
    up.classList.add("toast-nudge");
    return up;
  }
  up?.remove();
  const leave = () => {
    if (card.classList.contains("toast-leaving")) return;
    card.classList.add("toast-leaving");
    setTimeout(() => card.remove(), 300);
  };
  const card = h(
    `div.toast.toast-ask${kind === "bad" ? ".toast-ask-bad" : ""}`,
    { role: "group", "aria-label": "A question for you", "data-words": words, onkeydown: (e) => e.key === "Escape" && (e.stopPropagation(), leave()) },
    h("div.toast-ask-body", msg),
    h("button.toast-x", { type: "button", "aria-label": "Close this", "data-tip": "Close this (Esc)", onclick: leave }, "✕"),
  );
  // its own button answers it (after that button's own handler has run)
  card.addEventListener("click", (e) => e.target.closest(".toast-ask-body :is(button, a[href])") && setTimeout(leave, 0));
  zone.prepend(card);
  SFX.play(kind === "bad" ? "error" : "toast");
  return card;
}

// --- confetti -------------------------------------------------------------
const canvas = h("canvas#fx-canvas", { "aria-hidden": "true" });
document.body.append(canvas);
const ctx = canvas.getContext("2d");
let parts = [];
let running = false;
function fit() {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}
fit();
addEventListener("resize", fit);
const COLORS = ["#c6f000", "#a8ce00", "#ffb340", "#00C805", "#ffffff", "#9fe0ff"];
const EMOJI = ["🚀", "💸", "🪙", "💎", "🔥"];
export function confetti(x = innerWidth / 2, y = innerHeight / 3, opts = {}) {
  if (document.hidden) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (document.documentElement.classList.contains("motion-off")) return;
  const n = opts.count || 34;
  const set = opts.emoji || EMOJI;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = (opts.speed || 1) * (4 + Math.random() * 7);
    parts.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, g: 0.22,
      rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.3,
      life: 1, decay: 0.012 + Math.random() * 0.012, size: 5 + Math.random() * 6,
      emoji: Math.random() < (opts.emojiRatio ?? 0.22) ? set[(Math.random() * set.length) | 0] : null,
      color: COLORS[(Math.random() * COLORS.length) | 0],
    });
  }
  if (!running) {
    running = true;
    canvas.dataset.on = ""; // (VR draws it only then: vr/paint.js)
    requestAnimationFrame(tick);
  }
}
function tick() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter((p) => p.life > 0);
  for (const p of parts) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += p.g;
    p.vx *= 0.99;
    p.rot += p.vr;
    p.life -= p.decay;
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    if (p.emoji) {
      ctx.font = `${p.size + 8}px serif`;
      ctx.textAlign = "center";
      ctx.fillText(p.emoji, 0, 0);
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    ctx.restore();
  }
  if (parts.length) requestAnimationFrame(tick);
  else {
    running = false;
    delete canvas.dataset.on;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
}

/** The floating "+N XP" pop near an element (or the screen centre). */
export function pop(text, near, cls = "") {
  const r = near?.getBoundingClientRect?.();
  const el = h(`div.points-pop${cls ? "." + cls : ""}`, { "aria-hidden": "true" }, text);
  el.style.left = `${r ? r.left + r.width / 2 : innerWidth / 2}px`;
  el.style.top = `${r ? r.top : innerHeight / 3}px`;
  document.body.append(el);
  setTimeout(() => el.remove(), 1400);
  // heard as well as seen: the same words into the toasts' live region, out of sight (the pop itself is decoration)
  const said = h("span.sr-only", String(text));
  zone.append(said);
  setTimeout(() => said.remove(), 4000);
}

// --- tooltips: every control's data-tip, on desktop (tips.js, shared with the pages outside the app) ---

// --- matrix tiles: the pointer lights the cells under it --------------------
let raf = 0, pending = null;
document.addEventListener(
  "pointermove",
  (e) => {
    pending = e;
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        const ev = pending;
        const el = ev?.target?.closest?.(".btn");
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${(((ev.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
        el.style.setProperty("--my", `${(((ev.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
      });
  },
  { passive: true },
);
document.addEventListener("click", (e) => {
  if (e.target.closest?.("button, a, [role=button]")) SFX.play("tap");
});

// --- modal ----------------------------------------------------------------
// The kit's contract for every window over the page (this modal, the Menu's panels, the HUD's side sheets): the keyboard
// goes in when it opens and comes back to what opened it when it closes, Tab stays inside a modal one, Escape closes
// the top one only, and what is behind a modal one is inert (engine/focus.js).
export function modal(title, body, { actions = [], wide = false, onclose } = {}) {
  let release = null, closed = false;
  const close = () => {
    if (closed) return; // (✕, the backdrop, Escape and a button of its own may all ask)
    closed = true;
    wrap.remove();
    release?.(); // (what is behind is usable again, and the keyboard is back on what opened this)
    SFX.play("close");
    onclose?.();
  };
  const wrap = h(
    "div.modal",
    { role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div.modal-backdrop", { onclick: close }),
    h(
      `div.modal-card${wide ? ".modal-wide" : ""}`,
      h("button.modal-x", { type: "button", "aria-label": "Close", "data-tip": "Closes this window", onclick: close }, "✕"),
      h("h2.modal-title.display", title),
      body,
      actions.length ? h("div.modal-actions", actions) : null,
    ),
  );
  document.body.append(wrap);
  SFX.play("open");
  release = trapFocus(wrap, { initial: () => wrap.querySelector(".modal-card button:not(.modal-x):not(:disabled), .modal-card input, .modal-card select, .modal-card textarea"), onEscape: close });
  return { close, el: wrap };
}

// --- time and numbers --------------------------------------------------------
export function ago(sec) {
  if (sec < 60) return `${Math.max(0, Math.floor(sec))}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}
export function duration(sec) {
  sec = Number(sec);
  if (sec <= 0) return "now";
  return ago(sec);
}
