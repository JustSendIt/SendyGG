/**
 * The migration of a save from before the keyring (atrest.mjs migrateSave): every store and file of
 * the old format, with the old store keys (util.storeKeys's keys.json) and plaintext words, notes,
 * saves and records, is encrypted once; the plaintext digest is the same before and after (nothing
 * lost, nothing changed meaning); the old key files are shredded; every store still reads what it
 * wrote; and a second run, or a store opening after it, changes not one byte.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { Wallet } from "ethers";
import { DBS, FILES, census, migrateSave, openText, plainDigest, readSealedJson, walkFiles } from "../atrest.mjs";
import { openDb } from "../db.mjs";
import { closeKeyring, fieldKid, keyDirOf, openKeyring } from "../keyring.mjs";
import { createMemory } from "../../meta/npc/memory.mjs";
import { metaKeys, openStore } from "../../meta/store.mjs";
import { readConfig } from "../../gate/config.mjs";
import { createSaveStore } from "../../gate/saves.mjs";
import { createVisitors } from "../../gate/visitors.mjs";

const EMAIL = "migration-test@example.com";
const WORDS = "migration words never kept in the clear";
const BELL = "Ana quoted: migration words never kept in the clear";
const WALLET = "0x" + "c0ffee".repeat(6) + "abcd";
const NOTE = "likes the violet rocket best";
const LESSON = "players ask where the warp rings go";
const TOTP = "JBSWY3DPEHPK3PXPMIGRATE2";
const NAME = "Migrata";
const SEED = "0x" + "5eed".repeat(16);
const VISITOR = Wallet.createRandom();

/** util.storeKeys of before the ring, as it wrote its keys.json and sealed its values. */
function oldStoreKeys(dir) {
  const k = { idx: randomBytes(32), enc: randomBytes(32) };
  writeFileSync(path.join(dir, "keys.json"), JSON.stringify({ idx: k.idx.toString("hex"), enc: k.enc.toString("hex") }) + "\n", { mode: 0o600 });
  return {
    index: (s) => createHmac("sha256", k.idx).update(String(s)).digest("hex"),
    seal(plain) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", k.enc, iv);
      const body = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
      return `v1:${iv.toString("hex")}:${c.getAuthTag().toString("hex")}:${body.toString("hex")}`;
    },
  };
}

