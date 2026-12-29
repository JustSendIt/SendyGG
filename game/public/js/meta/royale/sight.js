// Where you'll come down, drawn on the world itself while you ride, fall and glide to Send Royale's island: the ship's way
// across it (lime where you may jump, its arrows pointing on), the spot under you, a gold line round everywhere you can
// still reach, and the places by name. Everything lies on the land, so the ship and your Sendling stand in front of it.
//
//   const sight = createDropSight({ scene, map, plan, root });   root: the HUD's (hud.js), the names go in it
//   sight.update({ state, pos, vel, stowed, camera, dt, t, still })   state: "rocket" | "fall" | "glide" | null
//   sight.below                    the place under you, or null
//   sight.map                      { r, reach, x, z, route } for the minimap (hud.js dropMap), or null: you're down
import { SEE, seeing } from "../../vr/see.js";
import * as THREE from "three";
import { DROP, reachFrom } from "./rules.js";

const LIME = "#c6f000", GOLD = "#ffd27a", SEGS = 160;
const RANK = { city: 420, town: 300, landmark: 190, poi: 150, hamlet: 60 };
const el = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });

/** Where a fall comes down if you keep going as you are: straight under you, or on ahead by the speed you have. */
export function landAt(pos, vel, up, state, stowed = false) {
  const F = DROP.fall, G = DROP.glide, high = state === "glide" ? 0 : Math.max(0, up - (stowed ? 0 : DROP.glideAt)), t = high / Math.max(20, F.terminal);
  const wing = state === "glide" ? up / G.sink : stowed ? 0 : Math.min(up, DROP.glideAt) / G.sink, k = state === "glide" ? 1 : G.speed / F.steer;
  if (state === "rocket") return [pos.x, pos.z];
  return [pos.x + vel.x * (t + wing * k), pos.z + vel.z * (t + wing * k)];
}

const flat = (o = {}) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, vertexColors: true, ...o });
/** A ring laid on the land, soft inside, a sharp edge: `inner` and `edge` how strong each is; its userData.lay puts it down. */
export function landRing(map, color, inner, edge) {
  const top = (x, z) => Math.max(map.SEA_Y, map.heightAt(x, z));
  const g = new THREE.BufferGeometry(), at = new Float32Array((SEGS + 1) * 4 * 3), col = new Float32Array((SEGS + 1) * 4 * 4), idx = [], c = new THREE.Color(color);
  for (let i = 0; i <= SEGS; i++) for (let k = 0; k < 4; k++) col.set([c.r, c.g, c.b, [0, inner, edge, 0][k]], (i * 4 + k) * 4);
  for (let i = 0; i < SEGS; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 4; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  g.setAttribute("position", new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage)), g.setAttribute("color", new THREE.BufferAttribute(col, 4)), g.setIndex(idx);
  const m = new THREE.Mesh(g, flat());
  m.frustumCulled = false;
  /** At (x, z), r m wide, its line w m thick, `lift` m over the land; `soft` m of shade inside it. */
  m.userData.lay = (x, z, r, w, soft, lift) => {
    for (let i = 0; i <= SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), y = top(x + ca * r, z + sa * r) + lift, y1 = top(x + ca * Math.max(0, r - soft), z + sa * Math.max(0, r - soft)) + lift, o = i * 12;
      at[o] = x + ca * Math.max(0, r - soft), at[o + 1] = y1, at[o + 2] = z + sa * Math.max(0, r - soft);
      for (const [k, q] of [[1, r - w], [2, r], [3, r + w * 0.35]]) (at[o + k * 3] = x + ca * q), (at[o + k * 3 + 1] = y), (at[o + k * 3 + 2] = z + sa * q);
    }
    g.attributes.position.needsUpdate = true;
  };
  return m;
}

