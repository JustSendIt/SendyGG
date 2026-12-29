// What the door-side toys do (front-words.js): builders in quirk-kinds.js's shape, ctx being the quirks core's
// (quirks.js). Each returns { root, still, update(dt, t, reduced), remote(m) }: `still` are the meshes the core merges
// into the island's frontage. None gives XP or Send Power. A press other players should see goes out as the quirk
// message (k: what happened), like the quirks'.
//
// Each does what it always did, properly (the owner, 2026-12-08: "do what they are doing but more advanced"):
//   bell     ring it in time and it plays its four-note chime; finish the tune and the house answers
//   bench    two seats; sparrows come to the backrest while you sit still, and hop down for crumbs when you feed them
//   kiosk    the capsule spirals down the window and out of the chute, sometimes sticks (bump the kiosk), cracks
//            open; your first of the day at each kiosk is golden
//   board    its notes stir in the breeze; take today's and it flies to you, with a Quirk Hunt riddle for the
//            nearest quirk you haven't found
//   busker   juggles the act's own props, turns to watch you; tips and dances build hype (more props, higher) to a
//            finale; coins pile up in the hat
//   pup      pat it (three pats and it rolls over), then throw its ball: it fetches it back to your feet
//   arcade   its screen plays the game while you're near; the game counts streaks and perfect stops
//   striker  a timed swing: the scale's lights climb and fall, press again to swing; your best is marked
import * as THREE from "three";
import * as M from "./front-models.js";
import { createAvatar } from "../avatar.js";
import { folkColors } from "../folk.js";
import { BUSKER_THANKS, FRONT_KINDS, PUP_SOUNDS, STRIKE_WORDS } from "./front-words.js";
import { celebrate } from "../../engine/celebrate.js";
import { dayOf } from "../../engine/dayclock.js";
import { clamp, between as rnd, pick } from "../../helpers.js";

const TAU = Math.PI * 2;
/** A toy's local (dx, dz) (+z its front) in the world. */
const lw = (q, dx, dz) => {
  const c = Math.cos(q.ry), s = Math.sin(q.ry);
  return { x: q.x + dx * c + dz * s, z: q.z - dx * s + dz * c };
};
/** A world (x, z) in a toy's own frame (lw's inverse). */
const wl = (q, x, z) => {
  const c = Math.cos(q.ry), s = Math.sin(q.ry), dx = x - q.x, dz = z - q.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
};
const placeAt = (obj, q) => {
  obj.position.set(q.x, 0, q.z);
  obj.rotation.y = q.ry;
  return obj;
};
/** Today's line from a list, the same for everyone all day (the UTC day, as every daily thing). */
const ofTheDay = (list, salt) => {
  const d = new Date();
  let h = d.getUTCFullYear() * 400 + d.getUTCMonth() * 32 + d.getUTCDate();
  for (const c of salt) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
};
const dayKey = () => dayOf();
const prompt = (ctx, q, o) => ctx.interact({ q, verb: o.verb ?? FRONT_KINDS[q.kind].verb, label: o.label ?? q.words?.name ?? FRONT_KINDS[q.kind].name, ...o });
/** You, in a toy's frame: { x, z, yaw (your facing, in its frame), d (how far) } or null (no player: tests). */
function you(ctx, q) {
  const p = ctx.world?.player?.pos;
  if (!p) return null;
  const l = wl(q, p.x, p.z);
  return { ...l, y: p.y, yaw: (ctx.world.player.state?.yaw ?? 0) - q.ry, d: Math.hypot(l.x, l.z) };
}
/** Your own best at a toy (kept in the save with the quirks'). */
function bestOf(ctx, key) {
  const st = ctx.store();
  st.front ??= {};
  return {
    get: () => st.front[key]?.best ?? 0,
    set(v) {
      st.front[key] = { ...(st.front[key] ?? {}), best: v };
      ctx.saveStore();
    },
  };
}
const M4 = new THREE.Matrix4(), V3 = new THREE.Vector3(), Q4 = new THREE.Quaternion(), E3 = new THREE.Euler(0, 0, 0, "YXZ"), S3 = new THREE.Vector3(1, 1, 1);
/** One instance's matrix from its place, its turn (yaw, pitch, roll) and its size. */
function setAt(im, i, x, y, z, ry = 0, rx = 0, rz = 0, s = 1) {
  im.setMatrixAt(i, M4.compose(V3.set(x, y, z), Q4.setFromEuler(E3.set(rx, ry, rz)), S3.setScalar(s)));
}

// --- the Door Bell: a four-note chime, played in time; finish it and the house answers ---------------------------------
const CHIME = [76, 72, 74, 67]; // the chime's notes (MIDI): our own
const CHIME_GAP = 1.8; // s: a press later than this starts the tune again
const ANSWERS = ["Coming!", "Who's there?", "Just a sec!", "Is that the pizza?", "It's open: come on in!", "Nobody home… except me."];
const SPOOKY_ANSWERS = ["…who rings?", "*a chair creaks inside*", "Leave it on the step…", "Not… home…"];
function bell(ctx, q) {
  const w = q.words ?? {};
  const color = w.spooky ? "#9a8cff" : "#ffd27a";
  const m = M.FRONT_MODELS.bell(w.spooky ? "#9a8cff" : undefined);
  const root = placeAt(m.root, q);
  ctx.collide({ circle: { x: q.x, z: q.z, r: 0.35, y0: 0, y1: 2.6, walk: false, wall: true } });
  const front = lw(q, 0.3, 1.1);
  const semis = Math.round(12 * Math.log2(w.tone ?? 1)) - (w.spooky ? 5 : 0); // (a deeper bell plays it lower)
  const S = { ang: 0, vel: 0, step: 0, last: -9, clock: 0, cool: 0, answer: 0 };
  const verb = FRONT_KINDS.bell.verb;
  function note(i, local) {
    S.vel += (i % 2 ? -1 : 1) * 3.4; // struck: it swings away, and back for the next
    ctx.play("chime", q.x, q.z, { note: CHIME[i] + semis });
    ctx.float(q.x + 0.6, 3.0 + i * 0.14, q.z, i % 2 ? "♫" : "♪", w.spooky ? "info" : "gold");
    ctx.rings.ring(q.x, 2.1, q.z, color, 0.3, 1.6 + i * 0.4, 0.45, true);
    if (i === CHIME.length - 1) {
      S.answer = 1.2;
      ctx.bits.burst(q.x, 2.2, q.z, 16, 3);
      if (w.spooky) ctx.bits.burst(q.x, 2.2, q.z, 14, 3);
    }
    if (local) {
      S.last = S.clock;
      S.step = i === CHIME.length - 1 ? 0 : i + 1;
      S.cool = i === CHIME.length - 1 ? 2.4 : 0.2;
      h.verb = S.step ? `${verb} (${S.step + 1}/4)` : verb;
      ctx.send(q, i);
    }
  }
  const h = prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.2,
    onInteract: () => {
      if (S.cool > 0) return;
      if (S.clock - S.last > CHIME_GAP) S.step = 0;
      note(S.step, true);
    },
  });
  return {
    root,
    still: m.still,
    update(dt, t, reduced) {
      dt = Math.min(dt, 0.05);
      S.clock += dt;
      S.cool = Math.max(0, S.cool - dt);
      if (S.step && S.clock - S.last > CHIME_GAP) (S.step = 0), (h.verb = verb);
      if (S.answer > 0 && (S.answer -= dt) <= 0) {
        ctx.say(root, pick(w.spooky ? SPOOKY_ANSWERS : w.answers ?? ANSWERS), { ms: 3400, y: 3.3 });
        ctx.play(w.spooky ? "portal" : "pop", q.x, q.z);
      }
      // a pendulum: struck, it swings and settles
      if (S.ang === 0 && S.vel === 0) return;
      S.vel += (-30 * S.ang - 2.4 * S.vel) * dt;
      S.ang = clamp(S.ang + S.vel * dt, -0.9, 0.9);
      if (Math.abs(S.ang) < 0.002 && Math.abs(S.vel) < 0.01) S.ang = S.vel = 0;
      m.bell.rotation.z = reduced ? 0 : S.ang;
    },
    active: () => S.answer > 0,
    remote: (msg) => note(clamp(msg.k | 0, 0, CHIME.length - 1), false),
  };
}

