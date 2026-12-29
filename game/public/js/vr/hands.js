// Your hands in VR: a round mitten on each controller (every Sendling's own hands) with that controller's own buttons on
// it (buttons.js), its pointer when it's on something to press, and the mark where your aim lands while you fight.
// Sendy's green, whoever's you are.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { asOne } from "./asone.js";
import { BACK, createButtons, ease, letters, plain } from "./buttons.js";

/** The point of what's in a hand that's furthest ahead of its grip, in the frame of `hand` (a look through its points, once). */
function farEnd(held, hand) {
  if (!held.children.length) return null;
  held.updateWorldMatrix(true, true);
  const back = new THREE.Matrix4().copy(hand.matrixWorld).invert(), M = new THREE.Matrix4(), p = new THREE.Vector3(), best = new THREE.Vector3();
  held.traverse((o) => {
    const at = o.isMesh && o.geometry.attributes.position;
    if (!at) return;
    M.multiplyMatrices(back, o.matrixWorld);
    for (let i = 0, n = Math.max(1, Math.floor(at.count / 800)); i < at.count; i += n) if (p.fromBufferAttribute(at, i).applyMatrix4(M).z < 0.02 && p.lengthSq() > best.lengthSq()) best.copy(p);
  });
  return best.lengthSq() > 0.01 ? best : null;
}

/** The ☰ worn on the wrist: a small dark disc with three lime bars. */
function badge() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  (g.fillStyle = "#0b2014"), g.beginPath(), g.arc(64, 64, 62, 0, 7), g.fill();
  (g.strokeStyle = g.fillStyle = "#c6f000"), (g.lineWidth = 6), g.beginPath(), g.arc(64, 64, 58, 0, 7), g.stroke();
  for (const y of [42, 60, 78]) g.beginPath(), g.roundRect(36, y, 56, 9, 4), g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.CircleGeometry(0.021, 28), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, fog: false }));
}

