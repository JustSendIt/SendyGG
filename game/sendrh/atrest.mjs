/**
 * Encryption at rest for a whole save (game/PRIVACY.md): what is encrypted where, the migration of a
 * save from before the keyring, the census of which key each value needs, and the rotations.
 *
 * A save is a folder: game/.save (the practice chain on this machine), game/.public-save (the public
 * instance), game/.testnet (the testnet). Its ring is <save>/keys/keyring.json (keyring.mjs). Every
 * personal value the game keeps in it is listed here, ONCE: the migration, the rotations, the census
 * that decides when an old key may go, the digest that proves nothing changed meaning, and the tests
 * all read these lists. A value missing here would keep an old key alive or be left in the clear, so
 * game/sendrh/test/atrest.test.mjs fills every one and checks it.
 *
 *   DBS     SQLite files: `fields` encrypted (v2 values), `idx` blind indexes (moved to each new epoch),
 *           `derive` an index column made from a field the first time it is encrypted, `flipDelete`
 *           short-lived tables emptied at a flip (sign-in challenges), `legacy` the store's keys.json
 *           from before the ring (its sealed values are opened with it, then it is shredded).
 *   FILES   whole files (saves, the Rocket Run seeds) and JSON-lines records (the cast's moves): a sealed
 *           file holds one JSON string, a v2 value; a record holds one per line.
 *
 * migrateDb() is the one function that brings a database to "every field under the current key, every
 * index at the current epoch". The stores call it when they open (so a save migrates on start, and a
 * second start changes nothing), and the rotations call it for every file of the save. A database
 * carries a small _atrest table: `migrated` (after the first run, a "v2:" value IS a cipher; before
 * it, anything not sealed by the old store keys is plaintext), `idx_epoch` and `idx_canary` (a ring
 * from another save is refused rather than read wrong).
 *
 * Rotation (SendRH.com's schedule): a new data key every GAME_KEY_ROTATE_HOURS (24), a new index epoch
 * every GAME_IDX_ROTATE_DAYS (7) at GAME_KEY_ROTATE_HOUR (4, local time; a day late at any hour), and
 * an old data key dropped once nothing in the save needs it and GAME_KEY_DROP_GRACE_MIN (60) has
 * passed. 0 turns a rotation off. Nothing here prints a value or a key: counts only.
 */
import { DatabaseSync } from "node:sqlite";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { IDX_HEX, fieldKid, isLegacy, keyDirOf, openKeyring, openLegacy, readLegacyKeys, shred, writeDurable } from "./keyring.mjs";

const CANARY = "forge:idx-canary";
const lc = (s) => String(s).toLowerCase();

export const DBS = [
  {
    file: "rh/rh.db",
    fields: [
      ["logins", "totp_secret"],
      ["logins", "totp_pending"],
      ["content", "text"],
      ["content", "salt"],
      ["notifications", "text"],
      ["sessions", "wallet"],
      ["challenges", "message"],
      ["media", "salt"], // a picture's salt
      ["media", "fkey"], // a picture file's own key (the file is AES-GCM under it: rotations rewrap the key, never the picture)
      ["media", "phash"], // a picture's perceptual hash
    ],
    idx: [
      ["logins", "email_idx"],
      ["sessions", "wallet_idx"],
      ["challenges", "address"],
      ["media", "digest"], // a picture's pixels, as a blind index (the same picture again)
    ],
    derive: [{ table: "sessions", from: "wallet", to: "wallet_idx", norm: lc }],
    flipDelete: ["challenges"],
    legacy: "rh/keys.json",
  },
  {
    file: "rh/meta.db",
    fields: [
      ["npc_notes", "text"],
      ["npc_lessons", "text"],
      ["chat_reports", "lines"], // a reported player's last chat lines (meta/reports.mjs)
      ["world_requests", "body"], // who asks for a world of their own, how to reach them, what they want (meta/worldrequests.mjs)
    ],
  },
  { file: "visitors/visitors.db", fields: [["visitors", "key"], ["sendrh_links", "post_sub"], ["sendrh_links", "refresh"]], legacy: "visitors/keys.json" },
];
/** Old key files that are not a database's: a secret the ring takes over. */
export const LEGACY_SECRETS = [{ file: "rh/meta-keys.json", name: "encounter", field: "encounter" }];
export const FILES = [
  { path: "progress.json", kind: "json" }, // this machine's own player (practice)
  { path: "rh/rocket-seeds.json", kind: "json" }, // Rocket Run's seeds before their reveal (sendrh/keeper.mjs)
  { dir: "visitors/saves", kind: "json" }, // practice visitors' saves (gate/saves.mjs)
  { dir: "players", kind: "json" }, // testnet players' saves (testnet.mjs)
  { path: "visitors/cast-moves.jsonl", kind: "lines" }, // who asked the cast for which move (gate/cast.mjs)
  { path: "cast-moves.jsonl", kind: "lines" }, // the same on the testnet
];
export const specOf = (file) => DBS.find((s) => s.file === file);

