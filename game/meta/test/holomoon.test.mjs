// The Send Moon's orbit and the Holo Moon inside it (public/js/meta/moonorbit.js, moonshow.js; rings.mjs; world.mjs):
// the moon goes round the world with the sun and stays reachable, its one small door faces out to space, the hollow
// lets you in only by that door, the set's timing is the same everywhere and never flashes more than 3 times a
// second, and the server hands out its clock so every screen in the club keeps the same beat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSky } from "../rings.mjs";
import { createWorld } from "../world.mjs";
import { DAY_MS, fromMoon, hollowOf, orbitOf, toMoon } from "../../public/js/meta/moonorbit.js";
import { BEAT_MS, BPM, FLASH_LIMIT, SECTIONS, SET_BARS, flashAt, pulseAt, showAt } from "../../public/js/meta/moonshow.js";
import { solarPosition } from "../../public/js/meta/sun.js";
import { orbitDisc, moonDisc } from "../../public/js/meta/mapframe.js";
import { createMoonFlags } from "../moonflags.mjs";
import { FLAG, flagDay, flagLines, onTop, topY } from "../../public/js/meta/moonflag-site.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = SKY.doc.moon;
const O = orbitOf(M);
const H = hollowOf(M);
const T0 = Date.UTC(2026, 10, 25, 0, 0, 0);
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

test("the moon goes round the world once a day, level, at sky.json's distance", () => {
  assert.ok(O && H, "sky.json's moon has an orbit and a hollow");
  for (let h = 0; h < 24; h += 1.5) {
    const p = O.at(T0 + h * 3_600_000);
    near(Math.hypot(p.x - O.c[0], p.z - O.c[1]), O.dist, 1e-6, "its distance");
    assert.equal(p.y, M.p[1]);
    // its door (local +z) faces out, away from the world
    near(angle(p.yaw - Math.atan2(p.x - O.c[0], p.z - O.c[1])), 0, 1e-9, "the dark side faces out");
  }
  const a = O.at(T0), b = O.at(T0 + DAY_MS);
  near(a.x, b.x, 1e-6, "a day later it's back");
  near(a.z, b.z, 1e-6, "a day later it's back");
  // slowly: well under a metre a second
  const c = O.at(T0 + 1000);
  assert.ok(Math.hypot(c.x - a.x, c.z - a.z) < 0.2);
  // carry() moves sky.json's frame with it: the moon's own p lands on its centre
  for (const ms of [T0, T0 + 5e6, T0 + 4.1e7]) {
    const q = O.carry(M.p, ms), p = O.at(ms);
    near(q[0], p.x, 1e-6, "carry x");
    near(q[2], p.z, 1e-6, "carry z");
  }
});

test("the moon keeps opposite the sun (as seen at sky.json's longitude): high in the north at noon there", () => {
  const lon = M.orbit.lon, lat = 40;
  for (const day of [Date.UTC(2026, 2, 20), Date.UTC(2026, 5, 21), Date.UTC(2026, 11, 21)]) {
    // the mean sun is due south at 12:00 local mean time, which is 12:00 − lon/15 h UTC
    const noon = day + (12 - lon / 15) * 3_600_000;
    const sun = solarPosition(noon, lat, lon);
    near(angle(sun.az - Math.PI), 0, 0.12, "the sun is south then");
    near(angle(O.bearing(noon)), 0, 1e-9, "and the moon's bearing is north");
    near(angle(O.bearing(noon + 6 * 3_600_000) - Math.PI / 2), 0, 1e-9, "six hours on, east, rising as the sun sets");
  }
});

