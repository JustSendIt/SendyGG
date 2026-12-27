// Send Royale's arsenal, shared by the page and the match server: every gun's numbers, the gear, and what a loot spot
// or a chest gives. Pure data and arithmetic. Real-world classes under our own names (no maker's or model's name).
//
//   GUNS[id]       { name, cls, ammo, dmg, head, rpm, mag, reload, spread, ads, recoil, falloff: [from, to, least],
//                    speed (m/s; 0: a hitscan bullet), drop (m/s²), pellets, burst, auto, zoom, cal (its sound), mode }
//   damageAt(gun, rarity, m, head)   what one bullet (one pellet) does at m metres
//   ITEMS[id]      healing, shields, the jetpack
//   rollLoot(rand, where)            [{ kind: gun | ammo | item, id, rarity?, n? }]   where: floor | chest | hub
//   spotLoot(seed, i) / chestLoot(seed, i, hub)   a match's loot spot's, a chest's (the page and the server roll alike)
import { mulberry } from "../../helpers.js";

export const RARITY = ["common", "uncommon", "rare", "epic", "legendary"];
export const RARITY_COLOR = ["#c9c9c9", "#5fd35f", "#3fa8ff", "#b46aff", "#ffb02e"];
const RARITY_DMG = [1, 1.05, 1.1, 1.16, 1.22];
export const AMMO = { light: { name: "Light rounds", per: 30, max: 300 }, medium: { name: "Medium rounds", per: 30, max: 300 }, heavy: { name: "Heavy rounds", per: 8, max: 60 }, shells: { name: "Shells", per: 8, max: 60 }, rockets: { name: "Rockets", per: 2, max: 12 }, bolts: { name: "Bolts", per: 6, max: 36 } };

