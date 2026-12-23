// The dolphins that come to help (UNIVERSE.md §4 "The sea"): swim far past the shores and a pod swims in and asks
// whether you'd like a hand. Say yes and they swim with you, and you go 3× as fast; say no and they leave you be until
// you've been back near an island. Dismiss them whenever you like, and call them back at any time (the 🐬 on the HUD,
// or Menu → The Sea). Pure: no three.js, no DOM (the tests run it); sea/creatures.js draws the pod, sea/hud.js asks.
//
// Dolphins keep clear of jet skis: they never come to a rider (nor ask a swimmer who's right by a ski, about to get
// back on), and any dolphin near someone riding one, the pod or a wild one, swims off square to the rider's line and
// dives under it (skiDodge). They're animals, not vehicles: nothing a dolphin does can knock a rider off.
//
//   const help = createDolphinHelp({ offers: () => true });
//   const ev = help.step(dt, { swimming, off, ski });  // each frame: the events to show ("come", "ask", "help", "bye", ...)
//   help.accept(); help.decline(); help.dismiss(); help.call();
//   help.speedK                                        // 3 while they help you, else 1
//   skiDodge(dolphin, jetRiders(bumps.all()))           // null, or where to swim to keep clear of the jet skis
import { pin01 as clamp01 } from "../../helpers.js";

export const DOLPHIN = {
  far: 80, // m out from the nearest island: "too far past the shore"
  near: 40, // back within this of an island: they'll offer again next time you swim out
  speedK: 3, // how much faster you swim with them
  arrive: 5, // s for the pod to swim in to you
  wait: 25, // s they wait for an answer before swimming off
  leave: 4, // s to swim off out of sight
  clear: 14, // m: dolphins keep this far from anyone riding a jet ski, and from where the rider will be in `ahead` s
  ahead: 1.5, // s of a rider's way ahead that's theirs too (at 30 m/s, 45 m of sea)
  under: 3.2, // m under the surface a dolphin goes while a jet ski's near: well under its hull, its wake and its jumps
  skiNear: 15, // m: a swimmer this close to a jet ski is about to ride it, so the pod doesn't come and ask
};

/** Whether the 🐬 button shows (sea/hud.js): while you swim, and while the pod's about (to call it back); never on a jet
 * ski (they keep clear of riders, and calling them would take you off it). */
export const showsButton = ({ swimming, riding, near }) => !riding && Boolean(swimming || near);

/** Everyone riding a jet ski now, from bump.js's vehicles (world.js meta.bumps.all()): your own ridden ski and others'. */
export function jetRiders(vehicles, out = []) {
  out.length = 0;
  // (yours: every ski is listed, ridden or not; another rider's is listed only while it's ridden)
  for (const v of vehicles) if (v.kind === "jet" && (v.h.rider || v.moves === false)) out.push(v.h);
  return out;
}

/** How far the nearest jet ski is (ridden or not) from x, z, among bump.js's vehicles: Infinity with none. */
export function skiGap(vehicles, x, z) {
  let g = Infinity;
  for (const v of vehicles) if (v.kind === "jet") g = Math.min(g, Math.hypot(v.h.x - x, v.h.z - z));
  return g;
}

/**
 * Keeping clear of jet skis: where a dolphin at d ({ x, z }) swims to keep away from everyone riding one (riders:
 * [{ x, z, vx, vz }], jetRiders()). null when none of them, nor their way ahead (DOLPHIN.ahead s of it), is within
 * DOLPHIN.clear; else { x, z, near }: a spot square off the nearest rider's line on the side the dolphin's already on
 * (dead ahead: off to the rider's right), DOLPHIN.clear and a little more out from it (from a rider sitting still,
 * straight away from them), and how near the dolphin is (0 at the edge, 1 in the way). It dives too (DOLPHIN.under).
 */
