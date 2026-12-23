/**
 * The World Kit's pictures (game/KIT.md): a maker's own logos and images, for their world's walls, signs, banners and
 * boards. Kept per world in rh/meta.db (kit_images) and served from our own origin, so the page's CSP (img-src 'self')
 * holds.
 *
 * Only a PNG comes in: the page (kit/pictures.js) draws the maker's PNG, JPEG or WebP (never SVG) into a canvas of at
 * most 1024 px a side and sends that. Here it's read through in full (8-bit RGB or RGBA, not interlaced; every other
 * chunk, which is where metadata lives, ignored) and written again from its pixels alone: a new PNG, nothing of the
 * upload's bytes kept but the picture.
 *
 *   createKitImages({ db, clock }) → { add, upload, get, list, remove, takedown, usage }
 *   reencodePng(buf) → { png, w, h } (throws an HttpError 400/413 on anything else)
 *   reencodeInWorker(buf) → the same, in a worker thread (kitimage-worker.mjs): what an upload uses, so the game
 *     server's one thread never unpacks and packs a picture itself. One at a time, DESK.waiting in the queue, then
 *     "busy" in words; a Send ID sends 30 an hour at most, and one takes a fraction of a second.
 */
import { deflateSync, inflateSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { Worker } from "node:worker_threads";
import { HttpError } from "../sendrh/util.mjs";

/** The limits: a side, a stored picture, and a Send ID's pictures and bytes across all its worlds. */
export const PICS = { side: 1024, bytes: 1536 * 1024, perAccount: 60, accountBytes: 24 * 1024 * 1024, perWorld: 40, uploadsPerHour: 30, body: 2300 * 1024 };

export const KIT_IMAGES_SCHEMA = `
CREATE TABLE IF NOT EXISTS kit_images (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL, account INTEGER NOT NULL, png BLOB NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL,
  bytes INTEGER NOT NULL, created_at INTEGER NOT NULL, removed_by INTEGER, removed_why TEXT, removed_at INTEGER
);
CREATE INDEX IF NOT EXISTS kit_images_slug ON kit_images (slug);
CREATE INDEX IF NOT EXISTS kit_images_account ON kit_images (account);
`;

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const bad = (why) => new HttpError(400, `that picture couldn't be read: ${why}`);

// CRC-32 (PNG's), for the chunks written here
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function chunk(type, data) {
  const t = Buffer.from(type, "ascii"), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** A PNG of `w` × `h` from its filtered RGBA rows (each a 0 then w × 4 bytes): IHDR, one IDAT, IEND, nothing else. */
export function writePng(w, h, rows) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** A PNG read through and written again from its pixels alone (RGBA, 8-bit): metadata and anything else left behind. */
export function reencodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 57 || !buf.subarray(0, 8).equals(SIG)) throw bad("it isn't a PNG");
  let at = 8, w = 0, h = 0, ct = -1, seenEnd = false;
  const idat = [];
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at), type = buf.toString("ascii", at + 4, at + 8);
    if (len > buf.length - at - 12) throw bad("a chunk runs past the end");
    const data = buf.subarray(at + 8, at + 8 + len);
    if (at === 8 && type !== "IHDR") throw bad("no header");
    if (type === "IHDR") {
      if (len !== 13) throw bad("a bad header");
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      const depth = data[8], interlace = data[12];
      ct = data[9];
      if (depth !== 8 || (ct !== 6 && ct !== 2) || data[10] !== 0 || data[11] !== 0 || interlace !== 0) throw bad("only 8-bit RGB or RGBA, not interlaced");
      if (!w || !h || w > PICS.side || h > PICS.side) throw new HttpError(413, `a picture is at most ${PICS.side} × ${PICS.side} pixels`);
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") {
      seenEnd = true;
      break;
    }
    // (every other chunk: text, EXIF, colour profiles, anything: not read, not kept)
    at += 12 + len;
  }
  if (!seenEnd || !idat.length || ct < 0) throw bad("it's cut short");
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: h * (stride + 1) });
  } catch {
    throw bad("its pixels don't unpack");
  }
  if (raw.length !== h * (stride + 1)) throw bad("its pixels are the wrong size");
  // unfilter, into RGBA
  const out = Buffer.alloc(h * (w * 4 + 1));
  const prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    if (f > 4) throw bad("an unknown filter");
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const x = line[i];
      cur[i] = (f === 0 ? x : f === 1 ? x + a : f === 2 ? x + b : f === 3 ? x + ((a + b) >> 1) : x + paeth(a, b, c)) & 255;
    }
    const o = y * (w * 4 + 1);
    out[o] = 0;
    for (let x = 0; x < w; x++) {
      out[o + 1 + x * 4] = cur[x * bpp];
      out[o + 2 + x * 4] = cur[x * bpp + 1];
      out[o + 3 + x * 4] = cur[x * bpp + 2];
      out[o + 4 + x * 4] = bpp === 4 ? cur[x * bpp + 3] : 255;
    }
    prev.set(cur);
  }
  const png = writePng(w, h, out);
  if (png.length > PICS.bytes) throw new HttpError(413, `that picture is too big once kept (${Math.round(png.length / 1024)} KB; at most ${PICS.bytes / 1024} KB): try a smaller one`);
  return { png, w, h };
}

