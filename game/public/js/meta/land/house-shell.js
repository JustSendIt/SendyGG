// The house style for the lands' own rooms (the Sendlands' pockets, rooms-3d.js; the Kingdom's Blacksmith and
// clubhouses, realm/areas/art.js), so they read as the Universe's buildings do inside (rooms-in.js, rooms-kit.js): pale
// plaster over a panelled timber wainscot, white trim and a dentilled cornice, a frieze of gilt rings and lime stars
// between gilt fillets, ribs across a pale ceiling, a crystal lantern and pendants for lights, an inlaid floor. The
// owner, 2026-12-11: "make sure all buildings have interiors that are similar in branding and style to the rest of the
// interiors". The finishes are the one table (rooms-finish.js); the pieces go in through the land's own batch:
//   put(kind, prim, colour, x, y, z, sx, sy, sz, rx, ry, rz)   (realm/citadel/kit.js; "=#hex": a colour as it is)
// Everything keeps within OUT of the wall, so whatever a room hangs on its walls or stands against them stays clear.
import { FINISH } from "../rooms-finish.js";

export const GILT = "=#d9b65a", LIME = "#c6f000", CRYSTAL = "=#eafff2", RUG = "=#2a5c34";
export const OUT = 0.1; // m: how far the wainscot stands out from the wall
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const shade = (hex, k) => `=#${rgb(hex).map((v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, "0")).join("")}`;
export const finishOf = (name) => FINISH[name] ?? FINISH.hall;

/**
 * One wall's dressing: its inner face `len` long round (x, z), facing ry (0: +z), H high; high: the wainscot's height;
 * band: the frieze's middle (0: none), tall its height; gaps: [[from, to], ...] along it (u, from its middle) with a
 * door or a window down to the floor, left clear. The wall itself is the room's own.
 */
export function dressWall(put, { x, z, ry = 0, len, H, finish, high = 1.15, band = 0, tall = 0.46, gaps = [], every = 2.4, cornice = true }) {
  const F = finishOf(finish), c = Math.cos(ry), s = Math.sin(ry), mould = shade(F.wains, 1.18);
  const p = (u, y, o, w, h, d, colour, kind = "toon", prim = "box", rz = 0) => put(kind, prim, colour, x + u * c + o * s, y, z - u * s + o * c, w, h, d, 0, ry, rz);
  const runs = [];
  let from = -len / 2;
  for (const [a, b] of [...gaps].sort((m, n) => m[0] - n[0])) (a > from && runs.push([from, a]), (from = Math.max(from, b)));
  if (from < len / 2) runs.push([from, len / 2]);
  for (const [a, b] of runs) {
    const w = b - a, u = (a + b) / 2;
    if (w < 0.3) continue;
    p(u, high / 2, 0.03, w, high, 0.06, shade(F.wains, 1));
    p(u, high + 0.04, 0.05, w, 0.08, OUT, shade(F.trim, 1)), p(u, 0.1, 0.045, w, 0.2, 0.09, shade(F.wains, 0.78));
    const n = Math.max(1, Math.round(w / (high * 1.15))), pw = w / n, hw = pw - 0.28, y0 = 0.32, y1 = high - 0.14;
    for (let i = 0; i < n && hw > 0.25; i++) {
      const m = a + pw * (i + 0.5);
      for (const y of [y0, y1]) p(m, y, 0.07, hw, 0.045, 0.03, mould);
      for (const q of [-1, 1]) p(m + (q * hw) / 2, (y0 + y1) / 2, 0.07, 0.045, y1 - y0, 0.03, mould);
    }
  }
  if (band) {
    for (const q of [-1, 1]) p(0, band + (q * tall) / 2, 0.025, len, 0.045, 0.05, GILT);
    const n = Math.max(1, Math.round(len / every)), r = tall * 0.34;
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + ((i + 0.5) * len) / n;
      p(u, band, 0.03, r, r, r, GILT, "toon", "ring"), p(u, band, 0.04, r * 0.62, r * 0.62, 1, LIME, "glow", "star");
      for (const q of [-1, 1]) p(u + q * r * 2, band, 0.02, r * 1.3, 0.035, 0.03, GILT);
    }
  }
  if (cornice) {
    p(0, H - 0.13, 0.12, len, 0.26, 0.24, shade(F.trim, 1));
    for (let u = -len / 2 + 0.2; u < len / 2 - 0.1; u += 0.44) p(u, H - 0.32, 0.08, 0.18, 0.12, 0.14, shade(F.trim, 1));
  }
}

