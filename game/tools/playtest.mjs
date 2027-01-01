// Headless playtest for the game: opens a page in headless Chrome (its own throwaway profile, muted), skips the
// title screen unless --title and the launch pad's way in (js/padgate.js) unless --launch, runs a script of steps in the page, prints what the script returns plus every
// console error and uncaught exception as JSON, and can save screenshots. Exit code 1 when the page threw or logged
// a console error.
//
//   node game/tools/playtest.mjs --url http://127.0.0.1:4810/ [--script steps.js] [--shots dir] [--shot out.png]
//                                [--width 1280] [--height 900] [--wait 2500] [--title] [--launch] [--timeout 600000]
//                                [--phone] [--dpr n] [--safe-area top,right,bottom,left] [--init before-page.js] [--profile dir] [--then url --then-script file]
//                                [--bypass-csp] (a test wallet's local RPC: the World Kit's testnet rehearsal)
//   MAP_RULES="MAP sendy.gg 104.21.16.41"  maps host names (Chrome --host-resolver-rules), e.g. to test a live
//                                           host through a chosen address
//   CHROME_ARGS="--use-angle=metal --enable-gpu"  more Chrome switches, e.g. the real GPU instead of software GL (frame
//                                           rates and the auto lag handler measured as on a player's machine)
//
// steps.js is the BODY of an async function run in the page, e.g.
//   await until(() => window.meta, 30000); meta.standAt("memes"); await sleep(1500); await shot("memes");
//   return { pos: meta.stats().pos };
// Inside it: sleep(ms); until(fn, ms) (resolves fn()'s first truthy value, or null after ms); shot(name) (saves
// <--shots dir>/<name>.png); click(selector); press(selector or element) (a real, trusted click: the first press
// that lets sound start); prof(name, ms) (where the page's own work goes for so long: <--shots dir>/<name>.cpuprofile,
// for tools/prof.mjs); text(selector); size(width, height) (the page at another size from here on: a phone below
// 700 wide); slow(n) (the page's own work takes n times as long from here on, as on a phone's or a headset's chip; 1: as
// it is); line(mbps, ms, cache) (the page's line at so many Mbit/s, ms there and back, from here on; 0: as it is; cache false: every load a first visit). Phone widths (< 700) are emulated as a phone
// (mobile viewport, touch); --phone does it at any width (a phone on its side, 844×390). --safe-area emulates a notch
// phone's insets as env(safe-area-inset-*) reads them, e.g. 47,0,34,0 upright and 0,47,21,47 on its side.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const flag = (k) => process.argv.includes(`--${k}`);
const url = arg("url");
if (!url) {
  console.error("usage: node game/tools/playtest.mjs --url http://127.0.0.1:PORT/ [--script steps.js] [--shots dir] [--shot out.png] [--width 1280] [--height 900] [--wait 2500] [--title]");
  process.exit(2);
}
const W = Number(arg("width", 1280));
const H = Number(arg("height", 900));
const WAIT = Number(arg("wait", 2500));
const TIMEOUT = Number(arg("timeout", 600000));
const SHOTS = arg("shots", ".");
const CHROME = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// --profile dir: keep the browser's profile (cookies, storage) there across runs, e.g. sign up once, then play
const KEEP = arg("profile");
const profile = KEEP ? (fs.mkdirSync(KEEP, { recursive: true }), KEEP) : fs.mkdtempSync(path.join(os.tmpdir(), "send-playtest-"));
if (KEEP) fs.rmSync(path.join(profile, "DevToolsActivePort"), { force: true }); // the last run's port, not this one's
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu-sandbox",
    "--enable-unsafe-swiftshader",
    `--window-size=${W},${H}`,
    ...(process.env.MAP_RULES ? [`--host-resolver-rules=${process.env.MAP_RULES}`] : []),
    ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(/\s+/).filter(Boolean) : []),
    "about:blank",
  ],
  { stdio: "ignore" },
);
const cleanup = () => {
  try {
    chrome.kill("SIGKILL");
  } catch {}
  try {
    if (!KEEP) fs.rmSync(profile, { recursive: true, force: true });
  } catch {}
};
process.on("exit", cleanup);
const errors = []; // (and what it had to say till then, where it gives up)
const hardStop = setTimeout(() => {
  console.log(JSON.stringify({ result: null, errors: [`playtest: gave up after ${TIMEOUT} ms`, ...errors] }, null, 2));
  process.exit(1);
}, TIMEOUT);

// the DevTools port Chrome picked
let port = null;
for (let i = 0; i < 200 && !port; i++) {
  try {
    port = Number(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
  } catch {}
  if (!port) await sleep(100);
}
if (!port) {
  console.error("playtest: Chrome did not start (set CHROME_BIN?)");
  process.exit(2);
}
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));

