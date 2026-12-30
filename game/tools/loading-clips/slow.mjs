// Preload for the local test server while filming (never on a live one): its clock can be slowed, so a slow computer
// still gets every picture of a server-run match (GET /film/rate?k=0.25), and it takes the filmed shots back from the
// page (POST /film/save?name=…, written under $FILM_OUT). node --import …/slow.mjs <server>
import http from "node:http";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { streamFile } from "../../gate/static.mjs";

const OUT = process.env.FILM_OUT ?? "/tmp/film";
const rn = performance.now.bind(performance), rd = Date.now.bind(Date);
const rST = setTimeout, rCT = clearTimeout, rCI = clearInterval;
let rate = 1, rBase = rn(), vBase = rBase;
const d0 = rd(), p0 = rBase;
const now = () => vBase + (rn() - rBase) * rate;
performance.now = now;
Date.now = () => Math.round(d0 + now() - p0);
const setRate = (k) => ((vBase = now()), (rBase = rn()), (rate = k));
globalThis.setTimeout = (fn, ms, ...a) => rST(fn, (ms || 0) / rate, ...a);
globalThis.setInterval = (fn, ms, ...a) => {
  const h = { t: null, dead: false, free: false, unref() { this.free = true; this.t?.unref(); return this; }, ref() { this.free = false; this.t?.ref(); return this; } };
  const next = () => {
    h.t = rST(() => { if (h.dead) return; next(); fn(...a); }, (ms || 0) / rate);
    if (h.free) h.t.unref();
  };
  next();
  return h;
};
const stop = (real) => (h) => (h && typeof h === "object" && "dead" in h ? ((h.dead = true), rCT(h.t)) : real(h));
globalThis.clearInterval = stop(rCI);
globalThis.clearTimeout = stop(rCT);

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
    if (url.pathname === "/film/rate") setRate(Math.min(8, Math.max(0.02, Number(url.searchParams.get("k")) || 1)));
    if (url.pathname === "/film/get") return res.writeHead(200, { "content-type": "application/octet-stream" }).end(readFileSync(path.join(OUT, path.basename(url.searchParams.get("name")))));
    if (url.pathname === "/film/save") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      mkdirSync(OUT, { recursive: true });
      writeFileSync(path.join(OUT, path.basename(url.searchParams.get("name"))), Buffer.concat(chunks));
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ rate }));
  });
};
syncBuiltinESMExports();
