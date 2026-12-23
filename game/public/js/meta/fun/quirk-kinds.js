// What each quirk does (UNIVERSE.md §4 "Quirks"). A builder takes the quirks
// core's context (quirks.js) and one planned quirk { id, kind, region, x, z, ry }
// and returns its instance: { root, update(dt, t, reduced), remote(m), active(),
// dispose() }. Builders register their "E to …" prompts through ctx.interact,
// their colliders through ctx.collide, and share what other players should see
// through ctx.send(q, k, extra) (the server's `quirk` message); remote(m) plays
// someone else's press. Everything a player can trigger has a small cooldown.
import * as THREE from "three";
import * as M from "./quirk-models.js";
import { WATER_Y } from "../waves.js";
import { CHANTS, DNP_STEPS, DUCK_HAT, FORTUNES, HAT_NAMES, KINDS, ROCK_LINES } from "./quirk-words.js";
import { celebrate } from "../../engine/celebrate.js";
import { DUCK_SLOT_MS, ZIP_SAG, ZIP_TOP, duckSpotFor } from "./quirk-place.js";
import { smoothT as ease, round2 as r2, between as rnd } from "../../helpers.js";

const TAU = Math.PI * 2;
const pick = (arr, not = -1) => {
  let i = Math.floor(Math.random() * arr.length);
  if (i === not && arr.length > 1) i = (i + 1) % arr.length;
  return i;
};
/** A quirk's local (dx, dz) (+z its front) in the world. */
export const lw = (q, dx, dz) => {
  const c = Math.cos(q.ry), s = Math.sin(q.ry);
  return { x: q.x + dx * c + dz * s, z: q.z - dx * s + dz * c };
};
const placeAt = (obj, q) => {
  obj.position.set(q.x, 0, q.z);
  obj.rotation.y = q.ry;
  return obj;
};
const V = new THREE.Vector3();

// --- the Boing Shroom ---------------------------------------------------------------------------------------
function shroom(ctx, q) {
  const m = M.shroom();
  const root = placeAt(m.root, q);
  const TOP = 1.5;
  ctx.collide({ circle: { x: q.x, z: q.z, r: 1.5, y0: 0, y1: TOP, walk: true, wall: true } });
  let squash = 0, sent = 0;
  function boing(big, local) {
    squash = 0.45;
    const v = ctx.vol(q.x, q.z);
    ctx.play(big ? "superBoing" : "boing", q.x, q.z);
    ctx.rings.ring(q.x, TOP, q.z, big ? "#ff2bd6" : "#c6f000", 0.6, big ? 4.2 : 2.8, 0.45);
    if (v > 0.1) ctx.fx.sparks(q.x, TOP + 0.2, q.z, big ? "#ffb340" : "#c6f000", big ? 26 : 12);
    if (big && v > 0.1) ctx.bits.burst(q.x, TOP + 0.4, q.z, 26, 6);
    if (!local) return;
    const p = ctx.player, s = p.state;
    p.vel.y = big ? 25.5 : 19.5;
    p.vel.x *= 0.6;
    p.vel.z *= 0.6;
    s.grounded = false;
    s.roof = false;
    s.coyote = 0;
    s.buffer = 0;
    s.jumps = 0; // a double jump still to come, and no short-hop cut
    s.floating = false;
    s.pound = 0;
    s.airTime = 0;
    if (big) ctx.avatar.flip();
    ctx.avatar.squash(0.5);
    ctx.found(q);
    const now = performance.now();
    if (now - sent > 1100) {
      sent = now;
      ctx.send(q, big ? 1 : 0);
    }
  }
  // landing on the cap bounces you (a ground-pound always super-boings)
  ctx.on("land", ({ p, pound }) => {
    if (!root.visible || p.y < TOP - 0.3 || (p.x - q.x) ** 2 + (p.z - q.z) ** 2 > 1.65 * 1.65) return;
    boing(pound || Math.random() < 1 / 7, true);
  });
  ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 2.7,
    verb: "Bounce on",
    onInteract: () => {
      const p = ctx.player;
      if (!p.grounded) return;
      p.pos.set(q.x + (p.pos.x - q.x) * 0.2, TOP, q.z + (p.pos.z - q.z) * 0.2);
      boing(Math.random() < 1 / 7, true);
    },
  });
  return {
    root,
    update(dt, t, reduced) {
      squash = Math.max(0, squash - dt);
      const k = squash > 0 ? Math.sin((1 - squash / 0.45) * Math.PI) : 0;
      const w = reduced ? 0 : Math.sin(t * 2.1 + q.n) * 0.02;
      m.cap.scale.set(1 + k * 0.22 + w, 1 - k * 0.42 - w, 1 + k * 0.22 + w);
    },
    remote: (msg) => boing(msg.k === 1, false),
  };
}

// --- the HODL Button -----------------------------------------------------------------------------------------
function hodl(ctx, q) {
  const m = M.hodl();
  const root = placeAt(m.root, q);
  ctx.collide({ circle: { x: q.x, z: q.z, r: 1.3, y0: 0, y1: 0.9, walk: true, wall: true } });
  let press = 0, cool = 0;
  function go(chant, local, who = null) {
    press = 0.5;
    cool = 8;
    ctx.play("hodlPress", q.x, q.z);
    ctx.rings.ring(q.x, 0.1, q.z, "#ffb340", 1, 9, 0.8);
    if (ctx.vol(q.x, q.z) > 0.1) ctx.fx.sparks(q.x, 1.4, q.z, "#ffb340", 24);
    const word = CHANTS[chant % CHANTS.length];
    // everyone within 22 m cheers: you, the players around, the NPCs
    if (ctx.youNear(q.x, q.z, 22)) {
      ctx.avatar.gesture("Cheer", 2.2);
      ctx.pop(ctx.avatar.root, "💎", word);
    }
    for (const { e, id } of ctx.players(q.x, q.z, 22)) {
      e.avatar?.gesture("Cheer", 2.2);
      if (id !== who) ctx.pop(e.root, "💎", word);
    }
    for (const e of ctx.npcs(q.x, q.z, 22)) e.emote?.("cheer");
    if (who != null) {
      const e = ctx.entity(who);
      if (e) ctx.pop(e.root, "🔴", word);
    }
    if (local) {
      ctx.found(q);
      ctx.send(q, chant);
    }
  }
  ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 2.9,
    verb: "Press",
    onInteract: () => {
      if (cool > 0) return ctx.float(q.x, 2.4, q.z, `Recharging… ${Math.ceil(cool)} s`, "info");
      go(pick(CHANTS), true);
    },
  });
  return {
    root,
    update(dt) {
      cool = Math.max(0, cool - dt);
      press = Math.max(0, press - dt);
      const k = press > 0 ? Math.sin((1 - press / 0.5) * Math.PI) : 0;
      m.button.position.y = 0.92 - k * 0.28;
      m.button.scale.set(1 + k * 0.08, 1 - k * 0.3, 1 + k * 0.08);
    },
    remote: (msg) => go(msg.k, false, msg.id),
  };
}

// --- the Hat-o-Matic ------------------------------------------------------------------------------------------
function hats(ctx, q) {
  const m = M.hats();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.78, hd: 0.52, y0: 0, y1: 2.4, walk: false, wall: true } });
  const front = lw(q, 0, 1.3);
  let shake = 0, flap = 0;
  function vend(local) {
    shake = 0.7;
    ctx.play("vend", q.x, q.z);
    setTimeout(() => {
      flap = 0.6;
      const p = lw(q, 0, 0.7);
      if (ctx.vol(q.x, q.z) > 0.1) ctx.fx.sparks(p.x, 0.5, p.z, "#9fe0ff", 14);
    }, 560);
  }
  ctx.interact({
    q,
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.4,
    verb: "Get a hat from",
    onInteract: () => {
      const wait = ctx.hatWait();
      if (wait > 0) return ctx.float(front.x, 2.6, front.z, `Restocking… ${Math.ceil(wait)} s`, "info");
      vend(true);
      const idx = pick(HAT_NAMES, ctx.lastHat());
      setTimeout(() => {
        ctx.wearMine(idx, 60);
        ctx.float(ctx.player.pos.x, ctx.player.pos.y + 2.6, ctx.player.pos.z, HAT_NAMES[idx] + "!", "gold");
        ctx.found(q);
        ctx.send(q, idx);
      }, 700);
    },
  });
  return {
    root,
    update(dt, t) {
      shake = Math.max(0, shake - dt);
      flap = Math.max(0, flap - dt);
      m.body.rotation.z = shake > 0 ? Math.sin(t * 60) * 0.035 * (shake / 0.7) : 0;
      m.body.position.y = shake > 0 ? Math.abs(Math.sin(t * 40)) * 0.04 : 0;
      m.flap.rotation.x = flap > 0 ? -Math.sin((1 - flap / 0.6) * Math.PI) * 1.1 : 0;
    },
    remote(msg) {
      if (msg.k < HAT_NAMES.length) vend(false);
      ctx.wearTheirs(msg.id, msg.k);
    },
  };
}

