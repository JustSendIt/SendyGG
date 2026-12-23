// The Sage's Garden (realm/citadel/rooms.js "garden", an open room: its stations stand in the town as it is, round the
// Sage's pavilion inside the hedge ring of realm/citadel/art.js TOWN.garden). Tend the Garden: water the three herb
// beds by the east way in, one a work (the soil darkens under the can, the herbs stand up); snip the shaggy sprigs off
// the hedge ring itself (they fall as clippings and grow back); then stand among the five breathing stones, whose runes
// brighten and fade with your breath.
//
// The room's frame is the garden's own: (lx, ld) from its centre, +ld away from the Send Flame (west). The ways in are
// on the axes (|lx| or |ld| under 2), the pavilion is r 7, the flower clumps r 13, the hedge's inner face r 19: every
// prop here sits in a quadrant between them. Open rooms show whenever you're near, so the still props are one batch in
// the land's own materials (they stand in daylight with the town's), and only the worked things move.
import * as THREE from "three";
import { RoomBatch, outdoorMats } from "../room-look.js";
import { seconds as now } from "../../../helpers.js";

const D = Math.PI / 180;
const pol = (r, deg) => [r * Math.cos(deg * D), r * Math.sin(deg * D)];
/** A turn whose +z looks from (lx, ld) at (tx, td). */
const look = (lx, ld, tx, td) => Math.atan2(tx - lx, td - ld);
/** (x, z) in a frame at `o` turned `ry`, as room (lx, ld). */
const tf = (o, ry, x, z) => [o[0] + x * Math.cos(ry) + z * Math.sin(ry), o[1] - x * Math.sin(ry) + z * Math.cos(ry)];

// the herb beds: three raised beds in a quadrant by the east way in (off the pavilion's columns: they'd stand between you
// and your view of the beds); you stand on their inner side
const BEDS_AT = pol(10.6, 236), BEDS_RY = look(...BEDS_AT, 0, 0); // (+z: back towards the pavilion, and you)
const BED_X = [-1.45, 0, 1.45];
// the hedge: its inner face is r 19; the sprigs stick out of it either side of the station
const HEDGE_TH = 135, SPRIG_DEG = [-5.4, -3.2, -1.05, 1.05, 3.2, 5.4], SPRIG_Y = [1.15, 1.8, 0.75, 1.55, 2.15, 1.0];
const HEDGE_AT = pol(19, HEDGE_TH), HEDGE_RY = look(...HEDGE_AT, 0, 0);
// the breathing stones: five in a ring round a sitting stone, the gap towards the pavilion
const STONES_AT = pol(9.6, 315), STONE_DEG = [171, 243, 315, 27, 99], STONE_R = 1.9, STONE_H = [1.0, 0.85, 0.95, 0.8, 0.9];
const WET_SECS = 240, REGROW_SECS = 150;

