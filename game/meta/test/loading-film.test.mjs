// The clips behind the loading screen (public/js/meta/loading.js, public/media/loading/, tools/loading-clips/).
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { CUTS, ROUND, ROUNDS, SECONDS, SIZES } from "../../tools/loading-clips/cuts.mjs";
import * as R from "../../public/js/routes.js";

const pub = (p) => new URL(`../../public/${p}`, import.meta.url);
const code = readFileSync(pub("js/meta/loading.js"), "utf8");
/** Each page's clips, as loading.js has them. */
const CLIPS = JSON.parse(JSON.stringify(vm.runInNewContext(`(() => { ${/const CLIPS = \{[\s\S]*?\n  \};\n.*\n  for \(const w of .*/.exec(code)[0]}\nreturn CLIPS; })()`)));

/** loading.js on a page of our own: a pretend DOM, a clock and a line we set. */
function page({ reduced = false, connection = { effectiveType: "4g", downlink: 10 }, memory = 8, tall = false, ua = "Mozilla", mbps = 60, vr = null, random = 0.5, path = "/world", store = new Map(), tag = null } = {}) {
  const S = { now: 1000, timers: new Map(), id: 0, made: [], entries: [], log: [], asked: [], on: {} };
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
    replaceChildren() { for (const k of [...this.kids]) k.remove(); }
    remove() { this.gone = true; if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); }
    play() { S.log.push("play"); return Promise.resolve(); }
    pause() { S.log.push("pause"); }
    load() { S.log.push("load"); }
    getContext() { return { drawImage() {} }; }
  }
  const box = {
    console, JSON, Math: Object.assign(Object.create(Math), { random: () => random, floor: Math.floor, max: Math.max, min: Math.min, round: Math.round }), Object, AbortController, innerWidth: tall ? 390 : 1280, innerHeight: tall ? 844 : 720, SendyVR: vr,
    navigator: { connection, deviceMemory: memory, userAgent: ua }, matchMedia: (q) => ({ matches: /reduced-motion/.test(q) && reduced }),
    URL: { createObjectURL: (b) => `blob:${b.of}`, revokeObjectURL: (u) => S.log.push(`revoke ${u}`) }, Date: { now: () => 1.7e12 + S.now },
    // (a clip asked for comes when the test says so: S.asked[i].come())
    fetch: (url, o) => new Promise((r, no) => (S.asked.push({ url, ...o, come: async () => (r({ ok: true, blob: async () => ({ of: url }) }), await new Promise(setImmediate)) }), o.signal?.addEventListener("abort", () => (S.log.push(`let go ${url}`), no(new Error("aborted")))))),
    performance: { now: () => S.now, setResourceTimingBufferSize() {}, getEntriesByType: () => S.entries },
    document: { hidden: false, readyState: "loading", head: new El("head"), body: new El("body"), documentElement: new El("html"), currentScript: tag && { dataset: tag }, getElementById: () => null, createElement: (t) => new El(t), createTextNode: () => new El("#") },
    Image: class extends El { constructor() { super("img"); } }, location: { pathname: path, reload() {} }, addEventListener: (t, f) => (S.on[t] = f),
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
/** …and its clip, asked for by now, is here and plays. */
async function playing(p) {
  p.run(1500);
  await p.S.asked[0].come();
  const [v] = p.videos();
  v.videoWidth = 1920;
  assert.equal(p.L.starting, true, "the game's builder makes its steps short");
  v.on.playing();
  assert.equal(p.L.starting, false, "…till it runs");
  return v;
}

/** The pictures of an MP4, as its index says: { fast, w, h, count, keys (1-based), seconds }. */
function film(file) {
  const b = readFileSync(file), at = (name, from = 0) => b.indexOf(name, from, "latin1");
  const stss = at("stss"), stsz = at("stsz"), mdhd = at("mdhd"), avc1 = at("avc1", at("stsd"));
  const v1 = b[mdhd + 4] === 1, scale = b.readUInt32BE(mdhd + (v1 ? 24 : 16)), dur = v1 ? Number(b.readBigUInt64BE(mdhd + 28)) : b.readUInt32BE(mdhd + 20);
  return { fast: at("moov") < at("mdat"), w: b.readUInt16BE(avc1 + 28), h: b.readUInt16BE(avc1 + 30), count: b.readUInt32BE(stsz + 12), keys: Array.from({ length: b.readUInt32BE(stss + 8) }, (_, i) => b.readUInt32BE(stss + 12 + i * 4)), seconds: dur / scale, sound: at("mp4a") > 0 };
}

test("the clips and their stills are there, in both shapes and both sizes: light, ready to stream, round without a seam", () => {
  const names = [...new Set(Object.values(CLIPS).flat())];
  assert.deepEqual([...names].sort(), Object.keys(CUTS).sort(), "loading.js shows what tools/loading-clips/cuts.mjs makes");
  const want = new Set();
  // (full HD on a screen; the most any may weigh: what loading.js's limits for a line go by)
  assert.deepEqual([SIZES.wide[""], SIZES.wide["-s"]], [[1920, 1080, 2e6], [1280, 720, 7e5]]);
  for (const shape of ["wide", "tall"]) {
    for (const name of names) {
      for (const [small, [w, h, most]] of Object.entries(SIZES[shape])) {
        const id = `${shape}-${name}${small}`, f = pub(`media/loading/${id}.mp4`), m = film(f);
        assert.ok(statSync(f).size <= most, `${id}: ${statSync(f).size} bytes`);
        assert.deepEqual([m.w, m.h, m.fast, m.sound, m.count, m.keys[0]], [w, h, true, false, SECONDS * 30, 1], id);
      }
      for (const n of ["", "-2"]) assert.ok(statSync(pub(`media/loading/${shape}-${name}${n}.webp`)).size <= 105e3, `${shape}-${name}${n}.webp`);
      for (const x of [".mp4", "-s.mp4", ".webp", "-2.webp"]) want.add(`${shape}-${name}${x}`);
    }
  }
  // …and a headset's, all round you: one for each place
  const { L } = page(), rounds = [...new Set([...Object.keys(CLIPS).map((w) => L.round(w).name), ...CLIPS.tournaments])].sort();
  assert.deepEqual(Object.keys(ROUNDS).sort(), rounds, "every place has been filmed all the way round (tools/loading-clips/round.js)");
  assert.deepEqual(ROUND.sizes, { "": [3840, 2160, 5e6], "-s": [1920, 1080, 1.5e6] }, "as js/vr/surround.js reads them");
  for (const name of rounds) {
    for (const [small, [w, h, most]] of Object.entries(ROUND.sizes)) {
      const id = `round-${name}${small}`, f = pub(`media/loading/${id}.mp4`), m = film(f);
      assert.ok(statSync(f).size <= most, `${id}: ${statSync(f).size} bytes`);
      assert.deepEqual([m.w, m.h, m.fast, m.sound, m.count, m.keys[0]], [w, h, true, false, Math.round(ROUND.seconds * 30), 1], id);
    }
    assert.ok(statSync(pub(`media/loading/round-${name}.webp`)).size <= 400e3, `round-${name}.webp`);
    for (const x of [".mp4", "-s.mp4", ".webp"]) want.add(`round-${name}${x}`);
  }
  assert.deepEqual(readdirSync(pub("media/loading/")).filter((f) => !want.has(f) && !f.startsWith(".")), [], "and nothing else");
});

test("every game's page has a preview of its own, never another game's", () => {
  const games = [R.GOLF, ...Object.values(R.SPORT_PAGES), R.RACING, R.SKIING, R.SURFING, R.CLIMBING, "royale", "arenas", "skate", "colosseum"], own = new Map();
  for (const g of games) {
    assert.ok(CLIPS[g]?.length, `${g}: film it (tools/loading-clips/README.md) and add it to CLIPS`);
    for (const c of CLIPS[g]) assert.ok(!own.has(c), `${c}: ${own.get(c)} and ${g}`), own.set(c, g);
    for (const c of CLIPS.world) assert.ok(!CLIPS[g].includes(c), `${g} shows the Universe`);
  }
  for (const w of Object.keys(CLIPS)) assert.ok(R.WORDS.includes(w) || R.isKitWord(w), `${w} is no page`);
  // the lands too, and the showcase worlds
  for (const w of [...R.OWNER_LANDS, "robinhoodworld", "arbitrumworld"]) assert.ok(CLIPS[w]?.length && !CLIPS[w].some((c) => own.has(c) || CLIPS.world.includes(c)), w);
  // a tournament: the games it is made of, a different one each time
  assert.ok(CLIPS.tournaments.length >= 10 && CLIPS.tournaments.every((c) => own.has(c)));
});

test("the page's word says which: golf before golf, the Universe before a place of its; the next of a place's clips the next time; tall on a phone held upright", () => {
  const src = (p) => p.imgs().at(-1).src, at = (path, o = {}) => { const p = page({ path, ...o }); p.L.open({ where: "?" }); return src(p); };
  for (const [w, list] of Object.entries(CLIPS)) assert.equal(at(`/${w}`), `/media/loading/wide-${list[0]}.webp`, w);
  for (const w of ["forge", "arcade", "world", "sandboxworld", "constructor", ""]) assert.equal(at(`/${w}`), `/media/loading/wide-${CLIPS.world[0]}.webp`, w);
  assert.equal(at("/soccer", { tall: true }), "/media/loading/tall-soccer.webp");
  const store = new Map(), seen = [];
  for (let i = 0; i < CLIPS.world.length + 1; i++) seen.push(at("/world", { store })), at("/golf", { store });
  assert.deepEqual(seen, [...CLIPS.world, CLIPS.world[0]].map((c) => `/media/loading/wide-${c}.webp`), "one after another, whatever else was opened between");
});

test("the still first, ahead of the rest; on a middling line a world's clip in a pause of its own files", async () => {
  const p = page({ mbps: 20 }), [name] = CLIPS.world;
  p.L.open({ where: "Sendy Universe" });
  assert.equal(p.imgs()[0].src, `/media/loading/wide-${name}.webp`);
  assert.equal(p.imgs()[0].fetchPriority, "high");
  p.imgs()[0].onload();
  p.run(900);
  assert.equal(p.S.asked.length, 0, "no file in yet: nothing to say how quick the line is");
  p.file();
  p.run(900);
  assert.equal(p.S.asked.length, 0, "the page's own code isn't all in");
  p.ready();
  for (let i = 0; i < 20; i++) p.file(20000), p.run(200);
  assert.equal(p.S.asked.length, 0, "the world's files are still coming");
  p.run(600);
  assert.deepEqual([p.S.asked[0].url, p.S.asked[0].priority], [`/media/loading/wide-${name}-s.mp4`, "low"]);
  assert.equal(p.videos().length, 0, "no video on its way: it would hold back the page's load event");
  await p.S.asked[0].come();
  const [v] = p.videos();
  assert.ok(v.muted && v.loop && v.playsInline && v.autoplay);
  assert.equal(v.src, `blob:/media/loading/wide-${name}-s.mp4`);
  assert.ok(!v.classList.contains("on"), "seen once it plays");
  v.on.playing();
  assert.ok(v.classList.contains("on"));
  p.run(20000);
  assert.deepEqual([p.S.asked.length, p.videos().length, p.imgs().length], [1, 1, 1], "one clip a loading screen");
});

test("a world on a quick line: its files never pause while the screen is up, so its clip doesn't wait for one", () => {
  const went = (mbps) => {
    const p = page({ path: "/royale", mbps });
    p.L.open({ where: "Send Royale" });
    p.file();
    for (let i = 0; i < 10; i++) p.file(20000), p.run(200);
    return p.S.asked.map((a) => [a.url, a.priority]);
  };
  assert.deepEqual(went(90), [["/media/loading/wide-royale.mp4", "low"]]);
  assert.deepEqual(went(60), [["/media/loading/wide-royale-s.mp4", "low"]], "the small one: a tenth of a second there");
  assert.deepEqual(went(26), [["/media/loading/wide-royale-s.mp4", "low"]], "a fifth of a second");
  assert.deepEqual(went(18), []);
});

test("how quick the line is: what comes together shares it, and a burst is no quick line", () => {
  const rated = (entries) => {
    const p = page({ path: "/royale" });
    p.L.open({ where: "Send Royale" });
    for (const [at, ms, bytes, name = "/js/a.js"] of entries) p.S.entries.push({ name, transferSize: bytes, requestStart: at - 50, responseStart: at, responseEnd: at + ms });
    p.run(1000);
    return Number(p.box.localStorage.getItem("line.mbps"));
  };
  // five files of 125 KB on their way together for 100 ms: 50 Mbit/s, not the 10 each of them would say
  assert.equal(rated(Array.from({ length: 5 }, () => [1000, 100, 125000])), 50);
  assert.equal(rated([[1000, 100, 125000], [1050, 100, 125000]]), 15, "only as much of a file as came in that time");
  assert.equal(rated([[1000, 100, 125000], [1000, 100, 125000, "/media/loading/wide-royale.webp"]]), 20, "its own picture takes its share, too");
  assert.equal(rated([[1000, 2, 125000]]), 40, "125 KB in a blink: a buffer let go");
  assert.equal(rated([[1000, 100, 90000]]), 0, "too small to say");
});

test("a middling line gets the small clip: in a pause, or at once on a game's own page; the whole one once it's quick", async () => {
  const world = loaded({ mbps: 18 });
  world.run(1500);
  assert.deepEqual(world.S.asked.map((a) => a.url), [`/media/loading/wide-${CLIPS.world[0]}-s.mp4`]);
  const own = (mbps, store) => { const p = page({ path: "/golf", tag: { where: "Golf" }, mbps, store }); p.file(); p.run(150); return p; };
  const store = new Map(), first = own(18, store);
  assert.deepEqual(first.S.asked.map((a) => a.url), ["/media/loading/wide-golf-s.mp4"]);
  await first.S.asked[0].come();
  assert.ok(!first.imgs()[0].className.includes("drift"));
  // the small one is here now: it plays at once on a line like that, and doesn't stand in the way of the whole one on a quick line
  store.set("loading.seen", '{"golf":0}');
  store.set("line.at", "0");
  const again = page({ path: "/golf", tag: { where: "Golf" }, store });
  assert.deepEqual(again.S.asked.map((a) => a.url), ["/media/loading/wide-golf-s.mp4"]);
  store.set("loading.seen", '{"golf":0}');
  store.set("line.mbps", "90"), store.set("line.at", String(1.7e12));
  const quick = page({ path: "/golf", tag: { where: "Golf" }, store });
  assert.deepEqual(quick.S.asked.map((a) => a.url), ["/media/loading/wide-golf.mp4"]);
  assert.deepEqual(own(8, new Map()).S.asked, [], "8 Mbit/s: the still");
});

test("a game's own page is gone as its files are in, so its clip waits for no pause: as soon as the line is known to be quick", async () => {
  const tag = { where: "Golf", tips: '["Hold Space."]' };
  // the first page of a visit: with the first bigger file
  const p = page({ path: "/golf", tag });
  assert.equal(p.L.isOpen, true);
  p.run(300);
  assert.equal(p.S.asked.length, 0);
  p.file();
  p.run(150);
  assert.equal(p.S.asked[0].url, "/media/loading/wide-golf.mp4");
  // the next: at once, by what the line did a moment ago
  const store = new Map([["line.mbps", "80"], ["line.at", String(1.7e12 - 60e3)]]), q = page({ path: "/surfing", tag, store });
  assert.equal(q.S.asked[0].url, "/media/loading/wide-surfing.mp4");
  // …let go if it turns out slow now
  q.S.entries.push({ name: "/js/a.js", transferSize: 400000, requestStart: 0, responseStart: 100, responseEnd: 1100 });
  q.run(200);
  assert.deepEqual(q.S.log, ["let go /media/loading/wide-surfing.mp4"]);
  q.run(5000);
  assert.equal(q.S.asked.length, 1, "and not asked for again");
  // what it did yesterday is no help before a file has come
  const old = page({ path: "/surfing", tag, store: new Map([["line.mbps", "80"], ["line.at", String(1.7e12 - 9e7)]]) });
  old.run(300);
  assert.equal(old.S.asked.length, 0);
});

test("a clip this browser has already plays from the first moment, whatever the line; a day later it's fetched as any other", async () => {
  const tag = { where: "Golf" }, store = new Map([["line.mbps", "6"], ["line.at", String(1.7e12)]]);
  const first = page({ path: "/golf", tag, store: new Map([["line.mbps", "80"], ["line.at", String(1.7e12)]]) });
  await first.S.asked[0].come();
  store.set("loading.have", first.box.localStorage.getItem("loading.have"));
  assert.deepEqual(Object.keys(JSON.parse(store.get("loading.have"))), ["wide-golf"]);
  store.set("loading.seen", '{"golf":0}');
  const went = (o = {}) => { const p = page({ path: "/golf", tag, store, mbps: 6, ...o }); p.run(300); return p.S.asked.map((a) => a.url); };
  assert.deepEqual(went(), ["/media/loading/wide-golf.mp4"]);
  for (const o of [{ memory: 2 }, { reduced: true }, { tall: true }]) store.set("loading.seen", '{"golf":0}'), assert.deepEqual(went(o), [], JSON.stringify(o));
  store.set("loading.seen", '{"golf":0}');
  store.set("loading.have", JSON.stringify({ "wide-golf": 1.7e12 - 9e7 }));
  assert.deepEqual(went(), []);
});

test("a game's own page: its bar moves with its files, and it's gone once the page has loaded", () => {
  const store = new Map([["loading.files.golf", "10"]]), p = page({ path: "/golf", tag: { where: "Golf" }, store });
  for (let i = 0; i < 5; i++) p.file();
  p.run(200);
  assert.ok(p.L.pct >= 40 && p.L.pct <= 50, `${p.L.pct}%`);
  for (let i = 0; i < 9; i++) p.file();
  p.run(200);
  assert.equal(p.L.pct, 95, "never full before the end");
  p.S.on.load();
  assert.deepEqual([p.L.pct, p.L.isOpen, store.get("loading.files.golf")], [100, false, "14"]);
});

test("done: nothing more is fetched; a clip that plays goes on till the screen has faded, then its decoder is let go", async () => {
  const p = loaded(), v = await playing(p);
  p.S.log.length = 0;
  p.L.done();
  p.run(900);
  assert.deepEqual([p.S.log.filter((x) => x !== `let go ${p.S.asked[0].url}`), v.gone], [[], false]);
  p.run(200);
  assert.deepEqual(p.S.log.slice(-4), ["pause", "video -src", "load", `revoke blob:${p.S.asked[0].url}`]);
  assert.ok(v.gone && !v.src);
  p.run(20000);
  assert.deepEqual([p.videos().length, p.L.isOpen], [1, false]);
  // …done while the clip is still on its way: let go, and it never shows
  const q = loaded();
  q.run(1500);
  q.L.done();
  assert.deepEqual(q.S.log, [`let go ${q.S.asked[0].url}`]);
  await q.S.asked[0].come();
  q.run(20000);
  assert.equal(q.videos().length, 0);
  // …done before it ever began: it never does
  const r = loaded();
  r.L.done();
  r.run(20000);
  assert.equal(r.S.asked.length, 0);
});

test("reduced motion: one still, and it stays", () => {
  const p = loaded({ reduced: true });
  p.run(60000);
  assert.deepEqual([p.imgs().length, p.S.asked.length], [1, 0]);
  assert.ok(!p.imgs()[0].classList.contains("drift"));
});

test("a slow line, data saved or little memory: the place's two stills turn over, never the clip", () => {
  const slow = { "3g": { connection: { effectiveType: "3g", downlink: 1.4 } }, "a slow 4g": { mbps: 3 }, "save data": { connection: { saveData: true, effectiveType: "4g", downlink: 10 } }, "little memory": { memory: 2 }, "measured slow, a browser that doesn't say": { connection: undefined, mbps: 3 } };
  for (const [name, o] of Object.entries(slow)) {
    const p = loaded({ path: "/royale", ...o }), [c] = CLIPS.royale;
    for (let i = 0; i < 4; i++) p.run(8000), p.imgs().at(-1).onload();
    assert.equal(p.S.asked.length, 0, name);
    assert.deepEqual(p.imgs().slice(0, 3).map((i) => i.src), ["", "-2", ""].map((n) => `/media/loading/wide-${c}${n}.webp`), name);
    assert.ok(p.imgs()[0].className.includes("drift"), name);
  }
  const quest = loaded({ ua: "OculusBrowser/38" });
  quest.run(1500);
  assert.equal(quest.S.asked.length, 1, "a headset's browser, out of VR, is a screen like any other");
  const quick = loaded({ connection: null, mbps: 60 });
  quick.run(1500);
  assert.equal(quick.S.asked.length, 1, "a quick line on a browser that doesn't say");
  const fresh = loaded({ connection: { effectiveType: "4g", downlink: 1.6 }, mbps: 60 });
  fresh.run(1500);
  assert.equal(fresh.S.asked.length, 1, "Chrome says 1.6 to every new visitor: what the files came at counts");
  const poor = loaded({ mbps: 10 });
  poor.run(5000);
  assert.equal(poor.S.asked.length, 0, "10 Mbit/s: the game's files need all of it");
  // a game's own page on a slow line: one still only, or the page's load event would wait for the next
  const own = page({ path: "/golf", tag: { where: "Golf" }, mbps: 3 });
  own.imgs()[0].onload();
  for (let i = 0; i < 10; i++) own.file(200000), own.run(2000);
  assert.deepEqual([own.imgs().length, own.S.asked.length], [1, 0]);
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
    return p.S.asked.length;
  };
  assert.equal(back({ effectiveType: "4g", downlink: 10 }), 1, "never measured, the line free");
  assert.equal(back({ effectiveType: "4g", downlink: 1.6 }), 0);
  assert.equal(back(null), 0, "a browser that doesn't say, never measured");
  assert.equal(back(null, "80"), 1, "measured the last time");
  assert.equal(back({ effectiveType: "4g", downlink: 10 }, "9"), 0, "measured slow the last time");
  const p = page({ mbps: 90 });
  p.L.open({ where: "Sendy Universe" });
  p.file();
  p.L.done();
  assert.equal(Math.round(p.box.localStorage.getItem("line.mbps")), 90, "kept as the screen goes");
});

