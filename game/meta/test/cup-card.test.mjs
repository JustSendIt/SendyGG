// The tournament's part of a game's own page (public/js/party/cup.js): its card before the game, its tag while it's on,
// one card at a time when you're out or it's over, and the way back. On the harness's stand-in DOM, with the clock in hand.
import { beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { El, clientUrl, real, stub } from "./client-harness.mjs";

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
let now = 1000;
const pass = (ms) => { for (let left = ms; left > 0; left -= 50) (now += 50), mock.timers.tick(50); };
Object.defineProperty(performance, "now", { value: () => now });

real("party/cup.js", "tournaments/table.js", "meta/sendlings/launchplan.js", "routes.js");
const KEPT = { code: "TOURNA", token: "t", seat: 7, pass: "p", path: "/royale", game: "royale", party: "GAMEAB" };
let kept = KEPT, hear = null, said = [], went = [], busy = null;
stub("party/cuppass.js", { cupHere: () => kept, keepCup: (c) => (kept = c) });
stub("engine/rejoin.js", { busyWhile: (f) => (busy = f), playing() {}, keepAlive: (o) => ((hear = o.message), { send: (m) => said.push(m), stop() {} }) });
const root = new El("html");
globalThis.document = { createElement: (t) => new El(t), head: new El("head"), body: new El("body"), documentElement: root };
globalThis.window = globalThis;
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.defineProperty(globalThis, "location", { value: { protocol: "https:", host: "x", replace: (u) => went.push(u) }, configurable: true });
(globalThis.innerWidth = 1280), (globalThis.innerHeight = 800);

const SEATS = [[7, "Ada"], [8, "Bo"], [9, "Cy", "cy"]].map(([id, name, npc]) => ({ id, name, npc: npc ?? null, here: true, colors: null }));
const cup = (o) => ({ op: "cup", you: 7, cup: { code: "TOURNA", games: 3, n: 0, phase: "play", seats: SEATS, results: [], table: SEATS.map((s) => ({ id: s.id, points: 0, place: 1 })), game: { id: "royale", code: "GAMEAB", says: "Battle Royale Squad" }, ...o } });
const on = (o = {}) => cup({ game: { ...cup().cup.game, left: 600_000, ...o } });
const at = (cls) => document.body.children.find((e) => e.classList.contains(cls));
const shown = (cls) => Boolean(at(cls) && !at(cls).hidden);

const mod = await import(clientUrl("party/cup.js"));
mod.showCup();
beforeEach(() => (went = []));

test("a tournament's game: the card says what's played and who it waits for, and the page stays", () => {
  hear({ op: "hello" });
  assert.deepEqual(said.at(-1), { op: "join", code: "TOURNA", token: "t", keep: true, quiet: true });
  hear(cup({ seats: SEATS.map((s) => (s.id === 8 ? { ...s, here: false } : s)) }));
  assert.deepEqual([shown("cup-wait"), shown("cup-tag"), shown("cup-card")], [true, false, false]);
  assert.match(at("cup-wait").textContent, /Game 1 of 3 · Battle Royale Squad.*Waiting for Bo/);
  assert.ok(root.classList.contains("cup-waiting"));
  hear(on());
  assert.deepEqual([shown("cup-wait"), shown("cup-tag"), shown("cup-card")], [false, true, false]);
  assert.ok(!root.classList.contains("cup-waiting") && busy() === true, "nothing reloads the page in the middle of it");
  assert.deepEqual(went, [], "it's this game that's on: it stays");
});

test("out of it while others play on: the game's own word first, then one card with who still stands", () => {
  hear(on({ out: [9] }));
  pass(5000);
  assert.ok(!shown("cup-card"), "somebody else's out, not you");
  hear(on({ out: [9, 7] }));
  assert.ok(!shown("cup-card") && !root.classList.contains("cup-done"), "who took you out has the screen first");
  pass(2000);
  assert.ok(!shown("cup-card"));
  pass(600);
  assert.ok(shown("cup-card") && root.classList.contains("cup-done"), "the game's own card makes room (cup.css)");
  assert.match(at("cup-card").textContent, /You're out.*Still standing: Bo/);
  assert.ok(!/Still standing:[^]*Cy/.test(at("cup-card").textContent.split("Ada")[0]), "not who's out too");
  hear(on({ out: [9, 7] }));
  assert.ok(shown("cup-card"), "and it stays up");
  assert.deepEqual(went, []);
  at("cup-card").querySelector("button").onclick();
  assert.deepEqual(went, ["/tournaments?party=TOURNA"], "its button: wait in the hall");
});

const fresh = async () => { kept = KEPT; document.body = new El("body"); root.className = ""; (await import(`${clientUrl("party/cup.js")}?${Math.random()}`)).showCup(); };

test("too late for its start: who's playing, and the way to the hall", async () => {
  await fresh();
  hear(on({ out: [7], late: [7] }));
  pass(2500);
  assert.match(at("cup-card").textContent, /You missed the start.*Playing: Bo and Cy/);
  assert.ok(!/You're out|Still standing/.test(at("cup-card").textContent));
  at("cup-card").querySelector("button").onclick();
  assert.deepEqual(went, ["/tournaments?party=TOURNA"]);
});

test("a game that's over, or broke off: back to the tournament", async () => {
  await fresh();
  hear(on());
  const places = [{ id: 7, place: 1 }, { id: 8, place: 2 }, { id: 9, place: 3 }];
  hear(cup({ phase: "board", n: 1, game: null, results: [{ game: "royale", says: "Battle Royale Squad", places, points: { 7: 2, 8: 1, 9: 0 } }], table: [{ id: 7, points: 2, place: 1 }, { id: 8, points: 1, place: 2 }, { id: 9, points: 0, place: 3 }] }));
  assert.ok(!shown("cup-card"), "the game's own ending has the screen first");
  pass(2500);
  assert.ok(shown("cup-card") && /\+2 points/.test(at("cup-card").textContent));
  assert.deepEqual(went, []);
  pass(9500);
  assert.deepEqual(went, ["/tournaments?party=TOURNA"], "back by itself, once");
  went = [];
  await fresh();
  hear(on());
  hear(cup({ phase: "pick", game: null }));
  assert.deepEqual(went, ["/tournaments?party=TOURNA"], "it broke off: another's being picked");
});
