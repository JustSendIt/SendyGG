// Little effects in the world, from fixed pools (nothing is created while you
// play): footstep dust, the thruster puff of a jump, rocket flight's jet (hot
// white-blue under nitro) and a float's little flame puffs, sparks, the landing ring and the ground-pound
// shockwave, and the warp column. Reduced motion keeps only what tells you
// something happened (no shake, short and small).
import * as THREE from "three";

const N = 320;
const vert = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uPx;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPx / max(0.5, -mv.z);
    vColor = aColor;
    vAlpha = aAlpha;
  }`;
const frag = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.15, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }`;

function pool(scene, additive) {
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const size = new Float32Array(N), alpha = new Float32Array(N), life = new Float32Array(N), max = new Float32Array(N), grow = new Float32Array(N), drag = new Float32Array(N), grav = new Float32Array(N);
  const geo = new THREE.BufferGeometry();
  const P = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const S = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
  const A = new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage);
  const Cc = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", P);
  geo.setAttribute("aSize", S);
  geo.setAttribute("aAlpha", A);
  geo.setAttribute("aColor", Cc);
  const uniforms = { uPx: { value: 600 } };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  mat.name = additive ? "Neon_sparks" : "dust";
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  scene.add(points);
  let next = 0, live = 0;
  return {
    uniforms,
    spawn(x, y, z, vx, vy, vz, c, s, l, { g = 0, dr = 2, gr = 1 } = {}) {
      const i = next;
      next = (next + 1) % N;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      vel[i * 3] = vx;
      vel[i * 3 + 1] = vy;
      vel[i * 3 + 2] = vz;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      size[i] = s;
      life[i] = max[i] = l;
      grow[i] = gr;
      drag[i] = dr;
      grav[i] = g;
      live = N;
    },
    update(dt) {
      if (!live) return;
      let any = 0;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) {
          alpha[i] = 0;
          continue;
        }
        any++;
        life[i] -= dt;
        const k = Math.max(0, 1 - drag[i] * dt);
        vel[i * 3] *= k;
        vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav[i] * dt;
        vel[i * 3 + 2] *= k;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const f = Math.max(0, life[i] / max[i]);
        alpha[i] = f * f;
        size[i] += grow[i] * dt;
      }
      if (!any) live = 0;
      P.needsUpdate = S.needsUpdate = A.needsUpdate = Cc.needsUpdate = true;
    },
  };
}