test("out of sight under the present, the film waits", async () => {
  const p = loaded();
  p.L.hold(true);
  p.run(5000);
  assert.equal(p.S.asked.length, 0);
  p.L.hold(false);
  await playing(p);
  p.S.log.length = 0;
  p.L.hold(true);
  p.L.hold(false);
  assert.deepEqual(p.S.log, ["pause", "play"]);
});

test("fetched ahead as somebody points at the way in: that page's still, its clip on a quick line, one at a time", async () => {
  const quick = () => new Map([["line.mbps", "80"], ["line.at", String(1.7e12)]]), p = page({ path: "/", store: quick() });
  p.L.warm("golf");
  assert.deepEqual([p.imgs().map((i) => i.src), p.S.asked.map((a) => a.url)], [["/media/loading/wide-golf.webp"], ["/media/loading/wide-golf.mp4"]]);
  p.L.warm("golf");
  assert.equal(p.S.asked.length, 1, "once");
  p.L.warm("surfing");
  assert.deepEqual(p.S.log, ["let go /media/loading/wide-golf.mp4"], "pointing at the next lets go of the last");
  await p.S.asked[1].come();
  p.L.warm("tennis");
  assert.equal(p.S.log.length, 1, "(surfing's was here already)");
  await new Promise(setImmediate);
  p.L.warm("golf");
  assert.equal(p.S.asked.length, 4, "the one let go is fetched again");
  for (const w of ["about", "forge", "", undefined]) p.L.warm(w);
  assert.equal(p.S.asked.length, 4, "a page with no preview of its own");
  // the page that then opens shows that very one
  const store = quick(), a = page({ path: "/world", store });
  a.L.warm("golf");
  const b = page({ path: "/golf", tag: { where: "Golf" }, store });
  assert.equal(b.S.asked[0].url, a.S.asked[0].url);
  const saving = page({ path: "/", store: quick(), connection: { saveData: true } });
  saving.L.warm("golf");
  assert.deepEqual([saving.imgs().length, saving.S.asked.length], [0, 0]);
  const slow = page({ path: "/", store: new Map([["line.mbps", "6"], ["line.at", String(1.7e12)]]) });
  slow.L.warm("golf");
  assert.deepEqual([slow.imgs().length, slow.S.asked.length], [1, 0], "a slow line: the still alone");
  // a middling line: the small one
  const mid = page({ path: "/", store: new Map([["line.mbps", "25"], ["line.at", String(1.7e12)]]) });
  mid.L.warm("golf");
  assert.deepEqual([mid.imgs()[0].src, mid.S.asked.map((a) => a.url)], ["/media/loading/wide-golf.webp", ["/media/loading/wide-golf-s.mp4"]]);
  await mid.S.asked[0].come();
  await new Promise(setImmediate);
  assert.ok(JSON.parse(mid.box.localStorage.getItem("loading.have"))["wide-golf-s"], "and the page that opens knows it has it");
});

