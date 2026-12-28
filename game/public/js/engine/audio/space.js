// 3D sound: every sound with a place in the world is heard from there, all the way round (owner, 2026-12-01: "full 360
// responsive audio … noises sound like they come from where you are", and "no clicking … when users are moving
// around"). The listener is ours: it rides the camera (its facing, its position pulled to within a few metres of your
// head, so the third-person camera hears the world from where you are), and each sound's bearing from it, worked out
// here every frame, sets the sound's gains into a ring of eight still HRTF speakers round a still Web Audio listener
// (equal power between the two either side of it, times the inverse distance law). Nothing in the ring ever moves:
// Chrome's HRTF panner breaks the waveform whenever a panner or the listener moves, however smoothly it is ramped
// (game/tools/click-steps.js measures it), and gains glide. Low graphics quality (or a browser without HRTF) hears an
// equal-power ring instead (crossfaded, the HRTF ring then unplugged), with a sound behind you muffled for front and
// back. Every sound's route opens and closes with a short fade: nothing is ever cut. Sounds are pooled (24 at most,
// live sounds and running emitters together): one past its hearing range never plays, and when the pool is full a
// nearer sound takes the farthest one's place (that one fades out). With 3D sound off (Settings → Sound) a world
// sound is still quieter with distance and culled past its range, but centred.
//
// The math is pure (Node-tested: game/meta/test/space.test.mjs); createSpace() is the live pool, owned by sfx.js
// (its context and SFX volume):
//
//   Space.listen(camera, head)            every frame (world.js, golf): the camera's world matrix and your head
//   Space.out(at, { ref, range, secs })   a one-shot's destination: connect its voices here (null: out of hearing)
//   const e = Space.emitter({ ref, range }); e.move(at) every frame → audible?; connect to e.input; e.stop()
//   Space.set(on)  Space.lite(on)  Space.stats()
//
// `at`: { x, y, z } (copied), a three.js Object3D (followed while the sound lasts) or a function returning { x, y, z }.

import { seeing } from "../../vr/see.js";
export const HEAR = {
  ref: 4, // m: full loudness inside this (a sound's own `ref` scales it: a car is loud from further off)
  rolloff: 1.1, // the inverse law's rolloff
  max: 140, // m: nothing is heard past this
  floor: 0.02, // a sound's default range: where the law drops it under this
  near: 3, // m: the ears are never further than this from your head
  cap: 24, // panners alive at once
  secs: 1.5, // a one-shot's panner is held this long unless it says
};

/** The PannerNode's "inverse" law: 1 inside ref, ref / (ref + rolloff·(d − ref)) past it; 0 past the range. */
export function distGain(d, { ref = HEAR.ref, rolloff = HEAR.rolloff, range = rangeOf(ref, rolloff) } = {}) {
  if (!(d <= range)) return 0;
  return ref / (ref + rolloff * (Math.max(d, ref) - ref));
}

/** How far a sound carries: where the law drops it under HEAR.floor (never past HEAR.max). */
export function rangeOf(ref = HEAR.ref, rolloff = HEAR.rolloff) {
  return Math.min(HEAR.max, ref + (ref / HEAR.floor - ref) / Math.max(1e-6, rolloff));
}

/**
 * The listener from a camera's world matrix (three.js `matrixWorld.elements`, column-major) and your head: facing the
 * camera's −Z, its up the camera's +Y, at the camera pulled to within `near` m of the head (first person: the camera).
 */
export function listenerPose(e, head = null, near = HEAR.near, out = {}) {
  let x = e[12], y = e[13], z = e[14];
  if (head) {
    const dx = x - head.x, dy = y - head.y, dz = z - head.z, d = Math.hypot(dx, dy, dz);
    if (d > near) {
      const k = near / d;
      (x = head.x + dx * k), (y = head.y + dy * k), (z = head.z + dz * k);
    }
  }
  const fl = Math.hypot(e[8], e[9], e[10]) || 1, ul = Math.hypot(e[4], e[5], e[6]) || 1;
  out.x = x;
  out.y = y;
  out.z = z;
  out.fx = -e[8] / fl;
  out.fy = -e[9] / fl;
  out.fz = -e[10] / fl;
  out.ux = e[4] / ul;
  out.uy = e[5] / ul;
  out.uz = e[6] / ul;
  return out;
}

