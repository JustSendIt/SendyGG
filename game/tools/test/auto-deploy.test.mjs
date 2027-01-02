// game/ops/auto-deploy.sh's fetch of GitHub's main (the com.sendy.deploy LaunchAgent runs it every 2 minutes): this
// Mac's resolver now and then can't find github.com for a moment, so a failed fetch is tried again before the pass
// gives up, and the log keeps what git said with any credential masked. Each pass here runs the real script against
// throwaway repos and state, with a stand-in `git` that fails its first fetches the way the resolver does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../ops/auto-deploy.sh");
const GIT = execFileSync("/usr/bin/which", ["git"], { encoding: "utf8" }).trim();
const RESOLVER = "fatal: unable to access 'https://github.com/JustSendIt/SendyGG.git/': Could not resolve host: github.com";

/** A world for one pass: GitHub (a bare repo), the main checkout and live at the same commit, held, in a temp dir. */
function world() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sendy-deploy-test-"));
  const git = (...a) => execFileSync(GIT, ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...a], { cwd: dir, stdio: "pipe" });
  git("init", "-q", "--bare", "-b", "main", "origin.git");
  git("init", "-q", "-b", "main", "repo");
  writeFileSync(path.join(dir, "repo", "a.txt"), "a\n");
  git("-C", "repo", "add", "a.txt");
  git("-C", "repo", "commit", "-q", "-m", "one");
  git("-C", "repo", "remote", "add", "origin", path.join(dir, "origin.git"));
  git("-C", "repo", "push", "-q", "origin", "main");
  const state = path.join(dir, "state");
  mkdirSync(state);
  writeFileSync(path.join(state, "hold"), "a test pass: never deploys\n"); // (it never gets that far: GitHub = live)
  // the stand-in git: its first FAILS fetches fail with SAY (the resolver's words), the rest are the real git's
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(
    path.join(bin, "git"),
    `#!/bin/bash
case " $* " in *" fetch "*)
  n=$(( $(cat "$FETCHES" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$FETCHES"
  if [ "$n" -le "$FAILS" ]; then echo "$SAY" >&2; exit 128; fi;;
esac
exec "${GIT}" "$@"
`,
  );
  chmodSync(path.join(bin, "git"), 0o755);
  const env = ({ fails, say = RESOLVER }) => ({
    PATH: `${bin}:${process.env.PATH}`,
    HOME: dir,
    SENDY_REPO: path.join(dir, "repo"),
    SENDY_LIVE: path.join(dir, "repo"),
    SENDY_BUILD: path.join(dir, "build"),
    SENDY_DEPLOY_STATE: state,
    SENDY_DEPLOY_LOGS: path.join(dir, "logs"),
    SENDY_BRANCH: "main",
    SENDY_FETCH_WAIT: "0",
    FETCHES: path.join(dir, "fetches"),
    LAUNCHCTL: "/usr/bin/false", // (never the real launchctl: these passes don't get as far as reading it)
    FAILS: String(fails),
    SAY: say,
  });
  const pass = ({ args = [], ...o }) => spawnSync("/bin/bash", [SCRIPT, ...args], { encoding: "utf8", env: env(o) });
  const log = () => (existsSync(path.join(dir, "logs", "deploy.log")) ? readFileSync(path.join(dir, "logs", "deploy.log"), "utf8") : "");
  const fetches = () => Number(readFileSync(path.join(dir, "fetches"), "utf8"));
  /** A new commit pushed to GitHub from another clone (main moves on; this checkout's origin/main doesn't know yet). */
  const push = (name) => {
    if (!existsSync(path.join(dir, "other"))) git("clone", "-q", path.join(dir, "origin.git"), "other");
    writeFileSync(path.join(dir, "other", `${name}.txt`), `${name}\n`);
    git("-C", "other", "add", `${name}.txt`);
    git("-C", "other", "commit", "-q", "-m", name);
    git("-C", "other", "push", "-q", "origin", "main");
    return execFileSync(GIT, ["-C", path.join(dir, "other"), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  };
  const originMain = () => execFileSync(GIT, ["-C", path.join(dir, "repo"), "rev-parse", "origin/main"], { encoding: "utf8" }).trim();
  const heldAt = () => (existsSync(path.join(state, "held-at")) ? readFileSync(path.join(state, "held-at"), "utf8").trim() : null);
  return { dir, state, env, pass, log, fetches, push, originMain, heldAt, done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 60 }) };
}

