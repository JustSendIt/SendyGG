// Walking in a skate park (off the board): the park's surfaces as the Universe's colliders see them. Pure maths over a
// built park (park.js buildPark), no three.js. On foot you stand on the floor, the decks, the boxes and the bowl's
// bottom; a slope too steep to walk, or a drop or a face higher than a step, is a wall that holds you back (as the
// land's blocked ground does: land/ground-core.js hookColliders, whose shape this follows). The board doesn't use
// this: skate/physics.js rides the same surfaces itself.
//
//   hookPark(colliders, park, { below })   below: (x, z) → the flat ground round the park where the colliders have
//                                          none (the land: 0 everywhere); left out, the colliders' own (an island's)
//   blockedAt(park, x, z)                  is the 1 m cell round (x, z) a wall to someone on foot?

const STEEP = 0.62; // a surface whose up is less than this (about 52° and more) can't be walked up
const LEDGE = 0.7; // m: a face higher than this between neighbours in a cell is a wall
const AROUND = [0.45, 0, -0.45, 0, 0, 0.45, 0, -0.45];

/** Is the 1 m cell (cx, cz) a wall to someone on foot (too steep, or a face in it)? Cached per park. */
export function blockedAt(park, x, z) {
  const cx = Math.floor(x), cz = Math.floor(z);
  const memo = (park._walls ??= new Map());
  const k = cx * 100003 + cz;
  let v = memo.get(k);
  if (v !== undefined) return v;
  const mx = cx + 0.5, mz = cz + 0.5, o = {};
  const s = park.surface(mx, mz, o);
  v = s.ny < STEEP;
  if (!v) for (let i = 0; i < 8 && !v; i += 2) if (Math.abs(park.heightAt(mx + AROUND[i], mz + AROUND[i + 1]) - s.h) > LEDGE) v = true;
  if (memo.size > 200000) memo.clear();
  memo.set(k, v);
  return v;
}

/**
 * The park's ground in the colliders: ground() answers the park's surface inside its bounds (the bowl below the
 * land's own ground too), push() holds you out of wall cells (unless you're already in one: a body left on a ramp's
 * face by a bail walks off it), ray() stops the camera at the park's surfaces. Returns off().
 */
export function hookPark(c, park, { below = null } = {}) {
  const ground0 = c.ground, push0 = c.push, ray0 = c.ray;
  const inPark = (x, z) => park.inside(x, z);
  c.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const b = ground0(x, z, footY, step, roofs);
    if (!inPark(x, z)) return below ? Math.max(b, below(x, z)) : b;
    const h = park.heightAt(x, z);
    // the park over the land's own ground (the bowl below it too); a colliders' deck or roof higher still keeps its answer
    return b > h + 0.05 && b > 0.05 ? b : h;
  };
  c.push = (pos, r, footY, headY, step = 0.55) => {
    let hit = push0(pos, r, footY, headY, step);
    if (!inPark(pos.x, pos.z) || blockedAt(park, pos.x, pos.z)) return hit;
    const here = park.heightAt(pos.x, pos.z);
    if (footY > here + 3.2) return hit; // (in the air over it: a jump passes)
    const x0 = Math.floor(pos.x - r), x1 = Math.floor(pos.x + r), z0 = Math.floor(pos.z - r), z1 = Math.floor(pos.z + r);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      if (!inPark(cx + 0.5, cz + 0.5) || !blockedAt(park, cx + 0.5, cz + 0.5)) continue;
      const qx = Math.max(cx, Math.min(pos.x, cx + 1)), qz = Math.max(cz, Math.min(pos.z, cz + 1));
      const dx = pos.x - qx, dz = pos.z - qz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2);
      if (d > 1e-6) (pos.x = qx + (dx / d) * r), (pos.z = qz + (dz / d) * r);
      hit = true;
    }
    return hit;
  };
  c.ray = (o, d, maxT) => {
    const best = ray0(o, d, maxT), end = Math.min(best, maxT);
    for (let t = 0.5; t < end; t += 0.5) {
      const x = o.x + d.x * t, z = o.z + d.z * t;
      if (inPark(x, z) && o.y + d.y * t < park.heightAt(x, z) + 0.4) return Math.max(0.3, t - 0.5);
    }
    return best;
  };
  return () => {
    c.ground = ground0;
    c.push = push0;
    c.ray = ray0;
  };
}
