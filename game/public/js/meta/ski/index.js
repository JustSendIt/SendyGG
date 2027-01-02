// The ring of mountains round the world as ground, the world's edge, and the six ski areas on it (UNIVERSE.md §4 "The
// mountains and the ski resort"; the maths is resort.js, shared with the server's game/meta/ski.mjs). world.js installs
// it once the sky is up and calls update() every frame; a failure here never stops the world.
//
// - Ground: the whole ring as it's drawn (colliders.ground, scene.js groundAt), the camera kept out of it (colliders.ray,
//   lifted over a cliff behind you), the ring's border for skis (player.js keeps it for the rest), the mountains' shore for
//   the jet skis (meta.landAt), and the mountains' own region of the world (meta.netRegion → "ski") whenever you're on them.
// - Skiing (ride.js, through player.js hooks.ski): skis go on once you leave the plaza onto the snow and come off on
//   the plaza; tricks in the air ("Send It!" for a big one), the claim to the server (`{t:"ski", k:"trick"}`), crashes.
// - The chairlifts (E at a lift's base; Space on the chair hops to the top), the Sky Gondola between the Launchpad and
//   Send Summit (and every area's kiosk home), the Lodge and the gear huts (gear, hud.js), the Send Cup (timer and gates
//   as you ski; heats from the start hut), the boards.
// - Other skiers' gear (gear.js) from their card's `ski`, and their tricks over their heads.
//
//   window.metaSki: { M, state, ride, gear, openLodge, openSheet, goTo(spot), board(lift) }
import { P } from "../../state.js";
import { onRh, rhApi, rhSignedIn } from "../../sendrh/rh.js";
import { toast } from "../../ui.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import { loadSky } from "../skyworld.js";
import { createBoundary } from "./boundary.js";
import { createGearRig } from "./gear.js";
import { createSleds } from "../sled/index.js";
import { createBikes } from "../bike/index.js";
import { createMotos } from "../moto/index.js";
import { createAtvs } from "../atv/index.js";
import { createPowder } from "./powder.js";
import { createSkiHud, fmt } from "./hud.js";
import { EDGE, holdLine } from "../edge.js";
import { BEACH } from "../terrain.js";
import { BOARD_ANIM, cleanGear, crossAt, DECK, DECK_GATE, defaultGear, GONDOLA_ANIM, LIFT, mountainsOf, SKI_ANIM, SKY_PORT } from "./resort.js";
import { gondolaHop, HOP, liftHop, rideLeft, rideTime } from "./hop.js";
import { createRide, RAIL, SKI } from "./ride.js";
import { NITRO, nitroStep } from "../rocket.js";
import { CABIN } from "./cabin.js";
import { buildResort } from "./scene.js";
import { mountainMap } from "./minimap.js";
import { installPeak, raiseSpire } from "../peak/index.js";
import { breath } from "../../engine/breath.js";
import { ROCK } from "../peak/rock.js";
import { busyWhile } from "../../engine/rejoin.js";
import { serverRegion } from "../region.js";
import { WAIT, createWait } from "../wait.js";
import { SEE } from "../../vr/see.js";

