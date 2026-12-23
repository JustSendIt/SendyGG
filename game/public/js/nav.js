// The page's address (routes.js): one word of letters, the rest in history.state. go() is what `location.hash = ...`
// used to be; main.js routes on "routechange" (go, reroute) and popstate (back and forward). An old #route in the
// address (a bookmark, a shared link, a tool that still sets location.hash) is turned into its path, in place.
import { hashRoute, pathOf, routeOf } from "./routes.js";

const HANDOFF = "route.next"; // sessionStorage: the state a page hands the next page it opens (realm/realm.js too)

/**
 * The route the address shows ("home", "world", "loc/forge/play", ...), null on no page of the game. "home" is sendy.gg/
 * itself: the sign-in, then the launch pad on the page (engine/home.js; the owner, 2026-12-08), never a world under it.
 * The Playground (/playground, meta/worlds.js: the islands) is the 3D world too, so it reads as "world" here (main.js tells it apart).
 */
export function here() {
  const r = routeOf(location.pathname, history.state);
  return r === "playground" ? "world" : r;
}

// the 3D world's own word in this tab: "world", or "playground" once the Playground is the world here (main.js)
let worldWord = "world";
/** Which islands this tab's 3D world is (main.js, as it loads one): go("world") goes back to that one. */
export const setWorldWord = (w) => (worldWord = w);
/** That word now (engine/questline.js: the chapters are the Playground's). */
export const worldWordNow = () => worldWord;

const sameState = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/**
 * Opens `route`; `replace` takes the place of this step in the history instead of adding one. "world" is the 3D world
 * this tab plays in (the Playground's page there); `exact` takes it at its word (Sendy Universe from the Playground).
 */
export function go(route, { replace = false, exact = false } = {}) {
  if (route === "world" && !exact) route = worldWord;
  // AirDrop Parties have no page: their sheet opens over the front door (main.js)
  const party = /^loc\/party(?:\/([^/]+))?/.exec(String(route));
  if (party) return void dispatchEvent(new CustomEvent("routechange", { detail: { party: party[1] ?? "codex" } }));
  const to = pathOf(route);
  if (!to) return;
  const url = to.path + location.search;
  if (location.pathname + location.search === url && sameState(history.state, to.state) && !location.hash) return;
  if (replace) history.replaceState(to.state, "", url);
  else history.pushState(to.state, "", url);
  dispatchEvent(new Event("routechange"));
}

/** Routes again where the page already is (a new character: every place reads for them). */
export const reroute = () => dispatchEvent(new CustomEvent("routechange", { detail: { force: true } }));

/** Hands `state` to the page at `path`, opened next in this tab (a page the router doesn't draw: the realm's). */
export function handOff(path, state) {
  try {
    sessionStorage.setItem(HANDOFF, JSON.stringify({ path, state, at: Date.now() }));
  } catch {}
}

/**
 * Puts the address in its clean form, before the first route: an old #route becomes its path, and the state a page
 * handed over (handOff) joins history.state. Returns true when the address changed.
 */
export function tidyAddress() {
  let changed = false;
  try {
    const next = JSON.parse(sessionStorage.getItem(HANDOFF) ?? "null");
    sessionStorage.removeItem(HANDOFF);
    if (next && next.path === location.pathname && Date.now() - next.at < 60_000) {
      history.replaceState({ ...(history.state ?? {}), ...next.state }, "", location.pathname + location.search + location.hash);
      changed = true;
    }
  } catch {}
  const old = hashRoute(location.hash);
  if (old && old.split("/")[1] !== "party") {
    const to = pathOf(old);
    if (to) {
      history.replaceState(to.state, "", to.path + location.search);
      changed = true;
    }
  }
  return changed;
}

/** A link inside the page (<a href="/forge">) routes in place, as go() does; a new tab or window is the browser's. */
export function routeLinks() {
  addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin) return;
    const route = routeOf(a.pathname, null);
    if (!route) return;
    e.preventDefault();
    go(route);
  });
}
