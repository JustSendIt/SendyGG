// Send Skiing's page (UNIVERSE.md §4 "Send Skiing"): /skiing, ski races by party code on ten courses from green to
// double black (courses.js), played the way Send Racing, Send Sports, Send Golf and the Colosseum are.
// - The lobby: Join a Fren's party (one code box: any case, spaces; an invite's Join comes straight in), ↩ Rejoin a
//   party you were in, or Start a party (the course, NPC skiers and their level); skis or a snowboard (your own gear
//   from the Sendy Ski Lodge); each course's best times.
// - The party's room: its code, the course drawn behind it, everyone and Ready, the host's choices;
//   the race starts when everyone is ready, or (after a while) without the ones who aren't (Start anyway). Mid-race,
//   Ready starts you from the top at once, on your own clock (late).
// - The drop: before every race a helicopter flies everyone up, hovers over the start and sets them down in their
//   places, then banks away (heli.js; the server gives it its time, so every page shows it together); then the count.
//   Any key or tap gives you the race's own camera at once.
// - The race: you ski here exactly as you do at the resort in Sendy Universe (meta/ski/ride.js, untouched: the same
//   carving, tuck, snowplough, jumps and crashes, on skis or a board), as the Sendling you chose, in your own ski gear;
//   every move goes to the server, which judges the gates and the line (game/meta/skiing.mjs). On a hill the only way is
//   down: 6 m back up from the furthest down you've been, no more (downhill.js; the world's own mountains have no limit). Ski between each gate's
//   two flags: a missed gate adds 2 seconds, more than half missed is no time. Everyone else as the server last saw
//   them; the count, your place, gates, time and speed, the hill's map; then the times and the winner, and the room.
// - Nordic (nordic.js): on the Nordic Sprint and the Biathlon W pushes along the flat and up the climbs, and Space (or
//   SPRINT) sprints while your legs have it (the Legs bar). At a biathlon's range, stop on the mat: the sights come up,
//   A/D/W/S (or the pads) aim, Space (or FIRE) shoots, five times; then you ski on. A miss adds 10 seconds.
// - Controls (the resort's): A/D or ←/→ carve, W/↑ tuck (and push off at the start), S/↓ snowplough, Space jump, E grab
//   in the air, R back on the course, C the camera; a pad (left stick, A jump, X grab, B back on the course); on a
//   phone, ◀ ▶ and TUCK, BRAKE and JUMP buttons.
import { SEE, keyed } from "../vr/see.js";
import { VP } from "../vr/prefs.js";
import * as THREE from "three";
import { COURSES, COURSE_IDS, GROUPS, LEVELS, MOGUL_RULES, PARK_RULES, RULES, countTurn, courseCard, courseOf, featureAt, finishAt, judgeGates, onCourse, parkScore } from "./courses.js";
import { SKIER_LEVELS, SKIER_LEVEL_IDS, createSkier, flank, jumpInput, nordicInput, parkInput, skateInput, skierInput, sledInput } from "./npc.js";
import { SKATE, createLaps, createSkate, lapOf, lapStep, resumeLaps } from "./skate.js";
import { SHEET, SIDES, TEAM, TEE_WEIGHT, createStand } from "./curling.js";
import { SLEDS, createSled, sledFlags } from "./sled.js";
import { RUNNERS, SEAT, sledMesh } from "./sledview.js";
import { MOTORS, createMotor, motorInput } from "./motor.js";
import { MACHINE_TINTS, RIDE_SEAT, machineModel } from "./motorview.js";
import { HILL, createJump, judgeSeed, jumpFlags, jumpPoints, jumpStep, styleOf } from "./jump.js";
import { RANGE, createLegs, createShooting, hitsOf, nordicStep, rangeStep, seedOf, shoot, swayAt } from "./nordic.js";
import { createDown, faceDown, holdDown, isDownhill } from "./downhill.js";
import { skiSteps } from "./scene.js";
import { raise } from "../engine/breath.js";
import { createEngine } from "../meta/engine.js";
import { createCinema } from "../engine/cinema.js";
import { createSkiSound } from "./sound.js";
import { createWeight } from "./weight.js";
import { DROP, createHeli, dropPlan } from "./heli.js";
import { RAIL, SKI, createRide } from "../meta/ski/ride.js";
import { createGearRig } from "../meta/ski/gear.js";
import { cleanGear, defaultGear } from "../meta/ski/resort.js";
import { createAvatar } from "../meta/avatar.js";
import { colorsOf, dressAvatar } from "../meta/sendlings/dress.js";
import { chosenLook } from "../meta/sendlings/chosen.js";
import { Chip } from "../meta/sounds.js";
import { SKIING as WORD } from "../routes.js";
import { showResults } from "../results/sheet.js";
import { celebrate, warmCelebrate } from "../engine/celebrate.js";
import { callOut, endLineUp, firstTime, showLineUp } from "../engine/broadcast.js";
import { brief, lockOf, mountCard } from "../engine/lobbycard.js";
import { skiingSheet } from "../results/games.js";
import { SPANS } from "../results/rank.js";
import { PARTY_LINE, createStakeBox } from "../party/stakes.js";
import { Space } from "../sfx.js";
import { elsewhereHref, goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { cupHere } from "../party/cuppass.js";
import { dropGame, holdCard, keepAlive, keepGame, keptGame, playing } from "../engine/rejoin.js";
import { Zen } from "../engine/zen.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";
import { airBlend, airLook, airTurns } from "./aircam.js";
import { expose, hookOf } from "../testhooks.js";
import { pin as clamp, round2, wrapAngle } from "../helpers.js";
import { crisp } from "../crisp.js";
import { flag, hide, put } from "../onpage.js";

// the score (engine/zen.js): the mountain's own, calm in the lobby, up while you race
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
const smooth01 = (k) => ((k = clamp(k, 0, 1)), k * k * (3 - 2 * k));
const asked = cupHere()?.party ?? norm(new URLSearchParams(location.search).get("party") ?? ""); // (a tournament's game, a reload of it too: its party)
const QUALITY = new URLSearchParams(location.search).get("quality");
const coarse = matchMedia("(pointer: coarse)").matches;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const COLORS = ["#9ee81f", "#ffffff", "#36d1ff", "#ffb300", "#c6f000", "#ff7a3d", "#a78bff", "#5ce1e6"];
const NPC_MAX = RULES.slots - 1;
const markOf = (c) => LEVELS[c.level]?.mark ?? "";
// a park event (tricks for points, not gates against the clock: courses.js PARK_EVENTS), and a score as it's written
const isPark = (c) => c?.event === "park";
// curling: two sides of four (the start's odd places and its even ones), a stone's handle in its side's color; the stones
// as the server last said (two words on them, to draw between); your broom, your weight and your turn
const sideOf = (id) => (S.race?.racers.find((r) => r.id === id)?.slot ?? 0) % 2;
// (a first stone thrown as it stands is light and on the middle line: it curls off into the house's edge, and the
// broom and the weight are yours to find)
const CURL_FIRST = { aim: 0, v: TEE_WEIGHT * 0.975, turn: 1 };
const curl = { prev: null, now: null, sweep: false, live: null, ...CURL_FIRST, sent: "", sweeping: false, grabWas: false, key: "", cast: new Map(), castKey: "" };
const pts = (n) => Math.round(n ?? 0).toLocaleString("en-US");
const FORMAT_NOTE = { features: "Your best trick on each rail, box and kicker counts.", air: `Your ${PARK_RULES.airBest} best tricks count, and they can't be the same one.`, pipe: `Your ${PARK_RULES.pipeHits} best hits count: go high and land clean.`, moguls: `Swing your skis left and right through the bumps: each turn scores, up to ${MOGUL_RULES.turnMax}. Your best trick on each air and a fast clock score too.` };

// --- saved: the parties you're in (rejoin), skis or a board ---------------------------------------------------------------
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
const PARTIES = "send.skiing.parties", RIDE = "send.skiing.ride", COURSE = "send.skiing.course";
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
// your ski gear: the resort's own (a Send ID's from the server, a guest's from this browser: the Sendy Ski Lodge sets it;
// nothing here changes it), on skis or a board as you pick here
let myLook = null, myColors = null;
let myGear = cleanGear(store.get("meta3d.skiGear", null) ?? {}, {}) ?? defaultGear({});
const rideWas = store.get(RIDE, null);
if (rideWas === "ski" || rideWas === "board") myGear.ride = rideWas;
const gearReady = (async () => {
  myLook = await chosenLook().catch(() => null);
  myColors = myLook ? await colorsOf({ sendling: myLook }).catch(() => null) : null;
  let own = null;
  try {
    const r = await fetch(`/api/rh/meta/ski${NET}`, { credentials: "same-origin", headers: { accept: "application/json" } });
    own = r.ok ? (await r.json())?.me?.gear ?? null : null;
  } catch {}
  const ride = myGear.ride;
  myGear = cleanGear(own ?? store.get("meta3d.skiGear", null) ?? {}, myColors ?? {}) ?? defaultGear(myColors ?? {});
  if (store.get(RIDE, null)) myGear.ride = ride;
})();

// --- the renderer -----------------------------------------------------------------------------------------------------------
const E = createEngine(document.getElementById("skiing"), { quality: QUALITY }), { canvas, renderer, scene, camera } = E;
canvas.setAttribute("aria-label", "The ski course");
const TIER = E.tier, light = createCinema(E, { mood: "day", reach: 74 });
camera.near = 0.3;
camera.far = 12000;
const lens = () => ((camera.aspect = innerWidth / innerHeight), (camera.fov = camera.aspect < 0.8 ? 76 : 64), camera.updateProjectionMatrix());
addEventListener("resize", lens);
lens();
const snd = createSkiSound();

// --- the course on screen ---------------------------------------------------------------------------------------------------
let world = null, K = null, loading = null, turn = 0;
// the helicopter and its drop on this course (heli.js), and the race whose drop you've skipped the film of
let heli = null, plan = null, filmSkip = 0, filmOn = false;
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
  stopSkiing();
  for (const o of others.values()) dropSkier(o);
  others.clear();
  K = courseOf(id);
  const up = await raise(skiSteps({ E, light, K }), go);
  if (!up) return;
  world = up;
  plan = dropPlan(K, world.surfaceAt);
  heli ??= createHeli({ tier: TIER });
  if (!heli.root.parent) scene.add(heli.root);
  heli.root.visible = false;
  loading = null;
  camSet = false;
  el.loading.hidden = true;
  if (S.race && S.race.course !== id) return showCourse(S.race.course);
  if (S.race) onRace({ race: S.race });
}