/** Where a source sits for a listener pose: its distance, and how far right (−1 left … 1 right) and ahead it is. */
export function bearing(L, p) {
  const vx = p.x - L.x, vy = p.y - L.y, vz = p.z - L.z, d = Math.hypot(vx, vy, vz);
  if (d < 1e-6) return { d: 0, right: 0, ahead: 0 };
  // right = forward × up
  const rx = L.fy * L.uz - L.fz * L.uy, ry = L.fz * L.ux - L.fx * L.uz, rz = L.fx * L.uy - L.fy * L.ux;
  return { d, right: (vx * rx + vy * ry + vz * rz) / d, ahead: (vx * L.fx + vy * L.fy + vz * L.fz) / d };
}

/** The equal-power pan law's gains (left, right) for a bearing's `right` (−1 … 1), as the PannerNode's equalpower. */
export function equalPower(right) {
  const a = ((Math.max(-1, Math.min(1, right)) + 1) / 2) * (Math.PI / 2);
  return { l: Math.cos(a), r: Math.sin(a) };
}

/**
 * The pool's choice for a new sound `d` m away: a free slot (a one-shot past its time), a new one under the cap,
 * else the farthest one-shot further than this sound (stolen). null: drop it (every slot nearer, or pinned).
 * slots: [{ until, d, pin }]
 */
export function pickSlot(slots, now, d, cap = HEAR.cap) {
  for (let i = 0; i < slots.length; i++) if (!slots[i].pin && slots[i].until <= now) return { i, steal: false };
  if (slots.length < cap) return { i: slots.length, steal: false };
  let best = -1, far = d;
  for (let i = 0; i < slots.length; i++) if (!slots[i].pin && slots[i].d > far) (far = slots[i].d), (best = i);
  return best < 0 ? null : { i: best, steal: true };
}

/** A sound's place now: { x, y, z } as given, an Object3D's world position, or a function's answer (into `v`). */
export const whereOf = (at, v = { x: 0, y: 0, z: 0 }) => {
  if (!at) return null;
  if (typeof at === "function") return at(v) ?? null;
  if (at.isObject3D) {
    const m = at.matrixWorld.elements;
    return Object.assign(v, { x: m[12], y: m[13], z: m[14] });
  }
  return at;
};
const live = (at) => typeof at === "function" || !!at?.isObject3D;

/** The ring: this many still virtual speakers round a still listener (0 ahead, clockwise to the right). */
export const RING = 8;
/** A sound's share of each virtual speaker for its bearing: equal power between the two either side of it. */
export function ringGains(b, n = RING, out = new Array(n).fill(0)) {
  out.fill(0);
  const step = (2 * Math.PI) / n;
  const x = (((Math.atan2(b.right, b.ahead) / step) % n) + n) % n;
  const i = Math.floor(x), f = x - i;
  out[i % n] = Math.cos((f * Math.PI) / 2);
  out[(i + 1) % n] = Math.sin((f * Math.PI) / 2);
  return out;
}

