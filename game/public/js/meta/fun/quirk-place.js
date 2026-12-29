// Where the quirks stand (UNIVERSE.md §4 "Quirks"): chosen once per world from
// a seed, so every player sees the same toy in the same spot. Each region has a
// plan (how many of each kind); a spot is a random point on that region's
// island, well inside its edge, off the roads, clear of the landmarks (their
// largest possible footprint), their doorways, the Launchpad, the warp rings, the
// bridge landings and whatever the caller lists to avoid (Send Blocks, shards,
// every spot a save crystal might take, the launch pads, NPC posts, the scenery),
// and a few metres from every other quirk. A quirk faces the nearest road, so it
// presents itself to the path. Ziplines are pairs of towers 22–52 m apart with a
// clear line between them; Quackers the duck has spots of his own.
//
// It reads only things that are the same for every player: the layout (pure
// maths from layout3d.json) and the lists it is given, never the colliders (a
// landmark's model arriving early on one screen must not move a quirk). Each
// kind of quirk on each island draws from its own seeded stream, so one quirk
// that can't fit moves no other kind. Change SEED (or a plan) and every quirk
// moves, for everyone at once.
import { hash01, rng } from "../layout.js";
import { linesWithin, roadNear } from "../road-surface.js";
import { FRONTAGE } from "./front-words.js";

export const SEED = "quirks-v1";

/**
 * How many of each kind a random spot is found for on each island. None on the main islands now: there each kind stands
 * once, at its own spot (the Quirk Hunt's, quirk-hunt.js, passed to planQuirks as `hunt`). Tests plan made-up islands.
 */
export const PLAN = {};
/** Quackers' hiding spots per island. */
export const DUCK_SPOTS = 3;
/** The zipline's cable: its towers' tops and how far it sags in the middle (metres). */
export const ZIP_TOP = 6.6, ZIP_SAG = 1.4;

/** The ground each kind needs (metres of radius); the door-side toys' (front-words.js) after the scattered ones'. */
export const SIZE = { bell: 0.9, bench: 1.15, kiosk: 1.0, board: 1.1, busker: 1.2, pup: 0.8, arcade: 1.0, striker: 1.1, shroom: 1.9, hodl: 1.5, hats: 1.2, rock: 1.3, disco: 2.8, mole: 2.1, cannon: 1.5, well: 1.7, zip: 1.0, ball: 2.6, gong: 2.0, selfie: 1.8, cat: 1.1, dnp: 1.0, portal: 1.7, cloud: 1.6, duck: 1.0 };
// ground in front that must be clear too (local offsets: +z its front)
const EXTRA = { selfie: [{ dx: 0, dz: 3.6, r: 1.0 }], gong: [{ dx: 0, dz: 2.2, r: 1.0 }] };
// kinds that like to stand beside a road (within this many metres of one, for most of the tries)
const ROADSIDE = { hodl: 16, hats: 12, rock: 22, cannon: 18, selfie: 18, dnp: 14, portal: 20, gong: 18, mole: 18, well: 22, disco: 22 };
// metres kept clear round a landmark's largest footprint: less for the flat ones you walk over
const PLACE_PAD = { disco: 0.5, ball: 0.5, mole: 0.6, rock: 0.8, shroom: 0.8, selfie: 0.8, gong: 0.8 };
const GAP = 4.5; // metres between the edges of two quirks
export const FLAT = new Set(["disco", "mole", "ball"]); // you walk over (or kick) these: they may come nearer the roads
// the order kinds are placed in: the big and fussy first, so they find room
const ORDER = ["disco", "zip", "ball", "mole", "gong", "well", "selfie", "shroom", "hodl", "hats", "portal", "cannon", "dnp", "cloud", "cat", "rock"];
/**
 * The second pass's looser rules (planQuirks): a quirk the first pass couldn't fit tries again with no roadside wish,
 * `gap` m (not GAP) to the other quirks, `road` m nearer the roads, the island's edge `edge` m (not 2) plus its size
 * away, and `tries` random spots.
 */
export const FILL = { gap: 2.2, road: 0.6, edge: 1.4, tries: 6000 };
/**
 * A third go, for the floors you walk over (FLAT) that still didn't fit: FILL's rules, but one may cover a spot a save
 * crystal only might take (`spot` in the avoid list; a crystal that does stand there stands on the floor).
 */
export const FILL_FLAT = { ...FILL, spots: false };

// this file's own copy on purpose: a shared one loads slower (js/helpers.js says why)
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
const seeded = (key, salt) => rng(Math.floor(hash01(`${SEED}:${key}`, salt) * 4294967295));

