// The Sendlands' path (public/realm/citadel/path.js) and its guide (public/js/meta/land/guide.js): from a new hero to a
// walked Path there is always one next step, it always has a place, and the way there goes through the gates and doors.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { ANCHORS, GATES, insideWall } from "../../public/realm/citadel/geo.js";
import { goalOf, rewardsAt, stepGoal, wayTo } from "../../public/realm/citadel/path.js";
import { advance, cantStart, giverSpot } from "../../public/realm/citadel/quests.js";
import { ROOMS } from "../../public/realm/citadel/rooms.js";

const cat = JSON.parse(readFileSync(new URL("../../public/meta/citadel-catalogue.json", import.meta.url), "utf8"));
const NOW = Date.UTC(2026, 11, 23, 12), HOME = { x: ANCHORS.flame.at[0], y: ANCHORS.flame.at[1] };
const hero = (level = 1) => ({ cat, quests: {}, tracked: null, levels: Object.fromEntries(cat.skills.map((s) => [s.id, level])), xp: {} });
const good = (g, why) => {
  assert.ok(g.title && g.title.length <= 60, `${why}: a short title (${g.title})`);
  assert.doesNotMatch(`${g.title} ${g.sub}`, /undefined|NaN|_|null/, `${why}: ${g.title} / ${g.sub}`);
  if (g.kind !== "done") assert.ok(g.spot && Number.isFinite(g.spot.x) && Number.isFinite(g.spot.y) && g.spot.name, `${why}: a place (${g.title})`);
};

test("a new hero's first step is the Sage, close by, and says so in plain words", () => {
  const g = goalOf(hero(), HOME, NOW);
  assert.deepEqual([g.kind, g.key, g.title, g.sub, g.chapter], ["start", "flame", "Talk to The Sage", "The Flame Within", 1]);
  assert.ok(Math.hypot(g.spot.x - HOME.x, g.spot.y - HOME.y) < 150, "in sight of where you arrive");
});

test("every step of every quest has a title and a place", () => {
  for (const q of cat.quests) for (const [i, step] of q.steps.entries()) good({ kind: "step", sub: q.name, ...stepGoal(step, q, HOME, cat) }, `${q.key} step ${i + 1}`);
});

test("walked from the first day to the last chapter, there is always one next step", () => {
  const S = hero(), done = [];
  let at = HOME, level = 1;
  for (let k = 0; k < 4000 && done.length < cat.quests.filter((q) => q.kind === "main").length; k++) {
    const g = goalOf(S, at, NOW + k * 1000);
    good(g, `move ${k}`);
    if (g.spot) at = { x: g.spot.x, y: g.spot.y };
    const q = cat.quests.find((n) => n.key === g.key);
    if (g.kind === "start" || ((g.kind === "level" || g.kind === "daily") && q && !cantStart(q, S.quests, S.levels, NOW + k * 1000))) {
      S.quests[q.key] = { step: 0, counts: 0, done: false, at: NOW };
      S.tracked = q.key;
    } else if (g.kind === "step") {
      const st = S.quests[q.key];
      st.step + 1 >= q.steps.length ? ((st.done = true), (st.at = NOW + k * 1000), (S.tracked = null), q.kind === "main" ? done.push(q.key) : 0) : st.step++;
    } else assert.equal(g.kind, "level", `move ${k}: ${g.kind}`);
    if (k % 6 === 5 && level < 99) for (const s of Object.keys(S.levels)) S.levels[s] = level += s === "attack" ? 1 : 0; // (they grow as they go)
  }
  assert.deepEqual(done, cat.quests.filter((q) => q.kind === "main").map((q) => q.key), "the whole Path, in order");
});

test("a drill that needs something done first sends you there first: the hedge, then the breathing stones", () => {
  const q = cat.quests.find((n) => n.key === "flame"), step = q.steps.find((s) => s.type === "learn"), at = (did) => stepGoal(step, q, HOME, cat, [], did, NOW);
  const first = at(null), then = at({ id: "garden:prune", at: NOW - 5000 });
  assert.deepEqual([first.title, first.spot.name], ["Prune the hedge", "The hedge"]);
  assert.deepEqual([then.title, then.spot.name], ["Breathe at the stones", "The breathing stones"]);
  assert.equal(at({ id: "garden:prune", at: NOW - 200_000 }).title, "Prune the hedge", "too long ago: again");
  for (const n of cat.quests) for (const s of n.steps) if (s.type === "work" || s.type === "learn") good({ kind: "step", sub: n.name, ...stepGoal(s, n, HOME, cat) }, `${n.key} ${s.type}`);
});

