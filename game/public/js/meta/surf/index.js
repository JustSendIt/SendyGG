// Surfing (UNIVERSE.md §4 "Surfing"): six surf breaks along the shores where the sea meets the ring of mountains, each
// with a sand beach and surfboards lying on it. E picks one up; walk into the sea with it and you're lying on it,
// paddling (surf/board.js has the physics, surf/wave.js the waves). The waves come in sets from the server's clock, so
// everyone sees the same ones. The sea round the break nearest you is drawn by a fine patch of its own (ocean.js
// surfPatch: the sea's shader with the breaking waves added), the pitching lip by a sheet rebuilt every frame
// (surf/scene.js createLip). Your Sendling wears a wetsuit on the board (sea/scuba.js, made from its own body), others
// see you surf (codes 86–92, SURF_ANIM; entities.js), and the board is solid to jet skis (meta.bumps).
// It feels as Send Surfing does (/surfing): the rail, the pump and the drive (board.js), the camera low behind you on the
// shore's side, opening up with your speed and leaning into your turns, the fan off your rail and the wake behind you all
// take their numbers from surfing/feel.js.
//
//   const h = await installSurf({ meta, hud, layer });  h.update(dt, t, reduced) every frame;  window.metaSurf (tests)
import * as THREE from "three";
import { P, save } from "../../state.js";
import { h, toast } from "../../ui.js";
import { BUMP } from "../bump.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import { celebrate } from "../../engine/celebrate.js";
import { bed } from "../ambience.js";
import { BEACH } from "../terrain.js";
import { SPOTS } from "./spots.js";
import { burn, nitroStep, rocketOne } from "../rocket.js";
import { shapeOf } from "../sea/creatures.js";
import { createScuba } from "../sea/scuba.js";
import { BOARD, createBoard } from "./board.js";
import { busyWhile } from "../../engine/rejoin.js";
import { BOARD_COLOURS, BOARDS, beachMesh, createLip, patchGeometry, surfboard } from "./scene.js";
import { MAX_WAVES, SURF, SURF_GLSL, beachAt, cycleWaves, fromBreak, makeBreak, seaOf, surfHeight, surfUniforms, toBreak, wavesOf } from "./wave.js";
import { FEEL } from "../../surfing/feel.js";
import { createSpray, createWake } from "../../surfing/spray.js";
import { noiseTexture } from "../../surfing/sky.js";
import { pin, smooth } from "../../helpers.js";
import { expose } from "../../testhooks.js";
import { SEE } from "../../vr/see.js";

export const SURF_ANIM = { ride: 86, paddle: 87, air: 88, barrel: 89, spin: 90, floater: 91, wipe: 92, nitro: 104 };
BUMP.shapes.surf ??= { back: -0.95, front: 0.95, r: 0.3, mass: 95 }; // (a board and its rider: jet skis bounce off you)

