// Send Royale's buildings as boxes (royale/map.js): each landmark's tile (the paving it stands on, up to its door's
// sill) and its body (everything in the walking band, 0.85–6 m, back from its door's plane), measured from its model
// the way world.js's bandBox does in the page, so the page and the match server (which loads no models) collide alike.
//
//   node game/tools/royale-shells.mjs [--check]
//     writes public/models/meta/royale-shells.json; --check fails if the file isn't what it would write.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { solidOf } from "./room-fit.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(GAME, "public/models/meta/royale-shells.json");
const r2 = (v) => Math.round(v * 100) / 100;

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
    const dz = door?.[2] ?? L[key].door?.[1] ?? mid[3], sill = door?.[1] ?? 0.46;
    out[key] = {
      tile: Number.isFinite(lo[0]) ? [...lo.map(r2), r2(Math.min(0.5, sill))] : null,
      body: Number.isFinite(mid[0]) ? [r2(mid[0]), r2(mid[1]), r2(mid[2]), r2(Math.min(mid[3], dz - 0.25))] : null,
      top: r2(top),
      door: [r2(door?.[0] ?? L[key].door?.[0] ?? 0), r2(dz)],
    };
  }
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