// --- in a headset: each place's film stands all round you (js/vr/surround.js shows what round() hands it) ---
const LINE = (mbps) => new Map([["line.mbps", String(mbps)], ["line.at", String(1.7e12)]]);
const urls = (p) => p.S.asked.map((a) => a.url.replace("/media/loading/", ""));
/** A game's page opened in VR (carried over from the page before: SendyVR is there before anything else). */
const worn = (o = {}) => page({ path: "/golf", tag: { where: "Golf" }, vr: 12, store: LINE(90), ...o });

test("in a headset: the place's still all round, then its film; the flat ones never", async () => {
  const p = worn();
  assert.deepEqual([urls(p), p.S.asked[0].priority], [["round-golf.webp"], "high"]);
  assert.deepEqual(p.imgs().map((i) => [i.src, i.fetchPriority]), [["/media/loading/wide-golf.webp", "low"]], "the flat one, after it, for when VR doesn't come after all");
  p.S.on["vr:on"]();
  await p.S.asked[0].come();
  assert.deepEqual([urls(p), p.S.asked[1].priority], [["round-golf.webp", "round-golf.mp4"], "low"], "the clip once the still is here");
  await p.S.asked[1].come();
  const r = p.L.round();
  assert.deepEqual([r.name, (await r.still()).of, (await r.clip()).of], ["golf", "/media/loading/round-golf.webp", "/media/loading/round-golf.mp4"]);
  p.run(20000);
  assert.deepEqual([p.S.asked.length, p.videos().length, p.imgs().length], [2, 0, 1], "each fetched once, whoever asks; no flat one more");
  // known from the page before, too, before that page has been told (padgate.js)
  assert.deepEqual(urls(worn({ vr: null, store: new Map([...LINE(90), ["send.vr.on", "1"]]) })), ["round-golf.webp"]);
});

