// Send Sports' pages (UNIVERSE.md §4 "Send Sports"): /soccer, /hockey, /tennis, /volleyball, /bowling, /basketball,
// /baseball, one page each (this one, reading its sport from the address), played the way Send Golf is: by party code.
// - The lobby: Join a friend's party (one code box: any case, spaces; an invite's Join comes straight in), Start a
//   party, or Play vs NPCs (the side size and the NPCs' level); the sport's board.
// - The party's room: its code, Home and Away (each player's Sendling, name and Ready, live), the host's
//   size and level; the match starts when everyone is ready (the server decides: game/meta/sports.mjs).
// - The match: the sport's stadium alone (meta/sports/scene.js), the match drawn from the server's snapshots
//   (meta/sports/view.js: the Sendlings in their kits, the ball, the broadcast cameras), your stick and buttons sent
//   (keys, a pad, or a touch stick and buttons), the score at the top; then the result and the room again.
import { gearGeometry } from "../meta/athlete/parts.js";
import { matchFeel } from "../vr/feel.js";
import { SEE, keyed, seeing } from "../vr/see.js";
import { createHands } from "./hands.js";
import { createPlate } from "./baseball.js";
import { haptic } from "../meta/royale/haptics.js";
import * as THREE from "three";
import { RULES } from "../meta/sports/rules/index.js";
import { A, B, C, RUN, SWITCH, THRU, LEVELS, LEVEL_IDS } from "../meta/sports/core.js";
import { fieldOf, fieldToWorld, stadiumOfSport } from "../meta/sports/stadiums.js";
import { stadiumSteps } from "../meta/sports/scene.js";
import { createVenue, onStairs, standsIn } from "../meta/sports/venue.js";
import { DECK_Y } from "../meta/sports/alley.js";
import { createEngine } from "../meta/engine.js";
import { breath, inSteps } from "../engine/breath.js";
import { createCinema } from "../engine/cinema.js";
import { createSportsView } from "../meta/sports/view.js";
import { VIEWS, ZOOM, edgeAt, nextView, viewAt, zoomBy } from "../meta/sports/soccer-cam.js";
import { createLabels } from "../meta/labels.js";
import { loadManifest } from "../meta/assets.js";
import { GOLF, SPORT_PAGES, sportOfPage } from "../routes.js";
import { cupHere } from "../party/cuppass.js";
import { dropGame, holdCard, keepAlive, keepGame, keptGame, playing } from "../engine/rejoin.js";
import { Space } from "../sfx.js";
import { elsewhereHref, goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { Zen } from "../engine/zen.js";
import { createSportsSound } from "../meta/sports/sound.js";
import { createLineup } from "./lineup.js";
import { showResults } from "../results/sheet.js";
import { sportsSheet } from "../results/games.js";
import { SPANS, amountOf, stakesSummary } from "../results/rank.js";
import { PARTY_LINE, createStakeBox } from "../party/stakes.js";
import { celebrate, clearCelebrations, warmCelebrate } from "../engine/celebrate.js";
import { bugOf, callFor, callOut, createScorebug, createTape, endHow, endLineUp, firstTime, lineUpOf, replayBadge, showLineUp, sweepK } from "../engine/broadcast.js";
import { KITS } from "../meta/sports/kits.js";
import { lockOf, mountCard } from "../engine/lobbycard.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";
import { expose, hookOf } from "../testhooks.js";
import { reducedMotion as calm } from "../helpers.js";
import { flag, hide, put as write } from "../onpage.js";

const SPORT = sportOfPage(location.pathname.split("/")[1] ?? "") ?? "soccer";
// the score (engine/zen.js): the stadium's mood (the bowling lanes their own) from the first press; the crowd is the
// page's own (meta/sports/sound.js), and its roars and groans get the score's answers (zen-score.js KIND)
Zen.play(SPORT, { intensity: 0.35 });
const R = RULES[SPORT], ST = stadiumOfSport(SPORT), FIELD = ST.fieldIds[0], F = fieldOf(FIELD);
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
document.title = `${R.SPORT.name} · Sendy Universe`;
const COLORS = ["#9ee81f", "#f4f6f0", "#36d1ff", "#ffb300", "#c6f000", "#ff7a3d", "#a78bff", "#5ce1e6"];

// --- the stadium, alone ---------------------------------------------------------------------------------------------
const coarse = matchMedia("(pointer: coarse)").matches;
// (the picture is the Universe's own engine: its bloom, its quality steps, its frame pacing; the light, the sky, the
// shadows and the film's grade over it are engine/cinema.js, the look every core game shares)
const host = document.getElementById("sports");
const E = createEngine(host, { quality: new URLSearchParams(location.search).get("quality") }), { canvas, renderer, scene, camera } = E;
(camera.near = 0.1), (camera.far = 3000);
// (the stadium goes up in short steps, so that the preview over it plays; nothing's drawn of it till it stands: engine/breath.js, meta/engine.js until())
let stands;
E.until(new Promise((ok) => (stands = ok)));
await breath();
const MOOD = { soccer: "golden", football: "night", slugger: "day", tennis: "day", volley: "golden", hoops: "arena", hockey: "arena", putt: "golden", bowling: "arena" };
const cinema = createCinema(E, { mood: MOOD[SPORT] ?? "golden", at: ST.at, reach: Math.min(46, ST.R), turn: ST.ry, high: { tennis: 68, volley: 66 }[SPORT] ?? 0 });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#1d5277", roughness: 0.16 }));
sea.position.y = -0.6;
scene.add(sea);
await breath();
const stadium = await inSteps(stadiumSteps(scene, null, { only: ST.id, as: SPORT, but: standsIn(ST, SPORT) }));
// the stadium in full (meta/sports/venue.js: its seats, its packed house, its turf, boards, nets and lights), once made
let venue = null;
const matchSize = () => S.live?.size ?? R.SPORT.real;
// the bowling alley (meta/sports/alley.js): its polished lanes' reflections (a small room of the hall's lights, made
// into an environment map once) and the overhead screen over your lane, which shows your game's scorecard
const alley = SPORT === "bowling" ? scene.getObjectByName("alley")?.userData.alley ?? null : null;
if (alley) {
  const room = new THREE.Scene(), glow = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
  room.add(new THREE.Mesh(new THREE.BoxGeometry(40, 12, 44), new THREE.MeshBasicMaterial({ color: "#0c120d", side: THREE.BackSide })));
  for (let k = -3; k <= 3; k++) room.add(new THREE.Mesh(new THREE.BoxGeometry(30, 0.3, 0.8), glow("#fff4dc", 4)).translateY(5.5).translateZ(k * 5));
  room.add(new THREE.Mesh(new THREE.BoxGeometry(30, 2, 0.2), glow("#9ee81f", 2)).translateY(1.5).translateZ(21.5));
  const gloss = () => {
    const pm = new THREE.PMREMGenerator(renderer);
    alley.env(pm.fromScene(room, 0.03).texture);
    pm.dispose();
  };
  await breath();
  gloss();
  renderer.domElement.addEventListener("webglcontextrestored", gloss); // (new graphics: the picture's gone with the old)
  await breath();
}
// the names over the players: yours, your mates', and every NPC's (the Sendy Universe cast: meta/npc-draft.js)
const plates = document.createElement("div");
plates.className = "sp-plates";
host.after(plates);
const labels = createLabels(plates, { max: 14 });
let view = null;
loadManifest()
  .catch(() => null)
  .then(() => (view = createSportsView({ scene, camera, labels, full: true })))
  .then(() => createVenue({ stadium: stadium.stadiums.get(ST.id), sport: SPORT, renderer, size: matchSize(), lit: MOOD[SPORT] === "night" }))
  .then((v) => Promise.race([(venue = v).ready, new Promise((ok) => setTimeout(ok, 2500))]), (e) => (console.warn("the stadium stays simple", e), stadium.whole(ST.id)))
  .then(() => stands());
const cheer = (k) => (stadium.cheer(ST.id, k), venue?.cheer(k)); // (the house: heard, and seen)
const UPRIGHT = { upright: true }; // (a phone held upright: soccer-cam.js uprightCam)
let baseFov = 55;
function resize() {
  E.resize();
  // (down a bowling lane on a phone held upright: a tighter view, so the pins aren't specks)
  // (and up a court or a rink on one: a wider view, both sidelines nearly in it)
  // (baseball's cameras have a lens of their own each: diamond-cam.js)
  camera.fov = baseFov = innerWidth >= innerHeight ? 55 : SPORT === "bowling" ? 40 : SPORT === "hoops" || SPORT === "hockey" ? 68 : 55;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// the match's sound: the ball, the officials, the players, the PA and the crowd, each heard where it is (meta/sports/sound.js)
const snd = createSportsSound({ sport: SPORT, field: FIELD, stadium: ST });

// --- the socket -------------------------------------------------------------------------------------------------------
const S = { you: null, name: "Guest", guest: true, sendId: null, stakesBlocked: false, overStakes: null, room: null, live: null, idx: -1, line: "", over: null, connected: false, evlog: [], snap: null, calls: null, callsOpen: false, callsShut: false, input: coarse && !SEE.on ? "touch" : "keys" }; // (VR may be on already: it came along from the page before)
// Your place is kept till the game is over (engine/rejoin.js, meta/keep.mjs): a drop leaves the match on screen, the socket
// comes back by itself, and the hello takes the place up again; so does a reload, or this page opened anew.
let net = null, coming = null; // (coming: the code this page is asking its place back for)
function connect() {
  net = keepAlive({
    url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/sports${NET}${NET ? "&" : "?"}sport=${SPORT}`,
    open: () => (S.connected = true),
    close() {
      S.connected = false;
      if (S.room?.phase === "live" && !S.over) holdCard("off");
      else if (S.room) toast("The connection dropped. Getting you back into your party…");
    },
    message: onMsg,
    quiet: 6000,
  });
}
const send = (m) => net?.send(m);
/** The place this page has (or had, before a reload): asked for again. False: there's none to ask for. */
function comeBack() {
  const kept = keptGame(SPORT), code = S.room?.code ?? kept?.code;
  if (!code || (!S.room && asked && asked !== code)) return false; // (a link to another party: that one)
  coming = code;
  return send({ op: "join", code, sport: SPORT, token: kept?.code === code ? kept.token : undefined, back: true });
}
function onMsg(m) {
  switch (m.op) {
    case "hello":
      Object.assign(S, { you: m.you, name: m.name, guest: m.guest, sendId: m.sendId ?? null, stakesBlocked: Boolean(m.stakesBlocked) });
      if (comeBack()) return;
      if (asked && !S.room && invitedTo(asked)) send({ op: "join", code: asked, sport: SPORT }); // (an invite's Join: straight in)
      else if (asked && !S.room) draw();
      return;
    case "seat":
      return keepGame({ game: SPORT, code: m.code, token: m.token });
    case "gone": {
      // the place isn't there any more: the game was over, or called off, while this page was away
      const was = S.room;
      dropGame(SPORT, m.code);
      coming = null;
      if (was?.phase === "room") send({ op: "join", code: m.code, sport: SPORT }); // (a ready room's minute ran out: in again, if it's there)
      onMsg({ op: "room", room: null, you: S.you });
      if (was?.phase === "live") toast("That match is over: it ended while you were away.");
      if (!was && asked && invitedTo(asked)) send({ op: "join", code: asked, sport: SPORT });
      return;
    }
    case "room": {
      const was = S.room, back = coming && m.room?.code === coming;
      coming = null;
      holdCard(m.room?.phase === "live" ? m.room.hold ?? null : null);
      if (!m.room) dropGame(SPORT);
      S.room = m.room;
      S.you = m.you;
      if (!m.room) {
        S.live = null;
        S.over = null;
        stk.reset();
        clearCelebrations();
        coverageOff();
        view?.hide(FIELD);
        // Play again after a practice match: the same match against NPCs, straight away
        if (soloAgain && S.connected) send({ op: "solo", ...soloAgain });
        soloAgain = null;
        return draw();
      }
      if (m.room.phase === "live" && m.room.live && S.live?.id !== m.room.live.id) {
        S.live = m.room.live;
        S.idx = S.live.roster.findIndex((r) => r.id === S.you);
        S.over = null;
        S.calls = null;
        snd.reset();
        view?.show(FIELD, { ...S.live, sport: SPORT });
        streak = 0;
        S.again = false;
        warmCelebrate(); // (Sendy's cut scenes load now, not on the first goal)
        if (back) toast("You're back in your match.");
        else pop(`${R.SPORT.emoji} Game on!`), walkOut();
      } else if (m.room.phase === "live" && m.room.live && S.live && m.room.live.rv !== S.live.rv) {
        // someone left or dropped (an NPC plays on in their place, its name and colours), or is back
        S.live = m.room.live;
        S.idx = S.live.roster.findIndex((r) => r.id === S.you);
        view?.show(FIELD, { ...S.live, sport: SPORT });
      }
      if (m.room.phase === "room" && was?.phase !== "room") (S.live = null), (S.over = null), coverageOff(), view?.hide(FIELD);
      return draw();
    }
    case "snap":
      if (!S.live) return;
      if (m.vr) m.s.vr = m.vr; // (somebody plays by hand: the server's time, and which of whose moves are in it)
      view?.push(FIELD, m.s);
      tape.push(m.s, performance.now());
      // the athlete you play now (a football carrier after the catch, a switched player)
      if (m.s.h && m.s.h[String(S.you)] !== undefined) S.idx = m.s.h[String(S.you)];
      S.snap = m.s;
      snd.push(m.s);
      if (SPORT === "football") callChip(m.s);
      if (SPORT === "hoops") hoopsChip(m.s);
      if (SPORT === "soccer") soccerChip(m.s);
      if (SPORT === "bowling") bowlCard(m.s);
      if (m.line) (S.line = m.line), stadium.screen(ST.id, [R.SPORT.name, m.line]);
      const score = bugOf(SPORT, m.s, { names: sideNames(), roster: S.live.roster });
      bug.set(score);
      venue?.board(score); // (and on the stadium's big screens)
      if (m.ev) events(m.ev), feels(m.ev), snd.events(m.ev.filter((e) => !(e.hand && e.by === S.idx) && !plate?.heard(e))), S.evlog.push(...m.ev.map((e) => ({ ...e, at: Math.round(performance.now()) }))), S.evlog.splice(0, Math.max(0, S.evlog.length - 60));
      hud();
      return;
    case "calls": {
      const was = S.calls?.c?.open;
      S.calls = m;
      // the card opens itself when it's time to call (the huddle, the kick-off, the break), unless you shut it then
      if (m.c?.open && !was) (S.callsOpen = true), (S.callsShut = false);
      if (!m.c?.open && was && !S.callsShut) S.callsOpen = false;
      return drawCalls();
    }
    case "over":
      holdCard(null);
      S.over = m.res;
      coverageOff(); // (the results screen has the floor: no card, replay or bug under it)
      el.pop.classList.remove("on");
      S.overStakes = m.stakes ?? null;
      S.overBark = m.bark ?? null;
      S.line = m.res.line;
      // the results screen (results/sheet.js): every player, the winners first, their own scores, XP, the stakes
      S.results = showResults({
        ...sportsSheet(m, { you: S.you, sportName: R.SPORT.name, emoji: R.SPORT.emoji }),
        stakes: m.stakes ?? null,
        board: resultsBoard(),
        // Play again is one tap: a practice match starts again at once; a party's rematch starts when everyone has
        // tapped it (whoever did is ready when the room comes back: meta/sports.mjs)
        actions: { again: S.room?.solo ? (r) => (r.close(), (soloAgain = lastSolo ?? { sport: SPORT, size: S.live?.size ?? R.SPORT.real, level: "pro" }), send({ op: "leave" })) : (r) => (r.close(), (S.again = true), send({ op: "ready", ready: true }), draw()), room: S.room?.solo ? null : (r) => r.close(), leave: (r) => (r.close(), send({ op: "leave" })) },
      });
      return draw();
    case "stakes":
      // the diamond has settled the pot (or given every stake back): what it really paid
      S.overStakes = m.stakes;
      S.results?.setStakes(m.stakes);
      return S.over ? draw() : undefined;
    case "say":
      // (in the lobby a join's refusal stays under the code box, where the code was typed; anywhere else, a toast)
      if (!S.room && el.lobbyErr?.isConnected) return void (el.lobbyErr.textContent = m.text);
      return toast(stk.say(m));
    case "elsewhere":
      return goParty(elsewhereHref(m) ?? `/${GOLF}?party=${m.code}`); // (straight into that game's room)
  }
}
// Sendy's moments (engine/celebrate.js). A cut scene where play stops for it and the moment is your side's: a goal (the
// kick-off waits 3 s), your strike (the rack is set again), a home run (the trot), a touchdown (the kick-off). A small pop,
// which takes no input and is gone in about a second, for what happens in the flow of play: a basket, a point, a
// save, a spare. The other side's moments get none: the board and the crowd say those.
let streak = 0; // your strikes in a row
function cheerFor(e) {
  if (S.idx < 0 || S.over) return;
  const mine = mySide(), by = e.by != null ? S.live?.roster[e.by] : null, me = e.by === S.idx;
  const ours = e.side != null ? e.side === mine : by ? by.side === mine : false, who = me ? "You" : by?.name ?? "Your side";
  switch (e.e) {
    case "goal":
      return ours && !e.own && celebrate({ kind: "goal", tier: "big", title: "Goal!", sub: `${who} scored · ${S.line}` });
    case "strike":
      if (!me || SPORT !== "bowling") return;
      streak++;
      return celebrate({ kind: "strike", tier: "big", title: streak === 2 ? "Double!" : streak === 3 ? "Turkey!" : streak > 3 ? `${streak} in a row!` : "Strike!", sub: streak > 1 ? `${streak} strikes in a row` : "All ten down" });
    case "spare":
      return me && ((streak = 0), celebrate({ kind: "spare", title: "Spare!" }));
    case "count":
    case "miss":
    case "fouled":
    case "gutter":
      return me && (streak = 0);
    case "homer":
      return (S.snap?.top ? 1 : 0) === mine && celebrate({ kind: "homerun", tier: "big", title: e.runs >= 4 ? "Grand slam!" : "Home run!", sub: `${e.runs} ${e.runs === 1 ? "run" : "runs"} · ${S.line}` });
    case "td":
      return ours && celebrate({ kind: "touchdown", tier: "big", title: "Touchdown!", sub: S.line });
    case "score":
      return ours && celebrate({ kind: "basket", title: e.value === 3 ? "Three!" : e.value === 1 ? "Free throw!" : "Bucket!", sub: who });
    case "point":
      return ours && celebrate({ kind: "point", title: "Point!", sub: S.line });
    case "game":
      return ours && celebrate({ kind: "point", title: "Game!", sub: S.line });
    case "save":
      return ours && celebrate({ kind: "save", title: "Saved!", sub: who });
    case "block":
      return ours && celebrate({ kind: "block", title: "Blocked!", sub: who });
    case "int":
      return ours && celebrate({ kind: "block", title: "Intercepted!", sub: who });
    case "fg":
      return e.good && S.snap?.o === mine && celebrate({ kind: "point", title: "It's good!", sub: `${e.yd} yards` });
    case "run":
      return (S.snap?.top ? 1 : 0) === mine && celebrate({ kind: "point", title: "Run scores!", sub: S.line });
    case "holed":
      return me && celebrate({ kind: "birdie", title: "Holed!", sub: e.n === 1 ? "In one" : `In ${e.n}` });
  }
}
/** In VR: what of it reaches your hands (vr/feel.js). */
function feels(ev) {
  if (SEE.feel) for (const e of ev) {
    const name = matchFeel(SPORT, e, S.idx, S.idx < 0 ? -1 : mySide(), S.snap?.top ? 1 : 0);
    if (name) SEE.feel(name, { k: e.power ?? e.q ?? 0.8 });
  }
}
// --- the coverage (engine/broadcast.js): the walk-out, the score bug, the commentator, the replay -------------------
const tape = createTape({ seconds: 8 }); // the last seconds of snapshots: a replay's
let intro = null, callN = 0, replayT = 0, replayAt = 0, lastSolo = null, soloAgain = null;
/** The bug's two names: a side of one is its player (you: "You"), a team is Home or Away. */
function sideNames() {
  const ro = S.live?.roster ?? [];
  return [0, 1].map((side) => {
    const of = ro.map((r, i) => ({ ...r, i })).filter((r) => r.side === side);
    return of.length === 1 ? (of[0].i === S.idx ? "You" : of[0].name) : side ? "Away" : "Home";
  });
}
const kitTones = () => ["home", "away"].map((k) => KITS[SPORT]?.[k]).map((k) => (k ? [k.shirt, k.trim] : ["#9ee81f", "#ffffff"]));
/** A match starts: the walk-out card over the camera coming down from the stands (any key or tap skips both), then, the first time, the controls. */
function walkOut() {
  const tones = kitTones(), size = S.live.size ?? Math.ceil(S.live.roster.length / 2);
  tape.clear();
  callN = 0;
  intro = calm() ? null : { t0: performance.now(), ms: 3400 };
  showLineUp(lineUpOf({ emoji: R.SPORT.emoji, title: R.SPORT.name, sub: `${ST.name ?? "Send Sports"} · ${sizeLabel(size)}`, roster: S.live.roster, you: S.idx, names: ["Home", "Away"], colors: tones.map((t) => t[0]) })).then(() => {
    intro = null;
    if (S.room?.phase !== "live" || S.over) return;
    // (the keys' own names: in VR the card itself says your controllers')
    const g = GLYPH[S.input], H = R.SPORT.help, row = (k, t) => (t && t !== NONE ? [[g[k], t]] : []);
    if (byHand()) return firstTime(`sport.${SPORT}.hands`, { title: `${R.SPORT.emoji} ${R.SPORT.name}, by hand`, rows: createHands.how(SPORT), note: "It feels your real swing: how hard, and which way. (Settings → VR view → Use your arms turns this off.)" });
    firstTime(`sport.${SPORT}.${S.input === "touch" ? "touch" : "keys"}`, {
      title: `${R.SPORT.emoji} How to play ${R.SPORT.name}`,
      rows: [[SPORT === "bowling" ? LINE_UP[S.input] : g.move, R.SPORT.move ?? "Move"], ...row("A", H.A), ...row("B", H.B), ...row("C", H.C), ...row("RUN", H.RUN), ...(cam ? [[{ keys: "V", pad: "R3", touch: "🎥" }[S.input], "Change the camera"], [{ keys: "Scroll", pad: "R-stick ▲▼", touch: "Pinch" }[S.input], "Zoom"]] : [])],
      note: `${cam ? "You are the player in the lime circle. " : ""}${SEE.on ? "Your buttons stay at the bottom of your view, and change with the play." : S.input === "touch" ? "Each button says what it does right now." : "The keys stay on the bottom of the screen, and change with the play."}`,
    });
  });
}
/** The match is over or left: nothing of the coverage stays up. */
function coverageOff() {
  intro = null;
  endLineUp();
  clearTimeout(replayT);
  view?.stopReplay(FIELD);
  replayBadge(false);
  bug.set(null);
  endHow();
}
/** Whether an event is your side's (true), the other's (false), or nobody's (null). */
function oursIs(e) {
  const mine = mySide();
  if (e.side === 0 || e.side === 1) return e.side === mine;
  const by = e.by != null ? S.live?.roster[e.by] : null;
  return by ? by.side === mine : null;
}
/** The other side scored and play stops for it: the last seconds again, slower and closer (any key or tap skips it). */
function replaySoon() {
  if (calm() || !view) return;
  clearTimeout(replayT);
  replayT = setTimeout(() => {
    const clip = S.live && !S.over ? tape.clip(3050, 0) : null;
    if (clip && view.replay(FIELD, clip, { speed: 0.85 })) (replayAt = performance.now()), replayBadge(true);
  }, 420);
}
const POPPED = new Set(["goal", "strike", "homer", "td", "fg", "int", "fumble", "sack", "safety", "downs", "first"]); // (pop() says these)
function events(ev) {
  for (const e of ev) {
    const cheered = cheerFor(e);
    // the commentator's line for what has no call of its own; the other side's score again, from the tape
    const line = cheered || (POPPED.has(e.e) && !(e.e === "strike" && SPORT === "slugger")) ? null : callFor(SPORT, e, { ours: oursIs(e) }, callN);
    if (line && callOut(line.text, { tone: line.tone })) callN++;
    if (["goal", "td", "homer"].includes(e.e) && !cheered) replaySoon();
    if (SPORT === "bowling") bowlEvent(e);
    // your shot: how the meter was let go (a header has none)
    if (SPORT === "soccer" && e.e === "shot" && e.by === S.idx && !e.head) (G.said = e.perfect ? "Perfect!" : e.over ? "Too much!" : "Too soft"), (G.saidAt = performance.now());
    if (e.e === "strike" && SPORT === "slugger") continue; // (one of three: the commentator's word, no fireworks)
    if (["goal", "strike", "homer", "td"].includes(e.e)) cheer(1), pop(e.e === "strike" ? "STRIKE!" : e.e === "homer" ? "HOME RUN!" : e.e === "td" ? "TOUCHDOWN!" : "GOAL!");
    else if (e.e === "fg") pop(e.good ? "IT'S GOOD!" : "No good"), e.good && cheer(0.8);
    else if (["int", "fumble", "sack", "safety", "downs"].includes(e.e)) pop({ int: "INTERCEPTED!", fumble: "FUMBLE!", sack: "SACKED!", safety: "SAFETY!", downs: "Turnover on downs" }[e.e]), stadium.cheer(ST.id, 0.6);
    else if (e.e === "first") pop("First down!");
    else if (["point", "spare", "run", "save", "block", "score"].includes(e.e)) cheer(0.5);
    if (e.bark) toast(`💬 ${e.bark.name}: “${e.bark.text}”`);
  }
}

// --- the page: lobby, room, match, over -------------------------------------------------------------------------------
const root = document.getElementById("ui");
const el = { board: h("div.sp-board", { "aria-live": "polite" }), call: h("div.sp-call", { hidden: "" }), pop: h(`div.sp-pop${SPORT === "bowling" ? ".bowl" : ""}`, { "aria-hidden": "true" }), toast: h("div.gf-toast.gf-panel", { hidden: "", role: "status", "aria-live": "polite" }), screen: h("div") };
root.append(el.screen, el.board, el.call, el.pop, el.toast);
const bug = createScorebug(el.board); // the score bug (engine/broadcast.js): sides, score, clock, period
el.board.setAttribute("aria-live", "off"); // (its clock ticks every second: the bug's label says the score when asked)
el.board.setAttribute("role", "group");
{
  const t = ["home", "away"].map((k) => KITS[SPORT]?.[k]);
  if (t[0]) el.board.style.setProperty("--bc-home", t[0].shirt), el.board.style.setProperty("--bc-home-trim", t[0].trim);
  if (t[1]) el.board.style.setProperty("--bc-away", t[1].shirt), el.board.style.setProperty("--bc-away-trim", t[1].trim);
}
/** Football in a play: the call that's running, and (your quarterback in the pocket) your target and how to change it. */
function callChip(s) {
  const mine = mySide(), on = s.o === mine, tg = s.tg?.[String(S.you)], g = glyphs();
  const t = s.ph === "play" && on && tg !== undefined && s.held >= 0 && s.h?.[String(S.you)] === s.held && !byHand() ? `🎯 ${S.live.roster[tg]?.name ?? "Receiver"} · ${g.B}: next receiver · ${g.A}: throw` : s.ph === "play" && s.call ? `${on ? "🏈" : "🛡️"} ${on ? s.call : s.dc || "Defense"}` : "";
  write(el.call, t), hide(el.call, !t);
}
const mySide = () => S.room?.members.find((p) => p.id === S.you)?.side ?? 0;
/** Basketball: your throw-in, a loose ball, whether you have it, and who a tap of A passes to. */
function hoopsChip(s) {
  const g = glyphs(), tg = s.tg?.[String(S.you)], mine = s.ph === "play" && s.o >= 0 && s.o === S.idx;
  const [by, held, left] = s.ib ?? [-1], to = tg !== undefined ? S.live.roster[tg]?.name ?? "your mate" : "";
  const t = by === S.idx && s.ph === "inbound" && held ? `🏀 Your ball: tap ${g.A} to throw it in${to ? ` to ${to}` : ""} · ${left}`
    : by === S.idx ? "🏀 Your ball: you throw it in"
    : s.ph === "play" && s.o < 0 && !s.fly ? `🏀 Loose ball: run to it, ${g.A} grabs it`
    : mine ? `🏀 You have it${tg !== undefined ? ` · tap ${g.A}: pass to ${S.live.roster[tg]?.name ?? "your mate"}` : ""} · hold ${g.A}: shoot` : "";
  write(el.call, t), hide(el.call, !t);
}

const RESTART = { throw: "throw-in", corner: "corner", goalkick: "goal kick", free: "free kick", offside: "free kick", penalty: "penalty", kickoff: "kick-off" };
/** Soccer: your restart (you aim it and play it), and nothing else: the rings on the grass say the rest. */
function soccerChip(s) {
  const g = glyphs(), [by, held, left, kind] = s.rs ?? [-1], what = RESTART[kind] ?? "ball";
  const t = s.ph !== "dead" || by !== S.idx || S.idx < 0 ? "" : !held ? `⚽ Your ${what}` : kind === "penalty" ? `⚽ Your penalty: pick a corner, hold ${g.A}, let go in the green · ${left}` : `⚽ Your ${what}: aim, then ${g.B} to pass · ${left}`;
  write(el.call, t), hide(el.call, !t);
}

// --- soccer's shot meter: an arc round your player, filling while you hold the shot; let go in its green for a clean strike --
if (SPORT === "soccer") {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), arc = (cls) => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", "M 14 74 A 60 60 0 1 1 106 74"); // (a horseshoe, open at the bottom)
    p.setAttribute("pathLength", "130"); // (the meter's own scale: 100 is full, the last 30 overcooked)
    p.setAttribute("class", cls);
    svg.append(p);
    return p;
  };
  svg.setAttribute("viewBox", "-8 -32 136 136");
  el.shot = h("div.sp-shot", { hidden: "", "aria-hidden": "true" }, svg, h("b"));
  Object.assign(el.shot, { arcs: { back: arc("back"), over: arc("over"), band: arc("band"), fill: arc("fill"), tip: arc("tip") } });
  el.shot.arcs.over.setAttribute("stroke-dasharray", "0 100 30 200");
  root.append(el.shot);
}
const shotAt = new THREE.Vector3();
/** Your meter, each frame: it starts the moment the rules say it has (snap's `gg`), and runs on your own clock from your press. */
/** In VR: a wind-up is felt as it builds (v: 0 … 1), with a tick as it comes to the sweet spot. */
function wound(v, sweet) {
  SEE.hum?.("charge", v, true);
  if (sweet && !G.sweet) SEE.feel?.("tap");
  G.sweet = sweet;
}
function shotFrame(now) {
  const s = S.snap, e = el.shot, me = S.live && S.idx >= 0 && s ? view?.athleteAt(FIELD, S.idx) : null;
  const live = Boolean(me && G.down && !S.over && s.gg?.[String(S.you)] !== undefined), said = G.said && now - G.saidAt < 900;
  if (!me || (!live && !said)) return void (e.hidden || ((e.hidden = true), (G.said = "")));
  const p = shotAt.set(me.x, 1.1, me.z).project(seeing(camera));
  // (in VR it hangs right there, or beside your hand while you look from their own eyes: vr/pieces.js)
  const mine = SEE.eyes && SEE.on;
  (e._at = { x: me.x, y: 1.1, z: me.z }), e.classList.toggle("in-hand", mine);
  e.hidden = p.z > 1 && !mine;
  e.style.transform = SEE.on ? "translate(40px, 40px)" : `translate3d(${Math.round(((p.x + 1) / 2) * innerWidth)}px, ${Math.round(((1 - p.y) / 2) * innerHeight)}px, 0) translate(-50%, -50%)`;
  if (live) {
    const x = s.a[S.idx * 5], z = s.a[S.idx * 5 + 1], goal = R.field(S.live.size ?? Math.ceil(S.live.roster.length / 2)).goalZ * (mySide() === 0 ? 1 : -1) * (s.d ?? 1);
    const [mid, half] = R.sweetSpot(Math.hypot(x, goal - z)), v = R.gaugeOf((now - G.down) / 1000), { band, fill, tip } = e.arcs;
    wound(v, Math.abs(v - mid) <= half);
    band.setAttribute("stroke-dasharray", `0 ${((mid - half) * 100).toFixed(1)} ${(half * 200).toFixed(1)} 300`);
    fill.setAttribute("stroke-dasharray", `${(v * 100).toFixed(1)} 300`);
    tip.setAttribute("stroke-dasharray", `0 ${Math.max(0, v * 100 - 1.5).toFixed(1)} 3 300`);
    e.classList.toggle("sweet", Math.abs(v - mid) <= half);
    e.classList.toggle("over", v > mid + half);
    e.lastChild.textContent = "";
    G.said = "";
  } else if (e.lastChild.textContent !== G.said) (e.lastChild.textContent = G.said), e.classList.toggle("sweet", G.said === "Perfect!"), e.classList.toggle("over", G.said === "Too much!");
}

// --- basketball's shot gauge: fills while A is held past a tap; its band is the sweet spot for where you are ------------
el.gauge = h(`div.sp-gauge${SPORT === "bowling" ? ".bowl" : SPORT === "slugger" ? ".plate" : ""}`, { hidden: "", "aria-hidden": "true" }, h("span.sp-gauge-cap"), h("div.sp-gauge-bar", {}, h("i.sp-gauge-band"), h("i.sp-gauge-fill")));
root.append(el.gauge);
// bowling's shot clock, over the meter: your ball's seconds left (its last few urgent), and what happens at 0
el.clock = SPORT === "bowling" ? h("div.sp-shotclock", { hidden: "", role: "timer", "aria-live": "off" }) : null;
if (el.clock) root.append(el.clock);
const G = { down: 0, shown: 0, said: "", saidAt: 0 };
/** Your distance to the hoop you attack, from the latest snapshot (null: you don't have the ball). */
function hoopDist(s = S.snap) {
  if (SPORT !== "hoops" || !s || S.idx < 0 || s.a[S.idx * 5] === undefined) return null;
  const dir = (mySide() === 0 ? 1 : -1) * (s.d ?? 1), x = s.a[S.idx * 5], z = s.a[S.idx * 5 + 1];
  return Math.hypot(x, z - dir * R.COURT.hoopZ);
}
// --- baseball: the bat's ring, the swing, the pitch and its power meter (baseball.js) ----------------------------------------
const plate = SPORT === "slugger" ? createPlate({
  scene, camera, F, field: FIELD, gauge: el.gauge, view: () => view, snap: () => S.snap, idx: () => (S.live ? S.idx : -1), keyed: arrows, flush: () => sendInput(),
  over: () => !S.live || Boolean(S.over), byHand: () => byHand(), hum: (v, sweet) => wound(v, sweet), feel: (k) => SEE.on || haptic(k), sound: (name, at, k) => at && snd.mine(name, at, k), told: (e) => snd.events([e]), cheer,
  chip(c) {
    write(el.call, c?.text ?? ""), flag(el.call, "good", Boolean(c?.good)), hide(el.call, !c);
  },
}) : null;
function gaugeFrame(now, dt = 0) {
  if (plate) return plate.frame(now, dt);
  if (SPORT === "bowling") return powerFrame(now);
  if (SPORT === "soccer") return shotFrame(now);
  if (SPORT !== "hoops") return;
  const s = S.snap, mine = s?.o >= 0 && s.o === S.idx && s.ph === "play", ft = s?.ph === "ft" && s.gg?.[String(S.you)] !== undefined;
  const held = G.down ? (now - G.down) / 1000 : 0, live = (mine || ft) && G.down && held > R.TAP;
  const d = ft ? 4.225 : hoopDist();
  if (live && d != null) {
    const [mid, half] = R.sweetSpot(d), v = R.gaugeOf(held);
    wound(v, Math.abs(v - mid) <= half);
    el.gauge.querySelector(".sp-gauge-band").style.cssText = `left:${(mid - half) * 100}%;width:${half * 200}%`;
    el.gauge.querySelector(".sp-gauge-fill").style.width = `${v * 100}%`;
    el.gauge.classList.toggle("sweet", Math.abs(v - mid) <= half);
    el.gauge.querySelector(".sp-gauge-cap").textContent = `Shot power · ${d.toFixed(1)} m${d > 6.75 ? " (a three)" : ""}`;
    G.shown = v;
    G.mid = mid;
    G.half = half;
    el.gauge.hidden = false;
  } else if (G.shown && !G.down) {
    // let go: what it was, for a moment
    const err = G.shown - G.mid;
    G.said = Math.abs(err) <= G.half ? "✓ In the band" : err < 0 ? "Too soft: short" : "Too hard: off the glass";
    G.saidAt = now;
    G.shown = 0;
    el.gauge.querySelector(".sp-gauge-cap").textContent = G.said;
  } else if (!G.down && now - G.saidAt > 900) hide(el.gauge, true);
}

// --- bowling: the power meter, the scorecard (on the screen, on your lane's overhead screen, in the results) ------------
/** Your ball, now: your turn, the deck set, you can hold A. */
const bowlReady = (s = S.snap) => Boolean(s && S.idx >= 0 && s.turn === S.idx && s.ph === "aim" && s.go);
/** The meter while you hold A (its band the clean release; past full it runs to the line: let go!); then the ball's speed. */
function powerFrame(now) {
  const held = G.down ? (now - G.down) / 1000 : 0, live = G.down && bowlReady();
  const cap = el.gauge.querySelector(".sp-gauge-cap");
  clockFrame();
  if (live) {
    const m = R.meterOf(held), over = held - R.METER.fill;
    wound(m.v, m.zone === "band");
    el.gauge.querySelector(".sp-gauge-band").style.cssText = `left:${R.METER.band[0] * 100}%;width:${(R.METER.band[1] - R.METER.band[0]) * 100}%`;
    el.gauge.querySelector(".sp-gauge-fill").style.width = `${m.v * 100}%`;
    el.gauge.classList.toggle("sweet", m.zone === "band");
    el.gauge.classList.toggle("over", over > 0);
    cap.textContent = over > 0 ? `Let go! Over the line in ${Math.max(0, R.METER.over - over).toFixed(1)} s` : `Power · ${(R.speedOf(m.v) * R.MPH).toFixed(1)} mph${m.zone === "band" ? " ✓" : ""}`;
    el.gauge.hidden = false;
  } else if (G.said && now - G.saidAt < 2200) {
    cap.textContent = G.said;
    el.gauge.classList.remove("over");
    el.gauge.hidden = false;
  } else if (!G.down) hide(el.gauge, true);
}
/** The shot clock's pill while it's your ball: the seconds left, urgent in the last CLOCK_URGENT; gone when there's none. */
const CLOCK_URGENT = 5;
let clockSaid = "";
function clockFrame(s = S.snap) {
  const t = bowlReady(s) && s.clk != null ? Math.ceil(s.clk) : null;
  const said = t == null ? "" : t <= CLOCK_URGENT ? `⏱ ${t} s · then it's bowled for you` : `⏱ ${t} s · shot clock`;
  if (said === clockSaid) return;
  clockSaid = said;
  el.clock.hidden = !said;
  el.clock.textContent = said;
  el.clock.classList.toggle("urgent", t != null && t <= CLOCK_URGENT);
  el.clock.title = `Your ball: ${R.CLOCK} s to bowl from when the pins are set. At 0 it's bowled for you at a steady pace`;
}
const SPLIT_NAMES = { "7-10": "the bedposts", "4-6-7-10": "the big four" };
function bowlEvent(e) {
  const mine = e.by === S.idx;
  if (e.e === "bowl" && mine) {
    const p = e.power ?? 0, [lo, hi] = R.METER.band;
    el.gauge.classList.toggle("said", Boolean(e.hand)); // (swung by hand, there's no meter: only how fast)
    G.said = `${(e.speed * R.MPH).toFixed(1)} mph${e.hand ? "" : ` · ${p >= lo && p <= hi ? "✓ a clean release" : p < lo ? "soft: a little wild" : "full power: a little wild"}`}`;
    G.saidAt = performance.now();
  } else if (e.e === "foul") {
    pop("FOUL!");
    if (mine) (G.said = "Foul! Over the line: 0 for that ball"), (G.saidAt = performance.now());
  } else if (e.e === "spare") pop("SPARE!");
  else if (e.e === "split") pop(`SPLIT! ${e.left}${SPLIT_NAMES[e.left] ? `: ${SPLIT_NAMES[e.left]}` : ""}`);
  else if (e.e === "gutter" && mine) pop("Gutter ball");
  else if (e.e === "clock" && mine) pop("Time! Bowled for you");
}
/** Each bowler's row from their balls: [{ name, side, card, up }] (`up`: the one bowling now). */
const cardRows = (cards, up) => (S.live?.roster ?? []).flatMap((r, i) => (cards[i] ? [{ name: r.name, side: r.side, card: R.scorecard(cards[i].rolls ?? [], cards[i].fl ?? []), up: i === up }] : []));
/** The scorecard as the page draws it: the frames 1–10, every bowler's row, the one bowling now lit. */
function cardEl(rows, { frame = -1 } = {}) {
  const head = h("div.sp-card-row.head", {}, h("b", {}, "Bowler"), ...Array.from({ length: 10 }, (_, f) => h(`i${f === frame ? ".now" : ""}`, {}, f + 1)), h("b", {}, "Total"));
  const mark = (b) => h(`i${b.split ? ".split" : ""}${b.t === "X" ? ".x" : b.t === "/" ? ".sp" : b.t === "F" ? ".f" : ""}`, b.split ? { title: "A split" } : {}, b.t);
  return h(
    "div.sp-card",
    { role: "table", "aria-label": "Scorecard" },
    head,
    ...rows.map((r) =>
      h(
        `div.sp-card-row${r.up ? ".up" : ""}`,
        { role: "row" },
        h("b.nm", { style: `border-color:${["#9ee81f", "#ffffff"][r.side] ?? "#f6f2ff"}`, title: r.name }, r.name),
        ...r.card.frames.map((fr, f) => h(`span.fr${f === 9 ? ".ten" : ""}`, {}, h("span.bx", {}, ...fr.box.map(mark)), h("span.tot", {}, fr.total ?? ""))),
        h("b.sum", {}, r.card.total),
      ),
    ),
  );
}
let cardKey = "";
function bowlCard(s) {
  const key = JSON.stringify([s.rolls, s.fl, s.turn, s.fr]);
  if (key === cardKey || !S.live) return;
  cardKey = key;
  const rows = cardRows((s.rolls ?? []).map((rolls, i) => ({ rolls, fl: s.fl?.[i] ?? [] })), s.turn);
  el.card.replaceChildren(cardEl(rows, { frame: s.fr }));
  el.card.hidden = false;
  alley?.card(F.n, rows, { frame: s.fr });
}
el.card = h("div.sp-cardbox", { hidden: "" });
root.append(el.card);

// --- the call card: the huddle's play, the kick-off's formation and tactics, the sets, the plan ---------------------------
// (each side sees only its own; its caller picks, the rest see what's called; the server keeps it honest: game/meta/sports.mjs)
el.calls = h("div.sp-calls.gf-panel", { role: "dialog", "aria-label": "Call the play", hidden: "" });
root.append(el.calls);
function drawCalls() {
  const m = S.calls, c = m?.c;
  el.callsBtn && (el.callsBtn.hidden = !c);
  if (!c || !S.callsOpen || S.room?.phase !== "live") return void (el.calls.hidden = true);
  // (football calls only in the huddle: between them the card shows the call, its buttons resting)
  const mine = m.mine && (c.open || c.any), g = glyphs();
  let n = 0;
  const kinds = c.kinds.map((k, ki) => {
    const groups = new Map();
    for (const o of k.options) {
      const num = ++n, on = o.id === k.pick;
      const b = h(`button.sp-opt${on ? ".on" : ""}`, { type: "button", "data-tip": o.tip ? `Call this play: ${o.name}` : `Choose ${o.name}`, "aria-pressed": String(on), title: o.tip ?? "", ...(mine ? {} : { disabled: "" }), onclick: () => choose(c, k.kind, o.id) }, S.input === "keys" && !SEE.words && num <= 9 ? h("kbd", {}, num) : "", o.name);
      if (!groups.has(o.group ?? "")) groups.set(o.group ?? "", []);
      groups.get(o.group ?? "").push(b);
    }
    const picked = k.options.find((o) => o.id === k.pick);
    const padHint = S.input === "pad" ? ` (${ki === 0 ? "D-pad ◀ ▶" : "D-pad ▲ ▼"})` : "";
    return h("section.sp-kind", {}, h("h3", {}, k.label + padHint), ...[...groups].map(([gr, bs]) => h("div.sp-group", {}, gr ? h("span.sp-gname", {}, gr) : "", h("div.sp-opts", {}, bs))), picked?.tip ? h("p.sp-tipline", {}, picked.tip) : "");
  });
  const go = mine
    ? c.open
      ? h("button.gf-btn.primary.sp-go", { type: "button", "data-tip": `Say you are ready (${g.go})`, title: `Say you're ready (${g.go})`, ...(c.ready ? { disabled: "" } : {}), onclick: () => send({ op: "call", kind: "go" }) }, c.ready ? "✓ Ready: waiting on the others" : `▶ ${c.go}`, c.ready || S.input === "touch" ? "" : h("kbd", {}, GLYPH[S.input].go))
      : h("p.gf-dim", {}, "Changes take effect at once.")
    : m.mine
      ? h("p.gf-dim", {}, "The next call is in the huddle.")
      : h("p.gf-dim", {}, m.caller ? `${m.caller} calls your side's plays: you see the call here.` : "NPCs call your side's plays.");
  el.calls.replaceChildren(
    h("div.sp-calls-head", {}, h("b", {}, c.msg ?? "Your call"), c.clock != null ? h("span.sp-clock", { title: "Time to call" }, `⏱ ${c.clock}`) : "", h("button.gf-btn.sm", { type: "button", "data-tip": "Hide the call card", title: "Hide the card (📋 brings it back)", "aria-label": "Hide the card", onclick: () => ((S.callsOpen = false), (S.callsShut = true), drawCalls()) }, "✕")),
    ...kinds,
    go,
  );
  el.calls.hidden = false;
}
/** A pick by hand. On touch, in the middle of play, it also puts the card away: the stick is under it. */
function choose(c, kind, id) {
  send({ op: "call", kind, id });
  if (S.input === "touch" && !c.open) (S.callsOpen = false), (S.callsShut = true), drawCalls();
}
/** A pick by number (keys 1–9) or by D-pad: the n-th option across the card, or the next one in a kind. */
function pickCall(n) {
  const c = S.calls?.c;
  if (!c || !S.calls.mine) return;
  const all = c.kinds.flatMap((k) => k.options.map((o) => [k.kind, o.id]));
  if (all[n]) send({ op: "call", kind: all[n][0], id: all[n][1] });
}
function cycleCall(ki, step) {
  const c = S.calls?.c, k = c?.kinds[ki];
  if (!k || !S.calls.mine) return;
  const i = k.options.findIndex((o) => o.id === k.pick), o = k.options[(i + step + k.options.length) % k.options.length];
  send({ op: "call", kind: k.kind, id: o.id });
}

// --- the controls: what each button does right now, shown for the keys, a pad or touch ------------------------------------
const GLYPH = {
  keys: { move: "WASD", A: "Space", B: "E", C: "Q", RUN: "Shift", go: "Enter" },
  pad: { move: "L-stick", A: "Ⓐ", B: "Ⓧ", C: "Ⓑ", RUN: "RT", go: "Ⓨ" },
  touch: { move: "Stick", A: "A", B: "B", C: "C", RUN: "Run", go: "Tap" },
};
// Soccer has a button each for a pass, a ball into space, a lob and a shot (a pad: pass at the bottom, shoot on the right).
// On touch the same four buttons do it all: hold the pass for the ball into space.
if (SPORT === "soccer") {
  Object.assign(GLYPH.keys, { THRU: "R", SWITCH: "F" });
  Object.assign(GLYPH.pad, { A: "Ⓑ", B: "Ⓐ", C: "Ⓧ", THRU: "Ⓨ", SWITCH: "LB" });
}
/** Each button's name the way you play now: the keys', a pad's, a phone's, or in VR your controllers' own. */
function glyphs() {
  if (!SEE.words) return GLYPH[S.input];
  return Object.fromEntries(Object.entries(GLYPH.keys).map(([k, v]) => [k, keyed(v)]));
}
/** The keys and the pad's buttons of each of the rules' buttons. */
const BTN = SPORT === "soccer"
  ? { keys: { [A]: ["Space", "KeyK"], [B]: ["KeyE", "KeyJ"], [C]: ["KeyQ", "KeyL"], [RUN]: ["ShiftLeft", "ShiftRight"], [THRU]: ["KeyR", "KeyI"], [SWITCH]: ["KeyF", "KeyO"] }, pad: { [A]: [1], [B]: [0], [C]: [2], [RUN]: [5, 7], [THRU]: [3], [SWITCH]: [4] } }
  : { keys: { [A]: ["Space"], [B]: ["KeyE", "KeyJ"], [C]: ["KeyQ", "KeyK"], [RUN]: ["ShiftLeft", "ShiftRight"] }, pad: { [A]: [0], [B]: [2], [C]: [1], [RUN]: [5, 7] } };
const PRESS = new Set(Object.entries(BTN.keys).flatMap(([bit, codes]) => (Number(bit) === RUN ? [] : codes)));
const bitsOf = (map, on) => Object.entries(map).reduce((k, [bit, list]) => (list.some(on) ? k | Number(bit) : k), 0);
const NONE = "—";
/** Bowling's stick: left and right only (you line up across the approach; there's no walking up or down the lane). */
const LINE_UP = { keys: "A D", pad: "L-stick ◀ ▶", touch: "Stick ◀ ▶" };
const firstWord = (t) => (t ?? NONE).replace(/\s*\(.*?\)/g, "").trim();
/** A touch button's label: the action, short enough for the button (its full name is its tooltip). */
// (a round button holds about seven letters a line: the pitches go by their short names, never broken mid-word)
const PAD_SHORT = { Fastball: "Fast", Curveball: "Curve", Changeup: "Change", "Power swing": "Power" };
/** What moving does now, and with what: baseball's stick or mouse aims the bat or the pitch, and does nothing in between. */
function moving() {
  if (!plate) return [SPORT === "bowling" ? LINE_UP[S.input] : GLYPH[S.input].move, R.SPORT.move ?? "Move"];
  const a = actions();
  return [S.input === "keys" && !SEE.on ? "Mouse or WASD" : GLYPH[S.input].move, a.A === "Swing" ? "Aim the bat" : a.A === "Fastball" ? "Aim the pitch" : ""];
}
const label = (t) => (PAD_SHORT[t] ?? (t === "Tap: pass · Hold: shoot" ? "Pass/\u200bShoot" : t?.startsWith("Hold: power") ? "Bowl" : t === "Aim left" ? "◀ Aim" : t === "Aim right" ? "Aim ▶" : firstWord(t).length > 9 ? firstWord(t).split(" ")[0] : firstWord(t)));
/** What A, B, C and Run do now: the sport's help, read for the moment (with the ball or without, batting or pitching, the huddle or the play). */
function actions(s = S.snap) {
  const H = R.SPORT.help, part = (t, k) => (t && t !== NONE ? t.split(" · ")[k] ?? t.split(" · ")[0] : NONE), me = S.idx, mine = mySide();
  if (!s) return { A: part(H.A, 0), B: part(H.B, 0), C: part(H.C, 0), RUN: H.RUN ?? NONE };
  if (SPORT === "football") {
    const off = s.o === mine, caller = S.calls?.mine;
    if (s.ph === "pre") return off ? { A: caller ? "Snap" : NONE, B: caller ? "Next play" : NONE, C: NONE, RUN: NONE } : { A: NONE, B: caller ? "Next defense" : NONE, C: NONE, RUN: NONE };
    if (s.ph !== "play") return { A: NONE, B: NONE, C: NONE, RUN: NONE };
    if (s.held === me) return s.tg?.[String(S.you)] !== undefined ? { A: "Throw", B: "Next receiver", C: NONE, RUN: "Sprint" } : { A: "Juke", B: NONE, C: "Stiff arm", RUN: "Sprint" };
    return off ? { A: NONE, B: NONE, C: NONE, RUN: "Sprint" } : { A: "Dive tackle", B: "Switch player", C: NONE, RUN: "Sprint" };
  }
  if (SPORT === "hoops") {
    if (s.ph === "ft") return { A: "Hold, let go: free throw", B: NONE, C: NONE, RUN: NONE };
    if (s.ph === "inbound") return s.ib?.[0] === me ? { A: "Throw it in", B: NONE, C: NONE, RUN: NONE } : { A: NONE, B: NONE, C: NONE, RUN: "Sprint" };
    return s.o >= 0 && s.o === me
      ? { A: "Tap: pass · Hold: shoot", B: "Pass", C: "Spin move", RUN: "Sprint (dunk close in)" }
      : { A: "Steal", B: "Switch player", C: "Block", RUN: "Sprint" };
  }
  if (SPORT === "bowling") return bowlReady(s) ? { A: "Hold: power · let go: bowl", B: "Aim right", C: "Aim left", RUN: NONE } : { A: NONE, B: NONE, C: NONE, RUN: NONE };
  if (SPORT === "slugger") {
    if (s.bat === me && s.ph !== "switch") return { A: "Swing", B: "Bunt", C: "Power swing", RUN: NONE };
    return s.pt === me && s.ph !== "play" && s.ph !== "switch" ? { A: "Fastball", B: "Curveball", C: "Changeup", RUN: "Slider" } : { A: NONE, B: NONE, C: NONE, RUN: NONE };
  }
  if (SPORT === "soccer") {
    const no = { A: NONE, B: NONE, C: NONE, RUN: NONE, THRU: NONE, SWITCH: NONE };
    if (s.ph === "dead" && s.rs) {
      if (s.rs[0] !== me || !s.rs[1]) return { ...no, RUN: "Sprint" };
      return s.rs[3] === "penalty" ? { ...no, A: "Shoot (hold, let go in the green)" } : { ...no, B: "Pass", C: "Lob", ...(s.rs[3] === "free" ? { A: "Shoot (hold, let go in the green)" } : {}) };
    }
    if (s.ph !== "play") return no;
    if (s.o === me || s.o < 0) return { A: "Shoot (hold, let go in the green)", B: "Pass", THRU: "Through ball", C: "Lob", RUN: "Sprint", SWITCH: NONE };
    const ours = S.live?.roster[s.o]?.side === mine;
    return ours ? { ...no, B: "Call for it", RUN: "Sprint" } : { A: "Tackle", B: "Switch (hold: chase the ball)", C: "Slide tackle", RUN: "Sprint", THRU: NONE, SWITCH: "Next player" };
  }
  if (["hockey", "hoops"].includes(SPORT)) {
    const k = s.o === me ? 0 : 1;
    return { A: part(H.A, k), B: part(H.B, k), C: part(H.C, k), RUN: H.RUN ?? NONE };
  }
  return { A: part(H.A, 0), B: part(H.B, 0), C: part(H.C, 0), RUN: H.RUN ?? NONE };
}
/** Baseball, while it's neither your pitch nor your at-bat: what's on. */
function waitingFor(s = S.snap) {
  if (!s || s.ph === "switch") return "The sides change over";
  const up = S.live?.roster[s.bat], on = S.live?.roster[s.pt];
  if (s.ph === "play" || !up) return "The ball's in play";
  return (s.top ? 1 : 0) === mySide() ? `${up.name} is at bat` : `${on?.name ?? "Your pitcher"} is pitching`;
}
let hudKey = "";
/** The control hints (and the touch buttons' labels) for what each button does now; redrawn only when that changes. */
function hud() {
  if (S.room?.phase !== "live") return;
  const c = S.calls?.c, canCall = Boolean(c && S.calls.mine && (c.open || c.any));
  const arm = byHand() ? createHands.say(SPORT, S.snap, S.idx, mySide(), sideOf) : null;
  const a = arm != null ? { A: NONE, B: NONE, C: NONE, RUN: NONE } : actions(), [mover, moves] = moving(), key = (arm ?? "") + S.input + JSON.stringify(a) + canCall + moves + (plate ? S.snap?.ph === "play" : "");
  if (key === hudKey) return;
  hudKey = key;
  const g = GLYPH[S.input]; // (in VR the screen puts your controllers' names on them: vr/screen.js)
  if (el.hints) {
    const chip = (k, t) => (t && t !== NONE ? h("span.sp-key", { title: R.SPORT.help[k] ?? "" }, h("kbd", {}, g[k]), firstWord(t)) : "");
    el.hints.replaceChildren(moves ? h("span.sp-key", {}, h("kbd", {}, mover), moves) : plate && !arm ? h("span.sp-key", {}, waitingFor()) : "", arm ? h("span.sp-key", {}, h("kbd", {}, "🙌"), arm) : "", chip("A", a.A), ...(SPORT === "bowling" ? [chip("C", a.C), chip("B", a.B)] : [chip("B", a.B), chip("THRU", a.THRU), chip("C", a.C), chip("SWITCH", a.SWITCH)]), chip("RUN", a.RUN), cam ? h("span.sp-key", {}, h("kbd", {}, S.input === "pad" ? "R3" : "V"), "Camera") : "", cam ? h("span.sp-key", {}, h("kbd", {}, S.input === "pad" ? "R-stick ▲▼" : "Scroll"), "Zoom") : "", canCall ? h("span.sp-key", {}, h("kbd", {}, SEE.words ? "Point" : S.input === "pad" ? "D-pad" : "1–9"), c.open ? "Call · " : "Change plan", c.open ? h("kbd", {}, g.go) : "", c.open ? c.go : "") : "");
  }
  for (const [k, b] of Object.entries(el.pad ?? {})) {
    const t = a[k], off = !t || t === NONE;
    b.querySelector("span").textContent = off ? "" : label(t);
    b.classList.toggle("off", off);
    b.setAttribute("aria-label", off ? `${g[k]}: nothing to do right now` : `${g[k]}: ${t}`);
    b.title = off ? "Nothing to do right now" : t;
  }
}
let toastT = 0, popT = 0;
function toast(text) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.toast.hidden = true), 3600);
}
function pop(text) {
  if (S.over) return; // (the last ball's call under the results sheet: the sheet says it)
  el.pop.textContent = text;
  el.pop.classList.add("on");
  clearTimeout(popT);
  popT = setTimeout(() => el.pop.classList.remove("on"), 1600);
}
const sendling = (color) => {
  const sp = document.createElement("span");
  sp.className = "gf-sendling";
  sp.innerHTML = `<svg viewBox="0 0 40 46" width="34" height="40" aria-hidden="true"><ellipse cx="20" cy="27" rx="15" ry="18" fill="${color}"/><ellipse cx="14" cy="23" rx="4" ry="5" fill="#fff"/><ellipse cx="26" cy="23" rx="4" ry="5" fill="#fff"/><circle cx="15" cy="24" r="2" fill="#101a06"/><circle cx="27" cy="24" r="2" fill="#101a06"/><path d="M14 33q6 5 12 0" stroke="#101a06" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
  return sp;
};
// (every sport at its pros' own numbers: 11 a side, nine in the field … tennis in singles or doubles)
const sizeLabel = (n) => (SPORT === "tennis" ? ["", "Singles", "Doubles"][n] : R.SPORT.turns ? `${n} a side` : `${n} v ${n}`);
const sizeSel = (value, onchange, disabled = false) => {
  if (R.SPORT.sizes[0] === R.SPORT.sizes[1]) return h("span.gf-dim", {}, sizeLabel(R.SPORT.real));
  const s = h("select.sp-sel", { "aria-label": "Players a side", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(Number(e.target.value)) });
  for (let n = R.SPORT.sizes[0]; n <= R.SPORT.sizes[1]; n++) s.append(h("option", { value: n, ...(n === value ? { selected: "" } : {}) }, sizeLabel(n)));
  return s;
};
const levelSel = (value, onchange, disabled = false) => {
  const s = h("select.sp-sel", { "aria-label": "The NPCs' level", ...(disabled ? { disabled: "" } : {}), onchange: (e) => onchange(e.target.value) });
  for (const id of LEVEL_IDS) s.append(h("option", { value: id, ...(id === value ? { selected: "" } : {}) }, `${LEVELS[id].name} NPCs`));
  return s;
};

function draw() {
  const Rm = S.room;
  playing(Rm?.phase === "live" && !S.over); // (no refresh onto a new build in the middle of it: engine/update.js)
  if (!S.live || S.over) bug.set(null);
  if (SPORT === "bowling" && (!S.live || S.over)) (el.card.hidden = true), (cardKey = ""), alley?.card(F.n, null);
  drawCalls();
  if (S.over) return drawOver();
  el.call.hidden = !(Rm?.phase === "live" && (SPORT === "football" || SPORT === "hoops"));
  if (Rm?.phase === "live") return drawMatch();
  if (Rm) return drawRoom(Rm);
  drawLobby();
}
function card(...kids) {
  el.screen.replaceChildren(h("div.gf-lobby", {}, h("div.gf-lobby-card.gf-panel", {}, ...kids)));
}
/** A lobby or a ready room: a head, panes side by side (tabs on a phone) and a foot that stays in view (engine/lobbycard.js). */
const sheet = (o) => mountCard(el.screen, o);

let board = null, span = "all"; // (the board's span: today, this week or all time: results/rank.js SPANS)
/** The board beside the results (results/sheet.js): this sport's, all time, as the server has it with this match on it. */
function resultsBoard() {
  const bowling = SPORT === "bowling";
  return {
    title: bowling ? "🏆 Best games · all time" : "🏆 Most wins · all time",
    empty: "No games on the board yet: Send IDs who play go on it.",
    rows: fetch(`/api/rh/meta/sports${NET}${NET ? "&" : "?"}span=all`, { credentials: "same-origin" })
      .then((r) => r.json())
      .then((b) => (b.boards?.[SPORT] ?? []).map((r) => ({ name: r.name, value: bowling ? `${r.best}` : `${r.won} win${r.won === 1 ? "" : "s"}`, you: !S.guest && r.name === S.name }))),
  };
}
function loadBoard() {
  fetch(`/api/rh/meta/sports${NET}${NET ? "&" : "?"}span=${span}`, { credentials: "same-origin" })
    .then((r) => r.json())
    .then((b) => ((board = b), !S.room && drawLobby()))
    .catch(() => {});
}
function drawLobby() {
  const err = (el.lobbyErr = h("p.gf-dim.gf-err", { "aria-live": "assertive" }));
  const note = h("p.gf-dim", { "aria-live": "polite" }, "Got a Fren's code? Type it and tap Join. Or start a party and send them its code.");
  const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", value: asked });
  const join = () => {
    const c = norm(code.value);
    if (c.length !== CODE_LEN) return (err.textContent = CODE_WORDS);
    if (!S.connected) return (err.textContent = "Connecting… try again in a moment.");
    send({ op: "join", code: c, sport: SPORT });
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
    join();
  };
  let size = R.SPORT.real, level = "pro";
  const solo = () => (S.connected ? ((lastSolo = { sport: SPORT, size, level }), send({ op: "solo", sport: SPORT, size, level })) : (err.textContent = "Connecting… try again in a moment."));
  const start = () => (S.connected ? send({ op: "new", sport: SPORT, size, level }) : (err.textContent = "Connecting… try again in a moment."));
  // bowling: each Send ID's best game; every other sport: the most wins (only matches played to their end)
  const bowling = SPORT === "bowling";
  const rows = (board?.boards?.[SPORT] ?? []).map((r) => h("li", {}, bowling ? `${r.name} · ${r.best} (best of ${r.played} game${r.played === 1 ? "" : "s"})` : `${r.name} · ${r.won} win${r.won === 1 ? "" : "s"} in ${r.played}`));
  const tabs = h("div.gf-row", { role: "group", "aria-label": "Which board" }, SPANS.map((t) => h(`button.gf-btn.sm${span === t.id ? ".primary" : ""}`, { type: "button", "data-tip": `The board ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}`, "aria-pressed": String(span === t.id), onclick: () => ((span = t.id), loadBoard()) }, t.name)));
  // the sports' own pages are a tap away in the page Menu (☰, engine/pagemenu.js): no second list of them here
  sheet({
    id: "sport.lobby",
    head: [h("h1.gf-title", {}, `${R.SPORT.emoji} ${R.SPORT.name}`), h("p.gf-dim", {}, `${R.SPORT.blurb}. NPCs fill every empty place.`)],
    panes: [
      {
        id: "play",
        label: "▶ Play",
        kids: [
          asked ? h("div.gf-box.gf-invite", {}, h("h2", {}, `You're invited to party ${asked}`), h("button.gf-btn.primary", { type: "button", "data-tip": "Join the party you were invited to", title: `Join your Fren's party ${asked}`, onclick: () => (code.value = asked, join()) }, `👥 Join party ${asked}`)) : "",
          h("div.gf-box", {}, h("h2", {}, "🤖 Play vs NPCs"), h("div.gf-row", {}, sizeSel(size, (n) => (size = n)), levelSel(level, (v) => (level = v)), h("button.gf-btn.primary", { type: "button", "data-tip": "Start a match against NPC players now", title: "Start a match against NPCs now", onclick: solo }, "▶ Play now"))),
          h("div.gf-box.gf-partybox", {}, h("h2", {}, "👥 Play with Frens"), h("div.gf-row", {}, code, h("button.gf-btn", { type: "button", "data-tip": "Join the party with this code", title: "Join the party with this code", onclick: join }, "Join"), h("span.gf-dim", {}, "or"), h("button.gf-btn", { type: "button", "data-tip": "Start a party and get a code to share", title: "Make a party and get a code to send your Frens", onclick: start }, "＋ Start a party")), h("p.gf-dim", {}, PARTY_LINE), note),
          err,
        ],
      },
      {
        id: "board",
        label: "🏆 Board",
        kids: [h("div.gf-box", {}, h("h2", {}, bowling ? "🏆 Best games" : "🏆 Most wins"), tabs, rows.length ? h("ol.gf-board", {}, rows) : h("p.gf-dim", {}, span === "all" ? "No games played to the end yet: Send IDs who play go on the board." : `Nobody on it ${span === "today" ? "today" : "this week"} yet.`))],
      },
    ],
    foot: [h("a.gf-btn", { href: "/world", "data-tip": "Leave and go back to Sendy Universe", title: "Back to the 3D world" }, "← Back to the Universe")],
  });
}
// --- the ready room: the lineup, and what the party plays for ------------------------------------------------------
let lineup = null; // one renderer for the room card's Sendlings, made with the first and kept across its redraws
// what the party plays for: the same box in every game (party/stakes.js)
const stk = createStakeBox({ set: (kind, amount) => send({ op: "stake", kind, amount }), locked: () => send({ op: "locked", ready: true }), redraw: () => S.room && draw(), toast });
const stakeView = (Rm, me, host) => ({ stake: Rm.stake, stakes: Rm.stakes, host, guest: S.guest, blocked: S.stakesBlocked, inn: Boolean(me?.locked), lockers: Rm.members.filter((p) => p.locked).length, code: Rm.code });

function drawRoom(Rm) {
  const me = Rm.members.find((p) => p.id === S.you), host = Rm.host === S.you;
  const say = h("p.gf-dim", { "aria-live": "polite" });
  const side = (s) => {
    const ms = Rm.members.filter((p) => p.side === s);
    return h(
      `div.gf-box.sp-side.${s ? "away" : "home"}`,
      {},
      h("h3", {}, `${s ? "Away" : "Home"} · ${ms.length} of ${Rm.size}`),
      h("ul.gf-room", {}, ...ms.map((p) => h("li", {}, sendling(COLORS[Rm.members.indexOf(p) % COLORS.length]), h("span.gf-room-name", {}, `${p.id === S.you ? `${p.name} (you)` : p.name}${p.id === Rm.host ? " · host" : ""}`, p.sendId ? h("small.sp-sendid", {}, ` Send ID #${p.sendId}`) : h("small.sp-sendid", {}, " guest")), h(`span.gf-room-state${p.away ? ".away" : p.ready ? ".ok" : ""}`, {}, p.away ? "Reconnecting…" : p.ready ? "✓ Ready" : staked && !p.locked ? "Not locked in" : "Not ready yet")))),
      ms.length < Rm.size ? h("p.sp-npc", {}, `${Rm.size - ms.length} NPC${Rm.size - ms.length > 1 ? "s" : ""} fill the rest`) : "",
    );
  };
  const staked = Rm.stake && Rm.stake.kind !== "free";
  const stake = stakeView(Rm, me, host);
  const waiting = Rm.members.filter((p) => !p.ready || p.away).map((p) => (p.id === S.you ? "you" : p.name));
  sheet({
    id: "sport.room",
    head: [
      h("div.gf-row", {}, h("h1.gf-title", {}, `${R.SPORT.emoji} Your party`), h("span.gf-code-big", { "aria-label": `Party code ${Rm.code.split("").join(" ")}` }, Rm.code), h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", title: "Copy the code to send to your Frens", onclick: () => copyCode(Rm.code, (t) => (say.textContent = t)) }, "📋 Copy code"), inviteButton(Rm.code, { className: "gf-btn sm" }), lockOf({ locked: Rm.locked, host, onLock: (on) => send({ op: "lock", on }) })),
      h("p.gf-dim.gf-aside", {}, `Frens join with the code, up to ${Rm.size} a side. The match starts when everyone here is ready.`),
      say,
    ],
    panes: [
      { id: "players", label: "👥 Players", kids: [(lineup ??= createLineup()).el, h("div.sp-sides", {}, side(0), side(1)), host && Rm.stakes && !staked ? h("p.gf-dim.stk-where", {}, "⚡ Play for Send Power: pick it in ⚙️ Match.") : ""] },
      {
        id: "match",
        label: "⚙️ Match",
        kids: [
          h("div.gf-box", {}, h("h3", {}, "The match"), h("div.gf-row", {}, sizeSel(Rm.size, (n) => send({ op: "set", size: n }), !host), levelSel(Rm.level, (v) => send({ op: "set", level: v }), !host), host ? "" : h("span.gf-dim", {}, "(the host picks)")), R.calls ? h("p.gf-dim", {}, `Each team's first player calls its ${SPORT === "football" ? "plays" : "game plan"} (📋 in the match).`) : "", Rm.last ? h("p.gf-dim", {}, `Last game: ${Rm.last.line}`) : ""),
          stk.box(stake),
        ],
      },
    ],
    foot: [
      h("p.gf-dim", { "aria-live": "polite" }, waiting.length ? `Waiting for ${waiting.join(", ")} to ${staked ? "lock in and be ready" : "be ready"}.` : staked && Rm.members.length < 2 ? "You're in. Share the code with a Fren to play." : "Everyone's ready: starting…"),
      !staked || me?.locked
        ? h("button.gf-btn.primary.gf-ready", { type: "button", "data-tip": "Tell the party you are ready to play", title: "The match starts when everyone in the party is ready", "aria-pressed": String(Boolean(me?.ready)), onclick: () => send({ op: "ready", ready: !me?.ready }) }, me?.ready ? "✓ Ready · tap to undo" : "✋ I'm ready")
        : (stk.button(stake) ?? ""), // (locking in is the card's main action: then you're ready)
      h("button.gf-btn", { type: "button", "data-tip": "Change to the other team", title: "Play for the other team", onclick: () => send({ op: "side", side: me?.side ? 0 : 1 }) }, `Switch to ${me?.side ? "Home" : "Away"}`),
      h("button.gf-btn", { type: "button", "data-tip": "Leave the party and go back to the lobby", title: "Leave this party", onclick: () => send({ op: "leave" }) }, "Leave party"),
    ],
  });
  lineup.set(Rm.members, S.you);
}
function drawMatch() {
  el.callsBtn = h("button.gf-btn.sm", { type: "button", "data-tip": "Show or hide the call card", title: "The call card: your play, formation or game plan", "aria-label": "Show the call card", hidden: S.calls?.c ? null : "", onclick: () => ((S.callsOpen = !S.callsOpen), (S.callsShut = !S.callsOpen), drawCalls()) }, "📋");
  el.hints = S.input === "touch" ? null : h("div.sp-keys", { "aria-label": "Controls" });
  el.pad = null;
  el.cam = cam ? camTools() : null;
  el.screen.replaceChildren(
    el.cam ?? "",
    h("div.sp-tools", {}, el.callsBtn, h("button.gf-btn.sm", { type: "button", onclick: () => confirmLeave(), "data-tip": "Leave the match", title: "Leave the match (an NPC plays on in your place)", "aria-label": "Leave the match" }, "✕")),
    S.input === "touch" ? touchPad() : el.hints,
  );
  hudKey = "";
  hud();
  drawCalls();
}
// --- soccer's cameras (meta/sports/soccer-cam.js): five angles and a zoom, kept on this device ----------------------------
const CAM_KEY = "send.soccer.cam";
const cam = SPORT !== "soccer" ? null : (() => {
  let was = null;
  try {
    was = JSON.parse(localStorage.getItem(CAM_KEY) ?? "null");
  } catch {}
  return { view: viewAt(was?.view).id, zoom: zoomBy(Number(was?.zoom)) };
})();
function setCam(view, zoom) {
  if (!cam) return;
  const was = cam.view;
  cam.view = viewAt(view).id;
  cam.zoom = zoomBy(zoom);
  try {
    localStorage.setItem(CAM_KEY, JSON.stringify(cam));
  } catch {}
  if (cam.view !== was) toast(`🎥 ${viewAt(cam.view).name}: ${viewAt(cam.view).tip}`);
  const v = viewAt(cam.view), b = el.cam?.querySelectorAll("button");
  if (!b) return;
  b[0].querySelector("span").textContent = v.name;
  b[0].setAttribute("aria-label", `Camera: ${v.name}. Change the angle`);
  b[1].disabled = cam.zoom <= ZOOM.min;
  b[2].disabled = cam.zoom >= ZOOM.max;
}
const turnCam = () => setCam(nextView(cam.view).id, cam.zoom), zoomCam = (n) => setCam(cam.view, zoomBy(cam.zoom, n));
function camTools() {
  const v = viewAt(cam.view), btn = (tip, label, on, ...kids) => h("button.gf-btn.sm", { type: "button", "data-tip": tip, title: tip, "aria-label": label, onclick: (e) => (on(), e.currentTarget.blur()) }, ...kids);
  const g = h("div.sp-cam", { role: "group", "aria-label": "The camera" },
    btn(`Change the camera angle (V): ${VIEWS.map((x) => x.name).join(", ")}`, `Camera: ${v.name}. Change the angle`, turnCam, "🎥 ", h("span", {}, v.name)),
    btn("Zoom out (− or scroll)", "Zoom out", () => zoomCam(-1), "−"),
    btn("Zoom in (+ or scroll)", "Zoom in", () => zoomCam(1), "+"));
  g.children[1].disabled = cam.zoom <= ZOOM.min;
  g.children[2].disabled = cam.zoom >= ZOOM.max;
  return g;
}
if (cam) {
  addEventListener("wheel", (e) => {
    if (S.room?.phase !== "live" || S.over || e.target.closest?.(".sp-calls, .gf-panel, dialog")) return;
    e.preventDefault();
    setCam(cam.view, cam.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0022));
  }, { passive: false });
  // a pinch on the pitch (two fingers that aren't on the stick or a button)
  const on = new Map();
  let from = 0, zoom0 = 1;
  const gap = () => {
    const [p, q] = [...on.values()];
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  };
  canvas.addEventListener("pointerdown", (e) => e.pointerType === "touch" && (on.set(e.pointerId, [e.clientX, e.clientY]), on.size === 2 && ((from = gap()), (zoom0 = cam.zoom))));
  canvas.addEventListener("pointermove", (e) => on.has(e.pointerId) && (on.set(e.pointerId, [e.clientX, e.clientY]), on.size === 2 && from > 20 && setCam(cam.view, (zoom0 * gap()) / from)));
  for (const k of ["pointerup", "pointercancel", "pointerleave"]) canvas.addEventListener(k, (e) => on.delete(e.pointerId));
}
/** What is out of the picture has a pointer at the screen's edge: the ball, and you. */
const find = cam ? { ball: h("div.sp-find.ball", { hidden: "" }, h("b", {}, "⚽"), h("i")), you: h("div.sp-find.you", { hidden: "" }, h("b", {}, "You"), h("i")) } : null;
if (find) plates.append(find.ball, find.you);
const spot = new THREE.Vector3();
function findFrame(me) {
  const live = S.live && !S.over && !intro && !SEE.on && !view?.replaying(FIELD), touchy = S.input === "touch"; // (in VR you look round yourself)
  const m = { top: 78, right: 34, bottom: touchy ? 226 : 84, left: 34 };
  const put = (e, at) => {
    const to = at ? edgeAt(at.project(seeing(camera)), innerWidth, innerHeight, m) : null;
    if (e.hidden !== !to) e.hidden = !to;
    if (!to) return;
    e.style.transform = `translate3d(${Math.round(to.x)}px, ${Math.round(to.y)}px, 0) translate(-50%, -50%)`;
    e.lastChild.style.transform = `rotate(${to.a.toFixed(2)}rad) translateX(26px)`;
  };
  const b = live ? view?.ballAt(FIELD) : null;
  put(find.ball, b ? spot.copy(b) : null);
  put(find.you, live && me ? spot.set(me.x, 1, me.z) : null);
}

