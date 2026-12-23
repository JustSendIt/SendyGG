// Party invites (invites.mjs): every invite and join judged by the server, expiry, rate limits, who may invite you, blocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INVITES, createInvites, invitesRoute, partyPeek } from "../invites.mjs";
import { CODE_MISSES_TEXT, createCodeMisses } from "../codemiss.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
import { createGolf } from "../golf.mjs";
import { MODES } from "../../public/js/meta/colosseum/rules.js";
import { rateLimiter } from "../../sendrh/util.mjs";
import { clockAt, store } from "./helpers.mjs";

/** A world of fakes: parties by code, a bell, who follows whom both ways, mutes. */
function setup() {
  const clock = clockAt();
  const s = store(clock);
  const parties = new Map([["GOLF", { game: "golf", label: "Send Golf", page: "/golf", accounts: [1], count: 1, max: 8, open: true }]]);
  const rung = [], cleared = [], mutes = new Set(), frens = new Set();
  const bell = { notify: (to, n) => rung.push({ to, ...n }), clearSrc: (to, src) => cleared.push({ to, src }), muted: (a, b) => mutes.has(`${a}>${b}`) };
  const friends = { mutual: async (a, b) => frens.has([a, b].sort().join("~")) };
  const I = createInvites({ db: s.db, peek: (c) => parties.get(c) ?? null, bell, friends, nameOf: async (a) => `@p${a}`, byHandle: async (h) => (h === "p3" ? 3 : 0), limit: rateLimiter(clock), clock });
  return { clock, s, parties, rung, cleared, mutes, frens, I };
}
const rejects = (p, status, re) => assert.rejects(p, (e) => e.status === status && re.test(e.message));

