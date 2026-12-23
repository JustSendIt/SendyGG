// A Sendlands room's shell and its furniture (rooms-3d.js), in the house style (house-shell.js) and built as a real room
// is: its walls stone, brick or plaster between columns or oak posts, high windows down both sides with the sun through
// one of them, a beamed or coffered ceiling, chandeliers on chains; and round the walls, wherever the room's own art and
// the ways to its stations leave a bay free, the things such a place is full of.
//
//   roomShell(k, look)                 the shell, its solids, its lamps → { win }   (the high windows, for roomLight)
//   furnish(k, { stations, objects })  the furniture (after the room's art: it goes round it)
//   shafts(k, win, dir)                the sunlight's shafts, one mesh's geometry
import * as THREE from "three";
import { mesher, column } from "../colosseum/mason.js";
import { toWorld } from "/realm/citadel/rooms.js";
import { CRYSTAL, GILT, LIME, dressWall, finishOf, houseFloor, shade } from "./house-shell.js";

const OAK = "#6f4a2c", OAK_D = "#4a2f1b", OAK_L = "#8d6239", IRON = "#38383b", STEEL = "#8b97a8", CREAM = "=#efe3c6", FLAME = "=#ffb54a";
const STYLE = {
  forge: { wall: "stone", color: "#a99a84", pil: "stone", ceil: "beams", light: "iron", floor: "stone", wains: null, props: ["crates", "rack", "bench2", "barrels", "coal", "workbench", "sacks", "armor", "chest"], hang: ["shield", "tools"] },
  tavern: { wall: "plaster", color: "#efe0c2", pil: "oak", ceil: "beams", light: "wheel", floor: "wood", wains: "wood", props: ["barrels", "dresser", "settle", "plant", "crates", "books", "sacks", "console"], hang: ["tapestry", "painting", "shield"] },
  vault: { wall: "plaster", color: "#e3dccb", pil: "marble", ceil: "coffers", light: "crystal", floor: "marble", wains: "marble", props: ["chest", "cabinet", "candles", "console", "plant", "urn"], hang: ["painting", "tapestry"] },
  exchange: { wall: "plaster", color: "#eee2cb", pil: "marble", ceil: "coffers", light: "crystal", floor: "marble", wains: "wood", props: ["books", "console", "crates", "plant", "chest", "settle", "candles"], hang: ["map", "painting"] },
  council: { wall: "plaster", color: "#ebdfc8", pil: "marble", ceil: "coffers", light: "crystal", floor: "wood", wains: "wood", props: ["books", "candles", "console", "plant", "cabinet", "urn", "settle"], hang: ["painting", "map", "tapestry"] },
  legends: { wall: "stone", color: "#b8a98e", pil: "stone", ceil: "beams", light: "wheel", floor: "wood", wains: null, props: ["armor", "candles", "cabinet", "urn", "rack", "settle"], hang: ["tapestry", "shield"] },
  workshop: { wall: "plaster", color: "#e8d9ba", pil: "oak", ceil: "beams", light: "iron", floor: "stone", wains: "wood", props: ["books", "workbench", "plant", "crates", "console", "chest", "barrels"], hang: ["map", "tapestry"] },
  post: { wall: "brick", color: "#a4694a", pil: "stone", ceil: "beams", light: "iron", floor: "stone", wains: null, props: ["crates", "barrels", "sacks", "rolls", "chest", "crates", "console", "dresser"], hang: ["map", "tools"] },
};
const styleOf = (kind) => STYLE[kind] ?? STYLE.workshop;
const M4 = new THREE.Matrix4(), columns = new Map();
/** A half column of the Colosseum's masons, kept by its size. */
function columnGeo(h, r, color) {
  const key = `${h.toFixed(2)}|${r}|${color}`;
  if (!columns.has(key)) { const M = mesher(); column(M, "corinthian", h, r, { color, half: true, low: true }); columns.set(key, M.geo()); }
  return columns.get(key);
}

