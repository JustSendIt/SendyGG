/**
 * Public mode at the HTTP edge: Host/Origin, the client address behind the tunnel, isLocal, session
 * cookies, security headers, caching, errors, the config, and the wallet sign-in's domain.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";
import { readConfig } from "../config.mjs";
import { CSP_REPORT, STYLE_POLICY_ASKED, allowedRequest, contentSecurityPolicy, cspReports, errorAnswer, guardResponse, inlineScriptHashes, readCspReports, securityHeaders, visitorCache, visitorCookie, tidyUrl } from "../http.mjs";
import { GENERIC_ERROR, clientIp, isLocal } from "../../sendrh/util.mjs";
import { VR_REPORT, vrLine, vrReports } from "../vr-report.mjs";
import { harness } from "../../sendrh/test/harness.mjs";
import { raw, withEnv } from "./helpers.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const req = (host, { origin, peer = "127.0.0.1", headers = {} } = {}) => ({ headers: { host, ...(origin ? { origin } : {}), ...headers }, socket: { remoteAddress: peer } });
const PUB = { PUBLIC_ORIGIN: "https://play.example.test", TRUST_PROXY: undefined };

test("config: public mode is off unless PUBLIC_ORIGIN is set; a bad origin is refused", () => {
  const off = readConfig({});
  assert.equal(off.public, false);
  assert.equal(off.bind, "127.0.0.1");
  assert.equal(off.trustProxy, "none");
  const on = readConfig({ PUBLIC_ORIGIN: "https://Play.Example.test" });
  assert.deepEqual([on.public, on.origin, on.host, on.https, on.trustProxy, on.email, on.practice], [true, "https://play.example.test", "play.example.test", true, "cloudflare", false, true]);
  assert.equal(readConfig({ PUBLIC_ORIGIN: "https://p.test", PUBLIC_EMAIL: "1", PUBLIC_PRACTICE: "0", HOST: "0.0.0.0" }).email, true);
  assert.equal(readConfig({ PUBLIC_ORIGIN: "https://p.test", PUBLIC_PRACTICE: "0" }).practice, false);
  for (const bad of ["play.example.test", "ftp://x.test", "https://x.test/game", "https://x.test/?a=1", "https://u:p@x.test"]) assert.throws(() => readConfig({ PUBLIC_ORIGIN: bad }), /PUBLIC_ORIGIN/);
  assert.throws(() => readConfig({ PUBLIC_ORIGIN: "https://x.test", TRUST_PROXY: "everyone" }), /TRUST_PROXY/);
  assert.throws(() => readConfig({ CAST_MOVES_GLOBAL_DAY: "-1" }), /CAST_MOVES_GLOBAL_DAY/);
});

test("allowed: this machine's own page as before; the public host only with the public origin", () => {
  const off = readConfig({});
  const on = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" });
  const ok = (r, cfg) => allowedRequest(r, { port: 4995, cfg });
  for (const cfg of [off, on]) {
    assert.ok(ok(req("127.0.0.1:4995"), cfg));
    assert.ok(ok(req("localhost:4995", { origin: "http://localhost:4995" }), cfg));
    assert.ok(!ok(req("127.0.0.1:4995", { origin: "http://evil.test" }), cfg));
    assert.ok(!ok(req("127.0.0.1:4996"), cfg), "another port");
    assert.ok(!ok(req("evil.test"), cfg), "DNS rebinding");
  }
  assert.ok(!ok(req("play.example.test"), off), "public mode off: the public host is a stranger");
  assert.ok(ok(req("play.example.test"), on));
  assert.ok(ok(req("PLAY.example.test", { origin: "https://play.example.test" }), on));
  assert.ok(!ok(req("play.example.test", { origin: "http://play.example.test" }), on), "the origin's scheme counts");
  assert.ok(!ok(req("play.example.test", { origin: "https://evil.test" }), on), "another site's page");
  assert.ok(!ok(req("play.example.test", { origin: "http://127.0.0.1:4995" }), on));
  assert.ok(!ok(req("other.example.test", { origin: "https://play.example.test" }), on));
});

test("clientIp: CF-Connecting-IP only from a loopback peer with TRUST_PROXY=cloudflare; isLocal never for a tunnelled visitor", async () => {
  const cf = (peer, ip, host = "play.example.test") => req(host, { peer, headers: { "cf-connecting-ip": ip } });
  await withEnv({ PUBLIC_ORIGIN: undefined, TRUST_PROXY: undefined }, () => {
    assert.equal(clientIp(cf("127.0.0.1", "203.0.113.9")), "127.0.0.1", "public mode off: the socket's address");
    assert.equal(isLocal(req("127.0.0.1:4747")), true);
    assert.equal(isLocal(cf("127.0.0.1", "203.0.113.9", "127.0.0.1:4747")), false, "any proxy header is not local, as before");
  });
  await withEnv(PUB, () => {
    assert.equal(clientIp(cf("127.0.0.1", "203.0.113.9")), "203.0.113.9");
    assert.equal(clientIp(cf("::1", "2001:db8::7")), "2001:db8::7");
    assert.equal(clientIp(cf("198.51.100.4", "203.0.113.9")), "198.51.100.4", "a peer that is not the tunnel names itself whatever it sends");
    assert.equal(clientIp(cf("127.0.0.1", "not an ip; drop table")), "127.0.0.1", "a malformed header is ignored");
    assert.equal(clientIp(req("play.example.test", { headers: { "x-forwarded-for": "203.0.113.9" } })), "127.0.0.1", "X-Forwarded-For is never believed");
    assert.equal(isLocal(cf("127.0.0.1", "203.0.113.9")), false);
    assert.equal(isLocal(req("play.example.test")), false, "the public host is never local, even with every proxy header stripped");
    assert.equal(isLocal(req("127.0.0.1:4995")), true, "this machine's own page stays local");
  });
  await withEnv({ ...PUB, TRUST_PROXY: "none" }, () => assert.equal(clientIp(cf("127.0.0.1", "203.0.113.9")), "127.0.0.1", "TRUST_PROXY=none"));
});

test("an address with a doubled slash at its front is the page it means, never another host or an error", () => {
  for (const [asked, meant] of [["/", "/"], ["//", "/"], ["///", "/"], ["//world", "/world"], ["/\\\\world", "/world"], ["//golf?code=ABCD", "/golf?code=ABCD"], ["/world//x", "/world//x"], ["/api/config", "/api/config"], ["", "/"], [undefined, "/"]]) {
    assert.equal(tidyUrl(asked), meant, String(asked));
    assert.equal(new URL(tidyUrl(asked), "http://sendy.gg").host, "sendy.gg", String(asked));
  }
  const server = readFileSync(new URL("../../server.mjs", import.meta.url), "utf8");
  assert.equal(server.match(/req\.url = tidyUrl\(req\.url\);\n\s+const url = new URL\(req\.url/g)?.length, 2, "both of the server's doors, pages and sockets");
});

test("cookies: a visitor's session cookie is Path=/ and Secure on https; this machine's stays as it was", () => {
  const c = "rh_testnet=abc; Path=/api/rh; HttpOnly; SameSite=Strict; Max-Age=60";
  assert.equal(visitorCookie(c, { https: true }), "rh_testnet=abc; Path=/; HttpOnly; SameSite=Strict; Max-Age=60; Secure");
  assert.equal(visitorCookie(c, { https: false }), "rh_testnet=abc; Path=/; HttpOnly; SameSite=Strict; Max-Age=60");
  assert.equal(visitorCookie("a=b; Path=/; Secure", { https: true }), "a=b; Path=/; Secure", "never twice");
});

test("headers: every response in public mode carries them; a visitor's cookies are rewritten; nothing changes with public mode off", async () => {
  const hashes = inlineScriptHashes(readFileSync(path.join(GAME, "public/index.html"), "utf8"));
  assert.equal(hashes.length, 1, "index.html's import map is its only inline script");
  let cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" });
  const server = createServer((rq, res) => {
    guardResponse(rq, res, cfg, { scriptHashes: hashes });
    if (rq.url === "/set") return res.writeHead(200, { "Set-Cookie": "rh_local=t; Path=/api/rh; HttpOnly; SameSite=Strict" }), res.end("{}");
    if (rq.url === "/set2") return res.setHeader("set-cookie", ["rh_pre_local=x; Path=/api/rh; HttpOnly", "forge_visitor=y; Path=/; HttpOnly"]), res.writeHead(200), res.end();
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p, headers = {}) => raw(base, "GET", p, headers);
  try {
    await withEnv(PUB, async () => {
      const visitor = { host: "play.example.test", "cf-connecting-ip": "203.0.113.9" };
      let r = await get("/", visitor);
      const csp = r.headers.get("content-security-policy");
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /frame-ancestors 'none'/);
      assert.match(csp, /connect-src 'self' wss:\/\/play\.example\.test/);
      assert.ok(csp.includes(hashes[0]), "the import map's hash");
      assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), "no inline script but the import map");
      assert.equal(r.headers.get("x-content-type-options"), "nosniff");
      assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      assert.match(r.headers.get("permissions-policy"), /gamepad=\(self\)/);
      assert.match(r.headers.get("permissions-policy"), /xr-spatial-tracking=\(self\)/); // (VR: js/vr/)
      assert.match(r.headers.get("permissions-policy"), /camera=\(\)/);
      assert.match(r.headers.get("permissions-policy"), /display-capture=\(self\)/); // the map's own picture or clip (js/capture.js); the browser asks each time
      assert.equal(r.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains; preload");
      r = await get("/set", visitor);
      assert.equal(r.headers.get("set-cookie"), "rh_local=t; Path=/; HttpOnly; SameSite=Strict; Secure");
      r = await get("/set2", visitor);
      assert.deepEqual(r.headers.raw["set-cookie"], ["rh_pre_local=x; Path=/; HttpOnly; Secure", "forge_visitor=y; Path=/; HttpOnly; Secure"]);
      // this machine's own page: the headers (with its own socket), its cookies untouched
      r = await get("/set", { host: `127.0.0.1:${server.address().port}` });
      assert.equal(r.headers.get("set-cookie"), "rh_local=t; Path=/api/rh; HttpOnly; SameSite=Strict");
      assert.match(r.headers.get("content-security-policy"), new RegExp(`ws://127\\.0\\.0\\.1:${server.address().port}`));
      assert.equal(r.headers.get("strict-transport-security"), null, "no HSTS over plain http");
    });
    cfg = readConfig({});
    await withEnv({ PUBLIC_ORIGIN: undefined }, async () => {
      const r = await get("/set");
      assert.equal(r.headers.get("content-security-policy"), null, "public mode off: no new headers");
      assert.equal(r.headers.get("set-cookie"), "rh_local=t; Path=/api/rh; HttpOnly; SameSite=Strict");
    });
  } finally {
    server.close();
  }
  assert.match(contentSecurityPolicy({ host: "p.test", https: true, scriptHashes: [] }), /upgrade-insecure-requests/);
  assert.equal(securityHeaders({ host: "p.test", https: false })["strict-transport-security"], undefined);
});

test("caching and errors: heavy files a day for visitors, code revalidates; a visitor's 500 says nothing about the machine", async () => {
  assert.equal(visitorCache(".glb")["cache-control"], "public, max-age=86400");
  assert.equal(visitorCache(".png")["cache-control"], "public, max-age=86400");
  assert.equal(visitorCache(".js", { vendor: true })["cache-control"], "public, max-age=86400");
  assert.equal(visitorCache(".js")["cache-control"], "no-cache");
  assert.equal(visitorCache(".css")["cache-control"], "no-cache");
  // pages only: Cloudflare adds nothing to them (no beacon) but still compresses code and models
  assert.equal(visitorCache(".html")["cache-control"], "no-cache, no-transform");
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" });
  const boom = new Error("ENOENT: no such file or directory, open '/Users/you/SendSolidityTest/game/.save/x.json'");
  boom.stack = "Error: ENOENT\n    at /Users/you/SendSolidityTest/game/server.mjs:600:11";
  await withEnv(PUB, () => {
    const v = errorAnswer(req("play.example.test", { headers: { "cf-connecting-ip": "203.0.113.9" } }), boom, cfg);
    assert.deepEqual(v, { status: 500, body: { error: GENERIC_ERROR } });
    assert.ok(!JSON.stringify(v).includes("/Users") && !JSON.stringify(v).includes(".mjs"), "no path, no stack");
    assert.deepEqual(errorAnswer(req("127.0.0.1:4995"), boom, cfg).body, { error: boom.message }, "this machine's page sees the detail");
    const e = Object.assign(new Error("slow down"), { status: 429 });
    assert.deepEqual(errorAnswer(req("play.example.test"), e, cfg), { status: 429, body: { error: "slow down" } }, "a refusal in words stays in words");
  });
});

test("SIWE: through the public origin the message names it (https) and only its own domain signs in", async () => {
  const h = await harness();
  try {
    const w = Wallet.createRandom();
    const port = new URL(h.origin).port;
    await withEnv(PUB, async () => {
      // a visitor: the tunnel's Host and CF-Connecting-IP (harness requests go to 127.0.0.1, so set them by hand)
      const vis = { host: "play.example.test", "cf-connecting-ip": "203.0.113.9" };
      const post = async (p, body, cookie) => {
        const r = await raw(h.origin, "POST", p, { ...vis, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body);
        return { r, body: r.json };
      };
      const n = await post("/api/rh/auth/nonce", { address: w.address, purpose: "signin" });
      const pre = n.r.headers.get("set-cookie").split(";")[0];
      assert.match(n.body.message, /^play\.example\.test wants you to sign in/);
      assert.match(n.body.message, /\nURI: https:\/\/play\.example\.test\n/);
      const ok = await post("/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(n.body.message) }, pre);
      assert.equal(ok.r.status, 200, JSON.stringify(ok.body));
      assert.match(ok.r.headers.get("set-cookie"), /^rh_local=[0-9a-f]+; Path=\/api\/rh/, "the harness has no gate: server.mjs rewrites it for visitors");
      // a message issued for this machine's own host does not sign in through the public origin
      const local = await fetch(h.origin + "/api/rh/auth/nonce", { method: "POST", headers: { "content-type": "application/json", cookie: pre }, body: JSON.stringify({ address: w.address, purpose: "signin" }) }).then((r) => r.json());
      assert.match(local.message, new RegExp(`^127\\.0\\.0\\.1:${port} wants you`));
      const cross = await post("/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(local.message) }, pre);
      assert.equal(cross.r.status, 401, "another domain's message");
      // email sign-up waits for PUBLIC_EMAIL=1 on the public site
      const reg = await post("/api/rh/auth/register", { email: "a@b.test", username: "visitor1", password: "password123", adult: true, terms: true });
      assert.equal(reg.r.status, 403);
      assert.equal(reg.body.emailClosed, true);
    });
  } finally {
    await h.close();
  }
});

test("http: the policy says where to report what it refuses; a stricter style policy can be asked of browsers without refusing anything", () => {
  const csp = contentSecurityPolicy({ host: "p.test", https: true, scriptHashes: [] });
  assert.match(csp, /; report-uri \/api\/csp-report; report-to csp$/);
  assert.match(csp, /style-src 'self' 'unsafe-inline'/, "inline styles are still allowed: the pages still write them (http.mjs says which)");
  const plain = securityHeaders({ host: "p.test", https: true, scriptHashes: [] });
  assert.equal(plain["reporting-endpoints"], 'csp="/api/csp-report"');
  assert.equal(plain["content-security-policy-report-only"], undefined, "off until the owner asks (CSP_STYLE_REPORTS=1)");
  const asked = securityHeaders({ host: "p.test", https: true, scriptHashes: [], styleReports: true });
  assert.equal(asked["content-security-policy-report-only"], STYLE_POLICY_ASKED);
  assert.equal(STYLE_POLICY_ASKED, "style-src-elem 'self'; style-src-attr 'none'; report-to csp");
  assert.equal(asked["content-security-policy"], plain["content-security-policy"], "the policy that refuses is the same either way");
  assert.equal(readConfig({ PUBLIC_ORIGIN: "https://p.test" }).cspStyleReports, false);
  assert.equal(readConfig({ PUBLIC_ORIGIN: "https://p.test", CSP_STYLE_REPORTS: "1" }).cspStyleReports, true);
});

test("http: a browser's report becomes fixed words for the log (never its own text), a line a minute a kind; an address sends a few a minute", async () => {
  // both forms browsers send
  const old = JSON.stringify({ "csp-report": { "document-uri": "https://p.test/world?x=secret#y", "violated-directive": "script-src-elem 'self'", "blocked-uri": "https://evil.example/x.js?token=abc", disposition: "enforce" } });
  assert.deepEqual(readCspReports(old, { origin: "https://p.test" }), [{ kind: "refused script-src-elem: another site on /world" }]);
  const api = JSON.stringify([
    { type: "csp-violation", body: { documentURL: "https://p.test/", effectiveDirective: "style-src-attr", blockedURL: "inline", disposition: "report" } },
    { type: "csp-violation", body: { documentURL: "https://p.test/golf/x", effectiveDirective: "style-src-elem", blockedURL: "https://p.test/a.css", disposition: "report" } },
    { type: "deprecation", body: { id: "x" } },
    { type: "csp-violation", body: { documentURL: "https://p.test/<script>alert(1)</script>", effectiveDirective: "made-up\nlimit reached: fake line", blockedURL: "data:text/css,x", disposition: "enforce" } },
  ]);
  assert.deepEqual(readCspReports(api, { origin: "https://p.test" }).map((r) => r.kind), [
    "would refuse style-src-attr: inline on /",
    "would refuse style-src-elem: this site's own file on /golf",
    "refused another directive: data on /(other)",
  ]);
  for (const junk of ["", "not json", "{}", "[1,2]", '{"csp-report":7}', "null"]) assert.deepEqual(readCspReports(junk), []);
  // the route: counted, answered 204 whatever came, a line a minute a kind
  const lines = [];
  let taken = 0;
  const C = cspReports({ limit: () => ++taken <= CSP_REPORT.perMin, log: (l) => lines.push(l), origin: "https://p.test" });
  const send = async (text) => {
    const res = { status: 0, writeHead: (s) => (res.status = s), end: () => {} };
    const req = Object.assign((async function* () { yield Buffer.from(text); })(), { headers: {}, socket: { remoteAddress: "203.0.113.5" }, resume: () => {} });
    await C.handle(req, res);
    return res.status;
  };
  for (let i = 0; i < 3; i++) assert.equal(await send(api), 204);
  assert.equal(await send(old), 204);
  assert.equal(await send("junk"), 204);
  assert.equal(await send("x".repeat(CSP_REPORT.body + 1)), 204, "too big: dropped without a word");
  C.tally.flush({ all: true });
  assert.deepEqual(lines.sort(), [
    "the page's policy refused another directive: data on /(other): 3 reports in the last minute",
    "the page's policy refused script-src-elem: another site on /world: 1 report in the last minute",
    "the page's policy would refuse style-src-attr: inline on /: 3 reports in the last minute",
    "the page's policy would refuse style-src-elem: this site's own file on /golf: 3 reports in the last minute",
  ]);
  assert.ok(lines.every((l) => !/secret|token|evil|203\.0|alert/.test(l)), "nothing of the report's own text, and no address");
  // past an address's count for the minute: still 204, nothing counted
  taken = CSP_REPORT.perMin;
  assert.equal(await send(old), 204);
  C.tally.flush({ all: true });
  assert.equal(lines.length, 4);
  assert.deepEqual([CSP_REPORT.perMin, CSP_REPORT.body, CSP_REPORT.kinds], [20, 16384, 40]);
});

test("how a visit in VR went: a line in the log, plain letters only, 204 whatever came", async () => {
  const good = { part: "start", page: "world", device: "Quest 3S, OculusBrowser 38.0", chip: "Adreno (TM) 740", size: "3360×1760", s: 1, at: { surface: 34, "space 1": 60 }, frames: 0 };
  assert.match(vrLine(good), /^vr start: \/world; Quest 3S, OculusBrowser 38\.0; Adreno \(TM\) 740; 3360×1760; 1 s; ms: surface 34, space 1 60/);
  assert.match(vrLine({ ...good, part: "end", s: 13, came: 1, drew: 1 }), /; 13 s; asked for 1, drew 1; ms: /, "(a real Quest's, the day it stood still)");
  assert.match(vrLine({ ...good, part: "end", frames: 90, fps: 20, worst: 91, work: 31, draws: 352, tris: 6049, sharp: 90, less: 2, tier: 1, hz: 72 }), /longest 91 ms; each: 31 ms of the page's own, 352 draws, 6049k triangles \(sharp 90 %, left out 2, detail 1, 72 a second asked\)/, "what was slow: the page or the picture");
  assert.match(vrLine({ ...good, part: "end", work: 31, gpu: 12, draws: 352, tris: 6049 }), /each: 31 ms of the page's own, 12 ms of the chip's, 352 draws/, "what was slow: the page or the picture");
  for (const junk of [null, 7, "x", {}, { part: "other" }, { part: ["start"] }]) assert.equal(vrLine(junk), null);
  const odd = vrLine({ part: "end", page: "../../x\n[2026] forged", device: "a\nb\u001b[31mc", chip: {}, at: { "bad\nkey": 1, ok: "x" }, bad: ["tick: one\ntwo", 5, "y".repeat(900)] });
  assert.ok(!/[\n\r\u001b]/.test(odd) && odd.length < 900, "one line, and no longer than a line");
  const lines = [];
  let taken = 0;
  const V = vrReports({ limit: () => ++taken <= VR_REPORT.perMin, log: (l) => lines.push(l) });
  const send = async (text) => {
    const res = { status: 0, writeHead: (s) => (res.status = s), end: () => {} };
    await V.handle(Object.assign((async function* () { yield Buffer.from(text); })(), { headers: {}, socket: { remoteAddress: "203.0.113.5" }, resume: () => {} }), res);
    return res.status;
  };
  assert.equal(await send(JSON.stringify(good)), 204);
  assert.equal(await send("junk"), 204);
  assert.equal(await send("x".repeat(VR_REPORT.body + 1)), 204);
  assert.deepEqual(lines.length, 1);
  assert.ok(!/203\.0/.test(lines[0]), "never the address");
  taken = 99;
  assert.equal(await send(JSON.stringify(good)), 204);
  assert.equal(lines.length, 1);
});
