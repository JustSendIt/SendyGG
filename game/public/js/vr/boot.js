// The way into VR, on every page with a 3D world and the launch pad (js/meta/engine.js and main.js import it). Nothing
// but this small file (and the frame queue's) loads until the browser says a headset is here (Quest's own browser, or a computer with one plugged
// in): then the Enter VR button shows, and the rest (session.js) loads behind it. Settings → VR view says the same with
// your choices (card.js). Coming from another page of ours in the headset, VR carries on by itself where the browser
// allows it (Quest: the "sessiongranted" event, heard by js/padgate.js as the page starts), else the button says Continue.
import { installFrames } from "./frames.js";
import { VP, bothEyes, onPref } from "./prefs.js";

const MODE = "immersive-vr", WAS = "send.vr.on";
const ask = () => ({ optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking", ...(bothEyes() === "layers" ? ["layers"] : [])] }); // (layers: a surface of two sheets, pair.js)
const heard = new Set();
let here = false, wanted = false, btn = null, watch = 0, load = null, mod = null, starting = false, tried = false, broke = false;
let fails = 0; // starts in a row that never came to a picture

/**
 * A phone or a tablet says it does VR too (held in a cardboard box, with nothing to press): no button for it. "Desktop
 * site" on one calls itself a plain Linux computer, but it's still touched with a finger and has no mouse.
 */
export function handheld(nav = navigator, match = (q) => matchMedia(q).matches) {
  const ua = nav.userAgent;
  if (/OculusBrowser|Quest|Pico|Wolvic|VR\b/i.test(ua)) return false;
  return /Android/.test(ua) || (/Linux/.test(ua) && nav.maxTouchPoints > 1 && match("(pointer: coarse)") && !match("(any-pointer: fine)"));
}
const say = () => heard.forEach((fn) => fn());
const kept = (v) => {
  try {
    if (v === undefined) return sessionStorage.getItem(WAS) === "1";
    v ? sessionStorage.setItem(WAS, "1") : sessionStorage.removeItem(WAS);
  } catch {}
  return false;
};
let real = kept(); // (one of those that says it's a headset after all, Android's own; and one VR was on in a page ago)
const xr = () => (!real && handheld() ? null : globalThis.navigator?.xr);
// (VR carried over from the page before: the headset's clock runs this page from its very first frame, or a game that
// asked the browser for one just before would wait for it for good)
if (kept()) installFrames();

/** What Settings asks: { here: a headset is here, on: you're in it, enter(), leave(), change(fn) }. */
export const vr = {
  get here() {
    return here;
  },
  get on() {
    return Boolean(mod?.live());
  },
  get starting() {
    return starting;
  },
  /** VR's code is still on its way: a headset taken before it's in would be dark until then. */
  get loading() {
    return !mod && !tried;
  },
  /** It never came: a headset's browser remembers a file that failed until the page is loaded anew, so that's what a press does. */
  get broke() {
    return broke && !mod;
  },
  enter,
  leave: () => mod?.leave(),
  change: (fn) => (heard.add(fn), () => heard.delete(fn)),
};

/** css/vr.css, once: where a headset is, or with the VR view card open. */
export function vrStyles() {
  if (document.querySelector("link[data-vr]")) return;
  const l = document.createElement("link");
  (l.rel = "stylesheet"), (l.href = "/css/vr.css"), (l.dataset.vr = "");
  document.head.append(l);
}

const ready = () => (load ??= import("./session.js").then((m) => (mod = m), (e) => {
  broke = true;
  throw e;
}));
const LATE = 8000, GRANT = 4000; // ms: the longest a headset waits for VR's code; how soon the browser gets its yes (Meta's own toolkit counts on 30 s)
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("VR's code took too long")), ms))]);

/**
 * VR goes on from the page before: the browser has just said it may. VR's own code first and then the headset, or it'd be
 * dark till the code is in; but never later than GRANT, while the browser still takes a yes. One yes, for one session.
 */
export async function carry() {
  const at = globalThis.SendyVR;
  globalThis.SendyVR = null;
  if (at == null || vr.on || starting) return false;
  installFrames();
  vrStyles();
  await within(ready(), Math.max(0, at + GRANT - performance.now())).catch(() => {});
  return !vr.broke && enter({ carried: true });
}

/**
 * No picture came of it: what to do now. got: the headset was ours for a moment. (Its browser may be stuck so that no start
 * comes to one on any page until it's closed: said from the second time on)
 */
async function sorry(got) {
  if (got) fails++;
  const again = fails > 1, say = await import("../ui.js");
  say.toast(!got ? (here ? "Your headset didn't answer. Put it on, wake it, then press Enter VR" : "No headset here yet") : again ? "VR didn't start again. Close your headset's browser all the way, open it, then press Enter VR" : `VR didn't start. Press ${vr.broke ? "Reload for VR" : "Enter VR"} to try again`, again ? { ms: 9000 } : undefined);
}

