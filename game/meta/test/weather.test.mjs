// Sendy Universe's local weather (public/js/meta/weather/kinds.js, game/meta/weather.mjs): the real weather's codes
// turned into the game's kinds, the coarse cell a place is rounded to (privacy), the server's lookup (only a cell's
// centre leaves, cached, nothing about the player in it), the fallback to the game's own cycle, and every kind's
// bounce quirk, each one kept under the highest bounce the server lets through.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { apexOf, bounceSpeed } from "../../public/js/meta/cloudsky.js";
import { CELL_DEG, CYCLE, LOOK, QUIRK, QUIRK_WORDS, TYPES, boosted, cellOf, cycleAt, gustWay, quirkOf, secondKick, typeOfMet } from "../../public/js/meta/weather/kinds.js";
import { MET_URL, WEATHER, WEATHER_PATH, WEATHER_UA, cellFor, createWeather, readMet } from "../weather.mjs";
import { ZONE_ABOVE } from "../clouds.mjs";
import { loadSky } from "../rings.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const B = SKY.doc.clouds.bounce;
const G = 26;
const KM = 111.32; // km a degree of latitude

test("every kind of weather has a look, a quirk and its words", () => {
  assert.equal(TYPES.length, 10);
  for (const t of TYPES) {
    assert.ok(LOOK[t], t);
    for (const k of ["cover", "dark", "rain", "snow", "fog", "wind", "chop", "bolts", "warm"]) assert.ok(Number.isFinite(LOOK[t][k]), `${t}.${k}`);
    assert.ok(QUIRK[t], `${t} has a quirk`);
    assert.ok(QUIRK_WORDS[QUIRK[t]], `${t}'s quirk has words`);
    assert.equal(quirkOf({ type: t }), QUIRK[t]);
  }
  // each kind its own quirk
  assert.equal(new Set(TYPES.map((t) => QUIRK[t])).size, TYPES.length);
  // after rain, the bright kinds leave a rainbow; a wet one keeps its own
  assert.equal(quirkOf({ type: "clear", after: "rain" }), "rainbow");
  assert.equal(quirkOf({ type: "partly", after: "rain" }), "rainbow");
  assert.equal(quirkOf({ type: "storm", after: "rain" }), "zap");
  assert.ok(QUIRK_WORDS.rainbow);
  assert.equal(quirkOf(null), null);
});

test("MET Norway's codes become the game's kinds", () => {
  const cases = [
    ["clearsky_day", {}, "clear"],
    ["clearsky_night", { temp: 31 }, "hot"],
    ["fair_day", { temp: 18 }, "clear"],
    ["partlycloudy_day", {}, "partly"],
    ["cloudy", {}, "overcast"],
    ["lightrain", { precip: 0.2 }, "drizzle"],
    ["lightrainshowers_day", { precip: 0.3 }, "drizzle"],
    ["lightrain", { precip: 1.2 }, "rain"],
    ["rain", { precip: 2 }, "rain"],
    ["heavyrainshowers_night", { precip: 6 }, "rain"],
    ["rainandthunder", {}, "storm"],
    ["heavyrainshowersandthunder_day", {}, "storm"],
    ["lightssnowshowersandthunder_day", {}, "storm"],
    ["snow", {}, "snow"],
    ["heavysleet", {}, "snow"],
    ["lightsnowshowers_polartwilight", {}, "snow"],
    ["fog", {}, "fog"],
    ["cloudy", { wind: 14 }, "windy"],
    ["fair_day", { wind: 9.5 }, "windy"],
    ["rain", { wind: 20, precip: 2 }, "rain"], // (something falling wins over the wind)
    ["", { cloud: 10 }, "clear"],
    ["", { cloud: 50 }, "partly"],
    ["", { cloud: 95 }, "overcast"],
    [undefined, {}, "clear"],
  ];
  for (const [sym, o, want] of cases) assert.equal(typeOfMet(sym, o).type, want, `${sym} ${JSON.stringify(o)}`);
  for (const [sym, o] of cases) {
    const k = typeOfMet(sym, o).k;
    assert.ok(k > 0 && k <= 1, `${sym}: k ${k}`);
  }
  assert.ok(typeOfMet("heavyrain", { precip: 8 }).k > typeOfMet("lightrain", { precip: 1 }).k);
});

