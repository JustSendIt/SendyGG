// The hunts' prizes (game/meta/wearables.mjs PRIZES): the Sendmas Wrap for all 25 presents of Sendy's Present Hunt, and
// the 2027 Firework Wings for all 14 pieces of the New Year Hunt. Any days will do until the hunt ends, and the prize is
// yours as the last one opens; a present missed on its day waits, so joining late is fine. Shown in the wardrobe
// (sendlings/panel.js), on the prize's card in the Fitting Room (game/play/wardrobe.js) and as a present opens (xmas.js,
// newyear.js). Its imports are pure: the server's tests read the words.
import { leftWords, nextReset } from "../engine/dayclock.js";
import { NEW_YEAR } from "../engine/holidays.js";

export const SENDMAS_TYPE = 355;
export const NEWYEAR_TYPE = 470;

/** Each hunt's words, by the `id` the server's answer gives it (an answer without one is Sendmas's). */
export const HUNTS = {
  sendmas: { type: SENDMAS_TYPE, icon: "🎄", prize: "Sendmas Wrap", of: 25, one: "present", many: "presents", yours: "the wrap is yours", way: "the wrap is on its way", it: "it's yours", hunt: "Sendy's Present Hunt", menu: "the Menu's Present Hunt", day: (d) => `Dec ${d}`, over: "Sendmas is over.", past: "Earned at Sendmas 2026", ends: "the end of Dec 31" },
  newyear: { type: NEWYEAR_TYPE, icon: "🎆", prize: "2027 Firework Wings", of: 14, one: "piece", many: "pieces", yours: "the wings are yours", way: "your wings are on their way", it: "they're yours", hunt: "the New Year Hunt", menu: "the Menu's New Year Hunt", day: (d) => `Jan ${d}`, over: "The New Year Hunt is over.", past: "Earned in the New Year Hunt, January 2027", ends: "the end of January" },
};
export const huntOf = (p) => HUNTS[p?.id] ?? HUNTS.sendmas;
/** The hunt whose prize wardrobe type `typeId` is, or null. */
export const huntOfType = (typeId) => Object.entries(HUNTS).map(([id, H]) => ({ id, ...H })).find((H) => H.type === Number(typeId)) ?? null;
/** Whether wardrobe type `typeId` is the New Year Hunt's (its 14 pieces and the wings) and the hunt hasn't begun. */
export const unseenYet = (typeId, now = Date.now()) => now < NEW_YEAR && Number(typeId) > NEWYEAR_TYPE - 15 && Number(typeId) <= NEWYEAR_TYPE;
/** When the hunt ends, on this device's clock: "Jan 1, 12:00 AM your time". */
export const endsWords = (ms, locale = undefined, timeZone = undefined) => `${new Date(ms).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone })} your time`;

/** "🎄 Sendmas Wrap: 7/25 presents" for a count (the server's `sendmas`: the hunt running now). */
export const sendmasLine = (p) => {
  const H = huntOf(p);
  return `${H.icon} ${H.prize}: ${p.count}/${p.of} ${H.many}`;
};

/** What the count means now, in one or two sentences: `signedIn` false for a guest. */
export function sendmasStatus(p, signedIn = true, now = Date.now()) {
  const H = huntOf(p);
  if (p.got) return p.done ? `You opened all ${p.of} ${H.many}: ${H.yours}, in your wardrobe.` : "It's in your wardrobe.";
  if (p.done) return `All ${p.of} ${H.many} are open: ${H.way} to your wardrobe.`;
  if (p.day > p.of) return H.over;
  if (!signedIn || p.day < 1) return `Open all ${p.of} ${H.many} of ${H.hunt} by ${endsWords(p.ends)} and ${H.it}.${signedIn ? "" : " Sign in to start."}`;
  if (p.waiting) return `${p.waiting} ${p.waiting === 1 ? `${H.one} is` : `${H.many} are`} out and waiting for you. Open them in any order, on any day, until ${endsWords(p.ends)}: ${H.menu} has every hint.`;
  return `You've opened every ${H.one} so far. The next one appears in ${leftWords((p.next ?? nextReset(now)) - now)}.`;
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

let asked = null; // { at, p }
/** The server's answer about the hunt (GET meta/presents through `api`, rh.js rhApi), one read for both hunts' parts of the world. */
export function huntAnswer(api, fresh = false) {
  if (!fresh && asked && Date.now() - asked.at < 4000) return asked.p;
  const p = api("meta/presents");
  asked = { at: Date.now(), p };
  p.catch(() => (asked = null));
  return p;
}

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
  const H = huntOf(p);
  const cells = p.days.map((on, i) => {
    const d = i + 1;
    const state = on ? "on" : p.day > p.of ? "gone" : d <= p.day ? "waiting" : "to-come";
    return el(`span.sm-day.is-${state}`, { "aria-hidden": "true", title: `${H.day(d)}${on ? ": opened ✓" : state === "waiting" ? ": waiting for you" : ""}` }, on ? "✓" : String(d));
  });
  return el(
    `div.sm-card${compact ? ".is-compact" : ""}${p.day > p.of && !p.got && !p.done ? ".is-over" : ""}`,
    { role: "group", "aria-label": sendmasLine(p) },
    [el("b.sm-line", {}, sendmasLine(p)), el("div.sm-days", {}, cells), el("p.dim.sm-status", {}, sendmasStatus(p, signedIn))],
  );
}
