// The worlds' own main quest loops (engine/questline.js), for the worlds that have no quest system of their own: the
// owner, 2026-12-06: "each world to have their own main quest loops that take priority for the world that the user is
// in". The chapters stay the Playground's; the Sendlands and the World Kit's worlds bring their own (realm/citadel,
// kit/install.js); these are:
//
//   Sendy Universe (/world, the Crystal Palace's spiral): The Ascension: from the Ascension Deck down the Grand Stair,
//     a balcony and a terrace on the way, into the buildings and their counters, round every district, and back up
//     the stair to the Deck. Judged here from the world (attachUniverse: where you stand, the walk-in rooms, the
//     districts you've walked into). Then its second chapter, The Grand Tour (meta/tour.js): every building, one
//     stop at a time, each judged by its real call; it pays a little XP a stop and a title at the end (the one loop
//     that does: the chapters' kind of reward, asked for by the owner).
//   The Kingdom Realm (its areas, one page each): Into the Realm: its five overworld areas, a foe, down the Monster
//     Lair to the Hollow, the Blacksmith and the Clubhouse.
//   The Send Colosseum (/colosseum, its stands): The Arena: the sand, the stands, a party, a bout.
//
// Progress is the save's (P.loops: questline.js createLoop), so it goes with a Send ID; nothing here pays XP or
// coins (a loop guides you round a world; the world's own things reward you as they always have).
//   loopForPage({ land, world })   the loop for the page that's loading (main.js), or null (the Playground: the chapters)
//   setWorldOpener(fn)             main.js: how a loop's Go reaches the 3D world from a page over it (a place's page)
//   attachUniverse(api)            world.js, Sendy Universe up: its loop judged from the world
import { clearLoop, createLoop, setLoop } from "../engine/questline.js";
import { REALM_AREAS } from "../routes.js";
import { bus } from "./bus.js";
import { setAscended, startTour, tour, tourComplete, tourWanted, wireTour } from "./tour.js";

let opener = null;
/** main.js: open the 3D world (from a page over it) and then do fn(world). */
export const setWorldOpener = (fn) => (opener = fn);
let live = null; // the world, once it's up and this loop is judged in it
const withWorld = (fn) => (live ? fn(live) : opener?.(fn));

