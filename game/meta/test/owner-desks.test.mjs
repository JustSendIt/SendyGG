// The owner's desks are the Playground's alone (the owner, 2026-12-06: "Remove all owner desk functions in the main
// world only keep them in the playground world"). In Sendy Universe (/world, and every place's page over it) nobody
// meets a function only the diamond's owner may call, the owner included: no "👑 Owner's desk", no owner verb, no Codex
// form or Menu way to one, no Workbench owner tools, no owner step, no Loom. The Playground (/playground, or a place's
// page in a tab that plays it) keeps them all as they were: the owner sees them, and on a shared world everyone else
// doesn't (quests.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { H, PUBLIC_JS, clientUrl, h, real, stub } from "./client-harness.mjs";

const src = (rel) => readFileSync(path.join(PUBLIC_JS, rel), "utf8");
const LISTS = JSON.parse(src("owner-fns.json"));
const CORE = ["DiamondCutFacet", "DiamondLoupeFacet", "OwnershipFacet"];
const OWNER = "0x00000000000000000000000000000000000000a1";
const PLAYER = "0x00000000000000000000000000000000000000b2";

// the page as the rule reads it: its address, the world main.js gave its tab, the chain, who is playing
const page = { path: "/world", word: "world", me: OWNER };
const NET = { public: true, testnet: false, timeMachine: true };
globalThis.location = { get pathname() { return page.path; } };
globalThis.fetch = async () => ({ ok: true, json: async () => LISTS }); // meta.js reads owner-fns.json as it loads
real("engine/meta.js", "engine/ui-game.js");
stub("nav.js", { worldWordNow: () => page.word });
stub("chain.js", { NET, C: { world: { core: { facets: CORE } } } });
stub("game.js", { G: { owner: OWNER }, me: () => page.me, CAST: [] });
stub("sendrh/rh.js", { RH: { session: null } });
stub("ui.js", { h });
const meta = await import(clientUrl("engine/meta.js"));
const { verb } = await import(clientUrl("engine/ui-game.js"));
await new Promise((r) => setTimeout(r, 10)); // owner-fns.json read

const ownerFn = LISTS.functions.find((f) => !CORE.includes(f.split(".")[0]));
const coreFn = "DiamondCutFacet.diamondCut";
const playerFn = "AmmFacet.ammSwapExactIn";
const at = (where, me, net = { public: true, testnet: false }) => {
  Object.assign(page, where, { me });
  Object.assign(NET, net);
};
const UNIVERSE = { path: "/world", word: "world" };
const UNIVERSE_PLACE = { path: "/staking", word: "world" }; // a place's page over Sendy Universe (or opened by its link)
const PLAYGROUND = { path: "/playground", word: "playground" };
const PLAYGROUND_PLACE = { path: "/staking", word: "playground" }; // a place's page in a tab that plays the Playground
const hidden = () => ({ desks: meta.ownerDesksHere(), verb: meta.ownerOnlyHere(ownerFn), core: meta.ownerOnlyHere(coreFn), form: meta.ownerFormHidden(ownerFn), coreForm: meta.ownerFormHidden(coreFn), player: meta.ownerOnlyHere(playerFn) || meta.ownerFormHidden(playerFn) });

test("owner desks: the lists are read, and the functions picked are what they say", () => {
  assert.ok(ownerFn && LISTS.functions.includes(coreFn), "owner-fns.json lists an owner function and the core's diamondCut");
  for (const list of ["functions", "moderator", "operator", "selfOnly"]) assert.ok(!LISTS[list].includes(playerFn), `${playerFn} is anyone's`);
  at(UNIVERSE, OWNER);
  assert.equal(meta.isOwnerOnly(ownerFn), true);
});

