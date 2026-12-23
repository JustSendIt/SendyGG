// The Sendlands' rooms in 3D (realm/citadel/rooms.js says where each is and what is worked in it; SPEC.md "Rooms").
// A room is a pocket under its own building, built here as you come near its door (one a frame, kept hidden until
// you go in), entered through a short fade: inside, the land's ground and camera hooks give way to the room's own
// colliders (ground-core.js `room`), there's no flight, and a reload puts you back outside its door (world.js
// layout.saveAt). Its stations are played with the Use button (rooms/plays.js) and their moving parts drawn by the
// room's art (rooms/<kind>.js); the server judges each finished one (citadel.mjs `work`), and the daily loops'
// quests move on from that. Open rooms (the Sage's Garden, Barter Row, the Shrine) have no pocket: their stations stand
// in the town.
//
// The stations are how a building is used: a job its sheet put on order (what to bank, a recipe, a dish, an Exchange
// order: realm/citadel/rooms.js JOBS) is done by the server on its last station, a drill teaches a lesson, the trial's
// bell records its time, and a haggle's measure (the play's `quality`) goes with its work. The Use button's words say
// what a station does for the job on order (the land's stationNote).
//
//   const rooms = createRooms({ meta, scene, player, colliders, ground, host, phone })
//   rooms.action()   what the Use button does here (before the land's own): the door, the way out, a station, a play
//   rooms.inside()   the pocket room you're in: its id, or null
//   rooms.update(dt, t), rooms.dispose()
//   rooms.workAt(id) playtests (tools/citadel-*-steps.js): a station's play ends as a player's last good tap would,
//                    where you stand (its reach, its order, your hands checked as the Use button does), its `secs`
//                    waited out, its work sent (a haggle begun on the server first, and tapped dead level): the answer
//
// A play whose spec has `begin` (Barter Row's haggle) is set up on the server first (that act's answer `begun` gives
// its seed), and its `answer()` (the haggle's tap times) goes with its work. A `pass` station (the trial's arches) is
// worked as you go through it, no button. And arriving inside something (an old save where a building now stands), you
// are moved to the nearest free ground.
import * as THREE from "three";
import { ROOMS, STATIONS, haggleTaps, inRoom, roomAt, toWorld } from "/realm/citadel/rooms.js";
import { RoomBatch, outdoorMats, roomLight } from "./room-look.js";
import { furnish, roomShell, shafts } from "./room-shell.js";
import { ART } from "./rooms/index.js";
import { PLAYS } from "./rooms/plays.js";
import { busyWhile } from "../../engine/rejoin.js";
import { finishOf } from "./house-shell.js";
import { TEST_SERVER } from "../../testhooks.js";

/** A tap's hit/miss as a part sees it: 1 on the frame it rose, else held under 0.95 (so a part's `> 0.95` fires once). */
const edge = (play, v, k) => {
  const was = play[k] ?? 0;
  play[k] = v;
  return v > was ? 1 : Math.min(v, 0.94);
};

const NEAR = 70, FAR = 150; // m (on the map): a room is built when its door is this near, dropped past FAR
const DOOR_R = 2.6; // m: "Enter" this near a pocket's door, outside
const MAT_AT = 0.9, LEAVE_R = 1.7; // the way out: a mat this far in from the door, offered this near it
const ARRIVE_AT = 3.2; // m in from the door: where you stand on the way in (past the mat, so E isn't "Leave" at once)
const OUT_AT = 2.8; // m out from the door: where you stand on the way out
const FADE_MS = 200;
const STILL = 0.25; // m/s: under this you're standing still (a breath)
const PASS = STATIONS.filter((s) => s.pass); // (worked as you go through: the trial's arches)
const UNSTICK_AT = [1.5, 4, 8]; // s after the land starts: is the hero inside something? (as the buildings round it come in)

/** A room's own lamps on the land's lights, for whoever stands in it: warm, and a little dimmer than the day. */
function lampLight({ hemi, key }) {
  key.color.set("#ffe6c4"), (key.intensity = 0.8);
  hemi.color.set("#f3e2c6"), hemi.groundColor.set("#6a4a30"), (hemi.intensity = 0.8);
}
// what there is outdoors: not drawn while you're in a room (it has no way to see it)
const OUTDOORS = /^(land|land-ground|land-scenery|citadel|worldState|crossings|trails|Neon_ambient|sites-.*|room:(garden|barter|shrine)|room-outside)$/;

