// The ride to Send Royale's island, inside the ship: the glass hall under the rocket (gondola.js) with everyone still
// aboard stood along its rail, the engines' hum in the floor, the ship's slow sway, the lens that looks down through the
// glass past your shoulder, and the way out: the hatch slides open over the island, and you hop through it.
//
//   const cabin = createCabin({ meta, rocket, low });   rocket: craft3d.js buildRocket()
//   cabin.place(yaw, first, out)   where the lens hangs (meta.cam.deck asks), in the world
//   cabin.feet                     where you stand, in the ship's own frame (hop: on your way out)
//   cabin.sway(t, reduced)         → [pitch, roll] of the ship now
//   cabin.hop()                    out you go; cabin.step(dt) → true the moment you're clear of the ship
//   cabin.crew([{ pid, tint }])    who's still aboard besides you
//   cabin.update(dt, t, { aboard, over, d, reduced })   d: m from you to the ship
import * as THREE from "three";
import { smooth } from "../../helpers.js";
import { createAvatar } from "../avatar.js";
import { createNoiseLoop } from "../peak/reentry.js";
import { Chip } from "../sounds.js";
import { G, wide } from "./gondola.js";
import { haptic } from "./haptics.js";

const HOP = { up: 4, g: 24, over: 0.3, out: 0.62 }; // m/s, m/s², s over to the hatch, s till you're clear of the floor
const LEAVE = 0.75, DOOR = { x: 0, z: G.back + 0.4 }; // s one of the others takes to the hatch and out; those behind you go by the ship's door (never across your view)

// the hatch: a chime of two, the bolts, the air rushing in; the hop: the wind taking you
Chip.define("royaleHatch", (c, o) => {
  Chip.voice(c, o, { type: "sine", f0: 659, f1: 659, d: 0.32, g: 0.05 });
  Chip.voice(c, o, { type: "sine", f0: 988, f1: 988, at: 0.16, d: 0.5, g: 0.05 });
  Chip.voice(c, o, { type: "triangle", f0: 120, f1: 64, at: 0.05, d: 0.2, g: 0.09 });
  Chip.noise(c, o, { at: 0.08, d: 1.1, g: 0.03, hp: 1200 });
});
Chip.define("royaleHop", (c, o) => {
  Chip.voice(c, o, { type: "sine", f0: 150, f1: 300, d: 0.16, g: 0.06 });
  Chip.noise(c, o, { at: 0.2, d: 0.7, g: 0.06, hp: 500 });
});

/** Held inside the glass: a point in the ship's frame, `in_` m off it (its nose is half an oval). */
export function inHall(p, in_ = 0.35) {
  p.y = Math.min(G.top - 0.4, p.y);
  const w = Math.max(0.5, wide(Math.max(0, p.y - G.floor), in_)), n = G.tip[0] - G.nose - in_;
  p.z = Math.max(G.back + 0.6, p.z);
  if (p.z <= G.nose) p.x = Math.max(-w, Math.min(w, p.x));
  else {
    const q = Math.hypot(p.x / w, (p.z - G.nose) / n);
    if (q > 1) (p.x /= q), (p.z = G.nose + (p.z - G.nose) / q);
  }
  return p;
}

