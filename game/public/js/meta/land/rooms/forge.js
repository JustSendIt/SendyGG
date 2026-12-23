// The Forge's inside (realm/citadel/rooms.js "forge"): the hearth with its bellows, the anvil, the quench trough, the
// armsman's rack, and the crafting bench (where the Forge's own station serves: its sheet picks the recipe). Forge
// Day, and every recipe forged here (the job its sheet puts on order, made on the rack: rooms.js JOBS): pump the
// bellows till the coals roar, hammer on the beat, quench the blade, hand it to the armsman, who raises it and racks
// it (it drops into the rack's empty slot, the brass latch swinging down over it; the last one lifts out first).
//
// A room's art (rooms-3d.js reads it): `look` (the shell's colours), `build(k)` (the still props: k.at(lx, ld, ry, s,
// y) then b.put(...) relative to that spot; k.solid/k.post for colliders), `parts` (each station's moving part, placed
// at the station: you stand there facing +ld, the thing you work about a metre in front), `plays` (how each station
// is played: rooms/plays.js), `update(dt, t, k)` (the room's own life while you're in it).
import { smooth01 as ease } from "../../../helpers.js";

const HEARTH = [-6, 11.6], ANVIL = [0, 12.3], TROUGH = [6, 10.3], RACK = [2, 19.4], BENCH = [6, 18.5];
const SLOT = 1.1; // the rack's empty slot (across from its middle): where the armsman racks your blade
const HAND = 2.4; // s: a hand-over, from his reaching for it to the latch shut
const mix = (a, b, f) => a + (b - a) * ease(f);

