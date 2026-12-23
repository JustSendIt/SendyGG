// Sendy Universe's sports stadiums on the Flower of Life (the owner, 2026-12-09: "add the sports stadium's into remaining
// outer open sections of the flower of life, make them small enough to fit like the other buildings, and design them
// like the new Colosseum design but unique for each sport, with a touch of crystal palace"). layout-spiral.js seats one
// in an open hollow out on the flower's outer rings (universe3d.json `arenas`); this file says what each one is: its
// footprint (a rounded rectangle no bigger than the hollow's room, `r` in the layout), its storeys of arches round the
// back of its stands as the Send Colosseum's, its stone, its seats, the gem colour of its sport, its crown (the Crystal
// Palace's crystal and gilt, a different crown for each sport) and its roof. arenas-draw.js draws them all; its main
// gate is the way to the sport's own page (a portal that asks first: portal-dest.js PAGE_DEST).
//
// An arena's frame: x across, z along it, y up; its main gate on local +z faces the hollow's crossing nearest the
// palace (the layout's `ry`, as a building's door).

/** The Colosseum's travertine and marble (sports/scene.js ROMAN), each sport's own stone over it. */
export const ROMAN = { stone: "#e3d6bb", marble: "#f3eee2", dark: "#4e4436", riser: "#9d8a6a" };
/** The arcade's depth (m in from its face to the stands' back), the main gate's half width and its arch's height. */
export const WALL = 1.5, GATE_W = 2.1, GATE_H = 3.6;

const A = (o) => ({ wall: WALL, tiers: { depth: 3.2, step: 0.8, rise: 0.5 }, side: false, ...o });
/**
 * By sport (its page's word): name, label (the page's), emoji; the footprint's half sizes ax × az and corner radius rc;
 * storeys (each storey's height, m, ground up) and the attic over them; the stands (depth m in from the wall, each
 * tier's tread and rise); the stone, the marble (ledges, half-columns), the seats' two colours, the gem (the sport's
 * colour, lit at night); crown: the Crystal Palace's touch on its top; roof: null, "dome" (crystal glass), "vault" (a
 * crystal barrel vault along it), "velarium" (the Colosseum's awning, on crystal masts); field: what's painted inside.
 */
export const ARENA = {
  soccer: A({ name: "The Crystal Sendium", label: "Send Soccer", emoji: "⚽", ax: 9.4, az: 11.4, rc: 9.4, storeys: [4.2, 3.4, 3.4], attic: 1.3, stone: "#e3d6bb", marble: "#f6f1e4", seats: ["#8fd61c", "#eef3e6"], gem: "#9ee81f", crown: "masts", roof: "velarium", field: "soccer" }),
  football: A({ name: "The Gridiron Keep", label: "Send Football", emoji: "🏈", ax: 9.2, az: 11.4, rc: 4.6, storeys: [4.2, 3.4, 3.4], attic: 1.6, stone: "#d5d8dc", marble: "#f4f4f0", seats: ["#e8742e", "#39414f"], gem: "#ff8a3d", crown: "pylons", roof: null, field: "football" }),
  baseball: A({ name: "Diamond Park", label: "Send Slugger", emoji: "⚾", ax: 10.6, az: 10.6, rc: 10.6, storeys: [4.0, 3.4], attic: 1.2, stone: "#c9765a", marble: "#f3e9d8", seats: ["#2e5fd8", "#eef0f4"], gem: "#ff5a4a", crown: "towers", roof: null, field: "baseball", tiers: { depth: 3.6, step: 0.9, rise: 0.5 } }),
  basketball: A({ name: "The Dunk Dome", label: "Send Hoops", emoji: "🏀", ax: 9.4, az: 10.8, rc: 4.4, storeys: [4.0, 3.6], attic: 1.2, stone: "#f2ede2", marble: "#ffffff", seats: ["#e8742e", "#1d2719"], gem: "#ff8a3d", crown: "ribs", roof: "dome", field: "basketball" }),
  hockey: A({ name: "The Frost Crown", label: "Send Hockey", emoji: "🏒", ax: 10.4, az: 10.4, rc: 10.4, storeys: [4.0, 3.6], attic: 1.2, stone: "#e4edf4", marble: "#ffffff", seats: ["#1a8fd0", "#eef5fa"], gem: "#9fe0ff", crown: "icicles", roof: "dome", field: "hockey" }),
  tennis: A({ name: "The Ace Pavilion", label: "Send Tennis", emoji: "🎾", ax: 8.4, az: 11.2, rc: 2.6, storeys: [4.0, 3.4], attic: 1.1, stone: "#f1eadb", marble: "#ffffff", seats: ["#2f8f4e", "#eef3e6"], gem: "#c6f000", crown: "pinnacles", roof: null, field: "tennis", tiers: { depth: 2.8, step: 0.7, rise: 0.45 } }),
  volleyball: A({ name: "The Spike Bowl", label: "Send Volley", emoji: "🏐", ax: 8.8, az: 10.4, rc: 6, storeys: [3.8, 3.2], attic: 1.0, stone: "#e7cc98", marble: "#fbf3e0", seats: ["#00b8d4", "#f7e3b5"], gem: "#ffb340", crown: "rays", roof: null, field: "volleyball", tiers: { depth: 2.8, step: 0.7, rise: 0.45 } }),
  bowling: A({ name: "The Strike Hall", label: "Send Bowling", emoji: "🎳", ax: 7.6, az: 11.4, rc: 2.2, storeys: [4.2, 3.6], attic: 1.2, stone: "#ebe6f2", marble: "#ffffff", seats: ["#8e4fd8", "#efeaf6"], gem: "#b45aff", crown: "finials", roof: "vault", field: "bowling", tiers: { depth: 1.8, step: 0.9, rise: 0.5 } }),
  golf: A({ name: "The Golf Rotunda", label: "Send Golf", emoji: "⛳", ax: 10.8, az: 10.8, rc: 10.8, storeys: [4.4], attic: 1.3, stone: "#efe8d6", marble: "#ffffff", seats: ["#2f8f4e", "#eef3e6"], gem: "#3fd17a", crown: "obelisk", roof: null, field: "golf", tiers: { depth: 2.0, step: 1.0, rise: 0.4 } }),
};
export const ARENA_IDS = Object.keys(ARENA);

