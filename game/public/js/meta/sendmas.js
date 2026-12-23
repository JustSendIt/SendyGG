// The Sendmas Wrap (game/meta/wearables.mjs SENDMAS): open all 25 presents of Sendy's Present Hunt, on any days until the
// hunt ends, and it is yours as the 25th opens; a present missed on its day waits, so joining late is fine. Shown in the
// wardrobe (sendlings/panel.js), on the wrap's card in the Fitting Room (game/play/wardrobe.js) and as a present opens
// (xmas.js). Its one import is pure (engine/dayclock.js): the server's tests read the words.
import { leftWords, nextReset } from "../engine/dayclock.js";

export const SENDMAS_TYPE = 355;

const DEC = (d) => `Dec ${d}`;
/** When the hunt ends, on this device's clock: "Dec 25, 7:00 PM your time". */
export const endsWords = (ms, locale = undefined, timeZone = undefined) => `${new Date(ms).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone })} your time`;

/** "🎄 Sendmas Wrap: 7/25 presents" for a count (the server's `sendmas`). */
export const sendmasLine = (p) => `🎄 Sendmas Wrap: ${p.count}/${p.of} presents`;

/** What the count means now, in one or two sentences: `signedIn` false for a guest. */
export function sendmasStatus(p, signedIn = true, now = Date.now()) {
  if (p.got) return p.done ? `You opened all ${p.of} presents: the wrap is yours, in your wardrobe.` : "It's in your wardrobe.";
  if (p.done) return `All ${p.of} presents are open: the wrap is on its way to your wardrobe.`;
  if (p.day > p.of) return "Sendmas is over.";
  if (!signedIn || p.day < 1) return `Open all ${p.of} presents of Sendy's Present Hunt by ${endsWords(p.ends)} and it's yours.${signedIn ? "" : " Sign in to start."}`;
  if (p.waiting) return `${p.waiting} present${p.waiting === 1 ? " is" : "s are"} out and waiting for you. Open them in any order, on any day, until ${endsWords(p.ends)}: the Menu's Present Hunt has every hint.`;
  return `You've opened every present so far. The next one appears in ${leftWords(nextReset(now) - now)}.`;
}

let cache = null; // { at, p }
/** The count of the Send ID you play as (null when this world has no hunt); fresh after 20 s. */
export async function sendmasProgress(fresh = false) {
  if (!fresh && cache && Date.now() - cache.at < 20_000) return cache.p;
  const r = await fetch("/api/rh/meta/wearables", { credentials: "same-origin" }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) : null;
  const p = j?.module && j.sendmas ? j.sendmas : null;
  cache = { at: Date.now(), p };
  return p;
}
/** Forget the cached count (a present just opened). */
export const forgetSendmas = () => (cache = null);

/** A tag with its class names (`div.a.b`), attributes and children (text or elements). */
function el(spec, attrs = {}, kids = []) {
  const [tag, ...cls] = spec.split(".");
  const e = document.createElement(tag);
  if (cls.length) e.className = cls.join(" ");
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of [].concat(kids)) e.append(k);
  return e;
}
/** The card: the line, a tick for each of the 25 presents (one out and not opened yet is ringed) and what it means now. */
export function sendmasCard(p, { signedIn = true, compact = false } = {}) {
  if (!p || (p.day > p.of + 6 && !p.got)) return null;
  const cells = p.days.map((on, i) => {
    const d = i + 1;
    const state = on ? "on" : p.day > p.of ? "gone" : d <= p.day ? "waiting" : "to-come";
    return el(`span.sm-day.is-${state}`, { "aria-hidden": "true", title: `${DEC(d)}${on ? ": opened ✓" : state === "waiting" ? ": waiting for you" : ""}` }, on ? "✓" : String(d));
  });
  return el(
    `div.sm-card${compact ? ".is-compact" : ""}${p.day > p.of && !p.got && !p.done ? ".is-over" : ""}`,
    { role: "group", "aria-label": sendmasLine(p) },
    [el("b.sm-line", {}, sendmasLine(p)), el("div.sm-days", {}, cells), el("p.dim.sm-status", {}, sendmasStatus(p, signedIn))],
  );
}
