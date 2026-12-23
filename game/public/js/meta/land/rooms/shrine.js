// The Shrine of Return (realm/citadel/rooms.js "shrine", an open room on the shrine's platform: realm/citadel/art.js
// TOWN.shrine, six pillars round the rune circle where the fallen wake). Candlelight: at the candle rack, take fire
// from its lamp on a taper and light the next candle (three of them, one a work: they burn a while, then gutter out);
// then stand at the return stone while its runes light up it one by one and its crystal flares, and a beam of light
// carries your return up into the halo.
//
// The room's frame is the shrine's: lx east, ld south, from its middle (the platform's top is 0.3 over the ground).
// The wake spot (0, 4) and the Shrine Keeper (-2.2, -1.5) stay clear; the rack stands west of the wake spot, the stone
// north of the middle, towards the Send Flame. Open rooms show whenever you're near: the still props are one batch in
// the land's materials, the moving ones are a few small flames, the taper, the runes and the stone's light.
import * as THREE from "three";
import { RoomBatch, outdoorMats } from "../room-look.js";
import { seconds as now } from "../../../helpers.js";

const look = (lx, ld, tx, td) => Math.atan2(tx - lx, td - ld);
const tf = (o, ry, x, z) => [o[0] + x * Math.cos(ry) + z * Math.sin(ry), o[1] - x * Math.sin(ry) + z * Math.cos(ry)];
const TOP = 0.3; // the platform's top

const CANDLE_AT = [-5, 4], RACK = [-6.2, 5.0], RACK_RY = look(...RACK, ...CANDLE_AT);
const STONE = [0, -6.6], BIND_AT = [0, -5];
// the rack's seven candles (rack frame: x along it, +z towards you): the low shelf's four, the high shelf's three
const CANDLES = [[-0.6, 0.16, 1.04, 0.22], [-0.2, 0.16, 1.04, 0.3], [0.2, 0.16, 1.04, 0.18], [0.6, 0.16, 1.04, 0.26], [-0.45, -0.18, 1.34, 0.28], [0, -0.18, 1.34, 0.2], [0.45, -0.18, 1.34, 0.32]];
const KEPT = [4, 6]; // the keeper's own: always lit
const LAMP = [-0.98, 0.16, 1.2], CUP = [0.98, 0.16, 1.04];
const BURN_SECS = 300;
const RUNE_Y = [1.25, 1.6, 1.95, 2.3, 2.65];

let OWN = null;
function own() {
  return (OWN ||= {
    beam: new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe0a0").multiplyScalar(1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, name: "Neon_shrineBeam" }),
    beamGeo: new THREE.CylinderGeometry(0.42, 0.6, 16, 16, 1, true).translate(0, 8, 0),
    halo: new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc060").multiplyScalar(1.4), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, name: "Neon_shrineHalo" }),
    crown: new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe8a0").multiplyScalar(1.4), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, name: "Neon_shrineCrown" }),
    ball: new THREE.SphereGeometry(1, 16, 10),
  });
}
function lmesh(fn) {
  const b = new RoomBatch();
  b.at(0, 0);
  fn(b);
  const g = new THREE.Group();
  b.flush(g, outdoorMats(), { shadow: false });
  return g;
}
/** A point in the rack's frame as room (lx, y, ld). */
const onRack = ([x, z, y]) => { const [lx, ld] = tf(RACK, RACK_RY, x, z); return [lx, y, ld]; };