/** The way you play changed (a key, a pad, a finger): the hints and the buttons follow. */
function inputIs(mode) {
  if (SEE.on) mode = "keys"; // (in VR the hints name your controllers' buttons: glyphs())
  if (S.input === mode) return;
  S.input = mode;
  if (S.room?.phase === "live") drawMatch();
}
// into VR and out of it: the hints change names
for (const ev of ["vr:on", "vr:off"])
  addEventListener(ev, () => {
    S.input = ev === "vr:on" || !coarse ? "keys" : "touch";
    if (S.room?.phase === "live") drawMatch();
  });
function confirmLeave() {
  if (S.room?.solo || confirm("Leave the match? An NPC plays on in your place.")) send({ op: "leave" });
}
function drawOver() {
  const res = S.over, side = S.room?.members.find((p) => p.id === S.you)?.side ?? 0;
  const won = res.winner === -1 ? "A draw" : res.winner === side ? "You win! 🏆" : "You lose";
  const st = S.overStakes;
  const mine = st && S.sendId ? st.winners.includes(S.sendId) : false;
  const paid = !st ? "" : `${stakesSummary(st).line}${st.state === "settled" && !st.tie && mine ? ` · you get ${amountOf(st.kind, st.share)}` : ""}`;
  card(
    h("h1.gf-title", {}, `${R.SPORT.emoji} ${won}`),
    h("p", {}, res.line),
    S.overBark ? h("p.sp-bark", {}, `💬 ${S.overBark.name}: “${S.overBark.text}”`) : "",
    SPORT === "bowling" && res.card ? cardEl(cardRows(res.card, -1), { frame: -1 }) : "",
    paid ? h("p.stk-now", {}, paid) : "",
    h("p.gf-dim", {}, S.room?.solo ? "Back to the lobby in a moment." : S.again ? "You're in for the rematch: it starts as soon as everyone taps Play again." : "Back to your party's room in a moment, for a rematch."),
    h("div.gf-row", {}, S.room?.solo ? h("button.gf-btn.primary", { type: "button", "data-tip": "Close this and go back to the lobby", title: "Back to the lobby", onclick: () => send({ op: "leave" }) }, "OK") : ""),
  );
}

