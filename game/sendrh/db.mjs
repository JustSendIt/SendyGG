/**
 * SendRH server: one SQLite file per chain (node:sqlite, built into Node; no
 * dependency), in game/.save/rh/ for the practice chain and game/.testnet/rh/
 * for the testnet. The folder is 0700 and the file 0600.
 *
 * `secure_delete` is on, so words a moderator deletes are overwritten in the
 * file rather than left in a free page.
 *
 * Encrypted at rest under the save's keyring (atrest.mjs DBS lists the columns,
 * game/PRIVACY.md the rules): the words and their salts, the bell's texts,
 * authenticator secrets, a session's wallet, a challenge's message and a picture's
 * salt (the pictures themselves are sealed files beside the database). Emails,
 * session wallets, challenge wallets and pictures' pixels are looked up by blind
 * index only.
 */
import { DatabaseSync } from "node:sqlite";
import { chmodSync, closeSync, existsSync, openSync } from "node:fs";
import path from "node:path";
import { migrateDb, specOf } from "./atrest.mjs";
import { addColumn, privateDir } from "./util.mjs";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);

-- A3: a session is its cookie's SHA-256; the cookie itself is never stored.
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                 -- 'wallet' (signed in with a SIWE signature) | 'email'
  wallet TEXT,                        -- the wallet that signed in (lower case), encrypted
  wallet_idx TEXT,                    -- its blind index, for "this wallet's sessions"
  account INTEGER NOT NULL DEFAULT 0, -- its on-chain Send ID (0 until the wallet signs up)
  login_id INTEGER,                   -- logins.id for an email session
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen INTEGER,
  sudo_until INTEGER,
  sudo_since INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account);

-- A5: EIP-4361 challenges, single-use, a pool of five per (wallet, purpose, browser): "browser" is the
-- SHA-256 of the short-lived pre-session cookie of the browser that asked, so nobody else can evict them.
-- "address" is the wallet's blind index and "message" the text issued, encrypted (the site's wallet_challenges).
CREATE TABLE IF NOT EXISTS challenges (
  address TEXT NOT NULL, purpose TEXT NOT NULL, nonce TEXT NOT NULL,
  message TEXT NOT NULL, expires_at INTEGER NOT NULL, browser TEXT,
  PRIMARY KEY (address, purpose, nonce)
);

-- A4/A9: email accounts. The email is kept only as a blind index (HMAC).
CREATE TABLE IF NOT EXISTS logins (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email_idx TEXT UNIQUE,              -- the email's blind index; NULL when the email was already on another account (emailNotAdded)
  secret TEXT NOT NULL,               -- scrypt salt:hash
  account INTEGER NOT NULL DEFAULT 0, -- the Send ID the operator vouched (0 while the vouch is pending)
  vouch_tx TEXT,
  created_at INTEGER NOT NULL,
  totp_secret TEXT,                   -- encrypted (the keyring)
  totp_pending TEXT,
  totp_last_step INTEGER,
  totp_enabled_at INTEGER
);
CREATE INDEX IF NOT EXISTS logins_account ON logins(account);

