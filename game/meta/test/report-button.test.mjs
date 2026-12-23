// A player reports another to the moderators (public/js/meta/social/report.js): what the page sends, how the world's
// answers and refusals reach the report that waited, and where the 🚩 is wired. The server's side (who may report, how
// often, what a moderator reads) is meta/test/reports.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REPORT_DONE, REPORT_GUEST, REPORT_OFFLINE, REPORT_SILENT, REPORT_WHY, createReports } from "../../public/js/meta/social/report.js";

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), "utf8");

test("the reasons are the server's four, and the words are the agreed ones", () => {
  assert.deepEqual(REPORT_WHY.map((w) => w[0]), ["abuse", "spam", "cheat", "other"]);
  assert.match(read("../meta/reports.mjs"), /abuse[\s\S]{0,80}spam[\s\S]{0,80}cheat[\s\S]{0,80}other/, "the server's list of reasons holds the same four");
  assert.equal(REPORT_DONE, "Reported. A moderator will look.");
  assert.equal(REPORT_GUEST, "Sign in with SendRH.com to report");
});

test("a report is one message to the world, settled by its answer for that player", async () => {
  const sent = [];
  const r = createReports({ send: (m) => (sent.push(m), true), who: () => ({ guest: false }) });
  const a = r.file(7, "spam"), b = r.file(9, "abuse");
  assert.deepEqual(sent, [{ t: "report", id: 7, why: "spam" }, { t: "report", id: 9, why: "abuse" }]);
  assert.equal(r.heard({ t: "reported", id: 7, merged: true }), true);
  assert.deepEqual(await a, { merged: true });
  assert.equal(r.heard({ t: "reported", id: 7 }), false, "nothing waits for 7 any more: typed as /report, the chat says it");
  // the world's refusal names nobody: it answers what waits, in the world's own words
  assert.equal(r.refused({ t: "err", code: "slow", msg: "Slow down" }), false, "a chat refusal is the chat's");
  assert.equal(r.refused({ t: "err", code: "report", msg: "That's 5 reports this hour." }), true);
  await assert.rejects(b, /5 reports this hour/);
  assert.equal(r.refused({ t: "err", code: "guest", msg: "Sign in with SendRH.com to report a player." }), false, "nothing waits: a guest's chat refusal is the chat's");
});

test("a world that is down, or says nothing, is told in words", async () => {
  const down = createReports({ send: () => false, who: () => ({ guest: false }) });
  await assert.rejects(down.file(3, "other"), new RegExp(REPORT_OFFLINE.slice(0, 30)));
  const quiet = createReports({ send: () => true, who: () => ({ guest: false }), wait: 20 });
  await assert.rejects(quiet.file(3, "other"), new RegExp(REPORT_SILENT.slice(0, 20)));
  assert.equal(quiet.heard({ t: "reported", id: 3 }), false, "a late answer finds nothing waiting");
});

test("the 🚩 is on other players' chat lines and on a player's row, and the help names /report", () => {
  const chat = read("js/meta/social/chat.js"), index = read("js/meta/social/index.js"), panels = read("js/meta/social/panels.js");
  assert.match(chat, /if \(reports && kind === "chat" && name && from > 0\) p\.append\(reports\.flag\(from, name\)\);/);
  assert.match(index, /mine \|\| m\.sys \? 0 : m\.id\);/, "never on your own line, never on the world's");
  assert.match(index, /reports\.wire\(chat\.els\.log\);/);
  assert.match(index, /case "reported":\s+if \(!reports\.heard\(m\)\) chat\.add\("sys", REPORT_DONE\);/);
  assert.match(index, /if \(!reports\.refused\(m\)\) chat\.refusal\(m\);/);
  assert.match(panels, /ctx\.reports\.wire\(log\);/, "the Menu's copy of the log answers its 🚩s");
  assert.match(panels, /meta-soc-flag[^\n]+onclick: \(\) => askReport\(p\.id, t\.name\)/);
  assert.match(read("js/engine/hud.js"), /\/report #12 tells the moderators/);
  // the 🚩 shows only where a press can reach it: the open history and the Menu's chat (the folded dock takes no presses)
  const css = read("css/meta-social.css");
  assert.match(css, /\.meta-chat-flag \{ display: none;/);
  assert.match(css, /\.meta-chat\[data-state="expanded"\] \.meta-chat-flag, \.meta-soc-log \.meta-chat-flag \{ display: inline-block; \}/);
  // and the server takes the same message
  assert.match(read("../meta/world.mjs"), /case "report":/);
});

test("the guide says what the chat hides and how to report; a guest who can't chat reads one sentence", () => {
  const about = read("js/engine/about-content.js");
  assert.match(about, /slurs and strong swearing shown as •••/);
  assert.match(about, /press the 🚩 on their line \(or type \/report #12\)/);
  assert.doesNotMatch(about.split("\n").find((l) => l.includes("Press T to chat")), /never written to disk/, "a reported player's last lines are kept 30 days (PRIVACY.md)");
  assert.match(read("../PRIVACY.md"), /chat_reports/);
  // the page's fallback is the server's sentence, word for word
  assert.match(read("../meta/world.mjs"), /err\(pl, "guest", "Sign in with SendRH\.com to chat\."\)/);
  assert.match(read("js/meta/social/chat.js"), /guest: `\$\{SIGN_UP\} to chat\.`,/);
  assert.match(read("js/engine/guest-words.js"), /export const SIGN_UP = "Sign in with SendRH\.com";/);
});

test("the question's ✕ is 44 px to a finger, drawn at 32", () => {
  const css = readFileSync(new URL("../../public/css/meta-social.css", import.meta.url), "utf8");
  assert.match(css, /\.meta-report-x \{ position: relative; min-width: 32px; min-height: 32px;/);
  assert.match(css, /\.meta-report-x::before \{ content: ""; position: absolute; inset: -6px; \}/);
  // (the 🚩 itself: 44 wide to a finger, no taller than its chat line)
  assert.match(css, /\.meta-chat-flag::before \{ content: ""; position: absolute; inset: -4px -8px; \}/);
});
