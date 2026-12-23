// The Quirk Hunt (public/js/meta/fun/quirk-hunt.js, quirk-place.js, quirks.mjs createQuirkHunt): one of each quirk on
// the main islands at its own spot, every spot clear of everything else placed there (with a margin), and a first find
// judged by the server from where the world socket last saw the player, paid once in game XP.
//
// The clearance is checked on the real islands (layout3d.json) against the buildings' largest footprints and their
// doorways, the door-side toys, every other quirk and the cat's nap spots, the paths, the shore, the Launchpad, the
// arrivals and the bridges' landings, the launch pads (sky.json), the NPCs' posts and strolls (npcs.json), the save
// crystals' spots, the present hunt's spots (presents.json) and the map finds (finds.json). The trees, bushes, rocks
// and lamps are drawn by the browser: quirk-place.js checks those on screen (metaQuirks.hunt.clash).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { real, clientUrl } from "./client-harness.mjs";
import { DUCK_HOPS, HUNT, HUNT_ALL_XP, HUNT_KINDS, HUNT_REACH, HUNT_XP, huntNear } from "../../public/js/meta/fun/quirk-hunt.js";
import { createQuirkHunt } from "../quirks.mjs";

real("engine/locations.js", "engine/art/layout.js", "meta/layout.js", "meta/road-surface.js", "meta/fun/quirk-place.js", "meta/fun/front-words.js", "meta/fun/quirk-hunt.js", "meta/fun/quirk-words.js");
const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const { buildLayout } = await import(clientUrl("meta/layout.js"));
const { LOCATIONS, REGIONS } = await import(clientUrl("engine/locations.js"));
const { MAP } = await import(clientUrl("engine/art/layout.js"));
const QP = await import(clientUrl("meta/fun/quirk-place.js"));
const { KIND_ORDER } = await import(clientUrl("meta/fun/quirk-words.js"));
const L = buildLayout(rd("../../public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS);
const MAIN = ["town", "forge", "kingdom", "valley", "frontier", "sendlings"];
const MARGIN = 1.5; // metres kept between a hunt quirk's footprint and anything else's, at the least

const sky = rd("../../public/meta/sky.json"), npcs = rd("../npcs.json").npcs;
const presents = rd("../presents.json").spots, finds = rd("../finds.json").finds.filter((f) => Number.isFinite(f.x));
const posts = [{ doors: true }, { doors: false }].flatMap((how) => QP.npcPosts(L, npcs, how));
// what planFor keeps clear (quirks.js) that's worked out from the layout alone, and the hunts' own spots, never served
const avoid = [
  ...QP.crystalCandidates(L).map((c) => ({ ...c, spot: true, cat: "crystal" })),
  ...sky.pads.list.map((p) => ({ x: p.p[0], z: p.p[2], r: sky.pads.r + 7, cat: "pad" })),
  ...npcs.flatMap((n) => (L.places.get(n.home?.near) && !n.home?.sea ? [{ ...QP.doorway(L.places.get(n.home.near)), r: 10, cat: "npcDoor" }] : [])),
  ...posts.map((o) => ({ x: o.x, z: o.z, r: QP.NPC_WANDER + QP.NPC_BODY, cat: "npc" })),
  ...presents.map((s) => ({ x: s.x, z: s.z, r: 3, cat: "present" })),
  ...finds.map((f) => ({ x: f.x, z: f.z, r: 3, cat: "find" })),
];
const plan = QP.planQuirks(L, avoid, null, { spots: HUNT, duck: DUCK_HOPS });

const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
/** How far (x, z) is from a landmark's largest footprint (its model fits fit * 2 + 2.4 across: world.js swapIn). */
const boxDist = (p, x, z) => {
  const c = Math.cos(p.ry), s = Math.sin(p.ry), dx = x - p.x, dz = z - p.z, h = p.fit + 1.2;
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - h), Math.max(0, Math.abs(dx * s + dz * c) - h));
};
/** Every footprint a hunt quirk stands on: its spot, the zipline's other tower, the ground in front a kind needs, Quackers' hops. */
const EXTRA = { selfie: [[0, 3.6, 1.0]], gong: [[0, 2.2, 1.0]] }; // (quirk-place.js EXTRA)
const huntParts = [
  ...HUNT.filter((x) => x.region).flatMap((x) => {
    const c = Math.cos(x.ry), s = Math.sin(x.ry);
    return [
      { id: x.kind, region: x.region, x: x.x, z: x.z, r: QP.SIZE[x.kind], flat: QP.FLAT.has(x.kind) },
      ...(x.b ? [{ id: `${x.kind}:b`, region: x.region, x: x.b.x, z: x.b.z, r: QP.SIZE.zip }] : []),
      ...(EXTRA[x.kind] ?? []).map(([dx, dz, r]) => ({ id: `${x.kind}:front`, region: x.region, x: x.x + dx * c + dz * s, z: x.z - dx * s + dz * c, r })),
    ];
  }),
  ...DUCK_HOPS.map((d) => ({ id: `duck:${d.region}`, region: d.region, x: d.x, z: d.z, r: QP.SIZE.duck })),
];

