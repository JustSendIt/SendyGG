// What's been built on Send Surfing's shores (shore.js calls it): the judges' stand and the crowd round it at every spot,
// and each spot's own: thatched huts, parasols, a pier with its big wheel and the town behind it, Neon Harbor's towers and
// signs, the Moon's base, the volcano's rivers of lava and its smoke.
import * as THREE from "three";
import { createBuildings } from "../racing/buildings.js";
import { acc, canvasTex, col, instanced, paintGeo, std } from "../racing/build.js";
import { darkSteel, meters, steel, surface } from "../racing/trackside.js";
import { afloat, barge, join, lathe, launch, strip } from "../engine/coast.js";
import { arch, banner, merge, sails, softBox, tube } from "../skiing/dressing.js";
import { createFans } from "../meta/sports/fans.js";
import { surfboard } from "../meta/surf/scene.js";
import { noiseTexture } from "./sky.js";
import { smooth } from "../helpers.js";

const INK = "#0c1a10", LIME = "#c6f000", GREEN = "#137a35", WHITE = "#f6f8f4", PI = Math.PI;
const post = (r, h, x, y, z, c, n = 12) => paintGeo(new THREE.CylinderGeometry(r, r * 1.08, h, n).translate(x, y + h / 2, z), c);
const block = (w, h, d, x, y, z, c, r = 0.03) => paintGeo(softBox(w, h, d, Math.min(r, w * 0.4, h * 0.4, d * 0.4)).translate(x, y + h / 2, z), c);
const rod = (a, b, r, c, n = 8) => paintGeo(tube([a, b], r, 1, n), c);

