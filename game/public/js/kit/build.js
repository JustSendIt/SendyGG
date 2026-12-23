// The kit's own buildings (catalogue.js KITS): a castle, towers, halls, pavilions, gateways and the rest, drawn from the
// Sendlands' primitives (realm/citadel/kit.js Batch) in a world's own colours and style, so the same pieces make a
// Robinhood-green castle or an Arbitrum-blue one. All original shapes.
//
//   style "rounded": pills, drums and domes;  style "ribbon": slabs, bands, chevrons and pyramids
//   const part = buildKit(ref, { style, wall, roof, trim, accent, ink })
//     → { group, solids: [{ t: "box"|"circle"|"disc", ... } in its own frame, front +z], door: [x, z], height }
import * as THREE from "three";
import { Batch } from "/realm/citadel/kit.js";
import { neon, toy } from "../meta/mats.js";

const COL = new Map();
const col = (hex) => {
  let c = COL.get(hex);
  if (!c) COL.set(hex, (c = new THREE.Color(hex)));
  return c;
};
let MATS = null;
const mats = () =>
  (MATS ??= {
    toon: toy(undefined, { vertexColors: true, rough: 0.62, rimStrength: 0.18, name: "kit" }),
    glow: neon("#ffffff", 2.2, { vertexColors: true, name: "Neon_kit" }),
  });
const shade = (hex, k) => {
  const c = col(hex).clone();
  return k < 0 ? c.lerp(col("#000000"), -k) : c.lerp(col("#ffffff"), k);
};

/** A builder's helpers over one batch: solids are boxes/discs in its own frame. */
function kitOf(P) {
  const b = new Batch();
  b.at(0, 0, 0, 1);
  const solids = [];
  const R = P.style !== "ribbon";
  const k = {
    b,
    R,
    solids,
    /** a box from y0 to y0 + h, centred (x, z), sizes w (x) and d (z), turned ry; solid unless walk-through */
    box(x, z, w, d, y0, h, c, { ry = 0, solid = true, walk = true, kind = "toon" } = {}) {
      b.put(kind, "box", c, x, y0 + h / 2, z, w, h, d, 0, ry, 0);
      if (solid) solids.push({ t: "box", x, z, ry, hw: w / 2, hd: d / 2, y0, y1: y0 + h, walk });
    },
    /** an upright drum (12 sides) of radius r */
    drum(x, z, r, y0, h, c, { solid = true, sides = "cyl", kind = "toon" } = {}) {
      b.put(kind, sides, c, x, y0 + h / 2, z, r, h, r);
      if (solid) solids.push({ t: "circle", x, z, r, y0, y1: y0 + h });
    },
    dome(x, z, r, y0, c, squash = 1) {
      b.put("toon", "half", c, x, y0, z, r, r * squash, r);
    },
    cone(x, z, r, y0, h, c, prim = "cone") {
      b.put("toon", prim, c, x, y0 + h / 2, z, r, h, r);
    },
    /** a neon band round a drum, or along a box's top */
    ring(x, z, r, y, c) {
      b.put("glow", "ring", c, x, y, z, r, r, r, Math.PI / 2, 0, 0);
    },
    band(x, z, w, d, y, c, ry = 0) {
      b.put("glow", "box", c, x, y, z, w, 0.18, d, 0, ry, 0);
    },
    /** a pill: a drum with half-domes on both ends, lying along x (len) */
    pill(x, y, z, len, r, c, ry = 0) {
      b.put("toon", "cyl", c, x, y, z, r, len, r, 0, ry, Math.PI / 2);
      for (const s of [-1, 1]) b.put("toon", "sph", c, x + Math.cos(ry) * s * len * 0.5, y, z - Math.sin(ry) * s * len * 0.5, r, r, r);
    },
    /** a door on the front face at z, its frame lit */
    door(x, z, w, h, P) {
      b.put("toon", "box", col(P.ink), x, h / 2, z + 0.06, w, h, 0.2);
      b.put("glow", "box", col(P.trim), x, h + 0.12, z + 0.12, w + 0.5, 0.16, 0.16);
      for (const s of [-1, 1]) b.put("glow", "box", col(P.trim), x + s * (w / 2 + 0.17), h / 2, z + 0.12, 0.16, h, 0.16);
    },
  };
  return k;
}

