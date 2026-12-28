// The dive light (UNIVERSE.md §4 "The sea"): a head torch on your scuba mask that lights what you're looking at down in
// the dark. L (or the 🔦 on the HUD, or Menu → 🌊 The Sea) turns it on and off while you're under, your aura with it
// (L is the world's: controls.js "aura" → world.js, which toggles this while it's to hand; "diveLight" { on, user }
// brings the aura along); it comes on by itself on your next dive once you've used it, and off when you surface.
// Its light is a real spotlight (the creatures,
// corals, chests and fish light up in its cone), a faint beam through the water, the sand's own shader lit in the cone
// (ocean.js's seabed reads uTorch*), and a little less murk while it's on (TORCH.fogK).
//
//   const torch = createTorch({ scene, camera, layer, bedU, scuba, bus });   torch.update(dt, { under, depth, swimming })
import * as THREE from "three";
import { P, save } from "../../state.js";
import { toast } from "../../ui.js";
import { Chip } from "../sounds.js";

export const TORCH = {
  angle: 0.42, // rad: the cone's half-angle
  range: 38, // m the light reaches
  intensity: 60,
  fogK: 0.72, // the murk's density with the light on (it lights the particles in the water, too)
  hintDepth: 25, // m: the first dive this deep without it says how to turn it on
};

/**
 * @param o.bedU   ocean.js's seabed uniforms (uTorchPos, uTorchDir, uTorchK, uTorchCos)
 * @param o.scuba  sea/scuba.js createScuba() for your own avatar (the lamp's spot on the mask, its glow)
 */
export function createTorch({ scene, camera, layer, bedU, scuba, bus }) {
  const light = scene.getObjectByName("dive-torch") ?? new THREE.SpotLight("#fff1d6", 0, TORCH.range, TORCH.angle, 0.55, 1.4); // (world.js puts it there first, so the shaders count it)
  light.name = "dive-torch";
  light.castShadow = false;
  scene.add(light, light.target); // (always in the scene, dark when off: no material recompiles as it switches)
  // the beam through the water: a faint additive cone from the lamp
  const beamGeo = new THREE.ConeGeometry(Math.tan(TORCH.angle) * 14, 14, 24, 1, true).translate(0, -7, 0).rotateX(-Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: "#fff1d6", transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  beam.name = "dive-torch-beam";
  beam.visible = false;
  scene.add(beam);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.tip = "Turn the dive light on or off (L)";
  btn.className = "meta-torch-btn";
  btn.hidden = true;
  btn.addEventListener("click", (e) => (toggle(), e.currentTarget.blur()));
  layer.append(btn);

  const T = { on: false, can: false, k: 0, hinted: false, label: "" };
  const wants = () => Boolean(P.meta3d?.diveLight);
  function set(on, why) {
    on = Boolean(on && T.can);
    if (on === T.on) return;
    T.on = on;
    Chip.play(on ? "torchOn" : "torchOff");
    if (why === "user") {
      P.meta3d = { ...(P.meta3d ?? {}), diveLight: on ? 1 : 0 };
      save();
    }
    bus?.emit("diveLight", { on, user: why === "user" });
  }
  function toggle() {
    if (!T.can) return toast("🔦 The dive light is on your scuba mask: dive a few meters down and it's yours", { ms: 3200 });
    set(!T.on, "user");
  }
  Chip.define("torchOn", (c, o) => (Chip.noise(c, o, { d: 0.03, g: 0.03, hp: 2500 }), Chip.voice(c, o, { type: "square", f0: 1200, f1: 1500, d: 0.05, g: 0.012 })));
  Chip.define("torchOff", (c, o) => (Chip.noise(c, o, { d: 0.03, g: 0.025, hp: 2500 }), Chip.voice(c, o, { type: "square", f0: 900, f1: 700, d: 0.05, g: 0.01 })));

  const at = new THREE.Vector3(), dir = new THREE.Vector3();
  return {
    get on() {
      return T.on;
    },
    /** It's to hand: the scuba gear on, under the water (L toggles it then, with your aura). */
    get can() {
      return T.can;
    },
    toggle,
    /** The fog's density multiplier now (1 with the light off). */
    get fogK() {
      return 1 - (1 - TORCH.fogK) * T.k;
    },
    /** o: { under (the camera), depth (your body's centre, m), swimming } */
    update(dt, { under, depth, swimming }) {
      // it's there with the scuba gear on (and the camera under the water with you)
      const can = Boolean(scuba.on && swimming && under);
      if (can !== T.can) {
        T.can = can;
        btn.hidden = !can;
        if (can && wants()) set(true, "auto"); // (on by itself, the way you left it)
        if (!can) set(false, "auto");
      }
      if (can && !T.on && !T.hinted && depth > TORCH.hintDepth && !wants()) {
        T.hinted = true;
        toast(`🔦 It's dark down here: ${matchMedia("(pointer: coarse)").matches ? "tap 🔦" : "press L"} for your dive light`, { ms: 4200 });
      }
      const label = T.on ? "🔦 Light on" : "🔦 Light";
      if (label !== T.label) {
        T.label = label;
        btn.textContent = label;
        btn.dataset.on = T.on ? "1" : "";
        btn.setAttribute("aria-pressed", T.on ? "true" : "false");
        btn.dataset.tip = T.on ? "Turn the dive light off (L)" : "Turn the dive light on (L)";
        btn.setAttribute("aria-label", T.on ? "Turn the dive light off (L)" : "Turn the dive light on (L)");
        btn.dataset.tip = T.on ? "Dive light off (L)" : "Dive light on (L): see what's in the dark";
      }
      // fade in and out (a real lamp comes up in a blink)
      T.k += ((T.on ? 1 : 0) - T.k) * Math.min(1, dt * 12);
      const lit = T.k > 0.01;
      light.intensity = TORCH.intensity * T.k;
      beam.visible = lit;
      bedU.uTorchK.value = T.k;
      scuba.setLamp?.(T.on);
      if (!lit) return;
      // from the lamp on your mask, where you're looking
      if (!scuba.lamp?.(at)) at.copy(camera.position);
      camera.getWorldDirection(dir);
      light.position.copy(at);
      light.target.position.copy(at).addScaledVector(dir, 10);
      beam.position.copy(at);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      beam.material.opacity = 0.05 * T.k;
      bedU.uTorchPos.value.copy(at);
      bedU.uTorchDir.value.copy(dir);
      bedU.uTorchCos.value = Math.cos(TORCH.angle);
    },
    dispose() {
      btn.remove();
      scene.remove(light, light.target, beam);
    },
  };
}
