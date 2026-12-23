// "Sign in with SendRH.com" (gate/sendrh-connect.mjs) against a stub of SendRH.com's "Sign in with Send" provider
// (OAuth 2.0 + PKCE + OpenID Connect) and a small model of the diamond's account rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import { Interface, Wallet, verifyMessage } from "ethers";
import { readConfig } from "../config.mjs";
import { PICTURE_CACHE_BYTES, PICTURE_FETCH_PER_MIN, PICTURE_MAX, pictureType } from "../sendrh-connect.mjs";
import { CAPTION_MAX, FRESH_NAMES_PER_MIN, WALLET_MSG_S, WALLET_PER_MIN, deviceOf, HANDLES_GUARD_PER_MIN, HANDLES_PER_MIN, POST_ALLOW_AGAIN, POST_LIMITS, TOO_MANY_NAMES, UNREAD_HANDLE, createSendrhConnect } from "../sendrh-connect.mjs";
import { VISITOR_COOKIE, createVisitors } from "../visitors.mjs";
import { keyDirOf, openKeyring } from "../../sendrh/keyring.mjs";

const I = new Interface([
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhSetHandle(string handle)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhAccountCount() view returns (uint256)",
  "function rhAccountWallets(uint256 id) view returns (address[])",
  "function rhAccount(uint256 id) view returns (tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn))",
]);
const DIAMOND = "0x0165878a594ca255338adfa4d48449f69242eb8f";
const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The diamond's account rules, just enough: handles are unique (case-insensitive), one account per wallet. */
function chainModel() {
  const c = { accounts: new Map(), of: new Map(), handles: new Map(), sent: [], reads: 0, readsDown: false };
  const run = (from, data) => {
    const { name, args } = I.parseTransaction({ data });
    const need = (ok, why) => {
      if (!ok) throw Object.assign(new Error("execution reverted: " + why), { code: 3 });
    };
    if (name === "rhJoin") {
      need(!c.of.has(from), "RhWalletTaken");
      const h = String(args[0]);
      need(!h || !c.handles.has(h.toLowerCase()), "RhHandleTaken");
      const id = c.accounts.size + 1;
      c.accounts.set(id, { handle: h, wallets: [from] });
      c.of.set(from, id);
      if (h) c.handles.set(h.toLowerCase(), id);
    } else if (name === "rhSetHandle") {
      const id = c.of.get(from);
      const h = String(args[0]);
      need(!c.handles.has(h.toLowerCase()) || c.handles.get(h.toLowerCase()) === id, "RhHandleTaken");
      const a = c.accounts.get(id);
      if (a.handle) c.handles.delete(a.handle.toLowerCase());
      a.handle = h;
      c.handles.set(h.toLowerCase(), id);
    }
    return name;
  };
  const P = {
    world: async () => ({ diamond: DIAMOND, faucet: "0x" + "fa".repeat(20) }),
    serialized: (fn) => fn(),
    rpc: async (method, params) => {
      if (method === "eth_call") {
        const { name, args } = I.parseTransaction({ data: params[0].data });
        c.reads++;
        if (c.readsDown) throw new Error("the practice chain didn't answer");
        if (name === "rhAccountCount") return I.encodeFunctionResult(name, [c.accounts.size]);
        if (name === "rhAccountOf") return I.encodeFunctionResult(name, [c.of.get(args[0].toLowerCase()) ?? 0]);
        if (name === "rhAccountWallets") return I.encodeFunctionResult(name, [c.accounts.get(Number(args[0]))?.wallets ?? []]);
        if (name === "rhAccount") {
          const a = c.accounts.get(Number(args[0]));
          return I.encodeFunctionResult(name, [[args[0], 1, 0, 3, a.handle, a.wallets[0], a.wallets, a.wallets.map(() => 0), 0, false, a.wallets[0], "0x" + "0".repeat(64), 0, 0, false, true]]);
        }
      }
      if (method === "eth_estimateGas") {
        // a dry run against a copy
        const snap = structuredClone({ accounts: [...c.accounts], of: [...c.of], handles: [...c.handles] });
        try {
          run(params[0].from, params[0].data);
        } finally {
          c.accounts = new Map(snap.accounts);
          c.of = new Map(snap.of);
          c.handles = new Map(snap.handles);
        }
        return "0x5208";
      }
      if (method === "eth_getTransactionReceipt") return { status: "0x1" };
      throw new Error("model has no " + method);
    },
    sendTransaction: async (tx) => (c.sent.push(run(tx.from, tx.data)), "0x" + "1".repeat(64)),
  };
  return { c, P };
}

