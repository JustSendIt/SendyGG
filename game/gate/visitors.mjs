/**
 * The shared practice world's visitors (public mode, game/PUBLIC.md). Every visitor through the public
 * origin gets an account of their own on the practice chain, so they play without a wallet:
 *
 *   - a key made here on first need, encrypted (AES-256-GCM, the save's keyring: game/sendrh/keyring.mjs,
 *     game/PRIVACY.md) in visitors.db in the practice save's own 0700 folder (0600 files), and bound to an
 *     HttpOnly cookie (only its SHA-256 is stored).
 *     Losing the cookie means a new account (an email sign-in, when it is open, keeps it: claim());
 *   - funded once: practice ETH (a journaled hardhat_setBalance, so a restart replays it), and the
 *     world faucet's $SEND drip, sent from the account itself;
 *   - the server signs only for that account: its transactions (as an impersonated sender of the
 *     in-process chain, journaled like every move) and its personal_sign / eth_signTypedData_v4, so the
 *     practice sign-in and the Send ID work without a wallet;
 *   - limits: new accounts for everyone a day, and per visitor address an hour and a day only when set
 *     (off by default; counted under a day-keyed tag of the address, util.ipTag, never the address);
 *     each account's moves a minute and a day, and everyone's a day.
 */
import { DatabaseSync } from "node:sqlite";
import { chmodSync, closeSync, existsSync, openSync } from "node:fs";
import path from "node:path";
import { Interface, Wallet, getAddress, getBytes, isHexString } from "ethers";
import { migrateDb, specOf } from "../sendrh/atrest.mjs";
import { keyDirOf, openKeyring } from "../sendrh/keyring.mjs";
import { DAY, HOUR, LIMIT, MIN, lc, noteRefusal, now, parseCookies, privateDir, rand, rateLimiter, sha256, utcDay } from "../sendrh/util.mjs";

