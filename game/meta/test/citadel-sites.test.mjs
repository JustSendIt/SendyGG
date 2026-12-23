// The Sendlands' later sites (realm/citadel/geo.js laterSites, 2026-12-04): every earlier site, node, camp, village,
// waystone and road stays byte for byte where it was (saves, quests and the server key off their ids and positions);
// the new villages (three a region, two on the rim), a waystone in every village, a ruin and a watchtower in every
// region, the lairs, and the paths joining every village to the roads and its neighbours, flattened and bridged.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as G from "../../public/realm/citadel/geo.js";
import { heightAt } from "../../public/realm/citadel/terrain.js";
import { landArea, walkAt, crossingAt } from "../../public/realm/citadel/land.js";
import { lairOf } from "../../public/realm/citadel/monsters.js";

const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);
// what every list held before the later sites (sha256 of its JSON, taken from geo.js at 9300d06): [count, hash]
const BEFORE = {
  nodes: [2770, "3102d7c695ecf3bf28be5ce2"], beacons: [28, "9a0cd3b44f9fb7c5afdca2f7"], shrines: [13, "1735f1c7625eac7c58762c01"],
  bridges: [10, "f94eb6765249c8e387696735"], waystones: [13, "1c4b9b9e5b6649bd26efd6b3"], plots: [24, "8f8a1f9a719e13396673b491"],
  posts: [4, "355c2535c0784b4209574372"], merchants: [5, "92428681906f783e8fd23225"], camps: [88, "b6efd0f8c2a2f8bd3c61c40b"],
  villages: [20, "4b4c25980f9b4775a843b935"],
};

test("every earlier site, node, camp, village, waystone, span and road is byte for byte where it was", () => {
  for (const [kind, [n, hash]] of Object.entries(BEFORE)) {
    // (the villages have their names now: the rest of each is as it was; the later ones come after the first n)
    const list = G.SITES[kind].slice(0, n).map((s) => (kind === "villages" ? (({ name, ...rest }) => rest)(s) : s));
    assert.equal(list.length, n, `${kind}: the first ${n}`);
    assert.equal(sha(list), hash, `${kind}: as they were`);
  }
  for (const kind of ["nodes", "beacons", "shrines", "bridges", "plots", "posts", "merchants", "camps"]) assert.equal(G.SITES[kind].length, BEFORE[kind][0], `${kind}: none added`);
  assert.equal(sha(G.SPANS), "b99d6e868b2c4df326c40308", "the gorge's spans");
  assert.equal(sha(G.ROADS.slice(0, 6)), "1aebe2753130a3b923fbcb39", "the gate roads, the Circuit and the rim road");
  assert.ok(G.ROADS.slice(0, 6).every((R) => !R.path) && G.ROADS.slice(6).every((R) => R.path), "the paths come after the roads");
  // ids are one each, across every kind
  const ids = Object.values(G.SITES).flat().map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "every id is its own");
});

test("three villages a region in the first two rings, two on the rim, each named, far apart, off the roads and clear of nodes", () => {
  for (const R of G.REGIONS.filter((r) => r.ring)) {
    const mine = G.SITES.villages.filter((v) => v.region === R.id);
    assert.equal(mine.length, R.ring === 3 ? 2 : 3, `${R.id}'s villages`);
    assert.deepEqual(mine.map((v) => v.id), mine.map((_, k) => `${R.id}-village-${k + 1}`), `${R.id}'s village ids`);
  }
  for (const v of G.SITES.villages.slice(20)) {
    assert.ok(v.name && G.regionAt(v.x, v.y) === v.region, `${v.id}: named, in its region`);
    assert.ok(G.SITES.villages.every((u) => u === v || Math.hypot(u.x - v.x, u.y - v.y) >= 700), `${v.id}: 700 m from every other village`);
    assert.ok(G.mainRoadGap(v.x, v.y) > G.VILLAGE_R + 14, `${v.id}: off the roads`);
    assert.ok(G.SITES.nodes.every((s) => Math.hypot(s.x - v.x, s.y - v.y) > G.VILLAGE_R + 8), `${v.id}: no gathering spot in it`);
    assert.ok(G.SITES.camps.every((s) => Math.hypot(s.x - v.x, s.y - v.y) > 170), `${v.id}: no camp near it`);
  }
  assert.equal(new Set(G.SITES.villages.map((v) => v.name)).size, G.SITES.villages.length, "every village's name is its own");
});

