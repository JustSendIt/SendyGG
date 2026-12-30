// One place of Send Climbing on screen, in the shared look: its wall (face.js) in its country (places.js), lit by
// engine/cinema.js as looks.js says, and what a race puts there: the mats and the bell, a mark every ten meters, the ropes
// that hold everyone, the way up shown in light, the chalk bags, and all the wall throws at you.
//   const P = await raise(wallSteps({ E, light, wall, reduced }));     in short steps (engine/breath.js), seen once it stands
//   P.update(dt, t, camera, y)   P.hazards(list, jets, wind, T)   P.rope(slot, model, color)   P.way(a, y)   P.ring()   P.dispose()
import * as THREE from "three";
import { NOISE } from "../engine/land.js";
import { createPuffs } from "../engine/puffs.js";
import { createRibbon } from "../engine/ribbon.js";
import { onto } from "../engine/breath.js";
import { strip } from "../engine/coast.js";
import { canvasTex, paintGeo, std } from "../racing/build.js";
import { banner, merge, softBox, tube } from "../skiing/dressing.js";
import { setNight } from "../meta/neon.js";
import { hash2, pin } from "../helpers.js";
import { LOOKS, moodOf } from "./looks.js";
import { faceSteps } from "./face.js";
import { placeSteps } from "./places.js";
import { RULES, startAt } from "./walls.js";

/** What each thing that comes down is drawn as: { geo, color, glow, trail }. */
const FALLS = {
  rock: { color: "#a8653c", trail: "#d79a6c" }, block: { color: "#a39a7d", trail: "#b9b196" }, icicle: { color: "#d8f1ff", glow: "#4aa6d8", trail: "#eef8ff" },
  shard: { color: "#8ff0ff", glow: "#46d6ea", trail: "#a9b6ff" }, meteor: { color: "#3a3438", glow: "#ff5a1a", trail: "#ffb070" },
};
function fallGeo(what) {
  if (what === "icicle") return new THREE.ConeGeometry(0.2, 1.7, 9, 6).rotateX(Math.PI);
  if (what === "shard") return new THREE.OctahedronGeometry(0.42, 0).scale(0.6, 1.5, 0.6);
  const g = what === "block" ? softBox(1.1, 0.75, 0.75, 0.07) : new THREE.IcosahedronGeometry(0.56, 3), P = g.attributes.position;
  if (what !== "block") for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 + 0.16 * Math.sin(x * 5 + 1) * Math.cos(y * 6) + 0.1 * Math.sin(z * 9 + x * 4); P.setXYZ(i, x * k * 1.05, y * k * 0.86, z * k); }
  g.computeVertexNormals();
  return g;
}

