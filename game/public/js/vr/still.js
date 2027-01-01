// What stands still. For every picture three.js works out anew where each of a world's ten thousand things is, and whether
// it's in your view, though all but a few hundred never move: more than a headset's processor has time for. Here the tree
// goes in parts. A part nothing moves in keeps what was worked out and is looked over once in a few pictures; one that moves
// as a whole (a boat) has only its own place worked out; and while a part is out of your view three.js never sees it. Of one
// that stands still for good (a tree, a wall) not even that is asked for every picture: only whether the ball it's in is in
// view, and those balls lie side by side in one row, for a processor that waits longer for its memory than it takes to think.
// Of one that's switched off (the forest you're too far from) it's only asked whether it's on again. And what's left out of
// every camera (a parked bike's fifty parts, while a stand-in of it is shown or nothing at all: meta/stream.js) isn't gone
// through either: that it's back is seen at the next look, or at once where it's near.
// Whatever else moves is worked out in every picture, as ever.
import * as THREE from "three";

const PART = 120; // things in one part, at most
const ROUND = 8; // pictures from one look into a part to the next (half that where it's near, twice where it's far away)
const CALM = 10; // looks without a change before it counts as standing still (twice as many each time that was wrong)
const NEAR = 8, SOON = 30, FAR = 90; // m from your eyes: looked into for every picture … twice as often … half as often
const BIG = 40; // m, half as wide: a field, not a thing at hand
const FEW = 8; // parts side by side: no row of balls for so few
const OFTEN = 4; // times one was wrongly taken to stand still, and it's looked at for every picture from then on
const SAT = 240; // pictures one that goes as a whole has to stay where it is before it counts as standing still
const ROW = 23; // what's kept of each thing, as numbers
const MOVED = 2; // (of one that's off: what it's in has gone somewhere since)

const { updateMatrixWorld: PLAIN, add: ADD } = THREE.Object3D.prototype;
// (whoever wants to hear that something joins something. Three.js's own way to add stays what it is when nobody does)
const ears = new Set();
function adding(...list) {
  for (const hear of ears) hear(this);
  return ADD.apply(this, list);
}
const drawn = (o) => o.isMesh || o.isLine || o.isPoints || o.isSprite;
const left = (o) => o.layers.mask === 0; // (by every camera. What's in it isn't)
/** The ball a thing is drawn in, in its own space, as three.js has it (null: not worked out yet). */
const ballOf = (o) => (o.boundingSphere !== undefined ? o.boundingSphere : o.geometry?.boundingSphere) ?? null;
const marks = (o) => (o.matrixAutoUpdate ? 1 : 0) + (o.castShadow ? 2 : 0) + (o.frustumCulled ? 4 : 0) + (o.matrixWorldAutoUpdate ? 8 : 0);

