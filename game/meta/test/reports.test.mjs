// Chat reports (meta/reports.mjs): a signed-in player reports another on the world or the realm socket (or with
// /report in chat); the reported player's last chat lines go with it; the owner and moderators read it; 30 days.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REPORTS, REPORT_WHYS, createReports, reportsRoute } from "../reports.mjs";
import { createWorld } from "../world.mjs";
import { createRealm } from "../realm.mjs";
import { STEMS } from "../words.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const refused = (status, re) => (e) => e.status === status && re.test(e.message);

test("reports: who may report whom, five an hour, the same pair within an hour is one report, and the lines that go with it", () => {
  const clock = clockAt(), s = store(clock), logs = [];
  try {
    const R = createReports({ db: s.db, clock, log: (m) => logs.push(m) });
    assert.deepEqual(REPORTS, { perHour: 5, triesPerHour: 30, mergeMs: HOUR, lines: 10, linesMs: 600_000, keepDays: 30, listMax: 200 });
    assert.deepEqual(REPORT_WHYS, ["abuse", "spam", "cheat", "other"]);
    // signed-in players only; a real target; never yourself; a listed reason
    assert.throws(() => R.report({ reporter: 0, reported: 8, why: "abuse" }), refused(401, /^Sign in with SendRH\.com to report a player\.$/));
    assert.throws(() => R.report({ reporter: 7, reported: 0, why: "abuse" }), refused(400, /signed-in player/));
    assert.throws(() => R.report({ reporter: 7, reported: 7, why: "abuse" }), refused(400, /yourself/));
    for (const why of ["rude", "", undefined, null, 3, "ABUSE"]) assert.throws(() => R.report({ reporter: 7, reported: 8, why }), refused(400, /abuse, spam, cheat, other/));
    assert.equal(R.list().length, 0);
    // the reported player's last ten lines of the last ten minutes go with it (nobody else's, nothing older)
    R.heard(8, "an old line");
    clock.advance(11 * 60_000);
    for (let i = 1; i <= 12; i++) R.heard(8, `line ${i}`), clock.advance(1000);
    R.heard(9, "someone else's");
    R.heard(0, "a guest's is never kept");
    const first = R.report({ reporter: 7, reported: 8, why: "abuse" });
    assert.deepEqual([first.ok, first.merged], [true, false]);
    const [r] = R.list();
    assert.deepEqual([r.reporter, r.reported, r.why, r.n, r.doneAt], [7, 8, "abuse", 1, null]);
    assert.deepEqual(r.lines.map((l) => l.text), Array.from({ length: 10 }, (_, i) => `line ${i + 3}`));
    assert.ok(r.lines.every((l) => l.at > 0));
    // on disk the lines are sealed (never the words), the rest plain
    const row = s.db.prepare("SELECT * FROM chat_reports").get();
    assert.doesNotMatch(row.lines, /line \d/);
    assert.deepEqual([row.reporter, row.reported, row.why], [7, 8, "abuse"]);
    assert.ok(logs.some((l) => /#7 reported Send ID #8 \(abuse\)/.test(l)) && !logs.some((l) => /line \d/.test(l)), "the log says who and why, never the lines");
    // the same reporter and target inside the hour: one report, its count up and its lines brought up to date
    clock.advance(5 * 60_000);
    R.heard(8, "a newer line");
    const again = R.report({ reporter: 7, reported: 8, why: "spam" });
    assert.deepEqual([again.merged, again.id], [true, first.id]);
    assert.deepEqual([R.list().length, R.list()[0].n, R.list()[0].why, R.list()[0].lines.at(-1).text], [1, 2, "spam", "a newer line"]);
    // five new reports an hour per Send ID (a merge is none of them); another reporter isn't slowed
    for (const t of [9, 10, 11, 12]) assert.equal(R.report({ reporter: 7, reported: t, why: "other" }).merged, false);
    assert.throws(() => R.report({ reporter: 7, reported: 13, why: "cheat" }), refused(429, /enough reports for now/));
    assert.equal(R.report({ reporter: 7, reported: 8, why: "abuse" }).merged, true, "the one already sent still merges");
    assert.equal(R.report({ reporter: 6, reported: 13, why: "cheat" }).merged, false);
    assert.equal(R.openCount(), 6);
    // even merges stop somewhere (thirty tries an hour): each one is a write
    for (let i = 0; i < 40; i++) {
      try {
        R.report({ reporter: 5, reported: 8, why: "spam" });
      } catch (e) {
        assert.equal(e.status, 429);
        assert.equal(i, 30, "the 31st try");
        break;
      }
    }
    // an hour on: the reporter may report again, and the same pair is a new report
    clock.advance(HOUR + 1);
    assert.equal(R.report({ reporter: 7, reported: 8, why: "abuse" }).merged, false);
    // closed by a moderator: off the open list, kept (with who closed it) until its thirty days are up
    assert.equal(R.done(first.id, 99), true);
    assert.equal(R.done(first.id, 99), false);
    assert.equal(R.list().some((x) => x.id === first.id), false);
    assert.deepEqual(R.list({ all: true }).find((x) => x.id === first.id).doneBy, 99);
    // thirty days: gone
    const n = R.list({ all: true }).length;
    clock.advance(29 * DAY);
    assert.equal(R.prune(), 0);
    clock.advance(DAY + 2 * HOUR);
    assert.equal(R.prune(), n);
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM chat_reports").get().n, 0);
  } finally {
    s.close();
  }
});

test("reports on the world socket: { t: \"report\", id, why } → { t: \"reported\" }, signed-in only; /report #ID in chat; chat lines are filtered and a guest is told to sign up", async () => {
  const clock = clockAt(), s = store(clock);
  const R = createReports({ db: s.db, clock });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, reports: R });
  const join = async (account) => {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0 });
    return { ws, pl };
  };
  try {
    const a = await join(7), b = await join(8), g = await join(0);
    // a guest can't chat (told how) and can't report
    g.ws.msg({ t: "chat", text: "hello" });
    assert.deepEqual([g.ws.last("err").code, g.ws.last("err").msg], ["guest", "Sign in with SendRH.com to chat."]);
    g.ws.msg({ t: "report", id: b.pl.id, why: "abuse" });
    assert.deepEqual([g.ws.last("err").code, g.ws.last("err").msg], ["guest", "Sign in with SendRH.com to report a player."]);
    // chat goes out with listed words masked (the line still sends), and is what a report carries
    clock.advance(2000);
    b.ws.msg({ t: "chat", text: `you ${STEMS[0].toUpperCase()} noob` });
    assert.equal(a.ws.last("chat").text, "you ••• noob");
    clock.advance(2000);
    b.ws.msg({ t: "chat", text: "gg class of 2026" });
    assert.equal(a.ws.last("chat").text, "gg class of 2026", "an ordinary word that contains one is untouched");
    a.ws.msg({ t: "report", id: b.pl.id, why: "abuse" });
    assert.deepEqual(a.ws.last("reported"), { t: "reported", id: b.pl.id, merged: false });
    assert.equal(b.ws.of("reported").length, 0, "the reported player is told nothing");
    const [r] = R.list();
    assert.deepEqual([r.reporter, r.reported, r.why, r.lines.map((l) => l.text)], [7, 8, "abuse", ["you ••• noob", "gg class of 2026"]]);
    // again: merged; a bad reason, a guest's or nobody's id, yourself: an error line, no report
    a.ws.msg({ t: "report", id: b.pl.id, why: "spam" });
    assert.equal(a.ws.last("reported").merged, true);
    for (const m of [{ id: b.pl.id, why: "because" }, { id: g.pl.id, why: "abuse" }, { id: 999999, why: "abuse" }, { id: a.pl.id, why: "abuse" }, { id: "x", why: "abuse" }, {}]) {
      const n = a.ws.of("err").length;
      a.ws.msg({ t: "report", ...m });
      assert.equal(a.ws.of("err").length, n + 1, JSON.stringify(m));
      assert.equal(a.ws.last("err").code, "report");
    }
    assert.equal(R.list().length, 1);
    // someone who has left can still be reported by the socket id their lines carried
    b.ws.close(1000, "");
    clock.advance(HOUR + 1);
    a.ws.msg({ t: "report", id: b.pl.id, why: "cheat" });
    assert.equal(a.ws.last("reported").merged, false);
    // /report #<Send ID> [why] in chat, beside /ignore
    const c = await join(9);
    c.ws.msg({ t: "chat", text: "/report #8 spam" });
    assert.match(c.ws.last("chat").text, /^Reported Send ID #8 to the moderators/);
    assert.equal(c.ws.last("chat").sys, true);
    assert.deepEqual([R.list()[0].reporter, R.list()[0].reported, R.list()[0].why], [9, 8, "spam"]);
    c.ws.msg({ t: "chat", text: "/report" });
    assert.match(c.ws.last("err").msg, /^Use \/report <Send ID> \[abuse \| spam \| cheat \| other\]/);
    c.ws.msg({ t: "chat", text: "/report #9" });
    assert.match(c.ws.last("err").msg, /yourself/);
    c.ws.msg({ t: "chat", text: "/report #10" });
    assert.equal(R.list()[0].why, "abuse", "no reason given: abuse");
    // nothing is done to anyone by itself
    assert.equal(s.progress.mutedUntil(8), 0);
  } finally {
    world.stop();
    s.close();
  }
});

