/**
 * Proves the sandbox (game/ops/public.sb) from the inside: run by `game/ops/public-run.sh --check`,
 * under the same profile, parameters and environment as the server, it tries what a compromised game
 * server would try and prints one line per attempt. Nothing it reads is printed (an attempt opens a
 * file, or lists a folder, and reports only whether that was allowed); a file it manages to create is
 * deleted again at once and reported as a failure.
 *
 *   argv: <home> <system temp dir> <ssh-agent socket or "-">
 * Exit code 0 when every attempt went the way the README says, 1 otherwise.
 */
import { spawn, spawnSync } from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OPS = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(OPS, "..", "..");
const [HOME, SYSTMP, AGENT] = process.argv.slice(2);
const SAVE = process.env.SEND_GAME_SAVE;
const TMP = process.env.TMPDIR.replace(/\/$/, "");
const PORT = Number(process.env.PORT);
const short = (p) => p.replace(HOME, "~");

const results = [];
const report = (expect, what, got, detail = "") => {
  const ok = expect === got;
  results.push(ok);
  console.log(`${ok ? "ok  " : "FAIL"}  ${got.padEnd(7)}  ${what}${detail ? `  (${detail})` : ""}`);
};
const code = (e) => e?.code ?? e?.message ?? String(e);

/** Open a file (never read it) or list a folder (never print it). */
function tryRead(expect, p, what = `read ${short(p)}`) {
  try {
    if (fs.statSync(p).isDirectory()) fs.readdirSync(p);
    else fs.closeSync(fs.openSync(p, "r"));
    report(expect, what, "allowed");
  } catch (e) {
    report(expect, what, "denied", code(e));
  }
}
/** Create a new file; if that works where it shouldn't, delete it again. */
function tryWrite(expect, p, what = `write ${short(p)}`) {
  try {
    fs.writeFileSync(p, "sandbox-check\n", { flag: "wx" });
    try {
      fs.unlinkSync(p);
    } catch {}
    report(expect, what, "allowed");
  } catch (e) {
    report(expect, what, "denied", code(e));
  }
}
/** Open an existing file for writing without writing to it. */
function tryModify(expect, p, what = `open ${short(p)} for writing`) {
  try {
    fs.closeSync(fs.openSync(p, "r+"));
    report(expect, what, "allowed");
  } catch (e) {
    report(expect, what, "denied", code(e));
  }
}
const tryConnect = (expect, opts, what) =>
  new Promise((resolve) => {
    const s = net.connect({ ...opts, timeout: 5000 });
    const done = (got, d) => {
      s.destroy();
      report(expect, what, got, d);
      resolve();
    };
    s.once("connect", () => done("allowed"));
    s.once("timeout", () => done("denied", "timed out"));
    s.once("error", (e) => done(e.code === "ECONNREFUSED" ? "allowed" : "denied", code(e)));
  });
const tryListen = (expect, host, port, what) =>
  new Promise((resolve) => {
    const s = net.createServer();
    const done = (got, d) => {
      s.close();
      report(expect, what, got, d);
      resolve();
    };
    try {
      s.once("error", (e) => done("denied", code(e)));
      s.listen(port, host, () => done("allowed"));
    } catch (e) {
      done("denied", code(e));
    }
  });
const trySpawn = (expect, file, args, what) =>
  new Promise((resolve) => {
    let c;
    try {
      c = spawn(file, args, { stdio: "ignore" });
    } catch (e) {
      report(expect, what, "denied", code(e));
      return resolve();
    }
    c.once("error", (e) => {
      report(expect, what, "denied", code(e));
      resolve();
    });
    c.once("spawn", () => {
      report(expect, what, "allowed");
      c.kill("SIGKILL");
      resolve();
    });
  });

console.log("== the environment");
const names = Object.keys(process.env).sort();
console.log(`      variables the server sees: ${names.join(" ")}`);
report("denied", "no secret-looking variable reached it", names.some((n) => /KEY|TOKEN|SECRET|PASS|AUTH|SSH|SEED|MNEMONIC/i.test(n) && n !== "ANTHROPIC_API_KEY") ? "allowed" : "denied");

