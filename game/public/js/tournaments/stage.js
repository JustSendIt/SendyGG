// Send Tournaments' hall (tournaments/main.js): a marble floor under the lamps of a dark arena, the cup on its plinth and
// the whole party round it as their own Sendlings. The coin and the dice are thrown here; the server has already judged
// them (tournaments/rules.js), so each lands the way it said. The champion climbs the plinth and the cup is theirs.
//
//   const T = createStage(host, { reduced });
//   T.party(seats, you)   T.view({ right, bottom })   (px of the screen a panel covers: the hall keeps to the rest)
//   T.coin("heads" | "tails") → Promise   T.dice([{ id, rolls: [5, 2] }]) → Promise   T.pick(id)   T.champion(ids)   T.clear()
import * as THREE from "three";
import { createEngine } from "../meta/engine.js";
import { createCinema } from "../engine/cinema.js";
import { createAvatar } from "../meta/avatar.js";
import { dressAvatar } from "../meta/sendlings/dress.js";
import { cinematic } from "../engine/figure.js";
import { softBox } from "../skiing/dressing.js";
import { meters, surface } from "../racing/trackside.js";

const LIME = "#c6f000", GOLD = "#ffc247";
/** Someone with no Sendling of their own stands in a color of the party's: [primary, secondary]. */
export const OWN = [["#9ee81f", "#c6ff5e"], ["#f4f6f0", "#c6f000"], ["#36d1ff", "#9be8ff"], ["#ffb300", "#ffd36b"], ["#5ce1e6", "#a6f1f3"], ["#ff7a3d", "#ffb08a"], ["#a78bff", "#cbb9ff"], ["#e8f06a", "#f6fab0"]];
const TOP = 0.42, PLINTH = 1.02; // (the dais' top; the plinth on it)
// a die: which way each number faces when it lies as made (opposite sides make seven)
const FACE = { 1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1], 3: [1, 0, 0], 4: [-1, 0, 0] };
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const lathe = (pts, n = 64) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
/** A column: its profile turned, the long part of it cut with flutes, its stone the size of real stone. */
function fluted(pts, m) {
  const g = lathe(pts, 96), P = g.attributes.position, uv = g.attributes.uv, H = pts.at(-1)[1];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, x), k = y > 0.6 && y < 9.15 ? 1 - (0.045 * Math.sqrt(Math.abs(Math.sin(a * 8)))) / r : 1;
    P.setXYZ(i, x * k, y, z * k);
    uv.setXY(i, (uv.getX(i) * 2.6) / m, (uv.getY(i) * H) / m);
  }
  g.computeVertexNormals();
  return g;
}
/** A disc's or a ring's uv in meters, so its stone is the size of real stone. */
function inMeters(g, m) {
  const P = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / m, P.getZ(i) / m);
  return g;
}

