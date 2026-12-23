// The Send Sky Circuit's track kit (UNIVERSE.md §4 "The Send Sky Circuit"): boost pads on the straights, rows of Send
// crates that give you an item, and the items themselves in flight — a Send Rocket that finds the car ahead, a Neon
// Slick left on the deck, a Shock Pulse's ring, a Bubble Shield round a car — and what they do to your own car. The
// server deals the items and says where each goes (circuit.mjs: `circuitItem`, `circuitCrate`, `circuitFx`); a guest's
// crates and items are this screen's alone (they touch nobody). The pads are this screen's: a car over one gets a push.
//
//   const kit = createKit({ scene, T, meta, link, layer, onHit, onBoost });
//   kit.update(dt, t, car | null, driving, reduced)   every frame (car: physics.js's, yours, while you drive)
//   kit.msg(m)                                       a world message (the circuit's)
//   kit.use()                                        use the item you hold (Q, or tap it)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { glowColor, neon } from "../mats.js";
import { ITEMS, ITEM_IDS, KIT } from "./track.js";
import { CAR_SEAT } from "../entities.js";
import { Chip } from "../sounds.js";
import { h } from "../../ui.js";

/** The pads' chevrons, chasing forward (a strip along the track: uv.x across, uv.y along). */
function padMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uGlow: { value: 2.2 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uT, uGlow;
      varying vec2 vUv;
      void main() {
        float x = abs(vUv.x - 0.5) * 2.0;
        float v = fract(vUv.y * 4.0 - x * 0.9 - uT * 2.2);
        float chev = smoothstep(0.0, 0.08, v) * (1.0 - smoothstep(0.32, 0.42, v));
        float edge = smoothstep(0.86, 0.96, x);
        vec3 lime = vec3(0.62, 0.91, 0.12), cyan = vec3(0.0, 0.9, 1.0);
        vec3 c = mix(cyan, lime, vUv.y) * (chev * 0.9 + edge * 0.7 + 0.12);
        gl_FragColor = vec4(c * uGlow, 1.0);
      }`,
  });
}

export function createKit({ scene, T, meta, link, layer, onHit, onBoost }) {
  const root = new THREE.Group();
  root.name = "circuitKit";
  scene.add(root);
  const deckPt = (s, off) => {
    const f = T.at(((s % T.length) + T.length) % T.length, {});
    return { x: f.x + f.rx * off, y: f.y + off * Math.tan(f.bank), z: f.z + f.rz * off, f };
  };

  // --- the boost pads: a strip of chasing chevrons on the deck --------------------------------------------------------
  const pm = padMat(), padGeos = [];
  for (const P of KIT.pads) {
    const pos = [], uv = [], idx = [], n = 8;
    for (let i = 0; i <= n; i++) {
      const s = P.s - P.len / 2 + (P.len * i) / n;
      for (const [k, o] of [[0, P.off - P.w / 2], [1, P.off + P.w / 2]]) {
        const p = deckPt(s, o);
        pos.push(p.x, p.y + 0.04, p.z);
        uv.push(k, i / n);
      }
    }
    for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    padGeos.push(g);
  }
  const pads = new THREE.Mesh(mergeGeometries(padGeos, false), pm);
  pads.material.side = THREE.DoubleSide;
  pads.renderOrder = 3;
  pads.frustumCulled = false;
  root.add(pads);

  // --- the Send crates: a dark glass cube in a neon frame, spinning, each row across the deck ------------------------------
  const S = 1.5, e = 0.09, struts = [];
  for (const [ax, ay, az] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]])
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const g = new THREE.BoxGeometry(ax ? S + e : e, ay ? S + e : e, az ? S + e : e);
        const p = ax ? [0, a, b] : ay ? [a, 0, b] : [a, b, 0];
        struts.push(g.translate((p[0] * S) / 2, (p[1] * S) / 2, (p[2] * S) / 2));
      }
  const frameGeo = mergeGeometries(struts, false);
  const n = KIT.crates.length;
  const frame = new THREE.InstancedMesh(frameGeo, neon("#9ee81f", 3, { name: "CrateFrame" }), n);
  const core = new THREE.InstancedMesh(new THREE.BoxGeometry(S * 0.92, S * 0.92, S * 0.92), new THREE.MeshPhysicalMaterial({ color: new THREE.Color("#12301a"), emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.82, clearcoat: 1 }), n);
  const mark = new THREE.InstancedMesh(new THREE.OctahedronGeometry(S * 0.26), neon("#00e5ff", 3.4, { name: "CrateCore" }), n);
  for (const im of [frame, core, mark]) (im.frustumCulled = false), root.add(im);
  const crateAt = KIT.crates.map((c) => deckPt(c.s, c.off));
  const taken = new Float64Array(n); // (performance.now() it's back)
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3();

  // --- your item: the slot on the HUD (Q, or tap it) -------------------------------------------------------------------
  let held = null; // an ITEMS id
  const slot = h("button.cir-item", { type: "button", "data-tip": "Use your item (Q)", "aria-label": "Use your item", onclick: () => use() });
  layer.append(slot);
  const drawSlot = () => {
    slot.classList.toggle("on", Boolean(held));
    if (!held) return slot.replaceChildren();
    const I = ITEMS[held];
    slot.replaceChildren(h("span.cir-item-ic", {}, I.icon), h("b", {}, I.name), h("span.cir-dim", {}, `Q · ${I.tip}`));
  };
  const give = (id) => {
    held = ITEMS[id] ? id : null;
    drawSlot();
    if (held) Chip.play("cirItem");
  };
  const guest = () => !link()?.you || link().you.guest;
  const meId = () => link()?.you?.id ?? -1;

  // --- what's flying: rockets, slicks on the deck, pulses, shields ---------------------------------------------------------
  const rockets = [], slicks = new Map(), pulses = [], shields = new Map(); // shields: id → until (performance.now())
  const rocketGeo = new THREE.ConeGeometry(0.28, 1.4, 10).rotateX(Math.PI / 2);
  const rocketMat = neon("#ff6a1f", 3.4, { name: "KitRocket" });
  const slickGeo = new THREE.CircleGeometry(KIT.slickR, 28).rotateX(-Math.PI / 2);
  const slickMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffffff").multiplyScalar(1.6), transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const ringGeo = new THREE.TorusGeometry(1, 0.08, 6, 48).rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#00e5ff").multiplyScalar(2.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const bubbleGeo = new THREE.SphereGeometry(3.1, 20, 14);
  const bubbleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#7fd8ff"), transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending });
  const bubbles = new Map();
  /** Where player `id`'s car is (yours, or theirs as drawn), or null. */
  const carOf = (id, mine) => {
    if (id === meId() && mine) return V.set(mine.x, mine.y + 0.6, mine.z).clone();
    const e = meta.entities?.get?.(`p:${id}`);
    return e ? e.root.position.clone().add(new THREE.Vector3(0, 0.6 - CAR_SEAT.y, 0)) : null;
  };
  function boom(p) {
    meta.fx?.sparks?.(p.x, p.y, p.z, "#ff9a3c", 24);
    meta.fx?.dust?.(p.x, p.y, p.z, 4);
  }
  /** A hit on your own car (a shield takes it instead). */
  function hitMe(kind) {
    const u = shields.get(meId());
    if (u && u > performance.now()) {
      shields.delete(meId());
      return onHit?.("blocked");
    }
    onHit?.(kind);
  }

  // --- using your item ------------------------------------------------------------------------------------------------
  let lastCar = null;
  function use() {
    if (!held || !lastCar) return;
    const id = held;
    give(null);
    if (guest()) return fx({ kind: id, by: meId(), local: true, ...localFx(id) });
    link()?.send?.({ t: "circuit", k: "use" });
  }
  /** A guest's item, here only: a rocket just flies ahead, a slick lands behind, a pulse rings out, nitro and a shield are theirs. */
  function localFx(id) {
    const c = lastCar;
    if (id === "slick") return { id: `l${performance.now()}`, p: [c.x - Math.sin(c.yaw) * 7, c.y, c.z - Math.cos(c.yaw) * 7], ms: KIT.slickMs };
    if (id === "pulse") return { p: [c.x, c.y, c.z] };
    if (id === "shield") return { ms: KIT.shieldMs };
    return { to: null };
  }
  /** Something an item did (the server's circuitFx, or a guest's own). */
  function fx(m) {
    const now = performance.now(), mine = m.by === meId();
    if (m.kind === "rocket") {
      const from = carOf(m.by, lastCar);
      if (!from) return;
      const mesh = new THREE.Mesh(rocketGeo, rocketMat);
      mesh.position.copy(from);
      root.add(mesh);
      // with nobody ahead it flies on along the track, 200 m
      const ahead = lastCar && mine ? new THREE.Vector3(Math.sin(lastCar.yaw), 0, Math.cos(lastCar.yaw)) : new THREE.Vector3(0, 0, 1);
      rockets.push({ mesh, to: m.to ?? null, from: from.clone(), aim: from.clone().addScaledVector(ahead, 200), t0: now, speed: 150 });
      if (mine) Chip.play("cirGo");
    } else if (m.kind === "slick") {
      if (slicks.has(m.id)) return;
      const mesh = new THREE.Mesh(slickGeo, slickMat);
      mesh.position.set(m.p[0], m.p[1] + 0.06, m.p[2]);
      mesh.renderOrder = 3;
      root.add(mesh);
      slicks.set(m.id, { mesh, p: m.p, until: now + (m.ms ?? KIT.slickMs), hitAt: 0 });
    } else if (m.kind === "pulse") {
      const mesh = new THREE.Mesh(ringGeo, ringMat.clone());
      mesh.position.set(m.p[0], m.p[1] + 0.8, m.p[2]);
      root.add(mesh);
      pulses.push({ mesh, t0: now });
      if (!mine && lastCar && Math.hypot(lastCar.x - m.p[0], lastCar.z - m.p[2]) < KIT.pulseR) hitMe("pulse");
    } else if (m.kind === "shield") shields.set(m.by, now + (m.ms ?? KIT.shieldMs));
    else if (m.kind === "nitro" && mine) onBoost?.(KIT.nitroS, true);
  }

  // --- messages -------------------------------------------------------------------------------------------------------
  function msg(m) {
    const now = performance.now();
    if (m.t === "circuitItem") give(m.item);
    else if (m.t === "circuitCrate") taken[m.i] = now + Math.max(0, m.ms ?? KIT.crateMs);
    else if (m.t === "circuitFx") fx(m);
    else if (m.t === "circuitKit") {
      for (const [i, ms] of m.crates ?? []) taken[i] = now + ms;
      for (const s of m.slicks ?? []) fx({ kind: "slick", ...s });
    }
  }

  // --- every frame ------------------------------------------------------------------------------------------------------
  let padT = 0, prev = null;
  const D = {};
  function update(dt, t, car, driving, reduced) {
    const now = performance.now();
    pm.uniforms.uT.value = t;
    lastCar = driving ? car : null;
    // the crates: spinning, bobbing; one taken is gone till it's back
    for (let i = 0; i < n; i++) {
      const p = crateAt[i], gone = taken[i] > now;
      Q.setFromAxisAngle(V.set(0, 1, 0), t * 1.6 + i);
      M.compose(V.set(p.x, p.y + 1.3 + Math.sin(t * 2.2 + i) * 0.18, p.z), Q, gone ? ZERO : ONE);
      frame.setMatrixAt(i, M);
      core.setMatrixAt(i, M);
      Q.setFromAxisAngle(V.set(0, 1, 0), -t * 3 + i);
      M.compose(V.set(p.x, p.y + 1.3 + Math.sin(t * 2.2 + i) * 0.18, p.z), Q, gone ? ZERO : ONE);
      mark.setMatrixAt(i, M);
    }
    frame.instanceMatrix.needsUpdate = core.instanceMatrix.needsUpdate = mark.instanceMatrix.needsUpdate = true;

    if (driving && car) {
      // a pad under you: a push
      T.nearest(car.x, car.z, car.hint ?? -1, D);
      if (D.i >= 0 && !car.air)
        for (const P of KIT.pads) {
          let ds = D.s - P.s;
          ds -= Math.round(ds / T.length) * T.length;
          if (Math.abs(ds) < P.len / 2 && Math.abs(D.off - P.off) < P.w / 2 + 0.6 && now > padT) {
            padT = now + 400;
            onBoost?.(KIT.padS, false);
          }
        }
      // through a crate: it's gone (the server's item follows; a guest's is rolled here)
      if (prev)
        for (let i = 0; i < n; i++) {
          if (taken[i] > now) continue;
          const p = crateAt[i];
          if (Math.abs(p.y - car.y) > 3 || segDist(prev.x, prev.z, car.x, car.z, p.x, p.z) > KIT.crateR) continue;
          taken[i] = now + KIT.crateMs;
          if (guest() && !held) give(ITEM_IDS[Math.floor(Math.random() * ITEM_IDS.length)]);
          if (guest()) Chip.play("cirItem");
        }
      // a slick under you
      for (const sl of slicks.values())
        if (now > sl.hitAt && Math.hypot(car.x - sl.p[0], car.z - sl.p[2]) < KIT.slickR && Math.abs(car.y - sl.p[1]) < 3) (sl.hitAt = now + 1500), hitMe("slick");
      prev = { x: car.x, z: car.z };
    } else prev = null;

    // the rockets: homing on their car, or flying on
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i], target = r.to != null ? carOf(r.to, lastCar) : null, aim = target ?? r.aim;
      const to = V.copy(aim).sub(r.mesh.position), d = to.length(), step = r.speed * dt;
      if (d <= step + 0.8 || now - r.t0 > 4000) {
        root.remove(r.mesh);
        rockets.splice(i, 1);
        boom(r.mesh.position);
        if (r.to === meId() && target) hitMe("rocket");
        continue;
      }
      r.mesh.position.addScaledVector(to.normalize(), step);
      r.mesh.lookAt(aim);
      if (!reduced) meta.fx?.dust?.(r.mesh.position.x, r.mesh.position.y, r.mesh.position.z, 1);
    }
    for (const [id, sl] of slicks)
      if (now > sl.until) {
        root.remove(sl.mesh);
        slicks.delete(id);
      } else sl.mesh.material.opacity = 0.72 * Math.min(1, (sl.until - now) / 1500);
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i], k = (now - p.t0) / 550;
      if (k >= 1) {
        root.remove(p.mesh);
        pulses.splice(i, 1);
        continue;
      }
      p.mesh.scale.setScalar(1 + k * KIT.pulseR);
      p.mesh.material.opacity = 1 - k;
    }
    // shields: a bubble round each shielded car
    for (const [id, until] of shields) {
      let b = bubbles.get(id);
      const at = until > now ? carOf(id, lastCar) : null;
      if (!at) {
        if (b) root.remove(b), bubbles.delete(id);
        if (until <= now) shields.delete(id);
        continue;
      }
      if (!b) bubbles.set(id, (b = new THREE.Mesh(bubbleGeo, bubbleMat))), root.add(b);
      b.position.copy(at);
      b.scale.setScalar(1 + Math.sin(t * 6) * 0.03);
    }
    for (const [id, b] of bubbles) if (!shields.has(id)) root.remove(b), bubbles.delete(id);
  }

  return {
    update,
    msg,
    use,
    get held() {
      return held;
    },
    /** Tests: an item in your hand. */
    give,
    dispose() {
      scene.remove(root);
      slot.remove();
    },
  };
}

/** The distance from (px, pz) to the segment (ax, az)–(bx, bz). */
function segDist(ax, az, bx, bz, px, pz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const k = L2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(ax + dx * k - px, az + dz * k - pz);
}
