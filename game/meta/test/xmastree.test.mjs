// The Christmas trees (public/js/meta/xmastree.js): a fir's shape (every bough inside its taper, none on the ground, the
// trunk showing under the lowest whorl), within its triangle budget near and far, its lights and baubles on the boughs,
// its Send star on top (the mark on both faces), snow only on the needles, the same tree for every player; and you run
// into it like any tree (only the trunk solid, the boughs giving way and springing back, the presents walked round).
import { test } from "node:test";
import assert from "node:assert/strict";

// just enough of a browser for trees.js to load (the textures are drawn only in the world)
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { classList: { contains: () => false } }, hidden: false, querySelector: () => null };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { FIR, PART, TOPPER, firModel, inBoughs, partSpring, pileModel, reach, topperGeometry } = await import("../../public/js/meta/xmastree.js");
const THREE = await import("three");

const near = firModel(2), far = firModel(1);
const tris = (m) => m.geo.index.count / 3;

test("xmas trees: a fir's taper, wider at the foot, a point at the top", () => {
  assert.ok(reach(0) > FIR.H * 0.25 && reach(0) < FIR.H * 0.33, `its spread is a little over a quarter of its height: a spruce's build (${reach(0).toFixed(2)} m)`);
  for (let y = 1; y < FIR.H; y += 0.5) assert.ok(reach(y + 0.5) <= reach(y) + 1e-9, `it narrows going up (at ${y} m)`);
  assert.ok(reach(FIR.H * 0.93) < 0.2, "the leader's foot is a point");
});

test("xmas trees: every bough inside the taper, none on the ground, the trunk bare under the lowest whorl", () => {
  for (const [name, m] of [["near", near], ["far", far]]) {
    const P = m.geo.attributes.position, L = m.geo.attributes.aLeaf;
    let lowest = Infinity, top = -Infinity;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      assert.ok(y >= -0.01 && y <= FIR.H + 0.5, `${name}: inside its height (${y.toFixed(2)})`);
      if (L.getX(i) < 0.5) continue;
      // (a spray's corner sticks out past its bough's tip by up to half a card)
      assert.ok(Math.hypot(x, z) <= reach(Math.max(0, y - 1.2)) * 1.2 + 1.2, `${name}: a spray inside the crown's reach at ${y.toFixed(2)} m`);
      lowest = Math.min(lowest, y);
      top = Math.max(top, y);
    }
    assert.ok(lowest > 0.3, `${name}: the lowest needles clear the ground (${lowest.toFixed(2)} m)`);
    assert.ok(top > FIR.H * 0.97, `${name}: needles to the very top (${top.toFixed(2)} m)`);
  }
});

test("xmas trees: within the triangle budget (the far one a small share of the near)", () => {
  assert.ok(tris(near) > 4000 && tris(near) < 16000, `near: ${tris(near)} triangles`);
  assert.ok(tris(far) < 3000 && tris(far) < tris(near) * 0.25, `far: ${tris(far)} triangles`);
});

test("xmas trees: lights and baubles on the boughs, the star on top", () => {
  assert.ok(near.bulbs.length >= 250 && near.bulbs.length <= 700, `${near.bulbs.length} bulbs`);
  assert.ok(near.baubles.length >= 60 && near.baubles.length <= 200, `${near.baubles.length} baubles`);
  for (const [x, y, z] of near.bulbs) assert.ok(Math.hypot(x, z) > reach(y) * 0.2 && Math.hypot(x, z) < reach(Math.max(0, y - 1.2)) * 1.25 + 0.6, "a bulb on a bough, not in the trunk or in the air");
  for (const [x, y, z, r] of near.baubles) {
    assert.ok(y - r > 0.2, "a bauble hangs clear of the ground");
    assert.ok(Math.hypot(x, z) < reach(Math.max(0, y - 1.2)) * 1.25 + 0.6, "a bauble hangs from a bough");
  }
  assert.ok(near.star[1] > FIR.H && near.star[0] === 0 && near.star[2] === 0, "the star sits on the leader");
  assert.equal(far.bulbs.length, 0, "the far fir carries none (its lights are the near one's, in the glow sprites)");
});

