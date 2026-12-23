// The Send Colosseum's own surfaces (stadium.js), over the shared photo ones (royale/solids.js ages them all alike):
// - travertine: cut blocks in courses, each its own tone, their beds and pits, the joints dark and set in;
// - the sand: raked in rings where nobody has fought, trampled where they have, the Send mark laid in colored sand; it
//   keeps the prints and scuffs of everyone who crosses it (trail());
// - sailcloth: it moves in the wind and the sun comes through it;
// - fire: a flame in each brazier, drawn by its shader.
import * as THREE from "three";
import { NOISE, fairDice, scan } from "../../engine/land.js";
import { weathered } from "../royale/solids.js";
import { SAND } from "./rules.js";

const DICE = fairDice(NOISE);
/** One clock for all that moves here. */
export const CLOCK = { value: 0 };

/** Cut stone, colored by its vertices, its uv in meters. course, block: a block's height and length (0: no joints, a molding or a slab). */
export function travertine(name, { course = 0, block = 1.4, rough = 0.86, joint = 0.42, low = false, wear = 1, pits = 1 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0, name: `co-${name}` });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vT;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvT = uv;
      #ifdef USE_INSTANCING
        vT.x += float(gl_InstanceID % 61) * 5.37;
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vT; float tH;")
      .replace("#include <color_fragment>", `#include <color_fragment>
      {
        float pt = max(length(dFdx(vT)), length(dFdy(vT))), k2 = 1.0 - smoothstep(0.03, 0.25, pt), k3 = 1.0 - smoothstep(0.003, 0.016, pt); vec2 cell = vec2(0.0); tH = 0.0;
        ${course ? `
        float row = floor(vT.y / ${course.toFixed(3)}), xx = vT.x / ${block.toFixed(3)} + h21(vec2(row, 3.7)); cell = vec2(floor(xx), row);
        vec2 f = vec2(fract(xx) * ${block.toFixed(3)}, fract(vT.y / ${course.toFixed(3)}) * ${course.toFixed(3)}), e2 = min(f, vec2(${block.toFixed(3)}, ${course.toFixed(3)}) - f);
        float w = 0.006 + pt * 0.75, j = (1.0 - smoothstep(w * 0.35, w, min(e2.x, e2.y))) * min(1.0, 0.016 / w), soft = 1.0 - smoothstep(0.0, 0.05, min(e2.x, e2.y));
        float tone = h21(cell + 5.0); diffuseColor.rgb *= (0.86 + 0.26 * tone) * mix(vec3(1.05, 1.0, 0.92), vec3(0.97, 0.99, 1.03), h21(cell + 9.0));
        diffuseColor.rgb *= (1.0 - ${joint.toFixed(2)} * j) * (1.0 - 0.1 * soft * k2); tH -= 0.011 * j + 0.003 * soft;` : ""}
        // its beds, laid down flat a long time ago, and the holes left in them
        vec2 b = vT + cell * 3.71; float bed = n21(vec2(b.x * 0.8, b.y * 8.0)) * 0.6 + n21(vec2(b.x * 2.1, b.y * 27.0)) * 0.4;
        float pit = smoothstep(0.72, 0.86, n21(vec2(b.x * 15.0, b.y * 44.0) + 3.0)) * smoothstep(0.46, 0.7, bed) * ${pits.toFixed(2)};
        diffuseColor.rgb *= mix(1.0, 0.87 + 0.26 * bed, k2) * (1.0 - 0.26 * pit * k3); tH += (0.0014 * bed - 0.0024 * pit) * k3;
      }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${low ? "" : "\nnormal = bumped(normal, -vViewPosition, tH);"}`);
  };
  m.customProgramCacheKey = () => `travertine3:${course}:${block}:${joint}:${low}:${pits}`;
  return weathered(m, "stone", { low, tag: "stone", wear });
}

