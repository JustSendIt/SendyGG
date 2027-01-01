// The Menu, one for each world (the owner, 2026-12-06: "make the menu view unique for the world that the user is in and
// let the main sendy universe world be a side tab on the menu when users are playing in other worlds than the Sendy
// Universe"): which world the Menu is in, its look (a title, an icon, an accent), which of the Menu's entries are that
// world's own and which go everywhere, and the way into Sendy Universe from its side tab (a move asked for here, done
// there). Pure: menu.js draws it, game/meta/test/menuworld.test.mjs checks it.

/** Sendy Universe's look; the others' come from the world (worlds.js) or the land (Menu.setLand). */
export const UNIVERSE = { id: "universe", name: "Sendy Universe", icon: "🌌", accent: "#c6f000" };
export const PLAYGROUND = { id: "playground", name: "Playground", icon: "🛝", accent: "#ffd23a" };

/** Sendy Universe's alone (the Grand Tour of its buildings: meta/tour.js): its own there, in the 🌌 tab anywhere else,
 *  the Playground too. */
export const UNIVERSE_OWN = ["tour"];
/** The entries that belong to the island worlds (Sendy Universe and the Playground share what's past the islands: the
 *  mountains, the sea, space, the stadiums, the Sky Circuit): theirs first there, in the 🌌 tab anywhere else. */
export const WORLD_OWN = ["finds", "ski", "circuit", "skyrace", "spire", "quad", "skateisland", "sea", "surf", "quirks", "presents", "fireworks", "sports"];
/** The Launch pad: always the Menu's first button, above everything else, in every world and on every page (the owner,
 *  2026-12-08: "make the launch pad always the first button people see in the menu button no matter what"). */
export const FIRST = "launch";
/** The entries that go everywhere, after the world's own (your Sendling, your Send ID, Settings, the Journal …). */
export const SHARED = ["sendling", "account", "season", "party", "social", "sendrh", "glitchdex", "journal", "settings", "asksendy", "about", "trophies", "pass", "ranking", "capture", "wallet", "calendar", "ready", "hideui"];
/** The games with pages of their own (the Menu's 🎮 Games tab, all under Send Sports in the launch pad's order with golf
 *  and each sport: launchplan.js LAUNCH_SPORTS; a party's code is typed at its top): one place for every game. */
export const GAMES = ["tournaments", "colosseum", "racing", "skiing", "surfing", "climbing", "royale", "skatepark"];
/** Found by the search, never a button: 🔊 Sound (Settings holds it too), Support (🙋 Help opens it), the Wardrobe
 *  (🧸 My Sendling's own section) and Join a party (🎮 Games has the code box itself). The check-in, What's ready and Hide stay chips: a phone's HUD hides their buttons. */
export const SEARCH_ONLY = ["sound", "support", "wardrobe", "joinparty"];
/** Whether entry `id` is to be had in Sendy Universe only, from world `w` (the 🌌 tab's way, and the search's). */
export const universeOnly = (id, w) => w.id !== UNIVERSE.id && (UNIVERSE_OWN.includes(id) || (w.id !== PLAYGROUND.id && WORLD_OWN.includes(id)));
/** Shown nowhere as an entry: Places is its own section, and the 🌌 tab is the way back to the Universe. */
export const HIDDEN = ["places", "warp"];

/**
 * The world the Menu is in: a land's ({ name, icon, accent }, Menu.setLand), else the island world by its layout
 * ("spiral": Sendy Universe) or, before it's up, by its address (/playground).
 */
export function worldOf({ land = null, layoutKind = null, path = "/" } = {}) {
  if (land) return { id: `land:${land.id ?? land.name}`, name: land.name, icon: land.icon ?? "🗺️", accent: land.accent ?? "#c6f000", land: true };
  if (layoutKind === "spiral") return UNIVERSE;
  if (layoutKind === "islands" || /^\/playground\b/.test(path)) return PLAYGROUND;
  return UNIVERSE;
}

/** What the Menu shows in world `w`: { own, shared, universeTab } as lists of entry ids (and places: whether this world's
 *  places are its own section). The Playground's story comes first there; Sendy Universe has no 🌌 tab. */
export function sectionsFor(w) {
  const island = w.id === UNIVERSE.id || w.id === PLAYGROUND.id;
  const own = island ? [...(w.id === PLAYGROUND.id ? ["journal"] : UNIVERSE_OWN), ...WORLD_OWN] : [];
  return {
    own,
    places: island,
    shared: SHARED.filter((id) => !own.includes(id)),
    games: GAMES,
    universeTab: w.id === UNIVERSE.id ? null : { places: true, entries: [...UNIVERSE_OWN, ...WORLD_OWN] },
  };
}

/** A move asked for in another world's 🌌 tab (or on the 2D map), to make once Sendy Universe is up: { place } |
 *  { region } | { moon } | { feature } | { to: [x, z, ry] } (a spot of it, facing ry), stamped. */
export const NEXT_KEY = "menu.next";
export const NEXT_MS = 5 * 60_000;
export function nextOf(raw, now) {
  let n = null;
  try {
    n = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!n || typeof n !== "object" || !(now - Number(n.at) < NEXT_MS && now >= Number(n.at))) return null;
  for (const k of ["place", "region", "feature"]) if (typeof n[k] === "string" && /^[a-z0-9_-]{1,40}$/i.test(n[k])) return { [k]: n[k] };
  if (Array.isArray(n.to) && n.to.length === 3 && n.to.every((v) => Number.isFinite(v) && Math.abs(v) < 2000)) return { to: n.to };
  return n.moon === true ? { moon: true } : null;
}