// --- sealed text (files, records) -------------------------------------------------------------------
/** What a sealed file holds: one JSON string, a v2 value of `text`. */
export const sealText = (keys, text) => JSON.stringify(keys.encField(text));
/** The text of a sealed file or record line; a file from before the ring (plain JSON) as it is; null when no key opens it. */
export function openText(keys, raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let v;
  try {
    v = JSON.parse(s);
  } catch {
    return null;
  }
  if (typeof v === "string" && fieldKid(v) !== null) return keys.openField(v).plain;
  return s;
}
/** A sealed JSON file read back as a value (null when absent or unreadable). */
export function readSealedJson(keys, file) {
  if (!existsSync(file)) return null;
  const t = openText(keys, readFileSync(file, "utf8"));
  return t === null ? null : JSON.parse(t);
}

// --- databases --------------------------------------------------------------------------------------
const q = (id) => `"${String(id).replace(/"/g, '""')}"`;
const columns = (db, t) => {
  try {
    return new Set(db.prepare(`PRAGMA table_info(${q(t)})`).all().map((r) => r.name));
  } catch {
    return new Set();
  }
};
function meta(db) {
  db.exec("CREATE TABLE IF NOT EXISTS _atrest (k TEXT PRIMARY KEY, v TEXT)");
  return {
    get: (k) => db.prepare("SELECT v FROM _atrest WHERE k = ?").get(k)?.v ?? null,
    set: (k, v) => db.prepare("INSERT INTO _atrest (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, String(v)),
  };
}

/**
 * Brings one open database to the ring's current key and epoch (see the header). Synchronous, in one
 * transaction (a crash leaves it as it was), each row a compare-and-swap on the exact value read.
 * `legacyFile`: the store's keys.json from before the ring, shredded once nothing needs it.
 * Answers counts: { rewritten, plaintext, legacy, unreadable, flipped, derived, shredded }.
 */
export function migrateDb(db, spec, keys, { legacyFile = null, vacuum = true } = {}) {
  const m = meta(db);
  const marked = m.get("migrated") === "1";
  const legacy = legacyFile ? readLegacyKeys(legacyFile) : null;
  const st = { rewritten: 0, plaintext: 0, legacy: 0, unreadable: 0, flipped: 0, derived: 0, shredded: false };
  const cur = keys.current;
  db.exec("BEGIN IMMEDIATE");
  try {
    // indexes first: the derived ones below are written at the current epoch already
    if (spec.idx?.length) {
      const dbEpoch = Number(m.get("idx_epoch") ?? 0);
      if (dbEpoch !== keys.epoch) {
        if (!keys.hasEpoch(dbEpoch)) throw new Error(`${spec.file}: the keyring has no index key for its epoch ${dbEpoch}`);
        for (const [t, c] of spec.idx) {
          if (!columns(db, t).has(c)) continue;
          const up = db.prepare(`UPDATE ${q(t)} SET ${q(c)} = ? WHERE rowid = ? AND ${q(c)} = ?`);
          for (const r of db.prepare(`SELECT rowid AS r, ${q(c)} AS v FROM ${q(t)} WHERE ${q(c)} IS NOT NULL`).all()) {
            if (IDX_HEX.test(r.v)) st.flipped += Number(up.run(keys.rewrapIdx(r.v, dbEpoch, keys.epoch), r.r, r.v).changes);
          }
        }
        for (const t of spec.flipDelete ?? []) if (columns(db, t).size) db.exec(`DELETE FROM ${q(t)}`);
        m.set("idx_epoch", keys.epoch);
        m.set("idx_canary", keys.bidx(CANARY));
      } else if (m.get("idx_canary") && m.get("idx_canary") !== keys.bidx(CANARY)) {
        throw new Error(`${spec.file}: the keyring's index key does not match this database (a ring from another save?)`);
      }
    }
    for (const [t, c] of spec.fields) {
      const cols = columns(db, t);
      if (!cols.has(c)) continue;
      const up = db.prepare(`UPDATE ${q(t)} SET ${q(c)} = ? WHERE rowid = ? AND ${q(c)} = ?`);
      // before the first run every value is looked at (words may look like a cipher); after it, only those not under the current key
      for (const r of db.prepare(`SELECT rowid AS r, ${q(c)} AS v FROM ${q(t)} WHERE ${q(c)} IS NOT NULL AND NOT (${q(c)} GLOB ?)`).all(marked ? `v2:${cur}:*` : "\u0000")) {
        let plain;
        const kid = fieldKid(r.v);
        if (isLegacy(r.v)) {
          plain = openLegacy(legacy?.enc, r.v);
          if (plain === null) {
            st.unreadable++;
            continue;
          }
          st.legacy++;
        } else if (kid !== null && marked) {
          plain = keys.openField(r.v).plain;
          if (plain === null) {
            st.unreadable++; // kept exactly as it is, and it holds its key in the ring
            continue;
          }
        } else {
          plain = String(r.v); // before the first run, anything not sealed by the old store is plaintext
          st.plaintext++;
        }
        st.rewritten += Number(up.run(keys.encField(plain), r.r, r.v).changes);
      }
    }
    // an index column made from a field (a session's wallet): added to an older table, filled where it is missing
    for (const d of spec.derive ?? []) {
      const cols = columns(db, d.table);
      if (!cols.has(d.from)) continue;
      if (!cols.has(d.to)) db.exec(`ALTER TABLE ${q(d.table)} ADD COLUMN ${q(d.to)} TEXT`);
      const set = db.prepare(`UPDATE ${q(d.table)} SET ${q(d.to)} = ? WHERE rowid = ? AND ${q(d.to)} IS NULL`);
      for (const r of db.prepare(`SELECT rowid AS r, ${q(d.from)} AS v FROM ${q(d.table)} WHERE ${q(d.from)} IS NOT NULL AND ${q(d.to)} IS NULL`).all()) {
        const plain = fieldKid(r.v) !== null ? keys.openField(r.v).plain : String(r.v);
        if (plain !== null) st.derived += Number(set.run(keys.bidx(d.norm ? d.norm(plain) : plain), r.r).changes);
      }
    }
    if (!marked) m.set("migrated", "1"); // set once: a run with nothing to do writes nothing
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw e;
  }
  // the old words and keys must not linger in free pages (secure_delete zeroes what a rewrite frees; VACUUM compacts)
  if (vacuum && st.rewritten + st.flipped > 0) {
    try {
      db.exec("PRAGMA secure_delete = ON; VACUUM");
    } catch {}
  }
  // the old store key goes once nothing it sealed is left, and the ring holds its index key as `inner`
  if (legacy && legacyFile && !st.unreadable && !countLegacy(db, spec) && (!spec.idx?.length || legacy.idx.equals(keys.inner))) {
    shred(legacyFile);
    st.shredded = true;
  }
  return st;
}
function countLegacy(db, spec) {
  let n = 0;
  for (const [t, c] of spec.fields) if (columns(db, t).has(c)) n += db.prepare(`SELECT COUNT(*) AS n FROM ${q(t)} WHERE ${q(c)} GLOB 'v1:*'`).get().n;
  return n;
}

/** Opens a database file of the save for maintenance (never one that does not exist). */
function withDb(file, fn) {
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout = 2000; PRAGMA secure_delete = ON;");
    return fn(db);
  } finally {
    db.close();
  }
}