let OWN = null; // this module's own materials (the land's are shared: never changed)
function own() {
  if (OWN) return OWN;
  const glow = (name) => new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffffff").multiplyScalar(1.7), vertexColors: true, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, name: `Neon_${name}` });
  OWN = { breath: glow("gardenBreath"), burst: glow("gardenBurst"), drop: new THREE.MeshBasicMaterial({ color: "#9adcff", transparent: true, opacity: 0.85, name: "gardenDrop" }), dropGeo: new THREE.SphereGeometry(0.03, 6, 4), ringGeo: new THREE.TorusGeometry(1, 0.03, 4, 64) };
  return OWN;
}
/** A moving part's meshes, built at its own origin, in the land's materials. */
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
    const b = new RoomBatch(), at = (lx, ld, ry = 0, s = 1, y = 0) => b.at(lx, ld, ry, s, y);
    const S = k.state;
    S.wet = [-1e9, -1e9, -1e9];
    S.cut = SPRIG_DEG.map(() => -1e9);
    // ---- the herb beds ----
    for (let i = 0; i < 3; i++) {
      const [x, z] = tf(BEDS_AT, BEDS_RY, BED_X[i], 0);
      at(x, z, BEDS_RY);
      for (const s of [-1, 1]) {
        b.put("toon", "box", "#9a6438", s * 0.61, 0.21, 0, 0.08, 0.42, 1.2); // the planks
        b.put("toon", "box", "#8a5a34", 0, 0.21, s * 0.56, 1.3, 0.42, 0.08);
        for (const t of [-1, 1]) b.put("toon", "cyl6", "#6a4428", s * 0.61, 0.25, t * 0.56, 0.06, 0.5, 0.06);
      }
      b.put("toon", "box", "#7a5838", 0, 0.36, 0, 1.14, 0.06, 1.04); // dry soil
      for (let r = 0; r < 3; r++) b.put("toon", "box", "#6a4a2e", 0, 0.395, -0.33 + r * 0.33, 1.08, 0.012, 0.06); // the furrows
      b.put("toon", "box", "#e8dcc0", -0.42, 0.55, 0.5, 0.14, 0.09, 0.02); // its tag on a stick
      b.put("toon", "cyl6", "#6a4428", -0.42, 0.42, 0.5, 0.012, 0.3, 0.012);
      b.put("glow", "box", ["#5ad86a", "#b58aff", "#ffd23a"][i], -0.42, 0.55, 0.512, 0.08, 0.02, 0.005);
      k.solid(x, z, 1.3, 1.2, 0.42, 0, true, true, BEDS_RY);
    }
    { // the water butt the can is filled from, and stepping stones along the beds' front
      const [x, z] = tf(BEDS_AT, BEDS_RY, 2.8, 0.1);
      at(x, z, BEDS_RY);
      b.cask(0, 0, 0, 0.45, 1.0);
      b.put("toon", "cyl", "#3a8ac8", 0, 0.98, 0, 0.32, 0.02, 0.32);
      b.put("toon", "cyl6", "#8a8aa8", 0, 0.25, 0.42, 0.04, 0.12, 0.04, Math.PI / 2);
      k.post(x, z, 0.45, 1.0);
      for (let j = 0; j < 6; j++) { const [px, pz] = tf(BEDS_AT, BEDS_RY, -2.3 + j * 0.92, 1.15 + (j % 2) * 0.12); at(px, pz, j); b.put("flat", "cyl6", "#b7a8d8", 0, 0.02, 0, 0.36, 0.04, 0.3); }
    }
    // ---- the hedge: a wheelbarrow of clippings beside where you stand to prune ----
    {
      const [x, z] = tf(HEDGE_AT, HEDGE_RY, 2.5, 1.7), ry = HEDGE_RY + Math.PI / 2;
      at(x, z, ry);
      b.put("toon", "box", "#6a7aa0", 0, 0.62, 0, 0.62, 0.32, 0.92);
      b.put("toon", "box", "#5a6a90", 0, 0.47, 0, 0.5, 0.04, 0.8);
      b.put("toon", "cyl", "#3a2a3a", 0, 0.2, 0.55, 0.2, 0.08, 0.2, 0, 0, Math.PI / 2);
      for (const s of [-1, 1]) {
        b.put("toon", "box", "#7a4e30", s * 0.24, 0.5, -0.2, 0.05, 0.05, 1.3, -0.15);
        b.put("toon", "box", "#7a4e30", s * 0.22, 0.22, -0.3, 0.05, 0.42, 0.05);
      }
      for (let j = 0; j < 5; j++) b.put("flat", "ico", j % 2 ? "#3cb050" : "#2f9a46", -0.15 + (j % 3) * 0.15, 0.82, -0.25 + j * 0.13, 0.15);
      k.solid(x, z, 0.75, 1.5, 0.85, 0, true, true, ry);
    }
    // ---- the breathing stones ----
    at(...STONES_AT);
    b.put("flat", "cyl", "#cfc4e4", 0, 0.012, 0, 2.7, 0.024, 2.7); // fine gravel
    b.put("flat", "cyl", "#8a80b0", 0, 0.08, 0, 0.62, 0.16, 0.62); // the sitting stone
    b.put("toon", "cyl", "#a49ac8", 0, 0.165, 0, 0.5, 0.012, 0.5);
    k.solid(...STONES_AT, 1.2, 1.2, 0.16, 0, true, false);
    const runes = new RoomBatch(); // the runes' light: one mesh in its own material (its opacity is your breath)
    runes.at(...STONES_AT);
    runes.put("glow", "thinring", "#9ae8ff", 0, 0.05, 0, 2.35, 2.35, 6, Math.PI / 2);
    STONE_DEG.forEach((deg, i) => {
      const [sx, sz] = pol(STONE_R, deg), x = STONES_AT[0] + sx, z = STONES_AT[1] + sz, ry = look(x, z, ...STONES_AT), h = STONE_H[i];
      at(x, z, ry);
      b.put("flat", "dod", "#9a90c0", 0, 0.78 * h, 0, 0.4, 0.88 * h, 0.3);
      b.put("flat", "dod", "#b0a6d6", 0.04, 1.45 * h, -0.02, 0.26, 0.24, 0.22, 0.2, 0.4);
      for (let j = 0; j < 4; j++) b.put("flat", "dod", "#7a7090", Math.cos(j * 1.7) * 0.42, 0.06, Math.sin(j * 1.7) * 0.36, 0.1);
      glyph(b, "toon", "#5a4a7a", 0.265, h); // the rune, carved
      runes.at(x, z, ry);
      glyph(runes, "glow", "#aef0ff", 0.285, h); // and its light over it
      runes.put("glow", "sph", "#7ad8ff", 0, 0.92 * h, 0.3, 0.16, 0.3, 0.04);
      k.post(x, z, 0.34, 1.6 * h);
    });
    const g = new THREE.Group();
    g.name = "garden-props";
    b.flush(g, outdoorMats());
    k.frame.add(g);
    const rg = new THREE.Group();
    runes.flush(rg, { glow: own().breath }, { shadow: false });
    k.frame.add(rg);
  },
  update(dt, t, k) {
    const S = k.state, T = now();
    for (const f of S.ticks ?? []) f(dt, T);
    if (!S.breathing) own().breath.opacity = 0.16 + 0.1 * Math.sin(T * 0.75); // the stones breathe slowly by themselves
  },
  parts: {
    "garden:water": (k) => {
      const S = k.state, g = new THREE.Group();
      k.place(g, 0, 0);
      // per bed: the wet soil (spreads under the can) and its herbs (droop dry, stand up watered)
      const beds = BED_X.map((bx, i) => {
        const [x, z] = tf(BEDS_AT, BEDS_RY, bx, 0);
        const wet = lmesh((bb) => bb.put("toon", "box", "#3a2616", 0, 0, 0, 1.12, 0.014, 1.02));
        wet.position.set(x, 0.398, z);
        wet.rotation.y = BEDS_RY;
        wet.visible = false;
        const herbs = lmesh((bb) => herbsOf(bb, i));
        herbs.position.set(x, 0.39, z);
        herbs.rotation.y = BEDS_RY;
        g.add(wet, herbs);
        return { wet, herbs, x, z };
      });
      // the can: by the water butt, till you water; then over the bed, tipped with each tap, water falling from its rose
      const can = lmesh((bb) => {
        bb.put("toon", "cyl", "#5ab4d8", 0, 0.14, 0, 0.15, 0.28, 0.13);
        bb.put("toon", "cyl", "#4a9ac0", 0, 0.285, 0, 0.13, 0.03, 0.11);
        bb.put("toon", "tor", "#4a9ac0", 0, 0.3, 0.02, 0.13, 0.13, 0.4, 0, Math.PI / 2);
        bb.put("toon", "cyl6", "#5ab4d8", 0, 0.2, -0.24, 0.025, 0.3, 0.025, -1.0);
        bb.put("toon", "cone", "#8adcff", 0, 0.3, -0.37, 0.055, 0.07, 0.055, -1.0 - Math.PI / 2);
      });
      can.rotation.order = "YXZ"; // (turned to the bed, then tipped forward)
      const drops = new THREE.Group();
      for (let j = 0; j < 6; j++) drops.add(new THREE.Mesh(own().dropGeo, own().drop));
      drops.visible = false;
      g.add(can, drops);
      const rest = tf(BEDS_AT, BEDS_RY, 2.45, 0.85);
      const park = () => { can.position.set(rest[0], 0, rest[1]); can.rotation.set(0, BEDS_RY + 0.6, 0); };
      park();
      let bed = -1, pour = 0, held = 0, wetAmt = 0;
      const pick = () => { let best = 0; for (let i = 1; i < 3; i++) if (S.wet[i] < S.wet[best]) best = i; return best; }; // the driest
      const show = (T) => beds.forEach((B, i) => {
        const was = T - S.wet[i] < WET_SECS ? 1 : 0, w = i === bed ? Math.max(wetAmt, was) : was;
        B.wet.visible = w > 0.02;
        B.wet.scale.set(Math.max(0.02, w), 1, Math.max(0.02, Math.min(1, w * 1.6)));
        B.herbs.scale.set(1, 0.7 + 0.3 * w, 1);
      });
      show(now());
      let shown = -1;
      (S.ticks ||= []).push((dt, T) => {
        if (held > 0 && (held -= dt) <= 0) (bed = -1), (wetAmt = 0), park(); // the play ended without the server's word
        if (bed < 0) {
          drops.visible = false;
          if (T - shown > 1) (shown = T), show(T); // (the beds dry out slowly: once a second is plenty)
          return;
        }
        pour = Math.max(0, pour - dt * 1.6);
        can.rotation.x = -0.15 - 0.85 * Math.min(1, pour * 1.5);
        drops.visible = pour > 0.05;
        if (drops.visible) {
          const sx = can.position.x - Math.sin(BEDS_RY) * 0.4, sz = can.position.z - Math.cos(BEDS_RY) * 0.4;
          drops.children.forEach((d, j) => {
            const f = (T * 2.4 + j / 6) % 1;
            d.position.set(sx + Math.sin(j * 2.1) * 0.06, can.position.y + 0.12 - f * 0.55, sz + Math.cos(j * 1.3) * 0.06);
          });
        }
        show(T);
      });
      return edges({
        obj: g,
        anim(s) {
          if (!s.active) { if (bed >= 0) held = 1.2; return; }
          held = 0;
          if (bed < 0) (bed = pick()), (wetAmt = 0);
          const B = beds[bed], [cx, cz] = tf(BEDS_AT, BEDS_RY, BED_X[bed] + 0.1, 0.7);
          can.position.set(cx, 0.8, cz);
          can.rotation.y = BEDS_RY; // (its spout towards the bed's middle)
          if (s.tap) (pour = 1), k.sparks(B.x, 0.5, B.z, "#8adcff", 5);
          wetAmt = Math.max(wetAmt, s.value);
        },
        done() {
          if (bed < 0) bed = pick();
          S.wet[bed] = now();
          k.sparks(beds[bed].x, 0.7, beds[bed].z, "#7ae86a", 12);
          bed = -1;
          wetAmt = 0;
          held = 0;
          park();
          show(now());
        },
      });
    },
    "garden:prune": (k) => {
      const S = k.state, g = new THREE.Group();
      k.place(g, 0, 0);
      // the shaggy sprigs: each grows out of the hedge's inner face, falls when snipped, grows back later
      const sprigs = SPRIG_DEG.map((dd, i) => {
        const [x, z] = pol(18.95, HEDGE_TH + dd), ry = look(x, z, 0, 0);
        const m = lmesh((bb) => {
          bb.put("toon", "cyl6", "#6a4a2c", 0, 0, 0.05, 0.03, 0.7, 0.03, Math.PI / 2); // a shoot grown out of shape (from inside the hedge): new growth, paler
          bb.put("flat", "ico", "#5ac04a", 0, -0.02, 0.12, 0.2, 0.22, 0.14);
          bb.put("flat", "ico", "#8ae07a", 0, 0.03, 0.44, 0.26);
          bb.put("flat", "ico", "#a8f08a", 0.15, 0.14, 0.34, 0.19);
          bb.put("flat", "ico", "#6ad05a", -0.13, -0.07, 0.3, 0.18);
          bb.put("flat", "ico", "#b8f89a", 0.03, 0.24, 0.52, 0.14);
        });
        const home = { x, y: SPRIG_Y[i], z, ry };
        g.add(m);
        const sp = { m, home, fall: null };
        reset(sp);
        return sp;
      });
      function reset(sp, s = 1) {
        sp.fall = null;
        sp.m.position.set(sp.home.x, sp.home.y, sp.home.z);
        sp.m.rotation.set(0, sp.home.ry, 0);
        sp.m.scale.setScalar(s);
      }
      // the shears: in the wheelbarrow, till you prune; then at the sprig, snipping
      const shears = new THREE.Group(), bladeL = new THREE.Group(), bladeR = new THREE.Group();
      const blade = (s) => lmesh((bb) => {
        bb.put("toon", "box", "#d8d4ec", s * 0.015, 0, -0.17, 0.03, 0.012, 0.3, 0, s * 0.04);
        bb.put("toon", "box", "#ff6a3a", -s * 0.03, 0, 0.13, 0.04, 0.035, 0.22, 0, -s * 0.12);
      });
      bladeL.add(blade(-1));
      bladeR.add(blade(1));
      shears.add(bladeL, bladeR, lmesh((bb) => bb.put("toon", "cyl6", "#8a8aa8", 0, 0, 0, 0.025, 0.03, 0.025)));
      shears.scale.setScalar(1.6); // (big enough to read at the camera's distance)
      g.add(shears);
      const rest = tf(HEDGE_AT, HEDGE_RY, 2.4, 1.7);
      const park = () => { shears.position.set(rest[0], 0.84, rest[1]); shears.rotation.set(0, HEDGE_RY + 1.2, Math.PI / 2); bladeL.rotation.y = 0.05; bladeR.rotation.y = -0.05; };
      park();
      let snip = 0, playing = false, held = 0;
      (S.ticks ||= []).push((dt, T) => {
        if (held > 0 && (held -= dt) <= 0) (playing = false), park();
        for (let i = 0; i < sprigs.length; i++) {
          const sp = sprigs[i], m = sp.m;
          if (sp.fall) { // it drops off the hedge, turning, and lies where it lands
            const f = sp.fall;
            if (f.t < 1.4) {
              f.t += dt;
              f.vy -= 9.8 * dt;
              m.position.y = Math.max(0.08, m.position.y + f.vy * dt);
              m.position.x -= (sp.home.x / 19) * 0.45 * dt; // (a little way in from the hedge)
              m.position.z -= (sp.home.z / 19) * 0.45 * dt;
              if (m.position.y > 0.09) m.rotation.x += f.spin * dt;
            }
            if (T - S.cut[i] > REGROW_SECS) (S.cut[i] = -1e9), reset(sp, 0.05);
          } else if (m.scale.x < 1) m.scale.setScalar(Math.min(1, m.scale.x + dt * 0.8)); // growing back
        }
        if (playing) {
          snip = Math.max(0, snip - dt * 5);
          const open = 0.5 * (1 - snip);
          bladeL.rotation.y = open;
          bladeR.rotation.y = -open;
        }
      });
      return edges({
        obj: g,
        anim(s) {
          if (!s.active) { if (playing) held = 0.8; return; }
          held = 0;
          if (!playing) { // a fresh round: if fewer than three are left on it, the hedge grows them all back first
            playing = true;
            if (sprigs.filter((sp) => !sp.fall).length < 3) sprigs.forEach((sp, i) => ((S.cut[i] = -1e9), reset(sp)));
          }
          const cur = sprigs.findIndex((sp) => !sp.fall);
          if (cur < 0) return;
          const h = sprigs[cur].home, [x, z] = pol(18.4, HEDGE_TH + SPRIG_DEG[cur]);
          shears.position.set(x, h.y + 0.02, z);
          shears.rotation.set(0, h.ry, 0); // the blades at the hedge, the handles at you
          if (s.tap) {
            snip = 1;
            S.cut[cur] = now();
            sprigs[cur].fall = { t: 0, vy: 0.5, spin: cur % 2 ? 3 : -3 };
            k.sparks(h.x, h.y, h.z, "#5ad06a", 6);
          }
          if (s.flub) snip = 0.7;
        },
        done() { playing = false; held = 0; park(); },
      });
    },
    "garden:stones": (k) => {
      const S = k.state, g = new THREE.Group();
      k.place(g, 0, 0);
      // the burst: a ring of light that runs out over the gravel when a breath is done
      const ring = new THREE.Mesh(own().ringGeo, own().burst);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(STONES_AT[0], 0.1, STONES_AT[1]);
      ring.visible = false;
      g.add(ring);
      let burst = -1;
      (S.ticks ||= []).push((dt) => {
        if (burst < 0) return;
        burst += dt / 1.8;
        if (burst >= 1) return void ((burst = -1), (ring.visible = false));
        ring.visible = true;
        ring.scale.setScalar(1 + burst * 5);
        own().burst.opacity = 0.9 * (1 - burst);
      });
      return edges({
        obj: g,
        anim(s) {
          S.breathing = !!s.active;
          if (!s.active) return;
          const m = s.p?.meter, still = m?.label !== "stand still";
          own().breath.opacity = still ? 0.22 + 0.78 * (m?.breath ?? 0) : 0.1; // in: the runes brighten; out: they fade
        },
        done() { burst = 0; S.breathing = false; },
      });
    },
  },
  plays: {
    "garden:water": { type: "pump", n: 4, words: "Tip the can over the bed" },
    "garden:prune": { type: "beat", n: 3, period: 1.1, words: "Snip on the beat" },
    "garden:stones": { type: "breathe", secs: 6, words: "Stand still and breathe with the stones" },
  },
};