// --- Pebble the Talking Rock -----------------------------------------------------------------------------------
function rock(ctx, q) {
  const m = M.rock();
  const root = placeAt(m.root, q);
  ctx.collide({ circle: { x: q.x, z: q.z, r: 1.05, y0: 0, y1: 1.3, walk: true, wall: true } });
  let talk = 0, last = -1, bubble = null, hello = false, blipAt = 0;
  const anchor = new THREE.Vector3(q.x, 1.7, q.z);
  function say(i, local) {
    last = i;
    bubble?.remove();
    const text = ROCK_LINES[i % ROCK_LINES.length];
    bubble = ctx.say(anchor, text, { ms: 4200 + text.length * 40 });
    talk = Math.min(4, 0.8 + text.length * 0.035);
    if (local) {
      ctx.found(q);
      ctx.send(q, i);
    }
  }
  ctx.interact({ q, at: { x: q.x, y: 0, z: q.z }, radius: 2.9, verb: "Talk to", label: "Pebble", onInteract: () => say(pick(ROCK_LINES, last), true) });
  const local = new THREE.Vector3();
  return {
    root,
    update(dt, t, reduced) {
      // its eyes follow you; its mouth flaps while it talks
      const pp = ctx.player.pos;
      const d = Math.hypot(pp.x - q.x, pp.z - q.z);
      local.set(pp.x - q.x, 0, pp.z - q.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -q.ry);
      const lx = d < 14 ? Math.max(-1, Math.min(1, local.x / 4)) * 0.07 : Math.sin(t * 0.7 + q.n) * 0.04;
      for (const [i, p] of m.pupils.entries()) p.position.set((i ? 0.27 : -0.27) + lx, 1.0 + (d < 14 ? 0.02 : 0), 0.92);
      talk = Math.max(0, talk - dt);
      m.mouth.scale.y = talk > 0 ? 0.35 + Math.abs(Math.sin(t * (reduced ? 6 : 14))) * 0.75 : 0.25;
      if (talk > 0 && t - blipAt > 0.11 && ctx.vol(q.x, q.z) > 0.2) {
        blipAt = t;
        ctx.play("rockTalk", q.x, q.z, { n: Math.floor(t * 9) });
      }
      // the first time you come near: "oh, hi"
      if (!hello && d < 5.5) {
        hello = true;
        if (!bubble) bubble = ctx.say(anchor, "Oh! Hi. I'm Pebble. Press E, I've got material.", { ms: 4200 });
        talk = 1.4;
      }
    },
    remote: (msg) => say(msg.k, false),
  };
}

// --- the Disco Floor -----------------------------------------------------------------------------------------------
function disco(ctx, q) {
  const m = M.disco();
  const root = placeAt(m.root, q);
  const TS = M.DISCO_TILE, HS = TS * 1.5;
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: HS + 0.2, hd: HS + 0.2, y0: -0.4, y1: 0.38, walk: true, wall: false } });
  const T = 9;
  const glow = new Float32Array(T), hue = new Float32Array(T);
  const PALETTE = ["#c6f000", "#ff2bd6", "#00e5ff", "#ffb340", "#9fe0ff", "#ff7bd5"].map((c) => new THREE.Color(c));
  let mine = -1, beat = 0, pattern = 0, bar = -1, cool = 0;
  const col = new THREE.Color(), base = new THREE.Color(0.16, 0.07, 0.3), tmp = new THREE.Vector3();
  const tileOf = (x, z) => {
    tmp.set(x - q.x, 0, z - q.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -q.ry);
    if (Math.abs(tmp.x) > HS || Math.abs(tmp.z) > HS) return -1;
    return Math.min(2, Math.floor((tmp.x + HS) / TS)) + Math.min(2, Math.floor((tmp.z + HS) / TS)) * 3;
  };
  const light = (i, k = 1) => {
    glow[i] = Math.max(glow[i], k);
    hue[i] = (hue[i] + 1 + Math.floor(Math.random() * 4)) % PALETTE.length;
  };
  function drop(p, local) {
    beat = 4;
    bar = -1;
    pattern = p % 4;
    cool = 6;
    if (local) {
      ctx.found(q);
      ctx.send(q, pattern);
    }
  }
  ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 4.2,
    verb: "Drop the beat on",
    enabled: () => beat <= 0,
    onInteract: () => (cool > 0 ? ctx.float(q.x, 1.6, q.z, `Cooling the speakers… ${Math.ceil(cool)} s`, "info") : drop(Math.floor(Math.random() * 4), true)),
  });
  return {
    root,
    update(dt, t, reduced) {
      cool = Math.max(0, cool - dt);
      // you: a tile you step onto lights and sings
      const pp = ctx.player.pos;
      const ti = pp.y > 0.2 && pp.y < 1.4 ? tileOf(pp.x, pp.z) : -1;
      if (ti !== mine) {
        mine = ti;
        if (ti >= 0) {
          light(ti);
          ctx.play("tile", q.x, q.z, { n: ti });
          ctx.found(q, true);
        }
      }
      // the players around you light theirs
      for (const { e } of ctx.players(q.x, q.z, 8)) {
        const r = e.root.position;
        const j = r.y > 0.2 && r.y < 1.4 ? tileOf(r.x, r.z) : -1;
        if (j >= 0) glow[j] = Math.max(glow[j], 0.8);
      }
      // a dropped beat: four bars of patterns
      if (beat > 0) {
        const nb = Math.floor(4 - beat);
        if (nb !== bar) {
          bar = nb;
          ctx.play("beat", q.x, q.z, { bar });
        }
        const step = Math.floor((4 - beat) * 4);
        for (let i = 0; i < T; i++) {
          const x = i % 3, z = Math.floor(i / 3);
          const on = pattern === 0 ? (x + z + step) % 2 === 0 : pattern === 1 ? (step % 2 ? i === 4 : i !== 4) : pattern === 2 ? x === step % 3 || z === step % 3 : (i * 7 + step * 3) % 4 === 0;
          if (on) light(i, 0.9);
        }
        beat -= dt;
      }
      for (let i = 0; i < T; i++) {
        glow[i] = Math.max(0, glow[i] - dt * 1.6);
        const pulse = reduced ? 0.4 : 0.35 + 0.25 * Math.sin(t * 2 + i * 0.7);
        col.copy(base).lerp(PALETTE[(i * 2 + q.n) % PALETTE.length], 0.22).multiplyScalar(0.7 + pulse);
        if (glow[i] > 0) col.lerp(PALETTE[hue[i]], Math.min(1, glow[i] * 1.2)).multiplyScalar(1 + glow[i] * 1.6);
        m.tiles.setColorAt(i, col);
      }
      m.tiles.instanceColor.needsUpdate = true;
      m.ball.rotation.y += dt * (beat > 0 ? 3 : 0.6);
      if (beat > 0 && !reduced && Math.random() < dt * 12) {
        const a = Math.random() * TAU;
        const c = lw(q, 0, 0);
        ctx.fx.sparks(c.x + Math.cos(a) * 0.5, 4.15, c.z + Math.sin(a) * 0.5, ["#ffffff", "#9fe0ff", "#ff7bd5"][Math.floor(Math.random() * 3)], 2);
      }
    },
    remote: (msg) => drop(msg.k, false),
    active: () => beat > 0,
  };
}

// --- Glitch-a-Mole -----------------------------------------------------------------------------------------------------
function mole(ctx, q) {
  const m = M.mole();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 1.5, hd: 1.5, y0: 0, y1: 0.42, walk: true, wall: true } });
  const holes = m.heads.map((h) => ({ ...h, ...lw(q, h.x, h.z), up: 0, life: 0, gold: false, hit: 0, lx: h.x, lz: h.z }));
  let round = 0, score = 0, next = 0, dizzy = 0;
  const it = ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 3.4,
    verb: "Play",
    label: "Glitch-a-Mole",
    onInteract: () => {
      if (round <= 0) return start();
      bonkNear();
    },
  });
  function start() {
    round = 20;
    score = 0;
    next = 0.6;
    ctx.found(q);
    ctx.float(q.x, 1.8, q.z, "Bonk them! 20 s", "gold");
    it.verb = "Bonk";
    it.label = "a Glitchling";
  }
  function end() {
    round = 0;
    it.verb = "Play";
    it.label = "Glitch-a-Mole";
    for (const h of holes) h.up = 0;
    ctx.play("moleEnd", q.x, q.z);
    const st = ctx.store();
    const best = Math.max(st.mole ?? 0, score);
    const record = score > (st.mole ?? 0) && score > 0;
    st.mole = best;
    ctx.saveStore();
    ctx.float(q.x, 2.2, q.z, `${score} bonk${score === 1 ? "" : "s"}${record ? " · new best!" : ` · best ${best}`}`, "gold");
    // Sendy's small pop for a new best or a good round (engine/celebrate.js: it takes no input)
    if (record) celebrate({ kind: "record", tier: "small", title: "New best!", sub: `${score} bonk${score === 1 ? "" : "s"}` });
    else if (score >= 8) celebrate({ kind: "nice", title: "Good bonking!", sub: `${score} bonks` });
    if (score >= 8) ctx.xpDaily("mole", 5, q);
  }
  function bonk(h) {
    h.hit = 0.35;
    h.life = Math.min(h.life, 0.25);
    score += h.gold ? 3 : 1;
    ctx.play(h.gold ? "goldBonk" : "bonk2", q.x, q.z);
    ctx.fx.sparks(h.x, 0.9, h.z, h.gold ? "#ffb340" : h.col, h.gold ? 16 : 8);
    ctx.float(h.x, 1.4, h.z, h.gold ? "+3" : "+1", h.gold ? "gold" : "gem");
  }
  function bonkNear() {
    if (dizzy > 0) return;
    const pp = ctx.player.pos;
    let best = null, bd = 1.2;
    for (const h of holes) {
      if (h.up < 0.5 || h.hit > 0) continue;
      const d = Math.hypot(h.x - pp.x, h.z - pp.z);
      if (d < bd) (bd = d), (best = h);
    }
    if (best) bonk(best);
    else {
      dizzy = 0.35;
      ctx.play("bonk2", q.x, q.z, { v: 0.3 });
    }
  }
  ctx.on("land", ({ p }) => {
    if (round <= 0) return;
    for (const h of holes) if (h.up > 0.4 && !h.hit && Math.hypot(h.x - p.x, h.z - p.z) < 0.6) bonk(h);
  });
  return {
    root,
    update(dt, t) {
      dizzy = Math.max(0, dizzy - dt);
      if (round > 0) {
        round -= dt;
        if (round <= 0 || Math.hypot(ctx.player.pos.x - q.x, ctx.player.pos.z - q.z) > 9) return end();
        next -= dt;
        if (next <= 0) {
          const free = holes.filter((h) => h.life <= 0 && h.up <= 0.01);
          if (free.length) {
            const h = free[Math.floor(Math.random() * free.length)];
            const speed = 1 - (20 - round) / 40; // quicker as the round goes on
            h.life = rnd(0.75, 1.15) * speed;
            h.gold = Math.random() < 1 / 9;
            h.hit = 0;
            ctx.play("moleUp", q.x, q.z, { v: 0.6 });
          }
          next = rnd(0.35, 0.7) * (1 - (20 - round) / 50);
        }
      }
      for (const h of holes) {
        h.hit = Math.max(0, h.hit - dt);
        h.life -= dt;
        const want = h.life > 0 && !h.hit ? 1 : 0;
        h.up += (want - h.up) * Math.min(1, dt * (want ? 16 : 12));
        h.g.visible = h.up > 0.02;
        h.g.position.y = -0.25 + h.up * 0.75;
        h.g.scale.set(1, h.hit > 0 ? 0.6 : 1, 1);
        h.plainMesh.visible = !h.gold;
        h.goldMesh.visible = h.gold;
        h.g.rotation.y = Math.sin(t * 5 + h.lx * 3) * 0.3;
      }
    },
    active: () => round > 0,
    dispose: () => round > 0 && end(),
  };
}

