/**
 * SendRH server: the content store. Words never go on-chain: a post, comment,
 * bio, call note or proposal is keccak256(salt || utf8(text)) there, and the
 * words live here, keyed by that hash.
 *
 *   POST /api/rh/content {text, kind, space}  ->  {hash, salt, bytes}
 *     The client then sends the on-chain action with `hash`. The indexer sees the
 *     hash in the SendRH event of that action (glue CONTENT_EVENTS), sent by the
 *     words' own author, and marks the words confirmed, with the item they became
 *     (`ref`: post:7, proposal:2...). Later events about that item (a delete, a
 *     takedown, a draft opening) act on that ref and author only: another account's
 *     item carrying the same hash never confirms, opens or drops these words.
 *     Words that never reach the chain within PENDING_TTL are pruned.
 *   GET /api/rh/content/:hash, GET /api/rh/content?hashes=a,b
 *     A founder's invite post (an ANNOUNCE post with the template hash) has no
 *     words here: the answer is the site's sentence, rendered from the community
 *     token's symbol ({ template: "cinvite", community, inviteKind }: the page
 *     checks the template hash itself).
 *     Confirmed words to anyone, except a private space's (a squad wall, a
 *     community's holders-only wall): those only to the author and to accounts
 *     the chain says may post there (rhSpaceCanPost). Words the viewer may not
 *     read are 404, never 403, so the answer does not confirm they exist
 *     (inventory-social.md 0.6). Unconfirmed words only to their author.
 *   DELETE /api/rh/content/:hash
 *     A moderator (on-chain role) truly deletes the words; the author may delete
 *     their own, except a Send Call's note (W5: calls are permanent). The hash of
 *     confirmed words stays as a tombstone so the same words cannot be stored
 *     again; words that never reached the chain are deleted outright. The on-chain
 *     hide flag is separate.
 *
 * Limits are the site's (inventory-social.md 0.7 and per feature), counted as the
 * site counts them: UTF-16 code units after trim, except Sent It comments, which
 * count code points (S:18165).
 *
 * At rest (game/PRIVACY.md) the words and their salt are encrypted under the save's
 * keyring; only the hash, which is on-chain anyway, stays in the clear. Words can't
 * carry an IP address: they are shown to everyone, and the game shows nobody's.
 */
import { randomBytes } from "node:crypto";
import { keccak256 } from "ethers";
import { CONTENT_EVENTS, RELEASE, REMEMBER, accountOf, invitePostOf, inviteText, spaceCanPost, spaceCanRead, spaceIsPrivate, tokenSymbol } from "./glue.mjs";
import { memKeyring } from "./keyring.mjs";
import { ipIn } from "./privacy.mjs";
import { DAY, HOUR, MIN, fail, isHex32, lc, now } from "./util.mjs";

/** Words whose hash is not seen on-chain within this long are pruned. */
export const PENDING_TTL = Number(process.env.SEND_RH_PENDING_MINUTES ?? 120) * MIN;
/** Unconfirmed words an account may hold at once (the store is not a pastebin). */
export const PENDING_MAX = 40;
/** How long an answer of rhSpaceCanRead (may this account read that private space?) is reused. */
export const READ_CACHE_MS = 15_000;
const ZERO32 = "0x" + "0".repeat(64);

/**
 * Per kind: [min, max] characters, how they are counted, the store's own rate
 * bucket (twice the site's on-chain action limit, so a draft that never got sent
 * does not lock anyone out), and what the site's rule is.
 */
export const KINDS = {
  post: { len: [1, 500], unit: "utf16", rate: ["post", 24, 10 * MIN], spaces: true }, // W2 (17692), K6 (20005), Q3 (19532); 12 per 10 min
  comment: { len: [1, 300], unit: "utf16", rate: ["cmt", 50, 10 * MIN], spaces: true }, // W8 (17815); 25 per 10 min
  hopcomment: { len: [1, 300], unit: "codepoints", rate: ["cmt", 50, 10 * MIN], spaces: true }, // C10 (18165): never half an emoji
  callnote: { len: [1, 280], unit: "utf16", rate: ["call", 20, 10 * MIN], permanent: true, spaces: true }, // C1 (17997); 10 per 10 min
  bio: { len: [1, 200], unit: "utf16", rate: ["profile", 40, HOUR] }, // D1 (17423): bio slice(0, 200)
  avatar: { len: [1, 8], unit: "utf16", rate: ["profile", 40, HOUR] }, // D1: the avatar emoji, slice(0, 8)
  twitter: { len: [1, 30], unit: "utf16", rate: ["profile", 40, HOUR], handle: "x" }, // D1 (17423-17430)
  instagram: { len: [1, 30], unit: "utf16", rate: ["profile", 40, HOUR], handle: "instagram" },
  squadbio: { len: [1, 280], unit: "utf16", rate: ["profile", 40, HOUR] }, // Q1: SQUAD_BIO_MAX 280
  reason: { len: [1, 200], unit: "utf16", rate: ["reason", 60, HOUR] }, // B9/M2: a moderator's reason (the site's flagUser reason, slice(0, 200))
  proposal: { title: [4, 120], body: [0, 2000], unit: "utf16", rate: ["proposal", 10, DAY], spaces: true }, // P1 (20042-20044): 5 drafts a day
};