/** The ceiling's lantern at (x, z), hung from y = H: gilt rings, a drop of crystal, lit. */
export function lantern(put, x, z, H, r = 1.1) {
  const d = r * 0.8;
  put("toon", "ring", GILT, x, H - 0.08, z, r, r, r, Math.PI / 2);
  put("glow", "cone6", "=#dff5d0", x, H - 0.06 - d / 2, z, r * 0.94, d, r * 0.94, Math.PI);
  put("toon", "ring", GILT, x, H - d * 0.62, z, r * 0.5, r * 0.5, r * 0.5, Math.PI / 2);
  put("glow", "oct", CRYSTAL, x, H - d - 0.3, z, 0.16, 0.3, 0.16), put("glow", "oct", LIME, x, H - d - 0.74, z, 0.07, 0.12, 0.07);
}

/** A crystal pendant on a gilt rod, `drop` m down from the ceiling. */
export function pendant(put, x, z, H, drop = 0.9) {
  put("toon", "cyl6", GILT, x, H - drop / 2, z, 0.02, drop, 0.02), put("toon", "cyl6", GILT, x, H - 0.04, z, 0.14, 0.08, 0.14);
  put("glow", "oct", CRYSTAL, x, H - drop - 0.2, z, 0.15, 0.26, 0.15);
}

/** A floor of its finish (x0..x1 × z0..z1, its top at y), with the gilt line inlaid round it. */
export function houseFloor(put, { x0, x1, z0, z1, y = 0.004, finish }) {
  const F = finishOf(finish), w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, [a, b] = F.f.map((h) => shade(h, 1));
  if (F.floor === "boards") for (let i = 0, x = x0; x < x1 - 0.01; i++, x += 0.6) put("toon", "box", i % 2 ? b : a, x + Math.min(0.6, x1 - x) / 2, y, cz, Math.min(0.6, x1 - x) - 0.025, 0.012, d);
  else {
    const cell = F.floor === "tiles" ? 1 : 2;
    for (let i = 0, z = z0; z < z1 - 0.01; i++, z += cell) for (let j = 0, x = x0; x < x1 - 0.01; j++, x += cell) {
      const cw = Math.min(cell, x1 - x), cd = Math.min(cell, z1 - z);
      put("toon", "box", (i + j) % 2 ? b : a, x + cw / 2, y, z + cd / 2, cw - 0.03, 0.012, cd - 0.03);
    }
  }
  for (const q of [-1, 1]) {
    put("toon", "box", GILT, cx, y + 0.007, cz + q * (d / 2 - 0.7), w - 1.4, 0.006, 0.09);
    put("toon", "box", GILT, cx + q * (w / 2 - 0.7), y + 0.007, cz, 0.09, 0.006, d - 1.4);
  }
}

/** A room's own lamps on a land's lights { hemi, key, fill, sunBack }: the same warm light at noon and at midnight,
 *  whatever the sky outside gave them this frame (moonlight turned the cream walls grey). */
export function lampLight({ hemi, key, fill, sunBack }) {
  key.color.set("#fff1de"), (key.intensity = 2.6);
  hemi.color.set("#f6eddc"), hemi.groundColor.set("#6a563e"), (hemi.intensity = 1.4);
  fill.intensity = 0.4;
  sunBack.intensity = 0; // (a magenta rim, outdoors)
}