/** A save exactly as the server before the keyring left it: old schemas, old keys, plaintext. */
function oldSave() {
  const root = mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "atrest-test-"));
  const rh = path.join(root, "rh");
  const vis = path.join(root, "visitors");
  mkdirSync(path.join(vis, "saves"), { recursive: true, mode: 0o700 });
  mkdirSync(rh, { recursive: true, mode: 0o700 });
  const k = oldStoreKeys(rh);
  const db = new DatabaseSync(path.join(rh, "rh.db"));
  db.exec(`
    CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, kind TEXT NOT NULL, wallet TEXT, account INTEGER NOT NULL DEFAULT 0, login_id INTEGER, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_seen INTEGER, sudo_until INTEGER, sudo_since INTEGER);
    CREATE TABLE challenges (address TEXT NOT NULL, purpose TEXT NOT NULL, nonce TEXT NOT NULL, message TEXT NOT NULL, expires_at INTEGER NOT NULL, browser TEXT, PRIMARY KEY (address, purpose, nonce));
    CREATE TABLE logins (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, email_idx TEXT UNIQUE, secret TEXT NOT NULL, account INTEGER NOT NULL DEFAULT 0, vouch_tx TEXT, created_at INTEGER NOT NULL, totp_secret TEXT, totp_pending TEXT, totp_last_step INTEGER, totp_enabled_at INTEGER);
    CREATE TABLE content (hash TEXT PRIMARY KEY, salt TEXT, text TEXT, kind TEXT NOT NULL, space TEXT NOT NULL DEFAULT '0', private INTEGER NOT NULL DEFAULT 0, hold INTEGER NOT NULL DEFAULT 0, author INTEGER NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL, confirmed_at INTEGER, block INTEGER, tx TEXT, event TEXT, ref TEXT, deleted_at INTEGER, deleted_by TEXT);
    CREATE TABLE notifications (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, kind TEXT NOT NULL, icon TEXT, text TEXT NOT NULL, href TEXT, actor INTEGER, created_at INTEGER NOT NULL, read_at INTEGER, src TEXT UNIQUE);
  `);
  db.prepare("INSERT INTO logins (username, email_idx, secret, account, created_at, totp_secret, totp_enabled_at) VALUES ('ana', ?, 'aa:bb', 3, 1, ?, 2)").run(k.index(EMAIL), k.seal(TOTP));
  db.prepare("INSERT INTO sessions (token, kind, wallet, account, created_at, expires_at) VALUES (?, 'wallet', ?, 0, 1, 9e15)").run("ab".repeat(32), WALLET);
  db.prepare("INSERT INTO challenges (address, purpose, nonce, message, expires_at) VALUES (?, 'signin', 'n1', ?, 9e15)").run(WALLET, `127.0.0.1:4747 wants you to sign in with your Ethereum account:\n${WALLET}`);
  db.prepare("INSERT INTO content (hash, salt, text, kind, author, bytes, created_at, confirmed_at) VALUES (?, ?, ?, 'post', 3, 40, 1, 2)").run("0x" + "aa".repeat(32), "0x" + "77".repeat(32), WORDS);
  db.prepare("INSERT INTO content (hash, kind, author, bytes, created_at, confirmed_at, deleted_at, deleted_by) VALUES (?, 'post', 3, 9, 1, 2, 3, 'author')").run("0x" + "bb".repeat(32));
  db.prepare("INSERT INTO content (hash, salt, text, kind, author, bytes, created_at) VALUES (?, ?, ?, 'post', 3, 9, 1)").run("0x" + "cc".repeat(32), "0x" + "88".repeat(32), "v2:1:looks-like-a-cipher-but-is-words");
  db.prepare("INSERT INTO notifications (account, kind, text, created_at) VALUES (3, 'social', ?, 1)").run(BELL);
  db.close();
  // meta.db: its schema is today's; the notes and lessons in the clear, and its own key file
  openStore(rh).exec(`INSERT INTO npc_notes (npc, account, text, created_at) VALUES ('sendy', 3, '${NOTE}', 1); INSERT INTO npc_lessons (npc, text, by, created_at) VALUES ('sendy', '${LESSON}', 3, 1);`);
  writeFileSync(path.join(rh, "meta-keys.json"), JSON.stringify({ encounter: "e7".repeat(32) }) + "\n", { mode: 0o600 });
  // the visitors' store, with its own old keys
  const vk = oldStoreKeys(vis);
  const vdb = new DatabaseSync(path.join(vis, "visitors.db"));
  vdb.exec("CREATE TABLE visitors (id INTEGER PRIMARY KEY, cookie TEXT NOT NULL UNIQUE, address TEXT NOT NULL UNIQUE, key TEXT NOT NULL, created_at INTEGER NOT NULL, funded_eth_at INTEGER, funded_send_at INTEGER, login_id INTEGER UNIQUE)");
  vdb.prepare("INSERT INTO visitors (cookie, address, key, created_at) VALUES (?, ?, ?, 1)").run("cd".repeat(32), VISITOR.address.toLowerCase(), vk.seal(VISITOR.privateKey));
  vdb.close();
  // files: saves, the cast's record, the seeds, this machine's progress
  writeFileSync(path.join(vis, "saves", `${VISITOR.address.toLowerCase()}.json`), JSON.stringify({ saveId: "s1", name: NAME, xp: 40 }));
  writeFileSync(path.join(vis, "cast-moves.jsonl"), [1, 2].map((i) => JSON.stringify({ at: "2026-10-29", net: "local", account: 3, wallet: WALLET, fn: `LedgerFacet.move${i}` })).join("\n") + "\n");
  writeFileSync(path.join(rh, "rocket-seeds.json"), JSON.stringify({ v: 1, seeds: { ["0x" + "12".repeat(32)]: { seed: SEED, status: "committed" } }, flights: {} }, null, 1));
  writeFileSync(path.join(root, "progress.json"), JSON.stringify({ name: "Localname", xp: 9 }));
  return { root, rh, vis };
}