test("wherever it is in its day, the moon can be flown to and round, and no star is ever inside it", () => {
  const d = SKY.doc;
  for (let h = 0; h < 24; h += 0.25) {
    const p = O.at(T0 + h * 3_600_000);
    assert.ok(p.y + M.r < d.ceiling, "under the ceiling");
    assert.ok(SKY.floorAt(p.x, p.z) < p.y - M.r - 30, `the airspace's floor stays under it (h ${h})`);
    const ex = Math.max(d.bounds[0] - p.x, p.x - d.bounds[2], d.bounds[1] - p.z, p.z - d.bounds[3], 0);
    assert.ok(ex + M.r < SKY.reachAt(p.y), "inside the airspace's reach");
  }
  for (const s of d.stars.list) {
    if (d.stars.ride.includes(s.group)) {
      // the Moon's Crown rides with it: always the same distance off
      const r0 = Math.hypot(s.p[0] - M.p[0], s.p[1] - M.p[1], s.p[2] - M.p[2]);
      for (const ms of [T0, T0 + 3e7]) {
        const q = SKY.starAt(s, ms), c = SKY.moonAt(ms);
        near(Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]), r0, 1e-6, `${s.id} rides along`);
      }
      assert.ok(r0 > M.r + 8, `${s.id} is outside the moon`);
    } else assert.ok(!O.near(s.p, 8), `${s.id} is never inside the moon's round`);
  }
  // rings: never in the moon now or for a ring's life; the minimap's square holds the whole round
  const c = SKY.moonAt(T0);
  assert.equal(SKY.inAir(c, 8, T0), false);
  assert.equal(SKY.inMoon([c[0], c[1] + M.r + 30, c[2]], 8, T0), false, "just over it is clear");
  const sweep = orbitDisc(M), disc = moonDisc(M);
  near(sweep.r, O.dist + M.r, 1e-6, "the minimap's square holds the round");
  assert.ok(sweep.r > disc.r);
});

test("the hollow: one small door on the dark side, a floor, a stage", () => {
  assert.ok(H.door.w <= 12 && H.door.h <= 12, "the door is small");
  assert.ok(H.door.w < M.r * 0.1);
  assert.ok(H.Ri < H.R - 6, "the shell is thick");
  assert.equal(H.ground(0, 0, H.floorY + 1), H.floorY, "the floor holds");
  assert.equal(H.ground(0, H.porch.z1 - 1, H.floorY + 0.3), H.floorY, "the porch outside the door holds");
  const sx = (H.stage.x0 + H.stage.x1) / 2, sz = (H.stage.z0 + H.stage.z1) / 2;
  assert.equal(H.ground(sx + 12, sz, H.stage.y1 + 0.2), H.stage.y1, "you can stand on the stage");
  assert.ok(H.stage.z1 < H.dance.z - H.dance.r + 2, "the stage is behind the dance floor, opposite the door");
  assert.ok(H.dancing(H.dance.x, H.dance.z) && !H.dancing(0, H.door.z0));
  // the door is where the porch is: world-side, out away from the orbit's centre
  for (const ms of [T0, T0 + 2e7, T0 + 6e7]) {
    const pose = O.at(ms);
    const out = fromMoon(pose, { x: 0, y: H.floorY, z: H.porch.z1 });
    assert.ok(Math.hypot(out.x - O.c[0], out.z - O.c[1]) > O.dist + M.r * 0.8, "the porch is on the far side");
    const back = toMoon(pose, out);
    near(back.z, H.porch.z1, 1e-6, "the frames agree");
  }
});

/** A body walked in steps from `from` along (dx, dz) at its feet's height, pushed by the hollow every step. */
function walk(from, dx, dz, steps, r = 0.42, h = 1.75) {
  const p = { ...from };
  let pushed = 0;
  for (let i = 0; i < steps; i++) {
    p.x += dx;
    p.z += dz;
    const g = H.ground(p.x, p.z, p.y, 0.55);
    if (g > -Infinity && g <= p.y + 0.55 && g > p.y - 2) p.y = g;
    if (H.push(p, r, p.y, p.y + h)) pushed++;
  }
  return { p, pushed };
}