// --- the Confetti Cannon -------------------------------------------------------------------------------------------------
function cannon(ctx, q) {
  const m = M.cannon();
  const root = placeAt(m.root, q);
  ctx.collide({ circle: { x: q.x, z: q.z, r: 1.0, y0: 0, y1: 1.3, walk: false, wall: true } });
  let aim = 0, aimTo = 0, recoil = 0, cool = 0;
  function fire(yaw, duckShot, local) {
    aimTo = yaw - q.ry;
    cool = 4;
    setTimeout(() => {
      recoil = 0.4;
      const dx = Math.sin(yaw), dz = Math.cos(yaw);
      const mx = q.x + dx * 1.3, mz = q.z + dz * 1.3;
      ctx.play("boom", q.x, q.z);
      if (ctx.youNear(q.x, q.z, 14)) ctx.shake(0.25);
      if (duckShot) {
        ctx.ducks.launch(mx, 1.7, mz, dx * 9, 8, dz * 9);
        ctx.bits.confetti(mx, 1.8, mz, dx, 0.6, dz, 30, 9);
      } else ctx.bits.confetti(mx, 1.8, mz, dx, 0.7, dz, 120, 14);
      if (ctx.vol(q.x, q.z) > 0.1) ctx.fx.sparks(mx, 1.8, mz, "#ffb340", 10);
    }, 260);
    if (local) {
      ctx.found(q);
      ctx.send(q, (Math.round((((yaw % TAU) + TAU) % TAU) / TAU * 256) % 256) + (duckShot ? 256 : 0));
    }
  }
  ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 2.9,
    verb: "Fire",
    onInteract: () => {
      if (cool > 0) return ctx.float(q.x, 2.4, q.z, "Reloading confetti…", "info");
      fire(ctx.player.yaw, Math.random() < 1 / 8, true);
    },
  });
  return {
    root,
    update(dt) {
      cool = Math.max(0, cool - dt);
      let d = aimTo - aim;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      aim += d * Math.min(1, dt * 10);
      m.turret.rotation.y = aim;
      recoil = Math.max(0, recoil - dt);
      m.barrel.position.z = -Math.sin((recoil / 0.4) * Math.PI) * 0.3;
      m.barrel.rotation.x = -0.55 - Math.sin((recoil / 0.4) * Math.PI) * 0.12;
    },
    remote: (msg) => fire(((msg.k % 256) / 256) * TAU, msg.k >= 256, false),
  };
}

// --- the Wishing Well -----------------------------------------------------------------------------------------------------
function well(ctx, q) {
  const m = M.well();
  const root = placeAt(m.root, q);
  ctx.collide({ circle: { x: q.x, z: q.z, r: 1.45, y0: 0, y1: 0.95, walk: true, wall: true } });
  let cool = 0, last = -1, bubble = null;
  const anchor = new THREE.Vector3(q.x, 3.4, q.z);
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 14), new THREE.MeshStandardMaterial({ color: "#ffb340", metalness: 0.8, roughness: 0.25, emissive: "#4a2a00" }));
  coin.visible = false;
  coin.name = "quirk-coin";
  ctx.scene.add(coin);
  let flight = 0;
  const from = new THREE.Vector3();
  ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 3,
    verb: "Make a wish at",
    onInteract: () => {
      if (cool > 0) return ctx.float(q.x, 2.2, q.z, "The well is still thinking…", "info");
      cool = 6;
      from.set(ctx.player.pos.x, ctx.player.pos.y + 1.4, ctx.player.pos.z);
      flight = 0.7;
      coin.visible = true;
      ctx.play("coin", q.x, q.z);
      ctx.found(q);
      setTimeout(() => {
        ctx.fx.sparks(q.x, 0.8, q.z, "#9fe0ff", 18);
        ctx.rings.ring(q.x, 0.7, q.z, "#00e5ff", 0.2, 1.2, 0.5);
      }, 700);
      setTimeout(() => {
        last = pick(FORTUNES, last);
        bubble?.remove();
        bubble = ctx.say(anchor, `✨ ${FORTUNES[last]}`, { ms: 7000, cls: "quirk-fortune" });
        ctx.xpDaily("well", 3, q);
      }, 1300);
    },
  });
  return {
    root,
    update(dt) {
      cool = Math.max(0, cool - dt);
      if (flight > 0) {
        flight = Math.max(0, flight - dt);
        const k = 1 - flight / 0.7;
        coin.position.set(from.x + (q.x - from.x) * k, from.y + (0.7 - from.y) * k + Math.sin(k * Math.PI) * 1.6, from.z + (q.z - from.z) * k);
        coin.rotation.x += dt * 18;
        if (flight <= 0) coin.visible = false;
      }
    },
    active: () => flight > 0,
    dispose: () => coin.removeFromParent(),
  };
}

// --- the Neon Zipline -------------------------------------------------------------------------------------------------------
function zip(ctx, q) {
  const A = { x: q.x, z: q.z }, B = { x: q.b.x, z: q.b.z };
  const root = new THREE.Group();
  const ta = M.zipTower(), tb = M.zipTower();
  ta.root.position.set(A.x, 0, A.z);
  tb.root.position.set(B.x, 0, B.z);
  ta.root.rotation.y = tb.root.rotation.y = Math.atan2(B.x - A.x, B.z - A.z);
  root.add(ta.root, tb.root, M.zipCable(A, B, ZIP_TOP, ZIP_SAG));
  const trolley = M.zipTrolley();
  root.add(trolley);
  ctx.collide({ circle: { x: A.x, z: A.z, r: 0.3, y0: 0, y1: 7, walk: false, wall: true } });
  ctx.collide({ circle: { x: B.x, z: B.z, r: 0.3, y0: 0, y1: 7, walk: false, wall: true } });
  const len = Math.hypot(B.x - A.x, B.z - A.z);
  const cable = (u, out) => out.set(A.x + (B.x - A.x) * u, ZIP_TOP - Math.sin(Math.PI * u) * ZIP_SAG, A.z + (B.z - A.z) * u);
  let at = 0; // where the trolley rests: 0 at A, 1 at B
  let ride = null; // { dir, t, phase, u }
  cable(0.04, trolley.position);
  const HANG = 2.15;
  function start(fromB) {
    if (ride || ctx.busy()) return;
    const p = ctx.player;
    ride = { from: fromB ? 1 : 0, to: fromB ? 0 : 1, phase: 0, t: 0, foot: p.pos.clone(), whir: 0, secs: Math.max(2.4, len / 12) };
    ctx.hold("quirkZip");
    p.state.frozen = true;
    p.vel.set(0, 0, 0);
    p.state.speed = 0;
    p.state.yaw = fromB ? Math.atan2(A.x - B.x, A.z - B.z) : Math.atan2(B.x - A.x, B.z - A.z);
    ctx.avatar.gesture("Cheer", 0.7 + ride.secs + 0.5);
    ctx.play("zipOn", A.x, A.z);
    ctx.found(q);
  }
  function stop() {
    if (!ride) return;
    const p = ctx.player;
    const end = ride.to ? B : A, other = ride.to ? A : B;
    const ux = (end.x - other.x) / len, uz = (end.z - other.z) / len;
    p.state.frozen = false;
    p.place(end.x + ux * 1.4, p.pos.y, end.z + uz * 1.4, Math.atan2(ux, uz));
    at = ride.to;
    ride = null;
    ctx.release("quirkZip");
    ctx.play("zipOff", end.x, end.z);
    ctx.avatar.squash(0.4);
  }
  ctx.interact({ q, id: `${q.id}:a`, at: { x: A.x, y: 0, z: A.z }, radius: 2.4, verb: "Ride", enabled: () => !ride, onInteract: () => start(false) });
  ctx.interact({ q, id: `${q.id}:b`, at: { x: B.x, y: 0, z: B.z }, radius: 2.4, verb: "Ride", enabled: () => !ride, onInteract: () => start(true) });
  ctx.on("teleport", () => ride && ((ctx.player.state.frozen = false), (ride = null), ctx.release("quirkZip")));
  const w = new THREE.Vector3();
  return {
    root,
    cull: { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, r: len / 2 + 4 },
    update(dt, t) {
      if (!ride) {
        cable(at ? 0.96 : 0.04, trolley.position);
        return;
      }
      const p = ctx.player;
      ride.t += dt;
      const top = cable(ride.from ? 0.98 : 0.02, w).clone();
      if (ride.phase === 0) {
        // up the tower to the trolley
        const k = Math.min(1, ride.t / 0.6);
        p.pos.set(ride.foot.x + (top.x - ride.foot.x) * ease(k), ride.foot.y + (top.y - HANG - ride.foot.y) * ease(k), ride.foot.z + (top.z - ride.foot.z) * ease(k));
        trolley.position.copy(top);
        if (k >= 1) (ride.phase = 1), (ride.t = 0);
      } else if (ride.phase === 1) {
        // along the cable, a little sway
        const k = Math.min(1, ride.t / ride.secs);
        const u0 = ride.from ? 0.98 : 0.02, u1 = ride.to ? 0.98 : 0.02;
        const u = u0 + (u1 - u0) * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2) * 0.15 + (u1 - u0) * k * 0.85;
        cable(u, trolley.position);
        p.pos.copy(trolley.position);
        p.pos.y -= HANG;
        const sway = Math.sin(t * 5) * 0.12 * Math.sin(k * Math.PI);
        p.pos.x += Math.cos(p.state.yaw) * sway;
        p.pos.z -= Math.sin(p.state.yaw) * sway;
        ride.whir -= dt;
        if (ride.whir <= 0) {
          ride.whir = 0.2;
          ctx.play("zipWhir", trolley.position.x, trolley.position.z, { k });
          if (!ctx.reduced()) ctx.fx.sparks(trolley.position.x, trolley.position.y, trolley.position.z, "#9fe0ff", 3);
        }
        if (k >= 1) (ride.phase = 2), (ride.t = 0), ride.foot.copy(p.pos);
      } else {
        // let go: drop to the ground
        const end = ride.to ? B : A;
        const k = Math.min(1, ride.t / 0.45);
        p.pos.set(ride.foot.x + (end.x - ride.foot.x) * k * 0.3, ride.foot.y * (1 - k * k), ride.foot.z + (end.z - ride.foot.z) * k * 0.3);
        if (k >= 1) stop();
      }
    },
    active: () => Boolean(ride),
    dispose: stop,
  };
}