/** Wall with merlons along its top: from (ax, az) to (bx, bz), height h, thickness t. */
function curtain(k, P, ax, az, bx, bz, h, t, { gap = 0 } = {}) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ry = Math.atan2(-dz, dx);
  const ux = dx / len, uz = dz / len;
  const segs = gap ? [[0, (len - gap) / 2], [(len + gap) / 2, len]] : [[0, len]];
  for (const [s0, s1] of segs) {
    const m = (s0 + s1) / 2, L = s1 - s0;
    if (L < 0.3) continue;
    k.box(ax + ux * m, az + uz * m, L, t, 0, h, col(P.wall), { ry, walk: false });
    k.band(ax + ux * m, az + uz * m, L, t + 0.06, h - 0.6, col(P.trim), ry);
    // merlons (rounded: little domes; ribbon: blocks)
    for (let s = s0 + 0.9; s < s1 - 0.5; s += 1.8) {
      const x = ax + ux * s, z = az + uz * s;
      if (k.R) k.b.put("toon", "sph", col(P.wall), x, h + 0.25, z, 0.55, 0.55, 0.55);
      else k.b.put("toon", "box", col(P.wall), x, h + 0.45, z, 0.9, 0.9, t, 0, ry, 0);
    }
  }
  if (gap) {
    // the gate: a lintel over the gap, lit
    const m = len / 2;
    k.box(ax + ux * m, az + uz * m, gap + 0.4, t + 0.2, h * 0.72, h * 0.28, col(P.wall), { ry, solid: false });
    k.band(ax + ux * m, az + uz * m, gap, t + 0.3, h * 0.72, col(P.accent), ry);
  }
}
/** A tower: drum (rounded) or square (ribbon), a lit band near its top, a roof. */
function tower(k, P, x, z, r, h, { roof = true } = {}) {
  if (k.R) {
    k.drum(x, z, r, 0, h, col(P.wall));
    k.ring(x, z, r + 0.05, h - 1, col(P.trim));
    k.drum(x, z, r + 0.35, h, 0.6, col(P.wall), { solid: false });
    if (roof) k.dome(x, z, r + 0.2, h + 0.6, col(P.roof), 1.15);
  } else {
    k.box(x, z, r * 2, r * 2, 0, h, col(P.wall), { walk: false });
    k.band(x, z, r * 2 + 0.1, r * 2 + 0.1, h - 1, col(P.trim));
    k.box(x, z, r * 2 + 0.7, r * 2 + 0.7, h, 0.6, shade(P.wall, -0.15), { solid: false });
    if (roof) k.cone(x, z, r * 1.45, h + 0.6, r * 2.2, col(P.roof), "pyr");
  }
}

