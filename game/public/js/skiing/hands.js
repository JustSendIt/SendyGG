// Send Skiing with your own hands in VR (main.js loads it with the first picture there): a curling stone you take by its
// stick, push off and let go, and a broom to rub the ice ahead of it; a biathlon's rifle, steadied by your other hand, at
// five plates stood up before you; a snow machine's bars. What they do goes in where the keys and the sticks do, and the
// server judges it the same. The hands come from vr/motion.js: { side, on, p, q, v, trigger, grip, squeeze, to (the way it points) }.
import * as THREE from "three";
import { SHEET, TEE_WEIGHT } from "./curling.js";
import { RANGE } from "./nordic.js";
import { pin } from "../helpers.js";

const near = (dt, s) => 1 - Math.exp(-dt / s);
const V = new THREE.Vector3(), W = new THREE.Vector3(), F = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);

// --- a stone ------------------------------------------------------------------------------------------------------------------
/** A push let go at so many m/s → the stone's weight, as a part of the one that dies on the button: a soft one guards, a hard one hits. */
const PUSH = [[0.35, 0.86], [0.7, 0.95], [1, 0.985], [1.3, 1], [1.7, 1.02], [2.2, 1.1], [3.4, 1.42]];
export function weightOf(v) {
  let k = PUSH[0][1];
  for (let i = 1; i < PUSH.length; i++) {
    const [a, x] = PUSH[i - 1], [b, y] = PUSH[i];
    k = v >= b ? y : v > a ? x + ((y - x) * (v - a)) / (b - a) : k;
    if (v < b) break;
  }
  return pin(TEE_WEIGHT * k, ...SHEET.v);
}
const LEAST = PUSH[0][0], TWIST = 0.25; // (m/s under which a hand that opens only puts it down; rad of the wrist that choose the turn)
/** How far round a hand is, seen from above (a clock's way: less), or null while it points straight up or down. */
const roundOf = (q) => (F.set(0, 0, -1).applyQuaternion(q), Math.abs(F.y) > 0.92 ? null : Math.atan2(-F.x, -F.z));
/** Your stone while you hold it: on (you do), x and z (where it is on the sheet), aim, v and turn (null: as they were), thrown (just let go: the page's to clear). */
export function createStoneHand() {
  const past = []; // (how fast it went this last tenth of a second: a hand opens a moment after its push is at its best)
  let held = null, was = [true, true], from = null, best = 0, going = false;
  const S = { on: false, x: 0, z: 0, aim: 0, v: null, turn: null, thrown: false };
  return Object.assign(S, {
    reset() {
      (held = null), (was = [true, true]), (from = null), (best = 0), (going = false), (past.length = 0);
      (S.on = S.thrown = false), (S.v = S.turn = null);
    },
    /** hands: [main, off]; head { p, q }; z0: where the sheet starts; aim: the broom as it stands. */
    step(dt, hands, head, z0, aim) {
      hands.forEach((h, i) => {
        const now = Boolean(h?.on && h.squeeze);
        if (now && !was[i] && !held) (held = h), (from = roundOf(h.q)), (best = 0), (going = false), (past.length = 0), (S.aim = aim), h.buzz?.("grab");
        was[i] = now;
      });
      if (!held || S.thrown) return (S.on = false), S;
      if (!held.on) return (held = null), (S.on = false), S;
      for (const r of past) r.t += dt;
      past.push({ t: 0, v: held.v.z });
      while (past[0].t > 0.1) past.shift();
      const v = Math.max(...past.map((r) => r.v));
      if (!held.squeeze) {
        // let go: on its way, or put down again
        if (v > LEAST) (S.v = weightOf(v)), (S.thrown = true), held.buzz?.("throw", pin(v / 2, 0.4, 1));
        return (held = null), (S.on = false), S;
      }
      S.on = true;
      (S.x = pin(held.p.x, -0.9, 0.9)), (S.z = pin(held.p.z - z0, 0.25, 1.9));
      // (rock it to and fro: the panel says what each push would have been)
      if (v > LEAST) (best = going ? Math.max(best, v) : v), (going = true), (S.v = weightOf(best));
      else going = false;
      const now = roundOf(held.q);
      if (from == null) from = now;
      else if (now != null) {
        const by = Math.atan2(Math.sin(now - from), Math.cos(now - from));
        if (Math.abs(by) > TWIST) S.turn = by < 0 ? 1 : -1;
      }
      // the broom goes where you look down the sheet (and stays there while you push)
      F.set(0, 0, -1).applyQuaternion(head.q);
      if (F.z > 0.6 && F.y > -0.3 && Math.abs(held.v.z) < 0.5) S.aim += (pin(head.p.x + (F.x / F.z) * (z0 + SHEET.tee - head.p.z), -SHEET.aim, SHEET.aim) - S.aim) * near(dt, 0.2);
      return S;
    },
  });
}
/** Rubbing the ice: (dt, hands) → whether a hand goes to and fro hard enough to sweep. */
export function createRub() {
  let b = 0, on = false;
  return (dt, hands) => {
    const v = Math.max(...hands.map((h) => (h?.on ? h.v.length() : 0)));
    b += (v - b) * near(dt, 0.15);
    return (on = b > (on ? 0.5 : 0.9));
  };
}

