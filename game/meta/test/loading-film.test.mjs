// The clips behind the loading screen (public/js/meta/loading.js, public/media/loading/, tools/loading-clips/).
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { CUTS, SECONDS } from "../../tools/loading-clips/cuts.mjs";

const pub = (p) => new URL(`../../public/${p}`, import.meta.url);
const code = readFileSync(pub("js/meta/loading.js"), "utf8");

/** loading.js on a page of our own: a pretend DOM, a clock and a line we set. */
function page({ reduced = false, connection = { effectiveType: "4g", downlink: 10 }, memory = 8, tall = false, ua = "Mozilla", mbps = 60, vr = null, random = 0.5 } = {}) {
  const S = { now: 1000, timers: new Map(), id: 0, made: [], entries: [], log: [] };
  class El {
    constructor(tag) {
      Object.assign(this, { tag, kids: [], attrs: {}, on: {}, style: { setProperty() {} }, dataset: {}, className: "", gone: false, textContent: "" });
      const cls = () => new Set(this.className.split(/\s+/).filter(Boolean)), put = (s) => (this.className = [...s].join(" "));
      this.classList = { add: (c) => put(cls().add(c)), remove: (c) => { const s = cls(); s.delete(c); put(s); }, contains: (c) => cls().has(c), toggle: (c, v) => (v ? this.classList.add(c) : this.classList.remove(c)) };
      S.made.push(this);
    }
    set innerHTML(v) { this.html = v; this.parts = {}; }
    querySelector(q) { return q === ".sl-fail" ? null : ((this.parts ??= {})[q] ??= Object.assign(new El("i"), { q })); }
    setAttribute(k, v) { this.attrs[k] = v; }
    removeAttribute(k) { S.log.push(`${this.tag} -${k}`); if (k === "src") this.src = ""; }
    addEventListener(t, f) { this.on[t] = f; }
    append(...n) { for (const x of n) if (x instanceof El) (x.gone = false), (x.parent = this), this.kids.push(x); }
    prepend(...n) { this.append(...n); }
    after() {}
    remove() { this.gone = true; if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); }
    play() { S.log.push("play"); return Promise.resolve(); }
    pause() { S.log.push("pause"); }
    load() { S.log.push("load"); }
    getContext() { return { drawImage() {} }; }
  }
  const store = new Map();
  const box = {
    console, JSON, Math: Object.assign(Object.create(Math), { random: () => random, floor: Math.floor, max: Math.max, min: Math.min, round: Math.round }), URL, innerWidth: tall ? 390 : 1280, innerHeight: tall ? 844 : 720, SendyVR: vr,
    navigator: { connection, deviceMemory: memory, userAgent: ua }, matchMedia: (q) => ({ matches: /reduced-motion/.test(q) && reduced }),
    performance: { now: () => S.now, setResourceTimingBufferSize() {}, getEntriesByType: () => S.entries },
    document: { hidden: false, readyState: "loading", head: new El("head"), body: new El("body"), documentElement: new El("html"), currentScript: null, getElementById: () => null, createElement: (t) => new El(t), createTextNode: () => new El("#") },
    Image: class extends El { constructor() { super("img"); } }, location: { pathname: "/world", reload() {} }, addEventListener() {},
    sessionStorage: { getItem: (k) => store.get(k) ?? null }, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    requestAnimationFrame: (f) => (f(), 1), setTimeout: (f, ms = 0) => (S.timers.set(++S.id, { at: S.now + ms, f }), S.id), setInterval: (f, ms) => (S.timers.set(++S.id, { at: S.now + ms, f, ms }), S.id),
    clearInterval: (i) => S.timers.delete(i), clearTimeout: (i) => S.timers.delete(i),
  };
  box.window = box;
  vm.runInNewContext(code, box);
  const run = (ms) => {
    for (const end = S.now + ms; ; ) {
      const [id, t] = [...S.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0] ?? [];
      if (!t) return void (S.now = end);
      S.now = Math.max(S.now, t.at);
      t.ms ? (t.at += t.ms) : S.timers.delete(id);
      t.f();
    }
  };
  /** A file of the game's comes in now, having taken as long as `mbps` makes it. */
  const file = (bytes = 400000) => S.entries.push({ name: "/js/a.js", transferSize: bytes, requestStart: S.now - (bytes * 8) / mbps / 1000 - 200, responseStart: S.now - (bytes * 8) / mbps / 1000, responseEnd: S.now });
  const imgs = () => S.made.filter((e) => e.tag === "img"), videos = () => S.made.filter((e) => e.tag === "video");
  return { S, box, L: box.SendyLoading, run, file, imgs, videos, ready: () => (box.document.readyState = "complete") };
}
/** A page whose files are all in, its still shown. */
function loaded(o) {
  const p = page(o);
  p.L.open({ where: "Sendy Universe" });
  p.imgs()[0]?.onload?.();
  p.file();
  p.ready();
  return p;
}

