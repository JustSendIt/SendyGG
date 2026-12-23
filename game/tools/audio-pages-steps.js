// playtest.mjs steps: is this page ever silent? (owner, 2026-12-06: "make sure there is music and natural game sounds
// in all of the games servers. None should just be silent. And allow users to easily turn off the music and the game
// sounds separately or simply mute all sounds in all games.") On any of the game's pages (the Universe and its lands,
// the realm's hub and sea, golf, racing, each sport, a kit world, the launch pad): one real press (the first press lets
// audio start; a guest where there is a title), then it listens for a while and reports:
//   music     the zen score: its mood and phrases played, the music bus's level (an analyser)
//   sounds    every sound name the page played (sfx.js tapSound: SFX, Chip, the realm's) and the game sounds' level
//   nature    the world around the music (water, wind, birds) running
//   title     where a title shows first: its own 🔊 pressed, the controls opening over it
//   controls  the 🔊 button a player can press (on top: not under an overlay), and the three switches working: music off (the score gated, the music bus
//             silent), game sounds off (the sounds bus silent), mute all (everything silent), then back as it was
// window.AUDIO_WAIT (ms, default 12000) sets how long it listens; window.AUDIO_PRESS a selector to press first.
//   node game/tools/playtest.mjs --url http://localhost:PORT/golf --script game/tools/audio-pages-steps.js
const out = { path: location.pathname };
const names = new Map();
const sfx = await import("/js/sfx.js");
sfx.onSound((n) => names.set(n, (names.get(n) ?? 0) + 1));
// the first press: a guest on a title, the page's own start button if asked, else the page itself
const guest = await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 8000);
// the 🔊 a player can press: drawn, and on top at its middle (an overlay over the HUD's, like the launch pad, hides it)
const reachable = (b) => {
  const r = b.getBoundingClientRect();
  if (!r.width || getComputedStyle(b).visibility === "hidden") return false;
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!at && (at === b || b.contains(at));
};
if (guest) {
  // the title plays its music too: its own 🔊 (the HUD's is hidden under it), pressed and closed again
  const tb = [...document.querySelectorAll(".title-screen .ab-btn")].find(reachable);
  out.title = { button: !!tb };
  if (tb) {
    await press(tb);
    await sleep(300);
    out.title.panel = !!document.querySelector(".ab-pop .ab-ctl");
    await press(tb);
  }
  guest.scrollIntoView({ block: "center" }); // (on a phone the title scrolls: the button can start below the fold)
  await sleep(200);
  await press(guest);
} else await press(window.AUDIO_PRESS ? document.querySelector(window.AUDIO_PRESS) ?? "body" : "body");
await sleep(1500);
await press("body").catch(() => {});
const { Zen } = await import("/js/engine/zen.js");
await until(() => Zen.info().phrases > 0, 30000);
// what leaves a bus over `ms`: RMS in dBFS (an analyser on the bus)
const level = async (bus, ms = 2500) => {
  const core = sfx.audioCore();
  if (!core) return null;
  const an = core.ctx.createAnalyser();
  an.fftSize = 8192;
  core[bus].connect(an);
  const buf = new Float32Array(an.fftSize);
  let ss = 0, n = 0, peak = 0;
  for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
    an.getFloatTimeDomainData(buf);
    for (const x of buf) (ss += x * x), n++, (peak = Math.max(peak, Math.abs(x)));
    await sleep(120);
  }
  core[bus].disconnect(an);
  return { rmsDb: +(10 * Math.log10(Math.max(ss / Math.max(1, n), 1e-12))).toFixed(1), peakDb: +(20 * Math.log10(Math.max(peak, 1e-9))).toFixed(1) };
};
// the page's own interactions where there are any (a tap, a few steps): some pages only sound when something happens
for (const k of ["KeyW", "KeyW", "KeyD", "Space"]) {
  dispatchEvent(new KeyboardEvent("keydown", { code: k, key: k === "Space" ? " " : k.slice(3).toLowerCase(), bubbles: true }));
  await sleep(350);
  dispatchEvent(new KeyboardEvent("keyup", { code: k, key: k === "Space" ? " " : k.slice(3).toLowerCase(), bubbles: true }));
}
const wait = window.AUDIO_WAIT ?? 12000;
const both = await Promise.all([level("music", wait), level("sfx", wait)]);
const zi = Zen.info();
out.music = { mood: zi.mood, place: zi.place, phrases: zi.phrases, orchestra: zi.orchestra, gated: zi.gated, level: both[0] };
out.sounds = { names: Object.fromEntries(names), level: both[1] };
out.nature = zi.nature;
// the controls
const all = [...document.querySelectorAll(".ab-btn")];
const btn = all.find(reachable) ?? all[0];
out.controls = { button: !!btn, visible: !!btn && reachable(btn), buttons: all.length };
if (btn && !out.controls.visible) {
  // what's on top of it, and where it is (the fix starts from here)
  const r = btn.getBoundingClientRect();
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const chain = [];
  for (let e = at; e && chain.length < 5; e = e.parentElement) chain.push(`${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : ""}`);
  out.controls.coveredBy = { at: chain, rect: [r.left, r.top, r.width, r.height].map(Math.round), view: [innerWidth, innerHeight], display: getComputedStyle(btn).display };
}
if (btn) {
  await press(btn);
  await sleep(300);
  out.controls.panel = !!document.querySelector(".ab-pop .ab-ctl");
  await press(btn); // (closes it)
}
const before = sfx.getAudio();
sfx.setAudio({ musicOn: false });
await sleep(900);
out.controls.musicOff = { gated: Zen.info().gated, music: await level("music", 1200), sfxHeard: sfx.sfxOn() };
sfx.setAudio({ musicOn: true, sfxOn: false });
await sleep(900);
out.controls.soundsOff = { gated: Zen.info().gated, nature: Zen.info().nature, sfx: await level("sfx", 1200), musicHeard: sfx.musicOn() };
sfx.setAudio({ sfxOn: true, muted: true });
await sleep(900);
const core = sfx.audioCore();
out.controls.muteAll = { music: sfx.musicOn(), sounds: sfx.sfxOn(), master: core ? +core.master.gain.value.toFixed(4) : null, gated: Zen.info().gated };
sfx.setAudio({ muted: false });
await sleep(900);
const after = sfx.getAudio();
out.controls.restored = after.music === before.music && after.sfx === before.sfx && after.musicOn === before.musicOn && after.sfxOn === before.sfxOn && !after.muted && !Zen.info().gated;
out.controls.stored = (() => {
  try {
    return JSON.parse(localStorage.getItem("sendy.audio"));
  } catch {
    return null;
  }
})();
return out;
