// The game's sockets answer pings at a pace (frames.mjs pongGuard): a flood of pings gets a handful of pongs, never a
// pong each (GHSA-37g9-w4hg-h9qr: ws below 8.23 queues one for every ping, without end); an ordinary keep-alive ping
// is always answered.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import { PONGS, pongGuard } from "../frames.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function pair({ guard }) {
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1", autoPong: false });
  wss.on("connection", (ws) => guard && pongGuard(ws));
  await new Promise((r) => wss.once("listening", r));
  const c = new WebSocket(`ws://127.0.0.1:${wss.address().port}`);
  let pongs = 0;
  c.on("pong", () => pongs++);
  await new Promise((r) => c.once("open", r));
  return { c, pongs: () => pongs, close: () => (c.terminate(), new Promise((r) => wss.close(r))) };
}

test("pongs: a flood of pings gets a burst of pongs and then two a second; a keep-alive ping is always answered", async () => {
  assert.deepEqual(PONGS, { perSec: 2, burst: 10, buffered: 65536 }, "a page sends no ping frames; a proxy's keep-alive is one every 15 s or slower");
  const p = await pair({ guard: true });
  try {
    for (let i = 0; i < 2000; i++) p.c.ping();
    await wait(400);
    assert.ok(p.pongs() >= PONGS.burst && p.pongs() <= PONGS.burst + 2, `2,000 pings, ${p.pongs()} pongs`);
    const before = p.pongs();
    await wait(1100);
    p.c.ping();
    await wait(200);
    assert.equal(p.pongs(), before + 1, "a second on, a ping is answered again");
  } finally {
    await p.close();
  }
});

test("pongs: with the library's own pongs off and no guard there are none (so the guard is the only one answering), and the game's server is made that way", async () => {
  const p = await pair({ guard: false });
  try {
    for (let i = 0; i < 20; i++) p.c.ping();
    await wait(300);
    assert.equal(p.pongs(), 0, "this ws build honours autoPong: false");
  } finally {
    await p.close();
  }
  const src = readFileSync(new URL("../index.mjs", import.meta.url), "utf8");
  assert.match(src, /new WebSocketServer\(\{ noServer: true, maxPayload: 4096, perMessageDeflate: false, autoPong: false \}\)/);
  assert.equal(src.match(/new WebSocketServer\(/g).length, 1, "the game has one socket server");
  assert.match(src, /const accept = \(req, socket, head, fn\) => wss\.handleUpgrade\(req, socket, head, \(ws\) => fn\(pongGuard\(ws\)\)\);/);
  assert.equal(src.match(/wss\.handleUpgrade\(/g).length, 1, "every socket is accepted through the guard");
});
