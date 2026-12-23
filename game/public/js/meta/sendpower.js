// Send Power, the only one the game shows (owner, 2026-12-04: "make a user's send power in the game be tied to the user's
// actually send power from their Verified SendRH.com Account. Only send power earned on SendRH.com counts"). It is the
// number from the player's SendRH.com account, which the game server reads there (gate/sendrh-connect.mjs: /api/sendrh/me
// for your own, the world's badges for everyone else's) and keeps up to date while they play. Nothing in Sendy Universe
// earns it: playing earns XP toward your level (meta/uxp.js). Three states:
//   live        connected, and SendRH.com lets the game keep it up to date: the number, read again every 10 minutes
//   reconnect   connected before the game asked to keep it up to date, or SendRH.com stopped the game's access: the
//               number from the last sign-in, with "Reconnect to keep it live"
//   connect     not connected: "Connect SendRH.com to bring your Send Power"
import { NET } from "../net.js";
import { h } from "../ui.js";
import { SENDRH, isGuest, loadSendrhMe } from "../engine/guest.js";
import { canConnect, connectSendrh } from "../sendrh/connect.js";
import { fmtN as fmt } from "../engine/fmt.js";

export const CONNECT_WORDS = "Connect SendRH.com to bring your Send Power";
export const RECONNECT_WORDS = "Reconnect to keep it live";
/** 1.2k, 34k, 1.5M: for a pill. */
export const compactPower = (n) => {
  const v = Number(n ?? 0);
  return v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e4 ? `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k` : Math.round(v).toLocaleString("en-US");
};

/** This player's Send Power: { state: "live" | "reconnect" | "connect", points?, level?, title?, liveAt?, can } (`can`: a button works here). */
export function mySendPower() {
  const me = SENDRH.me;
  const can = canConnect();
  if (!me?.linked) return { state: "connect", can };
  return { state: me.live ? "live" : "reconnect", points: Number(me.points ?? 0), level: Number(me.level ?? 0), title: me.title ?? null, liveAt: me.liveAt ?? me.seenAt ?? null, can };
}

/** The trip to SendRH.com: a connect, or a reconnect that shows its boxes again so "Stay up to date" can be ticked. */
export const reconnect = (back) => connectSendrh(back, { live: true });

/**
 * The Send Power line for a panel: "⚡ 12,345 Send Power · from SendRH.com" (live), the same with "Reconnect to keep it
 * live" (reconnect), or "Connect SendRH.com to bring your Send Power" (connect). `back`: the place to come back to.
 */
export function sendPowerLine({ back, small = false } = {}) {
  const s = mySendPower();
  const btn = (label, tip, cls, fn) => (s.can ? h(`button.btn.${cls}.btn-sm.sp-btn`, { type: "button", "data-tip": tip, onclick: fn }, label) : null);
  if (s.state === "connect")
    return h(
      "div.sp-line.sp-connect",
      h("span.sp-what", "⚡ ", h("b", CONNECT_WORDS)),
      small ? null : h("small.dim", "Send Power is earned on SendRH.com only. Playing here earns XP toward your level."),
      btn("🔗 Connect SendRH.com", "Sign in at SendRH.com and press Allow: your Send Power comes with you, and stays up to date while you play", "btn-primary", () => connectSendrh(back)),
    );
  const when = s.liveAt ? new Date(s.liveAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  return h(
    `div.sp-line.sp-${s.state}`,
    h("span.sp-what", { "data-tip": s.state === "live" ? `Your Send Power on SendRH.com, read again every 10 minutes while you play (last ${when})` : `Your Send Power on SendRH.com as of ${when}` }, "⚡ ", h("b", fmt(s.points)), " Send Power", h("small.dim", " · from SendRH.com")),
    s.state === "reconnect" ? btn(`↻ ${RECONNECT_WORDS}`, "A quick trip to SendRH.com: tick \"Stay up to date\" and the game keeps your Send Power current while you play", "btn-ghost", () => reconnect(back)) : null,
  );
}

let timer = 0;
/** Reads /api/sendrh/me again every 2 minutes while the page is seen (the server asks SendRH.com at most every 10). */
export function keepSendPowerFresh(onChange = () => {}) {
  if (timer || !NET.sendrh) return;
  timer = setInterval(() => {
    if (document.visibilityState !== "visible" || isGuest()) return;
    const was = JSON.stringify(mySendPower());
    loadSendrhMe()
      .then(() => JSON.stringify(mySendPower()) !== was && onChange())
      .catch(() => {});
  }, 120_000);
}
