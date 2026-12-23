// What's new lists every change a build ships (game/tools/shipped.mjs, run by each deploy in live-switch.sh), by
// Eastern date, and the About page puts them above the generated log's lines (about.js newsOf).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lineOf, parseLog, shipped, shippedEntries, shipsToPlayers } from "../shipped.mjs";
import { dayLabel, headlineOf, newsSummary, summaryText, topicOf } from "../../public/js/engine/news.js";

test("shipped: only what reaches players counts", () => {
  for (const f of ["game/public/js/meta/aura.js", "game/gate/stats.mjs", "contracts/facets/WrapFacet.sol", "lib/world.json", "game/public/meta/features.json"]) assert.ok(shipsToPlayers(f), f);
  for (const f of ["game/tools/route-sweep.mjs", "game/ops/live-switch.sh", "game/gate/test/stats.test.mjs", "test/Wrap.ts", "contracts/Wrap.t.sol", "game/UNIVERSE.md", "lib/replace.json", "game/.about/tests.json", "game/public/meta/whats-new.json", "README.md", "02-town.png"])
    assert.ok(!shipsToPlayers(f), f);
});

test("shipped: a day's lines by Eastern date, newest first, each once, the owner's quoted ask left out", () => {
  assert.equal(lineOf('Launch pad: the Stats fold off the right side (owner: "take off the stats from the right side"); the short stats stay'), "Launch pad: the Stats fold off the right side; the short stats stay");
  const commits = [
    { at: "2026-12-06T05:40:00Z", subject: "Auras: L turns yours off", files: ["game/public/js/meta/aura.js"] },
    { at: "2026-12-06T04:30:00Z", subject: "Route sweep: a new page", files: ["game/tools/route-sweep.mjs"] }, // behind the scenes
    { at: "2026-12-06T04:10:00Z", subject: "Lily pads: frogs", files: ["game/public/js/meta/lilies.js", "game/meta/test/lilies.test.mjs"] }, // 11:10 PM EST: the 5th
    { at: "2026-12-05T20:00:00Z", subject: "Lily pads: frogs", files: ["game/public/js/meta/lilies.js"] },
    { at: "2026-12-05T19:00:00Z", subject: "Glow: one level", files: ["game/public/js/meta/neon.js"] },
  ];
  assert.deepEqual(shippedEntries(commits), [
    { date: "2026-12-06", items: ["Auras: L turns yours off"] },
    { date: "2026-12-05", items: ["Lily pads: frogs", "Glow: one level"] },
  ]);
});

test("shipped: read from a checkout's own history", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "shipped-"));
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("init", "-q");
  const commit = (file, subject) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), subject);
    git("add", "-A");
    git("commit", "-q", "-m", subject, "-m", "the body never shows");
  };
  commit("game/public/a.js", "Pads: a bounce");
  commit("game/tools/x.mjs", "Tools: a sweep");
  commit("contracts/A.sol", "Wraps: a slot");
  const s = shipped(dir);
  assert.match(s.build, /^[0-9a-f]{40}$/);
  assert.deepEqual(s.entries.flatMap((e) => e.items), ["Wraps: a slot", "Pads: a bounce"]);
  assert.deepEqual(parseLog("\x1e2026-12-06T00:00:00-05:00\x1fA: b\n\na.js\nb.js\n"), [{ at: "2026-12-06T00:00:00-05:00", subject: "A: b", files: ["a.js", "b.js"] }]);
});

test("shipped: the About page puts a day's shipped changes above its logged ones", async () => {
  // about.js is a browser module; newsOf is pure, so it's read out of the file
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../public/js/engine/about.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export function newsOf"), src.indexOf("\n}\n", src.indexOf("export function newsOf")) + 2);
  const newsOf = new Function(`${body.replace("export ", "")}; return newsOf;`)();
  assert.deepEqual(
    newsOf([{ date: "2026-12-06", items: ["Auras: L"] }, { date: "2026-12-04", items: ["Pads"] }], [{ date: "2026-12-05", items: ["New place: Market"] }, { date: "2026-12-04", items: ["New: wraps", "Pads"] }]),
    [
      { date: "2026-12-06", items: ["Auras: L"] },
      { date: "2026-12-05", items: ["New place: Market"] },
      { date: "2026-12-04", items: ["Pads", "New: wraps"] },
    ],
  );
  assert.deepEqual(newsOf(undefined, [{ date: "2026-12-04", items: ["x"] }]), [{ date: "2026-12-04", items: ["x"] }], "a local server: the log alone");
});

test("what's new at a glance: the past week in a sentence or two, its busiest topics and newest headlines", () => {
  assert.equal(topicOf("World Kit: rideable bikes"), "World Kit");
  assert.equal(topicOf("Big bridges join every stadium"), null, "no colon: no topic");
  assert.equal(topicOf("New: Emotes are items: six slots"), null, "a headline is not a topic");
  assert.equal(headlineOf("New: Emotes are items: six slots on each Sendling"), "Emotes are items");
  assert.equal(headlineOf("New place: Market"), null, "only feature headlines");
  const news = [
    { date: "2026-12-06", items: ["World Kit: bikes", "World Kit: quirks", "Send Golf parties: a code", "Music: an orchestra", "New: Emotes are items: six slots"] },
    { date: "2026-12-04", items: ["Send Golf: a swing", "Send Golf: a caddy", "World Kit: colours"] },
    { date: "2026-11-28", items: ["Old: left out of the week"] },
  ];
  const s = newsSummary(news);
  assert.equal(s.count, 8, "the past 7 days only");
  assert.deepEqual(s.topics, ["Send Golf", "World Kit", "Music"], "Send Golf parties folds into Send Golf; ties by name");
  assert.deepEqual(s.headlines, ["Emotes are items"]);
  assert.equal(dayLabel("2026-12-06"), "Dec 6");
  assert.equal(summaryText(s), "8 updates reached sendy.gg this past week, the latest on Dec 6. The most work went into Send Golf, World Kit and Music.");
  assert.equal(summaryText(newsSummary([])), "", "nothing logged: no summary");
});
