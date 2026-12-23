// The Sendlands' monsters (SPEC.md "D. Combat and monsters"): the catalogue's 48 monsters as the realm engine's
// MONSTERS entries, the spawn manager that keeps them near the player (and never inside the Citadel), each camp's
// guards when you come near it (the land is 8.8 km: its camps keep it peopled), and the AI
// archetypes, each with a tell you can read. world3d/main.js runs the bodies (knockback, posture, the hits); this
// file decides what each foe wants to do, frame by frame, through ctx.combat.
//
//   catalogueMonsters(cat)  → { key: engine monster }         (pure: the node test reads it)
//   lairOf(region), spawnSpotOk(x, y)                          (pure: geo only)
//   startFoes(ctx, cat, world)  → { think, update, onKill, forbidden, safe, spawn, list, shots, stats }
//     world (optional): another land's ground for the same foes (the Kingdom Realm's areas, js/meta/land/realm-foes.js):
//     { forbidden(x, z), safe(x, z), pvp(x, z), levelAt(x, z), playerSafe(), manage(now, api) } (api: { spawn, live,
//     drop(m) }); left out, the Sendlands' own (geo.js, the spawn manager below)
//
// The archetypes (catalogue `ai`): melee, lunge, slam, spit, charge, blink, summon, mimic, lure, mirror. Every
// attack starts with a tell of the catalogue's tellMs: the foe roots, glows and shows "!" (or "!!" for one you can't
// block: jump or roll it), and a slam paints its ring, a lunge or a charge its lane. Harder tiers feint, chain
// combos and lead their shots; packs share the work out (two attackers at once, the rest circle to your flanks);
// bosses roar into a second and a third phase with new moves and shorter tells.
import { SITES, LAND, regionAt, isSafe, isPvp, insideWall, blockedAt, waterAt, roadAt, levelAt, dist as fromCentre } from './geo.js';
import * as CM from './combat-math.js';
import { between as rnd } from '../../js/helpers.js';

const safeHere = isSafe, pvpHere = isPvp, levelHere = levelAt; // (startFoes may stand on another land's ground: its `world`)

/* ---------- the catalogue as engine monsters ---------- */
const MODEL = { // the sea's creatures and the Shadow Self borrow a Glitch's body (with their own tint)
  'sea:crab': { kind: 'gripcrab', tint: '#0a3a6a' }, 'sea:squid': { kind: 'drizzlet', tint: '#3a0a6a' },
  'sea:lobster': { kind: 'gripcrab', tint: '#6a140a' }, 'sea:octopus': { kind: 'bluboo', tint: '#4a0a4a' },
};
const FLYERS = new Set(['sparkfly', 'drizzlet']);
const TINT = { fire: '#4a1400', frost: '#002a4a', storm: '#2a2a00', void: '#22003a' };
export const ELEMENT_COLOR = { fire: '#ff6a2a', frost: '#9ae8ff', storm: '#fff27a', void: '#b06aff', light: '#fff4c0', none: '#ff9a5a' };

export function catalogueMonsters(cat) {
  const out = {};
  for (const c of cat.monsters) {
    const look = MODEL[c.model] || { kind: c.model }, boss = !!c.boss, fly = FLYERS.has(look.kind) && !boss;
    const size = boss ? 1.35 + c.tier * 0.04 : 0, h = boss ? 2.4 + c.tier * 0.09 : 0.68 + c.tier * 0.06;
    const big = boss || c.tier >= 7;
    out[c.key] = {
      name: c.name, hp: c.hp, speed: c.speed, dmg: c.dmg, def: c.def, xp: c.xp, aggro: c.aggro, coins: null, drop: null,
      land: true, key: c.key, ai: c.ai, element: c.element, weak: c.weak, tier: c.tier, level: c.level, tellMs: c.tellMs,
      region: c.region, boss, respawn: c.respawnSecs * 1000, fly, big, giant: boss, size: boss ? size : undefined,
      tag: boss ? h + 0.7 : fly ? 1.8 : h + 0.45, mass: CM.massOf({ big, giant: boss, fly, tier: c.tier, size }),
      glitch: { kind: look.kind === 'self' ? 'bluboo' : look.kind, h, tint: look.tint || TINT[c.element] },
      human: c.model === 'self', mirror: c.model === 'self', catDrop: c.drop,
    };
  }
  return out;
}

