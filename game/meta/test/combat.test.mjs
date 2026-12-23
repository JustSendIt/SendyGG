/**
 * Combat on Sendy's Universe engine (game/public/js/meta/combat/): the fighter on top of combat-math.js (stamina,
 * the roll's i-frames and the perfect dodge's slow time, the held guard, a blow resolved into dodge, parry, block,
 * a broken guard or a hit), the combo's swings sweeping slice by slice, lock-on and soft aim, a body knocked into a
 * wall, the weapons a Sendling holds, and the animation codes other players see (world.mjs ANIMS 70–79).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../../public/js/meta/combat/core.js";
import { armsOf, pieceUrl, CAST, MANA_COST } from "../../public/js/meta/combat/weapons.js";
import { ANIMS } from "../world.mjs";

const { CM, TUNE } = C;

test("stamina: spending needs enough, and it comes back after half a second", () => {
  const f = C.createFighter({ hp: 100 });
  assert.equal(C.spend(f, 25, 1000), true);
  assert.equal(f.stamina, 75);
  f.stamina = 10;
  assert.equal(C.spend(f, 25, 1100), false, "too tired: nothing spent");
  assert.equal(f.stamina, 10);
  C.regen(f, 0.2, 1200);
  assert.equal(f.stamina, 10, "no regen within 0.5 s of spending");
  C.regen(f, 0.5, 2000);
  assert.equal(f.stamina, 10 + 0.5 * TUNE.staminaRegen);
  f.mana = 0;
  C.regen(f, 8, 99999);
  assert.equal(f.mana, TUNE.mana, "mana: empty to full in 8 s");
});

test("a roll's i-frames slip a blow; one inside the perfect window slows the world (once per cooldown)", () => {
  const f = C.createFighter({ hp: 100 });
  C.startRoll(f, 1000, 280);
  assert.equal(C.rolling(f, 1100), true);
  const r = C.resolveStrike(f, 1100, { raw: 50, maxHp: 100, perfectDodgeMs: 250, slowmoMs: 400 });
  assert.equal(r.res, "dodge");
  assert.equal(r.perfectDodge, true);
  assert.equal(f.hp, 100, "no damage through a dodge");
  assert.equal(C.worldScale(f, 1200), TUNE.slowWorld, "slow time for the world");
  assert.equal(C.worldScale(f, 1600), 1);
  assert.ok(f.roll.until >= 1500, "the i-frames last through the slow time");
  C.startRoll(f, 1700, 280);
  assert.equal(C.resolveStrike(f, 1750, { raw: 50, perfectDodgeMs: 250 }).perfectDodge, false, "slow time has a cooldown");
  // after the roll, a blow lands
  const g = C.createFighter({ hp: 100 });
  C.startRoll(g, 0, 280);
  assert.equal(C.resolveStrike(g, 400, { raw: 20, maxHp: 100, roll: 0.5 }).res, "hit");
  assert.equal(g.hp, 80);
});

test("the guard: a press just before the blow is a perfect parry, held it blocks for stamina and posture", () => {
  const f = C.createFighter({ hp: 100 });
  C.raiseGuard(f, 1000, true);
  assert.equal(C.resolveStrike(f, 1100, { raw: 40, maxHp: 100, parryMs: 120 }).res, "parry");
  assert.equal(f.hp, 100);
  assert.equal(f.inv, TUNE.parryInv);
  f.inv = 0;
  const b = C.resolveStrike(f, 2000, { raw: 40, maxHp: 100, parryMs: 120, roll: 0.5 });
  assert.equal(b.res, "block", "held past the window: a block");
  assert.equal(b.dmg, 12, "a block takes 70% of it");
  assert.equal(f.stamina, 100 - TUNE.blockCost);
  assert.ok(f.posture.v > 0, "a block fills your posture");
  C.lowerGuard(f, 2100);
  f.inv = 0;
  assert.equal(C.resolveStrike(f, 2200, { raw: 40, maxHp: 100, roll: 0.5 }).res, "hit", "lowered: a hit");
  // a second press inside the guard's cooldown blocks but can't parry
  const g = C.createFighter({ hp: 100 });
  C.raiseGuard(g, 0, true);
  C.lowerGuard(g, 100);
  C.raiseGuard(g, 300, true);
  assert.equal(C.resolveStrike(g, 320, { raw: 10, parryMs: 120 }).res, "block");
  // unblockable blows go through a guard
  const u = C.createFighter({ hp: 100 });
  C.raiseGuard(u, 0, true);
  assert.equal(C.resolveStrike(u, 50, { raw: 10, unblockable: true, roll: 0.5 }).res, "hit");
});

test("posture: blocks fill it until the guard breaks (a stun, a bigger bite)", () => {
  const f = C.createFighter({ hp: 1000 });
  C.raiseGuard(f, 0, true);
  let res = null, now = 1000;
  for (let i = 0; i < 20 && res !== "broken"; i++, now += 300) {
    f.inv = 0;
    f.stamina = 100;
    res = C.resolveStrike(f, now, { raw: 120, maxHp: 1000, parryMs: 120, roll: 0.5 }).res;
  }
  assert.equal(res, "broken");
  assert.equal(C.stunned(f, now - 300 + 500), true);
  assert.equal(C.guarding(f, now), false, "the guard is down");
  assert.equal(f.posture.breaks, 1);
});

test("the combo: light, light, heavy inside the window; outside it starts again; in the air an aerial", () => {
  const f = C.createFighter();
  const a = C.nextSwing(f, 1000, { w: 0.5 });
  const b = C.nextSwing(f, 1300, { w: 0.5 });
  const c = C.nextSwing(f, 1600, { w: 0.5 });
  assert.deepEqual([a.step, b.step, c.step], [0, 1, 2]);
  assert.equal(c.heavy, true);
  assert.ok(c.cd > a.cd, "the heavy recovers slower");
  assert.equal(C.nextSwing(f, 3000, { w: 0.5 }).step, 0, "too late: the combo starts again");
  const air = C.nextSwing(f, 3200, { w: 0.5, air: true });
  assert.equal(air.air, true);
  assert.equal(air.mv, CM.AERIAL);
  assert.ok(C.nextSwing(C.createFighter(), 0, { w: 0.85 }).cd > C.nextSwing(C.createFighter(), 0, { w: 0.2 }).cd, "a hammer is slower than a dagger");
  assert.deepEqual([C.swingKind(0), C.swingKind(1), C.swingKind(2), C.swingKind(0, true), C.swingKind(0, false, true)], ["light", "light2", "heavy", "aerial", "charge"]);
});

test("a sweep tests only the slice its blade swept each frame, and covers the whole arc once", () => {
  const prof = CM.swingOf(0.5), s = C.makeSweep(0, CM.COMBO[0], prof);
  assert.ok(s.t < 0, "it winds up first");
  const out = [0, 0];
  assert.equal(C.sweepStep(s, prof.windup / 2, out), null, "nothing in the windup");
  let first = null, lastB = null, frames = 0;
  while (!s.done && frames < 200) {
    const b = C.sweepStep(s, 1 / 60, out);
    frames++;
    if (!b) continue;
    if (first === null) first = b[0];
    if (lastB !== null) assert.ok(Math.abs(b[0] - lastB) < 1e-9, "each slice starts where the last ended");
    lastB = b[1];
  }
  assert.ok(Math.abs(first - CM.COMBO[0].from) < 0.05);
  assert.ok(Math.abs(lastB - CM.COMBO[0].to) < 1e-9);
  // a foe in the arc's path is touched by one of the slices
  const t = C.makeSweep(0, CM.COMBO[0], prof);
  let hit = false;
  while (!t.done) {
    const b = C.sweepStep(t, 1 / 30, out);
    if (b && CM.sectorHit(0.9, 0.6, b[0], b[1], t.reach, 0.45)) hit = true;
  }
  assert.ok(hit);
});

test("rolls go where you steer, else where you face; sidesteps across the camera", () => {
  assert.equal(C.rollAngle(0, 0, 0, 1.2), 1.2, "no input: the way you face");
  // camera at yaw 0 looks along -z: forward on the stick is -z (angle π)
  assert.ok(Math.abs(Math.abs(C.rollAngle(0, 1, 0, 0)) - Math.PI) < 1e-9);
  assert.ok(Math.abs(C.rollAngle(1, 0, 0, 0) - Math.PI / 2) < 1e-9, "right on the stick: +x");
  assert.ok(Math.abs(C.rollAngle(0, 0, 0, 0, 1) - Math.PI / 2) < 1e-9, "a right sidestep: the camera's right");
});

test("lock-on takes the target you face or look at; soft aim only bends within its cone", () => {
  const near = { x: 0, z: 3 }, side = { x: 3, z: 0 }, far = { x: 0, z: 20 };
  assert.equal(C.pickLock(0, 0, 0, Math.PI, [side, near, far]), near);
  assert.equal(C.pickLock(0, 0, Math.PI / 2, -Math.PI / 2, [side, near]), side);
  assert.equal(C.pickLock(0, 0, 0, 0, [far]), null, "out of range");
  assert.equal(C.assist(0, 0, 0, 1, 5, [near, side]), near);
  assert.equal(C.assist(0, 0, 0, 1, 5, [side]), null, "90° off: no bend");
});

test("knockback by mass: a light foe flies, a wall stops it at speed (a splat), friction bleeds it", () => {
  const light = { x: 0, z: 0 }, heavy = { x: 0, z: 0 };
  const sl = C.shoveBody(light, 0, 1, 23, 0.7), sh = C.shoveBody(heavy, 0, 1, 23, 9);
  assert.ok(sl > sh * 5);
  const free = (x, z) => z < 1.6; // a wall at z = 1.6
  let splat = 0;
  for (let i = 0; i < 60 && !splat; i++) splat = C.knockStep(light, 1 / 60, free);
  assert.ok(splat >= CM.SPLAT_MIN, `into the wall at ${splat} m/s`);
  assert.equal(light.kb, 0);
  assert.ok(light.z < 1.6);
  const open = { x: 0, z: 0 };
  C.shoveBody(open, 1, 0, 10, 1);
  for (let i = 0; i < 120; i++) C.knockStep(open, 1 / 60, () => true);
  assert.equal(open.kb, 0, "it comes to rest");
  assert.ok(Math.abs(open.x - CM.knockDistance(10)) < 0.2, `slides about speed/friction (${open.x.toFixed(2)})`);
});

test("weapons: a sword swings, a wand in the off hand casts, a staff in the right hand casts", () => {
  const a = armsOf({ rhand: "iron_sword", lhand: "fire_wand" });
  assert.equal(a.blade, "iron_sword");
  assert.equal(a.castHand, "L");
  assert.equal(a.element, "fire");
  assert.equal(a.manaCost, MANA_COST.fire_wand);
  const s = armsOf({ rhand: "thunder_staff" });
  assert.equal(s.blade, null);
  assert.equal(s.castHand, "R");
  assert.equal(s.cast.chain, 2);
  assert.equal(armsOf({}).cast, null, "empty hands: fists, nothing to cast");
  assert.equal(pieceUrl("iron_sword"), "/models/wardrobe/243.glb");
  for (const id of Object.keys(CAST)) assert.ok(pieceUrl(id), `${id} has a wardrobe piece`);
});

test("animation codes 70–79 are the server's ANIMS and round-trip", () => {
  assert.deepEqual(ANIMS.slice(70, 80), ["swing", "swing2", "heavy", "spin", "aerial", "cast", "guard", "roll", "hurt", "down"]);
  assert.equal(ANIMS[80], "climb", "the Send Spire's codes follow (peak.test.mjs)");
  for (const [kind, code] of Object.entries(C.FIGHT_ANIM)) assert.equal(C.FIGHT_KIND[code], kind);
  assert.equal(Math.min(...Object.values(C.FIGHT_ANIM)), 70);
  assert.equal(Math.max(...Object.values(C.FIGHT_ANIM)), 79);
});
