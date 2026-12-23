// The zone's wall in Send Royale (UNIVERSE.md §4 "Send Royale"): a curtain of crystal cells, each catching the light its
// own way, gold along their seams. Near you it's plain to see, light climbing it; far off it thins to a veil, so the
// island shows through; its top is lost in the sky.
//
//   const wall = createZoneWall(scene);  wall.update(t, zone { x, z, r }, shown);  wall.dispose()
import * as THREE from "three";

const CELL = 15, TALL = 900; // m: a cell's width, about; the curtain, from 40 m under the sea

/** How many cells round a circle this wide: doubled or halved as it grows or shrinks, so a cell stays 11 … 22 m and never slides. */
export const cellsRound = (r) => Math.max(12, 12 * 2 ** Math.round(Math.log2((Math.max(1, r) * Math.PI * 2) / CELL / 12)));

export function createZoneWall(scene) {
  const uniforms = { uT: { value: 0 }, uN: { value: 96 }, uR: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, name: "royale-zone",
    vertexShader: "varying vec2 vU; varying vec3 vW; void main() { vU = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      uniform float uT, uN, uR; varying vec2 vU; varying vec3 vW;
      float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      void main() {
        // six-sided cells: where in its own you are (g), and which one (id)
        vec2 p = vec2(vU.x * uN, vW.y * uN / (6.2831853 * uR)), s = vec2(1.0, 1.7320508);
        vec4 c = floor(vec4(p, p - vec2(0.5, 0.8660254)) / s.xyxy) + 0.5, h = vec4(p - c.xy * s, p - vec2(0.5, 0.8660254) - c.zw * s);
        bool a0 = dot(h.xy, h.xy) < dot(h.zw, h.zw);
        vec2 g = a0 ? h.xy : h.zw, id = a0 ? c.xy : c.zw + 0.37;
        id.x = mod(id.x, uN); // (the curtain meets itself)
        float edge = 0.5 - max(abs(g.x), dot(abs(g), vec2(0.5, 0.8660254))), px = max(fwidth(p.y), 1e-4), fine = 1.0 - smoothstep(0.12, 0.5, px);
        float seam = (1.0 - smoothstep(0.012, 0.012 + 1.6 * px, edge)) * fine, inner = smoothstep(0.16, 0.0, edge) * fine, q = h2(id), far = distance(cameraPosition, vW), near = 1.0 - smoothstep(18.0, 240.0, far);
        float glint = pow(clamp(0.5 + 0.5 * sin(uT * (0.5 + 0.7 * q) + q * 40.0), 0.0, 1.0), 9.0) * fine, sheen = clamp(0.5 + g.x * (q - 0.5) * 2.0 + g.y * 0.7, 0.0, 1.0);
        float climb = pow(clamp(0.5 + 0.5 * sin(vW.y * 0.055 - uT * 1.3), 0.0, 1.0), 14.0);
        vec3 tint = mix(vec3(0.95, 0.93, 1.0), mix(vec3(0.74, 0.9, 1.0), vec3(1.0, 0.93, 0.8), step(0.6, q)), 0.65 * sheen);
        vec3 col = mix(tint, vec3(1.0, 0.84, 0.52), clamp(seam + 0.25 * inner, 0.0, 1.0));
        float a = 0.05 + 0.05 * q * fine + near * (0.05 + 0.13 * sheen + 0.10 * climb) + seam * (0.12 + 0.42 * near) + inner * 0.10 * near + glint * (0.07 + 0.16 * near);
        a *= 1.0 - smoothstep(cameraPosition.y + 40.0, cameraPosition.y + 330.0, vW.y);
        gl_FragColor = vec4(col * (1.0 + 0.35 * glint + 0.25 * climb * near), clamp(a, 0.0, 0.85));
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 192, 1, true).translate(0, 0.5, 0), mat);
  (mesh.name = "royale-zone"), (mesh.frustumCulled = false), (mesh.renderOrder = 5), (mesh.visible = false);
  scene.add(mesh);
  return {
    mesh,
    update(t, z, shown) {
      mesh.visible = shown;
      if (!shown) return;
      const r = Math.max(1, z.r);
      mesh.position.set(z.x, -40, z.z), mesh.scale.set(r, TALL, r);
      (uniforms.uT.value = t % 3600), (uniforms.uR.value = r), (uniforms.uN.value = cellsRound(r));
    },
    dispose() { scene.remove(mesh), mesh.geometry.dispose(), mat.dispose(); },
  };
}
