// Fountains for the kit's castles (catalogue.js KITS "fountaintiered", "fountainrill"): stone basins and bowls from
// the castle's own materials, water that moves (a surface of rippling, glinting water: its normals stirred where
// each fragment is, brighter at a grazing look; falling sheets and arcing jets streaked with running foam), spray
// where the water lands (fx.js), and its sound where it is (ambience.js "fountain", louder as you come close).
//
//   const f = buildFountain(ref, palette)  → { group, solids, door, height, spouts: [{ x, y, z, r }], sound: { x, y, z } }
//   waterTime.value = t every frame (install.js); the spouts are where spray is thrown
import * as THREE from "three";
import { castleMats } from "./castle.js";
import { Batch } from "/realm/citadel/kit.js";

export const waterTime = { value: 0 };
const HASH = `
float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }`;

/** Still or gently stirred water in a basin: its colour, and how fast it flows (along +x: a rill's channel). */
function surfaceMaterial(color, flow = 0) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.06, metalness: 0.05, transparent: true, opacity: 0.86, name: "kitWater" });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = waterTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWW;").replace("#include <project_vertex>", "#include <project_vertex>\nvWW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWW;\nuniform float uT;\n${HASH}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        vec2 wp = vWW.xz * 1.7 - vec2(uT * ${(flow * 1.4).toFixed(2)}, 0.0);
        float e = 0.08;
        float h0 = wn(wp + uT * 0.6) * 0.6 + wn(wp * 2.7 - uT * 1.1) * 0.4;
        float hx = wn(wp + vec2(e, 0.0) + uT * 0.6) * 0.6 + wn((wp + vec2(e, 0.0)) * 2.7 - uT * 1.1) * 0.4;
        float hz = wn(wp + vec2(0.0, e) + uT * 0.6) * 0.6 + wn((wp + vec2(0.0, e)) * 2.7 - uT * 1.1) * 0.4;
        vec3 wN = normalize(vec3((h0 - hx) * 2.2, 1.0, (h0 - hz) * 2.2));
        normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);`,
      )
      .replace(
        "#include <opaque_fragment>",
        `float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), -normal), 0.0, 1.0), 3.0);
        outgoingLight = mix(outgoingLight, vec3(0.78, 0.86, 0.92), fres * 0.55);
        diffuseColor.a = mix(diffuseColor.a, 1.0, fres * 0.6);
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `kitwater:${flow}`;
  return m;
}
/** Falling water: a sheet or a jet, streaked with foam that runs down it (its uv's v), nearly white where it's fast. */
function fallingMaterial(speed = 2.6) {
  const m = new THREE.MeshStandardMaterial({ color: "#d6e8f0", roughness: 0.15, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, name: "kitFalls" });
  m.defines = { USE_UV: "" };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = waterTime;
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nuniform float uT;\n${HASH}`).replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float st = wn(vec2(vUv.x * 46.0, vUv.y * 5.0 + uT * ${speed.toFixed(2)})) * 0.65 + wn(vec2(vUv.x * 120.0, vUv.y * 14.0 + uT * ${(speed * 1.7).toFixed(2)})) * 0.35;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), smoothstep(0.45, 0.85, st) * 0.8);
      diffuseColor.a *= 0.35 + 0.75 * st;`,
    );
  };
  m.customProgramCacheKey = () => `kitfalls:${speed}`;
  return m;
}
/** A sea of the same water (a contained land's, at its shore). */
export const seaMaterial = (color) => surfaceMaterial(color);
let WM = null;
const waterMats = (color) => {
  WM ??= new Map();
  if (!WM.has(color)) WM.set(color, { still: surfaceMaterial(color), flow: surfaceMaterial(color, 1), falls: fallingMaterial() });
  return WM.get(color);
};
// a room's lavabo (castle.js "roomfountain"): the fountains' own water, shared
export const basinWater = (color) => waterMats(color).still;
export const basinFalls = (color) => waterMats(color).falls;

/** Stone from the castle's own material (via a batch), water meshes added beside it. */
function stoneOf() {
  const b = new Batch();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
  const prims = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 32),
    bowl: new THREE.CylinderGeometry(1, 0.55, 1, 32),
    foot: new THREE.CylinderGeometry(0.55, 1, 1, 32),
  };
  const raw = Object.fromEntries(Object.entries(prims).map(([k, g]) => [k, { pos: g.toNonIndexed().attributes.position.array, nrm: g.toNonIndexed().attributes.normal.array }]));
  return {
    put(p, color, x, y, z, sx, sy, sz, ry = 0) {
      M.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), S.set(sx, sy, sz));
      b.raw("stone", raw[p], M, new THREE.Color(color));
    },
    flush: (group) => b.flush(group, castleMats()),
  };
}
/** A ring of stone blocks (a basin's or a bowl's wall). */
function ring(st, color, r, y, h, thick = 0.45, n = 28) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    st.put("box", color, Math.sin(a) * r, y + h / 2, Math.cos(a) * r, ((Math.PI * 2 * r) / n) * 1.04, h, thick, a);
  }
}