/** The pictures of an MP4, as its index says: { fast, w, h, count, keys (1-based), seconds }. */
function film(file) {
  const b = readFileSync(file), at = (name, from = 0) => b.indexOf(name, from, "latin1");
  const stss = at("stss"), stsz = at("stsz"), mdhd = at("mdhd"), avc1 = at("avc1", at("stsd"));
  const v1 = b[mdhd + 4] === 1, scale = b.readUInt32BE(mdhd + (v1 ? 24 : 16)), dur = v1 ? Number(b.readBigUInt64BE(mdhd + 28)) : b.readUInt32BE(mdhd + 20);
  return { fast: at("moov") < at("mdat"), w: b.readUInt16BE(avc1 + 28), h: b.readUInt16BE(avc1 + 30), count: b.readUInt32BE(stsz + 12), keys: Array.from({ length: b.readUInt32BE(stss + 8) }, (_, i) => b.readUInt32BE(stss + 12 + i * 4)), seconds: dur / scale, sound: at("mp4a") > 0 };
}

test("the clips and their stills are there, in both shapes: light, ready to stream, one after another without a seam", () => {
  assert.equal(Number(/CUTS = (\d+)/.exec(code)[1]), CUTS.length);
  assert.equal(new Set(CUTS).size, CUTS.length);
  for (const [shape, w, h] of [["wide", 1280, 720], ["tall", 720, 1280]]) {
    for (let k = 0; k < CUTS.length; k++) {
      const f = pub(`media/loading/${shape}-${k}.mp4`), m = film(f);
      assert.ok(statSync(f).size <= 800e3, `${shape}-${k}: ${statSync(f).size} bytes`);
      assert.deepEqual([m.w, m.h, m.fast, m.sound, m.count, m.keys[0]], [w, h, true, false, SECONDS * 30, 1]);
      assert.ok(statSync(pub(`media/loading/${shape}-${k}.webp`)).size <= 60000, `${shape}-${k}.webp`);
    }
    assert.ok(!existsSync(pub(`media/loading/${shape}-${CUTS.length}.webp`)) && !existsSync(pub(`media/loading/${shape}-${CUTS.length}.mp4`)));
  }
});

test("the still first; its clip once the line has shown it's quick, in a pause of the game's own files", () => {
  const p = page({ random: 0.5 }), k = Math.floor(0.5 * CUTS.length);
  p.L.open({ where: "Sendy Universe" });
  assert.equal(p.imgs()[0].src, `/media/loading/wide-${k}.webp`);
  assert.equal(p.imgs()[0].fetchPriority, "low");
  p.imgs()[0].onload();
  p.run(900);
  assert.equal(p.videos().length, 0, "no file in yet: nothing to say how quick the line is");
  p.file();
  p.run(900);
  assert.equal(p.videos().length, 0, "the page's own code isn't all in");
  p.ready();
  for (let i = 0; i < 20; i++) p.file(20000), p.run(200);
  assert.equal(p.videos().length, 0, "the game's files are still coming");
  p.run(600);
  const [v] = p.videos();
  assert.ok(v.muted && v.loop && v.playsInline && v.autoplay);
  assert.equal(v.attrs.fetchpriority, "low");
  assert.equal(v.src, `/media/loading/wide-${k}.mp4`);
  p.run(20000);
  assert.deepEqual([p.videos().length, p.imgs().length], [1, 1], "one clip a loading screen");
});

test("the next clip the next time, round to the first; the tall ones on a phone held upright", () => {
  const p = loaded({ random: 0.999, tall: true }), seen = [];
  for (let i = 0; i < CUTS.length + 1; i++) {
    seen.push(Number(/^\/media\/loading\/tall-(\d+)\.webp$/.exec(p.imgs().at(-1).src)[1]));
    p.L.done();
    p.run(1500);
    p.L.open({ where: "Send Royale" });
  }
  assert.deepEqual(seen, [CUTS.length - 1, ...CUTS.map((_, k) => k)]);
});

test("done, it's gone at once: stopped, its download and its decoder let go; and nothing starts after", () => {
  const p = loaded();
  p.run(1500);
  const [v] = p.videos();
  v.videoWidth = 1280;
  v.on.loadeddata();
  p.S.log.length = 0;
  p.L.done();
  assert.deepEqual(p.S.log, ["pause", "video -src", "load"]);
  assert.ok(v.gone && !v.src);
  p.run(20000);
  assert.equal(p.videos().length, 1);
  assert.equal(p.L.isOpen, false);
  // …done before it ever began: it never does
  const q = loaded();
  q.L.done();
  q.run(20000);
  assert.equal(q.videos().length, 0);
});

test("reduced motion: one still, and it stays", () => {
  const p = loaded({ reduced: true });
  p.run(60000);
  assert.deepEqual([p.imgs().length, p.videos().length], [1, 0]);
  assert.ok(!p.imgs()[0].classList.contains("drift"));
});

