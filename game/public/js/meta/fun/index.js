// Sendy's Universe, phase 2b: the fun on the way (UNIVERSE.md §1.6, §4, §6).
// Send Blocks to bop, shards and stars, save crystals, Glitchlings in the tall
// grass with a battle and a Capture Cube, the Glitchdex, retro mode (the Konami
// code) and the HUD's season pill with the Season Pass.
//
//   import { installFun } from "./meta/fun/index.js";  installFun();   (once, at boot)
//
// This file is light (no three.js): it fills the Menu's Season Pass and
// Glitchdex entries, listens for the Konami code, and loads the 3D part
// (world.js) when the world mounts, or at once if it already has.
import { NET } from "../../chain.js";
import { P, save } from "../../state.js";
import { toast } from "../../ui.js";
import { bus } from "../bus.js";
import { Menu } from "../menu.js";
import { openSeasonPass } from "./clock.js";
import { play } from "./sounds.js";

let installed = false;
let fun = null; // the world part, once attached
let attaching = null;

/** Wires the fun on the way into the game (idempotent). */
export function installFun() {
  if (installed) return;
  installed = true;
  if (!document.querySelector('link[href="/css/meta-fun.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-fun.css" }));
  Menu.register("glitchdex", { open: () => import("./panels.js").then((m) => m.openGlitchdex()), label: "Glitchdex", sub: "Glitchlings you've met and caught" });
  Menu.register("season", { open: openSeasonPass, label: "Season Pass", sub: "Season Hall: your track, items and board" });
  listenForKonami();
  const w = window.meta;
  if (w?.engine && w.host?.isConnected) attach(w);
  else bus.on("ready", ({ world }) => attach(world));
}

function attach(world) {
  if (world?.land) return null; // a land (js/meta/land/) has no islands' places to set them by
  if (fun?.world === world || attaching) return attaching;
  attaching = import("./world.js")
    .then((m) => m.attachFun(world, { retroOn: retroWanted() }))
    .then((api) => {
      fun = { world, api };
      // the quirks: toys round the islands, placed clear of the things above (quirks.js)
      import("./quirks.js")
        .then((q) => q.attachQuirks(world, api))
        .catch((e) => console.warn("the quirks could not start", e));
      return api;
    })
    .catch((e) => console.warn("the fun on the way could not start", e))
    .finally(() => (attaching = null));
  return attaching;
}

// --- retro mode: ↑ ↑ ↓ ↓ ← → ← → B A (keys or a gamepad's D-pad, B and A), or as swipes and two taps (touch) ---
const CODE = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "KeyB", "KeyA"];
const retroKey = () => `meta.retro.${NET.id}`;
/** Remembered per player: in their save (P), and in this browser for a page without one. */
export function retroWanted() {
  if (typeof P.metaFun?.retro === "boolean") return P.metaFun.retro;
  try {
    return localStorage.getItem(retroKey()) === "1";
  } catch {
    return false;
  }
}
export function setRetro(on) {
  P.metaFun = { ...(P.metaFun ?? {}), retro: on };
  save();
  try {
    localStorage.setItem(retroKey(), on ? "1" : "0");
  } catch {}
  fun?.api.retro.set(on);
  play(on ? "retroOn" : "retroOff");
  toast(on ? "📺 Retro mode on: enter the code again to switch it off" : "Retro mode off", { kind: "good", ms: 2600 });
}
function listenForKonami() {
  let at = 0;
  const feed = (code) => {
    at = code === CODE[at] ? at + 1 : code === CODE[0] ? 1 : 0;
    if (at === CODE.length) {
      at = 0;
      setRetro(!retroWanted());
    }
  };
  // key-ups: the world's keys swallow their key-downs, never their key-ups
  addEventListener(
    "keyup",
    (e) => {
      if (e.target?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (CODE.includes(e.code)) feed(e.code);
      else at = 0;
    },
    true,
  );
  // a gamepad: each fresh press as controls.js reports it (the D-pad, then B and A; any other button starts over)
  bus.on("padPress", ({ code }) => feed(code));
  // touch: swipe up, up, down, down, left, right, left, right, then tap, tap
  let down = null;
  addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "touch" && e.isPrimary) down = { x: e.clientX, y: e.clientY, t: performance.now() };
    },
    { capture: true, passive: true },
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (!down || e.pointerType !== "touch" || !e.isPrimary) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y, ms = performance.now() - down.t;
      down = null;
      if (ms > 600) return void (at = 0);
      const d = Math.hypot(dx, dy);
      if (d < 12) return feed(at === 8 ? "KeyB" : at === 9 ? "KeyA" : "tap");
      if (d < 40) return;
      feed(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "ArrowRight" : "ArrowLeft") : dy > 0 ? "ArrowDown" : "ArrowUp");
    },
    { capture: true, passive: true },
  );
}

/** For tests and the console: the world part (once attached). */
export const funApi = () => fun?.api ?? null;