test("reports on the realm socket: { e: \"report\", p: { id, why } } → { e: \"reported\" } to the reporter only, with the realm chat's lines", async () => {
  const clock = clockAt(), s = store(clock);
  const R = createReports({ db: s.db, clock });
  const chain = { view: async () => 0n, write: async () => "0x" };
  const realm = createRealm({ db: s.db, chain, sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, catalogue: JSON.parse(readFileSync(new URL("../../public/meta/realm-catalogue.json", import.meta.url), "utf8")), reports: R, clock });
  const join = async (account) => {
    const ws = fakeSocket();
    await realm.connect(ws, reqAs(account), new URL("http://x/api/rh/realm?room=city"));
    const say = (e, p) => ws.emit("message", Buffer.from(JSON.stringify({ e, p })), false);
    return { ws, say, id: ws.sent.find((m) => m.e === "hello").id, of: (e) => ws.sent.filter((m) => m.e === e) };
  };
  try {
    const a = await join(7), b = await join(8);
    clock.advance(2000);
    b.say("chat", { msg: `what a ${STEMS[0]}ing mess` });
    assert.equal(a.of("chat").at(-1).p.msg, "what a ••• mess", "the realm's chat is filtered like the world's");
    clock.advance(2000);
    a.say("report", { id: b.id, why: "abuse" });
    assert.deepEqual(a.of("reported").at(-1), { e: "reported", id: b.id, merged: false });
    assert.equal(b.of("reported").length + b.of("report").length, 0, "nobody else hears of it");
    assert.deepEqual([R.list()[0].reporter, R.list()[0].reported, R.list()[0].lines.map((l) => l.text)], [7, 8, ["what a ••• mess"]]);
    clock.advance(2000);
    a.say("report", { id: 424242, why: "abuse" });
    assert.equal(a.of("err").at(-1).code, "report");
    clock.advance(2000);
    a.say("report", { id: b.id, why: "nope" });
    assert.match(a.of("err").at(-1).msg, /abuse, spam, cheat, other/);
    assert.equal(R.list().length, 1);
  } finally {
    s.close();
  }
});