// --- the socket -------------------------------------------------------------------------------------------------------------
const S = { you: null, name: "Guest", guest: true, seat: null, code: null, room: null, race: null, anyway: null, anywayAt: 0, connected: false, offset: 0, watching: false, over: null, overAt: 0, again: false };
let net = null, raceNow = false; // (raceNow: "Race now" was tapped: ready as soon as the party is made)
// Your place is kept till the race is over (engine/rejoin.js, meta/keep.mjs): the socket comes back by itself and the hello
// takes the seat up again, after a reload too; while this page is cut off, or the race waits for someone, you stand still.
function connect() {
  net = keepAlive({
    url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/skiing${NET}`,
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
      const kept = keptGame("skiing")?.code, code = S.code ?? (kept && (!asked || asked === kept) ? kept : null), saved = code ? parties()[code] : null;
      if (code && saved) send({ op: "join", code, seat: saved.seat, token: saved.token, back: true, gear: myGear });
      else if (!code && asked && invitedTo(asked)) (S.code = asked), send({ op: "join", code: asked, gear: myGear }); // (an invite's Join: straight in)
      draw();
      return;
    }
    case "seat":
      S.code = m.code;
      S.seat = m.seat;
      keepSeat(m.code, m.seat, m.token);
      keepGame({ game: "skiing", code: m.code, seat: m.seat, token: m.token });
      if (asked && location.search) history.replaceState(null, "", `/${WORD}`);
      return;
    case "gone": {
      // the seat isn't there any more: the race was over, or called off, while this page was away
      const was = racing();
      dropSeat(m.code);
      dropGame("skiing", m.code);
      onMsg({ op: "room", room: null });
      return was ? toast("That race is over: it ended while you were away.") : undefined;
    }
    case "room": {
      if (!m.room) dropGame("skiing"), holdCard(null);
      S.room = m.room;
      S.watching = Boolean(m.watching);
      S.anyway = m.anyway ?? null;
      S.anywayAt = performance.now();
      if (!m.room) {
        if (S.code) dropSeat(S.code);
        Object.assign(S, { code: null, seat: null, race: null, over: null });
        stk.reset();
        stopSkiing();
        for (const o of others.values()) dropSkier(o);
        others.clear();
      } else {
        S.code = m.room.code;
        showCourse(S.race?.course ?? m.room.course);
        if (m.room.phase === "room") {
          S.race = null;
          stopSkiing();
          for (const o of others.values()) dropSkier(o);
          others.clear();
          world?.reset();
        }
        // Race now: your own party against the NPC skiers, ready at once (the count starts; Frens can still join it)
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
    case "stones":
      // curling: the stones that are sliding (ten words a second), and where they lie at rest
      if (K?.curl) (curl.prev = m.rest ? null : curl.now), (curl.now = { t: m.t, rows: m.rows }), (curl.sweep = Boolean(m.sweep));
      return;
    case "knock":
      if (K?.curl) Chip.play(m.v > 2.5 ? "skrCrash" : "skrGate"); // (stone on stone: a click, or a crack)
      return;
    case "gate":
      // the server's word on a gate (yours): it repaints the gate if this page saw it otherwise
      world?.gate(m.i, m.ok ? "made" : "missed", me?.lane ?? 0);
      if (me) me.missed = m.missed;
      return;
    case "home": {
      const mine = m.id === S.seat;
      if (m.score != null) toast(`${mine ? "🏁 Your run:" : `🏁 ${m.name}:`} ${pts(m.score)} points`);
      else toast(`${mine ? "🏁 You're home in" : `🏁 ${m.name}:`} ${fmt(m.ms)}${m.missed ? ` (${m.missed} gate${m.missed > 1 ? "s" : ""} missed)` : ""}`);
      return;
    }
    case "trick":
      // the server's word on a trick (yours): what it's worth as its moves bear out, and the run's score with it
      // (its points for that trick are this page's too from here on, so the score up top and the board's row agree)
      if (me) {
        const mine = me.tricks.find((x) => !x.said && x.f === m.f) ?? me.tricks.find((x) => !x.said);
        if (mine) (mine.said = true), (mine.pts = m.ok ? m.pts : 0);
        me.score = m.score;
      }
      if (me && !m.ok) flash("That one didn't count", false);
      hud(true);
      return;
    case "did":
      return toast(`🔥 ${m.name}: ${m.label} · ${pts(m.pts)}`, 2600);
    case "shot":
      // the server's word on a shot: its count of the range's targets, and what the shooting has cost so far
      if (me?.shoot[m.r]) {
        const b = me.shoot[m.r];
        (b.shots = Math.max(b.shots, m.shots)), (b.down = m.down), (me.pen = m.pen ?? me.pen);
        if (b.shots >= RANGE.shots) b.done = true;
        world?.targets(b.i, b.down);
        if (me.at === b) rangeUi(b.done ? (me.at = null) : b);
      }
      return;
    case "snap":
      if (me) {
        me.ride.place(m.p[0], m.p[1], m.p[2], m.ry ?? 0, 0);
        if (me.down) me.down.low = m.low ?? m.p[2];
        if (K.hill) (me.J = createJump()), m.p[2] > K.hill.lip - K.hill.table && (me.J.phase = "out");
        if (m.reset) (me.next = K.gates.findIndex((g) => g.z > m.p[2])), me.next < 0 && (me.next = K.gates.length), toast("↺ Back on the course");
      }
      return;
    case "over":
      holdCard(null);
      S.over = m.last;
      S.overAt = performance.now();
      draw();
      // the results screen (results/sheet.js): the order, each time and its missed gates, the XP each got
      S.results = showResults({
        stakes: m.last.stakes ?? null,
        ...skiingSheet(m.last, { sides: SIDES, you: S.seat, members: S.room?.members ?? [], courseName: COURSES.find((c) => c.id === m.last.course)?.name ?? "" }),
        board: {
          title: `🏆 Best ${m.last.event === "park" ? "scores" : "times"} · ${COURSES.find((c) => c.id === m.last.course)?.name ?? "this course"}`,
          empty: m.last.event === "park" ? "No scores on the board yet: Send IDs who ride go on it." : "No times on the board yet: Send IDs who race go on it.",
          rows: fetch(`/api/rh/meta/skiing${NET}${NET ? "&" : "?"}span=all`, { credentials: "same-origin" })
            .then((r) => r.json())
            .then((b) => ((b.courses ?? []).find((c) => c.id === m.last.course)?.board ?? []).map((r) => ({ name: r.name, value: r.score != null ? pts(r.score) : fmt(r.ms), you: !S.guest && r.name === S.name }))),
        },
        // (Play again is one tap: the next race starts when everyone has tapped it: meta/skiing.mjs)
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

// --- the skiers ---------------------------------------------------------------------------------------------------------------
const N3 = [0, 1, 0];
const stoneGrip = new THREE.Object3D(); // (curling: the handle of the stone in the thrower's hand)
const BROOM = { up: new THREE.Vector3(0, 1, 0), head: new THREE.Vector3(), way: new THREE.Vector3() };
/** Curling: what a computer player wears, in their side's colors (a person keeps their own; everyone's broom is their side's). */
const CURLERS = [
  { suit: { color: "#1f5a30", color2: "#9ee81f", trim: "#9ee81f" }, helmet: { color: "#9ee81f", color2: "#14170f" }, goggles: { frame: "#14170f" } },
  { suit: { color: "#f4f6f0", color2: "#2c3442", trim: "#2c3442" }, helmet: { color: "#f4f6f0", color2: "#2c3442" }, goggles: { frame: "#2c3442" } },
];
/** A skier on the snow: the avatar (a Sendling's look, or colours), its ski gear on. */
function makeSkier({ look = null, colors = null, gear = null, shadows = true, n = 0 } = {}) {
  const av = createAvatar({ colors, shadows });
  const o = { av, rig: null, gear: cleanGear(gear ?? {}, colors ?? {}) ?? defaultGear(colors ?? {}), gone: false, tumble: 0, lastRy: null, turn: 0 };
  av.root.visible = false;
  scene.add(av.root);
  // (an ice track: their own sled, in their suit's colours, on the ice)
  if (K?.chute) {
    o.frame = new THREE.Group();
    o.frame.add((o.sled = sledMesh(K.sled, { color: o.gear.suit?.color, trim: o.gear.suit?.trim })));
    o.frame.visible = false;
    scene.add(o.frame);
    o.blob = av.root.children.find((m) => m.isMesh && m.geometry?.type === "CircleGeometry") ?? null;
  }
  // (snow cross: their machine, in one of the world's four colours by their place on the line, their number on a bike's plates)
  if (K?.motor) {
    o.machine = machineModel(K.motor, n % MACHINE_TINTS, n + 1);
    o.machine.visible = false;
    o.machine.traverse((m) => m.isMesh && (m.castShadow = shadows));
    scene.add(o.machine);
    o.plain = true;
  }
  // (an ice oval: on skates: a long blade under each boot, put there once their gear is on: offSkis)
  if (K?.rink && !K.motor) {
    o.skate = true;
    o.ph = Math.random() * 6.28;
    o.blade = { geo: new THREE.BoxGeometry(0.016, 1, 0.44), mat: new THREE.MeshStandardMaterial({ color: "#e6edf5", metalness: 0.85, roughness: 0.25 }) };
  }
  // (curling: a broom of their own; both hands are on it when they sweep or hold it up for the line: poseSkier)
  if (K?.curl) {
    o.plain = true;
    o.curler = true;
    o.broom = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: "#1b2030", roughness: 0.45, metalness: 0.2 }), lime = new THREE.MeshStandardMaterial({ color: SIDES[n % 2].tone, roughness: 0.6 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.3, 12).translate(0, 0.69, 0), dark), head = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.17, 4, 12).rotateZ(Math.PI / 2).translate(0, 0.03, 0), lime);
    o.broom.add(pole, head);
    av.root.add(o.broom);
    // (what the mittens close on: the broom, both hands or one; in the hack, the stone's handle, a leg out behind)
    const grip = (y) => ({ on: o.broom, at: new THREE.Vector3(0, y, 0) });
    o.hold = { Shoulder_L: grip(1.02), Shoulder_R: grip(0.72) };
    o.carry = { Shoulder_R: grip(0.72) };
    o.lunge = { Shoulder_L: { on: stoneGrip, at: new THREE.Vector3() }, Shoulder_R: grip(0.62), Leg_L: { on: av.root, at: new THREE.Vector3(-0.12, 0, 0.2) }, Leg_R: { on: av.root, at: new THREE.Vector3(0.16, 0.03, -0.62) } };
  }
  av.ready
    .then(async () => {
      if (look) await dressAvatar(av, { sendling: look }).catch(() => {});
      if (o.gone) return;
      o.rig = createGearRig(av);
      o.rig.wear(o.frame || o.skate || o.plain ? { ...o.gear, ride: "ski" } : o.gear);
      o.rig.show(true);
      if (o.skate || o.plain) offSkis(o);
      if (o.frame || o.skate || o.plain) {
        // (on a sled: the helmet, the goggles and the suit stay on; the skis and the poles stay at the top)
        av.skiRig.userData.show = false;
        for (const hand of [av.attach?.hand, av.attach?.handL]) for (const c of hand?.children ?? []) if (c.isGroup && !c.name) c.visible = false;
      }
      o.shown = true;
    })
    .catch(() => {});
  return o;
}
/**
 * Off their skis (an ice oval, a curling sheet). The gear rig keeps a ski under each boot (meta/ski/gear.js, the main
 * world's own, unchanged), so each ski's own parts are hidden here; a skater gets a long blade under each boot in its
 * place, and it goes where the foot goes (a stride, an edge). With no legs to fit (Sendy) the skis in the rig's frame
 * are hidden, and the blades lie on the ice under them.
 */
function offSkis(o) {
  const feet = [];
  o.av.root.traverse((a) => a.name === "skiAnkle" && feet.push(...a.children.filter((c) => c.userData?.sole !== undefined)));
  const blade = (to, x, y, tall) => {
    const b = new THREE.Mesh(o.blade.geo, o.blade.mat);
    b.scale.y = tall;
    b.position.set(x, y, 0.05);
    to.add(b);
  };
  for (const ski of feet) {
    for (const c of ski.children) c.visible = false;
    // (from just under the ski's base, which rides a hair off the ice in a stride, up to the boot's sole)
    if (o.blade) blade(ski, 0, (ski.userData.sole - 0.012) / 2, ski.userData.sole + 0.012);
  }
  if (feet.length) return;
  o.av.skiRig?.traverse((c) => c.isMesh && (c.visible = false));
  if (o.blade) for (const sx of [-1, 1]) blade(o.av.root, sx * 0.2, 0.03, 0.06);
}
function dropSkier(o) {
  o.gone = true;
  try {
    o.rig?.dispose();
  } catch {}
  o.av.root.removeFromParent();
  o.sled?.userData.dispose();
  o.frame?.removeFromParent();
  if (o.frame) o.label?.removeFromParent();
  if (o.blade) o.blade.geo.dispose(), o.blade.mat.dispose();
  if (o.machine) o.machine.removeFromParent(), o.machine.userData.dispose();
  for (const m of o.broom?.children ?? []) m.geometry.dispose(), m.material.dispose();
  o.label?.material.map?.dispose();
}
/** Stands skier o at p this frame: st { x, y, z, yaw, code (1 on the snow, 2 in the air, 3 down), tuck, edge, brake, push, flip, vy, aboard (still in the helicopter: unseen) }. */
function poseSkier(o, st, dt, t) {
  if (o.frame) return poseSlider(o, st, dt, t);
  if (o.machine) return poseRider(o, st, dt, t);
  const mo = o.av.motion, board = o.gear.ride === "board";
  o.av.root.visible = Boolean(o.shown) && !st.aboard;
  mo.ski = st.code;
  mo.board = board;
  mo.stance = o.gear.board?.stance === "goofy" ? -1 : 1;
  // (a jump hill's flight: out over the skis in the V, the skis along the way you fly; a telemark: knees bent to land)
  const vee = (o.vee = (o.vee ?? 0) + ((st.code === 2 ? st.vee ?? 0 : 0) - (o.vee ?? 0)) * Math.min(1, dt * 9));
  mo.skiTuck = st.grab ? 1 : st.tele ? 0.6 : st.tuck * (1 - vee); // (a grab: knees up, hands down to the skis)
  mo.skiEdge = st.edge;
  mo.skiBrake = st.code === 1 ? st.brake : 0;
  mo.skiPush = st.code === 1 ? st.push : 0;
  mo.skiFlip = (st.flip ?? 0) + vee * ((st.path ?? 0.5) + 1.1);
  mo.skiTumble = st.tumble ?? 0;
  mo.skiNitro = 0;
  K.normalAt(st.x, st.z, N3, 0.6);
  mo.skiPitch = st.rail ? (st.press ?? 0) * RAIL.press : st.code === 1 ? Math.atan2(N3[0] * Math.sin(st.yaw) + N3[2] * Math.cos(st.yaw), N3[1]) : 0;
  if (o.skate) {
    // (on skates: low over the ice, a stride from side to side, leant into the turn; the blades stay on the ice)
    const stride = st.code === 1 && st.push && !reduced ? Math.sin(t * 7.2 + o.ph) : 0;
    mo.board = false;
    mo.skiTuck = st.code === 1 ? 0.42 + 0.33 * (st.tuck ?? 0) : 0;
    // (leant into the turn as far as the turn's pull says: st.edge is that pull over the blades' grip, + to the left,
    // and the pose's lean is + to the right)
    mo.skiEdge = clamp((-1.3 * Math.atan((st.edge ?? 0) * (SKATE.grip / SKATE.g))) / Math.atan(SKATE.grip / SKATE.g) + stride * 0.3, -1.5, 1.5);
    mo.skiPitch = 0;
  }
  if (o.curler) {
    // (curling: the broom's head on the ice and its pole up to the hands: scrubbing in front of the stone, bent over it;
    // held up straight for the line; out to the side in the hack; else stood on the ice beside them)
    const job = st.job ?? "wait", at = BROOM.head, to = BROOM.way, scrub = st.sweep && !reduced ? Math.sin(t * 26) * 0.13 : 0;
    mo.board = false;
    mo.skiPitch = job === "sweep" ? 0.22 : 0;
    if (job === "sweep") at.set((st.reach ?? 0.9) + scrub, 0, 0.42), to.set((st.reach ?? 0.9) * 0.12 + scrub * 0.4, 0.86, 0.2);
    else if (job === "hold") at.set(0, 0, 0.5), to.set(0, 1, 0.44);
    else if (job === "hack") at.set(0.72, 0, 0.34), to.set(0.3, 0.5, 0.16);
    else at.set(0.42, st.push ? 0.1 : 0, 0.16), to.set(0.4, 1, 0.14);
    o.broom.visible = st.code === 1;
    o.broom.position.copy(at);
    o.broom.quaternion.setFromUnitVectors(BROOM.up, to.sub(at).normalize());
    mo.touch = st.code !== 1 ? null : job === "hack" ? o.lunge : job === "sweep" || job === "hold" ? o.hold : o.carry;
  }
  // (the snow that's drawn, not the hill's own sum: the skis lie on what you see)
  let y = st.y;
  if (st.code === 1 && !st.rail && !o.skate && !o.curler) {
    const top = world.surfaceAt(st.x, st.z);
    if (Math.abs(top - y) < 0.7) y = top;
  }
  if (o.skate) {
    // (arms across the body with each stride; behind the back in a glide)
    const s = st.code === 1 && st.push && !reduced ? Math.sin(t * 7.2 + o.ph) : 0, k = Math.min(1, dt * 11), A = (mo.skiArms ??= { L: [0.8, -0.4], R: [0.8, -0.4] });
    for (const [key, side] of [["L", -1], ["R", 1]]) {
      const back = st.push ? 0 : 1, th = back ? 2.75 : 0.95 + side * s * 1.15, up = back ? -0.35 : -0.42 + 0.3 * Math.abs(s);
      (A[key][0] += (th - A[key][0]) * k), (A[key][1] += (up - A[key][1]) * k);
    }
  } else if (!o.curler) {
    o.w ??= createWeight(o.av.root);
    if (st.aboard) o.w.clear(mo);
    else o.w.step(mo, Object.assign(o.wst ?? (o.wst = {}), st, { y }), dt, t, { surface: world.surfaceAt, board, stance: mo.stance, reduced });
    if (vee > 0.02) mo.skiArms = mo.skiPoles = null; // (a jump hill's flight: the arms along the body)
  }
  mo.grounded = st.code !== 2;
  mo.vy = st.code === 2 ? st.vy ?? 0 : 0;
  mo.speed = 0;
  o.av.root.userData.heightAboveGround = st.code === 2 ? Math.max(0, y - world.surfaceAt(st.x, st.z)) : 0; // (its shadow stays on the snow)
  o.av.root.position.set(st.x, y, st.z);
  o.av.root.rotation.y = st.yaw;
  o.av.update(dt, t, reduced);
  if (vee > 0.01 && o.shown) {
    const skis = o.av.skiRig;
    skis.rotation.x += ((st.path ?? 0.5) - 0.16 - skis.parent.rotation.x - skis.rotation.x) * vee; // (the tips a little up into the air)
  }
  o.rig?.pose(mo, t, reduced);
}

/**
 * Shoulder to shoulder: another skier, drawn at p, in your space. You're moved apart and pushed off them a little (never
 * slowed, never thrown: a brush, not a crash), and you both take it: a sway, an arm out. A race on the snow only.
 */
function shoulder(o, p, dt) {
  const s = me.ride.s;
  if (K.motor && !me.preview && !me.done && !(s.crash > 0)) {
    // two machines side to side, or nose to tail: metal against metal, and each goes its own way
    const f = flank(s, { ...p, heading: p.ry });
    if (!f) return;
    const v = Math.max(0, f.into) * 0.5, k = Math.min(1, dt * 12);
    me.ride.nudge(f.x * k, f.z * k, f.nx * v, f.nz * v);
    if (f.into < 0.8 || performance.now() - (o.shoveAt ?? 0) < 600) return;
    (o.shoveAt = performance.now()), Chip.play("skrClack"), (shake = Math.max(shake, 0.16));
    return void world.spray((s.x + p.x) / 2, s.y, (s.z + p.z) / 2, s.vx * 0.3, s.vz * 0.3, TIER === 1 ? 1 : 4);
  }
  if (K.motor || K.chute || K.hill || K.curl || me.preview || !s.onSnow || s.rail || s.crash > 0 || me.done) return;
  const dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz);
  if (d > BODY || d < 0.05 || Math.abs(s.y - p.y) > 1.2) return;
  const nx = dx / d, nz = dz / d, into = -((s.vx - p.vx) * nx + (s.vz - p.vz) * nz), v = Math.hypot(s.vx, s.vz), over = (BODY - d) * Math.min(1, dt * 12);
  s.x += nx * over;
  s.z += nz * over;
  if (into > 0) (s.vx += nx * Math.min(2.4, into * 0.6)), (s.vz += nz * Math.min(2.4, into * 0.6));
  // (as fast as you were: a shove turns you, it doesn't slow you)
  const v2 = Math.hypot(s.vx, s.vz);
  if (v2 > 0.1 && v > 1) (s.vx *= v / v2), (s.vz *= v / v2);
  const now = performance.now();
  if (into < 0.5 || now - (o.shoveAt ?? 0) < 600) return;
  o.shoveAt = now;
  const k = clamp(into / 4, 0.35, 1), side = (yaw, x, z) => (x * Math.cos(yaw) - z * Math.sin(yaw) > 0 ? 1 : -1);
  me.o.w?.knock(side(me.ride.yaw, -nx, -nz), k, true);
  o.w?.knock(side(p.ry, nx, nz), k, true);
  Chip.play("skrShove");
  shake = Math.max(shake, 0.1 * k);
  world.spray((s.x + p.x) / 2, s.y, (s.z + p.z) / 2, s.vx * 0.3, s.vz * 0.3, TIER === 1 ? 1 : 3);
}
const BODY = 0.95; // m: two skiers' middles, shoulder to shoulder
const RQ = [0, 1, 0];
/**
 * A rider this frame (snow cross): st { x, y, z, yaw: where they are; mx, my, mz, mh: where their machine is (the same,
 * but while the helicopter sets them down beside it); code (2 in the air, 3 thrown off); pitch, roll: the machine's own
 * (this page's ride), else it lies as the snow lies and turns over by `flip` in the air; steer (−1..1, right +), v, grab,
 * tuck (on the gas); aboard (still in the helicopter: unseen) }. The machine is the world's own model, turned as the
 * world turns it; the Sendling sits it as in the world (avatar.js's seat), or lies in the snow beside it.
 */
function poseRider(o, st, dt, t) {
  const av = o.av, mo = av.motion, m = o.machine, sled = K.motor === "sled", seat = RIDE_SEAT[K.motor], shown = Boolean(o.shown);
  const mx = st.mx ?? st.x, mz = st.mz ?? st.z, mh = st.mh ?? st.yaw, top = world.surfaceAt(mx, mz), mg = st.my ?? st.y;
  const my = st.code !== 2 && Math.abs(top - mg) < 0.7 ? Math.max(mg, top) : mg; // (its skis on the snow as it's drawn)
  const afoot = Boolean(st.aboard) || Math.abs(st.x - mx) > 0.05 || Math.abs(st.z - mz) > 0.05 || Math.abs(st.y - mg) > 0.05;
  const air = st.code === 2 && !afoot, down = st.code === 3 && !afoot, fx = Math.sin(mh), fz = Math.cos(mh);
  let pitch = st.pitch, roll = st.roll;
  if (pitch === undefined) {
    // another racer's: flat on the snow under it; off a lip it keeps the tilt it left with, and turns by what its page says
    if (!air) {
      K.normalAt(mx, mz, RQ, 0.7);
      o.gp = -Math.atan2(RQ[0] * fx + RQ[2] * fz, RQ[1]);
      o.gr = Math.atan2(RQ[2] * fx - RQ[0] * fz, RQ[1]);
    }
    const k = Math.min(1, dt * 12);
    pitch = o.mp = (o.mp ?? 0) + ((o.gp ?? 0) * (air ? 0.5 : 1) + (air ? st.flip ?? 0 : 0) - (o.mp ?? 0)) * k;
    roll = o.mr = (o.mr ?? 0) + ((air ? 0 : o.gr ?? 0) + (sled ? 0 : clamp((st.steer ?? 0) * Math.min(1, (st.v ?? 0) / 9) * 0.45, -0.5, 0.5)) - (o.mr ?? 0)) * k;
  }
  // on the snow as it's drawn: its two skis and its track each on it
  let up = 0;
  if (!air && !st.aboard) {
    const w = sled ? 0.48 : 0, at = (f, s) => world.surfaceAt(mx + fx * f + fz * s, mz + fz * f - fx * s), hl = at(1, w), hr = w ? at(1, -w) : hl, hb = at(-0.95, 0);
    K.normalAt(mx, mz, RQ, 0.7);
    pitch += clamp(Math.atan2((hl + hr) / 2 - hb, 1.95) + Math.atan2(RQ[0] * fx + RQ[2] * fz, RQ[1]), -0.2, 0.2);
    if (w) roll += clamp(Math.atan2(hl - hr, 2 * w) - Math.atan2(RQ[2] * fx - RQ[0] * fz, RQ[1]), -0.2, 0.2);
    up = clamp(((hl + hr) / 2) * 0.49 + hb * 0.51 - my, -0.05, 0.25);
  }
  m.visible = shown;
  m.position.set(mx, my + (o.up = (o.up ?? 0) + (up - (o.up ?? 0)) * Math.min(1, dt * 18)), mz);
  m.rotation.set(-pitch, mh, roll);
  // (each ski rides up and down on its own spring)
  if (sled) for (const [i, ski] of (m.userData.skis ?? []).entries()) {
    if (!ski) continue;
    let gap = 0;
    if (!air && !afoot) { const kx = i ? -0.53 : 0.53, c = Math.cos(roll), wy = m.position.y + 1.0 * Math.sin(pitch) + kx * Math.sin(roll); for (const f of [0.75, 1, 1.4]) gap = Math.max(gap, world.surfaceAt(mx + fx * f + fz * kx * c, mz + fz * f - fx * kx * c) + 0.004 - (wy + (f - 1) * Math.sin(pitch))); }
    ski.position.y += (clamp(gap, 0, 0.16) - ski.position.y) * Math.min(1, dt * 22);
  }
  m.userData.steer(down || afoot ? 0 : st.steer ?? 0);
  av.root.visible = shown && !st.aboard;
  Object.assign(mo, { board: false, skiTuck: 0, skiEdge: 0, skiBrake: 0, skiPush: 0, skiFlip: 0, skiNitro: 0, skiPitch: 0, skiTumble: 0, cabin: false });
  o.grabK = (o.grabK ?? 0) + ((air && st.grab ? 1 : 0) - (o.grabK ?? 0)) * Math.min(1, dt * 9);
  if (afoot || down) {
    // on foot: set down by the helicopter, on the way to the machine; or thrown off, in the snow beside it
    const x = down ? mx - fz * 1.25 : st.x, z = down ? mz + fx * 1.25 : st.z;
    Object.assign(mo, { jet: 0, jetSeat: null, jetStand: 0, jetPose: null, ski: down ? 3 : st.code === 2 ? 2 : 0, skiTumble: down ? st.tumble ?? 0 : 0, speed: !down && st.push ? 1.6 : 0, grounded: st.code !== 2 || down, vy: st.code === 2 && !down ? st.vy ?? 0 : 0 });
    av.root.position.set(x, down ? K.heightAt(x, z) : st.y, z);
    av.root.rotation.y = down ? mh : st.yaw;
  } else {
    // sat on it (a snow bike: stood on its pegs, over the bars), turned with it; a grab: off the seat, hanging on
    const v = clamp((st.v ?? 0) / 30, 0, 1);
    Object.assign(mo, { ski: 0, jet: air ? 2 : 1, jetSeat: seat, jetStand: sled ? 0 : 1, jetPitch: pitch, jetRoll: roll, jetYaw: 0, jetPose: o.grabK > 0.02 ? "superman" : null, jetPoseK: o.grabK, jetLean: sled ? v * 0.22 + 0.05 : 0.3 + v * 0.12, jetSteer: st.steer ?? 0, speed: 0, grounded: !air, vy: 0 });
    av.root.position.set(mx + fx * seat.z, my + (o.up ?? 0) + seat.y, mz + fz * seat.z);
    av.root.rotation.y = mh;
  }
  av.update(dt, t, reduced);
  o.rig?.pose(mo, t, reduced);
}

const SQ = { n: [0, 1, 0], x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), r: new THREE.Quaternion(), v: new THREE.Vector3(), X: new THREE.Vector3(1, 0, 0) };
/**
 * A slider this frame (an ice track): st { x, y, z, yaw: the sled; code (3: down); on (aboard); push (running it off the
 * block); foot ({ x, y, z, yaw, v }: on foot, not at the sled yet: set down by the helicopter, or walking over from where
 * they wait their turn); aboard (still in the helicopter: unseen) }. The sled lies on the ice as the ice lies; the Sendling
 * runs it off the block from behind (a luge: sat on it, paddling), then is on it: sat in a bobsled, head first on a
 * skeleton, feet first on a luge.
 */
function poseSlider(o, st, dt, t) {
  const av = o.av, mo = av.motion, seat = SEAT[K.sled] ?? SEAT.bob, H = 1.8, R = seat.half;
  // the sled: its nose the way it goes, its runners flat on the ice under it
  K.normalAt(st.x, st.z, SQ.n, 0.22);
  SQ.y.set(SQ.n[0], SQ.n[1], SQ.n[2]);
  SQ.z.set(Math.sin(st.yaw), 0, Math.cos(st.yaw));
  SQ.z.addScaledVector(SQ.y, -SQ.z.dot(SQ.y)).normalize();
  SQ.x.crossVectors(SQ.y, SQ.z);
  SQ.q.setFromRotationMatrix(SQ.m.makeBasis(SQ.x, SQ.y, SQ.z));
  o.frame.visible = Boolean(o.shown) && !st.aboard && !st.noSled;
  o.frame.position.set(st.x, st.y, st.z);
  {
    // (its trough is round: the sled stands on its two runners, not on the ice under its middle)
    const r = RUNNERS[K.sled] ?? 0.4, gap = (s) => world.surfaceAt(st.x + SQ.x.x * r * s, st.z + SQ.x.z * r * s) + 0.03 - (st.y + SQ.x.y * r * s), a = clamp(gap(1), -0.3, 0.3), b = clamp(gap(-1), -0.3, 0.3);
    o.lift = (o.lift ?? 0) + (Math.max(0, (a + b) / 2) * SQ.y.y - (o.lift ?? 0)) * Math.min(1, dt * 20);
    o.frame.position.addScaledVector(SQ.y, o.lift);
  }
  if (o.framed) o.frame.quaternion.slerp(SQ.q, Math.min(1, dt * 16));
  else o.frame.quaternion.copy(SQ.q), (o.framed = true);
  av.root.visible = Boolean(o.shown) && !st.aboard;
  Object.assign(mo, { board: false, skiTuck: 0, skiEdge: 0, skiBrake: 0, skiPush: 0, skiFlip: 0, skiTumble: 0, skiNitro: 0, skiPitch: 0, grounded: true, vy: 0, cabin: false, bikeLift: true });
  if (st.foot) {
    // on foot: stood in the snow, or on the way to the sled
    o.inK = 0;
    mo.ski = 0;
    mo.speed = st.foot.v ?? 0;
    if (o.blob) o.blob.visible = true;
    av.root.position.set(st.foot.x, st.foot.y, st.foot.z);
    av.root.quaternion.setFromAxisAngle(SQ.y.set(0, 1, 0), st.foot.yaw);
    av.update(dt, t, reduced);
    o.rig?.pose(mo, t, reduced);
    o.label?.position.set(st.foot.x, st.foot.y + 2.35, st.foot.z);
    return;
  }
  o.label?.position.set(st.x, st.y + 1.7, st.z);
  // at the sled: behind it at the block and running it off (0), then on it (1)
  const k = (o.inK = clamp((o.inK ?? 0) + (st.on ? dt / 0.32 : -dt / 0.2), 0, 1)), e = k * k * (3 - 2 * k), luge = K.sled === "luge";
  const sat = seat.seated && e > 0.5; // (sat down in a bobsled: its legs are in the cowl)
  mo.ski = sat ? 4 : 0;
  mo.speed = sat || luge || e > 0.3 ? 0 : st.push ? Math.max(2.2, st.v ?? 0) : 0;
  if (o.blob) o.blob.visible = e < 0.05 && st.code !== 3; // (its own round shadow is a standing Sendling's)
  // where the feet's point is in the sled's frame, and the lean about its side axis
  let lx = 0, ly = 0, lz = 0, lean = 0;
  if (luge) {
    // up on the pod, rocking as the hands paddle; then down onto the back, feet first
    const rock = st.push && !reduced ? Math.sin(t * 9) * 0.22 : 0;
    (ly = seat.at[1] + R * e), (lz = -0.2 + (seat.at[2] * H + 0.2) * e), (lean = (-0.12 + rock) * (1 - e) + seat.lie * e);
  } else if (seat.seated) {
    // a bobsled: hands on the push bars behind it, then over the back and sat down in it
    const back = seat.back;
    lz = back + (seat.at[2] - back) * e;
    if (sat) (ly = seat.at[1] + (1 - e) * 0.5), (lean = seat.lean);
    else (ly = e * 0.9), (lean = st.push ? 0.5 : 0.18);
  } else {
    // a skeleton: bent over it at a run, then dived onto it head first
    (ly = e * (seat.at[1] + R)), (lz = -1.2 + e * (seat.at[2] * H + 1.2)), (lean = (st.push ? 0.75 : 0.3) * (1 - e) + seat.lie * e);
  }
  // (down: thrown about beside the sled until back on it)
  if (st.code === 3) (lean += st.tumble ?? 0), (ly += 0.4);
  av.root.position.copy(SQ.v.set(lx, ly, lz).applyQuaternion(o.frame.quaternion)).add(o.frame.position);
  av.root.quaternion.copy(o.frame.quaternion).multiply(SQ.r.setFromAxisAngle(SQ.X, lean));
  av.update(dt, t, reduced);
  o.rig?.pose(mo, t, reduced);
  // (the ski suit's sat-down legs hang from a chairlift's seat; in a sled they'd hang through its floor)
  if (o.rig && o.seatLegs === undefined) o.seatLegs = av.root.getObjectByName("skiSeated") ?? null;
  if (o.seatLegs) o.seatLegs.visible = false;
}
/** On an ice track, where the racer in start place n waits their turn: in the snow beside the start, the next to go nearest the block. */
function penOf(n) {
  const side = n % 2 ? 1 : -1, x = side * (K.chute.w + 1.8), z = RULES.slotZ + 2.6 - Math.ceil(n / 2) * 1.4;
  return { x, y: K.heightAt(x, z), z, yaw: -side * 0.55, heading: -side * 0.55 };
}

let me = null; // you: { ride, o (skier), goAt, done, next, missed, sentAt, inp }
const others = new Map(); // id → skier + { buf: [[t, x, y, z, ry, vx, vz, f]], at, label, name }
let raceN = 0, placeCallAt = 0;
function onRace(m) {
  const v = m.race;
  if (!v) return;
  if (!v.hold) syncClock(v.now); // (a race that waits: its clock stands still)
  const was = S.race;
  S.race = v;
  holdCard(v.phase === "count" || v.phase === "race" ? v.hold ?? null : null);
  // (curling: the stones as they lie; while one slides, the `stones` words are the newer)
  if (v.curl && v.curl.phase !== "slide") (curl.prev = null), (curl.now = { t: v.now, rows: v.curl.stones });
  if (v.n !== raceN) {
    Object.assign(curl, { prev: null, now: null, live: null, list: [], broomAt: null, sent: "", sweeping: false, sweep: false, key: "" }, CURL_FIRST);
    raceN = v.n;
    warmCelebrate(); // (Sendy's cut scenes load now, not at the line)
    S.again = false;
    S.over = null;
    world?.reset();
    stopSkiing();
    for (const o of others.values()) dropSkier(o);
    others.clear();
  }
  if (!K || K.id !== v.course || loading) return void showCourse(v.course); // (it calls back here once the hill is up)
  // everyone in the start before the first move comes: each at their place
  if (v.phase === "count") for (const r of v.racers) if (r.id !== S.seat && !others.get(r.id)?.buf.length) seen([r.id, K.slots[r.slot].x, K.slots[r.slot].y, K.slots[r.slot].z, 0, 0, 0, 0], serverNow());
  const mine = v.racers.find((r) => r.id === S.seat);
  if (mine && !mine.result && !me) startSkiing(mine, m.resume);
  // the commentator (engine/broadcast.js): a place gained or lost (at most one call in 3 s)
  if (mine && was?.n === v.n && v.phase === "race" && !mine.result) {
    const before = was.racers.find((r) => r.id === S.seat)?.place;
    if (before && before !== mine.place && !K?.curl && performance.now() - placeCallAt > 3000 && v.racers.length > 1) (placeCallAt = performance.now()), callOut(mine.place < before ? `Up to P${mine.place}!` : `Down to P${mine.place}`, { tone: mine.place < before ? "good" : "" });
  }
  // across the line while others still race: Sendy's small pop (the podium's cut scene comes with the results)
  if (mine?.result && me && !me.done) {
    me.done = true;
    if (mine.result.score != null) Chip.play("skrHome"), celebrate({ kind: mine.result.pb ? "record" : "finish", tier: "small", title: mine.result.pb ? "Your best score!" : "Run done!", sub: `${pts(mine.result.score)} points${mine.result.best ? ` · ${mine.result.best}` : ""}` });
    else if (mine.result.ms != null) Chip.play("skrHome"), celebrate({ kind: mine.result.pb ? "record" : "finish", tier: "small", title: mine.result.pb ? "Your best time!" : "Across the line!", sub: `${fmt(mine.result.ms)}${mine.result.missed ? ` · ${mine.result.missed} missed` : ""}` });
    else toast(mine.result.dnf === "too quick to be true" ? "No time: that run was quicker than the hill allows." : `No time: ${mine.result.dnf}.`, 4200);
  }
  if (!mine && me) stopSkiing();
  if (mine && me && !me.preview) me.goAt = mine.goAt ?? v.goAt; // (a race that waited starts its clock again later)
  if (!was || was.phase !== v.phase || was.n !== v.n) draw(), Zen.setIntensity(v.phase === "race" ? 1.1 : v.phase === "count" ? 0.7 : 0.3);
  else hud(true);
  if (mine && v.phase === "count" && (was?.phase !== "count" || was?.n !== v.n)) startCard(v);
  if (v.phase !== "count") endLineUp();
}
/** The start list, as the count runs (engine/broadcast.js: it takes no press, any key or tap skips it), and the controls the first time. */
function startCard(v) {
  const c = COURSES.find((x) => x.id === v.course), list = [...v.racers].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
  const park = isPark(c), feats = park ? courseCard(c).features : 0;
  showLineUp({ emoji: c?.emoji ?? "🎿", title: c?.name ?? "Send Skiing", sub: `${park ? c.style : LEVELS[c?.level]?.name ?? ""} · ${park ? (c.curl ? "four a side, 16 stones" : c.hill ? `K point ${c.hill.k} m · one jump each, in turn` : c.format === "moguls" ? "bumps and two airs" : feats ? `${feats} features` : "the superpipe") : c?.track ? `${c.track.laps} laps, all at once` : c?.rink ? `${c.rink.laps} laps, all at once` : c?.sled ? "one sled at a time, on the clock" : c?.lanes ? `${v.gates} gates · red course or blue` : c?.ranges ? `${c.ranges.length} ranges · ${c.ranges.length * RANGE.shots} shots` : c?.nordic ? "flats, climbs and descents" : `${v.gates} gates`} ${c?.curl ? "" : ` · ${list.length} at the start`}`, sides: c?.curl ? SIDES.map((t, k) => ({ name: t.name, color: t.tone, wrap: true, players: list.filter((r) => (r.slot ?? 0) % 2 === k).map((r) => ({ name: r.name, you: r.id === S.seat, human: !r.npc })) })) : [{ name: "At the start", color: "#c6f000", wrap: true, players: list.slice(0, 8).map((r) => ({ name: r.name, you: r.id === S.seat, human: !r.npc })), more: Math.max(0, list.length - 8) }] }, { ms: 3200 });
  // (how to ski, the first time: once the helicopter has set everyone down, so the drop is seen)
  // (the park's card comes once for each way of scoring: rails and kickers, airs, the pipe, moguls, flips)
  const kind = !park || c.format === "features" ? "" : `.${c.flips ? "flips" : c.format}`, moguls = c?.format === "moguls";
  const turn = moguls ? "Turn in the bumps · spin in the air" : "Spin in the air · balance on a rail", lean = moguls ? "Tuck and brake · flip in the air" : "Flip in the air · press on a rail", pop = moguls ? "Pop off a lip" : "Pop off a lip, hop onto a rail";
  const bodied = () => c && byArm() && ownCard(c, { moguls, turn, pop });
  const card = () => S.race?.n === v.n && S.race.phase !== "over" && (bodied() ? firstTime(...bodied()) : c?.curl ? firstTime(coarse && !SEE.on ? "skiing.curl.touch" : "skiing.curl.keys", {
    title: "🥌 How to curl",
    rows: coarse && !SEE.on ? [["◀ ▶", "Set the broom: your line"], ["− +", "Lighter or heavier"], ["TURN", "Which way it curls"], ["THROW", "Let it go, then hold to sweep"]] : [["A D", "Set the broom: your line"], ["W S", "Heavier or lighter"], ["E", "Which way it curls"], ["Space", "Throw, then hold to sweep"], ["C", "Change the camera"]],
    note: "Four a side, two stones each, the sides in turn. A stone curls about a meter the way it turns, so aim beside your mark. Sweep your side's slow ones home. Nearest the button scores: a point for each stone that beats the other side's best.",
  }) : c?.motor ? firstTime(`skiing.motor.${c.motor}.${coarse && !SEE.on ? "touch" : "keys"}`, {
    title: `${c.emoji} How to ride a ${MOTORS[c.motor].name}`,
    rows: coarse && !SEE.on ? [["GAS", "Hold to go"], ["◀ ▶", c.motor === "bike" ? "Lean it into the turn" : "Steer"], ["BRAKE", "Slow down before a turn"], ["GRAB", "In the air: hang off the seat"], ["↺", "Back on the track"]] : [["W / ↑", "Hold the gas"], ["A D", c.motor === "bike" ? "Lean it into the turn" : "Steer"], ["S / ↓", "Brake before a turn"], ["Space", "Pop off a lip"], ["E", "In the air: hang off the seat"], ["R", "Back on the track"], ["C", "Change the camera"]],
    note: `${c.track.laps} laps, everyone at once, turning left. Brake before the banked turns and ride high on them. Land a jump straight: the bars spin you in the air. A fence costs speed.`,
  }) : c?.rink ? firstTime(coarse && !SEE.on ? "skiing.skate.touch" : "skiing.skate.keys", {
    title: "⛸️ How to skate",
    rows: coarse && !SEE.on ? [["STRIDE", "Hold to skate"], ["SPRINT", "Hold to sprint while your legs last"], ["◀ ▶", "Turn: the blades hold only so tight a line"], ["BRAKE", "Slow down before a turn"], ["↺", "Back on the ice"]] : [["W / ↑", "Hold to skate"], ["Space", "Hold to sprint while your legs last"], ["A D", "Turn: the blades hold only so tight a line"], ["S / ↓", "Slow down before a turn"], ["R", "Back on the ice"], ["C", "Change the camera"]],
    note: `${c.rink.laps} laps, everyone at once, turning left. Too fast into a turn and you run wide into the pads. Watch the Legs bar.`,
  }) : c?.sled ? firstTime(coarse && !SEE.on ? "skiing.sled.touch" : "skiing.sled.keys", {
    title: "🛷 How to slide",
    rows: coarse && !SEE.on ? [["PUSH", "Hold to run it off the block"], ["◀ ▶", "Steer: a touch is enough"], ["BRAKE", "If a wall has you too high"], ["↺", "Back in the track"]] : [["W / ↑", "Hold to run it off the block"], ["A D", "Steer: a touch is enough"], ["S / ↓", "Brake, if a wall has you too high"], ["R", "Back in the track"], ["C", "Change the camera"]],
    note: "One sled at a time, each on their own clock. The ice carries you round the bends: ride low and smooth, and stay off the lips.",
  }) : c?.hill ? firstTime(coarse && !SEE.on ? "skiing.jump.touch" : "skiing.jump.keys", {
    title: "🦅 How to ski jump",
    rows: coarse && !SEE.on ? [["JUMP", "Take off at the end of the table"], ["V", "Hold in the air to fly"], ["LAND", "Just before you touch down: a telemark"]] : [["Space", "Take off at the end of the table"], ["W / ↑", "Hold in the air to fly the V"], ["S / ↓", "Just before you touch down: a telemark"], ["C", "Change the camera"]],
    note: `One jump each, in turn. ${c.hill.perM} points a meter past the lime K line, and style for the landing.`,
  }) : park ? firstTime(`${coarse && !SEE.on ? "skiing.park.touch" : "skiing.park.keys"}${kind}`, {
    title: moguls ? "🥊 How to ski moguls" : c.flips ? "🤸 How to jump aerials" : "🏂 How to ride the park",
    rows: coarse && !SEE.on ? [["◀ ▶", turn], ["TUCK / BRAKE", lean], ["GRAB", "Hold in the air to grab"], ["JUMP", pop], ["↺", "Back on the course"]] : [["A D", turn], ["W S", lean], ["E", "Hold in the air to grab"], ["Space", pop], ["R", "Back on the course"], ["C", "Change the camera"]],
    note: `${FORMAT_NOTE[c.format] ?? ""}${c.flips ? " Stand tall into the kickers: a tuck sends you too far." : ""} Let go before you land, and land it straight.`,
  }) : c?.nordic ? firstTime(`${coarse && !SEE.on ? "skiing.nordic.touch" : "skiing.nordic.keys"}${c.ranges ? ".range" : ""}`, {
    title: c.ranges ? "🎯 How to race a biathlon" : "💨 How to ski Nordic",
    rows: coarse && !SEE.on ? [["TUCK", "Hold to push along, and to tuck downhill"], ["SPRINT", "Hold to sprint while your legs last"], ["◀ ▶", "Steer"], ["BRAKE", "Slow down"], ...(c.ranges ? [["On the mat", "Stop: ◀ ▶ TUCK BRAKE aim, FIRE shoots"]] : []), ["↺", "Back on the course"]] : [["W / ↑", "Hold to push along, and to tuck downhill"], ["Space", "Hold to sprint while your legs last"], ["A D", "Steer"], ["S / ↓", "Slow down"], ...(c.ranges ? [["On the mat", "Stop: A D W S aim, Space fires"]] : []), ["R", "Back on the course"], ["C", "Change the camera"]],
    note: c.ranges ? `Stop on each range's mat and shoot five targets. The sights steady as you wait. A miss adds ${RANGE.missMs / 1000} seconds.` : "Watch the Legs bar: sprint the climbs and the finish, rest on the way down.",
  }) : firstTime(coarse && !SEE.on ? "skiing.touch" : "skiing.keys", {
    title: "⛷️ How to ski",
    rows: coarse && !SEE.on ? [["◀ ▶", "Carve left and right"], ["TUCK", "Hold to go faster"], ["BRAKE", "Snowplough to slow down"], ["JUMP", "Hop, or pop off a lip"], ["↺", "Back on the course"]] : [["A D", "Carve left and right"], ["W / ↑", "Tuck: go faster"], ["S / ↓", "Snowplough: slow down"], ["Space", "Jump"], ["R", "Back on the course"], ["C", "Change the camera"]],
    note: "Ski between each gate's two flags. A missed gate adds 2 seconds.",
  }));
  setTimeout(card, Math.max(0, v.goAt - (v.count ?? 3000) - serverNow()));
}
/** …and in VR, where your body and your hands do it: [id, card], or null (the sticks and the buttons do). */
function ownCard(c, { moguls, turn, pop }) {
  const T = (id, title, rows, note) => [`skiing.own.${id}`, { named: true, title, rows, note }];
  if (c.curl) return T("curl", "🥌 Curl by hand", [["Squeeze", "Take your stone by its stick"], ["Look", "Down the ice: there goes your line"], ["Twist", "Your wrist: which way it curls"], ["Push, let go", "Softly for a guard, hard for a hit"], ["Rub", "Your broom on the ice: further and straighter"]], "Four a side, two stones each. Rock yours first: the panel says how far that push goes. Nearest the button scores, for your whole side.");
  if (VP.lean === "off") return null;
  const lean = ["Lean", "Steer"], back = ["Lean back", "Brake"], spring = ["Spring up", pop], crouch = ["Crouch", "Tuck: go faster"];
  if (c.motor) return T(`motor.${c.motor}`, `${c.emoji} Ride by hand`, [["Both grips", "Take hold of the bars, and turn them"], [keyed("W"), "Gas"], [keyed("S"), "Brake before a turn"], ["Spring up", "Pop off a lip"]], `${c.track.laps} laps, everyone at once, turning left. Land a jump straight: the bars spin you in the air.`);
  if (c.rink) return T("skate", "⛸️ Skate with your arms", [["Your arms", "Swing them to stride, harder to sprint"], ["Lean", "Turn: the blades hold only so tight a line"], ["Lean back", "Brake before a turn"]], `${c.rink.laps} laps, everyone at once, turning left. Watch the Legs bar.`);
  if (c.sled) return T("sled", "🛷 Slide with your body", [["Your arms", "Sweep them back to run it off the block"], ["Lean", "Steer: a touch is enough"], ["Lean back", "Brake, if a wall has you too high"]], "The ice carries you round the bends: ride low and smooth, and stay off the lips.");
  if (c.hill) return T("jump", "🦅 Jump with your body", [["Spring up", "Out of a crouch, at the end of the table"], ["Lean forward", "In the air: fly the V"], ["Sink down", "Just before the snow: a telemark"]], `One jump each, in turn. ${c.hill.perM} points a meter past the lime K line, and style for the landing.`);
  if (isPark(c)) return T(`park${moguls ? ".moguls" : ""}`, moguls ? "🥊 Moguls with your body" : "🏂 The park with your body", [["Lean", turn], ...(moguls ? [crouch, back] : []), spring, ["A low hand", "In the air, squeeze it down by your feet: a grab"], [keyed("A D"), "Forward and back: a flip"]], "Let go before you land, and land it straight.");
  if (c.nordic) return T(`nordic${c.ranges ? ".range" : ""}`, c.ranges ? "🎯 A biathlon by hand" : "💨 Nordic with your poles", [["Your poles", "Sweep them back to push, harder to sprint"], lean, ["Crouch", "Tuck on the way down"], back, ...(c.ranges ? [["At a range", "Point the rifle, pull the trigger. Both hands steady it"]] : [])], c.ranges ? `Five targets each time. A miss adds ${RANGE.missMs / 1000} seconds.` : "Watch the Legs bar: sprint the climbs and the finish, rest on the way down.");
  return T("ski", "⛷️ Ski with your body", [["Lean", "Carve that way"], crouch, back, ["Spring up", "Jump"], ["Your poles", "Sweep them back to push off"]], "Ski between each gate's two flags. A missed gate adds 2 seconds.");
}
function startSkiing(r, resume) {
  if (!K || K.id !== S.race.course) return;
  const slot = K.slots[r.slot] ?? K.slots[0];
  const ride = K.motor ? createMotor({ K }) : K.curl ? createStand() : K.rink ? createSkate({ K }) : K.chute ? createSled({ K, kind: K.sled }) : createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt });
  ride.setKind?.(myGear.ride, myGear.board?.stance === "goofy" ? -1 : 1);
  if (resume) ride.place(resume.p[0], resume.p[1], resume.p[2], resume.ry ?? 0, 0);
  else ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
  const av = makeSkier({ look: myLook, colors: myColors, gear: myGear, shadows: true, n: r.slot ?? 0 });
  const next = resume ? Math.max(0, K.gates.findIndex((g) => g.z > resume.p[2])) : 0;
  me = { ride, o: av, goAt: r.goAt ?? S.race.goAt, late: Boolean(r.late) || Boolean(resume), done: false, next: next < 0 ? K.gates.length : next, missed: r.missed ?? 0, made: 0, sentAt: 0, inp: { steer: 0, fwd: 0, jump: false, grab: false }, slot, slotN: r.slot ?? 0, gone: false, askedReset: 0, d: null, score: r.score ?? 0, tricks: [], fz: 0, turns: 0, tc: { side: 0, n: 0 }, lane: 0, legs: createLegs(), shoot: createShooting(K), at: null, aim: [0, 0], clock: 0, pen: 0, J: createJump(), jumped: null, saidPop: false, down: isDownhill(K) ? createDown(resume?.low ?? ride.s.z) : null, downAt: 0 };
  if (K.hill && resume && resume.p[2] > K.hill.lip - K.hill.table) me.J.phase = "out"; // (back mid-jump: it's been judged from the moves)
  // (an ice oval: this page's own count of the laps, for the word on each; the server's count is the one that stands)
  if (K.rink) me.laps = resume ? resumeLaps(K.rink, ride.s.x, ride.s.z, r.lap ?? 1) : createLaps(K.rink, ride.s.x, ride.s.z);
  me.lane = K.lanes && ride.s.x > K.cx(ride.s.z) ? 1 : 0; // (head to head: the course on your side of the start)
  world.next(me.next, me.lane);
  world.wand(false);
  camSet = false;
  draw();
}
function stopSkiing() {
  if (!me) return;
  dropSkier(me.o);
  me = null;
  snd.stop();
  world?.next(-1);
}
function seen(r, t) {
  const [id] = r;
  if (id === S.seat) return;
  let o = others.get(id);
  const info = S.race?.racers.find((x) => x.id === id);
  if (!o) {
    if (!info || !K) return;
    const member = S.room?.members?.find((m) => m.id === id);
    o = makeSkier({ look: member?.sendling ?? null, colors: info.colors ?? null, gear: member?.gear ?? (K?.curl && info.npc ? CURLERS[(info.slot ?? 0) % 2] : null), shadows: TIER >= 2, n: info.slot ?? 0 });
    o.label = nameTag(info.name, info.npc ? "#ffb340" : COLORS[Math.abs(id) % COLORS.length]);
    if (o.frame) scene.add(o.label); // (placed each frame: over them on foot, over the sled once on it)
    else o.av.root.add(o.label);
    Object.assign(o, { buf: [], name: info.name, at: null });
    others.set(id, o);
  }
  o.buf.push([t, ...r.slice(1)]);
  if (o.buf.length > 30) o.buf.shift();
}
function nameTag(text, color) {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 128;
  const g = cv.getContext("2d");
  g.scale(2, 2);
  g.fillStyle = "rgba(10,12,8,0.74)";
  g.beginPath();
  g.roundRect?.(8, 10, 240, 44, 22) ?? g.rect(8, 10, 240, 44);
  g.fill();
  g.font = "bold 30px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(String(text).slice(0, 16), 128, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthWrite: false, transparent: true }));
  s.position.y = 2.75;
  s.scale.set(2.8, 0.7, 1);
  return s;
}
/** Where another skier is now: between the two rows either side of (server time − delay). */
function sample(o, at, out) {
  const b = o.buf;
  if (!b.length) return null;
  let i = b.length - 1;
  while (i > 0 && b[i - 1][0] > at) i--;
  const a = b[Math.max(0, i - 1)], c = b[i];
  if (at >= c[0]) {
    const dt = Math.min(0.25, (at - c[0]) / 1000);
    const x = c[1] + c[5] * dt, z = c[3] + c[6] * dt;
    return Object.assign(out, { x, y: c[7] & 33 ? c[2] : K.heightAt(x, z), z, ry: c[4], vx: c[5], vz: c[6], f: c[7], fl: c[8] ?? 0 });
  }
  const k = (at - a[0]) / Math.max(1, c[0] - a[0]);
  const dr = Math.atan2(Math.sin(c[4] - a[4]), Math.cos(c[4] - a[4]));
  const x = a[1] + (c[1] - a[1]) * k, z = a[3] + (c[3] - a[3]) * k, air = (a[7] | c[7]) & 33; // (in the air or on a rail: the height the rows say)
  // (on the snow they stand on this page's own ground between the server's rows; in the air, on the line between them)
  return Object.assign(out, { x, y: air ? a[2] + (c[2] - a[2]) * k : K.heightAt(x, z), z, ry: a[4] + dr * k, vx: c[5], vz: c[6], f: c[7], fl: c[7] & 1 ? (a[8] ?? 0) + ((c[8] ?? 0) - (a[8] ?? 0)) * k : 0 });
}

