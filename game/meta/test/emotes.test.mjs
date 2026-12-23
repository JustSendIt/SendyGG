// Emotes as items (contracts/sendlings/EMOTES.md, module `emotes`): the chain's sixteen types are the game's emotes in
// its order (emote-list.js ALL_EMOTES), and the server gives a Send ID only the Sendy emotes it earned, each once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_EMOTES, EMOTE, EMOTES, SENDY_EMOTES } from "../../public/js/meta/social/emote-list.js";
import { createEmotes, emoteTypeOf } from "../emotes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");

test("emotes: the chain's types are the game's sixteen in its order, the world's six and Grin free", () => {
  const init = read("contracts/sendlings/EmotesInit.sol");
  const names = JSON.parse(init.match(/string\[16\] memory names = (\[[^\]]*\]);/)[1]);
  assert.deepEqual(names, ALL_EMOTES.map((e) => EMOTE[e].label), "type t is ALL_EMOTES[t - 1], named as the game names it");
  assert.match(init, /LibEmotes\.addType\(names\[i\], i < 7\)/, "the starter set: the six world emotes and Grin");
  assert.deepEqual(ALL_EMOTES.slice(0, 7), [...EMOTES, "grin"]);
  assert.equal(emoteTypeOf("wave"), 1);
  assert.equal(emoteTypeOf("peek"), 16);
  const world = JSON.parse(read("lib/world.json"));
  const mod = world.modules.find((m) => m.id === "emotes");
  assert.ok(mod?.optional, "an optional module: cut into a live world by game/upgrade.mjs");
  assert.deepEqual(mod.facets, ["EmotesFacet", "EmotesViewFacet", "EmotesAdminFacet"]);
  assert.deepEqual(mod.init, { contract: "EmotesInit", function: "initEmotes" });
});

test("emotes: the server gives only earned Sendy emotes, each type once, through the operator", async () => {
  const sent = [];
  let given = (1n << BigInt(emoteTypeOf("wink"))); // (Wink was given before)
  const chain = {
    has: (fn) => fn === "emotesGive",
    deployed: async () => true,
    view: async (fn, [account]) => (fn === "emotesAccountOf" ? { starterClaimed: true, given } : null),
    send: async (fn, args) => (sent.push([fn, ...args]), (given |= args[1].reduce((m, t) => m | (1n << BigInt(t)), 0n)), "0xhash"),
  };
  const E = createEmotes({ chain });
  const r = await E.give(7, ["wave", "wink", "point", "point", "hug", "nope"]);
  assert.deepEqual(r.given, ["point", "hug"], "a world emote, one given before and a name that isn't one: skipped");
  assert.deepEqual(sent, [["emotesGive", 7, [emoteTypeOf("point"), emoteTypeOf("hug")]]]);
  assert.deepEqual((await E.give(7, ["point", "hug"])).given, [], "asked again: nothing sent");
  assert.equal(sent.length, 1);
  assert.ok(SENDY_EMOTES.includes("point"));
});
