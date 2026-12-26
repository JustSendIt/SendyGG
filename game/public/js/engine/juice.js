// Game feel: particles on one full-screen canvas, floating numbers, screen
// shake, flashes, count-ups, coins that fly to the wallet, loot-card reveals
// and the tutorial spotlight. Everything is a no-op (or instant) under reduced
// motion, so it never stands between the player and the result.
import { Loop, ease, reducedMotion, tween } from "./loop.js";

const COLORS = {
  coins: ["#ffb340", "#ffd27a", "#ffe9b3"],
  gems: ["#9fe0ff", "#d6f4ff", "#c6f000"],
  sparks: ["#c6f000", "#ffffff", "#9fe0ff"],
  confetti: ["#c6f000", "#a8ce00", "#ffb340", "#9fe0ff", "#9ee81f", "#ffffff"],
  smoke: ["#3a3f36", "#56604d", "#7b8570"],
  hearts: ["#ff4d4d", "#ff8a7a"],
  stars: ["#ffe27a", "#ffffff", "#c6f000"],
  magic: ["#b98cff", "#9fe0ff", "#ffffff"],
  blood: ["#ff5d5d", "#ff9a7a"],
};

// --- the particle layer ----------------------------------------------------------------
let canvas = null;
let ctx = null;
let parts = [];
let stopLoop = null;

function layer() {
  if (canvas) return ctx;
  canvas = document.createElement("canvas");
  canvas.className = "fx-layer";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  ctx = canvas.getContext("2d");
  const fit = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  addEventListener("resize", fit);
  return ctx;
}

function step(dt) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  parts = parts.filter((p) => (p.life -= dt) > 0);
  for (const p of parts) {
    p.vy += p.g * dt;
    p.vx *= 1 - p.drag * dt;
    p.vy *= 1 - p.drag * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.spin * dt;
    const a = Math.min(1, p.life / p.fade);
    ctx.save();
    ctx.globalAlpha = a * p.alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    const s = p.size * (p.grow ? 1 + (1 - a) * p.grow : 1);
    switch (p.shape) {
      case "coin":
        ctx.beginPath();
        ctx.ellipse(0, 0, s, s * Math.abs(Math.cos(p.rot * 2)) + 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.55)";
        ctx.fillRect(-s * 0.2, -s * 0.6, s * 0.3, s * 0.5);
        break;
      case "gem":
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.8, -s * 0.2);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.8, -s * 0.2);
        ctx.closePath();
        ctx.fill();
        break;
      case "spark":
        ctx.fillRect(-s * 1.6, -s * 0.18, s * 3.2, s * 0.36);
        break;
      case "rect":
        ctx.fillRect(-s * 0.6, -s * 0.3, s * 1.2, s * 0.6);
        break;
      case "star":
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? s * 0.45 : s;
          ctx.lineTo(Math.cos((i * Math.PI) / 5 - Math.PI / 2) * r, Math.sin((i * Math.PI) / 5 - Math.PI / 2) * r);
        }
        ctx.closePath();
        ctx.fill();
        break;
      case "heart":
        ctx.font = `${s * 2}px serif`;
        ctx.fillText("♥", -s * 0.7, s * 0.7);
        break;
      default:
        ctx.beginPath();
        ctx.arc(0, 0, s, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
  }
  if (!parts.length && stopLoop) {
    stopLoop();
    stopLoop = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

const SHAPES = { coins: "coin", gems: "gem", sparks: "spark", confetti: "rect", smoke: "circle", hearts: "heart", stars: "star", magic: "star", blood: "circle" };

/**
 * A burst of particles at a screen point (or the centre of an element).
 * kind: coins | gems | sparks | confetti | smoke | hearts | stars | magic | blood
 */
export function burst(at, { kind = "sparks", count = 24, spread = 1, up = 1 } = {}) {
  if (reducedMotion()) return;
  layer();
  const { x, y } = pointOf(at);
  const colors = COLORS[kind] ?? COLORS.sparks;
  const shape = SHAPES[kind] ?? "circle";
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const sp = (120 + Math.random() * 380) * spread;
    const smoke = kind === "smoke";
    parts.push({
      x,
      y,
      vx: Math.cos(ang) * sp * (smoke ? 0.25 : 1),
      vy: Math.sin(ang) * sp * (smoke ? 0.25 : 1) - (smoke ? 60 : 260 * up),
      g: smoke ? -30 : kind === "confetti" ? 520 : 900,
      drag: smoke ? 1.5 : kind === "confetti" ? 1.8 : 0.6,
      life: smoke ? 1.4 + Math.random() : 0.9 + Math.random() * 0.8,
      fade: 0.5,
      size: smoke ? 10 + Math.random() * 14 : shape === "spark" ? 3 + Math.random() * 3 : 4 + Math.random() * 5,
      color: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * 6,
      spin: (Math.random() - 0.5) * 14,
      shape,
      alpha: smoke ? 0.5 : 1,
      grow: smoke ? 1.5 : 0,
    });
  }
  if (!stopLoop) stopLoop = Loop.on(step);
}

