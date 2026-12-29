// Your gun in your own two hands, in VR (Send Royale and the Arenas): the second hand on the fore-end steadies it, the old
// magazine comes out, a new one goes in off your belt, the slide or the bolt comes back, and a hard swing hits whoever's in
// front of you. The buttons do all of it too. How long a reload takes at least is the match server's (arsenal.js), as ever:
// your hands start it as the old one comes out, and the gun's ready when both are done. Pure but for three.js's vectors
// (royale-gunhands.test.mjs).
//
//   const H = createGunHands();
//   H.step(dt, main, off, head, { id, spots, p, q, mag, reserve, busy, can }) → R, each frame
//     main, off, head: vr/motion.js's · spots: spotsOf(id, recipe) · p, q: the gun's grip and turn in the world, its model's
//     frame (+z ahead, +y up, +x its left) · mag: rounds in it · reserve: rounds you carry · busy: the server's still reloading
//     R.dir      the way it points while the other hand steadies it (a unit vector), or null
//     R.steady   0 … 1
//     R.took     the other hand is on the gun, or hasn't let go since: its squeeze is no button
//     R.near     … or right at it
//     R.state    "in" | "out" | "new" (one in your hand) | "rack" (in, the slide still to pull)
//     R.holds    the other hand has a magazine (null | "old" | "new")
//     R.slide    m the slide's back
//     R.ready    it can shoot, for all your hands have to do with it
//     R.say      this frame: [] of "out" "drop" "take" "in" "back" "done" "reload" (tell the server) | { hit: dir, v }
//   H.skip()     a button reloads it: your hands have nothing left to do
import * as THREE from "three";

export const HANDS = {
  reach: 0.15, let: 0.3, // m from the fore-end your hand takes it at, and may stray to before it slips off
  mag: 0.12, pull: 0.06, seat: 0.085, // m from the magazine; how far down it's out; how near the well a new one goes in
  rack: 0.11, back: 0.045, // m from the slide; how far back it's pulled
  belt: [0.42, 1.05, 0.45], // m under your eyes, from … to, and out from your middle: where a new one is
  swing: 3.4, again: 0.6, // m/s the gun's end goes to be a blow; s between two
};
const LOOSE = { shotgun: "shell", launcher: "round" }; // (loaded by the round, not a magazine)

/** Where a gun is held, loaded and pulled back, in its own frame. */
export function spotsOf(gun, R) {
  const long = gun.cls !== "pistol", end = R.muzzle[2], loose = !R.mag, y = R.muzzle[1];
  return {
    long, loose, end, racks: !loose || gun.cls === "shotgun", what: R.mag ? "magazine" : LOOSE[gun.cls] ?? "round",
    fore: long ? [0, y - 0.03, Math.min(end - 0.05, Math.max(0.2, end * 0.55))] : [0, -0.03, 0.01],
    mag: R.mag ? R.mag.mid : [0, y - 0.045, 0.1],
    well: R.mag ? R.mag.top : [0, y - 0.045, 0.1],
    // (a pistol's slide from over it; a pump by its own fore-end; the rest by the bolt's handle, on the right)
    rack: !long ? [0, y + 0.012, -0.02] : gun.cls === "shotgun" ? [0, y - 0.03, 0.36] : [-0.03, y + 0.012, 0.0],
  };
}

const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

