// A Kingdom Realm area's fight on the Universe's combat layer (js/meta/combat/ installCombat): your Sendling with the
// realm hero's on-chain stats and weapons, the area's monsters as realm/citadel/monsters.js archetypes (startFoes on
// the area's own ground: realm/areas/foes.js, the old engine's numbers), each district keeping its own, a kill's drop
// the server's (game/meta/realm.mjs /kill: its gap and day caps), XP and coins on your realm save, and a fall that
// wakes you at the area's safe spot (the Lair's camp, the plaza, the way in).
//
//   const fight = await realmFight({ meta, hud, layer, spec, ME, base, loadout, realm });   (realm: realm-state.js)
//   fight.update(dt, t, reduced)   right after the player moves (the land hook's afterPlayer)
//   fight.hook (installCombat's), fight.hooks (its hooks: targets, faint, smoked), fight.foes (startFoes's), fight.slots
//   (who lives where), fight.field (xp, kills, coins: the realm save's)
import * as THREE from "three";
import { NET } from "../../net.js";
import { bus } from "../bus.js";
import { installCombat, islandSpace } from "../combat/index.js";
import { startFoes } from "/realm/citadel/monsters.js";
import { realmCatalogue, realmMonsters, spawnSlots, spawnSpot } from "/realm/areas/foes.js";
import { makeGlitch, makeSendlingHero } from "/realm/lib/sendy3d.js";
import { smallCastNoShadow } from "/realm/areas/art.js";
import { lightChip } from "../../vr/see.js";

const NEAR = 40; // m: a district's monsters stand (on a spot this near you) while you're this near its box
const FAR = 60; // m: and go (not killed: back when you come near) past this
const CAP = lightChip() ? 5 : 7; // at most this many up at once (each is a model of its own)
// the gladiator's kit (world3d/main.js makeMonster): a person, in arena gear
const GLADIATOR = { skin: 2, hc: 1, hs: "short", equipment: { head: "iron_helm", body: "steel_armor", rhand: "iron_sword", lhand: "inferno_staff", feet: "iron_greaves" } };

