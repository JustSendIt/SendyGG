// The fans beside you in the stands. The Colosseum's crowd is drawn light, to be seen from across the sand; up among
// them, the ones round the camera are finer Sendlings, the nearest finest of all, and anyone who would stand in your
// view (between the camera and you, or right on top of either) makes room.
//
//   const N = createNeighbors(stands, { low, phone });
//   N.fan([x, y, z, ry, s, colors], cheers, [[folk, index], …])     each fan, with every place it's drawn from afar
//   N.update(dt, eye, me)      a few times a second it looks again (me: your feet; nobody's near from down on the sand)
import { createFolk } from "../folk.js";
import { CENTER, SAND } from "./rules.js";

const LENS = 2.4, ROOM = 1.15; // m: nobody inside LENS of the camera or ROOM of the line to you

export function createNeighbors(stands, { low = false, phone = false } = {}) {
  const RINGS = low ? [["near", phone ? 18 : 30]] : [["full", 14], ["near", 44], ["crowd", 130]], NEAR = low ? 9.5 : 21, fans = [], now = new Map(), dirty = new Set();
  // (the very nearest in full, then the rest: a ring each, standing and cheering)
  const close = RINGS.flatMap(([detail, cap], r) => ["stand", "cheer"].map((pose, c) => { const f = createFolk({ cap, pose, detail, bob: 0.12, name: "colosseum-neighbors", moving: true }); (f.count = 0), stands.add(f.group); return { f, cap, c, r, n: 0 }; }));
  let wait = 0, any = false;
  const show = (i, on) => { const F = fans[i], [x, y, z, a, s] = F.at; for (const [f, j] of F.from) f.put(j, x, y, z, a, on ? s : 0), dirty.add(f); };
  /** What a fan is to this view: 0 far (or none of its business), 1 near, 2 in the way. */
  function kind([x, y, z, , s], eye, me) {
    const cy = y + 0.9 * s, ex = x - eye.x, ey = cy - eye.y, ez = z - eye.z, d = Math.hypot(ex, ey, ez);
    if (d > NEAR + 4) return 0;
    const lx = me.x - eye.x, ly = me.y + 0.9 - eye.y, lz = me.z - eye.z, L = lx * lx + ly * ly + lz * lz || 1, k = Math.max(0, Math.min(1, (ex * lx + ey * ly + ez * lz) / L));
    if (d < LENS || Math.hypot(ex - lx * k, ey - ly * k, ez - lz * k) < ROOM) return 2;
    return d < NEAR ? 1 : 0;
  }
  function look(eye, me) {
    const was = new Map(now), pick = [];
    now.clear();
    if (me) for (let i = 0; i < fans.length; i++) {
      const p = fans[i].at;
      if (Math.abs(p[0] - eye.x) > NEAR + 4 || Math.abs(p[2] - eye.z) > NEAR + 4) continue;
      const k = kind(p, eye, me);
      if (k === 2) now.set(i, 2);
      else if (k === 1) pick.push([Math.hypot(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z), i]);
    }
    for (const o of close) o.n = 0;
    for (const [, i] of pick.sort((a, b) => a[0] - b[0])) {
      const F = fans[i], o = close.find((q) => q.c === F.cheer && q.n < q.cap);
      if (!o) continue;
      now.set(i, 1 + (o.r + 1) / 10); // (which ring too: a fan who moves from one to the other is a change)
      o.f.put(o.n, ...F.at.slice(0, 5)), o.f.colors(o.n++, F.at[5]);
    }
    let same = was.size === now.size;
    if (same) for (const [i, k] of now) if (was.get(i) !== k) { same = false; break; }
    if (same) return;
    for (const i of was.keys()) if (!now.has(i)) show(i, true);
    for (const i of now.keys()) if (!was.has(i)) show(i, false);
    for (const f of dirty) f.flush();
    dirty.clear();
    for (const o of close) (o.f.count = o.n), o.f.flush();
    any = now.size > 0;
  }
  return {
    fan: (at, cheer, from) => fans.push({ at, cheer: cheer ? 1 : 0, from }),
    update(dt, eye, me) {
      if ((wait -= dt) > 0) return;
      wait = 0.12;
      const up = me && me.y > 2 && ((me.x - CENTER.x) / SAND.a) ** 2 + ((me.z - CENTER.z) / SAND.b) ** 2 > 0.98;
      if (up || any) look(eye, up ? me : null), (any = up && now.size > 0);
    },
    tick: (t, k) => close.forEach((o) => o.f.tick(t, k)),
    get count() { return close.reduce((n, o) => n + o.f.count, 0); },
    dispose: () => close.forEach((o) => o.f.dispose()),
  };
}
