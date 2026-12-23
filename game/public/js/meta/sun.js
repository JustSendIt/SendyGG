// The real sun over Sendy's Universe (pure maths: no three.js, no DOM; node tests import it).
//
// Each player's sky follows their own local clock: the sun's position comes from the
// date and time on their device and a place on Earth. The place is a reasonable guess
// from the device's time zone (its main city: America/New_York → New York), else the
// zone's UTC offset (longitude = offset × 15°, latitude 40° north, or 30° south for a
// southern zone), never asked for and never sent anywhere. From the place and the
// time the low-precision solar position (the Astronomical Almanac's, good to about
// 0.01° in this century) gives the sun's altitude and azimuth; sunrise and sunset are
// when its centre crosses −0.833° (refraction and the sun's radius), so they match
// the times a weather app shows for that city to within a minute or two, through the
// seasons, with daylight saving time and solar noon away from 12:00 as they really
// are. The same model gives the local sidereal time, which turns the night's stars.
//
// The world's compass (UNIVERSE.md §4): the sun sets at the equinox where the old
// synthwave sun always sat (24° west of −z, between the ID Office and the Power
// Tower from the Launchpad), so that direction is west; east is opposite; north is
// +x-ish. In world terms: W = (−sin 0.42, −cos 0.42), N = (cos 0.42, −sin 0.42).
import { smooth } from "../helpers.js";

const RAD = Math.PI / 180;
const A0 = 0.42;
/** The world's compass as (x, z) unit vectors on the ground. */
export const COMPASS = {
  W: [-Math.sin(A0), -Math.cos(A0)],
  E: [Math.sin(A0), Math.cos(A0)],
  N: [Math.cos(A0), -Math.sin(A0)],
  S: [-Math.cos(A0), Math.sin(A0)],
};

/**
 * The sun at time `ms` (epoch milliseconds) seen from latitude `lat`, longitude `lon` (degrees, east +).
 * → { alt, az, dec, lst } in radians (az from north, clockwise; lst the local sidereal angle).
 */
export function solarPosition(ms, lat, lon) {
  const n = ms / 86_400_000 + 2440587.5 - 2451545.0; // days from J2000.0
  const L = (280.46 + 0.9856474 * n) * RAD; // mean longitude
  const g = (357.528 + 0.9856003 * n) * RAD; // mean anomaly
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24) * 15 * RAD;
  const lst = gmst + lon * RAD;
  const H = lst - ra;
  const phi = lat * RAD;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { alt, az: (az + 2 * Math.PI) % (2 * Math.PI), dec, lst: ((lst % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) };
}

/** The sun's direction in the world (y up) from altitude and azimuth: out = [x, y, z] (a unit vector). */
export function sunVector(alt, az, out = [0, 0, 0]) {
  const c = Math.cos(alt), N = COMPASS.N, E = COMPASS.E;
  const hx = N[0] * Math.cos(az) + E[0] * Math.sin(az), hz = N[1] * Math.cos(az) + E[1] * Math.sin(az);
  out[0] = hx * c;
  out[1] = Math.sin(alt);
  out[2] = hz * c;
  return out;
}

const HORIZON = -0.833 * RAD;
/**
 * Sunrise, solar noon and sunset for the local day that contains `ms`, as epoch milliseconds (null when the sun
 * doesn't cross the horizon that day: polar night or midnight sun). `dayStart` is that local day's midnight (ms).
 */
