// Sendy's Present Hunt on foot, in both worlds (meta/presents.json and its Sendy Universe twins,
// public/meta/universe-twins.json from tools/universe-twins.mjs): every day's present on the islands stands on real
// ground, clear of every building's walls as world.js builds them, of the pads, portals and the hunt's quirks, and a
// player can walk to it from where they arrive; and the server opens it for someone standing by either spot.
// The mountain days are shared by both worlds (no twin) and ski.test.mjs keeps them clear.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLayout } from "../../public/js/meta/layout.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { MAP } from "../../public/js/engine/art/layout.js";
import { DUCK_HOPS, HUNT } from "../../public/js/meta/fun/quirk-hunt.js";
import { bodyGap, locationsOf } from "../../tools/universe-twins.mjs";
import { ground, walkGrid } from "../../tools/walk-grid.mjs";
import { createPresents } from "../presents.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => JSON.parse(readFileSync(path.join(GAME, rel), "utf8"));
const { LOCATIONS, REGIONS } = locationsOf();
const play = buildLayout(read("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS);
const uni = buildSpiral(read("public/meta/universe3d.json"), LOCATIONS);
const doc = read("meta/presents.json"), tw = read("public/meta/universe-twins.json"), sky = read("public/meta/sky.json");

// what a present keeps clear of in each world: a pad or a portal you'd step on, a quirk you'd press E on
const KEEP = {
  play: [
    ...sky.pads.list.map((p) => ({ what: `sky pad ${p.id}`, x: p.p[0], z: p.p[2], r: sky.pads.r + 1 })),
    ...(play.launchpad?.pad === false ? [] : [{ what: "the Launchpad", x: play.launchpad.x, z: play.launchpad.z, r: play.launchpad.r - 3 }]),
    ...HUNT.filter((h) => Number.isFinite(h.x)).map((h) => ({ what: `the ${h.kind} quirk`, x: h.x, z: h.z, r: 3 })),
    ...DUCK_HOPS.map((h) => ({ what: `Quackers' ${h.region} hop`, x: h.x, z: h.z, r: 3 })),
  ],
  uni: [
    ...Object.entries(tw.pads ?? {}).map(([id, p]) => ({ what: `sky pad ${id}`, x: p[0], z: p[2], r: sky.pads.r + 1 })),
    ...Object.entries(tw.launch ?? {}).map(([id, l]) => ({ what: `${id}'s launch pad`, x: l.p[0], z: l.p[2], r: 5 })),
    ...uni.portals.filter((p) => !p.deck).map((p) => ({ what: `portal ${p.id}`, x: p.x, z: p.z, r: (p.r ?? 2.6) + 1 })),
    ...Object.entries(tw.hunt ?? {}).map(([k, h]) => ({ what: `the ${k} quirk`, x: h.x, z: h.z, r: 3 })),
    ...(tw.duck ?? []).map((h) => ({ what: `Quackers' ${h.region} hop`, x: h.x, z: h.z, r: 3 })),
  ],
};
const rOf = (x, z) => Math.hypot(x - 12, z + 4); // (from the islands' middle)
const island = doc.spots.filter((s) => rOf(s.x, s.z) < 240);

for (const [world, L] of [["play", play], ["uni", uni]]) {
  test(`presents on foot (${world === "play" ? "the Playground" : "Sendy Universe"}): on the ground, clear of walls, pads and quirks, and walkable to`, () => {
    const walk = walkGrid(L);
    assert.ok(walk.starts >= 3, "the arrivals stand on open ground");
    assert.ok(island.length >= 15, "the island days");
    for (const s of island) {
      const at = world === "play" ? [s.x, s.y, s.z] : tw.presents[s.day];
      assert.ok(at, `day ${s.day}: a spot in this world`);
      const [x, , z] = at, day = `day ${s.day} (${s.where}) at ${x}, ${z}`;
      assert.ok(ground(L, x, z), `${day}: on the ground`);
      for (const p of L.places.values()) assert.ok(bodyGap(p, x, z) >= 0.8, `${day}: inside ${p.name}'s walls`);
      if (L.palace) assert.ok(Math.hypot(x - L.palace.x, z - L.palace.z) > L.palace.tiers[0][0] + 1, `${day}: under the palace`);
      for (const k of KEEP[world]) assert.ok(Math.hypot(k.x - x, k.z - z) >= k.r, `${day}: on ${k.what}`);
      for (const o of island) {
        const b = o.day !== s.day && (world === "play" ? [o.x, o.y, o.z] : tw.presents[o.day]);
        if (b) assert.ok(Math.hypot(b[0] - x, b[2] - z) > 6, `${day}: on top of day ${o.day}'s`);
      }
      assert.ok(walk.reach(x, z, 2), `${day}: no way to walk up to it`);
    }
  });
}

test("presents: the mountain days are shared by both worlds, and every island day has its Sendy Universe twin", () => {
  for (const s of doc.spots) {
    if (rOf(s.x, s.z) < 240) assert.ok(tw.presents[s.day], `day ${s.day}: a twin`);
    else assert.equal(tw.presents[s.day], undefined, `day ${s.day}: off the islands, one spot for both`);
  }
});

test("presents: the server opens each day's for someone standing by it in either world, and not from across the street", async () => {
  const START = 1_796_083_200, DAY = 86_400_000;
  let at = null;
  const pieces = new Map(Array.from({ length: 25 }, (_, i) => [303 + i, { name: `piece ${i + 1}`, tier: 1 }]));
  const chain = {
    has: () => true,
    deployed: async () => true,
    async view(fn) {
      if (fn === "presentsHunt") return { hunt: 1n, start: BigInt(START), dayCount: 25n, day: 0n, pool: [...pieces.keys()].map(BigInt), opened: 0n, openers: 0n };
      if (fn === "presentsOf") return { mask: 0n, got: Array(25).fill(0n) };
      throw new Error(fn);
    },
    send: async () => "0xhash",
  };
  const P = createPresents({ chain, where: () => at, doc, pieces, twins: tw.presents, clock: () => START * 1000 + 24 * DAY + 3_600_000, random: () => 0 });
  let account = 100;
  for (const s of doc.spots) {
    const spots = [[s.x, s.y, s.z], tw.presents[s.day]].filter(Boolean);
    for (const [x, y, z] of spots) {
      at = { region: "x", p: [x + 2, y, z - 1.5] };
      const r = await P.open(++account, s.day);
      assert.equal(r.day, s.day, `day ${s.day} at ${x}, ${z}`);
      at = { region: "x", p: [x + 12, y, z] };
      if (!spots.some(([u, , w]) => Math.hypot(x + 12 - u, z - w) <= doc.reach)) await assert.rejects(P.open(++account, s.day), /walk right up/, `day ${s.day}: 12 m off`);
    }
  }
});
