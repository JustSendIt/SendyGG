// celebrate.js: Sendy celebrates you (owner, 2026-12-08: "fun cut scenes animations with Sendy that celebrate users
// when things happen"). One kit for every page: the Universe, the eight sports, golf, racing, the Colosseum, the lands
// and the buildings' screens all call the same function.
//
//   import { celebrate } from "/js/engine/celebrate.js";
//   celebrate({ kind: "goal", title: "Goal!", sub: "@you put it away: 2 – 1", tier: "big" });
//
// - tier "small": Sendy pops in at the edge for about 1.2 s with a sound. It never takes a key, a click or a touch
//   (pointer-events: none), so it is safe in the flow of play.
// - tier "big": a 2.5–4 s cut scene with the 3D Sendy (a dance, a flip, a trophy lift, confetti, a camera move). Call
//   it only at a natural pause (a goal, a strike, a hole-in-one, a win, a podium, a lap record). Any key, click or tap
//   skips it. Keys are only listened to, never stopped, so the game under it still hears every one; a key held since
//   before the scene, a modifier on its own and typing in a box never skip it.
// - One at a time, always (createDirector below): a big one waits for the one showing; a small one that would have to
//   wait behind a cut scene is dropped (it would be stale by then); a newer small one takes the place of an older one.
// - Reduced motion (the game's own switch or the device's): a still card, no confetti, no flash, no camera.
// - Flashes: one soft flash a scene, and never more than three a second across scenes (createFlashGate).
// - Text sits on its own dark plate, so it meets WCAG AA over any game (css/celebrate.css: the --cel-* colours).
// - A phone: it is the one toast (it clears the toast zone, a toast that comes after takes its place) and Sendy's
//   dialogue box tucks.
// - Several routines for each kind, taken in turn, so the tenth goal doesn't look like the first (KINDS, ROUTINES).
//
// The module has no static import: the 3D Sendy (engine/sendy3d.js), the 2D one (engine/sendy2d.js) and the sound bus
// (sfx.js) load on first use, so adding it to a page costs that page nothing until Sendy shows up, and it never pulls
// one page's bundle into another. Its stylesheet (css/celebrate.css) is added the same way.
//
// celebrate() resolves when its celebration is over: { shown, skipped, why }. warmCelebrate() loads the 3D Sendy ahead
// of the first cut scene (call it when a match starts). clearCelebrations() drops everything (a page leaving its game).

const HAS_DOM = typeof document !== "undefined";
const PHONE = "(max-width: 760px), (pointer: coarse)";

export const SMALL_MS = 1200; // a small one's time on screen
export const SMALL_MIN_MS = 600; // a small one stays at least this long before a newer one takes its place
export const STILL_MS = 2200; // the still card (reduced motion) of a big one
export const SKIP_GRACE_MS = 300; // a cut scene can't be skipped by the very press that earned it
export const BIG_MIN_MS = 2500, BIG_MAX_MS = 4000;
export const GAP_MS = 120; // between one celebration leaving and the next arriving
export const MAX_WAITING = 2; // cut scenes that may wait; past this the oldest waiting one is dropped
export const FLASH_GAP_MS = 450; // at most one flash in this long: never more than three in any second