// --- files ------------------------------------------------------------------------------------------
const filesOf = (root, f) => {
  if (f.path) return existsSync(path.join(root, f.path)) ? [path.join(root, f.path)] : [];
  const d = path.join(root, f.dir);
  return existsSync(d) ? readdirSync(d).filter((n) => n.endsWith(".json")).map((n) => path.join(d, n)) : [];
};
/** One value of a file: { kid, plain } with kid null for plaintext; plain null when no key opens it. */
function openValue(keys, raw) {
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return { kid: undefined, plain: null }; // not JSON at all: left alone, counted unreadable
  }
  if (typeof v === "string" && fieldKid(v) !== null) return keys.openField(v);
  return { kid: null, plain: raw };
}
/**
 * Seals one file (or its lines) under the current key: plaintext and old-key values. Synchronous. A file its
 * owner replaced while this read it (a save landing: their writes are a rename) is left to that newer write,
 * which is under the current key already; the census finds anything still old at the next pass.
 */
export function sealFile(file, kind, keys) {
  const st = { rewritten: 0, plaintext: 0, unreadable: 0 };
  const before = statSync(file);
  const text = readFileSync(file, "utf8");
  const replace = (data) => {
    const now = statSync(file);
    if (now.ino !== before.ino || now.size !== before.size || now.mtimeMs !== before.mtimeMs) return false;
    writeDurable(file, data);
    return true;
  };
  if (kind === "lines") {
    let changed = false;
    const out = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const o = openValue(keys, line);
      if (o.kid === keys.current) out.push(line);
      else if (o.plain === null) {
        st.unreadable++; // kept exactly as it is
        out.push(line);
      } else {
        if (o.kid === null) st.plaintext++;
        st.rewritten++;
        changed = true;
        out.push(sealText(keys, o.plain));
      }
    }
    if (changed && !replace(out.join("\n") + "\n")) st.rewritten = st.plaintext = 0;
    return st;
  }
  if (!text.trim()) return st;
  const o = openValue(keys, text.trim());
  if (o.kid === keys.current) return st;
  if (o.plain === null) return (st.unreadable++, st);
  if (!replace(sealText(keys, o.plain) + "\n")) return st;
  if (o.kid === null) st.plaintext++;
  st.rewritten++;
  return st;
}

