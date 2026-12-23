// Support (meta/support.mjs, public/js/support/): everyone's feedback, where they were, the other features it's about,
// and the answers; and that Sendy and the Support button are on every page of the site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SUPPORT, cleanWords, createSupport, openSupportDb, spotsOf, supportRoute } from "../support.mjs";
import { ALL, GROUPS, KINDS, LIMITS, STATUSES, featureOf, featureOfPath, findFeatures } from "../../public/js/support/features.js";
import { PLACES, SPORT_PAGES, WORDS, resolve } from "../../public/js/routes.js";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt } from "./helpers.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const HOUR = 3_600_000, DAY = 24 * HOUR;
const refused = (status, re) => (e) => e.status === status && re.test(e.message);
const KEY = `0x${"ab12".repeat(16)}`;

function board() {
  const clock = clockAt(), rings = [], unrung = [], logs = [];
  const S = createSupport({ db: openSupportDb(), clock, ring: (net, a, note) => rings.push({ net, a, ...note }), unring: (net, a, s) => unrung.push([net, a, s]), log: (m) => logs.push(m) });
  return { S, clock, rings, unrung, logs };
}
const me = (account, more = {}) => ({ net: "local", account, name: `@player${account}`, staff: false, ...more });
const guest = (tag) => ({ net: "local", account: 0, guest: tag });
const viewer = (account) => ({ net: "local", account });

test("support: a comment keeps where you were and every other feature it's about, each with its own note", async () => {
  const { S, logs } = board();
  const spots = [{ id: "golf" }, { id: "jetski", note: "the  dock\nis hard to find" }, { id: "golf" }, { label: "The purple door", note: "what is it?" }, { id: "nope" }, { label: "   " }, null];
  const { id } = S.post(me(7), { kind: "bug", text: "My ball went through the flag.\n\n\n\nTwice!", spots, device: "phone" });
  const { posts, counts, spots: top } = await S.list({}, viewer(7), async (a) => `@live${a}`);
  assert.equal(posts.length, 1);
  const [p] = posts;
  assert.deepEqual([p.id, p.kind, p.name, p.guest, p.device, p.status, p.score, p.mine], [id, "bug", "@live7", false, "phone", "open", 0, true]);
  assert.equal(p.text, "My ball went through the flag.\n\nTwice!");
  assert.deepEqual(p.spots, [
    { key: "golf", icon: "⛳", label: "Send Golf", path: "/golf" },
    { key: "jetski", icon: featureOf("jetski").icon, label: featureOf("jetski").name, path: null, note: "the dock\nis hard to find" },
    { key: "~the purple door", icon: "📍", label: "The purple door", path: null, note: "what is it?" },
  ]);
  assert.deepEqual(counts, { all: 1, open: 1 });
  assert.deepEqual(top.map((s) => [s.key, s.n]).sort(), [["golf", 1], ["jetski", 1], ["~the purple door", 1]]);
  assert.ok(logs.length && !logs.some((l) => /ball|flag/.test(l)), "the log never has a comment's words");
  // as many features as they like, up to the most one comment may tag
  assert.equal(spotsOf(ALL.map((f) => ({ id: f.id }))).length, LIMITS.spots);
  // a note alone is a comment; nothing at all isn't
  S.post(me(8), { kind: "love", text: "", spots: [{ id: "golf", note: "so good" }] });
  assert.throws(() => S.post(me(8), { kind: "love", text: " ", spots: [{ id: "golf" }] }), refused(400, /few words/));
  assert.throws(() => S.post(me(8), { kind: "love", text: "https://x.example/aaaa", spots: [] }), refused(400, /few words/));
});

