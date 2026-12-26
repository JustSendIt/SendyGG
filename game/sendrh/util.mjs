/**
 * SendRH server: small shared helpers (HTTP answers, bodies, cookies, the rate
 * limiter, the caller's address as a tag that is never kept).
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, renameSync, writeSync } from "node:fs";
import path from "node:path";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const now = () => Date.now();
export const rand = (n = 32) => randomBytes(n).toString("hex");
export const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
export const utcDay = (ms = now()) => new Date(ms).toISOString().slice(0, 10);

/** An answer with a status: thrown anywhere in a route, sent by the router. */
export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    if (extra) this.extra = extra;
  }
}
export const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};

export function sendJson(res, status, obj, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(obj, (k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

/** A JSON body: application/json, at most `max` bytes, and a plain object (anything else is 400). */
export async function readBody(req, max = 64 * 1024) {
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) fail(415, "send application/json");
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max) fail(413, "body too large");
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    fail(400, "the body is not JSON");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) fail(400, "send a JSON object");
  return v;
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const s = part.trim();
    const eq = s.indexOf("=");
    if (eq > 0) out[s.slice(0, eq).trim()] = s.slice(eq + 1).trim();
  }
  return out;
}

/**
 * The site's limiter (`rateLimit(key, max, windowMs)`, JustSendIt server.js:13818):
 * a fixed window per string key, in memory. Returns true while the key is under its limit.
 * `cost` (default 1) counts one hit as several (game/gate/rpc.mjs: an eth_getLogs's chunks).
 */
export function rateLimiter(clock = now) {
  const buckets = new Map();
  let sweep = 0;
  const hit = (key, max, windowMs, cost = 1) => {
    const t = clock();
    if (t - sweep > MIN && buckets.size > 5000) {
      sweep = t;
      for (const [k, b] of buckets) if (b.until <= t) buckets.delete(k);
    }
    let b = buckets.get(key);
    if (!b || b.until <= t) buckets.set(key, (b = { n: 0, until: t + windowMs }));
    if (b.n + cost > max) return false;
    b.n += cost;
    return true;
  };
  /** How many hits the key has in its current window (0 once the window passed), without counting one. */
  hit.peek = (key) => {
    const b = buckets.get(key);
    return b && b.until > clock() ? b.n : 0;
  };
  hit.reset = () => buckets.clear();
  return hit;
}

/** Makes a directory that only this user can read (0700). */
export function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}

/** Writes a file atomically, readable by this user only (0600), flushed to disk before it replaces the old one. */
export function writeSecretFile(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
  try {
    const d = openSync(path.dirname(file), "r");
    fsyncSync(d);
    closeSync(d);
  } catch {}
}

/*
 * Secrets at rest are the save's keyring's (keyring.mjs: AES-256-GCM, rotated, one ring per save in
 * <save>/keys/). The stores' own keys.json of before (util.storeKeys: `idx` for the email index, `enc`
 * for sealed secrets) are taken over and shredded by atrest.mjs the first time a store opens.
 */

/**
 * Did this request come from this machine, directly? The peer must be a loopback address, and the
 * request must carry no proxy header: a tunnel or reverse proxy running on this machine (cloudflared,
 * ngrok, nginx...) also connects from 127.0.0.1, but it adds X-Forwarded-For / Forwarded (Cloudflare:
 * CF-Connecting-IP), so a request relayed from another machine is not taken for a local one. A proxy
 * that strips every such header would still look local: never put one in front of this server (see
 * game/TESTNET.md, "Serving the game to other machines").
 */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const PROXY_HEADERS = ["x-forwarded-for", "forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip", "x-forwarded-host", "x-client-ip", "fastly-client-ip"];
export function isLocal(req) {
  if (!LOOPBACK.has(String(req?.socket?.remoteAddress ?? ""))) return false;
  // public mode (game/PUBLIC.md): a request for the public hostname came through the tunnel, whatever it carries
  const pub = publicHost();
  if (pub && String(req.headers?.host ?? "").toLowerCase() === pub) return false;
  return !PROXY_HEADERS.some((h) => req.headers?.[h] !== undefined);
}