/** A coarse grid of round things to keep clear of: add({x, z, r}), hits(x, z, r), seg(…) for tall ones. */
function grid(cell = 8) {
  const m = new Map();
  const tall = [];
  const key = (i, j) => (i + 32768) * 65536 + j + 32768; // (a number: a text a cell made these searches several times slower)
  return {
    add(o) {
      if (o.tall) tall.push(o);
      const i0 = Math.floor((o.x - o.r) / cell), i1 = Math.floor((o.x + o.r) / cell);
      const j0 = Math.floor((o.z - o.r) / cell), j1 = Math.floor((o.z + o.r) / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = key(i, j), c = m.get(k);
        c ? c.push(o) : m.set(k, [o]);
      }
    },
    /**
     * The first thing within r of (x, z), or null. Soft things (bushes) never count: they are cleared from under a
     * quirk; nor, when `spots` is false, the spots something only might take (`spot`: a save crystal's).
     */
    hits(x, z, r, spots = true, skip = null, soft = false) {
      const i0 = Math.floor((x - r) / cell), i1 = Math.floor((x + r) / cell);
      const j0 = Math.floor((z - r) / cell), j1 = Math.floor((z + r) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const c = m.get(key(i, j));
          if (!c) continue;
          for (let n = 0; n < c.length; n++) {
            const o = c[n];
            if ((soft || !o.soft) && (spots || !o.spot) && (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2 && !skip?.(o)) return o; // (`skip` last: it looks at every place)
          }
        }
      return null;
    },
    /**
     * A tall thing in the way of a zipline's line a→b, or null: its footprint within `r` of the line, or (scenery with
     * its shape, `slabs`) any of its slabs within a rider's width at the rider's height (crownInWay).
     */
    seg(ax, az, bx, bz, r) {
      return tall.find((o) => segDist(o.x, o.z, ax, az, bx, bz) < o.r + r || (o.slabs && crownInWay(o, ax, az, bx, bz))) ?? null;
    },
  };
}

/** A landmark's largest footprint: its model is scaled to at most fit*2 + 2.4 across (world.js swapIn). */
const HALF = (p) => p.fit + 1.2;
/** How far (x, z) is from a landmark's largest footprint box (0 inside). */
function boxDist(p, x, z) {
  const c = Math.cos(p.ry), s = Math.sin(p.ry), dx = x - p.x, dz = z - p.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c, h = HALF(p);
  return Math.hypot(Math.max(0, Math.abs(lx) - h), Math.max(0, Math.abs(lz) - h));
}
/**
 * What a door-side toy may stand on that a scattered quirk may not: the wide ring kept round an NPC's home door
 * (quirks.js `npcDoor`; the NPCs' own posts and the ground they stroll still count), and a save crystal's candidate
 * spot that no crystal ever takes, within its landmark's fit + 3.5 m (things.js crystalSpots).
 */
const frontSkip = (places) => (o) => o.cat === "npcDoor" || (o.cat === "crystal" && places.some((p) => Math.hypot(p.x - o.x, p.z - o.z) < p.fit + 3.5));
/** Metres a door-side toy keeps from a doorway (the door's own prompt stands there). */
export const FRONT_DOOR = 3.6;
/**
 * Where a building's door-side toys may stand, tried in order: [x, z] in its half-widths (+z its front) plus [x, z]
 * metres. Either side of the path in front first, then beside the front corners, then the sides, then further out, and
 * last (a building hemmed in by a bridge, arrivals and paths) behind it.
 */
export const FRONT_SPOTS = [
  [-0.55, 1, 0, 1.6], [0.55, 1, 0, 1.6], [-1, 0.5, -1.6, 0], [1, 0.5, 1.6, 0],
  [-0.9, 1, 0, 3.2], [0.9, 1, 0, 3.2], [-1, 0, -1.6, 0], [1, 0, 1.6, 0],
  [-1, 1, -1.2, 1.2], [1, 1, 1.2, 1.2], [-0.3, 1, 0, 4.6], [0.3, 1, 0, 4.6], [-1, -0.5, -1.6, 0], [1, -0.5, 1.6, 0],
  [-0.5, -1, 0, -1.6], [0.5, -1, 0, -1.6], [0, -1, 0, -1.6],
];
/** Just outside a landmark's front face, where its door and its NPC are (the layout's own door direction). */
export const doorway = (p, out = 1.4) => ({ x: p.x + Math.sin(p.ry) * (HALF(p) + out), z: p.z + Math.cos(p.ry) * (HALF(p) + out) });

// --- the NPCs' posts (social/npcs.js postFor, worked out here from the layout alone) ------------------------------------
/** How far an NPC strolls from its post (npcs.js: WANDER 3.2 m past a 0.8 m start), and its body's half-width. */
export const NPC_WANDER = 4.0, NPC_BODY = 0.7;
const NPC_OFFS = [0.85, -0.85, 1.15, -1.15, 0.55, -0.55, 1.5, -1.5, 1.9, -1.9, 2.4, -2.4, Math.PI];
/**
 * Where each land NPC's post is: the same search npcs.js makes (round its home place, beside the door, clear of
 * doorsteps, roads, the Launchpad, arrivals, bridge landings and the posts before it), from the layout alone. `doors`:
 * whether a doorstep counts; `fronts` (a Map of place id → { x, z }) where each doorstep is, if not the layout's own.
 * npcs.js reads the doorstep off the model on screen (the stand-in's, or the real one's once it has loaded), which
 * isn't the same on every screen, so planFor keeps the quirks clear of every answer. Sea NPCs (home.sea) swim off the
 * shore (sealife.js) and are left out. Returns [{ id, x, z }].
 */
export function npcPosts(layout, npcs, { doors = true, fronts: given = null } = {}) {
  const places = [...layout.places.values()];
  const front = (p) => given?.get(p.id) ?? { x: p.x + Math.sin(p.ry) * (p.fit + 2.6), z: p.z + Math.cos(p.ry) * (p.fit + 2.6) };
  const fronts = places.map(front);
  const onRoad = linesWithin(Object.values(layout.roads).flat());
  const lp = layout.launchpad;
  const posts = [];
  const blocked = (x, z, r) => {
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.fit + 2.6 + r) ** 2) return true;
      if (doors && (fronts[i].x - x) ** 2 + (fronts[i].z - z) ** 2 < (3.6 + r) ** 2) return true;
    }
    if (onRoad(x, z, 2.6 + r)) return true;
    if ((lp.x - x) ** 2 + (lp.z - z) ** 2 < (lp.r + 3 + r) ** 2) return true;
    for (const a of Object.values(layout.arrivals)) {
      if ((a.x - x) ** 2 + (a.z - z) ** 2 < (3.2 + r) ** 2) return true;
      if (a.ring && (a.ring.x - x) ** 2 + (a.ring.z - z) ** 2 < (3.2 + r) ** 2) return true;
    }
    for (const b of layout.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if ((ex - x) ** 2 + (ez - z) ** 2 < (7 + r) ** 2) return true;
    for (const o of posts) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (3.2 * 2 + 1.5) ** 2) return true;
    return false;
  };
  for (const n of npcs ?? []) {
    if (!n?.home || n.home.sea) continue;
    const { near } = n.home;
    const pl = near === "launchpad" ? null : layout.places.get(near);
    const region = layout.kind === "spiral" ? pl?.region ?? lp.region : n.home.region; // (Sendy Universe: its home's district, not its island)
    let cx, cz, face, rad;
    if (!pl) {
      cx = lp.x;
      cz = lp.z;
      face = lp.spawn?.ry ?? Math.PI;
      rad = lp.r + 4.5;
    } else {
      cx = pl.x;
      cz = pl.z;
      face = pl.ry;
      rad = pl.fit + 4.2;
    }
    let post = null;
    for (const extra of [0, 1.5, 3, 4.5, 6.5]) {
      for (const off of NPC_OFFS) {
        const a = face + off;
        const x = cx + Math.sin(a) * (rad + extra), z = cz + Math.cos(a) * (rad + extra);
        if (layout.islandAt(x, z) !== region || blocked(x, z, 1.4)) continue;
        post = { id: n.id, x, z };
        break;
      }
      if (post) break;
    }
    if (!post) {
      // nothing clear: by the door's side, a step back (npcs.js does the same)
      const f = pl ? front(pl) : { x: cx, z: cz };
      post = { id: n.id, x: f.x + Math.cos(face) * 3.5, z: f.z - Math.sin(face) * 3.5 };
    }
    posts.push(post);
  }
  return posts;
}

