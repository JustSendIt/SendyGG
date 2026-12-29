// A fight with your own arms, in VR: a blow lands where your weapon really goes.
//   swing    fast, and whoever your blade (or your fist) passes through takes it. Down from over your head: a heavy one
//   guard    your weapon held up across you, a shield up before you, both fists by your chin. Just before a blow: a parry
//   slip     duck or step out of the way as a blow comes, and it misses (index.js: for what a roll costs)
//   flick    a wand or a staff: it casts, the way you look
// Pure but for three's vectors (node tests swing it), and the ribbon behind a blade at the end.
//
//   const H = createFightHands()
//   H.step(dt, [main, off], head, G) → H.out
//   hands, head   as vr/motion.js has them, in the world
//   G.arms        [main, off]: { tip (from the grip, m, in the hand's own frame), r, kind: "blade" | "fist" | "shield" }
//   G.begin(i, chop)     a hand's blow begins: 2 it counts, 1 it's spent (it cast), 0 not yet (you've only just struck)
//   G.bodies()           whoever may be hit: [{ it, x, y (their feet), z, r, h }]
//   G.land(it, k, i)     it hits: k 0.75 for the lightest blow that counts … 1
import * as THREE from "three";

const SWING = { hand: 0.9, fast: 2.4, slow: 1.3, hard: 4.4, lasts: 0.5 }; // m/s: your hand at least, a blow, its end, all it has; s one may last
const CHOP = { over: -0.16, keeps: 0.35, down: 0.55 }; // from this far under your eyes or higher (m), s ago at most, this steeply down
const DRAWN = { back: 0.35, up: 0.6, ahead: 0.15, high: -0.75 }; // no blow yet: your arm drawn back (this much of its way), or raised and not ahead with it (a cut from below goes ahead), from this high up
const SLIP = { by: 0.13, v: 0.9, fades: 0.25 }; // m, m/s, s: quick, and far enough
const UP = 0.05, DOWN = 0.12; // s a guard's held till it counts, and s till it's down
const V3 = THREE.Vector3, pin = (x, a, b) => Math.max(a, Math.min(b, x));

/** m from a point to an upright body's skin (less than 0: in it). */
const away = (x, y, z, b) => {
  const e = Math.min(b.r, b.h / 2);
  return Math.hypot(x - b.x, y - pin(y, b.y + e, b.y + b.h - e), z - b.z) - b.r;
};
/** Whether a blade r thick, from a0–b0 in the last picture to a–b in this one, went through a body. */
export function passes(a0, b0, a, b, r, body) {
  const n = Math.min(10, 1 + Math.ceil(Math.max(a0.distanceTo(a), b0.distanceTo(b)) / 0.12)), m = 2 + Math.ceil(a.distanceTo(b) / 0.16);
  for (let i = 1; i <= n; i++) {
    const k = i / n, ax = a0.x + (a.x - a0.x) * k, ay = a0.y + (a.y - a0.y) * k, az = a0.z + (a.z - a0.z) * k;
    const bx = b0.x + (b.x - b0.x) * k, by = b0.y + (b.y - b0.y) * k, bz = b0.z + (b.z - b0.z) * k;
    for (let j = 0; j < m; j++) {
      const f = j / (m - 1);
      if (away(ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f, body) < r) return true;
    }
  }
  return false;
}

