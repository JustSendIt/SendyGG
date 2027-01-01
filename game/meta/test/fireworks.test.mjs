// The New Year fireworks: ten minutes, the same for everyone from the second they began. The score (public/js/meta/
// fireworks/show.js) is made the same on every page, never asks for more shells at once than a graphics chip has rows
// for, and its parts follow each other with music the band knows; the world's server (meta/fireworks.mjs) only says when
// a show began: a press starts one for the whole world, a second press joins it, and on New Year's Eve one starts by
// itself a minute before midnight in every US time zone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACTS, MIDNIGHT, MIDNIGHTS, PICTURES, SECS, SHAPES, SHELLS, SWARM, WINDOW, actAt, buildScore, midnightNear, nextMidnight, nightAt, openAt, swarmAt } from "../../public/js/meta/fireworks/show.js";
import { THEMES } from "../../public/js/engine/audio/themes.js";
import { createFireworks } from "../fireworks.mjs";

const AT = { x: 12, z: -4, top: 236, deckR: 21 }; // (the Crystal Palace in Sendy Universe)
const source = (rel) => readFileSync(new URL(`../../public/js/${rel}`, import.meta.url), "utf8");

test("the fireworks: ten minutes, its parts one after the other, each with music the band knows", () => {
  assert.equal(SECS, 600);
  assert.equal(ACTS[0].at, 0);
  ACTS.forEach((a, i) => {
    const end = ACTS[i + 1]?.at ?? SECS;
    assert.ok(end > a.at, `${a.id} has some time`);
    assert.equal(actAt(a.at).id, a.id);
    assert.equal(actAt(end - 0.01).id, a.id);
    assert.ok(a.name.length > 3 && a.name.length < 24, `${a.id}'s name fits the bar`);
    if (a.music) assert.ok(THEMES[a.music[0]], `${a.id}'s music, ${a.music[0]}`);
  });
  assert.equal(ACTS.find((a) => a.id === "midnight").at, MIDNIGHT, "midnight is a minute in");
  assert.ok(ACTS.some((a) => a.music?.[0] === "auld"), "Auld Lang Syne is in it");
  // eight chords a section, every bar whole (16 sixteenths): the band plays it in time
  const auld = THEMES.auld;
  for (const [k, s] of Object.entries(auld.sections)) assert.equal(s.chords.length, 8, `Auld Lang Syne, section ${k}`);
});