test("auto-deploy: a fetch the resolver drops is tried again, and the pass goes on once it lands", (t) => {
  const w = world();
  t.after(w.done);
  const r = w.pass({ fails: 2 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.fetches(), 3, "two failed tries, then the one that landed");
  assert.equal(r.stderr, "", "git's words go to the log, not to launchd's");
  const lines = w.log().trim().split("\n");
  assert.equal(lines.length, 1, w.log());
  assert.match(lines[0], /fetched origin\/main on try 3 \(the first said: fatal: unable to access 'https:\/\/github\.com\/JustSendIt\/SendyGG\.git\/': Could not resolve host: github\.com\)$/);
  // a pass with nothing new still logs nothing
  const quiet = w.pass({ fails: 0 });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.equal(w.log().trim().split("\n").length, 1, "a first-try fetch adds no line");
});

test("auto-deploy: every try failing ends the pass quietly, with git's words in the log and no credential", (t) => {
  const w = world();
  t.after(w.done);
  const say = "fatal: unable to access 'https://x-access-token:ghs_Secret123@github.com/JustSendIt/SendyGG.git/': Could not resolve host: github.com\nerror: and ghp_AnotherSecret456 on a second line";
  const r = w.pass({ fails: 99, say });
  assert.equal(r.status, 0, "the LaunchAgent sees a clean pass: the next one tries again");
  assert.equal(w.fetches(), 4, "four tries");
  const log = w.log();
  assert.equal(log.trim().split("\n").length, 1, log);
  assert.match(log, /could not fetch origin\/main after 4 tries \(git: fatal: unable to access 'https:\/\/\*\*\*@github\.com\/JustSendIt\/SendyGG\.git\/': Could not resolve host: github\.com error: and ghp_\*\*\* on a second line\): trying again next pass/);
  assert.doesNotMatch(log, /Secret123|AnotherSecret456|x-access-token/);
});

test("T19: a fetch that lands on a later try brings main's new commit, and that commit is what the pass acts on", (t) => {
  const w = world();
  t.after(w.done);
  const before = w.originMain();
  const next = w.push("two"); // pushed after the world was set up: only a landing fetch can see it
  assert.notEqual(next, before);
  assert.equal(w.originMain(), before, "this checkout's origin/main is still the old commit");
  const r = w.pass({ fails: 2 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.fetches(), 3);
  assert.equal(w.originMain(), next, "the third try fetched it");
  // held (the world holds deploys): the pass names the NEW commit as the one that waits, after the landing line
  assert.equal(w.heldAt(), next, "state/held-at is the commit the landing fetch brought, not the stale origin/main");
  const lines = w.log().trim().split("\n");
  assert.equal(lines.length, 2, w.log());
  assert.match(lines[0], /fetched origin\/main on try 3 \(the first said: .*Could not resolve host: github\.com\)$/);
  assert.match(lines[1], /held \(a test pass: never deploys\): [0-9a-f]{7} waits$/);
  assert.ok(lines[1].endsWith(`: ${next.slice(0, 7)} waits`), lines[1]);
});

test("T19: every try failing never names the commit main moved to", (t) => {
  const w = world();
  t.after(w.done);
  const before = w.originMain();
  w.push("two");
  const r = w.pass({ fails: 99 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.fetches(), 4);
  assert.equal(w.originMain(), before, "nothing was fetched");
  assert.equal(w.heldAt(), null, "held-at was never written: the pass didn't see the new commit");
  assert.equal(w.log().trim().split("\n").length, 1, w.log());
});

// ---------------------------------------------------------------------------------------------------------------
// T20: what a pass says, and does next, after each way update-live.sh can end (its exit: 0 live, 1-2 nothing touched,
// 3 rolled back, 4 the rollback failed, 5 live but the public check failed). A whole pass, deployable: main moved
// past live, no hold; npm, npx (the build) and node (the server tests) are stand-ins that pass, and the commit's own
// game/ops/update-live.sh is a stand-in that ends as told (and moves live, as the real one does, when it succeeds).
// ---------------------------------------------------------------------------------------------------------------

const FAKE_UPDATE_LIVE = `#!/bin/bash
# a stand-in for game/ops/update-live.sh (auto-deploy.test.mjs): it ends as CTL says and leaves live as the real one
# would (live-switch.sh: a rollback goes to the commit the half-done mark names; --back is the way back alone)
echo "update-live $* pass=\${SENDY_DEPLOY_PASS_PID:-} state=\${SENDY_DEPLOY_STATE:-} half=\${SENDY_LIVE_HALF:-}" >>"$CTL/calls"
old() { if [ -f "$SENDY_LIVE_HALF" ]; then cut -d' ' -f2 "$SENDY_LIVE_HALF"; else git -C "$SENDY_LIVE" rev-parse HEAD; fi; }
if [ "$1" = --back ]; then
  [ -f "$SENDY_LIVE_HALF" ] || { echo "update-live: --back: no half-done mark" >&2; exit 2; }
  rc="$(cat "$CTL/back-rc" 2>/dev/null || echo 0)"
  if [ "$rc" = 0 ]; then
    git -C "$SENDY_LIVE" checkout -q --detach "$(old)"; rm -f "$SENDY_LIVE_HALF"
    echo "update-live: the way back: sendy.gg runs $(git -C "$SENDY_LIVE" rev-parse --short=7 HEAD) again" >&2
  else
    echo "update-live: the way back to $(old | cut -c1-7) did not bring a server up either" >&2
  fi
  exit "$rc"
fi
rc="$(cat "$CTL/rc")"
[ -s "$CTL/sleep" ] && sleep "$(cat "$CTL/sleep")" # a live step that takes a while
[ -s "$CTL/say" ] && echo "update-live: $(cat "$CTL/say")" >&2
case "$rc" in
  0 | 5) git -C "$SENDY_LIVE" checkout -q --detach "$1"; rm -f "$SENDY_LIVE_HALF" ;;
  3) git -C "$SENDY_LIVE" checkout -q --detach "$(old)"; rm -f "$SENDY_LIVE_HALF" ;;
  4) echo "$1 $(old) rollback failed" >"$SENDY_LIVE_HALF.new"; mv "$SENDY_LIVE_HALF.new" "$SENDY_LIVE_HALF" ;;
esac
exit "$rc"
`;

function deployWorld() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sendy-deploy-pass-"));
  const git = (...a) => execFileSync(GIT, ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...a], { cwd: dir, stdio: "pipe", encoding: "utf8" }).trim();
  git("init", "-q", "--bare", "-b", "main", "origin.git");
  git("init", "-q", "-b", "main", "repo");
  mkdirSync(path.join(dir, "repo", "game", "ops"), { recursive: true });
  writeFileSync(path.join(dir, "repo", "game", "ops", "update-live.sh"), FAKE_UPDATE_LIVE);
  chmodSync(path.join(dir, "repo", "game", "ops", "update-live.sh"), 0o755);
  writeFileSync(path.join(dir, "repo", "package-lock.json"), "{}\n");
  writeFileSync(path.join(dir, "repo", "a.txt"), "a\n");
  git("-C", "repo", "add", "-A");
  git("-C", "repo", "commit", "-q", "-m", "one");
  git("-C", "repo", "remote", "add", "origin", path.join(dir, "origin.git"));
  git("-C", "repo", "push", "-q", "origin", "main");
  const old = git("-C", "repo", "rev-parse", "HEAD");
  git("-C", "repo", "worktree", "add", "-q", "--detach", path.join(dir, "live"), old); // as ~/sendy-live is ~/SendSolidityTest's
  // main moves on: commit two, from another clone
  git("clone", "-q", path.join(dir, "origin.git"), "other");
  writeFileSync(path.join(dir, "other", "b.txt"), "b\n");
  git("-C", "other", "add", "b.txt");
  git("-C", "other", "commit", "-q", "-m", "two");
  git("-C", "other", "push", "-q", "origin", "main");
  const next = git("-C", "other", "rev-parse", "HEAD");
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  for (const [name, body] of [
    ["npm", '#!/bin/bash\necho "npm $*" >>"$CTL/calls"\nmkdir -p node_modules\nexit 0\n'],
    ["npx", '#!/bin/bash\necho "npx $*" >>"$CTL/calls"\nexit 0\n'],
    // the server tests: the whole run prints CTL/node-say and exits CTL/node-rc; a retry of named files (one at a
    // time) exits CTL/node-retry-rc
    [
      "node",
      '#!/bin/bash\necho "node $*" >>"$CTL/calls"\ncase " $* " in *" --test-concurrency=1 "*)\n  # (a list of exits, one a run, the last one from then on)\n  set -- $(cat "$CTL/node-retry-rc" 2>/dev/null || echo 0); rc=$1; shift; [ $# -eq 0 ] || echo "$*" >"$CTL/node-retry-rc"\n  [ "$rc" = 0 ] || cat "$CTL/node-retry-say" 2>/dev/null\n  exit "$rc" ;;\nesac\ncat "$CTL/node-say" 2>/dev/null\nexit "$(cat "$CTL/node-rc" 2>/dev/null || echo 0)"\n',
    ],
    // sendy.gg's LaunchAgent as the deployer reads it (launchctl print): loaded, unless CTL/agent says "down". Never the
    // real launchctl
    ["launchctl", '#!/bin/bash\n[ "$1" = print ] || { echo "launchctl stand-in: only print" >&2; exit 64; }\necho "launchctl $*" >>"$CTL/launchctl"\n[ "$(cat "$CTL/agent" 2>/dev/null)" = down ] && exit 113\nexit 0\n'],
  ]) {
    writeFileSync(path.join(bin, name), body);
    chmodSync(path.join(bin, name), 0o755);
  }
  const ctl = path.join(dir, "ctl");
  const state = path.join(dir, "state");
  mkdirSync(ctl);
  mkdirSync(state);
  const pass = ({ rc, say, args = [], env = {} }) => {
    writeFileSync(path.join(ctl, "rc"), String(rc));
    writeFileSync(path.join(ctl, "say"), say);
    return spawnSync("/bin/bash", [SCRIPT, ...args], {
      encoding: "utf8",
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        HOME: dir,
        CTL: ctl,
        SENDY_REPO: path.join(dir, "repo"),
        SENDY_LIVE: path.join(dir, "live"),
        SENDY_BUILD: path.join(dir, "build"),
        SENDY_DEPLOY_STATE: state,
        SENDY_DEPLOY_LOGS: path.join(dir, "logs"),
        SENDY_PUBLIC_PLIST: path.join(dir, "no.plist"),
        SENDY_PUBLIC_LABEL: "gui/501/com.sendy.public",
        LAUNCHCTL: path.join(bin, "launchctl"),
        SENDY_BRANCH: "main",
        SENDY_FETCH_WAIT: "0",
        DEPLOY_MIN_GAP: "0",
        DEPLOY_CALM_WAIT: "0", // (a file that fails again is run again at once, whatever this Mac is doing)
        HEAVY_MAX_LOAD: "100000",
        ...env,
      },
    });
  };
  const log = () => (existsSync(path.join(dir, "logs", "deploy.log")) ? readFileSync(path.join(dir, "logs", "deploy.log"), "utf8") : "");
  const lines = () => log().trim().split("\n").filter(Boolean);
  const stateOf = (f) => (existsSync(path.join(state, f)) ? readFileSync(path.join(state, f), "utf8").trim() : null);
  const liveAt = () => git("-C", "live", "rev-parse", "HEAD");
  /** What the stand-ins were asked to do (npm, npx, node, update-live), and a fresh list from here on. */
  const calls = () => (existsSync(path.join(ctl, "calls")) ? readFileSync(path.join(ctl, "calls"), "utf8").trim().split("\n").filter(Boolean) : []);
  const clearCalls = () => rmSync(path.join(ctl, "calls"), { force: true });
  const set = (name, value) => writeFileSync(path.join(ctl, name), String(value));
  const runlog = () => readFileSync(path.join(dir, "logs", `${next.slice(0, 7)}.log`), "utf8");
  /** The main checkout learns commit two (as a pass's fetch would), so live can be checked out at it. */
  const fetched = () => git("-C", "repo", "fetch", "-q", "origin", "main");
  /** Another commit pushed to GitHub's main from the other clone (the owner's fix, say): its full hash. */
  const push = (name) => {
    writeFileSync(path.join(dir, "other", `${name}.txt`), `${name}\n`);
    git("-C", "other", "add", `${name}.txt`);
    git("-C", "other", "commit", "-q", "-m", name);
    git("-C", "other", "push", "-q", "origin", "main");
    return git("-C", "other", "rev-parse", "HEAD");
  };
  return { dir, ctl, state, old, next, pass, log, lines, stateOf, liveAt, calls, clearCalls, set, runlog, fetched, push, done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 60 }) };
}

