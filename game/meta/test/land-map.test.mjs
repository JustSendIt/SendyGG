// The Sendlands' maps (js/meta/land/map-bake.js, map-live.js) and the world-state client's waystones and live state
// (realm/citadel/world.js): the picture baked from the land itself, its fingerprint, every site kind drawn, the
// quests' next places, the live state and the tap targets, travel from the map.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import * as G from "../../public/realm/citadel/geo.js";
import { heightAt, LAKE_LEVEL } from "../../public/realm/citadel/terrain.js";
import { BAKE_V, bakeJob, mapKey, LAND_SIZE, requestLandMap, requestViewMap, stopBaking } from "../../public/js/meta/land/map-bake.js";
import * as M from "../../public/js/meta/land/map-live.js";
import { createWorld, emptyWorld } from "../../public/realm/citadel/world.js";

const cat = JSON.parse(readFileSync(new URL("../../public/meta/citadel-catalogue.json", import.meta.url), "utf8"));
const run = (job) => { let r = job.next(), n = 0; while (!r.done) (r = job.next()), n++; return { ...r.value, slices: n }; };
const px = (out, i, j) => { const o = (j * out.w + i) * 4; return [out.rgba[o], out.rgba[o + 1], out.rgba[o + 2], out.rgba[o + 3]]; };

/** A canvas context that only records (the icons and labels drawn, and where). */
function fakeCtx() {
  const calls = [];
  const g = new Proxy({ calls, globalAlpha: 1 }, {
    get(t, k) { if (k in t) return t[k]; return (...a) => calls.push([k, ...a]); },
    set(t, k, v) { t[k] = v; return true; },
  });
  return g;
}

test("the bake: one real sample a pixel, water by its depth, a rim at the shore, the rifts edged", () => {
  // a window round the Deep Pool, 4 m a pixel
  const L = G.LAKES.find((l) => l.id === "deep"), span = (L.rx + 40) * 2, n = Math.round(span / 4);
  const out = run(bakeJob(L.cx - span / 2, L.cy - span / 2, span, span, n, n));
  assert.equal(out.rgba.length, n * n * 4);
  const mid = px(out, n >> 1, n >> 1);
  assert.equal(mid[3], 255);
  assert.ok(mid[2] > mid[0] + 60, `the lake's middle is water blue: ${mid}`);
  // deep water is darker than the shallows near its shore
  const shallow = px(out, Math.round(n / 2 + (L.rx - 6) / 4), n >> 1);
  assert.ok(shallow[2] > mid[2] || shallow[1] > mid[1], `shallows ${shallow} paler than the deep ${mid}`);
  // the shore's rim: somewhere along the middle row a water pixel next to land is near white
  let rim = false;
  for (let i = n >> 1; i < n - 1; i++) { const p = px(out, i, n >> 1), q = px(out, i + 1, n >> 1); if (p[2] > 200 && p[1] > 200 && !(q[2] > q[0] + 60)) rim = true; }
  assert.ok(rim, "a light rim where the lake meets its shore");
  // a rift: its middle is the void's dark, its edge glows
  const f = G.RIFTS[0], rs = (Math.max(f.rx, f.ry) + 30) * 2, rn = Math.round(rs / 8);
  const rift = run(bakeJob(f.cx - rs / 2, f.cy - rs / 2, rs, rs, rn, rn)), c = px(rift, rn >> 1, rn >> 1);
  assert.ok(c[0] < 30 && c[1] < 30 && c[2] < 40, `the rift is dark: ${c}`);
  let glow = 0;
  for (let i = 0; i < rift.rgba.length; i += 4) if (rift.rgba[i] === 180 && rift.rgba[i + 1] === 90 && rift.rgba[i + 2] === 255) glow++;
  assert.ok(glow > 4, "its rim glows");
});

test("the bake runs a slice at a time, the whole land at any size, every pixel opaque", () => {
  const out = run(bakeJob(0, 0, LAND_SIZE[0], LAND_SIZE[1], 41, 41, 0));
  assert.ok(out.slices >= 41, `it yields between rows (${out.slices} slices)`);
  for (let i = 3; i < out.rgba.length; i += 4) assert.equal(out.rgba[i], 255);
  // the Citadel's paving in the middle, the sea in the south
  const town = px(out, 20, 20), sea = px(out, 20, 40);
  assert.ok(town[0] > 150 && town[2] > 150, `the town's pale stone: ${town}`);
  assert.ok(sea[2] > sea[0] + 60, `the sea: ${sea}`);
});

