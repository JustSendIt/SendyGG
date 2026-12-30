// Every address a player sees on sendy.gg is one word of lowercase letters (the owner, 2026-11-29: "Make all
// routes on the site clean without any characters, just letters"): /world, /map, /about, /whitepaper, a place
// by its name (/forge, /idoffice, /herodrop), and the Kingdom Realm's pages (/kingdomrealm, /kingdomfields, ...).
// One word, never a nested path: the pages load their files relative to the address.
// What used to ride in the address and isn't a page of its own (a place's tab, the Menu search's verb, the door
// you came in by, whose clubhouse, the chain) rides in history.state: kept on reload, back and forward.
// Old addresses keep working: the server answers /realm/..., /index.html and a wrong case or trailing slash with
// a 301 (resolve below), and the page turns an old #world, #map, #about/paper or #loc/<id>/... into its path.
// Shared by the page (nav.js, realm/realm.js keeps a copy of REALM_AREAS) and the server (server.mjs).

/** Every place's id (engine/locations.js LOCATIONS; game/meta/test/routes.test.mjs keeps the two the same). */
export const PLACES = [
  "forge", "lab", "crown", "ledger", "watchtower", "chronicle", "codex", "hero", "heroDrop", "train", "quest", "monster", "arena", "treasure", "equip", "shop", "craft", "treasureDrop", "realm",
  "amm", "twap", "referral", "revenue", "pol", "feeRouter", "staking", "farm", "gauge", "bribe", "grant", "bounty", "drop", "premium", "curve", "ladder", "nftLoan", "uri", "vesting",
  "airdrop", "lockVault", "rugEscrow", "sequencer", "lending", "lendVault", "restaking", "harvest", "stream", "market", "aggregator", "feeLocker", "crier", "stats", "idoffice", "power",
  "wall", "halls", "calls", "kiosk", "ghosts", "lodge", "plaza", "squads", "forum", "memes", "trading", "arcade", "season", "sendling", "wardrobe", "workshop", "prizeDraw", "rally", "rental", "pocket", "loom", "daycare",
];
/**
 * The places that aren't any more: the seven markets the Send Marketplace took in (2026-12-04), and the Rocket Run
 * Launchpad (the owner retired Rocket Run, 2026-12-13), whose neighbour is the Send Arcade. Their old words lead there
 * (the server answers each with a 301; a link inside the game to one of them opens the place it leads to).
 */
export const MOVED = { bazaar: "market", offers: "market", auction: "market", nftpool: "market", exchange: "market", positionmarket: "market", bnpl: "market", rocket: "arcade" };
/** The game's own pages, beside the places (/launch: the launch pad on its own, before a page outside the app: padgate.js). */
export const PAGES = ["world", "map", "about", "whitepaper", "launch", "playground", "worlds", "admin"];
/** The Sendy World Kit (js/kit/, game/KIT.md): its hub (/worlds), and the owner's and moderators' queue (/admin). */
export const KIT_HUB = "worlds";
export const ADMIN_PAGE = "admin";
/**
 * A world made with the kit is the word of its name and "world": /robinhoodworld, /arbitrumworld, /sandboxworld (a
 * guest's own draft). No page of the game's own ends in "world" but /world itself (routes.test.mjs keeps it so).
 */
