// Send Golf, the page (/golf; UNIVERSE.md §4 "Send Golf"): the course drawn from course.js (its grass by lie, mown in
// stripes, the greens fine enough to read their slopes, ponds, bunkers, trees, flags, tee signs, the sea round it), your
// Sendling at the ball with a club and a cap, your caddy (an NPC of your choosing, in a polo, a cap and carrying the bag)
// walking with you, and the round: every swing goes to the server (game/meta/golf.mjs), which plays it and sends back
// the ball's path, drawn here as it flew. The lobby, the meter and the HUD are ui.js.
import { SEE, lightChip } from "../vr/see.js";
import { VP } from "../vr/prefs.js";
import * as THREE from "three";
import { buildCourse, BOUNDS, CORRIDOR, CUP, ROW, waterLevel } from "./course.js";
import { CLUB, playShot, powerFor, reach } from "./physics.js";
import { Zen } from "../engine/zen.js";
import { Chip } from "../meta/sounds.js";
import { Space } from "../sfx.js";
import { fileUrl, getManifest, loadGLB, loadManifest } from "../meta/assets.js";
import { createAvatar } from "../meta/avatar.js";
import { chosenLook } from "../meta/sendlings/chosen.js";
import { dressAvatar } from "../meta/sendlings/dress.js";
import { createUI } from "./ui.js";
import { showResults } from "../results/sheet.js";
import { stakesSummary } from "../results/rank.js";
import { createStakeBox } from "../party/stakes.js";
import { celebrate, warmCelebrate } from "../engine/celebrate.js";
import { golfCall } from "../engine/broadcast.js";
import { playing } from "../engine/rejoin.js";
import { cupHere } from "../party/cuppass.js";
import { golfSheet } from "../results/games.js";
import { createNature } from "./nature.js";
import { WATCH, caption, createWatch, sendGate, watchTarget } from "./watch.js";
import { expose } from "../testhooks.js";
import { createEngine } from "../meta/engine.js";
import { createCinema } from "../engine/cinema.js";
import { cinematic } from "../engine/figure.js";
import { createRibbon } from "../engine/ribbon.js";
import { createTurf } from "./turf.js";
import { HIT, STAND, TOP, swingAt } from "./swing.js";
import { createClubhead, standOf } from "./hands.js";
import { createClub, createGolfer } from "./golfer.js";
import { WIND, createBoard, createGallery, createMarker, createPin, createSpray, golfBall, golfWear } from "./props.js";
import { flag, hide, mark } from "../onpage.js";
import { breath } from "../engine/breath.js";