test("the map's fingerprint: the same land the same key, another size or bake another", () => {
  const a = mapKey(1024);
  assert.equal(mapKey(1024), a);
  assert.notEqual(mapKey(2048), a);
  assert.match(a, new RegExp(`^${G.LAYOUT}-1024-[0-9a-z]+$`));
  assert.ok(Number.isInteger(BAKE_V));
  assert.ok(Number.isFinite(heightAt(4400, 4400)) && LAKE_LEVEL.size > 0);
});

test("every site kind geo.js lays out is drawn (nodes and plots aside), a new kind generically", () => {
  const kinds = M.siteLists().map((l) => l.kind);
  for (const k of ["villages", "waystones", "beacons", "shrines", "camps", "posts", "merchants"]) assert.ok(kinds.includes(k), `${k} on the map`);
  assert.ok(!kinds.includes("nodes") && !kinds.includes("plots"));
  for (const k of Object.keys(G.SITES)) if (k !== "nodes" && k !== "plots" && G.SITES[k].length) assert.ok(kinds.includes(k) || (k === "camps" && kinds.includes("lairs")), `${k} drawn`);
  const ids = M.siteLists().flatMap((l) => l.list.map((s) => s.id));
  assert.equal(new Set(ids).size, ids.length, "no site drawn twice");
  if (G.LAIRS) for (const id of Object.values(G.LAIRS).filter(Boolean)) assert.ok(M.siteLists().find((l) => l.kind === "lairs").list.some((s) => s.id === id), `lair ${id} drawn as a lair`);
  const s = M.styleOf("obelisks");
  assert.equal(s.icon, "diamond");
  assert.equal(s.label, "Obelisk");
  assert.equal(M.styleOf("obelisks"), s, "the same look every time");
  // every icon draws (and the unknown one falls back), with no throw
  const g = fakeCtx();
  for (const icon of ["village", "waystone", "beacon", "shrine", "camp", "lair", "post", "cart", "bridge", "ruin", "tower", "grave", "quest", "hero", "you", "nope"]) M.paintIcon(g, icon, 10, 10, 8, "#fff", true);
  assert.ok(g.calls.filter(([k]) => k === "fill").length >= 16);
  // the paths geo.js lays (if any) are drawn once: not also among the roads' own lines
  for (const p of M.pathLists()) assert.ok(Array.isArray(p.pts) && p.pts.length > 1);
});

test("the quests' next places: talk, reach, gather, work, light, the tracked one first", () => {
  const you = { x: G.LAND.center[0], z: G.LAND.center[1] };
  const pick = (type) => cat.quests.find((q) => q.steps.some((s) => s.type === type));
  const S = { quests: {}, tracked: null, account: 7, world: emptyWorld() };
  for (const type of ["talk", "reach", "gather", "work", "light"]) {
    const q = pick(type);
    if (!q) continue;
    S.quests[q.key] = { step: q.steps.findIndex((s) => s.type === type), counts: 0, done: false };
  }
  const keys = Object.keys(S.quests);
  S.tracked = keys[keys.length - 1];
  const T = M.questTargets(S, cat, you);
  assert.ok(T.length >= 3, `targets: ${T.map((t) => t.step).join(" | ")}`);
  assert.equal(T[0].key, S.tracked, "the tracked quest first");
  for (const t of T) assert.ok(Number.isFinite(t.x) && Number.isFinite(t.z) && t.x > 0 && t.z > 0 && t.x < 8800 && t.z < 8800, `${t.step} is on the land`);
  // a gather step points at the nearest node of its skill and tier
  const gq = pick("gather"), gs = gq.steps.find((s) => s.type === "gather"), p = M.stepPlace(gs, cat, you);
  const best = G.SITES.nodes.filter((n) => n.skill === gs.skill && (n.tier || 1) >= (gs.tier || 1)).sort((a, b) => Math.hypot(a.x - you.x, a.y - you.z) - Math.hypot(b.x - you.x, b.y - you.z))[0];
  assert.deepEqual([p.x, p.z], [best.x, best.y]);
  // a talk step at its giver's spot
  const tq = pick("talk"), ts = tq.steps.find((s) => s.type === "talk");
  const giver = M.stepPlace(ts, cat, you);
  assert.ok(giver, `the giver ${ts.npc} has a place`);
  // a finished quest has none
  S.quests[tq.key] = { step: tq.steps.length, done: true };
  assert.ok(!M.questTargets(S, cat, you).some((t) => t.key === tq.key));
});

