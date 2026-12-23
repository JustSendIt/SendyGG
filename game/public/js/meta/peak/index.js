// The Send Spire (UNIVERSE.md §4 "The Send Spire"): a new peak in the gap between Send Summit's and Neon Bowl's caps, to
// rock climb and BASE jump, and the ball of fire a fall from space comes down in.
// - The peak (site.js, drawn by scene.js) is ground: you walk its scree, its ledges and its summit, its walls stop you,
//   the camera stays out of it (colliders.ground / push / ray), and it's the mountains' ground under you for space.js
//   (meta.mountainAt). The BASE prow is a box. On the minimap: its footprint, its ▲ and the landing zone.
// - Climbing (climb.js; player.hooks.climb): E at a route's foot (or its next pitch's, on a ledge) puts you on the wall;
//   the aim, the reach (a dyno when held), feet, chalk, rest and let go drive the climber; your Sendling faces the rock,
//   each limb pointed at its hold, in a harness, shoes, a helmet and a chalk bag (gear.js). Lead (you clip every bolt) or
//   free solo; a send (to the route's top) is kept in this browser.
// - BASE (freefall.js, canopy.js): E on the prow's tip jumps (Shift: running). Freefall in the box or tracking (a
//   wingsuit glides), the pull when you choose (Space), the pilot chute, bridle and inflation, an off-heading opening,
//   then the canopy: toggles, brakes, the flare. A late pull, the wall, or a hard landing is a crash. Others see your
//   codes (80–85: climb, dyno, freefall, track, canopy, crash; game/meta/peak.mjs turns them into the board of the lowest
//   safe pulls for Send IDs).
// - Re-entry (reentry.js; player.hooks.fall): a fall from space (begun over 250 m above the ground) comes down at up to
//   72 m/s, in a ball of fire that grows with speed and height, until the air near the ground and the flame's brake
//   take you down to the float as always. Everyone near sees anyone streaking down so.
//
//   const pk = installPeak({ meta, hud, layer, M, groundAt, stopSki });  pk.update(dt, t, reduced) every frame (ski/index.js);  window.metaPeak (tests)
import * as THREE from "three";
import { TUNE } from "../player.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import { toast } from "../../ui.js";
import { celebrate } from "../../engine/celebrate.js";
import { rhApi } from "../../sendrh/rh.js";
import { HAUL_U, PEAK_ANIM, SPIRE, spireOf } from "./site.js";
import { CLIMB, createClimber, dynoIdeal, limbPlaces, stepClimb } from "./climb.js";
import { REENTRY, createJumper, heatOf, minOpenAlt, reentrySpeed, stepFreefall } from "./freefall.js";
import { CANOPY, createCanopy, stepCanopy, touchdown } from "./canopy.js";
import { buildSpire } from "./scene.js";
import { createPeakGear } from "./gear.js";
import { createReentry, createNoiseLoop } from "./reentry.js";
import { createPeakHud } from "./hud.js";
import { takes } from "../bindings.js";
import { busyWhile } from "../../engine/rejoin.js";
import { createWait } from "../wait.js";
import { expose } from "../../testhooks.js";
import { pin as clamp } from "../../helpers.js";

export { PEAK_ANIM };
const STORE = "meta.peak";
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {};
  } catch {
    return {};
  }
};