// --- the Mega Beach Ball ---------------------------------------------------------------------------------------------------------
// One ball an island, in the same place on every screen in an instance (game/meta/quirks.mjs): a kick (or a bounce on
// top) goes to the server, which stamps it with its time, keeps it and passes it to everyone there, the kicker too;
// every screen rolls the ball from that kick by the same fixed steps (BALL_STEP, whatever its frame rate, and catching
// up after a pause), so it comes to rest on the same spot everywhere. The kicker's screen then says where it stopped
// (a rest frame: the server's last word on it), and a screen that comes into the instance asks for the last word and
// rolls the ball on by its age. Two kicks at once: the server's order wins (the later stamp), on every screen.
// Off an island it floats: on the sea's rest level (WATER_Y, the same on every screen; the waves only rock how it's
// drawn). E kicks it, or throws it when it's in your hands; holding E picks it up (a hold frame: every screen draws
// it over that player's head), and holding E again puts it down.
const BALL_STEP = 1 / 90; // s: one step of the ball's roll
const BALL_CATCHUP = 900; // steps at most a frame (10 s of roll): a long catch-up spreads over a few frames
const BALL_EVERY = 550; // ms between our ball frames at most (the server lets 2 a second through: a dribble is batched)
const BALL_SINK = 0.35; // m: how deep a floating ball's bottom sits in the sea at rest (it's mostly air)
const BALL_CARRY = 100; // m from home a held ball goes at most: further, it's put down
const BALL_THROW = { speed: 16, up: 9, max: 38 }; // m/s: a throw from overhead (the server takes 40 at most)
function ball(ctx, q) {
  const R = 1;
  const m = M.ball(R);
  const root = m.root;
  const home = new THREE.Vector3(q.x, (q.y ?? 0) + R, q.z); // (on its ground: an island's is 0, Sendy Beach's its sand)
  const p = home.clone(), v = new THREE.Vector3();
  root.position.copy(p);
  let asleep = true, gone = 0, away = 0, squash = 0, lastKick = 0, quiet = false, wet = false, lastG = 0;
  // the roll's clock (base: performance.now() at its step 0; steps: how many done), the last word's stamp, and
  // whether the last kick applied was ours (then our screen says where it stops)
  // want: the frame we owe the server ("kick": our latest touch, "rest": where it stopped), sent BALL_EVERY apart
  // kickSt: the stamp of the kick it's rolling from (a rest says which kick it settles: the server drops a stale one)
  // holder: who has it in their hands ("me", another player's id, or null); holdP: where the last hold frame said it
  // was (a screen that can't see the holder drops it from there, as every such screen does); free: dropped so
  const N = { base: 0, steps: 0, st: -1, kickSt: 0, mine: false, pending: 0, foreign: false, askKey: "", glide: null, want: null, sentAt: -1e9, retry: false, holder: null, holdP: new THREE.Vector3(), free: false, last: new THREE.Vector3() };
  const probe = new THREE.Vector3(), axis = new THREE.Vector3(), qq = new THREE.Quaternion(), from = new THREE.Vector3();
  function homeAgain(quietly = false) {
    hold(null);
    wet = false;
    p.copy(home);
    v.set(0, 0, 0);
    asleep = true;
    gone = 0;
    away = 0;
    N.glide = null;
    if (!quietly && root.visible) ctx.fx.warp(home.x, 0, home.z, "#ff2bd6");
  }
  /** Starts the roll from p, v now (age: seconds it has already rolled, from a stamp). */
  function restart(age = 0) {
    asleep = false;
    gone = 0;
    away = 0;
    N.glide = null;
    N.base = performance.now() - age * 1000;
    N.steps = 0;
    lastG = ctx.colliders.ground(p.x, p.z, p.y - R + 0.3, 0.6); // (from where it starts: the same on every screen)
  }
  const exact = () => (p.set(r2(p.x), r2(p.y), r2(p.z)), v.set(r2(v.x), r2(v.y), r2(v.z)));
  /** Our own kick or bounce: rolled here at once, and owed to the server (flush sends it as soon as it may). */
  function mine() {
    exact();
    restart();
    N.mine = true;
    N.foreign = false;
    N.retry = false;
    N.want = "kick";
    flush();
  }
  /**
   * Sends the frame we owe, if it's time: a kick goes as the ball is now (rounded, and rolled on from those very
   * numbers here too, so every screen starts alike), a rest as where it stopped. A guest's goes nowhere (nobody sees
   * a guest): its ball is its own until the next shared kick puts it right.
   */
  function flush() {
    if (!N.want || performance.now() - N.sentAt < BALL_EVERY) return;
    const kind = N.want;
    N.want = null;
    N.sentAt = performance.now();
    let ok;
    if (kind === "hold") {
      if (N.holder !== "me") return;
      ok = ctx.send(q, 4, { p: [r2(p.x), r2(p.y), r2(p.z)], v: [0, 0, 0] });
      N.holdP.set(r2(p.x), r2(p.y), r2(p.z));
    } else if (kind === "kick" && !asleep) {
      exact();
      restart();
      ok = ctx.send(q, 0, { p: [p.x, p.y, p.z], v: [v.x, v.y, v.z] });
    } else ok = ctx.send(q, 1, { p: [r2(p.x), r2(p.y), r2(p.z)], v: [0, 0, 0], of: N.kickSt });
    if (!ok) N.mine = false;
    N.pending = ok ? performance.now() : 0;
  }
  function kick(dx, dz, speed, up) {
    v.x = dx * speed;
    v.z = dz * speed;
    v.y = Math.max(v.y, up);
    squash = 0.25;
    lastKick = performance.now();
    ctx.play("kick", p.x, p.z);
    ctx.found(q);
    mine();
  }
  /** Is it in the hands of someone this screen can see (then nobody else can touch it)? */
  const theirs = () => N.holder !== null && N.holder !== "me" && !N.free;
  // E: a kick, or a throw when it's in your hands; held: picked up, or put down (the prompt says both, and outranks
  // everything else while it's in your hands)
  const act = ctx.interact({
    q,
    at: () => p,
    radius: 2.9,
    verb: "Kick",
    hold: "pick up",
    get priority() {
      return N.holder === "me" ? 5 : 0.1;
    },
    enabled: () => !theirs(),
    onHold: () => grab(),
    onInteract: () => {
      if (N.holder === "me") return letGo(true);
      const y = ctx.player.yaw;
      kick(Math.sin(y), Math.cos(y), 15, 8);
      ctx.avatar.gesture("Cheer", 0.6);
      if (!ctx.reduced()) ctx.fx.sparks(p.x, p.y, p.z, "#c6f000", 10);
    },
  });
  /** At rest on the sea (it rides the drawn waves then). */
  const afloat = () => asleep && N.holder === null && Math.abs(p.y - (WATER_Y - BALL_SINK + R)) < 0.05;
  /** Who has it now: the prompt follows ("Throw" in your hands). */
  function hold(who) {
    N.holder = who;
    N.free = false;
    N.last.x = NaN; // (no warp to see before its first carried frame)
    if (act && typeof act === "object") (act.verb = who === "me" ? "Throw" : "Kick"), (act.hold = who === "me" ? "put down" : "pick up");
  }
  /** Overhead, a little in front: where a ball in the hands of someone at pos facing yaw is. */
  const overhead = (pos, yaw, out) => out.set(pos.x + Math.sin(yaw) * 0.35, pos.y + 1.75 + R * 0.85, pos.z + Math.cos(yaw) * 0.35);
  /** E held: picks it up when it's in reach, or puts it down from your hands. False: it isn't (out of reach). */
  function grab() {
    if (N.holder === "me") return letGo(false), true;
    const pl = ctx.player, pp = pl.pos;
    if (!root.visible || theirs() || pl.state.frozen || ctx.busy?.()) return false;
    if (Math.hypot(p.x - pp.x, p.z - pp.z) > 2.9 || Math.abs(p.y - pp.y) > 3 || p.distanceTo(home) > BALL_CARRY - 2) return false;
    hold("me");
    v.set(0, 0, 0);
    asleep = true;
    gone = 0;
    away = 0;
    N.glide = null;
    overhead(pp, pl.yaw, p);
    N.holdP.copy(p);
    ctx.avatar.gesture("Cheer", 0.5);
    ctx.play("kick", p.x, p.z, { v: 0.4 });
    ctx.found(q);
    N.mine = false;
    N.foreign = false;
    N.retry = false;
    N.want = "hold";
    flush();
    return true;
  }
  /** Out of your hands: thrown (E), or put down in front of you (E held, or carried too far). */
  function letGo(throwIt) {
    const pl = ctx.player, y = pl.yaw, fx = Math.sin(y), fz = Math.cos(y);
    hold(null);
    if (throwIt) {
      overhead(pl.pos, y, p);
      const cam = ctx.world?.cam;
      if (cam?.aiming) {
        // the crosshair's views: thrown along the crosshair's ray (a little lift for the drop), your speed added
        const d = cam.aim().dir;
        v.set(d.x * BALL_THROW.speed * 1.15 + (pl.vel?.x ?? 0), d.y * BALL_THROW.speed * 1.15 + BALL_THROW.up * 0.45 + Math.max(0, pl.vel?.y ?? 0), d.z * BALL_THROW.speed * 1.15 + (pl.vel?.z ?? 0));
      } else v.set(fx * BALL_THROW.speed + (pl.vel?.x ?? 0), BALL_THROW.up + Math.max(0, pl.vel?.y ?? 0), fz * BALL_THROW.speed + (pl.vel?.z ?? 0));
      if (v.length() > BALL_THROW.max) v.setLength(BALL_THROW.max);
      ctx.avatar.gesture("Cheer", 0.6);
      if (!ctx.reduced()) ctx.fx.sparks(p.x, p.y, p.z, "#c6f000", 10);
    } else {
      p.set(pl.pos.x + fx * (R + 0.8), pl.pos.y + R + 0.4, pl.pos.z + fz * (R + 0.8));
      v.set(fx * 1.2, 0, fz * 1.2);
    }
    squash = 0.25;
    lastKick = performance.now();
    ctx.play("kick", p.x, p.z, { v: throwIt ? 1 : 0.4 });
    mine();
  }
  function step(h) {
    v.y -= 18 * h;
    // the sea, from where it is before this step's move: a beach ball floats (lifted by how deep it's in, the bob
    // and the glide damped by the water); lastG: the ground under it a step ago (none: the sea's)
    const sink = WATER_Y - (p.y - R);
    const was = wet;
    wet = lastG < WATER_Y && sink > 0;
    if (wet) {
      if (!was && v.y < -3 && !quiet) {
        ctx.world?.ocean?.splash?.(p.x, p.z, Math.min(1, -v.y / 12), ctx.reduced());
        if (ctx.vol(p.x, p.z) > 0.2) ctx.play("kick", p.x, p.z, { v: Math.min(0.6, -v.y / 20) * ctx.vol(p.x, p.z) });
      }
      v.y += ((18 * Math.min(sink, 1.2)) / BALL_SINK) * h;
      v.y *= Math.max(0, 1 - 5 * h);
      const glide = Math.max(0, 1 - 0.7 * h);
      v.x *= glide;
      v.z *= glide;
    }
    const drag = Math.max(0, 1 - 0.25 * h);
    v.x *= drag;
    v.z *= drag;
    p.addScaledVector(v, h);
    // walls: push out and bounce off
    probe.set(p.x, 0, p.z);
    if (ctx.colliders.push(probe, R * 0.9, p.y - R + 0.1, p.y + R)) {
      const nx = probe.x - p.x, nz = probe.z - p.z, nl = Math.hypot(nx, nz) || 1;
      const dot = (v.x * nx + v.z * nz) / nl;
      if (dot < 0) {
        v.x -= (1.6 * dot * nx) / nl;
        v.z -= (1.6 * dot * nz) / nl;
      }
      p.x = probe.x;
      p.z = probe.z;
    }
    // the ground: bounce, then roll
    const g = ctx.colliders.ground(p.x, p.z, p.y - R + 0.3, 0.6);
    if (g > -Infinity && p.y - R <= g) {
      p.y = g + R;
      if (v.y < -2.5) {
        v.y = -v.y * 0.55;
        if (!quiet) {
          squash = Math.min(0.25, -v.y * 0.02);
          if (ctx.vol(p.x, p.z) > 0.2) ctx.play("kick", p.x, p.z, { v: Math.min(1, -v.y / 10) * ctx.vol(p.x, p.z) });
        }
      } else v.y = 0;
      const roll = Math.max(0, 1 - 0.9 * h);
      v.x *= roll;
      v.z *= roll;
    }
    if (wet) shore();
    lastG = g;
    // rolling: turn with the distance covered
    const hs = Math.hypot(v.x, v.z);
    if (hs > 0.01) {
      axis.set(v.z, 0, -v.x).normalize();
      qq.setFromAxisAngle(axis, (hs * h) / R);
      root.quaternion.premultiply(qq);
    }
    return g;
  }
  // the islands' rock at the waterline (layout.js's field, the same on every screen): a floating ball is pushed off it
  const LAY = ctx.world?.layout;
  const field = (x, z) => {
    let f = 99;
    for (const r of LAY.regionIds) f = Math.min(f, LAY.field(r, x, z));
    return f;
  };
  function shore() {
    if (!LAY?.field || !LAY.regionIds) return;
    const f = field(p.x, p.z), want = 0.6 + R * 0.9; // the top slab's bevel bulges 0.6 m out
    if (f >= want) return;
    let gx = field(p.x + 0.5, p.z) - field(p.x - 0.5, p.z), gz = field(p.x, p.z + 0.5) - field(p.x, p.z - 0.5);
    const gl = Math.hypot(gx, gz);
    if (gl < 1e-6) return;
    gx /= gl;
    gz /= gl;
    p.x += gx * (want - f);
    p.z += gz * (want - f);
    const dot = v.x * gx + v.z * gz;
    if (dot < 0) (v.x -= 1.5 * dot * gx), (v.z -= 1.5 * dot * gz);
  }
  /** One fixed step of the roll: coming to rest on the ground or afloat (lost under the sea: home after a moment). */
  function tick() {
    const g = step(BALL_STEP);
    if (p.y < WATER_Y - 6) {
      gone += BALL_STEP;
      if (p.y < -12 || gone > 2.5) return homeAgain(quiet), stopped();
    } else gone = 0;
    if (Math.hypot(v.x, v.z) < 0.08 && Math.abs(v.y) < 0.05) {
      const onGround = g > -Infinity && p.y - R - g < 0.02, afloat = wet && Math.abs(WATER_Y - (p.y - R) - BALL_SINK) < 0.02;
      if (!onGround && !afloat) return;
      if (afloat) p.y = WATER_Y - BALL_SINK + R;
      v.set(0, 0, 0);
      asleep = true;
      stopped();
    }
  }
  /** It came to rest: if the last kick was ours, our screen tells the server where (the instance's last word). */
  function stopped() {
    if (!N.mine) return;
    N.mine = false;
    N.want = "rest";
  }
  /** At rest, away from home: after 150 s it pops back (counted on the roll's clock, the same everywhere). */
  function idle(secs) {
    if (p.distanceTo(home) <= 6 || (N.holder !== null && !N.free)) return;
    away += secs;
    if (away > 150) homeAgain();
  }
  /** Rolls on to now: the steps the clock says are due, BALL_CATCHUP at most a frame. */
  function advance() {
    const due = Math.floor((performance.now() - N.base) / 1000 / BALL_STEP) - N.steps;
    if (due <= 0) return;
    if (asleep) {
      idle(due * BALL_STEP);
      N.steps += due;
      return;
    }
    const n = Math.min(due, BALL_CATCHUP);
    quiet = n > 4; // a catch-up makes no sound
    let i = 0;
    while (i < n && !asleep) tick(), i++;
    quiet = false;
    N.steps += asleep ? due : i;
    if (asleep && due > i) idle((due - i) * BALL_STEP);
  }
  /** A frame from the server (anyone's, ours echoed too), or one from an old server with no stamp. */
  function take(msg, ours) {
    if (msg.k === 2) return; // someone's question (an old server passes them round)
    // the answer to our ask is no echo, even when the last word is our own (from before a reload)
    if (ours && Number.isFinite(msg.now)) ours = false;
    if (msg.k === 3) {
      // the answer to our ask: the server has no word on this ball in this instance, so it's at home
      if (N.st < 0 && !N.pending && p.distanceToSquared(home) > 0.01) homeAgain(true);
      return;
    }
    const st = Number.isFinite(msg.st) ? msg.st : null;
    if (st !== null) {
      if (st <= N.st) return;
      N.st = st;
      if (msg.k === 0) N.kickSt = st;
    }
    if (ours) {
      // our own kick back with its stamp: already rolling from those very numbers, unless someone else's came between
      const was = N.foreign;
      N.pending = 0;
      N.foreign = false;
      if (!was) return;
      N.mine = msg.k === 0; // ours is the last word after all (the server's order): our screen says where it stops
    } else if (N.pending) N.foreign = true;
    if (!Array.isArray(msg.p) || !Array.isArray(msg.v) || msg.p.length !== 3 || msg.v.length !== 3) return;
    from.set(msg.p[0], msg.p[1], msg.p[2]);
    if (from.distanceTo(home) > 160) return;
    const age = st !== null && Number.isFinite(msg.now) ? Math.max(0, (msg.now - st) / 1000) : 0;
    if (!ours) (N.mine = false), (N.want = null);
    if (msg.k === 4) {
      // in someone's hands: ours (our own, back after another's came between, or from before a reload), or theirs
      const me = ours || (msg.id != null && msg.id === ctx.link?.id);
      hold(me ? "me" : msg.id ?? null);
      N.holdP.copy(from);
      p.copy(from);
      v.set(0, 0, 0);
      asleep = true;
      gone = 0;
      away = 0;
      N.glide = null;
      if (me) N.mine = false;
      return;
    }
    hold(null);
    if (msg.k === 1) {
      // where it came to rest: there, gently if it's in sight and near (screens that rolled the same are already there)
      v.set(0, 0, 0);
      const d = p.distanceTo(from);
      N.glide = root.visible && d > 0.05 && d < 12 ? { a: root.position.clone(), t: 0 } : null;
      p.copy(from);
      asleep = true;
      gone = 0;
      away = 0;
      N.base = performance.now() - age * 1000;
      N.steps = 0;
      advance();
      return;
    }
    p.copy(from);
    v.set(msg.v[0], msg.v[1], msg.v[2]);
    restart(age);
    if (age < 0.5) {
      squash = 0.25;
      ctx.play("kick", p.x, p.z);
    }
    advance();
  }
  return {
    root,
    cull: { dynamic: () => p, r: 2 },
    at: () => ({ x: p.x, z: p.z }),
    update(dt, t, reduced) {
      // a new instance (or the first look): ask the server for its last word on this ball
      const L = ctx.link;
      if (L.key && L.key !== N.askKey && L.region === (q.net ?? q.region)) { // (a beach ball's is the mountains' shard)
        N.askKey = L.key;
        N.st = -1;
        ctx.ask(q);
      }
      // our frame never came back (the server dropped it, or the link fell over): if nobody else's came either, say
      // where the ball is now, once; if someone else's did, that stands
      if (N.pending && performance.now() - N.pending > 2500) {
        N.pending = 0;
        if (!N.foreign && !N.retry && !N.want) (N.retry = true), (N.mine = N.holder !== "me"), (N.want = N.holder === "me" ? "hold" : asleep ? "rest" : "kick");
        N.foreign = false;
      }
      // in someone's hands: over their head (carried too far, or out of sight: dropped from the last hold frame's spot)
      const pl = ctx.player, pp = pl.pos;
      if (N.holder === "me") {
        overhead(pp, pl.yaw, from);
        const jump = from.distanceTo(N.last) > 8; // a warp, not a walk
        N.last.copy(from);
        if (from.distanceTo(home) > BALL_CARRY) {
          if (jump) (hold(null), p.copy(N.holdP), v.set(0, 0, 0), restart());
          else letGo(false);
        } else {
          p.copy(from);
          // said again now and then while it's carried (where the screens that lose sight of you drop it)
          if (!N.want && p.distanceTo(N.holdP) > 1.5 && performance.now() - N.sentAt > 1000) N.want = "hold";
        }
      } else if (N.holder !== null) {
        const e = ctx.entity?.(N.holder);
        if (e?.root && e.root.position.distanceTo(home) <= BALL_CARRY) {
          overhead(e.root.position, e.root.rotation.y, p);
          N.free = false;
          asleep = true;
        } else if (!N.free) {
          N.free = true;
          p.copy(N.holdP);
          v.set(0, 0, 0);
          restart();
        }
      }
      flush();
      // you run into it: a kick away from you; you land on top: a bounce (not while it's in anyone's hands)
      const dx = p.x - pp.x, dz = p.z - pp.z, d = Math.hypot(dx, dz);
      if (!theirs() && N.holder !== "me" && d < R + 0.5 && pp.y < p.y + R - 0.1 && pp.y + 1.7 > p.y - R && performance.now() - lastKick > 250 && !pl.state.frozen) {
        if (pp.y > p.y + 0.35 && pl.vel.y <= 0) {
          pl.vel.y = 11;
          pl.state.grounded = false;
          pl.state.jumps = 0;
          v.y = -3;
          squash = 0.3;
          ctx.play("boing", p.x, p.z, { v: 0.6 });
          lastKick = performance.now();
          mine();
        } else {
          const sp = Math.max(4.5, pl.state.speed * 1.3 + 2);
          kick(dx / (d || 1), dz / (d || 1), sp, 2 + sp * 0.3);
        }
      }
      squash = Math.max(0, squash - dt);
      const k = squash > 0 ? Math.sin((squash / 0.3) * Math.PI) * 0.18 : 0;
      root.scale.set(1 + k, 1 - k, 1 + k);
      advance();
      if (N.glide) {
        // a screen that rolled a little differently slides over to where the server says it stopped
        N.glide.t = Math.min(1, N.glide.t + dt / 0.5);
        root.position.lerpVectors(N.glide.a, p, N.glide.t * N.glide.t * (3 - 2 * N.glide.t));
        if (N.glide.t >= 1) N.glide = null;
      } else root.position.copy(p);
      // afloat, it rides the waves as they're drawn here (only the drawing: the roll keeps the rest level)
      if (afloat()) root.position.y += (ctx.world?.ocean?.surfaceAt?.(p.x, p.z) ?? WATER_Y) - WATER_Y;
      void t;
      void reduced;
    },
    remote: (msg) => take(msg, false),
    /** Our own frame, back from the server with its stamp. */
    echo: (msg) => take(msg, true),
    /** Where the ball is now, and the server's last word on it (tests). */
    state: () => ({ p: [p.x, p.y, p.z], v: [v.x, v.y, v.z], asleep, st: N.st, mine: N.mine, steps: N.steps, holder: N.holder, wet }),
    active: () => !asleep || N.holder !== null || afloat() || Boolean(N.glide || N.want || N.pending),
  };
}