const SECRETS = [EMAIL, WORDS, "Ana quoted", WALLET.slice(2), NOTE, LESSON, TOTP, NAME, "Localname", SEED.slice(2), VISITOR.privateKey.slice(2), "move1"];
/** Every file under root, as raw bytes: which of `needles` is there in the clear. */
function plaintextFound(root, needles = SECRETS) {
  const hits = [];
  for (const f of walkFiles(root)) {
    const bytes = readFileSync(f);
    for (const n of needles) if (bytes.includes(Buffer.from(n, "utf8"))) hits.push(`${path.relative(root, f)}: ${n.slice(0, 12)}…`);
  }
  return hits;
}
const fileHashes = (root) => Object.fromEntries(walkFiles(root).map((f) => [path.relative(root, f), createHash("sha256").update(readFileSync(f)).digest("hex")]));

test("migration: an old-format save is encrypted once, nothing is lost, the old keys are shredded, and every store reads it back", async () => {
  const { root, rh, vis } = oldSave();
  try {
    assert.ok(plaintextFound(root).length >= 8, "the old save holds plaintext (the test sees it)");
    const keys = openKeyring(keyDirOf(root)); // the ring takes the old email index key as its inner key
    const before = plainDigest(root, keys);
    const st = migrateSave(root, keys);
    assert.equal(st.legacy, 2, "the authenticator secret and the visitor's key, opened with the old store keys");
    // rh.db: 2 words (one only looks like a cipher) and their 2 salts, the bell, the session's wallet (the challenge is dropped);
    // meta.db: a note and a lesson; files: a visitor's save, 2 record lines, the seeds, this machine's progress
    assert.equal(st.plaintext, 6 + 2 + 5);
    assert.equal(st.derived, 1, "the session's wallet index");
    assert.equal(st.unreadable, 0);
    assert.equal(st.files, 4);
    assert.deepEqual(plainDigest(root, keys), before, "the same values, the same rows, after");
    for (const f of ["rh/keys.json", "visitors/keys.json", "rh/meta-keys.json"]) assert.ok(!existsSync(path.join(root, f)), `${f} is shredded`);
    assert.deepEqual(plaintextFound(root), [], "nothing of it on disk in the clear");
    const c = census(root, keys);
    assert.deepEqual([c.plaintext, c.legacy, c.unreadable, c.unmigrated], [0, 0, 0, []]);

    // every store reads what it wrote, through its own code
    const db = openDb(rh, keys);
    assert.equal(db.prepare("SELECT username FROM logins WHERE email_idx = ?").get(keys.index(EMAIL))?.username, "ana", "the email still signs in (its index moved to the ring's epoch)");
    assert.equal(keys.open(db.prepare("SELECT totp_secret FROM logins").get().totp_secret), TOTP);
    const s = db.prepare("SELECT wallet, wallet_idx FROM sessions").get();
    assert.equal(keys.open(s.wallet), WALLET);
    assert.equal(s.wallet_idx, keys.index(WALLET));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM challenges").get().n, 0, "ten-minute challenges are dropped, not carried");
    const post = db.prepare("SELECT salt, text FROM content WHERE hash = ?").get("0x" + "aa".repeat(32));
    assert.deepEqual([keys.open(post.text), keys.open(post.salt)], [WORDS, "0x" + "77".repeat(32)]);
    assert.equal(keys.open(db.prepare("SELECT text FROM content WHERE hash = ?").get("0x" + "cc".repeat(32)).text), "v2:1:looks-like-a-cipher-but-is-words", "words that looked like a cipher were words");
    assert.equal(db.prepare("SELECT text FROM content WHERE hash = ?").get("0x" + "bb".repeat(32)).text, null, "a tombstone stays a tombstone");
    assert.equal(keys.open(db.prepare("SELECT text FROM notifications").get().text), BELL);
    db.close();
    const mdb = openStore(rh, keys);
    const memory = createMemory({ db: mdb, keys });
    assert.deepEqual(memory.notes("sendy", 3).map((n) => n.text), [NOTE]);
    assert.deepEqual(memory.lessons("sendy").map((l) => l.text), [LESSON]);
    assert.equal(metaKeys(rh, keys).encounter.toString("hex"), "e7".repeat(32), "the encounter secret moved into the ring");
    mdb.close();
    const vs = createVisitors({ dir: vis, cfg: readConfig({ PUBLIC_ORIGIN: "https://sendy.gg" }), chain: {}, keys });
    assert.equal(vs.signer(vs.byAddress(VISITOR.address)).privateKey, VISITOR.privateKey);
    vs.close();
    assert.equal((await createSaveStore({ dir: path.join(vis, "saves"), keys }).read(VISITOR.address.toLowerCase(), "s1")).name, NAME);
    const lines = readFileSync(path.join(vis, "cast-moves.jsonl"), "utf8").trim().split("\n");
    assert.deepEqual(lines.map((l) => JSON.parse(openText(keys, l)).fn), ["LedgerFacet.move1", "LedgerFacet.move2"]);
    assert.equal(readSealedJson(keys, path.join(rh, "rocket-seeds.json")).seeds["0x" + "12".repeat(32)].seed, SEED);
    assert.equal(readSealedJson(keys, path.join(root, "progress.json")).name, "Localname");
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: the second run, and every store opening after it, changes not one byte", () => {
  const { root, rh, vis } = oldSave();
  try {
    const keys = openKeyring(keyDirOf(root));
    const start = () => {
      // what the server does when it starts: the save's pass, then each store opens (and checks itself)
      const st = migrateSave(root, keys);
      openDb(rh, keys).close();
      openStore(rh, keys).close();
      createVisitors({ dir: vis, cfg: readConfig({}), chain: {}, keys }).close();
      return st;
    };
    start();
    const once = fileHashes(root);
    const again = start();
    assert.deepEqual([again.rewritten, again.plaintext, again.legacy, again.flipped, again.derived, again.files], [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(fileHashes(root), once, "the same bytes in every file, the keyring's included");
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: a store opened by the new server before the rest migrates itself first, and the rest follows; the lists cover every store", () => {
  const { root, rh } = oldSave();
  try {
    const keys = openKeyring(keyDirOf(root));
    const db = openDb(rh, keys); // as createNet does on start: rh.db alone
    assert.ok(db.atrest.rewritten > 0 && db.atrest.shredded);
    assert.equal(fieldKid(db.prepare("SELECT text FROM notifications").get().text), keys.current);
    db.close();
    const st = migrateSave(root, keys);
    assert.equal(st.legacy, 1, "only the visitor's key is left for the save's own pass");
    assert.deepEqual(plaintextFound(root), []);
    // every encrypted column and file kind the server writes is listed once (a missing one would stay in the clear)
    assert.deepEqual(DBS.map((d) => d.file), ["rh/rh.db", "rh/meta.db", "visitors/visitors.db"]);
    assert.deepEqual(FILES.map((f) => f.path ?? f.dir + "/"), ["progress.json", "rh/rocket-seeds.json", "visitors/saves/", "players/", "visitors/cast-moves.jsonl", "cast-moves.jsonl"]);
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});