export function createGunHands() {
  const R = { dir: null, steady: 0, took: false, near: false, state: "in", holds: null, slide: 0, ready: true, say: [] };
  const dir = new THREE.Vector3(), from = new THREE.Vector3();
  let id = null, kept = false, empty = false, on = null, was = false, cool = 0; // on: what the other hand has: "fore" | "mag" | "rack" | "new"
  const reset = () => ((R.state = "in"), (R.holds = null), (R.slide = 0), (on = on === "fore" ? on : null), (empty = false));
  /** The other hand, in the gun's own frame. */
  const local = (h, G, out) => out.copy(h.p).sub(G.p).applyQuaternion(q.copy(G.q).invert());
  const gap = (p, s) => Math.hypot(p.x - s[0], p.y - s[1], p.z - s[2]);
  return {
    R,
    skip: reset,
    step(dt, main, off, head, G) {
      R.say.length = 0;
      cool = Math.max(0, cool - dt);
      if (G.id !== id) (id = G.id), reset(), (on = null);
      if (!G.id || !G.can || !main.on || !off.on) {
        if (!G.can || !G.id) reset();
        (on = null), (kept &&= off.squeeze), (R.took = kept), (R.near = false), (R.steady = Math.max(0, R.steady - dt * 8)), (R.dir = null), (R.holds = null), (was = off.squeeze);
        if (R.state === "new") R.state = "out";
        R.ready = R.state === "in";
        return R;
      }
      const S = G.spots, p = local(off, G, v), press = off.squeeze && !was, open = !off.squeeze && was;
      was = off.squeeze;
      R.near = near(p, S) < HANDS.reach || gap(p, S.mag) < HANDS.mag * 1.5 || gap(p, S.rack) < HANDS.rack;
      if (press && !on) {
        const down = head.p.y - off.p.y, out = Math.hypot(off.p.x - head.p.x, off.p.z - head.p.z), belt = down > HANDS.belt[0] && down < HANDS.belt[1] && out < HANDS.belt[2];
        const want = G.reserve > 0 && !G.busy;
        if (R.state === "rack" && gap(p, S.rack) < HANDS.rack) (on = "rack"), from.copy(p);
        else if (R.state === "in" && !S.loose && want && G.mag < G.full && gap(p, S.mag) < HANDS.mag && gap(p, S.mag) <= near(p, S)) (on = "mag"), from.copy(p);
        else if (belt && (R.state === "out" || (S.loose && R.state === "in" && want && G.mag < G.full))) {
          if (R.state === "in") (empty = G.mag <= 0), R.say.push("reload");
          (on = "new"), (R.state = "new"), (R.holds = "new"), R.say.push("take");
        } else if (near(p, S) < HANDS.reach) on = "fore";
      }
      if (on === "mag") {
        const gone = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
        if (R.state === "in" && gone > HANDS.pull) (R.state = "out"), (R.holds = "old"), (empty = G.mag <= 0), R.say.push("out", "reload");
      }
      if (on === "new" && gap(p, S.well) < HANDS.seat) {
        (on = null), (R.holds = null), (empty &&= S.racks), (R.state = empty ? "rack" : "in"), R.say.push("in");
        if (!empty) R.say.push("done");
      }
      if (on === "rack") {
        R.slide = Math.max(0, Math.min(HANDS.back + 0.015, from.z - p.z));
        if (R.slide >= HANDS.back && empty) (empty = false), R.say.push("back");
      } else R.slide = Math.max(0, R.slide - dt * 1.2);
      if (open || !off.squeeze) {
        if (on === "mag" && R.holds) (R.holds = null), R.say.push("drop");
        if (on === "new") (R.state = "out"), (R.holds = null), R.say.push("drop");
        if (on === "rack" && !empty) (R.state = "in"), R.say.push("done");
        on = null;
      }
      if (on === "fore" && near(p, S) > HANDS.let) on = null;
      // steadied: the gun looks from one hand to the other (its fore-end lies in your palm, a little under the barrel)
      kept = off.squeeze && (kept || Boolean(on)); // (what it squeezed is in, or slipped off: the same squeeze is no button till it's let go)
      R.took = Boolean(on) || kept;
      R.steady = Math.max(0, Math.min(1, R.steady + (on === "fore" ? dt / 0.1 : -dt / 0.12)));
      R.dir = null;
      if (S.long && on === "fore") {
        a.copy(off.p).addScaledVector(b.copy(UP).applyQuaternion(G.q), -S.fore[1] + 0.02).sub(G.p);
        if (a.lengthSq() > 0.01) R.dir = dir.copy(b.set(0, 0, 1).applyQuaternion(G.q)).lerp(a.normalize(), R.steady).normalize();
      }
      R.ready = R.state === "in";
      // a blow: the gun's end swung hard, both hands or one
      a.set(0, 0, S.long ? S.end * 0.7 : 0.12).applyQuaternion(G.q).add(G.p);
      main.velocityAt(a, b);
      const pace = b.length();
      if (cool <= 0 && main.trigger < 0.3 && pace > HANDS.swing) (cool = HANDS.again), R.say.push({ hit: b.clone().divideScalar(pace), v: pace });
      return R;
    },
  };
  /** m from the fore-end, anywhere along it (a pistol: from its grip, both hands round it). */
  function near(p, S) {
    if (!S.long) return gap(p, S.fore);
    const z = Math.max(0.14, Math.min(S.end + 0.02, p.z));
    return Math.hypot(p.x, p.y - S.fore[1], p.z - z);
  }
}
