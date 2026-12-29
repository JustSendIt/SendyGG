// "Press E to …": anything in the world can register an interaction (a door, a
// warp ring, an NPC, a save crystal). Each frame the nearest one in reach (and
// roughly in front of you) becomes current; the HUD shows its prompt, E / the
// Act button / gamepad X runs it.
//
// On a ride, E is always its way off (an entry with leave: true, or leave() true): nothing nearby takes E from it.
// What you can do from the ride (fromRide: true, or fromRide() true: e.g. a lift's loading spot) is the second slot, `alt`: F, the touch
// F button or gamepad LB runs it. Anything else waits until you're off.
//
//   const off = interact.add({ id: "door:amm", at: {x, y, z}, radius: 3, verb: "Enter", label: "Riverside Market",
//                              onInteract: () => …, enabled: () => true, priority: 0 });
export function createInteract(bus) {
  const list = new Set();
  let current = null, alt = null;
  return {
    add(it) {
      const entry = { radius: 2.8, priority: 0, verb: "Use", key: "E", ...it };
      list.add(entry);
      return () => {
        list.delete(entry);
        if (current === entry) current = null;
        if (alt === entry) alt = null;
      };
    },
    /** Picks the current interaction for a player at pos facing yaw. */
    update(pos, yaw) {
      let best = null, bs = Infinity, off = null, os = Infinity, from = null, fs = Infinity;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      for (const it of list) {
        // (most stand still, far away: that's seen before asking whether they have something for you now)
        const here = typeof it.at === "function" ? null : it.at;
        if (here && (Math.abs(here.x - pos.x) > it.radius || Math.abs(here.z - pos.z) > it.radius)) continue;
        if (it.enabled && !it.enabled()) continue;
        const at = here ?? it.at();
        const dx = at.x - pos.x, dz = at.z - pos.z, dy = (at.y ?? pos.y) - pos.y;
        const d = Math.hypot(dx, dz);
        if (d > it.radius || Math.abs(dy) > 3) continue;
        // facing it helps; being right on it always counts
        const facing = d < 0.9 ? 1 : (dx * fx + dz * fz) / d;
        const score = d - facing * 0.8 - it.priority;
        if (typeof it.leave === "function" ? it.leave() : it.leave) {
          if (score < os) (os = score), (off = it);
          continue;
        }
        if (score < bs) (bs = score), (best = it);
        if ((typeof it.fromRide === "function" ? it.fromRide() : it.fromRide) && score < fs) (fs = score), (from = it);
      }
      current = off ?? best;
      alt = off ? from : null;
      return current;
    },
    /** The second slot: what's here from the ride you're on (F), or null. */
    get alt() {
      return alt;
    },
    get current() {
      return current;
    },
    /** Runs the current interaction (E pressed). Returns true if there was one. */
    trigger() {
      if (!current) return false;
      const it = current;
      bus.emit("interact", { id: it.id });
      it.onInteract?.();
      return true;
    },
    /** Runs the second slot (F pressed). Returns true if there was one. */
    triggerAlt() {
      if (!alt) return false;
      const it = alt;
      bus.emit("interact", { id: it.id, alt: true });
      it.onInteract?.();
      return true;
    },
    clear() {
      list.clear();
      current = alt = null;
    },
  };
}
