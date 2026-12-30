// Send Racing's page (UNIVERSE.md §4 "Send Racing"): /racing, races by party code on ten world courses (courses.js),
// played the way Send Sports, Send Golf and the Colosseum are.
// - The lobby: Join a friend's party (one code box: any case, spaces; an invite's Join comes straight in), ↩ Rejoin a
//   party you were in, or Start a party (the course, the laps, NPC racers and their level); your car (the Sky
//   Circuit's seventeen, any paint); each course's best laps.
// - The party's room: its code, the course drawn behind it, everyone's car and Ready, the host's
//   choices; the race starts when everyone is ready, or (after a while) without the ones who aren't (Start anyway).
//   Mid-race, Ready starts you from the grid at once (late).
// - The race: your car driven here exactly as the Send Sky Circuit's is in Sendy Universe (circuit/drive.js: the same
//   controls, steering, nitro and physics; the same boost pads' push; the Universe's own chase camera, camera.js), on
//   the course's obstacles, zones and jumps, every move sent to the server, which judges the laps (game/meta/racing.mjs);
//   everyone else's car as the server last saw it, the count on the gantry's lights, your place, lap, times, speed,
//   nitro and a map; then the standings and the winner, and the room again.
// - Controls (the Universe's in a car): W/↑ gas, S/↓ brake (reverse at a stop), A/D/←/→ steer, Space handbrake, nitro
//   W W (or Shift, N, ⚡: 3 s of rockets, then 5 s to charge), R back on the road, C the camera (behind, further back,
//   first person); a pad (left stick, RT/LT too, A handbrake, RB or the stick flicked forward twice nitro, B back on the
//   road); on a phone, steer and pedal buttons and ⚡.
import { SEE } from "../vr/see.js";
import * as THREE from "three";
import { COURSES, COURSE_IDS, LAPS, courseOf, courseStep, ds } from "./courses.js";
import { courseSteps } from "./scene.js";
import { raise } from "../engine/breath.js";
import { CARS, PAINTS, carById, cleanCar } from "../meta/circuit/cars.js";
import { CAR_SEAT } from "../meta/circuit/cars.js";
import { createCar, placeCar, speeds } from "../meta/circuit/physics.js";
import { MOVE, carInput, chasePose, driveStep, moveOf, padPush } from "../meta/circuit/drive.js";
import { NPC_LEVELS, NPC_LEVEL_IDS, NPC_MAX } from "../meta/circuit/npc.js";
import { carModel } from "../meta/circuit/model.js";
import { createCockpit, createGrip } from "../meta/circuit/cockpit.js";
import { createCarSound } from "../meta/circuit/sound.js";
import { NITRO, burn } from "../meta/rocket.js";
import { createCamera } from "../meta/camera.js";
import { createEngine } from "../meta/engine.js";
import { createCinema } from "../engine/cinema.js";
import { setNight } from "../meta/neon.js";
import { createKickup } from "./kickup.js";
import { doubler } from "../meta/doubletap.js";
import { Chip } from "../meta/sounds.js";
import "../meta/circuit/chips.js"; // (the Sky Circuit's sounds: a pad's blip)
import { bump } from "../meta/bump.js";
import { RACING as WORD } from "../routes.js";
import { wrapOfLook, wrapVehicle } from "../meta/wrap.js";
import { chosenLook } from "../meta/sendlings/chosen.js";
import { colorsOf } from "../meta/sendlings/dress.js";
import { showResults } from "../results/sheet.js";
import { PARTY_LINE, createStakeBox } from "../party/stakes.js";
import { celebrate, warmCelebrate } from "../engine/celebrate.js";
import { callOut, endLineUp, firstTime, raceCall, showLineUp } from "../engine/broadcast.js";
import { brief, lockOf, mountCard } from "../engine/lobbycard.js";
import { racingSheet } from "../results/games.js";
import { SPANS } from "../results/rank.js";
import { Space } from "../sfx.js";
import { elsewhereHref, goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { cupHere } from "../party/cuppass.js";
import { dropGame, holdCard, keepAlive, keepGame, keptGame, playing } from "../engine/rejoin.js";
import { Zen } from "../engine/zen.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";
import { expose, hookOf } from "../testhooks.js";
import { round2 } from "../helpers.js";
import { flag, hide, put } from "../onpage.js";

// the score (engine/zen.js): Send Racing's driving downtempo from the first press, the heat up while you race
Zen.play(WORD, { intensity: 0.3 });

const NET = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "?net=testnet" : "";
  } catch {
    return "";
  }
})();
const h = (tag, attrs = {}, ...kids) => {
  const [name, ...cls] = tag.split(".");
  const el = document.createElement(name);
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(attrs ?? {})) k.startsWith("on") ? el.addEventListener(k.slice(2), v) : v != null && el.setAttribute(k, v);
  for (const k of kids.flat()) k != null && el.append(k instanceof Node ? k : String(k));
  return el;
};
const norm = readCode;
const fmt = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
};
const asked = cupHere()?.party ?? norm(new URLSearchParams(location.search).get("party") ?? ""); // (a tournament's game, a reload of it too: its party)
const QUALITY = new URLSearchParams(location.search).get("quality");
const coarse = matchMedia("(pointer: coarse)").matches;
const COLORS = ["#9ee81f", "#ffffff", "#36d1ff", "#ffb300", "#c6f000", "#ff7a3d", "#a78bff", "#5ce1e6"];

// --- saved: your car, the parties you're in (rejoin) ----------------------------------------------------------------------
const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(k) ?? "null") ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
const PARTIES = "send.racing.parties", CAR = "send.racing.car";
const parties = () => {
  const all = store.get(PARTIES, {}), now = Date.now();
  for (const [c, v] of Object.entries(all)) if (!v || now - v.at > 2 * 24 * 3600e3) delete all[c];
  return all;
};
const keepSeat = (code, seat, token) => store.set(PARTIES, { ...parties(), [code]: { seat, token, at: Date.now() } });
const dropSeat = (code) => {
  const all = parties();
  delete all[code];
  store.set(PARTIES, all);
};
let myCar = cleanCar(store.get(CAR, { id: CARS[0].id, paint: CARS[0].paint }));

// --- the renderer -----------------------------------------------------------------------------------------------------------
const E = createEngine(document.getElementById("racing"), { quality: QUALITY }), { canvas, renderer, scene, camera } = E;
canvas.setAttribute("aria-label", "The race track");
const smoothNight = (n) => Math.min(1, Math.max(0, (n - 0.25) / 0.5));
const TIER = E.tier, light = createCinema(E, { mood: "day", reach: 74 });
// your own headlights: a real light down the road at night (everyone else's are painted on it, model.js)
const lamp = TIER >= 2 ? new THREE.SpotLight("#e6efff", 0, 78, 0.44, 0.75, 1.15) : null;
if (lamp) scene.add(lamp, lamp.target);
camera.near = 0.3;
camera.far = 5200;
function lens() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 0.8 ? 74 : 62;
  camera.updateProjectionMatrix();
}
addEventListener("resize", lens);
lens();
const kick = createKickup({ scene, tier: TIER, light });
const snd = createCarSound();

// --- the course on screen ---------------------------------------------------------------------------------------------------
let world = null, K = null, loading = null, turn = 0;
// (in short steps, so that the preview over it plays; nothing's drawn of it till it stands: engine/breath.js, meta/engine.js until())
const showCourse = async (id) => ((loading ?? K?.id) === id ? undefined : E.until(bring(id)));
async function bring(id) {
  const mine = ++turn, go = () => mine === turn; // (another one may be asked for before it stands)
  loading = id;
  el.loading.hidden = false;
  el.loading.textContent = `Loading ${courseOf(id).def.name}…`;
  await E.aside(); // (the overlay first)
  if (!go()) return;
  world?.dispose();
  world = null;
  K = courseOf(id);
  const up = await raise(courseSteps({ E, light, K, tier: TIER }), go);
  if (!up) return;
  world = up;
  setNight(world.night); // (the cars' own lamps and screens)
  kick.course(world, K);
  flight.on = false;
  loading = null;
  el.loading.hidden = true;
  if (S.race && S.race.course !== id) showCourse(S.race.course);
}

