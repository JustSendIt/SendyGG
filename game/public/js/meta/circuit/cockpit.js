// Your car from its driver's seat: its own inside (cabins.js: each of the seventeen its own), its gauges alive, your
// mittens on a wheel that turns with the road wheels, and its own nose ahead of you through the glass. Built only for the
// car you're in, the first time you look out of it; while it shows, what of the outside you can't see from the seat isn't
// drawn, so the car costs about what it did.
//
//   const cockpit = createCockpit("driftline", { paint, mods, low, hands });   hands: your Sendling's color
//   car.add(cockpit.root)     the car model's own frame (+z ahead, +x the driver's left; it sways with the body)
//   cockpit.show(true)        the inside instead of the outside; false: the outside again, just as it was
//   cockpit.update(dt, { steer, speed (km/h), rpm, gear, gas, brake, nitro (0 … 1), night, lap, laps, place, cars, time (ms) })
//   cockpit.feel(dt, c, { nitro, edge, reduced })   your head on its neck, thrown about by the car (physics.js; edge: on the curb)
//   cockpit.head(dt, { side, ahead, up, steer, nitro, reduced })   …or by numbers of your own (m/s²)
//   cockpit.look(camera, { yaw, pitch, lean })   the camera at your eyes; lean 0 … 1: out of your window
//   cockpit.eye, .window { side, sill, out }, .glass(k) (0 shut … 1 down), .wheel, .grips [left, right], .wheelR
import * as THREE from "three";
import { COWL, frameOf, buildCabin } from "./cabin.js";
import { bar, createKit, turned, placed } from "./cabinkit.js";
import { CAB, cabinMat, glassMat } from "./cabinmats.js";
import { CABINS } from "./cabins.js";
import { CARS, PAINTS, carById, cleanMods } from "./cars.js";
import { createGauges } from "./gauges.js";
import { normalizeHex } from "../../hex.js";
import { clamp01, lerp, smoothT } from "../../helpers.js";

/** How far the steering wheel turns (rad, + clockwise as you see it) for the road wheels' angle: quick round the middle, as a race car's is. */
export const turnOf = (steer) => 2.3 * Math.tanh(steer * 5);
/** …and the road wheels' share (−1 … 1) for a wheel turned that far by hand (vr). */
export const steerOf = (turn) => Math.max(-1, Math.min(1, turn / 1.75));

const V3 = (a) => new THREE.Vector3(...a), ease = (v, to, k, dt) => v + (to - v) * (1 - Math.exp(-k * dt));

/** A mitten holding a bar through its middle, its wrist and arm going away toward +z. s: 1 the right hand, −1 the left. */
function handGeo(color, s, low) {
  const K = createKit((x, y, z, nx, ny) => 0.62 + 0.3 * ny), skin = [color, "suede", 0.86], a = low ? 10 : 22, b = low ? 7 : 16;
  K.add(new THREE.SphereGeometry(1, a, b), skin, placed([0, 0.004, 0.012], [0.1, 0, 0], [0.047, 0.042, 0.056]));
  K.add(new THREE.SphereGeometry(1, low ? 8 : 16, low ? 6 : 12), skin, placed([-s * 0.03, 0.026, -0.006], [0.2, 0, s * 0.7], [0.017, 0.032, 0.02]));
  K.add(bar([[0, 0.002, 0.045], [0, 0, 0.075], [0, 0.0, 0.16], [0, 0.0, 0.34]], (k) => { const r = lerp(0.031, 0.046, smoothT(k)); return [r, r]; }, 0, { seg: low ? 6 : 14, rad: low ? 8 : 18, up: [0, 1, 0] }), skin);
  K.add(turned([[0.031, -0.009], [0.0365, -0.006], [0.038, 0], [0.0365, 0.006], [0.031, 0.009]], low ? 10 : 22).rotateX(Math.PI / 2), skin, placed([0, 0.001, 0.071]));
  return K.geometry();
}

