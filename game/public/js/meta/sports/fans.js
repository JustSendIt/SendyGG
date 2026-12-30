// A packed house (the shared standard for every stadium's own page): thousands of fans, each the real Sendling at full
// detail in their own colours. The model is photographed once, from eight sides in three poses (standing, waving, arms
// up), what it's made of in one picture and which way it faces in another; each fan is then one upright card that shows
// the side the camera sees, coloured, lit and shaded as the Sendling itself would be. They sway, clap and jump on the
// GPU (up as one when it matters: `excite`), a wave goes round when it's quiet, and phones flash.
//   const f = await createFans(renderer, spots, colors, { center });   f.mesh;   f.tick(dt, excite)
import * as THREE from "three";
import { breath } from "../../engine/breath.js";
import { shadersFor } from "../../engine/patient.js";
import { folkBakeSync, warmFolk } from "../folk.js";
import { lightChip } from "../../vr/see.js";

const YAWS = 8, POSES = ["stand", "wave", "cheer"], SPAN = 2.16, LOW = -0.06;
let atlas = null;

/** The Sendling's two pictures (one set for every stadium): what each pixel is made of, and which way it faces. */
const photograph = (renderer) => (atlas ??= shoot(renderer).then((a) => a ?? (atlas = null), (e) => ((atlas = null), Promise.reject(e))));
async function shoot(renderer) {
  if (!(await warmFolk())) return null;
  const cell = lightChip() ? 96 : 144, W = cell * YAWS, H = cell * POSES.length;
  const rt = () => new THREE.WebGLRenderTarget(W, H, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
  const made = rt(), facing = rt(), cam = new THREE.OrthographicCamera(-SPAN / 2, SPAN / 2, LOW + SPAN, LOW, 0.1, 10), scene = new THREE.Scene();
  const mat = (frag) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, vertexShader: "attribute float aSlot; attribute vec3 color; varying float vS; varying vec3 vC, vN; void main() { vS = aSlot; vC = color; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: `varying float vS; varying vec3 vC, vN; void main() { ${frag} }` });
  // (each pose at full detail takes a while, and so do the two shaders: ahead, a step at a time, the page going on meanwhile)
  const bodyOf = (p) => {
    const s = folkBakeSync(p, "full").body, g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(s.pos, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(s.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(s.col, 3)), g.setAttribute("aSlot", new THREE.Float32BufferAttribute(s.slot, 1));
    g.setIndex(s.index);
    return new THREE.Mesh(g, A);
  };
  const A = mat("gl_FragColor = vec4(abs(vS - 1.0) < 0.5 ? 1.0 : 0.0, abs(vS - 2.0) < 0.5 ? 1.0 : 0.0, abs(vS - 3.0) < 0.5 ? 1.0 : 0.0, 1.0);");
  const B = mat("vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0); gl_FragColor = vec4(n.xy * 0.5 + 0.5, sqrt(dot(vC, vec3(0.3, 0.5, 0.2))), 1.0);");
  for (const p of POSES) folkBakeSync(p, "full"), await breath();
  const sitter = bodyOf(POSES[0]), other = new THREE.Mesh(sitter.geometry, B);
  await shadersFor(renderer, [sitter, other], cam, made);
  sitter.geometry.dispose();
  function paint() {
    const bodies = POSES.map(bodyOf);
    const was = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, clear: renderer.getClearColor(new THREE.Color()).clone(), a: renderer.getClearAlpha(), sh: renderer.shadowMap.autoUpdate };
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0, 0);
    for (const [target, m] of [[made, A], [facing, B]]) {
      renderer.setRenderTarget(target);
      renderer.clear();
      target.scissorTest = true;
      bodies.forEach((mesh, p) => {
        mesh.material = m;
        scene.add(mesh);
        for (let y = 0; y < YAWS; y++) {
          const a = (y / YAWS) * Math.PI * 2;
          cam.position.set(Math.sin(a) * 4, 0, Math.cos(a) * 4), cam.lookAt(0, 0, 0), cam.updateMatrixWorld();
          target.viewport.set(y * cell, p * cell, cell, cell), target.scissor.set(y * cell, p * cell, cell, cell);
          renderer.setRenderTarget(target);
          renderer.render(scene, cam);
        }
        scene.remove(mesh);
      });
      target.viewport.set(0, 0, W, H), target.scissor.set(0, 0, W, H), (target.scissorTest = false);
    }
    bodies.forEach((b) => b.geometry.dispose());
    renderer.setRenderTarget(was.rt), (renderer.autoClear = was.auto), renderer.setClearColor(was.clear, was.a), (renderer.shadowMap.autoUpdate = was.sh);
  }
  paint();
  renderer.domElement.addEventListener("webglcontextrestored", paint); // (new graphics, as when a headset's on another chip: every crowd's pictures are taken again)
  return { made: made.texture, facing: facing.texture };
}

