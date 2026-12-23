/**
 * The Sendy World Kit's server half (game/KIT.md), for one chain: every Send ID's own worlds (three slots, private
 * until published), the showcases that ship with the game (public/meta/kit/*.json), publishing, finding worlds,
 * reports, and the owner's and moderators' takedown.
 *
 * A world is data, never code: every document is read through the kit's one sanitiser (public/js/kit/format.js
 * normalise) before it is kept and again before it is served; nothing in it ever runs here or on a visitor's page.
 *
 *   GET  /api/rh/meta/kit?op=get&slug=      a world: { doc, mine, status, owner } (a private one only to its maker;
 *                                           a taken-down one to its maker, with why)
 *   GET  ?op=list[&q=]                      the showcases, then published worlds (most visited first)
 *   GET  ?op=mine                           your worlds (a Send ID), and whether you may make more (`standing`)
 *   GET  ?op=progress&slug=                 how far your Send ID is through a world's quest
 *   GET  ?op=reports                        open reports (the diamond's owner and moderators)
 *   POST { op: "create", name, from? }      a new world in a free slot (from: a world to start from: a remix)
 *   POST { op: "save", slug, doc }          your world, as the sanitiser makes it
 *   POST { op: "publish" | "unpublish" | "delete", slug }
 *   POST { op: "report", slug, reason }     anyone; once a day per world per visitor
 *   POST { op: "step", slug, step, x, z }    one quest step, judged here (in order, at its place) for Universe XP
 *   POST { op: "takedown", slug, why } | { op: "restore" | "dismiss", slug }   the owner and moderators
 *   GET  ?op=img&id=                       a world's picture (PNG, our own origin; 410 once it's gone)
 *   GET  ?op=images&slug=                  a world's pictures: [{ id, w, h }] (whoever can see the world)
 *   POST ?op=upload { slug, png }           a picture for a world you can build in (base64 PNG: kitimages.mjs re-encodes it)
 *   POST { op: "imgdel", id }               your own picture gone;  { op: "imgdown", id, why }  the owner and moderators
 *
 * Making a world (a remix too) and publishing one are for verified SendRH.com members, as the gate says (kitRoute
 * `standing`); saving, unpublishing and deleting what's yours need no more than that it's yours. A refusal carries
 * `needVerify`: what's left to do. Community worlds and the house worlds keep their own rules (kitcommunity.mjs).
 *
 * Publishing is open unless the server turns it off (KIT_PUBLISH=0, or `publish: false`): then worlds stay private.
 * Tables (PRIVACY.md): kit_worlds, kit_reports, kit_progress, kit_images.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { MIN, HttpError, addColumn, fail, ipTag, netTag, readBody, sendJson } from "../sendrh/util.mjs";
import { LIMITS, RESERVED, blankWorld, normalise, slugOf, text } from "../public/js/kit/format.js";
import { sizeOf } from "../public/js/kit/catalogue.js";
import { communityRoute, createCommunityWorlds } from "./kitcommunity.mjs";
import { DESK_BUSY, PICS, createKitImages, deskBusy } from "./kitimages.mjs";
import { KIT_BRAIN, SECRET_WARNING } from "./kitbrain.mjs";
import { DRAFT } from "../public/js/kit/draft.js";

const DAY = 24 * 60 * MIN;
// hideAtReports: this many open reports that count take a world off the list until a moderator looks. One counts when
// it is from a Send ID the game has known reporterDays days (xp.mjs seenAt), the first for that world from its network
// that day (an IPv4 address, an IPv6 /48); every report, counted or not, is in the moderators' queue
export const KIT = { slots: 3, savesPerMin: 30, createsPerDay: 10, publishesPerDay: 10, reportsPerDay: 5, hideAtReports: 5, reporterDays: 3, pageSize: 30, body: LIMITS.bytes + 16 * 1024 };

export const KIT_SCHEMA = `
CREATE TABLE IF NOT EXISTS kit_worlds (
  slug TEXT PRIMARY KEY, account INTEGER NOT NULL, slot INTEGER NOT NULL, name TEXT NOT NULL, doc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'private', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, published_at INTEGER,
  removed_by INTEGER, removed_why TEXT, removed_at INTEGER, visits INTEGER NOT NULL DEFAULT 0,
  UNIQUE (account, slot)
);
CREATE INDEX IF NOT EXISTS kit_worlds_status ON kit_worlds (status, visits);
CREATE TABLE IF NOT EXISTS kit_reports (slug TEXT NOT NULL, reporter TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL, open INTEGER NOT NULL DEFAULT 1, counts INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (slug, reporter));
CREATE TABLE IF NOT EXISTS kit_progress (account INTEGER NOT NULL, slug TEXT NOT NULL, done TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, slug));
`;

/** The showcases (public/meta/kit/*.json): slug → document, read through the sanitiser. */
export function loadShowcases(dir) {
  const out = new Map();
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => /^[a-z]{3,20}\.json$/.test(f));
  } catch {}
  for (const f of files) {
    const slug = f.slice(0, -5);
    try {
      out.set(slug, { ...normalise(JSON.parse(readFileSync(path.join(dir, f), "utf8"))).doc, slug });
    } catch {}
  }
  return out;
}