test("the hollow: you walk in by the door, and only by the door", () => {
  // in from the porch, straight down the tunnel and onto the floor
  const start = { x: 0, y: H.floorY, z: H.porch.z1 - 1 };
  const { p } = walk(start, 0, -0.25, 200);
  assert.ok(p.z < H.door.z0 - 10, `through the tunnel (z ${p.z.toFixed(1)})`);
  assert.equal(p.y, H.floorY, "on the floor all the way");
  assert.ok(H.inside(p.x, p.y + 0.9, p.z), "inside the club");
  // the shell elsewhere keeps you out: flying in level at the equator, or beside the door
  for (const [x, y, z, dx, dz] of [[H.R + 5, 0, 0, -0.3, 0], [0, 0, -H.R - 5, 0, 0.3], [H.door.w / 2 + 2, H.floorY, H.R + 6, 0, -0.3]]) {
    const out = walk({ x, y, z }, dx, dz, 120);
    const d = Math.hypot(out.p.x, out.p.y + 0.9, out.p.z);
    assert.ok(d > H.R, `kept out (${x}, ${z}: ${d.toFixed(1)})`);
    assert.ok(out.pushed > 0);
  }
  // flying in a little under the door's sill (sinking on the way): stepped up onto the porch and in, never left to
  // slide down the shell under the door (2026-11-26, a real flight on live stuck there)
  for (const low of [0.8, 2]) {
    const inl = walk({ x: 0.5, y: H.floorY - low, z: H.porch.z1 + 20 }, 0, -0.25, 400);
    assert.ok(H.inside(inl.p.x, inl.p.y + 0.9, inl.p.z) && inl.p.z < H.door.z0, `${low} m under the sill: in (at ${inl.p.z.toFixed(1)}, ${(inl.p.y - H.floorY).toFixed(1)})`);
  }
  // far under it, the shell keeps you out as anywhere else
  const deep = walk({ x: 0, y: H.floorY - 4, z: H.porch.z1 + 20 }, 0, -0.25, 400);
  assert.ok(Math.hypot(deep.p.x, deep.p.y + 0.9, deep.p.z) > H.R, "4 m under: kept out");
  // and inside, the walls keep you in: walking at the wall beside the door, or across to the far side
  const side = walk({ x: 0, y: H.floorY, z: 0 }, 0.3, 0, 600);
  assert.ok(Math.hypot(side.p.x, side.p.y + 0.9, side.p.z) < H.Ri, "the inner wall holds");
  const back = walk({ x: 0, y: H.floorY, z: 0 }, 0, -0.3, 600);
  assert.ok(Math.hypot(back.p.x, back.p.y + 0.9, back.p.z) < H.Ri, "behind the stage too");
  // never under the floor
  const sunk = { x: 5, y: H.floorY - 3, z: 5 };
  assert.ok(H.push(sunk, 0.42, sunk.y, sunk.y + 1.75));
  assert.equal(sunk.y, H.floorY);
  // standing on the moon's top is not a push (it's ground)
  const top = { x: 10, y: Math.sqrt(H.R * H.R - 100), z: 0 };
  assert.equal(H.push(top, 0.42, top.y, top.y + 1.75), false);
});

test("the hollow: the camera stays inside the dome, and out of the shell from outside", () => {
  const up = H.ray({ x: 0, y: H.floorY + 2, z: 0 }, { x: 0, y: 1, z: 0 }, 1e4);
  assert.ok(up < H.Ri - H.floorY && up > H.Ri - H.floorY - 3, `up to the dome (${up.toFixed(1)})`);
  const down = H.ray({ x: 0, y: H.floorY + 4, z: 0 }, { x: 0, y: -1, z: 0 }, 50);
  assert.ok(down < 4, "not through the floor");
  const inn = H.ray({ x: H.R + 50, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 400);
  near(inn, 50 - 0.6, 0.01, "stops at the shell");
  // looking into the door from the porch, the ray goes in
  const door = H.ray({ x: 0, y: H.floorY + 3, z: H.porch.z1 }, { x: 0, y: 0, z: -1 }, 30);
  assert.equal(door, 30);
});

test("the set: the same moment is the same show on every screen", () => {
  assert.equal(BEAT_MS, 60_000 / BPM);
  const ms = T0 + 123_456;
  assert.deepEqual(showAt(ms), showAt(ms));
  assert.equal(SECTIONS[0][0], 0);
  // sections run in order through the set
  const seen = new Set();
  for (let b = 0; b < SET_BARS; b++) seen.add(showAt(b * 4 * BEAT_MS + 1).section);
  assert.deepEqual([...seen].sort(), ["break", "build", "drop", "groove"]);
  // patterns hold for 8 bars at a time
  const a = showAt(8 * 4 * BEAT_MS + 1), b = showAt(15 * 4 * BEAT_MS + 1);
  assert.equal(a.laser, b.laser);
  assert.equal(a.floor, b.floor);
  // the drop's clock starts at the drop
  const drop = SECTIONS.find((s) => s[1] === "drop")[0];
  near(showAt(drop * 4 * BEAT_MS + 1).sinceDrop, 0, 0.01, "the drop starts at 0");
  assert.equal(showAt(1).sinceDrop, -1);
});

/** The most rising edges (dark to light) of f in any one second, sampled every 4 ms over n sets. */
function flashesPerSecond(f, sets = 2) {
  const step = 4, end = sets * SET_BARS * 4 * BEAT_MS;
  const rises = [];
  let prev = 0;
  for (let ms = 0; ms < end; ms += step) {
    const v = f(showAt(ms));
    if (v > 0.5 && prev <= 0.5) rises.push(ms);
    prev = v;
  }
  let most = 0;
  for (let i = 0, j = 0; i < rises.length; i++) {
    while (rises[i] - rises[j] >= 1000) j++;
    most = Math.max(most, i - j + 1);
  }
  return most;
}

test("the lights: never more than 3 flashes a second, and calm lights never flash at all", () => {
  assert.equal(FLASH_LIMIT, 3);
  const party = flashesPerSecond((s) => flashAt(s, false));
  assert.ok(party > 0, "party lights do strobe");
  assert.ok(party <= FLASH_LIMIT, `strobe: ${party} a second`);
  assert.ok(flashesPerSecond((s) => pulseAt(s, false)) <= FLASH_LIMIT, "the beat's pulse");
  for (let ms = 0; ms < SET_BARS * 4 * BEAT_MS; ms += 7) assert.equal(flashAt(showAt(ms), true), 0);
  assert.ok(flashesPerSecond((s) => pulseAt(s, true)) <= 1, "calm lights swell at most once a second");
});

test("world: the welcome and every pong carry the server's clock", async () => {
  const clock = clockAt();
  const s = store(clock);
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5 });
  try {
    const ws = fakeSocket();
    await world.connect(ws, reqAs(7));
    ws.msg({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0 });
    assert.equal(ws.last("welcome").now, clock());
    clock.advance(1234);
    ws.msg({ t: "ping", at: 42 });
    const pong = ws.last("pong");
    assert.equal(pong.at, 42);
    assert.equal(pong.now, clock());
  } finally {
    world.stop();
    s.close();
  }
});