/** spots: [x, y, z, facing] each; colors(i) → { primary, secondary, accent }; scale: a fan's size next to an athlete. */
export async function createFans(renderer, spots, colors, { scale = 0.62 } = {}) {
  const tex = await photograph(renderer);
  if (!tex || !spots.length) return null;
  const n = spots.length, g = new THREE.InstancedBufferGeometry(), c = new THREE.Color();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(n * 4), how = new Float32Array(n * 4), tint = [0, 1, 2].map(() => new Uint8Array(n * 3));
  const box = new THREE.Box3(), v = new THREE.Vector3();
  for (const [i, [x, y, z, f]] of spots.entries()) {
    if (i % 512 === 511) await breath();
    at.set([x, y, z, f], i * 4);
    how.set([scale * (0.92 + 0.16 * Math.random()), Math.random(), Math.random(), Math.atan2(x, z) / (Math.PI * 2) + 0.5], i * 4);
    const t = colors(i);
    [t.primary, t.secondary, t.accent].forEach((hex, k) => (c.set(hex), tint[k].set([c.r * 255, c.g * 255, c.b * 255], i * 3)));
    box.expandByPoint(v.set(x, y, z));
  }
  g.setAttribute("iAt", new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute("iHow", new THREE.InstancedBufferAttribute(how, 4));
  ["iP", "iS", "iA"].forEach((k, j) => g.setAttribute(k, new THREE.InstancedBufferAttribute(tint[j], 3, true)));
  g.instanceCount = n;
  g.boundingSphere = box.expandByScalar(2).getBoundingSphere(new THREE.Sphere());
  const U = { uMade: { value: tex.made }, uFacing: { value: tex.facing }, uT: { value: 0 }, uExcite: { value: 0 }, uWave: { value: -9 } };
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, alphaToCoverage: true });
  m.name = "Fans";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
      attribute vec4 iAt, iHow; attribute vec3 iP, iS, iA; uniform float uT, uExcite, uWave;
      varying vec2 vCell; varying vec3 vP, vS, vA, vRight, vUpV, vFwd; varying float vFlash; varying vec2 vQ;
      float h1(float n) { return fract(sin(n) * 43758.5453); }`)
      .replace("#include <begin_vertex>", `
      vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz, to = eye - iAt.xyz;
      float a = atan(to.x, to.z), rel = a - iAt.w, cellX = mod(floor(rel / 6.2831853 * ${YAWS}.0 + 0.5), ${YAWS}.0);
      // what this fan does now: changes their mind every couple of seconds, the livelier the game the sooner and the higher
      float slot = floor(uT * (0.35 + 0.8 * uExcite) + iHow.y * 7.0), r = h1(slot * 12.9 + iHow.z * 78.2), near = abs(fract(iHow.w - uWave + 0.5) - 0.5);
      float wave = uWave > -1.0 ? smoothstep(0.045, 0.0, near) : 0.0, up = max(wave, step(r, uExcite * 1.15 - 0.05));
      float pose = up > 0.5 ? 2.0 : r > 0.86 ? 1.0 : 0.0;
      float beat = uT * (2.2 + 4.5 * uExcite + iHow.y) + iHow.z * 6.28, hop = up * abs(sin(beat)) * (0.1 + 0.26 * uExcite) + 0.22 * wave;
      vec3 rt = vec3(cos(a), 0.0, -sin(a)), top = normalize(mix(vec3(0.0, 1.0, 0.0), cross(normalize(to), rt), 0.3));
      top += rt * 0.05 * sin(beat * 0.5) * (1.0 + uExcite);
      vec3 transformed = iAt.xyz + (rt * position.x * ${SPAN.toFixed(3)} + top * (position.y * ${SPAN.toFixed(3)} + ${LOW.toFixed(3)})) * iHow.x + vec3(0.0, hop, 0.0);
      vCell = vec2((cellX + position.x + 0.5) / ${YAWS}.0, (pose + position.y) / ${POSES.length}.0);
      vP = iP; vS = iS; vA = iA; vQ = position.xy;
      vRight = normalize((modelViewMatrix * vec4(rt, 0.0)).xyz); vUpV = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vFwd = cross(vRight, vUpV);
      vFlash = step(0.9992 - 0.0035 * uExcite, h1(floor(uT * 9.0 + iHow.y * 9.0) * 3.7 + iHow.z * 511.0)) * step(0.02, uExcite);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uMade, uFacing; varying vec2 vCell, vQ; varying vec3 vP, vS, vA, vRight, vUpV, vFwd; varying float vFlash;")
      .replace("#include <color_fragment>", `
      vec4 made = texture2D(uMade, vCell), face = texture2D(uFacing, vCell);
      float al = clamp((made.a - 0.5) / max(fwidth(made.a), 0.0001) + 0.5, 0.0, 1.0);
      if (al < 0.05) discard;
      made.rgb /= max(made.a, 0.01); face.rgb /= max(face.a, 0.01);
      float own = clamp(1.0 - made.r - made.g - made.b, 0.0, 1.0);
      diffuseColor = vec4(made.r * vP + made.g * vS + made.b * vA + own * face.b * face.b, al);
      diffuseColor.rgb *= 0.42 + 0.42 * smoothstep(0.0, 0.45, vQ.y); // (down among the seats it's darker)`)
      .replace("#include <normal_fragment_maps>", "{ vec2 q = face.xy * 2.0 - 1.0; normal = normalize(vRight * q.x + vUpV * q.y + vFwd * sqrt(max(0.05, 1.0 - dot(q, q)))); }")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vFlash * vec3(9.0, 9.5, 10.0) * smoothstep(0.1, 0.0, length(vQ - vec2(0.1, 0.5)));");
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "fans";
  mesh.receiveShadow = true;
  let quiet = 20;
  return {
    mesh,
    tick(dt, excite = 0) {
      U.uT.value += dt;
      U.uExcite.value += (excite - U.uExcite.value) * (1 - Math.exp(-dt * (excite > U.uExcite.value ? 7 : 1.2)));
      // a wave round the ground when nothing much is on
      if (U.uWave.value > -1) (U.uWave.value += dt / 11) > 1.1 && (U.uWave.value = -9);
      else if (excite < 0.3 && (quiet -= dt) < 0) (quiet = 45 + 50 * Math.random()), (U.uWave.value = 0);
    },
    dispose: () => (g.dispose(), m.dispose()),
  };
}
