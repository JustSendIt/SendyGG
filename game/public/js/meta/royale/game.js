// Send Royale's page side (installed by install.js on /royale): the socket (game/meta/royale.mjs), the lobby and the
// party, and a match: the drop (drop.js), everyone else (the Universe's own entities: their Sendlings near, stand-ins
// far), the loot (loot3d.js), your guns and everyone's shots (guns3d.js, gunsound.js), the zone's crystal wall, and the
// HUD (hud.js). The server decides every hit, every pick-up and every death; the page moves you, aims, and shows.
//
// A match's island is its own: when the lobby starts one on another island than this page's, the page goes there
// (/royale?seed=…&match=…) and comes back into its seat with the seat's token (kept in this tab: sessionStorage).
import { SEE, lightChip } from "../../vr/see.js";
import * as THREE from "three";
import { createRoyaleNet } from "./net.js";
import { createDrop } from "./drop.js";
import { createDropSight } from "./sight.js";
import { createRides } from "./rides.js";
import { createLeanOut } from "./leanout.js";
import { LEAN } from "./lean.js";
import { createGuns3d } from "./guns3d.js";
import { createHandPlay } from "./handplay.js";
import { createGunSounds } from "./gunsound.js";
import { createFeel } from "./feel.js";
import { aimFrom, coneOf, cool, heatAfter, seedOf, spreadDir } from "./aim.js";
import { createTrigger } from "./trigger.js";
import { ITEM_KEYS, bestFor, nextFor, quick, usable, whyNot } from "./heal.js";
import { createLoot3d, itemName } from "./loot3d.js";
import { createRoyaleHud, mmss } from "./hud.js";
import { GUNS, ITEMS, shotGap, spotLoot } from "./arsenal.js";
import { DROP, ROYALE, VEHICLE, ZONE, matchPlan, rocketAt, zoneAt } from "./rules.js";
import { createZoneWall } from "./zonewall.js";
import { createWrecks } from "./wrecks.js";
import { haptic } from "./haptics.js";
import { worldOf } from "./trace.js";
import { animOf } from "../social/link.js";
import { takes } from "../bindings.js";
import { createJetpack } from "./jetpack.js";
import { hash01 } from "../layout.js";
import { wrapOfLook } from "../wrap.js";
import { playing } from "../../engine/rejoin.js";
import { cupHere } from "../../party/cuppass.js";

const SEAT_KEY = "royale.seat";
const STATES = [null, "rocket", "fall", "glide", "ground", "dead"];
const EYE = 1.5, SEND_HZ = 15;
const TINTS = ["#9ee81f", "#7fd4ff", "#ffd27a", "#ff9a6a", "#c9a3ff", "#7ee0c0", "#f4f1ea", "#ffb3e6", "#a8c8ff", "#e2b65a"];

