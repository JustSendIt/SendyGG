// Send Royale Arenas in the page (/arenas: arena-install.js): the lobby (Send Royale's card, Arenas picked), and a match
// on this map: everyone else (the Universe's own entities, your team in blue, theirs in orange, their names only when
// you can see them), your guns and everyone's shots (guns3d.js, gunsound.js, the same as the island's), the guns the
// fallen drop (loot3d.js), the objectives in the world and on the minimap (the charge's sites, the flags, the hill, the
// two flags, the tags), the kits, the scoreboard and the results. The server (meta/arena-match.mjs) decides everything:
// this page shows it at once and sends where you are and what you do.
import * as THREE from "three";
import { createRoyaleNet } from "./net.js";
import { createGuns3d } from "./guns3d.js";
import { createGunSounds } from "./gunsound.js";
import { createFeel } from "./feel.js";
import { aimFrom, coneOf, cool, heatAfter, seedOf, spreadDir } from "./aim.js";
import { createAimStick } from "./aimstick.js";
import { createLoot3d } from "./loot3d.js";
import { createRoyaleHud } from "./hud.js";
import { createArenaHud, TEAM_COLOR } from "./arena-hud.js";
import { GUNS, shotGap } from "./arsenal.js";
import { LADDER, MODES } from "./modes.js";
import { worldOf } from "./trace.js";
import { animOf } from "../social/link.js";
import { takes } from "../bindings.js";
import { playing } from "../../engine/rejoin.js";

const SEAT_KEY = "royale.seat";
const EYE = 1.5, SEND_HZ = 15, FREEZE_R = 3;

