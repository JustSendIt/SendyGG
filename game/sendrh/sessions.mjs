/**
 * SendRH server: who is signed in.
 *
 * Ported from SendRH.com (~/Desktop/JustSendIt/server.js, "S:" below; rules from
 * inventory-identity.md A3, A4, A5, A9, A10):
 *   - sessions (A3, S:1999-2030): 32 random bytes in an HttpOnly cookie, only the
 *     SHA-256 stored, 30 days, last_seen at most every 5 min, expired rows swept.
 *     Here the cookie is SameSite=Strict, one per chain (rh_local / rh_testnet).
 *   - wallet sign-in (A5, S:2145-2256): the exact EIP-4361 text with a server
 *     nonce, 10-minute expiry, a pool of five live challenges per (wallet,
 *     purpose, browser), single-use, accepted only for the purpose it was issued
 *     for and only from the browser that asked for it (a short-lived pre-session
 *     cookie, rh_pre_<chain>, so nobody else's requests can push yours out of the
 *     pool); a 65-byte signature is recovered, a contract wallet answers ERC-1271.
 *   - email accounts (A4, S:1792-1819, S:16260-16315): email <= 254 and the
 *     site's pattern, username 3-24 [A-Za-z0-9_.-] minus the reserved names,
 *     password 8-1024; scrypt with a 16-byte salt and a 64-byte key, at most six
 *     at once (else 503, decided before the account is looked up, so the answer
 *     never says whether it exists), a dummy hash for unknown accounts; "wrong
 *     credentials" for both misses, at most LOGIN_FAILS_MAX of them per name or
 *     email per 15 minutes; an email already on an account is not refused (the account
 *     is made without it: emailNotAdded). The on-chain operator then vouches it.
 *   - TOTP two-factor (A9, S:1821-1870, S:16316-16340, S:16849-16935): RFC 6238
 *     HMAC-SHA1, 30 s, 6 digits, steps -1/0/+1, each accepted step burned; staged
 *     until a code proves it; pending sign-in tokens live 5 min with 5 tries.
 *   - "Confirm it's you" (A10, S:1936-2004, S:14072-14101): one proof opens a
 *     30-minute window (60 for a new account's own session), kept alive by
 *     activity up to 240 minutes from the proof; a sign-in change closes it on
 *     every other session.
 *   - limits (inventory-identity.md appendix 2).
 *   - at rest (game/PRIVACY.md): an email is only its blind index, a session's wallet and a
 *     challenge's message are encrypted (wallets looked up by blind index), the authenticator
 *     secret is encrypted, passwords are scrypt; each index is computed in the same tick as the
 *     statement that uses it, so a key rotation between two awaits can't leave a stale one.
 */
import { scrypt, scryptSync, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { Interface, getAddress, hashMessage, verifyMessage } from "ethers";
import { accountOf, inviteSignature, inviteSigner, isModerator, need, normInviteCode, vouchAccount, vouchedAccountOf, walletsOf } from "./glue.mjs";
import { DAY, HOUR, MIN, fail, isAddress, lc, memTag, now, parseCookies, rand, sha256 } from "./util.mjs";

export const SESSION_MS = 30 * DAY;
export const SUDO_MS = 30 * MIN;
export const NEW_ACCOUNT_SUDO_MS = 60 * MIN;
export const SUDO_MAX_MS = 240 * MIN;
export const CHALLENGE_MS = 10 * MIN;
export const CHALLENGE_POOL = 5;
export const PENDING_LOGIN_MS = 5 * MIN;
/** Failed sign-ins per name or email (known or not, counted alike) per 15 minutes. */
export const LOGIN_FAILS_MAX = 10;
/** Challenges any browsers together may ask for one wallet per 10 minutes. */
export const CHALLENGES_PER_WALLET = 20;
const MAX_PW = 1024;
const HASH_MAX_INFLIGHT = 6;
const SIG_HEX_MAX = 2 + 2 * 8192;
const SIG_CHAIN_PER_MIN = 120;

export const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,24}$/; // S:1872
const RESERVED = ["JustSendIt", "SendRH", "SendItRH", "JustSend", "JustSendItRH"]; // S:1893
const FOLD = { 0: "o", 1: "i", l: "i", 5: "s", 3: "e", 7: "t", 4: "a" };
/** S:1894: lower case, drop _ . -, fold look-alike digits. */
export const nameKey = (s) => String(s).toLowerCase().replace(/[_.-]/g, "").replace(/[01l5374]/g, (c) => FOLD[c]);
export const isReservedName = (s) => RESERVED.some((r) => nameKey(r) === nameKey(s)) || /^deleted-\d+(-[0-9a-f]+)?$/i.test(s);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const PURPOSES = {
  signin: "Read-only sign-in to Send Town in Sendy Universe. This signature never moves funds and grants no token approvals.",
  manage: "Confirm a security change on your Send Town account. This signature never moves funds and grants no token approvals.",
};
const ERC1271 = new Interface(["function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)"]);

