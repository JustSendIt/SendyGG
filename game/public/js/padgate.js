// The launch pad lives at sendy.gg/ (the owner, 2026-12-08: "make the main sendy.gg the page that we had before with the
// login and sendmas designs and add in the launcher on that page not as a pop up, then take the user to the other world
// routes from the launcher"): the sign-in, then the pad on the page itself (engine/home.js), and from it each world's
// own route. No page asks for the pad on the way in any more (before, 2026-12-04 to 12-08: every new tab, reload and
// sign-in got it first, over the world loading): a link, a bookmark, an invite or a reload opens its page straight away.
//
// A classic script and a module both (no import/export), like loading.js, still loaded first thing in every game page's
// <head> (game/meta/test/padgate.test.mjs): the pages outside the app (golf, every sport, the Kingdom Realm's hub and
// sea) with `data-away`, which no longer sends them anywhere. What's left of it:
//   SendyPad.check()   false: no page load gets the pad first (kept for the pages that still ask)
//   SendyPad.off()     the playtests' switch (tools/playtest.mjs sets it unless --launch): / opens the world, as before
//   SendyPad.hop()     the app's own reload or page change is next (a new build, another world; read by nobody now)
//   SendyPad.to()      where an old /launch was sent on to: { path, search, hash } or null
//   SendyPad.go(to)    on to it (location.replace)
//   SendyPad.via(to)   to a page of its own (the About page's way back): straight there now
(() => {
  if (typeof window === "undefined" || window.SendyPad) return;
  const HOP = "launch.hop"; // the app's own reload or page change, by time (main.js, update.js, golf, the realm's sea)
  const TO = "launch.to"; // where an old /launch went on to
  const OFF = "launch.off"; // the playtests (tools/playtest.mjs sets it unless --launch)
  /** Words that never had the pad first: the guide, the whitepaper, the pad's old page. */
  const DIRECT = ["about", "whitepaper", "launch"];

  const store = {
    get(k) {
      try {
        return sessionStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set(k, v) {
      try {
        sessionStorage.setItem(k, v);
      } catch {}
    },
    del(k) {
      try {
        sessionStorage.removeItem(k);
      } catch {}
    },
  };

  /** Whether a page load gets the pad first (pure: tests call it): never now, whatever brought the player there. */
  const needed = () => false;
  const check = () => needed();
  const off = () => store.get(OFF) === "1";
  const hop = () => store.set(HOP, String(Date.now()));

  function to() {
    try {
      const t = JSON.parse(store.get(TO) ?? "null");
      return t && typeof t.path === "string" && /^\/[a-z]*$/.test(t.path) ? { path: t.path, search: String(t.search ?? ""), hash: String(t.hash ?? "") } : null;
    } catch {
      return null;
    }
  }

  /** On to `t` (location.replace: no step in the history), else sendy.gg/ and its pad. */
  function go(t = to()) {
    store.del(TO);
    hop();
    location.replace(t ? t.path + t.search + t.hash : "/");
  }

  /** To a page of its own ({ path, search, hash }): straight there (it went by /launch while the pad came first). */
  function via(t) {
    const path = String(t?.path ?? "").toLowerCase();
    location.assign(/^\/[a-z]*$/.test(path) ? path + String(t.search ?? "") + String(t.hash ?? "") : "/");
  }

  /** A page outside the app (`data-away`): it used to go by /launch first; it opens straight away now. */
  const away = () => check();

  window.SendyPad = { DIRECT, needed, check, off, hop, to, go, via, away, forget: () => store.del(TO) };
})();
