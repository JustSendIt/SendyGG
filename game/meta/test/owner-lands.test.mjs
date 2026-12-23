// The Kingdom Realm and the Sendlands are @send's alone on the public game (the owner, 2026-12-15: "make the Kingdom
// Realm only visible to the Send account. Hide it from all other users. And only have sendlands playable by Send account
// also and have a coming soon over Sendlands and have it greyed out and not clickable for all other users"): the realm
// socket shuts their rooms, the meta routes refuse their play, their addresses send anyone else to Sendy Universe, the
// gate refuses their own moves on the diamond, and the page hides the Kingdom Realm and greys the Sendlands. The Send
// Colosseum (its own game) stays open, and this machine's own game keeps both open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRealm, OWNER_ROOM } from "../realm.mjs";
import { metaRoute } from "../routes.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { LANDS, OWNER_LANDS, REALM_AREAS, REALM_HUB, REALM_SEA } from "../../public/js/routes.js";
import { destOf } from "../../public/js/meta/portal-dest.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const REALM_CAT = JSON.parse(readFileSync(path.join(GAME, "public", "meta", "realm-catalogue.json"), "utf8"));
const OWNER = 1;
const ownerFacts = () => ({ ...fakeFacts(), isOwnerSession: async (s) => s?.account === OWNER });

function realmSetup({ locked = true } = {}) {
  const clock = clockAt();
  const st = store(clock);
  const chain = { kinds: {}, blocks: {}, blockTime: async () => null };
  const realm = createRealm({ db: st.db, chain, sessions: fakeSessions(), facts: ownerFacts(), catalogue: REALM_CAT, clock, log: () => {}, ownerLands: locked });
  const open = async (account, room) => {
    const ws = fakeSocket();
    await realm.connect(ws, reqAs(account), new URL(`http://x/api/rh/realm?room=${room}`));
    return ws;
  };
  return { open, done: () => st.close() };
}

test("the word list: the Sendlands, the Kingdom Realm's hub, its sea and every area but the Colosseum's two", () => {
  assert.deepEqual(new Set(OWNER_LANDS), new Set(["citadel", REALM_HUB, REALM_SEA, ...Object.entries(REALM_AREAS).filter(([a]) => a !== "arena" && a !== "stands").map(([, w]) => w)]));
  assert.ok(!OWNER_LANDS.includes(REALM_AREAS.arena) && !OWNER_LANDS.includes(REALM_AREAS.stands), "the Send Colosseum stays everyone's");
  assert.ok(!OWNER_LANDS.includes("royale"), "Send Royale too");
  assert.ok(!OWNER_LANDS.includes("skate"), "and the Send Skate Park");
  for (const w of OWNER_LANDS) assert.ok(LANDS.includes(w) || w === REALM_HUB || w === REALM_SEA, `${w} is a land`);
});

test("the realm socket: a guest or another Send ID is shut out of the Kingdom Realm's rooms and the Sendlands'; @send plays; the Colosseum's rooms stay open", async () => {
  const r = realmSetup();
  try {
    for (const room of ["world", "fields", "cave_b2", "workshop", "clubhouse-3", "citadel"]) {
      assert.ok(OWNER_ROOM.test(room), room);
      for (const account of [0, 7]) {
        const ws = await r.open(account, room);
        assert.equal(ws.closed?.code, 4003, `#${account} in ${room}: shut`);
        assert.match(ws.closed.reason, /Coming soon/);
        assert.equal(ws.sent.filter((f) => f.e === "hello").length, 0, "no hello");
      }
      const mine = await r.open(OWNER, room);
      assert.equal(mine.closed, null, `@send in ${room}`);
      assert.equal(mine.sent.find((f) => f.e === "hello")?.guest, false);
    }
    for (const room of ["arena", "stands"]) {
      assert.ok(!OWNER_ROOM.test(room));
      const ws = await r.open(7, room);
      assert.equal(ws.closed, null, `the Colosseum's ${room}`);
      const guest = await r.open(0, room);
      assert.equal(guest.closed, null, `a guest watches the ${room} too`);
    }
  } finally {
    r.done();
  }
});

test("this machine's own game keeps both open to everyone", async () => {
  const r = realmSetup({ locked: false });
  try {
    for (const room of ["world", "citadel"]) assert.equal((await r.open(7, room)).closed, null, room);
  } finally {
    r.done();
  }
});