/** The live pool: core() → { ctx, out } (the context and the SFX bus) or null before the first press. */
export function createSpace(core, { on = true } = {}) {
  const L = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0, set: false };
  const slots = []; // { v: voice, until, d, pin, follow } — one per sound playing, HEAR.cap at most
  const emitters = new Set();
  let enabled = on, lite = false, hrtf = true, ring = null;
  const tmp = { x: 0, y: 0, z: 0 };
  const spatial = () => hrtf && !lite; // the HRTF ring heard (else the equal-power ring and the behind-muffle)

  const put = (param, v, t, tau = 0.03) => (param ? param.setTargetAtTime(v, t, tau) : null);
  const jump = (param, v, t) => (param.cancelScheduledValues?.(t), param.setValueAtTime ? param.setValueAtTime(v, t) : (param.value = v));

  // The ring: at each of RING directions one HRTF panner and one equal-power panner, 1 m off a listener that never
  // moves, each ring behind its own gain (crossfaded when the quality changes). Nothing in it ever moves, so Chrome's
  // HRTF never switches filters under a sound (a moving HRTF panner breaks the waveform at any speed, however its
  // position is ramped: game/tools/click-steps.js). Sounds move by their gains into the ring instead.
  function ringOf(ctx, out) {
    if (ring && ring.ctx === ctx) return ring;
    if (ring) slots.length = 0; // (a new context: the old voices went with the old one)
    const mk = (model) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(out);
      const ins = [];
      for (let i = 0; i < RING; i++) {
        const a = (i * 2 * Math.PI) / RING, p = ctx.createPanner();
        try {
          p.panningModel = model;
        } catch {}
        if (model === "HRTF" && p.panningModel !== "HRTF") hrtf = false; // (a browser without HRTF: equal power)
        p.distanceModel = "inverse";
        p.refDistance = 1;
        p.rolloffFactor = 0; // (the distance law is the voices' own)
        if (p.positionX) (p.positionX.value = Math.sin(a)), (p.positionY.value = 0), (p.positionZ.value = -Math.cos(a));
        else p.setPosition(Math.sin(a), 0, -Math.cos(a));
        p.connect(g);
        ins.push(p);
      }
      return { g, ins, on: true };
    };
    const H = mk("HRTF"), E = mk("equalpower");
    const bus = H.ins.map((h, i) => {
      const b = ctx.createGain();
      b.connect(h);
      b.connect(E.ins[i]);
      return b;
    });
    ring = { ctx, H, E, bus };
    mix(ctx, true);
    return ring;
  }
  // which ring is heard; the unheard HRTF ring is unplugged once faded (low quality saves its convolutions)
  let unplug = null;
  function mix(ctx, now = false) {
    if (!ring) return;
    const t = ctx.currentTime, h = spatial() ? 1 : 0;
    clearTimeout(unplug);
    if (h && !ring.H.on) ring.bus.forEach((b, i) => b.connect(ring.H.ins[i])), (ring.H.on = true);
    (now ? jump : put)(ring.H.g.gain, h, t, 0.05);
    (now ? jump : put)(ring.E.g.gain, 1 - h, t, 0.05);
    if (!h && ring.H.on)
      unplug = setTimeout(() => {
        if (spatial() || !ring) return;
        ring.bus.forEach((b, i) => {
          try {
            b.disconnect(ring.H.ins[i]);
          } catch {}
        });
        ring.H.on = false;
      }, 600);
  }

  // A voice: the route one sound takes into the ring. A door that opens and closes with a fade (no sound is ever cut),
  // the behind-muffle (equal power only), and its gain into each speaker: the distance law × its share of the ring.
  function voiceOf(ctx, out, o) {
    const r = ringOf(ctx, out);
    const door = ctx.createGain();
    door.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 20000;
    lp.Q.value = 0.5;
    door.connect(lp);
    const g = r.bus.map((b) => {
      const x = ctx.createGain();
      x.gain.value = 0;
      lp.connect(x);
      x.connect(b);
      return x;
    });
    return { door, lp, g, last: new Float32Array(RING).fill(-1), lpf: 20000, q: { x: 0, y: 0, z: 0 }, ref: o.ref, rolloff: o.rolloff, range: o.range };
  }
  const shares = new Array(RING).fill(0);
  /** Points a voice at q: its gains into the ring (glided, or set before its door opens), and the muffle. */
  function aim(v, q, t, snap = false) {
    (v.q.x = q.x), (v.q.y = q.y), (v.q.z = q.z);
    const b = bearing(L, q), dg = distGain(b.d, v);
    ringGains(b, RING, shares);
    for (let i = 0; i < RING; i++) {
      const want = dg * shares[i];
      if (!snap && Math.abs(want - v.last[i]) < 1e-3) continue;
      (snap ? jump : put)(v.g[i].gain, want, t);
      v.last[i] = want;
    }
    const f = spatial() ? 20000 : 20000 * Math.pow(2, -2.5 * Math.max(0, -b.ahead));
    if (snap || Math.abs(f - v.lpf) > v.lpf * 0.01) (snap ? jump : put)(v.lp.frequency, f, t, 0.05), (v.lpf = f);
  }
  const open = (v, ctx) => v.door.gain.setTargetAtTime(1, ctx.currentTime, 0.012);
  /** Closes a voice: its door fades to silence (8 time constants), then it lets go of the ring. */
  function retire(v, ctx, then = null) {
    if (!v) return;
    try {
      v.door.gain.cancelScheduledValues?.(ctx.currentTime);
      v.door.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
    } catch {}
    setTimeout(() => {
      try {
        v.door.disconnect();
        v.lp.disconnect();
        v.g.forEach((x) => x.disconnect());
      } catch {}
      if (then) then();
    }, 150);
  }
  /** A gain that opens from silence straight to the bus (3D sound off: centred). */
  function door(ctx, to) {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(1, ctx.currentTime, 0.012);
    g.connect(to);
    return g;
  }
  const dist = (q) => (L.set ? Math.hypot(q.x - L.x, q.y - L.y, q.z - L.z) : 0);
  // a slot for a sound `d` m off (pinned for an emitter), or null; its old voice (if any) fades out on its own
  function take(ctx, d, pin) {
    const pick = pickSlot(slots, ctx.currentTime, d);
    if (!pick) return null;
    let s = slots[pick.i];
    if (!s) slots.push((s = { v: null, until: 0, d: 0, pin: false, follow: null }));
    if (s.v) retire(s.v, ctx);
    s.v = null;
    s.pin = pin;
    s.d = d;
    return s;
  }

  const api = {
    HEAR,
    get on() {
      return enabled;
    },
    /** Settings → Sound "3D sound": off, world sounds are centred (still quieter with distance). */
    set(v) {
      enabled = !!v;
      for (const e of emitters) e.reroute();
    },
    /** Equal-power panning (the low graphics quality: the HRTF ring is crossfaded out and unplugged). */
    lite(v) {
      v = !!v;
      if (v === lite) return;
      lite = v;
      const c = core();
      if (c && ring && ring.ctx === c.ctx) mix(c.ctx);
      for (const s of slots) if (s.v) s.v.lpf = -1; // (their muffle follows on the next frame)
    },
    get panning() {
      return enabled ? (spatial() ? "HRTF" : "equalpower") : "off";
    },
    /** The ears: the camera's matrixWorld (an Object3D or its elements) and your head ({ x, y, z }), every frame. */
    listen(camera, head = null) {
      camera = seeing(camera); // (in VR the ears are your own head's)
      const e = camera?.matrixWorld?.elements ?? camera;
      if (!e) return;
      listenerPose(e, head, HEAR.near, L);
      L.set = true;
      const c = core();
      if (!c || !ring || ring.ctx !== c.ctx) return;
      const t = c.ctx.currentTime;
      for (const s of slots) {
        if (!s.v) continue;
        // a one-shot that's had its time closes (faded) and lets go of the ring
        if (!s.pin && s.until + 0.5 <= t) {
          retire(s.v, c.ctx);
          s.v = null;
          continue;
        }
        const q = s.follow ? whereOf(s.follow, tmp) : s.v.q;
        if (q) aim(s.v, q, t), (s.d = dist(q));
      }
      for (const em of emitters) em.tick();
    },
    /** The listener pose now (tests, the playtest). */
    pose: () => ({ ...L }),
    /** How far a world point is from the ears. */
    distance: (q) => dist(q),
    /**
     * A one-shot's destination at `at`: { ref (m at full loudness), rolloff, range (m, default where it fades out),
     * secs (how long it plays), gain }. null when it's out of hearing or the pool has no room for it.
     */
    out(at, o = {}) {
      const c = core();
      if (!c) return null;
      const ctx = c.ctx;
      const q = whereOf(at, { x: 0, y: 0, z: 0 });
      if (!q || !L.set) return c.out; // (no ears yet, on a page that never set them: as ever, centred)
      const ref = o.ref ?? HEAR.ref, rolloff = o.rolloff ?? HEAR.rolloff, range = o.range ?? rangeOf(ref, rolloff);
      const d = dist(q);
      if (d > range) return null;
      const input = ctx.createGain();
      input.gain.value = o.gain ?? 1;
      if (!enabled) {
        // centred: the law's loudness by hand; the route fades out (never a cut) once the sound has had its time
        input.gain.value *= distGain(d, { ref, rolloff, range });
        const route = door(ctx, c.out);
        input.connect(route);
        setTimeout(() => retire({ door: route, lp: route, g: [] }, ctx), ((o.secs ?? HEAR.secs) + 1) * 1000);
        return input;
      }
      ringOf(ctx, c.out);
      const s = take(ctx, d, false);
      if (!s) return null;
      s.v = voiceOf(ctx, c.out, { ref, rolloff, range });
      aim(s.v, q, ctx.currentTime, true);
      open(s.v, ctx);
      s.until = ctx.currentTime + (o.secs ?? HEAR.secs);
      s.follow = live(at) ? at : null;
      input.connect(s.v.door);
      return input;
    },
    /**
     * A running sound with a place (an engine, a crowd, the surf): connect its voices to `.input`, call move(at) every
     * frame (true while it's in hearing: stop or skip expensive work when false), stop() when it ends.
     */
    emitter(o = {}) {
      const ref = o.ref ?? HEAR.ref, rolloff = o.rolloff ?? HEAR.rolloff, range = o.range ?? rangeOf(ref, rolloff);
      const c0 = core();
      if (!c0) return null;
      const ctx = c0.ctx;
      const input = ctx.createGain();
      let slot = null, plain = null, at = null, audible = false, dead = false;
      const q = { x: 0, y: 0, z: 0 };
      const em = {
        input,
        get audible() {
          return audible;
        },
        reroute() {
          release();
          em.tick();
        },
        tick() {
          if (dead || !at || !L.set) return;
          const p = whereOf(at, q);
          if (!p) return;
          const d = dist(p);
          if (d > range) return release();
          if (!enabled) {
            if (!plain) (plain = door(ctx, c0.out)), (plain.gain.value = 0), input.connect(plain);
            plain.gain.setTargetAtTime(distGain(d, { ref, rolloff, range }), ctx.currentTime, 0.05);
            audible = true;
            return;
          }
          if (!slot) {
            ringOf(ctx, c0.out);
            slot = take(ctx, d, true);
            if (!slot) return; // (the pool is all nearer sounds: wait)
            slot.v = voiceOf(ctx, c0.out, { ref, rolloff, range });
            slot.follow = null;
            aim(slot.v, p, ctx.currentTime, true);
            open(slot.v, ctx); // it comes into hearing from silence
            input.connect(slot.v.door);
          } else aim(slot.v, p, ctx.currentTime);
          slot.d = d;
          audible = true;
        },
        /** Moves it (a point, an Object3D or a function); true while it's in hearing. */
        move(p) {
          at = p;
          em.tick();
          return audible;
        },
        stop() {
          dead = true;
          release();
          emitters.delete(em);
          setTimeout(() => {
            try {
              input.disconnect();
            } catch {}
          }, 200);
        },
      };
      function release() {
        if (slot) {
          // out of hearing (or stopped): its voice fades to silence, then lets go
          const v = slot.v;
          if (v)
            retire(v, ctx, () => {
              try {
                input.disconnect(v.door);
              } catch {}
            });
          slot.v = null;
          slot.pin = false;
          slot.until = 0;
          slot = null;
        }
        if (plain) {
          const r = plain;
          retire({ door: r, lp: r, g: [] }, ctx, () => {
            try {
              input.disconnect(r);
            } catch {}
          });
          plain = null;
        }
        audible = false;
      }
      emitters.add(em);
      if (o.at) em.move(o.at);
      return em;
    },
    /** { panners (the ring's, still), voices, busy, pinned, emitters, model } */
    stats() {
      const t = ring?.ctx.currentTime ?? 0;
      return { panners: ring ? RING * 2 : 0, voices: slots.filter((s) => s.v).length, busy: slots.filter((s) => s.v && (s.pin || s.until > t)).length, pinned: slots.filter((s) => s.pin).length, emitters: emitters.size, model: api.panning };
    },
  };
  return api;
}