export function roomShell(k, look = {}) {
  const { b, room, solid } = k, { w, d, h } = room, Y = styleOf(room.kind), F = finishOf(look.finish), high = 1.5, tall = 0.6, band = Math.min(h - 1.2, h * 0.66);
  const as = (what, fn) => { const was = b.as; b.as = what; fn(); b.as = was; }, put = (...a) => b.put(...a), wall = shade(Y.color, 1), X = w / 2;
  k.at(0, 0);
  // the floor
  as("stone", () => put("toon", "box", "=#3c332a", 0, -0.25, d / 2, w + 1, 0.5, d + 1));
  const worn = (c) => (Y.floor === "stone" && c !== GILT ? shade(c.replace("=", ""), 0.8) : c); // (flags walked on for an age)
  as(Y.floor, () => houseFloor((kind, prim, c, ...r) => { const was = b.as; if (c === GILT) b.as = "metal"; b.put(kind, prim, kind === "toon" ? worn(c) : c, ...r); b.as = was; }, { x0: -X, x1: X, z0: 0, z1: d, finish: look.finish }));
  // the walls, their wainscot and frieze
  as(Y.wall, () => {
    for (const s of [-1, 1]) put("toon", "box", wall, s * (X + 0.25), h / 2, d / 2, 0.5, h, d + 0.5);
    put("toon", "box", wall, 0, h / 2, d + 0.25, w + 1, h, 0.5), put("toon", "box", wall, 0, h / 2, -0.25, w + 1, h, 0.5);
  });
  const trim = shade(F.trim, 1), rich = (c) => (Y.wains === "wood" && c[0] === "=" ? shade(c.slice(1), 0.56) : c);
  const dress = (kind, prim, c, ...r) => { const was = b.as; b.as = kind !== "toon" || c === GILT ? null : c === trim ? (Y.wall === "stone" || Y.wall === "brick" ? "stone" : "plaster") : (Y.wains ?? "stone"); b.put(kind, prim, b.as === "wood" ? rich(c) : c, ...r); b.as = was; };
  for (const s of [-1, 1]) dressWall(dress, { x: s * X, z: d / 2, ry: (-s * Math.PI) / 2, len: d, H: h, finish: look.finish, high, band, every: 4, tall });
  dressWall(dress, { x: 0, z: d, ry: Math.PI, len: w, H: h, finish: look.finish, high, band, tall });
  dressWall(dress, { x: 0, z: 0, ry: 0, len: w, H: h, finish: look.finish, high, band, tall, gaps: [[-1.6, 1.6]] });
  // the high windows, a bay apart, between the frieze and the ceiling
  const y0 = band + tall / 2 + 0.34, y1 = Math.min(h - 0.62, y0 + 2.5), r = Math.min(0.72, (y1 - y0) * 0.42), bays = [];
  for (let z = 5; z < d - 1.6; z += 4) bays.push(z);
  for (const s of [-1, 1]) for (const z of bays) {
    const x = s * (X - 0.03), top = y1 - r;
    put("pane", "box", "=#ffffff", x, (y0 + top) / 2, z, 0.04, top - y0, r * 2), put("pane", "cyl", "=#ffffff", x, top, z, r, 0.04, r, 0, 0, Math.PI / 2);
    as("stone", () => {
      put("toon", "box", "=#d8ccb4", s * (X - 0.1), y0 - 0.08, z, 0.34, 0.14, r * 2 + 0.5), put("toon", "arch", "=#d8ccb4", s * (X - 0.06), top, z, r * 1.06, r * 1.06, r * 1.1, 0, Math.PI / 2);
      for (const q of [-1, 1]) put("toon", "box", "=#d8ccb4", s * (X - 0.08), (y0 + top) / 2, z + q * r * 1.1, 0.2, top - y0, 0.17);
      put("toon", "box", "=#e6dcc6", s * (X - 0.1), y1 + 0.06, z, 0.3, 0.3, 0.2);
    });
    put("toon", "box", IRON, s * (X - 0.07), (y0 + y1) / 2, z, 0.035, y1 - y0, 0.035);
    for (let y = y0 + 0.62; y < y1 - 0.12; y += 0.62) { const half = y > top ? Math.sqrt(Math.max(0, r * r - (y - top) ** 2)) : r; put("toon", "box", IRON, s * (X - 0.07), y, z, 0.03, 0.03, half * 2); }
  }
  // what stands between the bays, and the ceiling it carries
  for (let z = 3; z < d - 1; z += 4) for (const s of [-1, 1]) {
    if (Y.pil === "oak") {
      put("toon", "box", OAK, s * (X - 0.17), h / 2, z, 0.34, h, 0.36), as("stone", () => put("toon", "box", "=#b7ab95", s * (X - 0.2), 0.2, z, 0.5, 0.4, 0.54));
      put("toon", "box", OAK, s * (X - 0.72), h - 0.94, z, 0.2, 1.62, 0.24, 0, 0, -s * 0.785), put("toon", "box", OAK_L, s * (X - 0.24), h - 1.6, z, 0.46, 0.16, 0.44);
    } else {
      M4.makeRotationY((-s * Math.PI) / 2).setPosition(s * (X - 0.02), 0, z);
      b.take(columnGeo(h - 0.42, 0.3, Y.pil === "marble" ? "#f2ece0" : "#c4b69c"), Y.pil, M4);
      as(Y.pil, () => put("toon", "box", Y.pil === "marble" ? "=#efe8da" : "=#bfb196", s * (X - 0.22), h - 0.3, z, 0.62, 0.24, 0.84));
    }
    // its lamp: a gilt arm, a glass
    put("toon", "box", GILT, s * (X - 0.5), h * 0.45, z, 0.32, 0.05, 0.05), put("toon", "cyl", GILT, s * (X - 0.36), h * 0.45, z, 0.1, 0.04, 0.1, 0, 0, Math.PI / 2), put("toon", "cone", GILT, s * (X - 0.66), h * 0.45 + 0.05, z, 0.1, 0.12, 0.1, Math.PI);
    put("glow", "sph", CRYSTAL, s * (X - 0.66), h * 0.45 + 0.24, z, 0.1, 0.14, 0.1), put("toon", "sph", GILT, s * (X - 0.66), h * 0.45 + 0.4, z, 0.03);
  }
  as(Y.ceil === "beams" ? "wood" : "plaster", () => put("toon", "box", Y.ceil === "beams" ? "#5b3c24" : "=#efe7d6", 0, h + 0.3, d / 2, w + 1, 0.6, d + 1));
  if (Y.ceil === "beams") {
    for (let z = 3; z < d - 1; z += 4) put("toon", "box", OAK, 0, h - 0.22, z, w, 0.44, 0.36), put("toon", "box", OAK_L, 0, h - 0.46, z, w, 0.05, 0.24);
    for (let i = -2; i <= 2; i++) put("toon", "box", OAK_D, (i * w) / 5.4, h - 0.1, d / 2, 0.22, 0.24, d);
  } else as("plaster", () => {
    const xs = [-0.5, -0.25, 0, 0.25, 0.5].map((q) => q * w), c = "=#f4eddf";
    for (let z = 3; z < d - 1; z += 4) put("toon", "box", c, 0, h - 0.19, z, w, 0.38, 0.42), put("toon", "box", c, 0, h - 0.4, z, w, 0.06, 0.26);
    for (const x of xs) put("toon", "box", c, x, h - 0.17, d / 2, 0.36, 0.34, d);
    b.as = null;
    for (let z = 5; z < d - 1; z += 4) for (let i = 0; i < 4; i++) { const x = (xs[i] + xs[i + 1]) / 2; put("toon", "ring", GILT, x, h - 0.04, z, 0.62, 0.62, 0.5, Math.PI / 2), put("toon", "half", GILT, x, h - 0.02, z, 0.17, 0.14, 0.17, Math.PI); for (let j = 0; j < 8; j++) { const a = (j * Math.PI) / 4; put("toon", "sph", GILT, x + Math.sin(a) * 0.36, h - 0.04, z + Math.cos(a) * 0.36, 0.13, 0.035, 0.07, 0, a + Math.PI / 2); } }
  });
  // the lights
  const mid = 5 + 4 * Math.max(0, Math.round((d / 2 - 5) / 4)), hung = LIGHTS[Y.light];
  hung(b, 0, mid, h, 1.25, Math.min(2.6, h * 0.24));
  for (const s of [-1, 1]) for (let z = 5; z < d - 2; z += 8) hung(b, s * w * 0.27, z, h, 0.74, Math.min(2.1, h * 0.2));
  // the door: two leaves of oak on iron straps, a stone arch round it, and its glow: the way out
  for (const s of [-1, 1]) {
    put("toon", "box", OAK, s * 0.62, 1.52, 0.08, 1.2, 3.04, 0.12);
    for (const y of [0.55, 1.5, 2.5]) put("toon", "box", IRON, s * 0.72, y, 0.155, 0.92, 0.1, 0.03), [0.35, 0.7, 1.05].forEach((x) => put("toon", "sph", IRON, s * x, y, 0.17, 0.028));
    put("toon", "tor", GILT, s * 0.2, 1.36, 0.2, 0.09, 0.09, 0.08);
    as("stone", () => { for (let j = 0; j < 7; j++) put("toon", "box", j % 2 ? "=#cfc2a8" : "=#dcd0b8", s * 1.45, 0.23 + j * 0.46, 0.1, j % 2 ? 0.34 : 0.44, 0.45, 0.3); });
    put("glow", "box", LIME, s * 0.02, 1.4, 0.15, 0.02, 2.4, 0.02);
  }
  as("stone", () => put("toon", "box", "=#d8ccb4", 0, 3.32, 0.1, 3.4, 0.36, 0.34));
  put("glow", "arch", LIME, 0, 3.5, 0.16, 1.2, 1.2, 0.6);
  put("glow", "box", LIME, 0, 0.012, 0.9, 1.8, 0.02, 1.1);
  for (const s of [-1, 1]) put("glow", "box", LIME, s * (X - 0.12), 0.23, d / 2, 0.02, 0.025, d);
  // what holds you in: the floor, four walls (the ceiling is layout.ceiling's, and the camera's: a slab)
  solid(0, d / 2, w + 2, d + 3, 2, -2, true, false);
  solid(-X - 0.6, d / 2, 1.2, d + 3, h + 2), solid(X + 0.6, d / 2, 1.2, d + 3, h + 2), solid(0, d + 0.6, w + 3, 1.2, h + 2), solid(0, -0.6, w + 3, 1.2, h + 2);
  solid(0, d / 2, w + 3, d + 3, 1.5, h, false, true, false);
  b.shell = b.boxes.length; // (what's been put up to here is the shell's own)
  return { win: { y0, y1, r }, bays };
}

