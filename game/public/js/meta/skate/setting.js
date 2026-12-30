// Where the Send Skate Park is (install.js, /skate): the light over it (engine/cinema.js, the hour your own clock says),
// what's painted on its slab, the lawns, trees, lamps and benches the paths run between (park.js plans them: the board
// meets every one), the fence and its boards, grandstands with fans over the big features, floodlights, a screen, flags,
// food trucks, and the city round it all with its hills behind.
//   const S = await createSetting({ meta, park, sky, lights });   S.look (for buildParkMeshes)   S.update(dt, t, focus)
import * as THREE from "three";
import { breath, inSteps } from "../../engine/breath.js";
import { createCinema } from "../../engine/cinema.js";
import { floodTower } from "../../engine/floodtower.js";
import { createGrandstands } from "../../engine/grandstand.js";
import { farLand, landMaterial } from "../../engine/land.js";
import { strip } from "../../engine/coast.js";
import { canvasTex, paintGeo, std } from "../../racing/build.js";
import { createBuildings } from "../../racing/buildings.js";
import { GREEN, INK, LIME, WHITE, arch, banner, merge, sails, softBox, tube } from "../../skiing/dressing.js";
import { createFans } from "../sports/fans.js";
import { createTrees } from "../trees.js";
import { createWind } from "../wind.js";
import { ridge } from "../../racing/themes.js";
import { LAND_SIZE, slabOver } from "./park.js";

const PI = Math.PI, MASK = 2; // (the slab's edge as a picture: ±2 m across it)
const post = (r, h, x, y, z, c, n = 14) => paintGeo(new THREE.CylinderGeometry(r * 0.86, r, h, n).translate(x, y + h / 2, z), c);
const block = (w, h, d, x, y, z, c, r = 0.03) => paintGeo(softBox(w, h, d, Math.min(r, w * 0.4, h * 0.4, d * 0.4)).translate(x, y + h / 2, z), c);
const rod = (a, b, r, c, n = 8) => paintGeo(tube([a, b], r, 1, n), c);

/** The light for the hour: ?mood= to look at one. */
function moodNow() {
  const q = new URLSearchParams(location.search).get("mood"), h = new Date().getHours() + new Date().getMinutes() / 60;
  if (["day", "golden", "sunset", "night"].includes(q)) return q;
  return h < 6 || h >= 19 ? "night" : h < 8.5 || (h >= 15.5 && h < 17.5) ? "golden" : h >= 17.5 ? "sunset" : "day";
}

/** Where the slab lies in the lawn, for the ground's shader. */
export function* maskOf(park, n) {
  const [W, H] = LAND_SIZE, h = new Uint16Array(n * n), half = THREE.DataUtils.toHalfFloat, all = half(1);
  yield* slabOver(park, n, n, MASK, (i, j, d) => d > -MASK && (h[j * n + i] = d < MASK ? half(0.5 + d / (2 * MASK)) : all));
  const t = new THREE.DataTexture(h, n, n, THREE.RedFormat, THREE.HalfFloatType);
  (t.minFilter = t.magFilter = THREE.LinearFilter), (t.needsUpdate = true);
  return { map: t, box: [0, 0, W, H] };
}