// --- the whole save ---------------------------------------------------------------------------------
const add = (a, b) => {
  for (const [k, v] of Object.entries(b)) if (typeof v === "number") a[k] = (a[k] ?? 0) + v;
  return a;
};
/**
 * Every store and file of the save at `root` brought to the ring's current key and epoch, and the old
 * store key files taken over and shredded. Idempotent: a second run rewrites nothing. Counts only.
 */
export function migrateSave(root, keys = openKeyring(keyDirOf(root))) {
  const total = { rewritten: 0, plaintext: 0, legacy: 0, unreadable: 0, flipped: 0, derived: 0, files: 0 };
  for (const s of LEGACY_SECRETS) {
    const f = path.join(root, s.file);
    if (!existsSync(f)) continue;
    let v = null;
    try {
      v = JSON.parse(readFileSync(f, "utf8"))[s.field];
    } catch {}
    keys.secret(s.name, v); // the ring keeps the value it already has, or takes this one
    shred(f);
  }
  for (const spec of DBS) {
    const file = path.join(root, spec.file);
    if (!existsSync(file)) continue;
    add(total, withDb(file, (db) => migrateDb(db, spec, keys, { legacyFile: spec.legacy ? path.join(root, spec.legacy) : null })));
  }
  for (const f of FILES) for (const file of filesOf(root, f)) {
    const st = sealFile(file, f.kind, keys);
    add(total, st);
    total.files += st.rewritten ? 1 : 0;
  }
  return total;
}

