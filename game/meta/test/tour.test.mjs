// The Grand Tour (public/js/meta/tour-stops.js, run by meta/tour.js): every building in Sendy Universe a player can
// use, each once, district by district in its order, each one standing where a player can walk up to its door; and
// every thing it asks you to do is a real function a player may call (never the owner's: OWNER_STEPS, an Admin
// facet, a move the public game's cast refuses), spotlit by a control its building's play layer really draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { walkGrid } from "../../tools/walk-grid.mjs";
import { FINALE, STOP_XP, STOPS, TOUR_DISTRICTS } from "../../public/js/meta/tour-stops.js";
import { CAST_FACETS, CAST_REFUSED, DIAMOND_DENY, KEEPS, PRICED, SAFE } from "../../gate/cast.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const { LOCATIONS } = locationsOf();
const uni = buildSpiral(JSON.parse(src("public/meta/universe3d.json")), LOCATIONS);

/** Would the public game's cast make this move for a visitor? (quests.test.mjs's rule, by name) */
function visitorMay(fn) {
  for (const [re] of DIAMOND_DENY) if (re.test(fn)) return false;
  const facet = fn.split(".")[0];
  if (!CAST_FACETS.has(facet) && !PRICED[fn] && !KEEPS[fn] && !SAFE.has(fn)) return false;
  if (CAST_REFUSED.has(fn)) return false;
  if (!PRICED[fn] && /Buy|Bid|purchase|swap/i.test(fn.split(".")[1])) return false;
  return Boolean(PRICED[fn] || KEEPS[fn] || SAFE.has(fn));
}
/** The diamond's functions, from the Solidity: "Facet.fn" → { view } (a read: no transaction, nothing the cast signs). */
const FNS = new Map();
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".sol")) {
      const s = readFileSync(p, "utf8");
      for (const c of s.matchAll(/^\s*(?:abstract\s+)?contract\s+(\w+)/gm))
        for (const f of s.matchAll(/function\s+(\w+)\s*\(([^)]*)\)([^{;]*)/g)) FNS.set(`${c[1]}.${f[1]}`, { view: /\b(view|pure)\b/.test(f[3]) });
    }
  }
})(path.join(GAME, "../contracts"));

// the campaign's steps (campaign.js: rows [id, title, text, pairs, xp] and the objects with an id), its owner's steps,
// and the building each happens in (story.js LOC and stepLoc's rules: where Go ▶ takes you and spotlights it)
const camp = src("public/js/campaign.js");
const ROWS = new Map([...camp.matchAll(/\["([\w-]+)", "((?:[^"\\]|\\.)*)", "(?:[^"\\]|\\.)*", (\[\[[^\]]*\](?:, \[[^\]]*\])*\]|\[\]|\(\) =>)/g)].map((m) => [m[1], { pairs: m[3].startsWith("[") ? JSON.parse(m[3]) : [] }]));
for (const m of camp.matchAll(/\{ ch: "[^"]+", id: "([\w-]+)"/g)) if (!ROWS.has(m[1])) ROWS.set(m[1], { pairs: [] });
const OWNER = new Set(JSON.parse(`[${/OWNER_STEPS = new Set\(\[([^\]]*)\]\)/.exec(camp)[1]}]`));
const LOC = Function(`return ${/const LOC = (\{[\s\S]*?\n\});/.exec(src("public/js/engine/story.js"))[1]}`)();
const stepLoc = (id) => LOC[id] ?? (id.startsWith("fr-") ? id.slice(3) : id.startsWith("lab-") ? "lab" : id.startsWith("crown-") ? "crown" : "map");
/** What a building's play layer tags for the spotlight (game/play/<id>.js: verb fn / step, data-fn / data-step). */
const layer = (place) => (existsSync(path.join(GAME, `public/js/game/play/${place}.js`)) ? src(`public/js/game/play/${place}.js`) : "");
const tags = (place, word) => new RegExp(`["\\s]${word.replace(/[.$]/g, "\\$&")}["\\s]`).test(layer(place));

test("the Grand Tour: every building in Sendy Universe once, district by district in order, each one you can walk up to", () => {
  const places = [...uni.places.keys()];
  assert.equal(STOPS.length, places.length, "a stop for every building");
  assert.deepEqual([...STOPS.map((s) => s.place)].sort(), [...places].sort(), "the stops are Sendy Universe's buildings, each once");
  // district by district, in TOUR_DISTRICTS' order, never back to one it's left
  const seq = STOPS.map((s) => uni.places.get(s.place).region);
  assert.deepEqual([...new Set(seq)], TOUR_DISTRICTS, "the districts in the tour's order");
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i] === seq[i - 1] || TOUR_DISTRICTS.indexOf(seq[i]) === TOUR_DISTRICTS.indexOf(seq[i - 1]) + 1, `${STOPS[i].place}: back into ${seq[i]}`);
  // the map's districts (tour.js groups by the stop's own district, so the map needs no world loaded)
  for (const s of STOPS) assert.equal(s.district, uni.places.get(s.place).region, `${s.place}: listed under ${s.district}, stands in ${uni.places.get(s.place).region}`);
  assert.equal(seq[0], "palace", "it starts at the palace's foot, where The Ascension leaves you");
  // the Ledger Bank (test SEND banked) before anything that costs some
  const at = (p) => STOPS.findIndex((s) => s.place === p);
  for (const p of ["amm", "staking", "hero", "lending", "curve", "drop"]) assert.ok(at("ledger") < at(p), `the Ledger Bank comes before ${p}`);
  // never the faucet: a new player's account takes its first drip as it's made (gate/visitors.mjs fund), so the tap
  // refuses for a day and the stop could not be done (found by the playtest, 2026-12-08)
  assert.ok(!STOPS.some((s) => s.actions.some((a) => a.step === "faucet" || a.fns?.includes("SendFaucet.drip"))), "no stop asks for the faucet's drip");
  // each door: on open ground a player can walk to from where they arrive
  const walk = walkGrid(uni);
  assert.ok(walk.starts >= 3);
  for (const s of STOPS) {
    const p = uni.places.get(s.place);
    assert.ok(walk.reach(p.front.x, p.front.z, 3), `${s.place}: no way to walk up to its door`);
  }
});

