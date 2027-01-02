// The first Sendling and the launch pad, as plain data (no DOM, no chain: tests import it as is). Which screen a
// player gets on arriving (arrive.js), the sports the pad offers (each its own page: routes.js SPORT_PAGES and golf)
// and the places it can warp you to (the Menu's own Places list: built places, by region, and the Moon club).
import { ADMIN_PAGE, GOLF, KIT_HUB, LANDS, RACING, SKIING, SURFING, CLIMBING, TOURNAMENTS, REALM_AREAS, REALM_AREA_NAMES, REALM_HUB, REALM_SEA, SPORT_PAGES, isKitWord, placeOf, sportOfPage } from "../../routes.js";

/** The sports the launch pad offers, in the Menu's order: { id, word (its page), icon, name }. */
export const SPORT_ICONS = { soccer: "⚽", hockey: "🏒", tennis: "🎾", volley: "🏐", bowling: "🎳", hoops: "🏀", slugger: "⚾", football: "🏈" };
const SPORT_NAMES = { soccer: "Soccer", hockey: "Hockey", tennis: "Tennis", volley: "Volleyball", bowling: "Bowling", hoops: "Basketball", slugger: "Baseball", football: "Football" };
export const LAUNCH_SPORTS = [{ id: "golf", word: GOLF, icon: "⛳", name: "Golf" }, ...Object.keys(SPORT_PAGES).map((id) => ({ id, word: SPORT_PAGES[id], icon: SPORT_ICONS[id] ?? "🏟️", name: SPORT_NAMES[id] ?? id })), { id: "colosseum", word: REALM_AREAS.arena, icon: "⚔️", name: "Colosseum" }, { id: "racing", word: RACING, icon: "🏎️", name: "Racing" }, { id: "skiing", word: SKIING, icon: "🎿", name: "Skiing" }, { id: "surfing", word: SURFING, icon: "🏄", name: "Surfing" }, { id: "climbing", word: CLIMBING, icon: "🧗", name: "Climbing" }, { id: "royale", word: "royale", icon: "🪂", name: "Royale" }, { id: "skate", word: "skate", icon: "🛹", name: "Skate" }];
/** Send Tournaments: 3, 5 or 10 of the games above, one after another (tournaments/rules.js). Beside the list, never in
 *  it: the list is what a tournament's players pick from, so a game added there is in every tournament too. */
export const TOURNAMENT = { id: "tournaments", word: TOURNAMENTS, icon: "🏆", name: "Send Tournaments" };

/**
 * What a player sees on arriving: "present" (the first-Sendling cut scene), "launch" (the launch pad) or null.
 * The pad is sendy.gg/ itself (the owner, 2026-12-08; engine/home.js): `gate` is true there, `fresh` a sign-up just now
 * (on any page). The present goes first for a Send ID with no Sendling whose free Toy Box is still unclaimed, or claimed
 * and not yet adopted (a sign-up that closed the tab mid-present picks up where it stopped).
 * @param s { gate, fresh, joined, sendlings, starterClaimed, active, boxes ({ sealed, opening, opened }) }
 */
export function arrival(s) {
  if (!s?.gate && !s?.fresh) return null;
  if (s.joined && s.sendlings && !s.active) {
    const waiting = (s.boxes?.sealed ?? 0) + (s.boxes?.opening ?? 0) + (s.boxes?.opened ?? 0) > 0;
    if (!s.starterClaimed || waiting) return "present";
  }
  return "launch";
}

/** The game's pages outside the app (their own documents, loading padgate.js with `data-away`): golf, the sports, racing, skiing, surfing, climbing, the realm's hub and sea. */
export const AWAY_PAGES = [GOLF, ...Object.values(SPORT_PAGES), RACING, SKIING, SURFING, CLIMBING, TOURNAMENTS, REALM_HUB, REALM_SEA];

/** The World Kit's showcases by name on the pad's button (any other world: its address). */
const KIT_NAMES = { robinhoodworld: "Robinhood World (unofficial)", arbitrumworld: "Arbitrum World (unofficial)" };
const LAND_LABELS = { citadel: ["🏰", "The Sendlands"], royale: ["🪂", "Send Royale"], [REALM_AREAS.arena]: ["⚔️", "The Send Colosseum"], [REALM_AREAS.stands]: ["⚔️", "The Send Colosseum"] };

/**
 * Where the pad carries a player on, from the address they came in by: { kind, path, search, hash, icon, name, verb, party }.
 * kind: "universe" (/, /world, /map: the warp list applies), "place" (a building, over the world), "land" (the
 * Sendlands, a Kingdom Realm area, the Colosseum: the app's own page) or "page" (golf, a sport, the realm's hub or sea:
 * a page of its own, reached from /launch). `party` is an invite's code, shown on the button and kept in `search`.
 * @param placeName (id) → { name, emoji } for a place (engine/locations.js LOCATIONS), optional
 */