test("owner desks: Sendy Universe has none, for anyone, the diamond's owner too, on any chain", () => {
  for (const where of [UNIVERSE, UNIVERSE_PLACE])
    for (const me of [OWNER, PLAYER])
      for (const net of [{ public: true, testnet: false }, { public: false, testnet: true }, { public: false, testnet: false }]) {
        at(where, me, net);
        const say = `${where.path} in a ${where.word} tab, ${me === OWNER ? "the owner" : "a player"}, ${JSON.stringify(net)}`;
        assert.equal(meta.hidesOwnerFns(), true, say);
        // the owner's verbs and forms go, the core's forms too (a form always calls the Send diamond); the core's
        // verbs stay (the Cutting Lab and the Crown cut and crown a pocket diamond of the player's own); a player's stay
        assert.deepEqual(hidden(), { desks: false, verb: true, core: false, form: true, coreForm: true, player: false }, say);
      }
});

test("owner desks: the Playground keeps them as they were: the owner's own, hidden from everyone else on a shared world", () => {
  for (const where of [PLAYGROUND, PLAYGROUND_PLACE]) {
    for (const net of [{ public: true, testnet: false }, { public: false, testnet: true }, { public: false, testnet: false }]) {
      at(where, OWNER, net);
      assert.deepEqual(hidden(), { desks: true, verb: false, core: false, form: false, coreForm: false, player: false }, `the owner at ${where.path}, ${JSON.stringify(net)}`);
    }
    for (const net of [{ public: true, testnet: false }, { public: false, testnet: true }]) {
      at(where, PLAYER, net);
      assert.deepEqual(hidden(), { desks: true, verb: true, core: false, form: true, coreForm: false, player: false }, `a player at ${where.path}, ${JSON.stringify(net)}`);
    }
    at(where, PLAYER, { public: false, testnet: false }); // a practice chain of one's own: every function is the player's to try
    assert.deepEqual(hidden(), { desks: true, verb: false, core: false, form: false, coreForm: false, player: false }, `a player at ${where.path} on a chain of their own`);
  }
});

test("owner desks: a place's owner verb is there for the owner in the Playground, and gone (marked the owner's) in Sendy Universe", () => {
  const make = () => {
    H.verbs.length = 0;
    return { owner: verb("Set the fee", "owner only", () => 1, { fn: ownerFn }), core: verb("Cut your pocket diamond", "yours", () => 1, { fn: coreFn }), mine: verb("Swap", "anyone", () => 1, { fn: playerFn }) };
  };
  at(PLAYGROUND_PLACE, OWNER);
  let v = make();
  assert.deepEqual([v.owner.hidden, v.core.hidden, v.mine.hidden], [false, false, false]);
  at(UNIVERSE_PLACE, OWNER);
  v = make();
  assert.deepEqual([v.owner.hidden, v.core.hidden, v.mine.hidden], [true, false, false]);
  assert.ok("ownerFn" in v.owner.dataset && !("ownerFn" in v.mine.dataset), "the hidden one is marked the owner's (dropOwnerDesks reads it)");
});

const SCENE = src("engine/scene.js");
const UI = src("engine/ui-game.js");
const PLAY = path.join(PUBLIC_JS, "game", "play");