test("reports' review: only the owner and moderators read the list or close one; anyone else is told nothing; the route is listed", async () => {
  const clock = clockAt(), s = store(clock);
  try {
    const R = createReports({ db: s.db, clock });
    R.heard(8, "one line");
    const { id } = R.report({ reporter: 7, reported: 8, why: "spam" });
    const m = { reports: R, limit: () => true, progress: s.progress, facts: { name: async (a) => `@player${a}`, isOwnerSession: async (_s, a) => a === 1, isModerator: async (_s, a) => a === 2 }, log: () => {} };
    const call = async (method, path, account) => {
      const res = { status: 0, body: null, writeHead(st) { this.status = st; }, setHeader() {}, end(t) { this.body = JSON.parse(t); } };
      const handled = await reportsRoute(m, { method, headers: {} }, res, new URL(`http://x${path}`), { account, s: { account } });
      return { handled, status: res.status, body: res.body };
    };
    assert.equal((await call("GET", "/api/rh/meta/other", 1)).handled, false);
    for (const account of [0, 7, 8]) assert.deepEqual((await call("GET", "/api/rh/meta/reports", account)).body, { allowed: false }, `Send ID ${account} sees nothing`);
    for (const account of [1, 2]) {
      const { body } = await call("GET", "/api/rh/meta/reports", account);
      assert.equal(body.allowed, true);
      assert.deepEqual([body.keepDays, body.reports.length], [30, 1]);
      assert.deepEqual([body.reports[0].reporterName, body.reports[0].reportedName, body.reports[0].why, body.reports[0].lines[0].text, body.reports[0].mutedUntil], ["@player7", "@player8", "spam", "one line", 0]);
    }
    await assert.rejects(call("POST", `/api/rh/meta/reports/${id}`, 7), refused(403, /owner and moderators/));
    await assert.rejects(call("POST", `/api/rh/meta/reports/${id}`, 0), refused(403, /owner and moderators/));
    await assert.rejects(call("POST", "/api/rh/meta/reports/999", 2), refused(404, /no open report/));
    await assert.rejects(call("PUT", "/api/rh/meta/reports", 2), (e) => e.status === 405);
    assert.deepEqual((await call("POST", `/api/rh/meta/reports/${id}`, 2)).body, { ok: true });
    assert.equal((await call("GET", "/api/rh/meta/reports", 1)).body.reports.length, 0);
    assert.equal((await call("GET", "/api/rh/meta/reports?all=1", 1)).body.reports[0].doneBy, 2);
    // wired: the route in routes.mjs, the sealed column in the keyring's list, the table in PRIVACY.md
    const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
    assert.match(read("meta/routes.mjs"), /reportsRoute\(m, req, res, url, who\)/);
    assert.match(read("sendrh/atrest.mjs"), /\["chat_reports", "lines"\]/);
    assert.match(read("PRIVACY.md"), /`chat_reports`[^\n]*30 days/);
    assert.match(read("meta/index.mjs"), /createReports\(\{ db, clock, log/);
  } finally {
    s.close();
  }
});