test("quirk hunt: one of each quirk kind, each on a main island; Quackers hops one spot an island; a hint for each", () => {
  assert.deepEqual([...HUNT_KINDS].sort(), [...KIND_ORDER].sort(), "every kind of quirk, once");
  assert.equal(new Set(HUNT_KINDS).size, HUNT_KINDS.length);
  for (const x of HUNT) {
    assert.ok(x.hint && x.hint.length > 20 && x.hint.length < 140, `${x.kind}: a hint`);
    if (x.kind === "duck") continue;
    assert.ok(MAIN.includes(x.region), `${x.kind} on a main island`);
    assert.equal(L.islandAt(x.x, x.z), x.region, `${x.kind} stands on ${x.region}`);
  }
  assert.deepEqual(DUCK_HOPS.map((d) => d.region).sort(), [...MAIN].sort(), "one hop on each island");
  for (const d of DUCK_HOPS) assert.equal(L.islandAt(d.x, d.z), d.region);
  // the world plans no random quirk on the main islands now: only the hunt's and the door-side toys
  const scattered = plan.quirks.filter((q) => !q.front);
  assert.deepEqual(scattered.map((q) => q.kind).sort(), HUNT.filter((x) => x.region).map((x) => x.kind).sort());
  assert.ok(scattered.every((q) => q.hunt && q.id === `${q.kind}.${q.region}.0`));
  assert.equal(plan.duckSpots.length, DUCK_HOPS.length);
  assert.deepEqual(plan.frontMissing, [], "every building's door-side toys still fit");
});

test("quirk hunt: every hunt quirk's footprint is clear of everything else placed, with a margin", () => {
  assert.deepEqual(plan.huntClash, [], "quirk-place.js finds nothing in a hunt spot's way");
  const others = [
    ...plan.quirks.filter((q) => q.front).map((q) => ({ id: q.id, x: q.x, z: q.z, r: QP.SIZE[q.kind] })),
    ...plan.quirks.filter((q) => q.kind === "cat").flatMap((q) => q.naps.slice(1).map((n, i) => ({ id: `nap${i}`, x: n.x, z: n.z, r: 0.6 }))),
  ];
  const bad = [];
  const check = (what, ok) => ok || bad.push(what);
  for (const a of huntParts) {
    const tag = `${a.id} (${a.x}, ${a.z})`;
    for (const b of [...huntParts.filter((b) => b !== a && b.id.split(":")[0] !== a.id.split(":")[0]), ...others]) check(`${tag} on ${b.id}`, Math.hypot(a.x - b.x, a.z - b.z) >= a.r + b.r + MARGIN);
    for (const p of L.places.values()) {
      check(`${tag} on the building ${p.id}`, boxDist(p, a.x, a.z) >= a.r + 0.5);
      const d = QP.doorway(p, 2.6);
      check(`${tag} in ${p.id}'s doorway`, Math.hypot(d.x - a.x, d.z - a.z) >= a.r + 3);
    }
    for (const segs of Object.values(L.roads)) for (const [ax, az, bx, bz] of segs) check(`${tag} on a path`, segDist(a.x, a.z, ax, az, bx, bz) >= a.r + (a.flat ? 1.5 : 2));
    check(`${tag} at the shore`, L.field(a.region, a.x, a.z) <= -(a.r + 1));
    for (const o of posts) check(`${tag} in an NPC's stroll`, Math.hypot(o.x - a.x, o.z - a.z) >= QP.NPC_WANDER + QP.NPC_BODY + a.r);
    for (const c of QP.crystalCandidates(L)) check(`${tag} on a save crystal's spot`, Math.hypot(c.x - a.x, c.z - a.z) >= c.r + a.r);
    for (const s of [...presents, ...finds]) check(`${tag} on a hunt's spot (${s.x}, ${s.z})`, Math.hypot(s.x - a.x, s.z - a.z) >= a.r + 3);
    for (const p of sky.pads.list) check(`${tag} on the launch pad ${p.id}`, Math.hypot(p.p[0] - a.x, p.p[2] - a.z) >= sky.pads.r + a.r + 3);
    check(`${tag} on the Launchpad`, Math.hypot(L.launchpad.x - a.x, L.launchpad.z - a.z) >= L.launchpad.r + a.r + 3);
    for (const v of Object.values(L.arrivals)) check(`${tag} at an arrival`, Math.hypot(v.x - a.x, v.z - a.z) >= a.r + 4);
    for (const b of L.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) check(`${tag} at a bridge`, Math.hypot(ex - a.x, ez - a.z) >= a.r + 7);
  }
  // the zipline's rider: over its island all the way, clear of every building and every other quirk under the cable
  const zip = HUNT.find((x) => x.kind === "zip");
  for (let i = 0; i <= 40; i++) {
    const x = zip.x + ((zip.b.x - zip.x) * i) / 40, z = zip.z + ((zip.b.z - zip.z) * i) / 40;
    check(`the zipline's cable over the sea at ${i}/40`, L.islandAt(x, z) === zip.region);
    for (const p of L.places.values()) check(`the zipline's cable through ${p.id}`, boxDist(p, x, z) >= 1.2);
  }
  for (const o of [...others, ...huntParts.filter((p) => !p.id.startsWith("zip"))]) check(`${o.id} under the zipline`, segDist(o.x, o.z, zip.x, zip.z, zip.b.x, zip.b.z) >= o.r + 1.5);
  assert.deepEqual(bad, []);
});

