// No silent page, and the same sound controls everywhere (owner, 2026-12-06: "make sure there is music and natural game
// sounds in all of the games servers. None should just be silent. And allow users to easily turn off the music and the
// game sounds separately or simply mute all sounds in all games"). Every address the game answers has a mood, a base
// set of game sounds that exist and the world around its music (engine/audio/pages.js); every document carries the 🔊
// (engine/audiobtn.js); one sound mixer plays everything, so mute all reaches it all; and the controls do what they say
// (engine/audio/prefs.js). game/tools/audio-pages-steps.js listens to each page in a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DOCS, PAGE_WORDS, UI, pageAudio } from "../../public/js/engine/audio/pages.js";
import { MOODS, moodOf } from "../../public/js/engine/audio/zen-score.js";
import { DEFAULTS, change, faceOf, heard, musicHeard, newest, normal, sfxHeard } from "../../public/js/engine/audio/prefs.js";
import { resolve } from "../../public/js/routes.js";

const PUB = path.resolve(import.meta.dirname, "../../public");
const read = (f) => fs.readFileSync(path.join(PUB, f), "utf8");
// where sounds are made, by name: sfx.js and its palette, meta/sounds.js, the sports, the Sky Circuit, golf, the realm's fights
const SOURCES = ["js/sfx.js", "js/engine/audio/palette.js", "js/meta/sounds.js", "js/meta/sports/sound.js", "js/meta/circuit/chips.js", "js/skiing/sound.js", "js/surfing/sound.js", "js/climbing/sound.js", "js/meta/skate/sound.js", "js/golf/main.js", "realm/world3d/sfx.js"].map(read).join("\n");
const defined = (name) => new RegExp(`(^|[\\s{,])${name}:\\s*\\(|"${name}":|define\\("${name}"`, "m").test(SOURCES);

test("every page has music, game sounds that exist and the world around its music", () => {
  assert.ok(PAGE_WORDS.length > 100, `${PAGE_WORDS.length} pages`);
  for (const w of PAGE_WORDS) {
    const a = pageAudio(w);
    assert.ok(a, `${w}: no sound at all`);
    assert.ok(MOODS[moodOf(a.mood)], `${w}: ${a.mood} is no mood`);
    assert.ok(a.sounds.length >= UI.length + 1, `${w}: only ${a.sounds}`);
    for (const s of a.sounds) assert.ok(defined(s), `${w}: the sound "${s}" isn't made anywhere`);
    assert.equal(a.nature, true, `${w}: no water, wind or birds`);
    // the document named is the one the server answers with
    assert.equal(resolve(`/${w}`, "").page, DOCS[a.doc], `${w}: served by ${resolve(`/${w}`, "").page}, not ${DOCS[a.doc]}`);
  }
  // the games' own moods, not the garden every unknown name falls back to
  for (const [w, m] of [["colosseum", "colosseum"], ["colosseumstands", "colosseum"], ["racing", "circuit"], ["soccer", "stadium"], ["basketball", "stadium"], ["bowling", "lanes"], ["golf", "green"]]) {
    assert.equal(moodOf(pageAudio(w).mood), m, w);
  }
  // the moods' world: birds by day on the green, none in the stadiums' bowl or the void
  assert.ok(MOODS.green.birds > 0.5 && MOODS.void.birds === 0 && MOODS.lanes.birds === 0 && MOODS.moonlit.owl > 0);
  for (const [name, m] of Object.entries(MOODS)) assert.ok(m.bpm[1] <= 64 && m.birds >= 0 && m.birds <= 1, name);
});

