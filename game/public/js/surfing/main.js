// Send Surfing's page (UNIVERSE.md §4 "Send Surfing"): /surfing, surf heats by party code at ten spots (spots.js), played
// the way Send Racing, Send Skiing, Send Golf and the Colosseum are.
// - The lobby: Surf now (your own party with NPC surfers, in one tap), Join a friend's party (one code box: any case,
//   spaces; an invite's Join comes straight in), ↩ Rejoin a party you were in, or Start a party (the spot, how long,
//   how it's judged, the NPCs); your board; each spot's best waves. Someone's surfing the spot behind it all.
// - The party's room: its code, everyone's board and Ready, the host's choices; the heat starts when
//   everyone is ready, or (after a while) without the ones who aren't. Mid-heat, Ready puts you in the water at once.
// - The heat: the waves come from the heat's seed and clock (wave.js), so everyone has the same sea; you surf here
//   (rider.js), your place goes to the server ten times a second and each wave's moves as it ends, and the server scores
//   them (game/meta/surfing.mjs); everyone else as the server last saw them, on the same wave.
// - Controls: A/D (←/→) lean, W pump, S stall (in the air: flip), Space pop up and jump off the lip, Shift or E grab,
//   Q let the wave go; a pad (the stick, A jump, X or RB grab, B let it go); on a phone the left thumb is the stick,
//   wherever it lands, the right has JUMP and GRAB.
import { SEE, keyed } from "../vr/see.js";
import { VP } from "../vr/prefs.js";
import { hide, mark } from "../onpage.js";
import * as THREE from "three";
import { BOARD_KINDS, FORMATS, FORMAT_IDS, HEATS, LEVEL_NAMES, SPOTS, SPOT_IDS, cleanBoard, spotOf } from "./spots.js";
import { TRAIN, breakAt, createTrain, crestZ, surfaceAt, tubeEnd } from "./wave.js";
import { RIDE, createRider, frameOf } from "./rider.js";
import { SURFER_LEVELS, SURFER_LEVEL_IDS, createSurfer, surferInput } from "./npc.js";
import { MOVES, fmtTotal } from "./tricks.js";
import { createEngine } from "../meta/engine.js";
import { createCinema } from "../engine/cinema.js";
import { spotSteps, shoreOf } from "./scene.js";
import { raise } from "../engine/breath.js";
import { BOARD_COLOURS, BOARD_NAMES, createSurferModel } from "./surfer3d.js";
import { createSurfCam } from "./cam.js";
import { createSurfSound } from "./sound.js";
import { createReach } from "./reach.js";
import { Chip } from "../meta/sounds.js";
import { SURFING as WORD } from "../routes.js";
import { chosenLook } from "../meta/sendlings/chosen.js";
import { showResults } from "../results/sheet.js";
import { PARTY_LINE, createStakeBox } from "../party/stakes.js";
import { celebrate, warmCelebrate } from "../engine/celebrate.js";
import { callOut, endLineUp, firstTime, showLineUp } from "../engine/broadcast.js";
import { brief, lockOf, mountCard } from "../engine/lobbycard.js";
import { surfingSheet } from "../results/games.js";
import { SPANS } from "../results/rank.js";
import { elsewhereHref, goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { cupHere } from "../party/cuppass.js";
import { dropGame, holdCard, keepAlive, keepGame, keptGame, playing } from "../engine/rejoin.js";
import { Zen } from "../engine/zen.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";
import { expose, hookOf } from "../testhooks.js";
import { mulberry, pin as clamp, round2, wrapAngle } from "../helpers.js";

// the score (engine/zen.js): the heat's easy groove from the first press, a little more of it while you surf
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
const COLORS = ["#9ee81f", "#ffffff", "#36d1ff", "#ffb300", "#c6f000", "#ff7a3d", "#a78bff", "#5ce1e6"];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clockOf = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.ceil(Math.max(0, s)) % 60).padStart(2, "0")}`;

// --- saved: your board, the parties you're in (rejoin) --------------------------------------------------------------------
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
const PARTIES = "send.surfing.parties", BOARD = "send.surfing.board", SPOT = "send.surfing.spot";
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
let myBoard = cleanBoard(store.get(BOARD, null)), myLook = null;

// --- the renderer -----------------------------------------------------------------------------------------------------------
// (a browser that can't draw in 3D still gets the lobby, its party and the boards, and is told why the sea is missing)
const NO_3D = "This browser can't draw in 3D, so the sea stays blank. Turn on hardware acceleration in its settings, or open Send Surfing in another browser.";
let can3d = true;
const E = (() => {
  try {
    return createEngine(document.getElementById("surfing"), { quality: QUALITY });
  } catch {
    can3d = false;
    return { canvas: document.getElementById("surfing"), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(64, 1), tier: 1, pace: () => true, resize() {}, render() {}, until: (up) => up, aside: () => new Promise((r) => setTimeout(r, 30)), stats: () => ({}) };
  }
})();
const { canvas, renderer, scene, camera } = E, TIER = E.tier, light = can3d ? createCinema(E, { mood: "day", reach: 34 }) : null;
canvas.setAttribute("aria-label", "The surf");
(camera.fov = 64), (camera.near = 0.22), (camera.far = 7000);
const lens = () => ((camera.aspect = innerWidth / innerHeight), camera.updateProjectionMatrix());
addEventListener("resize", lens);
lens();
const snd = createSurfSound(), sc = createSurfCam(camera);

// --- the spot on screen -----------------------------------------------------------------------------------------------------
let world = null, spot = null, loading = null, turn = 0;
// (in short steps, so that the preview over it plays; nothing's drawn of it till it stands: engine/breath.js, meta/engine.js until())
const showSpot = async (id) => ((loading ?? spot?.id) === id ? undefined : E.until(bring(id)));
async function bring(id) {
  const mine = ++turn, go = () => mine === turn; // (another one may be asked for before it stands)
  loading = id;
  el.loading.hidden = false;
  el.loading.textContent = `Paddling out to ${spotOf(id).name}…`;
  await E.aside(); // (the overlay first)
  if (!go()) return;
  world?.dispose();
  world = null;
  spot = spotOf(id);
  const up = can3d ? await raise(spotSteps({ E, light, spot, reduced }), go) : null;
  if (!go()) return;
  world = up;
  loading = null;
  el.loading.hidden = true;
  if (S.heat && S.heat.spot !== id) return showSpot(S.heat.spot);
  if (S.heat) onHeatShown();
  else demoStart();
}

// --- the socket -------------------------------------------------------------------------------------------------------------
const S = { you: null, name: "Guest", guest: true, seat: null, code: null, room: null, heat: null, last: null, anyway: null, anywayAt: 0, connected: false, offset: 0, watching: false, over: null, overAt: 0 };
let net = null, surfNow = false; // (surfNow: "Surf now" was tapped: ready as soon as the party is made)
// Your place is kept till the heat is over (engine/rejoin.js, meta/keep.mjs): the socket comes back by itself and the hello
// takes the seat up again, after a reload too; while this page is cut off, or the heat waits for someone, the sea stands still.
const LIVE = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/`;
const reach = createReach({ url: `${LIVE}skiing${NET}`, say: (w) => el.lobbyErr && (el.lobbyErr.textContent = w || (can3d ? "" : NO_3D)) }); // (why it won't connect, said in the lobby without redrawing it: a code half typed stays)
function connect() {
  net = keepAlive({
    url: `${LIVE}surfing${NET}`,
    open: () => ((S.connected = true), reach.opened()),
    close() {
      S.connected = false;
      reach.closed();
      if (surfing()) holdCard("off");
      else if (S.room) toast("The connection dropped: reconnecting… your place is kept.");
    },
    message: onMsg,
  });
}
const send = (m) => net?.send(m);
/** You're in a heat that's on. */
const surfing = () => Boolean(S.heat && !S.over && S.seat != null && (S.heat.phase === "count" || S.heat.phase === "heat"));
/** Nothing moves: the heat waits (its clock too), or this page is cut off. */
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
      const kept = keptGame("surfing")?.code, code = S.code ?? (kept && (!asked || asked === kept) ? kept : null), saved = code ? parties()[code] : null;
      if (code && saved) send({ op: "join", code, seat: saved.seat, token: saved.token, back: true, board: myBoard });
      else if (!code && asked && invitedTo(asked)) (S.code = asked), send({ op: "join", code: asked, board: myBoard }); // (an invite's Join: straight in)
      draw();
      return;
    }
    case "seat":
      S.code = m.code;
      S.seat = m.seat;
      keepSeat(m.code, m.seat, m.token);
      keepGame({ game: "surfing", code: m.code, seat: m.seat, token: m.token });
      if (asked && location.search) history.replaceState(null, "", `/${WORD}`);
      return;
    case "gone": {
      // the seat isn't there any more: the heat was over, or called off, while this page was away
      const was = surfing();
      dropSeat(m.code);
      dropGame("surfing", m.code);
      onMsg({ op: "room", room: null });
      return was ? toast("That heat is over: it ended while you were away.") : undefined;
    }
    case "room": {
      if (!m.room) dropGame("surfing"), holdCard(null);
      S.room = m.room;
      S.watching = Boolean(m.watching);
      S.anyway = m.anyway ?? null;
      S.anywayAt = performance.now();
      if (!m.room) {
        if (S.code) dropSeat(S.code);
        Object.assign(S, { code: null, seat: null, heat: null, over: null });
        stk.reset();
        endSurf();
        clearOthers();
        if (world && !demo) demoStart();
      } else {
        S.code = m.room.code;
        showSpot(S.heat?.spot ?? m.room.spot);
        const on = m.room.phase === "count" || m.room.phase === "heat";
        holdCard(on ? m.room.hold ?? null : null);
        if (m.room.phase === "room" && (S.heat || !demo)) (S.heat = null), endSurf(), clearOthers(), world && spot?.id === m.room.spot && demoStart();
        // Surf now: your own party with the NPC surfers, ready at once (the count starts; friends can still join it)
        if (surfNow && m.room.phase === "room" && m.room.host === S.seat) send({ op: "ready", ready: true });
        surfNow = false;
        for (const x of m.room.members) if (x.sendling) others.get(x.id)?.dress?.(x.sendling);
      }
      draw();
      return;
    }
    case "heat":
      return onHeat(m.heat);
    case "st":
      syncClock(m.t);
      for (const r of m.rows) seen(r, m.t);
      return;
    case "wave": {
      const mine = m.id === S.seat;
      if (!mine) return m.score >= 6.5 ? void callOut(`${m.name}: ${m.score.toFixed(2)}${m.best ? ` · ${m.best}` : ""}`) : undefined;
      Chip.play("srfBank");
      pop(`${m.score.toFixed(2)}`, m.top ? "your best wave" : "on the board", m.score >= 7 ? "big" : "");
      if (m.score >= 8) celebrate({ kind: "record", tier: "small", title: m.score >= 9 ? "Near perfect!" : "What a wave!", sub: `${m.score.toFixed(2)} out of 10` });
      return;
    }
    case "horn":
      Chip.play("srfHorn");
      if (surfing()) pop("Last wave!", me?.rd.state.phase === "ride" || me?.rd.state.phase === "air" ? "finish it" : "");
      return;
    case "over":
      holdCard(null);
      S.over = m.last;
      S.overAt = performance.now();
      endSurf();
      draw();
      // the results screen (results/sheet.js): the order, each total and the waves behind it, the XP each got
      S.results = showResults({
        ...surfingSheet(m.last, { you: S.seat, members: S.room?.members ?? [], spotName: spotOf(m.last.spot).name }),
        stakes: m.last.stakes ?? null,
        // the spot's best waves beside it (results/sheet.js), as the server has them with this heat's on
        board: {
          title: `🏆 Best waves · ${spotOf(m.last.spot).name}`,
          empty: "No waves on the board yet: Send IDs who surf go on it.",
          rows: fetch(`/api/rh/meta/surfing${NET}${NET ? "&" : "?"}span=all`, { credentials: "same-origin" })
            .then((r) => r.json())
            .then((b) => ((b.spots ?? []).find((c) => c.id === m.last.spot)?.board ?? []).map((r) => ({ name: r.name, value: r.score.toFixed(2), you: !S.guest && r.name === S.name }))),
        },
        // (Play again is one tap: the next heat starts when everyone has tapped it; whoever did is ready when the room is back: meta/surfing.mjs)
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

// --- the heat -----------------------------------------------------------------------------------------------------------
let me = null; // your surfer: { rd (rider.js), model, ride (its number), sentAt, was }
let train = null, heatT = 0, heatN = 0, heatSeed = 0; // the heat's waves, and its clock here (s from the horn that starts it)
const others = new Map(); // id → { model, buf: [[t, …row]], at, label }
chosenLook().then((l) => ((myLook = l), l && me?.dress?.(l))).catch(() => {});

function modelFor(id, info, look) {
  const o = { model: createSurferModel({ look, colors: info?.colors ?? null, board: info?.board ?? null }), lookKey: JSON.stringify(look ?? null) };
  scene.add(o.model.root);
  // (a Sendling heard of late: made again in it)
  o.dress = (l) => {
    if (JSON.stringify(l) === o.lookKey) return;
    o.lookKey = JSON.stringify(l);
    const was = o.model;
    o.model = createSurferModel({ look: l, colors: null, board: info?.board ?? null });
    scene.add(o.model.root);
    if (o.label) o.model.root.add(o.label);
    was.dispose();
  };
  return o;
}
function clearOthers() {
  for (const [id, o] of others) o.model.dispose(), world?.dropWake(id);
  others.clear();
}
function onHeat(v) {
  if (!v) return;
  if (!still()) syncClock(v.now);
  const was = S.heat;
  S.heat = v;
  if (v.n !== heatN || v.seed !== heatSeed) {
    heatN = v.n;
    heatSeed = v.seed;
    warmCelebrate(); // (Sendy's cut scenes load now, not at the horn)
    S.again = false;
    S.over = null;
    S.results?.close?.();
    endSurf();
    clearOthers();
    demoStop();
    train = createTrain(spotOf(v.spot), v.seed);
    heatT = (serverNow() - v.goAt) / 1000;
  }
  showSpot(v.spot);
  const mine = v.surfers.find((r) => r.id === S.seat && !r.left);
  if (mine && !me && !S.over && v.phase !== "over") startSurf(mine);
  if (!mine && me) endSurf();
  // someone who's gone (or given their place up) leaves the water
  for (const [id, o] of others) if (!v.surfers.some((r) => r.id === id && !r.left)) o.model.dispose(), world?.dropWake(id), others.delete(id);
  if (was?.n === v.n && v.phase === "heat") leadCall(was, v);
  if (!was || was.phase !== v.phase) draw(), Zen.setIntensity(v.phase === "heat" ? 1 : v.phase === "count" ? 0.7 : 0.3);
  else hud(true);
  if (mine && v.phase === "count" && was?.phase !== "count") lineUp(v);
  if (v.phase !== "count") endLineUp();
}
const onHeatShown = () => {
  demoStop();
  if (!train && S.heat) train = createTrain(spot, S.heat.seed);
};
let callAt = 0;
/** The commentator (engine/broadcast.js): you take the lead, or lose it. */
function leadCall(was, v) {
  const a = was.surfers[0], b = v.surfers[0];
  if (!b?.total || a?.id === b.id || performance.now() - callAt < 4000) return;
  callAt = performance.now();
  if (b.id === S.seat) callOut("You take the lead!", { tone: "good" });
  else if (a?.id === S.seat) callOut(`${b.name} takes the lead`, { tone: "bad" });
}
/** In VR, where your body rides it (vr/body.js). */
const bodied = () => Boolean(SEE.on) && VP.arms === "on" && VP.view === "eyes" && VP.lean !== "off";
/** Who's in the water, as the count runs (engine/broadcast.js: any key or tap skips it), and the controls the first time. */
function lineUp(v) {
  const s = spotOf(v.spot), F = FORMATS[v.format] ?? FORMATS.heat;
  showLineUp({ emoji: s.emoji, title: s.name, sub: `${F.name} · ${v.secs / 60} minutes · ${v.surfers.length} in the water`, sides: [{ name: "In the water", color: "#c6f000", wrap: true, players: v.surfers.slice(0, 8).map((r) => ({ name: r.name, you: r.id === S.seat, human: !r.npc })), more: 0 }] }, { ms: 3000 });
  if (bodied()) return void firstTime("surfing.own", {
    named: true, title: "🏄 Surf with your body",
    rows: [["Spring up", "Out of a crouch as the wave lifts you, and again off the lip"], ["Lean", "Turn the board"], ["Bob", "Up and down: pump for speed"], ["Lean back", "Slow down for the tube"], ["A low hand", "In the air, squeeze it down by your feet: a grab"]],
    note: `${F.blurb} Drop down, turn hard at the bottom, and take the speed up to the lip.`,
  });
  firstTime(coarse && !SEE.on ? "surfing.touch" : "surfing.keys", {
    title: "🏄 How to surf",
    rows: coarse && !SEE.on
      ? [["Left thumb", "Lean the board. Up pumps for speed, down slows you for the tube"], ["JUMP", "Pop up as the wave lifts you, and fly off the lip"], ["GRAB", "Hold it in the air, or drag a hand in the tube"]]
      : [["A D", "Lean the board into a turn"], ["W", "Pump for speed"], ["S", "Slow down for the tube (in the air: flip)"], ["Space", "Pop up, and jump off the lip"], ["Shift", "Grab in the air"], ["Q", "Let this wave go"]],
    note: `${F.blurb} Drop down, turn hard at the bottom, and take the speed up to the lip.`,
  });
}
function startSurf(r) {
  const s = spotOf(S.heat.spot);
  me = modelFor(r.id, { board: r.board }, myLook ?? S.room?.members?.find((m) => m.id === r.id)?.sendling ?? null);
  Object.assign(me, { rd: createRider({ train, dir: s.dir, g: s.g, slot: r.slot }), ride: r.rides ?? 0, sentAt: 0, was: "wait", done: false, auto: null });
  sc.reset();
  draw();
}
function endSurf() {
  el.ring.hidden = true;
  snd.stop();
  if (!me) return;
  world?.dropWake("me");
  me.model.dispose();
  me = null;
}
function seen(r, t) {
  const [id] = r;
  if (id === S.seat) return;
  let o = others.get(id);
  if (!o) {
    const info = S.heat?.surfers.find((x) => x.id === id);
    if (!info || !world) return;
    o = modelFor(id, info, S.room?.members?.find((m) => m.id === id)?.sendling ?? null);
    o.buf = [];
    o.label = nameTag(info.name, info.npc ? "#ffb340" : COLORS[Math.abs(id) % COLORS.length]);
    o.model.root.add(o.label);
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
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthWrite: false, transparent: true }));
  s.position.y = 2.45;
  s.scale.set(2.2, 0.55, 1);
  return s;
}
const PH = ["wait", "paddle", "ride", "air", "wipe"];
const F = {}, P = {}, W = {};
/**
 * Another surfer now, from the rows either side of (server time − 150 ms): a state like rider.js's. On the water they're put
 * back onto the wave as it is this moment (their place along it and up the wall is what counts), so nobody floats.
 */
