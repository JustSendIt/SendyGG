// game/ops/update-live.sh's rehearsal checks against the lines the server really logs: the "replayed with divergences"
// failure matches the replay's own divergence line (game/server.mjs), never another WARNING such as the Sendlings
// keeper's lag alarm (a crack waiting for stock after a restart is not a divergence: R37), run with grep as the script
// runs it; the storage rule's gate step skips what the copy's save already applied (R5); and the live step
// (game/ops/live-switch.sh) rolls back on any failure, against a scratch live checkout, plist and launchctl (T20).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import path from "node:path";
import { FRONT, OPS, liveWorld } from "./live-fixture.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const script = readFileSync(path.join(ROOT, "game", "ops", "update-live.sh"), "utf8");

/** The grep pattern of the script line that fails with `message` ($VARIABLES resolved from the script's assignments). */
function failPattern(message) {
  const line = script.split("\n").find((l) => l.includes(`fail "${message}"`) && /grep -q/.test(l));
  assert.ok(line, `update-live.sh has a grep that fails with "${message}"`);
  let pattern = /grep -q (?:-- )?"([^"]+)"/.exec(line)?.[1];
  assert.ok(pattern, `a quoted pattern in: ${line}`);
  pattern = pattern.replace(/\$\{?(\w+)\}?/g, (_, name) => {
    const m = new RegExp(`^${name}="([^"]*)"`, "m").exec(script);
    assert.ok(m, `update-live.sh assigns ${name}`);
    return m[1];
  });
  return pattern;
}