export const wallSteps = (o, group = new THREE.Group()) => onto(group, steps(o, group));
function* steps({ E, light, wall, reduced = false }, group) {
  const { scene, tier } = E, L = LOOKS[wall.id] ?? LOOKS.arena, kept = [], keep = (o) => (kept.push(o), o), H = wall.H, half = wall.half;
  group.name = "climbing";
  setNight(L.night ?? 0);
  light.setMood(...moodOf(wall.id));
  [scene.fog.near, scene.fog.far] = L.see;
  // (these two have lights of their own, and every shader is made for all the lights there are: so they join the scene with them)
  const lit = ["volcano", "crystal"].includes(wall.id);
  if (!lit) scene.add(group);
  yield;
  const face = yield* faceSteps({ wall, L, tier });
  group.add(face.group);
  yield;
  const place = yield* placeSteps({ E, light, wall, L, face, root: group }), puffs = createPuffs(group, { n: tier >= 3 ? 700 : 300, sparks: 160 });
  if (lit) scene.add(group);
  yield;
  const add = (g, m, name, { shadow = true } = {}) => { const o = new THREE.Mesh(g, m); (o.castShadow = shadow), (o.receiveShadow = true), (o.name = name), (o.matrixAutoUpdate = false); return group.add(o), o; };
  const sunC = light.key.color.clone().multiplyScalar(light.key.intensity / Math.PI).add(light.hemi.color.clone().multiplyScalar(light.hemi.intensity / Math.PI));
  sunC.multiplyScalar(Math.min(1, 0.72 / Math.max(sunC.r, sunC.g, sunC.b))); // (a puff is never brighter than white paper: it'd bloom)

  yield;
  // --- the mats: thick crash pads, a lane each, its number on it ------------------------------------------------------------------
  {
    const g = [], n = RULES.slots, w = 2.12;
    for (let s = 0; s < n; s++) { const x = startAt(s); g.push(paintGeo(softBox(w, 0.34, 3.6, 0.12).translate(x, -0.04, wall.out(x, 0) + 2.15), s % 4 < 2 ? "#1f8f3f" : "#f4f7f0"), paintGeo(softBox(w - 0.1, 0.02, 0.1, 0.01).translate(x, 0.135, wall.out(x, 0) + 3.75), "#c6f000")); }
    add(merge(g.map(strip)), keep(std({ vertexColors: true, roughness: 0.62 })), "mats");
    const t = keep(canvasTex(1024, 128, (c, W, h) => { (c.font = "italic 900 104px system-ui, sans-serif"), (c.textAlign = "center"), (c.textBaseline = "middle"), (c.fillStyle = "#ffffff"); for (let k = 0; k < 8; k++) c.fillText(String(k + 1), (k + 0.5) * 128, h / 2 + 6); }, { repeat: false }));
    const N = []; for (let s = 0; s < n; s++) { const x = startAt(s), q = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2).translate(x, 0.142, wall.out(x, 0) + 2.9), uv = q.attributes.uv, k = Math.round((x + 8.05) / 2.3); for (let i = 0; i < 4; i++) uv.setX(i, (k + uv.getX(i)) / 8); N.push(paintGeo(q, s % 4 < 2 ? "#ffffff" : "#137a35")); }
    add(merge(N), keep(std({ map: t, vertexColors: true, transparent: true, alphaTest: 0.4, roughness: 0.7 })), "mat numbers", { shadow: false });
  }
  yield;
  // --- a mark every ten meters, down both sides ---------------------------------------------------------------------------------------
  {
    const n = Math.floor((H - 1) / 10), cols = 4, rows = 4, t = keep(canvasTex(1024, 512, (c) => { for (let k = 0; k < 15; k++) { const x = (k % cols) * 256, y = Math.floor(k / cols) * 128; (c.fillStyle = "#0e3b1c"), c.beginPath(), c.roundRect(x + 6, y + 8, 244, 112, 26), c.fill(), (c.fillStyle = "#c6f000"), (c.font = "900 76px system-ui, sans-serif"), (c.textAlign = "center"), (c.textBaseline = "middle"), c.fillText(`${(k + 1) * 10} m`, x + 128, y + 68, 220); } }, { repeat: false })), g = [];
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const a = s * (half - 0.75), y = (k + 1) * 10, q = new THREE.PlaneGeometry(1.5, 0.75), uv = q.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, ((k % cols) + uv.getX(i)) / cols, 1 - (Math.floor(k / cols) + 1 - uv.getY(i)) / rows); g.push(q.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), face.normalAt(a, y))).translate(a, y, wall.out(a, y) + 0.17)); }
    add(merge(g), keep(std({ map: t, transparent: true, alphaTest: 0.5, roughness: 0.5, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: (L.night ?? 0) > 0.3 ? 0.8 : 0.12 })), "height marks", { shadow: false });
  }
  yield;
  // --- the top: a frame for the ropes, Send's name, and the bell --------------------------------------------------------------------------
  const bell = new THREE.Group(), zTop = wall.out(0, H) - 1.1;
  {
    const g = [], P = (q, c) => g.push(paintGeo(q, c)), w = half * 0.62;
    for (const s of [-1, 1]) P(tube([[s * w, H - 0.2, zTop - 1.4], [s * w, H + 4.4, zTop - 1.4], [s * (w - 0.6), H + 5, zTop - 1.1]], 0.11, 20, 12), "#f4f7f0"), P(softBox(0.7, 0.22, 0.7, 0.08).translate(s * w, H + 0.08, zTop - 1.4), "#1f8f3f"), P(tube([[s * w, H, zTop - 3.4], [s * w, H + 3.6, zTop - 1.45]], 0.07, 1, 8), "#c9d0c6");
    P(tube([[-w + 0.5, H + 5, zTop - 1.1], [w - 0.5, H + 5, zTop - 1.1]], 0.12, 1, 12), "#f4f7f0"), P(tube([[-half + 1, H + 0.42, zTop + 0.55], [half - 1, H + 0.42, zTop + 0.55]], 0.05, 1, 10), "#aeb5bb");
    for (let x = -half + 1; x < half; x += 2.2) P(tube([[x, H - 0.1, zTop + 0.2], [x, H + 0.42, zTop + 0.55]], 0.05, 1, 8), "#aeb5bb");
    add(merge(g.map(strip)), keep(std({ vertexColors: true, roughness: 0.35, metalness: 0.25 })), "top frame");
    const t = keep(banner("SEND IT", "#0e3b1c", "#c6f000")), M = keep(std({ map: t, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: (L.night ?? 0) > 0.3 ? 0.9 : 0.1, side: THREE.DoubleSide, roughness: 0.7 }));
    if (!L.gym) add(new THREE.PlaneGeometry(2 * w - 1.6, (2 * w - 1.6) * 0.1875 * 0.72).translate(0, H + 6.1, zTop - 1.1), M, "top banner");
    const b = new THREE.LatheGeometry([[0, 0.02], [0.16, 0], [0.24, -0.1], [0.27, -0.32], [0.33, -0.52], [0.46, -0.68], [0.44, -0.7], [0.3, -0.54], [0.2, -0.3], [0, -0.16]].map(([x, y]) => new THREE.Vector2(x, y)), 36), gold = keep(std({ color: "#e0ae3f", metalness: 0.95, roughness: 0.18, side: THREE.DoubleSide }));
    const body = new THREE.Mesh(b, gold), clap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), gold), cord = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 8), keep(std({ color: "#c6f000", roughness: 0.6 })));
    clap.position.y = -0.7, cord.position.y = -1.25, body.castShadow = true;
    bell.add(body, clap, cord), bell.position.set(0, H + 4.86, zTop - 1.1), bell.scale.setScalar(1.7), group.add(bell);
  }
  yield;
  // --- the chalk bags ----------------------------------------------------------------------------------------------------------------------
  const bags = wall.chalk.map((c) => {
    const o = new THREE.Group(), n = face.normalAt(c.a, c.y);
    o.position.set(c.a, c.y, wall.out(c.a, c.y)).addScaledVector(n, 0.26), (o.userData = c), group.add(o);
    return o;
  });
  {
    const sack = merge([paintGeo(new THREE.CylinderGeometry(0.15, 0.17, 0.3, 24, 4).translate(0, 0, 0), (x, y) => (y > 0.05 ? "#c6f000" : "#1f8f3f")), paintGeo(new THREE.SphereGeometry(0.17, 24, 12, 0, 6.283, Math.PI / 2, Math.PI / 2).scale(1, 0.5, 1).translate(0, -0.15, 0), "#1f8f3f"), paintGeo(new THREE.TorusGeometry(0.15, 0.028, 10, 28).rotateX(Math.PI / 2).translate(0, 0.15, 0), "#ffffff"), paintGeo(new THREE.SphereGeometry(0.135, 20, 10, 0, 6.283, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.13, 0), "#ffffff")].map(strip)), m = keep(std({ vertexColors: true, roughness: 0.75, emissive: "#ffffff", emissiveIntensity: 0.05 })), halo = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color("#c6f000").multiplyScalar(1.6), transparent: true, opacity: 0.85 })), ring = new THREE.TorusGeometry(0.4, 0.02, 8, 48);
    for (const o of bags) { const a = new THREE.Mesh(sack, m), h = new THREE.Mesh(ring, halo); (a.castShadow = true), a.scale.setScalar(1.25), o.add(a, h); }
  }
  yield;
  // --- where something blows out ----------------------------------------------------------------------------------------------------------------
  if (wall.vents.length) {
    const hot = wall.hazard.what === "steam", g = [];
    for (const v of wall.vents) { const n = face.normalAt(v.a, v.y), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n), Z = wall.out(v.a, v.y); for (const [r, c, z] of [[0.52, hot ? "#ff5a14" : "#0c2a36", 0.03], [0.34, hot ? "#1a0b06" : "#04141c", 0.045]]) g.push(paintGeo(new THREE.CircleGeometry(r, 30).applyQuaternion(q).translate(v.a + n.x * z, v.y + n.y * z, Z + n.z * z), c)); const rim = new THREE.TorusGeometry(0.52, 0.11, 10, 30), p = rim.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.16 * Math.sin(Math.atan2(p.getY(i), p.getX(i)) * 5 + v.id); p.setXY(i, p.getX(i) * k, p.getY(i) * k); } rim.computeVertexNormals(), g.push(paintGeo(rim.applyQuaternion(q).translate(v.a, v.y, Z + 0.02), hot ? "#3a3032" : "#cfc7b2")); }
    add(merge(g.map(strip)), keep(std({ vertexColors: true, roughness: 0.8, ...(hot ? { emissive: "#ff4a10", emissiveIntensity: 0.12 } : {}) })), "vents");
  }

  yield;
  // --- what comes down: a few of them, moved to wherever the race's clock says -----------------------------------------------------------------
  const F = FALLS[wall.hazard?.what], pool = [], marks = [];
  if (F) {
    const g = keep(fallGeo(wall.hazard.what)), m = keep(std({ color: F.color, roughness: F.glow && wall.hazard.what !== "meteor" ? 0.12 : 0.85, ...(F.glow ? { emissive: F.glow, emissiveIntensity: wall.hazard.what === "meteor" ? 0.35 : 0.4 } : {}) }));
    if (wall.hazard.what === "meteor") {
      // (a crust gone dark over what's still molten: it shows through the cracks)
      m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vL;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvL = position;"); sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vL;\n${NOISE}`).replace("#include <emissivemap_fragment>", "float hc = min(crackAt(vL.xy * 2.6 + vL.z), crackAt(vL.zy * 2.6 + 5.0)); totalEmissiveRadiance = mix(vec3(0.12, 0.01, 0.0), vec3(3.2, 0.75, 0.1), smoothstep(0.16, 0.0, hc)) + vec3(0.5, 0.08, 0.0) * smoothstep(0.5, 0.0, hc);"); };
      m.customProgramCacheKey = () => "climbMeteor1";
    }
    for (let k = 0; k < 14; k++) { const o = new THREE.Mesh(g, m); (o.castShadow = true), (o.visible = false), (o.frustumCulled = false), group.add(o), pool.push(o); }
    // (the line it'll come down, in light, before it does)
    for (let k = 0; k < 4; k++) { const r = createRibbon(12, { color: "#ffb300", px: 9, opacity: 0.5, glow: true, dash: [0.7, 0.5] }); (r.mesh.visible = false), group.add(r.mesh), marks.push(r), kept.push(r); }
  }
  const seen = new Set();
  yield;
  // --- the wind, in streaks -------------------------------------------------------------------------------------------------------------------------
  let gale = null;
  if (wall.hazard?.kind === "gust") {
    const n = tier >= 3 ? 170 : 80, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1), at = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) at[i] = hash2(i, 7 + (i % 4) * 31);
    g.setIndex(q.index), g.setAttribute("position", q.attributes.position), g.setAttribute("uv", q.attributes.uv), g.setAttribute("aAt", new THREE.InstancedBufferAttribute(at, 4)), (g.instanceCount = n);
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uRun: { value: 0 }, uK: { value: 0 }, uY: { value: 0 }, uZ: { value: 0 } }, name: "Wind", vertexShader: "attribute vec4 aAt; uniform float uRun, uK, uY, uZ; varying vec2 vUv; void main() { vUv = uv; vec3 B = vec3(34.0, 22.0, 5.0), p = vec3(aAt.x * B.x + uRun * (0.8 + 0.5 * aAt.w), aAt.y * B.y - uY, aAt.z * B.z); p.xy = mod(p.xy, B.xy) - B.xy * 0.5; p.y += uY + 0.25 * sin(p.x * 0.6 + aAt.w * 9.0); p.z += uZ + 0.4; p.x += position.x * (2.6 + 2.4 * aAt.w); p.y += position.y * 0.035; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }", fragmentShader: "varying vec2 vUv; uniform float uK; void main() { gl_FragColor = vec4(vec3(1.0), abs(uK) * 0.42 * smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x) * smoothstep(0.5, 0.1, abs(vUv.y - 0.5))); }" }));
    gale = new THREE.Mesh(g, m), (gale.frustumCulled = false), (gale.visible = false), (gale.renderOrder = 6), (gale.name = "wind"), group.add(gale);
  }

  yield;
  // --- the ropes: taut from a climber to the top, over whatever the wall swells out between ------------------------------------------------------------
  const ropes = [], hull = [];
  // (your own, from your own eyes: a real one, as thick as a finger and laid in its two colors, for as far as you'd see that)
  const LAID = 5, cord = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.0056, 0.0056, 1, 10, 1, true)), keep(new THREE.MeshStandardMaterial({ roughness: 0.85, name: "Rope" }))), UY = new THREE.Vector3(0, 1, 0), laid = new THREE.Vector3();
  cord.material.map = keep(canvasTex(32, 32, (g) => { (g.fillStyle = "#ffffff"), g.fillRect(0, 0, 32, 32), (g.strokeStyle = "#26352a"), (g.lineWidth = 5); for (const x of [-32, 0, 32]) for (const s of [1, -1]) g.beginPath(), g.moveTo(x + (s < 0 ? 32 : 0), 0), g.lineTo(x + (s < 0 ? 0 : 32), 32), g.stroke(); }));
  (cord.visible = false), (cord.name = "your rope"), group.add(cord);
  /** eyes: it's yours, and you see it from where you hang. */
  function rope(k, at, color, on = true, eyes = false) {
    let r = ropes[k];
    if (!r) { r = ropes[k] = createRibbon(26, { color, px: 2.6, opacity: 0.95 }); group.add(r.mesh), kept.push(r); }
    r.mesh.visible = on;
    if (eyes || r.cord) cord.visible = r.cord = on && eyes;
    if (!on) return;
    r.color.set(color);
    // (its line is the hull of the rock between: a rope under load touches only what sticks out)
    hull.length = 0;
    const n = 18, y0 = at.y, y1 = H + 0.42;
    if (y1 - y0 < 0.4) return void (r.mesh.visible = false);
    for (let i = 0; i <= n; i++) {
      const u = i / n, y = y0 + (y1 - y0) * u, a = at.x + (pin(at.x, -half + 1.2, half - 1.2) - at.x) * u, z = i === 0 ? at.z : i === n ? zTop + 0.6 : wall.out(a, y) + 0.05;
      while (hull.length > 1) { const p = hull[hull.length - 2], q = hull[hull.length - 1]; if ((q[2] - p[2]) * (y - p[1]) <= (z - p[2]) * (q[1] - p[1])) hull.pop(); else break; }
      hull.push([a, y, z]);
    }
    if (r.cord) {
      const [p, q] = hull, u = Math.min(1, LAID / Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])), m = p.map((c, i) => c + (q[i] - c) * u);
      laid.set(m[0] - p[0], m[1] - p[1], m[2] - p[2]);
      cord.position.set((p[0] + m[0]) / 2, (p[1] + m[1]) / 2, (p[2] + m[2]) / 2), (cord.scale.y = laid.length()), cord.material.color.set(color), cord.material.map.repeat.set(1, cord.scale.y / 0.036), cord.quaternion.setFromUnitVectors(UY, laid.normalize());
      hull[0] = m;
    }
    r.set(hull);
  }
  yield;
  // --- the way up, in light: from where you are to a few moves ahead ------------------------------------------------------------------------------------
  const way = createRibbon(40, { color: "#c6f000", px: 5, opacity: 0.75, dash: [0.34, 0.3], glow: true, depthTest: false });
  way.mesh.visible = false, way.mesh.renderOrder = 7, group.add(way.mesh), kept.push(way);
  const wayPts = [];
  function showWay(a, y, k = 1) {
    way.mesh.visible = k > 0.02;
    if (!way.mesh.visible) return;
    way.opacity = 0.75 * k;
    const l = wall.lines[Math.max(0, wall.lineAt(a, y + 1).line)] ?? wall.lines[0];
    let best = null;
    if (wall.lineAt(a, y + 1).line >= 0) best = l; else { let d = 1e9; for (const q of wall.lines) for (const p of q) { const e = Math.hypot(p[0] - a, p[1] - y - 1.5); if (e < d) (d = e), (best = q); } }
    wayPts.length = 0;
    for (const [pa, py] of best) if (py > y + 1.1 && py < y + 9.5) wayPts.push([pa, py, wall.out(pa, py) + 0.14]);
    if (wayPts.length > 1) way.set(wayPts); else way.mesh.visible = false;
  }

  yield;
  // --- where a leap would land: a ring of light on the rock, closing as you're about to ------------------------------------------------------------------
  const land = new THREE.Group(), landM = keep(new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false }));
  for (const [r, w] of [[0.42, 0.045], [0.16, 0.03]]) { const o = new THREE.Mesh(new THREE.TorusGeometry(r, w, 10, 40), landM); (o.renderOrder = 8), (o.frustumCulled = false), land.add(o); }
  (land.visible = false), (land.name = "landing"), group.add(land);
  const UZ = new THREE.Vector3(0, 0, 1), landK = { k: 0 };
  function landing(to, dt, t) {
    landK.k += ((to ? 1 : 0) - landK.k) * Math.min(1, dt * 10);
    land.visible = landK.k > 0.03;
    if (to) { const y = pin(to.y + 0.5, 0, H - 0.1), n = face.normalAt(to.a, Math.min(y, H - 0.6)); land.position.set(to.a, y, wall.out(to.a, y)).addScaledVector(n, 0.16), land.quaternion.setFromUnitVectors(UZ, n); }
    (landM.opacity = 0.9 * landK.k), land.children[0].scale.setScalar(1 + 0.13 * Math.sin(t * 6)), land.children[1].scale.setScalar(1 - 0.2 * Math.sin(t * 6));
  }

  yield;
  // --- your own hands, in VR: a ring round the hold each could take; round the one it has, as much of a ring as your arms have left -------
  const SEG = 60, mitts = [0, 1].map(() => {
    const geo = keep(new THREE.RingGeometry(0.086, 0.1, SEG, 1, Math.PI / 2)), m = keep(new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })), o = new THREE.Mesh(geo, m);
    (o.visible = false), (o.renderOrder = 8), (o.frustumCulled = false), (o.name = "hand ring"), group.add(o);
    return { o, m, geo, k: 0 };
  });
  /** Hand i's: at, the place on the rock it has or could take, or null; left: it has it, and this much is left in your arms, 0 … 1 (null: it could take it, from d m away); eye: where you look from. */
  function hand(i, at, left, d, eye, dt, t) {
    const { o, m, geo } = mitts[i], held = left != null, r = mitts[i];
    r.k += ((!at ? 0 : held ? (left < 0.5 ? 0.95 : 0.6) : 0.4 + 0.5 * pin(1 - d / 0.3, 0, 1)) - r.k) * Math.min(1, dt * 14);
    o.visible = r.k > 0.03;
    if (at) {
      o.position.copy(at);
      geo.setDrawRange(0, 6 * Math.max(1, Math.round(SEG * (held ? pin(left, 0, 1) : 1))));
      m.color.set(!held || left >= 0.5 ? "#c6f000" : left >= 0.25 ? "#ffb300" : "#ff4a3a"), o.scale.setScalar(held ? 1 : 0.8);
    }
    if (o.visible) o.lookAt(eye);
    m.opacity = r.k * (held && left < 0.25 ? 0.7 + 0.3 * Math.sin(t * 13) : 1);
  }

  let rung = 9, spin = 0;
  const v3 = new THREE.Vector3();
  return {
    group, face, place, puffs, L, sunC, zTop, bell,
    ready: place.ready,
    /** The bell, by whoever's up. */
    ring() { rung = 0, place.cheer(1); },
    cheer: (k) => place.cheer(k),
    rope, way: showWay, landing, hand,
    /** Chalk (or snow, or dust) off a hand taking a hold. */
    grab(a, y, k = 1, color = null) {
      const n = face.normalAt(a, y, v3), z = wall.out(a, y);
      for (let i = 0; i < 2 * k; i++) puffs.puff(a + n.x * 0.12, y, z + 0.12, (Math.random() - 0.5) * 0.7, 0.1 + 0.3 * Math.random(), 0.4 + 0.4 * Math.random(), { life: 0.6, from: 0.05, to: 0.34 * (0.7 + 0.3 * k), color: color ?? (wall.id === "icefall" ? "#ffffff" : wall.id === "moon" ? "#c9cad2" : "#f1f2ee"), a: 0.4, drag: 3, g: wall.g ? -0.3 : -1.4 });
    },
    burst(a, y, z, color, n = 10, k = 1) { for (let i = 0; i < n; i++) puffs.puff(a, y, z, (Math.random() - 0.5) * 5 * k, (Math.random() - 0.2) * 4 * k, (0.4 + Math.random()) * 3 * k, { life: 0.9, from: 0.1, to: 0.8 * k, color, a: 0.6, drag: 2.4, g: -3 * (wall.g ?? 1) }); },
    /** The bags left for you, at race time T: the ones you've had are gone. */
    bags(got, t) { for (const o of bags) { o.visible = !got?.has(o.userData.id); if (o.visible) o.children[0].rotation.y = t * 1.2, o.children[1].scale.setScalar(1 + 0.08 * Math.sin(t * 3 + o.userData.id)); } },
    /** What the wall throws, this frame. falls, jets, wind: climber.js's own lists. */
    hazards(hz, T, dt, y) {
      let m = 0, p = 0;
      if (F) for (const f of hz.falls(T)) {
        const z = wall.out(f.a, f.y) + 0.32;
        if (!f.out) {
          // about to go: a crumble where it hangs, and its line lit down to you
          if (f.y0 > y - 4 && f.y0 < y + 46 && m < marks.length) { const r = marks[m++], pts = []; for (let i = 0; i < 12; i++) { const q = f.y0 - i * 1.6; if (q > 0) pts.push([f.a, q, wall.out(f.a, q) + 0.2]); } (r.mesh.visible = true), (r.opacity = 0.2 + 0.5 * f.warn * (0.6 + 0.4 * Math.sin(T * 22))), r.set(pts); if (!reduced && Math.random() < dt * 26) puffs.puff(f.a + (Math.random() - 0.5) * 0.8, f.y0, wall.out(f.a, f.y0) + 0.2, 0, -0.6, 0.5, { life: 0.9, from: 0.08, to: 0.5, color: F.trail, a: 0.55, drag: 1, g: -4 }); }
          continue;
        }
        if (p >= pool.length || Math.abs(f.y - y) > 75) continue;
        const o = pool[p++], w = wall.hazard.what;
        o.visible = true, o.position.set(f.a, f.y, z + 0.06 * Math.sin(T * 9 + f.id)), o.scale.setScalar(f.size * (w === "meteor" ? 0.95 : 1));
        w === "icicle" || w === "shard" ? o.rotation.set(0.06 * Math.sin(T * 5 + f.spin), f.spin + T * (w === "shard" ? 3 : 0.4), 0.05) : o.rotation.set(f.spin + T * 4.4, f.spin * 2 + T * 1.7, T * 2.6);
        if (!reduced && Math.abs(f.y - y) < 40 && Math.random() < dt * 34) puffs.puff(f.a + (Math.random() - 0.5) * 0.4, f.y + 0.4, z, (Math.random() - 0.5), 1.2, 0.5, { life: w === "meteor" ? 0.55 : 0.8, from: 0.2, to: w === "meteor" ? 0.7 : 1, color: F.trail, a: w === "meteor" ? 0.8 : 0.4, drag: 1.4, g: -1 });
        if (w === "meteor" && Math.random() < dt * 40) puffs.spark(f.a, f.y + 0.3, z + 0.1, (Math.random() - 0.5) * 2, 3, Math.random() * 2, { life: 0.5, color: "#ff9a4a" });
      }
      for (let k = p; k < pool.length; k++) pool[k].visible = false;
      for (let k = m; k < marks.length; k++) marks[k].mesh.visible = false;
      if (wall.vents.length) for (const v of hz.jets(T)) {
        if (Math.abs(v.y - y) > 38) continue;
        const n = face.normalAt(v.a, v.y, v3), z = wall.out(v.a, v.y), steam = v.what === "steam";
        if (v.on > 0.3) {
          if (!seen.has(v.id)) seen.add(v.id);
          for (let i = 0, k = (reduced ? 40 : 130) * dt * (tier >= 3 ? 1 : 0.6); i < k; i++) { const s = 6 + 5 * Math.random(); puffs.puff(v.a + (Math.random() - 0.5) * 0.4, v.y + (Math.random() - 0.5) * 0.4, z + 0.1, n.x * s + (Math.random() - 0.5) * 2.2, n.y * s + (steam ? 1.6 : 0.6) + (Math.random() - 0.5) * 2, n.z * s, { life: steam ? 1.1 : 0.85, from: 0.18, to: steam ? 2 : 1.1, color: steam ? "#f1ebe6" : "#f3fbff", a: steam ? 0.42 : 0.62, drag: 1.9, g: steam ? 1.4 : -9 }); }
        } else {
          seen.delete(v.id);
          if (v.warn > 0.05 && Math.random() < dt * 26 * v.warn) puffs.puff(v.a + (Math.random() - 0.5) * 0.5, v.y, z + 0.08, n.x + (Math.random() - 0.5), 0.4 + Math.random(), 0.9, { life: 0.6, from: 0.08, to: 0.5, color: steam ? "#ffd2b0" : "#dff4ff", a: 0.5, drag: 2, g: steam ? 1 : -3 });
        }
      }
      if (gale) { const W = hz.wind(T), U = gale.material.uniforms, k = W.k || W.warn * 0.25; (gale.visible = Math.abs(k) > 0.02), (U.uK.value = k), (U.uRun.value += dt * 26 * Math.sign(k || 1) * Math.min(1, 0.3 + Math.abs(k))), (U.uY.value = y), (U.uZ.value = wall.out(0, y)); }
    },
    update(dt, t, cam, y = 0) {
      face.update(t, y), place.update(dt, t, cam), puffs.update(t, sunC);
      rung += dt;
      spin = rung < 4 ? 0.62 * Math.exp(-rung * 0.8) * Math.sin(rung * 7.4) : 0;
      bell.rotation.z = spin, bell.children[1].rotation.z = -spin * 0.6, (bell.children[1].position.x = -spin * 0.22);
    },
    dispose() {
      face.dispose(), place.dispose(), puffs.dispose(), group.removeFromParent();
      group.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
      for (const k of kept) k.dispose?.();
    },
  };
}
