// Where the quirks stand (public/js/meta/fun/quirk-place.js): planned from the layout alone, the same on every screen.
// These run it on a small made-up island: the NPCs' posts worked out as social/npcs.js does, the zipline's rider kept
// out of tree crowns, and the second pass that fits the quirks the first couldn't, without moving any it placed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CROWNS, FILL, FILL_FLAT, NPC_WANDER, PLAN, SIZE, ZIP_HANG, ZIP_SAG, ZIP_TOP, crownInWay, npcPosts, planPrint, planQuirks } from "../../public/js/meta/fun/quirk-place.js";

/** A round island of radius R at the origin (region "town"), a road across it, and the places given. */
function island({ R = 60, places = [], roads = [[-50, 0, 50, 0]] } = {}) {
  const field = (r, x, z) => (r === "town" ? Math.hypot(x, z) - R : 99);
  return {
    regionIds: ["town"],
    islands: { town: { x0: -R, z0: -R, w: 2 * R, h: 2 * R, res: 1 } },
    field,
    islandAt: (x, z) => (field("town", x, z) < 0 ? "town" : null),
    roads: { town: roads },
    places: new Map(places.map((p) => [p.id, { region: "town", ry: 0, fit: 4, ...p }])),
    launchpad: { x: 900, z: 900, r: 5, spawn: { ry: Math.PI } },
    arrivals: {},
    bridges: [],
  };
}
/** Runs fn with PLAN.town set to plan (the module's own table), then puts it back. */
function withPlan(plan, fn) {
  const was = PLAN.town;
  PLAN.town = plan;
  try {
    return fn();
  } finally {
    PLAN.town = was;
  }
}

test("quirk-place: the NPCs' posts are found as npcs.js finds them: beside the door, off the roads, apart", () => {
  const L = island({ places: [{ id: "hall", x: -20, z: 20, ry: 0 }, { id: "shop", x: 22, z: 22, ry: Math.PI / 2 }] });
  const npcs = [
    { id: "a", home: { near: "hall", region: "town" } },
    { id: "b", home: { near: "hall", region: "town" } },
    { id: "fish", home: { near: "hall", region: "town", sea: true } },
    { id: "c", home: { near: "shop", region: "town" } },
  ];
  const posts = npcPosts(L, npcs);
  assert.deepEqual(posts.map((p) => p.id), ["a", "b", "c"], "sea NPCs swim elsewhere");
  const hall = L.places.get("hall");
  // a: the first try, 0.85 rad round from the door, fit + 4.2 out
  assert.ok(Math.abs(posts[0].x - (hall.x + Math.sin(0.85) * 8.2)) < 1e-9 && Math.abs(posts[0].z - (hall.z + Math.cos(0.85) * 8.2)) < 1e-9);
  // b: kept a stroll apart from a (2 × 3.2 + 1.5 m)
  assert.ok(Math.hypot(posts[1].x - posts[0].x, posts[1].z - posts[0].z) >= 7.9);
  for (const p of posts) {
    assert.equal(L.islandAt(p.x, p.z), "town");
    assert.ok(Math.abs(p.z) >= 2.6 + 1.4, "off the road");
  }
  // without the doorstep rule a post may sit nearer the door; both answers are what planFor keeps clear
  const loose = npcPosts(L, npcs, { doors: false });
  assert.equal(loose.length, 3);
});

test("quirk-place: a tree's crown in a zipline rider's way is found, one above or beside the rider isn't", () => {
  const tree = (x, z, s = 1) => ({ x, z, slabs: CROWNS.tree.map(([y0, y1, r]) => [y0 * s, y1 * s, r * s]) });
  // the cable from (0, 0) to (40, 0): its rider hangs ZIP_HANG under it, lowest mid-way
  assert.ok(crownInWay(tree(20, 2), 0, 0, 40, 0), "a crown right under the middle of the cable");
  assert.ok(!crownInWay(tree(20, 6), 0, 0, 40, 0), "a crown well beside it");
  assert.ok(!crownInWay({ x: 20, z: 0.5, slabs: [[ZIP_TOP + 1, ZIP_TOP + 3, 2]] }, 0, 0, 40, 0), "something above the trolley");
  assert.ok(!crownInWay({ x: 20, z: 0.5, slabs: [[0, ZIP_TOP - ZIP_SAG - ZIP_HANG - 0.5, 2]] }, 0, 0, 40, 0), "a bush under the rider's feet");
  assert.ok(crownInWay({ x: 20, z: 0.5, slabs: [[0, ZIP_TOP - ZIP_SAG - ZIP_HANG + 0.2, 0.4]] }, 0, 0, 40, 0), "a post up to the rider's feet");
});