/**
 * Which keys the save's values need: { kids: {kid: n}, plaintext, legacy, unreadable, unmigrated: [file],
 * epochs: {file: epoch} }. Read only. A data key may go when no value needs it; an index epoch when no
 * database is still at it.
 */
export function census(root, keys) {
  const out = { kids: {}, plaintext: 0, legacy: 0, unreadable: 0, unmigrated: [], epochs: {} };
  const kid = (k) => (out.kids[k] = (out.kids[k] ?? 0) + 1);
  for (const spec of DBS) {
    const file = path.join(root, spec.file);
    if (!existsSync(file)) continue;
    withDb(file, (db) => {
      const m = columns(db, "_atrest").size ? db.prepare("SELECT k, v FROM _atrest").all() : [];
      const get = (k) => m.find((r) => r.k === k)?.v ?? null;
      if (get("migrated") !== "1") out.unmigrated.push(spec.file);
      if (spec.idx?.length) out.epochs[spec.file] = Number(get("idx_epoch") ?? 0);
      for (const [t, c] of spec.fields) {
        if (!columns(db, t).has(c)) continue;
        for (const r of db.prepare(`SELECT ${q(c)} AS v FROM ${q(t)} WHERE ${q(c)} IS NOT NULL`).all()) {
          const k = fieldKid(r.v);
          if (isLegacy(r.v)) out.legacy++;
          else if (k === null) out.plaintext++;
          else if (keys.openField(r.v).plain === null) out.unreadable++, kid(k);
          else kid(k);
        }
      }
    });
  }
  for (const f of FILES) for (const file of filesOf(root, f)) {
    const text = readFileSync(file, "utf8");
    for (const line of f.kind === "lines" ? text.split("\n") : [text]) {
      if (!line.trim()) continue;
      const o = openValue(keys, line.trim());
      if (o.kid === null) out.plaintext++;
      else if (o.kid === undefined || o.plain === null) out.unreadable++, o.kid && kid(o.kid);
      else kid(o.kid);
    }
  }
  return out;
}

/** The rotation dials (env), SendRH.com's defaults. */
export function rotationPolicy(env = process.env) {
  const num = (v, d) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Math.max(0, Number(v)));
  return {
    dataHours: num(env.GAME_KEY_ROTATE_HOURS, 24),
    indexDays: num(env.GAME_IDX_ROTATE_DAYS, 7),
    hour: Math.min(23, num(env.GAME_KEY_ROTATE_HOUR, 4)),
    graceMs: num(env.GAME_KEY_DROP_GRACE_MIN, 60) * 60_000,
  };
}

/**
 * One maintenance pass over a save: an index epoch or a data key when due, then (when anything is
 * pending: a rotation, or a value not yet under the current key) every store and file brought to it,
 * and old keys dropped once the census says nothing needs them. Synchronous; the server runs it at
 * start and every few minutes. Answers what it did, in counts.
 */
export function maintain(root, keys, { now = Date.now(), policy = rotationPolicy(), force = false } = {}) {
  const did = { index: null, data: null, swept: null, dropped: [], droppedEpochs: [] };
  const at = keys.ring.rotatedAt ?? {};
  const DAY = 86_400_000;
  if (policy.indexDays > 0) {
    const age = now - (at.idx ?? 0);
    if (age >= policy.indexDays * DAY && (new Date(now).getHours() === policy.hour || age >= policy.indexDays * DAY + DAY)) did.index = keys.rotateIndex(now);
  }
  if (policy.dataHours > 0 && now - (at.dek ?? 0) >= policy.dataHours * 3_600_000) did.data = keys.rotateData(now);
  // a pass reads every store and file of the save, so it runs when a key was just made, and again once an old key's
  // grace has passed (to catch a value written under it meanwhile, then drop it): two passes a rotation, not one a tick
  const retiredDue = keys.ring.dek.keys.some((k) => k.id !== keys.current && now - (k.retiredAt ?? now) >= policy.graceMs);
  if (!(force || did.index || did.data || retiredDue || keys.epochs().length > 1)) return did;
  did.swept = migrateSave(root, keys);
  const c = census(root, keys);
  for (const kid of keys.kids()) {
    if (kid === keys.current || c.kids[kid]) continue;
    const k = keys.ring.dek.keys.find((x) => x.id === kid);
    if (now - (k?.retiredAt ?? now) >= policy.graceMs) (keys.dropDataKey(kid, now), did.dropped.push(kid));
  }
  if (!c.unmigrated.length && Object.values(c.epochs).every((e) => e === keys.epoch)) for (const e of keys.epochs()) if (e !== keys.epoch) (keys.dropEpoch(e, now), did.droppedEpochs.push(e));
  return did;
}

