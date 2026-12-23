/**
 * Sendy Universe: each player's weather, from the real weather where they play (UNIVERSE.md §4 "Weather";
 * public/js/meta/weather/kinds.js has the kinds and the maths, weather/index.js draws it).
 *
 *   POST /api/rh/meta/weather  { zone?, near? }  →  { ok: true, w: { type, k, after, wind, windFrom, temp, src, ttl } }
 *                                                    or { ok: false, why } (the page plays the game's own cycle)
 *
 * Private by design (PRIVACY.md §2 "Weather"):
 * - Only a coarse place is ever used, rounded to its ~22 km cell (kinds.js cellOf) before it is looked at again:
 *   1. `near`, only when the player switched on "Use this device's location" (the page rounds it to its cell before
 *      sending it, in the body, never a URL; the server rounds it again);
 *   2. else Cloudflare's own visitor location (CF-IPLatitude / CF-IPLongitude, read from the tunnel only, as
 *      util.clientIp believes CF-Connecting-IP): the IP itself is never looked up here and never leaves this machine;
 *   3. else the time zone's main city (`zone`, the page's own time zone name; sun.js's table);
 *   4. else nothing: { ok: false }.
 * - The weather is fetched by the server, never the browser, from MET Norway's keyless Locationforecast (CC BY 4.0,
 *   https://api.met.no), with the cell's centre (2 decimals) and an honest user agent, never an IP or anything about
 *   the player. Answers are kept in memory per cell for WEATHER.ttlMs (12 min), and a cell's last wet hour for the
 *   rainbow; nothing is written to disk or logged (the log says counts, never a place).
 * - A failure (MET down, slow, over budget) answers { ok: false } and the page falls back to the game's own cycle.
 */
import { MIN, ipTag, readBody, sendJson, trustsCloudflare } from "../sendrh/util.mjs";
import { cellOf, RAINBOW_AFTER, RAINBOW_MS, typeOfMet, WET } from "../public/js/meta/weather/kinds.js";
import { placeForZone } from "../public/js/meta/sun.js";

