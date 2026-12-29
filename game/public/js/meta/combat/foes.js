// The fight's foes on the Universe: their bodies and their loop. A foe is the realm's monster object, unchanged in
// shape, so realm/citadel/monsters.js drives it as it did on the old engine: { type, entry, cfg, view, el, bar, x, z,
// y, hp, vx, vz, t, kb, kvx, kvz, flash, face, seed, … }. Its body is one of Sendy's Glitches (realm/lib/sendy3d.js
// makeGlitch) or, for the test yard, a training dummy; its name tag is a Universe label (labels.js) with the realm's
// markup (`Name<div class="thp"><i></i></div>`), so monsters.js's own tag styles and posture bar still apply.
//
//   const foes = createFoes({ meta, space, host });   foes.spawn(entry) · foes.update(dt, now, wdt) · foes.list
// host: { MONSTERS, splat(m, speed), shove(m, ux, uz, impulse, power), think(m, wdt, now, dx, dz, dist) → [vx, vz]
//         or null, player() → { x, y, z }, fainted(), hitStopLeft() }
import * as THREE from "three";
import { CM, knockStep } from "./core.js";
import { makeGlitch } from "../../../realm/lib/sendy3d.js";
import { makeDummy } from "./dummy.js";

const wrap = CM.wrap;

export { makeDummy };

