// The Crystal Palace's Grand Stair and its new face (the owner, 2026-12-06: "Make a big spiral stair case around the
// crystal palace ... and make the crystal palace be more realistic and intricate like it was created by God himself
// bringing a palace into the world that touches the heavens"): a stair you can walk up and down from the palace's
// foot to the Ascension Deck, at any pace, railed so you can't walk off it (but onto each terrace it lands on, its
// balconies and the Deck), never trapping you under it, clear of the palace and the Sky Port's cabins; its foot on
// level ground; and a palace whose tallest spire rises through the clouds past space's line, nothing up there to stand on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { STAIR, palaceFace, stairPath, terraceRings, tierTop } from "../../public/js/meta/palace-stair.js";
import { buildPalace } from "../../public/js/meta/palace.js";
import { AREAS, GONDOLAS } from "../../public/js/meta/ski/resort.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const JSON3 = JSON.parse(readFileSync(path.join(GAME, "public/meta/universe3d.json"), "utf8"));
const L = buildSpiral(JSON3, locationsOf().LOCATIONS);
const P = L.palace, S = P.stair, D = P.deck;
const C = createColliders(L);
const root = new THREE.Group();
const palace = buildPalace(root, L, C, {});
const wrap = (b) => ((((b % 360) + 540) % 360) - 180);
const bearingOf = (x, z) => (Math.atan2(x - P.x, -(z - P.z)) * 180) / Math.PI;

/** Walks the stair's line `off` m to its inner side (−: outer), every `step` m, up (or down), along a smooth line
 *  (each point's sideways the mean of its two lengths'): the floor under you each step must be within a step up (0.55)
 *  or a little drop of where you were. Returns where you ended up and the worst step. */
function walk(off, { down = false, step = 0.3 } = {}) {
  const N = S.pts.map((p, i) => {
    const a = S.segs[Math.max(0, i - 1)], b = S.segs[Math.min(S.segs.length - 1, i)], nx = a.nx + b.nx, nz = a.nz + b.nz, k = Math.hypot(nx, nz);
    return { x: p.x + (nx / k) * off, z: p.z + (nz / k) * off, leg: p.leg };
  });
  const line = down ? [...N].reverse() : N;
  let foot = down ? D.y : 0, worst = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], c = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / step));
    for (let j = 0; j <= n; j++) {
      const t = j / n, x = a.x + (c.x - a.x) * t, z = a.z + (c.z - a.z) * t;
      const g = C.ground(x, z, foot, 0.55), d = g - foot;
      if (!(d <= 0.55 && d >= -0.65)) return { foot, fail: { x, z, foot, g, leg: c.leg } };
      worst = Math.max(worst, Math.abs(d));
      foot = g;
    }
  }
  return { foot, worst };
}

test("palace stair: from level ground at the palace's foot round and up to the Ascension Deck, twice round", () => {
  const first = S.pts[0], last = S.pts.at(-1);
  assert.equal(first.y, 0);
  assert.equal(last.y, D.y);
  for (let a = 0; a < 360; a += 30) assert.equal(L.groundAt(S.foot.x + Math.sin(a) * S.foot.r, S.foot.z + Math.cos(a) * S.foot.r), 0, "its foot on level ground");
  const turns = (S.legs.at(-1).b1 - S.legs[0].b0) / 360;
  assert.ok(turns > 1.8 && turns < 2.5, `${turns.toFixed(2)} turns`);
  for (const l of S.legs) if (l.kind === "flight") assert.ok((l.y1 - l.y0) / (((l.sweep * Math.PI) / 180) * l.R0) <= 0.46, "a stair's slope, never a climb");
  // it lands on each terrace and comes out on the Deck's rim through the gap in its rail
  for (let i = 0; i < 3; i++) assert.ok(S.legs.some((l) => l.terrace === i && l.y0 === P.tiers[i][1]), `lands on terrace ${i}`);
  assert.equal(S.legs.filter((l) => l.balcony).length, STAIR.flights - 1, "a balcony between each flight round the shaft");
  const gm = (S.deckGap[0] + S.deckGap[1]) / 2;
  assert.ok(Math.abs(wrap(gm - STAIR.top)) < 0.01);
  // nothing in its way: the palace's face, its own turns overhead
  for (const p of S.pts) assert.ok(p.r - S.hw - palaceFace(P, p.y) >= 0.5, `clear of the palace at ${p.y.toFixed(1)} m`);
  for (let i = 0; i < S.pts.length; i++)
    for (let j = i + 12; j < S.pts.length; j++) {
      const p = S.pts[i], q = S.pts[j];
      if (Math.hypot(p.x - q.x, p.z - q.z) < S.hw * 2 + 1) assert.ok(Math.abs(q.y - p.y) > 6, `headroom: ${p.y.toFixed(1)} under ${q.y.toFixed(1)}`);
    }
});