/** A line's name in a sentence: "the Comet Cruiser", but "Sendy's Sunset Sky Ride". */
const the = (name) => (/^Sendy's /.test(name) ? name : `the ${name}`);

const SIT = 0; // m: your feet's point over the chair's seat (sitting, the avatar drops its hips onto it: avatar.js hipY)
const GUEST_KEY = "meta3d.skiGear";

/**
 * @param o.skyApi skyworld.js installSky's api (the ranges' uniforms)
 * @param o.up     called once all that's seen from afar stands. The rest waits for meta.rest() (world.js: till you're let in)
 */
export async function installSki({ meta, hud, layer, skyApi, up = () => {} }) {
  if (!skyApi?.ranges) throw new Error("the ski resort needs the sky");
  if (!document.querySelector('link[href="/css/meta-ski.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-ski.css" }));
  const sky = await loadSky();
  const M = mountainsOf(sky.doc);
  const { player, colliders, bus, avatar } = meta;
  const [cx, cz] = M.center;
  const NEAR2 = 560 * 560; // closer than this to the islands' centre, no mountain is near
  const farOut = (x, z) => (x - cx) ** 2 + (z - cz) ** 2 > NEAR2;

  // --- the mountains are ground (what's drawn: the snow, the ranges' triangles); the camera stays out of them ----------
  // (R, the resort's meshes, is built below: the snow's heights are read once it is)
  let groundAt = (x, z) => M.heightAt(x, z);
  const ground0 = colliders.ground, ray0 = colliders.ray;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = ground0(x, z, footY, step, roofs);
    if (!farOut(x, z)) return g;
    // a heightfield: above your feet it's still the ground (a steep face lifts you onto it, never lets you into it)
    const h = groundAt(x, z);
    return h > g && h > -30 ? h : g;
  };
  colliders.ray = (o, d, maxT) => {
    const best = ray0(o, d, maxT);
    if (!farOut(o.x, o.z)) return best;
    const end = Math.min(best, maxT);
    for (let t = 0.5; t < end; t += 0.5) if (o.y + d.y * t < groundAt(o.x + d.x * t, o.z + d.z * t) + 0.5) return Math.max(0.3, t - 0.5);
    return best;
  };
  // the camera's shortest pull-in (camera.js) can still leave it in a cliff or a chute's wall behind you: after it's
  // placed, lift it until it's over what's drawn and sees you past any lip in between
  function liftCam() {
    const c = meta.camera.position, f = meta.cam.state.focus;
    if (!farOut(c.x, c.z) || meta.cam.view !== "third") return;
    const clear = (y) => {
      for (let i = 0; i < 8; i++) {
        const t = i / 9, qx = c.x + (f.x - c.x) * t, qz = c.z + (f.z - c.z) * t;
        if (y + (f.y - y) * t < groundAt(qx, qz) + 0.35) return false;
      }
      return true;
    };
    if (clear(c.y)) return;
    let y = Math.max(c.y, groundAt(c.x, c.z) + 0.35);
    for (let k = 0; k < 28 && !clear(y); k++) y += 0.5;
    c.y = y;
    meta.camera.lookAt(f);
  }
  const camUpdate0 = meta.cam.update, camSnap0 = meta.cam.snap;
  meta.cam.update = (...a) => (camUpdate0.apply(meta.cam, a), liftCam());
  meta.cam.snap = (...a) => (camSnap0.apply(meta.cam, a), liftCam());
  const groundNormal = (x, z, out = [0, 1, 0], e = 0.5) => {
    const hx = groundAt(x + e, z) - groundAt(x - e, z), hz = groundAt(x, z + e) - groundAt(x, z - e);
    const n = Math.hypot(hx, 2 * e, hz);
    out[0] = -hx / n;
    out[1] = (2 * e) / n;
    out[2] = -hz / n;
    return out;
  };
  // the mountains are a region of the world of their own (game/meta/ski.mjs SKI_REGION); space comes first
  let onMtn = false;
  const net0 = meta.netRegion;
  let S = null; // (your skiing, below: the world's socket may open, and ask where you are, while the mountains are still being built)
  const mtnNow = () => {
    const p = player.pos;
    return (S && S.mode !== "off") || (farOut(p.x, p.z) && M.onMountains(p.x, p.z));
  };
  meta.netRegion = () => (net0?.() ?? null) || (mtnNow() ? "ski" : null);

  const R = await buildResort({ meta, M, ranges: skyApi.ranges });
  groundAt = R.groundAt;
  // the Send Spire between Send Summit and Neon Bowl, as it's seen (peak/index.js; its climbing comes below); ?spire=0 leaves it out
  let spire = null;
  await breath();
  try {
    if (new URLSearchParams(location.search).get("spire") !== "0") spire = raiseSpire({ scene: meta.scene, M, groundAt: (x, z) => groundAt(x, z) });
  } catch (e) {
    console.error("the Send Spire could not start", e);
  }
  // the jet skis turn back where the ring's shore comes out of the sea (jetski.js); a swimmer walks out onto it (swim.js)
  meta.landAt = (x, z) => farOut(x, z) && groundAt(x, z) > BEACH.water - 0.5; // (on Sendy Beach's gentle shelf: where it's under half a metre deep)
  player.hooks.shore = (x, z) => (farOut(x, z) ? groundAt(x, z) : null);
  // the mountains' ground under (x, z) (0 off them): high on a summit is still the mountains' air, not space (space.js,
  // daynight.js: the region and the sky's look go by your height over it)
  meta.mountainAt = (x, z) => (farOut(x, z) ? Math.max(0, groundAt(x, z)) : 0);
  const areaById = new Map(M.areas.map((A) => [A.id, A]));
  // the ski area boundary on the ridge tops (the world's edge, edge.js), and a word the first time it holds you (then
  // once a minute for each way it can: on the ground, in the air under its top, held up over the far side)
  const boundary = createBoundary({ scene: meta.scene, center: M.center, groundAt: (x, z) => groundAt(x, z) });
  const borderToldAt = {};
  const offBorder = bus.on("border", ({ p, top } = {}) => {
    const kind = top ? "top" : p && p.y - groundAt(p.x, p.z) > 8 ? "air" : "ground";
    const now = performance.now();
    if (now - (borderToldAt[kind] ?? -Infinity) < 60_000) return;
    borderToldAt[kind] = now;
    const say = {
      ground: "🚧 Out of bounds: the ski area boundary on the ridge tops is the edge of the world",
      air: `🚧 Out of bounds past the ridge tops under ${EDGE.top} m: fly higher to go out round the moon`,
      top: `🚧 Out of bounds below ${EDGE.top} m past the ridge tops: fly back in over the boundary to come down`,
    };
    toast(say[kind], { ms: 3200 });
  });
  let myGear = null;
  const rig = createGearRig(avatar);
  let reducedNow = false; // (reduced motion, as the last frame had it: the gondola's swing keeps still)
  const reduced0 = () => reducedNow;
  S = {
    mode: "off", // off | ski | lift
    lift: null,
    liftDist: 0,
    rideLeft: 0, // s left on a chairlift or a gondola (its skip button shows it)
    skip: false, // the skip button was pressed (as Space)
    hold: false, // a heat's racer waiting at the start
    points: 0,
    run: null, // the Send Cup as you ski it here: { t0, passed, missed, heat }
    boost: false, // nitro's burning: the rocket pack on your back pushes (never in a timed run)
    fire: 0, // its flame, eased in and out (avatar.motion.skiNitro: gear.js draws the pack)
    told: false,
    preview: false, // the Lodge card is up: your gear shows on you while you choose
  };
  const ui = createSkiHud({
    meta,
    layer,
    onSave: saveGear,
    onPreview: (g) => ((S.preview = true), rig.wear(g), rig.show(true)),
    onClose: () => ((S.preview = false), rig.wear(myGear), rig.show(S.mode !== "off")),
    onJoinHeat: () => joinHeat(),
    onGo: (spot) => goTo(spot),
    gearNow: () => myGear,
    areas: M.areas,
    gondolas: R.gondolas,
    town: R.town,
    onSkip: () => (S.skip = true),
  });
  meta.skiUi = ui; // (the trick pop and the flash: surfing shows its tricks the same way)

  // --- your gear: the server's (a Send ID) or this browser's (a guest) -----------------------------------------------
  const wearMine = (g) => {
    myGear = cleanGear(g ?? {}, P.meta3d?.colors) ?? defaultGear(P.meta3d?.colors);
    rig.keep(myGear);
    if (open) dress();
  };
  let open = false; // (the world is: what nobody sees from where you start is made from then on)
  const dress = async () => {
    for (const _ of rig.fitting()) await breath();
  };
  // skis or a snowboard (your gear's `ride`): a board rides sideways (regular +1: left foot first; goofy −1)
  const onBoard = () => myGear?.ride === "board";
  const stanceOf = (g) => (g?.board?.stance === "goofy" ? -1 : 1);
  /** The code the world sends for what you're doing on the snow (SKI_ANIM's kinds), on skis or on a board. */
  const codeOf = (code) => (onBoard() ? BOARD_ANIM : SKI_ANIM).ski + (code - SKI_ANIM.ski);
  try {
    wearMine(JSON.parse(localStorage.getItem(GUEST_KEY) ?? "null"));
  } catch {
    wearMine(null);
  }
  async function loadMine() {
    if (!rhSignedIn()) return;
    try {
      const r = await rhApi("meta/ski");
      if (r.me?.gear) wearMine(r.me.gear);
      ui.setMe(r.me ?? null);
    } catch {}
  }
  avatar.ready.then(() => (wearMine(myGear), loadMine()));
  onRh(() => loadMine());
  async function saveGear(g) {
    wearMine(g);
    try {
      localStorage.setItem(GUEST_KEY, JSON.stringify(myGear));
    } catch {}
    if (!rhSignedIn()) return { saved: false };
    const r = await rhApi("meta/ski", { gear: myGear });
    wearMine(r.gear);
    return { saved: true };
  }

  up();
  await meta.rest?.();
  open = true;
  await dress();

  // --- skiing (in the powder: powder.js) ------------------------------------------------------------------------
  const powder = createPowder({ meta, M, groundAt: (x, z) => groundAt(x, z), now: () => window.metaSocial?.link?.serverNow?.() ?? Date.now(), light: skyApi.ranges.uniforms });
  // the Send Spire (below) stands out of the snow: rock, which nothing that rides the snow by its height goes into
  let peak = null;
  const rockAt = (x, z, m) => Boolean(peak?.rockAt(x, z, m));
  // the Send Snowmobiles parked at every area (sled/index.js); a breath between all these: each builds its models
  await breath();
  const sleds = createSleds({ meta, M, R, groundAt: (x, z) => groundAt(x, z), powderAt: (x, z) => powder.depthAt(x, z), rockAt, ui, stopSki: (why) => S.mode !== "off" && stopSki(why) });
  // a tip shown once per browser (the bike's and the motorbike's keys, as the skis' own skiTold)
  const firstTime = (k) => !P.meta3d?.[k] && ((P.meta3d = { ...(P.meta3d ?? {}), [k]: true }), true);
  // Sendy's Shredlands' mountain bikes (bike/index.js)
  await breath();
  const bikes = (meta.bikes = createBikes({ meta, M, R, groundAt: (x, z) => groundAt(x, z), rockAt, ui, stopSki: (why) => S.mode !== "off" && stopSki(why), busy: () => S.mode !== "off", firstTime }));
  // the Send Motocross bikes round the islands and at the bike park (moto/index.js)
  await breath();
  const motos = (meta.motos = createMotos({ meta, M, R, groundAt: (x, z) => groundAt(x, z), ui, stopSki: (why) => S.mode !== "off" && stopSki(why), farOut, firstTime }));
  // the ATVs and Sendy's Quadlands, the ATV trick park in the gap between Comet Ridge and Sunset Slopes (atv/index.js)
  await breath();
  const atvs = (meta.atvs = createAtvs({ meta, hud, M, R, groundAt: (x, z) => groundAt(x, z), ui, stopSki: (why) => S.mode !== "off" && stopSki(why), busy: () => S.mode !== "off", farOut, firstTime }));
  const ride = createRide({ heightAt: (x, z) => groundAt(x, z), normalAt: groundNormal, railAt: M.railAt, treeAt: (x, z) => R.treeAt(x, z) || (Math.hypot(ride.s.vx, ride.s.vz) > ROCK.crash && rockAt(x, z) ? "rock" : false), powderAt: (x, z) => powder.depthAt(x, z), pipeAt: M.pipeAt });
  const N = [0, 1, 0];
  const vel = { x: 0, z: 0 };

  function startSki() {
    ride.setKind(myGear?.ride, stanceOf(myGear)); // skis or a board: its own grip, carve, pop and spin
    const p = player.pos;
    const hs = Math.hypot(player.vel.x, player.vel.z);
    ride.place(p.x, p.y, p.z, player.yaw, Math.min(hs, 8));
    S.mode = "ski";
    rig.show(true);
    if (!S.told && !P.meta3d?.skiTold) {
      S.told = true;
      P.meta3d = { ...(P.meta3d ?? {}), skiTold: true };
      ui.help();
    }
  }
  function stopSki(why = "") {
    if (S.mode === "off") return;
    S.mode = "off";
    S.lift = null;
    player.state.ski = 0;
    const mo = avatar.motion;
    mo.ski = 0;
    S.boost = false;
    S.fire = mo.skiNitro = 0;
    rig.show(false);
    player.vel.set(ride.s.vx * 0.3, 0, ride.s.vz * 0.3);
    S.run = null;
    ui.run(null);
    if (why) ui.flash(why);
  }
  function writePlayer(code) {
    const s = ride.s;
    player.pos.set(s.x, s.y - (s.onSnow ? s.sink : 0), s.z); // (down in the powder a little)
    player.vel.set(s.vx, s.vy, s.vz);
    player.state.yaw = ride.yaw;
    player.state.grounded = s.onSnow || Boolean(s.rail);
    player.state.speed = Math.hypot(s.vx, s.vz);
    player.state.ski = codeOf(code);
    player.state.flying = false;
    // the pose (avatar.js): crouch, carve, flip, tumble, the skis along the slope
    const mo = avatar.motion;
    mo.ski = code - 12;
    mo.board = onBoard();
    mo.stance = stanceOf(myGear);
    mo.skiTuck = s.tuck;
    mo.skiEdge = s.edge;
    mo.skiBrake = s.onSnow ? s.brake : 0; // (a snowplough: avatar.js opens the tips into a wedge)
    mo.skiPush = s.onSnow && !s.rail ? s.push : 0; // (poling or skating on the flat: a step at a time)
    mo.skiFlip = s.flip;
    mo.skiTumble = s.crashSpin;
    groundNormal(s.x, s.z, N, 0.6);
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    // (on a rail, a press tips the skis onto their nose or tail)
    mo.skiPitch = s.onSnow ? Math.atan2(N[0] * fx + N[2] * fz, N[1]) : s.rail ? s.pressing * RAIL.press : 0;
  }

  // three presses of jump in quick succession (each within TRIPLE_TAP s of the one before): skis off, into flight
  const TRIPLE_TAP = 0.4;
  const taps = [];
  function tripleTap(input) {
    if (!input.jump) return false;
    const at = input.jumpAt || performance.now() / 1000;
    if (taps.length && at - taps[taps.length - 1] > TRIPLE_TAP) taps.length = 0;
    taps.push(at);
    if (taps.length < 3) return false;
    taps.length = 0;
    return true;
  }

  function skiStep(dt, input) {
    // (the link dropped in the middle of a heat or a run, or the server restarted: you stand still, and the clock with you,
    // till it's back: wait.js, meta/keep.mjs)
    if (frozen) {
      player.vel.set(0, 0, 0);
      player.state.speed = 0;
      return true;
    }
    if (!S.hold && tripleTap(input)) {
      stopSki();
      player.fly(true);
      player.vel.set(ride.s.vx * 0.6, Math.max(player.vel.y, 4), ride.s.vz * 0.6); // (some of the run's speed carried up)
      ui.flash("🚀 Flying! Double-tap Space to stop · touch down on the snow and the skis go back on");
      return false;
    }
    // nitro (W W, ⚡, RB): the rocket pack, the player's own gauge; never in a timed run (the Send Cup's clock, a heat's
    // start): a press is refused and a burn put out
    const ps = player.state, timed = Boolean(S.run || S.hold);
    if (timed && input.nitro) (input.nitro = false), ui.flash("⏱ No nitro in a timed run", "bad");
    if (timed && ps.nitroT > 0) (ps.nitroT = 0), (ps.coolT = NITRO.cool), bus.emit("nitroEnd", { p: player.pos });
    S.boost = nitroStep(ps, input, dt, bus, player.pos);
    S.fire += ((S.boost ? 1 : 0) - S.fire) * Math.min(1, dt * (S.boost ? 12 : 6));
    avatar.motion.skiNitro = S.fire < 0.02 ? 0 : S.fire;
    const inp = S.hold ? { steer: 0, fwd: 0, jump: false, grab: false } : { steer: input.move.x, fwd: input.move.y, jump: Boolean(input.jump), grab: Boolean(input.descendHeld || input.pound), rocket: S.boost };
    if (S.hold) (ride.s.vx = ride.s.vz = 0), (ride.s.vy = Math.min(0, ride.s.vy));
    else SEE.body?.skis(inp, ride.s, SKI.pushMax); // (in VR: you lean, crouch, spring and pole)
    const from = [ride.s.x, ride.s.z];
    for (const e of ride.step(dt, inp)) onRideEvent(e);
    const s = ride.s;
    if (rockStop(from)) return true;
    // the edge on the ridge tops holds on skis too (sliding along it)
    (vel.x = s.vx), (vel.z = s.vz);
    if (holdLine(s, vel, cx, cz)) (s.vx = vel.x), (s.vz = vel.z), bus.emit("border", { p: player.pos });
    const code = s.crash > 0 ? SKI_ANIM.crash : !s.onSnow && !s.rail && s.air > 0.12 ? SKI_ANIM.air : SKI_ANIM.ski;
    writePlayer(code);
    if (S.boost && code !== SKI_ANIM.crash) player.state.ski = (onBoard() ? BOARD_ANIM : SKI_ANIM)[code === SKI_ANIM.air ? "nitroAir" : "nitro"]; // (others see the pack lit)
    course(from, [s.x, s.z]);
    // off the mountains, onto the plaza at a crawl, or into the sea: skis off
    if (s.onSnow && M.inPlaza(s.x, s.z) && Math.hypot(s.vx, s.vz) < 4.5 && s.crash === 0) stopSki();
    else if (s.onSnow && !s.rail && s.crash === 0 && Math.hypot(s.vx, s.vz) < ROCK.slow && peak?.byFoot(s.x, s.z)) stopSki("🧗 The Send Spire: walk up to the rock to climb it");
    else if (s.onSnow && M.summerAt(s.x, s.z)) stopSki("🚵 The snow ends: Sendy's Shredlands"), bikes.arrived("The snow ends. "); // (on foot: on the hill, straight onto your bike: bike/own.js)
    else if (s.onSnow && M.sandAt(s.x, s.z) > 0.5) stopSki("🏖️ The snow ends: Sendy Beach");
    else if (M.quad.inside(s.x, s.z, -1)) stopSki(`🏁 The snow ends: ${M.quad.name}. On your quad`);
    else if (s.y < -1.6) stopSki();
    return true;
  }
  /** On skis up to the Send Spire's rock (peak/rock.js): they come off, and you're on foot at it (walk on up to climb). */
  function rockStop(from) {
    const at = peak?.solid.skis(ride.s, from);
    if (!at) return false;
    stopSki("🪨 Rock! Skis off: walk up to it and climb");
    player.pos.set(at.x, at.y, at.z);
    player.state.grounded = true;
    return true;
  }
  function onRideEvent(e) {
    if (e.type === "takeoff") return;
    if (e.type === "crash") {
      Chip.play("bump");
      const say = { tree: "🌲 Tree! Up you get…", post: "🚡 Lift tower! Up you get…", lodge: "🏔️ The lodge's wall! Up you get…", hut: "🛖 The hut's wall! Up you get…", rock: "🪨 Rock! Up you get…", flat: "💥 Too flat from too high!" };
      ui.flash(say[e.why] ?? "💥 Wipeout!", "bad");
      bus.emit("skiCrash", { why: e.why, p: player.pos });
      return;
    }
    if (e.type === "land") {
      bus.emit("land", { impact: e.impact, pound: false, flew: false, p: player.pos });
      if (!e.trick) return;
      const tr = e.trick;
      ui.trick(tr);
      Chip.play(tr.send ? "skiSend" : "skiTrick");
      bus.emit("skiTrick", { ...tr, p: player.pos });
      if (tr.pts > 0 && tr.clean !== undefined) {
        const link = window.metaSocial?.link;
        if (link?.open && !link.you?.guest) link.send({ t: "ski", k: "trick", air: tr.air, spin: tr.spin, flip: tr.flip, flipDir: tr.flipDir, grab: tr.grab, grabKind: tr.grabKind, rail: tr.rail, railKind: tr.railKind, height: tr.height, clean: tr.clean, sw: tr.sw, board: onBoard(), stance: stanceOf(myGear), spinDir: tr.spinDir, slide: tr.slide, slideSw: tr.slideSw, press: tr.press, pressKind: tr.pressKind, spinOn: tr.spinOn });
        else ui.points((S.points += tr.pts));
      }
    }
  }

  // the Send Cup as you ski it: the clock from the start line, every gate (✓ or missed), the finish
  const C = M.course;
  function course(a, b) {
    if (crossAt(a, b, C.startLine.a, C.startLine.b) >= 0 && (b[0] - a[0]) * C.startLine.down[0] + (b[1] - a[1]) * C.startLine.down[1] > 0) {
      if (S.boost) return ui.flash("🚀 Nitro across the start: this run isn't timed (no nitro in a timed run)", "bad");
      S.run = { t0: performance.now(), passed: new Set(), missed: new Set(), heat: ui.heatGo };
      ui.run({ t0: S.run.heat || S.run.t0, gates: C.gates, passed: 0, missed: 0 });
      Chip.play("skiGate");
    }
    const r = S.run;
    if (!r) return;
    const info = M.trailAt(b[0], b[1]);
    for (const g of C.gateList) {
      if (r.passed.has(g.i) || r.missed.has(g.i)) continue;
      if (crossAt(a, b, g.a, g.b) >= 0) {
        r.passed.add(g.i);
        Chip.play("skiGate");
        ui.run({ passed: r.passed.size, missed: r.missed.size, gate: g.i + 1 });
      } else if (info.trail?.id === C.trail && info.s > g.s + 3) {
        r.missed.add(g.i);
        ui.run({ passed: r.passed.size, missed: r.missed.size, missedGate: g.i + 1 });
      }
    }
    if (crossAt(a, b, C.finishLine.a, C.finishLine.b) >= 0) {
      const ms = performance.now() - (r.heat || r.t0);
      ui.run({ done: true, ms: ms + r.missed.size * C.penaltyMs, missed: r.missed.size });
      S.run = null;
      if (!window.metaSocial?.link?.open || window.metaSocial.link.you?.guest) ui.flash(`⏱ ${fmt(ms + r.missed.size * C.penaltyMs)} (a guest's time stays here: sign in to go on the board)`);
    } else if (performance.now() - (r.heat || r.t0) > C.maxMs || M.inPlaza(b[0], b[1])) (S.run = null), ui.run(null); // gave up on it
  }

  // --- the chairlifts: a chair of your own on the up side, carried at the rope's own speed (slow through the terminals,
  // LIFT.line out on the line: resort.js), the safety bar down while you're out on the line; Space hops to the top ------
  // (from: hopping on out on the line, `from` m up it: flying by, or on the snow under it; a chair's yours right there)
  function board(L, from = null) {
    // (on a bike: it goes on the chair's hook, and you with it; on foot up a summer mountain's lift, your own goes there)
    if (motos.riding) motos.stepOff(); // (a motorbike stays at the foot of the lift)
    if (atvs.riding) atvs.stepOff(); // (and an ATV)
    const summer = Boolean(areaById.get(L.area)?.spec?.summer), withBike = bikes.stash({ own: summer });
    if (S.mode === "ski") stopSki();
    S.mode = "lift";
    S.bikeLift = summer || withBike; // (no skis on your feet: a bike's up there with you)
    S.lift = L;
    S.liftDist = from == null ? LIFT.load : Math.min(L.len - LIFT.load - 1, Math.max(LIFT.load, from)); // sat down on the carpet, just past the bottom wheel
    S.liftAt = { x: player.pos.x, z: player.pos.z };
    S.rideLeft = from == null ? L.rideT : rideLeft(L.speedAt, S.liftDist, L.len - LIFT.load);
    S.skip = false;
    rig.show(true);
    if (from != null) {
      // out of the air (or up off the snow) onto the chair: the world hears it as a warp
      landed();
      liftStep(0, { jump: false });
      bus.emit("teleport", { reason: "warp", p: player.pos, region: "ski" });
      meta.cam.snap(player);
    }
    ui.flash(`🚡 ${L.name}: ${from != null ? "hopped on, " : ""}${withBike ? "your bike's on the hook behind you; " : ""}sit back and ride up (Space skips to the top)`);
  }
  /** Flying no more (on a chair or in a cabin you sit). */
  const landed = () => Object.assign(player.state, { flying: false, floating: false, sinking: false, boost: false });
  // off a chair or out of a cabin any way but skiing off it: sat no more (a Sendling's own legs back: avatar.js hides them
  // while the seated ones stand in) and a bike on the hook taken off it (on it at a lift's top: `keep`; else put back)
  function offChair(keep = false) {
    S.mode = "off";
    S.chair = S.cabin = null;
    S.bikeLift = false;
    const mo = avatar.motion;
    mo.ski = 0;
    mo.cabin = mo.bikeLift = false;
    player.state.ski = 0;
    bikes.hang(null);
    if (!keep) bikes.unhook();
  }
  const grip = {};
  function liftStep(dt, input) {
    const L = S.lift;
    const skip = Boolean(input.jump) || S.skip;
    S.skip = false;
    S.rideLeft = Math.max(0, S.rideLeft - dt);
    S.liftDist = skip ? L.len - LIFT.load : S.liftDist + L.speedAt(S.liftDist) * dt;
    L.onLoop(Math.min(S.liftDist, L.len - LIFT.load), grip);
    const fx = Math.sin(grip.face), fz = Math.cos(grip.face);
    player.pos.set(grip.x - fx * 0.12, grip.y - LIFT.hang + SIT, grip.z - fz * 0.12); // on the seat, facing up the line
    S.liftAt = { x: player.pos.x, z: player.pos.z };
    S.chair = { x: grip.x, y: grip.y, z: grip.z, face: grip.face, bar: grip.terminal, color: L.color };
    bikes.hang(S.bikeLift ? S.chair : null); // (your bike on the hook off the back of the chair)
    player.vel.set(0, 0, 0);
    player.state.yaw = grip.face;
    player.state.grounded = true;
    player.state.speed = 0;
    player.state.ski = codeOf(SKI_ANIM.lift);
    const mo = avatar.motion;
    mo.ski = 4;
    mo.bikeLift = Boolean(S.bikeLift); // (the seated legs without skis: ski/gear.js)
    mo.board = onBoard();
    mo.stance = stanceOf(myGear);
    mo.skiTuck = mo.skiEdge = mo.skiFlip = mo.skiPitch = mo.skiBrake = mo.skiPush = 0;
    if (S.liftDist >= L.len - LIFT.load) {
      // the top terminal: up off the seat onto the unloading deck, gliding on off the ramp at the chair's speed, angled away
      // from the line; the deck is level (resort.js DECK): push off from it (W) to the run you want
      const d = L.drop, [ax, az] = L.across, ox = -L.down[0] * 0.3 + ax * 0.954, oz = -L.down[1] * 0.3 + az * 0.954;
      offChair(true);
      player.place(d.x, groundAt(d.x, d.z), d.z, Math.atan2(ox, oz));
      player.vel.set(ox * DECK.glide, 0, oz * DECK.glide);
      if (skip) bus.emit("teleport", { reason: "warp", p: player.pos, region: "ski" });
      if (bikes.carrying || M.summerAt(d.x, d.z)) {
        // your bike off its hook (you brought it up): on it, rolling off the deck; without one, on foot onto the hill: yours goes on
        rig.show(false);
        if (bikes.unstash(d.x, d.z, Math.atan2(ox, oz), DECK.glide)) ui.flash(`🚵 Top of ${L.name}: pedal off (W) and pick your line`);
        else bikes.arrived(`Top of ${L.name}. `);
      } else {
        startSki();
        writePlayer(SKI_ANIM.ski);
        ui.flash(`🏔️ Top of ${L.name}: push off (W) and pick your run`);
      }
    }
    return true;
  }
  // --- the Sky Gondolas: a cabin of your own, sat on its bench facing the way it goes, at the cable's speed (slow
  // through the stations); Space hops to the other end. Out from the Sky Port to an area's Sky Dock (dir 1) or back down
  const SP = SKY_PORT;
  // (from: hopping on out on the line, `from` m out from the bay; then: down to the Sky Port, and on up that line)
  function rideGondola(g, dir = 1, { from = null, then = null } = {}) {
    if (S.mode === "ski") stopSki();
    const wheel = Math.PI * SP.gap, s0 = from == null ? (dir > 0 ? 2 : g.L + wheel + 2) : dir > 0 ? from : 2 * g.L + wheel - from;
    S.mode = "gondola";
    S.gon = { g, dir, then, s: s0, end: dir > 0 ? g.L - 2 : 2 * g.L + wheel - 2 };
    // the ride's time, for its skip button (and the next line's, changing at the Sky Port)
    S.rideLeft = rideLeft(g.speedAt, S.gon.s, S.gon.end) + (then ? then.rideT : 0);
    if (from != null) landed();
    S.skip = false;
    // the cabin's swing on its hanger (radians: + its floor lagging back), how fast it swings, and the wind's sway across
    Object.assign(S.gon, { swing: 0, swingV: 0, v: g.speedAt(S.gon.s), h: null, jolt: 0 });
    rig.show(true);
    // into your cabin at once (the world hears it as a warp: you were somewhere else a moment ago)
    gondolaStep(0, { jump: false });
    bus.emit("teleport", { reason: "warp", p: player.pos, region: "ski" });
    meta.cam.snap(player);
    ui.flash(`🚡 ${g.name}: ${from != null ? "hopped on, " : ""}${dir > 0 ? `up to ${g.areaRef.name}` : then ? `down to the Sky Port, then ${the(then.name)} up to ${then.areaRef.name}` : `down to ${R.town.name}`} · Space skips to the end`);
  }
  const cab = {}, port = R.townStation; // (the Sky Port: in Send Town by the Launchpad, or the palace's Deck)
  const CABIN_MID = -CABIN.mid; // m under the grip: the cabin's middle, where the view from outside it looks
  // a cabin hangs from its grip like a pendulum (GSWING: its length, m, and damping, 1/s): it leans back as the rope
  // picks up speed, forward as it slows into a station, and rocks over each tower's sheaves (a jolt and a clunk)
  const GSWING = { len: 2.6, damp: 1.4, tower: 0.05, push: 0.3 }; // (push: how much of the rope's change of speed reaches the cabin: its grip's spring takes the rest)
  function gondolaStep(dt, input) {
    const G = S.gon, g = G.g;
    const skip = Boolean(input.jump) || S.skip;
    S.skip = false;
    S.rideLeft = Math.max(0, S.rideLeft - dt);
    G.s = skip ? G.end : Math.min(G.end, G.s + g.speedAt(G.s) * dt);
    g.onLoop(G.s, cab);
    // the swing: the rope's change of speed pushes the hanging cabin back (or on), gravity brings it home
    const v = g.speedAt(G.s), acc = dt > 0 ? (v - G.v) / dt : 0;
    G.v = v;
    if (dt > 0 && !skip) {
      G.swingV += (-(9.81 / GSWING.len) * Math.sin(G.swing) + ((GSWING.push * Math.max(-3, Math.min(3, acc))) / GSWING.len) * Math.cos(G.swing) - GSWING.damp * G.swingV) * dt;
      G.swing += G.swingV * dt;
      // over a tower's sheaves: the cabin rocks and the hanger clunks
      if (G.h != null) for (const p of g.sup) if (p.tower && (G.h - p.h) * (cab.h - p.h) < 0) {
        G.swingV += GSWING.tower * Math.sign(cab.h - G.h || 1) * Math.min(1, v / 12);
        G.jolt = 1;
        if (!reduced0()) Chip.play("gondolaClunk");
      }
    }
    G.h = cab.h;
    G.jolt = Math.max(0, G.jolt - dt * 4);
    const fx = Math.sin(cab.face), fz = Math.cos(cab.face);
    const sw = reduced0() ? 0 : G.swing, roll = reduced0() ? 0 : 0.012 * Math.sin(performance.now() / 1300) + 0.006 * Math.sin(performance.now() / 470);
    // a point of the cabin (up, back from its grip), swung with it: turned about the grip, as the cabin's drawn
    const up = (y, b) => y * Math.cos(sw) - b * Math.sin(sw), along = (y, b) => y * Math.sin(sw) + b * Math.cos(sw);
    // on the back bench, a little over to the right (cabin.js CABIN.seat: you and a pet at your side sit centred), seen
    // from outside or sat in it as it swings; its right (+x) across the line is (fz, −fx)
    const { x: sx, y: sy, z: sz } = CABIN.seat;
    player.pos.set(cab.x + fz * sx + fx * along(sy, sz), cab.y + up(sy, sz), cab.z - fx * sx + fz * along(sy, sz));
    S.liftAt = { x: player.pos.x, z: player.pos.z };
    S.cabin = { x: cab.x, y: cab.y, z: cab.z, face: cab.face, color: g.color, swing: sw };
    // your eyes on the bench (first person), or the cabin's middle for the view from outside it (the others)
    const { x: ex, y: ey, z: ez } = CABIN.eye;
    meta.cam.seat({ x: cab.x + fz * ex + fx * along(ey, ez), y: cab.y + up(ey, ez) - G.jolt * 0.05 * Math.sin(G.jolt * 30), z: cab.z - fx * ex + fz * along(ey, ez), face: cab.face, nod: -Math.sin(sw), roll, mid: { x: cab.x + fx * along(-CABIN_MID, 0), y: cab.y + up(-CABIN_MID, 0), z: cab.z + fz * along(-CABIN_MID, 0) } });
    player.vel.set(0, 0, 0);
    player.state.yaw = cab.face;
    player.state.grounded = true;
    player.state.speed = 0;
    player.state.ski = GONDOLA_ANIM;
    const mo = avatar.motion;
    mo.ski = 4;
    mo.cabin = true;
    mo.board = false;
    mo.skiTuck = mo.skiEdge = mo.skiFlip = mo.skiPitch = mo.skiBrake = mo.skiPush = 0;
    if (G.s >= G.end && G.dir < 0 && G.then) {
      // changing at the Sky Port: straight into a cabin of the next line, up to its area
      Chip.play("skiBeep");
      rideGondola(G.then, 1);
      return true;
    }
    if (G.s >= G.end) {
      // out onto the area's plaza, or back at the Sky Port (at its foot in Send Town, or on the palace's Deck)
      S.mode = "off";
      S.cabin = null;
      meta.cam.seat(null);
      Chip.play("skiBeep");
      mo.cabin = false;
      mo.ski = 0;
      player.state.ski = 0;
      if (G.dir > 0) {
        const p = g.areaRef.spots.arrive;
        player.place(p.x, groundAt(p.x, p.z), p.z, g.areaRef.upRy);
      } else if (port.deck) {
        // on the palace's Deck: off at the line's own bay, inside the rail, looking out along the line you came in on
        const x = port.x + g.ux * (port.deck.r - 3), z = port.z + g.uz * (port.deck.r - 3);
        player.place(x, meta.colliders.ground(x, z, port.deck.y + 1, 2.5, true), z, Math.atan2(g.ux, g.uz));
      } else {
        // out of the lift's door on the town's side, clear of the pylon and its signs (the view behind you was inside
        // them at 3.4 m), and of any building there
        const ax = -g.ux, az = -g.uz;
        const d = [11, 9, 7, 5].find((k) => meta.colliders.ground(port.x + ax * k, port.z + az * k, 1e4, 0.55, true) < 1.5) ?? 3.4;
        const x = port.x + ax * d, z = port.z + az * d;
        player.place(x, Math.max(0, meta.colliders.ground(x, z, 5, 2.5, true)), z, Math.atan2(ax, az));
      }
      bus.emit("teleport", { reason: "warp", p: player.pos, region: G.dir > 0 ? "ski" : null });
      rig.show(false);
      meta.cam.snap(player); // (the view behind you where you got off: it used to sweep there from the line, all of it after a skip)
    }
    return true;
  }
  /** The lift whose line (x, z) is nearest (another skier's chair takes its colour). */
  const liftNear = (x, z) => {
    let best = null, bd = Infinity;
    for (const L of M.lifts) {
      const a = L.path[0], b = L.path.at(-1), ex = b.x - a.x, ez = b.z - a.z;
      const k = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
      const d = Math.hypot(x - a.x - ex * k, z - a.z - ez * k);
      if (d < bd) (bd = d), (best = L);
    }
    return best;
  };
  player.hooks.ski = (dt, input) => {
    // something else moved you (a warp, a respawn, the server's correction): off the chair, and off the skis unless
    // you're still on the snow (then you ski on from there)
    if (S.mode !== "off") {
      const p = player.pos, r = ride.s;
      const moved = S.mode === "lift" || S.mode === "gondola" ? Math.hypot(p.x - S.liftAt.x, p.z - S.liftAt.z) > 2 : Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z) > 2;
      if (moved) {
        if (S.mode === "lift" || S.mode === "gondola") offChair(), meta.cam.seat(null);
        else if (farOut(p.x, p.z) && M.onMountains(p.x, p.z) && !M.inPlaza(p.x, p.z) && !M.summerAt(p.x, p.z) && !M.quad.inside(p.x, p.z) && !(M.sandAt(p.x, p.z) > 0.5)) ride.place(p.x, p.y, p.z, player.yaw, 0);
        else stopSki();
      }
    }
    if (S.mode === "lift") return liftStep(dt, input);
    if (S.mode === "gondola") return gondolaStep(dt, input);
    if (S.mode === "ski") return skiStep(dt, input);
    const p = player.pos;
    if (!onMtn || !player.grounded || player.flying || player.state.swim || M.inPlaza(p.x, p.z) || M.summerAt(p.x, p.z) || M.quad.inside(p.x, p.z)) return false; // (the Quadlands' dirt: atv/index.js has you there)
    if (M.sandAt(p.x, p.z) > 0.5) return false; // (Sendy Beach's sand: on foot)
    if (Math.abs(p.y - groundAt(p.x, p.z)) > 0.3) return false; // on a roof or a deck, not the snow
    if (rockAt(p.x, p.z) || peak?.byFoot(p.x, p.z)) return false; // (at the Send Spire: on foot, to walk up to it)
    startSki();
    return skiStep(dt, input);
  };

  // --- travel: the Sky Gondola, the lodge, the trail tops ----------------------------------------------------------------
  // skis off, or off the chair (or out of the cabin)
  function leave() {
    if (S.mode === "ski") stopSki();
    else if (S.mode !== "off") offChair(), meta.cam.seat(null), rig.show(false);
  }
  function warpTo(x, z, ry, { y = null } = {}) {
    leave();
    R.prepare(x, z); // that area's fine snow first: you land on what's drawn
    const from = player.pos;
    meta.fx.warp(from.x, from.y, from.z, "#00e5ff");
    Chip.play("warp");
    const yy = y ?? groundAt(x, z);
    meta.snapTo([x, yy, z], ry);
    meta.cam.snap(player);
    meta.cam.face(ry + Math.PI);
    meta.fx.warp(x, yy, z, "#00e5ff");
    onMtn = true;
    bus.emit("teleport", { reason: "warp", p: player.pos, region: "ski" });
  }
  /** Where you can go: "lodge" (Send Summit's plaza), "lodge:<area>:<n>" (a base lodge's door), an area's id (its plaza), a trail's id (its top), "start" (the
   *  Send Cup's hut), a lift's id (its top), "town" (the Launchpad). */
  function goTo(spot) {
    if (spot === "town") return leave(), meta.warp({ launchpad: true });
    if (spot === "lodge") return warpTo(M.plaza.arrive.x, M.plaza.arrive.z, M.upRy);
    if (typeof spot === "string" && spot.startsWith("lodge:")) {
      // a base lodge: on the plaza a few steps out from its deck, facing its doors
      const L = R.lodges.find((l) => l.id === spot.slice(6));
      if (L) return warpTo(L.door.x + Math.sin(L.ry) * 3, L.door.z + Math.cos(L.ry) * 3, L.ry + Math.PI);
      return;
    }
    if (typeof spot === "string" && spot.startsWith("gondola:")) {
      // from the Menu: to the Sky Port, and straight into a cabin of that line
      const g = R.gondolas.find((x) => x.id === spot.slice(8));
      if (!g) return;
      if (S.mode === "lift") offChair();
      return rideGondola(g, 1);
    }
    const A = areaById.get(spot);
    if (A) return warpTo(A.spots.arrive.x, A.spots.arrive.z, A.upRy);
    if (spot === "start") {
      const p = M.along(C.trail, C.start.s - 4); // in front of the hut, behind the start wand
      return warpTo(p.x, p.z, Math.atan2(p.dx, p.dz));
    }
    const L = M.lifts.find((l) => l.id === spot);
    if (L) return warpTo(L.drop.x, L.drop.z, areaById.get(L.area).upRy + Math.PI);
    const T = M.byId.get(spot);
    if (T) {
      // 22 m down it: the camera, ~9 m behind you, is past the park's arch and the top sign (the view down is clear);
      // the race course's top is its start hut, so its clock still starts at the wand
      const p = T.id === C.trail ? M.along(C.trail, C.start.s - 4) : M.along(T.id, 22);
      return warpTo(p.x, p.z, Math.atan2(p.dx, p.dz));
    }
  }
  // the interactions: the lodges' doors and the gear huts, the lifts, the gondola (both ends, every area's kiosk), the start hut
  const offs = [];
  offs.push(meta.interact.add({ id: "ski:lodge", at: { x: R.lodgeDoor.x, y: M.plaza.lodge.y, z: R.lodgeDoor.z }, radius: 5, verb: "Gear up at", label: "the Sendy Ski Lodge", onInteract: () => ui.openLodge() }));
  for (const L of R.lodges) offs.push(meta.interact.add({ id: `ski:lodge:${L.id}`, at: { x: L.door.x, y: L.door.y, z: L.door.z }, radius: 5, verb: "Gear up at", label: `the ${L.name}`, onInteract: () => ui.openLodge(L.name) }));
  for (const h of R.huts) offs.push(meta.interact.add({ id: `ski:hut:${h.area.id}`, at: { x: h.x, y: h.y, z: h.z }, radius: 4, verb: "Gear up at", label: `the ${h.area.name} gear hut`, onInteract: () => ui.openLodge() }));
  // and their rooms, to walk into: the gear at the counter too (rooms-in.js house(): a lodge's fire, a hut's demo stand)
  for (const { grp, door, ...h } of R.houses) meta.rooms?.house({ ...h, grp, door, verb: "Gear up at", open: () => ui.openLodge(h.name) });
  // (a lift's loading spot outranks stepping off whatever you ride: E there takes you up, your bike on the chair's hook)
  // a lift or a dock offers itself only while you're not on one (sat on the chair at the bottom, E would board again); from
  // a bike, motorbike or ATV a lift is F (E still steps off: interact.js); a snowmobile stays off the lifts
  const offLift = () => S.mode !== "lift" && S.mode !== "gondola";
  for (const L of M.lifts) offs.push(meta.interact.add({ id: `ski:lift:${L.id}`, at: { x: L.board.x, y: L.board.y, z: L.board.z }, radius: 4, priority: 7, verb: "Ride", label: `the ${L.name}`, enabled: offLift, fromRide: () => !sleds.riding, onInteract: () => board(L) }));
  for (const k of R.kiosks) offs.push(meta.interact.add({ id: `ski:dock:${k.line.id}`, at: { x: k.x, y: k.y, z: k.z }, radius: 4.5, verb: `Ride ${the(k.line.name)}:`, label: "pick your stop", enabled: offLift, onInteract: () => askDock(k.line) }));
  // out on a line: flying by a gondola's cable, E takes a cabin there (and asks where to); by a chairlift's line, in the
  // air or on the snow under it, a chair to the top. (The prompt follows you along the line: `at` is its nearest point.)
  const FAR = { x: 1e9, y: 1e9, z: 1e9 };
  const hopAt = (find) => () => {
    const p = player.pos, n = find(p.x, p.y, p.z);
    return n ? { x: n.x, y: p.y, z: n.z } : FAR;
  };
  for (const g of R.gondolas) offs.push(meta.interact.add({ id: `ski:hop:${g.id}`, at: hopAt((x, y, z) => gondolaHop(g, x, y, z)), radius: HOP.gondola.across + 0.5, verb: "Hop on", label: the(g.name), enabled: offLift, onInteract: () => hopGondola(g) }));
  for (const L of M.lifts) offs.push(meta.interact.add({ id: `ski:hop:${L.id}`, at: hopAt((x, y, z) => liftHop(L, x, y, z)), radius: HOP.lift.across + 0.5, verb: "Ride", label: `the ${L.name} to the top`, enabled: offLift, fromRide: () => !sleds.riding, onInteract: () => hopLift(L) }));
  function hopLift(L) {
    const p = player.pos, n = liftHop(L, p.x, p.y, p.z);
    if (n && offLift()) board(L, n.dist);
  }
  // --- where to? (the owner, 2026-12-08: "When hitting E on Gondola, make sure users are allowed to pick where they want to
  // go first before riding"): E at any of a gondola's boarding spots shows every stop it reaches (meta.stopCard,
  // stop-card.js), the way the line goes from here picked; the ride starts once you pick, and lets you off there. A
  // chairlift has one stop (its top): E rides it as before. Each stop: its name, what's there, the ride's time.
  const areaStop = (x, via, time) => ({ id: x.id, name: x.areaRef.name, say: x.areaRef.say, about: `${x.areaRef.trails.length} trails, ${x.areaRef.lifts.length} lifts${via ? ` · ${via}` : ""} · ${x.areaRef.blurb}`, time: rideTime(time), color: x.color });
  const portStop = (time) => ({ id: "port", name: port.deck ? "The Ascension Deck" : R.town.name, say: port.deck ? "Crystal Palace" : R.town.port, about: port.deck ? "Atop the Crystal Palace: the Sky Port, the star gates and the stairs down" : `The ${R.town.port} ${R.town.where}`, time: rideTime(time), color: "#ffffff" });
  const otherLines = (g) => R.gondolas.filter((x) => x !== g);
  /** The card (or, with none, straight to the stop picked); E again at the same spot rides to the one picked. */
  function askStops(key, spec, ride) {
    const card = meta.stopCard;
    if (!card) return ride(spec.stops.find((s) => s.id === spec.pick) ?? spec.stops[0]); // (a host without one: as it always went)
    if (card.isOpen && card.spec?.key === key) return card.go();
    Chip.play?.("blip");
    card.open({ ...spec, key, at: { x: player.pos.x, z: player.pos.z, reach: spec.reach ?? 4 } }, { onPick: (s) => offLift() && ride(s) });
  }
  /** At the Sky Port (a line's gate on the Deck, or the pylon's foot in Send Town): any line's area, straight up it. */
  function askPort(g = null) {
    const near = g ?? R.gondolas.reduce((a, x) => ((player.pos.x - port.x) * x.ux + (player.pos.z - port.z) * x.uz > (player.pos.x - port.x) * a.ux + (player.pos.z - port.z) * a.uz ? x : a), R.gondolas[0]);
    const lines = [near, ...otherLines(near)];
    askStops(
      g ? `ski:bay:${g.id}` : "ski:sky-port",
      { kicker: g ? `🚡 Sky Gondola · ${the(g.name)}` : `🚡 ${R.town.port}`, title: "Where to?", pick: near.id, reach: g ? 3.5 : 6, stops: lines.map((x) => areaStop(x, x === g ? null : `${the(x.name)}${g ? ", from its gate" : ""}`, x.rideT)) },
      (s) => rideGondola(lines.find((x) => x.id === s.id), 1),
    );
  }
  /** At an area's Sky Dock (its kiosk): down to the Sky Port, or on to any other area, changing there. */
  function askDock(k) {
    askStops(
      `ski:dock:${k.id}`,
      { kicker: `🚡 Sky Gondola · ${k.areaRef.name}`, title: "Where to?", pick: "port", reach: 5, stops: [portStop(k.rideT), ...otherLines(k).map((x) => areaStop(x, `via the Sky Port`, k.rideT + x.rideT))] },
      (s) => rideGondola(k, -1, { then: s.id === "port" ? null : R.gondolas.find((x) => x.id === s.id) }),
    );
  }
  /** Out on a line: this line's area (on up it), the Sky Port (back down it), or another area (changing at the Sky Port). */
  function hopGondola(g) {
    const at = () => {
      const p = player.pos, dx = p.x - g.bay.x, dz = p.z - g.bay.z;
      return { off: Math.abs(dx * g.wx + dz * g.wz), h: Math.min(g.L - HOP.gondola.ends, Math.max(HOP.gondola.ends, dx * g.ux + dz * g.uz)) };
    };
    const k = at().h / g.L, up = g.rideT * (1 - k), down = g.rideT * k;
    askStops(
      `ski:hop:${g.id}`,
      { kicker: `🚡 Hop on ${the(g.name)}`, title: "Where to?", pick: g.id, reach: 8, stops: [areaStop(g, "on up this line", up), portStop(down), ...otherLines(g).map((x) => areaStop(x, `via the Sky Port`, down + x.rideT))] },
      (s) => {
        const { off, h } = at();
        if (off > 40) return ui.flash("🚡 You've left the line behind: fly back by it", "bad");
        if (motos.riding) motos.stepOff();
        if (atvs.riding) atvs.stepOff();
        rideGondola(g, s.id === g.id ? 1 : -1, { from: h, then: s.id === g.id || s.id === "port" ? null : R.gondolas.find((x) => x.id === s.id) });
      },
    );
  }
  // the Sky Port: at its foot in Send Town (a cabin from its bays 20 m up), or on the palace's Deck at each line's own bay
  if (port.deck) {
    // (at each line's gate in the Deck's railing: its spot just inside, out onto the balcony past it)
    const D = port.deck;
    for (const g of R.gondolas) {
      const along = D.r - DECK_GATE.rail - 0.6, at = { x: port.x + g.ux * along, y: D.y, z: port.z + g.uz * along };
      offs.push(meta.interact.add({ id: `ski:bay:${g.id}`, at, radius: 2.6, verb: `Ride ${the(g.name)}:`, label: "pick your stop", enabled: offLift, onInteract: () => askPort(g) }));
    }
  } else offs.push(meta.interact.add({ id: "ski:sky-port", at: { x: port.x, y: 0.4, z: port.z }, radius: 5, priority: 1.5, verb: "Ride a Sky Gondola:", label: "pick your stop", enabled: offLift, onInteract: () => askPort() })); // (priority: at its foot it beats a toy by it, a quirk's 0.1, which took its E)
  offs.push(meta.interact.add({ id: "ski:start", at: { x: C.hut.x, y: C.hut.y, z: C.hut.z }, radius: 6, verb: "Race in", label: "the next Send Cup heat", onInteract: () => joinHeat() }));
  offs.push(meta.interact.add({ id: "ski:board", at: { x: M.plaza.board.x, y: M.plaza.board.y, z: M.plaza.board.z }, radius: 3.5, verb: "Read", label: "the Send Cup board", onInteract: () => ui.openSheet("cup") }));
  // the minimap: every area's plaza and the Sky Port (by the Launchpad, or the palace's Deck)
  const marks = hud?.marks
    ? [
        ...M.areas.map((A) => hud.marks.add({ x: A.spots.arrive.x, z: A.spots.arrive.z, color: "#00e5ff", shape: "pad" })),
        // (on a palace's Deck, a green mark at each line's gate in the railing; Send Town's Sky Port, one)
        ...(port.deck ? R.gondolas.map((g) => hud.marks.add({ x: port.x + g.ux * port.deck.r, z: port.z + g.uz * port.deck.r, color: "#9ee81f", shape: "dot" })) : [hud.marks.add({ x: R.townStation.x, z: R.townStation.z, color: "#00e5ff", shape: "dot" })]),
      ]
    : [];
  // and the mountains themselves: their relief, trails, lifts, the edge and every peak (minimap.js)
  const mtnMap = hud?.layers ? mountainMap(M) : null;
  const offMap = mtnMap ? hud.layers.add(mtnMap) : null;
  Menu.register("ski", { open: () => ui.openSheet(), label: "Sendy Ski Mountains", sub: "Six ski areas round the world, the Send Cup, tricks, your gear" });

  // --- heats -----------------------------------------------------------------------------------------------------
  function joinHeat() {
    const link = window.metaSocial?.link;
    if (!link?.open || link.you?.guest) {
      toast("⛷️ Send Cup heats are for Send IDs: sign in to race the others. Solo runs are timed for anyone: just ski through the start.", { ms: 5200 });
      return;
    }
    link.send({ t: "ski", k: "heat" });
  }
  const myId = () => window.metaSocial?.players?.youId ?? window.metaSocial?.link?.you?.id;
  let heatOn = false, frozen = false, backTo = null; // you're in a heat that's on; this frame stands still; your place in one
  const wait = createWait({
    bus,
    ask: { t: "ski", k: "mine" },
    kind: () => (heatOn ? "race" : S.mode === "ski" && S.run ? "solo" : null),
    lost(k) {
      heatOn = S.hold = false;
      S.run = null;
      ui.run(null);
      if (k) ui.flash(k === "race" ? "⛷️ The heat ended while you were away" : "⏱ The link took too long to come back: that run's gone", "bad");
    },
  });
  offs.push(() => wait.dispose(), busyWhile(() => heatOn || (S.mode === "ski" && Boolean(S.run))));
  /** Your place in a heat that's on (a page just opened, or one that skied on before it knew the link was gone): there, on your skis. */
  function goBack({ m, till }) {
    backTo = null;
    if (performance.now() > till) return;
    const [x, y, z] = m.p;
    if (S.mode !== "ski" || Math.hypot(ride.s.x - x, ride.s.z - z) > WAIT.near) {
      if (S.mode === "lift" || S.mode === "gondola") offChair();
      player.place(x, Math.max(groundAt(x, z), y), z, m.ry ?? 0);
      S.mode = "off";
      startSki();
      writePlayer(SKI_ANIM.ski);
      meta.cam.snap(player);
      ui.flash("⛷️ Back in your heat");
    }
    onMtn = wasMtn = true;
    if (window.metaSocial?.link?.region_ !== "ski") bus.emit("teleport", { reason: "warp", p: player.pos, region: "ski" });
  }
  const offMsg = bus.on("worldMsg", (m) => {
    if (m.t === "skiHeat") {
      const me = m.racers?.find((r) => r.id === myId()), mine = Boolean(me);
      heatOn = mine && m.state !== "done" && !me.result;
      if (heatOn) wait.heard(m.hold); // (everyone stands still, or it's on: the server's word)
      else if (wait.waiting && (mine || !S.run)) wait.heard();
      ui.heat(m, mine);
      // a racer waits behind the start until GO (the server calls crossing early a false start)
      const was = S.hold;
      S.hold = mine && (m.state === "count" || (m.state === "open" && S.hold));
      if (mine && m.state === "count" && !was) {
        const i = m.racers.findIndex((r) => r.id === myId());
        const L = C.startLine, back = 3 + (i % 2) * 2, lane = (Math.floor(i / 2) - 1.5) * 3.2;
        const ax = L.b[0] - L.a[0], az = L.b[1] - L.a[1], al = Math.hypot(ax, az);
        const x = L.c[0] - L.down[0] * back + (ax / al) * lane, z = L.c[1] - L.down[1] * back + (az / al) * lane;
        if (S.mode === "lift") offChair();
        player.place(x, groundAt(x, z), z, Math.atan2(L.down[0], L.down[1]));
        bus.emit("teleport", { reason: "warp", p: player.pos, region: "ski" });
        startSki();
        S.hold = true;
      }
    } else if (m.t === "skiBack") {
      // the server's word on what you were in the middle of: the run's clock and gates as it has them, or your place in a heat
      if (m.run) {
        const now = performance.now(), t0 = now - m.run.ms, passed = new Set(m.run.passed ?? []);
        S.run = { t0, passed, missed: new Set(), heat: m.run.heat ? t0 : 0 };
        ui.run({ t0, gates: C.gates, passed: passed.size, missed: 0 });
        if (!heatOn) wait.heard();
      } else if (Array.isArray(m.p)) backTo = { m, till: performance.now() + 50_000 };
    } else if (m.t === "skiRun") {
      if (m.id == null && wait.waiting && !heatOn) wait.heard(), m.ok || ((S.run = null), ui.run(null));
      if (m.id == null) {
        if (m.ok) ui.result(m);
        else if (m.why) ui.flash(`⏱ ${m.why}`, "bad");
      } else {
        const p = window.metaSocial?.players?.get(m.id);
        p?.e?.say?.(`⏱ ${fmt(m.ms)}${m.missed ? ` (+${m.missed} gates)` : ""}`, 4000);
      }
      refreshBoard();
    } else if (m.t === "skiTrick") {
      if (m.id == null) {
        if (m.ok) ui.points((S.points = m.total));
      } else {
        const p = window.metaSocial?.players?.get(m.id);
        p?.e?.say?.(`${m.send ? "Send It! " : ""}${m.label} +${m.pts}`, 3500);
      }
    }
  });
  async function refreshBoard() {
    try {
      const r = await rhApi("meta/ski");
      R.setBoard(["today's best:", ...r.slalom.today.slice(0, 6).map((row, i) => `${i + 1}. ${row.name}  ${fmt(row.ms)}`)]);
      ui.setBoards(r);
      if (r.me) ui.setMe(r.me), r.me.points && ui.points((S.points = r.me.points.pts));
    } catch {}
  }
  refreshBoard();

  // (a reload on the mountains: world.js settleSaved puts you back where you were once this ground is in)

  window.metaSki = { M, S, ride, rig, R, powder, sleds, openLodge: (name) => ui.openLodge(name), openSheet: (tab) => ui.openSheet(tab), goTo, board: (id) => board(M.lifts.find((l) => l.id === id)), gear: () => myGear };
  // the Send Spire: climbing, BASE jumping, re-entry (peak/index.js)
  if (spire) {
    await breath();
    try {
      peak = meta.peak = installPeak({ meta, hud, layer, M, groundAt: (x, z) => groundAt(x, z), stopSki: () => leave(), raised: spire });
    } catch (e) {
      console.error("the Send Spire could not start", e);
    }
  }

  R.letter();

  // --- every frame ---------------------------------------------------------------------------------------------------
  const others = new Map(); // player id → its gear rig
  let regionAt = 0, boardAt = 0, tierAt = 0, nameAt = 0;
  let wasMtn = false;
  return {
    M,
    R,
    update(dt, t, reduced) {
      reducedNow = Boolean(reduced);
      const p = player.pos;
      frozen = wait.still();
      if (frozen && wait.stood) {
        if (S.run) (S.run.t0 += wait.stood), S.run.heat && (S.run.heat += wait.stood);
        ui.shift(wait.stood);
      }
      if (backTo && !meta.paused) goBack(backTo);
      onMtn = mtnNow();
      if (onMtn !== wasMtn) {
        wasMtn = onMtn;
        ui.arrive(onMtn);
        // walked or swum off the mountains: the world hears where you are now (the island below, or the last one)
        if (!onMtn) {
          const link = window.metaSocial?.link;
          if (link?.region_ === "ski") link.region(serverRegion(meta));
        }
      }
      if (onMtn && t - regionAt > 2) {
        regionAt = t;
        const link = window.metaSocial?.link;
        if (link?.open && link.region_ !== "ski" && !(meta.netRegion?.() === "space")) link.region("ski");
      }
      mtnMap?.fill(4); // (the minimap's relief: a few ms a frame until it's in)
      // the minimap's chip names the mountain you're on (high over it, on the Send Moon say, the region keeps it)
      if (t - nameAt > 0.25) {
        nameAt = t;
        const here = farOut(p.x, p.z) && M.onMountains(p.x, p.z) && p.y - M.heightAt(p.x, p.z) < 150;
        const A = here ? M.areaAt(p.x, p.z) : null;
        if (here && M.sandAt(p.x, p.z) > 0.5) hud?.setPlaceName?.("Sendy Beach", "Beach"); // (the sand round the foot of it all)
        else hud?.setPlaceName?.(A ? A.name : here ? "Sendy Ski Mountains" : null, A ? A.name.replace(/^Sendy's /, "") : "Ski Mountains");
      }
      // the chairs that carry riders: yours, and every other skier's on a lift (sat as you are: avatar ski pose 4). Before
      // R.update draws them: drawn from last frame's list, your own cabin (or chair) trailed the view by a frame's travel
      // and shook round you at speed
      const list = window.metaSocial?.players?.list ?? [];
      const riders = S.mode === "lift" && S.chair ? [S.chair] : [];
      const cabRiders = S.mode === "gondola" && S.cabin ? [S.cabin] : [];
      for (const pl of list) {
        const mo = pl.e?.avatar?.motion;
        if (mo?.ski !== 4) continue;
        if (mo.cabin) {
          const r = pl.e.root, face = r.rotation.y;
          // (their cabin's grip, back from where they sit: CABIN.seat, turned with them)
          const { x: sx, y: sy, z: sz } = CABIN.seat, fx = Math.sin(face), fz = Math.cos(face);
          cabRiders.push({ x: r.position.x - fz * sx - fx * sz, y: r.position.y - sy, z: r.position.z + fx * sx - fz * sz, face });
          continue;
        }
        const r = pl.e.root, face = r.rotation.y;
        riders.push({ x: r.position.x + Math.sin(face) * 0.12, y: r.position.y + LIFT.hang - SIT, z: r.position.z + Math.cos(face) * 0.12, face, bar: 0, color: liftNear(r.position.x, r.position.z)?.color });
      }
      R.setRiders(riders);
      R.setCabinRiders(cabRiders);
      R.update(dt, t, reduced, player, onMtn, meta.camera);
      // the tracks: yours, and every skier's near you; the snowfall, the spray
      const rs = ride.s;
      powder.stamp("me", rs.x, rs.z, rs.heading, S.mode === "ski" && rs.onSnow && !rs.rail);
      powder.update(dt, t, { reduced, onMtn, camera: meta.camera, inside: Boolean(meta.rooms?.inside), ride: S.mode === "ski" ? ride : null, flash: (m) => ui.flash(m) });
      if (t - tierAt > 1) (tierAt = t), R.setTier(meta.engine.tier);
      // the HUD's readout: speed, the trail you're on
      if (S.mode === "ski") {
        const info = M.trailAt(p.x, p.z);
        ui.readout({ speed: ride.s.speed, trail: info.trail, air: !ride.s.onSnow && ride.s.air > 0.12 ? ride.s.air : 0, spin: ride.s.spinTotal, grab: ride.s.grabbing });
      } else ui.readout(null);
      ui.riding(S.mode === "lift" ? { to: "the top", left: S.rideLeft } : S.mode === "gondola" ? { to: S.gon.dir > 0 ? S.gon.g.areaRef.name : S.gon.then ? `${S.gon.then.areaRef.name} (via the Sky Port)` : R.town.name, left: S.rideLeft } : null);
      sleds.update(dt, t, reduced); // the snowmobiles (and, while you ride one, the readout)
      bikes.update(dt, t, reduced); // the mountain bikes (and, while you ride one, the readout)
      motos.update(dt, t, reduced); // the motorbikes (the same)
      atvs.update(dt, t, reduced); // the ATVs, and yours in the Quadlands
      if (peak) {
        try {
          peak.update(dt, t, reduced); // the Send Spire (after the avatar's own update: it poses your limbs)
        } catch (e) {
          console.error("the Send Spire stopped", e);
          peak.dispose();
          peak = meta.peak = null;
        }
      }
      if (S.mode !== "off" || S.preview) rig.show(true);
      else if (rig.shown) rig.show(false);
      rig.pose(avatar.motion, t, reduced);
      // other skiers: their gear from their card, their skis along the slope
      const seen = new Set();
      for (const pl of list) {
        const av = pl.e?.avatar;
        if (!av) continue;
        const mo = av.motion;
        let g = others.get(pl.id);
        if (mo.ski) {
          if (!g) others.set(pl.id, (g = { rig: createGearRig(av), key: "" }));
          const key = JSON.stringify(pl.ski ?? null);
          if (key !== g.key) (g.key = key), g.rig.wear(pl.ski ?? defaultGear(pl.colors ?? {}));
          g.rig.show(true);
          mo.stance = pl.ski?.board?.stance === "goofy" ? -1 : 1;
          const r = pl.e.root;
          mo.bikeLift = mo.ski === 4 && !mo.cabin && M.summerAt(r.position.x, r.position.z); // (up a summer mountain: no skis)
          g.rig.pose(mo, t, reduced);
          powder.stamp(pl.id, r.position.x, r.position.z, r.rotation.y, mo.ski === 1);
          groundNormal(r.position.x, r.position.z, N, 0.6);
          mo.skiPitch = mo.ski === 1 ? Math.atan2(N[0] * Math.sin(r.rotation.y) + N[2] * Math.cos(r.rotation.y), N[1]) : 0;
        } else if (g?.rig.shown) g.rig.show(false);
        seen.add(pl.id);
      }
      for (const [id, g] of others) if (!seen.has(id)) (g.rig.dispose(), others.delete(id));
      if (t - boardAt > 60 && onMtn) (boardAt = t), refreshBoard();
      ui.tick(t);
    },
    dispose() {
      meta.cam.seat?.(null);
      offMsg();
      offBorder();
      boundary.dispose();
      for (const o of offs) o?.();
      for (const m of marks) m?.remove?.();
      offMap?.();
      hud?.setPlaceName?.(null);
      colliders.ground = ground0;
      colliders.ray = ray0;
      meta.cam.update = camUpdate0;
      meta.cam.snap = camSnap0;
      meta.netRegion = net0;
      meta.landAt = null;
      player.hooks.ski = player.hooks.shore = null;
      meta.mountainAt = null;
      rig.dispose();
      powder.dispose();
      sleds.dispose();
      bikes.dispose();
      if (meta.bikes === bikes) meta.bikes = null;
      motos.dispose();
      atvs.dispose();
      if (meta.motos === motos) meta.motos = null;
      peak?.dispose();
      if (meta.peak === peak) meta.peak = null;
      R.dispose();
      ui.dispose();
    },
  };
}

export { fmt } from "./hud.js";