function sample(o, at) {
  const b = o.buf, q = (o.at ??= { phase: "wait" });
  if (!b.length) return null;
  let i = b.length - 1;
  while (i > 0 && b[i - 1][0] > at) i--;
  const c = b[i], a = b[Math.max(0, i - 1)], k = a === c ? 1 : clamp((at - a[0]) / Math.max(1, c[0] - a[0]), 0, 1.6), same = a[1] === c[1] && a[2] === c[2];
  const L = (n) => (same ? a[n] + (c[n] - a[n]) * k : c[n]);
  q.phase = PH[c[1]] ?? "wait";
  q.j = c[2];
  Object.assign(q, { X: L(3), y: L(4), z: L(5), v: L(6), psi: same ? a[7] + wrapAngle(c[7] - a[7]) * k : c[7], lean: L(8), V: L(9), crouch: L(10), spin: L(11), flip: L(12), grab: c[13] > 0, tube: c[14], score: c[15] });
  if (at - c[0] > 2500) q.phase = "wait"; // (nothing heard: gone from the water)
  if (q.phase === "wait" || q.j < 0 || !train) return q;
  const w = train.wave(q.j), age = heatT - w.at;
  q.X += (w.peel ?? 7) * 0.15 + (o.off ?? 0);
  if (q.phase === "ride" || q.phase === "paddle") {
    surfaceAt(w, age, q.X, clamp(q.v, 0, 13), W);
    q.y = W.y;
    q.z = W.z;
    q.H = W.H;
    q.h = W.y / Math.max(0.3, W.H);
  }
  return q;
}
/**
 * The others as they're drawn, eased clear of you and of each other: their places come a moment late, so two whose ways
 * have just parted on the server would still stand in one another here.
 */