export const VISITOR_COOKIE = "forge_visitor";
const FAUCET = new Interface(["function drip() returns (uint256)"]);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS visitors (
  id INTEGER PRIMARY KEY,
  cookie TEXT NOT NULL UNIQUE,         -- SHA-256 of the cookie; the cookie itself is never stored
  address TEXT NOT NULL UNIQUE,        -- lower case
  key TEXT NOT NULL,                   -- the account's key, encrypted (the save's keyring)
  created_at INTEGER NOT NULL,
  funded_eth_at INTEGER,
  funded_send_at INTEGER,
  login_id INTEGER UNIQUE,             -- the practice email login that keeps this account (claim)
  seen_at INTEGER                      -- when the owner's cookie was last used (its 30-day life: OWNER_COOKIE); null: not counted yet
);
CREATE TABLE IF NOT EXISTS sendrh_links (
  sub_hash   TEXT PRIMARY KEY,         -- SHA-256 of SendRH.com's id for this account on this game (random there, never its users.id)
  visitor_id INTEGER NOT NULL UNIQUE,  -- the practice account it signs in to
  send_no    INTEGER,                  -- its Send ID on SendRH.com, and the rest as of the last sign-in (public there)
  username   TEXT,
  points     INTEGER,
  level      INTEGER,
  title      TEXT,
  linked_at  INTEGER NOT NULL,
  seen_at    INTEGER NOT NULL,
  post_sub   TEXT,                     -- SendRH.com's id for this account on this game, sealed (the save's keyring): what a post names
  post_ok    INTEGER NOT NULL DEFAULT 0, -- 1: the member ticked "Post pictures and clips you choose to your Send Wall" (send.post)
  picture    TEXT,                     -- the file name of their SendRH.com profile picture (send.picture: public there), or null
  picture_asked INTEGER NOT NULL DEFAULT 0, -- 1: a sign-in since the game asked for send.picture (0: linked before; "sign in again")
  refresh    TEXT,                     -- SendRH.com's refresh token for this member (offline_access), sealed (the save's keyring): keeps Send Power live
  live_at    INTEGER,                  -- when Send Power, level and title were last read from SendRH.com (a sign-in or a refresh)
  play_sub   TEXT,                     -- as post_sub, for a Send Power match (send.play): kept after a revoke, so a match under way can finish
  play_ok    INTEGER NOT NULL DEFAULT 0, -- 1: the member ticked "Play other members with your Send Power" (send.play)
  verified   INTEGER                   -- SendRH.com's yes (1) or no (0) to "passed the holder check" (send.verified); null: they never shared it
);`;
// columns added after the table first shipped (a save from before gets them, empty)
const LATER_COLUMNS = [
  "ALTER TABLE visitors ADD COLUMN seen_at INTEGER",
  "ALTER TABLE sendrh_links ADD COLUMN post_sub TEXT",
  "ALTER TABLE sendrh_links ADD COLUMN post_ok INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE sendrh_links ADD COLUMN picture TEXT",
  "ALTER TABLE sendrh_links ADD COLUMN picture_asked INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE sendrh_links ADD COLUMN refresh TEXT",
  "ALTER TABLE sendrh_links ADD COLUMN live_at INTEGER",
  "ALTER TABLE sendrh_links ADD COLUMN play_sub TEXT",
  "ALTER TABLE sendrh_links ADD COLUMN play_ok INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE sendrh_links ADD COLUMN verified INTEGER",
];

/**
 * @param o.dir    the practice save's folder for visitors (0700)
 * @param o.keys   the save's keyring (default: <save>/keys, beside `dir`)
 * @param o.cfg    gate/config.mjs readConfig()
 * @param o.chain  { world(), rpc(method, params), fund(address, weiHex), send(tx) } from server.mjs: the
 *                 practice chain, its journaled balance grant and its journaled send
 */
/** What a browser whose practice account already has a Send ID is told when the link would take over another one. */
export const CONNECTED_ELSEWHERE = "This SendRH.com account is already connected to another practice account. Nothing changed: keep playing as you are, or sign in with SendRH.com from the title on a fresh browser to play that account.";
export const CONNECTED_OTHER = "This practice account is already connected to a different SendRH.com account. Nothing changed.";

/**
 * The owner's cookie (@send's practice account, gate/owner.mjs): it opens the owner's desks, so it lives 30 days
 * from its last use, not a year. The count is kept here in the save (`seen_at`), so a restart or a deploy changes
 * nothing; a cookie never counted before starts counting when it is next used. It applies only while the account has
 * another way in (a SendRH.com link or a practice email sign-in): with none, an expired cookie would lock @send out
 * for good, so that account's cookie keeps the year every account has.
 */
export const OWNER_COOKIE = { days: 30, renewEveryMs: HOUR };
export const NO_WAY_BACK = "Connect your SendRH.com account first: this practice account has no other way in, so signing out would lock you out of it for good. (To sign every other browser out and stay signed in here, choose \"Sign out everywhere else\".)";

export function createVisitors({ dir, cfg, chain, keys = openKeyring(keyDirOf(path.dirname(dir))), clock = now, log = () => {}, ownerWallet = () => null }) {
  privateDir(dir);
  const file = path.join(dir, "visitors.db");
  if (!existsSync(file)) closeSync(openSync(file, "a", 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 2000;");
  db.exec(SCHEMA);
  for (const sql of LATER_COLUMNS) {
    try {
      db.exec(sql);
    } catch {} // there already
  }
  db.exec("CREATE INDEX IF NOT EXISTS sendrh_links_picture ON sendrh_links(picture)");
  migrateDb(db, specOf("visitors/visitors.db"), keys, { legacyFile: path.join(dir, "keys.json") });
  const limit = rateLimiter(clock);
  const funding = new Map(); // id -> Promise (one funding at a time per visitor)
  const V = cfg.visitor;
  const q = {
    byCookie: db.prepare("SELECT * FROM visitors WHERE cookie = ?"),
    byAddress: db.prepare("SELECT * FROM visitors WHERE address = ?"),
    byLogin: db.prepare("SELECT * FROM visitors WHERE login_id = ?"),
    byId: db.prepare("SELECT * FROM visitors WHERE id = ?"),
    insert: db.prepare("INSERT INTO visitors (cookie, address, key, created_at) VALUES (?,?,?,?)"),
    count: db.prepare("SELECT COUNT(*) AS n FROM visitors WHERE created_at >= ?"),
    linkBySub: db.prepare("SELECT * FROM sendrh_links WHERE sub_hash = ?"),
    linkOf: db.prepare("SELECT * FROM sendrh_links WHERE visitor_id = ?"),
    people: db.prepare("SELECT v.address, v.created_at, l.linked_at FROM visitors v LEFT JOIN sendrh_links l ON l.visitor_id = v.id"),
  };
  const addresses = new Set(db.prepare("SELECT address FROM visitors").all().map((r) => r.address));

  const cookieOf = (value, maxAge = 365 * 86400) => `${VISITOR_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cfg.https ? "; Secure" : ""}`;
  // --- the owner's cookie, and signing out (OWNER_COOKIE) ---
  const isOwner = (row) => {
    try {
      const w = ownerWallet();
      return Boolean(w) && lc(w) === row.address;
    } catch {
      return false; // (the owner's record can't be read just now: nobody is signed out for that)
    }
  };
  const wayBack = (row) => Boolean(row.login_id || q.linkOf.get(row.id));
  const shortLife = (row) => isOwner(row) && wayBack(row);
  const lifeOf = (row) => (shortLife(row) ? OWNER_COOKIE.days * 86400 : 365 * 86400);
  /** A new cookie for account `id`: every copy of the one before is no account any more. Its Set-Cookie line. */
  function issue(id) {
    const cookie = rand(32);
    db.prepare("UPDATE visitors SET cookie = ?, seen_at = ? WHERE id = ?").run(sha256(cookie), clock(), id);
    return cookieOf(cookie, lifeOf(q.byId.get(id)));
  }
  const cookieIn = (req) => {
    const c = parseCookies(req?.headers?.cookie)[VISITOR_COOKIE];
    return c && /^[0-9a-f]{64}$/.test(c) ? c : null;
  };
  const shape = (row) => (row ? { id: row.id, address: getAddress(row.address), createdAt: row.created_at, funded: Boolean(row.funded_eth_at), fundedSend: Boolean(row.funded_send_at), loginId: row.login_id ?? null } : null);

  /** This browser's visitor, or null (no cookie, or one from before a reset). */
  function current(req) {
    const c = cookieIn(req);
    if (!c) return null;
    const row = q.byCookie.get(sha256(c));
    if (row && shortLife(row)) {
      // the owner's: 30 days from its last use (counted from now when it never was), renewed as it is used
      const t = clock(), seen = row.seen_at ?? t;
      if (t - seen > OWNER_COOKIE.days * DAY) return null; // unused that long: the owner signs in again
      if (row.seen_at == null || t - seen >= OWNER_COOKIE.renewEveryMs) db.prepare("UPDATE visitors SET seen_at = ? WHERE id = ?").run(t, row.id);
    }
    return shape(row);
  }
  /** The owner's cookie again with 30 more days in the browser (a page load's Set-Cookie), or null for anyone else. */
  function renewal(req) {
    const c = cookieIn(req);
    const row = c && current(req) ? q.byCookie.get(sha256(c)) : null;
    return row && shortLife(row) ? cookieOf(c, lifeOf(row)) : null;
  }
  /**
   * Signs this account's cookie out: the stored hash is replaced, so the cookie (and any copy of it, in a backup or
   * another profile) is no account from now on. { setCookie }: the line that clears it here, or with `stay` this
   * browser's new one ("sign out everywhere else"). An account with no other way in is not signed out (409,
   * NO_WAY_BACK) unless it stays; a guest's that isn't the owner's may be left for good with `forget`.
   */
  function signOut(v, { stay = false, forget = false } = {}) {
    const row = q.byId.get(v.id);
    if (!row) return { setCookie: cookieOf("", 0) };
    if (!stay && !wayBack(row) && (isOwner(row) || !forget)) throw Object.assign(new Error(NO_WAY_BACK), { status: 409, noWayBack: true });
    const fresh = issue(row.id);
    return { setCookie: stay ? fresh : cookieOf("", 0), owner: isOwner(row) };
  }

  /**
   * A new account for this browser: { visitor, setCookie }. `ip` is util.ipTag's (a tag, never the address).
   * `signIn`: made for a "Sign in with SendRH.com" (an account that already exists there), so the per-network caps
   * don't apply; everyone's daily ceiling still does.
   */
  function create(ip, { signIn = false, net = null } = {}) {
    // per address only when a cap is set (0: as many as they like); a visitor reads "your network", not "this address".
    // `net` (util.netTag: an IPv6 /48) counts a home line's many /64s together, so they can't each take a day's worth
    const wide = !signIn && net && V.perNetDay > 0;
    const day = (!signIn && V.perIpDay > 0 && limit.peek(`new:d:${ip}`) >= V.perIpDay) || (wide && limit.peek(`new:n:${net}`) >= V.perNetDay);
    if (day || (!signIn && V.perIpHour > 0 && limit.peek(`new:h:${ip}`) >= V.perIpHour)) {
      throw Object.assign(new Error(`Your network has made enough new practice accounts ${day ? "for today" : "for this hour"} (everyone on a shared connection counts together). Keep playing the one you have, or try again ${day ? "tomorrow" : "in a little while"}.`), { status: 429 });
    }
    if (!signIn && V.perIpHour > 0) limit(`new:h:${ip}`, V.perIpHour, HOUR);
    if (q.count.get(clock() - DAY).n >= V.globalDay) throw Object.assign(new Error("the practice world has taken all the new players it takes today: try again tomorrow"), { status: 503 });
    if (!signIn && V.perIpDay > 0) limit(`new:d:${ip}`, V.perIpDay, DAY);
    if (wide) limit(`new:n:${net}`, V.perNetDay, DAY);
    const w = Wallet.createRandom();
    const cookie = rand(32);
    const id = Number(q.insert.run(sha256(cookie), lc(w.address), keys.seal(w.privateKey), clock()).lastInsertRowid);
    addresses.add(lc(w.address));
    log(`practice: a new visitor account (#${id})`);
    return { visitor: shape(q.byId.get(id)), setCookie: cookieOf(cookie) };
  }

  /** The account's signer (never leaves this process). */
  function signer(v) {
    const row = q.byId.get(v.id);
    return new Wallet(keys.open(row.key));
  }

  /**
   * Funds the account once: practice ETH, then the faucet's $SEND drip from the account itself.
   * Idempotent; each half is retried on the next call if it failed (the world still building, the faucet empty).
   */
  function fund(v) {
    if (funding.has(v.id)) return funding.get(v.id);
    const run = (async () => {
      let row = q.byId.get(v.id);
      if (!row.funded_eth_at) {
        const wei = BigInt(Math.round(V.eth * 1e6)) * 10n ** 12n;
        await chain.fund(getAddress(row.address), "0x" + wei.toString(16));
        db.prepare("UPDATE visitors SET funded_eth_at = ? WHERE id = ?").run(clock(), v.id);
      }
      row = q.byId.get(v.id);
      if (!row.funded_send_at) {
        const w = await chain.world();
        if (w?.faucet) {
          try {
            await chain.send({ from: getAddress(row.address), to: w.faucet, data: FAUCET.encodeFunctionData("drip") });
            db.prepare("UPDATE visitors SET funded_send_at = ? WHERE id = ?").run(clock(), v.id);
          } catch (e) {
            log(`practice: visitor #${v.id}'s first $SEND drip did not go through (${String(e.message).slice(0, 120)})`);
          }
        }
      }
      return shape(q.byId.get(v.id));
    })().finally(() => funding.delete(v.id));
    funding.set(v.id, run);
    return run;
  }

  /** Signs a message or typed data for the visitor's own account; refuses any other address. */
  async function sign(v, method, params) {
    const w = signer(v);
    if (method === "personal_sign") {
      const [data, address] = params;
      if (lc(address) !== lc(w.address)) throw Object.assign(new Error("the game signs only for your own practice account"), { code: -32602 });
      return w.signMessage(typeof data === "string" && isHexString(data) ? getBytes(data) : String(data));
    }
    if (method === "eth_signTypedData_v4") {
      const [address, json] = params;
      if (lc(address) !== lc(w.address)) throw Object.assign(new Error("the game signs only for your own practice account"), { code: -32602 });
      const td = typeof json === "string" ? JSON.parse(json) : json;
      const types = { ...td.types };
      delete types.EIP712Domain;
      return w.signTypedData(td.domain, types, td.message);
    }
    throw Object.assign(new Error(`${method} is not available`), { code: -32601 });
  }

  /**
   * A visitor's own move against the limits, in two steps (gate/index.mjs practiceOwn):
   *
   *   paceTx    before the move's preflight: the minute's pace is counted (a move that would revert counts here too, so
   *             nobody can ask for preflights without end), and a day's budget that is already spent refuses now;
   *   chargeTx  once the preflight passed: the day's budgets are counted. A move that would have reverted never
   *             reaches this, so it can't spend the account's day, its address's or everyone's.
   *
   * The day's budgets: the account's moves and contracts, its address's moves (`ip`, util.ipTag), its wider network's
   * (`net`, util.netTag: an IPv6 /48), and everyone's, the backstop. Each throws in words when over.
   */
  const over = (message, data) => Object.assign(new Error(message), { code: -32005, data });
  function dayBudgets(v, { deploy = false, ip = null, net = null } = {}) {
    const day = utcDay(clock());
    const shared = "the practice world has had all the moves it takes from your network today (everyone on a shared connection counts together): it opens again at 00:00 UTC";
    return [
      ...(deploy ? [[`dep:d:${v.id}:${day}`, V.deploysPerDay, `you've made ${V.deploysPerDay} contracts today on the practice world: it opens again at 00:00 UTC`, { daily: true }]] : []),
      [`tx:d:${v.id}:${day}`, V.txPerDay, `you've made ${V.txPerDay} moves today on the practice world: it opens again at 00:00 UTC`, { daily: true }],
      ...(ip && V.txPerIpDay > 0 ? [[`tx:ip:${ip}:${day}`, V.txPerIpDay, shared, { daily: true, network: true }]] : []),
      ...(net && V.txPerNetDay > 0 ? [[`tx:net:${net}:${day}`, V.txPerNetDay, shared, { daily: true, network: true }]] : []),
      [`tx:all:${day}`, V.globalTxDay, "the practice world has had all the moves it takes today: back at 00:00 UTC", { daily: true, global: true }],
    ];
  }
  const spent = (v, o) => {
    for (const [key, max, message, data] of dayBudgets(v, o)) if (limit.peek(key) >= max) throw (data.network && noteRefusal(LIMIT.movesDay), over(message, data));
  };
  function paceTx(v, o = {}) {
    spent(v, o);
    if (!limit(`tx:m:${v.id}`, V.txPerMin, MIN)) throw over(`slow down: at most ${V.txPerMin} moves a minute`, { rateLimited: true });
  }
  function chargeTx(v, o = {}) {
    spent(v, o); // (all of them first: a move one budget refuses is counted on none)
    for (const [key, max] of dayBudgets(v, o)) limit(key, max, DAY);
  }
  /** Both steps at once, for a move with no preflight between them. */
  function takeTx(v, o = {}) {
    paceTx(v, o);
    chargeTx(v, o);
  }
  /** How much of everyone's day is used: { moves, movesMax, accounts, accountsMax } (the owner's desk and the log). */
  const dayUse = () => ({ moves: limit.peek(`tx:all:${utcDay(clock())}`), movesMax: V.globalTxDay, accounts: q.count.get(clock() - DAY).n, accountsMax: V.globalDay });

  /**
   * An email sign-in keeps the account across browsers: the first sign-in binds this browser's account
   * to the login; a later sign-in elsewhere gets that account's cookie. { visitor, setCookie? }.
   */
  function claim(v, loginId) {
    const bound = q.byLogin.get(loginId);
    if (bound) {
      if (v && bound.id === v.id) return { visitor: shape(bound) };
      return { visitor: shape(q.byId.get(bound.id)), setCookie: issue(bound.id), switched: true }; // one browser at a time holds it
    }
    if (!v) return { visitor: null };
    if (!q.byId.get(v.id).login_id) db.prepare("UPDATE visitors SET login_id = ? WHERE id = ?").run(loginId, v.id);
    return { visitor: shape(q.byId.get(v.id)) };
  }

  /**
   * "Sign in with SendRH.com" (gate/sendrh-connect.mjs): `ident` = { sub, send_no, username, points, level, title }.
   * An account seen before signs this browser in to its practice account (a new cookie: one browser at a time, as
   * claim() does); a new one links this browser's practice account if it has one not linked yet, else a new one.
   * `ident.postOk`: the member ticked send.post, so a picture or clip they choose may go on their Send Wall (sendrhPoster);
   * the id is kept sealed for that, and a sign-in without the box clears it. `ident.picture`: their SendRH.com profile
   * picture's file name (send.picture), or null: a sign-in without it clears it. `ident.pictureAsked`: this sign-in could
   * have brought it (the trip shows the box; a wallet answer that carries the scope), so the link is no longer an old one.
   * `ident.refresh`: SendRH.com's refresh token (the member ticked "Stay up to date": offline_access), kept sealed so the
   * game can read their Send Power again while they play (gate/sendrh-connect.mjs live); a sign-in without one (a wallet
   * sign-in, or the box left unticked) keeps the one the link has, and SendRH.com's answer to it decides whether it still works.
   * `keep` (this browser's practice account already has a Send ID: "Connect your SendRH.com account"): that account
   * is linked, never swapped for another. A SendRH.com account already connected to a different practice account,
   * or this practice account already connected to a different SendRH.com account, is refused (409) and nothing
   * changes on either side.
   * { visitor, setCookie?, switched?, created? }
   */
  function sendrhLink(v, ident, ip, { keep = false } = {}) {
    const subHash = sha256("sendrh.com:" + String(ident.sub));
    const t = clock();
    const fields = [Number(ident.send_no) || null, String(ident.username ?? ""), Number(ident.points) || 0, Number(ident.level) || 0, ident.title == null ? null : String(ident.title), ident.postOk ? keys.seal(String(ident.sub)) : null, ident.postOk ? 1 : 0, ident.picture ? String(ident.picture) : null, ident.pictureAsked ? 1 : 0, ident.refresh ? keys.seal(String(ident.refresh)) : null, t];
    const known = q.linkBySub.get(subHash);
    if (keep && v) {
      if (known && known.visitor_id !== v.id) throw Object.assign(new Error(CONNECTED_ELSEWHERE), { status: 409, outcome: "taken" });
      if (!known && q.linkOf.get(v.id)) throw Object.assign(new Error(CONNECTED_OTHER), { status: 409, outcome: "taken-other" });
    }
    if (known) {
      db.prepare("UPDATE sendrh_links SET send_no = ?, username = ?, points = ?, level = ?, title = ?, post_sub = ?, post_ok = ?, picture = ?, picture_asked = MAX(picture_asked, ?), refresh = COALESCE(?, refresh), live_at = ?, seen_at = ? WHERE sub_hash = ?").run(...fields, t, subHash);
      allowPlay(subHash, ident);
      if (v && v.id === known.visitor_id) return { visitor: shape(q.byId.get(v.id)) };
      return { visitor: shape(q.byId.get(known.visitor_id)), setCookie: issue(known.visitor_id), switched: true };
    }
    let target = v && !q.linkOf.get(v.id) ? v : null;
    let setCookie;
    if (!target) ({ visitor: target, setCookie } = create(ip, { signIn: true }));
    db.prepare("INSERT INTO sendrh_links (sub_hash, visitor_id, send_no, username, points, level, title, post_sub, post_ok, picture, picture_asked, refresh, live_at, linked_at, seen_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(subHash, target.id, ...fields, t, t);
    allowPlay(subHash, ident);
    return { visitor: target, setCookie, created: Boolean(setCookie) };
  }
  /**
   * The member's link moves to `v`, the practice account this browser plays (gate/sendrh-connect.mjs move: the member
   * chose it after "Connect" said their SendRH.com account plays on another). Nothing of either account's own changes:
   * `v` keeps its Send ID and all its progress, the other keeps its own and plays on without the link. Refused (409) when
   * `v` is already connected to a different SendRH.com account. { visitor, from? (the account it left) }
   */
  function sendrhMove(v, ident) {
    if (!v) throw Object.assign(new Error("no practice account here"), { status: 400 });
    const subHash = sha256("sendrh.com:" + String(ident.sub));
    const known = q.linkBySub.get(subHash);
    const mine = q.linkOf.get(v.id);
    if (mine && mine.sub_hash !== subHash) throw Object.assign(new Error(CONNECTED_OTHER), { status: 409, outcome: "taken-other" });
    const from = known && known.visitor_id !== v.id ? shape(q.byId.get(known.visitor_id)) : null;
    db.exec("BEGIN IMMEDIATE");
    try {
      if (from) db.prepare("UPDATE sendrh_links SET visitor_id = ? WHERE sub_hash = ?").run(v.id, subHash);
      const r = sendrhLink(v, ident, null, { keep: true }); // (now this account's link: its fields brought up to date, or linked here new)
      db.exec("COMMIT");
      return { visitor: r.visitor, ...(from ? { from } : {}) };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  /** Whether the member lets the game play with their Send Power (`ident.playOk`: send.play), and the id a match names, sealed. */
  function allowPlay(subHash, ident) {
    db.prepare("UPDATE sendrh_links SET play_ok = ?, play_sub = COALESCE(?, play_sub) WHERE sub_hash = ?").run(ident.playOk ? 1 : 0, ident.playOk ? keys.seal(String(ident.sub)) : null, subHash);
  }
  /**
   * SendRH.com's yes or no to "passed the holder check" (gate/sendrh-connect.mjs, the one-box trip; null: the box was left
   * unticked), kept on this practice account's link when it's the same member's: "ok" | "none" (no link) | "other" (they
   * signed in there as someone else: nothing changes).
   */
  function sendrhVerified(visitorId, subId, verified) {
    const l = q.linkOf.get(visitorId);
    if (!l) return "none";
    if (l.sub_hash !== sha256("sendrh.com:" + String(subId))) return "other";
    db.prepare("UPDATE sendrh_links SET verified = ? WHERE visitor_id = ?").run(verified === true ? 1 : verified === false ? 0 : null, visitorId);
    return "ok";
  }
  /**
   * The member's id for a Send Power match (gate/sendrh-connect.mjs power), or null. `now` (locking in): only while they
   * allow it; finishing a match already under way needs no more than the id.
   */
  function sendrhPlayer(visitorId, { now: allowed = true } = {}) {
    const l = q.linkOf.get(visitorId);
    if (!l?.play_sub || (allowed && !l.play_ok)) return null;
    try {
      return keys.open(l.play_sub);
    } catch {
      return null;
    }
  }
  const sendrhPlayRevoked = (visitorId) => db.prepare("UPDATE sendrh_links SET play_ok = 0 WHERE visitor_id = ?").run(visitorId);
  /** A member's Send Power after a match, as SendRH.com's answer said: the practice account it's linked to, or null. */
  function sendrhPoints(subId, points) {
    const l = q.linkBySub.get(sha256("sendrh.com:" + String(subId)));
    if (l && Number.isFinite(points)) db.prepare("UPDATE sendrh_links SET points = ? WHERE sub_hash = ?").run(Number(points), l.sub_hash);
    return l?.visitor_id ?? null;
  }
  /** The SendRH.com link of a practice account, or null. */
  const sendrhLinkOf = (visitorId) => q.linkOf.get(visitorId) ?? null;
  /**
   * What a post to the member's Send Wall names (gate/sendrh-connect.mjs post): { sub, username } while they allow it
   * (send.post), else null. `revoked()` forgets it: sendrh.com said the member no longer allows it.
   */
  function sendrhPoster(visitorId) {
    const l = q.linkOf.get(visitorId);
    if (!l?.post_ok || !l.post_sub) return null;
    try {
      return { sub: keys.open(l.post_sub), username: l.username ?? "" };
    } catch {
      return null;
    }
  }
  const sendrhPostRevoked = (visitorId) => db.prepare("UPDATE sendrh_links SET post_ok = 0, post_sub = NULL WHERE visitor_id = ?").run(visitorId);
  /**
   * Keeping a member's Send Power live (gate/sendrh-connect.mjs live): their refresh token, opened (null: none, or one
   * this ring can't open), a new one in its place (SendRH.com rotates it on every use) with what was just read
   * (`seen`: { points, level, title }), and dropping it (SendRH.com refused it: revoked, expired, used twice). Nothing
   * here ever takes Send Power from anywhere but SendRH.com's own answers.
   */
  function sendrhRefreshOf(visitorId) {
    const l = q.linkOf.get(visitorId);
    if (!l?.refresh) return null;
    try {
      return keys.open(l.refresh);
    } catch {
      return null;
    }
  }
  function sendrhLive(visitorId, { refresh = null, seen = null } = {}) {
    if (refresh) db.prepare("UPDATE sendrh_links SET refresh = ? WHERE visitor_id = ?").run(keys.seal(String(refresh)), visitorId);
    if (seen) db.prepare("UPDATE sendrh_links SET points = ?, level = ?, title = ?, live_at = ? WHERE visitor_id = ?").run(Number(seen.points) || 0, Number(seen.level) || 0, seen.title == null ? null : String(seen.title), clock(), visitorId);
  }
  const sendrhDropRefresh = (visitorId) => db.prepare("UPDATE sendrh_links SET refresh = NULL WHERE visitor_id = ?").run(visitorId);
  /** Is `name` some linked member's SendRH.com profile picture now (the only files the game's picture route fetches)? */
  const sendrhPictureKnown = (name) => Boolean(db.prepare("SELECT 1 FROM sendrh_links WHERE picture = ? LIMIT 1").get(String(name)));

  return {
    current,
    create,
    /** Every practice account: { address (lower case), createdAt, linkedAt (connected to SendRH.com; null: not) }, for the site's numbers (stats.mjs). */
    people: () => q.people.all().map((r) => ({ address: r.address, createdAt: r.created_at, linkedAt: r.linked_at ?? null })),
    sendrhLink,
    sendrhLinkOf,
    sendrhMove,
    /** The link of the member SendRH.com names `sub` on this game, or null. */
    sendrhLinkBySub: (subId) => q.linkBySub.get(sha256("sendrh.com:" + String(subId))) ?? null,
    /** A practice account by its row id ({ id, address, ... }), or null. */
    byId: (id) => {
      const r = q.byId.get(Number(id));
      return r ? shape(r) : null;
    },
    sendrhPoster,
    sendrhPostRevoked,
    sendrhVerified,
    sendrhPlayer,
    sendrhPlayRevoked,
    sendrhPoints,
    sendrhPictureKnown,
    sendrhRefreshOf,
    sendrhLive,
    sendrhDropRefresh,
    fund,
    sign,
    signer,
    takeTx,
    paceTx,
    chargeTx,
    dayUse,
    claim,
    has: (a) => addresses.has(lc(a)),
    addresses: () => [...addresses],
    byAddress: (a) => shape(q.byAddress.get(lc(a))),
    clearCookie: () => cookieOf("", 0),
    renewal,
    signOut,
    limit,
    db,
    close: () => db.close(),
  };
}
