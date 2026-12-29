// The server asks again for a port macOS refuses it for a moment, and for nothing else (gate/listen.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { EventEmitter } from "node:events";
import { listenOn } from "../listen.mjs";

const refusal = (code) => Object.assign(new Error(`listen ${code}`), { code, syscall: "listen" });
/** A server that is refused with those codes, one a try, and then listens. */
const fake = (codes) => Object.assign(new EventEmitter(), { asked: 0, listen() {
  const code = codes[this.asked++];
  setImmediate(() => (code ? this.emit("error", refusal(code)) : this.emit("listening")));
} });

test("a port refused for a moment is asked for again, and the server starts once", async () => {
  const s = fake(["EPERM", "EPERM"]), said = [];
  let ready = 0;
  await new Promise((ok) => listenOn(s, 1, "127.0.0.1", () => (ready++, ok()), { every: 1, log: (t) => said.push(t) }));
  assert.equal(s.asked, 3);
  assert.equal(ready, 1);
  assert.equal(said.length, 1, "it says so once");
  assert.equal(s.listenerCount("error"), 0, "once it listens, its errors are the server's own again");
});

test("any other refusal, or one that lasts, ends the start", () => {
  const taken = Object.assign(new EventEmitter(), { listen() {} });
  listenOn(taken, 1, "127.0.0.1", () => {});
  assert.throws(() => taken.emit("error", refusal("EADDRINUSE")), /EADDRINUSE/);
  assert.throws(() => taken.emit("error", Object.assign(new Error("read EPERM"), { code: "EPERM", syscall: "read" })), /read EPERM/);
  const never = Object.assign(new EventEmitter(), { listen() {} });
  listenOn(never, 1, "127.0.0.1", () => {}, { every: 1, tries: 3 });
  for (let i = 0; i < 2; i++) never.emit("error", refusal("EPERM"));
  assert.throws(() => never.emit("error", refusal("EPERM")), /EPERM/);
});

test("a real server listens through it", async () => {
  const s = createServer((req, res) => res.end("here"));
  await new Promise((ok) => listenOn(s, 0, "127.0.0.1", ok));
  try {
    assert.equal(await (await fetch(`http://127.0.0.1:${s.address().port}/`)).text(), "here");
  } finally {
    await new Promise((ok) => (s.close(ok), s.closeAllConnections()));
  }
});
