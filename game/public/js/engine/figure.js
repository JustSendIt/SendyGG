// Anyone who stands in a game's own page (UNIVERSE.md §4, the shared look): the Universe's figures made fit for a close
// camera and engine/cinema.js's light. Their low-detail parts are rounded (each triangle bent to its corners' normals, so
// a leg's tube or a mitten has no flat sides), the jet's flame burns (hot at its heart, thin at its edge, licking) and the
// eyes' shine is a glint, not a lamp. What anyone wears stays as it is.
//   cinematic(root)
import * as THREE from "three";

const done = new WeakMap();
/** A mesh's triangles split n × n and bent smooth (PN triangles): same outline at the corners, round between them. */
export function rounded(geo, n) {
  const P = geo.attributes.position, N = geo.attributes.normal;
  if (n < 2 || !P || !N || geo.attributes.skinIndex || Object.keys(geo.morphAttributes).length) return geo;
  if (done.has(geo)) return done.get(geo);
  // the way each corner faces, shared by every triangle that meets there (or a hard edge would open)
  const r5 = (x) => Math.round(x * 1e5), key = (i) => `${r5(P.getX(i))},${r5(P.getY(i))},${r5(P.getZ(i))}`, // (rounded, not printed: -0 and 0 are one spot)
     sum = new Map(), names = Object.keys(geo.attributes), out = Object.fromEntries(names.map((k) => [k, []])), v = (a, i) => new THREE.Vector3().fromBufferAttribute(a, i);
  for (let i = 0; i < P.count; i++) {
    const k = key(i), s = sum.get(k) ?? new THREE.Vector3();
    sum.set(k, s.add(v(N, i)));
  }
  for (const s of sum.values()) s.normalize();
  const id = geo.index, tris = (id ? id.count : P.count) / 3, idx = [];
  for (let t = 0; t < tris; t++) {
    const I = [0, 1, 2].map((k) => (id ? id.getX(t * 3 + k) : t * 3 + k)), p = I.map((i) => v(P, i)), m = I.map((i) => sum.get(key(i)));
    // the edges' two inner points each, drawn onto the plane of the nearer corner
    const edge = (a, b) => p[a].clone().multiplyScalar(2).add(p[b]).addScaledVector(m[a], -p[b].clone().sub(p[a]).dot(m[a])).divideScalar(3);
    const E = { 21: edge(0, 1), 12: edge(1, 0), 32: edge(1, 2), 23: edge(2, 1), 13: edge(2, 0), 31: edge(0, 2) };
    const mid = Object.values(E).reduce((s, q) => s.add(q), new THREE.Vector3()).divideScalar(6), flat = p[0].clone().add(p[1]).add(p[2]).divideScalar(3), mid3 = mid.clone().multiplyScalar(1.5).addScaledVector(flat, -0.5);
    const base = out.position.length / 3, at = (i, j) => base + (j * (2 * n + 3 - j)) / 2 + i;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n - j; i++) {
        const b = i / n, c = j / n, a = 1 - b - c;
        for (const k of names) {
          const A = geo.attributes[k], S = A.itemSize;
          if (k === "position") {
            const q = p[0].clone().multiplyScalar(a * a * a).addScaledVector(p[1], b * b * b).addScaledVector(p[2], c * c * c)
              .addScaledVector(E[21], 3 * a * a * b).addScaledVector(E[12], 3 * a * b * b).addScaledVector(E[32], 3 * b * b * c).addScaledVector(E[23], 3 * b * c * c).addScaledVector(E[13], 3 * a * c * c).addScaledVector(E[31], 3 * a * a * c).addScaledVector(mid3, 6 * a * b * c);
            out[k].push(q.x, q.y, q.z);
          } else {
            const q = Array.from({ length: S }, (_, s) => A.getComponent(I[0], s) * a + A.getComponent(I[1], s) * b + A.getComponent(I[2], s) * c), l = k === "normal" ? Math.hypot(...q) || 1 : 1;
            for (const x of q) out[k].push(x / l);
          }
        }
        if (i + j < n) idx.push(at(i, j), at(i + 1, j), at(i, j + 1));
        if (i + j < n - 1) idx.push(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
  }
  const g = new THREE.BufferGeometry();
  for (const k of names) g.setAttribute(k, new THREE.Float32BufferAttribute(out[k], geo.attributes[k].itemSize));
  g.setIndex(idx);
  done.set(geo, g);
  return g;
}

/** A limb's tube, made again as one: the same ends, the same thickness, truly round (its few-sided one looks square up close). */
function limb(geo) {
  if (done.has(geo)) return done.get(geo);
  const P = geo.attributes.position;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox, H = max.y - min.y, ends = [min.y, max.y].map((y) => {
    const near = [];
    for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i) - y) < H * 0.3) near.push([P.getX(i), P.getZ(i)]);
    const x = near.map((q) => q[0]), z = near.map((q) => q[1]), mid = (a) => (Math.min(...a) + Math.max(...a)) / 2;
    return { x: mid(x), z: mid(z), r: (Math.max(...x) - Math.min(...x) + Math.max(...z) - Math.min(...z)) / 4 };
  });
  const g = new THREE.CapsuleGeometry(1, 1, 14, 40), Q = g.attributes.position, r = (ends[0].r + ends[1].r) / 2, core = Math.max(0.01, H - 2 * r);
  for (let i = 0; i < Q.count; i++) {
    const y = Q.getY(i), cap = Math.max(-1, Math.min(1, Math.abs(y) > 0.5 ? Math.sign(y) * (Math.abs(y) - 0.5) : 0)), Y = Math.max(-0.5, Math.min(0.5, y)) * core + cap * r + (min.y + max.y) / 2, u = (Y - min.y) / H, R = ends[0].r + (ends[1].r - ends[0].r) * u;
    Q.setXYZ(i, ends[0].x + (ends[1].x - ends[0].x) * u + Q.getX(i) * R, Y, ends[0].z + (ends[1].z - ends[0].z) * u + Q.getZ(i) * R);
  }
  g.computeVertexNormals();
  done.set(geo, g);
  return g;
}

