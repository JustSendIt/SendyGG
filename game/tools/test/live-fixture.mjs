// A scratch sendy.gg for game/ops/live-switch.sh (update-live.sh's live step) and auto-deploy.sh, in a temp folder:
// a project repo with commits ("old", what live runs, and "new", the one to deploy; more with commit()), a live
// checkout of it at "old" (a git worktree, as ~/sendy-live is), a plist like the LaunchAgent's from before the two live
// folders (one com.sendy.public on the front port), a stand-in launchctl (bootout / print / bootstrap / kickstart, for
// any number of jobs: bootstrap starts the plist's program with the plist's environment, as launchd does; the relay's
// sandboxed node is a stand-in sleep) and, in each commit, a stand-in game/ops/public-run.sh that does what the real
// server does with the save: it stands by while another live server has the save (game/save-lock.mjs), then takes it
// and logs what the real server logs ("standing by", "upgrade ...", "is running at", "STOPPED") as the control folder
// says. Nothing here touches ~/sendy-live, the LaunchAgents, ~/sendy-relay or ~/.config/sendy-deploy.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const OPS = path.resolve(import.meta.dirname, "..", "..", "ops");
const GIT = execFileSync("/usr/bin/which", ["git"], { encoding: "utf8" }).trim();
export const FRONT = 48999;

/**
 * What the stand-in server does (CTL/<what>): start-<version> (ok | fail: it dies before it stands by), take-<version>
 * (ok | fail: it dies once it has the save), and the upgrade a deploy asks for, <save>/deploy-upgrade-<its build> (ok |
 * stop | hang | refuse). Commit "old" is a server from before game/save-lock.mjs, as sendy.gg's was: it takes no lock.
 */
const PUBLIC_RUN = (version) => `#!/bin/bash
# a stand-in for game/ops/public-run.sh (live-fixture.mjs): commit "${version}"
LOGS="\${PUBLIC_LOGS:?}"
mkdir -p "$LOGS"
exec >>"$LOGS/server.log" 2>&1
echo "[public-run] starting ${version} on \${PORT}"
echo $$ >"$LOGS/server.pid"
ctl() { cat "\${CTL:?}/$1" 2>/dev/null || echo ok; }
if [ "$(ctl start-${version})" = fail ]; then echo "[forge] node: cannot start (${version})"; exit 1; fi
SAVE="\${SEND_GAME_SAVE:?}"
L="$SAVE/server.lock"
said=""
while [ "${version}" != old ]; do
  h="$(cut -d' ' -f1 "$L" 2>/dev/null || true)"
  if [ -n "$h" ] && [ "$h" != "$$" ] && kill -0 "$h" 2>/dev/null; then
    [ -n "$said" ] || { echo "[forge] standing by: server $h has this save; this one takes it over when it stops"; said=1; }
    sleep 0.1
    continue
  fi
  echo "$$ 0" >"$L"
  break
done
mine() { [ "$(cut -d' ' -f1 "$L" 2>/dev/null)" = "$$" ]; }
trap 'kill $(jobs -p) 2>/dev/null; mine && rm -f "$L"; rm -f "$SAVE/serving"; exit 0' TERM
ASK="$SAVE/deploy-upgrade-$(cat game/.build 2>/dev/null)"
if [ -f game/.build ] && [ -f "$ASK" ]; then
  rm -f "$ASK"
  echo "upgrade run ${version} FRONT_PORT=\${FRONT_PORT:-}" >>"$CTL/runs"
  case "$(ctl upgrade)" in
    stop) echo "[forge] upgrade stopped: deploying RallyFacet would be refused: out of gas. The world plays on as it is" ;;
    hang) echo "[forge] upgrade: cutting in..."; sleep 600 & wait $!; exit 0 ;;
    refuse) echo "[forge] STOPPED: this public save would have to start again"; mine && rm -f "$L"; exit 78 ;;
    *) echo "[forge] upgrade: 4 facet(s) replaced, 8 modules in" ;;
  esac
else
  echo "start ${version}" >>"$CTL/runs"
fi
if [ "$(ctl take-${version})" = fail ]; then echo "[forge] node: stopped with the save (${version})"; mine && rm -f "$L"; exit 1; fi
echo "[forge] restored 579 blocks; chain is at block 576"
echo "${version} \${PORT} $$" >"$SAVE/serving"
echo "[forge] Sendy Universe is running at http://127.0.0.1:\${PORT} (${version})"
sleep 600 & wait $!
`;