/** What's painted on the plaza: a wave of Send's greens under SEND IT, its bolt, stripes toward the ramps. */
const ART = [200, 284, 84, 94];
function artOf(low) {
  const k = low ? 18 : 24, t = canvasTex(ART[2] * k, ART[3] * k, (g, w, h) => {
    g.scale(k, k), g.clearRect(0, 0, w, h);
    const wave = (y, c, a, f, d) => { g.beginPath(), g.moveTo(-2, y); for (let x = -2; x <= 86; x += 0.5) g.lineTo(x, y + a * Math.sin(x * f + d) + a * 0.5 * Math.sin(x * f * 2.3 + d * 2)); for (let x = 86; x >= -2; x -= 0.5) g.lineTo(x, y + 5.2 + a * Math.sin(x * f + d + 0.5) + a * 0.4 * Math.sin(x * f * 2.1 + d)); g.closePath(), (g.fillStyle = c), g.fill(); };
    g.save(), g.beginPath(), g.roundRect(4, 4, 76, 84, 9), g.clip();
    wave(40, "#0f5a2c", 3.4, 0.09, 0.4), wave(45.5, "#1f8f3f", 3.2, 0.09, 0.9), wave(51, "#8fd61c", 3, 0.09, 1.3), wave(56.4, "#c6f000", 2.8, 0.09, 1.8), wave(62, "#f1f3ee", 2.4, 0.09, 2.2);
    g.restore();
    // SEND IT, across the lower plaza, read as you drop in
    g.save(), g.translate(42, 71), (g.font = "italic 900 17px system-ui, sans-serif"), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.lineJoin = "round"), (g.lineWidth = 2.6), (g.strokeStyle = INK), g.strokeText("SEND IT", 0, 0, 62), (g.fillStyle = "#f6f8f4"), g.fillText("SEND IT", 0, 0, 62), g.restore();
    // targets and arrows
    for (const [x, y, r] of [[14, 24, 4.6], [70, 22, 4.6], [68, 80, 3.6]]) [[r, "#f1f3ee"], [r * 0.78, "#1f8f3f"], [r * 0.54, "#f1f3ee"], [r * 0.3, "#c6f000"]].forEach(([q, c]) => { g.beginPath(), g.arc(x, y, q, 0, 7), (g.fillStyle = c), g.fill(); });
    (g.lineWidth = 0.5), (g.strokeStyle = "#c6f000");
    for (let i = 0; i < 5; i++) g.beginPath(), g.moveTo(38, 14 - i * 1.6), g.lineTo(42, 11 - i * 1.6), g.lineTo(46, 14 - i * 1.6), g.stroke();
  }, { repeat: false });
  t.flipY = false, (t.needsUpdate = true);
  return { map: t, box: ART };
}

const PALE = new THREE.Color("#ffffff");

