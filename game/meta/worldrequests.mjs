/**
 * "Want your own world?": what someone asks for on sendy.gg/customworlds (the owner, 2026-12-12: "Now, just for
 * interest": a short form with their budget, no prices on the page, and no orders or payment yet).
 *
 *   POST /api/rh/meta/worldrequest {community, contact, idea, budget}   { ok: true }
 *
 * Nothing on the site ever gives one back, to anybody: there is no GET. The owner's are read on this machine with
 * `node game/tools/world-requests.mjs`. The words are one sealed value (the save's keyring, sendrh/atrest.mjs), kept
 * REQUESTS.keepDays days and then deleted; who sent it is never kept (no Send ID, no address: the daily limit's tag
 * is in this process's memory only).
 */
import { memKeyring } from "../sendrh/keyring.mjs";
import { DAY, HOUR, fail, ipTag, rateLimiter, readBody, sendJson } from "../sendrh/util.mjs";
import { secretIn } from "./text.mjs";
import { BUDGETS, LIMITS } from "../public/js/customworlds/fields.js";

export const REQUESTS = { perDay: 3, perDayAll: 60, keepDays: 180, keepMax: 2000 };
export const REQUESTS_SCHEMA = `
-- someone asking for a world of their own (worldrequests.mjs): body is their words, sealed; kept 180 days
CREATE TABLE IF NOT EXISTS world_requests (id INTEGER PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL);
`;

// (control characters, the escapes a terminal would act on, and the marks that turn text around: it is read in one)
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const words = (v, max) => String(v ?? "").slice(0, max * 4).normalize("NFC").replace(/\r\n?/g, "\n").replace(HIDDEN, " ").replace(/[ ]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max).trim();
const line = (v, max) => words(String(v ?? "").slice(0, max * 4).replace(/\s+/g, " "), max);

export function createWorldRequests({ db, clock = Date.now, keys = memKeyring(db.file), limit = rateLimiter(clock), log = () => {} }) {
  db.exec(REQUESTS_SCHEMA);
  const q = {
    add: db.prepare("INSERT INTO world_requests (body, at) VALUES (?, ?)"),
    all: db.prepare("SELECT * FROM world_requests ORDER BY id"),
    old: db.prepare("DELETE FROM world_requests WHERE at < ?"),
    count: db.prepare("SELECT COUNT(*) AS n FROM world_requests"),
  };
  let timer = null;
  const prune = () => Number(q.old.run(clock() - REQUESTS.keepDays * DAY).changes);
  return {
    limits: REQUESTS,
    /** One request, checked and kept: { ok }. `tag` is the visitor's for today. Throws an HttpError whose words are for them. */
    add(tag, b = {}) {
      if (line(b.website, 200)) return { ok: true }; // (a box no person sees: whatever filled it in is told yes, and nothing is kept)
      const r = { community: line(b.community, LIMITS.community), contact: line(b.contact, LIMITS.contact), idea: words(b.idea, LIMITS.idea), budget: BUDGETS.some((x) => x.id === b.budget) ? b.budget : null };
      if (secretIn([b.community, b.contact, b.idea].join("\n"))) fail(400, "That looks like a private key or a recovery phrase, so it wasn't sent. Never share it with anyone.");
      if (r.community.length < 2) fail(400, "Tell us your community's or brand's name.", { field: "community" });
      if (r.contact.length < 4) fail(400, "Tell us how to reach you: an email, or your name on X, Telegram or Discord.", { field: "contact" });
      if (r.idea.length < 10) fail(400, "Say a little more about the world you'd like.", { field: "idea" });
      if (!r.budget) fail(400, "Pick a budget. \"Not sure yet\" is fine.", { field: "budget" });
      prune();
      if (q.count.get().n >= REQUESTS.keepMax) fail(503, "The list is full for now. Please try again another day.");
      if (!limit(`worldreq:${tag}`, REQUESTS.perDay, DAY)) fail(429, "You've already sent a few today, and we have them. Try again tomorrow.");
      if (!limit("worldreq:all", REQUESTS.perDayAll, DAY)) fail(429, "That's a lot of requests for one day. Please try again tomorrow.");
      const id = Number(q.add.run(keys.seal(JSON.stringify(r)), clock()).lastInsertRowid);
      log(`worlds: request ${id}`); // (never its words)
      return { ok: true };
    },
    /** Every one kept, oldest first, opened; one no key opens has null words. For the owner's tool, never a page. */
    list: () => readRequests(db, keys, q.all.all()),
    prune,
    /** Deletes the old ones now, and every hour. */
    start() {
      if (timer) return;
      prune();
      timer = setInterval(() => {
        try {
          prune();
        } catch (e) {
          log(`worlds: requests: ${e.message}`);
        }
      }, HOUR);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}

/** The rows of `world_requests` opened with the save's keyring. */
export function readRequests(db, keys, rows = db.prepare("SELECT * FROM world_requests ORDER BY id").all()) {
  return rows.map((r) => {
    let w = null;
    try {
      w = JSON.parse(keys.open(r.body) ?? "null");
    } catch {}
    return { id: r.id, at: r.at, community: w?.community ?? null, contact: w?.contact ?? null, idea: w?.idea ?? null, budget: w?.budget ?? null };
  });
}

/** POST /api/rh/meta/worldrequest. False for any other path. */
export async function worldRequestRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/worldrequest") return false;
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!m.worldRequests) fail(503, "This form isn't open right now.");
  if (who.banned) fail(403, "This Send ID can't send one.");
  const tag = ipTag(req);
  if (!m.limit(`worldreqtry:${tag}`, 30, HOUR)) fail(429, "That's a lot of tries. Give it an hour.");
  return sendJson(res, 200, m.worldRequests.add(tag, await readBody(req, 16 * 1024))), true;
}
