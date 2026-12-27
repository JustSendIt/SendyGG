// Send Royale's rides (the owner, 2026-12-15: "Add in all of our vehicles for users to ride around on in the Battle
// Royal also and allow users to shoot while riding"): every island parks all six of the Universe's vehicles where they
// make sense, from a random stream of their own (the loot never moves for them); the server says who rides what (the
// first to ask), holds each kind to its own top speed, lets a rider shoot from a moving ride, keeps a jet ski on the sea,
// and parks a ride where its rider got off, or fell.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueOf, createIsland, SEA_Y } from "../../public/js/meta/royale/map.js";
import { GUNS } from "../../public/js/meta/royale/arsenal.js";
import { VEHICLE } from "../../public/js/meta/royale/rules.js";
import { createMatch, RIDE } from "../royale-match.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));
const DT = 1 / 30;
const KINDS = ["bike", "moto", "atv", "sled", "jetski", "car"];

test("royale rides: every island parks all six kinds, on open ground (a jet ski on the sea), the same from the same seed", () => {
  for (const seed of [1, 99, 123456]) {
    const m = createIsland(seed, CAT), again = createIsland(seed, CAT);
    assert.deepEqual(m.rides, again.rides, "the same island, the same rides");
    assert.ok(m.rides.length >= 40 && m.rides.length <= 90, `${m.rides.length} rides`);
    for (const k of KINDS) assert.ok(m.rides.some((r) => r.kind === k), `seed ${seed}: a ${k}`);
    for (const r of m.rides) {
      const h = m.heightAt(r.x, r.z);
      if (r.kind === "jetski") assert.ok(h < SEA_Y - 1.2 && r.y === SEA_Y, `${r.id} afloat`);
      else {
        assert.ok(h > SEA_Y + 0.8 && Math.abs(r.y - h) < 0.02, `${r.id} on land`);
        assert.ok(!m.solidAt(r.x, r.y + 1, r.z, 1) && !m.postAt(r.x, r.y + 1, r.z, 1), `${r.id} not in a wall`);
      }
    }
    assert.equal(new Set(m.rides.map((r) => r.id)).size, m.rides.length);
  }
});

test("royale rides: the loot is rolled before the rides, from a stream of its own (a ride never moves a chest)", () => {
  const src = readFileSync(path.join(GAME, "public/js/meta/royale/map.js"), "utf8");
  const ridesAt = src.indexOf("const rr = mulberry((seed ^ 0x7e41c0de) >>> 0)");
  assert.ok(ridesAt > src.indexOf("loot.forEach((l, i) => (l.id = `l${i}`));") && ridesAt > src.indexOf("function scatter("), "after the loot and the trees");
  assert.ok(!/\brand\(\)/.test(src.slice(ridesAt, src.indexOf("const seaAt", ridesAt))), "and never the island's own stream");
});

/** A match with `me` standing on a long straight bit of road, the others out, a moto parked at their feet. */
function onRoad(kind = "moto", seed = 4242) {
  const M = createMatch({ id: "ride", seed, catalogue: CAT, people: [{ pid: "me", name: "Me" }, { pid: "you", name: "You" }], fill: false });
  const map = M.map;
  let run = null;
  for (const R of map.roads) {
    for (let i = 2; i + 4 < R.pts.length && !run; i++) {
      const [a, b] = [R.pts[i], R.pts[i + 4]], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 60) continue;
      const pts = Array.from({ length: 31 }, (_, k) => [a[0] + (dx * k) / 30, a[1] + (dz * k) / 30]);
      if (pts.every(([x, z]) => !M.blocked(x, z) && map.heightAt(x, z) > 1) && Math.abs(map.heightAt(...a) - map.heightAt(...b)) < 6) run = { a, dx: dx / L, dz: dz / L, L };
    }
    if (run) break;
  }
  assert.ok(run, "a straight run of road");
  const me = M.players.get("me"), you = M.players.get("you");
  const put = (p, x, z) => Object.assign(p, { state: "ground", x, z, y: map.heightAt(x, z), hist: [], mvAt: M.t, lastMv: M.t, out: [] });
  M.t = 300;
  put(me, run.a[0], run.a[1]);
  put(you, run.a[0] + run.dz * 3, run.a[1] - run.dx * 3);
  // a ride of `kind` parked right here (the island's own, moved: the server's list is the one that counts)
  const v = [...M.vehs.values()].find((r) => r.kind === kind);
  Object.assign(v, { x: me.x + 1, z: me.z, y: map.heightAt(me.x + 1, me.z) });
  return { M, me, you, v, run, map };
}
/** Rides `p` along the run at `speed` m/s for `secs` s, a move each frame (the server's clock kept with them). */
function drive(M, p, run, speed, secs, from = 0) {
  let d = from;
  for (let i = 0; i < Math.round(secs / DT); i++) {
    M.t += DT;
    d += speed * DT;
    const x = run.a[0] + run.dx * d, z = run.a[1] + run.dz * d;
    M.input(p.pid, { t: "mv", p: [x, M.map.heightAt(x, z), z], r: Math.atan2(run.dx, run.dz), a: 52 });
  }
  return d;
}

