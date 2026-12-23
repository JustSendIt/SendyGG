// Send Golf's ball, clubs, swing and caddy (UNIVERSE.md §4 "Send Golf"), pure and shared: the server plays every shot
// with it (game/meta/golf.mjs), the page draws the path the server sends back.
//
// The ball is a real one (45.93 g, 42.67 mm): gravity, drag, and lift from its backspin (Magnus), its spin axis tilted
// for a hook or a slice, all against the wind (stronger the higher it flies). It lands on what's there: it bounces as
// that grass gives back, its spin bites (a wedge checks on a green), it rolls with that grass's friction and runs with the
// slope (5/7 g on a rolling ball), it drops in a cup it reaches slowly enough and lips out when it's too fast. Water is a
// penalty stroke and a drop where it went in; out of bounds is stroke and distance. Trees: a trunk turns it back, leaves
// slow it and drop it.
//
// A swing: { club, aim (rad: 0 is down +z… the page aims at the pin), power (0–1.1, past 1 swinging out of your shoes),
// acc (-1…1: the third click's miss in the window; past 1 is a mishit), shape (-1 fade … 1 draw), spin (-1 less … 1 more) }.
import { CUP, onLine, pointAt } from "./course.js";

export const G = 9.81, RHO = 1.2, BALL = { m: 0.04593, r: 0.021335 };
const K = (0.5 * RHO * Math.PI * BALL.r * BALL.r) / BALL.m; // drag and lift per (m/s)² per coefficient
/** A good player's bag: ball speed (m/s) and launch (°) and backspin (rpm) at full power, and its carry and total (m) in still air. */
export const CLUBS = [
  { id: "D", name: "Driver", speed: 62.9, launch: 11.5, spin: 2600, carry: 232, total: 252 },
  { id: "3W", name: "3 Wood", speed: 58.7, launch: 10.5, spin: 3400, carry: 210, total: 226 },
  { id: "5W", name: "5 Wood", speed: 55.8, launch: 12, spin: 4100, carry: 196, total: 208 },
  { id: "3H", name: "3 Hybrid", speed: 54.0, launch: 13, spin: 4300, carry: 186, total: 196 },
  { id: "4H", name: "4 Hybrid", speed: 52.3, launch: 14, spin: 4500, carry: 177, total: 186 },
  { id: "4i", name: "4 Iron", speed: 51.9, launch: 12.5, spin: 4800, carry: 170, total: 178 },
  { id: "5i", name: "5 Iron", speed: 50.0, launch: 14, spin: 5300, carry: 160, total: 167 },
  { id: "6i", name: "6 Iron", speed: 48.6, launch: 15.5, spin: 6100, carry: 150, total: 156 },
  { id: "7i", name: "7 Iron", speed: 46.8, launch: 17, spin: 6900, carry: 140, total: 145 },
  { id: "8i", name: "8 Iron", speed: 45.2, launch: 19, spin: 7700, carry: 128, total: 132 },
  { id: "9i", name: "9 Iron", speed: 43.4, launch: 21, spin: 8500, carry: 117, total: 120 },
  { id: "PW", name: "Pitching Wedge", speed: 40.8, launch: 24, spin: 9200, carry: 106, total: 108 },
  { id: "GW", name: "Gap Wedge", speed: 38.7, launch: 27, spin: 9800, carry: 95, total: 96 },
  { id: "SW", name: "Sand Wedge", speed: 35.7, launch: 30, spin: 10200, carry: 82, total: 83 },
  { id: "LW", name: "Lob Wedge", speed: 31.4, launch: 34, spin: 10500, carry: 68, total: 69 },
  { id: "P", name: "Putter", speed: 0, launch: 0, spin: 0, carry: 0, total: 30 },
];
export const CLUB = new Map(CLUBS.map((c) => [c.id, c]));
/** The bag you start with (14 clubs: the rules' limit). */
export const DEFAULT_BAG = ["D", "3W", "5W", "4H", "5i", "6i", "7i", "8i", "9i", "PW", "GW", "SW", "LW", "P"];
export const BAG_MAX = 14;
/** Each grass: how much of a landing's speed comes back up (e), how much along it's kept (keep), how hard spin bites (bite), and rolling friction (mu). */
export const GRASS = {
  tee: { e: 0.36, keep: 0.72, bite: 0.16, mu: 0.12 },
  fairway: { e: 0.38, keep: 0.72, bite: 0.18, mu: 0.11 },
  first: { e: 0.3, keep: 0.6, bite: 0.12, mu: 0.2 },
  rough: { e: 0.22, keep: 0.42, bite: 0.06, mu: 0.42 },
  deep: { e: 0.12, keep: 0.25, bite: 0.02, mu: 0.95 },
  fringe: { e: 0.32, keep: 0.68, bite: 0.25, mu: 0.12 },
  green: { e: 0.3, keep: 0.7, bite: 0.32, mu: 0.056 }, // stimp 10: a 1.83 m/s putt rolls 3.05 m
  bunker: { e: 0.04, keep: 0.12, bite: 0, mu: 2.6 },
  water: { e: 0, keep: 0, bite: 0, mu: 9 },
  ob: { e: 0.3, keep: 0.5, bite: 0.1, mu: 0.4 },
};
/** What a lie does to the next shot: its ball speed and spin kept, and the clubs that can't get it out cleanly. */
export const LIE = {
  tee: { speed: 1, spin: 1 },
  fairway: { speed: 1, spin: 1, driver: 0.86 },
  fringe: { speed: 1, spin: 0.95, driver: 0.8 },
  green: { speed: 1, spin: 0.95, driver: 0.8 },
  first: { speed: 0.96, spin: 0.85, driver: 0.8 },
  rough: { speed: 0.8, spin: 0.6, driver: 0.62, wood: 0.82 },
  deep: { speed: 0.7, spin: 0.4, driver: 0.4, wood: 0.6 },
  bunker: { speed: 0.82, spin: 0.7, driver: 0.3, wood: 0.5, splash: true },
};
const isWood = (c) => c.id === "3W" || c.id === "5W" || c.id.endsWith("H");

