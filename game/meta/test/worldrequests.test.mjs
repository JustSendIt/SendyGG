// "Want your own world?" (meta/worldrequests.mjs, public/sendworlds/, /customworlds): what someone asks for is kept
// sealed, never given back by the site, and deleted in time; and the page promises nothing the owner hasn't decided.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REQUESTS, createWorldRequests, worldRequestRoute } from "../worldrequests.mjs";
import { openStore } from "../store.mjs";
import { answerFrom, buildGuide } from "../guide.mjs";
import { CARDS } from "../guide-cards.mjs";
import { buildKitKnowledge } from "../kitbrain.mjs";
import { buildCorpus } from "../npc/corpus.mjs";
import { BUDGETS, LIMITS } from "../../public/js/customworlds/fields.js";
import { CUSTOM, READING, WORDS, isKitWord, resolve } from "../../public/js/routes.js";
import { DBS, migrateDb, specOf } from "../../sendrh/atrest.mjs";
import { keyDirOf, openKeyring } from "../../sendrh/keyring.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt } from "./helpers.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const DAY = 24 * 3_600_000;
const refused = (status, re) => (e) => e.status === status && re.test(e.message);
const ASK = { community: "Green Candle Club", contact: "hello@example.com", idea: "A beach town with a stage and a treasure hunt", budget: "to5000" };

function setup() {
  const root = mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "worldreq-"));
  mkdirSync(path.join(root, "rh"), { recursive: true, mode: 0o700 });
  const keys = openKeyring(keyDirOf(root));
  const db = openStore(path.join(root, "rh"), keys);
  const clock = clockAt(), logs = [];
  const R = createWorldRequests({ db, clock, keys, log: (m) => logs.push(m) });
  return { root, keys, db, clock, logs, R, done: () => (db.close(), rmSync(root, { recursive: true, force: true })) };
}

test("worlds: a request is kept sealed, opened only with the save's keyring, and its words reach no log", () => {
  const s = setup();
  try {
    assert.deepEqual(s.R.add("t1", ASK), { ok: true });
    const row = s.db.prepare("SELECT * FROM world_requests").get();
    assert.deepEqual(Object.keys(row).sort(), ["at", "body", "id"], "nothing that says who sent it");
    assert.match(row.body, /^v2:/);
    const raw = readFileSync(path.join(s.root, "rh", "meta.db")).toString("latin1");
    for (const w of Object.values(ASK)) assert.ok(!raw.includes(w) && !s.logs.join().includes(w), w);
    const [r] = s.R.list();
    assert.deepEqual({ community: r.community, contact: r.contact, idea: r.idea, budget: r.budget }, ASK);
    assert.ok(DBS.find((d) => d.file === "rh/meta.db").fields.some(([t, c]) => t === "world_requests" && c === "body"), "the rotations carry it");
    assert.equal(migrateDb(s.db, specOf("rh/meta.db"), s.keys).plaintext, 0);
    assert.equal(s.R.list()[0].contact, ASK.contact);
  } finally {
    s.done();
  }
});

test("worlds: what's missing is said, a key or phrase is refused, a filled trap keeps nothing", () => {
  const s = setup();
  try {
    for (const [k, re] of [["community", /name/], ["contact", /reach you/], ["idea", /little more/], ["budget", /budget/]]) {
      assert.throws(() => s.R.add("t", { ...ASK, [k]: "" }), (e) => refused(400, re)(e) && e.extra?.field === k, k);
    }
    assert.throws(() => s.R.add("t", { ...ASK, budget: "a million" }), refused(400, /budget/));
    assert.throws(() => s.R.add("t", { ...ASK, idea: `my key is 0x${"ab12".repeat(16)}` }), refused(400, /private key/));
    assert.deepEqual(s.R.add("t", { ...ASK, website: "http://spam.example" }), { ok: true });
    assert.equal(s.R.list().length, 0);
    // long words are cut, and what a terminal would act on never reaches the one it's read in
    s.R.add("t", { ...ASK, community: `Cool\u001b[31m Club\u202e ${"x".repeat(500)}`, idea: `one two three\n\n\n\nfour\u0007 ${"y".repeat(5000)}` });
    const [r] = s.R.list();
    assert.ok(r.community.length <= LIMITS.community && r.idea.length <= LIMITS.idea);
    assert.ok(!/[\u0000-\u0009\u000b-\u001f\u202e]/.test(r.community + r.idea) && !/\n{3}/.test(r.idea));
  } finally {
    s.done();
  }
});