// --- input: the resort's controls (controls.js on skis), into ride.js -------------------------------------------------------
const keys = new Set();
const HELD = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyE"]);
let jumpTap = false, padWas = [];
/** Held on the keyboard, the screen's buttons or a pad: the push (a skater's sprint, a sweep), and the grab. */
const rushing = () => (SEE.body?.rush ?? 0) > 0.4; // (in VR: your arms, swung as hard as they go)
const pushing = () => keys.has("Space") || touch.has("jump") || Boolean(padWas[0]), grabbing = () => keys.has("KeyE") || touch.has("grab") || Boolean(padWas[2]);
addEventListener("keydown", (e) => {
  if (e.target?.tagName === "INPUT" || e.target?.tagName === "SELECT") return;
  const code = e.code;
  if (filmOn && S.race) filmSkip = S.race.n;
  if (me && HELD.has(code)) {
    e.preventDefault();
    if (code === "Space" && !e.repeat) jumpTap = true;
    keys.add(code);
  }
  if (code === "KeyR" && me && !e.repeat) backOnCourse();
  if (code === "KeyC" && !e.repeat) setCam((camMode + 1) % 3);
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
const touch = new Set();
function pad(name, label, cls, tip) {
  const b = h(`button.rc-pedal.${cls}`, { type: "button", "data-tip": tip, "aria-label": tip });
  b.textContent = label;
  const on = (e) => (e.preventDefault(), touch.add(name), name === "jump" && (jumpTap = true), b.classList.add("on"));
  const off = (e) => (e.preventDefault(), touch.delete(name), b.classList.remove("on"));
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off);
  b.addEventListener("pointercancel", off);
  b.addEventListener("pointerleave", off);
  return b;
}
/**
 * A trick you landed in a park event (ride.js's own count of it): called out, counted here for the HUD at once, and
 * told to the server, which scores it again from the moves it kept (meta/skiing.mjs trick): its word is the score.
 */
function landed(tr) {
  if (tr.pts <= 0) return void flash(tr.clean ? "Too small to count" : "Sketchy landing", false);
  const f = featureAt(K, me.fz), feat = f >= 0 ? K.features[f] : null;
  me.tricks.push({ f, z: me.fz, pts: tr.pts, label: tr.label });
  me.score = Math.max(me.score, parkScore(K, me.tricks, me).score);
  if (me.preview) me.tricks.at(-1).said = true; // (nobody to ask)
  const big = tr.send || tr.pts >= 800;
  Chip.play(big ? "skrBig" : "skrTrick");
  flash(`${big ? "🔥 " : ""}${tr.label} · +${pts(tr.pts)}`, true);
  if (big) callOut(tr.label, { tone: "good" });
  if (K.format !== "pipe" && !feat) toast("Off a feature: that one doesn't count", 1800);
  if (!me.preview) send({ op: "trick", air: tr.air, spin: tr.spin, flip: tr.flip, flipDir: tr.flipDir, grab: tr.grab, grabKind: tr.grabKind, rail: tr.rail, height: tr.height, clean: tr.clean, sw: tr.sw, spinDir: tr.spinDir, slide: tr.slide, slideSw: tr.slideSw, press: tr.press, pressKind: tr.pressKind, spinOn: tr.spinOn });
  hud(true);
}
/** Back on the course (R, ↺): the server stands you on the racing line where you are down the hill, stopped. */
/**
 * A step on a Nordic course (nordic.js): Space (or SPRINT) sprints while the legs have it. Stopped on a biathlon's
 * mat the skis hold still, the same keys aim the sights and Space fires: five shots, then you ski on.
 */
/**
 * One step on a jump hill (jump.js): the take-off, the V, the telemark. A word on the take-off as it happens, and what
 * the jump came to the moment it lands (the server judges it from your moves: its word follows on the board).
 */
function jumpFrame(step) {
  const J = me.J, H = K.hill, pop = J.popZ;
  const evs = jumpStep(me.ride, J, K, step, me.inp);
  if (pop == null && J.popZ != null && !me.saidPop) {
    const off = H.lip - J.popZ, good = off >= 0 && off < 2.5;
    me.saidPop = true;
    flash(off < 0 ? "Late take-off" : off < 1 ? "🦅 Perfect take-off!" : good ? "Good take-off" : "Early take-off", good);
    Chip.play(off >= 0 && off < 1 ? "skrTrick" : "skrGate");
  } else if (J.phase === "flight" && J.popZ == null && J.air > HILL.late && !me.saidPop) (me.saidPop = true), flash("No take-off", false);
  for (const e of evs) {
    if (e.type !== "jumped") continue;
    const style = styleOf(e, judgeSeed(S.race?.n ?? 0, S.seat ?? 0)), score = jumpPoints(H, e.d, style);
    me.jumped = { d: e.d, style, score };
    me.score = score;
    Chip.play(e.crash ? "skrMiss" : e.d >= H.k ? "skrBig" : "skrTrick");
    flash(`${e.d} m${e.crash ? "" : e.tele ? " · telemark!" : " · no telemark"}`, !e.crash);
    if (e.d >= H.k && !e.crash) callOut(`${e.d} m`, { tone: "good" });
    if (!me.preview) send({ op: "jump", d: e.d });
    hud(true);
  }
  return evs;
}
const HACK = { x: -0.34, z: 0.6 }; // (where a stone waits to be thrown)
/**
 * Curling, each frame: your broom, your weight and your turn while the stone is yours; your sweeping while it slides;
 * the stones where the server has them (drawn between its last two words); the panel. Back: where the camera looks.
 */
function curlFrame(dt, sNow) {
  const G = S.race.curl, z0 = K.curl.z0;
  if (!G) return world.stones([]), world.broom(null), (curl.list = []), (curl.broomAt = null), curlUi(null), null;
  const mine = Boolean(me) && !me.preview && G.by === S.seat, side = Boolean(me) && !me.preview && sideOf(S.seat) === G.side, tag = `${S.race.n}:${G.n}`, aiming = mine && G.phase === "aim" && curl.sent !== tag;
  if (aiming) {
    const inp = me.inp, grab = grabbing(), hand = own?.stone?.on || own?.stone?.thrown ? own.stone : null;
    if (hand) (curl.aim = hand.aim), (curl.v = hand.v ?? curl.v), (curl.turn = hand.turn ?? curl.turn); // (in your own hand, in VR)
    else {
      curl.aim = clamp(curl.aim - inp.steer * 0.8 * dt, -SHEET.aim, SHEET.aim); // (right on the stick is right on the sheet: −x)
      curl.v = clamp(curl.v + inp.fwd * 0.6 * dt, SHEET.v[0], SHEET.v[1]);
      if (grab && !curl.grabWas && !byArm()) (curl.turn = -curl.turn), Chip.play("skrGate"); // (a hand that closes takes the stone)
    }
    curl.grabWas = grab;
    if (inp.jump || hand?.thrown) (curl.sent = tag), send({ op: "throw", aim: round2(curl.aim), v: Math.round(curl.v * 1000) / 1000, turn: curl.turn }), Chip.play("skrGate");
  }
  if (me) me.inp.jump = false;
  const sweep = side && G.phase === "slide" && (pushing() || Boolean(own?.rubs)); // (your side's stone, whoever threw it)
  if (sweep !== curl.sweeping) (curl.sweeping = sweep), send({ op: "sweep", on: sweep });
  // the stones, a little behind the server's newest word so there are always two to draw between
  const at = sNow - 120, list = [], A = curl.prev, B = curl.now;
  let live = null;
  const rows = B?.rows ?? G.stones, last = rows.reduce((m, r) => Math.max(m, r[0]), 0);
  for (const r of rows) {
    if (r[4]) continue;
    let x = r[2], z = r[3];
    const p = A?.rows.find((q) => q[0] === r[0]);
    if (p && B.t > A.t && at < B.t) {
      const k = clamp((at - A.t) / (B.t - A.t), 0, 1);
      (x = p[2] + (x - p[2]) * k), (z = p[3] + (z - p[3]) * k);
    }
    const s = { k: r[0], x, z, color: SIDES[r[1]].tone };
    list.push(s);
    if ((G.phase === "slide" || G.phase === "lie") && r[0] === last && r[1] === G.side) live = s; // (the stone just thrown)
  }
  // (the stone in the thrower's hand: at the hack, then out to the hog line with them)
  // (by their right hand, so it shows from behind them; onto the middle line as they slide out)
  // (in VR it's under your own hand, and goes from where you let go)
  const at0 = mine && (own?.stone?.on || own?.stone?.thrown) ? (curl.from = { x: own.stone.x, z: own.stone.z, tag }) : curl.from?.tag === tag ? curl.from : HACK;
  const k = G.phase === "deliver" ? clamp((sNow - G.at) / (G.deliverMs || SHEET.deliverMs), 0, 1) : 0, hand = G.phase === "aim" || G.phase === "deliver" ? at0.z + (SHEET.hog - at0.z) * k ** 1.6 : null;
  if (hand != null && G.by != null) list.push({ k: 0, x: at0.x * (1 - k), z: hand, color: SIDES[G.side].tone });
  const inHand = hand != null ? list.at(-1) : live ?? { x: 0, z: 0 };
  stoneGrip.position.set(inHand.x, K.heightAt(0, z0) + 0.25, z0 + inHand.z);
  stoneGrip.updateMatrixWorld();
  // (the line: your own broom, or the one a computer player was given)
  (curl.list = list), (curl.live = live), (curl.broomAt = aiming ? curl.aim : G.phase === "aim" || G.phase === "deliver" ? G.broom ?? (mine ? curl.aim : 0) : null);
  castCurlers(G);
  world.stones(list);
  world.broom(aiming ? curl.aim : null);
  if (!me && mapTick++ % 6 === 0) drawMap(); // (watching: the house's map all the same)
  curlUi(G, mine, aiming, sNow, side);
  const fz = G.phase === "done" ? SHEET.tee - 2 : live ? Math.min(live.z, SHEET.tee - 0.5) : hand ?? (G.phase === "aim" ? 0.8 : SHEET.tee - 2);
  return { x: live ? live.x * 0.6 : 0, y: K.heightAt(0, z0 + fz), z: z0 + fz, yaw: 0, speed: 0, heading: 0 };
}
/**
 * Curling: what each of the eight is doing for this stone. The side that throws: its thrower, two sweepers and its skip,
 * holding the broom in the house (the last of its four, or the one before when the skip throws). The other side: whoever
 * throws next by the hack, their skip behind the house, the other two beside the sheet.
 */
function castCurlers(G) {
  const key = `${S.race.n}:${G.n}:${G.by}:${G.next}:${S.race.racers.length}`;
  if (key === curl.castKey) return;
  curl.castKey = key;
  curl.cast.clear();
  for (const side of [0, 1]) {
    const four = S.race.racers.filter((r) => (r.slot ?? 0) % 2 === side && r.result?.dnf == null).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0)).map((r) => r.id), lead = side === G.side ? G.by : G.next ?? four[0];
    const rest = four.filter((id) => id !== lead), skip = rest.pop();
    curl.cast.set(lead, { side, job: side === G.side ? "throw" : "next" }).set(skip, { side, job: side === G.side ? "skip" : "look" });
    rest.forEach((id, k) => curl.cast.set(id, { side, k, job: side === G.side ? "sweep" : "wait" }));
  }
}
/**
 * Curling: where racer `id` (drawn as o) is now, into pose st. The thrower: down in the hack with the stone, out with it to
 * the hog line, then up and after it. The sweepers: waiting at the hog line, then one on each side of the stone, scrubbing
 * while it's swept. The skip: in the house, the broom where the stone should go. (Your own eyes, in VR: a step behind your
 * side's stone, the ice ahead of it in your broom's reach.)
 */
