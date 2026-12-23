// The Kingdom Realm's monsters as the Universe's foes (realm/citadel/monsters.js archetypes on js/meta/combat/): the old
// engine's own numbers (world3d/main.js MONSTERS: hp, speed, damage, XP, aggro, coins, respawn), each given the
// archetype that reads like it did, with a tell you can read. The server's half is game/meta/realm.mjs (/kill: the
// drop, its gap and day caps; its keys are these). Pure: node tests read it.
//
//   realmCatalogue(area)     → { monsters: [...] }    monsters.js's catalogue shape (startFoes reads key, level, ai, tellMs…)
//   realmMonsters(area)      → { key: engine monster } the combat layer's MONSTERS (a deeper floor's are tougher)
//   spawnSlots(g)            → [{ type, box, spot }]   who lives where in an area (its grid: realm/areas/grid.js)
import * as CM from '../citadel/combat-math.js';

// the old engine's table, with each one's archetype (monsters.js `ai`), tier and tell
export const REALM_FOES = {
  slime: { name: 'Slime', hp: 30, speed: 1.5, dmg: 6, xp: 5, aggro: 4.4, coins: [1, 2], ai: 'lunge', tier: 1, level: 1, tellMs: 750 },
  shroom: { name: 'Shroom', hp: 45, speed: 1.1, dmg: 8, xp: 8, aggro: 3.8, coins: [1, 3], ai: 'spit', tier: 1, level: 2, tellMs: 800, element: 'none' },
  bat: { name: 'Bat', hp: 24, speed: 2.75, dmg: 5, xp: 7, aggro: 6, coins: [1, 2], ai: 'melee', tier: 1, level: 2, tellMs: 600, fly: true },
  goblin: { name: 'Goblin', hp: 60, speed: 2, dmg: 12, xp: 15, aggro: 5.5, coins: [3, 5], ai: 'charge', tier: 2, level: 4, tellMs: 650 },
  king: { name: 'King Slime', hp: 200, speed: 1, dmg: 18, xp: 60, aggro: 5, coins: [15, 25], ai: 'slam', tier: 3, level: 8, tellMs: 900, big: true, boss: true, respawn: 45000 },
  // the Colosseum's house fighter: a person with a sword and a fire staff, closing to swing, throwing fire from range
  gladiator: { name: 'Gladiator', hp: 150, speed: 2.1, dmg: 8, xp: 45, aggro: 11, coins: [10, 18], ai: 'spit', tier: 3, level: 8, tellMs: 700, element: 'fire', human: true, respawn: 25000 },
  // the Hollow's two giants: Grak plods, then winds up a ground slam you can see coming and step out of (its ring fills
  // in); the Queen circles, crouches, and lunges
  golem_crystal: { name: 'Grak, the Crystal Golem', hp: 1000, speed: 0.9, dmg: 20, xp: 400, aggro: 11, coins: [120, 160], ai: 'slam', tier: 5, level: 15, tellMs: 1100,
    big: true, giant: true, boss: true, size: 2.1, tag: 3.9, respawn: 120000, element: 'none' },
  spider_queen: { name: 'The Spider Queen', hp: 800, speed: 2.0, dmg: 16, xp: 350, aggro: 12, coins: [100, 140], ai: 'lunge', tier: 5, level: 15, tellMs: 600,
    big: true, giant: true, boss: true, size: 1.6, tag: 2.6, respawn: 120000, element: 'void' },
};
// how much harder a deeper floor is (world3d/main.js A.tough)
const TOUGH = { cave_b1: 1.6 };

const scaled = (k, area) => {
  const m = REALM_FOES[k], t = TOUGH[area];
  return t ? { ...m, hp: Math.round(m.hp * t), dmg: Math.round(m.dmg * t), xp: Math.round(m.xp * t), coins: m.coins.map((c) => Math.round(c * t)) } : m;
};

export function realmCatalogue(area) {
  return {
    monsters: Object.keys(REALM_FOES).map((key) => {
      const m = scaled(key, area);
      return { key, name: m.name, hp: m.hp, dmg: m.dmg, def: 0, xp: m.xp, speed: m.speed, aggro: m.aggro, ai: m.ai, tier: m.tier, level: m.level, tellMs: m.tellMs,
        element: m.element ?? 'none', weak: null, region: `realm:${key}`, boss: Boolean(m.boss), respawnSecs: (m.respawn ?? 15000) / 1000, model: key, drop: null };
    }),
  };
}

export function realmMonsters(area) {
  const out = {};
  for (const key of Object.keys(REALM_FOES)) {
    const m = scaled(key, area), giant = Boolean(m.giant), big = Boolean(m.big);
    out[key] = {
      name: m.name, hp: m.hp, speed: m.speed, dmg: m.dmg, def: 0, xp: m.xp, aggro: m.aggro, coins: m.coins, drop: null,
      land: true, key, ai: m.ai, element: m.element ?? 'none', weak: null, tier: m.tier, level: m.level, tellMs: m.tellMs,
      region: `realm:${key}`, boss: Boolean(m.boss), respawn: m.respawn ?? 0, fly: Boolean(m.fly), big, giant, size: m.size,
      tag: m.tag ?? (big ? 2.4 : m.fly ? 1.7 : 1.15), mass: CM.massOf({ big, giant, fly: m.fly, tier: m.tier, size: m.size }),
      glitch: key, human: Boolean(m.human), mirror: false,
    };
  }
  return out;
}

/** Who lives where: the area's spawn list (a stitched map's entries keep their district's box; a giant its own spot). */
export function spawnSlots(g) {
  return (g.SPAWN_LIST || []).map((e) => (typeof e === 'string' ? { type: e, box: [0, 0, g.W, g.H] } : { type: e.type, box: e.box ?? [0, 0, g.W, g.H], spot: e.spot ?? null }));
}

/**
 * A spot for a slot's monster, as the old engine chose one: in its box, most often in the tall grass, never on a
 * blocked tile, never right by you (8 tiles). rnd: a random source (tests pass their own). → [tx, ty] or null.
 */
export function spawnSpot(g, slot, px, pz, rnd = Math.random) {
  if (slot.spot) return slot.spot;
  const [bx1, by1, bx2, by2] = slot.box;
  const tall = g.TALL.filter(([x1, y1]) => x1 >= bx1 && y1 >= by1 && x1 < bx2 && y1 < by2);
  for (let tries = 0; tries < 300; tries++) {
    let tx, ty;
    if (tall.length && rnd() < 0.7) {
      const r = tall[Math.floor(rnd() * tall.length)];
      tx = r[0] + Math.floor(rnd() * (r[2] - r[0] + 1));
      ty = r[1] + Math.floor(rnd() * (r[3] - r[1] + 1));
    } else {
      tx = bx1 + 2 + Math.floor(rnd() * (bx2 - bx1 - 4));
      ty = by1 + 3 + Math.floor(rnd() * (by2 - by1 - 6));
    }
    if (tx < 0 || ty < 0 || tx >= g.W || ty >= g.H || g.blocked[ty][tx] || Math.hypot(tx - px, ty - pz) < 8) continue;
    return [tx, ty];
  }
  return null;
}
