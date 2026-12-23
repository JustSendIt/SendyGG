/**
 * SendRH server: pictures (G1). A post's picture and a profile picture, uploaded to the game server, drawn
 * again from their pixels, kept encrypted, and shown to nobody but their uploader until the owner approves
 * them. The chain carries only a hash: RhPostCreated's `media`, and the profile's `avatarImg`.
 *
 *   POST   /api/rh/media?use=post|avatar   the picture, as image/png (the page decodes PNG, JPEG, WebP or a
 *                                          GIF's first frame in the browser and sends it so) -> { hash, status,
 *                                          type, width, height, bytes }: `hash` goes on-chain
 *   GET    /api/rh/media?hashes=a,b         what each is to this viewer: { items: { hash: view | null } }
 *   GET    /api/rh/media/:hash              the picture, when this viewer may see it (404 otherwise, never 403)
 *   DELETE /api/rh/media/:hash              its uploader deletes it; a moderator or the owner takes it down
 *   GET    /api/rh/media/review             the owner's queue: pictures waiting for review
 *   POST   /api/rh/media/review             { hash, decision: "approve" | "reject", reason }: the owner decides
 *
 * The rules:
 *   - Pictures only. The server reads one format, PNG, strictly (picture.mjs), with its size and pixel caps
 *     checked before anything is inflated, in a worker thread with its own memory and time limits. It keeps
 *     none of the upload's bytes: the stored file is a new JPEG or PNG drawn from the decoded pixels, so no
 *     EXIF, GPS, colour profile, comment, text chunk or anything else the upload carried survives.
 *   - Content-addressed: the hash is keccak256(salt || the stored file's bytes), the salt random and kept
 *     encrypted, so a copy of a picture can't be matched to its post once the picture is gone.
 *   - At rest: the file is <dir>/media/<hash>.bin, AES-256-GCM under a key of its own, kept in the row wrapped by
 *     the save's keyring (atrest.mjs DBS media.fkey): a key rotation rewraps 32 bytes per picture, never the picture,
 *     and a deleted picture's key goes with its row (a leftover copy of the file can't be opened). The salt and the
 *     perceptual hash are encrypted, the pixels' digest a blind index (game/PRIVACY.md).
 *   - The review gate: an upload waits ("pending") and only its uploader and the reviewers see it. Approved,
 *     it shows to anyone who may read the item that carries it (its uploader's own post, private spaces
 *     asked of the chain like words; or their profile picture). Rejected or taken down, the file is deleted
 *     at once, the uploader is told, and the same pixels can't be uploaded again. The reviewers are the
 *     diamond's owner (its ERC-173 owner() among the session's wallets: @send on sendy.gg) and this machine;
 *     SEND_RH_MEDIA_REVIEWERS=moderators lets the on-chain moderators review too. A reviewer's own uploads
 *     need no review. Moderators may always take an approved picture down.
 *   - Caps (mediaLimits, game/PUBLIC.md): uploads per Send ID (fewer for a Send ID less than a day old), per
 *     address and for everyone a UTC day, pictures waiting per Send ID, the store's size, the upload's bytes and
 *     pixels, a pause after a turned-down picture, and bursts. Every cap counts the uploads still in flight, and
 *     is asked before the body is read (a slot is reserved, then released).
 *   - Turned down or taken down: the same picture can't come back, nor a near copy (a perceptual hash, dHash, within
 *     a few bits; the exact pixels' digest besides).
 *   - Waiting too long: a posted picture nobody reviewed within SEND_RH_MEDIA_REVIEW_DAYS is taken off ("expired",
 *     not banned), so the store can't fill with an unreviewed backlog.
 *   - Served as what it is: its own Content-Type, nosniff, a CSP of its own (default-src 'none'; sandbox),
 *     no-cache with an ETag (every view asks again, so a takedown holds at once), inline, same-origin only. A 304
 *     is answered from the row (nothing is read or decrypted); the file is read asynchronously, and recent pictures
 *     are kept decrypted in a small memory cache (dropped the moment a picture goes); each address has a byte
 *     budget a minute.
 *   - Pictures never carried on-chain within the pending window are deleted (prune).
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { readFile as readFileAsync } from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { keccak256 } from "ethers";
import { MEDIA_DROP, MEDIA_EVENTS, accountCreatedAt, accountOf, diamondOwner, isModerator, walletsOf } from "./glue.mjs";
import { memKeyring, writeDurable } from "./keyring.mjs";
import { MAX_PIXELS_HARD, PictureError, hammingHex, processPicture, sniff } from "./picture.mjs";
import { DAY, HttpError, MIN, fail, isHex32, lc, now, privateDir, utcDay } from "./util.mjs";

const ZERO32 = "0x" + "0".repeat(64);
export const USES = ["post", "avatar"];
/** How long the diamond's owner, and a session's "not a reviewer", are reused before they are asked again. */
export const OWNER_TTL = 10_000;
/** How many bits apart two perceptual hashes may be and still be the same picture (of 64). */
export const PHASH_NEAR = 10;
/** A Send ID younger than this gets the new-account cap. */
export const NEW_ACCOUNT_MS = DAY;
/** A reviewer's reasons (the Wall's takedown codes, wall.js HIDE_REASONS). */
export const MEDIA_REASONS = { 1: "spam", 2: "a scam or phishing", 3: "abuse or harassment", 4: "illegal or NSFW", 5: "impersonation", 6: "another reason" };

