// A goal with a real net (Send Sports): round posts and bar, the stanchions behind, and a net that hangs, sways and
// bulges where the ball hits it (a light cloth: points on springs, worked out only while it moves).
//   const G = createGoal({ w, h, d, r, mesh, color });   G.group (its line on z = 0, the net behind it at +z)   G.update(dt, ball (in the group's frame) | null, radius)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** The cloth's points: a strip round the back from post to post (u) and down from the bar's height (v), and the roof over it. */
export function netCloth({ w, h, d }, step = 0.3) {
  const nd = Math.max(2, Math.round(d / step)), nw = Math.round(w / step), nh = Math.max(3, Math.round(h / step)), cols = nd + nw + nd + 1, pts = [], pin = [], quads = [], links = [], uv = [];
  const slope = 0.26 * d; // (the back leans: further out at the foot)
  const spot = (i, v) => {
    const back = d - slope * (1 - v);
    if (i <= nd) return [-w / 2, h * (1 - v), (i / nd) * back];
    if (i <= nd + nw) return [-w / 2 + ((i - nd) / nw) * w, h * (1 - v), back];
    return [w / 2, h * (1 - v), (1 - (i - nd - nw) / nd) * back];
  };
  for (let j = 0; j <= nh; j++)
    for (let i = 0; i < cols; i++) {
      const p = spot(i, j / nh);
      pts.push(...p), uv.push(i * step, (j / nh) * h);
      pin.push(j === 0 || j === nh || i === 0 || i === cols - 1 ? 1 : 0);
    }
  const at = (i, j) => j * cols + i, link = (a, b) => links.push(a, b, Math.hypot(pts[a * 3] - pts[b * 3], pts[a * 3 + 1] - pts[b * 3 + 1], pts[a * 3 + 2] - pts[b * 3 + 2]) * 1.045); // (hung a little slack)
  for (let j = 0; j <= nh; j++) for (let i = 0; i < cols; i++) {
    if (i + 1 < cols) link(at(i, j), at(i + 1, j));
    if (j < nh) link(at(i, j), at(i, j + 1));
    if (i + 1 < cols && j < nh) quads.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  }
  // the roof: bar to the top of the back
  const base = pts.length / 3, nr = Math.max(2, Math.round((d - slope) / step));
  for (let j = 0; j <= nr; j++) for (let i = 0; i <= nw; i++) {
    pts.push(-w / 2 + (i / nw) * w, h, (j / nr) * (d - slope)), uv.push(i * step, 40 + (j / nr) * (d - slope));
    pin.push(j === 0 || j === nr || i === 0 || i === nw ? 1 : 0);
  }
  const top = (i, j) => base + j * (nw + 1) + i;
  for (let j = 0; j <= nr; j++) for (let i = 0; i <= nw; i++) {
    if (i < nw) link(top(i, j), top(i + 1, j));
    if (j < nr) link(top(i, j), top(i, j + 1));
    if (i < nw && j < nr) quads.push(top(i, j), top(i, j + 1), top(i + 1, j), top(i + 1, j), top(i, j + 1), top(i + 1, j + 1));
  }
  const P = Float32Array.from(pts), O = Float32Array.from(pts);
  return { P, O, home: Float32Array.from(pts), pin, links, quads, uv, awake: 1.5 };
}
/** One step: gravity, a breath of air, the ball pushed out of the way of, the threads kept their length. */
export function stepCloth(N, dt, ball = null, r = 0.11) {
  const { P, O, pin, links } = N, n = pin.length, h = Math.min(dt, 1 / 40), g = -6 * h * h, reach = r + 0.03;
  let hit = false;
  for (let i = 0; i < n; i++) {
    if (pin[i]) continue;
    for (let a = 0; a < 3; a++) {
      const k = i * 3 + a, p = P[k], v = (p - O[k]) * 0.965;
      (O[k] = p), (P[k] = p + v + (a === 1 ? g : 0));
    }
  }
  if (ball)
    for (let i = 0; i < n; i++) {
      if (pin[i]) continue;
      const k = i * 3, x = P[k] - ball.x, y = P[k + 1] - ball.y, z = P[k + 2] - ball.z, d = Math.hypot(x, y, z), R = reach + 0.2;
      if (d >= R) continue;
      hit = true;
      // (the threads round it give with it: the pocket a ball makes)
      const push = (R - d) * 0.85, [nx, ny, nz] = N.way ?? [0, 0, 1];
      (P[k] += nx * push), (P[k + 1] += ny * push), (P[k + 2] += nz * push);
    }
  for (let it = 0; it < 4; it++)
    for (let q = 0; q < links.length; q += 3) {
      const a = links[q], b = links[q + 1], L = links[q + 2], x = P[b * 3] - P[a * 3], y = P[b * 3 + 1] - P[a * 3 + 1], z = P[b * 3 + 2] - P[a * 3 + 2], d = Math.hypot(x, y, z);
      if (d <= L || d < 1e-6) continue; // (thread pulls, it never pushes)
      const wa = pin[a] ? 0 : 1, wb = pin[b] ? 0 : 1, s = wa + wb;
      if (!s) continue;
      const k = (d - L) / d / s;
      if (wa) (P[a * 3] += x * k), (P[a * 3 + 1] += y * k), (P[a * 3 + 2] += z * k);
      if (wb) (P[b * 3] -= x * k), (P[b * 3 + 1] -= y * k), (P[b * 3 + 2] -= z * k);
    }
  N.awake = hit ? 2.2 : N.awake - dt;
  return hit;
}