test("T20: a pass whose update-live rolled back (exit 3) says so, not 'unchanged', and doesn't try that commit again", (t) => {
  const w = deployWorld();
  t.after(w.done);
  const r = w.pass({ rc: 3, say: "the live upgrade stopped part-way (x); rolled back: sendy.gg runs abc1234 again" });
  assert.equal(r.status, 1, r.stderr);
  const last = w.lines().at(-1);
  assert.match(last, new RegExp(`NOT deployed ${w.next.slice(0, 7)}: update-live stopped in its live step \\(update-live: the live upgrade stopped part-way \\(x\\); rolled back: sendy\\.gg runs abc1234 again\\) \\(rolled back: sendy\\.gg runs ${w.old.slice(0, 7)} again; the live save keeps what the upgrade sent before it stopped; see `));
  assert.doesNotMatch(last, /the live world is unchanged/);
  assert.match(w.stateOf("failed"), new RegExp(`^${w.next} `));
  const n = w.lines().length;
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 0);
  assert.equal(w.lines().length, n, "a failed commit is not tried again (the next push is)");
  assert.equal(w.liveAt(), w.old);
});

test("T20 D3: a pass whose update-live could not roll back (exit 4) keeps the half-done mark; the next pass takes the way back first (sendy.gg is down), the one after gives the commit its retry", (t) => {
  const w = deployWorld();
  t.after(w.done);
  const r = w.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" });
  assert.equal(r.status, 1, r.stderr);
  assert.match(w.lines().at(-1), new RegExp(`NOT deployed ${w.next.slice(0, 7)}: update-live stopped in its live step and could not roll back \\(update-live: the rollback to abc1234 did not bring a server up\\): sendy\\.gg may be down; the next attempt \\(at least 0 minutes from this one\\) tries it once more`));
  assert.equal(w.stateOf("failed"), null, "not marked failed: it is tried again");
  assert.match(w.stateOf("live-half"), /rollback failed$/);
  // the next pass: the way back first, before any gate, no build or tests (D3)
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 1);
  assert.deepEqual(heavy(w.calls()), []);
  assert.ok(w.lines().some((l) => /the last live step did not finish \(.* rollback failed\): sendy\.gg may be down or part-way; taking the way back first \(update-live\.sh --back\), then [0-9a-f]{7} is tried once more/.test(l)), w.lines().join("\n"));
  assert.match(w.lines().at(-1), new RegExp(`the way back: sendy\\.gg runs ${w.old.slice(0, 7)} again .*; ${w.next.slice(0, 7)} is tried once more at a later pass, behind the deploy gap and a calm machine$`));
  assert.equal(w.liveAt(), w.old);
  assert.equal(w.stateOf("live-half"), null);
  assert.equal(w.stateOf("retry-of"), w.next, "its retry is owed");
  assert.equal(w.stateOf("failed"), null);
  // then its retry, behind the usual gates: live
  const r3 = w.pass({ rc: 0, say: "live: ok" });
  assert.equal(r3.status, 0, r3.stderr);
  assert.ok(heavy(w.calls()).length > 0, "the whole pipeline");
  assert.match(w.lines().at(-1), new RegExp(`LIVE: ${w.next.slice(0, 7)} is on sendy\\.gg$`));
  assert.equal(w.stateOf("retry-of"), null);
  // and then it is done: a quiet pass
  const n = w.lines().length;
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 0);
  assert.equal(w.lines().length, n);
});