/** A server log line from a template literal of `file` that contains `marker`, every ${…} filled with "1". */
function logLine(file, marker) {
  const src = readFileSync(path.join(ROOT, file), "utf8");
  const m = [...src.matchAll(/log\(`([^`]*)`\)/g)].find((x) => x[1].includes(marker));
  assert.ok(m, `${file} logs a line with "${marker}"`);
  return m[1].replace(/\$\{[^}]*\}/g, "1");
}

/** Does grep (as the script runs it) find `pattern` in a log made of `lines`? */
function grepFinds(pattern, lines) {
  const dir = mkdtempSync(path.join(tmpdir(), "update-live-grep-"));
  try {
    const f = path.join(dir, "after.log");
    writeFileSync(f, lines.join("\n") + "\n");
    const r = spawnSync("grep", ["-q", "--", pattern, f]);
    assert.ok(r.status === 0 || r.status === 1, `grep ran (${r.status}: ${r.stderr})`);
    return r.status === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("R37: the rehearsal fails on the replay's divergence line, and only shows the keeper's lag WARNING", () => {
  const pattern = failPattern("the upgraded copy replayed with divergences");
  const diverged = logLine("game/server.mjs", "saved blocks replayed differently");
  const keeper = logLine("game/meta/sendlings.mjs", "WARNING: sendlings keeper:");
  const restored = "[server] restored 1200 blocks; chain is at block 1300";
  assert.equal(grepFinds(pattern, [restored, diverged]), true, `"${pattern}" finds: ${diverged}`);
  assert.equal(grepFinds(pattern, [restored, keeper]), false, `"${pattern}" must not fail the rehearsal on: ${keeper}`);
  assert.equal(grepFinds(pattern, [restored]), false);
  // the lines are still shown in the rehearsal's output
  assert.match(script, /grep -E "restored\|WARNING" "\$WORK\/after\.log"/);
});

test("R5: the storage rule's gate step skips the replaces the copy's save already applied", () => {
  const line = script.split("\n").find((l) => !l.trimStart().startsWith("#") && l.includes("game/tools/storage-rule.mjs --check"));
  assert.ok(line, "update-live.sh runs the storage rule");
  assert.match(line, /--applied-from "\$COPY\/world\.json"/);
  assert.ok(script.indexOf(line) > script.indexOf('cp -a "$SAVE" "$COPY"'), "after the save is copied");
  // every rehearsal step runs on that same copy (REHEARSE_SAVE: a kept one, for a later commit on top of the first)
  const serves = script.split("\n").filter((l) => /^serve_once /.test(l));
  assert.equal(serves.length, 3);
  for (const l of serves) assert.match(l, /^serve_once "\$WORK\/tree" "\$COPY" /);
  assert.match(script, /REHEARSE_SAVE is for rehearsals only: add --rehearse-only/);
  assert.match(script, /\[ "\$REHEARSE_SAVE" -ef "\$SAVE" \] && fail "REHEARSE_SAVE is the live save itself"/);
});

// ---------------------------------------------------------------------------------------------------------------
// T20: the live step (game/ops/live-switch.sh) hands sendy.gg from one server to the next with no downtime (the next
// server stands by beside the live one, the relay holds new connections through the handover), and rolls back on any
// failure once the live server has stopped, against a scratch live checkout, plists, relay and launchctl
// (live-fixture.mjs)
// ---------------------------------------------------------------------------------------------------------------

const lastLine = (r) => r.stderr.trim().split("\n").filter((l) => l.startsWith("update-live:")).at(-1) ?? "";
const runsOf = (w) => w.read(path.join(w.ctl, "runs"));
const short = (sha) => sha.slice(0, 7);
const loaded = (w, label) => w.launchctl("print", `gui/501/${label}`).status === 0;

/** sendy.gg as it was before the first switch: the one LaunchAgent at the old commit on the front port, no relay. */
function legacyAgain(w, r, why) {
  assert.equal(r.status, 3, `${r.stdout}\n${r.stderr}`);
  assert.deepEqual(w.serving(), { version: "old", port: FRONT }, "the old server listens on the front port again");
  assert.equal(w.plistValue(w.plist, "Label"), "com.sendy.public");
  assert.equal(lstatSync(w.live).isSymbolicLink(), false, "~/sendy-live is its own folder again");
  assert.equal(w.head(), w.old);
  assert.deepEqual([w.mark("artifacts"), w.mark("node_modules")], ["old", "old"]);
  assert.equal(existsSync(w.relayPlist), false, "the relay is gone: the old server has the front port");
  assert.equal(existsSync(path.join(w.slots, "com.sendy.relay.plist")), false, "its staged plist too");
  assert.equal(existsSync(path.join(w.save, `deploy-upgrade-${w.next}`)), false, "no upgrade left asked for");
  assert.equal(loaded(w, "com.sendy.relay"), false);
  assert.equal(loaded(w, "com.sendy.public.b"), false, "the new server is stopped");
  assert.equal(existsSync(path.join(w.dir, "half")), false, "the switch ended (rolled back): nothing half-done left");
  assert.equal(existsSync(path.join(w.slots, "switch")), false);
  assert.match(lastLine(r), new RegExp(`^update-live: ${why}.*; rolled back: sendy\\.gg runs ${short(w.old)} again, and the live save keeps what the upgrade sent before it stopped`));
}

test("T20: the first switch sets up the relay and the two live folders, and sendy.gg never stops serving: the next server stands by first, then takes the save over", (t) => {
  const w = liveWorld();
  t.after(w.done);
  const half = path.join(w.dir, "half");
  // the SendRH.com client the live folder holds outside git (gate/config.mjs reads it beside the code)
  mkdirSync(path.join(w.live, "game", ".public-connect"), { mode: 0o700 });
  writeFileSync(path.join(w.live, "game", ".public-connect", "sendrh-client.json"), '{"id":"x"}\n', { mode: 0o600 });
  const r = w.run({ SENDY_LIVE_HALF: half });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.deepEqual(w.calls(), [`bootstrap gui/501 com.sendy.public.b ${short(w.next)} artifacts=new node_modules=new`, "bootout gui/501/com.sendy.public", "bootstrap gui/501 com.sendy.relay"], "the next server started before the live one stopped");
  // the live server (from before save-lock.mjs) took no lock: the switch wrote it one, so the next one stood by
  const lockedFor = /the live server \((\d+)\) had no lock on the save: written for it \(this Mac's boot: (\d+)\)/.exec(r.stdout);
  assert.ok(lockedFor, r.stdout);
  // with this Mac's boot as save-lock.mjs reads it (a lock from another boot is stale)
  assert.ok(Math.abs(Number(lockedFor[2]) - Math.round(Date.now() / 1000 - os.uptime())) < 120, `the lock's boot ${lockedFor[2]} is this boot`);
  const log = w.read(path.join(w.dir, "logs-b", "server.log"));
  assert.ok(log.includes("standing by") && log.indexOf("standing by") < log.indexOf("is running at"), log);
  assert.equal(w.read(path.join(w.live, "game", ".public-connect", "sendrh-client.json")), '{"id":"x"}\n', "the SendRH.com client came along");
  assert.equal(statSync(path.join(w.live, "game", ".public-connect", "sendrh-client.json")).mode & 0o777, 0o600);
  assert.equal(existsSync(path.join(w.save, `deploy-upgrade-${w.next}`)), false, "the upgrade asked for once, and taken");
  assert.deepEqual(w.serving(), { version: "new", port: FRONT + 2 });
  assert.equal(w.backend(), String(FRONT + 2), "the relay passes connections to it");
  // the relay: the new build's, sandboxed, on the front port
  assert.equal(w.plistValue(w.relayPlist, "Label"), "com.sendy.relay");
  assert.equal(w.plistValue(w.relayPlist, "EnvironmentVariables.RELAY_PORT"), String(FRONT));
  assert.equal(w.plistValue(w.relayPlist, "ProgramArguments.0"), "/usr/bin/sandbox-exec");
  assert.ok(execFileSync("plutil", ["-p", w.relayPlist], { encoding: "utf8" }).includes(`"SLOT_B=${FRONT + 2}"`), "its sandbox reaches the two slots' ports only");
  assert.equal(existsSync(path.join(w.slots, "com.sendy.relay.plist")), false, "installed at the end, not before");
  for (const f of ["relay.mjs", "relay.sb"]) assert.equal(w.read(path.join(w.relayDir, f)), w.read(path.join(w.proj, "game", "ops", f)));
  // the folders: ~/sendy-live is the link to the live one; the old checkout is slot a, untouched
  assert.equal(readlinkSync(w.live), `${w.live}-b`);
  assert.equal(w.head(), w.next);
  assert.deepEqual([w.mark("artifacts"), w.mark("node_modules")], ["new", "new"]);
  assert.equal(w.read(path.join(w.live, "game", ".build")).trim(), w.next, "the build /api/config names");
  assert.equal(w.head(`${w.live}-a`), w.old);
  assert.equal(w.mark("artifacts", `${w.live}-a`), "old");
  // the plists: the installed one is the live slot's (no upgrade on its next start); slot a's waits
  const v = (f, k) => w.plistValue(f, k);
  assert.deepEqual([v(w.plist, "Label"), v(w.plist, "WorkingDirectory"), v(w.plist, "EnvironmentVariables.PORT"), v(w.plist, "EnvironmentVariables.FRONT_PORT"), v(w.plist, "EnvironmentVariables.PUBLIC_LOGS"), v(w.plist, "EnvironmentVariables.PRACTICE_UPGRADE")], ["com.sendy.public.b", `${w.live}-b`, String(FRONT + 2), String(FRONT), path.join(w.dir, "logs-b"), ""]);
  const a = path.join(w.slots, "com.sendy.public.a.plist");
  for (const f of [w.plist, a]) assert.equal(v(f, "ProcessType"), "Interactive", "players wait for it: never behind the tests and renders on this Mac");
  assert.deepEqual([v(a, "Label"), v(a, "WorkingDirectory"), v(a, "EnvironmentVariables.PORT"), v(a, "EnvironmentVariables.PUBLIC_LOGS"), v(a, "EnvironmentVariables.SEND_GAME_SAVE")], ["com.sendy.public.a", `${w.live}-a`, String(FRONT + 1), path.join(w.dir, "logs-a"), w.save]);
  assert.equal(v(w.plist, "StandardOutPath"), path.join(w.dir, "logs-b", "launchd.log"), "launchd's own log in the slot's log folder");
  assert.equal(v(a, "StandardOutPath"), path.join(w.dir, "logs-a", "launchd.log"));
  assert.equal(runsOf(w).trim(), `upgrade run new FRONT_PORT=${FRONT}`, "the upgrade ran once, as the new server took the save");
  assert.equal(existsSync(half), false);
  assert.equal(existsSync(path.join(w.slots, "switch")), false);
});