export function createArenaGame({ meta, hud, layer, map }) {
  const { scene, player, camera } = meta;
  const H = createRoyaleHud({ layer, hud, map, arena: true });
  const snd = createGunSounds();
  const g3 = createGuns3d({ meta, scene });
  const loot = createLoot3d({ scene, map, guns3d: g3, low: matchMedia("(pointer: coarse)").matches });
  const W = worldOf(map);
  const feel = createFeel({ meta, scene, snd, mats: map.mats });
  let A = null; // the arena HUD, once a match says its mode

  // ---- the state ----
  const S = {
    phase: "lobby", // lobby | match | over
    queued: false, party: null, you: 0, status: "", lobbyAt: 0, lobbyN: 0, busy: false,
    pid: null, team: null, mode: null, roster: new Map(), clock: 0, clockAt: 0, g: null, board: [],
    me: { hp: 100, sh: 0, st: "ground", slots: [null, null, null, null, null], cur: 0, ammo: {}, reload: 0, kills: 0, deaths: 0, alive: false, kit: "rifle", level: 0, score: 0, safe: 0, back: 0, side: 0 },
    mags: [0, 0, 0, 0, 0], nextShot: 0, burstLeft: 0, trigger: false, ads: false, sentAt: 0, spawn: null, results: null, xp: 0, end: null, kitOpen: false, boardOpen: false,
  };
  let joinedFrom = null;
  const seatNow = () => { try { return JSON.parse(sessionStorage.getItem(SEAT_KEY) ?? "null"); } catch { return null; } };
  const tm = () => S.clock + (performance.now() - S.clockAt) / 1000;
  const MODE = () => MODES[S.mode] ?? MODES.tdm;
  const teams = () => MODE().teams === 2;
  const rel = (team) => (!teams() ? null : team === S.team ? "mine" : "theirs");

  // ---- the socket ----
  const net = createRoyaleNet({ onMsg, onState: (st, why) => (st === "open" ? hello() : why && ((S.status = why), lobbyView())) });
  function hello() {
    const q = new URLSearchParams(location.search), seat = seatNow(), want = q.get("match"), code = q.get("party");
    if (code && !want && !joinedFrom) (joinedFrom = code), sessionStorage.removeItem(SEAT_KEY), net.send({ t: "join", code });
    else if (seat && (!want || want === seat.id)) net.send({ t: "back", token: seat.token });
  }
  function lobbyView() {
    H.lobby({ show: S.phase === "lobby", queued: S.queued, party: S.party ? { ...S.party, you: S.you } : null, status: S.status });
  }
  function onMsg(m) {
    switch (m.t) {
      case "hello":
        S.queued = false; S.party = null; S.lobbyAt = 0; S.you = m.you;
        S.status = m.guest ? "Playing as a guest: sign in to earn XP." : "";
        return lobbyView();
      case "say": S.status = m.text; return lobbyView();
      case "party": S.party = m.code ? m : null; return lobbyView();
      case "lobby":
        S.queued = Boolean(m.mode);
        S.status = m.mode ? (m.busy ? "Every arena is busy: you're next." : `${m.people} of ${m.of} here · starts in ${Math.max(0, Math.ceil((m.at - m.now) / 1000))} s`) : "";
        if (m.mode) (S.lobbyAt = performance.now() + (m.at - m.now)), (S.lobbyN = m.people), (S.lobbyOf = m.of), (S.busy = m.busy);
        return lobbyView();
      case "start":
        sessionStorage.setItem(SEAT_KEY, JSON.stringify({ id: m.id, token: m.token, pid: m.pid, seed: m.seed, ...(m.arena ? { arena: true, map: m.map } : {}) }));
        if (!m.arena) return void location.assign(`/royale?seed=${m.seed}&match=${m.id}`); // (a battle royale: its island)
        if (m.map !== map.id) return void location.assign(`/arenas?map=${encodeURIComponent(m.map)}&match=${m.id}`); // (another map)
        return;
      case "match": return begin(m);
      case "closed":
        if (!m.id || seatNow()?.id === m.id) sessionStorage.removeItem(SEAT_KEY);
        if (m.final && !S.results) return void ((S.xp = m.xp ?? 0), showEnd(m.final));
        if (S.phase === "match" || (S.phase === "over" && !S.results)) toLobby();
        return;
      case "xp": S.xp += m.xp; if (S.results) A?.results({ ...S.results, xp: S.xp }); return;
      case "b": for (const x of m.m) onMsg(x); return;
    }
    if (S.phase !== "match" && S.phase !== "over") return;
    matchMsg(m);
  }

  // ---- a match ----
  function begin(m) {
    if (!m.arena) return void location.assign(`/royale?seed=${m.seed}&match=${m.id}`);
    if (m.map !== map.id) return void location.assign(`/arenas?map=${encodeURIComponent(m.map)}&match=${m.id}`);
    S.phase = "match";
    S.pid = m.you;
    S.team = m.team;
    S.mode = m.mode;
    S.clock = m.clock;
    S.clockAt = performance.now();
    if (S.matchId !== m.id) (S.results = null), (S.xp = 0), (S.end = null);
    S.matchId = m.id;
    A?.dispose();
    A = createArenaHud({ H, hud, map, mode: m.mode });
    Object.assign(A.on, {
      kit: (id) => { net.send({ t: "kit", id }); S.me.kit = id; S.kitOpen = false; },
      again: () => again(),
      lobby: () => { net.send({ t: "leave" }); toLobby(); },
      board: (open) => (S.boardOpen = open),
    });
    A.results(S.results);
    for (const r of S.roster.values()) meta.entities.remove(r.eid);
    S.roster.clear();
    for (const [pid, name, bot, team] of m.roster) S.roster.set(pid, { pid, name, bot: Boolean(bot), team, eid: `ar:${pid}`, e: null, p: new THREE.Vector3(), seen: 0, alive: false, gun: 0, see: false });
    loot.set(m.dropped ?? [], []);
    H.lobby({ show: false });
    H.match(true);
    A.match(true);
    marks.visible = true;
    S.mags = [0, 0, 0, 0, 0];
  }
  function toLobby() {
    S.phase = "lobby";
    S.queued = false;
    S.pid = null;
    S.matchId = null;
    S.ads = S.trigger = false;
    S.burstLeft = 0;
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    for (const r of S.roster.values()) meta.entities.remove(r.eid);
    S.roster.clear();
    H.match(false);
    H.results(null);
    A?.dispose();
    A = null;
    S.results = null;
    S.xp = 0;
    marks.visible = false;
    loot.set([], []);
    alive(true);
    H.hint(null);
    dropPrompt(null);
    actPrompt(null);
    sessionStorage.removeItem(SEAT_KEY);
    lobbyView();
  }
  /** Play again: the mode just played, on the map and with the fill picked in the lobby card. */
  function again() {
    const p = H.pick, mode = S.mode ?? p.arena;
    net.send({ t: "leave" });
    toLobby();
    net.send({ t: "queue", mode, map: p.map ?? "any", fill: p.fill !== false });
  }
  /** Up and about, or down (frozen where you fell, your Sendling gone, waiting to come back or for the round). */
  function alive(up) {
    player.state.frozen = !up;
    if (meta.avatar?.root) meta.avatar.root.visible = up;
  }
  let briefT = 0;
  function brief(text, ms = 2000) {
    H.hint(text);
    clearTimeout(briefT);
    briefT = setTimeout(() => H.hint(null), ms);
  }
  const nameOf = (pid) => (pid === S.pid ? "You" : S.roster.get(pid)?.name ?? "Someone");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const dist = (p) => Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
  function matchMsg(m) {
    switch (m.t) {
      case "s": return snapshot(m);
      case "board": S.board = m.b; return;
      case "spawn":
        player.place(m.p[0], m.p[1], m.p[2], m.r ?? player.yaw);
        meta.cam?.snap?.(player);
        S.spawn = { x: m.p[0], z: m.p[2] };
        alive(true);
        S.kitOpen = false;
        return;
      case "snap": player.place(m.p[0], m.p[1], m.p[2], player.yaw, true); return;
      case "round": return round(m);
      case "drop": return loot.drop(m);
      case "gone": return loot.gone(m.id);
      case "shot": return otherShot(m);
      case "spark": g3.spark({ x: m.p[0], y: m.p[1], z: m.p[2] }, m.w); return;
      case "boom": g3.boom({ x: m.p[0], y: m.p[1], z: m.p[2] }); snd.boom({ x: m.p[0], y: m.p[1], z: m.p[2], d: dist({ x: m.p[0], z: m.p[2] }) }); return;
      case "hit": H.hit(m.head); snd.hit(m.head, m.sh); feel.hit(m.head); return;
      case "hurt": {
        snd.hurt();
        feel.hurt(m.n);
        if (m.from) H.hurt(-(Math.atan2(m.from[0] - player.pos.x, m.from[2] - player.pos.z) - (meta.cam.yaw ?? player.yaw) - Math.PI));
        else H.hurt(null);
        return;
      }
      case "kill": {
        const how = m.by ? "" : m.how === "charge" ? " (the charge)" : m.how === "left" ? " left" : "";
        H.feed(`${m.by ? `<b class="${m.by === S.pid ? "me" : ""}">${esc(nameOf(m.by))}</b> ${m.head ? "headshot" : "took out"} ` : ""}<b class="${m.pid === S.pid ? "me" : ""}">${esc(nameOf(m.pid))}</b>${how}`);
        if (m.by === S.pid && m.pid !== S.pid) feel.hit(m.head, true);
        const r = S.roster.get(m.pid);
        if (r) (r.alive = false), meta.entities.remove(r.eid), (r.e = null);
        if (m.pid === S.pid) (alive(false), (S.ads = false), (S.trigger = false), (S.kitOpen = MODE().kits === "pick"));
        return;
      }
      case "act": if (m.pid !== S.pid) brief(m.kind === "plant" ? "They're planting the charge!" : "They're defusing!"); return;
      case "planted": A?.banner("Charge planted", `At ${m.site}: ${m.s} s to go off`); snd.boom?.({ x: m.p[0], y: m.p[1], z: m.p[2], d: 9999 }); return;
      case "defused": A?.banner("Defused!"); return;
      case "flag": A?.banner(`Flag ${m.k} taken`, m.team === S.team ? "By your team" : "By them", 1.6); return;
      case "hill": A?.banner("The hill moved", "", 1.6); return;
      case "ctf": return ctfMsg(m);
      case "tag": if (m.pid === S.pid) brief(m.k === "confirmed" ? "Takedown confirmed" : "Denied!", 1200); return;
      case "level": if (m.pid === S.pid) brief(`Next gun: ${GUNS[m.gun]?.name ?? m.gun}`, 1500); return;
      case "end": S.end = m; return;
      case "you": return showEnd(m);
    }
  }
  function round(m) {
    if (m.clear) loot.set([], []);
    if (m.ph === "freeze") {
      const atk = m.atk != null ? (m.atk === S.team ? "You attack" : "You defend") : "";
      A?.banner(MODE().rounds ? `Round ${m.n + 1}` : MODE().name, m.half ? `Sides switch · ${atk}` : atk || "Pick your kit", 2.4);
      S.kitOpen = MODE().kits === "pick";
    } else if (m.ph === "live") {
      A?.banner("Go!", "", 0.9);
      S.kitOpen = false;
    } else if (m.ph === "post") {
      const why = { charge: "The charge went off", defused: "Defused", time: "Time ran out", down: "" }[m.why] ?? "";
      A?.banner(m.win == null ? "Round drawn" : m.win === S.team ? "Round won" : "Round lost", why, 3);
    }
  }
  function ctfMsg(m) {
    const ours = m.team === S.team;
    if (m.k === "took") A?.banner(ours ? "They took your flag!" : m.pid === S.pid ? "You have their flag!" : "Your team has their flag", m.pid === S.pid ? "Run it home" : "", 2);
    else if (m.k === "scored") A?.banner(m.team === S.team ? "Captured!" : "They captured", "", 2);
    else if (m.k === "home") A?.banner(ours ? "Your flag is back" : "Their flag went back", "", 1.4);
    else if (m.k === "dropped") brief(ours ? "Your flag's down: touch it to send it back" : "Their flag's down: grab it", 2000);
  }
  function showEnd(r) {
    const sc = S.end?.sc ?? r.sc, draw = teams() ? S.end?.winner == null : false;
    S.results = { won: Boolean(r.won), draw, line: sc ? `${sc[S.team] ?? sc[0]} – ${sc[1 - S.team] ?? sc[1]}` : `#${r.place}`, kills: r.kills, deaths: r.deaths, score: r.score, xp: S.xp };
    S.phase = "over";
    S.kitOpen = false;
    A?.results(S.results);
    if (!A) {
      // (it ended while this page was away: the card alone)
      A = createArenaHud({ H, hud, map, mode: S.mode ?? "tdm" });
      Object.assign(A.on, { again: () => again(), lobby: () => toLobby() });
      A.results(S.results);
    }
  }
  function snapshot(m) {
    S.clock = m.c;
    S.clockAt = performance.now();
    S.g = m.g;
    const now = performance.now();
    const seen = new Set();
    for (const [pid, x, y, z, yaw, , , gun, anim, teamHp] of m.p) {
      if (pid === S.pid) continue;
      const r = S.roster.get(pid);
      if (!r) continue;
      seen.add(pid);
      r.p.set(x, y, z);
      r.seen = now;
      r.alive = true;
      r.gun = gun;
      r.teamHp = teamHp;
      if (!r.e) {
        const c = rel(r.team) === "mine" ? TEAM_COLOR.mine : TEAM_COLOR.theirs;
        r.e = meta.entities.add(r.eid, { kind: "player", p: [x, y, z], ry: yaw, colors: { primary: c, secondary: "#14170f", accent: "#14170f" } });
        r.e.setName(r.name, rel(r.team) === "mine" ? "Your team" : "");
        r.see = true;
      }
      r.e.push([x, y, z], yaw, anim);
    }
    for (const r of S.roster.values()) if (r.e && !seen.has(r.pid)) (meta.entities.remove(r.eid), (r.e = null), (r.alive = false));
    if (m.me) {
      Object.assign(S.me, m.me);
      m.me.slots.forEach((s, i) => (S.mags[i] = s ? s.mag : 0));
      if (S.phase === "match") alive(m.me.alive);
    }
  }
  function otherShot(m) {
    if (m.pid === S.pid) return;
    const who = S.roster.get(m.pid);
    if (who) who.shotAt = performance.now() / 1000;
    const o = { x: m.o[0], y: m.o[1], z: m.o[2] }, aim = { x: m.d[0], y: m.d[1], z: m.d[2] };
    const d = Number.isInteger(m.n) && m.c > 0 ? spreadDir(aim, m.c, seedOf(m.pid, m.n), 0) : aim; // (where it went: aim.js)
    const G = GUNS[m.g], hit = W.ray(o, d, 300), far = Math.min(300, hit.t);
    g3.tracer(o, { x: o.x + d.x * far, y: o.y + d.y * far, z: o.z + d.z * far });
    g3.flash(o, d);
    snd.shot(G?.cal ?? "9mm", { ...o, d: dist(o) }, false, { indoor: indoorAt(o) });
    feel.nearMiss(o, d, far);
  }
  /** Under a roof here (a shot's echo is a room's), from the map's own indoor height or a solid over the spot. */
  function indoorAt(p) {
    if (map.look?.indoor && map.look.skyline === false) return true;
    return W.ray({ x: p.x, y: p.y + 0.3, z: p.z }, { x: 0, y: 1, z: 0 }, 12).what === "wall";
  }

  // ---- your shooting (the island's: arena's freeze holds your fire) ----
  const aimPt = new THREE.Vector3(), eye = new THREE.Vector3(), muz = new THREE.Vector3();
  const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
  function tryFire(now) {
    const me = S.me, s = me.slots[me.cur];
    if (!s || S.phase !== "match" || !me.alive || S.g?.ph !== "live" || me.reload > 0 || !meta.cam.aiming) return;
    const G = GUNS[s.id];
    if (now < S.nextShot) return;
    if (S.mags[me.cur] <= 0) { snd.click(); feel.empty(); S.nextShot = now + 0.25; S.trigger = false; S.burstLeft = 0; reload(); return; }
    // (the camera's ray, met with the world from level with your eyes: over the shoulder, a wall or a bush between the
    // camera and you is never what you're aiming at)
    const a = meta.cam.aim();
    eye.set(player.pos.x, player.pos.y + EYE, player.pos.z);
    const t0 = aimFrom(a.origin, a.dir, eye), o0 = { x: a.origin.x + a.dir.x * t0, y: a.origin.y + a.dir.y * t0, z: a.origin.z + a.dir.z * t0 };
    const hit = W.ray(o0, { x: a.dir.x, y: a.dir.y, z: a.dir.z }, 400);
    aimPt.set(o0.x, o0.y, o0.z).addScaledVector(a.dir, Math.max(2, hit.t));
    const aim = aimPt.clone().sub(eye).normalize();
    // the spread (aim.js, the server's own sum): from this shot's number, so the tracer below is the shot that counts
    const n = (S.shotN = Math.max(S.shotN ?? 0, me.sn ?? 0) + 1), cone = coneOf(G, { ads: S.ads, spd: player.state.speed ?? 0, heat: cool(S.heat ?? 0, now - (S.heatAt ?? -9)) });
    S.heat = heatAfter(S.heat ?? 0, now - (S.heatAt ?? -9), G);
    S.heatAt = now;
    const seed = seedOf(S.pid, n), dirs = Array.from({ length: G.pellets ?? 1 }, (_, k) => spreadDir(aim, cone, seed, k)), dir = new THREE.Vector3(dirs[0].x, dirs[0].y, dirs[0].z);
    net.send({ t: "shot", o: [r2(eye.x), r2(eye.y), r2(eye.z)], d: [r3(aim.x), r3(aim.y), r3(aim.z)], ads: S.ads ? 1 : 0, lag: 120, n, c: Math.round(cone * 1e5) / 1e5 });
    S.mags[me.cur]--;
    S.burstLeft = G.burst > 1 ? (S.burstLeft > 0 ? S.burstLeft - 1 : G.burst - 1) : 0;
    S.nextShot = now + (G.burst > 1 ? (S.burstLeft > 0 ? 0.07 : shotGap(G) * G.burst) : shotGap(G));
    if (!G.auto && !(G.burst > 1 && S.burstLeft > 0)) S.trigger = false;
    const from = meta.cam.view === "first" ? g3.muzzle(muz) ?? eye : eye.clone().addScaledVector(dir, 0.8);
    const w = W.ray({ x: eye.x, y: eye.y, z: eye.z }, { x: dir.x, y: dir.y, z: dir.z }, 400);
    const end = eye.clone().addScaledVector(dir, Math.min(400, w.t));
    if (!G.speed) g3.tracer(from, end);
    for (let k = 1; k < dirs.length && !G.speed; k++) {
      const q = dirs[k], wk = W.ray({ x: eye.x, y: eye.y, z: eye.z }, q, 80), tk = Math.min(80, wk.t);
      g3.tracer(from, { x: eye.x + q.x * tk, y: eye.y + q.y * tk, z: eye.z + q.z * tk });
    }
    g3.flash(from, dir);
    g3.kick(Math.min(1.5, 0.3 + G.recoil * 0.22));
    if (w.what && w.t < 400 && !G.speed && (w.o?.mat == null || /steel|red|blue|green|yellow|rust|orange|copper|gold|black|paint/.test(map.mats?.[w.o.mat] ?? w.o.mat))) g3.spark(end, w.what === "wall");
    const indoor = indoorAt(eye);
    snd.shot(G.cal, null, true, { indoor });
    S.firedAt = now;
    feel.fire(G, s.id, { from, dir, end, hit: w, ads: S.ads, indoor, first: meta.cam.view === "first" });
  }
  function reload() {
    const s = S.me.slots[S.me.cur];
    if (!s) return;
    const G = GUNS[s.id];
    if (S.mags[S.me.cur] >= G.mag || !(S.me.ammo[G.ammo] > 0)) return;
    net.send({ t: "reload" });
    feel.reload(G);
  }
  function slot(i) {
    if (!S.me.slots[i] || i === S.me.cur) return;
    S.me.cur = i;
    S.burstLeft = 0;
    net.send({ t: "slot", i });
  }

  // ---- the prompts: a gun on the floor (E picks it up), the charge (hold E: plant, defuse) ----
  let dropKey = null, offDrop = () => {}, actKey = null, offAct = () => {}, acting = false;
  function dropPrompt(n) {
    const key = n ? `${n.id}:${n.label}` : null;
    if (key === dropKey) return;
    dropKey = key;
    offDrop();
    offDrop = n && meta.interact ? meta.interact.add({ id: `arena:${key}`, at: n.at ?? (() => player.pos), radius: 2.6, priority: 0.3, verb: n.label, label: "", onInteract: () => { const full = S.me.slots.filter(Boolean).length >= 2, gi = n.items.findIndex((it) => it.kind === "gun"); net.send(full && gi >= 0 && n.items.length === 1 ? { t: "pick", id: n.id, k: gi } : { t: "pick", id: n.id }); snd.pick(); } }) : () => {};
  }
  function actPrompt(kind) {
    if (kind === actKey) return;
    actKey = kind;
    offAct();
    const at = () => player.pos;
    offAct = kind && meta.interact ? meta.interact.add({ id: `arena:act:${kind}`, at, radius: 3, priority: 1, verb: kind === "plant" ? "Plant the charge (hold)" : "Defuse (hold)", label: "", onInteract: () => { acting = true; net.send({ t: "act", on: true }); } }) : () => {};
    if (!kind && acting) (acting = false), net.send({ t: "act", on: false });
  }
  function actNow() {
    const g = S.g, C = MODE().charge;
    if (!C || !g || g.ph !== "live" || !S.me.alive) return null;
    const mine = g.atk === S.team, ch = g.ch, p = player.pos;
    if (mine && !ch) return Object.values(map.sites).some((s) => Math.hypot(p.x - s.x, p.z - s.z) <= s.r) ? "plant" : null;
    if (!mine && ch && ch[4] >= 0 && Math.hypot(p.x - ch[1], p.z - ch[3]) <= C.r + 0.4) return "defuse";
    return null;
  }

  // ---- the objectives in the world: the sites' letters, the flags, the hill, the two flags, the tags ----
  const marks = new THREE.Group();
  marks.name = "arena-marks";
  marks.visible = false;
  scene.add(marks);
  const letter = (txt, color) => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const g = cv.getContext("2d");
    g.fillStyle = "rgba(15,14,12,0.72)";
    g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#e2b65a"; g.lineWidth = 6; g.stroke();
    g.fillStyle = color; g.font = "800 72px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(txt, 64, 68);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    s.scale.set(1.3, 1.3, 1);
    s.renderOrder = 10;
    return s;
  };
  const ringOf = (r, color) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.06, 6, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 })); m.position.y = 0.06; return m; };
  const flagOf = (color) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8).translate(0, 1.2, 0), new THREE.MeshStandardMaterial({ color: "#d9b65a", metalness: 1, roughness: 0.3 })));
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55).translate(0.45, 2.1, 0), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
    g.add(cloth);
    g.userData.cloth = cloth;
    return g;
  };
  const sites = Object.entries(map.sites).map(([k, s]) => { const L = letter(k, "#ffffff"); L.position.set(s.x, (s.y ?? 0) + 3.2, s.z); const R = ringOf(s.r, "#e2b65a"); R.position.set(s.x, (s.y ?? 0) + 0.06, s.z); marks.add(L, R); return { k, L, R }; });
  const flags = Object.entries(map.flags).map(([k, f]) => { const L = letter(k, TEAM_COLOR.none); L.position.set(f.x, (f.y ?? 0) + 3.4, f.z); const R = ringOf(MODES.dom.flag.r, TEAM_COLOR.none); R.position.set(f.x, (f.y ?? 0) + 0.06, f.z); marks.add(L, R); return { k, L, R }; });
  const hill = ringOf(5, "#e2b65a");
  marks.add(hill);
  const ctfFlags = [0, 1].map(() => { const f = flagOf("#ffffff"); marks.add(f); return f; });
  const tagGeo = new THREE.OctahedronGeometry(0.22, 0), tagMats = { mine: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.mine }), theirs: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.theirs }) };
  const tagPool = [];
  const charge = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.32), new THREE.MeshStandardMaterial({ color: "#2b2e33", emissive: "#ff3b2f", emissiveIntensity: 0.6 }));
  marks.add(charge);
  const ownerColor = (t) => (t < 0 || t == null ? TEAM_COLOR.none : t === S.team ? TEAM_COLOR.mine : TEAM_COLOR.theirs);
  function drawMarks(t) {
    const g = S.g, mode = S.mode;
    const showSites = mode === "sd", showFlags = mode === "dom", showHill = mode === "hp", showCtf = mode === "ctf";
    for (const s of sites) s.L.visible = s.R.visible = showSites;
    flags.forEach((f, i) => {
      f.L.visible = f.R.visible = showFlags;
      if (showFlags && g?.fl?.[i]) { const [own, prog, capT] = g.fl[i]; f.R.material.color.set(ownerColor(own)); f.R.scale.setScalar(prog > 0 ? 0.6 + 0.4 * prog : 1); f.L.material.color.set(capT >= 0 && Math.sin(t * 10) > 0 ? ownerColor(capT) : "#ffffff"); }
    });
    hill.visible = showHill && g?.hl >= 0;
    if (hill.visible) { const h = map.hills[g.hl]; hill.position.set(h.x, (h.y ?? 0) + 0.06, h.z); hill.scale.setScalar(h.r / 5); hill.material.color.set(g.ht === 2 ? "#ffffff" : ownerColor(g.ht)); }
    ctfFlags.forEach((f, i) => {
      f.visible = showCtf && Boolean(g?.cf?.[i]);
      if (!f.visible) return;
      const [st, x, y, z] = g.cf[i];
      f.position.set(x, y + (st === 1 ? 0.4 : 0), z);
      f.userData.cloth.material.color.set(ownerColor(i));
      f.userData.cloth.rotation.y = Math.sin(t * 3 + i) * 0.25;
    });
    const tags = mode === "kc" ? g?.tg ?? [] : [];
    while (tagPool.length < tags.length) { const m = new THREE.Mesh(tagGeo, tagMats.mine); marks.add(m); tagPool.push(m); }
    tagPool.forEach((m, i) => {
      const tg = tags[i];
      m.visible = Boolean(tg);
      if (!tg) return;
      m.material = tg[1] === S.team ? tagMats.mine : tagMats.theirs;
      m.position.set(tg[2], tg[3] + 0.6 + 0.1 * Math.sin(t * 3 + i), tg[4]);
      m.rotation.y = t * 2 + i;
    });
    charge.visible = mode === "sd" && Boolean(g?.ch) && g.ch[4] >= 0;
    if (charge.visible) { charge.position.set(g.ch[1], g.ch[2] + 0.11, g.ch[3]); charge.material.emissiveIntensity = 0.4 + 0.6 * (Math.sin(t * (g.ch[4] < 10 ? 14 : 5)) > 0 ? 1 : 0); }
  }
  /** The same, on the minimap (arena-hud.js draws them). */
  function minimapMarks() {
    const g = S.g, mode = S.mode, out = [];
    if (mode === "sd") for (const [k, s] of Object.entries(map.sites)) out.push({ x: s.x, z: s.z, label: k, color: "#e2b65a" });
    if (mode === "sd" && g?.ch && g.ch[4] >= 0) out.push({ x: g.ch[1], z: g.ch[3], color: "#ff3b2f" });
    if (mode === "dom") Object.entries(map.flags).forEach(([k, f], i) => out.push({ x: f.x, z: f.z, label: k, color: ownerColor(g?.fl?.[i]?.[0]) }));
    if (mode === "hp" && g?.hl >= 0) { const h = map.hills[g.hl]; out.push({ x: h.x, z: h.z, r: h.r, color: g.ht === 2 ? "#ffffff" : ownerColor(g.ht) }); }
    if (mode === "ctf") (g?.cf ?? []).forEach((f, i) => out.push({ x: f[1], z: f[3], label: "⚑", color: ownerColor(i) }));
    const mates = [];
    for (const r of S.roster.values()) if (r.alive && rel(r.team) === "mine") mates.push({ x: r.p.x, z: r.p.z });
    return { marks: out, mates };
  }
  function goalText() {
    const g = S.g, M = MODE();
    if (!g) return "";
    if (g.ph === "freeze") return M.kits === "pick" ? "Pick your kit · the round starts soon" : "Get ready";
    if (S.mode === "sd") {
      const atk = g.atk === S.team, ch = g.ch;
      if (ch && ch[4] >= 0) return atk ? `Guard the charge at ${ch[0]} · ${ch[4]} s` : `Defuse the charge at ${ch[0]} · ${ch[4]} s!`;
      return atk ? "Plant the charge at A or B" : "Defend A and B";
    }
    if (S.mode === "dom") return `Hold the flags · ${(g.fl ?? []).map((f, i) => `${"ABC"[i]} ${f[0] === S.team ? "✓" : f[0] < 0 ? "·" : "✗"}`).join("  ")}`;
    if (S.mode === "hp") return `${g.ht === S.team ? "You hold the hill" : g.ht === 2 ? "Contested!" : g.ht < 0 ? "Take the hill" : "They hold the hill"} · it moves in ${g.hn} s`;
    if (S.mode === "ctf") {
      const [mine, theirs] = [g.cf?.[S.team], g.cf?.[1 - S.team]];
      if (theirs?.[4] === S.pid) return "You have their flag: run it home!";
      if (mine?.[0] === 1) return "They have your flag: stop them!";
      return "Bring their flag home";
    }
    if (S.mode === "kc") return "Take the tags of the fallen";
    if (S.mode === "gun") return `Gun ${S.me.level + 1} of ${LADDER.length}: ${GUNS[LADDER[Math.min(S.me.level, LADDER.length - 1)]]?.name ?? ""}`;
    if (S.mode === "ffa") return `First to ${M.to}`;
    if (S.mode === "tdm") return `First team to ${M.to} takedowns`;
    return M.rounds ? "Take out the other team" : "";
  }
  function boardRows() {
    return S.board.map(([pid, kills, deaths, score, up]) => { const r = S.roster.get(pid); return { name: pid === S.pid ? "You" : r?.name ?? "?", team: rel(r?.team ?? S.team), kills, deaths, score, you: pid === S.pid, bot: r?.bot, alive: Boolean(up) }; }).sort((a, b) => b.score - a.score || b.kills - a.kills);
  }

  // ---- the keys and the mouse ----
  const offClaim = meta.controls?.claim?.("arenas", takes("arenas"), () => S.phase === "match") ?? (() => {}); // (Tab: the scoreboard, not the Menu)
  const onKey = (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? "")) return;
    if (S.phase !== "match") return;
    if (e.code === "Tab") return void (e.preventDefault(), (S.boardOpen = true));
    const d = /^Digit([1-5])$/.exec(e.code);
    if (d) return void slot(Number(d[1]) - 1);
    if (e.code === "KeyR") reload();
    if (e.code === "KeyK" && MODE().kits === "pick") S.kitOpen = !S.kitOpen;
  };
  const onKeyUp = (e) => {
    if (e.code === "Tab") S.boardOpen = false;
    if (e.code === "KeyE" && acting) (acting = false), net.send({ t: "act", on: false });
  };
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKeyUp);
  const canvas = meta.engine?.renderer?.domElement ?? document.querySelector("canvas");
  const onDown = (e) => {
    if (S.phase !== "match" || !meta.cam.aiming) return;
    if (e.pointerType && e.pointerType !== "mouse") return;
    if (e.button === 0) (S.trigger = true), tryFire(performance.now() / 1000);
    if (e.button === 2) S.ads = true;
  };
  const onUp = (e) => {
    if (e.button === 0) S.trigger = false;
    if (e.button === 2) S.ads = false;
  };
  canvas?.addEventListener("pointerdown", onDown);
  addEventListener("pointerup", onUp);
  const noMenu = (e) => S.phase === "match" && e.preventDefault();
  canvas?.addEventListener("contextmenu", noMenu);
  const coarse = matchMedia("(pointer: coarse)");
  const tk = meta.controls?.modeButtons?.([
    { cls: "ry-t ry-t-fire", glyph: "🔫", label: "Shoot (hold)", tip: "Shoot: hold it for an automatic", down: () => ((S.trigger = true), tryFire(performance.now() / 1000)), up: () => (S.trigger = false) },
    { cls: "ry-t ry-t-aim", glyph: "🎯", label: "Aim down the sights", tip: "Aim down the sights: on or off", down: () => tk?.buttons[1].classList.toggle("on", (S.ads = !S.ads)) },
    { cls: "ry-t ry-t-reload", glyph: "🔄", label: "Reload", tip: "Reload (R)", down: () => reload() },
  ]) ?? null;
  const aimStick = tk ? createAimStick({ layer: document.querySelector(".meta-touch") ?? layer, fire: tk.buttons[0] }) : null;
  // a mouse or a trackpad: one click takes the pointer, and the view follows it from then on (Esc lets it go)
  const aimHint = Object.assign(document.createElement("p"), { className: "ar-aimhint", hidden: true, textContent: "Click to aim with your mouse or trackpad · Esc lets go" });
  layer.append(aimHint);
  let tkWas = null, inPlay = null;
  function touchKit() {
    const play = S.phase === "match";
    if (play !== inPlay) (inPlay = play), playing(play);
    if (!tk) return;
    const fight = S.phase === "match" && Boolean(S.me?.alive);
    if (String(fight) === tkWas) return;
    tkWas = String(fight);
    tk.buttons.forEach((b) => (b.hidden = !fight));
    aimStick?.show(fight && Boolean(meta.controls?.state?.touch || matchMedia("(pointer: coarse)").matches));
    if (!fight) (S.ads = false), tk.buttons[1].classList.remove("on");
  }
  touchKit();

  Object.assign(H.on, {
    play: (mode, opts = {}) => net.send({ t: "queue", mode, ...opts }),
    cancel: () => net.send({ t: "cancel" }),
    party: () => net.send({ t: "party" }),
    join: (code) => net.send({ t: "join", code }),
    unparty: () => net.send({ t: "unparty" }),
    again: () => again(),
    slot: (i) => S.phase === "match" && slot(i),
  });
  lobbyView();

  // ---- every frame ----
  let losT = 0, tgtT = 0, targets = [];
  /** Foes you can see now (for the aim assist), refreshed 5 times a second. */
  function seenFoes(dt) {
    if ((tgtT -= dt) > 0) return targets;
    tgtT = 0.2;
    targets = [];
    for (const [pid, r] of S.roster) {
      if (pid === S.pid || !r.alive || !r.p || !r.e || rel(r.team) === "mine") continue;
      const at = { x: r.p.x, y: r.p.y + 1.1, z: r.p.z };
      if (W.clear({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, at)) targets.push(at);
    }
    return targets;
  }
  return {
    /** Before the camera moves: your look (the aim stick, the fire button's drag, the zoom, the assist, the recoil). */
    afterPlayer(dt) {
      if (S.phase !== "match" || !S.me.alive) return feel.look({ dt });
      const gun = GUNS[S.me.slots[S.me.cur]?.id] ?? null, d = aimStick?.takeDrag();
      if (d && meta.controls?.state?.orbit) (meta.controls.state.orbit.dx += d.dx), (meta.controls.state.orbit.dy += d.dy);
      const touch = Boolean(meta.controls?.state?.touch), pad = (navigator.getGamepads?.() ?? []).some((x) => x?.connected);
      feel.look({ dt, ads: S.ads, zoom: camera.zoom, gun, stick: aimStick?.vec, assist: (touch || pad) && !document.pointerLockElement, targets: seenFoes(dt) });
    },
    update(dt, t) {
      const now = performance.now() / 1000, inMatch = S.phase === "match" || S.phase === "over";
      {
        const gm = GUNS[S.me.slots?.[S.me.cur]?.id], fired = now - (S.firedAt ?? -9) < 1.6;
        g3.update(dt, t, camera, meta.cam.view === "first" && S.phase === "match" && S.me.alive, { ads: S.ads && meta.cam.aiming, speed: player.state.speed ?? 0, grounded: player.state.grounded, yaw: meta.cam.state?.yaw ?? 0, pitch: meta.cam.state?.pitch ?? 0, reload: S.me.reload > 0 && gm ? 1 - S.me.reload / gm.reload : 0 });
        // the arms: yours up with the look while you aim or fight, at the ready otherwise; theirs up while they shoot
        g3.aim(meta.avatar, S.ads ? 1 : fired ? 0.85 : 0.3, meta.cam.aiming ? meta.cam.state?.pitch ?? 0 : 0);
        for (const r of S.roster.values()) if (r.e?.avatar) g3.aim(r.e.avatar, now - (r.shotAt ?? -9) < 1.6 ? 0.9 : 0.3, 0);
      }
      aimHint.hidden = !(S.phase === "match" && S.me.alive && meta.cam.aiming && !document.pointerLockElement && !meta.controls?.state?.touch && !S.boardOpen && !S.kitOpen);
      feel.update(dt, { gun: S.phase === "match" ? GUNS[S.me.slots[S.me.cur]?.id] ?? null : null, ads: S.ads, hp: S.me.hp, alive: S.phase === "match" && S.me.alive, moving: player.state.speed ?? 0 });
      H.update(dt);
      A?.update(dt);
      touchKit();
      loot.update(dt, t, player.pos);
      if (!inMatch) {
        if (S.queued && S.lobbyAt) H.lobby({ show: true, queued: true, party: S.party ? { ...S.party, you: S.you } : null, status: S.busy ? "Every arena is busy: you're next." : `${S.lobbyN} of ${S.lobbyOf ?? 10} here · starts in ${Math.max(0, Math.ceil((S.lobbyAt - performance.now()) / 1000))} s` });
        return;
      }
      const me = S.me, g = S.g, M = MODE();
      // the score, the clock, the goal
      if (g && A) {
        const clock = Math.max(0, (g.c ?? 0) - (performance.now() - S.clockAt) / 1000);
        if (teams()) A.score({ mine: g.sc?.[S.team] ?? 0, theirs: g.sc?.[1 - S.team] ?? 0, clock, round: M.rounds ? `Round ${g.r + 1}${S.mode === "sd" ? (g.atk === S.team ? " · attack" : " · defend") : ""}` : "" });
        else A.score({ me: me.score, top: g.ld ? g.ld[1] : 0, topName: g.ld ? (g.ld[0] === S.pid ? "You" : S.roster.get(g.ld[0])?.name ?? "") : "", clock, round: "" });
        A.goal(goalText());
        A.back(!me.alive && me.back > 0 ? me.back : null);
        A.kits(S.phase === "match" && M.kits === "pick" && S.kitOpen, me.kit, g.ph === "freeze" ? "" : "From your next spawn");
        A.board(S.boardOpen || (S.phase === "match" && g.ph === "post"), boardRows(), `${M.name} · ${map.name}`);
        A.marks(minimapMarks());
      }
      drawMarks(t);
      // your HUD
      H.vitals(me.hp, 0);
      H.slots(me.slots, me.cur, me.ammo, S.mags);
      H.using(me.reload > 0 ? "Reloading…" : g?.act && g.act[0] === S.pid ? (g.act[1] === "plant" ? "Planting the charge…" : "Defusing…") : null, me.reload > 0 ? 1 - Math.max(0, me.reload) / (GUNS[me.slots[me.cur]?.id]?.reload ?? 1) : g?.act?.[2] ?? 0);
      if (me.reload > 0) me.reload -= dt;
      g3.hold(meta.avatar, "royale-gun", me.alive ? me.slots[me.cur] : null);
      g3.view(me.slots[me.cur], me.alive);
      if (S.trigger || S.burstLeft > 0) tryFire(now);
      const want = S.ads && meta.cam.aiming && me.slots[me.cur] ? GUNS[me.slots[me.cur].id].zoom ?? 1.25 : 1;
      if (Math.abs(camera.zoom - want) > 0.001) (camera.zoom += (want - camera.zoom) * Math.min(1, dt * 12)), camera.updateProjectionMatrix();
      // the freeze: on your spawn (the server holds you there too)
      if (g?.ph === "freeze" && S.spawn && me.alive) {
        const dx = player.pos.x - S.spawn.x, dz = player.pos.z - S.spawn.z, d = Math.hypot(dx, dz);
        if (d > FREEZE_R) (player.pos.x = S.spawn.x + (dx / d) * FREEZE_R), (player.pos.z = S.spawn.z + (dz / d) * FREEZE_R);
      }
      // what's here: a gun on the floor, the charge
      dropPrompt(me.alive && S.phase === "match" && M.pickup ? loot.near(player.pos) : null);
      actPrompt(actNow());
      // where you are, 15 a second
      if (me.alive && S.phase === "match" && now - S.sentAt >= 1 / SEND_HZ) {
        S.sentAt = now;
        const p = player.pos;
        net.send({ t: "mv", p: [r2(p.x), r2(p.y), r2(p.z)], r: r2(player.yaw), a: animOf(player) });
      }
      // everyone else: their guns in hand; a foe's name only while you can see them (5 a second)
      const look = (losT -= dt) <= 0;
      if (look) losT = 0.2;
      for (const r of S.roster.values()) {
        if (r.e?.avatar) g3.hold(r.e.avatar, "royale-gun", r.gun ? { id: r.gun, rarity: 0 } : null, null);
        if (look && r.e && rel(r.team) !== "mine") {
          const see = Math.hypot(r.p.x - player.pos.x, r.p.z - player.pos.z) < 35 && W.clear({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, { x: r.p.x, y: r.p.y + 1.6, z: r.p.z });
          if (see !== r.see && r.e._tags?.[0]) (r.see = see), (r.e._tags[0].el.hidden = !see);
        }
      }
    },
    map() {
      return false;
    },
    escape() {
      if (S.boardOpen) return (S.boardOpen = false), true;
      if (S.kitOpen) return (S.kitOpen = false), true;
      return false;
    },
    dispose() {
      offClaim();
      tk?.off();
      offDrop();
      offAct();
      playing(false);
      alive(true);
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKeyUp);
      canvas?.removeEventListener("pointerdown", onDown);
      removeEventListener("pointerup", onUp);
      canvas?.removeEventListener("contextmenu", noMenu);
      net.close();
      loot.dispose();
      g3.dispose();
      feel.dispose();
      aimStick?.dispose();
      aimHint.remove();
      scene.remove(marks);
      A?.dispose();
      H.dispose();
      for (const r of S.roster.values()) meta.entities.remove(r.eid);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
    },
    get state() {
      return S;
    },
    get parts() {
      return { H, A, g3, loot, net };
    },
  };
}