test("T20: a pass that died part-way through the switch (the mark says switching, the LaunchAgent loaded) gets its retry behind the usual gates, even with live's checkout at the target", (t) => {
  const w = deployWorld();
  t.after(w.done);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} switching\n`);
  w.fetched();
  execFileSync(GIT, ["-C", path.join(w.dir, "live"), "checkout", "-q", "--detach", w.next]);
  const r = w.pass({ rc: 0, say: "live: ok" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(w.lines().some((l) => /the last live step did not finish \(.* switching\): sendy\.gg may be down or part-way; trying [0-9a-f]{7} once more/.test(l)), w.lines().join("\n"));
  assert.match(w.lines().at(-1), new RegExp(`LIVE: ${w.next.slice(0, 7)} is on sendy\\.gg$`));
  assert.equal(w.stateOf("live-half"), null);
});

test("T20: while the last live step is unfinished, a pass that fails before update-live doesn't call the live world unchanged; a test run that dies is logged", (t) => {
  const w = deployWorld();
  t.after(w.done);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} switching\n`); // (the LaunchAgent loaded: the retry first)
  writeFileSync(path.join(w.ctl, "node-rc"), "1"); // the server tests fail
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 1);
  const failedLine = w.lines().find((l) => /NOT deployed/.test(l));
  assert.match(failedLine, /NOT deployed [0-9a-f]{7}: server tests failed \(the last live step still hasn't finished \(.* switching\): sendy\.gg may be down or part-way; see /);
  assert.doesNotMatch(failedLine, /unchanged/);
  // (and its retry having failed, the way back follows at once: U28)
  assert.match(w.lines().at(-1), new RegExp(`the way back: sendy\\.gg runs ${w.old.slice(0, 7)} again`));
  // and server tests that fail without naming a file (node itself dying, out of memory say) still end in a logged,
  // recorded failure: before, pipefail ended the pass at the retry list, with no line and no mark
  const w2 = deployWorld();
  t.after(w2.done);
  writeFileSync(path.join(w2.ctl, "node-rc"), "134");
  assert.equal(w2.pass({ rc: 0, say: "unused" }).status, 1);
  assert.match(w2.lines().at(-1), /NOT deployed [0-9a-f]{7}: server tests failed \(the live world is unchanged; see /);
  assert.match(w2.stateOf("failed"), new RegExp(`^${w2.next} `));
});

// ---------------------------------------------------------------------------------------------------------------
// U28, U16, U15: the half-done state (live-half) backs off, gives up a commit that fails its retry and then only takes
// the one way back; --status shows it; what a retried commit's log lines say comes from its own attempt; a run of
// update-live.sh by hand holds the run lock, so a pass never starts beside it
// ---------------------------------------------------------------------------------------------------------------

const heavy = (calls) => calls.filter((c) => /^(npm|npx|node) /.test(c));

test("U28: in the half-done state a commit that already failed its retry is not built or tested again: the attempt only takes the way back, and then it is done", (t) => {
  const w = deployWorld();
  t.after(w.done);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} rollback failed\n`);
  writeFileSync(path.join(w.state, "failed"), `${w.next} 2026-11-24T00:00:00Z: server tests failed\n`);
  w.fetched();
  execFileSync(GIT, ["-C", path.join(w.dir, "live"), "checkout", "-q", "--detach", w.next]); // the rollback never got the checkout back
  const r = w.pass({ rc: 0, say: "unused" });
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(heavy(w.calls()), [], "no npm ci, no build, no contract or server tests");
  const ul = w.calls().filter((c) => c.startsWith("update-live "));
  assert.equal(ul.length, 1, w.calls().join("\n"));
  assert.match(ul[0], new RegExp(`^update-live --back pass=\\d+ state=${w.state.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} half=.*/live-half$`), "inside this pass's lock, with the deployer's mark");
  const lines = w.lines();
  assert.ok(lines.some((l) => /the last live step did not finish \(.* rollback failed\): sendy\.gg may be down or part-way; taking the way back to the commit it started from/.test(l)), lines.join("\n"));
  assert.match(lines.at(-1), new RegExp(`the way back: sendy\\.gg runs ${w.old.slice(0, 7)} again \\(update-live: the way back: sendy\\.gg runs ${w.old.slice(0, 7)} again\\); ${w.next.slice(0, 7)} stays failed \\(not retried; the next push is\\)$`));
  assert.equal(w.liveAt(), w.old);
  assert.equal(w.stateOf("live-half"), null);
  assert.match(w.stateOf("failed"), new RegExp(`^${w.next} `), "still failed: the next push is tried, not this one");
  // done: the next pass is quiet and touches nothing
  const n = w.lines().length;
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 0);
  assert.equal(w.lines().length, n);
  assert.deepEqual(w.calls(), []);
});

test("U28 V26: a way back that can't bring a server up keeps the mark and is taken again DEPLOY_BACK_GAP later, never the whole pipeline; it waits for no deploy gap, no calm machine and no deploy slot", (t) => {
  const w = deployWorld();
  t.after(w.done);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} rollback failed\n`);
  writeFileSync(path.join(w.state, "failed"), `${w.next} 2026-11-24T00:00:00Z: server tests failed\n`);
  w.set("back-rc", 4);
  // a busy machine, a deploy just made, the last attempt a minute ago and another deploy's slot held: none of it
  // stands in the way back's way (V26)
  const busy = { DEPLOY_MIN_GAP: "3600", DEPLOY_BACK_GAP: "3600", HEAVY_MAX_LOAD: "0" };
  writeFileSync(path.join(w.state, "deployed-at"), String(Math.floor(Date.now() / 1000) - 60));
  writeFileSync(path.join(w.state, "attempt-at"), String(Math.floor(Date.now() / 1000) - 60));
  const other = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
  t.after(() => other.kill());
  mkdirSync(path.join(w.dir, ".config", "sendy-heavy", "deploy"), { recursive: true });
  writeFileSync(path.join(w.dir, ".config", "sendy-heavy", "deploy", "pid"), String(other.pid));
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 1);
  assert.match(w.lines().at(-1), /the way back did not bring a server up either \(update-live: the way back to [0-9a-f]{7} did not bring a server up either\): sendy\.gg may be down; the next pass takes it again at least 60 minutes after this one/);
  assert.match(w.stateOf("live-half"), /rollback failed$/);
  assert.deepEqual(heavy(w.calls()), []);
  assert.ok(Math.abs(Number(w.stateOf("back-at")) - Date.now() / 1000) < 30, "the failed way back's end is recorded");
  assert.match(w.runlog(), /== attempt .* \(the way back only\)\n/);
  // the next tick, minutes later: it waits (said once), nothing run
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 0);
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 0);
  assert.deepEqual(w.calls(), []);
  assert.equal(w.lines().filter((l) => /waits: the last way back was under 60 minutes ago/.test(l)).length, 1, w.lines().join("\n"));
  // an hour on, the old server can start again: the way back, still on the busy machine, and still no build or tests
  writeFileSync(path.join(w.state, "back-at"), String(Math.floor(Date.now() / 1000) - 3700));
  w.set("back-rc", 0);
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 1);
  assert.deepEqual(heavy(w.calls()), []);
  assert.match(w.lines().at(-1), new RegExp(`the way back: sendy\\.gg runs ${w.old.slice(0, 7)} again`));
  assert.equal(w.stateOf("live-half"), null);
  assert.equal(w.stateOf("back-at"), null);
});