export const WEATHER = {
  ttlMs: 12 * MIN, // a cell's weather is looked up again after this
  failMs: 3 * MIN, // a cell whose lookup failed is not asked again for this long
  cells: 5000, // cells kept in memory at most (the oldest go first)
  upstreamPerMin: 60, // lookups to MET Norway a minute at most, for everyone (their limit is far higher)
  askPerMin: 12, // asks a minute from one visitor
  timeoutMs: 12_000, // (a busy machine and MET Norway together can take several seconds)
};
export const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
// honest about what is calling (MET Norway asks for a way to reach the app), without naming the person who runs it
export const WEATHER_UA = "SendyGG/1.0 (+https://sendy.gg)";
export const WEATHER_PATH = "/api/rh/meta/weather";
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** Cloudflare's visitor location ({ lat, lon }), believed only from the tunnel on this machine; null otherwise. */
export function edgePlace(req, env = process.env) {
  if (!LOOPBACK.has(String(req?.socket?.remoteAddress ?? "")) || !trustsCloudflare(env)) return null;
  const lat = Number(req.headers?.["cf-iplatitude"]), lon = Number(req.headers?.["cf-iplongitude"]);
  if (!req.headers?.["cf-iplatitude"] || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

/** The coarse cell to look up for this ask: { cell, src: "device" | "edge" | "zone" } or null. */
export function cellFor(req, body, env = process.env) {
  const near = body?.near;
  if (near && typeof near === "object") {
    const c = cellOf(near.lat, near.lon);
    if (c) return { cell: c, src: "device" };
  }
  const e = edgePlace(req, env);
  const ce = e && cellOf(e.lat, e.lon);
  if (ce) return { cell: ce, src: "edge" };
  const zone = typeof body?.zone === "string" && body.zone.length <= 64 && /^[A-Za-z0-9_+\-/]+$/.test(body.zone) ? body.zone : "";
  const z = zone ? placeForZone(zone) : null;
  const cz = z?.from === "zone" ? cellOf(z.lat, z.lon) : null;
  return cz ? { cell: cz, src: "zone" } : null;
}

/** The hour now from MET Norway's compact answer: { type, k, wind (m/s), windFrom (°), temp (°C), cloud (%) } or null. */
export function readMet(doc, now = Date.now()) {
  const series = doc?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) return null;
  // the step covering now (the first is the current hour; a stale answer's later ones)
  let step = series[0];
  for (const s of series) {
    const t = Date.parse(s?.time ?? "");
    if (Number.isFinite(t) && t <= now) step = s;
    else break;
  }
  const d = step?.data?.instant?.details ?? {};
  const next = step?.data?.next_1_hours ?? step?.data?.next_6_hours;
  const symbol = next?.summary?.symbol_code;
  if (!symbol && !Number.isFinite(d.cloud_area_fraction)) return null;
  const wind = Number(d.wind_speed) || 0, temp = Number.isFinite(d.air_temperature) ? d.air_temperature : 15;
  const precip = Number(next?.details?.precipitation_amount) || 0;
  const { type, k } = typeOfMet(symbol, { wind, temp, precip, cloud: d.cloud_area_fraction });
  return { type, k: Math.round(k * 100) / 100, wind: Math.round(wind * 2) / 2, windFrom: Number.isFinite(d.wind_from_direction) ? Math.round(d.wind_from_direction / 10) * 10 % 360 : null, temp: Math.round(temp), cloud: Number.isFinite(d.cloud_area_fraction) ? Math.round(d.cloud_area_fraction) : null };
}

/**
 * @param o.fetch    the fetch to use (tests pass a stub; nothing else in the server reaches MET Norway)
 * @param o.enabled  false (WEATHER=off): every ask answers { ok: false, why: "off" }
 */
export function createWeather({ fetch: get = globalThis.fetch, clock = Date.now, log = () => {}, env = process.env, enabled = (env.WEATHER ?? "on") !== "off" } = {}) {
  const cells = new Map(); // cell key -> { at, w | null, wetAt, pending }
  const asks = new Map(); // visitor tag -> { n, until }
  let budget = { n: 0, until: 0 };
  const stat = { asks: 0, hits: 0, lookups: 0, fails: 0, refused: 0, src: { device: 0, edge: 0, zone: 0, none: 0 } };

  function keep(key, rec) {
    cells.delete(key);
    cells.set(key, rec);
    while (cells.size > WEATHER.cells) cells.delete(cells.keys().next().value);
  }
  async function lookup(cell) {
    const t = clock();
    if (t > budget.until) budget = { n: 0, until: t + MIN };
    if (budget.n >= WEATHER.upstreamPerMin) return { busy: true };
    budget.n++;
    stat.lookups++;
    const url = `${MET_URL}?lat=${cell.lat.toFixed(2)}&lon=${cell.lon.toFixed(2)}`;
    const res = await get(url, { headers: { "user-agent": WEATHER_UA, accept: "application/json" }, signal: AbortSignal.timeout(WEATHER.timeoutMs) });
    if (!res.ok) throw new Error(`MET Norway answered ${res.status}`);
    const w = readMet(await res.json(), clock());
    if (!w) throw new Error("MET Norway's answer had no hour in it");
    return { w };
  }
  /** The weather in `cell` now ({ type, k, after, … }) or null (failed, or over budget). */
  async function weatherIn(cell) {
    const t = clock();
    let rec = cells.get(cell.key);
    if (rec?.pending) return rec.pending;
    if (rec && t - rec.at < (rec.w ? WEATHER.ttlMs : WEATHER.failMs)) {
      stat.hits++;
      return rec.w ? withAfter(rec, t) : null;
    }
    const wetAt = rec?.wetAt ?? 0;
    const pending = lookup(cell)
      .then(({ w, busy }) => {
        if (busy) {
          stat.refused++;
          if (rec) keep(cell.key, { ...rec, pending: null });
          else cells.delete(cell.key);
          return rec?.w ? withAfter(rec, clock()) : null;
        }
        const now = clock();
        const next = { at: now, w, wetAt: WET.has(w.type) ? now : wetAt, pending: null };
        keep(cell.key, next);
        return withAfter(next, now);
      })
      .catch((e) => {
        stat.fails++;
        log(`weather: a lookup failed (${String(e?.message ?? e).slice(0, 80)})`);
        keep(cell.key, { at: clock(), w: null, wetAt, pending: null });
        return null;
      });
    keep(cell.key, { ...(rec ?? { at: 0, w: null, wetAt }), pending });
    return pending;
  }
  // after rain: a bright sky within RAINBOW_MS of the cell's last wet hour
  const withAfter = (rec, t) => ({ ...rec.w, after: rec.wetAt && t - rec.wetAt < RAINBOW_MS && RAINBOW_AFTER.has(rec.w.type) ? "rain" : null });

  return {
    weatherIn,
    /** POST /api/rh/meta/weather; answers false for any other path. */
    async route(req, res, url) {
      if (url.pathname !== WEATHER_PATH) return false;
      if (req.method !== "POST") return sendJson(res, 405, { error: "POST it" }), true;
      const body = await readBody(req, 512);
      stat.asks++;
      if (!enabled) return sendJson(res, 200, { ok: false, why: "off" }), true;
      const t = clock(), who = ipTag(req, env);
      let a = asks.get(who);
      if (!a || a.until <= t) asks.set(who, (a = { n: 0, until: t + MIN }));
      if (asks.size > 20000) for (const [k, v] of asks) if (v.until <= t) asks.delete(k);
      if (++a.n > WEATHER.askPerMin) return sendJson(res, 429, { ok: false, why: "slow down" }), true;
      const at = cellFor(req, body, env);
      if (!at) {
        stat.src.none++;
        return sendJson(res, 200, { ok: false, why: "no place" }), true;
      }
      stat.src[at.src]++;
      const w = await weatherIn(at.cell);
      if (!w) return sendJson(res, 200, { ok: false, why: "no weather" }), true;
      return sendJson(res, 200, { ok: true, w: { ...w, src: at.src, ttl: WEATHER.ttlMs } }), true;
    },
    stats: () => ({ ...stat, src: { ...stat.src }, cells: cells.size }),
  };
}
