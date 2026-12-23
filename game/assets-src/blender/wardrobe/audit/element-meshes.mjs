// The element sets' drawn pieces (public/js/meta/sendlings/elementgear.js: built in the game, never a GLB) as GLBs the
// wearables audit can read (clip.py, fitsearch.py: ELEMENT_MESHES=<dir>). Each piece is built on the game's own
// Sendling (avatar.js) at its rest pose, at the plain base tier and the top tier of both branches together (the most of
// it there ever is), its eyewear round the Classic eyes, and written in its attachment's own space as the wardrobe's
// GLBs are: what rides a limb named …_Leg_L / …_Arm_R (a greave, a cuff: built on the body's attachment, at rest), a
// body piece's seat …_Seat. The loose embers, motes, sparks and drops (`userData.fx`) are left out, and what of a body
// piece steps aside under a back piece (`userData.give`: its back's flames and ribbons).
//   node assets-src/blender/wardrobe/audit/element-meshes.mjs <dir>     -> <dir>/<typeId>.glb, <dir>/index.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../public");
const OUT = process.argv[2];
if (!OUT) throw new Error("usage: element-meshes.mjs <dir>");
fs.mkdirSync(OUT, { recursive: true });
// (the game's modules run here as in the browser: fetch reads public/)
const RealRequest = globalThis.Request;
globalThis.Request = class extends RealRequest {
  constructor(u, o) {
    super(typeof u === "string" ? new URL(u, "http://local/") : u, o);
  }
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (req) => {
  const u = new URL(typeof req === "string" ? req : req.url, "http://local/");
  if (u.host !== "local") return realFetch(req);
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  return fs.existsSync(f) ? new Response(fs.readFileSync(f), { status: 200 }) : new Response("", { status: 404 });
};
globalThis.ProgressEvent ??= class extends Event {
  constructor(t, o = {}) {
    super(t);
    Object.assign(this, o);
  }
};
performance.now = () => 0;

const THREE = await import("three");
const { createAvatar } = await import("../../../../public/js/meta/avatar.js");
const { applyEyes } = await import("../../../../public/js/meta/sendlings/look.js");
const { DRAWN, buildElementPiece, disposeTree } = await import("../../../../public/js/meta/sendlings/elementgear.js");
const { ELEMENTS } = await import("../../../../public/js/meta/sendlings/elements.js");
const MAN = JSON.parse(fs.readFileSync(path.join(PUB, "models/wardrobe/manifest.json"), "utf8")).items;
const LOOKS = JSON.parse(fs.readFileSync(path.join(PUB, "meta/sendling-looks.json"), "utf8"));
const SETS = [
  [0, 0],
  [9, 0],
  [9, 1],
];
// the GLB's node each attachment is (the Sendling's own: models/meta/sendling.glb)
const ATTACH = { body: "Attach_Body", back: "Attach_Back", hand: "Attach_Hand_R", handL: "Attach_Hand_L", pet: "Attach_Pet" };

const av = createAvatar({ shadows: false });
await av.ready;
await applyEyes(av, { eyeShape: LOOKS.eyeShape.bands.find((b) => b.name === "Classic").min, eyeColour: 50 });
av.root.updateMatrixWorld(true);
const visibleUp = (o) => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

const index = {};
for (const [id, it] of Object.entries(MAN)) {
  if (!it.element || !DRAWN.includes(it.slot)) continue;
  const e = ELEMENTS.findIndex((x) => x.id === it.element);
  const cuff = it.slot === "hand" || it.slot === "handLeft";
  const attachKey = cuff ? "body" : { body: "body", face: "body", eyes: "body", head: "body", back: "back", pet: "pet", feet: "body" }[it.slot];
  const space = av.attach[attachKey].matrixWorld.clone().invert(); // world -> its attachment's own space
  const parts = []; // { name, pos: Float32Array, idx: Uint32Array }
  for (const [tier, style] of SETS) {
    const built = buildElementPiece(av, { element: e, slot: it.slot, tier, style });
    av.hangObject("x", built.attach, built.obj);
    const roots = [av.hung.x, ...(av.hungParts?.x ?? [])];
    for (const r of roots) r.traverse((o) => o.onBeforeRender?.());
    av.root.updateMatrixWorld(true);
    for (const r of roots) {
      // what rides a limb: a greave its leg, a cuff its arm (each moves with it, as a sleeve does: clip.py)
      const limb = /_Leg_[LR]$/.exec(r.name)?.[0] ?? (cuff ? (built.attach === "hand" ? "_Arm_R" : "_Arm_L") : "");
      const walk = (o, seat) => {
        if (o.userData.fx || o.userData.give || !o.visible) return;
        const st = seat || Boolean(o.userData.seat);
        if (o.isMesh && visibleUp(o)) {
          const g = o.geometry, pos = g.attributes.position, n = o.isInstancedMesh ? o.count : 1;
          const m = new THREE.Matrix4(), inst = new THREE.Matrix4(), v = new THREE.Vector3();
          for (let k = 0; k < n; k++) {
            m.copy(space).multiply(o.matrixWorld);
            if (o.isInstancedMesh) o.getMatrixAt(k, inst), m.multiply(inst);
            const p = new Float32Array(pos.count * 3);
            for (let i = 0; i < pos.count; i++) v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray(p, i * 3);
            const idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: pos.count }, (_, i) => i);
            parts.push({ name: `el${id}_${parts.length}${st ? "_Seat" : ""}${limb}`, pos: p, idx });
          }
        }
        for (const c of o.children) walk(c, st);
      };
      walk(r, false);
    }
    av.unhang("x");
    disposeTree(built.obj);
  }
  const file = `${id}.glb`;
  fs.writeFileSync(path.join(OUT, file), glb(parts));
  index[id] = { name: it.name, slot: it.slot, attach: ATTACH[attachKey], group: cuff ? (it.slot === "hand" ? "handR" : "handL") : it.slot, file, parts: parts.length };
}
fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 1));
console.log(`${Object.keys(index).length} element pieces -> ${OUT}`);

/** A GLB of named meshes (positions and triangles only), each its own node at the origin. */
function glb(parts) {
  const chunks = [], views = [], accessors = [], meshes = [], nodes = [];
  let off = 0;
  const add = (arr, target) => {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target });
    chunks.push(b);
    off += b.length;
    const pad = (4 - (off % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad)), (off += pad);
    return views.length - 1;
  };
  for (const p of parts) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.pos.length; i++) (min[i % 3] = Math.min(min[i % 3], p.pos[i])), (max[i % 3] = Math.max(max[i % 3], p.pos[i]));
    accessors.push({ bufferView: add(p.pos, 34962), componentType: 5126, count: p.pos.length / 3, type: "VEC3", min, max });
    accessors.push({ bufferView: add(p.idx, 34963), componentType: 5125, count: p.idx.length, type: "SCALAR" });
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1 }] });
    nodes.push({ name: p.name, mesh: meshes.length - 1 });
  }
  const bin = Buffer.concat(chunks);
  const json = { asset: { version: "2.0", generator: "element-meshes.mjs" }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, accessors, bufferViews: views, buffers: [{ byteLength: bin.length }] };
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0), head.writeUInt32LE(2, 4), head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  jh.writeUInt32LE(js.length, 0), jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(bin.length, 0), bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, js, bh, bin]);
}
