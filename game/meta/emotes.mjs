/**
 * Emotes: the server half (contracts/sendlings/EMOTES.md). Emotes are items now (the owner, 2026-12-05): today's
 * sixteen are ledger items, and a Sendling wears six of them in its own emote slots. A Send ID's starter set (the six
 * world emotes and Grin) is its own free move, relayed like any other (emotesClaimStarter); the Sendy emotes a player
 * earns in the game (the Starter Pass, its day-7 chest, the shard shop: engine/meta.js, kept in the player's progress)
 * only the operator gives (emotesGive), each type once per Send ID, so nobody loses an emote they had before.
 *
 *   POST /api/rh/meta/emotes/give {emotes: [name…]}   the Sendy emotes your page has unlocked, given to your Send ID as
 *                                                     items (those given before are skipped): { given: [name…] }
 */
import { ALL_EMOTES, SENDY_EMOTES } from "../public/js/meta/social/emote-list.js";
import { MIN, fail, readBody, sendJson } from "../sendrh/util.mjs";

/** An emote's type on the chain: its place in ALL_EMOTES, from 1 (EmotesInit made them in that order). */
export const emoteTypeOf = (name) => ALL_EMOTES.indexOf(name) + 1;

/** @param o.chain the net's SendRH chain (view, send, has, deployed) */
export function createEmotes({ chain, clock = Date.now, log = () => {} }) {
  let deployed = null; // { at, ok }
  async function ready() {
    const t = clock();
    if (deployed && t - deployed.at < MIN) return deployed.ok;
    let ok = false;
    try {
      ok = chain.has("emotesGive") && (await chain.deployed("emotesAccountOf"));
    } catch {}
    deployed = { at: t, ok };
    return ok;
  }
  /** Gives Send ID `account` the Sendy emotes of `names` it was never given: { given: [name…], hash? }. */
  async function give(account, names) {
    const want = [...new Set(names)].filter((n) => SENDY_EMOTES.includes(n)).map(emoteTypeOf);
    if (!want.length || !(await ready())) return { given: [] };
    const r = await chain.view("emotesAccountOf", [account]);
    const had = BigInt(r.given ?? r[1] ?? 0);
    const todo = want.filter((t) => ((had >> BigInt(t)) & 1n) === 0n);
    if (!todo.length) return { given: [] };
    const hash = await chain.send("emotesGive", [account, todo]);
    const given = todo.map((t) => ALL_EMOTES[t - 1]);
    log(`emotes: Send ID #${account} got ${given.join(", ")} (${hash})`);
    return { given, hash };
  }
  return { ready, give };
}

export async function emotesRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/emotes/give") return false;
  const E = m.emotes;
  if (!E) fail(503, "Emotes aren't on this chain yet");
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!(who.account > 0)) fail(401, "sign in: emotes go to a Send ID");
  if (!m.limit(`emotes:give:a${who.account}`, 6, MIN)) fail(429, "slow down");
  const body = await readBody(req, 2048);
  const names = Array.isArray(body?.emotes) ? body.emotes.slice(0, 32).map(String) : [];
  sendJson(res, 200, await E.give(who.account, names));
  return true;
}
