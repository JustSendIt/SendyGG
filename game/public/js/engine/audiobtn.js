// The sound controls, the same on every page and in every game (owner, 2026-12-06: "allow users to easily turn off the
// music and the game sounds separately or simply mute all sounds in all games"): 🎵 Music on/off and its volume (the
// binaural beat goes with it), 🔊 Game sounds on/off and their volume, 🔇 Mute all. One quick 🔊 button opens them on
// every page's HUD (the Universe's menu row, golf's tools, beside the ☰ on the sports and racing pages and the realm's),
// and Settings shows the same controls. They change sfx.js's one set of settings (engine/audio/prefs.js): kept on this
// device, carried to your Send ID by the main app's save, and followed at once by every other open page.
// Plain DOM and its own few styles, so the pages outside the Universe's app load it too:
//   <script type="module" src="/js/engine/audiobtn.js?corner"></script>   a 🔊 in the top-left corner (beside a ☰)
//   audioButton({ className })   a 🔊 button to put in a page's own row     audioControls()   the controls themselves
//   uiClicks()   the pages outside the app: a soft tap on every button, link and switch you press
import { SFX, getAudio, setAudio, onGate } from "../sfx.js";
import { faceOf } from "./audio/prefs.js";

const CSS = `
.ab-btn { display: inline-grid; place-items: center; min-width: 44px; min-height: 44px; padding: 0; cursor: pointer; font-size: max(var(--text-floor, 14px), 1.2rem); line-height: 1; }
.ab-corner { position: fixed; z-index: 60; left: max(12px, env(safe-area-inset-left)); top: max(10px, env(safe-area-inset-top)); width: 44px; height: 44px; border-radius: 14px; border: 2px solid rgba(255, 255, 255, 0.55); background: rgba(12, 14, 9, 0.86); color: #fff; }
body.pm-on .ab-corner { left: calc(max(12px, env(safe-area-inset-left)) + 52px); }
.ab-corner:hover, .ab-corner[aria-expanded="true"] { background: #fff; color: #111410; }
.ab-btn:focus-visible, .ab-ctl :is(input, button):focus-visible { outline: 3px solid #00e5ff; outline-offset: 2px; }
html.ui-off .ab-corner { display: none !important; }
.ab-pop { position: fixed; z-index: 900; width: min(330px, calc(100vw - 24px)); padding: 0.75rem; border-radius: 16px; background: #0c0e09; border: 2px solid rgba(255, 255, 255, 0.4); box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45); color: #f4f6f0; font-family: "Rubik", system-ui, sans-serif; }
.ab-pop h2 { margin: 0 0 0.5rem; font-size: max(var(--text-floor, 14px), 1rem); }
.ab-ctl { display: grid; gap: 0.55rem; font-size: max(var(--text-floor, 14px), 0.95rem); color: inherit; }
.ab-row { display: grid; grid-template-columns: minmax(7.5em, auto) 1fr; align-items: center; gap: 0.5rem; }
.ab-row label { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; cursor: pointer; font-weight: 700; }
.ab-row input[type="checkbox"], .ab-sub input[type="checkbox"] { width: 22px; height: 22px; accent-color: #fff; flex: none; }
.ab-row input[type="range"] { width: 100%; min-height: 32px; accent-color: #fff; }
.ab-row input[type="range"]:disabled { opacity: 0.35; }
.ab-sub { display: flex; align-items: center; gap: 0.45rem; min-height: 40px; margin: -0.3rem 0 0 0.2rem; cursor: pointer; opacity: 0.9; font-size: max(var(--text-floor, 14px), 0.85rem); }
.ab-mute { display: flex; align-items: center; justify-content: center; gap: 0.45rem; min-height: 46px; border-radius: 12px; border: 2px solid rgba(255, 255, 255, 0.5); background: rgba(255, 255, 255, 0.08); color: inherit; font: inherit; font-weight: 800; cursor: pointer; }
.ab-mute[aria-pressed="true"] { background: #fff; color: #111410; }
`;
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.append(s);
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null));
  return e;
}

const binauralOn = () => {
  try {
    return localStorage.getItem("zen.binaural") !== "off";
  } catch {
    return true;
  }
};

