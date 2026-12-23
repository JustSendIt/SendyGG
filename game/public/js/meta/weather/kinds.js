// The weather in Sendy Universe, as tables and maths (UNIVERSE.md §4 "Weather"): the ten kinds of weather a player can
// have, how each one looks (cloud cover, the clouds' grey, rain, snow, fog, wind, lightning), the quirk each one gives a
// bounce off a cloud, the real weather's codes turned into a kind, the coarse cell a place is rounded to before anything
// looks it up, and the game's own weather cycle (used when the real weather is off or can't be had).
//
// Each player's weather is their own, drawn only on their own screen: the clouds you bounce on are everyone's
// (cloudsky.js), but whether they're grey, wet, snowy or lit by lightning is yours.
//
// Pure maths (no three.js): the server (game/meta/weather.mjs) and node tests import it.
//
//   typeOfMet(symbol, { wind, temp, precip, cloud })  // MET Norway's symbol_code (and the hour's numbers) → a kind
//   cellOf(lat, lon)                                    // { lat, lon, key }: the place rounded to a ~22 km cell
//   cycleAt(utcMs)                                      // the game's own weather now: { type, k, until }
//   QUIRK[type]                                         // the quirk a bounce gets in that weather

export const TYPES = ["clear", "partly", "overcast", "drizzle", "rain", "storm", "snow", "fog", "windy", "hot"];

/**
 * How each kind looks. cover: the sky's cloud sheet (0 none … 1 a full grey deck); dark: how much the clouds and the
 * light dim; rain/snow: how hard it falls (0..1); fog: × the air's fog; wind: × the breeze and gusts on the plants;
 * chop: × the sea's small ripples; bolts: lightning strikes a minute; warm: a heatwave's golden light and haze (0..1).
 */
export const LOOK = {
  clear: { icon: "☀️", name: "Clear", cover: 0, dark: 0, rain: 0, snow: 0, fog: 1, wind: 1, chop: 1, bolts: 0, warm: 0 },
  partly: { icon: "⛅", name: "Partly cloudy", cover: 0.38, dark: 0.04, rain: 0, snow: 0, fog: 1.05, wind: 1.1, chop: 1.05, bolts: 0, warm: 0 },
  overcast: { icon: "☁️", name: "Overcast", cover: 0.86, dark: 0.28, rain: 0, snow: 0, fog: 1.4, wind: 1.15, chop: 1.1, bolts: 0, warm: 0 },
  drizzle: { icon: "🌦️", name: "Drizzle", cover: 0.8, dark: 0.32, rain: 0.32, snow: 0, fog: 1.6, wind: 1.1, chop: 1.15, bolts: 0, warm: 0 },
  rain: { icon: "🌧️", name: "Rain", cover: 0.95, dark: 0.46, rain: 0.8, snow: 0, fog: 1.9, wind: 1.45, chop: 1.4, bolts: 0, warm: 0 },
  storm: { icon: "⛈️", name: "Thunderstorm", cover: 1, dark: 0.68, rain: 1, snow: 0, fog: 2.1, wind: 2, chop: 1.8, bolts: 5, warm: 0 },
  snow: { icon: "🌨️", name: "Snow", cover: 0.9, dark: 0.18, rain: 0, snow: 0.85, fog: 2.3, wind: 1, chop: 1.1, bolts: 0, warm: 0 },
  fog: { icon: "🌫️", name: "Fog", cover: 0.62, dark: 0.12, rain: 0, snow: 0, fog: 5.5, wind: 0.4, chop: 0.6, bolts: 0, warm: 0 },
  windy: { icon: "🌬️", name: "Windy", cover: 0.3, dark: 0.05, rain: 0, snow: 0, fog: 1, wind: 2.5, chop: 1.9, bolts: 0, warm: 0 },
  hot: { icon: "🔆", name: "Hot and sunny", cover: 0, dark: 0, rain: 0, snow: 0, fog: 0.85, wind: 0.7, chop: 0.9, bolts: 0, warm: 1 },
};

/**
 * The quirk a bounce off a cloud gets in each kind of weather (weather/quirks.js does them). After rain, with the sun
 * out again, a bright kind's bounce leaves a rainbow instead (RAINBOW_AFTER).
 */
