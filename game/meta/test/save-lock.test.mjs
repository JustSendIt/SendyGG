// save-lock.mjs: one server per save; a second one waits for the first to stop, then takes the save over
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { bootTime, holdSave, lockOf, releaseSave } from "../../save-lock.mjs";

const scratch = (t) => {
  const d = mkdtempSync(path.join(tmpdir(), "save-lock-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

test("a save nobody has is taken at once; a save not made yet is nobody's", async (t) => {
  const d = scratch(t);
  assert.equal(await holdSave(path.join(d, "missing")), false);
  assert.equal(await holdSave(d), true);
  assert.equal(readFileSync(lockOf(d), "utf8").trim().split(" ")[0], String(process.pid));
  assert.equal(await holdSave(d), true, "taking it again is a no-op");
  releaseSave(d);
  assert.equal(existsSync(lockOf(d)), false);
});

test("a live holder is waited for (said once); when it stops, the save is taken over", async (t) => {
  const d = scratch(t);
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  t.after(() => other.kill("SIGKILL"));
  writeFileSync(lockOf(d), `${other.pid}\n`);
  const waits = [];
  let took = false;
  const p = holdSave(d, { onWait: (pid) => waits.push(pid), every: 20 }).then((v) => (took = v));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(took, false, "still standing by");
  assert.deepEqual(waits, [other.pid]);
  releaseSave(d); // never another's lock
  assert.equal(readFileSync(lockOf(d), "utf8").trim().split(" ")[0], String(other.pid));
  other.kill("SIGTERM");
  await p;
  assert.equal(took, true);
  assert.equal(readFileSync(lockOf(d), "utf8").trim().split(" ")[0], String(process.pid));
  assert.deepEqual(waits, [other.pid], "said once");
});

test("a dead holder's lock (a crash), and an empty one left for minutes, are taken over; a fresh empty one is waited on", async (t) => {
  const d = scratch(t);
  writeFileSync(lockOf(d), "999999\n");
  assert.equal(await holdSave(d), true);
  releaseSave(d);
  writeFileSync(lockOf(d), "");
  const old = new Date(Date.now() - 60_000);
  utimesSync(lockOf(d), old, old);
  assert.equal(await holdSave(d), true);
  releaseSave(d);
  writeFileSync(lockOf(d), "");
  let took = false;
  holdSave(d, { every: 20 }).then((v) => (took = v));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(took, false, "a lock being written is someone's");
  rmSync(lockOf(d));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(took, true);
  releaseSave(d);
});

test("a lock from before this Mac last started is stale, even when its pid is alive now", async (t) => {
  const d = scratch(t);
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  t.after(() => other.kill("SIGKILL"));
  writeFileSync(lockOf(d), `${other.pid} ${bootTime() - 86_400}\n`); // (a day before this boot: the pid is someone else's now)
  assert.equal(await holdSave(d), true);
  assert.match(readFileSync(lockOf(d), "utf8"), new RegExp(`^${process.pid} ${bootTime()}\\n$`));
  // this boot's lock of a live holder is waited on
  releaseSave(d);
  writeFileSync(lockOf(d), `${other.pid} ${bootTime()}\n`);
  let took = false;
  holdSave(d, { every: 20 }).then((v) => (took = v));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(took, false);
  other.kill("SIGKILL");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(took, true);
});