/** The stand-in launchctl: each job is the plist it was bootstrapped from, run as launchd runs it. */
const LAUNCHCTL = `#!/bin/bash
S="\${STUB:?}"
pidf() { echo "$S/pid.\${1##*/}"; }
case "$1" in
  bootout)
    f="$(pidf "$2")"
    p="$(cat "$f" 2>/dev/null)"
    if [ -n "$p" ]; then kill "$p" 2>/dev/null; for i in $(seq 1 50); do kill -0 "$p" 2>/dev/null || break; sleep 0.1; done; fi
    rm -f "$f"
    echo "bootout $2" >>"$S/calls"
    exit 0 ;;
  print)
    [ -f "$S/held.\${2##*/}" ] && { printf '%s = {\n\tstate = not running\n}\n' "$2"; exit 0; }
    p="$(cat "$(pidf "$2")" 2>/dev/null)"
    [ -n "$p" ] && kill -0 "$p" 2>/dev/null && { printf '%s = {\n\tstate = running\n\tpid = %s\n}\n' "$2" "$p"; exit 0; }
    exit 113 ;;
  kickstart)
    if [ "$2" != -k ]; then # (a job launchd held back, started by name)
      echo "kickstart $2" >>"$S/calls"
      h="$S/held.\${2##*/}"
      plist="$(cat "$h" 2>/dev/null)"
      rm -f "$h" "$S/hold"
      [ -n "$plist" ] && exec "$0" bootstrap "\${2%/*}" "$plist"
      exit 0
    fi
    echo "kickstart $3" >>"$S/calls"
    exit 0 ;;
  bootstrap)
    plist="$3"
    x() { plutil -extract "$1" raw -o - "$plist" 2>/dev/null; }
    label="$(x Label)"
    if [ -f "$S/hold" ]; then # (launchd short of memory: loaded, not started)
      echo "held $2 $label" >>"$S/calls"
      echo "$plist" >"$S/held.$label"
      exit 0
    fi
    if [ "$(x ProgramArguments.0)" = /usr/bin/sandbox-exec ]; then
      echo "bootstrap $2 $label" >>"$S/calls"
      ( exec sleep 600 ) </dev/null >/dev/null 2>&1 &
      echo $! >"$S/pid.$label"
      exit 0
    fi
    wd="$(x WorkingDirectory)"
    echo "bootstrap $2 $label $(git -C "$wd" rev-parse --short HEAD) artifacts=$(cat "$wd/artifacts/MARK" 2>/dev/null) node_modules=$(cat "$wd/node_modules/MARK" 2>/dev/null)" >>"$S/calls"
    ( cd "$wd" && exec env -i PATH=/usr/bin:/bin HOME="$S" PORT="$(x EnvironmentVariables.PORT)" PUBLIC_LOGS="$(x EnvironmentVariables.PUBLIC_LOGS)" \\
        SEND_GAME_SAVE="$(x EnvironmentVariables.SEND_GAME_SAVE)" CTL="$(x EnvironmentVariables.CTL)" \\
        FRONT_PORT="$(x EnvironmentVariables.FRONT_PORT)" \\
        /bin/bash "$(x ProgramArguments.1)" ) &
    echo $! >"$S/pid.$label"
    exit 0 ;;
esac
echo "launchctl stand-in: $*" >&2
exit 64
`;

export function liveWorld({ running = true } = {}) {
  const dir = execFileSync("/bin/sh", ["-c", 'cd "$1" && pwd -P', "sh", mkdtempSync(path.join(os.tmpdir(), "sendy-live-test-"))], { encoding: "utf8" }).trim();
  const git = (...a) => execFileSync(GIT, ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...a], { cwd: dir, stdio: "pipe", encoding: "utf8" }).trim();
  const proj = path.join(dir, "proj");
  const commit = (version, lock) => {
    mkdirSync(path.join(proj, "game", "ops"), { recursive: true });
    mkdirSync(path.join(proj, "contracts"), { recursive: true });
    writeFileSync(path.join(proj, "game", "ops", "public-run.sh"), PUBLIC_RUN(version));
    for (const f of ["relay.mjs", "relay.sb"]) writeFileSync(path.join(proj, "game", "ops", f), `// ${f} (${lock})\n`);
    writeFileSync(path.join(proj, "contracts", "A.sol"), `// ${version}\n`);
    writeFileSync(path.join(proj, "package-lock.json"), `{"v":"${lock}"}\n`);
    writeFileSync(path.join(proj, ".gitignore"), "/artifacts\n/node_modules\n/game/.build\n");
    git("-C", proj, "add", "-A");
    git("-C", proj, "commit", "-q", "-m", version);
    // the project's build: this commit's artifacts and node_modules
    for (const d of ["artifacts", "node_modules"]) {
      mkdirSync(path.join(proj, d), { recursive: true });
      writeFileSync(path.join(proj, d, "MARK"), version);
    }
    return git("-C", proj, "rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main", proj);
  const old = commit("old", "1");
  const next = commit("new", "2");
  // live: a worktree at the old commit with its own artifacts and node_modules
  const live = path.join(dir, "live");
  git("-C", proj, "worktree", "add", "-q", "--detach", live, old);
  for (const d of ["artifacts", "node_modules"]) {
    mkdirSync(path.join(live, d), { recursive: true });
    writeFileSync(path.join(live, d, "MARK"), "old");
  }
  const ctl = path.join(dir, "ctl");
  const stub = path.join(dir, "stub");
  const logs = path.join(dir, "logs");
  const save = path.join(dir, "save");
  for (const d of [ctl, stub, logs, save, path.join(dir, "tmp"), path.join(dir, "testnet")]) mkdirSync(d, { recursive: true });
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "launchctl"), LAUNCHCTL);
  chmodSync(path.join(bin, "launchctl"), 0o755);
  const plist = path.join(dir, "com.sendy.public.plist");
  const relayPlist = path.join(dir, "com.sendy.relay.plist");
  const relayDir = path.join(dir, "relay");
  const slots = path.join(dir, "slots");
  const env = { PORT: String(FRONT), PUBLIC_ORIGIN: `http://play.example.test:${FRONT}`, SEND_GAME_SAVE: save, PUBLIC_LOGS: logs, PUBLIC_TMP: path.join(dir, "tmp"), SEND_TESTNET_STATE: path.join(dir, "testnet"), NPC_BRAIN: "offline", CTL: ctl };
  writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.sendy.public</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>${live}/game/ops/public-run.sh</string></array>