test("a waystone in every village's square, after the thirteen there were, each where a hero can stand", () => {
  const later = G.SITES.waystones.slice(13);
  assert.equal(later.length, G.SITES.villages.length);
  for (const v of G.SITES.villages) {
    const w = later.find((x) => x.village === v.id);
    assert.ok(w, `${v.id} has its waystone`);
    assert.equal(w.id, `${v.id}-waystone`);
    assert.equal(w.region, v.region);
    assert.ok(Math.hypot(w.x - v.x, w.y - v.y) <= 10, `${w.id}: in the square`);
    assert.ok(walkAt(w.x, w.y), `${w.id}: open ground`);
  }
  // the server's travel finds them as it finds the first ones (game/meta/citadel.mjs travel: SITES.waystones by id)
  for (const w of later) assert.equal(G.SITE_BY_ID.get(w.id), w);
});

test("a ruin and a watchtower in every region, and every region's lair", () => {
  for (const R of G.REGIONS.filter((r) => r.ring)) {
    const ruin = G.SITE_BY_ID.get(`${R.id}-ruin`), tower = G.SITE_BY_ID.get(`${R.id}-tower`);
    for (const [s, room] of [[ruin, 20], [tower, 9]]) {
      assert.ok(s && s.name && G.regionAt(s.x, s.y) === R.id, `${R.id}: its ${room > 10 ? "ruin" : "tower"}`);
      assert.ok(walkAt(s.x, s.y) && G.roadGap(s.x, s.y) > room, `${s.id}: open ground, off the roads and paths`);
      assert.ok(G.SITES.nodes.every((n) => Math.hypot(n.x - s.x, n.y - s.y) > room + 4), `${s.id}: clear of gathering spots`);
      assert.ok(G.SITES.villages.every((v) => Math.hypot(v.x - s.x, v.y - s.y) > G.VILLAGE_R + 80), `${s.id}: away from the villages`);
    }
    assert.ok(Math.hypot(ruin.x - tower.x, ruin.y - tower.y) > 500, `${R.id}: its ruin and tower apart`);
    // the lair is the camp the boss walks from, as the server and the monsters find it
    assert.equal(G.LAIRS[R.id], lairOf(R.id).id, `${R.id}'s lair`);
    // (flattened: a lair's ring of art stands on level ground)
    const c = G.SITE_BY_ID.get(G.LAIRS[R.id]), h0 = heightAt(c.x, c.y);
    for (let a = 0; a < 6.28; a += 0.8) {
      const x = c.x + Math.cos(a) * 20, y = c.y + Math.sin(a) * 20;
      if (G.blockedAt(x, y) || G.waterAt(x, y)) continue; // (the Void's lair stands by a rift: no ground there at all)
      assert.ok(Math.abs(heightAt(x, y) - h0) < 0.05, `${c.id}: level to 20 m`);
    }
  }
});