/** The dials (env; game/PUBLIC.md lists them). */
export function mediaLimits(env = process.env) {
  const n = (k, d, lo = 0, hi = Infinity) => {
    const v = Number(env[k]);
    return env[k] === undefined || env[k] === "" || !Number.isFinite(v) ? d : Math.min(hi, Math.max(lo, v));
  };
  return {
    on: env.SEND_RH_MEDIA !== "0",
    maxBytes: n("SEND_RH_MEDIA_MAX_BYTES", 8 * 1024 * 1024, 1024, 64 * 1024 * 1024),
    maxPixels: n("SEND_RH_MEDIA_MAX_PIXELS", 12_000_000, 1, MAX_PIXELS_HARD),
    maxEdge: 8192,
    edge: n("SEND_RH_MEDIA_EDGE", 1280, 64, 4096),
    avatarEdge: n("SEND_RH_MEDIA_AVATAR_EDGE", 400, 64, 1024),
    quality: n("SEND_RH_MEDIA_QUALITY", 85, 30, 95),
    perDay: n("SEND_RH_MEDIA_PER_DAY", 10),
    newPerDay: n("SEND_RH_MEDIA_NEW_ACCOUNT_DAY", 3),
    perAddressDay: n("SEND_RH_MEDIA_PER_ADDRESS_DAY", 20),
    globalDay: n("SEND_RH_MEDIA_GLOBAL_DAY", 200),
    rejectPauseMs: n("SEND_RH_MEDIA_REJECT_PAUSE_MINUTES", 60) * MIN,
    reviewMs: n("SEND_RH_MEDIA_REVIEW_DAYS", 7, 1) * DAY,
    cacheBytes: n("SEND_RH_MEDIA_CACHE_MB", 64) * 1024 * 1024,
    bytesPerMin: n("SEND_RH_MEDIA_BYTES_PER_MIN_MB", 64, 1) * 1024 * 1024,
    waiting: n("SEND_RH_MEDIA_WAITING_MAX", 5),
    storeBytes: n("SEND_RH_MEDIA_STORE_MB", 2048) * 1024 * 1024,
    pendingMs: n("SEND_RH_MEDIA_PENDING_MINUTES", 120, 1) * MIN,
    reviewers: env.SEND_RH_MEDIA_REVIEWERS === "moderators" ? "moderators" : "owner",
    timeoutMs: n("SEND_RH_MEDIA_WORK_MS", 20_000, 1000),
  };
}

/** The body as bytes: `image/png`, at most `max` (413 past it, before the rest is read). */
export async function readPicture(req, max) {
  const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "image/png") fail(415, "send the picture as image/png: the game's page converts PNG, JPEG, WebP and GIF pictures itself");
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > max) fail(413, `the picture is too large: at most ${Math.round(max / 1024 / 1024)} MB`);
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max) fail(413, `the picture is too large: at most ${Math.round(max / 1024 / 1024)} MB`);
    chunks.push(c);
  }
  if (!size) fail(400, "no picture was sent");
  return Buffer.concat(chunks);
}

