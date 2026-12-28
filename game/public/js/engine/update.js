// A new build of the game went live (sendy.gg's deploy, game/ops/live-switch.sh): this page came from the one before,
// so it refreshes itself onto the new one, after a short notice ("Refresh now" skips the wait; it waits while you
// type, so a chat line isn't lost, and while you're in a game or in VR: a page that reloads ends VR, so it's as you leave).
// /api/config says which build the server runs (game/.build); the page asks every
// 30 s, when its tab comes back into view and when the network does. A hidden tab refreshes at once. A server with no
// build (this machine's own game) never asks a page to refresh.
import { NET } from "../net.js";
import { SEE } from "../vr/see.js";
import { isPlaying } from "./rejoin.js";

const EVERY_MS = 30_000;
const NOTICE_S = 6;
let timer = 0;
let showing = false;

async function serverBuild() {
  try {
    const r = await fetch("/api/config", { cache: "no-store" });
    return r.ok ? ((await r.json()).build ?? null) : null;
  } catch {
    return null; // (mid-handover, offline: asked again later)
  }
}
const busy = () => isPlaying() || SEE.on;
const typing = () => {
  const a = document.activeElement;
  return Boolean(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)));
};

function notice(go) {
  showing = true;
  const el = document.createElement("div");
  el.className = "toast build-update";
  el.setAttribute("role", "status");
  el.innerHTML = `<span aria-hidden="true">✨</span> <span>Sendy Universe just updated · refreshing in <b>${NOTICE_S}</b></span> <button type="button" class="btn" data-tip="Reload now to get the update">Refresh now</button>`;
  el.querySelector("button").addEventListener("click", go);
  document.body.append(el);
  let left = NOTICE_S;
  const tick = setInterval(() => {
    if (typing() || busy()) return;
    left--;
    el.querySelector("b").textContent = String(Math.max(0, left));
    if (left <= 0) {
      clearInterval(tick);
      go();
    }
  }, 1000);
}

/** Asks the server which build it runs; another one than this page's: onto it. */
export async function checkBuild() {
  if (!NET.build || showing || busy()) return;
  const now = await serverBuild();
  if (!now || now === NET.build || showing || busy()) return;
  const go = () => (window.SendyPad?.hop(), location.reload()); // (the game's own reload: no launch pad for it)
  if (document.hidden) return go();
  notice(go);
}

/** From the page's start: the checks above, for as long as it's open. */
export function watchBuild() {
  if (!NET.build || timer) return;
  timer = setInterval(checkBuild, EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkBuild();
  });
  addEventListener("online", checkBuild);
  addEventListener("vr:off", checkBuild);
}