test("readMet takes the hour now out of a Locationforecast answer", () => {
  const now = Date.parse("2026-12-04T15:20:00Z");
  const doc = {
    properties: {
      timeseries: [
        { time: "2026-12-04T15:00:00Z", data: { instant: { details: { air_temperature: 4.3, cloud_area_fraction: 98, wind_speed: 6.2, wind_from_direction: 247 } }, next_1_hours: { summary: { symbol_code: "rain" }, details: { precipitation_amount: 1.8 } } } },
        { time: "2026-12-04T16:00:00Z", data: { instant: { details: { air_temperature: 3 } }, next_1_hours: { summary: { symbol_code: "snow" } } } },
      ],
    },
  };
  assert.deepEqual(readMet(doc, now), { type: "rain", k: 0.86, wind: 6, windFrom: 250, temp: 4, cloud: 98 });
  assert.equal(readMet(doc, Date.parse("2026-12-04T16:30:00Z")).type, "snow");
  assert.equal(readMet({}, now), null);
  assert.equal(readMet({ properties: { timeseries: [{ time: "x", data: {} }] } }, now), null);
});

test("privacy: a place is rounded to a ~22 km cell, and only the cell's centre is ever used", () => {
  assert.equal(CELL_DEG, 0.2);
  for (const lat of [-80, -45, -12.3, 0, 1.35, 23.5, 40.71, 51.5, 59.9, 64.1, 80]) {
    for (const lon of [-179.9, -122.4, -74, -0.13, 0, 13.4, 103.8, 151.2, 179.9]) {
      const c = cellOf(lat, lon);
      assert.ok(c, `${lat},${lon}`);
      // two decimals at most: nothing finer leaves
      assert.ok(Number.isInteger(Math.round(c.lat * 100)) && Math.abs(c.lat * 100 - Math.round(c.lat * 100)) < 1e-6);
      assert.ok(Math.abs(c.lon * 100 - Math.round(c.lon * 100)) < 1e-6);
      // the centre is within the cell's half-diagonal (≤ 16 km), and it moved a point by more than nothing for most
      const dy = (c.lat - lat) * KM, dx = (((c.lon - lon + 540) % 360) - 180) * KM * Math.cos((lat * Math.PI) / 180);
      assert.ok(Math.hypot(dx, dy) <= 16.5, `${lat},${lon} → ${c.lat},${c.lon}: ${Math.hypot(dx, dy).toFixed(1)} km`);
      // every spot nearby in the same cell gives the very same answer
      const again = cellOf(c.lat + 0.03, c.lon + 0.02);
      assert.equal(again.key, c.key);
      assert.deepEqual([again.lat, again.lon], [c.lat, c.lon]);
    }
  }
  // the cells are 10–25 km across wherever people live
  for (const lat of [0, 30, 50, 65, 75]) {
    const a = cellOf(lat, 10);
    let lon = 10;
    while (cellOf(lat, lon).key === a.key) lon += 0.01;
    let b = 10;
    while (cellOf(lat, b).key === a.key) b -= 0.01;
    const wide = (lon - b) * KM * Math.cos((a.lat * Math.PI) / 180);
    assert.ok(wide >= 10 && wide <= 25, `at ${lat}°: ${wide.toFixed(1)} km wide`);
  }
  for (const bad of [[NaN, 0], [0, Infinity], [91, 0], [0, 181], ["x", 2], [null, null]]) assert.equal(cellOf(...bad), null);
});

