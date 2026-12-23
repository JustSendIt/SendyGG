// Every player can finish the story (the owner, 2026-12-04: "make sure all quests in the world can be done by users
// of the platform not just the owner in this new world so the game progression is completable and intuitively
// guides every user that is not the owner through everything that they are able to participate in and hide all
// owner functions from this new world as well so its just for normal users playing in the Sendy Universe"): every
// step of the campaign a player is shown is a move the public game's cast makes for a visitor (game/gate/cast.mjs),
// or a read; the owner's steps are left out of the story on a shared world; and the owner's functions are hidden
// from everyone else there (place verbs, the Codex's forms).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAST_FACETS, CAST_REFUSED, DIAMOND_DENY, KEEPS, PRICED, SAFE } from "../../gate/cast.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

// steps whose functions are reads (views: no cast, no transaction): reading them is doing them
const READ_STEPS = new Set(["f-card", "fr-sequencer"]);

/** Would the public game's cast make this move for a visitor? (the rules createCastGuard applies, by name) */
function visitorMay(fn) {
  for (const [re] of DIAMOND_DENY) if (re.test(fn)) return false;
  const facet = fn.split(".")[0];
  if (!CAST_FACETS.has(facet) && !PRICED[fn] && !KEEPS[fn] && !SAFE.has(fn)) return false;
  if (CAST_REFUSED.has(fn)) return false;
  if (!PRICED[fn] && /Buy|Bid|purchase|swap/i.test(fn.split(".")[1])) return false;
  return Boolean(PRICED[fn] || KEEPS[fn] || SAFE.has(fn));
}

/** The campaign's steps with their moves ([id, title, text, [[facet, fn], …], xp] rows), from campaign.js's source. */
function steps() {
  const out = [];
  for (const m of src("public/js/campaign.js").matchAll(/\["([\w-]+)", "((?:[^"\\]|\\.)*)", "(?:[^"\\]|\\.)*", (\[\[[^\]]*\](?:, \[[^\]]*\])*\])/g)) out.push({ id: m[1], title: m[2], pairs: JSON.parse(m[3]) });
  return out;
}

test("quests: every campaign step a player is shown is one the public game lets them do", () => {
  const owner = new Set(JSON.parse(`[${/OWNER_STEPS = new Set\(\[([^\]]*)\]\)/.exec(src("public/js/campaign.js"))[1]}]`));
  const all = steps();
  assert.ok(all.length >= 55, `read ${all.length} steps`);
  const blocked = all.filter((s) => !owner.has(s.id) && !READ_STEPS.has(s.id) && !s.pairs.some(([c, f]) => c === "SendFaucet" || visitorMay(`${c}.${f}`)));
  assert.deepEqual(blocked.map((s) => `${s.id}: ${s.title}`), [], "a step only the owner can do: add it to OWNER_STEPS (campaign.js), or let the cast make it (gate/cast.mjs)");
  for (const id of owner) assert.ok(all.some((s) => s.id === id), `OWNER_STEPS names ${id}, which isn't a step`);
  // every owner step is really out of a visitor's reach (else it's a step everyone should be shown)
  for (const s of all.filter((x) => owner.has(x.id))) if (s.id !== "k-drop") assert.ok(!s.pairs.some(([c, f]) => visitorMay(`${c}.${f}`)), `${s.id} is open to visitors after all`);
});

test("quests: on a shared world the story leaves the owner's steps out, for everyone but the owner", () => {
  const story = src("public/js/engine/story.js");
  assert.match(story, /s\.ownerOnly && hidesOwnerFns\(\)/); // (and for everyone past the Playground: owner-desks.test.mjs)
  const camp = src("public/js/campaign.js");
  for (const ch of ["KINGDOM", "FARMS"]) assert.match(camp, new RegExp(`\\.\\.\\.${ch}\\.map\\([^\\n]*ownerOnly: OWNER_STEPS\\.has\\(id\\)`), `${ch} steps carry ownerOnly`);
});

test("quests: the owner's functions are hidden from everyone else on a shared world (place verbs, Codex forms)", () => {
  const meta = src("public/js/engine/meta.js");
  // (past the Playground they're hidden from everyone, the owner too: owner-desks.test.mjs)
  assert.match(meta, /export const hidesOwnerFns = \(\) => !ownerDesksHere\(\) \|\| \(\(NET\.public \|\| NET\.testnet\) && !playerOwnsWorld\(\)\);/);
  assert.match(meta, /export function ownerOnlyHere\(id\)/);
  assert.match(src("public/js/engine/ui-game.js"), /if \(o\.fn && \[o\.fn\]\.flat\(\)\.every\(ownerOnlyHere\)\) \{\s*b\.hidden = true;/);
  assert.match(src("public/js/screens/workshop.js"), /m\.fns\.filter\(\(f\) => !ownerFormHidden\(fnId\(f\.contract, f\.fragment\.name\)\)\)\.map\(fnCard\)/);
});