export function destinationOf(path, search = "", hash = "", placeName = null) {
  const word = String(path ?? "/").replace(/^\//, "").split("/")[0].toLowerCase();
  const q = String(search ?? "");
  const code = new URLSearchParams(q).get("party");
  const party = code && /^[A-Za-z0-9-]{1,16}$/.test(code) ? code.toUpperCase() : null;
  const out = (kind, icon, name, verb = "Go to") => ({ kind, path: `/${word}`, search: q, hash: String(hash ?? ""), icon, name, verb, party });
  if (!word || word === "world" || word === "map" || word === "launch") return { ...out("universe", "🌌", "Sendy Universe"), path: word === "map" ? "/map" : "/world" };
  if (word === "playground") return out("universe", "🛝", "the Playground");
  // golf, each sport, racing: the pad's own sports list says how each is called
  if (word === TOURNAMENTS) return out("page", TOURNAMENT.icon, TOURNAMENT.name, "Play");
  const sport = AWAY_PAGES.includes(word) && (LAUNCH_SPORTS.find((x) => x.word === word) ?? LAUNCH_SPORTS.find((x) => x.id === sportOfPage(word)));
  if (sport) return out("page", sport.icon, sport.name, "Play");
  if (word === REALM_HUB) return out("page", "👑", "the Kingdom Realm");
  if (word === REALM_SEA) return out("page", "🌊", "the Kingdom Sea");
  if (LANDS.includes(word)) {
    const area = Object.keys(REALM_AREAS).find((a) => REALM_AREAS[a] === word);
    const [icon, name] = LAND_LABELS[word] ?? ["👑", REALM_AREA_NAMES[area] ?? word];
    return out("land", icon, name);
  }
  const id = placeOf(word);
  if (id) {
    const p = placeName?.(id);
    return out("place", p?.emoji ?? "🏛️", p?.name ?? id);
  }
  // the Sendy World Kit (js/kit/): its hub, its reports queue, and every world made with it (/<name>world)
  if (word === KIT_HUB || word === ADMIN_PAGE) return out("land", "🌍", word === ADMIN_PAGE ? "the world reports" : "the Worlds");
  if (isKitWord(word)) return out("land", "🌍", KIT_NAMES[word] ?? `the world /${word}`);
  return { ...out("universe", "🌌", "Sendy Universe"), path: "/world" };
}

/** The pad's way in for a destination: "🌌 Play in Sendy Universe", "⛳ Play Golf · party ABCD", "🏰 Go to The Sendlands". */
export function goLabel(to) {
  if (to?.path === "/playground") return "🛝 Play in the Playground";
  if (!to || to.kind === "universe") return "🌌 Play in Sendy Universe";
  return `${to.icon} ${to.verb ?? "Go to"} ${to.name}${to.party ? ` · party ${to.party}` : ""}`;
}

/**
 * The launch pad's "Warp in at" list: where you left off, then each region's ring and its built places, then the
 * Moon club (the same places the Menu's Places list warps to). `value` is what warpOf reads.
 * @param locations engine/locations.js LOCATIONS; regions REGIONS; stateOf its stateOf; order the Menu's region order
 */
export function warpChoices(locations, regions, stateOf, order = [], club = null) {
  const out = [{ value: "", label: "📍 Where I left off" }];
  const ids = order.filter((r) => regions[r]).concat(Object.keys(regions).filter((r) => !order.includes(r)));
  for (const r of ids) {
    const places = Object.keys(locations).filter((id) => locations[id].region === r && stateOf(id) === "built");
    if (!places.length) continue;
    out.push({ value: `region:${r}`, label: `⤳ ${regions[r].name}`, group: regions[r].name });
    for (const id of places) out.push({ value: `place:${id}`, label: `${locations[id].emoji ?? "·"} ${locations[id].name}`, group: regions[r].name });
  }
  if (club) out.push({ value: "moon", label: `🪩 The ${club.name}`, group: "Up in space" });
  return out;
}

/** Play's own words for a place picked from that list ("🏦 Play at the Bank"), or null for one that isn't a place. */
export function warpLabel(value, label) {
  const [, icon, name] = String(label ?? "").match(/^(\S+)\s+(.+)$/) ?? [];
  if (!warpOf(value) || !name) return null;
  return `${icon} Play ${String(value).startsWith("region:") ? "in" : "at"} ${name.replace(/^The /, "the ")}`;
}

/** The pad's layouts, the roomiest first (css/launch.css [data-room]). On a wide screen: everything; no lines under the
 *  names; no headings; lower tiles. With tabs: Play right across; Play sharing its row; no headings; the tabs alone on top. */
export const ROOMS = ["roomy", "cozy", "snug", "tight"];
/** The first of them in which `fits(room)` says everything shows, else the last (its list scrolls). */
export const roomFor = (fits) => ROOMS.find((r) => fits(r)) ?? ROOMS.at(-1);

/** A warpChoices value as the Menu's warp takes it ({ region } | { place } | { moon }), or null to stay put. */
export function warpOf(value) {
  const v = String(value ?? "");
  if (v === "moon") return { moon: true };
  const [k, id] = v.split(":");
  if (k === "region" && id) return { region: id };
  if (k === "place" && id) return { place: id };
  return null;
}

/** The explainer after the reveal: what a Sendling is, how you play with it, what it needs from you. */
export const LEARN = [
  { icon: "🧸", title: "What's a Sendling?", text: "Your Sendling is you in Sendy Universe: your look, your name tag, your buddy. It lives on the chain, so it's really yours to keep, name and dress." },
  { icon: "🎮", title: "Play together", text: "Walk, fly, ski, surf, race and play sports as your Sendling. Press E at a door to go in. The Menu (☰, or Tab) takes you anywhere, and 🧸 My Sendling is always one tap away." },
  { icon: "💛", title: "Look after it", text: "Play with it every day: each day you play and earn XP, it gets a Frenship point. A week without play and it loses a point a day. XP only comes from really playing: exploring, games, quests and sports. Never from waiting." },
  { icon: "🏡", title: "Away for a while?", text: "Check it in at the Day Care in Sendling Gardens: its Frenship won't fall while you're gone (no XP or Frenship there: those come from playing)." },
];