// --- the Big Gong ------------------------------------------------------------------------------------------------------------------
function gong(ctx, q) {
  const m = M.gong();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 1.75, hd: 0.36, y0: 0, y1: 3.8, walk: false, wall: true } });
  const front = lw(q, 0, 1.9);
  let swing = 0, cool = 0;
  function bang(off, local) {
    swing = 2.2;
    cool = 2.5;
    const c = lw(q, 0, 0.3);
    if (off) {
      ctx.play("quack", q.x, q.z);
      ctx.ducks.launch(c.x, 2, c.z, Math.sin(q.ry) * 4 + rnd(-1, 1), 7, Math.cos(q.ry) * 4 + rnd(-1, 1));
      ctx.float(c.x, 3.6, c.z, "…quack?", "info");
    } else {
      ctx.play("gong", q.x, q.z);
      ctx.float(c.x, 4.2, c.z, "BWONNNG", "gold");
    }
    ctx.rings.ring(q.x, 0.1, q.z, "#ffb340", 1, 12, 1.1);
    ctx.rings.ring(c.x, 1.95, c.z, "#ffb340", 0.8, 3.5, 0.6, true);
    if (ctx.youNear(q.x, q.z, 18)) ctx.shake(0.35);
    if (local) {
      ctx.found(q);
      ctx.send(q, off ? 1 : 0);
    }
  }
  ctx.interact({
    q,
    at: { x: front.x, y: 0, z: front.z },
    radius: 2.6,
    verb: "Bang",
    onInteract: () => (cool > 0 ? null : bang(Math.random() < 1 / 10, true)),
  });
  return {
    root,
    update(dt, t) {
      cool = Math.max(0, cool - dt);
      swing = Math.max(0, swing - dt);
      const k = swing / 2.2;
      m.hang.rotation.x = -Math.sin((2.2 - swing) * 7) * 0.22 * k * k;
      const w = Math.sin(t * 38) * 0.035 * k;
      m.disc.scale.set(1 + w, 1 - w, 1);
    },
    remote: (msg) => bang(msg.k === 1, false),
  };
}