export const QUIRK = {
  clear: "sunbeam", // a sunbeam boost up and ahead, a warm glow trail
  hot: "thermal", // a warm thermal: a hang at the top of the climb, a heat-shimmer trail
  partly: "cloudlets", // little cloudlets puff off the cloud and trail you up
  overcast: "pillow", // a deep grey pillow: the dent sinks twice as far and gives back every bit of the fall
  drizzle: "sprinkle", // a fine spray and a gentle second hop
  rain: "splash", // a splashy double bounce, then a small rainbow over the cloud
  storm: "zap", // a lightning zap throws you higher in a crackle of sparks
  snow: "flurry", // a puff of snow, then a slow floaty fall
  fog: "mist", // into the mist: you're see-through for a moment
  windy: "gust", // a gust blows you sideways (never out over the world's edge)
};
export const RAINBOW_AFTER = new Set(["clear", "partly", "hot"]);
/** What a quirk is called when it first happens (one toast each). */
export const QUIRK_WORDS = {
  sunbeam: "☀️ Sunbeam boost! Sunny clouds throw you up and ahead",
  thermal: "🔆 A warm thermal holds you at the top: hot clouds hang you in the air",
  cloudlets: "⛅ Cloudlets! Partly cloudy skies puff little clouds after you",
  pillow: "☁️ A gray pillow: overcast clouds give back the whole fall",
  sprinkle: "🌦️ A sprinkle and a hop: drizzle clouds bounce you twice, gently",
  splash: "💦 Splash! Rain clouds give a double bounce and a rainbow",
  zap: "⚡ Zapped! Storm clouds throw you higher",
  flurry: "❄️ A puff of snow: snow clouds let you float down slowly",
  mist: "🌫️ Into the mist: fog clouds make you see-through for a moment",
  gust: "🌬️ Whoosh! Windy clouds blow you sideways",
  rainbow: "🌈 After the rain, bounces leave a rainbow behind you",
};
/** The quirk for a bounce in weather `w` ({ type, after }). */
export function quirkOf(w) {
  if (!w) return null;
  if (w.after === "rain" && RAINBOW_AFTER.has(w.type)) return "rainbow";
  return QUIRK[w.type] ?? null;
}

// --- the real weather -----------------------------------------------------------------------------------------------
/** m/s: a wind this strong (with nothing falling) is "windy". */
export const WINDY = 9;
/** °C: a clear sky this warm is "hot". */
export const HOT = 29;

/**
 * MET Norway's Locationforecast symbol_code (like "lightrainshowers_day", "heavyrainandthunder", "fog") and the hour's
 * numbers (wind m/s, temp °C, precip mm in the next hour, cloud %) → { type, k } (k: how strong, 0..1, for rain and snow
 * how hard it falls). Unknown codes go by the cloud cover.
 */
export function typeOfMet(symbol, { wind = 0, temp = 15, precip = 0, cloud = null } = {}) {
  const s = String(symbol ?? "").toLowerCase().replace(/_(day|night|polartwilight)$/, "");
  const light = s.startsWith("light"), heavy = s.startsWith("heavy");
  const p = Math.max(0, Number(precip) || 0);
  const k = heavy ? 1 : light ? 0.45 : Math.max(0.55, Math.min(0.9, 0.5 + p / 5));
  if (s.includes("thunder")) return { type: "storm", k: Math.max(0.7, k) };
  if (s.includes("snow") || s.includes("sleet")) return { type: "snow", k };
  if (s.includes("rain")) return light && p < 0.6 ? { type: "drizzle", k: 0.5 } : { type: "rain", k };
  if (s === "fog") return { type: "fog", k: 1 };
  if (wind >= WINDY) return { type: "windy", k: Math.min(1, 0.5 + (wind - WINDY) / 10) };
  if (s === "clearsky" || s === "fair") return { type: temp >= HOT ? "hot" : "clear", k: 1 };
  if (s === "partlycloudy") return { type: "partly", k: 1 };
  if (s === "cloudy") return { type: "overcast", k: 1 };
  const c = Number(cloud);
  if (!Number.isFinite(c)) return { type: "clear", k: 1 };
  return { type: c < 20 ? (temp >= HOT ? "hot" : "clear") : c < 70 ? "partly" : "overcast", k: 1 };
}

/** Whether a kind is one that falls (for "after the rain"). */
export const WET = new Set(["drizzle", "rain", "storm"]);
/** ms: a rainbow follows rain this long after it stops. */
export const RAINBOW_MS = 45 * 60_000;