/** A stub of the provider: authorize (records the PKCE challenge), token, userinfo, handles. */
async function provider({ secret, members = [] }) {
  const S = { codes: new Map(), tokens: new Map(), next: null, down: false, odd: false, calls: [], asked: [], posts: [], plays: [], play: null, wall: "ok", wallets: new Map(), spent: new Set(), walletAsks: [], pictures: new Map(), refresh: new Map(), refreshDown: false };
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    let body = "";
    for await (const ch of req) body += ch;
    S.calls.push({ path: u.pathname, auth: req.headers.authorization ?? "", ua: req.headers["user-agent"] ?? "", origin: req.headers.origin ?? null, type: req.headers["content-type"] ?? "" });
    const json = (code, o) => (res.writeHead(code, { "content-type": "application/json" }), res.end(JSON.stringify(o)));
    if (S.down) return json(503, { error: "down" });
    const okClient = req.headers.authorization === "Basic " + Buffer.from(`sendy.gg:${secret}`).toString("base64");
    if (u.pathname.startsWith("/uploads/")) {
      // a member's profile picture, public on sendrh.com (S.pictures: name -> { body, type, length })
      const pic = S.pictures.get(u.pathname.slice(9));
      if (!pic) return json(404, { error: "not found" });
      res.writeHead(200, { "content-type": pic.type ?? "image/png", ...(pic.length ? { "content-length": String(pic.length) } : {}) });
      return res.end(pic.body);
    }
    if (u.pathname === "/oauth/token") {
      if (!okClient) return json(401, { error: "invalid_client" });
      const f = new URLSearchParams(body);
      if (f.get("grant_type") === "refresh_token") {
        // sendrh.com's refresh (JustSendIt lib/oidc.js): rotating; an old one presented again ends the chain
        if (S.refreshDown) return json(503, { error: "temporarily_unavailable" });
        const rt = S.refresh.get(f.get("refresh_token"));
        if (!rt) return json(400, { error: "invalid_grant", error_description: "unknown refresh token" });
        if (rt.used || rt.chain.revoked) {
          rt.chain.revoked = true;
          return json(400, { error: "invalid_grant", error_description: "that refresh token was already used: every token from this sign-in has been revoked (sign in again)" });
        }
        rt.used = true;
        const at = randomBytes(16).toString("hex");
        const next = randomBytes(24).toString("hex");
        S.tokens.set(at, rt.chain.claims);
        S.refresh.set(next, { chain: rt.chain, used: false });
        return json(200, { access_token: at, token_type: "Bearer", expires_in: 3600, refresh_token: next, scope: rt.chain.scope });
      }
      const code = S.codes.get(f.get("code"));
      if (!code || f.get("grant_type") !== "authorization_code" || f.get("redirect_uri") !== code.redirect) return json(400, { error: "invalid_grant" });
      if (b64url(createHash("sha256").update(f.get("code_verifier") ?? "").digest()) !== code.challenge) return json(400, { error: "invalid_grant", error_description: "PKCE" });
      S.codes.delete(f.get("code"));
      const at = randomBytes(16).toString("hex");
      S.tokens.set(at, code.claims);
      // "Stay up to date" ticked (offline_access): a refresh token, its chain sharing the member's claims (a test changes them)
      let refresh_token;
      if (String(code.scope ?? "").split(" ").includes("offline_access")) {
        refresh_token = randomBytes(24).toString("hex");
        S.refresh.set(refresh_token, { chain: { claims: code.claims, scope: code.scope, revoked: false }, used: false });
      }
      return json(200, { access_token: at, token_type: "Bearer", id_token: "x.y.z", ...(code.scope ? { scope: code.scope } : {}), ...(refresh_token ? { refresh_token } : {}) });
    }
    if (u.pathname === "/oauth/userinfo") {
      if (S.userinfoDown) return json(503, { error: "temporarily_unavailable" });
      const claims = S.tokens.get(String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
      return claims ? json(200, claims) : json(401, { error: "invalid_token" });
    }
    if (u.pathname === "/oauth/handles") {
      // sendrh.com's answer (live 2026-11-03): every handle as sent, matched case-insensitively
      if (!okClient) return json(401, { error: "invalid_client" });
      const hs = JSON.parse(body || "{}").handles ?? [];
      S.asked.push(hs);
      if (S.odd) return json(200, { ok: true }); // an answer that isn't a handles answer
      const yes = (h) => members.includes(h.toLowerCase());
      return json(200, { handles: Object.fromEntries(hs.map((h) => [h, yes(h)])), taken: hs.filter(yes) });
    }
    if (u.pathname === "/oauth/play") {
      // sendrh.com's POST /oauth/play (2026-12-11): client_secret_basic, JSON { op, match, game?, amount?, sub?, winners? }
      if (!okClient) return json(401, { error: "invalid_client" });
      const j = JSON.parse(body || "{}");
      S.plays.push(j);
      if (S.play === "down") return json(503, { error: "down" });
      if (S.play) return json(S.play === "not_allowed" ? 403 : 409, { error: S.play, error_description: "That is more Send Power than you have (5)" });
      return json(200, { ok: true, players: (j.winners ?? [j.sub]).filter(Boolean).map((sub) => ({ sub, balance: j.op === "hold" ? 1234 - j.amount : 1400 })) });
    }
    if (u.pathname === "/oauth/wall") {
      // sendrh.com's POST /oauth/wall (2026-11-25): client_secret_basic, JSON { sub, text, media }
      if (!okClient) return json(401, { error: "invalid_client" });
      const j = JSON.parse(body || "{}");
      S.posts.push(j);
      if (S.wall === "not_allowed") return json(403, { error: "not_allowed", error_description: "this member has not allowed this app to post to their Send Wall" });
      if (S.wall === "needs_proof") return json(403, { error: "needs_proof", error_description: "pictures and clips start after the check" });
      return json(200, { post: { id: S.posts.length, url: `${S.base}/u/Alice#p${S.posts.length}` } });
    }
    if (u.pathname === "/oauth/wallet") {
      // sendrh.com's POST /oauth/wallet (2026-12-02): client_secret_basic, JSON { address, message, signature, scope }; the
      // signature first, then the account the wallet is on (S.wallets: address -> { claims, answer, scope })
      if (!okClient) return json(401, { error: "invalid_client" });
      const j = JSON.parse(body || "{}");
      S.walletAsks.push(j);
      let signer = "";
      try {
        signer = verifyMessage(j.message, j.signature).toLowerCase();
      } catch {}
      if (signer !== String(j.address).toLowerCase()) return json(401, { error: "invalid_signature", error_description: "the signature is not this wallet's over this message" });
      const nonce = /\nNonce: (\S+)/.exec(j.message)?.[1];
      if (S.spent.has(nonce)) return json(400, { error: "invalid_request", error_description: "that message was signed in with already: sign a new one" });
      S.spent.add(nonce);
      const w = S.wallets.get(signer);
      if (!w) return json(404, { error: "no_account", error_description: "this wallet is not on a Send account" });
      if (w.answer) return json(403, { error: w.answer, error_description: "send the member through /oauth/authorize" });
      return json(200, { ...w.claims, aud: "sendy.gg", client_id: "sendy.gg", scope: w.scope ?? "openid send.handle send.id send.power" });
    }
    json(404, { error: "no such route" });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  S.base = `http://127.0.0.1:${server.address().port}`;
  /** What /oauth/authorize would do after Allow: a code for these claims, bound to the request's challenge. */
  S.allow = (location, claims, scope) => {
    const q = new URL(location).searchParams;
    const code = randomBytes(16).toString("hex");
    S.codes.set(code, { challenge: q.get("code_challenge"), redirect: q.get("redirect_uri"), claims, scope });
    return { code, state: q.get("state") };
  };
  S.close = () => new Promise((r) => server.close(r));
  return S;
}

const SECRET = "ab".repeat(32);
function setup(prov, env = {}, { mode = 0o600, clock } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sendrh-connect-"));
  mkdirSync(path.join(dir, "save"), { recursive: true });
  const file = path.join(dir, "sendrh-client.json");
  writeFileSync(file, JSON.stringify({ client_id: "sendy.gg", secret: SECRET }));
  chmodSync(file, mode);
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test", SENDRH_CONNECT_BASE: prov.base, SENDRH_CLIENT_FILE: file, ...env });
  const { c, P } = chainModel();
  const vchain = { world: P.world, rpc: async () => "0x", fund: async () => {}, send: async () => "0x" + "2".repeat(64) };
  const vs = createVisitors({ dir: path.join(dir, "save", "visitors"), cfg, chain: vchain, ...(clock ? { clock } : {}) });
  const keys = openKeyring(keyDirOf(path.join(dir, "save")));
  const conn = createSendrhConnect({ cfg, practice: P, visitors: () => vs, keys: () => keys, ...(clock ? { clock } : {}) });
  return { cfg, c, P, vs, conn };
}
/** A fake response that keeps what was written. */
const resOf = () => {
  const r = { status: 0, headers: {}, body: "" };
  r.writeHead = (s, h = {}) => ((r.status = s), (r.headers = h), r);
  r.end = (b = "") => ((r.body = String(b)), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
};
const reqOf = (cookie = "", ip = "203.0.113.5") => ({ headers: { cookie }, socket: { remoteAddress: "127.0.0.1" }, ip });
const cookiesOut = (res) => [res.headers["Set-Cookie"]].flat().filter(Boolean);
/** What the way back said: the sendrh_outcome cookie (the address carries only where it lands). */
const outcomeOf = (res) => cookiesOut(res).map((c) => /^sendrh_outcome=([a-z-]+);/.exec(c)?.[1]).find(Boolean) ?? null;
/** Where the way back lands, and what it said: "/idoffice said ok". */
const landed = (res) => `${res.headers.Location} said ${outcomeOf(res)}`;
const jar = (res) => cookiesOut(res).map((c) => c.split(";")[0]).filter((c) => !/=$/.test(c)).join("; ");
const ctxOf = (vs) => ({ current: (r) => vs.current(r), ipTag: (r) => r.ip, fund: async (v) => v });
// sendrh.com's claims for scope "openid send.handle send.id send.power" (live 2026-11-03)
const alice = { sub: "sub-alice-" + "a".repeat(40), preferred_username: "Alice", profile: "https://sendrh.com/u/Alice", send_id: 7, send_power: 1234, send_level: 3, send_title: "Sender" };

/** The whole round trip: start, Allow at the provider, the callback. */
async function signIn(S, conn, vs, claims, browserCookie = "", scope) {
  const start = resOf();
  conn.start(reqOf(browserCookie), start);
  const { code, state } = S.allow(start.headers.Location, claims, scope);
  const cb = resOf();
  const cookie = [browserCookie, jar(start)].filter(Boolean).join("; ");
  await conn.callback(reqOf(cookie), cb, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=${state}`), ctxOf(vs));
  return { start, cb };
}

test("sendrh connect: start goes to the provider's authorize endpoint with PKCE S256, its state sealed in a short cookie", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn } = setup(S);
    assert.equal(conn.enabled(), true);
    const res = resOf();
    conn.start(reqOf(), res);
    assert.equal(res.status, 302);
    const u = new URL(res.headers.Location);
    assert.equal(u.origin + u.pathname, S.base + "/oauth/authorize");
    assert.equal(u.searchParams.get("response_type"), "code");
    assert.equal(u.searchParams.get("client_id"), "sendy.gg");
    assert.equal(u.searchParams.get("redirect_uri"), "https://play.example.test/api/sendrh/callback");
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.match(u.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(u.searchParams.get("scope"), "openid send.handle send.picture send.id send.power send.play send.post offline_access");
    assert.equal(u.searchParams.get("prompt"), null, "the boxes only when the member hasn't answered them (a Reconnect asks again)");
    const c = cookiesOut(res)[0];
    assert.match(c, /^forge_sendrh=/);
    for (const flag of ["HttpOnly", "SameSite=Lax", "Path=/api/sendrh", "Secure", "Max-Age=600"]) assert.ok(c.includes(flag), flag);
    assert.ok(!c.includes(u.searchParams.get("state")), "the state travels sealed, not in the clear");
  } finally {
    await S.close();
  }
});

test("sendrh connect: the callback trades the code server to server, links a practice account and makes its Send ID in their name", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c } = setup(S);
    const { cb } = await signIn(S, conn, vs, alice);
    assert.equal(cb.status, 302);
    assert.equal(landed(cb), "/ said ok");
    const visitorCookie = cookiesOut(cb).find((x) => x.startsWith(VISITOR_COOKIE + "=") && !x.startsWith(VISITOR_COOKIE + "=;"));
    assert.ok(visitorCookie, "a practice account for this browser");
    const v = vs.current(reqOf(visitorCookie.split(";")[0]));
    const link = vs.sendrhLinkOf(v.id);
    assert.deepEqual({ username: link.username, send_no: link.send_no, points: link.points, level: link.level, title: link.title }, { username: "Alice", send_no: 7, points: 1234, level: 3, title: "Sender" });
    assert.notEqual(link.sub_hash, alice.sub, "the provider's id is stored hashed");
    assert.equal(c.accounts.get(c.of.get(v.address.toLowerCase())).handle, "Alice", "the practice Send ID in their sendrh.com name");
    const token = S.calls.find((x) => x.path === "/oauth/token");
    assert.ok(token.auth.startsWith("Basic "), "client_secret_basic");
    assert.equal(token.type, "application/x-www-form-urlencoded");
    assert.equal(token.origin, null, "server to server: no Origin");
    assert.match(token.ua, /^SendDiamondForge\//);
    assert.ok(S.calls.some((x) => x.path === "/oauth/userinfo" && x.auth.startsWith("Bearer ")));
    // the me route: the badge's numbers
    const me = resOf();
    await conn.me(reqOf(visitorCookie.split(";")[0]), me, (r) => vs.current(r));
    const { linkedAt, seenAt, liveAt, ...shown } = JSON.parse(me.body);
    // no refresh token (the stub's code answers none): the number from this sign-in, with Reconnect to keep it live
    assert.deepEqual(shown, { enabled: true, linked: true, username: "Alice", sendNo: 7, points: 1234, level: 3, title: "Sender", canPost: false, canPlay: false, live: false, reconnect: true, picture: null, pictureAgain: false });
    assert.ok(linkedAt > 0 && seenAt >= linkedAt && liveAt >= linkedAt);
    assert.deepEqual(await conn.badgeOf(c.of.get(v.address.toLowerCase())), { site: "sendrh.com", sendNo: 7, points: 1234, level: 3, title: "Sender", live: false });
  } finally {
    await S.close();
  }
});

test("sendrh connect: a forged, stale or replayed callback is refused; Cancel comes back as cancelled", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    // no cookie at all
    let cb = resOf();
    await conn.callback(reqOf(), cb, new URL("https://play.example.test/api/sendrh/callback?code=x&state=y"), ctxOf(vs));
    assert.equal(landed(cb), "/ said expired");
    // a state that isn't the one this browser was sent with
    const start = resOf();
    conn.start(reqOf(), start);
    const { code } = S.allow(start.headers.Location, alice);
    cb = resOf();
    await conn.callback(reqOf(jar(start)), cb, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=forged-state-0123456789`), ctxOf(vs));
    assert.equal(landed(cb), "/ said expired");
    // Cancel at the provider
    const s2 = resOf();
    conn.start(reqOf(), s2);
    const st = new URL(s2.headers.Location).searchParams.get("state");
    cb = resOf();
    await conn.callback(reqOf(jar(s2)), cb, new URL(`https://play.example.test/api/sendrh/callback?error=access_denied&state=${st}`), ctxOf(vs));
    assert.equal(landed(cb), "/ said cancelled");
    // a code used once is refused the second time (the provider's rule, reported as an error)
    const s3 = resOf();
    conn.start(reqOf(), s3);
    const g = S.allow(s3.headers.Location, alice);
    await conn.callback(reqOf(jar(s3)), resOf(), new URL(`https://play.example.test/api/sendrh/callback?code=${g.code}&state=${g.state}`), ctxOf(vs));
    cb = resOf();
    await conn.callback(reqOf(jar(s3)), cb, new URL(`https://play.example.test/api/sendrh/callback?code=${g.code}&state=${g.state}`), ctxOf(vs));
    assert.equal(landed(cb), "/ said error");
  } finally {
    await S.close();
  }
});

test("sendrh connect: the same SendRH.com account from a second browser takes over its practice account; sign-in skips the per-network cap", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S, { PRACTICE_NEW_PER_IP_DAY: "1" });
    vs.create("203.0.113.5"); // the network's one account for today is used
    assert.throws(() => vs.create("203.0.113.5"), (e) => e.status === 429);
    const first = await signIn(S, conn, vs, alice);
    const c1 = cookiesOut(first.cb).find((x) => x.startsWith(VISITOR_COOKIE + "=")).split(";")[0];
    const v1 = vs.current(reqOf(c1));
    assert.ok(v1, "a sign-in made the account despite the network's cap");
    const second = await signIn(S, conn, vs, { ...alice, send_power: 2000 });
    const c2 = cookiesOut(second.cb).find((x) => x.startsWith(VISITOR_COOKIE + "=")).split(";")[0];
    assert.equal(vs.current(reqOf(c2)).id, v1.id, "the same practice account");
    assert.equal(vs.current(reqOf(c1)), null, "one browser at a time");
    assert.equal(vs.sendrhLinkOf(v1.id).points, 2000, "refreshed at each sign-in");
  } finally {
    await S.close();
  }
});