/** Where people have been on the sand: a picture of it from above, trodden (red) and freshly printed (green). */
export function trail({ phone = false } = {}) {
  const W = phone ? 512 : 1024, H = Math.round((W * SAND.b) / SAND.a), cv = document.createElement("canvas"), g = cv.getContext("2d"), k = W / (SAND.a * 2);
  (cv.width = W), (cv.height = H), (g.fillStyle = "#000"), g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  let due = false, at = 0, old = 0;
  const blot = (x, z, r, color, a) => { const X = (x + SAND.a) * k, Y = (z + SAND.b) * k, R = r * k, q = g.createRadialGradient(X, Y, 0, X, Y, R); q.addColorStop(0, color), q.addColorStop(1, "rgba(0,0,0,0)"), (g.globalAlpha = a), (g.fillStyle = q), g.fillRect(X - R, Y - R, R * 2, R * 2); };
  g.globalCompositeOperation = "lighter";
  return {
    tex,
    /** One step (x, z from the middle, its heading): the print, and the sand it disturbs. */
    step(x, z, ry, side = 1, size = 1) {
      const c = Math.cos(ry), s = Math.sin(ry), px = x + c * 0.13 * side, pz = z - s * 0.13 * side;
      blot(px, pz, 0.42 * size, "rgb(120,0,0)", 0.5);
      g.save(), g.translate((px + SAND.a) * k, (pz + SAND.b) * k), g.rotate(-ry), (g.globalAlpha = 0.85), (g.fillStyle = "rgb(0,255,0)");
      g.beginPath(), g.ellipse(0, 0, 0.1 * size * k, 0.17 * size * k, 0, 0, Math.PI * 2), g.fill(), g.restore();
      due = true;
    },
    /** A slide, a fall, a blow: a wider patch. */
    scuff(x, z, r = 1) { blot(x, z, r, "rgb(200,70,0)", 0.8), (due = true); },
    /** Now and then: what was drawn goes up, and the oldest of it fills in. */
    update(t) {
      if (t - old > 9) { old = t; g.globalCompositeOperation = "source-over", (g.globalAlpha = 0.05), (g.fillStyle = "#000"), g.fillRect(0, 0, W, H), (g.globalCompositeOperation = "lighter"), (due = true); }
      if (due && t - at > (phone ? 0.3 : 0.12)) (at = t), (due = false), (tex.needsUpdate = true);
    },
    dispose: () => tex.dispose(),
  };
}

/** The mark in the middle: rings and laurel in colored sand, the Send mark in them. */
function markPicture() {
  const N = 1024, cv = document.createElement("canvas"), g = cv.getContext("2d"), tex = new THREE.CanvasTexture(cv), TAU = Math.PI * 2;
  cv.width = cv.height = N;
  tex.colorSpace = THREE.SRGBColorSpace, (tex.anisotropy = 8);
  const paint = (img) => {
    g.clearRect(0, 0, N, N), g.save(), g.translate(N / 2, N / 2);
    const ring = (r, w, c) => { (g.strokeStyle = c), (g.lineWidth = w), g.beginPath(), g.arc(0, 0, r, 0, TAU), g.stroke(); };
    ring(478, 26, "#f1ead8"), ring(446, 26, "#1f6b37"), ring(420, 10, "#d9a93f");
    for (let i = 0; i < 64; i++) { // (the laurel, both ways round from the foot)
      const s = i % 2 ? 1 : -1, a = Math.PI / 2 + s * (0.16 + ((i >> 1) / 32) * 2.8), r = 368 + (i % 4 < 2 ? 20 : -20);
      g.save(), g.rotate(a), g.translate(r, 0), g.rotate(s * (Math.PI / 2 - (i % 4 < 2 ? 0.55 : -0.55))), (g.fillStyle = i % 4 < 2 ? "#2f7d3c" : "#4f9a3f"), g.beginPath(), g.ellipse(0, 0, 32, 11, 0, 0, TAU), g.fill(), g.restore();
    }
    ring(318, 9, "#f1ead8");
    if (img) g.drawImage(img, -262, -262, 524, 524);
    g.restore(), (tex.needsUpdate = true);
  };
  paint(null);
  const img = new Image();
  (img.onload = () => paint(img)), (img.src = "/img/logo-mark-sm.png");
  return tex;
}