/** The launch of a swing from a lie: { v (m/s), launch (rad), yaw (rad: the start line), spin (rad/s), tilt (spin axis, rad: + curves left) }. */
export function launchOf(club, lie, s) {
  const c = CLUB.get(club), L = LIE[lie] ?? LIE.fairway;
  if (!c || c.id === "P") return null;
  let speed = c.speed * L.speed, spin = c.spin * L.spin;
  if (c.id === "D" && lie !== "tee") speed *= L.driver ?? 0.85;
  else if (isWood(c) && L.wood) speed *= L.wood;
  // a greenside bunker shot with a wedge: the club takes sand first and splashes it out high and soft
  let launch = c.launch;
  if (L.splash && c.launch >= 24) (speed = c.speed * 0.62), (launch += 6), (spin *= 0.6);
  const p = Math.max(0.05, Math.min(1.1, Number(s.power) || 0));
  speed *= p <= 1 ? 0.3 + 0.7 * p : 1 + (p - 1) * 0.35;
  spin *= 0.6 + 0.4 * Math.min(1, p);
  spin *= 1 + 0.25 * clamp(s.spin, -1, 1);
  launch += -1.2 * clamp(s.spin, -1, 1);
  // the third click: early (negative) pulls and hooks it, late pushes and slices; overswinging makes it worse; past the
  // window it's a mishit (thin, toed: much slower and wild)
  let acc = clamp(Number(s.acc) || 0, -3, 3) * (p > 1 ? 1 + (p - 1) * 6 : 1);
  if (Math.abs(acc) > 1) (speed *= 1 - 0.18 * (Math.abs(acc) - 1)), (launch *= 0.6), (spin *= 0.7);
  const face = -acc * 0.05; // rad: the face shut (left) on an early click
  const shape = clamp(s.shape, -1, 1);
  const yaw = (Number(s.aim) || 0) + face * 0.8 - shape * 0.035; // a draw starts right of the aim and comes back
  const tilt = face * 3.2 + shape * 0.22; // the spin axis: + curves it left (a draw or a hook)
  return { v: speed, launch: (launch * Math.PI) / 180, yaw, spin: (spin * 2 * Math.PI) / 60, tilt };
}

/**
 * Plays one shot from `ball` ({ x, y, z, lie }) on course C to `pin` (the cup's { x, z }) in `wind` ({ x, z } m/s at 10 m
 * up): the path (every 1/15 s: [x, y, z]), where it stops, its lie, and what happened (holed, water, ob, tree, …).
 */
