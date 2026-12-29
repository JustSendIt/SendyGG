// The helm of your sloop by hand, in VR (sea.js asks for it there): the ship's wheel before you, and the two halyards that
// come down beside you. Squeeze the wheel's rim, with one hand or both, and turn it. Squeeze a halyard and haul it down:
// more sail, a step with every pull, hand over hand; ease it up and there's less. All of it in the boat's own space, m:
// its deck at y 0.75, its bow at +z, so your right is -x. Pure: game/meta/test/sea-helm.test.mjs.
import { clamp, wrapAngle } from '../../js/helpers.js';

/** Where you stand, and how high the deck is there. */
export const HELM = { z: -1.25, deck: 0.75 };
/** The wheel's hub, its rim (its handles reach a little further), how far it goes round either way, and how far is hard over: rad. */
export const WHEEL = { y: 1.62, z: -0.68, r: 0.31, most: 2.4, hard: 1.4 };
/** A halyard: from the masthead to its cleat (x on your left; the other's across from it), how much of it a step of sail takes, and where its band is at rest. */
export const ROPE = { top: [0, 5.9, 0.9], foot: [0.85, 1.0, -1.15], pull: 0.24, rest: 1.95 };

/** The halyard at a height: side 1 the one on your left, -1 on your right. */
export function ropeAt(y, side, out = {}) {
  const [tx, ty, tz] = ROPE.top, [fx, fy, fz] = ROPE.foot, k = clamp((ty - y) / (ty - fy), 0, 1);
  (out.x = side * (tx + (fx - tx) * k)), (out.y = ty + (fy - ty) * k), (out.z = tz + (fz - tz) * k);
  return out;
}

/**
 * step([{ on, ui, bare, grip, squeeze, x, y, z, buzz }, …])   your hands, each frame
 *   steer   1 (left) … -1 (right) while you have the wheel, else null;   turn   how far round it is, rad, + clockwise as you see it
 *   sail    the steps hauled up (or let down: less than 0) in this one;  has(i)  "wheel" | "left" | "right" | null
 * ease(dt, steer)   nobody has the wheel: it goes where the rudder is
 * at(i, out)        where on it that hand is;   run(i)   how much of a halyard has just gone through it, m
 */
export function createHelm() {
  const H = [0, 1].map(() => ({ has: null, bare: false, a: 0, y: 0, out: 0, run: 0 })), P = {}, SPOKE = Math.PI / 4;
  const S = {
    turn: 0, steer: null, sail: 0,
    has: (i) => H[i].has,
    run: (i) => H[i].run,
    /** A bare hand's pinch is its trigger, too: while it holds something it's no button. */
    get pinched() { return H.some((g) => g.has && g.bare); },
    step(two) {
      let by = 0, n = 0;
      const was = S.turn;
      S.sail = 0;
      two.forEach((h, i) => {
        const g = H[i];
        g.run = 0;
        const tight = h.on && !h.ui && (h.bare ? Number(h.squeeze) : h.grip) > (g.has ? 0.3 : 0.55), y = h.y - WHEEL.y, r = Math.hypot(h.x, y), a = Math.atan2(y, h.x), off = Math.abs(h.z - WHEEL.z);
        const rope = (side, reach) => { ropeAt(h.y, side, P); return h.y > 1.05 && h.y < 3 && Math.hypot(h.x - P.x, h.z - P.z) < reach; };
        // (what a hand has it keeps while you squeeze, however far yours has wandered off it: up to a forearm)
        let has = null;
        if (tight && g.has === 'wheel') has = r < WHEEL.r + 0.35 && off < 0.4 ? 'wheel' : null;
        else if (tight && g.has) has = rope(g.has === 'left' ? 1 : -1, 0.5) ? g.has : null;
        else if (tight && r > WHEEL.r * 0.4 && r < WHEEL.r + 0.16 && off < 0.16) has = 'wheel';
        else if (tight) has = rope(1, 0.17) ? 'left' : rope(-1, 0.17) ? 'right' : null;
        if (has !== g.has) (g.has = has), (g.a = a), (g.y = h.y), (g.out = 0), (g.bare = Boolean(h.bare)), h.buzz?.(has ? 'grab' : 'loose');
        if (has === 'wheel') {
          // (seen from the bow it goes round the other way: up from +x is clockwise to you)
          if (r > 0.05) (by += wrapAngle(a - g.a)), (g.a = a);
          n++;
        } else if (has) {
          (g.run = Math.abs(g.y - h.y)), (g.out += g.y - h.y), (g.y = h.y);
          for (; g.out > ROPE.pull; g.out -= ROPE.pull) S.sail++, h.buzz?.('clip');
          for (; g.out < -ROPE.pull; g.out += ROPE.pull) S.sail--, h.buzz?.('clip', 0.6);
        }
      });
      if (n) (S.turn = clamp(S.turn + by / n, -WHEEL.most, WHEEL.most)), (S.steer = clamp(-S.turn / WHEEL.hard, -1, 1));
      else S.steer = null;
      // (a spoke going by is a tick in the hand that turns it, and hard over is a stop)
      const end = Math.abs(S.turn) === WHEEL.most && Math.abs(was) < WHEEL.most, tick = Math.floor(S.turn / SPOKE) !== Math.floor(was / SPOKE);
      if (n && (end || tick)) two.forEach((h, i) => H[i].has === 'wheel' && h.buzz?.(end ? 'hold' : 'slide', end ? 1 : 2));
      return S;
    },
    ease(dt, steer) {
      if (S.steer == null) S.turn += (-steer * WHEEL.hard - S.turn) * (1 - Math.exp(-5 * dt));
    },
    at(i, out = {}) {
      const g = H[i];
      if (g.has === 'wheel') return (out.x = Math.cos(g.a) * WHEEL.r), (out.y = WHEEL.y + Math.sin(g.a) * WHEEL.r), (out.z = WHEEL.z), out;
      return g.has ? ropeAt(g.y, g.has === 'left' ? 1 : -1, out) : null;
    },
    drop() {
      for (const g of H) (g.has = null), (g.run = 0);
      (S.steer = null), (S.sail = 0);
    },
  };
  return S;
}
