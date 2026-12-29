// How Send Royale's guns feel (owner, 2026-12-22: "feel real with real haptic and visual and audio feedback on every
// interaction"), shared by the island (game.js) and the Arenas (arena-game.js). Each shot:
//   - recoil you fight: the view climbs by the gun's own kick (arsenal.js `recoil`, degrees a shot), the first few
//     straight up, then a pattern side to side that's the same every spray of that gun (learnable) with a little
//     chance in it; it springs in over a few frames, and when you stop it settles back (only what you didn't pull
//     down yourself). Aiming down the sights takes a quarter of it away. Since your next shot goes where you look,
//     the climb is real: hold it down.
//   - the muzzle lights the room for a blink, a spent case flies out of the port and rings on the floor, the bullet
//     knocks dust, splinters or sparks off what it meets (by its surface: arenas/kit.js MATS) with that surface's own
//     sound, and leaves a hole that fades after a while
//   - the crosshair opens with the gun's spread (hip or aimed), while you move and as you keep firing, and closes
//   - you feel it (haptics.js): each class its own, hits, headshots, takedowns, a reload's steps, near misses
// And the rest of a fight: a bullet passing close snaps by and shakes you; low on health your heart beats and the
// screen's edge pulses; looking down the sights slows the look by the zoom (the same feel at every zoom).
// Aim assist, on a touch screen or a gamepad only (never a mouse): the look slows over an enemy you can see and,
// while you move or turn, eases a little toward them; less for a sniper's long shot, gone past the gun's range.
import { HEAT, coneOf, cool, heatAdd } from "./aim.js";
import * as THREE from "three";
import { haptic } from "./haptics.js";
import { normalAt } from "./trace.js";
import { win } from "../../onpage.js";
import { SEE } from "../../vr/see.js";

const KIND = { steel: "metal", red: "metal", blue: "metal", green: "metal", yellow: "metal", rust: "metal", orange: "metal", copper: "metal", gold: "metal", black: "metal", paint: "metal", wood: "wood", planks: "wood", crate: "wood", darkwood: "wood", glass: "glass", crystal: "glass", ice: "glass", sand: "soft", dirt: "soft", grass: "soft", snow: "soft", gravel: "soft", moss: "soft", sandbag: "soft", carpet: "soft", rubber: "soft" };
const DUST = { stone: "#b9b2a6", soft: "#9c8462", wood: "#8a6440", metal: "#ffd27a", glass: "#e8f4ff" };
// by class: how much of the kick goes sideways, how fast it settles (per s), the assist's reach (m)
const RC = { pistol: [0.3, 8, 40], smg: [0.45, 9, 45], rifle: [0.38, 7, 70], marksman: [0.22, 5, 110], sniper: [0.12, 3.5, 150], shotgun: [0.3, 5, 22], lmg: [0.55, 6, 70], launcher: [0.1, 3, 60], special: [0.2, 6, 30] };
const YAW = 0.0062, PITCH = 0.0045; // (camera.js: radians a unit of look input)
const D2R = Math.PI / 180;

function holeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  r.addColorStop(0, "rgba(8,7,6,1)");
  r.addColorStop(0.25, "rgba(20,18,16,0.95)");
  r.addColorStop(0.45, "rgba(60,55,50,0.55)");
  r.addColorStop(1, "rgba(60,55,50,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = "rgba(30,28,25,0.5)";
  for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28 + Math.random() * 0.5; g.beginPath(); g.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6); g.lineTo(32 + Math.cos(a) * (14 + Math.random() * 10), 32 + Math.sin(a) * (14 + Math.random() * 10)); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function puffTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d"), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "rgba(255,255,255,0.9)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export function createFeel({ meta, scene, snd, mats = null }) {
  const cam = meta.cam, player = meta.player, input = meta.controls?.state;
  const reduced = () => matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const root = new THREE.Group();
  root.name = "royale-feel";
  scene.add(root);

  // ---- the muzzle's light (always in the scene, dark between shots: no shader rebuild when it fires) ----
  const flashLight = new THREE.PointLight("#ffb866", 0, 9, 2);
  flashLight.castShadow = false;
  root.add(flashLight);
  let flashT = 0;

  // ---- spent cases ----
  const caseGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.03, 6), shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.06, 7);
  const brass = new THREE.MeshStandardMaterial({ color: "#d4ab52", metalness: 1, roughness: 0.32 }), red = new THREE.MeshStandardMaterial({ color: "#a52a22", roughness: 0.6 });
  const cases = [...Array(24)].map(() => { const m = new THREE.Mesh(caseGeo, brass); m.visible = false; root.add(m); return { m, v: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, floor: 0, rang: false, shell: false }; });
  let ci = 0;

  // ---- bullet holes ----
  const holeMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const holeGeo = new THREE.PlaneGeometry(1, 1);
  const holes = [...Array(64)].map(() => { const m = new THREE.Mesh(holeGeo, holeMat.clone()); m.visible = false; m.renderOrder = 2; root.add(m); return { m, life: 0 }; });
  let hi = 0;

  // ---- dust, splinters, glints ----
  const puffTex = puffTexture();
  const puffs = [...Array(48)].map(() => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false })); m.visible = false; root.add(m); return { m, v: new THREE.Vector3(), life: 0, max: 1, grow: 1 }; });
  let pi = 0;

  // ---- recoil and the crosshair ----
  const R = { pend: [0, 0], acc: [0, 0], n: 0, last: -9, gap: 0.1, back: 7, heat: 0, gun: null, ads: false };
  const xh = () => document.querySelector(".meta-crosshair");
  let bloomWas = "", ringR = 0; // (the crosshair's ring, px: measured once)

  // ---- low health ----
  let beatAt = 0, low = false;
  const timers = new Set();
  const later = (ms, f) => { const id = setTimeout(() => (timers.delete(id), f()), ms); timers.add(id); };

  const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const kindOf = (hit) => {
    if (!hit?.what) return null;
    if (hit.what === "ground") return "soft";
    const m = hit.o?.mat, name = typeof m === "number" ? mats?.[m] : m;
    return KIND[name] ?? "stone";
  };

  function puff(p, n, color, kind) {
    const k = kind === "metal" ? 5 : kind === "glass" ? 4 : kind === "wood" ? 5 : 6;
    for (let i = 0; i < k; i++) {
      const P = puffs[pi++ % puffs.length];
      P.m.material.color.set(color);
      P.m.material.opacity = kind === "metal" ? 1 : 0.7;
      P.m.material.blending = kind === "metal" ? THREE.AdditiveBlending : THREE.NormalBlending;
      P.m.position.set(p.x + n.x * 0.03, p.y + n.y * 0.03, p.z + n.z * 0.03);
      const sp = kind === "metal" ? 5 : kind === "wood" ? 2.6 : 1.4;
      P.v.set(n.x * sp + (Math.random() - 0.5) * sp, n.y * sp + Math.random() * sp * 0.6, n.z * sp + (Math.random() - 0.5) * sp);
      const s = kind === "metal" ? 0.04 : kind === "wood" ? 0.06 : 0.12 + Math.random() * 0.1;
      P.m.scale.setScalar(s);
      P.grow = kind === "metal" || kind === "wood" ? 0.2 : 2.6;
      P.life = P.max = kind === "metal" ? 0.18 : kind === "wood" ? 0.5 : 0.7 + Math.random() * 0.4;
      P.m.visible = true;
    }
  }
  function hole(p, n, kind) {
    if (kind === "soft" && n.y > 0.7) return; // (dirt and sand swallow it)
    const H = holes[hi++ % holes.length];
    const s = kind === "metal" ? 0.045 : kind === "glass" ? 0.08 : 0.07;
    H.m.scale.setScalar(s * (0.85 + Math.random() * 0.3));
    H.m.position.set(p.x + n.x * 0.006, p.y + n.y * 0.006, p.z + n.z * 0.006);
    H.m.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    H.m.rotateZ(Math.random() * 6.28);
    H.m.material.opacity = kind === "glass" ? 0.6 : 0.95;
    H.m.material.color.set(kind === "glass" ? "#dfefff" : "#ffffff");
    H.life = 30;
    H.m.visible = true;
  }
  function eject(from, right, up, back, shell) {
    const C = cases[ci++ % cases.length];
    C.m.geometry = shell ? shellGeo : caseGeo;
    C.m.material = shell ? red : brass;
    C.m.position.copy(from);
    C.v.copy(right).multiplyScalar(1.6 + Math.random() * 0.8).addScaledVector(up, 1.4 + Math.random() * 0.8).addScaledVector(back, 0.4);
    C.spin.set(Math.random() * 30 - 15, Math.random() * 30 - 15, Math.random() * 30 - 15);
    C.life = 3.5;
    C.floor = player.pos.y + 0.01;
    C.rang = false;
    C.shell = shell;
    C.m.visible = true;
  }

  const tmp = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3(), q = new THREE.Quaternion(), port = new THREE.Vector3();
  const ndc = new THREE.Vector3();

  return {
    /**
     * Your shot just went: G its gun (arsenal.js), id its id, { from, dir, end, hit (the world ray's), ads, indoor, first, muzzle }.
     * Kicks the view, lights the muzzle, flies a case, marks what it hit and makes every sound of it.
     */
    fire(G, id, { from, dir, end, hit, ads, indoor, first }) {
      const now = performance.now() / 1000, cls = G.cls ?? "rifle", rc = RC[cls] ?? RC.rifle;
      // the recoil: up, then the gun's own side to side
      if (R.gun !== id || now - R.last > 60 / G.rpm + 0.28) R.n = 0;
      R.gun = id;
      R.gap = 60 / G.rpm;
      R.back = rc[1];
      R.last = now;
      const n = R.n++, seed = hash(id) % 997;
      const climb = G.recoil * (ads ? 0.75 : 1) * (1 + Math.min(10, n) * 0.035) * (G.pellets > 1 ? 1 : 0.72);
      const side = G.recoil * rc[0] * Math.min(1, n / 3) * (Math.sin(n * 0.85 + seed) + (Math.random() - 0.5) * 0.5) * (ads ? 0.75 : 1);
      R.pend[0] += -climb * D2R / PITCH; // (look input units: up is negative)
      R.pend[1] += side * D2R / YAW;
      R.heat = Math.min(HEAT.max, R.heat + heatAdd(G));
      R.ads = ads;
      // the light, the shake, the case
      if (from) flashLight.position.set(from.x, from.y, from.z);
      flashLight.intensity = indoor ? 9 : 6;
      flashLight.distance = indoor ? 11 : 8;
      flashT = 0.05;
      if (!reduced()) cam.shake?.(Math.min(0.3, 0.02 + G.recoil * (cls === "sniper" || cls === "shotgun" ? 0.05 : 0.025)));
      if (cls !== "launcher" && cls !== "special" && G.cal !== "bolt") {
        meta.camera.getWorldQuaternion(q);
        right.set(1, 0, 0).applyQuaternion(q);
        up.set(0, 1, 0).applyQuaternion(q);
        back.set(0, 0, 1).applyQuaternion(q);
        if (first && from) port.copy(from).addScaledVector(dir, -0.32).addScaledVector(right, 0.03);
        else port.set(player.pos.x, player.pos.y + 1.1, player.pos.z).addScaledVector(right, 0.28).addScaledVector(back, -0.25);
        if (cls !== "shotgun" && cls !== "sniper") eject(port, right, up, back, false);
        else later(cls === "shotgun" ? 340 : 480, () => eject(port.clone(), right, up, back, cls === "shotgun"));
      }
      if (cls === "sniper" || cls === "shotgun") snd.cycle?.(cls);
      haptic(cls);
      // (in VR: the bolt worked, the pump racked)
      if (SEE.feel) for (const ms of cls === "sniper" ? [320, 600] : cls === "shotgun" ? [260, 420] : []) later(ms, () => haptic("step", 1.2));
      // what the bullet met
      const kind = kindOf(hit);
      if (kind && end && hit.t < 380) {
        const nrm = hit.what === "ground" ? { x: 0, y: 1, z: 0 } : normalAt(hit.o, end);
        puff(end, nrm, hit.what === "ground" ? DUST.soft : DUST[kind], kind);
        if (cls !== "launcher") hole(end, nrm, kind);
        snd.impact?.({ x: end.x, y: end.y, z: end.z, d: Math.hypot(end.x - player.pos.x, end.z - player.pos.z) }, kind);
      }
    },
    /** Out of rounds: the click, felt. */
    empty() { haptic("empty"); },
    /** A reload started (G its gun): its steps heard and felt. */
    reload(G) {
      const steps = snd.reload(G.cal, G.reload, G.cls) ?? [];
      for (const s of steps) later(s * 1000, () => haptic("step"));
    },
    /** You hit someone (head: a headshot); kill: it took them out. */
    hit(head, kill = false) {
      haptic(kill ? "kill" : head ? "head" : "hit");
      if (kill) snd.kill?.();
    },
    /** Something went off, d m from you. */
    boom(d) {
      if (d < 45) haptic("boom", 1.8 * (1 - d / 45));
    },
    /** You were hit for dmg. */
    hurt(dmg = 20) {
      haptic("hurt", Math.min(1.5, 0.5 + dmg / 40));
      if (!reduced()) cam.shake?.(Math.min(0.35, 0.08 + dmg / 120));
    },
    /** Someone else's shot (from o along unit d, far m): a near miss snaps past your head. */
    nearMiss(o, d, far) {
      const hx = player.pos.x - o.x, hy = player.pos.y + 1.5 - o.y, hz = player.pos.z - o.z;
      const t = hx * d.x + hy * d.y + hz * d.z;
      if (t < 6 || t > far) return;
      const px = o.x + d.x * t, py = o.y + d.y * t, pz = o.z + d.z * t;
      const miss = Math.hypot(player.pos.x - px, player.pos.y + 1.5 - py, player.pos.z - pz);
      if (miss > 2.2) return;
      snd.snap?.({ x: px, y: py, z: pz, d: miss });
      haptic("near");
      if (!reduced()) cam.shake?.(0.06);
    },
    /**
     * Every frame before the camera moves (the land's afterPlayer): the look input, your way: the touch aim stick's
     * turn (stick: { x, y } −1…1), the look slowed by the zoom, the aim assist, then the recoil.
     * ctx: { dt, ads, zoom, gun (arsenal entry), stick, assist (true: touch or gamepad), targets: [{ x, y, z }] }
     */
    look({ dt, ads, zoom = 1, gun, stick, assist, targets }) {
      if (!input?.orbit) return;
      const o = input.orbit;
      if (stick && (stick.x || stick.y)) {
        const m = Math.min(1, Math.hypot(stick.x, stick.y)), c = Math.pow(m, 1.8) / (m || 1); // (fine near the middle, fast at the rim)
        o.dx += (stick.x * c * 3.4 * dt) / YAW;
        o.dy += (stick.y * c * 2.3 * dt) / PITCH;
      }
      if (ads && zoom > 1) { const k = 1 / Math.pow(zoom, 0.85); o.dx *= k; o.dy *= k; }
      // aim assist (touch, gamepad): slow over a target, ease toward it while you move or turn
      if (assist && gun && targets?.length && cam.aiming) {
        const rc = RC[gun.cls] ?? RC.rifle, reach = rc[2], cameraObj = meta.camera;
        let best = null, bestA = Infinity;
        for (const t of targets) {
          const dist = Math.hypot(t.x - player.pos.x, t.z - player.pos.z);
          if (dist > reach * 1.15) continue;
          ndc.set(t.x, t.y, t.z).project(cameraObj);
          if (ndc.z > 1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue;
          const ax = ndc.x * Math.atan(Math.tan((cameraObj.fov * D2R) / 2) * cameraObj.aspect) / (cameraObj.zoom || 1), ay = ndc.y * (cameraObj.fov * D2R) / 2 / (cameraObj.zoom || 1);
          const a = Math.hypot(ax, ay), cone = Math.max(1.6 * D2R, Math.atan(1.2 / Math.max(1, dist))) * (ads ? 1.4 : 1);
          if (a < cone * 3 && a < bestA) (bestA = a), (best = { ax, ay, cone, fall: dist > reach ? 0.3 : 1 });
        }
        if (best) {
          const slow = best.fall * (bestA < best.cone ? 0.5 : 0.28);
          o.dx *= 1 - slow;
          o.dy *= 1 - slow;
          const moving = (player.state.speed ?? 0) > 0.5 || (stick && Math.hypot(stick.x, stick.y) > 0.1) || Math.abs(o.dx) + Math.abs(o.dy) > 0.2;
          if (moving) {
            const pull = Math.min(1, dt * (ads ? 6 : 3.5)) * best.fall * (gun.cls === "sniper" ? 0.4 : 1);
            o.dx += (best.ax * pull) / YAW;
            o.dy -= (best.ay * pull) / PITCH;
          }
        }
      }
      // what you pulled down against the climb is yours: the settle won't undo it
      if (o.dy > 0 && R.acc[0] < 0) R.acc[0] = Math.min(0, R.acc[0] + o.dy);
      // the recoil springs in; once you stop shooting it settles back
      const kIn = 1 - Math.exp(-dt * 30);
      const ip = R.pend[0] * kIn, iy = R.pend[1] * kIn;
      R.pend[0] -= ip; R.pend[1] -= iy;
      o.dx += iy; o.dy += ip;
      R.acc[0] += ip; R.acc[1] += iy;
      const t = performance.now() / 1000;
      if (t - R.last > R.gap + 0.09 && (R.acc[0] || R.acc[1])) {
        const kOut = 1 - Math.exp(-dt * R.back);
        const bp = R.acc[0] * kOut * 0.85, by = R.acc[1] * kOut * 0.6;
        R.acc[0] -= bp / 0.85; R.acc[1] -= by / 0.6;
        o.dx -= by; o.dy -= bp;
        if (Math.abs(R.acc[0]) < 0.05 && Math.abs(R.acc[1]) < 0.05) R.acc[0] = R.acc[1] = 0;
      }
    },
    /** Every frame: the light, the cases, the dust, the holes, the crosshair, your heart (hp, alive). */
    update(dt, { gun = null, ads = false, hp = 100, alive = true, moving = 0 } = {}) {
      if (flashT > 0 && (flashT -= dt) <= 0) flashLight.intensity = 0;
      else if (flashT > 0) flashLight.intensity *= 0.6;
      for (const C of cases) {
        if (!C.m.visible) continue;
        if ((C.life -= dt) <= 0) { C.m.visible = false; continue; }
        if (C.v.lengthSq() > 0.0004 || C.m.position.y > C.floor + 0.005) {
          C.v.y -= 9.8 * dt;
          C.m.position.addScaledVector(C.v, dt);
          C.m.rotation.x += C.spin.x * dt; C.m.rotation.y += C.spin.y * dt; C.m.rotation.z += C.spin.z * dt;
          if (C.m.position.y < C.floor) {
            C.m.position.y = C.floor;
            if (!C.rang) (C.rang = true), snd.casing?.({ x: C.m.position.x, y: C.m.position.y, z: C.m.position.z, d: Math.hypot(C.m.position.x - player.pos.x, C.m.position.z - player.pos.z) }, C.shell);
            C.v.y = Math.abs(C.v.y) > 0.6 ? -C.v.y * 0.35 : 0;
            C.v.x *= 0.5; C.v.z *= 0.5; C.spin.multiplyScalar(0.5);
            if (!C.v.y) { C.v.set(0, 0, 0); C.m.rotation.x = Math.PI / 2; }
          }
        }
      }
      for (const P of puffs) {
        if (!P.m.visible) continue;
        if ((P.life -= dt) <= 0) { P.m.visible = false; continue; }
        P.v.multiplyScalar(1 - Math.min(1, dt * 3));
        P.v.y -= dt * (P.grow < 1 ? 6 : 0.4);
        P.m.position.addScaledVector(P.v, dt);
        P.m.scale.multiplyScalar(1 + dt * P.grow * 0.5);
        P.m.material.opacity = (P.grow < 1 ? 1 : 0.7) * (P.life / P.max);
      }
      for (const H of holes) if (H.m.visible && (H.life -= dt) < 3) { if (H.life <= 0) H.m.visible = false; else H.m.material.opacity = 0.95 * (H.life / 3); }
      // the crosshair: as wide as the cone the next shot goes in (aim.js, the server's own sum: the gun hip or aimed,
      // moving, its heat), on screen; at its own size while the cone fits inside its ring (a still, aimed first shot
      // goes on the dot)
      R.heat = cool(R.heat, dt);
      const el = xh();
      if (el) {
        let b = "1";
        if (gun) {
          const C = meta.camera, cone = coneOf(gun, { ads, spd: moving, heat: R.heat });
          const px = (Math.tan(cone) / Math.tan(((C?.fov ?? 60) * Math.PI) / 360)) * (win().h / 2) * (C?.zoom ?? 1);
          ringR ||= Math.max(6, (el.offsetWidth || 24) * 0.4);
          b = Math.max(1, Math.min(4, px / ringR)).toFixed(2);
        }
        if (b !== bloomWas) (bloomWas = b), el.style.setProperty("--bloom", b);
      }
      // low on health: the heart and the red edge
      const isLow = alive && hp > 0 && hp < 35;
      if (isLow !== low) (low = isLow), document.documentElement.classList.toggle("ry-low", low);
      if (low) {
        const now = performance.now() / 1000, gap = hp < 20 ? 0.75 : 1.0;
        if (now - beatAt > gap) (beatAt = now), snd.heart?.(), haptic("heart", 0.8);
      }
    },
    dispose() {
      for (const id of timers) clearTimeout(id);
      timers.clear();
      document.documentElement.classList.remove("ry-low");
      xh()?.style.removeProperty("--bloom");
      scene.remove(root);
      for (const H of holes) H.m.material.dispose();
      for (const P of puffs) P.m.material.dispose();
      holeMat.map.dispose(); holeMat.dispose(); holeGeo.dispose(); puffTex.dispose();
      caseGeo.dispose(); shellGeo.dispose(); brass.dispose(); red.dispose();
      flashLight.dispose?.();
      void tmp;
    },
  };
}