export function createFightHands() {
  const H = [0, 1].map(() => ({ a: new V3(), b: new V3(), a0: new V3(), b0: new V3(), was: false, ready: true, on: false, up: false, t: 0, v: 0, high: 9, hit: new Set() }));
  const F = new V3(0, 0, -1), R = new V3(1, 0, 0), D = new V3(), drift = new V3(), A0 = new V3();
  let held = 0, gone = 9;
  const out = { guard: false, slip: 9, hands: H }; // (slip: s since you last ducked or stepped aside)
  /** A hand's weapon is up before you. was: it was already, so a little less will do. */
  function up(h, A, head, was) {
    const x = h.p.x - head.p.x, y = h.p.y - head.p.y, z = h.p.z - head.p.z, ahead = x * F.x + z * F.z;
    if (h.v.length() > (was ? 2.6 : 1.5) || ahead < (was ? 0.1 : 0.18)) return false;
    if (A.kind === "shield") return y > (was ? -0.52 : -0.42); // (carried at your belly it's at rest)
    if (A.kind === "fist") return y > (was ? -0.42 : -0.32) && Math.hypot(x, y, z) < (was ? 0.62 : 0.5);
    D.copy(A.tip).applyQuaternion(h.q).normalize();
    return y > (was ? -0.62 : -0.5) && y < 0.25 && Math.abs(D.y) < (was ? 0.86 : 0.74) && Math.abs(D.dot(R)) > (was ? 0.35 : 0.5); // (level or aslant, but across you)
  }
  return {
    out,
    reset() {
      for (const s of H) (s.was = s.on = s.up = false), (s.ready = true), (s.high = 9);
      (out.guard = false), (out.slip = 9), (held = 0), (gone = 9), drift.set(0, 0, 0);
    },
    step(dt, hands, head, G) {
      if (!(dt > 0)) return out;
      D.set(0, 0, -1).applyQuaternion(head.q).setY(0);
      if (D.lengthSq() > 0.04) F.copy(D).normalize(), R.set(-F.z, 0, F.x);
      // out of the way: down or aside, quickly
      drift.multiplyScalar(Math.exp(-dt / SLIP.fades)).add(head.d);
      out.slip = (Math.hypot(drift.x, drift.z) > SLIP.by && Math.hypot(head.v.x, head.v.z) > SLIP.v) || (drift.y < -SLIP.by && head.v.y < -SLIP.v) ? 0 : out.slip + dt;
      let struck = false;
      for (let i = 0; i < 2; i++) {
        const h = hands[i], A = G.arms[i], s = H[i];
        if (!h?.on || !A) {
          (s.was = s.on = false), (s.ready = true);
          continue;
        }
        s.a.copy(h.p), s.b.copy(A.tip).applyQuaternion(h.q).add(h.p);
        if (!s.was) s.a0.copy(s.a), s.b0.copy(s.b), (s.was = true);
        // (your arm's own speed, not your whole body's as you duck or step, and some of what your wrist adds at the tip: a
        // flick of the wrist alone is no blow)
        const own = A0.copy(h.v).sub(head.v).length(), v = own + 0.25 * h.w.length() * A.tip.length(), y = h.p.y - head.p.y;
        s.high = y > CHOP.over ? 0 : s.high + dt;
        const on = A0.dot(F), drawn = on < -DRAWN.back * own || (A0.y > DRAWN.up * own && on < DRAWN.ahead * own && y > DRAWN.high);
        if (!s.on && s.ready && !drawn && own > SWING.hand && v > SWING.fast && !(h.ui && h.trigger > 0.5)) {
          const go = G.begin(i, s.high < CHOP.keeps && A0.y < -CHOP.down * own);
          if (go) (s.ready = false), (s.on = go > 1), (s.t = 0), (s.v = v), s.hit.clear();
        }
        if (s.on) {
          struck = true;
          (s.t += dt), (s.v = Math.max(s.v, v));
          for (const m of G.bodies()) if (!s.hit.has(m.it) && passes(s.a0, s.b0, s.a, s.b, A.r, m)) s.hit.add(m.it), G.land(m.it, pin(0.75 + (0.25 * (s.v - SWING.fast)) / (SWING.hard - SWING.fast), 0.75, 1), i);
          if (v < SWING.slow || s.t > SWING.lasts) s.on = false;
        }
        if (v < SWING.slow) s.ready = true;
        s.a0.copy(s.a), s.b0.copy(s.b);
      }
      // your guard: any weapon of yours, or (with none) both your fists
      const [a, b] = G.arms, was = out.guard, bare = (!a || a.kind === "fist") && (!b || b.kind === "fist");
      for (let i = 0; i < 2; i++) H[i].up = Boolean(hands[i]?.on && G.arms[i]) && up(hands[i], G.arms[i], head, H[i].up);
      const on = !struck && (bare ? H[0].up && H[1].up : (a?.kind !== "fist" && H[0].up) || (b?.kind !== "fist" && H[1].up));
      (held = on ? held + dt : 0), (gone = on ? 0 : gone + dt);
      out.guard = was ? gone < DOWN && !struck : held > UP;
      return out;
    },
  };
}

const N = 12, LIFE = 0.16; // (pairs of points; s one's seen)
/** The ribbon a blade leaves as it strikes: the way it went, the last sixth of a second. */
export function createRibbon(scene) {
  const pos = new Float32Array(N * 6), ink = new Float32Array(N * 6), index = [], past = [], C = new THREE.Color(), M = new V3();
  for (let i = 0; i < N - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)), g.setAttribute("color", new THREE.BufferAttribute(ink, 3).setUsage(THREE.DynamicDrawUsage)), g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  (mesh.visible = false), (mesh.frustumCulled = false), (mesh.name = "blade ribbon");
  scene.add(mesh);
  return {
    mesh,
    /** Each picture: a blade that strikes, from its middle to its tip, in its color; null: what's left of it fades. */
    step(dt, s, color) {
      for (const p of past) p.t += dt;
      while (past.length && past[past.length - 1].t > LIFE) past.pop();
      if (s?.on) {
        const p = past.length >= N ? past.pop() : { a: new V3(), b: new V3(), t: 0 };
        p.a.copy(M.lerpVectors(s.a, s.b, 0.4)), p.b.copy(s.b), (p.t = 0), past.unshift(p);
      }
      if (!(mesh.visible = past.length > 1)) return;
      C.set(color);
      for (let i = 0; i < N; i++) {
        const p = past[Math.min(i, past.length - 1)], k = i < past.length ? (1 - p.t / LIFE) ** 1.5 * 0.55 : 0;
        p.a.toArray(pos, i * 6), p.b.toArray(pos, i * 6 + 3);
        for (let j = 0; j < 2; j++) (ink[i * 6 + j * 3] = C.r * k * (j ? 1 : 0.35)), (ink[i * 6 + j * 3 + 1] = C.g * k * (j ? 1 : 0.35)), (ink[i * 6 + j * 3 + 2] = C.b * k * (j ? 1 : 0.35));
      }
      (g.attributes.position.needsUpdate = true), (g.attributes.color.needsUpdate = true);
    },
    dispose() {
      mesh.removeFromParent(), g.dispose(), mesh.material.dispose();
    },
  };
}
