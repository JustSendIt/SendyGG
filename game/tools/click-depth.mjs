// The three-click check (UNIVERSE.md §9): from the front door, how many clicks
// (or taps, or key presses; typing is free) does it take to reach every Menu
// entry, every HUD sheet, every place tab and every play-layer verb? It drives
// the running game in headless Chrome (its own throwaway profile, muted) and
// fails if anything is deeper than three, or if a Menu entry opens nothing.
//
//   node game/tools/click-depth.mjs --url http://127.0.0.1:4747 [--places hero,amm] [--no-search] [--no-tab]
//                                    [--width 1280 --height 800] [--json out.json]
//
// How it counts:
//   1 click   the HUD's buttons (its sheets, the Menu) from the front door
//   2 clicks  every Menu entry; a place opens at its Play tab
//   3 clicks  a place's other tabs, and every verb its Play tab shows (data-fn controls)
//   verbs a Play tab doesn't show for this player (closed folds, owner's desks, things that need
//   something first) are tried the search way: Menu → search result (the verb's tag typed in) →
//   the spotlighted control, which is the third click
// The verbs are the play layers' fn tags (public/meta/verbs.json, from game/tools/verb-index.mjs).
// Past Sendy Universe (the owner, 2026-12-06: a Menu for each world, Sendy Universe its side tab): from the Playground,
// the Menu (1), its 🌌 tab (2) and everything in the tab (3); then one of its places, which must go into Sendy Universe
// and open there (the world change: menuworld.js NEXT_KEY). --no-tab leaves this out.
// Exit code: 0 all within three, 1 something deeper or missing, 2 couldn't run.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const flag = (k) => process.argv.includes(`--${k}`);
const BASE = (arg("url") ?? "").replace(/\/+$/, "");
if (!BASE) {
  console.error("usage: node game/tools/click-depth.mjs --url http://127.0.0.1:PORT [--places a,b] [--no-search] [--json out.json]");
  process.exit(2);
}
const W = Number(arg("width", 1280)), H = Number(arg("height", 800));
const ONLY = arg("places") ? new Set(arg("places").split(",")) : null;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- headless Chrome over the DevTools protocol -------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "send-click-depth-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-gpu-sandbox", `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
const cleanup = () => {
  try {
    chrome.kill("SIGKILL");
  } catch {}
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch {}
};
process.on("exit", cleanup);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130)); // exit runs cleanup: no Chrome left behind
let port = null;
for (let i = 0; i < 400 && !port; i++) {
  await sleep(100);
  try {
    port = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0];
  } catch {}
}
if (!port) {
  console.error("Chrome did not start");
  process.exit(2);
}
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
const pageErrors = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method === "Runtime.exceptionThrown") pageErrors.push(String(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text).slice(0, 300));
};
const cdp = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
/** Runs `body` (an async function body) in the page and returns its value. */
async function run(body, timeout = 120000) {
  const r = await cdp("Runtime.evaluate", { expression: `(async () => { ${HELPERS}\n${body} })()`, awaitPromise: true, returnByValue: true, timeout });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
}
const HELPERS = `
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await sleep(120); } return null; };
  const shown = (e) => e && e.offsetParent !== null && !e.closest("details:not([open]) > :not(summary)");
  const front = () => (window.__front ?? "world");
  const nav = await import("/js/nav.js"); // the page's own router: one word per page, the rest in history.state
  const route = () => nav.here() ?? "";
  const tidy = async () => {
    document.querySelectorAll(".fx-spot").forEach((e) => e.remove());
    for (let i = 0; i < 4; i++) {
      document.querySelectorAll(".dlg-skip, .sheet.open .sheet-x, .meta-sheet.open .meta-x, .modal .modal-x, .fx-reveal, .lp .lp-x").forEach((b) => b.click());
    if (document.documentElement.classList.contains("ui-off")) (await import("/js/engine/hideui.js")).setUiHidden(false);
      if (document.querySelector(".meta-menu.open")) document.querySelector(".meta-menu.open .meta-x")?.click();
      await sleep(120);
    }
    delete document.documentElement.dataset.spot;
  };
  const state = () => ({
    hash: "#" + route(),
    sheet: document.querySelector(".sheet.open")?.getAttribute("aria-label") ?? null,
    menu: Boolean(document.querySelector(".meta-menu.open")),
    panel: document.querySelector(".meta-sheet.open")?.dataset.panel ?? null,
    tab: document.querySelector('.scene-tab[aria-selected="true"]')?.textContent.trim() ?? null,
    pad: Boolean(document.querySelector(".lp")), // (the launch pad over the world)
    uiOff: document.documentElement.classList.contains("ui-off"), // (Hide the buttons)
  });