test("royale rides: the first to ask gets on; too far, taken or already riding is refused, and told where it really is", () => {
  const { M, me, you, v } = onRoad();
  M.input("you", { t: "ride", v: v.id }); // (3 m off, and the moto 1 m the other way: just out of reach? no: 3.2 m, in reach)
  assert.equal(v.by, "you", "you were first");
  M.input("me", { t: "ride", v: v.id });
  assert.equal(me.ride ?? null, null, "taken");
  assert.ok(me.out.some((m) => m.t === "veh" && m.id === v.id && m.by === "you"), "its page hears who has it");
  M.input("you", { t: "ride" }); // (off)
  assert.equal(v.by, null);
  const far = [...M.vehs.values()].find((r) => r !== v && Math.hypot(r.x - me.x, r.z - me.z) > 50);
  M.input("me", { t: "ride", v: far.id });
  assert.equal(far.by, null, "too far to get on");
  M.input("me", { t: "ride", v: v.id });
  assert.equal(v.by, "me");
  assert.equal(me.ride, v);
});

test("royale rides: each kind's top speed, never faster; on foot it's a run", () => {
  for (const kind of ["moto", "car", "bike"]) {
    const { M, me, v, run } = onRoad(kind);
    M.input("me", { t: "ride", v: v.id });
    const top = RIDE[kind] * 0.97;
    const want = Math.min(run.L - 2, top * 1.5);
    drive(M, me, run, top, want / top);
    assert.ok(Math.hypot(me.x - run.a[0], me.z - run.a[1]) > want - 1, `${kind} at ${top.toFixed(1)} m/s: rides on`);
    assert.ok(Math.abs(v.x - me.x) < 0.01 && Math.abs(v.z - me.z) < 0.01, "the ride goes with its rider");
    me.out = [];
    const x0 = me.x;
    M.t += DT;
    M.input("me", { t: "mv", p: [me.x + run.dx * RIDE[kind] * 4 * DT * 30, me.y, me.z + run.dz * RIDE[kind] * 4 * DT * 30], a: 52 });
    assert.equal(me.x, x0, `${kind} at 4× its top speed: put back`);
    assert.ok(me.out.some((m) => m.t === "snap"));
  }
  const { M, me, run } = onRoad();
  const x0 = me.x;
  drive(M, me, run, 30, 0.5);
  assert.ok(Math.hypot(me.x - x0, me.z - run.a[1]) < 25, "on foot, 30 m/s is refused");
});

