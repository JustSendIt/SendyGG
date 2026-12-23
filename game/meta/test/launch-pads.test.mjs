// Sendy Universe's own launch pads (the owner, 2026-12-06: "add multiple launch pads around the new map, one in every
// other district"; tools/universe-twins.mjs launchPadsOf → universe-twins.json `launch`): one in every other district,
// each on its own district's level ground just out from its gateway, clear of every collider, building, door, street,
// portal, NPC, quirk, find, tree, lily pad and line, with open sky over it all the way up; the server lets a launch
// from each through (pads.mjs) and nowhere else, and the client draws each as the Playground's are (twins.js skyFor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { segDist } from "../../public/js/meta/layout.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { buildPalace } from "../../public/js/meta/palace.js";
import { cloudsOf } from "../../public/js/meta/cloudsky.js";
import { GONDOLAS, mountainsOf, skyPortOf } from "../../public/js/meta/ski/resort.js";
import { bridgesOf, deckPieces, groundOf } from "../../public/js/meta/sports/bridges.js";
import { keepOutsOf, planLilies } from "../../public/js/meta/sea/lilyplan.js";
import { stadiumsOf } from "../../public/js/meta/sports/stadiums.js";
import { COURSE } from "../../public/js/meta/jetski/course.js";
import { BEACH } from "../../public/js/meta/terrain.js";
import * as QP from "../../public/js/meta/fun/quirk-place.js";
import { LAUNCH_CLEAR, LAUNCH_DISTRICTS, locationsOf } from "../../tools/universe-twins.mjs";
import { LAUNCH_RISE, createLaunchPads } from "../pads.mjs";

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const SKY = rd("../../public/meta/sky.json"), T = rd("../../public/meta/universe-twins.json"), NPCS = rd("../npcs.json").npcs;
const L = buildSpiral(rd("../../public/meta/universe3d.json"), locationsOf().LOCATIONS);
const R = SKY.pads.r, PADS = Object.entries(T.launch);
const twinPads = Object.values(T.pads).map(([x, , z]) => ({ x, z }));

test("launch pads (Sendy Universe): four of its own, one in every other district round the palace", () => {
  assert.deepEqual(PADS.map(([id]) => id), LAUNCH_DISTRICTS);
  const order = L.districts.map((d) => d.id);
  const at = LAUNCH_DISTRICTS.map((id) => order.indexOf(id));
  assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i - at[k - 1] === 2)), `every other district (${at})`);
  for (const [id, q] of PADS) {
    assert.equal(q.region, id);
    assert.match(q.name, /launch pad$/);
    assert.equal(q.p[1], SKY.pads.y, "its top as high as the Playground's pads'");
  }
  // spread round: each a quarter of the way round from the next (give or take its district's width)
  const bearing = ([, q]) => ((Math.atan2(q.p[0] - L.center[0], -(q.p[2] - L.center[1])) * 180) / Math.PI + 360) % 360;
  const bs = PADS.map(bearing).sort((a, b) => a - b);
  for (let k = 0; k < bs.length; k++) {
    const gap = (bs[(k + 1) % bs.length] - bs[k] + 360) % 360;
    assert.ok(gap > 60 && gap < 120, `${gap.toFixed(0)}° to the next pad`);
  }
});

