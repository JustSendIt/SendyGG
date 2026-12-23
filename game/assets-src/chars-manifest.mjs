// Writes the characters' half of the asset manifest, public/models/meta/manifest.chars.json (UNIVERSE.md §3),
// from the build records the Blender factory leaves in assets-src/.build/chars/records/:
//   avatar     the Sendling: file, height, root, tints (+ their default colours), clips, attachments, portraits
//   npcs       the cast: file, height, root, clips, attachments, portraits
//   creatures  the Glitchlings: file, height, root, type (pump|dump|hodl), rare, clips, portraits
//   items      every season's (items.py: Season 1, season2.py: Season 2): file (none for a trail), slot, attach,
//              icon, name, season, week, idx, rarity, clips when a part moves, ranks for a crown
// Then run merge-manifest.mjs to join it with the world's half.
//
//   node game/assets-src/chars-manifest.mjs [--keep]
// --keep starts from the manifest.chars.json there is and replaces only what has a build record here (one Blender
// group rebuilt alone, say `season2`, without the 110 s of the whole cast); without it every record must exist.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(SRC, "..");
const REC = path.join(process.env.CHARS_WORK || path.join(SRC, ".build", "chars"), "records");
const OUT = path.join(GAME, "public", "models", "meta", "manifest.chars.json");

// the cast and creatures in UNIVERSE §7's order, the items in the season's order
const CAST = ["sendy", "ribbit", "shibe", "ape", "bull", "bear", "rooster", "wizard", "upbot", "raccoon", "whale", "hammy", "gigabrain", "feels", "chad", "moonkid", "glitchcat", "ser"];
// the sea's talkers (blender/chars/seafolk.py, the `sea` group): NPCs like the rest, listed after them
const SEA = ["fren", "wen", "anon", "rekt"];
const CREATURES = ["sparkfly", "rocketoad", "moonhop", "blazepup", "drizzlet", "dipduck", "slumpslug", "bluboo", "vaultle", "gripcrab", "pebblet", "mossmole"];
// a crown's final ranks by its idx in week 13 (every season's: 255 gold, 254 silver, 253 bronze, 252 laurel)
const CROWN_RANKS = { 255: [1, 1], 254: [2, 3], 253: [4, 10], 252: [11, 25] };
const KEEP = process.argv.includes("--keep");
const before = KEEP && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : null;

const read = (kind, id) => {
  const f = path.join(REC, `${kind}-${id}.json`);
  if (!fs.existsSync(f)) {
    if (before) return null;
    throw new Error(`no build record for ${kind} ${id} (${path.relative(GAME, f)}): build it first (or --keep the manifest's entry)`);
  }
  return JSON.parse(fs.readFileSync(f, "utf8"));
};
const clips = (r) => Object.keys(r.clips ?? {});
/** The rig parts a model has: its node names without the root's prefix (Body, Eye_L, Leg_R, Tail ...). */
const parts = (r) => r.nodes.filter((n) => n.startsWith(r.root + "_")).map((n) => n.slice(r.root.length + 1)).sort();
const round = (v) => Math.round(v * 100) / 100;

const av = read("avatar", "sendling");
const out = {
  version: 1,
  avatar: av
    ? {
        file: av.file,
        height: round(av.height),
        root: av.root,
        tints: av.tints,
        tintDefaults: av.tintDefaults,
        clips: clips(av),
        attach: av.attach,
        parts: parts(av),
        portraits: av.portraits,
      }
    : before.avatar,
  npcs: {},
  creatures: {},
  items: {},
};
for (const id of [...CAST, ...SEA]) {
  const r = read("npc", id);
  out.npcs[id] = r ? { file: r.file, height: round(r.height), root: r.root, clips: clips(r), attach: r.attach, parts: parts(r), portraits: r.portraits } : before.npcs[id];
}
for (const id of CREATURES) {
  const r = read("creature", id);
  out.creatures[id] = r ? { file: r.file, height: round(r.height), root: r.root, type: r.type, rare: r.rare, clips: clips(r), parts: parts(r), portraits: r.portraits } : before.creatures[id];
}
const fresh = new Map(
  (fs.existsSync(REC) ? fs.readdirSync(REC) : [])
    .filter((f) => f.startsWith("item-"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(REC, f), "utf8")))
    .map((r) => {
      const e = { name: r.name, season: r.season ?? 1, week: r.week, idx: r.idx, slot: r.slot, rarity: r.rarity };
      if (r.slot !== "trail") Object.assign(e, { file: r.file, attach: r.attach, root: r.root });
      e.icon = r.icon;
      if (r.slot !== "trail" && clips(r).length) e.clips = clips(r);
      if (r.idx >= 252) e.ranks = CROWN_RANKS[r.idx];
      return [r.id, e];
    }),
);
// the items in the seasons' order: season, week, the four slots, then that week's crowns best first
const items = [...Object.entries(before?.items ?? {}).filter(([id]) => !fresh.has(id)), ...fresh];
items.sort(([, a], [, b]) => a.season - b.season || a.week - b.week || (a.idx >= 252) - (b.idx >= 252) || (a.idx >= 252 ? b.idx - a.idx : a.idx - b.idx));
for (const [id, e] of items) out.items[id] = e;
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
const n = (o) => Object.keys(o).length;
const all = Object.values(out.items);
console.log(`wrote ${path.relative(GAME, OUT)}: avatar 1, npcs ${n(out.npcs)}, creatures ${n(out.creatures)}, items ${n(out.items)} (${all.filter((e) => e.slot !== "trail").length} models, ${all.filter((e) => e.slot === "trail").length} trails; ${fresh.size} from this build's records${KEEP ? ", the rest kept" : ""})`);
