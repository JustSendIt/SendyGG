// The owner's log of limits that turn visitors away (sendrh/util.mjs refusalTally): one line a minute per limit at
// most, which limit and how many, never who; nothing kept.
import assert from "node:assert/strict";
import test from "node:test";
import { LIMIT, MIN, refusalTally } from "../../sendrh/util.mjs";

test("refusal log: one line a minute per limit, with its count; a quiet limit writes nothing; nothing is kept", () => {
  let t = 1_000_000;
  const lines = [];
  const T = refusalTally({ log: (l) => lines.push(l), clock: () => t });
  for (let i = 0; i < 14; i++) T.note(LIMIT.practiceBusy), (t += 1000);
  T.note(LIMIT.worldGuests);
  T.flush();
  assert.deepEqual(lines, [], "not before the minute is up");
  assert.equal(T.open(), 2);
  t += 46_000; // a minute since the first of the practice chain's
  T.flush();
  assert.deepEqual(lines, [`limit reached: ${LIMIT.practiceBusy}: 14 refusals in the last minute`]);
  t += 14_000;
  T.flush();
  assert.deepEqual(lines.slice(1), [`limit reached: ${LIMIT.worldGuests}: 1 refusal in the last minute`]);
  assert.equal(T.open(), 0, "the counts are gone with their lines");
  // a flood: ten thousand refusals in one minute are still one line
  for (let i = 0; i < 10_000; i++) T.note(LIMIT.artifacts);
  t += MIN;
  T.flush();
  assert.deepEqual(lines.slice(2), [`limit reached: ${LIMIT.artifacts}: 10000 refusals in the last minute`]);
  // a minute with none: no line
  t += 10 * MIN;
  T.flush();
  assert.equal(lines.length, 3);
  // a log that throws never reaches the code that refused
  const bad = refusalTally({ log: () => { throw new Error("disk full"); }, clock: () => t });
  bad.note(LIMIT.movesDay);
  bad.flush({ all: true });
  assert.equal(bad.open(), 0);
});

test("refusal log: a limit's name is fixed words (no address, no number of anyone's): the line can't say who", () => {
  const names = Object.values(LIMIT);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.length >= 10);
  for (const n of names) assert.match(n, /^[A-Za-z' ,]+$/, n);
  // the timer writes the line by itself a minute on (and never holds the process open)
  const lines = [];
  const T = refusalTally({ log: (l) => lines.push(l), everyMs: 20 });
  T.note(LIMIT.realmGuests);
  T.note(LIMIT.realmGuests);
  return new Promise((done) => setTimeout(done, 80)).then(() => {
    assert.deepEqual(lines, [`limit reached: ${LIMIT.realmGuests}: 2 refusals in the last minute`]);
    assert.equal(T.open(), 0);
  });
});