/* ---------- what hangs from the ceiling ---------- */
const chain = (b, x, y0, y1, z) => { b.put("toon", "cyl", IRON, x, (y0 + y1) / 2, z, 0.012, y1 - y0, 0.012); for (let y = y0 + 0.06; y < y1; y += 0.16) b.put("toon", "tor", IRON, x, y, z, 0.03, 0.05, 0.03, 0, y * 40); };
const candle = (b, x, y, z, s = 1) => { b.put("toon", "cyl", GILT, x, y, z, 0.07 * s, 0.03, 0.07 * s), b.put("toon", "cyl", CREAM, x, y + 0.1 * s, z, 0.032 * s, 0.18 * s, 0.032 * s), b.put("glow", "sph", FLAME, x, y + 0.235 * s, z, 0.02 * s, 0.05 * s, 0.02 * s); };
const LIGHTS = {
  wheel(b, x, z, H, r, drop) {
    const y = H - drop;
    b.as = "wood", b.put("toon", "ring", OAK, x, y, z, r, r, r * 0.9, Math.PI / 2), b.as = null;
    for (let i = 0; i < 3; i++) b.put("toon", "box", OAK, x, y, z, r * 2, 0.07, 0.09, 0, (i * Math.PI) / 3);
    b.put("toon", "cyl", IRON, x, y, z, 0.13, 0.2, 0.13), chain(b, x, y + 0.1, H - 0.1, z);
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; candle(b, x + Math.sin(a) * r, y + 0.1, z + Math.cos(a) * r), b.put("toon", "box", IRON, x + Math.sin(a) * r, y, z + Math.cos(a) * r, 0.07, 0.2, 0.2, 0, a); }
    b.lamp(x, y + 0.2, z, "#ffc980", 3.1 * r + 0.9);
  },
  crystal(b, x, z, H, r, drop) {
    const y = H - drop;
    chain(b, x, y + 0.5, H - 0.1, z), b.put("toon", "sph", GILT, x, y + 0.42, z, 0.1, 0.12, 0.1), b.put("toon", "cyl", GILT, x, y + 0.1, z, 0.035, 0.6, 0.035), b.put("toon", "sph", GILT, x, y - 0.12, z, 0.15, 0.11, 0.15);
    b.put("toon", "ring", GILT, x, y, z, r, r, r * 0.5, Math.PI / 2), b.put("toon", "ring", GILT, x, y + 0.34, z, r * 0.5, r * 0.5, r * 0.5, Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4, s = Math.sin(a), c = Math.cos(a);
      b.put("toon", "cyl", GILT, x + s * r * 0.5, y, z + c * r * 0.5, 0.018, r, 0.018, Math.PI / 2, 0, -a), candle(b, x + s * r, y + 0.06, z + c * r, 0.9);
      b.put("gem", "oct", CRYSTAL, x + s * r, y - 0.14, z + c * r, 0.035, 0.08, 0.035), b.put("gem", "oct", CRYSTAL, x + Math.sin(a + 0.39) * r * 0.5, y + 0.2, z + Math.cos(a + 0.39) * r * 0.5, 0.028, 0.07, 0.028);
    }
    b.put("glow", "oct", CRYSTAL, x, y - 0.38, z, 0.07, 0.15, 0.07), b.lamp(x, y + 0.1, z, "#ffe3b6", 2.7 * r + 0.8);
  },
  iron(b, x, z, H, r, drop) {
    const y = H - drop, s = 0.16 + r * 0.14;
    chain(b, x, y + s * 1.6, H - 0.1, z), b.put("toon", "pyr", IRON, x, y + s * 1.35, z, s * 1.5, s * 0.8, s * 1.5, 0, Math.PI / 4), b.put("toon", "box", IRON, x, y - s, z, s * 2.1, 0.05, s * 2.1);
    for (const i of [-1, 1]) for (const j of [-1, 1]) b.put("toon", "box", IRON, x + i * s, y, z + j * s, 0.035, s * 2, 0.035);
    b.put("glow", "sph", FLAME, x, y - s * 0.2, z, s * 0.36, s * 0.62, s * 0.36), (b.lamps.at(-1).own && b.lamps.pop()), b.lamp(x, y, z, "#ffc27a", 3 * r + 0.9);
  },
};