test("a foe of the kind you're after, in sight, is where the light stands", () => {
  const q = cat.quests.find((n) => n.steps.some((s) => s.type === "kill" && s.monster !== "*")), step = q.steps.find((s) => s.type === "kill" && s.monster !== "*");
  assert.equal(stepGoal(step, q, HOME, cat).foe, step.monster, "and more of that kind turn up (monsters.js want)");
  const g = stepGoal(step, q, HOME, cat, [{ key: "nobody", x: 1, y: 1 }, { key: step.monster, x: HOME.x + 20, y: HOME.y }]);
  assert.deepEqual([g.spot.x, g.spot.y], [HOME.x + 20, HOME.y]);
});

test("gathering: a spot you've used up sends you on to the next one, unless it's back before you'd get there", () => {
  const q = cat.quests.find((n) => n.key === "patience"), i = q.steps.findIndex((s) => s.type === "gather"), S = { ...hero(), quests: { patience: { step: i, counts: [], done: false } } };
  const first = goalOf(S, HOME, NOW).spot, P = { x: first.x, y: first.y };
  assert.equal(goalOf(S, P, NOW).spot.node, first.node, "fresh: the one at your feet");
  const next = goalOf({ ...S, world: { nodes: { [first.node]: NOW + 60_000 } } }, P, NOW).spot;
  assert.notEqual(next.node, first.node, "used up: another");
  assert.ok(Math.hypot(next.x - P.x, next.y - P.y) / 8.8 < 60, "and one nearer than the wait");
  assert.equal(goalOf({ ...S, world: { nodes: { [first.node]: NOW + 500 } } }, P, NOW).spot.node, first.node, "back in a moment: stay");
  assert.equal(goalOf({ ...S, world: { nodes: { [first.node]: NOW - 1 } } }, P, NOW).spot.node, first.node, "back already");
});

test("the way there: a gate through the walls, a door into a building, the thing itself once you're in", () => {
  const out = { x: HOME.x, y: HOME.y - 900, r: 5, name: "a shrine" };
  assert.ok(insideWall(HOME.x, HOME.y) > 0 && insideWall(out.x, out.y) <= 0);
  const north = GATES.find((g) => g.id === "north"), w = wayTo(HOME, out);
  assert.deepEqual([w.x, w.y, w.last], [north.at[0], north.at[1], false]);
  assert.deepEqual([wayTo({ x: north.at[0], y: north.at[1] - 30 }, out).x, wayTo({ x: north.at[0], y: north.at[1] - 30 }, out).last], [out.x, true], "past the gate, straight on");
  assert.equal(wayTo({ x: north.at[0], y: north.at[1] + 3 }, out).last, true, "in the gate, already straight on");
  const room = ROOMS.find((r) => !r.open), spot = { x: 0, y: 0, r: 3, name: room.name, room: room.id, in: { x: 5, y: 6, r: 1, name: "the anvil" } };
  assert.deepEqual([wayTo(HOME, spot, room.id).x, wayTo(HOME, spot, room.id).last], [5, true]);
  assert.equal(wayTo(HOME, spot, "elsewhere").out, true);
  assert.equal(wayTo(HOME, null), null);
});

test("a level says what it gave and what the next one will", () => {
  const ten = rewardsAt("fishing", 10, cat);
  assert.ok(ten.now.some((t) => /tier unlocked/.test(t)) && ten.now.includes("1 talent point"));
  assert.equal(rewardsAt("fishing", 4, cat).next.level, 10);
  assert.ok(giverSpot("The Sage") && typeof advance === "function");
});

test("the marker: on the goal in view, at the screen's edge towards it out of view", async () => {
  register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { if (s === "three") return n("${new URL("../../../node_modules/three/build/three.module.js", import.meta.url)}", c); if (s.startsWith("/realm/")) return n("${new URL("../../public", import.meta.url)}" + s, c); return n(s, c); }`));
  const { iconOf, metres, placeMark } = await import("../../public/js/meta/land/guide.js");
  const tan = Math.tan(Math.PI / 6), at = (x, y, z) => placeMark({ x, y, z }, tan, 16 / 9, 1280, 720);
  const mid = at(0, 0, -50);
  assert.deepEqual([mid.x, mid.y, mid.off], [640, 360, false]);
  const right = at(400, 0, -20), left = at(-400, 0, -20), back = at(3, 0, 60);
  assert.ok(right.off && right.x > 1100 && Math.abs(right.turn) < 0.2);
  assert.ok(left.off && left.x < 200 && Math.abs(Math.abs(left.turn) - Math.PI) < 0.2);
  assert.ok(back.off && back.y > 500, "behind you: at the foot of the screen");
  for (const m of [right, left, back]) assert.ok(m.x >= 60 && m.x <= 1220 && m.y >= 70 && m.y <= 570, "always whole on the screen");
  assert.deepEqual([metres(81.4), metres(1430), metres(0.2)], ["81 m", "1.4 km", "1 m"]);
  assert.equal(iconOf({ kind: "start" }, cat), "❗");
  assert.equal(iconOf({ kind: "step", key: "patience", at: 3 }, cat), "⚔️");
});
