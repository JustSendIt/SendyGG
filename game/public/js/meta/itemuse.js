// Using what your Sendling holds, on the islands: Q (gamepad R3, the touch kit's 🫱) plays the hand piece's move
// (held.js MOVES, avatar.js use(): a sword slashes, a hammer slams the ground, a wand flicks a star bolt, a guitar
// strums, a ball is thrown and bounces off) and at the move's peak puts out its effect (FX: sparks, rings, a thrown
// copy of the piece, a bolt, a sound). With both hands full each press uses the next hand. Others see it: the move's
// code (held.js USE_ANIM, 105 the right hand, 106 the left) rides the animation slot for USE_HOLD s, and their
// copy of you plays the same move and effect (remoteUse, from entities.js). Nothing is allocated per frame: the
// effects use fx.js's pools, the bolts and throws a small pool of their own.
//
//   const use = createItemUse({ meta, avatar, player, fx, scene, colliders });
//   use.update(dt, input, { onFoot })   every frame after the avatar (input.useItem: the press)
//   use.use(hand?)                       a press (tests); returns the move's info or null
//   remoteUse(avatar, hand, root)        another player's use (entities.js)
import * as THREE from "three";
import { MOVES, USE_HOLD, useCodeOf, useCooldown } from "./held.js";
import { neon } from "./mats.js";
import { Chip } from "./sounds.js";
import { toast } from "../ui.js";

const V = new THREE.Vector3(), W = new THREE.Vector3();
const RAINBOW = ["#ff2bd6", "#c6f000", "#ffe14a", "#4fc3ff", "#ff7a2a"];

// --- the sounds (chiptune, sounds.js voices) ------------------------------------------------------------------------
let soundsMade = false;
function makeSounds() {
  if (soundsMade) return;
  soundsMade = true;
  const { voice: v, noise: n } = Chip;
  Chip.define("useWhoosh", (c, o) => n(c, o, { d: 0.16, g: 0.03, hp: 900 }));
  Chip.define("useSlam", (c, o) => (v(c, o, { type: "triangle", f0: 140, f1: 40, d: 0.3, g: 0.09 }), n(c, o, { d: 0.22, g: 0.05, hp: 120 })));
  Chip.define("useZap", (c, o) => (v(c, o, { type: "square", f0: 880, f1: 1760, d: 0.1, g: 0.03 }), v(c, o, { type: "triangle", f0: 1320, f1: 2200, at: 0.06, d: 0.12, g: 0.025 })));
  Chip.define("useStrum", (c, o) => [262, 330, 392, 523].forEach((f, i) => v(c, o, { type: "triangle", f0: f, f1: f * 0.99, at: i * 0.025, d: 0.5, g: 0.03 })));
  Chip.define("useJingle", (c, o) => [1568, 2093, 1760, 2349].forEach((f, i) => v(c, o, { type: "square", f0: f, at: i * 0.06, d: 0.09, g: 0.015 })));
  Chip.define("useSplash", (c, o) => n(c, o, { d: 0.28, g: 0.045, hp: 600 }));
  Chip.define("usePop", (c, o) => v(c, o, { type: "square", f0: 520, f1: 1040, d: 0.07, g: 0.035 }));
  Chip.define("useGulp", (c, o) => (v(c, o, { type: "triangle", f0: 300, f1: 180, d: 0.09, g: 0.04 }), v(c, o, { type: "triangle", f0: 280, f1: 170, at: 0.16, d: 0.09, g: 0.04 })));
  Chip.define("useShine", (c, o) => [1319, 1760, 2637].forEach((f, i) => v(c, o, { type: "triangle", f0: f, at: i * 0.07, d: 0.16, g: 0.02 })));
  Chip.define("useFlash", (c, o) => (n(c, o, { d: 0.05, g: 0.04, hp: 3000 }), v(c, o, { type: "square", f0: 1200, f1: 600, at: 0.04, d: 0.06, g: 0.02 })));
}
// each effect's sound at the peak
const SOUND = {
  slash: "useWhoosh", whip: "useWhoosh", chop: "useSlam", slam: "useSlam", rocks: "useSlam", stars: "useZap", zap: "useZap", arrow: "useWhoosh",
  notes: "useStrum", jingle: "useJingle", splash: "useSplash", snow: "usePop", bounce: "usePop", coins: "useJingle", bubbles: "usePop",
  hearts: "useShine", shine: "useShine", confetti: "usePop", flash: "useFlash", pixels: "useZap", paint: "useSplash", ring: "useSlam",
  feathers: "useWhoosh", glow: "useShine", sparkle: "useShine", kickflip: "useWhoosh", candy: "usePop", jelly: "useSplash", leaves: "useWhoosh",
  chips: "useWhoosh", pinch: "usePop", breeze: "useWhoosh", seeds: "usePop", petals: "useShine", loop: "useWhoosh", gulp: "useGulp",
};