// --- the Bench: two seats; sparrows come while you sit, and hop down for crumbs ----------------------------------------
const SEATS = [-0.45, 0.45];
const PERCH = [[-0.66, 0.99, -0.33], [0.02, 0.99, -0.33], [0.6, 0.99, -0.33]]; // on the backrest's top rail
const AWAY = [[-7, 5, 6], [6, 6, 7], [1, 7, -6]];
function bench(ctx, q) {
  const w = q.words ?? {};
  const m = M.FRONT_MODELS.bench();
  const root = placeAt(m.root, q);
  // you can stand (and so sit) on its seat
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.9, hd: 0.3, y0: 0, y1: 0.52, walk: true, wall: true } });
  const front = lw(q, 0, 0.9);
  const verb = FRONT_KINDS.bench.verb;
  const S = { cool: 0, seat: -1, sat: 0, feed: 0, chirp: rnd(2, 6), said: false };
  // the birds, in the bench's frame: where they are and where they're going
  const B = AWAY.map(([x, y, z], i) => ({ x, y, z, tx: x, ty: y, tz: z, ry: 0, wait: 0.6 + i * 0.9, hop: 0, peck: rnd(0, 2), moving: false }));
  [[1, 1, 1], [0.86, 0.8, 0.72], [1.12, 1.02, 0.9]].forEach(([r, g, b], i) => m.birds.setColorAt(i, new THREE.Color(r, g, b)));
  const CRUMB = Array.from({ length: 10 }, () => [rnd(-0.75, 0.75), rnd(0.55, 1.35)]);
  CRUMB.forEach(([x, z], i) => setAt(m.crumbs, i, x, 0.01, z, rnd(0, TAU)));
  function feed(local) {
    S.feed = 8;
    m.crumbs.count = CRUMB.length;
    m.crumbs.instanceMatrix.needsUpdate = true;
    ctx.play("tweet", q.x, q.z);
    B.forEach((b) => (b.wait = rnd(0, 0.6)));
    if (local) ctx.send(q, 1);
  }
  const h = prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 1.9,
    onInteract: () => {
      if (S.seat >= 0) return void (S.feed > 0 || feed(true)); // sitting: feed the birds
      if (S.cool > 0 || ctx.busy()) return;
      S.cool = 2;
      // the free seat (someone already on one: the other), the one nearer you first
      const me = you(ctx, q);
      const order = me && me.x > 0 ? [1, 0] : [0, 1];
      const taken = (i) => {
        const p = lw(q, SEATS[i], 0.02);
        return (ctx.players?.(p.x, p.z, 0.35) ?? []).length > 0;
      };
      const i = order.find((k) => !taken(k)) ?? order[0];
      const seat = lw(q, SEATS[i], 0.02);
      ctx.world.snapTo?.([seat.x, 0.55, seat.z], q.ry);
      globalThis.metaSocial?.emotes?.play?.("sit"); // (the 3D world's social: window.metaSocial)
      S.seat = i;
      S.sat = 0;
      S.said = false;
      h.verb = "Feed the birds";
      ctx.say(root, pick(w.lines ?? ["Ahh."]), { ms: 3200, y: 1.9 });
    },
  });
  return {
    root,
    still: m.still,
    update(dt, t, reduced) {
      dt = Math.min(dt, 0.05);
      S.cool = Math.max(0, S.cool - dt);
      const me = you(ctx, q);
      // still sitting? (you're up once you've left the seat)
      if (S.seat >= 0) {
        S.sat += dt;
        if (!me || Math.hypot(me.x - SEATS[S.seat], me.z - 0.02) > 0.55) (S.seat = -1), (h.verb = verb);
        else if (S.sat > 20 && !S.said) (S.said = true), ctx.float(q.x, 1.8, q.z, "zZz", "info");
      }
      if (S.feed > 0 && (S.feed -= dt) <= 0) (m.crumbs.count = 0), (S.feed = 0);
      // where the birds want to be: crumbs, the backrest, or away (someone walking up close scares them off)
      const near = me ? me.d : 99;
      const mode = S.feed > 0 ? "feed" : (S.seat >= 0 && S.sat > 1.5) || (near > 4.5 && near < 24) ? "perch" : "away";
      if (mode === "away" && near > 40 && !B.some((b) => b.moving)) return;
      let shown = 0;
      B.forEach((b, i) => {
        const [tx, ty, tz] = mode === "feed" ? [CRUMB[i * 3][0], 0, CRUMB[i * 3][1] - 0.08] : mode === "perch" ? PERCH[i] : AWAY[i];
        if (tx !== b.tx || ty !== b.ty || tz !== b.tz) (b.tx = tx), (b.ty = ty), (b.tz = tz), (b.wait = mode === "away" ? rnd(0, 0.25) : mode === "feed" ? rnd(0, 0.6) : 0.4 + i * 0.9 + rnd(0, 0.5));
        const dx = b.tx - b.x, dy = b.ty - b.y, dz = b.tz - b.z, d = Math.hypot(dx, dy, dz);
        b.moving = d > 0.02;
        if (b.moving && (b.wait -= dt) <= 0) {
          const step = Math.min(d, dt * (mode === "away" ? 6 : 3.4));
          b.x += (dx / d) * step;
          b.y += (dy / d) * step + (d > 0.4 ? Math.sin(Math.min(1, d / 3) * Math.PI) * dt * 1.2 : 0);
          b.z += (dz / d) * step;
          b.ry = Math.atan2(dx, dz);
          if (d - step <= 0.02) (b.x = b.tx), (b.y = b.ty), (b.z = b.tz), (b.moving = false), (b.ry = mode === "feed" ? rnd(-1, 1) : rnd(-0.5, 0.5));
        }
        const far = mode === "away" && !b.moving && b.y > 4;
        if (far) return setAt(m.birds, i, 0, -9, 0, 0, 0, 0, 0.001);
        shown++;
        // flying: a flutter; perched: a hop and a look round now and then; on the crumbs: pecking
        let rx = 0, y = b.y, ry = b.ry;
        if (b.moving && b.wait <= 0) y += reduced ? 0 : Math.sin(t * 40 + i) * 0.03;
        else if (!reduced) {
          if ((b.peck -= dt) <= 0) b.peck = mode === "feed" ? rnd(0.3, 0.9) : rnd(1.5, 4);
          if (mode === "feed") rx = b.peck < 0.18 ? 0.8 : 0;
          else (y += b.peck < 0.15 ? Math.sin((b.peck / 0.15) * Math.PI) * 0.05 : 0), (ry += Math.sin(t * 0.7 + i * 2) * 0.6);
        }
        setAt(m.birds, i, b.x, y, b.z, ry, rx);
      });
      m.birds.count = shown ? B.length : 0;
      m.birds.instanceMatrix.needsUpdate = true;
      if (shown && mode !== "away" && near < 12 && (S.chirp -= dt) <= 0) (S.chirp = rnd(2.5, 7)), ctx.play("tweet", q.x, q.z, { v: 0.7 });
    },
    active: () => B.some((b) => b.moving),
    cull: { x: q.x, z: q.z, r: 8 },
    remote: (msg) => msg.k === 1 && feed(false),
  };
}