// dmg: a body hit near; head: × for the head; rpm: rounds a minute; reload: s; spread/ads: degrees (hip, aimed);
// recoil: degrees up a shot; falloff: [m it starts, m it ends, × at the end]; speed 0 = hitscan, else m/s with drop
const g = (o) => ({ head: 1.75, burst: 1, pellets: 1, auto: false, zoom: 1.25, speed: 0, drop: 0, ...o });
export const GUNS = {
  // pistols
  service: g({ name: "Service Pistol", cls: "pistol", ammo: "light", dmg: 24, head: 2, rpm: 400, mag: 15, reload: 1.3, spread: 2.2, ads: 0.9, recoil: 1.1, falloff: [20, 50, 0.6], cal: "9mm" }),
  compact: g({ name: "Compact Pistol", cls: "pistol", ammo: "light", dmg: 20, head: 2, rpm: 480, mag: 12, reload: 1.1, spread: 2.6, ads: 1.1, recoil: 1.0, falloff: [15, 40, 0.55], cal: "9mm" }),
  machinepistol: g({ name: "Machine Pistol", cls: "pistol", ammo: "light", dmg: 15, head: 1.6, rpm: 1000, mag: 20, reload: 1.6, spread: 3.2, ads: 1.8, recoil: 0.7, falloff: [10, 30, 0.5], auto: true, cal: "9mm" }),
  revolver: g({ name: "Revolver", cls: "pistol", ammo: "heavy", dmg: 52, head: 2, rpm: 140, mag: 6, reload: 2.6, spread: 1.6, ads: 0.5, recoil: 4.2, falloff: [25, 60, 0.6], cal: "44" }),
  handcannon: g({ name: "Hand Cannon", cls: "pistol", ammo: "heavy", dmg: 62, head: 2, rpm: 110, mag: 7, reload: 2.2, spread: 1.8, ads: 0.6, recoil: 5.5, falloff: [30, 70, 0.6], cal: "50ae" }),
  // submachine guns
  compactsmg: g({ name: "Compact SMG", cls: "smg", ammo: "light", dmg: 16, head: 1.6, rpm: 900, mag: 30, reload: 1.9, spread: 2.8, ads: 1.4, recoil: 0.55, falloff: [15, 45, 0.55], auto: true, cal: "9mm" }),
  tacticalsmg: g({ name: "Tactical SMG", cls: "smg", ammo: "light", dmg: 19, head: 1.6, rpm: 750, mag: 30, reload: 2.1, spread: 2.4, ads: 1.0, recoil: 0.6, falloff: [20, 55, 0.55], auto: true, cal: "45" }),
  // rifles
  assault: g({ name: "Assault Rifle", cls: "rifle", ammo: "medium", dmg: 31, rpm: 600, mag: 30, reload: 2.4, spread: 2.0, ads: 0.35, recoil: 0.9, falloff: [50, 140, 0.7], auto: true, zoom: 1.5, cal: "762" }),
  carbine: g({ name: "Carbine", cls: "rifle", ammo: "medium", dmg: 28, rpm: 700, mag: 30, reload: 2.2, spread: 1.8, ads: 0.3, recoil: 0.7, falloff: [50, 150, 0.7], auto: true, zoom: 1.5, cal: "556" }),
  bullpup: g({ name: "Bullpup Rifle", cls: "rifle", ammo: "medium", dmg: 27, rpm: 750, mag: 30, reload: 2.5, spread: 1.6, ads: 0.28, recoil: 0.65, falloff: [55, 150, 0.7], auto: true, zoom: 1.75, cal: "556" }),
  burst: g({ name: "Burst Rifle", cls: "rifle", ammo: "medium", dmg: 30, rpm: 900, burst: 3, mag: 30, reload: 2.3, spread: 1.7, ads: 0.25, recoil: 0.8, falloff: [60, 160, 0.7], zoom: 1.5, cal: "556" }),
  battle: g({ name: "Battle Rifle", cls: "rifle", ammo: "heavy", dmg: 44, rpm: 420, mag: 20, reload: 2.7, spread: 1.9, ads: 0.25, recoil: 1.6, falloff: [70, 200, 0.75], zoom: 2, cal: "762n" }),
  // shotguns (dmg a pellet)
  pump: g({ name: "Pump Shotgun", cls: "shotgun", ammo: "shells", dmg: 11, head: 1.5, pellets: 9, rpm: 70, mag: 5, reload: 4.5, spread: 6, ads: 5, recoil: 4, falloff: [6, 25, 0.25], cal: "12g" }),
  autoshotgun: g({ name: "Auto Shotgun", cls: "shotgun", ammo: "shells", dmg: 8, head: 1.5, pellets: 8, rpm: 200, mag: 8, reload: 3.8, spread: 7, ads: 6, recoil: 3, falloff: [5, 20, 0.25], auto: true, cal: "12g" }),
  doublebarrel: g({ name: "Double Barrel", cls: "shotgun", ammo: "shells", dmg: 13, head: 1.5, pellets: 10, rpm: 240, mag: 2, reload: 2.6, spread: 7.5, ads: 6.5, recoil: 6, falloff: [5, 18, 0.2], cal: "12g" }),
  // marksman and snipers (bullets that fly and fall)
  marksman: g({ name: "Marksman Rifle", cls: "marksman", ammo: "heavy", dmg: 58, head: 2, rpm: 200, mag: 10, reload: 2.8, spread: 2.2, ads: 0.12, recoil: 2.2, falloff: [120, 300, 0.8], zoom: 3, speed: 820, drop: 9.8, cal: "762n" }),
  bolt: g({ name: "Bolt Sniper", cls: "sniper", ammo: "heavy", dmg: 96, head: 2.5, rpm: 45, mag: 5, reload: 3.4, spread: 4, ads: 0.03, recoil: 6, falloff: [250, 600, 0.85], zoom: 6, speed: 880, drop: 9.8, cal: "308" }),
  heavysniper: g({ name: "Heavy Sniper", cls: "sniper", ammo: "heavy", dmg: 125, head: 2.5, rpm: 35, mag: 4, reload: 4.2, spread: 5, ads: 0.02, recoil: 8, falloff: [300, 800, 0.9], zoom: 8, speed: 900, drop: 9.8, cal: "50" }),
  magnum: g({ name: "Magnum Sniper", cls: "sniper", ammo: "heavy", dmg: 110, head: 2.5, rpm: 40, mag: 5, reload: 3.8, spread: 4.5, ads: 0.02, recoil: 7, falloff: [280, 700, 0.85], zoom: 7, speed: 950, drop: 9.8, cal: "338" }),
  // machine guns
  beltlmg: g({ name: "Belt-fed LMG", cls: "lmg", ammo: "medium", dmg: 27, rpm: 650, mag: 100, reload: 5.2, spread: 3, ads: 0.6, recoil: 0.75, falloff: [50, 150, 0.7], auto: true, zoom: 1.5, cal: "762" }),
  drumlmg: g({ name: "Drum LMG", cls: "lmg", ammo: "medium", dmg: 24, rpm: 750, mag: 75, reload: 4.4, spread: 3.2, ads: 0.7, recoil: 0.7, falloff: [45, 140, 0.7], auto: true, zoom: 1.5, cal: "556" }),
  // launchers
  rocket: g({ name: "Rocket Launcher", cls: "launcher", ammo: "rockets", dmg: 110, head: 1, rpm: 40, mag: 1, reload: 3.2, spread: 1, ads: 0.2, recoil: 3, falloff: [0, 1, 1], zoom: 1.5, speed: 75, drop: 0, splash: 5, cal: "rocket" }),
  grenadelauncher: g({ name: "Grenade Launcher", cls: "launcher", ammo: "rockets", dmg: 85, head: 1, rpm: 90, mag: 6, reload: 3.6, spread: 1.5, ads: 0.5, recoil: 2.5, falloff: [0, 1, 1], speed: 45, drop: 14, splash: 4.5, cal: "grenade" }),
  crossbow: g({ name: "Crossbow", cls: "launcher", ammo: "bolts", dmg: 80, head: 2, rpm: 60, mag: 1, reload: 2.0, spread: 1, ads: 0.1, recoil: 1.5, falloff: [0, 1, 1], zoom: 3, speed: 110, drop: 9.8, cal: "bolt" }),
};
export const GUN_IDS = Object.keys(GUNS);

