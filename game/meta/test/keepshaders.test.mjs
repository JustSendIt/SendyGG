// What keepShaders (public/js/engine/keepshaders.js) saves is only the asking: the graphics chip must get the very same
// commands, one for one. The real three.js draws a small world here, on a chip that writes down all it's told.
//   node --test game/meta/test/keepshaders.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FOUND, keepShaders } from "../../public/js/engine/keepshaders.js";

const KIND = { float: 0x1406, vec2: 0x8b50, vec3: 0x8b51, vec4: 0x8b52, mat3: 0x8b5b, mat4: 0x8b5c, int: 0x1404, bool: 0x8b56, sampler2D: 0x8b5e };
/** A graphics chip that says yes to all, and writes down each draw with everything it's drawn by: shader, numbers, settings. */
function chip() {
  const draws = [], ids = {}, text = new Map(), parts = new Map(), values = new Map(), set = new Map(), made = { n: 0 }, units = new Map();
  let now = null, vao = null, unit = "TEXTURE0", buf = null;
  const at = (name) => Object.freeze({ name, id: (ids[name] = (ids[name] ?? 0) + 1) }), hooks = new Map();
  const asked = new Map(), declared = (p, word) => {
    const seen = new Map(), key = `${p.id} ${word}`;
    if (asked.has(key)) return asked.get(key);
    for (const s of parts.get(p) ?? []) for (const [, type, name] of (text.get(s) ?? "").matchAll(new RegExp(`^\\s*${word}\\s+(?:highp |mediump |lowp )?(\\w+)\\s+(\\w+)\\s*;`, "gm"))) if (KIND[type]) seen.set(name, KIND[type]);
    // (the lamps: a list of { direction or position, color })
    if (word === "uniform") for (const s of parts.get(p) ?? []) for (const [, what, name, n] of (text.get(s) ?? "").matchAll(/^\s*uniform (Directional|Point)Light (\w+)\[ (\d+) \];/gm)) for (let i = 0; i < +n; i++) for (const part of [what === "Point" ? "position" : "direction", "color"]) seen.set(`${name}[${i}].${part}`, KIND.vec3);
    return asked.set(key, [...seen]).get(key);
  };
  const does = {
    getContextAttributes: () => ({ alpha: true, antialias: false }), isContextLost: () => false, getSupportedExtensions: () => [],
    getExtension: () => null, getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (k) => (k === "VERSION" ? "WebGL 2.0" : k === "SHADING_LANGUAGE_VERSION" ? "WebGL GLSL ES 3.00" : /VIEWPORT|SCISSOR_BOX/.test(k) ? new Int32Array([0, 0, 64, 64]) : 32),
    createShader: () => at("shader"), createProgram: () => (made.n++, at("program")), createTexture: () => at("texture"), createBuffer: () => at("buffer"), createVertexArray: () => at("vao"), createFramebuffer: () => at("fb"), createRenderbuffer: () => at("rb"),
    shaderSource: (s, t) => void text.set(s, t), attachShader: (p, s) => void parts.set(p, [...(parts.get(p) ?? []), s]),
    getProgramParameter: (p, k) => (k === "ACTIVE_UNIFORMS" ? declared(p, "uniform").length : k === "ACTIVE_ATTRIBUTES" ? declared(p, "attribute").length : true),
    getActiveUniform: (p, i) => { const [name, type] = declared(p, "uniform")[i]; return { name, type, size: 1 }; }, getActiveAttrib: (p, i) => { const [name, type] = declared(p, "attribute")[i]; return { name, type, size: 1 }; },
    getUniformLocation: (p, name) => ({ p, name }), getAttribLocation: (p, name) => declared(p, "attribute").findIndex(([n]) => n === name), getProgramInfoLog: () => "", getShaderInfoLog: () => "", checkFramebufferStatus: () => "FRAMEBUFFER_COMPLETE", getError: () => 0,
    useProgram: (p) => void (now = p), bindVertexArray: (v) => void (vao = v), activeTexture: (u) => void (unit = u), bindTexture: (k, t) => void units.set(`${unit} ${k}`, t?.id),
    bindBuffer: (k, b) => void (k === "ARRAY_BUFFER" ? (buf = b) : hooks.set(vao, { ...hooks.get(vao), index: b?.id })), vertexAttribPointer: (i, ...a) => void hooks.set(vao, { ...hooks.get(vao), [`point ${i}`]: `${buf?.id} ${a}` }),
  };
  const plain = (v) => (ArrayBuffer.isView(v) || Array.isArray(v) ? Array.from(v) : v && typeof v === "object" ? v.id : v);
  const draw = (k, a) => draws.push({ draw: [k, ...a.map(plain)], text: (parts.get(now) ?? []).map((s) => text.get(s)), numbers: Object.fromEntries([...(values.get(now) ?? [])].sort(([x], [y]) => (x < y ? -1 : 1))), points: hooks.get(vao), pictures: [...units].sort().join(), settings: [...set].sort().map((e) => e.join()).join(" ") });
  const other = (k) => (...a) => {
    if (k.startsWith("draw") && k !== "drawBuffers") draw(k, a);
    else if (k.startsWith("uniform")) (values.get(now) ?? values.set(now, new Map()).get(now)).set(a[0].name, a.slice(1).map(plain).flat());
    else if (k === "enable" || k === "disable") set.set(a[0], k);
    else if (/^(blend|depth|cull|front|color|polygon|stencil|line|view|scissor|bindFrame)/.test(k)) set.set(k, a.map(plain));
  };
  return { g: new Proxy({}, { get: (_, k) => (typeof k !== "string" ? undefined : /^[A-Z][A-Z0-9_]+$/.test(k) ? k : (does[k] ??= other(k))) }), draws, made };
}
/** Some of everything a material may be worn by. → { scene, step(i) } */
function world() {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), bare = new THREE.BufferGeometry().setAttribute("position", box.attributes.position).setIndex(box.index), M4 = new THREE.Matrix4();
  const wall = new THREE.MeshStandardMaterial({ color: "#88aa66", roughness: 0.7 }), glass = new THREE.MeshStandardMaterial({ color: "#aaccff", transparent: true, opacity: 0.4, side: THREE.DoubleSide }), glow = new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const own = new THREE.MeshStandardMaterial({ color: "#cc8844" }), T = { value: 0 };
  own.onBeforeCompile = (s) => ((s.uniforms.uT = T), (own.userData.sh = s), (s.vertexShader = `uniform float uT;\n${s.vertexShader}`)), (own.customProgramCacheKey = () => "own");
  const row = (m, n, color) => { const o = new THREE.InstancedMesh(box, m, n); for (let i = 0; i < n; i++) o.setMatrixAt(i, M4.makeTranslation(i * 2 - 4, 1, -6)), color && o.setColorAt(i, new THREE.Color(i / n, 0.5, 0.2)); return o; };
  const add = (o, x, z) => (o.position.set(x, 0, z), scene.add(o), o), all = [];
  for (let i = 0; i < 4; i++) for (const m of [wall, own, glass, glow]) all.push(add(new THREE.Mesh(i === 3 ? bare : box, m), i * 2 - 3, -5 - i), add(row(m, 3 + i, i % 2 === 1), 0, -8 - i * 2));
  for (const o of all) (o.castShadow = o.receiveShadow = true);
  // (one with a number of its own only for its rows, and those drawn first)
  const some = new THREE.MeshStandardMaterial({ color: "#557799" });
  (some.onBeforeCompile = (s) => s.instancing && ((s.uniforms.uB = T), (s.vertexShader = `uniform float uB;\n${s.vertexShader}`))), (some.customProgramCacheKey = () => "some");
  (add(row(some, 3, false), 1, -6).renderOrder = -1), add(new THREE.Mesh(box, some), 2, -15);
  const sun = new THREE.DirectionalLight("#ffffff", 2), lamp = new THREE.PointLight("#ffcc88", 3), sky = new THREE.AmbientLight("#8899aa", 1);
  sun.position.set(3, 9, 4), (sun.castShadow = true), scene.add(sun, sky);
  return { scene, all, wall, step(i) {
    T.value = i, (glass.opacity = 0.3 + (i % 5) * 0.1);
    if (i === 4) scene.add(lamp); // (a light joins: every lit shader is another)
    if (i === 6) scene.remove(lamp);
    if (i === 8) (wall.map = new THREE.DataTexture(new Uint8Array(4), 1, 1)), (wall.map.needsUpdate = wall.needsUpdate = true);
    if (i === 9) (glass.roughness = 0.1), (glass.needsUpdate = true);
    if (i === 12) scene.fog = new THREE.Fog("#ffffff", 5, 60);
    if (i === 13) glow.color.set("#ff00aa"), (all[3].visible = false);
    if (i === 16) (glass.side = THREE.FrontSide), (glass.needsUpdate = true);
    if (i === 17) (glass.side = THREE.DoubleSide), (glass.needsUpdate = true);
    if (i === 20) scene.environment = Object.assign(new THREE.Texture(), { mapping: THREE.CubeUVReflectionMapping, image: { width: 768, height: 1024 } });
  } };
}
/** Twenty-eight pictures of it, something else in every fourth. → each one's draws, how often a shader was looked up for it, and how many were made */
function pictures(keep) {
  const { g, draws, made } = chip(), canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
  const r = new THREE.WebGLRenderer({ canvas, context: g }), W = world(), other = world(), cam = new THREE.PerspectiveCamera(70, 1, 0.1, 100), out = [], asked = [], KEY = THREE.Material.prototype.customProgramCacheKey;
  r.shadowMap.enabled = true;
  // (a second scene with the same walls, but only in rows, and lit its own way)
  for (const o of other.all) if (o.material === other.wall) o.isInstancedMesh ? (o.material = W.wall) : other.scene.remove(o);
  other.scene.children.filter((o) => o.isLight).forEach((l) => (l.color.set("#ff2200"), (l.castShadow = false)));
  if (keep) keepShaders(r);
  let n = 0;
  THREE.Material.prototype.customProgramCacheKey = function () { return n++, KEY.call(this); };
  try {
    for (let i = 0; i < 28; i++) {
      W.step(i), (draws.length = n = 0);
      cam.position.x = i * 0.1, cam.updateMatrixWorld();
      if (i >= 24) r.render(other.scene, cam);
      r.render(W.scene, cam);
      out.push(draws.slice()), asked.push(n);
    }
  } finally {
    THREE.Material.prototype.customProgramCacheKey = KEY;
  }
  return { out, asked, made: made.n };
}

