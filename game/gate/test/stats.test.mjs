/**
 * The site's numbers (gate/stats.mjs) for the HUD's 🚀 pill: the daily lines rebuilt from the accounts' own times,
 * Cloudflare's page views kept across restarts, "—" (null) without a working token, and the Send IDs read from the chain.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Interface } from "ethers";
import { readConfig } from "../config.mjs";
import { createVisitors } from "../visitors.mjs";
import { cloudflareViews, createSiteStats, easternDay, sendIdTimes, seriesOf } from "../stats.mjs";

const at = (iso) => Date.parse(iso);
const tmpFile = () => path.join(mkdtempSync(path.join(os.tmpdir(), "gate-stats-")), "site-stats.json");

test("stats: days are Eastern dates", () => {
  assert.equal(easternDay(at("2026-12-01T03:00:00Z")), "2026-11-30", "10 PM EST is still the day before");
  assert.equal(easternDay(at("2026-12-01T05:00:00Z")), "2026-12-01");
});

test("stats: the daily lines come from when each account was made, took its Send ID and was verified", () => {
  const people = [
    { created: at("2026-11-28T17:00:00Z"), joined: at("2026-11-29T17:00:00Z"), linked: at("2026-11-30T17:00:00Z") },
    { created: at("2026-11-29T17:00:00Z"), joined: null, linked: null },
    { created: at("2026-11-30T17:00:00Z"), joined: at("2026-11-30T18:00:00Z"), linked: null },
  ];
  const s = seriesOf({ people, cfDays: { "2026-11-27": 10, "2026-11-29": 5 }, today: "2026-12-01" });
  assert.deepEqual(
    s.map((r) => [r.d, r.views, r.day, r.guests, r.signedUp, r.verified]),
    [
      ["2026-11-27", 10, 10, 0, 0, 0],
      ["2026-11-28", 10, 0, 1, 0, 0],
      ["2026-11-29", 15, 5, 1, 1, 0], // the first took a Send ID: a guest no more
      ["2026-11-30", 15, 0, 1, 2, 1],
      ["2026-12-01", 15, 0, 1, 2, 1], // today, with nothing new
    ],
  );
  assert.deepEqual(seriesOf({ today: "2026-12-01" }), [{ d: "2026-12-01", views: 0, day: 0, guests: 0, signedUp: 0, verified: 0 }], "nobody yet: today alone");
});

test("stats: Cloudflare's page views, kept in a 0600 file so the lifetime count outlives a restart and Cloudflare's retention", async () => {
  const file = tmpFile();
  let clock = at("2026-12-01T17:00:00Z");
  let answer = { days: { "2026-11-30": 40, "2026-12-01": 7 }, day: 30 };
  let asked = 0;
  const views = async () => (asked++, answer);
  const people = async () => [{ created: at("2026-11-30T17:00:00Z"), joined: null, linked: null }];
  const a = createSiteStats({ file: () => file, online: () => 3, people, views, clock: () => clock });
  const r = await a.read();
  assert.equal(r.online, 3);
  assert.equal(r.views, 47);
  assert.equal(r.views24h, 30);
  assert.deepEqual([r.guests, r.signedUp, r.verified], [1, 0, 0]);
  assert.deepEqual(r.history.map((x) => x.d), ["2026-11-30", "2026-12-01"]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  await a.read();
  assert.equal(asked, 1, "Cloudflare is asked at most every 10 minutes");

  // a new server; Cloudflare no longer has the oldest day: it is still counted
  clock += 3600_000;
  answer = { days: { "2026-12-01": 9 }, day: 12 };
  const b = createSiteStats({ file: () => file, online: () => 0, people, views, clock: () => clock });
  const r2 = await b.read();
  assert.equal(r2.views, 49);
  assert.equal(r2.views24h, 12);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).cf, { "2026-11-30": 40, "2026-12-01": 9 });
});

test("stats: no token, or one Cloudflare refuses, shows the page views as — (null) and keeps the rest", async () => {
  const none = createSiteStats({ file: tmpFile, views: cloudflareViews({ token: "" }) });
  const r = await none.read();
  assert.equal(r.views, null);
  assert.equal(r.views24h, null);
  assert.equal(none.viewsProblem(), "no Cloudflare token");

  const logged = [];
  const refused = async () => ({ ok: false, status: 200, json: async () => ({ data: null, errors: [{ message: "Authentication error" }] }) });
  const bad = createSiteStats({ file: tmpFile, views: cloudflareViews({ token: "x".repeat(40), fetch: refused }), people: async () => [{ created: Date.now(), joined: null, linked: null }], log: (m) => logged.push(m) });
  const r2 = await bad.read();
  assert.equal(r2.views, null);
  assert.equal(r2.guests, 1);
  assert.match(bad.viewsProblem(), /Authentication error/);
  assert.ok(!logged.join(" ").includes("x".repeat(40)), "the token is never logged");
});

test("stats: cloudflareViews counts only people's page views, by day for four weeks and for the past 24 hours", async () => {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const span = (Date.parse(body.variables.to) - Date.parse(body.variables.from)) / 86_400_000;
    // the four weeks' counts are sampled; the past week, asked on its own, is exact and wins
    const g = !body.query.includes("dimensions{date}")
      ? [{ count: 10 }]
      : span > 8
        ? [{ dimensions: { date: "2026-11-10" }, count: 50 }, { dimensions: { date: "2026-11-30" }, count: 100 }]
        : [{ dimensions: { date: "2026-11-30" }, count: 93 }, { dimensions: { date: "2026-12-01" }, count: 20 }];
    return { ok: true, status: 200, json: async () => ({ data: { viewer: { zones: [{ g }] } } }) };
  };
  const v = await cloudflareViews({ token: "tok_123456789012345678901", zone: "zone1", fetch, clock: () => at("2026-12-01T17:00:00Z") })();
  assert.deepEqual(v, { days: { "2026-11-10": 50, "2026-11-30": 93, "2026-12-01": 20 }, day: 10 });
  assert.equal(calls.length, 3);
  for (const c of calls) {
    assert.equal(c.url, "https://api.cloudflare.com/client/v4/graphql");
    assert.equal(c.init.headers.authorization, "Bearer tok_123456789012345678901");
    assert.equal(c.body.variables.zone, "zone1");
    assert.equal(c.body.variables.to, "2026-12-01T17:00:00Z");
    // never our own checks (route-sweep's fetches, headless playtests, the Claude app's pane), crawlers or a scanner's misses
    for (const part of ['"ChromeHeadless","Unknown"', '"% Claude/%"', '"%bot%"', '"%Bot%"', "edgeResponseStatus_in:[200,304]", 'edgeResponseContentTypeName:"html"', 'requestSource:"eyeball"'])
      assert.ok(c.body.query.includes(part), `${part} in every query`);
  }
  // the day lists start at midnight, so their first day is whole (a part of it would be kept as the day's count)
  assert.deepEqual(calls.map((c) => c.body.variables.from).sort(), ["2026-11-03T00:00:00Z", "2026-11-24T00:00:00Z", "2026-11-30T17:00:00Z"], "four weeks, one week, the past 24 hours");
});

test("stats: sendIdTimes reads each practice account's Send ID and when it was made, remembering the ones found", async () => {
  const I = new Interface([
    "function rhAccountOf(address wallet) view returns (uint256)",
    "function rhAccount(uint256 id) view returns (tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn))",
  ]);
  const A = "0x00000000000000000000000000000000000000a1", B = "0x00000000000000000000000000000000000000b2";
  const ids = { [A]: 7n, [B]: 0n };
  let calls = 0;
  const rpc = async (method, [{ data }]) => {
    calls++;
    const tx = I.parseTransaction({ data });
    if (tx.name === "rhAccountOf") return I.encodeFunctionResult("rhAccountOf", [ids[tx.args[0].toLowerCase()]]);
    const z = "0x" + "0".repeat(40);
    return I.encodeFunctionResult("rhAccount", [[tx.args[0], 1, 1764600000n, 0, "seven", A, [A], [1764600000n], 0n, false, z, "0x" + "0".repeat(64), 0, 0n, false, true]]);
  };
  const read = sendIdTimes({ rpc, diamond: async () => "0x00000000000000000000000000000000000000dd" });
  const m = await read([A, B]);
  assert.equal(m.get(A), 1764600000 * 1000);
  assert.equal(m.has(B), false);
  const before = calls;
  await read([A, B]);
  assert.equal(calls - before, 1, "only the account without a Send ID is asked again");
});

test("stats: visitors.people() lists every practice account with when it was made", () => {
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" });
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "gate-stats-v-")), "visitors");
  const chain = { world: async () => ({}), rpc: async () => "0x", fund: async () => {}, send: async () => "0x" + "11".repeat(32) };
  const vs = createVisitors({ dir, cfg, chain, clock: () => at("2026-12-01T17:00:00Z") });
  const a = vs.create("203.0.113.9").visitor;
  const b = vs.create("203.0.113.10").visitor;
  const list = vs.people();
  assert.deepEqual(list.map((p) => p.address).sort(), [a.address, b.address].map((x) => x.toLowerCase()).sort());
  assert.ok(list.every((p) => p.createdAt === at("2026-12-01T17:00:00Z") && p.linkedAt === null));
  vs.close?.();
});