// --- the routines ------------------------------------------------------------------------------------------------------
// A cut scene: its length (ms), the 3D Sendy's moves ([at ms, react]), the camera's path ([at ms, yaw, pitch, zoom]: yaw
// and pitch in radians, zoom under 1 pushes in), when the moment lands (`hit`: the flash, the confetti burst, the big
// sound) and what stands beside him (`prop`).
export const ROUTINES = {
  flip: { ms: 3200, hit: 1750, prop: null, beats: [[120, "boost"], [620, "flip"], [1750, "land"], [2350, "cheer"]], cam: [[0, -0.55, 0.32, 1.3], [900, -0.1, -0.04, 0.92], [2100, 0.28, 0.1, 1], [3200, 0, 0.06, 1.02]] },
  dance: { ms: 3600, hit: 400, prop: null, beats: [[100, "dance"], [1650, "spin"], [2300, "dance"]], cam: [[0, 0.7, 0.1, 1.15], [1600, 0, 0.04, 0.9], [2600, -0.6, 0.12, 1.02], [3600, 0, 0.06, 1]] },
  trophy: { ms: 3800, hit: 1100, prop: "trophy", beats: [[80, "bounce"], [760, "lift"], [2500, "cheer"]], cam: [[0, 0.3, 0.3, 1.35], [1100, 0, -0.12, 0.82], [2500, -0.22, 0.02, 0.95], [3800, 0, 0.06, 1]] },
  rocket: { ms: 3200, hit: 1500, prop: "streaks", beats: [[80, "nod"], [520, "boost"], [1300, "boost"], [1500, "spin"], [2450, "land"]], cam: [[0, 0, 0.06, 0.85], [700, 0.35, -0.3, 1.3], [1700, -0.3, -0.1, 0.9], [3200, 0, 0.06, 1]] },
  podium: { ms: 3600, hit: 520, prop: "podium", beats: [[40, "land"], [1150, "bounce"], [1800, "lift"]], cam: [[0, -0.6, 0.36, 1.4], [1300, 0.15, 0.08, 1], [2600, 0.45, 0.02, 0.9], [3600, 0, 0.06, 1]] },
  whirl: { ms: 3000, hit: 1900, prop: null, beats: [[80, "spin"], [950, "spin"], [1900, "cheer"]], cam: [[0, 0, 0.7, 1.4], [1200, 0.5, 0.2, 0.95], [2200, -0.25, 0.02, 0.9], [3000, 0, 0.06, 1]] },
  stomp: { ms: 2800, hit: 480, prop: "rings", beats: [[40, "land"], [900, "shake"], [1450, "bounce"], [1950, "cheer"]], cam: [[0, 0, -0.2, 1.25], [480, 0, 0.02, 0.84], [700, 0, 0.06, 0.96], [1900, 0.4, 0.14, 0.94], [2800, 0, 0.06, 1]] },
  encore: { ms: 4000, hit: 2380, prop: "trophy", beats: [[80, "dance"], [1320, "flip"], [2380, "lift"]], cam: [[0, -0.7, 0.12, 1.2], [1300, 0, 0.02, 0.95], [2400, 0.3, -0.1, 0.84], [4000, 0, 0.06, 1]] },
};

