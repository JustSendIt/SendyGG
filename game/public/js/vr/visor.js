// What's laid over your eyes: the dark of a blink (a step of turning, a jump from place to place), the soft tunnel that
// narrows the edges while you move fast, which is what keeps a stomach settled, and a tint at the rim of your view when
// something happens to you (see.js rim): red on the side you were struck from, violet off the safe ground, blue while
// you're slowed. Drawn straight onto each eye, by the way each point of it looks, so both eyes have it at the same angle.
import * as THREE from "three";

const RED = new THREE.Color().setRGB(1, 0.13, 0.13), VIOLET = new THREE.Color().setRGB(0.56, 0.36, 1), BLUE = new THREE.Color().setRGB(0.42, 0.78, 1);

export function createVisor() {
  const u = { uDark: { value: 0 }, uTun: { value: 0 }, uTint: { value: new THREE.Color(0, 0, 0) }, uRim: { value: 0 }, uHue: { value: new THREE.Color() }, uFrom: { value: new THREE.Vector3() } };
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
      // (uFrom: where to on the rim, and in z how much of it is only there)
      fragmentShader: `uniform float uDark, uTun, uRim; uniform vec3 uTint, uHue, uFrom; varying vec3 vRay;
        void main() {
          vec3 ray = normalize(vRay);
          float a = acos(clamp(-ray.z, -1.0, 1.0)), rim = mix(1.2, 0.5, uTun);
          float k = max(uDark, uTun > 0.01 ? smoothstep(rim, rim + 0.24, a) * min(1.0, uTun * 2.0) : 0.0);
          float h = uRim * smoothstep(0.36, 0.95, a) * mix(1.0, 0.15 + 0.85 * smoothstep(-0.1, 0.8, dot(ray.xy, uFrom.xy) / max(0.001, length(ray.xy))), uFrom.z);
          if (max(k, h) < 0.004) discard;
          gl_FragColor = vec4(mix(uHue, uTint, k / (k + h + 0.0001)), k + h - k * h);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 8900; // (under the page's screen and your hands: they stay put, and that helps too)
  m.name = "vr-visor";
  let blink = 0, tun = 0, dim = 0, out = 0, cold = 0;
  return {
    mesh: m,
    blink(k = 1) {
      blink = Math.max(blink, k);
    },
    /** speed: how fast you go (m/s) or turn, 0 … 1; how: "off", "low" or "high"; dimmed: the game's own fade, 0 … 1; rim: see.js's. */
    update(dt, speed, how, dimmed = 0, rim = null) {
      blink = Math.max(0, blink - dt * 6);
      const want = how === "off" ? 0 : Math.min(1, speed) * (how === "high" ? 0.95 : 0.55);
      tun += (want - tun) * Math.min(1, dt * (want > tun ? 5 : 2.5));
      dim = dimmed;
      u.uDark.value = Math.max(Math.min(1, blink * 1.4), dim);
      u.uTun.value = tun < 0.02 ? 0 : tun;
      if (rim) {
        rim.hurt = Math.max(0, rim.hurt - dt * 1.7);
        (out += ((rim.out ? 0.5 : 0) - out) * Math.min(1, dt * 3)), (cold += ((rim.cold ? 0.45 : 0) - cold) * Math.min(1, dt * 6));
        const hurt = Math.min(1, rim.hurt * 1.4) * 0.8, rest = Math.max(out, cold), k = Math.max(hurt, rest);
        // (struck while you're outside: red first, and from its own side; what's all round stays all round)
        u.uRim.value = k < 0.01 ? 0 : k;
        u.uHue.value.copy(out >= cold ? VIOLET : BLUE).lerp(RED, hurt / (hurt + rest + 0.0001));
        if (rim.from == null) u.uFrom.value.z = 0;
        else u.uFrom.value.set(Math.sin(rim.from), Math.cos(rim.from), hurt / (hurt + rest + 0.0001));
      }
      m.visible = u.uDark.value > 0.004 || u.uTun.value > 0 || u.uRim.value > 0;
    },
    get stats() {
      return { dark: u.uDark.value, tunnel: u.uTun.value, rim: u.uRim.value };
    },
  };
}
