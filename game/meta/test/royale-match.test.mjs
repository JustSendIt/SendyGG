// Send Royale's match (meta/royale-match.mjs) and its computer players (meta/royale-bots.mjs): a whole match of 100
// runs to one winner inside the clock and the CPU budget; the zone hurts slowly, then faster; the computer players'
// aim is a person's, not a machine's (their hit rates held in a band at 10, 50 and 150 m, and never an instant kill);
// a person's page is kept honest (too fast, inside a wall, a gun it hasn't got, faster than the gun fires).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueOf } from "../../public/js/meta/royale/map.js";
import { DROP, ROYALE, outsideDps, rocketAt, zoneAt } from "../../public/js/meta/royale/rules.js";
import { GUNS, ITEMS, tank } from "../../public/js/meta/royale/arsenal.js";
import { TUNE } from "../../public/js/meta/player.js";
import { createMatch } from "../royale-match.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));
const DT = 1 / 30;

/** Two players alone on the island's flattest open ground, `m` apart: a computer player with a gun and a target. */
function duel(m, gun = "assault", seed = 4242) {
  const M = createMatch({ id: "duel", seed, catalogue: CAT, people: [{ pid: "me", name: "Me" }] });
  const city = M.map.places.find((p) => p.kind === "city");
  // a straight run of open ground through the city's plaza (no walls between)
  let best = null;
  for (let a = 0; a < Math.PI * 2 && !best; a += 0.05) {
    const x0 = city.x + Math.cos(a) * 4, z0 = city.z + Math.sin(a) * 4, x1 = x0 + Math.cos(a) * m, z1 = z0 + Math.sin(a) * m;
    if (M.blocked(x0, z0) || M.blocked(x1, z1)) continue;
    if (M.W.clear({ x: x0, y: M.map.heightAt(x0, z0) + 1.5, z: z0 }, { x: x1, y: M.map.heightAt(x1, z1) + 1.0, z: z1 }) && M.W.clear({ x: x0, y: M.map.heightAt(x0, z0) + 1.5, z: z0 }, { x: x1, y: M.map.heightAt(x1, z1) + 1.6, z: z1 })) best = [x0, z0, x1, z1];
  }
  assert.ok(best, `open ground ${m} m long`);
  const bot = M.all.find((p) => p.bot), me = M.players.get("me");
  for (const p of M.all) if (p !== bot && p !== me) p.alive = false;
  const put = (p, x, z) => Object.assign(p, { state: "ground", x, z, y: M.map.heightAt(x, z), hist: [] });
  put(bot, best[0], best[1]);
  put(me, best[2], best[3]);
  bot.slots[0] = { id: gun, rarity: 0, mag: 999 };
  bot.cur = 0;
  bot.yaw = Math.atan2(me.x - bot.x, me.z - bot.z);
  bot.brain.look = 0; // (it looks round first: it has just turned the corner)
  bot.brain.settle = -1e3; // (long since geared up and looking for trouble, and bold: it takes on anyone in its gun's reach)
  bot.brain.bold = 1;
  me.hp = 1e6; // (a target that never falls: its damage is the count)
  M.t = 300; // (well after the drop)
  bot.brain.foe = me; // (it has spotted them: spotting someone far off is its own business, not its aim's)
  bot.brain.seen = M.t;
  bot.brain.react = M.t + 0.4;
  // every circle on the two of them (so neither has the zone to run from)
  for (const c of M.plan.zone) Object.assign(c, { x: (best[0] + best[2]) / 2, z: (best[1] + best[3]) / 2, r: Math.max(c.r, 200) });
  return { M, bot, me };
}

test("royale bots: a person's aim at 10, 50 and 150 m (hits in a band), never a laser", () => {
  const rates = {};
  for (const [m, lo, hi] of [[10, 0.5, 0.9], [50, 0.15, 0.55], [150, 0.02, 0.25]]) {
    let shots = 0, hits = 0;
    for (const seed of [11, 22, 33, 44]) {
      const { M, bot, me } = duel(m, "assault", seed);
      const fired0 = bot.slots[0].mag;
      let n = 0;
      const was = me.out.length;
      for (let i = 0; i < 30 * 8; i++) M.tick(DT);
      for (const msg of me.out.slice(was)) if (msg.t === "hurt" && msg.by === bot.pid) n++;
      shots += fired0 - bot.slots[0].mag;
      hits += n;
    }
    rates[m] = hits / Math.max(1, shots);
    assert.ok(shots > 20, `${m} m: it fired (${shots})`);
    assert.ok(rates[m] >= lo && rates[m] <= hi, `${m} m: ${(rates[m] * 100).toFixed(0)}% of its shots hit (${lo * 100}–${hi * 100}%)`);
  }
  assert.ok(rates[10] > rates[50] && rates[50] > rates[150], "worse the farther");
  if (process.env.ROYALE_SHOW) console.log("hit rates", rates);
});