function curlPose(o, id, st, dt, sNow) {
  const G = S.race?.curl, z0 = K.curl.z0, edge = SHEET.half;
  if (!G) return void (o.cp = { x: st.x, z: st.z }); // (before the first stone: where the helicopter's drop has them)
  const { side = sideOf(id), job = "wait", k: nth = 0 } = curl.cast.get(id) ?? {}, off = side ? 1 : -1, s = curl.live, slides = G.phase === "slide" && Boolean(s), eyes = Boolean(SEE.eyes && me?.o === o), c = (o.cp ??= { x: st.x, z: st.z });
  let x, z, yaw = 0, walk = 4.4, does = "wait", sweep = false, ice = false;
  const k = G.phase === "deliver" ? clamp((sNow - G.at) / (G.deliverMs || SHEET.deliverMs), 0, 1) : 0, far = SHEET.tee + 0.6;
  if (G.phase === "done") (x = off * (0.7 + (Math.abs(id) % 4) * 0.55)), (z = SHEET.tee - 3.4), (yaw = Math.PI), (ice = true), (walk = 3.4); // (both sides up to the house, round the stones)
  else if (job === "throw" && G.phase === "aim") (x = 0.24), (z = 0.1), (does = "hack"), (walk = 8), (ice = true);
  else if (job === "throw" && G.phase === "deliver") (x = 0.24 * (1 - k) + 0.34 * k), (z = 0.1 + (SHEET.hog - 0.62) * k ** 1.6), (does = "hack"), (walk = 40), (ice = true);
  else if (eyes && s && (job === "throw" || job === "sweep")) (x = s.x + 0.65), (z = Math.min(s.z - 1.15, far)), (walk = 14), (ice = true), (sweep = slides && curl.sweep), (does = "sweep");
  else if (job === "throw") (x = clamp((s?.x ?? 0) * 0.5 + 0.3, -1, 1)), (z = s ? Math.min(SHEET.hog - 0.5 + (s.z - SHEET.hog) * 0.62, SHEET.farHog) : SHEET.hog), (walk = 3.2), (ice = true);
  else if (job === "sweep") {
    const by = nth ? -1 : 1;
    if (G.phase === "aim") (x = by * (edge - 0.5)), (z = SHEET.hog - 1.6 + nth * 0.5), (yaw = by * -0.5), (walk = 5), (ice = true);
    else {
      // (off with the stone as it's let go, one on each side of it, a step ahead; they let it go at the tee line)
      // (through your own eyes you go down the ice over the stone: they're ahead of you there, not beside your head)
      const at = s ?? { x: 0, z: Math.max(SHEET.hog - 1.6, (k ** 1.6) * SHEET.hog) }, wide = SEE.eyes ? 1.15 : 0.92;
      (x = at.x + by * wide), (z = Math.min(at.z + (SEE.eyes ? 1.5 : 0.1) + nth * 0.22, far)), (walk = 14), (ice = true), (sweep = slides && curl.sweep && s.z < far), (does = "sweep"), (st.reach = by * (0.06 - wide));
    }
  } else if (job === "skip") (x = clamp(curl.broomAt ?? c.x, -edge + 0.5, edge - 0.5)), (z = SHEET.tee + (curl.broomAt == null ? 1.35 : 0.5)), (yaw = Math.PI), (ice = true), (walk = 2.6), (does = curl.broomAt == null ? "wait" : "hold");
  else if (job === "look") (x = off * 1.15), (z = SHEET.back + 0.75), (yaw = Math.PI), (walk = 3);
  else if (job === "next") (x = off * (edge + 0.75)), (z = 0.9), (yaw = -off * 0.9), (walk = 6);
  else (x = off * (edge + 0.75)), (z = SHEET.hog - 1 + nth * 1.1), (yaw = -off * 1.2), (walk = 5);
  // (on foot from one place to the next, never in a blink, and never down the ice at the next stone: over the board first,
  // along the side, then in)
  const cz = c.z - z0;
  if (Math.abs(z - cz) > (ice && walk > 6 ? 99 : 2.6) && does !== "hack") {
    const lane = off * (edge + 0.75);
    if (Math.abs(c.x - lane) > 0.3) (x = lane), (z = cz);
    else x = lane;
  }
  const d = Math.hypot(x - c.x, z - cz), step = Math.min(d, (d > 7 ? Math.max(walk, 7.5) : walk) * dt); // (far to go: at a run)
  if (d > 1e-4) (c.x += ((x - c.x) / d) * step), (c.z += ((z - cz) / d) * step);
  const moving = d > 0.15 && does !== "hack" && does !== "sweep", face = moving ? Math.atan2(x - c.x, z - cz) : yaw;
  c.yaw = (c.yaw ?? face) + clamp(wrapAngle(face - (c.yaw ?? face)), -dt * 9, dt * 9);
  Object.assign(st, { x: c.x, y: K.heightAt(c.x, c.z), z: c.z, yaw: c.yaw, code: 1, job: does, tuck: does === "hack" ? 1 : does === "sweep" ? (sweep ? 0.62 : 0.3) : 0, edge: 0, push: moving || (does === "sweep" && d > 0.02) ? 1 : 0, brake: 0, sweep });
}
/** Curling's panel: your broom, weight and turn while the stone is yours; "hold to sweep" while your side's slides; else whose stone it is. */
function curlUi(G, mine = false, aiming = false, sNow = 0, side = false) {
  const who = G?.by != null ? S.race.racers.find((r) => r.id === G.by)?.name ?? "" : "", ours = side && !mine;
  const w = curl.v / TEE_WEIGHT, word = w < 0.955 ? "a guard, short of the house" : w < 0.985 ? "the front of the house" : w <= 1.015 ? "the button's weight" : w <= 1.04 ? "the back of the house" : w < 1.2 ? "a hit" : "a hard hit";
  const state = !G || G.phase === "done" || !me ? "" : aiming ? `aim|${curl.aim.toFixed(2)}|${curl.v.toFixed(2)}|${curl.turn}|${Math.ceil((G.at + G.aimMs - sNow) / 1000)}` : side && (G.phase === "slide" || (mine && G.phase === "deliver")) ? `sweep|${curl.sweep ? 1 : 0}|${who}` : G.phase === "aim" && !mine ? `wait|${who}|${G.side}` : "";
  if (state === curl.key) return;
  curl.key = state;
  el.range.hidden = !state;
  if (!state) return;
  el.range.dataset.kind = state.startsWith("wait") ? "curl-wait" : "curl";
  if (aiming) {
    const bar = (curl.v - SHEET.v[0]) / (SHEET.v[1] - SHEET.v[0]), tee = (TEE_WEIGHT - SHEET.v[0]) / (SHEET.v[1] - SHEET.v[0]);
    el.range.replaceChildren(
      h("b.sk-range-head", {}, `🥌 Your stone · ${Math.max(0, Math.ceil((G.at + G.aimMs - sNow) / 1000))} s`),
      h("div.sk-curl-bar", { style: `--v:${bar.toFixed(3)};--tee:${tee.toFixed(3)}` }, h("i"), h("u")),
      h("small.sk-range-foot", {}, `Weight: ${word} · Turn: ${curl.turn > 0 ? "right ↻" : "left ↺"} · Broom ${Math.abs(curl.aim) < 0.05 ? "on the middle" : `${Math.abs(curl.aim).toFixed(1)} m ${curl.aim > 0 ? "left" : "right"}`}`),
      ...(coarse && !SEE.on ? [] : [h("small.sk-range-foot", {}, byArm() ? "Squeeze to take it. Look: your line. Twist: its turn. Push, let go" : `${keyed("A D")} broom · ${keyed("W S")} weight · ${keyed("E")} turn · ${keyed("Space")} throws`)]), // (a phone's pads say what they are)
    );
  } else if (state.startsWith("sweep")) el.range.replaceChildren(h("b.sk-range-head", {}, curl.sweep ? "🧹 Sweeping!" : ours ? `🥌 ${who}'s stone` : "🥌 Your stone"), h("small.sk-range-foot", {}, coarse && !SEE.on ? "Hold THROW to sweep: further and straighter" : byArm() ? "Rub the ice with your broom: further and straighter" : `Hold ${keyed("Space")} to sweep: further and straighter`));
  else el.range.replaceChildren(h("small.sk-range-foot", {}, `🥌 ${who} to throw for ${SIDES[G.side].name}`));
}
/** One step on an ice oval: the stride, the sprint and the legs; the laps as this page counts them (the server's count stands). */
function skateFrame(step, auto) {
  const s = me.ride.s, inp = me.inp, rink = K.rink;
  inp.jump = false;
  const evs = me.ride.step(step, inp, me.legs, auto ? Boolean(inp.sprint) : pushing() || rushing());
  if (!me.home) {
    const lap = lapOf(me.laps, rink), f = lapStep(me.laps, rink, s.x, s.z), now = lapOf(me.laps, rink);
    if (f >= 0) (me.home = true), !me.done && flash("🏁 Finish!", true);
    else if (now !== lap && !me.done) Chip.play("skrGate"), flash(now === rink.laps ? "🔔 Last lap!" : `Lap ${now} of ${rink.laps}`, true);
  }
  return evs;
}
/** A step on a snow machine: the gas, the brake and the bars; the laps, as on an ice oval. */
function motorFrame(step, auto) {
  const s = me.ride.s, inp = me.inp, rink = K.rink;
  if (auto) motorInput(me.d, s, K, step, inp);
  else (inp.thr = inp.fwd), (inp.sport = true), (inp.hop = inp.jump), (inp.roll = 0);
  inp.jump = false;
  const evs = me.ride.step(step, inp);
  if (!me.home) {
    const lap = lapOf(me.laps, rink), f = lapStep(me.laps, rink, s.x, s.z, 4), at = lapOf(me.laps, rink);
    if (f >= 0) (me.home = true), !me.done && flash("🏁 Finish!", true);
    else if (at !== lap && !me.done) Chip.play("skrGate"), flash(at === rink.laps ? "🔔 Last lap!" : `Lap ${at} of ${rink.laps}`, true);
  }
  return evs;
}
function nordicFrame(step, auto) {
  const s = me.ride.s, inp = me.inp, gun = own?.rifle?.on && !auto ? own.rifle : null, fire = inp.jump || (auto && inp.shot) || Boolean(gun?.fired);
  me.clock += step;
  if (gun) gun.fired = false;
  inp.jump = false;
  const at = me.done ? null : rangeStep(K, me.shoot, s.z, Math.hypot(s.vx, s.vz), me.clock);
  if (at !== me.at) rangeUi((me.at = at));
  // (a word before each range, and one if you ski past it)
  for (const r of me.done ? [] : K.ranges) {
    const b = me.shoot[r.i];
    if (!b.told && !b.done && r.z - s.z < 50 && r.z - s.z > 0) (b.told = 1), toast(`🎯 Range ${r.i + 1} ahead: slow down and stop on the mat`, 3200);
    else if (b.done && !b.shots && b.told === 1) (b.told = 2), toast(`Skied past the range: ${RANGE.shots} misses, +${(RANGE.shots * RANGE.missMs) / 1000} s`, 3200);
  }
  let sprint = auto ? Boolean(inp.sprint) : pushing() || rushing();
  if (at) {
    if (gun) (me.aim[0] = gun.aim[0]), (me.aim[1] = gun.aim[1]); // (your own hands' aim, in VR)
    else if (!auto) {
      me.aim[0] = clamp(me.aim[0] + inp.steer * RANGE.aim * step, -RANGE.reach[0], RANGE.reach[0]);
      me.aim[1] = clamp(me.aim[1] + inp.fwd * RANGE.aim * step, -RANGE.reach[1], RANGE.reach[1]);
    }
    // (your skis are held on the mat; the auto-rider holds its own, a little further on)
    if (!auto) (inp.steer = 0), (inp.fwd = -1);
    sprint = false;
    if (fire) fireShot(at, auto);
  }
  return nordicStep(me.ride, me.legs, step, inp, sprint);
}
/** A shot at the range you're stopped at: judged here at once (nordic.js shoot), and told to the server, whose word it is. */
function fireShot(b, auto) {
  const seed = seedOf(S.race?.n ?? 0, S.seat ?? 0, b.i), t = me.clock - b.at;
  if (auto) {
    // (the auto-rider aims at the next target standing, less the sway; wide when its dice say a miss)
    let k = 0;
    while (k < RANGE.shots - 1 && b.down & (1 << k)) k++;
    const sw = swayAt(seed, b.kind, t);
    (me.aim[0] = k - 2 - sw[0] + (me.inp.hit ? 0 : 0.6)), (me.aim[1] = -sw[1]);
  }
  const hit = shoot(b, seed, t, me.aim[0], me.aim[1]);
  if (hit === null) return;
  Chip.play(hit >= 0 ? "skrHit" : "skrShot");
  flash(hit >= 0 ? "🎯 Hit" : `✗ Miss · +${RANGE.missMs / 1000} s`, hit >= 0);
  if (!me.preview) send({ op: "shot", r: b.i, t, ax: me.aim[0], ay: me.aim[1] });
  world.targets(b.i, b.down);
  rangeUi(b.done ? (me.at = null) : b);
}
/** The sights at a biathlon's range (b: the range you're stopped at, or null: put away): five targets, and where you're aiming. */
function rangeUi(b) {
  el.range.hidden = !b;
  if (el.fire) el.fire.textContent = b ? "FIRE" : "SPRINT";
  if (!b) return;
  me.aim[0] = me.aim[1] = 0;
  el.range.dataset.kind = b.kind;
  el.range.dataset.own = armed() ? "1" : "0"; // (the plates stand in the world then: hands.js)
  el.range.style.setProperty("--r", RANGE.kinds[b.kind].r);
  el.range.replaceChildren(
    h("b.sk-range-head", {}, `🎯 Range ${b.i + 1} · ${RANGE.kinds[b.kind].name}`),
    h("div.sk-range-view", {}, ...Array.from({ length: RANGE.shots }, (_, k) => h(`i.sk-target${b.down & (1 << k) ? ".down" : ""}`, { style: `--k:${k - 2}` })), h("u.sk-sight")),
    h("small.sk-range-foot", {}, `Shot ${Math.min(RANGE.shots, b.shots + 1)} of ${RANGE.shots} · ${coarse && !SEE.on ? "◀ ▶ TUCK BRAKE aim · FIRE shoots" : armed() ? "Trigger fires" : `${SEE.on ? keyed("A D") : "A D W S"} aim · ${keyed("Space")} fires`} · miss: +${RANGE.missMs / 1000} s`),
  );
}
/** Each frame at a range: the sights where the aim and the sway put them. */
function rangeSights() {
  const b = me?.at, sight = b && el.range.querySelector(".sk-sight");
  if (!sight) return;
  if (el.range.dataset.own !== (armed() ? "1" : "0")) rangeUi(b);
  const sw = swayAt(seedOf(S.race?.n ?? 0, S.seat ?? 0, b.i), b.kind, me.clock - b.at);
  sight.style.setProperty("--x", (me.aim[0] + sw[0]).toFixed(3));
  sight.style.setProperty("--y", (-(me.aim[1] + sw[1])).toFixed(3));
}
function backOnCourse() {
  if (!me || me.done || performance.now() - me.askedReset < 1500) return;
  me.askedReset = performance.now();
  send({ op: "reset" });
}
/** The controls this frame into ride.js's input: steer (−1…1, right is +), fwd (1 tuck, −1 snowplough), jump, grab. */
function readControls(inp) {
  const gp = navigator.getGamepads?.()?.find((p) => p);
  let x = (keys.has("KeyD") || keys.has("ArrowRight") || touch.has("right") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") || touch.has("left") ? 1 : 0);
  let y = (keys.has("KeyW") || keys.has("ArrowUp") || touch.has("tuck") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") || touch.has("brake") ? 1 : 0);
  let jump = jumpTap, grab = keys.has("KeyE") || touch.has("grab"); // (a jump is a press, as at the resort: ride.js takes it once)
  if (gp) {
    const b = gp.buttons.map((q) => q.pressed), edge = (i) => b[i] && !padWas[i];
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    x += dz(gp.axes[0] ?? 0) + (b[15] ? 1 : 0) - (b[14] ? 1 : 0);
    y += -dz(gp.axes[1] ?? 0) + (b[12] ? 1 : 0) - (b[13] ? 1 : 0) + (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
    jump ||= edge(0);
    grab ||= b[2];
    if (edge(1)) backOnCourse();
    padWas = b;
  } else padWas = []; // (a pad that dropped out holds nothing)
  jumpTap = false;
  inp.steer = clamp(x, -1, 1);
  inp.fwd = clamp(y, -1, 1);
  inp.jump = Boolean(jump);
  inp.grab = Boolean(grab);
  if (SEE.body && me && !K.curl && !me.at) byBody(SEE.body, inp, me.ride.s);
  return inp;
}
/** In VR, what your body does on them (vr/body.js): each event's own way. */
function byBody(B, inp, s) {
  if (K.hill) {
    // (the take-off's yours to spring; then lean out over your skis for the V, and sink into the telemark)
    inp.jump = B.sprung() || inp.jump;
    if (!s.onSnow && Math.abs(inp.fwd) < 0.3) inp.fwd = B.low > 0.45 ? -1 : B.fore > 0.3 ? 1 : inp.fwd;
  } else if (K.motor) {
    // (both hands on the bars: they steer; else you lean it)
    const bars = own?.bars;
    (inp.steer = clamp(inp.steer + (bars ?? B.steer), -1, 1)), (inp.jump = B.sprung() || inp.jump);
    if (bars != null) inp.grab = false;
  }
  else B.skis(inp, s, SKI.pushMax, Boolean(K.nordic || K.rink || K.chute), !K.rink); // (on skates it's your arms alone that stride)
}

// --- the camera: behind you down the hill (C: closer, further back, your own eyes) ------------------------------------------
let camMode = 0, camSet = false, camYaw = 0, camAir = 0;
const camAt = new THREE.Vector3(), camLook = new THREE.Vector3(), wantAt = new THREE.Vector3(), wantLook = new THREE.Vector3(), camSee = new THREE.Vector3();
let shake = 0;
function setCam(m) {
  camMode = m;
  camSet = false;
}
// your own hands in VR (hands.js, fetched with the first picture there): what they're at now, and what they do
let own = null, ownAt = 0;
const byArm = () => Boolean(SEE.on) && VP.arms === "on" && VP.view === "eyes", armed = () => byArm() && Boolean(own?.step);
function byHands(dt, main, off, head) {
  if (!own) return (own = {}), void import("./hands.js").then((m) => (own = m.createSkiHands(scene))).catch(() => {});
  if (!own.step) return;
  ownAt = performance.now();
  const G = S.race?.curl, s = me?.ride.s, b = me && !me.done ? me.at : null, z0 = K?.curl?.z0, y = K?.curl ? K.heightAt(0, z0) : 0, ours = Boolean(G && K?.curl && me && !me.preview && sideOf(S.seat) === G.side), mine = ours && G.by === S.seat;
  own.step(dt, main, off, head, {
    stone: mine && G.phase === "aim" && curl.sent !== `${S.race.n}:${G.n}` ? { z0, y, aim: curl.aim } : null,
    broom: ours && (G.phase === "slide" || (mine && G.phase === "deliver")) ? { y } : null, // (your side's stone, whoever threw it)
    range: b ? { i: b.i, kind: b.kind, down: b.down, sway: swayAt(seedOf(S.race?.n ?? 0, S.seat ?? 0, b.i), b.kind, me.clock - b.at), you: { x: s.x, y: s.y, z: s.z, yaw: Math.atan2(K.cx(s.z + 1) - K.cx(s.z), 1), still: Math.hypot(s.vx, s.vz) < 0.3 } } : null,
    bars: K?.motor && me && !me.done ? { yaw: camYaw, grips: me.o.machine?.userData.grips } : null,
  });
}
// in VR (vr/see.js): your own eyes, your skis' way ahead
SEE.page = { hands: byHands, twoHands: () => Boolean(own?.both), eyes: (on) => (setCam(on ? 2 : 0), on || own?.away?.()), me: () => (me && camMode === 2 && camSet ? { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: camYaw + Math.PI, goes: true, hide: me.o.av.root } : null),
  // (you see your own skis or board under you, and your poles are in your hands)
  get keep() {
    return me?.o.av.skiRig ?? null;
  },
  gear: () => (me && !me.done && !me.at && !K?.curl && !K?.chute && !K?.motor && !K?.rink && !K?.hill && myGear.ride !== "board" ? { key: `poles ${myGear.poles?.color}`, both: true, make: () => vrPole(myGear.poles?.color ?? "#c6f000") } : null),
};
/** A ski pole, down from your hand. */
function vrPole(color) {
  const g = new THREE.Group(), p = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.4 }), dark = new THREE.MeshStandardMaterial({ color: "#1a1f22", roughness: 0.8 });
  const add = (top, low, h, y, m) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(top, low, h, 14), m);
    (o.position.y = y), p.add(o);
  };
  add(0.0105, 0.007, 1.12, -0.6, paint), add(0.019, 0.017, 0.15, 0.01, dark), add(0.022, 0.02, 0.02, 0.09, paint), add(0.03, 0.052, 0.016, -1.06, dark), add(0.004, 0.002, 0.05, -1.18, dark);
  (p.rotation.x = Math.PI / 2), (p.position.y = 0.09);
  return g.add(p);
}
/** Follows p { x, y, z, yaw, speed, air }. In the air it looks at you: a trick is always in the middle of the picture (aircam.js). */
function chase(dt, p) {
  const first = camMode === 2;
  const dy = airTurns(p.air, p.speed) ? Math.atan2(Math.sin(p.yaw - camYaw), Math.cos(p.yaw - camYaw)) : 0;
  camYaw = camSet ? camYaw + dy * (1 - Math.exp(-dt * (first ? 14 : K?.rink ? 5.5 : 3.6))) : p.yaw; // (round an oval the camera keeps up with the turn)
  const round = first ? 0 : hookOf("sendSkiing")?.side ?? 0; // (a photo from the side: the playtest hook's `side`, radians round you)
  const sx = Math.sin(camYaw + round), sz = Math.cos(camYaw + round), sp = Math.min(34, p.speed);
  if (first) {
    // (on a sled: where its rider's eyes are, a bobsled's pilot sat up, a skeleton's at its nose, a luge's at its back)
    const eye = K?.chute ? SEAT[K.sled]?.eye ?? [0.75, 0.15] : K?.motor ? (K.motor === "sled" ? [1.95, -0.2] : [2.3, 0]) : [1.5, 0.15]; // (a rider's: sat on a snowmobile, stood on a snow bike's pegs)
    wantAt.set(p.x + sx * eye[1], p.y + eye[0], p.z + sz * eye[1]);
    const gy = world.heightAt(p.x + sx * 14, p.z + sz * 14);
    wantLook.set(p.x + sx * 14, gy + 1.1, p.z + sz * 14);
  } else {
    // (an ice track: low and close behind the sled, so the walls go by)
    // (an ice oval: higher, over the heads of the line skating behind you; a curling sheet: close over the hack)
    const dist = K?.chute ? (camMode === 1 ? 8.5 : 4.6) + sp * 0.05 : K?.curl ? (camMode === 1 ? 6.5 : 4.2) : (camMode === 1 ? 11.5 : K?.motor || K?.rink ? 6.6 : 5.2) + sp * (K?.motor || K?.rink || camMode === 1 ? 0.07 : -0.045); // (the camera trails by sp / 7.5 m more as it follows)
    const up = K?.chute ? (camMode === 1 ? 3.4 : 1.75) : K?.curl ? (camMode === 1 ? 4.4 : 3) : K?.motor ? (camMode === 1 ? 5.2 : 3.3) : K?.rink ? (camMode === 1 ? 6.2 : 4.3) : camMode === 1 ? 4.4 : 2.3;
    const bx = p.x - sx * dist, bz = p.z - sz * dist;
    wantAt.set(bx, Math.max(p.y + up, world.heightAt(bx, bz) + 1.5), bz);
    const ahead = 5 + sp * 0.28;
    // (somebody skiing between you and the camera: it looks over them)
    let block = 0;
    for (const o of others.values()) {
      const q = o.av.root.position, dx = q.x - p.x, dz = q.z - p.z, back = -(dx * sx + dz * sz);
      if (o.shown && back > 0.5 && back < dist + 2.5 && Math.abs(dx * sz - dz * sx) < 1.25) block = 1;
    }
    camLift += (block * 1.7 - camLift) * Math.min(1, dt * 3);
    wantAt.y += camLift;
    wantLook.set(p.x + sx * ahead, Math.min(p.y + 1.2, world.heightAt(p.x + sx * ahead, p.z + sz * ahead) + 1.6), p.z + sz * ahead);
  }
  camAir = first ? 0 : camSet ? airBlend(camAir, Boolean(p.air), dt) : p.air ? 1 : 0;
  if (!camSet) camAt.copy(wantAt), camLook.copy(wantLook), (camSet = true);
  else {
    camAt.lerp(wantAt, 1 - Math.exp(-dt * (first ? 30 : 7.5)));
    camLook.lerp(wantLook, 1 - Math.exp(-dt * (first ? 20 : 9)));
  }
  // never under the snow (a roller, the valley's side)
  const g = world.heightAt(camAt.x, camAt.z) + (first ? 0.9 : 1.1);
  if (camAt.y < g) camAt.y = g;
  camera.position.copy(camAt);
  if (shake > 0.001 && !reduced) camera.position.x += (Math.random() - 0.5) * shake, (camera.position.y += (Math.random() - 0.5) * shake);
  shake *= Math.exp(-dt * 7);
  camera.lookAt(camAir > 0 ? airLook(camSee, camLook, p, camAir) : camLook);
  // the view leans with you, a little
  camRoll += ((reduced || !me ? 0 : -(me.o.av.motion.skiLean ?? 0) * (first ? 0.4 : 0.11)) - camRoll) * Math.min(1, dt * 6);
  if (Math.abs(camRoll) > 1e-4) camera.rotateZ(camRoll);
  // speed opens the view a little
  const fov = (camera.aspect < 0.8 ? 76 : 64) + (reduced ? 0 : (sp / 34) * 9);
  if (Math.abs(camera.fov - fov) > 0.15) (camera.fov += (fov - camera.fov) * Math.min(1, dt * 4)), camera.updateProjectionMatrix();
}