test("V26: in the half-done state the next attempt is spaced from the end of the last one, not its start", (t) => {
  const w = deployWorld();
  t.after(w.done);
  // a long attempt (its live step takes 5 s here, a pipeline of tens of minutes on sendy.gg): what is recorded is when
  // it ended, and the gap counts from there. (The gap is ten minutes, so a busy Mac that takes long between two passes
  // of this test can't use it up: with a 3 s one it did, 2026-12-13.)
  const gap = { DEPLOY_MIN_GAP: "600" };
  writeFileSync(path.join(w.state, "deployed-at"), "0");
  w.set("sleep", 5);
  const t0 = Math.floor(Date.now() / 1000);
  assert.equal(w.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up", env: gap }).status, 1);
  const ended = Number(w.stateOf("attempt-at"));
  assert.ok(ended >= t0 + 5, `written when the attempt ended (began ${t0}, recorded ${ended})`);
  w.set("sleep", "");
  // (the next pass takes the way back first, D3, which keeps that end for the retry)
  assert.equal(w.pass({ rc: 0, say: "unused", env: gap }).status, 1);
  assert.equal(w.stateOf("retry-of"), w.next);
  assert.equal(Number(w.stateOf("attempt-at")), ended);
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "unused", env: gap }).status, 0);
  assert.deepEqual(w.calls(), [], "no build, no tests: the retry waits");
  assert.ok(w.lines().some((l) => /waits: the last attempt was under 10 minutes ago/.test(l)), w.lines().join("\n"));
  // a successful attempt leaves no mark
  writeFileSync(path.join(w.state, "attempt-at"), String(ended - 3700));
  assert.equal(w.pass({ rc: 0, say: "live: ok", env: gap }).status, 0);
  assert.equal(w.stateOf("attempt-at"), null);
  assert.equal(w.stateOf("live-half"), null);
  assert.equal(w.stateOf("retry-of"), null);
});

test("U28: a retry that ends in a failed rollback again gives the commit up: the next attempt only takes the way back", (t) => {
  const w = deployWorld();
  t.after(w.done);
  assert.equal(w.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.equal(w.stateOf("failed"), null, "the first time: tried once more");
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 1, "(the way back first: D3)");
  w.clearCalls();
  assert.equal(w.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.ok(heavy(w.calls()).length > 0, "the retry: the whole pipeline once more");
  assert.match(w.stateOf("failed"), new RegExp(`^${w.next} .*could not roll back, twice`));
  assert.match(w.lines().at(-1), /its retry stopped in the live step and could not roll back either .* it is not tried again: the next pass takes the way back/);
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 1);
  assert.deepEqual(heavy(w.calls()), [], "the third attempt: the way back only");
  assert.deepEqual(w.calls().map((c) => c.split(" ")[1]), ["--back"]);
  assert.equal(w.liveAt(), w.old);
  assert.equal(w.stateOf("live-half"), null);
});

test("U28: --status shows the half-done state, what the failed mark means in it, and the last attempt", (t) => {
  const w = deployWorld();
  t.after(w.done);
  const status = () => w.pass({ rc: 0, say: "unused", args: ["--status"], env: { DEPLOY_MIN_GAP: "1800" } }).stdout;
  writeFileSync(path.join(w.state, "failed"), `${w.next} x: server tests failed\n`);
  assert.match(status(), /failed: {2}[0-9a-f]{40} x: server tests failed \(not retried; the next push is\)/);
  assert.doesNotMatch(status(), /half:/);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} rollback failed\n`);
  writeFileSync(path.join(w.state, "attempt-at"), "1790000000");
  const s = status();
  assert.match(s, new RegExp(`half: {4}${w.next} ${w.old} rollback failed \\(the last live step did not finish: sendy\\.gg may be down or part-way; the way back by hand: game/ops/update-live\\.sh --back\\)`));
  assert.match(s, /failed: {2}.* \(GitHub's commit, given up: each attempt now only takes the way back, until a server is up or a new push comes\)/);
  assert.match(s, /next: {4}the way back only \(no build or tests\), whatever the machine's load/);
  assert.doesNotMatch(s, /tried:/, "no forward retry comes, so no wait for one (D4)");
  assert.doesNotMatch(s, /not retried; the next push is/);
});

test("D4: --status says what the next pass does about an unfinished live step, and shows the wait for a forward retry only when one comes", (t) => {
  const w = deployWorld();
  t.after(w.done);
  const status = () => w.pass({ rc: 0, say: "unused", args: ["--status"], env: { DEPLOY_MIN_GAP: "1800" } }).stdout;
  writeFileSync(path.join(w.state, "attempt-at"), "1790000000");
  // the rollback failed: the way back first, at once; no "tried" wait
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} rollback failed\n`);
  let s = status();
  assert.match(s, /next: {4}the way back first \(sendy\.gg looks down: the rollback failed\), at once and whatever the machine's load; then the commit's retry/);
  assert.doesNotMatch(s, /tried:/);
  // a pass died mid-switch and the LaunchAgent isn't loaded: the same
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} switching\n`);
  w.set("agent", "down");
  s = status();
  assert.match(s, /next: {4}the way back first \(sendy\.gg looks down: its LaunchAgent isn't loaded\)/);
  assert.doesNotMatch(s, /tried:/);
  // the LaunchAgent loaded but the relay still holding (a handover a restart cut short): the same
  w.set("agent", "loaded");
  mkdirSync(path.join(w.dir, "sendy-relay"), { recursive: true });
  writeFileSync(path.join(w.dir, "sendy-relay", "backend"), "hold\n");
  s = status();
  assert.match(s, /next: {4}the way back first \(sendy\.gg looks down: the relay still holds every connection\)/);
  writeFileSync(path.join(w.dir, "sendy-relay", "backend"), "4801\n");
  // the LaunchAgent loaded: the commit's retry, behind the gap: the wait is shown
  s = status();
  assert.match(s, /next: {4}the commit is tried once more, behind the deploy gap, a calm machine and the deploy slot/);
  assert.match(s, /tried: {3}2026-09-21T\d\d:\d\d:\d\dZ \(the end of the last attempt: the next one waits 1800 s after it\)/);
  // a way back first that brought no server up: the retry comes next, and its wait is shown
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} rollback failed\n`);
  writeFileSync(path.join(w.state, "back-at"), "1790000100");
  s = status();
  assert.match(s, /next: {4}the commit is tried once more/);
  assert.match(s, /tried: {3}/);
  // the way back done, the retry owed (no mark any more): shown as the retry
  w.fetched();
  for (const f of ["live-half", "back-at"]) writeFileSync(path.join(w.state, f), ""), rmSync(path.join(w.state, f));
  writeFileSync(path.join(w.state, "retry-of"), `${w.next}\n`);
  s = status();
  assert.match(s, /retry: {3}[0-9a-f]{7} is tried once more \(the way back undid its unfinished live step\), behind the deploy gap/);
  assert.match(s, /tried: {3}.* \(the end of the last attempt: the retry waits 1800 s after it\)/);
});