/** One bullet's (one pellet's) damage at m metres, from a gun of this rarity; head: a headshot. */
export function damageAt(gun, rarity, m, head = false) {
  const [a, b, least] = gun.falloff, f = m <= a ? 1 : m >= b ? least : 1 - ((m - a) / (b - a)) * (1 - least);
  return Math.round(gun.dmg * RARITY_DMG[rarity ?? 0] * f * (head ? gun.head : 1));
}
/** Seconds between shots (a burst's are close together; its bursts at the gun's rpm a burst). */
export const shotGap = (gun) => 60 / gun.rpm;

// the gear: heals and shields take time to use, standing or walking (a hit doesn't stop them; running does)
export const ITEMS = {
  bandage: { name: "Bandage", kind: "heal", hp: 15, cap: 75, use: 3, stack: 15 },
  medkit: { name: "Med Kit", kind: "heal", hp: 100, cap: 100, use: 8, stack: 3 },
  shieldcell: { name: "Shield Cell", kind: "shield", sh: 25, cap: 50, use: 2, stack: 6 },
  shieldjar: { name: "Big Shield", kind: "shield", sh: 50, cap: 100, use: 5, stack: 3 },
  crystalbrew: { name: "Crystal Brew", kind: "both", hp: 50, sh: 50, cap: 100, use: 6, stack: 2 }, // (a crystal flask: the Palace's touch)
  // the Universe's own flight (player.js: a double-tap of jump), for as long as its tank lasts: fuel s of it, recharge s to
  // refill from empty (standing, swimming or riding: never in the air), start: the least that lifts off, reserve: what a
  // page leaves in it (so the server's never runs dry first); climb and top: the fastest it goes up and along, m/s
  jetpack: { name: "Jetpack", kind: "jetpack", fuel: 12, recharge: 8, start: 1.5, reserve: 0.25, climb: 8, top: 36, stack: 1 },
};
export const ITEM_IDS = Object.keys(ITEMS);
export const JET_IDLE = 0.2; // s off a jetpack before its tank fills again
/** What's in a jetpack's tank after dt s: flying burns it, standing (or swimming, or riding) fills it, falling does neither. */
export function tank(f, dt, { flying, stands, idle }) {
  const J = ITEMS.jetpack;
  if (flying) return Math.max(0, f - dt);
  return stands && idle > JET_IDLE ? Math.min(J.fuel, f + (dt * J.fuel) / J.recharge) : f;
}