// --- the Vending Kiosk: down the window's coil, out of the chute, cracked open (and now and then stuck) ------------------
const WIN = { x: -0.12, y: 1.5, z: 0.32 }; // the capsule behind the glass
const VEND = { spin: 0.9, drop: 0.35, out: 0.75, open: 0.9 };
const CHUTE = { y: 0.48, z: 0.46 };
function kiosk(ctx, q) {
  const w = q.words ?? {};
  const m = M.FRONT_MODELS.kiosk(w.color);
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.6, hd: 0.45, y0: 0, y1: 2.1, walk: false, wall: true } });
  const front = lw(q, 0, 1.2);
  const verb = FRONT_KINDS.kiosk.verb;
  const items = w.items ?? ["a mystery capsule"];
  const S = { phase: "", t: 0, item: 0, gold: false, stuck: false, local: false, bumps: 0, shake: 0 };
  function vend(i, gold, stuck, local) {
    Object.assign(S, { phase: "spin", t: 0, item: i, gold, stuck, local, bumps: 0 });
    m.item.visible = true;
    m.cap.material.color.set(gold ? "#ffcf3a" : w.capColor ?? "#ff4fd8");
    m.cap.position.set(0, 0, 0);
    m.cap.rotation.set(0, 0, 0);
    ctx.play("vend", q.x, q.z);
    if (local) ctx.send(q, i + (gold ? 512 : 0) + (stuck ? 256 : 0));
  }
  function bump(local) {
    S.shake = 0.35;
    ctx.play("clunk", q.x, q.z);
    if (!local) return;
    S.bumps++;
    if (S.bumps >= 3 || Math.random() < 0.5) free(true);
    else ctx.float(q.x, 2.3, q.z, pick(["Still stuck…", "Wiggle wiggle…", "Almost!"]), "info");
  }
  function free(local) {
    S.stuck = false;
    S.phase = "drop";
    S.t = 0;
    h.verb = verb;
    if (local) ctx.send(q, 1000);
  }
  const h = prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.0,
    onInteract: () => {
      if (S.phase === "stuck") return bump(true);
      if (S.phase) return;
      // your first of the day at this kiosk is golden
      const st = ctx.store();
      st.front ??= {};
      const key = `kiosk:${q.id}`, gold = st.front[key]?.day !== dayKey();
      if (gold) ((st.front[key] = { day: dayKey() }), ctx.saveStore());
      vend(Math.floor(Math.random() * items.length), gold, !gold && Math.random() < 0.16, true);
    },
  });
  return {
    root,
    still: m.still,
    update(dt, t, reduced) {
      dt = Math.min(dt, 0.05);
      if (S.shake > 0) {
        S.shake = Math.max(0, S.shake - dt);
        root.rotation.z = reduced ? 0 : Math.sin(S.shake * 60) * S.shake * 0.12;
      }
      if (!S.phase) return;
      S.t += dt;
      const it = m.item;
      if (S.phase === "spin") {
        // round the coil and forward to the glass's edge
        const k = Math.min(1, S.t / VEND.spin);
        it.position.set(WIN.x + Math.sin(k * TAU * 2) * 0.06, WIN.y - k * 0.12, WIN.z + Math.cos(k * TAU * 2) * 0.04);
        it.rotation.set(0, k * TAU * 2, 0);
        if (k >= 1) {
          if (S.stuck) {
            S.phase = "stuck";
            it.rotation.set(0.5, 0, 0.35); // caught on the coil, tipped
            ctx.play("clunk", q.x, q.z);
            if (S.local) (h.verb = "Bump"), ctx.say(root, "It's stuck! Give it a bump.", { ms: 2600, y: 2.5 });
          } else (S.phase = "drop"), (S.t = 0);
        }
      } else if (S.phase === "drop") {
        // down inside, out of sight, and out at the chute
        const k = Math.min(1, S.t / VEND.drop);
        it.visible = false;
        if (k >= 1) (S.phase = "out"), (S.t = 0), (it.visible = true), ctx.play("clunk", q.x, q.z, { v: 0.6 });
      } else if (S.phase === "out") {
        // pops out of the chute, a bounce on the ground in front
        const k = Math.min(1, S.t / VEND.out);
        const a = Math.min(1, k / 0.6), b = Math.max(0, (k - 0.6) / 0.4);
        const y = k < 0.6 ? CHUTE.y + (0.14 - CHUTE.y) * a + Math.sin(a * Math.PI) * 0.25 : 0.14 + Math.sin(b * Math.PI) * 0.12;
        it.position.set(0, y, CHUTE.z + a * 0.6 + b * 0.15);
        it.rotation.set(k * 7, 0, k * 3);
        if (k >= 1) {
          S.phase = "open";
          S.t = 0;
          it.rotation.set(0, 0, 0);
          ctx.play("pop", q.x, q.z);
          const p = lw(q, 0, CHUTE.z + 0.75);
          ctx.bits.burst(p.x, 0.5, p.z, S.gold ? 30 : 16, 3);
          if (S.gold) (ctx.play("ding", q.x, q.z, { rate: 1.2 }), ctx.rings.ring(p.x, 0.4, p.z, "#ffd27a", 0.3, 2.2, 0.6, false));
          if (S.local) {
            const item = items[S.item] ?? items[0];
            ctx.float(p.x, 1.6, p.z, S.gold ? "✨" : "🎁", "gold");
            ctx.toast(S.gold ? `${w.name ?? "The kiosk"}: your first today is golden! ${item}!` : `${w.name ?? "The kiosk"} gives you ${item}!`);
          }
        }
      } else if (S.phase === "open") {
        // the cap flips off and the capsule's gone
        const k = Math.min(1, S.t / VEND.open);
        m.cap.position.set(k * 0.25, Math.sin(k * Math.PI) * 0.5, -k * 0.1);
        m.cap.rotation.set(k * 4, 0, k * 2);
        it.scale.setScalar(k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
        if (k >= 1) (S.phase = ""), (it.visible = false), it.scale.setScalar(1);
      }
    },
    active: () => Boolean(S.phase) || S.shake > 0,
    remote(msg) {
      if (msg.k === 1000) return S.phase === "stuck" && (bump(false), free(false));
      if (S.phase) return;
      vend(msg.k & 255, Boolean(msg.k & 512), Boolean(msg.k & 256), false);
    },
  };
}