test("royale rides: a rider shoots from a moving ride; no pickups, chests or heals while riding", () => {
  const { M, me, v, run } = onRoad("moto");
  me.slots[0] = { id: "assault", rarity: 0, mag: 30 };
  me.cur = 0;
  M.input("me", { t: "ride", v: v.id });
  drive(M, me, run, 30, 1);
  // its page a moment ahead: 6 m on from where the server has it
  M.input("me", { t: "shot", o: [me.x + run.dx * 6, me.y + 1.5, me.z + run.dz * 6], d: [run.dx, 0, run.dz] });
  assert.equal(me.slots[0].mag, 29, "a rider's shot flies");
  M.t += 1;
  M.input("me", { t: "shot", o: [me.x + run.dx * 40, me.y + 1.5, me.z + run.dz * 40], d: [run.dx, 0, run.dz] });
  assert.equal(me.slots[0].mag, 29, "but not from 40 m off");
  // on foot, 6 m off is too far
  M.input("me", { t: "ride" });
  me.spd = 0;
  M.t += 1;
  M.input("me", { t: "shot", o: [me.x + 6, me.y + 1.5, me.z], d: [1, 0, 0] });
  assert.equal(me.slots[0].mag, 29, "on foot, from where it stands");
  // riding: no gear
  M.input("me", { t: "ride", v: v.id });
  me.items.bandage = 2;
  me.hp = 50;
  assert.equal(M.use(me, "bandage"), false, "no heal on a ride");
  const d = [...M.drops.values()][0];
  Object.assign(d, { x: me.x, y: me.y, z: me.z });
  assert.equal(M.pick(me, d.id), false, "no pickups on a ride");
});

test("royale rides: off, or out, the ride parks where its rider was; a jet ski stays on the sea", () => {
  const { M, me, you, v, run } = onRoad("atv");
  M.input("me", { t: "ride", v: v.id });
  drive(M, me, run, 20, 1);
  M.input("me", { t: "ride" });
  assert.equal(v.by, null);
  assert.ok(Math.abs(v.x - me.x) < 0.01 && Math.abs(v.z - me.z) < 0.01, "parked where it got off");
  assert.ok(you.out.some((m) => m.t === "veh" && m.id === v.id && m.by === null && Math.abs(m.p[0] - me.x) < 0.01), "and everyone hears where");
  M.input("me", { t: "ride", v: v.id });
  M.hurt(me, 1e6, you, "gun");
  assert.equal(me.alive, false);
  assert.equal(v.by, null, "a fallen rider's ride is free");
  // a jet ski on land
  const { M: M2, me: me2, run: run2 } = onRoad("moto"); // (the jet skis left where the island moored them)
  const js = [...M2.vehs.values()].find((r) => r.kind === "jetski");
  Object.assign(me2, { x: js.x, z: js.z, y: SEA_Y });
  M2.input("me", { t: "ride", v: js.id });
  assert.equal(js.by, "me");
  me2.out = [];
  M2.t += DT;
  const [lx, lz] = run2.a;
  const x0 = me2.x;
  M2.input("me", { t: "mv", p: [lx, M2.map.heightAt(lx, lz), lz], a: 24 });
  assert.equal(me2.x, x0, "a jet ski doesn't drive up the road");
});

