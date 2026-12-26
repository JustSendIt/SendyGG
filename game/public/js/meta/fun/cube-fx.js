// What a Send Block's power looks like on whoever has it (cube-powers.js), you or another player: the same show on every
// screen. A wearer is { avatar, pos } (its drawn place, read each frame) and `mine`; everything else is worked out from
// how it moves, so nothing more goes over the network.
//
//   const w = wearPower(world, { i, avatar, pos, mine });  w.update(dt, t, { quiet, still });  w.dispose();
//
// quiet: put away while they ride, play, climb, swim or fight. still: reduced motion.
import * as THREE from "three";
import { PAL } from "../mats.js";
import { bubbleSkin, critter } from "./cube-critters.js";
import { POWERS } from "./cube-powers.js";
import { mesh, part } from "./quirk-models.js";
import { play } from "./sounds.js";

const ease = (a, b, dt, k) => a + (b - a) * (1 - Math.exp(-k * dt));
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color();
const PARTY = ["#c6f000", "#ffb340", "#00e5ff", "#ffffff", "#ff8a3d", "#9ee81f"];
const put = (im, i, x, y, z, rx, ry, rz, s) => im.setMatrixAt(i, m4.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s3.setScalar(Math.max(1e-4, s))));
function instanced(geo, mat, n, name) {
  const im = new THREE.InstancedMesh(geo, mat, n);
  im.name = name;
  im.frustumCulled = false;
  for (let i = 0; i < n; i++) put(im, i, 0, -500, 0, 0, 0, 0, 0);
  return im;
}

