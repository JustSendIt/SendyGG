// The launch pad's worlds (the owner, 2026-12-06: "separate the Sendy Worlds and the Community Worlds into two sections
// under worlds and have a spot that says Add your own community world and then explains and guides them through the
// process ... based on the rules we have established. Also make sure all worlds that users are entering into have their
// name in the loading screen"): the guide tells the kit's own rules, and every page of its own names its world.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { KIT } from "../kitworlds.mjs";
import { COMMUNITY } from "../kitcommunity.mjs";
import { LIMITS } from "../../public/js/kit/format.js";
import { AWAY_PAGES, LAUNCH_SPORTS } from "../../public/js/meta/sendlings/launchplan.js";
import { resolve } from "../../public/js/routes.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

test("the guide tells the World Kit's own rules: its slots, daily limits, reports and the community level are the server's", () => {
  const guide = src("public/js/meta/sendlings/worldguide.js");
  const rules = { ...vm.runInNewContext(`(${guide.match(/export const RULES = (\{[^}]+\})/)[1]})`) }; // (a plain object of this realm)
  assert.deepEqual(rules, { slots: KIT.slots, createsPerDay: KIT.createsPerDay, publishesPerDay: KIT.publishesPerDay, hideAtReports: KIT.hideAtReports, communityLevel: COMMUNITY.level });
  for (const k of ["islands", "objects", "npcs", "steps"]) assert.match(guide, new RegExp(`LIMITS\\.${k}\\b`), `its build limits come from format.js LIMITS (${k} ${LIMITS[k]})`);
  assert.match(guide, /slugOf\(name\.value\)/, "the address it shows is the server's own word for the name (format.js slugOf)");
  assert.match(guide, /pays no XP/, "and it says a community world pays no XP");
});

test("the pad shows every way to play at once: Sendy Worlds, every sport, then Community Worlds with the way to add your own; Play goes to any of them", () => {
  const pad = src("public/js/meta/sendlings/launch.js");
  const sec = pad.slice(pad.indexOf('h("h3", "🌍 Play anything")'));
  const at = (s) => sec.indexOf(s);
  // (the owner, 2026-12-11: "make the main view launchpad have all the normal launch pad options. Don't have the only option
  // be to go to the Sendy Universe": no tabs between them, and the Play button's list has every world and sport)
  assert.ok(at('wGroup("sendy"') > 0 && at('wGroup("sendy"') < at('wGroup("sports"') && at('wGroup("sports"') < at('wGroup("community"'), "Sendy Worlds, Sports, Community Worlds");
  assert.doesNotMatch(pad, /\bwTab\(|data-wtab/, "no tabs between them");
  assert.doesNotMatch(src("public/css/launch.css"), /\.lp-wgroup \{ display: none/, "none of them hidden");
  assert.match(pad, /let tabNow = "worlds"/, "on a phone they are the part that shows first");
  assert.match(pad, /optgroup", \{ label: "Other worlds" \}, GO\.map/);
  assert.match(pad, /optgroup", \{ label: "Sports" \}, SPORT_GO\.map/);
  assert.match(pad, /op=list/, "Community Worlds are the kit's published list");
  assert.match(pad, /Add your own community world/);
  // the World Kit only on the left, with your own worlds (the owner, 2026-12-06: "take world kit out of the worlds section
  // on the right hand side and only keep it on the left")
  assert.match(pad, /ownEl\.replaceChildren\([^;]*worldBtn\(KIT_CHOICE\)/s, "the World Kit under your own worlds");
  assert.equal(pad.match(/worldBtn\(KIT_CHOICE\)/g).length, 1, "and nowhere else");
  // Robinhood and Arbitrum World in Community Worlds, first (the owner, 2026-12-06: "put Robinhood and Arbitrum worlds
  // under community worlds instead of Sendy Worlds")
  const sendy = pad.slice(pad.indexOf("const WORLD_CHOICES = ["), pad.indexOf("\n  ]", pad.indexOf("const WORLD_CHOICES = [")));
  const castles = pad.slice(pad.indexOf("const CASTLE_WORLDS = ["), pad.indexOf("];", pad.indexOf("const CASTLE_WORLDS = [")));
  for (const w of ["robinhoodworld", "arbitrumworld"]) {
    assert.doesNotMatch(sendy, new RegExp(`word: "${w}"`), `${w}: not one of Sendy Worlds`);
    assert.match(castles, new RegExp(`word: "${w}"`), `${w}: in Community Worlds`);
  }
  assert.match(pad, /commEl\.replaceChildren\(\.\.\.CASTLE_WORLDS\.map\(worldBtn\), \.\.\.list\.map\(worldBtn\)/, "the castle lands first, then the players' worlds");
  // the owner, 2026-12-06: "Use a different emoji for Your Worlds, don't use bricks" and "use a different description for
  // the playground other than the Islands"
  assert.match(pad, /h\("h3", "🪐 Your worlds"\)/, "Your worlds: a planet, not bricks");
  assert.match(pad.slice(pad.indexOf("async function drawOwn")), /^[^]*?icon: "🪐"/, "and each world of yours");
  const playground = pad.match(/word: "playground"[^}]*line: "([^"]+)"/)[1];
  assert.doesNotMatch(playground, /island/i, `the Playground's line: ${playground}`);
});

test("every page of its own puts the loading screen up named for its world: golf, each sport, racing, the realm's hub and sea", () => {
  for (const word of AWAY_PAGES) {
    const html = src(`public/${resolve(`/${word}`).page}`);
    const tag = html.match(/<script src="\/js\/meta\/loading\.js" data-where="([^"]+)"(?: data-names='([^']+)')?(?: data-tips='([^']+)')?><\/script>/);
    assert.ok(tag, `/${word} loads the loading screen with its name`);
    assert.ok(html.indexOf("padgate.js") < html.indexOf("/js/meta/loading.js"), `/${word}: after the pad check (a page going by /launch stops first)`);
    const named = tag[2] ? (JSON.parse(tag[2])[word] ?? tag[1]) : tag[1];
    const sport = LAUNCH_SPORTS.find((s) => s.word === word);
    if (sport) assert.equal(named, sport.name, `/${word}: the name its pad button shows`);
    else assert.ok(named.length > 3);
    // a game's own tips (never the world's keys: Space to fly is not racing's)
    if (tag[3]) assert.ok(JSON.parse(tag[3]).every((t) => typeof t === "string" && t.length > 10 && !/to fly|Sendlands/.test(t)), `/${word}: its own tips`);
  }
});