/** The public hostname (host[:port] of PUBLIC_ORIGIN, lower case), or "" when the game is not served publicly. */
export function publicHost(env = process.env) {
  if (!env.PUBLIC_ORIGIN) return "";
  try {
    return new URL(env.PUBLIC_ORIGIN).host.toLowerCase();
  } catch {
    return "";
  }
}

/** Whether the tunnel's client-address header is trusted: TRUST_PROXY=cloudflare (the default in public mode). */
export const trustsCloudflare = (env = process.env) => (env.TRUST_PROXY ?? (env.PUBLIC_ORIGIN ? "cloudflare" : "none")).toLowerCase() === "cloudflare";
const IP_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:.]{2,45})$/i;

/**
 * Who is calling, for rate limits and per-address budgets. Behind Cloudflare's tunnel every visitor
 * connects from this machine's loopback, so the visitor is the tunnel's CF-Connecting-IP; that header
 * is believed only when the peer IS loopback (the tunnel on this machine) and TRUST_PROXY is
 * cloudflare. Anyone else gets their socket address, whatever headers they send.
 */
export function clientIp(req, env = process.env) {
  const peer = String(req?.socket?.remoteAddress ?? "?");
  if (LOOPBACK.has(peer) && trustsCloudflare(env)) {
    const cf = String(req.headers?.["cf-connecting-ip"] ?? "").trim();
    if (cf && IP_RE.test(cf)) return cf.toLowerCase();
  }
  return peer;
}

/**
 * SendRH.com's unit of "one connection" (server.js ipKey): an IPv4 address, or an IPv6 /64 (one
 * line or phone is handed a whole /64 and can pick a fresh address per request). Ports, zone ids and
 * v4-mapped forms are taken off first.
 */
export function netKey(raw) {
  let ip = String(raw ?? "").trim().toLowerCase();
  if (!ip) return "";
  if (ip.startsWith("[")) ip = ip.slice(1, ip.indexOf("]") > 0 ? ip.indexOf("]") : undefined);
  ip = ip.split("%")[0];
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/.test(ip)) ip = ip.slice(7);
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.split(":")[0];
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip) || !ip.includes(":")) return ip;
  const [head, tail] = ip.split("::", 2);
  const hg = head ? head.split(":").filter(Boolean) : [];
  const tg = tail ? tail.split(":").filter(Boolean) : [];
  const groups = tail === undefined ? hg : hg.concat(Array(Math.max(0, 8 - hg.length - tg.length)).fill("0"), tg);
  const prefix = groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16));
  while (prefix.length < 4) prefix.push("0");
  return `${prefix.join(":")}::/64`;
}

/**
 * Keyed tags for what must be counted but never kept: a visitor's address for the rate limits, a
 * typed name or email for the failed-sign-in counter. HMAC-SHA256 under a key made at random in this
 * process, held in memory only and replaced at 00:00 UTC (SendRH.com counts its daily visitors with a
 * day key the same way), so a tag can't be turned back into an address, can't be matched across days,
 * and is gone with the process. No IP address is ever written to a database, a file or the log.
 */
const tagKey = { day: "", key: null };
export function memTag(s, clock = now) {
  const day = utcDay(clock());
  if (tagKey.day !== day) {
    tagKey.key?.fill(0);
    tagKey.key = randomBytes(32);
    tagKey.day = day;
  }
  return createHmac("sha256", tagKey.key).update(String(s ?? "")).digest("base64url").slice(0, 22);
}
/** The caller for rate limits and per-address budgets: a tag of clientIp's address (its /64 for IPv6), never the address. */
export const ipTag = (req, env = process.env) => `ip:${memTag(netKey(clientIp(req, env)))}`;

