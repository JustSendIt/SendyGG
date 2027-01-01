// The launch pad lives at sendy.gg/ (the owner, 2026-12-08: "make the main sendy.gg the page that we had before with the
// login and sendmas designs and add in the launcher on that page not as a pop up, then take the user to the other world
// routes from the launcher"): the sign-in, then the pad on the page (engine/home.js), and from it each world's own
// address. js/padgate.js no longer puts the pad in front of anything (it did from 2026-12-04 to 12-08): a link, a
// bookmark, an invite, a reload or the sign-in back from sendrh.com opens its page straight away. Every game page still
// loads it first; the about pages, the whitepaper and the API never asked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { LANDS, PAGES, PLACES, REALM_HUB, REALM_SEA, READING, WORDS, resolve, routeOf, pathOf } from "../../public/js/routes.js";
import { AWAY_PAGES, destinationOf, goLabel } from "../../public/js/meta/sendlings/launchplan.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const GATE = src("public/js/padgate.js");
const DIRECT = ["about", "whitepaper", "launch"];

/**
 * One tab of a browser: pages load in it one after another (sessionStorage and cookies kept), each running padgate.js
 * as its <head> would. `load(url, { nav, away })` → { asked, went (location.replace's address), pad (window.SendyPad) }.
 */
function tab() {
  const store = new Map();
  let cookie = "";
  return {
    store,
    setCookie: (c) => (cookie = c),
    load(url, { nav = "navigate", away = false, now = Date.now(), from = "" } = {}) {
      const u = new URL(url, "https://sendy.gg");
      let went = null;
      let stopped = false;
      const window = {}, on = {};
      const location = { origin: u.origin, pathname: u.pathname, search: u.search, hash: u.hash, replace: (to) => (went = to), assign: (to) => (went = to) };
      const ctx = {
        window,
        location,
        history: { state: null, replaceState: (_s, _t, to) => ((v) => Object.assign(location, { pathname: v.pathname, search: v.search, hash: v.hash }))(new URL(to, u.origin)) },
        addEventListener: (k, f) => (on[k] = f),
        sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        performance: { getEntriesByType: () => [{ type: nav }] },
        document: { cookie, referrer: from, currentScript: { hasAttribute: (a) => away && a === "data-away" } },
        Date: { now: () => now },
        JSON,
        String,
        Number,
        URLSearchParams,
      };
      window.stop = () => (stopped = true);
      vm.runInNewContext(GATE, ctx);
      const pad = window.SendyPad;
      return { asked: pad.check(), get went() { return went; }, get stopped() { return stopped; }, pad, location, leave: () => on.pagehide?.() };
    },
  };
}

