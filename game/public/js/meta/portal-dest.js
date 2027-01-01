// Where a portal takes you, told before you go (the owner, 2026-12-06: "show a preview and description of where someone
// is going to end up before the go through a portal and have them confirm that they want to go through the portal then
// take them to that location. Make sure users know clearly where they are going to end up."). Pure: no DOM, no three.js,
// so the tests read every portal's destination as players will see it (portal-card.js shows it).
//
// A destination is { key, name, world, about, arrive, img, snap? }: the place's name, which world it's in, a line or two
// of what's there and what you can do, where exactly you'll stand ("You'll arrive at …"), and its picture: one taken
// from that very spot (tools/portal-previews.mjs draws them into public/img/portals/), or, for a world that keeps your
// spot (Sendy Universe, the Playground, a land), the view you had when you left it (`snap`, the back record below).
//
//   ringTarget(ring)                       a world.js ring → { home } | { region } | { word }
//   destOf(target, { world, layout, back, places, kit })   → the destination, or null
//   backKey(word)                          localStorage key of a world's back record { where, snap, at }
//   createPortalGuard({ reachIn, reachOut })   when a portal's card opens, and when it may open again (Stay)
import { DISTRICTS, WORLDS } from "./worlds.js";

/** A pre-rendered arrival picture's address. */
export const preview = (key) => `/img/portals/${key}.webp`;

/**
 * The game's pages a portal opens, as you arrive in each. `back`: the world keeps your spot (its world's word, or its
 * land's id: world.js keys its back record so), so you come back where you left it (the record says where, with the
 * view you had); the picture and `arrive` are where you land the first time. A showcase world's `about` is its maker's
 * own (public/meta/kit/<slug>.json; the doc's, once fetched, replaces it).
 */
export const PAGE_DEST = {
  world: { name: "Sendy Universe", world: "Sendy Universe", about: "The Crystal Palace and its eight districts: walk into any building, and take a star gate on the Ascension Deck to anywhere.", arrive: "the Ascension Deck, on top of the Crystal Palace", img: "universe-deck", back: "world" },
  playground: { name: "The Playground", world: "Playground", about: "The six original islands round Send Town: the Story's chapters, every building as it first was, and warp rings to every island.", arrive: "Town Center, in Send Town", img: "playground-launchpad", back: "playground" },
  citadel: { name: "The Sendlands", world: "The Sendlands", about: "A land of quests and monsters: waystones to travel by, foes to fight, and the Citadel at its heart.", arrive: "the Sendlands' arrival square", img: "page-citadel", back: "sendlands" },
  kingdomcity: { name: "Kingdom City", world: "The Kingdom Realm", about: "The Kingdom Realm's walled city: its shops, its townsfolk and the roads out to every area of the realm.", arrive: "Kingdom City's fountain plaza", img: "page-kingdomcity", back: "realm-world" },
  colosseum: { name: "The Send Colosseum", world: "The Send Colosseum", about: "Arena fights on the sand: free-for-alls and team rounds with friends by party code, or watch from the stands.", arrive: "the Colosseum's gate, the tunnel onto the sand ahead of you", img: "page-colosseum", back: null },
  golf: { name: "Send Golf", world: "Send Golf", about: "A course of its own: play a round, or start a party and play with friends by code.", arrive: "the Send Golf clubhouse, where you pick your caddy and your bag and tee off", img: "page-golf", back: null },
  // Send Sports' pages: each a portal on its stadium's field on the Flower of Life (sports/arenas-draw.js)
  ...Object.fromEntries(
    [
      ["soccer", "Send Soccer", "Football the world's way, offside and fouls called."],
      ["football", "Send Football", "American football: snap it, run it or throw it."],
      ["baseball", "Send Slugger", "Baseball, nine a side in a full-size ballpark: pitch on a power meter, time your swing, run the bases."],
      ["basketball", "Send Hoops", "Basketball: dribble, pass and shoot."],
      ["hockey", "Send Hockey", "Ice hockey: skate, pass and shoot, icing and offside called."],
      ["tennis", "Send Tennis", "Tennis: serve, rally and win the points."],
      ["volleyball", "Send Volley", "Volleyball: bump, set and spike over the net."],
      ["bowling", "Send Bowling", "Ten-pin bowling: line up, roll on the meter and go for strikes."],
    ].map(([word, name, about]) => [word, { name, world: "Send Sports", about: `${about} Play the NPCs, or start a party and play your Frens by code.`, arrive: `${name}'s lobby: play the NPCs, join a Fren's party or start one`, img: `page-${word}`, back: null }]),
  ),
  worlds: { name: "Worlds", world: "the World Kit", about: "Every world players have made with the World Kit: visit one, remix it, or make your own.", arrive: "the Worlds page: your sandbox, your worlds and the showcase worlds", img: "page-worlds", back: null },
  robinhoodworld: { name: "Robinhood World", world: "World Kit world · unofficial fan world", about: "An unofficial, educational fan world: a concentric medieval castle on a lake, a room for everything Robinhood does round one courtyard, each explaining it and linking to its real page on robinhood.com.", arrive: "the world's start pad, in its castle courtyard by the fountain", img: "page-robinhoodworld", back: null, kit: "robinhood" },
  arbitrumworld: { name: "Arbitrum World", world: "World Kit world · unofficial fan world", about: "An unofficial, educational fan world: a medieval keep-and-bailey castle on a highland, a room for each part of Arbitrum in its lower bailey and upper ward, each explaining it and linking to its real page.", arrive: "the world's start pad, in its castle courtyard", img: "page-arbitrumworld", back: null, kit: "arbitrum" },
};