function apart(dt) {
  for (const o of others.values()) {
    const a = o.at;
    let want = 0;
    if (a?.phase === "ride")
      for (const b of [me?.rd.state, ...[...others.values()].map((x) => x.at)]) {
        if (!b || b === a || b.phase !== "ride" || b.j !== a.j) continue;
        const dX = a.X - b.X, up = Math.hypot(a.y - b.y, a.z - b.z), room = Math.sqrt(Math.max(0, RIDE.body ** 2 - up * up)) - Math.abs(dX);
        if (room > 0) want += (dX || 0.01 * (o.model.root.id - (me?.model.root.id ?? 0))) > 0 ? room * (b === me?.rd.state ? 1 : 0.6) : -room * (b === me?.rd.state ? 1 : 0.6);
      }
    o.off = clamp((o.off ?? 0) * (1 - Math.min(1, dt * (want ? 0 : 1.4))) + want * Math.min(1, dt * 14), -1.6, 1.6);
  }
}
/** One surfer drawn on wave w at its age: the body and the board, the spray off the rail, the wake. */
function drawSurfer(key, model, s, dt, t, mine) {
  const on = s.phase !== "wait" && s.j >= 0 && train;
  if (!on) return void (model.pose({ phase: "wait" }, dt, t, reduced), world.wake(key, s, null, 0, dt, false));
  const w = train.wave(s.j), a = heatT - w.at, dir = spot.dir, zc = crestZ(w, a);
  frameOf(train, s, heatT, F);
  model.pose({ x: dir * s.X, y: s.y, z: zc + s.z, phase: s.phase, dir, psi: s.psi, ty: F.ty, tz: F.tz, lean: s.lean, crouch: s.crouch, V: s.V, spin: s.spin, flip: s.flip, grab: mine ? s.phase === "air" && inp.grab : s.grab, tube: s.tube }, dt, t, reduced);
  const near = mine || Math.hypot(dir * s.X - camera.position.x, zc + s.z - camera.position.z) < 60;
  if (near && s.phase === "ride") world.rail(key, Object.assign(P, { X: s.X, y: s.y, z: s.z, psi: s.psi, lean: s.lean, V: s.V, h: s.h ?? 0.5, ty: F.ty, tz: F.tz }), w, a, dt);
  // a hand along the wall in the tube cuts its own line in it
  if (near && s.phase === "ride" && s.tube > 0.15 && s.V > 3) {
    const h = model.hand?.();
    if (h) world.spray.burst(s.V * dt * 5, h.x, h.y, h.z, -dir * s.V * 0.25, 0.7, w.c * 0.8, { spread: 0.7, size: 0.04, life: 0.35, a: 0.7, box: 0.12 });
  }
  if (mine || (near && TIER >= 2)) world.wake(key, s, w, a, dt, s.phase === "ride" && !s.float);
}