test("quirk hunt: the server takes a first find only where the world saw you, once a Send ID, in game XP; the last pays the badge's bonus", () => {
  const db = new DatabaseSync(":memory:");
  let at = null, t = 1_000;
  const paid = [];
  const H = createQuirkHunt({ db, where: () => at, clock: () => (t += 1000), score: (a, kind) => (paid.push([a, kind]), kind === "quirkFind" ? 25 : 150) });
  const hodl = HUNT.find((x) => x.kind === "hodl");
  assert.deepEqual(H.find(7, "nope"), { unknown: true });
  assert.deepEqual(H.find(7, "hodl"), { notHere: true, d: null }, "the world socket hasn't seen you");
  at = { region: "town", p: [hodl.x + HUNT_REACH + 5, 0.4, hodl.z] };
  assert.equal(H.find(7, "hodl").notHere, true, "too far");
  at = { region: "town", p: [hodl.x + HUNT_REACH - 1, 0.4, hodl.z] };
  assert.deepEqual(H.find(7, "hodl"), { kind: "hodl", xp: HUNT_XP, bonus: 0, n: 1, total: HUNT_KINDS.length, uxp: 25 });
  assert.deepEqual(paid, [[7, "quirkFind"]], "Universe XP toward the level (xp.mjs)");
  assert.deepEqual(H.find(7, "hodl"), { already: true }, "once");
  assert.deepEqual(H.found(8), [], "another Send ID's are its own");
  // the zipline anywhere along its cable, Quackers at any hop, the cat and the ball with room to roam
  const zip = HUNT.find((x) => x.kind === "zip");
  assert.ok(huntNear("zip", (zip.x + zip.b.x) / 2, (zip.z + zip.b.z) / 2));
  for (const d of DUCK_HOPS) assert.ok(huntNear("duck", d.x + 3, d.z));
  const cat = HUNT.find((x) => x.kind === "cat");
  assert.ok(huntNear("cat", cat.x + 30, cat.z) && !huntNear("cat", cat.x + 45, cat.z));
  // every one, then the bonus with the last
  let last = null;
  for (const x of HUNT) {
    const p = x.kind === "duck" ? DUCK_HOPS[0] : x;
    at = { region: x.region ?? p.region, p: [p.x, 0.5, p.z] };
    last = H.find(7, x.kind);
  }
  assert.deepEqual(last, { kind: HUNT.at(-1).kind, xp: HUNT_XP, bonus: HUNT_ALL_XP, n: HUNT_KINDS.length, total: HUNT_KINDS.length, uxp: 175 });
  assert.deepEqual(paid.at(-1), [7, "huntComplete"]);
  assert.equal(H.found(7).length, HUNT_KINDS.length);
  assert.equal(H.hunters(), 1);
});