test("a slow line, data saved, little memory or a headset: stills that turn over, never the film", () => {
  const slow = { "3g": { connection: { effectiveType: "3g", downlink: 1.4 } }, "a slow 4g": { mbps: 3 }, "save data": { connection: { saveData: true, effectiveType: "4g", downlink: 10 } }, "little memory": { memory: 2 }, "measured slow, a browser that doesn't say": { connection: undefined, mbps: 3 }, "a Quest": { ua: "OculusBrowser/40" }, "VR carried over": { vr: 1 } };
  for (const [name, o] of Object.entries(slow)) {
    const p = loaded(o);
    for (let i = 0; i < 4; i++) p.run(8000), p.imgs().at(-1).onload();
    assert.equal(p.videos().length, 0, name);
    assert.ok(p.imgs().length >= 3, `${name}: ${p.imgs().length} stills`);
    assert.ok(p.imgs()[0].className.includes("drift"), name);
  }
  const quick = loaded({ connection: null, mbps: 60 });
  quick.run(1500);
  assert.equal(quick.videos().length, 1, "a quick line on a browser that doesn't say");
  const fresh = loaded({ connection: { effectiveType: "4g", downlink: 1.6 }, mbps: 60 });
  fresh.run(1500);
  assert.equal(fresh.videos().length, 1, "Chrome says 1.6 to every new visitor: what the files came at counts");
  const middling = loaded({ mbps: 25 });
  middling.run(5000);
  assert.equal(middling.videos().length, 0, "25 Mbit/s: the game's files need all of it");
});

test("somebody who comes back, the game's files all here: a clip if the browser says the line is quick, and what's measured is kept", () => {
  const back = (connection, was = null) => {
    const p = page({ connection });
    if (was) p.box.localStorage.setItem("line.mbps", was);
    p.L.open({ where: "Sendy Universe" });
    p.imgs()[0].onload();
    for (let i = 0; i < 4; i++) p.S.entries.push({ name: `/js/${i}.js`, transferSize: 0, encodedBodySize: 200000, requestStart: 1, responseStart: 2, responseEnd: 3 });
    p.ready();
    p.run(3000);
    return p.videos().length;
  };
  assert.equal(back({ effectiveType: "4g", downlink: 10 }), 1, "never measured, the line free");
  assert.equal(back({ effectiveType: "4g", downlink: 1.6 }), 0);
  assert.equal(back(null), 0, "a browser that doesn't say, never measured");
  assert.equal(back(null, "80"), 1, "measured the last time");
  assert.equal(back({ effectiveType: "4g", downlink: 10 }, "12"), 0, "measured slow the last time");
  const p = page({ mbps: 90 });
  p.L.open({ where: "Sendy Universe" });
  p.file();
  p.L.done();
  assert.equal(Math.round(p.box.localStorage.getItem("line.mbps")), 90, "kept as the screen goes");
});

test("out of sight under the present, the film waits", () => {
  const p = loaded();
  p.L.hold(true);
  p.run(5000);
  assert.equal(p.videos().length, 0);
  p.L.hold(false);
  p.run(1000);
  assert.equal(p.videos().length, 1);
  p.S.log.length = 0;
  p.L.hold(true);
  p.L.hold(false);
  assert.deepEqual(p.S.log, ["pause", "play"]);
});

test("one loading screen everywhere: every page that loads a game has this one", () => {
  for (const f of ["sendclimbing", "sendgolf", "sendracing", "sendskiing", "sendsports", "sendsurfing", "sendtournaments", "realm", "realm/world3d", "realm/sea3d"]) assert.match(readFileSync(pub(`${f}/index.html`), "utf8"), /<script src="\/js\/meta\/loading\.js"/, f);
  assert.match(readFileSync(pub("js/main.js"), "utf8"), /import\("\.\/meta\/loading\.js"\)\.then\(\(\) => window\.SendyLoading\?\.open\(/, "and the worlds");
  assert.doesNotMatch(readFileSync(pub("index.html"), "utf8"), /meta\/loading\.js/, "the front page loads nothing: there the clips cost 0.15 to 0.5 s");
});

test("Sendy's reactions on the loading screen play each strip's own number of frames, at its own size", () => {
  const { acts } = JSON.parse(readFileSync(pub("img/sendy/sendy-acts.json"), "utf8"));
  const list = vm.runInNewContext(/const ACTS = (\[\[.*\]\]);/.exec(code)[1]);
  assert.ok(list.length >= 10);
  for (const [id, frames, big] of list) {
    const a = acts.find((x) => x.id === id);
    assert.ok(a, id);
    assert.deepEqual([frames, big], [a.cells, a.k], id);
    // the picture itself: that many square frames side by side
    const b = readFileSync(pub(`img/sendy/sendy-act-${id}.webp`)), kind = b.toString("latin1", 12, 16);
    const [w, h] = kind === "VP8X" ? [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)] : kind === "VP8L" ? [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1] : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    assert.equal(w, h * frames, id);
  }
  assert.match(code, /background-size: calc\(var\(--n\) \* 100%\) 100%; animation: sl-act [\d.]+s steps\(var\(--n\), jump-none\)/);
});