export function createDropSight({ scene, map, plan, root }) {
  const group = new THREE.Group(), SEA = map.SEA_Y, top = (x, z) => Math.max(SEA, map.heightAt(x, z));
  group.name = "royale-sight";
  group.visible = false;
  scene.add(group);

  // ---- the ship's way: arrows along it, lime over the island, faint out at sea ----
  const R = plan.rocket, dx = R.to[0] - R.from[0], dz = R.to[1] - R.from[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  const P = [], C = [], I = [], lime = new THREE.Color(LIME), pale = new THREE.Color("#dfe9f2");
  for (let s = 20; s < L - 20; s += 46) {
    const f = s / L, on = f >= R.jumpFrom && f <= R.jumpTo, x = R.from[0] + ux * s, z = R.from[1] + uz * s, w = on ? 13 : 8, c = on ? lime : pale, a = on ? 0.95 : 0.3, n = P.length / 3;
    // (a chevron: its point on ahead, two arms back)
    for (const [r, u] of [[0, 15], [0, 6], [w, -6], [w, -15], [-w, -6], [-w, -15]]) { const px = x + ux * u - uz * r, pz = z + uz * u + ux * r; P.push(px, top(px, pz) + 16, pz), C.push(c.r, c.g, c.b, a); }
    I.push(n, n + 1, n + 2, n + 1, n + 3, n + 2, n, n + 4, n + 1, n + 1, n + 4, n + 5);
  }
  const wayG = new THREE.BufferGeometry();
  wayG.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), wayG.setAttribute("color", new THREE.Float32BufferAttribute(C, 4)), wayG.setIndex(I);
  const way = new THREE.Mesh(wayG, flat());

  // ---- rings laid on the land (landRing) ----
  const ring = (color, inner, edge) => landRing(map, color, inner, edge);
  const reach = ring(GOLD, 0.5, 1), spot = ring(LIME, 0.55, 1), beat = ring(LIME, 0.12, 0.8);
  group.add(way, reach, spot, beat);
  [way, reach, spot, beat].forEach((m, i) => (m.renderOrder = 2.2 + i * 0.1)); // (over the sea and its weather, under the glass)

  // ---- the names ----
  const box = el("div", "ry-names");
  box.setAttribute("aria-hidden", "true"); // (the card says the one under you)
  root.prepend(box);
  const names = map.places.map((p) => {
    const e = el("b", `ry-name ry-name-${p.kind}`);
    e.append(el("i", ""), document.createTextNode(p.name));
    box.append(e);
    e._at = { x: p.x, y: top(p.x, p.z) + 8, z: p.z }; // (right there, in VR: vr/floats.js)
    return { p, e, y: e._at.y, w: 0, h: 0, x: 0, sy: 0, on: false, in: null, near: false, score: 0 };
  });
  const v = new THREE.Vector3(), rects = [];
  let pickT = 0, rectT = 0, lastState = null, sx = 0, sz = 0, below = null, W = 0, Hh = 0;
  const mini = { r: 1500, reach: 0, x: 0, z: 0, route: null };
  const measure = () => names.forEach((n) => ((n.w = n.e.offsetWidth), (n.h = n.e.offsetHeight)));
  function rectsNow() {
    const r0 = box.getBoundingClientRect(); // (a page scaled or inset: everything in the box's own pixels)
    W = r0.width, Hh = r0.height, rects.length = 0;
    if (SEE.on) return; // (nothing of the page is in the way there)
    for (const e of document.querySelectorAll(".ry-top, .ry-drop, .ry-feed li, .meta-minimap-wrap, .meta-touch button, .meta-stick, .ry-vitals, .ry-slots, .meta-menu-btn")) {
      const r = e.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) rects.push([r.left - r0.left - 4, r.top - r0.top - 4, r.right - r0.left + 4, r.bottom - r0.top + 4]);
    }
  }
  function pick(px, pz, r) {
    const max = Math.max(5, Math.min(18, Math.round((W * Hh) / 52000))), took = [];
    for (const n of names) {
      const d = Math.hypot(n.p.x - px, n.p.z - pz);
      n.near = d < r + n.p.r * 0.5;
      n.score = n.sees ? (RANK[n.p.kind] ?? 50) + (n.near ? 500 : 0) + (n.on ? 90 : 0) - d * 0.12 : -1e9;
    }
    for (const n of [...names].sort((a, b) => b.score - a.score)) {
      const a = [n.x - n.w / 2 - 3, n.sy - n.h - 3, n.x + n.w / 2 + 3, n.sy + 10], hit = (b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
      const on = n.score > -1e8 && took.length < max && a[0] > 2 && a[2] < W - 2 && a[1] > 2 && a[3] < Hh - 2 && !took.some(hit) && !rects.some(hit);
      if (on) took.push(a);
      if (on !== n.on) (n.on = on), n.e.classList.toggle("on", on);
      if (n.near !== n.in) (n.in = n.near), n.e.classList.toggle("in", n.near);
    }
  }
  return {
    get below() { return below; },
    get map() { return lastState && mini; },
    update({ state, pos, vel, stowed = false, camera, dt = 0, t = 0, still = false }) {
      if (!state) {
        if (lastState) (group.visible = false), (box.hidden = true), (lastState = null), (below = null);
        return;
      }
      const up = pos.y - top(pos.x, pos.z);
      if (!lastState) (box.hidden = false), measure(), ([sx, sz] = [pos.x, pos.z]), (rectT = pickT = 0);
      group.visible = true;
      way.visible = state === "rocket";
      // the spot: straight under you, or on ahead the way you steer
      const [x, z] = landAt(pos, vel, up, state, stowed), k = lastState && state !== "rocket" ? Math.min(1, dt * 5) : 1;
      lastState = state;
      (sx += (x - sx) * k), (sz += (z - sz) * k);
      const far = Math.max(30, up), lift = Math.max(0.35, Math.min(14, far * 0.011)), size = Math.max(3, far * 0.021), pulse = still ? 0.5 : (t * 0.7) % 1;
      spot.userData.lay(sx, sz, size, size * 0.24, size, lift);
      beat.userData.lay(sx, sz, size * (1.2 + pulse * 1.6), size * 0.16, size * 0.3, lift);
      beat.material.opacity = still ? 0.6 : 1 - pulse;
      const far2 = reachFrom(up, state === "fall" ? Math.max(8, -vel.y) : 8), r = state === "glide" ? far2.glide : far2.fall;
      (mini.reach = r), (mini.x = sx), (mini.z = sz), (mini.route = state === "rocket" ? R : null), (mini.r = Math.max(220, Math.min(1500, r * 1.8)));
      reach.visible = r > size * 2 && r < 2600;
      if (reach.visible) reach.userData.lay(pos.x, pos.z, r, Math.max(0.4, far * 0.0062), Math.min(r * 0.12, far * 0.07), lift);
      // the names, where the places are on your screen
      if ((rectT -= dt) <= 0) (rectT = 0.6), rectsNow();
      const small = up < 60;
      for (const n of names) {
        v.set(n.p.x, n.y, n.p.z).project(seeing(camera));
        n.sees = !small && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
        if (!n.sees) { if (n.on) (n.on = false), n.e.classList.remove("on"); continue; }
        (n.x = (v.x * 0.5 + 0.5) * W), (n.sy = (0.5 - v.y * 0.5) * Hh);
        if (n.on) n.e.style.transform = `translate3d(${n.x.toFixed(1)}px, ${n.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }
      if ((pickT -= dt) <= 0) {
        pickT = 0.25;
        const were = names.map((n) => n.on);
        pick(pos.x, pos.z, r);
        names.forEach((n, i) => { if (n.on && !were[i]) n.e.style.transform = `translate3d(${n.x.toFixed(1)}px, ${n.sy.toFixed(1)}px, 0) translate(-50%, -100%)`; });
        below = null;
        for (const p of map.places) if (Math.hypot(p.x - sx, p.z - sz) < p.r + 45) below = p;
      }
    },
    dispose() {
      scene.remove(group);
      box.remove();
      for (const m of group.children) m.geometry.dispose(), m.material.dispose();
    },
  };
}