export const kitWordOf = (slug) => `${slug}world`;
export const isKitWord = (word) => typeof word === "string" && /^[a-z]{3,20}world$/.test(word) && !PAGE_FILE.has(word);
/** The world's slug behind its word (robinhoodworld → robinhood), or null. */
export const kitSlugOf = (word) => (isKitWord(word) ? word.slice(0, -5) : null);
/** The Support board (public/sendsupport/): everyone's feedback, a page of its own (game/meta/support.mjs). */
export const SUPPORT = "support";
/** "Want your own world?" (public/sendworlds/): a page to read, with a short form (game/meta/worldrequests.mjs). */
export const CUSTOM = "customworlds";
/** The pages that are to read, not to play: no pad, no Sendling, no score. */
export const READING = [SUPPORT, CUSTOM];
/** Send Golf (public/sendgolf/): its course, a page of its own. */
export const GOLF = "golf";
/** Send Racing (public/sendracing/): races by party code on its ten world courses, a page of its own. */
export const RACING = "racing";
export const SKIING = "skiing"; // Send Skiing (public/sendskiing/: ski races by party code)
export const SURFING = "surfing"; // Send Surfing (public/sendsurfing/: surf heats by party code)
export const CLIMBING = "climbing"; // Send Climbing (public/sendclimbing/: races up ten walls by party code)
export const TOURNAMENTS = "tournaments"; // Send Tournaments (public/sendtournaments/: 3, 5 or 10 of the games, one table)
/** Send Sports (public/sendsports/): each sport a page of its own, by its everyday name (sport id → word). */
export const SPORT_PAGES = { soccer: "soccer", hockey: "hockey", tennis: "tennis", volley: "volleyball", bowling: "bowling", hoops: "basketball", slugger: "baseball", football: "football" };
/** The sport behind a page's word (basketball → hoops), or null. */
export const sportOfPage = (word) => Object.keys(SPORT_PAGES).find((s) => SPORT_PAGES[s] === String(word).replace(/^\//, "")) ?? null;
/** The games' own pages, by word: a trip to SendRH.com from one comes back to it (gate/sendrh-connect.mjs). */
export const isGamePage = (word) => word === GOLF || word === RACING || word === SKIING || word === SURFING || word === CLIMBING || word === TOURNAMENTS || word === "colosseum" || Object.values(SPORT_PAGES).includes(word);
/** A place's tabs (engine/scene.js TABS). */
export const TABS = ["play", "bench", "codex"];
/** The Kingdom Realm (public/realm/): its hub and its sea, each a page of its own. */
export const REALM_HUB = "kingdomrealm";
export const REALM_SEA = "kingdomsea";
/** The realm's areas (realm/world3d/main.js AREAS) by their own names on the signs, one page each. */
export const REALM_AREAS = {
  city: "kingdomcity",
  fields: "kingdomfields",
  woods: "kingdomwoods",
  docks: "kingdomdocks",
  avenues: "kingdomavenues",
  cave: "monsterlair",
  cave_b1: "crystaltunnels",
  cave_b2: "hollow",
  workshop: "blacksmith",
  arena: "colosseum",
  stands: "colosseumstands",
  clubhouse: "clubhouse",
};
/** Each area's name on its signs (the loading screen's "where"; realm/areas/data.js titles them the same). */
export const REALM_AREA_NAMES = {
  city: "Kingdom City", fields: "Kingdom Fields", woods: "Kingdom Woods", docks: "Kingdom Docks", avenues: "Kingdom Avenues", cave: "Monster Lair",
  cave_b1: "Crystal Tunnels", cave_b2: "The Hollow", workshop: "The Blacksmith", arena: "The Colosseum", stands: "Colosseum Stands", clubhouse: "Clubhouse",
};
/**
 * The lands: worlds of their own on the Universe's engine (js/meta/land/: world.js land mode), one page each: the
 * Sendlands, and every Kingdom Realm area by its word (js/meta/land/realm.js; the overworld's five words are one land).
 */
export const LANDS = ["citadel", "royale", "arenas", "skate", ...Object.values(REALM_AREAS)]; // (royale: Send Royale, js/meta/land/royale.js; arenas: Send Royale Arenas, js/meta/land/arenas.js; skate: the Send Skate Park, js/meta/land/skate.js)
/**
 * The Send account's lands on the public game (the owner, 2026-12-15): the Sendlands and the Kingdom Realm (its hub, its
 * sea and every area but the Send Colosseum's two, a game of its own). Anyone else at one of these words plays Sendy
 * Universe (server.mjs), and /api/config `ownerLands` says whether this page may show them (NET.ownerLands).
 */
export const OWNER_LANDS = ["citadel", REALM_HUB, REALM_SEA, ...Object.entries(REALM_AREAS).filter(([a]) => a !== "arena" && a !== "stands").map(([, w]) => w)];

const PLACE_OF = new Map(PLACES.map((id) => [id.toLowerCase(), id]));
const AREA_OF = new Map(Object.entries(REALM_AREAS).map(([area, word]) => [word, area]));
/** The page behind each word the server answers (public/...). */
const PAGE_FILE = new Map([
  ...PAGES.map((w) => [w, "index.html"]),
  ...LANDS.map((w) => [w, "index.html"]),
  ...[...PLACE_OF.keys()].map((w) => [w, "index.html"]),
  [REALM_HUB, "realm/index.html"],
  [REALM_SEA, "realm/sea3d/index.html"],
  [SUPPORT, "sendsupport/index.html"],
  [CUSTOM, "sendworlds/index.html"],
  [GOLF, "sendgolf/index.html"],
  [RACING, "sendracing/index.html"],
  [SKIING, "sendskiing/index.html"],
  [SURFING, "sendsurfing/index.html"],
  [CLIMBING, "sendclimbing/index.html"],
  [TOURNAMENTS, "sendtournaments/index.html"],
  ...Object.values(SPORT_PAGES).map((w) => [w, "sendsports/index.html"]),
]);
/** Every word that is a page, for tests and tools. */
export const WORDS = [...PAGE_FILE.keys()];

/** A place's address: /forge, /herodrop. */
export const placePath = (id) => `/${String(id).toLowerCase()}`;
/** The place id behind a word (herodrop → heroDrop), or null. */
export const placeOf = (word) => {
  const w = String(word).toLowerCase();
  return PLACE_OF.get(w) ?? (Object.hasOwn(MOVED, w) ? PLACE_OF.get(MOVED[w]) : null) ?? null;
};
/** What each land is called where it loads (its loading screen, its tab). */
const LAND_NAMES = { citadel: "The Sendlands", royale: "Send Royale", arenas: "Send Royale Arenas", skate: "Send Skate Park", ...Object.fromEntries(Object.entries(REALM_AREA_NAMES).map(([a, n]) => [REALM_AREAS[a], n])), [REALM_AREAS.arena]: "The Send Colosseum", [REALM_AREAS.stands]: "The Send Colosseum" };
/** A land's name: its own, or a World Kit world's from its address until its document names it (kit/land.js renames the
 *  loading screen): /pixelparkworld → "Pixelpark World". */
export const landName = (word) => LAND_NAMES[word] ?? (isKitWord(word) ? (word === "sandboxworld" ? "Your sandbox" : `${word[0].toUpperCase()}${word.slice(1, -5)} World`) : "a Sendy world");
/** The world the game's one page loads at a word, by name (a place's page opens over Sendy Universe); null: a page with none (the front page, the map, the guide, the World Kit's desks). */
export const worldName = (word) => (word === "world" || placeOf(word) ? "Sendy Universe" : word === "playground" ? "Playground" : LANDS.includes(word) || isKitWord(word) ? landName(word) : null);
/** A realm area's address (an unknown area is the fields, as the realm itself reads it). */
export const realmAreaPath = (area) => `/${REALM_AREAS[area] ?? REALM_AREAS.fields}`;
/** The realm area behind a path (/monsterlair → cave), or null. */
export const realmAreaOf = (pathname) => AREA_OF.get(String(pathname).replace(/^\//, "")) ?? null;

const clean = (s) => (s && typeof s === "object" ? s : {});
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ""));

/**
 * The page's route (what the client has always called it: "world", "map", "about", "about/paper",
 * "loc/<id>[/<tab>[/<Facet.fn>]]") → { path, state }, or null for a route with no page (loc/party: a sheet).
 */
export function pathOf(route) {
  const r = String(route ?? "").replace(/^[#/]+/, "");
  const [head, ...rest] = (hashRoute(r) ?? r).split("/");
  if (head === "home") return { path: "/", state: {} }; // sendy.gg/ itself: the sign-in and the launch pad (engine/home.js)
  if (head === "world" || head === "map" || head === "launch" || head === "playground" || head === KIT_HUB || head === ADMIN_PAGE || LANDS.includes(head) || isKitWord(head)) return { path: `/${head}`, state: {} };
  if (head === "about") return { path: rest[0] === "paper" ? "/whitepaper" : "/about", state: {} };
  if (head === "whitepaper") return { path: "/whitepaper", state: {} };
  if (head === "loc" && rest[0] && rest[0] !== "party") {
    const id = placeOf(rest[0]);
    if (!id) return null;
    return { path: placePath(id), state: tidy({ tab: TABS.includes(rest[1]) ? rest[1] : null, fn: rest[2] ? decodeURIComponent(rest[2]) : null }) };
  }
  return null;
}

/** A clean path (and its history.state) → the page's route, or null when the path isn't one of the game's pages. */
export function routeOf(pathname, state) {
  const word = String(pathname ?? "").replace(/^\//, "");
  if (word === "") return "home";
  if (word === "world" || word === "map" || word === "about" || word === "launch" || word === "playground" || word === KIT_HUB || word === ADMIN_PAGE || LANDS.includes(word) || isKitWord(word)) return word;
  if (word === "whitepaper") return "about/paper";
  const id = placeOf(word);
  if (!id || word !== word.toLowerCase()) return null;
  const s = clean(state);
  const tab = TABS.includes(s.tab) ? s.tab : null;
  const fn = tab && typeof s.fn === "string" && /^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(s.fn) ? s.fn : null;
  return `loc/${id}${tab ? `/${tab}` : ""}${fn ? `/${fn}` : ""}`;
}

/** The old screens' routes (before the places): where each one leads now. */
const LEGACY = { hub: "map", forge: "loc/forge", kingdom: "loc/hero", farms: "loc/amm", workshop: "loc/codex", chain: "loc/chronicle" };

/** An old address's hash (#world, #map, #about/paper, #loc/forge/codex/Facet.fn, #hub, #workshop/<id>, ...) → its route, or null. */
export function hashRoute(hash) {
  const raw = String(hash ?? "").replace(/^#/, "");
  if (!raw) return null;
  const [head, ...rest] = raw.split("/");
  if (Object.hasOwn(LEGACY, head)) return head === "workshop" && rest[0] ? `loc/${rest[0]}/codex` : LEGACY[head];
  if (head === "world" || head === "map" || head === "about") return raw;
  if (head === "loc" && rest[0]) return raw;
  return null;
}

/** The query words the page tidies out of the address into history.state (realm.js, nav.js). */
export const ROUTE_QUERY = ["area", "from", "plot", "create", "armory", "back"];

/**
 * What the server does with a GET for `pathname` (and its query `search`, "?..." or ""):
 * { page } (a file under public/ to answer with), { redirect } (a 301 to the clean address), or null (not a page:
 * the static files answer it as before).
 */
export function resolve(pathname, search = "") {
  const q = search && search !== "?" ? (search.startsWith("?") ? search : `?${search}`) : "";
  if (pathname === "/") return { page: "index.html" };
  if (pathname === "/index.html") return { redirect: `/${q}` };
  // the Kingdom Realm's old folders: /realm/, /realm/world3d/?area=..., /realm/sea3d/
  const realm = /^\/realm\/(?:(world3d|sea3d)\/?)?(?:index\.html)?$/.exec(pathname);
  if (realm) {
    const p = new URLSearchParams(q);
    const area = p.get("area");
    p.delete("area");
    const rest = p.toString() ? `?${p}` : "";
    if (realm[1] === "world3d") return { redirect: (area === "citadel" ? "/citadel" : realmAreaPath(area)) + rest }; // (the Sendlands moved to a land of its own)
    if (realm[1] === "sea3d") return { redirect: `/${REALM_SEA}${rest}` };
    return { redirect: `/${REALM_HUB}${rest}` };
  }
  const m = /^\/([A-Za-z]+)(\/?)$/.exec(pathname);
  if (!m) return null;
  const word = m[1].toLowerCase();
  if (Object.hasOwn(MOVED, word)) return { redirect: `/${MOVED[word]}${q}` };
  if (!PAGE_FILE.has(word) && !isKitWord(word)) return null;
  if (word !== m[1] || m[2]) return { redirect: `/${word}${q}` };
  return { page: PAGE_FILE.get(word) ?? "index.html" }; // (a world made with the kit: the game's page, kit/land.js)
}