const card = (doc, extra = {}) => ({ slug: doc.slug, name: doc.name, about: doc.about, accent: doc.theme?.accent ?? "#c6f000", banner: doc.banner ?? null, steps: doc.loop?.steps?.length ?? 0, ...extra });

// a step judged: not sooner than gapMs after the last, this close to its place, and not sooner than the way there from
// the last step's place (the spawn, for the first) takes at `speed` m/s: the world's own top speed (world.mjs
// LIMITS.maxSpeed 40; a run is 8.8). The page says where its player stands, so the time is what the server can hold
export const QUEST = { gapMs: 3000, reach: 12, npcReach: 6, speed: 40 };
/** How near a step's place a player must stand: half the piece's footprint (scaled) and a margin that covers its door
 * and the 6 m the game lets you press E from (a door stands at most 6 m past the footprint's half, scaled with it). */
export function reachOf(o) {
  if (!o || o.kind == null) return QUEST.npcReach;
  const s = o.s ?? 1;
  return (Math.max(...sizeOf(o.kind, o.ref).slice(0, 2)) * s) / 2 + QUEST.reach * Math.max(1, s);
}
export function createKitWorlds({ db, showcases = new Map(), clock = Date.now, publish = process.env.KIT_PUBLISH !== "0", community = null, score = () => 0 } = {}) {
  db.exec(KIT_SCHEMA);
  addColumn(db, "kit_reports", "counts", "INTEGER NOT NULL DEFAULT 1"); // (does it count toward hiding the world: KIT.hideAtReports)
  const q = {
    get: db.prepare("SELECT * FROM kit_worlds WHERE slug = ?"),
    mine: db.prepare("SELECT slug, slot, name, status, updated_at, published_at, visits, removed_why FROM kit_worlds WHERE account = ? ORDER BY slot"),
    slots: db.prepare("SELECT slot FROM kit_worlds WHERE account = ?"),
    add: db.prepare("INSERT INTO kit_worlds (slug, account, slot, name, doc, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'private', ?, ?)"),
    save: db.prepare("UPDATE kit_worlds SET name = ?, doc = ?, updated_at = ? WHERE slug = ?"),
    status: db.prepare("UPDATE kit_worlds SET status = ?, published_at = COALESCE(?, published_at), updated_at = ? WHERE slug = ?"),
    remove: db.prepare("UPDATE kit_worlds SET status = 'removed', removed_by = ?, removed_why = ?, removed_at = ? WHERE slug = ?"),
    restore: db.prepare("UPDATE kit_worlds SET status = 'private', removed_by = NULL, removed_why = NULL, removed_at = NULL WHERE slug = ?"),
    del: db.prepare("DELETE FROM kit_worlds WHERE slug = ?"),
    delReports: db.prepare("DELETE FROM kit_reports WHERE slug = ?"),
    visit: db.prepare("UPDATE kit_worlds SET visits = visits + 1 WHERE slug = ?"),
    list: db.prepare(
      "SELECT w.slug, w.account, w.name, w.doc, w.visits, w.published_at, (SELECT COUNT(*) FROM kit_reports r WHERE r.slug = w.slug AND r.open = 1 AND r.counts = 1 AND r.reporter LIKE 'a%') AS reports FROM kit_worlds w WHERE w.status = 'published' AND (? = '' OR w.name LIKE ? ESCAPE '\\') ORDER BY w.visits DESC, w.published_at DESC LIMIT ? OFFSET ?",
    ),
    report: db.prepare("INSERT INTO kit_reports (slug, reporter, reason, at, open, counts) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT (slug, reporter) DO UPDATE SET reason = excluded.reason, at = excluded.at, open = 1, counts = MAX(counts, excluded.counts)"),
    reports: db.prepare("SELECT r.slug, r.reason, r.at, w.name, w.status, w.account FROM kit_reports r LEFT JOIN kit_worlds w ON w.slug = r.slug WHERE r.open = 1 ORDER BY r.at DESC LIMIT 200"),
    resolve: db.prepare("UPDATE kit_reports SET open = 0 WHERE slug = ?"),
    progress: db.prepare("SELECT done, at FROM kit_progress WHERE account = ? AND slug = ?"),
    setProgress: db.prepare("INSERT INTO kit_progress (account, slug, done, at) VALUES (?, ?, ?, ?) ON CONFLICT (account, slug) DO UPDATE SET done = excluded.done, at = excluded.at"),
  };
  const taken = (slug) => RESERVED.has(slug) || showcases.has(slug) || Boolean(q.get.get(slug));
  /** A free word for a new world: its name's letters, then a letter more (a, b, …) while that's taken. */
  function freeSlug(name) {
    const base = slugOf(name);
    if (!base) fail(400, "a world's name needs at least three letters (a–z)");
    for (let n = 0; n < 400; n++) {
      let tail = "";
      for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) tail = String.fromCharCode(97 + ((k - 1) % 26)) + tail;
      const s = (base.slice(0, 20 - tail.length) + tail).slice(0, 20);
      if (s.length >= 3 && !taken(s)) return s;
    }
    fail(409, "that name is taken: try another");
  }
  // community worlds and the house worlds (kitcommunity.mjs): rows of their own beside these, edited together
  const C = createCommunityWorlds({ db, worlds: { getRow: (slug) => q.get.get(slug), blank: blankWorld }, freeSlug: (n) => freeSlug(n), showcases, reader: community, clock });
  const own = (slug, account) => {
    const w = q.get.get(String(slug ?? ""));
    if (!w || w.account !== account) fail(404, "no world of yours at that address");
    return w;
  };

  const images = createKitImages({ db, clock });
  return {
    images,
    get publishOpen() {
      return publish;
    },
    set publishOpen(on) {
      publish = Boolean(on);
    },
    showcases,
    community: C,
    /**
     * A world for a visitor (`account` 0: a guest): null when there's none they may see. A community world's private
     * draft is its builders' (`editor`: its role, kitcommunity.mjs).
     */
    get(slug, account, { moderator = false, editor = false } = {}) {
      const w = q.get.get(slug);
      if (!w) return showcases.has(slug) ? { doc: showcases.get(slug), mine: false, status: "published", showcase: true, owner: null } : null;
      const c = C.row(slug);
      if (c) {
        if (w.status === "removed" && !moderator) return { removed: true };
        if (w.status !== "published" && !editor && !moderator) return null;
        return { doc: { ...normalise(JSON.parse(w.doc)).doc, slug }, mine: false, status: w.status, showcase: c.house, community: c, owner: null };
      }
      const mine = Boolean(account) && w.account === account;
      if (w.status === "removed" && !mine && !moderator) return { removed: true };
      if (w.status === "private" && !mine && !moderator) return null;
      const doc = { ...normalise(JSON.parse(w.doc)).doc, slug: w.slug };
      return { doc, mine, status: w.status, owner: w.account, ...(w.status === "removed" ? { why: w.removed_why ?? "" } : {}) };
    },
    visited(slug) {
      q.visit.run(slug);
    },
    mine: (account) => q.mine.all(account).map((w) => ({ slug: w.slug, slot: w.slot, name: w.name, status: w.status, updated: w.updated_at, published: w.published_at, visits: w.visits, ...(w.status === "removed" ? { why: w.removed_why ?? "" } : {}) })),
    list({ search = "", page = 0 } = {}) {
      const s = text(search, 40);
      const like = `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const rows = q.list.all(s, like, KIT.pageSize + 1, Math.max(0, page | 0) * KIT.pageSize);
      const houses = new Set(C.houses());
      const worlds = rows
        .slice(0, KIT.pageSize)
        .filter((r) => !houses.has(r.slug) && r.reports < KIT.hideAtReports) // (a world many Send IDs reported is off the list until a moderator looks; guests' reports only queue)
        .map((r) => ({ ...card({ ...JSON.parse(r.doc), slug: r.slug }), visits: r.visits, owner: r.account || null, ...(C.isCommunity(r.slug) ? { community: true } : {}) }));
      const featured = page
        ? []
        : [...houses]
            .map((slug) => ({ ...JSON.parse(q.get.get(slug).doc), slug }))
            .filter((d) => !s || d.name.toLowerCase().includes(s.toLowerCase()))
            .map((d) => card(d, { showcase: true, community: true }));
      return { featured, worlds, more: rows.length > KIT.pageSize };
    },
    create(account, { name, from = null } = {}) {
      const used = new Set(q.slots.all(account).map((r) => r.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      if (slot >= KIT.slots) fail(409, `you have ${KIT.slots} worlds already: delete one to make another`);
      const nm = text(name, LIMITS.name) || "My world";
      let doc = blankWorld(nm);
      if (from) {
        const src = this.get(String(from), account);
        if (!src?.doc || (src.status !== "published" && !src.mine)) fail(404, "there's no world to start from at that address");
        doc = { ...src.doc, name: nm };
        delete doc.diamond; // (a remix starts without one: the source's diamond is its maker's)
      }
      const slug = freeSlug(nm);
      doc = { ...normalise({ ...doc, slug }).doc, slug };
      const t = clock();
      q.add.run(slug, account, slot, doc.name, JSON.stringify(doc), t, t);
      return { slug, slot, doc };
    },
    save(account, slug, raw) {
      const w = own(slug, account);
      const { doc, problems } = normalise(raw);
      const out = { ...doc, slug: w.slug };
      // a world's banner and notice are the game's to set (a showcase's "unofficial" line, kept on its remixes), never a player's
      const prev = JSON.parse(w.doc);
      delete out.banner;
      delete out.notice;
      if (prev.banner) out.banner = prev.banner;
      if (prev.notice) out.notice = prev.notice;
      const json = JSON.stringify(out);
      if (json.length > LIMITS.bytes) fail(413, "this world is over the kit's size limit: take some pieces out");
      q.save.run(out.name, json, clock(), w.slug);
      return { doc: out, problems, status: w.status };
    },
    /** A community world's publishing: its admins'. */
    setCommunityStatus(slug, op) {
      const w = q.get.get(slug);
      if (w.status === "removed") fail(409, "this world was taken down: a moderator can put it back");
      if (op === "publish" && !publish) fail(503, "publishing opens soon: the world is saved, and private for now");
      q.status.run(op === "publish" ? "published" : "private", op === "publish" ? clock() : null, clock(), slug);
      return { slug, status: op === "publish" ? "published" : "private" };
    },
    setStatus(account, slug, op) {
      const w = own(slug, account);
      if (w.status === "removed") fail(409, "this world was taken down: a moderator can put it back");
      if (op === "publish") {
        if (!publish) fail(503, "publishing opens soon: your world is saved, and private for now");
        q.status.run("published", clock(), clock(), w.slug);
      } else q.status.run("private", null, clock(), w.slug);
      return { slug: w.slug, status: op === "publish" ? "published" : "private" };
    },
    remove(account, slug) {
      const w = own(slug, account);
      // a taken-down world stays (its address and its reports with it): deleting and making it again would put it back up
      if (w.status === "removed") fail(409, "a world the moderators took down can't be deleted: ask a moderator to look at it again");
      q.del.run(w.slug);
      q.delReports.run(w.slug);
      return { slug: w.slug, deleted: true };
    },
    /** counts: toward taking the world off the list (KIT.hideAtReports; the route judges it). Every report is queued. */
    report(slug, reporter, reason, { counts = false } = {}) {
      if (showcases.has(slug) ? false : !q.get.get(slug)) fail(404, "no world at that address");
      q.report.run(slug, reporter, text(reason, LIMITS.text) || "(no reason given)", clock(), counts ? 1 : 0);
      return { reported: true };
    },
    reports: () => q.reports.all().map((r) => ({ slug: r.slug, name: r.name ?? r.slug, status: r.status ?? (showcases.has(r.slug) ? "showcase" : "gone"), reason: r.reason, at: r.at, owner: r.account ?? null })),
    takedown(slug, by, why) {
      const w = q.get.get(slug);
      if (!w) fail(404, "no world at that address");
      if (C.isHouse(slug)) fail(409, "a house world is the game's own: its admins edit it (or undo edits) instead");
      q.remove.run(by, text(why, LIMITS.text) || "taken down by a moderator", clock(), slug);
      q.resolve.run(slug);
      return { slug, status: "removed" };
    },
    restore(slug) {
      if (!q.get.get(slug)) fail(404, "no world at that address");
      q.restore.run(slug);
      return { slug, status: "private" };
    },
    dismiss(slug) {
      q.resolve.run(slug);
      return { slug, dismissed: true };
    },
    /** The steps of a world's quest a Send ID has done (the server judged each one: step()). */
    progress(account, slug) {
      return this.progressRow(account, slug).done;
    },
    /** A Send ID opens a world's quest (its page asks for the progress): when, for the way to its first step. */
    arrive(account, slug) {
      if (!this.progressRow(account, slug).at) q.setProgress.run(account, slug, JSON.stringify(["#"]), clock());
    },
    progressRow(account, slug) {
      const r = q.progress.get(account, slug);
      let all = [];
      try {
        all = r ? JSON.parse(r.done) : [];
      } catch {}
      // only a judged record counts ("#": written by step()); one the browser once sent for itself starts again
      if (!Array.isArray(all) || !all.includes("#")) return { done: [], finished: false, at: 0 };
      return { done: all.filter((x) => typeof x === "string" && x !== "*" && x !== "#"), finished: all.includes("*"), at: r?.at ?? 0 };
    },
    /**
     * A quest step, judged: the world's next step for this Send ID, its player standing at its place (`x`, `z`), not
     * sooner than QUEST.gapMs after the last one. Where it `pays` (a house world, to a player who can't edit it: where
     * anyone can move a step, a step proves nothing) each pays kitStep XP the first time (xp.mjs caps the day), the
     * whole loop kitQuest once. → { done, xp, finished }
     */
    step(account, slug, w, stepId, x, z, { pays = false } = {}) {
      const doc = w.doc;
      const steps = doc.loop?.steps ?? [];
      const p = this.progressRow(account, slug);
      const next = steps.find((s) => !p.done.includes(s.id));
      if (!next) return { done: p.done, xp: 0, finished: p.finished };
      if (next.id !== stepId) fail(409, `that isn't your next step here: it's "${next.title}"`, { next: next.id });
      const t = clock();
      if (!p.at) this.arrive(account, slug), (p.at = t); // (a page that never asked for its progress arrives now)
      if (t - p.at < QUEST.gapMs) fail(429, "a moment: take that one in first");
      const o = doc.objects.find((x) => x.id === next.target), n = doc.npcs.find((x) => x.id === next.target);
      const place = o ?? n;
      if (!place) fail(409, "that step's place isn't in the world any more");
      // the way here from the last step's place (the spawn, before the first), edge to edge, takes time: a page that
      // posts each step's own coordinates a few seconds apart isn't there yet (a 429: the game's page asks again)
      const lastStep = steps.find((s) => s.id === p.done.at(-1));
      const lastO = lastStep ? doc.objects.find((x) => x.id === lastStep.target) : null;
      const from = lastStep ? (lastO ?? doc.npcs.find((x) => x.id === lastStep.target)) : doc.spawn;
      const way = from ? Math.max(0, Math.hypot(place.x - from.x, place.z - from.z) - reachOf(o ?? null) - (lastStep ? reachOf(lastO) : 0)) : 0;
      if (((t - p.at) / 1000) * QUEST.speed < way) fail(429, "a moment: that's a long way from the last one");
      if (!(Number.isFinite(x) && Number.isFinite(z)) || Math.hypot(x - place.x, z - place.z) > reachOf(o ?? null)) fail(409, `go to ${o?.label ?? n?.name ?? "it"} first`);
      // (only the world's steps now are kept: an id that left the quest can't crowd out the rest or the finished mark)
      const ids = new Set(steps.map((s) => s.id));
      const done = [...p.done.filter((id) => ids.has(id)), next.id];
      const all = steps.every((s) => done.includes(s.id));
      const finished = p.finished || all;
      let xp = pays ? score(account, "kitStep", t) || 0 : 0;
      if (pays && all && !p.finished) xp += score(account, "kitQuest", t) || 0;
      q.setProgress.run(account, slug, JSON.stringify(["#", ...done, ...(finished ? ["*"] : [])]), t);
      return { done, xp, finished, pays };
    },
  };
}

/** One brain call at a time for a Send ID (the NPCs' rule too: m.talking), a guest's any time (the template builder). */
async function brainCall(m, who, run) {
  if (!who.account) return run();
  if (m.talking.has(who.account)) fail(409, "one thing at a time: Sendy is still thinking");
  m.talking.add(who.account);
  try {
    return await run();
  } finally {
    m.talking.delete(who.account);
  }
}
const slugParam = (v) => (typeof v === "string" && /^[a-z]{3,20}$/.test(v) ? v : fail(400, "that isn't a world's address"));

/** /api/rh/meta/kit (routes.mjs). `who` is the caller ({ s, account, readOnly }). */
export async function kitRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/kit") return false;
  if (!m.kit) fail(503, "the World Kit isn't open on this chain yet");
  const K = m.kit;
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  const ok = (body) => sendJson(res, 200, body);
  const needId = () => {
    if (!who.account) fail(401, "this needs a Send ID: get one at the ID Office (one transaction)", { needAccount: true });
  };
  const needWrite = () => {
    needId();
    if (who.readOnly) fail(403, "your Send ID is read-only for now");
  };
  /**
   * Whether this player may make a world of their own, and publish one: verified SendRH.com members (owner, 2026-12-13),
   * as the gate says (gate/sendrh-connect.mjs verifiedOf): "ok", or what's left to do: "guest" (no Send ID) | "connect" |
   * "share" | "verify" | "later". @send always may, and so may everyone on a game of your own (no gate). What's
   * already made is never held back: saving, making private and deleting ask for nothing but the world being theirs.
   */
  const standing = async () => {
    if (!who.account) return "guest";
    if (!m.verified || (await m.facts.isOwnerSession(who.s, who.account))) return "ok";
    return (await m.verified(req, who.account).catch(() => "later")) ?? "ok";
  };
  const needVerified = async () => {
    const needVerify = await standing();
    if (needVerify === "later") fail(503, "SendRH didn't answer just now. Try again in a moment.", { needVerify });
    if (needVerify !== "ok") fail(403, "Verify your SendRH account to build your own world.", { needVerify });
  };
  const mayModerate = async () => Boolean(who.account) && ((await m.facts.isOwnerSession(who.s, who.account)) || (await m.facts.isModerator(who.s, who.account)));
  const nameOf = (a) => (a ? m.facts.name(a).catch(() => `Send ID #${a}`) : null);

  /** Whether this Send ID may build in `slug`: its own world, or a community world it's an editor of. */
  const mayBuild = async (slug) => {
    if (!who.account) return false;
    const mod = await mayModerate();
    const role = K.community.isCommunity(slug) ? await K.community.role(slug, who.account, mod) : null;
    const w = K.get(slug, who.account, { moderator: mod, editor: Boolean(role?.editor) });
    return Boolean(w && !w.removed && (role ? role.editor : w.mine));
  };
  if (req.method === "GET" && url.searchParams.get("op") === "img") {
    if (!m.limit(`kitimg:${key}`, 900, MIN)) fail(429, "slow down");
    const p = K.images.get(String(url.searchParams.get("id") ?? ""));
    if (!p) fail(404, "no such picture");
    if (p.removed) fail(410, "this picture was taken down");
    res.writeHead(200, { "content-type": "image/png", "content-length": p.png.length, "x-content-type-options": "nosniff", "cache-control": "public, max-age=604800, immutable", "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin" });
    res.end(p.png);
    return true;
  }
  if (req.method === "POST" && url.searchParams.get("op") === "upload") {
    needWrite();
    if (!m.limit(`kitupload:${key}`, PICS.uploadsPerHour, 60 * MIN)) fail(429, "that's enough pictures for this hour: try again later");
    if (deskBusy()) fail(503, DESK_BUSY); // (said before the body is read)
    const b = await readBody(req, PICS.body);
    const slug = slugParam(b.slug);
    if (!(await mayBuild(slug))) fail(403, "pictures go into a world you can build in");
    if (typeof b.png !== "string") fail(400, "send the picture as png (base64)");
    return ok(await K.images.upload(slug, who.account, Buffer.from(b.png, "base64"))); // (read and written again in the desk's thread, kitimages.mjs)
  }
  if (req.method === "GET") {
    if (!m.limit(`kitget:${key}`, 240, MIN)) fail(429, "slow down");
    const op = url.searchParams.get("op") ?? "list";
    if (op === "images") {
      const slug = slugParam(url.searchParams.get("slug"));
      const mod = await mayModerate();
      const role = K.community.isCommunity(slug) ? await K.community.role(slug, who.account, mod) : null;
      if (!K.get(slug, who.account, { moderator: mod, editor: Boolean(role?.editor) })) fail(404, "there's no world at this address (or it's private)");
      return ok({ images: K.images.list(slug), ...(who.account ? { usage: K.images.usage(who.account) } : {}) });
    }
    if (op === "get") {
      const slug = slugParam(url.searchParams.get("slug"));
      const mod = await mayModerate();
      const role = K.community.isCommunity(slug) ? { ...(await K.community.role(slug, who.account, mod)), staff: mod, account: who.account } : null;
      const w = K.get(slug, who.account, { moderator: mod, editor: Boolean(role?.editor) });
      if (!w) fail(404, "there's no world at this address (or it's private)");
      if (w.removed) fail(410, "this world was taken down by the moderators");
      if (!w.mine && !w.showcase && w.status === "published" && m.limit(`kitvisit:${key}:${slug}`, 1, 6 * 60 * MIN)) K.visited(slug);
      return ok({ ...w, owner: await nameOf(w.owner), publishOpen: K.publishOpen, ...(role ? { role } : {}) });
    }
    if (op === "list") return ok({ ...K.list({ search: url.searchParams.get("q") ?? "", page: Number(url.searchParams.get("page")) || 0 }), publishOpen: K.publishOpen, signedIn: Boolean(who.account), moderator: await mayModerate() });
    if (op === "mine") {
      needId();
      return ok({ worlds: K.mine(who.account), slots: KIT.slots, publishOpen: K.publishOpen, standing: await standing() });
    }
    if (op === "progress") {
      if (!who.account) return ok({ done: [] });
      const slug = slugParam(url.searchParams.get("slug"));
      K.arrive(who.account, slug); // (when this Send ID came to the world: the first step's way is timed from here)
      return ok({ done: K.progress(who.account, slug), judged: true });
    }
    if (["changes", "history", "communities"].includes(op)) return communityRoute(m, req, res, url, who, null).then((x) => x === false ? fail(400, "unknown op") : true);
    if (op === "reports") {
      if (!(await mayModerate())) fail(403, "reports are for the diamond's owner and moderators");
      const list = K.reports();
      return ok({ reports: await Promise.all(list.map(async (r) => ({ ...r, owner: await nameOf(r.owner) }))) });
    }
    throw new HttpError(400, "unknown op");
  }
  if (req.method !== "POST") throw new HttpError(405, "method not allowed");
  const b = await readBody(req, KIT.body);
  // a picture gone: its maker's (or the world's maker's) own; the owner and moderators take any down
  if (b?.op === "imgdel" || b?.op === "imgdown") {
    needWrite();
    const p = K.images.get(String(b.id ?? ""));
    if (!p || p.removed) fail(404, "no such picture");
    if (b.op === "imgdown") {
      if (!(await mayModerate())) fail(403, "taking pictures down is for the diamond's owner and moderators");
      return ok({ removed: K.images.remove(b.id, who.account, text(b.why, 280) || "taken down") });
    }
    if (p.account !== who.account && !(await mayBuild(p.slug))) fail(403, "that picture isn't yours");
    return ok({ removed: K.images.remove(b.id, who.account) });
  }
  // a community world's own ops, and publishing one (its admins')
  if (["edit", "undo", "undoall", "rollback", "lock", "coadmin", "open"].includes(b?.op)) return communityRoute(m, req, res, url, who, b);
  if ((b?.op === "publish" || b?.op === "unpublish") && typeof b.slug === "string" && K.community.isCommunity(b.slug)) {
    const mod = await mayModerate();
    const r = await K.community.role(b.slug, who.account, mod);
    if (!r?.admin) fail(403, "only this world's admins publish it");
    return ok(K.setCommunityStatus(b.slug, b.op));
  }
  switch (b?.op) {
    case "create":
      needWrite();
      await needVerified();
      if (!m.limit(`kitcreate:${key}`, KIT.createsPerDay, DAY)) fail(429, "that's enough new worlds for today");
      return ok(K.create(who.account, { name: b.name, from: typeof b.from === "string" ? slugParam(b.from) : null }));
    case "save":
      needWrite();
      if (!m.limit(`kitsave:${key}`, KIT.savesPerMin, MIN)) fail(429, "saving too fast: wait a moment");
      return ok(K.save(who.account, slugParam(b.slug), b.doc));
    case "publish":
    case "unpublish":
      needWrite();
      if (b.op === "publish") await needVerified();
      if (b.op === "publish" && !m.limit(`kitpub:${key}`, KIT.publishesPerDay, DAY)) fail(429, "that's enough publishing for today");
      return ok(K.setStatus(who.account, slugParam(b.slug), b.op));
    case "delete":
      needWrite();
      return ok(K.remove(who.account, slugParam(b.slug)));
    case "report": {
      const slug = slugParam(b.slug);
      if (!m.limit(`kitreport:${key}`, KIT.reportsPerDay, DAY)) fail(429, "you've sent enough reports for today: a moderator will look");
      // toward hiding the world, one counts from a Send ID the game has known a few days, once a network a world a day:
      // five Send IDs made for the purpose, or five from one line, only queue (the moderators still see every one)
      const seen = who.account ? (m.xp?.seenAt(who.account) ?? null) : null;
      const counts = seen !== null && m.clock() - seen >= KIT.reporterDays * DAY && m.limit(`kitreportnet:${slug}:${netTag(req)}`, 1, DAY);
      return ok(K.report(slug, key, b.reason, { counts }));
    }
    case "step": {
      // a quest step, judged here (a guest plays the loop in their browser: no XP)
      if (!who.account) return ok({ guest: true, xp: 0 });
      if (!m.limit(`kitstep:${key}`, 30, MIN)) fail(429, "slow down");
      const slug = slugParam(b.slug);
      const staff = await mayModerate();
      const role = K.community.isCommunity(slug) ? await K.community.role(slug, who.account, staff) : null;
      const w = K.get(slug, who.account, { editor: Boolean(role?.editor) });
      if (!w || w.removed) fail(404, "no world at that address");
      // XP only in a house world (its steps placed by the game's admins), never to one of its builders
      const pays = Boolean(w.showcase) && w.status === "published" && !w.mine && !role?.editor && !staff;
      return ok(K.step(who.account, slug, w, typeof b.step === "string" ? b.step : "", Number(b.x), Number(b.z), { pays }));
    }
    case "draft": {
      // "Describe it": a description → a first draft (kitbrain.mjs: Claude's plan held to the kit's pieces, or the
      // template builder), through normalise. Nothing is saved here: the editor applies it (Undo takes it back).
      const t = typeof b.text === "string" ? b.text.trim() : "";
      if (!t) fail(400, "describe your world first");
      if ([...t].length > DRAFT.text) fail(400, `at most ${DRAFT.text} characters`);
      if (!m.kitBrain) fail(503, "Describe it isn't open on this chain yet");
      if (!m.limit(`kitdraft:${key}`, who.account ? KIT_BRAIN.draftsPerHour : KIT_BRAIN.guestDraftsPerHour, 60 * MIN)) fail(429, "that's a lot of drafts for one hour: try again a little later");
      return brainCall(m, who, async () => {
        const r = await m.kitBrain.draft({ text: t, player: who.account ? { account: who.account } : null, restricted: Boolean(who.readOnly) });
        if (r.secret) fail(400, SECRET_WARNING);
        return ok({ doc: r.doc, problems: r.problems, brain: r.brain, reason: r.reason ?? null, note: r.note ?? null });
      });
    }
    case "ask": {
      // Ask Sendy, the building helper: read-only (it answers and points at a panel or a piece; the world is data)
      const question = typeof b.question === "string" ? b.question.trim() : "";
      if (!question) fail(400, "ask me something first");
      if ([...question].length > KIT_BRAIN.question) fail(400, `at most ${KIT_BRAIN.question} characters`);
      if (!m.kitBrain) fail(503, "Sendy's helper isn't open on this chain yet");
      if (!m.limit(`kitask:${key}`, who.account ? KIT_BRAIN.asksPerMin : KIT_BRAIN.guestAsksPerMin, MIN)) fail(429, "one question at a time: give me a moment");
      return brainCall(m, who, async () => ok(await m.kitBrain.ask({ question, player: who.account ? { account: who.account } : null, restricted: Boolean(who.readOnly), doc: b.doc && typeof b.doc === "object" && !Array.isArray(b.doc) ? b.doc : null })));
    }
    case "takedown":
    case "restore":
    case "dismiss": {
      if (!(await mayModerate())) fail(403, "only the diamond's owner and moderators can do that");
      const slug = slugParam(b.slug);
      if (b.op === "takedown") return ok(K.takedown(slug, who.account, b.why));
      return ok(b.op === "restore" ? K.restore(slug) : K.dismiss(slug));
    }
    default:
      throw new HttpError(400, "unknown op");
  }
}
