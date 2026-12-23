// What a Sendling fights with: the realm's hand items (the same ids as realm/items.js and the Citadel's gear), each a
// wardrobe piece held on the hand's empty (avatar.hang), a weight (combat-math weaponOf) and, for wands and staffs, a
// shot. Pure data (node tests import it); the numbers are realm/lib/sendy3d.js WEAPON's and world3d/main.js's.

// the wardrobe piece each hand item is drawn with (/models/wardrobe/<n>.glb; realm/lib/sendy3d.js PIECE)
export const PIECE = {
  iron_sword: 243, oak_staff: 267, hunter_bow: 226, shadow_dagger: 83, composite_bow: 231, ember_blade: 106, void_blade: 107,
  cutlass: 247, trident: 277, apprentice_wand: 64, fire_wand: 103, inferno_staff: 284, ice_wand: 65, thunder_staff: 26,
  dragon_staff: 144, boomerang: 185, wooden_shield: 130, iron_buckler: 244, tome_of_sparks: 172, lantern: 113, tower_shield: 23,
  crystal_orb: 17, aegis: 76, ships_compass: 214, captains_hook: 183, mirror_shield: 51,
};
export const pieceUrl = (id) => (PIECE[id] ? `/models/wardrobe/${PIECE[id]}.glb` : null);

// a caster's shot: colour, cooldown (s), range (m), splash radius, size, speed (m/s), and what it does besides
export const CAST = {
  oak_staff: { color: "#4fc3ff", cd: 0.55, range: 14, aoe: 0, size: 1 },
  inferno_staff: { color: "#ff6a2e", cd: 1.2, range: 14, aoe: 1.8, size: 1.5 },
  dragon_staff: { color: "#ff4a1a", cd: 4, range: 18, aoe: 2.4, size: 3, speed: 9, dmg: 3 },
  thunder_staff: { color: "#fff27a", cd: 0.8, range: 16, aoe: 0, size: 0.75, speed: 30, chain: 2 },
  apprentice_wand: { color: "#6fd8ff", cd: 0.4, range: 12, aoe: 0, size: 0.8 },
  fire_wand: { color: "#ff7a2a", cd: 0.45, range: 14, aoe: 0, size: 1 },
  ice_wand: { color: "#9ae8ff", cd: 0.5, range: 15, aoe: 0, size: 0.85, speed: 24, slow: { mul: 0.45, ms: 2500 } },
};
export const MANA_COST = { apprentice_wand: 10, oak_staff: 12, fire_wand: 15, ice_wand: 15, inferno_staff: 20, thunder_staff: 25, dragon_staff: 40 };
export const ELEMENT_OF = { fire_wand: "fire", inferno_staff: "fire", dragon_staff: "fire", ice_wand: "frost", thunder_staff: "storm" };
// the off hand's things that never swing or cast
export const OFFHAND = /shield|buckler|aegis|lantern|compass|tome|orb|hook/;
// the colour of a blade's swing (its ribbon)
export const TRAIL = { ember_blade: "#ff5a10", void_blade: "#7a2aff", trident: "#6ae8ff" };

// a held piece's charged skill (combat/index.js SKILLS), from its realm id: a heavy one slams, a long one lunges, a
// caster bursts, a shield rushes, the rest spin
export function skillOf(id, cast = false) {
  if (cast) return "burst";
  if (/hammer|maul|axe|club|anchor|pickaxe|guitar/.test(id ?? "")) return "slam";
  if (/spear|trident|lance|hook|grabber|rake/.test(id ?? "")) return "lunge";
  if (/shield|buckler|aegis/.test(id ?? "")) return "rush";
  return "spin";
}

// What a Sendling's own hand pieces fight as (held.js kinds, avatar.holding()): a blade, something heavy or long by
// its name's weight (combat-math weaponOf), a caster as the realm caster it's most like (its shot), a shield bashes.
const HELD_CASTER = { wand: "apprentice_wand", staff: "oak_staff", sceptre: "thunder_staff", squirter: "ice_wand", bubbles: "apprentice_wand", nailgun: "thunder_staff", bow: "oak_staff" };
const HELD_AS = { hammer: "held:hammer", pickaxe: "held:pickaxe", axe: "held:axe", guitar: "held:guitar", trident: "held:spear", hook: "held:hook", grabber: "held:grabber", rake: "held:rake", shield: "held:shield" };
/**
 * A loadout from what the Sendling holds ({ kind, two } per hand, or null): `own` (the pieces already in its hands are
 * the weapons, nothing else is hung), each hand's realm-like id, and the right hand's skill.
 */
export function heldArms(R = null, L = null) {
  const as = (h) => (h?.kind ? HELD_CASTER[h.kind] ?? HELD_AS[h.kind] ?? `held:${h.kind}` : null);
  const rhand = as(R), lhand = R?.two ? null : as(L);
  return { rhand, lhand, own: true };
}

/**
 * A loadout ({ rhand, lhand } realm ids) as the fight needs it: which hand swings (and its weight's id), which casts
 * (the left first, so a sword-and-wand Sendling swings and casts), and with what.
 */
export function armsOf({ rhand = null, lhand = null, own = false } = {}) {
  const castR = CAST[rhand] || null, castL = CAST[lhand] || null;
  const castHand = castL ? "L" : castR ? "R" : null;
  const caster = castHand === "L" ? lhand : castHand === "R" ? rhand : null;
  return {
    rhand,
    lhand,
    own, // (the Sendling's own pieces are the weapons: nothing hung for the fight)
    blade: castR ? null : rhand, // what the swing is with (null: fists)
    casterId: caster,
    cast: caster ? CAST[caster] : null,
    castHand,
    element: caster ? ELEMENT_OF[caster] || null : null,
    manaCost: caster ? MANA_COST[caster] ?? 12 : 0,
    trail: TRAIL[rhand] || "#eaff8a",
    mirror: rhand === "mirror_shield" || lhand === "mirror_shield",
    skill: skillOf(castR ? null : rhand, Boolean(castR) || (!rhand && Boolean(castL))),
  };
}