// --- the frame ----------------------------------------------------------------------------------------------------------------
let camRoll = 0, camLift = 0;
let last = performance.now(), countBeep = null, sprayT = 0;
const t0 = performance.now(), tmpO = {}, focus = { x: 0, y: 0, z: 0 }, mePose = {};
const heliPose = { p: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, low: 0 }, film = { p: new THREE.Vector3(), look: new THREE.Vector3(), blend: 0 }, dropOut = {}, dropOrder = new Map();
let dropFor = "";
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return;
  // (a slow frame is skied in full, in steps: the clock that judges the race is the server's, so the hill never runs slow)
  const dt = clamp((now - last) / 1000, 0, 0.25), t = (now - t0) / 1000;
  last = now;
  E.resize();
  if (!world || !K) return void E.render(dt);
  if (own?.step && now - ownAt > 400) own.away(); // (no hands of yours here for a while)
  const sNow = serverNow();
  // the helicopter's drop before the count (heli.js): s seconds into it (0 while everyone waits aboard), or −1: none on
  // (window.sendSkiing.freeze = s holds it at s, for photos)
  const rv = S.race, frozen = hookOf("sendSkiing")?.freeze;
  const s0 = frozen != null && rv ? frozen : rv?.intro && plan && rv.phase !== "over" ? (sNow - (rv.goAt - (rv.count ?? 3000) - rv.intro)) / 1000 : -99;
  const introS = s0 > -2 && s0 < plan.T + DROP.gone ? Math.max(0, s0) : -1, dropping = introS >= 0 && introS < plan.T;
  if (dropping && dropFor !== `${rv.n}:${rv.racers.length}`) {
    // who gets out when: the far places first
    dropFor = `${rv.n}:${rv.racers.length}`;
    dropOrder.clear();
    [...rv.racers].filter((r) => !r.late).sort((a, b) => Math.abs(K.slots[b.slot]?.x ?? 0) - Math.abs(K.slots[a.slot]?.x ?? 0) || a.slot - b.slot).forEach((r, j) => dropOrder.set(r.id, j));
  }
  if (introS >= 0) {
    plan.heli(introS, heliPose);
    heli.place(heliPose);
    heli.root.visible = true;
    heli.update(dt, t);
    snd.heli(heliPose.p.distanceTo(camera.position));
    // its wash blows the snow out from under it
    if (heliPose.low > 0.3)
      for (let k = TIER === 1 ? 1 : 4; k > 0; k--) {
        const a = Math.random() * 6.283, r = 3 + Math.random() * 4.5, x = heliPose.p.x + Math.cos(a) * r, z = heliPose.p.z + Math.sin(a) * r;
        world.spray(x, world.surfaceAt(x, z), z, Math.cos(a) * 7 * heliPose.low, Math.sin(a) * 7 * heliPose.low, 1);
      }
  } else if (heli.root.visible) (heli.root.visible = false), snd.heli(null);
  /** Racer `id` in the drop: still aboard, hopping down or skating to `slot` (into pose st), or in place (st left as it is). */
  const dropPose = (id, slot, st) => {
    st.aboard = false;
    const j = dropOrder.get(id);
    if (!dropping || j == null || !slot) return;
    const d = plan.racer(j, dropOrder.size, slot, introS, dropOut);
    if (!d) st.aboard = true;
    else if (!d.there) Object.assign(st, { x: d.x, y: d.y, z: d.z, yaw: d.yaw, code: d.air ? 2 : 1, push: d.push, tuck: 0, edge: 0, brake: 0, flip: 0, tumble: 0, vy: d.air ? -2 : 0 });
  };
  /**
   * An ice track: racer `id` (start place n, going at goAt) before their turn, into pose st: st.foot is where they are on
   * foot (set down by the helicopter at the place they wait, stood there, then over to the sled as their own count nears),
   * or null once at the sled. The first to go is set down at the block.
   */
  const FOOT = {}, onFoot = (id, n, goAt, st, late) => {
    const pen = n ? penOf(n) : null, slot = K.slots[0], count = rv?.count ?? 3000;
    st.foot = null;
    st.aboard = st.noSled = false;
    if (late) return;
    FOOT.x = NaN;
    dropPose(id, pen ?? slot, FOOT);
    st.aboard = FOOT.aboard;
    st.noSled = Boolean(pen);
    if (!Number.isNaN(FOOT.x)) return void (st.foot = { x: FOOT.x, y: FOOT.y, z: FOOT.z, yaw: FOOT.yaw, v: FOOT.code === 1 ? 3 : 0 });
    if (!pen) return;
    // over to the sled: down into the track behind it as their own count runs (the sled before has gone by then), and
    // their sled is set on the block as they come
    const k = smooth01((sNow - (goAt - count)) / (count * 0.62));
    st.noSled = k < 0.3;
    if (k >= 1) return;
    const bx = slot.x, bz = slot.z - (SLEDS[K.sled].len / 2 + 0.5), x = pen.x + (bx - pen.x) * k, z = pen.z + (bz - pen.z) * k;
    st.foot = { x, y: K.heightAt(x, z), z, yaw: k > 0 ? Math.atan2(bx - pen.x, bz - pen.z) * (1 - k) : pen.yaw, v: k > 0 && k < 1 ? 1.6 : 0 };
  };
  let follow = null, rink = null;
  if (me) {
    const s = me.ride.s, hook = hookOf("sendSkiing"), auto = Boolean(hook?.auto);
    const goAt = me.goAt ?? S.race?.goAt ?? 0, held = me.preview ? !auto : sNow < goAt || still();
    readControls(me.inp);
    if (K.curl && S.race) rink = curlFrame(dt, sNow); // (the stones and the one in a hand, before whoever has hold of it)
    if (!held && !K.curl) {
      if (!me.gone) (me.gone = true), world.wand(true);
      for (let left = dt; left > 1e-4; ) {
        const step = Math.min(1 / 30, left), ax = s.x, az = s.z, wasOn = s.onSnow && !s.rail;
        left -= step;
        if (auto && K.motor) (me.d ??= createSkier(typeof hook.auto === "string" ? hook.auto : "normal")), (me.d.home = Boolean(me.home));
        else if (auto && K.rink) ((me.d ??= Object.assign(createSkier(typeof hook.auto === "string" ? hook.auto : "normal"), { legs: me.legs })).left = me.laps.need - me.laps.run), (me.d.home = me.laps.run >= me.laps.need), skateInput(me.d, s, K, step, me.inp);
        else if (auto && K.chute) sledInput((me.d ??= createSkier(typeof hook.auto === "string" ? hook.auto : "normal")), s, K, step, me.inp);
        else if (auto && K.hill) jumpInput((me.d ??= createSkier(typeof hook.auto === "string" ? hook.auto : "normal")), s, K, me.J, me.inp);
        else if (auto) (K.nordic ? nordicInput : K.event === "park" ? parkInput : skierInput)((me.d ??= createSkier(typeof hook.auto === "string" ? hook.auto : "normal")), s, K, step, me.inp);
        const down = me.done ? null : me.down; // (down the hill, and only a little way back up it: downhill.js)
        if (down) faceDown(down, s, me.inp);
        for (const e of K.hill ? jumpFrame(step) : K.nordic ? nordicFrame(step, auto) : K.motor ? motorFrame(step, auto) : K.rink ? skateFrame(step, auto) : me.ride.step(step, me.inp)) {
          if (K.motor) {
            // (a machine's: thrown off, a fence, a jump landed)
            if (e.type === "crash") Chip.play("skrCrash"), (shake = 0.5), toast("💥 Thrown off! Back on you get…", 1500);
            else if (e.type === "bump" && now - (me.bumpAt ?? 0) > 900) (me.bumpAt = now), Chip.play("skrMiss"), (shake = 0.28), flash("Fence! Speed lost", false);
            else if (e.type === "land" && e.air > 0.7) (shake = Math.min(0.35, e.air * 0.14)), !me.done && flash(e.clean ? `${e.label || "Air"} · ${e.air.toFixed(1)} s` : "😬 Sketchy landing", Boolean(e.clean));
            continue;
          }
          if (e.type === "crash") Chip.play("skrCrash"), (shake = 0.5), toast(e.why === "pads" ? "💥 Into the pads! Up you get…" : e.why === "out" ? "💥 Out of the track! Back on you get…" : e.why === "tree" ? "🌲 Tree! Up you get…" : "💥 Wipeout! Up you get…", 1500);
          else if (e.type === "bump") Chip.play("skrMiss"), (shake = 0.28), flash(K.rink ? "Pads! Speed lost" : "Wall! Speed lost", false);
          else if (e.type === "aboard") Chip.play("skrGate");
          else if (e.type === "land" && e.impact > 5) shake = Math.min(0.4, e.impact * 0.03);
          if (e.type === "land" && e.trick && K.event === "park" && !K.hill && !me.done) landed(e.trick);
        }
        if (down) {
          holdDown(down, K, s);
          if (down.held && now - me.downAt > 5000) (me.downAt = now), toast(K.nordic ? "The course goes the other way: turn round" : "Downhill only: turn back down the hill", 2000);
        }
        // a gate pole on the way through: it whips down, a clack, the near arm up to block it
        if (!K.motor && !K.chute) {
          const v = world.brush(s.x, s.z, s.vx, s.vz);
          if (v > 3) Chip.play("skrClack"), (shake = Math.max(shake, Math.min(0.12, v * 0.005))), me.o.w?.knock(Math.sin(s.x * 9) > 0 ? 1 : -1, 0.8);
        }
        if (wasOn && !(s.onSnow && !s.rail)) me.fz = az; // (where this trick left the snow: the feature it's scored on)
        // the gates you go by, as this page sees them (the server's word follows: the `gate` message)
        if (me.done) continue;
        me.next = judgeGates(K, me.next, ax, az, s.x, s.z, (g, ok, f, lane) => {
          me.lane = lane;
          world.gate(g.i, ok ? "made" : "missed", lane);
          Chip.play(ok ? "skrGate" : "skrMiss");
          flash(ok ? `✓ Gate ${g.i + 1}` : "✗ Missed · +2 s", ok);
          if (ok) me.made++;
        });
        if (finishAt(K, az, s.z) >= 0) flash("🏁 Finish!", true);
        // moguls: each swing of the skis across the fall line in a bump field (the server counts them from your moves)
        if (K.bumps && s.onSnow && !(s.crash > 0) && K.bumpAt(s.z) && countTurn(me.tc, s.heading - Math.atan2(K.cx(s.z + 1) - K.cx(s.z), 1), s.z) !== me.turns) {
          me.turns = me.tc.n;
          me.score = parkScore(K, me.tricks, me).score;
          if (me.turns <= MOGUL_RULES.turnMax) Chip.play("skrGate");
        }
      }
      world.next(me.next < K.gates.length ? me.next : -1, me.lane ?? 0);
      // off the mountain: back on the course
      if (!me.done && !me.preview && (!onCourse(K, s.x, s.z) || Math.abs(s.x - K.cx(s.z)) > RULES.out)) backOnCourse();
    }
    const air = !s.onSnow && !s.rail && s.air > 0.12, code = s.crash > 0 ? 3 : air ? 2 : 1, speed = Math.hypot(s.vx, s.vz);
    // tell the server (10 a second; a stalled link never queues old moves: meta/frames.mjs)
    if (now - me.sentAt > 100 && !me.preview && !K.curl && !still() && !net?.backed) {
      me.sentAt = now;
      send({ op: "mv", p: [round2(s.x), round2(s.y), round2(s.z)], ry: round2(me.ride.yaw), v: [round2(s.vx), round2(s.vz)], f: K.chute ? sledFlags(s) : K.hill ? jumpFlags(s, me.J) : (air ? 1 : 0) | (code === 3 ? 2 : 0) | (s.tuck > 0.5 ? 4 : 0) | (s.brake > 0.5 ? 8 : 0) | (s.grabbing ? 16 : 0) | (s.rail ? 32 : 0) | (me.legs.sprint ? 64 : 0), ...((K.event === "park" || K.motor) && air ? { fl: round2(s.flip) } : {}) });
    }
    Object.assign(mePose, { x: s.x, y: s.y - (s.onSnow ? s.sink ?? 0 : 0), z: s.z, yaw: me.ride.yaw, code, tuck: s.tuck, edge: s.edge, brake: s.brake, push: s.push, flip: s.flip, tumble: s.crashSpin, vy: s.vy, grab: Boolean(s.grabbing), rail: Boolean(s.rail), press: s.pressing ?? 0, vee: K.hill && me.J.phase === "flight" ? me.J.lean : 0, tele: Boolean(K.hill && me.J.phase === "flight" && me.J.teleAt != null), path: Math.atan2(-s.vy, speed) });
    if (K.motor) Object.assign(mePose, { mx: s.x, my: s.y, mz: s.z, mh: me.ride.yaw, pitch: s.pitch + s.flip, roll: s.roll + s.twist, steer: s.bars, v: s.v, grab: Boolean(s.grabbing) });
    if (K.chute) Object.assign(mePose, { on: s.on, v: speed }), onFoot(S.seat, me.slotN, goAt, mePose, me.late || me.preview);
    else if (!me.late && !me.preview) dropPose(S.seat, me.slot, mePose);
    else mePose.aboard = false;
    if (K.curl) curlPose(me.o, S.seat, mePose, dt, sNow);
    poseSkier(me.o, mePose, dt, t);
    if (K.chute && camMode === 2 && !mePose.foot) me.o.av.root.visible = false; // (your own eyes on a sled: you see the sled and the ice, not the back of your head)
    if (K.motor && camMode === 2 && !mePose.aboard) me.o.av.root.visible = false; // (and on a machine: its bars and the track)
    // the track you leave in the snow
    world.trail("me", s.x, s.z, me.ride.yaw, code === 1 && speed > 0.6 && !held && !K.chute && !K.rink, myGear.ride === "board");
    // the spray off your edges in a carve or a snowplough
    sprayT -= dt;
    // (a machine's roost: the snow its track throws up behind it on the gas, and off its skis on the brake)
    if (K.motor && code === 1 && speed > 3 && sprayT <= 0 && (s.thr > 0.5 || s.brake > 0.3)) {
      const fx = Math.sin(me.ride.yaw), fz = Math.cos(me.ride.yaw), back = s.brake > 0.3 ? -0.9 : 1.3;
      sprayT = 0.03;
      world.spray(s.x - fx * back, s.y, s.z - fz * back, s.vx * 0.2 - fx * 2.4, s.vz * 0.2 - fz * 2.4, TIER === 1 ? 1 : 3);
    } else if (!K.motor && code === 1 && speed > 5 && sprayT <= 0 && (K.chute ? s.brake > 0.3 || s.wall > 0.86 : K.rink ? s.brake > 0.3 || Math.abs(s.edge) > 0.93 : Math.abs(s.edge) > 0.35 || s.brake > 0.3)) (sprayT = 0.03), world.spray(s.x, s.y, s.z, s.vx * 0.25 - Math.cos(me.ride.yaw) * s.edge * 3, s.vz * 0.25 + Math.sin(me.ride.yaw) * s.edge * 3, TIER === 1 ? 1 : 3);
    snd.ride({ speed, edge: K.chute ? s.lock * 0.6 : s.edge, brake: s.brake, air, engine: K.motor ? { thr: code === 3 ? 0 : s.thr, rev: clamp(Math.abs(s.v) / MOTORS[K.motor].top, 0, 1), bike: K.motor === "bike", on: !held && code !== 3 } : null });
    if (me.at) rangeSights();
    hudRide(speed, sNow);
    follow = { x: s.x, y: mePose.y, z: s.z, yaw: Math.atan2(s.vx, s.vz), speed, heading: s.heading, air: air || Boolean(s.rail) }; // (a rail is part of the trick: centred on it too)
    if ((speed < 3 && !air) || code === 3) follow.yaw = s.heading;
    // (an ice track: waiting your turn, the camera is on you, looking down the track)
    if (K.chute && mePose.foot && !mePose.aboard) Object.assign(follow, { x: mePose.foot.x * 0.5, y: mePose.foot.y, z: mePose.foot.z - 1.5, yaw: 0, speed: 0 });
  }
  // everyone else, as the server last saw them (~150 ms back, for smoothness)
  const view = sNow - 150;
  for (const [id, o] of others) {
    const p = sample(o, view, o.at ?? (o.at = {}));
    if (!p) continue;
    const speed = Math.hypot(p.vx, p.vz), code = p.f & 2 ? 3 : p.f & 1 ? 2 : 1;
    if (o.lastRy != null && dt > 0) o.turn += (Math.atan2(Math.sin(p.ry - o.lastRy), Math.cos(p.ry - o.lastRy)) / dt - o.turn) * Math.min(1, dt * 8);
    o.lastRy = p.ry;
    o.tumble = code === 3 ? o.tumble + dt * 7 : 0;
    const st = Object.assign(o.st ?? (o.st = {}), { x: p.x, y: p.y, z: p.z, yaw: p.ry, code, tuck: p.f & 4 ? 1 : clamp((speed - 14) / 12, 0, 1), edge: clamp(-o.turn * 0.4, -1, 1), brake: p.f & 8 ? 1 : 0, push: speed > 0.4 && speed < 6.5 && !(p.f & 8) ? 1 : 0, flip: p.fl ?? 0, tumble: o.tumble, vy: 0, grab: Boolean(p.f & 16), rail: Boolean(p.f & 32), press: 0, vee: 0, tele: false, path: 0.5 });
    // (a jump hill: in the air the move's flags are the V and the telemark)
    if (K.hill && code === 2) (st.vee = p.f & 4 ? 1 : 0), (st.tele = Boolean(p.f & 8)), (st.tuck = 0);
    const row = rv?.racers.find((r) => r.id === id);
    if (K.chute) Object.assign(st, { code: p.f & 2 ? 3 : 1, on: Boolean(p.f & 4), push: !(p.f & 4) && speed > 0.5 ? 1 : 0, v: speed }), onFoot(id, row?.slot ?? 0, row?.goAt ?? rv?.goAt ?? 0, st, Boolean(row?.late));
    else {
      if (K.motor) Object.assign(st, { mx: p.x, my: p.y, mz: p.z, mh: p.ry, steer: clamp(-o.turn * 0.9, -1, 1), v: speed }); // (their machine is where their page says; the helicopter sets them down by it)
      dropPose(id, K.slots[row?.slot], st);
    }
    // (an ice oval: striding unless gliding or on the brake, leant in as hard as the turn is)
    if (K.curl) curlPose(o, id, st, dt, sNow);
    if (K.rink && !K.motor && !st.aboard && st.x === p.x) Object.assign(st, { tuck: p.f & 4 ? 1 : 0, push: speed > 0.4 && !(p.f & 12) ? 1 : 0, edge: clamp((o.turn * speed) / SKATE.grip, -1, 1) });
    poseSkier(o, st, dt, t);
    if (code === 1 && !K.motor && !K.chute && !st.aboard && world.brush(p.x, p.z, p.vx, p.vz) > 3) o.w?.knock(1, 0.7);
    if (me && code === 1 && !st.aboard) shoulder(o, p, dt);
    world.trail(id, p.x, p.z, p.ry, code === 1 && speed > 0.6 && !K.chute && !K.rink, o.gear.ride === "board");
    // (a skier right at the lens steps out of the picture, as a bunched start puts the pack where your camera is; their
    // name only from a few metres off, and none over the film of the drop)
    // (a curler is where the game has them, not where their page last said)
    const lens = Math.hypot((K.curl ? st.x : p.x) - camera.position.x, p.y + 1.1 - camera.position.y, (K.curl ? st.z : p.z) - camera.position.z);
    if (lens < (K.chute ? 4.5 : K.rink ? 3.6 : K.curl && SEE.eyes ? 1.2 : 3) && !filmOn) (o.av.root.visible = false), o.frame && (o.frame.visible = false), o.machine && (o.machine.visible = false); // (a sled is longer than a skier)
    // (an ice track: home and stopped, they lift the sled off the ice, out of the next one's way)
    if (K.chute && p.z > K.L + 15 && speed < 0.5) o.av.root.visible = o.frame.visible = false;
    if (o.label) o.label.visible = !filmOn && !st.aboard && lens > (K.curl ? 16 : 8) && lens < 150;
  }
  // the count: 3, 2, 1, SEND IT!
  const goAt = me?.goAt ?? S.race?.goAt;
  if (goAt && S.race && (me || S.race.phase === "count")) countdown((goAt - sNow) / 1000);
  else countdown(99);
  // the camera: behind you (or the leader, watching), else a slow look down the hill from over the start
  if (!follow && S.race && others.size) {
    const lead = S.race.racers.find((r) => others.get(r.id)?.at && !r.result) ?? S.race.racers.find((r) => others.get(r.id)?.at);
    const a = lead && others.get(lead.id)?.at;
    if (a) follow = { x: a.x, y: a.y, z: a.z, yaw: Math.hypot(a.vx, a.vz) > 3 ? Math.atan2(a.vx, a.vz) : 0, speed: Math.hypot(a.vx, a.vz), air: Boolean(a.f & 33) }; // (in the air, 1, or on a rail, 32; a sled's flags never set either)
  }
  // (curling: on the hack while a stone is aimed, then down the sheet behind it)
  if (K.curl && S.race) follow = rink ?? (me ? null : curlFrame(dt, sNow)) ?? follow;
  // the drop's film: a tripod beside the start, handed to the race's own camera as the helicopter leaves
  filmOn = dropping && filmSkip !== rv.n && !reduced && !(me && (me.late || me.preview));
  if (follow) chase(dt, follow), Object.assign(focus, follow);
  if (filmOn) {
    plan.camera(introS, heliPose, film);
    if (follow && film.blend > 0) camera.position.lerpVectors(film.p, camAt, film.blend), film.look.lerp(camLook, film.blend);
    else camera.position.copy(film.p);
    camera.lookAt(film.look);
    if (!follow) Object.assign(focus, { x: plan.at.x, y: plan.deck, z: plan.at.z - 4 });
  } else if (!follow && K.rink) {
    // (an ice oval: a slow turn round it from above its pads)
    camSet = false;
    const a = t * 0.07, rx = K.rink.R + K.rink.w + 16, rz = K.rink.S / 2 + K.rink.R + K.rink.w + 16;
    camera.position.set(K.rink.cx + Math.cos(a) * rx, 9 + K.rink.R * 0.35, K.rink.cz + Math.sin(a) * rz);
    camera.lookAt(K.rink.cx, 0, K.rink.cz);
    Object.assign(focus, { x: K.rink.cx, y: 0, z: K.rink.cz });
  } else if (!follow) {
    camSet = false;
    const z = ((t * 14) % (K.L + 60)) - 30, x = K.cx(clamp(z, 0, K.L)) + Math.sin(t * 0.13) * 5, y = world.heightAt(x, z) + 9;
    camera.position.set(x, y, z);
    const zl = z + 46;
    camera.lookAt(K.cx(clamp(zl, 0, K.L)), world.heightAt(K.cx(clamp(zl, 0, K.L)), zl) + 2, zl);
    Object.assign(focus, { x, y: y - 9, z: z + 20 });
  }
  world.update(dt, t, camera, focus);
  Space.listen?.(camera, me ? me.o.av.root : null);
  E.render(dt);
}

