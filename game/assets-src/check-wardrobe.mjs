// Checks the wardrobe and the Sendling's looks the way the client will load them (three.js's own GLTFLoader):
//   - every catalogue item has a manifest entry with its name, slot and tier, a GLB (none for a wrap, a trail or an
//     element set's piece, built to fit in the game) and a 128 px icon, and the
//     manifest's bytes and sha256 are the files'; nothing is in the manifest that the catalogue lacks;
//   - each GLB parses, has its root, no textures or UVs, lit Neon_* materials, the manifest's clips (looping),
//     and stays within its triangle and byte budgets; the whole set within its total;
//   - each item's attach is its slot's empty, that empty is on the Sendling (uniform scale), and the item hung
//     on it (identity transform) lands where its slot belongs: a hat on the head, glasses at the eyes, a garment
//     round the hull, a held item at the mitten (both mittens for "hand"), a pet beside the Sendling on the
//     ground, a backdrop behind it;
//   - sendling-looks.json: the 13 tint packs of SENDLINGS.md in order with valid colours, Eye Shape and Eye Colour
//     bands covering 0..99 once each, and every pupil, iris, lid and lash it names in the eye kit with the right
//     material, the pupils single-material (they are swapped in as geometry).
//
//   node game/assets-src/check-wardrobe.mjs [-v]        (exit 1 on any failure)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const THREE = await import(ROOT + "/node_modules/three/build/three.module.js");
const { GLTFLoader } = await import(ROOT + "/node_modules/three/examples/jsm/loaders/GLTFLoader.js");
const PUB = ROOT + "/game/public";
const trailStyles = new Set((await import(PUB + "/js/meta/social/trails.js")).TRAIL_STYLES); // (what a trail piece may name)
const elementIds = new Set((await import(PUB + "/js/meta/sendlings/elements.js")).ELEMENTS.map((x) => x.id)); // (an element piece's)
const loader = new GLTFLoader();
const parse = (buf) => new Promise((ok, bad) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", ok, bad));
const verbose = process.argv.includes("-v");

const SLOT_ATTACH = { back: "Attach_Back", head: "Attach_Head", eyes: "Attach_Face", face: "Attach_Face", body: "Attach_Body", hand: "Attach_Hand_R", handLeft: "Attach_Hand_L", pet: "Attach_Pet", backdrop: "Attach_Backdrop", feet: "Attach_Body" };
const TRIS = { pet: 3000, backdrop: 4500, body: 3200, feet: 3000, back: 3600 }; // every other slot 2500 (Season Hall's item budget); a body piece covers the hull (seat)
const ITEM_BYTES = 96 * 1024;                           // one GLB (a back piece: 120 KB)
const bytesFor = (slot) => (slot === "back" ? 120 * 1024 : ITEM_BYTES);
const SET_BYTES = 12 * 1048576;                         // all GLBs
const ICON_SET_BYTES = 6 * 1048576;                     // all icons
const TINT_NAMES = ["Orange Soda", "Grape Fizz", "Liquorice", "Bubblegum Pop", "Blueberry", "Mint Leaf", "Pool Day", "Midnight", "Strawberry Milk", "Sky High", "Tangerine", "Lavender", "Neon Pink"];

let fails = 0;
const fail = (where, msg) => {
  fails++;
  console.log(`FAIL ${where}: ${msg}`);
};
const pngSize = (f) => {
  const b = fs.readFileSync(f);
  if (b.readUInt32BE(0) !== 0x89504e47) return null;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const near = (a, b, eps) => a.every((v, i) => Math.abs(v - b[i]) <= eps);

// ---------------------------------------------------------------- the Sendling and its empties
const avatar = await parse(fs.readFileSync(PUB + "/models/meta/sendling.glb"));
const sendling = avatar.scene;
sendling.updateMatrixWorld(true);
const empties = {};
for (const name of new Set(Object.values(SLOT_ATTACH).concat(["Attach_Hand_L"]))) {
  const o = sendling.getObjectByName(name);
  if (!o) { fail("sendling.glb", `no ${name}`); continue; }
  const s = new THREE.Vector3(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  o.matrixWorld.decompose(p, q, s);
  if (Math.abs(s.x - s.y) > 1e-4 || Math.abs(s.x - s.z) > 1e-4) fail("sendling.glb", `${name} scale is not uniform`);
  empties[name] = o;
}
const at = (name) => new THREE.Vector3().setFromMatrixPosition(empties[name].matrixWorld);

/** Where a slot's item may land, in the Sendling's space (glTF: y up, z toward the front). */
function placed(slot, box, attach) {
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  switch (slot) {
    case "head":
      return c.y > 1.25 && box.max.y > 1.45 && box.min.y > 0.75 && Math.abs(c.x) < 0.35 ? null : `not on the head (centre ${c.y.toFixed(2)}, ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)})`;
    case "eyes":
      return Math.abs(c.y - 1.04) < 0.4 && box.max.z > 0.42 && Math.abs(c.x) < 0.35 ? null : `not at the eyes (centre y ${c.y.toFixed(2)}, front ${box.max.z.toFixed(2)})`;
    case "face":
      return c.y > 0.25 && c.y < 1.75 && (box.max.z > 0.3 || s.x > 0.95) && Math.abs(c.x) < 0.4 ? null : `not on the face (centre ${c.toArray().map((v) => v.toFixed(2))})`;
    case "body":
      return c.y > 0.3 && c.y < 1.35 && s.x > 0.45 && box.min.y < 1.0 && box.max.y > 0.5 ? null : `not round the body (centre y ${c.y.toFixed(2)}, width ${s.x.toFixed(2)})`;
    case "hand":
    case "handLeft": {
      const p = at(attach);
      return box.distanceToPoint(p) < 0.14 ? null : `not in the mitten (${box.distanceToPoint(p).toFixed(2)} from ${attach})`;
    }
    case "pet":
      return box.min.y > -0.03 && box.max.x < -0.45 ? null : `not beside the Sendling on the ground (x max ${box.max.x.toFixed(2)}, y min ${box.min.y.toFixed(2)})`;
    case "backdrop":
      return box.max.z < -0.4 && box.min.y > -0.03 && s.x > 1.5 ? null : `not behind the Sendling (z max ${box.max.z.toFixed(2)})`;
    case "back": // (on its back: behind the hull, in the middle, off the ground, wings as wide as they like)
      return c.z < -0.3 && box.min.y > 0.1 && c.y > 0.4 && Math.abs(c.x) < 0.2 ? null : `not on the back (centre ${c.toArray().map((v) => v.toFixed(2))}, y min ${box.min.y.toFixed(2)})`;
    case "feet":
      return box.min.y > -0.03 && box.max.y < 0.45 && s.x > 0.5 && Math.abs(c.x) < 0.05 ? null : `not on both feet (y ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)}, width ${s.x.toFixed(2)})`;
  }
  return `unknown slot ${slot}`;
}

// ---------------------------------------------------------------- the wardrobe
const cat = JSON.parse(fs.readFileSync(ROOT + "/lib/seeds/wardrobe-catalogue.json", "utf8"));
const man = JSON.parse(fs.readFileSync(PUB + "/models/wardrobe/manifest.json", "utf8"));
const ids = new Set(cat.fits.map((f) => String(f.id)));
for (const id of Object.keys(man.items)) if (!ids.has(id)) fail(`item ${id}`, "in the manifest but not in the catalogue");
let bytes = 0, iconBytes = 0, tris = 0, models = 0, icons = 0, clipped = 0;
const lines = [];
for (const f of cat.fits) {
  const where = `item ${f.id} (${f.name})`;
  const e = man.items[f.id];
  if (!e) { fail(where, "no manifest entry"); continue; }
  if (e.name !== f.name || e.slot !== f.slot || e.tier !== f.tier) fail(where, `manifest says ${e.name} / ${e.slot} / ${e.tier}`);
  // a Vehicle wrap: its skin's key and its icon, no model (js/meta/wrap.js skins the vehicle it rides)
  if (f.slot === "wrap") {
    if (!e.wrap || e.wrap !== f.wrap || e.file || e.attach) fail(where, `a wrap names its skin (${f.wrap}) and has no model or attach`);
    const ip = path.join(PUB, e.icon ?? "");
    const sz = e.icon && fs.existsSync(ip) ? pngSize(ip) : null;
    if (!sz || sz[0] !== 128 || sz[1] !== 128 || fs.statSync(ip).size !== e.iconBytes) fail(where, `icon ${e.icon}: 128 px and the manifest's bytes`);
    else (iconBytes += e.iconBytes), icons++;
    continue;
  }
  // a trail: its particle style's key and its icon, no model (js/meta/social/trails.js draws it behind the Sendling)
  if (f.slot === "trail") {
    if (!e.trail || e.trail !== f.trail || e.file || e.attach || !trailStyles.has(f.trail)) fail(where, `a trail names a style of trails.js (${f.trail}) and has no model or attach`);
    const ip = path.join(PUB, e.icon ?? "");
    const sz = e.icon && fs.existsSync(ip) ? pngSize(ip) : null;
    if (!sz || sz[0] !== 128 || sz[1] !== 128 || fs.statSync(ip).size !== e.iconBytes) fail(where, `icon ${e.icon}: 128 px and the manifest's bytes`);
    else (iconBytes += e.iconBytes), icons++;
    continue;
  }
  // an element set's piece: its element and its icon, no model (js/meta/sendlings/elementgear.js builds it to fit)
  if (f.element) {
    if (e.element !== f.element || !elementIds.has(f.element) || e.file || e.attach) fail(where, `an element piece names its element (${f.element}) and has no model or attach`);
    const ip = path.join(PUB, e.icon ?? "");
    const sz = e.icon && fs.existsSync(ip) ? pngSize(ip) : null;
    if (!sz || sz[0] !== 128 || sz[1] !== 128 || fs.statSync(ip).size !== e.iconBytes) fail(where, `icon ${e.icon}: 128 px and the manifest's bytes`);
    else (iconBytes += e.iconBytes), icons++;
    continue;
  }
  if (e.attach !== SLOT_ATTACH[f.slot]) fail(where, `attach ${e.attach}, but a ${f.slot} item goes on ${SLOT_ATTACH[f.slot]}`);
  if (f.slot === "hand" && e.attachAlt !== "Attach_Hand_L") fail(where, "a hand item must also fit Attach_Hand_L");
  // the icon
  const ip = path.join(PUB, e.icon ?? "");
  if (!e.icon || !fs.existsSync(ip)) fail(where, `icon ${e.icon} is missing`);
  else {
    const sz = pngSize(ip);
    if (!sz || sz[0] !== 128 || sz[1] !== 128) fail(where, `icon is ${sz} not 128 px`);
    const ib = fs.statSync(ip).size;
    if (ib !== e.iconBytes) fail(where, `icon is ${ib} bytes, the manifest says ${e.iconBytes}`);
    iconBytes += ib; icons++;
  }
  // the model
  const gp = path.join(PUB, e.file ?? "");
  if (!e.file || !fs.existsSync(gp)) { fail(where, `model ${e.file} is missing`); continue; }
  const buf = fs.readFileSync(gp);
  bytes += buf.length; models++;
  if (buf.length !== e.bytes) fail(where, `${buf.length} bytes, the manifest says ${e.bytes}`);
  if (sha(buf) !== e.sha256) fail(where, "sha256 is not the manifest's");
  if (buf.length > bytesFor(f.slot)) fail(where, `${(buf.length / 1024).toFixed(0)} KB, budget ${bytesFor(f.slot) / 1024} KB`);
  let g;
  try { g = await parse(buf); } catch (err) { fail(where, `does not parse: ${err.message}`); continue; }
  const root = g.scene.children.find((o) => o.name === e.root);
  if (!root || g.scene.children.length !== 1) { fail(where, `the root is not ${e.root} alone (top nodes: ${g.scene.children.map((o) => o.name)})`); continue; }
  let t = 0, tex = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    t += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    if (o.geometry.attributes.uv) tex++;
    for (const m of [].concat(o.material)) {
      if (m.map) tex++;
      if (m.name.startsWith("Neon_") && !(m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0 && m.emissiveIntensity > 0)) fail(where, `${m.name} is not lit`);
      if (m.name.startsWith("Tint_")) fail(where, `${m.name}: items never take the Sendling's tints`);
    }
  });
  tris += t;
  const budget = TRIS[f.slot] ?? 2500;
  if (t > budget) fail(where, `${t} triangles, budget ${budget}`);
  if (t !== e.tris) fail(where, `${t} triangles, the manifest says ${e.tris}`);
  if (tex) fail(where, `${tex} textured parts`);
  const got = g.animations.map((a) => a.name).sort();
  if (JSON.stringify(got) !== JSON.stringify([...(e.clips ?? [])].sort())) fail(where, `clips ${got} but the manifest says ${e.clips ?? []}`);
  if (got.length) clipped++;
  for (const a of g.animations) {
    for (const tr of a.tracks) {
      const n = tr.getValueSize();
      const first = Array.from(tr.values.slice(0, n)), last = Array.from(tr.values.slice(-n));
      if (!(near(first, last, 2e-3) || (n === 4 && near(first, last.map((v) => -v), 2e-3)))) { fail(where, `clip ${a.name} does not loop: ${tr.name}`); break; }
    }
  }
  // worn: hang it on its empty (and the other mitten for a hand item)
  for (const a of [e.attach, ...(e.attachAlt ? [e.attachAlt] : [])]) {
    const empty = empties[a];
    if (!empty) { fail(where, `the Sendling has no ${a}`); continue; }
    const item = root.clone();
    item.position.set(0, 0, 0); item.quaternion.identity(); item.scale.set(1, 1, 1);
    empty.add(item);
    sendling.updateMatrixWorld(true);
    // (a cosmic piece's stars circle away from it, round the Sendling's feet: recipes.py FEET_RING)
    const box = new THREE.Box3();
    item.traverse((o) => o.isMesh && !/_Sparkle/.test(o.name) && !/_Sparkle/.test(o.parent?.name ?? "") && box.expandByObject(o, true));
    const bad = placed(f.slot, box, a);
    if (bad) fail(where, `on ${a}: ${bad}`);
    empty.remove(item);
  }
  lines.push(`${String(f.id).padStart(3)} ${f.slot.padEnd(8)} t${f.tier} ${String(t).padStart(5)} tris ${(buf.length / 1024).toFixed(0).padStart(4)} KB  ${got.join(",") || "-"}  ${f.name}`);
}
if (bytes > SET_BYTES) fail("set", `GLBs ${(bytes / 1048576).toFixed(2)} MB, budget ${SET_BYTES / 1048576} MB`);
if (iconBytes > ICON_SET_BYTES) fail("set", `icons ${(iconBytes / 1048576).toFixed(2)} MB, budget ${ICON_SET_BYTES / 1048576} MB`);
if (man.totals?.glbBytes !== bytes || man.totals?.items !== cat.fits.length) fail("manifest", `totals ${JSON.stringify(man.totals)} are not the files'`);

// ---------------------------------------------------------------- the looks
const looks = JSON.parse(fs.readFileSync(PUB + "/meta/sendling-looks.json", "utf8"));
const hex = /^#[0-9a-f]{6}$/i;
if (JSON.stringify(looks.tintPacks.map((p) => p.name)) !== JSON.stringify(TINT_NAMES)) fail("looks", "the tint packs are not SENDLINGS.md's 13, in order");
looks.tintPacks.forEach((p, i) => {
  if (p.id !== i) fail("looks", `tint pack ${p.name} has id ${p.id}, not ${i}`);
  for (const k of ["Tint_Primary", "Tint_Secondary", "Tint_Accent"]) if (!hex.test(p[k] ?? "")) fail("looks", `${p.name} ${k} ${p[k]}`);
});
for (const [key, trait] of [["eyeShape", 4], ["eyeColour", 5]]) {
  const t = looks[key];
  if (t?.trait !== trait) fail("looks", `${key} is not trait ${trait}`);
  const seen = new Array(100).fill(0);
  t.bands.forEach((b, i) => {
    if (b.id !== i) fail("looks", `${key} band ${b.name} has id ${b.id}`);
    for (let v = b.min; v <= b.max; v++) seen[v]++;
  });
  if (seen.some((n) => n !== 1)) fail("looks", `${key} bands do not cover 0..99 once each`);
}
const kit = await parse(fs.readFileSync(path.join(PUB, looks.eyeKit)));
const kroot = kit.scene.getObjectByName(looks.eyeKitRoot);
if (!kroot) fail("eye kit", `no root ${looks.eyeKitRoot}`);
const meshMats = (o) => {
  const out = [];
  o?.traverse((c) => { if (c.isMesh) for (const m of [].concat(c.material)) out.push(m.name); });
  return [...new Set(out)];
};
const want = (name, mats, single) => {
  const o = kroot?.getObjectByName(name);
  if (!o) return fail("eye kit", `no ${name}`);
  if (!o.position.equals(new THREE.Vector3()) || !o.quaternion.equals(new THREE.Quaternion()) || !o.scale.equals(new THREE.Vector3(1, 1, 1))) fail("eye kit", `${name} is not at identity`);
  const got = meshMats(o);
  if (JSON.stringify(got.sort()) !== JSON.stringify([...mats].sort())) fail("eye kit", `${name} materials ${got}, want ${mats}`);
  if (single && !o.isMesh) fail("eye kit", `${name} must be one mesh (its geometry is swapped into the pupils)`);
};
for (const b of looks.eyeShape.bands) {
  want(b.pupil, ["Eye_Pupil"], true);
  for (const s of ["L", "R"]) {
    if (b.lids) want(`${b.lids}_${s}`, ["Tint_Primary"]);
    if (b.lashes) want(`${b.lashes}_${s}`, ["Sendling_Dark"]);
  }
}
if (looks.eyeColour.bands.some((b) => b.iris)) want("Iris", ["Eye_Iris"], true);
for (const b of looks.eyeColour.bands) if (b.iris !== null && !hex.test(b.iris)) fail("looks", `eye colour ${b.name} iris ${b.iris}`);
for (const s of ["L", "R"]) for (const n of [`Sendling_Eye_${s}`, `Sendling_Pupil_${s}`]) if (!sendling.getObjectByName(n)) fail("sendling.glb", `no ${n} for the eye kit`);
for (const v of Object.values(looks.attach).flat()) if (!empties[v]) fail("looks", `attach ${v} is not on the Sendling`);

if (verbose) console.log(lines.join("\n"));
const mb = (b) => (b / 1048576).toFixed(2) + " MB";
console.log(`${models} GLBs (${clipped} with an Idle loop), ${tris} triangles, ${mb(bytes)}; ${icons} icons, ${mb(iconBytes)}; total ${mb(bytes + iconBytes)}; looks: ${looks.tintPacks.length} tint packs, ${looks.eyeShape.bands.length} eye shapes, ${looks.eyeColour.bands.length} eye colours`);
console.log(fails ? `${fails} failure(s)` : "all checks passed");
process.exit(fails ? 1 : 0);
