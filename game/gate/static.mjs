/**
 * A static file, sent as a stream (server.mjs serveFile).
 *
 * The file is opened and its size and time read from the open handle; nothing of its body is read for a 304, a HEAD or
 * a range that can't be met, and a `Range: bytes=a-b` reads only those bytes. (Before, every request read the whole
 * file into memory first: a video asked for in a hundred small ranges at once was a hundred copies of the video.)
 *
 * "Not changed" (a 304) is decided by what is in the file, never by its date alone. An ETag is the file's content
 * hash, read once per version of the file (the same inode, size, mtime and ctime) and kept; If-None-Match answers a 304
 * only when that hash matches. If-Modified-Since alone answers a 304 only when the date is exactly the file's (to the
 * second), never "no newer". (2026-12-14: an undo deployed into the other live folder, whose copy of a file was the
 * older text with an older date; "no newer than Cloudflare's copy" kept handing out the version just removed, and the
 * sea stopped for some visitors for 44 minutes.)
 *
 * A file asked for by its stamp (`?v=…`, the first ten characters of its tag: gate/pages.mjs puts them on a page's code)
 * may be kept for good by a browser and Cloudflare's edge, but only when that is the stamp of what's in it now: asked
 * for by another one (a page from before an update), it's sent as ever, to be asked about again next time.
 *
 *   streamFile(res, file, req, { head, cached, stamp, notFound })
 *     head: the answer's headers (content type, cache-control, ...); cached: send ETag and Last-Modified and answer
 *     If-None-Match / If-Modified-Since with a 304 as above, and If-Range likewise; notFound(): what to send when the
 *     file isn't there (or isn't a file).
 *   inDevFolder(publicDir, file): is `file` under public/dev (the art, audio and 3D test pages)? Whatever the case of
 *     the path (this disk doesn't tell DEV from dev). server.mjs refuses those to a visitor of the public game.
 */
import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream";

/** Each file's content tag, by path: { key (its inode, size, mtime and ctime), tag (a promise) }. */
const TAGS = new Map();
const TAGS_MAX = 20_000;
const HASH_CHUNK = 1 << 20;

/** The file's content hash as a strong ETag, read through the open handle; null when it can't be read. */
async function hashOf(fh, size) {
  const h = createHash("sha256");
  const buf = Buffer.allocUnsafe(Math.min(HASH_CHUNK, Math.max(1, size)));
  for (let at = 0; at < size; ) {
    const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - at), at);
    if (!bytesRead) break;
    h.update(buf.subarray(0, bytesRead));
    at += bytesRead;
  }
  return `"${h.digest("base64url").slice(0, 27)}"`;
}

/** Ten characters of a file's content tag: enough that no two versions of a file share them. */
export const stampOf = (tag) => String(tag ?? "").replace(/"/g, "").slice(0, 10);
/** Cache-Control for a file asked for by the stamp it has. */
export const KEPT = "public, max-age=31536000, immutable";

/** The content tag of this version of the file: hashed once, then kept until the file changes (any of key's parts). */
export function contentTag(file, fh, st) {
  const key = `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
  const had = TAGS.get(file);
  if (had?.key === key) return had.tag;
  const tag = hashOf(fh, st.size).catch(() => null);
  if (TAGS.size >= TAGS_MAX) TAGS.delete(TAGS.keys().next().value);
  TAGS.delete(file); // (set again below, so the newest is last)
  TAGS.set(file, { key, tag });
  tag.then((t) => t === null && TAGS.get(file)?.tag === tag && TAGS.delete(file)); // (a failed read is tried again)
  return tag;
}

/** An If-None-Match list against the tag: weak comparison (W/ ignored, as a cache that compressed it sends it back). */
const noneMatch = (header, tag) => header.split(",").some((t) => ((t = t.trim()), t === "*" || t.replace(/^W\//, "") === tag));
const sameSecond = (date, ms) => Number.isFinite(date) && Math.floor(date / 1000) === Math.floor(ms / 1000);

export const inDevFolder = (publicDir, file) => path.relative(publicDir, file).split(path.sep)[0].toLowerCase() === "dev";

export async function streamFile(res, file, req, { head, cached = false, stamp = null, notFound }) {
  let fh = null, st;
  try {
    fh = await open(file, "r");
    st = await fh.stat();
    if (!st.isFile()) throw new Error("not a file");
  } catch {
    await fh?.close().catch(() => {});
    return notFound();
  }
  // The visitor may hang up at any moment, and a closed answer throws when it is piped to (ERR_STREAM_UNABLE_TO_PIPE:
  // that once took the live server down, 2026-12-09). So nothing below may throw out of this function: a visitor who
  // has gone is sent nothing, and the handle is closed.
  const gone = () => res.destroyed || res.writableEnded || res.socket?.destroyed === true;
  const done = async (status, headers) => {
    await fh.close().catch(() => {});
    if (gone()) return;
    try {
      res.writeHead(status, headers);
      res.end();
    } catch {
      res.destroy();
    }
  };
  const size = st.size;
  let tag = null;
  if (cached || stamp) {
    tag = await contentTag(file, fh, st);
    if (tag) head.etag = tag;
    if (stamp && tag && stampOf(tag) === stamp) head["cache-control"] = KEPT;
    head["last-modified"] = st.mtime.toUTCString();
    const none = req?.headers["if-none-match"];
    // If-None-Match decides when it is there (RFC 9110 13.2.2); a date alone must be the file's own, not merely older
    if (none != null ? tag !== null && noneMatch(none, tag) : sameSecond(Date.parse(req?.headers["if-modified-since"] ?? ""), st.mtimeMs)) return done(304, head);
  }
  let start = 0, end = size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req?.headers.range ?? "");
  // If-Range: the range only of the version the visitor has (its tag, strong, or its exact date); else the whole file
  const ifRange = cached || stamp ? (req?.headers["if-range"] ?? null) : null;
  const rangeOk = ifRange === null || (/^(W\/)?"/.test(ifRange) ? tag !== null && ifRange === tag : sameSecond(Date.parse(ifRange), st.mtimeMs));
  if (m && (m[1] || m[2]) && rangeOk) {
    // "a-b", "a-" (to the end) or "-n" (the last n bytes)
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return done(416, { ...head, "content-range": `bytes */${size}` });
    status = 206;
    head = { ...head, "content-range": `bytes ${start}-${end}/${size}` };
  }
  const length = end - start + 1;
  if (req?.method === "HEAD" || length <= 0) return done(status, { ...head, "content-length": Math.max(0, length) });
  if (gone()) return void (await fh.close().catch(() => {}));
  let body = null;
  try {
    res.writeHead(status, { ...head, "content-length": length });
    // (the handle closes with the stream: at its end, on an error, or when the visitor goes away mid-file)
    body = fh.createReadStream({ start, end });
    pipeline(body, res, () => {});
  } catch {
    // the visitor went between the look above and the pipe: nothing to send, the handle closed with its stream
    if (body) body.destroy();
    else await fh.close().catch(() => {});
    if (!res.destroyed) res.destroy();
  }
}
