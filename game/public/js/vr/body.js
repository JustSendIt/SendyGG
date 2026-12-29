// What your body does on a board, on skis or on a sled in VR, read from your head and your hands in the room alone:
//   lean over to a side      you carve that way, whether you face ahead or stand sideways on your board
//   crouch                   a tuck; come up out of it fast and you jump
//   bob up and down          you pump a wave
//   sweep an arm back        a pole's push, a paddle, a foot's shove
//   a closed hand by your feet   it has hold of your board
// Where you stand is found by itself: upright is no lean, wherever in the room you've got to, sitting or standing. Pure.
import * as THREE from "three";

const NECK = new THREE.Vector3(0, -0.1, 0.1); // m, from between your eyes to where your head turns (so looking round is no lean)
const REST = 0.5, SAT = 8; // s between two springs; s that low till it's how you sit
const V = new THREE.Vector3(), G = new THREE.Vector3(), EU = new THREE.Euler(0, 0, 0, "YXZ");
const pin = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
/** 0 up to `from`, 1 at `to`, and the same the other way. */
const soft = (x, from, to) => Math.sign(x) * pin((Math.abs(x) - from) / (to - from));
const near = (dt, s) => 1 - Math.exp(-dt / s);

export function createBody() {
  let set = false, homeX = 0, homeZ = 0, tall = 0, level = 0, y = 0, vy = 0, deep = 0, deepT = 9, sat = 0, rest = 0, springT = 9, shoveT = 9, shoveRest = 0, bob = 0, calm = 9;
  const last = [null, null], was = new THREE.Vector3(), drive = [0, 0];
  const out = {
    steer: 0, // −1 left … 1 right
    fore: 0, // −1 back … 1 forward, the way you go
    low: 0, // how deep you crouch
    bob: 0, // how hard you go up and down
    push: 0, // how hard your arms sweep back
    rush: 0, // …and how much harder than a push needs: a sprint
    reach: 0, // a closed hand down by your feet: 1 on your right, −1 on your left
    /** You've just come up out of a crouch, fast: true once. */
    sprung: () => springT < 0.2 && ((springT = 9), true),
    /** …and for `s` after it. */
    risen: (s = 0.35) => rest > 0 && REST - rest < s,
    /** An arm has just swept back past you: true once. */
    shoved: () => shoveT < 0.2 && ((shoveT = 9), true),
    /**
     * On skis, a snowboard, skates or a sled: added to an input as meta/ski/ride.js takes it, by that ride's own state s.
     * You lean to carve, on a rail to keep your balance, and to spin in the air. Slower than `slow` m/s your arms push you
     * on (at any speed where that's how it goes: `arms`), and faster a crouch is the `tuck`, a lean back the brake; up out of
     * the crouch fast is the hop. In the air a hand down by your feet has hold of them, and nothing tips you over: a flip
     * is the stick's.
     */
    skis(inp, s, slow, arms = false, tuck = true) {
      const v = Math.hypot(s.vx ?? 0, s.vz ?? 0), fast = v > slow, on = s.onSnow !== false;
      inp.steer = pin(inp.steer + out.steer, -1, 1);
      if (on && inp.fwd > -0.2) inp.fwd = pin(Math.max(inp.fwd, fast && !arms ? 0 : out.push, fast && tuck ? out.low : 0));
      if (on && !s.rail && v > 1 && calm > 0.5 && inp.fwd < 0.2 && out.fore < -0.4) inp.fwd = out.fore; // (up from a push at your poles is no lean back)
      inp.jump = out.sprung() || inp.jump;
      if (!on && out.reach) inp.grab = true;
      return inp;
    },
  };
  const still = () => (out.steer = out.fore = out.low = out.bob = out.push = out.rush = out.reach = bob = 0);
  return {
    out,
    /** Somewhere new, another board: how you stand now is upright. */
    reset() {
      (set = false), (rest = shoveRest = 0), (springT = shoveT = 9), (last[0] = last[1] = null), still();
    },
    /** head { p, q }; hands: two of { on, p, trigger, grip }; ahead: { x, z }, the way you go, in the room (a unit), or null. */
    update(dt, head, hands, ahead) {
      if (!ahead || !(dt > 0)) return ahead ? out : (this.reset(), out);
      V.copy(NECK).applyQuaternion(head.q).add(head.p);
      const rx = -ahead.z, rz = ahead.x; // (to the right of where you go)
      const roll = -EU.setFromQuaternion(head.q, "YXZ").z;
      G.set(0, 0, -1).applyQuaternion(head.q);
      const flat = Math.hypot(G.x, G.z) || 1, tip = (roll * (G.x * ahead.x + G.z * ahead.z)) / flat; // (your head tipped over while you look aside is no lean)
      if (!set) (set = true), (homeX = V.x), (homeZ = V.z), (tall = y = V.y), (level = pin(tip, -0.1, 0.1)), (vy = deep = bob = sat = 0), (deepT = 9), was.copy(V);
      const dx = V.x - homeX, dz = V.z - homeZ, side = dx * rx + dz * rz, fore = dx * ahead.x + dz * ahead.z, over = tip - level;
      out.steer += (pin(soft(side, 0.035, 0.21) + soft(over, 0.07, 0.55), -1, 1) - out.steer) * near(dt, 0.045);
      out.fore += (soft(fore, 0.05, 0.2) - out.fore) * near(dt, 0.06);
      // where you stand: upright, it's soon under you; leant over it stays, for as long as a turn may last
      const upright = Math.abs(over) < 0.07 || over * side < 0;
      const s = side * near(dt, Math.abs(side) < 0.04 ? 1 : upright ? 3.5 : 25), f = fore * near(dt, Math.abs(fore) < 0.04 ? 1 : 8);
      (homeX += rx * s + ahead.x * f), (homeZ += rz * s + ahead.z * f);
      if (Math.abs(over) < 0.12) level = pin(level + over * near(dt, 10), -0.1, 0.1);
      // up and down
      vy += ((V.y - y) / dt - vy) * near(dt, 0.03);
      y = V.y;
      sat = tall - y > (sat > SAT ? 0.03 : 0.42) ? sat + dt : 0; // (that low for that long: you've sat down)
      if (Math.abs(vy) < 0.15) tall += (y - tall) * near(dt, y > tall ? 0.5 : sat > SAT ? 1.5 : 300); // (a hop is over before it counts; a long tuck is still a tuck at its end)
      const down = tall - y;
      out.low = soft(Math.max(0, down), 0.07, 0.27);
      deepT += dt;
      if (down >= deep || deepT > 0.45) (deep = Math.max(0, down)), (deepT = 0);
      (rest = Math.max(0, rest - dt)), (springT += dt);
      if (vy > 0.85 && deep > 0.09 && rest <= 0) (springT = 0), (rest = REST), (deep = 0);
      bob += (Math.abs(vy) - bob) * near(dt, 0.35);
      out.bob = soft(bob, 0.1, 0.42);
      // your arms
      let most = 0, hard = 0;
      (out.reach = 0), (shoveT += dt), (shoveRest = Math.max(0, shoveRest - dt));
      for (let i = 0; i < 2; i++) {
        const h = hands[i], w = last[i];
        if (!h?.on) {
          (last[i] = null), (drive[i] = 0);
          continue;
        }
        if (w) {
          // (against your body's own going: a lean back is no push)
          const back = -((h.p.x - w.x - V.x + was.x) * ahead.x + (h.p.z - w.z - V.z + was.z) * ahead.z) / dt;
          drive[i] += ((V.y - h.p.y > 0.12 && back < 16 ? back : 0) - drive[i]) * near(dt, 0.03);
          w.copy(h.p);
        } else (last[i] = new THREE.Vector3().copy(h.p)), (drive[i] = 0);
        most = Math.max(most, soft(Math.max(0, drive[i]), 0.6, 2.2)), (hard = Math.max(hard, soft(Math.max(0, drive[i]), 2, 3.2)));
        if (h.p.y < tall * 0.36 && Math.max(h.trigger ?? 0, h.grip ?? 0) > 0.5) out.reach = (h.p.x - V.x) * rx + (h.p.z - V.z) * rz < 0 ? -1 : 1;
      }
      was.copy(V);
      calm = most > 0.2 ? 0 : calm + dt;
      if (most > 0.35 && shoveRest <= 0) (shoveT = 0), (shoveRest = 0.55);
      out.push = Math.max(out.push * Math.exp(-dt / 0.3), most);
      if (out.push < 0.02) out.push = 0;
      if ((out.rush = Math.max(out.rush * Math.exp(-dt / 0.5), hard)) < 0.02) out.rush = 0;
      return out;
    },
  };
}
