#!/usr/bin/env node
/**
 * Can every place be reached? A guest in headless Chrome (game/tools/playtest.mjs, its own throwaway profile) stands
 * at every place's door and every island's arrival point, at a phone's width and a desktop's, and checks: ground under
 * the feet (and the feet on it), no wall overlapping you, a lit frame (no black screen: a fresh frame's mean
 * brightness over 12 of 255), the graphics context never lost, no console error; and every bridge's middle has ground
 * end to end with nothing in the way (game/tools/reach-steps.js). Read-only: it changes nothing, so it may run against
 * the live site.
 *
 *   node game/tools/reach.mjs [--url https://sendy.gg/] [--widths 390,1280]
 *
 * Exit 1 on anything wrong, saying what and where. (The moon and the ski runs keep their own checks.)
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const url = arg("--url", "https://sendy.gg/");
const widths = arg("--widths", "390,1280").split(",").map(Number);
let bad = 0;
const fail = (w, m) => (bad++, console.log(`FAIL ${w}px: ${m}`));

for (const w of widths) {
  const run = spawnSync(process.execPath, [path.join(here, "playtest.mjs"), "--url", url, "--script", path.join(here, "reach-steps.js"), "--width", String(w), "--height", String(w < 700 ? 844 : 800), "--wait", "3000", "--timeout", "900000"], { encoding: "utf8", maxBuffer: 64 << 20 });
  let d;
  try {
    d = JSON.parse(run.stdout);
  } catch {
    fail(w, `the playtest gave no answer (exit ${run.status}): ${String(run.stderr).slice(0, 400)}`);
    continue;
  }
  for (const e of d.errors ?? []) fail(w, `page error: ${String(e).slice(0, 300)}`);
  const r = d.result;
  if (!r || !r.places) {
    fail(w, `the 3D world didn't load: ${JSON.stringify(r).slice(0, 300)}`);
    continue;
  }
  if (r.lost) fail(w, "the graphics context was lost");
  const spot = (kind, name, p) => {
    if (p.g === null) fail(w, `${kind} ${name}: no ground under ${p.pos}`);
    else if (Math.abs(p.pos[1] - p.g) > 1.5) fail(w, `${kind} ${name}: standing ${p.pos[1]} over ground at ${p.g}`);
    if (p.wall) fail(w, `${kind} ${name}: a wall ${p.wall} m into you at ${p.pos}`);
    if (p.lit < 12) fail(w, `${kind} ${name}: a black frame (brightness ${p.lit}) at ${p.pos}`);
  };
  for (const p of r.places) spot("place", p.id, p);
  for (const a of r.arrivals) spot("arrival", a.r, a);
  for (const b of r.bridges) if (b.gaps || b.walls || b.low) fail(w, `bridge ${b.from}–${b.to}: ${b.gaps} gaps, ${b.low} low, ${b.walls} blocked of 41 steps`);
  console.log(`${w}px: ${r.places.length} places, ${r.arrivals.length} arrivals, ${r.bridges.length} bridges checked; frames ${Math.min(...r.places.map((p) => p.lit))}–${Math.max(...r.places.map((p) => p.lit))} bright`);
}
console.log(bad ? `reach: ${bad} problem(s)` : "reach: every place, arrival and bridge is clear");
process.exit(bad ? 1 : 0);