// --- your stick and buttons: keys, a pad, or touch ------------------------------------------------------------------
const keys = new Set();
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  keys.add(e.code);
  if (S.room?.phase !== "live") return;
  inputIs("keys");
  if (!e.repeat) sendInput(true), pressed(PRESS.has(e.code));
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  if (cam && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.code === "KeyV" && !e.repeat) turnCam();
    else if (e.code === "Equal" || e.code === "NumpadAdd") zoomCam(1);
    else if (e.code === "Minus" || e.code === "NumpadSubtract") zoomCam(-1);
    else if (e.code === "Digit0") setCam(cam.view, 1);
  }
  // the call card: 1–9 picks, Enter says ready (not while a button on the page has the focus: Enter presses that)
  if ((S.calls?.c?.open || S.calls?.c?.any) && /^Digit[1-9]$/.test(e.code)) pickCall(Number(e.code.slice(5)) - 1);
  if (S.calls?.c?.open && e.code === "Enter" && !(document.activeElement instanceof HTMLButtonElement)) send({ op: "call", kind: "go" });
});
addEventListener("pointerdown", (e) => (S.room?.phase === "live" && pressed(false), e.pointerType === "touch" && S.room?.phase === "live" && inputIs("touch")), { passive: true });
/** A fresh press: a button's pulses your athlete's ring at once (the athlete answers from the server a moment later); any press ends a replay. */
function pressed(button) {
  if (button) view?.tap(FIELD, S.idx);
  if (view?.replaying(FIELD) && performance.now() - replayAt > 400) view.stopReplay(FIELD);
}
addEventListener("keyup", (e) => (keys.delete(e.code), S.room?.phase === "live" && sendInput(true)));
addEventListener("blur", () => keys.clear());
const touch = { x: 0, y: 0, k: 0 };
function touchPad() {
  const knob = h("i"), stick = h(`div.sp-stick${SPORT === "bowling" ? ".flat" : ""}`, { "aria-hidden": "true" }, knob);
  let id = null;
  const at = (e) => {
    const r = stick.getBoundingClientRect(), dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = SPORT === "bowling" ? 0 : (e.clientY - (r.top + r.height / 2)) / (r.height / 2), l = Math.max(1, Math.hypot(dx, dy));
    touch.x = dx / l;
    touch.y = -dy / l;
    knob.style.transform = `translate(${(dx / l) * 38}px, ${(dy / l) * 38}px)`;
  };
  stick.onpointerdown = (e) => ((id = e.pointerId), stick.setPointerCapture(id), at(e));
  stick.onpointermove = (e) => e.pointerId === id && at(e);
  stick.onpointerup = stick.onpointercancel = () => ((id = null), (touch.x = touch.y = 0), (knob.style.transform = ""));
  // the same four buttons in the same places in every sport: each says what it does now, a dimmed one does nothing now
  const btn = (bit, cls, letter) => {
    const b = h(`button.${cls}`, { type: "button", "data-tip": `Touch button ${letter}: does the action shown on it` }, h("b", {}, letter), h("span"));
    b.onpointerdown = (e) => (e.preventDefault(), (touch.k |= bit), b.classList.add("on"), sendInput(true), view?.tap(FIELD, S.idx));
    b.onpointerup = b.onpointercancel = b.onpointerleave = () => ((touch.k &= ~bit), b.classList.remove("on"), sendInput(true));
    return b;
  };
  el.pad = { B: btn(B, "b", "B"), C: btn(C, "c", "C"), RUN: btn(RUN, "run", "Run"), A: btn(A, "a", "A") };
  return h("div.sp-touch", {}, stick, h("div.sp-pad", {}, ...(SPORT === "bowling" ? [el.pad.C, el.pad.B] : [el.pad.B, el.pad.C]), el.pad.RUN, el.pad.A));
}
/** The way the keys point now: [x, y], or null with none held. */
function arrows() {
  const on = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0), x = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft"), y = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown");
  return x || y ? [x, y] : null;
}
// baseball's mouse: it aims, and its button swings or winds up a fastball (the other pitches are on the keys)
let click = 0;
if (plate) {
  const field = (e) => e.pointerType === "mouse" && !SEE.on && S.room?.phase === "live" && !S.over && !e.target.closest?.("button, a, input, select, dialog, .gf-panel, .sp-tools");
  addEventListener("pointermove", (e) => field(e) && plate.point(e.clientX, e.clientY), { passive: true });
  addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !field(e)) return;
    inputIs("keys"), plate.point(e.clientX, e.clientY);
    (click = A), sendInput(), view?.tap(FIELD, S.idx);
  });
  for (const ev of ["pointerup", "pointercancel", "blur"]) addEventListener(ev, () => click && ((click = 0), S.room?.phase === "live" && sendInput()));
}
const look = new THREE.Vector3();
let padWas = [];
function input() {
  const pad = navigator.getGamepads?.()[0];
  let mx = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0) + touch.x;
  // (bowling: W, S and the stick's up and down do nothing: you can't walk up or down the lane)
  let my = SPORT === "bowling" ? 0 : (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) + touch.y;
  let k = touch.k | click | bitsOf(BTN.keys, (code) => keys.has(code));
  if (pad) {
    if (Math.hypot(pad.axes[0], pad.axes[1]) > 0.2) (mx += pad.axes[0]), (my -= SPORT === "bowling" ? 0 : pad.axes[1]);
    k |= bitsOf(BTN.pad, (i) => pad.buttons[i]?.pressed);
    if (k || Math.hypot(pad.axes[0], pad.axes[1]) > 0.4) inputIs("pad");
    // the call card on a pad: the D-pad's ◀ ▶ and ▲ ▼ step through its first and second kinds, Ⓨ says ready
    const now = pad.buttons.map((b) => Boolean(b?.pressed)), was = padWas;
    padWas = now;
    const hit = (i) => now[i] && !was[i];
    if (hit(14)) cycleCall(0, -1);
    if (hit(15)) cycleCall(0, 1);
    if (hit(12)) cycleCall(1, -1);
    if (hit(13)) cycleCall(1, 1);
    if (hit(3) && S.calls?.c?.open) send({ op: "call", kind: "go" });
    // the camera: the right stick pressed in for the next angle, up and down for the zoom
    if (cam && hit(11)) turnCam();
    if (cam && hit(10)) setCam(cam.view, cam.zoom >= ZOOM.max ? ZOOM.min : zoomBy(cam.zoom, 1)); // (in a notch a press; from the closest, back out)
    if (cam && Math.abs(pad.axes[3] ?? 0) > 0.3) cam.zoom = zoomBy(cam.zoom * (1 - pad.axes[3] * 0.02));
  }
  const l = Math.hypot(mx, my);
  if (l > 1) (mx /= l), (my /= l);
  // (a playtest drives a player in the field's frame: sendSports.steer = () => ({ x, z, k }))
  const steer = hookOf("sendSports")?.steer?.(); // (a test server only: testhooks.js)
  if (steer) k = steer.k | 0;
  // baseball: what you do with the bat and the ball is worked out here (baseball.js), and told with your input
  if (plate && !hands?.on) k = plate.buttons(k, mx, my);
  // basketball's gauge times your hold of A here, as you press it; letting go sends how long (the server checks it)
  let ha;
  // (bowling's meter starts when it's your ball: a press held before then counts from that moment, as the server's does)
  if (plate) G.down = 0;
  else if (k & A && !G.down && (SPORT !== "bowling" || bowlReady())) G.down = performance.now();
  else if (!(k & A) && G.down) {
    ha = Math.round(performance.now() - G.down) / 1000;
    G.down = 0;
    // (bowling: a tap never bowls, the meter must be held)
    if (SPORT === "bowling" && ha < R.METER.min && bowlReady()) (G.said = `Hold ${glyphs().A} to fill the meter, let go in the band`), (G.saidAt = performance.now());
  }
  if (hands?.on) {
    k = hands.keys(k, l); // (what your own arms do is no button's)
    if (hands.mask & A) (ha = undefined), (G.down = 0);
  }
  if (steer) return { x: steer.x, z: steer.z, k, ...(ha != null ? { ha } : {}) };
  // the stick turned from the camera's view into the field's frame
  camera.getWorldDirection(look);
  const ry = ST.ry + (F.frame[2] ?? 0), c = Math.cos(-ry), sn = Math.sin(-ry);
  const fx = -(look.x * c + look.z * sn), fz = -(-look.x * sn + look.z * c), yaw = Math.atan2(fx, fz);
  const x = mx * Math.cos(yaw) - my * Math.sin(yaw), z = -mx * Math.sin(yaw) - my * Math.cos(yaw);
  return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, k, ...(ha != null ? { ha } : {}) };
}
let sent = null, sentAt = 0, waiting = null, waitT = 0;
const INPUT_GAP_MS = 34; // (one input a server tick at most: under 30 a second, bursts included)
/**
 * Your stick and buttons to the server: each frame when they change (every 250 ms when they don't), and at once on a
 * press or a let-go, but never two within INPUT_GAP_MS: one inside the gap goes at its end, never dropped (the server
 * reads 40 a second per player and cuts a socket off at a flood: meta/sports.mjs, meta/frames.mjs). A let-go's hold
 * time rides until it is sent. While the socket is backed up (a stalled link), inputs wait instead of piling up.
 */