export function installPeak({ meta, hud = null, layer = null, M, groundAt, stopSki = () => {} }) {
  const { player, colliders, bus, avatar, interact, scene } = meta;
  const S = spireOf(...M.center);
  const [C0, C1] = S.center;
  const pos = player.pos, vel = player.vel, ps = player.state;
  const sc = buildSpire({ scene, S, groundAt });
  // the ground a BASE jumper's altimeter reads (the field, or the sea's surface), and what's really under you (that, or
  // the spire's rock: its ledges and its summit)
  const fieldAt = (x, z) => Math.max(0, groundAt(x, z));
  const groundBelow = (x, z) => Math.max(fieldAt(x, z), S.near(x, z) ? S.heightAt(x, z) : -Infinity);
  const L = load();
  L.save = () => {
    try {
      const { save, ...rest } = L;
      localStorage.setItem(STORE, JSON.stringify(rest));
    } catch {}
  };
  L.suit ??= "track";

  // --- ground: the scree, the ledges, the summit; its walls; the camera out of it ----------------------------------------
  const ground0 = colliders.ground, push0 = colliders.push, ray0 = colliders.ray;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = ground0(x, z, footY, step, roofs);
    if (!S.near(x, z)) return g;
    const h = S.heightAt(x, z);
    return h > g && h <= footY + step ? h : g; // (over your feet it's a wall: push's)
  };
  colliders.push = (p, r, footY, headY, step = 0.55) => {
    let hit = push0(p, r, footY, headY, step);
    if (!S.near(p.x, p.z, r + 1)) return hit;
    const rho = S.rhoAt(p.x, p.z, footY + step), dx = p.x - C0, dz = p.z - C1, d = Math.hypot(dx, dz);
    if (rho > 0 && d < rho + r && d > 1e-6) {
      const k = (rho + r - d) / d;
      p.x += dx * k;
      p.z += dz * k;
      if (p === pos) {
        const vn = (vel.x * dx + vel.z * dz) / d;
        if (vn < 0) (vel.x -= (dx / d) * vn), (vel.z -= (dz / d) * vn);
      }
      hit = true;
    }
    return hit;
  };
  colliders.ray = (o, d, maxT) => {
    const best = ray0(o, d, maxT);
    const end = Math.min(best, maxT);
    if (!S.near(o.x, o.z, end + 2)) return best;
    for (let t = 0.5; t < end; t += 0.5) {
      const x = o.x + d.x * t, z = o.z + d.z * t;
      if (S.near(x, z) && o.y + d.y * t < S.heightAt(x, z) + 0.3) return Math.max(0.3, t - 0.5);
    }
    return best;
  };
  const prow = colliders.box({ ...S.exit.box, walk: true, wall: true, tag: "spire:prow" });
  const mtn0 = meta.mountainAt;
  meta.mountainAt = (x, z) => Math.max(mtn0?.(x, z) ?? 0, S.near(x, z) ? Math.max(0, S.heightAt(x, z)) : 0);

  // --- the HUD, the sheet, the Menu --------------------------------------------------------------------------------------
  const isTouch = () => Boolean(meta.controls?.state?.touch || navigator.maxTouchPoints > 0 || matchMedia?.("(pointer: coarse)").matches);
  const routes = { list: () => S.routes, start: (id) => toRoute(id) };
  const ui = createPeakHud({ layer: layer ?? document.body, onRoute: routes, onExit: () => toExit(), onSuit: (s) => ((L.suit = s), L.save()), board, local: () => L, isTouch });
  Menu.register("spire", { open: () => ui.openSheet(), label: "Send Spire", sub: "Rock climbing and BASE jumping on a new granite peak" });
  async function board() {
    return rhApi("meta/peak").catch(() => null);
  }

  // --- the gear on you ---------------------------------------------------------------------------------------------------
  const gear = createPeakGear(avatar);

  // --- where you go: a route's foot (or a pitch's), the exit, the landing zone -----------------------------------------
  function warp(x, y, z, yaw) {
    stopSki(); // (skis, a chair or a cabin off first: you arrive on foot)
    meta.fx?.warp?.(pos.x, pos.y, pos.z, "#9ee81f");
    meta.snapTo([x, y, z], yaw);
    meta.cam.snap(player);
    meta.cam.face?.(yaw + Math.PI);
    meta.fx?.warp?.(x, y, z, "#9ee81f");
    Chip.play("warp");
    bus.emit("teleport", { reason: "warp", p: pos, region: "ski" });
  }
  const outFrom = (u, y, w) => {
    const p = S.facePoint(u, y);
    return { x: p.x + S.n[0] * w, y, z: p.z + S.n[1] * w };
  };
  const wallYaw = Math.atan2(-S.n[0], -S.n[1]); // (facing the rock)
  function toRoute(id) {
    const R = S.routeById(id);
    if (!R) return;
    if (mode !== "off") stopAll();
    const p = outFrom(R.line(R.y0), R.y0, 1.6);
    warp(p.x, R.y0, p.z, wallYaw);
  }
  function toExit() {
    if (mode !== "off") stopAll();
    const p = S.summitSpot;
    warp(p.x, S.top, p.z, S.exit.yaw);
  }

  // --- interactions: each pitch's foot, the base kiosk (the sheet), the haul line both ways, the exit -------------------
  const offs = [];
  for (const R of S.routes) {
    const starts = [R.y0, ...S.ledges.filter((Lg) => Lg.y > R.y0 + 1 && Lg.y < R.y1 - 1).map((Lg) => Lg.y)];
    starts.forEach((y0, k) => {
      const at = outFrom(R.line(y0), y0, 0.9);
      offs.push(interact.add({ id: `spire:${R.id}:${k}`, at, radius: 2.4, verb: "Climb", label: `🧗 ${R.name} ${R.grade}${starts.length > 1 ? ` · pitch ${k + 1}/${starts.length}` : ""}`, priority: 1.5, enabled: () => mode === "off" && !ps.flying, onInteract: () => startClimb(R, y0) }));
    });
  }
  const kioskAt = (o) => ({ x: o.position.x, y: o.position.y, z: o.position.z });
  offs.push(interact.add({ id: "spire:kiosk", at: kioskAt(sc.signs.base), radius: 3, verb: "Open", label: "🧗 Send Spire routes", priority: 1, enabled: () => mode === "off", onInteract: () => ui.openSheet("routes") }));
  offs.push(interact.add({ id: "spire:haul-up", at: outFrom(HAUL_U, S.base, 1.4), radius: 2.6, verb: "Haul up", label: "🪢 Haul line to the summit", priority: 1.2, enabled: () => mode === "off", onInteract: () => toExit() }));
  offs.push(interact.add({ id: "spire:haul-down", at: { x: S.summitSpot.x - S.t[0] * 3 + S.n[0] * 4, y: S.top, z: S.summitSpot.z - S.t[1] * 3 + S.n[1] * 4 }, radius: 3, verb: "Haul down", label: "🪢 Haul line to the base", priority: 0.8, enabled: () => mode === "off", onInteract: () => toRoute("diamond-crack") }));
  offs.push(interact.add({ id: "spire:summit-kiosk", at: kioskAt(sc.signs.summit), radius: 3, verb: "Open", label: "🪂 BASE gear and board", priority: 1, enabled: () => mode === "off", onInteract: () => ui.openSheet("base") }));
  offs.push(interact.add({ id: "spire:exit", at: S.exit.stand, radius: 2.3, verb: "BASE jump", label: "🪂 Send Spire exit", priority: 3, enabled: () => mode === "off" && !ps.flying && pos.y > S.top - 0.5, onInteract: () => startBase() }));

  // --- modes ---------------------------------------------------------------------------------------------------------------
  let mode = "off"; // off | climb | base | canopy | crash
  let C = null, wall = null, route = null, pitch = { y0: 0, k: 1, n: 1 }, climbT = 0;
  let J = null, K = null, base = null, crash = null;
  const wind = createNoiseLoop(), flutter = createNoiseLoop();
  // your own keys while on the wall: rest, let go, feet; a gamepad's LB, Y and B (the world's controls roll a ride with Z
  // and X and send the gamepad's Y to your objective: on the wall the wall claims them, meta/bindings.js "climb")
  const keys = { rest: false, letGo: false, feet: false };
  const typing = (t) => Boolean(t?.closest?.("input, textarea, select, [contenteditable]"));
  const onKey = (e) => {
    if (mode === "off" || typing(e.target)) return;
    const down = e.type === "keydown";
    if (e.code === "KeyZ") keys.rest = down; // (R is the world's record key)
    else if ((e.code === "KeyX" || e.code === "KeyC") && down && !e.repeat) keys.letGo = true;
    else if (e.code === "ShiftLeft" || e.code === "ShiftRight") keys.feet = down;
  };
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  const offClaim = meta.controls?.claim?.("climb", takes("climb"), () => mode === "climb") ?? (() => {});
  const pad = { b: false };
  function padRead() {
    const g = navigator.getGamepads?.()?.find((p) => p && p.connected);
    if (!g) return { feet: false, rest: false, letGo: false };
    const b = Boolean(g.buttons[1]?.pressed), edge = b && !pad.b;
    pad.b = b;
    return { feet: Boolean(g.buttons[4]?.pressed), rest: Boolean(g.buttons[3]?.pressed), letGo: edge };
  }
  let descendWas = false;

  function stopAll() {
    mode = "off";
    C = J = K = base = crash = null;
    ps.ride = 0;
    gear.show({});
    gear.canopy({});
    sc.target(null);
    ui.set("off");
    wind.set(0);
    flutter.set(0);
    avatar.root.rotation.x = avatar.root.rotation.z = 0;
    avatar.root.rotation.order = "XYZ";
  }

  // --- climbing ------------------------------------------------------------------------------------------------------------
  const floorAt = (u, y) => S.floorAt(u, y - 0.85);
  function startClimb(R, y0) {
    stopSki();
    route = R;
    const ends = [...S.ledges.map((Lg) => Lg.y), R.y1].filter((y) => y > y0 + 1 && y <= R.y1 + 0.01);
    const starts = [R.y0, ...S.ledges.filter((Lg) => Lg.y > R.y0 + 1 && Lg.y < R.y1 - 1).map((Lg) => Lg.y)];
    pitch = { y0, y1: Math.min(...ends), k: starts.indexOf(y0) + 1 || 1, n: starts.length };
    wall = { holds: R.holds, bolts: R.bolts, belay: { u: R.line(y0), y: y0 }, steepAt: (u, y) => S.steepAt(u, y), floorAt };
    C = createClimber(wall, { u: R.line(y0), y: y0, rope: L.rope !== false, autoFeet: L.autoFeet !== false });
    mode = "climb";
    climbT = 0;
    gear.show({ climb: true });
    ui.set("climb");
    ui.pop(`🧗 ${R.name} ${R.grade}${pitch.n > 1 ? ` · pitch ${pitch.k}/${pitch.n}` : ""} · ${C.rope ? "on lead" : "free solo"}`, "", 2600);
    keys.letGo = false;
  }
  const P3 = { x: 0, y: 0, z: 0 }, N3 = { x: 0, y: 0, z: 0 };
  const limbW = { lh: new THREE.Vector3(), rh: new THREE.Vector3(), lf: new THREE.Vector3(), rf: new THREE.Vector3() };
  const LP = {};
  const camRight = new THREE.Vector3();
  function climbHook(dt, input) {
    climbT += dt;
    const pd = padRead(), T = ui.touch;
    // the aim: up is up the wall; across follows the camera's right (seen from either side)
    camRight.setFromMatrixColumn(meta.camera.matrixWorld, 0);
    const sgn = camRight.x * S.t[0] + camRight.z * S.t[1] >= 0 ? 1 : -1;
    const descendEdge = input.descendHeld && !descendWas;
    descendWas = Boolean(input.descendHeld);
    const inp = {
      aim: { x: (input.move?.x ?? 0) * sgn, y: input.move?.y ?? 0 },
      press: input.jump,
      held: input.jumpHeld,
      feet: keys.feet || pd.feet || T.feet,
      chalk: input.interact || T.chalk,
      rest: keys.rest || pd.rest || T.rest,
      letGo: keys.letGo || pd.letGo || T.letGo || descendEdge,
    };
    keys.letGo = T.letGo = T.chalk = false;
    // near the floor, letting go just steps off
    if (inp.letGo && C.phase === "on" && C.hips.y - 0.9 - floorAt(C.hips.u, C.hips.y) < 0.5) return endClimb("step off");
    const ev = stepClimb(C, dt, inp, wall);
    for (const e of ev) {
      if (e === "grab") Chip.play("pkGrab");
      else if (e === "clip") Chip.play("pkClip");
      else if (e === "chalk") Chip.play("pkChalk");
      else if (e === "slip") Chip.play("pkSlip"), ui.pop("✋ A hand slips: you're pumped", "bad", 1600);
      else if (e === "dyno") Chip.play("dodge");
      else if (e === "catch") Chip.play("pkCatch"), ui.pop("💥 Stuck the dyno!", "gold", 1400);
      else if (e === "fall") ui.pop(C.rope ? "Falling! (the rope's got you)" : "Falling!", "bad", 1500);
      else if (e === "caught") Chip.play("pkCatch");
      else if (e === "pumped") ui.pop("🔥 Pumped out", "bad", 1200);
    }
    // your place: the hips off the wall, your feet under them, facing the rock
    const hu = C.hips.u, hy = C.hips.y;
    S.facePoint(hu, hy, P3);
    const off = C.phase === "fall" || C.phase === "hang" || C.phase === "lower" ? 0.55 : 0.36;
    const nx = P3.x + S.n[0] * off, nz = P3.z + S.n[1] * off, ny = hy - 0.9;
    vel.set((nx - pos.x) / dt, (ny - pos.y) / dt, (nz - pos.z) / dt);
    pos.set(nx, ny, nz);
    ps.yaw = wallYaw;
    ps.grounded = true;
    ps.flying = ps.floating = false;
    ps.speed = 0;
    ps.ride = C.phase === "dyno" || C.phase === "fall" ? PEAK_ANIM.dyno : PEAK_ANIM.climb;
    const done = C.phase === "top" ? "top" : C.phase === "off" ? (C.landV != null ? "landed" : "lowered") : null;
    if (done) endClimb(done);
    return true;
  }
  function endClimb(why) {
    const R = route, c = C;
    const top = why === "top" ? c.lip?.y ?? c.hips.y : null;
    const y = top ?? floorAt(c.hips.u, c.hips.y);
    // standing: on the ledge you topped out on (a step back from its lip), on the summit, or on the floor you came down to
    const atTop = top != null && Math.abs(top - S.top) < 1;
    const p = atTop ? outFrom(c.hips.u, S.top, -2.2) : outFrom(c.hips.u, y + 0.3, top != null ? 0.9 : 0.8);
    stopAll();
    player.place(p.x, y + 0.02, p.z, atTop ? S.exit.yaw : wallYaw + Math.PI);
    if (why === "top") {
      const finished = Math.abs(top - R.y1) < 1;
      if (finished) {
        const clean = c.falls === 0, rec = (L.sends ??= {})[R.id];
        if (!rec || climbT * 1000 < rec.ms || (clean && !rec.clean)) L.sends[R.id] = { ms: Math.round(climbT * 1000), clean, solo: !c.rope, at: Date.now() };
        L.save();
        Chip.play("pkSent");
        ui.pop(`🏆 Sent! ${R.name} ${R.grade}${clean ? (c.rope ? " · clean" : " · free solo!") : ` · ${c.falls} fall${c.falls > 1 ? "s" : ""}`} · ${Math.round(climbT)} s`, "gold", 4200);
        if (atTop) setTimeout(() => toast("🪂 You're on the summit: walk out onto the prow and press E to BASE jump", { ms: 4200 }), 2500);
        // Sendy's moment (engine/celebrate.js): you are standing on a ledge with the climb done, so the summit is a cut scene
        celebrate(atTop ? { kind: "summit", tier: "big", title: "You made the top!", sub: `${R.name} ${R.grade}${clean ? (c.rope ? " · clean" : " · free solo") : ""} · ${Math.round(climbT)} s` } : { kind: "done", title: "Route sent!", sub: `${R.name} ${R.grade}` });
      } else ui.pop(`✅ Pitch ${pitch.k} done: on ${S.ledgeAt(top, c.hips.u)?.name ?? "the ledge"}. E at the wall to climb on`, "", 3800);
    } else if (why === "landed") {
      const v = c.landV ?? 0;
      if (v > 9) return startCrash(`💥 A ${Math.round((v * v) / 19.6)} m fall onto the rock. Free solo is unforgiving`, { x: p.x, y, z: p.z });
      if (v > 5.5) ui.pop("Ouch: a hard landing on the ledge", "bad");
    } else if (why === "lowered") ui.pop("Lowered off", "", 1500);
  }

  // --- BASE: freefall, the opening, the canopy ------------------------------------------------------------------------------
  function startBase() {
    if (mode !== "off") return;
    stopSki();
    const run = Boolean(meta.controls?.state?.run || keys.feet);
    const tip = S.exit.tip;
    J = createJumper({ x: tip.x - S.exit.dir[0] * 0.2, y: S.top + 0.05, z: tip.z - S.exit.dir[1] * 0.2, heading: S.exit.yaw, suit: L.suit, run });
    base = { exitAt: performance.now(), pullAgl: null, pullDelay: null, suit: L.suit, minAgl: Infinity };
    mode = "base";
    gear.show({ base: true, wingsuit: L.suit === "wingsuit" });
    ui.set("base");
    ui.pop(run ? "🪂 Running exit: go!" : "🪂 Exit: 3… 2… 1… see ya", "", 1500);
    avatar.root.rotation.order = "YXZ";
  }
  const lzDir = new THREE.Vector3();
  function baseHook(dt, input) {
    const mv = input.move ?? { x: 0, y: 0 };
    const ev = stepFreefall(J, dt, { track: mv.y > 0.3 ? 1 : mv.y < -0.3 ? -1 : 0, turn: -mv.x, pull: input.jump && J.phase === "freefall" });
    const g = groundBelow(J.p.x, J.p.z), agl = J.p.y - fieldAt(J.p.x, J.p.z);
    for (const e of ev)
      if (e === "pull") {
        base.pullAgl = agl;
        base.pullDelay = J.t;
        Chip.play("pkClip");
      } else if (e === "lineStretch") Chip.play("pkOpen");
    pos.set(J.p.x, J.p.y, J.p.z);
    vel.set(J.v.x, J.v.y, J.v.z);
    ps.yaw = J.heading;
    ps.grounded = ps.flying = ps.floating = false;
    ps.ride = J.phase !== "freefall" ? PEAK_ANIM.canopy : J.track > 0.3 ? PEAK_ANIM.track : PEAK_ANIM.freefall;
    const speed = Math.hypot(J.v.x, J.v.y, J.v.z);
    wind.set(0.04 + 0.32 * clamp(speed / 55, 0, 1) ** 2, 300 + 900 * clamp(speed / 55, 0, 1));
    ui.air({ agl, vy: J.v.y, vh: Math.hypot(J.v.x, J.v.z), delay: base.pullDelay ?? J.t, suit: J.suit, phase: J.phase, minAlt: minOpenAlt(Math.max(speed, -J.v.y)) + 25 });
    // into the wall, the prow or the ground before the canopy's open: a crash
    const inRock = S.near(J.p.x, J.p.z) && S.heightAt(J.p.x, J.p.z) > J.p.y + 0.4 && J.t > 0.3;
    if (J.p.y <= g || inRock) {
      pos.y = Math.max(J.p.y, g);
      const wall = inRock && J.p.y > S.base + 3;
      return void startCrash(wall ? "💥 Into the wall. Push off and track away before you pull" : J.phase === "freefall" ? "💥 No pull. The ground came first" : "💥 Too low: the canopy wasn't open yet. Pull higher", { x: pos.x, y: Math.max(J.p.y, g), z: pos.z }, true);
    }
    if (J.phase === "open") {
      K = createCanopy({ x: J.p.x, y: J.p.y, z: J.p.z, heading: J.heading, vx: J.v.x, vy: J.v.y, vz: J.v.z });
      mode = "canopy";
      ui.set("canopy");
      const off = Math.abs((J.offHeading * 180) / Math.PI);
      ui.pop(off > 25 ? `⚠️ Off heading ${off.toFixed(0)}°: steer away from the wall!` : "Canopy open. Fly to the target", off > 25 ? "bad" : "", 2400);
      wind.set(0);
    }
    return true;
  }
  function canopyHook(dt, input) {
    const mv = input.move ?? { x: 0, y: 0 };
    const flare = Boolean(input.jumpHeld), both = flare ? 1 : mv.y < -0.2 ? clamp(-mv.y, 0, 1) : 0;
    const ev = stepCanopy(K, dt, { left: Math.max(both, mv.x < -0.2 ? -mv.x : 0), right: Math.max(both, mv.x > 0.2 ? mv.x : 0) });
    for (const e of ev) if (e === "stall") ui.pop("⚠️ Stalled: let the brakes up!", "bad", 1600);
    const g = groundBelow(K.p.x, K.p.z), agl = K.p.y - g;
    pos.set(K.p.x, Math.max(K.p.y, g), K.p.z);
    vel.set(Math.sin(K.heading) * K.V, -K.W, Math.cos(K.heading) * K.V);
    ps.yaw = K.heading;
    ps.grounded = false;
    ps.ride = PEAK_ANIM.canopy;
    lzDir.set(S.lz.x - K.p.x, 0, S.lz.z - K.p.z);
    const dist = lzDir.length(), bearing = Math.atan2(lzDir.x, lzDir.z) - K.heading;
    flutter.set(0.03 + 0.05 * (K.V / 11), 400);
    ui.canopy({ agl, sink: K.W, speed: K.V, bL: K.bL, bR: K.bR, toLZ: -bearing, dist, flare: agl < 3.2 && agl > 0.3 });
    // a wall strike: the canopy (over you) or you into the rock
    const cy = K.p.y + 1.55 + CANOPY.lines;
    if (S.near(K.p.x, K.p.z, 4) && (S.heightAt(K.p.x, K.p.z) > K.p.y + 0.3 || S.rhoAt(K.p.x, K.p.z, cy) > Math.hypot(K.p.x - C0, K.p.z - C1) - 2.5)) {
      return void startCrash("💥 Object strike: the canopy hit the wall", { x: pos.x, y: g, z: pos.z }, true, true);
    }
    if (agl <= 0) {
      const td = touchdown(K), d = Math.hypot(K.p.x - S.lz.x, K.p.z - S.lz.z);
      if (!td.safe) return void startCrash(td.verdict === "injured" ? `💥 Smashed in at ${td.sink.toFixed(1)} m/s: flare at 2 m` : `💥 A hard landing (${td.sink.toFixed(1)} m/s down): flare at 2 m`, { x: K.p.x, y: g, z: K.p.z }, true);
      landed(td, d, g);
    }
    return true;
  }
  function landed(td, d, g) {
    const pull = base.pullAgl, delay = base.pullDelay;
    const yaw = K.heading;
    stopAll();
    player.place(pos.x, g, pos.z, yaw);
    const onTarget = d < S.lz.r;
    (L.base ??= {}).jumps = (L.base.jumps ?? 0) + 1;
    if (pull != null && (L.base.best == null || pull < L.base.best)) L.base.best = pull;
    L.save();
    Chip.play("pkSent");
    ui.pop(`🪂 ${td.verdict === "stand" ? "Stood it up!" : "Landed (a roll)"} · pull ${pull?.toFixed(0) ?? "?"} m · ${delay?.toFixed(1) ?? "?"} s delay · ${onTarget ? `${d.toFixed(0)} m from the target` : "off the target"}`, "gold", 5200);
  }
  function startCrash(why, at, fromAir = false, strike = false) {
    stopAll();
    mode = "crash";
    crash = { t: 0, why, at, fromAir, strike, vy: strike ? -2 : 0, y: at.y };
    ps.ride = PEAK_ANIM.crash;
    Chip.play("pkCrash");
    ui.pop(why, "bad", 3600);
    avatar.root.rotation.order = "YXZ";
  }
  function crashHook(dt) {
    // a warp while you lie there (the menu, a ring, the moon): you're up wherever it took you, not put back by the wall
    // or the landing zone (and not pinned to the height you crashed at)
    if (crash.at && Math.hypot(pos.x - crash.at.x, pos.z - crash.at.z) > 30) {
      stopAll();
      return false;
    }
    crash.t += dt;
    // a strike: you slide down the wall to its foot (a few seconds), then lie there
    if (crash.strike) {
      crash.vy = Math.max(-30, crash.vy - 9.81 * dt);
      crash.y += crash.vy * dt;
      const g = groundBelow(pos.x, pos.z);
      if (crash.y <= g) (crash.y = g), (crash.strike = false);
      pos.y = crash.y;
    } else pos.y = Math.max(groundBelow(pos.x, pos.z), Math.min(pos.y, crash.at.y + 0.05));
    vel.set(0, 0, 0);
    ps.ride = PEAK_ANIM.crash;
    ps.grounded = true;
    if (crash.t > 3.2 && !crash.strike) {
      const fromAir = crash.fromAir;
      stopAll();
      // back on your feet: at the landing zone's edge after a BASE crash, on the base ledge after a fall from the wall
      if (fromAir) {
        const x = S.lz.x + S.lz.r + 4, z = S.lz.z;
        player.place(x, groundAt(x, z), z, Math.atan2(C0 - x, C1 - z));
      } else player.place(S.baseSpot.x, S.base, S.baseSpot.z, wallYaw);
      toast("Shake it off: you're back on your feet", { ms: 2400 });
    }
    return true;
  }
  // the link drops mid-jump, or the server restarts: you hang where you are till it's back, and it counts (wait.js, meta/keep.mjs)
  const air = () => mode === "base" || mode === "canopy";
  const wait = createWait({ bus, kind: () => (air() ? "solo" : null), lost: () => {} });
  let modeAt = 0;
  offs.push(() => wait.dispose(), bus.on("worldOpen", () => wait.heard()), busyWhile(() => mode !== "off" && performance.now() - modeAt < 15 * 60_000)); // (a climb waits for nobody, and nothing reloads the page under one)
  player.hooks.climb = (dt, input) => {
    if (mode === "climb") return climbHook(dt, input);
    if (air() && wait.still()) {
      vel.set(0, 0, 0);
      input.jump = false;
      return true;
    }
    if (mode === "base") return baseHook(dt, input);
    if (mode === "canopy") return canopyHook(dt, input);
    if (mode === "crash") return crashHook(dt);
    return false;
  };

  // --- a fall from space: faster, in a ball of fire ---------------------------------------------------------------------
  let fallFrom = null; // m over the ground where this fall began (null: standing, flying, swimming…)
  const aglOf = (x, y, z) => {
    const g = meta.mountainAt?.(x, z) ?? 0;
    return y - (Number.isFinite(g) ? Math.max(0, g) : 0);
  };
  player.hooks.fall = (p) => {
    if (mode !== "off" || ps.gravity !== 1 || fallFrom == null || fallFrom < REENTRY.from) return undefined;
    const v = reentrySpeed(aglOf(p.x, p.y, p.z), TUNE.float);
    return Number.isFinite(v) ? Math.min(REENTRY.speed, Math.max(TUNE.float, v)) : undefined; // (a NaN here would be a NaN you)
  };
  const fire = createReentry({ scene });
  // the view while you burn: the camera (following high and levelled out up there) comes in behind your fall and looks
  // down at you, so you see yourself streak down in it; it eases back as the fire fades (after the camera's own update,
  // as the ski resort's lift over a cliff is)
  let reK = 0;
  const camUpdate0 = meta.cam.update, camWant = new THREE.Vector3(), camAt = new THREE.Vector3(), camSide = new THREE.Vector3();
  const camFwd = new THREE.Vector3(), camLook = new THREE.Vector3();
  const finite3 = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  meta.cam.update = (...a) => {
    meta.cam.airborne?.(mode === "base" || mode === "canopy"); // (off the prow: the view goes with you from the first frame)
    camUpdate0.apply(meta.cam, a);
    if (!(reK >= 0.01) || meta.cam.view === "first") return;
    const c = meta.camera.position;
    if (!finite3(c) || !finite3(pos)) return; // (never write a NaN into the camera: one is a black screen)
    camAt.set(pos.x, pos.y + 0.9, pos.z);
    camSide.set(c.x - pos.x, 0, c.z - pos.z);
    if (!(camSide.lengthSq() > 1e-4)) camSide.set(1, 0, 0);
    camSide.normalize();
    // behind the fall (up, when it's too slow to have a way)
    if (finite3(vel) && vel.lengthSq() > 1) camWant.copy(vel).normalize().multiplyScalar(-11);
    else camWant.set(0, 11, 0);
    camWant.addScaledVector(camSide, 7).add(camAt);
    if (!finite3(camWant)) return;
    // the look eases over with the heat too, from where the view was looking to you (no snap as the fire starts or ends)
    const k = Math.min(1, reK);
    meta.camera.getWorldDirection(camFwd);
    camLook.copy(c).addScaledVector(camFwd, c.distanceTo(camAt)).lerp(camAt, k);
    c.lerp(camWant, k);
    if (finite3(camLook)) meta.camera.lookAt(camLook);
  };
  const others = new Map(); // id → { p: Vector3, v: Vector3, rig, code }
  const bodies = [];

  // --- the minimap: its footprint, its ▲, the landing zone ---------------------------------------------------------------
  const foot = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const r = S.rhoAt(C0 + Math.cos(a), C1 + Math.sin(a), S.base + 2);
    foot.push([C0 + Math.cos(a) * r, C1 + Math.sin(a) * r]);
  }
  const offMap = hud?.layers?.add({
    ground(g, v) {
      g.fillStyle = "rgba(150, 140, 130, 0.95)";
      g.strokeStyle = "rgba(30, 20, 50, 0.9)";
      g.lineWidth = Math.max(1, 1.5 * v.dpr);
      g.beginPath();
      foot.forEach(([x, z], i) => (i ? g.lineTo(v.x(x), v.y(z)) : g.moveTo(v.x(x), v.y(z))));
      g.closePath();
      g.fill();
      g.stroke();
      const lx = v.x(S.lz.x), ly = v.y(S.lz.z), r = Math.max(3 * v.dpr, S.lz.r * v.ppm);
      for (const [k, c] of [[1, "#9ee81f"], [0.55, "#f4f7ff"], [0.2, "#ff2bd6"]]) {
        g.fillStyle = c;
        g.beginPath();
        g.arc(lx, ly, r * k, 0, Math.PI * 2);
        g.fill();
      }
    },
    labels(g, v) {
      const x = v.x(C0), y = v.y(C1), s = Math.max(5 * v.dpr, 10 * v.ppm);
      g.fillStyle = "#f4f7ff";
      g.strokeStyle = "rgba(10,6,24,0.9)";
      g.lineWidth = 2 * v.dpr;
      g.beginPath();
      g.moveTo(x, y - s);
      g.lineTo(x + s * 0.8, y + s * 0.6);
      g.lineTo(x - s * 0.8, y + s * 0.6);
      g.closePath();
      g.fill();
      g.stroke();
      if (v.ppm * 120 < 10 * v.dpr) return;
      g.font = v.font;
      g.textAlign = "center";
      g.lineWidth = 3 * v.dpr;
      g.strokeText(`🧗 ${SPIRE.name} ${S.top} m`, x, y - s - 4 * v.dpr);
      g.fillStyle = "#f4f7ff";
      g.fillText(`🧗 ${SPIRE.name} ${S.top} m`, x, y - s - 4 * v.dpr);
    },
  });

  expose("metaPeak", { S, get mode() { return mode; }, get climber() { return C; }, get jumper() { return J; }, get canopy() { return K; }, startClimb: (id, k = 0) => { const R = S.routeById(id); const starts = [R.y0, ...S.ledges.filter((Lg) => Lg.y > R.y0 + 1 && Lg.y < R.y1 - 1).map((Lg) => Lg.y)]; startClimb(R, starts[k] ?? R.y0); }, startBase, toRoute, toExit, openSheet: (t) => ui.openSheet(t), fire, local: L, groundBelow, fieldAt, stopSki });

  // --- every frame (after the avatar's own update) -----------------------------------------------------------------------
  const tmpV = new THREE.Vector3(), up = new THREE.Vector3();
  let wasMode = "off";
  return {
    S,
    update(dt, t, reduced) {
      sc.update(meta.camera, t, reduced);
      ui.tick();
      // your pose and gear for the mode you're in
      const root = avatar.root;
      if (mode === "climb" && C) {
        const tg = C.target;
        sc.target(tg?.h ?? null, tg ? (tg.dyno ? "dyno" : tg.limb[1] === "f" ? "foot" : tg.h.kind === "lip" ? "lip" : "move") : "move");
        limbPlaces(C, LP);
        for (const k of ["lh", "rh", "lf", "rf"]) {
          const [u, y, o] = LP[k];
          S.facePoint(u, y, P3);
          S.faceNormal(u, y, N3);
          limbW[k].set(P3.x + N3.x * (0.06 + o), y, P3.z + N3.z * (0.06 + o));
        }
        gear.poseClimb(limbW);
        const top = route ? pitch.y1 : C.hips.y;
        ui.climb(C, route, { rope: Boolean(C.rope), height: Math.max(0, C.hips.y - 0.9 - route.y0), pitch: pitch.k, pitches: pitch.n, ideal: C.target?.dyno ? dynoIdeal(C.target.jump ?? 0) : null, top });
      } else sc.target(null);
      if (mode === "base" && J) {
        // flat on the air (belly to earth), head down a little in a track; upright as the canopy opens
        root.rotation.order = "YXZ";
        root.rotation.x = (Math.PI / 2) * (1 - J.open) + (J.phase === "freefall" ? 0.25 * Math.max(0, J.track) : 0);
        gear.poseAir(J.track, t);
        gear.canopy({ phase: J.phase === "freefall" ? null : J.phase, open: J.open, v: J.v, t });
      } else if (mode === "canopy" && K) {
        root.rotation.order = "YXZ";
        root.rotation.x = 0;
        root.rotation.z = -K.yawRate * 0.25; // (swung out under it in a turn)
        gear.poseCanopy(K.bL, K.bR);
        gear.canopy({ phase: "open", open: 1, bL: K.bL, bR: K.bR, t });
      } else if (mode === "crash") {
        root.rotation.order = "YXZ";
        root.rotation.x = -Math.PI / 2 * Math.min(1, crash.t * 3); // flat on your back
      }
      if (mode !== wasMode && mode === "off") (root.rotation.x = root.rotation.z = 0), (root.rotation.order = "XYZ");
      if (mode !== wasMode) modeAt = performance.now();
      wait.still(); // (its minute runs out wherever you are)
      wasMode = mode;

      // re-entry: your fall from space (begun over 250 m up), and everyone else's
      const agl = aglOf(pos.x, pos.y, pos.z);
      if (mode !== "off" || player.grounded || player.flying || ps.swim || ps.ski || ps.ride || ps.gravity !== 1) fallFrom = null;
      else if (fallFrom == null) fallFrom = agl;
      bodies.length = 0;
      let myHeat = fallFrom != null && fallFrom >= REENTRY.from && vel.y < 0 ? heatOf(Math.hypot(vel.x, vel.y, vel.z), agl) : 0;
      if (!Number.isFinite(myHeat)) myHeat = 0;
      if (myHeat > 0) bodies.push({ id: "me", p: pos, v: vel, heat: myHeat, mine: true });
      reK += ((myHeat > 0.05 ? Math.min(1, myHeat * 2) : 0) - reK) * Math.min(1, Math.max(0, dt) * 2.5);
      if (!Number.isFinite(reK)) reK = 0;
      // others: their gear while they climb or jump, their fire as they fall out of space (speed from their moves)
      const list = window.metaSocial?.players?.list ?? [];
      const seen = new Set();
      for (const pl of list) {
        const r = pl.e?.root, av = pl.e?.avatar;
        if (!r || !av) continue;
        seen.add(pl.id);
        let o = others.get(pl.id);
        if (!o) others.set(pl.id, (o = { p: r.position.clone(), v: new THREE.Vector3(), rig: null, code: 0 }));
        tmpV.copy(r.position).sub(o.p).divideScalar(Math.max(dt, 1e-3));
        o.v.lerp(tmpV, Math.min(1, dt * 6));
        o.p.copy(r.position);
        const code = pl.e.anim ?? pl.anim ?? pl.e.snaps?.[pl.e.snaps.length - 1]?.anim ?? 0;
        const inPeak = code >= PEAK_ANIM.climb && code <= PEAK_ANIM.crash;
        if (inPeak && !o.rig) o.rig = createPeakGear(av);
        if (o.rig) {
          o.rig.show({ climb: code === PEAK_ANIM.climb || code === PEAK_ANIM.dyno, base: code >= PEAK_ANIM.freefall && code <= PEAK_ANIM.canopy });
          r.rotation.order = "YXZ";
          r.rotation.x = code === PEAK_ANIM.freefall || code === PEAK_ANIM.track ? Math.PI / 2 : code === PEAK_ANIM.crash ? -Math.PI / 2 : 0;
          if (code === PEAK_ANIM.freefall || code === PEAK_ANIM.track) o.rig.poseAir(code === PEAK_ANIM.track ? 1 : 0, t);
          o.rig.canopy(code === PEAK_ANIM.canopy ? { phase: "open", open: 1, t } : {});
          if (code === PEAK_ANIM.canopy) o.rig.poseCanopy(0.1, 0.1);
          if (!inPeak) (o.rig.show({}), (r.rotation.x = 0), (r.rotation.order = "XYZ"));
        }
        o.code = code;
        const oAgl = aglOf(r.position.x, r.position.y, r.position.z), sp = o.v.length();
        if (!inPeak && o.v.y < -REENTRY.vMin && oAgl > 40) bodies.push({ id: pl.id, p: r.position, v: o.v, heat: heatOf(sp, oAgl) });
      }
      for (const [id, o] of others)
        if (!seen.has(id)) {
          o.rig?.dispose();
          others.delete(id);
        }
      fire.update(dt, t, bodies, reduced);
      void up;
    },
    dispose() {
      stopAll();
      for (const o of offs) o?.();
      offMap?.();
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      offClaim();
      colliders.ground = ground0;
      colliders.push = push0;
      colliders.ray = ray0;
      meta.cam.update = camUpdate0;
      meta.cam.airborne?.(false);
      colliders.remove?.(prow);
      meta.mountainAt = mtn0;
      player.hooks.climb = player.hooks.fall = null;
      gear.dispose();
      for (const o of others.values()) o.rig?.dispose();
      fire.dispose();
      wind.stop();
      flutter.stop();
      sc.dispose();
      ui.dispose();
      if (window.metaPeak?.S === S) delete window.metaPeak;
    },
  };
}