export function createHands() {
  const root = new THREE.Group(), C = new THREE.Color();
  root.name = "vr-hands";
  const skin = new THREE.MeshStandardMaterial({ color: "#c6f000", roughness: 0.62 }), cuff = new THREE.MeshStandardMaterial({ color: "#f4f8ee", roughness: 0.8 });
  // (they glow a little of their own: at night, and in a page with few lights, you still see them)
  skin.emissive.set("#c6f000"), (skin.emissiveIntensity = 0.16), cuff.emissive.set("#ffffff"), (cuff.emissiveIntensity = 0.14);
  const ball = plain(new THREE.SphereGeometry(1, 24, 16)), ring = plain(new THREE.TorusGeometry(0.029, 0.011, 12, 28));
  const part = (g, m, s, p, r) => {
    const o = new THREE.Mesh(g, m);
    o.scale.set(...s), o.position.set(...p), r && o.rotation.set(...r);
    return o;
  };
  const beamG = new THREE.CylinderGeometry(0.0022, 0.0035, 1, 6, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
  const make = (side) => {
    const g = new THREE.Group(), mitt = new THREE.Group(), held = new THREE.Group();
    const palm = part(ball, skin, [0.043, 0.037, 0.06], [0, 0, 0.004]), thumb = part(ball, skin, [0.018, 0.018, 0.029], [-side * 0.038, 0.004, -0.008], [0, side * 0.5, 0]);
    const tips = part(ball, skin, [0.039, 0.031, 0.034], [0, -0.004, -0.036]);
    mitt.add(palm, tips, thumb, part(ring, cuff, [1, 1, 1], [0, 0, 0.05]));
    const bare = mitt.children.length;
    const beam = new THREE.Mesh(beamG, new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, opacity: 0.75, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    (beam.renderOrder = 9080), (beam.visible = false);
    const keys = createButtons(side);
    mitt.add(keys.root);
    const one = asOne(mitt, letters());
    one.mesh.renderOrder = 9200; // (over the page's screen: it's further off than your hands are)
    one.mesh.position.set(...BACK);
    g.add(one.mesh, held);
    root.add(g, beam);
    return { g, one, skins: [palm, tips, thumb], bare, held, tips, beam, keys, squeeze: 0, shut: 0 };
  };
  const pair = { left: make(-1), right: make(1) };
  const watch = badge(), B = new THREE.Vector3(), BN = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(-1.2, 0, 0)), N = new THREE.Vector3();
  watch.renderOrder = 9210;
  // (where your aim lands: a dark rim, a lime ring on it and a dot, drawn as one: their points have the color)
  const under = new THREE.RingGeometry(0.75, 1.16, 32), marked = mergeGeometries([under, new THREE.RingGeometry(0.84, 1.05, 32), new THREE.CircleGeometry(0.16, 16)]);
  const dark = under.attributes.position.count, ink = new THREE.BufferAttribute(new Float32Array(marked.attributes.position.count * 4), 4);
  const mark = new THREE.Mesh(marked.setAttribute("color", ink), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  let shown = "";
  const tint = (color) => {
    if (color === shown) return;
    const { r, g, b } = C.set((shown = color));
    for (let i = dark; i < ink.count; i++) ink.setXYZW(i, r, g, b, 1);
    ink.needsUpdate = true;
  };
  for (let i = 0, { r, g, b } = C.set("#10210a"); i < dark; i++) ink.setXYZW(i, r, g, b, 0.55);
  tint("#c6f000");
  mark.renderOrder = 8990;
  mark.visible = false;
  const F = new THREE.Vector3(), struck = { at: -1e9, head: false };
  return {
    root,
    mark,
    pair,
    paint(color) {
      skin.color.set(color), skin.emissive.set(color);
      for (const { one, skins } of Object.values(pair)) skins.forEach(one.painted);
    },
    /** Each frame, a hand's pose in the rig's space: { on, p, q (the grip), fix (how far from there it's drawn: on a hold it has), aim: { o, d, q } (its ray), trigger, grip, ui }. */
    place(side, h, dt, show = true) {
      const m = pair[side];
      m.g.visible = Boolean(h.on) && show;
      m.beam.visible = false;
      if (!h.on) return;
      m.g.position.copy(h.p), m.g.quaternion.copy(h.q);
      if (h.fix) m.g.position.add(h.fix.by);
      m.keys.set(h, dt, m.one), m.one.only(h.hand ? m.bare : undefined);
      const k = ease(m.squeeze, Math.max(h.trigger, h.grip), Math.min(1, dt * 18));
      if (Math.abs(k - m.shut) > 0.01 || (k !== m.shut && (k === 0 || k === 1))) m.tips.position.set(0, -0.004 - k * 0.012, -0.036 + k * 0.012), (m.tips.scale.z = 0.034 - k * 0.008), m.one.moved(m.tips), (m.shut = k);
      m.squeeze = k;
      if (h.ui && h.aim && !h.touch) (m.beam.visible = true), m.beam.position.copy(h.aim.o), m.beam.quaternion.copy(h.aim.q), (m.beam.scale.z = h.reach ?? 2);
    },
    /** Where your aim lands (a point in the world), as big from any distance; null: nothing's aimed. */
    aimAt(point, eye) {
      mark.visible = Boolean(point);
      if (!point) return;
      mark.position.copy(point);
      const d = F.copy(point).sub(eye).length(), hit = Math.max(0, 1 - (performance.now() - struck.at) / 190);
      mark.scale.setScalar(Math.max(0.012, d * 0.0085) * (1 + 0.7 * hit));
      tint(hit ? (struck.head ? "#ffd24a" : "#ffffff") : "#c6f000");
      mark.lookAt(eye);
    },
    /** Your shot struck somebody (head: right there): the mark says so for a moment. */
    struck(head) {
      Object.assign(struck, { at: performance.now(), head });
    },
    /** The ☰ on a hand's wrist, on its cuff and tipped to you (clear of the buttons on its back): where it is in the rig's space, or null. */
    wrist(side, on) {
      const m = pair[side];
      if (watch.parent !== m.g) m.g.add(watch), watch.position.set(0, 0.021, 0.073), watch.rotation.set(-1.2, 0, 0);
      watch.visible = on && m.g.visible;
      return watch.visible ? B.copy(watch.position).applyQuaternion(m.g.quaternion).add(m.g.position) : null;
    },
    /** Whether the ☰ faces an eye there: 1, straight at it, … -1, away. Right after wrist(). */
    facing: (side, eye) => N.copy(BN).applyQuaternion(pair[side].g.quaternion).dot(F.copy(eye).sub(B).normalize()),
    /** on: a hand's at it; k: how much it asks to be noticed, 0 … 1. */
    lit(on, k = 0) {
      watch.scale.setScalar(on ? 1.3 : 1 + 0.35 * k);
    },
    /** Something in a hand (what your Sendling holds); null: only the mitten. */
    hold(side, obj) {
      const m = pair[side].held;
      m.clear();
      if (obj) m.add(obj);
      pair[side].tip = undefined;
    },
    /** The far end of what a hand holds, in the hand's own frame (the blade's tip, m from the grip); null: it's empty. */
    tip(side) {
      const m = pair[side];
      return m.tip === undefined ? (m.tip = farEnd(m.held, m.g)) : m.tip;
    },
    dispose() {
      root.removeFromParent(), mark.removeFromParent();
    },
  };
}