const Q = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "?net=testnet" : "";
  } catch {
    return "";
  }
})();
async function api(op, body = {}) {
  const r = await fetch(`/api/rh/meta/golf${Q}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status, need: j.need });
  return j;
}
/** A call again till it's answered (the link dropped, or the server is restarting for an update: your round is in its save); a refusal is thrown. */
async function apiSure(op, body, tries = 12) {
  for (let k = 0; ; k++) {
    try {
      return await api(op, body);
    } catch (e) {
      if ((e.status && e.status < 500) || k >= tries) throw e;
      await new Promise((go) => setTimeout(go, Math.min(3000, 400 * 2 ** k)));
    }
  }
}
const getBoard = (span = "all") => fetch(`/api/rh/meta/golf${Q}${Q ? "&" : "?"}span=${span}`, { credentials: "same-origin" }).then((r) => r.json());

const C = buildCourse();
const coarse = lightChip(); // (how much to build)
// (the picture is the Universe's own engine: its bloom, its quality steps, its frame pacing; the light, the sky, the
// shadows and the film's grade over it are engine/cinema.js, the look every core game shares)
const E = createEngine(document.getElementById("golf"), { quality: new URLSearchParams(location.search).get("quality") }), { canvas, renderer, scene, camera } = E;
(camera.fov = 52), (camera.near = 0.05), (camera.far = 5000);
// (the course goes up in short steps, with turns in between for the preview you watch meanwhile: engine/breath.js, engine.js until())
let stands = null;
E.until(new Promise((ok) => (stands = ok)));
const cinema = createCinema(E, { mood: "golden", reach: 60, turn: 2.6 });
cinema.setMood("golden", { sun: [-58, 31, "#ffdcae", 4.2], cover: 0.41, exposure: 1.1 });
scene.fog.far = 2700; // (late in the day: long shadows down the fairways)
await breath();
const turf = createTurf({ C, coarse });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000).rotateX(-Math.PI / 2), turf.water({ pond: false }));
sea.position.y = -6;
scene.add(sea);

// --- the ground ---------------------------------------------------------------------------------------------------
const groundMesh = turf.mesh;
scene.add(turf.blades.mesh);
// the island under it all, and every corridor at 4 m (the hole you're on comes in finer)
scene.add(groundMesh(BOUNDS.x0 - 60, BOUNDS.z0 - 60, BOUNDS.x1 + 60, BOUNDS.z1 + 60, 12, -0.25));
const corridors = [];
for (const h of C.holes) {
  await breath();
  const [z0, z1] = h.row === 0 ? [ROW[0] - 15, ROW[1] + 15] : [-ROW[1] - 15, -ROW[0] + 15];
  const m = groundMesh(h.cx - CORRIDOR / 2, z0, h.cx + CORRIDOR / 2, z1, 4, -0.02);
  scene.add(m);
  corridors.push(m);
}
let detail = null, greenMesh = null;
function detailFor(h) {
  for (const m of [detail, greenMesh]) if (m) scene.remove(m), m.geometry.dispose();
  corridors.forEach((m, k) => (m.visible = k !== h.n - 1));
  const [z0, z1] = h.row === 0 ? [ROW[0] - 15, ROW[1] + 15] : [-ROW[1] - 15, -ROW[0] + 15];
  turf.hole(h, [z0, z1]);
  detail = groundMesh(h.cx - CORRIDOR / 2, z0, h.cx + CORRIDOR / 2, z1, coarse ? 1.5 : 0.8);
  const r = Math.max(...h.spec.gs) + 4;
  greenMesh = groundMesh(h.green.x - r, h.green.z - r, h.green.x + r, h.green.z + r, coarse ? 0.3 : 0.2, 0.012);
  scene.add(detail, greenMesh);
}

// --- ponds, trees, flags, tee signs ---------------------------------------------------------------------------------
const waterMat = turf.water();
for (const h of C.holes)
  for (const w of h.water) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), waterMat);
    m.scale.set(w.rv, 1, w.ra);
    m.rotation.y = Math.atan2(w.ux, w.uz);
    m.position.set(w.x, waterLevel(h, w), w.z);
    m.receiveShadow = true;
    scene.add(m);
  }
// the Universe's own trees, shrubs, grass and wind on the course; clouds, hills, rippling water (nature.js)
const nature = await createNature({ scene, C });
const boards = [], flags = [];
for (const h of C.holes) {
  await breath();
  const g = createPin(h.n), dir = h.segs[0], board = createBoard(h), side = -6;
  g.position.set(h.pin.x, C.heightAt(h.pin.x, h.pin.z), h.pin.z);
  board.position.set(h.tee.x + dir.uz * side - dir.ux * 3, C.heightAt(h.tee.x, h.tee.z) + 1.8, h.tee.z - dir.ux * side - dir.uz * 3);
  board.rotation.y = Math.atan2(dir.ux, dir.uz) + Math.PI;
  scene.add(g, board);
  boards.push(board);
  for (const k of [-1, 1]) {
    const m = createMarker(k > 0 ? 1 : 0), x = h.tee.x + dir.uz * k * 3, z = h.tee.z - dir.ux * k * 3;
    m.position.set(x, C.heightAt(x, z), z);
    scene.add(m);
  }
  flags.push(g);
}
await breath();

// --- the ball and its trail -----------------------------------------------------------------------------------------
const ballMesh = golfBall(0.045);
scene.add(ballMesh);
const TRAIL = 90, trail = createRibbon(TRAIL, { color: "#c6f000", px: 6, tail: true, opacity: 0.95 });
scene.add(trail.mesh);
const others = new Map(); // your party's other balls: id → { ball, tag, at, fly }
const PARTY = ["#ffffff", "#36d1ff", "#ffb300", "#c6f000"];
/** A name tag over a mate's ball, the same size on screen near or far. */
function nameTag(text, color) {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 96;
  const g = cv.getContext("2d");
  g.font = "bold 44px system-ui, sans-serif";
  const w = Math.min(500, g.measureText(text).width + 56);
  g.fillStyle = "rgba(12, 8, 30, 0.85)";
  g.beginPath();
  g.roundRect((512 - w) / 2, 8, w, 80, 40);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc((512 - w) / 2 + 30, 48, 12, 0, 7);
  g.fill();
  g.fillStyle = "#ffffff";
  g.textBaseline = "middle";
  g.fillText(text, (512 - w) / 2 + 50, 50);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true, sizeAttenuation: false }));
  sp.scale.set(0.16, 0.03, 1);
  sp.renderOrder = 5;
  return sp;
}
// the pin you're playing to glows: a soft halo round its flag and a beam of light over it, seen from the tee (frame():
// both follow the hole and grow with the distance, so the pin is never lost against the trees or the sky)
function glowTexture(stops, w = 128, hgt = 128, radial = true) {
  const cv = document.createElement("canvas");
  (cv.width = w), (cv.height = hgt);
  const g = cv.getContext("2d"), gr = radial ? g.createRadialGradient(w / 2, hgt / 2, 0, w / 2, hgt / 2, w / 2) : g.createLinearGradient(0, 0, 0, hgt);
  for (const [at, c] of stops) gr.addColorStop(at, c);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, hgt);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowMat = (map) => ({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
const pinHalo = new THREE.Sprite(new THREE.SpriteMaterial(glowMat(glowTexture([[0, "rgba(255,255,255,1)"], [0.22, "rgba(255,255,255,0.6)"], [0.55, "rgba(255,255,255,0.18)"], [1, "rgba(255,255,255,0)"]]))));
// (the beam: brightest at the flag, gone by the top)
const pinBeam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ ...glowMat(glowTexture([[0, "rgba(255,255,255,0)"], [0.55, "rgba(255,255,255,0.25)"], [1, "rgba(255,255,255,0.95)"]], 4, 128, false)), side: THREE.DoubleSide }));
// (in a headset you stay where you hit it from and watch it go: a dot on the ball that never gets too small to see, the
// whole of its way behind it, and the 🚀 tag: how far it has come)
const farBall = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, "rgba(255,255,255,1)"], [0.4, "rgba(255,255,255,1)"], [0.46, "rgba(16,33,10,0.9)"], [0.54, "rgba(16,33,10,0.9)"], [0.6, "rgba(198,240,0,0.75)"], [1, "rgba(198,240,0,0)"]]), transparent: true, depthWrite: false, fog: false, toneMapped: false, sizeAttenuation: false }));
const tracer = createRibbon(240, { color: "#c6f000", px: 7, opacity: 0.85 }), fromTee = () => Boolean(SEE.on) && VP.view === "eyes";
farBall.scale.setScalar(0.028); // (its white middle: two thirds of a degree)
farBall.renderOrder = 4;
farBall.visible = tracer.mesh.visible = false;
scene.add(farBall, tracer.mesh);
pinHalo.renderOrder = pinBeam.renderOrder = 4;
pinHalo.visible = pinBeam.visible = false;
scene.add(pinHalo, pinBeam);
// where your swing flies: its arc, from the very physics the server plays it with (your aim, club, power, shape, spin
// and the wind), to where it first comes down (the ring); the 🎯 and ⛳ tags over the course say how far
const line = (o) => {
  const R = createRibbon(400, { color: "#ffffff", px: 2.4, ...o });
  (R.mesh.renderOrder = 3), (R.mesh.visible = false), scene.add(R.mesh);
  return R;
};
const arcLine = line({ dash: [1.6, 1.1] });
const LAND_COLOR = { rough: "#ffb300", deep: "#ffb300", bunker: "#ffb300", water: "#ff5a3c", ob: "#ff5a3c" };
const LAND_NAME = { tee: "Tee", fairway: "Fairway", first: "First cut", rough: "Rough", deep: "Deep rough", bunker: "Bunker", green: "Green", fringe: "Fringe", water: "Water!", ob: "Out of bounds!" };
let arcKey = "", arcRes = null;
function arcFor(power, { aim, shape } = S) {
  const w = S.round?.wind ?? { x: 0, z: 0 };
  const key = [S.ball.x.toFixed(2), S.ball.z.toFixed(2), S.ball.lie, aim.toFixed(4), power.toFixed(3), S.club, shape, S.spin, w.x, w.z].join(",");
  if (key === arcKey) return arcRes;
  arcKey = key;
  try {
    const r = playShot(C, S.ball, { club: S.club, aim, power, acc: 0, shape, spin: S.spin }, S.hole.pin, w, () => 0.5);
    let k = r.path.findIndex((q, i) => i > 3 && q[1] - C.heightAt(q[0], q[2]) < 0.15);
    if (k < 0) k = r.path.length - 1;
    const pts = r.path.slice(0, k + 1);
    arcLine.set(pts);
    const land = pts.at(-1), lie = C.lieAt(land[0], land[2]);
    arcRes = { x: land[0], z: land[2], carry: Math.hypot(land[0] - S.ball.x, land[2] - S.ball.z), lie };
  } catch {
    arcRes = null;
  }
  return arcRes;
}
const aimLine = line({ dash: [1.2, 0.8], opacity: 0.75 });
/** A line laid on the grass from one spot to another, over its rises and dips. */
const along = (x0, z0, x1, z1) => {
  const n = Math.min(200, Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.5)));
  return Array.from({ length: n + 1 }, (_, i) => { const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n; return [x, C.heightAt(x, z) + 0.06, z]; });
};

// --- people: you and your caddy ---------------------------------------------------------------------------------------
const mixers = [];
async function loadPerson(file, height) {
  const gltf = await loadGLB(fileUrl(file));
  const root = gltf.scene.clone(true), box = new THREE.Box3().setFromObject(root), k = height / (box.max.y - box.min.y || 1);
  root.scale.setScalar(k);
  root.position.y = -box.min.y * k;
  const holder = new THREE.Group();
  holder.add(root);
  root.traverse((o) => {
    if (!o.isMesh) return;
    (o.castShadow = o.receiveShadow = true), (o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone());
  });
  cinematic(root);
  const mixer = new THREE.AnimationMixer(root), clips = Object.fromEntries(gltf.animations.map((a) => [a.name, mixer.clipAction(a)]));
  mixers.push(mixer);
  holder.userData = { mixer, clips, now: null, height };
  play(holder, "Idle");
  return holder;
}
/** You: the Sendling you chose to play as (sendlings/chosen.js), wearing what it wears, as Sendy Universe draws it. */
async function loadMe(height, look) {
  const av = createAvatar({ height });
  const holder = new THREE.Group();
  holder.add(av.root);
  holder.userData = { av, now: null, height };
  await av.ready;
  cinematic(av.root);
  if (look) await dressAvatar(av, { sendling: look }).catch(() => {});
  return holder;
}
function play(p, name) {
  const u = p?.userData;
  if (u?.av) {
    // (the avatar picks its own clip as it stands: Idle; anything else is a one-shot, Cheer)
    if (u.now !== name) name === "Idle" ? u.av.setMotion?.({ speed: 0, grounded: true }) : u.av.gesture(name, 2.2);
    u.now = name;
    return;
  }
  const a = u?.clips?.[name];
  if (!a || u.now === name) return;
  u.clips[u.now]?.fadeOut(0.25);
  a.reset().fadeIn(0.25).play();
  u.now = name;
}
let me = null, caddy = null, golfer = null;
const swing = { theta: 0, t: -1, from: 0, clear: false }; // (swing.js: theta is the club's angle; clear: the server has the shot, the club may come through)
/** A streak behind the club's head as it comes through. */
const streak = createRibbon(24, { color: "#ffffff", px: 9, tail: true, opacity: 0.55 });
scene.add(streak.mesh);
const spray = createSpray(scene);
async function people(caddyId) {
  await loadManifest();
  const man = getManifest();
  if (!me && man.avatar?.file) {
    // your chosen Sendling plays the round as it is (the owner, 2026-12-05: the one you play as in every world); without
    // one, Sendy in a golf cap
    const look = await chosenLook();
    me = await loadMe(man.avatar.height ?? 1.8, look);
    if (!look) golfWear(me, { h: me.userData.height, cap: "#f4f6f0", trim: "#141a12" });
    // the club in your hands, your feet on the grass, your body turning behind it (golfer.js)
    golfer = createGolfer(me, me.userData.av);
    scene.add(me);
  }
  if (caddy) scene.remove(caddy), (caddy = null);
  const n = man.npcs?.[caddyId];
  if (n?.file) {
    caddy = await loadPerson(n.file, n.height ?? 1.8);
    golfWear(caddy, { h: caddy.userData.height, polo: "#f4f6f0", trim: "#c6f000", cap: "#141a12", bag: "#0e7a34" });
    scene.add(caddy);
  }
}

// --- the round ----------------------------------------------------------------------------------------------------------
const S = { round: null, token: null, hole: null, ball: null, aim: 0, club: "D", shape: 0, spin: 0, flight: null, busy: false, cam: "address", lastRead: null, picked: false, group: null };
/** VR by hand (hands.js): from your own eyes, with your arms on, the club's in your hand. */
const byArm = () => Boolean(SEE.on) && VP.arms === "on" && VP.view === "eyes";
const ui = createUI({
  C,
  api,
  state: () => S,
  byHand: byArm,
  onStart: start,
  onSwing: (power, acc) => swingIt(power, acc),
  onClub: (dir) => {
    const bag = S.round?.bag ?? [];
    const i = bag.indexOf(S.club);
    S.club = bag[(i + dir + bag.length) % bag.length];
    S.picked = true;
    ui.hud();
  },
  onCaddy: () => askCaddy(true),
  onAim: (d) => (S.aim += d),
  onAimPin: () => aimAtPin(),
  onShape: () => ((S.shape = S.shape === 0 ? 1 : S.shape === 1 ? -1 : 0), ui.hud()),
  onSpin: () => ((S.spin = S.spin === 0 ? 1 : S.spin === 1 ? -1 : 0), ui.hud()),
  onQuit: async () => {
    if (S.round && S.round.state === 0) await api("quit", { round: S.round.id, token: S.token }).catch(() => {});
    forget();
    location.href = "/world";
  },
  board: getBoard,
});
function remember() {
  try {
    sessionStorage.setItem("send.golf.round", JSON.stringify({ id: S.round.id, token: S.token }));
  } catch {}
  if (S.round.grp) parties.put(S.round.grp, { id: S.round.id, token: S.token });
}
/** Your party rounds on this device (code → round and token, for two days), so you can come back to one you left. */
const parties = {
  all() {
    try {
      return JSON.parse(localStorage.getItem("send.golf.parties") ?? "{}") ?? {};
    } catch {
      return {};
    }
  },
  put(code, v) {
    const all = this.all();
    if (v) all[code] = { ...v, at: Date.now() };
    else delete all[code];
    const keep = Object.entries(all).filter(([, p]) => Date.now() - p.at < 2 * 864e5).sort((a, b) => b[1].at - a[1].at).slice(0, 6);
    try {
      localStorage.setItem("send.golf.parties", JSON.stringify(Object.fromEntries(keep)));
    } catch {}
  },
};
function forget() {
  try {
    sessionStorage.removeItem("send.golf.round");
  } catch {}
}
async function start({ back = false, ...o }) {
  // a party you were in: back to your own round, where you left it (`back`: you asked to; else unless another page of
  // this browser is playing it right now: someone else at this computer, joining with the code)
  let mine = o.join && parties.all()[o.group];
  if (mine && !back && (await api("state", { round: mine.id, token: mine.token }).then((r) => r.state === 0 && r.here, () => false))) mine = null;
  const cup = cupHere()?.pass; // (a tournament's round: whose seat this is)
  const r = await api("start", { ...o, ...(mine ? { round: mine.id, token: mine.token } : {}), ...(cup ? { cup } : {}) }); // bag, caddy, group (with join: true to join one, never make it), holes
  S.token = r.token;
  await begin(r);
}
async function begin(r) {
  S.round = r;
  remember();
  playing(r.state === 0);
  await people(r.caddy).catch((e) => console.warn("golf: the people could not load", e));
  ui.lobbyOff();
  enterHole(r.hole, true);
  if (r.back) ui.toast(r.go ? `Welcome back: hole ${r.hole + 1}, where you left off` : "Welcome back to the room");
  else if (r.grp && r.go) ui.toast("Your party's already out on the course: tee off and play along");
  if (r.grp && !r.go) {
    const late = await partyRoom();
    const all = S.group?.people?.filter((p) => p.state === 0).every((p) => p.ready);
    ui.news(late ? "Tee off and play along!" : all ? "Everyone's ready: tee off!" : "Tee off!", 2.4);
  }
  if (r.grp) pollGroup();
}
/** A party's room, over the 1st tee, till the server starts the round (everyone there ready); leaving goes back to the lobby.
 *  Resolves true when the party had teed off without you (you tee off after it). */
function partyRoom() {
  return new Promise((resolve) => {
    let t = 0, late = false;
    const leave = async () => {
      clearTimeout(t);
      await api("quit", { round: S.round.id, token: S.token }).catch(() => {});
      forget();
      location.href = "/golf";
    };
    // team up with a side (its id), or go solo (0)
    const team = async (id) => {
      try {
        await api("room", { round: S.round.id, token: S.token, team: id });
      } catch (e) {
        ui.toast(e.message);
      }
      tick();
    };
    // the host locks or unlocks the party (a locked one lets nobody new in)
    const lock = async (on) => {
      try {
        await api("lock", { round: S.round.id, token: S.token, on });
      } catch (e) {
        ui.toast(e.message);
      }
      tick();
    };
    // what the party plays for: the same box in every game (party/stakes.js)
    const stk = createStakeBox({
      set: (kind, amount) => api("stake", { round: S.round.id, token: S.token, kind, amount }).catch((e) => ui.toast(e.message)).then(() => tick()),
      locked: () => api("locked", { round: S.round.id, token: S.token }).then(() => tick()),
      redraw: () => showRoom?.(),
      toast: (t) => ui.toast(t),
    });
    let showRoom = null;
    const tick = async (ready, anyway = false) => {
      clearTimeout(t);
      try {
        const res = await api("room", { round: S.round.id, token: S.token, ...(ready === undefined ? {} : { ready }), ...(anyway ? { anyway } : {}) });
        S.round = res.round;
        S.group = res.party;
        if (res.round.go) return ui.roomOff(), resolve(late);
        late = res.party.started;
        showRoom = () => ui.room(res.party, S.round.id, PARTY, { stk, ready: res.round.ready, anyway: res.anyway ?? null, onReady: () => tick(!S.round.ready), onAnyway: () => tick(undefined, true), onLeave: leave, onTeam: team, onLock: lock });
        showRoom();
      } catch (e) {
        if (/left this party/.test(e.message)) return forget(), (location.href = "/golf");
        ui.toast(e.message);
      }
      t = setTimeout(() => tick(), 1500);
    };
    tick();
  });
}
const moodNow = () => (!S.round ? "teahouse" : S.hole?.water.length ? "lake" : "golf"); // (golf: the calm green, its birdsong)
function music() {
  Zen.play(moodNow(), { intensity: 0.35 }); // (the 🔊's music switch and mute all gate it: sfx.js)
}
function enterHole(n, now = false) {
  warmCelebrate(); // (Sendy's cut scenes load on the tee, not on the hole-in-one)
  const h = C.holes[n];
  S.hole = h;
  S.ball = { ...S.round.ball };
  detailFor(h);
  flags.forEach((f, k) => (f.visible = Math.abs(k - n) <= 2));
  S.picked = false;
  S.aim = Math.atan2(h.pin.x - S.ball.x, h.pin.z - S.ball.z);
  S.club = S.round.bag.includes("D") ? "D" : S.round.bag[0];
  placeAtBall(true);
  galleryAt(h);
  (nature.grassAt(S.ball.x, S.ball.z), turf.blades.at(S.ball.x, S.ball.z));
  S.cam = "address";
  if (now) snapCam();
  ui.hud();
  ui.news(`${h.title} · Par ${h.par}`, 2.2);
  S.target = null;
  ui.setTarget(null);
  music();
  askCaddy(false);
}
/** Aim straight at the pin (the ⛳ button, P). */
function aimAtPin() {
  if (!S.round || !S.ball || S.busy || S.flight) return;
  S.aim = Math.atan2(S.hole.pin.x - S.ball.x, S.hole.pin.z - S.ball.z);
  S.target = null;
  ui.setTarget(null);
  placeAtBall();
  ui.hud();
}
function placeAtBall(snap = false) {
  const y = C.heightAt(S.ball.x, S.ball.z);
  ballMesh.position.set(S.ball.x, y + 0.045, S.ball.z);
  const fx = Math.sin(S.aim), fz = Math.cos(S.aim);
  // you stand to the ball's side facing it (a right-hander); your caddy a few steps behind
  if (me) {
    // looking down the line from behind, a right-hander stands left of the ball, side on to it
    const px = S.ball.x + fz * STAND, pz = S.ball.z - fx * STAND;
    me.position.set(px, C.heightAt(px, pz), pz);
    me.rotation.y = S.aim - Math.PI / 2;
    play(me, "Idle");
  }
  if (caddy) {
    const tx = S.ball.x - fz * 4.5, tz = S.ball.z + fx * 4.5; // level with the ball on your right, facing you: out of the swing and the view
    caddy.userData.target = { x: tx, z: tz, face: S.aim + Math.PI / 2 };
    if (snap || !caddy.userData.placed) caddy.position.set(tx, C.heightAt(tx, tz), tz), (caddy.userData.placed = true);
  }
}
async function askCaddy(say) {
  if (!S.round || S.round.state !== 0) return;
  try {
    const read = await api("caddy", { round: S.round.id, token: S.token });
    S.lastRead = read;
    if (!S.picked) (S.club = read.club), (S.aim = read.aim);
    ui.caddy(read, S.round.caddy, say);
    ui.hud();
    placeAtBall();
  } catch {}
}
// the shots heard where they happen (3D sound, sfx.js Space; the ears ride the camera): the strike (a putter's soft
// tock, a full club's crisp click, louder with the power), the ball's first landing, the cup's rattle, the water
Chip.define("golfHit", (c, o, { k = 0.7, putt = false } = {}) => {
  if (putt) return Chip.voice(c, o, { type: "triangle", f0: 880, f1: 660, d: 0.05, g: 0.03 + k * 0.03 });
  Chip.noise(c, o, { d: 0.035, g: 0.02 + k * 0.05, hp: 2600 });
  Chip.voice(c, o, { type: "triangle", f0: 1500, f1: 880, d: 0.06, g: 0.03 + k * 0.04 });
});
Chip.define("golfLand", (c, o, { k = 0.6 } = {}) => {
  Chip.voice(c, o, { type: "triangle", f0: 190, f1: 90, d: 0.08, g: 0.03 + k * 0.04 });
  Chip.noise(c, o, { d: 0.05, g: 0.01 + k * 0.02, hp: 900 });
});
Chip.define("golfPlop", (c, o) => (Chip.noise(c, o, { d: 0.25, g: 0.05, hp: 500 }), Chip.voice(c, o, { type: "triangle", f0: 420, f1: 140, d: 0.18, g: 0.05 })));
Chip.define("golfCup", (c, o) => [1175, 988, 1397].forEach((f, i) => Chip.voice(c, o, { type: "triangle", f0: f, f1: f * 0.9, at: i * 0.06, d: 0.05, g: 0.035 })));
const golfAt = (x, y, z) => ({ x, y, z });

async function swingIt(power, acc) {
  if (S.busy || !S.round || S.round.state !== 0) return;
  S.busy = true;
  swing.t = 0;
  swing.from = Math.max(swing.theta, (S.club === "P" ? TOP.putt : TOP.full) * 0.3);
  swing.clear = false;
  S.target = null;
  ui.setTarget(null);
  setTimeout(() => Zen.gesture("touch"), 120);
  try {
    const res = await api("shot", { round: S.round.id, token: S.token, swing: { club: S.club, aim: S.aim, power, acc, shape: S.shape, spin: S.spin } });
    // (the ball goes when the club reaches it: frame() waits for the head, and the head for this answer)
    S.flight = { path: res.shot.path, k: 0, res, up: false, down: false, hit: false, power: Math.min(1, power ?? 0.7), from: S.ball.lie };
    swing.clear = true;
    trail.set([]);
  } catch (e) {
    swing.t = -1;
    if (e.status && e.status < 500) return (S.busy = false), ui.toast(e.message);
    await resync();
  }
}
/**
 * By hand (VR, hands.js): the ball goes as the club meets it, flown here at once by the same rules; the server plays the
 * same swing (its wind gusts a little otherwise) and has the last word: over to its path as soon as it's here.
 */
async function strikeNow(r) {
  if (S.busy || !S.round || S.round.state !== 0) return;
  S.busy = true;
  (swing.t = -1), (swing.theta = 0);
  S.target = S.tried = null;
  ui.setTarget(null);
  ui.struck(r);
  const sent = { club: S.club, aim: r.aim, power: r.power, acc: 0, shape: r.shape, spin: S.spin }, here = playShot(C, { ...S.ball }, sent, C.holes[S.round.hole].pin, S.round.wind ?? undefined, () => 0.5);
  const F = (S.flight = { path: here.path, k: 0, res: null, up: false, down: false, hit: false, power: r.power, from: S.ball.lie });
  trail.set([]);
  struck();
  Zen.gesture("touch");
  try {
    const res = await api("shot", { round: S.round.id, token: S.token, swing: sent });
    Object.assign(F, { was: F.path, path: res.shot.path, over: 0, res });
  } catch (e) {
    S.flight = null;
    if (!e.status || e.status >= 500) return void (await resync());
    (S.busy = false), (S.cam = "address"), placeAtBall(), ui.toast(e.message);
  }
}
const swung = createClubhead(), HELD = new THREE.Quaternion(), LAID = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
let inHand = null, standing = STAND;
/** Your club this frame (vr/session.js), once its picture is set: the head where your arm has it, and what it did. */
function byHand(dt, main) {
  if (!S.round || !S.ball) return swung.rest();
  const left = main.side === "left", can = !S.flight && ui.ready, r = swung.step(dt, main, { ball: ballMesh.position, aim: S.aim, club: S.club, can, left });
  // (its butt is 9 cm behind the middle of your hand; till you've stood to a ball its head sits as if you held it out at one)
  inHand?.fit(swung.long + 0.09, HELD.copy(LAID).multiply(swung.lie ?? AT_FIRST[left ? 1 : 0]), left);
  streak.set(S.club === "P" ? [] : swung.sweep());
  if (r?.near) main.buzz("near");
  if (!r || !can) return;
  if (r.hit) strikeNow(r.hit);
  else if (r.miss) ui.news("Missed it: swing down through the ball", 1.8);
  else if (r.tried) (S.tried = { ...r.tried, club: S.club, until: performance.now() + 3200 }), ui.tried(r.tried), main.buzz("swing", 0.4 + 0.6 * r.tried.power);
}
/** A head laid flat, its face to the flag, on a shaft that points 55° down ahead of you (a right-hander's, a left-hander's). */
const AT_FIRST = [Math.PI, 0].map((turn) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0.96, turn, 0)));
/** The link dropped under a shot: what the server has is the word (it took the shot, or it didn't and you swing again). */
async function resync() {
  const was = S.round;
  ui.toast("Reconnecting: your round is kept");
  try {
    const r = await apiSure("state", { round: was.id, token: S.token });
    if (S.round !== was) return;
    const took = r.state !== was.state || r.hole !== was.hole || r.strokes !== was.strokes;
    S.round = r;
    ui.toast(took ? "Back: that shot's in" : "Back: swing again");
    ui.card("refresh");
    if (r.state === 1) return finished();
    if (r.hole !== was.hole) return enterHole(r.hole), pollGroup();
    S.ball = { ...r.ball };
    placeAtBall();
    S.cam = "address";
    ui.hud();
    pollGroup();
  } catch {
    ui.toast("The link's still down: reload to carry on where you left off");
  } finally {
    S.busy = false;
  }
}
let calls = 0; // (the commentator's lines, taken in turn)
const NAMES = { "-4": "Condor!", "-3": "Albatross!", "-2": "Eagle!", "-1": "Birdie!", 0: "Par", 1: "Bogey", 2: "Double bogey" };
function landed() {
  const { res } = S.flight, shot = res.shot, before = S.round, hole = C.holes[shot.hole];
  S.flight = null;
  S.round = res.round;
  const ev = shot.events.map((e) => e.e);
  const at = ballMesh.position;
  if (shot.holed) Chip.play("golfCup", { at: golfAt(at.x, at.y, at.z), ref: 5, range: 120 });
  else if (ev.includes("water")) Chip.play("golfPlop", { at: golfAt(at.x, at.y, at.z), ref: 8, range: 250 });
  {
    // the gallery: a roar for one that drops, a cheer for one that stops close, a stir for a good drive
    const b = res.round.ball, left = shot.holed ? 0 : b ? Math.hypot(hole.pin.x - b.x, hole.pin.z - b.z) : 99;
    gallery?.cheer(shot.holed ? 1 : shot.penalty ? 0.05 : left < 3 ? 0.75 : left < 9 && b?.lie === "green" ? 0.5 : b?.lie === "fairway" ? 0.3 : 0.1);
  }
  if (shot.holed) {
    const score = before.strokes + 1 + shot.penalty, rel = score - hole.par;
    ui.news(score === 1 ? "HOLE IN ONE!" : NAMES[rel] ?? `+${rel}`, 2.6);
    // Sendy's moment (engine/celebrate.js): a hole-in-one is a cut scene (the walk to the next tee is under it); under
    // par and par get his small pop, which takes no input
    const where = `Hole ${shot.hole + 1}, par ${hole.par}`;
    if (score === 1) celebrate({ kind: "ace", tier: "big", title: "Hole in one!", sub: `${where} · ${hole.length} m` });
    else if (rel <= -2) celebrate({ kind: "eagle", title: NAMES[rel] ?? "Eagle!", sub: `${where} in ${score}` });
    else if (rel === -1) celebrate({ kind: "birdie", title: "Birdie!", sub: `${where} in ${score}` });
    else if (rel === 0) celebrate({ kind: "nice", title: "Par", sub: where });
    if (rel < 0 || score === 1) Zen.sting("victory");
    else Zen.gesture(rel === 0 ? "triumph" : "close");
    play(me, "Cheer");
    play(caddy, "Cheer");
  } else if (ev.includes("water")) ui.news("In the water: +1, drop", 2.2), Zen.gesture("water");
  else if (ev.includes("ob")) ui.news("Out of bounds: +1, again", 2.2);
  else if (shot.picked) ui.news("Picked up at 10", 2);
  else if (ev.includes("tree")) ui.toast("Off the trees");
  else {
    // the commentator (engine/broadcast.js): where it came to rest, how far is left
    const b = res.round.ball, from = before.ball;
    const call = b && golfCall({ lie: b.lie, toPin: Math.hypot(hole.pin.x - b.x, hole.pin.z - b.z), from: from?.lie, carry: from ? Math.hypot(b.x - from.x, b.z - from.z) : 0 }, calls++);
    if (call) ui.toast(call.text);
  }
  ui.hud();
  ui.card("refresh");
  const next = res.round.state === 1 ? "done" : res.round.hole !== shot.hole ? "next" : "same";
  setTimeout(
    () => {
      S.busy = false;
      if (next === "done") return finished();
      if (next === "next") return enterHole(res.round.hole), pollGroup();
      S.ball = { ...res.round.ball };
      S.picked = false;
      placeAtBall();
      (nature.grassAt(S.ball.x, S.ball.z), turf.blades.at(S.ball.x, S.ball.z));
      S.cam = "address";
      askCaddy(false);
      pollGroup();
    },
    shot.holed || shot.penalty ? 2400 : 1300,
  );
}
/** The results screen (results/sheet.js): a party's once everyone has finished (pollGroup), a round on your own here. */
function golfResults(view, cards) {
  const me = mySide();
  // the best full rounds beside it (results/sheet.js)
  const board = { title: "🏆 Best rounds · all time", empty: "No full rounds on the board yet: be the first.", rows: getBoard("all").then((B) => (B.board ?? []).map((r) => ({ name: r.name, value: `${r.best}` }))) };
  S.results = showResults({ ...golfSheet(view, { you: me, cards, xp: { [me]: S.round?.uxp ?? 0 } }), board, stakes: view.paid ?? null, actions: { again: () => location.assign(location.pathname), leave: () => location.assign("/world") } });
}
function finished() {
  const r = S.round;
  playing(false);
  ui.news(`${r.total} (${r.par > 0 ? "+" : ""}${r.par === 0 ? "E" : r.par})`, 3);
  ui.card(true);
  if (!r.grp) golfResults({ standings: [{ id: r.id, name: r.label ?? r.name ?? "You", par: r.par, strokes: r.total, thru: r.scores.length, done: true }], result: { done: true, winners: [r.id] } }, { [r.id]: r.scores });
  if (r.grp) parties.put(r.grp, null);
  forget();
}
let pollT = 0;
/** Your side in a party: your own round, or (teamed) the round whose ball you share. */
const mySide = () => S.round.lead ?? S.round.id;
/** Your party as the server has it, every 2.5 s (and at once after your shot): the panel, whose turn, their balls. */
async function pollGroup() {
  clearTimeout(pollT);
  if (!S.round?.grp) return;
  try {
    const g = await api("group", { code: S.round.grp, round: S.round.id, token: S.token, ...(mySwingNow() ? { aim: { club: S.club, aim: S.aim, shape: S.shape ?? 0 } } : {}) }); // (asking keeps you in the party)
    const before = S.group;
    S.group = g;
    // teamed: your partner's swing moves your ball too
    const mine = g.members.find((m) => m.id === mySide());
    if (mine) {
      S.round.next = mine.next;
      if (!S.busy && !S.flight && S.round.state === 0 && (mine.strokes !== S.round.strokes || mine.hole !== S.round.hole || mine.state !== S.round.state)) {
        const was = S.round.hole, l = mine.last;
        Object.assign(S.round, { ball: mine.ball, hole: mine.hole, strokes: mine.strokes, scores: mine.scores, par: mine.par, state: mine.state, total: mine.total, wind: mine.wind });
        if (l) ui.toast(`${S.round.partner?.name ?? "Your partner"}: ${CLUB.get(l.club)?.name ?? l.club}, ${Math.round(Math.hypot(l.to[0] - l.from[0], l.to[1] - l.from[1]))} m`);
        if (mine.state === 1) finished();
        else if (mine.hole !== was) enterHole(mine.hole);
        else (S.ball = { ...mine.ball }), placeAtBall(), (nature.grassAt(S.ball.x, S.ball.z), turf.blades.at(S.ball.x, S.ball.z)), askCaddy(false);
      }
    }
    ui.group(g, mySide(), PARTY);
    // whose swing to watch (watch.js): the side that's away on your hole, or your partner when it's theirs
    W.target = watchTarget(g, mySide(), { hole: S.round.hole, partnerSwings: partnerSwingsNow(), partner: S.round.partner?.name });
    const wi = W.target ? g.members.findIndex((m) => m.id === W.target.id) : -1;
    W.member = wi >= 0 ? g.members[wi] : null;
    if (wi >= 0) wLine.color.set(PARTY[wi % 4]), wRing.material.color.set(PARTY[wi % 4]);
    setBar();
    // everyone's finished: the winner, said once, and the scorecard shows it
    if (g.result?.done && !before?.result?.done) {
      const won = g.standings.filter((x) => g.result.winners.includes(x.id)).map((x) => (x.id === mySide() ? "You" : x.name));
      ui.news(won.length > 1 ? `🏆 A tie: ${won.join(" and ")}` : `🏆 ${won[0]} ${won[0] === "You" ? "win" : "wins"}!`, 4);
      if (won.includes("You")) Zen.sting("victory");
      if (S.round.state === 1) ui.card(true);
      golfResults(g, Object.fromEntries(g.members.map((m) => [m.id, m.scores])));
    } else if (g.paid && JSON.stringify(g.paid) !== JSON.stringify(before?.paid)) S.results ? S.results.setStakes(g.paid) : g.paid.state !== "pending" && ui.news(`${g.paid.kind === "power" ? "⚡" : "💎"} ${stakesSummary(g.paid).line}`, 5); // (settled, or given back: a party that all quit, say)
    else if (S.round.state === 1 && JSON.stringify(g.standings) !== JSON.stringify(before?.standings)) ui.card("refresh");
    g.members.forEach((m, k) => {
      if (m.id === mySide()) return;
      let o = others.get(m.id);
      if (!o) {
        o = { ball: mateBall(PARTY[k % 4]), tag: nameTag(m.name, PARTY[k % 4]), at: m.last?.at ?? 0, fly: null };
        scene.add(o.ball, o.tag);
        others.set(m.id, o);
      }
      // a new shot of theirs: fly it from where it was hit to where it stopped, and say what it was
      if (m.last && m.last.at !== o.at) {
        o.at = m.last.at;
        if (m.last.hole === S.round.hole && before) {
          o.fly = { t: 0, from: m.last.from, to: m.last.to };
          Chip.play("golfHit", { at: golfAt(m.last.from[0], C.heightAt(m.last.from[0], m.last.from[1]), m.last.from[1]), k: 0.7, ref: 6, range: 120, id: m.id, tap: false });
          const was = before.members.find((x) => x.id === m.id), holed = was && m.scores.length > was.scores.length && !m.last.penalty;
          const d = Math.round(Math.hypot(m.last.to[0] - m.last.from[0], m.last.to[1] - m.last.from[1]));
          ui.toast(holed ? `${m.name} holed out: ${NAMES[m.scores.at(-1) - C.holes[m.last.hole].par] ?? m.scores.at(-1)}` : `${m.name}: ${CLUB.get(m.last.club)?.name ?? m.last.club}, ${d} m${m.last.penalty ? ` (${m.last.lie === "ob" ? "out of bounds" : "water"}, +1)` : ""}`);
        }
      }
      o.rest = { x: m.ball.x, z: m.ball.z };
      o.show = m.state === 0 && m.hole === S.round.hole;
    });
  } catch {}
  pollT = setTimeout(pollGroup, 2500);
}
function mateBall(color) {
  const m = golfBall(0.07);
  m.material.color.set(color), m.material.emissive.set(color), (m.material.emissiveIntensity = 0.45);
  return m;
}
/** Moves your mates' balls: a shot flies its arc in 1.6 s, then the ball sits where the server has it. */
function frameMates(dt) {
  const mine = ballMesh.position;
  for (const o of others.values()) {
    let x = o.rest?.x ?? 0, z = o.rest?.z ?? 0, up = 0;
    if (o.fly) {
      const f = o.fly, u = Math.min(1, (f.t += dt / 1.6)), d = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1]);
      x = f.from[0] + (f.to[0] - f.from[0]) * u;
      z = f.from[1] + (f.to[1] - f.from[1]) * u;
      up = 4 * u * (1 - u) * Math.min(32, d * 0.16);
      if (u >= 1) (o.fly = null), Chip.play("golfLand", { at: golfAt(x, C.heightAt(x, z), z), k: 0.5, ref: 8, range: 300, id: "mate", tap: false });
    }
    const y = C.heightAt(x, z) + 0.07 + up, near = !o.fly && Math.hypot(x - mine.x, z - mine.z) < 0.6;
    o.ball.visible = !!o.show && !near;
    o.tag.visible = o.ball.visible;
    o.ball.position.set(x, y, z);
    o.tag.position.set(x, y + 0.9, z);
  }
}

// --- the camera ----------------------------------------------------------------------------------------------------
const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3(), lookNow = new THREE.Vector3();
function camAims() {
  const b = ballMesh.position, fx = Math.sin(S.aim), fz = Math.cos(S.aim), onGreen = S.ball && (S.ball.lie === "green" || S.ball.lie === "fringe");
  if (!S.flight && (watch.phase === "watch" || watch.phase === "flight") && watch.who && !watch.who.team) {
    const r = watchCam();
    if (r) return r;
  }
  if (S.cam === "flight" && S.flight) {
    const p = S.flight.path, k = Math.min(p.length - 1, Math.floor(S.flight.k)), q = p[Math.max(0, k - 6)];
    const dx = b.x - q[0], dz = b.z - q[2], d = Math.hypot(dx, dz) || 1;
    camGoal.set(b.x - (dx / d) * 14, Math.max(b.y + 4, C.heightAt(b.x, b.z) + 6), b.z - (dz / d) * 14);
    lookGoal.copy(b);
    return 2.2;
  }
  // behind the ball and a little right of its line (you stand on its left), so you see yourself and the hole past you
  const back = onGreen ? 3.6 : 5.6, up = onGreen ? 1.5 : 2.3, side = 0.6, ahead = onGreen ? Math.min(12, Math.hypot(S.hole.pin.x - b.x, S.hole.pin.z - b.z)) : 40;
  const cx = b.x - fx * back - fz * side, cz = b.z - fz * back + fx * side;
  camGoal.set(cx, C.heightAt(cx, cz) + up + 0.4, cz);
  lookGoal.set(b.x + fx * ahead, b.y - (onGreen ? 0.35 : 1.4), b.z + fz * ahead); // (low enough that you, the club and the ball stand clear of the controls)
  return watch.phase === "handoff" ? 1.2 : 5;
}
function snapCam() {
  camAims();
  camera.position.copy(camGoal);
  lookNow.copy(lookGoal);
  camera.lookAt(lookNow);
}

// --- the loop -------------------------------------------------------------------------------------------------------
const keys = new Set();
addEventListener("keydown", (e) => {
  if (e.target?.tagName === "INPUT") return;
  keys.add(e.key);
  ui.key(e);
});
addEventListener("keyup", (e) => (keys.delete(e.key), ui.keyUp(e)));
// the course is the trackball: press and pull down, then push up through the ball to swing (ui.js Swipe, swipe.js);
// drag sideways to turn your aim; a quick tap aims at that spot (and the meter marks the power for that far)
{
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let g = null; // the press: { id, x, y, t, kind: null | "swing" | "aim" | "none", lastX }
  const free = () => S.round && !S.busy && !S.flight && S.ball && S.round.state === 0;
  /** Radians of aim per pixel dragged: about the view's own turn under your finger, finer on the green. */
  const aimPerPx = () => {
    const hfov = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    return (hfov / innerWidth) * (S.ball?.lie === "green" || S.ball?.lie === "fringe" ? 0.3 : 0.6);
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (g || !e.isPrimary || e.button > 0) return;
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, kind: null, lastX: e.clientX };
    try {
      canvas.setPointerCapture?.(e.pointerId); // (moves keep coming here off the canvas; a pointer already gone can't be held)
    } catch {}
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.kind && Math.hypot(dx, dy) > 10) {
      // which way it first went decides: down is a swing (in Swipe), sideways turns the aim
      g.kind = !free() ? "none" : dy > Math.abs(dx) * 0.8 && ui.swipeMode ? (ui.swipeStart(g.x, g.y, g.t / 1000) ? "swing" : "none") : Math.abs(dx) > Math.abs(dy) ? "aim" : "none";
      if (g.kind === "aim") g.lastX = g.x;
    }
    // (every step of a fast move, where the browser gives them; some give none, and then the move itself)
    const steps = e.getCoalescedEvents?.() ?? [];
    if (g.kind === "swing") for (const c of steps.length ? steps : [e]) ui.swipeMove(c.clientX, c.clientY, c.timeStamp / 1000);
    else if (g.kind === "aim" && free()) {
      S.aim -= (e.clientX - g.lastX) * aimPerPx();
      g.lastX = e.clientX;
      placeAtBall();
      ui.hud();
    }
  });
  canvas.addEventListener("pointercancel", (e) => {
    if (g?.kind === "swing" && e.pointerId === g.id) ui.swipeCancel();
    if (g?.id === e.pointerId) g = null;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!g || e.pointerId !== g.id) return;
    const was = g;
    g = null;
    if (was.kind === "swing") return void ui.swipeEnd(e.clientX, e.clientY, e.timeStamp / 1000);
    if (was.kind || !free()) return;
    const moved = Math.hypot(e.clientX - was.x, e.clientY - was.y), quick = e.timeStamp - was.t < 450;
    if (moved > 12 || !quick) return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([detail, greenMesh, ...corridors.filter((m) => m.visible)].filter(Boolean), false)[0];
    if (!hit) return;
    const hx = hit.point.x - S.ball.x, hz = hit.point.z - S.ball.z, d = Math.hypot(hx, hz);
    if (d < 0.5) return;
    S.aim = Math.atan2(hx, hz);
    S.target = d;
    ui.setTarget(d);
    placeAtBall();
    ui.hud();
  });
}
// the landing ring: where this swing comes down (level and still), or the caddy's distance, or your tapped spot
const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
ring.renderOrder = 2;
scene.add(ring);
// the break, on a green: this putt's own roll for your aim and pace (the very physics the server plays it with), dotted on
// the grass, curving as the slopes take it, to where it stops (the ring) or into the cup
const breakLine = line({ dash: [0.14, 0.1], px: 3 });
let breakKey = "", breakRes = null;
function breakFor(power, { aim } = S) {
  const key = `${S.ball.x.toFixed(2)},${S.ball.z.toFixed(2)},${aim.toFixed(3)},${power.toFixed(3)}`;
  if (key === breakKey) return breakRes;
  breakKey = key;
  try {
    breakRes = playShot(C, S.ball, { club: "P", aim, power, acc: 0, shape: 0, spin: 0 }, S.hole.pin, { x: 0, z: 0 }, () => 0.5);
    breakLine.set(breakRes.path.map((p) => [p[0], C.heightAt(p[0], p[2]) + 0.03, p[2]]));
  } catch {
    breakRes = null;
  }
  return breakRes;
}
// --- watching the party's swing (watch.js): their Sendling at their ball, the swing they're lining up (its aim line and
// landing ring), their ball in the air, then the camera flies back to your ball ("Your shot"). ⏭ or Esc skips back. -----
const watch = createWatch(), aimOut = sendGate(WATCH.sendEveryMs);
const W = { target: null, member: null, them: null, themLook: null, themBusy: false, lineKey: "" };
const wLine = line({ dash: [1.2, 0.8], opacity: 0.8 });
const wRing = new THREE.Mesh(ring.geometry, new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
wRing.renderOrder = 2;
wRing.visible = false;
scene.add(wRing);
/** Teamed, and it's your partner's swing of your ball (the server's word). */
const partnerSwingsNow = () => Boolean(S.round?.partner && S.round.next && S.round.next !== S.round.id);
/** It's your swing now (as the party's last answer had it): what you line up goes out for the others to watch. */
const mySwingNow = () => Boolean(S.round?.grp && S.round.state === 0 && !S.busy && !S.flight && S.group && !S.group.turn && !partnerSwingsNow());
const watchBar = document.createElement("div"), watchText = document.createElement("span"), watchSkip = document.createElement("button");
watchBar.className = "gf-watch";
watchBar.hidden = true;
watchBar.setAttribute("role", "status");
watchSkip.type = "button";
watchSkip.className = "gf-btn sm";
watchSkip.textContent = "⏭ Skip to my ball";
watchSkip.dataset.tip = "Back to your own ball (Esc)";
watchSkip.onclick = () => (watch.skip(), setBar());
watchBar.append(watchText, watchSkip);
document.getElementById("ui")?.append(watchBar);
function setBar() {
  const on = (watch.phase === "watch" || watch.phase === "flight") && watch.who && W.member;
  watchBar.hidden = !on;
  document.documentElement.classList.toggle("gf-watching", Boolean(on));
  if (on) watchText.textContent = `👀 ${caption(W.member, S.hole?.pin, watch.who.team ? `${watch.who.name} swings your ball` : watch.who.name, watch.phase === "flight")}`;
}
// Esc goes back to your ball while you watch (before the page's own Esc: the Menu), unless a sheet is open
addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Escape" || !(watch.phase === "watch" || watch.phase === "flight") || document.querySelector(".gf-modal, .inv-pick, .pm-panel:not([hidden])")) return;
    watch.skip();
    setBar();
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
/** Where the watched side is aiming: what they've lined up, or straight at the pin. */
const watchedAim = (at) => W.member?.aim?.aim ?? Math.atan2(S.hole.pin.x - at.x, S.hole.pin.z - at.z);
/** The watched player's Sendling: one avatar, dressed as theirs (sendlings.mjs lookOf, with the party's answer). */
async function dressThem(look) {
  const key = JSON.stringify(look ?? null);
  if (W.themBusy || (W.them && W.themLook === key)) return;
  W.themBusy = true;
  try {
    if (!W.them) (W.them = await loadMe(getManifest()?.avatar?.height ?? 1.8, look)), (W.swing = createGolfer(W.them, W.them.userData.av)), (W.them.visible = false), scene.add(W.them);
    else if (look) await dressAvatar(W.them.userData.av, { sendling: look }).catch(() => {});
    W.themLook = key;
  } catch {}
  W.themBusy = false;
}
function frameWatch(dt, now) {
  if (!S.round || !S.hole) return;
  const was = watch.phase, o = watch.who && !watch.who.team ? others.get(watch.who.id) : null;
  const ph = watch.step({ target: S.round.state === 0 && !S.busy && !S.flight ? W.target : null, flying: Boolean(o?.fly), dt });
  if (ph !== was) {
    setBar();
    if (ph === "handoff" && mySwingNow()) ui.news("⛳ Your shot", 1.8);
  }
  // your lined-up swing: out with a sooner poll when it changes (watch.js sendGate: at most once a second)
  if (mySwingNow() && aimOut(now, { club: S.club, aim: S.aim, shape: S.shape ?? 0 })) pollGroup();
  const watching = (ph === "watch" || ph === "flight") && watch.who && W.member;
  // their Sendling at address on their ball (where they swung from while it's in the air)
  if (watching && !watch.who.team) {
    dressThem(W.member.look);
    if (W.them) {
      const at = o?.fly ? { x: o.fly.from[0], z: o.fly.from[1] } : W.member.ball, a = watchedAim(at), fx = Math.sin(a), fz = Math.cos(a);
      const px = at.x + fz * STAND, pz = at.z - fx * STAND;
      W.them.position.set(px, C.heightAt(px, pz), pz);
      W.them.rotation.y = a - Math.PI / 2;
      W.them.visible = true;
      // (at the ball: a waggle; once it's away: the swing that sent it, and its finish)
      const id = (o?.fly ? W.member.last?.club : W.member.aim?.club) ?? (W.member.ball?.lie === "green" ? "P" : "7i"), putt = id === "P";
      W.swing.pose(o?.fly ? swingAt(HIT + o.fly.t * 1.6, putt ? TOP.putt : TOP.full, putt) : 0.05 * Math.max(0, Math.sin(now / 420)), id);
      W.them.userData.av?.update(dt, now / 1000);
    }
  } else if (W.them) W.them.visible = false;
  // what they're lining up: the aim line and where a full swing of that club comes down (a putt: to the hole)
  const m = W.member, show = watching && ph === "watch" && m?.aim;
  if (show) {
    const at = watch.who.team ? S.ball : m.ball, a = m.aim.aim, pin = S.hole.pin, toPin = Math.hypot(pin.x - at.x, pin.z - at.z);
    const putt = m.aim.club === "P" || at.lie === "green", D = putt ? toPin : Math.min(CLUB.get(m.aim.club)?.carry ?? toPin, toPin + 40);
    const key = `${at.x},${at.z},${a},${D}`;
    if (key !== W.lineKey) {
      W.lineKey = key;
      const ex = at.x + Math.sin(a) * D, ez = at.z + Math.cos(a) * D;
      wLine.set(along(at.x, at.z, ex, ez));
      wRing.position.set(ex, C.heightAt(ex, ez) + 0.06, ez);
      wRing.scale.setScalar(Math.max(putt ? 0.12 : 0.6, D * (putt ? 0.03 : 0.022)));
    }
  }
  wLine.mesh.visible = wRing.visible = Boolean(show);
  if (watching) aimLine.mesh.visible = ring.visible = breakLine.mesh.visible = arcLine.mesh.visible = false; // (yours waits till it's your swing)
}
/** The camera on the watched side: behind their ball down their line, or after their ball in the air. 0: not now. */
function watchCam() {
  const m = W.member, o = others.get(watch.who.id);
  if (!m?.ball) return 0;
  if (o?.fly) {
    const p = o.ball.position, f = o.fly, dx = f.to[0] - f.from[0], dz = f.to[1] - f.from[1], d = Math.hypot(dx, dz) || 1;
    camGoal.set(p.x - (dx / d) * 14, Math.max(p.y + 4, C.heightAt(p.x, p.z) + 6), p.z - (dz / d) * 14);
    lookGoal.copy(p);
    return 2.2;
  }
  const at = m.ball, a = watchedAim(at), fx = Math.sin(a), fz = Math.cos(a), green = at.lie === "green" || at.lie === "fringe";
  const back = green ? 4.2 : 6.5, up = green ? 1.8 : 2.6, ahead = green ? Math.min(12, Math.hypot(S.hole.pin.x - at.x, S.hole.pin.z - at.z)) : 40;
  const cx = at.x - fx * back - fz * 0.6, cz = at.z - fz * back + fx * 0.6, gy = C.heightAt(at.x, at.z);
  camGoal.set(cx, C.heightAt(cx, cz) + up + 0.4, cz);
  lookGoal.set(at.x + fx * ahead, gy + (green ? 0 : 1.5), at.z + fz * ahead);
  return 2.2;
}

// the 🎯 and ⛳ tags over the course: how far your swing carries and where it lands, and the pin (off screen, its tag
// waits at the edge pointing the way). Screen-reader users have the same numbers in the HUD's distance panel.
const tagV = new THREE.Vector3();
function tagEl(cls, icon) {
  const t = document.createElement("div");
  t.className = `gf-tag ${cls}`;
  t.setAttribute("aria-hidden", "true");
  t.hidden = true;
  const inner = document.createElement("div");
  inner.className = "gf-tag-in";
  const i = document.createElement("span");
  i.className = "gf-tag-i";
  i.textContent = icon;
  const b = document.createElement("b"), small = document.createElement("small"), arrow = document.createElement("i");
  arrow.className = "gf-tag-arrow";
  inner.append(i, b, small);
  t.append(arrow, inner);
  document.getElementById("ui").prepend(t); // (under the HUD's panels)
  return { t, b, small, arrow, text: "" };
}
const pinTag = tagEl("gf-pin-tag", "⛳"), aimTag = tagEl("gf-aim-tag", "🎯"), farTag = tagEl("gf-far-tag", "🚀");
let tagBounds = { top: 70, bottom: innerHeight - 160 }, tagBoundsT = 0;
function placeTag(tag, x, y, z, edge) {
  // (in VR it hangs right there, over the course: vr/floats.js. Its x and y are for the two tags' sake: how far apart you see them)
  if (SEE.on) {
    (tag.t._at ??= new THREE.Vector3()).set(x, y, z), flag(tag.t, "edge", false), (tag.t.style.transform = `translate(${innerWidth >> 1}px, ${innerHeight >> 1}px)`);
    const e = (SEE.cam ?? camera).matrixWorld.elements, dx = x - e[12], dz = z - e[14], a = Math.atan2(dx, dz) - S.aim;
    (tag.x = -Math.atan2(Math.sin(a), Math.cos(a)) / SEE.px), (tag.y = -Math.atan2(y - e[13], Math.hypot(dx, dz)) / SEE.px);
    return (tag.on = true);
  }
  tagV.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
  const behind = tagV.z > 0;
  tagV.applyMatrix4(camera.projectionMatrix);
  const sx = behind ? -tagV.x : tagV.x, sy = behind ? -tagV.y : tagV.y, W = innerWidth, { top, bottom } = tagBounds;
  const px = ((sx + 1) / 2) * W, py = ((1 - sy) / 2) * innerHeight;
  if (!behind && px > 8 && px < W - 8 && py > top + 40 && py < bottom) {
    tag.t.style.transform = `translate(${px}px, ${py}px)`;
    tag.t.classList.remove("edge");
    (tag.x = px), (tag.y = py), (tag.on = true);
    return true;
  }
  tag.on = false;
  if (!edge) return false;
  // off screen: whole, inside the edge of the view, on the line from its middle toward it, the arrow just outside the
  // tag pointing the way
  const hw = (tag.w || 100) / 2, hh = 16;
  const cx = W / 2, cy = (top + bottom) / 2, dx = px - cx || 0.001, dy = behind && Math.abs(py - cy) < 1 ? 1 : py - cy;
  const k = Math.min((W / 2 - hw - 30) / Math.abs(dx), ((bottom - top) / 2 - hh - 30) / Math.abs(dy));
  const a = Math.atan2(dy, dx), reach = Math.min(hw / Math.max(1e-3, Math.abs(Math.cos(a))), hh / Math.max(1e-3, Math.abs(Math.sin(a)))) + 12;
  tag.t.style.transform = `translate(${cx + dx * k}px, ${cy + dy * k}px)`;
  tag.t.classList.add("edge");
  tag.arrow.style.transform = `translate(-50%, -50%) rotate(${a}rad) translateX(${reach}px)`;
  return true;
}
const say = (tag, text, small = "") => {
  if (tag.text === text + small) return;
  tag.text = text + small;
  tag.b.textContent = text;
  tag.small.textContent = small;
  tag.small.hidden = !small;
  // (how wide it is only changes with how much it says: asked at every new number, a ball in the air costs a page layout a picture)
  const long = `${text.length} ${small}`;
  if (tag.long !== long) (tag.long = long), (tag.w = tag.t.querySelector(".gf-tag-in").offsetWidth);
};
const metres = (d) => (d < 30 ? `${d.toFixed(1)} m` : `${Math.round(d)} m`);
function frameTags(aimAt, now) {
  if (now - tagBoundsT > 500) {
    tagBoundsT = now;
    const bar = document.querySelector(".gf-bar")?.getBoundingClientRect(), head = document.querySelector(".gf-hole")?.getBoundingClientRect();
    tagBounds = { top: head ? Math.min(innerHeight * 0.3, head.bottom) : 70, bottom: bar && bar.top > innerHeight * 0.4 ? bar.top - 14 : innerHeight - 20 };
  }
  const playing = Boolean(S.round && S.hole && S.ball && S.round.state === 0);
  const pin = S.hole?.pin, py = pin ? C.heightAt(pin.x, pin.z) + 2.55 : 0;
  // (from the tee in a headset: how far your ball has come, over it; the pin says its own again once it's down)
  const F = S.flight, b = ballMesh.position, gone = playing && F?.hit && fromTee() ? Math.hypot(b.x - F.path[0][0], b.z - F.path[0][2]) : 0;
  tracer.mesh.visible = farBall.visible = gone > 0;
  hide(farTag.t, !(gone > 5 && S.club !== "P" && placeTag(farTag, b.x, b.y, b.z, false)));
  if (!farTag.t.hidden) say(farTag, `${Math.round(gone)} m`);
  hide(pinTag.t, gone > 0 || !(playing && pin && placeTag(pinTag, pin.x, py, pin.z, true)));
  if (!pinTag.t.hidden) say(pinTag, metres(Math.hypot(pin.x - S.ball.x, pin.z - S.ball.z)));
  // 🎯: off when the ball's in the air, it's someone else's swing to watch, or it sits on the pin (the ⛳ says it)
  const onPin = aimAt && pin && Math.hypot(aimAt.x - pin.x, aimAt.z - pin.z) < Math.max(1.2, aimAt.dist * 0.03);
  const showAim = playing && aimAt && !S.flight && !S.busy && watch.phase !== "watch" && !onPin && placeTag(aimTag, aimAt.x, aimAt.y + 0.4, aimAt.z, false);
  hide(aimTag.t, !showAim);
  if (showAim) {
    say(aimTag, metres(aimAt.dist), aimAt.lie === "cup" ? "In!" : aimAt.lie && !aimAt.putt ? LAND_NAME[aimAt.lie] ?? "" : "");
    mark(aimTag.t, "lie", aimAt.lie && LAND_COLOR[aimAt.lie] ? (aimAt.lie === "water" || aimAt.lie === "ob" ? "bad" : "warn") : "");
  }
  // the two tags never sit on each other: where they would, the nearer one (lower on the screen) hangs under its spot
  const both = showAim && aimTag.on && !pinTag.t.hidden && pinTag.on;
  const clash = both && Math.abs(aimTag.x - pinTag.x) < ((aimTag.w || 100) + (pinTag.w || 100)) / 2 + 6 && Math.abs(aimTag.y - pinTag.y) < 40;
  const low = clash ? (aimTag.y >= pinTag.y ? aimTag : pinTag) : null;
  for (const t of [aimTag, pinTag]) flag(t.t, "under", t === low);
}
/** Your swing: back with your finger (or the meter), then down through the ball the moment the server has the shot, and on into the finish. */
function frameSwing(dt) {
  if (!golfer) return;
  const putt = S.club === "P", top = putt ? TOP.putt : TOP.full, m = ui.meterNow();
  if (swing.t >= 0) {
    const was = swing.t, wait = HIT * 0.5; // (no further than halfway down till the answer's in: a beat at the top, as a real one has)
    swing.t += dt;
    if (!swing.clear && swing.t > wait) swing.t = wait;
    if (was < HIT && swing.t >= HIT) struck();
    swing.theta = swingAt(swing.t, swing.from, putt);
    if (swing.t > 1.5 && !S.busy) swing.t = -1;
  } else if (m.phase === "back" || m.phase === "through") swing.theta = top * Math.pow(Math.min(1, m.club ?? m.power), 0.8); // (the club follows your finger)
  else if (m.phase === "hold" || m.phase === "up" || m.phase === "down") swing.theta = top * Math.pow(Math.min(1, m.power), 0.8);
  else swing.theta += (0 - swing.theta) * Math.min(1, dt * 5);
  golfer.holding = me.userData.now !== "Cheer";
  golfer.pose(swing.theta, S.club);
  // the head's streak, only while it's fast: the last twelfth of a second of its way
  const t = swing.t, on = t > HIT * 0.6 && t < HIT + 0.3 && !putt;
  if (on) me.updateWorldMatrix(true, false);
  streak.set(on ? Array.from({ length: 24 }, (_, i) => golfer.headAt(swingAt(Math.max(HIT * 0.5, t - 0.085 * (1 - i / 23)), swing.from, putt), putt)) : []);
}
/** The club meets the ball: heard, felt, and seen in the grass (or the sand) it takes with it. */
function struck() {
  const b = ballMesh.position, F = S.flight, putt = S.club === "P";
  if (!F) return;
  F.hit = true;
  S.cam = "flight";
  Chip.play("golfHit", { at: golfAt(b.x, b.y, b.z), k: F.power, putt, ref: 6, range: 120 });
  if (!putt) spray.at(F.from === "bunker" ? "sand" : F.from === "tee" ? "dust" : "turf", b.x, b.y - 0.04, b.z, [Math.sin(S.aim), Math.cos(S.aim)], F.power);
}
/** The ball's first landing: turf, sand or water thrown up. */
function splat(p) {
  const lie = C.lieAt(p.x, p.z);
  spray.at(lie === "water" ? "water" : lie === "bunker" ? "sand" : "dust", p.x, C.heightAt(p.x, p.z), p.z, [0, 0], 0.8);
}
const ballWas = new THREE.Vector3(), ballFrom = new THREE.Vector3(), axis = new THREE.Vector3(), dq = new THREE.Quaternion();
/** Where the ball is on a flight's path at sample k (15 a second), its middle a little over the ground. */
function along3(p, k, out) {
  const i = Math.min(p.length - 1, Math.floor(k)), f = Math.min(1, k - i), a = p[i], b = p[Math.min(p.length - 1, i + 1)];
  return out.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f + 0.03, a[2] + (b[2] - a[2]) * f);
}
/** The ball turns as it goes: over its radius along the ground, backspin in the air. */
function rollBall(dt) {
  const p = ballMesh.position, dx = p.x - ballWas.x, dz = p.z - ballWas.z, d = Math.hypot(dx, dz);
  ballWas.copy(p);
  if (d < 1e-5 || d > 5) return;
  const low = p.y - C.heightAt(p.x, p.z) < 0.1;
  ballMesh.quaternion.premultiply(dq.setFromAxisAngle(axis.set(dz / d, 0, -dx / d), low ? Math.min(d / 0.045, 1.2) : -dt * 40));
}
// the gallery round the hole you're on (props.js): it murmurs, and goes up when you hit a good one
let gallery = null, galleryFor = 0;
async function galleryAt(h) {
  if (galleryFor === h.n) return;
  galleryFor = h.n;
  gallery?.dispose(), (gallery = null);
  const g = await createGallery(renderer, C, h, { coarse }).catch((e) => (console.warn("the hole stays quiet", e), null));
  if (!g) return;
  if (galleryFor !== h.n) return g.dispose();
  (gallery = g), scene.add(g.group);
}
// in VR (vr/see.js): the golfer's eyes, the club in your hand. By hand you stand over the ball, the flag on your left (a
// left-hander's on the right); with the pulled swing or the button, a little back from it, turned to the flag
SEE.page = {
  line: 0.6,
  me() {
    if (!S.round || !S.ball || !me?.visible) return null;
    if (!byArm()) return { x: me.position.x, y: me.position.y + 1.5, z: me.position.z, yaw: S.aim + Math.PI - 0.6, goes: true, hide: me };
    const s = VP.hand === "left" ? -1 : 1, x = S.ball.x + Math.cos(S.aim) * standing * s, z = S.ball.z - Math.sin(S.aim) * standing * s, floor = C.heightAt(x, z);
    return { x, y: floor + 1.5, z, floor, yaw: S.aim + Math.PI - (Math.PI / 2) * s, goes: true, hide: me };
  },
  hands: byHand,
  swipe: () => byArm() || Boolean(ui.swipeMode),
  gear: () => (S.round && S.ball ? { key: `club ${S.club} ${byArm()}`, make: () => {
    const c = createClub();
    c.kind(S.club), (c.rotation.x = Math.PI), (inHand = byArm() ? c : null);
    return new THREE.Group().add(c);
  } } : null),
  ground: () => ballMesh.position.y,
};
let last = performance.now(), padPrev = [], aimHeldT = 0, stickOn = false, stickRest = 0;
const FOCUS = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return; // (the frame-rate cap leaves this one out)
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const m of mixers) m.update(dt);
  frameSwing(dt);
  standing += (standOf(S.club) - standing) * Math.min(1, dt * 5);
  me?.userData.av?.update(dt, now / 1000);
  turf.tick(dt), spray.tick(dt), gallery?.tick(dt);
  nature.update(dt, now / 1000, camera);
  frameMates(dt);
  // aiming: the arrows (or the stick), slower with Shift
  if (S.round && !S.busy && !S.flight) {
    const turn = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0) + ui.aimHeld();
    // the right stick swings in Swipe (pull it back, push it through), as the course does under a finger
    if (navigator.getGamepads?.()[0] && ui.swipeMode) {
      const p = navigator.getGamepads()[0], sx = p.axes[2] ?? 0, sy = p.axes[3] ?? 0, full = 100, t = now / 1000;
      if (!stickOn && sy > 0.25 && !ui.swiping) stickOn = ui.swipeStart(0, 0, t, { follow: 35, full });
      if (stickOn) {
        ui.swipeMove(sx * full, sy * full, t);
        // a stick let go springs back to the middle: resting there a moment is no swing, just a pull let go
        stickRest = Math.hypot(sx, sy) < 0.12 ? stickRest + dt : 0;
        if (!ui.swiping) stickOn = false;
        else if (stickRest > 0.25) ui.swipeCancel(), ui.news(SEE.on && VP.arms === "on" ? "Swing on through, past where you started" : "Push the stick up through the ball to hit", 1.6), (stickOn = false);
      }
    }
    const pad = navigator.getGamepads?.()[0];
    let pturn = 0;
    if (pad) {
      pturn = Math.abs(pad.axes[0]) > 0.2 ? -pad.axes[0] : 0;
      const press = (i) => pad.buttons[i]?.pressed && !padPrev[i];
      if (press(0)) ui.padDown();
      if (padPrev[0] && !pad.buttons[0]?.pressed) ui.padUp();
      if (press(4)) ui.clubStep(-1);
      if (press(5)) ui.clubStep(1);
      if (press(2)) askCaddy(true);
      if (press(9)) ui.card();
      padPrev = pad.buttons.map((b) => b.pressed);
    } else if (padPrev.length) ui.padLost(), (padPrev = []), (stickOn = false);
    // (a tap nudges it a fraction of a degree; held, it speeds up to the full turn: fine and fast both)
    aimHeldT = turn || pturn ? aimHeldT + dt : 0;
    const rate = (keys.has("Shift") ? 0.12 : S.ball?.lie === "green" ? 0.18 : 0.5) * (0.15 + 0.85 * Math.min(1, aimHeldT / 0.7));
    if (turn || pturn) (S.aim += (turn + pturn) * rate * dt), placeAtBall();
  }
  // the flight: along the server's path at 15 samples a second
  if (S.flight?.hit) {
    const p = S.flight.path;
    S.flight.k = Math.min(p.length - 1, S.flight.k + dt * 15);
    const k = Math.floor(S.flight.k);
    along3(p, S.flight.k, ballMesh.position);
    if (S.flight.was) {
      // (struck by hand: from the page's own flight over to the server's)
      const w = Math.min(1, (S.flight.over += dt / 0.6));
      ballMesh.position.lerp(along3(S.flight.was, S.flight.k, ballFrom), 1 - w * w * (3 - 2 * w));
      if (w >= 1) S.flight.was = null;
    }
    const far = fromTee(), n = Math.min(far ? 239 : TRAIL - 1, k + 1), pts = [];
    for (let i = 0; i < n; i++) {
      const q = p[Math.max(0, k - n + 1 + i)];
      pts.push([q[0], q[1] + 0.03, q[2]]);
    }
    (far ? tracer : trail).set([...pts, ballMesh.position]);
    // (the dot comes in as the ball itself gets smaller than it)
    farBall.position.copy(ballMesh.position);
    farBall.material.opacity = Math.min(1, Math.max(0, Math.hypot(ballMesh.position.x - p[0][0], ballMesh.position.z - p[0][2]) / 8 - 1));
    rollBall(dt);
    // its first landing, heard where it comes down
    const bp = ballMesh.position, above = bp.y - C.heightAt(bp.x, bp.z);
    if (above > 1) S.flight.up = true;
    else if (S.flight.up && !S.flight.down && above < 0.2) (S.flight.down = true), Chip.play("golfLand", { at: golfAt(bp.x, bp.y, bp.z), ref: 8, range: 300 }), splat(bp);
    if (S.flight.k >= p.length - 1 && S.flight.res && !S.flight.was) landed();
  }
  // the caddy walks to where it's going
  if (caddy?.userData.target) {
    const tg = caddy.userData.target, dx = tg.x - caddy.position.x, dz = tg.z - caddy.position.z, d = Math.hypot(dx, dz);
    if (d > 0.4) {
      const sp = Math.min(d, (d > 30 ? 7 : 2.2) * dt);
      caddy.position.x += (dx / d) * sp;
      caddy.position.z += (dz / d) * sp;
      caddy.position.y = C.heightAt(caddy.position.x, caddy.position.z);
      caddy.rotation.y = Math.atan2(dx, dz);
      play(caddy, "Walk");
    } else {
      caddy.rotation.y += (tg.face - caddy.rotation.y) * Math.min(1, dt * 3);
      if (caddy.userData.now === "Walk") play(caddy, "Idle");
    }
  }
  // the flag in the wind
  const w = S.round?.wind;
  if (S.hole && w) {
    const blow = Math.hypot(w.x, w.z);
    WIND.uT.value += dt, (WIND.uBlow.value = Math.min(1, blow / 7));
    for (const f of flags) if (f.visible) f.userData.flag.rotation.y = Math.atan2(w.x, w.z) - Math.PI / 2 + Math.sin(now / 900) * 0.12;
  }
  // the aim: the arc your swing flies and the ring where it comes down (a putt on the green: its roll and where it stops)
  let aimAt = null;
  if (S.ball && !S.flight) {
    const b = ballMesh.position, m = ui.meterNow(), lie = S.ball.lie === "tee" ? "tee" : S.ball.lie, putt = S.club === "P";
    const onGreen = S.ball.lie === "green" || S.ball.lie === "fringe";
    // how hard: the swing under way (by hand, the practice swing you just took), else your tapped spot, else the caddy's word, else a full swing
    const took = S.tried && S.tried.club === S.club && performance.now() < S.tried.until ? S.tried : null;
    const power = took ? took.power : m.phase !== "idle" ? m.power : S.target ? powerFor(S.club, lie, S.target) : S.lastRead && S.lastRead.club === S.club ? powerFor(S.club, lie, putt ? S.lastRead.dist + 0.35 : S.lastRead.plays) : 1;
    const flown = !putt && !S.busy ? arcFor(power, took ?? S) : null;
    arcLine.mesh.visible = Boolean(flown);
    // a putt: on the green its very roll; off it, the straight line and how far
    const D = putt ? (took || m.phase !== "idle" ? reach("P", lie, took ? power : m.power).total : S.target ?? (S.lastRead ? S.lastRead.dist : null)) : null;
    const rolled = putt && onGreen && D != null && !S.busy ? breakFor(took || m.phase !== "idle" ? (took ? power : m.power) : powerFor("P", lie, D), took ?? S) : null;
    breakLine.mesh.visible = Boolean(rolled);
    aimLine.mesh.visible = putt && !rolled;
    if (aimLine.mesh.visible) {
      const len = onGreen ? 6 : 30;
      aimLine.set(along(b.x, b.z, b.x + Math.sin(S.aim) * len, b.z + Math.cos(S.aim) * len));
    }
    ring.visible = !S.busy && Boolean(flown || rolled || (putt && D != null));
    if (ring.visible) {
      const rx = flown ? flown.x : rolled ? rolled.rest.x : b.x + Math.sin(S.aim) * D, rz = flown ? flown.z : rolled ? rolled.rest.z : b.z + Math.cos(S.aim) * D;
      const dist = flown ? flown.carry : Math.hypot(rx - b.x, rz - b.z), sc = Math.max(putt ? 0.12 : 0.9, dist * (putt ? 0.03 : 0.026));
      ring.position.set(rx, C.heightAt(rx, rz) + 0.06, rz);
      ring.scale.setScalar(sc);
      ring.material.color.set(m.power > 1 ? "#f4f6f0" : rolled?.holed ? "#36d1ff" : (flown && LAND_COLOR[flown.lie]) || "#c6f000"); // white: too hard; blue: it drops; amber: rough or sand; red: water or out
      aimAt = { x: rx, y: C.heightAt(rx, rz), z: rz, dist, lie: flown?.lie ?? (rolled?.holed ? "cup" : null), putt };
    }
  } else aimLine.mesh.visible = ring.visible = breakLine.mesh.visible = arcLine.mesh.visible = false;
  // the pin's glow: the halo round the flag, the beam over it (out of the way once you're near)
  if (S.hole && S.round) {
    const f = flags[S.hole.n - 1], p = f.position, d = Math.hypot(camera.position.x - p.x, camera.position.z - p.z), pulse = 0.5 + 0.5 * Math.sin(now / 420), far = Math.max(0, Math.min(1, (d - 20) / 45));
    pinHalo.visible = true;
    pinHalo.material.color.set(f.userData.color);
    pinHalo.position.set(p.x, p.y + 2.0, p.z);
    const hs = Math.max(1.6, Math.min(18, d * 0.04));
    pinHalo.scale.set(hs, hs, 1);
    pinHalo.material.opacity = (0.4 + 0.25 * pulse) * (0.45 + 0.55 * far);
    pinBeam.visible = far > 0.02;
    pinBeam.material.color.set(f.userData.color);
    pinBeam.position.set(p.x, p.y + 2.35, p.z);
    const br = Math.max(0.12, Math.min(2.4, d * 0.0055));
    pinBeam.scale.set(br, Math.max(14, Math.min(70, d * 0.2)), br);
    pinBeam.material.opacity = (0.3 + 0.15 * pulse) * far;
  } else pinHalo.visible = pinBeam.visible = false;
  frameWatch(dt, now);
  const rate = S.round ? camAims() : 0.5;
  if (!S.round) {
    // the lobby: a slow flight over the first hole
    const t = now / 1000 * 0.05, h = C.holes[0];
    camGoal.set(h.tee.x + Math.sin(t) * 140, 70, h.tee.z - 200 + Math.cos(t) * 140);
    lookGoal.set(h.green.x, 0, h.green.z + 120);
  }
  camera.position.lerp(camGoal, Math.min(1, dt * rate));
  lookNow.lerp(lookGoal, Math.min(1, dt * rate * 1.4));
  camera.lookAt(lookNow);
  camera.updateMatrixWorld();
  frameTags(aimAt, now);
  ui.frame(dt);
  camera.updateMatrixWorld();
  Space.listen(camera); // 3D sound: the ears are the camera's
  // (the shadows are sharpest round you; from the lobby, over what the camera looks at)
  cinema.update(dt, S.ball ? (S.flight?.hit ? FOCUS.copy(ballMesh.position) : FOCUS.copy(me?.position ?? ballMesh.position)) : FOCUS.copy(lookNow));
  E.render(dt);
}
function resize() {
  E.resize();
  camera.fov = innerWidth >= innerHeight ? 52 : 60; // (a phone held upright: wider, so you and the flag are both in it)
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
requestAnimationFrame(frame);
stands();

// a round going on in this tab comes back; else the lobby
(async () => {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem("send.golf.round") ?? "null");
  } catch {}
  if (saved?.id) {
    try {
      const r = await apiSure("state", { round: saved.id, token: saved.token }), cup = cupHere();
      if (r.state === 0 && (!cup || cup.party === r.grp)) { // (a tournament's round first, whatever was going on here)
        S.token = saved.token;
        return begin(r);
      }
    } catch {}
    forget();
  }
  music();
  ui.lobby();
})();
expose("sendGolf", { C, S, E, cinema, turf, scene, camera, api, ball: ballMesh, get golfer() { return golfer; }, get gallery() { return gallery; }, swing, start, swingIt, CLUB, ui, get me() { return me; }, get watch() { return watch.phase; } });
