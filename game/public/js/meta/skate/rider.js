// You on a skateboard (Sendy Skate: /skate and the Universe's skate island). One rider, the same everywhere: the
// board's physics (physics.js) run as the player's ride (player.hooks.skate), your Sendling stood sideways on it and
// leaning with the ramp, the board drawn under your feet (scene.js, your look from deck.js), the trick keys, the combo
// and its score (tricks.js), the trick names as you do them, and stepping off and back on.
//
// Keys (meta/bindings.js "skate"): A D turn (in the air: spin; on a rail: balance), W push (down a ramp: pump; in the air:
// a frontflip), S brake (in the air: a backflip), Shift kick-push (one foot, a shove at a time), W W the rocket (nitro),
// Space crouch and let go to ollie (three quick taps on Skate Island: off the board and flying), J or C a flip
// trick, K a grab (held), I a grind (held, near a rail, ledge or coping), O a manual, E off the board and back on.
// The direction you hold as you press J, K or I picks the trick (tricks.js FLIP_DIRS, GRAB_DIRS, GRIND_DIRS); a second
// quick J doubles a flip; J and K together with the meter full throws a Sendy special.
import * as THREE from "three";
import { createBoard, poseOf, PHYS, RIDES } from "./physics.js";
import { createCombo, entryName, FLIPS, GRABS, GRINDS, MANUALS, SPECIALS } from "./tricks.js";
import { buildBoard, DECK_STAND } from "./scene.js";
import { createSkateWeight } from "./weight.js";
import { createKickup } from "./kickup.js";
import { loadLook } from "./deck.js";
import { padOwner } from "../door.js";
import { Menu } from "../menu.js";
import { takes } from "../bindings.js";
import { Chip } from "../sounds.js";
import { createSkateSound } from "./sound.js";
import { GRAB_POSE, holdOn, RIDE_LEAN, rideModel, rideName, RIDE_INFO, SPIN_OF, standOn, turnParts } from "./rides.js";
import { skateCode } from "./anim.js";
import { burn, nitroStep, NITRO } from "../rocket.js";
import { SEE } from "../../vr/see.js";

const NAME_OF = (id) => (FLIPS[id] ?? GRABS[id] ?? GRINDS[id] ?? MANUALS[id] ?? SPECIALS[id])?.name ?? id;
const typing = (t) => Boolean(t?.closest?.("input, textarea, select, [contenteditable]"));

