// Sendy Beach's things (UNIVERSE.md §4 "Sendy Beach"): where every umbrella, towel, lounger, sandcastle, beach hut, palm
// clump, volleyball court, lifeguard tower, surf rack, beach game and Mega Beach Ball stands on the sand round the foot
// of the ring (terrain.js BEACH). Pure maths, no three.js and no DOM: from the mountains (ski/resort.js mountainsOf) and
// a fixed seed, so every screen puts them in the same places. beach/scene.js draws them; fun/quirks.js puts the beach
// balls on `balls` (they roll and bounce like the islands' own, everyone sees the same kick).
//
//   const L = beachLayout(M); L.items [{ kind, x, y, z, ry, s, c, r }]; L.balls [{ id, x, y, z }]; L.band (per bearing)
import { BEACH, beachAt, sandOf } from "../terrain.js";
import { SPOTS } from "../surf/spots.js";
import { mulberry as rng } from "../../helpers.js";

const TAU = Math.PI * 2;
/** The surf breaks' bearings (surf/spots.js): their beaches keep their own boards. */
export const SURF_DEGS = SPOTS.map((s) => s.deg);
/**
 * The layout's numbers: the band's samples round the ring (`n`), how far up the sand things stand (`dry`: m in from the
 * water; castles nearer, `wet`), the steepest sand they stand on (`slope`, rise per m), how deep a band they look at
 * (`depth`, m in from the water), what keeps clear of the surf beaches (`surf`, m along the shore either side) and the
 * walk round (`gap`: m between one set of things and the next).
 */
export const SANDS = { n: 720, dry: 7, wet: 3.2, slope: 0.12, depth: 120, surf: 34, gap: [11, 21], balls: 18 };
/** What there is, how much room each takes (m), and the colours it comes in (its accent: beach/scene.js). */
export const KINDS = {
  umbrella: { r: 1.5, colors: ["#ff2bd6", "#00e5ff", "#c6f000", "#ffb340", "#ff7bd5", "#9fe0ff"] },
  towel: { r: 1.1, colors: ["#ff2bd6", "#00e5ff", "#c6f000", "#ffb340", "#ff8a3d", "#b18cff"] },
  lounger: { r: 1.2, colors: ["#00e5ff", "#ff7bd5", "#c6f000", "#ffb340"] },
  castle: { r: 1.6, colors: ["#ff2bd6", "#c6f000", "#00e5ff"] },
  bucket: { r: 0.5, colors: ["#ff2bd6", "#00e5ff", "#c6f000", "#ffb340"] },
  cooler: { r: 0.6, colors: ["#00e5ff", "#ff2bd6", "#c6f000"] },
  hut: { r: 1.8, colors: ["#ff2bd6", "#00e5ff", "#c6f000", "#ffb340", "#b18cff", "#ff8a3d"] },
  palm: { r: 0.5, colors: ["#ffffff"] },
  volley: { r: 9.5, colors: ["#c6f000", "#ff2bd6"] },
  tower: { r: 2.2, colors: ["#ff3b3b", "#ff8a3d"] },
  rack: { r: 1.6, colors: ["#ff2bd6", "#00e5ff", "#c6f000", "#ffb340"] },
  cornhole: { r: 1.2, colors: ["#c6f000", "#ff2bd6", "#00e5ff"] },
  tether: { r: 1.4, colors: ["#ffb340", "#00e5ff", "#ff2bd6"] },
};

const cache = new WeakMap();
/** Sendy Beach's layout round the mountains M (cached per M). */
export function beachLayout(M) {
  if (cache.has(M)) return cache.get(M);
  const L = build(M);
  cache.set(M, L);
  return L;
}