/** metaRoute as Send ID `account` (0 = a guest); its status and JSON. */
async function route(m, method, pathname, account) {
  const req = { method, url: pathname, headers: { ...reqAs(account).headers, "content-type": "application/json" }, socket: { remoteAddress: "127.0.0.1" }, async *[Symbol.asyncIterator]() {
    yield Buffer.from("{}");
  } };
  let status = 0, out = null;
  const res = { headersSent: false, writeHead(s) {
    status = s;
    this.headersSent = true;
  }, setHeader() {}, end(b) {
    out = b ? JSON.parse(b) : null;
  } };
  try {
    const done = await metaRoute(m, req, res, new URL(`http://x${pathname}`));
    return { status, out, done };
  } catch (e) {
    return { status: e.status ?? 500, out: { error: e.message, ...(e.extra ?? {}) } };
  }
}

test("the meta routes: the Kingdom Realm's play and the Sendlands refuse anyone but @send (403, Coming soon); GET /realm stays for the Colosseum", async () => {
  const clock = clockAt();
  const seen = [];
  const m = {
    ownerLandsLocked: true,
    sessions: fakeSessions(),
    facts: ownerFacts(),
    clock,
    limit: rateLimiter(clock),
    progress: null,
    // (past the guard: the realm and the Sendlands as they'd answer, so a let-through is seen)
    realm: { ready: async () => (seen.push("realm"), null) },
    citadel: { view: async () => (seen.push("citadel"), {}), worldView: () => ({}), legends: async () => [], allow: () => true, save: () => (seen.push("save"), { ok: true }) },
  };
  for (const account of [0, 7]) {
    for (const [method, p] of [["GET", "/api/rh/meta/citadel"], ["GET", "/api/rh/meta/citadel/world"], ["POST", "/api/rh/meta/citadel/save"], ["GET", "/api/rh/meta/realm/plots"], ["POST", "/api/rh/meta/realm/save"], ["POST", "/api/rh/meta/realm/kill"]]) {
      const r = await route(m, method, p, account);
      assert.equal(r.status, 403, `#${account} ${method} ${p}`);
      assert.match(r.out.error, /Coming soon/);
    }
  }
  assert.deepEqual(seen, [], "nothing got through");
  const owner = await route(m, "GET", "/api/rh/meta/citadel", OWNER);
  assert.notEqual(owner.status, 403, "@send's Sendlands");
  assert.ok(seen.includes("citadel"));
  const hero = await route(m, "GET", "/api/rh/meta/realm", 7);
  assert.notEqual(hero.status, 403, "GET /realm: a hero's summary, read by the Send Colosseum");
});

