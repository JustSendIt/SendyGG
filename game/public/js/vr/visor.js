// What's laid over your eyes: the dark of a blink (a step of turning, a jump from place to place), and the soft tunnel
// that narrows the edges while you move fast, which is what keeps a stomach settled. Drawn straight onto each eye, by
// the way each point of it looks, so both eyes darken at the same angle.
import * as THREE from "three";

export function createVisor() {
  const u = { uDark: { value: 0 }, uTun: { value: 0 }, uTint: { value: new THREE.Color(0, 0, 0) } };
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      // (by the eye's own four slopes: its far plane, whatever a headset makes of it, has no part in it)
      vertexShader: "varying vec3 vRay; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); vRay = vec3((position.x + projectionMatrix[2].x) / projectionMatrix[0].x, (position.y + projectionMatrix[2].y) / projectionMatrix[1].y, -1.0); }",
      fragmentShader: `uniform float uDark, uTun; uniform vec3 uTint; varying vec3 vRay;
        void main() {
          float a = acos(clamp(-normalize(vRay).z, -1.0, 1.0)), rim = mix(1.2, 0.5, uTun);
          float k = max(uDark, uTun > 0.01 ? smoothstep(rim, rim + 0.24, a) * min(1.0, uTun * 2.0) : 0.0);
          if (k < 0.004) discard;
          gl_FragColor = vec4(uTint, k);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 8900; // (under the page's screen and your hands: they stay put, and that helps too)
  m.name = "vr-visor";
  let blink = 0, tun = 0, dim = 0;
  return {
    mesh: m,
    blink(k = 1) {
      blink = Math.max(blink, k);
    },
    /** speed: how fast you go (m/s) or turn, 0 … 1; how: "off", "low" or "high"; dimmed: the game's own fade, 0 … 1. */
    update(dt, speed, how, dimmed = 0) {
      blink = Math.max(0, blink - dt * 6);
      const want = how === "off" ? 0 : Math.min(1, speed) * (how === "high" ? 0.95 : 0.55);
      tun += (want - tun) * Math.min(1, dt * (want > tun ? 5 : 2.5));
      dim = dimmed;
      u.uDark.value = Math.max(Math.min(1, blink * 1.4), dim);
      u.uTun.value = tun < 0.02 ? 0 : tun;
      m.visible = u.uDark.value > 0.004 || u.uTun.value > 0;
    },
    get stats() {
      return { dark: u.uDark.value, tunnel: u.uTun.value };
    },
  };
}