// --- the host: fx.js, the scene and the ground (set by createItemUse; remoteUse plays through it) ----------------------
let host = null;
// bolts and thrown pieces: a small pool, reused
const shots = [];
const boltGeo = new THREE.SphereGeometry(0.13, 10, 8);
const boltMats = new Map();
const boltMat = (c) => boltMats.get(c) ?? (boltMats.set(c, neon(c, 2.2)), boltMats.get(c));
function shot(kind, at, vx, vy, vz, color, piece = null) {
  if (!host) return;
  let s = shots.find((q) => q.life <= 0);
  if (!s) {
    if (shots.length >= 10) return;
    s = { mesh: new THREE.Mesh(boltGeo, boltMat(color)), piece: null, life: 0 };
    s.mesh.frustumCulled = true;
    shots.push(s);
  }
  if (s.piece) s.piece.parent?.remove(s.piece), (s.piece = null);
  s.mesh.material = boltMat(color);
  s.mesh.visible = !piece;
  s.mesh.position.copy(at);
  if (piece) {
    s.piece = piece;
    piece.position.copy(at);
    piece.visible = true;
    host.scene.add(piece);
  }
  host.scene.add(s.mesh);
  Object.assign(s, { kind, vx, vy, vz, color, life: kind === "bolt" ? 0.75 : 2.6, bounces: kind === "bounce" ? 3 : 0, trail: 0, spin: (Math.random() - 0.5) * 12 });
}
function updateShots(dt) {
  if (!host) return;
  for (const s of shots) {
    if (s.life <= 0) continue;
    s.life -= dt;
    const o = s.piece ?? s.mesh, p = o.position;
    if (s.kind !== "bolt") s.vy -= 14 * dt;
    p.x += s.vx * dt;
    p.y += s.vy * dt;
    p.z += s.vz * dt;
    if (s.piece) s.piece.rotation.x += s.spin * dt;
    s.trail -= dt;
    if (s.kind === "bolt" && s.trail <= 0) (s.trail = 0.05), host.fx.sparks(p.x, p.y, p.z, s.color, 2);
    const g = host.ground(p.x, p.z, p.y + 0.5);
    if (p.y <= g + 0.12) {
      p.y = g + 0.12;
      if (s.kind === "bounce" && s.bounces-- > 0) {
        s.vy = Math.abs(s.vy) * 0.55;
        s.vx *= 0.7;
        s.vz *= 0.7;
        host.fx.dust?.(p.x, g, p.z, 3);
        Chip.play("usePop", { at: p, tap: false });
      } else s.life = 0;
    }
    if (s.life <= 0) {
      host.fx.sparks(p.x, p.y + 0.1, p.z, s.color, s.kind === "bolt" ? 16 : 12);
      if (s.kind === "splash") Chip.play("useSplash", { at: p, tap: false });
      s.mesh.visible = false;
      s.mesh.parent?.remove(s.mesh);
      if (s.piece) s.piece.parent?.remove(s.piece), (s.piece = null);
    }
  }
}

