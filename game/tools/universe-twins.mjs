// Sendy Universe's twins of the Playground's spots (meta/worlds.js: two worlds, one set of presents, finds, pads):
// every spot that stands on the Playground's islands gets a spot in Sendy Universe at the same building, the same way
// round from its door (the nearest place's front, turned with it), nudged off any building and onto the ground.
// Writes public/meta/universe-twins.json: { presents: { day: [x, y, z] }, finds: { id: [x, y, z] },
// pads: { id: [x, y, z] }, launch: { district: { name, region, p } } (Sendy Universe's own launch pads: launchPadsOf),
// sunken: { chest: [x, y, z] }, plaza: { c, r }, hunt: { kind: { region, x, z, ry, b? } }, duck: [{ region, x, z, ry }] }
// (the Quirk Hunt's quirks and Quackers' hops: fun/quirk-hunt.js; theirs kept clear of the streets, bridges, portals,
// the Launchpad and each other too). The server takes either world's spot; the client shows its own.
//   node game/tools/universe-twins.mjs [--check]   (--check: fails when the file is out of date)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLayout, segDist } from "../public/js/meta/layout.js";
import { buildSpiral } from "../public/js/meta/layout-spiral.js";
import { MAP } from "../public/js/engine/art/layout.js";
import { DUCK_HOPS, HUNT } from "../public/js/meta/fun/quirk-hunt.js";
import * as QP from "../public/js/meta/fun/quirk-place.js";
import { DISTRICTS, islandOf } from "../public/js/meta/worlds.js";
import { deepMap } from "../public/js/meta/sea/deep.js";
import { WRECK_BY_ID, chestsOf } from "../public/js/meta/sea/wreckspec.js";
import { GONDOLAS, mountainsOf, skyPortOf } from "../public/js/meta/ski/resort.js";
import { bridgesOf, groundOf } from "../public/js/meta/sports/bridges.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => JSON.parse(readFileSync(path.join(GAME, rel), "utf8"));
const OUT = path.join(GAME, "public/meta/universe-twins.json");