export function createFoes({ meta, space, host }) {
  const { scene, labels } = meta;
  const monsters = [];
  const stats = { spawned: 0, dropped: 0 };

  function makeView(type, cfg) {
    if (cfg.dummy) return makeDummy(cfg.look || {});
    if (cfg.view) return cfg.view(type, cfg); // a body of the land's own (the Colosseum's gladiator: a person)
    const v = makeGlitch(cfg.glitch || type);
    return v;
  }
  /** entry: a type (a key of host.MONSTERS), or { type, spot: [x, z] } (the realm's tile spot: it stands at +0.5, +0.75). */
  function spawn(entry) {
    const type = entry.type || entry, cfg = host.MONSTERS[type];
    if (!cfg) return null;
    const P = host.player();
    let x = P.x + 6, z = P.z;
    if (entry.at) [x, z] = entry.at;
    else if (entry.spot) (x = entry.spot[0] + 0.5), (z = entry.spot[1] + 0.75);
    const view = makeView(type, cfg);
    scene.add(view.g);
    const el = document.createElement("div");
    el.className = "tag cb-tag";
    el.innerHTML = `${cfg.name}<div class="thp"><i></i></div>`;
    const tagY = (cfg.tag || (cfg.big ? 2.4 : cfg.fly ? 1.7 : 1.15)) + 0.15;
    const tag = labels.add({ anchor: view.g, el, y: tagY, far: cfg.boss ? 26 : 16, priority: 2, cls: "cb-foe" });
    const m = { type, entry, cfg, view, el, tag, bar: el.querySelector("i"), x, z, y: 0, vy: 0, hp: cfg.hp, mhp: cfg.hp, vx: 0, vz: 0, t: 0, kb: 0, kvx: 0, kvz: 0, flash: 0, face: entry.face ?? Math.random() * Math.PI * 2, seed: Math.random() * 10 };
    view.g.position.set(x, space.groundAt(x, z, (entry.y ?? 0.5) + 1.5), z); // (entry.y: the floor it stands on, a deck's or a roof's)
    view.g.rotation.y = m.face;
    monsters.push(m);
    stats.spawned++;
    return m;
  }
  /** Out of the world for good (the spawn manager let it go, or it died a while ago). */
  function drop(m) {
    const i = monsters.indexOf(m);
    if (i >= 0) monsters.splice(i, 1);
    scene.remove(m.view.g);
    m.view.dispose?.();
    m.tag?.remove();
    m.el.remove();
    if (m.view.ring) scene.remove(m.view.ring, m.view.disc);
    m.dead = true;
    m.dying = 2;
    stats.dropped++;
  }
  // can a foe stand there? (the land's walls and water through space.free, the Citadel through space.forbidden)
  function monsterFree(m, x, z) {
    if (space.forbidden?.(x, z)) return false;
    if (space.safe?.(x, z, 0.35)) return false;
    if (m.cfg.fly) return space.inBounds ? space.inBounds(x, z) : true;
    const r = m.cfg.giant ? m.cfg.size * 0.6 : m.cfg.big ? 0.56 : m.cfg.dummy ? 0.36 : 0.31;
    return space.free(x, z, r, space.groundAt(m.x, m.z, 2) + 0.05);
  }

  const P0 = { x: 0, y: 0, z: 0 };
  function update(dt, now, wdt, t) {
    const P = host.player() || P0;
    const frozen = host.hitStopLeft() > 0; // a hit's heartbeat: the foes hold still
    const fdt = frozen ? 0 : wdt;
    for (const mo of monsters) {
      const v = mo.view;
      v.anim?.(fdt, mo);
      if (mo.dead) {
        if (mo.dying !== undefined && mo.dying < 1) {
          mo.dying += fdt / 0.22;
          v.g.scale.y = (v.sy || 1) * Math.max(0.01, 1 - mo.dying);
          if (mo.dying >= 1) (v.g.visible = false), (mo.dying = 2);
        }
        continue;
      }
      const dx = P.x - mo.x, dz = P.z - mo.z, dist = Math.hypot(dx, dz) || 1;
      const ox = mo.x, oz = mo.z;
      let vx = 0, vz = 0;
      if (mo.kb > 0) {
        // knocked flying: friction bleeds the speed; a wall or another foe on the way is a splat
        const sp = Math.hypot(mo.kvx, mo.kvz), nx = mo.x + mo.kvx * fdt, nz = mo.z + mo.kvz * fdt;
        let bumped = null;
        for (const o of monsters) {
          if (o === mo || o.dead || o === mo.bumped || o.asleep) continue;
          if (Math.hypot(o.x - nx, o.z - nz) > (mo.cfg.big ? 0.8 : 0.5) + (o.cfg.big ? 0.8 : 0.5)) continue;
          bumped = o;
          break;
        }
        if (bumped && sp >= CM.SPLAT_MIN) {
          // two bodies meet: both take it, and the one struck flies on with its share
          const mm = host.massOf(mo), mb = host.massOf(bumped);
          const [keep, give] = CM.transfer(sp, mm, mb);
          mo.bumped = bumped;
          host.splat(mo, sp);
          host.splat(bumped, sp);
          host.shove(bumped, mo.kvx / sp, mo.kvz / sp, give * mb, mo.kbPow);
          bumped.bumped = mo;
          mo.kvx *= keep / sp;
          mo.kvz *= keep / sp;
        } else if (fdt > 0) {
          const hitAt = knockStep(mo, fdt, (x, z) => monsterFree(mo, x, z));
          if (hitAt >= CM.SPLAT_MIN) host.splat(mo, hitAt);
        }
      } else if (mo.stagger > now || (mo.y || 0) > 0.05) {
        vx = vz = 0; // reeling from a hit, or up in the air
      } else {
        const want = host.think(mo, fdt, now, dx, dz, dist);
        if (want) (vx = want[0]), (vz = want[1]);
      }
      if (mo.dead) continue; // a splat can finish it
      if (mo.chill > now) (vx *= mo.chillMul), (vz *= mo.chillMul);
      if (fdt > 0 && mo.kb <= 0) {
        if (monsterFree(mo, mo.x + vx * fdt, mo.z)) mo.x += vx * fdt;
        else mo.t = 0;
        if (monsterFree(mo, mo.x, mo.z + vz * fdt)) mo.z += vz * fdt;
        else mo.t = 0;
      }
      mo.velX = fdt > 0 ? (mo.x - ox) / fdt : 0; // (for shots that lead it)
      mo.velZ = fdt > 0 ? (mo.z - oz) / fdt : 0;
      if (Math.hypot(vx, vz) > 0.05 && mo.kb <= 0 && !mo.cfg.dummy) mo.face += wrap(Math.atan2(vx, vz) - mo.face) * Math.min(1, fdt * 8);
      if ((mo.y || 0) > 0 || mo.vy > 0) {
        // launched, then down
        mo.vy -= 22 * fdt;
        mo.y = Math.max(0, (mo.y || 0) + mo.vy * fdt);
        if (!mo.y) mo.vy = 0;
      }
      mo.posture = CM.postureTick(mo.posture || 0, (now - (mo.postAt || 0)) / 1000, fdt, mo.cfg.boss ? 10 : 16);
      v.g.position.set(mo.x, space.groundAt(mo.x, mo.z, (v.g.position.y || 0) + 1.5) + (mo.y || 0), mo.z);
      v.g.rotation.y = mo.face;
      const tt = t + mo.seed;
      if (v.dummy) {
        // a dummy rocks back on its post when struck, and springs upright
        mo.rock = (mo.rock || 0) + (-(mo.rockA || 0) * 60 - (mo.rock || 0) * 7) * fdt;
        mo.rockA = (mo.rockA || 0) + mo.rock * fdt;
        v.body.rotation.x = -(mo.rockA || 0);
        if (mo.ai?.s === "tell") v.arms.forEach((a, i) => (a.rotation.z = (i ? -1 : 1) * (0.2 + 0.9 * Math.min(1, (now - mo.ai.t0) / mo.ai.ms))));
        else v.arms.forEach((a) => (a.rotation.z *= Math.max(0, 1 - fdt * 10)));
      } else if (mo.cfg.fly) v.body.position.y = 1.1 + Math.sin(tt * 3) * 0.15;
      // white on a hit; a tell's glow; gold while broken open
      if (mo.flash > 0) {
        mo.flash -= fdt;
        for (const mt of v.mats) mt.emissive?.set("#ffffff");
      } else if (mo.glow || mo.brokenUntil > now) {
        const k = mo.glow ? mo.glowK ?? 1 : 0.35 + 0.25 * Math.sin(now / 90);
        for (const mt of v.mats) mt.emissive?.set(mo.glow || "#ffe14a").multiplyScalar(k);
      } else for (let i = 0; i < v.mats.length; i++) v.mats[i].emissive?.copy(v.base[i]);
      // the tag's health
      const top = mo.mhp || mo.cfg.hp;
      const hidden = mo.hp >= top;
      if (mo.bar.parentNode.hidden !== hidden) mo.bar.parentNode.hidden = hidden;
      const w = `${Math.max(0, mo.hp / top) * 100}%`;
      if (mo.bar.style.width !== w) mo.bar.style.width = w;
    }
  }

  function clear() {
    for (const m of [...monsters]) drop(m);
  }
  return { monsters, spawn, drop, monsterFree, update, clear, stats };
}
