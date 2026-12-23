// The clean addresses (public/js/routes.js; the owner, 2026-11-29: "Make all routes on the site clean without any
// characters, just letters"): every page is one word of lowercase letters, every old address leads to its word, and
// the page, the realm and the server read the same table.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { LANDS, PAGES, PLACES, REALM_AREAS, REALM_AREA_NAMES, REALM_HUB, REALM_SEA, TABS, WORDS, hashRoute, pathOf, placeOf, realmAreaOf, resolve, routeOf } from "../../public/js/routes.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC = path.join(GAME, "public");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
/** The top-level keys of `const NAME = { ... };` in a source file. */
function keysOf(text, name) {
  const at = text.indexOf(`const ${name} = {`);
  assert.ok(at >= 0, `${name} is in the file`);
  const body = text.slice(at, text.indexOf("\n};", at));
  return [...body.matchAll(/^ {2}([A-Za-z_][A-Za-z0-9_]*):/gm)].map((m) => m[1]);
}

test("routes: every page is one word of lowercase letters, and no two pages share one", () => {
  assert.equal(new Set(WORDS).size, WORDS.length);
  for (const w of WORDS) assert.match(w, /^[a-z]+$/, w);
  assert.deepEqual(PAGES, ["world", "map", "about", "whitepaper", "launch", "playground", "worlds", "admin"]); // (/launch: the launch pad on its own, js/padgate.js; /playground: the Crystal Palace, meta/worlds.js; /worlds and /admin: the World Kit, js/kit/)
  // no page takes a top-level file or folder of public/ (the Realm Gate's /realm beside the realm's own files in
  // /realm/... is the one, and only the exact word is the page), nor the server's own routes
  const top = new Set(readdirSync(PUBLIC).map((f) => f.replace(/\.[^.]+$/, "")));
  for (const w of WORDS) if (w !== "realm") assert.ok(!top.has(w), `/${w} is a file or folder of public/`);
  for (const w of ["api", "rpc", "vendor", "index"]) assert.ok(!WORDS.includes(w), w);
});

