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
//   SendyPad.cut       true: this page was opened by a party's address from outside, and the code was taken off it
// and window.SendyVR: when a headset's browser said VR may go on here (ms; js/vr/boot.js carry()).
(() => {
  if (typeof window === "undefined" || window.SendyPad) return;
  const HOP = "launch.hop"; // the app's own reload or page change, by time (main.js, update.js, golf, the realm's sea)
  const TO = "launch.to"; // where an old /launch went on to
  const OFF = "launch.off"; // the playtests (tools/playtest.mjs sets it unless --launch)
  const HERE = "party.here"; // the party this tab's address last carried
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

  // Parties are joined by their code, never by a link (owner, 2026-12-28: "Remove sending links for party invites, only
  // allow users to send the code to join a party"). The game's own pages still hand a party on in the address (an
  // invite's Join, a tournament's next game, Rejoin, a reload, the way back from sendrh.com), so one is kept only when
  // this tab got it from sendy.gg; from anywhere else it's taken off before any script reads it.
  const partyIn = (q) => q.get("party") ?? q.get("watch");
  function codeOnly() {
    try {
      const q = new URLSearchParams(location.search), code = partyIn(q);
      if (!code) return false;
      const nav = performance.getEntriesByType("navigation")[0]?.type;
      if (String(document.referrer ?? "").startsWith(`${location.origin}/`) || nav === "reload" || nav === "back_forward" || store.get(HERE) === code) return store.set(HERE, code), false;
      q.delete("party");
      q.delete("watch");
      const rest = String(q);
      history.replaceState(history.state, "", location.pathname + (rest ? `?${rest}` : "") + (location.hash ?? ""));
      return true;
    } catch {
      return false;
    }
  }
  const cut = codeOnly();
  // (a page may put its party in the address after it opens: the Colosseum does)
  try {
    addEventListener("pagehide", () => {
      const code = partyIn(new URLSearchParams(location.search));
      if (code) store.set(HERE, code);
    });
  } catch {}

  // In a headset VR goes on from one page of ours to the next if the new page says yes: the browser says once that it may,
  // in the page's first moments (a Quest 3S: 4 ms in), and a page that isn't listening yet has missed it. So it's heard
  // here, before anything else loads, and answered by VR's own small file (js/vr/boot.js), not by the page once its world
  // is up. Only where VR was on a page ago: listening at all wakes a computer's VR.
  try {
    if (store.get("send.vr.on") === "1")
      navigator.xr.addEventListener("sessiongranted", () => {
        window.SendyVR = performance.now();
        const go = () => {
          if (document.readyState === "loading") return; // (an import() before the page's import map is read would break the map)
          document.removeEventListener("readystatechange", go);
          if (document.querySelector('html:not([data-novr]) script[type="importmap"]')) import("/js/vr/boot.js").then((m) => m.carry()).catch(() => {}); // (a page with no 3D has none: VR ends there. `data-novr` is for one VR can't play: none, now)
        };
        document.addEventListener("readystatechange", go);
        go();
      });
  } catch {}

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

  window.SendyPad = { cut, DIRECT, needed, check, off, hop, to, go, via, away, forget: () => store.del(TO) };
})();