/** The outside's triangles you can see from the seat (front), and those only from out of the window (side): for each of its baked meshes. */
function cutOutside(car, F, eye, out, low) {
  const { B, cz, cy, bz, hw, sill, ring, uOf } = F, body = car.userData.body, front = [], side = [], A = new THREE.Vector3(), Q = new THREE.Vector3(), R = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Vector3(), T = new THREE.Vector3();
  const side0 = hw((cz + F.ez) / 2), zc = cz + COWL, wc = ring(1).wb + 0.035;
  // a line from the seat to c leaves the cabin over a door, the dash or the deck: is it over their tops (with room for your head to move)?
  const through = (from, c) => {
    const dx = c.x - from.x, dy = c.y - from.y, dz = c.z - from.z, tx = Math.abs(dx) > 1e-5 ? ((dx > 0 ? side0 : -side0) - from.x) / dx : 9, tz = Math.abs(dz) > 1e-5 ? ((dz > 0 ? cz : bz) - from.z) / dz : 9, t = Math.min(tx > 0 ? tx : 9, tz > 0 ? tz : 9);
    if (t >= 1) return true;
    return from.y + dy * t > (tz < tx ? (dz > 0 ? cy : B.top(Math.max(0, B.c0)) - 0.05) : sill(from.z + dz * t)) - 0.13;
  };
  const inCabin = (c) => c.z < cz - 0.015 && c.z > bz - 0.02 && (B.open ? Math.abs(c.x) < B.wid(B.c1) * 0.7 && c.y > 0.45 : Math.abs(c.x) < ring(uOf(c.z)).wb + 0.03 && c.y > ring(uOf(c.z)).base - 0.05);
  for (const o of [...body.children]) {
    if (!o.isMesh || /CarGlass|CarScreen/.test(o.material.name)) continue;
    const g = o.geometry, p = g.attributes.position;
    if (low && (o.material.map || o.material.transparent || !o.material.isMeshStandardMaterial || !/^baked/.test(o.name))) continue; // (its lamps and stickers)
    if (o.material.map || o.material.transparent) {
      // (a sticker: whole, where it lies on the bonnet or the door)
      g.computeBoundingSphere(), C.copy(g.boundingSphere.center).applyMatrix4(o.matrix);
      if (C.z > cz && C.y > 0.4) front.push([o, null]);
      else if (C.x > 0.4 && C.z > F.ez - 1.5) side.push([o, null]);
      continue;
    }
    const lists = [[], []], both = o.material.side === THREE.DoubleSide, ix = g.index, n = ix ? ix.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = ix ? [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)] : [i, i + 1, i + 2];
      A.fromBufferAttribute(p, a), Q.fromBufferAttribute(p, b), R.fromBufferAttribute(p, c), C.copy(A).add(Q).add(R).multiplyScalar(1 / 3);
      // (by the windshield's foot it's cut along the cowl's edge, whatever way its triangles lie: no teeth)
      const near = Math.min(A.z, Q.z, R.z), cowl = near < zc && Math.max(A.z, Q.z, R.z) > zc && Math.max(Math.abs(A.x), Math.abs(Q.x), Math.abs(R.x)) < wc && C.y > cy - 0.3;
      if (cowl) {
        N.copy(Q).sub(A).cross(T.copy(R).sub(A));
        if (!both && N.dot(T.copy(eye).sub(C)) < -1e-7) continue;
        const poly = [], vs = [[a, A.z], [b, Q.z], [c, R.z]];
        vs.forEach(([v, z], k) => { const [v2, z2] = vs[(k + 1) % 3]; if (z >= zc) poly.push(v); if (z >= zc !== z2 >= zc) poly.push([v, v2, (zc - z) / (z2 - z)]); });
        for (let k = 1; k + 1 < poly.length; k++) lists[0].push(poly[0], poly[k], poly[k + 1]);
        continue;
      }
      if (inCabin(C) || (C.z < zc && C.z > cz - 0.1 && Math.max(Math.abs(A.x), Math.abs(Q.x), Math.abs(R.x)) < wc && C.y > cy - 0.3)) continue;
      N.copy(Q).sub(A).cross(T.copy(R).sub(A));
      if (!both && N.dot(T.copy(eye).sub(C)) > -1e-7 && through(eye, C)) lists[0].push(a, b, c);
      else if (C.x > -0.2 && (both ? C.x > 0.4 : N.dot(T.copy(out).sub(C)) > 0)) lists[1].push(a, b, c);
    }
    lists.forEach((l, k) => l.length && (k ? side : front).push([o, l]));
  }
  const make = ([o, l]) => {
    let g = o.geometry;
    if (l) {
      g = new THREE.BufferGeometry();
      for (const [k, at] of Object.entries(o.geometry.attributes)) { const s = at.itemSize, a = new Float32Array(l.length * s); l.forEach((v, i) => { for (let j = 0; j < s; j++) a[i * s + j] = v.length ? lerp(at.array[v[0] * s + j], at.array[v[1] * s + j], v[2]) : at.array[v * s + j]; }); g.setAttribute(k, new THREE.BufferAttribute(a, s)); }
    }
    const m = new THREE.Mesh(g, o.material);
    (m.name = `nose-${o.name}`), m.applyMatrix4(o.matrix), (m.renderOrder = o.renderOrder), (m.receiveShadow = o.receiveShadow), (m.userData.own = Boolean(l));
    if (o.userData.wrapBase) m.userData.wrapBase = o.userData.wrapBase;
    return m;
  };
  return { front: front.map(make), side: side.map(make) };
}
/** The car's outline, a few hundred triangles: it throws the car's shadow while its outside isn't drawn. */
function shadeGeo(F) {
  const { B } = F, pos = [], idx = [], add = (rows) => { const o = pos.length / 3, n = rows[0].length; for (const r of rows) for (const p of r) pos.push(...p); for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = o + i * n + j; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); } };
  const both = (h) => [...h, ...h.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, z])];
  add(Array.from({ length: 15 }, (_, i) => { const t = i / 14, h = B.half2(t); return both([2, 5, 9, 13, h.length - 1].map((j) => { const [x, y] = h[Math.min(j, h.length - 1)]; return [x, y, B.zAt(t, x, y)]; })); }));
  if (!B.open) add(Array.from({ length: 9 }, (_, i) => { const r = F.ring(i / 8); return both([[r.wb, r.base, r.z], [r.wt, r.y1 - 0.02, r.z], [0, r.y1, r.z]]); }));
  const g = new THREE.BufferGeometry();
  return g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx), g;
}
let shadeM = null;

