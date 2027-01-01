// Writes the wardrobe's manifest, public/models/wardrobe/manifest.json, from the catalogue
// (lib/seeds/wardrobe-catalogue.json), the build records the Blender factory leaves in
// assets-src/.build/wardrobe/records/ and the files themselves (bytes and sha256 are read from disk):
//   items[id]  name, slot, tier, attach (the Sendling's empty; a "hand" item also fits attachAlt), root, file,
//              icon, bytes, sha256, iconBytes, tris and clips (an Idle loop when something moves); a Vehicle wrap
//              (slot "wrap") name, slot, tier, rarity, wrap (its skin's key, js/meta/wrap.js), icon and iconBytes only;
//              a trail (slot "trail") the same with trail (its particle style, js/meta/social/trails.js) for wrap; an
//              element set's piece (catalogue `element`) the same with element (js/meta/sendlings/elementgear.js builds
//              it to fit, at the wearer's gear tier), and a trail's or a wrap's its element too
//   slots      each slot's empty, and the avatar the empties are on
//   totals     items, GLB bytes, icon bytes, triangles
// Paths are relative to game/public. The same files give the same manifest (no times, sorted keys).
//
//   node game/assets-src/wardrobe-manifest.mjs [--keep]
// --keep: an item with no build record keeps its entry in the manifest there now (its files checked again), so a few
// items built alone (build.py items only=…) join the manifest without the whole wardrobe rebuilt.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(SRC, "..");
const ROOT = path.resolve(GAME, "..");
const PUB = path.join(GAME, "public");
const REC = path.join(process.env.WARDROBE_WORK || path.join(SRC, ".build", "wardrobe"), "records");
const OUT = path.join(PUB, "models", "wardrobe", "manifest.json");
const KEEP = process.argv.includes("--keep");
const before = KEEP && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")).items ?? {} : {};
const TIERS = ["common", "uncommon", "rare", "epic", "legendary", "cosmic"];
export const SLOTS = {
  head: { attach: "Attach_Head" },
  eyes: { attach: "Attach_Face" },
  face: { attach: "Attach_Face" },
  body: { attach: "Attach_Body" },
  hand: { attach: "Attach_Hand_R", attachAlt: "Attach_Hand_L" },
  handLeft: { attach: "Attach_Hand_L" },
  pet: { attach: "Attach_Pet" },
  backdrop: { attach: "Attach_Backdrop" },
  back: { attach: "Attach_Back" }, // (the middle of the hull's back: the New Year Hunt's rocket pack and wings)
  feet: { attach: "Attach_Body" }, // shoes: their Leg_L / Leg_R parts ride the legs (avatar.js onLimbs)
};

const cat = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "seeds", "wardrobe-catalogue.json"), "utf8"));
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const items = {};
const missing = [];
let glb = 0, png = 0, tris = 0;
for (const f of [...cat.fits].sort((a, b) => a.id - b.id)) {
  // a Vehicle wrap has no model: never on the Sendling, it skins the vehicle it rides (js/meta/wrap.js, by `wrap`);
  // its icon is that skin's tile (game/tools/wrap-icon.mjs)
  if (f.slot === "wrap") {
    const icon = `img/wardrobe/${f.id}.png`, ib = fs.readFileSync(path.join(PUB, icon));
    items[f.id] = { name: f.name, slot: f.slot, tier: f.tier, rarity: TIERS[f.tier], wrap: f.wrap, ...(f.element ? { element: f.element } : {}), icon, iconBytes: ib.length };
    png += ib.length;
    continue;
  }
  // a trail has no model either: the particles behind the Sendling (js/meta/social/trails.js, by `trail`); its icon is
  // that trail in motion (game/tools/trail-icon-steps.js)
  if (f.slot === "trail") {
    const icon = `img/wardrobe/${f.id}.png`, ib = fs.readFileSync(path.join(PUB, icon));
    items[f.id] = { name: f.name, slot: f.slot, tier: f.tier, rarity: TIERS[f.tier], trail: f.trail, ...(f.element ? { element: f.element } : {}), icon, iconBytes: ib.length };
    png += ib.length;
    continue;
  }
  // an element set's piece has no model either: it is built to fit the Sendling that wears it, at its gear tier
  // (js/meta/sendlings/elementgear.js, by `element` and `slot`); its icon is that piece at tier 4 on a Sendling
  // (game/tools/element-icon-steps.js)
  if (f.element) {
    const icon = `img/wardrobe/${f.id}.png`, ib = fs.readFileSync(path.join(PUB, icon));
    items[f.id] = { name: f.name, slot: f.slot, tier: f.tier, rarity: TIERS[f.tier], element: f.element, icon, iconBytes: ib.length };
    png += ib.length;
    continue;
  }
  const rf = path.join(REC, `${f.id}.json`);
  const old = before[f.id];
  if (!fs.existsSync(rf) && old?.file && old.slot === f.slot && fs.existsSync(path.join(PUB, old.file))) {
    // (--keep: as it is, under the catalogue's name now)
    const gb = fs.readFileSync(path.join(PUB, old.file)), ib = fs.readFileSync(path.join(PUB, old.icon));
    items[f.id] = { ...old, name: f.name, bytes: gb.length, sha256: sha(gb), iconBytes: ib.length };
    glb += gb.length; png += ib.length; tris += old.tris ?? 0;
    continue;
  }
  if (!fs.existsSync(rf)) { missing.push(f.id); continue; }
  const r = JSON.parse(fs.readFileSync(rf, "utf8"));
  const file = `models/wardrobe/${f.id}.glb`, icon = `img/wardrobe/${f.id}.png`;
  const gb = fs.readFileSync(path.join(PUB, file)), ib = fs.readFileSync(path.join(PUB, icon));
  const e = { name: f.name, slot: f.slot, tier: f.tier, rarity: TIERS[f.tier], attach: SLOTS[f.slot].attach };
  if (SLOTS[f.slot].attachAlt) e.attachAlt = SLOTS[f.slot].attachAlt;
  if (f.slots?.length) e.slots = f.slots; // every slot it fills at once (a two-handed toy: both hands), hung once
  Object.assign(e, { root: r.root, file, bytes: gb.length, sha256: sha(gb), icon, iconBytes: ib.length, tris: r.tris });
  if (r.clips?.length) e.clips = r.clips;
  items[f.id] = e;
  glb += gb.length; png += ib.length; tris += r.tris;
}
if (missing.length) {
  console.error(`no build record for ${missing.length} item(s): ${missing.join(", ")} (build them first)`);
  process.exit(1);
}
const out = {
  version: 1,
  about:
    "The wardrobe's art: one GLB and one 128 px icon per catalogue item (lib/seeds/wardrobe-catalogue.json). Hang an item's root on the Sendling's attach empty (models/meta/sendling.glb) with an identity transform; a hand item fits either mitten (attach or attachAlt). An item with clips loops its Idle. Written by game/assets-src/wardrobe-manifest.mjs from game/assets-src/blender/wardrobe; checked by check-wardrobe.mjs.",
  catalogue: "lib/seeds/wardrobe-catalogue.json",
  avatar: "models/meta/sendling.glb",
  looks: "meta/sendling-looks.json",
  slots: SLOTS,
  totals: { items: Object.keys(items).length, glbBytes: glb, iconBytes: png, tris },
  items,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
const mb = (b) => (b / 1048576).toFixed(2) + " MB";
console.log(`wrote ${path.relative(GAME, OUT)}: ${out.totals.items} items, GLBs ${mb(glb)}, icons ${mb(png)}, ${tris} triangles`);