test("support: links, emails, addresses and keys never reach the board", () => {
  assert.doesNotMatch(cleanWords("see https://bad.example/x or me@mail.example", 200), /bad\.example|mail\.example/);
  assert.doesNotMatch(cleanWords("my server is 203.0.113.9", 200), /203\.0\.113\.9/);
  const { S } = board();
  assert.throws(() => S.post(me(7), { kind: "bug", text: `my key is ${KEY}` }), refused(400, /private key/));
  assert.throws(() => S.post(me(7), { kind: "bug", text: "hello there", spots: [{ id: "golf", note: KEY }] }), refused(400, /private key/));
  const { id } = S.post(me(7), { kind: "bug", text: "hello there" });
  assert.throws(() => S.reply(me(8), id, KEY), refused(400, /private key/));
  assert.equal(cleanWords("x".repeat(5000), LIMITS.text).length, LIMITS.text);
});

test("support: guests send one comment an hour; the same again makes the visit read-only; nothing of their address is kept", async () => {
  const { S, clock } = board();
  S.post(guest("tagA"), { kind: "idea", text: "More hats please" });
  assert.equal(S.guestView("tagA").nextAt, clock() + HOUR);
  assert.throws(() => S.post(guest("tagA"), { kind: "idea", text: "And more shoes" }), (e) => refused(429, /one comment an hour/)(e) && e.extra?.needAccount !== false);
  assert.throws(() => S.post(guest("tagA"), { kind: "idea", text: "more  HATS, please!" }), refused(409, /already sent that one/));
  assert.throws(() => S.post(guest("tagA"), { kind: "idea", text: "More hats please" }), refused(403, /only read the board for a day/));
  clock.advance(2 * HOUR);
  assert.throws(() => S.post(guest("tagA"), { kind: "idea", text: "Something new" }), refused(403, /only read/));
  S.post(guest("tagB"), { kind: "idea", text: "Another visitor is not slowed" });
  clock.advance(DAY);
  S.post(guest("tagA"), { kind: "idea", text: "Something new" });
  const { posts } = await S.list({}, viewer(0));
  assert.equal(posts.length, 3);
  for (const p of posts) assert.match(p.name, /^Guest \d{4}$/), assert.equal(p.guest, true);
  assert.equal(posts[0].name, posts[2].name, "the same visitor, the same name");
  const { id } = posts[0];
  for (const f of [() => S.vote(guest("tagB"), id, true), () => S.reply(guest("tagB"), id, "me too")]) assert.throws(f, refused(401, /Sign in with SendRH.com/));
  assert.throws(() => S.remove(guest("tagA"), id), refused(403, /writer or the team/));
});

test("support: a Send ID's comments: so many an hour, never the same twice in a week", () => {
  const { S, clock } = board();
  for (let i = 0; i < SUPPORT.postsPerHour; i++) S.post(me(7), { kind: "idea", text: `idea number ${i}` });
  assert.throws(() => S.post(me(7), { kind: "idea", text: "one more idea" }), refused(429, /lot of feedback/));
  S.post(me(8), { kind: "idea", text: "someone else's" });
  clock.advance(HOUR + 1);
  assert.throws(() => S.post(me(7), { kind: "idea", text: "Idea number 3!" }), refused(409, /already sent/));
  S.post(me(7), { kind: "idea", text: "one more idea" });
});

