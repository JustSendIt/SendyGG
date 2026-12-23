/**
 * The game's keyring: every key that encrypts personal data at rest, one ring per save, in the
 * design of SendRH.com's (~/Desktop/JustSendIt/lib/keys.js; game/PRIVACY.md is the contract).
 *
 *   data keys   AES-256-GCM, numbered (kid 1, 2, 3 …). A value is "v2:<kid>:" + base64(iv | tag |
 *               ciphertext) with its "v2:<kid>:" head as the AAD: the site's v2 field, byte for byte.
 *               One key is current; a rotation adds a key, makes it current, re-encrypts every value
 *               (game/sendrh/atrest.mjs) and only then drops the old one, its bytes zeroed.
 *   blind index bidx_e(s) = AES-256-ECB_{outer_e}(HMAC-SHA256(inner, s)), hex: equality lookups (an
 *               email's login) without keeping the value. Epoch 0 has no outer layer. The outer layer
 *               is a permutation, so a stored index moves to a new epoch without knowing what it
 *               indexes; `inner` never changes, and a copy of an old outer key stops matching anything
 *               once the save has moved on.
 *   secrets     named MAC keys the game signs with (Glitchling encounters), kept here so a save has one
 *               key file.
 *
 * Where: <save>/keys/keyring.json (0600 in a 0700 folder), beside the save's stores and outside
 * game/public, so nothing serves it. Written whole and atomically (a temp file, fsync, rename, fsync
 * of the folder), with a checksum; a ring that fails its checksum or can be written by other accounts
 * is refused. A save from before the ring (rh/keys.json, util.storeKeys) gives its index key as
 * `inner`, so the emails it indexed are still found, and its sealed values are re-encrypted by
 * atrest.mjs, which then shreds the old file.
 *
 * Never: print or log a key (a short fingerprint names one), drop a key a stored value still needs,
 * or write a ring under game/public.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from "node:fs";
import path from "node:path";

export const RING_FORMAT = "forge-keyring";
const RING_VERSION = 1;
const HEX64 = /^[0-9a-f]{64}$/;
/** A stored index: 64 lowercase hex, as digest("hex") writes it. */
export const IDX_HEX = /^[0-9a-f]{64}$/;
/** A value sealed by util.storeKeys before the ring: "v1:" iv ":" tag ":" body, all hex. */
const LEGACY_RE = /^v1:([0-9a-f]{24}):([0-9a-f]{32}):([0-9a-f]*)$/;

const hmacHex = (key, s) => createHmac("sha256", key).update(String(s ?? "")).digest("hex");
function ecbHex(key, hex, encrypt) {
  const c = encrypt ? createCipheriv("aes-256-ecb", key, null) : createDecipheriv("aes-256-ecb", key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(Buffer.from(hex, "hex")), c.final()]).toString("hex");
}
export const fingerprint = (key) => createHash("sha256").update("forge-key-fingerprint:").update(key).digest("hex").slice(0, 8);

/** The key id of a v2 value, 0 for one that claims v2 but carries no usable id, null for anything else (plaintext, legacy). */
export function fieldKid(s) {
  if (typeof s !== "string" || !s.startsWith("v2:")) return null;
  const m = /^v2:([1-9]\d{0,8}):/.exec(s);
  return m ? Number(m[1]) : 0;
}
export const isCipher = (s) => fieldKid(s) !== null;
export const isLegacy = (s) => typeof s === "string" && LEGACY_RE.test(s);