test("launch pads (Sendy Universe): each on its own district's level ground by its gateway, clear of its buildings, doors, streets, portals, NPCs, quirks, spots and trees", () => {
  const posts = [{ doors: true }, { doors: false }].flatMap((how) => QP.npcPosts(L, NPCS, how));
  const hunt = [...Object.entries(T.hunt).map(([kind, h]) => ({ ...h, rad: QP.SIZE[kind] ?? 1.5 })), ...T.duck.map((d) => ({ ...d, rad: QP.SIZE.duck }))];
  const spots = [...Object.values(T.presents), ...Object.values(T.finds)].filter(([, y]) => y > -25).map(([x, , z]) => ({ x, z }));
  const trees = Object.values(T.trees);
  for (const [id, q] of PADS) {
    const [x, , z] = q.p, D = L.districts.find((d) => d.id === id);
    assert.equal(L.islandAt(x, z), id, `${id}: on its own ground`);
    for (let a = 0; a < 16; a++) {
      const px = x + Math.cos((a / 16) * Math.PI * 2) * (R + 1), pz = z + Math.sin((a / 16) * Math.PI * 2) * (R + 1);
      assert.ok(Math.abs(L.groundAt(px, pz)) < 1e-6 && L.islandAt(px, pz) === id, `${id}: level ground all round it`);
    }
    assert.ok(L.landAt(x, z) < -(R + LAUNCH_CLEAR.shore) + 1e-6, `${id}: well off the shore`);
    // (by its gateway: the open ground is out past the buildings nearest the palace)
    assert.ok(Math.hypot(x - D.gateway.x, z - D.gateway.z) < 120, `${id}: by its gateway, where you come in`);
    for (const p of L.places.values()) {
      assert.ok(Math.hypot(p.x - x, p.z - z) >= p.fit + R + LAUNCH_CLEAR.building - 1e-6, `${id}: clear of ${p.id}`);
      assert.ok(Math.hypot(p.front.x - x, p.front.z - z) >= R + LAUNCH_CLEAR.door - 1e-6, `${id}: clear of ${p.id}'s door`);
    }
    for (const g of Object.values(L.roads).flat()) assert.ok(segDist(x, z, g[0], g[1], g[2], g[3]) >= R + LAUNCH_CLEAR.street - 1e-6, `${id}: beside the street, not on it`);
    for (const pt of [...L.portals.filter((o) => !o.deck), ...Object.values(L.arrivals), ...Object.values(L.arrivals).map((a) => a.ring).filter(Boolean)]) assert.ok(Math.hypot(pt.x - x, pt.z - z) >= R + LAUNCH_CLEAR.portal - 1e-6, `${id}: clear of a portal or arrival`);
    for (const o of posts) assert.ok(Math.hypot(o.x - x, o.z - z) >= QP.NPC_WANDER + QP.NPC_BODY + R, `${id}: clear of ${o.id}'s stroll`);
    for (const h of hunt) assert.ok(Math.hypot(h.x - x, h.z - z) >= R + 7 + h.rad, `${id}: clear of a Quirk Hunt spot`); // (quirks.js keeps quirks r + 7 off a pad)
    for (const s of spots) assert.ok(Math.hypot(s.x - x, s.z - z) >= R + 4 - 1e-6, `${id}: clear of a present's or a find's spot`);
    for (const t of trees) assert.ok(Math.hypot(t.x - x, t.z - z) >= R + 8, `${id}: clear of a tree that stands on its own spot`);
    for (const t of twinPads) assert.ok(Math.hypot(t.x - x, t.z - z) >= 60, `${id}: a way from the Playground's pads' twins`);
    for (const [o, r] of PADS) if (o !== id) assert.ok(Math.hypot(r.p[0] - x, r.p[2] - z) >= LAUNCH_CLEAR.pads, `${id}: a way from ${o}'s pad`);
  }
});

test("launch pads (Sendy Universe): nothing over them all the way up: no collider, no gondola line, no bridge, no cloud", () => {
  const B = bridgesOf(groundOf(L), L.stadiums);
  const C = createColliders(L);
  for (const p of L.places.values()) if (!p.palace) C.circle({ x: p.x, z: p.z, r: p.fit * 0.7, y0: -1, y1: 40 });
  buildPalace(new THREE.Group(), L, C, {});
  for (const b of B) for (const d of deckPieces(b)) C.deck({ ...d, width: b.width, arch: 0 });
  const M = mountainsOf(SKY), port = skyPortOf(L, M.plaza.gondola);
  const v = new THREE.Vector3();
  /** The first height (m) up the column at (x, z) where something solid is in the way of a body 0.5 m round, or null. */
  const blocked = (x, z) => {
    for (let y = 0.6; y < SKY.pads.top + 40; y += 2) if (C.push(v.set(x, y, z), 0.5, y, y + 2)) return y;
    return null;
  };
  // (the checks themselves: they find a building, and the Deck over the palace's middle)
  const forge = L.places.get("forge");
  assert.ok(blocked(forge.x, forge.z) !== null && C.ground(forge.x, forge.z, 1e4, 0.55, true) > 30, "the sweep finds a building");
  assert.ok(C.ground(L.palace.x + 12, L.palace.z, 1e4, 0.55, true) > 140, "and the Deck");
  const doc = { ...SKY, pads: { ...SKY.pads, list: [...SKY.pads.list.map((q) => (T.pads[q.id] ? { ...q, p: T.pads[q.id] } : q)), ...PADS.map(([id, q]) => ({ id: `u:${id}`, p: q.p }))] } };
  const clouds = cloudsOf(doc);
  for (const [id, q] of PADS) {
    const [x, , z] = q.p;
    // straight up from all over its top to past where the launch ends (sky.json pads.top): nothing in the way
    for (const [dx, dz] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [R * 0.7, R * 0.7], [-R * 0.7, -R * 0.7]]) {
      assert.equal(blocked(x + dx, z + dz), null, `${id}: something in its column at ${dx},${dz}`);
      assert.ok(C.ground(x + dx, z + dz, 1e4, 0.55, true) < 0.5, `${id}: a roof or deck over it`);
    }
    // the Sky Gondolas' lines (out from the Deck to every ski area) and the stadium bridges pass well off it
    for (const G of GONDOLAS) {
      const dk = M.areas.find((a) => a.id === G.area).spots.gondola;
      assert.ok(segDist(x, z, port.x, port.z, dk.x, dk.z) >= LAUNCH_CLEAR.line, `${id}: under the ${G.area} gondola line`);
    }
    for (const b of B) assert.ok(segDist(x, z, b.ax, b.az, b.bx, b.bz) >= LAUNCH_CLEAR.bridge, `${id}: by the ${b.id} bridge`);
    // the clouds part round its column (cloudsky.js padClear), as round the Playground's
    assert.equal(clouds.padClear(x, z), 0, `${id}: clouds over it`);
    // and the stadiums, the jet ski course and the Sky Circuit are out at sea
    for (const s of stadiumsOf(L)) assert.ok(Math.hypot(x - s.at[0], z - s.at[1]) > s.R + 60, `${id}: by ${s.name}`);
  }
  // nor a lily pad (they float off the shore)
  const lilies = planLilies(L, { keepOut: keepOutsOf({ stadiums: stadiumsOf(L), course: COURSE, beach: BEACH }) });
  for (const [id, q] of PADS) for (const p of lilies.pads) assert.ok(Math.hypot(p.x - q.p[0], p.z - q.p[2]) > 50, `${id}: by a lily pad`);
});

