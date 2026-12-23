// Each world's own main quest loop (the owner, 2026-12-06: "keep the main quest loop only for the playground mode and
// each world to have their own main quest loops that take priority for the world that the user is in. So the whole
// chapter system keep just for the playground mode and have the individual world quest loops replace that depending
// on what world they are in"): the chapters are the Playground's (shown, checked and introduced only there); Sendy
// Universe, the Kingdom Realm and the Colosseum each have a loop of their own, judged from the world, kept in the save
// and never touching the chapters' progress; the Sendlands' own quest is its HUD row; the HUD shows a world's loop
// first and its Go takes you to the next step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { real, stub, clientUrl } from "./client-harness.mjs";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (f) => readFileSync(path.join(GAME, f), "utf8");
const P = { done: { "fn:Faucet.drip": 1 }, story: { chapters: { spark: 1 }, titles: [] } };
let ww = "world", saves = 0;
stub("state.js", { P, save: () => saves++ });
stub("nav.js", { worldWordNow: () => ww });
real("engine/questline.js", "meta/loops.js", "meta/bus.js", "routes.js");
globalThis.location = { pathname: "/world", assign(p) { this.assigned = p; } };
const Q = await import(clientUrl("engine/questline.js"));
const LP = await import(clientUrl("meta/loops.js"));
const { bus } = await import(clientUrl("meta/bus.js"));
const L = buildSpiral(JSON.parse(src("public/meta/universe3d.json")), locationsOf().LOCATIONS);