test("the live state: your lit waystones (the server's list), the one you stand at, held beacons, graves", () => {
  const ws = G.SITES.waystones.find((w) => w.region === "whisperwood" && !w.village) ?? G.SITES.waystones[1];
  const now = Date.now(), b = G.SITES.beacons[0];
  const S = { account: 7, me: { waystones: ["citadel-waystone", ws.id] }, quests: {}, world: { ...emptyWorld(), beacons: { [b.id]: { account: 9, name: "Ada", until: now + 3600e3 }, [G.SITES.beacons[1].id]: { account: 9, name: "Old", until: now - 1 } } } };
  const live = M.buildLive({ S, cat, you: { x: ws.x + 1, z: ws.y - 1 }, now, graves: [{ id: "g1", x: 100, y: 200, owner: 7, publicAt: now + 60e3, until: now + 600e3 }] });
  assert.ok(live.lit.has("citadel-waystone") && live.lit.has(ws.id));
  assert.equal(live.atWaystone, ws.id, "standing at a lit waystone");
  assert.equal(live.beacons.size, 1, "an expired hold is no hold");
  assert.equal(live.beacons.get(b.id).name, "Ada");
  assert.equal(live.beacons.get(b.id).color, M.holderColor(9));
  assert.deepEqual([live.graves[0].x, live.graves[0].z, live.graves[0].mine, live.graves[0].open], [100, 200, true, true]);
  // away from it: no waystone under you
  assert.equal(M.buildLive({ S, cat, you: { x: ws.x + 40, z: ws.y } }).atWaystone, null);
  // a dark waystone isn't where you travel from
  const dark = G.SITES.waystones.find((w) => !live.lit.has(w.id));
  assert.equal(M.buildLive({ S, cat, you: { x: dark.x, z: dark.y } }).atWaystone, null);
  assert.equal(M.nearestLit(live, ws.x + 500, ws.y).id, ws.id);
  assert.match(M.wayWords(0, 0, 0, -2000), /^2\.0 km north$/);
  assert.match(M.wayWords(0, 0, 300, 300), /^420 m south-east$/);
  // a held beacon on the map is the very colour its flame burns in the land (art.js holderColor: three's setHSL)
  for (const a of [9, 1, "Ada", 12345]) {
    let h = 2166136261;
    for (const ch of String(a)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    assert.equal(M.holderColor(a).replace(/ /g, ""), new THREE.Color().setHSL(((h >>> 0) % 360) / 360, 0.85, 0.58).getStyle());
  }
});

test("the overlay: every waystone a tap target, the lit ones you can reach now marked to go, beacons by holder", () => {
  const ws = G.SITES.waystones.filter((w) => w.id !== "citadel-waystone").slice(0, 2), now = Date.now();
  const S = { account: 7, me: { waystones: ["citadel-waystone", ...ws.map((w) => w.id)] }, quests: {}, world: { ...emptyWorld(), beacons: { [G.SITES.beacons[0].id]: { account: 9, name: "Ada", until: now + 6e4 } } } };
  const live = M.buildLive({ S, cat, you: { x: ws[0].x, z: ws[0].y, yaw: 1 }, now, others: [{ x: 4400, z: 4400, name: "Bo" }] });
  const S2 = 1024, ppm = S2 / 8800, hits = [], g = fakeCtx();
  M.drawOverlay(g, { toX: (x) => x * ppm, toY: (z) => z * ppm, ppm, S: S2, k: 1.6, span: 8800, t: 0 }, live, { hits });
  const way = hits.filter((h) => h.kind === "waystones");
  assert.equal(way.length, G.SITES.waystones.length);
  assert.deepEqual(way.filter((h) => h.go).map((h) => h.id).sort(), ["citadel-waystone", ws[1].id].sort(), "the others you've lit, from the one you stand at");
  assert.ok(way.find((h) => h.id === ws[0].id).sub.includes("You're here"));
  assert.ok(!way.find((h) => !live.lit.has(h.id)).go, "a dark one isn't a trip");
  const bh = hits.find((h) => h.id === G.SITES.beacons[0].id);
  assert.ok(bh.lit && bh.sub.includes("Ada"));
  assert.ok(hits.some((h) => h.kind === "heroes" && h.title === "Bo"));
  assert.ok(g.calls.some(([k, t]) => k === "fillText" && t === "You"));
  // the minimap's version draws without allocating a hit list
  const g2 = fakeCtx();
  M.drawMini(g2, { S: 320, dpr: 2, ppm: 0.5, x: (x) => (x - ws[0].x) * 0.5 + 160, y: (z) => (z - ws[0].y) * 0.5 + 160 }, live);
  assert.ok(g2.calls.length > 0);
  assert.ok(M.legendOf().length >= 10);
});

test("world.js: lit waystones from the server, the trip from the map, the live state handed to the art", async () => {
  const ws = G.SITES.waystones.find((w) => w.id !== "citadel-waystone");
  const acts = [], toasts = [], P = { x: ws.x, z: ws.y }, tps = [];
  let live = null;
  const sys = {
    ctx: { P, tp: (x, z) => tps.push([x, z]), chatLine() {}, mp: null },
    ui: { toast: (m) => toasts.push(m), say: async () => -1, tag() {} },
    cat,
    S: { account: 7, me: { waystones: ["citadel-waystone"] }, world: emptyWorld(), quests: {}, pack: {} },
    art: { setLive: (src) => (live = src) },
    act: async (name, fields) => { acts.push([name, fields]); return name === "travel" ? { ok: true, to: { id: fields.waystone, x: 4427, y: 4427 } } : { ok: true, waystones: [ws.id] }; },
    on: (ev, fn) => (sys.subs[ev] = fn),
    subs: {},
    fx: () => ({}),
  };
  const W = createWorld(sys);
  assert.equal(typeof live?.live, "function", "the maps' live state is handed to the art");
  assert.deepEqual(W.myWaystones().map((w) => w.id), ["citadel-waystone"]);
  // standing at a dark one: no trip
  assert.equal((await W.travelTo("citadel-waystone")).ok, false);
  assert.ok(toasts.at(-1).includes("lit"));
  // the lighting's answer says it's lit now
  sys.subs.act({ name: "build", r: { ok: true, waystones: [ws.id] } });
  assert.deepEqual(W.myWaystones().map((w) => w.id).sort(), ["citadel-waystone", ws.id].sort());
  assert.equal(live.live().atWaystone, ws.id);
  const r = await W.travelTo("citadel-waystone");
  assert.ok(r.ok);
  assert.deepEqual(acts.at(-1), ["travel", { waystone: "citadel-waystone", from: ws.id }]);
  assert.deepEqual(tps.at(-1), [4428.5, 4428.5]);
  assert.match(W.travelCost(), /\d/);
  assert.equal((await live.travel("nowhere")).ok, false);
});

test("leaving mid-bake: everything waiting settles, the stuck land picture isn't kept, a superseded window's picture is closed", async () => {
  const made = [];
  globalThis.Worker = class { // a worker that answers only when the test says
    constructor() { this.sent = []; this.ended = false; made.push(this); }
    postMessage(m) { this.sent.push(m); }
    terminate() { this.ended = true; }
  };
  try {
    const p = requestLandMap(64);
    assert.equal(requestLandMap(64), p, "one bake a size");
    const w = made.at(-1);
    assert.equal(w.sent[0].kind, "land");
    stopBaking();
    assert.ok(w.ended, "the worker ends");
    assert.equal(await p, null, "the waiting request settles (no picture)");
    const again = requestLandMap(64);
    assert.notEqual(again, p, "the next visit asks afresh");
    const w2 = made.at(-1);
    assert.notEqual(w2, w);
    // a finer window superseded by a later one: its picture is closed when it comes
    const v1 = requestViewMap({ x0: 0, z0: 0, span: 400, size: 8 }), v2 = requestViewMap({ x0: 10, z0: 0, span: 400, size: 8 });
    const [m1, m2] = w2.sent.filter((m) => m.kind === "view");
    let closed = 0;
    const bmp = () => ({ width: 8, height: 8, close: () => closed++ });
    w2.onmessage({ data: { id: m1.id, ok: true, bmp: bmp(), w: 8, h: 8 } });
    w2.onmessage({ data: { id: m2.id, ok: true, bmp: bmp(), w: 8, h: 8 } });
    assert.equal(await v1, null);
    assert.equal(closed, 1, "the superseded one's picture is closed");
    assert.equal((await v2).x0, 10);
    // and a land answer that does come is kept for the session
    const land = w2.sent.find((m) => m.kind === "land");
    w2.onmessage({ data: { id: land.id, ok: true, bmp: bmp(), w: 64, h: 64, key: "k", from: "bake" } });
    assert.equal((await again).w, 64);
    stopBaking();
    assert.equal(requestLandMap(64), again, "a picture that came stays (the same land)");
  } finally {
    stopBaking();
    delete globalThis.Worker;
  }
});