// --- a snow machine's bars ------------------------------------------------------------------------------------------------------
/** Both hands closed on them: how far they're turned (−1 … 1, right is +), or null. (yaw: the way it goes, 0 down +z) */
export function barsOf(hands, yaw) {
  const L = hands.find((h) => h?.side === "left"), R = hands.find((h) => h?.side === "right");
  if (!L?.on || !R?.on || !(L.grip > 0.5) || !(R.grip > 0.5)) return null;
  const x = R.p.x - L.p.x, z = R.p.z - L.p.z, d = Math.hypot(x, z);
  if (d < 0.2) return null;
  const by = Math.asin(pin((x * Math.sin(yaw) + z * Math.cos(yaw)) / d, -1, 1));
  return pin((-Math.sign(by) * Math.max(0, Math.abs(by) - 0.04)) / 0.5, -1, 1);
}

// --- a rifle ----------------------------------------------------------------------------------------------------------------------
const AWAY = 5.5, UNIT = 0.42; // m to the plates, and between two of them
/** Whether the other hand holds the barrel up: in front of the one at the grip, near its line. */
export const steadied = (main, off) => Boolean(off?.on) && V.copy(off.p).sub(main.p).length() < 0.8 && V.length() > 0.14 && V.normalize().dot(main.to) > 0.82;
/** Your rifle at a range: on, aim (as the keys move it: nordic.js), fired (just now: the page's to clear). */
export function createRifle() {
  const S = { on: false, aim: [0, 0], fired: false, both: false, d: new THREE.Vector3() }, at = new THREE.Vector3(), face = new THREE.Vector3(), right = new THREE.Vector3();
  let set = false, pulled = true;
  return Object.assign(S, {
    at,
    reset() {
      (S.on = S.fired = S.both = false), (set = false), (pulled = true);
    },
    /** you { x, y (the snow's), z, yaw, still }: where you stand. The plates stand before you once you've stopped. */
    step(dt, main, off, you) {
      if (!main?.on) return (S.on = false), S;
      if (!set || !you.still) {
        face.set(Math.sin(you.yaw), 0, Math.cos(you.yaw)), right.crossVectors(face, UP);
        at.set(you.x, you.y + 1.4, you.z).addScaledVector(face, AWAY);
        set = true;
      }
      S.on = true;
      const both = (S.both = steadied(main, off));
      S.d.copy(main.to);
      if (both) S.d.lerp(V.copy(off.p).sub(main.p).normalize(), 0.6).normalize();
      const far = S.d.dot(face);
      if (far > 0.2) {
        V.copy(S.d).multiplyScalar(W.copy(at).sub(main.p).dot(face) / far).add(main.p).sub(at);
        const k = near(dt, both ? 0.1 : 0.05);
        S.aim[0] += (pin(V.dot(right) / UNIT, -RANGE.reach[0], RANGE.reach[0]) - S.aim[0]) * k;
        S.aim[1] += (pin(V.y / UNIT, -RANGE.reach[1], RANGE.reach[1]) - S.aim[1]) * k;
      }
      const down = main.trigger > (pulled ? 0.32 : 0.55);
      if (down && !pulled) S.fired = true;
      pulled = down;
      return S;
    },
  });
}