function sendInput() {
  const now = performance.now(), i = input();
  if (waiting?.ha != null && i.ha == null) i.ha = waiting.ha;
  const changed = !sent || sent.k !== i.k || Math.abs(sent.x - i.x) > 0.08 || Math.abs(sent.z - i.z) > 0.08 || i.ha != null || hands?.ready || plate?.waiting;
  if (!changed && now - sentAt < 250) return;
  const backed = Boolean(net?.backed);
  if (backed || now - sentAt < INPUT_GAP_MS) {
    waiting = i;
    if (!waitT) waitT = setTimeout(() => ((waitT = 0), S.room?.phase === "live" && sendInput()), backed ? 200 : Math.ceil(INPUT_GAP_MS - (now - sentAt)));
    return;
  }
  clearTimeout(waitT);
  waitT = 0;
  waiting = null;
  sent = i;
  sentAt = now;
  send({ op: "in", ...i, ...hands?.word(), ...plate?.word() });
}

// --- the frame: the match, the camera -------------------------------------------------------------------------------
// in VR (vr/see.js): your athlete's eyes, and the racket, bat or stick they play with
const GEAR_VR = { tennis: "racket", hockey: "stick", slugger: "bat" }[SPORT];
SEE.page = {
  me() {
    const o = S.live && !S.over && !intro && S.idx >= 0 && !view?.replaying(FIELD) ? view?.drawnAt(FIELD, S.idx) : null;
    if (!o) return null;
    // (at bat your athlete looks at the plate: from its eyes you look at the pitcher)
    const bat = SPORT === "slugger" && S.snap?.bat === S.idx && S.snap.ph !== "switch", to = bat ? fieldToWorld(F, ...R.FIELD.mound) : null;
    return { x: o.position.x, y: o.position.y + 1.5, z: o.position.z, yaw: to ? Math.atan2(o.position.x - to.x, o.position.z - to.z) : o.rotation.y + Math.PI, turn: bat ? "bat" : null, fixed: SPORT === "bowling", who: S.idx };
  },
  // (s: a serve or a pitch swung by arm is held as long as it's hard; not a swing of whoever waits for it)
  charge: () => ((S.snap?.ph === "serve" && S.snap.srv === mySide()) || (S.snap?.ph === "pitch" && S.snap.pt === S.idx) ? 0.72 : 0),
  gear: () => (GEAR_VR && S.live && !S.over && (SPORT !== "slugger" || S.snap?.bat === S.idx) ? { key: GEAR_VR, roll: GEAR_VR === "racket" ? Math.PI / 2 : 0, make: () => new THREE.Mesh(gearGeometry(GEAR_VR), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide })) } : null),
};
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), FOCUS = new THREE.Vector3();
/** Played by hand, in VR (hands.js): made with the match's first picture of your hands. */
let hands = null, handBall = null, asked1 = null; // (baseball: whose word it is where the ball is, your hands' first, else the page's)
function whoseBall() {
  if (!plate || !view || asked1 === view) return;
  (asked1 = view), view.mine(FIELD, (fr, dt, at) => handBall?.(fr, dt, at) ?? plate.ball(fr));
}
const sideOf = (i) => S.live?.roster[i]?.side ?? -1;
SEE.page.hands = createHands.plays(SPORT) ? (dt, main, off, head) => {
  if (!view || !S.live || S.over) return;
  hands ??= createHands({ sport: SPORT, rules: R, field: FIELD, F, view: plate ? { ...view, mine: (_, fn) => (handBall = fn) } : view, snd, base: () => (SPORT === "bowling" ? DECK_Y : 0.04), idx: () => S.idx, you: () => String(S.you), level: () => S.room?.level, side: mySide, sideOf, keeper: (i) => Boolean(S.live?.roster[i]?.gk), size: () => S.live?.size ?? Math.ceil((S.live?.roster.length ?? 2) / 2), flush: () => S.room?.phase === "live" && sendInput() });
  hands.step(dt, main, off, head);
} : null;
/** Your arms play this match (or will, once it's on). */
const byHand = () => Boolean(SEE.on && SEE.arms && SEE.page.hands);
let last = performance.now(), camOn = false, camKey = "";
/**
 * Where you are while nobody plays: high over the stands, turning slowly round the ground. In VR a place on the stairs among the
 * crowd, and it stays put: from out there you'd face the stadium's dark wall, and be carried round it.
 */