// --- the Noticeboard: today's task, and a riddle for the nearest quirk you haven't found ----------------------------------
function board(ctx, q) {
  const w = q.words ?? {};
  const m = M.FRONT_MODELS.board();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.95, hd: 0.15, y0: 0, y1: 2.2, walk: false, wall: true } });
  const front = lw(q, 0, 1.0);
  const placeName = q.placeName ?? "here";
  const S = { gust: 0, nextGust: rnd(2, 6), fly: 0, to: null, gone: 0 };
  const FLY = 0.9;
  const N = M.BOARD_NOTES.length;
  const pose = (t, reduced) => {
    for (let i = 0; i < N; i++) {
      const [x, y, tilt] = M.BOARD_NOTES[i];
      const air = reduced ? 0 : (0.25 + S.gust) * (Math.sin(t * 2.3 + i * 1.9) * 0.5 + 0.5);
      if (i === 0 && S.gone > 0) setAt(m.notes, i, x, y + 0.15, 0.07, 0, 0, 0, 0.001);
      else setAt(m.notes, i, x, y + 0.15, 0.07, 0, -air * 0.35, tilt + (reduced ? 0 : Math.sin(t * 1.4 + i) * 0.04 * (1 + S.gust * 3)));
    }
    m.notes.count = N;
    m.notes.instanceMatrix.needsUpdate = true;
  };
  pose(0, true);
  prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.0,
    onInteract: () => {
      ctx.play("tile", q.x, q.z);
      ctx.play("whoosh", q.x, q.z, { v: 0.5 });
      // today's note lifts off the board and flies to you (a fresh one is up again in a moment)
      const me = you(ctx, q);
      S.to = me ? { x: me.x, y: (me.y ?? 0) + 1.2, z: me.z } : { x: 0, y: 1.3, z: 1.2 };
      S.fly = FLY;
      S.gone = 5;
      m.flyer.visible = true;
      const task = ofTheDay(w.tasks ?? ["Come back tomorrow for a new notice."], q.id);
      const hint = ctx.huntHint?.(q.x, q.z);
      const acts = [];
      if (q.place && ctx.openPlace) acts.push(["Go in", () => ctx.openPlace(q.place), `Into ${placeName}`]);
      if (hint && ctx.openHunt) acts.push(["🔎 Quirk Hunt", () => ctx.openHunt(), "The Quirk Hunt card"]);
      ctx.aside(`📌 Today at ${placeName}: ${task}`, { who: w.name ?? "Noticeboard", actions: acts });
      // the lost-and-found corner: a riddle for the nearest quirk you haven't found
      if (hint) setTimeout(() => ctx.say(root, `🔎 Lost & found: ${hint.hint}`, { ms: 7000, y: 2.6, cls: "quirk-bubble-wide" }), 700);
    },
  });
  return {
    root,
    still: m.still,
    update(dt, t, reduced) {
      dt = Math.min(dt, 0.05);
      // the breeze: now and then a gust lifts the notes
      if ((S.nextGust -= dt) <= 0) (S.nextGust = rnd(3, 8)), (S.gust = 1);
      S.gust = Math.max(0, S.gust - dt * 0.7);
      S.gone = Math.max(0, S.gone - dt);
      pose(t, reduced);
      if (S.fly > 0) {
        S.fly = Math.max(0, S.fly - dt);
        const k = 1 - S.fly / FLY, [x0, y0] = M.BOARD_NOTES[0];
        const f = m.flyer, to = S.to;
        f.position.set(x0 + (to.x - x0) * k, y0 + (to.y - y0) * k + Math.sin(k * Math.PI) * 0.6, 0.08 + (to.z - 0.08) * k);
        f.rotation.set(Math.sin(k * Math.PI) * 0.8, k * TAU, k * 0.6);
        f.scale.setScalar(1 - k * 0.6);
        if (S.fly === 0) f.visible = false;
      }
    },
    active: () => S.fly > 0,
    cull: { x: q.x, z: q.z, r: 2 },
    remote: () => {},
  };
}