/**
 * A wider unit beside netKey, for a day's budgets only (new practice accounts, a day's moves): an IPv4 address as it is,
 * an IPv6 address's /48. One home line is usually handed a /56 or a /48, so its 256 or more /64s count together here;
 * a phone network puts many unrelated people in one /48, so a budget on this must be several times the /64's.
 */
export function netWide(raw) {
  const k = netKey(raw);
  return k.endsWith("::/64") ? `${k.slice(0, -5).split(":").slice(0, 3).join(":")}::/48` : k;
}
/** The caller's wider network (netWide) as a tag, never the address: for the day's budgets that a fresh /64 must not reset. */
export const netTag = (req, env = process.env) => `net:${memTag(netWide(clientIp(req, env)))}`;

/** In public mode a server error tells a visitor nothing about the machine: the detail goes to the log only. */
/**
 * A limit that turned a visitor away, for the owner's log: ONE line a minute per limit at most, saying which limit and
 * how many times in that minute. Never who: a limit's name is one of LIMIT (fixed words, no address, no Send ID).
 * Nothing is kept: the count is the minute's, in memory, gone when its line is written. So the owner can see a limit
 * that bites real players (a limit nobody reaches writes nothing).
 *   note(name): count one refusal; the line is written a minute after the first of them.
 *   flush({ all }): write the lines that are due now (all: every open count; tests, a stop).
 */
export function refusalTally({
  log = (line) => console.log(`[limits ${new Date().toISOString().slice(11, 19)}] ${line}`),
  clock = now,
  everyMs = MIN,
  say = (name, n) => `limit reached: ${name}: ${n} refusal${n === 1 ? "" : "s"} in the last minute`,
} = {}) {
  const open = new Map(); // limit → { n, since, timer }
  const self = {
    log,
    clock,
    note(name) {
      let c = open.get(name);
      if (!c) {
        c = { n: 0, since: self.clock(), timer: setTimeout(() => close(name), everyMs) };
        c.timer.unref?.();
        open.set(name, c);
      }
      c.n++;
    },
    flush({ all = false } = {}) {
      for (const [name, c] of [...open]) if (all || self.clock() - c.since >= everyMs) close(name);
    },
    open: () => open.size,
    has: (name) => open.has(name),
  };
  function close(name) {
    const c = open.get(name);
    if (!c) return;
    open.delete(name);
    clearTimeout(c.timer);
    try {
      self.log(say(name, c.n));
    } catch {}
  }
  return self;
}
/** The limits that say when they turn someone away (the game server's one tally: gate/ and meta/ both note here). */
export const LIMIT = {
  practiceBusy: "practice chain, an address's chain time a minute",
  practiceLine: "practice chain, an address's reads waiting in line",
  practiceWait: "practice chain, the wait for a turn",
  artifacts: "the game's contracts file, whole copies a minute for an address",
  movesDay: "practice moves, the day's for an address or its network",
  guestWindows: "guest windows open from one network",
  worldGuests: "the world's sockets, the guests' share",
  realmGuests: "the realm's rooms and sockets, the guests' share",
  sportsGuests: "Send Sports' stadiums, the guests' share",
  racingGuests: "Send Racing's parties, the guests' share",
  skiingGuests: "Send Skiing's parties, the guests' share",
  surfingGuests: "Send Surfing's parties, the guests' share",
  climbingGuests: "Send Climbing's parties, the guests' share",
};
export const REFUSALS = refusalTally();
export const noteRefusal = (name) => REFUSALS.note(name);

export const GENERIC_ERROR = "something went wrong on the game server: try again in a moment";
export const hideErrors = (req) => Boolean(process.env.PUBLIC_ORIGIN) && !isLocal(req);

/** Adds a column to a table made by an older version of the server (CREATE TABLE IF NOT EXISTS keeps the old shape). */
export function addColumn(db, table, column, decl) {
  if (db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
  return true;
}

export const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a ?? ""));
export const isHex32 = (h) => /^0x[0-9a-fA-F]{64}$/.test(String(h ?? ""));
export const lc = (s) => String(s ?? "").toLowerCase();