/* ---------- the furniture: each its middle at the wall, its face to +z; w along the wall, d out from it ---------- */
const BOOKS = ["#7a2f2a", "#2f4f6a", "#3f6142", "#8a6a2c", "#5a3a5e", "#a4573a", "#2c5c5c", "#c9b083"];
const at = (i, n) => ((i * 0.61803 + n * 0.377) % 1);
const PROPS = {
  books: { w: 2.3, d: 0.44, h: 2.7, make(p, n) {
    p("toon", "box", OAK_D, 0, 1.35, 0.03, 2.3, 2.6, 0.05), p("toon", "box", OAK, 0, 2.66, 0.22, 2.44, 0.12, 0.5), p("toon", "box", OAK, 0, 0.09, 0.22, 2.36, 0.18, 0.46);
    for (const x of [-1.13, 0, 1.13]) p("toon", "box", OAK, x, 1.38, 0.22, 0.07, 2.5, 0.4);
    for (let r = 0; r < 5; r++) {
      const y = 0.2 + r * 0.49; p("toon", "box", OAK_L, 0, y, 0.22, 2.24, 0.035, 0.38);
      for (const s of [-1, 1]) for (let x = 0.06, i = 0; x < 1.0; i++) { const t = 0.032 + 0.045 * at(i, n + r + s), hh = 0.26 + 0.14 * at(i * 3, n + r), gap = at(i * 7, n + r * 3) > 0.9; if (gap) { x += 0.14; continue; } p("toon", "box", BOOKS[Math.floor(at(i, n * 3 + r * 5 + s) * 8)], s * (x + t / 2), y + 0.02 + hh / 2, 0.24, t, hh, 0.25, 0, 0, at(i, r) > 0.86 ? 0.12 : 0), at(i, r + 2) > 0.5 && p("toon", "box", GILT, s * (x + t / 2), y + 0.02 + hh * 0.8, 0.368, t * 1.02, 0.014, 0.004); x += t + 0.004; }
    }
  } },
  barrels: { w: 2.1, d: 0.95, h: 1.75, make(p) {
    const cask = (x, y, z, lay) => {
      p("toon", "cask", OAK_L, x, y, z, 0.42, 0.92, 0.42, lay ? Math.PI / 2 : 0);
      for (const [o, r] of [[0.09, 0.413], [0.3, 0.372], [0.41, 0.343]]) for (const s of [-1, 1]) lay ? p("toon", "ring", IRON, x, y, z + s * o, r, r, 0.45) : p("toon", "ring", IRON, x, y + s * o, z, r, r, 0.45, Math.PI / 2);
      lay && p("toon", "cyl", IRON, x, y - 0.18, z + 0.5, 0.03, 0.14, 0.03, Math.PI / 2);
    };
    cask(-0.58, 0.47, 0.46, false), cask(0.34, 0.47, 0.42, false), cask(-0.1, 1.31, 0.46, true), p("toon", "box", OAK_D, -0.1, 0.96, 0.46, 1.1, 0.07, 0.5);
  } },
  crates: { w: 2.0, d: 0.95, h: 1.6, make(p) {
    const crate = (x, y, z, s, ry) => { const c = Math.cos(ry), n = Math.sin(ry), q = (u, v, o, ...r) => p("toon", "box", OAK_L, x + u * c + o * n, y + v, z - u * n + o * c, ...r, 0, ry); q(0, s / 2, 0, s * 0.94, s * 0.94, s * 0.94); for (const e of [-1, 1]) { for (const f of [0.06, 0.94]) q(0, s * f, (e * s) / 2, s, s * 0.12, 0.035), q((e * s) / 2, s * f, 0, 0.035, s * 0.12, s); for (const f of [-1, 1]) q((f * s) / 2 - f * 0.05, s / 2, (e * s) / 2, s * 0.12, s, 0.04); } p("toon", "box", OAK, x + (s / 2) * n, y + s / 2, z + (s / 2) * c, s * 1.12, s * 0.1, 0.03, 0, ry, 0.785); };
    crate(-0.5, 0, 0.46, 0.84, 0.06), crate(0.44, 0, 0.44, 0.7, -0.14), crate(-0.4, 0.85, 0.42, 0.58, 0.3);
  } },
  sacks: { w: 1.8, d: 0.85, h: 1.1, make(p) { for (const [x, y, z, s, t] of [[-0.52, 0, 0.4, 1, 0.08], [0.1, 0, 0.44, 0.92, -0.1], [0.62, 0, 0.36, 0.8, 0.16], [-0.2, 0.52, 0.36, 0.78, -0.5]]) { const c = "#b79a6a"; p("toon", "sph", c, x, y + 0.29 * s, z, 0.3 * s, 0.32 * s, 0.26 * s, 0, 0, t), p("toon", "sph", c, x - t * 0.2, y + 0.16 * s, z, 0.32 * s, 0.17 * s, 0.28 * s), p("toon", "cone", c, x - t * 0.5, y + 0.66 * s, z, 0.13 * s, 0.2 * s, 0.13 * s, Math.PI, 0, t), p("toon", "tor", "#6b4a2a", x - t * 0.4, y + 0.585 * s, z, 0.075 * s, 0.075 * s, 0.07 * s, Math.PI / 2); } } },
  plant: { w: 0.9, d: 0.9, h: 1.9, make(p, n) {
    p("toon", "trunk", "#a85a38", 0, 0.26, 0.44, 0.31, 0.5, 0.31, Math.PI), p("toon", "tor", "#a85a38", 0, 0.5, 0.44, 0.3, 0.3, 0.16, Math.PI / 2), p("toon", "cyl", "#3a2a1c", 0, 0.5, 0.44, 0.27, 0.03, 0.27), p("toon", "cyl", OAK_D, 0, 0.78, 0.44, 0.035, 0.6, 0.035);
    for (const [x, y, z, s] of [[0, 1.4, 0.44, 0.42], [0.17, 1.16, 0.5, 0.27], [-0.18, 1.2, 0.4, 0.26], [0.02, 1.7, 0.42, 0.24]]) p("flat", "ico", n % 2 ? "#4f8a3a" : "#5d9a42", x, y, z, s, s * 0.9, s);
  } },
  chest: { w: 1.3, d: 0.8, h: 0.9, make(p) {
    p("toon", "box", OAK, 0, 0.32, 0.42, 1.16, 0.52, 0.64), p("toon", "cyl", OAK, 0, 0.58, 0.42, 0.32, 1.16, 0.32, 0, 0, Math.PI / 2);
    for (const x of [-0.46, 0, 0.46]) p("toon", "box", IRON, x, 0.32, 0.42, 0.09, 0.54, 0.67), p("toon", "cyl", IRON, x, 0.58, 0.42, 0.335, 0.09, 0.335, 0, 0, Math.PI / 2);
    p("toon", "box", GILT, 0, 0.52, 0.755, 0.18, 0.2, 0.04), p("toon", "sph", IRON, 0, 0.5, 0.78, 0.028); for (const s of [-1, 1]) p("toon", "tor", IRON, s * 0.6, 0.36, 0.42, 0.09, 0.09, 0.09, 0, Math.PI / 2);
  } },
  candles: { w: 0.7, d: 0.7, h: 1.9, make(p, n, b) {
    p("toon", "cyl", GILT, 0, 0.04, 0.36, 0.24, 0.07, 0.24), p("toon", "sph", GILT, 0, 0.12, 0.36, 0.1, 0.08, 0.1), p("toon", "cyl", GILT, 0, 0.72, 0.36, 0.028, 1.24, 0.028); for (const y of [0.5, 1.0]) p("toon", "sph", GILT, 0, y, 0.36, 0.055, 0.045, 0.055);
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.15, y = 1.42 + (2 - Math.abs(i - 2)) * 0.09; p("toon", "cyl", GILT, x, y - 0.06, 0.36, 0.045, 0.03, 0.045), p("toon", "cyl", CREAM, x, y + 0.05, 0.36, 0.026, 0.19, 0.026), p("glow", "sph", FLAME, x, y + 0.19, 0.36, 0.018, 0.045, 0.018), i < 4 && p("toon", "cyl", GILT, x + 0.075, 1.36, 0.36, 0.016, 0.2, 0.016, 0, 0, i < 2 ? -1.0 : 1.0); }
    b.lamp(0, 1.8, 0.45, "#ffc078", 1.5);
  } },
  console: { w: 1.7, d: 0.55, h: 1.25, make(p) {
    p("toon", "box", OAK_L, 0, 0.88, 0.27, 1.6, 0.06, 0.5), p("toon", "box", OAK, 0, 0.76, 0.27, 1.48, 0.18, 0.4); for (const x of [-0.68, 0.68]) for (const z of [0.1, 0.44]) p("toon", "trunk", OAK, x, 0.34, z, 0.045, 0.68, 0.045, Math.PI);
    for (const x of [-0.36, 0.36]) p("toon", "sph", GILT, x, 0.76, 0.48, 0.022);
    p("toon", "box", "#7a2f2a", -0.3, 0.935, 0.28, 0.44, 0.05, 0.32, 0, 0.12), p("toon", "box", "=#efe6cf", -0.3, 0.968, 0.28, 0.4, 0.016, 0.28, 0, 0.12), p("toon", "cyl", IRON, 0.1, 0.94, 0.2, 0.045, 0.06, 0.045), p("toon", "cone", "=#f3efe4", 0.12, 1.08, 0.2, 0.018, 0.26, 0.05, 0, 0, -0.25);
    p("toon", "sph", "#2f6a72", 0.55, 1.03, 0.26, 0.11, 0.13, 0.11), p("toon", "cyl", "#2f6a72", 0.55, 1.18, 0.26, 0.045, 0.09, 0.045); for (let i = 0; i < 5; i++) p("flat", "ico", i % 2 ? "#4f8a3a" : "#6aa34a", 0.55 + Math.sin(i * 1.26) * 0.09, 1.31 + (i % 2) * 0.05, 0.26 + Math.cos(i * 1.26) * 0.09, 0.075);
  } },
  settle: { w: 2.0, d: 0.6, h: 1.25, make(p) { p("toon", "box", OAK, 0, 0.46, 0.32, 1.96, 0.07, 0.5), p("toon", "box", OAK, 0, 0.86, 0.09, 1.96, 0.74, 0.06, -0.09), p("toon", "box", OAK_L, 0, 1.25, 0.05, 2.0, 0.08, 0.1); for (const s of [-1, 1]) p("toon", "box", OAK_D, s * 0.95, 0.34, 0.32, 0.07, 0.68, 0.5), p("toon", "box", OAK_L, s * 0.95, 0.7, 0.34, 0.11, 0.06, 0.54); for (const x of [-0.6, 0.02, 0.6]) p("toon", "sph", x ? "#7c3b34" : "#a88a4a", x, 0.56, 0.32, 0.29, 0.075, 0.22); } },
  cabinet: { w: 1.4, d: 0.6, h: 2.1, make(p, n) {
    p("toon", "box", OAK, 0, 0.36, 0.3, 1.3, 0.72, 0.5), p("toon", "box", OAK, 0, 2.06, 0.3, 1.38, 0.1, 0.56), p("toon", "box", OAK_D, 0, 1.38, 0.07, 1.26, 1.3, 0.04); for (const x of [-0.62, 0.62]) for (const z of [0.08, 0.52]) p("toon", "box", GILT, x, 1.38, z, 0.04, 1.3, 0.04);
    p("toon", "box", GILT, 0, 1.36, 0.3, 1.24, 0.02, 0.46); for (const s of [-1, 1]) p("toon", "sph", GILT, s * 0.08, 0.42, 0.56, 0.024), p("toon", "box", OAK_L, s * 0.32, 0.38, 0.555, 0.5, 0.5, 0.02);
    for (let i = 0; i < 6; i++) { const x = ((i % 3) - 1) * 0.38, y = i < 3 ? 0.74 : 1.38; p("toon", "box", "#5a2430", x, y + 0.03, 0.3, 0.22, 0.05, 0.2); i % 2 ? (p("toon", "cyl", GILT, x, y + 0.13, 0.3, 0.03, 0.14, 0.03), p("toon", "half", GILT, x, y + 0.3, 0.3, 0.09, 0.12, 0.09, Math.PI)) : p("gem", "oct", ["=#9fe8ff", "=#c9ffb0", "=#ffc4e6"][(i + n) % 3], x, y + 0.2, 0.3, 0.07, 0.13, 0.07); }
  } },
  urn: { w: 0.9, d: 0.8, h: 1.75, make(p) { p("toon", "box", "=#d8ccb4", 0, 0.42, 0.4, 0.52, 0.84, 0.52), p("toon", "box", "=#e4dac4", 0, 0.88, 0.4, 0.62, 0.08, 0.62), p("toon", "box", "=#e4dac4", 0, 0.05, 0.4, 0.62, 0.1, 0.62); p("toon", "cyl", GILT, 0, 0.96, 0.4, 0.12, 0.07, 0.12), p("toon", "sph", "#33566e", 0, 1.23, 0.4, 0.21, 0.26, 0.21), p("toon", "trunk", "#33566e", 0, 1.5, 0.4, 0.12, 0.12, 0.12, Math.PI), p("toon", "tor", GILT, 0, 1.56, 0.4, 0.115, 0.115, 0.1, Math.PI / 2), p("toon", "ring", GILT, 0, 1.26, 0.4, 0.212, 0.212, 0.4, Math.PI / 2); for (const s of [-1, 1]) p("toon", "ring", GILT, s * 0.2, 1.38, 0.4, 0.09, 0.11, 0.25); } },
  armor: { w: 1.0, d: 0.8, h: 2.0, make(p) {
    p("toon", "cyl", OAK, 0, 0.05, 0.4, 0.36, 0.1, 0.36), p("toon", "cyl", OAK_D, 0, 0.75, 0.4, 0.045, 1.4, 0.045), p("toon", "sph", STEEL, 0, 1.12, 0.4, 0.32, 0.36, 0.23), p("toon", "trunk", STEEL, 0, 0.78, 0.4, 0.33, 0.28, 0.24), p("toon", "ring", GILT, 0, 0.92, 0.4, 0.29, 0.21, 0.5, Math.PI / 2);
    for (const s of [-1, 1]) p("toon", "half", STEEL, s * 0.36, 1.27, 0.4, 0.16, 0.15, 0.18, 0, 0, -s * 0.4), p("toon", "ring", GILT, s * 0.37, 1.27, 0.4, 0.15, 0.15, 0.3, Math.PI / 2, s * 0.4), p("toon", "cyl", STEEL, s * 0.43, 1.0, 0.42, 0.075, 0.4, 0.075, 0, 0, s * 0.1);
    p("toon", "sph", STEEL, 0, 1.66, 0.4, 0.19, 0.22, 0.2), p("toon", "box", IRON, 0, 1.64, 0.59, 0.25, 0.035, 0.03), p("toon", "box", GILT, 0, 1.62, 0.6, 0.03, 0.26, 0.03); for (let i = 0; i < 5; i++) p("toon", "sph", "#8a2f36", 0, 1.9 - Math.abs(i - 1.5) * 0.035, 0.44 - i * 0.09, 0.035, 0.085, 0.07);
  } },
  rack: { w: 2.1, d: 0.42, h: 2.1, make(p) {
    for (const y of [0.55, 1.5]) p("toon", "box", OAK, 0, y, 0.09, 2.1, 0.13, 0.08); for (const x of [-0.98, 0.98]) p("toon", "box", OAK_D, x, 1.0, 0.09, 0.1, 2.0, 0.12);
    [-0.72, -0.36, 0, 0.36, 0.72].forEach((x, i) => { if (i % 2) { p("toon", "cyl", OAK_L, x, 1.0, 0.19, 0.022, 1.9, 0.022), p("toon", "cone", STEEL, x, 2.05, 0.19, 0.055, 0.26, 0.02); } else { p("toon", "box", STEEL, x, 1.0, 0.19, 0.075, 1.05, 0.016), p("toon", "cone", STEEL, x, 0.42, 0.19, 0.038, 0.12, 0.01, Math.PI), p("toon", "box", GILT, x, 1.55, 0.19, 0.3, 0.05, 0.05), p("toon", "cyl", "#5a3420", x, 1.68, 0.19, 0.022, 0.2, 0.022), p("toon", "sph", GILT, x, 1.81, 0.19, 0.04); } });
  } },
  workbench: { w: 2.3, d: 0.8, h: 1.2, make(p) {
    p("toon", "box", OAK_L, 0, 0.9, 0.4, 2.3, 0.11, 0.76), p("toon", "box", OAK, 0, 0.3, 0.4, 2.1, 0.05, 0.6); for (const x of [-1, 1]) for (const z of [0.1, 0.7]) p("toon", "box", OAK, x, 0.43, z, 0.12, 0.86, 0.12);
    p("toon", "box", IRON, 0.85, 1.03, 0.62, 0.2, 0.15, 0.14), p("toon", "cyl", IRON, 0.85, 1.03, 0.78, 0.02, 0.24, 0.02, Math.PI / 2), p("toon", "cyl", OAK, -0.7, 0.985, 0.36, 0.022, 0.36, 0.022, Math.PI / 2, 0, 0.7), p("toon", "box", STEEL, -0.6, 1.0, 0.25, 0.2, 0.07, 0.08, 0, 0.8);
    for (let i = 0; i < 6; i++) p("toon", i % 2 ? "cyl" : "box", ["#7a5030", STEEL, "#8d6239"][i % 3], -0.1 + i * 0.13, 1.0, 0.24 + (i % 2) * 0.1, 0.03, 0.09 + (i % 3) * 0.04, 0.03); p("toon", "box", "=#e9dcbb", 0.12, 0.965, 0.5, 0.5, 0.012, 0.32, 0, -0.2); for (let i = 0; i < 3; i++) p("toon", "cyl", OAK_L, -0.5 + i * 0.36, 0.43, 0.4, 0.09, 0.2 + i * 0.03, 0.09);
  } },
  coal: { w: 1.7, d: 0.9, h: 0.9, make(p) { p("toon", "box", OAK, 0, 0.3, 0.86, 1.6, 0.6, 0.07); for (const s of [-1, 1]) p("toon", "box", OAK, s * 0.78, 0.36, 0.45, 0.07, 0.72, 0.84), p("toon", "box", IRON, s * 0.78, 0.36, 0.9, 0.12, 0.72, 0.05); for (let i = 0; i < 26; i++) p("flat", "dod", "=#1c1b1d", (at(i, 1) - 0.5) * 1.35, 0.42 + at(i, 2) * 0.22 - Math.abs(at(i, 1) - 0.5) * 0.3, 0.14 + at(i, 3) * 0.6, 0.1 + at(i, 4) * 0.07); p("toon", "cyl", OAK_L, 0.42, 0.85, 0.5, 0.022, 0.95, 0.022, 0.5, 0, 0.3); } },
  bench2: { w: 2.1, d: 0.6, h: 0.75, make(p) { p("toon", "box", OAK_L, 0, 0.46, 0.32, 2.0, 0.08, 0.42); for (const s of [-1, 1]) p("toon", "box", OAK, s * 0.78, 0.22, 0.32, 0.09, 0.44, 0.38), p("toon", "cyl", IRON, s * 0.4, 0.56, 0.3, 0.13, 0.11, 0.13); p("toon", "tor", IRON, 0.4, 0.64, 0.3, 0.1, 0.1, 0.06, 0, 0.4); } },
  dresser: { w: 1.9, d: 0.55, h: 2.2, make(p) {
    p("toon", "box", OAK, 0, 0.44, 0.27, 1.84, 0.88, 0.48), p("toon", "box", OAK_L, 0, 0.91, 0.28, 1.92, 0.06, 0.54), p("toon", "box", OAK_D, 0, 1.55, 0.03, 1.8, 1.26, 0.05), p("toon", "box", OAK, 0, 2.2, 0.15, 1.9, 0.09, 0.34); for (const x of [-0.6, 0, 0.6]) p("toon", "box", OAK_L, x, 0.44, 0.52, 0.52, 0.7, 0.025), p("toon", "sph", GILT, x, 0.5, 0.55, 0.024);
    for (const s of [-1, 1]) p("toon", "box", OAK, s * 0.89, 1.55, 0.15, 0.06, 1.26, 0.28); for (const y of [1.3, 1.74]) { p("toon", "box", OAK_L, 0, y, 0.15, 1.76, 0.035, 0.26); for (let i = 0; i < 5; i++) y < 1.5 ? p("toon", "cyl", ["#c9b083", "#4f7f86", "#a85a38"][i % 3], -0.66 + i * 0.33, y + 0.17, 0.08, 0.13, 0.02, 0.13, 1.42) : (p("toon", "cyl", ["#a85a38", "#c9b083"][i % 2], -0.66 + i * 0.33, y + 0.1, 0.16, 0.055, 0.15, 0.055), p("toon", "ring", "#a85a38", -0.59 + i * 0.33, y + 0.1, 0.16, 0.04, 0.05, 0.12)); } p("toon", "sph", "#c9b083", 0.5, 1.0, 0.28, 0.15, 0.08, 0.15), p("toon", "sph", "#a85a38", -0.45, 1.08, 0.28, 0.12, 0.15, 0.12);
  } },
  rolls: { w: 1.9, d: 0.7, h: 1.5, make(p) { for (const s of [-1, 1]) p("toon", "box", OAK, s * 0.9, 0.7, 0.34, 0.08, 1.4, 0.56); for (const y of [0.12, 0.62, 1.12]) { p("toon", "box", OAK_L, 0, y, 0.34, 1.76, 0.05, 0.54); for (let i = 0; i < 6; i++) p("toon", "cyl", ["#7c3b34", "#3f6142", "#a88a4a", "#33566e", "#8a5a2c"][Math.floor(at(i, y * 9) * 5)], -0.7 + i * 0.28, y + 0.16, 0.36, 0.12, 0.6, 0.12, Math.PI / 2), p("toon", "cyl", OAK_D, -0.7 + i * 0.28, y + 0.16, 0.36, 0.035, 0.64, 0.035, Math.PI / 2); } } },
};
// what hangs on the wall, its middle at eye height and over
const HANGS = {
  tapestry: { w: 1.5, h: 2.5, make(p, n) { const c = ["#7a2f36", "#2f5a41", "#2c4a68", "#7a5a24"][n % 4]; p("toon", "cyl", GILT, 0, 1.22, 0.08, 0.03, 1.6, 0.03, 0, 0, Math.PI / 2); for (const s of [-1, 1]) p("toon", "sph", GILT, s * 0.82, 1.22, 0.08, 0.055), p("toon", "box", GILT, s * 0.56, 0.02, 0.085, 0.03, 2.2, 0.01); p("toon", "box", c, 0, 0.06, 0.06, 1.34, 2.3, 0.03), p("toon", "ring", GILT, 0, 0.2, 0.08, 0.36, 0.36, 0.2), p("toon", "star", GILT, 0, 0.2, 0.085, 0.3, 0.3, 1); for (let i = 0; i < 12; i++) p("toon", "cone", GILT, -0.6 + i * 0.109, -1.15, 0.06, 0.03, 0.13, 0.02, Math.PI); } },
  painting: { w: 1.7, h: 1.4, make(p, n) { for (const s of [-1, 1]) p("toon", "box", GILT, 0, s * 0.56, 0.06, 1.66, 0.12, 0.09), p("toon", "box", GILT, s * 0.77, 0, 0.06, 0.12, 1.0, 0.09); const sky = ["#9fc0cf", "#e2b27a", "#7fa6b8"][n % 3]; p("toon", "box", sky, 0, 0.12, 0.03, 1.44, 0.8, 0.02); for (let i = 0; i < 4; i++) p("toon", "sph", ["#5f7f74", "#6f8f5a", "#4a6a46", "#8aa35a"][i], -0.4 + i * 0.26, -0.27, 0.035 + i * 0.003, 0.3, 0.13 + (i % 2) * 0.09, 0.012); p("toon", "sph", "=#fff0c0", 0.32, 0.3, 0.04, 0.08, 0.08, 0.008); } },
  map: { w: 1.9, h: 1.4, make(p) { p("toon", "box", "=#dcc69a", 0, 0, 0.04, 1.7, 1.15, 0.02); for (const s of [-1, 1]) p("toon", "cyl", OAK, 0, s * 0.6, 0.06, 0.04, 1.86, 0.04, 0, 0, Math.PI / 2); for (let i = 0; i < 9; i++) p("toon", "sph", ["#8fa36a", "#a88a5a", "#7f9aa8"][i % 3], (at(i, 1) - 0.5) * 1.2, (at(i, 2) - 0.5) * 0.75, 0.048, 0.1 + at(i, 3) * 0.14, 0.06 + at(i, 4) * 0.1, 0.005); for (let i = 0; i < 9; i++) p("toon", "box", "#7a2f2a", -0.55 + i * 0.13, Math.sin(i * 0.9) * 0.16, 0.055, 0.07, 0.014, 0.004, 0, 0, Math.cos(i * 0.9) * 0.7); } },
  shield: { w: 1.4, h: 1.5, make(p, n) { for (const s of [-1, 1]) p("toon", "box", STEEL, 0, 0, 0.05, 0.075, 1.5, 0.016, 0, 0, s * 0.75), p("toon", "box", GILT, s * 0.42, -0.4, 0.06, 0.24, 0.05, 0.04, 0, 0, -s * 0.8); const c = ["#2f5a41", "#7a2f36", "#2c4a68"][n % 3]; p("toon", "cyl", c, 0, 0, 0.11, 0.4, 0.06, 0.4, Math.PI / 2), p("toon", "ring", GILT, 0, 0, 0.14, 0.4, 0.4, 0.5), p("toon", "half", GILT, 0, 0, 0.13, 0.13, 0.09, 0.13, Math.PI / 2); for (let i = 0; i < 8; i++) p("toon", "sph", GILT, Math.sin(i * 0.785) * 0.33, Math.cos(i * 0.785) * 0.33, 0.145, 0.022); } },
  tools: { w: 1.7, h: 1.0, make(p) { p("toon", "box", OAK, 0, 0.4, 0.05, 1.7, 0.14, 0.05); for (let i = 0; i < 6; i++) { const x = -0.7 + i * 0.28; p("toon", "cyl", IRON, x, 0.4, 0.1, 0.014, 0.1, 0.014, Math.PI / 2), p("toon", "cyl", OAK_L, x, 0.08, 0.1, 0.02, 0.56, 0.02); i % 3 === 0 ? p("toon", "box", IRON, x, -0.2, 0.1, 0.2, 0.09, 0.08) : i % 3 === 1 ? p("toon", "tor", IRON, x, -0.26, 0.1, 0.075, 0.09, 0.05) : p("toon", "box", STEEL, x, -0.26, 0.1, 0.09, 0.26, 0.015); } } },
};