// --- tall scenery under a zipline: its shape, slab by slab ---------------------------------------------------------
/**
 * The tall props as [y0, y1, r] slabs (local metres, before the prop's own scale), so a zipline's rider is kept clear of
 * their real shape. The trees (public/js/meta/trees.js) by species, measured from their own geometry, both levels of
 * detail, in 1 m bands: the widest reach from the trunk + 0.35 m for the sway, the flutter and a tree's own lean (a test,
 * game/meta/test/trees.test.mjs, holds these to the models); `tree` is the widest of the broadleaf species, for a tree
 * of no known species. The factory's props, with room to spare (measured 2026-11-03: the palm's fronds 2.41 m at
 * 4–5.5 m; the crystals 1.0 m to 4.0 m up; the cactus 0.88 m to 3 m). A zipline's rider hangs ZIP_HANG under the cable;
 * its line keeps a rider's width (ZIP_RIDER) clear of every slab at the rider's height.
 */
export const CROWNS = {
  oak: [[0, 1, 0.8], [1, 2, 2.45], [2, 3, 3.8], [3, 4, 4.25], [4, 5, 3.95], [5, 6, 3.85], [6, 7, 2.45]],
  birch: [[0, 1, 0.65], [1, 2, 1.95], [2, 3, 2.85], [3, 4, 2.9], [4, 5, 2.95], [5, 6, 2.25], [6, 7, 2.3], [7, 8, 1.95], [8, 8.7, 0.9]],
  pine: [[0, 1, 4.05], [1, 2, 3.55], [2, 3, 3], [3, 4, 2.7], [4, 5, 1.95], [5, 6, 1.75], [6, 7, 1.3], [7, 7.8, 0.85]],
  apple: [[0, 1, 0.75], [1, 2, 3.75], [2, 3, 4], [3, 4, 3.95], [4, 5, 3.45], [5, 6, 2.3]],
  maple: [[0, 1, 0.8], [1, 2, 0.6], [2, 3, 3.8], [3, 4, 5], [4, 5, 4.95], [5, 6, 4.7], [6, 7, 3.8], [7, 7.8, 3.2]],
  cherry: [[0, 1, 0.7], [1, 2, 4.4], [2, 3, 4.25], [3, 4, 4.1], [4, 5, 4.3], [5, 5.8, 2.8]],
  tree: [[0, 1, 0.8], [1, 2, 4.4], [2, 3, 4.25], [3, 4, 5], [4, 5, 4.95], [5, 6, 4.7], [6, 7, 3.8], [7, 8, 3.2], [8, 8.7, 0.9]],
  palm: [[0, 4.2, 0.6], [4.2, 6.0, 3.0]],
  crystal: [[0, 4.3, 1.5]],
  cactus: [[0, 3.4, 1.2]],
  lamp: [[0, 5.0, 0.6]],
};
export const ZIP_HANG = 2.15, ZIP_RIDER = 0.6;
/** Is tall thing c ({ x, z, slabs: [[y0, y1, r]] }, world metres) in a zipline rider's way along the cable a→b? */
export function crownInWay(c, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const u = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / (dx * dx + dz * dz || 1)));
  const d = Math.hypot(c.x - (ax + dx * u), c.z - (az + dz * u));
  // the rider's body and the trolley over it, where the cable passes nearest (the sag is gentle there)
  const yc = ZIP_TOP - Math.sin(Math.PI * u) * ZIP_SAG;
  const lo = yc - ZIP_HANG - 0.2, hi = yc + 0.4;
  for (const [y0, y1, r] of c.slabs) if (y1 >= lo && y0 <= hi && d < r + ZIP_RIDER) return true;
  return false;
}

