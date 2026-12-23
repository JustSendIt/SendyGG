// playtest.mjs steps for game/tools/moon-flight.mjs: as a guest in the 3D world, flies from the islands out over each
// of the six ski areas and on to the Holo Moon (its clock shifted so the moon hangs over that area), low over the snow,
// at space's edge and high, then round to its door and in; and once for real (the game's own physics and frames,
// boosted) over the area the moon is over now. Every step reads a fresh frame (a black screen reads near 0), the
// graphics context, the camera (finite, out of the ground), and what covers the 3D view (a black page overlay counts).
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Play as a guest|Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Play as a guest|Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta && window.meta.space && window.meta.player && window.meta.stats, 120000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.skyReady;
await window.meta.skiReady;
await sleep(4000);
const W = window.meta, S = W.space, P = W.player, E = W.engine, C = W.colliders, cam = W.camera, gl = E.renderer.getContext();
const mo = await import("/js/meta/moonorbit.js");
const { mountainsOf } = await import("/js/meta/ski/resort.js");
const doc = await fetch("/meta/sky.json").then((r) => r.json());
const MT = mountainsOf(doc), O = S.orbit, H = S.hollow;
const xz = (v) => (Array.isArray(v) ? { x: v[0], z: v[1] } : { x: v.x, z: v.z });
const px = new Uint8Array(4);
const lit = () => {
  E.render(0);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  let sum = 0, n = 0;
  for (let i = 1; i < 8; i++)
    for (let j = 1; j < 6; j++) {
      gl.readPixels(Math.floor((w * i) / 8), Math.floor((h * j) / 6), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      sum += px[0] + px[1] + px[2];
      n++;
    }
  return Math.round(sum / n / 3);
};
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const r1 = (v) => Math.round(v * 10) / 10;
const cover = () => {
  const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  if (!el || el === E.canvas || el.tagName === "CANVAS") return null;
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return r.width > innerWidth * 0.8 && r.height > innerHeight * 0.8 && cs.backgroundColor !== "rgba(0, 0, 0, 0)" ? `${el.tagName}.${String(el.className).slice(0, 40)} ${cs.backgroundColor}` : null;
};
const diag = () => {
  const c = cam.position, m = S.center, dm = c.distanceTo(m);
  // the ground away from the moon (by it, its top counts as ground over you); the moon's rock by its own maths
  const g = dm > H.R + 30 ? C.ground(c.x, c.z, c.y + 400, 400) : -Infinity;
  const l = mo.toMoon(S.pose, c, {}), dl = Math.hypot(l.x, l.y, l.z);
  const rock = dl > H.Ri + 0.3 && dl < H.R - 0.3 && !H.inside(l.x, l.y, l.z);
  const f = E.scene.fog;
  return { cam: [c.x, c.y, c.z].map(r1), camInGround: g > c.y + 0.05 ? r1(g - c.y) : rock ? r1(Math.min(dl - H.Ri, H.R - dl)) : 0, finite: [c.x, c.y, c.z, P.pos.x, P.pos.y, P.pos.z].every(Number.isFinite), far: cam.far, near: cam.near, fog: f ? [f.color.getHexString(), f.density ?? null] : null, exposure: E.grade?.uniforms?.toneMappingExposure?.value ?? null, calls: E.renderer.info.render.calls, inSpace: S.inSpace, net: W.netRegion?.() ?? null, lost: gl.isContextLost(), cover: cover() };
};
// one step of a flight: fly at p facing along the way, let the world run its frames, read one
const step = async (p, yaw) => {
  const m = S.center, dx = p.x - m.x, dy = p.y - m.y, dz = p.z - m.z, d = Math.hypot(dx, dy, dz), out = H.R + 8;
  if (d < out && !S.clubAt(p)) {
    // its shell is solid: you fly over its surface, not through it (space.js pushes you out)
    const k = out / Math.max(1e-6, d);
    p = { x: m.x + dx * k, y: m.y + dy * k, z: m.z + dz * k };
  }
  P.fly(true);
  P.state.grounded = false;
  P.pos.set(p.x, p.y, p.z);
  P.vel.set(0, 0, 0);
  P.state.yaw = yaw;
  W.avatar.root.position.copy(P.pos);
  W.cam.snap(P);
  await frames(3);
  return lit();
};
const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
const out = { flights: [], real: null, bad: [], size: [innerWidth, innerHeight], tier: E.tier };
async function fly(label, legs, floor = 12) {
  let min = 999, minAt = null, n = 0;
  for (let i = 0; i + 1 < legs.length; i++) {
    const a = legs[i], b = legs[i + 1], d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), k = Math.max(1, Math.ceil(d / 15));
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    for (let j = 0; j < k; j++) {
      const p = lerp(a, b, j / k);
      if (a.follow) p.y = Math.max(p.y, C.ground(p.x, p.z, 2000, 2000) + floor); // low: over the snow, not in it
      const v = await step(p, yaw);
      p.x = P.pos.x, p.y = P.pos.y, p.z = P.pos.z;
      n++;
      const dg = v < 12 || n % 40 === 0 ? diag() : null;
      if (v < min) (min = v), (minAt = { p: [p.x, p.y, p.z].map(r1), ...(dg ?? diag()) });
      if (v < 12 || dg?.camInGround || dg?.cover || dg?.lost || dg?.finite === false) {
        out.bad.push({ label, v, p: [p.x, p.y, p.z].map(r1), ...(dg ?? diag()) });
        if (out.bad.length <= 3) await shot(`bad-${out.bad.length}-${innerWidth}`);
      }
    }
  }
  out.flights.push({ label, steps: n, min, minAt });
}
// the moon over each area in turn: its clock shifted until it hangs over that area's mountains
const link = window.metaSocial?.link;
const orig = link?.serverNow?.bind(link);
let shift = 0;
if (link) link.serverNow = () => orig() + shift;
const bearing = (p) => Math.atan2(p.x - O.c[0], p.z - O.c[1]);
for (const A of MT.areas) {
  // up to the crest (the world's edge stands just past it: edge.js), then over its top (EDGE.top, 300 m) and out
  const near = xz(A.toWorld(0, A.spec.d0 ?? 0)), far = xz(A.toWorld(0, A.spec.ridge ?? 300));
  const want = bearing(far);
  let best = 0, err = 9;
  for (let m = 0; m < 1440; m += 2) {
    const q = O.at((orig ? orig() : Date.now()) + m * 60_000);
    const e = Math.abs(Math.atan2(Math.sin(bearing(q) - want), Math.cos(bearing(q) - want)));
    if (e < err) (err = e), (best = m);
  }
  shift = best * 60_000;
  await frames(4);
  const pose = { ...S.pose };
  const L = (x, y, z) => mo.fromMoon(pose, { x, y, z }, {});
  const start = { x: near.x * 0.35, z: near.z * 0.35 };
  const face = L(0, 0, -(H.R + 90)), side = L(H.R + 90, H.floorY + 10, 0), front = L(0, H.floorY + 2, H.R + 110), door = L(0, H.floorY + 1, H.door.z1 - 3), floor = L(0, H.floorY + 1, H.dance.z + H.dance.r + 10);
  for (const [tag, y, follow] of [["low", 12, true], ["space edge", 250, false], ["high", 430, false]]) {
    const legs = [{ ...start, y: follow ? 12 : y, follow }, { ...near, y: follow ? 12 : y, follow }, { ...far, y: follow ? 12 : y, follow }, { ...far, y: Math.max(y, 330) }, face, side, front, door, floor];
    await fly(`${A.id} ${tag}`, legs);
  }
}
shift = 0;
await frames(4);
// for real: the game's own frames and physics, boosted, from the town over the mountains under the moon now, up to
// its lit side, round it and in at its door (a waypoint at a time, as a player steers)
{
  // waypoints in the moon's own frame, turned into the world's each time (the flight takes minutes; the moon goes on round)
  const local = [[0, 0, -(H.R + 90)], [H.R + 90, H.floorY + 10, 0], [0, H.floorY + 2, H.R + 60], [0, H.floorY + 1, H.door.z1 - 3], [0, H.floorY + 1, H.dance.z + H.dance.r + 10]];
  const at = (i) => mo.fromMoon(S.pose, { x: local[i][0], y: local[i][1], z: local[i][2] }, new P.pos.constructor());
  const way = { length: local.length };
  let wi = 0;
  P.place(0, 0.6, -20, 0);
  W.cam.snap(P);
  await frames(5);
  P.fly(true);
  const up = P.update;
  let k = 0, min = 999, minAt = null, reached = false, ups = 0;
  const until = performance.now() + 240_000;
  P.update = (dt, input, yaw) => {
    const t = at(Math.min(wi, way.length - 1));
    const climb = P.pos.y < t.y - 2, sink = P.pos.y > t.y + 2;
    const near = Math.hypot(t.x - P.pos.x, t.z - P.pos.z) < 25;
    const go = { ...input, move: { x: 0, y: near && (climb || sink) ? 0 : 1 }, run: true, nitro: wi < 2, jumpHeld: climb, jump: false, descendHeld: sink };
    ups++;
    return up(dt, go, Math.atan2(t.x - P.pos.x, t.z - P.pos.z) + Math.PI);
  };
  try {
    while (performance.now() < until) {
      await frames(6);
      const v = lit();
      k++;
      if (v < min) (min = v), (minAt = { p: P.pos.toArray().map(r1), ...diag() });
      if (v < 12) out.bad.push({ label: "real flight", v, p: P.pos.toArray().map(r1), ...diag() });
      if (P.pos.distanceTo(at(wi)) < (wi >= 3 ? 6 : 20)) wi++;
      if (wi >= way.length || S.inClub()) {
        reached = S.inClub();
        if (reached) break;
      }
      if (wi >= way.length) break;
    }
  } finally {
    P.update = up;
  }
  out.real = { reads: k, frames: ups, min, minAt, reached, waypoint: wi, end: P.pos.toArray().map(r1), left: r1(P.pos.distanceTo(at(Math.min(wi, way.length - 1)))) };
}
if (link) link.serverNow = orig;
out.lost = gl.isContextLost();
return out;