/** Opens a value util.storeKeys sealed, with that store's old `enc` key; null when it does not open. */
export function openLegacy(encKey, s) {
  const m = LEGACY_RE.exec(String(s ?? ""));
  if (!m || !encKey) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", encKey, Buffer.from(m[1], "hex"));
    d.setAuthTag(Buffer.from(m[2], "hex"));
    return Buffer.concat([d.update(Buffer.from(m[3], "hex")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
/** A store's keys.json from before the ring: { idx, enc } as Buffers, or null. */
export function readLegacyKeys(file) {
  try {
    const k = JSON.parse(readFileSync(file, "utf8"));
    if (!HEX64.test(k.idx) || !HEX64.test(k.enc)) return null;
    return { idx: Buffer.from(k.idx, "hex"), enc: Buffer.from(k.enc, "hex") };
  } catch {
    return null;
  }
}

// --- the ring on disk ------------------------------------------------------------------------------
const ringBody = (ring) => {
  const { sha256, ...rest } = ring;
  return JSON.stringify(rest);
};
const sealRing = (ring) => ((ring.sha256 = createHash("sha256").update(ringBody(ring)).digest("hex")), ring);
export function validateRing(ring) {
  if (!ring || ring.format !== RING_FORMAT || ring.version !== RING_VERSION) throw new Error("not a Diamond Forge keyring");
  if (createHash("sha256").update(ringBody(ring)).digest("hex") !== ring.sha256) throw new Error("the keyring's checksum does not match (the file is truncated or was edited)");
  const d = ring.dek;
  const x = ring.idx;
  if (!d || !Array.isArray(d.keys) || !Array.isArray(d.dropped) || !Number.isInteger(d.nextId)) throw new Error("the keyring has no data-key list");
  const ids = new Set();
  for (const k of d.keys) {
    if (!Number.isInteger(k.id) || k.id < 1 || k.id >= d.nextId || ids.has(k.id) || !HEX64.test(String(k.hex))) throw new Error(`bad data key ${k.id}`);
    ids.add(k.id);
  }
  if (!ids.has(d.current)) throw new Error(`the current data key ${d.current} is not in the keyring`);
  if (!x || !HEX64.test(String(x.inner)) || !Array.isArray(x.outer) || !Array.isArray(x.dropped) || !Number.isInteger(x.nextEpoch) || !Number.isInteger(x.epoch)) throw new Error("the keyring has no index keys");
  const eps = new Set();
  for (const o of x.outer) {
    if (!Number.isInteger(o.epoch) || o.epoch < 1 || o.epoch >= x.nextEpoch || eps.has(o.epoch) || !HEX64.test(String(o.hex))) throw new Error(`bad index key for epoch ${o.epoch}`);
    eps.add(o.epoch);
  }
  if (x.epoch && !eps.has(x.epoch)) throw new Error(`the keyring has no index key for its epoch ${x.epoch}`);
  for (const v of Object.values(ring.secrets ?? {})) if (!HEX64.test(String(v))) throw new Error("a bad secret in the keyring");
  return ring;
}
/** A ring file must be this account's alone: writable by others is refused; readable by others is fixed when it is ours. */
function checkPerms(file) {
  const st = statSync(file);
  if (st.mode & 0o022) throw new Error(`${file} can be written by other accounts on this machine: refusing to trust it (chmod 600 it)`);
  if (st.mode & 0o044) {
    if (typeof process.getuid !== "function" || st.uid === process.getuid()) chmodSync(file, 0o600);
    else throw new Error(`${file} can be read by other accounts on this machine: chmod 600 it`);
  }
}
function fsyncPath(p) {
  const fd = openSync(p, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
/** Writes `data` so that a crash leaves the old file or the new one, never neither: 0600, fsynced, renamed, the folder fsynced. */
export function writeDurable(file, data, mode = 0o600) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    const fd = openSync(tmp, "wx", mode);
    try {
      writeSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chmodSync(tmp, mode);
    renameSync(tmp, file);
  } catch (e) {
    try {
      unlinkSync(tmp); // a temp copy may hold keys or words: never leave one behind
    } catch {}
    throw e;
  }
  try {
    fsyncPath(path.dirname(file));
  } catch {}
}
/** Overwrites a file with zeros, flushes it, then removes it (an old key file, a plaintext save). */
export function shred(file) {
  try {
    const size = statSync(file).size;
    const fd = openSync(file, "r+");
    try {
      writeSync(fd, Buffer.alloc(size), 0, size, 0);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {}
  try {
    unlinkSync(file);
  } catch {}
}

// --- the keys in memory ----------------------------------------------------------------------------
export class Keyring {
  constructor(ring, file = null) {
    this.file = file;
    this.byId = new Map();
    this.outers = new Map();
    this.adopt(validateRing(ring));
  }
  /** Takes `ring` as the truth: keys that left it are zeroed. */
  adopt(ring) {
    const ids = new Set(ring.dek.keys.map((k) => k.id));
    for (const [id, b] of this.byId) if (!ids.has(id)) b.fill(0), this.byId.delete(id);
    for (const k of ring.dek.keys) if (!this.byId.has(k.id)) this.byId.set(k.id, Buffer.from(k.hex, "hex"));
    const eps = new Set(ring.idx.outer.map((o) => o.epoch));
    for (const [e, b] of this.outers) if (!eps.has(e)) b.fill(0), this.outers.delete(e);
    for (const o of ring.idx.outer) if (!this.outers.has(o.epoch)) this.outers.set(o.epoch, Buffer.from(o.hex, "hex"));
    this.inner = Buffer.from(ring.idx.inner, "hex");
    this.ring = ring;
  }
  get current() {
    return this.ring.dek.current;
  }
  get epoch() {
    return this.ring.idx.epoch;
  }
  has(kid) {
    return this.byId.has(kid);
  }
  hasEpoch(e) {
    return e === 0 || this.outers.has(e);
  }
  kids() {
    return [...this.byId.keys()].sort((a, b) => a - b);
  }
  epochs() {
    return [...this.outers.keys()].sort((a, b) => a - b);
  }
  fingerprint(kid = this.current) {
    const k = this.byId.get(kid);
    return k ? fingerprint(k) : null;
  }

  // values
  encField(s, kid = this.current) {
    if (s === null || s === undefined) return null;
    const key = this.byId.get(kid);
    if (!key) throw new Error(`no data key ${kid}`);
    const head = `v2:${kid}:`;
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(head));
    const ct = Buffer.concat([c.update(String(s), "utf8"), c.final()]);
    return head + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
  }
  /** { kid, plain }: plain is null when no key here opens it; kid null for a value that is no v2 cipher (plain = the value). */
  openField(s) {
    if (s === null || s === undefined) return { kid: null, plain: null };
    s = String(s);
    const kid = fieldKid(s);
    if (kid === null) return { kid: null, plain: s };
    const key = kid ? this.byId.get(kid) : null;
    if (!key) return { kid, plain: null };
    try {
      const b = Buffer.from(s.slice(s.indexOf(":", 3) + 1), "base64");
      if (b.length < 28) return { kid, plain: null };
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      d.setAAD(Buffer.from(`v2:${kid}:`));
      return { kid, plain: Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8") };
    } catch {
      return { kid, plain: null };
    }
  }
  /** The plaintext of a v2 value, or null (a value no key here opens, a wrong key, a tampered one). Never plaintext passed through. */
  decField(s) {
    if (fieldKid(s) === null) return null;
    return this.openField(s).plain;
  }
  /** Reads a stored value that may still be plaintext from before the ring (a save, a seeds file): v2 opened, anything else as it is. */
  readField(s) {
    return fieldKid(s) === null ? (s ?? null) : this.openField(s).plain;
  }

  // blind indexes
  bidx(s) {
    return this.bidxAt(s, this.epoch);
  }
  bidxAt(s, e) {
    const h = hmacHex(this.inner, s);
    return e ? ecbHex(this.outerKey(e), h, true) : h;
  }
  outerKey(e) {
    const k = this.outers.get(e);
    if (!k) throw new Error(`no index key for epoch ${e}`);
    return k;
  }
  /** An index stored at epoch `from`, moved to epoch `to`: only the two outer keys are needed. */
  rewrapIdx(hex, from, to) {
    if (from === to) return hex;
    const inner = from ? ecbHex(this.outerKey(from), hex, false) : hex;
    return to ? ecbHex(this.outerKey(to), inner, true) : inner;
  }

  // the names the stores have always called (util.storeKeys's index / seal / open)
  index(s) {
    return this.bidx(s);
  }
  seal(plain) {
    return this.encField(plain);
  }
  open(sealed) {
    return sealed ? this.decField(sealed) : null;
  }

  /** A named secret (32 bytes), made once; `adopt` is a legacy file's hex value to take instead of a fresh one. */
  secret(name, adopt = null) {
    const have = this.ring.secrets?.[name];
    if (have) return Buffer.from(have, "hex");
    const hex = adopt && HEX64.test(adopt) ? adopt : randomBytes(32).toString("hex");
    this.change((r) => void ((r.secrets ??= {})[name] = hex));
    return Buffer.from(hex, "hex");
  }

  // changes: each one written to disk before it is used
  change(fn) {
    const next = JSON.parse(JSON.stringify(this.ring));
    fn(next);
    next.generation = (Number(next.generation) || 0) + 1;
    next.writtenAt = Date.now();
    sealRing(next);
    validateRing(next);
    if (this.file) writeDurable(this.file, JSON.stringify(next, null, 1) + "\n");
    this.adopt(next);
    return next;
  }
  /** A new data key, made current. The old one stays until nothing needs it (dropDataKey). */
  rotateData(t = Date.now()) {
    let id;
    this.change((r) => {
      id = r.dek.nextId++;
      for (const k of r.dek.keys) if (k.id === r.dek.current) k.retiredAt = t;
      r.dek.keys.push({ id, hex: randomBytes(32).toString("hex"), added: t, retiredAt: null });
      r.dek.current = id;
      (r.rotatedAt ??= {}).dek = t;
    });
    return id;
  }
  /** A new index epoch, made current at once: atrest.mjs moves every stored index to it in the same tick. */
  rotateIndex(t = Date.now()) {
    let e;
    this.change((r) => {
      e = r.idx.nextEpoch++;
      r.idx.outer.push({ epoch: e, hex: randomBytes(32).toString("hex"), added: t });
      r.idx.epoch = e;
      (r.rotatedAt ??= {}).idx = t;
    });
    return e;
  }
  dropDataKey(kid, t = Date.now()) {
    if (kid === this.current) throw new Error("the current data key is never dropped");
    this.change((r) => {
      r.dek.keys = r.dek.keys.filter((k) => k.id !== kid);
      r.dek.dropped.push({ id: kid, at: t });
    });
  }
  dropEpoch(e, t = Date.now()) {
    if (e === this.epoch) throw new Error("the current index key is never dropped");
    this.change((r) => {
      r.idx.outer = r.idx.outer.filter((o) => o.epoch !== e);
      r.idx.dropped.push({ epoch: e, at: t });
    });
  }
  /** Zeroes every key in memory (a reset moved the save away). */
  close() {
    for (const b of this.byId.values()) b.fill(0);
    for (const b of this.outers.values()) b.fill(0);
    this.inner?.fill(0);
    this.byId.clear();
    this.outers.clear();
  }
}

/** A fresh ring: one data key, epoch 1 for the index. `inner` is a legacy store's index key, so its indexes still match (from epoch 0). */
export function newRing({ inner = null, t = Date.now() } = {}) {
  return sealRing({
    format: RING_FORMAT,
    version: RING_VERSION,
    generation: 0,
    writtenAt: t,
    dek: { current: 1, nextId: 2, keys: [{ id: 1, hex: randomBytes(32).toString("hex"), added: t, retiredAt: null }], dropped: [] },
    idx: { inner: (inner ?? randomBytes(32)).toString("hex"), epoch: 1, nextEpoch: 2, outer: [{ epoch: 1, hex: randomBytes(32).toString("hex"), added: t }], dropped: [] },
    secrets: {},
    rotatedAt: { dek: t, idx: t },
  });
}

/** A ring in memory only: the same code, nothing on disk. */
export const ephemeralKeyring = () => new Keyring(newRing());
const mem = new Map();
/**
 * A store built without its save's ring (a unit test that builds one module alone) still encrypts:
 * with an in-memory ring per folder, the same for every module of that folder in this process. The
 * server always passes the save's own ring (openKeyring).
 */
export function memKeyring(dir = "") {
  const key = path.resolve(String(dir));
  if (!mem.has(key)) mem.set(key, ephemeralKeyring());
  return mem.get(key);
}

const open = new Map(); // resolved key folder -> Keyring
/**
 * The ring of the save whose key folder is `dir` (<save>/keys), opened once per process. Made on first
 * need; a save from before the ring gives rh/keys.json's index key as `inner`.
 */
export function openKeyring(dir) {
  const key = path.resolve(dir);
  const have = open.get(key);
  if (have) return have;
  if (key.split(path.sep).join("/").includes("/game/public")) throw new Error("a keyring never lives under game/public");
  mkdirSync(key, { recursive: true, mode: 0o700 });
  chmodSync(key, 0o700);
  const file = path.join(key, "keyring.json");
  let ring;
  if (existsSync(file)) {
    checkPerms(file);
    ring = JSON.parse(readFileSync(file, "utf8"));
  } else {
    const legacy = readLegacyKeys(path.join(path.dirname(key), "rh", "keys.json"));
    ring = newRing({ inner: legacy?.idx ?? null });
    writeDurable(file, JSON.stringify(ring, null, 1) + "\n");
  }
  const k = new Keyring(ring, file);
  open.set(key, k);
  return k;
}
/** Lets go of a save's ring (its folder is about to move: a reset), zeroing its keys; the next openKeyring reads the folder again. */
export function closeKeyring(dir) {
  const key = path.resolve(dir);
  open.get(key)?.close();
  open.delete(key);
}
/** The key folder of a save (`root`): <root>/keys. */
export const keyDirOf = (root) => path.join(root, "keys");