export function sunTimes(dayStart, lat, lon) {
  const alt = (t) => solarPosition(t, lat, lon).alt - HORIZON;
  const STEP = 10 * 60_000;
  let rise = null, set = null, noon = dayStart, best = -Infinity;
  let prevT = dayStart, prev = alt(prevT);
  for (let t = dayStart + STEP; t <= dayStart + 86_400_000; t += STEP) {
    const v = alt(t);
    if (v > best) (best = v), (noon = t);
    if (prev < 0 && v >= 0 && rise == null) rise = bisect(alt, prevT, t);
    if (prev >= 0 && v < 0) set = bisect(alt, prevT, t);
    prevT = t;
    prev = v;
  }
  // the highest point to the minute
  for (let k = 0, lo = noon - STEP, hi = noon + STEP; k < 30; k++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (alt(a) < alt(b)) lo = a;
    else hi = b;
    noon = (lo + hi) / 2;
  }
  return { rise, noon: Math.round(noon), set };
}
function bisect(f, a, b) {
  let fa = f(a);
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2, fm = f(m);
    if (fa < 0 === fm < 0) (a = m), (fa = fm);
    else b = m;
  }
  return Math.round((a + b) / 2);
}

// --- a place on Earth from the device's time zone --------------------------------------------------
// The main city of the zones most players are in: [lat, lon]. A zone not here falls back to its UTC offset.
const ZONES = {
  "America/New_York": [40.71, -74.01], "America/Detroit": [42.33, -83.05], "America/Toronto": [43.65, -79.38], "America/Montreal": [45.5, -73.57],
  "America/Chicago": [41.88, -87.63], "America/Winnipeg": [49.9, -97.14], "America/Mexico_City": [19.43, -99.13], "America/Monterrey": [25.69, -100.32],
  "America/Denver": [39.74, -104.99], "America/Edmonton": [53.55, -113.49], "America/Phoenix": [33.45, -112.07], "America/Boise": [43.62, -116.2],
  "America/Los_Angeles": [34.05, -118.24], "America/Vancouver": [49.28, -123.12], "America/Tijuana": [32.51, -117.04], "America/Anchorage": [61.22, -149.9],
  "Pacific/Honolulu": [21.31, -157.86], "America/Halifax": [44.65, -63.58], "America/St_Johns": [47.56, -52.71], "America/Puerto_Rico": [18.47, -66.11],
  "America/Indiana/Indianapolis": [39.77, -86.16], "America/Kentucky/Louisville": [38.25, -85.76],
  "America/Bogota": [4.71, -74.07], "America/Lima": [-12.05, -77.04], "America/Caracas": [10.49, -66.88], "America/Santiago": [-33.45, -70.67],
  "America/Argentina/Buenos_Aires": [-34.6, -58.38], "America/Sao_Paulo": [-23.55, -46.63], "America/Montevideo": [-34.9, -56.16], "America/Guatemala": [14.63, -90.51],
  "America/Panama": [8.98, -79.52], "America/Havana": [23.11, -82.37], "America/Jamaica": [18.0, -76.79], "America/Santo_Domingo": [18.49, -69.93],
  "Europe/London": [51.51, -0.13], "Europe/Dublin": [53.35, -6.26], "Europe/Lisbon": [38.72, -9.14], "Europe/Madrid": [40.42, -3.7],
  "Europe/Paris": [48.86, 2.35], "Europe/Brussels": [50.85, 4.35], "Europe/Amsterdam": [52.37, 4.9], "Europe/Berlin": [52.52, 13.4],
  "Europe/Zurich": [47.38, 8.54], "Europe/Rome": [41.9, 12.5], "Europe/Vienna": [48.21, 16.37], "Europe/Prague": [50.08, 14.44],
  "Europe/Warsaw": [52.23, 21.01], "Europe/Stockholm": [59.33, 18.07], "Europe/Oslo": [59.91, 10.75], "Europe/Copenhagen": [55.68, 12.57],
  "Europe/Helsinki": [60.17, 24.94], "Europe/Athens": [37.98, 23.73], "Europe/Bucharest": [44.43, 26.1], "Europe/Kyiv": [50.45, 30.52], "Europe/Kiev": [50.45, 30.52],
  "Europe/Istanbul": [41.01, 28.98], "Europe/Moscow": [55.76, 37.62], "Europe/Budapest": [47.5, 19.04], "Europe/Belgrade": [44.79, 20.45],
  "Africa/Lagos": [6.52, 3.38], "Africa/Cairo": [30.04, 31.24], "Africa/Johannesburg": [-26.2, 28.05], "Africa/Nairobi": [-1.29, 36.82],
  "Africa/Casablanca": [33.57, -7.59], "Africa/Accra": [5.6, -0.19], "Africa/Algiers": [36.75, 3.06], "Africa/Addis_Ababa": [9.03, 38.74],
  "Asia/Dubai": [25.2, 55.27], "Asia/Riyadh": [24.71, 46.68], "Asia/Tehran": [35.69, 51.39], "Asia/Jerusalem": [31.77, 35.21], "Asia/Karachi": [24.86, 67.0],
  "Asia/Kolkata": [19.08, 72.88], "Asia/Calcutta": [19.08, 72.88], "Asia/Dhaka": [23.81, 90.41], "Asia/Kathmandu": [27.72, 85.32], "Asia/Bangkok": [13.76, 100.5],
  "Asia/Jakarta": [-6.21, 106.85], "Asia/Ho_Chi_Minh": [10.82, 106.63], "Asia/Singapore": [1.35, 103.82], "Asia/Kuala_Lumpur": [3.14, 101.69],
  "Asia/Manila": [14.6, 120.98], "Asia/Hong_Kong": [22.32, 114.17], "Asia/Shanghai": [31.23, 121.47], "Asia/Taipei": [25.03, 121.57],
  "Asia/Seoul": [37.57, 126.98], "Asia/Tokyo": [35.68, 139.69], "Asia/Almaty": [43.24, 76.89], "Asia/Tashkent": [41.3, 69.24],
  "Australia/Perth": [-31.95, 115.86], "Australia/Adelaide": [-34.93, 138.6], "Australia/Darwin": [-12.46, 130.84], "Australia/Brisbane": [-27.47, 153.03],
  "Australia/Sydney": [-33.87, 151.21], "Australia/Melbourne": [-37.81, 144.96], "Australia/Hobart": [-42.88, 147.33], "Pacific/Auckland": [-36.85, 174.76],
  "Pacific/Fiji": [-18.14, 178.44], "Atlantic/Reykjavik": [64.15, -21.94], "UTC": [51.48, 0], "Etc/UTC": [51.48, 0],
};
const SOUTH = /^(Australia|Antarctica)\/|^America\/(Argentina|Sao_Paulo|Santiago|Montevideo|Asuncion|La_Paz|Lima)|^Africa\/(Johannesburg|Maputo|Harare|Lusaka|Windhoek|Gaborone)|^Pacific\/(Auckland|Fiji|Tongatapu|Noumea)/;