/** Every spot a save crystal may take (fun/things.js: 4.6 m off a road, at 35, 50 or 65% along it). */
export function crystalCandidates(layout) {
  const out = [];
  for (const r of layout.regionIds)
    for (const [ax, az, bx, bz] of layout.roads[r] ?? []) {
      const len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len;
      for (const t of [0.5, 0.35, 0.65]) for (const side of [1, -1]) out.push({ x: ax + (bx - ax) * t - uz * side * 4.6, z: az + (bz - az) * t + ux * side * 4.6, r: 1.4 });
    }
  return out;
}

/**
 * Plans every quirk. `layout` is the world's (meta.layout); `avoid` is [{ x, z, r, tall?, soft?, slabs? }] (tall: in
 * the way of a zipline's rider too, slabs: its shape (CROWNS, in world metres) for that; soft: a bush, which a quirk may
 * stand over, cleared from under it). Returns { quirks: [{ id, kind, region, n, x, z, ry, b?, naps?, snug? }], duckSpots }.
 * why (optional) counts the reasons spots were turned down (also per `<region>.<kind>.<reason>`).
 *
 * `hunt` (quirk-hunt.js: { spots: HUNT, duck: DUCK_HOPS }) stands those quirks on their own fixed spots, after the
 * door-side toys and before any random ones, and Quackers' hops are its `duck`. Each is checked by the second pass's
 * rules, a bush counting too (so nothing is mown for it): what's in a hunt spot's way is listed in `huntClash`
 * ([{ id, why }]: empty, or a spot needs moving; it still stands there, where the server looks for it).
 *
 * Two passes: every kind on every island by the full rules, then (FILL) a second go for each quirk that didn't fit, by
 * looser rules on its own stream (no roadside wish, a smaller gap to the other quirks and the roads, nearer the island's
 * edge, more tries), so the quirks the first pass placed never move. A quirk placed by the second pass says `snug: true`.
 */