test("the paths join every village to the roads, run clear of camps, sites and other villages, and are bridged where they ford", () => {
  const A = landArea();
  const P = G.PATHS;
  assert.ok(P.length >= G.SITES.villages.length, `${P.length} paths`);
  assert.equal(new Set(P.map((p) => p.id)).size, P.length, "one id each");
  // the network: every village reaches a road along the paths
  const toRoad = new Set(P.filter((p) => !G.SITE_BY_ID.get(p.to)).map((p) => p.from));
  const seen = new Set(toRoad), q = [...toRoad];
  while (q.length) { const v = q.pop(); for (const p of P) { const o = p.from === v ? p.to : p.to === v ? p.from : null; if (o && G.SITE_BY_ID.get(o) && !seen.has(o)) (seen.add(o), q.push(o)); } }
  for (const v of G.SITES.villages) assert.ok(seen.has(v.id), `${v.id} reaches a road`);
  for (const v of G.SITES.villages) assert.ok(P.filter((p) => p.from === v.id || p.to === v.id).length >= 1, `${v.id} has a path`);
  // each path: its ends at its village's square (and on its road), its stretches clear of what it mustn't cross
  const ends = (p) => [p.from, p.to].map((id) => G.SITE_BY_ID.get(id)).filter(Boolean);
  let fords = 0;
  for (const p of P) {
    const own = ends(p);
    assert.ok(Math.hypot(p.pts[0][0] - own[0].x, p.pts[0][1] - own[0].y) < 13, `${p.id} starts at its square`);
    if (!G.SITE_BY_ID.get(p.to)) assert.ok(G.mainRoadGap(...p.pts.at(-1)) < 0.5, `${p.id} ends on ${p.to}`);
    for (let s = 0; s < p.pts.length - 1; s++) {
      const [ax, ay] = p.pts[s], [bx, by] = p.pts[s + 1], L = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d <= L; d += 4) {
        const x = ax + ((bx - ax) * d) / L, y = ay + ((by - ay) * d) / L, home = own.some((v) => Math.hypot(x - v.x, y - v.y) < v.r + 12);
        assert.equal(G.blockedAt(x, y), null, `${p.id}: blocked at ${x.toFixed(0)},${y.toFixed(0)}`);
        const w = G.waterAt(x, y);
        if (w) { assert.equal(w, "river", `${p.id}: ${w} at ${x.toFixed(0)},${y.toFixed(0)}`); assert.ok(crossingAt(x, y), `${p.id}: a bridge over the river at ${x.toFixed(0)},${y.toFixed(0)}`); fords++; }
        if (home) continue;
        assert.ok(G.SITES.camps.every((c) => Math.hypot(c.x - x, c.y - y) > 30), `${p.id}: through a camp at ${x.toFixed(0)},${y.toFixed(0)}`);
        assert.ok(G.SITES.villages.every((v) => Math.hypot(v.x - x, v.y - y) > G.VILLAGE_R + 8), `${p.id}: through a village at ${x.toFixed(0)},${y.toFixed(0)}`);
        assert.ok([...G.SITES.posts, ...G.SITES.merchants].every((v) => Math.hypot(v.x - x, v.y - y) > 36), `${p.id}: through a post or a cart at ${x.toFixed(0)},${y.toFixed(0)}`);
      }
    }
  }
  assert.ok(A.crossings.some((c) => /^path:/.test(c.id)) === fords > 0, "the paths' fords have bridges");
});

test("a path is flattened across and drawn as a road: its ground level side to side, props kept off it", () => {
  let n = 0;
  for (const p of G.PATHS.filter((_, k) => k % 5 === 0)) {
    for (let s = 1; s < p.pts.length - 2; s += 3) {
      const [ax, ay] = p.pts[s], [bx, by] = p.pts[s + 1], L = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / L, ny = (bx - ax) / L, x = (ax + bx) / 2, y = (ay + by) / 2;
      // (away from where other carves lean on it: water's banks and valleys, the villages' own flats, the gorge's rims)
      if (G.waterAt(x, y) || G.SITES.villages.some((v) => Math.hypot(v.x - x, v.y - y) < G.VILLAGE_R + 60)) continue;
      if (G.RIVERS.some((R) => G.lineDist(x, y, R.pts) < R.w / 2 + 160) || G.LAKES.some((e) => ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 < 4)) continue;
      // (nor where it meets a road or another path: a crossing levels to both)
      if (G.mainRoadGap(x, y) < 24 || G.PATHS.some((q) => q !== p && G.lineDist(x, y, q.pts) < 24)) continue;
      const l = heightAt(x + nx * 1.5, y + ny * 1.5), r = heightAt(x - nx * 1.5, y - ny * 1.5);
      assert.ok(Math.abs(l - r) < 0.5, `${p.id}: ${Math.abs(l - r).toFixed(2)} m across at ${x.toFixed(0)},${y.toFixed(0)}`);
      assert.ok(G.roadAt(x, y) >= p.w, `${p.id}: a road at ${x.toFixed(0)},${y.toFixed(0)}`);
      n++;
    }
  }
  assert.ok(n > 40, `${n} looked at`);
});