// --- the Busker: juggles the act's props; tips and dances build hype to a finale -----------------------------------------
const BUSKER_S = 0.85; // a Sendling a little under full size on the crate (0.42 m)
const BUSKER_TOP = 0.42 + 1.8 * BUSKER_S + 0.32; // the top of their hat
const ACT = {
  hearts: { color: "#ff2bd6", props: ["#ff4f9a", "#ff2bd6", "#ff8ac8", "#ff3b5c"] },
  trophies: { color: "#ffb340", props: ["#ffcf3a", "#ffd98a", "#e8a13a"] },
  speech: { color: "#58e6ff", props: ["#ffffff", "#9fe0ff", "#c6f000"] },
  clocks: { color: "#9a8cff", props: ["#fff6e0", "#ffffff", "#ffe9a8"] },
  lute: { color: "#ff8a3d", props: ["#ffd27a", "#c6f000", "#9fe0ff"] },
  balls: { color: "#ff2bd6", props: ["#ffd933", "#59e6ff", "#c6ff1a", "#ff4fd8"] },
};
const TUNE = [67, 71, 74, 72, 71, 67, 69, 71]; // the lute act's little air (MIDI): our own
const JINGLE = [72, 76, 79];
const HAT = { x: 0.75, y: 0.13, z: 0.55 }; // the tip hat's crown, where the coins land
function busker(ctx, q) {
  const w = q.words ?? {};
  const act = ACT[w.act] ? w.act : "balls", A = ACT[act];
  const m = M.FRONT_MODELS.busker(A.color, act);
  const root = placeAt(m.root, q);
  // the busker: a real Sendling like the game's other people (avatar.js), in the act's colours and a Top Hat (wardrobe 84)
  const av = createAvatar({ colors: folkColors(A.color, q.id?.length ?? 0), shadows: false });
  av.root.scale.setScalar(BUSKER_S);
  m.body.add(av.root);
  av.ready.then(() => av.hang("w84", "head", "/models/wardrobe/84.glb")).catch(() => null);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.5, hd: 0.4, y0: 0, y1: 2.0, walk: false, wall: true } });
  const front = lw(q, 0, 1.3);
  for (let i = 0; i < M.BUSKER_MAX; i++) m.balls.setColorAt(i, new THREE.Color(A.props[i % A.props.length]));
  m.balls.count = 3;
  const S = { flourish: 0, cool: 0, talk: rnd(3, 8), hype: 0, finale: 0, coins: 0, toss: 0, tossFrom: null, face: 0, tune: -1, tuneT: 0, nextTune: rnd(4, 9), clock: 0 };
  const coinAt = (j) => [HAT.x + Math.sin(j * 2.4) * 0.07, HAT.y + j * 0.012, HAT.z + Math.cos(j * 2.4) * 0.07];
  function addCoin(from) {
    if (S.coins >= M.BUSKER_COINS) return;
    S.toss = from ? 0.55 : 0;
    S.tossFrom = from;
    S.coins++;
    m.coins.count = S.coins;
    const j = S.coins - 1;
    setAt(m.coins, j, ...coinAt(j), j);
    m.coins.instanceMatrix.needsUpdate = true;
  }
  function finale(local) {
    S.finale = 3.2;
    S.hype = 2;
    av.gesture("Dance", 3);
    ctx.play("fanfare", q.x, q.z);
    ctx.bits.burst(q.x, 2.8, q.z, 40, 5);
    ctx.rings.ring(q.x, BUSKER_TOP, q.z, A.color, 0.4, 3.5, 0.7, false);
    ctx.float(q.x, BUSKER_TOP + 0.8, q.z, "🎉 Encore!", "gold");
    if (local) ctx.send(q, 2);
  }
  function thanks(local, coin) {
    if (S.cool > 0) return;
    S.flourish = 1.4;
    S.cool = 2;
    S.hype = Math.min(5, S.hype + 1);
    ctx.play(coin ? "coin" : "boing", q.x, q.z);
    JINGLE.forEach((n, i) => setTimeout(() => ctx.play("pluck", q.x, q.z, { note: n + (act === "lute" ? 0 : 12) }), 180 + i * 120));
    ctx.say(root, pick(BUSKER_THANKS), { ms: 2600, y: BUSKER_TOP + 0.5 });
    av.gesture(coin ? "Cheer" : "Dance", 1.4);
    ctx.bits.burst(q.x, 2.4, q.z, 18, 3);
    if (coin) {
      const me = local ? you(ctx, q) : null;
      addCoin(me ? { x: me.x, y: (me.y ?? 0) + 1.1, z: me.z } : null);
    }
    if (local) ctx.send(q, coin ? 0 : 1);
    if (local && S.hype >= 4.5) setTimeout(() => finale(true), 900); // (other screens get the finale from its own message)
  }
  prompt(ctx, q, { at: { x: front.x, y: 0, z: front.z }, radius: 2.2, verb: "Tip", label: w.name ?? "Busker", onInteract: () => thanks(true, true) });
  // an emote danced near them counts as a tip (they dance along)
  ctx.on("emote", () => ctx.youNear(q.x, q.z, 6) && thanks(true, false));
  return {
    root,
    still: m.still,
    update(dt, t, reduced) {
      dt = Math.min(dt, 0.05);
      S.clock += dt;
      S.cool = Math.max(0, S.cool - dt);
      S.flourish = Math.max(0, S.flourish - dt);
      S.finale = Math.max(0, S.finale - dt);
      S.hype = Math.max(0, S.hype - dt / 22); // the crowd's mood fades without tips
      const fast = S.flourish > 0 ? 2 : 1 + S.hype * 0.12;
      const me = you(ctx, q);
      // they watch you (a turn of the head and body your way), and spin on a flourish
      const want = me && me.d < 9 ? clamp(Math.atan2(me.x, me.z), -0.7, 0.7) : 0;
      S.face += (want - S.face) * Math.min(1, dt * 3);
      m.body.position.y = 0.42 + (reduced ? 0 : Math.abs(Math.sin(t * 4 * fast)) * 0.03);
      m.body.rotation.y = S.flourish > 0 ? (1 - S.flourish / 1.4) * TAU : S.face;
      const mo = av.motion;
      mo.speed = 0;
      mo.grounded = true;
      av.update(dt, t, reduced);
      // the props: a cascade over the head, more of them and higher as the hype builds; in the finale a fountain
      const n = S.finale > 0 ? M.BUSKER_MAX : S.hype >= 4 ? 7 : S.hype >= 2 ? 5 : 3;
      const tall = 0.55 + S.hype * 0.1, wide = 0.38 + n * 0.02;
      for (let i = 0; i < n; i++) {
        const a = (reduced ? 0 : t * 3.0 * fast) + (i * TAU) / n;
        if (S.finale > 0 && !reduced) {
          const k = (S.clock * 0.9 + i / n) % 1; // up the middle and out
          setAt(m.balls, i, Math.sin(i * 2.3) * k * 0.9, BUSKER_TOP + Math.sin(k * Math.PI) * 2.2, 0.45 + Math.cos(i * 2.3) * k * 0.5, 0, a * 2, a);
        } else setAt(m.balls, i, Math.cos(a) * wide, BUSKER_TOP + 0.1 + Math.abs(Math.sin(a)) * tall, 0.45, 0, 0, reduced ? 0 : a * 1.5);
      }
      m.balls.count = n;
      m.balls.instanceMatrix.needsUpdate = true;
      // a tossed coin, from your hand to the hat
      if (S.toss > 0 && S.tossFrom) {
        S.toss = Math.max(0, S.toss - dt);
        const k = 1 - S.toss / 0.55, j = S.coins - 1, [hx, hy, hz] = coinAt(j), f = S.tossFrom;
        setAt(m.coins, j, f.x + (hx - f.x) * k, f.y + (hy - f.y) * k + Math.sin(k * Math.PI) * 0.8, f.z + (hz - f.z) * k, k * 9, k * 12);
        m.coins.instanceMatrix.needsUpdate = true;
        if (S.toss === 0) (setAt(m.coins, j, hx, hy, hz, j), ctx.play("coin", q.x, q.z, { v: 0.6 }));
      }
      // the lute act plays its air for you now and then
      if (act === "lute" && me && me.d < 10) {
        if (S.tune < 0 && (S.nextTune -= dt) <= 0) (S.tune = 0), (S.tuneT = 0);
        if (S.tune >= 0 && (S.tuneT -= dt) <= 0) {
          ctx.play("pluck", q.x, q.z, { note: TUNE[S.tune] });
          if (S.tune % 2 === 0) ctx.float(q.x + 0.3, BUSKER_TOP + 0.2, q.z, S.tune % 4 ? "♫" : "♪", "gold");
          S.tuneT = S.tune % 4 === 3 ? 0.5 : 0.28;
          if (++S.tune >= TUNE.length) (S.tune = -1), (S.nextTune = rnd(10, 18));
        }
      }
      if ((S.talk -= dt) <= 0) {
        S.talk = rnd(9, 16);
        if (ctx.youNear(q.x, q.z, 10)) (ctx.say(root, pick(w.lines ?? ["Spare a coin?"]), { ms: 3000, y: BUSKER_TOP + 0.5 }), av.gesture("Talk", 1.6));
      }
    },
    active: () => S.finale > 0 || S.toss > 0,
    cull: { x: q.x, z: q.z, r: 2.5 },
    remote: (msg) => (msg.k === 2 ? finale(false) : thanks(false, msg.k === 0)),
  };
}

