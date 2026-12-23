// An arena map's plan as a PNG (a look from above, for laying maps out): node game/tools/arena-plan.mjs <id> <out.png> [px/m]
// Boxes shaded by their top (darker is taller), posts as dots, the walk graph's main part as faint green (a cell nobody
// can reach shows red), side 0's spawns blue, side 1's red, free-for-all grey, sites A/B yellow/orange rings, flags
// white squares, hills cyan rings, bases as big dots.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { buildArena } from "../public/js/meta/royale/arena-map.js";
import { ARENAS } from "../public/js/meta/royale/arenas/index.js";

const [id, out, pxArg] = process.argv.slice(2);
const def = ARENAS[id];
if (!def) throw new Error(`no arena "${id}" (${Object.keys(ARENAS).join(", ")})`);
const A = buildArena(def), PX = Number(pxArg) || 6, [W, D] = A.size, w = Math.ceil(W * PX), h = Math.ceil(D * PX);
const img = Buffer.alloc(w * h * 3, 0);
const put = (x, y, [r, g, b], a = 1) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 3; img[i] = img[i] * (1 - a) + r * a; img[i + 1] = img[i + 1] * (1 - a) + g * a; img[i + 2] = img[i + 2] * (1 - a) + b * a; };
for (let i = 0; i < w * h; i++) img.set([226, 214, 186], i * 3);
const t0 = Date.now(), nav = A.nav(), navMs = Date.now() - t0;
const main = 1; // (nav.parts: 1 on the main floor)
for (const n of nav.nodes) for (let y = Math.round((n.z - 0.5) * PX); y < (n.z + 0.5) * PX; y++) for (let x = Math.round((n.x - 0.5) * PX); x < (n.x + 0.5) * PX; x++) put(x, y, nav.parts[nav.nodes.indexOf(n)] === main ? [120, 200, 110] : [220, 60, 60], n.y > 0.1 ? 0.12 : 0.18);
const boxes = [...A.solids].sort((a, b) => a.y1 - b.y1);
for (const o of boxes) {
  const s = Math.max(0, 200 - o.y1 * 22), edge = [s * 0.5, s * 0.5, s * 0.55];
  for (let y = Math.round(o.minZ * PX); y < Math.round(o.maxZ * PX); y++) for (let x = Math.round(o.minX * PX); x < Math.round(o.maxX * PX); x++) {
    const border = y === Math.round(o.minZ * PX) || x === Math.round(o.minX * PX);
    put(x, y, border ? edge : [s, s * 0.97, s * 0.92], o.y0 > 2.2 ? 0.35 : 1);
  }
}
const disc = (cx, cz, r, c, ring = false) => { for (let y = Math.round((cz - r) * PX); y <= (cz + r) * PX; y++) for (let x = Math.round((cx - r) * PX); x <= (cx + r) * PX; x++) { const d = Math.hypot(x / PX - cx, y / PX - cz); if (ring ? Math.abs(d - r) < 1.5 / PX : d <= r) put(x, y, c); } };
for (const p of A.posts) disc(p.x, p.z, Math.max(p.r, 0.25), [60, 50, 40]);
for (const [x, z] of A.spawns[0]) disc(x, z, 0.6, [40, 90, 230]);
for (const [x, z] of A.spawns[1]) disc(x, z, 0.6, [220, 50, 40]);
for (const [x, z] of A.spawns.ffa) disc(x, z, 0.45, [90, 90, 90]);
for (const [k, s] of Object.entries(A.sites)) disc(s.x, s.z, s.r, k === "A" ? [240, 200, 20] : [250, 120, 20], true);
for (const s of Object.values(A.flags)) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) put(Math.round(s.x * PX) + x, Math.round(s.z * PX) + y, [255, 255, 255]);
for (const s of A.hills) disc(s.x, s.z, s.r, [40, 200, 220], true);
for (const [k, s] of Object.entries(A.bases)) disc(s.x, s.z, 1.2, k === "0" ? [40, 90, 230] : [220, 50, 40], true);
// PNG
const raw = Buffer.alloc((w * 3 + 1) * h);
for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; img.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
const unreached = nav.nodes.filter((n, i) => nav.parts[i] !== main && (n.y < 0.1 || (n.y <= 1.5 && A.boxesNear(n.x, n.z).some((o) => Math.abs(o.y1 - n.y) < 0.02 && (o.maxX - o.minX) * (o.maxZ - o.minZ) >= 40 && n.x >= o.minX && n.x <= o.maxX && n.z >= o.minZ && n.z <= o.maxZ)))).length; // (the ground, or a platform's floor)
// every spawn on open ground, on the main walkable part
const badSpawns = [...A.spawns[0], ...A.spawns[1], ...A.spawns.ffa].filter(([x, z]) => { const y = A.standAt(x, z), k = nav.nearest(x, y, z); return A.solidAt(x, y + 0.9, z, 0.4) || A.postAt(x, y + 0.9, z, 0.4) || k < 0 || nav.parts[k] !== main || Math.hypot(nav.nodes[k].x - x, nav.nodes[k].z - z) > 1.2; });
if (badSpawns.length) console.log(`BAD SPAWNS: ${JSON.stringify(badSpawns.map(([x, z]) => [x - A.center[0], z - A.center[1]]))}`);
console.log(`${def.id}: ${A.solids.length} boxes, ${A.posts.length} posts, nav ${nav.nodes.length} nodes in ${navMs} ms, ground cells out of reach: ${unreached}; spawns ${A.spawns[0].length}/${A.spawns[1].length}/${A.spawns.ffa.length}, sites ${Object.keys(A.sites)}, flags ${Object.keys(A.flags)}, hills ${A.hills.length}, bases ${Object.keys(A.bases)}`);
