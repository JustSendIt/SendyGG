// The way into VR, on every page with a 3D world and the launch pad (js/meta/engine.js and main.js import it). Nothing
// but this small file loads until the browser says a headset is here (Quest's own browser, or a computer with one plugged
// in): then the Enter VR button shows, and the rest (session.js) loads behind it. Settings → VR view says the same with
// your choices (card.js). Coming from another page of ours in the headset, VR carries on by itself where the browser
// allows it (Quest: the "sessiongranted" event), else the button says Continue.
import { VP, onPref } from "./prefs.js";

const MODE = "immersive-vr", WAS = "send.vr.on";
const ASK = { optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"] };
const heard = new Set();
let here = false, wanted = false, btn = null, watch = 0, load = null, mod = null, starting = false;

/** A phone says it does VR too (held in a cardboard box, with nothing to press): no button for it. */
const phone = () => /Android/.test(navigator.userAgent) && /Mobile/.test(navigator.userAgent) && !/OculusBrowser|Quest|Pico|Wolvic|VR\b/i.test(navigator.userAgent);
const xr = () => (phone() ? null : globalThis.navigator?.xr);
const say = () => heard.forEach((fn) => fn());
const kept = (v) => {
  try {
    if (v === undefined) return sessionStorage.getItem(WAS) === "1";
    v ? sessionStorage.setItem(WAS, "1") : sessionStorage.removeItem(WAS);
  } catch {}
  return false;
};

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

const ready = () => (load ??= import("./session.js").then((m) => (mod = m)));

/** Into VR. From a press (the browser insists), or its own go-ahead from the page before. */
async function enter() {
  if (starting || vr.on || !xr()) return false;
  starting = true;
  say();
  try {
    const s = await xr().requestSession(MODE, ASK); // (first: the press that asked is only good for a moment)
    kept(true);
    await queue(); // (VR carried on from the page before may be quicker than look())
    const m = await ready();
    await m.begin(s, { ended: (left) => (left && kept(false), draw(), say()) });
    return true;
  } catch (e) {
    console.warn("VR didn't start", e);
    const { toast } = await import("../ui.js");
    toast(here ? "Your headset didn't answer. Put it on, wake it, then press Enter VR" : "No headset here yet");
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
    btn.addEventListener("click", enter);
    // (in the launch pad's own top row while it's open: it opens, closes and is drawn anew as you pick)
    const seat = () => {
      const home = document.querySelector(".lp-head") ?? document.body;
      if (btn && btn.parentElement !== home) home.append(btn);
    };
    seat();
    watch = setInterval(seat, 500);
  }
  btn.disabled = starting;
  btn.textContent = starting ? "🥽 Starting…" : kept() ? "🥽 Continue in VR" : "🥽 Enter VR";
}

/** The queue the headset's clock takes over (before any game asks for its next frame, where it can be). */
const queue = async () => (await import("./frames.js")).installFrames();

async function look() {
  let ok = false;
  try {
    ok = Boolean(await xr()?.isSessionSupported?.(MODE));
  } catch {}
  if (ok === here) return;
  here = ok;
  if (here) {
    // (before any game asks for its next frame: the headset's clock takes them all over)
    await queue();
    vrStyles();
    ready().catch((e) => console.warn("VR didn't load", e));
  }
  draw();
  say();
}

let begun = false;
/** This page has something to stand in: look for a headset, and offer it. */
export function offer() {
  wanted = true;
  if (begun) return void draw();
  begun = true;
  if (!xr()) return;
  xr().addEventListener?.("devicechange", look);
  xr().addEventListener?.("sessiongranted", () => enter());
  onPref((k) => k === "offer" && draw());
  look();
}
