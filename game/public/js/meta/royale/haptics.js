// Send Royale's touch you can feel (owner, 2026-12-22: "real haptic and visual and audio feedback on every
// interaction"): one call per moment (a shot by its gun's class, a hit, a headshot, a takedown, getting hurt, each
// step of a reload, an empty click, a near miss), felt three ways where the device allows:
//   - phones that vibrate from a web page (Android browsers): navigator.vibrate(pattern)
//   - a gamepad with rumble: its vibrationActuator ("dual-rumble": a heavy and a light motor)
//   - iPhone and iPad Safari, which has no vibrate: the tick iOS plays when a switch control flips (a hidden
//     <input type=checkbox switch>, flipped from inside your touch). Unofficial, so it's a bonus: when iOS doesn't
//     play it, nothing else changes.
// Settings: localStorage "sendy.haptics" = "off" turns it all off (on by default).
import { SEE } from "../../vr/see.js";

const KEY = "sendy.haptics";
const P = {
  // a shot, by class: [ms on a phone, heavy motor, light motor]
  pistol: [14, 0.35, 0.6], smg: [9, 0.2, 0.5], rifle: [16, 0.45, 0.6], marksman: [22, 0.6, 0.5], sniper: [40, 1, 0.5],
  shotgun: [34, 0.9, 0.7], lmg: [14, 0.5, 0.5], launcher: [55, 1, 0.3], special: [12, 0.25, 0.5],
  hit: [8, 0, 0.45], head: [[10, 30, 16], 0.2, 0.9], kill: [[22, 40, 34], 0.7, 0.8], hurt: [38, 0.8, 0.2],
  boom: [18, 0.5, 0.2], metal: [7, 0.1, 0.35], heart: [7, 0.1, 0.35],
  step: [7, 0.1, 0.35], empty: [5, 0, 0.3], near: [12, 0.3, 0.1], plant: [[20, 60, 20], 0.5, 0.5], land: [18, 0.5, 0.2],
};
let on = true;
try { on = localStorage.getItem(KEY) !== "off"; } catch {}

let sw = null, lastTick = 0;
const ios = () => typeof navigator !== "undefined" && !navigator.vibrate && /iP(hone|ad|od)/.test(navigator.userAgent ?? "") || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent ?? "") && !navigator.vibrate);
function tick() {
  const now = performance.now();
  if (now - lastTick < 55) return; // (a switch can't flip faster than this anyway)
  lastTick = now;
  if (!sw) {
    sw = document.createElement("label");
    sw.setAttribute("aria-hidden", "true");
    sw.style.cssText = "position:fixed;left:-60px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
    sw.innerHTML = '<input type="checkbox" switch tabindex="-1">';
    document.body.append(sw);
  }
  const was = document.activeElement;
  sw.click();
  if (was && was !== document.activeElement) was.focus?.({ preventScroll: true }); // (the keys stay with the world)
}

/** Feel one moment: a gun's class ("rifle", "shotgun"…) or "hit", "head", "kill", "hurt", "step", "empty", "near", "plant", "land", "boom", "metal", "heart". `k` scales it; told: its sound has been played (in VR that's what's felt). */
export function haptic(kind, k = 1, told = false) {
  if (!on) return;
  if (SEE.feel) return void (told || SEE.feel(`gun:${kind}`, { k })); // (in VR: vr/feel.js has a kick for each)
  const p = P[kind];
  if (!p) return;
  const [ms, strong, weak] = p;
  try {
    if (navigator.vibrate) navigator.userActivation?.hasBeenActive !== false && navigator.vibrate(Array.isArray(ms) ? ms : Math.max(4, Math.round(ms * k)));
    else if (ios()) tick();
    for (const pad of navigator.getGamepads?.() ?? []) {
      const a = pad?.vibrationActuator;
      if (!a?.playEffect) continue;
      a.playEffect("dual-rumble", { duration: Array.isArray(ms) ? ms.reduce((s, x) => s + x, 0) : Math.round(ms * 1.6 * k), strongMagnitude: Math.min(1, strong * k), weakMagnitude: Math.min(1, weak * k) }).catch?.(() => {});
    }
  } catch {}
}
export const haptics = {
  get on() { return on; },
  set on(v) { on = Boolean(v); try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {} },
};