test("routes: the places are engine/locations.js's, each at its id in lowercase", () => {
  assert.deepEqual(PLACES, keysOf(src("public/js/engine/locations.js"), "LOCATIONS"));
  for (const id of PLACES) {
    assert.equal(placeOf(id.toLowerCase()), id);
    assert.equal(pathOf(`loc/${id}`).path, `/${id.toLowerCase()}`);
  }
  const scene = src("public/js/engine/scene.js");
  const tabs = scene.slice(scene.indexOf("const TABS = ["), scene.indexOf("];", scene.indexOf("const TABS = [")));
  assert.deepEqual(TABS, [...tabs.matchAll(/\{ id: "(\w+)"/g)].map((m) => m[1]));
});

test("routes: the Kingdom Realm's areas are its own (realm/areas/data.js), and realm.js keeps the same table", async () => {
  const { realmAreas } = await import("../../public/realm/areas/data.js");
  assert.deepEqual(Object.keys(REALM_AREAS).sort(), Object.keys(realmAreas()).sort());
  // realm.js is a classic script: run it with just enough of a browser to read its table
  const store = () => ({ getItem: () => null, setItem() {}, removeItem() {} });
  const win = { location: { search: "", pathname: "/kingdomfields", hash: "", origin: "https://sendy.gg", protocol: "https:", host: "sendy.gg" }, history: { state: null, replaceState() {} }, sessionStorage: store(), localStorage: store(), addEventListener() {}, document: { getElementById: () => null } };
  win.window = win;
  vm.runInNewContext(src("public/realm/realm.js"), Object.assign(win, { URLSearchParams, URL, JSON, Object, Date, Math, Number, String, console }));
  assert.deepEqual({ ...win.REALM.AREA_PATHS }, REALM_AREAS);
  assert.equal(win.REALM.HUB, `/${REALM_HUB}`);
  assert.equal(win.REALM.SEA, `/${REALM_SEA}`);
  assert.equal(win.REALM.here.area, "fields");
  // the realm's own words: its hub, its sea, each area by its sign
  assert.equal(realmAreaOf("/monsterlair"), "cave");
  assert.equal(realmAreaOf("/forge"), null);
  // and the names the loading screen shows are the areas' own titles
  const A = realmAreas();
  for (const [k, n] of Object.entries(REALM_AREA_NAMES)) assert.equal(n, k === "fields" || k === "city" || k === "woods" || k === "docks" || k === "avenues" ? A.fields.regions.find((r) => r.title === n)?.title : A[k].title, k);
});

test("routes: the server answers every word with its page", () => {
  assert.deepEqual(resolve("/"), { page: "index.html" });
  for (const w of [...PAGES, ...PLACES.map((p) => p.toLowerCase())]) assert.deepEqual(resolve(`/${w}`), { page: "index.html" }, w);
  assert.deepEqual(resolve("/realm"), { page: "index.html" }, "the Realm Gate (a place)");
  assert.deepEqual(resolve(`/${REALM_HUB}`), { page: "realm/index.html" });
  assert.deepEqual(resolve(`/${REALM_SEA}`), { page: "realm/sea3d/index.html" });
  // the Kingdom Realm's areas are lands of the Universe's engine (js/meta/land/realm.js): the app's page
  for (const w of Object.values(REALM_AREAS)) assert.deepEqual(resolve(`/${w}`), { page: "index.html" }, w);
  assert.deepEqual(LANDS, ["citadel", "royale", "arenas", "skate", ...Object.values(REALM_AREAS)]);
  // the pages it serves are there
  for (const f of new Set(WORDS.map((w) => resolve(`/${w}`).page))) assert.ok(readdirSync(path.dirname(path.join(PUBLIC, f))).includes(path.basename(f)), f);
  // not pages: the files, the API, a word that is no page
  for (const p of ["/css/game.css", "/js/main.js", "/realm/realm.css", "/realm/world3d/main.js", "/api/config", "/rpc", "/nowhere", "/forge/play", "/loc/forge", "/dev/art.html", "/vendor/ethers.min.js"]) assert.equal(resolve(p), null, p);
});

test("routes: every old address 301s to its word, its other query words kept", () => {
  const cases = {
    "/index.html": "/",
    "/index.html?net=testnet": "/?net=testnet",
    "/World": "/world",
    "/world/": "/world",
    "/heroDrop": "/herodrop",
    "/HERODROP/": "/herodrop",
    "/IdOffice?x=1": "/idoffice?x=1",
    "/realm/": "/kingdomrealm",
    "/realm/index.html": "/kingdomrealm",
    "/realm/?create=1": "/kingdomrealm?create=1",
    "/realm/?armory=1&back=%2Frealm%2Fworld3d%2F%3Farea%3Dcity": "/kingdomrealm?armory=1&back=%2Frealm%2Fworld3d%2F%3Farea%3Dcity",
    "/realm/?net=testnet": "/kingdomrealm?net=testnet",
    "/realm/world3d/": "/kingdomfields",
    "/realm/world3d": "/kingdomfields",
    "/realm/world3d/index.html?area=city": "/kingdomcity",
    "/realm/world3d/?area=cave&from=fields": "/monsterlair?from=fields",
    "/realm/world3d/?area=cave_b1": "/crystaltunnels",
    "/realm/world3d/?area=cave_b2": "/hollow",
    "/realm/world3d/?area=workshop&from=city": "/blacksmith?from=city",
    "/realm/world3d/?area=arena&from=city&net=testnet": "/colosseum?from=city&net=testnet",
    "/realm/world3d/?area=clubhouse&plot=3": "/clubhouse?plot=3",
    "/realm/world3d/?area=nowhere": "/kingdomfields",
    "/realm/sea3d/?from=docks": "/kingdomsea?from=docks",
    "/realm/sea3d/": "/kingdomsea",
  };
  for (const [from, to] of Object.entries(cases)) {
    const u = new URL(from, "https://sendy.gg");
    assert.deepEqual(resolve(u.pathname, u.search), { redirect: to }, from);
    const at = new URL(to, "https://sendy.gg");
    assert.ok(resolve(at.pathname, at.search)?.page, `${to} is a page`);
    assert.match(at.pathname, /^\/[a-z]*$/, `${to}: one word`);
  }
});

test("routes: every old #route reads as its page, its tab and verb in the state", () => {
  const cases = [
    ["#world", "/world", {}],
    ["#map", "/map", {}],
    ["#about", "/about", {}],
    ["#about/guide", "/about", {}],
    ["#about/paper", "/whitepaper", {}],
    ["#loc/forge", "/forge", {}],
    ["#loc/idoffice/play", "/idoffice", { tab: "play" }],
    ["#loc/heroDrop/codex", "/herodrop", { tab: "codex" }],
    ["#loc/codex/bench/ForgeFacet.forge", "/codex", { tab: "bench", fn: "ForgeFacet.forge" }],
    ["#hub", "/map", {}],
    ["#forge", "/forge", {}],
    ["#kingdom", "/hero", {}],
    ["#farms", "/amm", {}],
    ["#chain", "/chronicle", {}],
    ["#workshop", "/codex", {}],
    ["#workshop/amm", "/amm", { tab: "codex" }],
  ];
  for (const [hash, p, state] of cases) assert.deepEqual(pathOf(hashRoute(hash)), { path: p, state }, hash);
  for (const h of ["", "#", "#paper-3", "#nowhere", "#loc"]) assert.equal(hashRoute(h), null, h);
  assert.equal(pathOf("loc/party/2"), null, "an AirDrop Party is a sheet, not a page");
  assert.equal(pathOf("loc/nowhere"), null);
  // and back: a path and its state are the route the page has always routed on
  assert.equal(routeOf("/whitepaper", null), "about/paper");
  assert.equal(routeOf("/herodrop", { tab: "codex" }), "loc/heroDrop/codex");
  assert.equal(routeOf("/codex", { tab: "bench", fn: "ForgeFacet.forge" }), "loc/codex/bench/ForgeFacet.forge");
  assert.equal(routeOf("/forge", { tab: "nope", fn: "x" }), "loc/forge", "a made-up state is dropped");
  assert.equal(routeOf("/forge", { tab: "play", fn: "<img>" }), "loc/forge/play");
  assert.equal(routeOf("/kingdomfields", null), "kingdomfields", "a realm area is a land of the app");
  assert.equal(routeOf("/monsterlair", { from: "fields" }), "monsterlair");
  assert.deepEqual(pathOf("hollow"), { path: "/hollow", state: {} });
  assert.equal(routeOf("/nowhere", null), null);
  for (const id of PLACES) for (const tab of TABS) assert.equal(routeOf(pathOf(`loc/${id}/${tab}`).path, pathOf(`loc/${id}/${tab}`).state), `loc/${id}/${tab}`);
});

test("nav: go() adds a step, back and forward read it again, an old #route turns into its path in place", async () => {
  const steps = [{ url: "/", state: null }];
  let at = 0;
  const events = [];
  const loc = () => new URL(steps[at].url, "https://sendy.gg");
  const store = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  };
  const g = globalThis;
  const saved = Object.fromEntries(["location", "history", "sessionStorage", "localStorage", "document", "dispatchEvent", "addEventListener"].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]));
  const def = (k, v) => Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  def("location", { get pathname() { return loc().pathname; }, get search() { return loc().search; }, get hash() { return loc().hash; }, get origin() { return "https://sendy.gg"; } });
  def("history", {
    get state() { return steps[at].state; },
    pushState(s, _, url) { steps.splice(at + 1, Infinity, { url, state: s }); at++; },
    replaceState(s, _, url) { steps[at] = { url, state: s }; },
  });
  def("sessionStorage", store());
  def("localStorage", store());
  def("document", { createElement: () => ({ getContext: () => ({ getExtension: () => null }) }) });
  def("dispatchEvent", (e) => events.push(e.detail ?? e.type));
  def("addEventListener", () => {});
  try {
    const nav = await import("../../public/js/nav.js");
    assert.equal(nav.here(), "home", "/ is sendy.gg/'s own page: the sign-in, then the launch pad (engine/home.js)");
    nav.go("loc/forge/codex");
    assert.equal(steps[at].url, "/forge");
    assert.deepEqual(steps[at].state, { tab: "codex" });
    assert.equal(nav.here(), "loc/forge/codex");
    nav.go("loc/forge/codex");
    assert.equal(steps.length, 2, "the same route again adds nothing");
    nav.go("about/paper");
    nav.go("world");
    assert.deepEqual(steps.map((s) => s.url), ["/", "/forge", "/whitepaper", "/world"]);
    at = 1; // back, back
    assert.equal(nav.here(), "loc/forge/codex", "back finds the tab where it left it");
    nav.go("map", { replace: true });
    assert.deepEqual(steps.map((s) => s.url), ["/", "/map", "/whitepaper", "/world"], "replace takes this step's place, forward stays");
    // an old address, a tool or a page still setting location.hash: its path, in place, the query kept
    steps[at] = { url: "/map?nogl#loc/codex/bench/ForgeFacet.forge", state: null };
    assert.equal(nav.tidyAddress(), true);
    assert.deepEqual(steps[at], { url: "/codex?nogl", state: { tab: "bench", fn: "ForgeFacet.forge" } });
    assert.equal(nav.tidyAddress(), false, "a clean address stays as it is");
    steps[at] = { url: "/#paper-3", state: null };
    assert.equal(nav.tidyAddress(), false, "a position in a page is no route");
    // a page that isn't the router's (the realm) hands its state over to the page it opens
    nav.handOff("/realm", { tab: "play" });
    steps[at] = { url: "/realm", state: null };
    nav.tidyAddress();
    assert.equal(nav.here(), "loc/realm/play");
    // an AirDrop Party is a sheet over the front door: main.js opens it
    events.length = 0;
    nav.go("loc/party/7");
    assert.deepEqual(events, [{ party: "7" }]);
  } finally {
    for (const [k, d] of Object.entries(saved)) (d ? Object.defineProperty(g, k, d) : delete g[k]);
  }
});