test("support: me too, answers and the team's status; the writer's bell rings, and only theirs", async () => {
  const { S, rings, unrung } = board();
  const { id } = S.post(me(7), { kind: "bug", text: "The gondola squeaks", spots: [{ id: "ski" }] });
  assert.deepEqual(S.vote(me(8), id, true), { score: 1, voted: true });
  assert.deepEqual(S.vote(me(8), id, true), { score: 1, voted: true }, "one each");
  assert.deepEqual(S.vote(me(9), id, true), { score: 2, voted: true });
  assert.deepEqual(S.vote(me(8), id, false), { score: 1, voted: false });
  assert.throws(() => S.vote(me(7), id, true), refused(400, /your own/));
  const r1 = S.reply(me(8), id, "Same here");
  S.reply(me(7), id, "thanks!"); // (your own answer rings nothing)
  S.reply(me(1, { staff: true, name: "@send" }), id, "Oiled it.");
  assert.deepEqual(rings.map((r) => [r.net, r.a, r.href, r.text.slice(0, 28)]), [["local", 7, `/support#c${id}`, "@player8 answered your feedb"], ["local", 7, `/support#c${id}`, "The team answered your feedb"]]);
  assert.throws(() => S.setStatus(me(8), id, "done"), refused(403, /Only the team/));
  assert.throws(() => S.setStatus(me(1, { staff: true }), id, "sold"), refused(400, /no such status/));
  S.setStatus(me(1, { staff: true }), id, "done");
  assert.match(rings.at(-1).text, /Your feedback is now "Done": The gondola squeaks/);
  const { posts } = await S.list({}, viewer(9));
  assert.deepEqual(posts[0].replies.map((r) => [r.text, r.staff]), [["Same here", false], ["thanks!", false], ["Oiled it.", true]]);
  assert.deepEqual([posts[0].status, posts[0].voted, posts[0].mine], ["done", true, false]);
  // an answer goes: its writer's or the team's doing, and its bell line with it
  assert.throws(() => S.removeReply(me(9), r1.id), refused(403, /writer or the team/));
  S.removeReply(me(8), r1.id);
  assert.deepEqual(unrung.at(-1), ["local", 7, `support:r${r1.id}`]);
  // the comment: its writer deletes it, the team hides it
  assert.throws(() => S.remove(me(9), id), refused(403, /writer or the team/));
  assert.throws(() => S.remove({ ...me(7), net: "testnet" }, id), refused(403, /writer or the team/), "the same number on the other chain is someone else");
  S.remove(me(7), id);
  assert.equal((await S.list({}, viewer(7))).posts.length, 0);
  assert.throws(() => S.vote(me(9), id, true), refused(404, /gone/));
  const b = S.post(me(7), { kind: "idea", text: "Another one" });
  S.remove(me(1, { staff: true }), b.id);
  assert.equal((await S.list({ id: b.id }, viewer(7))).posts.length, 0);
});

test("support: the board's filters, search and pages", async () => {
  const { S, clock } = board();
  for (let i = 0; i < SUPPORT.page + 5; i++) clock.advance(HOUR), S.post(me(100 + i), { kind: i % 2 ? "bug" : "idea", text: `comment ${i} ${i === 3 ? "100%_sure" : ""}`, spots: [{ id: i % 3 ? "golf" : "ski", note: i === 4 ? "a purple note" : "" }] });
  const all = await S.list({}, viewer(100));
  assert.deepEqual([all.posts.length, all.more, all.counts.all], [SUPPORT.page, true, SUPPORT.page + 5]);
  assert.match(all.posts[0].text, /^comment 24/, "the newest first");
  const next = await S.list({ skip: SUPPORT.page }, viewer(100));
  assert.deepEqual([next.posts.length, next.more], [5, false]);
  const firstId = next.posts.at(-1).id;
  S.vote(me(5), firstId, true);
  assert.equal((await S.list({ sort: "top" }, viewer(5))).posts[0].id, firstId, "the most agreed with first");
  assert.ok((await S.list({ kind: "bug" }, viewer(0))).posts.every((p) => p.kind === "bug"));
  assert.ok((await S.list({ spot: "ski" }, viewer(0))).posts.every((p) => p.spots[0].key === "ski"));
  assert.equal((await S.list({ mine: true }, viewer(100))).posts.length, 1);
  assert.equal((await S.list({ mine: true }, viewer(0))).posts.length, 0, "a guest has no Mine");
  assert.equal((await S.list({ q: "purple" }, viewer(0))).posts.length, 1);
  assert.equal((await S.list({ q: "%_s" }, viewer(0))).posts.length, 1, "its wildcards are only letters");
  assert.equal((await S.list({ kind: "' OR 1=1", status: "x", sort: "y", skip: "-3" }, viewer(0))).posts.length, SUPPORT.page);
});

