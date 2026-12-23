// Pets in fights, judged here (public/js/meta/pets/rules.js has the rules and why). One judge for the whole world, so
// one pet keeps one cooldown wherever its Sendling fights: citadel.mjs (the Sendlands: its "pet" act on a monster, its
// rim's PvP), realm.mjs (the Kingdom Realm's monsters, the Colosseum's open pit) and colosseum.mjs (a party's fight)
// each ask it.
//
//   const pets = createPets({ lookOf: (a) => sendlings.lookOf(a), clock });
//   pets.pve(account, monsterHp)   -> { dmg } (await: the look is read), or { why } when no blow
//   pets.pvp(account)              -> damage of its pet's blow back at whoever just hit it, or 0 (sync: the look as last
//                                     read, refreshed in the background; a Sendling just put on counts from its next read)
//   pets.has(account)              -> true / false / null (not read yet), sync
import { PET, petDamage, petReady, wearsPet } from "../public/js/meta/pets/rules.js";

export function createPets({ lookOf = null, clock = Date.now } = {}) {
  const looks = new Map(); // account -> { at, pet: boolean }
  const reading = new Map(); // account -> promise
  const last = new Map(); // account -> ms of its pet's last blow
  function read(a) {
    if (!lookOf || !a) return Promise.resolve(false);
    if (reading.has(a)) return reading.get(a);
    const p = Promise.resolve()
      .then(() => lookOf(a))
      .then(
        (look) => wearsPet(look),
        () => looks.get(a)?.pet ?? false, // (the chain unread: what we knew stands)
      )
      .then((pet) => {
        looks.set(a, { at: clock(), pet });
        if (looks.size > 20_000) looks.clear();
        return pet;
      })
      .finally(() => reading.delete(a));
    reading.set(a, p);
    return p;
  }
  function has(a) {
    const l = looks.get(a);
    if (!l || clock() - l.at > PET.lookMs) read(a).catch(() => {});
    return l ? l.pet : null;
  }
  function strike(a) {
    const t = clock();
    if (!petReady(last.get(a), t)) return false;
    last.set(a, t);
    if (last.size > 20_000) last.clear();
    return true;
  }
  return {
    has,
    /** Starts reading a Send ID's look (a room join), so its first fight has it. */
    warm: (a) => void has(a),
    async pve(a, hp) {
      if (!a) return { why: "sign in to fight with your pet" };
      const l = looks.get(a);
      const pet = l && clock() - l.at <= PET.lookMs ? l.pet : await read(a);
      if (!pet) return { why: "your Sendling wears no pet" };
      if (!strike(a)) return { why: "your pet is catching its breath", wait: PET.cooldownMs - (clock() - last.get(a)) };
      return { dmg: petDamage("pve", hp) };
    },
    pvp(a) {
      if (!a || has(a) !== true || !strike(a)) return 0;
      return petDamage("pvp");
    },
    /** Forgets a Send ID's look (tests; its Sendling changed). */
    forget: (a) => looks.delete(a),
  };
}
