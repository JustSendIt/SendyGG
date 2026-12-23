/**
 * The showcases' castles walked as the player walks (tools/kit-walk.mjs: a 0.42 m body that steps up 0.55 m at most,
 * no jumping): from the spawn through every quest step's room in order and back to the courtyard, each leg a short
 * walk; every room reachable from where you arrive; rooms side by side opening into each other by their side doors.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalise } from "../../public/js/kit/format.js";
import { ROOM_REFS } from "../../public/js/kit/catalogue.js";
import { walker } from "../../tools/kit-walk.mjs";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "kit");
const LEG = 45; // m: the longest walk from one step to the next
/** Whether (x, z) is within a room's walls (castle.js ROOM: 14 × 12 m). */
const inside = (o, x, z) => {
  const a = (o.ry * Math.PI) / 180, dx = x - o.x, dz = z - o.z;
  return Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) < 7 && Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) < 6;
};

for (const slug of ["robinhood", "arbitrum"]) {
  test(`kit rooms ${slug}: the quest walked room to room from the spawn, in order, and back to the courtyard`, async () => {
    const { doc } = normalise(JSON.parse(readFileSync(path.join(DIR, `${slug}.json`), "utf8")));
    const w = await walker(doc);
    const spawn = { x: doc.spawn.x, y: 0, z: doc.spawn.z };
    let here = spawn;
    for (const s of doc.loop.steps) {
      const spot = w.spotOf(s.target);
      const r = w.route(here, spot, doc.npcs.some((n) => n.id === s.target) ? 2.5 : 1.2);
      assert.ok(r.ok, `${s.id} (${s.target}): ${r.why}`);
      assert.ok(r.length <= LEG, `${s.id} (${s.target}) is ${r.length.toFixed(0)} m from the step before`);
      const end = r.path.at(-1);
      here = { x: end[0], y: end[1], z: end[2] };
    }
    assert.ok(w.route(here, spawn, 2).ok, "the way back to the courtyard");
    // every room, from the spawn
    for (const o of doc.objects.filter((x) => ROOM_REFS.includes(x.ref))) assert.ok(w.route(spawn, w.spotOf(o.id)).ok, `${o.id} can't be walked to`);
  });

  test(`kit rooms ${slug}: rooms side by side open into each other`, async () => {
    const { doc } = normalise(JSON.parse(readFileSync(path.join(DIR, `${slug}.json`), "utf8")));
    const w = await walker(doc);
    const rooms = doc.objects.filter((x) => ROOM_REFS.includes(x.ref));
    let pairs = 0;
    for (const a of rooms)
      for (const b of rooms) {
        if (a.id >= b.id || a.ry !== b.ry || a.y !== b.y || Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - 14) > 0.1) continue;
        pairs++;
        // from one to the other without leaving them: through their side doors
        const r = w.route(w.spotOf(a.id), w.spotOf(b.id), 1.2, (x, z) => inside(a, x, z) || inside(b, x, z));
        assert.ok(r.ok, `${a.id} → ${b.id}: ${r.why}`);
      }
    assert.ok(pairs >= 8, `${pairs} pairs of rooms side by side`);
  });
}