// one picture at a time, in a worker thread; a short queue, then "busy"
let queue = Promise.resolve();
let waiting = 0;
const DESK = 6;
/** Is the picture desk's queue full? (asked before a body is read) */
export const deskBusy = () => waiting >= DESK;
const WORKER = new URL("./picture-worker.mjs", import.meta.url);
/** processPicture in a worker thread (memory- and time-limited), one at a time. */
export function processInWorker(buf, opts, { timeoutMs = 20_000 } = {}) {
  if (waiting >= DESK) return Promise.reject(new HttpError(503, "the picture desk is busy: try again in a moment"));
  waiting++;
  const job = queue.then(
    () =>
      new Promise((resolve, reject) => {
        let done = false;
        const w = new Worker(WORKER, { workerData: { buf, opts }, resourceLimits: { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 } });
        const end = (fn, v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          fn(v);
          w.terminate().catch(() => {});
        };
        const timer = setTimeout(() => end(reject, new HttpError(413, "that picture took too long to read: try a smaller one")), timeoutMs);
        w.once("message", (m) => (m?.ok ? end(resolve, { ...m, bytes: Buffer.from(m.bytes.buffer, m.bytes.byteOffset, m.bytes.byteLength) }) : end(reject, new HttpError(m?.status ?? 400, m?.message ?? "that picture could not be read"))));
        w.once("error", () => end(reject, new HttpError(413, "that picture is too much to read: try a smaller one")));
        w.once("exit", () => end(reject, new HttpError(500, "the picture could not be read")));
      }),
  );
  queue = job.catch(() => {});
  return job.finally(() => waiting--);
}

/**
 * @param o.db, o.chain, o.limit, o.clock
 * @param o.dir      where the files go (<dir>/media)
 * @param o.keys     the save's keyring
 * @param o.notify   (account, row) => void: the bell
 * @param o.canRead  (row, viewer) => Promise<bool>: content.canRead (a private space asked of the chain)
 * @param o.inline   decode in this thread (tests)
 */