<key>WorkingDirectory</key><string>${live}</string>
<key>KeepAlive</key><true/>
<key>StandardOutPath</key><string>${logs}/launchd.log</string>
<key>EnvironmentVariables</key><dict>
${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join("\n")}
</dict></dict></plist>
`,
  );
  const set = (name, value) => writeFileSync(path.join(ctl, name), value);
  const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  const scratchEnv = (more = {}) => ({
    PATH: `${bin}:${process.env.PATH}`,
    HOME: dir,
    STUB: stub,
    CTL: ctl,
    SENDY_LIVE: live,
    SENDY_PUBLIC_PLIST: plist,
    SENDY_PUBLIC_LABEL: "gui/501/com.sendy.public",
    SENDY_RELAY_DIR: relayDir,
    SENDY_RELAY_PLIST: relayPlist,
    SENDY_SLOTS: slots,
    LAUNCHCTL: path.join(bin, "launchctl"),
    START_WAIT: "20",
    ...more,
  });
  /** Runs `script` (live-switch.sh by default) with the scratch settings; extra env in `more`. */
  const run = (more = {}, script = path.join(OPS, "live-switch.sh"), args = [next, proj]) => spawnSync("/bin/bash", [script, ...args], { encoding: "utf8", env: scratchEnv(more) });
  const launchctl = (...a) => spawnSync(path.join(bin, "launchctl"), a, { encoding: "utf8", env: scratchEnv() });
  const head = (where = live) => git("-C", where, "rev-parse", "HEAD");
  const mark = (d, where = live) => read(path.join(where, d, "MARK"));
  const calls = () => read(path.join(stub, "calls")).trim().split("\n").filter(Boolean);
  const clearCalls = () => rmSync(path.join(stub, "calls"), { force: true });
  /** The version and port of the server that has the save and listens, or null. */
  const serving = () => {
    const [version, port, pid] = read(path.join(save, "serving")).trim().split(" ");
    if (!version || !Number(pid)) return null;
    try {
      process.kill(Number(pid), 0);
    } catch {
      return null;
    }
    return { version, port: Number(port) };
  };
  const backend = () => read(path.join(relayDir, "backend")).trim();
  const plistValue = (file, key) => {
    const r = spawnSync("plutil", ["-extract", key, "raw", "-o", "-", file], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  /** Waits (up to 10 s) until `f` is true. */
  const until = (f) => {
    for (let i = 0; i < 100 && !f(); i++) spawnSync("/bin/sleep", ["0.1"]);
    return f();
  };
  // the live server is running before the switch, as on sendy.gg (its LaunchAgent loaded, the save its)
  if (running) {
    launchctl("bootstrap", "gui/501", plist);
    if (!until(() => serving()?.version === "old")) throw new Error(`the old stand-in server did not start: ${read(path.join(logs, "server.log"))}`);
    clearCalls();
    rmSync(path.join(ctl, "runs"), { force: true });
  }
  const done = () => {
    // the stand-in servers and relay this world started, by their own pids only
    for (const f of existsSync(stub) ? readdirSync(stub).filter((n) => n.startsWith("pid.")) : []) {
      const p = Number(read(path.join(stub, f)).trim());
      if (p) {
        try {
          process.kill(p);
        } catch {}
      }
    }
    spawnSync("/bin/sleep", ["0.3"]);
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, proj, live, plist, relayPlist, relayDir, slots, save, ctl, stub, logs, bin, old, next, commit: (v, lock = "2") => commit(v, lock), set, run, launchctl, head, mark, calls, clearCalls, serving, backend, plistValue, until, read, done };
}