test("the fireworks: one score, the same on every page, and never more alight at once than the biggest sky has room for", () => {
  const a = buildScore(AT), b = buildScore(AT);
  assert.equal(JSON.stringify(a), JSON.stringify(b), "nothing in it is left to chance");
  assert.ok(a.length > 1200, `${a.length} shells`);
  let last = -Infinity;
  for (const e of a) {
    const lit = e.at - e.rise;
    assert.ok(lit >= last - 1e-9, "in the order they are lit");
    last = lit;
    assert.ok(e.at >= 0 && e.at <= SECS, `a burst at ${e.at} s`);
    assert.ok([e.at, e.rise, e.life, e.size, e.seed, ...e.from].every(Number.isFinite), `whole numbers at ${e.at} s`);
    assert.ok([0, 1, 2].includes(e.pri), "how much it matters");
  }
  // most at once: in all, and of the ones a small screen shows (sky.js ROOM)
  const room = Object.fromEntries([...source("meta/fireworks/sky.js").matchAll(/(full|some|small): \{[^}]*slots: (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  assert.ok(room.full && room.some && room.small, "sky.js says how many it holds");
  const most = (top) => {
    let n = 0;
    for (let t = 0; t <= SECS + 5; t += 0.25) n = Math.max(n, a.filter((e) => e.pri <= top && e.at - e.rise <= t && e.at + e.life > t).length);
    return n;
  };
  assert.ok(most(2) <= room.full, `${most(2)} at once, room for ${room.full}`);
  // and never a dull moment: from the first rocket to the last, something goes up every few seconds
  const bursts = a.map((e) => e.at).sort((x, y) => x - y);
  for (let i = 1; i < bursts.length; i++) assert.ok(bursts[i] - bursts[i - 1] < 9, `nothing between ${bursts[i - 1]} s and ${bursts[i]} s`);
  assert.ok(bursts[0] < 20 && bursts.at(-1) > 575, "from the start to the end");
});

test("the fireworks: the lights in the sky spell the countdown, the year and the words", () => {
  for (const [from, to, what] of SWARM) {
    assert.ok(to > from && from >= 0 && to <= SECS, `${what} at ${from} s`);
    assert.equal(swarmAt((from + to) / 2).what, what);
  }
  for (let n = 10; n >= 1; n--) assert.equal(swarmAt(MIDNIGHT - n + 0.5).what, String(n), `${n} s to midnight`);
  assert.equal(swarmAt(MIDNIGHT + 1).what, "2027");
  assert.equal(new Set(PICTURES).size, PICTURES.length);
  assert.ok(PICTURES.includes("HAPPY|NEW YEAR") && PICTURES.includes("SEND IT!"));
  assert.ok(Object.keys(SHAPES).length >= 6 && Object.keys(SHELLS).length >= 12, "pictures and kinds enough");
});

test("the fireworks: they make their own night, and give the real hour back", () => {
  assert.ok(nightAt(0) < 0.1);
  for (const t of [20, 60, 300, 560]) assert.ok(nightAt(t) > 0.95, `night at ${t} s`);
  assert.ok(nightAt(SECS) < 0.5, "on its way back as the last of it goes out (index.js takes it the rest of the way)");
  for (let t = 0; t < SECS; t += 0.5) assert.ok(Math.abs(nightAt(t + 0.5) - nightAt(t)) < 0.15, `no jump at ${t} s`);
});

test("the fireworks: from the second Sendmas ends until January does, and by themselves at midnight in six US time zones", () => {
  assert.equal(WINDOW.from, Date.UTC(2027, 0, 1, 5), "midnight Eastern as 2027 begins: Sendmas's last second");
  assert.equal(WINDOW.to, Date.UTC(2027, 1, 1, 5), "midnight Eastern as January ends, with the hunt");
  assert.equal(MIDNIGHTS[0].at, WINDOW.from, "the first countdown's zero is that very second");
  assert.ok(!openAt(WINDOW.from - 1) && openAt(WINDOW.from) && openAt(WINDOW.to - 1) && !openAt(WINDOW.to));
  assert.deepEqual(MIDNIGHTS.map((m) => [m.zone, new Date(m.at).toISOString()]), [
    ["Eastern", "2027-01-01T05:00:00.000Z"],
    ["Central", "2027-01-01T06:00:00.000Z"],
    ["Mountain", "2027-01-01T07:00:00.000Z"],
    ["Pacific", "2027-01-01T08:00:00.000Z"],
    ["Alaska", "2027-01-01T09:00:00.000Z"],
    ["Hawaii", "2027-01-01T10:00:00.000Z"],
  ]);
  for (const m of MIDNIGHTS) {
    assert.equal(m.at - m.start, MIDNIGHT * 1000);
    assert.equal(midnightNear(m.start).zone, m.zone);
    assert.equal(midnightNear(m.start - 1)?.zone, undefined);
    assert.equal(midnightNear(m.start + SECS * 1000), null);
  }
  assert.equal(nextMidnight(MIDNIGHTS[0].start).zone, "Central");
  assert.equal(nextMidnight(MIDNIGHTS[5].start), null);
});

/** The world's half with a clock of its own; `said` is what it told everyone ("all") or one player (their name). */
function stage(at) {
  const c = { ms: at }, timers = [], said = [];
  const F = createFireworks({ clock: () => c.ms, wait: (fn, ms) => (timers.push({ fn, ms, at: c.ms + ms }), { unref() {} }) });
  F.attach({ all: (m) => said.push(["all", m]), one: (pl, m) => said.push([pl.name, m]) });
  return { c, timers, said, F };
}

test("the fireworks' server: a press starts them for everyone, a second one joins the same show", () => {
  const { c, said, F } = stage(Date.UTC(2027, 0, 10, 18));
  F.press({ name: "Ann", id: 1 });
  const [to, m] = said.at(-1);
  assert.equal(to, "all");
  assert.equal(m.t, "fireworks");
  assert.equal(m.by, "Ann");
  assert.ok(m.at >= c.ms && m.at <= c.ms + 5000, "in a moment");
  c.ms += 120_000;
  F.press({ name: "Bob", id: 2 });
  assert.equal(said.at(-1)[0], "Bob", "only whoever pressed is told");
  assert.equal(said.at(-1)[1].at, m.at, "the show that is on");
  F.hello({ name: "Cy", id: 3 });
  assert.deepEqual([said.at(-1)[0], said.at(-1)[1].at], ["Cy", m.at], "someone who comes in is told too");
  const n = said.length;
  c.ms = m.at + SECS * 1000 + 1;
  F.hello({ name: "Di", id: 4 });
  assert.equal(said.length, n, "nothing is on once it's over");
  F.press({ name: "Di", id: 4 });
  assert.equal(said.at(-1)[0], "all");
  assert.ok(said.at(-1)[1].at > m.at, "and the next press starts a new one");
  F.stop();
});

test("the fireworks' server: midnight comes by itself in each time zone, and there are none after January", () => {
  const { c, timers, said, F } = stage(MIDNIGHTS[0].start - 45_000);
  F.hello({ name: "Ann", id: 1 });
  for (const z of MIDNIGHTS) {
    // (a timer may be set for a shorter wait than asked, and set again)
    for (let i = 0; i < 50 && said.filter(([to, m]) => to === "all" && m.zone === z.zone).length === 0; i++) {
      const t = timers.at(-1);
      c.ms = Math.max(c.ms, t.at);
      t.fn();
    }
    const m = said.findLast(([to, x]) => to === "all" && x.zone === z.zone)?.[1];
    assert.ok(m, `${z.zone} midnight`);
    assert.equal(m.at, z.start);
  }
  c.ms = WINDOW.to + 1;
  F.press({ name: "Late", id: 9 });
  assert.deepEqual([said.at(-1)[0], said.at(-1)[1].at], ["Late", 0], "over: only the one who pressed hears it");
  F.stop();
});

test("the fireworks' server: before the New Year a press starts nothing, and the countdown's minute is joined", () => {
  const { c, said, F } = stage(WINDOW.from - 3 * 3_600_000);
  F.press({ name: "Early", id: 1 });
  assert.deepEqual(said, [["Early", { t: "fireworks", at: 0 }]], "only the one who pressed hears it, and nothing is on");
  assert.equal(F.now(), null);
  F.hello({ name: "Bea", id: 2 });
  assert.equal(said.length, 1);
  c.ms = MIDNIGHTS[0].start + 20_000; // 11:59:20 PM Eastern
  F.press({ name: "Cy", id: 3 });
  assert.deepEqual([said.at(-1)[0], said.at(-1)[1].at, said.at(-1)[1].join], ["Cy", MIDNIGHTS[0].start, true], "the countdown that is on");
  F.stop();
});

test("the fireworks' page: every button says what it does, and a show never outlives the world", () => {
  const src = source("meta/fireworks/index.js");
  for (const m of src.matchAll(/h\("button\.[^"]*", \{([^}]*)\}/g)) assert.match(m[1], /"data-tip"/, m[0].slice(0, 80));
  assert.match(src, /dispose\(\) \{[\s\S]*end\(\{ quiet: true \}\)/);
  assert.match(source("meta/world.js"), /fireworks/);
});