// A kind of moment: the tier it gets when the caller names none, the routines its cut scenes take in turn, the 2D
// Sendy's acts its small pops take in turn, its sounds, its badge and the words when the caller gives none.
const kind = (tier, title, emoji, routines, acts, sound = tier === "big" ? "achievement" : "success") => ({ tier, title, emoji, routines, acts, sound });
export const KINDS = {
  // the big moments
  goal: kind("big", "Goal!", "⚽", ["flip", "dance", "stomp", "whirl"], ["cheer", "sendit"]),
  strike: kind("big", "Strike!", "🎳", ["stomp", "flip", "whirl"], ["sendit", "cheer"]),
  ace: kind("big", "Hole in one!", "⛳", ["trophy", "rocket", "encore"], ["twirl", "cheer"]),
  win: kind("big", "You win!", "🏆", ["trophy", "encore", "dance", "podium"], ["cheer", "vee"]),
  podium: kind("big", "On the podium!", "🏅", ["podium", "trophy", "dance"], ["vee", "cheer"]),
  record: kind("big", "New record!", "⏱️", ["rocket", "whirl", "flip"], ["sendit", "twirl"]),
  touchdown: kind("big", "Touchdown!", "🏈", ["stomp", "dance", "flip"], ["cheer", "sendit"]),
  homerun: kind("big", "Home run!", "⚾", ["rocket", "whirl", "dance"], ["sendit", "twirl"]),
  slam: kind("big", "Slam dunk!", "🏀", ["stomp", "flip", "dance"], ["sendit", "cheer"]),
  knockout: kind("big", "Knockout!", "🥊", ["stomp", "whirl", "flip"], ["cheer", "vee"]),
  perfect: kind("big", "Perfect!", "💎", ["encore", "trophy", "whirl"], ["twirl", "bliss"]),
  level: kind("big", "Level up!", "⭐", ["rocket", "trophy", "dance"], ["twirl", "cheer"], "levelup"),
  summit: kind("big", "You made the top!", "🏔️", ["trophy", "rocket", "whirl"], ["cheer", "vee"]),
  finish: kind("big", "Finished!", "🏁", ["whirl", "dance", "flip"], ["cheer", "wave"]),
  // the small ones, in the flow of play
  point: kind("small", "Point!", "✨", ["dance", "whirl"], ["vee", "cheer", "wink"]),
  save: kind("small", "What a save!", "🧤", ["stomp", "whirl"], ["grin", "vee", "wink"]),
  spare: kind("small", "Spare!", "🎳", ["whirl", "dance"], ["vee", "wink", "grin"]),
  birdie: kind("small", "Birdie!", "🐦", ["dance", "whirl"], ["vee", "twirl", "giggle"]),
  eagle: kind("small", "Eagle!", "🦅", ["rocket", "flip"], ["twirl", "cheer", "sendit"]),
  basket: kind("small", "Basket!", "🏀", ["dance", "flip"], ["vee", "cheer", "sendit"]),
  hit: kind("small", "Base hit!", "⚾", ["dance", "whirl"], ["grin", "vee", "point"]),
  block: kind("small", "Blocked!", "✋", ["stomp", "whirl"], ["grin", "wink", "vee"]),
  combo: kind("small", "Combo!", "🔥", ["flip", "whirl"], ["sendit", "twirl", "cheer"], "streak"),
  trick: kind("small", "Sent it!", "🤘", ["flip", "rocket"], ["sendit", "twirl", "vee"]),
  lap: kind("small", "Lap!", "🏁", ["whirl", "rocket"], ["point", "vee", "sendit"]),
  checkpoint: kind("small", "Checkpoint!", "🚩", ["whirl", "dance"], ["point", "wink", "grin"]),
  find: kind("small", "Found one!", "🔎", ["dance", "whirl"], ["peek", "giggle", "wink"], "gem"),
  streak: kind("small", "On a streak!", "🔥", ["flip", "dance"], ["sendit", "cheer", "twirl"], "streak"),
  done: kind("small", "Done!", "✅", ["dance", "whirl"], ["vee", "grin", "wink"]),
  nice: kind("small", "Nice one!", "👏", ["dance", "whirl"], ["grin", "wink", "vee", "giggle", "bliss"]),
};
const ANY = kind("small", "Nice one!", "👏", ["dance", "flip", "whirl", "stomp", "rocket"], ["grin", "wink", "vee", "giggle", "cheer"]);

/** What the kit knows about a kind of moment (an unknown kind celebrates as "nice"). */
export const kindOf = (k) => (Object.hasOwn(KINDS, k) ? KINDS[k] : ANY);
/** The tier a request gets: the caller's when it names one, else the kind's own. */
export const tierOf = (k, tier) => (tier === "big" || tier === "small" ? tier : kindOf(k).tier);
/** The routine a kind's nth cut scene plays, and the act its nth small pop plays: each kind takes its own in turn. */
export const routineOf = (k, n = 0) => kindOf(k).routines[((n % kindOf(k).routines.length) + kindOf(k).routines.length) % kindOf(k).routines.length];
export const actOf = (k, n = 0) => kindOf(k).acts[((n % kindOf(k).acts.length) + kindOf(k).acts.length) % kindOf(k).acts.length];

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
/**
 * A request as the director shows it: { kind, tier, title, sub, emoji, key, ms, routine, act, sound, still, place }.
 * `n` is how many of this kind have gone before (it picks the routine); `env` says { reduced, phone }.
 */
