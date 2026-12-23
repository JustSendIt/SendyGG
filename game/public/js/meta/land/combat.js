// The Sendlands' fight on the Universe's combat layer (js/meta/combat/, installCombat): the land's space (its walls are
// the colliders' boxes, its ground the land's heightfield (ground-core.js), the Citadel safe, the outer rim PvP, the
// Shrine of Return where you wake), the realm hero's on-chain stats and weapons under your Sendlands gear, the foes and falls
// (realm/citadel/monsters.js startFoes, death.js startDeath: combat.startLand), and the rim's PvP with the other heroes
// in the room (presence.js): your blows go out as `hit` frames on the realm socket (citadel.mjs checks them: both on
// the rim, within reach, no more than you could hit), theirs come in through the same door as a foe's (strike: parry,
// dodge, guard and posture all apply), and a fall there names who downed you (they may take your pack at once).
//
//   const fight = await landCombat({ meta, hud, layer, cat, base, loadout, ME, presence });
//   fight.combat (ctx.combat for realm/citadel/index.js), fight.ctx (A's realm ctx: hp, mana, stats, monsters…)
//   fight.update(dt, t, reduced)   right after the player moves (world.js's land hook: afterPlayer)
import { installCombat, islandSpace } from "../combat/index.js";
import { NET } from "/realm/citadel/combat-net.js";
import { ANCHORS, blockedAt, isPvp, isSafe, waterAt } from "/realm/citadel/geo.js";

