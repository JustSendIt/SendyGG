// A trading post's cellar (realm/citadel/rooms.js "post", one under each of the regions' trading posts): the caravans'
// warehouse. Caravan Day: sort the jumbled delivery on the pallet, each crate flying to its own stack by the wall (the
// last one stays in your arms); load it onto the caravan wagon's bed; then haul on the winch till the cellar gate is up,
// and the wagon rolls out through it into the tunnel. On the surface, by the post: a cellar hatch, its doors open on
// steps down into the dark, a lantern on a pole beside it.
//
// The pocket (18 × 18, 8 high): the door in the near wall, a stair up to the hatch in the ceiling beside it; the cargo
// on the left, the wagon on the right, its tailboard to you and its shafts to the gate; the gate in the far wall in
// line with the wagon (lx 4), the winch at its left. The walk from the mat to each station stays clear.
import { REGION_TINT } from "/realm/citadel/kit.js";
import { smooth01 as ease, seconds as now } from "../../../helpers.js";

const PALLET = [-5, 9.7], STACKS = [[-7.85, 6.4], [-7.85, 8.6], [-7.85, 10.8]], WAGON = [4, 10.9], GATE = [4, 17.62], WINCH = [1, 17.3];
const STAMP = ["#8ad43a", "#ff6ad5", "#5ab4ff"]; // the three kinds of cargo: grain, cloth, ore
const SORT = [0, 2, 1, 0]; // which stack each of the pallet's crates goes to
const LIFT = 4.1; // m: the portcullis rises this far

/** A cargo crate (w × h × d about its own middle), its region's stamp on two faces. */
function crate(b, w, h, d, stamp, wood = "#a8743e") {
  b.put("toon", "box", wood, 0, 0, 0, w, h, d);
  for (const s of [-1, 1]) b.put("toon", "box", "#5a3a24", s * (w / 2 - 0.05), 0, 0, 0.06, h + 0.01, d + 0.01);
  b.put("toon", "box", "#5a3a24", 0, 0, 0, w + 0.01, 0.06, d + 0.01);
  for (const s of [-1, 1]) b.put("glow", "box", stamp, 0, h * 0.18, s * (d / 2 + 0.005), w * 0.32, h * 0.22, 0.004);
}