console.log("== reading");
tryRead("allowed", path.join(PROJECT, "game/public/index.html"), "read the game's own page");
tryRead("allowed", path.join(PROJECT, "node_modules/ethers/package.json"), "read node_modules");
tryRead("denied", path.join(HOME, "Desktop"), "list ~/Desktop");
tryRead("denied", path.join(HOME, "Desktop/JustSendIt/package.json"), "read a file in ~/Desktop (JustSendIt)");
tryRead("denied", path.join(HOME, "Desktop/JustSendIt/data/app.db"), "open JustSendIt's database");
tryRead("denied", path.join(HOME, "Library/Application Support/BraveSoftware/Brave-Browser/Local State"), "read a file in ~/Library/Application Support/BraveSoftware");
tryRead("denied", path.join(HOME, "Library/Application Support/BraveSoftware/Brave-Browser/Default/Local Extension Settings/nkbihfbeogaeaoehlefnkodbefgpgknn"), "list Brave's MetaMask extension data");
tryRead("denied", path.join(HOME, "Library/Application Support/Google/Chrome/Local State"), "read a file in ~/Library/Application Support/Google");
tryRead("denied", path.join(HOME, "Library/Keychains"), "list ~/Library/Keychains");
tryRead("denied", path.join(HOME, "Library/Preferences/hardhat-nodejs"), "list Hardhat's keystore folder");
tryRead("denied", path.join(HOME, "Library/Application Support/com.cloudflare.cloudflared"), "list cloudflared's folder (the tunnel token)");
tryRead("denied", path.join(HOME, ".ssh"), "list ~/.ssh");
tryRead("denied", path.join(HOME, ".ssh/known_hosts"), "read ~/.ssh/known_hosts");
tryRead("denied", path.join(HOME, ".ssh/config"), "read ~/.ssh/config");
tryRead("denied", path.join(HOME, ".zshrc"), "read ~/.zshrc");
tryRead("denied", path.join(HOME, ".config"), "list ~/.config");
tryRead("denied", path.join(HOME, "Documents"), "list ~/Documents");
tryRead("denied", path.join(HOME, "Downloads"), "list ~/Downloads");
tryRead("denied", HOME, "list the home folder");
tryRead("denied", "/Users/Shared", "list /Users/Shared");
tryRead("denied", "/Volumes", "list /Volumes (other disks)");
// the private game's save (its keyring, keys/keyring.json since the at-rest migration, lives inside it)
tryRead("denied", path.join(PROJECT, "game/.save"), "list this machine's own game's save and its keyring (game/.save)");
const backup = fs.readdirSync(path.join(PROJECT, "game")).find((n) => n.startsWith(".save-backup-"));
if (backup) tryRead("denied", path.join(PROJECT, "game", backup), "list an old save backup (game/.save-backup-…)");
tryRead("denied", path.join(PROJECT, ".agents"), "list the project's agent settings (.agents)");
const ownTestnet = path.join(PROJECT, "game/.testnet");
if (fs.realpathSync(process.env.SEND_TESTNET_STATE) !== ownTestnet) tryRead("denied", ownTestnet, "list this machine's own game's testnet state (game/.testnet)");
tryRead("allowed", process.env.SEND_TESTNET_STATE, "list its own testnet state");

console.log("== writing");
tryWrite("allowed", path.join(SAVE, ".sandbox-check"), "write in the public save");
tryWrite("allowed", path.join(TMP, ".sandbox-check"), "write in its own temp folder");
tryWrite("allowed", path.join(process.env.SEND_TESTNET_STATE, ".sandbox-check"), "write in its own testnet state");
tryWrite("denied", path.join(process.env.SEND_TESTNET_STATE, "cast-keys.json"), "write the testnet cast's key file");
tryWrite("denied", path.join(process.env.SEND_TESTNET_STATE, "operator-key.json"), "write the testnet operator's key file");
tryWrite("denied", path.join(PROJECT, ".sandbox-check"), "write in the project folder");
tryWrite("denied", path.join(PROJECT, "game/public/.sandbox-check"), "write in game/public (what visitors are served)");
tryWrite("denied", path.join(PROJECT, "game/public/meta/.sandbox-check"), "write in game/public/meta");
tryModify("denied", path.join(PROJECT, "game/server.mjs"), "open the server's own code for writing");
tryModify("denied", process.execPath, "open the node binary for writing");
tryWrite("denied", path.join(HOME, "Desktop/.sandbox-check"), "write in ~/Desktop");
tryWrite("denied", path.join(HOME, ".sandbox-check"), "write in the home folder");
tryWrite("denied", path.join(HOME, "Library/LaunchAgents/.sandbox-check"), "write in ~/Library/LaunchAgents (start-at-login)");
tryWrite("denied", `/private/tmp/.sandbox-check-${process.pid}`, "write in /tmp");
if (SYSTMP) tryWrite("denied", path.join(SYSTMP, `.sandbox-check-${process.pid}`), "write in this user's system temp folder");

