/**
 * Is a game of yours still on? (The pages' "Rejoin" bar: public/js/engine/rejoin.js; the places themselves are kept by each
 * game: keep.mjs.) POST /api/rh/meta/mygame { games: [{ game, code, seat, token }] } (the places this browser remembers; a
 * Send ID's are found without them) → { game: { code, game, name, emoji, href } | null, over: [codes that are no more] }.
 * Only a game under way counts, and only to its own player: a code alone says nothing.
 */
import { readBody, sendJson } from "../sendrh/util.mjs";
import { SPORT_PAGES } from "../public/js/routes.js";
import { RULES } from "../public/js/meta/sports/rules/index.js";

const PLAIN = { soccer: "soccer match", football: "football game", hoops: "basketball game", tennis: "tennis match", slugger: "baseball game", bowling: "bowling game", hockey: "hockey game", volley: "volleyball match" };

/** The game `account` (or a remembered seat) is in the middle of. m: the meta server ({ sports, racing, skiing, surfing, climbing, colosseum, tournaments }). */
export function myGame(m, account, games = []) {
  const list = (Array.isArray(games) ? games : []).slice(0, 8).filter((g) => g && typeof g.code === "string" && typeof g.token === "string");
  const over = [], of = (kind) => list.filter((g) => (Object.hasOwn(SPORT_PAGES, g.game) ? "sports" : g.game) === kind);
  const look = (kind, srv, say) => {
    if (!srv) return null;
    let best = null;
    for (const g of [...of(kind), null]) {
      if (!g && !account) continue;
      const at = srv.seatOf(g ? 0 : account, g?.code, g?.token);
      if (g && !at) over.push(g.code);
      if (at?.live && at.away) best ??= { code: at.code, ...say(at) };
    }
    return best;
  };
  const found =
    // (a tournament first: its page leads on to the game it's playing)
    look("tournaments", m.tournaments, (a) => ({ game: "tournaments", name: "tournament", emoji: "🏆", href: `/tournaments?party=${a.code}` })) ??
    look("sports", m.sports, (a) => ({ game: a.sport, name: PLAIN[a.sport] ?? "match", emoji: RULES[a.sport]?.SPORT.emoji ?? "🏟️", href: `/${SPORT_PAGES[a.sport]}?party=${a.code}` })) ??
    look("racing", m.racing, (a) => ({ game: "racing", name: "race", emoji: "🏎️", href: `/racing?party=${a.code}` })) ??
    look("skiing", m.skiing, (a) => ({ game: "skiing", name: "winter sports race", emoji: "⛷️", href: `/skiing?party=${a.code}` })) ??
    look("surfing", m.surfing, (a) => ({ game: "surfing", name: "surf heat", emoji: "🏄", href: `/surfing?party=${a.code}` })) ??
    look("climbing", m.climbing, (a) => ({ game: "climbing", name: "climbing race", emoji: "🧗", href: `/climbing?party=${a.code}` })) ??
    look("colosseum", m.colosseum, (a) => ({ game: "colosseum", name: "fight", emoji: "⚔️", href: `/colosseum?party=${a.code}` }));
  return { game: found ?? null, over };
}

export async function mygameRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/mygame") return false;
  if (req.method !== "POST") return sendJson(res, 405, { error: "POST only" }), true;
  const b = await readBody(req, 4096);
  sendJson(res, 200, myGame(m, who.account, b?.games));
  return true;
}