export function planQuirks(layout, avoid = [], why = null, hunt = null) {
  const block = grid();
  for (const a of avoid) block.add(a);
  const placeList = [...layout.places.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const taken = [];
  const out = [];
  let at = "", loose = null; // the region.kind being placed (for `why`), and the second pass's rules (null: the first's)
  let lastNo = ""; // (the last reason a spot was turned down: a hunt spot's clash)
  const no = (k) => ((lastNo = k), why && ((why[k] = (why[k] ?? 0) + 1), (why[`${at}.${k}`] = (why[`${at}.${k}`] ?? 0) + 1)), false);

  const toRoad = roadNear(Object.values(layout.roads).flat()); // (every district's: the next one's road runs along this one's edge)
  function clear(r, x, z, rad, pad = 1.2, flat = false, soft = false) {
    if (layout.islandAt(x, z) !== r) return no("island");
    if (layout.field(r, x, z) > -((loose ? FILL.edge : 2) + rad * 0.8)) return no("edge");
    const hit = block.hits(x, z, rad, !(loose?.spots === false && flat), null, soft);
    if (hit) return no(`avoid${hit.cat ? `:${hit.cat}` : ""}`);
    const gap = loose ? FILL.gap : GAP;
    for (const t of taken) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (t.rad + rad + gap) ** 2) return no("taken");
    const roadGap = (flat ? 2.8 + rad * 0.7 : 3.4 + rad) - (loose ? FILL.road : 0);
    if (toRoad(x, z) < roadGap) return no("road");
    for (const p of placeList) {
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > (HALF(p) * 1.5 + pad + rad + 8) ** 2) continue;
      if (boxDist(p, x, z) < pad + rad) return no("place");
      const d = doorway(p, 2.6);
      if ((d.x - x) ** 2 + (d.z - z) ** 2 < (4.5 + rad) ** 2) return no("door");
    }
    const lp = layout.launchpad;
    if ((lp.x - x) ** 2 + (lp.z - z) ** 2 < (lp.r + 6 + rad) ** 2) return no("launchpad");
    for (const a of Object.values(layout.arrivals)) {
      if ((a.x - x) ** 2 + (a.z - z) ** 2 < (6 + rad) ** 2) return no("arrival");
      if (a.ring && (a.ring.x - x) ** 2 + (a.ring.z - z) ** 2 < (6 + rad) ** 2) return no("arrival");
    }
    for (const b of layout.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if ((ex - x) ** 2 + (ez - z) ** 2 < (9 + rad) ** 2) return no("bridge");
    return true;
  }
  const nearRoad = (r, x, z) => {
    let best = Infinity, fx = 0, fz = 0;
    for (const [ax, az, bx, bz] of layout.roads[r] ?? []) {
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < best) (best = d), (fx = px), (fz = pz);
    }
    return { d: best, x: fx, z: fz };
  };
  // a free spot for a kind (its extra ground clear too), facing the road, or away from it if that fits better
  function spot(r, kind, rnd, tries = 1600) {
    const g = layout.islands[r];
    const rad = SIZE[kind] ?? 1.5;
    const want = loose ? Infinity : ROADSIDE[kind] ?? Infinity;
    for (let k = 0; k < tries; k++) {
      const x = g.x0 + rnd() * g.w * g.res, z = g.z0 + rnd() * g.h * g.res;
      if (!clear(r, x, z, rad, PLACE_PAD[kind] ?? 1.2, FLAT.has(kind))) continue;
      const road = nearRoad(r, x, z);
      if (road.d > want && k < tries * 0.7) continue; // late tries take anywhere
      const ry0 = Number.isFinite(road.d) ? Math.atan2(road.x - x, road.z - z) : rnd() * Math.PI * 2;
      for (const ry of EXTRA[kind]?.length ? [ry0, ry0 + Math.PI] : [ry0]) {
        const c = Math.cos(ry), s = Math.sin(ry);
        if ((EXTRA[kind] ?? []).every((e) => clear(r, x + e.dx * c + e.dz * s, z - e.dx * s + e.dz * c, e.r, 0.8))) return { x, z, ry, rad };
      }
    }
    return null;
  }
  // a zipline: two towers 28-52 m apart, the line clear of landmarks, other quirks and anything tall under it
  function zipPair(r, rnd) {
    for (let tryA = 0; tryA < 14; tryA++) {
      const a = spot(r, "zip", rnd, 1600);
      if (!a) return null;
      for (let k = 0; k < 160; k++) {
        const ang = rnd() * Math.PI * 2, len = 22 + rnd() * 30;
        const bx = a.x + Math.sin(ang) * len, bz = a.z + Math.cos(ang) * len;
        if (!clear(r, bx, bz, SIZE.zip)) continue;
        let ok = !block.seg(a.x, a.z, bx, bz, 1);
        for (const t of taken) if (ok && segDist(t.x, t.z, a.x, a.z, bx, bz) < t.rad + 1.5) ok = false;
        // every 2 m along it: over this island, and outside every landmark (they stand taller than the rider)
        const n = Math.ceil(len / 2);
        for (let i = 1; ok && i < n; i++) {
          const x = a.x + ((bx - a.x) * i) / n, z = a.z + ((bz - a.z) * i) / n;
          if (layout.islandAt(x, z) !== r) ok = false;
          for (const p of placeList) if (ok && boxDist(p, x, z) < 1.2) ok = false;
        }
        if (ok) return { a, b: { x: bx, z: bz, rad: SIZE.zip, ry: Math.atan2(a.x - bx, a.z - bz) } };
      }
    }
    return null;
  }

  const missing = [];
  function place(r, kind, i, rnd) {
    const id = `${kind}.${r}.${i}`;
    if (kind === "zip") {
      const pr = zipPair(r, rnd);
      if (!pr) return false;
      taken.push({ x: pr.a.x, z: pr.a.z, rad: pr.a.rad }, { x: pr.b.x, z: pr.b.z, rad: pr.b.rad });
      out.push({ id, kind, region: r, n: i, x: pr.a.x, z: pr.a.z, ry: pr.a.ry, b: { x: pr.b.x, z: pr.b.z }, ...(loose ? { snug: true } : {}) });
      return true;
    }
    const s = spot(r, kind, rnd, loose ? FILL.tries : 1600);
    if (!s) return false;
    taken.push({ x: s.x, z: s.z, rad: s.rad });
    out.push({ id, kind, region: r, n: i, x: s.x, z: s.z, ry: s.ry, ...(loose ? { snug: true } : {}) });
    return true;
  }
  // the toys at each building's door (FRONTAGE), first: fixed spots round the doorway, in order, the first that's
  // clear (nearer the paths, the door and the building than a scattered quirk may stand, never on them)
  const skipFront = frontSkip(placeList);
  const kerb = layout.palace ? 2.4 : 1.5; // (Sendy Universe: off the road altogether; the Playground's paths, off its middle)
  function frontOk(r, x, z, rad, own = null) {
    if (layout.islandAt(x, z) !== r) return no("front:island");
    if (layout.field(r, x, z) > -(1.2 + rad * 0.6)) return no("front:edge");
    const hit = block.hits(x, z, rad, true, skipFront);
    if (hit) return no(`front:avoid${hit.cat ? `:${hit.cat}` : hit.spot ? ":spot" : ""}`);
    for (const t of taken) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (t.rad + rad + 1.6) ** 2) return no("front:taken");
    if (toRoad(x, z) < kerb + rad) return no("front:road");
    for (const p of placeList) {
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > (HALF(p) * 1.5 + rad + 12) ** 2) continue;
      if (p !== own && boxDist(p, x, z) < 0.35 + rad) return no("front:place");
      const d = doorway(p, 1.4);
      if ((d.x - x) ** 2 + (d.z - z) ** 2 < (FRONT_DOOR + rad) ** 2) return no("front:door");
    }
    const lp = layout.launchpad;
    if ((lp.x - x) ** 2 + (lp.z - z) ** 2 < (lp.r + 4 + rad) ** 2) return no("front:launchpad");
    for (const a of Object.values(layout.arrivals)) if ((a.x - x) ** 2 + (a.z - z) ** 2 < (5 + rad) ** 2 || (a.ring && (a.ring.x - x) ** 2 + (a.ring.z - z) ** 2 < (5 + rad) ** 2)) return no("front:arrival");
    for (const b of layout.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if ((ex - x) ** 2 + (ez - z) ** 2 < (8 + rad) ** 2) return no("front:bridge");
    return true;
  }
  const front = [];
  const frontN = {};
  for (const p of placeList) {
    const want = FRONTAGE[p.id];
    if (!want || !layout.islands[p.region]) continue;
    const h = HALF(p), c = Math.cos(p.ry), s = Math.sin(p.ry);
    const to = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });
    const ahead = doorway(p, 5); // they turn to whoever walks up to the door
    const spots = FRONT_SPOTS.map(([fx, fz, ax, az]) => to(fx * h + ax, fz * h + az));
    at = `front.${p.id}`;
    for (const [kind, words] of want) {
      const rad = SIZE[kind] ?? 1;
      let got = null;
      // an open landmark (a plaza) may name a spot inside its own footprint, in its half-widths: that toy faces its middle
      const inside = words?.inside ? to(words.inside[0] * h, words.inside[1] * h) : null;
      for (const sp of inside ? [inside] : spots) {
        if (!frontOk(p.region, sp.x, sp.z, rad, inside ? p : null)) continue;
        const ry = inside ? Math.atan2(p.x - sp.x, p.z - sp.z) : Math.atan2(ahead.x - sp.x, ahead.z - sp.z);
        const fx = sp.x + Math.sin(ry) * 1.1, fz = sp.z + Math.cos(ry) * 1.1; // where you stand to use it
        if (!inside && placeList.some((o) => boxDist(o, fx, fz) < 0.2)) continue;
        got = { x: sp.x, z: sp.z, ry };
        break;
      }
      if (!got) {
        missing.push([p.region, `front:${p.id}:${kind}`, 0]);
        continue;
      }
      const n = (frontN[`${p.region}.${kind}`] = (frontN[`${p.region}.${kind}`] ?? -1) + 1);
      taken.push({ x: got.x, z: got.z, rad });
      front.push({ id: `${kind}.${p.region}.${n}`, kind, region: p.region, n, ...got, place: p.id, words, front: true });
    }
  }
  const frontMissing = missing.splice(0);
  // the Quirk Hunt's: each on its own spot, checked by the second pass's rules (and clear of the bushes too)
  const huntClash = [];
  if (hunt) {
    loose = FILL;
    for (const h of hunt.spots) {
      if (!h.region) continue; // (Quackers: his hops are below)
      const id = `${h.kind}.${h.region}.0`, rad = SIZE[h.kind] ?? 1.5;
      at = `hunt.${h.kind}`;
      const c = Math.cos(h.ry), s = Math.sin(h.ry);
      const parts = [{ x: h.x, z: h.z, rad }, ...(h.b ? [{ x: h.b.x, z: h.b.z, rad: SIZE.zip }] : []), ...(EXTRA[h.kind] ?? []).map((e) => ({ x: h.x + e.dx * c + e.dz * s, z: h.z - e.dx * s + e.dz * c, rad: e.r, extra: true }))];
      for (const pt of parts) if (!clear(h.region, pt.x, pt.z, pt.rad, pt.extra ? 0.8 : PLACE_PAD[h.kind] ?? 1.2, FLAT.has(h.kind), true)) huntClash.push({ id, why: lastNo });
      if (h.b) {
        const line = (o) => segDist(o.x, o.z, h.x, h.z, h.b.x, h.b.z);
        if (block.seg(h.x, h.z, h.b.x, h.b.z, 1)) huntClash.push({ id, why: "zip:line" });
        if (taken.some((t) => line(t) < t.rad + 1.5)) huntClash.push({ id, why: "zip:taken" });
        for (let i = 1; i < 20; i++) {
          const x = h.x + ((h.b.x - h.x) * i) / 20, z = h.z + ((h.b.z - h.z) * i) / 20;
          if (layout.islandAt(x, z) !== h.region || placeList.some((p) => boxDist(p, x, z) < 1.2)) huntClash.push({ id, why: "zip:over" });
        }
      }
      taken.push(...parts.filter((pt) => !pt.extra));
      out.push({ id, kind: h.kind, region: h.region, n: 0, x: h.x, z: h.z, ry: h.ry, ...(h.b ? { b: { x: h.b.x, z: h.b.z } } : {}), hunt: true });
    }
    loose = null;
  }
  for (const r of layout.regionIds) {
    const plan = PLAN[r];
    if (!plan || !layout.islands[r]) continue;
    for (const kind of ORDER) {
      const n = plan[kind] ?? 0;
      const rnd = seeded(`${r}:${kind}`, 7); // its own stream: a quirk that can't fit moves no other kind
      at = `${r}.${kind}`;
      for (let i = 0; i < n; i++) if (!place(r, kind, i, rnd)) missing.push([r, kind, i]);
    }
  }
  // the second pass: each quirk the first couldn't fit, by the looser rules (the first pass's quirks stay put), then a
  // third for a floor that still doesn't
  loose = FILL;
  const still = [];
  for (const [r, kind, i] of missing) {
    at = `${r}.${kind}`;
    if (!place(r, kind, i, seeded(`${r}:${kind}:${i}`, 23)) && FLAT.has(kind)) still.push([r, kind, i]);
  }
  loose = FILL_FLAT;
  for (const [r, kind, i] of still) {
    at = `${r}.${kind}`;
    place(r, kind, i, seeded(`${r}:${kind}:${i}:flat`, 29));
  }
  loose = null;
  const ORDER_IN = Object.fromEntries(layout.regionIds.map((r, i) => [r, i]));
  out.sort((a, b) => ORDER_IN[a.region] - ORDER_IN[b.region] || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.n - b.n);
  out.push(...front);
  // the cat's other nap spots (she dashes between them)
  for (const q of out) {
    if (q.kind !== "cat") continue;
    const rnd = seeded(q.id, 11);
    q.naps = [{ x: q.x, z: q.z }];
    // a nap spot only needs a cat's worth of quiet ground: on the island, off the roads, out of landmarks and things
    const napOk = (x, z) =>
      layout.islandAt(x, z) === q.region && layout.field(q.region, x, z) < -1.5 && !block.hits(x, z, 0.6) &&
      toRoad(x, z) > 3.2 &&
      placeList.every((p) => boxDist(p, x, z) > 0.8) && taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.rad + 1.5);
    for (let k = 0; k < 400 && q.naps.length < 3; k++) {
      const ang = rnd() * Math.PI * 2, d = 6 + rnd() * 12;
      const x = q.x + Math.sin(ang) * d, z = q.z + Math.cos(ang) * d;
      if (q.naps.some((n) => Math.hypot(n.x - x, n.z - z) < 5)) continue;
      if (napOk(x, z)) q.naps.push({ x, z });
    }
  }
  // Quackers' hiding spots: the hunt's hops (checked like its quirks), or random ones on each planned island
  const duckSpots = [];
  for (const d of hunt?.duck ?? []) {
    loose = FILL;
    at = "hunt.duck";
    if (!clear(d.region, d.x, d.z, SIZE.duck, 1.2, false, true)) huntClash.push({ id: `duck.${d.region}`, why: lastNo });
    loose = null;
    taken.push({ x: d.x, z: d.z, rad: SIZE.duck });
    duckSpots.push({ region: d.region, x: d.x, z: d.z, ry: d.ry });
  }
  for (const r of layout.regionIds) {
    if (!PLAN[r] || !layout.islands[r]) continue;
    const rnd = seeded(`duck:${r}`, 13);
    for (let i = 0; i < DUCK_SPOTS; i++) {
      const s = spot(r, "duck", rnd, 1600);
      if (!s) continue;
      taken.push({ x: s.x, z: s.z, rad: s.rad });
      duckSpots.push({ region: r, x: s.x, z: s.z, ry: s.ry });
    }
  }
  return { quirks: out, duckSpots, frontMissing: frontMissing.map(([, what]) => what.slice(6)), huntClash };
}