/**
 * A place for a time zone: { lat, lon, from: "zone" | "offset" }. `stdOffsetMin` is the zone's standard (winter)
 * offset from UTC in minutes, east positive (for the fallback).
 */
export function placeForZone(zone, stdOffsetMin = 0) {
  const p = ZONES[zone];
  if (p) return { lat: p[0], lon: p[1], from: "zone" };
  return { lat: SOUTH.test(zone ?? "") ? -30 : 40, lon: Math.max(-180, Math.min(180, (stdOffsetMin / 60) * 15)), from: "offset" };
}

/** The device's own place (from its time zone) and its standard UTC offset, read once. */
export function devicePlace() {
  let zone = "";
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {}
  const y = new Date().getFullYear();
  // getTimezoneOffset is minutes west of UTC; the standard one is the smaller eastward offset of January and July
  const std = -Math.max(new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset());
  return { zone, ...placeForZone(zone, std) };
}

/** The local midnight (epoch ms) of the day `ms` falls in, on this device's clock. */
export function localMidnight(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * How the sky looks for a sun at altitude `alt` (radians): day 0..1 (full daylight above ~12°), twilight 0..1
 * (strongest with the sun on the horizon), night 0..1 (full once it's 12° under).
 */
export function lightOf(alt, out = {}) {
  const a = alt / RAD;
  out.day = smooth(-3, 12, a);
  out.night = 1 - smooth(-14, -3, a);
  out.twilight = smooth(-14, -4, a) * (1 - smooth(4, 16, a));
  out.deg = a;
  return out;
}