export function createStage(host, { reduced = false } = {}) {
  const E = createEngine(host), { scene, camera } = E, C = createCinema(E, { mood: "arena", reach: 9 }), root = new THREE.Group();
  scene.add(root);
  (camera.near = 0.1), (camera.far = 260);
  scene.fog.near = 18;
  scene.fog.far = 62;
  E.canvas.setAttribute("aria-hidden", "true");
  const add = (g, m, { x = 0, y = 0, z = 0, cast = true, get = true, to = root } = {}) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    (o.castShadow = cast), (o.receiveShadow = get);
    to.add(o);
    return o;
  };

  // --- the hall: a polished floor, a dais of two steps with its edge lit, lamps and Send's strips far back --------------------
  const M = meters("marble"), marble = surface("marble", { tint: "#f3efe4" }), dark = new THREE.MeshStandardMaterial({ color: "#1b211c", roughness: 0.3, metalness: 0.25, name: "HallFloor" });
  const gold = new THREE.MeshStandardMaterial({ color: "#ffd874", roughness: 0.24, metalness: 0.86, emissive: "#d99420", emissiveIntensity: 0.5, envMapIntensity: 2.6, name: "Cup" }), dull = new THREE.MeshStandardMaterial({ color: "#e0a63c", roughness: 0.42, metalness: 1, emissive: "#6b3a00", emissiveIntensity: 0.25, envMapIntensity: 1.8, name: "CupBand" });
  const glow = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: true });
  const strip = glow(LIME, 3.4), lamp = glow("#fff1d8", 7);
  add(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), dark, { cast: false });
  for (const [r, y] of [[5.4, TOP / 2], [4.7, TOP]]) {
    add(inMeters(new THREE.CircleGeometry(r, 96).rotateX(-Math.PI / 2), M), marble, { y, cast: false });
    add(new THREE.CylinderGeometry(r, r + 0.02, TOP / 2, 96, 1, true), marble, { y: y - TOP / 4 });
    add(new THREE.TorusGeometry(r + 0.012, 0.014, 8, 128).rotateX(Math.PI / 2), strip, { y: y - 0.05, cast: false, get: false });
  }
  // Send's ring inlaid round the plinth
  add(new THREE.RingGeometry(1.42, 1.5, 96).rotateX(-Math.PI / 2), dull, { y: TOP + 0.004, cast: false });
  // the hall's columns, lit from their feet, and the lamps over them
  const MS = meters("stone"), stone = surface("stone", { tint: "#e6dfcd" }), pale = surface("marble", { tint: "#f1e6cf" }); // (the wall; the columns)
  const N = 14, shaft = new THREE.InstancedMesh(fluted([[0.64, 0], [0.64, 0.22], [0.56, 0.26], [0.58, 0.36], [0.47, 0.46], [0.42, 0.62], [0.41, 3], [0.39, 6], [0.36, 9.1], [0.4, 9.2], [0.38, 9.28], [0.52, 9.5], [0.64, 9.56], [0.64, 9.8]], M), pale, N), lights = new THREE.InstancedMesh(new THREE.TorusGeometry(0.66, 0.02, 6, 48).rotateX(Math.PI / 2), strip, N), lampsAt = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.34, 0.42, 0.12, 24), lamp, N);
  const at = new THREE.Object3D();
  for (let i = 0; i < N; i++) {
    const a = Math.PI * (0.12 + (0.76 * i) / (N - 1)) + Math.PI, R = 15 + 1.6 * Math.abs(i - (N - 1) / 2) * 0.12;
    at.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
    at.updateMatrix();
    shaft.setMatrixAt(i, at.matrix);
    at.position.y = 0.05;
    at.updateMatrix();
    lights.setMatrixAt(i, at.matrix);
    at.position.set(Math.cos(a) * 9, 10.5, Math.sin(a) * 9);
    at.updateMatrix();
    lampsAt.setMatrixAt(i, at.matrix);
  }
  root.add(shaft, lights, lampsAt);
  backdrop();
  // light through the dust, down onto the cup
  const beam = add(new THREE.ConeGeometry(2.3, 11, 48, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0.16 } }, vertexShader: "varying vec2 vU; varying float vF; void main() { vU = uv; vec3 n = normalize(normalMatrix * normal), v = normalize(-(modelViewMatrix * vec4(position, 1.0)).xyz); vF = pow(abs(dot(n, v)), 1.6); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec2 vU; varying float vF; uniform float uK; void main() { gl_FragColor = vec4(vec3(1.0, 0.93, 0.76) * uK * vF * smoothstep(0.0, 0.4, vU.y) * smoothstep(1.0, 0.75, vU.y), 1.0); }" }), { y: TOP + 5.4, cast: false, get: false });

  /** Behind the columns: a wall of arches with the hall's lamps glowing through them, Send's banners in every other one. */
  function backdrop() {
    const W = 3.5, H = 11.5, bay = new THREE.Shape([[-W / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H]].map((p) => new THREE.Vector2(...p))), arch = new THREE.Path();
    arch.moveTo(-0.95, 0.5), arch.lineTo(0.95, 0.5), arch.lineTo(0.95, 6.2), arch.absarc(0, 6.2, 0.95, 0, Math.PI, false), arch.lineTo(-0.95, 0.5);
    bay.holes.push(arch);
    const g = new THREE.ExtrudeGeometry(bay, { depth: 0.7, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 20 }), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / MS, uv.getY(i) / MS);
    const wall = new THREE.InstancedMesh(g, stone, N - 1), rim = new THREE.InstancedMesh(new THREE.TorusGeometry(1.06, 0.045, 8, 32, Math.PI).translate(0, 6.2, 0.78), dull, N - 1), sill = new THREE.InstancedMesh(new THREE.BoxGeometry(W, 0.16, 0.2).translate(0, 9.1, 0.8), dull, N - 1);
    const cloth = new THREE.PlaneGeometry(1.2, 3.68, 8, 12), P = cloth.attributes.position;
    for (let i = 0; i < P.count; i++) P.setZ(i, Math.sin(P.getX(i) * 5.2 + P.getY(i) * 0.5) * 0.055 + 0.05);
    cloth.computeVertexNormals();
    const flag = bannerCloth(), at2 = new THREE.Object3D();
    for (let i = 0; i < N - 1; i++) {
      const a = Math.PI * (0.12 + (0.76 * (i + 0.5)) / (N - 1)) + Math.PI, R = 17.3;
      at2.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
      at2.rotation.set(0, Math.atan2(-Math.cos(a), -Math.sin(a)), 0);
      at2.updateMatrix();
      for (const m of [wall, rim, sill]) m.setMatrixAt(i, at2.matrix);
      if (i % 2 === 0) {
        const b = add(cloth, flag, { cast: false });
        b.position.set(Math.cos(a) * 15.9, 4.5, Math.sin(a) * 15.9);
        b.rotation.copy(at2.rotation);
      }
    }
    wall.receiveShadow = true;
    root.add(wall, rim, sill);
    // (what's behind the arches: warm at the floor, gone by the vault)
    add(new THREE.CylinderGeometry(18.6, 18.6, 9, 48, 1, true, Math.PI / 2, Math.PI), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: "varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec2 vU; void main() { float a = abs(fract(vU.x * 14.0) - 0.5), k = exp(-vU.y * 3.6) * (0.55 + 0.45 * smoothstep(0.5, 0.0, a)); gl_FragColor = vec4(mix(vec3(0.03, 0.045, 0.02), vec3(1.5, 0.78, 0.26), k), 1.0); }" }), { y: 4.5, cast: false, get: false });
    for (const s of [-1, 1]) {
      const l = new THREE.PointLight("#ffcf94", 90, 22, 1.7);
      l.position.set(s * 7, 4.4, -8.5);
      root.add(l);
    }
  }
  /** Send's banner: a rocket on green, a white border, its tail cut to a point. */
  function bannerCloth() {
    const c = document.createElement("canvas"), g = c.getContext("2d"), tex = new THREE.CanvasTexture(c);
    (c.width = 256), (c.height = 784), (tex.colorSpace = THREE.SRGBColorSpace), (tex.anisotropy = 8);
    const shape = (m) => (g.beginPath(), g.moveTo(m, 0), g.lineTo(256 - m, 0), g.lineTo(256 - m, 690 - m * 0.4), g.lineTo(128, 784 - m * 1.5), g.lineTo(m, 690 - m * 0.4), g.closePath());
    const paint = (img) => {
      g.clearRect(0, 0, 256, 784);
      (g.fillStyle = "#f4f6f0"), shape(0), g.fill();
      const f = g.createLinearGradient(0, 0, 0, 784);
      f.addColorStop(0, "#9fd400"), f.addColorStop(1, "#3f6400");
      (g.fillStyle = f), shape(14), g.fill();
      (g.strokeStyle = "rgba(255,255,255,.55)"), (g.lineWidth = 3), shape(26), g.stroke();
      if (img) g.drawImage(img, 48, 210, 160, 160);
      (g.fillStyle = "#0b0f07"), (g.font = '62px "Luckiest Guy", system-ui, sans-serif'), (g.textAlign = "center"), g.fillText("SEND", 128, 450), g.fillText("IT", 128, 515);
      tex.needsUpdate = true;
    };
    paint(null);
    const img = new Image();
    img.onload = () => paint(img);
    img.src = "/img/sendy.png";
    document.fonts?.load('62px "Luckiest Guy"').then(() => paint(img.complete && img.naturalWidth ? img : null)).catch(() => {});
    return new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.22, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, name: "Banner" });
  }

  // --- the plinth and the cup --------------------------------------------------------------------------------------------------
  const plinth = new THREE.Group();
  plinth.position.y = TOP;
  root.add(plinth);
  add(lathe([[0.0, PLINTH], [0.52, PLINTH], [0.56, PLINTH - 0.03], [0.56, PLINTH - 0.1], [0.47, PLINTH - 0.17], [0.45, 0.2], [0.55, 0.12], [0.6, 0.1], [0.6, 0], [0, 0]], 72), marble, { to: plinth });
  add(new THREE.TorusGeometry(0.565, 0.016, 8, 72).rotateX(Math.PI / 2), gold, { y: PLINTH - 0.065, to: plinth });
  const cup = new THREE.Group();
  root.add(cup);
  add(lathe([[0, 0], [0.21, 0], [0.22, 0.03], [0.21, 0.07], [0.12, 0.1], [0.055, 0.16], [0.045, 0.24], [0.075, 0.27], [0.045, 0.3], [0.05, 0.34], [0.13, 0.39], [0.22, 0.49], [0.262, 0.62], [0.268, 0.76], [0.28, 0.79], [0.262, 0.795], [0.25, 0.77], [0.24, 0.62], [0.2, 0.5], [0.1, 0.42], [0, 0.41]], 72), gold, { to: cup });
  add(new THREE.CylinderGeometry(0.2705, 0.258, 0.09, 72, 1, true), dull, { y: 0.655, to: cup });
  for (const s of [-1, 1]) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.255, 0.73], [0.36, 0.77], [0.43, 0.68], [0.39, 0.55], [0.28, 0.48], [0.2, 0.475]].map(([x, y]) => new THREE.Vector3(s * x, y, 0))), 40, 0.021, 12), gold, { to: cup });
  const gem = new THREE.MeshStandardMaterial({ color: "#7fd80a", emissive: "#4f9a00", emissiveIntensity: 0.9, roughness: 0.08, metalness: 0.1, name: "CupGem" });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; add(new THREE.OctahedronGeometry(0.026, 1), gem, { x: Math.cos(a) * 0.268, y: 0.655, z: Math.sin(a) * 0.268, to: cup, cast: false }); }
  cup.scale.setScalar(1.15);

  // --- the party -----------------------------------------------------------------------------------------------------------------
  const people = new Map(); // seat id → { av, ring, look, home, x, z, y, face }
  let order = [], spot = null, champs = [];
  const placeOf = (k) => {
    // round the back of the plinth, a gap in the middle for the cup: from the middle outward, a side each in turn
    const side = k % 2 ? 1 : -1, i = k >> 1, a = 0.42 + i * 0.36, R = 2.75 + i * 0.16;
    return { x: side * Math.sin(a) * R, z: -Math.cos(a) * R * 0.72 + 0.9 };
  };
  function party(seats, you = null) {
    const list = seats.filter((s) => !s.gone);
    order = list.map((s) => s.id);
    for (const [id, p] of people) if (!order.includes(id)) root.remove(p.av.root), people.delete(id);
    list.forEach((s, k) => {
      let p = people.get(s.id);
      const h = placeOf(k);
      if (!p) {
        const av = createAvatar({ height: 1.25, shadows: true });
        av.setBlob?.(false);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.45, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0, depthWrite: false }));
        ring.position.y = 0.008;
        av.root.add(ring);
        root.add(av.root);
        p = { av, ring, look: null, token: {}, x: h.x * 1.5, z: h.z + 0.4, y: TOP, k: Math.random() * 6 };
        people.set(s.id, p);
        av.ready.then(() => av.play?.("Wave")).catch(() => {});
      }
      p.home = h;
      p.dim = !s.here && !s.npc;
      p.you = s.id === you;
      const [primary, secondary] = OWN[k % OWN.length], colors = s.look ? null : (s.colors ?? { primary, secondary, accent: "#f4f6f0" }), look = JSON.stringify(s.look ?? colors);
      if (p.look !== look) {
        p.look = look;
        p.av.ready.then(() => dressAvatar(p.av, { sendling: s.look ?? null, colors }, p.token)).then(() => cinematic(p.av.root)).catch(() => {});
      }
    });
  }

  // --- the coin ------------------------------------------------------------------------------------------------------------------
  const throws = []; // what's in the air: { t, at(dt) → done? }
  let coin = null;
  function face(word, draw) {
    const c = document.createElement("canvas"), g = c.getContext("2d"), tex = new THREE.CanvasTexture(c);
    c.width = c.height = 512;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const paint = (img) => {
      const r = g.createRadialGradient(200, 170, 20, 256, 256, 270);
      r.addColorStop(0, "#ffe08a"), r.addColorStop(1, "#e8a52a");
      (g.fillStyle = r), g.fillRect(0, 0, 512, 512);
      for (const [R, w, col] of [[238, 10, "#a86c10"], [230, 5, "#fff0b8"], [168, 4, "#a86c10"]]) g.beginPath(), g.arc(256, 256, R, 0, 7), (g.lineWidth = w), (g.strokeStyle = col), g.stroke();
      (g.font = '48px "Luckiest Guy", system-ui, sans-serif'), (g.textAlign = "center"), (g.textBaseline = "middle");
      // the word round the rim, twice
      for (const base of [-Math.PI / 2, Math.PI / 2]) [...word].forEach((ch, i) => {
        const a = base + (i - (word.length - 1) / 2) * 0.21;
        g.save(), g.translate(256 + Math.cos(a) * 200, 256 + Math.sin(a) * 200), g.rotate(a + Math.PI / 2);
        (g.fillStyle = "#fff3c4"), g.fillText(ch, 1.5, 4), (g.fillStyle = "#7a4a06"), g.fillText(ch, 0, 2), g.restore();
      });
      draw(g, img);
      tex.needsUpdate = true;
    };
    paint(null);
    return { tex, paint };
  }
  function makeCoin() {
    if (coin) return coin;
    const heads = face("HEADS", (g, img) => img && g.drawImage(img, 146, 146, 220, 220));
    const tails = face("TAILS", (g) => ((g.font = "190px system-ui, sans-serif"), (g.fillStyle = "#7a4a06"), g.fillText("🚀", 256, 268)));
    const img = new Image();
    img.onload = () => heads.paint(img);
    img.src = "/img/sendy.png";
    document.fonts?.load('48px "Luckiest Guy"').then(() => (heads.paint(img.complete && img.naturalWidth ? img : null), tails.paint())).catch(() => {});
    const g = new THREE.Group(), m = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0.62, name: "CoinFace" });
    add(new THREE.CylinderGeometry(0.62, 0.62, 0.07, 96, 1, true).rotateX(Math.PI / 2), gold, { to: g });
    for (const e of [-1, 1]) add(new THREE.TorusGeometry(0.605, 0.032, 12, 96), gold, { z: e * 0.03, to: g });
    add(new THREE.CircleGeometry(0.6, 96), m(heads.tex), { z: 0.036, to: g });
    add(new THREE.CircleGeometry(0.6, 96).rotateY(Math.PI), m(tails.tex), { z: -0.036, to: g });
    g.visible = false;
    root.add(g);
    return (coin = g);
  }
  /** The coin, thrown: it comes down with `side` to you. */
  function toss(side) {
    const g = makeCoin(), T = reduced ? 0.01 : 2.1, turns = 7, end = side === "tails" ? Math.PI : 0;
    g.visible = true;
    wide = 0.55;
    return new Promise((done) => {
      let t = 0, said = false;
      throws.push((dt) => {
        t += dt;
        const u = Math.min(1, t / T), up = 4 * u * (1 - u);
        g.position.set(0, TOP + 1.7 + up * 2.6, 1.7);
        // (it turns about its own width in the air, and rocks a little, face on, once it's down)
        g.rotation.set(0, 0, 0);
        g.rotateX(u < 1 ? (1 - ease(u)) * -turns * Math.PI * 2 : Math.sin(t * 1.6) * 0.07);
        g.rotateY(end + (u < 1 ? 0 : Math.sin(t * 1.1) * 0.16));
        if (u >= 1 && !said) (said = true), done();
        return !g.visible;
      });
    });
  }
  function dropCoin() {
    if (coin) coin.visible = false;
  }

  // --- the dice --------------------------------------------------------------------------------------------------------------------
  const dice = new Map(); // seat id → the die
  let dieGeo = null, pipGeo = null, white = null, black = null;
  function makeDie() {
    dieGeo ??= softBox(0.34, 0.34, 0.34, 0.055, 3);
    pipGeo ??= new THREE.SphereGeometry(0.034, 16, 8).scale(1, 1, 0.22);
    white ??= new THREE.MeshPhysicalMaterial({ color: "#f7faf0", roughness: 0.2, clearcoat: 0.7, clearcoatRoughness: 0.12, name: "Die" });
    black ??= new THREE.MeshStandardMaterial({ color: "#0b0f07", roughness: 0.35, name: "Pip" });
    const g = new THREE.Group(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
    add(dieGeo, white, { to: g });
    for (const [n, dir] of Object.entries(FACE)) {
      const side = new THREE.Group();
      side.quaternion.copy(q.setFromUnitVectors(Z, new THREE.Vector3(...dir)));
      for (const [x, y] of PIPS[n]) { const p = add(pipGeo, black, { x: x * 0.085, y: y * 0.085, z: 0.17, cast: false, to: side }); if (n === "1") p.scale.setScalar(1.5); }
      g.add(side);
    }
    root.add(g);
    return g;
  }
  /** Everyone's die at once; those level on it throw again, till the order is whole. */
  function dices(rolls) {
    dropCoin();
    wide = 1;
    const T = reduced ? 0.01 : 1.35, gap = reduced ? 0.01 : 0.55, most = Math.max(...rolls.map((r) => r.rolls.length)), pace = Math.min(1, 5.4 / (most * (T + gap)));
    return new Promise((done) => {
      let left = rolls.length;
      for (const { id, rolls: list } of rolls) {
        const p = people.get(id), g = dice.get(id) ?? makeDie();
        dice.set(id, g);
        if (!p) { left--; continue; }
        const x = p.home.x * 0.78, z = p.home.z + 1.15, up = new THREE.Vector3(0, 1, 0), Q = list.map((v) => new THREE.Quaternion().setFromAxisAngle(up, (id * 1.7 + v) % 0.9 - 0.45).multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...FACE[v]), up))), spin = new THREE.Vector3(Math.sin(id * 3.1), 0.4, Math.cos(id * 2.3)).normalize(), turn = new THREE.Quaternion();
        let n = 0, t = -(id % 5) * 0.05, ended = false;
        throws.push((dt) => {
          t += dt / pace;
          const u = Math.max(0, Math.min(1, t / T)), y = u < 0.55 ? 1.6 * (1 - (u / 0.55) ** 2) : 0.42 * Math.sin(((u - 0.55) / 0.45) * Math.PI) * (1 - u) * 2; // (down, then a bounce and a rest)
          g.position.set(x + (1 - ease(u)) * (p.home.x > 0 ? 0.8 : -0.8), TOP + 0.17 + Math.max(0, y), z - (1 - ease(u)) * 0.7);
          g.quaternion.copy(Q[n]).premultiply(turn.setFromAxisAngle(spin, (1 - ease(u)) ** 1.4 * 15));
          if (t >= T + gap && n < list.length - 1) n++, (t = 0);
          else if (t >= T && n === list.length - 1 && !ended) (ended = true), --left || done();
          return !dice.has(id);
        });
      }
      if (!left) done();
    });
  }
  function clear() {
    dropCoin();
    for (const g of dice.values()) root.remove(g);
    dice.clear();
    wide = 0;
  }

  // --- who picks, who won ------------------------------------------------------------------------------------------------------------
  /** A ring of light under whoever the hall is waiting for. */
  const pick = (id) => {
    if (id !== spot && id != null) people.get(id)?.av.play?.("Wave");
    spot = id;
  };
  let confetti = null;
  function champion(ids) {
    if (champs.join() === ids.join()) return;
    champs = [...ids];
    spot = null;
    if (!ids.length || reduced) return;
    // paper in the hall's colors, falling through the light
    const n = 420, geo = new THREE.PlaneGeometry(0.07, 0.045), mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, name: "Paper" }), I = new THREE.InstancedMesh(geo, mat, n), col = new THREE.Color(), bits = [];
    for (let i = 0; i < n; i++) I.setColorAt(i, col.set([LIME, "#ffffff", GOLD, "#8fd400"][i % 4])), bits.push({ x: (Math.random() - 0.5) * 9, y: 5 + Math.random() * 9, z: (Math.random() - 0.5) * 6, v: 0.8 + Math.random() * 0.9, a: Math.random() * 6, w: 2 + Math.random() * 5 });
    I.frustumCulled = false;
    root.add(I);
    confetti = { I, bits };
  }
  function uncrown() {
    champs = [];
    if (confetti) root.remove(confetti.I), confetti.I.dispose(), (confetti = null);
  }

  // --- the picture ----------------------------------------------------------------------------------------------------------------------
  let pad = { right: 0, bottom: 0 }, seen = { right: 0, bottom: 0 }, wide = 0, zoom = 0, last = performance.now(), T0 = 0, dead = false;
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(), focus = new THREE.Vector3(0, TOP, 0), o = new THREE.Object3D();
  function frame(now) {
    if (dead) return;
    requestAnimationFrame(frame);
    if (!E.pace(now)) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    T0 += dt;
    E.resize();
    const W = host.clientWidth || 1, H = host.clientHeight || 1, k = 1 - Math.exp(-dt * 5);
    seen.right += (pad.right - seen.right) * k;
    seen.bottom += (pad.bottom - seen.bottom) * k;
    const freeW = Math.max(120, W - seen.right), freeH = Math.max(120, H - seen.bottom);
    // everyone in the free part of the screen, however narrow it is
    const xs = [...people.values()].map((p) => Math.abs(p.home.x)), span = champs.length ? 2.1 : Math.max(2.3, ...xs) + 0.75, tall = champs.length ? 3.9 : 3.4;
    camera.fov = 32;
    const tan = Math.tan((camera.fov * Math.PI) / 360), px = H / (2 * tan); // (pixels a meter takes, a meter away)
    const dist = Math.max((span * 2 * px) / freeW, (tall * px) / freeH, 6.2) + 0.6;
    zoom = zoom ? zoom + (dist - zoom) * k : dist;
    const sway = reduced ? 0 : Math.sin(T0 * 0.16) * 0.16;
    aim.set(0, TOP + (champs.length ? 1.5 : 1.05), 0);
    eye.set(Math.sin(sway) * zoom, aim.y + zoom * (wide > 0.9 ? 0.4 : 0.17), Math.cos(sway) * zoom);
    camera.position.lerp(eye, zoom === dist ? 1 : 1 - Math.exp(-dt * 3));
    camera.lookAt(aim);
    camera.setViewOffset(W, H, seen.right / 2, seen.bottom / 2, W, H);

    let i = 0;
    for (const [id, p] of people) {
      const c = champs.indexOf(id), h = c >= 0 ? { x: (c - (champs.length - 1) / 2) * 0.95, z: champs.length > 1 ? 1.25 : 0 } : p.home, y = c >= 0 && champs.length === 1 ? TOP + PLINTH : TOP, dx = h.x - p.x, dz = h.z - p.z, far = Math.hypot(dx, dz);
      p.x += dx * Math.min(1, dt * 2.6);
      p.z += dz * Math.min(1, dt * 2.6);
      p.y += (y - p.y) * Math.min(1, dt * (far < 0.6 ? 6 : 0.5));
      const cheer = champs.length ? Math.max(0, Math.sin((T0 + p.k) * (c >= 0 ? 7 : 5))) * (c >= 0 ? 0.13 : 0.05) : 0;
      p.av.root.position.set(p.x, p.y + (reduced ? 0 : cheer), p.z);
      const to = far > 0.25 ? Math.atan2(dx, dz) : c >= 0 ? sway : Math.atan2(-p.x * 0.35, 3);
      p.av.root.rotation.y += Math.atan2(Math.sin(to - p.av.root.rotation.y), Math.cos(to - p.av.root.rotation.y)) * Math.min(1, dt * 7);
      p.av.setMotion?.({ speed: far > 0.25 ? 2 : 0, grounded: cheer < 0.03 });
      p.av.update(dt, T0 + i++ * 0.7);
      const lit = id === spot ? 0.95 : p.you ? 0.4 : 0;
      p.ring.material.opacity += (lit * (id === spot && !reduced ? 0.75 + 0.25 * Math.sin(T0 * 5) : 1) - p.ring.material.opacity) * Math.min(1, dt * 8);
      p.ring.scale.setScalar(id === spot ? 1.25 : 1);
    }
    // the cup: on its plinth, or over its champion's head
    const won = champs.length > 0;
    cup.position.y += ((won ? TOP + (champs.length === 1 ? PLINTH : 0.2) + 1.62 : TOP + PLINTH) - cup.position.y) * Math.min(1, dt * 3);
    cup.position.z += ((won && champs.length > 1 ? 1.25 : 0) - cup.position.z) * Math.min(1, dt * 3);
    cup.rotation.y += dt * (won ? 1.1 : 0.3);
    beam.material.uniforms.uK.value += ((won ? 0.3 : 0.16) - beam.material.uniforms.uK.value) * k;
    for (let n = throws.length - 1; n >= 0; n--) if (throws[n](dt)) throws.splice(n, 1);
    if (confetti) {
      confetti.bits.forEach((b, n) => {
        b.y -= b.v * dt;
        if (b.y < TOP) (b.y = 9 + Math.random() * 3), (b.x = (Math.random() - 0.5) * 9);
        o.position.set(b.x + Math.sin(T0 * 1.3 + b.a) * 0.25, b.y, b.z);
        o.rotation.set(T0 * b.w, b.a, T0 * b.w * 0.6);
        o.updateMatrix();
        confetti.I.setMatrixAt(n, o.matrix);
      });
      confetti.I.instanceMatrix.needsUpdate = true;
    }
    C.update(dt, focus);
    E.render(dt);
  }
  cup.position.y = TOP + PLINTH;
  requestAnimationFrame(frame);

  return {
    party, coin: toss, dice: dices, pick, champion, uncrown, clear, engine: E, people,
    view: (p) => (pad = { right: p.right ?? 0, bottom: p.bottom ?? 0 }),
    dispose() {
      dead = true;
      E.dispose();
    },
  };
}
