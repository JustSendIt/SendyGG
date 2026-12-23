// A pet's part in a fight, shared by the page (companion.js, combat/index.js) and the server (game/meta/pets.mjs, which
// citadel.mjs, realm.mjs and colosseum.mjs ask): pure, no three.js, Node tests import it.
//
// When something hits a Sendling, the pet it wears goes for whoever did it. The server decides every pet blow:
// - against a monster (the Sendlands, the Kingdom Realm): the page asks (POST …/citadel/act {act:"pet"}, …/realm/pet),
//   the server checks the Send ID's active Sendling really wears a pet, the monster lives there and is near, and the
//   pet's cooldown, then names the damage: a small share of the monster's full health (PVE);
// - against a player (the Sendlands rim, the Colosseum and its open pit): the server sends the pet's blow back at the
//   attacker itself, right after it lets a blow through, at most once a cooldown: the same PVP damage for every pet.
// A pet helps but never carries a fight: its blow never takes the last of anyone's health (petBlow), so it never wins
// a kill, a knockout, loot or XP on its own, and once a cooldown it can't be farmed. Rarity is looks only: no number
// here reads which pet it is.

export const PET = {
  cooldownMs: 5000, // one pet blow every 5 s at most, wherever you are (one pet, one clock)
  pve: { frac: 0.05, min: 2, max: 40 }, // a monster: a twentieth of its full health, 2 to 40
  pvp: 6, // a player: 6, whatever the pet
  reach: 14, // m: a pet goes for a foe this close to its Sendling (the server's check for a monster's kill reach is wider)
  lookMs: 60_000, // how long the server trusts what it read of the Sendling's look
};

/** The damage of a pet's blow: on a monster of full health `hp` ("pve"), or on a player ("pvp"). Never the pet's kind. */
export function petDamage(where, hp = 0) {
  if (where === "pvp") return PET.pvp;
  const h = Number(hp);
  if (!Number.isFinite(h) || h <= 0) return PET.pve.min;
  return Math.max(PET.pve.min, Math.min(PET.pve.max, Math.round(h * PET.pve.frac)));
}

/** What a pet's blow of `dmg` takes from health `hp`: never the last point (a pet never knocks anyone out). */
export function petBlow(hp, dmg) {
  const h = Number(hp), d = Number(dmg);
  if (!Number.isFinite(h) || !Number.isFinite(d) || h <= 1 || d <= 0) return 0;
  return Math.min(Math.round(d), Math.floor(h) - 1);
}

/** Whether a pet that last struck at `last` (ms) may strike at `now`. */
export const petReady = (last, now) => !(now - (Number(last) || -Infinity) < PET.cooldownMs);

/** Whether a Sendling's look (sendlings.mjs readLook: worn, 16 ledger ids) wears a pet (slot 8, "pet"). */
export const wearsPet = (look) => Boolean(look && Array.isArray(look.worn) && look.worn[8] && String(look.worn[8]) !== "0");
