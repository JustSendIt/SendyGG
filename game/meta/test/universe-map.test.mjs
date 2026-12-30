// The 2D map is Sendy Universe from above: everything on it stands where the 3D world has it, and it can't drift from it.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { universeMap } from "../../tools/universe-map.mjs";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { landmarkArt } from "../../public/js/engine/art/landmarks.js";
import { livesOf } from "../../public/js/engine/art/life.js";
import { hit, placeNames, rectAt } from "../../public/js/engine/art/names.js";
import { U, inside, planOf, pointsOf } from "../../public/js/engine/art/universe.js";
import { drawFar, drawNear, phase } from "../../public/js/engine/art/terrain.js";
import { drawTowns } from "../../public/js/engine/art/towns.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { nextOf } from "../../public/js/meta/menuworld.js";
import { OWNER_LANDS, WORDS } from "../../public/js/routes.js";
import { stadiumsOf } from "../../public/js/meta/sports/stadiums.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const FILE = JSON.parse(read("public/meta/universe-map.json"));
const { LOCATIONS } = locationsOf();
const plan = planOf(FILE, Date.UTC(2026, 11, 30));

test("the map's file is what the 3D world's own layout gives today (else: node game/tools/universe-map.mjs)", () => {
  assert.ok(JSON.stringify(universeMap()) === JSON.stringify(FILE), "public/meta/universe-map.json is out of date");
});

test("every building stands on the map where it stands in the 3D world, in its own district", () => {
  const L = buildSpiral(JSON.parse(read("public/meta/universe3d.json")), LOCATIONS);
  assert.ok(L.places.size > 70);
  assert.deepEqual(Object.keys(plan.places).sort(), [...L.places.keys()].sort(), "the same buildings, none left out");
  const X = (x) => plan.mid[0] + (x - FILE.center[0]) * U, Y = (z) => plan.mid[1] + (z - FILE.center[1]) * U;
  for (const [id, p] of L.places) {
    const m = plan.places[id];
    assert.ok(Math.hypot(m.x - X(p.x), m.y - Y(p.z)) < 0.1 * U, `${id}: within 10 cm of its place`);
    assert.equal(plan.districtAt(m.x, m.y), m.district, `${id}: drawn on ${m.district}'s ground`);
  }
  // the stadiums too (nine on the land, the Colosseum on its isle), and nothing outside the picture
  const grounds = [...L.arenas.map((a) => [`stadium-${a.id}`, a.x, a.z]), ...stadiumsOf(L).map((s) => [s.id, ...s.at])];
  assert.equal(grounds.length, 10);
  for (const [id, x, z] of grounds) {
    const m = plan.landmarks.find((l) => l.id === id);
    assert.ok(m && Math.hypot(m.x - X(x), m.y - Y(z)) < 0.1 * U, `${id}: where it stands`);
  }
  for (const m of [...Object.values(plan.places), ...plan.landmarks]) assert.ok(m.x > 0 && m.y > 0 && m.x < plan.width && m.y < plan.height, `${m.id ?? ""} on the map`);
});

test("the buildings stand on the round land, clear of the sea", () => {
  const shores = FILE.shore.map((s) => pointsOf(s, 0.1, plan.X, plan.Y));
  for (const [id, m] of Object.entries(plan.places)) assert.ok(shores.some((s) => inside(m.x, m.y, s)), `${id}: on dry land`);
});

