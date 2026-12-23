// Send Skiing's helicopter (UNIVERSE.md §4 "Send Skiing"): before every race it flies the racers up the valley, flares
// into a hover over the start, sets them down one by one (the far places first), and banks away down the valley; then
// the count. The server gives the time for it (courses.js RULES.introMs: skiing.mjs starts the count after it), so
// every page shows the same drop at the same moment.
// - The helicopter: Send's own (a lime hull, black canopy, cowl and boom, "SEND SKIING" down the boom): a smooth hull and canopy, the
//   door slid back, engine cowl, mast and three blades under a blurred disc, the boom, fin, stabiliser and tail rotor,
//   skids, and its lights (red to port, green to starboard, a white strobe on the tail, a red beacon).
// - The drop (dropPlan): where the helicopter, the film camera and each racer are, s seconds in. Pure maths over the
//   course's start (its slots, its deck), so everyone sees the same thing.
//
//   const H = createHeli({ tier });  scene.add(H.root);  H.place(pose);  H.update(dt, t);  H.dispose()
//   const D = dropPlan(K, surfaceAt);  D.heli(s, pose);  D.camera(s, pose, out);  D.racer(j, n, slot, s, out) → null (aboard) | out
import * as THREE from "three";
import { RULES } from "./courses.js";
import { pin as clamp, smooth, lerp } from "../helpers.js";

const LIME = "#c6f000", INK = "#12161a";
const TAU = Math.PI * 2;
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
/** Its timeline (seconds): it's over the start at `arrive`, the first racer is out at `out`, it leaves at `leave`. */
export const DROP = { arrive: 2.7, out: 2.85, gap: 0.17, hop: 0.36, leave: 4.75, gone: 4.2 };