test("a headset's film by its line and its memory; the still whatever they are", async () => {
  const went = async (o = {}, then) => {
    const p = worn(o);
    await p.S.asked[0].come();
    await then?.(p);
    return urls(p).slice(1);
  };
  assert.deepEqual(await went(), ["round-golf.mp4"]);
  assert.deepEqual(await went({ store: LINE(40) }), ["round-golf-s.mp4"]);
  assert.deepEqual(await went({ store: LINE(9) }), []);
  assert.deepEqual(await went({ memory: 6 }), ["round-golf-s.mp4"], "less memory: the small one, however quick the line");
  for (const o of [{ memory: 2 }, { reduced: true }, { connection: { saveData: true } }]) assert.deepEqual(await went(o), [], JSON.stringify(o));
  // nothing known of the line yet: the page's own files say it
  assert.deepEqual(await went({ store: new Map(), mbps: 30 }, async (p) => {
    p.run(400), await new Promise(setImmediate);
    assert.equal(p.S.asked.length, 1);
    p.file();
    p.run(400), await new Promise(setImmediate);
  }), ["round-golf-s.mp4"]);
  // one it has from another time is free
  assert.deepEqual(await went({ store: new Map([...LINE(6), ["loading.have", JSON.stringify({ "round-golf": 1.7e12 - 1000 })]]) }), ["round-golf.mp4"]);
});