export function skiDodge(d, riders, out = {}) {
  let gap = Infinity, R = null, qx = 0, qz = 0;
  for (const r of riders) {
    const px = (r.vx ?? 0) * DOLPHIN.ahead, pz = (r.vz ?? 0) * DOLPHIN.ahead, L2 = px * px + pz * pz;
    const t = L2 > 1e-6 ? clamp01(((d.x - r.x) * px + (d.z - r.z) * pz) / L2) : 0;
    const x = r.x + px * t, z = r.z + pz * t, g = Math.hypot(d.x - x, d.z - z);
    if (g < gap) (gap = g), (R = r), (qx = x), (qz = z);
  }
  if (!R || gap >= DOLPHIN.clear) return null;
  const vx = R.vx ?? 0, vz = R.vz ?? 0, v = Math.hypot(vx, vz), reach = DOLPHIN.clear + 4;
  let ax, az;
  if (v > 1.5) {
    // square off its line: the rider's right is (fz, -fx); the dolphin goes to whichever side it's on
    const fx = vx / v, fz = vz / v, side = (d.x - R.x) * fz - (d.z - R.z) * fx >= 0 ? 1 : -1;
    (ax = fz * side), (az = -fx * side);
  } else {
    const ox = d.x - R.x, oz = d.z - R.z, o = Math.hypot(ox, oz);
    o > 1e-6 ? ((ax = ox / o), (az = oz / o)) : ((ax = 1), (az = 0));
  }
  out.x = qx + ax * reach;
  out.z = qz + az * reach;
  out.near = 1 - gap / DOLPHIN.clear;
  return out;
}

/** opts.offers(): whether they offer on their own (the Menu's setting; calling them always works). */
export function createDolphinHelp({ offers = () => true } = {}) {
  const h = {
    state: "away", // away | coming | asking | helping | leaving
    t: 0, // s in this state
    called: false, // coming because you called them (they help as soon as they're here, no question)
    done: false, // said no (or dismissed them) this trip: no more offers until you've been back near an island
  };
  const events = [];
  const go = (state, ev, data) => {
    h.state = state;
    h.t = 0;
    if (ev) events.push(data ? { type: ev, ...data } : { type: ev });
  };
  return {
    get state() {
      return h.state;
    },
    /** True while the pod is in the water near you (coming, asking, helping or leaving). */
    get near() {
      return h.state !== "away";
    },
    get helping() {
      return h.state === "helping";
    },
    get asking() {
      return h.state === "asking";
    },
    /** Your swim speed's multiplier now. */
    get speedK() {
      return h.state === "helping" ? DOLPHIN.speedK : 1;
    },
    get declined() {
      return h.done;
    },
    /**
     * Each frame. s.swimming: you're in the water (not on a jet ski); s.off: m out from the nearest island; s.ski: m to
     * the nearest jet ski (skiGap: by one, you're about to ride it, so they don't come and ask). Returns the events.
     */
    step(dt, s) {
      h.t += dt;
      if (s.off < DOLPHIN.near) h.done = false; // back by an island: next trip out, they'll offer again
      switch (h.state) {
        case "away":
          if (s.swimming && s.off > DOLPHIN.far && !h.done && !(s.ski < DOLPHIN.skiNear) && offers()) {
            h.called = false;
            go("coming", "come", { called: false });
          }
          break;
        case "coming":
          if (!s.swimming) go("leaving", "bye", { why: "out" });
          else if (h.t >= DOLPHIN.arrive) h.called ? go("helping", "help", { called: true }) : go("asking", "ask");
          break;
        case "asking":
          if (!s.swimming) go("leaving", "bye", { why: "out" });
          else if (h.t >= DOLPHIN.wait) {
            h.done = true;
            go("leaving", "bye", { why: "timeout" });
          }
          break;
        case "helping":
          if (!s.swimming) go("leaving", "bye", { why: "out" });
          break;
        case "leaving":
          if (h.t >= DOLPHIN.leave) go("away", "gone");
          break;
      }
      return events.splice(0); // (with what accept, decline, dismiss and call did since the last frame)
    },
    /** Yes please: they swim with you. */
    accept() {
      if (h.state !== "asking" && h.state !== "coming") return false;
      go("helping", "help", { called: h.called });
      return true;
    },
    /** No thanks: they swim off, and won't ask again until you've been back near an island (you can still call them). */
    decline() {
      if (h.state !== "asking" && h.state !== "coming") return false;
      h.done = true;
      go("leaving", "bye", { why: "declined" });
      return true;
    },
    /** Off you go, dolphins (they can be called back at any time). */
    dismiss() {
      if (h.state === "away" || h.state === "leaving") return false;
      h.done = true;
      go("leaving", "bye", { why: "dismissed" });
      return true;
    },
    /** Call them (they come and help at once). swimming: you're in the water; they only come to swimmers. */
    call(swimming = true) {
      if (!swimming) return false;
      if (h.state === "helping") return true;
      if (h.state === "asking") return this.accept();
      h.called = true;
      h.done = false;
      if (h.state !== "coming") go("coming", "come", { called: true });
      return true;
    },
  };
}