`;

await cdp("Runtime.enable");
await cdp("Page.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: W < 700 });
await cdp("Page.navigate", { url: `${BASE}/` });

// --- past the title ----------------------------------------------------------------------------
const ENTER = `
  await until(() => document.querySelector(".hud") || document.querySelector(".title-menu button"), 60000);
  for (let t = 0; t < 120 && document.querySelector(".title-screen"); t++) {
    const b = [...document.querySelectorAll(".title-menu button")].filter((x) => !x.disabled);
    const cont = b.find((x) => /Continue/.test(x.textContent)), fresh = b.find((x) => /New game/.test(x.textContent));
    const guest = document.querySelector(".title-guest"); // (a public server's title: explore as a guest)
    if (cont) cont.click();
    else if (guest && !fresh) guest.click();
    else if (fresh) {
      fresh.click();
      await until(() => document.querySelector(".title-input"));
      document.querySelector(".title-input").value = "Depth";
      [...document.querySelectorAll(".title-menu button")].find((x) => /forge/i.test(x.textContent))?.click();
    }
    await sleep(500);
  }
  await until(() => document.querySelector(".hud") && !document.querySelector(".title-screen"), 30000);
  await sleep(2500);
  window.__front = document.body.dataset.view === "world" ? "world" : "map"; // the route "/" opens
  await tidy();
  return { front: window.__front, hud: Boolean(document.querySelector(".hud")) };
`;
const entered = await run(ENTER);
/** An entry that's a page of its own (a sport, the Colosseum, another world) navigates away: it opened, and the crawl
 *  goes back to the front door (past the title again) to carry on. */
const away = (e) => /navigated or closed|Execution context was destroyed/.test(String(e?.message ?? e));
const reenter = async () => {
  await cdp("Page.navigate", { url: `${BASE}/` });
  await sleep(2000);
  await run(ENTER).catch(() => null);
};
if (!entered?.hud) {
  console.error("could not get past the title screen");
  process.exit(2);
}
console.log(`front door: #${entered.front}`);

const reached = new Map(); // target → depth
const note = (target, depth) => {
  if (!reached.has(target) || reached.get(target) > depth) reached.set(target, depth);
};
const problems = [];

