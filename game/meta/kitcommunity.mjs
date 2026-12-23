/**
 * Community worlds (game/KIT.md "Community worlds"): one world a SendRH community (contracts/sendrh/COMMUNITY.md) may
 * open once it is live and at level 10, built together by its verified members; and the game's own "house" worlds
 * (the showcases, public/meta/kit/*.json), built by the diamond's owner, the moderators and co-admins they name.
 *
 * Who may do what (read on the chain the world is on, a minute's cache):
 *   - admins: the community's founder (rhCommunity(id).founder), the diamond's owner and moderators, the co-admins
 *     (up to 5, named by the founder, owner or a moderator; a community's must be its verified members);
 *   - editors: the admins, and a live level-10 community's verified members (rhCommunityMember(id, a).verified);
 *   - everyone else plays it (once it's published) and can report it.
 * Edits are small, one thing each (public/js/kit/collab.js), applied in order through normalise(); each is kept
 * (kit_edits: who, when, before, after), so a member can undo their own and an admin can revert anyone's, all of one
 * member's, or roll the world back to a point. Admins lock islands, the theme and the quest; a locked part is theirs.
 *
 * Tables (PRIVACY.md): kit_community, kit_edits.
 */
import { createHash } from "node:crypto";
import { HttpError, MIN, fail, ipTag, sendJson } from "../sendrh/util.mjs";
import { EDIT_KINDS, applyEdit, diffDocs, lockOf, valueOf } from "../public/js/kit/collab.js";
import { LIMITS, normalise, text } from "../public/js/kit/format.js";

export const COMMUNITY = { level: 10, coadmins: 5, editsPerMin: 120, batch: 40, keep: 5000, page: 300, houseSlot: 1_000_000, cacheMs: 60_000, seenMs: 12_000 };
export const COMMUNITY_SCHEMA = `
CREATE TABLE IF NOT EXISTS kit_community (
  slug TEXT PRIMARY KEY, community INTEGER, house INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,
  locks TEXT NOT NULL DEFAULT '[]', admins TEXT NOT NULL DEFAULT '[]', opened_by INTEGER, opened_at INTEGER NOT NULL, seed TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS kit_community_one ON kit_community (community) WHERE community IS NOT NULL;
CREATE TABLE IF NOT EXISTS kit_edits (
  slug TEXT NOT NULL, seq INTEGER NOT NULL, account INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL,
  before TEXT, after TEXT, at INTEGER NOT NULL, undoes INTEGER, undone INTEGER NOT NULL DEFAULT 0, grp INTEGER, PRIMARY KEY (slug, seq)
);
`;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const parse = (s, d = null) => {
  try {
    return s == null ? d : JSON.parse(s);
  } catch {
    return d;
  }
};

/**
 * The community half of the kit's store (kitworlds.mjs createKitWorlds hands it its db, statements and helpers).
 * reader: { info(cid) → rhCommunity view, member(cid, account) → rhCommunityMember view, of(account) → community ids }
 */