test("xmas trees: snow only on the needles (never the bark or the core), more on the outer sprays", () => {
  const P = near.geo.attributes.position, L = near.geo.attributes.aLeaf, S = near.geo.attributes.aSnowK;
  let inner = 0, outer = 0, ni = 0, no = 0;
  for (let i = 0; i < P.count; i++) {
    if (L.getX(i) < 0.5) {
      assert.equal(S.getX(i), 0, "no snow on bark or the core");
      continue;
    }
    const k = Math.hypot(P.getX(i), P.getZ(i)) / reach(P.getY(i));
    if (k < 0.4) (inner += S.getX(i)), ni++;
    else if (k > 0.85) (outer += S.getX(i)), no++;
  }
  assert.ok(ni && no && outer / no > inner / ni + 0.2, "the outer sprays hold more snow than the inner ones");
});

test("xmas trees: the same tree for every player (built from a fixed seed)", () => {
  const again = firModel(2);
  assert.equal(again.geo.attributes.position.count, near.geo.attributes.position.count);
  assert.deepEqual(Array.from(again.geo.attributes.position.array.slice(0, 300)), Array.from(near.geo.attributes.position.array.slice(0, 300)));
  assert.deepEqual(again.baubles, near.baubles);
});

test("xmas trees: the Send star on top: its badge on both faces, inside the star, just proud of it, sat on the leader", () => {
  const { star, logo } = topperGeometry();
  star.computeBoundingBox();
  const sb = star.boundingBox, P = logo.attributes.position, N = logo.attributes.normal;
  let front = 0, back = 0;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    // (the arms' roots: the star's outline never comes nearer the middle than inner × cos 36°)
    assert.ok(Math.hypot(x, y) <= TOPPER.R * TOPPER.inner * Math.cos(Math.PI / 5) + 1e-6, "the badge is all on the star");
    assert.ok(Math.abs(z) > Math.max(sb.max.z, -sb.min.z) - 0.065 && Math.abs(z) > TOPPER.half, "the badge sits just in front of its face");
    assert.ok(Math.sign(N.getZ(i)) === Math.sign(z), "each badge faces out from its own side");
    if (z > 0) front++;
    else back++;
  }
  assert.ok(front > 0 && front === back, "one on each face");
  // the back badge reads the right way round from behind: its u runs the other way in x
  const U = logo.attributes.uv;
  let fr = null, bk = null;
  for (let i = 0; i < P.count; i++) {
    if (P.getX(i) > TOPPER.R * 0.3) (P.getZ(i) > 0 ? (fr ??= U.getX(i)) : (bk ??= U.getX(i)));
  }
  assert.ok(fr > 0.5 && bk < 0.5, "front and back mirrored in x, so the mark is never backwards");
  const lowest = TOPPER.R; // its lowest points reach R × sin 54° below its middle; the leader's tip is at H
  assert.ok(near.star[1] - lowest * Math.sin((54 * Math.PI) / 180) < FIR.H + 0.05, "it sits on the leader's tip (no gap)");
  assert.ok(near.star[1] > FIR.H, "its middle above the top");
});