// each: (c) → { root?, update(dt, t, c) }; c: the wearer's frame (see wearPower)
const SHOW = {
  // a little moon going round you, dust and stars where you push off
  moon(c) {
    const moon = mesh([part(new THREE.SphereGeometry(0.17, 16, 12), "#ffe9a8", {}), ...[[0.1, 0.07, 0.11], [-0.08, -0.05, 0.13], [0.02, 0.13, 0.08]].map((p) => part(new THREE.SphereGeometry(0.04, 8, 6), "#e8c76a", { at: p }))], "gloss", { name: "powerMoon" });
    moon.scale.setScalar(1.6);
    const stars = [0, 1].map(() => mesh([part(new THREE.OctahedronGeometry(0.1, 0), PAL.gold, { mul: 1.9 })], "neon", { name: "powerStar" }));
    const root = new THREE.Group();
    root.add(moon, ...stars);
    return {
      root,
      update(dt, t) {
        const a = c.still ? 0.6 : t * 1.5;
        moon.position.set(Math.cos(a) * 1.1, 1.75 + Math.sin(a * 2) * 0.12, Math.sin(a) * 1.1);
        moon.rotation.y = a;
        stars.forEach((st, k) => (st.position.set(Math.cos(a + 2 + k * 2) * 0.8, 1.35 + Math.sin(a * 1.7 + k) * 0.2, Math.sin(a + 2 + k * 2) * 0.8), (st.rotation.y = a * 3)));
        if (c.leftGround) c.world.fx.sparks(c.pos.x, c.pos.y + 0.15, c.pos.z, "#ffe9a8", c.still ? 4 : 14);
      },
    };
  },
  pocket: () => ({ update() {} }),
  // the ground shakes a little dust off with each step
  big(c) {
    let far = 0;
    return {
      update(dt) {
        far += c.grounded ? c.speed * dt : 0;
        if (far > 1.7) (far = 0), c.world.fx.dust(c.pos.x, c.pos.y, c.pos.z, 5), c.mine && play("stomp");
        if (c.landed) c.world.fx.dust(c.pos.x, c.pos.y, c.pos.z, 14);
      },
    };
  },
  // you, in a bubble: it wobbles with your landings
  bubble(c) {
    const skin = bubbleSkin(1.22), root = new THREE.Group();
    skin.position.y = 0.98;
    root.add(skin);
    let wob = 0;
    return {
      root,
      update(dt, t) {
        if (c.landed || c.leftGround) wob = 1;
        wob = Math.max(0, wob - dt * 1.6);
        const k = c.still ? 0 : 0.02 + wob * 0.13;
        skin.scale.set(1 + Math.sin(t * 7 + 1) * k, 1 + Math.sin(t * 7 + 3.6) * k, 1 + Math.sin(t * 7 + 2) * k);
      },
    };
  },
  // flowers where you walk: each springs up, stands a while and folds away
  bloom(c) {
    const N = 44, LIFE = 7, petals = [];
    for (let i = 0; i < 6; i++) petals.push(part(new THREE.SphereGeometry(0.075, 8, 6), "#ffffff", { at: [Math.cos((i / 6) * 6.283) * 0.1, 0.34, Math.sin((i / 6) * 6.283) * 0.1], s: [1, 0.45, 1] }));
    const heads = instanced(mergeOf(petals), matOf(petals[0]), N, "power-petals");
    const rest = [part(new THREE.SphereGeometry(0.06, 8, 6), PAL.gold, { at: [0, 0.365, 0], s: [1, 0.7, 1] }), part(new THREE.CylinderGeometry(0.014, 0.018, 0.34, 6), "#3f9e2a", { at: [0, 0.17, 0] }), part(new THREE.SphereGeometry(0.06, 8, 5), "#58c23a", { at: [0.06, 0.1, 0], s: [1.3, 0.3, 0.6] })];
    const stems = instanced(mergeOf(rest), matOf(rest[0]), N, "power-stems");
    const at = Array.from({ length: N }, () => ({ born: -99, x: 0, y: -500, z: 0, r: 0, s: 1 })), colors = ["#ffffff", "#ffe27a", "#9fe0ff", "#d6f58a", "#ffc09a"];
    let n = 0, far = 0, side = 1;
    const free = new THREE.Group();
    free.add(heads, stems);
    return {
      free,
      update(dt, t) {
        far += c.grounded ? c.speed * dt : 0;
        if (far > 0.7 && !c.quiet) {
          far = 0;
          side = -side;
          const f = at[n], x = c.pos.x + Math.cos(c.yaw) * side * 0.3 - Math.sin(c.yaw) * 0.35, z = c.pos.z - Math.sin(c.yaw) * side * 0.3 - Math.cos(c.yaw) * 0.35;
          Object.assign(f, { born: t, x, y: c.ground(x, z), z, r: n * 2.4, s: 1.35 + ((n * 7) % 5) * 0.16 });
          heads.setColorAt(n, col.set(colors[(n * 3) % colors.length]));
          heads.instanceColor.needsUpdate = true;
          n = (n + 1) % N;
          if (c.mine) play("bloom", { n });
        }
        at.forEach((f, i) => {
          const age = t - f.born, up = age < 0.35 ? Math.sin((age / 0.35) * 1.9) / Math.sin(1.9) : age > LIFE - 0.6 ? Math.max(0, (LIFE - age) / 0.6) : 1;
          for (const im of [heads, stems]) put(im, i, f.x, f.y, f.z, 0, f.r, c.still ? 0 : Math.sin(t * 2 + i) * 0.08, age < LIFE ? up * f.s : 0);
        });
        heads.instanceMatrix.needsUpdate = stems.instanceMatrix.needsUpdate = true;
      },
    };
  },
  // a mirror ball over your head and its lights sweeping the ground round you
  disco(c) {
    const N = 16, root = new THREE.Group(), ball = critterBall();
    ball.position.y = 2.95;
    root.add(ball);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending });
    mat.name = "Neon_discoSpots";
    const spots = instanced(new THREE.CircleGeometry(0.36, 20).rotateX(-Math.PI / 2), mat, N, "Neon_power-spots"), free = new THREE.Group();
    spots.renderOrder = 2;
    for (let i = 0; i < N; i++) spots.setColorAt(i, col.set(PARTY[i % PARTY.length]));
    free.add(spots);
    return {
      root,
      free,
      update(dt, t) {
        const a = c.still ? 0 : t;
        ball.rotation.y = a * 1.6;
        ball.position.y = 2.95 + Math.sin(a * 2) * 0.05;
        const y = c.quiet ? -500 : c.ground(c.pos.x, c.pos.z), near = Math.max(0, 1 - (c.pos.y - y) / 8);
        for (let i = 0; i < N; i++) {
          const w = a * (i % 2 ? 0.75 : -0.6) + i * 2.4, r = 1.1 + ((i * 5) % 8) * 0.34 + Math.sin(a * 1.3 + i) * 0.25;
          put(spots, i, c.pos.x + Math.cos(w) * r, y + 0.05 + i * 0.002, c.pos.z + Math.sin(w) * r, 0, w, 0, near * (0.8 + Math.sin(a * 5 + i * 1.7) * 0.25));
        }
        spots.instanceMatrix.needsUpdate = true;
      },
    };
  },
  // two springs under your shoes, out while you're in the air
  boing(c) {
    const pts = Array.from({ length: 37 }, (_, i) => new THREE.Vector3(Math.cos((i / 12) * 6.283) * 0.15, -(i / 36) * 0.5, Math.sin((i / 12) * 6.283) * 0.15));
    const one = () => mesh([part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 0.03, 7), "#c9d2dc"), part(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 18), PAL.acid, { at: [0, -0.51, 0] })], "metal", { name: "powerSpring" });
    const springs = [-0.17, 0.17].map((x) => {
      const m = one();
      m.position.set(x, 0.05, 0);
      return m;
    });
    const root = new THREE.Group();
    root.add(...springs);
    let k = 0;
    return {
      root,
      turns: true,
      update(dt) {
        k = ease(k, c.grounded ? 0 : 1, dt, c.grounded ? 30 : 9);
        for (const m of springs) (m.scale.y = Math.max(0.02, k)), (m.visible = k > 0.05);
        if (c.landed) c.world.fx.sparks(c.pos.x, c.pos.y + 0.1, c.pos.z, "#c6f000", c.still ? 3 : 8);
      },
    };
  },
  // five drummers marching after you, along the very way you went (three behind another player)
  parade(c) {
    const free = new THREE.Group(), band = Array.from({ length: c.mine ? 5 : 3 }, () => critter(7)), trail = [];
    for (const d of band) d.root.scale.setScalar(1.05), free.add(d.root);
    const sp = band.map(() => ({ x: c.pos.x, z: c.pos.z, y: c.pos.y, yaw: 0 }));
    let beat = 0;
    return {
      free,
      update(dt, t) {
        const last = trail[0];
        if (last && Math.hypot(last.x - c.pos.x, last.z - c.pos.z) > 12) trail.length = 0; // (a warp: they come along)
        if (!trail[0] || Math.hypot(trail[0].x - c.pos.x, trail[0].z - c.pos.z) > 0.16) trail.unshift({ x: c.pos.x, z: c.pos.z }), (trail.length = Math.min(trail.length, 44));
        band.forEach((d, i) => {
          const w = sp[i], back = trail[Math.min(trail.length - 1, 8 + i * 6)], few = trail.length < 9 + i * 6;
          // (with no way walked yet they stand in a row behind you)
          const tx = few ? c.pos.x - Math.sin(c.yaw) * (1.3 + i * 0.95) : back.x, tz = few ? c.pos.z - Math.cos(c.yaw) * (1.3 + i * 0.95) : back.z;
          const jump = Math.hypot(tx - w.x, tz - w.z) > 12, dx = jump ? 0 : tx - w.x, dz = jump ? 0 : tz - w.z, k = jump ? 1 : 1 - Math.exp(-7 * dt), sp2 = (Math.hypot(dx, dz) * k) / Math.max(dt, 1e-3);
          if (jump) (w.x = tx), (w.z = tz);
          else (w.x += dx * k), (w.z += dz * k);
          // (they march on the ground, and drift after you when you fly)
          const g = c.ground(w.x, w.z), y = c.pos.y - g > 3 ? c.pos.y - 0.5 - i * 0.15 : g;
          w.y = jump ? y : ease(w.y, y, dt, 8);
          if (sp2 > 0.4) w.yaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - w.yaw), Math.cos(Math.atan2(dx, dz) - w.yaw)) * Math.min(1, dt * 10);
          d.root.position.set(w.x, w.y, w.z);
          d.root.rotation.y = w.yaw;
          d.pose({ phase: "run", speed: Math.min(7, sp2 + 0.6), h: 0, look: 0 }, dt, t + i * 0.1, c.still);
        });
        beat -= dt;
        if (c.mine && beat <= 0 && c.speed > 1 && !c.quiet) (beat = 0.5), play("march");
      },
      dispose: () => band.forEach((d) => d.dispose()),
    };
  },
  // a cloud that keeps up with you, a beat late, raining confetti
  cloud(c) {
    const N = 46, free = new THREE.Group(), puff = mesh([[0, 0, 0, 0.42], [-0.42, -0.06, 0.05, 0.3], [0.42, -0.05, 0, 0.32], [-0.2, 0.2, -0.08, 0.3], [0.22, 0.2, 0.02, 0.33], [0.05, -0.02, 0.3, 0.3], [0, 0, -0.3, 0.28]].map(([x, y, z, r]) => part(new THREE.SphereGeometry(r, 16, 12), y > 0.1 ? "#ffffff" : "#e3eef8", { at: [x, y, z] })), "solid", { name: "powerCloud" });
    const bits = instanced(new THREE.PlaneGeometry(0.1, 0.15), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), N, "power-confetti");
    bits.material.name = "confetti";
    for (let i = 0; i < N; i++) bits.setColorAt(i, col.set(PARTY[i % PARTY.length]));
    free.add(puff, bits);
    const at = { x: c.pos.x, y: c.pos.y + 3, z: c.pos.z };
    const drops = Array.from({ length: N }, (_, i) => ({ u: i / N, x: at.x, z: at.z, top: at.y, a: i * 2.4 }));
    return {
      free,
      update(dt, t) {
        const far = Math.hypot(at.x - c.pos.x, at.z - c.pos.z) > 14;
        at.x = far ? c.pos.x : ease(at.x, c.pos.x, dt, 9);
        at.z = far ? c.pos.z : ease(at.z, c.pos.z, dt, 9);
        at.y = far ? c.pos.y + 3 : ease(at.y, c.pos.y + 3, dt, 10);
        puff.position.set(at.x, at.y + (c.still ? 0 : Math.sin(t * 1.7) * 0.07), at.z);
        puff.rotation.y = c.still ? 0 : t * 0.25;
        drops.forEach((d, i) => {
          d.u += dt / 1.7;
          if (d.u >= 1) (d.u -= 1), (d.x = at.x + Math.cos(d.a * 3 + t) * 0.6 * ((i % 7) / 7)), (d.z = at.z + Math.sin(d.a * 3 + t) * 0.6 * ((i % 5) / 5)), (d.top = at.y - 0.2);
          put(bits, i, d.x + Math.sin(t * 2.5 + d.a) * 0.14, d.top - d.u * 2.75, d.z + Math.cos(t * 2.1 + d.a) * 0.14, t * 3 + d.a, t * 2 + d.a, 0, d.u < 0.94 ? 1 : (1 - d.u) / 0.06);
        });
        bits.instanceMatrix.needsUpdate = true;
      },
    };
  },
  // hic: a jolt, a hop and a pop of sparks, whenever it likes
  hiccup(c) {
    let next = 1.5, n = c.seed;
    return {
      update(dt) {
        if (c.quiet || (next -= dt) > 0) return;
        n = (n * 16807) % 2147483647;
        next = 3.2 + (n % 1000) / 1000 * 5;
        c.avatar.squash?.(c.still ? 0.2 : 0.75);
        c.world.fx.sparks(c.pos.x, c.pos.y + 1.7, c.pos.z, "#c6f000", c.still ? 4 : 12);
        c.world.fx.sparks(c.pos.x, c.pos.y + 0.2, c.pos.z, "#ffb340", c.still ? 3 : 10);
        c.onHic?.();
      },
    };
  },
};
/** Painted parts as one geometry, and the toy finish they'd be drawn in (quirk-models.js mesh). */
function mergeOf(parts) {
  const m = mesh(parts, "gloss", { name: "power" });
  m.material.dispose();
  return m.geometry;
}
const matOf = (p) => mesh([p.clone()], "gloss", { name: "power" }).material;
/** Glitterball's mirror ball on its own. */
function critterBall() {
  const c = critter(5), ball = c.root.getObjectByName("quirk-glitterball");
  ball.removeFromParent();
  ball.scale.setScalar(1.7);
  c.dispose();
  return ball;
}

