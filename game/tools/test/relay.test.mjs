// game/ops/relay.mjs, sendy.gg's front door: bytes passed through to the port the backend file names; "hold" (a
// handover) and a refusing server (a restart) make new connections wait, not fail; open ones stay where they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRelay } from "../../ops/relay.mjs";

const serve = (name) =>
  new Promise((ok) => {
    const s = http.createServer((req, res) => res.end(`${name} ${req.headers["cf-connecting-ip"] ?? "-"} ${req.url}`));
    s.listen(0, "127.0.0.1", () => ok({ s, port: s.address().port }));
  });
const get = (port, url = "/", headers = {}) =>
  new Promise((ok, no) => {
    const req = http.get({ host: "127.0.0.1", port, path: url, headers, agent: false }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => ok(b));
    });
    req.on("error", no);
  });

test("passes requests through untouched to the named port; hold makes new ones wait for the next server", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "relay-"));
  const file = path.join(dir, "backend");
  const a = await serve("old"), b = await serve("new");
  const logs = [];
  const relay = createRelay({ port: 0, file, holdMs: 30_000, log: (s) => logs.push(s) });
  t.after(async () => {
    await relay.close();
    a.s.close();
    b.s.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const port = await relay.listen();
  writeFileSync(file, `${a.port}\n`);
  assert.equal(await get(port, "/api/config", { "cf-connecting-ip": "203.0.113.9" }), "old 203.0.113.9 /api/config", "headers reach the server as sent");
  // a connection open before the handover (one request already answered on it) stays with the old server
  const open = net.connect(port, "127.0.0.1");
  await new Promise((r) => open.once("connect", r));
  let buf = "";
  open.on("data", (c) => (buf += c));
  const ask = async (url, close = false) => {
    const from = buf.length;
    open.write(`GET ${url} HTTP/1.1\r\nHost: x\r\n${close ? "Connection: close\r\n" : ""}\r\n`);
    for (let i = 0; i < 400 && !buf.slice(from).includes(` - ${url}`); i++) await new Promise((r) => setTimeout(r, 25));
    return buf.slice(from);
  };
  assert.match(await ask("/first"), /old - \/first$/);
  writeFileSync(file, "hold\n");
  const t0 = Date.now();
  const waiting = get(port, "/during");
  for (let i = 0; i < 100 && relay.waiting() < 1; i++) await new Promise((r) => setTimeout(r, 50)); // (a busy machine: it may take a moment to arrive)
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(relay.waiting(), 1, "held, not refused");
  writeFileSync(file, `${b.port}\n`);
  assert.equal(await waiting, "new - /during");
  assert.ok(Date.now() - t0 >= 300);
  assert.equal(await get(port, "/after"), "new - /after");
  assert.match(await ask("/still", true), /old - \/still$/, "the open connection stayed with the old server");
  assert.ok(logs.some((l) => l.includes(`127.0.0.1:${b.port}`)));
});

test("a server that refuses (restarting) is waited for; past the hold a connection is closed, never sent elsewhere", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "relay-"));
  const file = path.join(dir, "backend");
  const relay = createRelay({ port: 0, file, holdMs: 1200, log: () => {} });
  const free = await new Promise((ok) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => ok(p));
    });
  });
  let later = null;
  t.after(async () => {
    await relay.close();
    later?.s.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const port = await relay.listen();
  writeFileSync(file, `${free}\n`);
  const p = get(port, "/x");
  await new Promise((r) => setTimeout(r, 300));
  later = await new Promise((ok) => {
    const s = http.createServer((req, res) => res.end("back")).listen(free, "127.0.0.1", () => ok({ s }));
  });
  assert.equal(await p, "back");
  later.s.close();
  later = null;
  await new Promise((r) => setTimeout(r, 100));
  await assert.rejects(get(port, "/y"), "closed after the hold, with nothing to pass it to");
  assert.equal(relay.waiting(), 0);
});