/** A net's material: threads `mm` wide every `gap` m (the geometry's uv in metres), drawn, not cut from a picture. */
export function threads(gap = 0.12, color = "#ffffff", mm = 3.4, near = 0) { // (`near`: a net the camera stands behind fades within that many metres)
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vK;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvK = uv;");
    // each thread as wide as it is (6 mm), never thinner than the picture can show, and fainter for it instead
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vK;").replace("#include <color_fragment>", `
      vec2 k = vK / ${gap.toFixed(3)}, f = abs(fract(k) - 0.5), px = fwidth(k); vec2 half_ = vec2(${(mm / 1000 / gap).toFixed(4)}), wide = max(half_, px * 0.6);
      vec2 on = smoothstep(wide + px * 0.5, wide - px * 0.5, 0.5 - f) * half_ / wide * 1.9;
      diffuseColor.a = clamp(max(on.x, on.y), 0.0, 0.95)${near ? ` * smoothstep(${(near * 0.45).toFixed(2)}, ${near.toFixed(2)}, length(vViewPosition))` : ""};
      if (diffuseColor.a < 0.02) discard;`);
  };
  m.customProgramCacheKey = () => `threads${gap},${mm},${near}`;
  return m;
}

export function createGoal({ w, h, d, r = 0.06, gap = 0.12, color = "#ffffff", thread = "#ffffff" }) {
  const group = new THREE.Group(), N = netCloth({ w, h, d }), g = new THREE.BufferGeometry();
  const rod = (a, b, rr) => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b)), 1, rr, 20);
  const knee = 0.74 * d, thin = r * 0.42;
  const frame = [rod([-w / 2 - r * 0.5, 0, 0], [-w / 2 - r * 0.5, h + r, 0], r), rod([w / 2 + r * 0.5, 0, 0], [w / 2 + r * 0.5, h + r, 0], r), rod([-w / 2 - r * 1.5, h + r, 0], [w / 2 + r * 1.5, h + r, 0], r), ...[-1, 1].flatMap((s) => [new THREE.SphereGeometry(r, 20, 12).translate(s * (w / 2 + r * 0.5), h + r, 0)])];
  const back = [-1, 1].flatMap((s) => [rod([s * (w / 2 + r), h, 0], [s * (w / 2 + r), h, knee], thin), rod([s * (w / 2 + r), h, knee], [s * (w / 2 + r), 0, d], thin), rod([s * (w / 2 + r), 0.02, 0], [s * (w / 2 + r), 0.02, d], thin)]);
  back.push(rod([-w / 2 - r, h, knee], [w / 2 + r, h, knee], thin * 0.6), rod([-w / 2 - r, 0.02, d], [w / 2 + r, 0.02, d], thin));
  const posts = new THREE.Mesh(mergeGeometries(frame), new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
  const bars = new THREE.Mesh(mergeGeometries(back), new THREE.MeshStandardMaterial({ color: "#aeb8b0", roughness: 0.35, metalness: 0.7 }));
  posts.castShadow = posts.receiveShadow = bars.castShadow = true;
  g.setAttribute("position", new THREE.BufferAttribute(N.P, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(N.uv, 2));
  g.setIndex(N.quads);
  g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, h / 2, d / 2), w);
  const m = threads(gap, thread);
  const net = new THREE.Mesh(g, m);
  net.renderOrder = 2;
  group.add(posts, bars, net);
  const was = new THREE.Vector3();
  let seen = false;
  return {
    group,
    cloth: N,
    update(dt, ball = null, br = 0.11) {
      const near = ball && Math.abs(ball.x) < w / 2 + 0.5 && ball.z > -0.4 && ball.z < d + 0.8 && ball.y < h + 0.6 ? ball : null;
      if (near) {
        // which way it's going is the way the net gives
        const x = near.x - was.x, y = near.y - was.y, z = near.z - was.z, l = Math.hypot(x, y, z);
        N.way = seen && l > 0.02 ? [x / l, y / l, z / l] : N.way ?? [0, 0, 1];
        was.copy(near);
      }
      seen = Boolean(near);
      if (!near && N.awake <= 0) return;
      stepCloth(N, dt, near, br);
      g.attributes.position.needsUpdate = true;
      g.computeVertexNormals();
    },
    dispose: () => group.traverse((o) => (o.geometry?.dispose(), o.material?.dispose())),
  };
}