/** Puts power i on a wearer. onHic(): the hiccup's own beat, for you (a hop and a word). ground(x, z) → the ground there. */
export function wearPower(world, { i, avatar, pos, mine = false, seed = 7, onHic = null }) {
  const P = POWERS[i], ctx = { world, avatar, pos, mine, seed: 1 + (seed % 9973), onHic, quiet: false, still: false, speed: 0, yaw: 0, grounded: true, landed: false, leftGround: false };
  ctx.ground = (x, z) => {
    const g = world.colliders.ground(x, z, pos.y + 0.6, 0.6);
    return g > -Infinity ? g : pos.y;
  };
  const show = SHOW[P.id](ctx), root = show.root ?? null, free = show.free ?? null;
  for (const g of [root, free]) if (g) (g.name = `power-${P.id}`), g.traverse((o) => o.isMesh && (o.castShadow = o.castShadow && mine)), world.scene.add(g);
  const was = { x: pos.x, y: pos.y, z: pos.z };
  let size = 1, air = 0, gone = false;
  return {
    i,
    update(dt, t, { quiet = false, still = false } = {}) {
      if (gone || dt <= 0) return;
      const dx = pos.x - was.x, dy = pos.y - was.y, dz = pos.z - was.z, h = Math.hypot(dx, dz);
      Object.assign(was, { x: pos.x, y: pos.y, z: pos.z });
      ctx.quiet = quiet;
      ctx.still = still;
      ctx.speed = h > 5 ? 0 : ease(ctx.speed, h / dt, dt, 14);
      ctx.yaw = avatar.root.rotation.y;
      // on the ground: yours is known, another player's is read from the ground under it
      const on = mine ? world.player.grounded : pos.y - ctx.ground(pos.x, pos.z) < 0.18 && Math.abs(dy / dt) < 2.5;
      air = on ? 0 : air + dt;
      const g = on || air < 0.06;
      ctx.landed = g && !ctx.grounded;
      ctx.leftGround = !g && ctx.grounded;
      ctx.grounded = g;
      if (root) (root.visible = !quiet), root.position.set(pos.x, pos.y, pos.z), show.turns && (root.rotation.y = ctx.yaw);
      if (free) free.visible = !quiet;
      const want = quiet ? 1 : (P.size ?? 1);
      size = still ? want : ease(size, want, dt, 7);
      if (P.size) avatar.root.scale.setScalar(Math.abs(size - want) < 0.004 ? want : size);
      show.update(dt, t, ctx);
    },
    dispose() {
      if (gone) return;
      gone = true;
      if (P.size) avatar.root.scale.setScalar(1);
      show.dispose?.();
      for (const g of [root, free]) if (g) g.removeFromParent(), g.traverse((o) => (o.isMesh && (o.geometry.dispose(), o.material.dispose()), o.isInstancedMesh && o.dispose()));
    },
  };
}
