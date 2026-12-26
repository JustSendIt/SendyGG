// The Sendling you chose to play as is the one you play as everywhere (the owner, 2026-12-05: "user's chosen sendling
// be the sendling they are playing in in all worlds they enter on sendy.gg"): every page's way in reads the one source
// (public/js/meta/sendlings/chosen.js: index.js's chain read in the app, the server's lookOf on a page of its own),
// and the pages that draw other players carry each one's chosen look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { READING, WORDS, resolve } from "../../public/js/routes.js";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => readFileSync(path.join(GAME, f), "utf8");
const CHOSEN = /import \{ chosenLook \} from ['"](?:\.\.\/)*(?:meta\/sendlings\/|\/js\/meta\/sendlings\/)chosen\.js['"]/;

// each page file's way in, and how it draws you as your chosen Sendling
const ENTRIES = {
  "index.html": { js: "public/js/main.js", reads: (s) => /\binstallSendlings\(\)/.test(s) }, // the worlds, lands, places, kit worlds
  "sendgolf/index.html": { js: "public/js/golf/main.js", reads: (s) => CHOSEN.test(s) && /dressAvatar\(av, \{ sendling: look \}/.test(s) },
  "sendracing/index.html": { js: "public/js/racing/main.js", reads: (s) => CHOSEN.test(s) && /wrapVehicle\(root, myWrapKey\)/.test(s) },
  "sendskiing/index.html": { js: "public/js/skiing/main.js", reads: (s) => CHOSEN.test(s) && /dressAvatar\(av, \{ sendling: look \}/.test(s) },
  "sendclimbing/index.html": { js: "public/js/climbing/main.js", reads: (s) => CHOSEN.test(s) },
  "sendsurfing/index.html": { js: "public/js/surfing/main.js", reads: (s) => CHOSEN.test(s) && /me\?\.dress\?\.\(l\)/.test(s) },
  "sendsports/index.html": { js: "public/js/sports/main.js", reads: (s) => /createLineup\(\)/.test(s) }, // (the room's members, the match's roster: the server's lookOf)
  "sendtournaments/index.html": { js: "public/js/tournaments/main.js", reads: (s) => /createStage\(/.test(s) && /dressAvatar\(p\.av, \{ sendling: s\.look/.test(read("public/js/tournaments/stage.js")) }, // (every seat's: the server's lookOf)
  "realm/index.html": { js: "public/realm/lib/hub3d.js", reads: (s) => CHOSEN.test(s) && /sendling: CHOSEN \?\? true/.test(s) },
  "realm/sea3d/index.html": { js: "public/realm/sea3d/sea.js", reads: (s) => CHOSEN.test(s) && /sendling: chosen/.test(s) },
};

test("chosen Sendling: every page's way in reads the one source", () => {
  const files = new Set([...WORDS.filter((w) => !READING.includes(w)), "robinhoodworld", "pixelparkworld"].map((w) => resolve(`/${w}`)?.page).filter(Boolean));
  for (const f of files) {
    const e = ENTRIES[f];
    assert.ok(e, `${f}: a page of its own: draw the player as their chosen Sendling there (sendlings/chosen.js) and add it here`);
    assert.match(read(`public/${f}`), new RegExp(`src="/?${e.js.replace(/^public\//, "").replace(/[./]/g, "\\$&")}"`), `${f} loads ${e.js}`);
    assert.ok(e.reads(read(e.js)), `${e.js} draws you as your chosen Sendling`);
  }
  // in the app, a world with no social layer (a World Kit world) still dresses you: straight onto you
  const idx = read("public/js/meta/sendlings/index.js");
  assert.match(idx, /if \(!window\.metaSocial\?\.players && \(look \|\| S\.direct\)\) await wearDirect\(look\)/);
  assert.match(idx, /await dressAvatar\(av, \{ sendling: look \}, direct\)/);
  // a land's own social layer is the one the Sendlings dress you through (presence.js)
  assert.match(read("public/js/meta/land/presence.js"), /window\.metaSocial = \{ players/);
  // the realm hero wears the chosen look itself, the realm's gear only where it's equipped
  const hero = read("public/realm/lib/sendy3d.js");
  assert.match(hero, /if \(own\) await dressAvatar\(av, \{ sendling: own \}, worn\)/);
  assert.match(hero, /if \(w\.slot === at\) av\.unhang\(k\)/);
});

test("chosen Sendling: the sports match plays each human as theirs (the server's lookOf), under the kit", () => {
  const sports = read("meta/sports.mjs");
  assert.match(sports, /\.\.\.\(a\.human \? sendlingCard\(R, a\) : \{\}\)/, "a human's place carries their Sendling's look");
  assert.match(sports, /sendling: undefined, name: theirs\[0\]/, "an NPC taking over a place drops it");
  assert.match(read("public/js/meta/sports/view.js"), /r\.sendling && colorsOf\(\{ sendling: r\.sendling \}\)/, "and the match tints it so");
  assert.match(read("public/js/sports/lineup.js"), /dressAvatar\(p\.av, \{ sendling: m\.sendling/, "the ready room dresses each member as theirs");
  assert.match(read("meta/index.mjs"), /createRacing\(\{[^\n]*looksOf: \(a\) => sendlings\.lookOf\(a\)/, "racing reads each seat's look too");
  assert.match(read("meta/index.mjs"), /createTournaments\(\{[^\n]*looksOf: \(a\) => sendlings\.lookOf\(a\)/, "and a tournament each player's");
});

test("chosen Sendling: chosen.js answers the app's read in the app, else the server's for this Send ID", async () => {
  const saved = { window: globalThis.window, fetch: globalThis.fetch, sessionStorage: globalThis.sessionStorage };
  const look = { id: "7", tint: 3, eyeShape: 13, eyeColour: 2, worn: Array(16).fill("0") };
  const asked = [];
  try {
    globalThis.sessionStorage = { getItem: (k) => (k === "send.net.tab" ? "testnet" : null) };
    globalThis.fetch = async (url) => (asked.push(url), { ok: true, json: async () => ({ ready: true, me: { account: 9, sendling: look } }) });
    globalThis.window = {};
    const { chosenLook } = await import("../../public/js/meta/sendlings/chosen.js");
    assert.deepEqual(await chosenLook(), look, "a page of its own: the server's lookOf");
    assert.deepEqual(asked, ["/api/rh/meta/sendlings?net=testnet"], "on the tab's chain");
    await chosenLook();
    assert.equal(asked.length, 1, "asked once a page");
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ready: true }) }); // (a guest: no `me`)
    assert.equal(await chosenLook({ fresh: true }), null, "a guest plays in Sendy's own look");
    const mine = { id: "8" };
    globalThis.window = { metaSendlings: { mine: { look: mine }, refresh: () => assert.fail("no read while one is held") } };
    assert.equal(await chosenLook(), mine, "in the app: the Sendlings' own read (index.js)");
    globalThis.window = { metaSendlings: { mine: null, refresh: async () => ({ look: null }) } };
    assert.equal(await chosenLook(), null);
  } finally {
    Object.assign(globalThis, saved);
  }
});