// --- the effects, at the move's peak: h the hand's world position, f the way they face, c the piece's colour ----------
const later = []; // { at (s), fn } for effects in steps (a wave's sparkles)
let clock = 0;
const after = (s, fn) => later.length < 24 && later.push({ at: clock + s, fn });
const sp = (x, y, z, c, n) => host.fx.sparks(x, y, z, c, n);
function arcOf(h, f, c, r = 1.0, n = 9, y0 = 0) {
  const a0 = Math.atan2(f.x, f.z);
  for (let i = 0; i < n; i++) {
    const a = a0 + 1.0 - (2.0 * i) / (n - 1);
    sp(h.x + Math.sin(a) * r, h.y + y0 - i * 0.03, h.z + Math.cos(a) * r, c, 2);
  }
}
function front(h, f, d, out = W) {
  return out.set(h.x + f.x * d, h.y, h.z + f.z * d);
}
const FX = {
  slash: (h, f, c) => arcOf(h, f, c),
  whip: (h, f, c) => arcOf(h, f, c, 1.2, 11),
  feathers: (h, f, c) => (arcOf(h, f, "#ffffff", 0.9, 7), sp(h.x + f.x, h.y, h.z + f.z, "#ffd1f0", 10)),
  chop: (h, f, c) => {
    const p = front(h, f, 0.9), g = host.ground(p.x, p.z, h.y);
    host.fx.land(p.x, g, p.z, 0.9);
    sp(p.x, g + 0.2, p.z, c, 10);
  },
  slam: (h, f, c) => {
    const p = front(h, f, 1.0), g = host.ground(p.x, p.z, h.y);
    host.fx.pound(p.x, g, p.z);
    sp(p.x, g + 0.3, p.z, c, 14);
    host.shake?.(0.25);
  },
  rocks: (h, f, c) => (FX.slam(h, f, c), host.fx.dust?.(h.x + f.x, host.ground(h.x + f.x, h.z + f.z, h.y), h.z + f.z, 10)),
  stars: (h, f, c) => (sp(h.x, h.y + 0.4, h.z, c, 10), shot("bolt", V.set(h.x + f.x * 0.4, h.y + 0.35, h.z + f.z * 0.4), f.x * 16, 0.6, f.z * 16, c)),
  zap: (h, f, c) => (sp(h.x + f.x * 0.4, h.y + 0.1, h.z + f.z * 0.4, c, 6), shot("bolt", V.set(h.x + f.x * 0.5, h.y + 0.15, h.z + f.z * 0.5), f.x * 22, 0, f.z * 22, c), after(0.2, () => shot("bolt", V.set(h.x + f.x * 0.5, h.y + 0.15, h.z + f.z * 0.5), f.x * 22, 0, f.z * 22, c))),
  arrow: (h, f, c) => shot("bolt", V.set(h.x + f.x * 0.5, h.y + 0.25, h.z + f.z * 0.5), f.x * 20, 1.5, f.z * 20, c),
  splash: (h, f, c) => {
    for (let i = 0; i < 3; i++) after(i * 0.1, () => host.fx.spray?.(h.x + f.x * 0.6, h.y + 0.1, h.z + f.z * 0.6, f.x * 5, f.z * 5, 6));
    sp(h.x + f.x * 0.8, h.y + 0.1, h.z + f.z * 0.8, c, 8);
  },
  bubbles: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.12, () => sp(h.x + f.x * (0.6 + i * 0.4), h.y + 0.2 + i * 0.1, h.z + f.z * (0.6 + i * 0.4), c, 4));
  },
  snow: (h, f, c) => sp(h.x, h.y + 0.3, h.z, c, 14),
  bounce: (h, f, c) => sp(h.x, h.y + 0.2, h.z, c, 6),
  coins: (h, f, c) => (sp(h.x, h.y + 0.4, h.z, "#ffd23a", 12), after(0.3, () => sp(h.x, h.y + 0.6, h.z, "#fff1c9", 8))),
  kickflip: (h, f, c) => after(0.5, () => host.fx.dust?.(h.x, host.ground(h.x, h.z, h.y), h.z, 6)),
  shine: (h, f, c) => {
    for (let i = 0; i < 3; i++) after(i * 0.16, () => sp(h.x, h.y + 0.7, h.z, i % 2 ? "#ffffff" : c, 8));
  },
  glow: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.16, () => (avatarHand(V), sp(V.x, V.y + 0.45, V.z, c, 6)));
  },
  sparkle: (h, f, c) => {
    for (let i = 0; i < 5; i++) after(i * 0.13, () => (avatarHand(V), sp(V.x, V.y + 0.3, V.z, i % 2 ? "#ffffff" : c, 9)));
  },
  confetti: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.1, () => sp(h.x, h.y + 0.9, h.z, RAINBOW[i % RAINBOW.length], 8));
  },
  hearts: (h, f, c) => (sp(h.x, h.y + 0.7, h.z, "#ff7ae0", 10), after(0.25, () => sp(h.x, h.y + 1.0, h.z, "#ffb0e0", 8))),
  notes: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.16, () => sp(h.x, h.y + 0.5 + i * 0.1, h.z, RAINBOW[i % RAINBOW.length], 7));
  },
  pixels: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.12, () => sp(h.x, h.y + 0.5, h.z, i % 2 ? "#c6f000" : "#ff2bd6", 5));
  },
  flash: (h, f, c) => (sp(h.x, h.y + 0.3, h.z, "#ffffff", 22), host.fx.land(h.x, host.ground(h.x, h.z, h.y), h.z, 0.7)),
  jingle: (h, f, c) => {
    for (let i = 0; i < 3; i++) after(i * 0.12, () => sp(h.x, h.y + 0.4, h.z, "#ffd23a", 6));
  },
  paint: (h, f, c) => {
    for (let i = 0; i < 3; i++) after(i * 0.2, () => sp(h.x + f.x * 0.7, h.y + 0.2, h.z + f.z * 0.7, RAINBOW[i], 9));
  },
  petals: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.15, () => sp(h.x, h.y + 1.1, h.z, i % 2 ? "#ffb0e0" : "#ffffff", 7));
  },
  loop: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.15, () => sp(h.x, h.y + 1.1, h.z, c, 6));
  },
  ring: (h, f, c) => {
    const p = front(h, f, 0.8), g = host.ground(p.x, p.z, h.y);
    host.fx.land(p.x, g, p.z, 1.2);
    sp(p.x, h.y + 0.2, p.z, "#ffffff", 12);
  },
  candy: (h, f, c) => sp(h.x + f.x * 0.4, h.y + 0.3, h.z + f.z * 0.4, RAINBOW[(Math.random() * 5) | 0], 12),
  jelly: (h, f, c) => arcOf(h, f, c, 1.1, 9),
  leaves: (h, f, c) => (host.fx.dust?.(h.x + f.x, host.ground(h.x + f.x, h.z + f.z, h.y), h.z + f.z, 8), sp(h.x + f.x, h.y - 0.3, h.z + f.z, c, 10)),
  chips: (h, f, c) => sp(h.x + f.x * 0.6, h.y, h.z + f.z * 0.6, c, 10),
  pinch: (h, f, c) => sp(h.x + f.x * 0.9, h.y + 0.2, h.z + f.z * 0.9, c, 8),
  breeze: (h, f, c) => host.fx.spray?.(h.x + f.x * 0.4, h.y + 0.5, h.z + f.z * 0.4, f.x * 3, f.z * 3, 8),
  seeds: (h, f, c) => {
    for (let i = 0; i < 4; i++) after(i * 0.12, () => sp(h.x + f.x * 0.4, h.y + 0.1, h.z + f.z * 0.4, c, 5));
  },
};
let avatarHand = (out) => out; // (the hand that's using, now: for effects that follow it through a wave)