// --- input --------------------------------------------------------------------------------------------------------------
const keys = new Set(), inp = { steer: 0, push: 0, jump: false, grab: false, skip: false };
const KEYS = new Set(["KeyA", "KeyD", "KeyW", "KeyS", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "ShiftLeft", "ShiftRight", "KeyE", "KeyQ"]);
addEventListener("keydown", (e) => {
  if (e.target?.tagName === "INPUT" || e.target?.tagName === "SELECT" || !me || !KEYS.has(e.code)) return;
  e.preventDefault();
  keys.add(e.code);
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => (keys.clear(), touch.clear(), stickEnd()));
const touch = new Set(), stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
let steerK = 0;
/** What you press this frame, into rider.js's input. */
function readInput(dt) {
  const pad = navigator.getGamepads?.()?.find((p) => p), on = (...c) => c.some((k) => keys.has(k));
  let x = (on("KeyD", "ArrowRight") ? 1 : 0) - (on("KeyA", "ArrowLeft") ? 1 : 0), y = (on("KeyW", "ArrowUp") ? 1 : 0) - (on("KeyS", "ArrowDown") ? 1 : 0);
  let jump = on("Space") || touch.has("jump"), grab = on("ShiftLeft", "ShiftRight", "KeyE") || touch.has("grab"), skip = on("KeyQ") || touch.has("skip");
  // (a key is all or nothing: a tap of it is still only a touch of rail)
  steerK += (x - steerK) * Math.min(1, dt * (x ? 9 : 14));
  x = Math.abs(steerK) < 0.02 ? 0 : steerK;
  if (stick.id !== null) (x += stick.x), (y += stick.y);
  if (pad) {
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84), b = (i) => Boolean(pad.buttons[i]?.pressed);
    x += dz(pad.axes[0] ?? 0) + (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
    y += -dz(pad.axes[1] ?? 0) + (b(12) ? 1 : 0) - (b(13) ? 1 : 0) + (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
    jump ||= b(0);
    grab ||= b(2) || b(5);
    skip ||= b(1);
  }
  const B = SEE.body, r = me?.rd.state;
  if (B && r) {
    // (in VR, vr/body.js: up out of a crouch stands you up, and throws you off the lip; you lean to carve, bob to pump, lean back to stall)
    x += B.steer;
    if (r.phase === "ride") y += B.fore < -0.3 ? B.fore : B.bob;
    jump ||= B.risen();
    grab ||= B.reach !== 0;
  }
  inp.steer = clamp(x, -1, 1);
  inp.push = clamp(y, -1, 1);
  Object.assign(inp, { jump, grab, skip });
  return inp;
}
// the stick: it stands where your thumb lands
const STICK_R = 46;
function stickMove(e) {
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
  const d = Math.hypot(dx, dy);
  // (past its rim it comes along with your thumb, so turning back is never a long way)
  if (d > STICK_R * 1.35) (stick.ox += dx * (1 - (STICK_R * 1.35) / d)), (stick.oy += dy * (1 - (STICK_R * 1.35) / d)), (dx = e.clientX - stick.ox), (dy = e.clientY - stick.oy);
  stick.x = clamp(dx / STICK_R, -1, 1);
  const y = clamp(-dy / STICK_R, -1, 1);
  stick.y = Math.abs(y) < 0.45 ? 0 : (y - Math.sign(y) * 0.45) / 0.55; // (up and down take a clear push: a carve isn't a stall)
  if (el.stick) {
    el.stick.style.left = `${stick.ox - el.pad.getBoundingClientRect().left}px`;
    el.stick.style.top = `${stick.oy - el.pad.getBoundingClientRect().top}px`;
    el.stick.firstChild.style.transform = `translate(${clamp(dx, -STICK_R, STICK_R)}px, ${clamp(dy, -STICK_R, STICK_R)}px)`;
  }
}
function stickEnd() {
  Object.assign(stick, { x: 0, y: 0, id: null });
  if (el.stick) el.stick.classList.remove("on"), (el.stick.firstChild.style.transform = "");
}
function touchControls() {
  const knob = h("i"), st = (el.stick = h("div.sf-stick", { "aria-hidden": "true" }, knob, h("span", {}, "PUMP"), h("span", {}, "SLOW")));
  const pad = (el.pad = h("div.sf-stickpad", { role: "application", "aria-label": "Steer: slide your thumb left or right to lean, up to pump, down to slow" }, st));
  st.style.left = "104px";
  st.style.top = "calc(100% - 128px)";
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
  const btn = (name, label, tip) => {
    const b = h(`button.sf-btn.${name}`, { type: "button", "data-tip": tip, "aria-label": label }, label);
    const down = (e) => (e.preventDefault(), touch.add(name), b.classList.add("on")), up = (e) => (e.preventDefault(), touch.delete(name), b.classList.remove("on"));
    b.addEventListener("pointerdown", down);
    for (const n of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(n, up);
    return b;
  };
  return [pad, h("div.sf-btns", {}, btn("grab", "GRAB", "Hold to grab the board in the air"), (el.jump = btn("jump", "JUMP", "Pop up, and jump off the lip")))];
}

// --- someone surfing behind the lobby -----------------------------------------------------------------------------------
let demo = null;
function demoStart() {
  demoStop();
  if (!spot || S.heat) return;
  const seed = 4 + SPOT_IDS.indexOf(spot.id);
  train = createTrain(spot, seed);
  heatT = 0;
  demo = { ...modelFor("demo", { board: myBoard }, myLook), rd: createRider({ train, dir: spot.dir, g: spot.g }), n: createSurfer("hard", mulberry(seed)), was: "wait" };
  // (straight to the good part: the first wave already standing)
  for (let k = 0; k < 45 * 2; k++) (heatT += 1 / 30), demo.rd.step(1 / 30, heatT, surferInput(demo.n, demo.rd.state, spot.dir, 1 / 30));
  sc.reset();
}
function demoStop() {
  if (!demo) return;
  demo.model.dispose();
  world?.dropWake("demo");
  demo = null;
}

// --- the frame ----------------------------------------------------------------------------------------------------------------
let last = performance.now(), t0 = performance.now(), cutT = 0, lastCam = null;
const camAt = new THREE.Vector3(), camTo = new THREE.Vector3();
/** A short dip to dark as the view cuts to another wave. */
function cut() {
  if (reduced) return sc.reset();
  el.fade.classList.add("on");
  cutT = 0.13;
}
/** Your surfer (or the lobby's) moved on dt, in steps small enough for the lip. */
function stepRider(o, dt, input) {
  const n = Math.max(1, Math.ceil(dt / 0.021)), out = [];
  for (let i = 1; i <= n; i++) out.push(...o.rd.step(dt / n, heatT - dt + (dt * i) / n, input).map((e) => ({ ...e })));
  return out;
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return;
  const dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000;
  last = now;
  E.resize();
  if (!world || !spot || !train) return void E.render(dt);
  const v = S.heat, hold = v && still();
  // the heat's clock: the frame's own, pulled gently to the server's
  if (!hold) {
    heatT += dt;
    if (v) {
      const real = (serverNow() - v.goAt) / 1000, off = real - heatT;
      heatT = Math.abs(off) > 0.6 ? real : heatT + off * Math.min(1, dt * 2);
    }
  }
  const step = hold ? 0 : dt;
  let eye = null; // whose shoulder the camera is at: { s, w }
  if (me) {
    readInput(dt);
    const hook = hookOf("sendSurfing");
    if (hook?.auto) surferInput((me.auto ??= createSurfer(hook.auto === true ? "hard" : hook.auto, Math.random)), me.rd.state, spot.dir, dt, inp); // (playtests)
    const s = me.rd.state, up = s.phase === "ride" || s.phase === "air";
    let evs = [];
    if (step && heatT > 0 && !me.done) {
      if (heatT <= v.secs || up) evs = stepRider(me, step, inp);
      else (evs = me.rd.stop().map((e) => ({ ...e }))), (me.done = true);
      if (heatT > v.secs + 12.5 && !me.done) (evs = evs.concat(me.rd.stop().map((e) => ({ ...e })))), (me.done = true);
    }
    for (const e of evs) onRide(e, s);
    if (step && up) jostle(me, step);
    // tell the server: ten times a second, and as you leave your feet or land
    if (heatT > 0 && !hold && (now - me.sentAt > 100 || s.phase !== me.was) && !net?.backed && !(me.done && me.was === s.phase)) {
      me.sentAt = now;
      send({ op: "mv", n: me.ride, p: [PH.indexOf(s.phase), s.j, s.X, s.y, s.z, s.v, s.psi, s.lean, s.V, s.crouch, s.spin, s.flip, s.phase === "air" && inp.grab ? 1 : 0, s.tube, s.score].map((x) => round2(Number.isFinite(x) ? x : 0)) });
    }
    for (const e of evs) if (e.type === "bank") send({ op: "wave", n: me.ride, list: e.list });
    me.was = s.phase;
    drawSurfer("me", me.model, s, dt, t, true);
    if (s.j >= 0 && s.phase !== "wait" && !me.done) eye = { s, key: `me${s.j}` };
    else if (!me.done && s.j >= 0) eye = { s, key: `me${s.j}`, still: true }; // (between waves the view holds)
    ringOf(s);
    const near = s.j >= 0 && up ? clamp(1.15 - Math.abs(s.q - 3) / (18 * (s.wave?.len ?? 1)), 0, 1) : 0.15;
    snd.ride({ speed: up ? s.V : 0, rail: Math.abs(s.lean), roar: near, tube: s.tube > 0.2, air: s.phase === "air" });
    hudWave(s);
  } else if (demo && !v) {
    for (const e of stepRider(demo, dt, surferInput(demo.n, demo.rd.state, spot.dir, dt))) if (e.type === "land" || e.type === "wipe") splash(demo.rd.state, 0.7);
    const s = demo.rd.state;
    drawSurfer("demo", demo.model, s, dt, t, true);
    if (s.j >= 0 && s.phase !== "wait") eye = { s, key: `demo${s.j}` };
  }
  const view = serverNow() - 150;
  let lead = null;
  for (const [id, o] of others) {
    const s = sample(o, view);
    if (!s) continue;
    drawSurfer(id, o.model, s, step, t);
    // (never a face full of someone else: whoever's right at the camera isn't drawn)
    const d = camera.position.distanceTo(o.model.root.position);
    if (d < 4.2 && (me || demo)) o.model.root.visible = false;
    o.label.visible = d > 5 && d < 90;
    if (s.phase !== "wait" && (!lead || rankOf(id) < rankOf(lead.id))) lead = { id, s };
  }
  apart(step);
  if (!eye && v && lead && (!me || me.done)) eye = { s: lead.s, key: `${lead.id}/${lead.s.j}` };
  cameraStep(dt, t, eye, v);
  // who's on the water: their shade and their reflections on it, the nearest first
  wet.length = 0;
  for (const o of [me, me ? null : demo, ...others.values()]) if (o?.model?.root.visible) { const b = o.model.body(); (b.d = camera.position.distanceToSquared(b.at)), wet.push(b); }
  world.bodies(wet.sort((a, b) => a.d - b.d));
  world.update(step, train, heatT, t, camera, canvas.height);
  light.update(dt, wet[0]?.at ?? focus.copy(camera.position).setY(0));
  scene.backgroundRotation.y = 0; // (the sea's glitter lies under the sun as it's painted: this sky keeps still)
  if (v) countdown(-heatT, v);
  if (v && now - hudAt > 200) (hudAt = now), hudClock();
  E.render(dt);
}
const wet = [], focus = new THREE.Vector3();
let hudAt = 0;
const rankOf = (id) => S.heat?.surfers.find((r) => r.id === id)?.place ?? 99;
function cameraStep(dt, t, eye, v) {
  if (cutT > 0) {
    cutT -= dt;
    if (cutT > 0) return; // (going dark: the view holds)
    sc.reset();
    lastCam = eye?.key ?? null;
    el.fade.classList.remove("on");
  }
  if (eye && eye.key !== lastCam) {
    if (lastCam !== null && lastCam !== "sea") return cut();
    lastCam = eye.key;
    sc.reset();
  }
  if (eye) {
    const w = train.wave(eye.s.j), a = heatT - w.at;
    if (!eye.still) sc.update(dt, t, { r: eye.s, w, a, zc: crestZ(w, a), dir: spot.dir, aspect: camera.aspect, reduced });
    return;
  }
  // nobody up: the spot itself, seen from out in the line-up, drifting along it
  if (lastCam !== "sea") lastCam = "sea";
  const { z0 } = shoreOf(spot), k = reduced ? 0 : Math.sin(t * 0.09), x = spot.dir * (18 + 34 * k);
  const w = train.wave(Math.max(0, Math.floor(Math.max(0, heatT) / TRAIN.gap))), x0 = spot.dir * breakAt(w, Math.max(0, heatT - w.at)) * (v ? 0 : 1);
  camAt.set(x0 + x - spot.dir * 26, 7.5 + 1.2 * Math.sin(t * 0.21), -26);
  camTo.set(x0 + spot.dir * 40, 5, z0 * 0.8);
  camera.position.copy(camAt);
  camera.up.set(0, 1, 0);
  camera.lookAt(camTo);
  const fov = camera.aspect < 0.8 ? 74 : 60;
  if (Math.abs(camera.fov - fov) > 0.1) (camera.fov = fov), camera.updateProjectionMatrix();
}
// in VR (vr/see.js): your surfer's eyes (low while you paddle), looking down the line the way you ride
const eyesAt = { h: 0.7, yaw: null };
SEE.page = {
  me() {
    const s = me?.rd.state, o = me?.model.root;
    if (!o?.visible || !["paddle", "ride", "air"].includes(s.phase)) return void (eyesAt.yaw = null);
    const up = s.phase !== "paddle", way = Math.cos(s.psi) >= 0 ? spot.dir : -spot.dir, want = -way * (up ? 1.15 : 0.35);
    eyesAt.h += ((up ? 1.32 - 0.35 * (s.crouch ?? 0) : 0.62) - eyesAt.h) * 0.08;
    eyesAt.yaw = eyesAt.yaw == null ? want : eyesAt.yaw + (want - eyesAt.yaw) * 0.03;
    return { x: o.position.x, y: o.position.y + eyesAt.h, z: o.position.z, yaw: eyesAt.yaw, goes: true, hide: me.model.av.root };
  },
};
/** Another surfer's board and shoulder against yours: both are pushed off, both feel it. */
const crowd = [];
function jostle(o, dt) {
  crowd.length = 0;
  for (const x of others.values()) if (x.at?.phase === "ride") crowd.push(x.at);
  if (!crowd.length) return;
  for (const b of o.rd.bump(crowd, dt, heatT)) {
    if ((o.bumpAt ?? -9) > heatT - 0.35) continue;
    o.bumpAt = heatT;
    const side = -b.side * spot.dir; // (which side of you they're on, along the shore)
    o.model.weight.knock(side, b.k);
    for (const x of others.values()) if (x.at === b.o) x.model.weight.knock(-side, b.k);
    splash(o.rd.state, 0.25 + 0.4 * b.k);
    Chip.play("srfMove");
    if (!reduced) sc.shake(0.08 + 0.2 * b.k);
  }
}
/** Water thrown up where a surfer comes down. */
function splash(s, k = 1) {
  if (s.j < 0) return;
  const w = train.wave(s.j), zc = crestZ(w, heatT - w.at);
  world.spray.burst(90 * k * (TIER >= 2 ? 1.6 : 1), spot.dir * s.X, s.y + 0.15, zc + s.z, 0, 2.6, w.c, { spread: 5.5, size: 0.1, life: 0.9, a: 0.8, mist: 0.25, box: 1 });
}
/** Something happened on your wave: its sound, its words, the camera's nudge. */
function onRide(e, s) {
  switch (e.type) {
    case "wave":
      if (e.bomb) pop("Here's a bomb!", `${e.H.toFixed(1)} m`, "big");
      break;
    case "pop":
      me.ride++;
      Chip.play("srfPop");
      break;
    case "move": {
      const M = MOVES[e.id], big = M.pts * (0.6 + 0.8 * e.q) > 2.6 || (e.id === "tube" && e.secs > 2.5);
      if (e.id !== "bottom" || e.q > 0.55) pop(e.id === "tube" ? `Tube ${e.secs.toFixed(1)} s` : e.name, e.plus > 0 ? `+${e.plus.toFixed(2)}` : "", big ? "big" : "");
      if (e.id === "smack" || e.id === "snap") Chip.play("srfSmack"), sc.shake(0.25), lipSpray(s);
      else Chip.play(big ? "srfBig" : e.id === "bottom" || e.id === "carve" ? "srfMove" : "srfMove");
      break;
    }
    case "drive":
      if (e.k > 0.5) sc.shake(0.08);
      break;
    case "launch":
      lipSpray(s);
      break;
    case "land":
      Chip.play("srfSmack");
      sc.shake(Math.min(0.6, e.hit * 0.07));
      splash(s, 0.8);
      break;
    case "spat":
      Chip.play("srfSpit");
      spit(s);
      break;
    case "wipe":
      Chip.play("srfSplash");
      sc.shake(0.8);
      splash(s, 2);
      pop("Wipeout!", e.why, "bad");
      break;
    case "done":
      if (e.why !== "Kicked out") pop(e.why, "", "");
      break;
  }
}
/** The fan thrown off the top of the wave by a hit on its lip. */
function lipSpray(s) {
  const w = train.wave(s.j), zc = crestZ(w, heatT - w.at);
  world.spray.burst(TIER >= 2 ? 170 : 80, spot.dir * s.X, s.y + 0.2, zc + s.z - 0.2, spot.dir * s.V * 0.35, 4.6, w.c - 3.5, { spread: 4.2, size: 0.09, life: 1.1, a: 0.85, mist: 0.2, box: 1.1 });
}
/** The tube's breath out of its end as it spits you. */
function spit(s) {
  const w = train.wave(s.j), zc = crestZ(w, heatT - w.at);
  world.spray.burst(TIER >= 2 ? 260 : 110, spot.dir * (s.X - 2.5), s.y + 0.6, zc + s.z + 0.4, spot.dir * (s.V + 5), 0.8, w.c + 1, { spread: 3.4, size: 0.16, life: 1, a: 0.5, mist: 0.6, box: 1.6 });
}

// --- the screens ----------------------------------------------------------------------------------------------------------------
const root = document.getElementById("ui");
const el = {
  hud: h("div.sf-hud", { hidden: "" }),
  board: h("ol.sf-standings", { "aria-label": "Standings" }),
  top: h("div.sf-top.gf-panel", {}, h("div.sf-place"), h("div.sf-total"), h("div.sf-clock")),
  wave: h("div.sf-wave", { "data-hot": "0" }, h("div.sf-tube", { hidden: "" }), h("b"), h("span")),
  count: h("div.sf-count", { "aria-live": "assertive", hidden: "" }),
  toast: h("div.gf-toast.gf-panel.sf-toast", { hidden: "", "aria-live": "polite" }),
  loading: h("div.sf-loading.gf-panel", { hidden: "" }),
  screen: h("div.sf-screen"),
  pops: h("div.sf-pops", { "aria-live": "polite" }),
  ring: h("div.sf-ring", { hidden: "" }, h("i"), h("b")),
  fade: h("div.sf-fade", { "aria-hidden": "true" }),
};
root.append(el.fade, el.screen, el.hud, el.ring, el.pops, el.count, el.toast, el.loading);
let toastT = 0;
function toast(text, ms = 2600) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.toast.hidden = true), ms);
}
/** A move landed: its name and what it added, big over the wave for a moment. */
function pop(text, plus = "", cls = "") {
  const p = h(`div.sf-pop${cls ? `.${cls}` : ""}`, {}, text, plus ? h("i", {}, plus) : "");
  el.pops.prepend(p);
  while (el.pops.children.length > 3) el.pops.lastChild.remove();
  setTimeout(() => p.remove(), 1500);
}
/** The pop-up's ring: it closes on the moment to stand. */
function ringOf(s) {
  const on = s.phase === "paddle" && !me.done;
  if (el.ring.hidden === on) el.ring.hidden = !on;
  if (!on) return;
  const left = RIDE.popAt - s.T, k = clamp(1 + left * 1.5, 0.55, 2.6), now = Math.abs(left) < 0.24;
  el.ring.firstChild.style.setProperty("--k", k.toFixed(3));
  el.ring.classList.toggle("now", now);
  const text = now ? "NOW!" : left > 0 ? (coarse && !SEE.on ? "JUMP" : bodied() ? "GET LOW" : keyed("Space").toUpperCase()) : "UP!";
  if (el.ring.lastChild.textContent !== text) el.ring.lastChild.textContent = text;
}
function card(...kids) {
  el.screen.dataset.mode = "card";
  el.screen.replaceChildren(h("div.gf-lobby.sf-lobby", {}, h("div.gf-lobby-card.gf-panel", {}, ...kids)));
}
/** The lobby or the ready room: a head, panes side by side (tabs on a phone) and a foot that stays in view (engine/lobbycard.js). */
function sheet(o) {
  el.screen.dataset.mode = "card";
  mountCard(el.screen, { ...o, wrap: "sf-lobby" });
}
// a card redrawn under a finger loses the tap (the button it went down on is gone): wait for it to lift
let pressing = false, drawLater = false;
addEventListener("pointerdown", () => (pressing = true), true);
const lifted = () => ((pressing = false), drawLater && ((drawLater = false), setTimeout(draw, 60))); // (after the click lands)
addEventListener("pointerup", lifted);
addEventListener("pointercancel", lifted);
function draw() {
  playing(surfing()); // (no refresh onto a new build in the middle of it: engine/update.js)
  if (pressing && el.screen.dataset.mode === "card") return void (drawLater = true);
  const R = S.room, up = me && S.heat && (S.heat.phase === "count" || S.heat.phase === "heat");
  el.hud.hidden = !(S.heat && R && R.phase !== "room");
  el.hud.classList.toggle("keys", Boolean(up && !coarse));
  el.wave.hidden = !up;
  if (S.over && S.room?.phase === "over") return drawOver();
  if (up) return el.screen.dataset.mode === "heat" ? hud(true) : drawHeat(); // (never under a finger: the stick held stays held)
  if (R && S.heat && R.phase !== "room") return drawWatch(R);
  if (R) return drawRoom(R);
  drawLobby();
}
const sel = (label, list, value, onchange, disabled = false) => {
  const s = h("select.sp-sel.sf-sel", { "aria-label": label, ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(e.target.value) });
  for (const [id, name] of list) s.append(h("option", { value: id, ...(String(id) === String(value) ? { selected: "" } : {}) }, name));
  return s;
};
const spotSel = (v, f, off) => sel("The spot", SPOTS.map((c) => [c.id, `${c.emoji} ${c.name}`]), v, f, off);
const secsSel = (v, f, off) => sel("How long the heat is", HEATS.map((n) => [n, `${n / 60} minutes`]), v, (x) => f(Number(x)), off);
const formatSel = (v, f, off) => sel("How it's judged", FORMAT_IDS.map((id) => [id, `${FORMATS[id].emoji} ${FORMATS[id].name}`]), v, f, off);
const npcSel = (n, level, onchange, off = false) => [
  sel("NPC surfers", [...Array(8).keys()].map((k) => [k, k ? `${k} NPC${k > 1 ? "s" : ""}` : "No NPCs"]), n, (x) => onchange(Number(x), level), off),
  sel("The NPCs' level", SURFER_LEVEL_IDS.map((id) => [id, SURFER_LEVELS[id].name]), level, (x) => onchange(n, x), off),
];
function boardPicker(onpick) {
  const set = (o) => {
    myBoard = cleanBoard({ ...myBoard, ...o });
    store.set(BOARD, myBoard);
    onpick?.(myBoard);
    if (demo) demoStart();
    draw();
  };
  return h(
    "div.gf-box",
    {},
    h("h2", {}, "🏄 Your board"),
    h("div.gf-row", {}, sel("Your board", BOARD_KINDS.map((k) => [k, BOARD_NAMES[k]]), myBoard.kind, (kind) => set({ kind })), sel("Which foot goes forward", [[1, "Left foot forward"], [-1, "Right foot forward"]], myBoard.stance, (x) => set({ stance: Number(x) }))),
    h("div.sf-colours", { role: "group", "aria-label": "Its colors" }, BOARD_COLOURS.map((c, i) => h("button.sf-colour", { type: "button", "data-tip": `Board colors ${i + 1}`, "aria-label": `Colors ${i + 1}`, "aria-pressed": String(myBoard.colour === i), style: `background:linear-gradient(135deg, ${c.deck} 50%, ${c.rail} 50%)`, onclick: () => set({ colour: i }) }))),
    h("p.gf-dim.gf-aside", {}, "Looks only: every board rides the same."),
  );
}
let boards = null, span = "all"; // (the board's span: today, this week or all time: results/rank.js SPANS)
const pick = { secs: 120, format: "heat", npcs: 3, level: "normal" }; // the lobby's picks: they outlive a redraw
async function loadBoards() {
  try {
    const r = await fetch(`/api/rh/meta/surfing${NET}${NET ? "&" : "?"}span=${span}`, { credentials: "same-origin" });
    if (r.ok) (boards = await r.json()), !S.room && draw();
  } catch {}
}
const savedSpot = () => {
  const id = store.get(SPOT, SPOT_IDS[0]);
  return SPOT_IDS.includes(id) ? id : SPOT_IDS[0];
};
const tile = (c, on, onclick) => h("button.sf-spot", { type: "button", "data-tip": `Surf ${c.name}`, role: "radio", "aria-checked": String(on), title: c.blurb, onclick }, h("span.sf-spot-emoji", { "aria-hidden": "true" }, c.emoji), h("b", {}, c.name), h("small", {}, `${LEVEL_NAMES[c.level]} · ${c.dir > 0 ? "left" : "right"}`));
function drawLobby() {
  el.hud.hidden = true;
  const err = (el.lobbyErr = h("p.gf-dim.gf-err", { "aria-live": "assertive" }, reach.why || (can3d ? "" : NO_3D)));
  const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", value: asked });
  const join = (c = norm(code.value)) => {
    if (c.length !== CODE_LEN) return (err.textContent = CODE_WORDS);
    if (!S.connected) return (err.textContent = reach.words);
    const saved = parties()[c];
    S.code = c;
    send({ op: "join", code: c, board: myBoard, ...(saved ? { seat: saved.seat, token: saved.token } : {}) });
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
  const at = spotOf(savedSpot());
  showSpot(at.id);
  const start = () => (S.connected ? send({ op: "new", spot: at.id, ...pick, board: myBoard }) : (err.textContent = reach.words));
  // one tap to the water: your own party with the NPC surfers (three if none were picked), ready at once
  const quick = () => (S.connected ? ((surfNow = true), send({ op: "new", spot: at.id, ...pick, npcs: pick.npcs || 3, board: myBoard })) : (err.textContent = reach.words));
  const saved = Object.entries(parties()).sort((a, b) => b[1].at - a[1].at)[0];
  const [npcA, npcB] = npcSel(pick.npcs, pick.level, (n, l) => ((pick.npcs = n), (pick.level = l)));
  const mine = (boards?.spots ?? []).find((c) => c.id === at.id), rows = mine?.board ?? [], heats = mine?.heats ?? [];
  sheet({
    id: "surfing.lobby",
    head: [h("h1.gf-title", {}, "🏄 Send Surfing"), h("p.gf-dim", {}, "Ten spots, the same waves for everyone, every ride scored out of 10. Surf with the NPCs now, or with your Frens by party code.")],
    panes: [
      {
        id: "surf",
        label: "🏄 Surf",
        kids: [
          asked ? h("div.gf-box.gf-invite", {}, h("h2", {}, `You're invited to party ${asked}`), h("button.gf-btn.primary", { type: "button", "data-tip": "Join the party you were invited to", title: `Join your Fren's party ${asked}`, onclick: () => join(asked) }, `👥 Join party ${asked}`)) : "",
          saved && saved[0] !== asked ? h("div.gf-box", {}, h("h2", {}, `↩ Party ${saved[0]}`), h("div.gf-row", {}, h("button.gf-btn", { type: "button", "data-tip": "Go back to the party you left", title: `Back into party ${saved[0]}, where you left off`, onclick: () => join(saved[0]) }, `↩ Rejoin party ${saved[0]}`))) : "",
          h("div.gf-box", {}, h("h2", {}, `${at.emoji} ${at.name}`), h("div.gf-row", {}, secsSel(pick.secs, (n) => (pick.secs = n)), formatSel(pick.format, (f) => ((pick.format = f), draw())), npcA, npcB), h("p.gf-dim", {}, FORMATS[pick.format].blurb)),
          h("div.gf-box.gf-partybox", {}, h("h2", {}, "👥 Surf with Frens"), h("div.gf-row", {}, code, h("button.gf-btn", { type: "button", "data-tip": "Join the party with this code", title: "Join the party with this code", onclick: () => join() }, "Join")), h("p.gf-dim.gf-more", {}, "Got a Fren's code? Type it and tap Join."), h("p.gf-dim", {}, PARTY_LINE)),
          err,
        ],
      },
      {
        id: "spot",
        label: "🗺️ Spot",
        kids: [
          h(
            "div.gf-box",
            {},
            h("h2", {}, "🗺️ The spot"),
            h("div.sf-spots", { role: "radiogroup", "aria-label": "The spot" }, SPOTS.map((c) => tile(c, c.id === at.id, () => (store.set(SPOT, c.id), showSpot(c.id), draw(), el.screen.querySelector('.sf-spot[aria-checked="true"]')?.focus())))),
            h("p.gf-dim.gf-more", {}, `${at.emoji} ${at.name}: ${at.blurb}`),
          ),
        ],
      },
      {
        id: "board",
        label: "🏆 Board",
        name: "Your board and the best waves",
        kids: [
          boardPicker(),
          h(
            "div.gf-box",
            {},
            h("h2", {}, `🏆 Best waves · ${at.name}`),
            h("div.gf-row", { role: "group", "aria-label": "Which board" }, SPANS.map((t) => h(`button.gf-btn.sm${span === t.id ? ".primary" : ""}`, { type: "button", "data-tip": `The best waves ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}`, "aria-pressed": String(span === t.id), onclick: () => ((span = t.id), loadBoards()) }, t.name))),
            rows.length ? h("ol.gf-board", {}, rows.map((r) => h("li", {}, `${r.name} · ${r.score.toFixed(2)}${r.best ? ` (${r.best})` : ""}`))) : h("p.gf-dim", {}, span === "all" ? "No waves yet: Send IDs who surf go on the board." : `No waves ${span === "today" ? "today" : "this week"} yet.`),
            heats.length ? h("p.gf-dim", {}, `Best heat: ${heats[0].name}, ${heats[0].total.toFixed(2)} out of 20.`) : "",
          ),
        ],
      },
    ],
    foot: [
      h("button.gf-btn.primary", { type: "button", "data-tip": "Surf with the NPC surfers now", title: "Into the water here now with NPC surfers (Frens can still join by the party's code)", onclick: quick }, "▶ Surf now"),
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
  const at = spotOf(R.spot), F0 = FORMATS[R.format] ?? FORMATS.heat;
  const waiting = R.members.filter((p) => !p.ready || p.away).map((p) => (p.id === S.seat ? "you" : p.name));
  const stake = { stake: R.stake, stakes: R.stakes, host, guest: S.guest, blocked: S.stakesBlocked, inn: Boolean(mine?.locked), lockers: R.members.filter((p) => p.locked).length, code: R.code };
  const left = S.anyway == null ? null : Math.max(0, S.anyway - (performance.now() - S.anywayAt));
  const [npcA, npcB] = npcSel(R.npcs, R.level, (n, l) => send({ op: "set", npcs: n, level: l }), !host);
  sheet({
    id: "surfing.room",
    head: [
      h("div.gf-row", {}, h("h1.gf-title", {}, "🏄 Your party"), h("span.gf-code-big", { "aria-label": `Party code ${R.code.split("").join(" ")}` }, R.code), h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", title: "Copy the code to send to your Frens", onclick: () => copyCode(R.code, (t) => (say.textContent = t)) }, "📋 Copy code"), inviteButton(R.code, { className: "gf-btn sm" }), lockOf({ locked: R.locked, host, onLock: (on) => send({ op: "lock", on }) })),
      h("p.gf-dim.gf-aside", {}, `Frens join with the code, up to ${R.max} surfers. The heat starts when everyone here is ready.`),
      say,
    ],
    panes: [
      {
        id: "surfers",
        label: "👥 Surfers",
        kids: [
          h("ul.gf-room", {}, R.members.map((p, i) => h("li", {}, h("span.sf-dot", { style: `background:${COLORS[i % COLORS.length]}` }), h("span.gf-room-name", {}, `${p.id === S.seat ? `${p.name} (you)` : p.name}${p.id === R.host ? " · host" : ""}`, h("small.sp-sendid", {}, ` ${BOARD_NAMES[p.board?.kind] ?? ""}${p.guest ? " · guest" : ""}`)), h(`span.gf-room-state${p.away ? ".away" : p.ready ? ".ok" : ""}`, {}, p.away ? "Reconnecting…" : p.ready ? "✓ Ready" : "Not ready yet")))),
          S.watching ? "" : stk.box(stake),
          R.npcs ? h("p.sp-npc", {}, `${R.npcs} NPC surfer${R.npcs > 1 ? "s" : ""} (${SURFER_LEVELS[R.level]?.name ?? R.level}) in the water too`) : "",
          R.last ? h("p.gf-dim", {}, `Last heat: ${R.last.rows.slice(0, 3).map((r) => `${r.place}. ${r.name} ${fmtTotal(R.last.format, r.total)}`).join(" · ")}`) : "",
        ],
      },
      {
        id: "setup",
        label: "⚙️ Heat",
        name: "The heat",
        kids: [
          h("div.gf-box", {}, h("h2", {}, `${at.emoji} ${at.name}`), h("p.gf-dim.gf-aside", {}, at.blurb), h("div.gf-row", {}, spotSel(R.spot, (v) => send({ op: "set", spot: v }), !host), secsSel(R.secs, (n) => send({ op: "set", secs: n }), !host), formatSel(R.format, (f) => send({ op: "set", format: f }), !host), npcA, npcB, host ? "" : h("span.gf-dim", {}, "(the host picks)")), h("p.gf-dim.gf-aside", {}, F0.blurb)),
          S.watching ? h("p.gf-dim", {}, "You're watching this party (it's full).") : "",
        ],
      },
      S.watching ? null : { id: "board", label: "🏄 Board", name: "Your board", kids: [boardPicker((b) => send({ op: "board", board: b }))] },
    ],
    foot: [
      h("p.gf-dim", { "aria-live": "polite" }, waiting.length ? `Waiting for ${waiting.join(", ")} to be ready.${left != null ? left > 0 ? ` You can start without them in ${Math.ceil(left / 1000)} s.` : " You can start without them now." : ""}` : stk.staked(stake) && R.members.length < 2 ? "You're in. Share the code with a Fren to surf." : "Everyone's ready: starting…"),
      ...(S.watching
        ? [h("button.gf-btn", { type: "button", "data-tip": "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave")]
        : [
            stk.button(stake) ?? h("button.gf-btn.primary.gf-ready", { type: "button", "data-tip": "Tell the party you are ready to surf", title: "The heat starts when everyone in the party is ready", "aria-pressed": String(Boolean(mine?.ready)), onclick: () => send({ op: "ready", ready: !mine?.ready }) }, mine?.ready ? "✓ Ready · tap to undo" : "✋ I'm ready"),
            mine?.ready && left != null ? h("button.gf-btn", { type: "button", "data-tip": "Start the heat without the players who are not ready", title: "Start with the ones who are ready; the rest can come in late", ...(left > 0 ? { disabled: "", "aria-disabled": "true" } : {}), onclick: () => send({ op: "anyway" }) }, left > 0 ? `Start anyway (${Math.ceil(left / 1000)} s)` : "▶ Start anyway") : "",
            h("button.gf-btn", { type: "button", "data-tip": "Leave the party and go back to the lobby", title: "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave party"),
          ]),
    ],
  });
}
// the room's countdown to Start anyway ticks on screen
setInterval(() => S.room?.phase === "room" && S.anyway != null && !document.querySelector("select:focus") && drawRoom(S.room), 1000);
function drawWatch(R) {
  const mineIn = S.heat?.surfers.some((r) => r.id === S.seat);
  el.screen.dataset.mode = "watch";
  el.screen.replaceChildren(
    h(
      "div.sf-watch.gf-panel",
      {},
      h("b", {}, mineIn ? "🏄 You're out of the water: watching the rest" : `🏄 ${R.code}: a heat is on`),
      !mineIn && !S.watching ? h("button.gf-btn.primary", { type: "button", "data-tip": "Paddle out now, for what's left of the heat", title: "Into the water now: the waves you catch count", onclick: () => send({ op: "ready", ready: true }) }, "✋ Paddle out now") : "",
      h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the party and go back to the lobby", onclick: () => send({ op: "leave" }) }, "Leave party"),
    ),
  );
  hud(true);
}
function drawHeat() {
  el.screen.dataset.mode = "heat";
  const skip = h("button.gf-btn.sm", { type: "button", "data-tip": "Let this wave go and take the next one (Q)", title: "Let this wave go (Q)", "aria-label": "Let this wave go", onclick: () => (touch.add("skip"), setTimeout(() => touch.delete("skip"), 120)) }, "⏭");
  el.screen.replaceChildren(
    ...(coarse ? touchControls() : [h("div.sf-keys.gf-dim", {}, "A D lean · W pump · S slow (air: flip) · Space pop up, jump off the lip · Shift grab · Q next wave")]),
    h("div.sf-tools", {}, skip, h("button.gf-btn.sm", { type: "button", "data-tip": "Leave the heat", title: "Leave the heat", "aria-label": "Leave the heat", onclick: () => confirm("Leave the heat? You can come back to your party with its code.") && send({ op: "leave" }) }, "✕")),
  );
  hud(true);
}
function drawOver() {
  const L = S.over, won = L.winner === S.seat;
  const left = Math.max(0, 14 - (performance.now() - S.overAt) / 1000);
  card(
    h("h1.gf-title", {}, won ? "🏆 You win!" : L.winner == null ? "🏄 Nobody caught one" : `🏄 ${L.rows.find((r) => r.id === L.winner)?.name ?? "Nobody"} wins`),
    h("ol.sf-results", {}, L.rows.map((r) => h(`li${r.id === S.seat ? ".me" : ""}`, {}, h("b", {}, `${r.place}. ${r.name}${r.npc ? " 🤖" : ""}${r.late ? " (came in late)" : ""}`), h("span", {}, fmtTotal(L.format, r.total)), h("small", {}, r.waves.length ? `${r.waves.length} wave${r.waves.length > 1 ? "s" : ""} · best ${Math.max(...r.waves.map((w) => w[0])).toFixed(2)}` : "no waves")))),
    h("p.gf-dim", {}, S.again ? "You're in for the next heat: it starts as soon as everyone taps Play again." : `Back to your party's room in ${Math.ceil(left)} s, for a rematch.`),
  );
}
// --- the HUD -----------------------------------------------------------------------------------------------------------------
let hudKey = "";
function hud(force = false) {
  const v = S.heat;
  if (!v) return;
  const key = JSON.stringify(v.surfers.map((r) => [r.id, r.place, r.total, r.away ? 1 : 0, r.left ? 1 : 0]));
  if (!force && key === hudKey) return;
  hudKey = key;
  // (a phone on its side shows the leader and you, or who's right behind you: "near")
  const mine = v.surfers.findIndex((r) => r.id === S.seat), near = Math.max(1, mine);
  el.board.replaceChildren(...v.surfers.slice(0, 8).map((r, i) => h(`li${r.id === S.seat ? ".me" : ""}${i === near ? ".near" : ""}`, {}, h("span", {}, `${r.place}`), h("b", {}, `${r.name}`, r.npc ? h("i.bot", { "aria-label": "NPC" }, "\u00a0🤖") : "", `${r.away ? " ⏸" : ""}`), h("small", {}, r.left ? "out" : fmtTotal(v.format, r.total)))));
  if (!el.hud.contains(el.board)) el.hud.replaceChildren(el.top, el.board, el.wave);
  hudClock();
}
function hudClock() {
  const v = S.heat;
  if (!v || el.hud.hidden) return;
  const mine = v.surfers.find((r) => r.id === S.seat), left = v.secs - Math.max(0, heatT), [a, b, c] = el.top.children;
  const set = (n, t) => n.textContent !== t && (n.textContent = t);
  set(a, mine ? `${mine.place}/${v.surfers.length}` : "🏄");
  const two = mine && v.format === "heat" ? mine.counts.map((i) => mine.waves[i][0].toFixed(2)).join(" + ") : "";
  set(b, mine ? `${fmtTotal(v.format, mine.total)}${two && innerWidth > 640 ? ` (${two})` : ""}` : FORMATS[v.format]?.name ?? "");
  set(c, left > 0 ? clockOf(left) : "Last wave");
  c.classList.toggle("low", left < 20);
}
let hintAt = 0, hint = "";
/** The wave you're on: its score so far, the tube's clock, and a word when it would help. */
function hudWave(s) {
  const [tube, score, words] = el.wave.children, up = s.phase === "ride" || s.phase === "air";
  const set = (n, t) => n.textContent !== t && (n.textContent = t);
  if (tube.hidden !== !(s.tube > 0.3)) tube.hidden = !(s.tube > 0.3);
  if (!tube.hidden) set(tube, `🌀 ${s.tube.toFixed(1)} s`);
  set(score, up && s.score > 0 ? s.score.toFixed(2) : "");
  mark(el.wave, "hot", s.score >= 7.5 ? "2" : s.score >= 5 ? "1" : "0");
  const now = performance.now(), L = s.wave?.len ?? 1;
  if (now > hintAt) {
    hintAt = now + 350;
    const end = s.wave ? tubeEnd(s.wave) : 9;
    hint = !up || s.phase === "air" ? "" : s.tube > 0.3 ? (s.q > end * 0.6 ? "Pump! It's closing" : "") : s.q > end * 0.8 ? "The foam's coming: go!" : s.q < -20 * L ? "Too far out: turn back to the wave" : s.V < 5 ? "Drop down for speed" : "";
  }
  set(words, hint);
  // the jump lights up when the lip is there to be hit
  if (el.jump) el.jump.classList.toggle("lip", s.phase === "ride" && s.h > 0.62 && s.up > 1.6 && s.st < 3);
}
let countWas = null;
function countdown(left, v) {
  const text = left > 3 || v.phase === "over" ? "" : left > 0 ? String(Math.ceil(left)) : left > -1.2 ? "SEND IT!" : "";
  hide(el.count, !text);
  if (text === countWas) return;
  countWas = text;
  el.count.textContent = text;
  if (text && !still()) Chip.play(left > 0 ? "srfBeep" : "srfGo");
}

// --- off we go ----------------------------------------------------------------------------------------------------------------
connect();
if (asked && parties()[asked]) S.code = asked; // (a reload: the hello rejoins it)
draw();
loadBoards();
showSpot(savedSpot());
requestAnimationFrame(frame);
// for playtests, on a test server only (testhooks.js): the page's state
expose("sendSurfing", {
  S, get me() { return me; }, get demo() { return demo; }, get world() { return world; }, get heatT() { return heatT; }, send, others, keys, inp, camera, scene, renderer, engine: E, light, auto: false, tier: TIER, showSpot,
  info: () => E.stats(),
});
