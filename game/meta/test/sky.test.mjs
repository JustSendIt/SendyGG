// The sky's maths (public/js/meta/sun.js, mountains.js): the real sun on the player's own clock and place, and
// mountain ranges that never reach into the airspace a flyer can be in (sky.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMPASS, lightOf, placeForZone, solarPosition, sunTimes, sunVector } from "../../public/js/meta/sun.js";
import { LAYERS, layerHeight } from "../../public/js/meta/mountains.js";
import { RING } from "../../public/js/meta/terrain.js";
import { EDGE } from "../../public/js/meta/edge.js";
import { loadSky } from "../rings.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const hm = (ms, offsetH) => new Date(ms + offsetH * 3_600_000).toISOString().slice(11, 16);
const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const near = (got, want, slack = 3) => Math.abs(mins(got) - mins(want)) <= slack;

test("sun: sunrise and sunset match the almanac's to a few minutes, through the seasons and both hemispheres", () => {
  // [zone, local midnight in UTC, UTC offset that day, sunrise, sunset] (published times for those cities)
  const cases = [
    ["America/New_York", Date.UTC(2026, 10, 3, 5), -5, "06:28", "16:49"],
    ["America/New_York", Date.UTC(2026, 5, 21, 4), -4, "05:25", "20:31"],
    ["Europe/London", Date.UTC(2026, 11, 21, 0), 0, "08:04", "15:54"],
    ["Australia/Sydney", Date.UTC(2026, 11, 20, 13), 11, "05:40", "20:05"],
    ["Asia/Tokyo", Date.UTC(2026, 2, 19, 15), 9, "05:45", "17:53"],
  ];
  for (const [zone, mid, off, rise, set] of cases) {
    const p = placeForZone(zone);
    assert.equal(p.from, "zone");
    const t = sunTimes(mid, p.lat, p.lon);
    assert.ok(near(hm(t.rise, off), rise), `${zone} sunrise ${hm(t.rise, off)} vs ${rise}`);
    assert.ok(near(hm(t.set, off), set), `${zone} sunset ${hm(t.set, off)} vs ${set}`);
    // at solar noon the sun stands toward the equator, as high as the season lets it
    const sp = solarPosition(t.noon, p.lat, p.lon);
    const az = (sp.az * 180) / Math.PI;
    assert.ok(p.lat > 0 ? Math.abs(az - 180) < 3 : az < 3 || az > 357, `${zone}: noon sun due ${p.lat > 0 ? "south" : "north"} (${az.toFixed(1)}°)`);
  }
  // the midnight sun: Reykjavik at midsummer barely sets; in midwinter the day is short
  const r = placeForZone("Atlantic/Reykjavik");
  const winter = sunTimes(Date.UTC(2026, 11, 21, 0), r.lat, r.lon);
  assert.ok(winter.set - winter.rise < 5 * 3_600_000, "a Reykjavik winter day is under 5 hours");
});

test("sun: an unknown zone falls back to its offset; the compass and the light", () => {
  const p = placeForZone("Somewhere/Else", -300);
  assert.deepEqual([p.lat, p.lon, p.from], [40, -75, "offset"]);
  assert.equal(placeForZone("Australia/Lord_Howe", 630).lat, -30, "a southern zone guesses south");
  // west is where the old synthwave sun sat; north is 90° clockwise of it (seen from above)
  assert.ok(Math.abs(COMPASS.W[0] + Math.sin(0.42)) < 1e-9 && Math.abs(COMPASS.W[1] + Math.cos(0.42)) < 1e-9);
  const v = sunVector(0, Math.PI * 1.5); // on the horizon, due west
  assert.ok(Math.abs(v[0] - COMPASS.W[0]) < 1e-9 && Math.abs(v[2] - COMPASS.W[1]) < 1e-9 && Math.abs(v[1]) < 1e-9);
  const up = sunVector(Math.PI / 2, 0);
  assert.ok(Math.abs(up[1] - 1) < 1e-9, "straight up at 90°");
  const deg = Math.PI / 180;
  assert.deepEqual(Object.values(lightOf(40 * deg)).slice(0, 3).map((x) => Math.round(x * 100) / 100), [1, 0, 0], "high sun: full day");
  assert.deepEqual(Object.values(lightOf(-40 * deg)).slice(0, 3).map((x) => Math.round(x * 100) / 100), [0, 1, 0], "deep night");
  assert.ok(lightOf(0).twilight > 0.6, "the horizon is twilight");
});

test("mountains: the ranges stay under the ring's cap inside the border (the edge's top over them: no flying into a peak), tall enough to see; past it the giants tower", () => {
  const [cx, cz] = [(SKY.doc.bounds[0] + SKY.doc.bounds[2]) / 2, (SKY.doc.bounds[1] + SKY.doc.bounds[3]) / 2];
  for (const L of LAYERS) {
    let top = -Infinity;
    for (let c = 0; c < 360; c++)
      for (let k = 0; k <= 30; k++) {
        const a = (c / 360) * Math.PI * 2, R = L.R0 + ((L.R1 - L.R0) * k) / 30;
        const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
        const h = layerHeight(L, x, z, cx, cz);
        top = Math.max(top, h);
        if (R < RING.border) assert.ok(h < RING.cap && RING.cap < EDGE.top - 40, `${L.id} at (${x.toFixed(0)}, ${z.toFixed(0)}) is ${h.toFixed(1)} m, inside the border`);
        if (L.far) assert.ok(R > RING.border + 400, "the giants stand well past the border");
      }
    assert.ok(top > L.H * 0.6, `${L.id} reaches ${top.toFixed(0)} m`);
    if (L.far) assert.ok(top > 1800, `the giants reach ${top.toFixed(0)} m`);
  }
  // nothing under the moon reaches it
  const m = SKY.doc.moon;
  for (const L of LAYERS) assert.ok(layerHeight(L, m.p[0], m.p[2], cx, cz) < m.p[1] - m.r, `${L.id} stays under the moon`);
});
