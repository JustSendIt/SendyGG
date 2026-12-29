// Combat on Sendy's Universe engine (the realm's fight, world3d/main.js, ported onto the Universe's own player,
// avatar, colliders and controls). A world that wants a fight installs it: a land, or the islands' fight stance
// (stance.js: your Sendling's own hand pieces are the weapons, heldArms).
//
//   const combat = await installCombat({ meta, hud, layer, space, rules, loadout, stats, MONSTERS, hooks });
//   combat.update(dt, t, reduced)     every frame, after player.update (or { selfDrive: true }: its own frame loop)
//   combat.ctx                        the realm's ctx for realm/citadel/monsters.js and death.js (ctx.combat too)
//   combat.startLand(cat)             the Sendlands' foes and falls on it (monsters.js startFoes, death.js startDeath)
//   combat.fight                      the moves, for tests: swing, swingDown/Up, cast, roll, guardUp/Down, lock, strike…
//
// What it does (the realm's numbers, combat-math.js; world metres are the land's tiles):
// - swings are swept arcs (the blade a line from your hand at your weapon's reach, tested slice by slice as it
//   sweeps), weapons have weight (a dagger quick and short, a hammer slow, long and heavy), light-light-heavy combos,
//   a held swing charges a spin, a swing in the air is an aerial cut that juggles;
// - knockback by mass, and a foe sent into a wall, or into another foe, is splatted; posture: hits fill a foe's (full,
//   it breaks open and the next blow crits), blocks fill yours (full, your guard breaks);
// - a guard raised just before a blow is a perfect parry (the foe reels, your next hit is a riposte crit); held, the
//   guard blocks for stamina; a roll (Q, or the double-tap A/D dodges the Universe already has) has i-frames, and a
//   roll through a real blow is a perfect dodge: slow time for everything but you;
// - wands and staffs throw balls that fly real arcs (lead on a moving target), for mana; fire, frost, storm, void,
//   light; lock-on keeps the camera and your swings on one foe, soft aim bends a swing or a shot onto one ahead;
// - hurt (pushed back, a red edge), faint (down where you stand), revive.
// Space: `space` is the world's ground and walls for the fight: { groundAt(x, z, y), free(x, z, r, footY) (a body
// may stand there), solid(x, y, z, r) (a point inside a wall), safe(x, z), pvp(x, z), forbidden(x, z) (no foe may set
// foot), respawn() → {x, y, z} }. islandSpace(meta) builds one from the Universe's colliders.
import { SEE, seeing } from "../../vr/see.js";
import * as THREE from "three";
import { CM, TUNE, FIGHT_ANIM, FIGHT_HOLD, assist, breakGuard, createFighter, guarding, knockStep, lowerGuard, makeSweep, nextSwing, pickLock, raiseGuard, regen, resolveStrike, rollAngle, rolling, shoveBody, slowmo, spend, startRoll, stunned, sweepStep, swingKind, worldScale } from "./core.js";
import { OFFHAND, armsOf, pieceUrl } from "./weapons.js";
import { createFoes } from "./foes.js";
import { createShots } from "./shots.js";
import { createCombatHud } from "./hud.js";
import { hit as sfx } from "./sounds.js";
import { NET } from "../../../realm/citadel/combat-net.js";
import { PET, petBlow, petDamage } from "../pets/rules.js";
import { Menu, panelIsOpen } from "../menu.js";
import { toast as uiToast } from "../../ui.js";
import { busyWhile } from "../../engine/rejoin.js";
import { clamp } from "../../helpers.js";

const PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const wrap = CM.wrap;
/** Where a foe's sounds come from (3D sound): its body, a metre up. */
const foeAt = (m) => ({ x: m.x, y: 1 + (m.y || 0), z: m.z });

/** The fight's space on the Universe's islands: their colliders (ground, walls, landmarks, trunks). */
export function islandSpace(meta) {
  const { colliders, player } = meta;
  const v = new THREE.Vector3();
  const groundAt = (x, z, y = 2) => {
    const g = colliders.ground(x, z, y, 0.6);
    return g > -Infinity ? g : 0;
  };
  return {
    groundAt,
    free(x, z, r = 0.3, footY) {
      const fy = footY ?? groundAt(x, z);
      const g = colliders.ground(x, z, fy + 0.6, 0.55);
      if (!(g > -Infinity) || g < fy - 1.2) return false; // off an edge, or a drop
      v.set(x, g, z);
      colliders.push(v, r, g + 0.05, g + 1.6);
      return Math.abs(v.x - x) < 1e-3 && Math.abs(v.z - z) < 1e-3;
    },
    solid(x, y, z, r = 0.1) {
      v.set(x, y, z);
      colliders.push(v, r, y - 0.3, y + 0.3, 0);
      return Math.abs(v.x - x) > 1e-3 || Math.abs(v.z - z) > 1e-3;
    },
    safe: () => false,
    pvp: () => false,
    forbidden: () => false,
    respawn: () => player.safe,
  };
}

/** The realm's monster table for the Universe's own foes (the test yard's dummies; a land host brings its own). */
export const DUMMIES = {
  dummy: { name: "Training Dummy", hp: 240, speed: 0, dmg: 0, def: 0, xp: 0, aggro: 0, dummy: true, anchored: true, mass: 1.2, tag: 1.85, respawn: 3000 },
  dummy_light: { name: "Straw Dummy", hp: 160, speed: 0, dmg: 0, def: 0, xp: 0, aggro: 0, dummy: true, mass: 0.7, tag: 1.85, respawn: 3000, look: { tint: "#f4e0a0" } },
  sparring: { name: "Sparring Dummy", hp: 400, speed: 0, dmg: 14, def: 4, xp: 0, aggro: 3, dummy: true, anchored: true, spar: true, mass: 1.4, tag: 1.85, tellMs: 650, respawn: 3000, element: "none", look: { tint: "#a8c8ff" } },
};

