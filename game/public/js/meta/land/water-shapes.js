// The Sendlands' inland water as meshes (land mode, stream-land.js draws them with land-water.js's look): every lake,
// pond, oasis, bog and lava pool a disc of rings at its level, every river a ribbon five vertices across falling along
// its valley. Each vertex carries what the shading needs and a texture can't give at this size: how far the shore is
// (metres, negative past it: the foam laps there), how deep the water is over the bed (terrain.js heightAt: the
// shallows paler), the current (rivers: downstream, quicker where they fall faster), and its shallow and deep colours.
// Every triangle faces up (counter-clockwise seen from above). Pure arrays (node tests read them); no three.js.
//
//   waterShapes()   → { water, bog, lava }, each { pos, shallow, deep, shore, flow, index } (Float32Arrays, Uint32Array)
import * as G from "../../../realm/citadel/geo.js";
import { heightAt, LAKE_LEVEL, RIVER_LEVEL, SEA_Y } from "../../../realm/citadel/terrain.js";

// the colours (sRGB): the shallows over a sandy bed, the deep
export const WATER_TINT = {
  lake: ["#2f9ad0", "#08286a"],
  pond: ["#3aa2c8", "#0e3a6a"],
  oasis: ["#22c8bc", "#04506a"],
  river: ["#3a9ed8", "#0a3274"],
  bog: ["#56662e", "#1c2810"],
  lava: ["#ff8a2a", "#ff5a1a"],
};
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const rgb = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
/** The rings of a lake's disc, as a fraction of its radius (the last a little past its shore, under the bank). */
export const LAKE_RINGS = [0, 0.4, 0.7, 0.9, 1];
const LAKE_PAST = 3; // m past the shore the disc reaches
const RIVER_PAST = 4; // m past each bank the ribbon reaches
const SEG = 56;

function builder() {
  const pos = [], shallow = [], deep = [], shore = [], flow = [], index = [];
  return {
    vert(x, y, z, kind, s, d, fx = 0, fz = 0) {
      const [a, b] = WATER_TINT[kind] ?? WATER_TINT.lake, A = rgb(a), B = rgb(b);
      pos.push(x, y, z);
      shallow.push(...A);
      deep.push(...B);
      shore.push(s, d);
      flow.push(fx, fz);
      return pos.length / 3 - 1;
    },
    tri(a, b, c) { index.push(a, b, c); },
    done: () => ({ pos: new Float32Array(pos), shallow: new Float32Array(shallow), deep: new Float32Array(deep), shore: new Float32Array(shore), flow: new Float32Array(flow), index: new Uint32Array(index) }),
  };
}
const inLake = (x, y) => G.LAKES.some((L) => ((x - L.cx) / L.rx) ** 2 + ((y - L.cy) / L.ry) ** 2 < 1);

export function waterShapes() {
  const sets = { water: builder(), bog: builder(), lava: builder() };
  // the lakes: rings round the middle; along each spoke the shore is (1 − f) of the spoke's own radius away
  for (const L of G.LAKES) {
    const set = L.kind === "bog" ? sets.bog : L.kind === "lava" ? sets.lava : sets.water;
    const lv = (LAKE_LEVEL.get(L.id) ?? SEA_Y) + (L.kind === "lava" ? 0.25 : 0), kind = L.kind;
    const mid = set.vert(L.cx, lv, L.cy, kind, Math.min(L.rx, L.ry), Math.max(0, lv - heightAt(L.cx, L.cy)));
    let prev = null;
    for (let r = 1; r < LAKE_RINGS.length; r++) {
      const f = LAKE_RINGS[r], ring = [];
      for (let k = 0; k < SEG; k++) {
        const a = (k / SEG) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), R = Math.hypot(L.rx * c, L.ry * s);
        const out = r === LAKE_RINGS.length - 1 ? f + LAKE_PAST / R : f; // (the last ring: past the shore)
        const x = L.cx + c * L.rx * out, z = L.cy + s * L.ry * out;
        ring.push(set.vert(x, lv, z, kind, (1 - out) * R, Math.max(0, lv - heightAt(x, z))));
      }
      for (let k = 0; k < SEG; k++) {
        const k1 = (k + 1) % SEG;
        if (!prev) set.tri(mid, ring[k1], ring[k]);
        else { set.tri(prev[k], prev[k1], ring[k1]); set.tri(prev[k], ring[k1], ring[k]); }
      }
      prev = ring;
    }
  }
  // the rivers: a ribbon bank to bank, its surface falling along the river (terrain.js RIVER_LEVEL); where it runs into a
  // lake or the sea it stops (their own water is drawn there)
  for (const R of G.RIVERS) {
    const lv = RIVER_LEVEL.get(R.id), hw = R.w / 2, offs = [-(hw + RIVER_PAST), -hw / 2, 0, hw / 2, hw + RIVER_PAST];
    let prev = null;
    for (let i = 0; i < R.pts.length - 1; i++) {
      const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1], seg = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(seg / 12));
      // the current: downstream, quicker where it falls faster (0.5 to 3 m/s)
      const fall = Math.max(0, lv[i] - lv[i + 1]) / Math.max(1, seg), speed = Math.min(3, 0.5 + fall * 220);
      for (let s = i ? 1 : 0; s <= steps; s++) {
        const t = s / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = lv[i] + (lv[i + 1] - lv[i]) * t;
        // the bank's normal: the mean of the two segments' at a joint (no pinch at the bends)
        let dx = bx - ax, dz = bz - az;
        if (s === steps && i < R.pts.length - 2) (dx += R.pts[i + 2][0] - bx), (dz += R.pts[i + 2][1] - bz);
        if (s === 0 && i > 0) (dx += ax - R.pts[i - 1][0]), (dz += az - R.pts[i - 1][1]);
        const l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, ux = (bx - ax) / (seg || 1), uz = (bz - az) / (seg || 1);
        if (inLake(x, z) || G.seaAt(x, z)) { prev = null; continue; }
        const row = offs.map((o) => {
          const px = x + nx * o, pz = z + nz * o;
          return sets.water.vert(px, y, pz, "river", hw - Math.abs(o), Math.max(0, y - heightAt(px, pz)), ux * speed, uz * speed);
        });
        if (prev) for (let k = 0; k < 4; k++) { sets.water.tri(prev[k], prev[k + 1], row[k + 1]); sets.water.tri(prev[k], row[k + 1], row[k]); }
        prev = row;
      }
    }
  }
  return { water: sets.water.done(), bog: sets.bog.done(), lava: sets.lava.done() };
}