export function planOf(req = {}, n = 0, env = {}) {
  const k = text(req.kind, 40) || "nice", spec = kindOf(k), tier = tierOf(k, req.tier);
  const title = text(req.title, 60) || spec.title, sub = text(req.sub, 120);
  const still = !!env.reduced, routine = routineOf(k, n);
  const ms = tier === "small" ? SMALL_MS : still ? STILL_MS : Math.min(BIG_MAX_MS, Math.max(BIG_MIN_MS, ROUTINES[routine].ms));
  return { kind: k, tier, title, sub, emoji: text(req.emoji, 8) || spec.emoji, key: `${tier}|${k}|${title}|${sub}`, ms, routine, act: actOf(k, n), sound: spec.sound, still, phone: !!env.phone, place: Math.min(3, Math.max(1, Math.floor(Number(req.place)) || 1)), mirror: n % 2 === 1 };
}

/** The camera at `t` ms along a routine's path: [yaw, pitch, zoom], eased between its marks. */
export function camAt(path, t, out = [0, 0.06, 1]) {
  let a = path[0], b = path[path.length - 1];
  if (t <= a[0]) b = a;
  else if (t >= b[0]) a = b;
  else
    for (let i = 1; i < path.length; i++)
      if (t <= path[i][0]) {
        a = path[i - 1];
        b = path[i];
        break;
      }
  const span = b[0] - a[0], x = span > 0 ? Math.min(1, Math.max(0, (t - a[0]) / span)) : 1, e = x * x * (3 - 2 * x);
  for (let i = 0; i < 3; i++) out[i] = a[i + 1] + (b[i + 1] - a[i + 1]) * e;
  return out;
}

/** Lets a flash through at most once every `gap` ms (so never more than three in any second): ok(now) → true or false. */
export function createFlashGate(gap = FLASH_GAP_MS) {
  let last = -Infinity;
  return (now) => (now - last >= gap ? ((last = now), true) : false);
}

/** True when a key press may skip a cut scene: not a held key repeating, not a modifier alone, not typing in a box. */
export function skipsOn(e) {
  if (!e || e.repeat || e.isComposing) return false;
  if (["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab", "OS", "Dead", "Unidentified"].includes(e.key)) return false;
  const t = e.target, tag = String(t?.tagName ?? "").toUpperCase();
  return !(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable);
}

// --- the director: one at a time -----------------------------------------------------------------------------------------
/**
 * The queue. `show(item)` puts a celebration on screen and returns { end(why) → ms its leaving takes }; the director
 * keeps the time (so nothing waits on an animation that a hidden tab never runs).
 *   push(req) → Promise<{ shown, skipped, why }>   skip() → true when a cut scene was skipped   cut(item)   clear()
 *   current() → the item showing (or null)          waiting() → how many wait
 */
