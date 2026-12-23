// Barter Row (realm/citadel/rooms.js "barter", an open room: the covered market down the east avenue, its four stalls
// realm/citadel/art.js TOWN.stall). Haggle Day: at each stall's counter stands a balance scale, the stall's goods on
// one pan and your coins on the other. Haggling is finding the price both sides can live with: the scale swings as the
// price runs between your offer and their ask; stop it level, three times, and the gap closes (a coin crosses the
// counter each time) till you settle. The server sets the scale as you begin (the `haggle` act: its seed) and keeps the
// time; the haggle's work carries your tap times, and the server replays them (realm/citadel/rooms.js haggleScore) for
// how level you stopped it and how few times you missed: its `quality`. Then the stall's sheet opens: on a barter there
// soon after, the trader gives that share of anything you give over the price back as change (rooms.js HAGGLE; never
// under the list price, which is the chain's). The daily wants one real trade too, through that sheet.
//
// The room's frame: Barter Row's middle, +ld east along the avenue. Each stall's props are laid out in its own frame:
// at its scale, +z out over the counter's front towards you, +x along the counter (towards its keeper: KX). Nothing
// stands in front of a counter: the props sit on it (the counter itself is solid now, so you can't walk through it).
import * as THREE from "three";
import { ANCHORS, LAND } from "/realm/citadel/geo.js";
import { HAGGLE_PLAY, STATIONS, haggleMarks, toLocal } from "/realm/citadel/rooms.js";
import { RoomBatch, outdoorMats } from "../room-look.js";

const CY = LAND.center[1];
const TOP = 1.2; // the counter's top
const SCALE_Y = 2.0; // the beam's pivot over the ground
// what each stall weighs out, and the prices a haggle starts from
const GOODS = {
  provisioner: { name: "A loaf and apples", ask: 14, offer: 6 },
  toolwright: { name: "A hammer", ask: 36, offer: 18 },
  armourer: { name: "A helm", ask: 60, offer: 30 },
  curio: { name: "A glass orb", ask: 90, offer: 42 },
};
const tf = (o, ry, x, z) => [o[0] + x * Math.cos(ry) + z * Math.sin(ry), o[1] - x * Math.sin(ry) + z * Math.cos(ry)];

/** A stall's frame in the room: at its scale on the counter, +z to the customers, +x along the counter (KX: to its keeper). */
function stallFrame(room, stall) {
  const A = ANCHORS[stall].at, north = A[1] < CY, s = north ? -1 : 1;
  return {
    stall, north,
    at: toLocal(room, A[0] + 3, A[1] + s * 2.85), // (3 m along from the keeper, the counter's front half)
    counter: toLocal(room, A[0], A[1] + s * 3.0),
    ry: north ? -Math.PI / 2 : Math.PI / 2,
    kx: north ? -1 : 1,
  };
}
function lmesh(fn) {
  const b = new RoomBatch();
  b.at(0, 0);
  fn(b);
  const g = new THREE.Group();
  b.flush(g, outdoorMats(), { shadow: false });
  return g;
}

