// A static file goes out as a stream (gate/static.mjs): a range reads only its bytes, a 304 and a HEAD read none, and
// the answers are what they were when the whole file was read first. public/dev is told apart whatever its case.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { inDevFolder, streamFile } from "../static.mjs";

const DIR = mkdtempSync(path.join(os.tmpdir(), "sendy-static-"));
const BYTES = randomBytes(300_000);
writeFileSync(path.join(DIR, "clip.mp4"), BYTES);
writeFileSync(path.join(DIR, "empty.txt"), "");
mkdirSync(path.join(DIR, "folder"));
const BIG = 256 * 1024 * 1024;
writeFileSync(path.join(DIR, "big.mp4"), "");
truncateSync(path.join(DIR, "big.mp4"), BIG); // (a sparse file: its size, none of the disk)

const server = createServer((req, res) => {
  const file = path.join(DIR, decodeURIComponent(req.url.slice(1)));
  streamFile(res, file, req, { head: { "content-type": "video/mp4", "cache-control": "no-cache", "accept-ranges": "bytes" }, cached: true, notFound: () => res.writeHead(404).end("{}") });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const at = (p) => `http://127.0.0.1:${server.address().port}/${p}`;
test.after(() => (server.close(), server.closeAllConnections(), rmSync(DIR, { recursive: true, force: true })));

test("static: a whole file, its ranges, a HEAD and a 304 answer as they did when the file was read whole", async () => {
  const whole = await fetch(at("clip.mp4"));
  assert.deepEqual([whole.status, whole.headers.get("content-length"), whole.headers.get("accept-ranges"), whole.headers.get("content-type")], [200, String(BYTES.length), "bytes", "video/mp4"]);
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(BYTES));
  const modified = whole.headers.get("last-modified");
  assert.ok(modified);
  const range = async (r) => {
    const res = await fetch(at("clip.mp4"), { headers: { range: r } });
    return { status: res.status, cr: res.headers.get("content-range"), len: res.headers.get("content-length"), body: Buffer.from(await res.arrayBuffer()) };
  };
  const n = BYTES.length;
  let r = await range("bytes=100-199");
  assert.deepEqual([r.status, r.cr, r.len], [206, `bytes 100-199/${n}`, "100"]);
  assert.ok(r.body.equals(BYTES.subarray(100, 200)));
  r = await range(`bytes=${n - 10}-`);
  assert.deepEqual([r.status, r.cr, r.len], [206, `bytes ${n - 10}-${n - 1}/${n}`, "10"]);
  assert.ok(r.body.equals(BYTES.subarray(n - 10)));
  r = await range("bytes=-64");
  assert.deepEqual([r.status, r.cr], [206, `bytes ${n - 64}-${n - 1}/${n}`]);
  assert.ok(r.body.equals(BYTES.subarray(n - 64)));
  r = await range(`bytes=0-${n * 5}`);
  assert.deepEqual([r.status, r.cr, r.body.length], [206, `bytes 0-${n - 1}/${n}`, n], "an end past the file is the file's end");
  r = await range(`bytes=${n}-`);
  assert.deepEqual([r.status, r.cr, r.body.length], [416, `bytes */${n}`, 0]);
  r = await range("bytes=5-2");
  assert.equal(r.status, 416);
  r = await range("lines=1-2");
  assert.deepEqual([r.status, r.body.length], [200, n], "not a byte range: the whole file");
  const head = await fetch(at("clip.mp4"), { method: "HEAD" });
  assert.deepEqual([head.status, head.headers.get("content-length"), (await head.arrayBuffer()).byteLength], [200, String(n), 0]);
  const headRange = await fetch(at("clip.mp4"), { method: "HEAD", headers: { range: "bytes=0-9" } });
  assert.deepEqual([headRange.status, headRange.headers.get("content-length"), headRange.headers.get("content-range")], [206, "10", `bytes 0-9/${n}`]);
  const fresh = await fetch(at("clip.mp4"), { headers: { "if-modified-since": modified } });
  assert.deepEqual([fresh.status, (await fresh.arrayBuffer()).byteLength], [304, 0]);
  const stale = await fetch(at("clip.mp4"), { headers: { "if-modified-since": new Date(0).toUTCString() } });
  assert.equal(stale.status, 200);
  await stale.arrayBuffer();
  const empty = await fetch(at("empty.txt"));
  assert.deepEqual([empty.status, empty.headers.get("content-length"), (await empty.text()).length], [200, "0", 0]);
  for (const p of ["nothing.mp4", "folder"]) {
    const res = await fetch(at(p));
    assert.equal(res.status, 404, p);
    await res.text();
  }
});

test("static: a hundred small ranges of a 256 MB file at once read a hundred small ranges, not a hundred files", async () => {
  if (global.gc) global.gc();
  const before = process.memoryUsage().rss;
  const t0 = performance.now();
  const got = await Promise.all(
    Array.from({ length: 100 }, async (_, k) => {
      const res = await fetch(at("big.mp4"), { headers: { range: `bytes=${k * 1_000_000}-${k * 1_000_000 + 1023}` } });
      return [res.status, (await res.arrayBuffer()).byteLength];
    }),
  );
  const took = performance.now() - t0, grew = process.memoryUsage().rss - before;
  assert.ok(got.every(([s, n]) => s === 206 && n === 1024));
  // (read whole, as before, this was 25.6 GB through memory)
  assert.ok(grew < 200 * 1024 * 1024, `memory grew ${Math.round(grew / 1048576)} MB`);
  assert.ok(took < 20_000, `took ${Math.round(took)} ms`);
  // a HEAD and a 304 of it cost nothing either, and a visitor who leaves mid-file leaves nothing running
  const head = await fetch(at("big.mp4"), { method: "HEAD" });
  assert.equal(head.headers.get("content-length"), String(BIG));
  const ac = new AbortController();
  const gone = await fetch(at("big.mp4"), { signal: ac.signal });
  const reader = gone.body.getReader();
  await reader.read();
  ac.abort();
  await reader.closed.catch(() => {});
  const after = await fetch(at("clip.mp4"), { headers: { range: "bytes=0-9" } });
  assert.equal((await after.arrayBuffer()).byteLength, 10, "and the server goes on");
});

test("static: public/dev is told apart whatever the path's case, and nothing else is", () => {
  const PUB = path.join(DIR, "public");
  for (const rel of ["dev/art.html", "dev/index.html", "DEV/art.html", "Dev/audio.html", "dev", "dev/deep/er.js"]) assert.equal(inDevFolder(PUB, path.resolve(PUB, rel)), true, rel);
  for (const rel of ["index.html", "js/dev/art.js", "devs/art.html", "developer.html", "meta/dev.json", "x/../js/main.js"]) assert.equal(inDevFolder(PUB, path.resolve(PUB, rel)), false, rel);
  assert.equal(inDevFolder(PUB, path.resolve(PUB, "js/../dev/art.html")), true, "however the path was spelled");
  // server.mjs asks before it serves a file from public/: a visitor of the public game gets a 404 there, this machine the page
  const src = readFileSync(new URL("../../server.mjs", import.meta.url), "utf8");
  const ask = src.indexOf('if (inDevFolder(PUBLIC, file) && gate.isVisitor(req)) return send(res, 404, { error: "not found" });');
  const serve = 'return serveFile(res, file, req, url.searchParams.get("v"));';
  assert.ok(ask > 0 && src.indexOf(serve) > ask && src.indexOf(serve) === src.lastIndexOf(serve), "the refusal comes before the only serve of a path under public/");
});

// The live server fell over on this (2026-12-09, 12:50 AM EST): a visitor hung up between the file being opened and its
// bytes being piped, pipeline() threw on the closed answer, and nothing caught it. streamFile must never throw or reject.
test("static: a visitor who hangs up before the bytes are sent costs nothing: no throw, no rejection", async () => {
  const seen = [];
  const hungUp = createServer(async (req, res) => {
    res.destroy(); // the visitor has gone
    try {
      await streamFile(res, path.join(DIR, req.url.slice(1)), req, { head: { "content-type": "video/mp4" }, cached: req.url.includes("clip"), notFound: () => res.writeHead(404).end("{}") });
      seen.push(null);
    } catch (e) {
      seen.push(e);
    }
  });
  await new Promise((r) => hungUp.listen(0, "127.0.0.1", r));
  const url = (p) => `http://127.0.0.1:${hungUp.address().port}/${p}`;
  try {
    // a whole file, a range, a 304, a HEAD and a file that isn't there: every way out of streamFile
    await fetch(url("clip.mp4")).catch(() => {});
    await fetch(url("clip.mp4"), { headers: { range: "bytes=10-99" } }).catch(() => {});
    await fetch(url("clip.mp4"), { headers: { "if-modified-since": new Date(Date.now() + 60_000).toUTCString() } }).catch(() => {});
    await fetch(url("empty.txt"), { method: "HEAD" }).catch(() => {});
    await fetch(url("nothing-here.mp4")).catch(() => {});
    for (let i = 0; i < 100 && seen.length < 5; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.length, 5);
    assert.deepEqual(seen.map((e) => e?.code ?? e?.message ?? null), [null, null, null, null, null]);
  } finally {
    hungUp.close();
    hungUp.closeAllConnections();
  }
});

/**
 * 2026-12-14: live is two folders that take turns (slot a, slot b). A change went live in b; its undo went live in a,
 * whose copy of the file was still the older text with its older date. Cloudflare asked "changed since b's date?" and
 * got "no" (a 304), so it kept handing out the version just removed: the sea stopped for some visitors for 44 minutes.
 * Here a cache like Cloudflare's holds b's copy, the undo goes live in a, and every way it can ask gets a's text.
 */
test("static: an undo that brings back an older file with an older date reaches the cache, however it asks", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "sendy-slots-"));
  const [a, b] = ["a", "b"].map((s) => (mkdirSync(path.join(root, s)), path.join(root, s)));
  const OLD = "export const sea = true; // before the change\n";
  const NEW = "export const sea = false; // the change that was undone\n";
  const SAME = "export const shared = 1;\n";
  const hourAgo = (h) => new Date(Date.now() - h * 3_600_000);
  // slot a: the file as it was (checked out 3 h ago); slot b: the change (1 h ago); an unchanged file in both, each
  // folder's copy dated when that folder was checked out
  writeFileSync(path.join(a, "sea.js"), OLD), utimesSync(path.join(a, "sea.js"), hourAgo(3), hourAgo(3));
  writeFileSync(path.join(b, "sea.js"), NEW), utimesSync(path.join(b, "sea.js"), hourAgo(1), hourAgo(1));
  writeFileSync(path.join(a, "same.js"), SAME), utimesSync(path.join(a, "same.js"), hourAgo(3), hourAgo(3));
  writeFileSync(path.join(b, "same.js"), SAME), utimesSync(path.join(b, "same.js"), hourAgo(1), hourAgo(1));
  let live = b;
  const slots = createServer((req, res) =>
    streamFile(res, path.join(live, req.url.slice(1)), req, { head: { "content-type": "text/javascript", "cache-control": "no-cache" }, cached: true, notFound: () => res.writeHead(404).end("{}") }),
  );
  await new Promise((r) => slots.listen(0, "127.0.0.1", r));
  const url = (p) => `http://127.0.0.1:${slots.address().port}/${p}`;
  const ask = async (p, headers = {}) => {
    const res = await fetch(url(p), { headers });
    return { status: res.status, etag: res.headers.get("etag"), modified: res.headers.get("last-modified"), body: await res.text() };
  };
  try {
    // the change is live (slot b): the cache takes its copy, with b's tag and date
    const cachedNew = await ask("sea.js");
    assert.deepEqual([cachedNew.status, cachedNew.body], [200, NEW]);
    assert.ok(cachedNew.etag && cachedNew.modified, "a tag and a date to revalidate with");
    const cachedSame = await ask("same.js");
    // while b is live, the cache's copy is current every way it asks
    for (const h of [{ "if-none-match": cachedNew.etag }, { "if-modified-since": cachedNew.modified }, { "if-none-match": cachedNew.etag, "if-modified-since": cachedNew.modified }])
      assert.equal((await ask("sea.js", h)).status, 304, JSON.stringify(h));

    // the undo goes live in slot a: older text, older date
    live = a;
    for (const h of [
      { "if-none-match": cachedNew.etag, "if-modified-since": cachedNew.modified }, // as Cloudflare asks, holding both
      { "if-modified-since": cachedNew.modified }, // a copy taken before tags were sent: its date only
      { "if-none-match": cachedNew.etag }, // its tag only
      { "if-none-match": `W/${cachedNew.etag}`, "if-modified-since": cachedNew.modified }, // the tag weakened by a compressing cache
    ]) {
      const got = await ask("sea.js", h);
      assert.deepEqual([got.status, got.body], [200, OLD], `the undone text, not the cached change: ${JSON.stringify(h)}`);
    }
    // a video resumed from the removed version gets the whole file, never a mix of the two
    const resumed = await fetch(url("sea.js"), { headers: { range: "bytes=0-5", "if-range": cachedNew.etag } });
    assert.deepEqual([resumed.status, await resumed.text()], [200, OLD]);
    const resumedOk = await fetch(url("sea.js"), { headers: { range: "bytes=0-5", "if-range": (await ask("sea.js")).etag } });
    assert.deepEqual([resumedOk.status, await resumedOk.text()], [206, OLD.slice(0, 6)]);

    // and a normal update still costs nothing for a file that didn't change: same text in the other folder, other date
    const same = await ask("same.js", { "if-none-match": cachedSame.etag, "if-modified-since": cachedSame.modified });
    assert.deepEqual([same.status, same.body], [304, ""], "unchanged text is not sent again, whatever its date");
    assert.equal(same.etag, cachedSame.etag, "the same text has the same tag in both folders");

    // the file edited in place (same folder): the next ask sees the new text, even if its date is put back
    const before = await ask("sea.js");
    const st = hourAgo(3);
    writeFileSync(path.join(a, "sea.js"), NEW.replace("false", "true ")), utimesSync(path.join(a, "sea.js"), st, st);
    const edited = await ask("sea.js", { "if-none-match": before.etag, "if-modified-since": before.modified });
    assert.deepEqual([edited.status, edited.body], [200, NEW.replace("false", "true ")]);
  } finally {
    slots.close(), slots.closeAllConnections();
    rmSync(root, { recursive: true, force: true });
  }
});