/**
 * A digest of everything the save holds in plaintext form: equal before and after a migration or a
 * rotation means not one value changed meaning. Fields are opened (with the old store keys, the ring,
 * or as plaintext), indexes taken back to epoch 0 (the same at every epoch), derived columns, the
 * short-lived tables and _atrest left out; files opened too. Row counts cover every table.
 */
export function plainDigest(root, keys) {
  const h = createHash("sha256");
  const counts = {};
  for (const spec of DBS) {
    const file = path.join(root, spec.file);
    if (!existsSync(file)) continue;
    const legacy = spec.legacy ? readLegacyKeys(path.join(root, spec.legacy)) : null;
    withDb(file, (db) => {
      const m = columns(db, "_atrest").size ? Object.fromEntries(db.prepare("SELECT k, v FROM _atrest").all().map((r) => [r.k, r.v])) : {};
      const marked = m.migrated === "1";
      const epoch = Number(m.idx_epoch ?? 0);
      const skip = new Set([...(spec.flipDelete ?? []), "_atrest"]);
      const derived = new Set((spec.derive ?? []).map((d) => `${d.table}.${d.to}`));
      const enc = new Set(spec.fields.map(([t, c]) => `${t}.${c}`));
      const idx = new Set((spec.idx ?? []).map(([t, c]) => `${t}.${c}`));
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
        if (skip.has(name)) continue;
        const rows = db.prepare(`SELECT rowid AS _r, * FROM ${q(name)} ORDER BY rowid`).all();
        counts[`${spec.file}:${name}`] = rows.length;
        for (const row of rows) {
          for (const [c, v0] of Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))) {
            if (c === "_r" || derived.has(`${name}.${c}`)) continue;
            let v = v0;
            if (v !== null && enc.has(`${name}.${c}`)) v = isLegacy(v) ? (openLegacy(legacy?.enc, v) ?? `\u0000unreadable:${v}`) : fieldKid(v) !== null && marked ? (keys.openField(v).plain ?? `\u0000unreadable:${v}`) : v;
            else if (v !== null && idx.has(`${name}.${c}`) && IDX_HEX.test(v)) v = keys.rewrapIdx(v, epoch, 0);
            h.update(`${spec.file}:${name}#${row._r}.${c}=${v === null ? "\u0000null" : typeof v === "object" ? Buffer.from(v).toString("hex") : String(v)}\u0001`);
          }
        }
      }
    });
  }
  for (const f of FILES) for (const file of filesOf(root, f).sort()) {
    const text = readFileSync(file, "utf8");
    const parts = f.kind === "lines" ? text.split("\n").filter((l) => l.trim()) : [text.trim()];
    counts[path.relative(root, file)] = parts.length;
    for (const p of parts) h.update(`${path.relative(root, file)}=${openValue(keys, p).plain ?? `\u0000unreadable:${p}`}\u0001`);
  }
  return { sha: h.digest("hex"), counts };
}

/** Is `root` a save folder this module knows (one of its stores or files is there)? */
export const isSave = (root) => DBS.some((s) => existsSync(path.join(root, s.file))) || FILES.some((f) => filesOf(root, f).length > 0);
/** The size of everything under a folder, for the scan tests and the rehearsal (bytes, files). */
export function walkFiles(root) {
  const out = [];
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else out.push(p);
    }
  })(root);
  return out;
}