function pointOf(at) {
  if (!at) return { x: innerWidth / 2, y: innerHeight / 3 };
  if (at instanceof Element) {
    const r = at.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return at;
}

// --- floating text -------------------------------------------------------------------------
/** A number or word that pops up and floats away: kind gain | loss | crit | xp | info | heal. */
export function floatText(at, text, { kind = "gain", big = false } = {}) {
  const { x, y } = pointOf(at);
  const el = document.createElement("div");
  el.className = `fx-float fx-${kind}${big ? " fx-big" : ""}`;
  el.textContent = text;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  document.body.append(el);
  const dx = (Math.random() - 0.5) * 40;
  const anim = el.animate(
    reducedMotion()
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { transform: "translate(-50%, -50%) scale(.6)", opacity: 0 },
          { transform: `translate(calc(-50% + ${dx / 2}px), -120%) scale(${big ? 1.35 : 1.1})`, opacity: 1, offset: 0.18 },
          { transform: `translate(calc(-50% + ${dx}px), -260%) scale(1)`, opacity: 0 },
        ],
    { duration: reducedMotion() ? 900 : 1300, easing: "cubic-bezier(.2,.8,.2,1)" },
  );
  anim.onfinish = () => el.remove();
}

// --- shake, flash, pulse ----------------------------------------------------------------
/** Shakes an element (default: the active scene) for ms with a strength in px. */
export function shake(el = document.querySelector(".scene, #screen"), strength = 8, ms = 320) {
  if (!el || reducedMotion()) return;
  const k = [];
  for (let i = 0; i <= 8; i++) {
    const f = 1 - i / 8;
    k.push({ transform: `translate(${(Math.random() - 0.5) * 2 * strength * f}px, ${(Math.random() - 0.5) * 2 * strength * f}px)` });
  }
  el.animate(k, { duration: ms, easing: "linear" });
}

export function flash(color = "rgba(198,240,0,.35)", ms = 260) {
  if (reducedMotion()) return;
  const el = document.createElement("div");
  el.className = "fx-flash";
  el.style.background = color;
  document.body.append(el);
  el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-out" }).onfinish = () => el.remove();
}

/** A quick scale bounce on an element (a counter that changed, a button that worked). */
export function pulse(el, scale = 1.18) {
  if (!el || reducedMotion()) return;
  el.animate([{ transform: "scale(1)" }, { transform: `scale(${scale})` }, { transform: "scale(1)" }], { duration: 380, easing: "cubic-bezier(.3,1.6,.5,1)" });
}

/** Counts a number shown in el from `from` to `to`. */
export function countUp(el, from, to, { ms = 900, format = (n) => Math.round(n).toLocaleString("en-US") } = {}) {
  return tween(Number(from), Number(to), ms, (v) => (el.textContent = format(v)), ease.outCubic);
}

// --- flying icons (coins to the wallet) -------------------------------------------------
/**
 * Flies `count` copies of an icon (an emoji or an HTML string) from one point
 * or element to another, landing with a pulse on the target.
 */