test("V27: the failed mark is judged against the half-done mark's own commit: an old mark changes nothing, and a newer push into another commit's half-done state gets its first try and its retry", (t) => {
  // (a) --status with an old mark (Nov 11's 6201d99, say) beside this push's unfinished step: shown as what it is
  const w = deployWorld();
  t.after(w.done);
  const status = () => w.pass({ rc: 0, say: "unused", args: ["--status"] }).stdout;
  writeFileSync(path.join(w.state, "failed"), `${"6201d99".padEnd(40, "0")} 2026-11-11T15:15:34Z: update-live stopped\n`);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} switching\n`); // (the LaunchAgent loaded: the retry first)
  const s = status();
  assert.match(s, /failed: {2}6201d99[0-9a-f]* .* \(an older mark: not retried; it changes nothing about the unfinished step\)/);
  assert.doesNotMatch(s, /only takes the way back/);
  //     and the pass with that state tries this push once more (it isn't given up)
  w.fetched();
  const r = w.pass({ rc: 0, say: "live: ok" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(w.lines().some((l) => /trying [0-9a-f]{7} once more/.test(l)), w.lines().join("\n"));
  assert.match(w.lines().at(-1), new RegExp(`LIVE: ${w.next.slice(0, 7)} is on sendy\\.gg$`));

  // (b) N's live step ends in exit 4; the owner pushes a fix N2: the way back first (N's mark: sendy.gg down), then N2's
  //     first try; when that ends in exit 4 too, N2 is tried once more (not given up "twice")
  const v = deployWorld();
  t.after(v.done);
  assert.equal(v.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.match(v.stateOf("live-half"), new RegExp(`^${v.next} `));
  const n2 = v.push("fix");
  assert.equal(v.pass({ rc: 0, say: "unused" }).status, 1);
  assert.ok(v.lines().some((l) => new RegExp(`taking the way back first \\(update-live\\.sh --back\\), then ${n2.slice(0, 7)} is tried$`).test(l)), v.lines().join("\n"));
  assert.equal(v.stateOf("retry-of"), null, "N2 has no retry owed: its first try is next");
  v.clearCalls();
  assert.equal(v.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.ok(heavy(v.calls()).length > 0, "N2's whole pipeline");
  assert.equal(v.stateOf("failed"), null, "N2 is not given up after one try");
  assert.match(v.lines().at(-1), new RegExp(`NOT deployed ${n2.slice(0, 7)}: update-live stopped in its live step and could not roll back .* tries it once more`));
  assert.match(v.stateOf("live-half"), new RegExp(`^${n2} `), "the mark is N2's own now");
  assert.match(v.pass({ rc: 0, say: "unused", args: ["--status"] }).stdout, /half: {4}[0-9a-f]{40} /);
  // the way back first again, then its retry: once more, and then it is given up (twice)
  assert.equal(v.pass({ rc: 0, say: "unused" }).status, 1);
  assert.equal(v.stateOf("retry-of"), n2);
  assert.equal(v.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.match(v.stateOf("failed"), new RegExp(`^${n2} .*twice`));
});

test("U16: a retried commit's log lines come from its own attempt: the retry list, update-live's words and the commit a rollback went back to", (t) => {
  // (a) attempt 1: X fails in the full run and passes alone (named in the log), then the live step can't roll back;
  //     attempt 2: the test run dies naming no file. Before: attempt 1's X was retried and passed, and the pass went on.
  const w = deployWorld();
  t.after(w.done);
  w.set("node-rc", 1);
  w.set("node-say", "✖ failing tests:\n\ntest at game/tools/test/x.test.mjs:1:1\n");
  assert.equal(w.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.ok(w.lines().some((l) => /these server test files failed once and passed on their own \(a busy machine\): game\/tools\/test\/x\.test\.mjs/.test(l)));
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 1, "(the way back first: D3)");
  w.set("node-rc", 134);
  w.set("node-say", "");
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 1);
  assert.equal(w.calls().filter((c) => c.startsWith("node ") && c.includes("--test-concurrency=1")).length, 0, "no retry of attempt 1's file");
  assert.ok(w.lines().some((l) => /NOT deployed [0-9a-f]{7}: server tests failed \(/.test(l)), w.lines().join("\n"));
  assert.equal(w.calls().filter((c) => /^update-live [0-9a-f]{40}/.test(c)).length, 0, "the live step never ran on a suite that died");
  assert.equal((w.runlog().match(/^== attempt /gm) ?? []).length, 3, "each attempt has its own section (the way back first is one)");
  assert.equal((w.runlog().match(/^== the way back$/gm) ?? []).length, 1);

  // (b) update-live's own words: attempt 2 ends without an "update-live:" line; before, attempt 1's was quoted
  const v = deployWorld();
  t.after(v.done);
  assert.equal(v.pass({ rc: 4, say: "the rollback to abc1234 did not bring a server up" }).status, 1);
  assert.equal(v.pass({ rc: 0, say: "unused" }).status, 1, "(the way back first: D3)");
  assert.equal(v.pass({ rc: 1, say: "" }).status, 1);
  const stopped = v.lines().find((l) => /NOT deployed [0-9a-f]{7}: update-live stopped \(/.test(l));
  assert.match(stopped, /update-live stopped \(\)/, "this attempt said nothing");
  assert.doesNotMatch(stopped, /abc1234/);

  // (c) the commit a rollback went back to: a pass killed mid-switch left live at the target, the mark naming the old
  //     commit; the retry rolls back to the old one, and the log says so (before: "runs <target> again")
  const u = deployWorld();
  t.after(u.done);
  writeFileSync(path.join(u.state, "live-half"), `${u.next} ${u.old} switching\n`);
  u.fetched();
  execFileSync(GIT, ["-C", path.join(u.dir, "live"), "checkout", "-q", "--detach", u.next]);
  assert.equal(u.pass({ rc: 3, say: `the live upgrade stopped part-way (x); rolled back: sendy.gg runs ${u.old.slice(0, 7)} again` }).status, 1);
  const rolled = u.lines().find((l) => /NOT deployed/.test(l));
  assert.match(rolled, new RegExp(`\\(rolled back: sendy\\.gg runs ${u.old.slice(0, 7)} again; the live save keeps`));
  assert.equal(u.liveAt(), u.old);
});

test("D3: a pass that died part-way through the switch with sendy.gg's LaunchAgent not loaded (sendy.gg down) takes the way back first, at once on a busy machine; a way back that fails lets the commit's retry go next, behind the gates", (t) => {
  const w = deployWorld();
  t.after(w.done);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} switching\n`);
  w.set("agent", "down");
  w.set("back-rc", 4); // the old server won't come up either
  const busy = { DEPLOY_MIN_GAP: "3600", HEAVY_MAX_LOAD: "0" };
  writeFileSync(path.join(w.state, "deployed-at"), String(Math.floor(Date.now() / 1000) - 60));
  writeFileSync(path.join(w.state, "attempt-at"), String(Math.floor(Date.now() / 1000) - 60));
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 1);
  assert.deepEqual(heavy(w.calls()), [], "no build or tests");
  assert.deepEqual(w.calls().map((c) => c.split(" ")[1]), ["--back"]);
  assert.ok(w.lines().some((l) => /sendy\.gg looks down \(its LaunchAgent isn't loaded\) with the last live step unfinished .*: taking the way back/.test(l)), w.lines().join("\n"));
  assert.match(w.lines().at(-1), new RegExp(`the way back did not bring a server up either .*: sendy\\.gg may be down; ${w.next.slice(0, 7)}'s retry comes next, behind the deploy gap and a calm machine`));
  assert.match(w.runlog(), /== attempt .* \(the way back first\)\n/);
  // never two ways back in a row: the retry is next, and it waits for the gap and the machine like any forward try
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 0);
  assert.deepEqual(w.calls(), []);
  assert.ok(w.lines().some((l) => /waits: the last (deploy|attempt) was under 60 minutes ago/.test(l)), w.lines().join("\n"));
  writeFileSync(path.join(w.state, "deployed-at"), "0");
  writeFileSync(path.join(w.state, "attempt-at"), "0");
  assert.equal(w.pass({ rc: 0, say: "unused", env: busy }).status, 0);
  assert.ok(w.lines().some((l) => /waits: the machine is busy/.test(l)), w.lines().join("\n"));
  assert.deepEqual(w.calls(), []);
  // calm: the retry goes through
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 0);
  assert.match(w.lines().at(-1), new RegExp(`LIVE: ${w.next.slice(0, 7)} is on sendy\\.gg$`));
});