-- The content store: words off-chain, keccak256(salt || text) on-chain.
CREATE TABLE IF NOT EXISTS content (
  hash TEXT PRIMARY KEY,
  salt TEXT, text TEXT,               -- both encrypted; both NULL once deleted
  kind TEXT NOT NULL,
  space TEXT NOT NULL DEFAULT '0',
  private INTEGER NOT NULL DEFAULT 0, -- the space was private when the words were written (it keeps that, as the site's posts.private)
  hold INTEGER NOT NULL DEFAULT 0,    -- only the author reads them until an event opens them (a proposal draft, P1)
  author INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,               -- when the hash was seen in a SendRH event
  block INTEGER, tx TEXT, event TEXT,
  ref TEXT,                           -- the on-chain item that confirmed them (post:7, proposal:3, profile:5:bio...), by "author"
  deleted_at INTEGER, deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS content_pending ON content(confirmed_at, created_at);
CREATE INDEX IF NOT EXISTS content_author ON content(author, confirmed_at);

-- Things the indexer remembers from events, for later events that only name them (a post id -> its author).
CREATE TABLE IF NOT EXISTS refs (
  ref TEXT PRIMARY KEY, author INTEGER, space TEXT, hash TEXT
);

-- Founders' invite posts (COMMUNITY.md): real RhPostCreated posts of kind ANNOUNCE whose hash is the template's
-- (keccak256(abi.encode("cinvite", community, kind))); their words are the site's sentence, rendered, never stored.
CREATE TABLE IF NOT EXISTS invite_posts (
  hash TEXT PRIMARY KEY, post TEXT NOT NULL, community TEXT NOT NULL, kind INTEGER NOT NULL,
  founder INTEGER, space TEXT, block INTEGER, tx TEXT, at INTEGER
);
CREATE INDEX IF NOT EXISTS invite_posts_community ON invite_posts(community, kind);
-- A community's token (RhCommunityStarted) and its symbol, read once from the token.
CREATE TABLE IF NOT EXISTS communities (cid TEXT PRIMARY KEY, token TEXT, symbol TEXT);
-- Moderator wallets (RhModeratorSet): who the review queue's bell reaches.
CREATE TABLE IF NOT EXISTS moderators (address TEXT PRIMARY KEY);

-- Who a fan-out reaches: verified community members and squad members, from their events.
CREATE TABLE IF NOT EXISTS members (grp TEXT NOT NULL, account INTEGER NOT NULL, PRIMARY KEY (grp, account));

-- E1/N1: the bell.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  account INTEGER NOT NULL,
  kind TEXT NOT NULL, icon TEXT, text TEXT NOT NULL, href TEXT,   -- text encrypted (it can quote words)
  actor INTEGER, created_at INTEGER NOT NULL, read_at INTEGER,
  src TEXT UNIQUE                     -- block:logIndex:account, so a re-read log never notifies twice
);
CREATE INDEX IF NOT EXISTS notif_account ON notifications(account, id);
CREATE INDEX IF NOT EXISTS notif_actor ON notifications(account, actor, created_at);

-- G3: mutes stay off-chain (they are nobody else's business).
CREATE TABLE IF NOT EXISTS mutes (account INTEGER NOT NULL, muted INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, muted));

-- G1: pictures (media.mjs). The file itself is <dir>/media/<hash>.bin, AES-256-GCM under a key of its own (fkey),
-- which is kept here wrapped by the keyring: a key rotation rewraps 32 bytes, never the picture, and deleting the
-- key leaves any copy of the file unreadable. Nobody else sees it until the owner approves it.
-- keccak256(salt || the file's bytes) is what goes on-chain.
CREATE TABLE IF NOT EXISTS media (
  hash TEXT PRIMARY KEY,
  salt TEXT,                          -- encrypted; NULL once the picture is gone
  fkey TEXT,                          -- the file's own key, encrypted under the keyring; NULL once the picture is gone
  digest TEXT,                        -- a blind index of its pixels: the same picture again (a refused one stays refused)
  phash TEXT,                         -- a coarse perceptual hash (dHash), encrypted: a refused picture's near copies stay refused
  author INTEGER NOT NULL,
  use TEXT NOT NULL,                  -- 'post' | 'avatar'
  type TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes INTEGER NOT NULL,
  status TEXT NOT NULL,               -- 'pending' (waiting for review) | 'approved' | 'rejected' | 'removed' | 'deleted'
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER, reviewed_by TEXT, reason INTEGER,
  confirmed_at INTEGER,               -- when its uploader's own item carried it on-chain
  ref TEXT, space TEXT NOT NULL DEFAULT '0', private INTEGER NOT NULL DEFAULT 0, block INTEGER, tx TEXT,
  gone_at INTEGER                     -- when the file was deleted (rejected, taken down, deleted, replaced)
);
CREATE INDEX IF NOT EXISTS media_status ON media(status, created_at);
CREATE INDEX IF NOT EXISTS media_author ON media(author, status);
CREATE INDEX IF NOT EXISTS media_ref ON media(ref, author);
CREATE INDEX IF NOT EXISTS media_digest ON media(digest);
-- Uploads per Send ID per UTC day (the daily caps; counts only).
CREATE TABLE IF NOT EXISTS media_usage (day TEXT NOT NULL, account INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, account));

-- G2: "tell me when this person posts" (alerts.mjs), private to the account that asked. from_block: posts in
-- later blocks only. The window fields are the rate limit: bell rows in the current window, and the last one
-- (later posts in a full window are rolled into it).
CREATE TABLE IF NOT EXISTS post_alerts (
  account INTEGER NOT NULL, target INTEGER NOT NULL, at INTEGER NOT NULL, from_block INTEGER NOT NULL DEFAULT 0,
  win_at INTEGER, win_n INTEGER NOT NULL DEFAULT 0, last_id INTEGER, last_n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account, target)
);
CREATE INDEX IF NOT EXISTS post_alerts_target ON post_alerts(target);

-- What each account's relays cost the operator, per UTC day.
CREATE TABLE IF NOT EXISTS relay_usage (account INTEGER NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, gas TEXT NOT NULL, PRIMARY KEY (account, day));
`;

/** The chain's store in `dir`; with `keys` (the save's keyring) it is migrated to it first (atrest.mjs migrateDb). */
export function openDb(dir, keys = null) {
  privateDir(dir);
  const file = path.join(dir, "rh.db");
  if (!existsSync(file)) closeSync(openSync(file, "a", 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 2000;");
  db.exec(SCHEMA);
  // columns a store made by an older server lacks (CREATE TABLE IF NOT EXISTS keeps the old shape)
  addColumn(db, "content", "ref", "TEXT");
  addColumn(db, "challenges", "browser", "TEXT");
  addColumn(db, "sessions", "wallet_idx", "TEXT");
  addColumn(db, "media", "fkey", "TEXT");
  addColumn(db, "media", "phash", "TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS content_ref ON content(ref, author); CREATE INDEX IF NOT EXISTS challenges_browser ON challenges(address, purpose, browser); CREATE INDEX IF NOT EXISTS sessions_wallet ON sessions(wallet_idx)");
  db.file = file;
  if (keys) db.atrest = migrateDb(db, specOf("rh/rh.db"), keys, { legacyFile: path.join(dir, "keys.json") });
  db.meta = {
    get: (k) => db.prepare("SELECT v FROM meta WHERE k = ?").get(k)?.v ?? null,
    set: (k, v) => db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, String(v)),
  };
  db.tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  return db;
}