// --- the Selfie Spot -------------------------------------------------------------------------------------------------------------------
function selfie(ctx, q) {
  const m = M.selfie();
  const root = placeAt(m.root, q);
  const foot = lw(q, 0, 3.6);
  let busy = false, restore = null, timers = [];
  ctx.interact({
    q,
    at: { x: foot.x, y: 0, z: foot.z },
    radius: 2.3,
    verb: "Strike a pose at",
    enabled: () => !busy,
    onInteract: () => pose(),
  });
  function pose() {
    if (busy || ctx.busy()) return;
    busy = true;
    const w = ctx.world, p = ctx.player;
    const yaw = Math.atan2(q.x - foot.x, q.z - foot.z);
    p.place(foot.x, 0.6, foot.z, yaw);
    const cs = w.cam.state;
    restore = { dist: cs.dist, pitch: cs.pitch };
    cs.dist = 6.4;
    cs.pitch = 0.07;
    w.cam.face(yaw);
    w.cam.snap(p);
    w.cam.face(yaw);
    ctx.hold("quirkSelfie");
    ctx.found(q);
    const gest = ["Cheer", "Wave", "Dance"][Math.floor(Math.random() * 3)];
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    ["3", "2", "1"].forEach((n, i) =>
      at(250 + i * 700, () => {
        ctx.play("tick3", q.x, q.z);
        ctx.float(foot.x, 2.7, foot.z, n, "gold");
        if (n === "1") ctx.avatar.gesture(gest, 2);
      }),
    );
    at(250 + 3 * 700, () => {
      ctx.play("tick3", q.x, q.z, { last: true });
      ctx.play("shutter", q.x, q.z);
      ctx.flash();
    });
    at(250 + 3 * 700 + 450, () => {
      ctx.release("quirkSelfie");
      w.setPhoto(true);
      ctx.toast("📸 Photo mode: Save keeps the picture, Esc steps out");
      busy = false;
    });
  }
  return {
    root,
    update() {
      // photo mode over: the camera goes back to how you had it
      if (restore && !busy && !ctx.world.photo) {
        const cs = ctx.world.cam.state;
        cs.dist = restore.dist;
        cs.pitch = restore.pitch;
        restore = null;
      }
    },
    active: () => busy || Boolean(restore),
    dispose() {
      timers.forEach(clearTimeout);
      if (busy) ctx.release("quirkSelfie");
    },
  };
}