export function createDirector({ show, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), env = () => ({}) } = {}) {
  let cur = null;
  const wait = [];
  const seen = new Map(); // kind → how many shown (the next takes the next routine)
  const out = (item, shown, why) => item.resolve({ shown, skipped: why === "skip", why });
  const dropWaiting = (keep, why) => {
    for (let i = wait.length - 1; i >= 0; i--) if (!keep(wait[i])) out(wait.splice(i, 1)[0], false, why);
  };
  function start(item) {
    cur = item;
    item.at = now();
    let handle = null;
    try {
      handle = show(item);
    } catch (e) {
      console.error(e);
    }
    item.handle = handle ?? {};
    item.timer = later(() => finish(item, "done"), item.ms);
  }
  function finish(item, why) {
    if (cur !== item || item.ending) return false;
    item.ending = true;
    cancel(item.timer);
    cancel(item.cutTimer);
    let leave = 0;
    try {
      leave = Math.max(0, Number(item.handle.end?.(why)) || 0);
    } catch (e) {
      console.error(e);
    }
    later(() => {
      cur = null;
      out(item, true, why);
      const next = wait.shift();
      if (next) start(next);
    }, leave + GAP_MS);
    return true;
  }
  return {
    push(req) {
      const e = env() ?? {};
      const k = text(req?.kind, 40) || "nice", n = seen.get(k) ?? 0;
      const item = planOf(req, n, e);
      const done = new Promise((r) => (item.resolve = r));
      if (e.hidden) return out(item, false, "hidden"), done; // nobody is looking: nothing queues up behind a hidden tab
      const bigAbout = cur?.tier === "big" || wait.some((w) => w.tier === "big");
      if (item.tier === "small") {
        if (bigAbout) return out(item, false, "busy"), done; // (it would be stale after a cut scene)
        seen.set(k, n + 1);
        if (!cur) return start(item), done;
        // a small one is showing: the newest takes its place once that one has had its moment
        dropWaiting((w) => w.tier !== "small", "replaced");
        wait.push(item);
        if (!cur.ending && cur.cutTimer == null) {
          const showing = cur;
          showing.cutTimer = later(() => finish(showing, "cut"), Math.max(0, SMALL_MIN_MS - (now() - showing.at)));
        }
        return done;
      }
      if ((cur?.tier === "big" && cur.key === item.key) || wait.some((w) => w.key === item.key)) return out(item, false, "duplicate"), done;
      seen.set(k, n + 1);
      dropWaiting((w) => w.tier === "big", "busy");
      while (wait.length >= MAX_WAITING) out(wait.shift(), false, "crowded");
      if (!cur) return start(item), done;
      wait.push(item);
      if (cur.tier === "small") finish(cur, "cut");
      return done;
    },
    /** Ends the cut scene showing (not a small pop: those take no input). False inside the grace time. */
    skip(force = false) {
      if (cur?.tier !== "big" || (!force && now() - cur.at < SKIP_GRACE_MS)) return false;
      return finish(cur, "skip");
    },
    /** Ends this item early if it is the one showing (a phone's toast takes a small pop's place). */
    cut: (item) => finish(item, "cut"),
    /** Drops everything waiting and ends the one showing. */
    clear() {
      dropWaiting(() => false, "cleared");
      if (cur) finish(cur, "cut");
    },
    current: () => cur,
    waiting: () => wait.length,
  };
}

// --- the stage (the browser's half) ---------------------------------------------------------------------------------------
const mq = (q) => HAS_DOM && typeof matchMedia === "function" && matchMedia(q).matches;
const pageEnv = () => ({
  phone: mq(PHONE),
  reduced: HAS_DOM && (document.documentElement.classList.contains("motion-off") || mq("(prefers-reduced-motion: reduce)")),
  hidden: HAS_DOM && document.hidden,
});

function css() {
  if (!document.querySelector('link[href="/css/celebrate.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/celebrate.css" }));
}
function el(tag, cls, kids = []) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) e.append(k);
  return e;
}

let sfx = null;
function sound(name) {
  sfx ??= import("../sfx.js").catch(() => null);
  sfx.then((m) => m?.SFX?.play(name)).catch(() => {});
}

// a phone: this is the one toast, and Sendy's dialogue box tucks out of its way
function clearForPhone() {
  document.getElementById("toast-zone")?.replaceChildren();
  document.querySelector(".dlg.open:not(.dlg-min) .dlg-tuck")?.click();
}

const SENDY_STILL = "/img/sendy.png";
let acts = null; // engine/sendy2d.js, loaded on the first small pop