test("launch pads (Sendy Universe): the server lets a launch from each through after the countdown, and nowhere else", () => {
  const pads = createLaunchPads({ sky: { doc: SKY }, twins: T.pads, own: T.launch });
  for (const [id, q] of PADS) {
    const [x, y, z] = q.p;
    assert.equal(pads.padAt([x, y, z])?.id, `u:${id}`);
    // stood on it through the dwell: the next move up may climb at launch speed
    const pl = {};
    pads.seen(pl, [x, y, z], 0);
    assert.equal(pads.lift(pl, [x, y, z], [x, y + 8, z], 1000), 0, `${id}: not before the countdown's end`);
    pads.seen(pl, [x, y, z], 1000);
    assert.equal(pads.lift(pl, [x, y, z], [x, y + 8, z], SKY.pads.dwell * 1000), LAUNCH_RISE, `${id}: the launch`);
    assert.equal(pads.lift(pl, [x, y + 8, z], [x, y + 200, z], SKY.pads.dwell * 1000 + 2000), LAUNCH_RISE, `${id}: on up`);
    // 20 m off it, standing there as long: no launch
    const off = {};
    pads.seen(off, [x + 20, 0, z], 0);
    pads.seen(off, [x + 20, 0, z], 5000);
    assert.equal(pads.lift(off, [x + 20, 0, z], [x + 20, 8, z], 5000), 0, `${id}: no launch beside it`);
  }
  // the Playground's own pads and their twins still launch
  for (const q of SKY.pads.list) assert.equal(pads.padAt(q.p)?.id, q.id);
  for (const [id, p] of Object.entries(T.pads)) assert.equal(pads.padAt(p)?.id, `u:${id}`);
});

test("launch pads (Sendy Universe): the client lists them with the twins, by the server's ids, and the Playground keeps its own", async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => T });
  const { skyFor } = await import("../../public/js/meta/twins.js");
  const doc = await skyFor(L, SKY);
  assert.deepEqual(doc.pads.list.map((q) => q.id), [...SKY.pads.list.map((q) => q.id), ...LAUNCH_DISTRICTS.map((id) => `u:${id}`)]);
  for (const [id, q] of PADS) assert.deepEqual(doc.pads.list.find((x) => x.id === `u:${id}`).p, q.p);
  for (const q of SKY.pads.list) assert.deepEqual(doc.pads.list.find((x) => x.id === q.id).p, T.pads[q.id]);
  assert.equal(await skyFor({ kind: "islands" }, SKY), SKY, "the Playground's sky as it is");
  const src = readFileSync(new URL("../index.mjs", import.meta.url), "utf8");
  assert.match(src, /createLaunchPads\(\{ sky, twins: twins\.pads, own: twins\.launch \}\)/, "the server knows them");
  assert.match(src, /padHints/, "the district's NPCs mention their pad");
});