/** A breathing stone's rune, on its face towards the ring's middle. */
function glyph(b, kind, c, z0, h) {
  b.put(kind, "box", c, 0, 0.92 * h, z0, 0.05, 0.42, 0.02);
  b.put(kind, "box", c, -0.07, 1.0 * h, z0, 0.05, 0.2, 0.02, 0, 0, 0.7);
  b.put(kind, "box", c, 0.07, 0.84 * h, z0, 0.05, 0.2, 0.02, 0, 0, 0.7);
  b.put(kind, "box", c, 0, 0.66 * h, z0, 0.18, 0.04, 0.02);
}

/** Each bed's herbs (at the bed's middle, over its soil): mint, lavender, sunleaf. */
function herbsOf(b, i) {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const x = -0.36 + c * 0.36 + (r % 2) * 0.05, z = -0.33 + r * 0.33;
    if (i === 0) {
      b.put("flat", "ico", c % 2 ? "#3cc05a" : "#5ad86a", x, 0.1, z, 0.15, 0.13, 0.15);
      b.put("flat", "ico", "#6ae87a", x + 0.04, 0.2, z - 0.02, 0.08);
    } else if (i === 1) {
      b.put("flat", "ico", "#7aa86a", x, 0.05, z, 0.09, 0.06, 0.09);
      for (const s of [-1, 1]) {
        b.put("toon", "cyl6", "#6a9a4a", x + s * 0.04, 0.17, z, 0.012, 0.3, 0.012, 0, 0, s * 0.15);
        b.put("toon", "cone6", "#b58aff", x + s * 0.065, 0.36, z, 0.035, 0.14, 0.035, 0, 0, s * 0.15);
      }
    } else {
      b.put("toon", "half", "#8ad43a", x, 0.02, z, 0.13, 0.07, 0.13);
      b.put("toon", "cyl6", "#5a9a3a", x, 0.12, z, 0.01, 0.2, 0.01);
      b.put("toon", "sph", "#ffd23a", x, 0.23, z, 0.05);
    }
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
