/**
 * The world refresh notice's settings (gate/config.mjs refreshOf, refreshNotice): off by default, an ISO date or a
 * date and time with its zone, the notice's window, and a short note.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig, refreshNotice, refreshOf } from "../config.mjs";

const DAY = 86_400_000;

test("refresh: off unless PRACTICE_REFRESH_AT is set; dates are ISO, with a zone when they have a time", () => {
  assert.equal(readConfig({}).refresh, null);
  assert.equal(readConfig({ PRACTICE_REFRESH_AT: "" }).refresh, null);
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28" }).at, Date.UTC(2027, 0, 28));
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28T16:00Z" }).at, Date.UTC(2027, 0, 28, 16));
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28T09:00-07:00" }).at, Date.UTC(2027, 0, 28, 16));
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28T16:00:30.5+00:00" }).at, Date.UTC(2027, 0, 28, 16, 0, 30, 500));
  for (const bad of ["tomorrow", "2027-01-28T16:00", "28/01/2027", "2027-02-30", "2027-13-01", "2027-01-28 16:00Z", "1801152000000"]) {
    assert.throws(() => readConfig({ PRACTICE_REFRESH_AT: bad }), /PRACTICE_REFRESH_AT/, bad);
  }
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28" }).noticeMs, 7 * DAY, "a week's notice by default");
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28", PRACTICE_REFRESH_NOTICE_DAYS: "14" }).noticeMs, 14 * DAY);
  assert.throws(() => refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28", PRACTICE_REFRESH_NOTICE_DAYS: "0" }), /PRACTICE_REFRESH_NOTICE_DAYS/);
  assert.equal(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28", PRACTICE_REFRESH_NOTE: "  Season 2\n  on a fresh world  " }).note, "Season 2 on a fresh world");
  assert.throws(() => refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28", PRACTICE_REFRESH_NOTE: "x".repeat(161) }), /PRACTICE_REFRESH_NOTE/);
});

test("refresh: the notice shows from its first day until a day after the date", () => {
  const r = refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28T16:00Z", PRACTICE_REFRESH_NOTE: "Season 2." });
  const at = Date.UTC(2027, 0, 28, 16);
  assert.equal(refreshNotice(null, at), null);
  assert.equal(refreshNotice(r, at - 7 * DAY - 1), null, "not before a week ahead");
  assert.deepEqual(refreshNotice(r, at - 7 * DAY), { at, note: "Season 2." });
  assert.deepEqual(refreshNotice(r, at - 1), { at, note: "Season 2." });
  assert.deepEqual(refreshNotice(r, at + DAY - 1), { at, note: "Season 2." }, "due: still said while the owner does it");
  assert.equal(refreshNotice(r, at + DAY), null, "then it goes, even if the setting stays");
  assert.deepEqual(refreshNotice(refreshOf({ PRACTICE_REFRESH_AT: "2027-01-28T16:00Z" }), at), { at }, "no note, no note key");
});
