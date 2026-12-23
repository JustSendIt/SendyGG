// playtest.mjs steps for the zen score on the realm's routes: the score plays there too, in that area's (or the
// Sendlands region's) mood, and the realm's own sounds reach it. /kingdomfields, /colosseum and /citadel open in the
// Universe's land mode now (a guest press, then the area's music name, e.g. "fields" → meadow); a page that still has
// the old realm HUD (#musicBtn, the 🎵 button stepping on → quiet → off) is pressed there and its button cycled.
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/kingdomfields --script game/tools/zen-realm-steps.js
//   (an old realm page: --init a file that puts a guest hero in localStorage.realm_character)
await until(() => window.__world3d || window.__citadel || window.meta || [...document.querySelectorAll("button")].some((b) => /Explore as a guest/.test(b.textContent)), 60000);
const btn = document.getElementById("musicBtn");
const guest = [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent));
if (btn) await press(btn); // a real press here too (each page needs its own), and the 🎵 button steps the volume
else if (guest) await press(guest);
else await press("body");
if (!btn) await until(() => window.meta && window.meta.player, 120000);
const { Zen } = await import("/js/engine/zen.js");
const sfx = await import("/js/sfx.js");
await until(() => Zen.info().phrases > 0, 30000);
await sleep(4000);
const after = { music: sfx.getVolume().music, title: btn?.title };
if (btn) { await press(btn); await press(btn); } // quiet → off → on again
const h0 = Zen.info().heat;
if (btn) {
  const { sfx: realmSfx } = await import("/realm/world3d/sfx.js");
  for (let i = 0; i < 5; i++) { realmSfx("hit", 0.6); await sleep(150); }
} else for (let i = 0; i < 5; i++) { sfx.SFX.play("hit"); await sleep(150); }
return { path: location.pathname, area: window.REALM?.here?.area, info: Zen.info(), button: btn ? after : null, cycled: btn ? { music: sfx.getVolume().music, title: btn.title } : null, heatRose: Zen.info().heat > h0 };
