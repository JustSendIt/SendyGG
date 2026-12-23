// The 3D world's event bus: the engine says what happened, anything listens.
//
//   const off = bus.on("enterRegion", ({ region, from }) => …);
//   bus.emit("jump", { double: false });
//
// Events the engine emits (payloads in README.md): ready, enterRegion,
// approachPlace, enterPlace, leavePlace, jump, land, pound, respawn, warp,
// interact, pause, resume. Phase 2 adds its own names freely.
const subs = new Map();

export const bus = {
  /** Calls fn(payload) for every `name` until the returned function is called. */
  on(name, fn) {
    if (!subs.has(name)) subs.set(name, new Set());
    subs.get(name).add(fn);
    return () => subs.get(name)?.delete(fn);
  },
  /** Like on(), for the next one only. */
  once(name, fn) {
    const off = bus.on(name, (p) => {
      off();
      fn(p);
    });
    return off;
  },
  emit(name, payload = {}) {
    const set = subs.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (e) {
        console.error(`meta bus "${name}"`, e);
      }
    }
  },
};