export default {
  build(k) {
    const b = new RoomBatch(), at = (lx, ld, ry = 0, s = 1, y = 0) => b.at(lx, ld, ry, s, y);
    k.state.lit = CANDLES.map((_, i) => (KEPT.includes(i) ? Infinity : -1e9));
    // ---- the candle rack ----
    at(...RACK, RACK_RY, 1, TOP);
    b.put("toon", "box", "#c8bce0", 0, 0.11, 0, 2.3, 0.22, 1.05); // its stone step
    b.put("toon", "box", "#b7a8d8", 0, 0.225, 0, 2.2, 0.01, 0.95);
    for (const x of [-0.95, 0.95]) for (const z of [-0.35, 0.35]) b.put("toon", "cyl6", "#3a2a4a", x, 0.6, z, 0.03, 0.8, 0.03);
    b.put("toon", "box", "#4a3460", 0, 0.98, 0.16, 2.15, 0.06, 0.42); // the low shelf, its sand tray
    b.put("toon", "box", "#e8d8b0", 0, 1.02, 0.16, 2.05, 0.04, 0.36);
    b.put("toon", "box", "#3a2a4a", 0, 1.13, -0.02, 1.5, 0.3, 0.05);
    b.put("toon", "box", "#4a3460", 0, 1.28, -0.18, 1.5, 0.06, 0.34); // the high shelf
    b.put("toon", "box", "#e8d8b0", 0, 1.32, -0.18, 1.4, 0.04, 0.28);
    b.put("toon", "box", "#5a3a7a", 0, 1.78, -0.4, 2.0, 1.1, 0.06); // the back board, round-topped
    b.put("toon", "half", "#5a3a7a", 0, 2.32, -0.4, 1.0, 0.62, 0.03);
    b.put("glow", "ring", "#e8b84a", 0, 2.0, -0.36, 0.26, 0.26, 0.4);
    for (let r = 0; r < 8; r++) { const a = (r / 8) * Math.PI * 2; b.put("glow", "box", "#e8b84a", Math.cos(a) * 0.4, 2.0 + Math.sin(a) * 0.4, -0.36, 0.16, 0.025, 0.01, 0, 0, a); }
    b.put("glow", "box", "#c89a3a", 0, 1.24, 0.38, 2.1, 0.025, 0.01); // the shelf's gold edge
    CANDLES.forEach(([x, z, y, h]) => {
      b.put("toon", "cyl", "#fff4dc", x, y + h / 2, z, 0.045, h, 0.045);
      b.put("toon", "sph", "#fff8ea", x + 0.03, y + h - 0.02, z + 0.02, 0.018, 0.03, 0.018);
      b.put("toon", "cyl6", "#2a1a2a", x, y + h + 0.02, z, 0.008, 0.04, 0.008);
    });
    // the lamp the tapers take fire from (always lit), and the cup of tapers
    b.put("toon", "cyl", "#c89a3a", LAMP[0], LAMP[2] - 0.15, LAMP[1], 0.08, 0.06, 0.08);
    for (let r = 0; r < 4; r++) { const a = (r / 4) * Math.PI * 2 + 0.4; b.put("toon", "cyl6", "#3a2a4a", LAMP[0] + Math.cos(a) * 0.07, LAMP[2], LAMP[1] + Math.sin(a) * 0.07, 0.008, 0.26, 0.008); }
    b.put("toon", "cone6", "#3a2a4a", LAMP[0], LAMP[2] + 0.17, LAMP[1], 0.09, 0.08, 0.09);
    b.put("glow", "sph", "#ffc860", LAMP[0], LAMP[2] - 0.02, LAMP[1], 0.04, 0.07, 0.04);
    b.put("toon", "cyl", "#8a6a4a", CUP[0], CUP[2] + 0.08, CUP[1], 0.07, 0.16, 0.07);
    for (const s of [-1, 1]) b.put("toon", "cyl", "#efe4c8", CUP[0] + s * 0.02, CUP[2] + 0.3, CUP[1], 0.01, 0.42, 0.01, 0, 0, s * 0.12);
    // offerings at its foot
    for (const [x, c] of [[-0.75, "#ff6ad5"], [0.8, "#ffd23a"]]) { b.put("toon", "cyl", "#8a7ab8", x, 0.3, 0.42, 0.13, 0.12, 0.13); for (let r = 0; r < 5; r++) b.put("toon", "sph", c, x + Math.cos(r * 1.3) * 0.07, 0.4, 0.42 + Math.sin(r * 1.3) * 0.07, 0.045); }
    k.solid(...RACK, 2.3, 1.05, 1.6, TOP - 0.3, true, true, RACK_RY);
    // ---- the return stone ----
    at(...STONE, 0, 1, TOP);
    b.put("toon", "cyl6", "#c8bce0", 0, 0.15, 0, 0.95, 0.3, 0.95);
    b.put("toon", "cyl6", "#d8d0ec", 0, 0.39, 0, 0.75, 0.18, 0.75);
    b.put("glow", "thinring", "#c89a3a", 0, 0.31, 0, 0.97, 0.97, 2, Math.PI / 2);
    b.put("toon", "box", "#ece6ff", 0, 1.63, 0, 0.92, 2.3, 0.5);
    b.put("toon", "pyr", "#ece6ff", 0, 3.03, 0, 0.66, 0.5, 0.36, 0, Math.PI / 4);
    b.put("toon", "box", "#b7a8d8", 0, 1.95, 0.255, 0.62, 1.75, 0.02); // its face, sunk a little
    RUNE_Y.forEach((y, i) => rune(b, "toon", "#8a7ab8", i, y - TOP, 0.268));
    b.put("gem", "oct", "#ffe08a", 0, 3.48, 0, 0.2, 0.36, 0.2);
    for (const [x, z, c] of [[-0.6, 0.62, "#ff8ad8"], [0.62, 0.55, "#8ad8ff"], [0.05, 0.78, "#ffe08a"]]) { b.put("toon", "cyl", "#8a7ab8", x, 0.36, z, 0.12, 0.1, 0.12); b.put("toon", "sph", c, x, 0.45, z, 0.08, 0.05, 0.08); }
    k.post(...STONE, 0.95, 3.6);
    const g = new THREE.Group();
    g.name = "shrine-props";
    b.flush(g, outdoorMats());
    k.frame.add(g);
  },
  update(dt, t, k) {
    const T = now();
    for (const f of k.state.ticks ?? []) f(dt, T);
  },
  parts: {
    "shrine:candle": (k) => {
      const S = k.state, g = new THREE.Group();
      k.place(g, 0, 0);
      // a flame over each wick: shown while lit, flickering
      const flames = CANDLES.map(([x, z, y, h], i) => {
        const f = lmesh((bb) => { bb.put("glow", "cone", "#ffb040", 0, 0.075, 0, 0.045, 0.16, 0.045); bb.put("glow", "sph", "#fff0b0", 0, 0.04, 0, 0.026, 0.04, 0.026); });
        const halo = new THREE.Mesh(own().ball, own().halo); // (its light on the air round it)
        halo.position.y = 0.07;
        halo.scale.setScalar(0.12);
        f.add(halo);
        const [lx, fy, ld] = onRack([x, z, y + h + 0.04]);
        f.position.set(lx, TOP + fy, ld);
        f.visible = S.lit[i] > -1;
        g.add(f);
        return f;
      });
      // the taper: in its cup till you light one; then lifted to the lamp (it catches), then to the next wick
      const taper = lmesh((bb) => { bb.put("toon", "cyl", "#efe4c8", 0, 0.25, 0, 0.012, 0.5, 0.012); bb.put("toon", "cyl6", "#2a1a2a", 0, 0.51, 0, 0.006, 0.03, 0.006); });
      const tip = lmesh((bb) => { bb.put("glow", "cone", "#ffb040", 0, 0.04, 0, 0.022, 0.08, 0.022); bb.put("glow", "sph", "#fff0b0", 0, 0.02, 0, 0.012); });
      tip.position.y = 0.53;
      tip.visible = false;
      taper.add(tip);
      taper.rotation.order = "YXZ";
      g.add(taper);
      const home = onRack([CUP[0], CUP[1], CUP[2] + 0.06]), lamp = onRack([LAMP[0], LAMP[1] + 0.3, LAMP[2] - 0.46]); // (the tip, leant 0.6, in the lamp's flame)
      const pos = new THREE.Vector3(home[0], TOP + home[1], home[2]), want = new THREE.Vector3().copy(pos);
      let target = -1, playing = false, held = 0, lean = 0, catching = -1;
      const pick = () => { let best = -1; for (let i = 0; i < CANDLES.length; i++) if (!KEPT.includes(i) && (best < 0 || S.lit[i] < S.lit[best])) best = i; return best; }; // unlit, else the oldest
      const park = () => { playing = false; target = -1; tip.visible = false; want.set(home[0], TOP + home[1], home[2]); lean = 0; };
      const overWick = (i) => { const [x, z, y, h] = CANDLES[i], [lx, wy, ld] = onRack([x, z + 0.28, y + h - 0.39]); return [lx, TOP + wy, ld]; }; // (the tip, leant 0.55, just over the wick)
      (S.ticks ||= []).push((dt, T) => {
        if (held > 0 && (held -= dt) <= 0) { if (catching >= 0 && S.lit[catching] < T - 2) flames[catching].visible = false; catching = -1; park(); }
        for (let i = 0; i < flames.length; i++) {
          const on = S.lit[i] === Infinity || T - S.lit[i] < BURN_SECS || i === catching;
          const f = flames[i];
          if (f.visible !== on) f.visible = on;
          if (on) f.scale.set(1, 0.85 + 0.15 * Math.sin(T * 13 + i * 1.7) + 0.08 * Math.sin(T * 23 + i), 1);
        }
        pos.lerp(want, Math.min(1, dt * 7));
        taper.position.copy(pos);
        taper.rotation.set(-lean, RACK_RY, 0);
      });
      return edges({
        obj: g,
        anim(s) {
          if (!s.active) { if (playing) held = 1.5; return; }
          held = 0;
          if (!playing) (playing = true), (target = pick());
          const v = s.value;
          if (v < 0.3) { want.set(home[0], TOP + home[1] + 0.35, home[2]); lean = 0.2; } // lifted from the cup
          else if (v < 0.65) { want.set(lamp[0], TOP + lamp[1], lamp[2]); lean = 0.6; tip.visible = true; } // at the lamp: it catches
          else { const w = overWick(target); want.set(...w); lean = 0.55; tip.visible = true; } // to the wick
          if (s.tap && v >= 0.3 && v < 0.65) k.sparks(...onRack(LAMP).map((c, j) => (j === 1 ? c + TOP : c)), "#ffc860", 4);
          if (v >= 1 && target >= 0) catching = target; // the wick takes it (the server's word keeps it lit)
        },
        done() {
          const i = catching >= 0 ? catching : target >= 0 ? target : pick();
          S.lit[i] = now();
          flames[i].visible = true;
          const [x, z, y, h] = CANDLES[i], [lx, cy, ld] = onRack([x, z, y + h + 0.1]);
          k.sparks(lx, TOP + cy, ld, "#ffd88a", 10);
          catching = -1;
          held = 0;
          park();
        },
      });
    },
    "shrine:bind": (k) => {
      const S = k.state, g = new THREE.Group();
      k.place(g, 0, 0);
      // the runes' light, one a step up the stone as the binding takes; the crystal's halo; a ring rising round you
      const runes = RUNE_Y.map((y, i) => {
        const m = lmesh((bb) => rune(bb, "glow", "#ffd88a", i, 0, 0));
        m.position.set(STONE[0], y, STONE[1] + 0.272);
        m.visible = false;
        g.add(m);
        return m;
      });
      const halo = new THREE.Mesh(own().ball, own().crown);
      halo.position.set(STONE[0], TOP + 3.48, STONE[1]);
      const ring = lmesh((bb) => bb.put("glow", "thinring", "#ffd88a", 0, 0, 0, 0.85, 0.85, 3, Math.PI / 2));
      ring.position.set(BIND_AT[0], TOP + 0.04, BIND_AT[1]);
      ring.visible = false;
      const beam = new THREE.Mesh(own().beamGeo, own().beam);
      beam.position.set(STONE[0], TOP + 0.5, STONE[1]);
      beam.visible = false;
      g.add(halo, ring, beam);
      let v = 0, flare = -1, fade = 0;
      const show = (val, rising = true) => {
        runes.forEach((m, i) => (m.visible = val > (i + 0.6) / RUNE_Y.length));
        ring.visible = rising && val > 0.02;
        ring.position.y = TOP + 0.04 + val * 1.5;
        ring.scale.setScalar(1 - val * 0.35);
      };
      (S.ticks ||= []).push((dt, T) => {
        const base = 0.55 + 0.1 * Math.sin(T * 1.3);
        if (flare >= 0) { // the beam: up into the halo, fading
          flare += dt / 2.2;
          if (flare >= 1) { flare = -1; beam.visible = false; fade = 1; }
          else { beam.visible = true; own().beam.opacity = 0.85 * (1 - flare) ** 1.5; beam.scale.set(1 + flare * 0.8, 0.4 + flare * 0.6, 1 + flare * 0.8); }
        }
        if (fade > 0) { fade = Math.max(0, fade - dt / 2.5); show(fade, false); } // the runes go quiet again after
        halo.scale.setScalar(0.3 * (base + 1.1 * Math.max(v, fade, flare >= 0 ? 1 - flare : 0)));
      });
      return edges({
        obj: g,
        anim(s) {
          v = s.active ? s.value : 0;
          if (fade <= 0) show(v);
        },
        done() { v = 0; flare = 0; fade = 0; show(1, false); k.sparks(STONE[0], TOP + 3.5, STONE[1], "#ffe8a0", 18); },
      });
    },
  },
  plays: {
    "shrine:candle": { type: "pump", n: 3, words: "Take fire from the lamp, then to the wick" },
    "shrine:bind": { type: "breathe", secs: 5, words: "Stand still at the stone" },
  },
};