// --- the screens ----------------------------------------------------------------------------------------------------------------
const root = document.getElementById("ui");
const el = {
  hud: h("div.rc-hud", { hidden: "" }),
  board: h("ol.rc-standings", { "aria-label": "Standings" }),
  count: h("div.rc-count", { "aria-live": "assertive", hidden: "" }),
  flash: h("div.sk-flash", { "aria-live": "polite", hidden: "" }),
  toast: h("div.gf-toast.gf-panel.rc-toast", { hidden: "", "aria-live": "polite" }),
  loading: h("div.rc-loading.gf-panel", { hidden: "" }),
  screen: h("div.rc-screen"),
  map: h("canvas.rc-map.sk-map", { width: 120, height: 300, "aria-hidden": "true" }),
  speed: h("div.rc-speed"),
  range: h("div.sk-range.gf-panel", { hidden: "", "aria-live": "polite" }),
  fire: null,
};
root.append(el.screen, el.hud, el.count, el.range, el.flash, el.toast, el.loading);
let toastT = 0, flashT = 0;
function toast(text, ms = 2600) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.toast.hidden = true), ms);
}
/** A gate's word, mid-screen for a moment: made (lime) or missed (red). */
function flash(text, ok) {
  el.flash.textContent = text;
  el.flash.dataset.ok = ok ? "1" : "0";
  el.flash.hidden = false;
  clearTimeout(flashT);
  flashT = setTimeout(() => (el.flash.hidden = true), ok ? 650 : 1300);
}
/** The lobby or the ready room: a head, panes side by side (tabs on a phone) and a foot that stays in view (engine/lobbycard.js). */
function sheet(o) {
  el.screen.dataset.mode = "card";
  mountCard(el.screen, { ...o, wrap: "rc-lobby" });
}
// a card redrawn under a finger loses the tap (the button it went down on is gone): wait for it to lift
let pressing = false, drawLater = false;
addEventListener("pointerdown", () => ((pressing = true), filmOn && S.race && (filmSkip = S.race.n)), true);
const lifted = () => ((pressing = false), drawLater && ((drawLater = false), setTimeout(draw, 60))); // (after the click lands)
addEventListener("pointerup", lifted);
addEventListener("pointercancel", lifted);
function draw() {
  playing(racing()); // (no refresh onto a new build in the middle of it: engine/update.js)
  if (pressing && el.screen.dataset.mode === "card") return void (drawLater = true);
  const R = S.room, riding = me && S.race && (S.race.phase === "count" || S.race.phase === "race") && !me.done;
  el.hud.hidden = !(S.race && (me || S.watching || R?.phase !== "room"));
  if (S.over && R?.phase === "over") return drawOver();
  if (riding) return el.screen.dataset.mode === "race" ? hud(true) : drawRace(); // (never under a finger: a button held stays held)
  if (R && S.race && R.phase !== "room") return drawWatch(R);
  if (R) return drawRoom(R);
  drawLobby();
}
const courseSel = (value, onchange, disabled = false) => {
  const s = h("select.sp-sel.rc-sel", { "aria-label": "The course", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(e.target.value) });
  for (const { name: label, list } of GROUPS) s.append(h("optgroup", { label }, list.map((c) => h("option", { value: c.id, ...(c.id === value ? { selected: "" } : {}) }, `${markOf(c)} ${c.name}`))));
  return s;
};
const npcSel = (n, level, onchange, disabled = false) => {
  const a = h("select.sp-sel.rc-sel", { "aria-label": "NPC skiers", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(Number(e.target.value), level) });
  for (let k = 0; k <= NPC_MAX; k++) a.append(h("option", { value: k, ...(k === n ? { selected: "" } : {}) }, k ? `${k} NPC${k > 1 ? "s" : ""}` : "No NPCs"));
  const b = h("select.sp-sel.rc-sel", { "aria-label": "The NPCs' level", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(n, e.target.value) });
  for (const id of SKIER_LEVEL_IDS) b.append(h("option", { value: id, ...(id === level ? { selected: "" } : {}) }, SKIER_LEVELS[id].name));
  return [a, b];
};
/** Skis or a snowboard: yours for the race (the rest of your gear is the Sendy Ski Lodge's, in Sendy Universe). */
function ridePicker(onpick) {
  const set = (ride) => {
    myGear = { ...myGear, ride };
    store.set(RIDE, ride);
    onpick?.(myGear);
    draw();
  };
  return h(
    "div.gf-box",
    {},
    h("h2", {}, "🎿 Your ride"),
    h("div.gf-row", { role: "group", "aria-label": "Skis or a snowboard" }, [["ski", "⛷️ Skis"], ["board", "🏂 Snowboard"]].map(([id, name]) => h(`button.gf-btn.sm${myGear.ride === id ? ".primary" : ""}`, { type: "button", "data-tip": id === "ski" ? "Race on skis" : "Race on a snowboard", "aria-pressed": String(myGear.ride === id), onclick: () => set(id) }, name))),
    h("p.gf-dim", {}, "You race in your own ski gear. Change it at the Sendy Ski Lodge in Sendy Universe."),
  );
}
let boards = null, span = "all"; // (the board's span: today, this week or all time: results/rank.js SPANS)
const pick = { npcs: 3, level: "normal", kind: null }; // the lobby's picks: they outlive a redraw (a board tab, a course tile; kind: the events shown, the picked one's till another is tapped)
async function loadBoards() {
  try {
    const r = await fetch(`/api/rh/meta/skiing${NET}${NET ? "&" : "?"}span=${span}`, { credentials: "same-origin" });
    if (r.ok) (boards = await r.json()), !S.room && draw();
  } catch {}
}
const factsOf = (c) => {
  const k = courseCard(c);
  if (c.curl) return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · four a side · 16 stones · sweep your side's stones home · nearest the button scores`;
  if (c.track) return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · ${c.track.laps} laps of a ${Math.round(courseOf(c.id).rink.len)} m track · two jumps, rollers, banked turns · everyone at once`;
  if (c.rink) return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · ${c.rink.laps} laps of a ${Math.round(courseOf(c.id).rink.len)} m oval · everyone at once`;
  if (c.sled) return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · ${k.length} m of ice · ${k.drop} m down · one sled at a time, on the clock`;
  if (c.hill) return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · K point ${c.hill.k} m · hill size ${c.hill.hs} m · scored on distance and style`;
  if (isPark(c)) return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · ${k.length} m long · ${c.format === "moguls" ? "bumps and two airs · scored on turns, tricks and time" : `${k.features ? `${k.features} features` : "a 6.6 m pipe"} · scored on tricks`}`;
  return `${LEVELS[c.level].mark} ${LEVELS[c.level].name} · ${c.style} · ${k.length} m long · ${k.drop} m down · ${k.gates} gates`;
};
function drawLobby() {
  el.hud.hidden = true;
  const err = (el.lobbyErr = h("p.gf-dim.gf-err", { "aria-live": "assertive" }));
  const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", value: asked });
  const join = (c = norm(code.value)) => {
    if (c.length !== CODE_LEN) return (err.textContent = CODE_WORDS);
    if (!S.connected) return (err.textContent = "Connecting… try again in a moment.");
    const saved = parties()[c];
    S.code = c;
    send({ op: "join", code: c, gear: myGear, ...(saved ? { seat: saved.seat, token: saved.token } : {}) });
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
  let course = store.get(COURSE, COURSE_IDS[0]);
  const { npcs, level } = pick;
  if (!COURSE_IDS.includes(course)) course = COURSE_IDS[0];
  showCourse(course);
  const def = courseOf(course).def;
  const start = () => (S.connected ? send({ op: "new", course, npcs: pick.npcs, level: pick.level, gear: myGear }) : (err.textContent = "Connecting… try again in a moment."));
  // one tap to a race: your own party with the NPC skiers at the start (three if none were picked), ready at once
  const quick = () => (S.connected ? ((raceNow = true), send({ op: "new", course, level: pick.level, npcs: pick.npcs || 3, gear: myGear })) : (err.textContent = "Connecting… try again in a moment."));
  const saved = Object.entries(parties()).sort((a, b) => b[1].at - a[1].at)[0];
  const tilesOf = (label, list) =>
    h(
      "div.rc-courses.sk-courses",
      { role: "radiogroup", "aria-label": label },
      list.map((c) =>
        h(
          "button.rc-course.sk-course",
          {
            type: "button", "data-tip": `Pick ${c.name} (${LEVELS[c.level].name})`, role: "radio", "aria-checked": String(c.id === course), title: `${LEVELS[c.level].name}: ${c.blurb}`,
            onclick: () => {
              course = c.id;
              store.set(COURSE, c.id);
              showCourse(c.id);
              draw(); // (the race box and the board name the course)
              el.screen.querySelector('.rc-course[aria-checked="true"]')?.focus();
            },
          },
          h("span.rc-course-emoji", { "aria-hidden": "true" }, c.emoji),
          h("b", {}, c.name),
          h("span.sk-mark", { role: "img", "aria-label": LEVELS[c.level].name }, LEVELS[c.level].mark),
          isPark(c) ? h("small", {}, c.style) : "",
        ),
      ),
    );
  const park = isPark(def);
  // one kind of event at a time under its tab, so the 28 of them never make a list to scroll
  const kind = GROUPS.find((g) => g.id === pick.kind) ?? GROUPS.find((g) => g.list.some((c) => c.id === course)) ?? GROUPS[0];
  const kinds = h("div.sk-kinds", { role: "group", "aria-label": "Which events" }, GROUPS.map((g) => h("button.sk-kind", { type: "button", "data-tip": `Show ${g.name}`, "aria-label": g.name, "aria-pressed": String(g === kind), onclick: () => ((pick.kind = g.id), draw(), el.screen.querySelector('.sk-kind[aria-pressed="true"]')?.focus()) }, h("span", { "aria-hidden": "true" }, g.emoji), g.tab)));
  const info = h("p.gf-dim.gf-more", {}, `${def.emoji} ${def.name}: ${def.blurb}`, h("br"), factsOf(def));
  const [npcA, npcB] = npcSel(npcs, level, (n, l) => ((pick.npcs = n), (pick.level = l)));
  const rows = (boards?.courses ?? []).find((c) => c.id === course)?.board ?? [];
  sheet({
    id: "skiing.lobby",
    head: [h("h1.gf-title", {}, "🎿 Send Skiing"), h("p.gf-dim", {}, "Races, park events and head-to-head duels. Ski the NPCs now, or your Frens by party code.")],
    panes: [
      {
        id: "race",
        label: "🏁 Race",
        kids: [
          asked ? h("div.gf-box.gf-invite", {}, h("h2", {}, `You're invited to party ${asked}`), h("button.gf-btn.primary", { type: "button", "data-tip": "Join the party you were invited to", title: `Join your Fren's party ${asked}`, onclick: () => join(asked) }, `👥 Join party ${asked}`)) : "",
          saved && saved[0] !== asked ? h("div.gf-box", {}, h("h2", {}, `↩ Party ${saved[0]}`), h("div.gf-row", {}, h("button.gf-btn", { type: "button", "data-tip": "Go back to the party you left", title: `Back into party ${saved[0]}, where you left off`, onclick: () => join(saved[0]) }, `↩ Rejoin party ${saved[0]}`))) : "",
          h("div.gf-box", {}, h("h2", {}, `${def.emoji} ${def.name}`), h("p.gf-dim", {}, factsOf(def)), h("div.gf-row", {}, def.curl ? "" : npcA, npcB)),
          h("div.gf-box.gf-partybox", {}, h("h2", {}, "👥 Race with Frens"), h("div.gf-row", {}, code, h("button.gf-btn", { type: "button", "data-tip": "Join the party with this code", title: "Join the party with this code", onclick: () => join() }, "Join")), h("p.gf-dim.gf-more", {}, "Got a Fren's code? Type it and tap Join."), h("p.gf-dim", {}, PARTY_LINE)),
          err,
        ],
      },
      { id: "course", label: "🏔️ Courses", kids: [h("div.gf-box", {}, kinds, tilesOf(kind.name, kind.list), info)] },
      {
        id: "gear",
        label: "🎿 Ride & times",
        name: park ? "Your ride and the best scores" : "Your ride and the best times",
        kids: [
          ridePicker(),
          h(
            "div.gf-box",
            {},
            h("h2", {}, `🏆 Best ${park ? "scores" : "times"} · ${def.name}`),
            h("div.gf-row", { role: "group", "aria-label": "Which board" }, SPANS.map((t) => h(`button.gf-btn.sm${span === t.id ? ".primary" : ""}`, { type: "button", "data-tip": `The best ${park ? "scores" : "times"} ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}`, "aria-pressed": String(span === t.id), onclick: () => ((span = t.id), loadBoards()) }, t.name))),
            rows.length
              ? h("ol.gf-board", {}, rows.map((r) => h("li", {}, r.score != null ? `${r.name} · ${pts(r.score)} ${r.kind === "board" ? "🏂" : "⛷️"}${r.best ? ` · ${r.best}` : ""}` : `${r.name} · ${fmt(r.ms)} ${r.kind === "board" ? "🏂" : "⛷️"}${r.missed ? ` (${r.missed} missed)` : ""}`)))
              : h("p.gf-dim", {}, span === "all" ? (park ? "No scores yet: Send IDs who ride go on the board." : "No times yet: Send IDs who race go on the board.") : `No ${park ? "scores" : "times"} ${span === "today" ? "today" : "this week"} yet.`),
          ),
        ],
      },
    ],
    foot: [
      h("button.gf-btn.primary", { type: "button", "data-tip": "Race the NPC skiers now", title: "Race the NPC skiers on this course now, on your own (Frens can still join by the party's code)", onclick: quick }, park ? "▶ Drop in now" : "▶ Race now"),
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
    id: "skiing.room",
    head: [
      h("div.gf-row", {}, h("h1.gf-title", {}, "⛷️ Your party"), h("span.gf-code-big", { "aria-label": `Party code ${R.code.split("").join(" ")}` }, R.code), h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", title: "Copy the code to send to your Frens", onclick: () => copyCode(R.code, (t) => (say.textContent = t)) }, "📋 Copy code"), inviteButton(R.code, { className: "gf-btn sm" }), lockOf({ locked: R.locked, host, onLock: (on) => send({ op: "lock", on }) })),
      h("p.gf-dim.gf-aside", {}, `Frens join with the code, up to ${R.max}${def.curl ? ": four a side. NPC curlers fill every empty place." : " skiers. The race starts when everyone here is ready."}`),
      say,
    ],
    panes: [
      {
        id: "skiers",
        label: "👥 Skiers",
        kids: [
          h("ul.gf-room", {}, R.members.map((p, i) => h("li", {}, h("span.rc-dot", { style: `background:${COLORS[i % COLORS.length]}` }), h("span.gf-room-name", {}, `${p.id === S.seat ? `${p.name} (you)` : p.name}${p.id === R.host ? " · host" : ""}`, h("small.sp-sendid", {}, ` ${p.gear?.ride === "board" ? "🏂 snowboard" : "⛷️ skis"}${p.guest ? " · guest" : ""}`)), h(`span.gf-room-state${p.away ? ".away" : p.ready ? ".ok" : ""}`, {}, p.away ? "Reconnecting…" : p.ready ? "✓ Ready" : "Not ready yet")))),
          S.watching ? "" : stk.box(stake),
          R.npcs && !def.curl ? h("p.sp-npc", {}, `${R.npcs} NPC skier${R.npcs > 1 ? "s" : ""} (${SKIER_LEVELS[R.level]?.name ?? R.level}) fill the empty places at the start`) : "",
          R.last ? h("p.gf-dim", {}, `Last race: ${R.last.rows.slice(0, 3).map((r) => `${r.place}. ${r.name}${r.result?.score != null ? ` ${pts(r.result.score)}` : r.result?.ms ? ` ${fmt(r.result.ms)}` : ""}`).join(" · ")}`) : "",
        ],
      },
      {
        id: "setup",
        label: "⚙️ Race",
        name: "The race",
        kids: [
          h("div.gf-box", {}, h("h2", {}, `${def.emoji} ${def.name}`), h("p.gf-dim", {}, h("span.gf-aside", {}, def.blurb, h("br")), factsOf(def)), h("div.gf-row", {}, courseSel(R.course, (v) => send({ op: "set", course: v }), !host), def.curl ? "" : npcA, npcB, host ? "" : h("span.gf-dim", {}, "(the host picks)"))),
          S.watching ? h("p.gf-dim", {}, "You're watching this party (it's full).") : "",
        ],
      },
      S.watching ? null : { id: "ride", label: "🎿 Ride", name: "Your ride", kids: [ridePicker((g) => send({ op: "gear", gear: g }))] },
    ],
    foot: [
      h("p.gf-dim", { "aria-live": "polite" }, waiting.length ? `Waiting for ${waiting.join(", ")} to be ready.${left != null ? (left > 0 ? ` You can start without them in ${Math.ceil(left / 1000)} s.` : " You can start without them now.") : ""}` : stk.staked(stake) && R.members.length < 2 ? "You're in. Share the code with a Fren to race." : "Everyone's ready: starting…"),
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
      h("b", {}, mineIn ? "🏁 You're home: watching the rest" : `⛷️ ${R.code}: a race is on`),
      !mineIn && !S.watching && !S.race?.winAt ? h("button.gf-btn.primary", { type: "button", "data-tip": "Join the race now with a late start", title: "Start from the top now, on your own clock", onclick: () => send({ op: "ready", ready: true }) }, "✋ Race now (late start)") : "",
      h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the party and go back to the lobby", onclick: () => send({ op: "leave" }) }, "Leave party"),
    ),
  );
  hud(true);
}
function drawRace() {
  el.screen.dataset.mode = "race";
  el.screen.replaceChildren(
    h("div.rc-tools.sk-tools", {}, h("button.gf-btn.sm", { type: "button", "data-tip": "Put yourself back on the course (R)", title: "Back on the course (R)", "aria-label": "Back on the course", onclick: backOnCourse }, "↺"), h("button.gf-btn.sm", { type: "button", "data-tip": "Change the camera view (C)", title: "Camera (C)", "aria-label": "Change the camera", onclick: () => setCam((camMode + 1) % 3) }, "🎥"), h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the race", title: "Leave the race", "aria-label": "Leave the race", onclick: () => confirm("Leave the race? You can come back to your party with its code.") && send({ op: "leave" }) }, "✕")),
    coarse ? h("div.rc-touch", {}, h("div.rc-steer", {}, ...(K?.hill ? [] : [pad("left", "◀", "left", K?.curl ? "Broom left" : K?.chute || K?.motor ? "Steer left" : K?.rink ? "Turn left" : "Carve left"), pad("right", "▶", "right", K?.curl ? "Broom right" : K?.chute || K?.motor ? "Steer right" : K?.rink ? "Turn right" : "Carve right")])), h(`div.rc-pedals${K?.event === "park" && !K.hill ? ".sk-four" : ""}`, {}, ...(K?.curl ? [((el.fire = null), pad("grab", "TURN", "grab", "Which way it curls")), pad("jump", "THROW", "jump", "Throw, then hold to sweep"), pad("brake", "−", "brake", "Lighter"), pad("tuck", "+", "gas", "Heavier")] : K?.motor ? [((el.fire = null), pad("grab", "GRAB", "grab", "In the air: hang off the seat")), pad("brake", "BRAKE", "brake", "Slow down before a turn"), pad("tuck", "GAS", "gas", "Hold to go")] : K?.rink ? [((el.fire = null), pad("jump", "SPRINT", "jump", "Hold to sprint while your legs last")), pad("brake", "BRAKE", "brake", "Slow down before a turn"), pad("tuck", "STRIDE", "gas", "Hold to skate")] : K?.chute ? [((el.fire = null), pad("brake", "BRAKE", "brake", "Brake")), pad("tuck", "PUSH", "gas", "Hold to run it off the block")] : K?.hill ? [((el.fire = null), pad("jump", "JUMP", "jump", "Take off at the end of the table")), pad("brake", "LAND", "brake", "A telemark, just before you touch down"), pad("tuck", "V", "gas", "Hold in the air to fly")] : []), K?.hill || K?.chute || K?.rink || K?.curl ? "" : K?.event === "park" ? pad("grab", "GRAB", "grab", "Hold in the air to grab") : "", K?.hill || K?.chute || K?.rink || K?.curl ? "" : K?.nordic ? (el.fire = pad("jump", "SPRINT", "jump", "Hold to sprint; at a range, shoot")) : ((el.fire = null), pad("jump", "JUMP", "jump", "Jump")), ...(K?.hill || K?.chute || K?.rink || K?.curl ? [] : [pad("brake", "BRAKE", "brake", "Snowplough to slow down"), pad("tuck", "TUCK", "gas", "Tuck to go faster")]))) : h("div.rc-keys.gf-dim", {}, K?.hill ? "Space take off on the table · hold W to fly the V · S telemark before you land · C camera" : K?.curl ? "A D broom · W S weight · E turn · Space throw, then hold to sweep · C camera" : K?.motor ? "Hold W gas · A D steer · S brake · Space pop · E grab in the air · R reset · C camera" : K?.rink ? "Hold W to skate · hold Space sprint · A D turn · S brake · R reset · C camera" : K?.chute ? "Hold W to push off · A D steer, lightly · S brake · R reset · C camera" : K?.event === "park" ? "A D spin · W S flip · E grab · Space pop · R reset · C camera" : K?.nordic ? "A D steer · W push · hold Space sprint · S brake · R reset · C camera" : "A D carve · W tuck · S brake · Space jump · R reset · C camera"),
  );
  hud(true);
}
function drawOver() {
  const L = S.over, won = L.curl ? L.curl.side != null && L.rows.find((r) => r.id === S.seat)?.result?.side === L.curl.side : L.winner === S.seat;
  const left = Math.max(0, 14 - (performance.now() - S.overAt) / 1000);
  el.screen.dataset.mode = "card";
  el.screen.replaceChildren(
    h(
      "div.gf-lobby.rc-lobby",
      {},
      h(
        "div.gf-lobby-card.gf-panel",
        {},
        h("h1.gf-title", {}, won ? "🏆 You win!" : `🏁 ${(L.curl ? SIDES[L.curl.side]?.name : L.rows.find((r) => r.id === L.winner)?.name) ?? "Nobody"} wins`),
        h("ol.rc-results", {}, L.rows.map((r) => h(`li${r.id === S.seat ? ".me" : ""}`, {}, h("b", {}, `${r.place}. ${r.name}${r.npc ? " 🤖" : ""}${r.late ? " (late start)" : ""}`), h("span", {}, r.result?.score != null ? pts(r.result.score) : r.result?.ms ? fmt(r.result.ms) : r.result?.dnf ? "no time" : "—"), h("small", {}, r.result?.score != null ? r.result.best ?? "" : r.result?.ms ? (r.result.missed ? `${r.result.missed} gate${r.result.missed > 1 ? "s" : ""} missed (+${r.result.missed * 2} s)` : "every gate made") : r.result?.dnf === "time" ? "ran out of time" : r.result?.dnf === "left" ? "left the race" : r.result?.dnf ?? "")))),
        h("p.gf-dim", {}, S.again ? "You're in for the next race: it starts as soon as everyone taps Play again." : `Back to your party's room in ${Math.ceil(left)} s, for a rematch.`),
      ),
    ),
  );
}
// --- the HUD -----------------------------------------------------------------------------------------------------------------
let hudKey = "";
function hud(force = false) {
  const v = S.race;
  if (!v) return;
  const park = v.event === "park";
  const sNow = serverNow(), waits = (r) => !v.gates && (r.goAt ?? v.goAt) > sNow; // (an ice track has no gates to count: a row says who is still to go)
  el.speed.hidden = Boolean(K?.curl); // (curling: no speed of your own to show)
  const key = JSON.stringify(v.racers.map((r) => [r.id, r.place, r.gate, r.missed, r.result?.ms ?? r.result?.dnf ?? 0, r.away ? 1 : 0, r.score ?? 0, r.hits ?? 0, r.pen ?? 0, waits(r) ? 1 : 0, r.lap ?? 0]));
  if (!force && key === hudKey) return;
  hudKey = key;
  // (a phone shows the leader and who's round you: "near")
  if (K?.curl) {
    const [ahead, n] = v.curl?.end ?? [null, 0];
    el.board.replaceChildren(...SIDES.map((t, k) => h(`li.near${me && !me.preview && sideOf(S.seat) === k ? ".me" : ""}`, {}, h("span", { style: `color:${t.tone}` }, "●"), h("b", {}, `${t.name}${ahead === k ? " scores" : ""}`), h("small", {}, String(ahead === k ? n : 0)))));
  }
  const mine = v.racers.findIndex((r) => r.id === S.seat), from = Math.max(1, Math.min((mine < 0 ? 1 : mine) - 1, v.racers.length - 3));
  if (!K?.curl) el.board.replaceChildren(...v.racers.slice(0, 8).map((r, i) => h(`li${r.id === S.seat ? ".me" : ""}${i === 0 || (i >= from && i < from + 3) ? ".near" : ""}`, {}, h("span", {}, `${r.place}`), h("b", {}, `${r.name}${r.npc ? " 🤖" : ""}${r.away ? " ⏸" : ""}`), h("small", {}, park ? (r.result?.dnf ? "out" : `${pts(r.result?.score ?? r.score)}${r.result ? " ✓" : ""}`) : r.result?.ms ? fmt(r.result.ms) : r.result?.dnf ? "no time" : r.hits != null ? `🎯 ${r.hits}${r.pen ? ` · +${r.pen / 1000} s` : ""}` : v.laps ? `Lap ${r.lap ?? 1}/${v.laps}` : !v.gates ? (waits(r) ? "to go" : "on ice") : `${r.gate}/${v.gates}${r.missed ? ` ✗${r.missed}` : ""}`))));
  flag(el.hud, "curls", Boolean(K?.curl)); // (on a phone the bar at the top has its score: skiing.css)
  if (!el.hud.contains(el.board)) el.hud.replaceChildren(h("div.rc-top.gf-panel", {}, h("div.rc-pos"), h("div.rc-lap"), h("div.rc-time")), el.board, el.map, el.speed);
  if (!me) hudTop(serverNow());
  drawMap();
}
function hudTop(sNow) {
  const v = S.race, top = el.hud.querySelector(".rc-top");
  if (!v || !top) return;
  const mine = v.racers.find((r) => r.id === S.seat);
  if (!mine) {
    put(top.children[0], "👀");
    put(top.children[1], `${v.racers.filter((r) => r.result).length}/${v.racers.length} home`);
    put(top.children[2], v.phase === "race" ? fmt(Math.max(0, sNow - v.goAt)) : "0:00.00");
    return;
  }
  const goAt = mine.goAt ?? v.goAt, ms = sNow - goAt, missed = me?.missed ?? mine.missed ?? 0;
  if (K?.curl) {
    // (curling: the end as the stones lie now, whose stone it is, and which of how many)
    const G = v.curl, [ahead, n] = G?.end ?? [null, 0], us = sideOf(S.seat);
    put(top.children[0], SIDES[us].name);
    put(top.children[1], `${ahead === us ? n : 0} – ${ahead != null && ahead !== us ? n : 0}`);
    if (!G) return void put(top.children[2], `${2 * TEAM * SHEET.each} stones`);
    return void put(top.children[2], mine.result ? "Game over" : `Stone ${Math.min(G.of, G.n + 1)}/${G.of}`);
  }
  put(top.children[0], `P${mine.place}/${v.racers.length}`);
  if (v.event === "park") {
    // a park run: the score so far (this page's own count until the server's word comes), and the clock
    // (a jump: this page's own sum the moment you land, then the server's, which judges it from your moves)
    const score = pts(mine.result?.score ?? (K?.hill ? mine.score || me?.score || 0 : Math.max(me?.score ?? 0, mine.score ?? 0))), far = mine.result?.d ?? me?.jumped?.d;
    put(top.children[1], K?.hill ? (far ? `${far} m · ⭐ ${score}` : `K point ${K.hill.k} m`) : `⭐ ${score}`);
    // (a jump hill: your turn comes after the jumpers in front of you)
    put(top.children[2], mine.result ? (mine.result.dnf ? "Out" : K?.hill ? "Jumped" : "Run done") : ms > 0 ? fmt(ms) : K?.hill && v.phase === "race" ? `You're up in ${Math.ceil(-ms / 1000)} s` : "0:00.00");
    return;
  }
  // (a biathlon: the targets down of the shots so far, and what the misses have cost)
  // (the cost is the server's count, so a page that came back mid-race shows what was shot before it left)
  const shooting = K?.ranges.length && me ? { hits: Math.max(hitsOf(me.shoot), mine.hits ?? 0), pen: Math.max(me.pen, mine.pen ?? 0) } : null;
  const plus = (missed * RULES.penaltyMs + (shooting?.pen ?? 0)) / 1000;
  put(top.children[1], mine.result ? (mine.result.ms != null ? "Home" : "No time") : v.laps ? `Lap ${Math.max(mine.lap ?? 1, me?.laps && K?.rink ? lapOf(me.laps, K.rink) : 1)}/${v.laps}` : K?.chute ? (me?.ride.s.on ? `${me.ride.s.gs.toFixed(1)} g` : SLEDS[K.sled].name) : shooting ? `🎯 ${shooting.hits} of ${K.ranges.length * RANGE.shots}` : `Gate ${Math.min(v.gates, (me?.next ?? mine.gate) + 1)}/${v.gates}${missed ? ` · ✗${missed}` : ""}`);
  put(top.children[2], mine.result?.ms != null ? fmt(mine.result.ms) : ms > 0 ? `${fmt(ms)}${plus ? `\n+${plus} s` : ""}` : K?.gapMs && v.phase === "race" ? `You're up in ${Math.ceil(-ms / 1000)} s` : "0:00.00");
}
let mapTick = 0;
function hudRide(speed, sNow) {
  if (!S.race || el.hud.hidden) return;
  hudTop(sNow);
  if (K.chute) hud(); // (who is still to go changes with the clock)
  if (K.curl) return void (mapTick++ % 6 === 0 && drawMap());
  const kmh = Math.round(speed * 3.6), s = me.ride.s;
  const L = K.nordic || (K.rink && !K.motor) ? me.legs : null;
  const J = K.hill ? me.J : null;
  const word = s.crash > 0 ? "down" : K.motor ? (me.home ? "home" : !s.onSnow ? "air" : s.brake ? "brake" : s.thr > 0.5 ? "on the gas" : s.v > 1 ? "coasting" : "gas!") : K.rink ? (me.home ? "home" : s.brake ? "brake" : me.legs.sprint ? "sprint!" : s.push ? "striding" : s.v > 1 ? "gliding" : "stride!") : K.chute ? (s.z > K.L ? "home" : !s.on ? (s.push ? "push!" : "push off") : s.brake ? "brake" : s.wall > 0.72 ? "high on the wall" : Math.abs(s.lock) > 0.35 ? "steering" : "gliding") : J ? (J.phase === "flight" ? (J.teleAt != null ? "telemark" : J.lean > 0.5 ? "the V" : "hold the V") : J.phase === "out" ? "out-run" : s.z > K.hill.lip - K.hill.table - 14 ? "take off!" : "in-run") : me.at ? "on the range" : L?.blown ? "legs gone" : L?.sprint ? "sprint" : L && s.push ? "push" : L && s.tuck < 0.5 && s.brake < 0.5 ? "glide" : K.bumps && s.onSnow && K.bumpAt(s.z) ? `${Math.min(me.turns, MOGUL_RULES.turnMax)}/${MOGUL_RULES.turnMax} turns` : s.rail ? (s.pressing ? "press" : "slide") : !s.onSnow && s.grabbing ? "grab" : !s.onSnow && s.air > 0.12 ? "air" : s.brake > 0.5 ? "snowplough" : s.tuck > 0.5 ? "tuck" : "carving";
  // (on a Nordic course the bar is your legs, not your speed)
  const bar = L ? Math.round(L.e * 50) / 50 : Math.min(1, speed / (K.motor ? MOTORS[K.motor].vMax : 33)), key = `${kmh}|${word}|${L ? bar : ""}`;
  if (el.speed.dataset.key !== key) (el.speed.dataset.key = key), (el.speed.dataset.legs = L ? (L.blown ? "gone" : "on") : ""), (el.speed.innerHTML = `<b>${kmh}</b><small>km/h · ${word}</small>${L ? `<em>Legs ${Math.round(L.e * 100)}%</em>` : ""}<i style="width:calc((100% - 20px) * ${bar.toFixed(2)})"></i>`);
  if (mapTick++ % 6 === 0) drawMap();
}
/** The hill from above: the course's line top to bottom, its gates, and everyone on it. */
crisp(el.map, paintMap);
function drawMap() {
  if (K) paintMap(el.map);
}
/** The map, in a 120 × 300 picture's units, at the dots it's shown with. */
function paintMap(cv) {
  if (!K) return;
  const g = cv.getContext("2d"), W = 120, H = 300;
  g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  if (K.curl) {
    // curling: the house from above (the far hog line at the foot), the stones in it, and your broom
    const sc = (W - 12) / (2 * SHEET.half), zTop = SHEET.back + 0.45, P = (x, z) => [W / 2 - x * sc, 8 + (zTop - z) * sc];
    g.clearRect(0, 0, W, H);
    g.fillStyle = "rgba(244,250,253,0.92)";
    g.fillRect(6, 4, W - 12, H - 8);
    const [bx, by] = P(0, SHEET.tee);
    for (const [r, c] of [[SHEET.rings[3], "#2f74ff"], [SHEET.rings[2], "#ffffff"], [SHEET.rings[1], "#ff2f45"], [SHEET.rings[0], "#ffffff"]]) (g.fillStyle = c), g.beginPath(), g.arc(bx, by, r * sc, 0, 7), g.fill();
    g.fillStyle = "rgba(20,26,18,0.55)";
    g.fillRect(W / 2 - 0.5, 4, 1, H - 8);
    g.fillRect(6, by - 0.5, W - 12, 1);
    g.fillRect(6, P(0, SHEET.back)[1] - 0.5, W - 12, 1);
    g.fillStyle = "#ff2f45";
    g.fillRect(6, P(0, SHEET.farHog)[1] - 1.5, W - 12, 3);
    for (const s of curl.list ?? []) {
      const [px, py] = P(s.x, s.z);
      if (py > H - 4) continue;
      g.fillStyle = "#141a12";
      g.beginPath();
      g.arc(px, py, 5.6, 0, 7);
      g.fill();
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(px, py, 3.8, 0, 7);
      g.fill();
    }
    if (curl.broomAt != null) (g.fillStyle = "#141a12"), g.fillRect(P(curl.broomAt, 0)[0] - 2.5, by - 9, 5, 18), (g.fillStyle = "#c6f000"), g.fillRect(P(curl.broomAt, 0)[0] - 1.5, by - 8, 3, 16);
    return;
  }
  let x0 = Infinity, x1 = -Infinity;
  for (let z = 0; z <= K.L; z += 20) (x0 = Math.min(x0, K.cx(z))), (x1 = Math.max(x1, K.cx(z)));
  const pad = 14, sx = (W - pad * 2) / Math.max(60, x1 - x0 + 40), mid = (x0 + x1) / 2;
  // (an ice oval: the whole of it, to scale)
  const rk = K.rink, sc = rk ? Math.min((W - pad * 2) / (2 * (rk.R + rk.w)), (H - pad * 2) / (rk.S + 2 * (rk.R + rk.w))) : 0;
  const P = rk ? (x, z) => [W / 2 - (x - rk.cx) * sc, H / 2 + (z - rk.cz) * sc] : (x, z) => [W / 2 - (x - mid) * sx, pad + (clamp(z, 0, K.L) / K.L) * (H - pad * 2)]; // (drawn as you see it going down: +x is to your left)
  g.clearRect(0, 0, W, H);
  g.lineWidth = rk ? Math.max(7, 2 * rk.w * sc) : 7;
  g.lineCap = "round";
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.beginPath();
  if (rk) for (let d = 0, q = {}; d <= rk.len + 1; d += 2) rk.at(d, 0, q), g[d ? "lineTo" : "moveTo"](...P(q.x, q.z));
  else for (let z = 0; z <= K.L; z += 10) g[z ? "lineTo" : "moveTo"](...P(K.cx(z), z));
  g.stroke();
  // (a park's features: each a bar across the line)
  g.fillStyle = "#1f6fff";
  for (const f of K.features ?? []) {
    const [fx, fy] = P(K.cx(f.on) + f.u, f.on);
    g.fillRect(fx - 7, fy - 1.5, 14, 3);
  }
  for (const gt of K.gates) {
    // (head to head: the first course's gates red, the other's blue, as they stand on the hill)
    g.fillStyle = gt.alt ? "#ff2f45" : gt.i % 2 ? "#2f74ff" : "#ff2f45";
    const [px, py] = P(gt.x, gt.z);
    g.fillRect(px - 2, py - 1, 4, 2);
    if (!gt.alt) continue;
    g.fillStyle = "#2f74ff";
    const [qx, qy] = P((gt.alt[0] + gt.alt[1]) / 2, gt.z);
    g.fillRect(qx - 2, qy - 1, 4, 2);
  }
  g.fillStyle = "#ff2f45";
  if (rk) {
    const [ax, ay] = P(rk.at(rk.line, -rk.w).x, rk.at(rk.line, 0).z), [bx] = P(rk.at(rk.line, rk.w).x, 0);
    g.fillRect(Math.min(ax, bx) - 2, ay - 1.5, Math.abs(bx - ax) + 4, 3);
  } else g.fillRect(W / 2 - 16, H - pad - 1, 32, 3);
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
    g.strokeStyle = "#141a12";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(...P(me.ride.s.x, me.ride.s.z), 6, 0, 7);
    g.fill();
    g.stroke();
  }
}
let countWas = null;
function countdown(left) {
  const text = left > 3 ? "" : left > 0 ? String(Math.ceil(left)) : left > -1.2 && !K?.curl ? "SEND IT!" : ""; // (a sheet's first stone has its own panel there)
  hide(el.count, !text);
  if (text === countWas) return;
  countWas = text;
  put(el.count, text);
  if (text && me) Chip.play(text === "SEND IT!" ? "skrGo" : "skrBeep");
}