test("padgate: a headset's go-ahead to carry VR on is heard as the page starts, and answered once the import map is read", async () => {
  // (the browser says it once, some 0.1 s into the page: long before a world is up)
  const run = ({ map = true, was = "1", nav = null } = {}) => {
    const heard = [], xr = Object.assign(new EventTarget(), {}), document = Object.assign(new EventTarget(), { readyState: "loading", currentScript: null, cookie: "", referrer: "", querySelector: (q) => (q === 'html:not([data-novr]) script[type="importmap"]' && map ? {} : null) }), window = {}, asked = [], add = xr.addEventListener.bind(xr);
    xr.addEventListener = (k, fn) => (heard.push(k), add(k, fn));
    vm.runInNewContext(GATE.replace(/\bimport\(/g, "load("), { window, document, navigator: nav ?? { xr }, location: new URL("https://sendy.gg/golf"), history: {}, sessionStorage: { getItem: (k) => (k === "send.vr.on" ? was : null), setItem() {}, removeItem() {} }, performance: { now: () => 105, getEntriesByType: () => [] }, addEventListener() {}, URLSearchParams, Date, JSON, String, Number, load: async (f) => (asked.push(f), { carry: () => asked.push("carry") }) });
    return { xr, document, window, asked, heard };
  }, soon = () => new Promise((r) => setTimeout(r));
  const p = run();
  p.xr.dispatchEvent(new Event("sessiongranted"));
  assert.equal(p.window.SendyVR, 105);
  assert.deepEqual(p.asked, [], "an import() before the import map would break it");
  p.document.readyState = "interactive";
  p.document.dispatchEvent(new Event("readystatechange"));
  p.document.dispatchEvent(new Event("readystatechange"));
  await soon();
  assert.deepEqual(p.asked, ["/js/vr/boot.js", "carry"]);
  // a page with nothing in 3D (no import map): VR ends there, as it did
  const q = run({ map: false });
  q.document.readyState = "complete";
  q.xr.dispatchEvent(new Event("sessiongranted"));
  await soon();
  assert.deepEqual(q.asked, []);
  // nobody was in VR a page ago: nothing's listened for (that alone starts a computer's VR); and a browser without it, or one that won't be asked, is no fault
  assert.deepEqual([run().heard, run({ was: null }).heard], [["sessiongranted"], []]);
  for (const nav of [{}, { xr: { addEventListener() { throw new Error("no"); } } }]) assert.ok(run({ nav }).window.SendyPad);
  // every page with an import map loads this file before the map, and before any module
  const pages = readdirSync(path.join(GAME, "public"), { recursive: true }).filter((f) => /index\.html$/.test(f) && !/vendor|world3d/.test(f)).map((f) => [f, src(`public/${f}`)]).filter(([, h]) => h.includes('type="importmap"'));
  assert.ok(pages.length >= 9);
  for (const [f, h] of pages) assert.ok(h.indexOf("js/padgate.js") > 0 && h.indexOf("js/padgate.js") < h.indexOf('type="importmap"') && h.indexOf('type="importmap"') < h.indexOf('type="module"'), f);
  assert.deepEqual(pages.filter(([, h]) => /<html[^>]* data-novr[ >]/.test(h)).map(([f]) => f), [], "VR plays every page with 3D");
});

test("padgate: no page load gets the pad first any more, whatever brought the player there", () => {
  const { pad } = tab().load("/world");
  const n = (x) => pad.needed({ word: "world", nav: "navigate", passed: true, hop: false, signIn: false, off: false, storage: true, ...x });
  for (const x of [{ passed: false }, {}, { nav: "reload" }, { nav: "back_forward" }, { signIn: true }, { passed: false, storage: false }]) assert.equal(n(x), false, JSON.stringify(x));
  for (const w of ["", "world", "map", "golf", "soccer", "citadel", "colosseum", "forge", REALM_HUB, REALM_SEA, ...DIRECT]) assert.equal(n({ word: w, passed: false, nav: "reload", signIn: true }), false, `/${w} opens straight away`);
  assert.deepEqual([...pad.DIRECT], DIRECT);
  assert.equal(pad.off(), false);
});

test("padgate: a party is joined by its code, never by a link: its address from outside loses the code, the game's own pages keep it", () => {
  const at = (t, url, o) => ((p) => [p.location.pathname + p.location.search + p.location.hash, p.pad.cut])(t.load(url, { away: true, ...o }));
  // a link someone sent, tapped or typed: the page opens without its party, anything else in the address kept
  assert.deepEqual(at(tab(), "/golf?party=ABCDEF#x"), ["/golf#x", true]);
  assert.deepEqual(at(tab(), "/racing?net=testnet&party=ABCDEF", { from: "https://chat.example/" }), ["/racing?net=testnet", true]);
  assert.deepEqual(at(tab(), "/colosseum?watch=ABCDEF", { from: "https://sendy.gg.example/" }), ["/colosseum", true], "the stands too, and a host that only looks like ours");
  assert.deepEqual(at(tab(), "/golf"), ["/golf", false], "no party: nothing to say");
  // the game's own way there: another of its pages, a reload, Back, a sign-in and back
  const t = tab();
  assert.deepEqual(at(t, "/golf?party=ABCDEF", { from: "https://sendy.gg/world" }), ["/golf?party=ABCDEF", false]);
  assert.deepEqual(at(t, "/golf?party=ABCDEF", { from: "https://sendrh.com/" }), ["/golf?party=ABCDEF", false], "back from SendRH: this tab's party");
  assert.deepEqual(at(t, "/golf?party=GHJKLM"), ["/golf", true], "another party's link in the same tab");
  assert.deepEqual(at(tab(), "/golf?party=ABCDEF", { nav: "reload" }), ["/golf?party=ABCDEF", false]);
  assert.deepEqual(at(tab(), "/golf?party=ABCDEF", { nav: "back_forward" }), ["/golf?party=ABCDEF", false]);
  // a page that puts its party in the address later (the Colosseum) is remembered as it closes
  const c = tab(), p = c.load("/colosseum");
  p.location.search = "?party=ABCDEF";
  p.leave();
  assert.deepEqual(at(c, "/colosseum?party=ABCDEF", { from: "https://sendrh.com/" }), ["/colosseum?party=ABCDEF", false]);
  // no page makes one to send
  for (const f of ["golf/ui.js", "sports/main.js", "racing/main.js", "skiing/main.js", "surfing/main.js", "climbing/main.js", "tournaments/main.js", "meta/colosseum/lobby.js", "meta/invites.js"]) {
    const s = src(`public/js/${f}`);
    assert.doesNotMatch(s, /origin}\/[^`]*\?party=|shareLink|invite link/i, `${f}: no party link`);
    assert.match(s, /copyCode/, `${f}: the code to copy`);
  }
});

test("padgate: an invite to golf opens golf straight away, its party code and all; so does a reload or any page after", () => {
  const t = tab();
  const a = t.load("/golf?party=ABCD#x", { away: true, from: "https://sendy.gg/world" });
  assert.equal(a.asked, false);
  assert.equal(a.stopped, false, "the golf page loads on (its party is joined there)");
  assert.equal(a.went, null);
  assert.equal(t.load("/golf?party=ABCD", { away: true, nav: "reload" }).went, null, "a reload on golf: golf");
  assert.equal(t.load("/world").asked, false);
  assert.equal(t.load("/world", { nav: "reload" }).asked, false, "a reload: where you were, no pad");
  assert.equal(t.load(`/${REALM_SEA}`, { away: true }).went, null, "the Kingdom Sea too");
  t.setCookie("a=1; sendrh_outcome=ok");
  assert.equal(t.load("/forge").asked, false, "back from sendrh.com: the callback's place (sendy.gg/ by default, with its pad)");
  assert.match(src("public/realm/sea3d/sea.js"), /if \(!REALM\.character\(\)\) \{ window\.SendyPad\?\.hop\(\); location\.replace\(REALM\.leaveFor\(REALM\.HUB/);
});

test("padgate: an old /launch goes on to sendy.gg/ (or the page it stored); a stored page that isn't the game's is never followed", () => {
  const t = tab();
  const fresh = t.load("/launch");
  assert.equal(fresh.pad.to(), null);
  fresh.pad.go();
  assert.equal(fresh.went, "/", "nothing stored: sendy.gg/, the pad's page");
  t.store.set("launch.to", JSON.stringify({ path: "/golf", search: "?party=Q7", hash: "" }));
  const l = t.load("/launch");
  assert.deepEqual({ ...l.pad.to() }, { path: "/golf", search: "?party=Q7", hash: "" });
  l.pad.go(l.pad.to());
  assert.equal(l.went, "/golf?party=Q7");
  assert.equal(l.pad.to(), null, "used once");
  t.store.set("launch.to", JSON.stringify({ path: "https://evil.example/", search: "" }));
  assert.equal(t.load("/launch").pad.to(), null);
  t.store.set("launch.to", JSON.stringify({ path: "//evil.example", search: "" }));
  assert.equal(t.load("/launch").pad.to(), null);
});

test("padgate: every game page loads it first, the pages outside the app with data-away", () => {
  const files = new Set(WORDS.map((w) => resolve(`/${w}`).page));
  for (const f of files) {
    const html = src(`public/${f}`);
    const head = html.slice(0, html.indexOf("</head>"));
    const tag = /<script src="\/js\/padgate\.js"( data-away)?><\/script>/.exec(head);
    assert.ok(tag, `${f} loads padgate.js in its <head>`);
    assert.equal(Boolean(tag[1]), f !== "index.html", `${f}: ${f === "index.html" ? "in place (main.js)" : "data-away: to /launch first"}`);
    assert.ok(head.indexOf(tag[0]) < head.search(/<script(?! src="\/js\/padgate)/) || head.search(/<script(?! src="\/js\/padgate)/) < 0, `${f}: before any other script`);
    assert.ok(!/defer|async|type="module"/.test(tag[0]), `${f}: a classic script, so it runs before the page does`);
  }
  // the pages of their own are exactly the words whose page isn't the app's
  assert.deepEqual(new Set(AWAY_PAGES), new Set(WORDS.filter((w) => !READING.includes(w) && resolve(`/${w}`).page !== "index.html"))); // (the Support board and "Want your own world?" are no games)
});

test("padgate: /launch is still a page of the app, one word: sendy.gg/ now", () => {
  assert.ok(PAGES.includes("launch"));
  assert.deepEqual(resolve("/launch"), { page: "index.html" });
  assert.equal(routeOf("/launch", null), "launch");
  assert.deepEqual(pathOf("launch"), { path: "/launch", state: {} });
  assert.ok(!PLACES.map((p) => p.toLowerCase()).includes("launch"));
  const main = src("public/js/main.js");
  assert.match(main, /if \(location\.pathname === "\/launch"\) history\.replaceState\(null, "", `\/\$\{location\.search\}`\);/, "booted at /launch: sendy.gg/");
  assert.match(main, /if \(head === "launch"\) return void go\("home", \{ replace: true \}\);/, "routed to /launch: sendy.gg/");
  assert.ok(!/SendyPad\?\.check\(\)/.test(main), "main.js asks padgate for nothing first");
  assert.match(main, /if \(needsWallet \|\| \(!P\.name && !guestChosen\) \|\| wantSignUp\) \{/, "the sign-in: a player with no game yet, or a sign-up asked for");
});

test("sendy.gg/ is the sign-in, then the launch pad on the page beside the season's card; each world its own address", () => {
  assert.equal(routeOf("/", null), "home");
  assert.deepEqual(pathOf("home"), { path: "/", state: {} });
  assert.deepEqual(resolve("/"), { page: "index.html" });
  const main = src("public/js/main.js");
  assert.match(main, /if \(head === "home"\) \{[\s\S]*?document\.body\.dataset\.view = "home";[\s\S]*?worldP\?\.then\(\(w\) => w\?\.hide\(\)\);[\s\S]*?cleanup = mountHome\(root, \{ fresh: freshHome \}\);/, "no world under it: one this page had waits out of sight");
  assert.match(main, /if \(location\.pathname === "\/" && window\.SendyPad\?\.off\?\.\(\)\) history\.replaceState\(null, "", `\/\$\{frontDoor\(\)\}\$\{location\.search\}`\);/, "the playtests without --launch open / in the world, as before");
  assert.match(main, /if \(fresh && here\(\) !== "home" && /, "signed up at sendy.gg/: the pad is next there");
  const home = src("public/js/engine/home.js");
  assert.match(home, /newyearOn\(\) \? newyear\(\{ \.\.\.season,[^}]*\}\) : sendmasOn\(\) \? sendmas\(season\) : null/, "the season's card: the New Year's from New Year's Eve, Sendmas's before it");
  assert.match(home, /m\.arrive\(\{ fresh, host: padHost \}\)/, "the present first, then the pad in the page");
  assert.match(home, /shutLaunch\(padHost\);/, "the pad goes with the page");
  const pad = src("public/js/meta/sendlings/launch.js");
  assert.match(pad, /const close = inline \? null : h\("button\.lp-x"/, "on the page, nothing to close");
  assert.match(pad, /inline \? \{ role: "region", "aria-label": "Launch pad" \}/, "part of the page, not a dialog over it");
  assert.match(pad, /if \(!inline\) addEventListener\("keydown", onKey, true\);/, "Esc doesn't take it away");
  assert.match(pad, /\(host \?\? document\.body\)\.append\(wrap\);/);
  assert.match(pad, /if \(location\.pathname !== `\/\$\{home\}`\) go\(home, \{ exact: true \}\);/, "Play: the Universe's own address");
  assert.match(pad, /go\(word, \{ exact: true \}\); \/\/ \(another world or a land/, "a world from the list: its own address");
  const title = src("public/js/engine/title.js");
  assert.ok(!/if \(location\.pathname === "\/"\) goRoute\("world"\);\s*(?:\/\/[^\n]*)?\n\s*try \{/.test(title), "Play as a guest stays at sendy.gg/ (the pad is next)");
  assert.ok(!/SFX\.play\("success"\);\s*if \(location\.pathname === "\/"\) goRoute\("world"\);\s*return enter/.test(title), "back signed in from sendrh.com: the pad at sendy.gg/");
  const eng = src("public/css/engine.css"), lp = src("public/css/launch.css");
  assert.match(eng, /body\[data-view="home"\] > \.hud \{ display: none; \}/);
  const z = (css, sel) => Number(new RegExp(`(?:^|\\n)${sel.replace(/\./g, "\\.")} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1]);
  assert.ok(z(eng, ".home-screen") < z(eng, ".sheet"), "the sheets the pad opens slide over the page");
  assert.match(lp, /\.lp\.lp-inline \{ position: absolute; inset: 0; z-index: auto;/);
});

test("the pad carries every game word on to where it was going, its query kept", () => {
  const places = (id) => ({ name: `Place ${id}`, emoji: "🏛️" });
  for (const w of WORDS) {
    if (DIRECT.includes(w) || READING.includes(w)) continue;
    const d = destinationOf(`/${w}`, "?party=AB12", "", places);
    const kind = AWAY_PAGES.includes(w) ? "page" : LANDS.includes(w) || w === "worlds" || w === "admin" ? "land" : w === "world" || w === "map" || w === "playground" ? "universe" : "place";
    assert.equal(d.kind, kind, w);
    assert.equal(d.path, `/${w}`, w);
    assert.equal(d.search, "?party=AB12", `${w}: the invite's code rides on`);
    assert.equal(d.party, "AB12");
    assert.ok(d.icon && d.name, w);
    assert.match(goLabel(d), w === "playground" ? /Play in the Playground/ : kind === "universe" ? /Play in Sendy Universe/ : /party AB12$/, w);
  }
  assert.deepEqual([destinationOf("/robinhoodworld", "").kind, destinationOf("/robinhoodworld", "").path], ["land", "/robinhoodworld"], "a world made with the kit (js/kit/)");
  assert.equal(destinationOf("/", "").kind, "universe");
  assert.equal(destinationOf("/", "").path, "/world");
  assert.equal(goLabel(destinationOf("/golf", "?party=abcd")), "⛳ Play Golf · party ABCD");
  assert.equal(goLabel(destinationOf("/citadel", "")), "🏰 Go to The Sendlands");
  assert.equal(destinationOf("/golf", "?party=<script>").party, null, "a code is letters and digits only");
});

test("the game's own reloads say so (no pad for a new build, another world, golf's Play again); the playtests skip it", () => {
  assert.match(src("public/js/engine/update.js"), /window\.SendyPad\?\.hop\(\), location\.reload\(\)/);
  assert.match(src("public/js/main.js"), /window\.SendyPad\?\.hop\(\);[^\n]*\n\s*location\.reload\(\); \/\/ the address already says where to/);
  assert.match(src("public/js/golf/ui.js"), /window\.SendyPad\?\.hop\(\), location\.reload\(\)/);
  const pt = src("tools/playtest.mjs");
  assert.match(pt, /if \(!flag\("launch"\)\) await cdp\("Page\.addScriptToEvaluateOnNewDocument", \{ source: "try \{ sessionStorage\.setItem\('launch\.off', '1'\) \} catch \{\}" \}\);/);
});

test("the pad is the loader: the loading screen waits out of sight under it, its progress in the pad's foot", () => {
  const load = src("public/js/meta/loading.js");
  assert.match(load, /hold\(on\) \{/);
  assert.match(load, /\.sl-load\.held \{ display: none; \}/);
  const arrive = src("public/js/meta/sendlings/arrive.js");
  assert.match(arrive, /SendyLoading\?\.hold\?\.\(true\)/);
  assert.match(arrive, /finally \{\s*if \(held\) window\.SendyLoading\?\.hold\?\.\(false\);/);
  const pad = src("public/js/meta/sendlings/launch.js");
  assert.match(pad, /div\.lp-load/);
  assert.match(pad, /L\.pct/);
  assert.match(pad, /if \(away\) window\.SendyPad\?\.go\(dest\)/, "closing the pad on /launch still goes on to the page");
  // over what the page under it says on arrival (a place's Sendy talk), under the title it may follow
  const z = (css, sel) => Number(new RegExp(`(?:^|\\n)${sel.replace(".", "\\.")} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1]);
  const lp = src("public/css/launch.css"), eng = src("public/css/engine.css");
  for (const sel of [".lp", ".fs-present"]) {
    assert.ok(z(lp, sel) > z(eng, ".dlg"), `${sel} over the dialogue box`);
    assert.ok(z(lp, sel) < z(eng, ".title-screen"), `${sel} under the title`);
  }
});

test("the about pages are a screen of their own: no title, HUD, world or pad; back to what you last played", () => {
  const main = src("public/js/main.js");
  assert.match(main, /const ALONE = \["about", "whitepaper"\];/);
  assert.match(main, /if \(alonePage\(\)\) return startAlone\(\);/, "booted at /about or /whitepaper: the page alone, before the title");
  assert.ok(main.indexOf("if (alonePage()) return startAlone();") < main.indexOf("showTitle({ onConnect: enter })"), "before the title");
  assert.match(main, /const overWorld = isLoc && worldOk\(\);/, "never over the world (from inside the game the world hides)");
  assert.match(main, /isAbout \? "about"/);
  assert.match(main, /if \(alone && head !== "about"\) return void location\.replace\(/, "a step into the game is the game's own page load");
  const start = main.slice(main.indexOf("async function startAlone()"));
  for (const no of ["mountHud", "showTitle", "arrive", "loadWorld", "installFun"]) assert.ok(!start.slice(0, start.indexOf("\n}\n")).includes(no), `an about page alone has no ${no}`);
  assert.ok(DIRECT.includes("about") && DIRECT.includes("whitepaper"), "and no launch pad in front of it");
  const about = src("public/js/engine/about.js");
  assert.match(about, /about-back/);
  assert.match(about, /import\("\.\.\/lastplay\.js"\)/, "back to the last thing this browser played (js/lastplay.js)");
  assert.match(about, /if \(AWAY_PAGES\.includes\(word\)\) return void location\.assign\(u\.pathname \+ u\.search \+ u\.hash\);/, "a page of its own straight there, its party code kept");
  assert.match(about, /if \(!u\) return alone\(\) \? void location\.assign\("\/"\) : go\("home"\);/, "nothing played yet: the launch pad, sendy.gg/");
  assert.match(about, /export function carryOn\(\)/);
  assert.match(main, /m\.carryOn\(\)/, "a card's Open carries over into the game");
  const css = src("public/css/about.css");
  assert.match(css, /body\[data-view="about"\] > \.hud \{ display: none; \}/);
});

test("padgate: via() goes straight to a page of its own, its query kept (it went by /launch while the pad came first)", () => {
  const t = tab();
  const a = t.load("/about");
  a.pad.via({ path: "/Golf", search: "?party=ABCD", hash: "" });
  assert.equal(a.went, "/golf?party=ABCD");
  const b = t.load("/about");
  b.pad.via({ path: "https://evil.example/", search: "" });
  assert.equal(b.went, "/", "never off the game: sendy.gg/");
});

test("About asks for no picture or video that isn't there (a section with none yet says picture: false)", async () => {
  const { GUIDE } = await import("../../public/js/engine/about-content.js");
  const have = new Set(readdirSync(path.join(GAME, "public/media/about")));
  for (const s of GUIDE) {
    if (s.video === false && s.picture === false) continue;
    const need = s.video === false ? [`${s.id}.jpg`] : [`${s.id}.mp4`, `${s.id}.jpg`, `${s.id}.vtt`];
    for (const f of need) assert.ok(have.has(f), `${s.id}: media/about/${f} (or mark it picture: false)`);
  }
  assert.match(src("public/js/engine/about.js"), /s\.video === false && s\.picture === false\) return h\("figure\.guide-video-wrap\.guide-auto"/);
});