// --- Sendy Universe: The Ascension ------------------------------------------------------------------------------
const D2R = Math.PI / 180;
const UNIVERSE_STEPS = [
  { id: "deck", title: "Stand on the Ascension Deck", text: "Where everyone arrives, 144 m up the Crystal Palace: the whole of Sendy Universe below" },
  { id: "balcony", title: "Look out from a balcony on the Grand Stair", text: "Through the Ascension Gate on the Deck's rim and down the stair: a round balcony between each flight" },
  { id: "terrace", title: "Step out onto one of the palace's terraces", text: "The Grand Stair lands on each tier's terrace on its way down" },
  { id: "foot", title: "Walk down the Grand Stair to the palace's foot", text: "Twice round the palace, all the way down to the ground" },
  { id: "room", title: "Walk into a building", text: "Every building's door opens as you come up to it: walk in" },
  { id: "counter", title: "Open a place at its counter", text: "At the back of every room, its counter: press E there" },
  { id: "districts", title: "Visit every district", text: "Eight districts round the palace, each its own island, bridged: walk into each", count: 8 },
  { id: "ascend", title: "Climb the Grand Stair back to the Deck", text: "From the palace's foot, all the way up: through the gate onto the Deck" },
];
const universe = createLoop({
  id: "universe",
  world: "Sendy Universe",
  title: "The Ascension",
  steps: UNIVERSE_STEPS,
  finale: { title: "Ascended: Sendy Universe is yours", text: "Daily quests, the Season Pass and every building await" },
  go: (s) => withWorld((w) => universeGo(w, s)),
  // the last step: on to the second chapter, The Grand Tour (meta/tour.js)
  onStep: (s, L) => {
    if (!L.objective().done) return;
    startTour();
    import("../ui.js").then((m) => m.toast("🚩 Next: The Grand Tour! Every building, one stop at a time. Press Go ▶", { kind: "gold", ms: 5200 })).catch(() => {});
  },
});
setAscended(() => universe.objective().done);
/** Sendy Universe's loop now: The Ascension, then The Grand Tour (or the tour first, when it was started from its map). */
const universeNow = () => (tourWanted() && !(tourComplete() && !universe.objective().done) ? tour : universe);
/** Where a step's Go takes you in the world (a beacon, and where it has one a warp). */
function universeGo(w, s) {
  const L = w.layout, P = L.palace, S = P?.stair;
  if (!P || !S) return;
  const home = () => w.warp({ launchpad: true });
  const front = () => w.warp({ region: P.id });
  const pt = (b, r, y, name, warp) => w.goToPoint({ x: P.x + Math.sin(b * D2R) * r, z: P.z - Math.cos(b * D2R) * r, y, name, warp });
  const leg = (pred) => S.legs.find(pred);
  switch (s.id) {
    case "deck":
      return home();
    case "balcony": {
      const l = [...S.legs].reverse().find((q) => q.balcony);
      return pt(l.bm, l.R0 + S.hw + 2, l.y0, "a balcony on the Grand Stair", home);
    }
    case "terrace": {
      const l = leg((q) => q.terrace === 2);
      return pt(l.bm, l.R0 - S.hw - 2, l.y0, "the palace's third terrace", home);
    }
    case "foot":
    case "ascend": {
      const f = S.pts[0];
      return w.goToPoint({ x: f.x, z: f.z, y: 0, name: "the Grand Stair's foot", warp: front });
    }
    case "room":
    case "counter": {
      const id = nearestRoom(w);
      return id ? w.goTo(id) : null;
    }
    case "districts": {
      const seen = universe.keys("districts"), D = L.districts.find((d) => d.id !== P.id && !seen.includes(d.id));
      return D ? w.goToPoint({ x: D.gateway.x, z: D.gateway.z, y: 0, name: D.name, warp: () => w.warp({ region: D.id }) }) : null;
    }
  }
}
/** The nearest place with a room to walk into (rooms-in.js). */
function nearestRoom(w) {
  const p = w.player.pos;
  let best = null, bd = Infinity;
  for (const r of w.rooms?.list ?? []) {
    if (r.house) continue; // (a ski lodge, up on a mountain: not one of the Universe's places)
    const d = Math.hypot(r.doorAt.x - p.x, r.doorAt.z - p.z);
    if (d < bd) (bd = d), (best = r.pl.p.id);
  }
  return best;
}
/** world.js: Sendy Universe is up; its loop judged from here on (twice a second, and on the world's own events). */
export function attachUniverse(w) {
  live = w;
  wireTour();
  setLoop(universeNow());
  const L = w.layout, P = L.palace, S = P?.stair;
  if (!P || !S) return { judge() {}, loop: universe };
  const near = (a, b, r) => Math.hypot(a.x - b.x, a.z - b.z) < r;
  const top = S.legs.at(-1);
  const judge = () => {
    const p = w.player.pos, grounded = w.player.state?.grounded !== false;
    if (!grounded) return;
    const r = Math.hypot(p.x - P.x, p.z - P.z), b = ((((Math.atan2(p.x - P.x, -(p.z - P.z)) / D2R) % 360) + 360) % 360);
    const inArc = (l) => ((((b - l.b0) % 360) + 360) % 360) <= l.sweep + 0.5;
    if (Math.abs(p.y - P.deck.y) < 0.6 && r < P.deck.r) universe.mark("deck");
    for (const l of S.legs) {
      if (l.balcony && Math.abs(p.y - l.y0) < 0.6) {
        const cx = P.x + Math.sin(l.bm * D2R) * (l.R0 + S.hw + 3), cz = P.z - Math.cos(l.bm * D2R) * (l.R0 + S.hw + 3);
        if (Math.hypot(p.x - cx, p.z - cz) < 4.2) universe.mark("balcony");
      }
    }
    P.tiers.slice(0, -1).forEach(([rt0, top0], i) => {
      const edge = rt0 * 0.94;
      if (Math.abs(p.y - top0) < 0.6 && r < edge && r > (P.tiers[i + 1]?.[0] ?? 0)) universe.mark("terrace");
    });
    if (p.y < 1.5 && near(p, S.pts[0], 7)) universe.mark("foot");
    // back up to the Deck by the stair: on its last landing, once you've been down at its foot
    if (Math.abs(p.y - top.y0) < 0.6 && Math.abs(r - top.R0) < S.hw + 0.5 && inArc(top) && universe.done("foot")) universe.mark("ascend");
    // in a building: inside a room that's drawn
    for (const rm of w.rooms?.list ?? []) {
      if (!rm.room) continue;
      const pl = rm.pl.p, c = Math.cos(pl.ry), sn = Math.sin(pl.ry), lx = (p.x - pl.x) * c - (p.z - pl.z) * sn, lz = (p.x - pl.x) * sn + (p.z - pl.z) * c;
      if (lx > rm.fx0 && lx < rm.fx1 && lz > rm.fz0 && lz < rm.fz1) universe.mark("room");
    }
  };
  setInterval(judge, 500)?.unref?.(); // (unref: never keeps a test's Node alive)
  bus.on("roomOpen", () => universe.mark("counter"));
  bus.on("enterRegion", ({ region }) => {
    if (L.districts.some((d) => d.id === region && d.id !== P.id)) universe.mark("districts", region);
  });
  if (w.region && L.districts.some((d) => d.id === w.region && d.id !== P.id)) universe.mark("districts", w.region);
  return { judge, loop: universe };
}