// --- the socket -------------------------------------------------------------------------------------------------------------
const S = { you: null, name: "Guest", guest: true, seat: null, code: null, room: null, race: null, last: null, anyway: null, anywayAt: 0, connected: false, offset: 0, watching: false, over: null, overAt: 0 };
let net = null, raceNow = false; // (raceNow: "Race now" was tapped: ready as soon as the party is made)
// Your place is kept till the race is over (engine/rejoin.js, meta/keep.mjs): the socket comes back by itself and the hello
// takes the seat up again, after a reload too; while this page is cut off, or the race waits for someone, you stand still.
function connect() {
  net = keepAlive({
    url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/racing${NET}`,
    open: () => (S.connected = true),
    close() {
      S.connected = false;
      if (racing()) holdCard("off");
      else if (S.room) toast("The connection dropped: reconnecting… your place is kept.");
    },
    message: onMsg,
  });
}
const send = (m) => net?.send(m);
/** You're in a race that's on. */
const racing = () => Boolean(S.race && !S.over && S.seat != null && (S.race.phase === "count" || S.race.phase === "race"));
/** Nothing moves: the race waits (its clock too), or this page is cut off. */
const still = () => Boolean(S.race?.hold) || !S.connected;
const serverNow = () => (S.race?.hold ? S.race.now : Date.now() + S.offset);
const syncClock = (t) => {
  if (!Number.isFinite(t)) return;
  const o = t - Date.now();
  // (the smallest delay seen is the truest: drift slowly toward later samples)
  S.offset = S.offsetSet ? Math.max(o, S.offset - 2) : o;
  S.offsetSet = true;
};
function onMsg(m) {
  switch (m.op) {
    case "hello": {
      Object.assign(S, { you: m.you, name: m.name, guest: m.guest, stakesBlocked: Boolean(m.stakesBlocked) });
      syncClock(m.now);
      // back into the party this page was in (the socket dropped), else the one the link asks for
      const kept = keptGame("racing")?.code, code = S.code ?? (kept && (!asked || asked === kept) ? kept : null), saved = code ? parties()[code] : null;
      if (code && saved) send({ op: "join", code, seat: saved.seat, token: saved.token, back: true, car: myCar });
      else if (!code && asked && invitedTo(asked)) (S.code = asked), send({ op: "join", code: asked, car: myCar }); // (an invite's Join: straight in)
      draw();
      return;
    }
    case "seat":
      S.code = m.code;
      S.seat = m.seat;
      keepSeat(m.code, m.seat, m.token);
      keepGame({ game: "racing", code: m.code, seat: m.seat, token: m.token });
      if (asked && location.search) history.replaceState(null, "", `/${WORD}`);
      return;
    case "gone": {
      // the seat isn't there any more: the race was over, or called off, while this page was away
      const was = racing();
      dropSeat(m.code);
      dropGame("racing", m.code);
      onMsg({ op: "room", room: null });
      return was ? toast("That race is over: it ended while you were away.") : undefined;
    }
    case "room": {
      if (!m.room) dropGame("racing"), holdCard(null);
      S.room = m.room;
      S.watching = Boolean(m.watching);
      S.anyway = m.anyway ?? null;
      S.anywayAt = performance.now();
      if (!m.room) {
        if (S.code) dropSeat(S.code);
        Object.assign(S, { code: null, seat: null, race: null });
        stk.reset();
        stopDriving();
      } else {
        S.code = m.room.code;
        showCourse(S.race?.course ?? m.room.course);
        if (m.room.phase === "room") (S.race = null), stopDriving();
        // Race now: your own party against the NPC racers, ready at once (the count starts; friends can still join it)
        if (raceNow && m.room.phase === "room" && m.room.host === S.seat) send({ op: "ready", ready: true });
        raceNow = false;
      }
      draw();
      return;
    }
    case "race":
      return onRace(m);
    case "st":
      syncClock(m.t);
      for (const r of m.rows) seen(r, m.t);
      return;
    case "lap": {
      const mine = m.id === S.seat;
      if (mine) {
        lastLap = m.ms;
        bestLap = Math.min(bestLap ?? Infinity, m.ms);
        lapT0 = performance.now();
      }
      toast(`${mine ? "🏁 Your lap" : `${m.name}:`} ${m.n} in ${fmt(m.ms)}${m.pb && mine ? " · your best" : ""}`);
      // Sendy's small pop for your own lap (engine/celebrate.js: it takes no input, you are still driving)
      if (mine) celebrate(m.pb ? { kind: "record", tier: "small", title: "Your best lap!", sub: fmt(m.ms) } : { kind: "lap", title: `Lap ${m.n} done`, sub: fmt(m.ms) });
      return;
    }
    case "snap":
      if (me) placeCar(me.c, { x: m.p[0], y: m.p[1], z: m.p[2], yaw: m.ry }), (me.c.s = T().nearest(m.p[0], m.p[2], -1, {}).s ?? me.c.s);
      return;
    case "over":
      holdCard(null);
      S.over = m.last;
      S.overAt = performance.now();
      draw();
      // the results screen (results/sheet.js): the finishing order, each time and its laps, the XP each got
      S.results = showResults({
        ...racingSheet(m.last, { you: S.seat, members: S.room?.members ?? [], courseName: COURSES.find((c) => c.id === m.last.course)?.name ?? "" }),
        stakes: m.last.stakes ?? null,
        // the course's best laps beside it (results/sheet.js), as the server has them with this race's on
        board: {
          title: `🏆 Best laps · ${COURSES.find((c) => c.id === m.last.course)?.name ?? "this course"}`,
          empty: "No laps on the board yet: Send IDs who race go on it.",
          rows: fetch(`/api/rh/meta/racing${NET}${NET ? "&" : "?"}span=all`, { credentials: "same-origin" })
            .then((r) => r.json())
            .then((b) => ((b.courses ?? []).find((c) => c.id === m.last.course)?.board ?? []).map((r) => ({ name: r.name, value: fmt(r.ms), you: !S.guest && r.name === S.name }))),
        },
        // (Play again is one tap: the next race starts when everyone has tapped it; whoever did is ready when the room is back: meta/racing.mjs)
        actions: { again: S.watching ? null : (r) => (r.close(), (S.again = true), send({ op: "ready", ready: true }), draw()), room: (r) => r.close(), leave: (r) => (r.close(), send({ op: "leave" })) },
      });
      return;
    case "stakes":
      return S.results?.setStakes(m.stakes);
    case "say":
      // (in the lobby a join's refusal stays under the code box, where the code was typed; anywhere else, a toast)
      if (!S.room && el.lobbyErr?.isConnected) return void (el.lobbyErr.textContent = m.text);
      return toast(stk.say(m));
    case "elsewhere":
      return goParty(elsewhereHref(m) ?? `/golf?party=${m.code}`); // (straight into that game's room)
  }
}
const T = () => K?.T;

// --- the race -----------------------------------------------------------------------------------------------------------
let me = null; // your car: { c (physics), root (model), spec, knocked, sentAt, lastFire }
// your car wears the Vehicle wrap of the Sendling you chose to play as (sendlings/chosen.js); everyone else's, theirs
let myWrapKey = null, myColor; // (and your mittens on its wheel: your Sendling's own color)
chosenLook().then((l) => l && colorsOf({ sendling: l })).then((c) => c && (myColor = c.primary)).catch(() => {});
chosenLook().then(wrapOfLook).then((k) => ((myWrapKey = k), me && wrapVehicle(me.root, k))).catch(() => {});
const wrapOf = (id) => {
  const look = S.room?.members?.find((m) => m.id === id)?.sendling;
  return look ? wrapOfLook(look).catch(() => null) : Promise.resolve(null);
};
const others = new Map(); // id → { root, car, buf: [[t, x, y, z, ry, vx, vz, f]], name, label }
let lastLap = null, bestLap = null, lapT0 = 0, heldT = 0, raceN = 0, placeCallAt = 0;
function onRace(m) {
  const v = m.race;
  if (!v) return;
  if (!v.hold) syncClock(v.now); // (a race that waits: its clock stands still)
  const was = S.race;
  S.race = v;
  holdCard(v.phase === "count" || v.phase === "race" ? v.hold ?? null : null);
  if (v.n !== raceN) {
    raceN = v.n;
    warmCelebrate(); // (Sendy's cut scenes load now, not at the flag)
    S.again = false;
    lastLap = bestLap = null;
    S.over = null;
    world?.reset?.();
    for (const [id, o] of others) o.root.removeFromParent(), kick.gone(id);
    others.clear();
  }
  showCourse(v.course);
  // the commentator (engine/broadcast.js): the flag, the final lap, the lead, places (those at most one in 3 s)
  const call = v.phase === "race" && was?.n === v.n ? raceCall(was.racers, v.racers, S.seat, v.laps) : null;
  if (call && (!call.place || performance.now() - placeCallAt > 3000) && callOut(call.text, { tone: call.tone }) && call.place) placeCallAt = performance.now();
  const mine = v.racers.find((r) => r.id === S.seat);
  if (mine && !mine.result && !me && K) startDriving(mine, m.resume);
  // across the line while others still race: Sendy's small pop (the podium's cut scene comes with the results)
  if (mine?.result?.ms != null && me && !me.done) celebrate({ kind: "finish", tier: "small", title: "Across the line!", sub: fmt(mine.result.ms) });
  if (mine?.result && me) me.done = true;
  if (!mine && me) stopDriving();
  if (mine && me && !me.preview) me.goAt = mine.goAt ?? v.goAt; // (a race that waited starts its clock again later)
  if (was?.hold && !v.hold && lapT0) lapT0 += performance.now() - heldT;
  if (!was?.hold && v.hold) heldT = performance.now();
  if (!was || was.phase !== v.phase) draw(), Zen.setIntensity(v.phase === "race" ? 1.1 : v.phase === "count" ? 0.7 : 0.3);
  else hud(true);
  if (mine && v.phase === "count" && was?.phase !== "count") gridCard(v);
  if (v.phase !== "count") endLineUp();
}
/** The grid, as the lights count down (engine/broadcast.js: it takes no press, any key or tap skips it), and the controls the first time. */
function gridCard(v) {
  const c = COURSES.find((x) => x.id === v.course), grid = [...v.racers].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
  showLineUp({ emoji: c?.emoji ?? "🏁", title: c?.name ?? "Send Racing", sub: `${v.laps} lap${v.laps === 1 ? "" : "s"} · ${grid.length} on the grid`, sides: [{ name: "The grid", color: "#c6f000", wrap: true, players: grid.slice(0, 8).map((r, i) => ({ name: `${i + 1}. ${r.name}`, you: r.id === S.seat, human: !r.npc })), more: Math.max(0, grid.length - 8) }] }, { ms: 3200 });
  firstTime(coarse && !SEE.on ? "racing.touch" : "racing.keys", {
    title: "🏁 How to race",
    rows: coarse && !SEE.on ? [["GAS", "Hold to go"], ["BRAKE", "Slow down, then reverse"], ["◀ ▶", "Steer"], ["⚡", "Nitro: a burst of speed when its ring is full"], ["↺", "Back on the road"]] : [["W / ↑", "Gas"], ["S / ↓", "Brake, then reverse"], ["A D", "Steer"], ["W W", "Nitro, when the gauge is full"], ["Space", "Handbrake"], ["R", "Back on the road"], ["C", "Change the camera"]],
    note: "Go on SEND IT! A start before it costs 5 seconds.",
  });
}
function startDriving(r, resume) {
  if (!K || K.id !== S.race.course) return void setTimeout(() => S.race && startDriving(r, resume), 300);
  const box = T().grid[r.slot] ?? T().grid[0], spec = carById(r.car?.id) ?? CARS[0];
  const at = resume ? { x: resume.p[0], y: resume.p[1], z: resume.p[2], yaw: resume.ry } : { x: box.x, y: box.y, z: box.z, yaw: box.yaw };
  const c = createCar(spec, at);
  Object.assign(c, { s: T().nearest(at.x, at.z, -1, {}).s ?? box.s, padT: 0 });
  const root = carModel(spec.id, r.car?.paint ?? spec.paint, r.car?.mods ?? null);
  root.traverse((o) => o.isMesh && (o.castShadow = true));
  wrapVehicle(root, myWrapKey);
  scene.add(root);
  me = { c, root, spec, knocked: new Set(), sentAt: 0, fire: 0, gauge: { nitroT: 0, coolT: 0 }, inp: carInput(), goAt: r.goAt ?? S.race.goAt, lit: false, done: false, flameT: 0 };
  lapT0 = 0;
  draw();
}
function stopDriving() {
  if (!me) return;
  me.cockpit?.dispose();
  me.root.removeFromParent();
  kick.gone(-1);
  me = null;
  inCar();
  if (lamp) lamp.intensity = 0;
  snd.stop();
}
function seen(r, t) {
  const [id] = r;
  if (id === S.seat) return;
  let o = others.get(id);
  const info = S.race?.racers.find((x) => x.id === id);
  if (!o) {
    if (!info) return;
    const spec = carById(info.car?.id) ?? CARS[0], root = carModel(spec.id, info.car?.paint ?? spec.paint, info.car?.mods ?? null);
    root.traverse((x) => x.isMesh && (x.castShadow = true));
    wrapOf(id).then((k) => wrapVehicle(root, k));
    scene.add(root);
    const label = nameTag(info.name, info.npc ? "#ffb340" : COLORS[Math.abs(id) % COLORS.length]);
    root.add(label);
    o = { root, spec, buf: [], name: info.name, label, wheelA: 0 };
    others.set(id, o);
  }
  o.buf.push([t, ...r.slice(1)]);
  if (o.buf.length > 30) o.buf.shift();
}
function nameTag(text, color) {
  // a dark plate edged in the driver's color, the name in white: read against snow, sand or neon
  const cv = document.createElement("canvas"), g = cv.getContext("2d"), font = "800 58px Outfit, system-ui, sans-serif", name = String(text).slice(0, 16);
  (cv.width = 640), (cv.height = 128), (g.font = font);
  const w = Math.min(600, g.measureText(name).width + 72);
  g.fillStyle = "rgba(8,14,9,0.78)";
  g.beginPath(), g.roundRect?.(320 - w / 2, 20, w, 88, 44) ?? g.rect(320 - w / 2, 20, w, 88), g.fill();
  (g.strokeStyle = color), (g.lineWidth = 5), g.stroke();
  (g.font = font), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.fillStyle = "#ffffff"), g.fillText(name, 320, 67, 560);
  const map = new THREE.CanvasTexture(cv);
  (map.colorSpace = THREE.SRGBColorSpace), (map.anisotropy = 4);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, transparent: true, toneMapped: false }));
  s.position.y = 2.25;
  s.scale.set(3, 0.6, 1);
  return s;
}
/** Where another car is now: between the two rows either side of (server time − delay). */
function sample(o, at, out) {
  const b = o.buf;
  if (!b.length) return null;
  let i = b.length - 1;
  while (i > 0 && b[i - 1][0] > at) i--;
  const a = b[Math.max(0, i - 1)], c = b[i];
  if (at >= c[0]) {
    const dt = Math.min(0.25, (at - c[0]) / 1000);
    return Object.assign(out, { x: c[1] + c[5] * dt, y: c[2], z: c[3] + c[6] * dt, ry: c[4], vx: c[5], vz: c[6], f: c[7] });
  }
  const k = (at - a[0]) / Math.max(1, c[0] - a[0]);
  const dr = Math.atan2(Math.sin(c[4] - a[4]), Math.cos(c[4] - a[4]));
  return Object.assign(out, { x: a[1] + (c[1] - a[1]) * k, y: a[2] + (c[2] - a[2]) * k, z: a[3] + (c[3] - a[3]) * k, ry: a[4] + dr * k, vx: c[5], vz: c[6], f: c[7] });
}
/** A ramp's rise under a car about to leave it (drawn only: the physics leaves the deck at the lip). */
function rampLift(s) {
  if (!K) return 0;
  for (const j of K.jumps) {
    if (j.bridge || j.log) continue;
    const d = ds(j.s, s, T().length);
    if (d > -7 && d <= 0) return ((d + 7) / 7) * 0.55;
  }
  return 0;
}

// --- input: the Universe's controls in a car (controls.js), into drive.js ------------------------------------------------
const keys = new Set(); // the key codes held
const ctl = { move: { x: 0, y: 0 }, jumpHeld: false, nitro: false }; // (nitro: a press this frame, used by drive.js)
const NITRO_KEYS = new Set(["ShiftLeft", "ShiftRight", "KeyN"]);
const kbFwd = doubler(), padFwd = doubler(); // W W, the stick flicked forward twice: nitro
let padOn = false, padWas = [];
addEventListener("keydown", (e) => {
  if (e.target?.tagName === "INPUT" || e.target?.tagName === "SELECT") return;
  const code = e.code, fresh = !e.repeat;
  if (me && (MOVE[code] || code === "Space" || NITRO_KEYS.has(code))) {
    e.preventDefault();
    keys.add(code);
    if (fresh && (code === "KeyW" || code === "ArrowUp") && kbFwd(true, e.timeStamp / 1000)) ctl.nitro = true;
    if (fresh && NITRO_KEYS.has(code)) ctl.nitro = true;
  }
  if (code === "KeyR" && me) backOnRoad();
  if (code === "KeyC") setCam((camMode + 1) % 3);
});
addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if ((e.code === "KeyW" || e.code === "ArrowUp") && !keys.has("KeyW") && !keys.has("ArrowUp")) kbFwd(false);
});
addEventListener("blur", () => (keys.clear(), kbFwd(false)));
const touch = new Set();
function pedal(name, label, cls) {
  const b = h(`button.rc-pedal.${cls}`, { type: "button", "data-tip": { left: "Steer left", right: "Steer right", brake: "Brake", gas: "Accelerate" }[name] ?? label, "aria-label": label });
  b.textContent = label;
  const on = (e) => (e.preventDefault(), touch.add(name), b.classList.add("on"));
  const off = (e) => (e.preventDefault(), touch.delete(name), b.classList.remove("on"));
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off);
  b.addEventListener("pointercancel", off);
  b.addEventListener("pointerleave", off);
  return b;
}
/** ⚡: a tap lights the nitro (as the Universe's ⚡ does); its ring shows the charge. */
function nitroButton() {
  const b = h("button.rc-pedal.nitro", { type: "button", "data-tip": "Use nitro for a burst of speed (W W)", "aria-label": "Nitro", title: "Nitro: 3 s of rockets, then 5 s to charge (or W W)" }, "⚡");
  b.addEventListener("pointerdown", (e) => (e.preventDefault(), (ctl.nitro = true)));
  return b;
}
function backOnRoad() {
  if (!me || !K) return;
  const c = me.c, n = T().nearest(c.x, c.z, c.hint, {});
  if (n.i < 0) return;
  placeCar(c, { x: n.x, y: n.y + 0.3, z: n.z, yaw: n.yaw });
  c.s = n.s;
  toast("Back on the road");
}
/** The controls this frame, as the Universe's controls.js reads them: keys summed and cut to length 1, a stick as it is. */
const stick = { x: 0, y: 0 };
function readControls() {
  const pad = navigator.getGamepads?.()?.find((p) => p);
  stick.x = (touch.has("right") ? 1 : 0) - (touch.has("left") ? 1 : 0);
  stick.y = (touch.has("gas") ? 1 : 0) - (touch.has("brake") ? 1 : 0);
  let padHand = false;
  if (pad) {
    const b = pad.buttons.map((x) => x.pressed), edge = (i) => b[i] && !padWas[i];
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    const lx = dz(pad.axes[0] ?? 0), ly = dz(pad.axes[1] ?? 0);
    stick.x += lx + (b[15] ? 1 : 0) - (b[14] ? 1 : 0);
    stick.y += -ly + (b[12] ? 1 : 0) - (b[13] ? 1 : 0) + (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0); // (RT/LT: gas and brake too)
    padHand = b[0] || b[2]; // A (X too): the handbrake
    padOn = padOn ? -ly > 0.3 : -ly > 0.7;
    if (edge(5) || padFwd(padOn, (pad.timestamp || performance.now()) / 1000)) ctl.nitro = true; // RB, or the stick flicked forward twice
    if (edge(1) && me) backOnRoad(); // B
    padWas = b;
  } else padWas = [];
  moveOf(keys, stick, ctl.move);
  if (me?.grip?.steer != null && camMode === 2) ctl.move.x = me.grip.steer; // (your own hands on its wheel, in VR)
  ctl.jumpHeld = keys.has("Space") || padHand;
  return ctl;
}
// nitro's moments (rocket.js nitroStep's events): the roar, the camera's kick, the speed lines; "not yet", ready again
let lines = 0, gaugeNo = 0;
const nitroBus = {
  emit(type) {
    if (type === "nitroStart") Chip.play("nitro"), cam.kick(11, 0.2, reduced), (lines = reduced ? 0 : 1);
    else if (type === "nitroNotReady") Chip.play("notReady"), (gaugeNo = performance.now());
    else if (type === "nitroReady") Chip.play("nitroReady");
  },
};

// --- the camera: the Universe's own (camera.js), riding behind the car as it does on the Sky Circuit --------------------
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const cam = createCamera(camera, { ray: () => Infinity }); // (nothing in the way: the ground is kept under it below)
const rider = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, grounded: true, state: { speed: 0, mount: "car", inCar: true, yaw: 0 }, hooks: {} };
const camIn = { orbit: { dx: 0, dy: 0 }, zoom: 0, lookHeld: false }, pose = {};
let camMode = 0, chasing = false;
const flight = { y: 6, to: new THREE.Vector3(), v: new THREE.Vector3(), on: false };
/** C: behind the car (the Universe's chase), further back, first person (the Universe's views). */
function setCam(m) {
  camMode = m;
  inCar();
  cam.setView(m === 2 ? "first" : "third");
  cam.state.dist = m === 1 ? 13 : 8.6;
}

// first person: your car's own inside (meta/circuit/cockpit.js), built the first time you look out of it
const near = camera.near;
/** Your cockpit while you're looking out of it (first person, in a car), else null: the car's outside again. */
function inCar() {
  const on = Boolean(me && camMode === 2);
  if (on && !me.cockpit) me.cockpit = createCockpit(me.spec.id, { paint: me.root.userData.color, mods: me.root.userData.mods, low: TIER < 2, hands: myColor }), me.root.add(me.cockpit.root);
  me?.cockpit?.show(on);
  document.documentElement.classList.toggle("in-car", on);
  if (camera.near !== (on ? 0.1 : near)) (camera.near = on ? 0.1 : near), camera.updateProjectionMatrix();
  return on ? me.cockpit : null;
}
/** The camera at your eyes in it: down a little on the wheel and the gauges, wider the faster you go. */
function driverView(seat, dt) {
  const c = me.c, nitro = me.gauge.nitroT > 0, tall = camera.aspect < 0.8;
  seat.feel(dt, c, { nitro, edge: Math.abs(c.off ?? 0) > T().half - 1.6, reduced });
  seat.look(camera, { pitch: tall ? -0.2 : -0.075 });
  const fov = (tall ? 76 : 62) + (reduced ? 0 : Math.min(5, Math.hypot(c.vx, c.vz) * 0.06) + (nitro ? 5 : 0)), next = camera.fov + (fov - camera.fov) * Math.min(1, dt * 4);
  if (Math.abs(next - camera.fov) > 0.01) (camera.fov = next), camera.updateProjectionMatrix();
}

// in VR (vr/see.js): the driver's eyes, turning with the car
const SEAT = new THREE.Vector3();
SEE.page = {
  eyes: (on) => setCam(on ? 2 : 0),
  me() {
    if (!me || camMode !== 2) return null;
    // (in its seat at its real size: your own neck does the rest)
    const seat = inCar();
    seat.root.updateWorldMatrix(true, false), SEAT.copy(seat.eye).applyMatrix4(seat.root.matrixWorld);
    return { x: SEAT.x, y: SEAT.y, z: SEAT.z, yaw: me.c.yaw + Math.PI, goes: true };
  },
  /** Your own hands: squeeze the wheel's rim with one or both and turn it. */
  hands(dt, main, off) {
    if (!me || camMode !== 2) return null;
    (me.grip ??= createGrip(inCar())).step([main, off]);
    return null;
  },
};

// --- the frame ----------------------------------------------------------------------------------------------------------------
let last = performance.now(), t0 = performance.now();
const tmpO = {}, tmpD = {}, tmpC = {}, hullA = {};
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return;
  const dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000;
  last = now;
  E.resize();
  if (!world || !K) return void E.render(dt);
  const sNow = serverNow();
  readControls();
  // your car: the Sky Circuit's driving (drive.js), then the course's obstacles, zones, pads and jumps
  if (me) {
    const c = me.c, goAt = me.goAt ?? S.race?.goAt ?? 0, hook = hookOf("sendRacing"), auto = Boolean(hook?.auto), held = me.preview ? !auto : sNow < goAt || me.done, stop = !me.preview && still();
    if (hook?.autoNitro && !held && me.gauge.nitroT <= 0 && me.gauge.coolT <= 0) ctl.nitro = true; // (playtests)
    const sb = c.s;
    const ev = stop ? [] : driveStep(c, T(), me.inp, ctl, dt, { held, gauge: me.gauge, bus: nitroBus, at: c, auto });
    for (const e of stop ? [] : courseStep(K, c, dt, sb, me.knocked)) {
      if (e.type === "knock") world.knock(e.i, e.nx, e.nz, e.v), snd.hit(0.3);
      else if (e.type === "hit") snd.hit(Math.min(1, e.impact / 10)), cam.shake(Math.min(0.5, e.impact * 0.03), reduced), kick.hit(c.x + Math.sin(c.yaw) * 2, c.y, c.z + Math.cos(c.yaw) * 2, c.vx, c.vz, e.impact, false);
      else if (e.type === "pad") Chip.play("cirLight");
      else if (e.type === "splash" && TIER >= 2) toast("💦", 500);
    }
    if (c.padT > 0 && !stop) padPush(c, dt); // (a boost pad's push, as the Sky Circuit's: courseStep keeps its clock)
    for (const e of ev) {
      if (e.type === "wall") {
        snd.hit(Math.min(1, e.impact / 12)), cam.shake(Math.min(0.5, e.impact * 0.03), reduced);
        const w = T().at(c.s, {}), sd = Math.sign(c.off ?? 1) || 1;
        kick.hit(w.x + w.rx * sd * T().half, c.y, w.z + w.rz * sd * T().half, c.vx, c.vz, e.impact);
      }
      else if (e.type === "land" && e.impact > 3) cam.shake(Math.min(0.4, e.impact * 0.04), reduced);
      else if (e.type === "shift") snd.shift(e.up), e.up && (me.flameT = 0.09);
    }
    // bumps off the others as you see them
    Object.assign(hullA, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz, r: -c.r });
    for (const o of others.values()) {
      const p = o.at;
      if (!p || Math.abs(p.x - c.x) > 6 || Math.abs(p.z - c.z) > 6 || Math.abs(p.y - c.y) > 2) continue;
      if (bump({ kind: "car", h: hullA }, { kind: "car", h: { x: p.x, y: p.y, z: p.z, yaw: p.ry, vx: p.vx, vz: p.vz }, moves: false })) Object.assign(c, { x: hullA.x, z: hullA.z, vx: hullA.vx, vz: hullA.vz, r: -hullA.r });
    }
    // tell the server (10 a second)
    const lit = c.boost || c.padT > 0;
    // (a stalled link: a move is where the car is now, so an old one is never queued behind it: meta/frames.mjs)
    if (now - me.sentAt > 100 && !me.done && !me.preview && !still() && !net?.backed) {
      me.sentAt = now;
      send({ op: "mv", p: [round2(c.x), round2(c.y), round2(c.z)], ry: round2(c.yaw), v: [round2(c.vx), round2(c.vz)], f: (c.air ? 1 : 0) | (lit ? 2 : 0) });
    }
    // the model (as the Sky Circuit draws yours: its body on its springs, its wheels round, its rockets, its exhausts' flames)
    const r = me.root, ud = r.userData, d = T().at(c.s, {}), rel = c.yaw - d.yaw, sp = speeds(c);
    r.position.set(c.x, c.y + (c.air ? 0 : rampLift(c.s)), c.z);
    r.rotation.set(-Math.atan(d.grade * Math.cos(rel)) - (c.air ? Math.min(0.25, c.vy * 0.03) : 0), c.yaw, c.on === "deck" ? -d.bank * Math.cos(rel) : 0);
    ud.body?.rotation.set(reduced ? 0 : c.pitch, 0, reduced ? 0 : -c.roll);
    ud.wheels.forEach((w, j) => w && (w.rotation.x += (sp.u / me.spec.look.rimR[j < 2 ? 0 : 1]) * dt * (c.lock && j > 1 ? 0 : 1)));
    for (const k of ud.steer) if (k) k.rotation.y = -c.steer;
    if (ud.beam) ud.beam.visible = !lamp && world.night > 0.3;
    if (lamp) {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), nose = me.spec.a + me.spec.look.fo;
      lamp.position.set(r.position.x + fx * nose, r.position.y + 0.85, r.position.z + fz * nose), lamp.target.position.set(r.position.x + fx * (nose + 22), r.position.y - 0.3, r.position.z + fz * (nose + 22)), (lamp.intensity = 150 * smoothNight(world.night));
    }
    if (!stop) kick.car(-1, r, { v: Math.hypot(c.vx, c.vz), slip: c.slipR + c.slipF * 0.4, air: c.air, vx: c.vx, vz: c.vz, s: c.s, off: c.off ?? 0 }, dt);
    const want = c.boost ? 1 : 0;
    me.fire += (want - me.fire) * Math.min(1, dt * (want ? 12 : 6));
    if (me.fire > 0.005 || me.lit) burn(r, me.fire < 0.02 ? 0 : me.fire, t, reduced), (me.lit = me.fire >= 0.02);
    if (c.thr < 0.1 && (me.lastThr ?? 0) > 0.7 && c.rpm > c.spec.redline * 0.7) me.flameT = 0.12; // (lifting off at high revs)
    me.lastThr = c.thr;
    me.flameT = Math.max(0, me.flameT - dt);
    for (const f of ud.flames ?? []) (f.visible = !reduced && me.flameT > 0), f.visible && f.scale.set(1, 1, 0.6 + Math.random() * 0.8);
    if (camMode === 2) seatOf(sp.kmh, c, sNow, dt);
    snd.drive(me.spec, { rpm: c.rpm, thr: c.thr, kmh: sp.kmh, slip: c.slipR + c.slipF, boost: c.boostP, cut: c.shiftT > 0 });
    hudDrive(sp.kmh, c, sNow);
  } else ctl.nitro = false;
  // everyone else, as the server last saw them (~150 ms back, for smoothness)
  const view = sNow - 150, list = [];
  for (const [id, o] of others) {
    const p = sample(o, view, o.at ?? (o.at = {}));
    if (!p) continue;
    const s = T().nearest(p.x, p.z, o.hint ?? -1, tmpO);
    o.hint = s.i;
    // on the road under it, not at the height its last row said (between rows it would sink into a climb and float over a
    // drop); in the air, where it says. Pitched and banked with the road, its fronts turned and its body leaning as it corners
    const air = Boolean(p.f & 1), d0 = T().at(s.s ?? 0, tmpD), rel = p.ry - d0.yaw, u = Math.hypot(p.vx, p.vz), ud = o.root.userData;
    const want = air ? p.y : d0.y + (s.off ?? 0) * Math.tan(d0.bank) + rampLift(s.s ?? 0);
    o.y = o.y === undefined || Math.abs(want - o.y) > 6 ? want : air ? want : o.wasAir ? o.y + (want - o.y) * Math.min(1, dt * 14) : want;
    if (!air && Math.abs(want - o.y) < 0.02) o.wasAir = false;
    if (air) o.wasAir = true;
    o.root.position.set(p.x, o.y, p.z);
    o.root.rotation.set(air ? 0 : -Math.atan(d0.grade * Math.cos(rel)), p.ry, air ? 0 : -d0.bank * Math.cos(rel));
    const turn = dt > 0 ? Math.atan2(Math.sin(p.ry - (o.ry0 ?? p.ry)), Math.cos(p.ry - (o.ry0 ?? p.ry))) / dt : 0, soft = Math.min(1, dt * 7);
    (o.ry0 = p.ry), (o.turn = (o.turn ?? 0) + (Math.max(-2.5, Math.min(2.5, turn)) - (o.turn ?? 0)) * soft), (o.push = (o.push ?? 0) + (((u - (o.u0 ?? u)) / Math.max(dt, 0.001)) - (o.push ?? 0)) * soft * 0.6), (o.u0 = u);
    const lean = Math.max(-0.07, Math.min(0.07, u * o.turn * 0.0045)), nod = Math.max(-0.035, Math.min(0.035, -o.push * 0.0022));
    if (!reduced) ud.body?.rotation.set(nod, 0, lean);
    for (const k of ud.steer ?? []) if (k) k.rotation.y = Math.max(-0.5, Math.min(0.5, Math.atan((o.spec.look.wb * o.turn) / Math.max(u, 4))));
    ud.wheels?.forEach((w, j) => w && (w.rotation.x += (u / o.spec.look.rimR[j < 2 ? 0 : 1]) * dt));
    if (ud.beam) ud.beam.visible = world.night > 0.3;
    o.fire = (o.fire ?? 0) + ((p.f & 2 ? 1 : 0) - (o.fire ?? 0)) * Math.min(1, dt * 8);
    if (o.fire > 0.005 || o.lit) burn(o.root, o.fire < 0.02 ? 0 : o.fire, t, reduced), (o.lit = o.fire >= 0.02);
    const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
    if (d < 140) kick.car(id, o.root, { v: u, slip: Math.abs(p.vx * Math.cos(p.ry) - p.vz * Math.sin(p.ry)) * 1.2, air: Boolean(p.f & 1), vx: p.vx, vz: p.vz, s: s.s ?? 0, off: s.off ?? 0 }, dt);
    o.label.visible = d < 160;
    list.push({ id, spec: o.spec, kmh: u * 3.6, d, at: { x: p.x, y: p.y, z: p.z } });
  }
  snd.others(list.sort((a, b) => a.d - b.d).slice(0, 3));
  // the gantry's lights: one more each 0.6 s of the count, all out at GO
  const goAt = me?.goAt ?? S.race?.goAt;
  if (world.lights.length && goAt) {
    const left = (goAt - sNow) / 1000, lit = left > 3 || left <= 0 ? 0 : Math.min(5, Math.ceil((3 - left) / 0.6));
    world.lights.forEach((m, k) => m.color.set(k < lit ? "#ff2a2a" : left <= 0 && left > -1.2 ? "#36ff6a" : "#2a0a0a"));
    countdown(left);
  }
  // the camera: behind your car (or the leader's, watching), else a slow turn round the course
  cameraStep(dt, t);
  world.update(dt, t, camera, me ? me.c : null);
  kick.update(t);
  Space.listen?.(camera, me ? me.root : null);
  E.render(dt);
}
/** What your cockpit shows: its wheel, its lever and its gauges, from the car and the race. */
function seatOf(kmh, c, sNow, dt) {
  const g = me.gauge, v = S.race, mine = v?.racers.find((r) => r.id === S.seat);
  if (me.grip && !SEE.eyes) me.grip.drop();
  for (const h of inCar().hands) h.visible = !SEE.eyes; // (there your own are on it)
  inCar().update(dt, { steer: c.steer, speed: kmh, rpm: c.rpm, gear: c.gear, gas: c.thr, brake: c.brk, boost: c.boostP, nitro: g.nitroT > 0 ? g.nitroT / NITRO.burn : g.coolT > 0 ? 1 - g.coolT / NITRO.cool : 1, night: smoothNight(world.night), lap: mine ? Math.min(v.laps, mine.laps + 1) : 0, laps: v?.laps ?? 0, place: mine?.place ?? 0, cars: v?.racers.length ?? 0, time: lapT0 ? performance.now() - lapT0 : Math.max(0, sNow - (me.goAt || sNow)) });
}
function cameraStep(dt, t) {
  let car = null;
  if (me) car = chasePose(me.c, pose);
  else if (S.race && others.size) {
    const lead = S.race.racers.find((r) => others.has(r.id) && !r.result) ?? S.race.racers.find((r) => others.has(r.id));
    const o = lead && others.get(lead.id);
    if (o?.at) car = Object.assign(pose, { x: o.at.x, y: o.at.y, z: o.at.z, yaw: o.at.ry, speed: Math.hypot(o.at.vx, o.at.vz) });
  }
  const shot = hookOf("sendRacing")?.shot; // (playtests: the camera held where a look is wanted)
  if (shot) {
    const f = T().at(shot.s, {}), a = T().at((shot.s + (shot.ahead ?? 30)) % T().length, {}), x = f.x + f.rx * (shot.side ?? 0), z = f.z + f.rz * (shot.side ?? 0);
    camera.position.set(x, f.y + (shot.h ?? 3), z), camera.lookAt(shot.to ? new THREE.Vector3(...shot.to) : new THREE.Vector3(a.x + a.rx * (shot.aim ?? 0), a.y + (shot.up ?? 1.4), a.z + a.rz * (shot.aim ?? 0)));
  } else if (me && camMode === 2) driverView(inCar(), dt);
  else if (car) {
    // where the Sky Circuit puts you: in the seat over the car's middle (the first person's eyes are from there)
    rider.pos.set(car.x, car.y + CAR_SEAT.y, car.z);
    if (me) rider.vel.set(me.c.vx, me.c.vy, me.c.vz);
    else rider.vel.set(Math.sin(car.yaw) * car.speed, 0, Math.cos(car.yaw) * car.speed);
    rider.yaw = rider.state.yaw = me ? me.c.yaw : car.yaw;
    cam.chase(car);
    cam.setNitro(Boolean(me && me.gauge.nitroT > 0));
    cam.update(chasing ? dt : 0, t, rider, camIn, reduced);
    chasing = true;
    // never out past the barrier (a hairpin swings it behind the catch fence): in over the road's edge, still looking at the car
    const q = T().nearest(camera.position.x, camera.position.z, me?.c.hint ?? -1, tmpC), out = Math.abs(q.off) - (T().half - 0.35);
    if (out > 0 && out < 9) { const f = T().at(q.s, tmpD), k = -Math.sign(q.off) * out; (camera.position.x += f.rx * k), (camera.position.z += f.rz * k), camera.lookAt(cam.state.focus); }
    // never under the ground (a cutting, a hillside): up over it, still looking at the car
    const g = world.heightAt(camera.position.x, camera.position.z) + 1;
    if (camera.position.y < g) (camera.position.y = g), camera.lookAt(cam.state.focus);
  } else {
    // the room: a flight round the course, low over the road, the bends coming up ahead
    if (chasing) cam.chase(null), (chasing = false);
    const L = T().length, s = ((reduced ? 30 : 30 + t * 13) % L), f = T().at(s, {}), up = 5.2 + 3.2 * Math.sin(t * 0.11), side = Math.sin(t * 0.07) * T().half * 0.55, x = f.x + f.rx * side, z = f.z + f.rz * side, inside = world.ground.inTunnel(s) || world.ground.inTunnel(s + 26) || world.ground.inTunnel(s - 14);
    flight.y += ((inside ? 3 : up) - flight.y) * Math.min(1, dt * 1.4);
    const a = T().at((s + 34) % L, {});
    flight.to.lerp(flight.v.set(a.x, a.y + 2.2, a.z), flight.on ? Math.min(1, dt * 1.6) : 1), (flight.on = true);
    camera.position.set(x, f.y + flight.y, z);
    camera.lookAt(flight.to);
    const fov = camera.aspect < 0.8 ? 74 : 62;
    if (camera.fov !== fov) (camera.fov = fov), camera.updateProjectionMatrix();
  }
  // the speed lines: held while the nitro burns, dying away after
  lines = Math.max(0, lines - dt * 1.6);
  const burning = Boolean(me && me.gauge.nitroT > 0), sp = car?.speed ?? 0;
  const k = reduced || !me ? 0 : burning ? Math.max(lines, 0.6 + Math.min(0.3, sp / 100)) : lines * Math.min(1, sp / 12);
  const v = String(Math.round(k * 50) / 50);
  if (el.lines.style.opacity !== v) el.lines.style.opacity = v;
  el.lines.classList.toggle("on", k > 0);
  el.lines.classList.toggle("hot", burning);
}

// --- the screens ----------------------------------------------------------------------------------------------------------------
const root = document.getElementById("ui");
const el = {
  hud: h("div.rc-hud", { hidden: "" }),
  board: h("ol.rc-standings", { "aria-label": "Standings" }),
  count: h("div.rc-count", { "aria-live": "assertive", hidden: "" }),
  toast: h("div.gf-toast.gf-panel.rc-toast", { hidden: "", "aria-live": "polite" }),
  loading: h("div.rc-loading.gf-panel", { hidden: "" }),
  screen: h("div.rc-screen"),
  map: h("canvas.rc-map", { width: 180, height: 180, "aria-hidden": "true" }),
  speed: h("div.rc-speed"),
  lines: h("div.rc-lines", { "aria-hidden": "true" }),
};
root.append(el.lines, el.screen, el.hud, el.count, el.toast, el.loading);
let toastT = 0;
function toast(text, ms = 2600) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.toast.hidden = true), ms);
}
function card(...kids) {
  el.screen.dataset.mode = "card";
  el.screen.replaceChildren(h("div.gf-lobby.rc-lobby", {}, h("div.gf-lobby-card.gf-panel", {}, ...kids)));
}
/** The lobby or the ready room: a head, panes side by side (tabs on a phone) and a foot that stays in view (engine/lobbycard.js). */
function sheet(o) {
  el.screen.dataset.mode = "card";
  mountCard(el.screen, { ...o, wrap: "rc-lobby" });
}
// a card redrawn under a finger loses the tap (the button it went down on is gone): wait for it to lift
let pressing = false, drawLater = false;
addEventListener("pointerdown", () => (pressing = true), true);
const lifted = () => ((pressing = false), drawLater && ((drawLater = false), setTimeout(draw, 60))); // (after the click lands)
addEventListener("pointerup", lifted);
addEventListener("pointercancel", lifted);
function draw() {
  playing(racing()); // (no refresh onto a new build in the middle of it: engine/update.js)
  if (pressing && el.screen.dataset.mode === "card") return void (drawLater = true);
  const R = S.room, driving = me && S.race && (S.race.phase === "count" || S.race.phase === "race");
  el.hud.hidden = !(S.race && (driving || S.watching || R?.phase !== "room"));
  if (S.over && S.room?.phase === "over") return drawOver();
  if (driving) return el.screen.dataset.mode === "race" ? hud(true) : drawRace(); // (never under a finger: a pedal held stays held)
  if (R && S.race && R.phase !== "room") return drawWatch(R);
  if (R) return drawRoom(R);
  drawLobby();
}
const courseSel = (value, onchange, disabled = false) => {
  const s = h("select.sp-sel.rc-sel", { "aria-label": "The course", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(e.target.value) });
  for (const c of COURSES) s.append(h("option", { value: c.id, ...(c.id === value ? { selected: "" } : {}) }, `${c.emoji} ${c.name}`));
  return s;
};
const lapsSel = (value, onchange, disabled = false) => {
  const s = h("select.sp-sel.rc-sel", { "aria-label": "Laps", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(Number(e.target.value)) });
  for (const n of LAPS) s.append(h("option", { value: n, ...(n === value ? { selected: "" } : {}) }, `${n} lap${n > 1 ? "s" : ""}`));
  return s;
};
const npcSel = (n, level, onchange, disabled = false) => {
  const a = h("select.sp-sel.rc-sel", { "aria-label": "NPC racers", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(Number(e.target.value), level) });
  for (let k = 0; k <= NPC_MAX; k++) a.append(h("option", { value: k, ...(k === n ? { selected: "" } : {}) }, k ? `${k} NPC${k > 1 ? "s" : ""}` : "No NPCs"));
  const b = h("select.sp-sel.rc-sel", { "aria-label": "The NPCs' level", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(n, e.target.value) });
  for (const id of NPC_LEVEL_IDS) b.append(h("option", { value: id, ...(id === level ? { selected: "" } : {}) }, NPC_LEVELS[id].name));
  return [a, b];
};
function carPicker(onpick) {
  const sel = h("select.sp-sel.rc-sel", { "aria-label": "Your car", onchange: (e) => pick({ id: e.target.value, paint: carById(e.target.value).paint }) });
  for (const c of CARS) sel.append(h("option", { value: c.id, ...(c.id === myCar.id ? { selected: "" } : {}) }, c.name));
  const paints = h("div.rc-paints", { role: "group", "aria-label": "Paint" }, ...PAINTS.map((p, i) => h("button.rc-paint", { type: "button", "data-tip": `Paint your car ${p.name ?? `color ${i + 1}`}`, title: p.name ?? `Paint ${i + 1}`, "aria-label": p.name ?? `Paint ${i + 1}`, "aria-pressed": String(myCar.paint === i), style: `background:${p.c}`, onclick: () => pick({ id: myCar.id, paint: i }) })));
  function pick(c) {
    myCar = cleanCar({ ...c, mods: c.id === myCar.id ? myCar.mods : undefined });
    store.set(CAR, myCar);
    onpick?.(myCar);
    draw();
  }
  const S0 = carById(myCar.id);
  return h("div.gf-box", {}, h("h2", {}, "🏎️ Your car"), h("div.gf-row", {}, sel, h("span.gf-dim", {}, S0.cls ?? "")), paints);
}
let boards = null, span = "all"; // (the board's span: today, this week or all time: results/rank.js SPANS)
const pick = { laps: 3, npcs: 3, level: "normal" }; // the lobby's picks: they outlive a redraw (a board tab, a course tile)
async function loadBoards() {
  try {
    const r = await fetch(`/api/rh/meta/racing${NET}${NET ? "&" : "?"}span=${span}`, { credentials: "same-origin" });
    if (r.ok) (boards = await r.json()), !S.room && draw();
  } catch {}
}
function drawLobby() {
  el.hud.hidden = true;
  const err = (el.lobbyErr = h("p.gf-dim.gf-err", { "aria-live": "assertive" }));
  const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", value: asked });
  const join = (c = norm(code.value)) => {
    if (c.length !== CODE_LEN) return (err.textContent = CODE_WORDS);
    if (!S.connected) return (err.textContent = "Connecting… try again in a moment.");
    const saved = parties()[c];
    S.code = c;
    send({ op: "join", code: c, car: myCar, ...(saved ? { seat: saved.seat, token: saved.token } : {}) });
  };
  code.oninput = () => {
    const c = norm(code.value);
    if (code.value !== c) code.value = c;
    err.textContent = "";
  };
  code.onkeydown = (e) => e.key === "Enter" && (e.preventDefault(), join());
  code.onpaste = (e) => {
    const c = norm(e.clipboardData?.getData("text") ?? "");
    if (c.length !== CODE_LEN) return;
    e.preventDefault();
    code.value = c;
    join(c);
  };
  let course = store.get("send.racing.course", COURSE_IDS[0]);
  const { laps, npcs, level } = pick;
  if (!COURSE_IDS.includes(course)) course = COURSE_IDS[0];
  showCourse(course);
  const start = () => (S.connected ? send({ op: "new", course, ...pick, car: myCar }) : (err.textContent = "Connecting… try again in a moment."));
  // one tap to a race: your own party with the NPC racers on the grid (three if none were picked), ready at once
  const quick = () => (S.connected ? ((raceNow = true), send({ op: "new", course, ...pick, npcs: pick.npcs || 3, car: myCar })) : (err.textContent = "Connecting… try again in a moment."));
  const saved = Object.entries(parties()).sort((a, b) => b[1].at - a[1].at)[0];
  const tiles = h(
    "div.rc-courses",
    { role: "radiogroup", "aria-label": "The course" },
    COURSES.map((c) =>
      h(
        "button.rc-course",
        {
          type: "button", "data-tip": `Pick the ${c.name} course`, role: "radio", "aria-checked": String(c.id === course), title: c.blurb,
          onclick: (e) => {
            course = c.id;
            store.set("send.racing.course", c.id);
            showCourse(c.id);
            draw(); // (the race box and the board name the course)
            el.screen.querySelector('.rc-course[aria-checked="true"]')?.focus();
          },
        },
        h("span.rc-course-emoji", { "aria-hidden": "true" }, c.emoji),
        h("b", {}, c.name),
      ),
    ),
  );
  const info = h("p.gf-dim.gf-more", {}, `${courseOf(course).def.emoji} ${courseOf(course).def.name}: ${courseOf(course).def.blurb} Inspired by ${courseOf(course).def.place}.`);
  const [npcA, npcB] = npcSel(npcs, level, (n, l) => ((pick.npcs = n), (pick.level = l)));
  const rows = (boards?.courses ?? []).find((c) => c.id === course)?.board ?? [];
  sheet({
    id: "racing.lobby",
    head: [h("h1.gf-title", {}, "🏎️ Send Racing"), h("p.gf-dim", {}, "Ten tracks round the world, every lap judged by the server. Race the NPC racers now, or your Frens by party code.")],
    panes: [
      {
        id: "race",
        label: "🏁 Race",
        kids: [
          asked ? h("div.gf-box.gf-invite", {}, h("h2", {}, `You're invited to party ${asked}`), h("button.gf-btn.primary", { type: "button", "data-tip": "Join the party you were invited to", title: `Join your Fren's party ${asked}`, onclick: () => join(asked) }, `👥 Join party ${asked}`)) : "",
          saved && saved[0] !== asked ? h("div.gf-box", {}, h("h2", {}, `↩ Party ${saved[0]}`), h("div.gf-row", {}, h("button.gf-btn", { type: "button", "data-tip": "Go back to the party you left", title: `Back into party ${saved[0]}, where you left off`, onclick: () => join(saved[0]) }, `↩ Rejoin party ${saved[0]}`))) : "",
          h("div.gf-box", {}, h("h2", {}, `${courseOf(course).def.emoji} ${courseOf(course).def.name}`), h("div.gf-row", {}, lapsSel(laps, (n) => (pick.laps = n)), npcA, npcB)),
          h("div.gf-box.gf-partybox", {}, h("h2", {}, "👥 Race with Frens"), h("div.gf-row", {}, code, h("button.gf-btn", { type: "button", "data-tip": "Join the party with this code", title: "Join the party with this code", onclick: () => join() }, "Join")), h("p.gf-dim.gf-more", {}, "Got a Fren's code? Type it and tap Join."), h("p.gf-dim", {}, PARTY_LINE)),
          err,
        ],
      },
      { id: "course", label: "🗺️ Course", kids: [h("div.gf-box", {}, h("h2", {}, "🗺️ The course"), tiles, info)] },
      {
        id: "garage",
        label: "🏎️ Car & laps",
        name: "Your car and the best laps",
        kids: [
          carPicker(),
          h(
            "div.gf-box",
            {},
            h("h2", {}, `🏆 Best laps · ${courseOf(course).def.name}`),
            h("div.gf-row", { role: "group", "aria-label": "Which board" }, SPANS.map((t) => h(`button.gf-btn.sm${span === t.id ? ".primary" : ""}`, { type: "button", "data-tip": `The best laps ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}`, "aria-pressed": String(span === t.id), onclick: () => ((span = t.id), loadBoards()) }, t.name))),
            rows.length ? h("ol.gf-board", {}, rows.map((r) => h("li", {}, `${r.name} · ${fmt(r.ms)} (${carById(r.car)?.name ?? r.car})`))) : h("p.gf-dim", {}, span === "all" ? "No laps yet: Send IDs who race go on the board." : `No laps ${span === "today" ? "today" : "this week"} yet.`),
          ),
        ],
      },
    ],
    foot: [
      h("button.gf-btn.primary", { type: "button", "data-tip": "Race the NPC racers now", title: "Race the NPC racers on this course now, on your own (Frens can still join by the party's code)", onclick: quick }, "▶ Race now"),
      h("button.gf-btn", { type: "button", "data-tip": "Start a party and get a code to share", title: "Make a party and get a code to send your Frens", onclick: start }, "＋ Start a party"),
      h("a.gf-btn", { href: "/world", "data-tip": "Leave and go back to Sendy Universe", title: "Back to the 3D world", "aria-label": "Back to the Universe" }, brief("←", " Back to the Universe")),
    ],
  });
}
// what the party plays for: the same box in every game (party/stakes.js)
const stk = createStakeBox({ set: (kind, amount) => send({ op: "stake", kind, amount }), locked: () => send({ op: "locked", ready: true }), redraw: () => S.room && draw(), toast });
function drawRoom(R) {
  el.hud.hidden = true;
  const mine = R.members.find((p) => p.id === S.seat), host = R.host === S.seat && !S.watching;
  const say = h("p.gf-dim", { "aria-live": "polite" });
  const def = courseOf(R.course).def;
  const waiting = R.members.filter((p) => !p.ready || p.away).map((p) => (p.id === S.seat ? "you" : p.name));
  const stake = { stake: R.stake, stakes: R.stakes, host, guest: S.guest, blocked: S.stakesBlocked, inn: Boolean(mine?.locked), lockers: R.members.filter((p) => p.locked).length, code: R.code };
  const left = S.anyway == null ? null : Math.max(0, S.anyway - (performance.now() - S.anywayAt));
  const [npcA, npcB] = npcSel(R.npcs, R.level, (n, l) => send({ op: "set", npcs: n, level: l }), !host);
  sheet({
    id: "racing.room",
    head: [
      h("div.gf-row", {}, h("h1.gf-title", {}, "🏎️ Your party"), h("span.gf-code-big", { "aria-label": `Party code ${R.code.split("").join(" ")}` }, R.code), h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", title: "Copy the code to send to your Frens", onclick: () => copyCode(R.code, (t) => (say.textContent = t)) }, "📋 Copy code"), inviteButton(R.code, { className: "gf-btn sm" }), lockOf({ locked: R.locked, host, onLock: (on) => send({ op: "lock", on }) })),
      h("p.gf-dim.gf-aside", {}, `Frens join with the code, up to ${R.max} racers. The race starts when everyone here is ready.`),
      say,
    ],
    panes: [
      {
        id: "racers",
        label: "👥 Racers",
        kids: [
          h("ul.gf-room", {}, R.members.map((p, i) => h("li", {}, h("span.rc-dot", { style: `background:${COLORS[i % COLORS.length]}` }), h("span.gf-room-name", {}, `${p.id === S.seat ? `${p.name} (you)` : p.name}${p.id === R.host ? " · host" : ""}`, h("small.sp-sendid", {}, ` ${carById(p.car?.id)?.name ?? ""}${p.guest ? " · guest" : ""}`)), h(`span.gf-room-state${p.away ? ".away" : p.ready ? ".ok" : ""}`, {}, p.away ? "Reconnecting…" : p.ready ? "✓ Ready" : "Not ready yet")))),
          S.watching ? "" : stk.box(stake),
          R.npcs ? h("p.sp-npc", {}, `${R.npcs} NPC racer${R.npcs > 1 ? "s" : ""} (${NPC_LEVELS[R.level]?.name ?? R.level}) fill the grid's empty boxes`) : "",
          R.last ? h("p.gf-dim", {}, `Last race: ${R.last.rows.slice(0, 3).map((r) => `${r.place}. ${r.name}${r.result?.ms ? ` ${fmt(r.result.ms)}` : ""}`).join(" · ")}`) : "",
        ],
      },
      {
        id: "setup",
        label: "⚙️ Race",
        name: "The race",
        kids: [
          h("div.gf-box", {}, h("h2", {}, `${def.emoji} ${def.name}`), h("p.gf-dim.gf-aside", {}, `${def.blurb} Inspired by ${def.place}.`), h("div.gf-row", {}, courseSel(R.course, (v) => send({ op: "set", course: v }), !host), lapsSel(R.laps, (n) => send({ op: "set", laps: n }), !host), npcA, npcB, host ? "" : h("span.gf-dim", {}, "(the host picks)"))),
          S.watching ? h("p.gf-dim", {}, "You're watching this party (it's full).") : "",
        ],
      },
      S.watching ? null : { id: "car", label: "🏎️ Car", name: "Your car", kids: [carPicker((c) => send({ op: "car", car: c }))] },
    ],
    foot: [
      h("p.gf-dim", { "aria-live": "polite" }, waiting.length ? `Waiting for ${waiting.join(", ")} to be ready.${left != null ? left > 0 ? ` You can start without them in ${Math.ceil(left / 1000)} s.` : " You can start without them now." : ""}` : stk.staked(stake) && R.members.length < 2 ? "You're in. Share the code with a Fren to race." : "Everyone's ready: starting…"),
      ...(S.watching
        ? [h("button.gf-btn", { type: "button", "data-tip": "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave")]
        : [
            stk.button(stake) ?? h("button.gf-btn.primary.gf-ready", { type: "button", "data-tip": "Tell the party you are ready to race", title: "The race starts when everyone in the party is ready", "aria-pressed": String(Boolean(mine?.ready)), onclick: () => send({ op: "ready", ready: !mine?.ready }) }, mine?.ready ? "✓ Ready · tap to undo" : "✋ I'm ready"),
            mine?.ready && left != null ? h("button.gf-btn", { type: "button", "data-tip": "Start the race without the players who are not ready", title: "Start the race with the ones who are ready; the rest can start late", ...(left > 0 ? { disabled: "", "aria-disabled": "true" } : {}), onclick: () => send({ op: "anyway" }) }, left > 0 ? `Start anyway (${Math.ceil(left / 1000)} s)` : "▶ Start anyway") : "",
            h("button.gf-btn", { type: "button", "data-tip": "Leave the party and go back to the lobby", title: "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave party"),
          ]),
    ],
  });
}
// the room's countdown to Start anyway ticks on screen
setInterval(() => S.room?.phase === "room" && S.anyway != null && !document.querySelector("select:focus") && drawRoom(S.room), 1000);
function drawWatch(R) {
  const mineIn = S.race?.racers.some((r) => r.id === S.seat);
  el.screen.dataset.mode = "watch";
  el.screen.replaceChildren(
    h(
      "div.rc-watch.gf-panel",
      {},
      h("b", {}, mineIn ? "🏁 You're home: watching the rest" : `🏁 ${R.code}: a race is on`),
      !mineIn && !S.watching ? h("button.gf-btn.primary", { type: "button", "data-tip": "Join the race now with a late start", title: "Start from the grid now, on your own count (you race the course, not for the win)", onclick: () => send({ op: "ready", ready: true }) }, "✋ Race now (late start)") : "",
      h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the party and go back to the lobby", onclick: () => send({ op: "leave" }) }, "Leave party"),
    ),
  );
  hud(true);
}
function drawRace() {
  el.screen.dataset.mode = "race";
  el.screen.replaceChildren(
    h("div.rc-tools", {}, h("button.gf-btn.sm", { type: "button", "data-tip": "Put your car back on the road (R)", title: "Back on the road (R)", "aria-label": "Back on the road", onclick: backOnRoad }, "↺"), h("button.gf-btn.sm", { type: "button", "data-tip": "Change the camera view (C)", title: "Camera (C)", "aria-label": "Change the camera", onclick: () => setCam((camMode + 1) % 3) }, "🎥"), h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the race", title: "Leave the race", "aria-label": "Leave the race", onclick: () => confirm("Leave the race? You can come back to your party with its code.") && send({ op: "leave" }) }, "✕")),
    coarse ? h("div.rc-touch", {}, h("div.rc-steer", {}, pedal("left", "◀", "left"), pedal("right", "▶", "right")), h("div.rc-pedals", {}, nitroButton(), pedal("brake", "BRAKE", "brake"), pedal("gas", "GAS", "gas"))) : h("div.rc-keys.gf-dim", {}, "W/↑ gas · S/↓ brake · A D steer · W W nitro · Space handbrake · R road · C camera"),
  );
  hud(true);
}
function drawOver() {
  const L = S.over, won = L.winner === S.seat;
  const left = Math.max(0, 14 - (performance.now() - S.overAt) / 1000);
  card(
    h("h1.gf-title", {}, won ? "🏆 You win!" : `🏁 ${L.rows.find((r) => r.id === L.winner)?.name ?? "Nobody"} wins`),
    h("ol.rc-results", {}, L.rows.map((r) => h(`li${r.id === S.seat ? ".me" : ""}`, {}, h("b", {}, `${r.place}. ${r.name}${r.npc ? " 🤖" : ""}${r.late ? " (late start)" : ""}`), h("span", {}, r.result?.ms ? `${fmt(r.result.ms)}${r.result.jump ? " (+5 s jump start)" : ""}` : r.result?.dnf ? `out (${r.result.dnf})` : "—"), h("small", {}, r.best ? `best lap ${fmt(r.best)}` : "")))),
    h("p.gf-dim", {}, S.again ? "You're in for the next race: it starts as soon as everyone taps Play again." : `Back to your party's room in ${Math.ceil(left)} s, for a rematch.`),
  );
}
// --- the HUD -----------------------------------------------------------------------------------------------------------------
let hudKey = "";
function hud(force = false) {
  const v = S.race;
  if (!v) return;
  const key = JSON.stringify(v.racers.map((r) => [r.id, r.place, r.laps, r.result?.ms ?? r.result?.dnf ?? 0, r.away ? 1 : 0]));
  if (!force && key === hudKey) return;
  hudKey = key;
  // (a phone shows the leader and who's round you: "near")
  const mine = v.racers.findIndex((r) => r.id === S.seat), from = Math.max(1, Math.min((mine < 0 ? 1 : mine) - 1, v.racers.length - 3));
  el.board.replaceChildren(...v.racers.slice(0, 8).map((r, i) => h(`li${r.id === S.seat ? ".me" : ""}${i === 0 || (i >= from && i < from + 3) ? ".near" : ""}`, {}, h("span", {}, `${r.place}`), h("b", {}, `${r.name}${r.npc ? " 🤖" : ""}${r.away ? " ⏸" : ""}`), h("small", {}, r.result?.ms ? fmt(r.result.ms) : r.result?.dnf ? "out" : `L${Math.min(v.laps, r.laps + 1)}`))));
  if (!el.hud.contains(el.board)) el.hud.replaceChildren(h("div.rc-top.gf-panel", {}, h("div.rc-pos"), h("div.rc-lap"), h("div.rc-time")), el.board, el.map, el.speed);
  drawMap();
}
let gaugeWas = "", clockAt = 0;
function hudDrive(kmh, c, sNow) {
  const v = S.race;
  if (!v || el.hud.hidden) return;
  const mine = v.racers.find((r) => r.id === S.seat);
  const goAt = me.goAt ?? v.goAt, ms = sNow - goAt;
  const top = el.hud.querySelector(".rc-top");
  if (top && mine) {
    put(top.children[0], `P${mine.place}/${v.racers.length}`);
    put(top.children[1], mine.result ? "Finished" : `Lap ${Math.min(v.laps, mine.laps + 1)}/${v.laps}`);
    // (over your wrist in VR it's drawn anew each time it says something else: ten times a second is plenty there)
    const now = performance.now();
    if (!SEE.on || mine.result || !(ms > 0) || now - clockAt > 95) (clockAt = now), put(top.children[2], `${ms > 0 ? fmt(mine.result?.ms ?? ms) : "0:00.00"}${bestLap ? ` · best ${fmt(bestLap)}` : ""}`);
  }
  // the nitro gauge as the Universe's: burning (draining), charging (filling), ready (full); a shake for "not yet"
  const g = me.gauge, state = g.nitroT > 0 ? "active" : g.coolT > 0 ? "cool" : "ready", k = state === "active" ? g.nitroT / NITRO.burn : state === "cool" ? 1 - g.coolT / NITRO.cool : 1;
  if (!el.speed.firstChild) el.speed.append(h("b"), h("small"), h("i"));
  const [fast, word, fill] = el.speed.children, full = k.toFixed(2);
  put(fast, `${Math.round(kmh)}`), put(word, `km/h · ${c.gear > 0 ? `gear ${c.gear}` : c.gear < 0 ? "R" : "N"}`);
  const btn = el.screen.querySelector(".rc-pedal.nitro");
  if (gaugeWas !== `${full}${state}` || (btn && btn.dataset.state !== state)) {
    gaugeWas = `${full}${state}`;
    fill.style.width = `calc((100% - 20px) * ${full})`;
    el.speed.dataset.nitro = state;
    if (btn) (btn.dataset.state = state), btn.style.setProperty("--k", full);
  }
  flag(el.speed, "no", performance.now() - gaugeNo < 300);
  if ((performance.now() | 0) % 4 === 0) drawMap();
}
let mapPts = null, mapFor = null, mapLine = null, mapPx = 0;
addEventListener("resize", () => (mapPx = 0));
function drawMap() {
  if (!K) return;
  const cv = el.map, g = cv.getContext("2d"), Tt = T();
  // (as many dots as the screen has there: 180 × 180 of its own are the drawing's, whatever size it's shown)
  if (!mapPx && cv.clientWidth) (mapPx = Math.round(cv.clientWidth * Math.min(3, devicePixelRatio || 1))), cv.width !== mapPx && (cv.width = cv.height = mapPx);
  g.setTransform(cv.width / 180, 0, 0, cv.height / 180, 0, 0);
  if (mapFor !== K.id) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < Tt.N; i++) (x0 = Math.min(x0, Tt.X[i])), (x1 = Math.max(x1, Tt.X[i])), (z0 = Math.min(z0, Tt.Z[i])), (z1 = Math.max(z1, Tt.Z[i]));
    const sc = 160 / Math.max(x1 - x0, z1 - z0);
    mapPts = { x0, z0, sc, ox: (180 - (x1 - x0) * sc) / 2, oz: (180 - (z1 - z0) * sc) / 2 };
    mapFor = K.id;
    mapLine = null;
  }
  const P = (x, z) => [mapPts.ox + (x - mapPts.x0) * mapPts.sc, mapPts.oz + (z - mapPts.z0) * mapPts.sc];
  if (!mapLine) {
    mapLine = new Path2D();
    for (let i = 0; i < Tt.N; i += 3) mapLine[i ? "lineTo" : "moveTo"](...P(Tt.X[i], Tt.Z[i]));
    mapLine.closePath();
  }
  g.clearRect(0, 0, 180, 180);
  g.lineWidth = 5;
  g.strokeStyle = "rgba(255,255,255,0.85)";
  g.lineJoin = "round";
  g.stroke(mapLine);
  const st = P(Tt.X[0], Tt.Z[0]);
  g.fillStyle = "#ffb340";
  g.fillRect(st[0] - 4, st[1] - 4, 8, 8);
  for (const [id, o] of others) {
    if (!o.at) continue;
    const info = S.race?.racers.find((r) => r.id === id);
    g.fillStyle = info?.npc ? "#ffb340" : COLORS[Math.abs(id) % COLORS.length];
    g.beginPath();
    g.arc(...P(o.at.x, o.at.z), 4, 0, 7);
    g.fill();
  }
  if (me) {
    g.fillStyle = "#c6f000";
    g.strokeStyle = "#0a0f0b";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(...P(me.c.x, me.c.z), 6, 0, 7);
    g.fill();
    g.stroke();
  }
}
let countWas = null;
function countdown(left) {
  const show = left > -1.2 && left < 3.2 && (me || S.race);
  const text = left > 3 ? "" : left > 0 ? String(Math.ceil(left)) : left > -1.2 ? "SEND IT!" : "";
  hide(el.count, !show || !text);
  if (text !== countWas) (countWas = text), (el.count.textContent = text);
}