export function createCockpit(carId, { paint = null, mods = null, low = false, hands: handColor = "#9ee81f" } = {}) {
  const S = carById(carId) ?? CARS[0], md = cleanMods(mods, S), color = normalizeHex(paint) ?? PAINTS[Number.isInteger(paint) && paint >= 0 && paint < PAINTS.length ? paint : S.paint].c;
  const spec = CABINS[S.id](color, S.accent), P = buildCabin(S, spec, md, { low }), { F } = P, mat = cabinMat(), pane = glassMat(), own = [];
  const root = new THREE.Group(), inside = new THREE.Group();
  (root.name = "cockpit"), root.add(inside), (inside.visible = false);
  const inv = () => CAB.uCab.value.copy(root.matrixWorld).invert();
  const mesh = (geo, m, to = inside, order = 0) => { const o = new THREE.Mesh(geo, m); return own.push(geo), (o.frustumCulled = false), (o.renderOrder = order), (o.onBeforeRender = inv), (o.receiveShadow = m === mat), to.add(o), o; };
  const cabin = mesh(P.K.geometry(), mat);
  cabin.name = "cabin";

  // --- the wheel, your hands on it, the lever ---------------------------------------------------------------------------------
  const column = new THREE.Group(), wheel = new THREE.Group();
  column.applyMatrix4(P.wheelAt), column.add(wheel), inside.add(column), (wheel.name = "cabin-wheel");
  mesh(P.wheel.K.geometry(), mat, wheel);
  const R = P.wheel.R, gripAt = [P.wheel.at(168), P.wheel.at(12)], grips = gripAt.map(([x, y]) => { const g = new THREE.Object3D(); return g.position.set(x, y, 0), wheel.add(g), g; });
  const hands = [-1, 1].map((s) => { const g = new THREE.Group(); return mesh(handGeo(handColor, s, low), mat, g), inside.add(g), (g.name = s < 0 ? "cabin-hand-l" : "cabin-hand-r"), g; });
  // (each elbow: down beside you, a little out)
  const elbow = [-1, 1].map((s) => new THREE.Vector3(F.ex - s * 0.25, F.ey - 0.47, F.ez + 0.1));
  const lever = new THREE.Group();
  if (P.lever) lever.position.set(...P.leverAt), mesh(P.lever.geometry(), mat, lever), inside.add(lever);
  const knobAt = P.lever ? new THREE.Vector3(0, P.leverTall, 0) : null;

  // --- the gauges, the glass -----------------------------------------------------------------------------------------------------
  const G = createGauges(P.panels, { S, st: spec, low });
  if (G.fixed) inside.add(G.fixed);
  if (G.wheel) { const p = P.panels.find((q) => q.wheel); G.wheel.position.set(p.at[0], p.at[1], 0.0135 - (spec.wheel.dish ?? 0.03)), wheel.add(G.wheel); }
  const glass = mesh(P.glass, pane, inside, 6), window1 = mesh(P.pane, pane, inside, 7), [dx, dy] = P.drop;
  (glass.name = "cabin-glass"), (window1.name = "cabin-window");

  // --- the outside, as much of it as you see ----------------------------------------------------------------------------------------
  const eye = V3([F.ex, F.ey, F.ez]), so = F.hw(F.ez + 0.12), sill = new THREE.Vector3(so, F.sill(F.ez + 0.12), F.ez + 0.12), out = new THREE.Vector3(so + 0.19, Math.max(F.ey - 0.02, sill.y + 0.2), F.ez + 0.16);
  let nose = null, on = false, hid = [], down = 0;
  const car = () => root.parent, bodyOf = () => car()?.userData.body ?? null;
  const wheelsOut = () => { for (const [o] of hid) if (/^s[FR]L$/.test(o.name)) o.visible = on && down > 0.05; };
  function show(v) {
    v = Boolean(v);
    if (v === on) return;
    on = v;
    if (on && !nose && bodyOf()) {
      nose = cutOutside(car(), F, eye, out, low);
      for (const m of [...nose.front, ...nose.side]) inside.add(m), m.userData.own && own.push(m.geometry);
      if (!low) {
        shadeM ??= Object.assign(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }), { name: "CabinShade" });
        const shade = mesh(shadeGeo(F), shadeM);
        (shade.castShadow = true), (shade.receiveShadow = false), (shade.onBeforeRender = () => {});
      }
    }
    if (on) { hid = (car()?.children ?? []).filter((o) => o !== root && o.name !== "beam").map((o) => [o, o.visible]); for (const [o] of hid) o.visible = false; }
    else { for (const [o, was] of hid) o.visible = was; hid = []; }
    inside.visible = on;
    glassDown(down);
  }
  function glassDown(k) {
    down = clamp01(k);
    window1.position.set(dx * down, dy * down, 0), (window1.visible = down < 0.985);
    for (const m of nose?.side ?? []) m.visible = down > 0.05;
    if (on) wheelsOut();
  }

  // --- each frame -------------------------------------------------------------------------------------------------------------------
  const lum = CAB.uGlowP.value, first = P.panels.find((p) => p.m) ?? null, glowP = first ? new THREE.Vector3(0, 0, 0.12).applyMatrix4(first.m) : new THREE.Vector3(F.ex, F.cy, F.ez + 0.4), glowC = new THREE.Color(S.accent).lerp(new THREE.Color("#cfe6ff"), 0.5);
  const roofW = F.B.open ? null : F.ring((F.B.rearU + 1 - F.B.screenU) / 2), closed = P.roof === "closed" && !F.B.open;
  const open = /^(yoke|gt|box)$/.test(spec.wheel.shape);
  const st = { turn: 0, gear: 0, shift: 0, to: null }, q1 = new THREE.Vector3(), q2 = new THREE.Vector3(), m4 = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), hold = { turn: null };
  function placeHand(i, turn) {
    // (a hand goes round with the rim until its arm would come before the gauges: then the rim slides on through it; a yoke has no rim there, and turns less)
    const s = i ? 1 : -1, a = open ? 0 : 0.5 * Math.tanh(turn / 0.5) - turn, [gx, gy] = gripAt[i], [x, y] = a ? P.wheel.at(((Math.atan2(gy, gx) - a) * 180) / Math.PI) : [gx, gy], g = hands[i];
    q1.set(x, y, 0.004).applyMatrix4(wheel.matrix).applyMatrix4(column.matrix);
    if (i && knobAt && st.shift > 0) { const k = Math.sin(Math.min(1, st.shift / 0.42) * Math.PI); q2.copy(knobAt).applyEuler(lever.rotation).add(lever.position); q1.lerp(q2, smoothT(clamp01(k * 1.5))), (q1.y += 0.05 * Math.sin(k * Math.PI)); }
    m4.lookAt(elbow[i], q1, up);
    g.position.copy(q1), g.quaternion.setFromRotationMatrix(m4), g.rotateZ(s * 0.25);
  }
  function update(dt, o = {}) {
    const body = bodyOf();
    if (body) root.position.copy(body.position), root.quaternion.copy(body.quaternion);
    st.turn = hold.turn ?? turnOf(o.steer ?? 0) * (open ? 0.6 : 1), (wheel.rotation.z = -st.turn);
    const gear = o.gear ?? 0;
    if (gear !== st.gear) (st.gear = gear), gear > 1 && (st.shift = 0.42);
    st.shift = Math.max(0, st.shift - dt);
    if (P.lever) { const seq = spec.lever.kind === "seq", to = seq ? (st.shift > 0.1 && st.shift < 0.3 ? -0.2 : 0) : gear <= 0 ? 0 : gear % 2 ? 0.17 : -0.17; lever.rotation.x = ease(lever.rotation.x, to, 22, dt), lever.rotation.z = ease(lever.rotation.z, seq || gear <= 0 ? 0 : (Math.ceil(gear / 2) - 2) * -0.1, 22, dt); }
    wheel.updateMatrix();
    for (const i of [0, 1]) hands[i].visible && placeHand(i, st.turn);
    G.set(o);
    pane.uniforms.uRush.value = (pane.uniforms.uRush.value + Math.min(11, Math.abs(o.speed ?? 0) / 32) * dt) % 1; // (the road going by in its mirrors)
    CAB.uNight.value = o.night ?? 0, lum.copy(glowP), CAB.uGlowC.value.copy(glowC);
    CAB.uRoof.value.set(roofW?.wt ?? 0.5, F.H, closed ? F.ring(F.B.rearU * 0.7).z : 1, closed ? F.stz + 0.03 : 0), CAB.uSide.value.set(F.hw(F.ez + 0.2), F.sill(F.ez + 0.2), F.cz, F.cy);
  }

  // --- your head ------------------------------------------------------------------------------------------------------------------------
  const H = { p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, roll: 0, pitch: 0 };
  /** What the car does to your head: side (m/s², + the car turning to your right), ahead, up; it leans into bends and looks a little round them. */
  function head(dt, { side = 0, ahead = 0, up: lift = 0, steer = 0, nitro = 0, reduced = false } = {}) {
    const k = reduced ? 0 : 1, lim = (v, m) => Math.max(-m, Math.min(m, v)), d = Math.min(dt, 0.034);
    // (thrown the way the car isn't going: a stiff neck, well damped)
    const to = [-lim(side * 0.0026, 0.03) * k, lim(-lift * 0.0022, 0.022) * k, lim(-ahead * 0.0034, 0.05) * k - 0.03 * nitro * k];
    ["x", "y", "z"].forEach((a, i) => { const w = i === 1 ? 26 : 13; H.v[a] += ((to[i] - H.p[a]) * w * w - 2 * 0.62 * w * H.v[a]) * d, (H.p[a] += H.v[a] * d); });
    (H.yaw = ease(H.yaw, -lim(turnOf(steer) * 0.085, 0.15) * k, 5, d)), (H.roll = ease(H.roll, lim(side * 0.0022, 0.03) * k, 6, d)), (H.pitch = ease(H.pitch, lim(ahead * 0.0016, 0.022) * k, 8, d));
  }
  const was = { vx: 0, vz: 0, vy: 0, y: null, side: 0, ahead: 0, up: 0 };
  let tick = 0;
  function feel(dt, c, { nitro = false, edge = false, reduced = false } = {}) {
    if (dt <= 0) return;
    const y = root.parent?.position.y ?? c.y, first = was.y === null, sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), k = 1 - Math.exp(-dt * 14), vy = first ? 0 : (y - was.y) / dt;
    const ax = first ? 0 : (c.vx - was.vx) / dt, az = first ? 0 : (c.vz - was.vz) / dt, soft = (key, to) => (was[key] += (Math.max(-60, Math.min(60, to)) - was[key]) * k);
    soft("side", az * sn - ax * cs), soft("ahead", ax * sn + az * cs), soft("up", (vy - was.vy) / dt);
    Object.assign(was, { vx: c.vx, vz: c.vz, vy, y }), (tick += dt);
    // (the road itself, a little; a curb, more)
    const rough = c.air ? 0 : Math.min(1, Math.hypot(c.vx, c.vz) / 60) * (edge ? 1.6 : 0.35);
    head(dt, { side: was.side, ahead: was.ahead, up: was.up + rough * (Math.sin(tick * 61) + Math.sin(tick * 97 + 1)) * 2.4, steer: c.steer, nitro: nitro ? 1 : 0, reduced });
  }
  const E = new THREE.Euler(0, 0, 0, "YXZ"), Q = new THREE.Quaternion(), W = new THREE.Vector3();
  /** Your eyes in the car's own frame (lean 0 … 1: out of the window). */
  const eyesAt = (lean = 0, to = W) => { const k = smoothT(clamp01(lean)); return to.copy(eye).lerp(out, k).add(q2.set(-H.p.x, H.p.y + 0.05 * Math.sin(k * Math.PI), H.p.z)); };
  function look(camera, { yaw = 0, pitch = 0, lean = 0, roll = 0 } = {}) {
    root.updateWorldMatrix(true, false);
    camera.position.copy(eyesAt(lean)).applyMatrix4(root.matrixWorld);
    camera.quaternion.copy(root.getWorldQuaternion(Q)).multiply(Q.clone().setFromEuler(E.set(pitch + H.pitch, Math.PI + yaw + H.yaw, roll - H.roll)));
  }
  update(0, {});
  return {
    root, spec: S, panels: P.panels, eye, wheel, grips, wheelR: R, hands, window: { side: -1, sill, out }, frame: F,
    /** How far it's turned (rad, + clockwise). hold(turn): by hand (vr); null: by the car. */
    get turn() { return st.turn; }, hold: (turn) => (hold.turn = turn),
    /** The wheel's middle and its plane, in the car's frame. */
    column,
    /** A point of its rim in the world: a, round it as you see it (0 to your right, + anticlockwise), the wheel turned so far. */
    rimAt(a, turn, to = new THREE.Vector3()) { const [x, y] = P.wheel.at(((a + turn) * 180) / Math.PI), c = Math.cos(-turn), n = Math.sin(-turn); return to.set(x * c - y * n, x * n + y * c, 0.004).applyMatrix4(column.matrixWorld); },
    glass: glassDown, update, head, feel, look, eyesAt, show,
    get shown() { return on; },
    /** What it draws: { draws, triangles }. */
    info() { let draws = 0, triangles = 0; inside.traverse((o) => { let v = true; for (let p = o; p && p !== root.parent; p = p.parent) v = v && p.visible; if (o.isMesh && v) draws++, (triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3); }); return { draws, triangles }; },
    dispose() { show(false), root.removeFromParent(); for (const g of own) g.dispose(); G.dispose(), pane.dispose(); },
  };
}