/**
 * VR ended by itself (idle.js): the page says so till somebody answers. After a long sleep it starts anew first, once the
 * site answers (a headset that wakes has no network for a moment): nothing hours old goes on, all it held is let go of, and
 * it's today's version.
 */
const BACK = "send.vr.back", LONG = 10 * 60; // s
async function back({ why, slept = 0 }) {
  const note = () => import("./asks.js").then((m) => m.sayWhy(why, enter)).catch(() => {});
  if (slept < LONG) return note();
  for (let i = 0; i < 20 && !vr.on; i++) {
    if (await fetch("/api/config", { cache: "no-store" }).then((r) => r.ok, () => false)) {
      try {
        sessionStorage.setItem(BACK, why);
      } catch {}
      if (vr.on || starting) return;
      return window.SendyPad?.hop(), location.reload();
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  note();
}
/** The page before this one ended VR and started anew: said here. */
function wasBack() {
  try {
    const why = sessionStorage.getItem(BACK);
    if (why) sessionStorage.removeItem(BACK), back({ why });
  } catch {}
}

/** Into VR. From a press (the browser insists), or its own go-ahead from the page before (carried). */
async function enter({ carried = false } = {}) {
  if (starting || vr.on || !xr()) return false;
  if (vr.broke) return window.SendyPad?.hop(), location.reload(), false;
  starting = true;
  say();
  for (const t of document.querySelectorAll?.("#toast-zone > .toast") ?? []) if (t.textContent.startsWith("VR didn't start") || t.querySelector(".vr-back")) t.remove(); // (a new try: the word on the last one goes)
  let s = null, told = false;
  try {
    s = await xr().requestSession(MODE, ask()); // (first: the press that asked is only good for a moment)
    kept(true);
    installFrames(); // (VR carried on from the page before may be quicker than look())
    vrStyles();
    const m = mod ?? (await within(ready(), LATE));
    // (came: it had at least one picture. One that's over before that was no visit: said, or a press would seem to do nothing)
    await m.begin(s, {
      carried,
      ended(left, came = true, by = null) {
        if (left || by) kept(false);
        came ? (fails = 0) : ((told = true), sorry(true));
        draw(), say();
        if (by) back(by);
      },
    });
    return !told;
  } catch (e) {
    console.warn("VR didn't start", e);
    // (the headset is already ours: given back, never left dark)
    if (s) kept(false), s.end().catch(() => {});
    else if (carried) return false; // (nobody asked on this page: the button says Continue)
    if (!told) sorry(Boolean(s));
    return false;
  } finally {
    starting = false;
    draw();
    say();
  }
}

function draw() {
  const show = here && wanted && VP.offer === "on" && !vr.on;
  if (!show) return void (btn?.remove(), clearInterval(watch), (btn = null));
  if (!btn) {
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "vr-enter";
    btn.dataset.tip = "Step inside: this world, all around you, in your headset";
    btn.addEventListener("click", () => enter());
    // (in the launch pad's own top row while it's open: it opens, closes and is drawn anew as you pick. Among its tabs on a
    // screen that has them, css/launch.css "with tabs": its name is hidden on the smallest)
    const seat = () => {
      const home = document.querySelector(globalThis.matchMedia?.("(max-width: 899px), (max-height: 560px)").matches ? ".lp-tabs" : ".lp-head") ?? document.body;
      if (btn && btn.parentElement !== home) home.append(btn);
    };
    seat();
    // (and the room a headset shows first is made ahead, by this page's own 3D once there is one: session.js)
    watch = setInterval(() => (seat(), !starting && mod?.warm()), 500);
  }
  btn.disabled = starting || vr.loading;
  btn.textContent = starting ? "🥽 Starting…" : vr.broke ? "🥽 Reload for VR" : vr.loading ? "🥽 Getting ready…" : kept() ? "🥽 Continue in VR" : "🥽 Enter VR";
}

async function look() {
  let ok = false;
  try {
    ok = Boolean(await xr()?.isSessionSupported?.(MODE));
  } catch {}
  if (ok === here) return;
  here = ok;
  if (here) {
    // (before any game asks for its next frame: the headset's clock takes them all over)
    installFrames();
    vrStyles();
    wasBack();
    ready().then((m) => setTimeout(m.warm, 300), (e) => console.warn("VR didn't load", e)).then(() => ((tried = true), draw(), say())); // (didn't load: a press loads the page anew)
  }
  draw();
  say();
}

let begun = false;
/** This page has something to stand in: look for a headset, and offer it. */
export async function offer() {
  wanted = true;
  if (begun) return void draw();
  begun = true;
  if (handheld()) real ||= Boolean((await navigator.userAgentData?.getHighEntropyValues?.(["formFactors"]).catch(() => null))?.formFactors?.includes("XR"));
  if (!xr()) return;
  xr().addEventListener?.("devicechange", look);
  xr().addEventListener?.("sessiongranted", () => ((globalThis.SendyVR ??= performance.now()), carry())); // (said later than js/padgate.js listens for)
  onPref((k) => k === "offer" && draw());
  look();
}