// --- Biscuit the Napping Cat -------------------------------------------------------------------------------------------------------------
function cat(ctx, q) {
  const m = M.cat();
  ctx.collide({ circle: { x: q.x, z: q.z, r: 0.8, y0: 0, y1: 0.22, walk: true, wall: false } });
  const naps = q.naps?.length ? q.naps : [{ x: q.x, z: q.z }];
  // the cushion stays put; the cat lives in the world's frame (she moves between naps)
  const body = m.body;
  m.root.remove(body);
  const root = new THREE.Group();
  root.add(placeAt(m.root, q), body);
  let nap = 0, state = "sleep", t0 = 0, petCool = 0, startle = 0, from = null, to = null;
  const placeBody = (n) => {
    body.position.set(naps[n].x, n === 0 ? 0.2 : 0.02, naps[n].z);
    body.rotation.y = q.ry + n * 1.7;
  };
  placeBody(0);
  const zzz = ctx.label(body, "z z Z", { y: 1.25, cls: "quirk-zzz", far: 28 });
  function wake() {
    if (state !== "sleep" || startle > 0) return;
    state = "startled";
    t0 = 0;
    m.sleepy.visible = false;
    m.awake.visible = true;
    ctx.play("meow", body.position.x, body.position.z);
    ctx.bang(body, 1.3);
    from = body.position.clone();
    nap = (nap + 1) % naps.length;
    to = new THREE.Vector3(naps[nap].x, nap === 0 ? 0.2 : 0.02, naps[nap].z);
    ctx.found(q, true);
  }
  ctx.interact({
    q,
    at: () => body.position,
    radius: 2.1,
    verb: "Pet",
    label: "Biscuit",
    enabled: () => state === "sleep",
    onInteract: () => {
      if (petCool > 0) return;
      petCool = 3;
      ctx.play("purr", body.position.x, body.position.z);
      for (let i = 0; i < 3; i++) setTimeout(() => ctx.float(body.position.x + rnd(-0.4, 0.4), 1.2 + i * 0.2, body.position.z + rnd(-0.4, 0.4), "♥", "love"), i * 220);
      ctx.found(q);
      ctx.xpDaily("cat", 2, q);
      t0 = 0;
      state = "purr";
    },
  });
  ctx.on("pound", ({ p }) => Math.hypot(p.x - body.position.x, p.z - body.position.z) < 9 && wake());
  return {
    root,
    cull: { x: q.x, z: q.z, r: 22 },
    update(dt, t, reduced) {
      petCool = Math.max(0, petCool - dt);
      startle = Math.max(0, startle - dt);
      const pl = ctx.player, pp = pl.pos;
      const d = Math.hypot(pp.x - body.position.x, pp.z - body.position.z);
      if (state === "sleep") {
        // a runner, a nitro or a low flyer close by wakes her
        const loud = (pl.state.speed > 6.5 && d < 5.5) || (pl.nitro.active > 0 && d < 9) || (pl.flying && d < 4 && pp.y < 4);
        if (loud) wake();
        const br = reduced ? 0 : Math.sin(t * 1.6) * 0.03;
        body.scale.set(1 + br, 1 + br * 1.3, 1);
        zzz.el.hidden = d > 26;
      } else zzz.el.hidden = true;
      if (state === "purr") {
        t0 += dt;
        body.rotation.z = reduced ? 0 : Math.sin(t * 30) * 0.03;
        if (t0 > 1.4) (state = "sleep"), (body.rotation.z = 0);
      }
      if (state === "startled") {
        t0 += dt;
        if (t0 < 0.45) body.position.y = from.y + Math.sin((t0 / 0.45) * Math.PI) * 0.7;
        else if (t0 < 2.1) {
          const k = (t0 - 0.45) / 1.65;
          body.position.lerpVectors(from, to, ease(Math.min(1, k)));
          body.position.y += Math.abs(Math.sin(k * Math.PI * 5)) * 0.25;
          body.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
          if (Math.random() < dt * 14) ctx.fx.dust(body.position.x, 0, body.position.z, 2);
        } else if (t0 > 3) {
          state = "sleep";
          startle = 6;
          m.sleepy.visible = true;
          m.awake.visible = false;
          body.position.copy(to);
        }
      }
    },
    active: () => state !== "sleep",
    dispose() {
      zzz.remove();
    },
  };
}

// --- DO NOT PRESS -------------------------------------------------------------------------------------------------------------------------------
function dnp(ctx, q) {
  const m = M.dnp();
  const root = placeAt(m.root, q);
  ctx.collide({ box: { x: q.x, z: q.z, ry: q.ry, hw: 0.45, hd: 0.45, y0: 0, y1: 1.05, walk: true, wall: true } });
  let press = 0, cool = 0, broken = 0, quiet = 0, grow = 1;
  function show(step) {
    const s = DNP_STEPS[Math.min(step, DNP_STEPS.length - 1)];
    m.sign.set(s.sign, step >= 7 ? { fg: "#ff2448", edge: "#ffd23a" } : {});
    grow = step >= 2 && step < 7 ? 1 + Math.min(3, step - 1) * 0.35 : 1;
  }
  function act(step, local, who = null) {
    press = 0.3;
    quiet = 25;
    show(step);
    const s = DNP_STEPS[Math.min(step, DNP_STEPS.length - 1)];
    const target = who != null ? ctx.entity(who) : null;
    const tp = local ? ctx.player.pos : target?.root.position ?? new THREE.Vector3(q.x, 0, q.z);
    if (step <= 2) ctx.play("buzz", q.x, q.z);
    if (step === 3) {
      for (let i = 0; i < 10; i++) setTimeout(() => ctx.ducks.launch(tp.x + rnd(-3, 3), tp.y + rnd(5, 8), tp.z + rnd(-3, 3), rnd(-1, 1), rnd(-2, 0), rnd(-1, 1)), i * 120);
      ctx.play("squeak", q.x, q.z);
    }
    if (step === 4 && local) ctx.moonGravity(15);
    if (step === 5) {
      if (local) ctx.shrink(null, 20);
      else if (who != null) ctx.shrink(who, 20);
      ctx.play("pop", q.x, q.z);
    }
    if (step === 6) {
      ctx.play("alarm", q.x, q.z);
      ["3…", "2…", "1…"].forEach((n, i) => setTimeout(() => ctx.float(q.x, 2.4, q.z, n, "gold"), i * 800));
      setTimeout(() => {
        ctx.play("pop", q.x, q.z);
        ctx.bits.burst(q.x, 1.4, q.z, 18, 3);
        ctx.float(q.x, 2.2, q.z, "pop.", "info");
        m.sign.set("TOLD\nYOU");
      }, 2500);
    }
    if (step >= 7) {
      ctx.play("sad", q.x, q.z);
      broken = 120;
    }
    if (local && s.say) ctx.float(q.x, 2.6, q.z, s.say, "info");
  }
  ctx.interact({
    q,
    at: { x: q.x, y: 0, z: q.z },
    radius: 2.3,
    verb: "Press",
    label: "DO NOT PRESS",
    onInteract: () => {
      if (broken > 0) return ctx.float(q.x, 2.4, q.z, "OUT OF ORDER", "info");
      if (cool > 0) return;
      cool = 1.2;
      const step = ctx.dnpStep();
      act(step, true);
      ctx.found(q);
      ctx.send(q, step);
    },
  });
  return {
    root,
    update(dt) {
      cool = Math.max(0, cool - dt);
      press = Math.max(0, press - dt);
      if (broken > 0) {
        broken -= dt;
        if (broken <= 0) show(0);
      } else if (quiet > 0) {
        quiet -= dt;
        if (quiet <= 0) show(0);
      }
      const k = press > 0 ? Math.sin((press / 0.3) * Math.PI) : 0;
      const g = m.button.scale.x + (grow - m.button.scale.x) * Math.min(1, dt * 6);
      m.button.scale.set(g, Math.max(0.3, g * (1 - k * 0.6)), g);
    },
    remote: (msg) => act(msg.k, false, msg.id),
  };
}