test("royale rides: the page hears every ride at hello, and 'ride' crosses to the match", () => {
  const { M } = onRoad();
  const h = M.hello("me");
  assert.equal(h.rides.length, M.vehs.size);
  assert.deepEqual(h.rides[0].slice(6), [100, 0, 0], "its shield whole, not burning, not gone");
  const src = readFileSync(path.join(GAME, "meta/royale.mjs"), "utf8");
  assert.match(src, /const MATCH_OPS = new Set\(\["mv", "ride",/);
});

test("royale rides: every ride's own top speed fits under the match's limit for it (its page never outruns the server)", async () => {
  const read = (p) => import(path.join(GAME, "public/js/meta", p));
  const [{ BIKE }, { MOTO }, { ATV }, { SLED }, { JET }] = await Promise.all(["bike/physics.js", "moto/physics.js", "atv/physics.js", "sled/physics.js", "jetski/physics.js"].map(read));
  for (const [kind, vMax] of [["bike", BIKE.vMax], ["moto", MOTO.vMax], ["atv", ATV.vMax], ["sled", SLED.vMax], ["jetski", JET.vMax]]) assert.ok(vMax <= RIDE[kind], `${kind}: ${vMax} m/s ≤ ${RIDE[kind]}`);
  // the car (car.js, which needs a browser): its own cap, read from its source
  const car = readFileSync(path.join(GAME, "public/js/meta/royale/car.js"), "utf8");
  assert.ok(Number(/export const CAR_TOP = (\d+)/.exec(car)?.[1]) <= RIDE.car);
});

test("royale rides: the page wires them in (asked as you get on, before your move; the server's word; others' wraps)", () => {
  const src = (p) => readFileSync(path.join(GAME, "public/js/meta", p), "utf8");
  const game = src("royale/game.js"), rides = src("royale/rides.js");
  assert.ok(game.indexOf("rides.update(dt, t, reduced)") < game.indexOf('net.send({ t: "mv"'), "the get-on goes before the move onto it");
  assert.match(game, /case "veh": return rides\.veh\(m\);/);
  assert.match(game, /rides\.sync\(m\.rides\)/);
  assert.match(game, /wrapOfLook\(r\.look\)/);
  assert.match(game, /if \(rides\.on\) return; \/\/ \(off it first: E\)/);
  for (const k of ["bike", "moto", "atv", "sled", "jetski", "car"]) assert.match(rides, new RegExp(`\\b${k}: \\[`), `${k} loads`);
  // each Universe ride module takes the match's say on who may ride (free), its sea level and no world edge
  for (const f of ["bike/index.js", "moto/index.js", "atv/index.js", "sled/index.js", "jetski.js"]) {
    const s = src(f);
    assert.match(s, /enabled: \(\) => \(ride \? ride === k : free\(k\.i\) && /, f);
    assert.match(s, /hullAt: \(i\) => \w+\[i\]\?\.h \?\? null,\n\s+rideIndex: \(\) => \(ride \? ride\.i : -1\),\n\s+getOff: /, f);
    // (their own `riding` and `hull` getters, later in the same object, are untouched: theirs, and they'd win)
    const ret = s.slice(s.lastIndexOf("\n", s.indexOf("hullAt: (i) =>")));
    assert.equal((ret.match(/\n    (?:get )?(?:hullAt|rideIndex|getOff)\b/g) ?? []).length, 3, `${f}: no second hullAt, rideIndex or getOff`);
    assert.ok(!/\bWATER_Y\b/.test(s.slice(s.indexOf("}) {", s.indexOf("export function create")))), `${f}: the sea level it's given`); // (its default, WATER_Y, in the list)
  }
});

test("royale rides: a car on the island's open ground drives on the Circuit's own physics (no NaN), uphill slower than down", async () => {
  const { createCar, stepCar } = await import(path.join(GAME, "public/js/meta/circuit/physics.js"));
  const { carById } = await import(path.join(GAME, "public/js/meta/circuit/cars.js"));
  const { openDeck } = await import(path.join(GAME, "public/js/meta/royale/deck.js"));
  const run = (groundAt, yaw) => {
    const T = openDeck(groundAt), c = createCar(carById("driftline"), { x: 0, y: groundAt(0, 0), z: 0, yaw });
    for (let i = 0; i < 180; i++) stepCar(c, 1 / 60, { thr: 1, brake: 0, steer: 0 }, T);
    return c;
  };
  const flat = run(() => 3, 0);
  assert.ok([flat.x, flat.y, flat.z, flat.vx, flat.vz].every(Number.isFinite), "no NaN");
  assert.ok(flat.z > 10 && Math.abs(flat.y - 3) < 0.01, `3 s of throttle on the flat: ${flat.z.toFixed(1)} m`);
  const hill = (x, z) => z * 0.15; // (a 15% grade rising along +z)
  const up = run(hill, 0), down = run(hill, Math.PI);
  assert.ok(Math.abs(up.z) < Math.abs(down.z), `up ${up.z.toFixed(1)} m, down ${(-down.z).toFixed(1)} m`);
  assert.ok(Math.abs(up.y - hill(up.x, up.z)) < 0.05, "on the ground, up the hill");
});

test("royale rides: through the real server and its match thread, the page hears every ride at its intro and a 'ride' gets an answer", async (t) => {
  const { createRoyale, ROYALE_SERVER } = await import("../royale.mjs");
  const { EventEmitter } = await import("node:events");
  let now = 2_000_000;
  const R = createRoyale({ clock: () => now, score: () => 0, log: () => {} });
  t.after(() => R.stop());
  const ws = new EventEmitter();
  ws.sent = [];
  ws.send = (s) => ws.sent.push(JSON.parse(s));
  ws.ping = () => {};
  ws.close = ws.terminate = () => ws.emit("close");
  ws.say = (m) => ws.emit("message", Buffer.from(JSON.stringify(m)));
  const batched = () => ws.sent.filter((m) => m.t === "b").flatMap((m) => m.m);
  const until = async (f, ms = 15000) => {
    const t0 = Date.now();
    while (!f()) {
      if (Date.now() - t0 > ms) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  await R.connect(ws, {}, async () => null);
  ws.say({ t: "queue", mode: "solo" });
  now += ROYALE_SERVER.quietMs + 1;
  R.tick();
  await until(() => batched().some((m) => m.t === "match"));
  const intro = batched().find((m) => m.t === "match");
  assert.ok(intro.rides.length >= 40, `${intro.rides.length} rides at the intro`);
  const [id, by] = intro.rides[0];
  assert.equal(by, null, "nobody rides one before the drop");
  // on the rocket, asking for one: the match thread hears it and answers where it really is (nobody on it)
  ws.say({ t: "ride", v: id });
  await until(() => batched().some((m) => m.t === "veh" && m.id === id));
  const v = batched().find((m) => m.t === "veh" && m.id === id);
  assert.equal(v.by, null);
  assert.equal(v.p.length, 3);
  ws.say({ t: "leave" });
  await until(() => R.stats().matches.length === 0);
});

test("royale rides: no fresh run for getting on, a reload carries on, a page back is on foot, shots from about where it is", () => {
  const { M, me, v, run } = onRoad("moto");
  me.slots[0] = { id: "assault", rarity: 0, mag: 12 };
  me.cur = 0;
  // (getting off and on again between moves gave a full run each time: a teleport)
  me.bank = 0.2;
  me.reloadAt = M.t + 1;
  M.input("me", { t: "ride", v: v.id });
  assert.equal(v.by, "me");
  assert.equal(me.bank, 0.2, "the run it had, no more");
  assert.equal(me.reloadAt, M.t + 1, "its reload goes on (its page's bar is right)");
  me.reloadAt = 0;
  me.bank = 1.5;
  drive(M, me, run, 30, 1);
  const x0 = me.x, z0 = me.z;
  let went = 0; // (20 m moves in one tick, off and on again before each: 1.5 s of run covers three at most)
  for (let i = 0; i < 8; i++) {
    M.input("me", { t: "ride" });
    M.input("me", { t: "ride", v: v.id });
    const x = x0 + run.dx * (i % 2 ? 0 : 20), z = z0 + run.dz * (i % 2 ? 0 : 20);
    M.input("me", { t: "mv", p: [x, M.map.heightAt(x, z), z], r: 0, a: 52 });
    if (Math.hypot(me.x - x, me.z - z) < 0.01 && i % 2 === went % 2) went++;
  }
  assert.ok(went <= 4, `${went} of 8 went: toggling never refilled the run`);
  assert.equal(v.by, "me");
  // a rider's shot: ahead along its way, never from above it or off to the side
  drive(M, me, run, 30, 0.5, 30);
  const shot = (o) => (M.t += 1, M.input("me", { t: "shot", o, d: [run.dx, 0, run.dz] }), me.slots[0].mag);
  let mag = me.slots[0].mag; // (its speed: 30 m/s along the run)
  assert.equal(shot([me.x + run.dx * 6, me.y + 1.5, me.z + run.dz * 6]), mag - 1, "6 m ahead: its page a moment on");
  mag -= 1;
  assert.equal(shot([me.x, me.y + 1.5 + 14, me.z]), mag, "not from 14 m over it");
  assert.equal(shot([me.x + run.dz * 12, me.y + 1.5, me.z - run.dx * 12]), mag, "not from 12 m off to the side");
  assert.equal(shot([me.x - run.dx * 9, me.y + 1.5, me.z - run.dz * 9]), mag, "not from behind it");
  // a page back (a reload while riding) starts on foot: the server lets its ride go too
  M.hello("me");
  assert.equal(me.ride, null);
  assert.equal(v.by, null);
});

test("royale rides: a land ride never crosses the deep sea; a jet ski does", () => {
  const { M, me, map } = onRoad("car");
  const c = map.center ?? [2048, 2048];
  let sea = null;
  for (let a = 0; a < 6.28 && !sea; a += 0.1) for (let r = 300; r < 2400; r += 10) {
    const x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
    if (map.heightAt(x, z) < SEA_Y - 6 && map.heightAt(x + Math.cos(a) * 12, z + Math.sin(a) * 12) < SEA_Y - 6) { sea = { x, z, dx: Math.cos(a), dz: Math.sin(a) }; break; }
  }
  assert.ok(sea, "deep sea");
  for (const kind of ["car", "jetski"]) {
    const v = [...M.vehs.values()].find((r) => r.kind === kind && !r.by);
    Object.assign(me, { state: "ground", x: sea.x, z: sea.z, y: SEA_Y + 0.3, hist: [], ride: null, bank: 1.5, ub: 1.5, ceil: Infinity, airT: 0 });
    Object.assign(v, { x: sea.x, z: sea.z, y: SEA_Y });
    M.t += 1;
    M.input("me", { t: "ride", v: v.id });
    assert.equal(v.by, "me", kind);
    M.t += 0.2;
    M.input("me", { t: "mv", p: [sea.x + sea.dx * 5, SEA_Y + 0.3, sea.z + sea.dz * 5], r: 0, a: kind === "car" ? 66 : 23 });
    const moved = Math.hypot(me.x - sea.x, me.z - sea.z);
    if (kind === "car") assert.equal(moved, 0, "a car out on the deep sea: refused");
    else assert.ok(moved > 4, `a jet ski: ${moved.toFixed(1)} m`);
    M.input("me", { t: "ride" });
  }
});

test("royale rides: a parked one is solid on foot: you walk round it, never through, and stay in reach to get on", async () => {
  const { roundHull } = await import("../../public/js/meta/royale/rides.js");
  for (const [kind, reach] of [["bike", 2.4], ["moto", 2.6], ["atv", 2.8], ["sled", 3.2], ["jetski", 3.6], ["car", 3.4]]) for (const yaw of [0, 0.7, 2.4, -1.9]) {
    const h = { x: 100, y: 5, z: 50, yaw };
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, p = { x: 100 + Math.cos(a) * 6, y: 5.05, z: 50 + Math.sin(a) * 6 };
      let nearest = 9;
      for (let i = 0; i < 90; i++) { const d = Math.hypot(100 - p.x, 50 - p.z) || 1; (p.x += ((100 - p.x) / d) * 8.8 / 30), (p.z += ((50 - p.z) / d) * 8.8 / 30), roundHull(p, h, kind, 12 / 30); if (i > 20) nearest = Math.min(nearest, Math.hypot(100 - p.x, 50 - p.z)); assert.ok(Number.isFinite(p.x + p.z)); }
      assert.ok(nearest > 0.5 && nearest < reach, `${kind}: sprinting at it leaves you ${nearest.toFixed(2)} m from its middle`);
    }
    const over = { x: 100, y: 8, z: 50 };
    assert.equal(roundHull(over, h, kind, 1), false, "well over it: nothing moves you");
  }
});

test("royale rides: a chest is solid too, still in reach to open, and never puts you into a wall", async () => {
  const { roundHull } = await import("../../public/js/meta/royale/rides.js");
  const h = { x: 10, y: 2, z: 10, yaw: 0.6 };
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, p = { x: 10 + Math.cos(a) * 5, y: 2, z: 10 + Math.sin(a) * 5 };
    let nearest = 9;
    for (let i = 0; i < 90; i++) { const d = Math.hypot(10 - p.x, 10 - p.z) || 1; (p.x += ((10 - p.x) / d) * 8.8 / 30), (p.z += ((10 - p.z) / d) * 8.8 / 30), roundHull(p, h, "chest", 12 / 30); if (i > 20) nearest = Math.min(nearest, Math.hypot(10 - p.x, 10 - p.z)); }
    assert.ok(nearest > 0.4 && nearest < 3, `${nearest.toFixed(2)} m from its middle`);
  }
  const p = { x: 10, y: 2, z: 10.2 };
  assert.equal(roundHull(p, h, "chest", 1, () => true), true);
  assert.deepEqual(p, { x: 10, y: 2, z: 10.2 }, "a wall there: you stay where you were");
});

/** `you` shoots at `me` (a gun with no spread to speak of, aimed for the first time), n times; at: what's aimed at. */
function shootAt(M, you, me, n, at = [0, 0.7, 0]) {
  const id = Object.keys(GUNS).find((k) => !GUNS[k].speed && GUNS[k].pellets === 1 && GUNS[k].burst <= 1 && GUNS[k].dmg < 40);
  Object.assign(you, { slots: [{ id, rarity: 0, mag: 99 }, null, null, null, null], cur: 0, reloadAt: 0, using: null });
  let hits = 0;
  for (let k = 0; k < n && me.alive; k++) {
    M.t += 3;
    you.nextShot = 0, you.heat = 0, you.spd = 0;
    const o = { x: you.x, y: you.y + 1.5, z: you.z }, d = [me.x + at[0] - o.x, me.y + at[1] - o.y, me.z + at[2] - o.z], L = Math.hypot(...d);
    const h0 = me.hp + me.sh + (me.ride?.sh ?? 0);
    M.shoot(you, { x: d[0] / L, y: d[1] / L, z: d[2] / L }, true);
    if (me.hp + me.sh + (me.ride?.sh ?? 0) < h0) hits++;
  }
  return hits;
}

test("royale vehicles: riding is worth a 100 shield, taken before yours; at nothing it breaks down, burns, and nobody rides it again", () => {
  assert.deepEqual(VEHICLE, { shield: 100, fuse: 30, blast: 10, hurt: 50 }, "the owner's numbers");
  const { M, me, you, v } = onRoad("car");
  Object.assign(me, { hp: 100, sh: 50 });
  M.input("me", { t: "ride", v: v.id });
  assert.equal(me.ride, v);
  me.out = [], you.out = [];
  // a hit on the car itself, clear of its driver, counts
  const side = [Math.sin(me.yaw) * 1.7, 0.6, Math.cos(me.yaw) * 1.7];
  v.yaw = me.yaw;
  assert.equal(shootAt(M, you, me, 1, side), 1, "its body's a mark as good as its driver");
  assert.ok(v.sh < 100 && v.sh > 0, `the car's shield took it (${v.sh})`);
  assert.deepEqual([me.hp, me.sh], [100, 50], "you didn't");
  assert.ok(me.out.some((m) => m.t === "hurt" && m.n === 0 && m.v > 0) && you.out.some((m) => m.t === "hit" && m.v === 1), "both pages hear what took it");
  // the zone goes past it, as it does past your own shield
  let shots = 0;
  while (me.ride && shots++ < 20) shootAt(M, you, me, 1);
  assert.equal(me.ride, null, "spent: you're off it");
  assert.equal(v.sh, 0);
  assert.equal(v.by, null);
  assert.ok(me.hp + me.sh > 60, `only what was left over reached you (${me.hp} + ${me.sh})`);
  assert.ok(Math.abs(v.boomAt - (M.t + 30)) < 1e-6, "thirty seconds");
  const told = me.out.filter((m) => m.t === "veh" && m.id === v.id).at(-1);
  assert.ok(told.b > M.t && told.by == null && told.k === "you" && told.s === 0, "everyone hears it burns, and who broke it");
  for (const p of [me, you]) { p.x = v.x + 1, p.z = v.z; M.input(p.pid, { t: "ride", v: v.id }); assert.equal(p.ride ?? null, null, "nobody rides it now"); }
  assert.ok(M.hello("me").rides.find((r) => r[0] === v.id)[7] === Math.round(v.boomAt * 100) / 100, "a page that comes back hears it too");
});

test("royale vehicles: it goes up after thirty seconds: 50 health from everyone within 10 m, past their shield; a vehicle takes it for its rider; then it's gone", () => {
  const { M, me, you, v } = onRoad("moto");
  const spare = [...M.vehs.values()].find((r) => r.kind === "atv");
  const ground = (p, dx) => Object.assign(p, { x: v.x + dx, z: v.z, y: M.map.heightAt(v.x + dx, v.z), hp: 100, sh: 100, vx: 0, vz: 0, spd: 0 });
  M.input("you", { t: "ride", v: v.id });
  for (let k = 0; k < 20 && you.ride; k++) shootAt(M, me, you, 1);
  // (whatever got through is healed: the blast alone from here)
  assert.ok(v.boomAt > 0, "it burns");
  const at = v.boomAt;
  const hold = (secs) => { for (let i = 0; i < Math.round(secs / DT); i++) { M.tick(DT); for (const p of [me, you]) p.lastMv = M.t, p.tOut = 0; } };
  ground(me, 4), ground(you, 12);
  M.t = at - 1;
  hold(0.9);
  assert.deepEqual([me.hp, you.hp], [100, 100], "not a moment early");
  me.out = [];
  hold(0.3);
  assert.deepEqual([me.hp, me.sh], [50, 100], "4 m off: 50 health, whatever your shield");
  assert.deepEqual([you.hp, you.sh], [100, 100], "12 m off: nothing");
  assert.ok(me.out.some((m) => m.t === "boom" && m.g === "vehicle" && m.r === 10) && me.out.some((m) => m.t === "veh" && m.id === v.id && m.x === 1), "heard and gone");
  assert.equal(M.burning.size, 0);
  ground(me, 1);
  M.input("me", { t: "ride", v: v.id });
  assert.equal(me.ride ?? null, null, "and there's nothing left to ride");
  // on a vehicle of your own, it takes the blast; and one that was nearly done catches fire in turn
  const w = [...M.vehs.values()].find((r) => r.kind === "moto" && r !== v);
  Object.assign(w, { x: me.x + 2, z: me.z, y: me.y, sh: 0, boomAt: M.t + 0.2, broke: you }), M.burning.add(w);
  Object.assign(spare, { x: me.x, z: me.z, y: me.y, sh: 40 });
  Object.assign(me, { hp: 100, sh: 100 });
  M.input("me", { t: "ride", v: spare.id });
  assert.equal(me.ride, spare);
  hold(0.4);
  assert.deepEqual([me.hp, me.sh, spare.sh], [90, 100, 0], "40 on the vehicle, the last 10 on you");
  assert.equal(me.ride, null);
  assert.ok(M.burning.has(spare), "and now that one burns");
  // whoever broke it has the kill
  Object.assign(me, { hp: 20 }), (you.kills = 0), (spare.broke = you);
  ground(you, 40);
  M.t = spare.boomAt;
  hold(0.1);
  assert.equal(me.alive, false);
  assert.equal(you.kills, 1);
});

test("royale vehicles: computer players keep clear of one that's burning", () => {
  const M = createMatch({ id: "fire", seed: 4242, catalogue: CAT, people: [{ pid: "me", name: "Me" }] });
  const me = M.players.get("me"), v = [...M.vehs.values()].find((r) => r.kind === "car"), bots = M.all.filter((p) => p.bot).slice(0, 12);
  for (const p of M.all) if (!bots.includes(p) && p !== me) p.alive = false;
  M.t = 200;
  Object.assign(me, { state: "ground", x: v.x + 300, z: v.z, y: M.map.heightAt(v.x + 300, v.z), lastMv: 1e9 });
  bots.forEach((b, i) => {
    const a = (i / bots.length) * 6.28, [x, z] = M.freeNear(v.x + Math.cos(a) * 5, v.z + Math.sin(a) * 5);
    Object.assign(b, { state: "ground", x, z, y: M.map.heightAt(x, z), hp: 100, sh: 0, team: 7, slots: b.slots.map(() => null) });
  });
  Object.assign(v, { sh: 0, boomAt: M.t + 30 }), M.burning.add(v);
  for (let i = 0; i < 31 / DT; i++) M.tick(DT);
  assert.ok(v.gone);
  const hurt = bots.filter((b) => b.hp < 100 && b.alive).length + bots.filter((b) => !b.alive).length;
  assert.ok(hurt <= 1, `${hurt} of ${bots.length} caught by it`);
});
