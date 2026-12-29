// Your mittens as you shoot out of a car, from your eyes (Send Royale: leanout.js): the car's inside has both on its wheel
// (circuit/cockpit.js); the one by the window lets go, comes up with the gun, and goes back when you do.
//
//   const hands = createCarHands();   hands.color(meta)    your Sendling's own
//   hands.wheel(pit, k)   after pit.update(): the window's hand off the wheel, k of the way out
//   hands.gun(vm, k)      the one that holds the gun, on it (guns3d.js's view model, or null);   hands.dispose()
import * as THREE from "three";
import { toy } from "../mats.js";

const V = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);

export function createCarHands() {
  let held = null, skin = null, cuff = null, geos = [];
  /** A round mitten closed on a grip, its thumb round it, a cuff, and the arm back to you: made the first time you're out. */
  function make() {
    (skin = toy("#9ee81f", { rough: 0.62 })), (cuff = toy("#f4f8ee", { rough: 0.8 })), (held = new THREE.Group());
    const ball = new THREE.SphereGeometry(1, 20, 14), ring = new THREE.TorusGeometry(0.036, 0.013, 10, 22), sleeve = new THREE.CylinderGeometry(0.036, 0.05, 0.5, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.295), arm = new THREE.Group();
    geos = [ball, ring, sleeve];
    const add = (geo, m, s, p, to = held) => { const o = new THREE.Mesh(geo, m); return o.scale.set(...s), o.position.set(...p), to.add(o), o; };
    add(ball, skin, [0.05, 0.05, 0.058], [0, 0, 0]), add(ball, skin, [0.021, 0.021, 0.034], [-0.034, 0.026, 0.014]);
    add(ring, cuff, [1, 1, 1], [0, 0, -0.052], arm), add(sleeve, skin, [1, 1, 1], [0, 0, 0], arm);
    arm.quaternion.setFromUnitVectors(Z, V.set(-0.25, 0.45, 0.86).normalize());
    held.add(arm), held.position.set(0, -0.035, -0.01);
  }
  return {
    color: (meta) => meta.avatar?.tints?.primary ?? meta.avatar?.colors?.primary ?? "#9ee81f",
    wheel(pit, k) {
      const h = pit.hands[0], gone = Math.min(1, k * 4);
      h.visible = gone < 1;
      if (gone) h.position.lerp(V.set(pit.eye.x + 0.24, pit.eye.y - 0.4, pit.eye.z + 0.05), gone * 0.75); // (back to you and down, out of the way)
    },
    gun(vm, k, color = null) {
      const on = Boolean(vm) && k > 0.02;
      if (!on) return void (held && (held.visible = false));
      if (!held) make();
      if (color) skin.color.set(color);
      if (held.parent !== vm) vm.add(held);
      held.visible = true;
    },
    dispose() {
      held?.removeFromParent();
      for (const g of geos) g.dispose();
      skin?.dispose(), cuff?.dispose();
    },
  };
}