test("world: space is flown into, but a warp into the Holo Moon lands in the club (and only there), wherever it is", async () => {
  const clock = clockAt(T0 + 5 * 3_600_000);
  const s = store(clock);
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, sky: SKY });
  const at = (l) => {
    const w = fromMoon(O.at(clock()), { x: l[0], y: l[1], z: l[2] });
    return [w.x, w.y, w.z].map((v) => Math.round(v * 100) / 100);
  };
  const spot = [H.dance.x, H.floorY, H.dance.z + H.dance.r + 12]; // where the Menu's warp lands (space.js clubSpot)
  try {
    const ws = fakeSocket();
    await world.connect(ws, reqAs(7));
    ws.msg({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0 });
    const warpTo = (msg, l) => {
      clock.advance(3000);
      ws.msg({ t: "region", region: "space", ...msg });
      clock.advance(100);
      ws.clear();
      ws.msg({ t: "mv", p: at(l), ry: 0, a: 0 });
      return ws.last("err")?.code ?? null;
    };
    assert.equal(warpTo({}, spot), "clamped", "a region message for space alone lets no warp through");
    assert.equal(warpTo({ to: "holomoon" }, spot), null, "a warp into the Holo Moon lands at the back of its dance floor");
    clock.advance(100);
    ws.msg({ t: "mv", p: at([0, H.floorY, -60]), ry: 0, a: 0 });
    assert.equal(ws.last("err")?.code, "clamped", "one warp, no more");
    assert.equal(warpTo({ to: "holomoon" }, [0, H.floorY, H.door.z0 + 4]), null, "…or in its door's tunnel (a friend there)");
    assert.equal(warpTo({ to: "holomoon" }, [0, M.r + 2, 0]), "clamped", "not on its top");
    assert.equal(warpTo({ to: "holomoon" }, [0, 0, (H.Ri + H.R) / 2]), "clamped", "not in its rock");
    assert.equal(warpTo({ to: "holomoon" }, [0, 0, M.r + 40]), "clamped", "not out in space beside it");
    assert.equal(warpTo({ to: "elsewhere" }, spot), "clamped", "only the Holo Moon");
    // hours later the moon is far round its orbit, and the club is still where the warp lands
    clock.advance(7 * 3_600_000);
    assert.equal(warpTo({ to: "holomoon" }, spot), null, "the club, wherever the moon has got to");
    // the sky lookup agrees with the client's spot maths
    assert.ok(SKY.inClub(at(spot), clock()) && !SKY.inClub(at([0, M.r + 2, 0]), clock()));
  } finally {
    world.stop();
    s.close();
  }
});

