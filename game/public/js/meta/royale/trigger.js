// Aiming and shooting at the same time, on every device (owner, 2026-12-23), shared by the island (game.js) and the
// Arenas (arena-game.js): everything that pulls the trigger or brings the sights up, in one place.
//
//   mouse       left shoots, right (held) aims, both at once: read from mousedown/mouseup, since a browser sends
//               `pointerdown` for the first button only (a left press under a held right never came through)
//   trackpad    F shoots (held) and Q brings the sights up or down, so a finger is free to aim
//   gamepad     RT shoots, LT aims (held), Y and LB change weapon, X reloads when there's nothing here to use, and the
//               D-pad's left and right are the mode's own (healing on the island)
//   touch       🔫 on both sides (either one aims too: drag it), the aim stick, 🎯 the sights, and AUTO: with it on (it
//               is, until you turn it off) the gun fires by itself while your crosshair is on a foe you can see, in
//               its range, by the server's own hit test (trace.js bodyHit): your thumb only has to aim
//
// A trigger still held after a reload or a change of weapon goes on firing an automatic.
import { SEE as VR } from "../../vr/see.js";
import { shotGap } from "./arsenal.js";
import { createAimStick } from "./aimstick.js";
import { bodyHit } from "./trace.js";

const AUTO_KEY = "sendy.royale.autofire";
const SEE = 0.08, KEEP = 0.12; // s the crosshair is on a foe before AUTO fires; s it goes on after they slip off it
const SEMI = 0.2; // s between AUTO's shots from a gun that fires once a press (a person's quick finger)
const PAD = { reload: 2, next: 3, prev: 4, sights: 6, shoot: 7, left: 14, right: 15 }; // (the standard mapping)
const EYE = 1.5;

/** Is the crosshair (a ray: origin, dir) on one of these foes, near enough for the gun G, in plain sight? */
export function onFoe({ origin, dir }, foes, G, me, clear = () => true) {
  const reach = G.falloff[1] > 1 ? G.falloff[1] : 60, eye = { x: me.x, y: me.y + EYE, z: me.z };
  for (const f of foes) {
    const p = f.r?.e?.root?.position ?? { x: f.x, y: f.y - 1.1, z: f.z }; // (where they're drawn now: their feet)
    if (Math.hypot(p.x - me.x, p.z - me.z) > reach) continue;
    if (bodyHit(origin, dir, reach + 12, p) && clear(eye, { x: p.x, y: p.y + 1.1, z: p.z })) return true;
  }
  return false;
}
/** Which guns AUTO fires: not a rocket's or a grenade's, and a sniper's only with the scope up. */
export const autoFires = (G, ads) => Boolean(G) && G.cls !== "launcher" && (G.cls !== "sniper" || ads);

/**
 * meta, S (the mode's state: trigger, ads, burstLeft, nextShot, me), W (trace.js worldOf), layer;
 * fight() can you shoot now · gun() the gun in hand · foes() those you can see · fire(now) one try at a shot ·
 * press() a fresh pull of the trigger · reload() · cycle(±1) the next weapon · pads { left, right } · extra: the mode's
 * own touch buttons after these · hint() may the "click to aim" line show.
 */
