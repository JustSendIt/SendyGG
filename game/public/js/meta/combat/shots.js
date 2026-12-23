// Your spells: a wand's or a staff's ball flies a real arc (combat-math ballistic) from your hand to where it should
// land: a locked or soft-aimed foe where it will be (lead by its speed), else a little short of the range. It bursts
// on the first foe, a wall, the ground or at its range; a staff's splashes, thunder jumps on to the nearest two, ice
// slows what it hits. Elements ride on the hit (fire, frost, storm, void, light). Drawn in the Universe's neon (an
// additive core and halo, no lights: adding lights live recompiles every shader).
//
//   const shots = createShots({ meta, space, host });  shots.cast(from, to, spec, o) · shots.update(dt, t)
// host: { monsters(), hitMonster(m, power, o), burst(x, y, z, color, n), shake(v), sfx(name, p), targets() (others to
//         hit: PvP), hitTarget(t, power, o), reach(m, small, big) }
import * as THREE from "three";
import { CM } from "./core.js";

const GEO = new THREE.SphereGeometry(1, 14, 10);
const mats = new Map();
function matsFor(color) {
  let m = mats.get(color);
  if (!m) {
    const c = new THREE.Color(color);
    m = {
      core: new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff4c0").multiplyScalar(2.2), toneMapped: false }),
      shell: new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.8), toneMapped: false }),
      halo: new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.4), transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    };
    m.core.name = m.shell.name = m.halo.name = "Neon_spell";
    mats.set(color, m);
  }
  return m;
}

