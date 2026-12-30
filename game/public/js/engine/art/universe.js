// The 2D map's plan: Sendy Universe as it stands in 3D, seen from straight above (north is up). Everything comes from
// public/meta/universe-map.json, which game/tools/universe-map.mjs takes from the 3D world's own layout, so the round
// land with the Crystal Palace in its middle, the roads of the flower, the stadiums, the sea and the mountains are in
// the same places here as when you walk there (game/meta/test/universe-map.test.mjs holds the two together).
//
//   planOf(data) → { data, width, height, mid, X, Y, places, districts, landmarks, districtAt }   (pure: tests read it too)
//   loadPlan()   → the same, once the file is here
//
// Map units: U to the meter (a building's drawing is about 200 units wide, a street 37), the map's edges just past the
// edge of the world. The buildings are drawn from an angle and stand on it, as on a painted park map.

import { orbitOf } from "../../meta/moonorbit.js";

export const U = 8;
/** Meters of mist round the edge of the world. */
const MIST = 130;
/** How big each kind of spot's building is drawn: on a crossing in its ring, in a petal, in the hollow between. */
const SCALE = { c: 1.2, p: 0.92, h: 0.86 };
const PALACE = { season: 0.92, idoffice: 0.92, power: 0.92, kiosk: 0.86, crier: 0.86 }; // (round the palace's court)