/** The localStorage key of a world's back record (world.js writes it as you leave: a portal, the page closing): where
 *  you'll come back to in it, and what you saw then. Keyed by the world's word ("world", "playground") or a land's id. */
export const backKey = (word) => `meta.back.${word}`;

/** A world.js ring (islands.js, stargate.js, land portals) → what it opens. */
export function ringTarget(ring) {
  if (ring.href) return { word: String(ring.href).replace(/^\//, "").split(/[?#/]/)[0] };
  if (ring.to === "launchpad") return { home: true };
  return { region: ring.to };
}

const worldOf = (id) => WORLDS[id] ?? null;
const listOf = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");

/**
 * Where a portal takes you.
 * @param target  ringTarget()'s, or { word } for a kit portal
 * @param ctx     world: "universe" | "playground" | a land's word | null; layout: this world's (a warp within it);
 *                back: (word) => its back record or null; places: LOCATIONS; kit: (slug) => its world doc, if loaded
 */
export function destOf(target, { world = null, layout = null, back = () => null, places = {}, kit = () => null, closed = () => false } = {}) {
  const W = worldOf(world);
  // home: the Ascension Deck in Sendy Universe, the Launchpad in the Playground
  if (target.home) {
    if (world === "universe") return { key: "universe-deck", ...pick(PAGE_DEST.world), name: "The Ascension Deck", about: "The top of the Crystal Palace, 144 m up: star gates to every district and world, the Sky Gondolas, and the Grand Stair down." };
    return { key: "playground-launchpad", ...pick(PAGE_DEST.playground), name: "Town Center", about: "The middle of Send Town: warp rings to every island, and the Sky Port up to the mountains." };
  }
  // a district (an island) of this world: its arrival, at its gateway (its warp ring)
  if (target.region) {
    const r = target.region, a = layout?.arrivals?.[r];
    if (!a || !W) return null;
    const name = layout.regions?.[r]?.name ?? DISTRICTS.find((d) => d.id === r)?.name ?? r;
    const mine = [...(layout.places?.values?.() ?? [])].filter((p) => p.region === r);
    const near = [...mine].sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z)).map((p) => places[p.id]?.name).filter(Boolean);
    const about = mine.length ? `${mine.length} building${mine.length === 1 ? "" : "s"} to walk into, among them ${listOf(near.slice(0, 3))}.` : "Open ground to explore.";
    const arrive = world === "universe" ? `the gateway of ${name}, looking into it` : `${name}'s warp ring`;
    return { key: `${world}-${r}`, name, world: W.name, about, arrive, img: preview(`${world}-${r}`) };
  }
  // a page of its own
  const word = target.word;
  const P = PAGE_DEST[word];
  const doc = P?.kit ? kit(P.kit) : /world$/.test(word ?? "") ? kit(word.slice(0, -5)) : null;
  if (P) {
    // a land not open to this player (`closed`: the Sendlands and the Kingdom Realm for anyone but @send on the public
    // game, the owner 2026-12-15, world.js): "Coming soon", and the card's Go does nothing (portal-card.js)
    if (closed(word)) return { key: `page-${word}`, ...pick(P), soon: true, about: "Coming soon: this land isn't open yet.", lead: "Not open yet:", arrive: P.name ?? P.world };
    const d = { key: `page-${word}`, word, ...pick(P), ...(doc?.about ? { about: doc.about } : {}) };
    // a world that keeps your spot: back where you left it, and the view you had
    const b = P.back ? back(P.back) : null;
    if (b?.where) return { ...d, lead: "You'll be back where you left it,", arrive: b.where, ...(b.snap ? { snap: b.snap } : {}) };
    return d;
  }
  // a world made with the World Kit: its maker's own words, its start
  if (/^[a-z]{3,20}world$/.test(word ?? "")) {
    return { key: `kit-${word}`, word, name: doc?.name ?? word, world: "World Kit world", about: doc?.about || "A world a player made with the World Kit.", arrive: "the world's start", img: null };
  }
  // one of the game's places (its page over Sendy Universe)
  const pl = places[word];
  if (pl) return { key: `place-${word}`, name: pl.name, world: "Sendy Universe", about: pl.blurb ?? "", arrive: `inside ${pl.name}`, img: null };
  return word ? { key: `page-${word}`, name: word, world: "Sendy Universe", about: "", arrive: `/${word}`, img: null } : null;
}
function pick(P) {
  return { name: P.name, world: P.world, about: P.about ?? "", arrive: P.arrive, img: preview(P.img) };
}

