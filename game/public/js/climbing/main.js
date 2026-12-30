// Send Climbing's page (UNIVERSE.md §4 "Send Climbing"): /climbing, races up ten walls (walls.js) by party code, played the
// way Send Surfing, Send Racing, Send Skiing and the Colosseum are.
// - The lobby: Climb now (your own party with NPC climbers, in one tap), Join a friend's party (one code box: any
//   case, spaces; an invite's Join comes straight in), ↩ Rejoin a party you were in, or Start a party (the wall, the
//   NPCs); your rope's color; each wall's best times. Someone's climbing the wall behind it all.
// - The party's room: its code, everyone's rope and Ready, the host's choices; the race starts when
//   everyone is ready, or (after a while) without the ones who aren't. Mid-race, Ready puts you on the wall at once.
// - The race: the same wall for everyone and, from the race's seed and clock, the same falling rocks, steam and wind
//   (climber.js). You climb here (engine/climbflow.js), your place goes to the server ten times a second, and the server
//   times you at the top (game/meta/climbing.mjs); everyone else as the server last saw them.
// - Controls: hold the way you want to go (WASD or the arrows, the stick, a pad) and the hands and feet find their own
//   holds; one button (Space, JUMP, A) leaps; let go of everything and you rest. Drag to look about.
// - In VR your own hands climb (engine/handholds.js): one that closes on a hold has it, and you go where it pulls you.
import { SEE, keyed, seeing } from "../vr/see.js";
import { hide, mark } from "../onpage.js";
import { VP } from "../vr/prefs.js";
import * as THREE from "three";
import { KIT_COLORS, LEVEL_NAMES, RULES, WALLS, WALL_IDS, cleanKit, specOf, startAt, wallOf } from "./walls.js";
import { BODY, FOOTING, byPlace, createClimber, createHazards, jostle } from "./climber.js";
import { CLIMBER_LEVELS, CLIMBER_LEVEL_IDS, climberInput, createBrain, sideWay } from "./npc.js";
import { createHandholds } from "../engine/handholds.js";
import { createEngine } from "../meta/engine.js";
import { createCinema } from "../engine/cinema.js";
import { wallSteps } from "./scene.js";
import { raise } from "../engine/breath.js";
import { createClimberModel, createFollower } from "./climber3d.js";
import { createClimbCam } from "./cam.js";
import { createClimbSound } from "./sound.js";
import { createReach } from "../surfing/reach.js";
import { Chip } from "../meta/sounds.js";
import { CLIMBING as WORD } from "../routes.js";
import { chosenLook } from "../meta/sendlings/chosen.js";
import { showResults } from "../results/sheet.js";
import { PARTY_LINE, createStakeBox } from "../party/stakes.js";
import { warmCelebrate } from "../engine/celebrate.js";
import { callOut, endLineUp, firstTime, showLineUp } from "../engine/broadcast.js";
import { brief, lockOf, mountCard } from "../engine/lobbycard.js";
import { climbingSheet, fmtMs } from "../results/games.js";
import { SPANS } from "../results/rank.js";
import { elsewhereHref, goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { cupHere } from "../party/cuppass.js";
import { dropGame, holdCard, keepAlive, keepGame, keptGame, playing } from "../engine/rejoin.js";
import { Zen } from "../engine/zen.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";
import { expose, hookOf } from "../testhooks.js";
import { mulberry, pin, round2 } from "../helpers.js";

// the score (engine/zen.js): quiet under the wall, more of it as you climb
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
const asked = cupHere()?.party ?? norm(new URLSearchParams(location.search).get("party") ?? ""); // (a tournament's game, a reload of it too: its party)
const QUALITY = new URLSearchParams(location.search).get("quality");
const coarse = matchMedia("(pointer: coarse)").matches;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const kitColor = (k) => KIT_COLORS[cleanKit(k).color];

// --- saved: your rope's color, the parties you're in (rejoin), your best climb up each wall --------------------------------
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
const PARTIES = "send.climbing.parties", KIT = "send.climbing.kit", WALL = "send.climbing.wall", BEST = "send.climbing.best";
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
let myKit = cleanKit(store.get(KIT, null)), myLook = null;
// (your fastest climb up a wall on this device: { ms, ys: how high you were each STEP s }, the mark you race on the rail)
const STEP = 0.5;
const bestOf = (id) => {
  const b = store.get(BEST, {})[id];
  return b && Number.isFinite(b.ms) && Array.isArray(b.ys) ? b : null;
};
const bestAt = (b, T) => {
  const k = Math.max(0, T / STEP), i = Math.floor(k), a = b.ys[i], c = b.ys[i + 1];
  return a == null ? null : c == null ? a : a + (c - a) * (k - i);
};

// --- the renderer -----------------------------------------------------------------------------------------------------------
// (a browser that can't draw in 3D still gets the lobby, its party and the boards, and is told why the wall is missing)
const NO_3D = "This browser can't draw in 3D, so the wall stays blank. Turn on hardware acceleration in its settings, or open Send Climbing in another browser.";
let can3d = true;
const E = (() => {
  try {
    return createEngine(document.getElementById("climbing"), { quality: QUALITY });
  } catch {
    can3d = false;
    return { canvas: document.getElementById("climbing"), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(60, 1), tier: 1, pace: () => true, resize() {}, render() {}, until: (up) => up, aside: () => new Promise((r) => setTimeout(r, 30)), stats: () => ({}) };
  }
})();
const { canvas, renderer, scene, camera } = E, TIER = E.tier, light = can3d ? createCinema(E, { mood: "day", reach: 26 }) : null;
canvas.setAttribute("aria-label", "The wall");
(camera.fov = 60), (camera.near = 0.2), (camera.far = 7000);
const lens = () => ((camera.aspect = innerWidth / innerHeight), camera.updateProjectionMatrix());
addEventListener("resize", lens);
lens();
const snd = createClimbSound(), cam = createClimbCam(camera);

// --- the wall on screen -----------------------------------------------------------------------------------------------------
let world = null, wall = null, loading = null, turn = 0;
// (in short steps, so that the preview over it plays; nothing's drawn of it till it stands: engine/breath.js, meta/engine.js until())
const showWall = async (id) => ((loading ?? wall?.id) === id ? undefined : E.until(bring(id)));
async function bring(id) {
  const mine = ++turn, go = () => mine === turn; // (another one may be asked for before it stands)
  loading = id;
  el.loading.hidden = false;
  el.loading.textContent = `Walking in to ${specOf(id).name}…`;
  await E.aside(); // (the overlay first)
  if (!go()) return;
  demoStop();
  world?.dispose();
  world = null;
  wall = wallOf(id);
  const up = can3d ? await raise(wallSteps({ E, light, wall, reduced }), go) : null;
  if (!go()) return;
  world = up;
  loading = null;
  el.loading.hidden = true;
  if (S.race && S.race.wall !== id) return showWall(S.race.wall);
  if (S.race) takePlaces();
  else demoStart();
}

// --- the socket -------------------------------------------------------------------------------------------------------------
const S = { you: null, name: "Guest", guest: true, seat: null, code: null, room: null, race: null, anyway: null, anywayAt: 0, connected: false, offset: 0, watching: false, over: null, overAt: 0 };
let net = null, climbNow = false; // (climbNow: "Climb now" was tapped: ready as soon as the party is made)
// Your place is kept till the race is over (engine/rejoin.js, meta/keep.mjs): the socket comes back by itself and the hello
// takes the seat up again, after a reload too; while this page is cut off, or the race waits for someone, nobody moves.
const LIVE = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/`;
const AWAY = "Send Climbing isn't answering right now, though the rest of the game is. Try again in a few minutes.";
const NO_LINE = "This browser or its network blocks live connections, so races can't start here. Try another browser or network.";
const reach = createReach({ url: `${LIVE}skiing${NET}`, away: AWAY, noLine: NO_LINE, say: (w) => el.lobbyErr && (el.lobbyErr.textContent = w || (can3d ? "" : NO_3D)) }); // (why it won't connect, said in the lobby without redrawing it: a code half typed stays)
function connect() {
  net = keepAlive({
    url: `${LIVE}climbing${NET}`,
    open: () => ((S.connected = true), reach.opened()),
    close() {
      S.connected = false;
      reach.closed();
      if (climbing()) holdCard("off");
      else if (S.room) toast("The connection dropped: reconnecting… your place is kept.");
    },
    message: onMsg,
  });
}
const send = (m) => net?.send(m);
/** You're in a race that's on. */
const climbing = () => Boolean(S.race && !S.over && S.seat != null && (S.race.phase === "count" || S.race.phase === "race"));
/** Nothing moves: the race waits (its clock too), or this page is cut off. */
const still = () => Boolean(S.room?.hold) || !S.connected;
const serverNow = () => Date.now() + S.offset;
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
      const kept = keptGame("climbing")?.code, code = S.code ?? (kept && (!asked || asked === kept) ? kept : null), saved = code ? parties()[code] : null;
      if (code && saved) send({ op: "join", code, seat: saved.seat, token: saved.token, back: true, kit: myKit });
      else if (!code && asked && invitedTo(asked)) (S.code = asked), send({ op: "join", code: asked, kit: myKit }); // (an invite's Join: straight in)
      draw();
      return;
    }
    case "seat":
      S.code = m.code;
      S.seat = m.seat;
      keepSeat(m.code, m.seat, m.token);
      keepGame({ game: "climbing", code: m.code, seat: m.seat, token: m.token });
      if (asked && location.search) history.replaceState(null, "", `/${WORD}`);
      return;
    case "gone": {
      // the seat isn't there any more: the race was over, or called off, while this page was away
      const was = climbing();
      dropSeat(m.code);
      dropGame("climbing", m.code);
      onMsg({ op: "room", room: null });
      return was ? toast("That race is over: it ended while you were away.") : undefined;
    }
    case "room": {
      if (!m.room) dropGame("climbing"), holdCard(null);
      S.room = m.room;
      S.watching = Boolean(m.watching);
      S.anyway = m.anyway ?? null;
      S.anywayAt = performance.now();
      if (!m.room) {
        if (S.code) dropSeat(S.code);
        Object.assign(S, { code: null, seat: null, race: null, over: null });
        stk.reset();
        endClimb();
        clearOthers();
        if (world && !demo) demoStart();
      } else {
        S.code = m.room.code;
        showWall(S.race?.wall ?? m.room.wall);
        const on = m.room.phase === "count" || m.room.phase === "race";
        holdCard(on ? m.room.hold ?? null : null);
        if (m.room.phase === "room" && (S.race || !demo)) (S.race = null), endClimb(), clearOthers(), world && wall?.id === m.room.wall && demoStart();
        // Climb now: your own party with the NPC climbers, ready at once (the count starts; friends can still join it)
        if (climbNow && m.room.phase === "room" && m.room.host === S.seat) send({ op: "ready", ready: true });
        climbNow = false;
        for (const x of m.room.members) if (x.sendling) others.get(x.id)?.dress?.(x.sendling);
      }
      draw();
      return;
    }
    case "race":
      return onRace(m.race);
    case "st":
      syncClock(m.t);
      for (const r of m.rows) seen(r, m.t);
      return;
    case "horn":
      return void (Number.isFinite(m.now) && syncClock(m.now));
    case "top": {
      const o = m.id === S.seat ? null : others.get(m.id);
      if (o) (o.done = m.T), world?.ring(), Chip.play("clmBell");
      if (m.id !== S.seat) callOut(`${m.name} is up: ${fmtMs(m.T * 1000)}${m.place === 1 ? ", first" : ""}`, { tone: m.place === 1 && me && !me.up ? "bad" : undefined });
      else if (m.place === 1 && S.race?.climbers.length > 1) pop("First to the bell!", "", "big");
      return;
    }
    case "back":
      // (the server didn't see that climb: you go on from where it last did)
      if (me && Array.isArray(m.at)) me.c.done = null, (me.up = null), (me.model.stood = null), me.c.put({ a: m.at[0], y: m.at[1], got: [...me.c.got] }), me.hands.put(me.c.f, wall), draw();
      return toast(m.text, 5000);
    case "over":
      holdCard(null);
      S.over = m.last;
      S.overAt = performance.now();
      draw();
      // the results screen (results/sheet.js): the order, each one's time or how far they got, the XP each got
      S.results = showResults({
        ...climbingSheet(m.last, { you: S.seat, members: S.room?.members ?? [], wallName: specOf(m.last.wall).name }),
        stakes: m.last.stakes ?? null,
        // the wall's best times beside it (results/sheet.js), as the server has them with this race's on
        board: {
          title: `🏆 Best times · ${specOf(m.last.wall).name}`,
          empty: "No times on the board yet: Send IDs who reach the top go on it.",
          rows: fetch(`/api/rh/meta/climbing${NET}${NET ? "&" : "?"}span=all`, { credentials: "same-origin" })
            .then((r) => r.json())
            .then((b) => ((b.walls ?? []).find((c) => c.id === m.last.wall)?.board ?? []).map((r) => ({ name: r.name, value: fmtMs(r.ms), you: !S.guest && r.name === S.name }))),
        },
        // (Play again is one tap: the next race starts when everyone has tapped it; whoever did is ready when the room is back)
        actions: { again: S.watching ? null : (r) => (r.close(), (S.again = true), send({ op: "ready", ready: true }), draw()), room: (r) => r.close(), leave: (r) => (r.close(), send({ op: "leave" })) },
      });
      loadBoards();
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

// --- the race ------------------------------------------------------------------------------------------------------------------
let me = null; // your climber: { c (climber.js), model, slot, kit, sentAt, was, up: { t, from, to } | null, ys }
let hz = null, raceT = -9, raceN = 0, raceSeed = 0; // what the wall throws, and the race's clock here (s from the horn)
const others = new Map(); // id → { model, f, buf: [[t, …row]], label, slot, kit, done, up }
chosenLook().then((l) => ((myLook = l), l && (me ?? demo)?.dress?.(l))).catch(() => {});

function modelFor(info, look) {
  const o = { model: createClimberModel({ look, colors: info?.colors ?? null, kit: info?.kit, shadows: TIER >= 2 }), kit: info?.kit, slot: info?.slot ?? 0, lookKey: JSON.stringify(look ?? null) };
  scene.add(o.model.root);
  // (a Sendling heard of late: made again in it)
  o.dress = (l) => {
    if (JSON.stringify(l) === o.lookKey) return;
    o.lookKey = JSON.stringify(l);
    const was = o.model;
    o.model = createClimberModel({ look: l, colors: null, kit: info?.kit, shadows: TIER >= 2 });
    scene.add(o.model.root);
    if (o.label) o.model.root.add(o.label);
    was.dispose();
  };
  return o;
}
function clearOthers() {
  for (const o of others.values()) o.model.dispose(), world?.rope(o.slot, null, "#ffffff", false);
  others.clear();
}
function onRace(v) {
  if (!v) return;
  if (!still()) syncClock(v.now);
  const was = S.race;
  S.race = v;
  if (v.n !== raceN || v.seed !== raceSeed) {
    raceN = v.n;
    raceSeed = v.seed;
    warmCelebrate(); // (Sendy's cut scenes load now, not at the horn)
    S.again = false;
    S.over = null;
    leadWas = null;
    S.results?.close?.();
    endClimb();
    clearOthers();
    demoStop();
    raceT = (serverNow() - v.goAt) / 1000;
    hz = createHazards(wallOf(v.wall), v.seed);
  }
  showWall(v.wall);
  takePlaces();
  const mine = v.climbers.find((r) => r.id === S.seat && !r.left);
  if (!was || was.phase !== v.phase) draw(), Zen.setIntensity(v.phase === "race" ? 1 : v.phase === "count" ? 0.7 : 0.3);
  else hud(true);
  if (mine && v.phase === "count" && was?.phase !== "count") lineUp(v);
  if (v.phase !== "count") endLineUp();
}
/** Everyone in the race on the wall (once the wall is here), whoever's gone off it. */
function takePlaces() {
  const v = S.race;
  if (!v || loading || wall?.id !== v.wall) return;
  demoStop();
  const mine = v.climbers.find((r) => r.id === S.seat && !r.left);
  if (mine && !me && !S.over && v.phase !== "over") startClimb(mine);
  if (!mine && me) endClimb();
  for (const [id, o] of others) if (!v.climbers.some((r) => r.id === id && !r.left)) o.model.dispose(), world?.rope(o.slot, null, "#ffffff", false), others.delete(id);
  for (const r of v.climbers) {
    if (r.id === S.seat || r.left || !world) continue;
    let o = others.get(r.id);
    if (!o) {
      o = modelFor(r, S.room?.members?.find((m) => m.id === r.id)?.sendling ?? null);
      Object.assign(o, { f: createFollower(wall, { a: r.at?.[0] ?? startAt(r.slot), y: Math.max(FOOTING, r.at?.[1] ?? 0) }), buf: [], done: null, up: null, name: r.name });
      o.label = nameTag(r.name, r.npc ? "#ffb340" : kitColor(r.kit));
      o.model.root.add(o.label);
      others.set(r.id, o);
    }
    o.done = r.done;
    o.away = Boolean(r.away);
  }
}
let callAt = 0, leadWas = null;
/** The commentator (engine/broadcast.js): you take the lead, or lose it. */
function leadCall(b) {
  if (!b || b.id === leadWas || b.best < 5) return;
  const a = leadWas;
  if (b.done == null && a != null && performance.now() - callAt < 5000) return;
  leadWas = b.id;
  if (a == null || b.done != null) return;
  callAt = performance.now();
  if (b.id === S.seat) callOut("You take the lead!", { tone: "good" });
  else if (a === S.seat) callOut(`${b.name} takes the lead`, { tone: "bad" });
}
/**
 * The order now, as this page sees everyone (the server's own comes with the race's messages: who's up, who's gone): by
 * time, then by how high each has been.
 */
function order(v) {
  const rows = v.climbers.map((r) => {
    const o = others.get(r.id), mine = r.id === S.seat && me, y = mine ? me.c.best : o ? (o.best = Math.max(o.best ?? 0, o.f.y)) : r.best;
    return { ...r, done: mine ? me.c.done ?? r.done : r.done, best: Math.max(r.best, Math.min(wall?.H ?? 999, y) - (y > r.best ? FOOTING : 0), 0), out: r.left };
  }).sort(byPlace);
  rows.forEach((r, k) => (r.place = k + 1));
  return rows;
}
/** Who's on the wall, as the count runs (engine/broadcast.js: any key or tap skips it), and the controls the first time. */
function lineUp(v) {
  const s = specOf(v.wall);
  showLineUp({ emoji: s.emoji, title: s.name, sub: `${s.H} meters up · ${LEVEL_NAMES[s.level]} · ${v.climbers.length} on the wall`, sides: [{ name: "On the wall", color: "#c6f000", wrap: true, players: v.climbers.slice(0, 8).map((r) => ({ name: r.name, you: r.id === S.seat, human: !r.npc })), more: 0 }] }, { ms: 2800 });
  if (byArm()) return void firstTime("climbing.hand", {
    named: true, title: "🧗 Climb by hand",
    rows: [["Squeeze", "Close a hand on a hold and it's yours"], ["Pull", "Pull down and up you go. Reach on with the other hand"], ["Fly", "Smooth rock? Pull hard, let go, catch the next hold"], ["Both hands", "Hold on with both and your arms come back"], [keyed("Space"), "Leaps for you. The stick climbs too"]],
    note: "Follow the chalked line. Pull right on GO for a flying start.",
  });
  firstTime(coarse && !SEE.on ? "climbing.touch" : "climbing.keys", {
    title: "🧗 How to climb",
    rows: coarse && !SEE.on
      ? [["Left thumb", "Hold it the way you want to go. Your hands and feet find the holds"], ["JUMP", "Leap over the smooth parts"], ["Let go", "Rest, and your arms come back"]]
      : [["W A S D", "Hold the way you want to go. Your hands and feet find the holds"], ["Space", "Leap over the smooth parts"], ["Let go", "Rest, and your arms come back"], ["Drag", "Look around"]],
    note: "Follow the chalked line. Leap right on GO for a flying start.",
  });
}
function startClimb(r) {
  me = modelFor(r, myLook ?? S.room?.members?.find((m) => m.id === r.id)?.sendling ?? null);
  Object.assign(me, { c: createClimber(wall, hz, { slot: r.slot }), slot: r.slot, sentAt: 0, was: "on", up: null, auto: null, ys: [], warned: new Set(), hintAt: 0, hands: createHandholds(), byArm: false, idle: 0, tip: null, tips: {} });
  // (back in a race that's been on: from where the server has you)
  if (r.done != null) (me.c.done = r.done), (me.c.best = wall.H), (me.up = { t: 9, from: null });
  else if (raceT > 0.5 && r.at?.[1] > 2) me.c.put({ a: r.at[0], y: r.at[1] });
  if (raceT > 1) me.ys = null; // (not from the start: no run to keep)
  me.best = bestOf(wall.id);
  cam.reset();
  leapDown = true; // (a key still held from the lobby isn't a leap)
  draw();
}
function endClimb() {
  snd.stop();
  world?.landing(null, 1, 0), world?.way(0, 0, 0);
  if (!me) return;
  world?.rope(me.slot, null, "#ffffff", false);
  me.model.dispose();
  me = null;
}
function seen(r, t) {
  const o = r[0] === S.seat ? null : others.get(r[0]);
  if (!o) return;
  o.buf.push([t, ...r.slice(1)]);
  if (o.buf.length > 30) o.buf.shift();
}
function nameTag(text, color) {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 128;
  const g = cv.getContext("2d");
  g.scale(2, 2);
  g.fillStyle = "rgba(10,6,24,0.72)";
  g.beginPath();
  if (g.roundRect) g.roundRect(8, 10, 240, 44, 22);
  else g.rect(8, 10, 240, 44);
  g.fill();
  const words = String(text).slice(0, 18);
  // a long name gets smaller letters, never cut ends
  for (let px = 30; px >= 16; px -= 2) {
    g.font = `bold ${px}px system-ui, sans-serif`;
    if (!(g.measureText(words)?.width > 212)) break;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(words, 128, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthWrite: false, transparent: true, toneMapped: false }));
  s.scale.set(1.9, 0.475, 1);
  return s;
}
const PH = ["on", "leap", "fall", "hang", "mantle", "top", "off"];
/** Another climber now, from the rows either side of (server time − 150 ms). */
function sample(o, at) {
  const b = o.buf, q = (o.at ??= { phase: "on", a: o.f.a, y: o.f.y, va: 0, vy: 0, flow: 0, grip: 1 });
  if (!b.length) return q;
  let i = b.length - 1;
  while (i > 0 && b[i - 1][0] > at) i--;
  const c = b[i], a = b[Math.max(0, i - 1)], far = Math.hypot(c[2] - a[2], c[3] - a[3]) > 5, k = a === c || far ? 1 : pin((at - a[0]) / Math.max(1, c[0] - a[0]), 0, 1.5);
  const L = (n) => a[n] + (c[n] - a[n]) * k;
  return Object.assign(q, { phase: PH[c[1]] ?? "on", a: L(2), y: Math.max(FOOTING - 0.2, L(3)), va: L(4), vy: L(5), flow: c[6], grip: c[7] });
}

/** The others as they're drawn, eased clear of you and of each other: their places come a moment late, so two whose ways have just parted would still stand in one another here. */
function apart(dt) {
  const all = [...others.values()].filter((o) => !o.up), mine = me && !me.up ? me.c.f : null;
  for (const o of all) {
    let want = 0;
    for (const f of [mine, ...all.map((x) => x.f)]) {
      if (!f || f === o.f) continue;
      const da = o.f.a - f.a, room = BODY.w * Math.sqrt(Math.max(0, 1 - ((o.f.y - f.y) / BODY.h) ** 2)) - Math.abs(da);
      if (room > 0) want += (da || (o.slot & 1 ? 0.01 : -0.01)) > 0 ? room * (f === mine ? 1 : 0.5) : -room * (f === mine ? 1 : 0.5);
    }
    o.off = pin((o.off ?? 0) * (1 - Math.min(1, dt * (want ? 0 : 1.2))) + want * Math.min(1, dt * 10), -1.3, 1.3);
  }
}

// --- input ---------------------------------------------------------------------------------------------------------------------
const keys = new Set(), inp = { x: 0, y: 0, leap: false };
const KEYS = new Set(["KeyA", "KeyD", "KeyW", "KeyS", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]);
let leapDown = false, leapKey = false; // (held: one press is one leap; leapKey: a press between two frames is never lost)
addEventListener("keydown", (e) => {
  if (e.target?.tagName === "INPUT" || e.target?.tagName === "SELECT" || !me || !KEYS.has(e.code)) return;
  e.preventDefault();
  if (e.code === "Space" && !e.repeat) leapKey = true;
  keys.add(e.code);
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => (keys.clear(), touch.clear(), stickEnd()));
const touch = new Set(), stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
/** What you press this frame, into climber.js's input. Left and right are the wall's, as you see them. */
function readInput(dt) {
  const pad = navigator.getGamepads?.()?.find((p) => p), on = (...c) => c.some((k) => keys.has(k));
  let x = (on("KeyD", "ArrowRight") ? 1 : 0) - (on("KeyA", "ArrowLeft") ? 1 : 0), y = (on("KeyW", "ArrowUp") ? 1 : 0) - (on("KeyS", "ArrowDown") ? 1 : 0), leap = on("Space") || touch.has("jump");
  if (stick.id !== null) (x += stick.x), (y += stick.y);
  if (pad) {
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82), b = (i) => Boolean(pad.buttons[i]?.pressed);
    x += dz(pad.axes[0] ?? 0) + (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
    y += -dz(pad.axes[1] ?? 0) + (b(12) ? 1 : 0) - (b(13) ? 1 : 0);
    leap ||= b(0);
    const lx = dz(pad.axes[2] ?? 0), ly = dz(pad.axes[3] ?? 0);
    if (lx || ly) (cam.drag.x = pin(cam.drag.x + lx * dt * 2.2, -1.2, 1.2)), (cam.drag.y = pin(cam.drag.y + ly * dt * 1.6, -0.7, 0.9)), (cam.drag.t = 0);
  }
  inp.x = pin(x, -1, 1);
  inp.y = pin(y, -1, 1);
  inp.leap = leapKey || (leap && !leapDown);
  leapDown = leap;
  leapKey = false;
  return inp;
}
/** In VR your own arms climb, from your own eyes (Settings → VR view → Use your arms). */
const byArm = () => Boolean(SEE.on) && VP.arms === "on" && VP.view === "eyes";
const NO_ARMS = [null, null], ARMS = [{}, {}], EYES = { a: 0, y: 0, w: 0 }, AT = [new THREE.Vector3(), new THREE.Vector3()], MINE = [null, null], MOVED = new THREE.Vector3(), OUT = new THREE.Vector3();
/** This frame's hands for climber.js, or null: they're on a menu (or you'd rather the stick), and your Sendling hangs on by itself. */
function handsNow(dt) {
  const H = me.hands, f = me.c.f;
  if (!byArm()) return me.byArm && (H.give(f, wall), (me.byArm = false)), null;
  if (!me.byArm) (me.byArm = true), (me.idle = 0), H.put(f, wall);
  if ((me.idle += dt) < 0.25) return H;
  H.give(f, wall);
  (EYES.a = H.at.a), (EYES.y = H.at.y + H.eyes), (EYES.w = H.at.w);
  H.step(dt, NO_ARMS, EYES, f, wall);
  return null;
}
// in VR (vr/see.js): your climber's eyes, out from the rock (the wall is ahead: its rock faces +z)
SEE.page = {
  me() {
    const o = me?.model.av?.root;
    if (!o) return null;
    o.getWorldPosition(V3);
    let { x, y, z } = V3, floor = null;
    // (by hand you're where your hands have you: the room you stand in, its floor under your own feet)
    if (me.byArm) (x = me.hands.at.a), (z = me.hands.at.w), (floor = me.hands.at.y), (y = floor + 1.55);
    else (y += 1.42), (z = Math.max(z + 0.3, wall.out(x, pin(y, 0, wall.H)) + 0.62));
    if (me.up) {
      // (up: over to your place by the bell, a step before the others, and there you stand and look about)
      const k = pin(me.up.t / 0.9, 0, 1), u = k * k * (3 - 2 * k);
      (x += (V3.x - x) * u), (z += (Math.max(V3.z, world.zTop - 0.6) - z) * u), (floor = wall.H + (floor == null ? 0 : (floor - wall.H) * (1 - u))), (y = floor + 1.55);
    }
    return { x, y, z, ...(floor == null ? {} : { floor }), yaw: 0, goes: true, hide: o };
  },
  /** Your own arms: what each hand has a hold of, and how far that takes you. */
  hands(dt, main, off, head) {
    if (!me?.byArm || me.up || !S.race || S.race.phase === "over") return null;
    const H = me.hands, c = me.c, P = [main, off];
    me.idle = 0;
    P.forEach((h, i) => Object.assign(ARMS[i], { on: h.on, squeeze: h.squeeze, ui: h.ui, a: h.p.x, y: h.p.y, w: h.p.z, da: h.d.x, dy: h.d.y, dw: h.d.z }));
    (EYES.a = head.p.x), (EYES.y = head.p.y), (EYES.w = head.p.z);
    const by = H.step(still() ? 0 : dt, ARMS, EYES, c.f, wall, { can: raceT >= 0, wind: c.wind });
    P.forEach((h, i) => {
      const s = H.hands[i], p = s.hold, to = p ?? s.near;
      // (a hand with a hold is drawn on it, right there where it came to it, wherever yours has got to by now)
      if (to && to !== MINE[i]) world.face.touch(to, h.p, AT[i], OUT), AT[i].addScaledVector(OUT, 0.04);
      MINE[i] = to;
      if (p) h.at = AT[i];
      // (a hold comes in reach of an open one: a tick)
      const near = p ? null : s.near;
      if (near && Math.hypot(near.a - (s.nearA ?? 99), near.y - (s.nearY ?? 99)) > 0.1) h.buzz("near", 0.7);
      if (p ?? near) (s.nearA = (p ?? near).a), (s.nearY = (p ?? near).y);
    });
    return MOVED.set(by.x, by.y, by.w);
  },
};
// looking about: a drag anywhere on the wall
{
  let id = null, px = 0, py = 0;
  canvas.addEventListener("pointerdown", (e) => me && id === null && ((id = e.pointerId), (px = e.clientX), (py = e.clientY), canvas.setPointerCapture?.(id), (cam.drag.on = true)));
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== id) return;
    cam.drag.x = pin(cam.drag.x - (e.clientX - px) * 0.005, -1.2, 1.2);
    cam.drag.y = pin(cam.drag.y + (e.clientY - py) * 0.004, -0.7, 0.9);
    (px = e.clientX), (py = e.clientY);
  });
  for (const n of ["pointerup", "pointercancel"]) canvas.addEventListener(n, (e) => e.pointerId === id && ((id = null), (cam.drag.on = false), (cam.drag.t = 0)));
}
// the stick: it stands where your thumb lands
const STICK_R = 46;
function stickMove(e) {
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
  const d = Math.hypot(dx, dy);
  // (past its rim it comes along with your thumb, so turning back is never a long way)
  if (d > STICK_R * 1.35) (stick.ox += dx * (1 - (STICK_R * 1.35) / d)), (stick.oy += dy * (1 - (STICK_R * 1.35) / d)), (dx = e.clientX - stick.ox), (dy = e.clientY - stick.oy);
  const m = Math.hypot(dx, dy) / STICK_R, k = m < 0.2 ? 0 : Math.min(1, (m - 0.2) / 0.6) / m;
  stick.x = (dx / STICK_R) * k;
  stick.y = (-dy / STICK_R) * k;
  if (el.stick) {
    el.stick.style.left = `${stick.ox - el.pad.getBoundingClientRect().left}px`;
    el.stick.style.top = `${stick.oy - el.pad.getBoundingClientRect().top}px`;
    el.stick.firstChild.style.transform = `translate(${pin(dx, -STICK_R, STICK_R)}px, ${pin(dy, -STICK_R, STICK_R)}px)`;
  }
}
function stickEnd() {
  Object.assign(stick, { x: 0, y: 0, id: null });
  if (el.stick) el.stick.classList.remove("on"), (el.stick.firstChild.style.transform = "");
}
function touchControls() {
  const st = (el.stick = h("div.cl-stick", { "aria-hidden": "true" }, h("i"), h("span", {}, "CLIMB")));
  const pad = (el.pad = h("div.cl-stickpad", { role: "application", "aria-label": "Climb: hold your thumb the way you want to go, let go to rest" }, st));
  st.style.left = "104px";
  st.style.top = "calc(100% - 118px)";
  pad.addEventListener("pointerdown", (e) => {
    if (stick.id !== null) return;
    e.preventDefault();
    pad.setPointerCapture?.(e.pointerId);
    Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY });
    st.classList.add("on");
    stickMove(e);
  });
  pad.addEventListener("pointermove", (e) => e.pointerId === stick.id && stickMove(e));
  for (const n of ["pointerup", "pointercancel"]) pad.addEventListener(n, (e) => e.pointerId === stick.id && stickEnd());
  const b = (el.jump = h("button.cl-jump", { type: "button", "data-tip": "Leap to the next hold", "aria-label": "Jump" }, "JUMP"));
  const up = (e) => (e.preventDefault(), touch.delete("jump"), b.classList.remove("on"));
  b.addEventListener("pointerdown", (e) => (e.preventDefault(), (leapKey = true), touch.add("jump"), b.classList.add("on")));
  for (const n of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(n, up);
  return [pad, b];
}

// --- someone climbing behind the lobby --------------------------------------------------------------------------------------------
let demo = null;
function demoStart() {
  demoStop();
  if (!world || !wall || S.race) return;
  const seed = 11 + WALL_IDS.indexOf(wall.id), l = wall.lines[0], from = l.find((p) => p[1] > wall.H * 0.3) ?? l[0];
  hz = createHazards(wall, seed);
  raceT = 6;
  demo = { ...modelFor({ kit: myKit, slot: 0 }, myLook), c: createClimber(wall, hz, {}), n: createBrain("hard", mulberry(seed)), slot: 0 };
  demo.c.T = raceT;
  demo.c.put({ a: from[0], y: from[1], grip: 1 });
  cam.reset();
}
function demoStop() {
  if (!demo) return;
  demo.model.dispose();
  world?.rope(0, null, "#ffffff", false);
  demo = null;
}

// --- the frame -------------------------------------------------------------------------------------------------------------------------
let last = performance.now(), t0 = performance.now(), hudAt = 0, hudN = 0, footN = 0;
const focus = new THREE.Vector3(), X = {}, others2 = [], NO = new Set();
/** Where a climber who's up stands: a line of them along the edge, the first by the bell. */
const placeUp = (n) => ({ x: pin((n & 1 ? 1 : -1) * Math.ceil(n / 2) * 1.35 + 0.55, -wall.half + 1.6, wall.half - 1.6), z: world.zTop - 1.9 });
function standUp(o, dt, t, n) {
  if (!o.up.to) o.up.to = placeUp(n);
  o.up.from ??= { ...o.up.to, z: o.up.to.z + 0.1 };
  o.up.t += dt;
  o.model.stand(o.up.from, o.up.to, wall.H, o.up.t, dt, t, reduced, 0.25);
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return;
  const dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000;
  last = now;
  E.resize();
  if (!world || !wall || !hz) return void E.render(dt);
  const v = S.race, hold = v && still(), step = hold ? 0 : dt;
  // the race's clock: the frame's own, pulled gently to the server's
  if (!hold && v?.phase !== "over") {
    raceT += dt;
    if (v) {
      const real = (serverNow() - v.goAt) / 1000, off = real - raceT;
      raceT = Math.abs(off) > 0.6 ? real : raceT + off * Math.min(1, dt * 2);
    }
  }
  X.wall = wall;
  X.face = world.face;
  // the others first: where they are is what you'd bump into
  const view = serverNow() - 150, eye = seeing(camera).position;
  let lead = null;
  others2.length = 0;
  for (const [id, o] of others) {
    const p = sample(o, view), r = v?.climbers.find((c) => c.id === id);
    if (o.done != null && !o.up) o.up = { t: raceT - o.done > 4 ? 9 : 0, from: { x: p.a, z: world.zTop - 0.5 }, to: null };
    if (o.up) {
      standUp(o, dt, t, Math.max(1, r?.place ?? 1) - 1);
      world.rope(o.slot, null, "#ffffff", false);
    } else {
      p.a += o.off ?? 0;
      o.f.step(step, p);
      const d = Math.hypot(o.f.a - eye.x, o.f.y - eye.y, wall.out(o.f.a, o.f.y) - eye.z);
      o.model.pose(o.f, X, dt, t, reduced, d < 1.6); // (never a face full of someone else)
      world.rope(o.slot, o.model.hips, kitColor(o.kit), o.model.root.visible);
      others2.push(o.f);
    }
    o.label.position.copy(o.model.hips).y += 1.25;
    const d = eye.distanceTo(o.label.position);
    o.label.visible = d > 3.5 && d < 70;
    if (!lead || (r?.place ?? 99) < lead.place) lead = { place: r?.place ?? 99, o };
  }
  apart(step);
  let y = 6;
  if (me) {
    const c = me.c, f = c.f;
    readInput(dt);
    inp.hands = handsNow(dt);
    const hook = hookOf("sendClimbing");
    if (hook?.auto && c.done == null) climberInput((me.auto ??= createBrain(hook.auto === true ? "hard" : hook.auto, Math.random)), c, hz, dt, inp); // (playtests)
    let evs = [];
    if (step && c.done == null && v.phase !== "over") {
      evs = c.step(step, raceT, inp);
      if (raceT > 0 && !me.hands.own) jostle(f, wall, others2, { slot: me.slot }, step);
      if (me.ys && raceT >= me.ys.length * STEP) me.ys.push(Math.round(f.y * 10) / 10);
    }
    for (const e of evs) onClimb(e, f, t);
    // tell the server: ten times a second, and as you leave the rock or take it
    if (raceT > 0 && !hold && c.done == null && (now - me.sentAt > 100 || f.phase !== me.was) && !net?.backed) tell(now, f);
    me.was = f.phase;
    if (c.done != null && !me.up) {
      me.up = { t: 0, from: { x: f.a, z: me.model.hips.z }, to: null };
      send({ op: "top", T: c.done });
      topped(c.done);
    }
    if (me.up) {
      standUp(me, dt, t, Math.max(1, v?.climbers.find((r) => r.id === S.seat)?.place ?? 1) - 1);
      world.rope(me.slot, null, "#ffffff", false), world.way(0, 0, 0), world.landing(null, dt, t);
      cam.top(dt, t, { at: me.model.av.root.position, s: me.up.t, side: world.L.side ?? 1, aspect: camera.aspect, reduced });
      y = wall.H;
    } else {
      me.model.pose(f, X, dt, t, reduced);
      // (from your own eyes it hangs beside you: straight up from your waist it would run through your face)
      const own = SEE.eyes ? seeing(camera).position : null;
      world.rope(me.slot, own ? V3.set(own.x + 0.26, own.y - 0.6, own.z - 0.28) : me.model.hips, kitColor(myKit), true, Boolean(own));
      const g = f.phase === "on" && f.target && (f.target.gap || f.blocked > 0.1) ? f.target : null;
      world.landing(g, dt, t);
      world.way(f.a, f.y, f.phase === "on" ? pin(1.3 - f.climbed / 400, 0.55, 1) : 0.3);
      cam.climb(dt, t, { f, wall, side: world.L.side ?? 1, aspect: camera.aspect, reduced, live: raceT > 1 });
      y = f.y;
    }
    world.bags(c.got, t);
    const arms = inp.hands && !me.up;
    world.face.close(arms ? eye : null);
    me.hands.hands.forEach((s, i) => world.hand(i, arms && (s.hold ?? s.near) && MINE[i] ? AT[i] : null, s.hold ? f.grip : null, s.near?.d ?? 0, eye, dt, t));
    hudArms(c, f, t);
    warnings(f);
    snd.air({ up: f.y / wall.H, wind: me.up ? 0 : c.wind, grip: me.up ? 1 : f.grip, move: Math.min(1, Math.hypot(f.va, f.vy) / 2.5), fall: f.phase === "fall" ? -f.vy : 0, wall: wall.id });
  } else if (demo) {
    const c = demo.c, f = c.f;
    raceT += 0;
    for (const e of c.step(dt, raceT, climberInput(demo.n, c, hz, dt, (demo.inp ??= {})))) if (e === "grab" && Math.random() < 0.6) puffAt(f);
    if (c.done != null) return demoStart(), void E.render(dt);
    demo.model.pose(f, X, dt, t, reduced);
    world.rope(0, demo.model.hips, kitColor(myKit), true);
    world.bags(c.got, t);
    cam.climb(dt, t, { f, wall, side: world.L.side ?? 1, aspect: camera.aspect, reduced, live: false });
    y = f.y;
  } else {
    // watching: whoever's leading, from where a climber would be seen
    world.bags(NO, t);
    if (lead?.o.up) cam.top(dt, t, { at: lead.o.model.av.root.position, s: lead.o.up.t, side: world.L.side ?? 1, aspect: camera.aspect, reduced }), (y = wall.H);
    else if (lead) cam.climb(dt, t, { f: lead.o.f, wall, side: world.L.side ?? 1, aspect: camera.aspect, reduced, live: false }), (y = lead.o.f.y);
    else cam.wide(dt, t, { wall, aspect: camera.aspect, reduced });
  }
  world.hazards(hz, raceT, step, y);
  world.update(dt, t, camera, y);
  light.update(dt, focus.set(pin(camera.position.x, -wall.half, wall.half), Math.max(0, y), wall.out(0, pin(y, 0, wall.H))));
  if (v) countdown(-raceT, v);
  if (v && now - hudAt > 90) (hudAt = now), ++hudN % 4 || hud(), hudClock();
  E.render(dt);
}
const tell = (now, f) => ((me.sentAt = now), send({ op: "mv", p: [PH.indexOf(f.phase), f.a, f.y, f.va, f.vy, f.flow, f.grip].map((x) => round2(Number.isFinite(x) ? x : 0)) }));
/** Chalk off the hand that's just taken a hold. */
function puffAt(f, k = 1) {
  const g = f.gait.L, n = g.rh.k >= 1 && g.rh.y >= g.lh.y ? g.rh : g.lh;
  world.grab(n.a, n.y, k);
}
/** Something happened to you on the wall: its sound, its words, the camera's nudge. */
function onClimb(e, f, t) {
  // (by hand: the hold it's just taken)
  const mine = me.hands.own ? me.hands.hands[me.hands.lead].hold : null;
  switch (e) {
    case "go":
      break;
    case "start":
      Chip.play("clmPerfect");
      pop("Flying start!", "", "big");
      break;
    case "grab":
      if (mine) return Chip.play("clmGrab"), void world.grab(mine.a, mine.y, 0.8);
      Chip.play(++footN % 2 ? "clmGrab" : "clmFoot");
      if (footN % 2) puffAt(f, 0.8);
      break;
    case "foot": // (by hand: your feet find their own)
      Chip.play("clmFoot");
      break;
    case "slip":
      Chip.play("pkSlip");
      pop("Your hand slipped!", "", "bad");
      break;
    case "leap":
      Chip.play("clmLeap");
      break;
    case "short":
      Chip.play("clmFoot");
      break;
    case "catch":
      Chip.play("clmCatch");
      mine ? world.grab(mine.a, mine.y, 2.4) : (puffAt(f, 2.2), puffAt(f, 1.4));
      if (!reduced) cam.shake(0.22);
      buzz(18);
      break;
    case "perfect":
      Chip.play("clmPerfect");
      pop("Perfect catch!", "+ speed", "big");
      break;
    case "tired":
      Chip.play("clmTired");
      pop("Arms spent!", mine ? "both hands on" : "", "bad");
      break;
    case "fresh":
      pop("Good to go", "");
      break;
    case "chalk":
      Chip.play("clmChalk");
      pop("Chalked up!", "fresh arms");
      world.burst(f.a, f.y + 0.4, me.model.hips.z + 0.3, "#f4f5f0", 12, 0.45);
      break;
    case "hit": {
      Chip.play("clmHit");
      const w = me.c.hitBy;
      world.burst(f.a, f.y + 0.6, me.model.hips.z + 0.3, w === "water" ? "#eefaff" : w === "steam" ? "#ffe9dc" : "#d9cbb8", 16, 0.8);
      if (!reduced) cam.shake(0.8);
      buzz([30, 40, 60]);
      pop(HIT[w] ?? "Knocked off!", "the rope's got you", "bad");
      break;
    }
    case "caught":
      Chip.play("clmRope");
      if (!reduced) cam.shake(0.4);
      break;
    case "lip":
      Chip.play("clmCatch");
      break;
  }
}
const HIT = { rock: "Rockfall!", block: "Loose stone!", icicle: "Icicle!", shard: "Crystal!", meteor: "Meteor!", water: "Splash!", steam: "Steam blast!", wind: "Blown off!" };
const buzz = (p) => {
  if (!reduced && coarse && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p);
};
/** You're up. */
function topped(T) {
  Chip.play("clmBell");
  world.ring();
  buzz([40, 60, 40, 60, 90]);
  const ms = Math.round(T * 1000), was = me.best, own = !was || ms < was.ms;
  pop("🔔 To the top!", fmtMs(ms), "big");
  if (own && me.ys) {
    store.set(BEST, { ...store.get(BEST, {}), [wall.id]: { ms, ys: [...me.ys, wall.H] } });
    if (was) setTimeout(() => pop("Your best yet!", `${((was.ms - ms) / 1000).toFixed(2)} s faster`, "big"), 900);
  }
  draw();
}

// --- what's coming: over your head, at its column ------------------------------------------------------------------------------------
const V3 = new THREE.Vector3(), coming = [];
function warnings(f) {
  coming.length = 0;
  if (!me.up && raceT > 0) {
    for (const r of hz.falls(raceT)) {
      const d = r.y - f.y, off = Math.abs(r.a - f.a);
      if (d < 1 || d > 34 || off > 3.4) continue;
      coming.push({ id: `f${r.id}`, a: r.a, near: off < 1.15, s: r.out ? d / Math.max(3, r.v) : 1.2 + d / 14 });
    }
    coming.sort((p, q) => q.near - p.near || p.s - q.s);
  }
  for (let k = 0; k < 3; k++) {
    const n = el.warn.children[k], c = coming[k];
    if (n.hidden !== !c) n.hidden = !c;
    if (!c) continue;
    V3.set(c.a, f.y + 3.2, wall.out(c.a, pin(f.y + 3.2, 0, wall.H))).project(seeing(camera));
    n.style.transform = `translateX(${pin((V3.x * 0.5 + 0.5) * innerWidth, 34, innerWidth - 34).toFixed(1)}px) translateX(-50%)`;
    n.classList.toggle("near", c.near);
    if (c.near && !me.warned.has(c.id)) me.warned.add(c.id), Chip.play("clmWarn");
  }
  // the wind: which way, and what to do about it
  const W = me.up ? 0 : hz.wind(raceT), k = W ? W.k || W.warn : 0, on = Math.abs(k) > 0.05;
  if (el.gust.hidden !== !on) (el.gust.hidden = !on), on && Chip.play("clmWarn");
  if (on) {
    const text = W.k ? "Hold tight!" : "Gust coming: hold still";
    if (el.gust.lastChild.textContent !== text) el.gust.lastChild.textContent = text;
    el.gust.style.setProperty("--dir", k > 0 ? "1" : "-1");
    el.gust.classList.toggle("on", Boolean(W.k));
  }
}

// --- the screens ----------------------------------------------------------------------------------------------------------------------
const root = document.getElementById("ui");
const el = {
  hud: h("div.cl-hud", { hidden: "" }),
  board: h("ol.cl-standings", { "aria-label": "Standings" }),
  top: h("div.cl-top.gf-panel", {}, h("div.cl-place"), h("div.cl-clock"), h("div.cl-high")),
  rail: h("div.cl-rail", { "aria-hidden": "true" }, h("div.cl-track", {}, h("u"), h("i.cl-mark", { hidden: "" })), h("b.cl-bell", {}, "🔔")),
  arms: h("div.cl-arms", { "data-low": "0" }, h("span.cl-hint", { "aria-live": "polite" }), h("div.cl-bars", { role: "img", "aria-label": "Your arms" }, h("em", {}, "GRIP"), h("div.cl-grip", {}, h("i")), h("div.cl-flow", {}, h("i")))),
  warn: h("div.cl-warn", { "aria-hidden": "true" }, h("span", { hidden: "" }, "⚠"), h("span", { hidden: "" }, "⚠"), h("span", { hidden: "" }, "⚠")),
  gust: h("div.cl-gust.gf-panel", { hidden: "", role: "status" }, h("i", {}, "💨"), h("b", {}, "")),
  count: h("div.cl-count", { "aria-live": "assertive", hidden: "" }),
  toast: h("div.gf-toast.gf-panel.cl-toast", { hidden: "", "aria-live": "polite" }),
  loading: h("div.cl-loading.gf-panel", { hidden: "" }),
  screen: h("div.cl-screen"),
  pops: h("div.cl-pops", { "aria-live": "polite" }),
};
root.append(el.screen, el.hud, el.warn, el.gust, el.pops, el.count, el.toast, el.loading);
let toastT = 0;
function toast(text, ms = 2600) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.toast.hidden = true), ms);
}
/** Something good (or not): big over the wall for a moment. */
function pop(text, plus = "", cls = "") {
  const p = h(`div.cl-pop${cls ? `.${cls}` : ""}`, {}, text, plus ? h("i", {}, plus) : "");
  el.pops.prepend(p);
  while (el.pops.children.length > 2) el.pops.lastChild.remove();
  setTimeout(() => p.remove(), 1500);
}
function card(...kids) {
  el.screen.dataset.mode = "card";
  el.screen.replaceChildren(h("div.gf-lobby.cl-lobby", {}, h("div.gf-lobby-card.gf-panel", {}, ...kids)));
}
/** The lobby or the ready room: a head, panes side by side (tabs on a phone) and a foot that stays in view (engine/lobbycard.js). */
function sheet(o) {
  el.screen.dataset.mode = "card";
  mountCard(el.screen, { ...o, wrap: "cl-lobby" });
}
// a card redrawn under a finger loses the tap (the button it went down on is gone): wait for it to lift
let pressing = false, drawLater = false;
addEventListener("pointerdown", () => (pressing = true), true);
const lifted = () => ((pressing = false), drawLater && ((drawLater = false), setTimeout(draw, 60))); // (after the click lands)
addEventListener("pointerup", lifted);
addEventListener("pointercancel", lifted);
function draw() {
  playing(climbing()); // (no refresh onto a new build in the middle of it: engine/update.js)
  if (pressing && el.screen.dataset.mode === "card") return void (drawLater = true);
  const R = S.room, on = me && S.race && (S.race.phase === "count" || S.race.phase === "race"), up = on && !me.up;
  el.hud.hidden = !(S.race && R && R.phase !== "room");
  el.hud.classList.toggle("keys", Boolean(up && !coarse));
  el.arms.hidden = !up;
  if (!up) (el.gust.hidden = true), [...el.warn.children].forEach((n) => (n.hidden = true));
  if (S.over && S.room?.phase === "over") return drawOver();
  if (up) return el.screen.dataset.mode === "race" ? hud(true) : drawRace(); // (never under a finger: the stick held stays held)
  if (R && S.race && R.phase !== "room") return drawWatch(R);
  if (R) return drawRoom(R);
  drawLobby();
}
const sel = (label, list, value, onchange, disabled = false) => {
  const s = h("select.sp-sel.cl-sel", { "aria-label": label, ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(e.target.value) });
  for (const [id, name] of list) s.append(h("option", { value: id, ...(String(id) === String(value) ? { selected: "" } : {}) }, name));
  return s;
};
const wallSel = (v, f, off) => sel("The wall", WALLS.map((c) => [c.id, `${c.emoji} ${c.name}`]), v, f, off);
const npcSel = (n, level, onchange, off = false) => [
  sel("NPC climbers", [...Array(RULES.slots).keys()].map((k) => [k, k ? `${k} NPC${k > 1 ? "s" : ""}` : "No NPCs"]), n, (x) => onchange(Number(x), level), off),
  sel("The NPCs' level", CLIMBER_LEVEL_IDS.map((id) => [id, CLIMBER_LEVELS[id].name]), level, (x) => onchange(n, x), off),
];
const KIT_NAMES = ["Lime", "White", "Sky", "Gold", "Orange", "Violet"];
function kitPicker(onpick) {
  const set = (color) => {
    myKit = cleanKit({ color });
    store.set(KIT, myKit);
    onpick?.(myKit);
    if (demo) demoStart();
    draw();
  };
  return h("div.gf-box", {}, h("h2", {}, "🪢 Your rope and harness"), h("div.cl-kits", { role: "group", "aria-label": "Their color" }, KIT_COLORS.map((c, i) => h("button.cl-kit", { type: "button", "data-tip": `Climb in ${KIT_NAMES[i].toLowerCase()}`, "aria-label": KIT_NAMES[i], "aria-pressed": String(myKit.color === i), style: `background:${c}`, onclick: () => set(i) }))));
}
let boards = null, span = "all"; // (the board's span: today, this week or all time: results/rank.js SPANS)
const pick = { npcs: 3, level: "normal" }; // the lobby's picks: they outlive a redraw
async function loadBoards() {
  try {
    const r = await fetch(`/api/rh/meta/climbing${NET}${NET ? "&" : "?"}span=${span}`, { credentials: "same-origin" });
    if (r.ok) (boards = await r.json()), !S.room && draw();
  } catch {}
}
const savedWall = () => {
  const id = store.get(WALL, WALL_IDS[0]);
  return WALL_IDS.includes(id) ? id : WALL_IDS[0];
};
const tile = (c, on, onclick) => h("button.cl-wall", { type: "button", "data-tip": `Climb ${c.name}`, role: "radio", "aria-checked": String(on), title: c.blurb, onclick }, h("span.cl-wall-emoji", { "aria-hidden": "true" }, c.emoji), h("b", {}, c.name), h("small", {}, `${LEVEL_NAMES[c.level]} · ${c.H}\u00a0m`));
function drawLobby() {
  el.hud.hidden = true;
  const err = (el.lobbyErr = h("p.gf-dim.gf-err", { "aria-live": "assertive" }, reach.why || (can3d ? "" : NO_3D)));
  const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", value: asked });
  const join = (c = norm(code.value)) => {
    if (c.length !== CODE_LEN) return (err.textContent = CODE_WORDS);
    if (!S.connected) return (err.textContent = reach.words);
    const saved = parties()[c];
    S.code = c;
    send({ op: "join", code: c, kit: myKit, ...(saved ? { seat: saved.seat, token: saved.token } : {}) });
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
  const at = specOf(savedWall());
  showWall(at.id);
  const start = () => (S.connected ? send({ op: "new", wall: at.id, ...pick, kit: myKit }) : (err.textContent = reach.words));
  // one tap to the wall: your own party with the NPC climbers (three if none were picked), ready at once
  const quick = () => (S.connected ? ((climbNow = true), send({ op: "new", wall: at.id, ...pick, npcs: pick.npcs || 3, kit: myKit })) : (err.textContent = reach.words));
  const saved = Object.entries(parties()).sort((a, b) => b[1].at - a[1].at)[0];
  const [npcA, npcB] = npcSel(pick.npcs, pick.level, (n, l) => ((pick.npcs = n), (pick.level = l)));
  const onBoard = (boards?.walls ?? []).find((c) => c.id === at.id), rows = onBoard?.board ?? [], mine = onBoard?.mine ?? bestOf(at.id)?.ms ?? null;
  sheet({
    id: "climbing.lobby",
    head: [h("h1.gf-title", {}, "🧗 Send Climbing"), h("p.gf-dim", {}, "Ten walls, first to the bell. Race the NPCs now, or your Frens by party code.")],
    panes: [
      {
        id: "climb",
        label: "🧗 Climb",
        kids: [
          asked ? h("div.gf-box.gf-invite", {}, h("h2", {}, `You're invited to party ${asked}`), h("button.gf-btn.primary", { type: "button", "data-tip": "Join the party you were invited to", title: `Join your Fren's party ${asked}`, onclick: () => join(asked) }, `👥 Join party ${asked}`)) : "",
          saved && saved[0] !== asked ? h("div.gf-box", {}, h("h2", {}, `↩ Party ${saved[0]}`), h("div.gf-row", {}, h("button.gf-btn", { type: "button", "data-tip": "Go back to the party you left", title: `Back into party ${saved[0]}, where you left off`, onclick: () => join(saved[0]) }, `↩ Rejoin party ${saved[0]}`))) : "",
          h("div.gf-box", {}, h("h2", {}, `${at.emoji} ${at.name}`), h("p.gf-dim", {}, at.blurb), h("div.gf-row", {}, npcA, npcB)),
          h("div.gf-box.gf-partybox", {}, h("h2", {}, "👥 Climb with Frens"), h("div.gf-row", {}, code, h("button.gf-btn", { type: "button", "data-tip": "Join the party with this code", title: "Join the party with this code", onclick: () => join() }, "Join")), h("p.gf-dim.gf-more", {}, "Got a Fren's code? Type it and tap Join."), h("p.gf-dim", {}, PARTY_LINE)),
          err,
        ],
      },
      {
        id: "wall",
        label: "⛰️ Wall",
        kids: [h("div.gf-box", {}, h("h2", {}, "⛰️ The wall"), h("div.cl-walls", { role: "radiogroup", "aria-label": "The wall" }, WALLS.map((c) => tile(c, c.id === at.id, () => (store.set(WALL, c.id), showWall(c.id), draw(), el.screen.querySelector('.cl-wall[aria-checked="true"]')?.focus())))))],
      },
      {
        id: "board",
        label: "🏆 Times",
        name: "Your rope and the best times",
        kids: [
          kitPicker(),
          h(
            "div.gf-box",
            {},
            h("h2", {}, `🏆 Best times · ${at.name}`),
            h("div.gf-row", { role: "group", "aria-label": "Which board" }, SPANS.map((t) => h(`button.gf-btn.sm${span === t.id ? ".primary" : ""}`, { type: "button", "data-tip": `The best times ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}`, "aria-pressed": String(span === t.id), onclick: () => ((span = t.id), loadBoards()) }, t.name))),
            rows.length ? h("ol.gf-board", {}, rows.map((r) => h("li", {}, `${r.name} · ${fmtMs(r.ms)}`))) : h("p.gf-dim", {}, span === "all" ? "No times yet: Send IDs who reach the top go on the board." : `No times ${span === "today" ? "today" : "this week"} yet.`),
            mine ? h("p.gf-dim", {}, `Your best: ${fmtMs(mine)}`) : "",
          ),
        ],
      },
    ],
    foot: [
      h("button.gf-btn.primary", { type: "button", "data-tip": "Race the NPC climbers now", title: "Onto the wall here now with NPC climbers (Frens can still join by the party's code)", onclick: quick }, "▶ Climb now"),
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
  const at = specOf(R.wall);
  const waiting = R.members.filter((p) => !p.ready || p.away).map((p) => (p.id === S.seat ? "you" : p.name));
  const stake = { stake: R.stake, stakes: R.stakes, host, guest: S.guest, blocked: S.stakesBlocked, inn: Boolean(mine?.locked), lockers: R.members.filter((p) => p.locked).length, code: R.code };
  const left = S.anyway == null ? null : Math.max(0, S.anyway - (performance.now() - S.anywayAt));
  const [npcA, npcB] = npcSel(R.npcs, R.level, (n, l) => send({ op: "set", npcs: n, level: l }), !host);
  sheet({
    id: "climbing.room",
    head: [
      h("div.gf-row", {}, h("h1.gf-title", {}, "🧗 Your party"), h("span.gf-code-big", { "aria-label": `Party code ${R.code.split("").join(" ")}` }, R.code), h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", title: "Copy the code to send to your Frens", onclick: () => copyCode(R.code, (t) => (say.textContent = t)) }, "📋 Copy code"), inviteButton(R.code, { className: "gf-btn sm" }), lockOf({ locked: R.locked, host, onLock: (on) => send({ op: "lock", on }) })),
      h("p.gf-dim.gf-aside", {}, `Frens join with the code, up to ${R.max} climbers. The race starts when everyone here is ready.`),
      say,
    ],
    panes: [
      {
        id: "climbers",
        label: "👥 Climbers",
        kids: [
          h("ul.gf-room", {}, R.members.map((p) => h("li", {}, h("span.cl-dot", { style: `background:${kitColor(p.kit)}` }), h("span.gf-room-name", {}, `${p.id === S.seat ? `${p.name} (you)` : p.name}${p.id === R.host ? " · host" : ""}`, p.guest ? h("small.sp-sendid", {}, " guest") : ""), h(`span.gf-room-state${p.away ? ".away" : p.ready ? ".ok" : ""}`, {}, p.away ? "Reconnecting…" : p.ready ? "✓ Ready" : "Not ready yet")))),
          S.watching ? "" : stk.box(stake),
          R.npcs ? h("p.sp-npc", {}, `${R.npcs} NPC climber${R.npcs > 1 ? "s" : ""} (${CLIMBER_LEVELS[R.level]?.name ?? R.level}) on the wall too`) : "",
          R.last ? h("p.gf-dim", {}, `Last race: ${R.last.rows.slice(0, 3).map((r) => `${r.place}. ${r.name} ${r.done != null ? fmtMs(r.done * 1000) : `${Math.round(r.best)} m`}`).join(" · ")}`) : "",
        ],
      },
      {
        id: "setup",
        label: "⚙️ Race",
        name: "The race",
        kids: [
          h("div.gf-box", {}, h("h2", {}, `${at.emoji} ${at.name}`), h("p.gf-dim.gf-aside", {}, `${at.blurb} ${at.H} meters, ${LEVEL_NAMES[at.level].toLowerCase()}.`), h("div.gf-row", {}, wallSel(R.wall, (v) => send({ op: "set", wall: v }), !host), npcA, npcB, host ? "" : h("span.gf-dim", {}, "(the host picks)"))),
          S.watching ? h("p.gf-dim", {}, "You're watching this party (it's full).") : "",
        ],
      },
      S.watching ? null : { id: "kit", label: "🪢 Rope", name: "Your rope and harness", kids: [kitPicker((k) => send({ op: "kit", kit: k }))] },
    ],
    foot: [
      h("p.gf-dim", { "aria-live": "polite" }, waiting.length ? `Waiting for ${waiting.join(", ")} to be ready.${left != null ? left > 0 ? ` You can start without them in ${Math.ceil(left / 1000)} s.` : " You can start without them now." : ""}` : stk.staked(stake) && R.members.length < 2 ? "You're in. Share the code with a Fren to climb." : "Everyone's ready: starting…"),
      ...(S.watching
        ? [h("button.gf-btn", { type: "button", "data-tip": "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave")]
        : [
            stk.button(stake) ?? h("button.gf-btn.primary.gf-ready", { type: "button", "data-tip": "Tell the party you are ready to climb", title: "The race starts when everyone in the party is ready", "aria-pressed": String(Boolean(mine?.ready)), onclick: () => send({ op: "ready", ready: !mine?.ready }) }, mine?.ready ? "✓ Ready · tap to undo" : "✋ I'm ready"),
            mine?.ready && left != null ? h("button.gf-btn", { type: "button", "data-tip": "Start the race without the players who are not ready", title: "Start with the ones who are ready; the rest can come in late", ...(left > 0 ? { disabled: "", "aria-disabled": "true" } : {}), onclick: () => send({ op: "anyway" }) }, left > 0 ? `Start anyway (${Math.ceil(left / 1000)} s)` : "▶ Start anyway") : "",
            h("button.gf-btn", { type: "button", "data-tip": "Leave the party and go back to the lobby", title: "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave party"),
          ]),
    ],
  });
}
// the room's countdown to Start anyway ticks on screen
setInterval(() => S.room?.phase === "room" && S.anyway != null && !document.querySelector("select:focus") && drawRoom(S.room), 1000);
function drawWatch(R) {
  const mineIn = S.race?.climbers.some((r) => r.id === S.seat);
  el.screen.dataset.mode = "watch";
  el.screen.replaceChildren(
    h(
      "div.cl-watch.gf-panel",
      {},
      h("b", {}, mineIn ? "🔔 You're up! Watching the rest" : `🧗 ${R.code}: a race is on`),
      !mineIn && !S.watching ? h("button.gf-btn.primary", { type: "button", "data-tip": "Onto the wall now, for what's left of the race", title: "Onto the wall now: your climb counts from the race's own start", onclick: () => send({ op: "ready", ready: true }) }, "✋ Climb now") : "",
      h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the party and go back to the lobby", onclick: () => send({ op: "leave" }) }, "Leave party"),
    ),
  );
  hud(true);
}
function drawRace() {
  el.screen.dataset.mode = "race";
  el.screen.replaceChildren(
    ...(coarse ? touchControls() : [h("div.cl-keys.gf-dim", {}, "W A S D climb · Space leap · let go to rest · drag to look")]),
    h("div.cl-tools", {}, h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the race", title: "Leave the race", "aria-label": "Leave the race", onclick: () => confirm("Leave the race? You can come back to your party with its code.") && send({ op: "leave" }) }, "✕")),
  );
  hud(true);
}
function drawOver() {
  const L = S.over, won = L.winner === S.seat;
  const left = Math.max(0, 14 - (performance.now() - S.overAt) / 1000);
  card(
    h("h1.gf-title", {}, won ? "🏆 You win!" : L.winner == null ? "🧗 Nobody got off the ground" : `🧗 ${L.rows.find((r) => r.id === L.winner)?.name ?? "Nobody"} wins`),
    h("ol.cl-results", {}, L.rows.map((r) => h(`li${r.id === S.seat ? ".me" : ""}`, {}, h("b", {}, `${r.place}. ${r.name}${r.npc ? " 🤖" : ""}${r.late ? " (came in late)" : ""}`), h("span", {}, r.done != null ? fmtMs(r.done * 1000) : `${Math.round(r.best)} m`)))),
    h("p.gf-dim", {}, S.again ? "You're in for the next race: it starts as soon as everyone taps Play again." : `Back to your party's room in ${Math.ceil(left)} s, for a rematch.`),
  );
}
// --- the HUD ---------------------------------------------------------------------------------------------------------------------------
let hudKey = "";
const dots = new Map(); // id → its dot on the rail
function hud(force = false) {
  const v = S.race;
  if (!v) return;
  const rows = order(v);
  if (v.phase === "race") leadCall(rows[0]);
  const key = JSON.stringify(rows.map((r) => [r.id, r.place, r.done, r.done == null ? Math.round(r.best) : 0, r.away ? 1 : 0, r.left ? 1 : 0]));
  if (!force && key === hudKey) return;
  hudKey = key;
  // (a phone on its side shows the leader and you, or who's right behind you: "near")
  const mine = rows.findIndex((r) => r.id === S.seat), near = Math.max(1, mine);
  S.place = mine + 1;
  el.board.replaceChildren(...rows.slice(0, 8).map((r, i) => h(`li${r.id === S.seat ? ".me" : ""}${i === near ? ".near" : ""}`, {}, h("span", {}, `${r.place}`), h("b", {}, `${r.name}`, r.npc ? h("i.bot", { "aria-label": "NPC" }, "\u00a0🤖") : "", `${r.away ? " ⏸" : ""}`), h("small", {}, r.left ? "out" : r.done != null ? fmtMs(r.done * 1000) : `${Math.round(r.best)} m`))));
  const track = el.rail.firstChild;
  for (const [id, d] of dots) if (!v.climbers.some((r) => r.id === id && !r.left)) d.remove(), dots.delete(id);
  for (const r of v.climbers) if (!r.left && !dots.has(r.id)) { const d = h(`span.cl-pin${r.id === S.seat ? ".me" : ""}`, { style: `--c:${kitColor(r.kit)}` }); dots.set(r.id, d), track.append(d); }
  if (!el.hud.contains(el.board)) el.hud.replaceChildren(el.top, el.board, el.rail, el.arms);
}
const set = (n, t) => n.textContent !== t && (n.textContent = t);
function hudClock() {
  const v = S.race;
  if (!v || el.hud.hidden || !wall) return;
  const mine = v.climbers.find((r) => r.id === S.seat), [a, b, c] = el.top.children, T = me?.c.done ?? Math.max(0, raceT), left = (v.endAt - v.goAt) / 1000 - raceT;
  set(a, mine ? `${S.place || mine.place}/${v.climbers.length}` : "🧗");
  const low = left < 20 && v.phase === "race" && me?.c.done == null;
  set(b, low ? `${Math.ceil(Math.max(0, left))} s left` : fmtMs(T * 1000).replace(/\.\d+$/, (d) => (me?.c.done != null ? d : d.slice(0, 2))));
  b.classList.toggle("low", low);
  set(c, me && !me.up ? `${Math.max(0, Math.round(me.c.f.y - FOOTING))} m` : `${wall.H} m`);
  // the rail: everyone's height on it, and where your best run was by now
  for (const r of v.climbers) {
    const d = dots.get(r.id);
    if (!d) continue;
    const y = r.done != null ? wall.H : r.id === S.seat ? me?.c.f.y ?? r.best : others.get(r.id)?.f.y ?? r.best;
    d.style.setProperty("--y", pin(y / wall.H, 0, 1).toFixed(3));
  }
  const mark = el.rail.firstChild.firstChild, by = me?.best && !me.up && raceT > 0 ? bestAt(me.best, raceT) : null;
  if (mark.hidden !== (by == null)) mark.hidden = by == null;
  if (by != null) mark.style.setProperty("--y", pin(by / wall.H, 0, 1).toFixed(3));
}
/** Nothing to hold overhead: the side the way up goes. */
const goRound = (f) => { const s = sideWay(wall, f.a, f.y); return s < 0 ? "◀ Nothing to hold here: go left" : s > 0 ? "Nothing to hold here: go right ▶" : "Nothing to hold here: go round it"; };
const HAND_TIPS = { hold: ["Close a hand on a hold", "then pull"], gap: ["Pull hard, let go", "catch the next"] };
/** Your arms, your flow, and a word when it would help. */
function hudArms(c, f, t) {
  if (el.arms.hidden) return;
  const [words, bars] = el.arms.children, [, grip, flow] = bars.children;
  grip.firstChild.style.transform = `scaleX(${pin(f.grip, 0, 1).toFixed(3)})`;
  flow.firstChild.style.transform = `scaleX(${pin(f.flow, 0, 1).toFixed(3)})`;
  mark(el.arms, "low", f.tired ? "2" : f.grip < 0.25 ? "1" : "0");
  const gap = f.phase === "on" && f.target && (f.target.gap || f.blocked > 0.1) && !f.tired;
  el.jump?.classList.toggle("lit", Boolean(gap));
  if (t < me.hintAt) return;
  me.hintAt = t + 0.25;
  const moving = Math.hypot(f.va, f.vy) > 0.3;
  if (inp.hands) {
    // (these words are on your wrist, with your arms; the first times you need one of the two you climb by, it stands before you too)
    const tip = raceT > 2.5 && raceT < 14 && f.y < 2 && !me.hands.held ? "hold" : gap ? "gap" : null;
    if (tip && tip !== me.tip && (me.tips[tip] = (me.tips[tip] ?? 0) + 1) <= 2) pop(...HAND_TIPS[tip]);
    me.tip = tip;
    return void set(words, raceT < 0 ? (me.hands.held ? "Pull on GO for a flying start" : "Close a hand on a hold") : f.tired ? "Arms spent: hold on with both hands" : f.phase === "hang" ? "The rope's got you: take a hold" : gap ? "Smooth rock: pull hard, let go, catch" : raceT < 14 && f.y < 2 && !moving ? "Close a hand on a hold and pull" : f.grip < 0.25 ? "Arms burning: rest on both hands" : "");
  }
  set(words, raceT < 0 ? (coarse && !SEE.on ? "Tap JUMP on GO for a flying start" : `Press ${keyed("Space")} on GO for a flying start`) : f.tired ? "Arms spent: let go and rest" : gap ? (coarse && !SEE.on ? "JUMP the smooth part" : `${keyed("Space")}: leap the smooth part`) : raceT < 14 && f.y < 2 && !moving ? (coarse || SEE.on ? "Push the stick up to climb" : "Hold W to climb") : f.grip < 0.25 && moving ? "Arms burning: rest a moment" : f.blocked > 0.4 ? goRound(f) : "");
}
let countWas = null;
function countdown(left, v) {
  const text = left > 3 || v.phase === "over" || (left <= 0 && raceT > 1.2) ? "" : left > 0 ? String(Math.ceil(left)) : "SEND IT!";
  hide(el.count, !text);
  if (text === countWas) return;
  countWas = text;
  el.count.textContent = text;
  if (text && !still()) Chip.play(left > 0 ? "clmBeep" : "clmGo");
}

// --- off we go -----------------------------------------------------------------------------------------------------------------------------
connect();
if (asked && parties()[asked]) S.code = asked; // (a reload: the hello rejoins it)
draw();
loadBoards();
showWall(savedWall());
requestAnimationFrame(frame);
// for playtests, on a test server only (testhooks.js): the page's state
expose("sendClimbing", {
  S, get me() { return me; }, get demo() { return demo; }, get world() { return world; }, get wall() { return wall; }, get raceT() { return raceT; }, get hz() { return hz; }, send, others, keys, inp, camera, cam, scene, renderer, engine: E, light, auto: false, tier: TIER, showWall,
  info: () => E.stats(),
});