/** The arena's wall top (m): its storeys and attic. */
export const wallTop = (S) => S.storeys.reduce((t, h) => t + h, 0) + S.attic;
/** The stands' top tier (m). */
export const standsTop = (S) => Math.ceil(S.tiers.depth / S.tiers.step) * S.tiers.rise;

// --- frames ----------------------------------------------------------------------------------------------------------
/** World (x, z) → the arena's frame [lx, lz] (a: the layout's arena: x, z, ry). */
export function toLocal(a, x, z) {
  const dx = x - a.x, dz = z - a.z, c = Math.cos(a.ry), s = Math.sin(a.ry);
  return [dx * c - dz * s, dx * s + dz * c];
}
/** The arena's frame → world [x, z]. */
export function toWorld(a, lx, lz) {
  const c = Math.cos(a.ry), s = Math.sin(a.ry);
  return [a.x + lx * c + lz * s, a.z - lx * s + lz * c];
}

// --- its shape -------------------------------------------------------------------------------------------------------
/** The footprint's signed distance (m) in its frame, `inset` m in from its face: < 0 inside. */
export function footDist(S, lx, lz, inset = 0) {
  const ax = S.ax - inset, az = S.az - inset, rc = Math.max(0, Math.min(S.rc - inset, ax, az));
  const qx = Math.abs(lx) - (ax - rc), qz = Math.abs(lz) - (az - rc);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rc;
}
/**
 * The footprint's line `inset` m in from its face, as points round it [lx, lz, nx, nz] (n: out), counter-clockwise
 * seen from above starting at local +z's middle (the main gate's): `per` m apart at most.
 */
export function outline(S, inset = 0, per = 0.8) {
  const ax = S.ax - inset, az = S.az - inset, rc = Math.max(0.001, Math.min(S.rc - inset, ax, az));
  const cx = ax - rc, cz = az - rc, out = [];
  // a straight side from (x0, z0) toward (x1, z1), its end left for what follows
  const line = (x0, z0, x1, z1, nx, nz) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / per));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n, nx, nz]);
  };
  // a corner's quarter round (ox, oz), its normal's bearing (from +z, toward +x) from a0 a quarter turn down
  const corner = (ox, oz, a0) => {
    const n = Math.max(2, Math.ceil((rc * Math.PI) / 2 / per));
    for (let k = 0; k < n; k++) {
      const a = a0 - (k / n) * (Math.PI / 2), nx = Math.sin(a), nz = Math.cos(a);
      out.push([ox + nx * rc, oz + nz * rc, nx, nz]);
    }
  };
  // the loop: from +z's middle to the -x side, round to -z, the +x side and back
  line(0, az, -cx, az, 0, 1);
  corner(-cx, cz, 0);
  line(-ax, cz, -ax, -cz, -1, 0);
  corner(-cx, -cz, -Math.PI / 2);
  line(-cx, -az, cx, -az, 0, -1);
  corner(cx, -cz, -Math.PI);
  line(ax, -cz, ax, cz, 1, 0);
  corner(cx, cz, (-3 * Math.PI) / 2);
  line(cx, az, 0, az, 0, 1);
  return dedupe(out);
}
function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const q = out.at(-1);
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) out.push(p);
  }
  if (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) < 1e-4) out.pop();
  return out;
}
/** Inside the main gate's way in (its frame): from the field's edge out through the stands and the arcade. */
export const inGate = (lx, lz, pad = 0) => lz > 0 && Math.abs(lx) < GATE_W + pad;