/** One of the stone's five runes (its face: +z), at (0, y, z0): a chevron, a ring, a bar, a crossed ring, a looped arrow. */
function rune(b, kind, c, i, y, z0) {
  if (i === 0) for (const s of [-1, 1]) b.put(kind, "box", c, s * 0.08, y, z0, 0.04, 0.2, 0.012, 0, 0, s * 0.7);
  else if (i === 1) b.put(kind, "ring", c, 0, y, z0, 0.11, 0.11, 0.3);
  else if (i === 2) { b.put(kind, "box", c, 0, y, z0, 0.3, 0.04, 0.012); for (const s of [-1, 1]) b.put(kind, "sph", c, s * 0.12, y + 0.08, z0, 0.03, 0.03, 0.01); }
  else if (i === 3) { b.put(kind, "ring", c, 0, y, z0, 0.12, 0.12, 0.3); b.put(kind, "box", c, 0, y, z0, 0.03, 0.3, 0.012); b.put(kind, "box", c, 0, y, z0, 0.3, 0.03, 0.012); }
  else { b.put(kind, "ring", c, 0, y - 0.03, z0, 0.1, 0.1, 0.3); b.put(kind, "box", c, 0, y + 0.1, z0, 0.03, 0.16, 0.012); for (const s of [-1, 1]) b.put(kind, "box", c, s * 0.04, y + 0.16, z0, 0.03, 0.1, 0.012, 0, 0, s * 0.8); }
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