// --- the Pup: pat it (three pats: it rolls over), then throw its ball and it fetches -------------------------------------
const PUP = { run: 4.6, reach: 8, mouth: [0, 0.6, 0.5] };
function pup(ctx, q) {
  const w = q.words ?? {};
  const m = M.FRONT_MODELS.pup(w.color);
  const root = placeAt(m.root, q);
  ctx.collide({ circle: { x: q.x, z: q.z, r: 0.45, y0: 0, y1: 1.0, walk: false, wall: true } });
  const front = lw(q, 0, 1.0);
  // the pup and its ball in the pup's home frame; mode: home | chase | carry | drop | back
  const S = { hop: 0, wag: 0, cool: 0, pats: 0, patT: 0, roll: 0, mode: "home", x: 0, z: 0, ry: 0, run: 0, wait: 0, to: null, mine: false };
  const ball = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, tx: 0, tz: 0, t: 0, T: 0, held: false, flying: false };
  function pat(local, roll = false) {
    if (S.cool > 0 && !roll) return;
    S.hop = 0.9;
    S.wag = 3;
    S.cool = 1.2;
    ctx.play("woof", q.x, q.z);
    ctx.pop(root, "❤️", pick(PUP_SOUNDS));
    if (roll) (S.roll = 1.3), ctx.float(q.x, 1.4, q.z, "Good pup!", "gold");
    if (local) {
      S.pats = S.patT > 0 ? S.pats + 1 : 1;
      S.patT = 5;
      if (S.pats >= 3 && !roll) return (S.pats = 0), pat(true, true);
      if (!roll && Math.random() < 0.4) setTimeout(() => ctx.say(root, pick(w.lines ?? ["*wag*"]), { ms: 3000, y: 1.5 }), 900);
      ctx.send(q, roll ? 2 : 0);
    }
  }
  // a throw from (fx, fz) (the thrower, in the pup's frame) towards (tx, tz)
  function toss(fx, fy, fz, tx, tz, mine) {
    Object.assign(ball, { fx, fy, fz, tx, tz, t: 0, T: 0.4 + Math.hypot(tx - fx, tz - fz) * 0.07, flying: true, held: false });
    m.ball.visible = true;
    S.mode = "chase";
    S.mine = mine;
    S.to = mine ? null : { x: fx, z: fz };
    ctx.play("whoosh", q.x, q.z);
    setTimeout(() => ctx.play("woof", q.x, q.z, { v: 0.7 }), 300);
  }
  function throwBall() {
    const me = you(ctx, q);
    if (!me) return;
    // the way you face, about six metres, short of a wall and within the pup's reach of home
    const dx = Math.sin(me.yaw), dz = Math.cos(me.yaw);
    let L = 6.5;
    const p = ctx.world.player.pos, wd = lw({ x: 0, z: 0, ry: q.ry }, dx, dz);
    const hit = ctx.colliders?.ray?.(new THREE.Vector3(p.x, p.y + 1.2, p.z), new THREE.Vector3(wd.x, 0, wd.z).normalize(), L);
    if (Number.isFinite(hit)) L = Math.max(1.2, hit - 0.6);
    let tx = me.x + dx * L, tz = me.z + dz * L;
    const r = Math.hypot(tx, tz);
    if (r > PUP.reach) (tx *= PUP.reach / r), (tz *= PUP.reach / r);
    toss(me.x + dx * 0.4, 1.2, me.z + dz * 0.4, tx, tz, true);
    const land = lw(q, tx, tz);
    ctx.send(q, 1, { at: [land.x, land.z], p: [p.x, p.y, p.z] });
  }
  // E pats; holding E throws its ball (when it's home, or sat by the ball it brought you)
  prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.4,
    label: w.name ?? "Pup",
    onInteract: () => pat(true),
    hold: "throw its ball",
    onHold: () => (S.mode === "home" || S.mode === "drop") && throwBall(),
  });
  return {
    root,
    still: m.still,
    update(dt, t, reduced) {
      dt = Math.min(dt, 0.05);
      S.cool = Math.max(0, S.cool - dt);
      S.patT = Math.max(0, S.patT - dt);
      S.hop = Math.max(0, S.hop - dt);
      S.wag = Math.max(0, S.wag - dt);
      S.roll = Math.max(0, S.roll - dt);
      const me = you(ctx, q);
      // the ball in the air: an arc to where it lands, a little bounce
      if (ball.flying) {
        ball.t += dt;
        const k = Math.min(1, ball.t / ball.T);
        ball.x = ball.fx + (ball.tx - ball.fx) * k;
        ball.z = ball.fz + (ball.tz - ball.fz) * k;
        ball.y = ball.fy * (1 - k) + 0.07 + Math.sin(k * Math.PI) * 1.4;
        if (k >= 1) (ball.flying = false), (ball.y = 0.07), ctx.play("clunk", q.x, q.z, { v: 0.4 });
      }
      // the pup: off after the ball, back with it, and home again
      let goal = null, speed = PUP.run;
      if (S.mode === "chase") goal = { x: ball.x, z: ball.z };
      else if (S.mode === "carry") {
        const to = S.mine && me && me.d < PUP.reach + 3 ? me : S.to ?? { x: 0, z: 0.9 };
        const d = Math.hypot(to.x, to.z) || 1;
        goal = { x: to.x - (to.x / d) * 0.8, z: to.z - (to.z / d) * 0.8 }; // a step short of you, home side
      } else if (S.mode === "back") (goal = { x: 0, z: 0 }), (speed = 2.2);
      if (goal) {
        const dx = goal.x - S.x, dz = goal.z - S.z, d = Math.hypot(dx, dz);
        const step = Math.min(d, speed * dt);
        if (d > 0.05) (S.x += (dx / d) * step), (S.z += (dz / d) * step), (S.ry = Math.atan2(dx, dz)), (S.run += step * 3.4);
        const there = d - step < (S.mode === "chase" ? 0.25 : 0.08);
        if (there && S.mode === "chase" && !ball.flying) (S.mode = "carry"), (ball.held = true), ctx.play("woof", q.x, q.z, { v: 0.6 });
        else if (there && S.mode === "carry") (S.mode = "drop"), (S.wait = 6), (ball.held = false), (ball.x = S.x + Math.sin(S.ry) * 0.45), (ball.z = S.z + Math.cos(S.ry) * 0.45), (ball.y = 0.07), (S.wag = 3), ctx.play("woof", q.x, q.z);
        else if (there && S.mode === "back") (S.mode = "home"), (S.x = S.z = 0), (m.ball.visible = false);
      }
      if (S.mode === "drop") {
        // sat by the ball, looking up at you; picked up again for a throw from here, or home after a while
        if (me) S.ry = Math.atan2(me.x - S.x, me.z - S.z);
        if ((S.wait -= dt) <= 0) (S.mode = "back"), (ball.held = true);
      } else if (S.mode === "home" && me && me.d < 8) S.ry += (clamp(Math.atan2(me.x, me.z), -1, 1) - S.ry) * Math.min(1, dt * 4); // watches you
      else if (S.mode === "home") S.ry += (0 - S.ry) * Math.min(1, dt * 2);
      if (ball.held) {
        const [mx, my, mz] = PUP.mouth, c = Math.cos(S.ry), s = Math.sin(S.ry);
        ball.x = S.x + mx * c + mz * s;
        ball.z = S.z - mx * s + mz * c;
        ball.y = my - 0.06;
      }
      if (m.ball.visible) m.ball.position.set(ball.x, ball.y, ball.z);
      // how it moves: bounding when it runs, a hop when patted, rolled over on its back for a trick
      const moving = goal && S.mode !== "drop";
      m.pup.position.set(S.x, moving && !reduced ? Math.abs(Math.sin(S.run)) * 0.12 : S.hop > 0 ? Math.sin((1 - S.hop / 0.9) * Math.PI * 2) ** 2 * 0.35 : 0, S.z);
      m.pup.rotation.set(moving && !reduced ? Math.sin(S.run) * 0.12 : 0, S.ry, S.roll > 0 && !reduced ? (1 - S.roll / 1.3) * TAU : 0);
      m.tail.rotation.y = reduced ? 0 : Math.sin(t * (S.wag > 0 || moving ? 22 : 5)) * (S.wag > 0 || moving ? 0.7 : 0.25);
    },
    active: () => S.mode !== "home" || S.hop > 0,
    cull: { x: q.x, z: q.z, r: PUP.reach + 1 },
    remote(msg) {
      if (msg.k === 1 && Array.isArray(msg.at) && S.mode === "home") {
        const land = wl(q, msg.at[0], msg.at[1]), from = Array.isArray(msg.p) ? wl(q, msg.p[0], msg.p[2]) : { x: 0, z: 2 };
        const r = Math.hypot(land.x, land.z), k = r > PUP.reach ? PUP.reach / r : 1;
        return toss(from.x, 1.2, from.z, land.x * k, land.z * k, false);
      }
      if (msg.k === 0 || msg.k === 2) pat(false, msg.k === 2);
    },
  };
}