export function createMedia({ db, chain, limit, dir, keys = memKeyring(db.file), notify = () => {}, canRead = async () => false, clock = now, limits = mediaLimits(), inline = false, refuseWallet = null }) {
  /** A wallet the game itself holds (refuseWallet: the practice chain's published test accounts on the public game). */
  const held = (w) => Boolean(refuseWallet && refuseWallet(w));
  const L = limits;
  const fileDir = path.join(dir, "media");
  const fileOf = (hash) => path.join(fileDir, `${lc(hash)}.bin`);
  const rowOf = db.prepare("SELECT * FROM media WHERE hash = ?");
  const q = {
    insert: db.prepare(
      "INSERT INTO media (hash, salt, fkey, digest, phash, author, use, type, width, height, bytes, status, created_at, reviewed_at, reviewed_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ),
    waitingOf: db.prepare("SELECT COUNT(*) AS n FROM media WHERE author = ? AND status = 'pending'"),
    usage: db.prepare("SELECT n FROM media_usage WHERE day = ? AND account = ?"),
    usageAll: db.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM media_usage WHERE day = ?"),
    bump: db.prepare("INSERT INTO media_usage (day, account, n) VALUES (?, ?, 1) ON CONFLICT(day, account) DO UPDATE SET n = n + 1"),
    stored: db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM media WHERE gone_at IS NULL"),
    byDigest: db.prepare("SELECT * FROM media WHERE digest = ?"),
    gone: db.prepare("UPDATE media SET salt = NULL, fkey = NULL, gone_at = ?, status = ?, reviewed_at = COALESCE(?, reviewed_at), reviewed_by = COALESCE(?, reviewed_by), reason = COALESCE(?, reason) WHERE hash = ?"),
    banned: db.prepare("SELECT phash FROM media WHERE status IN ('rejected', 'removed') AND phash IS NOT NULL"),
    lastTurnedDown: db.prepare("SELECT MAX(reviewed_at) AS t FROM media WHERE author = ? AND status IN ('rejected', 'removed')"),
  };
  const inflight = { all: 0, by: new Map() }; // uploads past their caps and not stored yet: every cap counts them
  const born = new Map(); // account -> its Send ID's creation (chain seconds), for the new-account cap
  const roles = new Map(); // session token -> { at, reviewer, moderator }
  let ownerAt = { t: -Infinity, v: null };
  const urlOf = (hash) => `/api/rh/media/${hash}${chain.net === "testnet" ? "?net=testnet" : ""}`;

  // --- who reviews ----------------------------------------------------------------------------------
  /** The diamond's owner, read again every OWNER_TTL (a claim of @send hands it over: the new owner reviews within seconds). */
  async function ownerWallet() {
    if (clock() - ownerAt.t > OWNER_TTL) ownerAt = { t: clock(), v: (await diamondOwner(chain)) ?? ownerAt.v };
    return ownerAt.v;
  }
  /**
   * What a session may do here: { reviewer, moderator }, kept a minute per session when it may do something and
   * OWNER_TTL when not (so a new owner or moderator isn't kept waiting). `local`: this machine's own page.
   */
  async function rolesOf(s, account, { local = false } = {}) {
    if (local) return { reviewer: true, moderator: true, by: "machine" };
    if (!s || s.stale) return { reviewer: false, moderator: false };
    const hit = roles.get(s.token);
    if (hit && clock() - hit.at < (hit.reviewer || hit.moderator ? MIN : OWNER_TTL) && hit.account === account) return hit;
    // never a wallet the game itself holds (the practice chain's published test keys): no role comes from those
    const wallets = new Set([...(s.wallet ? [lc(s.wallet)] : []), ...(account ? await walletsOf(chain, account).catch(() => []) : [])].filter((w) => !held(w)));
    const owner = await ownerWallet();
    const isOwner = !!owner && wallets.has(owner);
    let moderator = isOwner;
    for (const w of wallets) if (!moderator && (await isModerator(chain, w).catch(() => false))) moderator = true;
    const r = { at: clock(), account, reviewer: isOwner || (L.reviewers === "moderators" && moderator), moderator, by: isOwner ? "owner" : "moderator" };
    if (roles.size > 2000) roles.clear();
    roles.set(s.token, r);
    return r;
  }
  /** The Send IDs a new picture's review is told to: the owner's (and the moderators', when they review). */
  async function reviewerAccounts() {
    const out = new Set();
    const owner = await ownerWallet();
    if (owner && !held(owner)) {
      const id = await accountOf(chain, owner).catch(() => 0);
      if (id) out.add(id);
    }
    if (L.reviewers === "moderators") {
      for (const { address } of db.prepare("SELECT address FROM moderators LIMIT 50").all()) {
        if (held(address) || !(await isModerator(chain, address).catch(() => false))) continue;
        const id = await accountOf(chain, address).catch(() => 0);
        if (id) out.add(id);
      }
    }
    return [...out];
  }
  /** One bell row for each reviewer while pictures wait: never a second one before they read the first. */
  async function tellReviewers() {
    for (const id of await reviewerAccounts()) {
      if (db.prepare("SELECT 1 FROM notifications WHERE account = ? AND href = '/u/review' AND read_at IS NULL").get(id)) continue;
      notify(id, { kind: "alert", icon: "🖼️", text: "A picture is waiting for your review: open the picture desk at Frens Plaza.", href: "/u/review" });
    }
  }

  // --- the file: AES-256-GCM under its own key, the key wrapped by the keyring in the row ---------------
  /** Writes the picture; answers its key, wrapped (what the row keeps). The hash is the AAD: a file can't be swapped for another. */
  function writeFile(hash, bytes) {
    privateDir(fileDir);
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(hash));
    const ct = Buffer.concat([c.update(bytes), c.final()]);
    writeDurable(fileOf(hash), Buffer.concat([iv, c.getAuthTag(), ct]));
    const wrapped = keys.seal(key.toString("hex"));
    key.fill(0);
    return wrapped;
  }
  /** The picture's bytes (read asynchronously), or null when the file or its key is gone or doesn't open. */
  async function readFile(row) {
    const hit = cache.get(row.hash);
    if (hit) {
      cache.delete(row.hash); // most recent last
      cache.set(row.hash, hit);
      return hit;
    }
    const hex = row.fkey ? keys.open(row.fkey) : null;
    if (!hex) return null;
    let data;
    try {
      data = await readFileAsync(fileOf(row.hash));
    } catch {
      return null;
    }
    let bytes;
    try {
      const d = createDecipheriv("aes-256-gcm", Buffer.from(hex, "hex"), data.subarray(0, 12));
      d.setAuthTag(data.subarray(12, 28));
      d.setAAD(Buffer.from(row.hash));
      bytes = Buffer.concat([d.update(data.subarray(28)), d.final()]);
    } catch {
      return null;
    }
    if (rowOf.get(row.hash)?.gone_at) return null; // taken down while it was being read
    remember(row.hash, bytes);
    return bytes;
  }
  // recent pictures, decrypted (an LRU by bytes): what a busy wall asks for again and again
  const cache = new Map(); // hash -> Buffer
  let cached = 0;
  function remember(hash, bytes) {
    if (bytes.length > L.cacheBytes / 4) return;
    cache.set(hash, bytes);
    cached += bytes.length;
    for (const [h, b] of cache) {
      if (cached <= L.cacheBytes) break;
      cache.delete(h);
      cached -= b.length;
    }
  }
  function forget(hash) {
    const b = cache.get(hash);
    if (b) (cache.delete(hash), (cached -= b.length));
  }
  const dropFile = (hash) => (forget(hash), rmSync(fileOf(hash), { force: true }));
  /** The picture leaves for good: its file, key and salt go, the row stays as a tombstone with why. */
  function end(row, status, { by = null, reason = null } = {}) {
    dropFile(row.hash);
    q.gone.run(clock(), status, by ? clock() : null, by, reason, row.hash);
  }

  // --- uploads --------------------------------------------------------------------------------------
  /** Stores a picture for `account` (`role` from rolesOf: a reviewer's own needs no review). `body`: the bytes, or a function reading them. */
  /** Is this Send ID less than a day old (chain time)? Asked once per account and kept. */
  async function isNew(account) {
    let at = born.get(account);
    if (at === undefined) {
      at = await accountCreatedAt(chain, account).catch(() => null);
      if (at !== null) {
        if (born.size > 5000) born.clear();
        born.set(account, at);
      }
    }
    if (!at) return false;
    const t = await chain.now().catch(() => clock() / 1000);
    return (Number(t) - at) * 1000 < NEW_ACCOUNT_MS;
  }
  async function put(account, body, { use, role = {}, ip = null } = {}) {
    if (!L.on) fail(403, "picture uploads are switched off on this game server");
    if (!USES.includes(use)) fail(400, `use must be ${USES.join(" or ")}`);
    if (!inline && deskBusy()) fail(503, "the picture desk is busy: try again in a moment");
    if (!limit(`media:${account}`, 6, 10 * MIN)) fail(429, "slow down: at most 6 pictures in 10 minutes");
    if (!role.reviewer) {
      if (ip && !limit(`mediaip:${ip}`, L.perAddressDay, DAY)) fail(429, `this network has sent ${L.perAddressDay} pictures today, the most for one connection: more tomorrow`);
      const last = q.lastTurnedDown.get(account).t;
      if (last && clock() - last < L.rejectPauseMs) fail(429, `your last picture was turned down: you can upload again in ${Math.ceil((L.rejectPauseMs - (clock() - last)) / MIN)} minutes`);
    }
    const perDay = !role.reviewer && (await isNew(account)) ? Math.min(L.perDay, L.newPerDay) : L.perDay;
    // from here to the reservation nothing waits: the caps and the slot are one step, so parallel uploads can't overshoot
    const day = utcDay(clock());
    const going = inflight.by.get(account) ?? 0;
    if ((q.usage.get(day, account)?.n ?? 0) + going >= perDay) fail(429, `that's ${perDay} pictures today, the most for ${perDay < L.perDay ? "a Send ID less than a day old" : "one Send ID"}: more tomorrow (00:00 UTC)`);
    if (q.usageAll.get(day).n + inflight.all >= L.globalDay) fail(429, "the town's picture desk is full for today: try again tomorrow (00:00 UTC)");
    if (!role.reviewer && q.waitingOf.get(account).n + going >= L.waiting) fail(429, `${L.waiting} of your pictures are already waiting for review: wait for those first`);
    if (q.stored.get().n >= L.storeBytes) fail(503, "the picture store is full: the owner has to make room first");
    inflight.all++;
    inflight.by.set(account, going + 1);
    try {
      return await store(account, typeof body === "function" ? await body() : body, { use, role, day }); // the body is read only now
    } finally {
      inflight.all--;
      const left = (inflight.by.get(account) ?? 1) - 1;
      if (left > 0) inflight.by.set(account, left);
      else inflight.by.delete(account);
    }
  }
  async function store(account, buf, { use, role, day }) {
    const opts = { use, maxPixels: L.maxPixels, maxEdge: L.maxEdge, edge: L.edge, avatarEdge: L.avatarEdge, quality: L.quality };
    let out;
    if (inline) {
      try {
        out = processPicture(buf, opts);
      } catch (e) {
        if (e instanceof PictureError) fail(e.status, e.message);
        throw e;
      }
    } else out = await processInWorker(buf, opts, { timeoutMs: L.timeoutMs });
    if (sniff(out.bytes) !== out.type) fail(500, "the picture could not be encoded");
    const digest = keys.bidx(`media:${out.digest}`);
    const same = q.byDigest.all(digest);
    const refused = () => fail(403, "that picture was turned down before, so it can't be uploaded again");
    if (same.some((r) => r.status === "rejected" || r.status === "removed")) refused();
    // a near copy (a value nudged, a little noise, re-encoded) of a turned-down picture: the perceptual hash knows it
    if (out.phash) for (const r of q.banned.all()) {
      const p = keys.open(r.phash);
      if (p && hammingHex(p, out.phash) <= PHASH_NEAR) refused();
    }
    // the same picture again from the same uploader, for the same use, still live: that one (no second copy)
    const mine = same.find((r) => r.author === account && r.use === use && !r.gone_at && (r.status === "pending" || r.status === "approved") && !r.confirmed_at);
    if (mine) return answer(mine);
    const salt = "0x" + randomBytes(32).toString("hex");
    const hash = keccak256(Buffer.concat([Buffer.from(salt.slice(2), "hex"), out.bytes])).toLowerCase();
    const status = role.reviewer ? "approved" : "pending";
    const fkey = writeFile(hash, out.bytes);
    try {
      q.insert.run(hash, keys.seal(salt), fkey, digest, out.phash ? keys.seal(out.phash) : null, account, use, out.type, out.width, out.height, out.bytes.length, status, clock(), role.reviewer ? clock() : null, role.reviewer ? `${role.by ?? "owner"} (own)` : null);
    } catch (e) {
      dropFile(hash);
      throw e;
    }
    q.bump.run(day, account);
    if (status === "pending") tellReviewers().catch(() => {});
    return answer(rowOf.get(hash));
  }
  const answer = (row) => ({ hash: row.hash, status: row.status, use: row.use, type: row.type, width: row.width, height: row.height, bytes: row.bytes, pendingFor: L.pendingMs, review: row.status === "pending" });

  // --- reads ----------------------------------------------------------------------------------------
  /** May `viewer` load the file? { ok, own } (`role` from rolesOf). */
  async function visible(row, viewer, role = {}) {
    if (!row || row.gone_at) return { ok: false };
    if (viewer && row.author === viewer) return { ok: true, own: true };
    if (role.reviewer && (row.status === "pending" || row.status === "approved")) return { ok: true, own: true };
    if (row.status !== "approved" || !row.confirmed_at) return { ok: false };
    if (!row.private) return { ok: true };
    return { ok: await canRead({ author: row.author, confirmed_at: row.confirmed_at, hold: 0, private: 1, space: row.space }, viewer) };
  }
  /** What a picture is to this viewer (null: nothing to say, the same as one never uploaded). */
  async function view(row, viewer, role = {}) {
    if (!row) return null;
    const base = { hash: row.hash, use: row.use, author: row.author, width: row.width, height: row.height };
    const mine = viewer && row.author === viewer;
    if (mine || role.reviewer) {
      const v = await visible(row, viewer, role);
      return {
        ...base,
        status: row.status,
        type: row.type,
        bytes: row.bytes,
        mine: !!mine,
        confirmed: !!row.confirmed_at,
        ref: row.ref ?? null,
        ...(row.reason ? { reason: MEDIA_REASONS[row.reason] ?? "another reason" } : {}),
        ...(v.ok ? { url: urlOf(row.hash) } : {}),
      };
    }
    if (!row.confirmed_at) return null; // an upload nobody posted yet is its uploader's alone
    if (row.private && !(await canRead({ author: row.author, confirmed_at: row.confirmed_at, hold: 0, private: 1, space: row.space }, viewer))) return null;
    if (row.status === "approved" && !row.gone_at) return { ...base, status: "approved", type: row.type, url: urlOf(row.hash) };
    if (row.status === "pending") return { ...base, status: "pending" };
    return { hash: row.hash, use: row.use, author: row.author, status: row.status === "deleted" ? "deleted" : "removed" };
  }
  async function info(hashes, viewer, role) {
    const list = [...new Set(String(hashes ?? "").split(",").map(lc).filter(Boolean))];
    if (list.length > 100) fail(400, "at most 100 hashes at once");
    const items = {};
    for (const h of list) {
      if (!isHex32(h)) fail(400, "a picture's hash is 32 bytes of hex");
      items[h] = await view(rowOf.get(h), viewer, role);
    }
    return { items };
  }
  /**
   * The file for one viewer: { type, bytes, etag, own }, or { notModified } when `ifNoneMatch` is its ETag (answered
   * from the row: nothing read or decrypted), or a 404. `budget(bytes)` false (the address's bytes a minute) is a 429.
   */
  async function file(hash, viewer, role, { ifNoneMatch = null, budget = () => true } = {}) {
    if (!isHex32(hash)) fail(400, "a picture's hash is 32 bytes of hex");
    const row = rowOf.get(lc(hash));
    const v = await visible(row, viewer, role);
    if (!v.ok) fail(404, "no such picture");
    const etag = `"${row.hash.slice(2, 34)}"`;
    const own = !!v.own || !!row.private;
    if (!own && ifNoneMatch === etag) return { notModified: true, type: row.type, etag, own };
    if (!budget(row.bytes)) fail(429, "slow down: too many pictures from here this minute");
    const bytes = await readFile(row);
    if (!bytes) fail(404, "no such picture");
    return { type: row.type, bytes, etag, own };
  }

  // --- the owner's desk -----------------------------------------------------------------------------
  function queue_() {
    const items = db
      .prepare("SELECT * FROM media WHERE status = 'pending' AND gone_at IS NULL ORDER BY confirmed_at IS NULL, created_at DESC LIMIT 100")
      .all()
      .map((r) => ({ hash: r.hash, author: r.author, use: r.use, type: r.type, width: r.width, height: r.height, bytes: r.bytes, createdAt: r.created_at, confirmed: !!r.confirmed_at, ref: r.ref ?? null, private: !!r.private, url: urlOf(r.hash) }));
    const day = utcDay(clock());
    const decided = db.prepare("SELECT status, COUNT(*) AS n FROM media WHERE reviewed_at >= ? GROUP BY status").all(Date.parse(`${day}T00:00:00Z`));
    return {
      reviewer: true,
      items,
      waiting: db.prepare("SELECT COUNT(*) AS n FROM media WHERE status = 'pending' AND gone_at IS NULL").get().n,
      today: { uploads: q.usageAll.get(day).n, max: L.globalDay, ...Object.fromEntries(decided.map((d) => [d.status, d.n])) },
      limits: { perDay: L.perDay, globalDay: L.globalDay, waiting: L.waiting, edge: L.edge, avatarEdge: L.avatarEdge, maxBytes: L.maxBytes, maxPixels: L.maxPixels, reviewers: L.reviewers, on: L.on },
    };
  }
  /** A reviewer's decision on a waiting picture. */
  function decide(hash, decision, reason, role) {
    if (!role?.reviewer) fail(403, "only the owner reviews pictures");
    if (!isHex32(hash)) fail(400, "a picture's hash is 32 bytes of hex");
    const row = rowOf.get(lc(hash));
    if (!row) fail(404, "no such picture");
    if (row.status !== "pending" || row.gone_at) fail(409, `that picture is ${row.status} already`);
    if (decision === "approve") {
      db.prepare("UPDATE media SET status = 'approved', reviewed_at = ?, reviewed_by = ? WHERE hash = ? AND status = 'pending'").run(clock(), role.by ?? "owner", row.hash);
      notify(row.author, { kind: "alert", icon: "🖼️", text: row.use === "avatar" ? "Your profile picture was approved: everyone sees it now." : "Your picture was approved: everyone who can read your post sees it now.", href: row.ref?.startsWith("post:") ? `/p/${row.ref.slice(5)}` : null });
      return { ok: true, status: "approved" };
    }
    if (decision !== "reject") fail(400, "decision must be approve or reject");
    const code = Number(reason ?? 6);
    if (!MEDIA_REASONS[code]) fail(400, "reason must be one of the takedown codes (1 to 6)");
    end(row, "rejected", { by: role.by ?? "owner", reason: code });
    notify(row.author, { kind: "alert", icon: "🧹", text: `Your ${row.use === "avatar" ? "profile picture" : "picture"} wasn't approved (${MEDIA_REASONS[code]}), so nobody else will see it. It has been deleted.` });
    return { ok: true, status: "rejected" };
  }
  /** Deletes a picture: its uploader (theirs), or a moderator, the owner or this machine (a takedown). */
  async function remove(hash, account, role = {}) {
    if (!isHex32(hash)) fail(400, "a picture's hash is 32 bytes of hex");
    const row = rowOf.get(lc(hash));
    const own = row && row.author === account;
    if (!row || (!own && !role.moderator && !role.reviewer)) fail(404, "no such picture");
    if (row.gone_at) return { ok: true, already: true };
    if (own) {
      // never posted: gone outright (nothing on-chain names it); posted: a tombstone
      if (!row.confirmed_at) {
        dropFile(row.hash);
        db.prepare("DELETE FROM media WHERE hash = ? AND confirmed_at IS NULL").run(row.hash);
      } else end(row, "deleted", { by: "author" });
      return { ok: true, by: "author" };
    }
    end(row, "removed", { by: role.by ?? "moderator", reason: 6 });
    notify(row.author, { kind: "alert", icon: "🧹", text: `A moderator took down your ${row.use === "avatar" ? "profile picture" : "picture"}.` });
    return { ok: true, by: role.by ?? "moderator" };
  }

  // --- the chain ------------------------------------------------------------------------------------
  /** The indexer's handler: an uploader's own item carries a picture (confirmed), or ends it. */
  async function onLog(log, ev, ctx) {
    if (!ev) return;
    const drop = MEDIA_DROP[ev.name]?.(ev);
    if (drop) {
      const author = Number(drop.author ?? 0) || db.prepare("SELECT author FROM refs WHERE ref = ?").get(drop.ref)?.author;
      for (const row of db.prepare("SELECT * FROM media WHERE ref = ? AND author = ? AND gone_at IS NULL").all(drop.ref, Number(author ?? 0))) end(row, drop.by === "moderator" ? "removed" : "deleted", { by: drop.by });
      return;
    }
    const known = MEDIA_EVENTS[ev.name];
    if (!known) return;
    const hash = lc(known.media(ev) ?? ZERO32);
    const author = Number(known.author(ev) ?? 0);
    if (!author) return;
    const ref = known.ref(ev);
    if (isHex32(hash) && hash !== ZERO32) {
      const row = rowOf.get(hash);
      if (row && !row.confirmed_at && !row.gone_at && row.author === author && row.use === known.use) {
        db.prepare("UPDATE media SET confirmed_at = ?, ref = ?, space = ?, private = ?, block = ?, tx = ? WHERE hash = ? AND confirmed_at IS NULL").run(
          ctx?.time ? ctx.time * 1000 : clock(),
          ref,
          known.space ? BigInt(known.space(ev) ?? 0).toString() : "0",
          known.private?.(ev) ? 1 : 0,
          Number(BigInt(log.blockNumber)),
          log.transactionHash,
          hash,
        );
      }
    }
    // a profile picture changed or cleared: the one it replaces goes (only one set in an earlier block: a re-read of old logs
    // never takes down the picture a later event put there)
    if (known.replaces) {
      const block = Number(BigInt(log.blockNumber));
      for (const old of db.prepare("SELECT * FROM media WHERE ref = ? AND author = ? AND hash != ? AND gone_at IS NULL AND block < ?").all(ref, author, hash, block)) end(old, "deleted", { by: "author" });
    }
  }

  /**
   * Deletes pictures nobody posted within the pending window (refused ones stay as tombstones), and takes off posted
   * ones nobody reviewed within the review window ("expired": not refused, so they may be uploaded again).
   */
  function prune() {
    let n = 0;
    for (const row of db.prepare("SELECT hash FROM media WHERE confirmed_at IS NULL AND gone_at IS NULL AND created_at < ?").all(clock() - L.pendingMs)) {
      dropFile(row.hash);
      n += Number(db.prepare("DELETE FROM media WHERE hash = ? AND confirmed_at IS NULL").run(row.hash).changes);
    }
    for (const row of db.prepare("SELECT * FROM media WHERE status = 'pending' AND gone_at IS NULL AND created_at < ?").all(clock() - L.reviewMs)) {
      end(row, "expired", { by: "time" });
      notify(row.author, { kind: "alert", icon: "🖼️", text: `Nobody reviewed your ${row.use === "avatar" ? "profile picture" : "picture"} in ${Math.round(L.reviewMs / DAY)} days, so it was taken off. You can upload it again.` });
      n++;
    }
    // files no row names, or whose row has no key (a crash between the file and its row): never served, so deleted
    if (existsSync(fileDir))
      for (const f of readdirSync(fileDir)) {
        const hash = f.replace(/\.(bin|json)$/, "");
        if (hash === f) continue;
        const row = rowOf.get(hash);
        if (!row || !row.fkey || f.endsWith(".json")) rmSync(path.join(fileDir, f), { force: true });
      }
    db.prepare("DELETE FROM media_usage WHERE day < ?").run(utcDay(clock() - 3 * 86_400_000));
    return n;
  }

  return { put, info, file, queue: queue_, decide, remove, onLog, prune, rolesOf, limits: L, fileOf, cacheSize: () => ({ pictures: cache.size, bytes: cached }) };
}

/** The headers a picture is served with (and only it: no other answer of the server's gets them). */
export function pictureHeaders(f) {
  return {
    "content-type": f.type,
    "content-length": String(f.bytes?.length ?? 0),
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "content-disposition": `inline; filename="picture${f.type === "image/png" ? ".png" : ".jpg"}"`,
    "cross-origin-resource-policy": "same-origin",
    "referrer-policy": "no-referrer",
    "cache-control": f.own ? "private, no-store" : "private, no-cache",
    etag: f.etag,
  };
}
