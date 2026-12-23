// Where you last were playing on this browser, for the About page's "Back to Sendy Universe" button: the Universe, a
// land (the Sendlands, a Kingdom Realm area, the Colosseum), a sport's page, golf, racing, the realm's hub or sea, with
// the party code its address carried. Each game page says so as it opens (meta/world.js begin, engine/pagemenu.js, the
// Colosseum's lobby, the realm's hub and sea); where in the Universe you stood is world.js's own save (meta/lastspot.js),
// and golf and racing offer "↩ Rejoin party" themselves once you're back.
//
//   rememberPlay(path?, search?)   this page (default: location's path and its ?party= code)
//   lastPlay()                     null (nothing played on this browser yet) or launchplan.js destinationOf's
//                                  { kind, path, search, icon, name, verb, party } plus label (its name), href, at
import { LAUNCH_SPORTS, destinationOf } from "./meta/sendlings/launchplan.js";
import { WORDS } from "./routes.js";

const KEY = "sendy.lastplay";
const NOT_PLAY = ["about", "whitepaper", "launch", "map"]; // (the app's own screens: nothing to go back to)

/** A page as somewhere to come back to: one of the game's words with only a party code after it, else null. */
export function playOf(path, search = "") {
  const word = String(path ?? "").replace(/^\//, "").split(/[/?#]/)[0].toLowerCase();
  if (!WORDS.includes(word) || NOT_PLAY.includes(word)) return null;
  const code = new URLSearchParams(String(search ?? "")).get("party");
  const q = code && /^[A-Za-z0-9-]{1,16}$/.test(code) ? `?party=${code}` : "";
  let to = destinationOf(`/${word}`, q);
  const s = to.kind === "universe" && word !== "world" ? LAUNCH_SPORTS.find((x) => x.word === word) : null; // (racing: a page the pad's list has)
  if (s) to = { ...to, kind: "page", path: `/${word}`, icon: s.icon, name: s.name, verb: "Play" };
  return { ...to, label: to.name, href: `${to.path}${q}` };
}

export function rememberPlay(path = location.pathname, search = location.search) {
  const to = playOf(path, search);
  if (!to) return null;
  try {
    localStorage.setItem(KEY, JSON.stringify({ path: to.path, search: to.search, at: Date.now() }));
  } catch {}
  return to;
}

export function lastPlay() {
  let rec = null;
  try {
    rec = JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {}
  const to = rec && typeof rec.path === "string" ? playOf(rec.path, typeof rec.search === "string" ? rec.search : "") : null;
  return to ? { ...to, at: Number(rec.at) || 0 } : null;
}
