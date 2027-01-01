/**
 * One Send Royale match in a thread of its own (royale.mjs starts it), so a match of 100 — its computer players, its
 * shots and its zone — never holds up the game server's own thread. It runs royale-match.mjs at ROYALE.tickHz and posts
 * back what each person's page is told.
 *
 *   workerData   { id, seed, mode, people: [{ pid, name, party, look }], fill, arena, map, bots } (arena: an arena match,
 *                arena-match.mjs, on that map)
 *   in           { t: "in", pid, msg } a page's message · { t: "hello", pid } (a page back: the match as it stands)
 *                { t: "stop" }
 *   out          { t: "out", batch: [[pid, [msg…]]…] } every tick anyone has news · { t: "stats", ms, alive, t }
 *                every 5 s · { t: "fell", pid } one of a tournament's own is out · { t: "over", over, t } once, at the
 *                end (or when no person is left in it)
 */
import { readFileSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { catalogueOf } from "../public/js/meta/royale/map.js";
import { ROYALE } from "../public/js/meta/royale/rules.js";
import { mulberry } from "../public/js/helpers.js";
import { createMatch } from "./royale-match.mjs";
import { createArenaMatch } from "./arena-match.mjs";
import { CAST } from "./cast.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../public/models/meta/${f}`, import.meta.url), "utf8"));
const { id, seed, mode, people, fill = true, arena = false, map = null, bots = null } = workerData;
// the Universe's own people as the computer players, in an order of the match's own (no name twice under 121)
const rand = mulberry((seed ^ 0x9e3779b9) >>> 0), names = CAST.map((c) => c.name);
for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
// (an arena is a map of its own: no island, so none of the island's buildings to read)
const M = arena
  ? createArenaMatch({ id, seed, mode, map, people, botNames: names, fill, bots })
  : createMatch({ id, seed, mode, catalogue: catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json")), people, botNames: names, fill, bots });
const humans = people.map((h) => h.pid);

const DT = 1 / ROYALE.tickHz;
let last = performance.now(), acc = 0, busy = 0, ticks = 0, ended = false;
function step() {
  const now = performance.now();
  acc += Math.min(0.25, (now - last) / 1000);
  last = now;
  let n = 0;
  while (acc >= DT && n < 5) (M.tick(DT), (acc -= DT), n++);
  if (n === 5) acc = 0; // (a stall: never a burst to catch up)
  ticks += n;
  flush();
  while (M.fallen?.length) parentPort.postMessage({ t: "fell", pid: M.fallen.shift() });
  busy += performance.now() - now;
  // over: the match's own end, or nobody's left to play it (every person out: in an arena, where the fallen come back,
  // every person gone)
  if (!ended && (M.over || humans.every((pid) => (arena ? M.players.get(pid)?.gone !== false : !M.players.get(pid)?.alive)))) end();
}
function flush(extra = null) {
  const batch = [];
  for (const pid of humans) {
    const msgs = M.out(pid);
    if (extra?.pid === pid) msgs.unshift(extra.msg);
    if (msgs.length) batch.push([pid, msgs]);
  }
  if (batch.length) parentPort.postMessage({ t: "out", batch });
}
function end() {
  ended = true;
  if (!M.over) M.settle(); // (every person out, computer teammates still in it: each waiting person gets a place)
  flush();
  parentPort.postMessage({ t: "over", over: M.over ?? { winner: null, places: [] }, at: M.t });
  clearInterval(timer);
  clearInterval(statsTimer);
  parentPort.close();
}
let bad = 0;
const timer = setInterval(step, 1000 / ROYALE.tickHz);
const statsTimer = setInterval(() => {
  parentPort.postMessage({ t: "stats", ms: ticks ? busy / ticks : 0, alive: M.alive(), at: M.t });
  busy = ticks = 0;
}, 5000);
parentPort.on("message", (m) => {
  if (!m || ended) return;
  if (m.t === "in") {
    try {
      M.input(m.pid, m.msg);
    } catch (e) {
      bad++; // (one page's odd message is never the match's end)
      if (bad <= 3) console.error(`royale: a page's ${String(m.msg?.t).slice(0, 12)} was refused: ${e.message}`);
    }
  }
  else if (m.t === "hello") flush({ pid: m.pid, msg: M.hello(m.pid) });
  else if (m.t === "stop") end();
});