export async function landCombat({ meta, hud, layer, cat, base, loadout, ME, presence }) {
  const SIGNED = Number(ME?.account) > 0;
  const isl = islandSpace(meta);
  const space = {
    ...isl,
    safe: (x, z) => isSafe(x, z),
    pvp: (x, z) => isPvp(x, z),
    forbidden: (x, z) => isSafe(x, z) || Boolean(blockedAt(x, z)) || waterAt(x, z), // (no foe sets foot in the Citadel, a wall, the water)
    respawn: () => {
      const [sx, sy] = ANCHORS.shrine.at;
      return { x: sx + 0.5, z: sy + 3.2 }; // (its height: the ground there)
    },
  };

  // --- the rim's PvP: the other heroes as targets, as the fight's foes are (their blows on you come in below) ---
  const ch = presence.channel;
  const proxies = new Map(); // presence id → target
  function heroTarget(p) {
    const r = p.e.root.position;
    let hp = 1e6;
    const t = {
      id: p.id,
      type: "hero",
      hero: true,
      name: p.name,
      get x() { return r.x; }, set x(v) {},
      get z() { return r.z; }, set z(v) {},
      get y() { return Math.max(0, r.y); }, set y(v) {},
      vx: 0, vz: 0, vy: 0,
      // a blow's damage goes to them as a hit frame (the server checks it; they take it through their own guard)
      get hp() { return hp; },
      set hp(v) {
        const dmg = Math.round(hp - v);
        if (dmg > 0) ch.send({ event: "hit", payload: { to: p.id, by: ch.id, name: ch.name, dmg, x: +meta.player.pos.x.toFixed(2), z: +meta.player.pos.z.toFixed(2), magic: false } });
      },
      cfg: { name: p.name, def: 0, mass: 1, hp: 100, tag: 2.4, big: false },
      view: {},
      el: { classList: { remove() {}, add() {} } },
      posture: 0,
      dead: false,
    };
    return t;
  }
  // a room under the land (rooms-3d.js: a trading post's cellar, out where the foes roam) is out of the fight: while
  // you're in one the land's foes are let go and held (they stand up again out of sight once you're back up), and no
  // blow on the rim reaches you down there or goes up from it
  const inRoom = () => Boolean(meta.landRooms?.inside());
  let wasIn = false;
  let clearT = 0; // (while you're in a room: the next sweep for stragglers)
  const targets = () => {
    const out = [];
    const me = meta.player.pos;
    if (!presence.open || inRoom() || !isPvp(me.x, me.z)) return out; // only on the rim, and only you there with them
    for (const p of presence.players.list) {
      if (!p.e?.root || !isPvp(p.e.root.position.x, p.e.root.position.z) || (p.hp != null && p.hp <= 0)) continue;
      let t = proxies.get(p.id);
      if (!t) proxies.set(p.id, (t = heroTarget(p)));
      out.push(t);
    }
    return out;
  };

  const look = { rhand: "iron_sword", ...(loadout ?? {}) };
  // a monster that hits you has your pet to answer to: the server names its blow (citadel.mjs "pet": a pet worn, near,
  // its cooldown)
  const petHit = (m) => (SIGNED ? NET.pet(m.type, m.x, m.z).then((r) => r.pet ?? null) : null);
  const hook = await installCombat({ meta, hud, layer, space, rules: cat.rules?.combat ?? {}, loadout: look, stats: base, hooks: { targets, petHit }, signed: SIGNED, me: ME });
  const land = await hook.startLand(cat);
  const C = hook.ctx.combat;

  // a hero's blow on you (the server let it through: both on the rim, in reach, in their power)
  ch.on("broadcast", { event: "hit" }, ({ payload: d }) => {
    if (d.to !== ch.id || hook.fainted || inRoom() || !isPvp(meta.player.pos.x, meta.player.pos.z)) return;
    const before = hook.ctx.hp();
    const by = { x: Number(d.x) || 0, z: Number(d.z) || 0, dmg: Math.max(1, Number(d.dmg) || 1), name: String(d.name ?? "A hero"), by: d.by };
    C.strike(by, { x: by.x, z: by.z, dmg: by.dmg, projectile: Boolean(d.magic), by: d.by });
    const dmg = Math.max(0, Math.round(before - hook.ctx.hp()));
    if (dmg) ch.send({ event: "ouch", payload: { dmg, hp: Math.round(hook.ctx.hp()), mhp: hook.ctx.stats().hp } });
    if (hook.ctx.hp() <= 0) ch.send({ event: "ko", payload: { by: d.by, byName: by.name, magic: Boolean(d.magic) } });
  })
    .on("broadcast", { event: "ouch" }, ({ payload: d }) => {
      const p = presence.players.get(d.id);
      if (!p) return;
      p.hp = d.hp;
      p.mhp = d.mhp;
      hook.ctx.floatText(p.e.root.position.x, 2.4, p.e.root.position.z, `-${Math.round(d.dmg) || 0}`, "#ffffff");
    })
    // a pet's blow on the rim (citadel.mjs sends it: a hero hit one with a pet, so its pet hits back): the pet's lunge
    // drawn for everyone, and when it's at you, from your health (never the last point), the room told as for a hit
    .on("broadcast", { event: "pet" }, ({ payload: d }) => {
      const to = d.to === ch.id ? meta.player.pos : presence.players.get(d.to)?.e?.root?.position;
      const av = d.owner === ch.id ? meta.avatar : presence.players.get(d.owner)?.e?.avatar;
      if (!to) return;
      const hurt = () => {
        if (d.to !== ch.id || hook.fainted || inRoom() || !isPvp(meta.player.pos.x, meta.player.pos.z)) return;
        const got = C.petHurt(Number(d.dmg) || 0);
        if (got) ch.send({ event: "ouch", payload: { dmg: got, hp: Math.round(hook.ctx.hp()), mhp: hook.ctx.stats().hp, pet: true } });
      };
      if (!av?.pet?.attack((out) => out.set(to.x, to.y + 0.9, to.z), hurt)) hurt();
    })
    .on("broadcast", { event: "ko" }, ({ payload: d }) => {
      const p = presence.players.get(d.id);
      if (p) (p.hp = 0), hook.ctx.burst(p.e.root.position.x, 0.8, p.e.root.position.z, "#ff5a5a", 16);
      if (d.by === ch.id) hook.ctx.floatText(meta.player.pos.x, 2.2, meta.player.pos.z, `You took down ${p?.name ?? "a hero"}!`, "#c8ff2e");
      const by = presence.players.get(d.by)?.name ?? (d.by === ch.id ? "You" : "A hero"); // (the room's names: never one a frame brought)
      presence.chatLine("", `⚔ ${by} downed ${p?.name ?? "a hero"} on the rim`, true);
    });

  let wearTimer = 0;
  return {
    hook,
    combat: C,
    ctx: hook.ctx,
    land,
    /** The land's systems (index.js) take the kills, and your gear shows in your hands (vault.js wornLook). */
    attach(sys) {
      hook.attach({ sys });
      let sig = "";
      const wear = () => {
        const w = { ...look, ...(sys.wornLook?.() ?? {}) };
        const k = JSON.stringify(w);
        if (k !== sig) (sig = k), hook.wield(w);
      };
      wear();
      wearTimer = setInterval(wear, 2000);
    },
    update(dt, t, reduced) {
      const down = inRoom();
      if (down !== wasIn) (wasIn = down), land.foes?.pause(down);
      if (down && (clearT -= dt) <= 0) (clearT = 0.5), land.foes?.clear(); // (and a straggler that got in since, a beacon's wave: none stand in the land meanwhile)
      hook.update(dt, t, reduced);
    },
    dispose() {
      clearInterval(wearTimer);
      hook.dispose();
    },
  };
}