export function sandMaterial({ trail: T, low = false }) {
  const mark = markPicture(), m = new THREE.MeshStandardMaterial({ roughness: 0.97, metalness: 0, name: "co-sand" });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uA: { value: scan("Ground093C") }, uAn: { value: scan("Ground093C", "n") }, uTrail: { value: T.tex }, uMk: { value: mark }, uR: { value: new THREE.Vector2(SAND.a, SAND.b) } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vQ;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvQ = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vQ; uniform sampler2D uA, uAn, uTrail, uMk; uniform vec2 uR; float sH, sBig, sNear, sDamp;\n${DICE}`)
      .replace("#include <color_fragment>", `
      vec2 q = vQ.xz; float px = max(length(dFdx(q)), length(dFdy(q))), s = length(q / uR), wall = (1.0 - s) * uR.y;
      sBig = n21(q * 0.13) * 0.5 + n21(TURN * q * 0.41 + 4.0) * 0.3 + n21(q * 1.3 + 9.0) * 0.2; sNear = 1.0 - smoothstep(0.01, 0.08, px);
      float k1 = 1.0 - smoothstep(0.05, 0.4, px), kr = 1.0 - smoothstep(0.012, 0.05, px), kf = 1.0 - smoothstep(0.004, 0.02, px); vec4 tr = texture2D(uTrail, q / (2.0 * uR) + 0.5);
      vec3 c = mix(vec3(0.70, 0.50, 0.275), vec3(0.83, 0.64, 0.39), smoothstep(0.3, 0.7, sBig)) * mix(vec3(1.0), grain(uA, q * 0.36, sBig), mix(0.35, 0.85, sNear)) * (0.9 + 0.2 * mix(0.5, n21(q * 3.3), k1));
      // raked in rings round the middle, a comb's width apart, till somebody walks over it
      float raked = smoothstep(0.4, 0.56, n21(q * 0.15 + 31.0) * 0.65 + n21(TURN * q * 0.5 + 7.0) * 0.35) * (1.0 - clamp(tr.r * 1.7, 0.0, 1.0)) * smoothstep(4.9, 5.4, length(q));
      float rk = 0.5 + 0.5 * sin(s * uR.y * 46.0 + 2.6 * n21(q * 0.45)), tread = n21(q * 4.3 + 2.0) * 0.6 + n21(TURN * q * 9.7) * 0.4;
      sH = raked * kr * rk * 0.011 + (1.0 - raked) * (tread * 0.032 * k1 + n21(q * 31.0) * 0.004 * kf);
      c *= 1.0 - 0.2 * raked * kr * (1.0 - rk); c *= mix(1.0, 0.84 + 0.3 * tread, (1.0 - raked) * k1);
      // darker where it stays damp: along the wall's foot, and here and there
      sDamp = clamp(0.5 * (1.0 - smoothstep(0.1, 1.3, wall + 0.9 * (sBig - 0.5))) + 0.35 * smoothstep(0.6, 0.78, n21(q * 0.19 + 50.0)), 0.0, 1.0); c *= 1.0 - 0.36 * sDamp;
      // the mark, in sand of its own colors, its edges gone where it's been walked on
      vec2 mu = (q + (vec2(n21(q * 17.0), n21(q * 17.0 + 40.0)) - 0.5) * 0.07) / 9.4 + 0.5;
      if (all(greaterThan(mu, vec2(0.0))) && all(lessThan(mu, vec2(1.0)))) { vec4 M = texture2D(uMk, vec2(mu.x, 1.0 - mu.y)); float on = smoothstep(0.25, 0.6, M.a * (0.72 + 0.5 * n21(q * 9.0)) - 0.55 * tr.r) * 0.9; c = mix(c, M.rgb * (0.68 + 0.4 * tread) * mix(vec3(1.0), grain(uA, q * 0.36, sBig), 0.7 * sNear), on); sH += 0.006 * on * k1; }
      c *= 1.0 - 0.34 * tr.g; sH -= 0.03 * tr.g;
      diffuseColor.rgb = c;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor -= 0.3 * sDamp;")
      .replace("#include <normal_fragment_maps>", `{ vec2 t = tilt(uAn, vQ.xz * 0.36, sBig) * sNear; normal = normalize(normal + (viewMatrix * vec4(-t.x * 0.55, 0.0, t.y * 0.55, 0.0)).xyz); }${low ? "" : "\nnormal = bumped(normal, -vViewPosition, sH);"}`);
  };
  m.customProgramCacheKey = () => `coSand1:${low}`;
  m.addEventListener("dispose", () => mark.dispose());
  return m;
}