export default {
  look: { finish: "barracks" }, // (the house style: rooms-finish.js)
  build(k) {
    const { b } = k, tint = REGION_TINT[k.room.region] ?? "#ffd23a";
    // ---- the stair up to the hatch you came down by (along the near wall, left of the door) ----
    for (let i = 0; i < 12; i++) {
      k.at(-2.4 - i * 0.52, 0.62);
      b.put("toon", "box", "#6a4a30", 0, 0.28 + i * 0.56, 0, 0.5, 0.1, 1.1);
      b.put("toon", "box", "#4a3424", 0, (0.28 + i * 0.56) / 2, 0.5, 0.08, 0.28 + i * 0.56, 0.08);
    }
    k.at(-5.25, 1.17);
    b.put("toon", "box", "#4a3424", 0, 4.3, 0, 8.2, 0.08, 0.06, 0, 0, -0.79); // its rail
    k.at(-8.1, 0.65);
    b.put("toon", "box", "#2a2018", 0, 7.96, 0, 1.5, 0.08, 1.3); // the hatch in the ceiling, a slit of daylight round it
    b.put("glow", "box", "#ffe8b0", 0, 7.9, 0, 1.6, 0.02, 0.05);
    b.put("glow", "box", "#ffe8b0", 0.78, 7.9, 0, 0.05, 0.02, 1.3);
    k.solid(-5.65, 0.62, 6.5, 1.2, 7.5, 0, false, true);
    // ---- the cargo: three sorted stacks by the left wall, the jumbled pallet in front of where you stand ----
    STACKS.forEach(([x, z], s) => {
      k.at(x, z);
      b.put("toon", "box", "#5a3a24", 0, 0.04, 0, 0.9, 0.08, 0.8); // its own pallet
      for (let j = 0; j < 2; j++) { k.at(x, z, j * 0.15, 1, 0.33 + j * 0.5); crate(b, 0.62, 0.5, 0.5, STAMP[s]); }
      k.at(-8.88, z);
      b.put("toon", "box", "#3a2a1e", 0, 2.4, 0, 0.06, 0.4, 1.0); // the plank over it, in its cargo's colour
      b.put("glow", "box", STAMP[s], 0.04, 2.4, 0, 0.02, 0.12, 0.7);
      k.solid(x, z, 0.95, 0.85, 1.1);
    });
    k.at(...PALLET);
    b.put("toon", "box", "#6a4a30", 0, 0.07, 0, 1.7, 0.14, 1.25);
    for (const s of [-1, 0, 1]) b.put("toon", "box", "#4a3424", s * 0.75, 0.03, 0, 0.12, 0.06, 1.25);
    k.solid(...PALLET, 1.7, 1.25, 0.14, 0, true, false);
    // shelves of sacks and jars at the back left, barrels by the door
    k.at(-8.2, 14.6);
    for (const y of [0.05, 1.0, 1.95]) b.put("toon", "box", "#6a4a30", 0, y, 0, 1.0, 0.08, 3.2);
    for (const z of [-1.55, 1.55]) b.put("toon", "box", "#4a3424", 0, 1.3, z, 1.0, 2.6, 0.1);
    for (let j = 0; j < 5; j++) {
      b.put("toon", "sph", "#c8a878", 0.05, 0.36, -1.2 + j * 0.6, 0.32, 0.3, 0.26);
      b.put("toon", "cyl", ["#8a7ab8", "#c86a4a", "#6a9ac8"][j % 3], 0.1, 1.24 + (j % 2) * 0.04, -1.2 + j * 0.6, 0.13, 0.4 + (j % 2) * 0.08, 0.13);
      b.put("toon", "box", "#a8743e", 0, 2.2, -1.2 + j * 0.6, 0.42, 0.36, 0.4);
    }
    k.solid(-8.2, 14.6, 1.1, 3.3, 2.7);
    for (const [x, z] of [[-8.2, 2.9], [-7.3, 3.5], [-8.2, 4.1]]) {
      k.at(x, z);
      b.cask(0, 0, 0, 0.45, 1.1);
      k.post(x, z, 0.45, 1.1);
    }
    // ---- the right wall: the clerk's desk by the door, hay and sacks along the wagon ----
    k.at(7.2, 3.6, -Math.PI / 2);
    b.put("toon", "box", "#7a5436", 0, 0.85, 0, 2.0, 0.1, 0.9);
    b.put("toon", "box", "#5a3e2a", 0, 0.42, -0.35, 1.9, 0.84, 0.12);
    for (const x of [-0.9, 0.9]) b.put("toon", "box", "#5a3e2a", x, 0.42, 0.05, 0.1, 0.84, 0.8);
    b.put("toon", "box", "#fff4dc", -0.3, 0.92, 0.05, 0.6, 0.04, 0.42); // the open ledger
    b.put("toon", "box", "#3a2458", -0.3, 0.91, 0.05, 0.64, 0.03, 0.46);
    b.put("toon", "cyl", "#3a2a3a", 0.55, 0.95, -0.1, 0.06, 0.12, 0.06); // ink, a lamp
    b.put("toon", "cyl6", "#3a2a3a", 0.7, 1.05, 0.15, 0.04, 0.3, 0.04);
    b.put("glow", "sph", "#ffd88a", 0.7, 1.28, 0.15, 0.08);
    k.solid(7.2, 3.6, 0.95, 2.05, 1.0); // (the post's keeper stands at its end: rooms.js POST_KEEPERS, a Universe NPC)
    for (const [x, z, hay] of [[7.9, 9.2, true], [7.9, 11.0, false], [7.6, 13.2, true]]) {
      k.at(x, z);
      if (hay) { b.put("toon", "box", "#e8c860", 0, 0.4, 0, 0.9, 0.8, 1.3); b.put("toon", "box", "#c8a040", 0, 0.4, 0, 0.92, 0.1, 1.32); }
      else for (let j = 0; j < 3; j++) b.put("toon", "sph", "#c8a878", (j % 2) * 0.3 - 0.15, 0.32 + Math.floor(j / 2) * 0.45, (j - 1) * 0.35, 0.34, 0.3, 0.28);
      k.solid(x, z, 1.0, 1.4, 0.95);
    }
    // ---- the gate in the far wall, in line with the wagon; the winch at its left; the wagon's ruts to it ----
    k.at(GATE[0], GATE[1]);
    for (const s of [-1, 1]) { b.put("toon", "box", "#6a6a82", s * 1.8, 2.25, 0, 0.55, 4.5, 0.76); for (let j = 0; j < 5; j++) b.put("toon", "box", "#5a5a72", s * 1.8, 0.45 + j * 0.9, 0.385, 0.6, 0.05, 0.01); }
    b.put("toon", "box", "#6a6a82", 0, 4.8, 0, 4.15, 0.6, 0.76); // the lintel
    b.put("toon", "box", "#5e4a36", 0, 6.55, -0.27, 4.15, 3.3, 0.2); // the wall over it (the raised portcullis hides behind)
    b.put("glow", "box", "#ffd23a", 0, 5.12, 0.39, 3.6, 0.06, 0.01);
    b.put("toon", "box", "#0c0814", 0, 2.2, 0.32, 3.1, 4.4, 0.04); // the tunnel's dark
    b.put("glow", "box", "#ffd8a0", 0, 1.15, 0.3, 0.7, 0.9, 0.01); // daylight at its far end
    b.put("toon", "box", "#2a1e30", 0, 1.15, 0.29, 0.9, 1.08, 0.008);
    for (const s of [-1, 1]) { b.put("glow", "sph", "#ffd88a", s * 1.05, 2.9, 0.28, 0.07); b.put("glow", "sph", "#ffd88a", s * 0.55, 2.0, 0.28, 0.04); }
    k.solid(GATE[0], GATE[1], 4.2, 0.78, 5.2);
    for (const x of [-0.8, 0.8]) { k.at(WAGON[0] + x, 14.3); b.put("toon", "box", "#2e2418", 0, 0.006, 0, 0.26, 0.012, 6.6); }
    k.at(...WINCH);
    b.put("toon", "box", "#5a3e2a", 0, 1.3, 0.25, 0.42, 2.6, 0.42); // its post
    b.put("toon", "cyl", "#3a2a2a", 0, 1.75, -0.05, 0.1, 0.5, 0.1, Math.PI / 2); // the axle
    b.put("toon", "box", "#4a4a5e", 0, 4.7, 0.25, 0.08, 6.0, 0.08); // the chain up to its pulley, and across to the gate
    b.put("toon", "cyl", "#5a5a72", 0, 7.7, 0.25, 0.22, 0.12, 0.22, 0, 0, Math.PI / 2);
    b.put("toon", "box", "#4a4a5e", 1.5, 7.7, 0.32, 3.0, 0.08, 0.08);
    k.solid(WINCH[0], WINCH[1] + 0.15, 1.8, 0.75, 2.6);
    // ---- the post's banner on the far wall, lanterns from the beams ----
    k.at(-4.5, 17.92);
    b.put("toon", "box", "#3a2a1e", 0, 6.1, 0, 1.8, 0.1, 0.12);
    b.put("toon", "box", tint, 0, 4.7, 0, 1.4, 2.7, 0.04);
    b.put("toon", "pyr", tint, 0, 3.2, 0, 0.99, 0.6, 0.03, Math.PI, Math.PI / 4);
    b.put("glow", "ring", "#ffd23a", 0, 4.9, -0.04, 0.38, 0.38, 0.5);
    for (let j = 0; j < 6; j++) { const a = (j / 6) * Math.PI * 2; b.put("glow", "box", "#ffd23a", Math.cos(a) * 0.19, 4.9 + Math.sin(a) * 0.19, -0.04, 0.38, 0.035, 0.01, 0, 0, a); }
    for (const [x, z] of [[-3, 5], [3, 14], [-2.5, 13]]) {
      k.at(x, z);
      b.put("toon", "cyl6", "#3a2a2a", 0, 7.2, 0, 0.015, 1.2, 0.015);
      b.put("toon", "cone6", "#3a2a2a", 0, 6.62, 0, 0.16, 0.14, 0.16);
      b.put("glow", "sph", "#ffd88a", 0, 6.4, 0, 0.12, 0.16, 0.12);
      b.put("toon", "cyl6", "#3a2a2a", 0, 6.22, 0, 0.13, 0.05, 0.13);
    }
  },
  update(dt, t, k) {
    const T = now();
    for (const f of k.state.ticks ?? []) f(dt, T);
  },
  /** On the surface, at the door: the cellar hatch, its doors thrown open on steps going down, a lantern beside it. */
  outside(k) {
    const { b } = k, up = k.y0 - k.room.floor; // (the colliders are made from the pocket's floor: lift them to the ground)
    k.at(0, 1.6);
    b.put("toon", "box", "#8a7ab8", 0, -0.35, 0, 2.5, 1.2, 2.9); // the stone curb, sunk into the slope
    b.put("toon", "box", "#b7a8d8", 0, 0.26, 0, 2.6, 0.04, 3.0);
    b.put("toon", "box", "#120a1c", 0, 0.281, 0.15, 1.9, 0.01, 2.3); // the dark going down
    for (let i = 0; i < 3; i++) b.put("toon", "box", "#6a5a8a", 0, 0.272 - i * 0.004, -0.95 + i * 0.38, 1.85, 0.03, 0.08); // the top steps' edges
    for (const s of [-1, 1]) { // the doors, thrown open either side
      b.put("toon", "box", "#7a4e30", s * 1.75, 0.36, 0.15, 1.0, 0.08, 2.3, 0, 0, s * -0.18);
      for (const z of [-0.6, 0.6]) b.put("toon", "box", "#3a2a2a", s * 1.75, 0.41, 0.15 + z, 1.02, 0.03, 0.12, 0, 0, s * -0.18);
      b.put("toon", "tor", "#c89a3a", s * 2.05, 0.47, 0.15, 0.08, 0.08, 0.3, Math.PI / 2);
    }
    k.at(2.7, -0.6);
    b.put("toon", "cyl6", "#3a2458", 0, 1.2, 0, 0.07, 2.4, 0.07); // the lantern's pole
    b.put("toon", "box", "#3a2458", -0.25, 2.35, 0, 0.5, 0.06, 0.06);
    b.put("glow", "sph", "#ffd88a", -0.45, 2.1, 0, 0.13, 0.17, 0.13);
    b.put("toon", "cone6", "#3a2458", -0.45, 2.3, 0, 0.16, 0.12, 0.16);
    b.put("toon", "box", "#fff4dc", 0, 1.55, 0.1, 0.5, 0.36, 0.04); // its sign: a crate
    b.put("toon", "box", "#a8743e", 0, 1.55, 0.125, 0.22, 0.18, 0.02);
    for (const [x, z, s] of [[-2.9, 2.0, 0], [-2.75, 2.85, 1]]) { k.at(x, z, s * 0.4, 1, 0.3); crate(b, 0.62, 0.6, 0.55, STAMP[s]); }
    k.solid(0, 1.6, 2.6, 3.0, 1.2, up - 0.95, true, true); // (its top 0.25 over the ground at the door)
    k.solid(2.7, -0.6, 0.3, 0.3, 2.4, up - 0.5, false, true);
    k.solid(-2.85, 2.45, 1.0, 1.6, 0.95, up - 0.3, true, true);
  },
  parts: {
    "post:cargo": (k) => {
      const S = k.state, g = new k.THREE.Group();
      k.place(g, 0, 0);
      const slots = [[-0.42, 0.39, -0.3], [0.38, 0.39, -0.25], [-0.05, 0.39, 0.32], [0.05, 0.89, -0.25]]; // on the pallet, jumbled
      const crates = SORT.map((s, i) => {
        const c = k.mesh((bb) => crate(bb, 0.62, 0.5, 0.5, STAMP[s]));
        g.add(c);
        return { c, s, from: [PALLET[0] + slots[i][0], slots[i][1], PALLET[1] + slots[i][2]], ry: i * 0.5 - 0.6, fly: -1, to: null };
      });
      const home = (cr) => { cr.c.position.set(...cr.from); cr.c.rotation.set(0, cr.ry, 0); cr.c.scale.setScalar(1); cr.fly = -1; cr.to = null; };
      crates.forEach(home);
      let sent = 0, sortedAt = -1, playing = false, held = 0;
      const reset = () => { sent = 0; sortedAt = -1; crates.forEach((cr) => { home(cr); cr.c.scale.setScalar(0.05); }); };
      (S.ticks ||= []).push((dt, T) => {
        if (held > 0 && (held -= dt) <= 0) (playing = false), reset();
        if (sortedAt > 0 && T - sortedAt > 14 && !playing) reset(); // a new delivery comes down
        for (const cr of crates) {
          if (cr.c.scale.x < 1 && cr.fly < 0) cr.c.scale.setScalar(Math.min(1, cr.c.scale.x + dt * 3));
          if (cr.fly < 0 || cr.fly >= 1) continue;
          cr.fly = Math.min(1, cr.fly + dt / 0.55);
          const f = cr.fly, [x0, y0, z0] = cr.from, [x1, y1, z1] = cr.to;
          cr.c.position.set(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f + Math.sin(f * Math.PI) * 1.1, z0 + (z1 - z0) * f);
          cr.c.rotation.y = cr.ry + (0 - cr.ry) * f;
        }
      });
      let carry = null;
      return edges({
        obj: g,
        anim(s) {
          if (!s.active) { if (playing) held = 1.5; return; }
          held = 0;
          if (!playing) { playing = true; if (sent > 0) reset(); }
          if (s.tap && sent < crates.length) { // the next crate to its own stack (on top of the two there)
            const cr = crates[sent], n = crates.slice(0, sent).filter((o) => o.s === cr.s).length, [x, z] = STACKS[cr.s];
            cr.to = [x, 1.33 + n * 0.5, z];
            cr.fly = 0;
            sent++;
            k.sparks(...[cr.from[0], 0.9, cr.from[2]], STAMP[cr.s], 4);
          }
        },
        done() { playing = false; held = 0; sortedAt = now(); },
        /** The crate you carry to the wagon. */
        carryMesh() {
          return (carry ||= k.mesh((bb) => crate(bb, 0.55, 0.42, 0.45, STAMP[(S.loaded ?? 0) % 3])));
        },
      });
    },
    "post:wagon": (k) => {
      const S = k.state, T3 = k.THREE, g = new T3.Group();
      k.place(g, ...WAGON);
      const body = k.mesh((bb) => wagon(bb));
      const axles = [-1.15, 1.15].map((z) => {
        const a = k.mesh((bb) => {
          bb.put("toon", "cyl6", "#4a3426", 0, 0, 0, 0.05, 2.3, 0.05, 0, 0, Math.PI / 2);
          for (const s of [-1, 1]) {
            bb.put("toon", "tor", "#5a3a2a", s * 1.08, 0, 0, 0.5, 0.5, 0.45, 0, Math.PI / 2);
            bb.put("toon", "cyl", "#3a2a2a", s * 1.08, 0, 0, 0.1, 0.16, 0.1, 0, 0, Math.PI / 2);
            for (let j = 0; j < 4; j++) bb.put("toon", "box", "#7a5436", s * 1.08, 0, 0, 0.04, 0.95, 0.05, (j / 4) * Math.PI); // eight spokes
          }
        });
        a.position.set(0, 0.55, z);
        return a;
      });
      const loads = [[-0.42, -1.05, 0.1], [0.42, -1.0, -0.15], [0, -0.22, 0.3]].map(([x, z, r], i) => {
        const c = k.mesh((bb) => crate(bb, 0.55, 0.42, 0.45, STAMP[i % 3]));
        c.position.set(x, 1.22, z);
        c.rotation.y = r;
        c.visible = false;
        return c;
      });
      const rig = new T3.Group(); // what rolls out: the body, its wheels, its load
      rig.add(body, ...axles, ...loads);
      g.add(rig);
      k.solid(WAGON[0], WAGON[1], 2.4, 3.6, 1.6);
      S.loaded = 0;
      let pop = -1, spin = 0;
      const show = () => loads.forEach((c, i) => (c.visible = i < S.loaded));
      (S.ticks ||= []).push((dt, T) => {
        if (pop >= 0) { pop = Math.min(1, pop + dt * 4); const c = loads[Math.min(S.loaded, loads.length) - 1]; if (c) c.scale.setScalar(0.3 + 0.7 * ease(pop) + 0.15 * Math.sin(pop * Math.PI)); if (pop >= 1) pop = -1; }
        if (S.rollAt == null) return;
        const f = T - S.rollAt; // out through the gate and into the dark; then the next wagon stands in its place
        let z = 0, s = 1;
        if (f < 0.6) z = 0;
        else if (f < 3.2) z = 4.4 * ease((f - 0.6) / 2.6);
        else if (f < 3.9) { z = 4.4 + (f - 3.2) * 1.4; s = Math.max(0.02, 1 - (f - 3.2) / 0.7); }
        else if (f < 7.5) { s = 0; if (S.loaded) (S.loaded = 0), show(); }
        else if (f < 8.1) s = ease((f - 7.5) / 0.6);
        else { S.rollAt = null; s = 1; }
        const dz = z - rig.position.z;
        spin += dz / 0.55;
        axles.forEach((a) => (a.rotation.x = spin));
        rig.position.z = z;
        rig.visible = s > 0.01;
        rig.scale.setScalar(Math.max(0.01, s));
      });
      return edges({
        obj: g,
        done() {
          S.loaded = Math.min(loads.length, (S.loaded ?? 0) + 1);
          show();
          pop = 0;
          k.sparks(WAGON[0], 1.6, WAGON[1] - 1, "#ffd23a", 10);
        },
      });
    },
    "post:gate": (k) => {
      const S = k.state, g = new k.THREE.Group();
      k.place(g, 0, 0);
      const port = k.mesh((bb) => { // the portcullis: iron bars, cross-bands, spikes at its foot
        for (let j = 0; j < 7; j++) { bb.put("toon", "box", "#4a4a5e", -1.35 + j * 0.45, 2.1, 0, 0.09, 4.2, 0.09); bb.put("toon", "cone6", "#5a5a72", -1.35 + j * 0.45, -0.08, 0, 0.06, 0.16, 0.06, Math.PI); }
        for (const y of [0.6, 1.8, 3.0, 4.0]) bb.put("toon", "box", "#3e3e50", 0, y, 0.02, 3.0, 0.1, 0.07);
      });
      port.position.set(GATE[0], 0, GATE[1] - 0.04);
      const wheel = k.mesh((bb) => { // the winch's wheel, facing you
        bb.put("toon", "tor", "#7a5436", 0, 0, 0, 0.72, 0.72, 0.6);
        bb.put("toon", "cyl", "#5a3e2a", 0, 0, 0, 0.14, 0.2, 0.14, Math.PI / 2);
        for (let j = 0; j < 6; j++) {
          const a = (j / 6) * Math.PI * 2;
          bb.put("toon", "box", "#8a5a34", Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0, 0.72, 0.07, 0.07, 0, 0, a);
          bb.put("toon", "cyl6", "#6a4428", Math.cos(a) * 0.72, Math.sin(a) * 0.72, -0.14, 0.035, 0.28, 0.035, Math.PI / 2); // its pegs, towards you
        }
      });
      wheel.position.set(WINCH[0], 1.75, WINCH[1] - 0.32);
      g.add(port, wheel);
      let lift = 0, want = 0, turn = 0, turnTo = 0, playing = false, held = 0;
      (S.ticks ||= []).push((dt, T) => {
        if (held > 0 && (held -= dt) <= 0) (playing = false), (want = 0);
        if (!playing && S.rollAt != null) want = T - S.rollAt < 4.6 ? 1 : 0; // open for the wagon, then down again
        else if (!playing && S.rollAt == null && held <= 0) want = 0;
        const v = want > lift ? 1.4 : 0.55; // (up with a haul, down slowly on its chain)
        lift += Math.sign(want - lift) * Math.min(Math.abs(want - lift), dt * v);
        port.position.y = lift * LIFT;
        turn += (turnTo - turn) * Math.min(1, dt * 6);
        if (!playing && Math.abs(want - lift) > 0.001) turnTo += (want > lift ? -1 : 1) * dt * 3; // it runs back as the gate drops
        wheel.rotation.z = turn;
      });
      return edges({
        obj: g,
        anim(s) {
          if (!s.active) { if (playing) held = 1.6; return; }
          held = 0;
          playing = true;
          want = Math.max(want, s.value * 0.92);
          if (s.tap) (turnTo -= (Math.PI * 2) / 3), k.sparks(GATE[0] - 1.5, 4.6, GATE[1] - 0.5, "#c8c4dc", 4);
        },
        done() { playing = false; held = 0; want = 1; S.rollAt = now(); k.sparks(GATE[0], 2.0, GATE[1] - 1, "#ffd8a0", 16); },
      });
    },
  },
  plays: {
    "post:cargo": { type: "pump", n: 4, carry: "crate", words: "Each crate to its own stack" },
    "post:wagon": { type: "tap", needs: "crate", needsWords: "Your arms are empty: sort the cargo first", words: "Load the crate" },
    "post:gate": { type: "pump", n: 3, words: "Haul on the winch" },
  },
};