export async function realmFight({ meta, hud, layer, spec, ME, base, loadout, realm }) {
  const g = spec.grid, A = g.A, P = meta.player.pos;
  const SIGNED = Number(ME?.account) > 0;
  const NETQ = NET.testnet ? "?net=testnet" : "";
  const safe = A.safe ? { x: A.safe.x, z: A.safe.y, r: A.safe.r } : null;
  const inSafe = (x, z, pad = 0) => Boolean(safe) && Math.hypot(x - safe.x, z - safe.z) < safe.r + pad;
  const blockedAt = (x, z) => {
    const cx = Math.floor(x), cz = Math.floor(z);
    return cx < 0 || cz < 0 || cx >= g.W || cz >= g.H || g.blocked[cz][cx];
  };
  // where a fall wakes you: the Lair's camp, the city's plaza (the overworld's `respawn`), else the way in
  const wake = A.arrive?.respawn ?? (safe ? { x: safe.x - 0.5, y: safe.z - 0.75 } : null) ?? A.start;
  const space = {
    ...islandSpace(meta),
    safe: (x, z) => inSafe(x, z),
    pvp: () => false, // (the Colosseum's PvP is the pit's own: its feature hook)
    forbidden: (x, z) => inSafe(x, z, 0.35) || blockedAt(x, z),
    respawn: () => ({ x: wake.x + 0.5, y: 0.6, z: wake.y + 0.75 }),
  };

  const MONSTERS = realmMonsters(spec.area);
  // a creature is one of Sendy's Glitches (as foes.js makes them), its small parts casting no shadow
  for (const k of Object.keys(MONSTERS))
    MONSTERS[k].view = () => {
      const v = makeGlitch(k);
      v.ready?.then(() => smallCastNoShadow(v.g, MONSTERS[k].giant ? 1.2 : 0.35));
      return v;
    };
  // the gladiator is a person: a Sendling in arena kit, its arms swinging as it strikes
  MONSTERS.gladiator.view = () => {
    const h = makeSendlingHero(GLADIATOR);
    meta.scene.add(h.root);
    return { g: h.root, body: h.root, mats: [], base: [], arms: [], legs: [], wings: [], club: new THREE.Object3D(), sy: 1, hero: h, human: true, anim: (dt, mo) => h.update(dt, { atk: mo.ai?.s === "tell" ? 0.2 : -1 }) };
  };

  // --- your realm save: XP, kills and coins (realm-state.js: the same save the bag, the shops and the farm write) ---
  const field = realm.field;
  const saveSoon = () => realm.save("field");

  // --- a kill: the server's drop, your XP and coins ---
  let guestHint = false;
  const kills = { reported: 0, drops: 0 };
  function onKill(m) {
    const cfg = m.cfg, ctx = hook.ctx;
    if (!cfg.land) return;
    bus.emit("realmKill", { kind: cfg.id ?? null }); // (the realm's quest loop: meta/loops.js)
    const coins = cfg.coins ? cfg.coins[0] + Math.floor(Math.random() * (cfg.coins[1] - cfg.coins[0] + 1)) : 0;
    const before = 1 + Math.floor(field.xp / 100);
    field.xp += cfg.xp | 0;
    field.kills += 1;
    field.coins += coins;
    ctx.floatText(m.x, 1.8, m.z, `+${cfg.xp} XP`, "#ffe066");
    if (coins) ctx.floatText(m.x, 2.2, m.z, `+${coins} coins`, "#ffd23a");
    if (1 + Math.floor(field.xp / 100) > before) ctx.floatText(P.x, 2.4, P.z, "LEVEL UP!", "#7ae0ff");
    saveSoon();
    for (const s of slots) if (s.m === m) (s.m = null), (s.next = performance.now() + (cfg.respawn || 12000 + Math.random() * 6000));
    if (!SIGNED) {
      if (!guestHint) (guestHint = true), ctx.chatLine("", "Monster loot is for signed-in heroes: sign in at Sendy Universe to earn it.", true);
      return;
    }
    const x = m.x, z = m.z;
    kills.reported++;
    fetch(`/api/rh/meta/realm/kill${NETQ}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ monster: m.type, area: spec.area }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (!r) return;
        if (r.drop) kills.drops++, ctx.floatText(x, 2.6, z, `+1 ${r.drop.replace(/_/g, " ")}`, "#c8ff2e");
        dispatchEvent(new CustomEvent("realm:kill", { detail: { monster: m.type, area: spec.area, result: r } }));
      })
      .catch(() => {});
  }

  // (the features add theirs: the Colosseum's PvP targets and knockout, a smoke bomb's vanish)
  // a monster that hits you has your pet to answer to: the server names its blow (realm.mjs /realm/pet: a pet worn, its
  // cooldown)
  const petHit = (m) =>
    SIGNED
      ? fetch(`/api/rh/meta/realm/pet${NETQ}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ monster: m.type, area: spec.area }) })
          .then((r) => (r.ok ? r.json() : null))
          .then((r) => r?.pet ?? null)
      : null;
  const hooks = { targets: () => [], petHit };
  const hook = await installCombat({ meta, hud, layer, space, rules: {}, loadout, stats: base, MONSTERS, hooks, signed: SIGNED, me: ME });

  // --- who lives where: each slot's monster stands while you're near its district, comes back after its respawn ---
  const slots = spawnSlots(g).map((s) => ({ ...s, m: null, next: 0 }));
  const boxDist = ([x0, z0, x1, z1]) => Math.hypot(Math.max(x0 - P.x, 0, P.x - x1), Math.max(z0 - P.z, 0, P.z - z1));
  let paused = false;
  const world = {
    forbidden: (x, z) => space.forbidden(x, z),
    safe: (x, z) => inSafe(x, z),
    pvp: () => false,
    levelAt: () => 1,
    playerSafe: () => inSafe(P.x, P.z, 0.2),
    manage(now, api) {
      if (paused) return;
      for (const s of slots) {
        if (s.m && (s.m.dead || !hook.ctx.monsters.includes(s.m))) s.m = null;
        if (s.m && Math.hypot(s.m.x - P.x, s.m.z - P.z) > FAR && s.m.ai?.s !== "chase" && !s.m.cfg.giant) {
          api.drop(s.m); // out of range: gone for now, back when you come near
          s.m = null;
          continue;
        }
        if (s.m || now < s.next || boxDist(s.box) > NEAR || (!s.spot && slots.filter((o) => o.m).length >= CAP)) continue;
        const at = spawnSpot(g, s, P.x, P.z);
        if (!at || (!s.spot && Math.hypot(at[0] - P.x, at[1] - P.z) > NEAR)) {
          s.next = now + 1500; // (a spot out of range: another try in a moment, nearer)
          continue;
        }
        s.m = api.spawn(s.type, at[0] + 0.5, at[1] + 0.5);
        if (!s.m) s.next = now + 2000;
      }
    },
  };
  const foes = startFoes(hook.ctx, realmCatalogue(spec.area), world);
  hook.attach({ foes, sys: { onKill } });
  Object.assign(hook.combat, { foes });

  return {
    hook,
    hooks,
    space,
    foes,
    slots,
    field,
    kills,
    /** Hold the spawn manager and let every foe go (tests, the economy's quiet moments). */
    pause(on = true) {
      paused = Boolean(on);
      if (paused) foes.clear();
    },
    update: (dt, t, reduced) => hook.update(dt, t, reduced),
    dispose() {
      realm.flush();
      hook.dispose();
    },
  };
}
