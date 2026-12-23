// The two ends of a Send Skiing course (scene.js): the start (a log hut under its snow, the wand and its clocks, an
// inflated arch) and the finish (an arch over a dyed line, pads round the run-out, a big screen, flags and the crowd).
import * as THREE from "three";
import { canvasTex, instanced, std } from "../racing/build.js";
import { lehmer as rngOf, seedOf } from "../helpers.js";
import { LEVELS, RULES } from "./courses.js";
import { GREEN, LIME, arch, banner, bare, darkSteel, dyeMaterial, merge, paintGeo, snowCap, softBox, steel, surface, tube } from "./dressing.js";

/** → { wand (a group: rotation.x swings its bar up), smoke: [x, y, z] the chimney's top (null: no hut) } */
export function buildStart({ K, TH, tier, root, keep, ground, dress, night }) {
  const R = RULES, def = K.def, { surfaceAt } = ground, wand = new THREE.Group(), wide = (R.slots * R.slotGap) / 2 + 1.7, y0 = K.heightAt(K.chute ? K.chute.w + 1 : 0, 0), shadow = tier >= 2;
  arch(root, keep, { x: 0, z: 0.1, wide: wide * 2, y: [K.heightAt(-wide, 0) - 0.3, K.heightAt(wide, 0) - 0.3], h: y0 + 5.6, r: 0.56, front: banner(K.curl ? "SEND CURLING" : "SEND SKIING", "#0e3b1c", LIME, `${def.name} · ${LEVELS[def.level]?.name ?? ""}`), night, shadow });
  // the wand: a bar across in front of everyone's shins; it swings up at GO (on an ice track: across the trough, in front
  // of the sled); its two posts, each with a clock
  const long = K.chute ? 2 * K.chute.w * Math.sqrt(0.36 / K.chute.wall) : wide * 2 - 1.5, rod = [], n = Math.round(long / 0.5);
  for (let k = 0; k < n; k++) rod.push(paintGeo(bare(new THREE.CylinderGeometry(0.022, 0.022, long / n, 14).rotateZ(Math.PI / 2).translate((k + 0.5) * (long / n) - long / 2, 0, 0)), k % 2 ? "#f6f8f4" : "#ff8a1f"));
  const bar = new THREE.Mesh(keep(merge(rod)), keep(std({ vertexColors: true, roughness: 0.4 })));
  bar.position.set(0, 0.42, 0), (bar.castShadow = shadow);
  wand.position.set(0, K.chute ? K.heightAt(0, 0.9) : y0, K.chute ? 0.9 : -0.55);
  root.add(wand);
  if (K.chute || K.rink || K.curl) return { wand, smoke: null }; // (a sled's start has no wand: a block behind it, and the clock; an ice oval's is its line)
  wand.add(bar);
  const face = keep(canvasTex(128, 96, (g) => { (g.fillStyle = "#06100a"), g.fillRect(0, 0, 128, 96), (g.fillStyle = LIME), (g.font = "900 54px ui-monospace, monospace"), (g.textAlign = "center"), (g.textBaseline = "middle"), g.fillText("SEND", 64, 50, 112); }, { repeat: false }));
  for (const s of [-1, 1]) {
    const x = s * (wide - 0.72), y = K.heightAt(x, -0.55), p = new THREE.Mesh(keep(merge([bare(new THREE.CylinderGeometry(0.05, 0.06, 1.25, 18).translate(0, 0.55, 0)), bare(softBox(0.34, 0.27, 0.2, 0.05).translate(0, 1.22, 0))])), darkSteel());
    p.position.set(x, y, -0.55), (p.castShadow = shadow);
    const c = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.26, 0.19)), keep(new THREE.MeshBasicMaterial({ map: face })));
    c.position.set(x, y + 1.22, -0.655), (c.rotation.y = Math.PI);
    root.add(p, c);
  }

  // --- the hut: round logs notched at the corners, a plank roof under a winter's snow, icicles, its windows lit ------------
  const hx = -(wide + 7.4), hz = -R.deck + 9, hut = new THREE.Group(), W = 6.8, D = 5.2, H = 2.9, rise = 2.1, lr = 0.155, put = (g, m, cast = true) => { const o = new THREE.Mesh(keep(g), m); (o.castShadow = cast && shadow), (o.receiveShadow = true), hut.add(o); return o; };
  hut.position.set(hx, surfaceAt(hx, hz) - 0.2, hz);
  const logs = [], log = (len, x, y, z, along, r = lr) => { const g = new THREE.CylinderGeometry(r, r * 1.03, len, 16, 3), P = g.attributes.position, U = g.attributes.uv; for (let i = 0; i < P.count; i++) { const v = P.getY(i); P.setX(i, P.getX(i) + 0.02 * Math.sin(v * 1.9 + x * 3 + y * 7)), U.setXY(i, U.getX(i) * 1, v / 1.6 + y); } logs.push((along ? g.rotateZ(Math.PI / 2) : g.rotateX(Math.PI / 2)).translate(x, y, z)); };
  const rows = Math.round(H / (lr * 1.86)), door = [-0.62, 0.62], win = [[-2.05, -1.05], [1.05, 2.05]];
  for (let k = 0; k <= rows; k++) {
    const y = lr + k * lr * 1.86, e = 0.42;
    log(W + e * 2, 0, y, -D / 2, true), log(W + e * 2, 0, y, D / 2, true), log(D + e * 2, -W / 2, y + lr * 0.93, 0, false);
    // (the wall that faces the start: a door and two windows left in it)
    let z = -D / 2 - e;
    const gaps = [...(y > 0.85 && y < 2.1 ? win : []), ...(y < 2.15 ? [door] : [])].sort((a, b) => a[0] - b[0]);
    for (const [a, b] of [...gaps, [D / 2 + e, 0]]) { if (a - z > 0.1) log(a - z, W / 2, y + lr * 0.93, (a + z) / 2, false); z = b; }
  }
  // the gables' logs, shorter to the ridge
  for (let k = 1; k * lr * 1.86 < rise - 0.1; k++) { const y = H + k * lr * 1.86, l = (W + 0.6) * (1 - (k * lr * 1.86) / rise); for (const s of [-1, 1]) log(l, 0, y, (s * D) / 2, true); }
  put(merge(logs), surface("darkwood", { tint: "#ffd9a8" }));
  const ang = Math.atan2(rise, W / 2), sl = Math.hypot(rise, W / 2) + 0.95, wood = surface("darkwood", { tint: "#9a7b5e" }), snowM = keep(std({ color: TH.snow, roughness: 0.9 }));
  for (const s of [-1, 1]) {
    const roof = new THREE.Group();
    roof.position.set(s * (W / 4 + 0.2), H + rise / 2 + 0.12, 0), (roof.rotation.z = -s * ang);
    const a = new THREE.Mesh(keep(softBox(sl, 0.14, D + 1.5, 0.04)), wood), b = new THREE.Mesh(keep(snowCap(sl + 0.14, D + 1.62, 0.46, 30, 34, s + 3)), snowM);
    b.position.y = 0.05, (a.castShadow = b.castShadow = shadow), (a.receiveShadow = b.receiveShadow = true);
    roof.add(a, b), hut.add(roof);
  }
  put(tube([[0, H + rise + 0.38, -D / 2 - 0.78], [0, H + rise + 0.47, 0], [0, H + rise + 0.38, D / 2 + 0.78]], 0.26, 24, 16), snowM);
  // icicles along the eaves
  const r = rngOf(77), ice = [];
  for (const s of [-1, 1]) for (let z = -D / 2 - 0.7; z < D / 2 + 0.7; z += 0.1 + r() * 0.2) ice.push({ x: s * (W / 2 + 0.72), y: H - 0.33, z, sx: 0.5 + r() * 0.8, sy: 0.12 + r() ** 2 * 0.62, sz: 0.5 + r() * 0.8 });
  hut.add(instanced(keep(new THREE.ConeGeometry(0.026, 1, 8, 1).rotateX(Math.PI).translate(0, -0.5, 0)), keep(new THREE.MeshPhysicalMaterial({ color: "#dff2fb", roughness: 0.06, transparent: true, opacity: 0.72, clearcoat: 1, envMapIntensity: 1.7 })), ice));
  // a stone chimney, its cap of snow
  put(softBox(0.8, 2.2, 0.8, 0.06).translate(1.8, H + 1.55, -1), surface("stone", { tint: "#b9b2a6" })), put(snowCap(0.95, 0.95, 0.2, 10, 10).translate(1.8, H + 2.66, -1), snowM);
  // the door and the windows: planks, frames, warm light with the shade of a curtain on it
  const glass = keep(canvasTex(128, 128, (g, w) => { const q = g.createRadialGradient(64, 78, 8, 64, 64, 92); q.addColorStop(0, "#ffe9b4"), q.addColorStop(0.55, "#ffc873"), q.addColorStop(1, "#b8722e"), (g.fillStyle = q), g.fillRect(0, 0, w, w), (g.fillStyle = "rgba(150,60,30,0.6)"); for (const x of [0, 92]) for (let k = 0; k < 6; k++) g.fillRect(x + k * 6, 0, 4, 128 - k * (x ? 5 - k : k) * 3); }, { repeat: false }));
  const lit = keep(new THREE.MeshBasicMaterial({ map: glass }));
  lit.color.setScalar(night > 0.3 ? 2.2 : 1.05);
  const frame = [];
  for (const [a, b] of win) {
    const c = (a + b) / 2, w = b - a, p = put(new THREE.PlaneGeometry(w, 1.18).rotateY(Math.PI / 2).translate(W / 2 + 0.02, 1.5, c), lit, false);
    p.receiveShadow = false;
    for (const z of [a, c, b]) frame.push(softBox(0.11, 1.34, z === c ? 0.05 : 0.11, 0.02).translate(W / 2 + 0.13, 1.5, z));
    for (const y of [0.88, 1.5, 2.12]) frame.push(softBox(0.11, y === 1.5 ? 0.05 : 0.11, w + 0.12, 0.02).translate(W / 2 + 0.13, y, c));
    put(snowCap(0.26, w + 0.2, 0.09, 6, 12).translate(W / 2 + 0.16, 0.95, c), snowM);
  }
  for (let k = 0; k < 6; k++) frame.push(softBox(0.09, 2.06, 0.196, 0.025).translate(W / 2 + 0.05, 1.05, -0.5 + k * 0.2));
  for (const y of [0.45, 1.6]) frame.push(softBox(0.05, 0.13, 1.1, 0.02).translate(W / 2 + 0.11, y, 0));
  put(merge(frame), wood);
  put(tube([[W / 2 + 0.13, 0.95, 0.36], [W / 2 + 0.2, 1.0, 0.36], [W / 2 + 0.2, 1.14, 0.36], [W / 2 + 0.13, 1.2, 0.36]], 0.014, 12, 8), steel());
  // skis stood along the wall, their tips up
  const skis = [];
  ["#c6f000", "#f6f8f4", "#ff8a1f", "#36c4ff", "#137a35"].forEach((c, k) => { for (const d of [0, 0.13]) skis.push(paintGeo(bare(tube([[W / 2 + 0.52, 0, 2.35 + k * 0.07 + d], [W / 2 + 0.36, 1.0, 2.35 + k * 0.07 + d], [W / 2 + 0.23, 1.72, 2.35 + k * 0.07 + d], [W / 2 + 0.33, 1.9, 2.35 + k * 0.07 + d]], 0.045, 16, 10).scale(1, 1, 1)), c)); });
  put(merge(skis), keep(std({ vertexColors: true, roughness: 0.3 })));
  // the drift the wind has laid against it
  put(snowCap(W + 5.4, D + 5.4, 0.8, 34, 32, 9, true).translate(0, -0.16, 0), snowM, false);
  root.add(hut);
  dress.crowd(Array.from({ length: 26 }, (_, k) => ({ x: (k % 2 ? 1 : -1) * (wide + 2.2 + ((k * 0.618) % 1) * 2.6), z: -9 + ((k * 0.37) % 1) * 15, f: k % 2 ? -Math.PI / 2 : Math.PI / 2 })), 0.4);
  dress.sails([-1, 1].flatMap((s) => [{ x: s * (wide + 1.5), z: -4.5 }, { x: s * (wide + 1.5), z: 5 }]));
  return { wand, smoke: [hx + 1.8, hut.position.y + H + 2.9, hz - 1] };
}