const CSS = `
.sk-hud{position:fixed;left:50%;top:14%;transform:translateX(-50%);text-align:center;pointer-events:none;z-index:30;font-family:inherit;color:#f4f6f0;text-shadow:0 2px 6px rgba(0,0,0,.6)}
.sk-hud .sk-names{font-weight:800;font-size:max(var(--text-floor),clamp(14px,2.4vw,22px));max-width:80vw;line-height:1.25}
.sk-hud .sk-pts{font-weight:900;font-size:max(var(--text-floor),clamp(20px,3.6vw,34px));color:#c6f000}
.sk-hud .sk-pts small{font-size:.6em;color:#00e5ff;margin-left:.35em}
.sk-hud .sk-grade{font-weight:900;font-size:max(var(--text-floor),clamp(16px,2.8vw,26px));margin-top:4px;opacity:0;transition:opacity .2s}
.sk-hud .sk-grade.show{opacity:1}
.sk-hud .sk-grade.bad{color:#ff5a3c}.sk-hud .sk-grade.good{color:#9ee81f}.sk-hud .sk-grade.ok{color:#ffb340}
.sk-bar{position:fixed;right:14px;bottom:calc(env(safe-area-inset-bottom,0px) + 150px);width:170px;z-index:30;pointer-events:none;color:#f4f6f0;font-weight:700;font-size:max(var(--text-floor),13px);text-shadow:0 1px 3px rgba(0,0,0,.7)}
.sk-bar .sk-score{font-size:max(var(--text-floor),20px);font-weight:900;color:#f4f6f0}
.sk-bar .sk-meter{height:8px;border-radius:5px;background:rgba(31,18,56,.7);border:1px solid rgba(244,246,240,.35);overflow:hidden;margin-top:6px}
.sk-bar .sk-meter i{display:block;height:100%;width:0;background:linear-gradient(90deg,#9ee81f,#00e5ff);transition:width .2s}
.sk-bar .sk-meter.full i{background:linear-gradient(90deg,#ffb340,#c6f000)}
.sk-bar .sk-bal{height:6px;margin-top:8px;border-radius:4px;background:rgba(31,18,56,.7);position:relative;display:none}
.sk-bar .sk-bal.on{display:block}
.sk-bar .sk-bal b{position:absolute;top:-3px;width:4px;height:12px;border-radius:2px;background:#ffb340;left:50%}
.sk-touch{position:fixed;right:8px;bottom:calc(env(safe-area-inset-bottom,0px) + 152px);display:grid;grid-template-columns:repeat(2,60px);gap:8px;z-index:31}
.sk-touch button{width:60px;height:60px;padding:0;border-radius:50%;border:2px solid rgba(244,246,240,.6);background:rgba(31,18,56,.72);color:#f4f6f0;font-weight:800;font-size:max(var(--text-floor),12px);letter-spacing:-.02em;touch-action:none}
html:not(.sk-riding) :is(.sk-touch,.sk-bar){display:none !important}
html.sk-riding:has(.fun-hud) .sk-bar{right:226px}
html:has(.sk-touch:not([hidden])) .sk-bar{right:auto;left:10px;bottom:calc(env(safe-area-inset-bottom,0px) + 72px);width:min(170px,calc(100vw - 180px))}
html.sk-riding:has(.sk-bar:not([hidden])) :is(.meta-nitro,.meta-pound,.meta-nitro-gauge){display:none !important}
html.sk-riding:has(.sk-touch:not([hidden])) .meta-hint{display:none !important}
html.sk-riding:has(.sk-touch:not([hidden])) .meta-emotes{display:none !important}
@media (max-height:700px){html.sk-riding:has(.sk-touch:not([hidden])) .fun-hud{display:none !important}}
@media (pointer:fine) and (max-height:560px){
  .sk-bar{right:226px}
  html.sk-riding .fun-hud{display:none !important}
  html.sk-riding:has(.meta-hint.on) .meta-layer>.meta-prompt{visibility:hidden}
}
html.sk-riding:has(.sk-touch:not([hidden])) .meta-layer>.meta-prompt{position:fixed;left:auto;right:8px;margin:0;max-width:calc(100vw - 16px);bottom:calc(env(safe-area-inset-bottom,0px) + 288px)}
@media (orientation:landscape) and (max-height:560px){
  .sk-touch{bottom:calc(env(safe-area-inset-bottom,0px) + 76px)}
  html.sk-riding:has(.sk-touch:not([hidden])) .meta-layer>.meta-prompt{right:144px;max-width:calc(100vw - 340px);bottom:calc(env(safe-area-inset-bottom,0px) + 76px)}
  html:has(.sk-touch:not([hidden])) .sk-bar{bottom:calc(env(safe-area-inset-bottom,0px) + 12px)}
}
@media (max-height:380px){.sk-touch{gap:4px 8px;bottom:calc(env(safe-area-inset-bottom,0px) + 70px)}}
.sk-touch button.on{background:#9ee81f;color:#1f1238}
.sk-hud[hidden],.sk-bar[hidden],.sk-touch[hidden]{display:none}
.sk-bar .sk-rocket{height:6px;border-radius:4px;background:rgba(31,18,56,.7);border:1px solid rgba(244,246,240,.3);overflow:hidden;margin-top:6px}
.sk-bar .sk-rocket i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#ffb340,#ff5a3c)}
.sk-bar .sk-rocket.cool i{background:rgba(244,246,240,.45)}
.sk-send{position:fixed;left:50%;top:32%;width:min(94vw,760px);transform:translate(-50%,-50%) scale(.6);text-align:center;pointer-events:none;z-index:32;opacity:0;font-family:inherit;color:#f4f6f0}
.sk-send b{display:block;white-space:nowrap;font-weight:900;letter-spacing:.02em;font-size:max(var(--text-floor),clamp(40px,9vw,96px));line-height:.95;color:#c6f000;-webkit-text-stroke:2px #14170f;text-shadow:0 5px 0 #14170f,0 10px 22px rgba(0,0,0,.55)}
.sk-send .sk-send-name{display:block;font-weight:900;font-size:max(var(--text-floor),clamp(18px,3.6vw,36px));margin-top:.25em;line-height:1.15;text-wrap:balance;text-shadow:0 3px 0 #14170f,0 6px 14px rgba(0,0,0,.6)}
.sk-send .sk-send-pts{display:block;font-weight:900;font-size:max(var(--text-floor),clamp(24px,5vw,52px));color:#ffd23f;text-shadow:0 4px 0 #14170f,0 8px 18px rgba(0,0,0,.55)}
.sk-send.big b{color:#ffd23f}
.sk-send.go{animation:sk-send 2.1s cubic-bezier(.2,1.4,.4,1) forwards}
@keyframes sk-send{0%{opacity:0;transform:translate(-50%,-50%) scale(.4) rotate(-6deg)}12%{opacity:1;transform:translate(-50%,-50%) scale(1.12) rotate(2deg)}22%{transform:translate(-50%,-50%) scale(1) rotate(0)}78%{opacity:1;transform:translate(-50%,-56%) scale(1)}100%{opacity:0;transform:translate(-50%,-70%) scale(.92)}}
@media (prefers-reduced-motion:reduce){.sk-send.go{animation:sk-send-r 2.1s linear forwards}@keyframes sk-send-r{0%,85%{opacity:1;transform:translate(-50%,-50%)}100%{opacity:0;transform:translate(-50%,-50%)}}}
@media (prefers-reduced-motion:reduce){.sk-hud .sk-grade{transition:none}}
`;

/**
 * The rider. o: { meta, park, look?, onBanked?(r), onEvent?(e), canMount?(x, z) → bool, autoMount?: (x, z) → bool,
 * label?: "Sendy Skate" }. → { mount(x, z, ry, y?), dismount(), riding, board, combo, setLook(look), look, update(dt, t,
 * reduced), dispose() }.
 */