test("routes: the page and the server name no old route (#world, #loc/, /realm/world3d/?area=) as a place to go", () => {
  // the realm's door descriptors keep their old form on purpose: REALM.leaveFor turns each into its word
  const files = ["public/js/main.js", "public/js/meta/menu.js", "public/js/engine/hud.js", "public/js/engine/title.js", "public/js/engine/about.js", "public/js/engine/realm-doors.js", "public/js/game/play/realm.js", "public/js/sendrh/connect.js", "public/js/capture.js", "public/realm/index.html", "public/realm/world3d/index.html", "public/realm/sea3d/index.html", "gate/sendrh-connect.mjs"];
  for (const f of files) {
    const s = src(f);
    assert.ok(!/location\.hash\s*=[^=]/.test(s), `${f}: sets location.hash`);
    assert.ok(!/["'`]\/?#(world|map|about|loc\/)/.test(s), `${f}: an old #route`);
    assert.ok(!/href="\/realm\/(world3d|sea3d|\?|")/.test(s), `${f}: an old realm address in a link`);
  }
  const server = src("server.mjs");
  assert.ok(server.indexOf("resolveRoute(url.pathname, url.search)") > 0 && server.indexOf("resolveRoute(url.pathname, url.search)") < server.indexOf('rel = decodeURIComponent(url.pathname)'), "server.mjs answers the pages before its static files");
});