export function buildFinish({ K, TH, tier, root, keep, ground, dress, night }) {
  if (K.rink || K.curl) return; // (an ice oval's finish is the line on its home straight; a curling sheet has none)
  const L = K.L, { surfaceAt } = ground, fa = K.finish.a[0], fb = K.finish.b[0], mid = (fa + fb) / 2, wide = fb - fa, shadow = tier >= 2, H = Math.max(K.heightAt(fa, L), K.heightAt(fb, L));
  arch(root, keep, { x: mid, z: L, wide: wide + 2, y: [K.heightAt(fa - 1, L) - 0.3, K.heightAt(fb + 1, L) - 0.3], h: H + 6.6, r: 0.72, front: banner("FINISH", "#0e3b1c", LIME, K.def.name), night, shadow });
  // the line: dye across the snow, and a check of green beyond it
  const strip = (z0, z1, x0, x1) => { const p = [], ix = [], n = Math.max(1, Math.ceil((x1 - x0) / 0.8)); for (let k = 0; k <= n; k++) { const x = x0 + ((x1 - x0) * k) / n; for (const z of [z0, z1]) p.push(x, Math.max(K.heightAt(x, z), surfaceAt(x, z)) + 0.05, z); if (k < n) ix.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 2, k * 2 + 1, k * 2 + 3); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)), g.setIndex(ix), g.computeVertexNormals(); return g; };
  const add = (list, color) => { const m = new THREE.Mesh(keep(merge(list)), keep(dyeMaterial(color, 0.9))); (m.frustumCulled = false), (m.renderOrder = 1), root.add(m); };
  add([strip(L - 0.3, L + 0.3, fa, fb)], "#ff2436");
  const sq = wide / Math.max(4, Math.round(wide / 1.1)), checks = [];
  for (let r = 0; r < 3; r++) for (let x = fa, k = 0; x < fb - 0.01; x += sq, k++) if ((k + r) % 2) checks.push(strip(L + 0.5 + r * sq, L + 0.5 + (r + 1) * sq, x, x + sq));
  add(checks, GREEN);
  // the run-out's pads: down both sides from above the line, and across the end; the crowd three deep behind them
  const path = [], zEnd = L + 128, off = (z) => K.halfAt(z) + 2.5, cx = (z) => K.cx(Math.min(z, K.z1)), r = rngOf(seedOf(K.def.id) + 3), fans = [];
  for (let z = L - 34; z <= zEnd; z += 4) path.push([cx(z) - off(z), z]);
  for (let k = 1; k < 8; k++) path.push([cx(zEnd) - off(zEnd) + (2 * off(zEnd) * k) / 8, zEnd]);
  for (let z = zEnd; z >= L - 34; z -= 4) path.push([cx(z) + off(z), z]);
  dress.pads(path);
  for (let k = 0; k < 560; k++) {
    const z = L - 30 + r() ** 1.35 * 150, s = k % 2 ? 1 : -1, d = off(Math.min(z, zEnd)) + 1.2 + (k % 4) * 0.95 + r() * 0.3;
    if (z < zEnd) fans.push({ x: cx(z) + s * d, z: Math.round(z / 0.62) * 0.62, f: -s * (Math.PI / 2) - s * 0.5 });
  }
  for (let k = 0; k < 120; k++) fans.push({ x: cx(zEnd) + (r() - 0.5) * 2 * off(zEnd), z: zEnd + 1.2 + (k % 3) * 0.95, f: Math.PI });
  dress.crowd(fans, 0.62);
  dress.sails([-24, -8, 14, 34, 58, 84, 112].flatMap((d) => [-1, 1].map((s) => ({ x: cx(L + d) + s * (off(L + d) + 0.9), z: L + d }))));
  // the big screen, on a truss beside the run-out, turned to who comes down
  if (tier >= 2) {
    const z = L + 74, x = cx(z) + off(z) + 9, y = surfaceAt(x, z), T = new THREE.Group(), bars = [], w = 11, h = 6.2, lift = 3.4;
    for (const a of [-w / 2 - 0.35, w / 2 + 0.35]) {
      const c = [[-0.28, -0.28], [0.28, -0.28], [0.28, 0.28], [-0.28, 0.28]];
      for (const [i, j] of c) bars.push(new THREE.CylinderGeometry(0.035, 0.035, lift + h + 1.6, 10).translate(a + i, (lift + h + 1.6) / 2 - 0.8, j));
      for (let v = 0; v < lift + h; v += 0.62) c.forEach(([i, j], k) => { const [i2, j2] = c[(k + 1) % 4], u = k % 2; bars.push(tube([[a + (u ? i : i2), v, u ? j : j2], [a + (u ? i2 : i), v + 0.62, u ? j2 : j]], 0.018, 1, 6)); });
    }
    const st = new THREE.Mesh(keep(merge(bars.map(bare))), steel()), box = new THREE.Mesh(keep(softBox(w, h, 0.42, 0.06).translate(0, lift + h / 2, 0)), darkSteel());
    const pic = keep(canvasTex(1024, 576, (g, W, Hh) => {
      const q = g.createLinearGradient(0, 0, W, Hh);
      q.addColorStop(0, "#07210f"), q.addColorStop(1, "#0f5a2a"), (g.fillStyle = q), g.fillRect(0, 0, W, Hh), (g.fillStyle = "rgba(198,240,0,0.14)");
      for (let k = -4; k < 12; k++) g.beginPath(), g.moveTo(k * 130, Hh), g.lineTo(k * 130 + 60, Hh), g.lineTo(k * 130 + 360, 0), g.lineTo(k * 130 + 300, 0), g.fill();
      (g.textAlign = "center"), (g.textBaseline = "middle"), (g.fillStyle = LIME), (g.font = "italic 900 190px system-ui, sans-serif"), g.fillText("SEND IT!", W / 2, 230, W * 0.86), (g.fillStyle = "#ffffff"), (g.font = "800 70px system-ui, sans-serif"), g.fillText(K.def.name, W / 2, 400, W * 0.86);
      g.fillStyle = "rgba(0,0,0,0.26)";
      for (let k = 0; k < Hh; k += 6) g.fillRect(0, k, W, 2);
      for (let k = 0; k < W; k += 6) g.fillRect(k, 0, 2, Hh);
    }, { repeat: false }));
    const scr = new THREE.Mesh(keep(new THREE.PlaneGeometry(w - 0.3, h - 0.3).translate(0, lift + h / 2, 0.216)), keep(new THREE.MeshBasicMaterial({ map: pic })));
    scr.material.color.setScalar(night > 0.3 ? 1.5 : 1.35), (st.castShadow = box.castShadow = true);
    T.add(st, box, scr, new THREE.Mesh(keep(snowCap(w + 0.1, 0.6, 0.22, 24, 6).translate(0, lift + h, 0)), keep(std({ color: TH.snow, roughness: 0.9 }))));
    T.position.set(x, y, z), (T.rotation.y = Math.PI + 0.62), root.add(T);
  }
}