/**
 * When a portal's card opens, and when it may open again: walking into a portal's middle (within `reachIn` m, and its
 * height) opens its card once; after that (you said Stay, or walked off, or just arrived by it) it sleeps until you're
 * `reachOut` m away from it, so standing in it never opens it again: only leaving it and stepping back in does.
 *   const g = createPortalGuard(); g.arrive(rings, pos); each frame: const ring = g.frame(rings, pos, cardOpen)
 *   g.stay(ring)  (Stay: it sleeps where you are)
 */
export function createPortalGuard({ reachIn = Math.sqrt(1.1), reachOut = 3, dy = 1.6 } = {}) {
  let asleep = new Set();
  const flat = (r, p) => Math.hypot(p.x - r.x, p.z - r.z);
  const near = (r, p, d) => flat(r, p) < d && Math.abs(p.y - (r.y ?? 0)) < dy;
  return {
    reachIn,
    reachOut,
    /** You've just arrived at pos: a portal you're standing in (or by) sleeps until you've walked away from it. */
    arrive(rings, pos) {
      asleep = new Set(rings.filter((r) => near(r, pos, reachOut)));
    },
    /** The portal whose card should open now (you've walked into it), or null. */
    frame(rings, pos, open = false) {
      for (const r of asleep) if (!near(r, pos, reachOut)) asleep.delete(r);
      if (open) return null;
      const r = rings.find((q) => !asleep.has(q) && near(q, pos, reachIn));
      if (r) asleep.add(r);
      return r ?? null;
    },
    /** Stay (or walked off): this portal sleeps until you've left it. */
    stay(ring) {
      if (ring) asleep.add(ring);
    },
    asleep: (ring) => asleep.has(ring),
    /** The portals asleep now (their labels: tools and tests). */
    get sleeping() {
      return [...asleep].map((r) => r.label ?? r.id ?? `${Math.round(r.x)},${Math.round(r.z)}`);
    },
  };
}