test("every landmark leads somewhere: a game's own page, or a move the 3D world knows how to make", () => {
  const menu = read("public/js/meta/menu.js"), features = new Set([...menu.matchAll(/\{ id: "([a-z]+)", icon:/g)].map((m) => m[1]));
  const at = Date.now();
  for (const l of plan.landmarks) {
    assert.ok(l.name && l.kind && l.tip && l.emoji, `${l.id}: says what it is`);
    if (l.href) assert.ok(WORDS.includes(l.href.slice(1)), `${l.id}: ${l.href} is a page`);
    else if (l.next) {
      assert.ok(nextOf(JSON.stringify({ ...l.next, at }), at), `${l.id}: a move the world takes`);
      if (l.next.feature) assert.ok(features.has(l.next.feature), `${l.id}: ${l.next.feature} is in the Menu`);
    } else assert.equal(l.id, "palace", "only the palace just comes closer: its court's buildings are the way in");
  }
  assert.deepEqual(plan.landmarks.filter((l) => l.href).map((l) => l.href).sort(), ["/baseball", "/basketball", "/bowling", "/colosseum", "/football", "/golf", "/hockey", "/skate", "/soccer", "/tennis", "/volleyball"].sort());
});

test("no two names ever overlap, at any zoom, and every building's name has room before you're closest", () => {
  const art = (l) => landmarkArt(plan, l.art);
  const names = [
    // (a phone's text is as large as a computer's: 8.4 px a letter, the pill's own padding, 30 px high)
    ...Object.entries(plan.places).map(([id, p]) => ({ id, box: { x: p.x - 74 * p.scale, y: p.y - 100 * p.scale, w: 148 * p.scale, h: 138 * p.scale }, base: [p.x, p.y], name: LOCATIONS[id].name, rank: 1, first: 0.22 })),
    ...plan.landmarks.map((l) => {
      const a = art(l);
      return { id: l.id, box: { x: l.x - a.anchor[0] * l.scale, y: l.y - a.anchor[1] * l.scale, w: a.w * l.scale, h: a.h * l.scale }, base: [l.x, l.y], name: l.name, rank: 9, first: 0 };
    }),
  ].map((n) => ({ ...n, lw: n.name.length * 8.4 + 34, lh: 30 }));
  const placed = placeNames(names, { max: 2.4 });
  for (let z = 0.02; z < 2.4; z *= 1.04) {
    const on = placed.filter((s) => s.from <= z).map((s) => ({ id: s.id, r: rectAt(s, s.place, z) }));
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) assert.ok(!hit(on[i].r, on[j].r), `${on[i].id} and ${on[j].id} overlap at ${z.toFixed(3)}`);
  }
  const late = placed.filter((s) => !(s.from <= 1.2)).map((s) => s.id);
  assert.deepEqual(late, [], "each shows with room to spare");
});

test("what moves on the map has somewhere to go", () => {
  const lives = livesOf(plan);
  assert.ok(lives.length > 150);
  const bad = lives.filter((l) => !(l.min >= 0 && l.min < 2.4) || JSON.stringify(l).includes("null"));
  assert.deepEqual(bad.map((l) => l.kind ?? l.k), []);
});

test("its pictures: whole SVGs by day, at dusk and at night, every building in one of them once", () => {
  for (const t of [0.5, 0.76, 0]) for (const [name, svg] of [["far", drawFar(plan, t)], ["near", drawNear(plan, t)]]) {
    assert.match(svg, /^<svg [\s\S]*<\/svg>\s*$/, `${name} at ${t}`);
    assert.ok(!/NaN|undefined|Infinity/.test(svg), `${name} at ${t}: every number is one`);
  }
  const towns = Array.from({ length: 4 }, (_, n) => drawTowns(plan, {}, "night", n, 4));
  for (const svg of towns) assert.ok(svg.startsWith("<svg ") && !/NaN|undefined/.test(svg));
  assert.ok(phase(0).night === 1 && phase(0.5).day === 1 && phase(0.76).dusk > 0.4 && phase(0.25).dusk > 0.4);
});

test("it needs no 3D: nothing the map loads by itself imports three.js", () => {
  const seen = new Set(), three = [], todo = ["world.js", "art/universe.js", "art/landmarks.js", "art/names.js", "art/towns.js", "art/sheets.js", "art/sheets-worker.js", "art/life.js", "art/terrain.js", "art/buildings.js"].map((f) => path.join(GAME, "public/js/engine", f));
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f) || !existsSync(f)) continue;
    seen.add(f);
    for (const [, spec] of readFileSync(f, "utf8").matchAll(/^(?:import|export)\b[^;"']*["']([^"']+)["']/gm)) {
      if (/^three|\/three\b/.test(spec)) three.push(path.relative(GAME, f));
      else if (spec.startsWith(".")) todo.push(path.resolve(path.dirname(f), spec));
    }
  }
  assert.ok(seen.size > 20);
  assert.deepEqual(three, []);
});

test("only what everybody can open is on it: no land that only its owner may enter", () => {
  const text = JSON.stringify(FILE) + JSON.stringify(plan.landmarks);
  for (const w of [...OWNER_LANDS, "Sendlands", "Kingdom Realm", "Kingdom Sea"]) assert.ok(!text.includes(`"${w}"`) && !new RegExp(`\\b${w}\\b`, "i").test(text), `${w} isn't on the public map`);
});

test("day and night come with the 3D world's own sun, and the land's pictures only slide while the map moves", () => {
  const world = read("public/js/engine/world.js"), sheets = read("public/js/engine/art/sheets.js");
  assert.match(world, /import \{ devicePlace, lightOf, localMidnight, solarPosition \} from "\.\.\/meta\/sun\.js"/);
  assert.match(world, /sheets\.at\(ox, oy, cam\.z\)/, "every frame of a move: a transform, no drawing");
  assert.match(sheets, /at\(ox, oy, z\) \{\s*for \(const s of \[world, land, view\]\) if \(s\.k\) s\.c\.style\.transform/);
  assert.match(sheets, /new Worker\(new URL\("\.\/sheets-worker\.js", import\.meta\.url\)/, "and their SVG is written off the page");
});