test("D3: with the mark saying switching and the LaunchAgent loaded (sendy.gg may be up), there is no way back first: the retry waits behind the gates", (t) => {
  const w = deployWorld();
  t.after(w.done);
  writeFileSync(path.join(w.state, "live-half"), `${w.next} ${w.old} switching\n`);
  writeFileSync(path.join(w.state, "deployed-at"), String(Math.floor(Date.now() / 1000) - 60));
  assert.equal(w.pass({ rc: 0, say: "unused", env: { DEPLOY_MIN_GAP: "3600" } }).status, 0);
  assert.deepEqual(w.calls(), []);
  assert.ok(w.lines().some((l) => /trying [0-9a-f]{7} once more/.test(l)) && w.lines().some((l) => /waits: the last deploy was under 60 minutes ago/.test(l)), w.lines().join("\n"));
  assert.match(w.read?.(path.join(w.ctl, "launchctl")) ?? readFileSync(path.join(w.ctl, "launchctl"), "utf8"), /^launchctl print gui\/501\/com\.sendy\.public$/m, "it read the LaunchAgent (through the stand-in)");
});

test("U15: a pass never starts while update-live.sh holds the run lock (a run by hand)", (t) => {
  const w = deployWorld();
  t.after(w.done);
  mkdirSync(path.join(w.state, "run"));
  writeFileSync(path.join(w.state, "run", "pid"), String(process.pid)); // a live holder
  writeFileSync(path.join(w.state, "run", "who"), "update-live.sh x, by hand");
  assert.equal(w.pass({ rc: 0, say: "unused" }).status, 0);
  assert.deepEqual(w.calls(), []);
  assert.deepEqual(w.lines(), []);
  assert.match(w.pass({ rc: 0, say: "unused", args: ["--status"] }).stdout, new RegExp(`running: update-live\\.sh x, by hand is in progress \\(pid ${process.pid}\\)`));
});

test("T20: before the live step (exit 1) the live world is unchanged; live but the public check failed (exit 5) is recorded as live, with the warning", (t) => {
  const w = deployWorld();
  t.after(w.done);
  assert.equal(w.pass({ rc: 1, say: "the rehearsal's upgrade stopped (see above)" }).status, 1);
  assert.match(w.lines().at(-1), /NOT deployed [0-9a-f]{7}: update-live stopped \(update-live: the rehearsal's upgrade stopped \(see above\)\) \(the live world is unchanged; see /);
  const w2 = deployWorld();
  t.after(w2.done);
  assert.equal(w2.pass({ rc: 5, say: "live is at x and its server listens, but https://sendy.gg/api/config does not answer (the tunnel?)" }).status, 0);
  assert.match(w2.lines().at(-1), new RegExp(`LIVE: ${w2.next.slice(0, 7)} is on sendy\\.gg, but the check through its public origin failed \\(update-live: live is at x`));
  assert.match(w2.stateOf("deployed"), new RegExp(`^${w2.next.slice(0, 7)} `));
});

// ---------------------------------------------------------------------------------------------------------------
// 2026-12-13 (c9e95eb never went live): three timing tests failed twice on a Mac out of memory and threw five hours
// of work away; a README behind its sources was found only then; and launchd had stopped starting the job.
// ---------------------------------------------------------------------------------------------------------------

const X = "game/tools/test/x.test.mjs";
const Y = "game/meta/test/y.test.mjs";
const failing = (...files) => `✖ failing tests:\n\n${files.map((f) => `test at ${f}:1:1\n`).join("")}`;
const alone = (w) => w.calls().filter((c) => c.includes("--test-concurrency=1"));

test("a server test file that fails twice gets two more runs on its own: passing one of them lets the deploy go on", (t) => {
  const w = deployWorld();
  t.after(w.done);
  w.set("node-rc", 1);
  w.set("node-say", failing(X, Y));
  w.set("node-retry-rc", "1 1 0"); // the second and third runs fail (only X by then), the fourth passes
  w.set("node-retry-say", failing(X));
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 0, w.lines().join("\n"));
  assert.deepEqual(alone(w), [`node --test --test-concurrency=1 ${Y} ${X}`, `node --test --test-concurrency=1 ${X}`, `node --test --test-concurrency=1 ${X}`], "each run takes only what still fails");
  assert.ok(w.lines().some((l) => l.includes(`failed once and passed on their own (a busy machine): ${Y} ${X}`)), w.lines().join("\n"));
  assert.equal(w.liveAt(), w.next);
  assert.equal(w.stateOf("proved"), null, "a live commit keeps no progress");
});

test("a server test file that fails every run stops the pass and is named; --retry runs only what is left, not the rest again", (t) => {
  const w = deployWorld();
  t.after(w.done);
  w.set("node-rc", 1);
  w.set("node-say", failing(X, Y));
  w.set("node-retry-rc", 1);
  w.set("node-retry-say", failing(X));
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 1);
  assert.equal(alone(w).length, 3, "four runs in all");
  assert.match(w.lines().at(-1), new RegExp(`NOT deployed ${w.next.slice(0, 7)}: server tests failed \\(4 times\\): ${X.replaceAll(".", "\\.")} \\(the live world is unchanged; see `));
  assert.equal(w.liveAt(), w.old);
  // marked failed: not tried again by itself
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 0);
  assert.deepEqual(w.calls(), []);
  // asked for again: the file left over, then the live step; never the whole suite twice
  assert.match(w.pass({ rc: 0, say: "unused", args: ["--retry"] }).stdout, /the next pass tries it again/);
  w.set("node-retry-rc", 0);
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 0, w.lines().join("\n"));
  assert.deepEqual(w.calls().filter((c) => c.startsWith("node ")), [`node --test --test-concurrency=1 ${X}`]);
  assert.equal(w.liveAt(), w.next);
  assert.match(w.pass({ rc: 0, say: "unused", args: ["--retry"] }).stdout, /no commit is marked failed/);
});