/** The furniture, bay by bay round the walls: whatever fits there, clear of the room's art, its stations, its keeper and the way in. */
export function furnish(k, { stations = [], objects = [] } = {}) {
  const { b, room } = k, { w, d, h } = room, Y = styleOf(room.kind), X = w / 2, band = Math.min(h - 1.2, h * 0.66) - 0.4, c = Math.cos(room.ry), s = Math.sin(room.ry);
  const local = (B) => { const x = (B.x0 + B.x1) / 2 - room.door[0], z = (B.z0 + B.z1) / 2 - room.door[1], a = (B.x1 - B.x0) / 2, e = (B.z1 - B.z0) / 2, lx = x * c - z * s, lz = x * s + z * c, hx = Math.abs(c) * a + Math.abs(s) * e, hz = Math.abs(s) * a + Math.abs(c) * e; return { x0: lx - hx, x1: lx + hx, z0: lz - hz, z1: lz + hz, y0: B.y0 - k.y0, y1: B.y1 - k.y0 }; };
  const taken = b.boxes.slice(b.shell ?? 0).map(local).filter((B) => B.y1 > 0.06);
  for (const o of objects) { const B = new THREE.Box3().setFromObject(o); if (!B.isEmpty()) taken.push(local({ x0: B.min.x, x1: B.max.x, y0: B.min.y, y1: B.max.y, z0: B.min.z, z1: B.max.z })); }
  const keep = [...stations.map((t) => [t.lx, t.ld, (t.r ?? 2.2) * 0.8]), ...(room.keeper ? [[room.keeper.lx, room.keeper.ld, 1.5]] : []), [0, 1.5, 2.2]];
  const free = (B, floor) => !taken.some((t) => t.x0 < B.x1 && t.x1 > B.x0 && t.z0 < B.z1 && t.z1 > B.z0 && t.y0 < B.y1 && t.y1 > B.y0) && !(floor && keep.some(([x, z, r]) => Math.hypot(Math.max(B.x0 - x, 0, x - B.x1), Math.max(B.z0 - z, 0, z - B.z1)) < r));
  const slots = [];
  for (let z = 5; z < d - 1.4; z += 4) for (const q of [-1, 1]) slots.push([q * (X - 0.12), z, (-q * Math.PI) / 2]);
  for (let x = -X + 2.3; x <= X - 2.2; x += 3.1) slots.push([x, d - 0.12, Math.PI]);
  for (const x of [-X + 2.2, X - 2.2]) if (Math.abs(x) > 3.2) slots.push([x, 0.12, 0]);
  const p = (...a) => b.put(...a);
  let n = 0, m = Math.round(Math.abs(room.door[0] * 7 + room.door[1] * 3)) % 97;
  for (const [x, z, ry] of slots) {
    const cs = Math.cos(ry), sn = Math.sin(ry), box = (W, D, y0, y1) => { const mx = x + (sn * D) / 2, mz = z + (cs * D) / 2, hx = (Math.abs(cs) * W + Math.abs(sn) * D) / 2, hz = (Math.abs(sn) * W + Math.abs(cs) * D) / 2; return { x0: mx - hx, x1: mx + hx, z0: mz - hz, z1: mz + hz, y0, y1 }; };
    let top = 0;
    for (let i = 0; i < Y.props.length; i++) {
      const P = PROPS[Y.props[(n + i) % Y.props.length]], B = box(P.w, P.d, 0.02, P.h);
      if (!free(B, true)) continue;
      k.at(x, z, ry), P.make(p, m, b), taken.push(B), (top = P.h), (n += i + 1), m++;
      k.solid(x + (sn * P.d) / 2, z + (cs * P.d) / 2, P.w, P.d, P.h, 0, true, true, ry);
      break;
    }
    const y = Math.max(2.75, top + 0.95);
    for (let i = 0; i < Y.hang.length; i++) {
      const G = HANGS[Y.hang[(m + i) % Y.hang.length]], B = box(G.w, 0.2, y - G.h / 2, y + G.h / 2);
      if (B.y1 > band || B.y0 < Math.max(1.62, top + 0.05) || !free(B, false)) continue;
      k.at(x, z, ry, 1, y), G.make(p, m), taken.push(B), m++;
      break;
    }
  }
}

