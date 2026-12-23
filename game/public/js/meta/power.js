// The HUD's Send Power meter: the number from your verified SendRH.com account, the only Send Power the game shows
// (meta/sendpower.js; the game server reads it at SendRH.com and keeps it up to date while you play). Nothing in Sendy
// Universe earns it: playing earns XP toward your level, which the HUD shows by your name. Not connected, it says
// "Connect SendRH.com to bring your Send Power"; connected before the game kept it live, one tap reconnects. Without a
// Send ID it says "Get your Send ID" and takes you to the ID Office. No three.js here: the HUD draws it on every screen.
import { h } from "../ui.js";
import { RH } from "../sendrh/rh.js";
import { rhReady } from "../sendrh/shell.js";
import { SIGN_UP_TIP, isGuest, signUp } from "../engine/guest.js";
import { NET } from "../net.js";
import { go } from "../nav.js";
import { CONNECT_WORDS, RECONNECT_WORDS, compactPower, mySendPower, reconnect } from "./sendpower.js";
import { connectSendrh } from "../sendrh/connect.js";

/** Opens the ID Office (in the 3D world you're carried to its door first). */
export const toIdOffice = () => (go("loc/idoffice/play"));

/** The meter element (null while SendRH isn't in this world). */
export function powerMeter() {
  if (!rhReady()) return null;
  if (isGuest() && NET.sendrh) return h("button.hud-pill.meta-power.meta-power-join", { type: "button", "data-tip": `You're exploring as a guest. ${SIGN_UP_TIP}`, "aria-label": "Sign in with SendRH.com", onclick: () => signUp() }, "🔗 ", h("b", "Sign in", h("span.rh-chip-free", " with SendRH")));
  if (isGuest()) return h("button.hud-pill.meta-power.meta-power-join", { type: "button", "data-tip": "You're exploring as a guest: sign up free (no wallet) to play, be seen and chat", "aria-label": "Sign up free", onclick: signUp }, "🆔 ", h("b", "Sign up", h("span.rh-chip-free", " free"))); // (a narrow phone shows "Sign up": sendrh.css, as the chip's)
  if (!(RH.account > 0) && NET.sendrh) return h("button.hud-pill.meta-power.meta-power-join", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, "🔗 ", h("b", "Sign in", h("span.rh-chip-free", " with SendRH")));
  if (!(RH.account > 0))
    return h(
      "button.hud-pill.meta-power.meta-power-join",
      { type: "button", "data-tip": "Get your Send ID at the Send ID Office, then everything you do in Sendy Universe earns XP toward your level", onclick: toIdOffice },
      "🆔 ",
      h("b", "Get your Send ID"),
    );
  const s = mySendPower();
  if (s.state === "connect") {
    const tip = `${CONNECT_WORDS}: Send Power is earned on SendRH.com only.${s.can ? " Tap to connect." : ""}`;
    return h("button.hud-pill.meta-power.meta-power-connect", { type: "button", "data-tip": tip, "aria-label": tip, onclick: () => (s.can ? connectSendrh() : go("loc/power/play")) }, "⚡ ", h("b", "Connect SendRH", h("span.rh-chip-free", ".com")));
  }
  const n = Number(s.points ?? 0).toLocaleString("en-US");
  if (s.state === "reconnect") {
    const tip = `Send Power ${n}, from SendRH.com as of your last sign-in there. ${s.can ? `Tap: ${RECONNECT_WORDS}.` : RECONNECT_WORDS + "."}`;
    return h(
      "button.hud-pill.meta-power.meta-power-stale",
      { type: "button", "data-tip": tip, "aria-label": tip, onclick: () => (s.can ? reconnect() : go("loc/power/play")) },
      h("span.meta-power-lv", "⚡"),
      h("b.meta-power-n", compactPower(s.points)),
      h("small.meta-power-again", { "aria-hidden": "true" }, "↻", h("span.meta-power-again-w", " Reconnect")),
    );
  }
  const tip = `Send Power ${n}, from your SendRH.com account: kept up to date while you play. Earned on SendRH.com only.`;
  return h(
    "button.hud-pill.meta-power",
    { type: "button", "data-tip": tip, "aria-label": tip, onclick: () => go("loc/power/play") },
    h("span.meta-power-lv", "⚡"),
    h("b.meta-power-n", compactPower(s.points)),
    h("small.meta-power-src", { "aria-hidden": "true" }, "SendRH"),
  );
}
