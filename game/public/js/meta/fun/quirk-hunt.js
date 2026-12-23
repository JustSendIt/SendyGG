// The Quirk Hunt (UNIVERSE.md §4 "Quirks"): one of each kind of quirk on the main islands, each at its own fixed spot,
// and a scavenger hunt to find them all. The spots are the same on every screen and on the server, which judges a find
// by where the world socket last saw you (game/meta/quirks.mjs createQuirkHunt), as it does a star of space or a map
// find. quirk-place.js stands each quirk on its spot (and says if anything has since come to stand in its way:
// quirk-hunt.test.mjs keeps them clear); quirk-panel.js is the hunt's card.
//
// Each spot was picked by quirk-place.js's own rules (clear of the buildings and their door-side toys, the paths, the
// shore, the NPCs' strolls, the save crystals' spots, the launch pads, the present hunt's spots and the map finds),
// then checked on screen against the trees, bushes, rocks and lamps. Move one and run the test.
//
// A first find pays game XP toward your level (state.js gainXP), never Send Power: HUNT_XP each, HUNT_ALL_XP more for
// the last one. Guests keep theirs in the browser; a Send ID's are the server's record. (To pay something else, change
// what the server's find answers and what quirks.js does with it: nothing else needs to know.)

export const HUNT_XP = 25;
export const HUNT_ALL_XP = 150;
/** Metres from a quirk's spot (or the zipline's cable) the server must last have seen you. */
export const HUNT_REACH = 16;
/** More room for the ones that move: the cat dashes between nap spots, the beach ball is kicked about. */
export const HUNT_ROAM = { cat: 22, ball: 60 };

/**
 * The quirks, in the order the card lists them: each kind once, on its island, facing `ry`; the zipline's other tower
 * is `b`. Quackers (duck) has no spot of his own: he hops between DUCK_HOPS. The hint is all the card shows until found.
 */
export const HUNT = [
  { kind: "hodl", region: "town", x: -37.2, z: 13.6, ry: 1.571, hint: "A big red button for diamond hands, round the corner from Squad HQ and the Calls Exchange." },
  { kind: "rock", region: "town", x: 40.1, z: 9.7, ry: -1.571, hint: "Someone by the Forum has sat still since the world began. Ask them for a joke." },
  { kind: "gong", region: "forge", x: -39.5, z: -147.7, ry: 4.957, hint: "BWONNNG: something by the Cutting Lab rings out every time a cut goes well." },
  { kind: "cannon", region: "forge", x: 40, z: -147.6, ry: -1.816, hint: "Off a corner of the Ledger Bank, something aims wherever you face. Mostly it means well." },
  { kind: "dnp", region: "forge", x: -3.2, z: -198.6, ry: 0.153, hint: "In the Diamond Forge's shadow, a small sign begs you not to do the one thing it's there for." },
  { kind: "disco", region: "kingdom", x: -163.8, z: -62.4, ry: 0.143, hint: "Something was summoned beside the Summoning Circle: a floor that lights up and sings under your feet." },
  { kind: "well", region: "kingdom", x: -103.4, z: -27.8, ry: 0.122, hint: "Before you ride out through the Realm Gate, toss a wish down the old stones beside it." },
  { kind: "portal", region: "kingdom", x: -114.9, z: -6.5, ry: -1.121, hint: "Adventurers set off through one gate; the swirl beside it takes you somewhere sillier." },
  { kind: "cloud", region: "kingdom", x: -89.8, z: -4, ry: -2.058, hint: "Between the Realm Gate and the Blacksmith, someone small and gray is in a mood." },
  { kind: "mole", region: "valley", x: 158.1, z: 67.2, ry: 3.126, hint: "Outside the Premium Club, where the members' lawn is full of tiny heads that pop up to be bonked." },
  { kind: "shroom", region: "valley", x: 225.7, z: 69.4, ry: -2.552, hint: "Under the Lighthouse's beam, a mushroom with a spring in its step." },
  { kind: "cat", region: "valley", x: 201, z: -71.3, ry: 0.943, hint: "Between the Revenue Well and the Valley Bank, a warm patch of grass and a very sleepy someone. Walk, don't run." },
  { kind: "zip", region: "frontier", x: -120.8, z: 159, ry: 0.776, b: { x: -85.5, z: 167.4 }, hint: "Past the Harvest Silo, from the Revenue Stream to the Compounding Shrine: two neon towers and a cable to ride." },
  { kind: "ball", region: "frontier", x: 135.2, z: 138, ry: -1.008, hint: "Out by the Route Finder, something big, round and kickable has lost its way." },
  { kind: "selfie", region: "frontier", x: -88.3, z: 109.2, ry: 0.043, hint: "Strike a pose where the airdrops come down: the footprints by the tower show you where." },
  { kind: "hats", region: "sendlings", x: 177.3, z: -143.7, ry: -2.671, hint: "Between the Day Care and the Toy Workshop, a machine that dresses you up." },
  { kind: "duck", region: null, hint: "He won't stay put: every few minutes Quackers rocket-hops to another island. Follow the honks." },
];
/** Quackers' hiding spots, one on each island: he sits at one at a time (quirk-place.js duckSpotFor). */
export const DUCK_HOPS = [
  { region: "town", x: 14.8, z: -47.6, ry: 3.108 },
  { region: "forge", x: 43, z: -189.3, ry: -0.78 },
  { region: "kingdom", x: -204.9, z: -35.6, ry: 1.49 },
  { region: "valley", x: 209.6, z: 68.7, ry: -3.101 },
  { region: "frontier", x: -55.7, z: 162.2, ry: -2.171 },
  { region: "sendlings", x: 107, z: -181.8, ry: 0 },
];
export const HUNT_KINDS = HUNT.map((h) => h.kind);
export const huntOf = (kind) => HUNT.find((h) => h.kind === kind) ?? null;