/** (a generator: engine/breath.js) */
export function* buildStands({ E, light, kind, night, group, keep, rnd, R, many, T, z0, mid, half, dir, heightAt, animated, ready, add }) {
  const { renderer, tier } = E, vc = (o = {}) => std({ vertexColors: true, roughness: 0.75, ...o }), matte = keep(vc()), sheen = keep(vc({ roughness: 0.35, metalness: 0.1 })), bulb = keep(new THREE.MeshBasicMaterial({ vertexColors: true, color: col("#ffffff").multiplyScalar(night > 0.3 ? 4.5 : 1.25) }));
  const wood = acc(), wm = meters("planks"), solid = [], shiny = [], lit = [], at = (list, x, y, z, ry = 0) => list.map((g) => g.rotateY(ry).translate(x, y, z));
  const shore = (x, d) => z0 + d - T.bend(x), ground = (x, d) => heightAt(x, shore(x, d));
  const warm = "#ffd9a0", fansAt = [];

  yield;
  // --- the judges' stand: a planked deck on braced posts under a stretched sail, its board to the sea ------------------------
  {
    const x = mid + dir * 14, d = Math.min(22, Math.max(12, T.beach * 0.55)), y = ground(x, d), z = shore(x, d), H = 3.4, p = [], deck = "#c9a877", frame = "#6f5138";
    for (const a of [-4.6, 0, 4.6]) for (const b of [-2.6, 2.6]) p.push(post(0.15, H + 3.6, a, -1.2, b, frame));
    for (const b of [-2.6, 2.6]) for (const a of [-4.6, 0]) p.push(rod([a, 0.3, b], [a + 4.6, H - 0.3, b], 0.06, frame), rod([a + 4.6, 0.3, b], [a, H - 0.3, b], 0.06, frame));
    for (const a of [-4.6, 4.6]) p.push(rod([a, 0.3, -2.6], [a, H - 0.3, 2.6], 0.06, frame), rod([a, 0.3, 2.6], [a, H - 0.3, -2.6], 0.06, frame));
    for (let k = 0; k < 26; k++) wood.box(x - 4.9 + (k + 0.5) * 0.377, y + H, z, 0.355, 0.07, 6, 0, ["#d8b98c", "#c9a675", "#dcc096"][k % 3], wm);
    for (const b of [-2.75, 0, 2.75]) p.push(block(9.8, 0.22, 0.14, 0, H - 0.22, b, frame));
    // its rail, all round but where the stair comes up
    for (const h of [0.55, 1.05]) p.push(rod([-4.8, H + h, -2.9], [4.8, H + h, -2.9], 0.035, WHITE), rod([-4.8, H + h, -2.9], [-4.8, H + h, 2.9], 0.035, WHITE), rod([4.8, H + h, -2.9], [4.8, H + h, 2.9], 0.035, WHITE), rod([-4.8, H + h, 2.9], [2.6, H + h, 2.9], 0.035, WHITE));
    for (let k = 0; k <= 12; k++) p.push(post(0.028, 1.05, -4.8 + k * 0.8, H, -2.9, WHITE, 8));
    for (let k = 0; k <= 7; k++) for (const s of [-4.8, 4.8]) p.push(post(0.028, 1.05, s, H, -2.9 + k * 0.83, WHITE, 8));
    for (let k = 0; k < 11; k++) wood.box(x + 3.7, y + H - 0.32 * (k + 1), z + 3.15 + k * 0.3, 1.7, 0.07, 0.3, 0, "#c9a675", wm);
    for (const a of [2.8, 4.6]) p.push(rod([a, H, 3], [a, H - 3.52, 6.3], 0.05, frame), rod([a, H + 1, 3], [a, H - 2.5, 6.3], 0.035, WHITE));
    // the desk, its screens, the horn that starts a heat
    p.push(block(6.6, 0.07, 0.8, -0.4, H + 0.8, -2.2, "#e9dcc0"), block(6.5, 0.7, 0.05, -0.4, H + 0.1, -2.55, GREEN));
    for (const a of [-2.8, -0.4, 2]) shiny.push(...at([block(0.62, 0.38, 0.04, 0, 0, 0, "#14181c"), block(0.1, 0.12, 0.1, 0, -0.1, 0.04, "#14181c")], x + a, y + H + 0.98, z - 2.12, 0.1));
    for (const a of [-4.3, 4.3]) shiny.push(...at([block(0.5, 0.9, 0.42, 0, 0, 0, "#1a1d20"), paintGeo(new THREE.CylinderGeometry(0.19, 0.12, 0.05, 24).rotateX(PI / 2).translate(0, 0.32, -0.22), "#33383d"), paintGeo(new THREE.CylinderGeometry(0.09, 0.06, 0.05, 20).rotateX(PI / 2).translate(0, 0.68, -0.22), "#33383d")], x + a, y + H + 2.6, z - 2.4, a < 0 ? 0.3 : -0.3));
    solid.push(...at(p, x, y, z));
    // the sail over it, stretched between masts of different heights
    const n = 26, s = new THREE.PlaneGeometry(1, 1, n, n), P = s.attributes.position, tip = [[-5.7, 6.3, -3.9], [5.7, 7.6, -3.9], [5.7, 6.2, 3.9], [-5.7, 7.5, 3.9]];
    for (let i = 0; i < P.count; i++) {
      const u = P.getX(i) + 0.5, v = P.getY(i) + 0.5, m = (k) => (tip[0][k] * (1 - u) + tip[1][k] * u) * (1 - v) + (tip[3][k] * (1 - u) + tip[2][k] * u) * v, e = 1 - 0.13 * (Math.sin(v * PI) * Math.abs(2 * u - 1) ** 3 * Math.sign(u - 0.5) * Math.sign(u - 0.5)), f = 1 - 0.13 * Math.sin(u * PI) * Math.abs(2 * v - 1) ** 3;
      P.setXYZ(i, x + m(0) * e, y + m(1) - 0.35 * Math.sin(u * PI) * Math.sin(v * PI), z + m(2) * f);
    }
    s.computeVertexNormals();
    add(paintGeo(s, (a, b, c) => ((((a - x) * 0.6 + (c - z) + 40) % 3.2) < 1.6 ? WHITE : LIME)), keep(vc({ side: THREE.DoubleSide, roughness: 0.6 })), "sail");
    for (const [a, h, b] of tip) solid.push(...at([rod([a * 1.02, -1, b * 1.02], [a, h + 0.2, b], 0.07, WHITE, 10)], x, y, z));
    const face = keep(banner("SEND SURFING", "#0e3b1c", LIME)), bm = keep(std({ map: face, roughness: 0.6, emissive: "#ffffff", emissiveMap: face, emissiveIntensity: night > 0.3 ? 0.7 : 0.03 }));
    add(new THREE.PlaneGeometry(9.4, 1.55).rotateY(PI).translate(x, y + H - 1.05, z - 2.94), bm, "stand-board");
    fansAt.push(...[-2.8, -0.4, 2].map((a) => [x + a, y + H + 0.07, z - 1.5, PI]));
    // feather flags along the sand, the arch the surfers run out through, the crowd
    if (kind !== "moon") sails(group, keep, Array.from({ length: 10 }, (_, k) => { const q = x + (k - 4.5) * 9.5 + (k > 4 ? 6 : -6); return { x: q, y: ground(q, d - 5) - 0.1, z: shore(q, d - 5), ry: PI / 2 + 0.2 }; }), animated, night);
    const ax = x - dir * 30, ay = [ground(ax - 4, 9), ground(ax + 4, 9)].map((v) => v - 0.35);
    arch(group, keep, { x: ax, z: shore(ax, 9), wide: 8.4, y: ay, h: Math.max(...ay) + 4.7, r: 0.5, yaw: PI, front: keep(banner("SEND IT!", INK, LIME)), night });
    for (let k = 0; k < many(230); k++) { const q = x + (rnd() + rnd() - 1) * 62, e = 5 + rnd() ** 1.4 * Math.min(17, T.beach * 0.45); if (Math.abs(q - x) < 6.4 && Math.abs(e - d) < 7.5) continue; const gy = ground(q, e); if (gy > 0.12) fansAt.push([q, gy - 0.03, shore(q, e), PI + (rnd() - 0.5) * 0.9]); }
  }
  /** The surf shop's rack: boards stood in the sand. */
  const boards = (n, w, d0, d1) => {
    for (const [i, kd] of ["short", "fish", "long"].entries()) {
      const c = [{ deck: WHITE, rail: LIME, bottom: WHITE }, { deck: LIME, rail: GREEN, bottom: WHITE }, { deck: "#f3e6c8", rail: "#c65b2c", bottom: "#f3e6c8" }][i], g = [];
      const B = surfboard(kd, { ...c });
      B.updateMatrixWorld(true), B.traverse((o) => { if (!o.isMesh) return; const q = o.geometry.clone().applyMatrix4(o.matrixWorld); if (!q.attributes.color) paintGeo(q, o.material.color ? `#${o.material.color.getHexString()}` : WHITE); if (!q.attributes.uv) q.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2)); g.push(strip(q)); });
      const list = Array.from({ length: Math.ceil(n / 3) }, () => { const x = mid + R(-w, w), d = R(d0, d1); return { x, y: ground(x, d) + 0.55, z: shore(x, d), rx: -PI / 2 + R(-0.12, 0.12), ry: R(-0.6, 0.6), s: 1 }; });
      const m = instanced(merge(g), keep(vc({ roughness: 0.25, side: THREE.DoubleSide })), list, { shadow: true });
      (m.name = "boards"), group.add(m);
    }
  };
  /** Parasols in green and white over loungers and towels. */
  function parasols(n, w, d0, d1) {
    const top = new THREE.ConeGeometry(1.45, 0.55, 48, 5, true), P = top.attributes.position, tilt = [], under = [];
    for (let i = 0; i < P.count; i++) { const a = Math.atan2(P.getZ(i), P.getX(i)), r = Math.hypot(P.getX(i), P.getZ(i)), rib = Math.abs(Math.cos(a * 4)); P.setXYZ(i, P.getX(i) * (0.96 + 0.05 * rib), 2.15 + 0.42 * (1 - (r / 1.45) ** 1.7) - 0.07 * (1 - rib) * (r / 1.45) - (r > 1.4 ? 0.12 * (1 - rib * 0.5) : 0), P.getZ(i) * (0.96 + 0.05 * rib)); }
    top.computeVertexNormals();
    const stripes = (a, b) => paintGeo(top.clone(), (x, y, z) => (Math.floor(((Math.atan2(z, x) / PI + 1) * 4 + 0.02) % 8) % 2 ? a : b)), stem = [post(0.025, 2.75, 0, 0, 0, "#e8e8e2", 10), paintGeo(new THREE.SphereGeometry(0.05, 12, 8).translate(0, 2.78, 0), LIME), ...Array.from({ length: 8 }, (_, k) => rod([0, 2.3, 0], [Math.cos((k * PI) / 4) * 1.36, 2.12, Math.sin((k * PI) / 4) * 1.36], 0.008, "#d5d5cc", 4))];
    const lounge = (s) => { const q = [block(0.62, 0.05, 1.25, s, 0.3, 0.1, "#f3efe2"), paintGeo(softBox(0.62, 0.05, 0.75, 0.02).rotateX(0.75).translate(s, 0.56, 0.96), "#f3efe2"), paintGeo(softBox(0.5, 0.03, 1.15, 0.012).translate(s, 0.365, 0.08), s < 0 ? LIME : "#1f8f3f")]; for (const a of [-0.27, 0.27]) for (const b of [-0.45, 0.6]) q.push(post(0.02, 0.32, s + a, 0, b, "#9c7a52", 6)); return q; };
    const list = Array.from({ length: n }, () => { const x = mid + R(-w, w), d = R(d0, d1); return { x, y: ground(x, d) - 0.03, z: shore(x, d), ry: R(-0.5, 0.5), rz: R(-0.09, 0.09) }; }).filter((p) => Math.abs(p.x - mid - dir * 14) > 12);
    [[WHITE, "#1f8f3f"], [LIME, WHITE]].forEach(([a, b], i) => { const m = instanced(merge([stripes(a, b), ...stem].map(strip)), keep(vc({ side: THREE.DoubleSide, roughness: 0.8 })), list.filter((_, k) => k % 2 === i), { shadow: true }); (m.name = "parasols"), group.add(m); });
    under.push(...lounge(-0.55), ...lounge(0.55)), tilt.push(...under);
    const m = instanced(merge(under.map(strip)), matte, list.map((p) => ({ ...p, rz: 0 })), { shadow: true });
    (m.name = "loungers"), group.add(m);
  }
  /** A thatched hut: stilts, a planked deck, walls of split cane, a deep shaggy roof. */
  function huts(n, d0, d1) {
    const list = Array.from({ length: n }, (_, k) => { const x = mid + (k - (n - 1) / 2) * ((2 * half + 260) / n) + R(-9, 9), d = R(d0, d1); return { x, y: ground(x, d) - 0.2, z: shore(x, d), ry: R(-0.35, 0.35), s: R(0.95, 1.2) }; }).filter((p) => p.y > 0.6);
    const g = [], cane = ["#c9a468", "#b98f55", "#d6b67c", "#a97f49"], N = 168, M = 16, roof = new THREE.BufferGeometry(), P = [], I = [], C = [], c = new THREE.Color();
    for (let k = 0; k < 74; k++) { const u = k / 74, s = u * 4, e = Math.floor(s), f = (s - e) * 2 - 1, [x, z] = [[f * 2.7, -2.1], [2.7, f * 2.1], [-f * 2.7, 2.1], [-2.7, -f * 2.1]][e]; if (e === 0 && Math.abs(f - 0.1) < 0.3) continue; g.push(post(0.075, e === 0 && f > 0.42 ? 1 : 2.5, x, 1.3, z, cane[k % 4], 7)); }
    for (const [a, b] of [[-3.1, -3], [0, -3], [3.1, -3], [-3.1, 2.4], [0, 2.4], [3.1, 2.4]]) g.push(post(0.12, b < 0 ? 4 : 2.6, a, -1.1, b, "#6a4d34", 9));
    for (let k = 0; k < 18; k++) g.push(block(0.36, 0.07, 5.9, -3.2 + k * 0.376, 1.22, -0.35, ["#b48a5c", "#a57d50", "#bf9868"][k % 3], 0.01));
    g.push(rod([-3.1, 2.1, -3], [-0.7, 2.1, -3], 0.045, "#8c6a45"), rod([0.9, 2.1, -3], [3.1, 2.1, -3], 0.045, "#8c6a45"), block(1.2, 1.95, 0.05, 0.35, 1.3, -2.02, "#2a2019"), block(1.4, 0.9, 0.05, 1.9, 2.4, -2.05, "#33261b"));
    for (let k = 0; k < 6; k++) g.push(block(1.3, 0.06, 0.32, 0.1, 1.0 - k * 0.21, -3.4 - k * 0.3, "#a57d50", 0.01));
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
      const v = j / M, a = (i / N) * 2 * PI, p = 2 + 4 * v, r = 1 / (Math.abs(Math.cos(a)) ** p + Math.abs(Math.sin(a)) ** p) ** (1 / p), str = Math.sin(i * 7.3) * 0.5 + Math.sin(i * 2.9 + 1) * 0.5, w = 0.28 + 4.05 * v ** 0.9, dd = 0.05 + 3.55 * v ** 0.95;
      const lay = 0.05 * Math.sin(v * 25 + str * 0.8), y = 6.75 - 3.05 * v ** 1.12 + lay - (j === M ? 0.42 + 0.16 * str : 0);
      P.push(Math.cos(a) * r * w * (1 + 0.012 * str), y, Math.sin(a) * r * dd * (1 + 0.012 * str) - 0.3), c.set("#a98a55").multiplyScalar(0.62 + 0.34 * (0.5 + 0.5 * str) + 0.22 * Math.max(0, Math.sin(v * 25))), C.push(c.r, c.g, c.b);
      if (j < M && i < N) { const q = j * (N + 1) + i; I.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); }
    }
    roof.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), roof.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)), roof.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2)), roof.setIndex(I), roof.computeVertexNormals();
    const m = instanced(merge([...g, roof].map(strip)), keep(vc({ side: THREE.DoubleSide, roughness: 0.95 })), list, { shadow: true });
    (m.name = "huts"), group.add(m);
    const lamps = instanced(new THREE.SphereGeometry(0.16, 14, 10), keep(new THREE.MeshBasicMaterial({ color: col(warm).multiplyScalar(3) })), list.map((p) => ({ x: p.x + Math.sin(p.ry) * -2.6 + Math.cos(p.ry) * -1.4, y: p.y + 3.2 * p.s, z: p.z - Math.cos(p.ry) * 2.6 + Math.sin(p.ry) * 1.4 })));
    group.add(lamps);
  }

  const sand = ["palms", "peaks", "city", "cliffs", "dunes"].includes(kind);
  yield;
  if (sand) parasols(many(kind === "city" ? 90 : kind === "dunes" ? 18 : 46), half + 90, 12, Math.min(T.beach - 6, 40)), boards(many(24) + 3, half * 0.8, 8, 20);
  yield;
  if (kind === "palms" || kind === "peaks") huts(many(11) + 3, T.beach - 12, T.beach + 2);

  yield;
  // --- the towns ------------------------------------------------------------------------------------------------------------
  const B = createBuildings(night, rnd);
  /** A row of houses along the shore, d m in, their fronts to the sea. */
  const row = (style, tints, d, [w0, w1], [h0, h1], { deep = [14, 20], gap = 1.5, reach = half + 520, tall = 0, y = null, block: far = false } = {}) => {
    for (let x = mid - reach; x < mid + reach; ) {
      const w = R(w0, w1), dd = R(...deep), h = R(h0, h1) + (rnd() < tall ? R(30, 100) : 0), cx = x + w / 2, z = shore(cx, d) + dd / 2, b = { x: cx, z, y: y ?? Math.min(heightAt(cx - w / 2, z), heightAt(cx + w / 2, z)), w, d: dd, h, yaw: PI / 2, sd: 1 }, c = tints[Math.floor(rnd() * tints.length)];
      far ? B.block(b, style, c) : B.house(b, style, c, { near: tier >= 2 });
      x += w + gap + (rnd() < 0.12 ? R(8, 20) : 0);
    }
  };
  if (kind === "city") {
    const T_ = ["#f6efe2", "#f1dfc6", "#e9c9a4", "#f4e9da", "#dfe7e0", "#f0d2b6"];
    row("white", T_, 78, [13, 22], [9, 17]), row("stone", ["#e8d6bd", "#d9c2a4", "#efe3cf"], 112, [18, 30], [16, 32], { deep: [16, 24] });
    yield;
    row("glass", ["#8fa3b4", "#a4b2ba", "#7f93a6"], 156, [22, 36], [26, 58], { deep: [22, 30], gap: 9, tall: 0.3 }), row("glass", ["#8fa3b4", "#a4b2ba"], 225, [26, 40], [40, 90], { deep: [24, 34], gap: 16, tall: 0.35, block: true, reach: half + 760 });
    yield;
    pier(), promenade(62.8, 1.2);
    yield;
  }
  if (kind === "skyline") {
    const D = ["#2a2f3c", "#343a4a", "#20242f"];
    row("glass", D, 30, [18, 30], [18, 46], { deep: [16, 22], gap: 6, y: 3.3 }), row("glass", D, 66, [22, 36], [46, 110], { deep: [22, 30], gap: 8, tall: 0.45, y: 3.3 }), row("glass", D, 118, [26, 42], [70, 170], { deep: [26, 36], gap: 12, tall: 0.5, y: 3.3, block: true, reach: half + 720 }), row("glass", D, 200, [34, 50], [110, 230], { deep: [30, 40], gap: 22, tall: 0.5, y: 3.3, block: true, reach: half + 900 });
    yield;
    promenade(13.5, 0.1), signs(), halo();
    yield;
    const f = afloat(group, merge([launch("#f6f8f8", GREEN)]), Array.from({ length: 10 }, (_, k) => ({ x: mid + dir * (half + 90 + k * 26), y: 0, z: z0 - R(12, 120), ry: R(-0.6, 0.6), s: R(1.2, 1.9) }))), b = afloat(group, barge(), Array.from({ length: 7 }, () => ({ x: mid + R(-900, 900), y: 0, z: -R(180, 620), ry: PI / 2 + R(-0.4, 0.4), s: R(1.6, 2.6) })));
    yield;
    for (const q of [f, b]) (q.mesh.frustumCulled = false), animated.push((t) => q.update(t));
    for (let k = 0; k < 46; k++) { const x = mid + R(-900, 900), z = -R(180, 620); lit.push(paintGeo(new THREE.SphereGeometry(0.22, 8, 6).translate(x, R(1.6, 3), z), [warm, "#9ee81f", "#18dcff"][k % 3])); }
  }
  yield;
  if (["city", "skyline"].includes(kind)) B.finish((g, m, o) => add(g, m, "town", o));
  /** The sea wall's walk: lamps, a rail. */
  function promenade(d, up) {
    const lamp = join(...[lathe([[0.2, 0], [0.2, 0.3], [0.09, 0.45], [0.06, 4.4], [0.1, 4.5], [0.03, 4.6]], 14), tube([[0, 4.4, 0], [0, 4.9, -0.2], [0, 5, -0.9]], 0.04, 10, 8)].map((g) => strip(paintGeo(g, "#1d2422")))), head = new THREE.SphereGeometry(0.24, 18, 12).scale(1, 0.7, 1), list = [], rail = [];
    for (let x = mid - half - 420; x < mid + half + 420; x += 17) list.push({ x, y: ground(x, d + up) - 0.05, z: shore(x, d + up) });
    const a = instanced(lamp, darkSteel(), list, { shadow: true }), b = instanced(head, keep(new THREE.MeshBasicMaterial({ color: col(warm).multiplyScalar(night > 0.3 ? 7 : 1.4) })), list.map((p) => ({ ...p, y: p.y + 4.9, z: p.z - 0.95 })));
    group.add(a, b);
    for (let x = mid - half - 420; x < mid + half + 420; x += 2.1) rail.push({ x, y: ground(x, d + up) - 0.1, z: shore(x, d + up - 0.7), ry: 0 });
    const r = instanced(join(...[post(0.03, 1.1, 0, 0, 0, WHITE, 8), rod([0, 1.08, 0], [2.12, 1.08, 0], 0.035, WHITE), rod([0, 0.6, 0], [2.12, 0.6, 0], 0.02, WHITE, 6), rod([0, 0.3, 0], [2.12, 0.3, 0], 0.02, WHITE, 6)].map(strip)), sheen, rail);
    (r.name = "rail"), group.add(r);
  }

  /** The pier: braced piles, a planked deck, its lamps and booths, and the big wheel turning at its end. */
  function pier() {
    const x = mid + dir * (half + 82), y = 6.6, zs = z0 + 62, ze = z0 - 312, len = zs - ze, W = 9, piles = [], brace = [], lampsAt = [];
    for (let z = zs - 4; z > ze; z -= 9.5) { for (const a of [-7.4, 0, 7.4]) piles.push({ x: x + a, y: -9, z }); brace.push({ x, y: 0, z }); }
    group.add(instanced(paintGeo(new THREE.CylinderGeometry(0.34, 0.4, 15.4, 14).translate(0, 7.7, 0), (a, b) => (b < 9.6 ? "#33392c" : b < 10.6 ? "#4a4335" : "#7a5f47")), matte, piles, { shadow: true }));
    group.add(instanced(join(...[rod([-7.4, 1.2, 0], [0, 5.7, 0], 0.12, "#6a5340"), rod([0, 1.2, 0], [-7.4, 5.7, 0], 0.12, "#6a5340"), rod([7.4, 1.2, 0], [0, 5.7, 0], 0.12, "#6a5340"), rod([0, 1.2, 0], [7.4, 5.7, 0], 0.12, "#6a5340"), block(17.4, 0.5, 0.4, 0, 5.7, 0, "#6a5340")].map(strip)), matte, brace, { shadow: true }));
    for (let z = zs; z > ze; z -= 0.62) wood.box(x, y - 0.12, z, W * 2, 0.12, 0.58, 0, ["#cfae86", "#bf9c72", "#d9bc95", "#c6a57c"][Math.floor(rnd() * 4)], wm);
    for (const s of [-1, 1]) {
      const rx = x + s * (W - 0.2), P = [];
      for (let z = zs; z > ze; z -= 2.4) P.push({ x: rx, y, z });
      group.add(instanced(join(...[post(0.06, 1.15, 0, 0, 0, WHITE, 8), rod([0, 1.12, 0], [0, 1.12, -2.42], 0.05, WHITE), ...[0.3, 0.58, 0.86].map((h) => rod([0, h, 0], [0, h, -2.42], 0.018, "#dfe3dc", 5))].map(strip)), sheen, P, { shadow: true }));
      for (let z = zs - 8; z > ze; z -= 19) lampsAt.push({ x: rx - s * 0.5, y, z, ry: s > 0 ? PI / 2 : -PI / 2 });
    }
    group.add(instanced(join(...[lathe([[0.17, 0], [0.17, 0.25], [0.08, 0.4], [0.055, 3.9], [0.09, 4], [0.03, 4.1]], 12), tube([[0, 3.9, 0], [0, 4.4, -0.15], [0, 4.5, -0.8]], 0.035, 8, 7)].map((g) => strip(paintGeo(g, "#1d2422")))), darkSteel(), lampsAt), instanced(new THREE.SphereGeometry(0.22, 16, 12), keep(new THREE.MeshBasicMaterial({ color: col(warm).multiplyScalar(6) })), lampsAt.map((p) => ({ x: p.x - Math.sin(p.ry) * 0.85, y: p.y + 4.4, z: p.z }))));
    // booths under scalloped awnings
    ["#f7f1e4", "#1f8f3f", "#f0b43c", "#f7f1e4", "#2f8fa0", "#f7f1e4", "#1f8f3f"].forEach((c, k) => {
      const bx = x + (k % 2 ? 3.7 : -3.7), z = z0 - 18 - k * 30, s = k % 2 ? -1 : 1;
      solid.push(...at([block(5.2, 0.9, 8, 0, 0, 0, c), block(5.2, 0.5, 8, 0, 2.7, 0, c), block(0.3, 2, 8, -2.4, 0.9, 0, c), block(5.2, 2, 0.3, 0, 0.9, 3.8, c), block(5.2, 2, 0.3, 0, 0.9, -3.8, c), block(4.6, 1.8, 7.2, -0.3, 0.95, 0, "#2c241d"), block(0.7, 0.08, 8, 2.8, 0.9, 0, "#d9bc95")], bx, y, z, s > 0 ? 0 : PI));
      const aw = new THREE.PlaneGeometry(2, 8.4, 6, 48), P = aw.attributes.position;
      for (let i = 0; i < P.count; i++) { const u = P.getX(i) / 2 + 0.5, v = P.getY(i); P.setXYZ(i, 2.5 + u * 1.8, 3.15 - 0.75 * u * u - (u > 0.9 ? 0.26 + 0.1 * Math.abs(Math.cos(v * 3.74)) : 0) + 0.03 * Math.cos(v * 7.48), v); }
      aw.computeVertexNormals(), solid.push(...at([paintGeo(aw, (a, b, v) => (Math.floor((v + 4.2) / 0.84) % 2 ? WHITE : k % 2 ? "#1f8f3f" : "#7fae1c"))], bx, y, z, s > 0 ? 0 : PI));
      solid.push(...at([paintGeo(new THREE.ConeGeometry(4.4, 1.9, 4, 1).rotateY(PI / 4).scale(0.86, 1, 1.28).translate(0, 4.15, 0), ["#8a3f2c", "#6d7f74"][k % 2])], bx, y, z));
      for (let q = 0; q < 9; q++) lit.push(paintGeo(new THREE.SphereGeometry(0.07, 8, 6).translate(bx + s * 4.25, y + 2.75, z - 4 + q), warm));
    });
    // the wheel
    const wx = x, wz = z0 - 262, R0 = 20, cy = y + R0 + 4.2, wheel = new THREE.Group(), rim = [], cable = [], n = 24;
    for (const s of [-1.5, 1.5]) rim.push(paintGeo(new THREE.TorusGeometry(R0, 0.2, 10, 160).translate(0, 0, s), WHITE), paintGeo(new THREE.TorusGeometry(R0 - 1.5, 0.12, 8, 140).translate(0, 0, s), WHITE), paintGeo(new THREE.TorusGeometry(6, 0.12, 8, 80).translate(0, 0, s), LIME));
    for (let k = 0; k < n * 2; k++) { const a = (k / (n * 2)) * 2 * PI, c = Math.cos(a), s = Math.sin(a), b = a + PI / (n * 2) * 2; for (const q of [-1.5, 1.5]) { rim.push(rod([c * R0, s * R0, q], [Math.cos(b) * (R0 - 1.5), Math.sin(b) * (R0 - 1.5), q], 0.05, WHITE, 5)); if (k % 2 === 0) cable.push(rod([c * 1.1, s * 1.1, q * 1.2], [c * (R0 - 1.5), s * (R0 - 1.5), q], 0.045, "#e4e8e4", 5)); } if (k % 2 === 0) rim.push(rod([c * R0, s * R0, -1.5], [c * R0, s * R0, 1.5], 0.09, WHITE, 6)); }
    rim.push(paintGeo(new THREE.CylinderGeometry(1.2, 1.2, 4.6, 32).rotateX(PI / 2), GREEN));
    const wm_ = new THREE.Mesh(merge([...rim, ...cable].map(strip)), sheen), bulbs = instanced(new THREE.SphereGeometry(0.13, 8, 6), bulb0(6), Array.from({ length: 240 }, (_, k) => { const a = (k / 120) * 2 * PI; return { x: Math.cos(a) * (R0 + 0.22), y: Math.sin(a) * (R0 + 0.22), z: k < 120 ? -1.55 : 1.55, color: k % 3 ? "#ffe2a8" : "#b8ff3a" }; }));
    wheel.add(wm_, bulbs), wheel.position.set(wx, cy, wz), (wm_.castShadow = true);
    const cab = join(...[paintGeo(lathe([[0, -1.9], [0.75, -1.85], [1.15, -1.5], [1.2, -0.95], [1.15, -0.92]], 28), "#ffffff"), paintGeo(lathe([[1.3, 0.35], [1.15, 0.6], [0.55, 0.9], [0.1, 1], [0, 1.05]], 28), "#ffffff"), ...[0, 1, 2, 3, 4, 5].map((k) => post(0.035, 1.35, Math.cos((k * PI) / 3) * 1.12, -0.95, Math.sin((k * PI) / 3) * 1.12, "#e8ece8", 6))].map(strip));
    const cabs = instanced(cab, sheen, Array.from({ length: n }, (_, k) => ({ x: 0, y: 0, z: 0, color: [LIME, WHITE, "#1f8f3f"][k % 3] })), { shadow: true }), g = new THREE.Group(), M = new THREE.Matrix4();
    (cabs.frustumCulled = false), g.add(wheel, cabs), group.add(g);
    // (it stands side-on to the sea: seen whole from the line-up)
    const yaw = PI / 2 - dir * 0.62;
    g.position.set(wx, cy, wz), (g.rotation.y = yaw), wheel.position.set(0, 0, 0);
    animated.push((t) => { const a0 = t * 0.075; wheel.rotation.z = a0; for (let k = 0; k < n; k++) { const a = a0 + (k / n) * 2 * PI; cabs.setMatrixAt(k, M.makeRotationZ(0.05 * Math.sin(t * 0.9 + k)).setPosition(Math.cos(a) * R0, Math.sin(a) * R0 - 0.9, 0)); } cabs.instanceMatrix.needsUpdate = true; });
    const legs = []; for (const s of [-1, 1]) { for (const q of [-1, 1]) legs.push(rod([0, 0, s * 2.5], [q * 9.5, -R0 - 4.2, s * 5.4], 0.32, WHITE, 14)); legs.push(rod([-4.8, -12.2, s * 3.95], [4.8, -12.2, s * 3.95], 0.14, WHITE)); }
    const lm = new THREE.Mesh(merge(legs.map(strip)), sheen); (lm.castShadow = true), g.add(lm);
    solid.push(...at([block(24, 0.5, 14, 0, -0.45, 0, "#8d7a66")], wx, y, wz, yaw));
  }
  function bulb0(k) { return keep(new THREE.MeshBasicMaterial({ color: col("#ffffff").multiplyScalar(k) })); }

  /** Neon Harbor's signs: words of light on its fronts, screens that run, and the glow they lay on the quay. */
  function signs() {
    const W = ["SEND IT!", "SURF ALL NIGHT", "NOODLES", "SENDY", "ARCADE", "TACOS", "SEND SURFING", "KARAOKE"], CC = [LIME, "#18dcff", "#ffb23a", "#38ff9c", "#ffffff", "#ff7a4a", LIME, "#a98bff"];
    W.forEach((w, k) => {
      const tx = keep(canvasTex(1024, 256, (g, a, b) => {
        (g.textAlign = "center"), (g.textBaseline = "middle"), (g.font = "italic 900 150px system-ui, sans-serif"), (g.lineJoin = "round");
        for (const [lw, al, bl] of [[18, 0.22, 44], [9, 0.8, 18], [3.5, 1, 0]]) { (g.globalAlpha = al), (g.lineWidth = lw), (g.strokeStyle = lw < 4 ? "#ffffff" : CC[k]), (g.shadowColor = CC[k]), (g.shadowBlur = bl); g.strokeText(w, a / 2, b / 2 + 6, a - 120); g.beginPath(), g.roundRect(26, 26, a - 52, b - 52, 46), g.stroke(); }
      }, { repeat: false })), m = keep(new THREE.MeshBasicMaterial({ map: tx, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: col("#ffffff").multiplyScalar(2.6) })), w0 = [30, 44, 22, 26, 24, 18, 52, 26][k], x = mid + (k - 3.5) * ((2 * half + 420) / 8) + R(-10, 10), o = new THREE.Mesh(new THREE.PlaneGeometry(w0, w0 / 4), m);
      o.position.set(x, R(20, 42), shore(x, 29)), (o.rotation.y = PI), (o.renderOrder = 2), (o.name = "sign"), group.add(o);
      if (k === 2 || k === 5) animated.push((t) => m.color.setScalar(2.6 * (Math.sin(t * 13 + k) > -0.9 || Math.sin(t * 1.7 + k) > -0.6 ? 1 : 0.35)));
    });
  }
  /** The ring that hangs over the harbor, lit in Send's green, turning. */
  function halo() {
    const g = new THREE.Group(), m = new THREE.Mesh(merge([paintGeo(new THREE.TorusGeometry(74, 2.6, 18, 200), "#1c2130"), ...Array.from({ length: 48 }, (_, k) => paintGeo(softBox(2, 6.2, 6.2, 0.4).translate(74, 0, 0).rotateZ((k * PI) / 24), "#2a3142"))].map(strip)), keep(vc({ metalness: 0.8, roughness: 0.32 }))), a = new THREE.Mesh(new THREE.TorusGeometry(71, 0.5, 10, 200), keep(new THREE.MeshBasicMaterial({ color: col(LIME).multiplyScalar(5) }))), b = new THREE.Mesh(new THREE.TorusGeometry(77, 0.35, 10, 200), keep(new THREE.MeshBasicMaterial({ color: col("#18dcff").multiplyScalar(4) })));
    g.add(m, a, b), g.position.set(mid + dir * 120, 268, z0 + 210), (g.name = "halo"), group.add(g);
    animated.push((t) => g.rotation.set(1.28 + 0.04 * Math.sin(t * 0.2), 0.06 * Math.sin(t * 0.13), t * 0.04));
  }

  yield;
  // --- the Moon's base: domes with their gardens lit inside, tunnels between them, a dish, a rocket on its pad ----------------
  if (kind === "moon") {
    const shell = [], glassy = [], ribs = [], D = Array.from({ length: 7 }, (_, k) => { const x = mid + (k - 3) * 44 + R(-6, 6), d = 64 + 20 * (k % 3); return { x, d, y: ground(x, d) - 0.6, z: shore(x, d), r: R(9, 17) }; });
    D.forEach((p, k) => {
      shell.push(...at([paintGeo(lathe([[p.r * 1.14, 0], [p.r * 1.14, 1], [p.r * 1.06, 1.6], [p.r * 1.03, 2.2], [p.r, 2.25]], 72), WHITE), paintGeo(lathe([[p.r * 1.145, 0.5], [p.r * 1.145, 0.75]], 72), LIME)], p.x, p.y, p.z));
      glassy.push(new THREE.SphereGeometry(p.r, 64, 26, 0, 2 * PI, 0, PI / 2).translate(p.x, p.y + 2.2, p.z));
      for (let j = 0; j < 12; j++) ribs.push(new THREE.TorusGeometry(p.r + 0.05, 0.11, 8, 34, PI / 2).rotateY((j * PI) / 6).translate(p.x, p.y + 2.2, p.z));
      for (const e of [0.3, 0.62]) ribs.push(new THREE.TorusGeometry(p.r * Math.cos(e) + 0.05, 0.09, 8, 72).rotateX(PI / 2).translate(p.x, p.y + 2.2 + p.r * Math.sin(e), p.z));
      for (let j = 0; j < 14; j++) { const a = rnd() * 6.28, q = p.r * 0.72 * Math.sqrt(rnd()), h = R(1, p.r * 0.42); solid.push(paintGeo(new THREE.IcosahedronGeometry(R(0.7, 1.7), 3).scale(1, 1.15, 1).translate(p.x + Math.cos(a) * q, p.y + 2 + h, p.z + Math.sin(a) * q), ["#3f8a35", "#5da53c", "#2f6f2a"][j % 3])); }
      lit.push(...at([paintGeo(new THREE.TorusGeometry(p.r * 0.96, 0.09, 8, 72).rotateX(PI / 2).translate(0, 2.5, 0), warm), paintGeo(new THREE.SphereGeometry(0.5, 16, 12).translate(0, p.r * 0.8 + 2, 0), "#fff1d0")], p.x, p.y, p.z));
      if (k) { const q = D[k - 1], A = [q.x + q.r * 0.95, q.y + 1.8, q.z], Z = [p.x - p.r * 0.95, p.y + 1.8, p.z], c = [A, [(A[0] + Z[0]) / 2, (A[1] + Z[1]) / 2 + 0.2, (A[2] + Z[2]) / 2], Z]; shell.push(paintGeo(tube(c, 1.9, 30, 28), "#dfe4ee")); for (let j = 1; j < 6; j++) { const u = j / 6; shell.push(paintGeo(new THREE.TorusGeometry(1.98, 0.14, 8, 30).rotateY(PI / 2 + Math.atan2(-(Z[2] - A[2]), Z[0] - A[0])).translate(A[0] + (Z[0] - A[0]) * u, A[1] + (Z[1] - A[1]) * u + 0.2 * Math.sin(u * PI), A[2] + (Z[2] - A[2]) * u), GREEN)); } }
    });
    add(merge(shell.map(strip)), keep(vc({ roughness: 0.4 })), "base"), add(merge(ribs), steel(), "ribs");
    yield;
    const gm = keep(new THREE.MeshPhysicalMaterial({ color: "#cfe6f2", roughness: 0.05, transparent: true, opacity: 0.22, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false })), go = add(merge(glassy), gm, "glass", { shadow: false });
    go.renderOrder = 1;
    const px = mid + dir * (half + 70), py = ground(px, 70), pz = shore(px, 70);
    solid.push(...at([paintGeo(lathe([[13, -2], [13, 0.5], [12.4, 0.8], [0, 0.8]], 64), "#6c6f7c"), paintGeo(new THREE.RingGeometry(8.6, 9.3, 64).rotateX(-PI / 2).translate(0, 0.83, 0), LIME)], px, py, pz));
    yield;
    shiny.push(...at([paintGeo(lathe([[0, 0], [1.5, 0.1], [2.1, 2], [2.5, 6], [2.5, 12], [2.1, 17], [1.3, 20.5], [0.5, 22.6], [0, 23.2]], 56), (a, b) => (b > 17.2 ? LIME : b > 11 && b < 12.4 ? GREEN : WHITE)), paintGeo(new THREE.TorusGeometry(0.95, 0.14, 12, 40).translate(0, 14.4, -2.28), "#c9a24a"), paintGeo(new THREE.SphereGeometry(0.9, 28, 18).scale(1, 1, 0.35).translate(0, 14.4, -2.2), "#16324a"), ...[0, 1, 2].map((k) => paintGeo(new THREE.ExtrudeGeometry(new THREE.Shape([[2, 6.5], [4.6, 1.5], [4.7, -2], [3.9, -2], [3.6, 0.2], [2, 2]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.34, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3 }).translate(0, 0, -0.17).rotateY((k * 2 * PI) / 3 + 0.5), GREEN))], px, py + 3, pz));
    yield;
    const mx = mid - dir * (half + 50), my = ground(mx, 90), mz = shore(mx, 90), dish = lathe(Array.from({ length: 16 }, (_, k) => [(k / 15) * 9, ((k / 15) ** 2) * 3.4]), 72).rotateX(-1.05).translate(0, 20, -1.5);
    shiny.push(...at([paintGeo(lathe([[2.6, 0], [2.4, 0.8], [1.1, 1.4], [0.8, 16], [1.6, 17], [1.6, 18.6], [0, 19]], 32), "#d6dbe6"), paintGeo(dish, "#eef1f8"), rod([0, 21, -3], [0, 25.6, -9.4], 0.09, "#c4c9d4"), paintGeo(new THREE.SphereGeometry(0.45, 14, 10).translate(0, 25.6, -9.4), LIME)], mx, my, mz));
    yield;
    lit.push(paintGeo(new THREE.SphereGeometry(0.5, 14, 10).translate(px, py + 27, pz), "#ff5a3c"));
  }

  yield;
  // --- the volcano: rivers of lava down its side to the sea, the fire in its mouth, its smoke, and steam where the two meet ----
  let lava = null;
  if (kind === "volcano") {
    const cx = mid + dir * 260, cz = z0 + 900, P = [], U = [], I = [], ends = [], hz = (x, z) => heightAt(x, z);
    for (let k = 0; k < 6; k++) {
      let a = -PI / 2 + (k - 2.5) * 0.3 + R(-0.08, 0.08), x = cx + Math.cos(a) * 96, z = cz + Math.sin(a) * 96, vx = Math.cos(a), vz = Math.sin(a), n = 0;
      const line = [];
      for (; n < 190; n++) {
        const y = hz(x, z);
        line.push([x, y, z]);
        if (y < 0.4 || (k % 3 === 1 && z < z0 + 330)) break;
        const e = 9, gx = hz(x + e, z) - hz(x - e, z), gz = hz(x, z + e) - hz(x, z - e), l = Math.hypot(gx, gz) || 1;
        (vx = vx * 0.72 - (gx / l) * 0.28 + 0.05 * Math.sin(n * 0.4 + k * 2)), (vz = vz * 0.72 - (gz / l) * 0.28 - 0.06);
        const v = Math.hypot(vx, vz), s = z - z0 < 200 ? 4 : 8;
        (vx /= v), (vz /= v), (x += vx * s), (z += vz * s);
      }
      if (line.at(-1)[1] < 1) ends.push(line.at(-1));
      const base = P.length / 3, S = 8;
      line.forEach(([px, , pz], i) => {
        const q = line[Math.min(i + 1, line.length - 1)], p = line[Math.max(0, i - 1)], dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz) || 1, w = (2.4 + 6.5 * (i / line.length) + 1.6 * Math.sin(i * 0.33 + k)) * (0.7 + 0.25 * (k % 3)) * smooth(0, 5, i + 1);
        for (let j = 0; j <= S; j++) { const u = (j / S) * 2 - 1, X = px - (dz / l) * w * u, Z = pz + (dx / l) * w * u; P.push(X, Math.max(hz(X, Z), hz(px, pz) - 2) + (0.7 + 3 * smooth(z0 + 120, z0 + 420, Z)) * (1 - 0.6 * u * u), Z), U.push(u, i * 0.6 + k * 40); if (i && j < S) { const v = base + i * (S + 1) + j; I.push(v, v + 1, v - S - 1, v + 1, v - S, v - S - 1); } }
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setIndex(I), g.computeVertexNormals();
    lava = keep(new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uN: { value: noiseTexture() } }, name: "Lava",
      vertexShader: "varying vec2 vU; varying vec3 vP; void main() { vU = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform sampler2D uN; uniform float uT; varying vec2 vU; varying vec3 vP;
        void main() { float e = 1.0 - abs(vU.x), v = vU.y * 0.045; vec2 q = vec2(vU.x * 0.16 + v * 0.3, v - uT * 0.0045 * (0.4 + e)); float a = texture2D(uN, q).a * 0.6 + texture2D(uN, q * 2.7 + 0.3).a * 0.4, b = texture2D(uN, q * 0.6 + 0.1).b, crust = smoothstep(0.34, 0.6, a + (b - 0.5) * 0.7 + (0.35 - e) * 0.7);
          vec3 hot = mix(vec3(1.0, 0.13, 0.015), vec3(1.0, 0.5, 0.1), smoothstep(0.5, 0.15, a)) * (2.6 + 3.4 * e * smoothstep(0.5, 0.2, a)); gl_FragColor = vec4(mix(hot, vec3(0.035, 0.026, 0.026) + vec3(0.5, 0.05, 0.005) * (1.0 - crust), crust), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    add(g, lava, "lava", { shadow: false }), animated.push((t) => (lava.uniforms.uT.value = t % 4000));
    yield;
    const my = hz(cx, cz);
    add(new THREE.CircleGeometry(78, 48).rotateX(-PI / 2).translate(cx, my + 60, cz), keep(new THREE.MeshBasicMaterial({ color: col("#ff5a14").multiplyScalar(5) })), "crater", { shadow: false });
    yield;
    plume(cx, my + 96, cz, { n: 60, up: 620, lean: 520 * dir, size: [90, 330], c: "#4d464b", hot: 1 });
    yield;
    for (const [x, , z] of ends) plume(x, 1, z - 3, { n: 26, up: 54, lean: 30 * dir, size: [6, 34], c: "#d9d3d0", hot: 0.35, speed: 0.05 });
  }
  /** Smoke or steam climbing from (x, y, z), leaning on the wind: soft heaps, lit on the sun's side. */
  function plume(x, y, z, { n = 40, up = 400, lean = 200, size = [40, 200], c = "#555", hot = 0, speed = 0.008 } = {}) {
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(), a = new Float32Array(n);
    a.forEach((_, i) => (a[i] = i / n)), g.setIndex(q.index), g.setAttribute("position", q.attributes.position), g.setAttribute("aK", new THREE.InstancedBufferAttribute(a, 1)), (g.instanceCount = n);
    const M = light.mood, sky = new THREE.Color(M.zenith).lerp(new THREE.Color(M.horizon), 0.5), m = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, name: "Plume",
      uniforms: { uT: { value: 0 }, uN: { value: noiseTexture() }, uAt: { value: new THREE.Vector3(x, y, z) }, uGo: { value: new THREE.Vector4(lean, up, size[0], size[1]) }, uC: { value: col(c).multiply(sky.clone().multiplyScalar(0.9)) }, uS: { value: col(c).multiply(light.key.color).multiplyScalar(light.key.intensity / PI) }, uSun: { value: light.dir.clone() }, uFog: { value: new THREE.Color(M.fog) }, uHot: { value: hot }, uV: { value: speed } },
      vertexShader: `attribute float aK; uniform float uT, uV; uniform vec3 uAt, uSun; uniform vec4 uGo; varying vec2 vQ; varying float vK, vS, vF; varying vec3 vL;
        void main() { float k = fract(aK + uT * uV), s = mix(uGo.z, uGo.w, pow(k, 0.7)), r = aK * 91.0 + uT * 0.02 * (fract(aK * 7.0) - 0.5); vK = k; vS = fract(aK * 13.7); vec3 p = uAt + vec3(uGo.x * k * k + sin(aK * 40.0) * s * 0.35, uGo.y * k, sin(aK * 91.0) * s * 0.35); vec4 mv = viewMatrix * vec4(p, 1.0); vec2 q = vec2(position.x * cos(r) - position.y * sin(r), position.x * sin(r) + position.y * cos(r));
          vQ = position.xy * 2.0; mv.xy += q * s; vec3 l = mat3(viewMatrix) * uSun; vL = vec3(l.x * cos(r) + l.y * sin(r), -l.x * sin(r) + l.y * cos(r), l.z); vF = smoothstep(400.0, 3400.0, length(p - cameraPosition)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uN; uniform vec3 uC, uS, uFog; uniform float uHot; varying vec2 vQ; varying float vK, vS, vF; varying vec3 vL;
        void main() { float d = length(vQ), f = texture2D(uN, vQ * 0.11 + vS).b * 0.55 + texture2D(uN, vQ * 0.31 + vS * 2.0).b * 0.3 + texture2D(uN, vQ * 0.8 + vS * 5.0).b * 0.15, a = smoothstep(1.0, 0.25, d + (0.5 - f) * 1.5) * smoothstep(0.0, 0.05, vK) * smoothstep(1.0, 0.45, vK) * 0.72; if (a < 0.004) discard;
          vec3 n = normalize(vec3(vQ + (f - 0.5) * 1.6, 0.75)); float l = clamp(0.4 + 0.6 * dot(n, vL), 0.0, 1.0); vec3 c = uC * (0.55 + 0.7 * f) + uS * l * l * 0.8 + vec3(1.0, 0.24, 0.05) * uHot * 1.6 * smoothstep(0.2, 0.0, vK) * (0.4 + f);
          gl_FragColor = vec4(mix(c, uFog, vF * 0.6), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })), o = new THREE.Mesh(g, m);
    (o.frustumCulled = false), (o.renderOrder = -1), (o.name = "plume"), group.add(o);
    animated.push((t) => (m.uniforms.uT.value = t % 5000));
  }

  yield;
  if (!wood.empty) add(wood.geometry(), keep(surface("planks", { colors: true, side: THREE.DoubleSide })), "planks");
  yield;
  if (solid.length) add(merge(solid.map(strip)), keep(vc({ side: THREE.DoubleSide, roughness: 0.78 })), "built");
  yield;
  if (shiny.length) add(merge(shiny.map(strip)), keep(vc({ roughness: 0.32, metalness: 0.1, side: THREE.DoubleSide })), "fittings");
  if (lit.length) add(merge(lit.map(strip)), bulb, "lamps", { shadow: false });

  yield;
  // --- who's come to watch --------------------------------------------------------------------------------------------------
  let gone = false;
  if (tier > 1 && fansAt.length) {
    const kits = [[LIME, GREEN, "#ffffff"], ["#ffffff", GREEN, LIME], ["#1f8f3f", LIME, "#ffffff"], ["#ffd23f", GREEN, INK], ["#5fd0ff", "#ffffff", LIME], ["#ff8a3d", "#ffffff", GREEN]];
    ready.push(createFans(renderer, fansAt, () => { const k = kits[Math.floor(Math.random() * kits.length)]; return { primary: k[0], secondary: k[1], accent: k[2] }; }, { scale: 0.74 }).then((F) => {
      if (!F || gone) return;
      (F.mesh.frustumCulled = false), group.add(F.mesh), animated.push((t, dt) => F.tick(dt, 0.4));
    }).catch((e) => console.warn("surfing: crowd", e)));
  }

  return { dispose: () => (gone = true) };
}
