// Send Royale, shooting from a car (the owner, 2026-12-29: "when they shoot they look outside of the car window to fire
// their gun"): out of the driver's window, the same on the page and the server (public/js/meta/royale/lean.js). Where a shot
// leaves from, that your own car is never in its way, what the server refuses, and who can be hit in a car.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { catalogueOf } from "../../public/js/meta/royale/map.js";
import { LEAN, SEAT, SILL, carAt, carDir, carHit, clearDir, dirOf, leanShot, leanSpot, outHit, overCar, overRoof } from "../../public/js/meta/royale/lean.js";
import { carSkin } from "../../public/js/meta/circuit/model.js";
import { createMatch } from "../royale-match.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));
const RAD = Math.PI / 180, near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m}: ${a} ~ ${b}`);
/** Every way you could aim: all round, and up and down. */
const ways = (step = 10) => { const l = []; for (let y = -180; y < 180; y += step) for (const p of [-12, -5, 0, 5, 25, 60]) l.push(dirOf([y * RAD, p * RAD])); return l; };

test("royale window: you're beside the door for anything ahead, behind or on your side; up over the roof for the far side", () => {
  assert.equal(overRoof({ x: 0.2, y: 0, z: 1 }), 0);
  assert.equal(overRoof({ x: 0.1, y: 0, z: -1 }), 0);
  assert.equal(overRoof({ x: -1, y: 0, z: 0 }), 1);
  const ahead = leanSpot({ x: 0.1, y: 0, z: 1 }), over = leanSpot({ x: -1, y: 0, z: 0 });
  assert.ok(ahead.x > SILL.x + 0.2 && ahead.y < 1.45, "out past the door");
  assert.ok(over.y > 1.6, "over the roof");
  // (one smooth sweep between them: no jump as you swing the aim)
  let was = null;
  for (let a = -180; a <= 180; a += 1) {
    const s = leanSpot(dirOf([a * RAD, 0]));
    if (was) assert.ok(Math.hypot(s.x - was.x, s.y - was.y, s.z - was.z) < 0.05, `at ${a}`);
    was = s;
  }
  assert.ok(LEAN.out <= 0.35, "never slower to the first shot than a third of a second");
});

test("royale window: the car the rules know is the car you see (the Send Driftline's own shape)", () => {
  const car = carSkin("driftline"), v = new THREE.Vector3(), ray = new THREE.Raycaster(), skins = [];
  car.updateMatrixWorld(true);
  car.traverse((o) => o.isMesh && ["shell", "glass"].includes(o.name) && ((o.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), skins.push(o)));
  assert.ok(skins.length >= 2, "its body and its glass");
  // from every spot and way: a line the rules say is clear meets none of the body
  let shots = 0, through = 0;
  for (const d of ways(10)) {
    const o = leanSpot(d), c = clearDir(o, d);
    if (!c) continue;
    shots++;
    ray.set(v.set(o.x, o.y, o.z), new THREE.Vector3(c.x, c.y, c.z).normalize()), (ray.far = 6);
    if (ray.intersectObjects(skins, false).length) through++;
  }
  assert.ok(shots > 150, `${shots} shots`);
  assert.ok(through <= shots * 0.01, `${through} of ${shots} through the car`);
});

test("royale window: your own car is never in the way (level or up, all the way round); only straight down into it", () => {
  for (const d of ways(5)) {
    if (d.y < -0.01) continue;
    const c = clearDir(leanSpot(d), d);
    assert.ok(c, "a shot goes");
    assert.ok(!overCar(leanSpot(d), c));
    assert.ok(Math.asin(c.y) - Math.asin(d.y) < 6 * RAD, "hardly lifted");
    near(Math.atan2(c.x, c.z), Math.atan2(d.x, d.z), 1e-6, "never turned aside");
  }
  // (from inside, it is)
  assert.ok(carHit(SEAT, { x: -1, y: 0, z: 0 }) < Infinity);
});

test("royale window: a shot leaves from the leaned-out head, and nowhere else", () => {
  const p = { x: 100, y: 5, z: -40 }, open = () => true;
  for (const yaw of [0, 1.1, -2.6]) for (const a of [0, 60, 120, 180, -90]) {
    const D = dirOf([a * RAD, 0]), c = Math.cos(-yaw), s = Math.sin(-yaw), d = { x: D.x * c - D.z * s, y: 0, z: D.x * s + D.z * c }; // (that way in the world)
    const back = carDir(d, yaw);
    near(back.x, D.x, 1e-9, "x"), near(back.z, D.z, 1e-9, "z");
    const o = carAt(p, yaw, leanSpot(D)), to = clearDir(leanSpot(D), D), w = carDir(to, -yaw);
    assert.ok(leanShot(p, yaw, o, w, open), `yaw ${yaw}, aim ${a}`);
    assert.ok(!leanShot(p, yaw, { x: o.x, y: o.y + 2, z: o.z }, w, open), "not from up in the air");
    assert.ok(!leanShot(p, yaw, { x: o.x + 2, y: o.y, z: o.z + 1 }, w, open), "not from beside the car");
    assert.ok(!leanShot(p, yaw, o, w, () => false), "not through a wall");
  }
  // from the seat to the far side: through its own door
  assert.ok(!leanShot(p, 0, carAt(p, 0, SEAT), { x: -1, y: -0.05, z: 0 }, open), "not through its own car");
  // at speed the page is a moment ahead: along its way it's fine, across it isn't
  const D = { x: 0.2, y: 0, z: 0.98 }, o = carAt(p, 0, leanSpot(D)), ahead = { x: 0, z: 9 };
  assert.ok(leanShot(p, 0, { ...o, z: o.z + 8 }, D, open, ahead));
  assert.ok(!leanShot(p, 0, { ...o, x: o.x + 4 }, D, open, ahead));
});

test("royale window: out there you can be hit, head and chest", () => {
  const p = { x: 0, y: 0.5, z: 0 }, aim = { x: 0, y: 0, z: 1 }, h = carAt(p, 0, leanSpot(aim));
  const at = (y, x = h.x) => outHit({ x, y, z: h.z + 20 }, { x: 0, y: 0, z: -1 }, 60, p, 0, aim);
  assert.equal(at(h.y)?.head, true);
  assert.equal(at(h.y - 0.4, h.x - 0.2)?.head, false);
  assert.equal(at(h.y + 1), null);
  assert.equal(at(h.y, -h.x), null, "nothing on the far side");
});

/** A match with me in a car on open ground and somebody d m ahead of it. */
function inCar() {
  const M = createMatch({ id: "win", seed: 4242, catalogue: CAT, people: [{ pid: "me", name: "Me" }, { pid: "you", name: "You" }], fill: false }), map = M.map;
  const me = M.players.get("me"), you = M.players.get("you");
  M.t = 300;
  let at = null;
  for (const R of map.roads) for (const [x, z] of R.pts) {
    if (at || map.heightAt(x, z) < 2) continue;
    let ok = true;
    for (let i = -8; i <= 40 && ok; i += 4) for (const j of [-4, 0, 4]) if (M.blocked(x + j, z + i) || Math.abs(map.heightAt(x + j, z + i) - map.heightAt(x, z)) > 0.5) ok = false;
    if (ok) at = [x, z];
  }
  assert.ok(at, "a flat open spot");
  const put = (p, x, z) => Object.assign(p, { state: "ground", x, z, y: map.heightAt(x, z), vx: 0, vy: 0, vz: 0, hist: [], mvAt: M.t, lastMv: M.t, out: [], dirty: false, safe: 0 });
  put(me, ...at), put(you, at[0] + 1.2, at[1] + 25);
  const v = [...M.vehs.values()].find((r) => r.kind === "car");
  Object.assign(v, { x: me.x + 1, z: me.z, y: me.y, yaw: 0 });
  M.input("me", { t: "ride", v: v.id });
  assert.equal(me.ride, v, "in the car");
  me.slots = [{ id: "assault", rarity: 1, mag: 30 }, null, null, null, null], (me.cur = 0);
  you.slots = [{ id: "assault", rarity: 1, mag: 30 }, null, null, null, null], (you.cur = 0);
  const say = (w) => M.input("me", { t: "mv", p: [me.x, me.y, me.z], r: 0, a: 0, ...(w ? { w } : {}) });
  const aimAt = (o, q, y) => { const d = { x: q.x - o.x, y: q.y + y - o.y, z: q.z - o.z }, L = Math.hypot(d.x, d.y, d.z); return { x: d.x / L, y: d.y / L, z: d.z / L }; };
  const shoot = (o, d) => { me.nextShot = 0; const was = me.slots[0].mag; M.input("me", { t: "shot", n: (me.sn = (me.sn ?? 0) + 1), o: [o.x, o.y, o.z], d: [d.x, d.y, d.z] }); return was - me.slots[0].mag; };
  return { M, me, you, v, say, shoot, aimAt };
}

test("royale window: the server has you out of the window before you shoot, and from there only", () => {
  const { M, me, you, say, shoot, aimAt } = inCar(), D0 = dirOf([0, 0]), spot = carAt(me, me.ride.yaw, leanSpot(D0)), d = aimAt(spot, you, 1.1);
  say(null);
  assert.equal(shoot(spot, d), 0, "sat inside: no shot");
  say([Math.atan2(d.x, d.z), Math.asin(d.y)]);
  assert.ok(me.leans, "out");
  assert.equal(shoot({ x: me.x, y: me.y + 4, z: me.z }, d), 0, "not from over the car");
  assert.equal(shoot({ x: spot.x + 3, y: spot.y, z: spot.z }, d), 0, "not from beside it");
  me.reloadAt = M.t + 1;
  assert.equal(shoot(spot, d), 0, "not while reloading");
  me.reloadAt = 0;
  const hp = you.hp + you.sh;
  assert.equal(shoot(spot, d), 1, "from out of the window it goes");
  assert.ok(you.hp + you.sh < hp, "and hits what it was aimed at");
  // straight back in with the page's word: still out there for a moment after a shot
  say(null);
  assert.ok(me.leans, "seen, and hit, for a moment yet");
  M.t += LEAN.least + 0.1;
  say(null);
  assert.equal(me.leans, null, "then inside");
  // nonsense says nothing
  for (const w of [[NaN, 0], ["0", 0], [0], [0, 9], { a: 1 }]) say(w), assert.equal(me.leans, null);
});

test("royale window: others see you out of it (the snapshot), and nobody's out of a car they've left", () => {
  const { M, me, say } = inCar();
  const row = () => { let r = null; for (let i = 0; i < 6 && !r; i++) { M.tick(1 / 30); for (const m of M.out("you")) for (const x of m.t === "b" ? m.m : [m]) if (x.t === "s") r = x.p.find((q) => q[0] === "me") ?? r; } return r; };
  say(null);
  assert.equal(row().length, 11);
  say([0.5, 0.1]);
  const r = row();
  assert.deepEqual([r.length, r[11], r[12]], [13, 0.5, 0.1]);
  M.input("me", { t: "ride" });
  assert.equal(me.ride, null);
  assert.equal(me.leans, null);
  say([0.5, 0.1]);
  assert.equal(me.leans, null, "on foot there's no window");
});

test("royale window: sat inside only the car can be hit; out of it, you too", () => {
  const { M, me, you, say } = inCar(), S = carAt(me, me.ride.yaw, leanSpot(dirOf([0, 0])));
  const at = () => { const o = { x: S.x, y: S.y, z: me.z + 8 }, hp = [me.hp + me.sh, me.ride?.sh]; Object.assign(you, { x: S.x, z: o.z, y: S.y - 1.6, nextShot: 0 }); M.input("you", { t: "shot", n: (you.sn = (you.sn ?? 0) + 1), o: [o.x, o.y, o.z], d: [0, 0, -1] }); return me.hp + me.sh < hp[0] || me.ride?.sh < hp[1]; };
  say(null);
  assert.equal(at(), false, "past the door: nothing there");
  say([0, 0]);
  assert.equal(at(), true, "the head out of the window");
});