test("quirk-place: a zipline is planned clear of the trees' crowns", () => {
  const L = island({ R: 70, roads: [] });
  // a grove: trees every 7 m on a grid, leaving one clear lane down the middle
  const avoid = [];
  for (let x = -63; x <= 63; x += 7)
    for (let z = -63; z <= 63; z += 7) {
      if (Math.hypot(x, z) > 66 || Math.abs(z) < 6) continue;
      avoid.push({ x, z, r: 1.8, tall: true, slabs: CROWNS.tree.map(([y0, y1, r]) => [y0, y1, r]) });
    }
  const plan = withPlan({ zip: 1 }, () => planQuirks(L, avoid));
  const zip = plan.quirks.find((q) => q.kind === "zip");
  assert.ok(zip, "a zipline fits down the lane");
  for (const t of avoid) assert.ok(!crownInWay(t, zip.x, zip.z, zip.b.x, zip.b.z), `clear of the tree at ${t.x}, ${t.z}`);
});

test("quirk-place: the quirks keep clear of the NPCs' strolls", () => {
  const L = island({ R: 40, roads: [], places: [{ id: "hall", x: 0, z: 0, ry: 0, fit: 3 }] });
  const posts = npcPosts(L, [{ id: "a", home: { near: "hall", region: "town" } }]);
  const avoid = posts.map((p) => ({ x: p.x, z: p.z, r: NPC_WANDER + 0.7 }));
  const plan = withPlan({ hodl: 3, cat: 2, rock: 3 }, () => planQuirks(L, avoid));
  assert.ok(plan.quirks.length > 0);
  for (const q of plan.quirks) for (const p of posts) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) >= NPC_WANDER + 0.7 + SIZE[q.kind] - 1e-9, q.id);
});

test("quirk-place: a second, looser pass fits what the first couldn't and moves nothing the first placed", () => {
  // a small island: the first pass fits a few Disco Floors, the second squeezes in more (nearer each other and the edge)
  const L = island({ R: 14, roads: [] });
  const strict = withPlan({ disco: 1 }, () => planQuirks(L, []));
  const both = withPlan({ disco: 6 }, () => planQuirks(L, []));
  const first = both.quirks.filter((q) => !q.snug), second = both.quirks.filter((q) => q.snug);
  assert.ok(second.length > 0, "the second pass placed some");
  assert.deepEqual([first[0].x, first[0].z], [strict.quirks[0].x, strict.quirks[0].z], "the first pass's first quirk stands where it did");
  for (const a of both.quirks)
    for (const b of both.quirks) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= SIZE.disco * 2 + Math.min(FILL.gap, 4.5) - 1e-9, `${a.id} and ${b.id} apart`);
  // the same ground plans the same quirks, every time (every screen agrees)
  assert.equal(planPrint(withPlan({ disco: 6 }, () => planQuirks(L, []))), planPrint(both));
});

test("quirk-place: npcPosts keeps to social/npcs.js's own numbers (a change there must come here too)", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../../public/js/meta/social/npcs.js", import.meta.url), "utf8");
  const mine = await readFile(new URL("../../public/js/meta/fun/quirk-place.js", import.meta.url), "utf8");
  const wander = Number(/const WANDER = ([\d.]+)/.exec(src)?.[1]);
  const pick = /d = ([\d.]+) \+ Math\.random\(\) \* WANDER/.exec(src);
  assert.equal(Number(pick?.[1]) + wander, NPC_WANDER, "how far an NPC strolls from its post");
  const offs = /for \(const off of (\[[^\]]+\])\)/.exec(src)?.[1];
  assert.ok(offs && mine.includes(`NPC_OFFS = ${offs}`), "the angles tried round the home place");
  const extras = /for \(const extra of (\[[^\]]+\])\)/.exec(src)?.[1];
  assert.ok(extras && mine.includes(`for (const extra of ${extras})`), "the steps further out");
  for (const rule of ["p.fit + 2.6 + r", "(3.6 + r)", "onRoad(x, z, 2.6 + r)", "(lp.r + 3 + r)", "(3.2 + r)", "(7 + r)", "(WANDER * 2 + 1.5)", "blocked(x, z, 1.4, n)", "rad = pl.fit + 4.2", "rad = lp.r + 4.5"])
    assert.ok(src.includes(rule), `npcs.js still says ${rule}`);
});

test("quirk-place: a floor that still won't fit may cover a spot a save crystal only might take; nothing else may", () => {
  const L = island({ R: 12, roads: [] });
  // the middle of a small island is the only room for a Disco Floor, and a crystal might stand there
  const avoid = [{ x: 0, z: 0, r: 6, spot: true }];
  const disco = withPlan({ disco: 1 }, () => planQuirks(L, avoid)).quirks;
  assert.equal(disco.length, 1);
  assert.equal(disco[0].snug, true);
  assert.equal(FILL_FLAT.spots, false);
  // a Selfie Spot isn't a floor: it keeps clear of the spot as ever
  const selfie = withPlan({ hodl: 1 }, () => planQuirks(L, [{ x: 0, z: 0, r: 9.5, spot: true }])).quirks;
  assert.equal(selfie.length, 0);
});