test("a rehearsal refused after the tests passed: --retry goes straight to it, and a new push starts from the beginning", (t) => {
  const w = deployWorld();
  t.after(w.done);
  assert.equal(w.pass({ rc: 1, say: "the rehearsal server did not start" }).status, 1);
  assert.equal(w.stateOf("proved"), `${w.next} ${w.old}\nserver`);
  w.pass({ rc: 0, say: "unused", args: ["--retry"] });
  w.clearCalls();
  assert.equal(w.pass({ rc: 1, say: "the rehearsal server did not start" }).status, 1);
  assert.deepEqual(w.calls().filter((c) => c.startsWith("node ")), [], "its tests had passed");
  assert.match(w.runlog(), /== server tests: skipped \([0-9a-f]{7} passed them in an earlier pass\)/);
  const n2 = w.push("three");
  w.clearCalls();
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 0, w.lines().join("\n"));
  assert.equal(w.calls().filter((c) => c.startsWith("node ")).length, 1, "another commit passes its own tests");
  assert.equal(w.liveAt(), n2);
});

test("a quick check that fails stops the pass before the long tests, and the log says what is behind", (t) => {
  const w = deployWorld();
  t.after(w.done);
  mkdirSync(path.join(w.dir, "other", "game", "tools", "test"), { recursive: true });
  writeFileSync(path.join(w.dir, "other", "game", "tools", "test", "readme-sync.test.mjs"), "// (a stand-in: node is one too)\n");
  execFileSync(GIT, ["-C", path.join(w.dir, "other"), "add", "-A"], { stdio: "pipe" });
  w.push("four");
  w.set("node-say", "  AssertionError [ERR_ASSERTION]: README.md is behind on: updates, whitepaper\n");
  w.set("node-rc", 1);
  assert.equal(w.pass({ rc: 0, say: "live: ok" }).status, 1);
  const ran = w.calls().filter((c) => c.startsWith("node "));
  assert.deepEqual(ran, ["node --test game/tools/test/readme-sync.test.mjs", "node --test game/tools/test/readme-sync.test.mjs"], "twice, and nothing after it");
  assert.match(w.lines().at(-1), /NOT deployed [0-9a-f]{7}: a quick check failed: README\.md is behind on: updates, whitepaper \(the live world is unchanged/);
});

test("a long silence between passes is said when it ends, and --status says when no pass has come", (t) => {
  const w = world();
  t.after(w.done);
  assert.equal(w.pass({ fails: 0 }).status, 0);
  assert.equal(w.log(), "", "a quiet pass logs nothing");
  writeFileSync(path.join(w.state, "last-pass"), String(Math.floor(Date.now() / 1000) - 6 * 3600));
  assert.match(w.pass({ fails: 0, args: ["--status"] }).stdout, /passes: {2}none for 360 minutes: launchd has not started the deployer \(launchctl kickstart gui\/\d+\/com\.sendy\.deploy\)/);
  assert.equal(w.pass({ fails: 0 }).status, 0);
  assert.match(w.log(), /no pass ran for 360 minutes before this one \(the Mac was off or asleep, or launchd held the deployer back\)\n$/);
  assert.match(w.pass({ fails: 0, args: ["--status"] }).stdout, /passes: {2}the last one 0 minutes ago/);
});

test("started by launchd the deployer stays: pass after pass, each from GitHub's newest copy, and never one bash can't read", async (t) => {
  const w = world();
  t.after(w.done);
  // GitHub's copy of the script says so in the log and then is this one
  const real = readFileSync(SCRIPT, "utf8");
  const mark = (word) => real.replace("set -euo pipefail\n", `set -euo pipefail\n[ -n "\${SENDY_DEPLOY_ONE_PASS:-}" ] || echo "${word}" >>"$HOME/took-over"\n`);
  const pushScript = (text) => {
    if (!existsSync(path.join(w.dir, "other"))) w.push("seed"); // (the clone)
    mkdirSync(path.join(w.dir, "other", "game", "ops"), { recursive: true });
    writeFileSync(path.join(w.dir, "other", "game", "ops", "auto-deploy.sh"), text);
    execFileSync(GIT, ["-C", path.join(w.dir, "other"), "add", "-A"], { stdio: "pipe" });
    w.push(`script-${Math.random().toString(36).slice(2, 8)}`);
  };
  pushScript(mark("second"));
  const took = () => (existsSync(path.join(w.dir, "took-over")) ? readFileSync(path.join(w.dir, "took-over"), "utf8").trim().split("\n") : []);
  const until = async (what, ok) => {
    for (let i = 0; i < 600; i++) {
      if (ok()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(`never: ${what} (${took().join(" ")})`);
  };
  const job = spawn("/bin/bash", [SCRIPT], { env: { ...w.env({ fails: 0 }), XPC_SERVICE_NAME: "com.sendy.deploy", SENDY_DEPLOY_EVERY: "0.2" }, stdio: "ignore", detached: true });
  t.after(() => {
    try {
      process.kill(-job.pid, "SIGKILL");
    } catch {
      /* gone */
    }
  });
  await until("GitHub's copy takes over, again and again", () => took().filter((x) => x === "second").length >= 3);
  // a push that broke the script: the last good one goes on (and would fetch the fix)
  pushScript("if then else this is no script (\n");
  const broken = w.push("after-it");
  await until("the pass fetches past the broken push", () => w.originMain() === broken);
  const n = took().length;
  await until("it still runs", () => took().length >= n + 2);
  assert.equal(job.exitCode, null, "one job, never ended");
  assert.equal(readFileSync(path.join(w.state, "pass.sh"), "utf8"), mark("second"), "the last copy bash could read");
  // a pass runs as a program does and gives way to the live server (launchd's own background priority is next to nothing)
  assert.match(real, /SENDY_DEPLOY_ONE_PASS=1 nice -n 10 \$\{as:\+"\$as" -a\} \/bin\/bash "\$0"/);
});