let seq = 0;
const pending = new Map();
const cdp = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__shot") {
    // the script asked for a screenshot: shot("name") saves <--shots dir>/name.png; shot("name.webp") a
    // WebP of the page as wide as it is (tools/portal-previews.mjs: a portal's arrival picture)
    fs.mkdirSync(SHOTS, { recursive: true });
    const name = msg.params.payload.replace(/[^\w.-]/g, "_"), webp = name.endsWith(".webp");
    cdp("Page.captureScreenshot", webp ? { format: "webp", quality: 78 } : { format: "png" })
      .then((r) => fs.writeFileSync(path.join(SHOTS, webp ? name : name + ".png"), Buffer.from(r.data, "base64")))
      .catch(() => {});
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__prof") {
    // prof(name, ms): the page's own work, function by function
    const [name, ms] = JSON.parse(msg.params.payload);
    cdp("Profiler.enable")
      .then(() => cdp("Profiler.setSamplingInterval", { interval: 200 }))
      .then(() => cdp("Profiler.start"))
      .then(() => sleep(ms))
      .then(() => cdp("Profiler.stop"))
      .then((r) => (fs.mkdirSync(SHOTS, { recursive: true }), fs.writeFileSync(path.join(SHOTS, name.replace(/[^\w.-]/g, "_") + ".cpuprofile"), JSON.stringify(r.profile))))
      .catch((e) => errors.push(`prof: ${e.message}`));
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__press") {
    // press(selector): a real (trusted) mouse click at the element's centre, which counts as the player's first
    // press, so sound can start (a script's el.click() does not)
    const [x, y] = JSON.parse(msg.params.payload);
    for (const type of ["mousePressed", "mouseReleased"]) cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }).catch(() => {});
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__size") {
    // size(width, height, touch): the page is shown at another size from here on (a phone below 700 wide, with touch; or as told), so one
    // browser can measure a screen at several sizes (tools/fit-steps.js)
    const [w, h, touch] = JSON.parse(msg.params.payload);
    const small = touch ?? w < 700;
    cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: Number(arg("dpr", 0)) || (small ? 2 : 1), mobile: small })
      .then(() => cdp("Emulation.setTouchEmulationEnabled", small ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }))
      .catch(() => {});
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__slow") {
    cdp("Emulation.setCPUThrottlingRate", { rate: Math.max(1, Number(msg.params.payload) || 1) }).catch(() => {});
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__line") {
    const [mbps, ms, cache = true] = JSON.parse(msg.params.payload), rate = mbps > 0 ? (mbps * 1e6) / 8 : -1;
    cdp("Network.enable").then(() => cdp("Network.setCacheDisabled", { cacheDisabled: !cache })).then(() => cdp("Network.emulateNetworkConditions", { offline: false, latency: mbps > 0 ? ms : 0, downloadThroughput: rate, uploadThroughput: rate })).catch(() => {});
  } else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__still") {
    // the pretend headset (tools/vr-headset.js) has the picture: the page's own animations stand still, as they may
    // where a browser draws only the headset ("1"), and run again after ("0")
    cdp("Animation.setPlaybackRate", { playbackRate: msg.params.payload === "1" ? 0 : 1 }).catch(() => {});
  } else if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    errors.push(`exception: ${d.exception?.description ?? d.text}`.slice(0, 400));
  } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    errors.push(("console: " + msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")).slice(0, 400));
  } else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
    errors.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ""}`.trim().slice(0, 400));
  }
};

await cdp("Runtime.enable");
await cdp("Page.enable");
await cdp("Log.enable");
const phone = W < 700 || flag("phone");
await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: Number(arg("dpr", 0)) || (phone ? 2 : 1), mobile: phone });
if (phone) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
const SAFE = String(arg("safe-area", "")).split(",").filter(Boolean).map(Number);
if (SAFE.length === 4) {
  const [top, right, bottom, left] = SAFE;
  await cdp("Emulation.setSafeAreaInsetsOverride", { insets: { top, topMax: top, right, rightMax: right, bottom, bottomMax: bottom, left, leftMax: left } });
}
await cdp("Runtime.addBinding", { name: "__shot" });
await cdp("Runtime.addBinding", { name: "__prof" });
await cdp("Runtime.addBinding", { name: "__press" });
await cdp("Runtime.addBinding", { name: "__size" });
await cdp("Runtime.addBinding", { name: "__still" });
await cdp("Runtime.addBinding", { name: "__slow" });
await cdp("Runtime.addBinding", { name: "__line" });
if (arg("init")) await cdp("Animation.enable");
// (main.js lets a guest who chose "Play as a guest" this visit past the title: title.guest, since 90dbf939; title.seen alone
// no longer does, and a world page sat on the title, "never ready")
if (!flag("title")) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "try { sessionStorage.setItem('title.seen', '1'); sessionStorage.setItem('title.guest', '1') } catch {}" });
if (!flag("launch")) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "try { sessionStorage.setItem('launch.off', '1') } catch {}" });
// --init file.js: run before every page's own scripts (e.g. a guest realm hero in localStorage for /citadel)
if (arg("init")) await cdp("Page.addScriptToEvaluateOnNewDocument", { source: fs.readFileSync(arg("init"), "utf8") });
// --bypass-csp: the page's Content-Security-Policy off, for a test-only stand-in that talks to a local chain (the World
// Kit's testnet rehearsal: an in-page wallet whose RPC is a Hardhat node). Never for a check of the page itself.
if (flag("bypass-csp")) await cdp("Page.setBypassCSP", { enabled: true });
await cdp("Page.navigate", { url });
await sleep(WAIT);

// the page is up: the HUD (the game booted) or the title screen
const ready = flag("title") ? ".title-screen" : ".hud, .title-screen";
await cdp("Runtime.evaluate", {
  expression: `new Promise((r) => { const t = Date.now(); (function w() { if (document.querySelector(${JSON.stringify(ready)}) || Date.now() - t > 60000) r(); else setTimeout(w, 200); })(); })`,
  awaitPromise: true,
});

async function runScript(file) {
  const body = fs.readFileSync(file, "utf8");
  const expression = `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await sleep(150); } return null; };
    const shot = async (name) => { window.__shot(name); await sleep(1500); };
    const prof = async (name, ms = 4000) => { window.__prof(JSON.stringify([name, ms])); await sleep(ms + 1200); };
    const click = (sel) => { const e = document.querySelector(sel); if (!e) throw new Error("no " + sel); e.click(); return e; };
    const text = (sel) => document.querySelector(sel)?.innerText ?? null;
    const size = async (w, h, touch) => { window.__size(JSON.stringify([w, h, touch])); await until(() => innerWidth === w && innerHeight === h, 4000); await sleep(350); };
    const slow = (n = 1) => window.__slow(String(n));
    const line = async (mbps = 0, ms = 40, cache = true) => (window.__line(JSON.stringify([mbps, ms, cache])), sleep(300));
    const press = async (el) => { el = typeof el === "string" ? document.querySelector(el) : el; if (!el) throw new Error("nothing to press"); const b = el.getBoundingClientRect(); window.__press(JSON.stringify([b.x + b.width / 2, b.y + b.height / 2])); await sleep(300); return el; };
    ${body}
  })()`;
  try {
    const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: TIMEOUT });
    if (r.exceptionDetails) errors.push(`script: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`.slice(0, 600));
    return r.result?.value ?? null;
  } catch (e) {
    errors.push(`script: ${e.message}`);
    return null;
  }
}
let result = arg("script") ? await runScript(arg("script")) : null;
// --then url --then-script file: the same browser goes on to another page (a sign-up's session cookie and all) and
// runs a second script there; the result is { first, then }
// (each --then may repeat, paired in order with its --then-script: a walk through several pages in one browser; --then -
// navigates nowhere: the next script runs on whatever page the last one's game went to, a portal or a button)
const all = (k) => process.argv.flatMap((v, i) => (v === `--${k}` ? [process.argv[i + 1]] : []));
const thens = all("then"), thenScripts = all("then-script");
if (thens.length) {
  const steps = [];
  for (let i = 0; i < thens.length; i++) {
    if (thens[i] !== "-") await cdp("Page.navigate", { url: new URL(thens[i], url).href }); // ("-": stay, wherever the page itself went)
    await sleep(WAIT);
    steps.push(thenScripts[i] ? await runScript(thenScripts[i]) : null);
  }
  result = { first: result, then: steps.length === 1 ? steps[0] : steps };
}
const shotFile = arg("shot");
if (shotFile) {
  await sleep(400);
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(shotFile, Buffer.from(r.data, "base64"));
}
await sleep(1600); // a shot("…") the script asked for just before returning lands
clearTimeout(hardStop);
ws.close();
cleanup();
// exit once the whole report is written: a pipe takes it in 8 KB pieces on macOS, and exiting first cuts it there
process.stdout.write(JSON.stringify({ result, errors }, null, 2) + "\n", () => process.exit(errors.length ? 1 : 0));