export default {
  build(k) {
    const b = new RoomBatch();
    for (const st of STATIONS.filter((s) => s.room === k.room.id)) {
      const F = stallFrame(k.room, st.stall), at = (x, z) => { const [lx, ld] = tf(F.at, F.ry, x, z); b.at(lx, ld, F.ry); };
      at(0, 0);
      // the scale's stand (its beam and pans swing: the part's)
      b.put("toon", "box", "#7a4e30", 0, TOP + 0.03, 0, 0.6, 0.06, 0.36);
      b.put("toon", "box", "#c89a3a", 0, TOP + 0.075, 0, 0.44, 0.03, 0.24);
      b.put("toon", "cyl6", "#c89a3a", 0, TOP + 0.42, 0, 0.035, 0.7, 0.035);
      b.put("toon", "sph", "#e8b84a", 0, SCALE_Y + 0.08, 0, 0.045);
      b.put("toon", "cone6", "#c89a3a", 0, SCALE_Y - 0.02, 0, 0.05, 0.08, 0.05, Math.PI);
      // the trader's coin tray (keeper's side) and your purse (the near corner)
      at(F.kx * 0.95, -0.25);
      b.put("toon", "box", "#5a3a7a", 0, TOP + 0.02, 0, 0.36, 0.04, 0.26);
      b.put("toon", "box", "#3a2458", 0, TOP + 0.03, 0, 0.32, 0.03, 0.22);
      for (let j = 0; j < 3; j++) b.put("toon", "cyl", "#ffd23a", -0.08 + j * 0.06, TOP + 0.05 + j * 0.012, 0.03 * (j % 2), 0.05, 0.012, 0.05);
      at(-F.kx * 0.95, 0.28);
      b.put("toon", "sph", "#8a5a3a", 0, TOP + 0.1, 0, 0.13, 0.11, 0.11);
      b.put("toon", "cone6", "#8a5a3a", 0, TOP + 0.24, 0, 0.06, 0.09, 0.06);
      b.put("toon", "tor", "#ffd23a", 0, TOP + 0.2, 0, 0.05, 0.05, 0.3, Math.PI / 2);
      for (let j = 0; j < 3; j++) b.put("toon", "cyl", "#ffd23a", 0.16 + j * 0.05, TOP + 0.008, 0.05 - j * 0.07, 0.045, 0.012, 0.045, 0.1 * j);
      // a hanging price tag from the canopy's edge over the scale: the stall's colour
      at(0, 0.1);
      b.put("toon", "cyl6", "#3a2458", 0, 4.22, 0, 0.008, 2.55, 0.008); // (up to the canopy)
      b.put("toon", "box", "#fff4dc", 0, 2.85, 0, 0.32, 0.2, 0.02);
      b.put("glow", "box", { provisioner: "#8ad43a", toolwright: "#ffd23a", armourer: "#9aa6ff", curio: "#ff6ad5" }[st.stall], 0, 2.85, 0.012, 0.2, 0.05, 0.005);
      // the counter is solid (the stall's own collider stands behind it, so its front stays open)
      k.solid(...F.counter, 13, 1.4, TOP, 0, true, true, F.ry);
    }
    const g = new THREE.Group();
    g.name = "barter-props";
    b.flush(g, outdoorMats());
    k.frame.add(g);
  },
  update(dt, t, k) {
    const T = performance.now() / 1000;
    for (const f of k.state.ticks ?? []) f(dt, T);
  },
  parts: {
    "barter:haggle": (k) => {
      const F = stallFrame(k.room, k.st.stall), S = k.state;
      const g = new THREE.Group();
      k.place(g, F.at[0], F.at[1], F.ry);
      // the beam (pivots at its middle) and its two pans, hung from its ends: the goods on the keeper's side
      const beam = lmesh((bb) => {
        bb.put("toon", "box", "#c89a3a", 0, 0, 0, 1.24, 0.04, 0.045);
        for (const s of [-1, 1]) bb.put("toon", "sph", "#e8b84a", s * 0.62, 0, 0, 0.035);
        bb.put("toon", "cone6", "#e8b84a", 0, 0.11, 0, 0.022, 0.2, 0.022); // its needle
      });
      beam.position.y = SCALE_Y;
      const pan = (fill) => lmesh((bb) => {
        for (let j = 0; j < 3; j++) { const a = (j / 3) * Math.PI * 2; bb.put("toon", "cyl6", "#8a7ab8", Math.cos(a) * 0.09, -0.2, Math.sin(a) * 0.09, 0.005, 0.41, 0.005, Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42); }
        bb.put("toon", "cyl", "#d8a840", 0, -0.41, 0, 0.2, 0.025, 0.2);
        bb.put("toon", "tor", "#c89a3a", 0, -0.4, 0, 0.2, 0.2, 0.22, Math.PI / 2);
        bb.at(0, 0, 0, 1.3, -0.023); // (what it holds, a size up)
        fill?.(bb);
      });
      const goods = pan((bb) => goodsOf(bb, k.st.stall));
      const coins = pan();
      // your offer: a stack of coins on its pan (one mesh, grown from the dish a coin a round)
      const COINS = 6, stack = lmesh((bb) => { for (let j = 0; j < COINS; j++) bb.put("toon", "cyl", "#ffd23a", (j % 2) * 0.035 - 0.018, 0.008 + j * 0.017, 0, 0.065, 0.016, 0.065); });
      stack.position.y = -0.396;
      coins.add(stack);
      const offerOf = (n) => stack.scale.set(1, n / COINS, 1);
      offerOf(2);
      // the coin that crosses the counter when a round settles
      const flyer = lmesh((bb) => bb.put("toon", "cyl", "#ffe066", 0, 0, 0, 0.05, 0.013, 0.05));
      flyer.visible = false;
      g.add(beam, goods, coins, flyer);
      let tilt = 0, want = 0, fly = -1, sway = Math.random() * 6, offer = 2, playing = false, held = 0, glint = 0;
      const purse = [-F.kx * 0.95, TOP + 0.2, 0.28], tray = [F.kx * 0.95, TOP + 0.08, -0.25];
      const hang = () => {
        const c = Math.cos(tilt), s = Math.sin(tilt);
        goods.position.set(F.kx * 0.6 * c, SCALE_Y + F.kx * 0.6 * s, 0);
        coins.position.set(-F.kx * 0.6 * c, SCALE_Y - F.kx * 0.6 * s, 0);
        beam.rotation.z = tilt;
      };
      hang();
      (S.ticks ||= []).push((dt, T) => {
        if (held > 0 && (held -= dt) <= 0) playing = false;
        if (!playing) want = glint > 0 ? 0 : 0.05 * Math.sin(T * 0.9 + sway); // at rest it barely moves
        glint = Math.max(0, glint - dt);
        tilt += (want - tilt) * Math.min(1, dt * 9);
        hang();
        if (fly >= 0) { // up out of your purse, over the scale, down into their tray
          fly += dt / 0.55;
          if (fly >= 1) { fly = -1; flyer.visible = false; return; }
          flyer.visible = true;
          flyer.position.set(purse[0] + (tray[0] - purse[0]) * fly, purse[1] + (tray[1] - purse[1]) * fly + Math.sin(fly * Math.PI) * 0.55, purse[2] + (tray[2] - purse[2]) * fly);
          flyer.rotation.x = fly * 9;
        }
      });
      return edges({
        obj: g,
        anim(s) {
          if (!s.active) { if (playing) held = 1; return; }
          held = 0;
          if (!playing) { playing = true; offer = 2; offerOf(offer); }
          const m = s.p?.meter;
          if (m?.pointer != null) want = Math.max(-1, Math.min(1, (m.pointer - m.mark) * 3.2)) * 0.34 * F.kx; // low: the goods sink; high: your coins do
          if (s.tap) {
            fly = 0;
            offer = Math.min(COINS, offer + 1);
            offerOf(offer);
            tilt = want = 0;
            const [x, z] = tf(F.at, F.ry, 0, 0.1);
            k.sparks(x, SCALE_Y - 0.1, z, "#ffd23a", 6);
          }
        },
        done() { playing = false; held = 0; glint = 3; want = 0; const [x, z] = tf(F.at, F.ry, 0, 0); k.sparks(x, SCALE_Y + 0.2, z, "#c8ff2e", 14); },
      });
    },
  },
  plays: {
    "barter:haggle": { type: "haggle", make: haggle, begin: "haggle" }, // (begin: the act that sets it up on the server, its seed)
  },
};