export async function installSurf({ meta, hud, layer }) {
  const ocean = await meta.seaReady;
  if (!ocean?.surfPatch) throw new Error("surfing needs the sea");
  const { player, avatar, colliders, bus, interact, layout, entities } = meta;
  const W0 = ocean.WATER_Y;
  const [bx0, bz0, bx1, bz1] = layout.bounds, [cx, cz] = layout.center ?? [(bx0 + bx1) / 2, (bz0 + bz1) / 2]; // (Sendy Universe: the world's centre)
  const ground0 = player.hooks.shore; // the mountains' ground (ski/index.js), null off them
  if (!document.querySelector('link[href="/css/meta-surf.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-surf.css" }));

  // --- the breaks: on each spot's bearing, where the mountains come up out of the sea -----------------------------------
  const breaks = [];
  // (on Sendy Beach's waterline: the perfect circle, terrain.js BEACH)
  SPOTS.forEach((sp, id) => breaks.push(makeBreak({ id, theta: (sp.deg * Math.PI) / 180, R: BEACH.r, kind: sp.kind, type: sp.type, size: sp.size, cx, cz, name: sp.name, S0: sp.S0 })));
  if (!breaks.length) throw new Error("no shore for the surf");
  const centreOf = (B) => fromBreak(B, 40, 0);
  /** Seconds on the server's clock (the sets are everyone's). */
  const now = () => {
    const link = window.metaSocial?.link;
    return (link?.clockSet ? link.serverNow() : Date.now()) / 1000;
  };
  let shift = 0; // (tests: s added to the clock, to be where a set is)
  let tNow = now();
  const sea = seaOf(breaks, { water: W0 });
  const seaAt = (x, z, t, out = {}) => {
    sea.at(x, z, t, out);
    out.y = ocean.surfaceAt(x, z); // (the swell, and the surf: the same sum as everyone's)
    return out;
  };
  ocean.extraHeight((x, z) => surfHeight(breaks, x, z, tNow));

  // --- the beaches: ground you can walk on (and wade out onto), and no skis on the sand --------------------------------
  const beachY = (x, z) => {
    for (const B of breaks) {
      const q = toBreak(B, x, z), y = beachAt(q.s, q.u, W0, B);
      if (y != null) return y;
    }
    return null;
  };
  const g0 = colliders.ground;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = g0(x, z, footY, step, roofs), b = beachY(x, z);
    return b != null && b > g ? b : g;
  };
  player.hooks.shore = (x, z) => {
    const g = ground0?.(x, z) ?? null, b = beachY(x, z);
    return b == null ? g : g == null ? b : Math.max(g, b);
  };
  const land0 = meta.landAt;
  meta.landAt = (x, z) => Boolean(land0?.(x, z)) || (beachY(x, z) ?? -99) > -0.6;
  const ski0 = player.hooks.ski;
  if (ski0) player.hooks.ski = (dt, input, cy) => (!player.state.ski && beachY(player.pos.x, player.pos.z) != null ? false : ski0(dt, input, cy));

  const group = new THREE.Group();
  group.name = "surf";
  meta.scene.add(group);
  const stream = meta.stream;
  const beaches = breaks.map((B) => {
    const c = centreOf(B);
    const e = { full: null, lite: null };
    const show = (st) => {
      if (e.full) e.full.visible = st === "full";
      if (e.lite) e.lite.visible = st === "lite";
    };
    if (stream)
      stream.add({
        id: `surf-beach-${B.id}`,
        at: [c.x, c.z],
        r: 160,
        y: 6,
        near: 420,
        far: 2600,
        build: () => group.add((e.full = beachMesh(B, ground0 ?? (() => null), [3, 2], W0))),
        drop: () => (e.full && (e.full.removeFromParent(), e.full.geometry.dispose()), (e.full = null)),
        lite: () => group.add((e.lite = beachMesh(B, ground0 ?? (() => null), [12, 9], W0))),
        show,
      });
    else group.add((e.full = beachMesh(B, ground0 ?? (() => null), [3, 2], W0)));
    return e;
  });

  // --- the boards lying on each beach -----------------------------------------------------------------------------------
  const KINDS = ["short", "short", "fish", "long", "short", "long"];
  const boards = [];
  const vA = new THREE.Vector3();
  breaks.forEach((B) => {
    for (let i = 0; i < 6; i++) {
      const u = (i - 2.5) * 5.5 + (i % 2) * 1.5, s = -11 - (i % 3) * 2.2;
      const p = fromBreak(B, s, u), y = player.hooks.shore(p.x, p.z) ?? W0;
      const kind = KINDS[i], colours = BOARD_COLOURS[(i + B.id) % BOARD_COLOURS.length];
      const mesh = surfboard(kind, colours);
      const toSea = Math.atan2(cx - p.x, cz - p.z);
      mesh.position.set(p.x, y + 0.08, p.z);
      mesh.rotation.set(0, toSea + (i % 2 ? 0.25 : -0.2), 0);
      group.add(mesh);
      const bd = { B, i, kind, colours, mesh, home: mesh.position.clone(), rot: mesh.rotation.y, taken: false };
      bd.off = interact.add({ id: `surf:board:${B.id}:${i}`, at: () => vA.copy(bd.home), radius: 2.6, verb: "Pick up", label: `a ${BOARDS[kind].name.toLowerCase()}`, priority: 0.4, enabled: () => !bd.taken && !held, onInteract: () => pickUp(bd) });
      if (stream) bd.st = stream.add({ id: `surf-board-${B.id}-${i}`, at: bd.home, r: 1.5, y: 1, near: 140, far: 600, show: (st) => (mesh.visible = !bd.taken && st !== "off") });
      boards.push(bd);
    }
  });

  // --- the surf patch (the break nearest you), the lip, spray ---------------------------------------------------------
  const PG = patchGeometry(meta.engine?.tier ?? 3);
  const surfU = { uSurfA: { value: new THREE.Vector4() }, uSurfB: { value: new THREE.Vector4() }, uSurfW: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) }, uSurfC: { value: new THREE.Vector2(cx, cz) } };
  const patch = ocean.surfPatch(PG.geometry, {
    uniforms: surfU,
    head: `${SURF_GLSL}\n    uniform vec2 uSurfC;`,
    pos: `float su = position.x, ss = position.z;
      float sAng = uSurfA.x + su / uSurfA.y, sR = uSurfA.y - ss;
      vec4 wp = vec4(uSurfC.x + cos(sAng) * sR, ${W0.toFixed(3)}, uSurfC.y + sin(sAng) * sR, 1.0); // (at the sea's rest level, as the open sea's mesh is)`,
    add: `float sFo, sF1, sF2;
      float sH = surfAt(ss, su, sFo);
      float sdS = surfAt(ss + 0.45, su, sF1) - surfAt(ss - 0.45, su, sF2);
      float sdU = surfAt(ss, su + 0.45, sF1) - surfAt(ss, su - 0.45, sF2);
      vec2 sRad = vec2(cos(sAng), sin(sAng)), sTan = vec2(-sin(sAng), cos(sAng));
      vec2 sGr = (-sRad * sdS + sTan * sdU * (uSurfA.y / max(sR, 1.0))) / 0.9;
      wp.y += sH;
      n.xz -= sGr;
      vSurf = sFo;
      vCrest = max(vCrest, clamp(sH / max(uSurfB.z * uSurfB.y, 0.5), 0.0, 1.0) * 0.8);`,
  });
  patch.visible = false;
  const lip = createLip();
  group.add(lip.mesh, lip.spray);
  let active = null, sprayT = 0;
  // (the shore break round Sendy Beach gives way to the surf where the surf patch is drawn: the break nearest you)
  ocean.breakerOff?.((x, z) => {
    if (!active) return false;
    const q = toBreak(active, x, z);
    return q.s > PG.sMin && q.s < PG.sMax && Math.abs(q.u) < PG.uHalf;
  });
  const cut = ocean.cut;

  // --- you: carrying a board, on it ------------------------------------------------------------------------------------
  let held = null; // the board you've picked up: { bd, carry (its mesh under your arm) }
  let mode = "off"; // off (carrying it, or none) | board (on the water)
  const free = busyWhile(() => mode === "board" && /^(pop|ride|air)$/.test(board.state.phase)); // (nothing reloads the page under a wave)
  const board = createBoard({ sea: { at: seaAt } });
  const ride = { mesh: null, rocket: null, wet: createScuba(avatar, { only: "wetsuit" }), steer: 0, boost: false, fire: 0 };
  // reaching out to trail a hand on the wall: Q held, the ✋ button held, a gamepad's LB held
  const reach = { key: false, btn: false, k: 0, model: null, sh: null, hand: null, sprayT: 0 };
  const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const onKey = (e) => {
    if (e.code !== "KeyQ" || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    reach.key = e.type === "keydown";
    if (mode === "board") e.preventDefault();
  };
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  const padReach = () => {
    for (const g of navigator.getGamepads?.() ?? []) if (g?.buttons?.[4]?.pressed) return true;
    return false;
  };
  const reachHeld = () => reach.key || reach.btn || padReach();
  function pickUp(bd) {
    if (held || bd.taken) return;
    bd.taken = true;
    bd.mesh.visible = false;
    const carry = surfboard(bd.kind, bd.colours);
    carry.position.set(0.5, 0.82, 0.05);
    carry.rotation.set(0, 0, Math.PI / 2);
    avatar.root.add(carry);
    held = { bd, carry };
    Chip.play("blip");
    if (!P.meta3d?.surfSeen) {
      P.meta3d = { ...(P.meta3d ?? {}), surfSeen: 1 };
      save();
      toast("🏄 Board in hand! Walk into the sea and you're on it: paddle out (W), point it at the shore as a wave comes, Space to pop up.", { ms: 7000 });
    } else toast(`🏄 A ${BOARDS[bd.kind].name.toLowerCase()}: into the sea with it!`, { ms: 2200 });
    drawHud(true);
  }
  function putDown(why = "") {
    if (!held) return;
    if (mode === "board") offBoard("put down");
    held.carry.removeFromParent();
    const bd = held.bd;
    bd.taken = false;
    bd.mesh.position.copy(bd.home);
    bd.mesh.rotation.y = bd.rot;
    bd.mesh.visible = !bd.st || bd.st.state !== "off";
    held = null;
    if (why) toast(why, { ms: 2400 });
    drawHud(true);
  }
  function onBoard() {
    mode = "board";
    const p = player.pos;
    board.place(p.x, p.z, player.yaw, tNow);
    held.carry.visible = false;
    if (!ride.mesh || ride.mesh.userData.kind !== held.bd.kind) {
      ride.mesh?.removeFromParent();
      ride.mesh = surfboard(held.bd.kind, held.bd.colours);
      // a Send rocket on its tail: nitro lights it
      ride.rocket = rocketOne({ y: 0.14, z: -ride.mesh.userData.L / 2 + 0.2, len: 0.42, r: 0.055 });
      ride.mesh.add(ride.rocket);
    }
    group.add(ride.mesh);
    ride.mesh.visible = true;
    ride.wet.set(true);
    player.state.swim = 0;
    drawHud(true);
  }
  function offBoard(why) {
    if (mode !== "board") return;
    board.end(why);
    mode = "off";
    if (ride.mesh) ride.mesh.visible = false;
    if (held) held.carry.visible = true;
    ride.wet.set(false);
    player.state.ride = 0;
    const mo = avatar.motion;
    mo.board = false;
    mo.ski = 0;
    mo.swim = 0;
    drawHud(true);
  }
  const say = (txt, kind = "good", ms = 2200) => toast(txt, { kind, ms });

  player.hooks.surf = (dt, input) => {
    if (!held) return false;
    const p = player.pos, s = player.state;
    if (mode !== "board") {
      // carrying it on foot: into the water, and you're on it
      if (player.flying || s.ski || s.ride) return false;
      if (p.y + 0.35 > ocean.surfaceAt(p.x, p.z)) return false;
      onBoard();
    }
    const phase0 = board.state.phase;
    // nitro (W W, ⚡, RB): the player's own gauge, the rocket on the board's tail (no timed runs in the surf: always on)
    ride.boost = phase0 !== "air" && phase0 !== "wipe" && phase0 !== "pop" ? nitroStep(s, input, dt, bus, p) : (input.nitro && bus.emit("nitroNotReady", { left: s.coolT }), (input.nitro = false), false);
    // (lying on it, S, the stick pulled back, ⤓ or B ducks under the wave; Space, ⤒ or A stands you up)
    // (in VR, vr/body.js: your arms paddle, up out of a crouch stands you up; then lean to carve, bob to pump, lean back to stall)
    const B = SEE.body, lies = phase0 === "paddle", steer = B ? pin(input.move.x + B.steer, -1, 1) : input.move.x;
    const push = !B || input.move.y < -0.2 ? input.move.y : pin(lies ? Math.max(input.move.y, B.push) : input.move.y + (phase0 !== "ride" ? 0 : B.fore < -0.3 ? B.fore : B.bob), -1, 1);
    const evs = board.step(Math.min(dt, 0.05), tNow, { steer, push, sprint: input.runNow || (lies && B?.push > 0.85), jump: input.jump || Boolean(B && (lies ? B.sprung() : B.risen())), duck: input.descendHeld || input.move.y < -0.5, boost: ride.boost, touch: reachHeld() || Boolean(B?.reach) });
    ride.steer = steer;
    for (const e of evs) onEvent(e);
    const b = board.state;
    // the sand under you: step off onto the beach
    const under = player.hooks.shore?.(b.x, b.z);
    if (under != null && under > b.y - 0.28 && b.phase !== "air" && b.phase !== "wipe") {
      offBoard("beach");
      p.set(b.x, under, b.z);
      player.vel.set(0, 0, 0);
      s.grounded = true;
      s.groundY = under;
      return false;
    }
    const prone = b.phase === "paddle" || b.phase === "pop";
    p.set(b.x, b.y + (prone ? -0.62 : b.phase === "wipe" ? -0.9 : 0.1), b.z);
    player.vel.set(b.vx, b.vy, b.vz);
    s.yaw = b.yaw;
    s.speed = board.speed;
    s.grounded = s.flying = s.floating = false;
    s.swim = 0;
    s.airTime = 0;
    s.jumps = 0;
    s.ride = b.phase === "wipe" ? SURF_ANIM.wipe : prone ? SURF_ANIM.paddle : b.phase === "air" ? (b.spin > Math.PI ? SURF_ANIM.spin : SURF_ANIM.air) : b.barrel > 0 ? SURF_ANIM.barrel : b.float > 0.2 ? SURF_ANIM.floater : ride.boost ? SURF_ANIM.nitro : SURF_ANIM.ride;
    return true;
  };
  function onEvent(e) {
    const b = board.state, red = document.documentElement.classList.contains("motion-off");
    switch (e.type) {
      case "ready":
        flash("🌊 It's got you: Space to pop up!", "ready");
        break;
      case "pop":
        Chip.play("surfPop");
        break;
      case "early":
        flash(`⏳ Not yet: ${e.why}`, "ready");
        break;
      case "trick":
        // (shown as the skis', bikes' and quads' tricks are: the ski HUD's pop)
        if (meta.skiUi?.trick) meta.skiUi.trick({ label: `${e.name}${e.combo > 1 ? ` ×${e.combo}` : ""}`, clean: true, pts: e.points, send: e.name === "Spat out" || e.name === "720" });
        else flash(`${e.name}! +${e.points}${e.combo > 1 ? ` ×${e.combo}` : ""}`, "trick");
        Chip.play("surfTrick", { k: Math.min(1, e.combo / 5) });
        break;
      case "spit":
        ocean.splash(b.x, b.z, 1, red);
        ocean.bubbles?.(b.x, b.y + 0.6, b.z, red ? 6 : 22, 1.2);
        Chip.play("surfCrash", { k: 0.7 });
        break;
      case "through":
        flash("💪 Pushed through it!", "trick");
        break;
      case "wipe":
        ocean.splash(b.x, b.z, 1, red);
        ocean.bubbles?.(b.x, b.y, b.z, red ? 6 : 20, 0.9);
        Chip.play("splash", { k: 1 });
        Chip.play("surfCrash", { k: 0.6 });
        flash(`💥 Wipeout: ${e.why}${e.lost ? ` (−${e.lost})` : ""}`, "wipe");
        break;
      case "surface":
        ocean.splash(b.x, b.z, 0.4, red);
        Chip.play("gasp");
        break;
      case "boardDown":
        ocean.splash(e.x, e.z, 0.45, red);
        break;
      case "back":
        flash("🏄 Back on your board", "trick");
        Chip.play("climb");
        break;
      case "land":
        ocean.splash(b.x, b.z, 0.45, red);
        break;
      case "air":
        ocean.splash(b.x, b.z, 0.3, red);
        break;
      case "washed":
        ocean.splash(b.x, b.z, 0.5, red);
        flash(`🌊 Washed in: hold ${meta.controls?.state?.touch ? "⤓" : "S"} to duck under the wave (or point out to sea and paddle through it)`, "wipe");
        break;
      case "barrel":
        flash("🌀 In the barrel!", "barrel");
        break;
      case "bank": {
        const best = Math.max(P.meta3d?.surfBest ?? 0, e.points);
        if (best > (P.meta3d?.surfBest ?? 0)) (P.meta3d = { ...(P.meta3d ?? {}), surfBest: best }), save();
        flash(`🏄 Ride: ${e.points} points${e.points >= best ? " · your best!" : ` · best ${best}`}`, "bank");
        // the ride is over and banked: Sendy's small pop (engine/celebrate.js; it takes no input)
        if (e.points > 0) celebrate(e.points >= best ? { kind: "record", tier: "small", title: "Your best ride!", sub: `${e.points} points` } : { kind: "trick", title: "Ride banked!", sub: `${e.points} points` });
        break;
      }
    }
  }

  // --- the HUD: what you're doing, the trick you just did, the board's button -------------------------------------------
  const el = document.createElement("div");
  el.className = "meta-surf";
  el.hidden = true;
  el.innerHTML = `<div class="meta-surf-row"><b></b><span class="meta-surf-pts"></span><button type="button" class="meta-surf-reach" data-tip="Hold to reach out and trail a hand on the wave (Q, gamepad LB)" aria-label="Reach out to touch the wave" hidden>✋</button><button type="button" class="meta-surf-drop" data-tip="Put the board back where you found it">Put it back</button></div><div class="meta-surf-flash" aria-live="polite"></div>`;
  const reachBtn = el.querySelector(".meta-surf-reach");
  const reachOn = (v) => (e) => ((reach.btn = v), e.preventDefault());
  reachBtn.addEventListener("pointerdown", reachOn(true));
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) reachBtn.addEventListener(ev, reachOn(false));
  layer.append(el);
  const elB = el.querySelector("b"), elPts = el.querySelector(".meta-surf-pts"), elFlash = el.querySelector(".meta-surf-flash");
  el.querySelector(".meta-surf-drop").addEventListener("click", (e) => (putDown("🏄 Board's back on the beach."), e.currentTarget.blur()));
  let flashT = 0;
  function flash(txt, kind) {
    elFlash.textContent = txt;
    elFlash.dataset.kind = kind;
    elFlash.classList.remove("is-on");
    void elFlash.offsetWidth;
    elFlash.classList.add("is-on");
    flashT = 2.4;
  }
  const H = { txt: "", pts: "", shown: null };
  let cue = null; // "turn" | "paddle" | "inside": a wave's coming at you (surf/index.js update)
  function drawHud(force = false) {
    const shown = Boolean(held);
    if (shown !== H.shown || force) el.hidden = !(H.shown = shown);
    if (!shown) return;
    const b = board.state;
    const touch = meta.controls?.state?.touch;
    const pad = meta.controls?.state?.pad;
    const K = (k, t, g) => (touch ? t : pad ? g : k);
    const txt =
      mode !== "board" ? `🏄 ${BOARDS[held.bd.kind].name}: walk into the sea`
      : b.phase === "wipe" ? (b.surfaced ? "🫧 Up for air: back on your board…" : "💥 Held under…")
      : b.phase === "air" ? "🛫 Airborne!"
      : b.phase === "ride" ? (b.barrel > 0 ? `🌀 In the barrel! ${K("Hold Q", "Hold ✋", "Hold LB")}: touch the wall` : ride.boost ? "🚀 Nitro!" : "🏄 Riding")
      : b.ready ? `⤒ ${K("Space", "⤒", "A")}: pop up NOW!`
      : cue === "paddle" ? `🌊 It's coming: paddle ${K("W", "▲", "▲")} toward the shore!`
      : cue === "turn" ? `🌊 Wave coming! Turn round (${K("A/D", "stick", "stick")}) to face the shore`
      : cue === "inside" ? `🌊 You're inside the break: ${K("S", "⤓", "B")} duck-dive, then paddle out past it`
      : b.duck > 0.15 ? "🫧 Duck-diving"
      : `🏊 Paddle out · ${K("S", "⤓", "B")} ducks the waves`;
    el.dataset.cue = b.ready ? "pop" : cue ?? "";
    reachBtn.hidden = !(mode === "board" && b.phase === "ride");
    if (txt !== H.txt) elB.textContent = H.txt = txt;
    const pts = mode === "board" && b.ride > 0 ? `${b.ride}${b.combo > 1 ? ` ×${b.combo}` : ""}` : P.meta3d?.surfBest ? `best ${P.meta3d.surfBest}` : "";
    if (pts !== H.pts) elPts.textContent = H.pts = pts;
  }

  // --- the minimap and the Menu ----------------------------------------------------------------------------------------
  const marks = hud?.marks ? breaks.map((B) => hud.marks.add({ ...centreOf(B), color: "#00e5ff", shape: "pad" })) : [];
  function goTo(B) {
    Menu.closePanel?.();
    const p = fromBreak(B, -8, -14);
    const y = player.hooks.shore(p.x, p.z) ?? W0;
    meta.fx?.warp?.(player.pos.x, player.pos.y, player.pos.z, "#00e5ff");
    Chip.play("warp");
    meta.snapTo([p.x, y + 0.05, p.z], Math.atan2(cx - p.x, cz - p.z));
    meta.cam.snap(player);
    bus.emit("teleport", { reason: "warp", p: player.pos, region: null });
  }
  function open() {
    const touch = meta.controls?.state?.touch;
    const how = touch
      ? [["Stick", "paddle and steer; on a wave, carve"], ["⤒", "pop up as a wave takes you; at the lip, an air"], ["⤓ held", "duck-dive under the whitewater"]]
      : [["W", "paddle (Shift harder); riding, pump"], ["A / D", "steer; riding, lean on the rail: hold it and the turn tightens (in the air, spin)"], ["Space", "pop up as a wave takes you (a bit early is fine); at the lip, an air"], ["C held", "duck-dive under the whitewater"], ["S", "stall"]];
    Menu.panel({
      id: "surf",
      title: "🏄 Surfing",
      wide: true,
      body: [
        h("p.meta-surf-lede", `${breaks.length} breaks round Sendy Beach, each its own kind of wave, boards on every one. The waves come in sets like a real ocean's (everyone sees the same ones): a random few, now and then a clean-up set or a long lull, smaller ones in between. Paddle out between sets, sit where they stand up, point in and paddle as one comes, and pop up when it takes you. Ride along the face, not straight in.`),
        h("ul.meta-sea-keys", how.map(([k, v]) => h("li", h("kbd", k), " ", v))),
        h("h3.meta-sea-h", "Tricks"),
        h("p.dim", "Airs off the lip (spin for a 360 or a 720), floaters along the breaking lip, barrels inside the curl (out the end for the bonus), bottom turns, snaps and cutbacks. Each trick in a row is worth one more ×; a wipeout loses the ride."),
        P.meta3d?.surfBest ? h("p", `Your best ride: ${P.meta3d.surfBest} points`) : null,
        h("h3.meta-sea-h", "The breaks"),
        h(
          "ul.meta-surf-breaks",
          breaks.map((B) => h("li", h("b", B.name), ` · ${B.T.name.toLowerCase()} (${B.T.blurb}), ${B.kind === "aframe" ? "peaks peeling both ways" : B.kind === "left" ? "lefts" : "rights"}, sets ${B.sizes[0].toFixed(B.sizes[0] < 10 ? 1 : 0)}–${B.sizes[1].toFixed(B.sizes[1] < 10 ? 1 : 0)} m `, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Warp to ${B.name}'s beach`, onclick: () => goTo(B) }, "⤳ Go"))),
        ),
      ],
    });
  }
  Menu.register("surf", { open, label: "Surfing", sub: `${breaks.length} breaks, from rollers to giants` });

  // --- sounds ------------------------------------------------------------------------------------------------------------
  const { voice, noise } = Chip;
  Chip.define("surfPop", (c, o) => voice(c, o, { type: "triangle", f0: 330, f1: 660, d: 0.16, g: 0.035 }));
  Chip.define("surfTrick", (c, o, { k = 0 } = {}) => [0, 0.07, 0.14].forEach((at, i) => voice(c, o, { type: "square", f0: 523 * (1 + i * 0.26) * (1 + k * 0.5), at, d: 0.08, g: 0.022 })));
  Chip.define("surfSet", (c, o) => {
    noise(c, o, { d: 1.4, g: 0.02, hp: 140 }); // a set's rumble rolling in
    voice(c, o, { type: "triangle", f0: 196, f1: 294, at: 0.2, d: 0.3, g: 0.025 });
    voice(c, o, { type: "triangle", f0: 294, f1: 392, at: 0.5, d: 0.3, g: 0.025 });
  });
  Chip.define("surfCrash", (c, o, { k = 0.5 } = {}) => {
    noise(c, o, { d: 0.9 + k * 0.6, g: 0.02 + k * 0.03, hp: 250 });
    noise(c, o, { at: 0.15, d: 1.2, g: 0.012 + k * 0.015, hp: 1400 });
  });

  // --- fish in the face of the wave, swimming along with you, waving hi ------------------------------------------------------
  const fishMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: new THREE.Color("#ff8a3d"), emissiveIntensity: 0.18, name: "Surf_fish" });
  const fishKinds = ["clownfish", "clownfish", "puffer", "clownfish", "seahorse"];
  const fish = fishKinds.map((kind, i) => {
    const sh = shapeOf(kind);
    const m = new THREE.Mesh(sh.geo, fishMat);
    m.scale.setScalar(kind === "clownfish" ? 3.2 : kind === "puffer" ? 1.5 : 1.8);
    m.visible = false;
    m.name = `surf-fish-${i}`;
    group.add(m);
    const tag = document.createElement("span");
    tag.className = "meta-surf-hi";
    tag.textContent = ["👋 hi!", "👋 gm!", "👋 hey!", "👋 send it!", "👋 hi!"][i];
    tag.hidden = true;
    const label = meta.labels?.add({ anchor: m, el: tag, y: 0.55, far: 30, priority: 1 });
    return { m, tag, label, du: [-4, 3.2, 6.5, -7.5, 9][i], dx: [0.45, 0.3, 0.55, 0.38, 0.6][i], hiT: 0, ph: i * 1.7 };
  });
  let hiNext = 1.5;
  const FW = {};
  function drawFish(dt, t) {
    const b = board.state, on = mode === "board" && (b.phase === "ride" || b.phase === "air") && active;
    let any = false;
    if (on) {
      const w = seaAt(b.x, b.z, tNow, FW), q = toBreak(active, b.x, b.z);
      const dir = Math.sign(Math.cos(b.yaw) * -Math.sin(active.theta + q.u / active.R) + Math.sin(b.yaw) * Math.cos(active.theta + q.u / active.R)) || 1;
      const H0 = w.H;
      hiNext -= dt;
      for (const f of fish) {
        if (!(H0 > 1.5 && w.phase >= 1 && w.phase <= 2)) {
          f.m.visible = false;
          continue;
        }
        const u = q.u + f.du * dir + Math.sin(t * 0.7 + f.ph) * 0.6, sCrest = q.s - w.x, sf = sCrest - f.dx * H0;
        const p = fromBreak(active, sf, u), wf = seaAt(p.x, p.z, tNow, {});
        if (wf.y0 < 0.6) {
          f.m.visible = false;
          continue;
        }
        any = true;
        f.m.visible = true;
        // just under the face's skin, swimming the way you're going, wiggling (and waving, when it's their turn)
        f.m.position.set(p.x, wf.y - 0.3 - 0.1 * Math.sin(t * 2 + f.ph), p.z);
        const tx = -Math.sin(active.theta + u / active.R) * dir, tz = Math.cos(active.theta + u / active.R) * dir;
        f.hiT = Math.max(0, f.hiT - dt);
        f.m.rotation.set(0, Math.atan2(tx, tz), f.hiT > 0 ? Math.sin(t * 14) * 0.6 : Math.sin(t * 5 + f.ph) * 0.12, "YXZ");
        if (f.tag.hidden !== !(f.hiT > 0)) f.tag.hidden = !(f.hiT > 0);
      }
      if (any && hiNext <= 0) {
        hiNext = 2.2 + Math.random() * 1.5;
        const vis = fish.filter((f) => f.m.visible);
        const f = vis[(Math.random() * vis.length) | 0];
        if (f) (f.hiT = 1.6), Chip.play("blip");
      }
    } else for (const f of fish) if (f.m.visible) (f.m.visible = false), (f.tag.hidden = true);
  }

  // --- reaching out: the arm on the wave's side to the wall, spray off your fingers ---------------------------------------
  const RV = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion() };
  const findBone = (root, name) => {
    let hit = null;
    root.traverse((o) => {
      if (!hit && (o.name === name || o.name.endsWith(`_${name}`))) hit = o;
    });
    return hit;
  };
  function poseReach(dt, reduced) {
    const b = board.state, want = mode === "board" && b.phase === "ride" && b.touching ? 1 : 0;
    reach.k += (want - reach.k) * Math.min(1, dt * 10);
    if (reach.k < 0.02 || !avatar.model) return;
    if (reach.model !== avatar.model) {
      reach.model = avatar.model;
      reach.sh = { L: findBone(avatar.model, "Shoulder_L"), R: findBone(avatar.model, "Shoulder_R") };
      reach.hand = { L: findBone(avatar.model, "Hand_L"), R: findBone(avatar.model, "Hand_R") };
    }
    const w = seaAt(b.x, b.z, tNow, {});
    // the arm nearer the wall (out to sea of you)
    let side = null, best = -Infinity;
    for (const k of ["L", "R"]) {
      const n = reach.sh[k];
      if (!n) continue;
      n.getWorldPosition(RV.a);
      const d = (RV.a.x - b.x) * w.nx + (RV.a.z - b.z) * w.nz;
      if (d > best) (best = d), (side = k);
    }
    const sh = side && reach.sh[side];
    if (!sh?.parent) return;
    sh.getWorldPosition(RV.a);
    // to the wall: out toward the face and down to the water
    RV.b.set(RV.a.x + w.nx * 0.7, w.y + 0.05, RV.a.z + w.nz * 0.7).sub(RV.a).normalize();
    sh.parent.getWorldQuaternion(RV.q).invert();
    RV.b.applyQuaternion(RV.q);
    RV.c.set(side === "L" ? -1 : 1, 0, 0).applyQuaternion(sh.quaternion).normalize();
    RV.q2.setFromUnitVectors(RV.c, RV.b).multiply(sh.quaternion);
    sh.quaternion.slerp(RV.q2, reach.k);
    // the spray off your fingers
    reach.sprayT -= dt;
    const hand = reach.hand[side];
    if (reach.k > 0.6 && hand && reach.sprayT <= 0) {
      reach.sprayT = reduced ? 0.4 : 0.12;
      hand.getWorldPosition(RV.a);
      ocean.splash(RV.a.x, RV.a.z, 0.22, reduced);
      if (Math.random() < 0.25) Chip.play("stroke", { k: 0.8 });
    }
  }

  // --- others on boards (86–92): their board under them -------------------------------------------------------------------
  const others = new Map();
  function drawOthers() {
    entities.each((e) => {
      const a = e.anim ?? 0, on = ((a >= 86 && a <= 92) || a === SURF_ANIM.nitro) && e.root?.parent;
      let o = others.get(e);
      if (!on) {
        if (o) (o.mesh.removeFromParent(), others.delete(e));
        return;
      }
      if (!o) {
        o = { mesh: surfboard(["short", "fish", "long"][Math.abs(e.id ?? 0) % 3], BOARD_COLOURS[Math.abs(e.id ?? 0) % BOARD_COLOURS.length]) };
        o.rocket = rocketOne({ y: 0.14, z: -o.mesh.userData.L / 2 + 0.2, len: 0.42, r: 0.055 });
        o.mesh.add(o.rocket);
        group.add(o.mesh);
        others.set(e, o);
      }
      const r = e.root.position, prone = a === SURF_ANIM.paddle;
      o.mesh.position.set(r.x, a === SURF_ANIM.wipe ? ocean.surfaceAt(r.x, r.z) : r.y + (prone ? 0.6 : -0.1), r.z);
      o.mesh.rotation.set(0, e.root.rotation.y, 0);
      const lit = a === SURF_ANIM.nitro;
      if (lit || o.lit) (burn(o.rocket, lit ? 1 : 0, performance.now() / 1000), (o.lit = lit));
    });
    for (const [e, o] of others) if (!e.root?.parent) (o.mesh.removeFromParent(), others.delete(e));
  }
  if (meta.bumps)
    meta.bumps.add(() => {
      if (mode !== "board") return [];
      const b = board.state;
      return [{ kind: "surf", h: { x: b.x, y: b.y, z: b.z, yaw: b.yaw, vx: b.vx, vz: b.vz }, moves: false }];
    });

  // --- the feel of Send Surfing: the fan off your rail, the wake, the camera (surfing/feel.js) ----------------------------
  const LOOK = { sun: [0.4, 0.7, 0.3], sunColor: "#fff4dc", sunPower: 2.2, zenith: "#5f8fc0", horizon: "#dfeaf0", foam: "#ffffff", glow: "#a0ffe8" };
  let fan = null, wake = null, water = null; // (made the first time you stand up)
  const track = [];
  function drawWater(dt, reduced) {
    const b = board.state, up = mode === "board" && b.phase === "ride";
    if (!fan) {
      if (!up) return;
      fan = createSpray({ look: LOOK, tier: 1, reduced });
      wake = createWake({ look: LOOK, len: 30 });
      wake.uniforms.uNoise.value = noiseTexture();
      water = wake.uniforms.uCol.value.clone();
      group.add(fan.points, wake.mesh);
    }
    if (!up && !track.length && !fan.points.visible) return;
    const day = 1 - 0.72 * (meta.daynight?.state?.night ?? 0);
    fan.tint(day);
    wake.uniforms.uCol.value.copy(water).multiplyScalar(day);
    const V = board.speed, fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), k = Math.abs(b.lean) * pin((V - 2) / 6, 0, 1.4);
    if (up && V > 1.5) {
      // away from the turn's middle, up off the rail; a little off the tail all the time
      const sg = Math.sign(b.lean) || 1, ox = fz * sg, oz = -fx * sg, F = FEEL.spray, v = V * F.speed * 1.5 * (0.6 + 0.7 * k);
      if (k > 0.14) fan.burst(F.rate * k * V * dt * 1.6, b.x - fx * 0.45, b.y + 0.08, b.z - fz * 0.45, ox * v + fx * V * 0.3, v * F.up + 0.8, oz * v + fz * V * 0.3, { spread: 0.9 + k * 1.5, size: 0.05 + 0.05 * k, life: F.life, a: 0.85, mist: 0.16, box: 0.8 });
      else fan.burst(V * dt * 3, b.x - fx * 0.8, b.y + 0.05, b.z - fz * 0.8, fx, 0.9, fz, { spread: 0.8, size: 0.045, life: 0.4, a: 0.7, box: 0.3 });
      const l = track[0];
      if (!l || Math.hypot(l.x - b.x, l.z - b.z) > 0.36) track.unshift({ x: b.x - fx * 0.6, z: b.z - fz * 0.6, sx: fz, sz: -fx, w: 0.16 + 0.3 * Math.abs(b.lean), k: pin(0.35 + V / 14 + 0.3 * Math.abs(b.lean), 0, 1), age: 0, d: (l?.d ?? 0) + 0.36 });
      if (track.length > wake.len) track.length = wake.len;
    }
    while (track.length && track.at(-1).age > 2.4) track.pop();
    // (the wake lies on the water: a wave coming through lifts it)
    wake.mesh.visible = track.length > 2;
    if (wake.mesh.visible) {
      for (let i = 0; i < wake.len; i++) {
        const q = track[Math.min(i, track.length - 1)], w = q.w * (1 + q.age * 1.1);
        if (i < track.length) (q.age += dt), (q.y = ocean.surfaceAt(q.x, q.z) + 0.05);
        wake.pos.set([q.x - q.sx * w, q.y, q.z - q.sz * w, q.x + q.sx * w, q.y, q.z + q.sz * w], i * 6);
        wake.al[i * 2] = wake.al[i * 2 + 1] = i >= track.length ? 0 : q.k * Math.max(0, 1 - q.age / 2.4) * Math.min(1, (track.length - 1 - i) / 4);
        wake.run[i * 2] = wake.run[i * 2 + 1] = q.d;
      }
      wake.touch();
    }
    fan.update(dt, 9.81, innerHeight / (2 * Math.tan((meta.camera.fov * Math.PI) / 360)));
  }
  // the camera: eased in as you stand up, out as you sit down; yours again for a second whenever you look round yourself
  const CV = { k: 0, roll: 0, fwd: new THREE.Vector3(), at: new THREE.Vector3(), to: new THREE.Vector3(), off: new THREE.Vector3(), set: false };
  function surfCam(dt, t, w, reduced) {
    const b = board.state, c = meta.camera, S = meta.cam.state, F = FEEL.cam;
    const on = mode === "board" && (b.phase === "ride" || b.phase === "air") && S.view !== "first" && !S.shoulder && !S.photo && t - (S.aimedAt ?? -9) > 1.1;
    CV.k += ((on ? 1 : 0) - CV.k) * Math.min(1, dt * (on ? 2.2 : 3.5));
    if (CV.k < 0.01) {
      CV.set = false;
      return false;
    }
    const V = Math.max(0.1, board.speed), inx = -w.nx, inz = -w.nz;
    // down the line you're travelling, not every twitch of the nose
    CV.to.set(b.vx / V, 0, b.vz / V);
    if (!CV.set) CV.fwd.copy(CV.to);
    CV.fwd.lerp(CV.to, Math.min(1, dt * F.turnLag)).normalize();
    const f = CV.fwd, across = Math.sqrt(Math.max(0, 1 - (f.x * inx + f.z * inz) ** 2)), tall = c.aspect < 0.9 ? 1.3 : 1, big = Math.pow(Math.max(1, (w.H || 1) / 2.4), 0.35), tube = b.barrel > 0 ? 1 : 0;
    const back = (tube ? F.tubeBack : F.back) * 1.25 * tall * big, out = (tube ? 0.5 : F.out * 1.05 * big) * across;
    CV.to.set(-f.x * back + inx * out, (tube ? 0.75 : F.up * 1.25 * big) + (b.phase === "air" ? 0.6 : 0) + (tall > 1 ? 0.6 : 0), -f.z * back + inz * out);
    if (!CV.set) CV.off.copy(CV.to), (CV.set = true);
    CV.off.lerp(CV.to, 1 - Math.exp(-dt * F.lag));
    CV.at.set(b.x + CV.off.x, b.y + CV.off.y, b.z + CV.off.z);
    CV.at.y = Math.max(CV.at.y, ocean.surfaceAt(CV.at.x, CV.at.z) + 0.75);
    const k = smooth(0, 1, CV.k);
    c.position.lerp(CV.at, k);
    CV.to.copy(meta.cam.state.focus).lerp(CV.at.set(b.x + f.x * F.ahead * 1.2 * big, b.y + 1.05, b.z + f.z * F.ahead * 1.2 * big), k);
    c.lookAt(CV.to);
    CV.roll += ((reduced ? 0 : -b.lean * F.roll * (b.phase === "ride" ? 1 : 0.4)) - CV.roll) * Math.min(1, dt * 4);
    c.rotateZ(CV.roll * k);
    const fov = c.fov + (pin(F.fov + Math.max(0, V - 4) * F.fovV * 1.4, F.fov, F.fovMax) + (tall > 1 ? 8 : 0) - c.fov) * k;
    if (Math.abs(c.fov - fov) > 0.05) (c.fov = fov), c.updateProjectionMatrix();
    return true;
  }

  // --- every frame ------------------------------------------------------------------------------------------------------
  const cam = new THREE.Vector3(), CW = {}, CQ = {};
  const api = {
    breaks,
    board,
    boards,
    get held() {
      return held;
    },
    get mode() {
      return mode;
    },
    /** The surf's clock (s): the server's, as the waves use it. */
    get t() {
      return tNow;
    },
    /** Tests: s after the next set's biggest wave set off (at the break nearest you), or null to go back to the clock. */
    toSet(tau = null) {
      if (tau == null) return void (shift = 0);
      const B = active ?? breaks[0], t0 = now(), ws = cycleWaves(B, Math.floor(t0 / B.T.cycle) + 1);
      const big = ws.reduce((a, w) => (w.H > a.H ? w : a), ws[0]);
      shift = big.at + tau - t0;
    },
    pickUp,
    putDown,
    goTo,
    open,
    seaAt,
    /** Warps to break i's beach with a board in hand (tests). */
    start(i = 0) {
      const B = breaks[i];
      goTo(B);
      const bd = boards.find((x) => x.B === B && !x.taken);
      if (bd && !held) pickUp(bd);
    },
    update(dt, t, reduced) {
      tNow = now() + shift;
      cam.copy(meta.camera.position);
      // each break's wash on its beach (3D sound: ambience.js)
      for (const B of breaks) (B.bed ??= bed("surf", { at: { ...centreOf(B), y: W0 }, ref: 18, rolloff: 0.8, range: 160 })).update(Math.min(1, B.size / 3));
      // the break nearest the camera gets the patch and the lip
      let best = null, bd = Infinity;
      for (const B of breaks) {
        const c = centreOf(B), d = Math.hypot(cam.x - c.x, cam.z - c.z);
        if (d < bd) (bd = d), (best = B);
      }
      const near = bd < 520 && cam.y < 260 ? best : null;
      if (near !== active) {
        active = near;
        patch.visible = Boolean(near);
        cut.b.set(near ? 1 : 0, PG.uHalf - 1.5, PG.sMin + 1.5, PG.sMax - 1.5);
        if (near) cut.a.set(cx, cz, near.theta, near.R), PG.setPeel(near.peel);
        lip.mesh.visible = lip.spray.visible = Boolean(near);
      }
      if (active) {
        surfUniforms(active, tNow, surfU.uSurfA.value, surfU.uSurfB.value, surfU.uSurfW.value);
        const lands = lip.update(active, wavesOf(active, tNow), W0, null, Math.min(dt, 0.1), reduced ? 0.25 : 1);
        // spray where the lip lands, and its roar
        sprayT -= dt;
        if (lands.length && sprayT <= 0) {
          sprayT = reduced ? 1.2 : 0.35;
          const q = lands[(Math.random() * lands.length) | 0];
          if ((q.x - cam.x) ** 2 + (q.z - cam.z) ** 2 < 180 * 180) {
            ocean.splash(q.x, q.z, Math.min(1, q.k / 2.5), reduced);
            if (Math.random() < 0.35) Chip.play("surfCrash", { k: Math.min(1, q.k / 3), at: { x: q.x, y: W0, z: q.z }, ref: 14, rolloff: 0.6, range: 180, id: "surf", secs: 2 }); // (where the lip lands: 3D sound)
          }
        }
      }
      // your board, you on it, your wetsuit
      const mo = avatar.motion;
      if (mode === "board") {
        const b = board.state, m = ride.mesh;
        const sNow = seaAt(b.x, b.z, tNow, {}), e = 0.5;
        const nx = seaAt(b.x + e, b.z, tNow, {}).y - seaAt(b.x - e, b.z, tNow, {}).y, nz = seaAt(b.x, b.z + e, tNow, {}).y - seaAt(b.x, b.z - e, tNow, {}).y;
        const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
        const pitch = b.phase === "air" ? Math.atan2(b.vy, Math.max(1, board.speed)) * 0.6 : -Math.atan2((nx * fx + nz * fz) / (2 * e), 1);
        const roll = b.phase === "ride" ? b.lean * Math.min(0.62, board.speed * 0.09) : Math.atan2((nx * fz - nz * fx) / (2 * e), 1) * 0.6;
        if (b.loose) {
          // wiped out: the board on its own, cartwheeling, then floating on its leash
          m.position.set(b.loose.x, b.loose.y + 0.02, b.loose.z);
          m.rotation.set(b.loose.pitch, b.loose.yaw, b.loose.roll, "YXZ");
        } else {
          m.position.set(b.x, (b.phase === "air" ? b.y : sNow.y) + 0.02 - (b.duck > 0.15 ? 0.8 : 0), b.z);
          m.rotation.set(pitch, b.yaw, roll, "YXZ");
        }
        const prone = b.phase === "paddle" || b.phase === "pop";
        // (wiped out: tumbling while it holds you under, then treading water as you pull the board back)
        const tumbling = b.phase === "wipe" && !b.surfaced, treading = b.phase === "wipe" && b.surfaced;
        mo.board = !prone && b.phase !== "wipe";
        mo.ski = prone || treading ? 0 : b.phase === "air" ? 2 : tumbling ? 3 : 1;
        mo.skiEdge = (b.phase === "ride" ? b.lean : ride.steer) * 0.9; // (into the turn)
        mo.skiTuck = b.barrel > 0 ? 1 : 0.25 + 0.6 * Math.abs(b.lean);
        mo.skiTumble = tumbling ? b.t * 7 : 0;
        mo.swim = prone ? 2 : treading ? 1 : 0;
        if (tumbling && Math.random() < dt * 6) ocean.bubbles?.(b.x, b.y + 0.3, b.z, 2, 0.4);
        if (avatar.skiRig) avatar.skiRig.visible = false; // (a board, not your skis)
        // the camera over the water, never inside a wave's face behind you
        if (!surfCam(dt, t, sNow, reduced)) {
          const c = meta.camera.position, sy = ocean.surfaceAt(c.x, c.z) + (b.phase === "paddle" ? 1.1 : 1.6);
          if (c.y < sy) (c.y = sy), meta.camera.lookAt(meta.cam.state.focus);
        }
      } else if (held && !held.carry.parent) avatar.root.add(held.carry);
      // too far from every break: the board goes back to its beach
      if (held && mode !== "board" && Math.hypot(player.pos.x - centreOf(held.bd.B).x, player.pos.z - centreOf(held.bd.B).z) > 700) putDown("🏄 You left the board on the beach.");
      drawWater(dt, reduced);
      drawOthers();
      drawFish(dt, t);
      poseReach(dt, reduced);
      // your rocket: lit on nitro
      ride.fire += ((ride.boost && mode === "board" ? 1 : 0) - ride.fire) * Math.min(1, dt * 8);
      if (ride.rocket && (ride.fire > 0.005 || ride.lit)) (burn(ride.rocket, ride.fire < 0.02 ? 0 : ride.fire, t, reduced), (ride.lit = ride.fire >= 0.02));
      // the cue: a wave coming at you while you're lying on the board (turn round, then paddle)
      const was = cue;
      cue = null;
      if (mode === "board" && board.state.phase === "paddle" && !board.state.ready) {
        const b = board.state, w = seaAt(b.x, b.z, tNow, CW), reach = Math.min(105, 42 * Math.max(1, (w.brk?.size ?? 0) / 5)); // (a giant's seen further off)
        for (let d = 3; d <= reach && !cue; d += 3) {
          const q = seaAt(b.x + w.nx * d, b.z + w.nz * d, tNow, CQ);
          // (paddle only once you're pointed at the shore: a wave takes a board pointed in, not one going across it; one
          // that's breaking or broken before it gets to you means you're inside the break: out past it is the lineup)
          if ((q.phase === 2 && q.p > 0.3) || q.phase === 3) cue = q.y0 > 0.6 ? "inside" : null;
          else if (q.phase === 1 && q.y0 > 0.9 && q.x > -2) cue = Math.sin(b.yaw) * -w.nx + Math.cos(b.yaw) * -w.nz > 0.5 ? "paddle" : "turn";
        }
      }
      if (cue === "turn" && was !== "turn" && was !== "paddle") Chip.play("surfSet");
      flashT = Math.max(0, flashT - dt);
      if (flashT === 0 && elFlash.classList.contains("is-on")) elFlash.classList.remove("is-on");
      drawHud();
    },
    stats: () => ({ breaks: breaks.length, active: active?.name ?? null, mode, phase: board.state.phase, speed: Math.round(board.speed * 10) / 10, ride: board.state.ride, best: P.meta3d?.surfBest ?? 0, held: held?.bd.kind ?? null }),
    /** Tests: the cue now ("turn" | "paddle" | null) and whether a hand's on the wall. */
    get cue() {
      return cue;
    },
    reach: (on) => (reach.btn = Boolean(on)),
    dispose() {
      free();
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      for (const B of breaks) B.bed?.stop();
      putDown();
      for (const m of marks) m?.remove?.();
      fan?.dispose();
      wake?.dispose();
      group.removeFromParent();
      el.remove();
    },
  };
  expose("metaSurf", api);
  return api;
}