export async function installCombat({ meta, hud = null, layer = document.querySelector(".meta-layer"), space = islandSpace(meta), rules = {}, loadout = { rhand: "iron_sword" }, stats: base = { hp: 120, atk: 12, def: 6, mag: 10 }, MONSTERS = {}, hooks = {}, signed = false, me = null, selfDrive = false } = {}) {
  if (!document.querySelector('link[href="/css/meta-combat.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-combat.css" }));
  const { player, avatar, controls, bus, cam, camera, scene } = meta;
  layer?.classList.add("cb-on");
  const RULES = { ...CM.RULES, parryMs: 160, ...rules }; // (the Sendlands bring their own rules: 120 ms)
  const TAL = {}; // talent effects ({ critPct, parryMs, … }): the Sendlands' skills fill it (ctx.combat.talents)
  const tal = (k) => +TAL[k] || 0;
  const parryMs = () => RULES.parryMs + tal("parryMs");
  const blockCost = () => TUNE.blockCost * (1 + tal("guardStaminaPct") / 100);
  const postureMaxMe = () => RULES.postureMax * (1 + tal("postureMaxPct") / 100);
  const BASE = { ...base };
  const stats = { ...base };
  const f = createFighter({ hp: stats.hp });
  const free = busyWhile(() => f.lastHitAt > 0 && performance.now() - f.lastHitAt < 15_000); // (nothing reloads the page in the middle of a fight)
  const MON = Object.assign({ ...DUMMIES }, MONSTERS);
  let arms = armsOf(loadout);
  let fainted = false, falling = false, lockOn = null, hitStop = 0, airSwings = 0, attackCd = 0, castCd = 0, pendingCast = null, lastRes = null;
  let mirrorUntil = 0, mirrorReady = 0;
  const pkb = { x: 0, z: 0, t: 0 };
  const history = [];
  let historySeq = 0;
  const remember = (kind) => {
    history.push({ seq: ++historySeq, t: performance.now(), kind });
    if (history.length > 48) history.shift();
  };
  const anim = { code: 0, until: 0 }; // the code others see (player.state.fight: social/link.js animOf)
  let land = { foes: null, death: null, sys: null };

  // --- you, as the realm's code sees you ----------------------------------------------------------------------------
  const P = {
    get x() { return player.pos.x; },
    set x(v) { player.pos.x = v; },
    get z() { return player.pos.z; },
    set z(v) { player.pos.z = v; },
    get y() { return player.pos.y; },
    set y(v) { player.pos.y = v; },
    get heading() { return player.yaw; },
    set heading(v) { player.state.yaw = v; },
    get vx() { return player.vel.x; },
    set vx(v) { player.vel.x = v; },
    get vz() { return player.vel.z; },
    set vz(v) { player.vel.z = v; },
    get vy() { return player.vel.y; },
    get grounded() { return player.grounded ? 0 : 1; },
  };
  const busy = () => Boolean(player.state.swim || player.state.ski || player.state.ride || player.state.inCar || player.hooks.sport || player.state.frozen && !fainted);
  const airborne = () => !player.grounded && !player.flying;
  const now = () => performance.now();

  // --- effects -------------------------------------------------------------------------------------------------------
  const H = createCombatHud({ meta, layer });
  const floatText = (x, y, z, msg, color, cls) => H.floatText(x, y + (y < 6 ? space.groundAt(x, z, P.y + 2) : 0), z, msg, color, cls);
  const burst = (x, y, z, color = "#c6f000", n = 10) => meta.fx?.sparks(x, y + (y < 6 ? space.groundAt(x, z, P.y + 2) : 0), z, color, Math.min(24, n));
  const reduced = () => document.documentElement.classList.contains("motion-off");
  const shake = (v) => cam?.shake?.(v * 1.6, reduced());
  const toast = (msg) => uiToast(msg, { ms: 2200 });
  const chatLine = (who, text) => {
    const chat = window.metaSocial?.chat;
    if (chat?.add) chat.add("sys", text);
    else toast(text);
  };
  const toScreen = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(seeing(camera));
    return v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 ? [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight] : null;
  };
  function setAnim(kind, secs = FIGHT_HOLD[kind] ?? 0.3) {
    anim.code = FIGHT_ANIM[kind] ?? 0;
    anim.until = now() + secs * 1000;
  }

  // --- the weapons in your hands -------------------------------------------------------------------------------------
  async function wield(lo) {
    arms = armsOf(lo);
    await avatar.ready;
    for (const [key, slot, id] of [["fight", "hand", arms.rhand], ["fightL", "handL", arms.lhand]]) {
      const url = id && !arms.own ? pieceUrl(id) : null; // (the Sendling's own pieces: they're in its hands already)
      if (url) await avatar.hang(key, slot, url);
      else avatar.unhang(key);
    }
    avatar.setWielding?.(!arms.own && Boolean(arms.rhand || arms.lhand));
  }
  wield(loadout);

  // --- targets: the foes, and others you may hit (PvP: hooks.targets) --------------------------------------------------
  const foesHost = {
    MONSTERS: MON,
    player: () => P,
    hitStopLeft: () => hitStop,
    massOf: (m) => massOf(m),
    splat: (m, sp, fixed) => splatFoe(m, sp, fixed),
    shove: (m, ux, uz, imp, pow) => shove(m, ux, uz, imp, pow),
    think: (m, dt, t, dx, dz, dist) => think(m, dt, t, dx, dz, dist),
  };
  const foes = createFoes({ meta, space, host: foesHost });
  const monsters = foes.monsters;
  const targets = () => hooks.targets?.() ?? [];
  const reachOf = (m, small, big) => m.cfg.size || (m.cfg.big ? big : small);
  const massOf = (m) => m.cfg.mass || CM.massOf(m.cfg);
  const postureMaxOf = (m) => RULES.postureMax * (m.cfg.boss ? 2.4 : m.cfg.giant ? 1.8 : 1);
  const live = () => {
    const out = [];
    for (const m of monsters) if (!m.dead && !m.asleep) out.push(m);
    for (const t of targets()) out.push(t);
    return out;
  };

  // --- hitting foes (world3d/main.js hitMonster, breakPosture, shove, splatFoe, killMonster) ---------------------------
  const riposte = f.riposte;
  function hitMonster(m, power = stats.atk, o = {}) {
    if (m.dead) return;
    const t = now(), mass = massOf(m);
    if (m.asleep) (m.asleep = false), m.ai && (m.ai.s = "chase");
    if (m.friendly) (m.friendly = false), m.el.classList.remove("friendly");
    const rip = riposte.m === m && t < riposte.until, broke = m.brokenUntil > t;
    const crit = rip || broke || Math.random() < (o.heavy ? 0.2 : 0.1) + tal("critPct") / 100;
    const critMult = rip ? CM.riposteMult(RULES.critMult, tal("ripostePct")) : RULES.critMult;
    let dmg = CM.damage(power, m.def ?? m.cfg.def, { crit, critMult, element: o.element, weak: m.cfg.weak, own: m.cfg.element });
    const blocked = m.guardUntil > t && !broke; // (the Shadow Self raises a guard too)
    if (blocked) dmg = Math.max(1, Math.round(dmg * 0.25));
    m.hp -= dmg;
    if (m.dmgLog) m.dmgLog[o.magic ? "magic" : "melee"] += dmg;
    m.flash = crit || o.heavy ? 0.14 : 0.09;
    const dx = m.x - P.x, dz = m.z - P.z, d = Math.hypot(dx, dz) || 1;
    shove(m, dx / d, dz / d, (o.impulse || 13) * (o.kb || 1), power);
    if (m.view.dummy) m.rock = (m.rock || 0) + 4 + (o.heavy ? 3 : 0);
    if (o.launch && mass <= 1.4 && !m.cfg.fly && !m.cfg.giant && !m.cfg.dummy) m.vy = Math.max(m.vy || 0, 5.5 / mass); // up it goes
    if (o.air && (m.y || 0) > 0.05) m.vy = Math.max(m.vy || 0, 3.4); // and an aerial keeps it there
    // a foe winding up shrugs off light blows from tier 3 (read the tell: parry it or roll it); heavier ones stop it
    const armoured = m.cfg.land && m.ai && m.ai.s === "tell" && !o.heavy && !broke && (m.cfg.tier || 1) > 2;
    if (!m.cfg.giant && !armoured) {
      m.stagger = Math.max(m.stagger || 0, t + (o.stagger || 220));
      interrupt(m);
    }
    if (!broke && !o.splat) {
      const r = CM.postureHit(m.posture || 0, CM.postureGain(o.posture || (o.heavy ? "heavy" : o.magic ? "magic" : "light"), mass, blocked ? 1.6 : 1), postureMaxOf(m));
      m.posture = r.value;
      m.postAt = t;
      if (r.broken) breakPosture(m, t);
    }
    if (broke && !o.splat) m.brokenUntil = 0; // the opening is spent
    const label = rip ? `Riposte! ${dmg}` : blocked ? `${dmg} blocked` : crit ? `${dmg}!` : String(dmg);
    floatText(m.x, tagY(m), m.z, label, rip ? "#9ae8ff" : crit ? "#ffe14a" : o.heavy ? "#ffb0e0" : "#ffffff", crit ? "crit" : o.heavy ? "heavy" : "");
    if (rip) riposte.m = null;
    hitStop = Math.max(hitStop, rip ? 0.11 : crit || o.heavy ? 0.075 : 0.045);
    shake(rip ? 0.2 : crit || o.heavy ? 0.14 : 0.06);
    if (crit) burst(m.x, 1 + (m.y || 0), m.z, "#ffe14a", 10);
    else burst(m.x, 0.9 + (m.y || 0), m.z, o.magic ? "#9ae8ff" : arms.trail, 5);
    if (!o.quiet) sfx(crit ? "crit" : o.heavy ? "heavy" : "hit", Math.min(1, dmg / 40), foeAt(m));
    stat.hits++;
    if (m.hp <= 0) killMonster(m);
  }
  const tagY = (m) => (m.cfg.tag || (m.cfg.big ? 2.2 : 1.3)) + (m.y || 0);
  // a hit stopped it: whatever it was winding up is gone (a stagger, a parry, a broken posture)
  function interrupt(m) {
    if (m.cfg.land && land.foes) return land.foes.interrupt?.(m);
    if (m.ai && m.cfg.dummy && m.ai.s === "tell") (m.ai.s = "recover"), (m.ai.until = now() + 400), (m.glow = null);
  }
  function breakPosture(m, t = now()) {
    m.posture = 0;
    m.brokenUntil = t + 2000;
    m.stagger = t + 1700;
    m.breaks = (m.breaks || 0) + 1;
    m.slamAt = m.lungeAt = undefined;
    interrupt(m);
    floatText(m.x, tagY(m) + 0.5, m.z, "Broken!", "#ffffff", "heavy");
    burst(m.x, 1.1, m.z, "#ffffff", 16);
    sfx("crit", 0.5, foeAt(m));
  }
  function shove(m, ux, uz, impulse, power = 0) {
    if (m.cfg.anchored) return 0; // a dummy on its post only rocks
    return shoveBody(m, ux, uz, impulse, massOf(m), power || stats.atk);
  }
  function splatFoe(m, speed, fixed) {
    const dmg = fixed ?? CM.splatDamage(m.kbPow || stats.atk, speed, tal("splatPct"));
    if (!dmg || m.dead) return;
    m.hp -= dmg;
    if (m.dmgLog) m.dmgLog.melee += dmg;
    m.splats = (m.splats || 0) + 1;
    if (!m.cfg.giant) m.stagger = Math.max(m.stagger || 0, now() + 650);
    const r = CM.postureHit(m.posture || 0, CM.postureGain("splat", massOf(m)), postureMaxOf(m));
    m.posture = r.value;
    m.postAt = now();
    if (r.broken) breakPosture(m);
    if (m.view.dummy) m.rock = (m.rock || 0) - 6;
    floatText(m.x, tagY(m) + 0.3, m.z, `${dmg} splat!`, "#ffd23a", "heavy");
    burst(m.x, 0.7, m.z, "#ffd23a", 12);
    shake(0.16);
    hitStop = Math.max(hitStop, 0.06);
    sfx("heavy", 0.8, foeAt(m));
    stat.splats++;
    if (m.hp <= 0) killMonster(m);
  }
  function killMonster(m) {
    m.dead = true;
    land.sys?.onKill?.(m);
    m.dying = 0;
    m.tag?.remove();
    m.slamAt = m.lungeAt = undefined;
    burst(m.x, 0.5, m.z, m.cfg.big ? "#c06aff" : "#eaff8a", 12);
    if (lockOn === m) setLock(null);
    stat.kills++;
    if (m.cfg.land) land.foes?.onKill?.(m);
    hooks.kill?.(m);
    const back = m.cfg.dummy ? m.cfg.respawn || 3000 : 0;
    setTimeout(() => {
      foes.drop(m);
      if (back) setTimeout(() => !disposed && spawnBack(m), back);
    }, 1500);
  }
  function spawnBack(m) {
    const n = foes.spawn({ type: m.type, at: [m.entry.at?.[0] ?? m.x, m.entry.at?.[1] ?? m.z], y: m.entry.y, face: m.entry.face });
    if (n) n.entry = m.entry;
  }
  // a dummy's mind: the sparring dummy winds up (its arms rise, it glows, "!") and swipes whoever is in reach
  function think(m, dt, t, dx, dz, dist) {
    if (m.cfg.land && land.foes) return land.foes.think(m, dt, t, dx, dz, dist);
    if (!m.cfg.dummy) return null;
    // a knocked dummy slides back to its spot
    m.home ||= { x: m.x, z: m.z };
    const hx = m.home.x - m.x, hz = m.home.z - m.z, hd = Math.hypot(hx, hz);
    const home = hd > 0.05 ? [(hx / hd) * Math.min(2.2, hd * 2), (hz / hd) * Math.min(2.2, hd * 2)] : null;
    if (!m.cfg.spar) return home;
    const a = (m.ai ||= { s: "idle", cd: 1, t0: 0, ms: m.cfg.tellMs, until: 0 });
    a.cd -= dt;
    if (a.s === "recover") {
      if (t >= a.until) a.s = "idle";
      return null;
    }
    m.face += wrap(Math.atan2(dx, dz) - m.face) * Math.min(1, dt * 6);
    if (a.s === "idle") {
      if (dist < 2.4 && a.cd <= 0 && !fainted && !hooks.paused?.()) {
        a.s = "tell";
        a.t0 = t;
        a.ms = m.cfg.tellMs;
        a.until = t + a.ms;
        floatText(m.x, tagY(m) + 0.35, m.z, "!", "#ffb03a", "heavy");
        sfx("tell", 0.5, foeAt(m));
      }
      return null;
    }
    // the tell: a glow that quickens, then the swipe
    const k = Math.min(1, (t - a.t0) / a.ms);
    m.glow = "#ff8a2a";
    m.glowK = 0.35 + 0.65 * Math.abs(Math.sin(t / (k > 0.7 ? 45 : 110)));
    if (t < a.until) return null;
    m.glow = null;
    a.s = "recover";
    a.until = t + 500;
    a.cd = m.cfg.sparEvery ?? 1.6;
    sfx("swing", 0.6, foeAt(m));
    burst(m.x + Math.sin(m.face) * 0.9, 1, m.z + Math.cos(m.face) * 0.9, "#ff9a5a", 5);
    const off = Math.abs(wrap(Math.atan2(dx, dz) - m.face));
    if (dist < 2.2 && off < 1.2) m.lastRes = strike(m, { dmg: m.cfg.dmg, kb: 9, kind: "melee" });
    return null;
  }

  // --- swings (world3d/main.js swing, startSwing, updateSwings, chargeAttack) ---------------------------------------
  const sweeps = [];
  const SLICE = [0, 0];
  function canAct() {
    return !fainted && !busy() && !stunned(f, now());
  }
  function swing() {
    if (arms.mirror && arms.rhand === "mirror_shield") return parryMirror();
    if (!arms.blade && arms.cast && arms.castHand === "R") return cast();
    if (!canAct() || f.roll.t > 0) return false;
    if (attackCd > 0) {
      if (attackCd < 0.18) f.combo.queued = now(); // a press just early is kept for the next swing
      return false;
    }
    const t = now(), air = airborne();
    const w = CM.weaponOf(arms.blade);
    const sw = nextSwing(f, t, { w, air, comboSpeedPct: tal("comboSpeedPct") });
    attackCd = sw.cd;
    remember("swing");
    // the lock-on target if it is close, else soft aim: a swing turns onto anything within reach in front of you
    const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    // (the crosshair's views: where the crosshair points, nothing else)
    const T = aiming() ? crossTarget(30) : null;
    const lock = T ? null : (lockOn && Math.hypot(lockOn.x - P.x, lockOn.z - P.z) < 3.2 ? lockOn : null) || assist(P.x, P.z, fx, fz, sw.heavy ? 2.6 : 2.2, live(), sw.heavy ? 1.0 : 0.8);
    const aim = T && Math.hypot(T.x - P.x, T.z - P.z) > 0.4 ? Math.atan2(T.x - P.x, T.z - P.z) : lock ? Math.atan2(lock.x - P.x, lock.z - P.z) : player.yaw;
    if (lock && cam?.view !== "first") player.state.yaw = aim;
    stat.aim = Math.round(aim * 1000) / 1000;
    if (sw.heavy) (player.vel.x += Math.sin(aim) * 5), (player.vel.z += Math.cos(aim) * 5); // the heavy hit steps into it
    if (sw.air && airSwings < 2) (player.vel.y = Math.max(player.vel.y, 2.4)), airSwings++; // an aerial cut hangs you in the air
    const { power, o } = blowOf(sw);
    startSweep(aim, sw.mv, sw.prof, power, lock, o);
    return true;
  }
  /** A swing begins, heard and seen by everyone → what it does to whom it hits. */
  function blowOf(sw) {
    const kind = swingKind(sw.step, sw.air, false);
    sfx("swing", sw.heavy ? 1 : 0.4 + sw.step * 0.2);
    avatar.fight?.(kind, { windup: sw.prof.windup, dur: sw.prof.active * (sw.mv.time || 1), from: sw.mv.from, to: sw.mv.to });
    setAnim(kind);
    stat.swings++;
    return {
      power: stats.atk * (sw.mv.mult || 1) * sw.prof.power,
      o: { kb: sw.mv.kb, impulse: sw.prof.impulse, stagger: sw.prof.stagger * sw.mv.stagger * (sw.heavy ? 1 + tal("staggerPct") / 100 : 1), heavy: sw.heavy, posture: sw.mv.posture, launch: sw.heavy, air: sw.air },
    };
  }
  function startSweep(aim, mv, prof, power, lock, o) {
    const extra = lock ? clamp(Math.hypot(lock.x - P.x, lock.z - P.z) - 1.3, 0, 0.4) : 0;
    const s = makeSweep(aim, mv, prof, extra);
    Object.assign(s, { power, o, air: Boolean(o.air), hit: new Set() });
    sweeps.push(s);
    return s;
  }
  function updateSweeps(dt) {
    for (let i = sweeps.length - 1; i >= 0; i--) {
      const s = sweeps[i];
      const b = sweepStep(s, dt, SLICE);
      if (fainted) {
        sweeps.splice(i, 1);
        continue;
      }
      if (b) {
        for (const m of monsters) {
          if (m.dead || s.hit.has(m)) continue;
          const my = space.groundAt(m.x, m.z, P.y + 2) + (m.y || 0) + (m.cfg.fly ? 1.1 : 0);
          if (Math.abs(my - P.y) > (s.air ? 2.6 : 1.3)) continue;
          if (CM.sectorHit(m.x - P.x, m.z - P.z, b[0], b[1], s.reach, m.cfg.giant ? m.cfg.size * 0.8 : m.cfg.big ? 0.72 : m.cfg.dummy ? 0.5 : 0.45)) {
            s.hit.add(m);
            hitMonster(m, s.power, s.o);
          }
        }
        for (const g of targets()) {
          if (s.hit.has(g) || Math.abs((g.y || 0) - P.y) > 1.2) continue;
          if (CM.sectorHit(g.x - P.x, g.z - P.z, b[0], b[1], s.reach, 0.35)) s.hit.add(g), g.hit?.(s.power, { ...s.o, melee: true });
        }
      }
      if (s.done) sweeps.splice(i, 1);
    }
  }
  const hold = f.hold;
  // a held swing: the press already swung (a mouse swings on its release instead: a drag turns the camera); past
  // 300 ms it charges, and letting go spins, harder the longer it was held
  function swingDown(src = "key") {
    hold.on = true;
    hold.at = now();
    hold.src = src;
    hold.full = false;
    hold.cancelled = false;
    if (src !== "mouse") swing();
  }
  function swingUp(src = "key") {
    if (!hold.on || hold.src !== src) return;
    hold.on = false;
    const lv = hold.cancelled ? 0 : CM.chargeLevel(now() - hold.at);
    if (lv > 0) chargeAttack(lv);
    else if (src === "mouse" && !hold.cancelled) swing();
  }
  const charging = (t = now()) => hold.on && !hold.cancelled && t - hold.at > 300 && !(arms.castHand === "R" && !arms.blade && arms.skill !== "burst") && !fainted;
  // --- the charged skill: what you hold decides it (weapons.js skillOf), each on its own cooldown -----------------------
  const SKILLS = {
    spin: { name: "Send Spin", cd: 0 },
    slam: { name: "Ground Slam", cd: 3.5 },
    lunge: { name: "Lunge", cd: 2.5 },
    burst: { name: "Star Burst", cd: 4 },
    rush: { name: "Shield Rush", cd: 3 },
  };
  let skillReady = 0;
  const skillLeft = () => Math.max(0, skillReady - now()) / 1000;
  function skill(kind, lv, prof) {
    const sk = SKILLS[kind], yaw = player.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const power = stats.atk * CM.chargeMult(lv, tal("overloadPct")) * prof.power;
    const o = { impulse: prof.impulse * 1.2, stagger: prof.stagger * 2.6 * (1 + tal("staggerPct") / 100), heavy: true, posture: "charge", launch: true, charge: lv };
    skillReady = now() + sk.cd * 1000;
    floatText(P.x, 2.5, P.z, sk.name, "#ffe14a");
    stat.skills++;
    if (kind === "slam") {
      // overhead and down: a ring through the ground all round you, everything near thrown up and back
      avatar.fight?.("heavy", { windup: 0.16, dur: 0.22 });
      setAnim("heavy");
      const gx = P.x + fx * 1.1, gz = P.z + fz * 1.1;
      setTimeout(() => (meta.fx?.pound?.(gx, space.groundAt(gx, gz, P.y + 2), gz), shake(0.4), sfx("slam")), 260);
      startSweep(yaw, { name: "slam", from: 0, to: Math.PI * 2, kb: 2.8, stagger: 3, posture: "charge", reach: 1.1, time: 0.5 }, { ...prof, windup: 0.26 }, power * 1.25, null, { ...o, kb: 2.8 });
    } else if (kind === "lunge") {
      // a dash ahead with the point out: whatever's in the way is run through and shoved on
      player.vel.x += fx * 13;
      player.vel.z += fz * 13;
      avatar.fight?.("heavy", { windup: 0.05, dur: 0.24 });
      setAnim("heavy");
      sfx("dash");
      startSweep(yaw, { name: "lunge", from: 0.5, to: -0.5, kb: 2.2, stagger: 2, posture: "heavy", reach: 1.4, time: 1.6 }, { ...prof, windup: 0.05 }, power * 1.1, null, { ...o, kb: 2.2, launch: false });
    } else if (kind === "rush") {
      // the shield shoved out before you at a run: a bash that staggers and throws back
      player.vel.x += fx * 11;
      player.vel.z += fz * 11;
      avatar.fight?.("heavy", { windup: 0.05, dur: 0.2 });
      setAnim("heavy");
      sfx("block");
      burst(P.x + fx * 0.8, 1, P.z + fz * 0.8, "#bff4ff", 12);
      startSweep(yaw, { name: "rush", from: 0.7, to: -0.7, kb: 3, stagger: 3.2, posture: "heavy", reach: 0.8, time: 1.5 }, { ...prof, windup: 0.05 }, power * 0.8, null, { ...o, kb: 3, launch: false });
    } else if (kind === "burst" && arms.cast) {
      // one big star: a caster's shot three times the size, its splash wide
      avatar.fight?.("cast", { hand: arms.castHand });
      setAnim("cast");
      sfx("boom");
      release({ ...arms.cast, size: (arms.cast.size || 1) * 2.4, aoe: Math.max(2.4, arms.cast.aoe || 0), dmg: (arms.cast.dmg || 1) * 2.4, speed: Math.min(arms.cast.speed || 15, 14) });
    }
    return true;
  }
  function chargeAttack(lv) {
    if (!canAct() || f.roll.t > 0 || player.flying) return false;
    if (!spend(f, TUNE.chargeCost, now())) return tooTired(), false;
    const w = CM.weaponOf(arms.blade), prof = CM.swingOf(w), mv = CM.CHARGE;
    const sk = SKILLS[arms.skill];
    if (sk?.cd && skillLeft() <= 0) {
      attackCd = Math.max(attackCd, 0.5);
      f.combo.n = 0;
      remember("swing");
      return skill(arms.skill, lv, prof);
    }
    if (sk?.cd) floatText(P.x, 2.5, P.z, `${sk.name} in ${skillLeft().toFixed(1)} s`, "#9ad8ff");
    attackCd = Math.max(attackCd, 0.45);
    f.combo.n = 0;
    remember("swing");
    shake(0.12 + lv * 0.1);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      burst(P.x + Math.sin(a) * 1.2, 0.5, P.z + Math.cos(a) * 1.2, lv >= 1 ? "#ffe14a" : "#ffb0e0", 2);
    }
    sfx("heavy");
    avatar.fight?.("charge", { windup: prof.windup, dur: prof.active * mv.time });
    setAnim("charge");
    startSweep(player.yaw, mv, prof, stats.atk * CM.chargeMult(lv, tal("overloadPct")) * prof.power, null, { kb: mv.kb, impulse: prof.impulse, stagger: prof.stagger * mv.stagger * (1 + tal("staggerPct") / 100), heavy: true, posture: "charge", launch: true, charge: lv });
    stat.charges++;
    return true;
  }
  function tooTired() {
    floatText(P.x, 2, P.z, "Too tired", "#9ad8ff");
  }

  // --- spells (castBall): from the casting hand, an arc to where it should land, for mana -----------------------------
  const shots = createShots({
    meta,
    space,
    host: {
      monsters: () => monsters,
      hitMonster,
      burst: (x, y, z, color, n) => meta.fx?.sparks(x, y, z, color, Math.min(24, n)), // (a shot's heights are the world's own)
      shake,
      sfx,
      floatText,
      tal,
      targets,
      hitTarget: (t, power, o) => t.hit?.(power, o),
      reach: reachOf,
      landed: (s) => hooks.shotLanded?.(s),
    },
  });
  const endlessMana = () => Boolean(hooks.endlessMana?.());
  function cast() {
    if (!arms.cast) {
      floatText(P.x, 2, P.z, "Nothing to cast", "#9ad8ff");
      return false;
    }
    if (!canAct() || f.roll.t > 0 || castCd > 0 || pendingCast) return false;
    const cost = endlessMana() ? 0 : Math.round(arms.manaCost * (1 + tal("manaCostPct") / 100));
    if (f.mana < cost) {
      H.flashMana();
      floatText(P.x, 2, P.z, "Out of mana", "#9ad8ff");
      return false;
    }
    f.mana -= cost;
    castCd = arms.cast.cd;
    remember("cast");
    avatar.fight?.("cast", { hand: arms.castHand });
    setAnim("cast");
    sfx("cast");
    pendingCast = { at: now() + 120 };
    stat.casts++;
    return true;
  }
  const FWD = new THREE.Vector3();
  function release(big = null) {
    const c = big ?? arms.cast;
    if (!c || fainted) return null;
    const side = arms.castHand === "L" ? -1 : 1, yaw = player.yaw;
    // the casting hand: beside you at chest height (the Sendling's hands, roughly), a little ahead
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
    const from = { x: P.x + rx * side * -0.42 + fx * 0.45, y: P.y + 1.15, z: P.z + rz * side * -0.42 + fz * 0.45 }, arm = byArm() ? own.out.hands[side < 0 ? 1 : 0] : null;
    if (arm?.was) (from.x = arm.b.x), (from.y = arm.b.y), (from.z = arm.b.z); // (in VR it leaves the end of your own wand)
    let dx = fx, dz = fz;
    let to = null;
    if (aiming()) {
      // the crosshair's views: from your hand to what the crosshair is on (a foe, a wall, the ground, or out at range)
      const T = crossTarget(Math.min(c.range * 1.3, 40), arm?.was ? AIM : undefined);
      to = { x: T.x, y: T.y, z: T.z };
    } else {
      const lock = lockOn && Math.hypot(lockOn.x - P.x, lockOn.z - P.z) < c.range ? lockOn : assist(from.x, from.z, dx, dz, c.range, live());
      if (lock) {
        const ly = space.groundAt(lock.x, lock.z, P.y + 2) + (lock.y || 0) + (lock.cfg?.fly ? 1.1 : lock.cfg?.dummy ? 1.1 : 0.6);
        to = CM.lead(from, { x: lock.x, y: ly, z: lock.z }, { x: lock.velX || 0, z: lock.velZ || 0 }, c.speed || 15, 1);
        to.y = ly;
      } else to = { x: from.x + dx * c.range * 0.85, y: space.groundAt(from.x + dx * c.range * 0.85, from.z + dz * c.range * 0.85, P.y + 2) + 0.6, z: from.z + dz * c.range * 0.85 };
    }
    const power = (stats.atk * 0.6 + stats.mag * 1.4) * (c.dmg || 1);
    return shots.cast(from, to, c, { element: arms.element, power, hand: arms.castHand });
  }
  // the mirror shield: raised for a moment, anything magic that arrives meanwhile is sent back
  function parryMirror() {
    const t = now();
    if (t < mirrorReady || !canAct()) return false;
    mirrorUntil = t + 450;
    mirrorReady = t + 1100;
    burst(P.x + Math.sin(player.yaw) * 0.5, 1.2, P.z + Math.cos(player.yaw) * 0.5, "#cfefff", 10);
    sfx("parry");
    return true;
  }
  const parrying = () => now() < mirrorUntil;
  const MIRROR_SHOT = { color: "#cfefff", cd: 0, range: 16, aoe: 0, size: 1.1, speed: 20 };
  function shootAt(tx, tz, c = MIRROR_SHOT) {
    const dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz) || 1;
    const from = { x: P.x + (dx / d) * 0.6, y: P.y + 1.1, z: P.z + (dz / d) * 0.6 };
    return shots.cast(from, { x: tx, y: space.groundAt(tx, tz, P.y + 2) + 0.9, z: tz }, c, { power: stats.mag * 1.2 + stats.atk * 0.4 });
  }

  // --- roll, guard, lock-on --------------------------------------------------------------------------------------------
  function roll(side = 0) {
    const t = now();
    if (!canAct() || player.flying || !player.grounded || f.roll.cool > 0) return false;
    if (!spend(f, TUNE.dodgeCost * (1 + tal("dodgeStaminaPct") / 100), t)) return tooTired(), false;
    const mv = controls.state.move;
    const a = rollAngle(mv.x, mv.y, cam.yaw, player.yaw, side);
    startRoll(f, t, RULES.perfectDodgeMs ?? TUNE.iframes);
    // the player's own dodge burst carries it (player.js: s.dodgeT along dodgeX/Z, the way he faces left alone)
    const s = player.state;
    s.dodgeT = TUNE.roll;
    s.dodgeCool = TUNE.roll + TUNE.rollCool;
    s.dodgeX = Math.sin(a);
    s.dodgeZ = Math.cos(a);
    s.target = null;
    if (!side) s.yaw = a;
    attackCd = Math.max(attackCd, 0.12);
    sweeps.length = 0;
    remember("dodge");
    avatar.fight?.("roll", { dur: 0.42 });
    setAnim("roll");
    meta.fx?.dust(P.x, P.y, P.z, 6);
    sfx("dodge");
    stat.rolls++;
    return true;
  }
  // a double-tap of A or D (player.js already moved you): the roll's i-frames, for its stamina
  const offDodge = bus.on("dodge", ({ side, grounded }) => {
    if (disposed || fainted || !grounded) return;
    const t = now();
    if (!spend(f, TUNE.dodgeCost * (1 + tal("dodgeStaminaPct") / 100), t)) return tooTired();
    startRoll(f, t, RULES.perfectDodgeMs ?? TUNE.iframes);
    f.roll.t = 0; // (player.js has the burst)
    remember("dodge");
    setAnim("roll", 0.3);
    stat.rolls++;
    void side;
  });
  function guardUp() {
    const t = now();
    if (fainted || busy() || stunned(f, t)) return false;
    if (arms.mirror) return parryMirror();
    raiseGuard(f, t, true);
    remember("guard");
    avatar.guarding?.(true);
    return true;
  }
  function guardDown() {
    lowerGuard(f, now());
    avatar.guarding?.(false);
  }
  function setLock(m) {
    if (m === lockOn) return;
    lockOn = m;
    sfx(m ? "lock" : "unlock");
    controls.setCombatLock?.(Boolean(m));
  }
  function toggleLock() {
    if (lockOn) return setLock(null), null;
    if (aiming()) return toast("The crosshair aims in this view: lock-on is the free camera's (V)"), null;
    const best = pickLock(P.x, P.z, player.yaw, cam.yaw, live());
    if (!best) toast("Nothing to lock on to");
    else setLock(best);
    return best;
  }
  const LOCKV = { x: 0, y: 0, z: 0 };
  // the crosshair's views (camera.js aim()): what the middle of the screen is on — the nearest foe the ray passes
  // through, else where it meets the world, else the point out at range. { x, y, z, foe, t }
  const RAY = { o: new THREE.Vector3(), d: new THREE.Vector3() }, CT = { x: 0, y: 0, z: 0, foe: null, t: 0 };
  const aiming = () => Boolean(cam?.aiming);
  /** How wide and how tall a foe or a fighter is to a blade, a shot and the crosshair, and where its feet are. */
  function bodyOf(m, out = {}) {
    out.h = m.cfg ? (m.cfg.giant ? m.cfg.size * 1.4 : m.cfg.big ? 2 : m.cfg.dummy ? 1.7 : 1.2) : 1.7;
    out.r = m.cfg ? (m.cfg.giant ? m.cfg.size * 0.8 : m.cfg.big ? 0.85 : 0.6) : 0.5;
    out.y = m.cfg ? space.groundAt(m.x, m.z, P.y + 2) + (m.y || 0) + (m.cfg.fly ? 0.6 : 0) : m.y || 0;
    return out;
  }
  const BODY = { h: 0, r: 0, y: 0 };
  function crossTarget(range = 30, a = cam.aim()) {
    RAY.o.copy(a.origin);
    RAY.d.copy(a.dir);
    const wall = meta.colliders.ray(RAY.o, RAY.d, range + 4);
    // (nothing between the lens and you counts: over the shoulder you can't aim behind yourself)
    const tp = Math.max(0.8, (P.x - RAY.o.x) * RAY.d.x + (P.y + 1 - RAY.o.y) * RAY.d.y + (P.z - RAY.o.z) * RAY.d.z - 0.3);
    let best = Math.min(range + 4, Number.isFinite(wall) ? wall : range + 4), foe = null;
    const others = targets();
    for (let i = 0; i < monsters.length + others.length; i++) {
      const m = i < monsters.length ? monsters[i] : others[i - monsters.length];
      if (m.dead) continue;
      const { h, r, y: gy } = bodyOf(m, BODY);
      // the ray against an upright capsule: its nearest approach to the body's axis
      const cx = m.x - RAY.o.x, cz = m.z - RAY.o.z, dl = Math.hypot(RAY.d.x, RAY.d.z) || 1e-6;
      const t = (cx * RAY.d.x + cz * RAY.d.z) / (dl * dl);
      if (t < tp || t > best) continue;
      const px = RAY.o.x + RAY.d.x * t - m.x, pz = RAY.o.z + RAY.d.z * t - m.z, py = RAY.o.y + RAY.d.y * t;
      if (px * px + pz * pz > r * r || py < gy - 0.2 || py > gy + h + 0.2) continue;
      best = t;
      foe = m;
    }
    const t = Math.min(best, range);
    CT.x = RAY.o.x + RAY.d.x * t;
    CT.y = RAY.o.y + RAY.d.y * t;
    CT.z = RAY.o.z + RAY.d.z * t;
    CT.foe = foe;
    CT.t = t;
    return CT;
  }
  function updateLock(dt, t) {
    if (lockOn && aiming()) setLock(null);
    if (lockOn && (lockOn.dead || fainted || Math.hypot(lockOn.x - P.x, lockOn.z - P.z) > TUNE.lockBreak || (lockOn.cfg && !monsters.includes(lockOn)))) setLock(null);
    if (!lockOn) return H.lockOn(null);
    LOCKV.x = lockOn.x;
    LOCKV.z = lockOn.z;
    LOCKV.y = (lockOn.cfg ? space.groundAt(lockOn.x, lockOn.z, P.y + 2) + (lockOn.cfg.tag || (lockOn.cfg.big ? 2.4 : lockOn.cfg.fly ? 1.7 : 1.15)) + 0.25 + (lockOn.y || 0) : (lockOn.y || 0) + 2.3);
    H.lockOn(LOCKV, t);
    // the camera swings round behind you, facing the foe (unless you're turning it yourself)
    if (!controls.dragging && cam?.view !== "first") {
      const want = Math.atan2(P.x - lockOn.x, P.z - lockOn.z);
      cam.state.yaw += wrap(want - cam.state.yaw) * Math.min(1, dt * 5);
    }
  }

  // --- your own arms, in VR (hands.js, fetched the first time they fight): vr/session.js calls it after each frame ----------
  let own = null, asked = false, ownAt = -1e9, ownUp = false, ribbons = null, flickAt = -1e9;
  const TWO = [null, null], FOES = [], BLOW = [null, null], AIM = { origin: new THREE.Vector3(), dir: new THREE.Vector3() }; // (AIM: where the hand that casts points)
  const ARMS = [0, 1].map(() => ({ tip: new THREE.Vector3(), r: 0.05, kind: "fist" }));
  const byArm = () => Boolean(own) && now() - ownAt < 300;
  const OWN = {
    arms: ARMS,
    begin(i, chop) {
      SEE.by = TWO[i].side;
      const t = now(), lv = charging(t) ? CM.chargeLevel(t - hold.at) : 0;
      if (lv > 0.15) return (hold.on = false), chargeAttack(lv), 1; // (a held trigger winds your weapon's skill up, your swing lets it go)
      if (arms.cast && arms.castHand === (i ? "L" : "R")) {
        if (castCd > 0 || pendingCast) return 0;
        if (cast()) flickAt = t;
        return 1;
      }
      if (!canAct() || f.roll.t > 0 || attackCd > 0) return 0;
      const air = airborne();
      if (chop && !air) (f.combo.n = 1), (f.combo.at = t - 300); // (down from over your head: the heavy one)
      const sw = nextSwing(f, t, { w: CM.weaponOf(i ? arms.lhand : arms.blade), air, comboSpeedPct: tal("comboSpeedPct") });
      attackCd = sw.cd;
      remember("swing");
      BLOW[i] = blowOf(sw);
      return 2;
    },
    bodies() {
      FOES.length = 0;
      for (const m of monsters) if (!m.dead && Math.hypot(m.x - P.x, m.z - P.z) < 8) FOES.push(bodyOf(m, { it: m, x: m.x, z: m.z }));
      for (const g of targets()) if (!g.dead) FOES.push(bodyOf(g, { it: g, x: g.x, z: g.z }));
      return FOES;
    },
    land(m, k, i) {
      SEE.by = TWO[i].side;
      const { power, o } = BLOW[i];
      if (m.cfg) return hitMonster(m, power * k, o);
      m.hit?.(power * k, { ...o, melee: true });
      sfx(o.heavy ? "heavy" : "hit", k), stat.hits++; // (another fighter: heard and felt as you touch them, before they say how they met it)
    },
  };
  function byHands(dt, main, off, head, tipOf) {
    if (disposed) return;
    if (!own) {
      if (!asked) (asked = true), import("./hands.js").then((m) => disposed || ((ribbons = [m.createRibbon(scene), m.createRibbon(scene)]), (own = m.createFightHands())), () => (asked = false));
      return;
    }
    const t = now();
    if (t - ownAt > 400) own.reset();
    (ownAt = t), (TWO[0] = main), (TWO[1] = off);
    for (let i = 0; i < 2; i++) {
      const A = ARMS[i], id = i ? arms.lhand : arms.rhand, far = id ? tipOf(TWO[i].side) : null;
      A.kind = !id ? "fist" : /shield|buckler|aegis/.test(id) ? "shield" : OFFHAND.test(id) ? "fist" : "blade";
      A.r = A.kind === "blade" ? 0.05 : A.kind === "shield" ? 0.2 : 0.13;
      if (far && A.kind !== "fist") A.tip.copy(far).clampLength(0.3, 1.6);
      else A.tip.set(0, 0, -0.1);
    }
    own.step(dt, TWO, head, OWN);
    SEE.by = null;
    // (what's held up before you is your guard, for as long as it's there; the button is one too)
    if (own.out.guard) f.guard.held || stunned(f, t) || (ownUp && arms.mirror) || (ownUp = guardUp());
    else if (ownUp) (ownUp = false), guardDown();
    // the hand that casts: where it points, or for a flick where you look
    const c = arms.castHand === "L" ? 1 : 0;
    if (t - flickAt < 400) AIM.origin.copy(head.p), AIM.dir.set(0, 0, -1).applyQuaternion(head.q);
    else AIM.origin.copy(own.out.hands[c].b), AIM.dir.copy(TWO[c].to);
    for (let i = 0; i < 2; i++) ribbons[i].step(dt, own.out.hands[i], arms.trail);
  }
  SEE.fight = byHands;

  // --- a blow on you (world3d/main.js hurtPlayer) ----------------------------------------------------------------------
  function strike(m, o = {}) {
    if (fainted) return "inv";
    const t = now();
    const sx = o.x ?? m.x, sz = o.z ?? m.z;
    const dx = P.x - sx, dz = P.z - sz, dist = Math.hypot(dx, dz) || 1;
    const safe = Boolean(space.safe?.(P.x, P.z) || land.foes?.safe?.(P.x, P.z));
    if (!safe && o.projectile && parrying()) {
      floatText(P.x, 2, P.z, "Reflected!", "#cfefff");
      if (m.x !== undefined) shootAt(m.x, m.z);
      return (lastRes = "reflect");
    }
    // (in VR you duck, or step out of its way: a roll on the spot, for what a roll costs)
    if (byArm() && own.out.slip < 0.24 && !safe && f.inv <= 0 && f.roll.cool <= 0 && !stunned(f, t) && spend(f, TUNE.dodgeCost * (1 + tal("dodgeStaminaPct") / 100), t)) {
      startRoll(f, t - 40, RULES.perfectDodgeMs ?? TUNE.iframes);
      f.roll.t = 0;
      remember("dodge");
      setAnim("roll", 0.3);
      stat.rolls++;
    }
    const r = resolveStrike(f, t, {
      safe,
      ignoreInv: lastRes === "parry" || lastRes === "block",
      raw: o.dmg ?? m.dmg ?? m.cfg?.dmg ?? 10,
      def: stats.def,
      maxHp: stats.hp,
      element: o.element,
      unblockable: o.unblockable,
      projectile: o.projectile,
      parryMs: parryMs() + (ownUp ? 60 : 0), // (a weapon takes a moment to be up, a button doesn't)
      perfectDodgeMs: RULES.perfectDodgeMs,
      slowmoMs: RULES.slowmoMs + tal("perfectDodgeMs"),
      blockCost: blockCost(),
      postureMax: postureMaxMe(),
      ward: hooks.ward?.(),
      cheatDeath: tal("cheatDeath") > 0,
    });
    lastRes = r.res;
    stat.last = r.res;
    if (r.res === "inv" || r.res === "safe") return r.res;
    if (r.res === "dodge") {
      if (r.perfectDodge) {
        floatText(P.x, 2.2, P.z, "Perfect!", "#9ae8ff", "heavy");
        burst(P.x, 0.9, P.z, "#9ae8ff", 12);
        sfx("parry");
        stat.perfectDodges++;
        hooks.perfectDodge?.();
      }
      stat.dodges++;
      return "dodge";
    }
    if (r.res === "parry") {
      hitStop = Math.max(hitStop, 0.09);
      shake(0.1);
      floatText(P.x, 2.1, P.z, "Parry!", "#cfefff", "heavy");
      burst(P.x - (dx / dist) * 0.5, 1, P.z - (dz / dist) * 0.5, "#cfefff", 14);
      sfx("parry");
      stat.parries++;
      if (m.x !== undefined) {
        if (m.dmgLog) m.dmgLog.blocked += o.dmg ?? m.dmg ?? 0;
        m.parried = (m.parried || 0) + 1;
        riposte.m = m;
        riposte.until = t + TUNE.riposteMs;
        if (!o.projectile || dist < 3) {
          const pr = CM.postureHit(m.posture || 0, CM.postureGain("parry", massOf(m)), postureMaxOf(m));
          m.posture = pr.value;
          m.postAt = t;
          if (pr.broken) breakPosture(m, t);
          else if (!m.cfg?.giant) (m.stagger = Math.max(m.stagger || 0, t + 900)), interrupt(m);
          if (m.cfg) shove(m, -dx / dist, -dz / dist, 6); // a half step back: close enough to riposte
        }
      }
      return "parry";
    }
    if (r.res === "ward") {
      floatText(P.x, 2, P.z, "Warded!", "#ffcf3a");
      burst(P.x, 1.1, P.z, "#ffcf3a", 18);
      return "ward";
    }
    if (r.blocked && m.dmgLog) m.dmgLog.blocked += r.blocked;
    if (r.res === "broken") {
      floatText(P.x, 2.2, P.z, "Guard broken!", "#ff8a5a", "heavy");
      burst(P.x, 1.1, P.z, "#ff8a5a", 12);
      sfx("heavy", 0.5, null, "broken");
      avatar.guarding?.(false);
    } else if (r.res === "block") sfx("block");
    else sfx("hurt", (r.dmg / stats.hp) * 3);
    if (r.cheated) floatText(P.x, 2.4, P.z, "Unyielding!", "#ffe14a", "heavy");
    const push = TUNE.hurtPush * (o.kb ? clamp(o.kb / 9, 0.6, 2.2) : 1) * (r.res === "block" ? 0.5 : 1); // a heavier blow throws you further
    pkb.x = (dx / dist) * push;
    pkb.z = (dz / dist) * push;
    pkb.t = 0.16;
    shake(0.12 + Math.min(0.25, r.dmg / stats.hp));
    if (r.res !== "block") H.hurt(r.dmg / stats.hp), avatar.fight?.("hurt", { dur: 0.3 }), setAnim("hurt");
    hold.on = false;
    floatText(P.x, 1.5, P.z, `-${r.dmg}`, "#ff6b6b");
    stat.hurts++;
    if (f.hp <= 0) faint(o.by);
    else petAssist(m);
    return r.res;
  }

  // --- your pet (pets/companion.js) in the fight: a monster that hits you has it to answer to -------------------------
  // The place's server names its blow (hooks.petHit: the Sendlands' "pet" act, the Kingdom Realm's /realm/pet; the
  // stance's practice dummies earn nothing, so there the rules' own number). A player's blow is the server's to answer
  // (it sends the pet's blow back itself: petHurt below). The blow never takes the last point (pets/rules.js petBlow).
  let petAt = -Infinity;
  const PV = new THREE.Vector3();
  function petAssist(m) {
    const pet = avatar.pet;
    if (!pet?.on || !m?.cfg || m.hero || m.dead || m.friendly || (m.cfg.dummy !== true && !hooks.petHit)) return; // (no judge here: no pet blows)
    const t = now();
    if (t - petAt < PET.cooldownMs || Math.hypot(m.x - P.x, m.z - P.z) > PET.reach) return;
    const judge = hooks.petHit ?? (() => ({ dmg: petDamage("pve", m.cfg.hp) }));
    petAt = t;
    Promise.resolve()
      .then(() => judge(m))
      .then((r) => {
        if (!r?.dmg) {
          if (r?.why && !r.wait) petAt = t + 60_000; // (no pet on this Sendling as the server sees it: ask again in a minute)
          return;
        }
        if (m.dead) return;
        const aim = (out) => out.set(m.x, (m.y || 0) + Math.min(1.1, tagY(m) * 0.45), m.z);
        if (!pet.attack(aim, () => petStrike(m, r.dmg))) petStrike(m, r.dmg);
      })
      .catch(() => {});
  }
  /** A pet's blow on a monster (the server's damage), never its last point; it counts as yours toward the kill's XP. */
  function petStrike(m, dmg) {
    if (m.dead) return 0;
    const d = petBlow(m.hp, dmg);
    if (d <= 0) return 0;
    if (m.asleep) (m.asleep = false), m.ai && (m.ai.s = "chase");
    m.hp -= d;
    if (m.dmgLog) m.dmgLog.melee += d; // (so a kill's XP is what it would be without a pet: never more)
    m.flash = 0.09;
    if (avatar.pet?.at(PV)) {
      const dx = m.x - PV.x, dz = m.z - PV.z, l = Math.hypot(dx, dz) || 1;
      shove(m, dx / l, dz / l, 5, 1);
    }
    floatText(m.x, tagY(m), m.z, `🐾 ${d}`, "#c8ff2e", "");
    burst(m.x, 0.9 + (m.y || 0), m.z, "#c8ff2e", 6);
    sfx("hit", 0.35, foeAt(m), false);
    return d;
  }
  /** Another player's pet's blow on you (the server sent it): from your health, never its last point. */
  function petHurt(dmg) {
    if (fainted) return 0;
    const d = petBlow(f.hp, dmg);
    if (d <= 0) return 0;
    f.hp -= d;
    H.hurt(d / stats.hp);
    shake(0.06);
    floatText(P.x, 1.5, P.z, `-${d} 🐾`, "#ff6b6b");
    sfx("hurt", 0.3);
    return d;
  }

  // --- faint and revive --------------------------------------------------------------------------------------------------
  function downed(on) {
    fainted = on;
    player.state.frozen = on;
    if (on) {
      setLock(null);
      sweeps.length = 0;
      hold.on = false;
      guardDown();
      player.vel.set(0, 0, 0);
      avatar.downed?.(true);
      anim.code = FIGHT_ANIM.down;
      anim.until = Infinity;
    } else {
      avatar.downed?.(false);
      anim.code = 0;
      anim.until = 0;
    }
  }
  function revive(x, z, y) {
    const gy = y ?? space.groundAt(x, z, 50);
    player.state.frozen = false;
    player.place(x, gy + 0.6, z, player.yaw);
    f.hp = stats.hp;
    f.inv = 2;
    f.posture.v = 0;
    downed(false);
    falling = false;
    bus.emit("teleport", { reason: "respawn", p: player.pos });
  }
  function faint(by) {
    if (falling || fainted) return;
    if (land.death) return land.death.fall({ by }); // the Sendlands: down where you stand, a grave, the Shrine of Return
    if (hooks.faint) return hooks.faint({ by });
    falling = true;
    downed(true);
    floatText(P.x, 2, P.z, "You fainted…", "#ffffff");
    sfx("ko");
    stat.faints++;
    setTimeout(() => {
      if (disposed) return;
      const at = space.respawn?.() ?? player.safe;
      revive(at.x, at.z, at.y);
    }, 2600);
  }

  // --- input: controls.js's fight queue (keys J K L Q F, the mouse, the touch kit's buttons, a gamepad) ----------------
  controls.enableCombat?.(true);
  function drain() {
    const q = controls.state.fight?.queue;
    if (!q?.length) return;
    for (const e of q.splice(0)) {
      if (e.act === "swingDown") swingDown(e.src);
      else if (e.act === "swingUp") swingUp(e.src);
      else if (e.act === "swingCancel") hold.cancelled = hold.src === e.src || hold.cancelled;
      else if (e.act === "cast") cast();
      else if (e.act === "roll") roll(0);
      else if (e.act === "guardDown") guardUp();
      else if (e.act === "guardUp") guardDown();
      else if (e.act === "lock") toggleLock();
    }
  }

  // --- the frame ---------------------------------------------------------------------------------------------------------
  const stat = { swings: 0, charges: 0, skills: 0, casts: 0, hits: 0, splats: 0, kills: 0, rolls: 0, dodges: 0, perfectDodges: 0, parries: 0, hurts: 0, faints: 0, last: null };
  let disposed = false, regenAcc = 0;
  function update(dt, t, reducedMotion = false) {
    if (disposed) return;
    const n = now();
    drain();
    attackCd = Math.max(0, attackCd - dt);
    castCd = Math.max(0, castCd - dt);
    f.inv = Math.max(0, f.inv - dt);
    f.roll.t = Math.max(0, f.roll.t - dt);
    f.roll.cool = Math.max(0, f.roll.cool - dt);
    hitStop = Math.max(0, hitStop - dt);
    if (player.grounded) airSwings = 0;
    // a press kept from just before the swing was ready
    if (f.combo.queued && attackCd <= 0 && n - f.combo.queued < 250) swing();
    if (pendingCast && n >= pendingCast.at) (pendingCast = null), release();
    regen(f, dt, n, { staminaPct: tal("staminaRegenPct"), manaPct: tal("manaRegenPct"), manaMul: space.safe?.(P.x, P.z) ? 2 : 1 });
    if (!fainted && f.hp < stats.hp && n - f.lastHitAt > TUNE.regenDelay * 1000) {
      regenAcc += dt * stats.hp * (TUNE.regenPct / 100) * (space.safe?.(P.x, P.z) ? 3 : 1);
      if (regenAcc >= 1) (f.hp = Math.min(stats.hp, f.hp + Math.floor(regenAcc))), (regenAcc -= Math.floor(regenAcc));
    }
    f.posture.v = CM.postureTick(f.posture.v, (n - f.posture.at) / 1000, dt);
    // a blow's push (and a foe's roar's): along the ground, out of walls
    if (fainted || player.state.frozen) pkb.t = 0; // (down or held: the last blow's push ends there, not when you're up again)
    if (pkb.t > 0) {
      pkb.t -= dt;
      const pos = player.pos;
      const ox = pos.x, oz = pos.z;
      pos.x += pkb.x * dt;
      pos.z += pkb.z * dt;
      meta.colliders.push(pos, 0.42, pos.y + 0.05, pos.y + 1.7);
      if (!(meta.colliders.ground(pos.x, pos.z, pos.y + 0.6, 0.6) > pos.y - 2)) (pos.x = ox), (pos.z = oz); // never off an edge
    }
    updateSweeps(dt);
    if (ribbons && !byArm()) for (const r of ribbons) r.step(dt, null, arms.trail);
    const wdt = dt * worldScale(f, n);
    shots.update(dt, t);
    land.foes?.update?.(wdt, n);
    foes.update(dt, n, wdt, t);
    land.death?.update?.(dt, n);
    updateLock(dt, t);
    // the charge ring; a full charge's spark
    const ch = charging(n);
    const lv = ch ? CM.chargeLevel(n - hold.at) : 0;
    H.charge(ch, P.x, P.y, P.z, lv);
    if (ch) SEE.hum?.("charge", 0.25 + 0.6 * lv, true);
    if (ch && lv >= 1 && !hold.full) (hold.full = true), burst(P.x, 1, P.z, "#ffe14a", 10), sfx("lock");
    avatar.charging?.(ch ? lv : 0);
    if (aiming()) controls.setAimHot?.(Boolean(crossTarget(20).foe));
    H.slow(slowmo(f, n));
    H.vitals({ hp: f.hp, maxHp: stats.hp, stamina: f.stamina, mana: f.mana, posture: f.posture.v, postureMax: postureMaxMe(), stunned: stunned(f, n), endless: endlessMana() });
    H.update(dt);
    // what others see: a move's code while it lasts, the guard while it's up
    const g = guarding(f, n) && !fainted;
    player.state.fight = n < anim.until ? anim.code : g ? FIGHT_ANIM.guard : 0;
    if (!g && f.guard.held === false && avatar.isGuarding?.()) avatar.guarding?.(false);
    void reducedMotion;
  }
  let raf = 0, last = 0;
  function selfFrame(ts) {
    raf = requestAnimationFrame(selfFrame);
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 1 / 60;
    last = ts;
    if (!meta.flags.running || Menu.isOpen() || panelIsOpen()) return;
    update(dt, ts / 1000, reduced());
  }
  if (selfDrive) raf = requestAnimationFrame(selfFrame);

  // --- the realm's ctx, for realm/citadel/monsters.js and death.js -----------------------------------------------------
  const ctx = {
    THREE,
    scene,
    camera,
    P,
    monsters,
    MONSTERS: MON,
    PHONE,
    SIGNED: signed,
    ME: me,
    hero: () => ({ hurt() {} }),
    stats: () => stats,
    hp: () => f.hp,
    setHp: (v) => (f.hp = clamp(v, 0, stats.hp)),
    mana: () => f.mana,
    setMana: (v) => (f.mana = clamp(v, 0, TUNE.mana)),
    stamina: () => f.stamina,
    fainted: () => fainted,
    modalOpen: () => Menu.isOpen() || panelIsOpen() || controls.held,
    toScreen,
    groundAt: (x, z, y = 2) => space.groundAt(x, z, y),
    free: (x, z) => space.free(x, z, 0.3),
    inSafe: (x, z) => Boolean(space.safe?.(x, z)),
    spawnMonster: (entry) => foes.spawn(entry),
    killMonster,
    hitMonster,
    floatText,
    toast,
    chatLine,
    burst,
    sfx,
    updateHud() {},
    faint: () => faint(),
    tp: (x, z) => player.place(x, space.groundAt(x, z, 50) + 0.6, z, player.yaw),
  };
  ctx.combat = {
    CM,
    rules: RULES,
    talents: TAL,
    history,
    historySeq: () => historySeq,
    net: NET,
    noise: () => 0, // the world state's (the Sendlands' systems set these): a region's Noise, a boss the server has down
    bossDown: () => false,
    strike,
    petStrike,
    petHurt,
    shove,
    splat: splatFoe,
    hitMonster,
    drop: (m) => foes.drop(m),
    monsterFree: (m, x, z) => foes.monsterFree(m, x, z),
    smoked: () => Boolean(hooks.smoked?.()),
    parrying,
    shootAt,
    postureMax: postureMaxOf,
    roll: () => ({ active: rolling(f, now()), at: f.roll.at, until: f.roll.until }),
    playerVel: () => ({ x: player.vel.x, z: player.vel.z }),
    shake,
    shovePlayer: (ux, uz, sp) => ((pkb.x = ux * sp), (pkb.z = uz * sp), (pkb.t = 0.2)),
    reportKill(m) {
      if (!signed) return;
      const x = m.x, z = m.z;
      NET.kill(m.type, x, z, m.dmgLog).then(
        (r) => {
          let y = 1.9;
          for (const [k, n] of Object.entries(r.xp || {})) if (n > 0) floatText(x, y, z, `+${n} ${k[0].toUpperCase()}${k.slice(1)} XP`, "#ffe066"), (y += 0.4);
          for (const [k, n] of Object.entries(r.items || {})) if (n > 0) floatText(x, y, z, `+${n} ${k.replace(/_/g, " ")}`, "#c8ff2e"), (y += 0.4);
          dispatchEvent(new CustomEvent("citadel:act", { detail: { act: "kill", monster: m.type, result: r } }));
        },
        (e) => e.status !== 429 && chatLine("", `That kill was not counted: ${e.message}`),
      );
    },
    downed,
    revive,
    baseStats: () => ({ ...BASE }),
    setStats(s) {
      for (const k of ["hp", "atk", "def", "mag"]) if (Number.isFinite(s[k])) stats[k] = s[k];
      f.hp = Math.min(f.hp, stats.hp);
    },
    state: () => ({ posture: f.posture.v, stunned: stunned(f, now()), slowmo: slowmo(f, now()), riposte: Boolean(riposte.m) && now() < riposte.until, charging: charging(), skill: arms.skill, skillLeft: skillLeft() }),
  };

  // --- the hook ------------------------------------------------------------------------------------------------------------
  const hook = {
    ctx,
    combat: ctx.combat,
    foes,
    shots,
    hud: H,
    fighter: f,
    stats,
    update,
    wield,
    get arms() {
      return arms;
    },
    get lock() {
      return lockOn;
    },
    /** What the crosshair is on (the aiming views), or null in the free view: { x, y, z, foe, t }. */
    crosshair: (range = 30) => (aiming() ? { ...crossTarget(range) } : null),
    get fainted() {
      return fainted;
    },
    /** The Sendlands' foes and falls on this host (their catalogue: /meta/citadel-catalogue.json). */
    async startLand(cat) {
      Object.assign(RULES, cat.rules?.combat ?? {});
      const [{ catalogueMonsters, startFoes }, { startDeath }] = await Promise.all([import("../../../realm/citadel/monsters.js"), import("../../../realm/citadel/death.js")]);
      Object.assign(MON, catalogueMonsters(cat));
      land.foes = startFoes(ctx, cat);
      land.death = startDeath(ctx, cat);
      Object.assign(ctx.combat, { foes: land.foes, death: land.death, graves: land.death.graves });
      return land;
    },
    /** The land's systems ({ onKill }) once they start (realm/citadel/index.js start(ctx)). */
    attach(o) {
      Object.assign(land, o);
    },
    /** The fight's moves, for tests and other modules. */
    fight: { swing, swingDown, swingUp, chargeAttack, cast, roll, guardUp, guardDown, lock: toggleLock, setLock, strike, hitMonster, shove, splat: splatFoe, faint, revive, rules: RULES, talents: TAL, history, release },
    /** What the fight is doing (tests). */
    state: () => ({
      hp: f.hp,
      maxHp: stats.hp,
      stamina: Math.round(f.stamina),
      mana: Math.round(f.mana),
      posture: Math.round(f.posture.v),
      stunned: stunned(f, now()),
      rolling: rolling(f, now()),
      guarding: guarding(f, now()),
      slowmo: slowmo(f, now()),
      worldScale: worldScale(f, now()),
      riposte: Boolean(riposte.m) && now() < riposte.until,
      lock: lockOn ? lockOn.type ?? lockOn.id : null,
      combo: f.combo.n,
      sweeps: sweeps.length,
      shots: shots.live.length,
      charging: charging(),
      fainted,
      anim: player.state.fight || 0,
      ...stat,
    }),
    dispose() {
      free();
      disposed = true;
      cancelAnimationFrame(raf);
      offDodge?.();
      if (SEE.fight === byHands) SEE.fight = null;
      for (const r of ribbons ?? []) r.dispose();
      controls.enableCombat?.(false);
      foes.clear();
      shots.clear();
      H.dispose();
      avatar.unhang("fight");
      avatar.unhang("fightL");
      avatar.setWielding?.(false);
      player.state.fight = 0;
      layer?.classList.remove("cb-on");
      if (meta.combat === hook) meta.combat = null;
    },
  };
  meta.combat = hook;
  return hook;
}