test("sendrh connect: a member's @handle is theirs; their own name is fine; the check fails closed when sendrh.com is down", async () => {
  const S = await provider({ secret: SECRET, members: ["alice", "bob"] });
  try {
    const { conn, vs } = setup(S);
    const stranger = vs.create("198.51.100.1").visitor;
    assert.match(await conn.handleGuard("BOB", { visitor: stranger }), /@BOB belongs to a SendRH.com account: sign in with SendRH.com/);
    assert.equal(await conn.handleGuard("carol", { visitor: stranger }), null);
    const { cb } = await signIn(S, conn, vs, alice);
    const v = vs.current(reqOf(cookiesOut(cb).find((x) => x.startsWith(VISITOR_COOKIE + "=")).split(";")[0]));
    assert.equal(await conn.handleGuard("ALICE", { visitor: v }), null, "their own sendrh.com name, any capitals");
    assert.match(await conn.handleGuard("bob", { visitor: v }), /belongs to a SendRH.com account/);
    S.down = true;
    assert.match(await conn.handleGuard("dave", { visitor: stranger }), /can't be checked with SendRH.com right now/);
    // the visitor's own moves: only rhJoin / rhSetHandle to the diamond carry a handle
    assert.equal(await conn.handleOf({ to: DIAMOND, data: I.encodeFunctionData("rhJoin", ["bob", 3, "0x"]) }), "bob");
    assert.equal(await conn.handleOf({ to: DIAMOND, data: I.encodeFunctionData("rhSetHandle", ["Bob"]) }), "Bob");
    assert.equal(await conn.handleOf({ to: "0x" + "99".repeat(20), data: I.encodeFunctionData("rhSetHandle", ["Bob"]) }), null);
    assert.equal(await conn.handleOf({ to: DIAMOND, data: "0xdeadbeef" }), null);
  } finally {
    await S.close();
  }
});

test("sendrh connect (round 4, T7): an rhJoin / rhSetHandle to the diamond that doesn't decode strictly is refused by the name rule, not read as no name", async () => {
  const S = await provider({ secret: SECRET, members: ["bob"] });
  try {
    const { conn, vs } = setup(S);
    const stranger = vs.create("198.51.100.2").visitor;
    // the string's padding dropped: the chain still reads "bob" out of it, ethers' strict reader reads nothing
    const unpadded = I.encodeFunctionData("rhSetHandle", ["bob"]).slice(0, -58);
    assert.equal(await conn.handleOf({ to: DIAMOND, data: unpadded }), UNREAD_HANDLE);
    assert.match(await conn.handleGuard(UNREAD_HANDLE, { visitor: stranger }), /can't be read from the move/);
    const join = I.encodeFunctionData("rhJoin", ["bob", 3, "0x"]);
    assert.equal(await conn.handleOf({ to: DIAMOND, data: join.slice(0, join.length - 64) }), UNREAD_HANDLE, "rhJoin with its last word cut");
    // a call to anything but the diamond carries no practice handle, decodable or not
    assert.equal(await conn.handleOf({ to: "0x" + "99".repeat(20), data: unpadded }), null);
  } finally {
    await S.close();
  }
});

test("sendrh connect: no client file (or one others can read) means no button and nothing reserved", async () => {
  const S = await provider({ secret: SECRET, members: ["bob"] });
  try {
    const loose = setup(S, {}, { mode: 0o644 });
    assert.equal(loose.conn.enabled(), false);
    assert.equal(await loose.conn.handleGuard("bob", {}), null);
    const off = setup(S, { SENDRH_CLIENT_FILE: "/nonexistent/sendrh-client.json" });
    assert.equal(off.conn.enabled(), false);
    assert.throws(() => off.conn.start(reqOf(), resOf()), (e) => e.status === 404);
  } finally {
    await S.close();
  }
});

test("sendrh connect: a member who shares only their sub still signs in (no badge number, no name taken for them)", async () => {
  const S = await provider({ secret: SECRET, members: ["alice"] });
  try {
    const { conn, vs, c } = setup(S);
    const { cb } = await signIn(S, conn, vs, { sub: alice.sub });
    assert.equal(landed(cb), "/ said ok");
    const v = vs.current(reqOf(cookiesOut(cb).find((x) => x.startsWith(VISITOR_COOKIE + "=")).split(";")[0]));
    const link = vs.sendrhLinkOf(v.id);
    assert.deepEqual({ username: link.username, send_no: link.send_no, points: link.points }, { username: "", send_no: null, points: 0 });
    const account = c.of.get(v.address.toLowerCase());
    assert.ok(account, "a practice Send ID all the same");
    assert.equal(c.accounts.get(account).handle, "", "named later, by them");
    assert.deepEqual(await conn.badgeOf(account), { site: "sendrh.com", sendNo: null, points: 0, level: 0, title: null, live: false });
    // their sendrh.com name stays reserved, since they didn't show it's theirs
    assert.match(await conn.handleGuard("alice", { visitor: v }), /belongs to a SendRH.com account/);
  } finally {
    await S.close();
  }
});

test("sendrh connect: the handles check reads sendrh.com's answer for the name as sent, whatever its capitals", async () => {
  const S = await provider({ secret: SECRET, members: ["bob"] });
  try {
    const { conn, vs } = setup(S);
    const stranger = vs.create("198.51.100.1").visitor;
    for (const h of ["Bob", "BOB", "bOb"]) assert.match(await conn.handleGuard(h, { visitor: stranger }), /belongs to a SendRH.com account/, h);
    assert.ok(S.calls.some((x) => x.path === "/oauth/handles" && x.auth.startsWith("Basic ")), "client-authenticated, on /oauth/handles");
  } finally {
    await S.close();
  }
});

/** A practice account that already plays: its browser's cookie, and a Send ID on the chain. */
async function player(vs, P, handle, ip = "198.51.100.20") {
  const { visitor, setCookie } = vs.create(ip);
  await P.sendTransaction({ from: visitor.address.toLowerCase(), data: I.encodeFunctionData("rhJoin", [handle, 3, "0x"]) });
  return { visitor, cookie: setCookie.split(";")[0] };
}
/** The round trip from a browser that already plays, started from a place of the game (`back`). */
async function connectFrom(S, conn, vs, claims, browserCookie, back = "idoffice") {
  const start = resOf();
  conn.start({ ...reqOf(browserCookie), url: `/api/sendrh/connect${back ? `?back=${encodeURIComponent(back)}` : ""}` }, start);
  const { code, state } = S.allow(start.headers.Location, claims);
  const cb = resOf();
  await conn.callback(reqOf([browserCookie, jar(start)].filter(Boolean).join("; ")), cb, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=${state}`), ctxOf(vs));
  return cb;
}
const newVisitorCookie = (cb) => cookiesOut(cb).find((x) => x.startsWith(VISITOR_COOKIE + "=") && !x.startsWith(VISITOR_COOKIE + "=;"));

test("sendrh connect: an account that already plays is linked to the SendRH.com account it brings, never swapped; it keeps its Send ID and comes back to the place it left", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c, P } = setup(S);
    const pat = await player(vs, P, "Pat");
    const account = c.of.get(pat.visitor.address.toLowerCase());
    const cb = await connectFrom(S, conn, vs, alice, pat.cookie);
    assert.equal(landed(cb), "/idoffice said ok", "back to the Send ID Office");
    assert.equal(newVisitorCookie(cb), undefined, "this browser keeps its own practice account: no new cookie");
    assert.equal(vs.current(reqOf(pat.cookie)).id, pat.visitor.id);
    const link = vs.sendrhLinkOf(pat.visitor.id);
    assert.deepEqual([link.username, link.send_no, link.points], ["Alice", 7, 1234]);
    assert.equal(c.of.get(pat.visitor.address.toLowerCase()), account, "the same Send ID");
    assert.equal(c.accounts.get(account).handle, "Alice", "now in their sendrh.com name (it was free)");
    const me = resOf();
    await conn.me(reqOf(pat.cookie), me, (r) => vs.current(r));
    const m = JSON.parse(me.body);
    assert.equal(m.linked, true);
    assert.ok(m.linkedAt > 0 && m.seenAt >= m.linkedAt, "when it was linked and last refreshed");
    // Refresh: the same flow again brings the new numbers, and still the same account
    const again = await connectFrom(S, conn, vs, { ...alice, send_power: 5000, send_level: 4 }, pat.cookie);
    assert.equal(landed(again), "/idoffice said ok");
    assert.deepEqual([vs.sendrhLinkOf(pat.visitor.id).points, vs.sendrhLinkOf(pat.visitor.id).level], [5000, 4]);
    assert.equal(vs.current(reqOf(pat.cookie)).id, pat.visitor.id);
    // the badge, for other people's profiles: linked accounts only
    const other = await player(vs, P, "Quin", "198.51.100.21");
    const b = await conn.badges(`${account},${c.of.get(other.visitor.address.toLowerCase())},nope`);
    assert.deepEqual(b.badges, { [account]: { site: "sendrh.com", sendNo: 7, points: 5000, level: 4, title: "Sender", live: false }, [c.of.get(other.visitor.address.toLowerCase())]: null });
    await assert.rejects(conn.badges(Array.from({ length: 51 }, (_, i) => i + 1).join(",")), (e) => e.status === 400);
  } finally {
    await S.close();
  }
});

test("sendrh connect: a SendRH.com account already connected to another practice account is not taken over: a clear answer, and both stay as they are", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c, P } = setup(S);
    // alice signs in on a fresh browser first: her own practice account
    const first = await signIn(S, conn, vs, alice);
    const hers = vs.current(reqOf(newVisitorCookie(first.cb).split(";")[0]));
    // pat, who already plays elsewhere, tries to connect the same sendrh.com account
    const pat = await player(vs, P, "Pat");
    const cb = await connectFrom(S, conn, vs, alice, pat.cookie);
    assert.equal(outcomeOf(cb), "taken", "a code, never words (the page has its own sentence)");
    assert.equal(cb.headers.Location, "/idoffice", "one word: nothing else in the address");
    assert.equal(newVisitorCookie(cb), undefined, "this browser isn't moved to her account");
    assert.equal(vs.current(reqOf(pat.cookie)).id, pat.visitor.id);
    assert.equal(vs.sendrhLinkOf(pat.visitor.id), null, "pat stays unconnected");
    assert.equal(vs.sendrhLinkOf(hers.id).username, "Alice", "and hers stays hers");
    assert.equal(c.accounts.get(c.of.get(pat.visitor.address.toLowerCase())).handle, "Pat", "pat's name untouched");
    // a practice account already connected to one SendRH.com account can't take a second
    const bob = { sub: "sub-bob-" + "b".repeat(40), preferred_username: "Bob", send_id: 9 };
    const quin = await player(vs, P, "Quin", "198.51.100.22");
    assert.equal(outcomeOf(await connectFrom(S, conn, vs, bob, quin.cookie)), "ok");
    const twice = await connectFrom(S, conn, vs, { ...alice, sub: "sub-carol-" + "c".repeat(40), preferred_username: "Carol" }, quin.cookie);
    assert.equal(outcomeOf(twice), "taken-other");
    assert.equal(vs.sendrhLinkOf(quin.visitor.id).username, "Bob");
    // a browser with a practice account but no Send ID yet still signs in to her account (the title's sign-in)
    const fresh = vs.create("198.51.100.23");
    const signin = await signIn(S, conn, vs, alice, fresh.setCookie.split(";")[0]);
    assert.equal(vs.current(reqOf(newVisitorCookie(signin.cb).split(";")[0])).id, hers.id);
  } finally {
    await S.close();
  }
});

// one Send ID, SendRH.com's (the owner, 2026-12-15): "keep existing players progress when they connect their SendRH
// account". A member whose SendRH.com account already plays on another practice account may move it to this one.
test("sendrh connect: a member whose SendRH.com account plays elsewhere may move it to the account they play here, which keeps its progress", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c, P } = setup(S);
    const first = await signIn(S, conn, vs, alice);
    const hers = vs.current(reqOf(newVisitorCookie(first.cb).split(";")[0]));
    const pat = await player(vs, P, "Pat");
    const patId = c.of.get(pat.visitor.address.toLowerCase());
    const cb = await connectFrom(S, conn, vs, alice, pat.cookie);
    assert.equal(outcomeOf(cb), "taken");
    const moveCookie = cookiesOut(cb).find((x) => x.startsWith("forge_sendrh_move=") && !x.startsWith("forge_sendrh_move=;"));
    assert.ok(moveCookie, "the choice rides in a short, sealed cookie");
    assert.match(moveCookie, /Path=\/api\/sendrh; HttpOnly; SameSite=Strict/);
    assert.doesNotMatch(moveCookie, /Alice|sub-alice/, "sealed: nothing readable in it");
    const both = `${pat.cookie}; ${moveCookie.split(";")[0]}`;
    const ask = async (cookie) => {
      const res = resOf();
      try {
        await conn.moveAsk(reqOf(cookie), res, (r) => vs.current(r));
      } catch (e) {
        return { status: e.status };
      }
      return { status: res.status, json: JSON.parse(res.body) };
    };
    assert.deepEqual(await ask(both), { status: 200, json: { here: { handle: "Pat" }, there: { handle: "Alice" }, sendNo: 7 } });
    assert.equal((await ask(pat.cookie)).status, 404, "no choice without the cookie");
    const other = await player(vs, P, "Quin", "198.51.100.22");
    assert.equal((await ask(`${other.cookie}; ${moveCookie.split(";")[0]}`)).status, 404, "the choice is this browser's account's alone");
    // the move
    const res = resOf();
    await conn.move(reqOf(both), res, (r) => vs.current(r), async (v) => v);
    assert.equal(res.status, 200);
    assert.equal(outcomeOf(res), "ok");
    assert.ok(cookiesOut(res).some((x) => x.startsWith("forge_sendrh_move=;")), "the choice is used up");
    assert.equal(vs.sendrhLinkOf(pat.visitor.id)?.username, "Alice", "this account is her SendRH.com account now");
    assert.equal(vs.sendrhLinkOf(pat.visitor.id)?.send_no, 7);
    assert.equal(vs.sendrhLinkOf(hers.id), null, "the other plays on without it");
    assert.equal(c.of.get(pat.visitor.address.toLowerCase()), patId, "this account keeps its own Send ID and everything on it");
    assert.equal(c.accounts.get(c.of.get(hers.address.toLowerCase())).handle, "Alice-old", "the other gives up her @handle");
    assert.equal(c.accounts.get(patId).handle, "Alice", "and this one takes it");
    // a sign-in from a fresh browser now lands on this account
    const again = await signIn(S, conn, vs, alice);
    assert.equal(vs.current(reqOf(newVisitorCookie(again.cb).split(";")[0])).id, pat.visitor.id);
    // a choice that's gone: refused, nothing changes
    await assert.rejects(conn.move(reqOf(pat.cookie), resOf(), (r) => vs.current(r), async (v) => v), (e) => e.status === 409);
  } finally {
    await S.close();
  }
});

test("sendrh connect: the way back is a place of the game, nothing else", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, P } = setup(S);
    const pat = await player(vs, P, "Pat");
    for (const back of ["javascript:alert(1)", "../evil", "//evil.example", "id office", "a".repeat(40)]) {
      const cb = await connectFrom(S, conn, vs, { ...alice, sub: alice.sub + back.length }, pat.cookie, back);
      assert.equal(cb.headers.Location, "/", `${back}: no way back`);
    }
    const plaza = await connectFrom(S, conn, vs, alice, (await player(vs, P, "Ron", "198.51.100.24")).cookie, "plaza");
    assert.equal(landed(plaza), "/plaza said ok");
    // a place's word is its id in lowercase letters; an id-shaped word that is no place goes home
    const drop = await connectFrom(S, conn, vs, { ...alice, sub: alice.sub + "drop" }, (await player(vs, P, "Sue", "198.51.100.25")).cookie, "heroDrop");
    assert.equal(drop.headers.Location, "/herodrop");
    const none = await connectFrom(S, conn, vs, { ...alice, sub: alice.sub + "none" }, (await player(vs, P, "Tad", "198.51.100.26")).cookie, "nowhere");
    assert.equal(none.headers.Location, "/");
  } finally {
    await S.close();
  }
});


// --- the security review's findings, as regressions (#4, #9, #11) -------------------------------------------------

test("sendrh connect (#9): every answer comes back as a code alone, never as words someone could have written into the address", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, P } = setup(S);
    const codes = [];
    // expired, cancelled, a provider error, sendrh.com down, taken
    let cb = resOf();
    await conn.callback(reqOf(), cb, new URL("https://play.example.test/api/sendrh/callback?code=x&state=y&why=Your+account+is+locked"), ctxOf(vs));
    codes.push(landed(cb));
    const s2 = resOf();
    conn.start(reqOf(), s2);
    cb = resOf();
    await conn.callback(reqOf(jar(s2)), cb, new URL(`https://play.example.test/api/sendrh/callback?error=access_denied&state=${new URL(s2.headers.Location).searchParams.get("state")}`), ctxOf(vs));
    codes.push(landed(cb));
    S.down = true;
    codes.push(landed((await signIn(S, conn, vs, alice)).cb));
    S.down = false;
    await signIn(S, conn, vs, alice);
    const pat = await player(vs, P, "Pat");
    codes.push(landed(await connectFrom(S, conn, vs, alice, pat.cookie, null)));
    assert.deepEqual(codes, ["/ said expired", "/ said cancelled", "/ said error", "/ said taken"]);
    for (const l of codes) assert.ok(!/why|locked|\?/.test(l));
  } finally {
    await S.close();
  }
});

test("sendrh connect (#11): when the chain can't say whether this browser's account plays, nothing is guessed; another site can't start the flow", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, P, c } = setup(S);
    const pat = await player(vs, P, "Pat");
    // the review's case: a failed read used to fall back to the old swap
    const start = resOf();
    conn.start({ ...reqOf(pat.cookie), url: "/api/sendrh/connect" }, start);
    const { code, state } = S.allow(start.headers.Location, alice);
    c.readsDown = true;
    const cb = resOf();
    await conn.callback(reqOf([pat.cookie, jar(start)].join("; ")), cb, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=${state}`), ctxOf(vs));
    c.readsDown = false;
    assert.equal(landed(cb), "/ said busy");
    assert.equal(newVisitorCookie(cb), undefined, "this browser stays on its own account");
    assert.equal(vs.sendrhLinkOf(pat.visitor.id), null, "nothing linked");
    assert.equal(vs.current(reqOf(pat.cookie)).id, pat.visitor.id);
    // Sec-Fetch-Site: the game's own page, a typed address or an older browser start it; another site doesn't
    for (const site of ["same-origin", "none", undefined]) {
      const res = resOf();
      conn.start({ headers: { cookie: "", ...(site ? { "sec-fetch-site": site } : {}) }, url: "/api/sendrh/connect" }, res);
      assert.equal(res.status, 302, String(site));
    }
    for (const site of ["cross-site", "same-site"]) assert.throws(() => conn.start({ headers: { cookie: "", "sec-fetch-site": site }, url: "/api/sendrh/connect" }, resOf()), (e) => e.status === 403, site);
  } finally {
    await S.close();
  }
});

test("sendrh connect (#4): the badges route is rate-limited per address, never reads past the last Send ID, and remembers a bounded number", async () => {
  const S = await provider({ secret: SECRET });
  try {
    let t = Date.now();
    const { conn, vs, P, c } = setup(S, {}, { clock: () => t });
    const pat = await player(vs, P, "Pat");
    await connectFrom(S, conn, vs, alice, pat.cookie);
    const id = c.of.get(pat.visitor.address.toLowerCase());
    assert.deepEqual((await conn.badges(String(id), "ip:a")).badges[id]?.sendNo, 7);
    // ids past the chain's last Send ID: answered without a read
    const before = c.reads;
    const far = Array.from({ length: 50 }, (_, i) => 1000 + i).join(",");
    const r = await conn.badges(far, "ip:b");
    assert.ok(Object.values(r.badges).every((b) => b === null));
    assert.ok(c.reads - before <= 1, "at most the count itself");
    // 600 ids a minute per address
    for (let i = 0; i < 12; i++) await conn.badges(far, "ip:c");
    await assert.rejects(conn.badges(far, "ip:c"), (e) => e.status === 429);
    await conn.badges(far, "ip:d"); // another address is not slowed
    // a walk over many real ids keeps at most 5,000 in memory
    const first = c.accounts.size + 1;
    for (let i = 0; i < 6000; i++) c.accounts.set(c.accounts.size + 1, { handle: "", wallets: ["0x" + randomBytes(20).toString("hex")] });
    t += 31_000; // the count is read again
    const readsBefore = c.reads;
    for (let k = 0; k < 120; k++) await conn.badges(Array.from({ length: 50 }, (_, i) => first + k * 50 + i).join(","), `ip:walk${k}`);
    assert.ok(c.reads - readsBefore >= 6000, "real ids are read");
    assert.equal(conn.badgesKept(), 5000);
  } finally {
    await S.close();
  }
});

// Round 5 (G2 redesigned): gate/handle-watch.mjs asks sendrh.com about the names the chain's events show, many at once,
// and only a positive answer takes a name back: an outage, or an answer that doesn't read, is no answer at all.
test("sendrh connect (rounds 5, 6): checkNames asks sendrh.com once for many names, answers from the cache after, and names the ones it has no answer for (an outage, an answer that isn't a handles answer)", async () => {
  const S = await provider({ secret: SECRET, members: ["bob", "alice"] });
  try {
    const { conn } = setup(S);
    const a = await conn.checkNames(["Bob", "carol", "ALICE", "bob", ""]);
    assert.deepEqual(S.asked, [["Bob", "carol", "ALICE"]], "one request, each name once, as first written");
    assert.deepEqual([...a.answers], [["bob", true], ["carol", false], ["alice", true]]);
    assert.deepEqual([a.missing, a.error], [[], null]);
    const b = await conn.checkNames(["carol", "BOB", "dave"]);
    assert.deepEqual(S.asked.at(-1), ["dave"], "the cached ones aren't asked again");
    assert.deepEqual([...b.answers].sort(), [["bob", true], ["carol", false], ["dave", false]]);
    S.down = true;
    const c = await conn.checkNames(["erin"]);
    assert.deepEqual([[...c.answers], c.missing], [[], ["erin"]], "an outage: no answer, never read as free or as a member's");
    assert.match(String(c.error?.message), /503|down/);
    S.down = false;
    S.odd = true;
    assert.match(String((await conn.checkNames(["frank"])).error?.message), /isn't a handles answer/);
    // the name rule before a move fails closed on the same answer
    assert.match(await conn.handleGuard("frank", {}), /can't be checked with SendRH.com right now/);
    S.odd = false;
    // more names than one request takes go in several
    S.asked.length = 0;
    const many = Array.from({ length: 120 }, (_, i) => `name${i}`);
    const d = await conn.checkNames(many);
    assert.deepEqual(S.asked.map((x) => x.length), [50, 50, 20]);
    assert.equal(d.answers.size, 120);
  } finally {
    await S.close();
  }
});

test("sendrh connect (round 5, U8): a Send ID's own SendRH.com name is its member's whichever of its practice accounts carries the link", async () => {
  const S = await provider({ secret: SECRET, members: ["gwen"] });
  try {
    const { conn, vs, c } = setup(S);
    const v0 = vs.create("198.51.100.30").visitor; // browser 1: joins, no link
    const v1 = vs.create("198.51.100.31").visitor; // browser 2: linked as gwen, a wallet of the same Send ID
    c.accounts.set(1, { handle: "", wallets: [v0.address.toLowerCase(), v1.address.toLowerCase()] });
    c.of.set(v0.address.toLowerCase(), 1);
    c.of.set(v1.address.toLowerCase(), 1);
    vs.sendrhLink(v1, { sub: "sub-gwen", username: "gwen" }, "tag");
    assert.equal(await conn.handleGuard("Gwen", { visitor: v1 }), null, "the linked browser");
    assert.equal(await conn.handleGuard("GWEN", { visitor: v0 }), null, "the other browser: its Send ID's link counts");
    assert.equal(await conn.handleGuard("gwen", { account: 1 }), null, "the Send ID itself (the relay, the handle check after a move)");
    assert.deepEqual([...(await conn.ownNames({ account: 1 }))], ["gwen"]);
    // a stranger's Send ID: refused
    const v2 = vs.create("198.51.100.32").visitor;
    c.accounts.set(2, { handle: "", wallets: [v2.address.toLowerCase()] });
    c.of.set(v2.address.toLowerCase(), 2);
    assert.match(await conn.handleGuard("gwen", { visitor: v2 }), /belongs to a SendRH.com account/);
    assert.match(await conn.handleGuard("gwen", { account: 2 }), /belongs to a SendRH.com account/);
  } finally {
    await S.close();
  }
});

// Round 6 (V2, V5, C1): sendrh.com takes 120 handle checks a minute from the game (JustSendIt lib/oidc.js handlesApp), so
// a flood of fresh names before moves must neither use that up nor blind the name check after the fact.
test("sendrh connect (round 6, V5): a batch mixing cached names and names whose request fails answers the cached ones and names only the others as unanswered", async () => {
  const S = await provider({ secret: SECRET, members: ["bob"] });
  try {
    const { conn } = setup(S);
    await conn.checkNames(["bob", "coolname"]); // both answered and cached
    S.down = true;
    const r = await conn.checkNames(["coolname", "bob", "fresh_one", "fresh_two"]);
    assert.deepEqual([...r.answers].sort(), [["bob", true], ["coolname", false]], "the cached answers survive the failed request");
    assert.deepEqual(r.missing, ["fresh_one", "fresh_two"], "only the unanswered names wait");
    assert.ok(r.error);
  } finally {
    await S.close();
  }
});

test("sendrh connect (round 6, V2): new names checked before a move are limited per visitor, per network and per Send ID; cached names and names the contract refuses cost nothing", async () => {
  const S = await provider({ secret: SECRET, members: ["bob"] });
  try {
    let t = 1_000_000;
    const { conn } = setup(S, {}, { clock: () => t });
    const asker = { visitor: 7, ip: "ip:tagA" };
    for (let i = 0; i < FRESH_NAMES_PER_MIN.visitor; i++) assert.equal(await conn.handleGuard(`fresh${i}`, {}, { asker }), null);
    const asked = S.asked.length;
    assert.equal(await conn.handleGuard("fresh_more", {}, { asker }), TOO_MANY_NAMES, "past the visitor's new names a minute");
    assert.equal(S.asked.length, asked, "refused before anything is asked");
    assert.equal(await conn.handleGuard("fresh3", {}, { asker }), null, "a cached name costs no lookup");
    assert.match(await conn.handleGuard("BOB", {}, { asker: { visitor: 8, ip: "ip:tagA" } }), /belongs to a SendRH.com account/, "another visitor on the network still asks");
    // malformed, reserved, deleted-<n> and @send names: never asked about (the move's own preflight refuses them)
    for (const h of ["ab", "has space", "x".repeat(25), "Just_Send_It", "deleted-12", "s3nd"]) assert.equal(await conn.handleGuard(h, {}, { asker: { visitor: 9 } }), null, h);
    assert.equal(S.asked.length, asked + 1, "only the other visitor's one lookup reached sendrh.com");
    // the network's limit, over several visitors
    for (let i = 0; i < FRESH_NAMES_PER_MIN.ip - 1; i++) await conn.handleGuard(`net${i}`, {}, { asker: { visitor: 100 + i, ip: "ip:tagB" } });
    assert.equal(await conn.handleGuard("net_last", {}, { asker: { visitor: 200, ip: "ip:tagB" } }), null);
    assert.equal(await conn.handleGuard("net_over", {}, { asker: { visitor: 201, ip: "ip:tagB" } }), TOO_MANY_NAMES, "past the network's new names a minute");
    t += 60_000;
    assert.equal(await conn.handleGuard("fresh_more", {}, { asker }), null, "a minute later: room again");
  } finally {
    await S.close();
  }
});

test("sendrh connect (round 6, V2): the game sends sendrh.com at most HANDLES_PER_MIN handle checks in any minute, at most HANDLES_GUARD_PER_MIN of them for checks before a move; the rest is kept for the name check after the fact", async () => {
  const S = await provider({ secret: SECRET, members: [] });
  try {
    let t = 1_000_000;
    const { conn } = setup(S, {}, { clock: () => t });
    for (let i = 0; i < HANDLES_GUARD_PER_MIN; i++) assert.equal(await conn.handleGuard(`gname${i}`, {}), null);
    assert.match(await conn.handleGuard("g_over", {}), /can't be checked with SendRH.com right now/, "the guard's share is used up: refused for now");
    assert.equal(S.asked.length, HANDLES_GUARD_PER_MIN, "...without a request");
    const left = HANDLES_PER_MIN - HANDLES_GUARD_PER_MIN;
    for (let i = 0; i < left; i++) assert.equal((await conn.checkNames([`wname${i}`])).missing.length, 0, "the name check's share is still there");
    const over = await conn.checkNames(["w_over"]);
    assert.deepEqual(over.missing, ["w_over"], "past the whole ceiling: unanswered, nothing sent");
    assert.equal(over.error?.local, true);
    assert.equal(S.asked.length, HANDLES_PER_MIN);
    t += 30_000;
    assert.deepEqual((await conn.checkNames(["w_over"])).missing, ["w_over"], "a sliding minute: half a minute later, still full");
    t += 30_001;
    assert.deepEqual((await conn.checkNames(["w_over"])).missing, [], "a whole minute later: room");
  } finally {
    await S.close();
  }
});


// --- posting a picture or clip to the member's Send Wall (POST /api/sendrh/post → sendrh.com POST /oauth/wall) ---------
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), randomBytes(200)]);
const WEBM = Buffer.concat([Buffer.from("1a45dfa3", "hex"), randomBytes(300)]);
/** A browser's POST of a picture or clip: the raw bytes, their type, the caption in X-Caption. */
function postReq(cookie, body, { type = "image/png", caption = "", length = body.length, site = "same-origin", ip = "203.0.113.9" } = {}) {
  const r = Readable.from([body]);
  r.headers = { cookie, "content-type": type, "content-length": String(length), "x-caption": encodeURIComponent(caption), "sec-fetch-site": site };
  r.ip = ip;
  return r;
}
const visitorJar = (cb) => cookiesOut(cb).find((x) => x.startsWith(VISITOR_COOKIE + "=") && !x.startsWith(VISITOR_COOKIE + "=;")).split(";")[0];
const posted = async (conn, vs, req) => {
  const res = resOf();
  await conn.post(req, res, (r) => vs.current(r), req.ip);
  return { status: res.status, body: JSON.parse(res.body) };
};

test("sendrh post: a member who ticked posting sends a picture to sendrh.com's /oauth/wall, with the game's secret and their id there", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    const { cb } = await signIn(S, conn, vs, alice, "", "openid send.handle send.id send.power send.post");
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    const link = vs.sendrhLinkOf(v.id);
    assert.equal(link.post_ok, 1);
    assert.ok(link.post_sub && !link.post_sub.includes(alice.sub), "the id is kept sealed, never in the clear");
    const me = resOf();
    await conn.me(reqOf(jarV), me, (r) => vs.current(r));
    assert.equal(JSON.parse(me.body).canPost, true);
    const r = await posted(conn, vs, postReq(jarV, PNG, { caption: "  Sunset at the Forge 🌅 " }));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, url: `${S.base}/u/Alice#p1` });
    const call = S.calls.find((x) => x.path === "/oauth/wall");
    assert.ok(call.auth.startsWith("Basic "), "client_secret_basic");
    assert.equal(call.type, "application/json");
    assert.equal(call.origin, null, "server to server");
    assert.deepEqual(S.posts[0], { sub: alice.sub, text: "Sunset at the Forge 🌅", media: "data:image/png;base64," + PNG.toString("base64") });
    const clip = await posted(conn, vs, postReq(jarV, WEBM, { type: "video/webm;codecs=vp9" }));
    assert.equal(clip.status, 200);
    assert.match(S.posts[1].media, /^data:video\/webm;base64,/);
  } finally {
    await S.close();
  }
});

