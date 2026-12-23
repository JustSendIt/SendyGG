// Sendling auras (public/js/meta/aura.js): only in the dark (the owner: "only have the aura show when it's dark out"),
// fading in with the dusk; the colours follow the Sendling's own tints (a dark or grey body glows in its brightest
// other tint), every aura in sight costs the same two draw calls, and your light shines only with the shadow map (so
// Low and Auto's last steps fall back to the pool of light under you), never casting a shadow.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { AURA, auraColors, createAuras, selfLit } from "../../public/js/meta/aura.js";
import { rimify, toy } from "../../public/js/meta/mats.js";

const PACKS = JSON.parse(readFileSync(new URL("../../public/meta/sendling-looks.json", import.meta.url))).tintPacks;
const hsl = (hex) => new THREE.Color(hex).getHSL({}, THREE.SRGBColorSpace);
const hueOf = (hex) => hsl(hex).h;
const near = (a, b, d = 0.04) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b)) < d;

test("an aura glows in the Sendling's own colours, bright enough to see", () => {
  for (const p of PACKS) {
    const c = auraColors({ primary: p.Tint_Primary, secondary: p.Tint_Secondary, accent: p.Tint_Accent });
    for (const hex of [c.core, c.edge]) {
      assert.match(hex, /^#[0-9a-f]{6}$/, p.name);
      const { s, l } = hsl(hex);
      assert.ok(l >= 0.5 && l <= 0.72, `${p.name}: ${hex} lightness ${l.toFixed(2)}`);
      assert.ok(s >= 0.3, `${p.name}: ${hex} saturation ${s.toFixed(2)}`);
    }
  }
  // the body's colour leads: Orange Soda glows orange, rimmed in its blue accent
  const soda = auraColors({ primary: "#ffa22b", secondary: "#ffe0a8", accent: "#2f6bff" });
  assert.ok(near(hueOf(soda.core), hueOf("#ffa22b")), soda.core);
  assert.ok(near(hueOf(soda.edge), hueOf("#2f6bff")), soda.edge);
  // a dark body (Liquorice) glows in its accent; Midnight in its cyan
  assert.ok(near(hueOf(auraColors({ primary: "#3b3344", secondary: "#5f566e", accent: "#ff2e63" }).core), hueOf("#ff2e63")));
  assert.ok(near(hueOf(auraColors({ primary: "#262c5e", secondary: "#414a96", accent: "#00e5ff" }).core), hueOf("#00e5ff")));
  // nothing to go on, or all grey: still a glow, never black
  for (const t of [null, {}, { primary: "nope" }, { primary: "#808080", secondary: "#777777", accent: "#888888" }, { primary: "#000000" }]) {
    const c = auraColors(t);
    assert.ok(hsl(c.core).l >= 0.5, JSON.stringify(t));
  }
});

const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 4, 8);
const tints = { primary: "#3d5cff", secondary: "#93a6ff", accent: "#ff9a3d" };

test("every aura in sight is one of two instanced draws, and yours brings one shadowless light", () => {
  const scene = new THREE.Scene();
  const a = createAuras({ scene, groundAt: () => 0 });
  const lights = [], meshes = [];
  scene.traverse((o) => (o.isLight ? lights.push(o) : o.isMesh && meshes.push(o)));
  assert.equal(lights.length, 1);
  assert.equal(lights[0].castShadow, false);
  assert.ok(meshes.every((m) => m.isInstancedMesh && !m.castShadow && m.material.blending === THREE.AdditiveBlending && !m.material.depthWrite));
  // a night with you and 30 others round you: two meshes, however many there are
  a.begin(camera, 1, 0, true);
  a.mine(new THREE.Vector3(0, 0, 0), tints, true, 0);
  for (let i = 0; i < 30; i++) a.add(new THREE.Vector3(Math.cos(i) * 10, 0, Math.sin(i) * 10), { primary: "#ff2bd6" }, i);
  a.end();
  assert.equal(a.shell.count, 31);
  assert.equal(a.pool.count, 30); // (your light lights the ground under you: no pool for you)
  assert.equal(meshes.length, 2);
  const st = a.stats();
  assert.equal(st.lit, true);
  assert.equal(st.intensity, AURA.light.intensity);
  assert.equal(st.color, `#${new THREE.Color(auraColors(tints).core).getHexString()}`);
});