test("every document carries the 🔊 (music, game sounds, mute all) and the pages outside the app their clicks", () => {
  const html = Object.fromEntries(Object.entries(DOCS).map(([k, f]) => [k, read(f)]));
  // the app: its HUD's row (engine/hud.js) and Settings
  assert.match(html.app, /js\/main\.js/);
  assert.match(read("js/main.js"), /mountHud/);
  const hud = read("js/engine/hud.js");
  assert.match(hud, /import \{ audioButton, audioControls \} from "\.\/audiobtn\.js"/);
  assert.match(hud, /audioButton\(\{ className: "hud-btn", keep: true \}\)/);
  assert.match(hud, /audioControls\(\)/);
  // golf, racing and the sports: the page menu (beside its ☰, golf in its tools row), with the clicks
  const pm = read("js/engine/pagemenu.js");
  assert.match(pm, /audioButton\(\{ className: "ab-corner" \}\)/);
  assert.match(pm, /uiClicks\(\)/);
  for (const k of ["golf", "racing", "skiing", "surfing", "climbing", "sports"]) assert.match(html[k], /\/js\/engine\/pagemenu\.js/, k);
  assert.match(read("js/golf/ui.js"), /audioButton\(\{ className: "gf-btn sm" \}\)/);
  // the realm's hub and sea: the corner 🔊 and the clicks (the sea puts its own in its row of buttons)
  assert.match(html.hub, /\/js\/engine\/audiobtn\.js\?corner/);
  const sea = read("realm/sea3d/sea.js");
  assert.match(sea, /audioButton\(\{ className: 'ab-corner' \}\)/);
  assert.match(sea, /^uiClicks\(\);/m);
  assert.match(read("js/engine/audiobtn.js"), /has\("corner"\)\) \{\s+uiClicks\(\);/);
  // the screens over the HUD, music playing under them: the title, the launch pad and the about page each carry their
  // own 🔊, and its controls open over them (the pad is z-index 425, the title 600)
  assert.match(read("js/engine/title.js"), /wrap\.append\(audioButton\(\{ className: "ab-corner" \}\)\)/);
  assert.match(read("js/meta/sendlings/launch.js"), /"div\.lp-card",\s+close,\s+audioButton\(\{ className: "lp-sound" \}\)/);
  assert.match(read("js/engine/about.js"), /audioButton\(\{ className: "btn btn-sm about-sound" \}\)/);
  const z = (css, sel) => Number(new RegExp(`\\${sel} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1]);
  assert.ok(z(read("js/engine/audiobtn.js"), ".ab-pop") > Math.max(z(read("css/launch.css"), ".lp"), z(read("css/engine.css"), ".title-screen")), "the controls open over the pad and the title");
});

test("one sound mixer plays it all, so mute all and the switches reach every sound", () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(PUB, d), { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(m?js|html)$/.test(e.name)) files.push(f);
    }
  };
  walk("js");
  walk("realm");
  const own = files.filter((f) => /new\s+(window\.|globalThis\.)?(AC|AudioContext|webkitAudioContext)\s*\(/.test(read(f)));
  assert.deepEqual(own, ["js/sfx.js"], `live audio contexts outside sfx.js: ${own}`);
  // what decides each: the score on the music switch, the world round it and the realm's fights on the game sounds', the
  // Holo Moon's club music on the music switch
  assert.match(read("js/engine/zen.js"), /const openNow = \(\) => musicOn\(\) && shown\(\)/);
  assert.match(read("js/engine/zen.js"), /const natNow = \(\) => sfxOn\(\) && shown\(\)/);
  assert.match(read("js/meta/holomoon-sound.js"), /musicOn\(\) && !document\.hidden/);
  assert.match(read("realm/world3d/sfx.js"), /if \(!sfxOn\(\) \|\|/);
  assert.match(read("realm/world3d/sfx.js"), /connect\(core\.sfx\)/);
  // mute all hushes the About guide's videos too
  assert.match(read("js/engine/about.js"), /v\.muted = getAudio\(\)\.muted/);
});

test("the controls: music and game sounds apart, mute all over both, and back as it was", () => {
  let p = normal({}, DEFAULTS);
  assert.deepEqual(heard(p), { music: 0.6, sfx: 0.8, master: 1 });
  p = change(p, { musicOn: false }, 1);
  assert.equal(musicHeard(p), false);
  assert.equal(sfxHeard(p), true, "music off leaves the game sounds");
  p = change(p, { musicOn: true, sfxOn: false }, 2);
  assert.equal(musicHeard(p), true, "game sounds off leaves the music");
  assert.equal(sfxHeard(p), false);
  p = change(p, { sfxOn: true, music: 0.3 }, 3);
  const before = { ...p };
  p = change(p, { muted: true }, 4);
  assert.deepEqual(heard(p), { music: 0, sfx: 0, master: 0 }, "mute all: nothing at all");
  assert.equal(faceOf(p), "🔇");
  p = change(p, { muted: false }, 5);
  for (const k of ["music", "sfx", "master", "musicOn", "sfxOn", "muted"]) assert.equal(p[k], before[k], `${k} back as it was`);
  assert.equal(faceOf(p), "🔊");
  assert.equal(faceOf(change(p, { sfxOn: false }, 6)), "🔈");
  // a volume raised from 0 turns its part on; a part turned on at 0 comes back at the usual level
  assert.equal(change(change(p, { music: 0 }, 7), { music: 0.5 }, 8).musicOn, true);
  assert.equal(change({ ...p, sfx: 0, sfxOn: false }, { sfxOn: true }, 9).sfx, DEFAULTS.sfx);
  // every change is stamped, and the copy changed last wins across pages (a tie keeps the first: the save)
  assert.equal(change(p, { sfx: 0.4 }, 1234).at, 1234);
  assert.equal(newest({ music: 0.2, at: 5 }, { music: 0.9, at: 9 }).music, 0.9);
  assert.equal(newest({ music: 0.2, at: 9 }, { music: 0.9, at: 5 }).music, 0.2);
  assert.equal(newest({ music: 0.2, at: 0 }, { music: 0.9, at: 0 }).music, 0.2);
  // the old copies: the Sound switch off was mute all, a volume at 0 was off
  assert.equal(normal({ sound: false, music: 0.6, sfx: 0.8 }).muted, true);
  assert.equal(normal({ sound: true, music: 0, sfx: 0.8 }).musicOn, false);
  assert.equal(normal({ music: 2, sfx: -1 }).music, 1);
});