/** The controls: 🎵 Music (on/off, volume, the binaural beat), 🔊 Game sounds (on/off, volume), 🔇 Mute all. */
export function audioControls() {
  style();
  const pct = (v) => String(Math.round(v * 100));
  const musicOn = el("input", { type: "checkbox", role: "switch", "aria-label": "Music on or off", onchange: (e) => setAudio({ musicOn: e.target.checked }) });
  const music = el("input", { type: "range", min: "0", max: "100", step: "5", "aria-label": "Music volume", oninput: (e) => setAudio({ music: Number(e.target.value) / 100 }) });
  const sfxOn = el("input", { type: "checkbox", role: "switch", "aria-label": "Game sounds on or off", onchange: (e) => setAudio({ sfxOn: e.target.checked }) });
  const sfx = el("input", { type: "range", min: "0", max: "100", step: "5", "aria-label": "Game sounds volume", oninput: (e) => setAudio({ sfx: Number(e.target.value) / 100 }) });
  const bin = el("input", {
    type: "checkbox",
    "aria-label": "Binaural beats",
    onchange: (e) => {
      const on = e.target.checked;
      try {
        localStorage.setItem("zen.binaural", on ? "on" : "off");
      } catch {}
      import("./zen.js").then((m) => m.Zen.setBinaural(on)).catch(() => {});
    },
  });
  const mute = el("button", { type: "button", class: "ab-mute", "aria-pressed": "false", onclick: () => setAudio({ muted: !getAudio().muted }) });
  const box = el(
    "div",
    { class: "ab-ctl", role: "group", "aria-label": "Sound" },
    el("div", { class: "ab-row" }, el("label", { title: "The calm, meditative zen garden score" }, musicOn, "🎵 Music"), music),
    el("label", { class: "ab-sub", title: "The strings' low note, a few hertz apart in each ear" }, bin, "Binaural beats (best with headphones)"),
    el("div", { class: "ab-row" }, el("label", { title: "Effects, the world around you and other players" }, sfxOn, "🔊 Game sounds"), sfx),
    mute,
  );
  const paint = () => {
    if (!box.isConnected && box.dataset.drawn) return off();
    box.dataset.drawn = "1";
    const a = getAudio();
    musicOn.checked = a.musicOn;
    sfxOn.checked = a.sfxOn;
    if (document.activeElement !== music) music.value = pct(a.music);
    if (document.activeElement !== sfx) sfx.value = pct(a.sfx);
    music.disabled = !a.musicOn || a.muted;
    sfx.disabled = !a.sfxOn || a.muted;
    bin.checked = binauralOn();
    bin.disabled = !a.musicOn || a.muted;
    mute.setAttribute("aria-pressed", String(a.muted));
    mute.textContent = a.muted ? "🔇 Muted: tap to hear it all again" : "🔇 Mute all";
  };
  const off = onGate(paint);
  paint();
  return box;
}

let pop = null;
let popFor = null;
function closePop() {
  if (!pop) return;
  pop.remove();
  popFor?.setAttribute("aria-expanded", "false");
  pop = popFor = null;
}
/** Opens the controls by `anchor` (a button): under it, or above it near the bottom of the screen. */
export function openAudio(anchor) {
  style();
  if (pop && popFor === anchor) return closePop();
  closePop();
  pop = el("div", { class: "ab-pop", role: "dialog", "aria-label": "Sound" }, el("h2", {}, "Sound"), audioControls());
  popFor = anchor;
  anchor?.setAttribute("aria-expanded", "true");
  document.body.append(pop);
  const r = anchor?.getBoundingClientRect() ?? { left: 12, right: 12, top: 60, bottom: 60 };
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const left = Math.max(12, Math.min(innerWidth - w - 12, r.left));
  const below = r.bottom + 8 + h <= innerHeight - 8;
  pop.style.left = `${left}px`;
  pop.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - h - 8)}px`;
  pop.querySelector("input")?.focus({ preventScroll: true });
}
addEventListener("keydown", (e) => e.key === "Escape" && pop && (e.stopPropagation(), closePop()), true);
addEventListener("pointerdown", (e) => pop && !pop.contains(e.target) && !popFor?.contains(e.target) && closePop(), true);

/**
 * A 🔊 button (its face: 🔊 both on, 🔈 one off, 🔇 muted) that opens the controls. It stops listening once it has
 * left the page, unless `keep` (a button a page moves from one redraw to the next, like the HUD's).
 */
export function audioButton({ className = "", tag = "button", keep = false } = {}) {
  style();
  const b = el(tag, { type: "button", class: `ab-btn ${className}`.trim(), "aria-expanded": "false", "aria-haspopup": "dialog", onclick: (e) => (e.stopPropagation(), openAudio(b)) });
  const paint = () => {
    if (!keep && !b.isConnected && b.dataset.drawn) return off();
    b.dataset.drawn = "1";
    const a = getAudio();
    const tip = `Sound: music ${a.muted || !a.musicOn ? "off" : "on"}, game sounds ${a.muted || !a.sfxOn ? "off" : "on"}${a.muted ? " (all muted)" : ""}`;
    b.textContent = faceOf(a);
    b.title = tip;
    b.setAttribute("aria-label", tip);
  };
  const off = onGate(paint);
  paint();
  return b;
}

let clicking = false;
/** A soft tap on every button, link and switch pressed (the pages outside the app; the app's buttons have their own). */
export function uiClicks() {
  if (clicking) return;
  clicking = true;
  addEventListener(
    "click",
    (e) => e.target?.closest?.("button, a[href], [role='button'], input[type='checkbox'], select, summary") && SFX.play("tap"),
    { capture: true, passive: true },
  );
}

// <script src="…/audiobtn.js?corner">: the page's own 🔊 in the top-left corner, and its clicks
if (typeof document !== "undefined" && new URL(import.meta.url).searchParams.has("corner")) {
  uiClicks();
  const mount = () => {
    if (!document.querySelector(".ab-corner")) document.body.append(audioButton({ className: "ab-corner" }));
  };
  if (document.body) mount();
  else addEventListener("DOMContentLoaded", mount);
}
