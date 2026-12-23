// Every page of sendy.gg, opened in one headless browser one after another (a lean sweep for a busy machine): each kind
// of page by its own address (the front door, the Universe, the map, the about pages, /launch, every land, golf with an
// invite, every sport, racing, the Kingdom Realm's hub and sea, the World Kit's hub and its reports queue, a few places'
// pages (the world loads under them), the Playground (the other world)), then every place's page in place over the world
// (another way in: a place by its own address boots differently). Each page: its main content showing, nothing left on
// a loader, and no errors of its own (tools/route-sweep-init.js). The launch pad is on (--launch): the first game page
// gets it, as a new visitor's would; /about first, so it's seen alone. A page of its own (golf, a sport, racing, the
// realm's hub and sea) that goes by /launch for it gets tools/route-sweep-pad.js there first (Play goes on with a page
// load), then the page's own check.
// Then the server's answer for every word, every moved word and the old addresses.
//   node game/tools/route-sweep.mjs --origin http://localhost:4881 [--width 390 --height 844 | --sizes 390x844,1280x800,…]
//     [--shots dir] [--json out] [--strict-overlaps: any overlap (tools/overlap-check.js) fails the run]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN_PAGE, KIT_HUB, LANDS, MOVED, OWNER_LANDS, PAGES, PLACES, RACING, REALM_AREAS, REALM_AREA_NAMES, REALM_HUB, REALM_SEA, SPORT_PAGES, GOLF, WORDS, placePath } from "../public/js/routes.js";
import { AWAY_PAGES, LAUNCH_SPORTS } from "../public/js/meta/sendlings/launchplan.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
if (process.argv.includes("--sizes")) {
  const i = process.argv.indexOf("--sizes"), rest = process.argv.slice(2).filter((_, k) => k !== i - 2 && k !== i - 1);
  let worst = 0;
  for (const sz of process.argv[i + 1].split(",")) {
    const [w, h] = sz.split("x");
    console.log(`\n=== ${w}×${h}`);
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...rest, "--width", w, "--height", h], { stdio: "inherit" });
    worst = Math.max(worst, r.status ?? 1);
  }
  process.exit(worst);
}
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const origin = arg("origin", "http://localhost:4881").replace(/\/$/, "");
const overworld = new Set(["city", "woods", "docks", "avenues"].map((a) => REALM_AREAS[a])); // (one land with the fields: walked to, not loaded)
const pages = [
  "/about",
  "/world",
  "/",
  "/map",
  "/whitepaper",
  "/launch",
  ...LANDS.filter((w) => !overworld.has(w)).map((w) => `/${w}`),
  `/${GOLF}?party=ABCD`,
  ...Object.values(SPORT_PAGES).map((w) => `/${w}`),
  `/${RACING}`,
  `/${REALM_HUB}`,
  `/${REALM_SEA}`,
  `/${KIT_HUB}`,
  `/${ADMIN_PAGE}`,
  ...["market", "idoffice", "forge"].filter((id) => PLACES.includes(id)).map(placePath),
  "/playground",
  "/world?places",
  // the World Kit's worlds (/<name>world: a land of their own), the castle lands and a guest's sandbox
  "/robinhoodworld",
  "/arbitrumworld",
  "/sandboxworld",
];
// the name each world's loading screen shows (the owner, 2026-12-06: "make sure all worlds that users are entering into
// have their name in the loading screen"): every page a world loads on shows one, the world's own where it's known here
const AREA_WORD = Object.fromEntries(Object.entries(REALM_AREAS).map(([a, w]) => [w, a]));
const SHOWCASE = Object.fromEntries(["robinhood", "arbitrum"].map((s) => [`${s}world`, JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), `../public/meta/kit/${s}.json`), "utf8")).name]));
function wantName(p) {
  const w = p.slice(1).split("?")[0];
  if (["about", "whitepaper", "map", "launch", KIT_HUB, ADMIN_PAGE].includes(w)) return null; // (no world loads)
  if (w === "world") return "Sendy Universe";
  if (w === "playground") return "Playground";
  if (w === "citadel") return "The Sendlands";
  if (w === REALM_AREAS.arena || w === REALM_AREAS.stands) return "The Send Colosseum";
  if (AREA_WORD[w]) return REALM_AREA_NAMES[AREA_WORD[w]];
  if (w === REALM_HUB) return "The Kingdom Realm";
  if (w === REALM_SEA) return "The Kingdom Sea";
  const sport = LAUNCH_SPORTS.find((s) => s.word === w);
  if (sport) return sport.name;
  if (SHOWCASE[w]) return SHOWCASE[w];
  return true; // (a world loads: some name of its own, never the stand-in)
}
for (const p of PAGES) if (!pages.some((x) => x.split("?")[0] === `/${p}`)) throw new Error(`the sweep misses /${p}`);

// the server's answers first (cheap): every word 200, every moved word and old address a redirect
const answers = [];
for (const w of [...WORDS, ...Object.keys(MOVED)]) {
  const r = await fetch(`${origin}/${w}`, { redirect: "manual" }).catch((e) => ({ status: String(e.message) }));
  answers.push({ w, status: r.status, to: r.headers?.get?.("location") ?? null });
}
// (the Playground, the Sendlands and the Kingdom Realm are @send's alone on a public server: anyone else, as this sweep
// is, is sent to Sendy Universe)
const ownerOnly = (w) => w === "playground" || OWNER_LANDS.includes(w);
const badAnswers = answers.filter((a) => (Object.hasOwn(MOVED, a.w) ? a.status !== 301 : ownerOnly(a.w) ? !(a.status === 200 || (a.status === 302 && a.to === "/world")) : a.status !== 200));