/** The picture desk: one picture at a time in its thread, this many waiting, this long each. */
export const DESK = { waiting: 6, timeoutMs: 15_000 };
export const DESK_BUSY = "the picture desk is busy: try again in a moment";
let queue = Promise.resolve();
let waiting = 0;
/** Is the desk's queue full? (asked before an upload's body is read) */
export const deskBusy = () => waiting >= DESK.waiting;
const WORKER = new URL("./kitimage-worker.mjs", import.meta.url);
/** reencodePng in a worker thread (memory- and time-limited), one at a time: { png, w, h }, or its HttpError. */
export function reencodeInWorker(buf, { timeoutMs = DESK.timeoutMs } = {}) {
  if (deskBusy()) return Promise.reject(new HttpError(503, DESK_BUSY));
  waiting++;
  const job = queue.then(
    () =>
      new Promise((resolve, reject) => {
        let done = false;
        const w = new Worker(WORKER, { workerData: { buf }, resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 } });
        const end = (fn, v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          fn(v);
          w.terminate().catch(() => {});
        };
        const timer = setTimeout(() => end(reject, new HttpError(413, "that picture took too long to read: try a smaller one")), timeoutMs);
        w.once("message", (m) => (m?.ok ? end(resolve, { png: Buffer.from(m.png.buffer, m.png.byteOffset, m.png.byteLength), w: m.w, h: m.h }) : end(reject, new HttpError(m?.status ?? 400, m?.message ?? "that picture couldn't be read"))));
        w.once("error", () => end(reject, new HttpError(413, "that picture is too much to read: try a smaller one")));
        w.once("exit", () => end(reject, new HttpError(500, "the picture couldn't be read")));
      }),
  );
  queue = job.catch(() => {});
  return job.finally(() => waiting--);
}

export function createKitImages({ db, clock = Date.now }) {
  db.exec(KIT_IMAGES_SCHEMA);
  const q = {
    add: db.prepare("INSERT INTO kit_images (id, slug, account, png, w, h, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    get: db.prepare("SELECT id, slug, account, png, w, h, removed_at FROM kit_images WHERE id = ?"),
    list: db.prepare("SELECT id, w, h, created_at FROM kit_images WHERE slug = ? AND removed_at IS NULL ORDER BY created_at DESC"),
    usage: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM kit_images WHERE account = ? AND removed_at IS NULL"),
    inWorld: db.prepare("SELECT COUNT(*) AS n FROM kit_images WHERE slug = ? AND removed_at IS NULL"),
    remove: db.prepare("UPDATE kit_images SET removed_at = ?, removed_by = ?, removed_why = ? WHERE id = ? AND removed_at IS NULL"),
  };
  /** Is there room for one more (of `bytes`, once known)? Throws the refusal. */
  const room = (slug, account, bytes = 0) => {
    const u = q.usage.get(account);
    if (u.n >= PICS.perAccount) throw new HttpError(429, `that's ${PICS.perAccount} pictures already: delete one to add another`);
    if (u.bytes + bytes > PICS.accountBytes) throw new HttpError(429, `your pictures are at their ${PICS.accountBytes / 1024 / 1024} MB: delete one to add another`);
    if (q.inWorld.get(slug).n >= PICS.perWorld) throw new HttpError(429, `a world holds at most ${PICS.perWorld} pictures`);
  };
  const keep = (slug, account, { png, w, h }) => {
    room(slug, account, png.length);
    const id = randomBytes(12).toString("hex");
    q.add.run(id, slug, account, png, w, h, png.length, clock());
    return { id, w, h };
  };
  return {
    /** A new picture for `slug` from `account` (the PNG read through and written again, here and now): { id, w, h }. */
    add: (slug, account, buf) => keep(slug, account, reencodePng(buf)),
    /** The same for an upload, the picture read in the desk's own thread (never on the server's): a promise of { id, w, h }. */
    async upload(slug, account, buf, { reencode = reencodeInWorker } = {}) {
      room(slug, account); // (full already: said before a thread is spent on it)
      return keep(slug, account, await reencode(buf));
    },
    /** One picture: { png, slug, account, w, h, removed } or null. */
    get(id) {
      const r = q.get.get(id);
      return r ? { png: Buffer.from(r.png.buffer, r.png.byteOffset, r.png.byteLength), slug: r.slug, account: r.account, w: r.w, h: r.h, removed: r.removed_at != null } : null;
    },
    list: (slug) => q.list.all(slug),
    usage: (account) => ({ ...q.usage.get(account), max: PICS.perAccount, maxBytes: PICS.accountBytes }),
    /** Gone (its maker deleting it, or a moderator taking it down): served as 410 from then on. */
    remove: (id, by, why = null) => q.remove.run(clock(), by, why, id).changes > 0,
  };
}