/**
 * A haggle (rooms/plays.js's shape): the price runs between your offer and their ask, and the scale with it; tap as it
 * sits level (the fair price: both of you can live with it) and the gap closes a third. Three rounds settle it, each
 * a little quicker (rooms.js HAGGLE_PLAY, its marks from the server's seed). A tap off level costs a frown and a
 * little of the haggle's quality (each round's own: 1 dead level, falling to 0.4 at the window's edge; a miss takes
 * 0.1 off the whole): the meter shows it, but the server's replay of `answer()`'s tap times is what counts. The
 * pointer is worked out from the time since the play began exactly as the server's replay does. Shown on the dial
 * meter: the pointer is the price.
 */
function haggle(spec, k) {
  const P = k?.player?.pos;
  let st = null, bd = Infinity;
  for (const s of STATIONS) if (s.kind === "barter:haggle" && P) { const d = (s.x - P.x) ** 2 + (s.y - P.z) ** 2; if (d < bd) (bd = d), (st = s); }
  const G = GOODS[st?.stall] ?? GOODS.provisioner, fair = Math.round((G.ask + G.offer) / 2), seed = spec.seed ?? 0.37;
  const ROUNDS = HAGGLE_PLAY.rounds, marks = haggleMarks(seed), { windows, speeds } = HAGGLE_PLAY, taps = [];
  let r = 0, el = 0, at = 0, T = 0, note = "", score = 0, misses = 0; // (el: seconds since it began; T, at: the phase and time at the last settled round)
  const pointer = () => 0.5 - 0.5 * Math.cos(T + (el - at) * speeds[Math.min(r, ROUNDS - 1)]);
  const price = (i) => [Math.round(G.ask - ((G.ask - fair) * i) / ROUNDS), Math.round(G.offer + ((fair - G.offer) * i) / ROUNDS)];
  const say = () => {
    const [a, o] = price(r);
    p.meter.label = r >= ROUNDS ? `Settled at ${fair}: change back on ${Math.round(p.quality * 100)}% of any surplus` : `${G.name}: they ask ${a}, you offer ${o}${note}`;
  };
  const p = {
    kind: "dial", hit: 0, miss: 0, prompt: "Stop the scale level", quality: 0,
    meter: { value: 0, label: "", pointer: 0, mark: marks[0], window: windows[0] },
    /** What the haggle's work carries to the server: its tap times. */
    answer: () => ({ taps }),
    tap() {
      if (r >= ROUNDS || taps.length >= 40) return;
      taps.push(el);
      const d = pointer() - p.meter.mark;
      if (Math.abs(d) <= p.meter.window) {
        score += 1 - 0.6 * (Math.abs(d) / p.meter.window);
        T += (el - at) * speeds[r];
        at = el;
        r++;
        p.hit = 1;
        note = "";
        p.quality = Math.max(0, Math.min(1, score / ROUNDS - 0.1 * misses));
        if (r < ROUNDS) (p.meter.mark = marks[r]), (p.meter.window = windows[r]);
      } else {
        p.miss = 1;
        misses++;
        note = d < 0 ? " · too low: they shake their head" : " · too high: you'd pay over the odds";
      }
      p.meter.value = r / ROUNDS;
      say();
    },
    update(dt) {
      el += dt;
      p.meter.pointer = pointer();
      p.hit = Math.max(0, p.hit - dt * 3);
      p.miss = Math.max(0, p.miss - dt * 3);
      return r >= ROUNDS ? "done" : null;
    },
  };
  say();
  return p;
}