/** The thrown copy of a piece (a ball, a balloon, a snowball), made once per piece and reused. */
const throwCopies = new WeakMap();
function throwCopy(obj) {
  let c = throwCopies.get(obj);
  if (!c) {
    c = obj.clone(true);
    c.traverse((o) => (o.castShadow = false));
    throwCopies.set(obj, c);
  }
  c.scale.setScalar(obj.parent ? obj.parent.getWorldScale(V).x : 1); // (its world size: the piece itself is out of the hand by now, scaled to nothing)
  c.quaternion.identity();
  return c;
}

/** Puts out a use's effect from an avatar (yours or another player's) at its peak. */
function peak(avatar, info, yaw, sound = true, at = null) {
  if (!host || !info) return;
  const slot = info.hand === "L" ? "handL" : "hand";
  const node = avatar.attach?.[slot];
  const h = node ? node.getWorldPosition(new THREE.Vector3()) : avatar.root.position.clone().setY(avatar.root.position.y + 1);
  const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
  avatarHand = (out) => (node ? node.getWorldPosition(out) : out.copy(h));
  if (MOVES[info.move] && info.move === "throw") {
    const held = avatar.holding?.(info.hand);
    const obj = held && avatar.hung?.[held.key];
    const kind = info.fx === "bounce" ? "bounce" : info.fx === "splash" ? "splash" : "throw";
    shot(kind, V.set(h.x, h.y + 0.2, h.z), f.x * 9, 4.2, f.z * 9, info.hue, obj ? throwCopy(obj) : null);
  }
  (FX[info.fx] ?? FX.shine)(h, f, info.hue);
  const name = info.move === "sip" ? "useGulp" : SOUND[info.fx];
  if (sound && name) Chip.play(name, at ? { at, tap: false } : undefined);
}