test("xmas trees: only the trunk is solid, as every tree's: its collider inside the bark, the boughs around it to run into", () => {
  const near0 = near.geo.attributes.position, L = near.geo.attributes.aLeaf;
  // the trunk collider (xmas.js: PART.trunk × its height) is inside the bark above the flare and far inside the boughs
  let bark = Infinity;
  for (let i = 0; i < near0.count; i++) if (L.getX(i) < 0.5 && near0.getY(i) > 0.2 && near0.getY(i) < 0.6) bark = Math.min(bark, Math.hypot(near0.getX(i), near0.getZ(i)));
  const trunk = PART.trunk * FIR.H;
  assert.ok(trunk <= bark * 1.15 && trunk > bark * 0.6, `the trunk's collider (${trunk.toFixed(2)} m) is the bark's own girth (${bark.toFixed(2)} m)`);
  assert.ok(trunk < reach(0) * 0.15, "the boughs reach far past it: room to stand in them");
  // a Sendling: in the boughs at the trunk and halfway out, not past the tips, not over the star, not under the ground
  for (const k of [12 / 13, 1, 18 / 13]) {
    const tr = { x: 10, y: 2, z: -5, k, H: FIR.H * k };
    assert.ok(inBoughs(tr, 10 + trunk * k + 0.42, 2, -5), "beside the trunk");
    assert.ok(inBoughs(tr, 10 + reach(0) * k * 0.5, 2, -5), "halfway out");
    assert.ok(!inBoughs(tr, 10 + reach(0) * k + 0.6, 2, -5), "past the lowest tips");
    assert.ok(!inBoughs(tr, 10.5, 2 + tr.H + 0.5, -5), "over the top");
    assert.ok(inBoughs(tr, 10.4, 2 + tr.H * 0.6, -5), "flying through its middle");
    assert.ok(!inBoughs(tr, 10.4, 2 - 3, -5), "under its foot");
  }
});

test("xmas trees: the boughs part in fast, spring back past rest and settle (calm under reduced motion)", () => {
  const s = { S: 0, V: 0 };
  let t = 0;
  for (; t < 0.4; t += 1 / 60) partSpring(s, 1, 1 / 60);
  assert.ok(s.S > 0.95 && s.S < 1.02, `open in under half a second, no overshoot going in (${s.S.toFixed(3)})`);
  let low = 1, settled = null;
  for (t = 0; t < 3; t += 1 / 60) {
    partSpring(s, 0, 1 / 60);
    low = Math.min(low, s.S);
    if (settled == null && s.S === 0 && s.V === 0) settled = t;
  }
  assert.ok(low < -0.15 && low > -0.6, `they swing back past rest (${low.toFixed(2)})`);
  assert.ok(settled != null && settled < 2.6, `and settle (${settled?.toFixed(2)} s)`);
  const r = { S: 1, V: 0 };
  let rLow = 1;
  for (t = 0; t < 2; t += 1 / 60) partSpring(r, 0, 1 / 60, true), (rLow = Math.min(rLow, r.S));
  assert.ok(rLow >= -0.01 && r.S === 0, "reduced motion: straight back, no swing");
  // a long frame (dt clamped to 0.05 by the caller) stays stable
  const q = { S: 0, V: 0 };
  for (t = 0; t < 2; t += 0.05) partSpring(q, t < 1 ? 1 : 0, 0.05);
  assert.ok(Math.abs(q.S) < 0.5 && Number.isFinite(q.V), "stable at 20 fps");
});

test("xmas trees: the presents on the skirt, clear of the trunk, with a way in between them to the trunk", () => {
  const gift = (i, size) => {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.82, size), new THREE.MeshBasicMaterial({ color: "#c8102e" }));
    box.position.y = size * 0.41;
    g.add(box);
    return g;
  };
  const { gifts } = pileModel(gift);
  assert.equal(gifts.length, 8);
  const trunk = PART.trunk * FIR.H, body = 0.42; // (player.js TUNE.radius)
  const arcs = [];
  for (const [x, z, s, top] of gifts) {
    const d = Math.hypot(x, z), r = s * 0.55;
    assert.ok(d - r > trunk + 0.3, "clear of the trunk");
    assert.ok(d + r < reach(0), "round the skirt, under the boughs");
    assert.ok(top >= s * 0.82 && top < 1.3 * 1.27, "its top: the box's, or the stacked one's");
    arcs.push([Math.atan2(z, x), Math.asin(Math.min(1, (r + body) / d))]);
  }
  // some way between them for a Sendling (its radius round each present's circle): an angle no present blocks
  let open = 0;
  for (let a = -Math.PI; a < Math.PI; a += 0.01) if (!arcs.some(([c, w]) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c))) < w)) open++;
  assert.ok(open > 20, `a way in to the trunk between the presents (${open} of 628 headings)`);
});