// --- scrypt (S:1797-1819) --------------------------------------------------------
let hashInFlight = 0;
const busy = () => fail(503, "the sign-in desk is busy: try again in a moment");
/** Takes one of the six scrypt places now (503 when none is free), for a hash that follows. */
function reserveHash() {
  if (hashInFlight >= HASH_MAX_INFLIGHT) busy();
  hashInFlight++;
  return { used: false };
}
/** One scrypt, in a place reserved by reserveHash() (`slot`), or one taken now. */
function scryptAsync(pw, salt, slot) {
  if (!slot || slot.used) {
    if (hashInFlight >= HASH_MAX_INFLIGHT) busy();
    hashInFlight++;
  }
  if (slot) slot.used = true;
  return new Promise((ok, no) => scrypt(pw, salt, 64, (e, k) => (hashInFlight--, e ? no(e) : ok(k))));
}
/** Gives back a reserved place no hash used. */
function releaseHash(slot) {
  if (slot && !slot.used) (slot.used = true), hashInFlight--;
}
export async function hashPassword(pw) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await scryptAsync(pw, salt)).toString("hex")}`;
}
export async function checkPassword(pw, stored, slot) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return releaseHash(slot), false;
  const test = await scryptAsync(String(pw).slice(0, MAX_PW), salt, slot);
  const ref = Buffer.from(hash, "hex");
  return test.length === ref.length && timingSafeEqual(test, ref);
}
let DUMMY;
/** The same work as checking a real password, for a name or email nobody has. */
async function dummyCheck(pw, slot) {
  DUMMY ??= (() => {
    const salt = randomBytes(16).toString("hex");
    return `${salt}:${scryptSync(randomBytes(16).toString("hex"), salt, 64).toString("hex")}`;
  })();
  await checkPassword(pw, DUMMY, slot);
}

// --- TOTP (S:1821-1870) ----------------------------------------------------------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function b32encode(buf) {
  let bits = 0,
    val = 0,
    out = "";
  for (const b of buf) {
    val = (val << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(str) {
  let bits = 0,
    val = 0;
  const out = [];
  for (const c of String(str).replace(/=+$/, "").toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    val = (val << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function totpCode(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", b32decode(secret)).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const code = (((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]) % 1e6;
  return String(code).padStart(6, "0");
}
/** The matched 30 s step, or null (steps -1, 0, +1). */
export function totpVerify(secret, code, t = now()) {
  if (!secret) return null;
  const step = Math.floor(t / 30_000);
  const c = String(code ?? "").replace(/\D/g, "");
  if (c.length !== 6) return null;
  for (const s of [step - 1, step, step + 1]) if (timingSafeEqual(Buffer.from(totpCode(secret, s)), Buffer.from(c))) return s;
  return null;
}

// --- EIP-4361 (S:2145-2155) -------------------------------------------------------
export function siweMessage({ host, uri, address, statement, chainId, nonce, issuedAt, expiresAt }) {
  return (
    `${host} wants you to sign in with your Ethereum account:\n${getAddress(address)}\n\n` +
    `${statement}\n\n` +
    `URI: ${uri ?? `http://${host}`}\n` +
    `Version: 1\n` +
    `Chain ID: ${chainId}\n` +
    `Nonce: ${nonce}\n` +
    `Issued At: ${new Date(issuedAt).toISOString()}\n` +
    `Expiration Time: ${new Date(expiresAt).toISOString()}`
  );
}

/**
 * @param o.db        the chain's store
 * @param o.keys      the save's keyring (keyring.mjs): blind index + sealing
 * @param o.chain     rhChain
 * @param o.limit     the rate limiter
 * @param o.notify    (account, { kind, icon, text }) => void: security notices for the bell
 * @param o.clock     () => ms (tests move it)
 */
export function createSessions({ db, keys, chain, limit, notify = () => {}, clock = now, handleGuard = null, refuseWallet = null, noteMove = null }) {
  /** A wallet whose key is not the visitor's own (the practice chain's published test accounts): never signs in. */
  const refused = (address) => Boolean(refuseWallet && refuseWallet(address));
  const net = chain.net;
  const COOKIE = `rh_${net}`;
  const pendingLogins = new Map(); // token -> { loginId, expires, tries }
  const accountCache = new Map(); // wallet -> { at, account }

  const q = {
    session: db.prepare("SELECT * FROM sessions WHERE token = ?"),
    insert: db.prepare("INSERT INTO sessions (token, kind, wallet, wallet_idx, account, login_id, created_at, expires_at, last_seen, sudo_until, sudo_since) VALUES (?,?,?,?,?,?,?,?,?,?,?)"),
    seen: db.prepare("UPDATE sessions SET last_seen = ? WHERE token = ?"),
    setAccount: db.prepare("UPDATE sessions SET account = ? WHERE token = ?"),
    login: db.prepare("SELECT * FROM logins WHERE id = ?"),
    loginByName: db.prepare("SELECT * FROM logins WHERE username = ?"),
    loginByEmail: db.prepare("SELECT * FROM logins WHERE email_idx = ?"),
    loginByAccount: db.prepare("SELECT * FROM logins WHERE account = ? AND account <> 0"),
  };

  const cookie = (token, maxAge = SESSION_MS / 1000) => `${COOKIE}=${token}; Path=/api/rh; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAge)}`;
  const clearCookie = () => `${COOKIE}=; Path=/api/rh; HttpOnly; SameSite=Strict; Max-Age=0`;
  // the pre-session cookie: which browser asked for a wallet challenge (only its SHA-256 is stored, on the challenge)
  const PRE = `rh_pre_${net}`;
  const PRE_MS = CHALLENGE_MS + 5 * MIN;
  /** This browser's pre-session id: { id, setCookie } (setCookie is set when the browser needs it, or its life renewed). */
  function preSession(req) {
    const have = parseCookies(req?.headers?.cookie)[PRE];
    const id = /^[0-9a-f]{32}$/.test(have ?? "") ? have : rand(16);
    return { id: sha256(id), setCookie: `${PRE}=${id}; Path=/api/rh; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(PRE_MS / 1000)}` };
  }
  /** The browser's pre-session id, or null when it has none (it never asked for a challenge). */
  const browserOf = (req) => {
    const have = parseCookies(req?.headers?.cookie)[PRE];
    return /^[0-9a-f]{32}$/.test(have ?? "") ? sha256(have) : null;
  };

  function create({ kind, wallet = null, account = 0, loginId = null, sudoMs = 0 }) {
    const token = rand(32);
    const t = clock();
    const w = wallet ? lc(wallet) : null;
    q.insert.run(sha256(token), kind, w && keys.seal(w), w && keys.index(w), account || 0, loginId, t, t + SESSION_MS, t, sudoMs ? t + sudoMs : null, sudoMs ? t : null);
    return token;
  }

  /** The caller's session: null with no cookie, { stale: true } for a cookie that no longer opens one. */
  function current(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const row = q.session.get(sha256(token));
    if (!row || row.expires_at <= clock()) return { stale: true };
    const wallet = row.wallet ? keys.open(row.wallet) : null;
    if (row.wallet && !wallet) return { stale: true }; // its wallet no key here opens: sign in again
    if (wallet && refused(wallet)) return { stale: true }; // a session a held wallet made before the sign-in refusal: over
    if (!row.last_seen || clock() - row.last_seen > 5 * MIN) q.seen.run(clock(), row.token);
    return { ...row, wallet, sid: token, login: row.login_id ? q.login.get(row.login_id) : null, browser: browserOf(req) };
  }

  /** A session's Send ID, re-read from the chain for a wallet (it may sign up or unlink later). */
  async function accountFor(s) {
    if (!s || s.stale) return 0;
    if (s.kind === "email") {
      let login = s.login ?? (s.login_id ? q.login.get(s.login_id) : null);
      if (login && !login.account && login.vouch_tx) login = await finishVouch(login).catch(() => login);
      return login?.account ?? 0;
    }
    const c = accountCache.get(s.wallet);
    let account = c && clock() - c.at < 15_000 ? c.account : null;
    if (account === null) {
      // a failed read (the chain busy, or the world mid-rebuild answering "not in this world yet") keeps what was
      // known and isn't cached: caching it as 0 signed a player out for 15 s
      let failed = false;
      account = await accountOf(chain, s.wallet).catch(() => ((failed = true), c?.account ?? s.account ?? 0));
      if (!failed) accountCache.set(s.wallet, { at: clock(), account });
    }
    if (account !== s.account) q.setAccount.run(account, s.token);
    s.account = account;
    return account;
  }

  function requireSession(req) {
    const s = current(req);
    if (!s) fail(401, "sign in first");
    if (s.stale) fail(401, "your session ended: sign in again", { stale: true });
    return s;
  }
  async function requireAccount(req) {
    const s = requireSession(req);
    const account = await accountFor(s);
    if (!account) fail(403, s.kind === "wallet" ? "this wallet has no Send Town account yet: sign up first" : "your account is still being set up on-chain: try again in a moment", { needAccount: true });
    return { s, account };
  }

  // --- wallet challenges ----------------------------------------------------------
  /**
   * A sign-in (or "manage") message for `address`, bound to the asking browser (`pre`, from
   * preSession(req)). The pool of five is per browser, so another browser asking for the same
   * wallet never pushes this one's out; at most CHALLENGES_PER_WALLET per wallet per 10 minutes
   * whoever asks, so the table cannot grow without bound either.
   */
  async function challenge(address, purpose, site, pre) {
    // `site` is { host, uri } (index.mjs siteOf: the public origin through the tunnel), or a bare host
    const { host, uri } = typeof site === "string" ? { host: site, uri: undefined } : site ?? {};
    if (!isAddress(address)) fail(400, "bad address");
    if (refused(address)) fail(403, "this wallet belongs to the game itself and can't sign in here");
    if (!pre?.id) fail(400, "this browser must keep cookies to sign in with a wallet");
    const use = Object.hasOwn(PURPOSES, purpose) ? purpose : "signin";
    const a = lc(address);
    if (!limit(`wnonce-addr:${a}`, CHALLENGES_PER_WALLET, CHALLENGE_MS)) fail(429, "too many sign-in requests for this wallet: wait a few minutes");
    const nonce = rand(16);
    const t = clock();
    const message = siweMessage({ host, uri, address, statement: PURPOSES[use], chainId: await chain.chainId(), nonce, issuedAt: t, expiresAt: t + CHALLENGE_MS });
    const ai = keys.index(a);
    db.prepare("DELETE FROM challenges WHERE expires_at <= ?").run(t);
    db.prepare("INSERT INTO challenges (address, purpose, nonce, message, expires_at, browser) VALUES (?,?,?,?,?,?)").run(ai, use, nonce, keys.seal(message), t + CHALLENGE_MS, pre.id);
    // keep only this browser's newest few for this wallet + job
    db.prepare(
      "DELETE FROM challenges WHERE address = ? AND purpose = ? AND browser = ? AND nonce NOT IN (SELECT nonce FROM challenges WHERE address = ? AND purpose = ? AND browser = ? ORDER BY expires_at DESC LIMIT ?)",
    ).run(ai, use, pre.id, ai, use, pre.id, CHALLENGE_POOL);
    return message;
  }

  /** Is `signature` this wallet's over `message`? A key's is recovered; a contract wallet answers ERC-1271. */
  async function signatureIsValid(address, message, signature) {
    if (refused(address)) return { ok: false, why: "mismatch" }; // a challenge made before the rule was in place
    const sig = String(signature ?? "");
    if (!/^0x[0-9a-fA-F]{2,}$/.test(sig) || sig.length > SIG_HEX_MAX) return { ok: false, why: "bad" };
    if (sig.length === 132) {
      try {
        if (lc(verifyMessage(message, sig)) === lc(address)) return { ok: true, kind: "key" };
      } catch {}
    }
    let code;
    try {
      code = await chain.code(getAddress(address));
    } catch {
      return { ok: false, why: "chain" };
    }
    if (!code || code === "0x") return { ok: false, why: sig.length === 132 ? "mismatch" : "notOnChain" };
    if (!limit("sigchain", SIG_CHAIN_PER_MIN, MIN)) return { ok: false, why: "chain" };
    try {
      const data = ERC1271.encodeFunctionData("isValidSignature", [hashMessage(message), sig]);
      const r = await chain.adapter.rpc("eth_call", [{ to: getAddress(address), data }, "latest"]);
      return String(r).slice(0, 10).toLowerCase() === "0x1626ba7e" ? { ok: true, kind: "contract" } : { ok: false, why: "mismatch" };
    } catch {
      return { ok: false, why: "mismatch" };
    }
  }
  const signatureRefusal = (why) =>
    why === "notOnChain"
      ? "this wallet signs as a smart-contract account that is not deployed on this chain, so its signature cannot be checked here"
      : why === "chain"
        ? "the chain could not be reached to check that signature: try again in a minute"
        : "signature does not match that address: request a new wallet signature and try again";

  /** S:2237-2256: tries every live challenge this browser asked for, for this wallet + purpose; the one that matches is spent. */
  async function consume(address, signature, purpose = "signin", browser = null, domain = null) {
    const use = Object.hasOwn(PURPOSES, purpose) ? purpose : "signin";
    const a = lc(address);
    if (!browser) return { error: "request a wallet signature first: it may have expired" };
    // with `domain`, only a message naming that site counts (EIP-4361: the domain the wallet showed is the one signing in)
    const ai = keys.index(a);
    const rows = db
      .prepare("SELECT * FROM challenges WHERE address = ? AND purpose = ? AND browser = ? AND expires_at > ? ORDER BY expires_at DESC")
      .all(ai, use, browser, clock())
      .map((r) => ({ ...r, address: a, message: keys.open(r.message) }))
      .filter((r) => r.message && (!domain || r.message.startsWith(`${domain} wants you to sign in`)));
    if (!rows.length) return { error: "request a wallet signature first: it may have expired" };
    let why = "mismatch";
    for (const n of rows) {
      const v = await signatureIsValid(a, n.message, signature);
      if (!v.ok) {
        if (v.why === "notOnChain" || v.why === "chain") why = v.why;
        continue;
      }
      const gone = db.prepare("DELETE FROM challenges WHERE address = ? AND purpose = ? AND nonce = ?").run(keys.index(a), use, n.nonce);
      if (gone.changes !== 1) continue; // a racing request spent it first
      return { ok: true, kind: v.kind };
    }
    return { error: signatureRefusal(why) };
  }

  async function walletSignIn(address, signature, browser, domain = null) {
    if (!isAddress(address)) fail(400, "bad address");
    const r = await consume(address, signature, "signin", browser, domain);
    if (r.error) fail(401, r.error);
    const wallet = lc(address);
    accountCache.delete(wallet);
    const account = await accountOf(chain, wallet).catch(() => 0);
    accountCache.set(wallet, { at: clock(), account });
    return { token: create({ kind: "wallet", wallet, account }), wallet, account };
  }

  // --- email accounts -------------------------------------------------------------------
  /** A vouch that was sent but not seen landing: read its receipt, and fill the account in. */
  async function finishVouch(login) {
    if (login.account || !login.vouch_tx) return login;
    const r = await vouchedAccountOf(chain, login.vouch_tx);
    if (r.account) db.prepare("UPDATE logins SET account = ? WHERE id = ?").run(r.account, login.id);
    if (r.reverted) db.prepare("UPDATE logins SET vouch_tx = NULL WHERE id = ?").run(login.id);
    return q.login.get(login.id);
  }

  async function register({ email, username, password, adult, terms, invite, inviteCode }, ip) {
    if (!limit(`reg:${ip}`, 10, HOUR)) fail(429, "slow down");
    if (invite !== undefined && !/^0x([0-9a-fA-F]{2})*$/.test(String(invite))) fail(400, "invite must be the invite code's signature, as hex");
    email = String(email ?? "").trim().toLowerCase();
    username = String(username ?? "").trim();
    password = String(password ?? "");
    if (email.length > 254 || !EMAIL_RE.test(email)) fail(400, "enter a valid email");
    if (!USERNAME_RE.test(username)) fail(400, "username must be 3-24 characters: letters, numbers, _ . -");
    if (isReservedName(username)) fail(400, "that name is unavailable");
    if (q.loginByName.get(username)) fail(409, "that name is taken");
    if (password.length < 8) fail(400, "password needs at least 8 characters");
    if (password.length > MAX_PW) fail(400, "password is too long");
    // B1/B2, after the fields as on the site: the operator vouches with RH_FLAG_ADULT | RH_FLAG_TERMS, so the person must have said both
    if (adult !== true) fail(400, "confirm you are 18 or older", { need: "adult" });
    if (terms !== true) fail(400, "accept the terms first", { need: "terms" });
    need(chain, "vouchAccount"); // 503 before any hashing when this world has no rhAccounts
    if (handleGuard) {
      const why = await handleGuard(username, { email: true }, { asker: { ip } });
      if (why) fail(409, why, { handleReserved: true });
    }
    if (inviteCode !== undefined && invite === undefined) {
      // B2: the code never goes on-chain; its key signs RhInvite(operator), the redeemer of a vouch (ACCOUNTS.md)
      const code = normInviteCode(inviteCode);
      if (code.length < 4) fail(400, "enter your invite code");
      if (!chain.operator()) fail(503, "no operator to vouch with");
      invite = await inviteSignature(chain, code, chain.operator());
    }
    // R1: an invite signature one of the game's own published keys made (a code someone registered at such an address)
    if (invite !== undefined && invite !== "0x" && refuseWallet && chain.operator()) {
      const signer = await inviteSigner(chain, invite, chain.operator()).catch(() => null);
      if (signer && refused(signer)) fail(403, "that invite was signed by one of the game's own published keys: use an invite code of your own");
    }
    const emailTaken = !!q.loginByEmail.get(keys.index(email));
    const secret = await hashPassword(password);
    let id;
    try {
      // the index again, after the await: a rotation meanwhile moved every stored one to a new epoch
      id = Number(db.prepare("INSERT INTO logins (username, email_idx, secret, created_at) VALUES (?,?,?,?)").run(username, emailTaken ? null : keys.index(email), secret, clock()).lastInsertRowid);
    } catch {
      fail(409, "that name is taken");
    }
    let account = 0;
    try {
      const v = await vouchAccount(chain, { username, invite: invite ?? "0x" });
      db.prepare("UPDATE logins SET vouch_tx = ?, account = ? WHERE id = ?").run(v.hash, v.account ?? 0, id);
      account = v.account ?? 0;
      // the name rule checked this @handle before the vouch: the check after the fact keeps it (round 6, V5)
      if (handleGuard) noteMove?.(v.hash, { account, handle: username, verdict: "allowed" });
    } catch (e) {
      const login = q.login.get(id);
      if (!login.vouch_tx) db.prepare("DELETE FROM logins WHERE id = ?").run(id); // nothing reached the chain
      throw e;
    }
    const token = create({ kind: "email", account, loginId: id, sudoMs: NEW_ACCOUNT_SUDO_MS });
    return { token, username, account, ...(emailTaken ? { emailNotAdded: true } : {}) };
  }

  async function login({ identifier, email, password }, ip) {
    if (!limit(`login:${ip}`, 20, 15 * MIN)) fail(429, "slow down");
    const idf = String(identifier ?? email ?? "").trim().slice(0, 254);
    // per name or email, known or not (the same answer either way); only failures count, so the owner's own sign-ins never use it up.
    // The limiter keys on a day-keyed tag, so not even this process's memory keeps the email as typed.
    const who = `loginfail:${memTag(idf.toLowerCase(), clock)}`;
    if (limit.peek(who) >= LOGIN_FAILS_MAX) fail(429, "too many failed sign-ins for that account: wait 15 minutes");
    // the scrypt place is taken before the lookup: a busy desk answers 503 whether or not the account exists
    const slot = reserveHash();
    let row;
    try {
      row = idf.includes("@") ? q.loginByEmail.get(keys.index(idf.toLowerCase())) : q.loginByName.get(idf);
    } catch (e) {
      releaseHash(slot);
      throw e;
    }
    const wrong = () => (limit(who, LOGIN_FAILS_MAX, 15 * MIN), fail(401, "wrong credentials"));
    if (!row) {
      await dummyCheck(String(password ?? ""), slot);
      wrong();
    }
    if (!(await checkPassword(String(password ?? ""), row.secret, slot))) wrong();
    if (row.totp_enabled_at) {
      if (!limit(`pend:${row.id}`, 10, 15 * MIN)) {
        lockoutAlert(row);
        fail(429, "too many sign-in attempts on this account: wait 15 minutes");
      }
      const pending = rand(16);
      pendingLogins.set(pending, { loginId: row.id, expires: clock() + PENDING_LOGIN_MS, tries: 0 });
      return { twofa: "totp", pending };
    }
    const l = await finishVouch(row).catch(() => row);
    return { token: create({ kind: "email", account: l.account, loginId: l.id }), username: l.username, account: l.account };
  }

  function lockoutAlert(row) {
    if (!row.account || !limit(`lockalert:${row.id}`, 1, DAY)) return;
    notify(row.account, { kind: "alert", icon: "🚨", text: "Too many failed two-factor attempts on your account. If that was not you, someone may have your password: change it and end other sessions." });
  }

  /** Verify AND burn: a code's step must be newer than the last one this login used (atomic). */
  function totpConsume(row, sealed, code) {
    const step = totpVerify(keys.open(sealed), code, clock());
    if (!step) return false;
    return db.prepare("UPDATE logins SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)").run(step, row.id, step).changes === 1;
  }

  async function loginTotp({ pending, code }, ip) {
    if (!limit(`totp:${ip}`, 30, 15 * MIN)) fail(429, "too many attempts: slow down");
    const p = pendingLogins.get(String(pending ?? ""));
    if (!p || p.expires < clock()) fail(401, "2FA session expired: sign in again");
    const row = q.login.get(p.loginId);
    if (!limit(`totp-user:${p.loginId}`, 10, 15 * MIN)) {
      lockoutAlert(row);
      fail(429, "too many attempts on this account: wait 15 minutes");
    }
    if (!row?.totp_enabled_at || !totpConsume(row, row.totp_secret, code)) {
      if (++p.tries >= 5) pendingLogins.delete(String(pending));
      fail(401, "wrong code: try again");
    }
    pendingLogins.delete(String(pending));
    const l = await finishVouch(row).catch(() => row);
    return { token: create({ kind: "email", account: l.account, loginId: l.id }), username: l.username, account: l.account };
  }

  // --- "confirm it's you" ------------------------------------------------------------------
  const sudoActive = (s) => !!(s?.sudo_until && s.sudo_until > clock());
  function grantSudo(s, ms = SUDO_MS) {
    const until = clock() + ms;
    const since = sudoActive(s) && s.sudo_since ? s.sudo_since : clock();
    db.prepare("UPDATE sessions SET sudo_until = ?, sudo_since = ? WHERE token = ?").run(until, since, s.token);
    s.sudo_until = until;
    s.sudo_since = since;
    return until;
  }
  function keepSudo(s) {
    if (!sudoActive(s)) return 0;
    const since = s.sudo_since || s.sudo_until - SUDO_MS;
    const until = Math.max(s.sudo_until, Math.min(clock() + SUDO_MS, since + SUDO_MAX_MS));
    if (until !== s.sudo_until) db.prepare("UPDATE sessions SET sudo_until = ?, sudo_since = ? WHERE token = ?").run(until, since, s.token);
    s.sudo_until = until;
    return until;
  }
  function endSudo(s) {
    db.prepare("UPDATE sessions SET sudo_until = NULL, sudo_since = NULL WHERE token = ?").run(s.token);
    s.sudo_until = 0;
  }
  /** A change to how the account signs in: what other sessions proved no longer describes it. */
  function sudoOthersOff(s) {
    if (s.account) db.prepare("UPDATE sessions SET sudo_until = NULL WHERE account = ? AND token <> ?").run(s.account, s.token);
    if (s.login_id) db.prepare("UPDATE sessions SET sudo_until = NULL WHERE login_id = ? AND token <> ?").run(s.login_id, s.token);
  }
  const loginOf = (s) => (s.login_id ? q.login.get(s.login_id) : s.account ? q.loginByAccount.get(s.account) : null);

  /** Proves this is the account's owner (S:14072): the password AND the authenticator when on; a wallet-only account signs a `manage` message. */
  async function ownershipRefusal(s, b = {}) {
    if (sudoActive(s)) return null;
    const pick = (k) => (b.current && typeof b.current === "object" && b.current[k] ? b.current[k] : b[k]);
    const offered = ["password", "code", "address", "signature"].some((k) => pick(k));
    const login = loginOf(s);
    if (!offered) {
      if (login) return "confirm it's you first: enter your password" + (login.totp_enabled_at ? " and a code from your authenticator" : "");
      return "confirm it's you first: sign a confirmation with your wallet";
    }
    const key = s.account || s.login_id || s.wallet;
    if (!limit(`own:${key}`, 12, 15 * MIN)) return "too many attempts: wait 15 minutes and try again";
    if (login) {
      if (!(await checkPassword(String(pick("password") ?? ""), login.secret))) return "enter your account password to make this change";
      if (login.totp_enabled_at && !totpConsume(login, login.totp_secret, pick("code"))) return "enter a valid, unused code from your authenticator app";
    } else {
      const addr = lc(pick("address"));
      if (!isAddress(addr)) return "sign with the wallet you signed in with to make this change";
      const mine = addr === s.wallet || (s.account && (await walletsOf(chain, s.account).catch(() => [])).includes(addr));
      if (!mine) return "sign with a wallet linked to this account";
      const r = await consume(addr, pick("signature"), "manage", s.browser);
      if (r.error) return r.error;
    }
    grantSudo(s);
    return null;
  }
  async function requireOwnership(s, b) {
    const err = await ownershipRefusal(s, b);
    if (err) fail(401, err, { code: err.startsWith("confirm it's you") ? "need_verify" : "verify_failed" });
  }

  // --- two-factor management ------------------------------------------------------------------
  function emailLogin(s) {
    const login = loginOf(s);
    if (!login) fail(400, "an authenticator protects an email account's sign-in; your wallet is already your key");
    return login;
  }
  async function totpSetup(s, b) {
    const login = emailLogin(s);
    await requireOwnership(s, b);
    const secret = b32encode(randomBytes(20));
    db.prepare("UPDATE logins SET totp_pending = ? WHERE id = ?").run(keys.seal(secret), login.id);
    const uri = `otpauth://totp/SendTown:${encodeURIComponent(login.username)}?secret=${secret}&issuer=SendTown&digits=6&period=30`;
    return { secret, uri };
  }
  function totpEnable(s, { code }) {
    const login = emailLogin(s);
    if (!limit(`totpenable:${login.id}`, 12, 15 * MIN)) fail(429, "too many attempts: wait 15 minutes and try again");
    if (!login.totp_pending) fail(400, "run setup first");
    if (!totpConsume(login, login.totp_pending, code)) fail(400, "wrong code: check your authenticator app");
    db.prepare("UPDATE logins SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled_at = ? WHERE id = ?").run(clock(), login.id);
    if (login.account) notify(login.account, { kind: "alert", icon: "🔐", text: "Authenticator two-factor is on. Every sign-in now needs a code from your app." });
    sudoOthersOff(s);
    return { ok: true };
  }
  /** S:14024: turning it off must pass the factor itself (12 tries per 15 min), unless the window is open. */
  async function totpDisable(s, b) {
    const login = emailLogin(s);
    if (!login.totp_enabled_at) fail(400, "two-factor is not on");
    if (!sudoActive(s)) {
      if (!limit(`factor:${login.id}`, 12, 15 * MIN)) fail(429, "too many attempts: wait 15 minutes and try again");
      if (!totpConsume(login, login.totp_secret, b.code)) fail(401, "enter a valid, unused code from your authenticator app first");
    }
    db.prepare("UPDATE logins SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL WHERE id = ?").run(login.id);
    sudoOthersOff(s);
    if (login.account) notify(login.account, { kind: "alert", icon: "🔓", text: "Two-factor was turned OFF on your account. Not you? Turn it back on and end your other sessions." });
    return { ok: true };
  }

  async function changePassword(s, b) {
    const login = emailLogin(s);
    if (!limit(`pwchange:${login.id}`, 10, HOUR)) fail(429, "slow down");
    const next = String(b.password ?? b.next ?? "");
    if (next.length < 8) fail(400, "password needs at least 8 characters");
    if (next.length > MAX_PW) fail(400, "password is too long");
    await requireOwnership(s, b.current ? b : { current: { password: b.currentPassword, code: b.code } });
    db.prepare("UPDATE logins SET secret = ? WHERE id = ?").run(await hashPassword(next), login.id);
    const ended = endOthers(s);
    if (login.account) notify(login.account, { kind: "alert", icon: "🔑", text: "Your password was changed, and every other session was signed out." });
    return { ok: true, endedOthers: ended };
  }

  // --- the session list ------------------------------------------------------------------------
  const mineWhere = (s) => (s.account ? ["account = ?", s.account] : s.login_id ? ["login_id = ?", s.login_id] : ["wallet_idx = ? AND account = 0", keys.index(lc(s.wallet))]);
  function list(s) {
    const [w, v] = mineWhere(s);
    return db
      .prepare(`SELECT token, kind, created_at, expires_at, last_seen FROM sessions WHERE ${w} AND expires_at > ? ORDER BY created_at DESC LIMIT 50`)
      .all(v, clock())
      .map((r) => ({ current: r.token === s.token, id: r.token.slice(0, 12), kind: r.kind, startedAt: r.created_at, lastSeen: r.last_seen || r.created_at, expiresAt: r.expires_at }));
  }
  function endOthers(s) {
    const [w, v] = mineWhere(s);
    return Number(db.prepare(`DELETE FROM sessions WHERE ${w} AND token <> ?`).run(v, s.token).changes);
  }
  const logout = (s) => db.prepare("DELETE FROM sessions WHERE token = ?").run(s.token);
  /** Ends every session a wallet signed in (but `exceptToken`'s): how many. The gate's "sign out everywhere" (gate/index.mjs). */
  const endWallet = (wallet, exceptToken = null) => Number(db.prepare("DELETE FROM sessions WHERE wallet_idx = ? AND token <> ?").run(keys.index(lc(wallet)), exceptToken ?? "").changes);

  function sweep() {
    const t = clock();
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(t);
    db.prepare("DELETE FROM challenges WHERE expires_at <= ?").run(t);
    for (const [k, p] of pendingLogins) if (p.expires < t) pendingLogins.delete(k);
  }

  /** Is this session's account (any of its wallets) a moderator on-chain? */
  /**
   * The wallets a session may draw a role from: its own and its account's, never one the game itself holds (the
   * practice chain's published test accounts: the deployer is a moderator from the seed). Defence in depth behind
   * the sign-in refusal: a session or a link made before it, or a wallet linked to an account, grants nothing.
   */
  async function roleWallets(s, account) {
    const all = new Set([...(s?.wallet ? [lc(s.wallet)] : []), ...(account ? await walletsOf(chain, account).catch(() => []) : [])]);
    return new Set([...all].filter((w) => !refused(w)));
  }
  async function isModeratorSession(s, account) {
    const wallets = await roleWallets(s, account);
    for (const w of wallets) if (await isModerator(chain, w).catch(() => false)) return true;
    return false;
  }

  async function me(req) {
    const s = current(req);
    if (!s) return { status: 200, body: { signedIn: false, net } };
    // an ended session is an answer, not an error: the page shows "sign in again" (and the browser logs nothing)
    if (s.stale) return { status: 200, body: { signedIn: false, stale: true, error: "your session ended: sign in again", net }, headers: { "Set-Cookie": clearCookie() } };
    const account = await accountFor(s);
    const login = loginOf(s);
    return {
      status: 200,
      body: {
        signedIn: true,
        net,
        kind: s.kind,
        wallet: s.wallet,
        account,
        username: login?.username ?? null,
        twofa: login?.totp_enabled_at ? "totp" : null,
        sudoUntil: sudoActive(s) ? s.sudo_until : null,
        moderator: await isModeratorSession(s, account),
      },
    };
  }

  return {
    COOKIE,
    cookie,
    clearCookie,
    preSession,
    browserOf,
    create,
    current,
    requireSession,
    requireAccount,
    accountFor,
    challenge,
    consume,
    walletSignIn,
    register,
    login,
    loginTotp,
    finishVouch,
    ownershipRefusal,
    requireOwnership,
    grantSudo,
    keepSudo,
    endSudo,
    sudoActive,
    totpSetup,
    totpEnable,
    totpDisable,
    changePassword,
    list,
    endOthers,
    logout,
    endWallet,
    sweep,
    me,
    isModeratorSession,
    roleWallets,
    refusedWallet: refused,
    loginOf,
    pendingLogins,
  };
}
