// The pages as they're sent (gate/pages.mjs): every file of a page's code in its head at once, each by a stamp of what's in
// it, kept for good by whoever has it; the policy that lets the page's own import map run; and nothing asked for twice.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { guardResponse, inlineScriptHashes } from "../http.mjs";
import { LATER } from "../later.mjs";
import { LOOKED_FOR, createPages, importsOf } from "../pages.mjs";
import { KEPT, stampOf, streamFile } from "../static.mjs";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const mapOf = (html) => JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).imports;
/** What the page's own script asks for, run by itself: { href, low } in the order it asks. */
function askedBy(html) {
  const [, map, script] = /<script type="importmap">([\s\S]*?)<\/script><script>([\s\S]*?)<\/script>/.exec(html), out = [];
  runInNewContext(script, { document: { currentScript: { previousElementSibling: { textContent: map } }, createElement: () => ({}), head: { append: (l) => (assert.equal(l.rel, "modulepreload"), out.push({ href: l.href, low: l.fetchPriority === "low" })) } } });
  return out;
}
const linksOf = (html) => askedBy(html).map((l) => l.href);
const tagOf = (text) => `"${createHash("sha256").update(text).digest("base64url").slice(0, 27)}"`;

/** A small game of its own: { root, put(file, text) }. */
function site(files) {
  const root = mkdtempSync(path.join(tmpdir(), "sendy-pages-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const put = (f, text) => (mkdirSync(path.dirname(path.join(root, f)), { recursive: true }), writeFileSync(path.join(root, f), text));
  for (const [f, text] of Object.entries(files)) put(f, text);
  return { root, put };
}
const SMALL = {
  "index.html": `<head>\n<link rel="stylesheet" href="css/a.css"><link rel="stylesheet" href="/css/cup.css">\n<script type="importmap">{ "imports": { "lib": "/lib/lib.js", "lib/more/": "/lib/more/" } }</script>\n<script type="module" src="js/main.js"></script>\n<script type="module" src="/js/own.js?corner"></script></head>`,
  "css/a.css": "a{}",
  "css/cup.css": "b{}",
  "js/main.js": `// import "./never.js"\nimport { x } from "./deep/x.js";\nimport "lib"; import { y } from "lib/more/y.js";\nexport const later = () => import("./later.js");`,
  "js/deep/x.js": `import {\n  main,\n} from "../side.js";\nexport { z } from './z.js';\nexport const x = 1;`,
  "js/deep/z.js": "export const z = 1;",
  "js/side.js": "export const main = 1;",
  "js/later.js": `import "./side.js"; import "./latest.js";`,
  "js/latest.js": "",
  "js/never.js": "",
  "js/own.js": `import "./owned.js";`,
  "js/owned.js": "",
  "lib/lib.js": `import "./core.js";`,
  "lib/core.js": "",
  "lib/more/y.js": "export const y = 1;",
};

test("what a module asks for before it runs: every way it's written, and nothing that comes later or isn't code", () => {
  const text = `import a from "./a.js";import b,{c as d}from'./b.js';import * as e from "three";\nimport "./f.js";\nexport { g } from "./g.js"; export * from "./h.js";\n/* import "./no1.js" */\n  // import "./no2.js";\nconst i = () => import("./no3.js");\nimport {\n  k, // which one\n  l,\n} from "./k.js";`;
  assert.deepEqual(importsOf(text), ["./a.js", "./b.js", "three", "./f.js", "./g.js", "./h.js", "./k.js"]);
});

test("a page goes out with all its code in its head, the nearest first, each by its stamp, and later code after it", async () => {
  const { root } = site(SMALL), P = createPages({ root, later: { world: ["/js/later.js"] } }), file = path.join(root, "index.html");
  const v = (f) => `/${f}?v=${stampOf(tagOf(SMALL[f]))}`;
  const plain = (await P.page(file)).body.toString(), world = (await P.page(file, "world")).body.toString();
  const now = ["js/main.js", "js/owned.js", "js/deep/x.js", "lib/lib.js", "lib/more/y.js", "js/side.js", "js/deep/z.js", "lib/core.js"];
  assert.deepEqual(linksOf(plain), now.map(v));
  assert.deepEqual(linksOf(world), [...now, "js/later.js", "js/latest.js"].map(v));
  assert.deepEqual(askedBy(world).map((l) => l.low), [...now.map(() => false), true, true]);
  // (whichever way a file is asked for, it's one and the same address: never there twice)
  const map = mapOf(world);
  for (const f of [...now, "js/later.js", "js/latest.js"]) assert.equal(map[`/${f}`], v(f));
  assert.equal(map.lib, v("lib/lib.js")), assert.equal(map["lib/more/"], "/lib/more/"), assert.equal(map["lib/more/y.js"], v("lib/more/y.js"));
  assert.ok(world.includes(`<script type="module" src="${v("js/main.js")}">`) && world.includes('src="/js/own.js?corner"'));
  assert.ok(world.indexOf("importmap") < world.indexOf("modulepreload"), "the map before the first module (a browser refuses one that comes after)");
  assert.ok(world.lastIndexOf('rel="stylesheet"') < world.indexOf("importmap"), "and all of it after the stylesheets: the script waits for them, so they have the line to themselves");
  assert.ok(world.includes(`href="${v("css/a.css")}"`) && world.includes('href="/css/cup.css"'));
});

test("the loading screen in the head goes out where a world loads, by its name, and each plain script of a page by its stamp", async () => {
  const { root } = site({ ...SMALL, "js/first.js": "1", "js/veil.js": "2", "index.html": SMALL["index.html"].replace("<head>\n", `<head>\n  <script src="/js/first.js"></script>\n  <script src="/js/veil.js" data-app></script>\n`) });
  const P = createPages({ root, later: { world: ["/js/later.js"], "": [] } }), file = path.join(root, "index.html"), text = async (w) => (await P.page(file, w)).body.toString();
  assert.match(await text("world"), /<script src="\/js\/first\.js\?v=[^"]+"><\/script>\n  <script src="\/js\/veil\.js\?v=[^"]+" data-app data-where="Sendy Universe"><\/script>/);
  for (const w of ["", "about", "toString", "constructor"]) assert.ok(!(await text(w)).includes("data-app") && (await text(w)).includes('src="/js/first.js?v='), w || "the front page");
  assert.equal(await P.page(file, "robinhoodworld"), await P.page(file, "madeupworld"), "one page for all the World Kit's worlds, however many words are asked for");
  // the game's own: every world, land and place; not the front page, nor the pages to read
  const G = createPages({ root: PUBLIC, later: LATER }), tag = async (w) => /<script src="\/js\/meta\/loading\.js\?v=[^"]+" data-app data-where="([^"]*)"><\/script>/.exec((await G.page(path.join(PUBLIC, "index.html"), w)).body.toString())?.[1] ?? null;
  const named = { world: "Sendy Universe", forge: "Sendy Universe", royale: "Send Royale", arenas: "Send Royale Arenas", skate: "Send Skate Park", colosseum: "The Send Colosseum", kingdomfields: "Kingdom Fields", robinhoodworld: "" };
  for (const [w, n] of Object.entries(named)) assert.equal(await tag(w), n, w);
  for (const w of ["", "about", "map", "whitepaper", "worlds", "admin", "launch"]) assert.equal(await tag(w), null, w || "the front page");
});

test("an edit shows: its file has another stamp, and so has the page; the others keep theirs", async () => {
  const { root, put } = site(SMALL), P = createPages({ root, fresh: 0 }), file = path.join(root, "index.html");
  const a = await P.page(file);
  put("js/deep/z.js", 'import "./new.js"; export const z = 2;'), put("js/deep/new.js", "");
  const b = await P.page(file), A = linksOf(a.body.toString()), B = linksOf(b.body.toString());
  assert.notEqual(a.tag, b.tag);
  assert.equal(B.filter((l) => !A.includes(l)).length, 2);
  assert.ok(B.some((l) => l.startsWith("/js/deep/new.js?v=")));
});

test("a page that can't be made is sent as it is", async () => {
  const { root } = site({ "a.html": "<p>no map</p>", "b.html": '<script type="importmap">{ no </script>' }), said = [], P = createPages({ root, log: (l) => said.push(l) });
  assert.equal(await P.send({}, path.join(root, "a.html"), { headers: {} }), false);
  assert.equal(await P.send({}, path.join(root, "b.html"), { headers: {} }), false);
  assert.equal(await P.send({}, path.join(root, "gone.html"), { headers: {} }), false);
  assert.equal(said.length, 2);
});

test("over the wire: packed, its own policy, a 304, and a file kept for good only by the stamp it has", async () => {
  const { root, put } = site(SMALL), P = createPages({ root }), cfg = { public: true, https: true, host: "p.test", origin: "https://p.test" };
  const srv = createServer(async (req, res) => {
    guardResponse(req, res, cfg, { scriptHashes: ["'sha256-other'"] });
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/") return void (await P.send(res, path.join(root, "index.html"), req));
    await streamFile(res, path.join(root, url.pathname), req, { head: { "content-type": "text/javascript", "cache-control": "no-cache" }, cached: true, stamp: url.searchParams.get("v"), notFound: () => (res.writeHead(404), res.end()) });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  after(() => srv.close());
  const at = `http://127.0.0.1:${srv.address().port}`, get = (p, headers = {}) => fetch(at + p, { headers });
  const r = await get("/", { "accept-encoding": "gzip" }), html = await r.text();
  assert.equal(r.headers.get("content-encoding"), "gzip"), assert.match(r.headers.get("vary"), /accept-encoding/), assert.match(r.headers.get("cache-control"), /no-cache/);
  assert.equal(inlineScriptHashes(html).length, 2), assert.ok(r.headers.get("content-security-policy").includes(`script-src 'self' ${inlineScriptHashes(html).join(" ")};`), "its own map's hash and its script's, and no other's");
  assert.equal((await get("/", { "accept-encoding": "gzip", "if-none-match": `W/${r.headers.get("etag")}` })).status, 304);
  const bare = await get("/", { "accept-encoding": "identity" });
  assert.equal(bare.headers.get("content-encoding"), null), assert.equal(await bare.text(), html), assert.notEqual(bare.headers.get("etag"), r.headers.get("etag"));
  assert.equal(gunzipSync((await P.page(path.join(root, "index.html"))).packed).toString(), html);
  const link = linksOf(html).find((l) => l.startsWith("/js/side.js"));
  assert.equal((await get(link)).headers.get("cache-control"), KEPT);
  assert.equal((await get("/js/side.js")).headers.get("cache-control"), "no-cache");
  put("js/side.js", "export const main = 2;"); // (an update: a page from before it still asks by the old stamp)
  const old = await get(link);
  assert.equal(old.headers.get("cache-control"), "no-cache"), assert.equal(await old.text(), "export const main = 2;");
});

test("the game's own pages: every file is there, none is a sheet some code looks for, and later code is code", async () => {
  const all = [], walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? !/^(vendor|dev|models|img|audio)$/.test(e.name) && walk(path.join(d, e.name)) : all.push(path.join(d, e.name))));
  walk(PUBLIC);
  const said = [], ETHERS = "/vendor/ethers.min.js", P = createPages({ root: PUBLIC, at: { [ETHERS]: path.join(PUBLIC, "../../node_modules/ethers/dist/ethers.min.js") }, later: LATER, log: (l) => said.push(l) }), code = all.filter((f) => f.endsWith(".js")).map((f) => readFileSync(f, "utf8"));
  const words = [...new Set(["", ...Object.keys(LATER)])];
  for (const w of words) for (const f of LATER[w] ?? []) assert.ok(readFileSync(path.join(PUBLIC, f), "utf8").length, f);
  let pages = 0;
  for (const file of all.filter((f) => f.endsWith("index.html"))) {
    const p = await P.page(file, file === path.join(PUBLIC, "index.html") ? "world" : "");
    if (!p) continue;
    pages++;
    const html = p.body.toString(), links = linksOf(html);
    assert.ok(html.lastIndexOf('rel="stylesheet"') < html.indexOf('type="importmap"'), `${file}: a stylesheet after the import map would have to share the line with all the code`);
    assert.equal(new Set(links).size, links.length), assert.ok(links.length > 80, `${file}: ${links.length}`);
    for (const [, a] of html.matchAll(/<link rel="stylesheet" href="(\/[^"?]+)\?v=/g)) assert.ok(!code.some((t) => t.includes(`"${a}"`) && /link\[href/.test(t)), `${a} is looked for by its address: LOOKED_FOR`);
    // (what it asks for is there: a file that's gone would be missing in the list and break the page)
    assert.ok(links.some((l) => l.startsWith(ETHERS)));
    for (const l of links) if (!l.startsWith(ETHERS)) for (const ask of importsOf(readFileSync(path.join(PUBLIC, l.split("?")[0]), "utf8"))) if (/^\.{0,2}\//.test(ask)) assert.ok(links.some((x) => x.startsWith(`${new URL(ask, `http://x${l}`).pathname}?v=`)), `${l}: ${ask}`);
  }
  assert.ok(pages >= 10, `${pages} pages`), assert.deepEqual(said, []), assert.ok(LOOKED_FOR.size);
});
