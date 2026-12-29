// Guns by hand in VR (public/js/meta/royale/gunhands.js): the second hand steadies a long gun, the old magazine comes out
// and a new one goes in off your belt, the slide comes back when the gun was shot empty, and a hard swing is a blow. What a
// button does still does it.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GUNS } from "../../public/js/meta/royale/arsenal.js";
import { HANDS, createGunHands, spotsOf } from "../../public/js/meta/royale/gunhands.js";
import { createMotion } from "../../public/js/vr/motion.js";
import { readFileSync } from "node:fs";
import { catalogueOf } from "../../public/js/meta/royale/map.js";
import { BLOW } from "../royale-core.mjs";
import { createMatch } from "../royale-match.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../../public/models/meta/${f}`, import.meta.url), "utf8"));
/** Two people on open ground, the other one m ahead (+z). */
function near2(m) {
  const M = createMatch({ id: "blow", seed: 4242, catalogue: catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json")), people: [{ pid: "me", name: "Me" }, { pid: "foe", name: "Foe" }] });
  const me = M.players.get("me"), foe = M.players.get("foe"), c = M.map.places.find((p) => p.kind === "city");
  for (const p of M.all) if (p !== me && p !== foe) p.alive = false;
  let at = null;
  for (let r = 3; r < 60 && !at; r += 1) for (let a = 0; a < 6.2 && !at; a += 0.3) { const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, y = M.map.heightAt(x, z); if (!M.blocked(x, z) && !M.blocked(x, z + 5) && M.W.clear({ x, y: y + 1.5, z }, { x, y: M.map.heightAt(x, z + 5) + 1.1, z: z + 5 })) at = [x, z]; }
  const put = (p, x, z) => Object.assign(p, { state: "ground", x, z, y: M.map.heightAt(x, z), hist: [], hp: 100, sh: 100, safe: 0 });
  put(me, at[0], at[1]), put(foe, at[0], at[1] + m);
  me.slots[0] = { id: "assault", rarity: 0, mag: 30 }, (me.cur = 0), (M.t = 300);
  return { M, me, foe };
}

const V = (x, y, z) => new THREE.Vector3(x, y, z), DT = 1 / 72, AHEAD = new THREE.Quaternion();
const RECIPE = { muzzle: [0, 0.07, 0.55], mag: { mid: [0, -0.06, 0.13], top: [0, 0.01, 0.12] } };
/** Me, stood at the origin with a gun out in front (its model's frame is the world's: +z ahead). */
function rig(id = "assault", recipe = RECIPE) {
  const H = createGunHands(), room = new THREE.Object3D(), main = createMotion("right"), off = createMotion("left"), spots = spotsOf(GUNS[id], recipe);
  const at = V(0, 1.35, 0.3), G = { id, spots, p: at, q: AHEAD.clone(), mag: 30, full: 30, reserve: 90, busy: false, can: true }, said = [];
  const o = { p: V(0.3, 1.1, 0.1), grip: 0 }, m = { p: at.clone(), trigger: 0 }, head = { p: V(0, 1.6, 0) };
  const frame = () => {
    const R = H.step(DT, main.step(DT, { on: true, p: m.p, q: AHEAD, trigger: m.trigger, grip: 0 }, room), off.step(DT, { on: true, p: o.p, q: AHEAD, trigger: 0, grip: o.grip }, room), head, G);
    said.push(...R.say);
    return R;
  };
  return {
    G, H, o, m, said, spots, frame,
    /** The other hand goes to a spot of the gun's (or the world's), over a few frames. */
    to(p, world = false, n = 14) { const a = o.p.clone(), b = world ? V(...p) : V(...p).add(at); for (let i = 1; i <= n; i++) o.p.lerpVectors(a, b, i / n), frame(); return H.R; },
    grab: () => ((o.grip = 1), frame()), open: () => ((o.grip = 0), frame()), wait: (n) => { for (let i = 0; i < n; i++) frame(); return H.R; },
  };
}
const BELT = [0.2, 0.9, 0.15];

test("gun hands: your second hand on the fore-end turns the gun the way your two hands point, till it lets go", () => {
  const t = rig(), f = t.spots.fore;
  t.to(f);
  assert.equal(t.H.R.took, false, "near isn't held");
  t.grab(), t.wait(20);
  assert.ok(t.H.R.took && t.H.R.steady === 1);
  assert.ok(t.H.R.dir.z > 0.99, "straight ahead");
  t.to([f[0] + 0.1, f[1], f[2]]);
  const a = Math.atan2(t.H.R.dir.x, t.H.R.dir.z);
  assert.ok(Math.abs(a - Math.atan2(0.1, f[2])) < 0.02, `turned with it: ${a}`);
  t.open(), t.wait(20);
  assert.ok(!t.H.R.dir && !t.H.R.took && t.H.R.steady === 0);
  t.to(f), t.grab(), t.to([0.5, 0.2, 0.3]);
  assert.ok(!t.H.R.dir && t.H.R.took, "a hand far off has slipped from it (and is no button till it lets go)");
});

test("gun hands: on a gun you've shot from, your second hand takes what it's closest to: the fore-end, or the magazine", () => {
  const t = rig(), f = t.spots.fore, m = t.spots.mag;
  t.G.mag = 21;
  t.to([f[0], f[1], f[2] - 0.13]), t.grab(), t.wait(20);
  assert.ok(Math.hypot(f[1] - m[1], f[2] - 0.13 - m[2]) < HANDS.mag, "(the magazine's in reach too)");
  assert.ok(t.H.R.steady === 1 && t.H.R.dir, "steadied, not a magazine pulled");
  t.to([f[0], f[1] - 0.2, f[2] - 0.13]);
  assert.equal(t.H.R.state, "in");
  t.open(), t.to(m), t.grab(), t.to([m[0], m[1] - 0.2, m[2]]);
  assert.equal(t.H.R.state, "out", "from the magazine itself it's the magazine, as ever");
});

test("gun hands: magazine out, a new one from your belt, in: ready (a round's still in the chamber)", () => {
  const t = rig();
  t.G.mag = 7;
  t.to(t.spots.mag), t.grab();
  assert.equal(t.H.R.state, "in", "only held, not pulled");
  t.to([0, -0.25, 0.13]);
  assert.deepEqual([t.H.R.state, t.H.R.holds, t.H.R.ready], ["out", "old", false]);
  assert.deepEqual(t.said, ["out", "reload"], "the match's own reload starts as it comes out");
  t.G.busy = true;
  t.open(), t.to(BELT, true), t.grab();
  assert.deepEqual([t.H.R.state, t.H.R.holds], ["new", "new"]);
  t.to(t.spots.well);
  assert.ok(t.H.R.ready && !t.H.R.holds);
  assert.deepEqual(t.said.slice(2), ["drop", "take", "in", "done"]);
});

test("gun hands: shot empty, the slide has to come back too", () => {
  const t = rig();
  t.G.mag = 0;
  t.to(t.spots.mag), t.grab(), t.to([0, -0.25, 0.13]), t.open(), t.to(BELT, true), t.grab(), t.to(t.spots.well);
  assert.deepEqual([t.H.R.state, t.H.R.ready], ["rack", false]);
  t.open(), t.to(t.spots.rack), t.grab(), t.to([t.spots.rack[0], t.spots.rack[1], t.spots.rack[2] - 0.07]);
  assert.ok(t.H.R.slide >= HANDS.back);
  t.open();
  assert.ok(t.H.R.ready);
  assert.deepEqual(t.said.slice(-2), ["back", "done"]);
});

test("gun hands: a new one let go falls, and there's another on your belt; nothing's pulled with none left, or a full one", () => {
  const t = rig();
  t.G.mag = 3;
  t.to(t.spots.mag), t.grab(), t.to([0, -0.25, 0.13]), t.open(), t.to(BELT, true), t.grab(), t.open();
  assert.equal(t.H.R.state, "out");
  t.grab(), t.to(t.spots.well);
  assert.ok(t.H.R.ready);
  for (const G of [{ mag: 30 }, { mag: 3, reserve: 0 }]) {
    const u = rig();
    Object.assign(u.G, G);
    u.to(u.spots.mag), u.grab(), u.to([0, -0.25, 0.13]);
    assert.equal(u.H.R.state, "in");
    assert.deepEqual(u.said, []);
  }
});

test("gun hands: a pump's loaded by the shell and pumped; a rocket by the round; a button does all of it; another gun starts fresh", () => {
  const none = { muzzle: [0, 0.07, 0.63], mag: null }, t = rig("pump", none);
  t.G.mag = 0, t.G.full = 5;
  t.to(BELT, true), t.grab();
  assert.deepEqual(t.said, ["reload", "take"]);
  t.to(t.spots.well);
  assert.equal(t.H.R.state, "rack");
  const r = rig("rocket", none);
  r.G.mag = 0, r.G.full = 1;
  r.to(BELT, true), r.grab(), r.to(r.spots.well);
  assert.ok(r.H.R.ready);
  const s = rig();
  s.G.mag = 0;
  s.to(s.spots.mag), s.grab(), s.to([0, -0.25, 0.13]);
  assert.equal(s.H.R.ready, false);
  s.H.skip();
  assert.ok(s.frame().ready, "the button's reload is a reload");
  s.to(s.spots.mag), s.G.id = "carbine";
  assert.ok(s.frame().ready);
});

test("gun hands: a hard swing is one blow, the way it goes; turning about, or shooting, is none", () => {
  const t = rig();
  t.wait(5);
  for (let i = 0; i < 20; i++) (t.m.p.z += 0.012), t.frame(); // (0.9 m/s)
  assert.deepEqual(t.said, []);
  for (let i = 0; i < 12; i++) (t.m.p.x += 0.075), t.frame(); // (5.4 m/s)
  assert.equal(t.said.length, 1);
  assert.ok(t.said[0].hit.x > 0.95 && t.said[0].v > HANDS.swing);
  const u = rig();
  u.wait(5), (u.m.trigger = 1);
  for (let i = 0; i < 12; i++) (u.m.p.x += 0.075), u.frame();
  assert.deepEqual(u.said, []);
});

test("gun hands: a swing hits who's right in front of you, once in a while, and never through a wall, from afar or from a car", () => {
  const { M, me, foe } = near2(1.3), before = foe.hp + foe.sh, swing = (d, v = 5) => M.input("me", { t: "blow", d, v });
  const left = () => foe.hp + foe.sh;
  swing([0, 0, -0.6]);
  assert.equal(left(), before, "behind you: nothing");
  M.t += 1, swing([0, 0, 0.6], 1);
  assert.equal(left(), before, "a slow wave is no blow");
  swing([0, 0, 0.6]);
  const one = before - left();
  assert.ok(one >= BLOW.dmg && one <= BLOW.most, `${one} off`);
  swing([0, 0, 0.6], 9999);
  assert.equal(before - left(), one, "not twice at once");
  M.t += BLOW.gap + 0.01, swing([0, 0, 0.6], 9999);
  assert.ok(before - left() - one <= BLOW.most, "however fast a page says it was");
  const now = left();
  M.t += 1, (foe.z = me.z + 4), swing([0, 0, 0.6]);
  assert.equal(left(), now, "too far");
  (foe.z = me.z + 1.3), (me.ride = { id: "v0" }), swing([0, 0, 0.6]);
  assert.equal(left(), now, "not from a car");
  me.ride = null;
  for (const bad of [null, [0, 0, 0], [NaN, 0, 1], "x", [0, 0]]) M.t += 1, swing(bad);
  assert.equal(left(), now, "nonsense does nothing");
});

test("gun hands: the way the headset gives them (the hand that aims looks down -z): the other one takes the gun, turns it, and is no button", async () => {
  globalThis.localStorage ??= { getItem: () => "1", setItem() {} };
  const { SEE } = await import("../../public/js/vr/see.js"), { createHandPlay } = await import("../../public/js/meta/royale/handplay.js");
  SEE.on = true;
  const S = { me: { slots: [{ id: "assault", rarity: 0 }], cur: 0, ammo: { [GUNS.assault.ammo]: 90 }, reload: 0 }, mags: [12] }, sent = [];
  const play = createHandPlay({ S, meta: { cam: { aiming: true } }, g3: {}, snd: { part() {} }, brief() {}, net: { send: (m) => sent.push(m) }, reload() {}, live: () => true });
  const hand = (p, trigger = 0) => ({ on: true, p, q: new THREE.Quaternion(), trigger, squeeze: false, buzz() {}, velocityAt: (_, o) => o.set(0, 0, 0) }), at = V(0.1, 1.4, -0.3);
  const main = hand(at.clone()), off = hand(at.clone()), head = hand(V(0, 1.6, 0)), gun = () => ({ p: at.clone(), q: new THREE.Quaternion(), o: at.clone(), d: V(0, 0, -1) });
  const frame = () => { const g = gun(); return [SEE.grips(DT, main, off, head, g), g]; };
  frame();
  const G = play.G, spot = (s) => V(...s).applyQuaternion(G.q).add(G.p);
  assert.ok([...G.q.toArray(), ...G.p.toArray()].every(Number.isFinite), "a real place");
  assert.ok(spot(G.spots.fore).z < at.z - 0.2, "its fore-end is ahead of you");
  off.p.copy(spot(G.spots.fore));
  assert.equal(frame()[0], 1, "at it: no more than that");
  off.squeeze = true;
  assert.equal(frame()[0], 2, "taken, the very frame it's squeezed: no button");
  off.p.x += 0.08;
  let g;
  for (let i = 0; i < 30; i++) g = frame()[1];
  assert.ok(g.d.x > 0.1 && g.d.z < -0.9 && Math.abs(g.d.length() - 1) < 1e-6, "it points along your two hands");
  assert.ok(S.ads, "steadied: its sights are up");
  (off.squeeze = false), frame(), off.p.copy(spot(G.spots.mag)), frame(), (off.squeeze = true), frame(), (off.p.y -= 0.12), frame();
  assert.deepEqual([sent.map((m) => m.t), play.ready], [["reload"], false], "its magazine out: the match is told, and it can't shoot");
  play.dispose(), (SEE.on = false);
  assert.equal(SEE.grips, null);
});

test("gun hands: the squeeze that put the magazine in, or slipped off, is no button till it's let go", () => {
  const t = rig();
  (t.G.mag = 4), t.to(t.spots.mag), t.grab(), t.to([0, -0.2, 0.13]), t.open(), t.to(BELT, true), t.grab(), t.to(t.spots.well);
  assert.equal(t.H.R.state, "in"), assert.equal(t.H.R.holds, null);
  assert.ok(t.H.R.took, "still squeezed");
  t.wait(30), assert.ok(t.H.R.took);
  t.open(), assert.equal(t.H.R.took, false, "let go");
  t.to(t.spots.fore), t.grab(), t.to([0.6, 0.3, 0.3]);
  assert.ok(t.H.R.took && t.H.R.steady < 1, "slipped off, not let go");
  t.open(), assert.equal(t.H.R.took, false);
  t.to([0.6, 0, 0.3]), t.grab(), assert.equal(t.H.R.took, false, "squeezed out in the air: the button it always was");
});