export function createTrigger({ meta, S, W, layer, fight, gun, foes, fire, press = () => {}, reload, cycle, pads = {}, extra = [], hint = () => true }) {
  const st = meta.controls?.state ?? {}, coarse = matchMedia("(pointer: coarse)");
  const canvas = meta.engine?.renderer?.domElement ?? document.querySelector("canvas");
  const held = new Set(), sights = new Set(); // what holds the trigger, the sights: mouse, key, touch, touch2, pad
  let toggled = false, auto = true, autoOn = false, seen = 0, lost = 0, semiAt = 0, was = [], fought = null, extraOn = null;
  try { auto = localStorage.getItem(AUTO_KEY) !== "off"; } catch {}
  const now = () => performance.now() / 1000;

  const down = (src) => {
    if (!fight()) return;
    held.add(src);
    autoOn = false;
    press();
    S.trigger = true;
    fire(now());
  };
  const up = (src) => { if (held.delete(src) && !held.size) S.trigger = false; }; // (a burst begun is fired out, as the server does)
  const aim = () => {
    S.ads = fight() && (toggled || sights.size > 0);
    const b = kit?.buttons[2];
    if (b && b.classList.contains("on") !== S.ads) b.classList.toggle("on", S.ads), b.setAttribute("aria-pressed", String(S.ads));
  };
  const flip = () => ((toggled = !S.ads), aim());
  /** Everything let go (out of the fight, the window left). */
  function reset() {
    held.clear();
    sights.clear();
    toggled = autoOn = false;
    seen = lost = 0;
    S.trigger = false;
    aim();
  }

  // ---- the mouse ----
  let mouse = true; // (a finger's tap is followed by mouse events of its own: those aren't clicks)
  const onPointer = (e) => (mouse = !e.pointerType || e.pointerType === "mouse");
  const onDown = (e) => {
    if (!mouse || !meta.cam.aiming) return; // (a click on the world fires, the mouse locked or not)
    if (e.button === 0) down("mouse");
    else if (e.button === 2 && fight()) sights.add("mouse"), aim();
  };
  const onUp = (e) => {
    if (e.button === 0) up("mouse");
    else if (e.button === 2 && sights.delete("mouse")) (toggled = false), aim();
  };
  const onMove = (e) => { if (held.has("mouse") && !(e.buttons & 1)) up("mouse"); }; // (let go outside the window)
  const noMenu = (e) => fight() && e.preventDefault();
  // ---- the keys ----
  const mine = (e) => !(e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? "")) && (meta.controls?.live ?? true);
  const onKey = (e) => {
    if (!mine(e)) return;
    if (e.code === "KeyF") down("key");
    else if (e.code === "KeyQ" && fight()) flip();
  };
  const onKeyUp = (e) => { if (e.code === "KeyF") up("key"); };
  addEventListener("pointerdown", onPointer, true);
  canvas?.addEventListener("mousedown", onDown);
  canvas?.addEventListener("contextmenu", noMenu);
  addEventListener("mouseup", onUp);
  addEventListener("mousemove", onMove);
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKeyUp);
  addEventListener("blur", reset);

  // ---- the touch buttons (css/royale.css places them) and the aim stick ----
  const shoot = (src) => ({ glyph: "🔫", label: "Shoot (hold)", tip: "Shoot: hold it, and drag to aim as you fire", down: (e) => (down(src), e?.type === "click" && setTimeout(() => up(src), 160)), up: () => up(src) });
  const kit = meta.controls?.modeButtons?.([
    { cls: "ry-t ry-t-fire", ...shoot("touch") },
    { cls: "ry-t ry-t-fire2", ...shoot("touch2"), label: "Shoot, left hand (hold)" },
    { cls: "ry-t ry-t-aim", glyph: "🎯", label: "Aim down the sights", tip: "Aim down the sights: on or off", down: () => flip() },
    { cls: "ry-t ry-t-auto", glyph: "AUTO", label: "Auto fire", tip: "Auto fire: shoots by itself while your crosshair is on a foe", down: () => setAuto(!auto) },
    { cls: "ry-t ry-t-reload", glyph: "🔄", label: "Reload", tip: "Reload (R)", down: () => reload() },
    ...extra,
  ]) ?? null;
  const MAIN = 5;
  const stick = kit ? createAimStick({ layer: document.querySelector(".meta-touch") ?? layer, fire: kit.buttons.slice(0, 2) }) : null;
  function setAuto(on) {
    auto = on;
    autoOn = false;
    if (!held.size) S.trigger = false;
    try { localStorage.setItem(AUTO_KEY, on ? "on" : "off"); } catch {}
    const b = kit?.buttons[3];
    b?.classList.toggle("on", on);
    b?.setAttribute("aria-pressed", String(on));
  }
  setAuto(auto);
  kit?.buttons[2].setAttribute("aria-pressed", "false");

  // a mouse or a trackpad: one click takes the pointer, and the view follows it from then on (Esc lets it go)
  const line = Object.assign(document.createElement("p"), { className: "ry-aimhint", hidden: true, textContent: "Click to aim · F shoots too · Q aims down the sights" });
  layer.append(line);

  function padStep() {
    const b = st.padB ?? [], edge = (i) => b[i] && !was[i], let_go = (i) => was[i] && !b[i];
    if (edge(PAD.shoot)) down("pad");
    if (let_go(PAD.shoot)) up("pad");
    if (edge(PAD.sights) && fight()) sights.add("pad"), aim();
    if (let_go(PAD.sights) && sights.delete("pad")) (toggled = false), aim();
    if (fight()) {
      if (edge(PAD.next)) cycle?.(1);
      if (edge(PAD.prev)) cycle?.(-1);
      if (edge(PAD.reload) && !meta.interact?.current) reload();
      if (edge(PAD.left)) pads.left?.();
      if (edge(PAD.right)) pads.right?.();
    }
    was = b;
  }
  function autoStep(dt, t, G) {
    const can = auto && touch() && !held.size && meta.cam.aiming && !S.me.using && !(S.me.reload > 0) && autoFires(G, S.ads);
    if (can && onFoe(meta.cam.aim(), foes(), G, meta.player.pos, (a, b) => W.clear(a, b))) (seen += dt), (lost = 0);
    else if (!can || (lost += dt) > KEEP) seen = 0;
    const on = seen >= SEE;
    if (autoOn && !on && !held.size) S.trigger = false;
    autoOn = on;
    if (!on || t < semiAt) return;
    S.trigger = true;
    if (G.auto || t < S.nextShot) return; // (the mode's own frame fires an automatic; a single waits its turn)
    fire(t);
    semiAt = t + Math.max(SEMI, shotGap(G) * (G.burst > 1 ? G.burst : 1));
  }
  const touch = () => Boolean(st.touch || coarse.matches) && !document.pointerLockElement;

  return {
    /** The mode's own touch buttons (`extra`, in order). */
    extra: kit?.buttons.slice(MAIN) ?? [],
    stick,
    get auto() { return auto; },
    set auto(on) { setAuto(Boolean(on)); },
    get firing() { return held.size > 0 || autoOn; },
    reset,
    /** Every frame, before the mode fires: { also: may its own touch buttons show }. */
    update(dt, { also = true } = {}) {
      const f = fight(), G = f ? gun() : null, t = now();
      if (f !== fought) {
        fought = f;
        if (!f) reset();
        kit?.buttons.slice(0, MAIN).forEach((b) => (b.hidden = !f));
      }
      if (extraOn !== (f && also)) (extraOn = f && also), kit?.buttons.slice(MAIN).forEach((b) => (b.hidden = !extraOn));
      stick?.show(f && touch());
      const say = f && meta.cam.aiming && !document.pointerLockElement && !st.touch && !st.pad && !coarse.matches && hint();
      if (line.hidden === (say && !VR.on)) line.hidden = !(say && !VR.on); // (in VR you point and pull)
      padStep();
      if (!f) return;
      autoStep(dt, t, G);
      // still held, and the gun can go on (reloaded, or another in hand): an automatic does
      if (held.size && !S.trigger && G?.auto && !S.me.using && !(S.me.reload > 0) && S.mags[S.me.cur] > 0) S.trigger = true;
    },
    dispose() {
      removeEventListener("pointerdown", onPointer, true);
      canvas?.removeEventListener("mousedown", onDown);
      canvas?.removeEventListener("contextmenu", noMenu);
      removeEventListener("mouseup", onUp);
      removeEventListener("mousemove", onMove);
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", reset);
      kit?.off();
      stick?.dispose();
      line.remove();
    },
  };
}