/** The sun's shafts from the high windows on its side, down to the floor: brightest at the glass. */
export function shafts(k, { win, bays }, dir) {
  const { room } = k, x0 = room.w / 2 - 0.1, P = [], C = [], I = [], put = (lx, y, lz, v) => { const [x, z] = toWorld(room, lx, lz); P.push(x, k.y0 + y, z), C.push(v, v, v); return P.length / 3 - 1; };
  const sheet = (a, b2, v) => { // two points on the glass → down along the light
    const o = [];
    for (const [y, z] of [a, b2]) { const t = y / dir.y; for (const f of [0, 0.35, 1]) o.push(put(x0 - dir.x * t * f, y - dir.y * t * f, z - dir.z * t * f, v * (1 - f) ** 0.8)); }
    for (const i of [0, 1]) I.push(o[i], o[i + 1], o[i + 4], o[i], o[i + 4], o[i + 3]);
  };
  for (const z of bays) { for (const q of [-0.8, -0.4, 0, 0.4, 0.8]) sheet([win.y0, z + q * win.r], [win.y1 - Math.abs(q) * win.r * 0.6, z + q * win.r], 0.5); for (const f of [0.15, 0.5, 0.85]) sheet([win.y0 + (win.y1 - win.y0) * f, z - win.r], [win.y0 + (win.y1 - win.y0) * f, z + win.r], 0.4); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)), g.setIndex(I), g.computeBoundingSphere();
  return g;
}