test("sendrh post: refused before anything leaves the game (not connected, posting not allowed, the type, the bytes, the size, the caption, another site)", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    // connected without ticking posting
    const { cb } = await signIn(S, conn, vs, alice, "", "openid send.handle send.id send.power");
    const jarA = visitorJar(cb);
    await assert.rejects(posted(conn, vs, postReq(jarA, PNG)), (e) => e.status === 403 && e.extra?.allow === true && e.message === POST_ALLOW_AGAIN);
    // a practice account with no SendRH.com link
    const fresh = vs.create("tag-x").setCookie.split(";")[0];
    await assert.rejects(posted(conn, vs, postReq(fresh, PNG)), (e) => e.status === 403 && e.extra?.connect === true);
    await assert.rejects(posted(conn, vs, postReq("", PNG)), (e) => e.status === 401);
    // now allowed: the checks on what is sent
    await signIn(S, conn, vs, alice, jarA, "openid send.post"); // the same browser: its link now allows posting
    const jarB = jarA;
    await assert.rejects(posted(conn, vs, postReq(jarB, PNG, { type: "image/gif" })), (e) => e.status === 415);
    for (const type of ["constructor", "__proto__", "tostring", "hasOwnProperty"]) await assert.rejects(posted(conn, vs, postReq(jarB, PNG, { type, length: 90 * 1048576 })), (e) => e.status === 415, type);
    await assert.rejects(posted(conn, vs, postReq(jarB, Buffer.from("<html>not a png</html>"))), (e) => e.status === 400);
    await assert.rejects(posted(conn, vs, postReq(jarB, PNG, { length: 9 * 1048576 })), (e) => e.status === 413);
    await assert.rejects(posted(conn, vs, postReq(jarB, WEBM, { type: "video/webm", length: 17 * 1048576 })), (e) => e.status === 413);
    await assert.rejects(posted(conn, vs, postReq(jarB, PNG, { caption: "x".repeat(CAPTION_MAX + 1) })), (e) => e.status === 400);
    await assert.rejects(posted(conn, vs, postReq(jarB, PNG, { site: "cross-site" })), (e) => e.status === 403);
    assert.equal(S.posts.length, 0, "nothing reached sendrh.com");
  } finally {
    await S.close();
  }
});