test("T19b: a server launchd holds back (short of memory) is started by name, and the switch goes on", (t) => {
  const w = liveWorld();
  t.after(w.done);
  writeFileSync(path.join(w.stub, "hold"), "");
  const r = w.run({ NUDGE_AFTER: "2" });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /launchd holds com\.sendy\.public\.b's start back: starting it by name/);
  assert.deepEqual(w.calls().slice(0, 3), ["held gui/501 com.sendy.public.b", "kickstart gui/501/com.sendy.public.b", `bootstrap gui/501 com.sendy.public.b ${short(w.next)} artifacts=new node_modules=new`]);
  assert.equal(w.calls().filter((c) => c.startsWith("kickstart")).length, 1, "nothing else needed a push");
  assert.deepEqual(w.serving(), { version: "new", port: FRONT + 2 });
});

test("T20: each next switch goes to the other folder behind the relay; artifacts/, node_modules and the relay are renewed only when they changed", (t) => {
  const w = liveWorld();
  t.after(w.done);
  assert.equal(w.run().status, 0);
  const newer = w.commit("newer", "2");
  w.clearCalls();
  let r = w.run({}, undefined, [newer, w.proj]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.deepEqual(w.calls(), [`bootstrap gui/501 com.sendy.public.a ${short(newer)} artifacts=newer node_modules=newer`, "bootout gui/501/com.sendy.public.b"]);
  assert.deepEqual(w.serving(), { version: "newer", port: FRONT + 1 });
  assert.equal(w.backend(), String(FRONT + 1));
  assert.equal(readlinkSync(w.live), `${w.live}-a`);
  assert.equal(w.plistValue(w.plist, "Label"), "com.sendy.public.a");
  assert.equal(w.plistValue(path.join(w.slots, "com.sendy.public.b.plist"), "WorkingDirectory"), `${w.live}-b`);
  // back to b: the lockfile is as b's commit had it, so its node_modules stay; the relay's code changed: it restarts
  const newest = w.commit("newest", "5");
  writeFileSync(path.join(w.proj, "package-lock.json"), '{"v":"2"}\n');
  execFileSync("git", ["-C", w.proj, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qam", "lock as before"]);
  const head = execFileSync("git", ["-C", w.proj, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  w.clearCalls();
  r = w.run({}, undefined, [head, w.proj]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.deepEqual(w.calls(), [`bootstrap gui/501 com.sendy.public.b ${short(head)} artifacts=newest node_modules=new`, "bootout gui/501/com.sendy.public.a", "kickstart gui/501/com.sendy.relay"]);
  assert.equal(w.read(path.join(w.relayDir, "relay.mjs")), w.read(path.join(w.proj, "game", "ops", "relay.mjs")));
  assert.deepEqual(w.serving(), { version: "newest", port: FRONT + 2 });
  assert.ok(newest);
});

test("T20: a next server that never stands by touches nothing: the live one serves on, and the next one is stopped", (t) => {
  for (const [what, setup, more, why] of [
    ["no start", (w) => w.set("start-new", "fail"), { START_WAIT: "3" }, "the next server did not get as far as standing by within 3 s"],
    ["injected", () => {}, { UPDATE_LIVE_INJECT: "checkout" }, "a failure injected once the next folder was ready \\(UPDATE_LIVE_INJECT\\)"],
  ]) {
    const w = liveWorld();
    try {
      setup(w);
      const r = w.run({ SENDY_LIVE_HALF: path.join(w.dir, "half"), ...more });
      assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
      assert.match(lastLine(r), new RegExp(`^update-live: ${why}; nothing was touched: sendy\\.gg runs ${short(w.old)} as before$`));
      assert.deepEqual(w.serving(), { version: "old", port: FRONT });
      assert.ok(!w.calls().includes("bootout gui/501/com.sendy.public"), "the live server was never stopped");
      assert.equal(loaded(w, "com.sendy.public.b"), false);
      assert.equal(existsSync(w.relayPlist), false);
      assert.equal(lstatSync(w.live).isSymbolicLink(), false);
      assert.equal(w.plistValue(w.plist, "Label"), "com.sendy.public");
      assert.equal(existsSync(path.join(w.dir, "half")), false);
    } finally {
      w.done();
    }
    t.diagnostic(`${what}: untouched`);
  }
});

test("T20: in the handover, an upgrade that stops part-way, a refused save, one that never listens, a new server that dies and injected failures all roll back to the server before", (t) => {
  for (const [what, setup, more, why] of [
    ["stopped", (w) => w.set("upgrade", "stop"), {}, "the live upgrade stopped part-way \\(\\[forge\\] upgrade stopped: deploying RallyFacet"],
    ["refused", (w) => w.set("upgrade", "refuse"), {}, "the new server refused the save \\(STOPPED\\)"],
    ["hang", (w) => w.set("upgrade", "hang"), { START_WAIT: "3" }, "the new server did not take the save over and listen within 3 s"],
    ["dies", (w) => w.set("take-new", "fail"), { START_WAIT: "3" }, "the new server did not take the save over and listen within 3 s"],
    ["at the handover", () => {}, { UPDATE_LIVE_INJECT: "start" }, "a failure injected at the handover \\(UPDATE_LIVE_INJECT\\)"],
    ["once it listens", () => {}, { UPDATE_LIVE_INJECT: "upgrade" }, "a failure injected once the new server listened \\(UPDATE_LIVE_INJECT\\)"],
  ]) {
    const w = liveWorld();
    try {
      setup(w);
      legacyAgain(w, w.run({ SENDY_LIVE_HALF: path.join(w.dir, "half"), ...more }), why);
      assert.equal(runsOf(w).trim().split("\n").at(-1), "start old", "the old server's own start, no upgrade");
    } finally {
      w.done();
    }
    t.diagnostic(`${what}: rolled back`);
  }
});

test("T20: once the slots exist, a failed handover rolls back to the old slot behind the relay", (t) => {
  const w = liveWorld();
  t.after(w.done);
  assert.equal(w.run().status, 0);
  const newer = w.commit("newer", "2");
  w.set("upgrade", "stop");
  w.clearCalls();
  const r = w.run({ SENDY_LIVE_HALF: path.join(w.dir, "half") }, undefined, [newer, w.proj]);
  assert.equal(r.status, 3, `${r.stdout}\n${r.stderr}`);
  assert.match(lastLine(r), new RegExp(`rolled back: sendy\\.gg runs ${short(w.next)} again`));
  assert.deepEqual(w.calls(), [`bootstrap gui/501 com.sendy.public.a ${short(newer)} artifacts=newer node_modules=newer`, "bootout gui/501/com.sendy.public.b", "bootout gui/501/com.sendy.public.a", `bootstrap gui/501 com.sendy.public.b ${short(w.next)} artifacts=new node_modules=new`]);
  assert.deepEqual(w.serving(), { version: "new", port: FRONT + 2 });
  assert.equal(w.backend(), String(FRONT + 2));
  assert.equal(readlinkSync(w.live), `${w.live}-b`);
  assert.equal(w.plistValue(w.plist, "Label"), "com.sendy.public.b");
  assert.equal(loaded(w, "com.sendy.relay"), true, "the relay stays in front");
  assert.equal(existsSync(path.join(w.dir, "half")), false);
});

test("T20: when the way back can't bring a server up either, it says so (exit 4) and keeps the mark; the next switch takes the way back first", (t) => {
  const w = liveWorld();
  t.after(w.done);
  const half = path.join(w.dir, "half");
  w.set("take-new", "fail");
  w.set("start-old", "fail");
  const r = w.run({ SENDY_LIVE_HALF: half, START_WAIT: "2" });
  assert.equal(r.status, 4, `${r.stdout}\n${r.stderr}`);
  assert.match(lastLine(r), new RegExp(`the rollback to ${short(w.old)} did not bring a server up .*sendy\\.gg may be down`));
  assert.equal(w.read(half).trim(), `${w.next} ${w.old} rollback failed`);
  assert.equal(w.serving(), null);
  // the next try: the old server can start again, and so can the new one
  w.set("start-old", "ok");
  w.set("take-new", "ok");
  const again = w.run({ SENDY_LIVE_HALF: half, START_WAIT: "10" });
  assert.equal(again.status, 0, `${again.stdout}\n${again.stderr}`);
  assert.match(again.stdout, /an earlier switch did not finish .*rollback failed\): the way back is/);
  assert.match(again.stdout, /the earlier switch is undone/);
  assert.deepEqual(w.serving(), { version: "new", port: FRONT + 2 });
  assert.equal(existsSync(half), false);
});

test("T20: a scratch live checkout never reaches sendy.gg's own relay, slots or plists", (t) => {
  const w = liveWorld();
  t.after(w.done);
  for (const k of ["SENDY_RELAY_DIR", "SENDY_RELAY_PLIST", "SENDY_SLOTS"]) {
    const r = w.run({ [k]: "" });
    assert.equal(r.status, 2, `${k}: ${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /a scratch live checkout .* takes scratch plists, relay and slots too/);
  }
  assert.deepEqual(w.calls(), []);
  assert.deepEqual(w.serving(), { version: "old", port: FRONT });
});

// ---------------------------------------------------------------------------------------------------------------
// U15: the one way back (live-switch.sh --back, update-live.sh --back), the exit-4 text that names it, and update-live.sh
// by hand sharing the deployer's half-done mark and run lock
// ---------------------------------------------------------------------------------------------------------------

/** Live back at the old commit with its own artifacts and node_modules, its server up, the mark gone, nothing upgraded. */
function backAtOld(w, r, half, runsBefore = "") {
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.equal(w.head(), w.old);
  assert.deepEqual([w.mark("artifacts"), w.mark("node_modules")], ["old", "old"]);
  assert.equal(w.serving()?.version, "old");
  assert.equal(existsSync(half), false, "the mark is gone");
  assert.doesNotMatch(runsOf(w).slice(runsBefore.length), /upgrade run/, "no upgrade ran");
  assert.match(lastLine(r), new RegExp(`^update-live: the way back: sendy\\.gg runs ${short(w.old)} again`));
}

test("U15: the exit-4 text names the one way back (update-live.sh --back, after --hold), and --back takes it: the old commit's server on its own folder, nothing else", (t) => {
  const w = liveWorld();
  t.after(w.done);
  const half = path.join(w.dir, "half");
  w.set("take-new", "fail");
  w.set("start-old", "fail");
  const r = w.run({ SENDY_LIVE_HALF: half, START_WAIT: "2" });
  assert.equal(r.status, 4, `${r.stdout}\n${r.stderr}`);
  // the way back named with the checkout to run it from: this script's own (the new build's), never ~/sendy-live's (D5)
  const here = execFileSync("/bin/sh", ["-c", 'cd "$1" && pwd -P', "sh", OPS], { encoding: "utf8" }).trim();
  assert.ok(lastLine(r).includes(`then the one way back is ${here}/update-live.sh --back (this checkout's, the new build's: ~/sendy-live's older commit may have no --back; `), lastLine(r));
  assert.match(lastLine(r), /sendy\.gg may be down: read .*server\.log; then the one way back is \/.*\/update-live\.sh --back \(this checkout's, the new build's: ~\/sendy-live's older commit may have no --back; the old commit and its server again: no build, tests or upgrade; once it works the commit is marked failed, so a --release deploys only a newer push\), after game\/ops\/auto-deploy\.sh --hold if the deployer is still retrying$/);
  // the old server can start again: --back, and nothing of the new commit is tried
  w.set("start-old", "ok");
  const runs = runsOf(w);
  const b = w.run({ SENDY_LIVE_HALF: half, START_WAIT: "5" }, path.join(OPS, "live-switch.sh"), ["--back"]);
  backAtOld(w, b, half, runs);
  assert.equal(runsOf(w).slice(runs.length).trim(), "start old", "only the old commit's own start");
  assert.equal(w.serving().port, FRONT, "on the front port, as before the switch");
});

test("U15: update-live.sh by hand takes the deployer's half-done mark and run lock: --back reads and clears the mark, and a held lock refuses before anything is touched", (t) => {
  const w = liveWorld();
  t.after(w.done);
  const state = path.join(w.dir, "deploy-state");
  mkdirSync(state);
  const half = path.join(state, "live-half");
  const ul = path.join(OPS, "update-live.sh");
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  // a deploy pass (or another run) holds the lock: refused, nothing touched
  const other = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
  t.after(() => other.kill());
  mkdirSync(path.join(state, "run"));
  writeFileSync(path.join(state, "run", "pid"), String(other.pid));
  const held = w.run({ SENDY_DEPLOY_STATE: state }, ul, ["--back"]);
  assert.equal(held.status, 1, `${held.stdout}\n${held.stderr}`);
  assert.match(held.stderr, new RegExp(`the deployer's run lock is held \\(a deploy pass, pid ${other.pid}: .*\\): wait for it to end, or stop new passes with game/ops/auto-deploy\\.sh --hold and wait; nothing was touched`));
  assert.deepEqual(w.calls(), []);
  assert.equal(w.read(path.join(state, "run", "pid")), String(other.pid), "the holder's lock is left alone");
  assert.ok(existsSync(half));
  // the holder is the deployer's pass that runs this (it says so): it goes ahead inside that pass's lock
  const inside = w.run({ SENDY_DEPLOY_STATE: state, SENDY_DEPLOY_PASS_PID: String(other.pid), START_WAIT: "5" }, ul, ["--back"]);
  backAtOld(w, inside, half);
  assert.equal(w.read(path.join(state, "run", "pid")), String(other.pid), "and leaves its lock to it");
  // ...or the holder is this run's parent (a deployer from before SENDY_DEPLOY_PASS_PID, whose pass runs update-live.sh
  // straight): the same
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  writeFileSync(path.join(state, "run", "pid"), String(process.pid));
  backAtOld(w, w.run({ SENDY_DEPLOY_STATE: state, START_WAIT: "5" }, ul, ["--back"]), half);
  assert.equal(w.read(path.join(state, "run", "pid")), String(process.pid));
  // by hand with a dead holder: the lock is taken over, then freed; the default mark is the deployer's
  rmSync(path.join(state, "run"), { recursive: true, force: true });
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  const byHand = w.run({ SENDY_DEPLOY_STATE: state, START_WAIT: "5" }, ul, ["--back"]);
  backAtOld(w, byHand, half);
  assert.equal(existsSync(path.join(state, "run")), false, "the lock is freed after");
  // nothing unfinished: exit 2
  const none = w.run({ SENDY_DEPLOY_STATE: state }, ul, ["--back"]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no half-done mark at .*live-half: no live step is unfinished/);
});

test("V28: a way back taken by hand (update-live.sh --back) marks the unfinished step's commit failed in the deployer's state, as the deployer's own way back does; inside a pass, or with a newer commit marked, it writes nothing", (t) => {
  const w = liveWorld();
  t.after(w.done);
  const state = path.join(w.dir, "deploy-state");
  mkdirSync(state);
  const half = path.join(state, "live-half");
  const failed = path.join(state, "failed");
  const ul = path.join(OPS, "update-live.sh");
  // (a) by hand, an old mark from another commit there (the Nov 11 one, say): the unfinished commit is marked instead
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  writeFileSync(failed, `${"6201d99".padEnd(40, "0")} 2026-11-11T15:15:34Z: update-live stopped\n`);
  const r = w.run({ SENDY_DEPLOY_STATE: state, START_WAIT: "5" }, ul, ["--back"]);
  backAtOld(w, r, half);
  assert.match(w.read(failed), new RegExp(`^${w.next} \\d{4}-\\d\\d-\\d\\dT[\\d:]+Z: the way back was taken by hand \\(update-live\\.sh --back\\): not tried again; the next push is\\n$`));
  assert.match(r.stdout, new RegExp(`${w.next.slice(0, 7)} is marked failed in the deployer's state .*: auto-deploy\\.sh doesn't deploy it again; the next push is`));
  // (b) the way back taken inside the deployer's pass: the pass keeps its own mark (it decides what is failed)
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  rmSync(failed);
  const other = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
  t.after(() => other.kill());
  mkdirSync(path.join(state, "run"));
  writeFileSync(path.join(state, "run", "pid"), String(other.pid));
  backAtOld(w, w.run({ SENDY_DEPLOY_STATE: state, SENDY_DEPLOY_PASS_PID: String(other.pid), START_WAIT: "5" }, ul, ["--back"]), half);
  assert.equal(existsSync(failed), false);
  rmSync(path.join(state, "run"), { recursive: true, force: true });
  // (c) a way back that brings no server up marks nothing (sendy.gg down: the old server isn't running and can't start)
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  w.launchctl("bootout", "gui/501/com.sendy.public");
  w.set("start-old", "fail");
  const down = w.run({ SENDY_DEPLOY_STATE: state, START_WAIT: "2" }, ul, ["--back"]);
  assert.equal(down.status, 4);
  assert.equal(existsSync(failed), false);
  w.set("start-old", "ok");
  // (d) a newer commit already marked failed (a later push the deployer gave up): it keeps its mark. (This project's own
  //     history: the unfinished step names an older commit, the mark one of its descendants.)
  const head = execFileSync("git", ["-C", path.join(OPS, "..", ".."), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const older = execFileSync("git", ["-C", path.join(OPS, "..", ".."), "rev-parse", "HEAD~1"], { encoding: "utf8" }).trim();
  writeFileSync(half, `${older} ${w.old} rollback failed\n`);
  writeFileSync(failed, `${head} 2026-11-24T00:00:00Z: server tests failed\n`);
  backAtOld(w, w.run({ SENDY_DEPLOY_STATE: state, START_WAIT: "5" }, ul, ["--back"]), half);
  assert.equal(w.read(failed), `${head} 2026-11-24T00:00:00Z: server tests failed\n`);
});

test("U15: update-live.sh <commit> by hand names the deployer's half-done mark for its live step, holds the run lock from the start, and frees it when it stops", (t) => {
  const w = liveWorld();
  t.after(w.done);
  const state = path.join(w.dir, "deploy-state");
  mkdirSync(state);
  const half = path.join(state, "live-half");
  writeFileSync(half, `${w.next} ${w.old} rollback failed\n`);
  const ul = path.join(OPS, "update-live.sh");
  // the scratch save has no world.json: the run stops there, after the lock and the mark are read
  const r = w.run({ SENDY_DEPLOY_STATE: state }, ul, ["HEAD"]);
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, new RegExp(`an earlier live step did not finish \\(${w.next} ${w.old} rollback failed\\): this run's live step goes back to the commit it started from if it fails, and clears the mark when it ends cleanly`));
  assert.match(r.stderr, /the live save .* has no world\.json/);
  assert.equal(existsSync(path.join(state, "run")), false, "the lock is freed when it stops");
  assert.ok(existsSync(half), "the mark is only cleared by a live step that ends cleanly");
  // a pass running: refused before anything else
  const other = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
  t.after(() => other.kill());
  mkdirSync(path.join(state, "run"));
  writeFileSync(path.join(state, "run", "pid"), String(other.pid));
  const held = w.run({ SENDY_DEPLOY_STATE: state }, ul, ["HEAD"]);
  assert.equal(held.status, 1);
  assert.match(held.stderr, /the deployer's run lock is held/);
  assert.doesNotMatch(held.stdout + held.stderr, /no world\.json/);
  // --rehearse-only never touches live: it takes no lock (it gets as far as the save check)
  const rehearse = w.run({ SENDY_DEPLOY_STATE: state }, ul, ["HEAD", "--rehearse-only"]);
  assert.match(rehearse.stderr, /has no world\.json/);
  // and a scratch live checkout names no deployer state unless told: the real one's is never read by a rehearsal
  rmSync(path.join(state, "run"), { recursive: true, force: true });
  const scratch = w.run({}, ul, ["--back"]);
  assert.equal(scratch.status, 1);
  assert.match(scratch.stderr, /--back: no half-done mark to read for .* \(set SENDY_DEPLOY_STATE, or SENDY_LIVE_HALF\)/);
});

test("T20: UPDATE_LIVE_INJECT is refused against the installed live checkout or plist, before anything is read or moved", (t) => {
  const w = liveWorld();
  t.after(w.done);
  // HOME is the scratch folder here, so "~/sendy-live" is a scratch path too: nothing real is near this
  const fakeLive = path.join(w.dir, "sendy-live");
  const r = w.run({ SENDY_LIVE: fakeLive, UPDATE_LIVE_INJECT: "upgrade" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /UPDATE_LIVE_INJECT is for rehearsals on a scratch live checkout and plist only/);
  const r2 = w.run({ SENDY_PUBLIC_PLIST: path.join(w.dir, "Library", "LaunchAgents", "com.sendy.public.plist"), UPDATE_LIVE_INJECT: "upgrade" });
  assert.equal(r2.status, 2);
  assert.deepEqual(w.calls(), [], "nothing was stopped or started");
  assert.equal(w.head(), w.old);
});

test("T20: update-live.sh hands its live step to live-switch.sh and passes its exit on; auto-deploy.sh reads that exit", () => {
  const sh = readFileSync(path.join(ROOT, "game", "ops", "update-live.sh"), "utf8");
  assert.match(sh, /"\$OPS\/live-switch\.sh" "\$SHA" "\$PROJECT" \|\| SWITCH=\$\?\n\[ "\$SWITCH" = 0 \] \|\| exit "\$SWITCH"/);
  assert.doesNotMatch(sh, /launchctl|git -C "\$LIVE" checkout/, "update-live.sh itself never moves live or the LaunchAgent");
  const ad = readFileSync(path.join(ROOT, "game", "ops", "auto-deploy.sh"), "utf8");
  assert.match(ad, /SENDY_DEPLOY_PASS_PID=\$\$ SENDY_DEPLOY_STATE="\$STATE" SENDY_LIVE_HALF="\$HALF" "\$BUILD\/game\/ops\/update-live\.sh" "\$TARGET"/);
});