export function createRooms({ meta, scene, player, colliders, ground, host, low = false, sun = null }) {
  const layout = meta.layout;
  const built = new Map(); // room id -> { group, frame, cols, parts: Map(station id -> part), art }
  let inside = null; // the pocket you're in
  let moving = false;
  let play = null; // the station being played: { st, p, part }
  let carrying = null; // what's in your hands: { what, mesh }
  let spare = null; // a plain box to carry where a room's art has no mesh of its own (made once, kept)
  let last = null; // the last station the server took from you: { kind, room, at }
  const workedAt = new Map(); // station id -> when the server last took it from you
  const outV = new THREE.Vector3();
  const sys = () => host.sys;

  /* ---------- the fade ---------- */
  const veil = document.createElement("div");
  veil.style.cssText = `position:fixed;inset:0;background:#07030f;opacity:0;pointer-events:none;transition:opacity ${FADE_MS}ms ease;z-index:60`;
  document.body.append(veil);
  const fade = (on) => new Promise((res) => {
    veil.style.opacity = on ? "1" : "0";
    setTimeout(res, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : FADE_MS + 20);
  });

  /* ---------- the meter: what a play wants, in words and a bar ---------- */
  const meter = document.createElement("div");
  meter.className = "room-meter";
  meter.hidden = true;
  meter.style.cssText = "position:fixed;left:50%;bottom:calc(132px + env(safe-area-inset-bottom));transform:translateX(-50%);min-width:min(320px,86vw);padding:10px 14px;border-radius:14px;background:rgba(20,10,36,.82);color:#fff4dc;font:600 max(var(--text-floor,13px),14px)/1.3 system-ui,sans-serif;text-align:center;z-index:30;pointer-events:none;box-shadow:0 0 0 1px rgba(200,255,46,.35)";
  meter.innerHTML = `<div class="rm-name"></div><div class="rm-bar" style="position:relative;height:12px;margin:8px 0 6px;border-radius:6px;background:rgba(255,255,255,.12);overflow:hidden"><i class="rm-fill" style="position:absolute;inset:0 auto 0 0;width:0;background:#c8ff2e;border-radius:6px"></i><i class="rm-mark" style="position:absolute;top:0;bottom:0;width:0;background:rgba(255,255,255,.6)"></i><i class="rm-ptr" style="position:absolute;top:-2px;bottom:-2px;width:4px;margin-left:-2px;background:#fff;border-radius:2px;display:none"></i></div><div class="rm-label" style="opacity:.85"></div>`;
  document.body.append(meter);
  const M = { name: meter.querySelector(".rm-name"), fill: meter.querySelector(".rm-fill"), mark: meter.querySelector(".rm-mark"), ptr: meter.querySelector(".rm-ptr"), label: meter.querySelector(".rm-label") };
  const shown = new Map(); // what the meter shows now: the DOM is written only when that changes
  const put = (el, key, v) => {
    let o = shown.get(el);
    if (!o) shown.set(el, (o = {}));
    if (o[key] === v) return;
    o[key] = v;
    if (key === "text") el.textContent = v;
    else el.style[key] = v;
  };
  function drawMeter() {
    if (!play) return void (meter.hidden || (meter.hidden = true));
    const m = play.p.meter;
    if (meter.hidden) meter.hidden = false;
    put(M.name, "text", play.st.name);
    const pc = (v) => `${Math.round(v * 1000) / 10}%`;
    if (play.p.kind === "dial") {
      put(M.ptr, "display", "block");
      put(M.ptr, "left", pc(m.pointer));
      put(M.mark, "left", pc(m.mark - m.window));
      put(M.mark, "width", pc(m.window * 2));
      put(M.fill, "width", "0");
      put(M.label, "text", `${m.label} · ${Math.round(m.value * 100)}%`);
    } else {
      put(M.label, "text", m.label ?? "");
      put(M.ptr, "display", "none");
      put(M.mark, "left", "0");
      put(M.mark, "width", play.p.kind === "beat" ? pc(m.pulse) : "0");
      put(M.fill, "width", pc(m.value));
    }
  }

  /* ---------- building a room ---------- */
  const yOf = (room) => (room.open ? ground.groundAt(...room.door) : room.floor);
  function build(room) {
    const art = ART[room.kind] ?? {};
    const light = room.open ? null : roomLight(meta.engine?.renderer, { low, room, floor: finishOf(art.look?.finish).f[0] });
    const mats = light ?? outdoorMats({ low }), b = new RoomBatch(), cols = [], y0 = yOf(room);
    const frame = new THREE.Group();
    frame.position.set(room.door[0], y0, room.door[1]);
    frame.rotation.y = room.ry;
    const k = {
      THREE, b, room, mats, y0, frame, meta, player,
      /** The batch's next puts are relative to (lx, ld) in the room, turned ry more, scaled s, y over its floor. */
      at(lx, ld, ry = 0, s = 1, y = 0) { const [x, z] = toWorld(room, lx, ld); b.at(x, z, room.ry + ry, s, y0 + y); return b; },
      /** A collider: a box centred (lx, ld), w × d, from y0 to y0 + h over the floor (walk: stood on; wall: stops you). */
      solid(lx, ld, w, d, h, from = 0, walk = true, wall = true, ry = 0) {
        const [x, z] = toWorld(room, lx, ld);
        cols.push(colliders.box({ x, z, ry: room.ry + ry, hw: w / 2, hd: d / 2, y0: y0 + from, y1: y0 + from + h, walk, wall, tag: `room:${room.id}` }));
      },
      /** A round post or trunk at (lx, ld). */
      post(lx, ld, r, h) { const [x, z] = toWorld(room, lx, ld); cols.push(colliders.circle({ x, z, r, y0: y0 - 0.5, y1: y0 + h, tag: `room:${room.id}` })); },
      /** A group of meshes built from a batch at the origin (a moving part's pieces), in the room's materials. */
      mesh(fn) { const bb = new RoomBatch(); bb.at(0, 0); fn(bb); const g = new THREE.Group(); bb.flush(g, mats, { shadow: false }); return g; },
      /** Sparks at (lx, y, ld) in the room (meta.fx). */
      sparks(lx, y, ld, color = "#ffb040", n = 10) { const [x, z] = toWorld(room, lx, ld); meta.fx?.sparks?.(x, y0 + y, z, color, n); },
      /** Per-room state the art keeps (several rooms share one art: the posts' cellars, the guilds' workshops). */
      state: {},
      /** A part placed in the room at (lx, ld), turned ry, y over the floor. */
      place(obj, lx, ld, ry = 0, y = 0) { obj.position.set(lx, y, ld); obj.rotation.y = ry; frame.add(obj); return obj; },
    };
    const built3 = room.open ? null : roomShell(k, art.look);
    art.build?.(k);
    // (the keeper is the Universe's NPC, js/meta/social/npcs.js: at its post, room.keeper.at on this floor, walking the
    // room's stations, drawn only while you're in here)
    const group = new THREE.Group();
    group.name = `room:${room.id}`;
    group.add(frame);
    const parts = new Map();
    for (const st of STATIONS.filter((s) => s.room === room.id)) {
      const mk = art.parts?.[st.kind];
      const part = mk ? mk({ ...k, st }) : null;
      if (part?.obj && !part.obj.parent) k.place(part.obj, st.lx, st.ld);
      parts.set(st.id, part);
    }
    if (built3) {
      frame.updateMatrixWorld(true);
      furnish(k, { stations: STATIONS.filter((s) => s.room === room.id), objects: frame.children });
      const at = new THREE.Vector3(), lamps = [...b.lamps]; // (and what glows among its moving parts: the hearth's fire)
      frame.traverse((o) => { if (!o.isMesh || o.isInstancedMesh || o.material !== mats.glow || o.geometry.attributes.position.count < 60) return; o.geometry.computeBoundingSphere(); const S = o.geometry.boundingSphere, R = S.radius * o.matrixWorld.getMaxScaleOnAxis(); if (R < 0.12 || R > 1.6) return; const c = o.geometry.attributes.color; at.copy(S.center).applyMatrix4(o.matrixWorld); lamps.push({ x: at.x, y: at.y + 0.15, z: at.z, c: new THREE.Color(c.getX(0), c.getY(0), c.getZ(0)), power: Math.min(2.2, 0.6 + R * 2.4), own: true }); });
      light.set(lamps, built3.win);
      const sun = new THREE.Mesh(shafts(k, built3, light.dir), mats.shaft);
      (sun.matrixAutoUpdate = false), (sun.renderOrder = 6), (sun.name = "room-shafts"), group.add(sun);
    }
    b.flush(group, mats, { shadow: room.open });
    if (!room.open) for (const m of group.children) m.receiveShadow = false; // (the building over it would shade it all)
    // the open rooms stand in the town: always shown; a pocket only while you're in it
    group.visible = room.open;
    scene.add(group);
    // outside the pocket's door: a glowing step (and whatever the art puts there: a trading post's cellar hatch)
    let outside = null;
    if (!room.open) {
      const ob = new RoomBatch(), [ox, oz] = room.door, oy = ground.groundAt(ox, oz);
      ob.at(ox, oz, room.ry, 1, oy);
      ob.put("glow", "thinring", "#c8ff2e", 0, 0.05, 0, 1.1, 1.1, 2, Math.PI / 2);
      art.outside?.({ ...k, b: ob, y0: oy, at: (lx, ld, ry = 0, s = 1, y = 0) => { const [x, z] = toWorld(room, lx, ld); ob.at(x, z, room.ry + ry, s, oy + y); return ob; } });
      outside = new THREE.Group();
      outside.name = "room-outside";
      ob.flush(outside, outdoorMats({ low }));
      scene.add(outside);
    }
    const R = { group, frame, cols, parts, art, outside, k, light };
    built.set(room.id, R);
    return R;
  }
  function drop(room) {
    const R = built.get(room.id);
    if (!R) return;
    for (const c of R.cols) colliders.remove(c);
    for (const o of [R.group, R.outside]) if (o) {
      o.parent?.remove(o);
      o.traverse((m) => m.isMesh && m.geometry.dispose());
    }
    R.light?.dispose();
    built.delete(room.id);
  }

  /* ---------- in and out ---------- */
  const doorOut = (room) => {
    const [x, z] = toWorld(room, 0, -OUT_AT), n = ground.nearestWalkable(x, z, 8) ?? [x, z];
    return { x: n[0], z: n[1], y: ground.groundAt(n[0], n[1]) + 0.05, yaw: room.ry + Math.PI };
  };
  let out = null, was = null, hidden = [];
  async function enter(room) {
    if (moving || inside) return;
    moving = true;
    out = doorOut(room); // (before the room's ground takes over)
    await fade(true);
    const R = built.get(room.id) ?? build(room);
    R.group.visible = true;
    hidden = scene.children.filter((o) => o.visible && OUTDOORS.test(o.name)), hidden.forEach((o) => (o.visible = false));
    scene.environmentIntensity = 0.35; // (the sky's own reflections stay outside)
    was = { noFly: layout.noFly, ceiling: layout.ceiling, saveAt: layout.saveAt };
    ground.room = { inside: (x, z) => inRoom(room, x, z, 0.3), floor: room.floor };
    layout.noFly = true;
    layout.ceiling = room.floor + room.h - 2.2;
    layout.saveAt = () => outV.set(out.x, out.y, out.z); // (a reload inside comes back at the door)
    const [x, z] = toWorld(room, 0, ARRIVE_AT);
    player.place(x, room.floor + 0.05, z, room.ry);
    meta.cam?.snap?.(player);
    inside = room;
    await fade(false);
    moving = false;
    host.ctx.toast?.(room.name);
  }
  /** The room put away and the land back: on leaving, and when something else carried you out (a faint, a waystone). */
  function shut() {
    const R = built.get(inside.id);
    if (R) R.group.visible = false;
    hidden.forEach((o) => (o.visible = true)), (hidden = []);
    scene.environmentIntensity = sun?.light?.mood?.env ?? 1;
    ground.room = null;
    Object.assign(layout, was);
    dropCarry();
    inside = null;
  }
  async function leave() {
    if (moving || !inside) return;
    moving = true;
    stopPlay();
    await fade(true);
    shut();
    player.place(out.x, out.y, out.z, out.yaw);
    meta.cam?.snap?.(player);
    await fade(false);
    moving = false;
  }

  /* ---------- stations ---------- */
  const near2 = (x, z, r) => (player.pos.x - x) ** 2 + (player.pos.z - z) ** 2 <= r * r;
  const playOf = (st) => built.get(st.room)?.art?.plays?.[st.kind] ?? { type: "pump", n: 4 };
  const afterOk = (st) => !st.after || (last && last.room === st.room && st.after.split("|").includes(last.kind) && performance.now() - last.at < 115_000);
  const stationName = (kind) => (STATIONS.find((s) => s.kind === kind)?.name ?? "the step before").replace(/^The /, "the ");
  let beginning = false; // (a play being set up on the server: its `begin` act)
  let passing = false; // (an arch's work on its way)
  async function startPlay(st) {
    const spec = playOf(st);
    if (spec.needs && carrying?.what !== spec.needs) return void host.ctx.toast?.(spec.needsWords ?? `Your hands are empty: ${stationName(st.after?.split("|")[0])} first`);
    if (spec.type === "tap") return finish(st, spec);
    let seed = (st.x * 0.13 + performance.now() * 0.0001) % 1;
    if (spec.begin) { // (the server sets it up and keeps its time: its seed)
      if (beginning) return;
      beginning = true;
      const r = await sys().act(spec.begin, { station: st.id }).finally(() => (beginning = false));
      if (!r || r.ok === false || !r.begun || play || !near2(st.x, st.y, st.r + 1.2)) return;
      seed = r.begun.seed;
    }
    const make = spec.make ?? PLAYS[spec.type]; // (a room's own kind of play: `make(spec, k)`, shaped as rooms/plays.js's)
    play = { st, spec, p: make({ ...spec, seed }, built.get(st.room)?.k), part: built.get(st.room)?.parts.get(st.id) ?? null, from: player.pos.clone() };
    play.a = { active: true, hit: 0, miss: 0, value: 0, p: play.p }; // (what its part's anim reads, each frame)
  }
  const free = busyWhile(() => Boolean(play || beginning)); // (nothing reloads the page under a step)
  function stopPlay() {
    if (!play) return;
    play.part?.anim?.({ active: false, hit: 0, value: 0, p: null }, 0);
    play = null;
    drawMeter();
  }
  async function finish(st, spec, answer = play?.st === st ? play.p.answer?.() : undefined) { // (a play's own for the server: a haggle's taps)
    const part = built.get(st.room)?.parts.get(st.id);
    stopPlay();
    // (the server takes a station once in `secs`: a brisk play waits that out rather than lose its work)
    const wait = (workedAt.get(st.id) ?? -Infinity) + st.secs * 1000 + 250 - performance.now();
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
    const r = await sys().act("work", { station: st.id, ...answer });
    if (!r || r.ok === false) return r;
    workedAt.set(st.id, performance.now());
    last = { kind: st.kind, room: st.room, at: performance.now() };
    meta.fx?.sparks?.(st.x, yOfStation(st) + 1.4, st.y, "#c8ff2e", 14);
    part?.done?.();
    if (spec.carry) takeCarry(spec.carry, part);
    if (spec.needs) dropCarry();
    return r;
  }
  const yOfStation = (st) => { const R = built.get(st.room); return R ? R.k.y0 : player.pos.y; };

  /* ---------- carrying: a box from the counter, a lot to the buyers, a dish to the table ---------- */
  function takeCarry(what, part) {
    dropCarry();
    const mesh = part?.carryMesh?.() ?? (spare ??= new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.4), new THREE.MeshStandardMaterial({ color: "#8d6239", roughness: 0.6 })));
    scene.add(mesh);
    carrying = { what, mesh };
  }
  function dropCarry() {
    if (!carrying) return;
    carrying.mesh.parent?.remove(carrying.mesh);
    carrying = null;
  }

  /* ---------- the Use button ---------- */
  function action() {
    if (moving) return { text: "…", btn: "…", run: () => {} };
    if (play) return { text: `Press E: ${play.p.prompt}`, btn: "👐 Work", run: () => play?.p.tap() };
    const p = player.pos;
    if (inside) {
      const [mx, mz] = toWorld(inside, 0, MAT_AT);
      for (const st of STATIONS) if (st.room === inside.id && !st.pass && near2(st.x, st.y, st.r)) return stationAction(st);
      if (near2(mx, mz, LEAVE_R)) return { text: `Press E to leave ${inside.name}`, btn: "🚪 Leave", run: () => leave() };
      return null;
    }
    if (player.flying) return null;
    for (const st of STATIONS) if (built.get(st.room)?.k.room.open && near2(st.x, st.y, st.r)) return stationAction(st);
    for (const room of ROOMS) if (!room.open && near2(room.door[0], room.door[1], DOOR_R) && Math.abs(p.y - ground.groundAt(...room.door)) < 3) return { text: `Press E to enter ${room.name}`, btn: "🚪 Enter", run: () => enter(room) };
    return null;
  }
  function stationAction(st) {
    if (!afterOk(st)) return { text: `${st.name}: ${stationName(st.after.split("|")[0])} first`, btn: "⏳", run: () => host.ctx.toast?.(`${stationName(st.after.split("|")[0])} first`) };
    const spec = playOf(st);
    if (spec.needs && carrying?.what !== spec.needs) return { text: `${st.name}: your hands are empty`, btn: "👐", run: () => startPlay(st) };
    const note = sys().stationNote?.(st); // (the job on order, a lesson, or where to order: realm/citadel/index.js)
    return { text: `Press E to ${st.verb[0].toLowerCase()}${st.verb.slice(1)}${note ? ` · ${note}` : ""}`, btn: "👐 Work", run: () => startPlay(st) };
  }

  /* ---------- arriving inside something: an old save where a building now stands (the land's villages were laid out
     anew): to the nearest free ground ---------- */
  const probe = new THREE.Vector3();
  /** How far the colliders push a hero's body standing at (x, z) on ground y: 0 if it's clear of every wall. */
  const pushedBy = (x, z, y) => (probe.set(x, y, z), colliders.push(probe, 0.4, y + 0.05, y + 1.7) ? Math.hypot(probe.x - x, probe.z - z) : 0);
  let alive = 0, looked = 0;
  function unstick() {
    const p = player.pos;
    if (inside || moving || player.flying || pushedBy(p.x, p.z, p.y) < 0.6) return; // (against a wall is fine: in one isn't)
    for (let r = 1.5; r <= 30; r += 1.5) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (!ground.walkable(x, z)) continue;
      const y = ground.groundAt(x, z);
      if (pushedBy(x, z, y) > 0) continue;
      player.place(x, y + 0.05, z, player.yaw);
      meta.cam?.snap?.(player);
      host.presence?.flush?.();
      return;
    }
  }

  /* ---------- each frame ---------- */
  let buildAt = 0;
  const v = new THREE.Vector3();
  function update(dt, t) {
    const p = player.pos;
    alive += dt;
    if (looked < UNSTICK_AT.length && alive >= UNSTICK_AT[looked]) (looked++, unstick());
    // the trial's arches: taken as you go through, in their order
    if (inside && !moving && !inRoom(inside, p.x, p.z, 3)) stopPlay(), shut();
    if (inside) for (const st of PASS) if (!passing && st.room === inside.id && near2(st.x, st.y, st.r) && afterOk(st)) (passing = true), finish(st, { type: "tap" }).finally(() => (passing = false));
    // build the nearest unbuilt room in reach (one a frame), drop the far ones
    if (t - buildAt > 0.1) {
      buildAt = t;
      let best = null, bd = NEAR * NEAR;
      for (const room of ROOMS) {
        const d2 = (room.door[0] - p.x) ** 2 + (room.door[1] - p.z) ** 2;
        if (built.has(room.id)) { if (d2 > FAR * FAR && inside?.id !== room.id) drop(room); continue; }
        if (d2 < bd) (bd = d2), (best = room);
      }
      if (best) build(best);
    }
    // a play: taps come through action(); walking off ends it (a breath needs you still)
    if (play) {
      const speed = Math.hypot(player.vel?.x ?? 0, player.vel?.z ?? 0), still = speed < STILL;
      const st = play.st;
      if (!near2(st.x, st.y, st.r + 1.2)) stopPlay();
      else {
        const res = play.p.update(dt, still);
        // a tap's hit/miss reach the part as 1 on exactly one frame (a part's `> 0.95` fires once at any frame rate)
        const A = play.a;
        A.hit = edge(play, play.p.hit, "hit0");
        A.miss = edge(play, play.p.miss ?? 0, "miss0");
        A.value = play.p.meter.value;
        play.part?.anim?.(A, dt, t);
        if (res === "done") finish(st, play.spec);
      }
    }
    drawMeter();
    // the room's own life (fire, water, lights) while you can see it
    for (const R of built.values()) if (R.group.visible) R.art.update?.(dt, t, R.k);
    if (carrying) {
      const yaw = player.yaw;
      v.set(p.x + Math.sin(yaw) * 0.55, p.y + 1.05, p.z + Math.cos(yaw) * 0.55);
      carrying.mesh.position.copy(v);
      carrying.mesh.rotation.y = yaw;
    }
  }

  return {
    action,
    inside: () => inside?.id ?? null,
    /** In a room, its lamps light the scene (world.js, once the sky has set its lights for the frame). */
    light: (lights) => { if (inside) built.get(inside.id)?.light?.update(performance.now() / 1000, (sun ?? lights).key), lampLight(sun ?? lights); },
    /** The pocket room someone at (x, y, z) is in (under its building, below its ceiling), or null: the surface. */
    layerOf(x, y, z) {
      const r = roomAt(x, z);
      return r && y < r.floor + r.h ? r.id : null;
    },
    update,
    /** The play running now (tests): { station, kind, meter }, or null. */
    playing: () => (play ? { station: play.st.id, kind: play.p.kind, meter: { ...play.p.meter } } : null),
    carrying: () => carrying?.what ?? null,
    /** The rooms built now (tests): their ids. */
    built: () => [...built.keys()],
    enter: (id) => enter(ROOMS.find((r) => r.id === id)),
    leave,
    /** Esc: a play stops (true), else nothing here. */
    escape: () => (play ? (stopPlay(), true) : false),
    /** Playtests: station `id`'s play finished where you stand, as its last good tap would (see the top). */
    async workAt(id) {
      if (!TEST_SERVER) return { ok: false, error: "tests only" };
      const st = STATIONS.find((s) => s.id === id);
      if (!st) return { ok: false, error: `no station ${id}` };
      if (!near2(st.x, st.y, st.r)) return { ok: false, error: `stand at ${st.name} first` };
      if (!afterOk(st)) return { ok: false, error: `${stationName(st.after.split("|")[0])} first` };
      const spec = playOf(st);
      if (spec.needs && carrying?.what !== spec.needs) return { ok: false, error: "your hands are empty" };
      stopPlay();
      let answer;
      if (spec.begin) { // (begun on the server, then tapped dead level at the replay's own moments)
        const b = await sys().act(spec.begin, { station: st.id });
        if (!b || b.ok === false || !b.begun) return b ?? null;
        const taps = haggleTaps(b.begun.seed);
        await new Promise((ok) => setTimeout(ok, taps[taps.length - 1] * 1000 + 150));
        answer = { taps };
      }
      return (await finish(st, spec, answer)) ?? null;
    },
    /** Playtests: when the server last took station `id` from you (performance.now() ms), or 0. */
    worked: (id) => workedAt.get(id) ?? 0,
    dispose() {
      free();
      if (inside) { ground.room = null; Object.assign(layout, was); }
      for (const room of ROOMS) drop(room);
      dropCarry();
      spare?.geometry.dispose();
      spare = null;
      veil.remove();
      meter.remove();
    },
  };
}