// --- off we go ----------------------------------------------------------------------------------------------------------------
connect();
if (asked && parties()[asked]) S.code = asked; // (a reload: the hello rejoins it)
draw();
loadBoards();
showCourse(asked ? COURSE_IDS[0] : store.get("send.racing.course", COURSE_IDS[0]));
requestAnimationFrame(frame);
// for playtests, on a test server only (testhooks.js): the page's state
expose("sendRacing", {
  S, get me() { return me; }, get K() { return K; }, get world() { return world; }, send, others, keys, ctl, cam, camera, auto: false, autoNitro: false, tier: TIER,
  info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }),
  show: showCourse, engine: E,
  /** The car the next photo has. */
  car: (o) => (myCar = cleanCar(o)),
  /** A photo of a course: your car parked (or driven, with auto) `s` m round it, nothing sent to the server. */
  async preview(id, s = 60, off = 0, view = 0) {
    await showCourse(id);
    stopDriving();
    const f = T().at(s, {}), spec = carById(myCar.id) ?? CARS[0], c = createCar(spec, { x: f.x + f.rx * off, y: f.y, z: f.z + f.rz * off, yaw: f.yaw });
    Object.assign(c, { s, padT: 0 });
    const root = carModel(spec.id, myCar.paint, myCar.mods);
    root.traverse((o) => o.isMesh && (o.castShadow = true));
    wrapVehicle(root, myWrapKey);
    scene.add(root);
    me = { c, root, spec, knocked: new Set(), sentAt: 0, fire: 0, gauge: { nitroT: 0, coolT: 0 }, inp: carInput(), goAt: 0, lit: false, done: false, flameT: 0, preview: true };
    setCam(view);
    return true;
  },
});