// how often each turns up (weights), the guns by class so the common ones are common
const GUN_W = { service: 10, compact: 8, machinepistol: 5, revolver: 4, handcannon: 2, compactsmg: 8, tacticalsmg: 7, assault: 10, carbine: 9, bullpup: 6, burst: 6, battle: 4, pump: 9, autoshotgun: 4, doublebarrel: 5, marksman: 4, bolt: 3, heavysniper: 1.5, magnum: 1.5, beltlmg: 2, drumlmg: 3, rocket: 1, grenadelauncher: 1.5, crossbow: 2 };
const ITEM_W = { bandage: 10, medkit: 3, shieldcell: 9, shieldjar: 4, crystalbrew: 1.5, jetpack: 1.2 };
const RARITY_W = { floor: [50, 30, 14, 5, 1], chest: [18, 34, 30, 13, 5], hub: [0, 10, 40, 35, 15] };
function pick(rand, weights) {
  const all = Object.entries(weights), sum = all.reduce((s, [, w]) => s + w, 0);
  let r = rand() * sum;
  for (const [k, w] of all) if ((r -= w) <= 0) return k;
  return all[all.length - 1][0];
}
const rarityOf = (rand, where) => { const w = RARITY_W[where]; let r = rand() * w.reduce((s, v) => s + v, 0); for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return i; return 0; };

/** What a spot gives: a floor spot one thing (a gun comes with a clip of its ammo), a chest a gun, its ammo and gear. */
export function rollLoot(rand, where = "floor") {
  const out = [];
  const gun = () => { const id = pick(rand, GUN_W); out.push({ kind: "gun", id, rarity: rarityOf(rand, where) }, { kind: "ammo", id: GUNS[id].ammo, n: AMMO[GUNS[id].ammo].per }); };
  const item = () => { const id = pick(rand, ITEM_W); out.push({ kind: "item", id, n: id === "bandage" ? 5 : id === "shieldcell" ? 3 : 1 }); };
  const ammo = () => { const id = pick(rand, { light: 4, medium: 4, heavy: 2, shells: 3, rockets: 0.4, bolts: 0.5 }); out.push({ kind: "ammo", id, n: AMMO[id].per }); };
  if (where === "floor") { const r = rand(); r < 0.45 ? gun() : r < 0.75 ? item() : ammo(); }
  else { gun(); item(); if (rand() < 0.5) item(); ammo(); if (where === "hub") gun(); }
  return out;
}

/** What a match's loot spot holds when it starts (its seed and the spot's index: the page knows without being told). */
export const spotLoot = (seed, i) => rollLoot(mulberry(((seed >>> 0) * 31 + i * 7919 + 17) >>> 0), "floor");
/** What a match's chest gives when it's opened. */
export const chestLoot = (seed, i, hub = false) => rollLoot(mulberry(((seed >>> 0) * 97 + i * 104729 + 3) >>> 0), hub ? "hub" : "chest");