// Sendy Universe has the same hunt, each quirk at its twin there (tools/universe-twins.mjs `hunt` and `duck`, in
// public/meta/universe-twins.json): the server sets them (meta/index.mjs) and judges a find at either world's spot;
// the client plans the twins in Sendy Universe (quirks.js).
let TWINS = null;
/** Sendy Universe's twins of the spots ({ hunt, duck } from universe-twins.json), or null. */
export const setHuntTwins = (t) => (TWINS = t?.hunt ? { hunt: t.hunt, duck: t.duck ?? [] } : null);
/** planQuirks' `hunt` for a world: in Sendy Universe (layout-spiral.js) the twins, else the islands' own spots. */
export function huntPlan(layout, t = TWINS) {
  if (layout?.kind !== "spiral" || !t?.hunt) return { spots: HUNT, duck: DUCK_HOPS };
  return { spots: HUNT.map((h) => (t.hunt[h.kind] ? { ...h, ...t.hunt[h.kind] } : h)), duck: t.duck?.length ? t.duck : DUCK_HOPS };
}

// this file's own copy on purpose: a shared one loads slower (js/helpers.js says why)
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
/** How far (x, z) is from a kind's quirk: its spot, the zipline's cable, Quackers' nearest hop (Infinity: no such kind). */
export function huntDistance(kind, x, z) {
  if (kind === "duck") return Math.min(...[...DUCK_HOPS, ...(TWINS?.duck ?? [])].map((d) => Math.hypot(d.x - x, d.z - z)));
  const h = huntOf(kind);
  if (!h) return Infinity;
  const d = (q) => (q.b ? segDist(x, z, q.x, q.z, q.b.x, q.b.z) : Math.hypot(q.x - x, q.z - z));
  const tw = TWINS?.hunt?.[kind];
  return Math.min(d(h), tw ? d(tw) : Infinity); // (either world's)
}
/** Is (x, z) near enough a kind's quirk to have found it? */
export const huntNear = (kind, x, z) => huntDistance(kind, x, z) <= HUNT_REACH + (HUNT_ROAM[kind] ?? 0);