// --- what you see of it ------------------------------------------------------------------------------------------------------------
const paint = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m);
  return o.position.set(x, y, z), o;
};
/** A rod from a to b (made one long, down from its top). */
const lay = (o, a, b) => (o.position.copy(a), V.copy(b).sub(a), (o.scale.y = V.length()), o.quaternion.setFromUnitVectors(DOWN, V.normalize()), o);
function rifleModel() {
  const g = new THREE.Group(), white = paint("#f2f5ee", { roughness: 0.4 }), lime = paint("#c6f000", { roughness: 0.4 }), dark = paint("#15191b", { metalness: 0.6, roughness: 0.4 });
  const tube = (r, len, m, y, z) => {
    const o = mesh(new THREE.CylinderGeometry(r, r, len, 14), m, 0, y, z);
    (o.rotation.x = Math.PI / 2), g.add(o);
  };
  const box = (w, h, d, m, x, y, z, tilt = 0) => {
    const o = mesh(new THREE.BoxGeometry(w, h, d, 1, 1, 1), m, x, y, z);
    (o.rotation.x = tilt), g.add(o);
  };
  // the stock and its cheek, the grip, the fore-end; the action, the barrel, its two sights; five rounds and four more magazines
  box(0.042, 0.1, 0.24, white, 0, 0.005, 0.2, 0.08), box(0.036, 0.035, 0.16, lime, 0, 0.075, 0.19), box(0.046, 0.15, 0.022, dark, 0, -0.01, 0.325);
  box(0.036, 0.11, 0.045, dark, 0, -0.035, 0.012, 0.3), box(0.044, 0.06, 0.36, white, 0, 0.035, -0.16), box(0.046, 0.012, 0.3, lime, 0, 0.018, -0.17);
  tube(0.015, 0.26, dark, 0.08, -0.06), tube(0.0095, 0.56, dark, 0.08, -0.44), tube(0.014, 0.05, dark, 0.08, -0.72);
  box(0.02, 0.07, 0.05, dark, 0, -0.02, -0.1), box(0.012, 0.03, 0.02, dark, 0, 0.105, 0.03), box(0.008, 0.02, 0.014, dark, 0, 0.098, -0.7);
  for (let k = 0; k < 4; k++) box(0.012, 0.045, 0.03, dark, 0.026, 0.03, -0.06 - k * 0.045);
  for (const [r, z] of [[0.015, 0.03], [0.012, -0.7]]) g.add(mesh(new THREE.TorusGeometry(r, 0.0035, 8, 20), dark, 0, 0.13, z));
  return g;
}
/** Five plates in a white board on two legs, and the ring where a shot would go. */
function plates(kind) {
  const g = new THREE.Group(), r = RANGE.kinds[kind].r * UNIT, wide = 4 * UNIT + 0.5, black = new THREE.MeshBasicMaterial({ color: "#0c0e09" }), white = new THREE.MeshBasicMaterial({ color: "#ffffff" }), lime = new THREE.MeshBasicMaterial({ color: "#c6f000" });
  g.add(mesh(new THREE.BoxGeometry(wide + 0.08, 0.54, 0.05), paint("#0f3d22"), 0, 0, -0.035), mesh(new THREE.BoxGeometry(wide, 0.46, 0.04), new THREE.MeshBasicMaterial({ color: "#eef1ea" }), 0, 0, -0.02));
  for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.06, 1.5, 0.05), paint("#1a2420"), s * (wide / 2 - 0.12), -0.95, -0.06));
  const dots = Array.from({ length: RANGE.shots }, (_, k) => mesh(new THREE.CircleGeometry(r, 40), black, (k - 2) * UNIT, 0, 0.004));
  const sight = new THREE.Group();
  sight.add(mesh(new THREE.RingGeometry(r * 0.72, r * 0.72 + 0.014, 40), lime), mesh(new THREE.CircleGeometry(0.011, 16), lime), mesh(new THREE.RingGeometry(r * 0.72 + 0.014, r * 0.72 + 0.022, 40), black));
  sight.position.z = 0.02;
  g.add(...dots, sight);
  return { root: g, sight, down: (bits) => dots.forEach((d, k) => (d.material = bits & (1 << k) ? white : black)) };
}

