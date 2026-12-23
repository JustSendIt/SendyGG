// A line with a width, for every game's trails, arcs and aim lines (WebGL's own lines are a pixel thin on every screen):
// a strip that always faces you, `px` wide on screen near or far, dashed or tapering to a tail, over fog and depth as asked.
//   const R = createRibbon(200, { color, px: 5, dash: [1.4, 0.9], tail: true });   R.set(points)   R.mesh   R.color.set("#fff")
import * as THREE from "three";

export function createRibbon(most, { color = "#ffffff", px = 4, dash = null, tail = false, opacity = 0.9, depthTest = true, glow = false } = {}) {
  const g = new THREE.BufferGeometry(), n = most * 2, pos = new Float32Array(n * 3), dir = new Float32Array(n * 3), how = new Float32Array(n * 3), idx = [];
  for (let i = 0; i < most - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  const A = { position: new THREE.BufferAttribute(pos, 3), aDir: new THREE.BufferAttribute(dir, 3), aHow: new THREE.BufferAttribute(how, 3) };
  for (const [k, a] of Object.entries(A)) g.setAttribute(k, a.setUsage(THREE.DynamicDrawUsage));
  g.setIndex(idx);
  g.setDrawRange(0, 0);
  const U = { uColor: { value: new THREE.Color(color) }, uPx: { value: px }, uView: { value: new THREE.Vector2(1, 1) }, uAlpha: { value: opacity }, uDash: { value: new THREE.Vector2(...(dash ?? [1, 0])) } };
  const m = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide, toneMapped: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `attribute vec3 aDir, aHow; uniform float uPx; uniform vec2 uView; varying vec3 vHow;
      void main() {
        vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0), b = projectionMatrix * modelViewMatrix * vec4(position + aDir * 0.05, 1.0);
        vec2 d = (b.xy / max(b.w, 0.001) - a.xy / max(a.w, 0.001)) * uView; d = length(d) > 0.00001 ? normalize(d) : vec2(1.0, 0.0);
        a.xy += vec2(-d.y, d.x) * aHow.x * uPx * ${tail ? "(0.15 + 0.85 * aHow.z)" : "1.0"} / uView * a.w;
        vHow = aHow; gl_Position = a;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; uniform vec2 uDash; varying vec3 vHow;
      void main() {
        float a = uAlpha * smoothstep(1.0, 0.45, abs(vHow.x)) ${tail ? "* vHow.z * vHow.z" : ""}, s = uDash.x + uDash.y, at = mod(vHow.y, s), w = fwidth(vHow.y);
        if (uDash.y > 0.0) a *= mix(smoothstep(0.0, w, at) * smoothstep(uDash.x + w, uDash.x, at), uDash.x / s, smoothstep(0.3, 0.8, w / s));
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (r) => r.getDrawingBufferSize(U.uView.value).divideScalar(r.getPixelRatio()); // (so px are the page's own)
  return {
    mesh,
    color: U.uColor.value,
    set opacity(v) {
      U.uAlpha.value = v;
    },
    /** points: [{x, y, z}] or [[x, y, z]], first to last (a tail fades toward the first). */
    set(points) {
      const c = Math.min(most, points.length), P = points.length > most ? points.slice(-most) : points, at = (i) => (Array.isArray(P[i]) ? P[i] : [P[i].x, P[i].y, P[i].z]);
      let run = 0;
      for (let i = 0; i < c; i++) {
        const p = at(i), a = at(Math.max(0, i - 1)), b = at(Math.min(c - 1, i + 1)), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
        if (i) run += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
        for (const s of [0, 1]) {
          const k = (i * 2 + s) * 3;
          pos.set(p, k), dir.set([d[0] / l, d[1] / l, d[2] / l], k), how.set([s ? 1 : -1, run, c > 1 ? i / (c - 1) : 1], k);
        }
      }
      for (const a of Object.values(A)) a.needsUpdate = true;
      g.setDrawRange(0, Math.max(0, c - 1) * 6);
    },
    dispose: () => (g.dispose(), m.dispose()),
  };
}