test("the club's shaders never take pow of a negative: under MSAA that is a NaN, which bloom spreads over the whole screen", () => {
  // 2026-11-26: the light washes' pow(1.0 - vUv.y, 1.6) read a hair past the edge, and every top-tier screen within
  // 700 m of the moon went black (game/tools/moon-flight.mjs found it). A base must be clamped, or one known to be.
  const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js", "meta", "holomoon.js"), "utf8");
  const safe = new Set(["across", "run"]); // across: clamped where it's made; run: a fract()
  const pows = [...src.matchAll(/pow\(([^,]+),/g)].map((m) => m[1].trim());
  assert.ok(pows.length >= 4, "the shaders' pows were found");
  for (const b of pows) assert.ok(/^(clamp|max|fract|abs)\(/.test(b) || safe.has(b), `pow(${b}, …) can go negative: clamp it`);
  assert.match(src, /float across = clamp\(/);
  assert.match(src, /float run = fract\(/);
});

test("the moon and its club wear SendRH's colours: greens and white on near-black, no pink, cyan or violet", () => {
  // owner 2026-12-08: "Make the moon sendRH colors". Every colour painted on the moon (its shell, craters' neon, limb,
  // halo, the sky's glow round it) and every stop of the club's light show leads with green or is white.
  const js = (...p) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js", ...p), "utf8");
  const vecs = (src) => [...src.matchAll(/vec3\(([^()]+)\)/g)].map((m) => m[1].split(",").map(Number)).filter((v) => v.length === 3 && v.every(Number.isFinite) && v.every((x) => x <= 1.5));
  const sendrh = ([r, g, b]) => g >= Math.max(r, b) - 0.02; // green leads, or white
  const space = js("meta", "space.js");
  const shell = ["moonFrag", "haloFrag"].map((n) => space.match(new RegExp(`const ${n} = /\\* glsl \\*/ \`([\\s\\S]*?)\`;`))[1]).join("\n");
  const painted = vecs(shell).filter((v) => !v.every(Number.isInteger)); // (not the noise's cell offsets)
  assert.ok(painted.length >= 8, "the moon's colours were found");
  for (const v of painted) assert.ok(sendrh(v), `the moon paints vec3(${v}): not SendRH green or white`);
  assert.match(space, /uDoorCol: \{ value: new THREE\.Color\(PAL\.acid\)/, "the door's frame glows acid green");
  const sky = js("meta", "daynight.js").match(/col \+= vec3\(([^()]+)\) \* exp\(-md/);
  assert.ok(sky && sendrh(sky[1].split(",").map(Number)), "the sky's glow round the moon is green");
  // the club: pal()'s stops, varied (a white, at least three greens), and the CPU's loop the same colours in order
  const club = js("meta", "holomoon.js");
  const stops = [...club.matchAll(/c\d = vec3\(([^()]+)\)/g)].map((m) => m[1].split(",").map(Number));
  assert.equal(stops.length, 5);
  for (const v of stops) assert.ok(sendrh(v), `the show's stop vec3(${v}) is not SendRH green or white`);
  assert.ok(stops.some((v) => Math.min(...v) > 0.85), "white is in the show");
  assert.ok(stops.filter((v) => v[1] > Math.max(v[0], v[2]) + 0.1).length >= 3, "three greens at least");
  const PAL = Object.fromEntries([...js("meta", "mats.js").match(/export const PAL = \{([\s\S]*?)\};/)[1].matchAll(/(\w+): "(#[0-9a-f]{6})"/g)].map((m) => [m[1], m[2]]));
  const show = club.match(/const SHOW = \[([^\]]+)\]/)[1].split(",").map((s) => s.trim()).map((s) => (s.startsWith("PAL.") ? PAL[s.slice(4)] : s.replace(/"/g, "")));
  assert.equal(show.length, 5);
  show.forEach((hex, i) => {
    const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
    rgb.forEach((c, k) => assert.ok(Math.abs(c - stops[i][k]) < 0.02, `SHOW[${i}] ${hex} is pal()'s stop ${i} vec3(${stops[i]})`));
  });
  assert.doesNotMatch(club, /PAL\.(magenta|cyan|pink)|#ff2bd6|#00e5ff|#7f40ff/, "no pink, cyan or violet left in the club");
});

test("flags on the moon: first visits from kept moves, a flag where the server last saw you, one per Send ID", async () => {
  const clock = clockAt(T0 + 3 * 3_600_000);
  const s = store(clock);
  const moonFlags = createMoonFlags({ db: s.db, sky: SKY, clock });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, sky: SKY, moonFlags });
  // a spot on the moon's top now, from moon-local (x, z)
  const top = (x, z, up = 0.05) => {
    const w = fromMoon(O.at(clock()), { x, y: topY(M, x, z) + up, z });
    return [w.x, w.y, w.z].map((v) => Math.round(v * 100) / 100);
  };
  const join = async (account, p) => {
    const ws = fakeSocket();
    await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region: "space", p, ry: 0 });
    return ws;
  };
  try {
    const first = await join(7, top(10, 5));
    const firstAt = clock();
    clock.advance(200);
    first.msg({ t: "mv", p: top(10.2, 5), ry: 0, a: 1 }); // a kept move on the moon: its first visit
    assert.equal(moonFlags.firstVisit(7), firstAt + 200);
    first.close?.();
    clock.advance(26 * 3_600_000); // a day later, back on the moon's top (the moon has gone right round and on)
    const seven = await join(7, top(10.4, 5.2));
    const guest = await join(0, top(30, -20));
    clock.advance(200);
    seven.msg({ t: "mv", p: top(10.5, 5.2), ry: 1, a: 0 });
    seven.msg({ t: "moonFlag", op: "plant" });
    const up = seven.last("moonFlagUp");
    assert.ok(up, `a plant on the top is heard: ${JSON.stringify(seven.sent.slice(-3))}`);
    assert.equal(up.flag.id, 7);
    assert.equal(up.flag.name, "@player7");
    assert.equal(up.flag.first, firstAt + 200, "the flag carries the first visit, not today");
    near(up.flag.x, 10.5, 0.05, "where you stood, in the moon's frame (x)");
    near(up.flag.z, 5.2, 0.05, "(z)");
    assert.equal(up.moved, false);
    assert.ok(guest.last("moonFlagUp"), "everyone in the world hears it, guests too");
    // guests can't plant
    guest.msg({ t: "moonFlag", op: "plant" });
    assert.equal(guest.last("moonFlagNo")?.why, "guest", "a guest is told to sign up, not given an error");
    assert.match(guest.last("moonFlagNo").msg, /Sign in with SendRH.com to plant a flag/);
    assert.equal(guest.last("err"), undefined);
    // not on anyone else's flag
    const eight = await join(8, top(11.5, 5.5));
    eight.msg({ t: "moonFlag", op: "plant" });
    assert.match(eight.last("moonFlagNo")?.msg ?? "", /@player7's flag/);
    clock.advance(1000);
    eight.msg({ t: "mv", p: top(16, 5.5), ry: 0, a: 1 });
    eight.msg({ t: "moonFlag", op: "plant" });
    assert.equal(eight.last("moonFlagUp")?.flag.id, 8);
    near(eight.last("moonFlagUp").flag.first, clock(), 1, "planting is a visit too (its first)");
    // off the top: no flag
    const nine = await join(9, top(0, 0, 40));
    nine.msg({ t: "moonFlag", op: "plant" });
    assert.match(nine.last("moonFlagNo")?.msg ?? "", /Stand on the top/);
    // planting again moves your one flag (its first visit unchanged)
    clock.advance(5000);
    seven.msg({ t: "mv", p: top(10.5, 9), ry: 0, a: 1 });
    seven.msg({ t: "moonFlag", op: "plant" });
    const moved = seven.last("moonFlagUp");
    assert.equal(moved.moved, true);
    near(moved.flag.z, 9, 0.05, "moved");
    assert.equal(moved.flag.first, firstAt + 200);
    seven.msg({ t: "moonFlag", op: "list" });
    const list = seven.last("moonFlags").flags;
    assert.deepEqual(list.map((f) => f.id).sort(), [7, 8], "one flag each");
  } finally {
    world.stop();
    s.close();
  }
});

test("flags on the moon: the rules and the words (moonflag-site.js)", () => {
  assert.ok(onTop(M, { x: 0, y: M.r + 0.1, z: 0 }) && onTop(M, { x: 50, y: topY(M, 50, 20) + 1, z: 20 }));
  assert.ok(!onTop(M, { x: 0, y: M.r + FLAG.stand + 1, z: 0 }), "flying over it");
  assert.ok(!onTop(M, { x: M.r * M.walk + 1, y: 30, z: 0 }), "its steep sides");
  assert.equal(flagDay(Date.UTC(2026, 11, 8, 23, 59)), "8 Dec 2026");
  assert.deepEqual(flagLines({ id: 7, name: "@send", first: Date.UTC(2026, 11, 8) }), { name: "@send", id: "Send ID #7", first: "First on the moon 8 Dec 2026" });
  assert.equal(flagLines({ id: 9, name: "Send ID #9", first: 0 }).id, "", "no handle: the Send ID once");
});