const CLOCK = { value: 0 };
/** A jet's flame: white-gold at the nozzle, orange, gone by its tip; it licks, and its edge is thinner than its middle. */
function burning(mesh, core) {
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox;
  for (const m of [mesh.material].flat()) {
    if (m.userData.burns) continue;
    const was = m.onBeforeCompile, key = m.customProgramCacheKey;
    (m.userData.burns = true), (m.transparent = true), (m.depthWrite = false), (m.side = THREE.FrontSide), (m.toneMapped = false);
    m.onBeforeCompile = (sh, r) => {
      was?.call(m, sh, r);
      Object.assign(sh.uniforms, { uFlameT: CLOCK, uFlameY: { value: new THREE.Vector2(min.y, max.y) } });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uFlameT; uniform vec2 uFlameY; varying float vFlameK;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFlameK = 1.0 - (position.y - uFlameY.x) / (uFlameY.y - uFlameY.x); // (0 at the nozzle, 1 at the tip)
        transformed.xz *= 1.0 + vFlameK * 0.16 * sin(uFlameT * 23.0 + position.y * 17.0 + atan(position.z, position.x) * 3.0);
        transformed.y -= vFlameK * vFlameK * (uFlameY.y - uFlameY.x) * 0.1 * sin(uFlameT * 31.0);`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vFlameK;").replace("#include <opaque_fragment>", `
        float rim = pow(clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 1.4);
        vec3 hot = mix(vec3(3.2, 2.5, 1.2), vec3(2.6, 0.75, 0.08), smoothstep(0.05, 0.65, vFlameK));
        outgoingLight = mix(hot, emissive * 2.2, smoothstep(0.35, 0.0, emissive.r - emissive.b)); // (nitro's blue, or a worn flame's own colour, stays)
        diffuseColor.a = rim * smoothstep(1.0, ${core ? "0.35" : "0.2"}, vFlameK) * ${core ? "0.95" : "0.7"};
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `${key?.call(m) ?? ""}|flame1${core}`;
    m.needsUpdate = true;
  }
  (mesh.castShadow = false), (mesh.renderOrder = core ? 2 : 1);
  mesh.onBeforeRender = () => void (CLOCK.value = performance.now() / 1000);
}

/** Every part of a figure, made fit for a close look. Call it once it's loaded (dressed or not: worn pieces are left out). */
export function cinematic(root) {
  root.traverse((o) => {
    if (!o.isMesh || o.userData.worn || o.userData.cinematic) return;
    o.userData.cinematic = true;
    const name = `${o.name} ${o.parent?.name ?? ""} ${[o.material].flat().map((m) => m.name).join(" ")}`;
    if (!/sendling|sendy|body|leg|arm|hand|eye|pupil|shine|brow|mouth|flame|fin/i.test(name)) return;
    const tris = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
    if (/_Leg_[LR]_1/.test(o.name)) return void (o.geometry = limb(o.geometry));
    o.geometry = rounded(o.geometry, /shine/i.test(name) || tris > 1400 ? 1 : tris < 130 ? 4 : tris < 420 ? 3 : 2);
    if (/flame/i.test(name)) burning(o, /core/i.test(name));
    else if (/shine/i.test(name)) for (const m of [o.material].flat()) (m.emissiveIntensity = Math.min(m.emissiveIntensity ?? 1, 0.22)), m.color?.set("#ffffff");
  });
  return root;
}