export function createRoyaleGame({ meta, hud, layer, map, seed }) {
  const { scene, player, camera } = meta;
  const H = createRoyaleHud({ layer, hud, map });
  const snd = createGunSounds();
  const g3 = createGuns3d({ meta, scene });
  const slim = lightChip() || (meta.engine?.tier ?? 3) < 2; // (a phone, or Low and Medium: fewer pieces to the ship, the wing and the chests)
  const loot = createLoot3d({ scene, map, guns3d: g3, low: slim });
  const W = worldOf(map);
  const feel = createFeel({ meta, scene, snd });
  const plan = matchPlan(seed, map);
  const drop = createDrop({ meta, scene, map, plan, low: slim }), sight = createDropSight({ scene, map, plan, root: H.root });
  // the island's rides (rides.js): the server says who's on what; you shoot from any of them
  const coarse = matchMedia("(pointer: coarse)"); // (a touch screen: its own words for the keys)
  // out of a car's window to shoot (leanout.js); its inside is the Circuit's own (cockpit.js), fetched the first time you drive in first person
  const lean = createLeanOut({ meta, W, low: slim, cockpit: () => import("../circuit/cockpit.js") });
  const rides = createRides({ meta, map, lean, send: (m) => net.send(m), me: () => S.pid, can: () => S.phase !== "match" || Boolean(S.me?.alive), ui: { wreck: (m, mine) => onFire(m, mine), gone: (id) => wrecks.out(id), flash: (text) => brief(`${[...String(text)][0]} ${SEE.on ? "the stick you walk with drives · point and pull the trigger to shoot · E gets off" : coarse.matches ? "the stick drives · 🔫 shoots · E gets off" : "W go · S brake · A/D steer · aim and click to shoot · E gets off"}`, 5000) } }); // (each ride's own long key list is the Universe's: here, one short line)

  const wrecks = createWrecks({ meta, scene, map, H, low: slim }); // (the vehicles that broke down: wrecks.js)
  /** A vehicle just caught fire: yours, one you broke, or somebody's. */
  function onFire(m, mine) {
    wrecks.light(m.id, { x: m.p[0], y: m.p[1], z: m.p[2], yaw: m.r ?? 0, kind: rides.kindOf(m.id) }, m.b, mine);
    if (mine) snd.impact(null, "metal"), haptic("land", 2), clearTimeout(briefT), H.hint(null); // (its warning says the rest: wrecks.js)
    else if (m.k && m.k === S.pid) feel.hit(false, true), brief(`🔥 You broke it!<small>It blows in ${VEHICLE.fuse} s</small>`, 3000);
  }
  const wall = createZoneWall(scene); // (the zone's: zonewall.js)

  /** Would a step to (x, z) put you into a wall you're not in now? */
  const shut = (x, z) => { const p = meta.player.pos; return Boolean(map.solidAt(x, p.y + 1, z)) && !map.solidAt(p.x, p.y + 1, p.z); };

  // ---- the state ----
  const S = {
    phase: "lobby", // lobby | match | over
    queued: false, people: 0, at: 0, busy: false, party: null, you: 0, name: "", status: "",
    pid: null, team: null, roster: new Map(), clock: 0, clockAt: 0, left: 0,
    me: { hp: 100, sh: 0, st: "rocket", slots: [null, null, null, null, null], cur: 0, ammo: {}, items: {}, jet: null, using: null, reload: 0, kills: 0, alive: true, out: 0 },
    mags: [0, 0, 0, 0, 0], nextShot: 0, burstLeft: 0, trigger: false, ads: false, mapOpen: false, sentAt: 0, burned: 0, results: null, xp: 0,
  };
  let joinedFrom = null;
  const seatNow = () => { try { return JSON.parse(sessionStorage.getItem(SEAT_KEY) ?? "null"); } catch { return null; } };
  const tm = () => S.clock + (performance.now() - S.clockAt) / 1000;

  // ---- the socket ----
  const net = createRoyaleNet({ onMsg, onState: (st, why) => (st === "open" ? hello() : why && ((S.status = why), lobbyView())) });
  function hello() {
    const q = new URLSearchParams(location.search), seat = seatNow(), want = q.get("match"), code = cupHere()?.party ?? q.get("party");
    // a party's code from another page (not a match's): straight into it, once, over any old seat; else back to its match
    if (code && !want && !joinedFrom) (joinedFrom = code), sessionStorage.removeItem(SEAT_KEY), net.send({ t: "join", code });
    else if (seat && (!want || want === seat.id)) net.send({ t: "back", token: seat.token });
  }
  function lobbyView() {
    H.lobby({ show: S.phase === "lobby", queued: S.queued, party: S.party ? { ...S.party, you: S.you } : null, status: S.status });
  }
  function onMsg(m) {
    switch (m.t) {
      case "hello":
        // (a new socket: the server dropped the old one's queue spot and party, so the page does too)
        S.queued = false;
        S.party = null;
        S.lobbyAt = 0;
        S.you = m.you;
        S.name = m.name;
        S.status = m.guest ? "Playing as a guest: sign in to earn XP." : "";
        return lobbyView();
      case "say": S.status = m.text; return lobbyView();
      case "party": S.party = m.code ? m : null; return lobbyView();
      case "lobby":
        S.queued = Boolean(m.mode);
        if (m.mode) S.status = m.busy ? "Every match is full: you're next." : `${m.people} here · starts in ${Math.max(0, Math.ceil((m.at - m.now) / 1000))} s`;
        else S.status = "";
        if (m.mode) S.lobbyAt = performance.now() + (m.at - m.now), (S.lobbyN = m.people), (S.busy = m.busy);
        return lobbyView();
      case "start": {
        sessionStorage.setItem(SEAT_KEY, JSON.stringify({ id: m.id, token: m.token, pid: m.pid, seed: m.seed, ...(m.arena ? { arena: true, map: m.map } : {}) }));
        if (m.arena) return void location.assign(`/arenas?map=${encodeURIComponent(m.map)}&match=${m.id}`); // (an arena match: its map's page)
        if (m.seed !== seed) return void location.assign(`/royale?seed=${m.seed}&match=${m.id}`); // (another island: go there)
        return;
      }
      case "match": return begin(m);
      case "closed":
        if (!m.id || seatNow()?.id === m.id) sessionStorage.removeItem(SEAT_KEY); // (its match is over, or gone)
        if (m.final && !S.results) {
          // (its match ended while this page was away: how it went, then Play again)
          const r = m.final;
          S.xp = m.xp ?? 0;
          S.results = { place: r.place, wait: 0, of: ROYALE.players, kills: r.kills, dmg: Math.round(r.dmg ?? 0), by: null, how: r.by ? null : r.how ?? null, xp: S.xp };
          S.phase = "over";
          H.match(false);
          lobbyView();
          return void H.results(S.results);
        }
        if (S.phase === "match" || (S.phase === "over" && !S.results)) toLobby(); // (with a results card up, its Play again goes back)
        return;
      case "xp": S.xp += m.xp; if (S.results) H.results({ ...S.results, xp: S.xp }); return;
      case "b": for (const x of m.m) onMsg(x); return;
    }
    // (out of it: the world keeps moving, and the team's place still arrives)
    if (S.phase !== "match" && S.phase !== "over") return;
    matchMsg(m);
  }

  // ---- a match ----
  function begin(m) {
    if (m.arena) return void location.assign(`/arenas?map=${encodeURIComponent(m.map)}&match=${m.id}`); // (back to an arena match: its page)
    if (m.seed !== seed) return void location.assign(`/royale?seed=${m.seed}&match=${m.id}`); // (its island isn't this one)
    S.phase = "match";
    S.pid = m.you;
    S.team = m.team;
    S.clock = m.clock;
    S.clockAt = performance.now();
    // (the same match again after a reconnect keeps its results card)
    if (S.matchId !== m.id) (S.results = null), (S.xp = 0);
    S.matchId = m.id;
    H.results(S.results);
    rides.sync(m.rides); // (who rides what, where the rest are parked)
    for (const r of S.roster.values()) meta.entities.remove(r.eid);
    S.roster.clear();
    for (const [pid, name, bot, team, look] of m.roster) S.roster.set(pid, { pid, name, bot: Boolean(bot), team, look, eid: `ry:${pid}`, e: null, p: new THREE.Vector3(), v: new THREE.Vector3(), st: "rocket", gun: 0, seen: 0 });
    // each one's Vehicle wrap (wrap.js), for their guns and the ride under them
    for (const r of S.roster.values()) if (r.look && r.pid !== S.pid) wrapOfLook(r.look).then((w) => (r.wrap = w ?? null), () => (r.wrap = null));
    // the floor as the seed laid it, less what's gone, plus what was dropped since
    const taken = new Set(m.taken ?? []);
    loot.set([...map.loot.map((s, i) => ({ id: s.id, x: s.x, y: s.y, z: s.z, items: spotLoot(seed, i) })).filter((d) => !taken.has(d.id)), ...(m.dropped ?? [])], m.opened ?? []);
    const R = rocketAt(plan, m.clock);
    if (R.f < plan.rocket.jumpTo) drop.board();
    H.lobby({ show: false });
    H.match(true);
    S.mags = [0, 0, 0, 0, 0];
  }
  function toLobby() {
    rides.getOff();
    wrecks.clear();
    S.phase = "lobby";
    S.queued = false;
    S.pid = null;
    S.matchId = null;
    // (off the rocket, out of the scope, the zone off the minimap)
    if (drop.state !== "ground") drop.serverSays("ground");
    trig.reset();
    S.burstLeft = 0;
    S.healing = null;
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    H.mini({ zone: null });
    for (const r of S.roster.values()) meta.entities.remove(r.eid);
    S.roster.clear();
    H.match(false);
    H.results(null);
    S.results = null;
    S.xp = 0;
    H.hint(null);
    lootPrompt(null);
    sessionStorage.removeItem(SEAT_KEY);
    lobbyView();
  }
  /** A word on the HUD for a moment (2 s, or `ms`). */
  let briefT = 0;
  function brief(text, ms = 2000) {
    H.hint(text);
    clearTimeout(briefT);
    briefT = setTimeout(() => H.hint(null), ms);
  }
  const nameOf = (pid) => (pid === S.pid ? "You" : S.roster.get(pid)?.name ?? "Someone");
  function matchMsg(m) {
    switch (m.t) {
      case "s": return snapshot(m);
      case "veh": return rides.veh(m);
      case "snap": if (!drop.snapTo(m.p)) player.place(m.p[0], m.p[1], m.p[2], player.yaw, true); return; // (true: in the air, it stays there)
      case "jumped": if (m.pid === S.pid) drop.serverSays("fall"); return;
      case "drop": return loot.drop(m);
      case "gone": return loot.gone(m.id);
      case "opened": loot.opened(m.i); snd.open(map.chests[m.i] ? { ...map.chests[m.i], d: dist(map.chests[m.i]) } : null); return;
      case "shot": return otherShot(m);
      case "spark": g3.spark({ x: m.p[0], y: m.p[1], z: m.p[2] }, m.w); return;
      case "boom": {
        const at = { x: m.p[0], y: m.p[1], z: m.p[2] }, d = dist(at);
        m.g === "vehicle" ? wrecks.blast({ ...at }) : (g3.boom({ ...at }, m.r), feel.boom(d)), snd.boom({ ...at, d });
        return;
      }
      case "hit": H.hit(m.head); m.v ? snd.impact(null, "metal") : snd.hit(m.head, m.sh); feel.hit(m.head); return; // (v: their vehicle took it)
      case "hurt": {
        if (m.v) snd.impact(null, "metal"), haptic("metal", 1.5); // (your vehicle's shield took it, or some of it)
        if (m.n > 0) snd.hurt(), feel.hurt(m.n);
        if (m.from) {
          const a = Math.atan2(m.from[0] - player.pos.x, m.from[2] - player.pos.z), cy = meta.cam.yaw ?? player.yaw;
          H.hurt(-(a - cy - Math.PI));
        } else H.hurt(null);
        return;
      }
      case "kill": {
        const mine = m.by === S.pid || m.pid === S.pid;
        if (m.by === S.pid && m.pid !== S.pid) feel.hit(m.head, true);
        H.feed(`${m.by ? `<b class="${m.by === S.pid ? "me" : ""}">${esc(nameOf(m.by))}</b> ${m.how === "vehicle" ? "blew up" : m.head ? "headshot" : "took out"} ` : ""}<b class="${m.pid === S.pid ? "me" : ""}">${esc(nameOf(m.pid))}</b>${m.by ? "" : m.how === "zone" ? " (the zone)" : m.how === "vehicle" ? " (a burning vehicle)" : m.how === "left" ? " left" : ""} · ${m.left} left`);
        const r = S.roster.get(m.pid);
        if (r) (r.st = "dead"), meta.entities.remove(r.eid), (r.e = null);
        void mine;
        return;
      }
      case "out": S.results = { place: m.place, wait: m.wait, of: S.roster.size, kills: m.kills, dmg: Math.round(m.dmg), by: m.by ? nameOf(m.by) : null, how: m.by ? null : m.how ?? null, xp: S.xp }; H.results(S.results); S.phase = "over"; Object.assign(S.me, { alive: false, hp: 0, sh: 0 }); drop.serverSays("ground"); return;
      // (the final place: yours, or your team's once it's decided)
      case "you": S.results = { ...(S.results ?? {}), place: m.place, wait: 0, of: S.roster.size, kills: m.kills, dmg: m.dmg, xp: S.xp }; H.results(S.results); S.phase = "over"; SEE.feel?.(m.place === 1 || m.won ? "win" : "lose"); return;
      case "end": return;
    }
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const dist = (p) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
  function snapshot(m) {
    S.clock = m.c;
    S.clockAt = performance.now();
    S.left = m.n;
    const now = performance.now();
    for (const [pid, x, y, z, yaw, st, spd, gun, anim, teamHp, pack, outYaw, outPitch] of m.p) {
      if (pid === S.pid) continue;
      const r = S.roster.get(pid);
      if (!r) continue;
      const state = STATES[st] ?? "ground";
      const dt = Math.max(0.03, (now - (r.seen || now - 66)) / 1000);
      r.v.set((x - r.p.x) / dt, (y - r.p.y) / dt, (z - r.p.z) / dt);
      r.p.set(x, y, z);
      r.seen = now;
      r.st = state;
      r.gun = gun;
      r.teamHp = teamHp;
      r.jet = pack === 1;
      r.anim = anim;
      if (state === "rocket" || state === "dead") { if (r.e) meta.entities.remove(r.eid), (r.e = null); continue; }
      if (!r.e) {
        const c = TINTS[Math.floor(hash01(pid, seed) * TINTS.length) % TINTS.length];
        r.e = meta.entities.add(r.eid, { kind: "player", p: [x, y, z], ry: yaw, colors: { primary: c, secondary: "#14170f", accent: "#14170f" } });
        r.e.setName(r.name, r.team === S.team ? "Your team" : "");
      }
      r.e.aimOut = outYaw === undefined ? null : [outYaw, outPitch]; // (out of a car's window, aiming there: entities.js)
      r.e.push([x, y, z], yaw, state === "fall" ? 4 : state === "glide" ? 7 : anim);
    }
    if (m.me) {
      const me = m.me, was = S.me.using, had = S.me.items;
      Object.assign(S.me, me, { jet: jet.told(me.jet) });
      rides.hurt(me.vs);
      healStep(was, had);
      me.slots.forEach((s, i) => (S.mags[i] = s ? s.mag : 0));
      drop.serverSays(me.st, me.p);
      if (!me.alive && S.phase === "match") (S.phase = "over"), rides.getOff();
    }
  }
  function otherShot(m) {
    if (m.pid === S.pid) return;
    const who = S.roster.get(m.pid);
    if (who) who.shotAt = performance.now() / 1000;
    const o = { x: m.o[0], y: m.o[1], z: m.o[2] }, aim = { x: m.d[0], y: m.d[1], z: m.d[2] };
    const d = Number.isInteger(m.n) && m.c > 0 ? spreadDir(aim, m.c, seedOf(m.pid, m.n), 0) : aim; // (where it went: aim.js)
    const G = GUNS[m.g], hit = W.ray(o, d, 400), far = Math.min(400, hit.t);
    const end = { x: o.x + d.x * far, y: o.y + d.y * far, z: o.z + d.z * far };
    const dd = dist(o);
    if (dd < 450) g3.tracer(o, end), g3.flash(o, d);
    snd.shot(G?.cal ?? "9mm", { ...o, d: dd }, false, { indoor: underRoof(o) });
    feel.nearMiss(o, d, far);
  }
  /** A roof over the spot (a building's): a shot there echoes like a room. */
  const underRoof = (p) => W.ray({ x: p.x, y: p.y + 0.3, z: p.z }, { x: 0, y: 1, z: 0 }, 14).what === "wall";

  // ---- your shooting ----
  const aimPt = new THREE.Vector3(), eye = new THREE.Vector3(), muz = new THREE.Vector3();
  function tryFire(now) {
    const me = S.me, s = me.slots[me.cur];
    if (!s || S.phase !== "match" || drop.state !== "ground" || me.using || me.reload > 0 || !meta.cam.aiming) return;
    const G = GUNS[s.id];
    if (now < S.nextShot) return;
    if (S.mags[me.cur] <= 0) { snd.click(); feel.empty(); S.nextShot = now + 0.25; S.trigger = false; S.burstLeft = 0; hands.empty(now) || reload(); return; }
    if (!hands.ready) { if (S.trigger) snd.click(), feel.empty(); S.trigger = false; S.burstLeft = 0; return; } // (in VR: its magazine is in your other hand)
    if (lean.on && !lean.ready) return void (S.trigger || S.burstLeft > 0 ? lean.call(now) : 0, lean.shut && now - (S.shutAt ?? -9) > 4 && ((S.shutAt = now), brief("Too close to the wall to lean out"))); // (out of the window first: shot as soon as you are)
    // from your eyes toward what the crosshair is on (the camera's ray, met with the island)
    // (the camera's ray, met with the world from level with your eyes: over the shoulder, a wall or a bush between the
    // camera and you is never what you're aiming at)
    const a = meta.cam.aim();
    lean.on ? eye.copy(lean.eye) : eye.set(player.pos.x, player.pos.y + EYE, player.pos.z);
    const t0 = aimFrom(a.origin, a.dir, eye), o0 = { x: a.origin.x + a.dir.x * t0, y: a.origin.y + a.dir.y * t0, z: a.origin.z + a.dir.z * t0 };
    const hit = W.ray(o0, { x: a.dir.x, y: a.dir.y, z: a.dir.z }, 600);
    aimPt.set(o0.x, o0.y, o0.z).addScaledVector(a.dir, Math.max(4, hit.t));
    const line = aimPt.clone().sub(eye).normalize(), aim = lean.on ? lean.clear(line) : line;
    if (!aim) { snd.click(); feel.empty(); S.nextShot = now + 0.25; S.burstLeft = 0; lean.due(now, true); return void brief("Your car's in the way"); }
    lean.due(now, true);
    // the spread (aim.js, the server's own sum): from this shot's number, so the tracer below is the shot that counts
    const n = (S.shotN = Math.max(S.shotN ?? 0, me.sn ?? 0) + 1), cone = coneOf(G, { ads: S.ads, spd: lean.on ? Math.hypot(player.vel.x, player.vel.z) : player.state.speed ?? 0, heat: cool(S.heat ?? 0, now - (S.heatAt ?? -9)) });
    S.heat = heatAfter(S.heat ?? 0, now - (S.heatAt ?? -9), G);
    S.heatAt = now;
    const seed = seedOf(S.pid, n), dirs = Array.from({ length: G.pellets ?? 1 }, (_, k) => spreadDir(aim, cone, seed, k)), dir = new THREE.Vector3(dirs[0].x, dirs[0].y, dirs[0].z);
    net.send({ t: "shot", o: [r2(eye.x), r2(eye.y), r2(eye.z)], d: [r3(aim.x), r3(aim.y), r3(aim.z)], ads: S.ads ? 1 : 0, lag: 120, n, c: Math.round(cone * 1e5) / 1e5 });
    S.mags[me.cur]--;
    S.burstLeft = G.burst > 1 ? (S.burstLeft > 0 ? S.burstLeft - 1 : G.burst - 1) : 0;
    S.nextShot = now + (G.burst > 1 ? (S.burstLeft > 0 ? 0.07 : shotGap(G) * G.burst) : shotGap(G));
    if (!G.auto && !(G.burst > 1 && S.burstLeft > 0)) S.trigger = false;
    // what you see at once: the flash, the tracer, the sound, the kick
    const from = (meta.cam.view === "first" ? g3.muzzle(muz) : lean.on ? g3.muzzleOf(meta.avatar, muz) : null) ?? (meta.cam.view === "first" ? eye : eye.clone().addScaledVector(dir, 0.8));
    const w = W.ray({ x: eye.x, y: eye.y, z: eye.z }, { x: dir.x, y: dir.y, z: dir.z }, 600);
    const end = eye.clone().addScaledVector(dir, Math.min(600, w.t)), going = lean.on ? player.vel : null;
    if (!G.speed) g3.tracer(from, end, going);
    for (let k = 1; k < dirs.length && !G.speed; k++) {
      const q = dirs[k], wk = W.ray({ x: eye.x, y: eye.y, z: eye.z }, q, 80), tk = Math.min(80, wk.t);
      g3.tracer(from, { x: eye.x + q.x * tk, y: eye.y + q.y * tk, z: eye.z + q.z * tk }, going);
    }
    g3.flash(from, dir, going);
    g3.kick(Math.min(1.5, 0.3 + G.recoil * 0.22));
    if (lean.on) lean.kick(Math.min(1.5, 0.3 + G.recoil * 0.22));
    const indoor = underRoof(eye);
    snd.shot(G.cal, null, true, { indoor });
    S.firedAt = now;
    feel.fire(G, s.id, { from, dir, end, hit: w, ads: S.ads, indoor, first: meta.cam.view === "first" });
  }
  const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
  function reload() {
    const s = S.me.slots[S.me.cur];
    if (!s) return;
    const G = GUNS[s.id];
    if (S.mags[S.me.cur] >= G.mag || !(S.me.ammo[G.ammo] > 0)) return;
    hands.skip();
    net.send({ t: "reload" });
    feel.reload(G);
  }
  // your own two hands on it, in VR (handplay.js)
  const hands = createHandPlay({ S, meta, g3, snd, brief: (t, ms) => brief(t, ms), net, reload, live: () => canFight() && !lean.on && !S.me.using });
  function slot(i) {
    if (!S.me.slots[i] || i === S.me.cur) return;
    S.me.cur = i;
    S.burstLeft = 0;
    S.healing = null; // (the server puts what you were using away too)
    net.send({ t: "slot", i });
  }
  /** The next weapon you have, or the one before (a gamepad's Y and LB). */
  function cycle(by) {
    for (let k = 1; k < 5; k++) { const i = (S.me.cur + by * k + 5 * k) % 5; if (S.me.slots[i]) return slot(i); }
  }
  /** Z ("hp"), X ("sh"), or one thing by its own key (its id): used, and on until it can do no more (healStep). The
   *  same press again puts it away; so does shooting. You walk while you use it: the run waits (controls' `calm`). */
  function heal(what) {
    if (rides.on) return void brief("Step off to heal: E");
    const me = S.me, id = ITEMS[what] ? (usable(what, me) ? what : null) : bestFor(what, me), busy = S.healing;
    if (busy && (busy === what || busy === id || (!ITEMS[what] && ITEMS[busy].kind === (what === "hp" ? "heal" : "shield")))) return stopUse();
    if (!id) return void brief(whyNot(what, me));
    if (player.state.nitroT > 0) player.state.nitroT = 0.001; // (nitro is a run)
    S.healFor = ITEMS[what] ? null : what;
    startUse(id);
  }
  function startUse(id) {
    S.healing = id;
    S.healAt = performance.now();
    S.stopAt = 0;
    net.send({ t: "use", id });
  }
  function stopUse() {
    if (!S.healing && !S.me.using) return;
    S.healing = null;
    S.me.using = null;
    S.stopAt = performance.now();
    net.send({ t: "stop" });
  }
  /** After each word from the server: what you're using, whether it's done, and on to the next of the same. */
  function healStep(was, had) {
    const me = S.me, t = performance.now();
    if (me.using && t - (S.stopAt || -9e9) < 400) me.using = null; // (sent before it heard you stop)
    if (me.using) S.healing = me.using.id;
    else if (was && S.healing) {
      const done = was.id === S.healing && (me.items[was.id] ?? 0) < (had[was.id] ?? 0), next = done ? nextFor(S.healFor, was.id, me) : null;
      if (next) startUse(next);
      else S.healing = null;
    }
    for (const kind of ["hp", "sh"]) // (the first of each: which key it's on, once)
      if (!S.told?.[kind] && me.alive && (kind === "hp" ? ["bandage", "medkit"] : ["shieldcell", "shieldjar"]).some((k) => me.items[k] > 0)) {
        (S.told ??= {})[kind] = true;
        const pad = meta.controls?.state?.pad;
        brief(SEE.on ? (kind === "hp" ? "Press your moving stick in to heal" : "Press your looking stick in to shield up") : kind === "hp" ? (coarse.matches ? "Tap ❤️ to heal" : pad ? "D-pad left heals you" : "Z heals you") : coarse.matches ? "Tap 🛡 to shield up" : pad ? "D-pad right shields you" : "X shields you", 4000);
      }
  }
  function interact() {
    if (rides.on) return; // (off it first: E)
    const n = loot.near(player.pos);
    if (!n) return;
    if (n.kind === "chest") net.send({ t: "open", i: n.i });
    else {
      const full = S.me.slots.every(Boolean), gi = n.items.findIndex((it) => it.kind === "gun");
      net.send(full && gi >= 0 && n.items.length === 1 ? { t: "pick", id: n.id, k: gi } : { t: "pick", id: n.id });
      snd.pick();
    }
  }

  // ---- the keys (claimed while you're in a match: bindings.js "royale") and the mouse ----
  // (Z and X heal on foot; riding, they're the ride's own: a roll in the air)
  const ROLL_KEYS = new Set(["KeyZ", "KeyX"]), ITEM_BY_KEY = Object.fromEntries(Object.entries(ITEM_KEYS).map(([id, k]) => [`Digit${k}`, id]));
  const offFoot = meta.controls?.claim?.("royale-foot", takes("royale").filter((c) => ROLL_KEYS.has(c)), () => S.phase === "match" && !rides.on) ?? (() => {});
  const offClaim0 = meta.controls?.claim?.("royale", takes("royale").filter((c) => !ROLL_KEYS.has(c)), () => S.phase === "match") ?? (() => {});
  const offClaim = () => (offClaim0(), offFoot());
  const onKey = (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? "")) return;
    if (S.phase !== "match") return;
    const d = /^Digit([1-5])$/.exec(e.code);
    if (d) return void slot(Number(d[1]) - 1);
    const item = ITEM_BY_KEY[e.code];
    if (item) return void heal(item);
    if (e.code === "KeyR") reload();
    else if (rides.on) return; // (Z/X: the ride's)
    else if (e.code === "KeyZ") heal("hp");
    else if (e.code === "KeyX") heal("sh");
  };
  addEventListener("keydown", onKey);
  // ---- the trigger and the sights, on every device (trigger.js), with ❤️ and 🛡 after its own touch buttons ----
  const TOUCH = coarse;
  const canFight = () => S.phase === "match" && Boolean(S.me?.alive) && drop.state === "ground";
  const trig = createTrigger({
    meta, S, W, layer,
    fight: canFight,
    gun: () => GUNS[S.me.slots[S.me.cur]?.id] ?? null,
    foes: () => targets,
    fire: tryFire,
    press: () => S.me.slots[S.me.cur] && stopUse(), // (shooting puts the bandage away)
    reload,
    cycle,
    pads: { left: () => heal("hp"), right: () => heal("sh") },
    hint: () => !H.mapOpen && !S.me.using && !(S.me.reload > 0), // (their bars stand there)
    extra: [
      { cls: "ry-t ry-t-heal", glyph: "❤️", label: "Heal", tip: "Heal: your best for health (Z)", down: () => heal("hp") },
      { cls: "ry-t ry-t-shield", glyph: "🛡", label: "Shield", tip: "Shield: your best for your shield (X)", down: () => heal("sh") },
    ],
  });
  // what's here (a chest, a drop) is the world's own prompt, as the rides are: E, the touch E, gamepad X; one key for
  // everything you use (interact.js), its words the loot's own ("Open the chest", "Pick up Pump Shotgun")
  let lootKey = null, offLoot = () => {};
  function lootPrompt(n) {
    const key = n ? `${n.kind}:${n.i ?? n.id}:${n.label}` : null;
    if (key === lootKey) return;
    lootKey = key;
    offLoot();
    // (where it lies, weighed like a ride: beside a parked bike, the one you're nearer and facing wins E)
    offLoot = n && meta.interact ? meta.interact.add({ id: `royale:${key}`, at: n.at ?? (() => player.pos), radius: 3.4, priority: 0.3, verb: n.label, label: "", onInteract: () => interact() }) : () => {};
  }
  let inPlay = null;
  /** The page "in a game" while a match is on (support.css: on a phone the help pair steps aside for the stick and the
   *  buttons); written on a change. */
  function inGame() {
    const play = S.phase === "match";
    if (play !== inPlay) (inPlay = play), playing(play);
  }
  inGame();

  // the lobby's buttons
  Object.assign(H.on, {
    play: (mode, opts = {}) => net.send({ t: "queue", mode, ...opts }),
    cancel: () => net.send({ t: "cancel" }),
    party: () => net.send({ t: "party" }),
    join: (code) => net.send({ t: "join", code }),
    unparty: () => net.send({ t: "unparty" }),
    again: (mode, opts = {}) => { net.send({ t: "leave" }); toLobby(); if (mode) net.send({ t: "queue", mode, ...opts }); }, // (straight back in line, the same mode)
    use: (what) => canFight() && heal(what), // ("hp", "sh", or a thing's id)
    slot: (i) => S.phase === "match" && slot(i),
  });
  drop.on({ jump: () => net.send({ t: "jump" }), glide: () => net.send({ t: "glide" }), stow: () => net.send({ t: "stow" }) });
  H.on.drop = () => drop.press();
  lobbyView();

  // ---- every frame ----
  const others = [], aboard = [];
  /** The drop's button and what it says: the hatch's clock, what's under you, the glider. */
  function dropCard(T) {
    if (drop.state === "ground" || S.phase !== "match") return null;
    const R = plan.rocket, can = drop.can, key = meta.controls?.state?.pad ? "Ⓐ " : TOUCH.matches ? "" : "Space: ", at = sight.below ? sight.below.name : map.heightAt(player.pos.x, player.pos.z) > map.SEA_Y ? "Open country" : "Open sea";
    if (drop.state === "rocket") {
      const till = (R.jumpFrom * R.ms) / 1000 - T, left = (R.jumpTo * R.ms) / 1000 - T;
      if (till > 0) return { main: `Hatch opens in ${mmss(Math.ceil(till))}`, sub: "Gold ring: where you can land", can: false };
      return { main: drop.cabin.hopping ? "Go!" : `${key}Drop!`, sub: `${at} below · last call ${mmss(Math.max(0, left))}`, can: can === "jump" };
    }
    const up = Math.max(0, Math.round(drop.up / 10) * 10);
    if (can === "stow") return { main: `${key}Put glider away`, sub: `${up} m up · or steer to the lime ring`, can: true };
    if (can === "open") return { main: `${key}Open the glider`, sub: drop.stowed ? `${up} m up · shut till you open it` : `${up} m up · opens itself at ${DROP.glideAt} m`, can: true };
    return { main: "Landing", sub: at, can: false };
  }
  const jet = createJetpack({ meta, S, H, brief, low: slim });
  let tgtT = 0, targets = [];
  function seenFoes(dt) {
    if ((tgtT -= dt) > 0) return targets;
    tgtT = 0.2;
    targets = [];
    for (const [pid, r] of S.roster) {
      if (pid === S.pid || r.alive === false || !r.e || (S.team != null && r.team === S.team)) continue;
      if (Math.hypot(r.p.x - player.pos.x, r.p.z - player.pos.z) > 160) continue;
      const at = { x: r.p.x, y: r.p.y + 1.1, z: r.p.z, r }; // (r: where they're drawn, for AUTO)
      if (W.clear({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, at)) targets.push(at);
    }
    return targets;
  }
  return {
    /** Before the camera moves: your look (the aim stick, the fire button's drag, the zoom, the assist, the recoil). */
    afterPlayer(dt) {
      if (S.phase !== "match" || !S.me.alive || drop.state !== "ground") return feel.look({ dt });
      const gun = GUNS[S.me.slots[S.me.cur]?.id] ?? null, d = trig.stick?.takeDrag();
      if (d && meta.controls?.state?.orbit) (meta.controls.state.orbit.dx += d.dx), (meta.controls.state.orbit.dy += d.dy);
      const touch = Boolean(meta.controls?.state?.touch), pad = (navigator.getGamepads?.() ?? []).some((x) => x?.connected);
      feel.look({ dt, ads: S.ads, zoom: camera.zoom, gun, stick: trig.stick?.vec, assist: (touch || pad) && !document.pointerLockElement && !SEE.on, targets: seenFoes(dt) });
    },
    update(dt, t, reduced) {
      const now = performance.now() / 1000, T = tm(), inMatch = S.phase === "match" || S.phase === "over";
      drop.update(dt, t, inMatch ? T : 0, reduced);
      const inDrop = inMatch && S.me.alive && drop.state !== "ground";
      sight.update({ state: inDrop ? drop.state : null, pos: player.pos, vel: player.vel, stowed: drop.stowed, camera, dt, t, still: reduced });
      H.drop(inDrop ? dropCard(T) : null);
      H.dropMap(inDrop ? sight.map : null);
      aboard.length = 0;
      if (inMatch && !rocketAt(plan, T).gone) for (const r of S.roster.values()) if (r.pid !== S.pid && r.st === "rocket" && r.seen && performance.now() - r.seen < 1500) aboard.push({ pid: r.pid, tint: TINTS[Math.floor(hash01(r.pid, seed) * TINTS.length) % TINTS.length] });
      drop.cabin.crew(aboard);
      rides.update(dt, t, reduced);
      wrecks.update(dt, t, T, reduced);
      {
        const gm = GUNS[S.me.slots?.[S.me.cur]?.id], fired = now - (S.firedAt ?? -9) < 1.6;
        if (lean.on) {
          const cant = !canFight() || !gm || S.me.using || S.me.reload > 0 || !meta.cam.aiming;
          lean.want(!cant && (S.trigger || S.ads || S.burstLeft > 0 || lean.due(now) || now - (S.firedAt ?? -9) < LEAN.hold), meta.cam.aim().dir);
          lean.show(dt, meta.cam.view === "first", g3);
        } else g3.side(meta.avatar, null);
        g3.update(dt, t, camera, meta.cam.view === "first" && drop.state === "ground" && S.phase === "match", { ads: S.ads && meta.cam.aiming, speed: player.state.speed ?? 0, grounded: player.state.grounded, yaw: meta.cam.state?.yaw ?? 0, pitch: meta.cam.state?.pitch ?? 0, reload: S.me.reload > 0 && gm ? 1 - S.me.reload / gm.reload : 0, car: lean.on ? lean : null });
        // the arms: yours up with the look while you aim or fight, at the ready otherwise; theirs up while they shoot
        if (!(lean.on && lean.k > 0.02)) g3.aim(meta.avatar, S.ads ? 1 : fired ? 0.85 : 0.3, meta.cam.aiming ? meta.cam.state?.pitch ?? 0 : 0);
        for (const r of S.roster.values()) {
          const av = r.e?.avatar, out = r.e?.lean?.seen ? r.e.lean.gun : null;
          if (av) g3.side(av, out ? "hand" : null), out ? g3.aim(av, 1, 0, out) : g3.aim(av, now - (r.shotAt ?? -9) < 1.6 ? 0.9 : 0.3, 0);
        }
      }
      feel.update(dt, { gun: S.phase === "match" && drop.state === "ground" ? GUNS[S.me.slots[S.me.cur]?.id] ?? null : null, ads: S.ads, hp: S.me.hp, alive: S.phase === "match" && S.me.alive, moving: player.state.speed ?? 0 });
      H.update(dt);
      inGame();
      trig.update(dt, { also: !rides.on }); // (heal and shield on foot only)
      if (S.healing && !S.me.using && performance.now() - S.healAt > 900) S.healing = null; // (the server said no)
      if (S.healing && (player.state.nitroT > 0.01 || !canFight())) stopUse(); // (nitro: you'd rather run)
      if (meta.controls?.state) meta.controls.state.calm = Boolean(S.healing);
      if (!inMatch) {
        wall.update(t, null, false);
        if (S.queued && S.lobbyAt) H.lobby({ show: true, queued: true, party: S.party ? { ...S.party, you: S.you } : null, status: S.busy ? "Every match is full: you're next." : `${S.lobbyN} here · starts in ${Math.max(0, Math.ceil((S.lobbyAt - performance.now()) / 1000))} s` });
        loot.update(dt, t, player.pos);
        return;
      }
      // the zone
      const Z = zoneAt(plan, T);
      wall.update(t, Z, T >= ZONE.first);
      const left = Z.until - T, out = Math.hypot(player.pos.x - Z.x, player.pos.z - Z.z) > Z.r;
      H.zone(T < ZONE.first ? `The zone shows in ${mmss(ZONE.first - T)}` : Z.shrinking ? `The zone closes in · ${mmss(left)}` : Number.isFinite(left) ? `The zone moves in ${mmss(left)}` : "The last circle");
      H.outside(out && S.me.alive && drop.state === "ground");
      H.mini({ zone: T < ZONE.first ? null : Z });
      // your HUD
      const me = S.me;
      H.vitals(me.hp, me.sh);
      H.slots(me.slots, me.cur, me.ammo, S.mags);
      H.items(me.items);
      H.ride(rides.on ? { kind: rides.kind, sh: rides.shield } : null);
      for (const [i, kind] of ["hp", "sh"].entries()) H.quick(kind, quick(kind, me), trig.extra[i], S.healing, meta.controls?.state?.pad);
      H.left(S.left || S.roster.size, me.kills);
      const n = drop.state === "ground" && S.phase === "match" && !rides.on ? loot.near(player.pos) : null; // (riding: loot waits)
      lootPrompt(n);
      H.using(me.using ? `${ITEMS[me.using.id]?.name ?? "Using"}…${me.items[me.using.id] > 1 ? ` ${me.items[me.using.id] - 1} more` : ""}` : me.reload > 0 ? "Reloading…" : null, me.using ? 1 - Math.max(0, me.using.done - T) / (ITEMS[me.using.id]?.use ?? 1) : me.reload > 0 ? 1 - Math.max(0, me.reload) / (GUNS[me.slots[me.cur]?.id]?.reload ?? 1) : 0);
      if (me.reload > 0) me.reload -= dt;
      g3.hold(meta.avatar, "royale-gun", drop.state === "ground" && me.alive ? me.slots[me.cur] : null);
      g3.view(me.slots[me.cur], drop.state === "ground" && me.alive);
      if (S.trigger || S.burstLeft > 0 || (lean.on && lean.ready && lean.due(now))) tryFire(now);
      // ADS: the gun's zoom
      const want = S.ads && meta.cam.aiming && me.slots[me.cur] ? GUNS[me.slots[me.cur].id].zoom ?? 1.25 : 1;
      if (Math.abs(camera.zoom - want) > 0.001) (camera.zoom += (want - camera.zoom) * Math.min(1, dt * 12)), camera.updateProjectionMatrix();
      // the jetpack: a double-tap of jump flies as in the Universe, while its tank lasts (jetpack.js)
      jet.step(dt, t, { can: S.phase === "match" && drop.state === "ground" && !rides.on, stands: rides.on || player.grounded || player.state.swim > 0, hide: Boolean(rides.on) });
      jet.wear(meta.avatar, me.jet != null && me.alive ? { fly: player.flying, nitro: player.state.nitroT > 0 } : null, dt, t);
      // tell the server where you are (15 a second), off the rocket
      if (drop.state !== "rocket" && me.alive && S.phase === "match" && (now - S.sentAt >= 1 / SEND_HZ || Boolean(lean.out) !== S.leant)) {
        S.sentAt = now;
        const w = lean.out;
        S.leant = Boolean(w); // (out of a car's window, or back in: said at once)
        const p = player.pos;
        net.send({ t: "mv", p: [r2(p.x), r2(p.y), r2(p.z)], r: r2(player.yaw), a: animOf(player), ...(w ? { w } : {}), ...(S.burned > 0 ? { j: r2(S.burned) } : {}) });
        S.burned = 0;
      }
      // everyone else: their guns in hand (near), their fire falling, their wings
      others.length = 0;
      for (const r of S.roster.values()) {
        if (r.e && r.wrap !== undefined) r.e.wrap = r.wrap; // (their Vehicle wrap: on their ride and their guns)
        if (r.e?.avatar && r.jet && r.st === "ground" && performance.now() - r.seen < 1000) jet.wear(r.e.avatar, { fly: r.anim === 6 || r.anim === 9, nitro: r.anim === 9 }, dt, t); // (their jetpack, and its flames)
        if (r.e?.avatar) g3.hold(r.e.avatar, "royale-gun", r.gun && r.st === "ground" ? { id: r.gun, rarity: 0 } : null, r.wrap ?? null);
        // (not in a snapshot for a second: out of sight; a wing goes where their Sendling is drawn)
        if ((r.st === "fall" || (r.st === "glide" && r.e?.avatar)) && performance.now() - r.seen < 1000) others.push({ id: r.pid, p: r.st === "glide" ? r.e.root.position : r.p, v: r.v, state: r.st, yaw: r.e?.root.rotation.y ?? 0, avatar: r.e?.avatar });
      }
      jet.sweep(t);
      drop.others(others);
      loot.update(dt, t, player.pos);
      if (drop.state === "ground" && !rides.on) loot.walkRound(dt, player.pos, shut);
      if (H.mapOpen) H.map(true, mapState(Z));
    },
    /** M: the island's map (the land's own; world.js asks first). */
    map() {
      if (S.phase === "lobby") return false;
      H.map(!H.mapOpen, mapState(zoneAt(plan, tm())));
      return true;
    },
    escape() {
      if (H.mapOpen) return H.map(false), true;
      return false;
    },
    dispose() {
      offClaim();
      trig.dispose();
      if (meta.controls?.state) meta.controls.state.calm = false;
      offLoot();
      playing(false);
      removeEventListener("keydown", onKey);
      net.close();
      sight.dispose();
      drop.dispose();
      rides.dispose();
      lean.dispose();
      wrecks.dispose();
      loot.dispose();
      hands.dispose();
      g3.dispose();
      feel.dispose();
      wall.dispose();
      H.dispose();
      for (const r of S.roster.values()) meta.entities.remove(r.eid);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
    },
    get state() {
      return S;
    },
    /** In the ship's glass hall (its walls are close: setting.js). */
    get aboard() {
      return drop.state === "rocket";
    },
    /** Its parts (for the console and the tests). */
    get parts() {
      return { drop, sight, loot, g3, H, net, plan, trig, rides, lean, hands };
    },
  };
  function mapState(Z) {
    const T = tm(), R = rocketAt(plan, T);
    return { zone: T < ZONE.first ? null : Z, rocket: R.gone ? null : plan.rocket, me: { x: player.pos.x, z: player.pos.z, yaw: player.yaw }, mates: [...S.roster.values()].filter((r) => r.team === S.team && r.pid !== S.pid && r.st !== "dead").map((r) => ({ x: r.p.x, z: r.p.z })) };
  }
}