// --- off we go ----------------------------------------------------------------------------------------------------------------
gearReady.finally(() => {
  connect();
  if (asked && parties()[asked]) S.code = asked; // (a reload: the hello rejoins it)
  draw();
  loadBoards();
});
draw();
showCourse(asked ? COURSE_IDS[0] : COURSE_IDS.includes(store.get(COURSE, "")) ? store.get(COURSE, COURSE_IDS[0]) : COURSE_IDS[0]);
requestAnimationFrame(frame);
// for playtests, on a test server only (testhooks.js): the page's state
expose("sendSkiing", {
  S, get me() { return me; }, get K() { return K; }, get world() { return world; }, get gear() { return myGear; }, send, others, keys, camera, auto: false, tier: TIER,
  engine: E, light, show: showCourse, info: () => E.stats(),
  /** A photo of a course: you stood (or skied, with auto) at z m down it, `off` m beside the line; nothing is sent to the server. (`side`: the camera that far round you, radians.) */
  async preview(id, z = 40, off = 0, view = 0, v = 0) {
    await showCourse(id);
    stopSkiing();
    const ride = K.motor ? createMotor({ K }) : K.curl ? createStand() : K.rink ? createSkate({ K }) : K.chute ? createSled({ K, kind: K.sled }) : createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt });
    ride.setKind?.(myGear.ride, myGear.board?.stance === "goofy" ? -1 : 1);
    // (an ice oval: z m round the track from its first straight's start, `off` m out from its middle)
    const at = K.rink?.at(z, off), x = at ? at.x : K.xLine(z) + off;
    if (at) z = at.z;
    ride.place(x, K.heightAt(x, z), z, at ? at.h : K.chute ? Math.atan2(K.cx(z + 1) - K.cx(z), 1) : 0, v);
    const next = K.gates.findIndex((g) => g.z > z);
    me = { ride, o: makeSkier({ look: myLook, colors: myColors, gear: myGear }), goAt: 0, done: false, next: next < 0 ? K.gates.length : next, missed: 0, made: 0, sentAt: 0, inp: { steer: 0, fwd: 0, jump: false, grab: false }, slotN: 0, gone: false, askedReset: 0, d: null, preview: true, score: 0, tricks: [], fz: 0, turns: 0, tc: { side: 0, n: 0 }, lane: 0, legs: createLegs(), shoot: createShooting(K), at: null, aim: [0, 0], clock: 0, pen: 0, J: createJump(), jumped: null, saidPop: false, down: isDownhill(K) ? createDown(z) : null, downAt: 0 };
    if (K.hill && z > K.hill.lip - K.hill.table) me.J.phase = "out";
    if (K.rink) me.laps = createLaps(K.rink, x, z);
    rangeUi(null);
    world.next(me.next);
    setCam(view);
    return true;
  },
});
