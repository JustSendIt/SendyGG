// Wearables' server half (game/meta/wearables.mjs) and the client's pure pieces: a welcome-back gift lands once per Send
// ID, only while it is open, and a refusal never stops the next one; the Sendmas Wrap is never one of them: it goes only
// to a Send ID that opened all 25 presents of the hunt, on any days until it ends, as the 25th opens; every wearable has
// ERC-1155 metadata; every colour the game saves is read through normalizeHex;
// the Vehicle wrap is slot 10 and its skin tiles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SENDMAS, createWearables, sendmasProgress, wearableMeta } from "../wearables.mjs";
import { createPresents } from "../presents.mjs";
import { endsWords, sendmasLine, sendmasStatus } from "../../public/js/meta/sendmas.js";
import { normalizeHex } from "../../public/js/hex.js";
import { WRAPS, skinOf } from "../../public/js/meta/wrapskin.js";
import { FIT_SLOTS, SLOT_KEYS, SLOT_NAMES, NAMED_SLOTS } from "../../public/js/meta/sendlings/data.js";
import { GIFTS, WEARABLES_URI } from "../../../lib/seeds/wearables.ts";
import { CATALOGUE } from "../../../lib/seeds/wardrobe.ts";
import { cleanGear } from "../../public/js/meta/ski/resort.js";
import { CARS, cleanCar } from "../../public/js/meta/circuit/cars.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const T0 = Date.UTC(2026, 11, 2) / 1000;
const pieces = new Map(CATALOGUE.fits.filter((t) => t.event).map((t) => [t.id, { name: t.name, tier: t.tier }]));

const DOC = JSON.parse(readFileSync(new URL("../presents.json", import.meta.url), "utf8"));
const START = 1_796_083_200; // the hunt's day 1: 2026-12-01T00:00:00Z (7 PM Eastern on Nov 30)
const ENDS = Date.UTC(2027, 0, 1, 5) / 1000; // midnight Eastern as Dec 31 ends (the owner, 2026-12-25: "until the end of the year")