const BUILD = {
  /** A round basin, a fluted shaft, two bowls one over another, a jet at the top; each bowl overflows in a sheet. */
  fountaintiered(P, group) {
    const st = stoneOf(), W = waterMats(P.water);
    const spouts = [];
    ring(st, P.stone, 5.2, 0, 0.85, 0.55, 40);
    st.put("cyl", P.stone, 0, 0.05, 0, 5.3, 0.1, 5.3);
    st.put("foot", P.stone, 0, 0.9, 0, 1.0, 1.8, 1.0);
    st.put("cyl", P.stone, 0, 2.3, 0, 0.42, 1.8, 0.42);
    st.put("bowl", P.stone, 0, 3.45, 0, 2.6, 0.55, 2.6);
    st.put("cyl", P.stone, 0, 4.2, 0, 0.3, 1.4, 0.3);
    st.put("bowl", P.stone, 0, 5.1, 0, 1.4, 0.4, 1.4);
    st.flush(group);
    const add = (mesh, y) => {
      mesh.position.y = y;
      mesh.renderOrder = 2;
      group.add(mesh);
    };
    add(new THREE.Mesh(new THREE.CircleGeometry(4.95, 48).rotateX(-Math.PI / 2), W.still), 0.68);
    add(new THREE.Mesh(new THREE.CircleGeometry(2.45, 40).rotateX(-Math.PI / 2), W.still), 3.68);
    add(new THREE.Mesh(new THREE.CircleGeometry(1.3, 32).rotateX(-Math.PI / 2), W.still), 5.27);
    // the sheets over each bowl's lip, flaring as they fall
    add(new THREE.Mesh(new THREE.CylinderGeometry(2.62, 2.9, 3.0, 48, 1, true), W.falls), 2.2);
    add(new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.6, 1.55, 40, 1, true), W.falls), 4.55);
    // the jet: up, and falling back into the top bowl
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 1.6, 12, 1, true), W.falls);
    jet.position.y = 6.05;
    group.add(jet);
    spouts.push({ x: 0, y: 0.75, z: 0, r: 2.8 }, { x: 0, y: 3.75, z: 0, r: 1.5 }, { x: 0, y: 5.35, z: 0, r: 0.5 });
    return { solids: [{ t: "circle", x: 0, z: 0, r: 5.4, y0: 0, y1: 0.85 }, { t: "circle", x: 0, z: 0, r: 1.1, y0: 0, y1: 5.3 }], door: [0, 6.6], height: 6.8, spouts, sound: { x: 0, y: 1.5, z: 0 } };
  },
  /** A long stone rill: water flowing down its channel past arcing jets, over three cascades into a pool. */
  fountainrill(P, group) {
    const st = stoneOf(), W = waterMats(P.water);
    const L = 24;
    for (const s of [-1, 1]) st.put("box", P.stone, s * 1.05, 0.35, 0, 0.5, 0.7, L);
    st.put("box", P.stone, 0, 0.05, 0, 2.6, 0.1, L);
    // three steps down into the pool at its front (+z)
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) st.put("box", P.stone, s * 1.05, -0.1 - i * 0.15, L / 2 + 0.6 + i * 1.2, 0.5, 0.7, 1.2);
    ring(st, P.stone, 3.2, -0.6, 1.25, 0.5, 32);
    st.flush(group);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.6, L).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), W.flow);
    strip.position.y = 0.55;
    strip.rotation.y = Math.PI / 2;
    group.add(strip);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3.0, 40).rotateX(-Math.PI / 2), W.still);
    pool.position.set(0, 0.42, L / 2 + 4.6);
    group.add(pool);
    const spouts = [];
    // cascades: a short sheet off each step
    for (let i = 0; i < 3; i++) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5), W.falls);
      sheet.position.set(0, 0.35 - i * 0.15, L / 2 + i * 1.2);
      group.add(sheet);
    }
    // jets arcing over the channel, from its sides, crossing
    for (let i = 0; i < 6; i++) {
      const z = -L / 2 + 2 + i * ((L - 4) / 5), s = i % 2 ? 1 : -1;
      const pts = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        pts.push(new THREE.Vector3(s * (1.0 - 2.0 * t), 0.7 + 2.4 * t * (1 - t) * 4 * 0.5, z + t * 1.6));
      }
      group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.045, 6, false), W.falls));
      spouts.push({ x: -s * 1.0, y: 0.6, z: z + 1.6, r: 0.25 });
    }
    spouts.push({ x: 0, y: 0.5, z: L / 2 + 2.5, r: 1.2 });
    const solids = [
      { t: "box", x: -1.05, z: 0, ry: 0, hw: 0.25, hd: L / 2, y0: 0, y1: 0.7, walk: true },
      { t: "box", x: 1.05, z: 0, ry: 0, hw: 0.25, hd: L / 2, y0: 0, y1: 0.7, walk: true },
      { t: "circle", x: 0, z: L / 2 + 4.6, r: 3.4, y0: -0.6, y1: 0.65 },
    ];
    return { solids, door: [0, L / 2 + 8.6], height: 3, spouts, sound: { x: 0, y: 1, z: L / 2 + 2 } };
  },
};
export const FOUNTAINS = Object.keys(BUILD);

export function buildFountain(ref, palette) {
  const P = { stone: "#cfc6b4", water: "#2f5f6a", ...palette };
  const group = new THREE.Group();
  group.name = `fountain-${ref}`;
  const out = (BUILD[ref] ?? BUILD.fountaintiered)(P, group);
  return { group, ...out };
}