const BUILD = {
  castle(k, P) {
    const W = 13, D = 11, H = 7, T = 1.6;
    curtain(k, P, -W, -D, W, -D, H, T);
    curtain(k, P, -W, D, W, D, H, T, { gap: 6 });
    curtain(k, P, -W, -D, -W, D, H, T);
    curtain(k, P, W, -D, W, D, H, T);
    for (const [x, z] of [[-W, -D], [W, -D], [-W, D], [W, D]]) tower(k, P, x, z, 2.8, 11.5);
    // the keep, at the back of the courtyard
    if (k.R) {
      k.drum(0, -3, 5.2, 0, 15, col(P.wall));
      for (const y of [5, 10, 14.2]) k.ring(0, -3, 5.25, y, col(P.trim));
      k.drum(0, -3, 5.8, 15, 0.8, shade(P.wall, -0.1), { solid: false });
      k.dome(0, -3, 5.4, 15.8, col(P.roof), 1.05);
      k.drum(0, -3, 0.25, 21.4, 2.4, col(P.accent), { solid: false });
      k.b.put("glow", "sph", col(P.accent), 0, 24, -3, 0.6, 0.6, 0.6);
    } else {
      k.box(0, -3, 10, 9, 0, 14, col(P.wall), { walk: false });
      for (const y of [4.5, 9, 13.2]) k.band(0, -3, 10.1, 9.1, y, col(P.trim));
      k.box(0, -3, 11, 10, 14, 0.8, shade(P.wall, -0.15), { solid: false });
      k.cone(0, -3, 7.4, 14.8, 7.5, col(P.roof), "pyr");
      // a chevron banner on its face
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) k.b.put("glow", "box", col(P.accent), s * 1.1, 11 - i * 1.3, 1.55, 2.6, 0.32, 0.12, 0, 0, s * 0.55);
    }
    k.door(0, k.R ? 2.25 : 1.5, 3, 4.2, P);
    // banners on the gate towers
    for (const s of [-1, 1]) k.box(s * W, D + 3.05, 1.6, 0.12, 6.5, 3.2, col(P.accent), { solid: false });
    // a lit path from the gate to the keep
    for (let z = 3; z < D + 1; z += 1.6) k.b.put("glow", "box", col(P.trim), 0, 0.05, z + (k.R ? 0.5 : 0), 1.6, 0.06, 0.25);
    return { door: [0, k.R ? 3.4 : 2.6], height: 22 };
  },
  tower(k, P) {
    tower(k, P, 0, 0, 3.2, 13);
    if (k.R) k.drum(0, 0, 3.6, 0, 1.2, shade(P.wall, -0.12), { solid: false });
    else k.box(0, 0, 7.4, 7.4, 0, 1.2, shade(P.wall, -0.12), { solid: false });
    for (const y of [4.5, 8.5]) for (const s of [-1, 1]) k.b.put("glow", "box", col(P.accent), s * 1.1, y, 3.25, 0.7, 1.2, 0.1);
    k.door(0, 3.22, 1.8, 3, P);
    return { door: [0, 4.2], height: 16 };
  },
  hall(k, P) {
    const W = 15, D = 10, H = 6.5;
    k.box(0, -0.5, W, D, 0, H, col(P.wall), { walk: false });
    k.box(0, -0.5, W + 0.8, D + 0.8, 0, 0.6, shade(P.wall, -0.15), { solid: false });
    k.band(0, -0.5, W + 0.05, D + 0.05, H - 0.5, col(P.trim));
    if (k.R) {
      // a barrel roof along its length
      k.b.put("toon", "cyl", col(P.roof), 0, H, -0.5, (D / 2) * 0.62, W, D / 2 + 0.3, 0, 0, Math.PI / 2);
      k.pill(0, H + D * 0.32, -0.5, W - 2, 0.35, col(P.accent));
    } else {
      // a gable of two slabs, and a ridge band
      for (const s of [-1, 1]) k.b.put("toon", "box", col(P.roof), 0, H + 1.4, -0.5 + s * 2.6, W + 0.6, 0.35, 6, s * 0.5, 0, 0);
      k.band(0, -0.5, W + 0.6, 0.3, H + 2.85, col(P.accent));
    }
    // columns along the front, a sign band over the door
    for (const x of [-5.5, -2.5, 2.5, 5.5]) {
      if (k.R) k.drum(x, D / 2 + 0.9, 0.42, 0, H - 0.3, col(P.building ?? P.wall), { solid: true });
      else k.box(x, D / 2 + 0.9, 0.8, 0.8, 0, H - 0.3, col(P.building ?? P.wall));
    }
    k.box(0, D / 2 + 0.9, W - 1, 1.2, H - 0.3, 0.7, shade(P.wall, -0.1), { solid: false });
    k.band(0, D / 2 + 1.55, W - 2, 0.12, H, col(P.accent));
    k.door(0, D / 2 - 0.5, 2.6, 3.8, P);
    return { door: [0, D / 2 + 2.6], height: 9 };
  },
  pavilion(k, P) {
    const R6 = 5.2;
    if (k.R) k.drum(0, 0, 6, 0, 0.5, shade(P.wall, -0.1), { solid: false });
    else k.box(0, 0, 12, 12, 0, 0.5, shade(P.wall, -0.1), { solid: false });
    k.solids.push({ t: "disc", x: 0, z: 0, r: 5.9, y: 0.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = Math.sin(a) * R6, z = Math.cos(a) * R6;
      if (k.R) k.drum(x, z, 0.32, 0.5, 4.4, col(P.wall));
      else k.box(x, z, 0.6, 0.6, 0.5, 4.4, col(P.wall));
    }
    if (k.R) {
      k.drum(0, 0, 6.2, 4.9, 0.5, col(P.wall), { solid: false });
      k.ring(0, 0, 6.25, 5.15, col(P.trim));
      k.dome(0, 0, 6, 5.4, col(P.roof), 0.55);
    } else {
      k.box(0, 0, 12.2, 12.2, 4.9, 0.5, col(P.wall), { solid: false });
      k.band(0, 0, 12.3, 12.3, 5.15, col(P.trim));
      k.cone(0, 0, 8.6, 5.4, 2.6, col(P.roof), "pyr");
    }
    k.b.put("glow", "disc", col(P.accent), 0, 0.53, 0, 2.2, 1, 2.2);
    return { door: [0, 0], height: 7 };
  },
  arch(k, P) {
    for (const s of [-1, 1]) {
      if (k.R) k.drum(s * 4, 0, 0.9, 0, 6, col(P.wall));
      else k.box(s * 4, 0, 1.6, 1.6, 0, 6, col(P.wall), { walk: false });
      k.ring(s * 4, 0, k.R ? 0.95 : 1.15, 5.4, col(P.trim));
    }
    if (k.R) k.b.put("toon", "arch", col(P.roof), 0, 6, 0, 4, 4, 2.6);
    else {
      k.box(0, 0, 10, 1.6, 6, 1.1, col(P.roof), { solid: false });
      for (const s of [-1, 1]) k.b.put("toon", "box", col(P.roof), s * 2.2, 7.9, 0, 4.8, 0.8, 1.5, 0, 0, -s * 0.35);
    }
    k.band(0, 0.82, 7.4, 0.12, 6.05, col(P.accent));
    return { door: [0, 1.5], height: 8 };
  },
  kiosk(k, P) {
    if (k.R) k.drum(0, 0, 2.6, 0, 2.8, col(P.wall));
    else k.box(0, 0, 5, 5, 0, 2.8, col(P.wall), { walk: false });
    k.box(0, 2.6, 4.4, 0.8, 1, 0.12, col(P.accent), { solid: false });
    if (k.R) k.dome(0, 0, 3, 2.8, col(P.roof), 0.6);
    else k.cone(0, 0, 3.9, 2.8, 1.6, col(P.roof), "pyr");
    k.band(0, 2.65, 4.4, 0.12, 2.45, col(P.trim));
    return { door: [0, 3.9], height: 4.5 };
  },
  sign(k, P) {
    for (const s of [-1, 1]) k.box(s * 1.6, 0, 0.25, 0.25, 0, 2.4, col(P.ink), { solid: false });
    if (k.R) k.pill(0, 2.9, 0, 3, 0.9, col(P.paper ?? "#ffffff"));
    else k.box(0, 0, 3.8, 0.3, 2, 1.8, col(P.paper ?? "#ffffff"), { solid: false });
    k.band(0, 0.2, 3.4, 0.08, 2.15, col(P.accent));
    k.solids.push({ t: "box", x: 0, z: 0, ry: 0, hw: 1.9, hd: 0.3, y0: 0, y1: 3.8, walk: false });
    return { door: [0, 1.4], height: 4 };
  },
  stage(k, P) {
    k.box(0, 0, 14, 8, 0, 1.2, shade(P.wall, -0.1), { walk: true });
    k.box(0, -3.6, 14, 0.8, 1.2, 4, col(P.wall), { walk: false });
    k.band(0, 0.02, 14.05, 8.05, 1.15, col(P.trim));
    for (const s of [-1, 1]) {
      k.box(s * 6.6, 0, 0.5, 0.5, 1.2, 4, col(P.ink));
      k.b.put("glow", "sph", col(P.accent), s * 6.6, 5.5, 0.4, 0.45, 0.45, 0.45);
    }
    k.box(0, 0, 13.7, 0.5, 5.2, 0.4, col(P.ink), { solid: false });
    return { door: [0, 5], height: 5.5 };
  },
  dome(k, P) {
    if (k.R) {
      k.drum(0, 0, 6.5, 0, 4.5, col(P.wall));
      k.ring(0, 0, 6.55, 4.2, col(P.trim));
      k.dome(0, 0, 6.6, 4.5, col(P.roof), 0.85);
    } else {
      k.drum(0, 0, 6.8, 0, 4.5, col(P.wall), { sides: "cyl6" });
      k.band(0, 0, 0.2, 0.2, 4.2, col(P.trim));
      k.cone(0, 0, 7.4, 4.5, 5, col(P.roof), "cone6");
    }
    k.door(0, k.R ? 6.4 : 5.9, 2.4, 3.2, P);
    return { door: [0, 7.6], height: 10 };
  },
  column(k, P) {
    if (k.R) k.drum(0, 0, 0.6, 0, 6.2, col(P.wall));
    else k.box(0, 0, 1.1, 1.1, 0, 6.2, col(P.wall), { walk: false });
    k.b.put("glow", k.R ? "sph" : "oct", col(P.accent), 0, 6.8, 0, 0.7, 0.7, 0.7);
    return { door: [0, 1.4], height: 7.5 };
  },
  fountain(k, P) {
    k.drum(0, 0, 3.8, 0, 0.8, col(P.wall), { solid: false });
    k.solids.push({ t: "circle", x: 0, z: 0, r: 3.8, y0: 0, y1: 0.8 });
    k.b.put("glow", "disc", col(P.accent), 0, 0.72, 0, 3.4, 1, 3.4);
    k.drum(0, 0, 0.5, 0.8, 1.6, col(P.wall), { solid: false });
    k.b.put("glow", k.R ? "sph" : "oct", col(P.trim), 0, 2.7, 0, 0.6, 0.6, 0.6);
    return { door: [0, 4.6], height: 3 };
  },
  wall(k, P) {
    curtain(k, P, -5, 0, 5, 0, 3.4, 1.2);
    return { door: [0, 1.6], height: 4 };
  },
};

