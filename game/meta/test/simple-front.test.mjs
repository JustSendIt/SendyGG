// The simple card every building opens on (public/js/engine/front.js): its name, one short line of what you do there,
// one big button, what it costs and what can't be undone; everything else behind "More". The words are
// place-purpose.js's, the "do this first" is placekit-core.js firstStep. The owner, 2026-12-13: "as simple and intuitive
// as possible with as straight forward descriptions and little reading as possible so users know exactly what to do".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIRST, PURPOSE } from "../../public/js/engine/place-purpose.js";
import { coinsHere, firstStep, nowLine, costUnseen } from "../../public/js/engine/placekit-core.js";
import { plainTip } from "../../public/js/tips.js";

const JS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js");
const src = (rel) => readFileSync(path.join(JS, rel), "utf8");

test("simple front: every building's words are everyday words, short enough to read at a glance", () => {
  const JARGON = /\b(facet|epoch|oracle|collateral|tranche|protocol|slippage|mint|escrow|sequencer|liquidat\w*|relic|veSEND|on-?chain|the chain|ledger|gauge|merkle|snapshot|LP shares|compound\w*|faucet)\b/i;
  for (const [id, p] of Object.entries(PURPOSE)) {
    for (const k of ["do", "cost", "gives", "warn"]) {
      if (!p[k]) continue;
      const hit = JARGON.exec(p[k]);
      assert.ok(!hit, `${id}.${k} says "${hit?.[0]}": ${p[k]}`);
      // a made-up word only beside its plain one
      for (const w of ["LP", "NFT"]) if (new RegExp(`\\b${w}s?\\b`).test(p[k]) && k !== "warn") assert.match(p[k], new RegExp(`\\(${w}s?\\)`), `${id}.${k}: ${w} with no plain word beside it`);
    }
    assert.ok(p.do.length <= 60, `${id}.do is ${p.do.length} long: ${p.do}`);
    assert.ok(p.do.split(" ").length <= 12, `${id}.do is ${p.do.split(" ").length} words: ${p.do}`);
  }
  // what can't be undone is said where there is something
  for (const id of ["pol", "vesting", "lockVault", "feeLocker", "staking", "ladder", "workshop", "craft", "treasure", "arena", "nftLoan", "lending", "rugEscrow", "daycare"]) assert.ok(PURPOSE[id].warn, `${id} says what can't be undone`);
  // and that the coins are practice money, wherever coins are moved
  for (const id of ["amm", "staking", "curve", "lending", "market", "vesting", "bribe", "shop", "pocket"]) assert.ok(coinsHere(PURPOSE[id]), `${id} moves coins`);
  for (const id of ["forge", "wall", "ghosts", "stats", "arcade"]) assert.ok(!coinsHere(PURPOSE[id]), `${id} moves none`);
});

test("simple front: when you can't yet, the one button is what to do first and goes there", () => {
  const on = (s, o) => firstStep(nowLine(s), { nameOf: (id) => ({ wardrobe: "The Fitting Room" })[id], signUp: "Sign up free", ...o });
  assert.deepEqual(on({ guest: true, hasMain: true, mainEnabled: true, mainLabel: "Swap" }), { action: "signup", text: "First, get your free Send ID.", label: "Sign up free" });
  assert.equal(on({ walletless: true, pay: "send", hasMain: true, mainEnabled: true, mainLabel: "Swap" })?.action, "wallet");
  assert.equal(on({ broke: true, pay: "send", hasMain: true, mainEnabled: true, mainLabel: "Lock SEND" })?.route, "loc/ledger/play");
  assert.equal(on({ to: "wardrobe", hasMain: false }, { to: "wardrobe" })?.label, "Go to The Fitting Room");
  assert.equal(on({ hasMain: true, mainEnabled: true, mainLabel: "Swap" }), null, "nothing in the way: the page's own button");
  assert.equal(on({ guest: true, hasMain: false }), null, "a guest reads what there is to read");
  // a place for your Sendling, and you have none: the Hatchery first. A place with something to look at shows it, and asks less
  assert.equal(on({ lacks: "sendling", hasMain: true, mainEnabled: true, mainLabel: "Enter my Sendling" })?.route, "loc/sendling/play");
  assert.equal(on({ guest: true, hasMain: true }, { look: true })?.text, "Get your free Send ID to join in.");
  for (const [id, p] of Object.entries(PURPOSE)) if (p.needs) assert.equal(p.needs, "sendling", id);
  // every way to somewhere else says what is missing
  for (const [k, v] of Object.entries(FIRST)) assert.ok(/^First, /.test(v) && v.length <= 40, `${k}: ${v}`);
  assert.match(src("game/play/staking.js"), /b\.dataset\.first = loc;/);
  assert.match(src("game/play/hero.js"), /b\.dataset\.first = loc;/);
});

test("simple front: a tip on the card never names a contract function", () => {
  assert.equal(plainTip("bribeDeposit(gauge, epoch, token): moves your SEND or ETH into that field's pot. More words."), "Moves your SEND or ETH into that field's pot.");
  assert.equal(plainTip("Walks to the Staking Temple: lock SEND there (stakeLock) for votes"), "Walks to the Staking Temple: lock SEND there for votes");
  assert.equal(plainTip("Opens the card: uriSvgOf"), null);
});

test("simple front: every page opens on it, and everything else is one press away", () => {
  const scene = src("engine/scene.js"), front = src("engine/front.js");
  assert.match(scene, /const fr = front\(\{ scene, body, id, full: full \|\| Boolean\(wantTab && wantTab !== "play"\)/);
  assert.match(scene, /fr\.measure\(\);\s*sec\.refresh\(\);/, "the lead is found before the page is laid out");
  // the story's pointer and the Menu's search open the whole page for a button that isn't on the card
  assert.match(src("engine/story.js"), /openFor/);
  assert.match(src("meta/menu.js"), /openFor/);
  // the host's welcome waits for their face to be pressed: it never opens over what you came to do
  assert.match(scene, /onWelcome\(async \(\) => \{/);
  // nothing is taken out of the page or drawn twice
  assert.ok(!/appendChild|insertBefore|cloneNode/.test(front));
  // every building has its layer to show on it
  const plays = new Set(readdirSync(path.join(JS, "game/play")).map((f) => f.replace(/\.js$/, "")));
  for (const id of Object.keys(PURPOSE)) assert.ok(plays.has(id), `${id} has a play layer`);
});

test("a guest's cost line never points at a price that isn't on the card", async () => {
  assert.equal(costUnseen("SEND, at the price shown"), "SEND");
  assert.equal(costUnseen("SEND, at the price on the listing"), "SEND");
  assert.equal(costUnseen("What you swap, plus the small fee shown"), "What you swap, plus a small fee");
  assert.equal(costUnseen("The price shown"), "");
  assert.equal(costUnseen("Interest while you owe"), "Interest while you owe");
  
  for (const [id, P] of Object.entries(PURPOSE)) assert.ok(!/\b(shown|listing)\b/.test(costUnseen(P.cost)), `${id}: ${costUnseen(P.cost)}`);
});