/** LOCATIONS as layouts read them ({ name, region, pos }), from engine/locations.js's source (it needs a browser). */
export function locationsOf(src = readFileSync(path.join(GAME, "public/js/engine/locations.js"), "utf8")) {
  const out = {};
  for (const m of src.matchAll(/^ {2}([A-Za-z]+): \{ name: "([^"]+)", region: "([a-z]+)"(.*)$/gm)) {
    const pos = /pos: \[(-?[\d.]+), (-?[\d.]+)\]/.exec(m[4]);
    out[m[1]] = { name: m[2], region: m[3], pos: pos ? [Number(pos[1]), Number(pos[2])] : null };
  }
  const regions = {};
  for (const m of src.matchAll(/^ {2}([a-z]+): \{ name: "([^"]+)", music: "([a-z]+)", color: "(#[0-9a-f]+)" \}/gm)) regions[m[1]] = { name: m[2], music: m[3], color: m[4] };
  return { LOCATIONS: out, REGIONS: regions };
}

/**
 * How far (x, z) stands from a place's solid body as world.js swapIn builds it from its landmark: the manifest's
 * footprint across, from its back face to 0.25 m short of the door, at the scale k it's drawn at (its fit's box when it
 * has no landmark). 0 inside.
 */
let MAN = null;
export function bodyGap(p, x, z) {
  MAN ??= read("public/models/meta/manifest.json").landmarks;
  const e = MAN[p.id], c = Math.cos(p.ry), s = Math.sin(p.ry), dx = x - p.x, dz = z - p.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  if (!e?.footprint) return Math.hypot(Math.max(0, Math.abs(lx) - p.fit), Math.max(0, Math.abs(lz) - p.fit));
  const [fw, fd] = e.footprint, k = Math.min(p.grow ?? 1, (p.fit * 2 + 2.4) / Math.max(fw, fd, 1));
  const z1 = ((e.door?.[1] ?? 4) - 0.25) * k;
  return Math.hypot(Math.max(0, Math.abs(lx) - (fw / 2) * k), Math.max(0, (-fd / 2) * k - lz, lz - z1));
}

export function twins() {
  const { LOCATIONS, REGIONS } = locationsOf();
  const play = buildLayout(read("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS);
  const uni = buildSpiral(read("public/meta/universe3d.json"), LOCATIONS);
  const r2 = (v) => Math.round(v * 100) / 100;
  const inBuilding = (x, z, pad = 1.2) => [...uni.places.values()].some((p) => Math.hypot(p.x - x, p.z - z) < p.fit + pad);
  const onGround = (x, z) => uni.islandAt(x, z) !== null && uni.field(uni.islandAt(x, z), x, z) < -1.5;
  /** The Universe's twin of a Playground spot, or null when the spot isn't on the Playground's islands. ok(x, z): more to keep clear of. */
  const twin = (x, y, z, ok = () => true, pad = 1.2) => {
    if (!play.islandAt(x, z)) return null;
    let best = null, bd = Infinity;
    for (const p of play.places.values()) {
      const d = Math.hypot(p.front.x - x, p.front.z - z);
      if (d < bd && uni.places.has(p.id)) (bd = d), (best = p);
    }
    if (!best) return null;
    const q = uni.places.get(best.id);
    // the offset from its front, in the front's own frame, turned to the twin's front
    const dx = x - best.front.x, dz = z - best.front.z, c = Math.cos(best.ry), s = Math.sin(best.ry);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const c2 = Math.cos(q.ry), s2 = Math.sin(q.ry);
    const fits = (px, pz) => !inBuilding(px, pz, pad) && onGround(px, pz) && ok(px, pz);
    let tx = q.front.x + lx * c2 + lz * s2, tz = q.front.z - lx * s2 + lz * c2;
    for (let k = 1; k < 900 && !fits(tx, tz); k++) {
      const a = k * 2.399963, d = Math.sqrt(k) * 1.2;
      const nx = q.front.x + lx * c2 + lz * s2 + Math.cos(a) * d, nz = q.front.z - lx * s2 + lz * c2 + Math.sin(a) * d;
      if (fits(nx, nz)) (tx = nx), (tz = nz);
    }
    const out = [r2(tx), r2(y ?? 0), r2(tz)];
    out.turn = q.ry - best.ry; // (how far round its building turned: a facing turns with it)
    return out;
  };
  const out = { about: "Generated by game/tools/universe-twins.mjs: Sendy Universe's twin of each Playground spot that stands on the islands (presents by day, map finds by id, sky launch pads by id), Sendy Universe's own launch pads (launch: one in every other district), and the Launchpad plaza where AirDrop drops fall when nobody has walked lately. Don't edit by hand.", presents: {}, finds: {}, pads: {}, plaza: null };
  /** A spot on a Playground bridge: the same way along the Universe's path (where its bridge was: one land) between the districts of those islands. */
  const onBridge = (x, y, z) => {
    const ways = uni.paths ?? uni.bridges;
    for (const b of play.bridges) {
      const dx = b.bx - b.ax, dz = b.bz - b.az, len = Math.hypot(dx, dz), t = ((x - b.ax) * dx + (z - b.az) * dz) / (len * len);
      if (t < 0 || t > 1 || Math.abs(((x - b.ax) * dz - (z - b.az) * dx) / len) > b.width / 2 + 0.5) continue;
      const isl = new Set([b.from, b.to]);
      const u = ways.find((c) => isl.has(islandOf(c.from)) && isl.has(islandOf(c.to)) && islandOf(c.from) !== islandOf(c.to)) ?? ways.find((c) => isl.has(islandOf(c.from)) || isl.has(islandOf(c.to)));
      if (!u) return null;
      const at = [r2(u.ax + (u.bx - u.ax) * t), r2(y ?? 0), r2(u.az + (u.bz - u.az) * t)];
      at.bridge = u;
      return at;
    }
    return null;
  };
  // the Universe's words for a spot whose hint names an island: its district's name (a bridge: the two it joins)
  const NAME = Object.fromEntries(DISTRICTS.map((d) => [d.id, d.id === "palace" ? "the Crystal Palace" : d.name]));
  const ISLE = /\b(?:on )?(?:[Tt]he bridge from Send Town to the Valley|[Tt]he Sky Port in Send Town|Send Town|Send Valley|the Valley|Sendling Isle|Forge Peak|[Tt]he Kingdom|[Tt]he Frontier)\b/g;
  out.words = {};
  const words = (key, s, at) => {
    if (!new RegExp(ISLE.source).test(`${s.where} ${s.hint}`)) return;
    const here = NAME[uni.regionAt(at[0], at[2])] ?? "the Crystal Palace";
    const cap = (t, w) => (/^The /.test(w.replace(/^on /, "")) ? t[0].toUpperCase() + t.slice(1) : t); // (a sentence's first word stays capital)
    const near = [...uni.places.values()].sort((a, b) => Math.hypot(a.x - at[0], a.z - at[2]) - Math.hypot(b.x - at[0], b.z - at[2]))[0];
    const sub = (t) =>
      t.replace(ISLE, (w) =>
        /bridge/i.test(w) ? cap(`the ${uni.paths ? "path" : "bridge"} from ${NAME[at.bridge.from]} to ${NAME[at.bridge.to]}`, w)
        : /Sky Port/.test(w) ? `the ${near.name} in ${here} (the Sky Port itself is up on the palace's Deck)` // (there it stands on the Ascension Deck)
        : (w.startsWith("on ") ? "in " : "") + cap(here, w));
    const where = /^The Sky Port, Send Town$/.test(s.where) ? `By ${near.name}, ${here}` : sub(s.where);
    out.words[key] = { where, hint: sub(s.hint) };
  };
  for (const s of read("meta/presents.json").spots) {
    // (a present a metre clear of every building's walls, as they're drawn here: larger than life, its fit's circle isn't enough)
    const t = twin(s.x, s.y, s.z, (x, z) => [...uni.places.values()].every((p) => bodyGap(p, x, z) >= 1)) ?? onBridge(s.x, s.y, s.z);
    if (t) (out.presents[s.day] = t), words(`present:${s.day}`, s, t);
  }
  // (a tree stands clear of the roads, its trunk well off their edge)
  const lanes = Object.values(uni.roads).flat(), offRoad = (x, z) => lanes.every((g) => segDist(x, z, g[0], g[1], g[2], g[3]) > (g[6] ?? 4.6) / 2 + 1.5);
  for (const f of read("meta/finds.json").finds) {
    if (f.x == null) continue;
    const t = twin(f.x, f.y, f.z, f.tree ? offRoad : undefined);
    if (t) (out.finds[f.id] = t), words(`find:${f.id}`, f, t);
  }
  // (a sky launch pad and its sign stand well clear of the buildings, as big as they are here: never against a wall)
  const sky = read("public/meta/sky.json");
  for (const p of sky.pads?.list ?? []) {
    const t = twin(p.p[0], p.p[1], p.p[2], () => true, (sky.pads.r ?? 3.2) + 3.4);
    if (t) out.pads[p.id] = t;
  }
  // Sendy Universe's own launch pads (the owner, 2026-12-06: "add multiple launch pads around the new map, one in every
  // other district"): launchPadsOf, kept clear of every spot above
  out.launch = launchPadsOf(uni, {
    sky,
    keep: [
      ...[...Object.values(out.presents), ...Object.values(out.finds)].filter(([, y]) => y > -25).map(([x, , z]) => ({ x, z, r: 4 })),
      ...Object.values(out.pads).map(([x, , z]) => ({ x, z, r: 60, pad: true })),
    ],
  });
  // trees that stand on a spot of their own: Send Town's big Christmas tree (xmas.js XMAS.trees.town) and the kept
  // ones (trees.js KEPT: a map find's maple), each where its find's twin is
  const xmasAt = /town: \{[^}]*at: \[(-?[\d.]+), (-?[\d.]+)\]/.exec(readFileSync(path.join(GAME, "public/js/meta/xmas.js"), "utf8"));
  out.trees = {};
  if (xmasAt) {
    const t = twin(+xmasAt[1], 0, +xmasAt[2], offRoad, 4);
    if (t) out.trees.xmas = { x: t[0], z: t[2], region: uni.regionAt(t[0], t[2]) };
  }
  for (const f of read("meta/finds.json").finds) if (f.tree && out.finds[f.id]) out.trees[f.id] = { x: out.finds[f.id][0], z: out.finds[f.id][2], region: uni.regionAt(out.finds[f.id][0], out.finds[f.id][2]) };
  const lp = uni.launchpad;
  out.plaza = { c: [r2(lp.x), 0, r2(lp.z)], r: Math.max(4, lp.r - 4.5) };
  // the Quirk Hunt: each quirk (and Quackers' hops) at the first spot round its twin that quirk-place.js's own rules
  // take, with what the client keeps clear too (quirks.js planFor: the save crystals, the pads, the NPCs' doors and
  // strolls, the presents and the finds), as the hunt's own test plans the Playground's (quirk-hunt.test.mjs)
  const npcs = read("meta/npcs.json").npcs;
  const posts = [{ doors: true }, { doors: false }].flatMap((how) => QP.npcPosts(uni, npcs, how));
  const avoid = [
    ...QP.crystalCandidates(uni).map((c) => ({ ...c, spot: true, cat: "crystal" })),
    ...[...Object.values(out.pads), ...Object.values(out.launch).map((q) => q.p)].map(([x, , z]) => ({ x, z, r: (read("public/meta/sky.json").pads.r ?? 3.2) + 7, cat: "pad" })),
    ...npcs.flatMap((n) => (uni.places.get(n.home?.near) && !n.home?.sea ? [{ ...QP.doorway(uni.places.get(n.home.near)), r: 10, cat: "npcDoor" }] : [])),
    ...posts.map((o) => ({ x: o.x, z: o.z, r: QP.NPC_WANDER + QP.NPC_BODY, cat: "npc" })),
    ...[...Object.values(out.presents), ...Object.values(out.finds)].map(([x, , z]) => ({ x, z, r: 3, cat: "spot" })),
  ];
  const clashes = (spots, duck) => QP.planQuirks(uni, avoid, null, { spots, duck }).huntClash.length;
  // a quick first look (the ground, the streets, the buildings, the bridges), then quirk-place.js's own word
  const roads = Object.values(uni.roads).flat();
  const segD = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  };
  const roomy = (x, z, rad) => {
    const r = uni.islandAt(x, z);
    if (!r || uni.field(r, x, z) > -(1.4 + rad * 0.8)) return false;
    if (roads.some((g) => segD(x, z, g[0], g[1], g[2], g[3]) < 2.8 + rad)) return false;
    if ([...uni.places.values()].some((p) => Math.hypot(p.x - x, p.z - z) < p.fit + 1.2 + rad)) return false;
    return uni.bridges.every((b) => Math.hypot(b.ax - x, b.az - z) > 9 + rad && Math.hypot(b.bx - x, b.bz - z) > 9 + rad);
  };
  /** The nearest spot to (x, z), out to 80 m, that `fits` takes (a 1.5 m grid, nearest first). */
  const near = (x, z, rad, fits) => {
    const c = [];
    for (let i = -53; i <= 53; i++) for (let j = -53; j <= 53; j++) if (i * i + j * j <= 53 * 53) c.push([r2(x + i * 1.5), r2(z + j * 1.5)]);
    c.sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z));
    for (const [px, pz] of c) if (roomy(px, pz, rad) && fits(px, pz)) return [px, pz];
    return null;
  };
  const spots = [];
  out.hunt = {};
  for (const h of HUNT) {
    if (!h.region) continue;
    const t = twin(h.x, 0, h.z);
    if (!t) continue;
    const len = h.b ? Math.hypot(h.b.x - h.x, h.b.z - h.z) : 0;
    // (a quirk with a far end, the zip line, turned a little at a time if it won't go its own way: round bigger
    // buildings the open ground runs other ways)
    let e = null;
    for (const turn of h.b ? [0, 0.5, -0.5, 1, -1, 1.57, -1.57, 3.14] : [0]) {
      const ry = r2(h.ry + t.turn + turn), ba = h.b ? Math.atan2(h.b.x - h.x, h.b.z - h.z) + t.turn + turn : 0;
      const at = (x, z) => ({ kind: h.kind, region: uni.islandAt(x, z), x, z, ry, ...(h.b ? { b: { x: r2(x + Math.sin(ba) * len), z: r2(z + Math.cos(ba) * len) } } : {}) });
      const got = near(t[0], t[2], QP.SIZE[h.kind] ?? 1.5, (x, z) => (!h.b || roomy(at(x, z).b.x, at(x, z).b.z, QP.SIZE.zip)) && clashes([...spots, at(x, z)], []) === 0);
      if (got) e = at(...got);
      if (e) break;
    }
    if (!e) continue;
    spots.push(e);
    out.hunt[h.kind] = { region: e.region, x: e.x, z: e.z, ry: e.ry, ...(e.b ? { b: e.b } : {}) };
  }
  out.duck = [];
  for (const d of DUCK_HOPS) {
    const t = twin(d.x, 0, d.z);
    if (!t) continue;
    const at = (x, z) => ({ region: uni.islandAt(x, z), x, z, ry: r2(d.ry + t.turn) });
    const got = near(t[0], t[2], QP.SIZE.duck, (x, z) => clashes(spots, [...out.duck, at(x, z)]) === 0);
    if (got) out.duck.push(at(...got));
  }
  // the deep (sea/deep.js, as ocean.js lays its floor): Sendy Universe's bigger islands lift the floor round them, so a
  // spot on it (a Sunken Treasure chest, the galleon's find) has its twin as far up or down as the floor is there, on a
  // wreck's deck as high over the floor as here; its words say how deep it is there
  const bedOf = (L) => {
    const [x0, z0, x1, z1] = L.bounds, f = (x, z) => Math.min(...L.regionIds.map((r) => L.field(r, x, z)));
    return deepMap([x0 - 420, z0 - 420, x1 + 420, z1 + 420], (x, z) => f(x, z) < 0, L.center ?? [(x0 + x1) / 2, (z0 + z1) / 2]).bedAt;
  };
  const bedP = bedOf(play), bedU = bedOf(uni);
  const lift = (s) => {
    const w = s.wreck && WRECK_BY_ID[s.wreck];
    if (!w) return bedU(s.x, s.z) - bedP(s.x, s.z);
    const near = (cs) => cs.reduce((a, c) => (Math.hypot(c.x - s.x, c.z - s.z) < Math.hypot(a.x - s.x, a.z - s.z) ? c : a));
    return near(chestsOf(w, bedU)).y - near(chestsOf(w, bedP)).y;
  };
  const deeper = (t, dy) => t?.replace(/(\d+) m down/g, (_, n) => `${Math.max(1, Math.round(+n - dy))} m down`);
  out.sunken = {};
  read("meta/sunken.json").spots.forEach((s, i) => {
    const dy = lift(s);
    if (Math.abs(dy) < 0.05) return;
    out.sunken[i] = [r2(s.x), r2(s.y + dy), r2(s.z)];
    out.words[`sunken:${i}`] = { where: deeper(s.where, dy), hint: deeper(s.hint, dy) };
  });
  for (const f of read("meta/finds.json").finds) {
    if (f.x == null || out.finds[f.id] || f.y > -30) continue; // (on the deep floor, not on an island)
    const dy = lift(f);
    if (Math.abs(dy) < 0.05) continue;
    out.finds[f.id] = [r2(f.x), r2(f.y + dy), r2(f.z)];
    out.words[`find:${f.id}`] = { where: deeper(f.where, dy), hint: deeper(f.hint, dy) };
  }
  return out;
}

/** The districts with a launch pad of their own in Sendy Universe: every other one round the palace. */
export const LAUNCH_DISTRICTS = ["heights", "fair", "quarter", "treasury"];
/** How far a launch pad keeps from things (m, from its middle; its radius, sky.json pads.r, is in them). */
export const LAUNCH_CLEAR = { building: 3.4, door: 6, street: 3, portal: 6, edge: 4, shore: 14, line: 25, bridge: 30, pads: 80, npc: 1, crystal: 4, stadium: 62 };

/**
 * Sendy Universe's own launch pads: one in each of LAUNCH_DISTRICTS, where you come in, a little way out from its
 * gateway beside its main street, at the nearest open spot there: on its own ground well off its edges, clear of its
 * buildings and their doors, the streets, the portals and arrivals, the NPCs' posts and the save crystals, `keep`
 * ({ x, z, r }: the twins' spots, the Playground's pads' twins), the other pads, the Sky Gondolas' lines out from the
 * Deck and the stadium bridges, so nothing stands in its column on the way up (launch-pads.test.mjs checks the sky
 * over each). → { district: { name, region, p: [x, y, z] } }; the server's pads (pads.mjs) and the client's
 * (twins.js skyFor) are these.
 */
export function launchPadsOf(uni, { sky, keep = [] }) {
  const R = sky.pads.r ?? 3.2, C = LAUNCH_CLEAR, [cx, cz] = uni.center, r2 = (v) => Math.round(v * 100) / 100;
  const segD = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  };
  // what stands over the land: the Sky Gondolas' lines (from the Deck's bays to the docks) and the stadium bridges
  const M = mountainsOf(sky), port = skyPortOf(uni, M.plaza.gondola);
  const lines = GONDOLAS.map((G) => {
    const dk = M.areas.find((a) => a.id === G.area).spots.gondola, d = Math.hypot(dk.x - port.x, dk.z - port.z);
    return [port.x + ((dk.x - port.x) / d) * port.bayR, port.z + ((dk.z - port.z) / d) * port.bayR, dk.x, dk.z];
  });
  const bridges = bridgesOf(groundOf(uni), uni.stadiums).map((b) => [b.ax, b.az, b.bx, b.bz]);
  const roads = Object.values(uni.roads).flat();
  const rings = Object.values(uni.arrivals).flatMap((a) => [a, ...(a.ring ? [a.ring] : [])]);
  const portals = uni.portals.filter((q) => !q.deck);
  const npcs = JSON.parse(readFileSync(path.join(GAME, "meta/npcs.json"), "utf8")).npcs;
  const posts = [{ doors: true }, { doors: false }].flatMap((how) => QP.npcPosts(uni, npcs, how));
  const crystals = QP.crystalCandidates(uni);
  const out = {};
  const open = (D, x, z) => {
    if (uni.regionAt(x, z) !== D.id || uni.islandAt(x, z) !== D.id || uni.field(D.id, x, z) > -(R + C.edge) || uni.landAt(x, z) > -(R + C.shore)) return false;
    if (Math.hypot(x - cx, z - cz) < uni.palace.rb + 12 || uni.palace.stair.low(x, z, R + 2)) return false;
    for (const p of uni.places.values()) if (Math.hypot(p.x - x, p.z - z) < p.fit + R + C.building || Math.hypot(p.front.x - x, p.front.z - z) < R + C.door) return false;
    for (const g of roads) if (segD(x, z, g[0], g[1], g[2], g[3]) < R + C.street) return false;
    for (const q of [...rings, ...portals]) if (Math.hypot(q.x - x, q.z - z) < R + C.portal) return false;
    for (const o of posts) if (Math.hypot(o.x - x, o.z - z) < QP.NPC_WANDER + QP.NPC_BODY + R + C.npc) return false;
    for (const c of crystals) if (Math.hypot(c.x - x, c.z - z) < R + C.crystal) return false;
    for (const k of keep) if (Math.hypot(k.x - x, k.z - z) < k.r + (k.pad ? 0 : R)) return false;
    for (const q of Object.values(out)) if (Math.hypot(q.p[0] - x, q.p[2] - z) < C.pads) return false;
    for (const l of lines) if (segD(x, z, ...l) < C.line) return false;
    for (const b of bridges) if (segD(x, z, ...b) < C.bridge) return false;
    for (const [kx, kz, kr] of uni.keepOut?.circles ?? []) if (Math.hypot(x - kx, z - kz) < kr + C.stadium) return false; // (out at sea, as the Playground's are)
    return true;
  };
  // their bearings: a quarter of the way round from each other, turned so each falls in its district's share of the
  // bearings (the middle of the turns that do; with none, each district's middle)
  const Ds = LAUNCH_DISTRICTS.map((id) => uni.districts.find((d) => d.id === id));
  const n = Ds.length, deg = (a) => ((a % 360) + 360) % 360;
  let lo = -Infinity, hi = Infinity;
  for (const [k, D] of Ds.entries()) {
    const a = deg(D.a0 - (360 * k) / n - Ds[0].a0); // (relative to the first's start, so none wraps)
    const a0 = a > 180 ? a - 360 : a;
    (lo = Math.max(lo, a0)), (hi = Math.min(hi, a0 + D.w));
  }
  const turn = lo <= hi ? Ds[0].a0 + (lo + hi) / 2 : null;
  for (const [k, D] of Ds.entries()) {
    const id = D.id;
    // where you come in: 20 m further out than the gateway, on its bearing (above), the nearest open spot to it (a 1 m
    // grid, nearest first, 130 m out)
    const b = ((turn === null ? D.mid : turn + (360 * k) / n) * Math.PI) / 180, g = Math.hypot(D.gateway.x - cx, D.gateway.z - cz) + 20;
    const tx = cx + Math.sin(b) * g, tz = cz - Math.cos(b) * g;
    const c = [];
    for (let i = -130; i <= 130; i++) for (let j = -130; j <= 130; j++) if (i * i + j * j <= 16900) c.push([tx + i, tz + j]);
    c.sort((p, q) => Math.hypot(p[0] - tx, p[1] - tz) - Math.hypot(q[0] - tx, q[1] - tz));
    const got = c.find(([x, z]) => open(D, x, z));
    if (!got) throw new Error(`universe-twins: no open spot for ${id}'s launch pad`);
    out[id] = { name: `${/s$/.test(D.name) ? `${D.name}'` : `${D.name}'s`} launch pad`, region: id, p: [r2(got[0]), sky.pads.y ?? 0.35, r2(got[1])] };
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const json = `${JSON.stringify(twins(), null, 1)}\n`;
  if (process.argv.includes("--check")) {
    const now = readFileSync(OUT, "utf8");
    if (now !== json) (console.error("universe-twins.json is out of date: run node game/tools/universe-twins.mjs"), process.exit(1));
    console.log("universe-twins.json is current");
  } else {
    writeFileSync(OUT, json);
    console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
  }
}