/** Another player's use (entities.js: their animation code turned to 105 or 106). */
export function remoteUse(avatar, hand, root) {
  const info = avatar.use?.(hand);
  if (!info || !host) return;
  host.wait.push({ at: clock + info.peak, avatar, info, root });
}

export function createItemUse({ meta, avatar, player, fx, scene, colliders, shake = null }) {
  makeSounds();
  host = {
    fx,
    scene,
    shake,
    wait: [],
    ground: (x, z, y) => {
      const g = colliders.ground(x, z, y + 0.5, 0.3);
      return g > -Infinity ? g : y - 1.2;
    },
  };
  let cool = 0, codeT = 0, nextHand = "R", nothingT = 0;
  function use(hand = null) {
    if (cool > 0) return null;
    const R = avatar.holding?.("R"), L = avatar.holding?.("L");
    if (!R && !L) {
      if (clock > nothingT) (nothingT = clock + 4), toast("Nothing in your hands: put a hand piece on in the Wardrobe", { ms: 2400 });
      return null;
    }
    // both hands full (and not one piece in both): each press the next hand
    const pick = hand ?? (R && L && R.key !== L.key ? nextHand : R ? "R" : "L");
    nextHand = pick === "R" ? "L" : "R";
    const info = avatar.use(pick);
    if (!info) return null;
    cool = useCooldown(info.move);
    codeT = USE_HOLD;
    player.state.use = useCodeOf(info.hand);
    host.wait.push({ at: clock + info.peak, avatar, info, root: null });
    Chip.play("useWhoosh");
    stat.uses++;
    stat.last = info.move;
    return info;
  }
  const stat = { uses: 0, last: null };
  function update(dt, input = {}, { onFoot = true } = {}) {
    clock += dt;
    cool = Math.max(0, cool - dt);
    if (codeT > 0 && (codeT -= dt) <= 0) player.state.use = 0;
    if (input.useItem) {
      input.useItem = false;
      if (onFoot) use();
    }
    for (let i = host.wait.length - 1; i >= 0; i--) {
      const w = host.wait[i];
      if (clock < w.at) continue;
      host.wait.splice(i, 1);
      peak(w.avatar, w.info, w.root ? w.root.rotation.y : player.yaw, true, w.root);
    }
    for (let i = later.length - 1; i >= 0; i--) if (clock >= later[i].at) later.splice(i, 1)[0].fn();
    updateShots(dt);
  }
  const api = { update, use, stat, get cooling() { return cool; } };
  meta && (meta.itemUse = api);
  return api;
}
