// What stands parked rests (public/js/meta/parked.js): looked at now and then only, and at once when something happens to it.
import test from "node:test";
import assert from "node:assert/strict";
import { CALM, EVERY, createParked } from "../../public/js/meta/parked.js";

const sled = () => ({ h: { x: 1, y: 2, z: 3, yaw: 0.5, vx: 0, vy: 0, vz: 0, air: false } });
/** So many pictures of a park. → how often each was gone through. */
function pictures(lot, park, n, { idle = () => true, each = () => {} } = {}) {
  const seen = park.map(() => 0);
  for (let i = 0; i < n; i++) {
    lot.next(), each(i);
    park.forEach((k, j) => {
      if (lot.rests(k)) return;
      seen[j]++, lot.seen(k, idle(k));
    });
  }
  return seen;
}

test("one that hasn't stirred is gone through once in a while, each in a picture of its own", () => {
  const lot = createParked(), park = Array.from({ length: 8 }, sled);
  assert.deepEqual(pictures(lot, park, CALM + 1), park.map(() => CALM + 1), "every picture, till it's sure to be at rest");
  assert.deepEqual(pictures(lot, park, EVERY * 5), park.map(() => 5));
  const at = [];
  pictures(lot, park, EVERY, { idle: () => (at.push(at.length), true) });
  assert.equal(at.length, park.length);
  // (never all of them in one picture)
  let most = 0;
  for (let i = 0; i < EVERY; i++) most = Math.max(most, pictures(lot, park, 1).reduce((a, b) => a + b));
  assert.equal(most, 1);
});

test("pushed, moved or let go of, it's looked at in that very picture, and in every one till it's calm again", () => {
  for (const stir of [(h) => (h.vx = 0.4), (h) => (h.vz = -2), (h) => (h.vy = 1), (h) => (h.air = true), (h) => (h.x += 0.01), (h) => (h.y -= 0.2), (h) => (h.yaw += 0.1)]) {
    const lot = createParked(), k = sled();
    pictures(lot, [k], CALM + 7);
    stir(k.h);
    assert.deepEqual(pictures(lot, [k], 1), [1], String(stir));
    Object.assign(k.h, { vx: 0, vy: 0, vz: 0, air: false });
    const [n] = pictures(lot, [k], CALM);
    assert.ok(n >= CALM - 1, `${stir}: ${n} of ${CALM}`);
  }
});

test("one with something left to do never rests", () => {
  const lot = createParked(), k = sled();
  assert.deepEqual(pictures(lot, [k], CALM * 3, { idle: () => false }), [CALM * 3]);
});