export function createRider({ meta, hud = null, park, look = loadLook(), onBanked = null, onEvent = null, autoMount = null, ownHud = true, fly = false, light = null }) {
  const { scene, player, avatar, controls, interact } = meta;
  const phone = matchMedia("(pointer: coarse)").matches;
  const board = createBoard(park);
  const combo = createCombo();
  const deck = buildBoard(look);
  let L = deck.setLook(look);
  deck.group.visible = false;
  scene.add(deck.group);
  const weight = createSkateWeight(scene); // how you carry yourself on it (weight.js)
  const kickup = createKickup(scene, { park, tier: meta.engine?.tier ?? 2, light }); // the dust and the sparks (kickup.js)
  // --- the ride: the board, a BMX or a scooter (rides.js), each its own physics (physics.js RIDES) ---------------------
  const RIDE_KEY = "sendy.skate.ride";
  let rideId = "board";
  try { const r = localStorage.getItem(RIDE_KEY); if (RIDES[r]) rideId = r; } catch {}
  board.setPhys(RIDES[rideId]);
  const vehicles = {}; // the BMX and the scooter, made the first time you pick them: a pivot (at your middle) round the model
  function vehicleOf(id) {
    if (id === "board") return null;
    if (!vehicles[id]) {
      const model = rideModel(id, 0);
      const pivot = new THREE.Group();
      pivot.name = `skate-${id}`;
      model.position.y = -0.6;
      pivot.add(model);
      pivot.visible = false;
      pivot.userData = { model, ...model.userData };
      scene.add(pivot);
      vehicles[id] = pivot;
    }
    return vehicles[id];
  }
  function showRide() {
    deck.group.visible = riding && rideId === "board";
    for (const [id, v] of Object.entries(vehicles)) v.visible = riding && id === rideId;
  }
  function clearJet() {
    const mo = avatar.motion;
    mo.jet = 0; mo.jetSeat = null; mo.jetStand = 0; mo.jetPose = null; mo.jetPoseK = 0; mo.touch = null;
  }
  const rideWatch = new Set();
  function setRide(id) {
    if (!RIDES[id] || id === rideId) return rideId;
    rideId = id;
    board.setPhys(RIDES[id]);
    vehicleOf(id);
    try { localStorage.setItem(RIDE_KEY, id); } catch {}
    if (id === "board") clearJet();
    showRide();
    onEvent?.({ type: "ride", ride: id });
    for (const fn of rideWatch) fn(id);
    return id;
  }
  const rideTrick = (name) => rideName(rideId, name);
  // a flip that turns the bars (on the board: a shove-it, the deck round flat), or the whole ride
  const spinOf = (id) => {
    const def = FLIPS[id] ?? SPECIALS[id];
    return rideId === "board" ? (def?.shove && !def.roll ? "bars" : "flip") : SPIN_OF(rideTrick(def?.name ?? "")) === "bars" ? "bars" : "flip";
  };
  // the rocket (W W, NITRO's burn and cool down): on the board under the tail, on a BMX or scooter behind the seat
  const rocketOf = () => (rideId === "board" ? deck.group.userData.rocket : vehicles[rideId]?.userData.rocket);
  let burning = false, kickT = 0, kickAnim = 0, jumpWas = false, taps = [];
  const KICK_EVERY = 0.55, KICK_LEN = 0.42;
  let riding = false;
  let lastStep = [];
  let lastSteer = 0; // (the carve's lean, read from the controls each step)
  const snd = createSkateSound();

  // --- the trick keys: J/C flip, K grab, I grind, O manual (and the pad's B, Y, RB, LB; the touch buttons) ----------
  const held = { grab: false, grind: false };
  let down = false; // (you crouch on it, in VR)
  const edge = { flip: false, grind: false, manual: false };
  const touchHeld = { grab: false, grind: false };
  const blocked = () => Menu.isOpen?.() || controls.held;
  function onKey(e) {
    if (!riding || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || blocked()) return;
    const down = e.type === "keydown";
    switch (e.code) {
      case "KeyJ": case "KeyC": if (down) edge.flip = true; break;
      case "KeyK": held.grab = down; break;
      case "KeyI": if (down && !held.grind) edge.grind = true; held.grind = down; break;
      case "KeyO": if (down) edge.manual = true; break;
      default: return;
    }
    e.preventDefault();
  }
  function onKeyUp(e) {
    if (e.code === "KeyK") held.grab = false;
    if (e.code === "KeyI") held.grind = false;
  }
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKeyUp);
  const offClaim = controls.claim?.("skate", takes("skate"), () => riding) ?? (() => {});
  const pad = { b: false, y: false, rb: false, lb: false };
  function readPad() {
    const gp = [...padOwner.read()].find((g) => g && g.connected);
    if (!gp) return;
    const b = (i) => Boolean(gp.buttons[i]?.pressed);
    const nb = b(1), ny = b(3), nrb = b(5), nlb = b(4);
    if (nb && !pad.b) edge.flip = true;
    if (nrb && !pad.rb) edge.grind = true;
    if (nlb && !pad.lb) edge.manual = true;
    pad.b = nb; pad.y = ny; pad.rb = nrb; pad.lb = nlb;
  }

  // --- the HUD: the trick names as they come, the combo's points, your score and the special meter --------------------
  let hudEl = null, barEl = null, touchEl = null, styleEl = null, sendEl = null;
  if (ownHud) {
    if (!document.getElementById("sk-css")) {
      styleEl = Object.assign(document.createElement("style"), { id: "sk-css", textContent: CSS });
      document.head.append(styleEl);
    }
    hudEl = document.createElement("div");
    hudEl.className = "sk-hud";
    hudEl.setAttribute("aria-live", "polite");
    hudEl.innerHTML = `<div class="sk-names"></div><div class="sk-pts"></div><div class="sk-grade"></div>`;
    sendEl = document.createElement("div");
    sendEl.className = "sk-send";
    sendEl.setAttribute("aria-live", "polite");
    barEl = document.createElement("div");
    barEl.className = "sk-bar";
    barEl.innerHTML = `<div>Score <span class="sk-score">0</span></div><div>Best combo <b class="sk-best">0</b></div><div class="sk-meter" title="Special meter: ${phone ? "Flip and Grab" : "J and K"} together when it's full"><i></i></div><div class="sk-rocket" title="Rocket: ${phone ? "double-tap forward" : "W W"}"><i></i></div><div class="sk-bal"><b></b></div>`;
    document.body.append(hudEl, barEl, sendEl);
    if (phone) {
      touchEl = document.createElement("div");
      touchEl.className = "sk-touch";
      touchEl.innerHTML = `<button type="button" data-k="flip" aria-label="Flip trick" data-tip="Flip trick">Flip</button><button type="button" data-k="grab" aria-label="Grab (hold)" data-tip="Grab (hold)">Grab</button><button type="button" data-k="grind" aria-label="Grind (hold)" data-tip="Grind (hold)">Grind</button><button type="button" data-k="manual" aria-label="Manual" data-tip="Manual">Manual</button>`;
      const press = (e, on) => {
        const k = e.target.closest("button")?.dataset.k;
        if (!k) return;
        e.preventDefault();
        if (k === "flip" && on) edge.flip = true;
        if (k === "manual" && on) edge.manual = true;
        if (k === "grind") { if (on && !touchHeld.grind) edge.grind = true; touchHeld.grind = on; }
        if (k === "grab") touchHeld.grab = on;
        e.target.closest("button").classList.toggle("on", on && (k === "grab" || k === "grind"));
      };
      touchEl.addEventListener("pointerdown", (e) => press(e, true));
      for (const t of ["pointerup", "pointercancel", "pointerleave"]) touchEl.addEventListener(t, (e) => press(e, false));
      document.body.append(touchEl);
    }
  }
  const $ = (sel) => hudEl?.querySelector(sel) ?? barEl?.querySelector(sel);
  let gradeT = 0, shownTotal = -1, shownNames = "";
  // what the bar shows (written only when it changes: a write lays the page out anew, and this runs in every frame)
  const bar = (sel) => barEl?.querySelector(sel), scoreEl = bar(".sk-score"), bestEl = bar(".sk-best"), meterEl = bar(".sk-meter"), rocketEl = bar(".sk-rocket"), balEl = bar(".sk-bal"), was = new Map();
  const show = (el, key, v, put) => was.get(key) !== v && (was.set(key, v), put(el, v));
  const words = (el, v) => (el.textContent = v), wide = (el, v) => (el.querySelector("i").style.width = v), on = (name) => (el, v) => el.classList.toggle(name, v);
  const FULL = on("full"), COOL = on("cool"), ON = on("on"), leans = (el, v) => (el.querySelector("b").style.left = v);
  function grade(text, kind) {
    const g = hudEl?.querySelector(".sk-grade");
    if (!g) return;
    g.textContent = text;
    g.className = `sk-grade show ${kind}`;
    gradeT = 1.6;
  }
  // a line banked: SEND IT! big in the middle, the tricks by name and the points
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function sendIt(r) {
    if (!sendEl) return;
    const names = (r.names ?? []).map(rideTrick);
    const shown = names.length > 4 ? [...names.slice(0, 3), `+${names.length - 3} more`] : names;
    const big = r.total >= 5000;
    sendEl.innerHTML = `<b>${big ? "FULL SEND!" : "SEND IT!"}</b><span class="sk-send-name">${esc(shown.join(" + ") || "Clean line")}</span><span class="sk-send-pts">+${r.total.toLocaleString("en-US")}</span>`;
    sendEl.className = `sk-send${big ? " big" : ""}`;
    void sendEl.offsetWidth; // (restart the pop)
    sendEl.classList.add("go");
    if (big) Chip.play("skSend");
  }
  function drawHud(dt) {
    if (!hudEl) return;
    if (gradeT > 0 && (gradeT -= dt) <= 0) hudEl.querySelector(".sk-grade").classList.remove("show");
    const pv = combo.preview(), open = combo.open();
    const names = open ? pv.names.slice(-6).map(rideTrick).join(" + ") : "";
    if (names !== shownNames) (shownNames = names), (hudEl.querySelector(".sk-names").textContent = names);
    const tot = open ? pv.total : 0;
    if (tot !== shownTotal) {
      shownTotal = tot;
      hudEl.querySelector(".sk-pts").innerHTML = open ? `${pv.base.toLocaleString("en-US")}<small>× ${pv.mult}</small>` : "";
    }
    if (combo.score !== was.get("points")) was.set("points", combo.score), words(scoreEl, combo.score.toLocaleString("en-US"));
    if (combo.best !== was.get("best")) was.set("best", combo.best), words(bestEl, combo.best.toLocaleString("en-US"));
    show(meterEl, "special", `${Math.round(combo.special * 100)}%`, wide), show(meterEl, "full", combo.special >= 1, FULL);
    const ps = player.state;
    show(rocketEl, "rocket", `${Math.round((ps.nitroT > 0 ? ps.nitroT / NITRO.burn : 1 - Math.min(1, (ps.coolT ?? 0) / NITRO.cool)) * 100)}%`, wide);
    show(rocketEl, "cool", !(ps.nitroT > 0) && (ps.coolT ?? 0) > 0, COOL);
    const S = board.state, up = S.phase === "grind" || Boolean(S.manual);
    show(balEl, "up", up, ON);
    if (up) show(balEl, "bal", `${(50 + (S.grind?.bal ?? S.manual?.bal ?? 0) * 48).toFixed(1)}%`, leans);
  }

  // --- the world's key hint (a keyboard): the board's keys while you ride, shown for a while the first time ---------------
  const BOARD_KEYS = `<kbd>W</kbd> roll · <kbd>Shift</kbd> kick-push · <kbd>W</kbd><kbd>W</kbd> rocket · <kbd>A</kbd><kbd>D</kbd> steer · <kbd>Space</kbd> ollie${fly ? " (×3 fly)" : ""} · <kbd>J</kbd> flip · <kbd>K</kbd> grab · <kbd>I</kbd> grind · <kbd>O</kbd> manual · <kbd>E</kbd> step off`;
  let worldKeys = null, hinted = false, hintTimer = 0;
  function boardKeys(on) {
    const h = phone ? null : document.querySelector(".meta-layer > .meta-hint");
    if (!h) return;
    if (on && worldKeys === null) (worldKeys = h.innerHTML), (h.innerHTML = BOARD_KEYS);
    else if (!on && worldKeys !== null) (h.innerHTML = worldKeys), (worldKeys = null);
    if (on && !hinted && hud?.hint) (hinted = true), hud.hint(true), (hintTimer = setTimeout(() => hud.hint(false), 10_000));
  }

  // --- the ride: the physics as the player's hook ---------------------------------------------------------------------
  function mount(x, z, ry, y = null) {
    board.place(x, z, ry, y);
    riding = true;
    document.documentElement.classList.add("sk-riding"); // (the CSS above: the board's buttons and keys, not the world's)
    boardKeys(true);
    vehicleOf(rideId);
    showRide();
    player.vel?.set(0, 0, 0);
    if (avatar?.skiRig) avatar.skiRig.visible = false;
    onEvent?.({ type: "mount" });
  }
  function dismount() {
    if (!riding) return;
    riding = false;
    document.documentElement.classList.remove("sk-riding");
    boardKeys(false);
    const S = board.state;
    combo.feed([{ type: "bank" }], 0);
    const mo = avatar.motion;
    mo.board = false;
    mo.ski = 0;
    mo.skiFlip = 0;
    player.state.ride = 0;
    if (avatar.root) { avatar.root.rotation.x = 0; avatar.root.rotation.z = 0; }
    // the board under your arm: on the ground where you stood
    const g = park.surface(S.x, S.z, {});
    player.pos.set(S.x, Math.max(g.h, 0) + 0.05, S.z);
    player.vel.set(0, 0, 0);
    leaveRide();
    onEvent?.({ type: "dismount" });
  }
  function leaveRide() {
    clearJet();
    avatar.motion.boardKick = 0;
    weight.off(avatar.motion);
    Object.assign(avatar.motion, { frame: null, hips: null, skiTumble: 0 });
    kickup.gone("you");
    tilted = false;
    burning = false;
    burn(rocketOf(), 0);
    showRide();
  }
  // three quick taps of Space (Skate Island): off the board and away on your rocket, carrying the board's speed
  function flyOff() {
    const S = board.state, v = [S.vx, S.vy, S.vz], at = [player.pos.x, player.pos.y, player.pos.z];
    riding = false;
    document.documentElement.classList.remove("sk-riding");
    boardKeys(false);
    combo.feed([{ type: "bank" }], 0);
    const mo = avatar.motion;
    mo.board = false; mo.ski = 0; mo.skiFlip = 0;
    player.state.ride = 0;
    if (avatar.root) { avatar.root.rotation.x = 0; avatar.root.rotation.z = 0; }
    leaveRide();
    player.pos.set(at[0], at[1] + 0.3, at[2]);
    player.vel.set(v[0], Math.max(v[1], 0) + 4, v[2]);
    player.fly(true);
    Chip.play("skBig");
    onEvent?.({ type: "dismount", fly: true });
  }
  player.hooks.skate = (dt, input) => {
    if (!riding) {
      if (autoMount && !player.flying && autoMount(player.pos.x, player.pos.z)) mount(player.pos.x, player.pos.z, player.state.yaw);
      else return false;
    }
    readPad();
    board.state.special = combo.special;
    // Space three times quick (Skate Island): fly off the board
    const jh = Boolean(input.jumpHeld), now = performance.now() / 1000;
    if (jh && !jumpWas) {
      taps = taps.filter((t0) => now - t0 < 0.8);
      taps.push(now);
      if (fly && taps.length >= 3 && board.state.phase !== "bail") {
        jumpWas = jh;
        taps = [];
        flyOff();
        return false;
      }
    }
    jumpWas = jh;
    // Shift: a kick-push, one foot down and back, a shove every KICK_EVERY while it's held
    kickT = Math.max(0, kickT - dt);
    const S0 = board.state;
    // (in VR, vr/body.js: you lean to turn, a crouch loads the ollie, up out of it fast pops it and up slowly doesn't; an arm
    // swept back is your foot's shove, and a hand by your feet in the air has hold of the board)
    const B = SEE.body, sprung = Boolean(B?.risen(0.45)), was = down;
    down = Boolean(B) && !sprung && B.low > (was ? 0.15 : 0.35);
    const steer = B ? Math.max(-1, Math.min(1, input.move.x + B.steer)) : input.move.x, hold = Boolean(B?.reach) && S0.phase === "air";
    if (hold) edge.manual = false;
    const kick = (Boolean(input.runNow) || Boolean(B?.shoved())) && kickT <= 0 && S0.phase === "ride" && S0.crouch === 0 && !S0.manual;
    if (kick) kickT = KICK_EVERY;
    // W W: the rocket
    burning = nitroStep(player.state, input, dt, meta.bus, player.pos);
    const inp = {
      kick,
      nitro: burning,
      steer: -steer, // (yours is + to the right; the board's turns, spins and balance count the way its yaw does)
      push: input.move.y,
      run: false,
      jumpHeld: Boolean(input.jumpHeld) || down,
      eased: was && !down && !sprung,
      dirX: input.move.x,
      dirY: input.move.y,
      flip: edge.flip,
      grab: held.grab || pad.y || touchHeld.grab || hold,
      grind: held.grind || (pad.rb && !hold) || touchHeld.grind,
      grindTap: edge.grind,
      manual: edge.manual,
    };
    edge.flip = edge.grind = edge.manual = false;
    input.jump = false;
    lastSteer = steer;
    const evs = board.step(Math.min(dt, 0.05), inp);
    lastStep = evs;
    for (const e of evs) said(e);
    for (const r of combo.feed(evs, dt)) {
      if (r.type === "banked") { sendIt(r); Chip.play(r.total >= 5000 ? "skBig" : "skTrick"); onBanked?.(r); }
      else if (r.type === "dropped") grade(`Bailed: ${r.why}`, "bad");
    }
    const S = board.state, s = player.state;
    // your feet on the deck: up off the board along the ground's normal (on a wall, out from it)
    // (a BMX or scooter turns under you about its own wheels, so you're straight up from them; tumbling, you're on the ground)
    const bmx = rideId !== "board" && S.phase !== "bail";
    const n = bmx || S.phase === "air" || S.phase === "bail" ? [0, 1, 0] : S.n;
    const up = bmx ? vehicles[rideId]?.userData.seat.y ?? DECK_STAND : DECK_STAND;
    player.pos.set(S.x + n[0] * up, S.y + n[1] * up, S.z + n[2] * up);
    player.vel.set(S.vx, S.vy, S.vz);
    s.yaw = S.yaw;
    s.speed = board.speed;
    s.grounded = s.flying = s.floating = false;
    s.swim = 0;
    s.airTime = 0;
    s.jumps = 0;
    // what the others see: your ride and what you're doing on it (skate/anim.js; others.js draws it)
    s.ride = skateCode(rideId, S, { nitro: burning, spin: S.air?.flip ? spinOf(S.air.flip.id) : null, hold: S.air?.grab ? GRAB_POSE[S.air.grab.id] : null });
    return true;
  };
  function said(e) {
    onEvent?.(e);
    switch (e.type) {
      case "air":
        if (e.how === "ollie" || e.how === "nollie") Chip.play("skPop");
        break;
      case "land":
        Chip.play(e.quality === "sketchy" ? "skSketch" : "skLand");
        avatar.squash?.((e.quality === "sketchy" ? 0.55 : 0.35) * (rideId === "board" ? 0.45 : 1)); // (on the board the knees take it: weight.js)
        kickup.land(board.state, e.quality === "sketchy" ? 1.6 : 1);
        if (e.quality === "perfect") grade("Perfect!", "good");
        else if (e.quality === "sketchy") grade("Sketchy", "ok");
        break;
      case "start":
        if (e.key === "grind") Chip.play("skGrind");
        break;
      case "special":
        grade(`${SPECIALS[e.id]?.name ?? "Special"}!`, "good");
        break;
      case "bail":
        Chip.play("skBail");
        break;
      case "kick":
        kickAnim = KICK_LEN;
        Chip.play("skKick");
        break;
      default:
        break;
    }
  }

  // E: off the board, and back on it (interact.js: on the board E is its way off)
  const vE = new THREE.Vector3();
  const offE = interact?.add({
    id: "skate:board",
    at: () => vE.set(player.pos.x, player.pos.y, player.pos.z),
    radius: 3,
    verb: "Step off",
    label: "your ride",
    priority: 6,
    leave: () => riding,
    enabled: () => riding && board.state.phase !== "air" && board.state.phase !== "grind",
    onInteract: () => dismount(),
  });
  const offOn = interact?.add({
    id: "skate:hop",
    at: () => vE.set(player.pos.x, player.pos.y, player.pos.z),
    radius: 3,
    verb: "Hop on",
    label: "your skateboard",
    priority: 0.5,
    enabled: () => !riding && !player.flying && !player.state.swim && park.inside(player.pos.x, player.pos.z),
    onInteract: () => mount(player.pos.x, player.pos.z, player.state.yaw),
  });

  // --- the drawing: the board under you, you on it --------------------------------------------------------------------
  const qBoard = new THREE.Quaternion(), mBasis = new THREE.Matrix4(), vF = new THREE.Vector3(), vU = new THREE.Vector3(), vR = new THREE.Vector3();
  const qFlip = new THREE.Quaternion(), eFlip = new THREE.Euler();
  const UP = new THREE.Vector3(0, 1, 0), eAir = new THREE.Euler(0, 0, 0, "YXZ"), qYaw = new THREE.Quaternion(), qTilt = new THREE.Quaternion(), qWant = new THREE.Quaternion(), qInv = new THREE.Quaternion();
  const at = new THREE.Vector3(), over = new THREE.Vector3(), frame = new THREE.Quaternion(), tumbled = new THREE.Vector3(), now = {};
  let fell = 0, tilted = false;
  const MIDDLE = 0.8; // m over the wheels: what a flip goes round
  function update(dt, t, reduced) {
    drawHud(dt);
    kickup.update(t);
    if (!riding) return void snd.stop();
    const S = board.state, P = poseOf(S), mo = avatar.motion, air = S.phase === "air", A = S.air;
    snd.ride({ speed: board.speed, grind: S.phase === "grind", air: air || S.phase === "bail", rough: Boolean(S.rough || S.lawn) });
    kickup.ride("you", S, board.speed, { ride: rideId, burning, dt, reduced });
    const G = deck.group;
    kickAnim = Math.max(0, kickAnim - dt);
    burn(rocketOf(), burning ? 1 : 0, t, reduced);
    if (avatar.skiRig) avatar.skiRig.visible = false;
    if (avatar.root) avatar.root.rotation.order = "YXZ";
    at.set(S.x, S.y, S.z);
    if (S.phase === "bail") {
      // off it: the board where it's rolling, you over and over beside it, slower and slower, and up on your feet
      const l = S.bail?.loose, u = Math.min(1, (S.bail?.t ?? 0) / PHYS.bailT), turn = Math.PI * 2 * (fell > 6 ? 2 : 1) * (1 - (1 - u) ** 2.2);
      if (l) {
        G.position.set(l.x, l.y, l.z);
        G.rotation.set(l.roll ?? 0, (l.rot ?? 0) + S.yaw, l.spin * 0.05 * (S.bail.t ?? 0), "YXZ");
      }
      weight.off(mo);
      Object.assign(mo, { board: false, ski: 3, skiEdge: 0, skiTuck: 0.4, skiFlip: 0, boardKick: 0, skiTumble: reduced ? 0 : turn, frame: null });
      mo.hips = tumbled.set(0, reduced ? 0 : -0.5 * Math.abs(Math.sin(turn)), 0); // (rolling on the ground, not over it)
      if (avatar.root) avatar.root.rotation.x = avatar.root.rotation.z = 0;
      tilted = false;
      if (rideId !== "board") drawRide(dt, S, P, mo, reduced);
      return;
    }
    if (mo.hips === tumbled) mo.hips = null;
    // on the ground (a wall too): its forward is the board's nose in the ground's plane, its up the ground's normal
    if (!air) {
      vU.set(S.n[0], S.n[1], S.n[2]);
      vF.set(S.d[0], S.d[1], S.d[2]);
      vR.crossVectors(vU, vF).normalize();
      vF.crossVectors(vR, vU).normalize();
      qBoard.setFromRotationMatrix(mBasis.makeBasis(vR, vU, vF));
    }
    mo.skiTumble = 0;
    if (rideId !== "board") {
      weight.off(mo);
      mo.frame = null;
      Object.assign(mo, { board: true, ski: air ? 2 : 1, boardKick: 0, skiEdge: 0, skiTuck: air ? 0.55 : P.crouch * 0.8, skiFlip: air ? -(A?.pitch ?? 0) : 0 });
      return drawRide(dt, S, P, mo, reduced);
    }
    // the board's tilt out of its heading: eased over a lip into the air and onto the landing, so nothing snaps
    qYaw.setFromAxisAngle(UP, S.yaw);
    if (air) qWant.setFromEuler(eAir.set(-P.pitch, 0, 0));
    else qWant.copy(qInv.copy(qYaw).invert()).multiply(qBoard);
    if (!tilted) qTilt.copy(qWant), (tilted = true);
    else qTilt.slerp(qWant, 1 - Math.exp(-dt * (air ? 9 : 26)));
    frame.copy(qYaw).multiply(qTilt);
    // a flip of you and the board together goes round your middle
    over.set(0, 0, 0);
    if (air && A?.pitch) {
      vU.set(0, MIDDLE, 0).applyQuaternion(frame);
      frame.multiply(qFlip.setFromEuler(eFlip.set(-A.pitch, 0, 0)));
      over.copy(vU).sub(vR.set(0, MIDDLE, 0).applyQuaternion(frame));
      at.add(over);
    }
    if (air) fell = Math.max(0, -S.vy);
    now.at = now.P = at, now.q = now.Q = frame;
    now.speed = board.speed, now.phase = air ? "air" : S.phase === "grind" ? "grind" : S.manual ? "manual" : "ride";
    now.crouch = P.crouch, now.t = A?.t ?? 0, now.pop = air && (A?.how === "ollie" || A?.how === "nollie") && !A?.vert;
    const flip = air ? A?.flip : null, spin = now.spin ??= { k: 0, roll: 0 };
    now.flip = flip ? ((spin.k = flip.t / (flip.dur || 1)), (spin.roll = (FLIPS[flip.id] ?? SPECIALS[flip.id])?.roll ?? 0), spin) : null;
    now.grab = air ? A?.grab?.id ?? null : null, now.grind = S.grind?.id ?? null, now.nose = S.manual?.id === "noseManual";
    now.bal = S.grind?.bal ?? S.manual?.bal ?? 0, now.kick = kickAnim > 0 ? 1 - kickAnim / KICK_LEN : 0, now.hard = air ? 0 : fell * Math.max(0, S.n[1]);
    weight.step(now, dt, t, reduced);
    if (!air) fell = 0;
    G.position.copy(weight.stand.position);
    G.quaternion.copy(weight.stand.quaternion);
    if (flip) {
      // the trick, drawn big: it floats up under your feet and round into the catch
      G.position.y += weight.float;
      G.quaternion.multiply(qFlip.setFromEuler(eAir.set(P.flipPitch * Math.PI * 2, P.flipShove * Math.PI * 2, P.flipRoll * Math.PI * 2)));
    }
    Object.assign(mo, { board: true, ski: air ? 2 : 1, skiEdge: 0, skiFlip: 0, frame });
    weight.wear(mo, now);
    if (over.lengthSq()) mo.hips.add(over.applyQuaternion(qInv.copy(frame).invert()));
    avatar.root?.quaternion.copy(frame);
  }
  // a BMX or a scooter under you: the board's own pose (flips become whips and bar spins), you stood up on it
  const eV = new THREE.Euler(0, 0, 0, "YXZ"), qV = new THREE.Quaternion(), vUp = new THREE.Vector3();
  function drawRide(dt, S, P, mo, reduced) {
    const V = vehicles[rideId];
    if (!V) return;
    const ud = V.userData, G = deck.group;
    G.visible = false;
    V.visible = true;
    const air = S.phase === "air", A = S.air;
    if (S.phase === "bail") {
      // off it: it lies where it fell
      const l = S.bail?.loose;
      if (l) V.position.set(l.x, l.y + 0.12, l.z), V.rotation.set(0, (l.rot ?? 0) + S.yaw, 1.42, "YXZ");
      clearJet();
      return;
    }
    if (air) qV.setFromEuler(eV.set(-(P.pitch + (A?.pitch ?? 0)), S.yaw, 0));
    else {
      qV.copy(qBoard);
      if (S.manual) qV.multiply(qFlip.setFromEuler(eFlip.set(S.manual.id === "noseManual" ? 0.3 : -0.38, 0, 0)));
    }
    V.quaternion.copy(qV);
    V.position.set(S.x, S.y, S.z).add(vUp.set(0, 0.6, 0).applyQuaternion(qV));
    // flips: the whole frame round the head tube (a whip) or the bars (a spin), as many turns as the trick
    let whip = 0, bars = 0;
    if (air && A?.flip) {
      const def = FLIPS[A.flip.id] ?? SPECIALS[A.flip.id], k = Math.min(1, A.flip.t / (A.flip.dur || 1));
      const turns = def ? Math.max(Math.abs(def.roll ?? 0), Math.abs(def.shove ?? 0), Math.abs(def.pitch ?? 0), 1) : 1;
      const a = turns * Math.PI * 2 * k * (def && (def.roll ?? 0) + (def.shove ?? 0) < 0 ? -1 : 1);
      if (spinOf(A.flip.id) === "bars") bars = a; else whip = a;
    }
    const steer = Math.max(-1, Math.min(1, lastSteer));
    turnParts(ud, { whip, bars, steer: air ? 0 : steer, roll: (board.speed / ((ud.R ?? 0.25) * V.userData.model.scale.x)) * dt * (S.sp < 0 ? -1 : 1), pedal: !air && board.speed > 0.3 });
    // you: up on the pedals or the deck, over the bars, turned with it (its turn, your heading out of it)
    qV.premultiply(qFlip.setFromAxisAngle(vUp.set(0, 1, 0), -S.yaw));
    const hold = air && A?.grab ? GRAB_POSE[A.grab.id] ?? "superman" : null;
    holdOn(mo, ud, { whip, bars, hold });
    standOn(mo, ud.seat, qV, { air, hold, lean: RIDE_LEAN[rideId] + P.crouch * 0.35 + Math.min(1, board.speed / 12) * 0.12, steer, dt, reduced });
    if (avatar.root) { avatar.root.rotation.x = 0; avatar.root.rotation.z = 0; }
  }

  return {
    mount,
    dismount,
    get riding() { return riding; },
    kickup,
    /** Show or hide the trick HUD (the Universe's island hides it away from the park). */
    showHud(on) {
      for (const el of [hudEl, barEl, touchEl]) if (el) el.hidden = !on;
    },
    board,
    combo,
    get look() { return L; },
    setLook(l) { L = deck.setLook(l); return L; },
    /** The ride: "board", "bmx" or "scooter" (rides.js RIDE_INFO); setRide switches it (riding or not). */
    get ride() { return rideId; },
    setRide,
    rides: RIDE_INFO,
    /** fn(ride) whenever the ride changes (the card's Ride button). → stop() */
    watchRide(fn) { rideWatch.add(fn); return () => rideWatch.delete(fn); },
    update,
    lastEvents: () => lastStep,
    nameOf: (e) => entryName(e) ?? NAME_OF(e.id),
    dispose() {
      dismount();
      clearTimeout(hintTimer);
      snd.stop();
      player.hooks.skate = null;
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKeyUp);
      offClaim();
      offE?.();
      offOn?.();
      scene.remove(deck.group);
      deck.dispose();
      weight.dispose();
      kickup.dispose();
      for (const v of Object.values(vehicles)) { scene.remove(v); v.traverse((o) => o.geometry?.dispose()); }
      sendEl?.remove();
      hudEl?.remove();
      barEl?.remove();
      touchEl?.remove();
      styleEl?.remove();
      if (avatar.root) { avatar.root.rotation.x = 0; avatar.root.rotation.z = 0; avatar.root.rotation.order = "XYZ"; }
    },
  };
}