/** What sits on a stall's goods pan (at the pan's dish). */
function goodsOf(b, stall) {
  const y = -0.29;
  if (stall === "provisioner") {
    b.put("toon", "sph", "#d8a060", -0.03, y + 0.05, 0, 0.1, 0.06, 0.07);
    b.put("toon", "box", "#b07a40", -0.03, y + 0.1, 0, 0.12, 0.008, 0.02, 0, 0, 0.3);
    b.put("toon", "sph", "#ff5a4a", 0.08, y + 0.045, 0.05, 0.045);
    b.put("toon", "sph", "#8ad43a", 0.07, y + 0.045, -0.06, 0.04);
  } else if (stall === "toolwright") {
    b.put("toon", "box", "#8a8aa8", 0, y + 0.05, 0, 0.16, 0.06, 0.06);
    b.put("toon", "cyl6", "#a0703e", 0.04, y + 0.03, 0.06, 0.015, 0.22, 0.015, Math.PI / 2, 0.4);
  } else if (stall === "armourer") {
    b.put("toon", "half", "#9aa6ff", 0, y + 0.01, 0, 0.11, 0.11, 0.11);
    b.put("toon", "box", "#c8c4dc", 0, y + 0.06, 0.1, 0.03, 0.08, 0.02);
  } else {
    b.put("gem", "sph", "#ff6ad5", 0, y + 0.08, 0, 0.075);
    b.put("toon", "cyl", "#5a3a7a", 0, y + 0.01, 0, 0.06, 0.02, 0.06);
  }
}

/** Marks a play's good and bad taps on the state its part's anim gets (s.tap, s.flub): once each, at any frame rate. */
function edges(part) {
  if (!part?.anim) return part;
  const anim = part.anim;
  let h = 0, m = 0;
  part.anim = (s, dt, t) => {
    s.tap = s.hit > h + 0.2;
    s.flub = (s.miss ?? 0) > m + 0.2;
    h = s.hit;
    m = s.miss ?? 0;
    return anim.call(part, s, dt, t);
  };
  return part;
}
