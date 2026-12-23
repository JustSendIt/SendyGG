/**
 * The Sendlands' combat maths (game/public/realm/citadel/combat-math.js, SPEC.md "Combat numbers"): damage, posture,
 * the parry and dodge windows, knockback by mass and wall splat, the XP split, swept arcs and ballistics; and the
 * catalogue's monsters as the engine gets them (realm/citadel/monsters.js).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as CM from "../../public/realm/citadel/combat-math.js";
import { catalogueMonsters, lairOf, spawnSpotOk } from "../../public/realm/citadel/monsters.js";
import { LAND, isSafe, insideWall, SITES } from "../../public/realm/citadel/geo.js";

const CAT = JSON.parse(fs.readFileSync(new URL("../../public/meta/citadel-catalogue.json", import.meta.url)));

test("damage: power × 100 / (100 + def) × 0.9..1.1, crits 1.8×, elements", () => {
  assert.equal(CM.damage(100, 0, { roll: 0.5 }), 100);
  assert.equal(CM.damage(100, 100, { roll: 0.5 }), 50);
  assert.equal(CM.damage(100, 0, { roll: 0 }), 90);
  assert.equal(CM.damage(100, 0, { roll: 1 }), 110);
  assert.equal(CM.damage(100, 0, { roll: 0.5, crit: true }), 180);
  assert.equal(CM.damage(0, 50), 1, "a hit always does at least 1");
  assert.equal(CM.damage(100, 0, { roll: 0.5, element: "storm", weak: "storm", own: "frost" }), 150);
  assert.equal(CM.damage(100, 0, { roll: 0.5, element: "frost", weak: "storm", own: "frost" }), 50);
  assert.equal(CM.damage(100, 0, { roll: 0.5, element: "light", weak: "light", own: "void" }), 150, "void foes take 1.5× from light");
  assert.equal(CM.elementMult("light", null, "light"), 1, "light is never resisted");
  assert.equal(CM.elementMult("none", "fire", "frost"), 1);
});

test("hero stats: realm base + gear + levels × perLevel + talent %", () => {
  const s = CM.heroStats({ hp: 100, atk: 10, def: 5, mag: 2 }, { gear: { atk: 4 }, levels: { attack: 11, defence: 1, vitality: 3, magic: 6 }, talents: { defPct: 10 } });
  assert.deepEqual(s, { hp: 120, atk: 26, def: 6, mag: 8 });
});

test("a deeper spot scales a monster up by at most 20%", () => {
  const m = { level: 10, hp: 100, dmg: 20, def: 10 };
  assert.equal(CM.scaleFoe(m, 10).k, 1);
  assert.equal(CM.scaleFoe(m, 5).k, 1, "never down");
  assert.equal(CM.scaleFoe(m, 12).hp, 110);
  assert.equal(CM.scaleFoe(m, 99).k, 1.2);
});

test("posture: heavy hits fill more, heavier foes fill slower, a full bar breaks and resets", () => {
  assert.ok(CM.postureGain("heavy", 1) > CM.postureGain("light", 1));
  assert.ok(CM.postureGain("light", 9) < CM.postureGain("light", 1));
  assert.deepEqual(CM.postureHit(90, 15), { value: 0, broken: true });
  assert.deepEqual(CM.postureHit(10, 15), { value: 25, broken: false });
  assert.equal(CM.postureTick(50, 0.5, 1), 50, "no recovery right after a hit");
  assert.equal(CM.postureTick(50, 2, 1), 36);
  assert.ok(CM.blockPosture(50, 100) > CM.blockPosture(5, 100));
});

test("parry window: perfect inside parryMs of raising the guard, then a block, then nothing", () => {
  assert.equal(CM.parryGrade(1000, 1000), "perfect");
  assert.equal(CM.parryGrade(1000, 1120), "perfect");
  assert.equal(CM.parryGrade(1000, 1121), "block");
  assert.equal(CM.parryGrade(1000, 1160, { parryMs: 160 }), "perfect", "the Wider Window talent");
  assert.equal(CM.parryGrade(1000, 1500), null);
  assert.equal(CM.parryGrade(1000, 990), null, "a guard raised after the hit is too late");
  assert.equal(CM.parryGrade(null, 1000), null);
  assert.equal(CM.riposteMult(1.8, 30), 1.8 * 1.3);
});

test("perfect dodge: a hit inside perfectDodgeMs of the roll", () => {
  assert.ok(CM.perfectDodge(1000, 1200));
  assert.ok(CM.perfectDodge(1000, 1250));
  assert.ok(!CM.perfectDodge(1000, 1251));
  assert.ok(!CM.perfectDodge(1000, 900));
});

test("knockback by mass, friction, wall splat and foe-to-foe transfer", () => {
  assert.ok(CM.knock(14, 1) > CM.knock(14, 3) && CM.knock(14, 3) > CM.knock(14, 9));
  assert.equal(CM.knock(14, 1), 14);
  assert.ok(CM.massOf({ giant: true }) > CM.massOf({ big: true }) && CM.massOf({ big: true }) > CM.massOf({}));
  assert.ok(CM.massOf({ tier: 10 }) > CM.massOf({ tier: 1 }));
  assert.ok(CM.massOf({ fly: true }) < CM.massOf({}));
  assert.ok(Math.abs(CM.knockDistance(14) - 14 / 9) < 1e-9);
  assert.ok(CM.knockDecay(14, 0.1) < 14 && CM.knockDecay(14, 0.1) > 0);
  assert.equal(CM.splatDamage(100, 4), 0, "too slow to splat");
  assert.ok(CM.splatDamage(100, 15) > CM.splatDamage(100, 8));
  assert.equal(CM.splatDamage(100, 15, 40), Math.round(100 * 0.6 * 1 * 1.4), "Wall Splat talent +40%");
  const [kept, given] = CM.transfer(10, 1, 1);
  assert.ok(kept > 0 && given > 0 && kept + given <= 10);
});

test("XP split: by the damage mix, Vitality a third of the rest, never past the monster's xp", () => {
  const s = CM.xpSplit(100, { melee: 60, magic: 20, blocked: 20 });
  assert.deepEqual(s, { attack: 45, magic: 15, defence: 15, vitality: 25 });
  for (const [xp, d] of [[31, { melee: 1 }], [2266, { melee: 3, magic: 7, blocked: 11 }], [7, { magic: 5, blocked: 1 }], [1, { melee: 1 }]]) {
    const r = CM.xpSplit(xp, d), total = r.attack + r.magic + r.defence + r.vitality;
    assert.ok(total <= xp, `${xp}: ${total}`);
    assert.ok(r.vitality <= Math.floor((r.attack + r.magic + r.defence) / 3) + 1);
  }
  assert.deepEqual(CM.xpSplit(50, {}), { attack: 0, magic: 0, defence: 0, vitality: 0 });
});

test("weapon weight sets swing time, reach, stagger and knockback", () => {
  const dagger = CM.swingOf(CM.weaponOf("bronze_dagger")), hammer = CM.swingOf(CM.weaponOf("war_hammer")), sword = CM.swingOf(CM.weaponOf("iron_sword"));
  assert.ok(dagger.windup < sword.windup && sword.windup < hammer.windup);
  assert.ok(dagger.reach < hammer.reach && dagger.stagger < hammer.stagger && dagger.impulse < hammer.impulse);
  assert.equal(CM.weaponOf("anything", 4), 0.55, "a citadel weapon's weight is its tier's");
  assert.equal(CM.comboStep(0, 300), 1);
  assert.equal(CM.comboStep(1, 300), 2);
  assert.equal(CM.comboStep(2, 300), 0);
  assert.equal(CM.comboStep(1, 900), 0, "too late: the combo starts over");
  assert.equal(CM.chargeLevel(200), 0);
  assert.equal(CM.chargeLevel(1100), 1);
});

test("swept arc: a sector from a0 to a1, either way round, with the target's radius", () => {
  // a target dead ahead (+z) at 1 tile; heading 0 = +z
  assert.ok(CM.sectorHit(0, 1, 1, -1, 1.4));
  assert.ok(CM.sectorHit(0, 1, -1, 1, 1.4));
  assert.ok(!CM.sectorHit(0, -1, 1, -1, 1.4, 0.3), "behind is not in a 2-radian front sweep");
  assert.ok(CM.sectorHit(0, -1, 0, Math.PI * 2, 1.4), "a full spin hits behind");
  assert.ok(!CM.sectorHit(0, 3, 1, -1, 1.4), "out of reach");
  assert.ok(CM.sectorHit(1, 0, 0.2, 1.8, 1.4), "the sweep passes through +x at π/2");
  assert.ok(!CM.sectorHit(1, 0, 0.2, 1.2, 1.4, 0.2), "a sweep that stops short misses");
  assert.ok(CM.sectorHit(0, 0.2, 2, 3, 1.4), "inside the hilt always hits");
});

test("ballistics: the launch lands on the target after t, and lead lands on a mover", () => {
  const from = { x: 0, y: 1, z: 0 }, to = { x: 8, y: 0.5, z: 4 }, g = 9;
  const v = CM.ballistic(from, to, 0.8, g);
  const at = (t) => ({ x: from.x + v.vx * t, y: from.y + v.vy * t - (g * t * t) / 2, z: from.z + v.vz * t });
  const p = at(0.8);
  for (const k of ["x", "y", "z"]) assert.ok(Math.abs(p[k] - to[k]) < 1e-9, k);
  assert.ok(at(0.4).y > from.y, "it arcs up first");
  const L = CM.lead({ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 3 }, 10, 1);
  assert.ok(L.z > 2.5 && L.z < 3.5, `led to ${L.z}`);
  assert.equal(CM.lead({ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 3 }, 10, 0).z, 0, "tier 1 does not lead");
  assert.ok(CM.leadSkill(10) === 1 && CM.leadSkill(1) === 0);
});

test("bosses: phases by health, shorter tells later; harder tiers feint and combo", () => {
  assert.equal(CM.bossPhase(1), 0);
  assert.equal(CM.bossPhase(0.6), 1);
  assert.equal(CM.bossPhase(0.2), 2);
  assert.ok(CM.tellFor(1000, { phase: 2 }) < CM.tellFor(1000, { phase: 0 }));
  assert.equal(CM.foeSkill(1).feint, 0);
  assert.ok(CM.foeSkill(9).combo === 3 && CM.foeSkill(9).feint > 0);
});

test("the catalogue's monsters become engine monsters with mass, tells and their AI", () => {
  const M = catalogueMonsters(CAT);
  assert.equal(Object.keys(M).length, CAT.monsters.length);
  for (const c of CAT.monsters) {
    const m = M[c.key];
    assert.ok(m.land && m.hp === c.hp && m.dmg === c.dmg && m.def === c.def && m.tellMs === c.tellMs && m.ai === c.ai, c.key);
    assert.ok(m.mass > 0 && m.glitch && m.glitch.kind, c.key);
    if (c.boss) assert.ok(m.giant && m.boss, c.key);
  }
  assert.ok(M.shadow_self.human && M.shadow_self.mirror, "the Shadow Self wears your shape");
  assert.ok(M.mimic.ai === "mimic" && M.hollow_crown.ai === "mimic");
});

test("no spawn spot or boss lair is inside (or at) the Citadel's walls", () => {
  for (const r of CAT.regions) {
    if (r.id === "citadel") continue;
    const l = lairOf(r.id);
    assert.ok(l && !isSafe(l.x, l.y) && insideWall(l.x, l.y) < -6, r.id);
  }
  const [cx, cy] = LAND.center, R = LAND.wallR + 20;
  let looked = 0;
  for (let y = cy - R; y <= cy + R; y += 3) for (let x = cx - R; x <= cx + R; x += 3) if (insideWall(x, y) > -6) (looked++, assert.ok(!spawnSpotOk(x, y), `${x},${y}`));
  assert.ok(looked > 5000, `the town looked at (${looked} spots)`);
  assert.ok(SITES.camps.length > 0);
});

test("combat-net: die, kill and loot post the spec's act shapes, and useNet swaps them", async () => {
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ ok: true }) }; };
  const { NET, useNet } = await import("../../public/realm/citadel/combat-net.js");
  await NET.die(12.345, 67.891, 7);
  await NET.kill("doubt_slug", 1, 2, { melee: 10.4, magic: 0, blocked: 3 });
  await NET.loot("g-1");
  assert.deepEqual(sent.map((s) => s.url), Array(3).fill("/api/rh/meta/citadel/act"));
  assert.deepEqual(sent[0].body, { act: "die", x: 12.3, y: 67.9, by: 7 });
  assert.deepEqual(sent[1].body, { act: "kill", monster: "doubt_slug", x: 1, y: 2, dmg: { melee: 10, magic: 0, blocked: 3 } });
  assert.deepEqual(sent[2].body, { act: "loot", grave: "g-1" });
  globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ error: "slow down" }) });
  await assert.rejects(NET.loot("g-2"), /slow down/);
  useNet({ loot: async () => "stub" });
  assert.equal(await NET.loot("x"), "stub");
  delete globalThis.fetch;
});