/** Cloth in the wind (aFlap: which way and how far each point swings), the sun coming through it. sun: { dir, color, k }. */
export function sailcloth({ sun, map = null, name = "sail", low = false }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: !map, map, roughness: 0.93, metalness: 0, side: THREE.DoubleSide, name: `co-${name}`, ...(map ? { alphaTest: 0.5 } : {}) });
  const U = { uT: CLOCK, uDir: { value: sun.dir }, uThru: { value: new THREE.Color(sun.color).multiplyScalar(sun.k) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aFlap; uniform float uT; varying vec3 vQ;").replace("#include <begin_vertex>", `#include <begin_vertex>
      vec3 fo = vec3(0.0);
      #ifdef USE_INSTANCING
        fo = instanceMatrix[3].xyz;
      #endif
      { float ph = position.x * 0.45 + position.y * 0.9 + position.z * 0.4 + fo.x * 0.31 + fo.z * 0.23; transformed += aFlap * (0.62 * sin(uT * 1.15 + ph) + 0.38 * sin(uT * 2.9 + ph * 2.7)); }
      vQ = position + fo;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 uDir, uThru; varying vec3 vQ;\n${DICE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n{ float px = length(fwidth(vQ)); diffuseColor.rgb *= 0.9 + 0.16 * n31(vQ * 0.9) + 0.1 * (n31(vQ * 41.0) - 0.5) * (1.0 - smoothstep(0.004, 0.02, px)); }`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n{ vec3 nW = inverseTransformDirection(normal, viewMatrix); totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * uThru * max(0.0, dot(-nW, uDir)); }");
  };
  m.customProgramCacheKey = () => `coSail1:${Boolean(map)}:${low}`;
  return m;
}

/** A flame at each [x, y, z, size]: a quad that turns to you, its fire drawn. */
export function fires(list) {
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
  g.index = q.index, g.setAttribute("position", q.attributes.position);
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(([x, y, z, s = 1]) => [x, y, z, s])), 4)), (g.instanceCount = list.length);
  const m = new THREE.ShaderMaterial({
    name: "co-fire", uniforms: { uT: CLOCK }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aAt; varying vec2 vU; varying float vK; void main() {
      vec3 c = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz, d = cameraPosition - c; vec3 r = normalize(vec3(d.z, 0.0, -d.x) + 1e-5); vU = position.xy; vK = fract(aAt.x * 7.13 + aAt.z * 3.7);
      gl_Position = projectionMatrix * viewMatrix * vec4(c + (r * position.x * 0.52 + vec3(0.0, position.y * 1.25, 0.0)) * aAt.w, 1.0); }`,
    fragmentShader: `uniform float uT; varying vec2 vU; varying float vK;\n${DICE}
      void main() {
        float t = uT * 1.5 + vK * 31.0, n = n21(vec2(vU.x * 2.1 + vK * 9.0, vU.y * 2.3 - t * 1.6)) * 0.6 + n21(vec2(vU.x * 5.0 + 3.0, vU.y * 5.4 - t * 3.0)) * 0.4;
        float w = mix(0.6, 0.05, pow(vU.y, 0.75)), d = abs(vU.x + (n - 0.5) * 1.1 * vU.y) / w, f = (1.0 - smoothstep(0.1, 1.0, d)) * (1.0 - smoothstep(0.5, 1.0, vU.y + (n - 0.5) * 0.8)) * smoothstep(0.0, 0.1, vU.y);
        float lick = 0.35 + 0.65 * smoothstep(0.3, 0.72, n21(vec2(vU.x * 7.0 + 5.0, vU.y * 4.0 - t * 3.6)) * 0.6 + n), core = smoothstep(0.45, 1.0, f) * (1.0 - smoothstep(0.1, 0.75, vU.y));
        vec3 c = mix(vec3(0.62, 0.07, 0.003), vec3(1.25, 0.42, 0.035), smoothstep(0.1, 0.7, f * lick)); c = mix(c, vec3(1.7, 0.95, 0.28), core * lick);
        gl_FragColor = vec4(c * f * mix(lick, 1.0, 0.35) + vec3(0.16, 0.05, 0.008) * (1.0 - smoothstep(0.0, 1.0, length(vec2(vU.x, vU.y * 1.6 - 0.6)))) * 0.5, 1.0);
      }`,
  });
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false, (o.renderOrder = 3), (o.name = "co-fires"), (o.castShadow = o.receiveShadow = false);
  return o;
}
