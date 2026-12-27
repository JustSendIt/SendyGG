// Send Royale's buildings as boxes (royale/map.js): each landmark's tile (the paving it stands on, up to its door's
// sill) and its body (everything in the walking band, 0.85–6 m, back from its door's plane), measured from its model
// the way world.js's bandBox does in the page, so the page and the match server (which loads no models) collide alike.
// And its roof: how high the model stands over each cell (a meter or so) of the ground it covers, for whoever flies over it
// or comes down on it (map.js roofOf reads it).
//
//   node game/tools/royale-shells.mjs [--check]
//     writes public/models/meta/royale-shells.json; --check fails if the file isn't what it would write.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { solidOf } from "./room-fit.mjs";
import { ROOF } from "../public/js/meta/royale/map.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(GAME, "public/models/meta/royale-shells.json");
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * The roof over `body`, as a grid laid on it (n cells across it, m deep) and carried on `out` cells past it on every side
 * (eaves, balconies, a tower wider at its head): { n, m, out, top: a row of characters each, a cell's height in ROOF.unit m }.
 * A cell is as high as its surface where it's nearly at its highest (a third of it higher: a mast's tip holds nobody).
 */
function roofOf(tris, [bx0, bx1, bz0, bz1]) {
  const n = Math.max(1, Math.round(bx1 - bx0)), m = Math.max(1, Math.round(bz1 - bz0)), out = 2, cw = (bx1 - bx0) / n, cd = (bz1 - bz0) / m;
  const K = 5, W = (n + 2 * out) * K, D = (m + 2 * out) * K, x0 = bx0 - out * cw, z0 = bz0 - out * cd, sx = cw / K, sz = cd / K;
  const Y = new Float32Array(W * D);
  // the highest surface over each of a cell's K × K points
  for (const [a, b, c] of tris) {
    const den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - x0) / sx - 0.5)), i1 = Math.min(W - 1, Math.floor((Math.max(a[0], b[0], c[0]) - x0) / sx - 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(a[2], b[2], c[2]) - z0) / sz - 0.5)), j1 = Math.min(D - 1, Math.floor((Math.max(a[2], b[2], c[2]) - z0) / sz - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * sx, z = z0 + (j + 0.5) * sz;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / den, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / den;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      Y[j * W + i] = Math.max(Y[j * W + i], u * a[1] + v * b[1] + (1 - u - v) * c[1]);
    }
  }
  const top = [];
  for (let j = 0; j < m + 2 * out; j++) {
    let row = "";
    for (let i = 0; i < n + 2 * out; i++) {
      const s = [];
      for (let q = 0; q < K; q++) for (let p = 0; p < K; p++) s.push(Y[(j * K + q) * W + i * K + p]);
      s.sort((p, q) => q - p);
      row += ROOF.code[Math.min(ROOF.code.length - 1, Math.round(s[Math.floor((K * K) / 3)] / ROOF.unit))];
    }
    top.push(row);
  }
  return { n, m, out, top };
}

export function shells() {
  const L = JSON.parse(readFileSync(path.join(GAME, "public/models/meta/manifest.json"), "utf8")).landmarks;
  const out = {};
  for (const key of Object.keys(L).sort()) {
    const { tris, door } = solidOf(L[key].file, { all: true });
    const lo = [Infinity, -Infinity, Infinity, -Infinity], mid = [Infinity, -Infinity, Infinity, -Infinity];
    let top = 0;
    for (const t of tris) for (const [x, y, z] of t) {
      top = Math.max(top, y);
      const b = y >= -1 && y <= 0.85 ? lo : y >= 0.85 && y <= 6 ? mid : null;
      if (b) (b[0] = Math.min(b[0], x)), (b[1] = Math.max(b[1], x)), (b[2] = Math.min(b[2], z)), (b[3] = Math.max(b[3], z));
    }
    const body = Number.isFinite(mid[0]);
    const dz = door?.[2] ?? L[key].door?.[1] ?? mid[3], sill = door?.[1] ?? 0.46;
    out[key] = {
      tile: Number.isFinite(lo[0]) ? [...lo.map(r2), r2(Math.min(0.5, sill))] : null,
      body: body ? [r2(mid[0]), r2(mid[1]), r2(mid[2]), r2(Math.min(mid[3], dz - 0.25))] : null,
      top: r2(top),
      door: [r2(door?.[0] ?? L[key].door?.[0] ?? 0), r2(dz)],
    };
  }
  for (const [key, S] of Object.entries(out)) if (S.body) S.roof = roofOf(solidOf(L[key].file, { all: true }).tris, S.body);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(shells()) + "\n";
  if (process.argv.includes("--check")) {
    const now = (() => { try { return readFileSync(OUT, "utf8"); } catch { return ""; } })();
    if (now !== text) (console.error("royale-shells.json is out of date: node game/tools/royale-shells.mjs"), process.exit(1));
    console.log("royale-shells.json is up to date");
  } else writeFileSync(OUT, text), console.log("wrote", path.relative(GAME, OUT), Object.keys(JSON.parse(text)).length, "buildings");
}