// --- Quackers, the teleporting duck ----------------------------------------------------------------------------------------------------------------
function duck(ctx, q) {
  const m = M.duck();
  const root = m.root;
  const spots = q.spots;
  let slot = -1, spot = -1, override = null, pop = 0, cool = 0;
  const slotNow = () => Math.floor(Date.now() / DUCK_SLOT_MS);
  function moveTo(i, puff) {
    if (i === spot) return;
    if (puff && spot >= 0) {
      const s = spots[spot];
      ctx.fx.sparks(s.x, 1, s.z, "#ffd23a", 18);
      ctx.fx.sparks(s.x, 1, s.z, "#ffffff", 10);
    }
    spot = i;
    const s = spots[i];
    root.position.set(s.x, 0, s.z);
    root.rotation.y = s.ry;
    pop = 0.5;
    if (puff) ctx.fx.warp(s.x, 0, s.z, "#ffd23a");
  }
  const where = () => {
    const sl = slotNow();
    if (sl !== slot) {
      slot = sl;
      override = null;
    }
    return override ?? duckSpotFor(slot, spots.length);
  };
  moveTo(where(), false);
  function honk(local, to) {
    if (local) {
      if (cool > 0) return;
      cool = 3;
      // somewhere else: another island if it can
      const cur = spots[spot];
      const others = spots.map((s, i) => i).filter((i) => i !== spot && spots[i].region !== cur.region);
      to = others.length ? others[Math.floor(Math.random() * others.length)] : (spot + 1) % spots.length;
      ctx.send(q, to, { at: [cur.x, cur.z] });
      ctx.found(q);
      const st = ctx.store();
      st.honks = (st.honks ?? 0) + 1;
      const unlocked = st.honks >= 5 && !st.duckHat;
      if (unlocked) st.duckHat = true;
      ctx.saveStore();
      ctx.float(cur.x, 2.4, cur.z, `HONK! (${st.honks})`, "gold");
      if (unlocked) ctx.sendy("You found Quackers five times: the Duck Hat is yours! Wear it from Menu → Quirk Hunt.", "duck");
      else if (st.honks === 1) ctx.sendy(`Quackers honked and teleported away. He's near ${ctx.nearPlace(spots[to])} now. Find him five times for a Duck Hat.`, "duck");
    }
    ctx.play("quack", root.position.x, root.position.z);
    override = to;
    setTimeout(() => moveTo(to, true), 250);
  }
  ctx.interact({ q, at: () => root.position, radius: 2.6, verb: "Honk", label: "Quackers", onInteract: () => honk(true) });
  return {
    root,
    cull: { dynamic: () => root.position, r: 4 },
    update(dt, t, reduced) {
      cool = Math.max(0, cool - dt);
      const want = where();
      if (want !== spot) moveTo(want, true);
      pop = Math.max(0, pop - dt);
      const k = pop > 0 ? 1 - pop / 0.5 : 1;
      const s = k < 1 ? Math.sin(k * Math.PI * 0.5) * 1.15 - Math.sin(k * Math.PI) * 0.15 : 1;
      root.scale.setScalar(Math.max(0.01, s));
      root.position.y = reduced ? 0 : Math.abs(Math.sin(t * 2.5)) * 0.12;
      const pp = ctx.player.pos;
      const d = Math.hypot(pp.x - root.position.x, pp.z - root.position.z);
      if (d < 9) {
        let a = Math.atan2(pp.x - root.position.x, pp.z - root.position.z) - root.rotation.y;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        root.rotation.y += a * Math.min(1, dt * 3);
      }
      if (d < 1.4 && cool <= 0 && !ctx.player.state.frozen) honk(true);
    },
    remote(msg) {
      if (Number.isInteger(msg.k) && msg.k >= 0 && msg.k < spots.length) honk(false, msg.k);
    },
    spot: () => spots[spot],
    active: () => true,
  };
}

// --- the Wobble Portal ------------------------------------------------------------------------------------------------------------------------------------
function portal(ctx, q) {
  const m = M.portal();
  const root = placeAt(m.root, q);
  for (const sx of [-1.1, 1.1]) ctx.collide({ circle: { x: lw(q, sx, 0).x, z: lw(q, sx, 0).z, r: 0.3, y0: 0, y1: 0.8, walk: false, wall: true } });
  let cool = 0, side = 0;
  const tmp = new THREE.Vector3();
  function go() {
    if (cool > 0 || ctx.busy()) return;
    cool = 4;
    ctx.found(q);
    ctx.play("portal", q.x, q.z);
    ctx.portalTo(q);
  }
  ctx.interact({ q, at: { x: q.x, y: 0, z: q.z }, radius: 2.4, verb: "Step through", onInteract: go });
  return {
    root,
    update(dt, t) {
      cool = Math.max(0, cool - dt);
      m.uniforms.uTime.value = t;
      // walking through the swirl takes you too
      const pp = ctx.player.pos;
      tmp.set(pp.x - q.x, 0, pp.z - q.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -q.ry);
      const s = Math.sign(tmp.z);
      if (side && s && s !== side && Math.abs(tmp.x) < 1.1 && pp.y < 3.2 && Math.abs(tmp.z) < 1) go();
      side = Math.abs(tmp.z) < 3 ? s : 0;
    },
  };
}

// --- the Grumpy Cloud ----------------------------------------------------------------------------------------------------------------------------------------
function cloud(ctx, q) {
  const m = M.cloud();
  const root = m.root;
  const home = new THREE.Vector3(q.x, 3.9, q.z);
  root.position.copy(home);
  root.rotation.y = q.ry;
  let state = "idle", t0 = 0, happy = false, target = null, flashT = 0, dripT = 0, boltT = 0;
  const want = new THREE.Vector3();
  const moodBrows = (mood) => {
    for (const b of m.brows) b.rotation.z = (mood === "grumpy" ? -0.45 : mood === "happy" ? 0.35 : 0) * b.userData.side;
  };
  moodBrows("idle");
  function poke(isHappy, who, local) {
    state = "follow";
    t0 = 18;
    happy = isHappy;
    target = who; // null: you
    moodBrows(happy ? "happy" : "grumpy");
    ctx.play(happy ? "sunny" : "thunder", root.position.x, root.position.z);
    ctx.float(root.position.x, root.position.y + 1.4, root.position.z, happy ? "☀️ Just kidding!" : "😤 HMPH", happy ? "gold" : "info");
    if (local) {
      ctx.found(q);
      ctx.send(q, happy ? 1 : 0, { at: [root.position.x, root.position.z] });
    }
  }
  ctx.interact({
    q,
    at: () => V.set(root.position.x, 0, root.position.z),
    radius: 3,
    verb: "Poke",
    enabled: () => state === "idle",
    onInteract: () => poke(Math.random() < 1 / 6, null, true),
  });
  return {
    root,
    cull: { dynamic: () => root.position, r: 4 },
    update(dt, t, reduced) {
      const bob = reduced ? 0 : Math.sin(t * 1.3 + q.n) * 0.18;
      if (state === "follow") {
        t0 -= dt;
        const e = target != null ? ctx.entity(target) : null;
        const tp = target == null ? ctx.player.pos : e?.root.position;
        if (!tp || t0 <= 0 || Math.hypot(tp.x - home.x, tp.z - home.z) > 70) {
          state = "home";
          moodBrows("idle");
        } else {
          want.set(tp.x, tp.y + 3.6, tp.z);
          const d = want.distanceTo(root.position);
          if (d > 0.05) root.position.addScaledVector(want.sub(root.position).normalize(), Math.min(d, dt * Math.min(7.5, 1.5 + d * 1.8)));
          // the weather
          const near = ctx.vol(root.position.x, root.position.z);
          if (near > 0.05) {
            if (happy) ctx.bits.rain(root.position.x, root.position.y - 0.6, root.position.z, 1.1, dt * 30, true);
            else ctx.bits.rain(root.position.x, root.position.y - 0.6, root.position.z, 1.1, dt * 60, false);
          }
          dripT -= dt;
          if (dripT <= 0 && near > 0.2) {
            dripT = 0.12;
            ctx.play(happy ? "drip" : "drip", root.position.x, root.position.z, { v: near * 0.6 });
          }
          boltT -= dt;
          if (!happy && boltT <= 0) {
            boltT = rnd(2.5, 4.5);
            flashT = 0.15;
            ctx.play("thunder", root.position.x, root.position.z, { v: 0.6 * near });
            if (near > 0.1) ctx.fx.sparks(root.position.x, root.position.y - 1, root.position.z, "#e8f4ff", 10);
          }
        }
      } else if (state === "home") {
        const d = home.distanceTo(root.position);
        root.position.lerp(home, Math.min(1, dt * 0.8));
        if (d < 0.3) state = "idle";
      }
      flashT = Math.max(0, flashT - dt);
      m.puff.position.y = bob;
      m.puff.scale.setScalar(1 + (flashT > 0 ? 0.12 : 0) + (reduced ? 0 : Math.sin(t * 2.2 + q.n) * 0.025));
    },
    remote(msg) {
      if (state !== "idle") return;
      poke(msg.k === 1, msg.id, false);
    },
    active: () => state !== "idle",
  };
}

export const BUILDERS = { shroom, hodl, hats, rock, disco, mole, cannon, well, zip, ball, gong, selfie, cat, dnp, duck, portal, cloud };
export { KINDS, DUCK_HAT };