// --- the server's half ----------------------------------------------------------------------------------------------
const metDoc = (symbol, { wind = 3, temp = 12, precip = 0, cloud = 40, from = 200 } = {}) => ({
  properties: { timeseries: [{ time: new Date(Date.UTC(2026, 11, 4, 12)).toISOString(), data: { instant: { details: { air_temperature: temp, cloud_area_fraction: cloud, wind_speed: wind, wind_from_direction: from } }, next_1_hours: { summary: { symbol_code: symbol }, details: { precipitation_amount: precip } } } }] },
});
function stubFetch(answer) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const a = typeof answer === "function" ? answer(url, calls.length) : answer;
    if (a instanceof Error) throw a;
    return { ok: a.status ? a.status < 400 : true, status: a.status ?? 200, json: async () => a.doc };
  };
  fn.calls = calls;
  return fn;
}
function req({ body = {}, headers = {}, peer = "127.0.0.1", method = "POST" } = {}) {
  const buf = Buffer.from(JSON.stringify(body));
  return { method, url: WEATHER_PATH, headers: { "content-type": "application/json", ...headers }, socket: { remoteAddress: peer }, async *[Symbol.asyncIterator]() { yield buf; } };
}
function res() {
  const r = { status: 0, body: null, headersSent: false, writeHead(s) { r.status = s; r.headersSent = true; return r; }, end(b) { r.body = JSON.parse(b); } };
  return r;
}
const URL0 = new URL(`http://x${WEATHER_PATH}`);
const PUBLIC = { PUBLIC_ORIGIN: "https://sendy.gg" }; // (public mode: the tunnel's headers are believed from loopback)
async function ask(W, o, env = PUBLIC) {
  const r = res();
  assert.equal(await W.route(req(o), r, URL0), true);
  return r;
}

test("the server picks the coarse place: the device's (when sent), else Cloudflare's, else the time zone's, else none", () => {
  const edge = { "cf-iplatitude": "40.7357", "cf-iplongitude": "-73.9910" };
  assert.deepEqual(cellFor(req({ body: { near: { lat: 48.858, lon: 2.294 }, zone: "Asia/Tokyo" }, headers: edge }), { near: { lat: 48.858, lon: 2.294 }, zone: "Asia/Tokyo" }, PUBLIC).src, "device");
  const e = cellFor(req({ headers: edge }), { zone: "Asia/Tokyo" }, PUBLIC);
  assert.equal(e.src, "edge");
  assert.deepEqual([e.cell.lat, e.cell.lon], [cellOf(40.7357, -73.991).lat, cellOf(40.7357, -73.991).lon]);
  // Cloudflare's headers are believed only from the tunnel on this machine, in public mode
  assert.equal(cellFor(req({ headers: edge, peer: "203.0.113.9" }), { zone: "Asia/Tokyo" }, PUBLIC).src, "zone");
  assert.equal(cellFor(req({ headers: edge }), {}, {}), null);
  assert.equal(cellFor(req({}), { zone: "Europe/Berlin" }, PUBLIC).src, "zone");
  // a zone not in the table, or anything odd, is no place (never a guess from the UTC offset)
  for (const zone of ["Mars/Olympus", "../../etc", "x".repeat(80), 42]) assert.equal(cellFor(req({}), { zone }, PUBLIC), null);
  assert.equal(cellFor(req({}), { near: { lat: "no", lon: 3 } }, PUBLIC), null);
});