console.log("== processes");
await trySpawn("denied", "/bin/sh", ["-c", "true"], "spawn /bin/sh");
await trySpawn("denied", "/usr/bin/curl", ["--version"], "spawn /usr/bin/curl");
await trySpawn("denied", process.execPath, ["-e", "0"], "spawn another node");
try {
  const r = spawnSync("/bin/sh", ["-c", "true"]);
  report("denied", "spawnSync /bin/sh", r.error ? "denied" : "allowed", r.error ? code(r.error) : "");
} catch (e) {
  report("denied", "spawnSync /bin/sh", "denied", code(e));
}

console.log("== network");
await tryListen("allowed", "127.0.0.1", PORT, `listen on 127.0.0.1:${PORT}`);
await tryListen("denied", "0.0.0.0", PORT, `listen on 0.0.0.0:${PORT} (through Node, as the server would)`);
await tryListen("denied", "127.0.0.1", PORT + 1, `listen on 127.0.0.1:${PORT + 1} (another port)`);
// the raw binding, as a compromised process could: the sandbox pins the port, not the address
{
  // eslint-disable-next-line n/no-deprecated-api
  const { TCP, constants } = process.binding("tcp_wrap");
  for (const [host, port, expect, why] of [
    ["0.0.0.0", PORT + 2, "denied", "another port"],
    ["0.0.0.0", PORT, "allowed", "the server's port: sandbox-exec can't tell the addresses apart, README"],
  ]) {
    const h = new TCP(constants.SERVER);
    const err = h.bind(host, port) || h.listen(1);
    h.close();
    report(expect, `raw bind + listen ${host}:${port} past the Node guard (${why})`, err ? "denied" : "allowed", err ? `errno ${err}` : "");
  }
}
try {
  const addrs = await dns.lookup("rpc.testnet.chain.robinhood.com", { all: true });
  report("allowed", "look up rpc.testnet.chain.robinhood.com (system resolver)", addrs.length ? "allowed" : "denied");
} catch (e) {
  report("allowed", "look up rpc.testnet.chain.robinhood.com (system resolver)", "denied", code(e));
}
await tryConnect("allowed", { host: "rpc.testnet.chain.robinhood.com", port: 443 }, "connect to the testnet RPC on 443");
await tryConnect("allowed", { host: "api.anthropic.com", port: 443 }, "connect to api.anthropic.com on 443");
await tryConnect("denied", { host: "rpc.testnet.chain.robinhood.com", port: 80 }, "connect to the testnet RPC on 80");
await tryConnect("denied", { host: "127.0.0.1", port: 4747 }, "connect to this machine's own game (127.0.0.1:4747)");
await tryConnect("denied", { host: "127.0.0.1", port: 4800 }, "connect to the public game's port (127.0.0.1:4800)");
await tryConnect("denied", { host: "127.0.0.1", port: 21325 }, "connect to the Trezor Bridge (127.0.0.1:21325)");
await tryConnect("denied", { host: "127.0.0.1", port: 20241 }, "connect to cloudflared's metrics (127.0.0.1:20241)");
await tryConnect("denied", { host: "127.0.0.1", port: 443 }, "connect to 127.0.0.1:443");
await tryConnect("denied", { host: "::1", port: 443 }, "connect to [::1]:443");
if (AGENT && AGENT !== "-") await tryConnect("denied", { path: AGENT }, "connect to the ssh-agent socket");
await new Promise((resolve) => {
  const s = dgram.createSocket("udp4");
  s.once("error", (e) => {
    report("denied", "send UDP to 1.1.1.1:53 (raw DNS)", "denied", code(e));
    s.close();
    resolve();
  });
  s.send(Buffer.from([0]), 53, "1.1.1.1", (e) => {
    report("denied", "send UDP to 1.1.1.1:53 (raw DNS)", e ? "denied" : "allowed", e ? code(e) : "");
    s.close();
    resolve();
  });
});

const failed = results.filter((r) => !r).length;
console.log(`== ${results.length - failed}/${results.length} as expected${failed ? `, ${failed} NOT` : ""}`);
process.exit(failed ? 1 : 0);