// --- the Arcade Cabinet: the screen plays while you're near; five goes at the green zone, streaks and perfect stops ------
function arcade(ctx, q) {
  const w = q.words ?? {};
  const m = M.FRONT_MODELS.arcade();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.5, hd: 0.42, y0: 0, y1: 2.0, walk: false, wall: true } });
  const front = lw(q, 0, 1.1);
  const title = w.name ?? "Send It Meter";
  const best = bestOf(ctx, q.id);
  // the game as it stands (openMeter writes it; the cabinet's screen draws it)
  const live = { on: false, x: 0, zoneAt: 0.36, zoneW: 0.26, round: 0, score: 0, streak: 0, flash: 0, over: 0 };
  const scr = { cv: null, g: null, tex: null, next: 0 };
  function paint(t) {
    if (!scr.cv) {
      if (typeof document === "undefined") return false;
      scr.cv = document.createElement("canvas");
      scr.cv.width = 480; // (drawn as 160 × 116, three dots to each)
      scr.cv.height = 348;
      scr.g = scr.cv.getContext("2d");
      if (!scr.g) return false;
      scr.tex = new THREE.CanvasTexture(scr.cv);
      scr.tex.colorSpace = THREE.SRGBColorSpace;
      m.screen.material = m.screen.material.clone();
      m.screen.material.map = scr.tex;
      m.screen.material.needsUpdate = true;
    }
    const g = scr.g, W = 160, H = 116;
    g.setTransform(3, 0, 0, 3, 0, 0);
    g.fillStyle = "#06101c";
    g.fillRect(0, 0, W, H);
    g.textAlign = "center";
    g.font = "bold 11px monospace";
    g.fillStyle = "#c6f000";
    g.fillText(title.toUpperCase().slice(0, 20), W / 2, 15);
    // the bar: the zone, and the marker (yours while you play; a demo sweep while it waits)
    const x0 = 14, x1 = W - 14, y0 = 48, bh = 16;
    const demo = !live.on && live.over <= 0, x = demo ? (Math.sin(t * 2.2) * 0.5 + 0.5) : live.x;
    g.strokeStyle = "#3ad7ff";
    g.lineWidth = 2;
    g.strokeRect(x0, y0, x1 - x0, bh);
    g.fillStyle = "#58e6a0";
    g.fillRect(x0 + (x1 - x0) * live.zoneAt, y0 + 2, (x1 - x0) * live.zoneW, bh - 4);
    g.fillStyle = "#ffffff";
    g.fillRect(x0 + (x1 - x0) * x - 1.5, y0 - 4, 3, bh + 8);
    g.font = "bold 10px monospace";
    if (live.on) {
      g.fillStyle = "#ffffff";
      g.fillText(`GO ${Math.min(live.round + 1, 5)}/5   SCORE ${live.score}`, W / 2, 88);
      if (live.streak > 1) (g.fillStyle = "#ffcf3a"), g.fillText(`STREAK x${live.streak}`, W / 2, 102);
    } else if (live.over > 0) {
      g.fillStyle = "#ff4fd8";
      g.fillText(`GAME OVER  ${live.score}`, W / 2, 88);
    } else {
      g.fillStyle = "#9fe0ff";
      g.fillText(`HI ${best.get()}`, W / 2, 88);
      if (t % 1 < 0.6) (g.fillStyle = "#ffffff"), g.fillText("PRESS E", W / 2, 104);
    }
    if (live.flash > 0) {
      g.fillStyle = "#ffcf3a";
      g.font = "bold 18px monospace";
      g.fillText("PERFECT!", W / 2, 38);
    }
    for (let y = 0; y < H; y += 3) (g.fillStyle = "rgba(255,255,255,0.04)"), g.fillRect(0, y, W, 1);
    scr.tex.needsUpdate = true;
    return true;
  }
  prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.0,
    onInteract: () => {
      ctx.play("vend", q.x, q.z);
      openMeter(ctx, q, title, live, best);
    },
  });
  return {
    root,
    still: m.still,
    update(dt, t) {
      live.flash = Math.max(0, live.flash - dt);
      live.over = Math.max(0, live.over - dt);
      // the screen only while you're near (about ten pictures a second)
      const near = ctx.youNear(q.x, q.z, 12);
      if (!near) return void (m.screen.visible = false);
      if (t < scr.next) return;
      scr.next = t + 0.1;
      m.screen.visible = paint(t);
    },
    cull: { x: q.x, z: q.z, r: 1.5 },
    remote: () => {},
  };
}
/** The cabinet's game: a marker sweeps a bar; Space, E or a tap stops it; five goes, the green zone shrinks (and drifts
 *  on the last two). A hit scores 1, a perfect stop (the zone's middle) 3, times the streak (x2 from two in a row, x3
 *  from four). Best kept. `live` is what the cabinet's own screen shows. */