/** All of it in the scene. step(dt, main, off, head, now): now { stone: { z0, y, aim } | broom: { y } | range: { you, kind, i, down, sway } | bars: { yaw, grips } }: what your hands are at. */
export function createSkiHands(scene) {
  const stone = createStoneHand(), rifle = createRifle(), root = new THREE.Group(), A = new THREE.Vector3(), B = new THREE.Vector3(), M = new THREE.Matrix4(), O = new THREE.Vector3();
  const holdAt = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  let onBars = false, rub = createRub(), rod = null, brush = null, gun = null, board = null, boardOf = "", kick = 0;
  scene.add(root);
  const shown = (o, yes) => o && (o.visible = yes);
  const stick = () => (rod ??= (root.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 12).translate(0, -0.5, 0), paint("#1b2030", { roughness: 0.4 }))), root.children.at(-1)));
  const S = {
    stone, rifle,
    rubs: false, bars: null, both: false, // (both: both your hands are on one thing, a broom or a rifle)
    step(dt, main, off, head, now) {
      const hands = [main, off];
      S.both = Boolean(now.broom || now.range);
      // the stone, on the end of its stick
      if (now.stone) stone.step(dt, hands, head, now.stone.z0, now.stone.aim);
      else if (stone.on || stone.v != null) stone.reset();
      // the broom: both hands lie along it, one alone lets it hang ahead of you
      S.rubs = now.broom ? rub(dt, hands) : false;
      if (!now.broom && brush?.visible) rub = createRub();
      S.bars = now.bars ? barsOf(hands, now.bars.yaw) : null;
      // (your mittens are on the machine's own bars then, however near them your hands are)
      const G = S.bars != null ? now.bars.grips : null;
      if (G?.on) {
        G.on.updateWorldMatrix(true, false);
        for (const h of hands) h.at = G.on.localToWorld(holdAt[h.side].set(h.side === "left" ? G.at[0] : -G.at[0], G.at[1], G.at[2]));
      }
      if (Boolean(G) !== onBars) (onBars = Boolean(G)), hands.forEach((h) => h.buzz?.(G ? "grab" : "loose"));
      const holds = now.stone && stone.on ? hands.find((h) => h.on && h.squeeze) : null;
      if (holds) lay(stick(), holds.p, B.set(stone.x, now.stone.y + 0.17, now.stone.z0 + stone.z));
      if (now.broom && main.on) {
        const [top, low] = off.on && off.p.y > main.p.y ? [off, main] : [main, off];
        A.copy(top.p);
        B.copy(low.on ? low.p : A).sub(A);
        if (!(B.length() > 0.12 && B.normalize().y < -0.35)) B.set(0, -0.8, 0.6);
        const long = pin((A.y - now.broom.y - 0.04) / -B.y, 0.5, 1.7);
        B.multiplyScalar(long).add(A), lay(stick(), A, B);
        brush ??= (root.add(mesh(new THREE.BoxGeometry(0.26, 0.05, 0.09), paint("#c6f000", { roughness: 0.6 }))), root.children.at(-1));
        brush.position.set(B.x, Math.max(B.y, now.broom.y + 0.025), B.z);
      }
      shown(rod, Boolean(holds || (now.broom && main.on))), shown(brush, Boolean(now.broom && main.on));
      // the rifle, and its plates
      const R = now.range;
      if (R) {
        if (boardOf !== `${R.i} ${R.kind}`) board && root.remove(board.root), rifle.reset(), (board = plates(R.kind)), (boardOf = `${R.i} ${R.kind}`), root.add(board.root);
        rifle.step(dt, main, off, R.you);
        board.root.position.copy(rifle.at), (board.root.rotation.y = R.you.yaw + Math.PI), board.down(R.down);
        board.sight.position.x = (rifle.aim[0] + R.sway[0]) * UNIT, (board.sight.position.y = (rifle.aim[1] + R.sway[1]) * UNIT);
        gun ??= (root.add(rifleModel()), root.children.at(-1));
        if (rifle.fired) kick = 1;
        kick *= Math.exp(-dt / 0.06);
        // (it points where the shot goes: it sways in your hands, and settles)
        board.root.updateMatrixWorld(true), board.sight.getWorldPosition(B).sub(main.p).normalize();
        gun.position.copy(main.p).addScaledVector(B, -0.035 * kick), gun.quaternion.setFromRotationMatrix(M.lookAt(O, B, UP));
        if (kick > 0.05) gun.rotateX(0.05 * kick);
      } else if (boardOf) (boardOf = ""), rifle.reset();
      shown(gun, Boolean(R && rifle.on)), shown(board?.root, Boolean(R));
    },
    /** Out of VR, or off the course: nothing of it is left to see. */
    away() {
      stone.reset(), rifle.reset(), (S.rubs = S.both = false), (S.bars = null), (boardOf = "");
      for (const o of root.children) o.visible = false;
    },
  };
  return S;
}
