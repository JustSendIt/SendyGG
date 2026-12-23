// Send Royale's shared rules (public/js/meta/royale/rules.js, arsenal.js, trace.js): the page and the server read the
// same zone, rocket, guns and bullet traces, so these are held here once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueOf, createIsland } from "../../public/js/meta/royale/map.js";
import { ROYALE, ZONE, matchPlan, rocketAt, zoneAt } from "../../public/js/meta/royale/rules.js";
import { GUNS, GUN_IDS, ITEMS, chestLoot, damageAt, shotGap, spotLoot } from "../../public/js/meta/royale/arsenal.js";
import { bodyHit, worldOf } from "../../public/js/meta/royale/trace.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));

test("royale rules: the zone closes in circles that never poke out of the last, all inside the match's 30 minutes", () => {
  for (const seed of [1, 2, 3, 12345]) {
    const map = createIsland(seed, CAT), plan = matchPlan(seed, map);
    assert.deepEqual(plan, matchPlan(seed, createIsland(seed, CAT)), "the same from the same seed");
    const Z = plan.zone;
    for (let k = 1; k < Z.length; k++) assert.ok(Math.hypot(Z[k].x - Z[k - 1].x, Z[k].z - Z[k - 1].z) + Z[k].r <= Z[k - 1].r + 1e-6, `seed ${seed}: circle ${k} inside ${k - 1}`);
    assert.ok(Z.at(-1).t1 * 1000 <= ROYALE.matchMs, `seed ${seed}: closed by ${Z.at(-1).t1} s`);
    assert.ok(map.landAt(Z.at(-1).x, Z.at(-1).z), "it ends on land");
    // between the phases it moves smoothly, and outside the zone is outside the circle
    let last = zoneAt(plan, 0);
    for (let t = 1; t < Z.at(-1).t1; t += 1) {
      const z = zoneAt(plan, t);
      assert.ok(z.r <= last.r + 1e-6 && Math.hypot(z.x - last.x, z.z - last.z) < 40, `t ${t}`);
      last = z;
    }
    assert.ok(ZONE.first > 60, "a minute and more on the ground before the first circle shows");
  }
});

test("royale rules: the rocket crosses the island; the jump window opens over land and closes before it leaves", () => {
  const map = createIsland(7, CAT), plan = matchPlan(7, map), R = plan.rocket;
  assert.ok(R.ms > 40_000 && R.ms < 90_000);
  const a = rocketAt(plan, (R.ms * R.jumpFrom) / 1000 + 0.01), b = rocketAt(plan, (R.ms * R.jumpTo) / 1000 - 0.01);
  assert.ok(a.over && b.over && !rocketAt(plan, 1).over && rocketAt(plan, R.ms / 1000 + 1).gone);
  const [cx, cz] = map.center;
  assert.ok(Math.hypot(a.x - cx, a.z - cz) < 1800 && Math.hypot(b.x - cx, b.z - cz) < 1800, "the window is over the island");
});

test("royale arsenal: every gun's numbers are sane; damage falls off with range and grows with rarity; the loot rolls the same from a seed", () => {
  assert.ok(GUN_IDS.length >= 20);
  for (const [id, G] of Object.entries(GUNS)) {
    assert.ok(G.name && !/\b(AK|AWP|Glock|M4|MP5|Desert Eagle|Uzi)\b/i.test(G.name), `${id}: our own name (${G.name})`);
    assert.ok(G.dmg > 0 && G.rpm > 0 && G.mag > 0 && G.reload > 0, id);
    const near = damageAt(G, 0, 5), far = damageAt(G, 0, 250);
    assert.ok(far <= near, `${id}: falls off`);
    assert.ok(damageAt(G, 4, 5) > near, `${id}: a legendary hits harder`);
    assert.ok(damageAt(G, 0, 5, true) >= near, `${id}: a headshot hits harder`);
    assert.ok(shotGap(G) > 0.03, id);
  }
  // an assault rifle needs several hits to finish a full 200 (no one-shots but the big guns at a head)
  const hits = Math.ceil(200 / damageAt(GUNS.assault, 0, 20));
  assert.ok(hits >= 6 && hits <= 10, `${hits} rifle hits`);
  assert.ok(Object.keys(ITEMS).includes("jetpack"));
  assert.deepEqual(spotLoot(5, 3), spotLoot(5, 3));
  assert.deepEqual(chestLoot(5, 3, true), chestLoot(5, 3, true));
  assert.ok(chestLoot(5, 3, true).some((x) => x.kind === "gun"), "a hub chest always holds a gun");
});

test("royale trace: a shot stops at walls and the ground, and hits a head or a body where it stands", () => {
  const map = createIsland(12345, CAT), W = worldOf(map);
  const b = map.buildings[0], y = b.y + 1.2;
  // from 30 m out, straight at the building's front beside its door: a wall
  const c = Math.cos(b.ry), s = Math.sin(b.ry), lx = b.body[0] + 0.8;
  const o = { x: b.x + lx * c + 30 * s, y, z: b.z - lx * s + 30 * c }, d = { x: -s, y: 0, z: -c };
  const hit = W.ray(o, d, 60);
  assert.equal(hit.what, "wall");
  assert.ok(Math.abs(hit.t - (30 - b.body[3])) < 1.5, `${hit.t} (its front ${30 - b.body[3]} m off)`);
  // straight down: the ground
  assert.equal(W.ray({ x: map.center[0], y: 400, z: map.center[1] }, { x: 0, y: -1, z: 0 }, 900).what, "ground");
  // a body 10 m ahead: chest, head, and a miss beside it
  const p = { x: 10, y: 0, z: 0 };
  assert.equal(bodyHit({ x: 0, y: 1.0, z: 0 }, { x: 1, y: 0, z: 0 }, 50, p)?.head, false);
  assert.equal(bodyHit({ x: 0, y: 1.42, z: 0 }, { x: 1, y: 0, z: 0 }, 50, p)?.head, true);
  assert.equal(bodyHit({ x: 0, y: 1.0, z: 2 }, { x: 1, y: 0, z: 0 }, 50, p), null);
});
