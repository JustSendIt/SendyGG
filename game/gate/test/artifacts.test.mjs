/**
 * GET /api/artifacts (gate/artifacts.mjs): the contracts are made into text once per build, a page that has them gets a
 * 304, only a visitor asking with this build's id may cache them, and whole copies are counted per address.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";
import { ARTIFACTS, createArtifactAnswer } from "../artifacts.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { raw } from "./helpers.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

async function harness({ build = "abc1234" } = {}) {
  let made = 0;
  const contracts = {
    world: { name: "Send" },
    contracts: { A: { abi: [{ type: "function", name: "a" }], bytecode: "0x" + "60".repeat(4000) } },
    // counted every time the whole thing is turned into text
    toJSON() {
      made++;
      return { world: this.world, contracts: this.contracts };
    },
  };
  let now = Date.UTC(2026, 11, 8, 12);
  const limit = rateLimiter(() => now);
  const answer = createArtifactAnswer({ artifacts: async () => contracts, build });
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const ip = req.headers["x-test-ip"]; // (the gate reads the address itself: gate.test.mjs; here it is the test's)
    answer(req, res, url, { abis: url.pathname === "/api/abis", visitor: Boolean(ip), take: ip ? () => limit(`artifacts:${ip}`, ARTIFACTS.perIpMin, 60_000) : null });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, made: () => made, tick: (ms) => (now += ms), close: () => new Promise((r) => server.close(r)) };
}

test("artifacts: made into text once, however many ask; an ETag; a page that has it gets a 304 with no body", async () => {
  const h = await harness();
  try {
    const a = await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1" });
    const b = await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "2" });
    assert.equal(a.status, 200);
    assert.equal(a.text, b.text);
    assert.equal(a.json.contracts.A.abi[0].name, "a");
    assert.equal(h.made(), 1, "one JSON.stringify for both");
    const etag = a.headers.get("etag");
    assert.match(etag, /^W\/"abc1234-[0-9a-f]{16}"$/);
    assert.equal(Number(a.headers.get("content-length")), Buffer.byteLength(a.text));
    for (const tag of [etag, etag.slice(2), `"other", ${etag}`]) {
      const again = await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1", "if-none-match": tag });
      assert.equal(again.status, 304, tag);
      assert.equal(again.text, "");
      assert.equal(again.headers.get("etag"), etag);
    }
    assert.equal((await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1", "if-none-match": '"abc1234-0000000000000000"' })).status, 200, "another body's tag gets the body");
    assert.equal(h.made(), 1);
  } finally {
    await h.close();
  }
});

test("artifacts: gzip for a page that takes it, the same bytes inside", async () => {
  const h = await harness();
  try {
    const plain = await raw(h.base, "GET", "/api/artifacts", {});
    const got = await fetch(`${h.base}/api/artifacts`, { headers: { "accept-encoding": "gzip" } });
    assert.equal(got.headers.get("content-encoding"), "gzip");
    assert.equal(got.headers.get("vary"), "accept-encoding");
    assert.equal(await got.text(), plain.text); // (fetch unzips)
    assert.equal(plain.headers.get("content-encoding"), null);
    assert.ok(Number(got.headers.get("content-length")) < Buffer.byteLength(plain.text) / 2, "smaller on the wire");
    // straight from the socket: really gzip
    const { request } = await import("node:http");
    const bytes = await new Promise((ok, no) => {
      const u = new URL(h.base);
      const r = request({ host: u.hostname, port: u.port, path: "/api/artifacts", headers: { "accept-encoding": "gzip" }, agent: false }, (res) => {
        const parts = [];
        res.on("data", (c) => parts.push(c));
        res.on("end", () => ok(Buffer.concat(parts)));
      });
      r.on("error", no);
      r.end();
    });
    assert.equal(gunzipSync(bytes).toString(), plain.text);
  } finally {
    await h.close();
  }
});

test("abis: what every visit asks for: the same contracts without their code, made once, with a tag of its own and a day to keep it", async () => {
  const h = await harness({ build: "abc1234" });
  try {
    const abis = await raw(h.base, "GET", "/api/abis?b=abc1234", { "x-test-ip": "1" }), all = await raw(h.base, "GET", "/api/artifacts?b=abc1234", { "x-test-ip": "1" });
    assert.deepEqual(abis.json, { world: { name: "Send" }, contracts: { A: { abi: [{ type: "function", name: "a" }] } } });
    assert.equal(all.json.contracts.A.bytecode.length, 2 + 8000);
    assert.notEqual(abis.headers.get("etag"), all.headers.get("etag"));
    assert.equal(abis.headers.get("cache-control"), `public, max-age=${ARTIFACTS.abiAge}`);
    assert.equal(all.headers.get("cache-control"), `public, max-age=${ARTIFACTS.maxAge}`);
    assert.equal((await raw(h.base, "GET", "/api/abis", { "x-test-ip": "1" })).headers.get("cache-control"), "no-cache");
    assert.equal((await raw(h.base, "GET", "/api/abis", { "x-test-ip": "2", "if-none-match": abis.headers.get("etag") })).status, 304);
  } finally {
    await h.close();
  }
});

test("artifacts: only a visitor asking with this server's build may keep it (five minutes, the edge too); anything else is checked every time", async () => {
  const h = await harness({ build: "abc1234" });
  try {
    const cc = async (p, headers) => (await raw(h.base, "GET", p, headers)).headers.get("cache-control");
    assert.equal(await cc("/api/artifacts?b=abc1234", { "x-test-ip": "1" }), `public, max-age=${ARTIFACTS.maxAge}`);
    assert.equal(await cc("/api/artifacts", { "x-test-ip": "1" }), "no-cache", "no build named");
    assert.equal(await cc("/api/artifacts?b=fffffff", { "x-test-ip": "1" }), "no-cache", "another build's address never holds this build's contracts");
    assert.equal(await cc("/api/artifacts?b=abc1234", {}), "no-cache", "this machine's own page");
  } finally {
    await h.close();
  }
  const dev = await harness({ build: null });
  try {
    const r = await raw(dev.base, "GET", "/api/artifacts?b=null", { "x-test-ip": "1" });
    assert.equal(r.headers.get("cache-control"), "no-cache", "a server with no build id caches nothing");
    assert.match(r.headers.get("etag"), /^W\/"dev-/);
  } finally {
    await dev.close();
  }
});

test(`artifacts: ${ARTIFACTS.perIpMin} whole copies a minute per address; a 304 is never counted; another address is untouched`, async () => {
  const h = await harness();
  try {
    let etag;
    for (let i = 0; i < ARTIFACTS.perIpMin; i++) {
      const r = await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1" });
      assert.equal(r.status, 200, `copy ${i + 1}`);
      etag = r.headers.get("etag");
    }
    const over = await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1" });
    assert.equal(over.status, 429);
    assert.match(over.json.error, /^slow down/);
    assert.equal(over.headers.get("retry-after"), "60");
    assert.equal((await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1", "if-none-match": etag })).status, 304, "a page that has it is still told so");
    assert.equal((await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "2" })).status, 200, "another address");
    assert.equal((await raw(h.base, "GET", "/api/artifacts", {})).status, 200, "this machine's page is not counted");
    h.tick(61_000);
    assert.equal((await raw(h.base, "GET", "/api/artifacts", { "x-test-ip": "1" })).status, 200, "a minute later");
    assert.equal(h.made(), 1);
  } finally {
    await h.close();
  }
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["artifacts"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