export default {
  look: { finish: "workshop" }, // (the house style: rooms-finish.js)
  keeperColor: "#ff8a3d",
  build(k) {
    const { b } = k;
    // the hearth: a stone block, its coals, the hood and the chimney into the ceiling
    k.at(...HEARTH);
    b.put("toon", "box", "#4a3d4a", 0, 0.6, 0, 3.4, 1.2, 2.4);
    b.put("toon", "box", "#2a2026", 0, 1.22, 0, 2.8, 0.06, 1.9);
    b.put("flat", "pyr", "#5a4a56", 0, 3.5, 0, 2.6, 2.2, 2, 0, Math.PI / 4);
    b.put("toon", "box", "#4a3d4a", 0, 6.5, 0, 1.1, 4.2, 1.1);
    k.solid(...HEARTH, 3.4, 2.4, 1.25);
    // the anvil's stump and the quench trough's legs are their parts'; the rack and the bench are still
    k.at(...RACK);
    b.put("toon", "box", "#6a4a32", 0, 1.1, 0, 3.2, 0.12, 0.3);
    b.put("toon", "box", "#6a4a32", 0, 2.0, 0, 3.2, 0.12, 0.3);
    for (const x of [-1.5, 1.5]) b.put("toon", "box", "#5a3e2a", x, 1.25, 0, 0.16, 2.5, 0.3);
    for (let i = 0; i < 4; i++) { // blades in their slots (the fifth, SLOT, is the part's)
      const x = -1.1 + i * 0.55;
      b.put("toon", "box", "#c8c4dc", x, 1.55, 0.05, 0.08, 1.2, 0.03);
      b.put("toon", "box", "#5a3e2a", x, 0.95, 0.05, 0.3, 0.06, 0.06);
    }
    k.solid(...RACK, 3.4, 0.6, 2.6);
    k.solid(RACK[0] - 2.4, RACK[1] - 0.2, 0.7, 0.7, 1.8); // (the armsman: the rack's part)
    k.at(...BENCH);
    b.put("toon", "box", "#7a5436", 0, 0.9, 0, 3, 0.14, 1.2);
    for (const [x, z] of [[-1.3, -0.45], [1.3, -0.45], [-1.3, 0.45], [1.3, 0.45]]) b.put("toon", "box", "#5a3e2a", x, 0.45, z, 0.12, 0.9, 0.12);
    b.put("toon", "box", "#9aa0b8", -0.8, 1.05, 0, 0.5, 0.16, 0.3); // ingots
    b.put("toon", "box", "#e0b04a", -0.2, 1.05, 0.1, 0.5, 0.16, 0.3);
    b.put("toon", "cyl", "#6a5a78", 0.8, 1.1, 0, 0.18, 0.25, 0.18); // a pot of tongs
    k.solid(...BENCH, 3.1, 1.3, 1);
    // barrels and coal by the walls, tools hung over them
    for (const [x, z] of [[-8.6, 4], [-8.6, 5.3], [8.6, 4.5], [8.6, 14], [-8.6, 19.5]]) {
      k.at(x, z);
      b.cask(0, 0, 0, 0.5, 1.2);
      k.post(x, z, 0.55, 1.2);
    }
    k.at(-8.9, 14);
    b.put("toon", "box", "#22181f", 0, 0.35, 0, 1.2, 0.7, 2.2); // the coal bin
    b.put("toon", "dod", "#1a1418", 0, 0.75, 0, 0.5);
    k.solid(-8.9, 14, 1.3, 2.3, 0.8);
  },
  update(dt, t, k) {
    const s = k.state;
    if (s.coals) { // the coals breathe; the bellows' work makes them roar for a while
      s.heat = Math.max(0, (s.heat ?? 0) - dt * 0.08);
      const f = 0.65 + 0.12 * Math.sin(t * 7.3) + 0.08 * Math.sin(t * 13.1) + s.heat * 0.8;
      s.coals.scale.set(1, 0.6 + f * 0.6, 1); // (scale, not the glow's material: that one is the whole land's)
    }
    s.armsman?.(dt, t);
  },
  parts: {
    "forge:bellows": (k) => {
      const { THREE } = k, g = new THREE.Group();
      // the bellows lie between you and the hearth, nozzle in; the top board rises and falls with each pump
      const base = k.mesh((b) => {
        b.put("toon", "box", "#6a4a32", 0, 0.5, 1.1, 0.9, 0.1, 1.3);
        b.put("toon", "cyl", "#3a2a2a", 0, 0.5, 1.95, 0.08, 0.6, 0.08, Math.PI / 2);
        for (const x of [-0.35, 0.35]) b.put("toon", "box", "#4a3426", x, 0.25, 1.1, 0.08, 0.5, 0.08);
      });
      const top = k.mesh((b) => {
        b.put("toon", "box", "#7a5436", 0, 0, 0, 0.9, 0.08, 1.3);
        b.put("toon", "cyl", "#4a3426", 0, 0.35, -0.55, 0.05, 0.7, 0.05);
      });
      const leather = k.mesh((b) => b.put("toon", "box", "#8a5a3a", 0, 0.5, 0, 0.86, 1, 1.2));
      top.position.set(0, 0.95, 1.1);
      leather.position.set(0, 0.5, 1.1);
      g.add(base, top, leather);
      // the coals sit on the hearth behind it: a glowing part the room breathes (update)
      const coals = k.mesh((b) => { for (let i = 0; i < 7; i++) b.put("glow", "dod", i % 2 ? "#ff6a1a" : "#ffb040", -0.9 + i * 0.3, 0, (i % 3) * 0.3 - 0.3, 0.22); });
      coals.position.set(0, 1.3, HEARTH[1] - 9);
      g.add(coals);
      k.state.coals = coals;
      let open = 0;
      return {
        obj: g,
        anim(s, dt) {
          if (s.hit > 0.95) (open = 1), (k.state.heat = Math.min(1, (k.state.heat ?? 0) + 0.12)), k.sparks(-6, 1.6, HEARTH[1] - 0.4, "#ffb040", 4);
          open = Math.max(0, open - dt * 2.4);
          top.position.y = 0.55 + 0.4 * open;
          leather.scale.y = 0.15 + 0.85 * open;
          leather.position.y = 0.5 + 0.2 * open;
        },
      };
    },
    "forge:anvil": (k) => {
      const { THREE } = k, g = new THREE.Group();
      const anvil = k.mesh((b) => {
        b.put("toon", "cyl", "#5a3e2a", 0, 0.35, 1.3, 0.45, 0.7, 0.45); // the stump
        b.put("toon", "box", "#4a4a5e", 0, 0.82, 1.3, 0.38, 0.24, 0.9);
        b.put("toon", "box", "#5c5c72", 0, 1.0, 1.3, 0.5, 0.14, 1.1);
        b.put("toon", "cone", "#5c5c72", 0, 1.0, 1.95, 0.14, 0.35, 0.14, Math.PI / 2);
      });
      const blade = k.mesh((b) => b.put("glow", "box", "#ff8a3a", 0, 0, 0, 0.1, 0.03, 0.8));
      blade.position.set(0, 1.09, 1.25);
      const hammer = new THREE.Group(); // swung from your shoulder: the head comes down on the blade
      hammer.add(k.mesh((b) => { b.put("toon", "cyl", "#6a4a32", 0, 0, 0.35, 0.04, 0.7, 0.04, Math.PI / 2); b.put("toon", "box", "#3e3e50", 0, 0, 0.72, 0.16, 0.16, 0.3); }));
      hammer.position.set(0.25, 1.65, 0.55);
      g.add(anvil, blade, hammer);
      k.solid(...ANVIL, 1.2, 1.4, 1.1);
      let swing = 0, glow = 0;
      return {
        obj: g,
        anim(s, dt) {
          if (s.hit > 0.95) (swing = 1), (glow = 1), k.sparks(0, 1.2, ANVIL[1], "#ffd040", 12);
          if (s.miss > 0.95) swing = 0.6;
          swing = Math.max(0, swing - dt * 4);
          glow = Math.max(s.active ? 0.35 : 0, glow - dt * 0.8);
          hammer.visible = s.active; // raised, and down on the blade with each strike
          hammer.rotation.x = -1.2 + 1.35 * swing;
          blade.visible = s.active || s.value > 0;
          blade.scale.set(1, 0.6 + 0.6 * glow, 0.9 + 0.1 * s.value);
        },
      };
    },
    "forge:quench": (k) => {
      const { THREE } = k, g = new THREE.Group();
      g.add(k.mesh((b) => {
        b.put("toon", "box", "#5a3e2a", 0, 0.45, 1.3, 1.8, 0.9, 0.9);
        b.put("toon", "box", "#3a2a2a", 0, 0.92, 1.3, 1.7, 0.04, 0.8);
      }));
      const water = k.mesh((b) => b.put("glow", "box", "#3ab0ff", 0, 0, 0, 1.6, 0.02, 0.7));
      water.position.set(0, 0.86, 1.3);
      const steam = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const puff = k.mesh((b) => b.put("toon", "sph", "#e8e4f4", 0, 0, 0, 0.22));
        puff.position.set((i - 2.5) * 0.25, 1, 1.3);
        steam.add(puff);
      }
      steam.visible = false;
      g.add(water, steam);
      k.solid(TROUGH[0], TROUGH[1] + 0.3, 1.9, 1, 0.95);
      let puff = 0;
      return {
        obj: g,
        anim(s, dt) {
          if (s.hit > 0.95) puff = 1;
          puff = Math.max(0, puff - dt * 0.7);
          steam.visible = puff > 0;
          steam.children.forEach((p, i) => { p.position.y = 1 + (1 - puff) * (1.2 + i * 0.15); p.scale.setScalar(0.4 + (1 - puff) * 1.4); });
        },
        done() { puff = 1; },
      };
    },
    "forge:rack": (k) => {
      const { THREE } = k, g = new THREE.Group(), rz = RACK[1] - k.st.ld; // (the rack, from where you stand)
      // the rack's moving parts: the blade in its empty slot, and the brass latch that swings down over it
      const racked = k.mesh((b) => { b.put("toon", "box", "#e0dcf0", 0, 0, 0, 0.08, 1.2, 0.03); b.put("toon", "box", "#5a3e2a", 0, -0.6, 0, 0.3, 0.06, 0.06); });
      racked.position.set(SLOT, 3.4, rz + 0.05);
      racked.visible = false;
      const latch = new THREE.Group();
      latch.add(k.mesh((b) => { b.put("toon", "box", "#e0b04a", 0, -0.32, 0, 0.09, 0.64, 0.05); b.put("toon", "sph", "#ffd06a", 0, 0, 0, 0.05); }));
      latch.position.set(SLOT, 2.08, rz + 0.17);
      // the armsman: his body breathes, his head looks about, his arms reach for your blade and raise it
      const man = new THREE.Group();
      man.position.set(-2.4, 0, rz - 0.2);
      man.rotation.y = Math.PI; // (facing you)
      const body = k.mesh((b) => { b.put("toon", "cyl", "#8a6a4a", 0, 0.55, 0, 0.26, 0.8, 0.22); b.put("toon", "box", "#5a3e2a", 0, 0.62, 0, 0.54, 0.08, 0.46); });
      const head = k.mesh((b) => {
        b.put("toon", "sph", "#9ee81f", 0, 0, 0, 0.27, 0.25, 0.25);
        for (const x of [-0.09, 0.09]) { b.put("toon", "sph", "#ffffff", x, 0.03, 0.21, 0.06); b.put("toon", "sph", "#1a1428", x, 0.03, 0.26, 0.03); }
      });
      head.position.y = 1.15;
      const arms = [-1, 1].map((x) => {
        const a = new THREE.Group();
        a.add(k.mesh((b) => { b.put("toon", "box", "#8a6a4a", 0, -0.23, 0, 0.11, 0.46, 0.11); b.put("toon", "sph", "#9ee81f", 0, -0.48, 0, 0.07); }));
        a.position.set(x * 0.31, 0.9, 0);
        man.add(a);
        return a;
      });
      const held = k.mesh((b) => { b.put("glow", "box", "#ffb070", 0, 0, 0, 0.08, 1.0, 0.03); b.put("toon", "box", "#5a3e2a", 0, -0.52, 0, 0.26, 0.05, 0.05); }); // (still warm from the quench)
      held.visible = false;
      man.add(body, head, held);
      g.add(racked, latch, man);
      const S = k.state, st = k.st;
      let reach = 0.15, hand = -1, sparked = false, full = false;
      S.armsman = (dt, t) => {
        const P = k.player.pos, near = (P.x - st.x) ** 2 + (P.z - st.y) ** 2 < 9; // (you're at his rack: hands out)
        let a = -0.15 - 0.05 * Math.sin(t * 1.3), up = 0;
        if (hand >= 0) {
          hand += dt;
          const T = hand;
          // 0–0.5 s he takes it, 0.5–1.3 s raises it high, 1.3–2 s lowers his arms as it drops into the slot
          a = T < 0.5 ? mix(-reach, -1.3, T / 0.5) : T < 1.3 ? mix(-1.3, -2.9, (T - 0.5) / 0.8) : mix(-2.9, -0.15, (T - 1.3) / 0.7);
          up = T < 1.3 ? ease((T - 0.5) / 0.8) : 1 - ease((T - 1.3) / 0.7);
          held.visible = T < 1.35;
          // the slot: the last blade lifts out (0–0.5), the latch stands open, the new one drops in (1.3–1.9), it shuts
          racked.visible = (full && T < 0.5) || T >= 1.3;
          racked.position.y = T < 0.5 ? mix(1.55, 3.4, T / 0.5) : mix(3.4, 1.55, (T - 1.3) / 0.6);
          latch.rotation.x = T < 1.9 ? mix(0, -1.5, T / 0.3) : mix(-1.5, 0, (T - 1.9) / 0.4);
          if (T >= 1.9 && !sparked) (sparked = true), k.sparks(RACK[0] + SLOT, 1.7, RACK[1], "#ffd040", 8);
          if (T >= HAND) (hand = -1), (full = true), (racked.position.y = 1.55), (latch.rotation.x = 0);
        } else if (near) a = -0.9 - 0.06 * Math.sin(t * 2.2); // (waiting for it)
        reach = -a;
        for (let i = 0; i < 2; i++) arms[i].rotation.x = a + (i ? 0.08 : -0.08) * Math.sin(t * 1.7);
        // the warm blade in his hands, hilt down, along his arms
        const hy = 0.9 - 0.5 * Math.cos(a), hz = -0.5 * Math.sin(a);
        held.position.set(0, hy - 0.5 * Math.cos(a), hz - 0.5 * Math.sin(a));
        held.rotation.x = a + Math.PI;
        body.position.y = 0.015 * Math.sin(t * 2.1); // (breathing)
        head.position.y = 1.15 + body.position.y;
        head.rotation.x = -0.45 * up;
        head.rotation.y = hand >= 0 ? 0 : near ? 0 : 0.35 * Math.sin(t * 0.6);
      };
      return {
        obj: g,
        done() { hand = 0; sparked = false; },
      };
    },
  },
  plays: {
    "forge:bellows": { type: "pump", n: 8, words: "Pump the bellows" },
    "forge:anvil": { type: "beat", n: 5, period: 0.85, words: "Strike as the ring closes" },
    "forge:quench": { type: "breathe", secs: 2.5, words: "Hold it in the water" },
    "forge:rack": { type: "tap", words: "Hand the blade over" },
  },
};