test("owner desks: past the Playground a place's page drops every 👑 Owner's desk, and the Workbench the keeper's levers", () => {
  assert.match(UI, /export const OWNER_DESK = "👑 Owner's desk";/);
  assert.match(UI, /export function dropOwnerDesks\(root\)/);
  assert.match(UI, /startsWith\(OWNER_DESK\)/);
  assert.match(UI, /b\.hidden = true;\s*b\.dataset\.ownerFn = "";/);
  // and the owner's moves themselves, which a place may unhide for the owner (the Treasure Vault's "Mint my shortfall")
  assert.match(UI, /for \(const b of root\.querySelectorAll\("button\.verb\[data-owner-fn\]"\)\) b\.remove\(\);/);
  // before the page draws, so a desk is gone before it paints, and as its stations redraw
  const draw = SCENE.slice(SCENE.indexOf("async function drawPlay("));
  assert.ok(draw.indexOf("if (!ownerDesksHere()) offs.add(ui.dropOwnerDesks(body));") >= 0 && draw.indexOf("if (!ownerDesksHere()) offs.add(ui.dropOwnerDesks(body));") < draw.indexOf("await pl.play(body, ctx)"), "drawPlay starts the sweep before play()");
  assert.match(SCENE, /clear\(side, ownerDesksHere\(\) \? \[f\.crownCard\(\), f\.cutCard\(\{ target: "world" \}\)\] : null\)/, "the Forge's crown and the world's cutting table");
  assert.match(SCENE, /clear\(box, ownerDesksHere\(\) \? f\.crownCard\(\) : null, f\.pocketCard\(\)\)/, "the Crown's world crown");
  assert.match(SCENE, /if \(ownerDesksHere\(\)\) body\.append\(h\("div\.card\.flat", h\("div\.card-h", h\("span\.emoji", "🛠️"\)/, "the Watchtower's pointer to the owner's switches");
  // every desk a place draws is titled the way the sweep finds it (a 👑 …desk fold under another name would stay)
  const titles = new Map();
  for (const f of readdirSync(PLAY).filter((x) => x.endsWith(".js"))) for (const m of readFileSync(path.join(PLAY, f), "utf8").matchAll(/"(👑[^"]{0,40}\bdesk\s*)"/gi)) titles.set(`${f}: ${m[1]}`, m[1].trim());
  const odd = [...titles].filter(([k, t]) => t !== "👑 Owner's desk" && !k.startsWith("memes.js: 👑 The dev desk")); // (memes: a coin's own dev, not the diamond's owner)
  assert.deepEqual(odd, [], "an owner's desk titled otherwise: call it 👑 Owner's desk (ui-game.js OWNER_DESK)");
  assert.ok(titles.size >= 40, `found ${titles.size} desk titles`);
});

test("owner desks: the rest of the owner's levers follow the same rule", () => {
  assert.match(src("screens/kit.js"), /if \(!isOwner\(\) \|\| !ownerDesksHere\(\)\) return "";/, "the Workbench's owner tools");
  assert.match(src("screens/workshop.js"), /m\.fns\.filter\(\(f\) => !ownerFormHidden\(fnId\(f\.contract, f\.fragment\.name\)\)\)\.map\(fnCard\)/, "the Codex's forms");
  assert.match(src("engine/story.js"), /\.filter\(\(s\) => s && !\(s\.ownerOnly && hidesOwnerFns\(\)\)\)/, "the Story's owner steps");
  const menu = src("meta/menu.js");
  assert.match(menu, /if \(!desks && ownerOnlyHere\(fn\)\) continue;/, "the Menu's search: owner verbs");
  assert.match(menu, /if \(seen\.has\(tag\) \|\| \(!desks && ownerFormHidden\(tag\)\)\) return;/, "the Menu's search: owner forms");
  assert.match(src("meta/party/panel.js"), /=== String\(g\.me\(\)\)\.toLowerCase\(\) && ownerDesksHere\(\)\) parts\.push\(ownerDials/, "the AirDrop Party's owner's dials");
  assert.match(src("meta/sendlings/panel.js"), /LINKS\.filter\(\(\[mod\]\) => mod !== "loom" \|\| ownerDesksHere\(\)\)/, "the Sendling sheet's way to the Loom");
  assert.match(src("game/play/wardrobe.js"), /ownerDesksHere\(\) \? h\("p\.dim\.pl-wardrobe-loom"/, "the Fitting Room's way to the Loom");
  const loom = src("game/play/loom.js");
  assert.match(loom, /if \(!ownerDesksHere\(\)\) \{\s*root\.append\(/, "the Loom, all of it an owner's desk, doesn't weave past the Playground");
  assert.match(loom, /get intro\(\) \{\s*if \(!ownerDesksHere\(\)\) return null;/);
});