const count = (s, unit) => (unit === "codepoints" ? [...s].length : s.length);

/** keccak256(salt || utf8(text)): what goes on-chain. */
export function contentHash(salt, text) {
  return keccak256(Buffer.concat([Buffer.from(salt.slice(2), "hex"), Buffer.from(text, "utf8")])).toLowerCase();
}

/** A space id as a decimal string (0 is the main Send Wall); hex or decimal in. */
export function normSpace(space) {
  if (space === undefined || space === null || space === "") return "0";
  let v;
  try {
    v = BigInt(String(space));
  } catch {
    fail(400, "space must be a space id");
  }
  if (v < 0n || v >= 1n << 256n) fail(400, "space must be a space id");
  return v.toString();
}

/**
 * D1 (S:17423-17430): an X or Instagram handle, cleaned from "@name" or a profile URL, then
 * /^[A-Za-z0-9_.]{1,30}$/ or refused.
 */
export function socialHandle(s, kind) {
  let h = String(s).trim();
  const url = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com|instagram\.com)\/@?([^/?#\s]+)/i.exec(h);
  if (url) h = url[1];
  h = h.replace(/^@/, "");
  if (!/^[A-Za-z0-9_.]{1,30}$/.test(h)) fail(400, `that is not ${kind === "twitter" ? "an X" : "an Instagram"} handle: letters, numbers, _ and . only, at most 30`);
  return h;
}

/** Checks the words of one item against its kind; answers the exact text to hash. */
export function wordsFor(kind, b) {
  const k = KINDS[kind];
  if (!k) fail(400, `kind must be one of ${Object.keys(KINDS).join(", ")}`);
  const clean = (v) => {
    const s = String(v ?? "").trim();
    if (!s.isWellFormed()) fail(400, "the text has a broken character in it");
    if (/\u0000/.test(s)) fail(400, "the text has a NUL in it");
    if (ipIn(s)) fail(400, "words can't carry an IP address: take it out and try again");
    return s;
  };
  const within = (s, [min, max], what) => {
    const n = count(s, k.unit);
    if (n < min) fail(400, min <= 1 ? `write something first` : `${what} needs at least ${min} characters`);
    if (n > max) fail(400, `${what} is ${n} characters; the most is ${max}`, { max, length: n });
  };
  if (kind === "proposal") {
    const title = clean(b.title);
    const body = clean(b.body);
    within(title, k.title, "the title");
    within(body, k.body, "the body");
    return JSON.stringify({ title, body });
  }
  let text = clean(b.text);
  if (k.handle) text = socialHandle(text, kind);
  within(text, k.len, `a ${kind}`);
  return text;
}

/**
 * @param o.db, o.chain, o.limit, o.clock
 * @param o.notify   (account, row) => void: the bell (a moderator's removal tells the author)
 * @param o.keys     the save's keyring (the words and salts are encrypted under it)
 */
export function createContent({ db, chain, limit, notify = () => {}, keys = memKeyring(db.file), clock = now }) {
  const rowOf = db.prepare("SELECT * FROM content WHERE hash = ?");
  /** A row with its words and salt opened (null where no key opens them). */
  const opened = (row) => row && { ...row, text: row.text === null ? null : keys.open(row.text), salt: row.salt === null ? null : keys.open(row.salt) };
  const q = {
    get: { get: (hash) => opened(rowOf.get(hash)) },
    insert: db.prepare("INSERT INTO content (hash, salt, text, kind, space, author, bytes, created_at, private) VALUES (?,?,?,?,?,?,?,?,?)"),
    pendingOf: db.prepare("SELECT COUNT(*) AS n FROM content WHERE author = ? AND confirmed_at IS NULL AND deleted_at IS NULL"),
    byRef: db.prepare("SELECT * FROM content WHERE ref = ? AND author = ?"),
  };
  // words confirmed before rows kept their ref: the ref their own author's event left (never another account's copy)
  db.prepare(
    "UPDATE content SET ref = (SELECT r.ref FROM refs r WHERE r.hash = content.hash AND r.author = content.author ORDER BY r.ref LIMIT 1) WHERE ref IS NULL AND confirmed_at IS NOT NULL",
  ).run();
  const readable = new Map(); // `${space}:${account}` -> { at, ok }: rhSpaceCanRead, asked at most every READ_CACHE_MS

  /** Stores words for `account`; answers what to put on-chain. */
  async function put(account, b) {
    const kind = String(b.kind ?? "");
    const text = wordsFor(kind, b);
    const k = KINDS[kind];
    const space = normSpace(b.space);
    if (space !== "0" && !k.spaces) fail(400, `a ${kind} has no space`);
    const [bucket, max, windowMs] = k.rate;
    if (!limit(`content:${bucket}:${account}`, max, windowMs)) fail(429, "slow down: you are writing faster than the site allows");
    if (q.pendingOf.get(account).n >= PENDING_MAX) fail(429, "you have too many words waiting to go on-chain: send or wait for them first");
    let priv = 0;
    if (space !== "0") {
      priv = (await spaceIsPrivate(chain, space)) ? 1 : 0;
      // a private space only takes words from accounts the chain lets post there (404: no hint that it exists)
      if (priv && !(await spaceCanPost(chain, space, account))) fail(404, "no such space");
    }
    let salt = b.salt;
    if (salt !== undefined && !isHex32(salt)) fail(400, "salt must be 32 bytes of hex");
    salt = lc(salt ?? "0x" + randomBytes(32).toString("hex"));
    const hash = contentHash(salt, text);
    if (b.hash !== undefined && lc(b.hash) !== hash) fail(400, "that hash is not keccak256(salt || text)", { hash });
    if (rowOf.get(hash)) fail(409, "those words are already stored");
    const bytes = Buffer.byteLength(text, "utf8");
    q.insert.run(hash, keys.seal(salt), keys.seal(text), kind, space, account, bytes, clock(), priv);
    return { hash, salt, bytes, kind, space, private: !!priv, pendingFor: PENDING_TTL };
  }

  /** May `viewer` (a Send ID, 0 signed out) read this row? */
  async function canRead(row, viewer) {
    if (viewer && row.author === viewer) return true;
    if (!row.confirmed_at || row.hold) return false;
    if (!row.private) return true;
    if (!viewer) return false;
    // the chain decides: a verified member who still passes the gate (rhSpaceCanRead), asked again after a few seconds
    const key = `${row.space}:${viewer}`;
    const hit = readable.get(key);
    if (hit && clock() - hit.at < READ_CACHE_MS) return hit.ok;
    const ok = await spaceCanRead(chain, row.space, viewer).catch(() => null);
    if (ok === null) return false; // the chain did not answer: not cached
    if (readable.size > 5000) readable.clear();
    readable.set(key, { at: clock(), ok });
    return ok;
  }

  const view = (row) =>
    row.deleted_at
      ? { hash: row.hash, deleted: true, deletedAt: row.deleted_at, by: row.deleted_by }
      : {
          hash: row.hash,
          salt: row.salt,
          kind: row.kind,
          space: row.space,
          private: !!row.private,
          ...(row.hold ? { held: true } : {}),
          author: row.author,
          ...(row.kind === "proposal" && row.text !== null ? JSON.parse(row.text) : {}),
          text: row.text,
          bytes: row.bytes,
          createdAt: row.created_at,
          confirmed: row.confirmed_at ? { at: row.confirmed_at, block: row.block, tx: row.tx, event: row.event, ref: row.ref ?? null } : null,
        };

  /** A founder's invite post: the site's sentence for its community and kind (null when the hash is none). */
  async function invite(hash) {
    const p = db.prepare("SELECT * FROM invite_posts WHERE hash = ?").get(hash);
    if (!p) return null;
    let c = db.prepare("SELECT * FROM communities WHERE cid = ?").get(p.community);
    if (c?.token && !c.symbol) {
      const symbol = await tokenSymbol(chain, c.token);
      if (symbol) db.prepare("UPDATE communities SET symbol = ? WHERE cid = ?").run(symbol.slice(0, 32), p.community), (c = { ...c, symbol });
    }
    return {
      hash,
      kind: "invite",
      template: "cinvite",
      community: p.community,
      inviteKind: p.kind,
      space: p.space ?? "0",
      private: false,
      author: p.founder,
      text: inviteText(p.kind, c?.symbol),
      bytes: 0,
      createdAt: p.at,
      confirmed: { at: p.at, block: p.block, tx: p.tx, event: "RhPostCreated", ref: `post:${p.post}` },
    };
  }

  async function get(hash, viewer) {
    if (!isHex32(hash)) fail(400, "a content hash is 32 bytes of hex");
    const row = q.get.get(lc(hash));
    if (!row) {
      const inv = await invite(lc(hash));
      if (inv) return inv;
    }
    if (!row || !(await canRead(row, viewer))) fail(404, "no such words");
    return view(row);
  }

  async function getMany(hashes, viewer) {
    const list = [...new Set(String(hashes ?? "").split(",").map(lc).filter(Boolean))];
    if (list.length > 100) fail(400, "at most 100 hashes at once");
    const items = {};
    for (const h of list) {
      if (!isHex32(h)) fail(400, "a content hash is 32 bytes of hex");
      const row = q.get.get(h);
      items[h] = row ? ((await canRead(row, viewer)) ? view(row) : null) : await invite(h);
    }
    return { items };
  }

  /** Deletes words: `by` is "moderator" or "author". */
  async function remove(hash, account, { moderator }) {
    if (!isHex32(hash)) fail(400, "a content hash is 32 bytes of hex");
    const row = q.get.get(lc(hash));
    if (!row || (!moderator && row.author !== account) || !(moderator || (await canRead(row, account)))) fail(404, "no such words");
    if (row.deleted_at) return { ok: true, already: true };
    if (!moderator && KINDS[row.kind]?.permanent && row.confirmed_at) fail(403, "a Send Call's note is permanent");
    const by = moderator && row.author !== account ? "moderator" : "author";
    // words that never reached the chain go outright (no tombstone: nothing on-chain names them)
    if (!row.confirmed_at) db.prepare("DELETE FROM content WHERE hash = ? AND confirmed_at IS NULL").run(row.hash);
    else db.prepare("UPDATE content SET salt = NULL, text = NULL, deleted_at = ?, deleted_by = ? WHERE hash = ?").run(clock(), by, row.hash);
    if (by === "moderator") notify(row.author, { kind: "alert", icon: "🧹", text: `A moderator removed your ${row.kind === "comment" || row.kind === "hopcomment" ? "comment" : row.kind === "callnote" ? "call note" : row.kind}.` });
    return { ok: true, by };
  }

  /** Words a quote in the bell may show: public and confirmed only, and only as their own author's (`author`, when given). */
  function quote(hash, codepoints = 60, author) {
    if (!isHex32(hash)) return null;
    const row = q.get.get(lc(hash));
    if (!row || row.text === null || row.deleted_at || row.private || row.hold || !row.confirmed_at || row.kind === "proposal") return null;
    if (author !== undefined && author !== null && Number(author) !== row.author) return null; // someone else's words under another account's hash
    const cps = [...row.text];
    return cps.length > codepoints ? cps.slice(0, codepoints).join("") + "…" : row.text;
  }

  const refOf = (ref) => db.prepare("SELECT * FROM refs WHERE ref = ?").get(ref) ?? null;
  const n0 = (v) => (v === undefined || v === null ? null : Number(v));
  const s0 = (v) => (v === undefined || v === null ? "0" : BigInt(v).toString());
  const h0 = (v) => (v === undefined || v === null ? null : lc(v));

  /**
   * The indexer's handler. First what later events will need (refs, members), then
   * what opens or drops held words, then confirmations. Only an event the glue knows
   * (CONTENT_EVENTS) confirms words: it must carry them as its own hash, be the
   * uploader's own (its author is the row's author), declare their length when it
   * declares one, and its space and privacy win over the declared ones. The row
   * keeps the event's ref, which is all a later release acts on.
   */
  async function onLog(log, ev, ctx) {
    for (const r of (ev && REMEMBER[ev.name]?.(ev)) ?? []) {
      if (r.ref) {
        db.prepare("INSERT INTO refs (ref, author, space, hash) VALUES (?,?,?,?) ON CONFLICT(ref) DO UPDATE SET author = excluded.author, space = excluded.space, hash = excluded.hash").run(
          r.ref,
          n0(r.author),
          s0(r.space),
          h0(r.hash),
        );
      } else if (r.community !== undefined) {
        if (r.token) db.prepare("INSERT INTO communities (cid, token) VALUES (?, ?) ON CONFLICT(cid) DO UPDATE SET token = excluded.token").run(BigInt(r.community).toString(), lc(r.token));
      } else if (r.join) db.prepare("INSERT OR IGNORE INTO members (grp, account) VALUES (?, ?)").run(r.join, Number(r.account));
      else if (r.leave) db.prepare("DELETE FROM members WHERE grp = ? AND account = ?").run(r.leave, Number(r.account));
    }
    const rel = ev && RELEASE[ev.name]?.(ev);
    if (rel) release(rel);
    // a founder's invite post: no words to confirm, the sentence is rendered when asked for
    const inv = invitePostOf(ev);
    if (inv) {
      db.prepare("INSERT OR IGNORE INTO invite_posts (hash, post, community, kind, founder, space, block, tx, at) VALUES (?,?,?,?,?,?,?,?,?)").run(
        inv.hash,
        inv.post,
        inv.community,
        inv.kind,
        inv.founder,
        inv.space,
        Number(BigInt(log.blockNumber)),
        log.transactionHash,
        ctx?.time ? ctx.time * 1000 : clock(),
      );
      return;
    }

    const known = ev && CONTENT_EVENTS[ev.name];
    if (!known) return;
    const carried = known.hash(ev);
    const fields = carried && typeof carried === "object" ? carried : null; // a record of several fields (a profile)
    const candidates = [...new Set((fields ? Object.values(fields) : [carried]).map(h0).filter((h) => isHex32(h) && h !== ZERO32))];
    if (!candidates.length) return;
    const rows = db.prepare(`SELECT * FROM content WHERE confirmed_at IS NULL AND hash IN (${candidates.map(() => "?").join(",")})`).all(...candidates);
    if (!rows.length) return;
    let author = known.author ? known.author(ev) : known.authorRef ? refOf(known.authorRef(ev))?.author : undefined;
    if ((author === undefined || author === null) && known.authorWallet) author = await accountOf(chain, known.authorWallet(ev)).catch(() => null);
    if (!Number(author ?? 0)) return; // whose item this is cannot be told: nobody's words are confirmed by it
    for (const row of rows) {
      if (Number(author) !== row.author) continue; // someone else carried this hash
      if (fields ? h0(fields[row.kind]) !== row.hash : h0(carried) !== row.hash) continue; // the hash must sit in the field of its own kind
      if (known.kinds && !known.kinds.includes(row.kind)) continue;
      const len = known.len?.(ev);
      if (len !== undefined && len !== null && Number(len) !== row.bytes) continue; // declared a length these words do not have
      let { space, private: priv, hold } = row;
      if (known.space) space = s0(known.space(ev));
      if (known.private) priv = known.private(ev) ? 1 : 0;
      if (known.hold) hold = 1;
      db.prepare("UPDATE content SET confirmed_at = ?, block = ?, tx = ?, event = ?, space = ?, private = ?, hold = ?, ref = ? WHERE hash = ? AND confirmed_at IS NULL").run(
        ctx?.time ? ctx.time * 1000 : clock(),
        Number(BigInt(log.blockNumber)),
        log.transactionHash,
        ev.name,
        space,
        priv,
        hold,
        known.ref(ev, row, ctx),
        row.hash,
      );
    }
  }

  /**
   * Opens or drops the words of one on-chain item: the row its ref confirmed, written by its author (the
   * event's, else the one remembered when it was made; when both are known they must agree).
   */
  function release(rel) {
    const ref = rel.open ?? rel.drop;
    const evAuthor = Number(rel.author ?? 0) || null;
    const madeBy = Number(refOf(ref)?.author ?? 0) || null;
    if (evAuthor && madeBy && evAuthor !== madeBy) return;
    const author = evAuthor ?? madeBy;
    if (!author) return;
    for (const row of q.byRef.all(ref, author)) { // the hash and ref only: no words are opened here
      if (rel.open) db.prepare("UPDATE content SET hold = 0 WHERE hash = ? AND ref = ? AND author = ?").run(row.hash, ref, author);
      // a withdrawn draft, an author's delete or a moderator's takedown: the words go for good
      else db.prepare("UPDATE content SET salt = NULL, text = NULL, deleted_at = ?, deleted_by = ? WHERE hash = ? AND ref = ? AND author = ? AND deleted_at IS NULL").run(clock(), rel.by ?? "author", row.hash, ref, author);
    }
  }

  /** Prunes words that never reached the chain, whether or not their author deleted them first. */
  function prune() {
    return Number(db.prepare("DELETE FROM content WHERE confirmed_at IS NULL AND created_at < ?").run(clock() - PENDING_TTL).changes);
  }

  return { put, get, getMany, remove, quote, onLog, prune, canRead };
}