/** Its place, kept. */
function spot(o, to, j) {
  if (o.matrixAutoUpdate) {
    const { position: a, quaternion: q, scale: s } = o;
    (to[j] = a.x), (to[j + 1] = a.y), (to[j + 2] = a.z), (to[j + 3] = q.x), (to[j + 4] = q.y), (to[j + 5] = q.z), (to[j + 6] = q.w);
    (to[j + 7] = s.x), (to[j + 8] = s.y), (to[j + 9] = s.z);
  } else for (let i = 0, e = o.matrix.elements; i < 16; i++) to[j + i] = e[i];
}
/** All that says whether a thing is as it was: its place, what's in it, how it's drawn, and its ball. */
function tell(o, to, j) {
  spot(o, to, j);
  const b = ballOf(o);
  (to[j + 16] = marks(o)), (to[j + 17] = o.children.length), (to[j + 18] = o.geometry?.id ?? -1);
  (to[j + 19] = b ? b.radius : -2), (to[j + 20] = b ? b.center.x : 0), (to[j + 21] = b ? b.center.y : 0), (to[j + 22] = b ? b.center.z : 0);
}
function same(o, w, j) {
  if (o.matrixAutoUpdate) {
    const { position: a, quaternion: q, scale: s } = o;
    if (w[j] !== a.x || w[j + 1] !== a.y || w[j + 2] !== a.z || w[j + 3] !== q.x || w[j + 4] !== q.y || w[j + 5] !== q.z || w[j + 6] !== q.w || w[j + 7] !== s.x || w[j + 8] !== s.y || w[j + 9] !== s.z) return false;
  } else for (let i = 0, e = o.matrix.elements; i < 16; i++) if (w[j + i] !== e[i]) return false;
  return asMade(o, w, j);
}
/** Whether it's the thing it was, wherever it is: drawn in the same way, with the same shape, in the same ball (one that stands in many places has another ball when there are more of them). */
function asMade(o, w, j) {
  if (w[j + 16] !== marks(o) || w[j + 18] !== (o.geometry?.id ?? -1)) return false;
  const b = ballOf(o);
  return b ? w[j + 19] === b.radius && w[j + 20] === b.center.x && w[j + 21] === b.center.y && w[j + 22] === b.center.z : w[j + 19] === -2;
}
/** Whether it's somewhere else than it was. */
function went(o, w) {
  const { position: a, quaternion: q, scale: s } = o;
  if (!o.matrixAutoUpdate) {
    for (let i = 0, e = o.matrix.elements; i < 16; i++) if (w[i] !== e[i]) return true;
    return false;
  }
  return w[0] !== a.x || w[1] !== a.y || w[2] !== a.z || w[3] !== q.x || w[4] !== q.y || w[5] !== q.z || w[6] !== q.w || w[7] !== s.x || w[8] !== s.y || w[9] !== s.z;
}
/** Its own place, as three.js works it out. */
function put(o) {
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldAutoUpdate) o.parent ? o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix) : o.matrixWorld.copy(o.matrix);
  o.matrixWorldNeedsUpdate = false;
}
/** Whether a place is another than last time. */
function other(at, m) {
  let is = false;
  for (let i = 0; i < 16; i++) if (at[i] !== m[i]) (at[i] = m[i]), (is = true);
  return is;
}