test("only in the dark: none by day, fading in with the dusk, full at night", () => {
  const scene = new THREE.Scene();
  const a = createAuras({ scene, groundAt: () => 0 });
  const at = (dark) => {
    a.begin(camera, dark, 0, true);
    a.mine(new THREE.Vector3(), tints, true, 0);
    a.add(new THREE.Vector3(5, 0, 0), tints, 1);
    a.end();
    return { ...a.stats(), shown: a.shell.visible || a.pool.visible };
  };
  const day = at(0);
  assert.equal(day.intensity, 0);
  assert.equal(day.shown, false);
  assert.equal(day.glows, 0);
  assert.equal(a.light.visible, true); // (kept in the scene at nothing: no shader rebuild at every dusk and dawn)
  const dusk = at(0.3), night = at(1);
  assert.ok(dusk.intensity > 0 && dusk.intensity < night.intensity, `${dusk.intensity} < ${night.intensity}`);
  assert.equal(dusk.glows, 2);
  assert.equal(night.intensity, AURA.light.intensity);
  // back to day: gone again
  assert.equal(at(0).intensity, 0);
  assert.equal(a.shell.visible, false);
});

test("no shadow map (Low, Auto's last steps): no light, a pool of light under you instead", () => {
  const scene = new THREE.Scene();
  const a = createAuras({ scene, groundAt: () => 0 });
  a.shadows(0);
  a.begin(camera, 1, 0, true);
  a.mine(new THREE.Vector3(), tints, true, 0);
  a.end();
  assert.equal(a.light.visible, false);
  assert.equal(a.pool.count, 1);
  a.shadows(2048);
  assert.equal(a.light.visible, true);
});

test("your aura off (L, the owner: \"turn off a sendlings aura whenever\"): your glow and light go, the others' stay, no rebuild", () => {
  const scene = new THREE.Scene();
  const a = createAuras({ scene, groundAt: () => 0 });
  const night = () => {
    a.begin(camera, 1, 0, true);
    a.mine(new THREE.Vector3(), tints, true, 0);
    a.add(new THREE.Vector3(3, 0, 0), tints, 1);
    a.end();
  };
  night();
  assert.equal(a.shell.count, 2);
  assert.equal(a.light.intensity, AURA.light.intensity);
  a.on = false;
  night();
  assert.equal(a.light.intensity, 0, "your light at nothing");
  assert.equal(a.light.visible, true, "still in the scene: hiding it would rebuild every lit material at each press");
  assert.equal(a.shell.count, 1, "only the other player's glow");
  assert.equal(a.pool.count, 1, "and their pool of light");
  a.on = true;
  night();
  assert.equal(a.shell.count, 2);
  assert.equal(a.light.intensity, AURA.light.intensity);
});

test("a glow never veils the view or gives a far player away", () => {
  const scene = new THREE.Scene();
  const a = createAuras({ scene });
  // the camera inside your glow (pushed in by a wall, first person): none drawn
  camera.position.set(0, 1, 0.3);
  a.begin(camera, 1, 0, true);
  a.mine(new THREE.Vector3(), tints, true, 0);
  a.add(new THREE.Vector3(0, 0, 0.5), tints, 1);
  a.add(new THREE.Vector3(500, 0, 0), tints, 2); // far past the render distance
  a.end();
  assert.equal(a.shell.count, 0);
  camera.position.set(0, 4, 8);
  // more than the most: the rest are left out, nothing overflows
  a.begin(camera, 1, 0, true);
  for (let i = 0; i < AURA.max + 10; i++) a.add(new THREE.Vector3(i % 7, 0, -i), tints, i);
  a.end();
  assert.equal(a.shell.count, AURA.max);
});