/**
 * Your own hands on the wheel (VR): each that squeezes by its rim has a hold of it, and turns it as far as it goes round.
 *   step([{ on, ui, bare, grip, squeeze, p (in the world), at, buzz }, …])   says where each is drawn (h.at: on the rim)
 *   steer   −1 … 1, or null with neither on it;   drop()   both let go
 */
export function createGrip(cockpit) {
  const H = [0, 1].map(() => ({ held: false, a: 0, at: new THREE.Vector3() })), L = new THREE.Vector3(), R = cockpit.wheelR, round = (d) => Math.atan2(Math.sin(d), Math.cos(d));
  const G = {
    steer: null,
    holds: H,
    step(two) {
      cockpit.column.updateWorldMatrix(true, false);
      let by = 0, n = 0;
      const was = H.some((h) => h.held);
      two.forEach((h, i) => {
        const g = H[i], r = (cockpit.column.worldToLocal(L.copy(h.p)), Math.hypot(L.x, L.y)), a = Math.atan2(L.y, L.x);
        // (a hand that has it keeps it while you squeeze, however far yours has wandered off it: up to a forearm)
        const keeps = h.on && !h.ui && (h.bare ? Number(h.squeeze) : h.grip) > (g.held ? 0.3 : 0.55) && (g.held ? r < R + 0.3 && Math.abs(L.z) < 0.35 : r > R * 0.45 && r < R + 0.09 && Math.abs(L.z) < 0.13);
        if (keeps !== g.held) (g.held = keeps), (g.a = a), h.buzz?.(keeps ? "grab" : "loose");
        if (!keeps) return;
        if (r > 0.05) (by -= round(a - g.a)), (g.a = a);
        n++;
      });
      if (!n) return G.drop();
      const from = was ? G.turn : cockpit.turn;
      G.turn = Math.max(-2.2, Math.min(2.2, from + by / n));
      cockpit.hold(G.turn), (G.steer = steerOf(G.turn));
      two.forEach((h, i) => { if (H[i].held) h.at = cockpit.rimAt(H[i].a, G.turn, H[i].at); });
    },
    drop() {
      if (G.steer != null) (G.steer = null), cockpit.hold(null);
      for (const h of H) h.held = false;
    },
  };
  return G;
}
export { frameOf };
