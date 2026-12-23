/**
 * The keyring (game/sendrh/keyring.mjs) and its rotations over a save (atrest.mjs): values round
 * trip, a rotation re-encrypts everything and an old key keeps opening its values until it is
 * dropped, a wrong key or a tampered value is refused, a new index epoch keeps lookups working and
 * leaves a copy of an old index matching nothing, and the ring file is guarded on disk.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { census, maintain, migrateSave, rotationPolicy } from "../atrest.mjs";
import { openDb } from "../db.mjs";
import { Keyring, closeKeyring, ephemeralKeyring, fieldKid, keyDirOf, newRing, openKeyring } from "../keyring.mjs";

const tmp = () => mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "keyring-test-"));
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test("keyring: a value round-trips as v2:<kid>:base64 with its head as AAD; a tampered value or another ring's key opens nothing", () => {
  const k = ephemeralKeyring();
  const c = k.encField("player@example.com");
  assert.match(c, /^v2:1:[A-Za-z0-9+/=]+$/);
  assert.notEqual(k.encField("player@example.com"), c, "a fresh IV every time");
  assert.equal(k.decField(c), "player@example.com");
  assert.equal(k.decField(null), null);
  assert.equal(k.decField("plain words"), null, "decField never passes plaintext through");
  assert.equal(k.readField("plain words"), "plain words", "readField does, for files from before the ring");
  const b = Buffer.from(c.slice(5), "base64");
  b[b.length - 1] ^= 1;
  assert.equal(k.decField("v2:1:" + b.toString("base64")), null, "a flipped bit fails its tag");
  assert.equal(k.decField("v2:2:" + c.slice(5)), null, "another key id: no such key, and the AAD would not match");
  assert.equal(ephemeralKeyring().decField(c), null, "another save's ring opens nothing");
  assert.equal(fieldKid(c), 1);
  assert.equal(fieldKid("v2:x:abc"), 0);
  assert.equal(fieldKid("v1:00:11:22"), null);
});

test("keyring: blind indexes match only at their own epoch; a stored index moves to a new epoch without its input", () => {
  const k = ephemeralKeyring();
  const at1 = k.bidx("player@example.com");
  assert.match(at1, /^[0-9a-f]{64}$/);
  assert.equal(k.bidx("player@example.com"), at1, "deterministic: an equality lookup");
  assert.notEqual(k.bidx("other@example.com"), at1);
  const e2 = k.rotateIndex();
  assert.equal(e2, 2);
  const at2 = k.bidx("player@example.com");
  assert.notEqual(at2, at1, "a new epoch, a new index");
  assert.equal(k.rewrapIdx(at1, 1, 2), at2, "moved without knowing the email");
  assert.equal(k.rewrapIdx(at2, 2, 0), k.bidxAt("player@example.com", 0), "and back to the inner HMAC");
  k.dropEpoch(1);
  assert.throws(() => k.rewrapIdx(at1, 1, 2), /no index key for epoch 1/, "the old outer key is gone, so a copy of an old index is useless");
  assert.throws(() => k.dropEpoch(2), /never dropped/);
});

test("keyring: the ring file is 0600 in a 0700 folder, checksummed, and refused when another account can write it", () => {
  const root = tmp();
  try {
    const k = openKeyring(keyDirOf(root));
    const file = path.join(keyDirOf(root), "keyring.json");
    assert.equal(statSync(keyDirOf(root)).mode & 0o777, 0o700);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(openKeyring(keyDirOf(root)), k, "one ring per save per process");
    const ring = JSON.parse(readFileSync(file, "utf8"));
    // a hand edit breaks the checksum
    closeKeyring(keyDirOf(root));
    writeFileSync(file, JSON.stringify({ ...ring, dek: { ...ring.dek, current: 1, nextId: 9 } }), { mode: 0o600 });
    assert.throws(() => openKeyring(keyDirOf(root)), /checksum/);
    writeFileSync(file, JSON.stringify(ring), { mode: 0o600 });
    chmodSync(file, 0o620);
    assert.throws(() => openKeyring(keyDirOf(root)), /written by other accounts/);
    chmodSync(file, 0o644);
    openKeyring(keyDirOf(root));
    assert.equal(statSync(file).mode & 0o777, 0o600, "readable by others is fixed when the file is ours");
    assert.throws(() => openKeyring(path.join(root, "game", "public", "keys")), /never lives under game\/public/);
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});

test("rotation: a new data key re-encrypts every value of the save; the old key opens its values until it is dropped, then nothing", () => {
  const root = tmp();
  const t0 = Date.UTC(2026, 9, 30, 12);
  try {
    const keys = openKeyring(keyDirOf(root));
    const db = openDb(path.join(root, "rh"), keys);
    db.prepare("INSERT INTO content (hash, salt, text, kind, author, bytes, created_at) VALUES (?,?,?,?,?,?,?)").run("0x" + "aa".repeat(32), keys.seal("0x" + "11".repeat(32)), keys.seal("the old words"), "post", 1, 13, t0);
    db.prepare("INSERT INTO logins (username, email_idx, secret, created_at, totp_secret) VALUES (?,?,?,?,?)").run("ana", keys.index("ana@example.com"), "s:h", t0, keys.seal("JBSWY3DPEHPK3PXP"));
    const before = db.prepare("SELECT text FROM content").get().text;
    assert.equal(fieldKid(before), 1);
    const policy = { ...rotationPolicy({}), graceMs: HOUR };
    // not due yet: nothing happens
    assert.deepEqual(maintain(root, keys, { now: (keys.ring.rotatedAt.dek ?? t0) + HOUR, policy }), { index: null, data: null, swept: null, dropped: [], droppedEpochs: [] });
    // a day on: key 2 is made current and every value re-encrypted under it
    const later = keys.ring.rotatedAt.dek + DAY + 1;
    const did = maintain(root, keys, { now: later, policy: { ...policy, indexDays: 0 } });
    assert.equal(did.data, 2);
    assert.ok(did.swept.rewritten >= 3, JSON.stringify(did.swept));
    assert.deepEqual(did.dropped, [], "key 1 stays for its grace period");
    assert.equal(fieldKid(db.prepare("SELECT text FROM content").get().text), 2);
    assert.equal(keys.open(db.prepare("SELECT totp_secret FROM logins").get().totp_secret), "JBSWY3DPEHPK3PXP");
    assert.equal(keys.decField(before), "the old words", "the old key still opens an old value");
    assert.deepEqual(census(root, keys).kids, { 2: 3 });
    // past the grace period, with nothing left under it, key 1 goes: a copy of an old value opens no more
    const drop = maintain(root, keys, { now: later + HOUR + 1, policy: { ...policy, indexDays: 0, dataHours: 0 } });
    assert.deepEqual(drop.dropped, [1]);
    assert.deepEqual(keys.kids(), [2]);
    assert.equal(keys.decField(before), null);
    const ring = JSON.parse(readFileSync(path.join(keyDirOf(root), "keyring.json"), "utf8"));
    assert.deepEqual(ring.dek.keys.map((x) => x.id), [2], "dropped from the file too");
    assert.deepEqual(ring.dek.dropped.map((x) => x.id), [1]);
    db.close();
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});

test("rotation: a key still needed somewhere is never dropped, and a value no key opens is kept as it is", () => {
  const root = tmp();
  try {
    const keys = openKeyring(keyDirOf(root));
    const db = openDb(path.join(root, "rh"), keys);
    db.prepare("INSERT INTO notifications (account, kind, text, created_at) VALUES (1, 'alert', ?, 1)").run(keys.seal("hello"));
    keys.rotateData();
    // a value the sweep can't open (another ring's) stays exactly as it was, and is counted
    const foreign = ephemeralKeyring().encField("not ours");
    db.prepare("INSERT INTO notifications (account, kind, text, created_at) VALUES (1, 'alert', ?, 2)").run(foreign);
    const st = migrateSave(root, keys);
    assert.equal(st.unreadable, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE text = ?").get(foreign).n, 1);
    const c = census(root, keys);
    assert.equal(c.kids[1], 1, "the foreign value claims key 1, so key 1 is held");
    const did = maintain(root, keys, { now: Date.now() + 2 * DAY, policy: { dataHours: 0, indexDays: 0, hour: 4, graceMs: 0 } });
    assert.deepEqual(did.dropped, []);
    assert.ok(keys.has(1));
    db.close();
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});

test("rotation: a new index epoch moves every stored index (an email still signs in), drops the old outer key and refuses a ring from another save", () => {
  const root = tmp();
  try {
    const keys = openKeyring(keyDirOf(root));
    const db = openDb(path.join(root, "rh"), keys);
    db.prepare("INSERT INTO logins (username, email_idx, secret, created_at) VALUES ('bo', ?, 's:h', 1)").run(keys.index("bo@example.com"));
    db.prepare("INSERT INTO sessions (token, kind, wallet, wallet_idx, created_at, expires_at) VALUES ('t', 'wallet', ?, ?, 1, 9e15)").run(keys.seal("0xabc"), keys.index("0xabc"));
    const old = db.prepare("SELECT email_idx FROM logins").get().email_idx;
    // due at the quiet hour (4, local): an hour that is 4 o'clock where this runs
    const at = new Date(keys.ring.rotatedAt.idx + 8 * DAY);
    at.setHours(4, 30, 0, 0);
    const did = maintain(root, keys, { now: at.getTime(), policy: { dataHours: 0, indexDays: 7, hour: 4, graceMs: 0 } });
    assert.equal(did.index, 2);
    assert.deepEqual(did.droppedEpochs, [1]);
    const now = db.prepare("SELECT email_idx FROM logins").get().email_idx;
    assert.notEqual(now, old);
    assert.equal(db.prepare("SELECT username FROM logins WHERE email_idx = ?").get(keys.index("bo@example.com"))?.username, "bo", "the lookup works at the new epoch");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE wallet_idx = ?").get(keys.index("0xabc")).n, 1);
    assert.equal(db.prepare("SELECT username FROM logins WHERE email_idx = ?").get(old), undefined, "a copy of the old index matches nothing");
    db.close();
    // another save's ring is refused, not read wrong: at an epoch it doesn't have, or at the same epoch number (the canary)
    assert.throws(() => openDb(path.join(root, "rh"), new Keyring(newRing())), /no index key for its epoch 2/);
    const fresh = path.join(root, "fresh");
    openDb(path.join(fresh, "rh"), openKeyring(keyDirOf(fresh))).close();
    assert.throws(() => openDb(path.join(fresh, "rh"), new Keyring(newRing())), /does not match this database/);
    closeKeyring(keyDirOf(fresh));
  } finally {
    closeKeyring(keyDirOf(root));
    rmSync(root, { recursive: true, force: true });
  }
});