test("sendrh post: sendrh.com's not_allowed forgets the permission here; needs_proof and the game's own limits say so", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    const { cb } = await signIn(S, conn, vs, alice, "", "openid send.handle send.post");
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    S.wall = "needs_proof";
    await assert.rejects(posted(conn, vs, postReq(jarV, PNG)), (e) => e.status === 403 && e.extra?.proof === true && /\$100/.test(e.message));
    assert.equal(vs.sendrhLinkOf(v.id).post_ok, 1, "the $100 check doesn't take the permission away");
    S.wall = "not_allowed";
    await assert.rejects(posted(conn, vs, postReq(jarV, PNG, { ip: "198.51.100.1" })), (e) => e.status === 403 && e.extra?.allow === true);
    assert.equal(vs.sendrhLinkOf(v.id).post_ok, 0);
    assert.equal(vs.sendrhLinkOf(v.id).post_sub, null, "forgotten: the next post asks to allow it again");
    // the per-visitor limit in ten minutes
    await signIn(S, conn, vs, alice, jarV, "openid send.handle send.post");
    S.wall = "ok";
    let n = 0;
    for (; n < POST_LIMITS.visitor10m + 1; n++) {
      try {
        await posted(conn, vs, postReq(jarV, PNG, { ip: `198.51.100.${10 + n}` }));
      } catch (e) {
        assert.equal(e.status, 429);
        break;
      }
    }
    assert.ok(n <= POST_LIMITS.visitor10m, `stopped within ${POST_LIMITS.visitor10m} posts (the two refused above count)`);
  } finally {
    await S.close();
  }
});

test("sendrh connect: back=world (a picture's Connect, js/capture.js) comes back to the 3D world", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    const start = resOf();
    conn.start({ ...reqOf(), url: "/api/sendrh/connect?back=world" }, start);
    const { code, state } = S.allow(start.headers.Location, alice);
    const cb = resOf();
    await conn.callback(reqOf(jar(start)), cb, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=${state}`), ctxOf(vs));
    assert.equal(landed(cb), "/world said ok");
  } finally {
    await S.close();
  }
});

test("the connect log names the device coarsely: an iPhone's Safari, an iPad, an app's web view", () => {
  const of = (ua) => deviceOf({ headers: { "user-agent": ua } });
  assert.equal(of("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"), "iPhone, Safari");
  assert.equal(of("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"), "iPhone, an app's web view");
  assert.equal(of("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1"), "iPhone, another browser's iOS app");
  assert.equal(of("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"), "Mac or iPad, Safari");
  assert.equal(of(""), "other, a browser");
});

// --- "Connect wallet (SendRH account)": the wallet signs here, sendrh.com names its member (POST /oauth/wallet) -------------
function walletReq(cookie, body, { site = "same-origin", ip = "203.0.113.30" } = {}) {
  const r = Readable.from([Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]);
  r.headers = { cookie, "content-type": "application/json", "sec-fetch-site": site, "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" };
  r.ip = ip;
  return r;
}
/** The page's two steps: the message for `wallet`, then its signature (`sign` may sign something else, or with another key). */
async function walletFlow(conn, vs, wallet, { cookie = "", sign = (m) => wallet.signMessage(m), body = null, ip } = {}) {
  const start = resOf();
  conn.walletStart({ headers: { cookie, "sec-fetch-site": "same-origin" } }, start, new URL(`https://play.example.test/api/sendrh/wallet?address=${wallet.address}`), ip ?? "203.0.113.30");
  const { message } = JSON.parse(start.body);
  const jarIn = [cookie, jar(start)].filter(Boolean).join("; ");
  const res = resOf();
  await conn.walletSignIn(walletReq(jarIn, body ?? { address: wallet.address, message, signature: await sign(message) }, ip ? { ip } : {}), res, ctxOf(vs));
  return { start, message, res, out: JSON.parse(res.body), jarIn };
}

test("sendrh wallet: the wallet the SendRH.com account was made with signs a message for this game here; sendrh.com names the member and the browser is linked, with no trip there", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, cfg } = setup(S);
    const w = Wallet.createRandom();
    S.wallets.set(w.address.toLowerCase(), { claims: alice, scope: "openid send.handle send.id send.power send.post" });
    const { start, message, res, out } = await walletFlow(conn, vs, w);
    // the message: EIP-4361 for this game's own host, the wallet, Robinhood Chain, a nonce, five minutes
    const lines = message.split("\n");
    assert.equal(lines[0], "play.example.test wants you to sign in with your Ethereum account:");
    assert.equal(lines[1], w.address);
    assert.match(message, /\nURI: https:\/\/play\.example\.test\nVersion: 1\nChain ID: 4663\nNonce: [0-9a-f]{24}\nIssued At: \S+\nExpiration Time: \S+\nResources:\n- http:\/\/127\.0\.0\.1:\d+$/);
    assert.match(message, /never moves funds and grants no token approvals/);
    const sealed = cookiesOut(start).find((c) => c.startsWith("forge_wallet="));
    assert.match(sealed, new RegExp(`Path=/api/sendrh; HttpOnly; SameSite=Strict; Max-Age=${WALLET_MSG_S}; Secure`));
    assert.ok(!sealed.includes(w.address.slice(2)) && !sealed.toLowerCase().includes(w.address.slice(2).toLowerCase()), "the wallet is sealed, never in the clear");
    // sendrh.com was asked server to server, with the game's secret and its scope
    assert.equal(out.outcome, "ok");
    const call = S.calls.find((x) => x.path === "/oauth/wallet");
    assert.ok(call.auth.startsWith("Basic ") && call.type === "application/json" && call.origin === null);
    assert.deepEqual(Object.keys(S.walletAsks[0]).sort(), ["address", "message", "scope", "signature"]);
    assert.equal(S.walletAsks[0].scope, cfg.connect.scope);
    // linked as the trip links: a practice account in their name, the outcome cookie for the page, the message cookie spent
    const jarV = visitorJar(res);
    const v = vs.current(reqOf(jarV));
    const link = vs.sendrhLinkOf(v.id);
    assert.equal(link.username, "Alice");
    assert.equal(link.send_no, 7);
    assert.equal(link.post_ok, 1, "send.post ticked there: posting allowed here");
    assert.equal(outcomeOf(res), "ok");
    assert.ok(cookiesOut(res).some((c) => /^forge_wallet=;.*Max-Age=0/.test(c)));
    // the same member from another browser by their wallet: signed in to that practice account, not a second one
    const again = await walletFlow(conn, vs, w);
    assert.equal(again.out.outcome, "ok");
    assert.equal(vs.current(reqOf(visitorJar(again.res))).id, v.id);
  } finally {
    await S.close();
  }
});