export function playShot(C, ball, s, pin, wind = { x: 0, z: 0 }, rnd = Math.random) {
  const c = CLUB.get(s.club);
  if (!c) throw new Error("no such club");
  const b = { x: ball.x, y: C.heightAt(ball.x, ball.z) + BALL.r, z: ball.z, vx: 0, vy: 0, vz: 0, w: 0, ax: 0, ay: 0, az: 0 };
  const events = [];
  if (c.id === "P") {
    // a putt: a pace for the distance (on a flat green at stimp 10) and a line, a little off with a poor click
    const p = clamp(Number(s.power) || 0, 0.02, 1.1), d = 32 * p * p, v = Math.sqrt(2 * GRASS.green.mu * G * Math.max(0.05, d));
    const yaw = (Number(s.aim) || 0) - clamp(Number(s.acc) || 0, -3, 3) * 0.012;
    (b.vx = Math.sin(yaw) * v), (b.vz = Math.cos(yaw) * v);
    return roll(C, b, pin, events, true, rnd);
  }
  const L = launchOf(s.club, ball.lie, s);
  const ch = Math.cos(L.launch);
  b.vx = Math.sin(L.yaw) * ch * L.v;
  b.vz = Math.cos(L.yaw) * ch * L.v;
  b.vy = Math.sin(L.launch) * L.v;
  // the spin axis: level and square to the flight (backspin), tilted for side spin
  const rx = -Math.cos(L.yaw), rz = Math.sin(L.yaw); // the flight's right (facing +z, the right hand is -x)
  b.w = L.spin;
  (b.ax = rx * Math.cos(L.tilt)), (b.ay = Math.sin(L.tilt)), (b.az = rz * Math.cos(L.tilt));
  return fly(C, b, pin, wind, events, rnd);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));
const DT = 1 / 120, SAMPLE = 8; // the step, and a path point every 8 steps (15 a second)

function fly(C, b, pin, wind, events, rnd) {
  const path = [[b.x, b.y, b.z]], start = { x: b.x, z: b.z };
  let t = 0, n = 0, wet = null, last = { x: b.x, z: b.z }, touched = new Set();
  while (t < 20) {
    // the air: drag against the ball's speed through the wind, lift square to it from the spin
    const ground = C.heightAt(b.x, b.z), hAbove = Math.max(1, b.y - ground), wk = Math.pow(hAbove / 10, 0.14);
    const ux = b.vx - wind.x * wk, uy = b.vy, uz = b.vz - wind.z * wk, u = Math.hypot(ux, uy, uz) || 1e-6;
    const S = (BALL.r * b.w) / u, cl = Math.min(0.3, 0.06 + 1.4 * S), cd = 0.21 + 0.35 * S; // a dimpled ball's lift and drag by its spin rate
    // ω̂ × û
    const lx = b.ay * uz - b.az * uy, ly = b.az * ux - b.ax * uz, lz = b.ax * uy - b.ay * ux;
    const fx = -K * cd * u * ux + K * cl * u * lx, fy = -K * cd * u * uy + K * cl * u * ly - G, fz = -K * cd * u * uz + K * cl * u * lz;
    b.vx += fx * DT;
    b.vy += fy * DT;
    b.vz += fz * DT;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.z += b.vz * DT;
    b.w *= 1 - DT / 22; // spin dies away
    t += DT;
    if (++n % SAMPLE === 0) path.push([r3(b.x), r3(b.y), r3(b.z)]);
    // trees: a trunk turns it back; through the leaves it loses most of its pace and drops
    for (const tr of C.treesNear(b.x, b.z, 7)) {
      const gy = C.heightAt(tr.x, tr.z), dx = b.x - tr.x, dz = b.z - tr.z, d = Math.hypot(dx, dz);
      if (d < tr.trunk + BALL.r && b.y < gy + tr.h) {
        const vn = (b.vx * dx + b.vz * dz) / (d || 1);
        if (vn < 0) (b.vx -= (1.5 * vn * dx) / (d || 1)), (b.vz -= (1.5 * vn * dz) / (d || 1)), events.push({ e: "trunk" });
      }
      const cy = gy + tr.h + tr.cr * 0.4, k = (dx * dx + dz * dz) / (tr.cr * tr.cr) + ((b.y - cy) / (tr.cr * 1.3)) ** 2;
      if (k < 1 && !touched.has(tr)) {
        touched.add(tr);
        const keep = 0.25 + rnd() * 0.3;
        (b.vx *= keep), (b.vz *= keep), (b.vy = Math.min(b.vy, 0) * keep), (b.w *= 0.3);
        (b.vx += (rnd() - 0.5) * 3), (b.vz += (rnd() - 0.5) * 3);
        events.push({ e: "tree" });
      }
    }
    if (b.y <= ground + BALL.r) {
      const lie = C.lieAt(b.x, b.z);
      if (lie === "water") {
        wet = { x: last.x, z: last.z };
        events.push({ e: "water" });
        b.y = ground;
        path.push([r3(b.x), r3(b.y), r3(b.z)]);
        return finish(C, b, path, events, "water", start, wet);
      }
      // the cup straight in
      if (pin && Math.hypot(b.x - pin.x, b.z - pin.z) < CUP && Math.hypot(b.vx, b.vz) < 9) return finish(C, { ...b, x: pin.x, z: pin.z }, path, events.concat({ e: "holed", how: "dunk" }), "cup", start);
      // the bounce: off the slope's normal, the grass giving back e of it, the spin biting along it
      const g = GRASS[lie] ?? GRASS.rough, [nx, ny, nz] = C.normalAt(b.x, b.z), vn = b.vx * nx + b.vy * ny + b.vz * nz;
      let tx = b.vx - vn * nx, ty = b.vy - vn * ny, tz = b.vz - vn * nz;
      const ts = Math.hypot(tx, ty, tz) || 1e-6, back = Math.min(ts * 1.15, BALL.r * b.w * g.bite * Math.min(1, -vn / 8));
      const keep = g.keep - back / ts;
      tx *= keep;
      ty *= keep;
      tz *= keep;
      const up = -vn * g.e;
      b.vx = tx + up * nx;
      b.vy = ty + up * ny;
      b.vz = tz + up * nz;
      b.y = ground + BALL.r;
      b.w *= 0.45;
      events.push({ e: "bounce", lie });
      if (up < 0.7) {
        path.push([r3(b.x), r3(b.y), r3(b.z)]);
        return roll(C, b, pin, events, false, rnd, path, start);
      }
    }
    if (C.lieAt(b.x, b.z) !== "water") last = { x: b.x, z: b.z };
  }
  return finish(C, b, path, events, C.lieAt(b.x, b.z), start);
}