test("the glow round a Sendling is 1.5 times its size, about its middle (the owner, 2026-12-05)", () => {
  // the Sendling's size as the model has it: its bounds at the height it's fitted to (avatar.js), arm tip to arm tip
  const man = JSON.parse(readFileSync(new URL("../../public/models/meta/manifest.json", import.meta.url)));
  const glb = readFileSync(new URL(`../../public/models/meta/${man.avatar.file}`, import.meta.url));
  const j = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const box = new THREE.Box3();
  const walk = (i, parent) => {
    const n = j.nodes[i], m = new THREE.Matrix4();
    if (n.matrix) m.fromArray(n.matrix);
    else m.compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1])));
    m.premultiply(parent);
    if (n.mesh != null && !/Flame/.test(n.name ?? "")) for (const p of j.meshes[n.mesh].primitives) {
      const a = j.accessors[p.attributes.POSITION];
      box.union(new THREE.Box3(new THREE.Vector3(...a.min), new THREE.Vector3(...a.max)).applyMatrix4(m));
    }
    for (const c of n.children ?? []) walk(c, m);
  };
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, new THREE.Matrix4());
  const k = man.avatar.height / (box.max.y - box.min.y);
  assert.ok(Math.abs((box.max.x - box.min.x) * k - AURA.sendling.w) < 0.05, `the Sendling is ${((box.max.x - box.min.x) * k).toFixed(2)} m wide`);
  assert.equal(AURA.sendling.h, man.avatar.height);
  assert.equal(AURA.size, 1.5);
  assert.ok(Math.abs(AURA.shell.r * 2 - 1.5 * AURA.sendling.w) < 1e-9 && Math.abs(AURA.shell.h * 2 - 1.5 * AURA.sendling.h) < 1e-9);
  assert.equal(AURA.shell.y, AURA.sendling.h / 2);
  // and the mesh is that size
  const a = createAuras({ scene: new THREE.Scene() });
  a.shell.geometry.computeBoundingBox();
  const g = a.shell.geometry.boundingBox;
  assert.ok(Math.abs(g.max.x - g.min.x - 1.5 * AURA.sendling.w) < 0.01 && Math.abs(g.max.y - g.min.y - 1.5 * AURA.sendling.h) < 0.01);
  assert.ok(Math.abs((g.max.y + g.min.y) / 2 - AURA.sendling.h / 2) < 0.01);
});

test("your own Sendling takes only a soft share of your light (the owner: \"Reduce the shine glare off the sendling from the aura\")", () => {
  // the patch: lit materials only, keeps what was there (a rim's patch and its program key), again after a rim comes later
  const body = toy("#f4f6f0");
  assert.equal(selfLit(body), true);
  assert.equal(selfLit(body), false, "once");
  assert.equal(selfLit(new THREE.MeshBasicMaterial()), false, "an unlit one has no light to soften");
  assert.match(body.customProgramCacheKey(), /toyRim2\|auraSelf1$/);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  body.onBeforeCompile(shader, null);
  assert.match(shader.fragmentShader, /uniform vec3 rimColor/, "the rim's own patch still runs");
  assert.match(shader.fragmentShader, /directLight\.color \*= auraSelfK\( pointLight\.position, geometryPosition \);/);
  assert.equal(shader.fragmentShader.includes("#include <lights_fragment_begin>"), false);
  assert.ok(shader.uniforms.auraSelf && shader.uniforms.auraBody);
  const later = new THREE.MeshStandardMaterial();
  selfLit(later);
  rimify(later); // (a worn piece rimmed after: the next pass patches it again, rim and all)
  assert.equal(selfLit(later), true);
  assert.match(later.customProgramCacheKey(), /toyRim2\|auraSelf1$/);

  // each frame: your light and your middle, where the shaders see them, and your Sendling's share
  const scene = new THREE.Scene();
  const a = createAuras({ scene });
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), toy("#262c5e")));
  a.self(root);
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 4, 8);
  cam.lookAt(0, 1, 0);
  cam.updateMatrixWorld();
  a.begin(cam, 1, 0, true);
  a.mine(new THREE.Vector3(2, 0, -1), tints, true, 0);
  a.end();
  assert.ok(root.children[0].material.userData.auraSelf, "what you are and wear is patched");
  const u = shader.uniforms;
  const lightView = a.light.position.clone().applyMatrix4(cam.matrixWorldInverse);
  assert.ok(new THREE.Vector3(u.auraSelf.value.x, u.auraSelf.value.y, u.auraSelf.value.z).distanceTo(lightView) < 1e-6);
  assert.equal(u.auraSelf.value.w, AURA.self.k);
  assert.ok(AURA.self.k > 0 && AURA.self.k < 0.35, "a soft fill: its colours read, nothing blows out");
  const mid = new THREE.Vector3(2, AURA.shell.y, -1).applyMatrix4(cam.matrixWorldInverse);
  assert.ok(new THREE.Vector3(u.auraBody.value.x, u.auraBody.value.y, u.auraBody.value.z).distanceTo(mid) < 1e-6);
  assert.ok(AURA.self.reach > AURA.sendling.h / 2 && AURA.self.reach < 2.5, "its whole body and what it wears, not the players beside it");
});