test("support: the board's file is this machine's owner's alone", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "support-"));
  try {
    const db = openSupportDb(path.join(dir, "support"));
    assert.equal(statSync(path.join(dir, "support", "support.db")).mode & 0o777, 0o600);
    assert.equal(statSync(path.join(dir, "support")).mode & 0o777, 0o700);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("support: the routes: anyone reads, the server says who is asking", async () => {
  const { S } = board();
  const clock = clockAt();
  const m = {
    net: "local",
    support: () => S,
    limit: rateLimiter(clock),
    facts: { name: async (a) => `@player${a}`, isOwnerSession: async (s) => s?.token === "owner", isModerator: async (s) => s?.token === "mod" },
  };
  async function call(method, url, who = { s: null, account: 0 }, body = null) {
    const req = { method, headers: { "content-type": "application/json" }, socket: { remoteAddress: "198.51.100.7" }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    req.on = (ev, fn) => (ev === "data" && body ? fn(Buffer.from(JSON.stringify(body))) : ev === "end" ? fn() : null, req);
    const res = { status: 0, body: null, setHeader() {}, getHeader() {}, writeHead(s) { this.status = s; return this; }, end(t) { this.body = JSON.parse(t); } };
    try {
      const hit = await supportRoute(m, req, res, new URL(url, "http://x"), who);
      return { hit, ...res.body, status: res.status };
    } catch (e) {
      return { hit: true, status: e.status, error: e.message };
    }
  }
  assert.equal((await call("GET", "/api/rh/meta/supports")).hit, false);
  const a = await call("POST", "/api/rh/meta/support", { s: {}, account: 7 }, { kind: "idea", text: "A slide in the palace", spots: [{ id: "d:palace" }], device: "desktop", account: 1, name: "@send", staff: true });
  assert.deepEqual([a.status, a.ok, a.post.name, a.post.mine, a.post.spots[0].label], [200, true, "@player7", true, "Crystal Palace"], "who wrote it is the session's, never the page's");
  const g = await call("GET", "/api/rh/meta/support");
  assert.deepEqual([g.status, g.posts.length, g.posts[0].mine, g.you.account], [200, 1, false, 0]);
  assert.match(g.you.name, /^Guest \d{4}$/);
  assert.ok(!JSON.stringify(g).includes("198.51.100.7"));
  assert.equal((await call("GET", "/api/rh/meta/support", { s: { token: "mod" }, account: 3 })).you.staff, true);
  assert.equal((await call("GET", "/api/rh/meta/support", { s: { token: "x" }, account: 3 })).you.staff, false);
  assert.equal((await call("POST", `/api/rh/meta/support/${a.post.id}/status`, { s: { token: "x" }, account: 3 }, { status: "done", staff: true })).status, 403);
  assert.equal((await call("POST", `/api/rh/meta/support/${a.post.id}/status`, { s: { token: "owner" }, account: 1 }, { status: "done" })).status, 200);
  assert.equal((await call("POST", "/api/rh/meta/support", { account: 0, banned: true }, { text: "let me in" })).status, 403);
  assert.equal((await call("POST", "/api/rh/meta/support", { s: {}, account: 4, readOnly: true }, { text: "let me in" })).status, 403);
  assert.equal((await call("DELETE", "/api/rh/meta/support")).status, 405);
  assert.equal((await call("POST", "/api/rh/meta/support/1/explode", { s: {}, account: 4 }, {})).status, 404);
});

test("support: every feature is the game's own: each place, sport and page, once, and each way there is a page", () => {
  const ids = ALL.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of PLACES) assert.equal(featureOf(`p:${id}`)?.path, `/${id.toLowerCase()}`, `the place ${id}`);
  for (const w of Object.values(SPORT_PAGES)) assert.ok(featureOfPath(`/${w}`), `the sport ${w}`);
  for (const f of ALL) {
    assert.ok(f.icon && f.name && f.name.length <= LIMITS.label, f.id);
    if (f.path && f.path !== "/") assert.ok(WORDS.includes(f.path.slice(1)), `${f.id} → ${f.path}`);
  }
  assert.ok(GROUPS.every((g) => g.name && g.list.length) && ids.includes("else"));
  assert.ok(findFeatures("jet ski").some((f) => f.id === "jetski"));
  assert.equal(findFeatures("golf")[0].id, "golf");
  assert.deepEqual([KINDS.length, STATUSES.map((s) => s.id).join()], [4, "open,looking,planned,done"]);
});

test("support: the pair is on every page, and /support is a page", () => {
  for (const f of ["index.html", "sendgolf/index.html", "sendracing/index.html", "sendskiing/index.html", "sendsports/index.html", "realm/index.html", "realm/sea3d/index.html", "realm/world3d/index.html"]) assert.match(src(`public/${f}`), /<script type="module" src="\/js\/support\/widget\.js"><\/script>/, f);
  assert.deepEqual([resolve("/support")?.page, WORDS.includes("support")], ["sendsupport/index.html", true]);
  const html = src("public/sendsupport/index.html");
  assert.match(html, /src="\/js\/support\/page\.js"/);
  assert.match(html, /href="\/css\/support\.css"/);
  // the Menu has both, and the bell's line of an answer opens the board
  const menu = src("public/js/meta/menu.js");
  assert.match(menu, /id: "asksendy"[^\n]*openSendy\(\)/);
  assert.match(menu, /id: "support"[^\n]*openSupport\(\)/);
  assert.match(src("public/js/sendrh/shell.js"), /supportOf\(n\.href\)/);
  for (const a of ["wave", "cheer", "point", "peek", "wink", "grin", "vee"]) assert.ok(existsSync(path.join(GAME, `public/img/sendy/sendy-act-${a}.webp`)), a);
  // the widget brings the 3D engine, the chain or the app to no page: only these
  for (const f of readdirSync(path.join(GAME, "public/js/support"))) for (const [, dep] of src(`public/js/support/${f}`).matchAll(/from "([^"]+)"/g)) assert.ok(dep.startsWith("./") || dep === "../engine/focus.js", `${f} imports ${dep}`);
});

test("support: every button has its words, every font-size keeps the floor", () => {
  for (const f of readdirSync(path.join(GAME, "public/js/support"))) {
    const t = src(`public/js/support/${f}`);
    for (const m of t.matchAll(/el\(\s*"button",\s*\{/g)) {
      const at = t.slice(m.index, m.index + 700);
      assert.match(at, /data-tip/, `${f}: ${at.slice(0, 90)}`);
    }
  }
  const css = src("public/css/support.css");
  for (const m of css.matchAll(/font-size:\s*([^;}]+)/g)) if (!/^2\.6rem/.test(m[1])) assert.match(m[1], /max\(var\(--sg-floor\)/, m[0]);
  for (const m of css.matchAll(/font:\s*([^;}]+)/g)) if (m[1].trim() !== "inherit") assert.match(m[1], /max\(/, m[0]);
  // pink is an accent the pair never needs, and nothing light sits on the lime
  assert.doesNotMatch(css, /pink|magenta|#ff[0-9a-f]{0,1}[0-9a-f]?[0-9a-f]?[a-f]{2}\b(?<!#fff)/i);
  for (const m of css.matchAll(/\{[^}]*background: var\(--sg-lime\)[^}]*\}/g)) if (/[^-]color:/.test(m[0])) assert.match(m[0], /[^-]color: var\(--sg-ink\)/, m[0]);
});

test("in a ball sport the help buttons keep off the pitch: hidden on a phone, in the top strip on a wide screen", () => {
  const css = readFileSync(new URL("../../public/css/support.css", import.meta.url), "utf8");
  assert.match(css, /@media \(max-width: 900px\), \(max-height: 500px\) \{ html\.in-game [^}]*display: none; \} \}/);
  assert.match(css, /@media \(min-width: 901px\) and \(min-height: 501px\) \{\s*html\.in-game body:has\(#sports\):has\(#ui\) [^{]*\.sg-dock \{ left: calc\(118px[^}]*top: calc\(10px/);
});