export function createHeli({ tier = 2 } = {}) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.name = "heli";
  root.visible = false;
  root.add(body); // (root turns it; the body pitches and banks)
  const geos = [], mats = [], texs = [];
  const M = (o, Kind = THREE.MeshStandardMaterial) => (mats.push(new Kind(o)), mats[mats.length - 1]);
  const ink = M({ color: INK, metalness: 0.55, roughness: 0.3 });
  const paint = M({ color: LIME, metalness: 0.3, roughness: 0.36 });
  const lime = paint;
  const glass = M({ color: "#0a0f15", metalness: 0.92, roughness: 0.05, envMapIntensity: 1.7, side: THREE.DoubleSide });
  const metal = M({ color: "#a2abb5", metalness: 0.85, roughness: 0.28 });
  const dark = M({ color: "#05070a", roughness: 0.95, side: THREE.DoubleSide });
  const bladeM = M({ color: "#191d22", roughness: 0.55, transparent: true, opacity: 0.4 });
  const add = (geo, mat, parent = body, shadow = true) => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow && tier >= 2;
    parent.add(m);
    return m;
  };
  // a strip of the hull's own skin: the profile [radius, z] turned through [a0, a0 + da] round the hull's axis, `lift` proud of it
  const skin = (pts, a0, da, lift = 1, seg = 8) => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r * lift, z)), seg, a0, da).rotateX(Math.PI / 2).scale(1, 0.96, 1);
  // (round the axis: 0 is the belly, π the roof, π/2 the port side (+x), 3π/2 the starboard side (the door's))
  const HULL = [[0.02, 2.75], [0.3, 2.63], [0.62, 2.3], [0.9, 1.7], [1.04, 0.9], [1.08, 0], [1.04, -0.9], [0.9, -1.7], [0.66, -2.4], [0.44, -3.0], [0.3, -3.45]];
  add(skin(HULL, 0, TAU, 1, 30), paint);
  // the canopy: glass over the nose, roof and sides
  add(skin(HULL.slice(0, 5), Math.PI - 2.2, 4.4, 1.012, 22), glass, body, false);
  // the door, slid back on the starboard side: the dark cabin behind it, the door itself along the hull aft; a window to port
  const DOOR = [[1.05, 0.62], [1.08, 0], [1.045, -0.86]];
  add(skin(DOOR, 1.5 * Math.PI - 0.66, 1.32, 1.006), dark, body, false);
  add(skin(DOOR.map(([r, z]) => [r * 0.97, z - 1.42]), 1.5 * Math.PI - 0.66, 1.32, 1.07), ink);
  add(skin(DOOR, 0.5 * Math.PI - 0.1, 0.7, 1.008), glass, body, false);
  // a black stripe down both sides, nose to boom, and a black belly
  for (const a0 of [1.5 * Math.PI + 0.72, 0.5 * Math.PI - 0.86]) add(skin(HULL.slice(1), a0, 0.14, 1.014, 2), ink, body, false);
  add(skin(HULL.slice(2), -0.5, 1.0, 1.01, 6), ink, body, false);
  // the engine's cowl and its exhaust, the mast
  add(new THREE.SphereGeometry(1, 20, 14).scale(0.6, 0.4, 1.55).translate(0, 1.0, -0.75), ink);
  add(new THREE.CylinderGeometry(0.1, 0.12, 0.5, 10).rotateX(Math.PI / 2).translate(0.28, 1.08, -2.15), metal);
  add(new THREE.CylinderGeometry(0.08, 0.11, 0.6, 10).translate(0, 1.6, -0.1), metal);
  // the boom, the fin (swept back) and the stabiliser
  add(new THREE.CylinderGeometry(0.3, 0.13, 4.9, 14).rotateX(Math.PI / 2).translate(0, 0.3, -5.6), ink);
  add(new THREE.BoxGeometry(0.07, 1.7, 0.72).rotateX(-0.38).translate(0, 1.0, -8.05), lime);
  add(new THREE.BoxGeometry(0.07, 0.75, 0.5).rotateX(0.5).translate(0, -0.1, -7.85), lime);
  add(new THREE.BoxGeometry(2.1, 0.06, 0.5).translate(0, 0.42, -6.7), ink);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.46, 0.5).translate(sx * 1.05, 0.5, -6.7), lime);
  // "SEND SKIING" down the boom, each side
  {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 80;
    const g = cv.getContext("2d");
    g.font = '58px "Luckiest Guy", "Rubik", system-ui, sans-serif';
    g.textBaseline = "middle";
    g.fillStyle = LIME;
    g.fillText("SEND", 8, 44);
    g.fillStyle = "#ffffff";
    g.fillText("SKIING", 8 + g.measureText("SEND ").width, 44);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    texs.push(tex);
    const mm = M({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }, THREE.MeshBasicMaterial);
    for (const sx of [-1, 1]) {
      const m = add(new THREE.PlaneGeometry(2.5, 0.39), mm, body, false);
      m.position.set(sx * 0.27, 0.34, -5.0);
      m.rotation.y = (sx * Math.PI) / 2;
    }
  }
  // the skids and their struts
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.05, 0.05, 3.7, 8).rotateX(Math.PI / 2).translate(sx * 1.12, -1.5, 0.15), metal);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8).rotateX(Math.PI / 2 - 0.6).translate(sx * 1.12, -1.34, 2.22), metal);
    for (const z of [1.0, -0.8]) add(new THREE.CylinderGeometry(0.04, 0.04, 0.86, 8).rotateZ(sx * -0.62).translate(sx * 0.88, -1.14, z), metal);
  }
  // the main rotor: three blades under their blurred disc
  const rotor = new THREE.Group();
  rotor.position.set(0, 1.93, -0.1);
  body.add(rotor);
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.16, 12), metal, rotor);
  for (let k = 0; k < 3; k++) add(new THREE.BoxGeometry(0.32, 0.035, 5.3).translate(0, 0, 2.85).rotateX(0.025).rotateY((k * TAU) / 3), bladeM, rotor, false);
  const discTex = (() => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const g = cv.getContext("2d"), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.5)");
    gr.addColorStop(0.9, "rgba(255,255,255,0.85)");
    gr.addColorStop(0.97, "rgba(255,255,255,1)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(cv);
    texs.push(t);
    return t;
  })();
  const discM = M({ color: "#1c2127", map: discTex, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide }, THREE.MeshBasicMaterial);
  const disc = add(new THREE.CircleGeometry(5.55, 48).rotateX(-Math.PI / 2), discM, body, false);
  disc.position.copy(rotor.position);
  // the tail rotor, to port of the fin
  const tail = new THREE.Group();
  tail.position.set(0.14, 1.05, -8.0);
  body.add(tail);
  for (let k = 0; k < 2; k++) add(new THREE.BoxGeometry(0.03, 1.15, 0.12).rotateX((k * Math.PI) / 2), bladeM, tail, false);
  const tdisc = add(new THREE.CircleGeometry(0.6, 24).rotateY(Math.PI / 2), discM, body, false);
  tdisc.position.copy(tail.position);
  // its lights: red to port, green to starboard, a white strobe on the tail, a red beacon on its back
  const lamp = (c, x, y, z, r = 0.06) => {
    const m = add(new THREE.SphereGeometry(r, 8, 6), M({ color: c }, THREE.MeshBasicMaterial), body, false);
    m.position.set(x, y, z);
    return m;
  };
  lamp("#ff2a2a", 1.09, -0.1, 0.3);
  lamp("#2aff5a", -1.09, -0.1, 0.3);
  const strobe = lamp("#ffffff", 0, 1.86, -8.3, 0.07), beacon = lamp("#ff3030", 0, 1.42, -1.7, 0.08);
  return {
    root,
    /** Stands it at pose { p: Vector3, yaw, pitch (nose down +), roll }. */
    place(pose) {
      root.position.copy(pose.p);
      root.rotation.y = pose.yaw;
      body.rotation.set(pose.pitch, 0, pose.roll);
    },
    update(dt, t) {
      rotor.rotation.y += dt * 39;
      tail.rotation.x += dt * 170;
      disc.rotation.y = rotor.rotation.y * 0.13;
      strobe.visible = t % 1.1 < 0.07;
      beacon.visible = t % 0.9 < 0.45;
    },
    dispose() {
      root.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}

/**
 * The drop on course K (the snow as it's drawn: surfaceAt): the helicopter comes down the mountain behind the start,
 * flares and hovers side-on over the deck with its door to the racers' places, they hop out and skate to them (the
 * far places first), and it climbs away down the valley.
 */
export function dropPlan(K, surfaceAt) {
  // (an ice oval: over its home straight, behind the start's two rows; everything here is measured from that point)
  const at = K.rink ? { x: (K.slots[0].x + K.slots[3].x) / 2, z: K.slots[0].z - RULES.slotZ } : { x: 0, z: 0 };
  const deck = surfaceAt(at.x, at.z - 9), T = RULES.introMs / 1000;
  const O = (x, y, z) => new THREE.Vector3(at.x + x, deck + y, at.z + z);
  const hover = O(0, 2.45, -8.6); // (its skids a little under a metre off the snow)
  const from = O(-150, 82, -310), c1 = O(-74, 62, -150), c2 = O(-7, 13, -42);
  const door = new THREE.Vector3(hover.x - 0.2, hover.y - 1.02, hover.z + 1.12); // (the sill, hovering side-on)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  const bez = (k, out) => {
    a.lerpVectors(from, c1, k);
    b.lerpVectors(c1, c2, k);
    c.lerpVectors(c2, hover, k);
    a.lerp(b, k);
    b.lerp(c, k);
    return out.lerpVectors(a, b, k);
  };
  return {
    T,
    deck,
    hover,
    at,
    /** The helicopter s seconds in → pose { p, yaw, pitch, roll } (and `low`: 0–1, how hard its wash blows the snow). */
    heli(s, pose) {
      if (s < DROP.arrive) {
        const u = s / DROP.arrive, k = 1 - Math.pow(1 - u, 2.2); // fast down the mountain, easing into the hover
        bez(k, pose.p);
        bez(Math.min(1, k + 0.01), d).sub(pose.p);
        pose.yaw = turn(Math.atan2(d.x, d.z), Math.PI / 2, smooth(0.5, 1, u));
        pose.pitch = 0.2 * (1 - smooth(0.3, 0.62, u)) - 0.2 * smooth(0.5, 0.74, u) * (1 - smooth(0.82, 1, u)); // nose down in the run, up in the flare
        pose.roll = -0.3 * smooth(0.45, 0.7, u) * (1 - smooth(0.78, 1, u));
      } else if (s < DROP.leave) {
        pose.p.set(hover.x + Math.sin(s * 1.3) * 0.06, hover.y + Math.sin(s * 2.1) * 0.07, hover.z + Math.sin(s * 0.8) * 0.04);
        pose.yaw = Math.PI / 2 + Math.sin(s * 0.9) * 0.02;
        pose.pitch = Math.sin(s * 1.7) * 0.012;
        pose.roll = Math.sin(s * 1.1) * 0.015;
      } else {
        const u = s - DROP.leave; // away: up, nose down, faster and faster, banking down the valley
        pose.p.set(hover.x + 13 * u * u, hover.y + 5.2 * Math.pow(u, 1.7), hover.z + 4.6 * Math.pow(u, 2.4));
        pose.yaw = turn(Math.PI / 2, Math.atan2(26 * u, 11 * Math.pow(u, 1.4) + 1e-3), smooth(0, 1.3, u));
        pose.pitch = 0.24 * smooth(0, 0.6, u);
        pose.roll = 0.2 * smooth(0.2, 1.2, u);
      }
      pose.low = clamp(1 - (pose.p.y - deck - 2) / 16, 0, 1);
      return pose;
    },
    /**
     * The film camera s seconds in, the helicopter at `pose` → out { p, look, blend }: on a tripod beside the start as it
     * comes in and they get out, then handed to the race's own camera (blend 0 → 1) as it leaves.
     */
    camera(s, pose, out) {
      const k = smooth(DROP.arrive - 0.5, DROP.leave, s);
      out.p.set(at.x + lerp(14.5, 12, k), deck + lerp(2.1, 1.75, k), at.z + lerp(-1.2, -2.6, k));
      out.look.copy(pose.p);
      out.look.y -= 0.3;
      d.set(at.x + 2.5, deck + 1.1, at.z - 4.5);
      out.look.lerp(d, k * 0.6);
      out.blend = smooth(DROP.leave - 0.1, T - 0.25, s);
      return out;
    },
    /**
     * Racer j of n (0 the first out: the far places first), bound for `slot` (courses.js K.slots[i]), s seconds in:
     * null while aboard, else out { x, y, z, yaw, air, push, there } (hopping down, skating over, `there` once in place).
     */
    racer(j, n, slot, s, out) {
      const t0 = DROP.out + j * Math.min(DROP.gap, 1.25 / Math.max(1, n - 1));
      if (s < t0) return null;
      // down off the sill onto the snow just outside the door ...
      const lx = door.x + clamp(slot.x - door.x, -1.6, 1.6) * 0.5, lz = door.z + 1.7, ly = surfaceAt(lx, lz);
      const u = (s - t0) / DROP.hop;
      out.there = false;
      if (u < 1) {
        out.x = lerp(door.x, lx, u);
        out.z = lerp(door.z, lz, u);
        out.y = lerp(door.y, ly, u) + 0.45 * Math.sin(u * Math.PI);
        out.yaw = 0;
        out.air = true;
        out.push = 0;
        return out;
      }
      // ... then a skate across the deck to their place
      const dist = Math.hypot(slot.x - lx, slot.z - lz), dur = 0.22 + dist / 11, v = clamp((s - t0 - DROP.hop) / dur, 0, 1), e = 1 - (1 - v) * (1 - v);
      out.x = lerp(lx, slot.x, e);
      out.z = lerp(lz, slot.z, e);
      out.y = surfaceAt(out.x, out.z);
      out.yaw = turn(Math.atan2(slot.x - lx, slot.z - lz), 0, smooth(0.6, 1, v));
      out.air = false;
      out.push = v < 0.85 ? 1 : 0;
      out.there = v >= 1;
      return out;
    },
  };
}