// --- privacy: the coarse cell ---------------------------------------------------------------------------------------
/** Degrees of latitude per cell (~22 km); a cell's width in longitude grows toward the poles to stay about as wide. */
export const CELL_DEG = 0.2;
/**
 * A place rounded to its cell's centre: { lat, lon, key }. Every spot in a cell (about 22 km by 22 km) gives the same
 * answer, so nothing finer than that is ever looked up, cached or sent anywhere. null for a place that isn't one.
 */
export function cellOf(lat, lon) {
  const num = (v) => typeof v === "number" || (typeof v === "string" && v.trim() !== "");
  if (!num(lat) || !num(lon)) return null;
  lat = Number(lat);
  lon = Number(lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const row = Math.min(Math.round(180 / CELL_DEG) - 1, Math.floor((lat + 90) / CELL_DEG));
  const cLat = -90 + (row + 0.5) * CELL_DEG;
  const step = Math.min(180, CELL_DEG / Math.max(0.05, Math.cos((cLat * Math.PI) / 180)));
  const cols = Math.max(1, Math.round(360 / step));
  const w = 360 / cols;
  const col = Math.min(cols - 1, Math.floor((((lon + 180) % 360) + 360) % 360 / w));
  const cLon = -180 + (col + 0.5) * w;
  const r2 = (v) => Math.round(v * 100) / 100;
  return { lat: r2(cLat), lon: r2(cLon), key: `${row}:${col}` };
}

// --- the game's own weather -----------------------------------------------------------------------------------------
/** The game's own cycle: a new kind every SLOT of UTC time, drawn with these weights (the same for every player). */
export const CYCLE = { slot: 40 * 60_000, weights: { clear: 26, partly: 22, overcast: 11, drizzle: 7, rain: 8, storm: 5, snow: 6, fog: 5, windy: 7, hot: 3 } };
function hash(k, salt) {
  let h = (Math.imul(k | 0, 0x9e3779b1) ^ Math.imul(salt + 0x632be5ab, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** The game's own weather at UTC ms: { type, k, after, until (ms) }. */
export function cycleAt(ms) {
  const slot = Math.floor(ms / CYCLE.slot);
  const pick = (i) => {
    const W = CYCLE.weights;
    let total = 0;
    for (const t of TYPES) total += W[t];
    let r = hash(i, 7) * total;
    for (const t of TYPES) if ((r -= W[t]) < 0) return t;
    return "clear";
  };
  const type = pick(slot), prev = pick(slot - 1);
  return { type, k: 0.55 + 0.45 * hash(slot, 9), after: WET.has(prev) && RAINBOW_AFTER.has(type) ? "rain" : null, until: (slot + 1) * CYCLE.slot };
}

// --- a quirk's safe numbers (quirks.js; pure so tests can check them) -------------------------------------------------
/** How high (m over the top it left) a bounce at v m/s climbs under g. */
const apexOf = (v, g) => (v * v) / (2 * g);
/**
 * The bounce speed after a quirk that adds to it (zap, sunbeam, pillow), never over the cloud's own max (the server lets a
 * bounce climb only as high as `max` takes you: game/meta/clouds.mjs) nor higher than `room` m.
 */
export function boosted(v, add, mul, B, room = Infinity, g = 26) {
  const cap = Math.min(B.max, Math.sqrt(2 * g * Math.max(1, room)));
  return Math.max(Math.min(v, cap), Math.min(cap, v * mul + add));
}
/**
 * A second kick of dv m/s up, at height h (m over the top) going up at u m/s: never taking you higher than the highest
 * bounce (or `room`) would. Returns the new speed up.
 */
export function secondKick(u, dv, h, B, room = Infinity, g = 26) {
  const top = Math.min(apexOf(B.max, g), room) - h;
  if (top <= 0) return u;
  return Math.max(u, Math.min(u + dv, Math.sqrt(2 * g * top)));
}
/**
 * A gust's way (unit xz): the wind's own `to` way, turned so it never carries you outward once you're past `safe` m from
 * the world's centre (cx, cz).
 */
export function gustWay(toX, toZ, x, z, cx, cz, safe) {
  let l = Math.hypot(toX, toZ) || 1;
  let gx = toX / l, gz = toZ / l;
  const rx = x - cx, rz = z - cz, r = Math.hypot(rx, rz);
  if (r > safe && r > 1e-6) {
    const ux = rx / r, uz = rz / r, out = gx * ux + gz * uz;
    if (out > 0) {
      gx -= 2 * out * ux;
      gz -= 2 * out * uz;
      l = Math.hypot(gx, gz) || 1;
      gx /= l;
      gz /= l;
    }
  }
  return [gx, gz];
}
