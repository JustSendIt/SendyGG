// Loads every character GLB with three.js's own GLTFLoader (as the client will) and checks it against
// UNIVERSE.md §3 and manifest.chars.json:
//   - it parses; the root node is the manifest's; the rig nodes a kind must have are there, the Sendling
//     has all of them; attachment empties (Attach_Head/_Face/_Back/_Hand_R, and the Sendling's wardrobe ones
//     _Hand_L/_Body/_Pet/_Backdrop) are there with a uniform scale;
//   - it faces +Z (its eyes are in front of its body), stands on the ground at rest, is as tall as listed;
//   - the clips are the manifest's and the contract's; every looping clip ends where it starts; a blink
//     scales an eye on Y;
//   - triangles within budget, no textures, the Sendling's Tint_* materials, every Neon_* material lit;
//   - every portrait (256 px) and icon (128 px) a manifest entry names is a PNG of that size;
//   - the whole set's bytes.
//
//   node game/assets-src/check-chars.mjs        (exit 1 on any failure)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const THREE = await import(ROOT + "/node_modules/three/build/three.module.js");
const { GLTFLoader } = await import(ROOT + "/node_modules/three/examples/jsm/loaders/GLTFLoader.js");
const PUB = ROOT + "/game/public";
const DIR = PUB + "/models/meta";
const man = JSON.parse(fs.readFileSync(DIR + "/manifest.chars.json", "utf8"));
const loader = new GLTFLoader();
const parse = (buf) => new Promise((ok, bad) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", ok, bad));

const BUDGET = { avatar: 12000, npcs: 15000, creatures: 6000, items: 2500 };
const CLIPS = {
  avatar: ["Idle", "Walk", "Run", "Jump", "Fall", "Land", "Wave", "Talk", "Cheer", "Dance"],
  npcs: ["Idle", "Talk", "Wave", "Cheer"],
  creatures: ["Idle", "Hop", "Hit", "Faint", "Happy"],
};
const ONCE = new Set(["Jump", "Land", "Hit", "Faint"]);
const HEIGHT = { avatar: [1.8, 1.8], npcs: [1.4, 3.2], creatures: [0.5, 1.2] };
const RIG = {
  avatar: ["Body", "Eye_L", "Eye_R", "Pupil_L", "Pupil_R", "Shine_L", "Shine_R", "Brow_L", "Brow_R", "Mouth", "Shoulder_L", "Shoulder_R", "Arm_L", "Arm_R", "Hand_L", "Hand_R", "Flame"],
  npcs: ["Body", "Eye_L", "Eye_R", "Mouth", "Shoulder_L", "Shoulder_R", "Arm_L", "Arm_R", "Hand_L", "Hand_R"],
  creatures: ["Body", "Eye_L", "Eye_R", "Mouth"],
};
const ATTACH = { avatar: ["Attach_Head", "Attach_Face", "Attach_Back", "Attach_Hand_R", "Attach_Hand_L", "Attach_Body", "Attach_Pet", "Attach_Backdrop"], npcs: ["Attach_Head", "Attach_Face", "Attach_Back", "Attach_Hand_R"], creatures: [] };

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
const near = (a, b, eps) => a.every((v, i) => Math.abs(v - b[i]) <= eps);

let bytes = 0, tris = 0, files = 0, sprites = 0, spriteBytes = 0;
const lines = [];
async function check(kind, id, e) {
  const where = `${kind}.${id}`;
  for (const [what, rel, px] of [...Object.entries(e.portraits ?? {}).map(([k, v]) => [k, v, 256]), ...(e.icon ? [["icon", e.icon, 128]] : [])]) {
    const f = path.join(PUB, rel);
    if (!fs.existsSync(f)) { fail(where, `${what} ${rel} is missing`); continue; }
    const sz = pngSize(f);
    if (!sz || sz[0] !== px || sz[1] !== px) fail(where, `${what} is ${sz} not ${px}px`);
    sprites++; spriteBytes += fs.statSync(f).size;
  }
  if (!e.file) return;                                         // a trail: an icon, no model
  const buf = fs.readFileSync(path.join(DIR, e.file));
  bytes += buf.length; files++;
  const g = await parse(buf);
  const root = g.scene.children.find((o) => o.name === e.root);
  if (!root) return fail(where, `no root node ${e.root} (top nodes: ${g.scene.children.map((o) => o.name)})`);
  const names = new Set();
  root.traverse((o) => names.add(o.name));
  const kindRig = kind === "items" ? [] : RIG[kind];
  for (const p of kindRig) if (!names.has(`${e.root}_${p}`)) fail(where, `no ${e.root}_${p}`);
  for (const p of e.parts ?? []) if (!names.has(`${e.root}_${p}`)) fail(where, `manifest part ${p} has no node`);
  const attaches = kind === "items" ? [] : ATTACH[kind];
  for (const a of attaches) {
    const o = root.getObjectByName(a);
    if (!o) { fail(where, `no ${a}`); continue; }
    if (Math.abs(o.scale.x - o.scale.y) > 1e-4 || Math.abs(o.scale.x - o.scale.z) > 1e-4) fail(where, `${a} scale is not uniform`);
  }
  if (e.attach && kind !== "items" && JSON.stringify([...e.attach].sort()) !== JSON.stringify([...attaches].sort())) fail(where, `attach list ${e.attach}`);
  let t = 0, tex = 0;
  const mats = new Set();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    t += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    if (o.geometry.attributes.uv) tex++;
    for (const m of [].concat(o.material)) {
      mats.add(m.name);
      if (m.map) tex++;
      if (m.name.startsWith("Neon_") && !(m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0 && m.emissiveIntensity > 0)) fail(where, `${m.name} is not lit`);
    }
  });
  tris += t;
  if (t > BUDGET[kind]) fail(where, `${t} triangles, budget ${BUDGET[kind]}`);
  if (tex) fail(where, `${tex} textured parts`);
  if (kind === "avatar") for (const m of e.tints) if (!mats.has(m)) fail(where, `no material ${m}`);
  const box = new THREE.Box3().setFromObject(root);
  if (kind !== "items") {
    if (box.min.y < -0.03) fail(where, `dips ${box.min.y.toFixed(3)} below the ground at rest`);
    const h = box.max.y - Math.min(0, box.min.y);
    if (Math.abs(h - e.height) > 0.03) fail(where, `height ${h.toFixed(2)} but the manifest says ${e.height}`);
    const [lo, hi] = HEIGHT[kind];
    if (h < lo - 0.01 || h > hi + 0.01) fail(where, `height ${h.toFixed(2)} is outside UNIVERSE §3's ${lo}-${hi}`);
    const body = root.getObjectByName(`${e.root}_Body`), eye = root.getObjectByName(`${e.root}_Eye_L`);
    if (body && eye) {
      const bb = new THREE.Box3().setFromObject(body);
      const ez = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld).z;
      if (!(ez > (bb.min.z + bb.max.z) / 2)) fail(where, "its eyes are not in front: it does not face +Z");
    }
  }
  const want = kind === "items" ? (e.clips ?? []) : CLIPS[kind];
  const got = g.animations.map((a) => a.name);
  for (const c of want) if (!got.includes(c)) fail(where, `no clip ${c}`);
  for (const c of e.clips ?? []) if (!got.includes(c)) fail(where, `manifest clip ${c} is not in the file`);
  for (const c of got) if (!(e.clips ?? []).includes(c)) fail(where, `clip ${c} is not in the manifest`);
  for (const a of g.animations) {
    if (!a.tracks.length) fail(where, `clip ${a.name} has no tracks`);
    if (ONCE.has(a.name)) continue;
    for (const tr of a.tracks) {
      const n = tr.getValueSize();
      const first = Array.from(tr.values.slice(0, n)), last = Array.from(tr.values.slice(-n));
      // a quaternion and its negation are the same turn
      const same = near(first, last, 2e-3) || (n === 4 && near(first, last.map((v) => -v), 2e-3));
      if (!same) { fail(where, `clip ${a.name} does not loop: ${tr.name}`); break; }
    }
  }
  const idle = g.animations.find((a) => a.name === "Idle");
  if (kind !== "items" && idle && !idle.tracks.some((tr) => /_Eye_[LR]\.scale$/.test(tr.name))) fail(where, "Idle never blinks (no Eye scale track)");
  if (kind !== "items") {
    const eyeTrack = g.animations.flatMap((a) => a.tracks).find((tr) => /_Eye_L\.scale$/.test(tr.name));
    if (eyeTrack) {
      // a blink squashes the eye on Y only
      let ok = false;
      for (let i = 0; i < eyeTrack.values.length; i += 3) if (eyeTrack.values[i + 1] < 0.6 * eyeTrack.values[1] && Math.abs(eyeTrack.values[i] - eyeTrack.values[0]) < 1e-3) ok = true;
      if (!ok) fail(where, "no blink on the eye's Y scale");
    }
  }
  lines.push(`${where.padEnd(28)} ${String(t).padStart(6)} tris ${(buf.length / 1024).toFixed(0).padStart(5)} KB  h ${e.height ?? "-"}  clips ${got.join(",") || "-"}`);
}

await check("avatar", "sendling", man.avatar);
for (const kind of ["npcs", "creatures", "items"]) for (const [id, e] of Object.entries(man[kind])) await check(kind, id, e);
if (process.argv.includes("-v")) console.log(lines.join("\n"));
const mb = (b) => (b / 1048576).toFixed(2) + " MB";
console.log(`${files} GLBs, ${tris} triangles, ${mb(bytes)}; ${sprites} sprites, ${mb(spriteBytes)}; total ${mb(bytes + spriteBytes)}`);
if (bytes + spriteBytes > 25 * 1048576) fail("set", "over 25 MB");
console.log(fails ? `${fails} failure(s)` : "all checks passed");
process.exit(fails ? 1 : 0);