function showSmall(item) {
  css();
  const face = el("span", "cel-face");
  const title = el("b", "cel-title"), sub = el("span", "cel-sub");
  title.textContent = item.title;
  sub.textContent = item.sub;
  const badge = el("span", "cel-badge");
  badge.textContent = item.emoji;
  badge.setAttribute("aria-hidden", "true");
  const pop = el("div", `cel cel-pop${item.still ? " cel-still" : ""}`, [face, el("span", "cel-words", item.sub ? [title, sub] : [title]), badge]);
  pop.setAttribute("role", "status");
  pop.setAttribute("aria-live", "polite");
  const still = Object.assign(el("img"), { src: SENDY_STILL, alt: "", width: 64, height: 64 });
  face.append(still);
  if (!item.still) {
    acts ??= import("./sendy2d.js").catch(() => null);
    acts.then((m) => {
      if (!m || !pop.isConnected) return;
      const s = m.sendy2d(item.phone ? 56 : 72);
      face.replaceChildren(s.el);
      s.play(item.act);
    });
  }
  let watch = null;
  if (item.phone) {
    clearForPhone();
    const zone = document.getElementById("toast-zone");
    if (zone && typeof MutationObserver !== "undefined") {
      watch = new MutationObserver(() => zone.childElementCount && director.cut(item)); // a toast takes its place
      watch.observe(zone, { childList: true });
    }
  }
  pop.setAttribute("data-focus-keep", ""); // (engine/focus.js: a window that opens while it shows never hides it)
  document.body.append(pop);
  void pop.offsetWidth; // (the entrance runs from the hidden state, with no frame to wait for)
  pop.classList.add("on");
  sound(item.sound);
  return {
    end() {
      watch?.disconnect();
      pop.classList.remove("on");
      setTimeout(() => pop.remove(), 240);
      return 200;
    },
  };
}

// The 3D Sendy: one canvas and one renderer for the page, parked off screen between cut scenes.
let rig = null;
function park() {
  let p = document.querySelector(".cel-park");
  if (!p) {
    p = el("div", "cel-park");
    p.setAttribute("aria-hidden", "true");
    document.body.append(p);
  }
  return p;
}
function sendyRig(phone) {
  if (rig) return rig;
  css();
  const canvas = el("canvas", "cel-sendy");
  canvas.setAttribute("aria-hidden", "true");
  park().append(canvas);
  rig = { canvas, ctl: null, ready: null };
  rig.ready = import("./sendy3d.js")
    .then(async (m) => {
      rig.ctl = m.createSendy3D(canvas, { background: null, quality: phone ? "low" : "high" });
      await rig.ctl.ready;
      if (!rigBusy) rig.ctl.pause();
    })
    .catch(() => null);
  return rig;
}
let rigBusy = false;

const TROPHY = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M18 8h28v14a14 14 0 0 1-28 0z" fill="#ffc94a" stroke="#7a4a00" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 12H9a9 9 0 0 0 11 12M46 12h9a9 9 0 0 1-11 12" fill="none" stroke="#7a4a00" stroke-width="2.5" stroke-linecap="round"/><path d="M28 35h8v9h-8z" fill="#e8a81e" stroke="#7a4a00" stroke-width="2.5"/><path d="M19 44h26v9H19z" fill="#ffc94a" stroke="#7a4a00" stroke-width="2.5" stroke-linejoin="round"/><path d="M32 13l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" fill="#fff6d8"/></svg>`;
const CONFETTI = ["#c6f000", "#ffffff", "#9fe0ff", "#ffb340", "#9ee81f", "#ffe27a"];
const flashOk = createFlashGate();
const head = new Float32Array(4);
const camNow = [0, 0.06, 1];