test("quest loops: the chapters only in the Playground; a world's own loop first wherever it has one", () => {
  location.pathname = "/playground";
  Q.clearLoop();
  assert.equal(LP.loopForPage({ world: "playground" }), null, "the Playground: no loop of its own but the chapters");
  assert.equal(Q.storyHere(), true);
  location.pathname = "/world";
  assert.equal(Q.storyHere(), false, "Sendy Universe: not the chapters");
  ww = "playground";
  location.pathname = "/loc/forge";
  assert.equal(Q.storyHere(), true, "a place's page in a tab playing the Playground: the chapters");
  ww = "world";
  assert.equal(Q.storyHere(), false);
  assert.equal(LP.loopForPage({ world: "universe" }).id, "universe");
  assert.equal(Q.currentLoop().id, "universe");
  assert.equal(Q.storyHere(), false, "never the chapters where a world has its own");
  assert.equal(LP.loopForPage({ land: "kingdomcity" }).id, "realm");
  assert.equal(LP.loopForPage({ land: "colosseum" }).id, "colosseum");
  assert.equal(LP.loopForPage({ land: "citadel" }), null, "the Sendlands: its own (realm/citadel)");
  assert.equal(LP.loopForPage({ land: "robinhoodworld" }), null, "a World Kit world: its own (kit)");
  // the HUD reads it; the chapters' Story checks and intros only in the Playground
  const hud = src("public/js/engine/hud.js"), main = src("public/js/main.js");
  assert.match(hud, /const lo = loopObjective\(\), story = !lo && storyHere\(\), o = story \? Story\.objective\(\) : null;/);
  assert.match(hud, /if \(currentLoop\(\)\) return void \(closeSheet\(\), goLoop\(\)\);/, "Go (and Q, a pad's Y) the world's loop first");
  assert.match(main, /if \(storyHere\(\)\) await Story\.check\(\);/);
  assert.match(main, /if \(storyHere\(\)\) await Story\.maybeIntro\(\);/);
  assert.match(main, /m\.loopForPage\(\{ land, world: land \? null : head === "playground" \? "playground" : "universe" \}\)/);
  assert.match(src("public/realm/citadel/index.js"), /setLoop\(\{\s*id: 'sendlands', world: 'The Sendlands'/, "the Sendlands' quest is its row");
});

test("quest loops: Sendy Universe's, The Ascension, walked through the world, into its rooms and round its districts", () => {
  const U = LP.LOOPS.universe;
  U.reset();
  const before = JSON.stringify({ done: P.done, story: P.story });
  const calls = [];
  const pos = { x: 0, y: 0, z: 0 };
  const world = { layout: L, player: { pos, state: { grounded: true } }, rooms: { list: [] }, region: null, warp: (o) => calls.push(["warp", o]), goTo: (id) => calls.push(["goTo", id]), goToPoint: (pt) => calls.push(["pt", pt.name]) };
  const { judge } = LP.attachUniverse(world);
  const Pl = L.palace, S = Pl.stair, D2R = Math.PI / 180, at = (b, r, y) => Object.assign(pos, { x: Pl.x + Math.sin(b * D2R) * r, y, z: Pl.z - Math.cos(b * D2R) * r });
  assert.equal(Q.currentLoop().id, "universe");
  assert.equal(Q.loopObjective().step.title, "Stand on the Ascension Deck");
  at(0, 15, Pl.deck.y), judge();
  assert.ok(U.done("deck"));
  const bal = S.legs.filter((l) => l.balcony)[1];
  at(bal.bm, bal.R0 + S.hw + 3, bal.y0), judge();
  assert.ok(U.done("balcony"), "a balcony");
  const t1 = S.legs.find((l) => l.terrace === 1);
  at(t1.b1, 23.5, t1.y0), judge();
  assert.ok(U.done("terrace"), "a terrace");
  Q.loopObjective(); // (Go to the foot)
  Q.goLoop();
  assert.deepEqual(calls.at(-1), ["pt", "the Grand Stair's foot"]);
  Object.assign(pos, { x: S.pts[0].x + 2, y: 0.4, z: S.pts[0].z }), judge();
  assert.ok(U.done("foot"), "down at the stair's foot");
  // into a room (one that's drawn), and its counter
  const room = { room: {}, pl: { p: { id: "forge", x: 50, z: -140, ry: 0.4 } }, fx0: -3, fx1: 3, fz0: -5, fz1: 1, doorAt: { x: 51, z: -136 } };
  world.rooms.list.push(room);
  Q.goLoop();
  assert.deepEqual(calls.at(-1), ["goTo", "forge"], "Go: the nearest building with a room");
  Object.assign(pos, { x: 50 + Math.cos(0.4) * 1 + Math.sin(0.4) * -2, y: 0.5, z: -140 - Math.sin(0.4) * 1 + Math.cos(0.4) * -2 }), judge();
  assert.ok(U.done("room"), "in a building");
  bus.emit("roomOpen", { id: "forge" });
  assert.ok(U.done("counter"));
  // round the districts: each counted once, the palace's own island not one of them
  bus.emit("enterRegion", { region: Pl.id });
  const ds = L.districts.filter((d) => d.id !== Pl.id);
  assert.equal(ds.length, 8);
  for (const d of ds.slice(0, 7)) bus.emit("enterRegion", { region: d.id });
  bus.emit("enterRegion", { region: ds[0].id });
  assert.match(Q.loopObjective().step.title, /Visit every district \(7\/8\)/);
  Q.goLoop();
  assert.deepEqual(calls.at(-1), ["pt", ds[7].name], "Go: the district not yet walked into");
  bus.emit("enterRegion", { region: ds[7].id });
  assert.ok(U.done("districts"));
  // and back up the stair onto its last landing
  const top = S.legs.at(-1);
  at(top.bm, top.R0, top.y0), judge();
  assert.ok(U.done("ascend"));
  const o = Q.loopObjective();
  assert.ok(o.done && o.n === o.total && o.total === 8, JSON.stringify(o));
  // the chapters' progress untouched; the loop's in the save
  assert.equal(JSON.stringify({ done: P.done, story: P.story }), before);
  assert.ok(P.loops.universe.done.ascend && saves > 0);
});

test("quest loops: the Kingdom Realm's and the Colosseum's, each from its own pages and events", () => {
  const R = LP.LOOPS.realm, C = LP.LOOPS.colosseum;
  R.reset();
  C.reset();
  for (const w of ["kingdomcity", "kingdomfields", "kingdomwoods", "kingdomdocks"]) LP.loopForPage({ land: w });
  assert.match(Q.loopObjective().step.title, /five areas \(4\/5\)/);
  Q.goLoop();
  assert.equal(location.assigned, "/kingdomavenues", "Go: the area not yet walked");
  LP.loopForPage({ land: "kingdomavenues" });
  bus.emit("realmKill", { kind: "slime" });
  for (const w of ["monsterlair", "crystaltunnels", "hollow", "blacksmith", "clubhouse"]) LP.loopForPage({ land: w });
  assert.ok(Q.loopObjective().done, "the realm walked");
  LP.loopForPage({ land: "colosseum" });
  assert.equal(Q.loopObjective().step.title, "Climb to the stands");
  bus.emit("colosseumParty", { role: "watcher" });
  assert.ok(C.done("stands") && C.done("party"));
  bus.emit("colosseumBout", { res: {} });
  assert.ok(Q.loopObjective().done && Q.loopObjective().world === "The Send Colosseum");
});

test("quest loops: a World Kit world's own quest is its row (kit/install.js's worldQuest), gone once you leave", () => {
  let went = 0;
  bus.emit("worldQuest", { world: "Robinhood World", title: "The Castle Tour", n: 2, of: 6, step: "Visit the Vault", text: "Through the gate", done: false, go: () => went++ });
  assert.equal(Q.currentLoop().id, "kit");
  assert.equal(Q.storyHere(), false, "never the chapters in a kit world");
  const o = Q.loopObjective();
  assert.deepEqual([o.world, o.title, o.n, o.total, o.step.title, o.done], ["Robinhood World", "The Castle Tour", 2, 6, "Visit the Vault", false]);
  Q.goLoop();
  assert.equal(went, 1, "Go: the kit's own way to the step");
  bus.emit("worldQuest", { world: "Robinhood World", title: "The Castle Tour", n: 6, of: 6, step: "Done", text: "", done: true, go: null });
  assert.ok(Q.loopObjective().done);
  bus.emit("worldQuest", null);
  assert.equal(Q.currentLoop(), null, "left the world: no row");
});
