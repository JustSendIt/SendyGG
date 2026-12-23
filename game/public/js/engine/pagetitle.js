// A page title for every route (the interface audit, 2026-12-08: every page of the app read "Sendy Universe" in the tab,
// in the history list and to a screen reader on each change of page). The page's own name first, then the game's:
// "The Ledger Bank · Sendy Universe". Pure: main.js sets document.title with it on every route;
// game/meta/test/shell-fixes.test.mjs checks it.
export const SITE = "Sendy Universe";

/**
 * The title for a route. `head` is the route's first word ("world", "loc", "about", "map", "launch", a land's word, the
 * World Kit's hub…), `rest` what follows it; `names` gives the names the caller knows: { place(id), land(id), kit, admin }.
 */
export function titleFor({ head, rest = [], land = null, kit = false, admin = false, names = {} } = {}) {
  let page = "";
  if (land) page = names.land?.(land) ?? "";
  else if (admin) page = "World Kit queue";
  else if (kit) page = "World Kit";
  else if (head === "loc") page = names.place?.(rest[0]) ?? "";
  else if (head === "about") page = rest[0] === "paper" ? "White paper" : "About";
  else if (head === "map") page = "Map";
  else if (head === "launch") page = "Launch pad";
  else if (head === "playground") page = "Playground";
  page = String(page ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (/^the /.test(page)) page = `The ${page.slice(4)}`; // (a name kept in lower case for the middle of a sentence)
  return page && page !== SITE ? `${page} · ${SITE}` : SITE;
}