// --- depth 1: the HUD's buttons ------------------------------------------------------------------
const hudButtons = await run(`return [...document.querySelectorAll(".hud button")].filter(shown).map((b, i) => b.id || b.className.split(" ").slice(0, 2).join(".") + ":" + i);`);
for (let i = 0; i < hudButtons.length; i++) {
  const out = await run(`
    await tidy();
    if (route() !== front()) { nav.go(front()); await sleep(800); }
    const b = [...document.querySelectorAll(".hud button")].filter(shown)[${i}];
    if (!b) return null;
    b.click();
    await sleep(700);
    const s = state();
    await tidy();
    return s;
  `).catch(async (err) => {
    if (!away(err)) throw err;
    await sleep(2500);
    await reenter();
    return null; // (a HUD button that's a page of its own: the crawl carries on from the front door)
  });
  if (!out) continue;
  if (out.sheet) note(`sheet:${out.sheet}`, 1);
  if (out.menu) note("menu", 1);
  const m = out.hash.match(/^#loc\/([^/]+)/);
  if (m) note(`place:${m[1]}`, 1);
}
if (!reached.has("menu")) problems.push("the Menu button isn't in the HUD");

// --- depth 2: every Menu entry -------------------------------------------------------------------
const entries = await run(`
  document.querySelector("#hud-menu-btn")?.click();
  await until(() => document.querySelector(".meta-menu.open"), 3000);
  const list = [...document.querySelectorAll(".meta-menu .meta-feature, .meta-menu .meta-more button, .meta-menu .meta-place-go")].map((b) => ({ feature: b.dataset.feature ?? null, place: b.dataset.place ?? null, label: b.textContent.trim().slice(0, 40) }));
  await tidy();
  return list;
`);
console.log(`menu: ${entries.length} entries`);
const placeIds = [];
for (const e of entries) {
  if (e.place && ONLY && !ONLY.has(e.place)) continue;
  const sel = e.place ? `.meta-place-go[data-place="${e.place}"]` : `[data-feature="${e.feature}"]`;
  const out = await run(`
    await tidy();
    if (route() !== front()) { nav.go(front()); await sleep(700); }
    document.querySelector("#hud-menu-btn")?.click();
    await until(() => document.querySelector(".meta-menu.open"), 3000);
    document.querySelector('.meta-menu ${sel}')?.click();
    await until(() => document.querySelector(".sheet.open, .meta-sheet.open, .scene") || route() !== front(), 6000);
    await sleep(600);
    return state();
  `).catch(async (err) => {
    if (!away(err)) throw err;
    await sleep(2500);
    await reenter();
    return { hash: "#away", sheet: null, panel: null };
  });
  const target = e.place ? `place:${e.place}` : `menu:${e.feature}`;
  const opened = out.sheet || out.panel || out.pad || out.uiOff || out.hash.slice(1) !== entered.front;
  if (!opened) problems.push(`Menu entry "${e.label}" opened nothing`);
  else note(target, 2);
  if (out.sheet) note(`sheet:${out.sheet}`, 2);
  if (e.place) placeIds.push(e.place);
}

// --- depth 3: each place's tabs and the verbs its Play tab shows --------------------------------------
const verbsIndex = JSON.parse(fs.readFileSync(path.join(GAME, "public/meta/verbs.json"), "utf8")).verbs;
const verbPlaces = new Map(); // tag → places
for (const [tag, places] of Object.entries(verbsIndex)) verbPlaces.set(tag, places);
const shownOn = new Map(); // place → Set(tags shown on its Play tab)
for (const id of placeIds) {
  const out = await run(`
    await tidy();
    nav.go("loc/${id}/play");
    await until(() => document.querySelector('.scene[data-loc="${id}"] .scene-tab'), 15000);
    await sleep(2500); // stations draw as their reads come in
    await tidy();
    const tabs = [...document.querySelectorAll(".scene-tab")].map((t) => t.textContent.trim());
    const tags = new Set();
    let disabled = 0;
    for (const el of document.querySelectorAll(".scene-body [data-fn]")) {
      if (!shown(el)) continue;
      if (el.disabled) disabled++;
      for (const t of el.dataset.fn.split(/\\s+/)) tags.add(t);
    }
    return { tabs, tags: [...tags], disabled };
  `);
  for (const t of out.tabs) note(`tab:${id}:${t.replace(/^\W+\s*/, "")}`, /Play/.test(t) ? 2 : 3);
  shownOn.set(id, new Set(out.tags));
  for (const tag of out.tags) note(`verb:${tag}`, 3);
}

// --- the rest of the verbs, the search way -----------------------------------------------------------
const missing = [...verbPlaces.entries()].filter(([tag, places]) => !reached.has(`verb:${tag}`) && (!ONLY || places.some((p) => ONLY.has(p))));
console.log(`verbs: ${reached.size && [...reached.keys()].filter((k) => k.startsWith("verb:")).length} shown on a Play tab, ${missing.length} to try by search${flag("no-search") ? " (skipped: --no-search)" : ""}`);
if (!flag("no-search")) {
  for (const [tag] of missing) {
    const ok = await run(`
      await tidy();
      if (route() !== front()) { nav.go(front()); await sleep(500); }
      document.querySelector("#hud-menu-btn")?.click();
      await until(() => document.querySelector(".meta-menu.open"), 3000);
      const input = document.querySelector(".meta-search");
      input.value = ${JSON.stringify(tag)};
      input.dispatchEvent(new Event("input"));
      const hit = await until(() => [...document.querySelectorAll(".meta-result-verb")].find((b) => b.dataset.verb === ${JSON.stringify(tag)}), 5000);
      if (!hit) return "no search result";
      hit.click();
      const spot = await until(() => document.documentElement.dataset.spot === ${JSON.stringify(tag)}, 20000);
      return spot ? true : "no spotlight";
    `);
    if (ok === true) note(`verb:${tag}`, 3);
    else problems.push(`verb ${tag}: ${ok}`);
  }
}

// --- the HUD's sheets: every one must be reached --------------------------------------------------------
for (const s of ["journal", "trophies", "calendar", "pass", "ranking", "settings", "ready", "wallet"]) if (!reached.has(`sheet:${s}`)) problems.push(`HUD sheet "${s}" not reached`);
if (!reached.has("sheet:account") && !reached.has("sheet:cast")) problems.push(`HUD sheet "account"/"cast" not reached`);

// --- past Sendy Universe: the Menu, its 🌌 tab, anything in it (three); one place there, by the world change -------
if (!flag("no-tab")) {
  await cdp("Page.navigate", { url: `${BASE}/playground` });
  await sleep(1500);
  const tab = await run(`
    await until(() => document.querySelector("#hud-menu-btn") && !document.querySelector(".title-screen"), 90000);
    await sleep(2500);
    await tidy();
    document.querySelector("#hud-menu-btn")?.click();
    await until(() => document.querySelector(".meta-menu.open"), 3000);
    const t = document.querySelector('.meta-menu .meta-tab[data-tab="universe"]');
    if (!t) return { tab: false, title: document.querySelector(".meta-title")?.textContent ?? null };
    t.click();
    await until(() => document.querySelector(".meta-u-places .meta-place-go"), 10000);
    const out = { tab: true, title: document.querySelector(".meta-title")?.textContent ?? null, features: [...document.querySelectorAll(".meta-menu .meta-universe [data-feature]")].map((b) => b.dataset.feature), places: [...document.querySelectorAll(".meta-menu .meta-u-places .meta-place-go")].map((b) => b.dataset.place) };
    const first = document.querySelector(".meta-menu .meta-u-places .meta-place-go");
    out.going = first?.dataset.place ?? null;
    // (after this returns: the portal's card, its Go, then the world change reloads the page)
    setTimeout(() => (first?.click(), setTimeout(() => document.querySelector(".portal-card:not([hidden]) .portal-card-go")?.click(), 1500)), 300);
    return out;
  `).catch((e) => ({ tab: false, error: e.message }));
  if (!tab?.tab) problems.push(`past Sendy Universe (the Playground, "${tab?.title}") the Menu has no 🌌 Sendy Universe tab${tab?.error ? `: ${tab.error}` : ""}`);
  else {
    for (const f of tab.features) note(`tab:${f}`, 3);
    for (const p of tab.places) note(`tab:place:${p}`, 3);
    console.log(`the 🌌 tab in the Playground ("${tab.title}"): ${tab.features.length} entries, ${tab.places.length} places`);
    await sleep(4000);
    const there = await run(`
      await until(() => window.meta?.layout?.kind === "spiral", 90000);
      await until(() => route().startsWith("loc/") || document.querySelector(".scene"), 20000);
      return { path: location.pathname, route: route(), title: document.querySelector(".meta-title")?.textContent ?? null };
    `).catch((e) => ({ error: e.message }));
    if (!there?.route?.includes(tab.going)) problems.push(`the 🌌 tab's ${tab.going} didn't open in Sendy Universe (${JSON.stringify(there)})`);
    else console.log(`the 🌌 tab's ${tab.going}: into Sendy Universe and open (${there.path})`);
  }
}

// --- the report ---------------------------------------------------------------------------------
const deep = [...reached.entries()].filter(([, d]) => d > 3);
for (const [t, d] of deep) problems.push(`${t} takes ${d} clicks`);
const byKind = {};
for (const [t, d] of reached) {
  const k = t.split(":")[0];
  byKind[k] ??= { count: 0, max: 0 };
  byKind[k].count++;
  byKind[k].max = Math.max(byKind[k].max, d);
}
console.log("reached (count, deepest):");
for (const [k, v] of Object.entries(byKind)) console.log(`  ${k.padEnd(6)} ${String(v.count).padStart(4)}  ${v.max} click${v.max === 1 ? "" : "s"}`);
if (pageErrors.length) console.log(`page errors: ${pageErrors.length}\n  ${pageErrors.slice(0, 5).join("\n  ")}`);
if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify({ front: entered.front, reached: Object.fromEntries(reached), problems, pageErrors }, null, 1));
if (problems.length) {
  console.log(`FAIL: ${problems.length} problem(s)\n  ${problems.slice(0, 40).join("\n  ")}`);
  ws.close();
  process.exit(1);
}
console.log("OK: everything within three clicks");
ws.close();
process.exit(0);