test("which film a page has in a headset: its own; the Universe's for the Universe and its places; none where nothing loads", () => {
  const at = (path) => page({ path }).L.round().name;
  assert.deepEqual(["/golf", "/royale", "/world", "/forge", "/kingdomcity", "/kingdomsea", "/colosseumstands", "/robinhoodworld", "/constructor"].map(at), ["golf", "royale", "world", "world", "realm", "sea", "colosseum", "robinhoodworld", "world"]);
  const { L } = page({ path: "/world" });
  assert.equal(L.round("surfing").name, "surfing");
  assert.ok(CLIPS.tournaments.includes(L.round("tournaments").name));
  for (const w of ["about", "forge", "", "toString"]) assert.equal(L.round(w), null, w);
});

test("pointing at a way in, in a headset: its still, then its film, so they stand there from the first moment", async () => {
  const p = page({ path: "/world", vr: 12, store: LINE(90) });
  p.L.warm("golf");
  assert.deepEqual([urls(p), p.imgs().length], [["round-golf.webp"], 0]);
  await p.S.asked[0].come();
  p.L.warm("golf");
  assert.deepEqual(urls(p), ["round-golf.webp", "round-golf.mp4"], "once");
  p.L.warm("world"), p.L.warm("about");
  assert.equal(p.S.asked.length, 2, "not the page you're on, nor one without a film");
});

