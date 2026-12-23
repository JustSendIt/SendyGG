/**
 * Sendy's Universe: one SQLite file per chain (node:sqlite), next to the SendRH
 * store (game/.save/rh/meta.db, game/.testnet/rh/meta.db), with the same privacy
 * conventions as game/sendrh/db.mjs: the folder 0700, the file 0600, secure_delete
 * on (a forgotten note is overwritten, not left in a free page).
 *
 * It holds the game's own off-chain things (UNIVERSE.md §6, §7): last positions,
 * shards and Send Blocks, stars, the Glitchdex, colours, chat budgets (counts only),
 * mutes, used encounters, and the NPCs' lessons, notes, topic counts and daily usage.
 * Chat text and NPC conversations are never written here. The NPCs' notes about a player
 * and their lessons are encrypted under the save's keyring (game/sendrh/atrest.mjs,
 * game/PRIVACY.md); the rest is game state keyed by Send ID.
 */
import { DatabaseSync } from "node:sqlite";
import { chmodSync, closeSync, existsSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import { migrateDb, specOf } from "../sendrh/atrest.mjs";
import { shred } from "../sendrh/keyring.mjs";
import { privateDir, rand, writeSecretFile } from "../sendrh/util.mjs";
import { REPORTS_SCHEMA } from "./reports.mjs";
import { REQUESTS_SCHEMA } from "./worldrequests.mjs";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS positions (account INTEGER PRIMARY KEY, region TEXT NOT NULL, x REAL, y REAL, z REAL, ry REAL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS players (account INTEGER PRIMARY KEY, shards INTEGER NOT NULL DEFAULT 0, colors TEXT);
CREATE TABLE IF NOT EXISTS shards_found (account INTEGER NOT NULL, shard TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, shard));
-- a Send Block gives shards once per UTC day
CREATE TABLE IF NOT EXISTS blocks_hit (account INTEGER NOT NULL, block TEXT NOT NULL, day TEXT NOT NULL, shards INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, block, day));
-- stars: one per challenge met (every placed shard of a region, every Glitchling of a type)
CREATE TABLE IF NOT EXISTS stars (account INTEGER NOT NULL, star TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, star));
CREATE TABLE IF NOT EXISTS glitchdex (account INTEGER NOT NULL, species TEXT NOT NULL, count INTEGER NOT NULL, best INTEGER NOT NULL, first_at INTEGER NOT NULL, PRIMARY KEY (account, species));
-- a signed encounter is caught (or fled) once: its nonce, kept until it would have expired anyway
CREATE TABLE IF NOT EXISTS encounters_used (nonce TEXT PRIMARY KEY, exp INTEGER NOT NULL);
-- chat budgets: how many lines an account sent per UTC day (never what they said)
CREATE TABLE IF NOT EXISTS chat_budget (account INTEGER NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (account, day));
CREATE TABLE IF NOT EXISTS mutes (account INTEGER PRIMARY KEY, until INTEGER NOT NULL, by INTEGER NOT NULL);
-- what an NPC learned, in its own words (filtered: text.mjs memoryRefusal); "by" is the Send ID that was talking
-- status: pending until the owner or a moderator approves it; only approved lessons reach a prompt (npc/memory.mjs,
-- which adds the column to a store made before it)
CREATE TABLE IF NOT EXISTS npc_lessons (id INTEGER PRIMARY KEY, npc TEXT NOT NULL, text TEXT NOT NULL, by INTEGER NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER, uses INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending');
CREATE INDEX IF NOT EXISTS npc_lessons_npc ON npc_lessons(npc, last_used, created_at);
CREATE TABLE IF NOT EXISTS npc_notes (id INTEGER PRIMARY KEY, npc TEXT NOT NULL, account INTEGER NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS npc_notes_who ON npc_notes(npc, account, created_at);
CREATE TABLE IF NOT EXISTS npc_topics (npc TEXT NOT NULL, topic TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (npc, topic));
-- Claude replies per Send ID per UTC day (the site-wide cap is their sum)
CREATE TABLE IF NOT EXISTS npc_usage (day TEXT NOT NULL, account INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, account));
-- lessons each Send ID gave per UTC day (so one talker can't fill an NPC's head)
CREATE TABLE IF NOT EXISTS npc_taught (day TEXT NOT NULL, account INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, account));
`;

/** The store in `dir`; with `keys` (the save's keyring) it is migrated to it first. */
export function openStore(dir, keys = null) {
  privateDir(dir);
  const file = path.join(dir, "meta.db");
  if (!existsSync(file)) closeSync(openSync(file, "a", 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 2000;");
  db.exec(SCHEMA);
  db.exec(REPORTS_SCHEMA); // (here too, so its sealed column is there when the keyring looks the store over just below)
  db.exec(REQUESTS_SCHEMA); // (the same)
  db.file = file;
  if (keys) db.atrest = migrateDb(db, specOf("rh/meta.db"), keys);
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

/**
 * The game's own secret: signs encounters. With `keys` it is the save's keyring's (a meta-keys.json
 * from before is taken over, then shredded); without, a file of its own (made once, 0600).
 */
export function metaKeys(dir, keys = null) {
  const file = path.join(dir, "meta-keys.json");
  if (keys) {
    let old = null;
    try {
      old = JSON.parse(readFileSync(file, "utf8")).encounter;
    } catch {}
    const encounter = keys.secret("encounter", old);
    if (existsSync(file)) shred(file);
    return { encounter };
  }
  if (!existsSync(file)) writeSecretFile(file, JSON.stringify({ encounter: rand(32) }) + "\n");
  chmodSync(file, 0o600);
  const k = JSON.parse(readFileSync(file, "utf8"));
  return { encounter: Buffer.from(k.encounter, "hex") };
}