export async function createSetting({ meta, park, sky, lights }) {
  const E = meta.engine, { scene, renderer } = E, tier = E.tier, low = tier === 1, mood = moodNow(), night = mood === "night" ? 1 : mood === "sunset" ? 0.5 : 0, root = new THREE.Group(), animated = [], culls = [], ready = [], own = [];
  root.name = "skate-setting";
  scene.add(root);
  // the world's own night goes: this place has its own light
  for (const l of Object.values(lights ?? {})) (l.visible = false), (l.castShadow = false);
  for (const o of Object.values(sky ?? {})) if (o?.isObject3D) o.visible = false;
  meta.lamplit = true; // (lit, whatever the hour: no aura)
  const light = createCinema(E, { mood, at: [240, 330], reach: 62 }), F = park.fence, mid = [(F[0] + F[2]) / 2, (F[1] + F[3]) / 2];
  await breath();
  const keep = (x) => (own.push(x), x), vc = (o = {}) => std({ vertexColors: true, roughness: 0.6, ...o });
  const add = (geo, mat, o = {}) => { const m = new THREE.Mesh(keep(geo), mat); (m.castShadow = o.shadow ?? true), (m.receiveShadow = true), (m.matrixAutoUpdate = false), root.add(m); return m; };
  let a = 90210;
  const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647), R = (p, q) => p + rnd() * (q - p);
  const solid = [], metal = [], glow = [], fansAt = [];
  const put = (list, gs, x, z, ry = 0, y = 0) => list.push(...gs.map((g) => g.rotateY(ry).translate(x, y, z)));

  // --- the lawns: trees, lamps along the paths, benches that look out over the concrete -----------------------------------------
  const wind = createWind({ x0: 0, z0: 0, x1: 600, z1: 600 }), still = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1));
  still.needsUpdate = true;
  const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
  const trees = createTrees({ root, flora: { shared }, colliders: { circle() {} } });
  const plant = (kind, region, x, z, s) => { const seq = [s, rnd(), 0.4 + 0.4 * s]; trees.plant(kind, region, [[x, z, -0.05]], () => (seq.length ? seq.shift() : 0.5)); };
  for (const t of park.garden.trees) plant("tree", t.k < 0.62 ? "kingdom" : "valley", t.x, t.z, t.s);
  // and the ring of them between the walk and the streets
  const around = [];
  for (let k = 0; k < 5200 && around.length < (low ? 90 : 230); k++) {
    const x = R(40, 560), z = R(48, 552);
    if (park.slabAt(x, z) > -3 || (x > F[0] - 24 && x < F[2] + 24 && z > F[1] - 24 && z < F[3] + 24) || around.some((o) => Math.hypot(o[0] - x, o[1] - z) < 8.5)) continue;
    around.push([x, z]), plant(rnd() < 0.14 ? "pine" : "tree", rnd() < 0.6 ? "kingdom" : "valley", x, z, rnd());
  }
  // shrubs and azaleas in beds along the fence and under the trees
  const beds = [];
  for (let k = 0; k < 4000 && beds.length < (low ? 60 : 190); k++) {
    const t = k % 3 ? null : park.garden.trees[Math.floor(rnd() * park.garden.trees.length)], e = Math.floor(rnd() * 4), u = rnd(), n = R(1.2, 3.4);
    const [x, z] = t ? [t.x + R(-3, 3), t.z + R(-3, 3)] : [[F[0] + u * (F[2] - F[0]), F[1] + n], [F[2] - n, F[1] + u * (F[3] - F[1])], [F[0] + u * (F[2] - F[0]), F[3] - n], [F[0] + n, F[1] + u * (F[3] - F[1])]][e];
    if (park.slabAt(x, z) < -1.3 && !beds.some((b) => Math.hypot(b[0] - x, b[1] - z) < 1.1)) beds.push([x, z, 0]);
  }
  for (const [k, region] of ["kingdom", "valley"].entries()) trees.plant("bush", region, beds.filter((_, i) => i % 2 === k), rnd);
  await trees.grow();
  culls.push({ cull: (eye) => trees.cull(eye, low ? 240 : 460) }), animated.push((t) => (wind.update(Date.now(), t), trees.update(t)));
  for (const l of park.garden.lamps) {
    await breath();
    put(metal, [post(0.13, 0.5, 0, 0, 0, "#1d2422"), post(0.055, 4.6, 0, 0.4, 0, "#1d2422"), paintGeo(tube([[0, 4.9, 0], [0, 5.25, 0], [0, 5.35, 0.3], [0, 5.3, 0.62]], 0.035, 12, 8), "#1d2422"), block(0.34, 0.09, 0.5, 0, 5.22, 0.72, "#1d2422")], l.x, l.z, l.x * 7);
    put(glow, [paintGeo(softBox(0.26, 0.03, 0.42, 0.012).translate(0, 5.2, 0.72), "#ffe9c4")], l.x, l.z, l.x * 7);
  }
  for (const b of park.garden.benches) {
    await breath();
    const g = [];
    for (let k = 0; k < 4; k++) g.push(block(1.86, 0.045, 0.105, 0, 0.415, -0.18 + k * 0.12, ["#b98553", "#ad7a48", "#c4905d", "#b07e4e"][k]));
    for (const x of [-0.72, 0.72]) g.push(block(0.06, 0.4, 0.42, x, 0, 0, "#2a2f2d"), block(0.16, 0.02, 0.48, x, 0, 0, "#2a2f2d"));
    put(solid, g, b.x, b.z, b.ry);
  }

  // --- the fence: welded mesh between steel posts, boards along the foot of it, the gate ------------------------------------------
  {
    const [x0, z0, x1, z1] = F, sides = [[x0, z0, x1, z0, 0], [x1, z0, x1, z1, -PI / 2], [x1, z1, x0, z1, PI], [x0, z1, x0, z0, PI / 2]], net = [], boards = [[], [], [], []];
    const wire = keep(canvasTex(64, 128, (g, w, h) => { g.clearRect(0, 0, w, h), (g.strokeStyle = "#ffffff"), (g.lineWidth = 6); g.strokeRect(0, 0, w, h); }));
    const WORDS = [["SEND IT", "#0e3b1c", LIME], ["SEND SKATE PARK", LIME, INK], ["SENDY UNIVERSE", "#f4f7f2", "#137a35"], ["SEND SPORTS", "#137a35", "#ffffff"]];
    for (const [ax, az, bx, bz, ry] of sides) {
      await breath();
      const l = Math.hypot(bx - ax, bz - az), n = Math.round(l / 4), ux = (bx - ax) / l, uz = (bz - az) / l;
      for (let k = 0; k <= n; k++) { const x = ax + ux * l * (k / n), z = az + uz * l * (k / n); metal.push(post(0.04, 2.3, x, 0, z, "#39413d", 10), paintGeo(new THREE.SphereGeometry(0.045, 10, 6).translate(x, 2.3, z), "#39413d")); }
      for (const h of [0.92, 2.22]) metal.push(rod([ax, h, az], [bx, h, bz], 0.022, "#39413d"));
      const g = new THREE.PlaneGeometry(l, 1.3), U = g.attributes.uv;
      for (let i = 0; i < U.count; i++) U.setXY(i, U.getX(i) * (l / 0.1), U.getY(i) * 6.5);
      net.push(g.rotateY(ry).translate((ax + bx) / 2, 1.57, (az + bz) / 2));
      for (let k = 0; k < n; k++) { const u = (k + 0.5) / n, x = ax + ux * l * u, z = az + uz * l * u, w = Math.floor(k / 2) % 4; for (const s of [0, PI]) boards[w].push(new THREE.PlaneGeometry(l / n - 0.1, 0.72).rotateY(ry + s).translate(x + Math.sin(ry + s) * 0.03, 0.5, z + Math.cos(ry + s) * 0.03)); }
    }
    add(merge(net), keep(std({ map: wire, color: "#59645f", transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.5, name: "Fence" })), { shadow: false });
    for (const [i, l] of boards.entries()) { await breath(); const t = keep(banner(...WORDS[i])); add(merge(l), keep(std({ map: t, roughness: 0.5, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: night > 0.3 ? 0.22 : 0.02 })), { shadow: false }); }
    await breath();
    arch(root, keep, { x: 240, z: 404, wide: 18, h: 7.4, r: 0.6, yaw: PI, front: keep(banner("SEND SKATE PARK", INK, LIME)), back: keep(banner("SEND IT!", INK, LIME)), night });
  }

  // --- the grandstands over the big features, their fans ----------------------------------------------------------------------------
  await breath();
  const G = createGrandstands({ tier, night });
  for (const [x, z, yaw, len, rows, name] of [[176, F[1] - 8, 0, 44, 12, "MEGA RAMP"], [244, F[1] - 8, 0, 54, 12, "MEGA RAMP"], [F[2] + 8, 316, -PI / 2, 54, 11, "SEND BOWLS"], [204, F[3] + 8, PI, 44, 10, "STREET PLAZA"], [280, F[3] + 8, PI, 44, 10, "STREET PLAZA"]]) await breath(), G.stand({ x, z, yaw, len, rows, name });
  const stands = await inSteps(G.finishing((g, m, o) => add(g, m, o), keep));
  if (stands.mesh) root.add(stands.mesh);
  fansAt.push(...stands.seats.filter(() => rnd() < (tier >= 3 ? 0.7 : 0.4)));
  for (let k = 0; k < (tier >= 3 ? 150 : 70); k++) { // (and along the fence, looking in)
    const s = Math.floor(rnd() * 4), u = rnd(), x = s % 2 ? (s === 1 ? F[2] + 1 : F[0] - 1) + (s === 1 ? 1 : -1) * R(0, 2.6) : F[0] + u * (F[2] - F[0]), z = s % 2 ? F[1] + u * (F[3] - F[1]) : (s === 0 ? F[1] - 1 : F[3] + 1) + (s === 0 ? -1 : 1) * R(0, 2.6);
    fansAt.push([x, 0, z, [0, -PI / 2, PI, PI / 2][s] + R(-0.4, 0.4)]);
  }
  let cheer = 0.35;

  await breath();
  // --- floodlights on lattice towers, the big screen, flags ------------------------------------------------------------------------
  for (const [x, z] of [[F[0] - 7, F[1] + 10], [F[2] + 7, F[1] + 10], [F[0] - 7, F[3] - 12], [F[2] + 7, F[3] - 12], [F[0] - 7, mid[1]], [306, F[1] - 7], [360, F[3] + 7]]) {
    await breath();
    const T = floodTower(27), ry = Math.atan2(mid[0] - x, mid[1] - z);
    put(metal, T.frame, x, z, ry), put(glow, T.lamps, x, z, ry);
  }
  {
    const face = keep(canvasTex(1024, 512, (g, w, h) => {
      const q = g.createLinearGradient(0, 0, w, h);
      q.addColorStop(0, "#0b2a15"), q.addColorStop(0.6, "#137a35"), q.addColorStop(1, "#8fd61c"), (g.fillStyle = q), g.fillRect(0, 0, w, h);
      g.globalAlpha = 0.25; for (let k = 0; k < 9; k++) (g.fillStyle = k % 2 ? LIME : "#0b2a15"), g.beginPath(), g.moveTo(k * 150 - 200, h), g.lineTo(k * 150 - 130, h), g.lineTo(k * 150 + 160, 0), g.lineTo(k * 150 + 90, 0), g.fill();
      (g.globalAlpha = 1), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.lineJoin = "round"), (g.font = "italic 900 210px system-ui, sans-serif"), (g.lineWidth = 26), (g.strokeStyle = INK), g.strokeText("SEND IT", w / 2, 210, w - 90), (g.fillStyle = "#ffffff"), g.fillText("SEND IT", w / 2, 210, w - 90);
      (g.font = "800 58px system-ui, sans-serif"), (g.fillStyle = LIME), g.fillText("SEND SKATE PARK", w / 2, 392, w - 120);
    }, { repeat: false }));
    for (const [x, z, ry] of [[364, F[1] - 9, 0], [F[0] - 10, 226, PI / 2]]) {
      const g = [block(15.4, 8, 0.5, 0, 5, -0.32, "#15191a", 0.12)];
      for (const p of [-5.4, 5.4]) g.push(post(0.24, 13.6, p, 0, -0.95, "#39413d"), rod([p, 0.2, -3.6], [p, 9, -1], 0.1, "#39413d"), block(1.4, 0.4, 4, p, 0, -2, "#9a978f"));
      put(solid, g, x, z, ry);
      add(new THREE.PlaneGeometry(14.8, 7.4).translate(0, 9, -0.05).rotateY(ry).translate(x, 0, z), keep(new THREE.MeshBasicMaterial({ map: face, color: new THREE.Color("#ffffff").multiplyScalar(night ? 1.5 : 1) })), { shadow: false });
    }
  }
  sails(root, keep, [...[-4, -3, -2, 2, 3, 4].map((k) => ({ x: 240 + k * 5.4, y: 0, z: F[3] + 2.2, ry: PI })), ...Array.from({ length: 9 }, (_, k) => ({ x: 150 + k * 15, y: 0, z: 159.5 - 6, ry: 0.2 }))], animated, night);

  // --- food trucks and their tables on the west walk --------------------------------------------------------------------------------
  for (const [i, [c, d, word]] of [["#f1f3ee", GREEN, "TACOS"], [LIME, INK, "SMOOTHIES"], ["#1f8f3f", WHITE, "BURGERS"]].entries()) {
    await breath();
    const x = F[0] - 15, z = 268 + i * 13, ry = PI / 2, g = [block(6.2, 2.3, 2.3, 0, 0.62, 0, c, 0.22), block(1.7, 1.7, 2.2, 3.7, 0.62, 0, c, 0.3), block(6.3, 0.34, 2.34, 0, 0.62, 0, d, 0.06), block(8.1, 0.2, 1.9, 0.6, 0.45, 0, "#20262a", 0.05), block(2.9, 1.05, 0.05, -0.5, 1.6, 1.14, "#161b1c"), block(3.1, 0.06, 0.5, -0.5, 1.5, 1.35, "#c3c9cc"), block(0.05, 0.75, 1.8, 4.53, 1.35, 0, "#1a2529", 0.02), block(1.1, 0.4, 0.9, -1.6, 2.92, 0, "#c3c9cc", 0.08), post(0.13, 0.5, 0.9, 2.92, -0.4, "#c3c9cc")];
    for (const p of [-1.9, 3.5]) for (const s of [-1, 1]) g.push(paintGeo(new THREE.TorusGeometry(0.3, 0.13, 14, 30).translate(p, 0.42, s * 1.06), "#17191b"), paintGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.18, 20).rotateX(PI / 2).translate(p, 0.42, s * 1.08), "#c3c9cc"));
    for (const s of [-0.7, 0.7]) g.push(paintGeo(new THREE.SphereGeometry(0.13, 16, 10).scale(0.5, 1, 1).translate(4.55, 1.02, s), "#fff6dc"));
    // its awning, striped, propped open
    const aw = new THREE.PlaneGeometry(3.2, 1.3, 16, 6), P = aw.attributes.position;
    for (let k = 0; k < P.count; k++) { const v = 0.5 - P.getY(k) / 1.3; P.setXYZ(k, P.getX(k) - 0.5, 2.78 - 0.5 * v - 0.12 * v * v - (v > 0.98 ? 0.07 * Math.abs(Math.sin(P.getX(k) * 8)) : 0), 1.16 + 1.15 * v); }
    aw.computeVertexNormals(), g.push(paintGeo(aw, (X) => (Math.floor((X + 3) / 0.4) % 2 ? WHITE : GREEN)));
    put(solid, g, x, z, ry), glow.push(...[paintGeo(softBox(2.7, 0.05, 0.08, 0.02).translate(-0.5, 2.62, 1.1), "#ffe3b0")].map((q) => q.rotateY(ry).translate(x, 0, z)));
    add(new THREE.PlaneGeometry(3, 0.56).translate(-0.5, 3.28, 1.2).rotateY(ry).translate(x, 0, z), keep(std({ map: keep(banner(word, "#0e3b1c", LIME)), roughness: 0.5, emissive: "#ffffff", emissiveMap: own.at(-1), emissiveIntensity: night ? 0.6 : 0.04 })), { shadow: false });
    for (const k of [-3, 1.6]) put(solid, [post(0.05, 0.98, 0, 0, 0, "#39413d"), post(0.3, 0.03, 0, 0, 0, "#39413d", 24), paintGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 32).translate(0, 1, 0), "#e9ece6"), ...[0, 2.1, 4.2].map((q) => post(0.18, 0.7, Math.cos(q) * 0.8, 0, Math.sin(q) * 0.8, LIME, 20))], x + 5.2, z + k);
  }

  // --- the city: brick and stone on the streets round the park, glass towers behind, hills behind those ------------------------------
  await breath();
  const B = createBuildings(night, rnd);
  for (let ring = 0; ring < (low ? 2 : 3); ring++) {
    const d = [252, 304, 372][ring], n = [4, 4, 4][ring], T = [["#c9a184", "#b98a6c", "#d9c6ab", "#a8755a"], ["#b9cbd8", "#dfe6e6", "#d8c9ae", "#9fb7c8"], ["#a9bfce", "#d3dde0", "#c9bda6", "#8fabbf"]][ring];
    for (let s = 0; s < n; s++) for (let p = -d - 20; p < d + 20; ) {
      await breath();
      const w = R(...[[16, 28], [22, 38], [26, 44]][ring]), dd = [18, 26, 32][ring] + R(-2, 4), h = ring ? R(26, 62) + (rnd() < 0.36 ? R(24, ring === 2 ? 120 : 60) : 0) : R(12, 24), c = p + w / 2, back = d + dd / 2;
      const [x, z, yaw, sd] = [[c, -back, PI / 2, -1], [back, c, 0, -1], [c, back, PI / 2, 1], [-back, c, 0, 1]][s], style = ring ? (rnd() < 0.8 ? "glass" : "stone") : rnd() < 0.7 ? "stone" : "white", b = { x: 300 + x, y: 0, z: 300 + z, w, d: dd, h, yaw, sd };
      ring && (ring === 2 || low) ? B.block(b, style, T[Math.floor(rnd() * T.length)]) : B.house(b, style, T[Math.floor(rnd() * T.length)], { near: tier >= 2 && ring === 0 });
      p += w + (rnd() < 0.2 ? R(9, 18) : ring ? R(4, 12) : 0.6);
    }
  }
  await inSteps(B.finishing((g, m, o) => add(g, m, { ...o, shadow: false })));
  await breath();
  const country = keep(landMaterial({ a: ["Grass004", 0.4, "#4f7f35", "#7c9a48"], b: ["Ground054", 0.36, "#8b7756"], rock: ["#a19c92", "#5a574f"], beds: 0.2, bedsM: 7, steep: [0.2, 0.36], bare: 0.3, sheen: 0.3 }, { low }));
  root.add(farLand({ cx: 300, cz: 300, r0: 296, r1: low ? 2200 : 3800, around: low ? 120 : 280, rings: low ? 16 : 40, material: country, heightAt: (x, z) => { const r = Math.hypot(x - 300, z - 300), k = Math.min(1, Math.max(0, (r - 620) / 1500)); return -0.4 + k * k * (3 - 2 * k) * (70 + 330 * ridge(x / 780 + 4, z / 780)); } }));

  await breath();
  add(merge(solid.map(strip)), keep(vc({ side: THREE.DoubleSide })));
  await breath();
  add(merge(metal.map(strip)), keep(vc({ roughness: 0.42, metalness: 0.55 })));
  add(merge(glow.map(strip)), keep(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color("#ffffff").multiplyScalar(night > 0.3 ? 5 : 1) })), { shadow: false });
  // (the crowd's colors come off the same dice as all of the above, so after it)
  if (tier >= 2) {
    const kits = [[LIME, GREEN, "#ffffff"], ["#ffffff", GREEN, LIME], ["#1f8f3f", LIME, "#ffffff"], ["#ffd23f", GREEN, INK], ["#5fd0ff", "#ffffff", LIME], ["#ff8a3d", "#ffffff", GREEN], ["#e9f3ec", "#2b6cff", "#ffffff"]];
    ready.push(createFans(renderer, fansAt, () => { const k = kits[Math.floor(rnd() * kits.length)]; return { primary: k[0], secondary: k[1], accent: k[2] }; }, { scale: 0.66 }).then((f) => f && (root.add(f.mesh), animated.push((t, dt) => f.tick(dt, cheer)))).catch((e) => console.warn("skate: fans", e)));
  }
  await breath();
  const look = { low, mask: await inSteps(maskOf(park, low ? 768 : 1536)), art: artOf(low) };
  await Promise.all(ready);

  let cullT = 0;
  return {
    light,
    /** What the dust is lit by here: the sun and the sky of the hour (kickup.js). */
    lit: (c) => { const M = light.mood; return c.set(M.sun[2]).lerp(PALE, 0.6).multiplyScalar(night > 0.3 ? 0.42 : Math.max(0.6, Math.min(1.05, 0.5 + M.sun[3] * 0.14))); },
    night,
    look,
    /** The crowd's noise and bounce, 0 … 1: a landed line lifts it, then it settles. */
    cheer: (k) => (cheer = Math.max(cheer, k)),
    update(dt, t, focus) {
      cheer += (0.35 - cheer) * Math.min(1, dt * 0.5);
      for (const f of animated) f(t, dt);
      if ((cullT -= dt) <= 0) { cullT = 0.25; for (const c of culls) c.cull(E.camera.position); }
      light.update(dt, focus);
    },
    dispose() {
      scene.remove(root);
      for (const o of own) o.dispose?.();
    },
  };
}