export function createCommunityWorlds({ db, worlds, freeSlug, showcases, reader = null, clock = Date.now }) {
  db.exec(COMMUNITY_SCHEMA);
  for (const sql of ["ALTER TABLE kit_edits ADD COLUMN grp INTEGER", "ALTER TABLE kit_community ADD COLUMN seed TEXT"])
    try {
      db.exec(sql); // (a store made before these)
    } catch {}
  const q = {
    row: db.prepare("SELECT * FROM kit_community WHERE slug = ?"),
    ofCommunity: db.prepare("SELECT slug FROM kit_community WHERE community = ?"),
    houses: db.prepare("SELECT c.slug FROM kit_community c JOIN kit_worlds w ON w.slug = c.slug WHERE c.house = 1 AND w.status = 'published' ORDER BY w.slot"),
    add: db.prepare("INSERT INTO kit_community (slug, community, house, version, locks, admins, opened_by, opened_at) VALUES (?, ?, ?, 0, '[]', '[]', ?, ?)"),
    world: db.prepare("INSERT INTO kit_worlds (slug, account, slot, name, doc, status, created_at, updated_at, published_at) VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?)"),
    saveDoc: db.prepare("UPDATE kit_worlds SET name = ?, doc = ?, updated_at = ? WHERE slug = ?"),
    version: db.prepare("UPDATE kit_community SET version = ? WHERE slug = ?"),
    locks: db.prepare("UPDATE kit_community SET locks = ? WHERE slug = ?"),
    admins: db.prepare("UPDATE kit_community SET admins = ? WHERE slug = ?"),
    edit: db.prepare("INSERT INTO kit_edits (slug, seq, account, kind, ref, before, after, at, undoes, grp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    group: db.prepare("SELECT * FROM kit_edits WHERE slug = ? AND grp = ? ORDER BY seq"),
    undoneGrp: db.prepare("UPDATE kit_edits SET undone = 1 WHERE slug = ? AND grp = ?"),
    sinceAll: db.prepare("SELECT * FROM kit_edits WHERE slug = ? AND seq > ? ORDER BY seq"),
    undoneAfter: db.prepare("UPDATE kit_edits SET undone = 1 WHERE slug = ? AND seq > ?"),
    maxSlot: db.prepare("SELECT MAX(slot) AS s FROM kit_worlds WHERE account = 0"),
    getEdit: db.prepare("SELECT * FROM kit_edits WHERE slug = ? AND seq = ?"),
    since: db.prepare("SELECT seq, account, kind, ref, after, at, undoes FROM kit_edits WHERE slug = ? AND seq > ? ORDER BY seq LIMIT ?"),
    history: db.prepare("SELECT seq, account, kind, ref, at, undoes, undone, grp FROM kit_edits WHERE slug = ? AND seq < ? ORDER BY seq DESC LIMIT 60"),
    oldest: db.prepare("SELECT MIN(seq) AS s FROM kit_edits WHERE slug = ?"),
    undone: db.prepare("UPDATE kit_edits SET undone = 1 WHERE slug = ? AND seq = ?"),
    byWho: db.prepare("SELECT DISTINCT COALESCE(grp, seq) AS g FROM kit_edits WHERE slug = ? AND account = ? AND undone = 0 AND undoes IS NULL ORDER BY g DESC"),
    prune: db.prepare("DELETE FROM kit_edits WHERE slug = ? AND seq <= ?"),
  };
  // --- the house worlds: the showcases, the game's own community worlds (seeded once from their files) -----------
  const reseed = db.prepare("UPDATE kit_worlds SET name = ?, doc = ?, updated_at = ? WHERE slug = ?");
  const setSeed = db.prepare("UPDATE kit_community SET seed = ? WHERE slug = ?");
  for (const [slug, doc] of showcases) {
    const seed = createHash("sha256").update(JSON.stringify(doc)).digest("hex").slice(0, 16);
    const have = worlds.getRow(slug), c = have && q.row.get(slug);
    // a house world nobody has edited here yet takes its file as it is now; one built on here keeps its builders' work
    if (have && c?.house && c.version === 0 && c.seed !== seed) reseed.run(doc.name, JSON.stringify({ ...doc, slug }), clock(), slug), setSeed.run(seed, slug);
    if (have) continue;
    const t = clock();
    const slot = Math.max(COMMUNITY.houseSlot, (q.maxSlot.get()?.s ?? 0) + 1); // (after the highest: a new showcase never takes another's)
    q.world.run(slug, slot, doc.name, JSON.stringify({ ...doc, slug }), "published", t, t, t);
    q.add.run(slug, null, 1, null, t);
    setSeed.run(seed, slug);
  }

  // --- who may do what --------------------------------------------------------------------------------------------
  const cache = new Map();
  const cached = async (key, fn) => {
    const c = cache.get(key);
    if (c && clock() - c.at < COMMUNITY.cacheMs) return c.v;
    const v = await fn();
    if (cache.size > 5000) cache.clear();
    cache.set(key, { at: clock(), v });
    return v;
  };
  const info = (cid) => (reader ? cached(`c${cid}`, () => reader.info(BigInt(cid))) : Promise.resolve(null));
  const verified = (cid, a) => (reader ? cached(`m${cid}:${a}`, async () => Boolean((await reader.member(BigInt(cid), BigInt(a)))?.verified)) : Promise.resolve(false));
  /** { admin, editor, founder, why } for a caller ({ account }), `staff` the diamond's owner or a moderator. */
  async function role(slug, account, staff = false) {
    const c = q.row.get(slug);
    if (!c) return null;
    if (!account) return { admin: false, editor: false, why: "building here needs a Send ID" };
    if (staff) return { admin: true, editor: true };
    const coadmin = parse(c.admins, []).includes(account);
    if (c.house) return coadmin ? { admin: true, editor: true } : { admin: false, editor: false, why: "this house world is built by the game's admins" };
    const v = await info(c.community).catch(() => null);
    if (v && Number(v.founder) === account) return { admin: true, editor: true, founder: true };
    if (coadmin && (await verified(c.community, account).catch(() => false))) return { admin: true, editor: true }; // (a co-admin who left the community isn't one)
    if (!v || !v.live || Number(v.level) < COMMUNITY.level) return { admin: false, editor: false, why: `its community must be live and at level ${COMMUNITY.level}` };
    return (await verified(c.community, account).catch(() => false)) ? { admin: false, editor: true } : { admin: false, editor: false, why: "only the community's verified members build here" };
  }
  const seen = new Map(); // slug → Map(account → when its editor last asked for changes)
  const editing = (slug) => {
    const m = seen.get(slug);
    if (!m) return [];
    for (const [a, t] of m) if (clock() - t > COMMUNITY.seenMs) m.delete(a);
    return [...m.keys()];
  };

  // --- edits --------------------------------------------------------------------------------------------------------
  /** The world as stored (normalised), its row and its community row. */
  const load = (slug) => {
    const c = q.row.get(slug), w = worlds.getRow(slug);
    if (!c || !w) fail(404, "no community world at that address");
    return { c, w, doc: { ...normalise(parse(w.doc, {})).doc, slug } };
  };
  /**
   * Applies `edits` as `account` in one transaction. Each edit is a group of rows, one for every thing it changed
   * (normalise's side effects too: a quest step at a piece that's gone, a bridge to an island that's gone), so
   * undoing it puts all of them back; a member's edit that would touch a locked thing is refused whole.
   */
  function apply(slug, account, r, edits, { undoes = null } = {}) {
    const { c, w, doc: start } = load(slug);
    if (w.status === "removed") fail(409, "this world was taken down");
    const locks = parse(c.locks, []);
    let doc = start;
    let version = c.version;
    const out = [];
    db.exec("BEGIN");
    try {
      for (const e of edits) {
        if (!e || !EDIT_KINDS.includes(e.kind) || typeof e.ref !== "string" || !e.ref || e.ref.length > 40) {
          out.push({ ok: false, error: "not an edit the kit knows" });
          continue;
        }
        const res = applyEdit(doc, e);
        const touched = diffDocs(doc, res.doc);
        if (!touched.length) {
          out.push({ ok: true, ref: e.ref, seq: null });
          continue;
        }
        if (!r.admin && touched.some((t) => lockOf(doc, t).some((l) => locks.includes(l)))) {
          out.push({ ok: false, ref: e.ref, error: "an admin has locked a part of the world that would change" });
          continue;
        }
        if (JSON.stringify(res.doc).length > LIMITS.bytes) {
          out.push({ ok: false, ref: e.ref, error: "the world would be over the kit's size limit" });
          continue;
        }
        const grp = version + 1;
        for (const t of touched) {
          version++;
          q.edit.run(slug, version, account, t.kind, t.ref, JSON.stringify(valueOf(doc, t.kind, t.ref)), JSON.stringify(valueOf(res.doc, t.kind, t.ref)), clock(), undoes, grp);
        }
        doc = res.doc;
        out.push({ ok: true, ref: e.ref, seq: version, grp, after: res.after });
      }
      q.saveDoc.run(doc.name, JSON.stringify(doc), clock(), slug);
      q.version.run(version, slug);
      if (version > COMMUNITY.keep) q.prune.run(slug, version - COMMUNITY.keep);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return { version, results: out };
  }
  /** Puts back the change edit `seq` was part of (every row of its group), as a new change. */
  function undo(slug, account, r, seq) {
    const e = q.getEdit.get(slug, seq);
    if (!e) fail(404, "no such edit (old ones are folded away)");
    const rows = q.group.all(slug, e.grp ?? e.seq);
    const group = rows.length ? rows : [e];
    if (group.some((x) => x.undone)) fail(409, "that edit was already undone");
    if (group.some((x) => x.undoes != null)) fail(409, "that was itself an undo: undo the edit it undid instead");
    if (!r.admin && group.some((x) => x.account !== account)) fail(403, "only an admin can undo someone else's edit");
    const { doc } = load(slug);
    if (!r.admin && group.some((x) => !same(valueOf(doc, x.kind, x.ref), parse(x.after)))) fail(409, "someone changed it since: an admin can still put it back");
    const out = apply(slug, account, r, restoreOrder(group.map((x) => ({ kind: x.kind, ref: x.ref, value: parse(x.before) }))), { undoes: e.grp ?? e.seq });
    if (out.results.every((x) => x.ok)) q.undoneGrp.run(slug, e.grp ?? e.seq), e.grp == null && q.undone.run(slug, seq);
    return out;
  }
  return {
    COMMUNITY,
    isCommunity: (slug) => Boolean(q.row.get(slug)),
    isHouse: (slug) => Boolean(q.row.get(slug)?.house),
    houses: () => q.houses.all().map((r) => r.slug),
    row: (slug) => {
      const c = q.row.get(slug);
      return c && { community: c.community, house: Boolean(c.house), version: c.version, locks: parse(c.locks, []), admins: parse(c.admins, []) };
    },
    role,
    editing,
    /** The edits since `since` for an editor's page (and it's marked as editing now), or the whole world when it's far behind. */
    changes(slug, account, r, since) {
      const c = q.row.get(slug);
      if (!c) fail(404, "no community world at that address");
      if (r?.editor && account) (seen.get(slug) ?? seen.set(slug, new Map()).get(slug)).set(account, clock());
      const oldest = q.oldest.get(slug)?.s ?? c.version + 1;
      const from = Math.max(0, Number(since) | 0);
      if (from > c.version) return { version: c.version, reset: true, doc: { ...parse(worlds.getRow(slug).doc, {}), slug } };
      if (from < oldest - 1 || c.version - from > COMMUNITY.page) return { version: c.version, reset: true, doc: { ...parse(worlds.getRow(slug).doc, {}), slug } };
      const edits = q.since.all(slug, from, COMMUNITY.page).map((e) => ({ seq: e.seq, account: e.account, kind: e.kind, ref: e.ref, value: parse(e.after), at: e.at, undoes: e.undoes }));
      return { version: c.version, edits, editing: editing(slug), locks: parse(c.locks, []) };
    },
    history: (slug, before) => q.history.all(slug, Number(before) > 0 ? Number(before) : Number.MAX_SAFE_INTEGER).map((e) => ({ ...e, undone: Boolean(e.undone) })),
    apply,
    undo,
    /** Every change `who` made that's still standing, newest first (an admin's "undo all by"). */
    undoAllBy(slug, account, r, who) {
      if (!r.admin) fail(403, "only an admin can do that");
      let last = null;
      for (const { g } of q.byWho.all(slug, who)) {
        const e = q.getEdit.get(slug, g);
        if (e && !e.undone) last = undo(slug, account, r, g);
      }
      return last ?? { version: q.row.get(slug).version, results: [] };
    },
    /** The world as it was after edit `seq`: every thing changed since goes back to its value then, as one change. */
    rollback(slug, account, r, seq) {
      if (!r.admin) fail(403, "only an admin can roll the world back");
      const s0 = Number(seq) | 0;
      const first = new Map(); // kind:ref → its value just after seq (the before of its first row since)
      for (const e of q.sinceAll.all(slug, s0)) if (!first.has(`${e.kind}:${e.ref}`)) first.set(`${e.kind}:${e.ref}`, { kind: e.kind, ref: e.ref, value: parse(e.before) });
      if (!first.size) return { version: q.row.get(slug).version, results: [] };
      const out = apply(slug, account, r, restoreOrder(first.values()), { undoes: s0 });
      q.undoneAfter.run(slug, s0);
      return out;
    },
    lock(slug, r, key, on) {
      if (!r.admin) fail(403, "only an admin can lock parts of the world");
      const doc = parse(worlds.getRow(slug).doc, {});
      const set = new Set(parse(q.row.get(slug).locks, []));
      if (!(key === "theme" || key === "quest" || (/^i:[a-z0-9]{1,12}$/.test(key) && (doc.islands?.some((i) => `i:${i.id}` === key) || (!on && set.has(key)))))) fail(400, "lock an island, the theme or the quest");
      on ? set.add(key) : set.delete(key);
      q.locks.run(JSON.stringify([...set]), slug);
      return { locks: [...set] };
    },
    async coadmin(slug, r, account, on) {
      if (!r.admin || (!r.founder && !r.staff)) fail(403, "only the founder, the owner or a moderator names co-admins");
      const c = q.row.get(slug);
      const a = Number(account) | 0;
      if (a <= 0) fail(400, "that isn't a Send ID");
      const set = new Set(parse(c.admins, []));
      if (on) {
        if (set.size >= COMMUNITY.coadmins && !set.has(a)) fail(409, `${COMMUNITY.coadmins} co-admins at most`);
        if (!c.house && !(await verified(c.community, a).catch(() => false))) fail(409, "a co-admin must be one of the community's verified members");
        set.add(a);
      } else set.delete(a);
      q.admins.run(JSON.stringify([...set]), slug);
      return { admins: [...set] };
    },
    /** Opens a live level-10 community's one world (its founder, the owner or a moderator). */
    async open(account, cid, name, staff = false) {
      if (!reader) fail(503, "communities aren't on this chain");
      const id = Number(cid);
      if (!Number.isSafeInteger(id) || id <= 0) fail(400, "that isn't a community");
      const v = await reader.info(BigInt(id)).catch(() => null);
      if (!v || !Number(v.id)) fail(404, "no such community");
      if (!staff && Number(v.founder) !== account) fail(403, "only the community's founder (or a moderator) opens its world");
      if (!v.live || Number(v.level) < COMMUNITY.level) fail(409, `a community opens its world at level ${COMMUNITY.level} (this one is level ${Number(v.level)}${v.live ? "" : ", not live yet"})`);
      if (q.ofCommunity.get(id)) fail(409, "this community already has its world");
      const nm = text(name, LIMITS.name) || "Our world";
      const slug = freeSlug(nm);
      const doc = { ...normalise({ ...worlds.blank(nm), slug }).doc, slug };
      const t = clock();
      q.world.run(slug, id, doc.name, JSON.stringify(doc), "private", t, t, null);
      q.add.run(slug, id, 0, account, t);
      return { slug, doc };
    },
    /** The caller's communities, each with what it can do (for /worlds). */
    async mine(account) {
      if (!reader || !account) return [];
      const ids = [...((await reader.of(BigInt(account)).catch(() => [])) ?? [])].slice(0, 20);
      return Promise.all(
        ids.map(async (cid) => {
          const v = await info(cid).catch(() => null);
          const world = q.ofCommunity.get(Number(cid))?.slug ?? null;
          return { community: Number(cid), level: Number(v?.level ?? 0), live: Boolean(v?.live), founder: Number(v?.founder ?? 0) === account, world, eligible: Boolean(v?.live) && Number(v?.level ?? 0) >= COMMUNITY.level };
        }),
      );
    },
  };
}

/** Putting things back, in the order they lean on each other: ground, then what stands on it, then what points at it. */
const RESTORE = ["island", "object", "npc", "bridge", "step", "order", "loop", "theme", "spawn", "meta"];
const restoreOrder = (edits) => [...edits].sort((a, b) => RESTORE.indexOf(a.kind) - RESTORE.indexOf(b.kind));

/** The names of some Send IDs, for the editor's history and its "building now" (facts.name: "@handle" or "Send ID #n"). */
const namesOf = (m, accounts) => Promise.all([...new Set(accounts)].filter((a) => a > 0).slice(0, 60).map(async (a) => ({ account: a, name: await m.facts.name(a).catch(() => `Send ID #${a}`) })));

/** The community ops of /api/rh/meta/kit (kitworlds.mjs kitRoute hands them here). */
export async function communityRoute(m, req, res, url, who, b) {
  const K = m.kit, C = K.community;
  const ok = (body) => sendJson(res, 200, body);
  const staff = async () => Boolean(who.account) && ((await m.facts.isOwnerSession(who.s, who.account)) || (await m.facts.isModerator(who.s, who.account)));
  const slugOf = (v) => (typeof v === "string" && /^[a-z]{3,20}$/.test(v) && C.isCommunity(v) ? v : fail(404, "no community world at that address"));
  const roleOf = async (slug) => ({ ...(await C.role(slug, who.account, await staff())), staff: await staff() });
  if (!b) {
    // GET
    const op = url.searchParams.get("op");
    const visible = async (slug) => {
      const st = await staff();
      const r = await C.role(slug, who.account, st);
      const w = K.get(slug, who.account, { moderator: st, editor: r?.editor });
      if (!w || w.removed || (w.status !== "published" && !r?.editor)) fail(404, "no world at that address");
      return r;
    };
    if (op === "changes") {
      const slug = slugOf(url.searchParams.get("slug"));
      const r = await visible(slug);
      const ch = C.changes(slug, who.account, r, url.searchParams.get("since"));
      return ok({ ...ch, role: { ...r, account: who.account }, names: await namesOf(m, [...(ch.edits ?? []).map((e) => e.account), ...(ch.editing ?? [])]) });
    }
    if (op === "history") {
      const slug = slugOf(url.searchParams.get("slug"));
      await visible(slug);
      const edits = C.history(slug, url.searchParams.get("before"));
      return ok({ edits, now: m.clock(), names: await namesOf(m, edits.map((e) => e.account)) }); // (now: the server's clock, which "ago" is from)
    }
    if (op === "communities") return ok({ communities: await C.mine(who.account), level: C.COMMUNITY.level });
    return false;
  }
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`; // (a guest by their address: one guest never uses up another's)
  if (["edit", "undo", "undoall", "rollback", "lock", "coadmin", "open"].includes(b.op) && who.readOnly) fail(403, "your Send ID is read-only for now");
  switch (b.op) {
    case "edit": {
      const slug = slugOf(b.slug);
      const r = await roleOf(slug);
      if (!r.editor) fail(403, r.why ?? "you can't build here");
      if (who.readOnly) fail(403, "your Send ID is read-only for now");
      const edits = Array.isArray(b.edits) ? b.edits : [];
      if (edits.length > C.COMMUNITY.batch) fail(413, `${C.COMMUNITY.batch} edits at a time at most`);
      if (!m.limit(`kitedits:${key}`, C.COMMUNITY.editsPerMin, MIN, Math.max(1, edits.length))) fail(429, "building too fast: wait a moment");
      return ok(C.apply(slug, who.account, r, edits));
    }
    case "undo":
    case "undoall":
    case "rollback": {
      const slug = slugOf(b.slug);
      const r = await roleOf(slug);
      if (!r.editor) fail(403, r.why ?? "you can't build here");
      if (!m.limit(`kitedits:${key}`, C.COMMUNITY.editsPerMin, MIN)) fail(429, "slow down");
      if (b.op === "undo") return ok(C.undo(slug, who.account, r, Number(b.seq)));
      if (b.op === "undoall") return ok(C.undoAllBy(slug, who.account, r, Number(b.account)));
      return ok(C.rollback(slug, who.account, r, Number(b.seq)));
    }
    case "lock": {
      const slug = slugOf(b.slug);
      return ok(C.lock(slug, await roleOf(slug), String(b.key ?? ""), b.on !== false));
    }
    case "coadmin": {
      const slug = slugOf(b.slug);
      return ok(await C.coadmin(slug, await roleOf(slug), b.account, b.on !== false));
    }
    case "open":
      if (!who.account) fail(401, "this needs a Send ID", { needAccount: true });
      if (!m.limit(`kitcreate:${key}`, 10, 24 * 60 * MIN)) fail(429, "that's enough for today");
      return ok(await C.open(who.account, b.community, b.name, await staff()));
    default:
      return false;
  }
}
export { HttpError };