/** One kit building in its own group: { group, solids, door, height }. */
// --- a maker's pictures, and the board ------------------------------------------------------------------------------
// Each returns its `face`: where a picture (or the board's words) goes, a panel facing +z in its own frame, which
// install.js fills (an uploaded picture, letterboxed; the board's face drawn into a canvas: signs.js).

/** The board's ten looks: a name, and the frame, face and writing colours each starts with (all the maker's to change). */
export const BOARD_LOOKS = [
  { name: "Notice board", frame: "#6b4a2b", face: "#c9a36b", ink: "#2a1d10" },
  { name: "Neon sign", frame: "#ff4fd8", face: "#14161a", ink: "#ffffff" },
  { name: "Stone tablet", frame: "#8d877c", face: "#bdb6a9", ink: "#2b2925" },
  { name: "Hanging sign", frame: "#3a2c20", face: "#e9d9b5", ink: "#3a2c20" },
  { name: "Glass panel", frame: "#9aa3ad", face: "#cfe6f2", ink: "#0e1d2a" },
  { name: "Chalkboard", frame: "#7a5a3a", face: "#25402e", ink: "#f4f1e6" },
  { name: "Scroll", frame: "#5a3a1e", face: "#efe2c4", ink: "#4a2e14" },
  { name: "Arcade marquee", frame: "#2de1fc", face: "#101028", ink: "#ffe14d" },
  { name: "Herald board", frame: "#3b4048", face: "#f1e6c8", ink: "#3b1f1f" },
  { name: "Billboard", frame: "#2c2f36", face: "#ffffff", ink: "#111111" },
];