const BEARING = { slugger: 2.7, bowling: 2.76 }[SPORT] ?? Math.PI / 2, rest = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
let step = null;
function resting(t) {
  if (SEE.on) {
    step ??= { ...onStairs(ST, BEARING), to: SPORT === "slugger" ? fieldToWorld(F, ...R.FIELD.mound) : { x: ST.at[0], z: ST.at[1] } };
    rest.pos.set(step.x, step.y + 1.7, step.z), rest.look.set(step.to.x, 2, step.to.z);
  } else {
    const a = t * 0.06, r = ST.R * 0.95;
    rest.pos.set(ST.at[0] + Math.sin(a) * r, 34, ST.at[1] + Math.cos(a) * r), rest.look.set(ST.at[0], 2, ST.at[1]);
  }
  return rest;
}
/** The camera's lens: a sport's own angle (c.fov), or the page's; `k` of the way there. (In VR your eyes are the lens.) */
function lens(fov, k) {
  const to = SEE.on ? baseFov : fov ?? baseFov, f = camera.fov + (to - camera.fov) * k;
  if (Math.abs(f - camera.fov) < 1e-3) return;
  (camera.fov = f), camera.updateProjectionMatrix();
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return; // (the frame-rate cap leaves this one out)
  const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
  last = now;
  if (S.room?.phase === "live" && S.live) sendInput();
  whoseBall();
  view?.you(FIELD, S.live ? S.idx : -1, S.live ? S.snap?.tg?.[String(S.you)] ?? -1 : -1); // (and the mate a pass goes to now)
  view?.update(dt, t, camera);
  gaugeFrame(now, dt);
  // 3D sound: the ears on the camera, pulled to your athlete (in the stands view: the camera's)
  const me = S.live && S.idx >= 0 ? view?.athleteAt(FIELD, S.idx) : null;
  Space.listen(camera, me ? { x: me.x, y: 1.6, z: me.z } : null);
  snd.update(dt);
  stadium.update(dt, t, camera);
  const c = S.live && view ? view.camFor(FIELD, S.idx, cam ?? (plate ? { aspect: innerWidth / innerHeight, hit: plate.hitAt } : innerWidth < innerHeight ? UPRIGHT : null)) : null;
  // (another angle, or the ends changed at the break: a cut, not a swing over the top)
  if (c && c.key !== camKey) (camKey = c.key), (camOn = false);
  if (replayAt && !view?.replaying(FIELD)) (replayAt = 0), replayBadge(false);
  if (c && intro) {
    // the walk-out: the camera comes down from the stands' slow turn to the match's own, eased (a press ends it: walkOut).
    // (in VR you see it from the stairs, and are down there in a blink)
    const k = sweepK((now - intro.t0) / intro.ms), from = resting(t), down = SEE.on ? 0 : k;
    camPos.copy(from.pos).lerp(c.pos, down);
    camLook.copy(from.look).lerp(c.look, down);
    camOn = !SEE.on;
    lens(c.fov, k);
    if (k >= 1) intro = null;
  } else if (c) {
    const [go, turn] = c.ease ?? [4, 6];
    lens(c.fov, camOn ? Math.min(1, dt * go) : 1);
    camPos.lerp(c.pos, camOn ? Math.min(1, dt * go) : 1);
    camLook.lerp(c.look, camOn ? Math.min(1, dt * turn) : 1);
    camOn = true;
  } else {
    const from = resting(t);
    camPos.copy(from.pos);
    camLook.copy(from.look);
    camOn = false;
    lens(null, 1);
  }
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  if (plate?.kick && !calm() && !SEE.on) camera.rotateX(Math.sin(now * 0.097) * 0.007 * plate.kick), camera.rotateZ(Math.sin(now * 0.071) * 0.01 * plate.kick);
  const ball = view?.ballAt(FIELD) ?? null;
  venue?.size(matchSize());
  venue?.update(dt, camera, { ball, mood: S.live && !S.over ? 0.16 : 0.05 });
  cinema.update(dt, FOCUS.set(camLook.x, 0, camLook.z));
  E.render(dt);
  if (find) camera.updateMatrixWorld(), findFrame(me);
  labels.update(camera, innerWidth, innerHeight);
}
requestAnimationFrame(frame);
await breath();
draw();
connect();
loadBoard();
expose("sendSports", { S, send, scene, camera, E, cinema, venue: () => venue, view: () => view, input: () => sendInput(true), plate });