test("the addresses, the config, the gate: anyone else at a land's address plays Sendy Universe; the page is told; their own moves are refused", () => {
  const server = src("server.mjs");
  assert.match(server, /OWNER_LAND_WORDS\.has\(url\.pathname\.replace\([^)]*\)\.toLowerCase\(\)\) && !\(await meta\.ownerLandsOpenFor\(req, net\)\)\) \{\s*res\.writeHead\(302, \{ Location: "\/world"/, "the server's redirect");
  assert.match(server, /ownerLandsOpen: \(req, net\) => meta\.ownerLandsOpenFor\(req, net\)/);
  assert.match(src("meta/index.mjs"), /async ownerLandsOpenFor\(req, net = "local"\) \{\s*return ownerOnlyOpenFor\(req, net\);/, "the Playground's own rule");
  assert.match(src("meta/index.mjs"), /createRealm\(\{[^}]*ownerLands: playgroundLocked \}\)/);
  assert.match(src("gate/index.mjs"), /ownerLands: o\.ownerLandsOpen \? await o\.ownerLandsOpen\(req, net\)/, "/api/config tells the page");
  assert.match(src("gate/index.mjs"), /if \(cfg\.public && lc\(v\.address\) !== owner\.wallet\(\) && \(await ownerLandCall\(tx\)\)\) \{\s*throw new RpcRefusal\(3, LANDS_CLOSED/, "RealmFacet's and CitadelFacet's own moves");
  assert.match(src("public/js/net.js"), /NET\.ownerLands = cfg\?\.ownerLands !== false/);
  assert.match(src("public/js/main.js"), /if \(OWNER_LANDS\.includes\(raw\.split\("\/"\)\[0\]\) && !NET\.ownerLands\) return void go\("world", \{ exact: true, replace: true \}\)/, "the page's own way there");
  assert.match(src("tools/route-sweep.mjs"), /const ownerOnly = \(w\) => w === "playground" \|\| OWNER_LANDS\.includes\(w\)/, "the route sweep");
});

test("the page: no Kingdom Realm for anyone else, and the Sendlands greyed, Coming soon, nothing to press", () => {
  const launch = src("public/js/meta/sendlings/launch.js");
  assert.match(launch, /&& \(w\.word !== REALM_HUB \|\| NET\.ownerLands\)\)/, "the pad: no Kingdom Realm");
  assert.match(launch, /w\.word === "citadel" && !NET\.ownerLands \? \{ \.\.\.w, soon: true, line: "Coming soon" \}/, "the pad: the Sendlands coming soon");
  assert.match(launch, /w\.soon\s*\?\s*h\(\s*"div\.lp-worldpick\.lp-soon",\s*\{ "data-word": w\.word, role: "link", "aria-disabled": "true"/, "a div: no click, no tab stop");
  assert.match(src("public/css/launch.css"), /\.lp-worldpick\.lp-soon \{[^}]*filter: grayscale\(1\)/);
  const menu = src("public/js/meta/menu.js");
  assert.match(menu, /\.\.\.\(NET\.ownerLands \? \[\{ id: "kingdomrealm"/, "the Menu's search: no Kingdom Realm");
  assert.match(menu, /id: "citadel"[^\n]*soon: !NET\.ownerLands/, "the Sendlands: coming soon");
  assert.match(menu, /disabled: it\.soon \|\| null, "aria-disabled": it\.soon \? "true" : null, title: it\.soon \?/, "a disabled row keeps a native title");
  assert.match(src("public/js/engine/realm-doors.js"), /if \(!d \|\| \(!NET\.ownerLands && d\[0\] !== "arena"\)\) return null;/, "no realm door in the Kingdom's buildings (the Colosseum pit's stays)");
  assert.match(src("public/js/game/play/realm.js"), /if \(!NET\.ownerLands\) return void root\.append\(station\(\{ icon: "🔒", title: "The gate is shut"/, "the Realm Gate shows nothing of it");
  assert.match(src("public/js/kit/editor.js"), /&& \(w !== "citadel" \|\| NET\.ownerLands\)\)/, "the World Kit's portal targets");
  assert.match(src("public/js/meta/world.js"), /closed: \(word\) => !NET\.ownerLands && OWNER_LANDS\.includes\(word\)/, "the Universe's Sendlands portal");
  assert.match(src("public/js/meta/portal-card.js"), /if \(how === "go" && cur\.dest\?\.soon\) return;/, "its card's Go does nothing");
});

test("the portal card's destination: Coming soon for a closed land, as ever for an open one", () => {
  const closed = destOf({ word: "citadel" }, { closed: (w) => OWNER_LANDS.includes(w) });
  assert.equal(closed.soon, true);
  assert.match(closed.about, /Coming soon/);
  const open = destOf({ word: "citadel" }, {});
  assert.equal(open.soon, undefined);
  assert.equal(open.name, "The Sendlands");
  assert.equal(destOf({ word: "golf" }, { closed: (w) => OWNER_LANDS.includes(w) }).soon, undefined, "Send Golf stays open");
});

test("About and What's new tell nobody else of the Kingdom Realm; the Sendlands are coming soon", async () => {
  const { GUIDE, PAPER } = await import("../../public/js/engine/about-content.js");
  const about = JSON.stringify({ GUIDE, PAPER });
  assert.ok(!/kingdom ?realm/i.test(about), "About never names it");
  assert.match(GUIDE.find((s) => s.title === "The Sendlands").line, /Coming soon/);
  const { shippedEntries, tellsOfOwnerLand } = await import("../../tools/shipped.mjs");
  assert.ok(tellsOfOwnerLand("The Kingdom Realm: a new boss") && tellsOfOwnerLand("kingdomrealm fixes"));
  const days = shippedEntries([
    { at: "2026-12-15T15:00:00Z", subject: "The Kingdom Realm: a new boss", files: ["game/public/js/meta/land/realm.js"] },
    { at: "2026-12-15T14:00:00Z", subject: "Sendy Universe: a new pier", files: ["game/public/js/meta/palace.js"] },
  ]);
  assert.deepEqual(days.flatMap((d) => d.items), ["Sendy Universe: a new pier"], "What's new leaves its lines out");
  const aboutJs = src("public/js/engine/about.js");
  assert.match(aboutJs, /const hiddenLine = \(t\) => !NET\.ownerLands && \/kingdom \?realm\/i\.test/, "the change log's older lines, on the page");
  assert.match(aboutJs, /\.filter\(shownModule\);\n  const groupMods = [^\n]*\.filter\(shownModule\)/, "the Realm Gate's module card");
});