test("royale bots: it takes them a while to put you down (a reaction, then bursts), never an instant kill", () => {
  const times = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { M, bot, me } = duel(30, "assault", seed);
    me.hp = 100; me.sh = 100;
    const t0 = M.t;
    for (let i = 0; i < 30 * 20 && me.alive; i++) M.tick(DT);
    times.push(me.alive ? 20 : M.t - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  if (process.env.ROYALE_SHOW) console.log("times to put a full 200 down at 30 m", times);
  assert.ok(times[0] >= 1.0, `the quickest: ${times[0].toFixed(2)} s (the gun alone could do it in ${(6 * 60 / GUNS.assault.rpm).toFixed(1)} s)`);
  assert.ok(median >= 1.5 && median <= 12, `the median: ${median.toFixed(2)} s`);
});

test("royale zone: slow outside at first, then faster; nobody hurt inside", () => {
  assert.ok(outsideDps(0) === 1 && outsideDps(5) < 3 && outsideDps(20) > 6 && outsideDps(120) === 20);
  const M = createMatch({ id: "zone", seed: 4242, catalogue: CAT, people: [{ pid: "me", name: "Me" }] });
  const me = M.players.get("me"), bot = M.all.find((p) => p.bot);
  M.t = 300;
  const Z = zoneAt(M.plan, M.t);
  // out past its edge
  const a = Math.atan2(me.z - Z.z, me.x - Z.x);
  Object.assign(me, { x: Z.x + Math.cos(a) * (Z.r + 50), z: Z.z + Math.sin(a) * (Z.r + 50), hp: 100, sh: 100 });
  me.y = M.map.heightAt(me.x, me.z);
  // one other left (so the match goes on), unarmed, in the middle of the zone
  M.all.forEach((p) => p.bot && p !== bot && (p.alive = false));
  const [bx, bz] = M.freeNear(Z.x, Z.z);
  Object.assign(bot, { state: "ground", x: bx, z: bz, y: M.map.heightAt(bx, bz), slots: [null, null, null, null, null] });
  me.state = "ground";
  let hp10 = null;
  for (let i = 0; i < 30 * 20; i++) { M.tick(DT); if (hp10 === null && M.t >= 310) hp10 = me.hp; }
  assert.ok(hp10 >= 75 && hp10 <= 92, `10 s out: ${hp10} health left`);
  assert.ok(me.hp < 40, `20 s out: ${me.hp} left`);
  assert.equal(me.sh, 100, "the zone eats health, not shield");
});

test("royale match: a person's page is kept honest", () => {
  const { M, me } = duel(10);
  const x = me.x, z = me.z;
  M.input("me", { t: "mv", p: [x + 400, me.y, z] }); // (400 m in a tick)
  assert.equal(me.x, x, "too fast: put back");
  assert.ok(me.out.some((m) => m.t === "snap"));
  // a gun it hasn't got, and one faster than it fires
  M.input("me", { t: "shot", o: [me.x, me.y + 1.5, me.z], d: [1, 0, 0] });
  assert.ok(!me.out.some((m) => m.t === "hit"), "no gun, no shot");
  me.slots[0] = { id: "bolt", rarity: 0, mag: 5 };
  for (let k = 0; k < 5; k++) M.input("me", { t: "shot", o: [me.x, me.y + 1.5, me.z], d: [1, 0, 0] });
  assert.equal(me.slots[0].mag, 4, "a bolt sniper fires once a pull of its bolt");
  // a shot from far off where it stands
  M.input("me", { t: "shot", o: [me.x + 50, me.y + 1.5, me.z], d: [1, 0, 0] });
  assert.equal(me.slots[0].mag, 4);
});

test("royale match: 100 computer players play a whole match to one winner, inside the clock and the CPU budget", () => {
  for (const [seed, mode] of [[12345, "solo"], [777, "squad"]]) {
    const M = createMatch({ id: "full", seed, mode, catalogue: CAT, people: [], botNames: ["Sendy"] });
    assert.equal(M.all.length, ROYALE.players);
    let busy = 0;
    const t0 = performance.now();
    while (!M.over && M.t < ROYALE.matchMs / 1000 + 5) { const a = performance.now(); M.tick(DT); busy += performance.now() - a; }
    assert.ok(M.over, `seed ${seed}: it ended`);
    assert.ok(M.over.t <= ROYALE.matchMs / 1000 + 0.1, `seed ${seed}: by ${M.over.t.toFixed(0)} s`);
    const winners = M.over.places.filter((p) => p.place === 1);
    assert.ok(winners.length >= 1 && winners.length <= ROYALE.teams[mode] && new Set(winners.map((p) => p.team)).size === 1, `seed ${seed}: one winning team`);
    assert.ok(M.all.reduce((s, p) => s + p.kills, 0) > 40, `seed ${seed}: they fought`);
    // ≤ 15% of a core at 30 ticks a second: under 5 ms a tick on average
    const avg = busy / (M.t / DT);
    assert.ok(avg < 5, `seed ${seed}: ${avg.toFixed(2)} ms a tick`);
    void t0;
  }
});

test("royale match: a move pays for its whole distance in the time that really passed; it rises only as it may, never hangs in the air, never passes a wall", () => {
  const { M, me, bot } = duel(30);
  bot.alive = false;
  const g = (x, z) => M.map.heightAt(x, z);
  const ux = (bot.x - me.x) / Math.hypot(bot.x - me.x, bot.z - me.z), uz = (bot.z - me.z) / Math.hypot(bot.x - me.x, bot.z - me.z);
  const mv = (x, y, z) => M.input("me", { t: "mv", p: [x, y, z] });
  const snaps = () => me.out.filter((m) => m.t === "snap").length;
  // many moves inside one tick earn no time: 1 m each, the slack (2.5 s at the nitro) runs out near 38 m
  const x0 = me.x, z0 = me.z;
  M.t += 0.2;
  me.mvAt = M.t;
  for (let k = 1; k <= 50; k++) mv(x0 + ux * k, g(x0 + ux * k, z0 + uz * k), z0 + uz * k);
  const went = Math.hypot(me.x - x0, me.z - z0);
  assert.ok(snaps() > 0 && went < 40, `50 m inside one tick: put back after ${went.toFixed(1)} m`);
  assert.equal(snaps(), 1, "put back once: the moves its page sent before it heard are let by, unheard (no rubber band)");
  // steady at the run's own speed, a tick at a time: never put back
  me.bank = 1.5;
  const s0 = snaps();
  for (let k = 0; k < 20; k++) {
    M.t += 1 / 30;
    const x = me.x - ux * 0.29, z = me.z - uz * 0.29;
    mv(x, g(x, z), z);
  }
  assert.equal(snaps(), s0, "a run at 8.8 m/s is never refused");
  // straight up, a long way: refused (over the rocket's height in the drop, past a hop on foot)
  const y0 = me.y;
  mv(me.x, 1e15, me.z);
  assert.equal(me.y, y0, "a height past the sky is refused");
  M.t += 1 / 30;
  mv(me.x, me.y + 0.5, me.z);
  for (let k = 0; k < 40; k++) (M.t += 1 / 30), mv(me.x, me.y + 0.5, me.z);
  assert.ok(me.y - g(me.x, me.z) <= 5, `climbing on nothing stops at a hop (${(me.y - g(me.x, me.z)).toFixed(1)} m)`);
  // hanging a hop up with nothing under it: it is brought down to the ground within a couple of seconds
  for (let k = 0; k < 90; k++) (M.t += 1 / 30), mv(me.x, me.y, me.z);
  assert.ok(me.y - g(me.x, me.z) < 0.7, "hanging in the air: down to its floor");
  // quiet in the air: down too
  me.y += 3;
  me.ceil = Infinity;
  M.t += 2;
  M.tick(1 / 30);
  assert.ok(me.y - g(me.x, me.z) < 0.7, "no word, held up by nothing: down to its floor");
  // a jetpack lifts it while its fuel lasts, and burns while it does; then down again
  me.jet = { fuel: 4 };
  me.bank = 1.5;
  const start = me.y;
  for (let k = 0; k < 60; k++) (M.t += 1 / 30), mv(me.x, me.y + 0.3, me.z);
  assert.ok(me.y - start > 10, `the jetpack lifts it (${(me.y - start).toFixed(1)} m)`);
  assert.ok(me.jet.fuel < 4 - 1, `and burns (${me.jet.fuel.toFixed(2)} s left)`);
  // a wall between two free spots: never walked through in one move
  let wall = null;
  for (const b of M.map.buildings) {
    for (let a = 0; a < Math.PI * 2 && !wall; a += Math.PI / 8) {
      const cx = b.x, cz = b.z, h = g(cx, cz);
      if (!M.map.solidAt(cx, h + 1, cz, 0.05)) continue;
      for (let r = 2; r < 30 && !wall; r += 0.5) {
        const x1 = cx + Math.cos(a) * r, z1 = cz + Math.sin(a) * r;
        if (!M.map.solidAt(x1, g(x1, z1) + 1, z1, 0.05) && !M.map.solidAt(x1 - Math.cos(a) * 2.5, g(x1, z1) + 1, z1 - Math.sin(a) * 2.5, 0.05)) continue;
        const xa = x1 - Math.cos(a) * 3, za = z1 - Math.sin(a) * 3, xb = x1 + Math.cos(a) * 1.5, zb = z1 + Math.sin(a) * 1.5;
        if (!M.map.solidAt(xa, g(xa, za) + 1, za, 0.05) && !M.map.solidAt(xb, g(xb, zb) + 1, zb, 0.05) && M.map.solidAt(xa + (xb - xa) * 0.6, g(xa, za) + 1, za + (zb - za) * 0.6, 0.05)) wall = [xa, za, xb, zb];
      }
    }
    if (wall) break;
  }
  assert.ok(wall, "a wall with free ground on both sides");
  {
    Object.assign(me, { x: wall[0], z: wall[1], y: g(wall[0], wall[1]), jet: null, bank: 1.5, ub: 1.5, ceil: Infinity, floorY: null, snapAt: null });
    M.t += 1;
    mv(wall[2], g(wall[2], wall[3]), wall[3]);
    assert.equal(me.x, wall[0], "through a wall: put back");
  }
});

test("royale match: a teammate out while the team fights on waits for the team's place; leaving on the rocket is no match played", () => {
  const M = createMatch({ id: "duo", seed: 77, mode: "duo", catalogue: CAT, people: [{ pid: "a", name: "A", party: "p" }, { pid: "b", name: "B", party: "p" }] });
  const a = M.players.get("a"), b = M.players.get("b");
  assert.equal(a.team, b.team, "a party is one team");
  M.input("a", { t: "leave" });
  const out = a.out.find((m) => m.t === "out");
  assert.deepEqual([out.wait, out.place, out.played], [1, null, false], "the team fights on: no place yet; never left the rocket");
  // the team is put out later: the one already out hears the team's place
  M.input("b", { t: "leave" });
  const you = a.out.find((m) => m.t === "you");
  assert.ok(you && you.place > 1, "the team's place, once it is out");
  assert.equal(b.out.find((m) => m.t === "out").wait, 0);
  // odd values from a page never throw
  for (const v of [{ toString: 0 }, [1, { valueOf: 0 }, 2], null, "x".repeat(99)]) {
    M.input("b", { t: "pick", id: v, k: v });
    M.input("b", { t: "open", i: v });
    M.input("b", { t: "mv", p: v });
    M.input("b", { t: "shot", o: v, d: v, lag: v, n: v });
  }
});

test("royale match: a fall starts on the rocket's deck, as the page's does, and a fair fall and glide are never corrected; a silent page is brought down by the server", () => {
  const M = createMatch({ id: "fall", seed: 1471417668, catalogue: CAT, people: [{ pid: "me", name: "Me" }] });
  const me = M.players.get("me");
  const overLand = () => { const R = rocketAt(M.plan, M.t); return R.over && M.map.heightAt(R.x, R.z) > 8; };
  while (!overLand()) M.tick(1 / 30); // (over land: a fall into the sea is moved to the shore, a snap of its own)
  for (let k = 0; k < 30; k++) M.tick(1 / 30);
  const snaps = (p) => p.out.filter((m) => m.t === "snap").length;
  // the page jumps from its spot on the deck (up to 12 m off the middle, 6.6 m over it), a tick behind the server
  const R = rocketAt(M.plan, M.t - 1 / 30), c = Math.cos(R.ry), s = Math.sin(R.ry), off = { x: 2.4, z: -11.5 };
  M.input("me", { t: "jump" });
  assert.equal(me.state, "fall");
  assert.equal(me.y, DROP.rocketY + DROP.deckY, "the server's fall starts on the deck");
  let x = R.x + off.x * c + off.z * s, y = R.y + DROP.deckY, z = R.z - off.x * s + off.z * c, vy = -8;
  for (let k = 0; k < 1800 && me.state !== "ground"; k++) {
    M.tick(1 / 30);
    vy = me.state === "glide" ? -DROP.glide.sink : Math.max(-DROP.fall.terminal, vy - DROP.fall.gravity / 30);
    y = Math.max(M.map.heightAt(x, z), y + vy / 30);
    if (me.state === "fall" && y - M.map.heightAt(x, z) < DROP.glideAt) M.input("me", { t: "glide" });
    M.input("me", { t: "mv", p: [x, y, z], r: 0, a: 0 });
  }
  assert.equal(snaps(me), 0, "a straight fall from the deck, then the glide, is never refused");
  assert.equal(me.state, "ground", "and lands");
  // a page that says nothing in the drop is brought down by the server itself
  const M2 = createMatch({ id: "fall2", seed: 1471417668, catalogue: CAT, people: [{ pid: "two", name: "Two" }] });
  const two = M2.players.get("two");
  while (!rocketAt(M2.plan, M2.t).over) M2.tick(1 / 30);
  M2.input("two", { t: "jump" });
  const y0 = two.y;
  for (let k = 0; k < 90; k++) M2.tick(1 / 30);
  assert.ok(two.y < y0 - 50, `a silent page falls (${(y0 - two.y).toFixed(0)} m in 3 s)`);
});

/** A match with one person jumped from the rocket over land, and a page that falls as drop.js does, lag both ways. */
function dropWithLag(lagMs = 100) {
  const M = createMatch({ id: "lag", seed: 1471417668, catalogue: CAT, people: [{ pid: "me", name: "Me" }] });
  const me = M.players.get("me");
  while (!(rocketAt(M.plan, M.t).over && M.map.heightAt(rocketAt(M.plan, M.t).x, rocketAt(M.plan, M.t).z) > 8)) M.tick(1 / 30);
  M.input("me", { t: "jump" });
  const page = { x: me.x, y: me.y, z: me.z, vy: -8, wing: false, quiet: false, toServer: [], toPage: [], seen: me.out.length, snaps: 0 };
  const lagT = lagMs / 1000;
  page.step = () => {
    M.tick(1 / 30);
    for (const m of me.out.slice(page.seen)) if (m.t === "snap") page.toPage.push({ at: M.t + lagT, p: m.p });
    page.seen = me.out.length;
    while (page.toPage.length && page.toPage[0].at <= M.t) { const m = page.toPage.shift(); page.snaps++; [page.x, page.y, page.z] = m.p; } // (drop.snapTo: its speed kept)
    if (!page.quiet) {
      page.vy = page.wing ? -DROP.glide.sink : Math.max(-DROP.fall.terminal, page.vy - DROP.fall.gravity / 30);
      page.y += page.vy / 30;
      page.toServer.push({ at: M.t + lagT, p: [page.x, page.y, page.z] });
    }
    while (page.toServer.length && page.toServer[0].at <= M.t) { const q = page.toServer.shift(); M.input("me", q.op ? { t: q.op } : { t: "mv", p: q.p }); }
  };
  /** Space: the glider open, or put away, here at once and there when the word arrives. */
  page.press = () => { page.wing = !page.wing; page.toServer.push({ at: M.t + lagT, op: page.wing ? "glide" : "stow" }); };
  return { M, me, page };
}

test("royale match: a glider is put away and opened again by hand, over and over, with lag, and never once pulled back", () => {
  for (const lag of [0, 60, 150]) {
    const { M, me, page } = dropWithLag(lag), up = () => page.y - Math.max(0, M.map.floorAt(page.x, page.z, page.y)), run = (s) => { for (let k = 0; k < s * 30; k++) page.step(); };
    run(6);
    for (let k = 0; k < 4; k++) {
      page.press(), run(1.2);
      assert.deepEqual([me.state, me.stowed ?? false], ["glide", false], `open (${k}, ${lag} ms)`);
      const y = page.y;
      page.press(), run(0.8);
      assert.deepEqual([me.state, me.stowed], ["fall", true], `put away (${k}, ${lag} ms)`);
      assert.ok(y - page.y > 12, "and it falls on");
    }
    assert.equal(page.snaps, 0, `never corrected (${lag} ms)`);
    // below where a glider opens by itself: put away by hand, it stays shut, all the way down
    while (up() > DROP.glideAt - 40) page.step();
    assert.deepEqual([me.state, me.stowed], ["fall", true], "it stays shut under the height it opens by itself");
    const hp = me.hp;
    for (let k = 0; k < 150 && me.state !== "ground"; k++) (page.y = Math.max(M.map.floorAt(page.x, page.z, page.y), page.y)), page.step();
    assert.equal(me.state, "ground", "down without the wing");
    assert.equal(me.hp, hp, "and no harm done");
  }
});

test("royale match: the server holds the ten meters and the count: too low, not gliding or once too often is refused, and its page is told", () => {
  const { M, me } = dropWithLag(0), say = (t) => ((me.dirty = false), M.input("me", { t }), me.dirty), floor = () => Math.max(0, M.map.floorAt(me.x, me.z, me.y));
  assert.ok(say("stow") && me.state === "fall" && !me.stowed, "nothing to put away in a fall");
  M.input("me", { t: "glide" });
  me.y = floor() + DROP.stowAt - 0.5;
  assert.ok(say("stow") && me.state === "glide", "under ten meters: it stays open");
  me.y = floor() + DROP.stowAt + 0.5;
  assert.ok(say("stow") && me.state === "fall" && me.stowed, "over ten: put away");
  me.y = floor() + 900;
  for (let k = 1; k < DROP.stows; k++) M.input("me", { t: "glide" }), M.input("me", { t: "stow" });
  M.input("me", { t: "glide" });
  assert.ok(say("stow") && me.state === "glide", `${DROP.stows} times in one drop, and no more`);
  // a page gone quiet with its glider put away: the server brings it down as it was, the glider shut
  const q = dropWithLag(0);
  q.M.input("me", { t: "glide" }), q.M.input("me", { t: "stow" });
  let opened = false;
  for (let k = 0; k < 1500 && q.me.state !== "ground"; k++) q.M.tick(1 / 30), (opened ||= q.me.state === "glide");
  assert.ok(q.me.state === "ground" && !opened, "a silent page's glider stays shut too");
});

test("royale match: every word a page may say reaches its match", async () => {
  const src = readFileSync(path.join(GAME, "meta/royale-match.mjs"), "utf8"), at = src.indexOf("switch (msg.t)"), { MATCH_OPS } = await import("../royale.mjs");
  const said = [...src.slice(at, src.indexOf("\n      }", at)).matchAll(/case "(\w+)":/g)].map((m) => m[1]);
  assert.ok(said.includes("stow") && said.length > 10, said.join());
  assert.deepEqual(said.filter((t) => !MATCH_OPS.has(t)), [], "the match knows words its server never passes on");
});

test("royale rules: how far you can still get: across the whole fall, the wing opening by itself; and farther under it", async () => {
  const { reachFrom } = await import("../../public/js/meta/royale/rules.js");
  // a page that steers all the way, step by step, as drop.js does
  const flown = (up, vy = 8) => { let y = up, v = vy, vx = 0, x = 0; for (let k = 0; y > 0 && k < 9000; k++) { const g = y < DROP.glideAt, to = g ? DROP.glide.speed : DROP.fall.steer; v = g ? DROP.glide.sink : Math.min(DROP.fall.terminal, v + DROP.fall.gravity / 60); vx += (to - vx) * Math.min(1, (g ? 1.6 : 2.2) / 60); y -= v / 60; x += vx / 60; } return x; };
  for (const up of [1489, 900, 400, 120, 60]) { const r = reachFrom(up), f = flown(up); assert.ok(Math.abs(r.fall - f) < 25 + f * 0.05, `from ${up} m: ${r.fall.toFixed(0)} m, flown ${f.toFixed(0)}`); assert.ok(r.glide >= r.fall * 0.7); }
  assert.ok(reachFrom(1489).glide > 3000 && reachFrom(0).fall >= 0);
});

test("royale match: the drop is held to its fall, never refused: no hovering, no landing in one move, and a page back from a hitch settles at once", () => {
  // hovering: a page that stays at the rocket's height is brought down with its fall (and told so)
  {
    const { M, me } = dropWithLag(0);
    const y0 = me.y;
    for (let k = 0; k < 90; k++) (M.tick(1 / 30), M.input("me", { t: "mv", p: [me.x, y0, me.z] }));
    assert.ok(me.y < y0 - 40, `no hovering: held ${(y0 - me.y).toFixed(0)} m down after 3 s`);
    assert.ok(me.out.some((m) => m.t === "snap"));
  }
  // straight to the ground in one move: held to what a dive could do
  {
    const { M, me } = dropWithLag(0);
    const y0 = me.y;
    M.tick(1 / 30);
    M.input("me", { t: "mv", p: [me.x, M.map.heightAt(me.x, me.z), me.z] });
    assert.equal(me.state, "fall", "not landed");
    assert.ok(me.y > y0 - 80, `held up: only ${(y0 - me.y).toFixed(0)} m down`);
  }
  // a hitch: 2 s of nothing, then the page carries on from where it was, 200 ms there and back: it settles at once
  {
    const { page } = dropWithLag(100);
    for (let k = 0; k < 45; k++) page.step();
    assert.equal(page.snaps, 0, "a fair fall with lag: never corrected");
    page.quiet = true;
    for (let k = 0; k < 60; k++) page.step();
    page.quiet = false;
    for (let k = 0; k < 30; k++) page.step();
    const after = page.snaps;
    for (let k = 0; k < 150; k++) page.step();
    // (one for each move already on its way when the first one landed: 30 a second here, 200 ms there and back)
    assert.ok(after >= 1 && after <= 10, `back from the hitch: put right (${after} corrections)`);
    assert.equal(page.snaps, after, "then never again");
  }
});

test("royale match: a person swims (the page's swim.js): out from the shore at swim speed, held up by the water, never pulled to its floor", () => {
  const { M, me } = duel(30);
  const map = M.map, [cx, cz] = map.center;
  // a straight line from the middle out to sea: the last land, then 40 m of water past it
  const ux = 0.6, uz = 0.8;
  let d = 0;
  while (map.heightAt(cx + ux * d, cz + uz * d) > 0.5) d += 2;
  const shore = d - 6, sx = cx + ux * shore, sz = cz + uz * shore;
  me.x = sx; me.z = sz; me.y = map.heightAt(sx, sz); me.state = "ground"; me.bank = 1.5; me.mvAt = M.t;
  const snaps = () => me.out.filter((m) => m.t === "snap").length, s0 = snaps();
  let k = 0;
  for (; k < 30 * 12; k++) {
    M.t += 1 / 30;
    const x = me.x + ux * (5.4 / 30), z = me.z + uz * (5.4 / 30), g = map.heightAt(x, z);
    M.input("me", { t: "mv", p: [x, g < map.SEA_Y ? map.SEA_Y : g, z] });
  }
  assert.equal(snaps(), s0, "swimming out at a sprint (5.4 m/s) is never refused");
  assert.ok(map.heightAt(me.x, me.z) < -1.5, `out over deep water (${map.heightAt(me.x, me.z).toFixed(1)} m)`);
  // it stops and says nothing: the water holds it (a page gone quiet is put on its floor, and here that's the top)
  for (let i = 0; i < 90; i++) M.tick(1 / 30);
  assert.equal(me.y, map.SEA_Y, "afloat, not on the sea floor");
});

test("royale match: a person out before their computer teammates still gets a place; a page back after it's out hears it again; an empty seat forced off the rocket never played", () => {
  const M = createMatch({ id: "mates", seed: 4242, mode: "duo", catalogue: CAT, people: [{ pid: "me", name: "Me", party: "g0" }, { pid: "gone", name: "Gone", party: "g1" }] });
  const me = M.players.get("me"), gone = M.players.get("gone");
  while (!rocketAt(M.plan, M.t).over) M.tick(1 / 30);
  M.input("me", { t: "jump" });
  for (let k = 0; k < 30; k++) (M.tick(1 / 30), M.input("me", { t: "mv", p: [me.x, me.y - 2 * (k + 1) / 30, me.z] }));
  assert.ok(me.jumped, "its page jumped and moved: a match played");
  // the rocket leaves: the seat nobody came back to is forced off, and never counts as played
  while (gone.state === "rocket") M.tick(1 / 30);
  assert.equal(gone.jumped, false);
  // out, while its computer teammate fights on: it waits for the team's place
  const mate = M.all.find((q) => q.team === me.team && q !== me);
  assert.ok(mate?.bot && mate.alive);
  M.hurt(me, 500, null, "zone");
  const out = me.out.find((m) => m.t === "out");
  assert.equal(out.wait, 1);
  // its page comes back: the match, then its results again
  me.out.length = 0;
  M.hello("me");
  assert.equal(me.out.at(-1).t, "out");
  // every person's out: the match ends here, and the waiting one gets the worst its team can still finish
  me.out.length = 0;
  M.hurt(gone, 500, null, "zone");
  M.settle();
  const you = me.out.find((m) => m.t === "you");
  const teamsLeft = new Set(M.all.filter((q) => q.alive).map((q) => q.team)).size;
  assert.equal(you?.place, teamsLeft);
  assert.equal(you.played, true);
});

test("royale match: a jump sent all at once is a jump, and a page that freezes in flight goes on from where it was", () => {
  const { M, me, bot } = duel(30);
  Object.assign(bot, { x: me.x + 400, z: me.z + 400, y: M.map.heightAt(me.x + 400, me.z + 400), slots: bot.slots.map(() => null), hist: [] });
  const snaps = () => me.out.filter((m) => m.t === "snap").length, g = me.y;
  for (let i = 0; i < 20; i++) M.tick(DT), M.input("me", { t: "mv", p: [me.x, g, me.z], r: 0, a: 0 });
  const s0 = snaps();
  // up and over in five moves, all in one tick (the network held them back)
  for (let i = 0; i < 12; i++) M.tick(DT);
  for (let k = 1; k <= 5; k++) { const t = k * 0.075; M.input("me", { t: "mv", p: [me.x, g + TUNE.jump * t - (TUNE.gravity * t * t) / 2, me.z], r: 0, a: 3 }); }
  assert.equal(snaps(), s0, "a jump in one bunch");
  M.input("me", { t: "mv", p: [me.x, g, me.z], r: 0, a: 0 });
  // up on the jetpack, then nothing from the page for two seconds
  me.jet = { fuel: 12 };
  let y = g;
  for (let i = 0; i < 40; i++) M.tick(DT), (y += 8 * DT), M.input("me", { t: "mv", p: [me.x, y, me.z], r: 0, a: 6, j: DT });
  const f0 = me.jet.fuel;
  for (let i = 0; i < 60; i++) M.tick(DT);
  assert.equal(me.y, y, "it hangs where it was");
  assert.ok(me.jet.fuel < f0 - 0.4 && me.jet.fuel > f0 - 2, "and the tank burns meanwhile");
  M.input("me", { t: "mv", p: [me.x, y - 0.2, me.z], r: 0, a: 6, j: DT });
  assert.equal(snaps(), s0, "back: it goes on from there");
  assert.equal(me.y, y - 0.2);
  // gone for good: down once the tank's dry
  me.jet.fuel = 0.5;
  for (let i = 0; i < 75; i++) M.tick(DT);
  assert.ok(Math.abs(me.y - M.map.standAt(me.x, me.z, y)) < 0.01, "a page that's gone comes down with its tank dry");
});

test("royale match: the Universe's flight on a jetpack: up, along at nitro, let go, low over the ground, in bunches; never pulled back, and the tanks agree", () => {
  const { M, me, bot } = duel(30);
  const g = (x, z) => M.map.standAt(x, z, 1e4);
  // the other one stays in the match (the clock runs), far off and unarmed
  Object.assign(bot, { x: me.x + 400, z: me.z + 400, slots: bot.slots.map(() => null), hist: [] });
  bot.y = M.map.heightAt(bot.x, bot.z);
  const snaps = () => me.out.filter((m) => m.t === "snap").length;
  // out in the country: 130 m each way along x with nothing standing on it
  const open = (x, z) => { for (let d = -130; d <= 130; d += 4) if (M.map.heightAt(x + d, z) < 1 || [0.5, 4, 9].some((h) => M.map.solidAt(x + d, M.map.heightAt(x + d, z) + h, z, 2) || M.map.postAt(x + d, M.map.heightAt(x + d, z) + h, z, 2))) return false; return true; };
  let home = null;
  for (let z = 1200; z < 2900 && !home; z += 23) for (let x = 1200; x < 2900 && !home; x += 23) if (open(x, z)) home = [x, z];
  Object.assign(me, { x: home[0], z: home[1], y: M.map.heightAt(...home) });
  const J = ITEMS.jetpack;
  assert.ok(J.climb === TUNE.climb && J.top >= Math.hypot(TUNE.nitroFly, TUNE.dodgeFly) - 0.1, "the server allows what the page's flight does");
  /** The page (player.js flight, jetpack.js tank) at 60 fps, a move 15 times a second; hold(t): the network keeps them back. */
  function fly(how, seconds, hold = () => false) {
    const page = { x: me.x, y: me.y, z: me.z, vy: 0, jet: J.fuel, burned: 0, idle: 9, on: false, late: [] };
    Object.assign(me, { jet: { fuel: J.fuel }, jetIdle: 9 });
    const DT = 1 / 60;
    for (let f = 0; f < seconds * 60; f++) {
      const t = f * DT, c = how(t), floor = Math.max(0, g(page.x, page.z)), stands = !page.on && page.y <= floor + 0.01;
      const on = Boolean(c) && page.jet > J.reserve && (page.on || page.jet >= J.start);
      if (on && !page.on) page.vy = Math.max(page.vy, TUNE.kick);
      page.on = on;
      const was = page.jet;
      page.jet = tank(page.jet, DT, { flying: on, stands, idle: page.idle });
      page.idle = on ? 0 : page.idle + DT;
      if (on) {
        page.burned += was - page.jet;
        const want = c.up ? TUNE.climb : c.down ? -TUNE.descend : -TUNE.sink;
        page.vy += Math.max(-TUNE.climbAccel * DT, Math.min(TUNE.climbAccel * DT, want - page.vy));
        page.x += (c.v ?? 0) * DT * (c.back ? -1 : 1);
      } else page.vy = Math.max(-TUNE.float, page.vy - TUNE.gravity * DT);
      page.y += page.vy * DT;
      const under = Math.max(0, g(page.x, page.z));
      if (page.y <= under) (page.y = under), (page.vy = 0);
      if (f % 2 === 0) M.tick(DT * 2);
      if (f % 4 === 0) page.late.push({ t: "mv", p: [page.x, page.y, page.z], ...(page.burned > 0 ? { j: Math.round(page.burned * 100) / 100 } : {}) }), (page.burned = 0);
      if (!hold(t)) for (const m of page.late.splice(0)) M.input("me", m);
    }
    return page;
  }
  for (const [name, how, secs, hold] of [
    ["up and let go", (t) => t < 5 && { up: t < 3 }, 12],
    ["up, then nitro there and back", (t) => t < 8 && { up: t < 2, v: t > 1 ? TUNE.nitroFly : 0, back: t > 4.5 }, 14],
    ["low over the ground", (t) => t < 6 && { up: t < 0.4, down: t > 3, v: 12, back: t > 3 }, 9],
    ["a dodge at nitro", (t) => t < 3 && { up: t < 1.5, v: t % 0.7 < 0.18 ? J.top : TUNE.nitroFly, back: t > 1.5 }, 9],
    ["till it's empty", () => ({ up: true }), 16],
    ["in bunches (0.6 s held back)", (t) => t < 6 && { up: t < 3, v: 20, back: t > 3 }, 12, (t) => t % 0.7 < 0.6],
  ]) {
    const s0 = snaps(), page = fly(how, secs, hold);
    assert.equal(snaps(), s0, `${name}: never pulled back`);
    assert.ok(Math.abs(me.jet.fuel - page.jet) < 0.6, `${name}: the server's tank (${me.jet.fuel.toFixed(2)} s) follows the page's (${page.jet.toFixed(2)} s)`);
    assert.ok(Math.hypot(me.x - page.x, me.y - page.y, me.z - page.z) < 0.6, `${name}: where its page is, but for the last move`);
    Object.assign(me, { x: home[0], z: home[1], y: M.map.heightAt(...home), ceil: Infinity, bank: 2.5 });
  }
  // the tank fills on your feet, never in the air
  me.jet = { fuel: 5 };
  fly((t) => t < 2 && { up: true }, 4);
  assert.ok(me.jet.fuel < J.fuel - 1.8, `no refill on the way down (${me.jet.fuel.toFixed(2)} s)`);
  // a page that flies without a word burns all the same; one that says less than it flew goes no faster for it
  Object.assign(me, { x: home[0], z: home[1], y: M.map.heightAt(...home), ceil: Infinity, airT: 0, jet: { fuel: J.fuel } });
  for (let k = 0; k < 30; k++) M.tick(1 / 30), M.input("me", { t: "mv", p: [me.x, me.y + 0.28, me.z] });
  assert.ok(me.jet.fuel < J.fuel - 0.4, `climbing without a word still burns (${me.jet.fuel.toFixed(2)} s left)`);
  Object.assign(me, { x: home[0], z: home[1], y: M.map.heightAt(...home) + 30, ceil: Infinity, airT: 0, bank: 2.5, jetBank: 2.5, jet: { fuel: J.fuel } });
  const s2 = snaps(), x2 = me.x;
  for (let k = 0; k < 90; k++) M.tick(1 / 30), M.input("me", { t: "mv", p: [me.x + 1, me.y - 0.1, me.z], j: 0.001 });
  assert.ok(snaps() > s2 && me.x - x2 < 95, `30 m/s on a tank it won't own up to: held (${(me.x - x2).toFixed(0)} m in 3 s)`);
  // and a claim of flight can't be saved up: a hundred in one tick go no further than the time that passed
  Object.assign(me, { x: home[0], z: home[1], y: M.map.heightAt(...home) + 30, ceil: Infinity, airT: 0, bank: 0, jetBank: 0, snapAt: null, jet: { fuel: J.fuel } });
  const x3 = me.x;
  M.tick(1 / 30);
  for (let k = 0; k < 100; k++) M.input("me", { t: "mv", p: [me.x + 3, me.y, me.z], j: 0.1 });
  assert.ok(me.x - x3 < 8, `no leap (${(me.x - x3).toFixed(1)} m)`);
});

test("royale match: a roof holds who comes down on it, and they walk off it", () => {
  const { M, me, bot } = duel(30);
  const g = (x, z) => M.map.heightAt(x, z), snaps = () => me.out.filter((m) => m.t === "snap").length;
  Object.assign(bot, { x: me.x + 400, z: me.z + 400, slots: bot.slots.map(() => null), hist: [] });
  bot.y = g(bot.x, bot.z);
  // silent over a building: down to its roof, and over the edge to the street
  const b = M.map.buildings.find((q) => M.map.solidAt(q.x, g(q.x, q.z) + 1, q.z, 0.05));
  Object.assign(me, { x: b.x, z: b.z, y: g(b.x, b.z) + 30, state: "ground", ceil: Infinity, hist: [] });
  for (let k = 0; k < 60; k++) M.tick(1 / 30); // (2 s without a word)
  assert.ok(Math.abs(me.y - M.map.standAt(b.x, b.z, 1e4)) < 0.01 && me.y > g(b.x, b.z) + 3, `silent over a building: down to its roof (${(me.y - g(b.x, b.z)).toFixed(1)} m up)`);
  for (let k = 0; k < 90; k++) M.tick(1 / 30), M.input("me", { t: "mv", p: [me.x, me.y, me.z] });
  assert.ok(me.y > g(b.x, b.z) + 3 && !snaps(), "and stands there");
  const s1 = snaps();
  // straight off its front, three meters out into the street (a building's own frame: map.js local)
  const front = b.body[3] + 3, out = [b.x + front * Math.sin(b.ry), b.z + front * Math.cos(b.ry)];
  assert.equal(M.map.standAt(...out, 1e4), g(...out), "open street");
  me.bank = 1.5;
  for (let k = 1; k <= 20; k++) {
    const x = b.x + ((out[0] - b.x) * k) / 20, z = b.z + ((out[1] - b.z) * k) / 20;
    M.tick(1 / 30);
    M.input("me", { t: "mv", p: [x, Math.max(M.map.standAt(x, z, me.y), me.y - 0.3), z] });
  }
  assert.equal(snaps(), s1, "and walks off its edge");
});

test("royale match: no rubber band: one snap back, its page's moves already on the way are let by unheard, and the run from the snap goes on", () => {
  const { M, me, bot } = duel(30);
  bot.alive = false;
  const g = (x, z) => M.map.heightAt(x, z);
  const ux = (bot.x - me.x) / Math.hypot(bot.x - me.x, bot.z - me.z), uz = (bot.z - me.z) / Math.hypot(bot.x - me.x, bot.z - me.z);
  const mv = (x, z) => M.input("me", { t: "mv", p: [x, g(x, z), z] });
  const snaps = () => me.out.filter((m) => m.t === "snap").length;
  // a page that runs on at 8.8 m/s, 15 moves a second, its moves and the server's word each 150 ms on the way
  const LAG = 0.15, STEP = 8.8 / 15;
  const page = { x: me.x, z: me.z, toServer: [], toPage: [], seen: 0 };
  M.t += 0.5;
  me.mvAt = M.t;
  let pulled = 0, cheatAt = 0.6, t0 = M.t;
  while (M.t - t0 < 3) {
    M.t += 1 / 15;
    // one move far too far (a stall on the page, a skip): refused, and put back
    if (cheatAt && M.t - t0 >= cheatAt) (page.x += ux * 60), (page.z += uz * 60), (cheatAt = 0);
    else (page.x += ux * STEP), (page.z += uz * STEP);
    page.toServer.push({ at: M.t + LAG, x: page.x, z: page.z });
    while (page.toServer.length && page.toServer[0].at <= M.t) { const m = page.toServer.shift(); mv(m.x, m.z); }
    for (const m of me.out.slice(page.seen)) if (m.t === "snap") page.toPage.push({ at: M.t + LAG, p: m.p });
    page.seen = me.out.length;
    while (page.toPage.length && page.toPage[0].at <= M.t) { const m = page.toPage.shift(); pulled++; page.x = m.p[0]; page.z = m.p[2]; }
  }
  assert.equal(snaps(), 1, `one snap, not one for every move already on the way (${snaps()})`);
  assert.equal(pulled, 1, "its page is pulled back once");
  // and the run from where it was put goes on, never refused again
  assert.ok(Math.hypot(me.x - page.x, me.z - page.z) < 3, "the server follows the page again");
});

test("royale match: a place's decks and steps are floors (never pulled down off them), and a launch pad's throw is never refused", () => {
  const { M, me, bot } = duel(30);
  bot.alive = false;
  const map = M.map, snaps = () => me.out.filter((m) => m.t === "snap").length;
  const put = (x, y, z) => Object.assign(me, { x, y, z, jet: null, bank: 1.5, ub: 1.5, ceil: Infinity, floorY: y, snapAt: null, padUntil: 0 });
  const mv = (x, y, z) => M.input("me", { t: "mv", p: [x, y, z] });
  // a deck well over the ground, room to walk 3 m along it
  const deck = map.solids.find((o) => o.w && o.x1 - o.x0 > 4 && o.z1 - o.z0 > 4 && o.y1 - map.heightAt(o.x, o.z) > 3 && !map.solidAt(o.x, o.y1 + 0.9, o.z, 0.5) && !map.postAt(o.x, o.y1 + 0.9, o.z, 0.5) && map.floorAt(o.x, o.z, o.y1) === o.y1);
  assert.ok(deck, "a deck to stand on");
  put(deck.x, deck.y1, deck.z);
  M.t += 0.5;
  me.mvAt = M.t;
  const s0 = snaps();
  for (let k = 1; k <= 30; k++) { M.t += 0.1; mv(deck.x + deck.c * k * 0.05, deck.y1, deck.z - deck.s * k * 0.05); }
  assert.equal(snaps(), s0, "standing and walking on a deck for 3 s is never refused");
  assert.ok(Math.abs(me.y - deck.y1) < 0.01, "and it stays up there");
  // the same height over open ground: brought down
  const open = { x: deck.x + 60, z: deck.z };
  for (let k = 0; k < 40 && (map.solidAt(open.x, map.heightAt(open.x, open.z) + 1, open.z, 2) || map.floorAt(open.x, open.z, 99) > map.heightAt(open.x, open.z)); k++) open.x += 7;
  const hi = map.heightAt(open.x, open.z) + (deck.y1 - map.heightAt(deck.x, deck.z));
  put(open.x, hi, open.z);
  me.floorY = map.heightAt(open.x, open.z);
  M.t += 0.5;
  me.mvAt = M.t;
  for (let k = 1; k <= 30; k++) { M.t += 0.1; mv(open.x, hi, open.z); }
  assert.ok(me.y < hi - 2, `hanging over open ground is brought down (${me.y.toFixed(1)} of ${hi.toFixed(1)})`);
  // a launch pad: its whole flight, up and over, at 15 moves a second
  assert.ok(map.pads.length >= 5, `launch pads on the island (${map.pads.length})`);
  for (const q of map.pads) {
    put(q.x, q.y, q.z);
    M.t += 0.5;
    me.mvAt = M.t;
    const s1 = snaps(), dx = Math.sin(q.yaw) * q.fwd, dz = Math.cos(q.yaw) * q.fwd;
    let y = q.y; // (up and over, and down onto the first floor it meets: a deck, a lintel, the ground)
    for (let t = 1 / 15; t < 4; t += 1 / 15) {
      M.t += 1 / 15;
      const x = q.x + dx * t, z = q.z + dz * t, f = map.floorAt(x, z, y), ny = q.y + q.up * t - 13 * t * t;
      if (ny <= f && t > 0.3) { mv(x, f, z); break; }
      mv(x, (y = ny), z);
    }
    assert.equal(snaps(), s1, `${q.place}'s pad: its throw (${q.up} m/s up) is never refused`);
  }
  // the same throw with no pad under it: refused
  put(open.x, map.heightAt(open.x, open.z), open.z);
  M.t += 0.5;
  me.mvAt = M.t;
  const s2 = snaps(), y0 = me.y;
  for (let t = 1 / 15; t < 0.6; t += 1 / 15) { M.t += 1 / 15; mv(open.x, y0 + 24 * t - 13 * t * t, open.z); }
  assert.ok(snaps() > s2, "a pad's throw from open ground is refused");
});
