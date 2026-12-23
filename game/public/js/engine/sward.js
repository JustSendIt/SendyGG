// A lawn that goes where you go (UNIVERSE.md §4 "One look for every core game"): thousands of tufts, thick at your feet
// and thinning ahead, each one fixed to its spot in the world (the patch is a window on the field, not a thing that
// moves), in the ground's own colors and bent by the same wind as the trees. Two draws, whatever the size of the land.
//   const S = createSward(root, { field, look: { a, b, dry }, shared, tier, height })
//     field   from grassField(): { map, box } — the land's height, and how well grass grows (0 … 1), every `m` meters
//     look    a, b: the land's two greens; dry: how much of it is straw (0 … 1)
//   S.update(camera)
import * as THREE from "three";
import { DICE, fairDice } from "./land.js";
import { WIND_GLSL } from "../meta/wind.js";
import { tuft } from "./tufts.js";

/** Only the texels near() names are worked out: near(put) calls put(x, z) for all it wants; the rest grows nothing. */
export function grassField({ x0, z0, size, m = 2, heightAt, grows, near }) {
  const n = Math.ceil(size / m), a = new Float32Array(n * n * 2), seen = new Uint8Array(n * n);
  near((x, z) => {
    const i = Math.round((x - x0) / m), j = Math.round((z - z0) / m), k = j * n + i;
    if (i < 0 || j < 0 || i >= n || j >= n || seen[k]) return;
    seen[k] = 1;
    const wx = x0 + i * m, wz = z0 + j * m;
    (a[k * 2] = heightAt(wx, wz)), (a[k * 2 + 1] = grows(wx, wz));
  });
  const map = new THREE.DataTexture(a, n, n, THREE.RGFormat, THREE.FloatType);
  map.needsUpdate = true;
  return { map, box: new THREE.Vector4(x0, z0, 1 / m, n) };
}