export function createCabin({ meta, rocket, low = false }) {
  const feet = new THREE.Vector3(), lens = new THREE.Vector3(), near = new THREE.Vector3(), hum = createNoiseLoop();
  const spots = low ? G.crew.filter((_, i) => i % 2 === 0) : G.crew, riders = spots.map((at) => ({ at, pid: null, who: null, gone: -1, wait: 0 }));
  let hopT = -1, open = 0, was = false, made = 0;
  const cabin = {
    feet,
    get hopping() { return hopT >= 0; },
    get open() { return open; },
    /** Aboard again: at the glass, the hatch shut. */
    board() {
      hopT = -1;
      feet.set(G.you.x, G.floor, G.you.z);
    },
    sway: (t, reduced) => (reduced ? [0, 0] : [0.009 * Math.sin(t * 0.43) + 0.003 * Math.sin(t * 1.7), 0.014 * Math.sin(t * 0.31 + 1) + 0.004 * Math.sin(t * 1.3)]),
    place(yaw, first, out) {
      const a = yaw - rocket.rotation.y, s = Math.sin(a), c = Math.cos(a), tall = meta.engine.camera.aspect < 0.9;
      if (first) return rocket.localToWorld(out.set(feet.x - s * 0.12, feet.y + 1.5, feet.z - c * 0.12));
      // over your head and to the side, so what's under the glass is in plain view and you're in the corner of it
      const back = tall ? 2.6 : 2.4, side = tall ? 0.95 : 2.5, up = tall ? 3.9 : 3.6;
      inHall(lens.set(G.you.x + s * back + c * side, G.floor + up, G.you.z + c * back - s * side));
      if (hopT >= 0) lens.lerp(near.set(feet.x + s * 1.7, feet.y + 1, feet.z + c * 1.7), smooth(0.06, 0.5, hopT));
      return rocket.localToWorld(out.copy(lens));
    },
    hop() {
      if (hopT >= 0) return;
      hopT = 0;
      Chip.play("royaleHop", {});
      haptic("land", 1, true);
    },
    step(dt) {
      if (hopT < 0) return false;
      hopT += dt; // (real time: a slow page hops as fast)
      const k = Math.min(1, hopT / HOP.over);
      feet.x = G.you.x + (G.hatch.x - G.you.x) * k;
      feet.z = G.you.z + (G.hatch.z - G.you.z) * k;
      feet.y = G.floor + HOP.up * hopT - (HOP.g / 2) * hopT * hopT;
      return hopT >= HOP.out;
    },
    crew(list) {
      const here = new Set(riders.map((r) => r.pid)), left = new Set(list.map((q) => q.pid));
      const next = list.filter((q) => !here.has(q.pid));
      for (const r of riders) {
        if (r.pid && !left.has(r.pid) && r.gone < 0) r.gone = 0; // (they jumped: off to the hatch)
        if (r.pid || r.wait > 0 || !next.length) continue;
        if (!r.who) {
          if (performance.now() - made < 120) continue; // (one at a time: no long frame)
          made = performance.now();
          const q = next[0];
          r.who = createAvatar({ colors: { primary: q.tint, secondary: "#14170f", accent: "#14170f" }, shadows: false });
          rocket.add(r.who.root);
        } else r.who.setTints?.({ primary: next[0].tint, secondary: "#14170f", accent: "#14170f" });
        r.pid = next.shift().pid;
        r.gone = -1;
        r.who.root.visible = true;
        r.who.root.position.set(r.at[0], G.floor, r.at[1]);
        r.who.root.rotation.set(0, r.at[2], 0);
      }
    },
    update(dt, t, { aboard = false, over = false, d = 0, reduced = false } = {}) {
      open = Math.max(0, Math.min(1, open + (over ? dt / 0.9 : -dt / 0.6)));
      if (over !== was && (was = over) && aboard) Chip.play("royaleHatch", {}), haptic("step", 1, true);
      rocket.userData.hatch(reduced ? Number(open > 0) : open, reduced ? 0 : t);
      const rush = aboard ? 0 : Math.exp(-d / 70);
      hum.set(aboard ? 0.12 + 0.14 * open : 0.5 * rush, aboard ? 150 + 520 * open : 500 + 1500 * rush);
      const seen = aboard || d < 260;
      for (const r of riders) {
        if (r.wait > 0) r.wait -= dt;
        if (!r.who || !r.pid) continue;
        r.who.root.visible = seen && (!aboard || Math.hypot(r.at[0] - lens.x, r.at[1] - lens.z) > 1.7); // (nobody's back fills your view)
        const o = r.who.root, m = r.who.motion;
        if (r.gone >= 0) {
          const k = Math.min(1, (r.gone += dt) / LEAVE), aft = r.at[1] < 0, to = aft ? DOOR : G.hatch, run = Math.min(1, k / (aft ? 1 : 0.7)), dx = to.x - r.at[0], dz = to.z - r.at[1];
          o.position.set(r.at[0] + dx * run, G.floor + (aft || k < 0.7 ? 0 : 1.4 * (k - 0.7) - 60 * (k - 0.7) ** 2), r.at[1] + dz * run);
          o.rotation.y = Math.atan2(dx, dz);
          m.speed = aft || k < 0.7 ? 7 : 0, m.run = m.grounded = aft || k < 0.7;
          if (k >= 1) (r.pid = null), (r.gone = -1), (r.wait = 1.2 + Math.random() * 2), (o.visible = false), (m.speed = 0), (m.run = false), (m.grounded = true);
        } else o.rotation.y = r.at[2] + (reduced ? 0 : 0.22 * Math.sin(t * 0.23 + r.at[1]));
        if (seen) r.who.update(dt, t, reduced);
      }
    },
    dispose() {
      hum.stop();
      for (const r of riders) if (r.who) r.who.root.removeFromParent(), r.who.dispose?.();
    },
  };
  cabin.board();
  return cabin;
}