// each page also runs the overlap check (the owner, 2026-12-06: "Make sure there are no overlaps of UI"): its function goes
// in front of the steps, in one file of the run's own
const steps = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "route-sweep-")), "steps.js");
fs.writeFileSync(steps, fs.readFileSync(path.join(HERE, "overlap-check.js"), "utf8") + "\n" + fs.readFileSync(path.join(HERE, "route-sweep-steps.js"), "utf8"));
const padStep = path.join(HERE, "route-sweep-pad.js");
// a page of its own: the pad step on its way in (on /launch if it went there, else nothing), then its check where it went
const away = (p) => AWAY_PAGES.includes(p.slice(1).split("?")[0]);
const argv = [path.join(HERE, "playtest.mjs"), "--launch", "--init", path.join(HERE, "route-sweep-init.js"), "--url", origin + pages[0], "--script", steps, "--timeout", String(3 * 3600_000), "--wait", "2500"];
for (const p of pages.slice(1)) {
  if (away(p)) argv.push("--then", origin + p, "--then-script", padStep, "--then", "-", "--then-script", steps);
  else argv.push("--then", origin + p, "--then-script", steps);
}
for (const k of ["width", "height", "shots"]) if (arg(k)) argv.push(`--${k}`, arg(k));
const run = spawnSync(process.execPath, argv, { encoding: "utf8", maxBuffer: 64 << 20 });
let res;
try {
  res = JSON.parse(run.stdout);
} catch {
  console.error(run.stdout.slice(-2000), run.stderr.slice(-2000));
  process.exit(2);
}
// one result per page: a page of its own's pad step (`via`) goes with its check
const got = [res.result.first, ...[res.result.then].flat()];
const all = pages.map((asked, i) => {
  const via = i > 0 && away(asked) ? got.shift() : undefined;
  const r = got.shift();
  if (!r) return { asked, path: asked, ok: false, note: "its check came back empty (the page went on somewhere under it)" };
  if (via === undefined) return { ...r, asked };
  if (!via) return { ...r, asked, note: [r.note, "the pad step came back empty"].filter(Boolean).join("; ") };
  return { ...r, asked, ...(via.pad ? { pad: via.pad, via: via.at } : {}) };
});
if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify({ answers, all, errors: res.errors }, null, 2));

// each page's loading screen: named for its world (the last name it showed: a World Kit world's comes with its document)
for (const r of all) {
  const want = wantName(r.path || r.asked), got = r.loadNames?.at(-1) ?? null; // (where it went: /kingdomsea without a hero goes to the hub)
  r.loadName = got;
  if (want === null) continue;
  if (!got) (r.ok = false), (r.note = [r.note, "no loading screen named it"].filter(Boolean).join("; "));
  else if (got === "a Sendy world" || (typeof want === "string" && got !== want)) (r.ok = false), (r.note = [r.note, `loading screen said "${got}"${typeof want === "string" ? `, not "${want}"` : ""}`].filter(Boolean).join("; "));
}
const line = (r) => `${r.ok ? "ok  " : "FAIL"} ${r.asked.padEnd(18)} ${r.path === r.asked ? "".padEnd(16) : `→ ${r.path}`.padEnd(16)} ${String(r.kind).padEnd(6)} ${String(Math.round((r.ms ?? 0) / 100) / 10).padStart(6)} s${r.pad ? ` · pad "${r.pad}"${r.via ? ` on ${r.via}` : ""}` : ""}${r.loadName ? ` · "${r.loadName}"` : ""}${r.title ? " · title" : ""}${r.loader ? " · LOADER STILL UP" : ""}${r.note ? ` · ${r.note}` : ""}${r.alone ? ` · alone ${JSON.stringify(r.alone)}` : ""}${r.errs?.length ? `\n       errors: ${r.errs.join(" | ")}` : ""}${r.error ? `\n       script: ${r.error}` : ""}`;
console.log(`server: ${answers.length - badAnswers.length}/${answers.length} words answered as they should${badAnswers.length ? `; wrong: ${badAnswers.map((a) => `/${a.w} ${a.status}`).join(", ")}` : ""}`);
for (const r of all) console.log(line(r));
const places = all.find((r) => r?.places)?.places ?? [];
const badPlaces = places.filter((p) => !p.ok || p.errs.length);
console.log(`places: ${places.length - badPlaces.length}/${places.length} opened clean over the world`);
const lapped = all.filter((r) => r.overlaps?.length);
console.log(`overlaps: ${lapped.reduce((n, r) => n + r.overlaps.length, 0)} on ${lapped.length} of ${all.length} pages${arg("width") ? ` at ${arg("width")}×${arg("height")}` : ""}`);
for (const r of lapped) for (const o of r.overlaps.slice(0, 8)) console.log(`  ${r.asked}: ${o.a} × ${o.b} (${o.w}×${o.h} px at ${o.at})`);
if (process.argv.includes("--strict-overlaps") && lapped.length) process.exitCode = 1;
for (const p of badPlaces) console.log(`  ${p.ok ? "errs" : "FAIL"} /${p.id.toLowerCase()} ${p.head ?? ""}${p.errs.length ? `: ${p.errs.join(" | ")}` : ""}`);
console.log(`console (playtest.mjs, all pages): ${res.errors.length} line(s)${res.errors.length ? `\n  ${res.errors.slice(0, 30).join("\n  ")}` : ""}`);
process.exit(all.every((r) => r.ok) && !badPlaces.length && !badAnswers.length ? 0 : 1);