test("sendrh wallet: what sendrh.com says comes back as a code the page words (consent, none, bad, expired, busy); nothing is linked", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    const [ask, twoStep, nobody, other] = [Wallet.createRandom(), Wallet.createRandom(), Wallet.createRandom(), Wallet.createRandom()];
    S.wallets.set(ask.address.toLowerCase(), { answer: "consent_required" });
    S.wallets.set(twoStep.address.toLowerCase(), { answer: "login_required" });
    assert.equal((await walletFlow(conn, vs, ask)).out.outcome, "consent", "not let in yet: the usual trip, once");
    assert.equal((await walletFlow(conn, vs, twoStep)).out.outcome, "consent", "a second step: the usual trip");
    const none = await walletFlow(conn, vs, nobody);
    assert.deepEqual(none.out, { outcome: "none" });
    const forged = await walletFlow(conn, vs, nobody, { sign: (m) => other.signMessage(m) });
    assert.equal(forged.out.outcome, "bad");
    assert.match(forged.out.text, /not this wallet's/);
    S.down = true;
    assert.equal((await walletFlow(conn, vs, nobody)).out.outcome, "busy");
    S.down = false;
    for (const r of [none, forged]) assert.equal(visitorJar2(r.res), null, "no practice account made");
  } finally {
    await S.close();
  }
});

test("sendrh wallet: refused before sendrh.com is asked: no message cookie, another message, another wallet, a stale message, a reused one, another site, too many", async () => {
  const S = await provider({ secret: SECRET });
  let t = Date.now();
  try {
    const { conn, vs } = setup(S, {}, { clock: () => t });
    const w = Wallet.createRandom();
    S.wallets.set(w.address.toLowerCase(), { claims: alice });
    const asks = () => S.calls.filter((x) => x.path === "/oauth/wallet").length;
    const noCookie = resOf();
    const m0 = "play.example.test wants you to sign in with your Ethereum account:\n" + w.address;
    await conn.walletSignIn(walletReq("", { address: w.address, message: m0, signature: await w.signMessage(m0) }), noCookie, ctxOf(vs));
    assert.equal(JSON.parse(noCookie.body).outcome, "expired");
    const changed = await walletFlow(conn, vs, w, { body: null, sign: (m) => w.signMessage(m) }).then(async (f) => {
      const res = resOf();
      const message = f.message.replace("Sendy Universe", "Evil Game");
      await conn.walletSignIn(walletReq(f.jarIn, { address: w.address, message, signature: await w.signMessage(message) }), res, ctxOf(vs));
      return JSON.parse(res.body);
    });
    assert.equal(changed.outcome, "expired", "only the message this page was given");
    const before = asks();
    const start = resOf();
    conn.walletStart({ headers: { "sec-fetch-site": "same-origin" } }, start, new URL(`https://play.example.test/api/sendrh/wallet?address=${w.address}`), "203.0.113.31");
    const { message } = JSON.parse(start.body);
    const other = Wallet.createRandom();
    const swap = resOf();
    await conn.walletSignIn(walletReq(jar(start), { address: other.address, message, signature: await other.signMessage(message) }, { ip: "203.0.113.31" }), swap, ctxOf(vs));
    assert.equal(JSON.parse(swap.body).outcome, "expired", "the message names one wallet");
    t += WALLET_MSG_S * 1000 + 1;
    const stale = resOf();
    await conn.walletSignIn(walletReq(jar(start), { address: w.address, message, signature: await w.signMessage(message) }, { ip: "203.0.113.31" }), stale, ctxOf(vs));
    assert.equal(JSON.parse(stale.body).outcome, "expired", "five minutes at most");
    assert.equal(asks(), before, "none of those reached sendrh.com");
    // the same message and signature twice: sendrh.com spends its nonce, so the second is refused there
    const once = await walletFlow(conn, vs, w, { ip: "203.0.113.32" });
    const res2 = resOf();
    await conn.walletSignIn(walletReq(once.jarIn, { address: w.address, message: once.message, signature: await w.signMessage(once.message) }, { ip: "203.0.113.32" }), res2, ctxOf(vs));
    assert.equal(once.out.outcome, "ok");
    assert.equal(JSON.parse(res2.body).outcome, "expired");
    await assert.rejects(() => conn.walletSignIn(walletReq("", {}, { site: "cross-site" }), resOf(), ctxOf(vs)), /from the game itself/);
    assert.throws(() => conn.walletStart({ headers: { "sec-fetch-site": "cross-site" } }, resOf(), new URL("https://x/api/sendrh/wallet?address=" + w.address), "203.0.113.33"), /from the game itself/);
    assert.throws(() => conn.walletStart({ headers: {} }, resOf(), new URL("https://x/api/sendrh/wallet?address=0x12"), "203.0.113.33"), /isn't a wallet address/);
    for (let i = 0; i < WALLET_PER_MIN; i++) conn.walletStart({ headers: {} }, resOf(), new URL("https://x/api/sendrh/wallet?address=" + w.address), "203.0.113.34");
    assert.throws(() => conn.walletStart({ headers: {} }, resOf(), new URL("https://x/api/sendrh/wallet?address=" + w.address), "203.0.113.34"), /wait a minute/);
  } finally {
    await S.close();
  }
});
const visitorJar2 = (res) => cookiesOut(res).find((x) => x.startsWith(VISITOR_COOKIE + "=") && !x.startsWith(VISITOR_COOKIE + "=;")) ?? null;

// --- the member's SendRH.com profile picture (owner, 2026-12-04) ------------------------------------------------------
/** A response that keeps the bytes written (the picture route writes a Buffer). */
const binOf = () => {
  const r = { status: 0, headers: {}, body: null };
  r.writeHead = (st, hd = {}) => ((r.status = st), (r.headers = hd), r);
  r.end = (b) => ((r.body = b ?? null), r);
  return r;
};
const served = async (conn, name, { ip = "203.0.113.70", method = "GET" } = {}) => {
  const res = binOf();
  try {
    await conn.picture({ method, headers: {} }, res, name, ip);
  } catch (e) {
    return { status: e.status ?? 500, error: e.message };
  }
  return res;
};
const meOf = async (conn, vs, jarV) => {
  const me = resOf();
  await conn.me(reqOf(jarV), me, (r) => vs.current(r));
  return JSON.parse(me.body);
};

test("sendrh picture: the trip brings the member's SendRH.com picture; the game serves it from here, checked, and me and the badge name that address", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c } = setup(S);
    S.pictures.set("aBc123_-.png", { body: PNG });
    const { cb } = await signIn(S, conn, vs, { ...alice, picture: `${S.base}/uploads/aBc123_-.png` }, "", "openid send.handle send.picture send.id send.power");
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    assert.equal(vs.sendrhLinkOf(v.id).picture, "aBc123_-.png", "the name only");
    const me = await meOf(conn, vs, jarV);
    assert.equal(me.picture, "/api/sendrh/picture/aBc123_-.png");
    assert.equal(me.pictureAgain, false);
    assert.equal((await conn.badgeOf(c.of.get(v.address.toLowerCase()))).picture, "/api/sendrh/picture/aBc123_-.png", "others see it (the badge)");
    // served from here: its bytes, the type its bytes say, kept by the browser only, never run as anything else
    const r = await served(conn, "aBc123_-.png");
    assert.equal(r.status, 200);
    assert.ok(Buffer.compare(r.body, PNG) === 0);
    assert.equal(r.headers["Content-Type"], "image/png");
    assert.equal(r.headers["Cache-Control"], "private, max-age=86400");
    assert.equal(r.headers["X-Content-Type-Options"], "nosniff");
    assert.match(r.headers["Content-Security-Policy"], /default-src 'none'; sandbox/);
    const reads = S.calls.filter((x) => x.path === "/uploads/aBc123_-.png");
    assert.equal(reads.length, 1);
    assert.equal(reads[0].auth, "", "no secret goes with a picture read");
    assert.match(reads[0].ua, /^SendDiamondForge\//);
    // a second look is answered from memory
    assert.equal((await served(conn, "aBc123_-.png")).status, 200);
    assert.equal(S.calls.filter((x) => x.path === "/uploads/aBc123_-.png").length, 1);
    // they take the picture off at sendrh.com (or untick it): the next sign-in clears it here, and it's no longer served
    await signIn(S, conn, vs, alice, jarV, "openid send.handle send.id send.power");
    assert.equal(vs.sendrhLinkOf(v.id).picture, null);
    const after = await meOf(conn, vs, jarV);
    assert.deepEqual([after.picture, after.pictureAgain], [null, false], "no picture, and nothing asks them again: the default shows");
    assert.equal((await served(conn, "aBc123_-.png")).status, 404, "a name no link holds now");
    assert.equal(conn.picturesKept(), 0, "and it's forgotten here");
  } finally {
    await S.close();
  }
});

test("sendrh picture: a link from before asks to sign in again; a wallet answer without the box keeps that; one with it brings the picture", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    // linked before the game asked for send.picture: no picture, "sign in again"
    const old = vs.sendrhLink(null, { sub: alice.sub, username: "Alice", send_no: 7 }, "203.0.113.71");
    const jarOld = old.setCookie.split(";")[0];
    assert.deepEqual(((m) => [m.picture, m.pictureAgain])(await meOf(conn, vs, jarOld)), [null, true]);
    // by their wallet, with consent from before (sendrh.com never showed the box): still asked to sign in again
    const w = Wallet.createRandom();
    S.wallets.set(w.address.toLowerCase(), { claims: alice, scope: "openid send.handle send.id send.power" });
    const a = await walletFlow(conn, vs, w);
    assert.equal(a.out.outcome, "ok");
    const jarA = visitorJar(a.res);
    assert.equal(vs.current(reqOf(jarA)).id, old.visitor.id);
    assert.deepEqual(((m) => [m.picture, m.pictureAgain])(await meOf(conn, vs, jarA)), [null, true]);
    // once they ticked it there, the wallet answer carries the scope and the claim
    S.pictures.set("w1.webp", { body: Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), randomBytes(32)]) });
    S.wallets.set(w.address.toLowerCase(), { claims: { ...alice, picture: `${S.base}/uploads/w1.webp` }, scope: "openid send.handle send.picture send.id send.power" });
    const b = await walletFlow(conn, vs, w);
    const jarB = visitorJar(b.res);
    assert.deepEqual(((m) => [m.picture, m.pictureAgain])(await meOf(conn, vs, jarB)), ["/api/sendrh/picture/w1.webp", false]);
    assert.equal((await served(conn, "w1.webp")).headers["Content-Type"], "image/webp");
    // a member who unticks it later: a wallet answer without the scope clears the picture, and the default shows (no nag)
    S.wallets.set(w.address.toLowerCase(), { claims: alice, scope: "openid send.handle send.id send.power" });
    const c2 = await walletFlow(conn, vs, w);
    assert.deepEqual(((m) => [m.picture, m.pictureAgain])(await meOf(conn, vs, visitorJar(c2.res))), [null, false]);
    // a game whose scope doesn't ask for the picture never asks anyone to sign in again for it
    const { conn: conn2, vs: vs2 } = setup(S, { SENDRH_SCOPE: "openid send.handle send.id send.power" });
    const o2 = vs2.sendrhLink(null, { sub: "sub-bob-" + "b".repeat(40), username: "Bob" }, "203.0.113.72");
    assert.equal((await meOf(conn2, vs2, o2.setCookie.split(";")[0])).pictureAgain, false);
  } finally {
    await S.close();
  }
});