test("an invite is judged by the server: only a member, into a party that takes a joiner, to someone not in it", async () => {
  const { I, parties, rung, s } = setup();
  await rejects(I.send(2, "GOLF", 3), 403, /party you're in/); // not a member
  await rejects(I.send(1, "NOPE", 3), 404, /no party/);
  await rejects(I.send(1, "GOLF", 1), 400, /that's you/);
  parties.get("GOLF").accounts.push(3);
  await rejects(I.send(1, "GOLF", 3), 409, /in this party already/);
  parties.get("GOLF").accounts.pop();
  parties.get("GOLF").open = false;
  await rejects(I.send(1, "GOLF", 3), 409, /isn't taking players/);
  parties.get("GOLF").open = true;
  const { invite } = await I.send(1, "GOLF", 3);
  assert.equal(invite.from, "@p1");
  assert.equal(invite.label, "Send Golf");
  // it reaches them in the game and in the 🔔, with the handle and the game only
  const { invites } = I.list(3);
  assert.deepEqual(invites.map((x) => [x.from, x.code, x.count]), [["@p1", "GOLF", 1]]);
  assert.deepEqual(Object.keys(invites[0]).sort(), ["by", "code", "count", "exp", "from", "game", "id", "label", "max"]);
  assert.equal(rung.length, 1);
  assert.equal(rung[0].href, "/golf?party=GOLF");
  assert.equal(rung[0].actor, 1);
  // nobody else sees it, and only they can answer it
  assert.equal(I.list(2).invites.length, 0);
  assert.throws(() => I.answer(2, invite.id, true), (e) => e.status === 404);
  assert.deepEqual(I.answer(3, invite.id, true), { ok: true, href: "/golf?party=GOLF" });
  assert.equal(I.list(3).invites.length, 0);
  s.close();
});

test("an invite goes when the party starts or fills, when they're in it, or after a while, and its 🔔 line with it", async () => {
  const { I, parties, cleared, clock, s } = setup();
  parties.set("SOCR", { game: "sports", label: "Send Soccer", page: "/soccer", accounts: [1], count: 1, max: 22, open: true });
  const a = (await I.send(1, "SOCR", 3)).invite;
  const b = (await I.send(1, "GOLF", 4)).invite;
  const c = (await I.send(1, "GOLF", 5)).invite;
  parties.get("SOCR").open = false; // the match started
  assert.equal(I.list(3).invites.length, 0);
  assert.deepEqual(cleared.at(-1), { to: 3, src: `invite:${a.id}` });
  parties.get("GOLF").accounts.push(4); // they joined
  assert.equal(I.list(4).invites.length, 0);
  assert.equal(I.list(5).invites.length, 1);
  clock.advance(INVITES.ttlMs + 1);
  assert.equal(I.list(5).invites.length, 0);
  assert.deepEqual(cleared.map((x) => x.src).sort(), [a, b, c].map((x) => `invite:${x.id}`).sort());
  // a Join that comes too late is told so
  const d = (await I.send(1, "GOLF", 6)).invite;
  parties.get("GOLF").open = false;
  assert.throws(() => I.answer(6, d.id, true), (e) => e.status === 404 || e.status === 409);
  s.close();
});

test("sending is rate-limited per sender and per player invited, and the same player into the same party waits", async () => {
  const { I, parties, clock, s } = setup();
  await I.send(1, "GOLF", 3);
  await rejects(I.send(1, "GOLF", 3), 429, /just invited them/);
  for (let to = 10; to < 10 + INVITES.perMin - 2; to++) await I.send(1, "GOLF", to); // (every try counts, the refused one too)
  await rejects(I.send(1, "GOLF", 99), 429, /lot of invites/);
  clock.advance(61_000);
  // one player gets at most inMin a minute, from everyone together
  const senders = Array.from({ length: INVITES.inMin + 1 }, (_, i) => 100 + i);
  for (const [i, from] of senders.entries()) {
    parties.set(`P${"ABCDEFGHIJ"[i]}XX`, { game: "golf", label: "Send Golf", page: "/golf", accounts: [from], count: 1, max: 8, open: true });
    const go = I.send(from, `P${"ABCDEFGHIJ"[i]}XX`, 50);
    if (i < INVITES.inMin) await go;
    else await rejects(go, 429, /a lot of invites just now/);
  }
  assert.ok(I.list(50).invites.length <= INVITES.openMax);
  s.close();
});

test("Settings: invites from everyone, Frens only, or nobody; a muted player can't invite you", async () => {
  const { I, frens, mutes, clock, s } = setup();
  assert.equal(I.list(3).mode, "everyone");
  I.setMode(3, "frens");
  await rejects(I.send(1, "GOLF", 3), 403, /Frens only/);
  frens.add("1~3");
  await I.send(1, "GOLF", 3);
  I.setMode(3, "off");
  assert.equal(I.list(3).invites.length, 0); // turning them off clears what's waiting
  clock.advance(INVITES.pairMs + 1);
  await rejects(I.send(1, "GOLF", 3), 403, /aren't taking party invites/);
  assert.throws(() => I.setMode(3, "sometimes"), (e) => e.status === 400);
  I.setMode(4, "everyone");
  mutes.add("4>1"); // 4 muted 1 in the 🔔
  await rejects(I.send(1, "GOLF", 4), 403, /aren't taking party invites/);
  s.close();
});

test("the picker: Frens on a page first, then those who take anyone's invites; a handle is looked up; members only", async () => {
  const { I, frens, mutes, s } = setup();
  for (const a of [2, 3, 4, 5, 6]) I.list(a); // their pages asked: on a page now
  frens.add("1~2");
  I.setMode(4, "frens"); // not a Fren of 1: not listed
  I.setMode(5, "off");
  mutes.add("6>1");
  const p = await I.people(1, "GOLF", "@p3");
  assert.deepEqual(p.frens.map((x) => x.account), [2]);
  assert.deepEqual(p.online.map((x) => x.account), [3]);
  assert.equal(p.found.account, 3);
  assert.equal(p.found.name, "@p3");
  assert.equal((await I.people(1, "GOLF", "nobody")).found, null);
  await rejects(I.people(2, "GOLF"), 403, /party you're in/);
  s.close();
});

test("Send Golf's parties: golf.peek gives its Send IDs and whether it takes a joiner", async () => {
  const clock = clockAt();
  const s = store(clock);
  const golf = createGolf({ db: s.db, clock, caddies: [{ id: "sendy", name: "Sendy" }] });
  const peek = partyPeek({ golf });
  const { code } = golf.newGroup();
  golf.start({ account: 7, name: "@seven" }, { caddy: "sendy", group: code });
  const P = peek(code);
  assert.equal(P.game, "golf");
  assert.deepEqual(P.accounts, [7]);
  assert.equal(P.page, "/golf");
  assert.equal(P.open, true);
  assert.equal(peek("ZZZZ"), null);
  s.close();
});

test("Send Sports, Send Racing and the Colosseum: a started match or fight, or a full party, takes no joiner", () => {
  const pl = (account) => ({ account });
  const sports = { rooms: new Map([["SOCR", { sport: "soccer", size: 1, phase: "room", solo: false, members: [pl(1)] }]]) };
  const racing = { rooms: new Map([["RACE", { phase: "race", seats: new Map([[1, pl(2)], [2, pl(0)]]) }]]) };
  const colosseum = { rooms: new Map([["ARNA", { mode: Object.keys(MODES)[0], phase: "room", members: [pl(3)] }]]) };
  const peek = partyPeek({ sports, racing, colosseum });
  assert.deepEqual(peek("socr"), { game: "sports", label: "Send Soccer", page: "/soccer", accounts: [1], count: 1, max: 2, open: true, taking: true, locked: false });
  sports.rooms.get("SOCR").members.push(pl(4));
  assert.equal(peek("SOCR").open, false); // 1 a side: full
  sports.rooms.get("SOCR").members.pop();
  sports.rooms.get("SOCR").phase = "live";
  assert.equal(peek("SOCR").open, false);
  assert.deepEqual(peek("RACE").accounts, [2]); // a guest's seat counts, never shows
  assert.equal(peek("RACE").open, true); // racing seats a joiner mid-race
  // Send Skiing: its own page, and a race under way still seats a late start
  const skiPeek = partyPeek({ sports, racing, colosseum, skiing: { rooms: new Map([["SKIS", { phase: "race", seats: new Map([[1, pl(6)], [2, pl(0)]]) }]]) } });
  assert.deepEqual(["game", "label", "page", "accounts", "open"].map((k) => skiPeek("SKIS")[k]), ["skiing", "Send Skiing", "/skiing", [6], true]);
  assert.equal(peek("ARNA").page, "/colosseum");
  sports.rooms.set("HOOP", { sport: "hoops", size: 2, phase: "room", solo: false, members: [pl(5)] });
  assert.equal(peek("HOOP").page, "/basketball"); // a sport's page by its word
  colosseum.rooms.get("ARNA").phase = "live";
  assert.equal(peek("ARNA").open, false);
});

test("any party's code, typed anywhere: whose it is and its page, or why it can't be joined now", () => {
  const { I, parties, s } = setup();
  const room = (code, game, label, page, count, max, open) => parties.set(code, { game, label, page, accounts: [1], count, max, open });
  room("HOOP", "sports", "Send Hoops", "/basketball", 1, 2, true);
  room("RACE", "racing", "Send Racing", "/racing", 3, 8, true);
  room("ARNA", "colosseum", "the Send Colosseum", "/colosseum", 2, 2, false);
  room("SOCR", "sports", "Send Soccer", "/soccer", 4, 22, false);
  room("FULL", "racing", "Send Racing", "/racing", 8, 8, false);
  room("DONE", "golf", "Send Golf", "/golf", 3, 8, false);
  const at = (c) => {
    const w = I.where(c);
    return [w.game, w.href, w.open, w.why, w.watch];
  };
  assert.deepEqual(at("hoop"), ["sports", "/basketball?party=HOOP", true, null, false]);
  assert.deepEqual(at(" g-o lf "), ["golf", "/golf?party=GOLF", true, null, false]); // any case, spaces, dashes
  assert.deepEqual(at("https://sendy.gg/racing?party=race"), ["racing", "/racing?party=RACE", true, null, false]); // a pasted link
  assert.deepEqual(at("SOCR"), ["sports", "/soccer?party=SOCR", false, "started", false]);
  assert.deepEqual(at("DONE"), ["golf", "/golf?party=DONE", false, "finished", false]);
  assert.deepEqual(at("ARNA"), ["colosseum", "/colosseum?party=ARNA", false, "full", true]); // the stands
  assert.deepEqual(at("FULL"), ["racing", "/racing?party=FULL", false, "full", true]); // watching the race
  // six letters now (partycode.js); a four-letter code is only ever a Send Golf party from before, found or not
  room("HOOPER", "sports", "Send Hoops", "/basketball", 1, 2, true);
  assert.deepEqual(at("hoo-per"), ["sports", "/basketball?party=HOOPER", true, null, false]);
  assert.deepEqual(at("https://sendy.gg/basketball?party=hooper"), ["sports", "/basketball?party=HOOPER", true, null, false]);
  assert.throws(() => I.where("ABC"), (e) => e.status === 400 && /six letters, like ABCDEF/.test(e.message));
  assert.throws(() => I.where("ABCDE"), (e) => e.status === 400 && /six letters/.test(e.message));
  assert.throws(() => I.where("ZZZZ"), (e) => e.status === 404 && /six letters, like ABCDEF/.test(e.message));
  assert.throws(() => I.where("ZZZZZZ"), (e) => e.status === 404 && /No party has the code ZZZZZZ/.test(e.message));
  s.close();
});

test("looking a code up is a guess at it: wrong codes are counted once each (a Send ID by itself, guests by address), and past the count the answer is \"wait\", right code or wrong", async () => {
  const { I, clock, s } = setup();
  const m = { invites: I, codeMisses: createCodeMisses({ clock }), limit: () => true };
  const where = async (who, ip, code) => {
    const res = { status: 0, body: null, writeHead(st) { this.status = st; }, setHeader() {}, end(t) { this.body = JSON.parse(t); } };
    await invitesRoute(m, { method: "GET", headers: {}, socket: { remoteAddress: ip } }, res, new URL(`http://x/api/rh/meta/invites/where?code=${code}`), who);
    return res.body;
  };
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const wrong = (i) => "QZQ" + L[Math.floor(i / 24) % 24] + L[i % 24] + "Z"; // (each one different: the same wrong code again is no new miss)
  assert.equal((await where({ account: 7 }, "198.51.100.1", "GOLF")).game, "golf");
  // the same wrong code looked up again and again (a page asks as it is typed, then on Join) is one miss
  for (let i = 0; i < 30; i++) await assert.rejects(where({ account: 7 }, "198.51.100.1", wrong(0)), (e) => e.status === 404);
  assert.equal((await where({ account: 7 }, "198.51.100.1", "GOLF")).game, "golf", "thirty looks at one wrong code: still one miss");
  // ten different wrong codes: then nothing more is said about any code for ten minutes
  for (let i = 1; i < 10; i++) await assert.rejects(where({ account: 7 }, "198.51.100.1", wrong(i)), (e) => e.status === 404, `miss ${i + 1}`);
  await assert.rejects(where({ account: 7 }, "198.51.100.1", "GOLF"), (e) => e.status === 429 && e.message === CODE_MISSES_TEXT);
  await assert.rejects(where({ account: 7 }, "198.51.100.1", wrong(11)), (e) => e.status === 429);
  // another Send ID at that address, and a guest there, are not slowed; a bad shape (not a code at all) is never a miss
  assert.equal((await where({ account: 8 }, "198.51.100.1", "GOLF")).game, "golf");
  assert.equal((await where({ account: 0 }, "198.51.100.1", "GOLF")).game, "golf");
  for (let i = 0; i < 50; i++) await assert.rejects(where({ account: 8 }, "198.51.100.1", "AB"), (e) => e.status === 400);
  assert.equal((await where({ account: 8 }, "198.51.100.1", "GOLF")).game, "golf");
  // guests: forty wrong codes from one address, then that address's guests wait; another address's don't
  for (let i = 0; i < 40; i++) await assert.rejects(where({ account: 0 }, "198.51.100.2", wrong(i)), (e) => e.status === 404);
  await assert.rejects(where({ account: 0 }, "198.51.100.2", "GOLF"), (e) => e.status === 429);
  assert.equal((await where({ account: 0 }, "198.51.100.3", "GOLF")).game, "golf");
  clock.advance(10 * 60_000 + 1);
  assert.equal((await where({ account: 7 }, "198.51.100.1", "GOLF")).game, "golf", "ten minutes on, the count has ended");
  s.close();
});

test("a locked party (its host's { op: \"lock\" }): the code says so, nobody is invited or let in by an invite, and its invites wait for the unlock", async () => {
  const { I, parties, clock, s } = setup();
  const P = { game: "sports", label: "Send Hoops", page: "/basketball", accounts: [1], count: 1, max: 4, open: true };
  parties.set("HOOPER", P);
  const { invite } = await I.send(1, "HOOPER", 3);
  // the host locks it: partyPeek gives open false, locked true, taking true (it would take a joiner unlocked)
  Object.assign(P, { open: false, locked: true, taking: true });
  const w = I.where("hooper");
  assert.deepEqual([w.open, w.why, w.locked, w.watch], [false, "locked", true, false]);
  await rejects(I.send(1, "HOOPER", 4), 409, /locked/);
  assert.throws(() => I.answer(3, invite.id, true), (e) => e.status === 409 && e.message === PARTY_LOCKED && e.extra?.locked === true);
  clock.advance(INVITES.sweepMs + 1);
  assert.equal(I.list(3).invites.length, 1, "the invite waits while the party is locked");
  // unlocked: the same invite works
  Object.assign(P, { open: true, locked: false });
  assert.deepEqual(I.answer(3, invite.id, true), { ok: true, href: "/basketball?party=HOOPER" });
  // partyPeek reads each server's room: a locked one is not open, whatever its game; a watcher's way in is shut too
  const pl = (account) => ({ account });
  const sports = { rooms: new Map([["SOCCER", { sport: "soccer", size: 3, phase: "room", solo: false, members: [pl(1)], locked: true }]]) };
  const racing = { rooms: new Map([["RACERS", { phase: "room", seats: new Map([[1, pl(2)]]), locked: true }]]) };
  const colosseum = { rooms: new Map([["ARENAS", { mode: Object.keys(MODES)[0], phase: "live", members: [pl(3), pl(4)], locked: true }]]) };
  const golf = { peek: (c) => (c === "GOLFER" ? { accounts: [5], count: 1, max: 8, open: true, locked: true } : null) };
  const peek = partyPeek({ golf, sports, racing, colosseum });
  for (const c of ["SOCCER", "RACERS", "ARENAS", "GOLFER"]) assert.deepEqual([peek(c).open, peek(c).locked], [false, true], c);
  assert.equal(peek("SOCCER").taking, true);
  const I2 = createInvites({ db: s.db, peek, limit: rateLimiter(clock), clock });
  assert.deepEqual([I2.where("ARENAS").why, I2.where("ARENAS").watch], ["locked", false], "no seat in the stands of a locked fight");
  assert.deepEqual([I2.where("RACERS").why, I2.where("RACERS").watch], ["locked", false]);
  sports.rooms.get("SOCCER").locked = false;
  assert.deepEqual([peek("SOCCER").open, peek("SOCCER").locked], [true, false]);
  s.close();
});