/** A boss's lair: the farthest camp from the Citadel in its region (geo's SITES.camps). */
export function lairOf(region) {
  const camps = SITES.camps.filter((c) => c.region === region);
  return camps.sort((a, b) => fromCentre(b.x, b.y) - fromCentre(a.x, a.y))[0] || null;
}
/** Somewhere a monster may appear: outside the walls by a margin, dry, standing ground, off the roads. */
export function spawnSpotOk(x, y) {
  if (isSafe(x, y) || insideWall(x, y) > -8 || waterAt(x, y) || blockedAt(x, y)) return false;
  for (const [ox, oy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) if (roadAt(x + ox, y + oy)) return false;
  return x > 2 && y > 2 && x < LAND.size[0] - 3 && y < LAND.size[1] - 3;
}
/** No monster sets foot in the Citadel: its walls, its gates and a tile and a half outside them. */
export const forbidden = (x, z) => insideWall(x, z) > -1.4;
const forbiddenHere = forbidden;

/* ---------- the live part ---------- */
const SECOND = { slam: 'lunge', lunge: 'slam', lure: 'blink', charge: 'slam', summon: 'slam', mirror: 'blink', melee: 'slam', blink: 'slam', spit: 'blink', mimic: 'lunge' };
const UNBLOCKABLE = new Set(['slam']);
const wrap = CM.wrap;
const WANTED = 0.35; // how often the next foe to turn up is the kind your quest is after, where it lives

export function startFoes(ctx, cat, world = null) {
  const { THREE, scene, P, monsters } = ctx, C = ctx.combat, PHONE = !!ctx.PHONE;
  // the ground the foes stand on: the Sendlands' (geo.js), or another land's (world)
  const forbidden = world?.forbidden ?? forbiddenHere, isSafe = world?.safe ?? safeHere, isPvp = world?.pvp ?? pvpHere, levelAt = world?.levelAt ?? levelHere;
  const KEY = Object.fromEntries(cat.monsters.map((c) => [c.key, c]));
  const REG = {}, BOSS = {};
  for (const c of cat.monsters) { if (c.boss) BOSS[c.region] = c; else (REG[c.region] ||= []).push(c); }
  for (const r in REG) REG[r].sort((a, b) => a.level - b.level);
  const LAIRS = Object.fromEntries(Object.keys(BOSS).map((r) => [r, lairOf(r)]));
  const pending = []; // respawn clock: when each killed monster's place in the population opens again
  const bossBack = new Map(); // region → when its boss may stand in its lair again
  const shots = [];
  const stats = { spawned: 0, despawned: 0, refusedInside: 0 };
  let tick = 0, engaged = [], tokens = 0, paused = false, wanted = null;

  // styles for the foes' tags: a hostile name glows red once it has seen you; a lure's stays friendly green
  if (!document.getElementById('citadelFoeCss')) {
    const st = document.createElement('style');
    st.id = 'citadelFoeCss';
    st.textContent = `.tag.foe.hunting{color:#ff8a8a;border-color:rgba(255,74,74,.7)}.tag.foe.friendly{color:#b8ffb0;border-color:rgba(120,255,140,.6)}
.tag.foe.friendly .thp,.tag.foe.friendly .tpo{display:none}.tag .tpo{height:3px;margin-top:2px;border-radius:2px;background:#1a0a2a;overflow:hidden}
.tag .tpo i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ffd23a,#ff7a1a)}.tag.foe.broken .tpo i{background:#fff}`;
    document.head.appendChild(st);
  }

  /* ---- telegraphs: one set of shapes per foe, made on its first tell ---- */
  const RING_GEO = new THREE.RingGeometry(0.9, 1, 48), DISC_GEO = new THREE.CircleGeometry(1, 40), LANE_GEO = new THREE.PlaneGeometry(1, 1);
  const ORB_GEO = new THREE.SphereGeometry(1, 12, 8);
  const flat = (geo, color) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3; scene.add(m); return m;
  };
  function fx(mo) {
    if (!mo.fx) mo.fx = { ring: flat(RING_GEO, '#ff4a4a'), disc: flat(DISC_GEO, '#ff4a4a'), lane: flat(LANE_GEO, '#ff3a3a') };
    return mo.fx;
  }
  function hideFx(mo) { if (mo.fx) for (const k in mo.fx) mo.fx[k].visible = false; mo.glow = null; }
  function cleanup(mo) {
    if (mo.fx) for (const k in mo.fx) { scene.remove(mo.fx[k]); mo.fx[k].material.dispose(); }
    mo.fx = null;
  }

  /* ---- spawning ---- */
  const groundY = (x, z) => ctx.groundAt(x, z, 0);
  function spawn(key, x, y, o = {}) {
    const c = KEY[key];
    if (!c) return null;
    if (forbidden(x, y) || isSafe(x, y)) { stats.refusedInside++; return null; }
    ctx.spawnMonster({ type: key, spot: [Math.floor(x), Math.floor(y)] });
    const m = monsters[monsters.length - 1];
    const here = Math.max(c.level, levelAt(x, y)), s = CM.scaleFoe(c, here);
    Object.assign(m, {
      hp: s.hp, mhp: s.hp, dmg: s.dmg, def: s.def, lv: Math.round(c.level * s.k), home: { x: m.x, z: m.z }, y: 0, vy: 0,
      posture: 0, postAt: 0, dmgLog: { melee: 0, magic: 0, blocked: 0 }, adds: 0, add: !!o.add, summoner: o.summoner || null,
      ai: { s: c.ai === 'mimic' ? 'sleep' : 'idle', cd: rnd(0.6, 1.6), until: 0, combo: 0, phase: 0, wander: 0, hi: C.historySeq(), queue: [] },
      asleep: c.ai === 'mimic', friendly: c.ai === 'lure',
    });
    if (c.model === 'self') mirrorSelf(m);
    m.el.firstChild.nodeValue = `${c.name} · ${m.lv}`;
    m.el.classList.add('foe');
    if (m.friendly) m.el.classList.add('friendly');
    const po = document.createElement('div');
    po.className = 'tpo'; po.innerHTML = '<i></i>';
    m.el.appendChild(po);
    m.pbar = po.firstChild;
    if (m.asleep) m.face = Math.random() * Math.PI * 2;
    stats.spawned++;
    return m;
  }
  // the Shadow Self: your own shape and weapon, gone dark, and your numbers
  function mirrorSelf(m) {
    m.view.g.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      o.material = [o.material].flat().map((mt) => { const k = mt.clone(); if (k.color) k.color.multiplyScalar(0.28); if (k.emissive) k.emissive.set('#2a0848'); return k; });
      if (o.material.length === 1) o.material = o.material[0];
    });
    const st = ctx.stats();
    m.dmg = Math.max(m.dmg, Math.round(st.atk * 1.2)); m.def = Math.max(m.def, st.def);
  }
  function pickType(region, here) {
    const list = REG[region];
    if (!list || !list.length) return null;
    const sought = wanted && list.find((c) => c.key === wanted);
    if (sought && Math.random() < WANTED) return sought; // (the kind your quest is after turns up where it lives)
    const fit = list.filter((c) => c.level <= here + 4);
    const pool = fit.length ? fit : [list[0]];
    const w = pool.map((c) => 1 / (1 + Math.abs(c.level - here) / 6));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) if ((r -= w[i]) <= 0) return pool[i];
    return pool[pool.length - 1];
  }
  const landFoes = () => monsters.filter((m) => m.cfg.land && !m.dead);
  const CAMP_R = PHONE ? 90 : 120, CAMP_GUARDS = PHONE ? 2 : 3; // (how near a camp you must be for its guards to stand, and how many)
  function manage(now) {
    if (world?.manage) return world.manage(now, { spawn, live: landFoes, drop: (m) => { cleanup(m); C.drop(m); stats.despawned++; } });
    const near = PHONE ? 34 : 40, far = near + 6;
    for (const m of landFoes()) {
      const d = Math.hypot(m.x - P.x, m.z - P.z);
      if (m.camp ? d > CAMP_R + 30 : d > far && !(m.cfg.boss && m.ai.s !== 'idle' && m.ai.s !== 'home')) { cleanup(m); C.drop(m); stats.despawned++; }
    }
    for (let i = pending.length - 1; i >= 0; i--) if (pending[i] <= now) pending.splice(i, 1);
    const live = landFoes().filter((m) => !m.add && !m.cfg.boss && !m.camp);
    const region = regionAt(P.x, P.z), noise = Math.max(0, Math.min(100, +C.noise(region) || 0));
    const want = Math.round((PHONE ? 6 : 9) + (noise / 100) * (PHONE ? 4 : 7));
    let room = want - live.length - pending.length;
    for (let tries = 0; room > 0 && tries < 12; tries++) { // a couple a tick, out of sight
      const a = Math.random() * Math.PI * 2, r = rnd(PHONE ? 14 : 16, near - 2);
      const x = Math.round(P.x + Math.sin(a) * r), y = Math.round(P.z + Math.cos(a) * r);
      if (!spawnSpotOk(x, y) || !ctx.free(x + 0.5, y + 0.75)) continue;
      const c = pickType(regionAt(x, y), levelAt(x, y));
      if (c && spawn(c.key, x, y)) { room--; if (tries > 3) break; }
    }
    // the camps hold their own: come within CAMP_R of one and a few of its country's foes stand guard round its fire (so
    // the land out there is peopled wherever you go, not only round you)
    for (const c of SITES.camps) {
      if (Math.abs(c.x - P.x) > CAMP_R || Math.abs(c.y - P.z) > CAMP_R || Math.hypot(c.x - P.x, c.y - P.z) > CAMP_R) continue;
      let guards = 0;
      for (const m of monsters) if (m.camp === c.id && !m.dead) guards++;
      for (let tries = 0; guards < CAMP_GUARDS && tries < 6; tries++) {
        const a = Math.random() * Math.PI * 2, r = rnd(6, 16), x = Math.round(c.x + Math.sin(a) * r), y = Math.round(c.y + Math.cos(a) * r);
        if (!spawnSpotOk(x, y) || !ctx.free(x + 0.5, y + 0.75)) continue;
        const t = pickType(c.region, levelAt(x, y)), m = t && spawn(t.key, x, y);
        if (m) { m.camp = c.id; m.home = { x: c.x, z: c.y }; guards++; }
      }
    }
    // bosses stand in their lairs while you are near; a region whose Noise reached 100 lets its boss walk the land
    for (const [r, c] of Object.entries(BOSS)) {
      const lair = LAIRS[r];
      if (!lair || monsters.some((m) => m.type === c.key && !m.dead) || (bossBack.get(r) || 0) > now || C.bossDown(r)) continue;
      if (Math.hypot(lair.x - P.x, lair.y - P.z) < CAMP_R * 0.7) spawn(c.key, lair.x, lair.y);
      else if (+C.noise(r) >= 100 && region === r) {
        const a = Math.random() * Math.PI * 2, x = Math.round(P.x + Math.sin(a) * 24), y = Math.round(P.z + Math.cos(a) * 24);
        if (spawnSpotOk(x, y) && regionAt(x, y) === r) { const m = spawn(c.key, x, y); if (m) { m.worldBoss = true; ctx.chatLine('', `${c.name} walks the land: the Noise has reached its peak.`, true); } }
      }
    }
  }

  /* ---- what each foe wants ---- */
  const playerSafe = world?.playerSafe ?? (() => insideWall(P.x, P.z) > -1.5); // in (or at) the walls: nothing follows you there
  const reach = (mo) => (mo.cfg.giant ? mo.cfg.size * 0.95 : mo.cfg.big ? 1.25 : 0.95);
  function canSee(mo, dist) {
    if (ctx.fainted() || C.smoked() || playerSafe() || P.y - groundY(P.x, P.z) > 7) return false; // (high over the ground: out of sight)
    const a = mo.ai, k = a.s === 'chase' || a.s === 'recover' ? 2 : mo.friendly ? 1.6 : 1;
    return dist < mo.cfg.aggro * k;
  }
  function moves(mo) {
    const set = [mo.cfg.ai === 'mimic' ? 'melee' : mo.cfg.ai];
    if (mo.cfg.boss && mo.ai.phase >= 1) set.push(SECOND[mo.cfg.ai] || 'slam');
    return set;
  }
  const phaseMul = (mo) => (mo.cfg.boss ? [1, 1.15, 1.35][mo.ai.phase] : 1);
  function startTell(mo, kind, now, ms) {
    const a = mo.ai, sk = CM.foeSkill(mo.cfg.tier);
    a.s = 'tell'; a.kind = kind; a.t0 = now;
    a.ms = ms ?? CM.tellFor(mo.cfg.tellMs, { phase: a.phase });
    a.until = now + a.ms;
    a.feint = !a.fromFeint && kind !== 'summon' && Math.random() < sk.feint;
    a.fromFeint = false;
    a.hitDone = false;
    a.lockFace = null;
    tokens++;
    const hard = UNBLOCKABLE.has(kind);
    if (kind !== 'blink' || !mo.friendly) ctx.floatText(mo.x, (mo.cfg.tag || 1.3) + 0.35 + (mo.y || 0), mo.z, hard ? '!!' : '!', hard ? '#ff3a1a' : '#ffb03a', 'heavy');
    ctx.sfx('tell');
  }
  function endTell(mo) { const a = mo.ai; a.s = 'recover'; a.until = performance.now() + rnd(380, 700) / phaseMul(mo); a.cd = (mo.cfg.boss ? rnd(0.4, 0.9) : rnd(0.8, 1.6)) / phaseMul(mo); hideFx(mo); }
  function choose(mo, dist, now) {
    const a = mo.ai, r = reach(mo);
    if (a.cd > 0 || tokens >= 2) return false; // two foes winding up at once is plenty to read
    for (const mv of moves(mo).sort(() => Math.random() - 0.5)) {
      if (mv === 'summon' && mo.adds < (a.phase >= 2 ? 4 : 2) && dist > 2.5) { startTell(mo, 'summon', now); return true; }
      if (mv === 'slam' && dist < (mo.cfg.giant ? mo.cfg.size * 1.6 : 1.9) * 0.85) { startTell(mo, 'slam', now); return true; }
      if (mv === 'lunge' && dist > 2.2 && dist < 7) { startTell(mo, 'lunge', now); return true; }
      if (mv === 'charge' && dist > 3.5 && dist < 10) { startTell(mo, 'charge', now); return true; }
      if (mv === 'spit' && dist > 2.8 && dist < 11) { startTell(mo, 'spit', now); return true; }
      if (mv === 'blink' && dist > 2.4 && dist < 9) { startTell(mo, 'blink', now); return true; }
    }
    if (dist < r + 0.25) { startTell(mo, 'swipe', now); return true; }
    return false;
  }
  // where a foe in a pack goes: an arc round you, centred on where the pack is, so they come at your sides
  function slotFor(mo, dist) {
    const i = engaged.indexOf(mo), n = engaged.length;
    if (i < 0 || n < 2 || !CM.foeSkill(mo.cfg.tier).flank) return null;
    let cx = 0, cz = 0;
    for (const e of engaged) { cx += e.x; cz += e.z; }
    const base = Math.atan2(cx / n - P.x, cz / n - P.z), ang = base + (i - (n - 1) / 2) * 1.15, ring = Math.max(1.4, reach(mo) + 0.6);
    return { x: P.x + Math.sin(ang) * ring, z: P.z + Math.cos(ang) * ring };
  }
  const seek = (mo, tx, tz, sp) => { const dx = tx - mo.x, dz = tz - mo.z, d = Math.hypot(dx, dz); return d < 0.15 ? [0, 0] : [dx / d * sp, dz / d * sp]; };
  const turnTo = (mo, ang, k, dt) => { mo.face += wrap(ang - mo.face) * Math.min(1, dt * k); };

  // bodies don't overlap: a foe never walks into your space (it pushes off if a dash left it there)
  function think(mo, dt, now, dx, dz, dist) {
    const v = decide(mo, dt, now, dx, dz, dist), min = mo.cfg.giant ? mo.cfg.size * 0.7 : mo.cfg.big ? 0.75 : 0.55;
    if (dist >= min || !v || mo.asleep) return v;
    const ux = dx / dist, uz = dz / dist, inward = v[0] * ux + v[1] * uz;
    if (inward > -1.5) { v[0] -= ux * (inward + 1.5); v[1] -= uz * (inward + 1.5); }
    return v;
  }
  function decide(mo, dt, now, dx, dz, dist) {
    const a = mo.ai;
    if (!a) return [0, 0];
    bars(mo);
    a.cd -= dt;
    if (mo.cfg.boss) phaseCheck(mo, now);
    if (mo.cfg.mirror) mirrorRead(mo, now);
    const sp = mo.cfg.speed * phaseMul(mo), ang = Math.atan2(dx, dz), see = canSee(mo, dist);
    mo.el.classList.toggle('hunting', see && !mo.friendly && a.s !== 'sleep');
    switch (a.s) {
      case 'sleep': // a chest, a crate, a vault: until you come within two tiles
        mo.glow = null;
        if (dist < 2 && see) {
          mo.asleep = false; mo.vy = 4.5; a.s = 'idle'; a.cd = 0;
          ctx.floatText(mo.x, 1.9, mo.z, 'A mimic!', '#d48aff', 'heavy');
          ctx.burst(mo.x, 0.6, mo.z, '#d48aff', 14);
          startTell(mo, 'swipe', now, Math.max(260, mo.cfg.tellMs * 0.4));
        }
        return [0, 0];
      case 'roar': {
        mo.glow = '#ffffff';
        if (!a.roared && now > a.until - 500) {
          a.roared = true; C.shake(0.3); ctx.sfx('slam');
          for (let i = 0; i < 12; i++) { const k = (i / 12) * Math.PI * 2; ctx.burst(mo.x + Math.sin(k) * 2.5, 0.4, mo.z + Math.cos(k) * 2.5, '#ffd23a', 3); }
          if (dist < 5) C.shovePlayer(dx / dist, dz / dist, 14);
        }
        if (now >= a.until) { a.s = 'chase'; mo.glow = null; }
        turnTo(mo, ang, 6, dt);
        return [0, 0];
      }
      case 'tell': return tell(mo, dt, now, dx, dz, dist, ang);
      case 'dash': return dash(mo, dt, now, dx, dz, dist);
      case 'dazed':
        if (now >= a.until) { a.s = 'recover'; a.until = now + 200; }
        return [0, 0];
      case 'recover':
        if (now >= a.until) a.s = see ? 'chase' : 'idle';
        turnTo(mo, ang, 3, dt);
        return [0, 0];
      case 'home': {
        const h = Math.hypot(mo.home.x - mo.x, mo.home.z - mo.z);
        if (h < 1) a.s = 'idle';
        if (see && dist < mo.cfg.aggro * 0.6 && !playerSafe()) a.s = 'chase';
        if (mo.hp < mo.mhp) mo.hp = Math.min(mo.mhp, mo.hp + mo.mhp * 0.08 * dt); // a foe that gives up heals
        return seek(mo, mo.home.x, mo.home.z, sp * 0.9);
      }
    }
    // idle and chase
    const leash = Math.hypot(mo.home.x - mo.x, mo.home.z - mo.z);
    if ((leash > (mo.worldBoss ? 60 : mo.cfg.boss ? 22 : 30) || (playerSafe() && a.s === 'chase'))) { a.s = 'home'; hideFx(mo); return [0, 0]; }
    if (!see) { a.s = 'idle'; return wander(mo, dt, sp); }
    if (mo.friendly) return lure(mo, dt, now, dist, sp, ang);
    a.s = 'chase';
    if (mo.cfg.mirror) return mirrorMove(mo, dt, now, dx, dz, dist, sp, ang);
    if (choose(mo, dist, now)) return [0, 0];
    // keep the distance this archetype likes: casters back off, the rest close in (to a flank, in a pack)
    const kind = mo.cfg.ai;
    if (kind === 'spit' && dist < 3.2) return [-dx / dist * sp, -dz / dist * sp];
    if (kind === 'charge' && a.cd > 0 && dist < 9) return dist < 4.5 ? sep(mo, [-dx / dist * sp * 0.8, -dz / dist * sp * 0.8]) : strafe(mo, dx, dz, dist, sp * 0.5, now); // backs off to run at you
    if ((kind === 'spit' && dist < 7) || (kind === 'summon' && dist < 4 && mo.adds > 0)) return strafe(mo, dx, dz, dist, sp * 0.6, now);
    const slot = slotFor(mo, dist);
    if (slot && dist > reach(mo) + 0.3 && Math.hypot(slot.x - mo.x, slot.z - mo.z) > 0.4) return sep(mo, seek(mo, slot.x, slot.z, sp));
    if (dist < reach(mo) * 0.8) return [0, 0];
    return sep(mo, [dx / dist * sp, dz / dist * sp]);
  }
  function strafe(mo, dx, dz, dist, sp, now) { const s = Math.sin(now / 1400 + mo.seed) > 0 ? 1 : -1; return [(-dz / dist) * sp * s, (dx / dist) * sp * s]; }
  function sep(mo, v) { // foes don't stack on one tile
    for (const o of engaged) {
      if (o === mo) continue;
      const ox = mo.x - o.x, oz = mo.z - o.z, d = Math.hypot(ox, oz);
      if (d < 0.9 && d > 0.01) { v[0] += (ox / d) * (0.9 - d) * 4; v[1] += (oz / d) * (0.9 - d) * 4; }
    }
    return v;
  }
  function wander(mo, dt, sp) {
    const a = mo.ai;
    if (mo.asleep) return [0, 0];
    a.wander -= dt;
    if (a.wander <= 0 || !a.wt) {
      a.wander = rnd(1.2, 3.2);
      const k = Math.random() * Math.PI * 2, r = Math.random() < 0.35 ? 0 : rnd(1, 4);
      a.wt = { x: mo.home.x + Math.sin(k) * r, z: mo.home.z + Math.cos(k) * r };
    }
    return seek(mo, a.wt.x, a.wt.z, sp * 0.4);
  }
  // a lure drifts up looking friendly, then bites from close in; after that it is plainly a foe
  function lure(mo, dt, now, dist, sp, ang) {
    turnTo(mo, ang, 4, dt);
    if (dist < 1.6 && mo.ai.cd <= 0) { startTell(mo, 'swipe', now, Math.max(240, mo.cfg.tellMs * 0.5)); return [0, 0]; }
    const bob = Math.sin(now / 300 + mo.seed) * 0.3;
    return [Math.sin(ang + bob) * sp * 0.55, Math.cos(ang + bob) * sp * 0.55];
  }
  function unmask(mo) {
    if (!mo.friendly) return;
    mo.friendly = false;
    mo.el.classList.remove('friendly');
    ctx.floatText(mo.x, (mo.cfg.tag || 1.3) + 0.6, mo.z, 'A trap!', '#ff6a8a', 'heavy');
  }

  function tell(mo, dt, now, dx, dz, dist, ang) {
    const a = mo.ai, f = Math.min(1, (now - a.t0) / a.ms), F = fx(mo);
    const lunging = a.kind === 'lunge' || a.kind === 'charge';
    // turn to face you, quickly at first; a lunge's line is fixed for the last third, so it can be sidestepped
    if (!(lunging && f > 0.66)) turnTo(mo, ang, lunging ? 5 : 8, dt); else if (a.lockFace == null) a.lockFace = mo.face;
    const hot = f > 0.7;
    mo.glow = UNBLOCKABLE.has(a.kind) ? '#ff2a1a' : a.kind === 'spit' ? ELEMENT_COLOR[mo.cfg.element] : '#ff8a2a';
    mo.glowK = 0.35 + 0.65 * Math.abs(Math.sin((now / (hot ? 45 : 110)) + mo.seed));
    if (mo.friendly) mo.glowK *= f > 0.6 ? 1 : 0; // a lure only shows it at the last moment
    if (a.kind === 'slam') {
      const R = slamR(mo);
      F.ring.visible = F.disc.visible = true;
      F.ring.position.set(mo.x, groundY(mo.x, mo.z) + 0.05, mo.z); F.disc.position.set(mo.x, groundY(mo.x, mo.z) + 0.045, mo.z);
      F.ring.scale.setScalar(R); F.disc.scale.setScalar(R * f);
      F.ring.material.opacity = 0.55 + 0.45 * Math.abs(Math.sin(now / (hot ? 45 : 110))); F.disc.material.opacity = 0.2 + f * 0.3;
      F.disc.material.color.setHSL(0.09 * (1 - f), 1, 0.5);
      if (mo.view.arms) mo.view.arms.forEach((arm) => { arm.rotation.x = -2.4 * f; });
    } else if (lunging) {
      const len = a.kind === 'charge' ? 12 : 11 * 0.42 + 1.4, face = a.lockFace ?? mo.face;
      F.lane.visible = true;
      F.lane.position.set(mo.x + Math.sin(face) * len * f / 2, groundY(mo.x, mo.z) + 0.05, mo.z + Math.cos(face) * len * f / 2); // grows out from the foe
      F.lane.rotation.z = face;
      F.lane.scale.set(mo.cfg.giant ? 2.2 : 1.3, len * f, 1);
      F.lane.material.opacity = 0.18 + 0.32 * Math.abs(Math.sin(now / (hot ? 45 : 100)));
      if (a.kind === 'charge' && Math.random() < dt * 14) ctx.burst(mo.x - Math.sin(mo.face) * 0.4, 0.15, mo.z - Math.cos(mo.face) * 0.4, '#c8b898', 2); // pawing the ground
    } else if (a.kind === 'blink' && f > 0.4) {
      mo.view.g.visible = Math.floor(now / 50) % 2 === 0; // flickering out
    }
    // the mirror reads your roll: it holds its blow until you come out of it, then strikes where you land
    if (mo.cfg.mirror && a.kind === 'swipe') { const r = C.roll(); if (r.active && r.at > a.t0) { a.until = Math.max(a.until, r.until + 90); a.ms = a.until - a.t0; } }
    // a feint: it winds up, stops, and the real blow comes quicker
    if (a.feint && f > 0.6) {
      a.feint = false; a.fromFeint = true; tokens = Math.max(0, tokens - 1);
      hideFx(mo); startTell(mo, a.kind, now, CM.tellFor(mo.cfg.tellMs, { phase: a.phase, feint: true }));
      return [0, 0];
    }
    if (now < a.until) return [0, 0];
    tokens = Math.max(0, tokens - 1);
    mo.view.g.visible = true;
    hideFx(mo);
    return act(mo, now, dx, dz, dist);
  }
  const slamR = (mo) => (mo.cfg.giant ? mo.cfg.size * 1.6 : 1.9);
  function act(mo, now, dx, dz, dist) {
    const a = mo.ai, c = mo.cfg, el = c.element;
    switch (a.kind) {
      case 'swipe': {
        const off = Math.abs(wrap(Math.atan2(dx, dz) - mo.face));
        mo.atk = 0; // a person's arm swings (the Shadow Self)
        ctx.sfx('swing', 0.6);
        ctx.burst(mo.x + Math.sin(mo.face) * reach(mo) * 0.8, 0.8 + (mo.y || 0), mo.z + Math.cos(mo.face) * reach(mo) * 0.8, ELEMENT_COLOR[el], 5);
        if (dist < reach(mo) + 0.45 && off < 1.15 && Math.abs(P.y - (mo.y || 0) - (c.fly ? 0.9 : 0)) < 1.4) C.strike(mo, { dmg: mo.dmg, element: el, kb: 7 + c.mass * 1.5, kind: 'melee' });
        unmask(mo);
        if (a.combo < CM.foeSkill(c.tier).combo - 1 + (a.phase >= 2 ? 1 : 0)) { a.combo++; startTell(mo, 'swipe', now, Math.max(200, a.ms * 0.5)); return [Math.sin(mo.face) * 3, Math.cos(mo.face) * 3]; }
        a.combo = 0; endTell(mo);
        return [Math.sin(mo.face) * 2.5, Math.cos(mo.face) * 2.5]; // the swing steps into it
      }
      case 'slam': {
        const R = slamR(mo);
        C.shake(mo.cfg.giant ? 0.38 : 0.18); ctx.sfx('slam');
        for (let i = 0; i < 10; i++) { const k = (i / 10) * Math.PI * 2; ctx.burst(mo.x + Math.cos(k) * R * 0.8, 0.3, mo.z + Math.sin(k) * R * 0.8, i % 2 ? ELEMENT_COLOR[el] : '#8a80a0', 3); }
        if (mo.view.arms) mo.view.arms.forEach((arm) => { arm.rotation.x = 0; });
        if (dist < R && P.y < 0.5) C.strike(mo, { dmg: Math.round(mo.dmg * 1.5), element: el, kb: 12 + c.mass, kind: 'slam', unblockable: true });
        endTell(mo); return [0, 0];
      }
      case 'lunge': case 'charge': {
        const ch = a.kind === 'charge', face = a.lockFace ?? mo.face;
        a.s = 'dash'; a.dashLeft = ch ? 1.3 : 0.42; a.dsp = (ch ? 12 : 11) + c.tier * 0.3; a.dface = face; a.hitDone = false; a.startDist = dist;
        ctx.sfx('dash');
        return [Math.sin(face) * a.dsp, Math.cos(face) * a.dsp];
      }
      case 'spit': {
        const n = c.tier >= 7 || a.phase >= 2 ? 3 : 1;
        for (let k = 0; k < n; k++) shoot(mo, (k - (n - 1) / 2) * 0.32);
        endTell(mo); return [0, 0];
      }
      case 'blink': { // gone, and behind you
        ctx.burst(mo.x, 0.9, mo.z, '#b06aff', 12);
        const back = P.heading + Math.PI;
        for (const side of [0, 0.7, -0.7, 1.4, -1.4]) {
          const x = P.x + Math.sin(back + side) * 1.5, z = P.z + Math.cos(back + side) * 1.5;
          if (C.monsterFree(mo, x, z)) { mo.x = x; mo.z = z; break; }
        }
        mo.face = Math.atan2(P.x - mo.x, P.z - mo.z);
        mo.view.g.visible = true;
        ctx.burst(mo.x, 0.9, mo.z, '#b06aff', 12);
        startTell(mo, 'swipe', now, Math.max(220, c.tellMs * 0.42));
        return [0, 0];
      }
      case 'summon': {
        const kind = (REG[c.region] || [])[0];
        ctx.floatText(mo.x, (c.tag || 2) + 0.6, mo.z, 'Rise!', '#d48aff', 'heavy');
        for (let k = 0; k < 2 && kind; k++) {
          const t = Math.random() * Math.PI * 2, x = mo.x + Math.sin(t) * 2.2, z = mo.z + Math.cos(t) * 2.2;
          if (forbidden(x, z) || !ctx.free(x, z)) continue;
          const add = spawn(kind.key, x, z, { add: true, summoner: mo });
          if (add) { mo.adds++; add.ai.s = 'chase'; ctx.burst(add.x, 0.4, add.z, '#d48aff', 10); }
        }
        endTell(mo); return [0, 0];
      }
    }
    endTell(mo); return [0, 0];
  }
  function dash(mo, dt, now, dx, dz, dist) {
    const a = mo.ai, c = mo.cfg;
    a.dashLeft -= dt;
    const vx = Math.sin(a.dface) * a.dsp, vz = Math.cos(a.dface) * a.dsp;
    if (!a.hitDone && dist < reach(mo) + 0.4 && P.y < 1) {
      a.hitDone = true;
      C.strike(mo, { dmg: Math.round(mo.dmg * (a.kind === 'charge' ? 1.3 : 1.1)), element: c.element, kb: a.kind === 'charge' ? 18 : 12, kind: a.kind });
      if (a.kind === 'lunge') a.dashLeft = Math.min(a.dashLeft, 0.04); // a lunge stops where it bites; a charge runs on through
    }
    // a charge that meets a wall stops dead, and its runner is dazed: your opening
    if (a.kind === 'charge' && !C.monsterFree(mo, mo.x + vx * dt * 2, mo.z + vz * dt * 2)) {
      a.s = 'dazed'; a.until = now + 1500;
      C.splat(mo, a.dsp, Math.max(1, Math.round(mo.mhp * 0.04)));
      ctx.floatText(mo.x, (c.tag || 1.3) + 0.4, mo.z, 'Dazed', '#ffe14a', 'heavy');
      return [0, 0];
    }
    const passed = a.kind === 'charge' && dist > 3 && Math.cos(Math.atan2(dx, dz) - a.dface) < 0;
    if (a.dashLeft <= 0 || passed) { endTell(mo); return [0, 0]; }
    return [vx, vz];
  }

  /* ---- bosses ---- */
  function phaseCheck(mo, now) {
    const a = mo.ai, ph = CM.bossPhase(mo.hp / mo.mhp);
    if (ph <= a.phase) return;
    a.phase = ph; a.s = 'roar'; a.until = now + 1100; a.roared = false;
    hideFx(mo);
    mo.stagger = 0; mo.posture = 0;
    const msg = ph === 1 ? `${mo.cfg.name} stirs: it fights harder now.` : `${mo.cfg.name} is enraged!`;
    ctx.toast(msg);
    ctx.chatLine('', msg, true);
    if (ph >= 2) mo.el.classList.add('hunting');
  }

  /* ---- the Shadow Self ---- */
  // it watches what you do (C.history) and does the same a heartbeat later; it circles at a sword's length
  function mirrorRead(mo, now) {
    const a = mo.ai;
    for (const e of C.history) if (e.seq > a.hi) { a.hi = e.seq; a.queue.push({ at: now + 520, kind: e.kind }); }
    while (a.queue.length && a.queue[0].at <= now) {
      const q = a.queue.shift();
      if (a.s === 'tell' || a.s === 'dash' || a.s === 'roar') continue;
      const dist = Math.hypot(P.x - mo.x, P.z - mo.z);
      if (q.kind === 'swing' && dist < 5) startTell(mo, dist > 1.5 ? 'lunge' : 'swipe', now, 300); // your swing, back at you
      else if (q.kind === 'dodge') { const s = Math.random() < 0.5 ? 1 : -1, f = Math.atan2(P.x - mo.x, P.z - mo.z) + s * Math.PI / 2; a.s = 'dash'; a.kind = 'roll'; a.dashLeft = 0.3; a.dsp = 10; a.dface = f; a.hitDone = true; }
      else if (q.kind === 'guard') mo.guardUntil = now + 450;
      else if (q.kind === 'jump') mo.vy = Math.max(mo.vy || 0, 6.5);
    }
  }
  function mirrorMove(mo, dt, now, dx, dz, dist, sp, ang) {
    turnTo(mo, ang, 8, dt);
    if (choose(mo, dist, now)) return [0, 0];
    if (mo.ai.cd <= 0 || dist > 2.6) return [dx / dist * sp * 1.4, dz / dist * sp * 1.4]; // its own cut: it closes in
    if (dist < 1.4) return [-dx / dist * sp, -dz / dist * sp];
    return strafe(mo, dx, dz, dist, sp, now);
  }

  /* ---- spit: real shots (an arc under gravity, a flight time, and a lead that grows with tier) ---- */
  const SHOT_MATS = {};
  const shotMat = (el) => (SHOT_MATS[el] ||= [new THREE.MeshBasicMaterial({ color: '#fff4c0' }),
    new THREE.MeshBasicMaterial({ color: ELEMENT_COLOR[el], transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })]);
  const SHOT_SPEED = 10, SHOT_G = 9;
  function shoot(mo, spread = 0) {
    const el = mo.cfg.element || 'none', [core, halo] = shotMat(el);
    const g = new THREE.Group(), a = new THREE.Mesh(ORB_GEO, core), b = new THREE.Mesh(ORB_GEO, halo);
    a.scale.setScalar(0.1); b.scale.setScalar(0.24); g.add(a, b);
    const from = { x: mo.x + Math.sin(mo.face) * 0.5, y: groundY(mo.x, mo.z) + (mo.cfg.fly ? 1.3 : 0.75) + (mo.y || 0), z: mo.z + Math.cos(mo.face) * 0.5 };
    const vel = C.playerVel(), sp = SHOT_SPEED + mo.cfg.tier * 0.4;
    const aim = CM.lead(from, { x: P.x, y: P.y + 0.8, z: P.z }, vel, sp, CM.leadSkill(mo.cfg.tier));
    if (spread) { const d = Math.hypot(aim.x - from.x, aim.z - from.z), k = Math.atan2(aim.x - from.x, aim.z - from.z) + spread; aim.x = from.x + Math.sin(k) * d; aim.z = from.z + Math.cos(k) * d; }
    const v = CM.ballistic(from, { x: aim.x, y: P.y + 0.8, z: aim.z }, aim.t, SHOT_G);
    g.position.set(from.x, from.y, from.z);
    scene.add(g);
    shots.push({ g, x: from.x, y: from.y, z: from.z, vx: v.vx, vy: v.vy, vz: v.vz, el, dmg: mo.dmg, from: mo, age: 0, trail: 0 });
    ctx.burst(from.x, from.y, from.z, ELEMENT_COLOR[el], 4);
  }
  function updateShots(dt) {
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.age += dt; s.vy -= SHOT_G * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.g.position.set(s.x, s.y, s.z);
      if ((s.trail += dt) > 0.05) { s.trail = 0; ctx.burst(s.x, s.y, s.z, ELEMENT_COLOR[s.el], 1); }
      let done = false;
      const onMe = Math.hypot(P.x - s.x, P.z - s.z) < 0.6 && s.y > P.y - 0.1 && s.y < P.y + 1.8;
      if (onMe && !ctx.fainted()) { C.strike(s.from, { dmg: s.dmg, element: s.el, kb: 6, kind: 'shot', projectile: true, x: s.x - s.vx * 0.05, z: s.z - s.vz * 0.05 }); done = true; }
      else if (s.y <= groundY(s.x, s.z) + 0.05) { // it bursts where it lands, a little splash
        if (Math.hypot(P.x - s.x, P.z - s.z) < 0.9 && P.y - groundY(P.x, P.z) < 0.6 && !ctx.fainted()) C.strike(s.from, { dmg: Math.round(s.dmg * 0.5), element: s.el, kb: 4, kind: 'splash', projectile: true, x: s.x, z: s.z });
        done = true;
      } else if ((s.y - groundY(s.x, s.z) < 1.6 && !ctx.free(s.x, s.z)) || forbidden(s.x, s.z) || s.age > 4) done = true; // walls stop it, the Citadel's too
      if (done) { ctx.burst(s.x, Math.max(groundY(s.x, s.z) + 0.2, s.y), s.z, ELEMENT_COLOR[s.el], 8); scene.remove(s.g); shots.splice(i, 1); }
    }
  }

  /* ---- bars, kills ---- */
  function bars(mo) {
    if (!mo.pbar || mo.el.hidden) return;
    const w = `${Math.round(Math.min(1, mo.posture / C.postureMax(mo)) * 100)}%`;
    if (mo.pbar.style.width !== w) mo.pbar.style.width = w;
    mo.el.classList.toggle('broken', mo.brokenUntil > performance.now());
  }
  function onKill(m) {
    if (!m.cfg.land) return;
    cleanup(m);
    const now = performance.now();
    if (m.summoner) m.summoner.adds = Math.max(0, m.summoner.adds - 1);
    if (m.cfg.boss) { bossBack.set(m.cfg.region, now + m.cfg.respawn); ctx.chatLine('', `${m.cfg.name} has fallen.`, true); }
    else if (!m.add) pending.push(now + m.cfg.respawn);
    if (m.ai?.s === 'tell') tokens = Math.max(0, tokens - 1); // (the kill's report is index.js onKill's, once)
  }

  function update(dt, now) {
    // who is fighting you: the pack the flanking slots are shared out over
    engaged = monsters.filter((m) => m.cfg.land && !m.dead && m.ai && (m.ai.s === 'chase' || m.ai.s === 'tell' || m.ai.s === 'recover') && Math.hypot(m.x - P.x, m.z - P.z) < 10)
      .sort((a, b) => a.seed - b.seed);
    tokens = engaged.filter((m) => m.ai.s === 'tell').length;
    updateShots(dt);
    if (!paused && (tick -= dt) <= 0) { tick = 0.5; manage(now); }
  }

  // a hit stopped it: whatever it was winding up is gone (a stagger, a parry, a broken posture)
  function interrupt(mo) {
    const a = mo.ai;
    if (!a || !mo.cfg.land) return;
    if (a.s === 'tell' || a.s === 'dash') { a.s = 'recover'; a.until = Math.max(performance.now() + 250, mo.stagger || 0); a.combo = 0; a.cd = Math.max(a.cd, 0.6); }
    mo.view.g.visible = true;
    hideFx(mo);
  }

  return {
    think, update, onKill, interrupt, forbidden, spawn, shots, stats, lairs: LAIRS,
    safe: (x, z) => isSafe(x, z), pvp: (x, z) => isPvp(x, z),
    list: () => landFoes().map((m) => ({ key: m.type, x: +m.x.toFixed(1), z: +m.z.toFixed(1), hp: Math.round(m.hp), mhp: m.mhp, s: m.ai.s, phase: m.ai.phase, posture: Math.round(m.posture), asleep: !!m.asleep, friendly: !!m.friendly, boss: !!m.cfg.boss })),
    pending: () => pending.length,
    /** The kind your quest is after (or null): it turns up more often in its own region. */
    want: (key) => { wanted = key; },
    /** Hold the spawn manager (tests, cut scenes), and let every land foe go. */
    pause: (on = true) => { paused = !!on; },
    clear: () => { for (const m of landFoes()) { cleanup(m); C.drop(m); } shots.splice(0).forEach((s) => scene.remove(s.g)); },
  };
}