/** A chain with gift 1 (the Sendmas Wrap, earned), gift 2 (a plain gift) and the present hunt `hunt`. */
function fakeChain({ start = T0 - 60, end = 0, fail = null, hunt = 1 } = {}) {
  const got = new Set(), sent = [], opened = new Map(); // account -> mask
  return {
    sent,
    got,
    fail,
    has: () => true,
    deployed: async () => true,
    async view(fn, args = []) {
      if (fn === "wearablesGifts") return 2n;
      if (fn === "wearablesGiftOf") {
        const g = Number(args[0]);
        return { gift: { typeId: g === 1 ? 355n : 303n, start: BigInt(start), end: BigInt(end), given: 0n }, got: got.has(`${g}:${Number(args[1])}`) };
      }
      if (fn === "presentsHunt") return { hunt: BigInt(hunt), start: BigInt(START), dayCount: 25n, day: 0n, pool: Array.from({ length: 25 }, (_, i) => BigInt(303 + i)), opened: 0n, openers: 0n };
      if (fn === "presentsOf") return { mask: BigInt(opened.get(Number(args[0])) ?? 0), got: Array(25).fill(0n) };
      throw new Error(fn);
    },
    async send(fn, args) {
      if (fn === "presentsOpen") {
        const [account, day] = args.map(Number);
        opened.set(account, (opened.get(account) ?? 0) | (1 << (day - 1)));
        return "0xopen";
      }
      if (this.fail) throw this.fail;
      const [account, giftId] = args.map(Number);
      if (got.has(`${giftId}:${account}`)) throw Object.assign(new Error("reverted"), { refusal: { name: "WearablesAlreadyGiven" } });
      sent.push([fn, account, giftId]);
      got.add(`${giftId}:${account}`);
      return "0xhash";
    },
  };
}
/** The hunt and the wearables on one chain, as index.mjs wires them; `open(account, day)` opens it standing by it. */
function world(chain, now) {
  const told = [], logs = [];
  let at = null;
  const presents = createPresents({ chain, where: () => at, doc: DOC, pieces, clock: () => now.ms, onOpen: (a) => W.sendmas(a) });
  const W = createWearables({ chain, pieces, presents, clock: () => now.ms, log: (l) => logs.push(l) });
  W.attach({ toAccount: (a, m) => told.push([a, m]) });
  const open = (account, day) => {
    const s = DOC.spots.find((x) => x.day === day);
    at = { region: "isles", p: [s.x, s.y, s.z] };
    return presents.open(account, day);
  };
  return { W, presents, open, told, logs };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const onDay = (day, h = 12) => (START + (day - 1) * 86_400 + h * 3600) * 1000; // hunt day `day`, `h` hours in

test("the gift: the Sendmas Wrap, gift 1, a Vehicle wrap from the catalogue, open from Dec 1 with no end", () => {
  assert.deepEqual(GIFTS[0], { id: 1, typeId: 355, start: 1796083200 }); // (then the map finds: finds.test.mjs)
  const t = CATALOGUE.fits.find((x) => x.id === 355);
  assert.deepEqual([t.name, t.slot, t.wrap, t.event, t.forSale], ["Sendmas Wrap", "wrap", "sendmas", "gift", false]);
  assert.deepEqual([SENDMAS.giftId, SENDMAS.typeId, SENDMAS.days], [1, 355, 25]);
  assert.match(WEARABLES_URI, /\{id\}\.json$/);
});

test("a Send ID gets each open gift once, as it comes back, but never the Sendmas Wrap; a closed one, or a refusal, gives nothing", async () => {
  const chain = fakeChain();
  const W = createWearables({ chain, pieces, clock: () => T0 * 1000 });
  const g2 = { giftId: 2, typeId: 303, name: pieces.get(303).name };
  assert.deepEqual(await W.welcome(7), [g2], "gift 2 only: the wrap is earned");
  assert.deepEqual(await W.welcome(7), [], "once");
  assert.deepEqual(await W.welcome(0), [], "never a guest");
  assert.deepEqual(chain.sent, [["wearablesGive", 7, 2]]);
  assert.equal((await W.gifts(7)).find((g) => g.giftId === 1).earned, true);
  const closed = fakeChain({ start: T0 + 3600 });
  assert.deepEqual(await createWearables({ chain: closed, pieces, clock: () => T0 * 1000 }).welcome(8), []);
  assert.deepEqual(closed.sent, []);
  const ended = fakeChain({ start: T0 - 7200, end: T0 - 3600 });
  assert.deepEqual(await createWearables({ chain: ended, pieces, clock: () => T0 * 1000 }).welcome(8), []);
  // a refusal is logged and tried again next time (it isn't remembered as done)
  const logs = [];
  const flaky = fakeChain({ fail: Object.assign(new Error("reverted"), { refusal: { name: "ModulePaused" } }) });
  const W2 = createWearables({ chain: flaky, pieces, clock: () => T0 * 1000, log: (l) => logs.push(l) });
  assert.deepEqual(await W2.welcome(9), []);
  assert.match(logs.join("\n"), /didn't land: ModulePaused/);
  flaky.fail = null;
  assert.equal((await W2.welcome(9)).length, 1, "the next visit gives it");
});

test("the count: presents opened of 25, how many are out and waiting, and what the card says", () => {
  const p = { ...sendmasProgress(0b1011, 6), ends: ENDS * 1000 };
  assert.deepEqual([p.count, p.of, p.waiting, p.today, p.done, p.open], [3, 25, 3, false, false, true]);
  assert.equal(sendmasLine(p), "🎄 Sendmas Wrap: 3/25 presents");
  assert.match(sendmasStatus(p), /^3 presents are out and waiting for you\. Open them in any order, on any day, until /);
  assert.match(sendmasStatus({ ...p, ...sendmasProgress(0b11111, 6) }), /^1 present is out and waiting/);
  assert.equal(endsWords(ENDS * 1000, "en-US", "America/New_York").replace(/\s/g, " "), "Jan 1, 12:00 AM your time", "the hunt ends as the year does, Eastern time");
  assert.equal(sendmasStatus({ ...p, ...sendmasProgress(0b111111, 6) }, true, onDay(6, 21)), "You've opened every present so far. The next one appears in 3 h.");
  assert.match(sendmasStatus(p, false), /Open all 25 presents .* Sign in to start\./);
  const all = sendmasProgress(2 ** 25 - 1, 25);
  assert.deepEqual([all.count, all.done, all.waiting, all.open], [25, true, 0, false]);
  assert.match(sendmasStatus({ ...all, got: false }), /on its way to your wardrobe/);
  assert.match(sendmasStatus({ ...all, got: true }), /You opened all 25 presents: the wrap is yours/);
  assert.equal(sendmasStatus({ ...sendmasProgress(0b1, 26), got: false }), "Sendmas is over.");
  assert.equal(sendmasStatus({ ...sendmasProgress(0b1, 3), got: true }), "It's in your wardrobe.", "the Dec 1 welcome gift");
});

test("joining late is fine: all 25 opened on the last day earn the Sendmas Wrap, once, and 24 don't", async () => {
  const chain = fakeChain(), now = { ms: onDay(30, 20) }; // 3 PM Eastern on Dec 30, after the 25 days: the first time they play
  const { W, open, told, logs } = world(chain, now);
  for (let d = 25; d >= 2; d--) await open(21, d); // any order
  await settle();
  assert.deepEqual(chain.sent, [], "24 presents: not yet");
  let p = await W.sendmas(21);
  assert.deepEqual([p.count, p.waiting, p.done, p.ends], [24, 1, false, ENDS * 1000]);
  await open(21, 1);
  await settle();
  assert.deepEqual(chain.sent, [["wearablesGive", 21, 1]], "the 25th gives it, at once");
  assert.ok(told.some(([a, m]) => a === 21 && m.t === "gift" && m.sendmas && m.gifts[0].typeId === 355), "and tells the player");
  assert.match(logs.join("\n"), /#21 opened all 25 presents and got the Sendmas Wrap/);
  p = await W.sendmas(21);
  assert.equal(p.done, true);
  await W.welcome(21);
  await settle();
  assert.equal(chain.sent.filter(([, , g]) => g === 1).length, 1, "once");
  // a restart asks the chain again, and the chain says it was given
  const again = world(chain, now);
  await again.W.sendmas(21);
  await settle();
  assert.equal(chain.sent.filter(([, , g]) => g === 1).length, 1);
  assert.equal(again.told.length, 0);
});

test("a wrap that didn't land is tried again when they come back, even after the hunt; a later hunt gives none", async () => {
  const chain = fakeChain({ fail: Object.assign(new Error("reverted"), { refusal: { name: "ModulePaused" } }) }), now = { ms: ENDS * 1000 - 6 * 60_000 };
  const { W, open, logs } = world(chain, now);
  for (let d = 1; d <= 25; d++) await open(8, d);
  await settle();
  assert.deepEqual(chain.sent, []);
  assert.match(logs.join("\n"), /Sendmas Wrap for Send ID #8 didn't land: ModulePaused/);
  chain.fail = null;
  await W.sendmas(8);
  await settle();
  assert.deepEqual(chain.sent, [], "not within ten minutes");
  now.ms += 11 * 60_000; // the hunt is over now
  assert.equal((await W.sendmas(8)).day, 26);
  await settle();
  assert.deepEqual(chain.sent, [["wearablesGive", 8, 1]]);
  await assert.rejects(open(9, 1), /the hunt is over/);
  const next = world(fakeChain({ hunt: 2 }), { ms: onDay(3) });
  assert.equal((await next.W.sendmas(8)).giftId, 15, "2026's wrap is for 2026's hunt: the next one has a prize of its own");
  assert.equal(await world(fakeChain({ hunt: 3 }), { ms: onDay(3) }).W.sendmas(8), null, "and one with no prize has none");
});

test("every wearable has ERC-1155 metadata, by its 64-digit hex id; anything else has none", () => {
  const wrapId = (4n << 248n) | (1n << 200n) | 355n;
  const m = wearableMeta(ROOT, wrapId, "https://sendy.gg");
  assert.equal(m.name, "Sendmas Wrap");
  assert.equal(m.image, "https://sendy.gg/img/wardrobe/355.png");
  assert.ok(m.attributes.some((a) => a.trait_type === "Slot" && a.value === "Vehicle wrap"));
  assert.ok(m.attributes.some((a) => a.trait_type === "From" && a.value === "Sendmas: opened all 25 presents, Dec 1–25"));
  assert.equal(wearableMeta(ROOT, (4n << 248n) | (1n << 200n) | 1n, "").name, CATALOGUE.fits[0].name);
  assert.equal(wearableMeta(ROOT, 2n, ""), null, "SEND is no wearable");
  assert.equal(wearableMeta(ROOT, (4n << 248n) | (1n << 200n) | 99999n, ""), null, "a type that doesn't exist");
});

test("normalizeHex: #RGB and #RRGGBB (any case, the # optional) as #rrggbb; nothing else", () => {
  assert.equal(normalizeHex("#9EE81F"), "#9ee81f");
  assert.equal(normalizeHex("abc"), "#aabbcc");
  assert.equal(normalizeHex(" #FfF "), "#ffffff");
  for (const bad of ["", "#12", "#1234", "#12345g", "red", "#ff2bd6ff", null, 12, {}, "javascript:x"]) assert.equal(normalizeHex(bad), null, String(bad));
  // the ski gear keeps only clean colours: a short hex is read in full, a bad one is the default
  const g = cleanGear({ skis: { color: "#F0A", color2: "nope" } }, {});
  assert.equal(g.skis.color, "#ff00aa");
  assert.match(g.skis.color2, /^#[0-9a-f]{6}$/);
  // a car's paint: a preset's index, or the driver's own colour (the Pit Stop's wheel or hex), never anything else
  assert.equal(cleanCar({ id: CARS[0].id, paint: "#F0A" }).paint, "#ff00aa");
  assert.equal(cleanCar({ id: CARS[0].id, paint: 3 }).paint, 3);
  assert.equal(cleanCar({ id: CARS[0].id, paint: "url(x)" }).paint, CARS[0].paint);
});

test("one Vehicle wrap slot, 9 (the backdrop's before): every former backdrop is a wrap with a skin of its own", () => {
  assert.equal(SLOT_KEYS[9], "wrap");
  assert.equal(SLOT_NAMES[9], "vehicle wrap");
  assert.deepEqual(FIT_SLOTS.wrap, [9]);
  assert.equal(FIT_SLOTS.backdrop, undefined, "no backdrop slot beside it");
  assert.ok(NAMED_SLOTS > 9, "it always shows in the wardrobe");
  assert.match(readFileSync(path.join(ROOT, "game/public/js/meta/wrap.js"), "utf8"), /export const WRAP_SLOT = 9;/, "wrap.js (it imports three: read as text)");
  const wraps = CATALOGUE.fits.filter((x) => x.slot === "wrap");
  assert.deepEqual(wraps.map((t) => [t.id, t.wrap]), [[170, "launch"], [315, "snowynight"], [327, "aurora"], [355, "sendmas"], [367, "checkered"], [368, "holomoon"], [371, "mud"], [399, "blaze"], [410, "waves"], [421, "bedrock"], [432, "skyline"], [443, "thunderbolt"], [454, "glacier"], [465, "fireworks"]]);
  for (const t of wraps) assert.ok(WRAPS[t.wrap], `${t.name}: skin ${t.wrap}`);
  assert.ok(!CATALOGUE.fits.some((t) => t.slot === "backdrop"));
  // a wrap with no skin of its own (a Workshop-built one) still gets one, the same every time
  assert.deepEqual(skinOf("type999"), skinOf("type999"));
  assert.equal(skinOf("type999").paint, "plain");
});