/** The caravan wagon's body (its frame: the floor under its middle, +z its shafts, towards the gate). */
function wagon(b) {
  b.put("toon", "box", "#8a5a34", 0, 0.95, 0, 1.9, 0.12, 3.4); // the bed
  for (const x of [-0.6, 0.6]) b.put("toon", "box", "#5a3a24", x, 0.84, 0, 0.12, 0.12, 3.5);
  for (const s of [-1, 1]) {
    b.put("toon", "box", "#9a6438", s * 0.93, 1.22, 0, 0.07, 0.42, 3.4);
    for (let j = 0; j < 4; j++) b.put("toon", "box", "#6a4428", s * 0.96, 1.22, -1.5 + j * 1.0, 0.04, 0.44, 0.07);
    b.put("toon", "box", "#7a4e30", s * 0.42, 0.78, 2.5, 0.06, 0.06, 1.8, 0.12, -s * 0.12); // the shafts
  }
  b.put("toon", "box", "#9a6438", 0, 1.26, 1.67, 1.9, 0.5, 0.07); // the front board, the tailboard (low: you see the load)
  b.put("toon", "box", "#9a6438", 0, 1.14, -1.67, 1.9, 0.3, 0.07);
  for (const z of [-0.9, 0.15, 1.2]) b.put("toon", "arch", "#c8a878", 0, 1.4, z, 0.95, 0.85, 0.25);
  b.put("toon", "cyl", "#fff4dc", 0, 2.3, 1.2, 0.14, 1.85, 0.14, 0, 0, Math.PI / 2); // the canvas, rolled
  for (const x of [-0.6, 0.6]) b.put("toon", "box", "#e8d8b0", x, 1.9, 1.2, 0.06, 0.7, 0.3);
  for (const x of [-0.35, 0.35]) b.put("toon", "sph", "#c8a878", x, 1.22, 1.25, 0.32, 0.26, 0.28); // sacks already aboard
  b.put("toon", "cyl6", "#3a2a2a", -0.98, 1.8, 1.6, 0.025, 1.1, 0.025); // the lantern
  b.put("glow", "sph", "#ffd88a", -0.98, 2.3, 1.75, 0.08, 0.11, 0.08);
}

/** A cellar hand (kit.js's figure, at the batch's spot). */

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