function showBig(item) {
  css();
  if (item.phone) clearForPhone();
  const title = el("h2", "cel-title"), sub = el("p", "cel-sub"), hint = el("p", "cel-hint");
  title.textContent = item.title;
  sub.textContent = item.sub;
  hint.textContent = item.phone ? "Tap to skip" : "Any key or a click skips";
  const badge = el("span", "cel-badge");
  badge.textContent = item.emoji;
  badge.setAttribute("aria-hidden", "true");
  const words = el("div", "cel-words", item.sub ? [badge, title, sub, hint] : [badge, title, hint]);
  const cam = el("div", "cel-cam");
  const stage = el("div", `cel cel-stage${item.still ? " cel-still" : ""} cel-r-${item.routine}`, [el("div", "cel-beams"), cam, words]);
  stage.setAttribute("role", "status");
  stage.setAttribute("aria-live", "polite");
  stage.tabIndex = -1;
  stage.setAttribute("data-focus-keep", ""); // (a window opening under the scene leaves it pressable: the press skips it)
  // a control under the scene mustn't be pressed by the key that skips it: the scene holds the focus that a button had
  const before = document.activeElement, parked = !!before?.matches?.("button, a[href], summary, [role=button]");
  const still2d = Object.assign(el("img", "cel-sendy-2d"), { src: SENDY_STILL, alt: "" });
  cam.append(still2d);
  document.body.append(stage);
  if (parked) stage.focus({ preventScroll: true });
  void stage.offsetWidth;
  stage.classList.add("on");
  sound(item.sound);

  let raf = 0, fx = null, parts = [], prop = null, over = false;
  if (!item.still) {
    const R = ROUTINES[item.routine], side = item.mirror ? -1 : 1;
    const r = sendyRig(item.phone);
    rigBusy = true;
    cam.append(r.canvas);
    r.ready.then(() => {
      if (over || !r.ctl) return;
      r.ctl.resume();
      if (!r.ctl.fallback) stage.classList.add("cel-3d");
    });
    fx = el("canvas", "cel-fx");
    fx.setAttribute("aria-hidden", "true");
    stage.append(fx);
    const g = fx.getContext("2d");
    const fit = () => {
      const d = Math.min(2, devicePixelRatio || 1);
      fx.width = innerWidth * d;
      fx.height = innerHeight * d;
      g?.setTransform(d, 0, 0, d, 0, 0);
    };
    fit();
    if (R.prop === "trophy") prop = Object.assign(el("div", "cel-prop cel-trophy"), { innerHTML: TROPHY });
    else if (R.prop === "podium") {
      prop = el("div", "cel-prop cel-podium", [2, 1, 3].map((p) => Object.assign(el("i", `cel-step cel-step-${p}${p === item.place ? " you" : ""}`), { textContent: String(p) })));
      prop.dataset.place = String(item.place);
    } else if (R.prop === "rings") prop = el("div", "cel-prop cel-rings", [el("i"), el("i")]);
    else if (R.prop === "streaks") prop = el("div", "cel-prop cel-streaks", [el("i"), el("i"), el("i"), el("i"), el("i")]);
    if (prop) cam.append(prop);
    const count = item.phone ? 46 : 110;
    const burst = (n, x, y, power) => {
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = power * (0.45 + Math.random() * 0.75);
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 9, w: 6 + Math.random() * 7, h: 3 + Math.random() * 5, life: 2.2 + Math.random() * 1.2, c: CONFETTI[(Math.random() * CONFETTI.length) | 0] });
      }
    };
    const t0 = performance.now();
    let last = t0, beat = 0, hit = false, rained = 0;
    const tick = (now) => {
      raf = 0;
      if (over) return;
      const t = now - t0, dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const ctl = r.ctl;
      while (beat < R.beats.length && t >= R.beats[beat][0]) ctl?.react(R.beats[beat++][1]);
      camAt(R.cam, t, camNow);
      if (ctl && !ctl.fallback) ctl.camera(camNow[0] * side, camNow[1], camNow[2]);
      else cam.style.transform = `translateX(${(-camNow[0] * side * 34).toFixed(1)}px) scale(${(1 / camNow[2]).toFixed(3)})`;
      if (!hit && t >= R.hit) {
        hit = true;
        stage.classList.add("cel-hit");
        if (flashOk(now)) stage.append(el("div", "cel-flash"));
        burst(count, innerWidth / 2, innerHeight * 0.52, Math.min(innerWidth, innerHeight) * 1.5);
        sound("levelup");
      }
      if (hit && rained < count && t < R.ms - 900) {
        // a little rain from the top keeps the air full to the end
        const due = Math.floor(((t - R.hit) / 1000) * (count / 3));
        for (; rained < due; rained++) parts.push({ x: Math.random() * innerWidth, y: -12, vx: (Math.random() - 0.5) * 60, vy: 90 + Math.random() * 120, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 8, w: 6 + Math.random() * 7, h: 3 + Math.random() * 5, life: 3, c: CONFETTI[(Math.random() * CONFETTI.length) | 0] });
      }
      if (prop && R.prop === "trophy") {
        // the trophy rides just over his head while his arms are up
        const hd = ctl?.head?.(head);
        prop.style.left = `${((hd ? hd[0] : 0.5) * 100).toFixed(2)}%`;
        prop.style.top = `${((hd ? hd[1] : 0.2) * 100).toFixed(2)}%`;
      }
      if (g) {
        g.clearRect(0, 0, innerWidth, innerHeight);
        for (let i = parts.length - 1; i >= 0; i--) {
          const p = parts[i];
          p.life -= dt;
          if (p.life <= 0 || p.y > innerHeight + 30) {
            parts.splice(i, 1);
            continue;
          }
          p.vy += 520 * dt;
          p.vx *= 1 - 1.4 * dt;
          p.vy *= 1 - 1.1 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vr * dt;
          g.save();
          g.globalAlpha = Math.min(1, p.life / 0.5);
          g.translate(p.x, p.y);
          g.rotate(p.rot);
          g.fillStyle = p.c;
          g.fillRect(-p.w / 2, (-p.h / 2) * Math.abs(Math.cos(p.rot * 1.7)), p.w, p.h * Math.abs(Math.cos(p.rot * 1.7)) + 0.6);
          g.restore();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  bigOn = item;
  return {
    end() {
      over = true;
      if (bigOn === item) bigOn = null;
      if (raf) cancelAnimationFrame(raf);
      stage.classList.remove("on");
      setTimeout(() => {
        if (rig && rig.canvas.parentNode === cam) {
          rig.ctl?.pause();
          rig.ctl?.camera(0, 0.06, 1);
          park().append(rig.canvas);
          rigBusy = false;
        }
        stage.remove();
        parts = [];
        if (parked && before?.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus?.({ preventScroll: true });
      }, 260);
      if (parked && document.activeElement === stage && before?.isConnected) before.focus?.({ preventScroll: true });
      return 260;
    },
  };
}

let bigOn = null; // the cut scene on screen
const director = createDirector({
  show: (item) => (item.tier === "big" ? showBig(item) : showSmall(item)),
  now: () => performance.now(),
  env: pageEnv,
});
if (HAS_DOM) {
  // any key, click or tap skips the cut scene; the listeners only listen (the game under it still gets every event)
  addEventListener("keydown", (e) => bigOn && skipsOn(e) && director.skip(), { capture: true, passive: true });
  addEventListener("pointerdown", () => bigOn && director.skip(), { capture: true, passive: true });
}

/**
 * Sendy celebrates: { kind, title, sub, tier }. `kind` picks his routine (KINDS: goal, strike, ace, win, podium,
 * record, point, save, birdie, combo, find, … anything else celebrates as "nice"); `tier` is "small" (a 1.2 s pop at
 * the edge, never in the way) or "big" (a skippable 2.5–4 s cut scene, for a natural pause only), and is the kind's own
 * when left out. Also: `emoji` (the badge), `place` (1–3, where he stands on the podium routine).
 * Resolves { shown, skipped, why } when it is over (shown false: dropped, see the director's rules).
 */
export function celebrate(req = {}) {
  if (!HAS_DOM) return Promise.resolve({ shown: false, skipped: false, why: "no page" });
  return director.push(req);
}
/** Drops every celebration waiting and ends the one showing (leaving a game). */
export const clearCelebrations = () => director.clear();
/** Loads the 3D Sendy, the 2D acts and the sounds ahead of the first celebration (call it when a match starts). */
export function warmCelebrate() {
  if (!HAS_DOM) return;
  const go = () => {
    const e = pageEnv();
    if (e.reduced) return;
    sendyRig(e.phone);
    acts ??= import("./sendy2d.js").catch(() => null);
    sfx ??= import("../sfx.js").catch(() => null);
  };
  typeof requestIdleCallback === "function" ? requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 600);
}