test("a shader kept for every kind of thing: each draw is the very same, and it's looked up only when something has changed", () => {
  const plain = pictures(false), kept = pictures(true);
  assert.ok(plain.out[3].length > 40 && new Set(plain.out[3].map((d) => d.text.join())).size > 8, "a world worth the test");
  assert.ok(plain.out[3].every((d) => Object.keys(d.numbers).length > 2 && Object.keys(d.points).length > 1));
  const lit = (i) => new Set(plain.out[i].filter((d) => d.numbers["directionalLights[0].color"]).map((d) => `${d.numbers["directionalLights[0].color"]} ${d.numbers.ambientLightColor}`)).size;
  assert.deepEqual([lit(3), lit(26)], [1, 2], "and in the last pictures one lit two ways");
  for (let i = 0; i < plain.out.length; i++) {
    assert.equal(kept.out[i].length, plain.out[i].length, `picture ${i}`);
    plain.out[i].forEach((d, k) => { for (const what in d) assert.deepEqual(kept.out[i][k][what], d[what], `picture ${i}, draw ${k}: ${what}`); });
  }
  for (let i = 3; i < 24; i += 4) assert.ok(plain.asked[i] > 16, `three.js asks ${plain.asked[i]} times`), assert.equal(kept.asked[i], 0, `picture ${i}: ${kept.asked}`);
  for (const i of [4, 8, 12]) assert.ok(kept.asked[i] > 0, "and it does ask when something has changed");
  assert.ok(kept.made <= plain.made, `${kept.made} shaders made, not ${plain.made}`);
});

test("what's kept is all that three.js sets when it looks a shader up", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../../public/vendor/three/build/three.module.js", import.meta.url), "utf8"), body = (name) => { const i = src.indexOf(`function ${name}(`), j = src.indexOf("\n\t\t}\n", i); return src.slice(i, j); };
  const sets = new Set([...`${body("getProgram")}${body("updateCommonMaterialProperties")}`.matchAll(/materialProperties\.(\w+)\s*=[^=]/g)].map((m) => m[1]));
  for (const k of ["programs", "uniforms"]) assert.ok(sets.delete(k)); // (one for all kinds)
  assert.deepEqual([...sets].filter((k) => !FOUND.includes(k)), []);
  assert.deepEqual(FOUND.filter((k) => !sets.has(k)), ["__version"]);
});