test("palace stair: clear of the Sky Port's cabins, its gap on the Deck between two of their bays", () => {
  const DEG = Math.PI / 180, [cx, cz] = JSON3.center;
  const bays = GONDOLAS.map((G) => {
    const A = AREAS.find((a) => a.id === G.area), b = A.bearing * DEG, [a, d] = A.spots.gondola, r = A.shore + d;
    return bearingOf(cx + Math.cos(b) * r - Math.sin(b) * a, cz + Math.sin(b) * r + Math.cos(b) * a);
  });
  for (const b of bays) assert.ok(Math.abs(wrap(b - STAIR.top)) > 25, `the Deck's gap ${STAIR.top}° is ${Math.abs(wrap(b - STAIR.top)).toFixed(0)}° from a bay`);
  // under a bay (a cabin's floor level with the Deck) the stair's a man's height and more below it
  for (const p of S.pts) if (p.y < D.y && bays.some((b) => Math.abs(wrap(p.b - b)) < 6)) assert.ok(p.y + 1.8 + 2 < D.y, `${p.y.toFixed(1)} m under a bay`);
});

test("palace stair: walked up and down, at its middle and both edges, never a stumble or a fall", () => {
  for (const off of [0, S.hw - 0.5, -(S.hw - 0.5)]) {
    const up = walk(off);
    assert.ok(!up.fail, `up at ${off}: ${JSON.stringify(up.fail)}`);
    assert.ok(Math.abs(up.foot - D.y) < 0.05, `up at ${off}: ended at ${up.foot}`);
    const down = walk(off, { down: true });
    assert.ok(!down.fail, `down at ${off}: ${JSON.stringify(down.fail)}`);
    assert.ok(Math.abs(down.foot) < 0.05, `down at ${off}: ended at ${down.foot}`);
  }
  // and off the last landing onto the Deck, nothing in the way
  const l = S.legs.at(-1), pos = { x: 0, z: 0 };
  for (let r = l.R0; r > D.r - 4; r -= 0.25) {
    const b = (l.bm * Math.PI) / 180, x = P.x + Math.sin(b) * r, z = P.z - Math.cos(b) * r;
    assert.ok(Math.abs(C.ground(x, z, D.y, 0.55) - D.y) < 0.01, `the Deck at ${r.toFixed(2)} m`);
    (pos.x = x), (pos.z = z);
    assert.equal(C.push(pos, 0.4, D.y, D.y + 1.8), false, `nothing in the way at ${r.toFixed(2)} m`);
  }
});

test("palace stair: its rails hold you on it, except onto a terrace, a balcony, the bridge or the Deck", () => {
  let open = 0;
  for (const s of S.segs) {
    for (const side of [1, -1]) {
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const x0 = s.a.x + (s.c.x - s.a.x) * t, z0 = s.a.z + (s.c.z - s.a.z) * t, y = s.a.y + (s.c.y - s.a.y) * t;
        const pos = { x: x0 + s.nx * side * (S.hw - 0.6), z: z0 + s.nz * side * (S.hw - 0.6) };
        let foot = y;
        for (let k = 0; k < 24; k++) {
          pos.x += s.nx * side * 0.1;
          pos.z += s.nz * side * 0.1;
          C.push(pos, 0.4, foot, foot + 1.8);
          const g = C.ground(pos.x, pos.z, foot, 0.55);
          assert.ok(g >= foot - 0.65, `leg ${s.leg} (${s.kind}) ${side > 0 ? "inner" : "outer"} side at ${y.toFixed(1)} m: a fall (${g})`);
          foot = g;
        }
        const out = (pos.x - x0) * s.nx * side + (pos.z - z0) * s.nz * side;
        if (out > S.hw + 0.2) open++;
      }
    }
  }
  assert.ok(open > 0, "somewhere it opens onto a terrace, balcony or the Deck");
});