/** The points of one of the file's lines (a first point, then steps, in units of `unit` m), in map units. */
export function pointsOf(d, unit, X, Y) {
  const out = [];
  let x = 0, z = 0;
  for (let i = 0; i < d.length; i += 2) out.push([X((x += d[i]) * unit), Y((z += d[i + 1]) * unit)]);
  return out;
}
export function inside(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function planOf(data, now = Date.now()) {
  const [cx, cz] = data.center;
  const xs = data.edge.map((p) => p[0]), zs = data.edge.map((p) => p[1]), left = Math.min(...xs) - MIST, top = Math.min(...zs) - MIST;
  const width = Math.ceil((Math.max(...xs) + MIST - left) * U), height = Math.ceil((Math.max(...zs) + MIST - top) * U);
  const X = (x) => (x - left) * U, Y = (z) => (z - top) * U;
  const places = {};
  for (const [id, [x, z, ry, fit, spot, district]] of Object.entries(data.places))
    places[id] = { x: X(x), y: Y(z), scale: PALACE[id] ?? SCALE[spot], district, spot, fit: fit * U, ry };
  const districts = Object.fromEntries(
    Object.entries(data.parts).map(([id, D]) => [id, { id, name: D.name, does: D.does, color: D.color, music: D.music, x: X(D.heart[0]), y: Y(D.heart[1]), shape: D.shape.map((d) => pointsOf(d, 0.1, X, Y)) }]),
  );
  const mid = [X(cx), Y(cz)];
  const land = Math.max(...data.shore.flatMap((d) => pointsOf(d, 0.1, X, Y)).map(([x, y]) => Math.hypot(x - mid[0], y - mid[1])));

  /** The district a point of the map is in: the one whose ground it's on, or off the land the nearest one's (its heart). */
  function districtAt(x, y) {
    if (Math.hypot(x - mid[0], y - mid[1]) < data.palace.r * U) return "palace";
    for (const D of Object.values(districts)) if (D.id !== "palace" && D.shape.some((s) => inside(x, y, s))) return D.id;
    let best = "palace", far = Infinity;
    for (const D of Object.values(districts)) {
      const d = Math.hypot(D.x - x, D.y - y);
      if (d < far) (far = d), (best = D.id);
    }
    return best;
  }

  // the places that aren't buildings: each a landmark with a drawing of its own (landmarks.js), its name, what kind of
  // place it is, and where it takes you: a game's own page (`href`), or its spot in the 3D world (`next`, as the Menu
  // asks for a move there: meta/menuworld.js). `far`: whose name comes first where there isn't room for all (1 first).
  const landmarks = [];
  const mark = (id, name, x, z, o) => landmarks.push({ id, name, x: X(x), y: Y(z), ...o });
  mark("palace", data.parts.palace.name, cx, cz, { art: "palace", scale: 1, emoji: "💎", kind: "Heart of the Universe", tip: "Round its court: the Season Hall, your Send ID, your Send Power and more.", zoom: 0.95, far: 1 });
  for (const a of data.arenas) mark(`stadium-${a.id}`, a.label, a.x, a.z, { art: `stadium-${a.id}`, scale: 1.14, emoji: a.emoji, kind: "Stadium", tip: `${a.name}: step in and play.`, href: `/${a.id}`, far: 4 });
  const C = data.colosseum, S = data.skate, T = data.track, P = data.spire, Q = data.quad;
  mark("colosseum", C.name, C.x, C.z, { art: "colosseum", scale: 1, emoji: C.emoji, kind: "Arena", tip: "Fight on the sand, alone or in a team.", href: "/colosseum", far: 2 });
  mark("skate", "Skate Island", S.x, S.z, { art: "skate", scale: 1, emoji: "🛹", kind: "Skate park", tip: "Ramps, rails, a bowl and big air, out on the water.", href: "/skate", far: 2 });
  const [ax, az] = T.apron.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]);
  mark("circuit", T.name, ax, az, { art: "garage", scale: 1.7, emoji: "🏁", kind: "Race track", tip: "Take a car round the track over the water.", next: { feature: "circuit" }, far: 2 });
  const d = data.course.dock; // (its middle ski is moored 2.2 m off its side: you're put beside that one)
  mark("jetski", "Jet ski course", d[0], d[1], { art: "dock", scale: 1.3, emoji: "🌊", kind: "On the water", tip: "Take a jet ski from the dock and race the buoys.", next: { to: [d[0], d[1] + d[3] / 2 + 4.8, Math.PI] }, far: 3 });
  for (const r of data.mountains.resorts) {
    const lodge = data.mountains.lodges.reduce((b, l) => (Math.hypot(l[0] - r.foot[0], l[1] - r.foot[1]) < Math.hypot(b[0] - r.foot[0], b[1] - r.foot[1]) ? l : b));
    mark(`resort-${r.id}`, r.name, lodge[0], lodge[1], { art: r.summer ? "lodge-summer" : "lodge", scale: 1.7, emoji: r.summer ? "🚵" : "⛷️", kind: r.summer ? "Bike park" : "Ski mountain", tip: `${r.blurb}.`, next: { feature: "ski" }, far: 1 });
  }
  mark("spire", P.name, P.x, P.z, { art: "spire", scale: 1, emoji: "🧗", kind: "The highest rock", tip: "Climb its walls, or jump off the top.", next: { feature: "spire" }, far: 1 });
  mark("quad", Q.name, Q.x, Q.z, { art: "quad", scale: 1.6, emoji: "🏍️", kind: "Dirt park", tip: "Dirt, jumps and quad bikes.", next: { feature: "quad" }, far: 2 });

  // the Send Moon: over the mountains, where it is on its way round the world right now (once a day)
  const moon = orbitOf(data.moon)?.at(now);
  if (moon) mark("moon", "Send Moon", moon.x, moon.z, { art: "moon", scale: 1, emoji: "🌕", kind: "Up in space", tip: "It goes round the world once a day. Fly up and walk on it.", next: { moon: true }, far: 2, under: true });

  return { data, now, width, height, mid, land, X, Y, places, districts, landmarks, districtAt };
}

let plan = null;
/** The plan, from the file (asked for once). */
export function loadPlan() {
  plan ??= fetch("/meta/universe-map.json").then((r) => {
    if (!r.ok) throw new Error(`universe-map.json: ${r.status}`);
    return r.json();
  }).then((d) => planOf(d));
  plan.catch(() => (plan = null)); // (a line that dropped: asked again next time)
  return plan;
}
