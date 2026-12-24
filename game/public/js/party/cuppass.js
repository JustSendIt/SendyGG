// The game Send Tournaments sent this tab to (tournaments/main.js keeps it, party/cup.js reads it back): kept in this tab
// alone, and good on that game's own page alone. Its pass goes with the game's socket (?cup=), so its server knows whose
// seat this is (game/meta/cupgame.mjs). No import: the pages' own sockets load it.
const KEY = "send.cup";
/** { code, token, seat (the tournament's), pass, path, game, party (the game's own code) } */
export function keepCup(c) {
  try {
    if (c) sessionStorage.setItem(KEY, JSON.stringify(c));
    else sessionStorage.removeItem(KEY);
  } catch {}
}
/** The tournament's game this page is, or null. */
export function cupHere() {
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    return c?.pass && c.path === location.pathname ? c : null;
  } catch {
    return null;
  }
}
/** A game socket's address, with the pass on a tournament's game. */
export function cupUrl(url) {
  const c = cupHere();
  return c && !url.includes("/tournaments") ? `${url}${url.includes("?") ? "&" : "?"}cup=${encodeURIComponent(c.pass)}` : url;
}
/** `go` at once; on a tournament's game once its loading screen is away (20 s at most), so a game starts when everyone can see it. */
export function whenUp(go) {
  if (!cupHere() || !window.SendyLoading?.isOpen) return go();
  const t0 = performance.now(), look = setInterval(() => {
    if (window.SendyLoading?.isOpen && performance.now() - t0 < 20_000) return;
    clearInterval(look);
    go();
  }, 150);
}