test("sendrh picture: only sendrh.com's own uploads, only images, at most PICTURE_MAX; reads are limited; nothing else is fetched", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs } = setup(S);
    // a claim anywhere but sendrh.com's /uploads/ is dropped, never stored
    for (const [i, pic] of [`https://elsewhere.example/uploads/a.png`, `${S.base}/u/Alice.png`, `${S.base}/uploads/a.png?x=1`, `${S.base}/uploads/../a.png`, `${S.base}/uploads/a.svg`, `${S.base}/uploads/sub/a.png`, "data:image/png;base64,AAAA", 42].entries()) {
      const { cb } = await signIn(S, conn, vs, { ...alice, sub: `sub-${i}-` + "c".repeat(40), picture: pic });
      assert.equal(vs.sendrhLinkOf(vs.current(reqOf(visitorJar(cb))).id).picture, null, String(pic));
    }
    // a name no link holds is never fetched
    S.pictures.set("nobody.png", { body: PNG });
    assert.equal((await served(conn, "nobody.png")).status, 404);
    assert.equal((await served(conn, "../etc/passwd")).status, 404);
    assert.ok(!S.calls.some((x) => x.path.startsWith("/uploads/")), "nothing was read from sendrh.com");
    const link = (name, i) => vs.sendrhLink(null, { sub: `sub-pic-${i}-` + "d".repeat(40), username: "", picture: name, pictureAsked: true }, "203.0.113.73");
    // not an image by its bytes (whatever its name and header say), or too big (by its header or by what arrives)
    S.pictures.set("html.png", { body: Buffer.from("<html><script>alert(1)</script></html>"), type: "image/png" });
    S.pictures.set("svg.gif", { body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), type: "image/gif" });
    S.pictures.set("big.png", { body: Buffer.concat([PNG, Buffer.alloc(PICTURE_MAX)]) });
    S.pictures.set("liar.png", { body: Buffer.concat([PNG, Buffer.alloc(PICTURE_MAX)]), length: 100 });
    for (const [i, name] of ["html.png", "svg.gif", "big.png", "missing.png"].entries()) link(name, i);
    for (const name of ["html.png", "svg.gif", "big.png"]) assert.equal((await served(conn, name)).status, 502, name);
    assert.equal((await served(conn, "missing.png")).status, 404, "gone at sendrh.com");
    assert.equal(conn.picturesKept(), 0);
    assert.deepEqual([pictureType(PNG), pictureType(Buffer.from("GIF89a......")), pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), pictureType(Buffer.from("<svg"))], ["image/png", "image/gif", null, null].map((x, i) => (i === 2 ? "image/jpeg" : x)));
    // reads from sendrh.com are limited per network (a picture in memory isn't one)
    for (let i = 0; i < PICTURE_FETCH_PER_MIN.ip + 2; i++) {
      S.pictures.set(`n${i}.png`, { body: PNG });
      link(`n${i}.png`, 100 + i);
    }
    const st = [];
    for (let i = 0; i < PICTURE_FETCH_PER_MIN.ip + 2; i++) st.push((await served(conn, `n${i}.png`, { ip: "203.0.113.74" })).status);
    assert.ok(st.slice(0, PICTURE_FETCH_PER_MIN.ip - 10).every((x) => x === 200), String(st));
    assert.equal(st.at(-1), 429);
    assert.equal((await served(conn, "n0.png", { ip: "203.0.113.74" })).status, 200, "from memory: no read");
    assert.ok(PICTURE_CACHE_BYTES >= 4 * PICTURE_MAX, "room for a few at the most");
  } finally {
    await S.close();
  }
});

// --- the Send Power plan (2026-12-04): Send Power is SendRH.com's alone, kept live with a sealed refresh token --------
const LIVE_SCOPE = "openid send.handle send.picture send.id send.power send.play send.post offline_access";
const at = (S, path) => S.calls.filter((x) => x.path === path).length;

test("sendrh live: the trip keeps a sealed refresh token; Send Power is read again from SendRH.com at most every 10 minutes", async () => {
  const S = await provider({ secret: SECRET });
  try {
    let t = Date.now();
    const clock = () => t;
    const { conn, vs, c, cfg } = setup(S, {}, { clock });
    assert.match(cfg.connect.scope, /\boffline_access\b/, "the game asks for it");
    const member = { ...alice };
    const { cb } = await signIn(S, conn, vs, member, "", LIVE_SCOPE);
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    const link = vs.sendrhLinkOf(v.id);
    assert.ok(link.refresh, "kept");
    const issued = [...S.refresh.keys()][0];
    assert.ok(!link.refresh.includes(issued), "sealed: never in the clear");
    assert.equal(vs.sendrhRefreshOf(v.id), issued);
    let me = await meOf(conn, vs, jarV);
    assert.deepEqual([me.points, me.live, me.reconnect], [1234, true, false]);
    // SendRH.com's number moves: not read again before 10 minutes are up
    member.send_power = 2000;
    member.send_level = 4;
    const tokens = at(S, "/oauth/token"), infos = at(S, "/oauth/userinfo");
    t += 9 * 60_000;
    assert.equal((await meOf(conn, vs, jarV)).points, 1234);
    assert.equal(await conn.badgeOf(c.of.get(v.address.toLowerCase())).then((b) => b.points), 1234);
    assert.deepEqual([at(S, "/oauth/token"), at(S, "/oauth/userinfo")], [tokens, infos], "nothing asked of SendRH.com");
    // past 10 minutes: one refresh (rotated: the new token sealed in place), one userinfo
    t += 61_000;
    me = await meOf(conn, vs, jarV);
    assert.deepEqual([me.points, me.level, me.live], [2000, 4, true]);
    assert.deepEqual([at(S, "/oauth/token") - tokens, at(S, "/oauth/userinfo") - infos], [1, 1]);
    assert.notEqual(vs.sendrhRefreshOf(v.id), issued, "rotated");
    assert.equal(S.refresh.get(issued).used, true);
    // the access token lasts its hour: the next read 10 minutes on is userinfo alone
    member.send_power = 2500;
    t += 10 * 60_000 + 1;
    assert.equal((await meOf(conn, vs, jarV)).points, 2500);
    assert.deepEqual([at(S, "/oauth/token") - tokens, at(S, "/oauth/userinfo") - infos], [1, 2]);
    // the world's looks ask through the badge: a read that is due starts there, and the badge shows it next
    member.send_power = 3000;
    t += 10 * 60_000 + 1;
    const account = c.of.get(v.address.toLowerCase());
    t += 61_000; // (past the badge's minute)
    await conn.badgeOf(account);
    await new Promise((r) => setTimeout(r, 50));
    t += 61_000;
    assert.deepEqual(await conn.badgeOf(account), { site: "sendrh.com", sendNo: 7, points: 3000, level: 4, title: "Sender", live: true });
    // two asks at once make one read: a refresh token is good for one use
    member.send_power = 3100;
    t += 11 * 60_000;
    const before = at(S, "/oauth/userinfo");
    const [r1, r2] = await Promise.all([conn.live(v.id), conn.live(v.id)]);
    assert.equal(r1.points, 3100);
    assert.equal(r2.points, 3100);
    assert.equal(at(S, "/oauth/userinfo") - before, 1);
  } finally {
    await S.close();
  }
});

test("sendrh live: SendRH.com refusing the token (revoked, past 30 days, used twice) drops it: the last number stands, with Reconnect", async () => {
  const S = await provider({ secret: SECRET });
  try {
    let t = Date.now();
    const { conn, vs } = setup(S, {}, { clock: () => t });
    const member = { ...alice };
    const { cb } = await signIn(S, conn, vs, member, "", LIVE_SCOPE);
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    // SendRH.com down: the token is kept, the last number stands, and it isn't asked again for 10 minutes
    S.refreshDown = true;
    member.send_power = 9000;
    t += 10 * 60_000 + 1;
    let me = await meOf(conn, vs, jarV);
    assert.deepEqual([me.points, me.live, me.reconnect], [1234, true, false]);
    const tries = at(S, "/oauth/token");
    t += 5 * 60_000;
    await meOf(conn, vs, jarV);
    assert.equal(at(S, "/oauth/token"), tries, "a failure waits its 10 minutes too");
    // the member revokes the game at SendRH.com (the chain ends): dropped, the last number with Reconnect
    S.refreshDown = false;
    for (const r of S.refresh.values()) r.chain.revoked = true;
    t += 5 * 60_000 + 1;
    me = await meOf(conn, vs, jarV);
    assert.deepEqual([me.points, me.live, me.reconnect], [1234, false, true]);
    assert.equal(vs.sendrhLinkOf(v.id).refresh, null);
    // nothing more is asked of SendRH.com for this member until they reconnect
    const after = S.calls.length;
    t += 60 * 60_000;
    await meOf(conn, vs, jarV);
    assert.equal(S.calls.length, after);
    // Reconnect (?live=1): SendRH.com shows its boxes again, so "Stay up to date" can be ticked this time
    const res = resOf();
    conn.start({ ...reqOf(jarV), url: "/api/sendrh/connect?back=idoffice&live=1" }, res);
    assert.equal(new URL(res.headers.Location).searchParams.get("prompt"), "consent");
    // the trip with the box ticked: live again, with the new number
    await signIn(S, conn, vs, member, jarV, LIVE_SCOPE);
    me = await meOf(conn, vs, jarV);
    assert.deepEqual([me.points, me.live, me.reconnect], [9000, true, false]);
  } finally {
    await S.close();
  }
});

test("sendrh live: a member linked before the change (no refresh token) keeps the number from the last sign-in, with Reconnect; a wallet sign-in keeps the token a trip gave", async () => {
  const S = await provider({ secret: SECRET });
  try {
    let t = Date.now();
    const { conn, vs } = setup(S, {}, { clock: () => t });
    const { cb } = await signIn(S, conn, vs, alice, "", "openid send.handle send.id send.power");
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    t += 60 * 60_000;
    const calls = S.calls.length;
    const me = await meOf(conn, vs, jarV);
    assert.deepEqual([me.points, me.live, me.reconnect], [1234, false, true]);
    assert.equal(S.calls.length, calls, "nothing to read it with");
    assert.equal(await conn.live(v.id).then((l) => l.points), 1234);
    // a trip with the box ticked, then a wallet sign-in (no tokens come that way): the trip's token stays
    await signIn(S, conn, vs, alice, jarV, LIVE_SCOPE);
    const rt = vs.sendrhRefreshOf(v.id);
    vs.sendrhLink(v, { ...alice, sub: alice.sub, send_no: 7, username: "Alice", points: 1234, level: 3 }, "ip", { keep: true });
    assert.equal(vs.sendrhRefreshOf(v.id), rt);
  } finally {
    await S.close();
  }
});