test("VR begins while a world loads: the flat film goes, with all it held; VR ends: it's back", async () => {
  const p = loaded(), v = await playing(p);
  p.S.log.length = 0;
  p.box.SendyVR = 5;
  p.S.on["vr:on"]();
  assert.ok(v.gone && !v.src && p.S.log.some((x) => x.startsWith("revoke ")), "its decoder and its picture are let go");
  p.run(9000);
  assert.equal(p.S.asked.length, 1, "and no other is fetched");
  p.box.SendyVR = null;
  const n = p.imgs().length;
  p.S.on["vr:off"]();
  assert.equal(p.imgs().length, n + 1);
  p.L.done();
  p.S.on["vr:on"](), p.S.on["vr:off"]();
  assert.equal(p.imgs().length, n + 1, "loading is over: nothing comes back");
});

test("one loading screen everywhere: every page that loads a game has this one", () => {
  for (const f of ["sendclimbing", "sendgolf", "sendracing", "sendskiing", "sendsports", "sendsurfing", "sendtournaments", "realm", "realm/world3d", "realm/sea3d"]) assert.match(readFileSync(pub(`${f}/index.html`), "utf8"), /<script src="\/js\/meta\/loading\.js"/, f);
  assert.match(readFileSync(pub("js/main.js"), "utf8"), /import\("\.\/meta\/loading\.js"\)\.then\(\(\) => window\.SendyLoading\?\.open\(/, "and the worlds"); // (the front page is sent without it: gate/test/pages.test.mjs)
});

test("a world's own tips, as the device can use them; and its two typefaces are asked for at once", () => {
  const tips = (path, touch) => {
    const p = page({ path }), said = new Set();
    p.box.matchMedia = (q) => ({ matches: /coarse/.test(q) && touch });
    p.L.open({ where: "x" });
    const el = p.S.made.find((e) => /^sl-load( |$)/.test(e.className) && !e.gone);
    for (let i = 0; i < 40; i++) p.run(5300), said.add(el.querySelector(".sl-tip").html.replace("<b>Tip:</b> ", ""));
    return [...said];
  };
  for (const path of ["/world", "/royale", "/arenas", "/skate", "/colosseum", "/forge"]) {
    const keys = tips(path, false), touch = tips(path, true);
    assert.ok(touch.length >= 3 && keys.length >= touch.length, `${path}: ${touch.length}`);
    assert.ok(!keys.some((t) => /Sendlands/.test(t)), `${path}: not another world's`);
    assert.ok(!touch.some((t) => /Space|\bW twice|\bA or D\b|Press [A-Z]\b|\bTab\b/.test(t)), `${path}: no keys on a touch screen: ${touch.join(" | ")}`);
    if (path === "/royale") assert.ok(!keys.some((t) => /to fly|seed phrase/.test(t)), "Send Royale's own");
  }
  const p = page({ path: "/golf", tag: { where: "Golf" } }), fonts = readFileSync(pub("fonts/fonts.css"), "utf8"), asked = p.S.made.filter((e) => e.rel === "preload");
  assert.equal(asked.length, 2);
  for (const l of asked) assert.ok(fonts.includes(`url(${l.href.split("/").pop()})`) && readFileSync(pub(l.href)).length && l.as === "font" && l.crossOrigin === "anonymous", l.href);
  assert.equal(page({ path: "/" }).S.made.filter((e) => e.rel === "preload").length, 0, "nothing where no loading screen stands");
});

test("the game's one page: up at the first paint by the name it's sent with, a World Kit world's by its address", () => {
  const html = readFileSync(pub("index.html"), "utf8"), at = html.indexOf('<script src="/js/meta/loading.js" data-app></script>');
  assert.ok(html.indexOf("padgate.js") < at && at < html.indexOf('rel="stylesheet"'), "in the head, first of all but the pad's gate");
  const up = (path, where) => { const p = page({ path, tag: { app: "", ...(where == null ? {} : { where }) } }); return p.L.isOpen ? p.L.where : null; };
  assert.deepEqual([up("/royale", "Send Royale"), up("/forge", "Sendy Universe")], ["Send Royale", "Sendy Universe"]);
  assert.deepEqual([up("/robinhoodworld", ""), up("/sandboxworld", "")], [R.landName("robinhoodworld"), R.landName("sandboxworld")]);
  assert.deepEqual([up("/"), up("/world"), up("/map", "")], [null, null, null], "sent as it stands, it waits for main.js");
  // it stays till main.js says so: a game's own page ends it as its files are in, a world has hardly begun by then
  const w = loaded({ path: "/royale", tag: { app: "", where: "Send Royale" } });
  w.S.on.load?.();
  w.run(3000);
  assert.ok(w.L.isOpen && w.S.on.load === undefined);
  // another page came instead: away at once, and the clip with it
  const p = loaded({ path: "/royale", tag: { app: "", where: "Send Royale" }, mbps: 90 });
  p.run(400);
  assert.equal(p.S.asked.length, 1);
  p.L.drop();
  assert.deepEqual([p.L.isOpen, p.S.log.filter((l) => l.startsWith("let go")).length, p.S.timers.size], [false, 1, 0]);
  p.L.drop();
  p.L.open({ where: "Again" });
  assert.equal(p.L.where, "Again");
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