test("the Grand Tour: every step is a real thing a player may do there, spotlit by its building, never the owner's", () => {
  let calls = 0;
  for (const s of STOPS) {
    assert.ok(s.line.length > 10 && s.line.length <= 100, `${s.place}: Sendy's line`);
    assert.ok(s.actions.length >= 1 && s.actions.length <= 3, `${s.place}: one to three things to do`);
    assert.equal(new Set(s.actions.map((a) => a.id)).size, s.actions.length, `${s.place}: action ids`);
    for (const a of s.actions) {
      const what = `${s.place} / ${a.id}`;
      assert.ok(a.prompt && a.prompt.length <= 60 && !/\b(?!veSEND\b)[a-z]+[A-Z]\w*\b|Facet/.test(a.prompt), `${what}: a plain-words prompt ("${a.prompt}")`);
      if (a.open) continue;
      calls++;
      if (a.step) {
        const row = ROWS.get(a.step);
        assert.ok(row, `${what}: no campaign step ${a.step}`);
        assert.ok(!OWNER.has(a.step), `${what}: ${a.step} is the owner's`);
        assert.equal(stepLoc(a.step), s.place, `${what}: Go ▶ takes ${a.step} to ${stepLoc(a.step)}, not here`);
        for (const [c, f] of row.pairs) {
          assert.ok(FNS.has(`${c}.${f}`), `${what}: ${c}.${f} isn't in the contracts`);
          assert.ok(!/Admin/.test(c), `${what}: ${c} is an owner's facet`);
        }
        if (row.pairs.length) assert.ok(row.pairs.some(([c, f]) => c === "SendFaucet" || visitorMay(`${c}.${f}`) || FNS.get(`${c}.${f}`)?.view), `${what}: nothing in ${a.step} a visitor may do`);
        assert.ok(tags(s.place, a.step) || row.pairs.some(([c, f]) => tags(s.place, `${c}.${f}`)), `${what}: ${s.place}'s play layer has no control for ${a.step}`);
      } else {
        for (const fn of a.fns) {
          assert.ok(FNS.has(fn), `${what}: ${fn} isn't in the contracts`);
          assert.ok(!/Admin/.test(fn.split(".")[0]), `${what}: ${fn} is an owner's`);
          assert.ok(visitorMay(fn) || FNS.get(fn).view, `${what}: ${fn} isn't a move a visitor may make, nor a read`);
        }
        assert.ok(a.fns.some((fn) => tags(s.place, fn)), `${what}: ${s.place}'s play layer has no control for ${a.fns.join(" / ")}`);
      }
    }
  }
  assert.ok(calls >= 45, `most stops are a real call (${calls})`);
});

test("the Grand Tour: small rewards, inside what a chapter pays", () => {
  assert.ok(STOP_XP > 0 && STOP_XP <= 30, "a stop pays no more than the campaign's smallest step");
  assert.ok(FINALE.xp <= 600 && FINALE.shards <= 150, "the finale no more than the last chapter");
  assert.ok(STOPS.length * STOP_XP + FINALE.xp <= 2400);
  assert.match(FINALE.title, /^[A-Z][\w ]+$/);
  // the runtime pays from these, marks only from the Codex or a building opening, and the HUD's Journal shows its map
  const rt = src("public/js/meta/tour.js");
  assert.match(rt, /gainXP\(STOP_XP\)/);
  assert.match(rt, /mastered\(fnId\(/);
  assert.match(rt, /bus\.on\("enterPlace"/);
  assert.match(src("public/js/engine/hud.js"), /if \(loop\.section\) return/);
  assert.match(src("public/js/meta/loops.js"), /setAscended\(\(\) => universe\.objective\(\)\.done\)/);
});