function build(M) {
  const [cx, cz] = M.center, R = BEACH.r, S = SANDS, W = BEACH.water;
  const at = (th, r) => [cx + Math.cos(th) * r, cz + Math.sin(th) * r];
  // the band round the ring: at each bearing, the dry sand from `dry` m up to where the sand ends or steepens (`out`)
  const band = new Float32Array(S.n);
  for (let i = 0; i < S.n; i++) {
    const th = (i / S.n) * TAU;
    let r = R + S.dry, last = M.heightAt(...at(th, r));
    for (; r < R + S.depth; r += 1.5) {
      const [x, z] = at(th, r + 1.5), h = M.heightAt(x, z);
      if (sandOf(r + 1.5, h) < 0.9 || Math.abs(h - last) > S.slope * 1.5) break;
      last = h;
    }
    band[i] = r - R; // (m in from the water the dry sand reaches)
  }
  const bandAt = (th) => band[Math.round(((((th % TAU) + TAU) % TAU) / TAU) * S.n) % S.n];
  const surfNear = (th) => SURF_DEGS.some((d) => Math.abs(Math.atan2(Math.sin(th - (d * Math.PI) / 180), Math.cos(th - (d * Math.PI) / 180))) * R < S.surf);

  const items = [], taken = [];
  const free = (x, z, r) => {
    for (const t of taken) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < (t[2] + r) ** 2) return false;
    return true;
  };
  // is (x, z) good sand for a thing of size r: dry (or, for a castle, damp), level, inside the band, clear of the rest
  const fits = (x, z, r, wet = false) => {
    const dr = Math.hypot(x - cx, z - cz) - R, th = Math.atan2(z - cz, x - cx);
    if (dr < (wet ? S.wet : S.dry) + r * 0.5 || dr > bandAt(th) - r * 0.6 || surfNear(th)) return false;
    if (M.sandAt(x, z) < 0.9) return false;
    const h = M.heightAt(x, z);
    for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (Math.abs(M.heightAt(x + ox, z + oz) - h) > S.slope * r * 1.4 + 0.05) return false;
    return free(x, z, r);
  };
  const put = (kind, x, z, ry, rnd, { s = 1, c = null, r = KINDS[kind].r } = {}) => {
    const cols = KINDS[kind].colors;
    items.push({ kind, x, y: M.heightAt(x, z), z, ry, s, c: c ?? cols[Math.floor(rnd() * cols.length)], r });
    taken.push([x, z, r]);
  };

  // walking round: at each step a set of things, picked by how wide the sand is there; the stream's draws are fixed in
  // number per step, so a set that doesn't fit never moves the next one
  const rnd = rng(0x5e2d_bea7);
  const C = TAU * R;
  let towerAt = -1e9, volleyAt = -1e9, hutsAt = -1e9;
  for (let s = 0; s < C; ) {
    const step = S.gap[0] + rnd() * (S.gap[1] - S.gap[0]);
    const th = s / R, w = bandAt(th), pick = rnd(), u1 = rnd(), u2 = rnd(), u3 = rnd();
    s += step;
    if (surfNear(th) || w < S.dry + 6) continue;
    // the frame here: out (toward the mountains), along (round the ring), facing the sea (ry: +z of a thing toward it)
    const ox = Math.cos(th), oz = Math.sin(th), ax = -oz, az = ox, sea = Math.atan2(-ox, -oz);
    const P = (d, a) => [cx + ox * (R + d) + ax * a, cz + oz * (R + d) + az * a];
    const sub = rng(Math.floor(u3 * 4294967296));
    if (s - towerAt > 330 && w > 16) {
      // a lifeguard tower near the water, looking out to sea (one every 330 m or so)
      const [x, z] = P(S.dry + 4 + u1 * 2, 0);
      if (fits(x, z, KINDS.tower.r)) (put("tower", x, z, sea, sub), (towerAt = s));
      continue;
    }
    if (w > 58 && s - volleyAt > 520 && pick < 0.5) {
      // a volleyball court on the level sand behind the slope up from the water, its long side along the shore
      const [x, z] = P(BEACH.run * (BEACH.top - W) + 2 + (w - BEACH.run * (BEACH.top - W) - 2) * 0.5, 0), y = M.heightAt(x, z);
      const level = [[4, 8], [-4, 8], [4, -8], [-4, -8]].every(([o, a]) => Math.abs(M.heightAt(x + ox * o + ax * a, z + oz * o + az * a) - y) < 0.12);
      if (level && fits(x, z, KINDS.volley.r)) {
        put("volley", x, z, Math.atan2(ax, az), sub);
        volleyAt = s;
        continue;
      }
    }
    if (w > 26 && s - hutsAt > 240 && pick < 0.3) {
      // a row of beach huts at the back of the sand, doors to the sea
      const d = w - 3.2, n = 3 + Math.floor(u1 * 3);
      for (let k = 0; k < n; k++) {
        const [x, z] = P(d, (k - (n - 1) / 2) * 3.4);
        if (fits(x, z, KINDS.hut.r)) put("hut", x, z, sea, sub);
      }
      hutsAt = s;
      continue;
    }
    if (pick < 0.42) {
      // a camp: an umbrella, towels or loungers under and beside it, maybe a cooler
      const [x, z] = P(S.dry + 2 + u1 * Math.max(0, w - S.dry - 8), (u2 - 0.5) * 4);
      if (!fits(x, z, 1.6)) continue;
      put("umbrella", x, z, sub() * TAU, sub);
      const shade = taken.pop(); // (the towels and the cooler lie under and beside its canopy)
      const lounge = sub() < 0.4, n = 1 + Math.floor(sub() * 2);
      for (let k = 0; k < n; k++) {
        const side = k ? 1 : -1, [tx, tz] = [x + ax * side * 1.25 - ox * 0.6, z + az * side * 1.25 - oz * 0.6];
        const tr = KINDS[lounge ? "lounger" : "towel"].r * 0.55;
        if (free(tx, tz, tr) && !surfNear(Math.atan2(tz - cz, tx - cx))) put(lounge ? "lounger" : "towel", tx, tz, sea + (sub() - 0.5) * 0.4, sub, { r: tr });
      }
      if (sub() < 0.45) {
        const [kx, kz] = [x + ox * 1.4 + ax * (sub() - 0.5) * 2, z + oz * 1.4 + az * (sub() - 0.5) * 2];
        if (fits(kx, kz, KINDS.cooler.r)) put("cooler", kx, kz, sub() * TAU, sub);
      }
      taken.push(shade);
      continue;
    }
    if (pick < 0.6) {
      // a sandcastle on the damp sand by the water, its bucket and spade beside it
      const [x, z] = P(S.wet + 1.5 + u1 * 3, (u2 - 0.5) * 4);
      if (!fits(x, z, KINDS.castle.r, true)) continue;
      put("castle", x, z, sub() * TAU, sub, { s: 0.8 + sub() * 0.5 });
      const [bx, bz] = [x + ax * 2.1 + ox * 0.6, z + az * 2.1 + oz * 0.6];
      if (fits(bx, bz, KINDS.bucket.r, true)) put("bucket", bx, bz, sub() * TAU, sub);
      continue;
    }
    if (pick < 0.76) {
      // a palm clump at the back of the sand
      const n = 2 + Math.floor(u1 * 3), d = Math.max(S.dry + 4, w - 5);
      for (let k = 0; k < n; k++) {
        const [x, z] = P(d - sub() * 4, (sub() - 0.5) * 7);
        if (fits(x, z, KINDS.palm.r + 0.6)) put("palm", x, z, sub() * TAU, sub, { s: 0.85 + sub() * 0.45, r: KINDS.palm.r + 0.6 });
      }
      continue;
    }
    if (pick < 0.86) {
      // a surf rack, boards up
      const [x, z] = P(S.dry + 3 + u1 * Math.max(0, w - S.dry - 10), 0);
      if (fits(x, z, KINDS.rack.r)) put("rack", x, z, sea, sub);
      continue;
    }
    // a beach game: cornhole boards facing each other, or a tetherball pole
    const [x, z] = P(S.dry + 4 + u1 * Math.max(0, w - S.dry - 12), 0);
    if (u2 < 0.6) {
      const [x2, z2] = [x + ax * 7, z + az * 7];
      if (fits(x, z, KINDS.cornhole.r) && fits(x2, z2, KINDS.cornhole.r)) {
        const c = KINDS.cornhole.colors[Math.floor(sub() * 3)];
        put("cornhole", x, z, Math.atan2(ax, az), sub, { c });
        put("cornhole", x2, z2, Math.atan2(-ax, -az), sub, { c });
      }
    } else if (fits(x, z, KINDS.tether.r)) put("tether", x, z, sub() * TAU, sub);
  }

  // the Mega Beach Balls: one about every 20° round, on open sand near the middle of the band (clear of everything)
  const balls = [];
  for (let k = 0; k < S.balls; k++) {
    const th0 = ((k + 0.5) / S.balls) * TAU;
    for (let tries = 0; tries < 40; tries++) {
      const th = th0 + (tries % 2 ? 1 : -1) * Math.ceil(tries / 2) * (4 / R);
      if (surfNear(th)) continue;
      const w = bandAt(th), d = Math.min(S.dry + 9, (S.dry + w) / 2), x = cx + Math.cos(th) * (R + d), z = cz + Math.sin(th) * (R + d);
      if (w < S.dry + 6 || !fits(x, z, 3)) continue;
      balls.push({ id: `ball.beach.${balls.length}`, x, y: M.heightAt(x, z), z });
      taken.push([x, z, 3]);
      break;
    }
  }
  return { items, balls, band, bandAt, center: [cx, cz], water: W, sandY: beachAt };
}