test("the lookup: only the cell's centre goes to MET Norway, honestly named, cached for the cell, never anything of the player's", async () => {
  let t = Date.UTC(2026, 11, 4, 12);
  const get = stubFetch({ doc: metDoc("rain", { precip: 2 }) });
  const W = createWeather({ fetch: get, clock: () => t, env: PUBLIC });
  const headers = { "cf-iplatitude": "51.5072", "cf-iplongitude": "-0.1276", "cf-connecting-ip": "198.51.100.23", cookie: "rh_local=7", "user-agent": "Mozilla/5.0 (player)" };
  const r = await ask(W, { headers, body: { zone: "Europe/London" } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.w.type, "rain");
  assert.equal(r.body.w.src, "edge");
  assert.equal(r.body.w.ttl, WEATHER.ttlMs);
  // nothing about where in it comes back (the page doesn't need its own place)
  assert.equal(JSON.stringify(r.body).includes("51."), false);
  assert.equal(get.calls.length, 1);
  const { url, init } = get.calls[0];
  const c = cellOf(51.5072, -0.1276);
  assert.equal(url, `${MET_URL}?lat=${c.lat.toFixed(2)}&lon=${c.lon.toFixed(2)}`);
  assert.equal(init.headers["user-agent"], WEATHER_UA);
  assert.deepEqual(Object.keys(init.headers).sort(), ["accept", "user-agent"]);
  const sent = JSON.stringify(get.calls);
  for (const secret of ["198.51.100.23", "51.5072", "-0.1276", "rh_local", "Mozilla", "London"]) assert.equal(sent.includes(secret), false, secret);
  // someone else in the same cell: the cache answers
  const r2 = await ask(W, { headers: { "cf-iplatitude": "51.52", "cf-iplongitude": "-0.10" } });
  assert.equal(r2.body.w.type, "rain");
  assert.equal(get.calls.length, 1);
  // after the cache's time, asked again
  t += WEATHER.ttlMs + 1;
  await ask(W, { headers });
  assert.equal(get.calls.length, 2);
  // and two asks at once share one lookup
  t += WEATHER.ttlMs + 1;
  await Promise.all([ask(W, { headers }), ask(W, { headers })]);
  assert.equal(get.calls.length, 3);
  assert.equal(W.stats().cells, 1);
});

test("rain, then a clear sky: a rainbow for a while after", async () => {
  let t = Date.UTC(2026, 11, 4, 12);
  let sym = "rain";
  const W = createWeather({ fetch: stubFetch(() => ({ doc: metDoc(sym, { precip: 2 }) })), clock: () => t, env: PUBLIC });
  const o = { body: { zone: "Europe/Paris" } };
  assert.equal((await ask(W, o)).body.w.after, null);
  sym = "clearsky_day";
  t += WEATHER.ttlMs + 1;
  const w = (await ask(W, o)).body.w;
  assert.deepEqual([w.type, w.after], ["clear", "rain"]);
  assert.equal(quirkOf(w), "rainbow");
  t += 50 * 60_000;
  assert.equal((await ask(W, o)).body.w.after, null);
});

test("a failed or refused lookup answers ok: false, isn't retried at once, and the page has the game's own weather", async () => {
  let t = Date.UTC(2026, 11, 4, 12);
  const get = stubFetch((url, n) => (n === 1 ? new Error("getaddrinfo ENOTFOUND api.met.no") : n === 2 ? { status: 503 } : { doc: metDoc("fog") }));
  const logs = [];
  const W = createWeather({ fetch: get, clock: () => t, env: PUBLIC, log: (s) => logs.push(s) });
  const o = { body: { zone: "Asia/Tokyo" } };
  assert.deepEqual((await ask(W, o)).body, { ok: false, why: "no weather" });
  assert.deepEqual((await ask(W, o)).body, { ok: false, why: "no weather" });
  assert.equal(get.calls.length, 1); // (not asked again within failMs)
  assert.ok(logs.length && logs.every((s) => !/35\.|139\.|Tokyo/.test(s)), "the log never says where");
  t += WEATHER.failMs + 1;
  assert.equal((await ask(W, o)).body.ok, false); // the 503
  t += WEATHER.failMs + 1;
  assert.equal((await ask(W, o)).body.w.type, "fog");
  // no place at all, or the weather switched off on the server: ok false (the page's cycle plays)
  assert.deepEqual((await ask(W, { body: {} })).body, { ok: false, why: "no place" });
  const off = createWeather({ fetch: stubFetch(new Error("never")), env: { ...PUBLIC, WEATHER: "off" } });
  assert.deepEqual((await ask(off, o)).body, { ok: false, why: "off" });
  // the fallback: the game's own cycle, the same for everyone, a real kind every slot
  const now = Date.UTC(2026, 11, 4, 12, 5);
  const a = cycleAt(now);
  assert.deepEqual(a, cycleAt(now));
  assert.ok(TYPES.includes(a.type) && a.until > now && a.until - now <= CYCLE.slot);
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(cycleAt(now + i * CYCLE.slot).type);
  assert.deepEqual([...seen].sort(), [...TYPES].sort());
});

test("asks are limited per visitor, and the server's lookups per minute", async () => {
  let t = Date.UTC(2026, 11, 4, 12);
  const get = stubFetch({ doc: metDoc("cloudy") });
  const W = createWeather({ fetch: get, clock: () => t, env: PUBLIC });
  const who = { "cf-connecting-ip": "198.51.100.40" };
  for (let i = 0; i < WEATHER.askPerMin; i++) assert.equal((await ask(W, { headers: who, body: { zone: "Europe/Berlin" } })).status, 200);
  assert.equal((await ask(W, { headers: who, body: { zone: "Europe/Berlin" } })).status, 429);
  // the upstream budget: past it a new cell is refused (ok false), not fetched
  const many = createWeather({ fetch: get, clock: () => t, env: PUBLIC });
  const before = get.calls.length;
  let refused = 0;
  for (let i = 0; i < WEATHER.upstreamPerMin + 5; i++) {
    const r = await ask(many, { headers: { "cf-connecting-ip": `198.51.100.${i % 250}`, "cf-iplatitude": String(-60 + i * 0.5), "cf-iplongitude": "20" } });
    if (!r.body.ok) refused++;
  }
  assert.equal(get.calls.length - before, WEATHER.upstreamPerMin);
  assert.equal(refused, 5);
  // only POST
  const r = res();
  await W.route(req({ method: "GET" }), r, URL0);
  assert.equal(r.status, 405);
});

// --- the quirks' numbers ----------------------------------------------------------------------------------------------
/** The highest a bounce climbs over the top it left, with an optional second kick (at s, dv), integrated at 120 Hz. */
function climb(v0, kick = null) {
  let y = 0, v = v0, t = 0, top = 0;
  const dt = 1 / 120;
  while (t < 6) {
    if (kick && t >= kick.at && !kick.done) (kick.done = true), (v = secondKick(v, kick.dv, y, B));
    v -= G * dt;
    y += v * dt;
    t += dt;
    top = Math.max(top, y);
    if (v < 0 && y < 0) break;
  }
  return top;
}

test("every boost stays under the highest bounce the server lets through (game/meta/clouds.mjs)", () => {
  const limit = apexOf(B.max) + ZONE_ABOVE; // the server: a bounce climbs no higher than the cloud's top + this
  for (let fall = 0; fall <= 400; fall += 5) {
    for (const held of [false, true]) {
      const v = bounceSpeed(B, fall, held, false);
      const zap = boosted(v, 7, 1.25, B);
      const sun = boosted(v, 5, 1.05, B);
      const pillow = boosted(v, 0, 1 / B.keep, B);
      for (const [name, w] of [["zap", zap], ["sunbeam", sun], ["pillow", pillow]]) {
        assert.ok(w >= v - 1e-9, `${name} never takes away (fall ${fall})`);
        assert.ok(w <= B.max + 1e-9, `${name} ≤ max (fall ${fall})`);
        assert.ok(apexOf(w) < limit, `${name}'s climb within the server's rule`);
      }
      if (v < B.max - 8) assert.ok(zap > v + 5, `a storm zaps you higher (fall ${fall})`);
      // the splash's and the sprinkle's second kick: higher than the bounce alone, never past the highest bounce
      for (const [at, dv] of [[0.32, Math.max(6, 0.32 * v)], [0.26, 4]]) {
        const two = climb(v, { at, dv });
        assert.ok(two <= apexOf(B.max) + 0.05, `a double bounce stays under the highest (fall ${fall}: ${two.toFixed(1)} m)`);
        if (v < B.max - 10) assert.ok(two > climb(v) + 0.25, `the second bounce lifts you (fall ${fall})`);
      }
    }
  }
  // and under a low roof (the edge of space's `room`)
  assert.ok(apexOf(boosted(40, 7, 1.25, B, 12)) <= 12 + 1e-9);
  assert.equal(secondKick(5, 4, 20, B, 18), 5);
});

test("a gust never carries you outward near the world's edge", () => {
  const [bx0, bz0, bx1, bz1] = SKY.doc.bounds;
  const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2; // (skyworld.js loadSky's centre)
  for (let a = 0; a < 360; a += 15) {
    const r = (a * Math.PI) / 180;
    for (const d of [0, 200, 479, 481, 640, 900]) {
      const x = cx + Math.cos(r) * d, z = cz + Math.sin(r) * d;
      for (let b = 0; b < 360; b += 30) {
        const w = (b * Math.PI) / 180;
        const [gx, gz] = gustWay(Math.cos(w), Math.sin(w), x, z, cx, cz, 480);
        assert.ok(Math.abs(Math.hypot(gx, gz) - 1) < 1e-9);
        if (d > 480) assert.ok(gx * Math.cos(r) + gz * Math.sin(r) <= 1e-9, `at ${d} m, ${a}°: the gust points in or along`);
        else assert.ok(Math.abs(gx - Math.cos(w)) < 1e-9 && Math.abs(gz - Math.sin(w)) < 1e-9, "inside, the wind's own way");
      }
    }
  }
});