export function createSward(root, { field, look, shared, tier = 3, height = 1, fair = false }) {
  if (tier < 2) return { update() {}, meshes: [] };
  const U = { uField: { value: field.map }, uBox: { value: field.box }, gA: { value: new THREE.Color(look.a) }, gB: { value: new THREE.Color(look.b) }, gDry: { value: look.dry ?? 0.6 }, gTall: { value: height } }, meshes = [];
  // [tufts, meters across, blades, blade's width, segments]
  const beds = tier >= 3 ? [[7600, 30, 11, 1.1, 3], [19000, 112, 6, 2.6, 2]] : [[2600, 26, 9, 1.3, 2], [5600, 78, 5, 3, 1]];
  beds.forEach(([count, across, blades, wide, seg], far) => {
    const base = tuft(blades, { seg, wide }), g = new THREE.InstancedBufferGeometry(), at = new Float32Array(count * 4), side = Math.ceil(Math.sqrt(count));
    for (const k of ["position", "normal", "color"]) g.setAttribute(k, base.attributes[k]);
    g.setIndex(base.index);
    let s = 1237 + far;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < count; i++) at.set([((i % side) + r()) * (across / side), (Math.floor(i / side) + r()) * (across / side), r(), r() * 6.283], i * 4);
    g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 4));
    g.instanceCount = count;
    const own = { ...U, uMid: { value: new THREE.Vector2() }, uAcross: { value: across }, uFirst: { value: new THREE.Vector3(0, 0, far ? beds[0][1] / 2 : 0) } }; // (uFirst: where the near bed lies and how far it reaches)
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide });
    m.name = "Sward";
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared, own);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\n${WIND_GLSL}\n${DICE}
          attribute vec4 aAt; uniform sampler2D uField; uniform vec4 uBox; uniform vec3 gA, gB; uniform vec2 uMid; uniform vec3 uFirst; uniform float uAcross, gDry, gTall;
          vec2 fieldAt(vec2 p) { vec2 q = (p - uBox.xy) * uBox.z; ivec2 i = ivec2(floor(q)); vec2 f = fract(q); int n = int(uBox.w) - 1; i = clamp(i, ivec2(0), ivec2(n - 1));
            vec2 a = texelFetch(uField, i, 0).rg, b = texelFetch(uField, i + ivec2(1, 0), 0).rg, c = texelFetch(uField, i + ivec2(0, 1), 0).rg, d = texelFetch(uField, i + ivec2(1, 1), 0).rg;
            return vec2(mix(mix(a.x, b.x, f.x), mix(c.x, d.x, f.x), f.y), min(min(a.y, b.y), min(c.y, d.y))); }
          vec2 gP; float gK, gUp;`)
        .replace("#include <beginnormal_vertex>", `
          gP = uMid + mod(aAt.xy - uMid + uAcross * 0.5, uAcross) - uAcross * 0.5;
          vec2 fld = fieldAt(gP); float away = distance(gP, uMid) / (uAcross * 0.5), own = fract(aAt.z * 57.31), keep, dens = n21(gP * 0.21 + 5.0) * 0.6 + n21(gP * 0.9) * 0.4;
          // (each tuft has its own reach, so a bed thins out to nothing; the far one fills in just where the near one thins)
          own = sqrt(own) * 0.62 + 0.38; keep = 1.0 - smoothstep(own - 0.16, own, away);
          if (uFirst.z > 0.0) { own = sqrt(fract(aAt.z * 91.7)) * 0.62 + 0.3; keep *= smoothstep(own, own + 0.14, distance(gP, uFirst.xy) / uFirst.z); }
          gK = fld.y * keep * step(0.02, fld.y) * smoothstep(0.12, 0.34, dens + fld.y * 0.35) * (0.62 + 0.62 * aAt.z) * (0.7 + 0.6 * dens);
          vec3 objectNormal = normalize(normal + vec3(0.0, 1.2, 0.0));`)
        .replace("#include <begin_vertex>", `
          float ca = cos(aAt.w), sa = sin(aAt.w); vec3 transformed = vec3(ca * position.x - sa * position.z, position.y, sa * position.x + ca * position.z) * vec3(gK, gK * gTall * (0.8 + 0.5 * fract(aAt.z * 7.3)), gK) * 1.6;
          gUp = transformed.y; vec2 wd = windAt(gP); transformed.xz += wd * gUp * gUp * 0.8; transformed.y -= dot(wd, wd) * gUp * gUp * 0.16;
          transformed += vec3(gP.x, fld.x - 0.025, gP.y); if (gK < 0.05) transformed = vec3(gP.x, -999.0, gP.y);`)
        .replace("#include <color_vertex>", `
          float big = n21(gP * 0.011) * 0.5 + n21(gP * 0.043 + 7.0) * 0.3 + n21(gP * 0.19 + 3.0) * 0.2, mid = n21(gP * 0.33 + 13.0) * 0.6 + n21(TURN * gP * 0.71) * 0.4, dry = n21(gP * 0.027 + 41.0) * 0.55 + n21(TURN * gP * 0.13 + 4.0) * 0.3 + mid * 0.15;
          vec3 gc = mix(gA, gB, smoothstep(0.28, 0.72, big)); float straw = smoothstep(0.52, 0.74, dry + (aAt.z - 0.5) * 0.12) * gDry;
          gc = mix(gc, gc * vec3(1.42, 1.13, 0.66), straw); gc *= mix(vec3(1.0), vec3(0.62, 0.8, 0.66), smoothstep(0.42, 0.24, dry) * 0.8);
          vColor.rgb = gc * mix(0.5, 1.5, color.r) * mix(vec3(1.0), vec3(1.22, 1.12, 0.8), color.r * fract(aAt.z * 13.7) * 0.8) * (0.86 + 0.28 * fract(aAt.z * 31.1));`);
      if (fair) sh.vertexShader = fairDice(sh.vertexShader); // (a land kilometers wide: its ground has the same)
      // (a blade lit from behind glows; the two sides of it shade alike)
      sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;");
    };
    m.customProgramCacheKey = () => `sward2${fair}`;
    const mesh = new THREE.Mesh(g, m);
    (mesh.frustumCulled = false), (mesh.receiveShadow = true), (mesh.name = "sward"), (mesh.matrixAutoUpdate = false);
    mesh.userData = own;
    root.add(mesh), meshes.push(mesh);
  });
  const f = new THREE.Vector3();
  return {
    meshes,
    /** The patch lies ahead of the camera, most of it in view. */
    update(camera) {
      camera.getWorldDirection(f);
      const l = Math.hypot(f.x, f.z) || 1;
      for (const m of meshes) {
        const o = m.userData, k = o.uAcross.value * 0.34;
        o.uMid.value.set(camera.position.x + (f.x / l) * k, camera.position.z + (f.z / l) * k);
        if (o.uFirst.value.z) (o.uFirst.value.x = meshes[0].userData.uMid.value.x), (o.uFirst.value.y = meshes[0].userData.uMid.value.y);
      }
    },
  };
}
