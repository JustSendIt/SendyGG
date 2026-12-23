/**
 * Sessions: wallet sign-in (SIWE replay, expiry, wrong signer, purpose), session
 * cookies, email accounts (scrypt, the site's rules, vouching), TOTP, the sudo
 * window, and the limits.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { CHALLENGES_PER_WALLET, LOGIN_FAILS_MAX, totpCode, nameKey, isReservedName } from "../sessions.mjs";
import { sha256 } from "../util.mjs";
import { harness } from "./harness.mjs";

const MIN = 60_000;

test("wallet sign-in: an EIP-4361 message, one signature, a hashed session", async () => {
  const h = await harness();
  try {
    const c = h.client();
    const w = Wallet.createRandom();
    const r = await h.walletSignIn(c, w);
    assert.equal(r.status, 200);
    assert.equal(r.body.wallet, w.address.toLowerCase());
    assert.equal(r.body.account, 0, "no on-chain account yet");
    const lines = r.message.split("\n");
    assert.match(lines[0], /^127\.0\.0\.1:\d+ wants you to sign in with your Ethereum account:$/);
    assert.equal(lines[1], w.address, "line 2 is the EIP-55 address");
    assert.ok(r.message.includes("\nVersion: 1\n") && r.message.includes("\nChain ID: 31337\n"));
    assert.match(r.message, /\nNonce: [0-9a-f]{32}\n/);
    // the cookie is never stored, only its SHA-256
    const token = c.jar.get("rh_local");
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token = ?").get(token).n, 0);
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token = ?").get(sha256(token)).n, 1);
    const me = await c.get("/api/rh/me");
    assert.equal(me.body.signedIn, true);
    assert.equal(me.body.kind, "wallet");
    // signing up on-chain later is picked up by the session
    h.stub.signUp(w.address, "alice");
    h.advance(20_000);
    assert.equal((await c.get("/api/rh/me")).body.account, 1);
    // a 401 for a cookie that no longer opens a session; nothing at all is a plain signed-out 200
    const out = await c.post("/api/rh/auth/logout");
    assert.equal(out.status, 200);
    assert.equal((await c.get("/api/rh/me")).body.signedIn, false);
  } finally {
    await h.close();
  }
});

test("wallet sign-in: a signature is single-use (replay), expires in 10 minutes, and must be the wallet's", async () => {
  const h = await harness();
  try {
    const c = h.client();
    const w = Wallet.createRandom();
    const first = await h.walletSignIn(c, w);
    assert.equal(first.status, 200);
    // replay: the same signature again
    const again = await c.post("/api/rh/auth/wallet", { address: w.address, signature: first.signature });
    assert.equal(again.status, 401);
    // expiry
    const { body } = await c.post("/api/rh/auth/nonce", { address: w.address });
    const sig = await w.signMessage(body.message);
    h.advance(10 * MIN + 1000);
    const late = await c.post("/api/rh/auth/wallet", { address: w.address, signature: sig });
    assert.equal(late.status, 401);
    assert.match(late.body.error, /request a wallet signature first/);
    // wrong signer: another key signs this wallet's challenge
    const other = Wallet.createRandom();
    const ch = await c.post("/api/rh/auth/nonce", { address: w.address });
    const forged = await c.post("/api/rh/auth/wallet", { address: w.address, signature: await other.signMessage(ch.body.message) });
    assert.equal(forged.status, 401);
    assert.match(forged.body.error, /does not match/);
    // and the challenge it targeted is still there for the real wallet
    const real = await c.post("/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(ch.body.message) });
    assert.equal(real.status, 200);
    // a signature collected for a security change ("manage") never signs anyone in
    const m = await c.post("/api/rh/auth/nonce", { address: w.address, purpose: "manage" });
    assert.match(m.body.message, /Confirm a security change/);
    const wrongJob = await c.post("/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(m.body.message) });
    assert.equal(wrongJob.status, 401);
    // the pool keeps five live challenges per wallet and purpose
    for (let i = 0; i < 8; i++) await c.post("/api/rh/auth/nonce", { address: w.address });
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM challenges WHERE address = ? AND purpose = 'signin'").get(h.n.keys.index(w.address.toLowerCase())).n, 5, "the wallet is kept as its blind index");
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM challenges WHERE address = ? OR message LIKE ?").get(w.address.toLowerCase(), "%" + w.address.slice(2, 12) + "%").n, 0, "no challenge holds the wallet in the clear");
  } finally {
    await h.close();
  }
});

test("sessions expire after 30 days and can end each other", async () => {
  const h = await harness();
  try {
    const w = Wallet.createRandom();
    h.stub.signUp(w.address, "bob");
    const a = h.client();
    const b = h.client();
    await h.walletSignIn(a, w);
    await h.walletSignIn(b, w);
    const list = await a.get("/api/rh/auth/sessions");
    assert.equal(list.body.sessions.length, 2);
    assert.equal(list.body.sessions.filter((s) => s.current).length, 1);
    const ended = await a.del("/api/rh/auth/sessions");
    assert.equal(ended.body.endedOthers, 1);
    const gone = await b.get("/api/rh/me");
    assert.equal(gone.status, 200, "an ended session is an answer, not an error");
    assert.equal(gone.body.stale, true, "the other session is gone");
    assert.equal((await a.get("/api/rh/me")).body.signedIn, true);
    h.advance(30 * 24 * 60 * MIN + 1);
    const stale = await a.get("/api/rh/me");
    assert.equal(stale.status, 200);
    assert.equal(stale.body.stale, true);
  } finally {
    await h.close();
  }
});

test("email accounts: the site's rules, scrypt, the operator's vouch, wrong credentials, emailNotAdded", async () => {
  const h = await harness();
  try {
    const c = h.client();
    const bad = [
      [{ email: "nope", username: "carol", password: "longenough", adult: true, terms: true }, /valid email/],
      [{ email: "c@x.io", username: "c!", password: "longenough", adult: true, terms: true }, /3-24 characters/],
      [{ email: "c@x.io", username: "Just_5end1t", password: "longenough", adult: true, terms: true }, /unavailable/],
      [{ email: "c@x.io", username: "carol", password: "short", adult: true, terms: true }, /at least 8/],
      [{ email: "c@x.io", username: "carol", password: "x".repeat(1025) }, /too long/],
    ];
    for (const [b, re] of bad) {
      const r = await c.post("/api/rh/auth/register", b);
      assert.equal(r.status, 400, JSON.stringify(b));
      assert.match(r.body.error, re);
    }
    assert.ok(isReservedName("SendRH") && isReservedName("s3ndrh") && !isReservedName("carol"));
    assert.equal(nameKey("J_u.s-t5"), "justs");
    const r = await c.post("/api/rh/auth/register", { email: "Carol@Example.com", username: "carol", password: "correct horse", adult: true, terms: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.account, 1, "the operator vouched Send ID 1");
    const vouch = h.stub.st.broadcast.at(-1);
    assert.equal(vouch.from.toLowerCase(), h.stub.operator.toLowerCase(), "the operator signed the vouch");
    const row = h.n.db.prepare("SELECT * FROM logins WHERE username = 'carol'").get();
    assert.match(row.secret, /^[0-9a-f]{32}:[0-9a-f]{128}$/, "scrypt salt:hash, 16-byte salt, 64-byte key");
    assert.ok(!JSON.stringify(row).toLowerCase().includes("carol@example.com"), "the email is kept only as a blind index");
    // a new account's own session may make changes without re-proving (60 minutes)
    assert.ok((await c.get("/api/rh/me")).body.sudoUntil > h.clock());
    // log in by email or username; both misses read the same
    const d = h.client();
    assert.equal((await d.post("/api/rh/auth/login", { identifier: "carol@example.com", password: "nope nope" })).body.error, "wrong credentials");
    assert.equal((await d.post("/api/rh/auth/login", { identifier: "nobody", password: "nope nope" })).body.error, "wrong credentials");
    const ok = await d.post("/api/rh/auth/login", { identifier: "CAROL@example.com", password: "correct horse" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.account, 1);
    assert.equal((await d.post("/api/rh/auth/login", { identifier: "carol", password: "correct horse" })).status, 200);
    // an email already on an account is not refused (that would tell anyone who is a member): it is just not added
    const e = await h.client().post("/api/rh/auth/register", { email: "carol@example.com", username: "carol2", password: "another one", adult: true, terms: true });
    assert.equal(e.status, 200);
    assert.equal(e.body.emailNotAdded, true);
    // a name the chain refuses: decoded, and nothing kept off-chain
    h.stub.signUp(Wallet.createRandom().address, "dave");
    const sent = h.stub.st.broadcast.length;
    const taken = await h.client().post("/api/rh/auth/register", { email: "d@x.io", username: "dave", password: "longenough", adult: true, terms: true });
    assert.equal(taken.status, 422);
    assert.equal(taken.body.refusal.name, "RhHandleTaken");
    assert.equal(h.stub.st.broadcast.length, sent, "a refused vouch is never broadcast");
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM logins WHERE username = 'dave'").get().n, 0);
  } finally {
    await h.close();
  }
});

test("limits: 20 logins per 15 min, 10 sign-ups per hour, 60 wallet challenges per 15 min (per connection)", async () => {
  const h = await harness();
  try {
    const c = h.client();
    let last;
    for (let i = 0; i < 21; i++) last = await c.post("/api/rh/auth/login", { identifier: "ghost", password: "whatever1" });
    assert.equal(last.status, 429);
    h.advance(15 * MIN);
    assert.equal((await c.post("/api/rh/auth/login", { identifier: "ghost", password: "whatever1" })).status, 401, "the window passed");
    for (let i = 0; i < 10; i++) assert.equal((await c.post("/api/rh/auth/register", { email: `u${i}@x.io`, username: `user_${i}`, password: "longenough", adult: true, terms: true })).status, 200);
    assert.equal((await c.post("/api/rh/auth/register", { email: "u11@x.io", username: "user_11", password: "longenough", adult: true, terms: true })).status, 429);
    const w = Wallet.createRandom();
    for (let i = 0; i < 60; i++) await c.post("/api/rh/auth/nonce", { address: w.address });
    assert.equal((await c.post("/api/rh/auth/nonce", { address: w.address })).status, 429);
  } finally {
    await h.close();
  }
});

test("TOTP: staged until a code proves it, then every sign-in needs a fresh code; 5 tries; lockout notice", async () => {
  const h = await harness();
  try {
    const c = h.client();
    await c.post("/api/rh/auth/register", { email: "erin@x.io", username: "erin", password: "erin password", adult: true, terms: true });
    const setup = await c.post("/api/rh/2fa/totp/setup");
    assert.equal(setup.status, 200, JSON.stringify(setup.body));
    assert.match(setup.body.secret, /^[A-Z2-7]{32}$/);
    assert.match(setup.body.uri, /^otpauth:\/\/totp\/SendTown:erin\?secret=/);
    const step = () => Math.floor(h.clock() / 30_000);
    assert.equal((await c.post("/api/rh/2fa/totp/enable", { code: "000000" === totpCode(setup.body.secret, step()) ? "111111" : "000000" })).status, 400);
    assert.equal((await c.post("/api/rh/2fa/totp/enable", { code: totpCode(setup.body.secret, step()) })).status, 200);
    assert.equal((await c.get("/api/rh/me")).body.twofa, "totp");
    // the secret is encrypted at rest under the save's keyring
    const row = h.n.db.prepare("SELECT totp_secret FROM logins WHERE username = 'erin'").get();
    assert.ok(row.totp_secret.startsWith(`v2:${h.n.keys.current}:`) && !row.totp_secret.includes(setup.body.secret));
    assert.equal(h.n.keys.open(row.totp_secret), setup.body.secret);

    const d = h.client();
    const first = await d.post("/api/rh/auth/login", { identifier: "erin", password: "erin password" });
    assert.equal(first.body.twofa, "totp");
    assert.ok(!d.jar.size, "no session before the second factor");
    // the code used to enable is burned: the same step cannot sign in
    assert.equal((await d.post("/api/rh/auth/login/totp", { pending: first.body.pending, code: totpCode(setup.body.secret, step()) })).status, 401);
    h.advance(30_000);
    const good = await d.post("/api/rh/auth/login/totp", { pending: first.body.pending, code: totpCode(setup.body.secret, step()) });
    assert.equal(good.status, 200);
    assert.ok(d.jar.has("rh_local"));
    // five wrong codes kill a pending token
    const p2 = (await h.client().post("/api/rh/auth/login", { identifier: "erin", password: "erin password" })).body.pending;
    const e = h.client();
    for (let i = 0; i < 5; i++) assert.equal((await e.post("/api/rh/auth/login/totp", { pending: p2, code: "123456" })).status, 401);
    h.advance(30_000);
    const dead = await e.post("/api/rh/auth/login/totp", { pending: p2, code: totpCode(setup.body.secret, step()) });
    assert.equal(dead.status, 401);
    assert.match(dead.body.error, /expired/);
    // the per-account brake (10 per 15 min) and its one notice a day
    for (let i = 0; i < 12; i++) await h.client().post("/api/rh/auth/login", { identifier: "erin", password: "erin password" });
    const bell = await c.get("/api/rh/notifications");
    assert.ok(bell.body.items.some((n) => n.icon === "🚨"), "the owner is told");
    // turning it off needs a code (outside the window)
    h.advance(61 * MIN);
    assert.equal((await c.post("/api/rh/2fa/disable", { code: "000001" })).status, 401);
    h.advance(30_000);
    assert.equal((await c.post("/api/rh/2fa/disable", { code: totpCode(setup.body.secret, step()) })).status, 200);
    assert.equal((await c.get("/api/rh/me")).body.twofa, null);
  } finally {
    await h.close();
  }
});

test("confirm it's you: password (+code) opens 30 minutes, kept alive to 240, closed on other sessions by a change", async () => {
  const h = await harness();
  try {
    const c = h.client();
    await c.post("/api/rh/auth/register", { email: "fay@x.io", username: "fay", password: "fay password", adult: true, terms: true });
    h.advance(61 * MIN); // the new account's own window is over
    assert.equal((await c.post("/api/rh/2fa/totp/setup")).status, 401);
    assert.equal((await c.post("/api/rh/auth/verify", { password: "wrong one" })).status, 401);
    const v = await c.post("/api/rh/auth/verify", { password: "fay password" });
    assert.equal(v.status, 200);
    assert.equal(v.body.sudoUntil, h.clock() + 30 * MIN);
    const opened = h.clock();
    for (let i = 0; i < 9; i++) {
      h.advance(25 * MIN);
      await c.post("/api/rh/auth/verify/keep");
    }
    const me = await c.get("/api/rh/me");
    assert.ok(me.body.sudoUntil <= opened + 240 * MIN, "never past 240 minutes from the proof");
    h.advance(31 * MIN);
    assert.equal((await c.get("/api/rh/me")).body.sudoUntil, null);
    // a password change needs the current one, and signs every other session out
    const other = h.client();
    await other.post("/api/rh/auth/login", { identifier: "fay", password: "fay password" });
    assert.equal((await c.post("/api/rh/account/password", { password: "new fay password", current: { password: "nope" } })).status, 401);
    const ch = await c.post("/api/rh/account/password", { password: "new fay password", current: { password: "fay password" } });
    assert.equal(ch.status, 200);
    assert.equal(ch.body.endedOthers, 1);
    const ended = await other.get("/api/rh/me");
    assert.equal(ended.status, 200);
    assert.equal(ended.body.stale, true, "a security change ends the other sessions");
    assert.equal((await h.client().post("/api/rh/auth/login", { identifier: "fay", password: "new fay password" })).status, 200);
    // a wallet-only account proves itself with a "manage" signature from its own wallet
    const w = Wallet.createRandom();
    h.stub.signUp(w.address, "gus");
    const g = h.client();
    await h.walletSignIn(g, w);
    const m = await g.post("/api/rh/auth/nonce", { address: w.address, purpose: "manage" });
    const ok = await g.post("/api/rh/auth/verify", { address: w.address, signature: await w.signMessage(m.body.message) });
    assert.equal(ok.status, 200);
  } finally {
    await h.close();
  }
});

// --- the security review (2026-10-28) -----------------------------------------------------------------

test("login: a busy sign-in desk answers the same for an email that has an account and one that has none (review F4)", async () => {
  const h = await harness();
  try {
    const c = h.client();
    assert.equal((await c.post("/api/rh/auth/register", { email: "known@x.io", username: "knownuser", password: "longenough", adult: true, terms: true })).status, 200);
    const S = h.n.sessions;
    // six slow checks in flight (each takes its scrypt place before its first await)
    const busy = Array.from({ length: 6 }, () => S.login({ identifier: "knownuser", password: "wrong password" }, "a").catch((e) => e));
    const [known, unknown] = await Promise.all([
      S.login({ identifier: "known@x.io", password: "x" }, "b").catch((e) => e),
      S.login({ identifier: "nobody@x.io", password: "x" }, "c").catch((e) => e),
    ]);
    assert.equal(known.status, 503);
    assert.equal(unknown.status, 503, "the same answer: the desk was busy before anyone was looked up");
    assert.equal(known.message, unknown.message);
    for (const e of await Promise.all(busy)) assert.equal(e.status, 401);
    // and with the desk free, both are the same 401
    const [k2, u2] = await Promise.all([S.login({ identifier: "known@x.io", password: "x" }, "d").catch((e) => e), S.login({ identifier: "nobody@x.io", password: "x" }, "e").catch((e) => e)]);
    assert.equal(k2.status, 401);
    assert.equal(u2.status, 401);
    assert.equal(k2.message, u2.message);
  } finally {
    await h.close();
  }
});

test("login: failed sign-ins per account are throttled, known and unknown names alike", async () => {
  const h = await harness();
  try {
    const c = h.client();
    await c.post("/api/rh/auth/register", { email: "t@x.io", username: "throttled", password: "the right one", adult: true, terms: true });
    const S = h.n.sessions;
    const tryAs = (identifier, password) => S.login({ identifier, password }, `ip${Math.random()}`).then(() => 200, (e) => e.status);
    for (let i = 0; i < LOGIN_FAILS_MAX; i++) assert.equal(await tryAs("throttled", "wrong"), 401);
    assert.equal(await tryAs("throttled", "wrong"), 429, "from any address");
    for (let i = 0; i < LOGIN_FAILS_MAX; i++) assert.equal(await tryAs("ghost-name", "wrong"), 401);
    assert.equal(await tryAs("ghost-name", "wrong"), 429, "an unknown name reads the same");
    h.advance(15 * MIN);
    assert.equal(await tryAs("throttled", "the right one"), 200, "the window passed");
    // the owner's own sign-ins never use it up
    for (let i = 0; i < LOGIN_FAILS_MAX + 2; i++) assert.equal(await tryAs("throttled", "the right one"), 200);
  } finally {
    await h.close();
  }
});

test("wallet challenges belong to the browser that asked: another browser cannot evict them (review F5)", async () => {
  const h = await harness();
  try {
    const w = Wallet.createRandom();
    const victim = h.client();
    const { body } = await victim.post("/api/rh/auth/nonce", { address: w.address });
    assert.ok(victim.jar.has("rh_pre_local"), "a short-lived pre-session cookie");
    const sig = await w.signMessage(body.message);
    const attacker = h.client();
    for (let i = 0; i < 6; i++) {
      h.advance(1);
      assert.equal((await attacker.post("/api/rh/auth/nonce", { address: w.address })).status, 200);
    }
    // a browser that keeps no cookies asks again each time: still nobody else's pool
    for (let i = 0; i < 6; i++) {
      h.advance(1);
      await fetch(`${h.origin}/api/rh/auth/nonce`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: w.address }) });
    }
    const r = await victim.post("/api/rh/auth/wallet", { address: w.address, signature: sig });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // a signature is only good from the browser its challenge was given to
    const m = await victim.post("/api/rh/auth/nonce", { address: w.address });
    const stolen = await attacker.post("/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(m.body.message) });
    assert.equal(stolen.status, 401);
    // the attacker's own pool is five; per wallet, at most CHALLENGES_PER_WALLET per 10 minutes whoever asks
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM challenges WHERE address = ? AND browser = ?").get(h.n.keys.index(w.address.toLowerCase()), sha256(attacker.jar.get("rh_pre_local"))).n, 5);
    let last;
    for (let i = 0; i < CHALLENGES_PER_WALLET; i++) last = await h.client().post("/api/rh/auth/nonce", { address: w.address });
    assert.equal(last.status, 429);
    assert.ok(h.n.db.prepare("SELECT COUNT(*) AS n FROM challenges WHERE address = ?").get(h.n.keys.index(w.address.toLowerCase())).n <= CHALLENGES_PER_WALLET);
  } finally {
    await h.close();
  }
});

test("wallet sign-in: the game's own wallets (published test keys) never sign in on the public game", async () => {
  // the practice chain's accounts come from a public mnemonic: anyone holds their keys (the security review's finding #1)
  const game = Wallet.createRandom();
  const h = await harness({ refuseWallet: (a) => String(a).toLowerCase() === game.address.toLowerCase() });
  try {
    const c = h.client();
    const r = await c.post("/api/rh/auth/nonce", { address: game.address, purpose: "signin" });
    assert.equal(r.status, 403, "no challenge for the game's own wallet");
    assert.match(JSON.stringify(r.body), /belongs to the game/);
    // a signature presented anyway (say, over a challenge asked for before the rule) opens nothing
    const forged = await c.post("/api/rh/auth/wallet", { address: game.address, signature: await game.signMessage("anything") });
    assert.notEqual(forged.status, 200, "no session from the game's own wallet");
    assert.equal(c.jar.get("rh_local"), undefined, "no session cookie");
    // anyone else signs in as before
    const w = Wallet.createRandom();
    assert.equal((await h.walletSignIn(h.client(), w)).status, 200);
  } finally {
    await h.close();
  }
});

test("endWallet: every session a wallet signed in ends at once (but the one kept), nobody else's (the gate's \"sign out everywhere\")", async () => {
  const h = await harness();
  try {
    const w = Wallet.createRandom(), other = Wallet.createRandom();
    h.stub.signUp(w.address, "carol");
    h.stub.signUp(other.address, "dave");
    const a = h.client(), b = h.client(), c = h.client(), d = h.client();
    await h.walletSignIn(a, w);
    await h.walletSignIn(b, w);
    await h.walletSignIn(c, w);
    await h.walletSignIn(d, other);
    const S = h.n.sessions;
    const tokenOf = (cl) => S.current({ headers: { cookie: [...cl.jar].map(([k, v]) => `${k}=${v}`).join("; ") } }).token;
    assert.equal(S.endWallet(w.address.toUpperCase().replace("0X", "0x"), tokenOf(a)), 2, "its other two, whatever the address's case");
    assert.equal((await a.get("/api/rh/me")).body.signedIn, true, "the one kept");
    assert.equal((await b.get("/api/rh/me")).body.stale, true);
    assert.equal((await c.get("/api/rh/me")).body.stale, true);
    assert.equal((await d.get("/api/rh/me")).body.signedIn, true, "another wallet's session is untouched");
    assert.equal(S.endWallet(w.address), 1, "and with none kept, that one too");
    assert.equal((await a.get("/api/rh/me")).body.stale, true);
    assert.equal(S.endWallet(w.address), 0);
  } finally {
    await h.close();
  }
});