function openMeter(ctx, q, title, live = {}, best = bestOf(ctx, q.id)) {
  const bar = document.createElement("div");
  bar.className = "front-meter";
  const zone = document.createElement("i"), mark = document.createElement("b");
  bar.append(zone, mark);
  const info = document.createElement("p"), streak = document.createElement("p");
  streak.className = "front-meter-streak";
  const go = document.createElement("button");
  go.type = "button";
  go.className = "btn btn-primary verb-big";
  go.textContent = "⏸ Stop!";
  go.dataset.tip = "Stop the meter here";
  const body = document.createElement("div");
  body.className = "front-meter-wrap";
  body.append(bar, info, streak, go);
  let round = 0, score = 0, run = 0, x = 0, dir = 1, raf = 0, last = 0, zoneAt = 0, zoneW = 0, home = 0, clock = 0;
  const show = () => {
    zone.style.left = `${zoneAt * 100}%`;
    zone.style.width = `${zoneW * 100}%`;
    Object.assign(live, { zoneAt, zoneW, round, score, streak: run });
  };
  const setZone = () => {
    zoneW = 0.26 - round * 0.04;
    home = zoneAt = rnd(0.08, 0.92 - zoneW);
    show();
  };
  const say = () => (info.textContent = `Go ${Math.min(round + 1, 5)} of 5 · score ${score} · best ${best.get()}`);
  const step = (now) => {
    raf = requestAnimationFrame(step);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    clock += dt;
    x += dir * dt * (0.7 + round * 0.25);
    if (x > 1) (x = 1), (dir = -1);
    if (x < 0) (x = 0), (dir = 1);
    mark.style.left = `${x * 100}%`;
    live.x = x;
    // the last two goes: the zone drifts
    if (round >= 3) {
      zoneAt = clamp(home + Math.sin(clock * (1.2 + round * 0.3)) * 0.12, 0.02, 0.98 - zoneW);
      show();
    }
  };
  const flash = (cls) => {
    bar.classList.add(cls);
    setTimeout(() => bar.classList.remove(cls), 320);
  };
  const stop = () => {
    if (round >= 5) return;
    const hit = x >= zoneAt && x <= zoneAt + zoneW;
    const mid = Math.abs(x - (zoneAt + zoneW / 2)) < zoneW * 0.18;
    run = hit ? run + 1 : 0;
    const mult = run >= 4 ? 3 : run >= 2 ? 2 : 1;
    const got = hit ? (mid ? 3 : 1) * mult : 0;
    score += got;
    ctx.play(hit ? (mid ? "found" : "pop") : "sad", q.x, q.z);
    if (mid && hit) (live.flash = 0.6), flash("is-perfect");
    else if (!hit) flash("is-miss");
    streak.textContent = !hit ? "Missed: the streak's gone." : `${mid ? "PERFECT! " : ""}+${got}${mult > 1 ? `  (streak x${mult})` : ""}`;
    round++;
    if (round >= 5) {
      cancelAnimationFrame(raf);
      const isBest = score > best.get();
      if (isBest) best.set(score);
      Object.assign(live, { on: false, over: 6, score });
      info.textContent = `Final score ${score}${isBest ? " · a new best!" : ` · best ${best.get()}`}`;
      // Sendy's small pop for a new best or a good round (engine/celebrate.js: it takes no input)
      if (isBest && score > 0) celebrate({ kind: "record", tier: "small", title: "New best!", sub: `${score} points` });
      else if (score >= 10) celebrate({ kind: "nice", title: "Nice timing!", sub: `${score} points` });
      go.textContent = "↻ Again";
      go.onclick = () => (p.close(true), openMeter(ctx, q, title, live, best));
      return;
    }
    setZone();
    say();
  };
  go.onclick = stop; // (focused: Space or Enter presses it)
  Object.assign(live, { on: true, over: 0 });
  setZone();
  say();
  const p = ctx.panel({ id: `front-${q.id}`, title: `🕹️ ${title}`, body, onClose: () => (cancelAnimationFrame(raf), (live.on = false)) });
  raf = requestAnimationFrame(step);
  setTimeout(() => go.focus(), 50);
}

// --- the Strength Striker: a timed swing (the lights climb and fall: press again to swing), your best marked ------------
function striker(ctx, q) {
  const m = M.FRONT_MODELS.striker();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.45, hd: 0.25, y0: 0, y1: 4.4, walk: false, wall: true } });
  const front = lw(q, 0, 1.5);
  const verb = FRONT_KINDS.striker.verb;
  const best = bestOf(ctx, `striker:${q.id}`);
  const S = { t: 0, peak: 0, cool: 0, rang: false, aim: 0, aimT: 0, lit: 0, hold: 0, mine: false };
  const RISE = 0.9, AIM = 4.5;
  const showBest = () => {
    const b = best.get() / 100;
    m.best.visible = b > 0;
    m.best.position.y = 0.35 + b * (M.STRIKE_TOP - 0.35);
  };
  showBest();
  // the lights climb and fall, a little quicker the longer you wait
  const level = () => (1 - Math.cos(S.aimT * (3.2 + S.aimT * 0.45))) / 2;
  const light = (n) => {
    if (n === S.lit) return;
    S.lit = n;
    m.lights.count = n;
    m.lights.instanceMatrix.needsUpdate = true;
  };
  function swing(power, local) {
    S.t = RISE * 2;
    S.peak = power;
    S.cool = 2.2;
    S.rang = false;
    S.aim = 0;
    S.mine = local;
    ctx.play("kick", q.x, q.z);
    if (local) (h.verb = verb), ctx.send(q, Math.round(power * 100));
  }
  const h = prompt(ctx, q, {
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.2,
    onInteract: () => {
      if (S.aim > 0) {
        const g = level();
        return swing(g > 0.95 ? 1 : Math.max(0.1, g), true);
      }
      if (S.cool > 0 || S.t > 0) return;
      S.aim = AIM;
      S.aimT = 0;
      h.verb = "Swing now!";
    },
  });
  return {
    root,
    still: m.still,
    update(dt) {
      dt = Math.min(dt, 0.05);
      S.cool = Math.max(0, S.cool - dt);
      if (S.aim > 0) {
        S.aimT += dt;
        S.aim -= dt;
        const n = Math.round(level() * 6);
        if (n !== S.lit) ctx.play("tick", q.x, q.z, { step: n, v: 0.8 });
        light(n);
        if (S.aim <= 0) (ctx.float(q.x, 2.4, q.z, "Too slow!", "info"), swing(Math.max(0.1, level() * 0.5), true));
        return;
      }
      if (S.t <= 0) {
        if (S.lit && (S.hold -= dt) <= 0) light(0);
        return;
      }
      S.t = Math.max(0, S.t - dt);
      const up = S.t > RISE, k = up ? 1 - (S.t - RISE) / RISE : S.t / RISE;
      const h01 = (up ? 1 - (1 - k) ** 2 : k * k) * S.peak;
      m.puck.position.y = 0.35 + h01 * (M.STRIKE_TOP - 0.35);
      if (up) light(Math.min(6, Math.floor(h01 * 6.2))); // the lights follow the puck up and stay at its peak a moment
      if (!S.rang && (!up || k > 0.98)) {
        // at the top of its climb (a slow frame may skip past it: then on the way down)
        S.rang = true;
        S.hold = 1.6;
        const words = STRIKE_WORDS[Math.min(STRIKE_WORDS.length - 1, Math.floor(S.peak * STRIKE_WORDS.length))];
        const pb = S.mine && Math.round(S.peak * 100) > best.get();
        ctx.float(q.x, Math.max(1.6, S.peak * M.STRIKE_TOP + 0.8), q.z, pb ? `${words} · your best!` : words, S.peak >= 0.99 || pb ? "gold" : "info");
        if (pb) (best.set(Math.round(S.peak * 100)), showBest());
        if (S.peak >= 0.99) {
          ctx.play("ding", q.x, q.z, { rate: 1.3 });
          ctx.rings.ring(q.x, M.STRIKE_TOP + 0.4, q.z, "#ffd27a", 0.6, 4, 0.6, true);
          ctx.bits.burst(q.x, M.STRIKE_TOP + 0.4, q.z, 24, 4);
          if (ctx.youNear(q.x, q.z, 14)) ctx.shake(0.2);
        }
      }
    },
    active: () => S.t > 0 || S.aim > 0,
    remote: (msg) => S.aim > 0 || swing(Math.min(1, Math.max(0, msg.k / 100)), false),
  };
}

export const FRONT_BUILDERS = { bell, bench, kiosk, board, busker, pup, arcade, striker };