// --- the Kingdom Realm: Into the Realm ----------------------------------------------------------------------------
const AREA = (k) => REALM_AREAS[k];
const realm = createLoop({
  id: "realm",
  world: "The Kingdom Realm",
  title: "Into the Realm",
  steps: [
    { id: "overworld", title: "Walk the realm's five areas", text: "Kingdom City, the Fields, the Woods, the Docks and the Avenues: walk from one into the next", count: 5 },
    { id: "foe", title: "Defeat a foe out in the wild", text: "Past the city's walls the realm's creatures roam: take one on" },
    { id: "lair", title: "Go down into the Monster Lair", text: "Its mouth is out in the realm: go in" },
    { id: "hollow", title: "Reach the Hollow, at the bottom of the lair", text: "Down through the Crystal Tunnels" },
    { id: "smith", title: "Visit the Blacksmith", text: "In Kingdom City: arms, armor and repairs" },
    { id: "club", title: "Drop into the Clubhouse", text: "Where the realm's players meet" },
  ],
  finale: { title: "The realm is yours to roam", text: "Its foes, its shops and the Colosseum's sand await" },
  go: (s) => {
    const to = { overworld: nextArea(), foe: AREA("fields"), lair: AREA("cave"), hollow: AREA("cave_b2"), smith: AREA("workshop"), club: AREA("clubhouse") }[s.id];
    if (to && location.pathname !== `/${to}`) location.assign(`/${to}`);
  },
});
const OVERWORLD = ["city", "fields", "woods", "docks", "avenues"];
function nextArea() {
  const seen = realm.keys("overworld");
  return AREA(OVERWORLD.find((k) => !seen.includes(k)) ?? "city");
}
function judgeRealm(word) {
  const k = Object.keys(REALM_AREAS).find((a) => REALM_AREAS[a] === word);
  if (OVERWORLD.includes(k)) realm.mark("overworld", k);
  if (k === "cave" || k === "cave_b1" || k === "cave_b2") realm.mark("lair");
  if (k === "cave_b2") realm.mark("hollow");
  if (k === "workshop") realm.mark("smith");
  if (k === "clubhouse") realm.mark("club");
  bus.on("realmKill", () => realm.mark("foe"));
}

// --- the Send Colosseum: The Arena --------------------------------------------------------------------------------
const colosseum = createLoop({
  id: "colosseum",
  world: "The Send Colosseum",
  title: "The Arena",
  steps: [
    { id: "sand", title: "Step onto the Colosseum's sand", text: "The arena floor, under the crowd" },
    { id: "stands", title: "Climb to the stands", text: "The steps up from the sand: watch from the crowd" },
    { id: "party", title: "Join a party", text: "Start one or join one by its code at the board: fighters on the sand, watchers in the stands" },
    { id: "bout", title: "See a bout through to the end", text: "Fight one, or watch one from the stands" },
  ],
  finale: { title: "A veteran of the arena", text: "Every party you join is another bout" },
  go: (s) => {
    const to = s.id === "stands" ? AREA("stands") : AREA("arena");
    if (location.pathname !== `/${to}`) location.assign(`/${to}`);
  },
});
function judgeColosseum(word) {
  if (word === AREA("arena")) colosseum.mark("sand");
  if (word === AREA("stands")) colosseum.mark("stands");
  bus.on("colosseumParty", ({ role }) => {
    colosseum.mark("party");
    if (role === "watcher") colosseum.mark("stands");
  });
  bus.on("colosseumBout", () => colosseum.mark("bout"));
}

// a World Kit world's own quest (kit/install.js sets the world api's worldQuest and sends "worldQuest" on the bus each
// time it changes: { world, title, n, of, step, text, done, go() }, null once you've left it): its row on the HUD, its Go
// the kit's own (to the step's room door); the kit's quest card stays as it is
let kitQuest = null;
const kit = {
  id: "kit",
  get world() {
    return kitQuest?.world ?? "World Kit";
  },
  get title() {
    return kitQuest?.title ?? "";
  },
  objective: () => kitQuest && { n: kitQuest.n ?? 0, total: kitQuest.of ?? 0, step: { title: kitQuest.step ?? "", text: kitQuest.text ?? "" }, done: Boolean(kitQuest.done) },
  go: () => kitQuest?.go?.(),
};
export function kitWorldQuest(q) {
  kitQuest = q ?? null;
  if (kitQuest) setLoop(kit);
  else clearLoop("kit");
}
bus.on("worldQuest", kitWorldQuest);

/**
 * The loop for the page that's loading: Sendy Universe's over it and any page that isn't another world's (a place's
 * page, the map), the realm's or the Colosseum's in theirs; null in the Playground (the chapters) and in the Sendlands
 * and a World Kit world (each registers its own). land: the land's word, or null; world: worlds.js id.
 */
export function loopForPage({ land = null, world = null } = {}) {
  if (land === AREA("arena") || land === AREA("stands")) {
    setLoop(colosseum);
    judgeColosseum(land);
    return colosseum;
  }
  if (land && Object.values(REALM_AREAS).includes(land)) {
    setLoop(realm);
    judgeRealm(land);
    return realm;
  }
  if (land) return null; // (the Sendlands, a World Kit world: their own)
  if (world === "playground") return null; // (the chapters)
  wireTour();
  const l = universeNow();
  setLoop(l);
  return l;
}
export const LOOPS = { universe, tour, realm, colosseum };
