// Preload for the local test server while filming (never on a live one): its clock is the film's. GET /film/rate?k=4 runs it
// that much faster or slower; GET /film/hold?on=1 stands it still, and then GET /film/step?ms=8 moves it on by just that: what
// was due in between happens, each thing at its own moment, and is on its way to the page when the answer comes. So a slow
// computer still gets every picture of a server-run match, everybody where they'd be a true 1/30 s later. A match in a thread
// of its own (Send Royale, the Arenas) is on the same clock. And it takes the filmed shots back from the page
// (POST /film/save?name=…, written under $FILM_OUT). node --import …/slow.mjs <server>
import http from "node:http";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { BroadcastChannel, isMainThread, threadId } from "node:worker_threads";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { streamFile } from "../../gate/static.mjs";

const OUT = process.env.FILM_OUT ?? "/tmp/film";
const rn = performance.now.bind(performance), rd = Date.now.bind(Date), rST = setTimeout, rCT = clearTimeout, rSI = setImmediate;
let rate = 1, held = false, rBase = rn(), vBase = rBase, ids = 0;
const d0 = rd(), p0 = rBase;
const now = () => (held ? vBase : vBase + (rn() - rBase) * rate);
performance.now = now;
Date.now = () => Math.round(d0 + now() - p0);
const timers = new Set();
/** A timer on that clock (what setTimeout and setInterval give back). */
class Timer {
  constructor(fn, ms, args, every) {
    Object.assign(this, { fn, args, every, ms: Math.max(1, Number(ms) || 0), id: ++ids, free: false, h: null });
    this.refresh();
  }
  refresh() { return (this.due = now() + this.ms), timers.add(this), this.arm(), this; }
  arm() {
    rCT(this.h);
    this.h = held ? null : rST(() => this.fire(), Math.max(0, (this.due - now()) / rate));
    if (this.free) this.h?.unref();
  }
  fire() {
    if (!timers.has(this)) return;
    // (each time from when it was due, so it keeps its beat; far behind, it starts over)
    if (this.every) (this.due = this.due + 4 * this.ms < now() ? now() + this.ms : this.due + this.ms), this.arm();
    else timers.delete(this);
    this.fn(...this.args);
  }
  close() { return timers.delete(this), rCT(this.h), this; }
  unref() { return (this.free = true), this.h?.unref(), this; }
  ref() { return (this.free = false), this.h?.ref(), this; }
  hasRef() { return !this.free; }
  [Symbol.toPrimitive]() { return this.id; }
}
globalThis.setTimeout = (fn, ms, ...a) => new Timer(fn, ms, a, false);
globalThis.setInterval = (fn, ms, ...a) => new Timer(fn, ms, a, true);
globalThis.clearTimeout = globalThis.clearInterval = (h) => void (h instanceof Timer ? h.close() : typeof h === "number" ? [...timers].find((t) => t.id === h)?.close() : rCT(h));
/** The clock from here on: so fast, or standing still. */
function run({ k = rate, on = held }) {
  (vBase = now()), (rBase = rn()), (rate = k), (held = on);
  for (const t of timers) t.arm();
}
const beat = () => new Promise((r) => rSI(r));
/** On by ms: whatever is due till then, in its order and at its moment, with what it sets off. */
async function step(ms) {
  const to = vBase + ms;
  for (;;) {
    let next = null;
    for (const t of timers) if (t.due <= to + 1e-6 && (!next || t.due < next.due)) next = t;
    if (!next) break;
    vBase = Math.max(vBase, next.due);
    next.fire();
    await beat();
  }
  vBase = to;
}
// a match's own thread hears the same words: how fast, still or not, on by so much (it says when it's there)
const line = new BroadcastChannel("film"), threads = new Set(), waiting = new Map();
line.unref();
let words = 0;
if (isMainThread)
  line.onmessage = ({ data: m }) => {
    if (m.hello) threads.add(m.hello), line.postMessage({ run: { k: rate, on: held } });
    if (m.bye) threads.delete(m.bye);
    if (m.done) waiting.get(m.done)?.(m.who);
  };
else {
  line.onmessage = async ({ data: m }) => {
    if (m.run) run(m.run);
    if (m.step) await step(m.step), line.postMessage({ done: m.n, who: threadId });
  };
  line.postMessage({ hello: threadId });
  process.on("exit", () => line.postMessage({ bye: threadId }));
}
function runAll(o) {
  run(o);
  line.postMessage({ run: { k: rate, on: held } });
}
/** Every thread's clock on by ms: the matches' own first, then this one's, with their news in. */
async function stepAll(ms) {
  const n = ++words, still = new Set(threads);
  if (still.size) {
    const all = new Promise((r) => waiting.set(n, (who) => (still.delete(who), still.size || r())));
    line.postMessage({ step: ms, n });
    await Promise.race([all, new Promise((r) => rST(r, 1000))]);
    waiting.delete(n);
    for (const t of still) threads.delete(t); // (gone without a word: its match is over)
    for (let i = 0; i < 3; i++) await beat();
  }
  await step(ms);
  for (let i = 0; i < 2; i++) await beat();
}

// (Send Sports: an NPC plays the filmer's own place too, so a match goes on by itself while the camera is ours)
registerHooks({
  load(url, context, next) {
    const r = next(url, context);
    if (!url.endsWith("/game/meta/sports.mjs")) return r;
    const s = String(r.source), a = '    R.phase = "live";\n    R.touched = t;';
    if (!s.includes(a)) throw new Error("film: no place for the stand-ins");
    return { ...r, source: s.replace(a, () => `${a}\n    for (const p of R.members) standIn(R, p);`) };
  },
});

const create = http.createServer;
http.createServer = (...args) => {
  const handler = args.pop();
  return create(...args, async (req, res) => {
    const url = new URL(req.url, "http://x");
    // (the clips as the live server sends them: a day's cache, and from any place in the film)
    const media = /^\/media\/loading\/([\w-]+\.(mp4|webp))$/.exec(url.pathname);
    if (media) return streamFile(res, path.join(import.meta.dirname, "../../public/media/loading", media[1]), req, { head: { "content-type": media[2] === "mp4" ? "video/mp4" : "image/webp", "cache-control": "public, max-age=86400", "accept-ranges": "bytes" }, cached: true, notFound: () => res.writeHead(404).end() });
    if (!req.url.startsWith("/film/")) return handler(req, res);
    if (url.pathname === "/film/rate") runAll({ k: Math.min(8, Math.max(0.02, Number(url.searchParams.get("k")) || 1)), on: false });
    if (url.pathname === "/film/hold") runAll({ on: url.searchParams.get("on") !== "0" });
    if (url.pathname === "/film/step") await stepAll(Math.min(100, Math.max(0, Number(url.searchParams.get("ms")) || 0)));
    if (url.pathname === "/film/get") {
      const file = path.join(OUT, path.basename(url.searchParams.get("name") ?? ""));
      if (!existsSync(file) || file === OUT) return res.writeHead(404).end();
      return res.writeHead(200, { "content-type": "application/octet-stream" }).end(readFileSync(file));
    }
    if (url.pathname === "/film/save") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      mkdirSync(OUT, { recursive: true });
      writeFileSync(path.join(OUT, path.basename(url.searchParams.get("name"))), Buffer.concat(chunks));
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ rate, held, threads: threads.size }));
  });
};
syncBuiltinESMExports();