test("palace stair: never a trap under it, its low ends solid; a ground walk round the palace stays open", () => {
  // round the palace at its first flight's middle, on the ground: where the flight's lower than headroom over you, a wall
  const f = S.legs[0], pos = { x: 0, z: 0 };
  for (let b = f.b0 + 1; b < f.b1; b += 1) {
    const y = ((b - f.b0) / f.sweep) * f.y1;
    const x = P.x + Math.sin((b * Math.PI) / 180) * f.R0, z = P.z - Math.cos((b * Math.PI) / 180) * f.R0;
    (pos.x = x), (pos.z = z);
    const hit = C.push(pos, 0.4, 0, 1.8);
    if (y > 0.9 && y - 0.6 < STAIR.headroom) assert.ok(hit, `walked in under it at ${y.toFixed(2)} m`);
  }
  // a walk round the palace just past the stair's foot, on the ground, all the way round
  let foot = 0, blocked = 0;
  for (let b = 0; b < 360; b += 0.5) {
    const r = S.R[0] + S.hw + 3.2, x = P.x + Math.sin((b * Math.PI) / 180) * r, z = P.z - Math.cos((b * Math.PI) / 180) * r;
    const g = C.ground(x, z, foot, 0.55);
    assert.ok(g >= -0.01 && g <= 0.55, `the ground round the palace at ${b}°: ${g}`);
    (pos.x = x), (pos.z = z);
    if (C.push(pos, 0.4, 0, 1.8)) blocked++;
  }
  assert.ok(blocked < 40, `the way round the palace's foot mostly open (${blocked} of 720 steps by a column or pier)`);
});

test("palace stair: the terraces railed, open where the stair meets them; every terrace has a way on and off", () => {
  const rings = terraceRings(P, S);
  assert.equal(rings.length, 3);
  for (const R of rings) {
    const full = Math.ceil((2 * Math.PI * R.r) / 1.6);
    assert.ok(R.segs.length < full && R.segs.length > full * 0.7, `terrace ${R.tier}: ${R.segs.length} of ${full} lengths railed`);
  }
  // from the stair onto each terrace: walk in from the open side of its landing (or the bridge) to its middle
  for (const l of S.legs.filter((q) => q.terrace != null)) {
    const pts = S.pts.filter((p) => p.leg === S.legs.indexOf(l));
    const p = pts.find((q) => q.r - S.hw < tierTop(P, l.terrace) - 1.2) ?? pts[Math.floor(pts.length / 2)];
    const b = (p.b * Math.PI) / 180, pos = { x: 0, z: 0 };
    let foot = l.y0, ok = false;
    for (let r = p.r; r > tierTop(P, l.terrace) - 3; r -= 0.2) {
      (pos.x = P.x + Math.sin(b) * r), (pos.z = P.z - Math.cos(b) * r);
      C.push(pos, 0.4, foot, foot + 1.8);
      foot = C.ground(pos.x, pos.z, foot, 0.55);
      ok = Math.hypot(pos.x - P.x, pos.z - P.z) < tierTop(P, l.terrace) - 2 && Math.abs(foot - l.y0) < 0.05;
    }
    assert.ok(ok, `onto terrace ${l.terrace} from its landing`);
  }
});

test("palace: through the clouds into the sky, but nothing up there to stand on; built in one go, its fine work an LOD", () => {
  assert.ok(P.spire > 250, `its tallest spire ${P.spire} m: past space's line (world.mjs SKY_REGION at 250 m)`);
  // nothing to stand on (or perch a rocket on) up past space's line, nor anything to get stuck in near the Deck's spawn
  let tops = 0;
  for (let y = 250; y < P.spire + 10; y += 5) for (let a = 0; a < 6.3; a += 0.4) for (const r of [0, 2, 5, 8]) tops = Math.max(tops, C.ground(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, y, 0.55, true));
  assert.ok(tops < 250, `the highest thing to stand on up there: ${tops}`);
  const s = L.launchpad.spawn, pos = { x: s.x, z: s.z };
  assert.equal(C.push(pos, 0.4, D.y, D.y + 1.8), false, "the Deck's spawn is clear");
  // its meshes: a handful, the fine work in an LOD
  const meshes = [];
  root.traverse((o) => o.isMesh && meshes.push(o));
  assert.ok(meshes.length <= 16, `${meshes.length} meshes`);
  const tris = meshes.reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0);
  assert.ok(tris < 140_000, `${Math.round(tris)} triangles`);
  const lod = root.getObjectByName("palace-detail");
  assert.ok(lod?.isLOD && lod.levels.length === 2, "the balustrades in an LOD");
  palace.update(1);
  // the neon at the buildings' one glow level
  const neon = root.getObjectByName("palace-neon");
  assert.ok(Math.abs(neon.material.color.r - 1.6) < 0.01, `neon ${neon.material.color.r}`);
});