export function flyTo(from, to, { icon = "🪙", count = 8, ms = 800 } = {}) {
  const target = typeof to === "string" ? document.querySelector(to) : to;
  if (!target) return Promise.resolve();
  const a = pointOf(from);
  const b = pointOf(target);
  if (reducedMotion()) {
    if (target instanceof Element) pulse(target);
    return Promise.resolve();
  }
  const runs = [];
  for (let i = 0; i < count; i++) {
    const el = document.createElement("div");
    el.className = "fx-fly";
    if (icon.startsWith("<")) el.innerHTML = icon;
    else el.textContent = icon;
    document.body.append(el);
    const sx = a.x + (Math.random() - 0.5) * 60;
    const sy = a.y + (Math.random() - 0.5) * 40;
    const cx = (sx + b.x) / 2 + (Math.random() - 0.5) * 200;
    const cy = Math.min(sy, b.y) - 120 - Math.random() * 120;
    const frames = [];
    for (let s = 0; s <= 12; s++) {
      const t = s / 12;
      const x = (1 - t) ** 2 * sx + 2 * (1 - t) * t * cx + t ** 2 * b.x;
      const y = (1 - t) ** 2 * sy + 2 * (1 - t) * t * cy + t ** 2 * b.y;
      frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${1 - t * 0.4})`, opacity: t > 0.92 ? 0 : 1 });
    }
    runs.push(
      new Promise((r) => {
        const anim = el.animate(frames, { duration: ms + i * 45, delay: i * 35, easing: "cubic-bezier(.5,0,.3,1)", fill: "both" });
        anim.onfinish = () => {
          el.remove();
          r();
        };
      }),
    );
  }
  runs[runs.length - 1].then(() => target instanceof Element && pulse(target, 1.25));
  return Promise.all(runs);
}

// --- loot reveal -------------------------------------------------------------------------------
const RARITY = { common: "#c9cfc0", rare: "#9fe0ff", epic: "#b98cff", legendary: "#ffb340" };

/**
 * A card that flips over to reveal a reward. Resolves when the player has seen
 * it (click, key, or after a few seconds).
 */
export function reveal({ title, subtitle = "", icon = "🎁", rarity = "common", note = "" } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = `fx-reveal rarity-${rarity}`;
    wrap.style.setProperty("--rar", RARITY[rarity] ?? RARITY.common);
    wrap.innerHTML = `<div class="fx-reveal-card" role="dialog" aria-label="Reward">
        <div class="fx-face fx-back"><span>?</span></div>
        <div class="fx-face fx-front">
          <div class="fx-rarity"></div>
          <div class="fx-icon"></div>
          <div class="fx-title display"></div>
          <div class="fx-sub"></div>
          <div class="fx-note"></div>
        </div>
      </div>
      <div class="fx-reveal-hint">Click to continue</div>`;
    wrap.querySelector(".fx-rarity").textContent = rarity.toUpperCase();
    const iconEl = wrap.querySelector(".fx-icon");
    if (String(icon).startsWith("<")) iconEl.innerHTML = icon;
    else iconEl.textContent = icon;
    wrap.querySelector(".fx-title").textContent = title;
    wrap.querySelector(".fx-sub").textContent = subtitle;
    wrap.querySelector(".fx-note").textContent = note;
    document.body.append(wrap);
    const card = wrap.querySelector(".fx-reveal-card");
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      removeEventListener("keydown", onKey);
      wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 }).onfinish = () => wrap.remove();
      resolve();
    };
    const onKey = (e) => {
      if (["Enter", " ", "Escape"].includes(e.key)) finish();
    };
    setTimeout(() => {
      card.classList.add("flipped");
      burst(card, { kind: rarity === "legendary" ? "stars" : rarity === "epic" ? "magic" : "sparks", count: rarity === "common" ? 18 : 44 });
    }, reducedMotion() ? 0 : 450);
    setTimeout(() => {
      wrap.addEventListener("click", finish);
      addEventListener("keydown", onKey);
    }, 500);
    setTimeout(finish, 6000);
  });
}

// --- spotlight (tutorial) ----------------------------------------------------------------------
let spot = null;
/** Brings `el` on screen: a building's row of stations first goes to its station (the row snaps to a station's start, so
 *  scrolling to the button alone slid back and left it past the edge), then the button to the middle. */
function bringTo(el, behavior) {
  el.closest?.(".place-stage > *")?.scrollIntoView({ inline: "start", block: "nearest", behavior: "auto" });
  el.scrollIntoView?.({ block: "center", behavior });
}
/**
 * Dims the screen except around `el`, with a callout. Returns a function that
 * removes it; it also goes away when the player clicks the highlighted thing.
 */
export function spotlight(el, text, { refind } = {}) {
  clearSpotlight();
  if (!el) return () => {};
  bringTo(el, reducedMotion() ? "auto" : "smooth");
  const t0 = Date.now();
  let moved = false; // the player scrolled on their own: leave the page where they put it
  const onMove = () => (moved = true);
  addEventListener("wheel", onMove, { passive: true });
  addEventListener("touchmove", onMove, { passive: true });
  const wrap = document.createElement("div");
  wrap.className = "fx-spot";
  const hole = document.createElement("div");
  hole.className = "fx-spot-hole";
  const tip = document.createElement("div");
  tip.className = "fx-spot-tip";
  tip.textContent = text;
  wrap.append(hole, tip);
  document.body.append(wrap);
  let iv = 0;
  const done = () => {
    clearInterval(iv);
    wrap.remove();
    el.removeEventListener("click", done);
    removeEventListener("wheel", onMove);
    removeEventListener("touchmove", onMove);
    if (spot === done) spot = null;
  };
  const place = () => {
    // a building that redraws its station replaces the control: follow the new one (or stop pointing at nothing)
    if (!el.isConnected) {
      const again = refind?.();
      if (!again) return done();
      el.removeEventListener("click", done);
      el = again;
      el.addEventListener("click", done);
    }
    const r = el.getBoundingClientRect();
    // the page still settling (stations drawn above it as their reads come in) can push it off screen: bring it back
    const age = Date.now() - t0;
    if (!moved && age > 900 && age < 6000 && (r.top > innerHeight || r.bottom < 0 || r.left > innerWidth - 24 || r.right < 24)) bringTo(el, "auto");
    const pad = 10;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const below = r.bottom + 90 < innerHeight;
    Object.assign(tip.style, { left: `${Math.max(12, Math.min(innerWidth - 292, r.left + r.width / 2 - 140))}px`, top: below ? `${r.bottom + 18}px` : `${Math.max(12, r.top - 78)}px` });
  };
  place();
  iv = setInterval(place, 250);
  wrap.addEventListener("click", done);
  el.addEventListener("click", done);
  setTimeout(done, 30000);
  spot = done;
  return done;
}
export function clearSpotlight() {
  spot?.();
}

// --- typewriter ------------------------------------------------------------------------------
/** Types text into el; onChar(i) lets the caller blip. Resolves when done; .skip() finishes at once. */
export function typewriter(el, text, { cps = 48, onChar } = {}) {
  let finish = null; // (says the rest at once: never a frame later, when these words may be another speech's)
  const p = new Promise((resolve) => {
    if (reducedMotion()) {
      el.textContent = text;
      resolve();
      return;
    }
    el.textContent = "";
    let i = 0;
    let acc = 0;
    const off = Loop.on((dt) => {
      acc += dt * cps;
      while (acc >= 1 && i < text.length) {
        acc -= 1;
        el.textContent += text[i];
        if (/\S/.test(text[i]) && i % 2 === 0) onChar?.(i);
        i++;
        if (/[.!?]/.test(text[i - 1])) acc -= 4; // a beat after a sentence
      }
      if (i >= text.length) finish();
    });
    finish = () => {
      finish = null;
      off();
      el.textContent = text;
      resolve();
    };
  });
  p.skip = () => finish?.();
  return p;
}
