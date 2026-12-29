// What stands parked. Fifty sleds, bikes, quads and boats have nothing to do until somebody takes one or runs into it, yet
// each was set down on its ground anew in every picture. One that hasn't stirred for a while is only gone through now and
// then (its ground may have come in since), and at once when it has been moved or pushed.
//
//   const lot = createParked();
//   lot.next();                                       a new picture
//   for (const k of sleds) {
//     if (k !== ride && lot.rests(k)) continue;       k.h: { x, y, z, yaw, vx, vy, vz, air }
//     …                                               (what's done for one)
//     lot.seen(k, idle);                              idle: it has nothing left to do (nobody's on it, no flame, it's where it belongs)
//   }
export const EVERY = 40; // pictures from one look at one that rests to the next
export const CALM = 90; // pictures it has to have done nothing before it counts as resting (its bars have swung back by then)

export function createParked() {
  let n = 0, row = 0;
  const same = (h, w) => h.x === w.x && h.y === w.y && h.z === w.z && h.yaw === w.yaw && !h.vx && !h.vy && !h.vz && !h.air;
  return {
    next: () => void n++,
    rests: (k) => k.lay !== undefined && k.lay.n >= CALM && (n + k.lay.at) % EVERY !== 0 && same(k.h, k.lay),
    seen(k, idle) {
      const { h } = k, w = (k.lay ??= { at: row++, n: 0, x: NaN, y: NaN, z: NaN, yaw: NaN });
      w.n = idle && same(h, w) ? w.n + 1 : 0;
      (w.x = h.x), (w.y = h.y), (w.z = h.z), (w.yaw = h.yaw);
    },
  };
}
