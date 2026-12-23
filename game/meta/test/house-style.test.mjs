// One house style for every room in every world (the owner, 2026-12-11: "make sure all buildings have interiors that
// are similar in branding and style to the rest of the interiors"): the Universe's buildings and the ski lodges
// (rooms-in.js), the Sendlands' rooms (land/rooms-3d.js) and the Kingdom's (realm/areas/art.js) take their finishes from
// one table (rooms-finish.js), and the lands' walls, ceilings and floors are dressed by one shell (land/house-shell.js)
// with the kit's own marks: a wainscot, white trim, gilt fillets, lime stars, crystal lights; no pink, no purple.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { FINISH } from "../../public/js/meta/rooms-finish.js";
import { CRYSTAL, GILT, LIME, OUT, dressWall, houseFloor, lampLight, lantern, pendant } from "../../public/js/meta/land/house-shell.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => readFileSync(path.join(GAME, f), "utf8");
const hex = (c) => (c[0] === "=" ? c.slice(1) : c);

test("house style: every room in every world takes a finish from the one table", () => {
  for (const f of ["rooms-in.js", "land/house-shell.js"]) assert.match(read(`public/js/meta/${f}`), /import \{ FINISH \} from "\.\.?\/rooms-finish\.js"/);
  const dir = "public/js/meta/land/rooms";
  let pockets = 0;
  for (const f of readdirSync(path.join(GAME, dir))) {
    const m = /^ {2}look: (\{[^}]*\})/m.exec(read(`${dir}/${f}`));
    if (!m) continue; // (the open rooms, out in the town: no walls)
    const finish = /^\{ finish: "(\w+)" \}$/.exec(m[1])?.[1];
    assert.ok(finish && FINISH[finish], `${f}: its look is one of the house's finishes (${m[1]})`);
    pockets++;
  }
  assert.equal(pockets, 8);
  assert.match(read("public/js/meta/land/rooms-3d.js"), /roomShell\(k, art\.look\)/);
  assert.match(read("public/js/meta/land/room-shell.js"), /dressWall\(dress/);
  assert.match(read("public/realm/areas/art.js"), /dressWall\(put/);
});

test("house style: the lands' shell keeps to its wall, its gaps clear, in the house's colours", () => {
  const puts = [], put = (kind, prim, color, x, y, z, sx, sy, sz, rx = 0, ry = 0) => puts.push({ kind, prim, color, x, y, z, sx, sy, sz, rx, ry });
  for (const finish of Object.keys(FINISH)) {
    puts.length = 0;
    dressWall(put, { x: 3, z: 5, ry: Math.PI / 2, len: 12, H: 7, finish, high: 1.5, band: 4.6, gaps: [[-1.6, 1.6]] });
    assert.ok(puts.length > 40);
    const c = new THREE.Color(), H = {};
    for (const p of puts) {
      // (facing +x: how far out it comes; along z from its middle)
      const out = p.x - 3, u = 5 - p.z, deep = p.prim === "box" ? p.sz / 2 : 0.06;
      assert.ok(out + deep <= (p.y > 6 ? 0.26 : OUT + 0.03) && out >= 0, `${finish}: ${p.prim} at ${p.y.toFixed(2)} m stands ${(out + deep).toFixed(2)} m out`);
      if (p.y < 1.6) assert.ok(u + p.sx / 2 <= -1.6 + 1e-6 || u - p.sx / 2 >= 1.6 - 1e-6, `${finish}: the doorway is clear`);
      c.set(hex(p.color)).getHSL(H);
      assert.ok(!(H.s > 0.25 && H.h > 0.8 && H.h < 0.97), `${finish}: no pink (${p.color})`);
    }
    for (const col of [GILT, LIME]) assert.ok(puts.some((p) => p.color === col), `${finish}: ${col}`);
    houseFloor(put, { x0: -5, x1: 5, z0: 0, z1: 9, finish });
    for (const p of puts.filter((q) => q.prim === "box" && q.sy < 0.02)) assert.ok(p.y + p.sy / 2 <= 0.02, "nothing of the floor is raised");
  }
  puts.length = 0;
  lantern(put, 0, 0, 7), pendant(put, 2, 2, 7);
  assert.ok(puts.some((p) => p.color === CRYSTAL && p.kind === "glow"));
  assert.ok(Math.min(...puts.map((p) => p.y - (p.sy ?? p.sx))) > 4.5, "the lights hang well over your head");
});

test("house style: a room's lamps light it the same at any hour, and nobody's aura washes its walls", () => {
  const lit = (sky, hi, ki) => {
    const L = { hemi: new THREE.HemisphereLight(sky, sky, hi), key: new THREE.DirectionalLight(sky, ki), fill: new THREE.DirectionalLight("#6fc8ff", 0.5), sunBack: new THREE.DirectionalLight("#ff5ab8", 0.5) };
    lampLight(L);
    return Object.values(L).map((l) => [l.color.getHexString(), l.intensity]);
  };
  const noon = lit("#e2eaff", 1.5, 3.3), midnight = lit("#5f7cb4", 0.5, 0.85);
  for (const i of [0, 1]) assert.deepEqual(midnight[i], noon[i]);
  assert.equal(midnight[3][1], 0, "no magenta rim indoors");
  const w = read("public/js/meta/world.js");
  assert.match(w, /api\.landRooms\?\.light\?\.\(LIGHTS\);[^\n]*\n\s*eng\.render\(dt\);/, "after the sky's lights, just before the frame is drawn");
  assert.match(w, /lamplit = \(\) => Boolean\(api\.lamplit \|\| api\.landRooms\?\.inside\?\.\(\)\)/);
  assert.match(w, /\(lamplit\(\) \? 0 : darkness\(\)\)/);
  assert.match(read("public/js/meta/land/realm-install.js"), /meta\.lamplit = Boolean\(F\.INDOOR\)/);
});