/** Rolling: friction for the grass it's on, the slope pulling at it, into the cup if it's slow enough there. */
function roll(C, b, pin, events, putt, rnd, path = [[r3(b.x), r3(b.y), r3(b.z)]], start = { x: b.x, z: b.z }) {
  let t = 0, n = 0, last = { x: b.x, z: b.z };
  b.vy = 0;
  while (t < 40) {
    const lie = C.lieAt(b.x, b.z);
    if (lie === "water") {
      events.push({ e: "water" });
      return finish(C, b, path, events, "water", start, last);
    }
    const g = GRASS[lie] ?? GRASS.rough, [nx, ny, nz] = C.normalAt(b.x, b.z);
    const sp = Math.hypot(b.vx, b.vz), slopeX = -nx / ny, slopeZ = -nz / ny; // ∇h
    const gx = -(5 / 7) * G * slopeX, gz = -(5 / 7) * G * slopeZ, fric = g.mu * G;
    if (sp < 0.03 && Math.hypot(gx, gz) < fric * 1.05) break;
    if (sp > 1e-6) (b.vx += (gx - (b.vx / sp) * fric) * DT), (b.vz += (gz - (b.vz / sp) * fric) * DT);
    else (b.vx += gx * DT), (b.vz += gz * DT);
    // friction never turns it round by itself
    if ((b.vx * (b.vx - gx * DT) < 0 || b.vz * (b.vz - gz * DT) < 0) && Math.hypot(gx, gz) < fric) (b.vx = 0), (b.vz = 0);
    b.x += b.vx * DT;
    b.z += b.vz * DT;
    b.y = C.heightAt(b.x, b.z) + BALL.r;
    t += DT;
    if (++n % SAMPLE === 0) path.push([r3(b.x), r3(b.y), r3(b.z)]);
    if (pin) {
      const d = Math.hypot(b.x - pin.x, b.z - pin.z), v = Math.hypot(b.vx, b.vz);
      if (d < CUP) {
        // in: slow enough to drop (the hole's far edge catches up to about 1.6 m/s), else a lip-out turned off its line
        if (v < 1.6) {
          path.push([r3(pin.x), r3(C.heightAt(pin.x, pin.z) - 0.04), r3(pin.z)]);
          return finish(C, { ...b, x: pin.x, z: pin.z }, path, events.concat({ e: "holed" }), "cup", start);
        }
        const ox = (b.x - pin.x) / (d || 1), oz = (b.z - pin.z) / (d || 1), vn = b.vx * ox + b.vz * oz;
        b.vx = (b.vx - 1.4 * vn * ox) * 0.6;
        b.vz = (b.vz - 1.4 * vn * oz) * 0.6;
        b.x = pin.x + ox * (CUP + 0.005);
        b.z = pin.z + oz * (CUP + 0.005);
        events.push({ e: "lip" });
      }
    }
    if (C.lieAt(b.x, b.z) !== "water") last = { x: b.x, z: b.z };
  }
  path.push([r3(b.x), r3(b.y), r3(b.z)]);
  return finish(C, b, path, events, C.lieAt(b.x, b.z), start);
}
function finish(C, b, path, events, lie, start, wet = null) {
  const out = { path, rest: { x: r3(b.x), y: r3(C.heightAt(b.x, b.z)), z: r3(b.z) }, lie, events, penalty: 0, holed: lie === "cup" };
  if (lie === "water") {
    // a penalty stroke; drop where it went in, a club length back toward where it came from, on dry ground
    out.penalty = 1;
    let dx = start.x - wet.x, dz = start.z - wet.z;
    const d = Math.hypot(dx, dz) || 1;
    (dx /= d), (dz /= d);
    let x = wet.x, z = wet.z;
    for (let k = 0; k < 120 && C.lieAt(x, z) === "water"; k++) (x += dx), (z += dz);
    (x += dx * 1.2), (z += dz * 1.2);
    out.drop = { x: r3(x), z: r3(z), lie: C.lieAt(x, z) };
  } else if (lie === "ob") {
    // stroke and distance: a penalty, and play again from where it was hit
    out.penalty = 1;
    out.drop = { x: start.x, z: start.z, lie: null, replay: true };
    events.push({ e: "ob" });
  }
  return out;
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// --- the caddy --------------------------------------------------------------------------------------------------
/**
 * The caddy's read: how far to the pin, how it plays (the climb or drop, the wind along the line, the lie), and the club
 * for it from your bag (a layup on a par 5 out of reach, the putter on the green, never the driver off the deck).
 */
export function caddyRead(C, hole, ball, bag, wind) {
  const pin = hole.pin, dx = pin.x - ball.x, dz = pin.z - ball.z, dist = Math.hypot(dx, dz), aim = Math.atan2(dx, dz);
  const lie = ball.lie ?? C.lieAt(ball.x, ball.z);
  if (lie === "green" || (lie === "fringe" && dist < 18)) {
    // the break: how far off the cup a straight putt at the right pace finishes, across the line
    const rest = playShot(C, { ...ball }, { club: "P", aim, power: Math.sqrt(Math.max(0.05, dist + 0.4) / 32), acc: 0 }, null, wind, () => 0.5).rest;
    const right = (rest.x - pin.x) * -Math.cos(aim) + (rest.z - pin.z) * Math.sin(aim); // where it finishes: + right of the cup
    const cups = Math.round(Math.abs(right) / (CUP * 2)), way = right > 0 ? "left" : "right";
    const read = cups < 1 ? "straight in" : cups <= 6 ? `aim ${cups} cup${cups > 1 ? "s" : ""} ${way}: it breaks ${right > 0 ? "right" : "left"}` : `aim ${Math.abs(right).toFixed(1)} m ${way}: a big break ${right > 0 ? "right" : "left"}`;
    return { club: "P", dist, plays: Math.round(dist * 10) / 10, aim, why: read };
  }
  const rise = C.heightAt(pin.x, pin.z) - C.heightAt(ball.x, ball.z);
  const along = (wind.x * dx + wind.z * dz) / (dist || 1); // + helping
  const lieK = { tee: 1, fairway: 1, fringe: 1, first: 1.04, rough: 1.14, deep: 1.35, bunker: 1.18 }[lie] ?? 1.1;
  let plays = (dist + rise * 0.9 - along * (along > 0 ? 1.6 : 2.6)) * lieK;
  const usable = CLUBS.filter((c) => bag.includes(c.id) && c.id !== "P" && !(c.id === "D" && lie !== "tee"));
  const longest = usable.reduce((m, c) => Math.max(m, c.total), 0);
  // out of reach: from the tee as far as the line allows; later on a par 5, a layup to a full wedge in
  let want = plays, why = "";
  if (plays > longest + 15) {
    if (lie !== "tee" && hole.par >= 5 && plays < longest * 2) (want = Math.max(60, plays - 95)), (why = "lay up to a full wedge");
    else (want = longest), (why = lie === "tee" ? `plays ${Math.round(plays)} m: the longest down the line` : "as far as it'll go down the line");
  }
  // the club whose carry and roll come closest to it
  let best = usable[0], bd = Infinity;
  for (const c of usable) {
    const d = Math.abs((c.carry + c.total) / 2 - want);
    if (d < bd) (bd = d), (best = c);
  }
  // out of reach of the pin: aim down the hole's own line, where this club finishes (round a dogleg, not over its trees)
  let aimAt = aim;
  if (best && dist > best.total * 1.05) {
    const s = onLine(hole, ball.x, ball.z).s, p = pointAt(hole, Math.min(hole.L, s + Math.min(best.total, want) * 0.97));
    aimAt = Math.atan2(p.x - ball.x, p.z - ball.z);
  }
  const words = [Math.abs(rise) > 2 ? `${rise > 0 ? "up" : "down"} ${Math.round(Math.abs(rise))} m` : "", Math.abs(along) > 1 ? `${along > 0 ? "downwind" : "into the wind"}` : "", lieK > 1 ? `from the ${lie === "first" ? "first cut" : lie}` : ""].filter(Boolean);
  return { club: best?.id ?? "7i", dist, plays: Math.round(plays), aim: aimAt, why: why || (words.length ? `plays ${Math.round(plays)} m: ${words.join(", ")}` : `plays ${Math.round(plays)} m`) };
}
/** How far along the hole's line a point is from the tee (for the scorecard's "drive" and the map). */
export const alongHole = (hole, x, z) => onLine(hole, x, z).s;

// --- how far a swing goes (the easy meter's ring and marks) -------------------------------------------------------
const STILL = { heightAt: () => 0, normalAt: () => [0, 1, 0], lieAt: () => "fairway", treesNear: () => [] };
const reachMemo = new Map();
/** For a club from a lie on level ground in still air: [power, carry, total] every 0.05 of power from 0.1 to 1.1. */
export function reachTable(club, lie = "fairway") {
  const key = `${club}|${lie}`;
  if (reachMemo.has(key)) return reachMemo.get(key);
  const rows = [];
  for (let p = 0.1; p <= 1.1001; p += 0.05) {
    if (club === "P") {
      const d = 32 * p * p;
      rows.push([p, d, d]);
      continue;
    }
    const r = playShot({ ...STILL, lieAt: () => (lie === "tee" ? "fairway" : lie) }, { x: 0, z: 0, lie }, { club, aim: 0, power: p, acc: 0 }, null);
    const land = r.path.findIndex((q, k) => k > 2 && q[1] < 0.06);
    rows.push([p, land > 0 ? r.path[land][2] : r.rest.z, r.rest.z]);
  }
  reachMemo.set(key, rows);
  return rows;
}
/** Where a swing of `power` lands (carry) and stops (total), level and still. */
export function reach(club, lie, power) {
  const t = reachTable(club, lie), p = Math.max(0.1, Math.min(1.1, power));
  const i = Math.min(t.length - 2, Math.floor((p - 0.1) / 0.05)), k = (p - t[i][0]) / 0.05;
  return { carry: t[i][1] + (t[i + 1][1] - t[i][1]) * k, total: t[i][2] + (t[i + 1][2] - t[i][2]) * k };
}
/** The power that sends a club `dist` metres (by its total on the green or with a putter, else its carry), up to full. */
export function powerFor(club, lie, dist, by = club === "P" ? "total" : "carry") {
  const t = reachTable(club, lie), col = by === "total" ? 2 : 1;
  for (let i = 0; i < t.length - 1; i++)
    if (t[i + 1][col] >= dist) {
      const k = (dist - t[i][col]) / Math.max(1e-6, t[i + 1][col] - t[i][col]);
      return Math.max(0.1, Math.min(1, t[i][0] + 0.05 * Math.max(0, Math.min(1, k))));
    }
  return 1;
}