test("worlds: a few a day each, a ceiling for everyone, and gone after six months", () => {
  const s = setup();
  try {
    for (let i = 0; i < REQUESTS.perDay; i++) s.R.add("a", ASK);
    assert.throws(() => s.R.add("a", ASK), refused(429, /tomorrow/));
    for (let i = REQUESTS.perDay; i < REQUESTS.perDayAll; i++) s.R.add(`v${i}`, ASK);
    assert.throws(() => s.R.add("late", ASK), refused(429, /tomorrow/));
    s.clock.advance(DAY + 1);
    s.R.add("a", ASK);
    assert.equal(s.R.list().length, REQUESTS.perDayAll + 1);
    s.clock.advance((REQUESTS.keepDays - 1) * DAY);
    assert.equal(s.R.prune(), REQUESTS.perDayAll);
    s.clock.advance(2 * DAY);
    assert.equal(s.R.prune(), 1);
    assert.equal(s.R.list().length, 0);
    assert.equal(REQUESTS.keepDays, 180, "the page says six months");
  } finally {
    s.done();
  }
});

test("worlds: the route takes a request and gives none back, not even to the owner", async () => {
  const s = setup();
  const m = { worldRequests: s.R, limit: rateLimiter(s.clock) };
  async function call(method, url, who = { s: null, account: 0 }, body = null) {
    const req = { method, headers: { "content-type": "application/json" }, socket: { remoteAddress: "198.51.100.7" }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    req.on = (ev, fn) => (ev === "data" && body ? fn(Buffer.from(JSON.stringify(body))) : ev === "end" ? fn() : null, req);
    const res = { status: 0, body: null, setHeader() {}, getHeader() {}, writeHead(x) { this.status = x; return this; }, end(t) { this.body = JSON.parse(t); } };
    try {
      return { hit: await worldRequestRoute(m, req, res, new URL(url, "http://x"), who), ...res.body, status: res.status };
    } catch (e) {
      return { hit: true, status: e.status, error: e.message };
    }
  }
  try {
    assert.equal((await call("POST", "/api/rh/meta/worldrequests", undefined, ASK)).hit, false);
    assert.deepEqual(await call("POST", "/api/rh/meta/worldrequest", undefined, ASK), { hit: true, ok: true, status: 200 });
    for (const who of [{ s: null, account: 0 }, { s: { token: "owner" }, account: 1 }]) assert.equal((await call("GET", "/api/rh/meta/worldrequest", who)).status, 405);
    assert.equal((await call("POST", "/api/rh/meta/worldrequest", { account: 4, banned: true }, ASK)).status, 403);
    assert.match(src("meta/routes.mjs"), /worldRequestRoute\(m, req, res, url, who\)/);
    // read on this machine, by the save's own keyring: the visitor's words as data
    const out = execFileSync(process.execPath, [path.join(GAME, "tools/world-requests.mjs"), s.root], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    assert.match(out, /^1 request\(s\)/);
    for (const w of [ASK.community, ASK.contact, ASK.idea, "$2,500 to $5,000"]) assert.ok(out.includes(w), w);
    assert.equal(s.R.list().length, 1, "and it only reads");
  } finally {
    s.done();
  }
});

test("worlds: the page: no prices, no orders, what it keeps, and only its own light files", () => {
  assert.deepEqual([CUSTOM, resolve("/customworlds")?.page, WORDS.includes(CUSTOM), READING.includes(CUSTOM), isKitWord(CUSTOM)], ["customworlds", "sendworlds/index.html", true, true, false]);
  const html = src("public/sendworlds/index.html"), js = src("public/js/customworlds/page.js");
  assert.ok(!/\$\s?\d|\d\s?(?:USDC|USDG|ETH)\b/.test(html + js), "no price on the page: the budgets are the visitor's");
  assert.match(html, /Orders aren't open yet/);
  assert.match(html, /Not affiliated with Robinhood/);
  assert.match(js, /encrypted, never shown on the site, and deleted after 6 months/);
  for (const [, dep] of js.matchAll(/from "([^"]+)"/g)) assert.ok(dep.startsWith("./") || dep.startsWith("../support/"), dep);
  for (const [, f] of html.matchAll(/(?:src|href)="(\/(?:img|css|js|fonts)\/[^"]+)"/g)) assert.ok(src(`public${f}`).length, f);
  for (const img of html.match(/<img [^>]*>/g)) assert.match(img, /\balt="/);
  const css = src("public/css/customworlds.css");
  for (const m of css.matchAll(/font(?:-size)?:\s*([^;}]+)/g)) assert.match(m[1], /max\(var\(--sg-floor\)/, m[0]);
  assert.equal(new Set(BUDGETS.map((b) => b.id)).size, BUDGETS.length);
  // Sendy knows the way there
  assert.ok(CARDS.some((c) => c.path === "/customworlds"));
  const root = path.join(GAME, ".."), { npcs } = JSON.parse(src("meta/npcs.json"));
  const K = buildGuide({ root, npcs, corpus: buildCorpus({ root, npcs }), kit: buildKitKnowledge(root) });
  assert.match(answerFrom(K, "can you build a custom world for my brand?").answer, /Orders aren't open yet/);
  assert.match(answerFrom(K, "how do I build my own world?").answer, /World Kit/);
});

test("worlds: the page's video and pictures are there, light enough, and its song plays only when someone taps for it", () => {
  const html = src("public/sendworlds/index.html"), js = src("public/js/customworlds/page.js");
  const size = (f) => statSync(path.join(GAME, "public", f)).size;
  const files = [...html.matchAll(/(?:src|poster|href)="(\/[^"#?]+\.\w+)"/g)].map((m) => m[1]);
  for (const f of files) assert.ok(size(f) > 0, f);
  assert.deepEqual(files.filter((f) => /\/custom\//.test(f)).sort(), ["/img/custom/flower.jpg", "/img/custom/mountains.jpg", "/img/custom/palace.jpg", "/media/custom/worlds-30s.jpg", "/media/custom/worlds-30s.mp4"]);
  for (const f of files) if (f.startsWith("/img/custom/")) assert.ok(size(f) <= 160 * 1024, `${f} is ${size(f)} bytes`);
  assert.ok(size("/media/custom/worlds-30s.mp4") <= 12_000_000, "the video stays within 12 MB");
  const mp4 = readFileSync(path.join(GAME, "public/media/custom/worlds-30s.mp4"));
  assert.ok(mp4.indexOf("moov") < mp4.indexOf("mdat"), "the video's index comes first, so it plays as it loads");
  const index = mp4.subarray(0, mp4.indexOf("mdat"));
  for (const k of ["avc1", "soun", "mp4a"]) assert.ok(index.includes(k), `the video's index has ${k}: H.264 pictures and an AAC song`);
  const videos = html.match(/<(?:video|audio)\b[^>]*>/g);
  assert.equal(videos.length, 1);
  for (const a of [/ muted\b/, / playsinline\b/, / poster="/, / loop\b/, / preload="metadata"/, / aria-label="[^"]+\."/]) assert.match(videos[0], a);
  assert.ok(!/\bautoplay\b/.test(html), "the page's script starts it, and only where motion is welcome");
  assert.match(js, /prefers-reduced-motion: reduce[^\n]*film\.play\(\)/);
  // the song: a button of its own, and the one place in the script that unmutes is inside its tap
  assert.match(html, /<button [^>]*id="film-sound"[^>]*data-tip="[^"]+"[^>]*>Sound on<\/button>/);
  const tap = js.match(/sound\.addEventListener\("click", \(\) => \{[\s\S]*?\n\}\);/)?.[0] ?? "";
  assert.match(tap, /film\.muted = !film\.muted;[\s\S]*film\.currentTime = 0;\s*film\.play\(\)/, "Sound on plays it from the start");
  assert.equal(js.match(/\.muted\s*=(?!=)/g).length, 1, "nothing else turns sound on");
  assert.ok(!/\.volume\s*=|removeAttribute\("muted"|new Audio\b/.test(js));
  assert.match(html, /<button [^>]*id="film-pause"[^>]*>Play<\/button>/);
});