test("sendrh live: no page can raise Send Power: only SendRH.com's own answers are ever written", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, P } = setup(S);
    // a wallet sign-in whose body claims a number: the game sends sendrh.com only the address, message, signature and scope
    const w = Wallet.createRandom();
    S.wallets.set(w.address.toLowerCase(), { claims: { ...alice, sub: "sub-w-" + "w".repeat(40), send_power: 77 } });
    const f = await walletFlow(conn, vs, w, { body: null });
    assert.equal(f.out.outcome, "ok");
    const start = resOf();
    const w2 = Wallet.createRandom();
    S.wallets.set(w2.address.toLowerCase(), { claims: { ...alice, sub: "sub-x-" + "x".repeat(40), preferred_username: "Bo", send_power: 88 } });
    conn.walletStart({ headers: { "sec-fetch-site": "same-origin" } }, start, new URL(`https://play.example.test/api/sendrh/wallet?address=${w2.address}`), "203.0.113.40");
    const { message } = JSON.parse(start.body);
    const res = resOf();
    await conn.walletSignIn(walletReq(jar(start), { address: w2.address, message, signature: await w2.signMessage(message), send_power: 999999, points: 999999, level: 380 }, { ip: "203.0.113.40" }), res, ctxOf(vs));
    assert.equal(JSON.parse(res.body).outcome, "ok");
    assert.deepEqual(Object.keys(S.walletAsks.at(-1)).sort(), ["address", "message", "scope", "signature"]);
    const v = vs.current(reqOf(jar(res)));
    assert.equal(vs.sendrhLinkOf(v.id).points, 88, "SendRH.com's number, never the body's");
    // the me route reads nothing from the request but who it is
    const me = resOf();
    await conn.me({ ...reqOf(jar(res)), url: "/api/sendrh/me?points=999999" }, me, (r) => vs.current(r));
    assert.equal(JSON.parse(me.body).points, 88);
    // in the code, the link's Send Power is written in two places only, each from SendRH.com's answer
    const visitorsSrc = readFileSync(new URL("../visitors.mjs", import.meta.url), "utf8");
    const writes = [...visitorsSrc.matchAll(/(?:UPDATE sendrh_links SET[^"]*\bpoints = \?|INSERT INTO sendrh_links \([^)]*\bpoints\b)/g)];
    assert.equal(writes.length, 4, "sendrhLink's update and insert, sendrhLive's read, and sendrhPoints (a match's answer)");
    const connectSrc = readFileSync(new URL("../sendrh-connect.mjs", import.meta.url), "utf8");
    assert.deepEqual([...connectSrc.matchAll(/sendrhLive\([^)]*seen:\s*\{([^}]*)\}/g)].map((m) => m[1].trim()), ["points: c.points, level: c.level, title: c.title"]);
    assert.match(connectSrc, /const c = claims\(j\);\n\s*visitors\(\)\.sendrhLive/, "what was read from userinfo");
    void P;
  } finally {
    await S.close();
  }
});

test("sendrh verified: one box asked on a trip of its own says who may make a world; nothing else of the link moves", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c } = setup(S);
    assert.equal(await conn.verifiedOf({ account: 4242 }), "connect", "a Send ID nobody connected");
    assert.equal(await conn.verifiedOf({ visitorId: null }), "connect");
    const { start, cb } = await signIn(S, conn, vs, { ...alice }, "", LIVE_SCOPE);
    assert.doesNotMatch(new URL(start.headers.Location).searchParams.get("scope"), /verified/, "the sign-in itself asks nothing new");
    const jarV = visitorJar(cb);
    const v = vs.current(reqOf(jarV));
    const account = c.of.get(v.address.toLowerCase());
    const before = vs.sendrhLinkOf(v.id);
    assert.equal(await conn.verifiedOf({ account }), "share");
    /** The one-box trip, as sendrh.com answers it: their private id, and the yes or no when the box was ticked. */
    const ask = async (verified, { live = true, sub = alice.sub } = {}) => {
      const s = resOf();
      conn.start({ ...reqOf(jarV), url: `/api/sendrh/connect?back=worlds&only=verified${live ? "&live=1" : ""}` }, s);
      const u = new URL(s.headers.Location);
      assert.equal(u.searchParams.get("scope"), "openid send.verified");
      assert.equal(u.searchParams.get("prompt"), live ? "consent" : null);
      const { code, state } = S.allow(s.headers.Location, { sub, ...(verified === null ? {} : { send_verified: verified }) }, "openid send.verified");
      const back = resOf();
      await conn.callback(reqOf([jarV, jar(s)].join("; ")), back, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=${state}`), ctxOf(vs));
      assert.equal(back.headers.Location, "/worlds", "back on the Worlds page");
      return outcomeOf(back);
    };
    assert.equal(await ask(null), "unticked");
    assert.equal(await conn.verifiedOf({ account }), "share", "the box left unticked: still not told, never \"not verified\"");
    assert.equal(await ask(false), "ok");
    assert.equal(await conn.verifiedOf({ account }), "verify");
    assert.equal(await ask(true, { live: false }), "ok");
    assert.equal(await conn.verifiedOf({ account }), "ok");
    assert.equal(await conn.verifiedOf({ visitorId: v.id }), "ok", "by this browser's practice account too (another chain)");
    // signed in there as somebody else: nothing changes
    assert.equal(await ask(false, { sub: "sub-bob-" + "b".repeat(40) }), "taken-other");
    assert.equal(await conn.verifiedOf({ account }), "ok");
    const { verified, ...after } = vs.sendrhLinkOf(v.id);
    const { verified: was, ...same } = before;
    assert.deepEqual([was, verified], [null, 1]);
    assert.deepEqual(after, same, "their name, Send Power, boxes and refresh token stand");
    // an outage on the way: the answer stands, and the words say to try again
    S.down = true;
    const s = resOf();
    conn.start({ ...reqOf(jarV), url: "/api/sendrh/connect?back=worlds&only=verified" }, s);
    const back = resOf();
    await conn.callback(reqOf([jarV, jar(s)].join("; ")), back, new URL(`https://play.example.test/api/sendrh/callback?code=x&state=${new URL(s.headers.Location).searchParams.get("state")}`), ctxOf(vs));
    assert.notEqual(outcomeOf(back), "ok");
    assert.equal(await conn.verifiedOf({ account }), "ok");
    S.down = false;
    // the usual sign-in, which doesn't ask, leaves the answer alone
    await signIn(S, conn, vs, { ...alice }, jarV, LIVE_SCOPE);
    assert.equal(await conn.verifiedOf({ account }), "ok");
    // and with no SendRH.com account connected here, the one-box trip connects nothing
    const s2 = resOf();
    conn.start({ ...reqOf(""), url: "/api/sendrh/connect?back=worlds&only=verified" }, s2);
    const g = S.allow(s2.headers.Location, { sub: "sub-new-" + "n".repeat(40), send_verified: true }, "openid send.verified");
    const back2 = resOf();
    await conn.callback(reqOf(jar(s2)), back2, new URL(`https://play.example.test/api/sendrh/callback?code=${g.code}&state=${g.state}`), ctxOf(vs));
    assert.equal(outcomeOf(back2), "error");
    assert.ok(!cookiesOut(back2).some((x) => /^__Host-|practice|visitor/i.test(x) && !/sendrh/i.test(x)), "no account made");
  } finally {
    await S.close();
  }
});

test("sendrh verified: without Sign in with SendRH.com set up, and when the chain doesn't answer, it says later", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, P } = setup(S);
    P.rpc = async () => {
      throw new Error("down");
    };
    assert.equal(await conn.verifiedOf({ account: 1 }), "later");
    const off = setup(S, { SENDRH_CLIENT_FILE: "/nowhere/client.json" });
    assert.equal(off.conn.enabled(), false);
    assert.equal(await off.conn.verifiedOf({ account: 1 }), "later");
  } finally {
    await S.close();
  }
});

test("sendrh play: a Send Power match moves Send Power only at SendRH.com, only for a member who ticked the box, and their number here follows", async () => {
  const S = await provider({ secret: SECRET });
  try {
    const { conn, vs, c } = setup(S);
    const ALL = "openid send.handle send.id send.power send.play";
    const who = (cb) => vs.current(reqOf(jar(cb)));
    // connected without the box: told to allow it; not connected at all: told to connect
    const { cb } = await signIn(S, conn, vs, alice);
    const v = who(cb), account = c.of.get(v.address.toLowerCase());
    assert.equal(conn.power.on(), true);
    assert.deepEqual({ ...(await conn.power.hold("ABCDEF-1", "golf", 50, account)), text: "" }, { ok: false, need: "allow", text: "" });
    assert.equal((await conn.power.hold("ABCDEF-1", "golf", 50, 999)).need, "connect");
    assert.equal(S.plays.length, 0, "nothing asked of SendRH.com yet");
    // the box ticked (a sign-in again): locking in names them by their private id, and their Send Power here follows
    const again = await signIn(S, conn, vs, alice, jar(cb), ALL);
    assert.equal(outcomeOf(again.cb), "ok");
    assert.deepEqual(await conn.power.hold("ABCDEF-1", "golf", 50, account), { ok: true });
    assert.deepEqual(S.plays.at(-1), { op: "hold", match: "ABCDEF-1", game: "golf", amount: 50, sub: alice.sub });
    assert.equal(vs.sendrhLinkOf(v.id).points, 1184);
    const me = resOf();
    await conn.me(reqOf(jar(cb)), me, (r) => vs.current(r));
    assert.equal(JSON.parse(me.body).canPlay, true);
    // who took it; their own back; a match called off
    await conn.power.settle("ABCDEF-1", [account]);
    assert.deepEqual(S.plays.at(-1), { op: "settle", match: "ABCDEF-1", winners: [alice.sub] });
    // who played goes with it, unless one of them has no SendRH.com account here any more (disconnecting gives nothing back)
    await conn.power.settle("ABCDEF-1", [account], [account]);
    assert.deepEqual(S.plays.at(-1), { op: "settle", match: "ABCDEF-1", winners: [alice.sub], players: [alice.sub] });
    await conn.power.settle("ABCDEF-1", [account], [account, 987654]);
    assert.deepEqual(S.plays.at(-1), { op: "settle", match: "ABCDEF-1", winners: [alice.sub] });
    assert.equal(vs.sendrhLinkOf(v.id).points, 1400);
    await conn.power.back("ABCDEF-2", account);
    assert.deepEqual(S.plays.at(-1), { op: "back", match: "ABCDEF-2", sub: alice.sub });
    await conn.power.off("ABCDEF-3");
    assert.deepEqual(S.plays.at(-1), { op: "off", match: "ABCDEF-3" });
    // not enough: SendRH.com's own words; no answer: not sure it's in, and the rest throw to be asked again
    S.play = "not_enough";
    assert.deepEqual(await conn.power.hold("ABCDEF-4", "golf", 50, account), { ok: false, text: "That is more Send Power than you have (5)" });
    S.play = "down";
    assert.equal((await conn.power.hold("ABCDEF-4", "golf", 50, account)).unsure, true);
    await assert.rejects(conn.power.settle("ABCDEF-4", [account]));
    // taken back on SendRH.com: allow it again; a match under way still finishes
    S.play = "not_allowed";
    assert.equal((await conn.power.hold("ABCDEF-5", "golf", 50, account)).need, "allow");
    S.play = null;
    const n = S.plays.length;
    assert.equal((await conn.power.hold("ABCDEF-5", "golf", 50, account)).need, "allow", "kept: not asked again until they allow it");
    assert.equal(S.plays.length, n);
    await conn.power.settle("ABCDEF-4", [account]);
    // a game's page is somewhere SendRH.com may send a member back to
    for (const [back, at] of [["golf", "/golf"], ["basketball", "/basketball"], ["colosseum", "/colosseum"], ["admin", "/admin"]]) {
      const start = resOf();
      conn.start({ ...reqOf(jar(cb)), url: `/api/sendrh/connect?back=${back}&live=1` }, start);
      const { code, state } = S.allow(start.headers.Location, alice, ALL);
      const end = resOf();
      await conn.callback(reqOf([jar(cb), jar(start)].join("; ")), end, new URL(`https://play.example.test/api/sendrh/callback?code=${code}&state=${state}`), ctxOf(vs));
      if (back === "admin") assert.notEqual(end.headers.Location, at);
      else assert.equal(end.headers.Location, at);
    }
  } finally {
    await S.close();
  }
});
