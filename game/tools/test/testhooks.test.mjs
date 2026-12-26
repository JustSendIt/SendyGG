// The tests' own switches work on a test server only (public/js/testhooks.js), never on sendy.gg: a player can't turn on
// an autopilot from the browser's console in a game whose times go on a board.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { testHost } from "../../public/js/testhooks.js";

const JS = path.resolve(import.meta.dirname, "..", "..", "public", "js");
const src = (p) => readFileSync(path.join(JS, p), "utf8");
const code = (s) => s.replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
const files = readdirSync(JS, { recursive: true }).map(String).filter((f) => f.endsWith(".js") && !f.startsWith("vendor"));

test("a test server is this computer, never sendy.gg or a look-alike", () => {
  for (const h of ["localhost", "127.0.0.1", "[::1]", "play.localhost", "sendy.test"]) assert.equal(testHost(h), true, h);
  for (const h of ["sendy.gg", "www.sendy.gg", "localhost.sendy.gg", "127.0.0.1.evil.com", "notlocalhost", "", undefined]) assert.equal(testHost(h), false, String(h));
});

test("off a test server nothing is exposed and a made-up switch reads as none", async () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, "location");
  const at = async (hostname) => {
    Object.defineProperty(globalThis, "location", { value: { hostname }, configurable: true });
    return import(`../../public/js/testhooks.js?at=${hostname}`);
  };
  try {
    const live = await at("sendy.gg");
    live.expose("sendTestHook", { auto: true });
    assert.equal(globalThis.sendTestHook, undefined);
    globalThis.sendTestHook = { auto: true }; // (a player's own, typed in the console)
    assert.equal(live.hookOf("sendTestHook"), null);
    const local = await at("localhost");
    assert.deepEqual(local.hookOf("sendTestHook"), { auto: true });
    assert.equal(local.hookOf("nothingHere"), null);
  } finally {
    delete globalThis.sendTestHook;
    if (was) Object.defineProperty(globalThis, "location", was);
    else delete globalThis.location;
  }
});

test("the games' pages and the world put their tests' hooks up only through testhooks.js", () => {
  const HOOKS = ["sendRacing", "sendSkiing", "sendSports", "sendGolf", "metaCircuit", "metaPeak", "metaSurf", "metaBeach", "metaSports", "metaCombatYard", "metaParty"];
  for (const f of files) {
    const s = code(src(f));
    for (const h of HOOKS) {
      assert.doesNotMatch(s, new RegExp(`(window|globalThis)\\.${h}\\s*=[^=]`), `${f} sets ${h} itself`);
      // (metaPeak's own clean-up compares it and deletes it, no more)
      if (h !== "metaPeak") assert.doesNotMatch(s, new RegExp(`(window|globalThis)\\.${h}\\b`), `${f} reads ${h} itself`);
    }
  }
  for (const [f, h] of [["racing/main.js", "sendRacing"], ["skiing/main.js", "sendSkiing"], ["surfing/main.js", "sendSurfing"], ["climbing/main.js", "sendClimbing"], ["sports/main.js", "sendSports"]]) assert.match(src(f), new RegExp(`hookOf\\("${h}"\\)`), f);
});

test("every autopilot and speed-up asks for a test server", () => {
  assert.match(src("meta/circuit/index.js"), /auto = TEST_SERVER && Boolean\(v\)/);
  assert.equal((code(src("meta/circuit/index.js")).match(/\bauto = /g) ?? []).length, 2, "`auto` is set in its setter alone (and starts false)");
  assert.match(src("meta/land/rooms-3d.js"), /async workAt\(id\) \{\s*if \(!TEST_SERVER\) return/);
  assert.match(src("meta/land/realm-farm.js"), /FAST = TEST_SERVER && /);
  assert.match(src("meta/combat/dev.js"), /testCombatOn = \(\) => TEST_SERVER && /);
});