/** The ground the quirks stand on (for the Glitchling grass to keep clear of). */
export function groundOf(plan) {
  const lw = (q, dx, dz) => ({ x: q.x + dx * Math.cos(q.ry) + dz * Math.sin(q.ry), z: q.z - dx * Math.sin(q.ry) + dz * Math.cos(q.ry) });
  const out = [];
  for (const q of plan.quirks) {
    out.push({ x: q.x, z: q.z, r: (SIZE[q.kind] ?? 1.5) + 1 });
    if (q.b) out.push({ x: q.b.x, z: q.b.z, r: 2 });
    for (const e of EXTRA[q.kind] ?? []) out.push({ ...lw(q, e.dx, e.dz), r: e.r + 1 });
    for (const n of q.naps ?? []) out.push({ x: n.x, z: n.z, r: 2 });
  }
  for (const d of plan.duckSpots) out.push({ x: d.x, z: d.z, r: 2 });
  return out;
}

/** Which of Quackers' spots he sits at in a given 3-minute slot of world time (the same for everyone). */
export const DUCK_SLOT_MS = 180_000;
export const duckSpotFor = (slot, n) => (n ? Math.floor(hash01(`${SEED}:duckslot:${slot}`, 17) * n) % n : 0);

/** A short, stable fingerprint of a plan (tests: two worlds agree). */
export function planPrint(plan) {
  const s = plan.quirks.map((q) => `${q.id}@${q.x.toFixed(1)},${q.z.toFixed(1)}`).join("|") + "#" + plan.duckSpots.map((d) => `${d.x.toFixed(1)},${d.z.toFixed(1)}`).join("|");
  return Math.floor(hash01(s, 3) * 1e9).toString(36);
}