export function createFx(scene) {
  const dust = pool(scene, false);
  const glow = pool(scene, true);
  // rings that spread on the ground (landing, pound, warp arrival)
  const rings = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.material.name = "Neon_ring";
    m.visible = false;
    m.renderOrder = 4;
    scene.add(m);
    rings.push({ m, t: 0, dur: 1, r0: 1, r1: 3, color: new THREE.Color() });
  }
  // the warp column: a tall glowing cylinder that flashes where you leave and arrive
  const column = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 14, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  column.material.name = "Neon_warp";
  column.visible = false;
  scene.add(column);
  let colT = 0, colDur = 0.8;
  const tmpC = new THREE.Color();
  const SNOW = new THREE.Color("#f4f8ff"), DUST = new THREE.Color("#e8d8ff"), FLAME = new THREE.Color("#ffb340").multiplyScalar(2.2), LIME = new THREE.Color("#c6f000").multiplyScalar(2.2), PINK = new THREE.Color("#ff2bd6").multiplyScalar(2);
  const ICE = new THREE.Color("#9fe0ff").multiplyScalar(2.4), WHITE = new THREE.Color("#f2fdff").multiplyScalar(2.6);

  function ring(x, y, z, color, { r0 = 0.6, r1 = 3.5, dur = 0.5 } = {}) {
    const r = rings.find((q) => q.t <= 0) ?? rings[0];
    r.m.position.set(x, y + 0.06, z);
    r.color.set(color).multiplyScalar(2.2);
    r.m.material.color.copy(r.color);
    r.t = r.dur = dur;
    r.r0 = r0;
    r.r1 = r1;
    r.m.visible = true;
  }

  return {
    /** A puff of dust at the feet (steps, skids, landings), tinted to the ground. */
    dust(x, y, z, n = 3, ground = null) {
      const c = ground ? tmpC.set(ground).lerp(DUST, 0.55) : DUST;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 1.4;
        dust.spawn(x + Math.cos(a) * 0.2, y + 0.1, z + Math.sin(a) * 0.2, Math.cos(a) * s, 0.6 + Math.random() * 0.8, Math.sin(a) * s, c, 0.35 + Math.random() * 0.25, 0.45 + Math.random() * 0.3, { dr: 4, gr: 0.9 });
      }
    },
    /** Powder thrown off skis (ski/powder.js): white, out the way the edges push it (dx, dz) and up. */
    spray(x, y, z, dx, dz, n = 4) {
      for (let i = 0; i < n; i++) {
        const s = 1.2 + Math.random() * 2.4, j = (Math.random() - 0.5) * 0.9;
        dust.spawn(x + (Math.random() - 0.5) * 0.4, y + 0.08, z + (Math.random() - 0.5) * 0.4, dx * s + j * dz, 1 + Math.random() * 1.8, dz * s - j * dx, SNOW, 0.26 + Math.random() * 0.3, 0.45 + Math.random() * 0.4, { dr: 3, gr: 1.6 });
      }
    },
    /** Snow knocked off the boughs (a Christmas tree you push into, xmastree.js): white clumps that burst out (dx, dz) and fall. */
    snowPuff(x, y, z, dx, dz, n = 6) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 0.3 + Math.random() * 0.9, r = 0.3 + Math.random() * 0.7;
        dust.spawn(x + Math.cos(a) * r, y + Math.random() * 1.3, z + Math.sin(a) * r, dx * 0.7 + Math.cos(a) * s, 0.3 + Math.random() * 0.9, dz * 0.7 + Math.sin(a) * s, SNOW, 0.2 + Math.random() * 0.24, 0.9 + Math.random() * 0.6, { g: 3.2, dr: 1.6, gr: 0.7 });
      }
    },
    /** The thruster puff under a jump: flame-gold sparks and a lime glow pushed down. */
    thrust(x, y, z, strong = false) {
      const n = strong ? 16 : 9;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 0.5 + Math.random() * (strong ? 2.6 : 1.6);
        glow.spawn(x, y + 0.2, z, Math.cos(a) * s, -2 - Math.random() * 3, Math.sin(a) * s, i % 3 ? FLAME : LIME, 0.22 + Math.random() * 0.2, 0.35 + Math.random() * 0.25, { dr: 3, gr: 0.3 });
      }
      this.dust(x, y, z, strong ? 8 : 4);
    },
    /** Rocket flight's jet: n sparks from the flame (x, y, z) along (dx, dy, dz) (a unit-ish direction), hotter with power 0..1; hot: nitro's white-blue. */
    jet(x, y, z, dx, dy, dz, power = 0.5, n = 1, hot = false) {
      for (let i = 0; i < n; i++) {
        const s = 3 + power * 5 + Math.random() * 2, j = 0.7;
        const c = hot ? (Math.random() < 0.45 ? WHITE : ICE) : Math.random() < 0.3 + power * 0.2 ? LIME : FLAME;
        glow.spawn(x + (Math.random() - 0.5) * 0.12, y + (Math.random() - 0.5) * 0.12, z + (Math.random() - 0.5) * 0.12, dx * s + (Math.random() - 0.5) * j, dy * s + (Math.random() - 0.5) * j, dz * s + (Math.random() - 0.5) * j, c, (0.16 + power * 0.14 + Math.random() * 0.08) * (hot ? 1.25 : 1), (0.22 + Math.random() * 0.16 + power * 0.1) * (hot ? 1.4 : 1), { dr: 3.5, gr: 0.5 });
      }
    },
    /** A blast-off's (or nitro's) burst: a ring and a spray of sparks thrown back from the flame. */
    burst(x, y, z, bx, bz, hot = false) {
      ring(x, y - 0.4, z, hot ? "#9fe0ff" : "#ffb340", { r0: 0.3, r1: hot ? 4.2 : 3, dur: hot ? 0.5 : 0.4 });
      this.jet(x, y, z, bx, -0.35, bz, 1, hot ? 22 : 14, hot);
    },
    /** Rocket flight's lift-off: a lime ring where he left from. */
    liftoff(x, y, z) {
      ring(x, y, z, "#c6f000", { r0: 0.4, r1: 3.2, dur: 0.45 });
    },
    /** A float's little flame puff, under him. */
    puff(x, y, z) {
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, s = 0.3 + Math.random() * 0.6;
        glow.spawn(x, y, z, Math.cos(a) * s, -1.5 - Math.random() * 1.2, Math.sin(a) * s, i ? FLAME : LIME, 0.14 + Math.random() * 0.1, 0.3 + Math.random() * 0.2, { dr: 3, gr: 0.4 });
      }
    },
    /** One particle: glowing (additive) or soft (dust), colour a THREE.Color, size m, life s (weather/quirks.js). */
    emit(x, y, z, vx, vy, vz, color, size, life, { glowing = true, g = 0, dr = 2, gr = 0.4 } = {}) {
      (glowing ? glow : dust).spawn(x, y, z, vx, vy, vz, color, size, life, { g, dr, gr });
    },
    sparks(x, y, z, color = "#c6f000", n = 14) {
      tmpC.set(color).multiplyScalar(2.2);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2, s = 2 + Math.random() * 4;
        glow.spawn(x, y, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 2, Math.sin(a) * Math.cos(e) * s, tmpC, 0.18 + Math.random() * 0.14, 0.5 + Math.random() * 0.4, { g: 9, dr: 1.5, gr: -0.1 });
      }
    },
    land(x, y, z, impact, ground) {
      this.dust(x, y, z, Math.round(4 + impact * 6), ground);
      if (impact > 0.45) ring(x, y, z, "#e8d8ff", { r0: 0.4, r1: 1.5 + impact * 2, dur: 0.35 });
    },
    pound(x, y, z) {
      ring(x, y, z, "#c6f000", { r0: 0.5, r1: 6, dur: 0.55 });
      ring(x, y, z, "#ff2bd6", { r0: 0.3, r1: 4, dur: 0.4 });
      this.dust(x, y, z, 18);
      this.sparks(x, y + 0.2, z, "#c6f000", 18);
    },
    warp(x, y, z, color = "#c6f000") {
      column.position.set(x, y + 7, z);
      column.material.color.set(color).multiplyScalar(2.5);
      column.visible = true;
      colT = colDur;
      ring(x, y, z, color, { r0: 0.4, r1: 5, dur: 0.6 });
      this.sparks(x, y + 1, z, color, 22);
    },
    /** Someone else's warp, where they left and where they land (the column of light is yours). */
    blink(x, y, z, color = "#c6f000") {
      ring(x, y, z, color, { r0: 0.4, r1: 3.5, dur: 0.5 });
      this.sparks(x, y + 1, z, color, 14);
    },
    respawn(x, y, z) {
      this.warp(x, y, z, "#9fe0ff");
      for (let i = 0; i < 10; i++) glow.spawn(x, y + 3 + Math.random() * 2, z, (Math.random() - 0.5) * 2, -3, (Math.random() - 0.5) * 2, PINK, 0.2, 0.6, { dr: 1 });
    },
    update(dt, px) {
      dust.uniforms.uPx.value = glow.uniforms.uPx.value = px;
      dust.update(dt);
      glow.update(dt);
      for (const r of rings) {
        if (r.t <= 0) continue;
        r.t -= dt;
        const k = 1 - Math.max(0, r.t) / r.dur;
        const s = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) ** 3);
        r.m.scale.set(s, 1, s);
        r.m.material.opacity = 1 - k;
        if (r.t <= 0) r.m.visible = false;
      }
      if (colT > 0) {
        colT -= dt;
        const k = Math.max(0, colT / colDur);
        column.material.opacity = k * 0.8;
        column.scale.set(0.6 + (1 - k) * 0.8, 1, 0.6 + (1 - k) * 0.8);
        if (colT <= 0) column.visible = false;
      }
    },
  };
}