export function createShots({ meta, space, host }) {
  const { scene } = meta;
  const live = [], blasts = [], bolts = [];
  const pool = [];
  function body(color, size) {
    const g = pool.pop() ?? new THREE.Group();
    if (!g.children.length) for (let i = 0; i < 3; i++) g.add(new THREE.Mesh(GEO));
    const m = matsFor(color);
    const [core, shell, halo] = g.children;
    core.material = m.core;
    shell.material = m.shell;
    halo.material = m.halo;
    core.scale.setScalar(0.11 * size);
    shell.scale.setScalar(0.2 * size);
    halo.scale.setScalar(0.38 * size);
    g.visible = true;
    scene.add(g);
    return g;
  }
  function free(g) {
    scene.remove(g);
    pool.push(g);
  }

  /**
   * Fires a ball from `from` ({x, y, z}) toward `to` ({x, y, z}: where it should land), spec a weapons.js CAST entry.
   * o: { element, power, mult, hand }. Returns the shot (tests read its arc).
   */
  function cast(from, to, spec, o = {}) {
    const g = body(spec.color, spec.size || 1);
    g.position.set(from.x, from.y, from.z);
    const grav = spec.grav ?? (spec.aoe ? 10 : 8); // a real arc you can see (heavier staff balls drop more)
    const v = CM.ballistic(from, to, CM.flightTime(Math.hypot(to.x - from.x, to.z - from.z), spec.speed || 15), grav);
    const s = { g, x: from.x, y: from.y, z: from.z, vx: v.vx, vy: v.vy, vz: v.vz, grav, c: spec, dist: 0, age: 0, trail: 0, el: o.element ?? null, power: o.power ?? 10, mult: o.mult ?? 1, hand: o.hand ?? "R", peak: from.y, from: { ...from }, to: { ...to }, track: [Math.round(from.y * 100) / 100] };
    live.push(s);
    host.burst(from.x, from.y, from.z, spec.color, 5);
    return s;
  }
  function chill(m, c) {
    if (!c.slow) return;
    m.chill = performance.now() + c.slow.ms;
    m.chillMul = c.slow.mul;
    host.burst(m.x, 0.8 + (m.y || 0), m.z, "#cfefff", 8);
    host.floatText(m.x, 1.6, m.z, "Slowed", "#9ae8ff");
  }
  const LINE = new THREE.BoxGeometry(1, 1, 1);
  const boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff27a").multiplyScalar(2), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  function bolt(a, b) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const m = new THREE.Mesh(LINE, boltMat.clone());
    m.scale.set(0.09, 0.09, len);
    m.position.set((a.x + b.x) / 2, space.groundAt(b.x, b.z, 2) + 1, (a.z + b.z) / 2);
    m.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    scene.add(m);
    bolts.push({ m, age: 0 });
    host.burst(b.x, 1, b.z, "#fff27a", 8);
  }
  // thunder: the strike jumps from what it hit to the nearest after it
  function chain(s, first, power) {
    const n = s.c.chain;
    if (!n) return;
    const near = host
      .monsters()
      .filter((m) => !m.dead && m !== first && Math.hypot(m.x - first.x, m.z - first.z) < 4.5)
      .sort((a, b) => Math.hypot(a.x - first.x, a.z - first.z) - Math.hypot(b.x - first.x, b.z - first.z))
      .slice(0, n);
    let from = first;
    for (const q of near) {
      bolt(from, q);
      host.hitMonster(q, power * 0.6, { magic: true, element: "storm" });
      from = q;
    }
  }
  function explode(s) {
    const { x, y, z, c } = s;
    host.burst(x, y, z, c.color, 14);
    host.burst(x, y, z, "#fff4c0", 6);
    const b = new THREE.Mesh(GEO, matsFor(c.color).halo.clone());
    b.position.set(x, y, z);
    scene.add(b);
    blasts.push({ m: b, age: 0, r: 0.6 + (c.aoe || 0) * 0.6 });
    if (c.aoe) {
      host.sfx("boom", 0.6);
      const aoe = c.aoe * (1 + host.tal("aoePct") / 100);
      for (const m of host.monsters()) if (!m.dead && m !== s.hit && Math.hypot(m.x - x, m.z - z) < aoe) host.hitMonster(m, s.power * 0.6 * s.mult, { magic: true, element: s.el, impulse: 9 });
      for (const t of host.targets()) if (t !== s.foe && Math.hypot(t.x - x, t.z - z) < aoe) host.hitTarget(t, s.power * 0.6, { magic: true, element: s.el });
    }
    if (c.dragon || c.size >= 3) host.shake(0.3);
    free(s.g);
  }

  function update(dt, t) {
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i];
      s.age += dt;
      s.vy -= s.grav * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.dist += Math.hypot(s.vx, s.vz) * dt;
      s.peak = Math.max(s.peak, s.y);
      if (s.track.length < 64 && (s.trackT = (s.trackT || 0) + dt) > 0.05) (s.trackT = 0), s.track.push(Math.round(s.y * 100) / 100);
      s.g.position.set(s.x, s.y, s.z);
      s.g.children[2].scale.setScalar(0.38 * (s.c.size || 1) * (1 + Math.sin(t * 40) * 0.12));
      if ((s.trail += dt) > 0.03) (s.trail = 0), host.burst(s.x, s.y, s.z, s.c.color, 1);
      let hit = null;
      for (const m of host.monsters()) {
        if (m.dead) continue;
        const my = (m.y || 0) + space.groundAt(m.x, m.z, s.y + 1) + (m.cfg.fly ? 1.1 : 0.55);
        if (Math.hypot(m.x - s.x, m.z - s.z) < host.reach(m, 0.75, 1.3) && Math.abs(my - s.y) < (m.cfg.giant ? 2.5 : 1.2)) {
          hit = m;
          break;
        }
      }
      if (!hit) for (const tg of host.targets()) if (Math.hypot(tg.x - s.x, tg.z - s.z) < 0.7 && s.y > tg.y && s.y < tg.y + 1.8) s.foe = tg;
      const ground = space.groundAt(s.x, s.z, s.y + 0.5);
      const wall = space.solid(s.x, s.y, s.z, 0.12);
      if (hit) {
        s.hit = hit;
        host.hitMonster(hit, s.power * s.mult, { magic: true, element: s.el, impulse: 8 });
        chill(hit, s.c);
        chain(s, hit, s.power);
      }
      if (s.foe) host.hitTarget(s.foe, s.power, { magic: true, element: s.el, slow: s.c.slow });
      const landed = s.y <= ground + 0.05;
      if (hit || s.foe || wall || landed || s.dist > s.c.range * 1.4 || s.age > 6) {
        s.end = hit ? "foe" : s.foe ? "player" : wall ? "wall" : landed ? "ground" : "range";
        explode(s);
        live.splice(i, 1);
        host.landed?.(s);
      }
    }
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.age += dt / 0.22;
      b.m.material.opacity = 0.9 * (1 - b.age);
      if (b.age >= 1) scene.remove(b.m), b.m.material.dispose(), bolts.splice(i, 1);
    }
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i];
      b.age += dt / 0.28;
      b.m.scale.setScalar(b.r * (0.4 + b.age));
      b.m.material.opacity = 0.6 * (1 - b.age);
      if (b.age >= 1) scene.remove(b.m), b.m.material.dispose(), blasts.splice(i, 1);
    }
  }
  function clear() {
    for (const s of live.splice(0)) free(s.g);
  }
  return { cast, update, clear, live };
}