Object.assign(BUILD, {
  /** a framed picture on a stand */
  picture(k, P) {
    const fr = col(P.wall);
    for (const s of [-1, 1]) k.box(s * 0.9, -0.35, 0.14, 0.14, 0, 1.2, fr, { solid: false, ry: s * 0.2 });
    k.box(0, 0, 2.4, 0.16, 1, 1.9, fr, { solid: false });
    k.box(0, -0.2, 0.12, 0.6, 0, 1.3, fr, { solid: false });
    k.solids.push({ t: "box", x: 0, z: 0, ry: 0, hw: 1.2, hd: 0.4, y0: 0, y1: 2.9, walk: false });
    return { door: [0, 1.6], height: 3, face: { x: 0, y: 1.95, z: 0.09, w: 2.1, h: 1.6 } };
  },
  /** a picture flat on a wall: put it against one, as high as you like */
  poster(k, P) {
    k.box(0, 0, 3, 0.08, 0, 2.2, col(P.wall), { solid: false });
    k.band(0, 0.04, 3.04, 0.04, 2.2, col(P.trim));
    return { door: [0, 1.4], height: 2.2, face: { x: 0, y: 1.1, z: 0.05, w: 2.8, h: 2 } };
  },
  /** a banner hung from a bar on a pole */
  picbanner(k, P) {
    const fr = col(P.wall);
    k.drum(-1.55, 0, 0.1, 0, 5.2, fr);
    k.b.put("toon", "cyl", fr, 0, 5, 0, 0.06, 3.2, 0.06, 0, 0, Math.PI / 2);
    k.b.put("toon", "box", col(P.paper ?? "#ffffff"), 0, 3.6, 0, 2.7, 2.6, 0.04);
    k.b.put("glow", "sph", col(P.accent), -1.55, 5.3, 0, 0.16, 0.16, 0.16);
    return { door: [0, 1.4], height: 5.3, face: { x: 0, y: 3.6, z: 0.03, w: 2.6, h: 2.5 } };
  },
  /** the welcome board, in one of ten looks (P.look 1–10): frame P.wall, face P.paper */
  welcomeboard(k, P) {
    const look = Math.min(10, Math.max(1, P.look ?? 1));
    const fr = col(P.wall), face = col(P.paper), acc = col(P.accent);
    const W = 4.2, H = 2.6, Y = 2.6; // the face: its size and its middle's height
    const legs = (h = Y - H / 2 + 0.2, x = W / 2 - 0.15, r = 0.12) => {
      for (const s of [-1, 1]) k.box(s * x, 0, r * 2, r * 2, 0, h + 0.1, fr, { solid: false });
    };
    const frame = (t = 0.18, d = 0.22) => {
      k.box(0, 0, W + t * 2, d, Y + H / 2, t, fr, { solid: false });
      k.box(0, 0, W + t * 2, d, Y - H / 2 - t, t, fr, { solid: false });
      for (const s of [-1, 1]) k.box(s * (W / 2 + t / 2), 0, t, d, Y - H / 2, H, fr, { solid: false });
    };
    const back = (d = 0.12) => k.box(0, -0.08, W, d, Y - H / 2, H, face, { solid: false });
    let fz = 0.04;
    switch (look) {
      case 1: // notice board: a framed corkboard on two posts, a little roof over it
        legs(Y + H / 2 + 0.2);
        back();
        frame();
        k.b.put("toon", "pyr", fr, 0, Y + H / 2 + 0.55, 0, (W + 0.8) / 1.41, 0.7, 0.6 / 1.41, 0, Math.PI / 4, 0);
        for (const s of [-1, 1]) k.b.put("glow", "sph", acc, s * 1.4, Y + H / 2 - 0.25, 0.1, 0.07, 0.07, 0.07);
        break;
      case 2: // neon sign: a dark panel on one stand, a glowing rim
        k.box(0, 0, 0.3, 0.3, 0, Y - H / 2, fr, { solid: false });
        back(0.2);
        for (const y of [Y - H / 2 - 0.05, Y + H / 2 + 0.05]) k.b.put("glow", "box", fr, 0, y, 0.06, W + 0.2, 0.1, 0.1);
        for (const s of [-1, 1]) k.b.put("glow", "box", fr, s * (W / 2 + 0.05), Y, 0.06, 0.1, H + 0.2, 0.1);
        fz = 0.1;
        break;
      case 3: // stone tablet: a slab with a rounded top on a plinth
        k.box(0, 0, W + 0.8, 1.2, 0, 0.5, fr, { solid: false });
        k.box(0, -0.1, W + 0.3, 0.5, 0.5, Y + H / 2 - 0.5, fr, { solid: false });
        k.b.put("toon", "cyl", fr, 0, Y + H / 2, -0.1, (W + 0.3) / 2, 0.5, 0.7, Math.PI / 2, 0, 0);
        back(0.04);
        fz = 0.18;
        break;
      case 4: // hanging sign: a post and an arm, the board on two chains
        k.drum(-W / 2 - 0.4, 0, 0.13, 0, Y + H / 2 + 1.1, fr);
        k.b.put("toon", "box", fr, 0, Y + H / 2 + 1, 0, W + 1, 0.16, 0.16);
        for (const s of [-1, 1]) k.b.put("glow", "box", acc, s * (W / 2 - 0.3), Y + H / 2 + 0.5, 0, 0.04, 0.9, 0.04);
        back(0.16);
        frame(0.1, 0.2);
        break;
      case 5: // glass panel: a thin bright pane held by two steel posts
        for (const s of [-1, 1]) k.drum(s * (W / 2 + 0.12), 0, 0.07, 0, Y + H / 2 + 0.3, fr);
        k.b.put("glow", "box", acc, 0, Y - H / 2 - 0.08, 0, W, 0.05, 0.05);
        back(0.05);
        break;
      case 6: // chalkboard on an easel
        for (const s of [-1, 1]) k.b.put("toon", "box", fr, s * (W / 2 - 0.2), (Y + H / 2) / 2, 0.15, 0.14, Y + H / 2 + 0.4, 0.14, -0.08, 0, 0);
        k.b.put("toon", "box", fr, 0, (Y + H / 2) / 2, -0.5, 0.14, Y + H / 2 + 0.2, 0.14, 0.25, 0, 0);
        back();
        frame(0.14, 0.2);
        k.box(0, 0.2, W, 0.25, Y - H / 2 - 0.25, 0.08, fr, { solid: false });
        break;
      case 7: // scroll: cloth between two rods, on two tall poles
        for (const s of [-1, 1]) k.drum(s * (W / 2 + 0.3), 0, 0.09, 0, Y + H / 2 + 0.5, fr);
        for (const y of [Y - H / 2 - 0.08, Y + H / 2 + 0.08]) k.b.put("toon", "cyl", fr, 0, y, 0, 0.1, W + 0.8, 0.1, 0, 0, Math.PI / 2);
        for (const s of [-1, 1]) for (const y of [Y - H / 2 - 0.08, Y + H / 2 + 0.08]) k.b.put("glow", "sph", acc, s * (W / 2 + 0.42), y, 0, 0.12, 0.12, 0.12);
        back(0.03);
        break;
      case 8: // arcade marquee: a boxy cabinet top on a stand, a lit band round it
        k.box(0, -0.2, W + 0.5, 0.9, 0, 1.2, fr, { solid: false });
        k.box(0, -0.25, 0.8, 0.6, 1.2, Y - H / 2 - 1.2, fr, { solid: false });
        k.box(0, -0.25, W + 0.4, 0.6, Y - H / 2 - 0.2, H + 0.4, fr, { solid: false });
        for (const y of [Y - H / 2 - 0.1, Y + H / 2 + 0.1]) k.b.put("glow", "box", fr, 0, y, 0.08, W + 0.4, 0.12, 0.12);
        fz = 0.1;
        break;
      case 9: { // herald board: a pointed-arch frame with pennants
        legs(Y + H / 2, W / 2 + 0.1, 0.16);
        back();
        frame(0.2, 0.26);
        k.b.put("toon", "pyr", fr, 0, Y + H / 2 + 0.75, 0, (W + 0.6) / 1.41, 1.1, 0.3, 0, Math.PI / 4, 0);
        for (const s of [-1, 1]) {
          k.b.put("toon", "cone", fr, s * (W / 2 + 0.1), Y + H / 2 + 0.6, 0, 0.22, 0.7, 0.22);
          k.b.put("toon", "box", acc, s * (W / 2 + 0.35), Y + H / 2 + 0.45, 0, 0.5, 0.3, 0.02);
        }
        break;
      }
      default: // 10, billboard: a big face high on two tall legs, lamps along its top
        legs(Y - H / 2 + 0.6, W / 2 - 0.5, 0.15);
        back(0.2);
        frame(0.12, 0.3);
        for (const x of [-1.4, 0, 1.4]) {
          k.b.put("toon", "box", fr, x, Y + H / 2 + 0.2, 0.35, 0.06, 0.06, 0.6);
          k.b.put("glow", "sph", acc, x, Y + H / 2 + 0.15, 0.62, 0.12, 0.12, 0.12);
        }
    }
    k.solids.push({ t: "box", x: 0, z: 0, ry: 0, hw: W / 2 + 0.3, hd: 0.35, y0: 0, y1: Y + H / 2 + 0.4, walk: false });
    return { door: [0, 2], height: Y + H / 2 + 0.6, face: { x: 0, y: Y, z: fz, w: W, h: H } };
  },
});

export function buildKit(ref, palette) {
  const P = { style: "rounded", wall: "#f4f4f6", roof: "#c6f000", trim: "#ffffff", accent: "#c6f000", ink: "#0e1116", paper: "#ffffff", ...palette };
  const k = kitOf(P);
  const out = (BUILD[ref] ?? BUILD.kiosk)(k, P);
  const group = new THREE.Group();
  group.name = `kit-${ref}`;
  k.b.flush(group, mats());
  return { group, solids: k.solids, door: out.door, height: out.height, face: out.face ?? null };
}
