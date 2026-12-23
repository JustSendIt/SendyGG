/**
 * Sendy's Universe: the NPCs' HTTP routes under /api/rh/npc (UNIVERSE.md §7).
 *
 *   GET    /api/rh/npc                    the Universe's roster: { brain, npcs: [{ id, name, title, home, blurb, portrait }] }
 *   GET    /api/rh/npc?land=<id>          a land's own (npcs.json home.land: the Sendlands' is "citadel"), each with its
 *                                         called, dress and barks too (its page dresses them and barks their lines:
 *                                         social/npcs.js)
 *   POST   /api/rh/npc/<id>/talk {text}   Server-Sent Events: `data: {"d":"…"}` deltas, then
 *                                         `data: {"done":true,"mood":…,"brain":…}`. A `data: {"reset":true}`
 *                                         means "clear what this reply showed so far" (a refusal or a
 *                                         failure after some text; the replacement follows as deltas).
 *   GET    /api/rh/npc/<id>/memory        what it noted about you
 *   DELETE /api/rh/npc/<id>/memory        forgets it
 *   GET    /api/rh/npc/<id>/lessons       its lessons, each `status: "pending" | "approved"` (the diamond's owner or a
 *                                         moderator)
 *   POST   /api/rh/npc/<id>/lessons/<n>   approves one (the same): only an approved lesson reaches a prompt
 *   DELETE /api/rh/npc/<id>/lessons/<n>   drops one (the same)
 *   GET    /api/rh/npc/lessons            every NPC's lessons for the review screen (social/lessons.js):
 *                                         { allowed: true, brain, npcs: [{ id, name, lessons }] } for the owner or a
 *                                         moderator, { allowed: false } for anyone else (so the client knows whether
 *                                         to show the screen without a refusal in the console)
 *
 * Limits: a question is at most 500 characters; 12 a minute per Send ID (60 a minute for all guests
 * on one address), one reply at a time per Send ID. The words of a talk are never logged or stored:
 * only a Send ID's own replies stay in memory, for 30 minutes (brain.mjs).
 */
import { HttpError, MIN, fail, ipTag, readBody, sendJson } from "../../sendrh/util.mjs";
import { caller } from "../routes.mjs";

export const QUESTION_MAX = 500;
const ip = (req) => ipTag(req); // a day-keyed tag of the caller's address, never the address (sendrh/util.mjs)

/** Handles /api/rh/npc...; answers false for any other path. `m` is one net's meta half (index.mjs). */
export async function npcRoute(m, req, res, url) {
  const p = url.pathname;
  if (p !== "/api/rh/npc" && !p.startsWith("/api/rh/npc/")) return false;
  if (req.method === "GET" && (p === "/api/rh/npc" || p === "/api/rh/npc/")) return sendJson(res, 200, m.brain.roster({ land: /^[a-z0-9]{1,24}$/.test(url.searchParams.get("land") ?? "") ? url.searchParams.get("land") : null }));
  if (p === "/api/rh/npc/lessons") {
    if (req.method !== "GET") fail(405, "method not allowed");
    const who = await caller(m, req);
    if (!who.account || !(await mayReview(m, who))) return sendJson(res, 200, { allowed: false });
    const roster = m.brain.roster({ all: true }); // (every NPC's, a land's too)
    return sendJson(res, 200, { allowed: true, brain: roster.brain, npcs: roster.npcs.map((n) => ({ id: n.id, name: n.name, lessons: m.memory.lessons(n.id) })) });
  }
  const r = /^\/api\/rh\/npc\/([a-z0-9]+)\/(talk|memory|lessons)(?:\/(\d+))?$/.exec(p);
  if (!r) fail(404, "no such NPC route");
  const npc = m.brain.npc(r[1]);
  if (!npc) fail(404, "no such NPC");
  const [, , what, n] = r;

  if (what === "talk" && req.method === "POST" && !n) return talk(m, npc, req, res);

  const who = await caller(m, req);
  if (!who.account) fail(401, "this needs a Send ID", { needAccount: true });
  if (what === "memory" && !n) {
    if (req.method === "GET") return sendJson(res, 200, { npc: npc.id, notes: m.memory.notes(npc.id, who.account) });
    if (req.method === "DELETE") return sendJson(res, 200, { ok: true, forgot: m.memory.forget(npc.id, who.account) });
  }
  if (what === "lessons") {
    if (!(await mayReview(m, who))) fail(403, "lessons are for the diamond's owner and moderators");
    if (req.method === "GET" && !n) return sendJson(res, 200, { npc: npc.id, lessons: m.memory.lessons(npc.id) });
    if (req.method === "DELETE" && n) {
      if (!m.memory.deleteLesson(npc.id, Number(n))) fail(404, "no such lesson");
      m.log(`npc ${npc.id}: lesson ${n} removed by Send ID #${who.account}`);
      return sendJson(res, 200, { ok: true });
    }
    // approving: from now on the NPC may bring it up with everyone (a lesson reaches no prompt before this)
    if (req.method === "POST" && n) {
      if (!m.memory.approveLesson(npc.id, Number(n))) fail(404, "no such lesson");
      m.log(`npc ${npc.id}: lesson ${n} approved by Send ID #${who.account}`);
      return sendJson(res, 200, { ok: true, status: "approved" });
    }
  }
  fail(405, "method not allowed");
}

/** The diamond's owner or a moderator: who may read, approve and drop the NPCs' lessons. */
const mayReview = async (m, who) => (await m.facts.isOwnerSession(who.s, who.account)) || (await m.facts.isModerator(who.s, who.account));

async function talk(m, npc, req, res) {
  const b = await readBody(req, 8 * 1024);
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text) fail(400, "say something first");
  if (text.length > QUESTION_MAX) fail(400, `at most ${QUESTION_MAX} characters`);
  const who = await caller(m, req);
  if (who.account) {
    if (!m.limit(`npctalk:${who.account}`, 12, MIN)) fail(429, "one thing at a time: give them a moment");
    if (m.talking.has(who.account)) fail(409, "you're already talking to someone");
  } else if (!m.limit(`npctalk:ip:${ip(req)}`, 60, MIN)) fail(429, "the NPCs need a breather: try again in a minute");
  const player = who.account ? { account: who.account, name: await m.facts.name(who.account) } : null;

  const abort = new AbortController();
  let finished = false;
  res.on("close", () => !finished && abort.abort());
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no", connection: "keep-alive" });
  const event = (obj) => !res.writableEnded && res.write(`data: ${JSON.stringify(obj)}\n\n`);
  if (who.account) m.talking.add(who.account);
  try {
    const r = await m.brain.talk(npc, {
      player,
      restricted: !!who.readOnly,
      text,
      emit: (d) => d && event({ d }),
      reset: () => event({ reset: true }),
      signal: abort.signal,
    });
    event({ done: true, mood: r.mood, brain: r.brain });
  } catch (e) {
    if (!(e instanceof HttpError)) m.log(`npc ${npc.id}: talk failed (${e?.constructor?.name ?? "error"})`);
    event({ reset: true });
    event({ d: npc.offline.unknown });
    event({ done: true, mood: "neutral", brain: "offline" });
  } finally {
    finished = true;
    if (who.account) m.talking.delete(who.account);
    res.end();
  }
}
