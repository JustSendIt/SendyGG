#!/usr/bin/env node
/**
 * Can you always fly to the moon? A guest in headless Chrome (game/tools/playtest.mjs, its own throwaway profile) flies
 * from the islands out over each of the six ski areas and on to the Holo Moon (the moon's clock shifted so it hangs
 * over that area), low over the snow, at space's edge and high, round to its door and in; then once for real, boosted,
 * on the game's own physics, steering round the moon to its door and in (game/tools/moon-flight-steps.js). Every step must show a lit frame (no black screen: mean
 * brightness over 12 of 255), the graphics context never lost, the camera finite and out of the ground and the moon's rock, nothing
 * covering the 3D view, no console error; and the real flight must get into the club. Read-only: it may run against live.
 *
 *   node game/tools/moon-flight.mjs [--url https://sendy.gg/] [--widths 390,1280]
 *
 * Exit 1 on anything wrong, saying what and where. (2026-11-26: the club's light washes made NaN pixels at the edges
 * under MSAA, which bloom spread over the whole screen: every frame black within 700 m of the moon on the top tier.)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const url = arg("--url", "https://sendy.gg/");
const widths = arg("--widths", "390,1280").split(",").map(Number);
const shots = fs.mkdtempSync(path.join(os.tmpdir(), "moon-flight-")); // the first few bad frames, as pictures
let bad = 0;
const fail = (w, m) => (bad++, console.log(`FAIL ${w}px: ${m}`));

for (const w of widths) {
  const run = spawnSync(process.execPath, [path.join(here, "playtest.mjs"), "--url", url, "--script", path.join(here, "moon-flight-steps.js"), "--width", String(w), "--height", String(w < 700 ? 844 : 800), "--wait", "3000", "--timeout", "1200000", "--shots", shots], { encoding: "utf8", maxBuffer: 64 << 20 });
  let d;
  try {
    d = JSON.parse(run.stdout);
  } catch {
    fail(w, `the playtest gave no answer (exit ${run.status}): ${String(run.stderr).slice(0, 400)}`);
    continue;
  }
  for (const e of d.errors ?? []) fail(w, `page error: ${String(e).slice(0, 300)}`);
  const r = d.result;
  if (!r || !r.flights) {
    fail(w, `the 3D world didn't load: ${JSON.stringify(r).slice(0, 300)}`);
    continue;
  }
  if (r.lost) fail(w, "the graphics context was lost");
  const seen = new Set();
  for (const b of r.bad) {
    const why = b.v < 12 ? `a black frame (brightness ${b.v})` : b.camInGround ? `the camera ${b.camInGround} m inside the ground` : b.cover ? `the 3D view covered by ${b.cover}` : b.lost ? "the graphics context lost" : "a position that isn't a number";
    if (seen.has(b.label + why)) continue; // the first of each kind per flight
    seen.add(b.label + why);
    fail(w, `${b.label}: ${why} at ${b.p} (camera ${b.cam}, ${b.inSpace ? "in space" : "in the air"})`);
  }
  if (!r.real?.reached) fail(w, `the real flight didn't get into the club: stuck at waypoint ${r.real?.waypoint} of 5, ${r.real?.left} m from it at ${r.real?.end}`);
  const lo = Math.min(...r.flights.map((f) => f.min), r.real?.min ?? 999);
  console.log(`${w}px (tier ${r.tier}): ${r.flights.length} flights, ${r.flights.reduce((n, f) => n + f.steps, 0)} steps; the real flight ${r.real?.reached ? "got there" : "didn't"}; darkest frame ${lo}`);
}
console.log(bad ? `moon-flight: ${bad} problem(s) (pictures of the first bad frames in ${shots})` : "moon-flight: every way to the moon is lit and clear");
process.exit(bad ? 1 : 0);
