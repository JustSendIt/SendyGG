// No slot knocks another off (the owner, 2026-12-02): the wardrobe clears only a piece's own slots as it goes on, for
// every two of the ten named slots, and two worn pieces that would cross are fitted (one moved or scaled a little,
// public/models/wardrobe/fit.json `fit`), never one hidden (public/js/meta/sendlings/fit.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIT_SLOTS, NAMED_SLOTS, SLOT_NAMES, maskOf, maskSlots } from "../../public/js/meta/sendlings/data.js";
import { fitsOf, readFit, takesOff } from "../../public/js/meta/sendlings/fit.js";
import { DRAWN } from "../../public/js/meta/sendlings/elementgear.js";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const MAN = JSON.parse(readFileSync(path.join(PUB, "models/wardrobe/manifest.json"), "utf8")).items;
const RAW = JSON.parse(readFileSync(path.join(PUB, "models/wardrobe/fit.json"), "utf8"));
const FIT = readFit(RAW);
const src = (p) => readFileSync(path.join(PUB, "js/meta", p), "utf8");

/** The slots a manifest item fills as it goes on at `slot` (a two-handed toy: both hands). */
const fillsOf = (it, slot) => (it.slots ? maskSlots(maskOf(it.slots)) : [slot]);

test("every two named slots: a piece going on in one never takes the other's piece off", () => {
  let pairs = 0;
  for (let y = 0; y < NAMED_SLOTS; y++) {
    // (the back and the trail have no wardrobe item yet, only Season Hall's: a one-slot stand-in there)
    const found = Object.entries(MAN).filter(([, it]) => (FIT_SLOTS[it.slot] ?? []).includes(y));
    const items = found.length ? found : [["stand-in", { name: "a one-slot piece" }]];
    for (let x = 0; x < NAMED_SLOTS; x++) {
      if (x === y) continue;
      const worn = Array(16).fill(0);
      for (let s = 0; s < NAMED_SLOTS; s++) if (s !== y) worn[s] = 1000 + s; // every other slot holds something
      for (const [id, it] of items) {
        const fills = fillsOf(it, y);
        const off = takesOff(fills, worn, id);
        if (!fills.includes(x)) assert.ok(!off.includes(x), `${it.name} going on in the ${SLOT_NAMES[y]} takes the ${SLOT_NAMES[x]}'s piece off`);
      }
      pairs++;
    }
  }
  assert.equal(pairs, NAMED_SLOTS * (NAMED_SLOTS - 1));
  // a two-handed toy clears both hands, its own two slots, and nothing else
  const toy = Object.values(MAN).find((it) => it.slots?.length === 2);
  assert.deepEqual(takesOff(fillsOf(toy, 5), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 0, 0, 0, 0], "x"), [4, 5]);
});

test("two pieces that would cross both show: every pair in the fit table is fitted, none hidden", () => {
  const pairs = Object.entries(FIT.fit);
  assert.ok(pairs.length > 4000, `the fit table covers the wardrobe (${pairs.length} pairs)`);
  let moved = 0, touching = 0;
  for (const [pair, m] of pairs) {
    const [a, b] = pair.split("|");
    assert.ok(m.k === a || m.k === b, `${pair}: moves one of its two`);
    const f = fitsOf(FIT, [a, b]);
    assert.ok(f.has(m.k), pair);
    const { d, s } = f.get(m.k);
    assert.ok(d.every(Number.isFinite) && s > 0.5 && s < 1.6, `${pair}: a small move (${d}, ×${s})`);
    assert.ok(Math.hypot(...d) <= 0.13, `${pair}: at most 12 cm`);
    if (m.touch) touching++;
    else moved++;
  }
  assert.ok(touching < pairs.length * 0.15, `few still touch a little (${touching} of ${pairs.length})`);
  // three pieces at once: each one's move is the largest its pairs ask for
  const [p1] = pairs.filter(([, m]) => m.d && !m.s);
  const [a, b] = p1[0].split("|");
  const f = fitsOf(FIT, [a, b, "w999"]);
  assert.deepEqual(f.get(p1[1].k).d, p1[1].d);
  assert.ok(moved > 0);
});

test("the wardrobe and the avatar never take off or hide a piece for another", () => {
  // (the wardrobe's slots and put-on: wardrobe-view.js, drawn by the panel and the launch pad)
  const panel = src("sendlings/panel.js") + src("sendlings/wardrobe-view.js"), dress = src("sendlings/dress.js"), look = src("sendlings/look.js"), fit = src("sendlings/fit.js");
  assert.doesNotMatch(panel, /clashes\(|misfit/, "panel.js, wardrobe-view.js: putting on clears only its own slots");
  assert.match(panel, /takesOff\(fills, booked/);
  assert.doesNotMatch(dress, /hidden|season\[[^\]]+\] = 0/, "dress.js: no piece hidden");
  assert.match(dress, /setFits/);
  assert.doesNotMatch(look, /hidden/, "look.js: every piece hangs");
  assert.doesNotMatch(fit, /export function hiddenOf|clashesWith/);
});

test("the element sets' pieces are in the audit: each beside every other piece, the element piece the one that moves", () => {
  // (built in the game, never a GLB: assets-src/blender/wardrobe/audit/element-meshes.mjs writes them out for clip.py and
  // fitsearch.py, which list the ones they had; a piece added since, or one the audit never had, fails here)
  const drawn = Object.entries(MAN).filter(([, it]) => it.element && DRAWN.includes(it.slot)).map(([id]) => `w${id}`);
  assert.equal(drawn.length, 54);
  assert.deepEqual([...(RAW.elements ?? [])].sort(), drawn.sort(), "every drawn element piece is in the audit");
  const el = new Set(drawn);
  let pairs = 0;
  for (const pair of FIT.clash) {
    const [a, b] = pair.split("|");
    if (el.has(a) || el.has(b)) pairs++;
  }
  assert.ok(pairs > 500, `the element pieces met the wardrobe (${pairs} pairs)`);
  let fitted = 0;
  for (const [pair, m] of Object.entries(FIT.fit)) {
    const [a, b] = pair.split("|");
    if (!el.has(a) && !el.has(b)) continue;
    fitted++;
    // (what a Sendling already wears stays where it was: the owner's rule)
    if (el.has(a) !== el.has(b)) assert.ok(el.has(m.k), `${pair}: the element piece moves`);
  }
  assert.ok(fitted > 500, `the element pieces are fitted round the wardrobe's (${fitted} pairs)`);
  // a body piece's push on a back piece stands off its band (what stands well off its back steps aside: elementgear.js)
  for (const k of drawn) for (const d of Object.values(RAW.push[k] ?? {})) assert.ok(d <= 0.1, `${k} pushes a back piece ${d} m`);
});
