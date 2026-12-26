// The About page's "Back to Sendy Universe" (the owner, 2026-12-04: "make an easy back the Sendy Universe button on the
// about page so users can easily get back to what they were doing or playing using the last location saved feature"):
// every game page says it was where you last played (lastplay.js), and only our own pages ever come back out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { lastPlay, playOf, rememberPlay } = await import("../../public/js/lastplay.js");
const { GOLF, RACING, REALM_AREAS, REALM_HUB, REALM_SEA, SPORT_PAGES } = await import("../../public/js/routes.js");

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

test("lastplay: each kind of game page is somewhere to come back to, with its party code", () => {
  assert.deepEqual([playOf("/world").kind, playOf("/world").href, playOf("/world").name], ["universe", "/world", "Sendy Universe"]);
  const golf = playOf(`/${GOLF}`, "?party=abcd");
  assert.deepEqual([golf.kind, golf.href, golf.party, golf.name], ["page", "/golf?party=abcd", "ABCD", "Golf"]);
  for (const w of Object.values(SPORT_PAGES)) assert.equal(playOf(`/${w}`).kind, "page", w);
  const race = playOf(`/${RACING}`, "?party=WXYZ");
  assert.deepEqual([race.kind, race.href, race.name], ["page", "/racing?party=WXYZ", "Racing"], "racing (not in destinationOf's list yet)");
  assert.equal(playOf("/citadel").kind, "land");
  assert.deepEqual([playOf(`/${REALM_AREAS.arena}`, "?party=Q7").kind, playOf(`/${REALM_AREAS.arena}`, "?party=Q7").href], ["land", "/colosseum?party=Q7"]);
  assert.equal(playOf(`/${REALM_HUB}`).kind, "page");
  assert.equal(playOf(`/${REALM_SEA}`).kind, "page");
});

test("lastplay: nothing but our own pages, and nothing but a party code after them", () => {
  for (const p of ["/about", "/whitepaper", "/launch", "/map", "/nope", "//evil.example", "https://evil.example/world", "javascript:alert(1)", "", null]) assert.equal(playOf(p), null, String(p));
  assert.equal(playOf("/golf", "?party=<script>").href, "/golf", "a party code that isn't one is dropped");
  assert.equal(playOf("/golf", "?next=https://evil.example&party=ABCD").href, "/golf?party=ABCD", "anything else in the address is dropped");
  assert.equal(playOf("/World/").href, "/world");
});

test("lastplay: the last page remembered wins; nothing remembered (or a record tampered with) is null", () => {
  store.clear();
  assert.equal(lastPlay(), null, "a first visit: Play Sendy Universe");
  rememberPlay("/world", "");
  assert.equal(lastPlay().href, "/world");
  rememberPlay("/basketball", "?party=HOOP");
  const l = lastPlay();
  assert.deepEqual([l.href, l.kind, l.party, l.label], ["/basketball?party=HOOP", "page", "HOOP", "Basketball"]);
  assert.ok(l.at > 0);
  assert.equal(rememberPlay("/about", ""), null, "the About page itself is never where you were playing");
  assert.equal(lastPlay().href, "/basketball?party=HOOP");
  store.set("sendy.lastplay", JSON.stringify({ path: "https://evil.example", search: "", at: 1 }));
  assert.equal(lastPlay(), null);
  store.set("sendy.lastplay", "{not json");
  assert.equal(lastPlay(), null);
});

test("lastplay: the Universe, the lands, the Colosseum's party, every sport, golf, racing and the realm's pages say so", () => {
  assert.match(src("public/js/meta/world.js"), /S\.started = true;\n    rememberPlay\(LAND \? location\.pathname : "\/world", LAND \? location\.search : ""\);/);
  assert.match(src("public/js/meta/colosseum/lobby.js"), /history\.replaceState\(history\.state, "", u\.pathname \+ u\.search\);\n\s+rememberPlay\(u\.pathname, u\.search\);/);
  assert.match(src("public/js/engine/pagemenu.js"), /\nrememberPlay\(\);/);
  for (const f of ["public/sendsports/index.html", "public/sendgolf/index.html", "public/sendracing/index.html", "public/sendskiing/index.html", "public/sendsurfing/index.html", "public/sendclimbing/index.html", "public/sendtournaments/index.html"]) assert.match(src(f), /src="\/js\/engine\/pagemenu\.js"/, f);
  assert.match(src("public/realm/lib/hub3d.js"), /import\('\/js\/lastplay\.js'\)\.then\(\(m\) => m\.rememberPlay\(\)\)/);
  assert.match(src("public/realm/sea3d/sea.js"), /import\('\/js\/lastplay\.js'\)\.then\(\(m\) => m\.rememberPlay\(\)\)/);
});