/** fresh(o): something in the tree not seen before. */
export function createStill(fresh = () => {}) {
  const all = new WeakMap(), asked = new WeakSet(), swaps = [], S = new THREE.Sphere(), M = new THREE.Matrix4(), MID = new THREE.Vector2(0.5, 0.5);
  let n = 0, turn = 0, sees = null, eye = null, looks = 0, itself = true;
  const BALL = new Float64Array(4);

  // (what joins a part at rest is in it from the next picture on, not from its next look)
  const joined = (o) => {
    for (let p; o; o = o.parent) if ((p = all.get(o)) && (p.seen === n || sleeps(p))) return void ((p.more = Boolean(p.list)), sleeps(p) && wake(p));
  };
  ears.add(joined), (THREE.Object3D.prototype.add = adding);

  const part = (o) => {
    let p = all.get(o);
    if (!p) all.set(o, (p = { o, at: turn++, every: ROUND, seen: -1, from: null, rests: false, goes: false, stale: false, near: true, roams: false, sat: 0, had: null, asleep: null, dark: null, balls: null, casting: null, host: null, bed: 0, calm: 0, woke: 0, stirs: 0, never: false, more: false, ball: new Float64Array(4), own: new Float64Array(4), world: new Float64Array(16), casts: false, always: false, told: false, list: null, up: null, slot: null, on: null, off: null, was: null, kids: null, kept: null })), take(p);
    return p;
  };
  /** Everything in a part, in the tree's order, and how it is now. */
  function take(p) {
    const list = [], up = [], slot = [], on = [], off = [], out = [];
    const go = (o, u, i, lit) => {
      if (list.length > PART) return;
      const k = list.length;
      list.push(o), up.push(u), slot.push(i), on.push(lit && o.visible), out.push(left(o));
      if (lit && !o.visible) off.push(o);
      for (let j = 0; j < o.children.length; j++) go(o.children[j], k, j, on[k]);
    };
    go(p.o, -1, 0, true);
    p.more = false;
    if (list.length > PART) {
      if (p.o.updateMatrixWorld === PLAIN) return void open(p);
      p.never = true; // (it works its own out, and all of it with that)
    }
    Object.assign(p, { list, up, slot, on, off, out, was: new Float64Array(list.length * ROW) });
    for (let k = 0; k < list.length; k++) tell(list[k], p.was, k * ROW), known(list[k]);
  }
  /** Something not seen before: and what's drawn by where others are says who they are (a body's joints, what a light looks at). */
  function known(o) {
    if (o.isSkinnedMesh) for (const j of o.skeleton?.bones ?? []) asked.add(j);
    if (o.isLight && o.target) asked.add(o.target);
    fresh(o);
  }
  /** Too much for one part, or only some of it moves: what's in it is taken part by part. */
  function open(p) {
    known(p.o);
    Object.assign(p, { list: null, up: null, slot: null, on: null, off: null, out: null, was: null, rests: false, kids: [], kept: [] });
    p.world.fill(NaN);
  }
  /**
   * What in it isn't as it was, which is how it is from here on. → -1: all is; 0: only the whole of it is somewhere else;
   * more: something in it, or what it is itself; -2: other things are in it now, or on.
   */
  function stirred(p) {
    const { list, up, slot, on, out, was } = p;
    let first = -1;
    looks++;
    for (let k = 0, j = 0; k < list.length; k++, j += ROW) {
      const o = list[k];
      if (k && list[up[k]].children[slot[k]] !== o) return -2;
      if (on[k] !== ((k ? on[up[k]] : true) && o.visible) || out[k] !== left(o) || was[j + 17] !== o.children.length) return -2;
      if (same(o, was, j)) continue;
      if (first < 1) first = k || (asMade(o, was, 0) ? 0 : 1); // (another ball: the one it was seen by won't do, wherever it goes)
      tell(o, was, j);
    }
    return first;
  }
  /** Nothing in it has moved for a while: the ball all of it is in, and it rests. (goes: but it does, as a whole.) */
  function settle(p, goes) {
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], balls = [], b = p.own;
    p.casts = p.always = p.told = false;
    M.copy(p.o.matrixWorld).invert(); // (kept in its own space: that's where it stays when it goes)
    if (!M.elements.every(Number.isFinite)) return; // (no size at all, for now)
    for (let k = 0; k < p.list.length; k++) {
      const o = p.list[k];
      if (!o.matrixWorldAutoUpdate) return void (p.never = true); // (it keeps its own place in the world: that can't be told from here)
      if (asked.has(o)) p.told = true;
      if (!p.on[k]) continue;
      if (o.isLight || o.isLOD || o.isLightProbeGrid) p.always = true;
      if (!drawn(o) || p.out[k]) continue;
      if (o.castShadow) p.casts = true;
      if (!o.frustumCulled) {
        p.always = true;
        continue;
      }
      if (o.isSprite) S.center.set(0, 0, 0), (S.radius = Math.SQRT1_2 + MID.distanceTo(o.center));
      else {
        if (!ballOf(o)) (o.boundingSphere !== undefined ? o : o.geometry).computeBoundingSphere(), tell(o, p.was, k * ROW);
        S.copy(ballOf(o));
      }
      if (S.radius < 0) continue; // (nothing in it. One that's no number at all three.js draws always: so does this, below)
      S.applyMatrix4(o.matrixWorld).applyMatrix4(M);
      const { x, y, z } = S.center, r = S.radius;
      balls.push(x, y, z, r);
      (box[0] = Math.min(box[0], x - r)), (box[1] = Math.min(box[1], y - r)), (box[2] = Math.min(box[2], z - r));
      (box[3] = Math.max(box[3], x + r)), (box[4] = Math.max(box[4], y + r)), (box[5] = Math.max(box[5], z + r));
    }
    if (!balls.length) (b[0] = b[1] = b[2] = 0), (b[3] = -1);
    else {
      (b[0] = (box[0] + box[3]) / 2), (b[1] = (box[1] + box[4]) / 2), (b[2] = (box[2] + box[5]) / 2), (b[3] = 0);
      for (let i = 0; i < balls.length; i += 4) b[3] = Math.max(b[3], Math.hypot(balls[i] - b[0], balls[i + 1] - b[1], balls[i + 2] - b[2]) + balls[i + 3]);
      if (!b.every(Number.isFinite)) p.always = true;
    }
    (p.rests = true), (p.goes = goes), (p.stale = false);
    round(p);
  }
  /** Its ball in the world. */
  function round(p) {
    const { own: a, ball: b } = p, m = p.o.matrixWorld.elements, [x, y, z] = a;
    (b[0] = m[0] * x + m[4] * y + m[8] * z + m[12]), (b[1] = m[1] * x + m[5] * y + m[9] * z + m[13]), (b[2] = m[2] * x + m[6] * y + m[10] * z + m[14]);
    // (a little more: leaves and flags move in their shaders)
    b[3] = a[3] < 0 ? -1 : a[3] * p.o.matrixWorld.getMaxScaleOnAxis() * 1.05 + 0.5;
  }
  function close(p) {
    const b = p.ball, x = b[0] - eye.x, y = b[1] - eye.y, z = b[2] - eye.z, off = Math.sqrt(x * x + y * y + z * z) - Math.max(0, b[3]);
    (p.near = off < NEAR && b[3] < BIG), (p.every = off > FAR ? ROUND * 2 : off < SOON ? ROUND / 2 : ROUND);
  }
  const lit = (off) => {
    for (const o of off) if (o.visible) return true;
    return false;
  };

  /** Something in one at rest was switched on or off (or left out by the cameras, or not any more), and that's all: its ball is another one then, and it rests on. */
  function relit(p) {
    const { list, up, on, off, out, goes } = p;
    off.length = 0;
    for (let k = 0; k < list.length; k++) {
      const lit = k ? on[up[k]] : true, o = list[k];
      (on[k] = lit && o.visible), (out[k] = left(o));
      if (lit && !o.visible) off.push(o);
    }
    if (stirred(p) !== -1) return false;
    p.o.updateMatrixWorld(true), (p.rests = false), settle(p, goes);
    return p.rests;
  }

  /** One part, for this picture. Whether three.js is to see it. must: it's looked into now, whenever its turn is. */
  function look(p, moved, on, must = false) {
    const { o } = p, due = must || (n + p.at) % p.every === 0;
    if (p.rests) {
      close(p);
      let k = p.more ? -2 : due || p.near ? stirred(p) : lit(p.off) ? -2 : !p.goes && went(o, p.was) ? 0 : -1;
      if (k === -2 && !p.more && !moved && relit(p)) k = -1;
      if (k === 0 && p.roams && !p.goes) p.goes = true;
      if (p.goes) {
        if (k === 0) k = -1;
        if (!moved && k === -1) {
          put(o);
          if (other(p.world, o.matrixWorld.elements)) (p.stale = true), (p.sat = 0), round(p);
          else if (++p.sat > SAT && !p.stale) (p.goes = false), (p.roams = true), (p.sat = 0), spot(o, p.was, 0);
          const to = on && o.visible && (p.always || (p.ball[3] >= 0 && sees(p.ball, p.casts)));
          // (what's in it goes along when it's drawn, when it's near, when something else is drawn by it, and once in a few
          // pictures for whoever asks)
          if (p.stale && (to || due || p.near || p.told)) o.updateMatrixWorld(true), (p.stale = false);
          return to;
        }
      } else if (!moved && k === -1) {
        return on && o.visible && (p.always || (p.ball[3] >= 0 && sees(p.ball, p.casts)));
      }
      // (what it's in moved with it, or came back: no fault of its own)
      if (!moved || k !== -1) p.woke++;
      (p.rests = false), (p.calm = p.stirs = 0), (p.every = ROUND);
      if (k === -2) take(p);
    } else if (due || p.more) {
      const k = p.more ? -2 : stirred(p);
      if (k === -2) take(p), (p.calm = p.stirs = 0);
      else if (k > 0) (p.calm = 0), p.stirs++;
      else if (k === 0) p.calm < 0 ? p.calm-- : (p.calm = -1); // (below nothing: so many looks at which it had only gone somewhere)
      else p.calm < 0 ? p.calm-- : p.calm++;
      // (only some of a big one moves, and not the whole of it: the rest of it can rest)
      if (p.list && k > 0 && p.stirs > 4 && p.list.length > 16 && o.updateMatrixWorld === PLAIN) open(p);
    }
    if (p.kids) return branch(p, on);
    o.updateMatrixWorld(true);
    if (!p.never && Math.abs(p.calm) >= CALM << Math.min(5, p.woke)) {
      if (p.calm > 0) settle(p, false);
      else if (o.updateMatrixWorld === PLAIN) settle(p, true), other(p.world, o.matrixWorld.elements);
    }
    return on && o.visible;
  }
  // ---- those that have never stirred: a row of balls -------------------------------------------------------------------
  /** Whether a part is left alone for now, but for its ball. */
  const sleeps = (k) => k.host !== null && k.host.kids[k.bed] === k && k.host.asleep[k.bed] > 0;
  /** It's looked at again, as one that was there in the last picture. */
  function wake(k) {
    (k.host.asleep[k.bed] = 0), (k.seen = k.host.seen), (k.from = k.host.o);
  }
  /** All of a part's, one by one again. here: they were there in the last picture. gone: they went along with it (what's off may sleep on, and is put where it is by then as it wakes: MOVED). */
  function rouse(p, here, gone = false) {
    for (let i = 0; i < p.had.length; i++) {
      if (!p.asleep[i]) continue;
      if (gone && p.dark[i]) {
        p.dark[i] = MOVED;
        continue;
      }
      p.asleep[i] = 0;
      if (here && p.dark[i] !== MOVED) (p.kids[i].seen = n - 1), (p.kids[i].from = p.o);
    }
  }
  /** What's in a part now: the same things as in the last picture? */
  function alike(p, list) {
    const { had } = p;
    if (had?.length === list.length) {
      let i = 0;
      while (i < had.length && had[i] === list[i]) i++;
      if (i === had.length) return;
    }
    if (had) rouse(p, true);
    p.had = list.slice();
    if (!p.asleep || p.asleep.length < list.length) (p.asleep = new Uint8Array(list.length * 2)), (p.dark = new Uint8Array(list.length * 2)), (p.casting = new Uint8Array(list.length * 2)), (p.balls = new Float32Array(list.length * 8));
  }

  /** What's too big for one part: its own place as three.js works it out, then all that's in it. */
  function branch(p, on) {
    const { o, world, kids, kept } = p, list = o.children, row = list.length > FEW;
    put(o);
    const moved = other(world, o.matrixWorld.elements), { x: ex, y: ey, z: ez } = eye;
    on = on && o.visible;
    if (row) alike(p, list);
    else if (p.had) rouse(p, true), (p.had = null);
    if (row && moved) rouse(p, true, true);
    const { asleep, dark, balls, casting } = p;
    let m = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i], nap = row ? asleep[i] : 0;
      let k, due = false, placed = false;
      if (nap) {
        // (nap: 4, 8 or 16 pictures from one look at it to the next)
        due = ((n + i) & (nap - 1)) === 0;
        if (dark[i]) {
          if (!due && !c.visible) continue;
          if (dark[i] === MOVED) {
            c.updateMatrixWorld(true), (placed = true); // (off as it is, somebody may ask where it is)
            if (!c.visible && stirred(kids[i]) === -1) {
              dark[i] = 1;
              continue;
            }
          }
        } else if (!due) {
          const x = balls[i * 4], y = balls[i * 4 + 1], z = balls[i * 4 + 2], r = balls[i * 4 + 3];
          if (r >= BIG || (x - ex) ** 2 + (y - ey) ** 2 + (z - ez) ** 2 > (r + NEAR) ** 2) {
            if (on && r >= 0) {
              (BALL[0] = x), (BALL[1] = y), (BALL[2] = z), (BALL[3] = r);
              if (sees(BALL, casting[i] === 1)) kept[m++] = c;
            }
            continue;
          }
        }
        (k = kids[i]), (asleep[i] = 0), (k.seen = n - 1), (k.from = o);
      } else {
        k = kids[i];
        if (k?.o !== c) k = kids[i] = part(c);
      }
      const back = k.seen !== n - 1 || k.from !== o; // (it wasn't here in the last picture: wherever it is now)
      if (back && k.seen >= 0) for (const x of k.list ?? [c]) known(x);
      if (back && k.had) rouse(k, false);
      (k.seen = n), (k.from = o);
      if (k.kids ? branch(k, on) : look(k, (moved && !placed) || back, on, due)) kept[m++] = c;
      if (row && k.rests && !k.goes && k.woke < OFTEN && !k.told && !k.more && (k.off.length ? k.off[0] === c : !k.near && !k.always)) {
        const b = k.ball;
        (k.host = p), (k.bed = i), (asleep[i] = k.every), (dark[i] = k.off.length ? 1 : 0), (casting[i] = k.casts ? 1 : 0);
        // (rounded up: a little more than it is, never less)
        (balls[i * 4] = b[0]), (balls[i * 4 + 1] = b[1]), (balls[i * 4 + 2] = b[2]), (balls[i * 4 + 3] = b[3] < 0 ? -1 : b[3] + 0.01);
      }
    }
    kids.length = list.length;
    kept.length = m;
    if (on && m < list.length) swaps.push(o, list, m), (o.children = kept);
    return on;
  }

  return {
    /**
     * Before a picture: where everything in the scene is, and out of the tree with what needn't be drawn.
     * see([x, y, z, r], casts): whether that ball is in view, or its shadow; at: your eyes.
     */
    before(scene, see, at) {
      n++, (sees = see), (eye = at), (looks = 0);
      const p = part(scene);
      if (!p.kids) open(p);
      branch(p, true);
      (itself = scene.matrixWorldAutoUpdate), (scene.matrixWorldAutoUpdate = false); // (three.js needn't: it's done)
      swaps.push(scene, null, 0);
    },
    /** After it: the tree as the game has it. */
    after() {
      for (let i = swaps.length - 3; i >= 0; i -= 3) {
        const o = swaps[i], list = swaps[i + 1], now = o.children;
        if (!list) {
          o.matrixWorldAutoUpdate = itself;
          continue;
        }
        o.children = list;
        if (now.length === swaps[i + 2]) continue;
        // (something joined or left while the picture was drawn: so it does)
        for (let k = list.length; k--; ) if (list[k].parent !== o) list.splice(k, 1);
        for (const c of now) if (c.parent === o && !list.includes(c)) list.push(c);
      }
      swaps.length = 0;
    },
    /** VR is over. */
    stop() {
      ears.delete(joined);
      if (!ears.size && THREE.Object3D.prototype.add === adding) THREE.Object3D.prototype.add = ADD;
    },
    /** For the tests: how a thing's part is taken. */
    of: (o) => all.get(o),
    get looks() {
      return looks;
    },
  };
}
