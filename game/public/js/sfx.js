// Sound, the way sendrh.com makes it: Web Audio only (no files), sine and
// filtered-noise voices, every pitched note on C major pentatonic so sounds
// that overlap still agree, one compressor primed before the first note, and
// nothing before the player's first press. Muted by the sound switch, by the
// motion pause and in hidden tabs.
//
// Extended for the soundtrack (engine/music.js): the context is shared, and
// everything now ends in one mixer — SFX volume and music volume into a master
// volume, a limiter and a soft clipper (engine/audio/master.js), so nothing
// clips. The original sounds and voices below are untouched, except that
// voiceOut() now opens each voice's gain at 0 instead of 1 (a noise voice could
// leak one full-scale frame before its envelope began). The larger palette (UI,
// economy, combat, building, valley, meta) lives in engine/audio/palette.js and
// is installed into the same tables. play() takes an optional second argument
// for the sounds that use one ({ voice }, { count }).
//
// Since 2026-12-06 the player's sound settings are one set on every page (engine/audio/prefs.js): 🎵 music on/off and
// its volume, 🔊 game sounds on/off and their volume, 🔇 mute all. setAudio() changes them; every page follows a
// change made on another at once (the stored copy's `storage` event).
import { masterChain, taper } from "./engine/audio/master.js";
import { normal, change, heard, stored, musicHeard as musicOf, sfxHeard as sfxOf } from "./engine/audio/prefs.js";
import { palette } from "./engine/audio/palette.js";
import { createSpace } from "./engine/audio/space.js";
import { hzOf as hz } from "./helpers.js";
import { SEE } from "./vr/see.js";

const S = { ctx: null, bus: null, out: null, wet: null, send: null, noise: null, live: 0, born: 0, last: {} };
let gestured = false;

// The sound settings, kept on this device so every page (golf, the sports, racing, the realm's pages) plays by the
// same ones; the main app's save carries them to the player's Send ID (main.js keeps whichever copy changed last).
const MIRROR = "sendy.audio";
function mirrored() {
  try {
    return JSON.parse(localStorage.getItem(MIRROR) || "{}") || {};
  } catch {
    return {};
  }
}
function mirror() {
  try {
    localStorage.setItem(MIRROR, JSON.stringify(stored({ ...AUD, space: Space.on })));
  } catch {}
}

addEventListener("pointerdown", () => (gestured = true), { capture: true, passive: true });
addEventListener("keydown", () => (gestured = true), { capture: true, passive: true });

function roomIR(ctx, secs) {
  const len = Math.floor(ctx.sampleRate * secs);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  return ir;
}

// The SFX graph (compressor, shelf, room, noise), built the same way for the
// live context and for offline renders; its output goes to `dest`.
function buildGraph(ctx, dest) {
  const g = {};
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 14;
  comp.ratio.value = 4;
  comp.attack.value = 0.002;
  comp.release.value = 0.18;
  const shelf = ctx.createBiquadFilter();
  shelf.type = "highshelf";
  shelf.frequency.value = 9000;
  shelf.gain.value = -4;
  comp.connect(shelf);
  shelf.connect(dest);
  try {
    const k = ctx.createConstantSource();
    k.offset.value = 0;
    k.connect(comp);
    k.start();
  } catch {}
  g.bus = comp;
  g.out = ctx.createGain();
  g.out.gain.value = 0.85;
  g.out.connect(comp);
  const room = ctx.createConvolver();
  room.buffer = roomIR(ctx, 1.3);
  g.wet = ctx.createGain();
  g.wet.gain.value = 0.3;
  room.connect(g.wet);
  g.wet.connect(comp);
  g.send = ctx.createGain();
  g.send.connect(room);
  const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  g.noise = nb;
  return g;
}

// 3D sound (engine/audio/space.js): the world's sounds heard from where they are, through pooled panners into the
// SFX volume. Settings → Sound's "3D sound" switches it (mirrored here with the volumes).
export const Space = createSpace(() => (S.ctx && S.mix ? { ctx: S.ctx, out: S.mix.sfx } : null));
/** Settings → Sound "3D sound": on, world sounds come from where they are; off, they're centred. */
export function setSpace(on) {
  Space.set(on !== false);
  AUD = { ...AUD, space: on !== false };
  mirror();
}

// The mixer: sfx volume and music volume → master volume → limiter → speakers; mute all and the two switches close
// their buses (heard()).
let AUD = normal(mirrored());
if (!AUD.space) Space.set(false);
function mixer(ctx, to) {
  const m = { master: ctx.createGain(), sfx: ctx.createGain(), music: ctx.createGain() };
  const lv = heard(AUD);
  m.master.gain.value = taper(lv.master);
  m.sfx.gain.value = taper(lv.sfx);
  m.music.gain.value = taper(lv.music);
  m.sfx.connect(m.master);
  m.music.connect(m.master);
  m.out = masterChain(ctx, to);
  m.master.connect(m.out.input);
  return m;
}

function engine() {
  if (S.ctx) {
    if (S.ctx.state === "suspended") S.ctx.resume().catch(() => {});
    return S.ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    S.mix = mixer(ctx);
    const g = buildGraph(ctx, S.mix.sfx);
    S.bus = g.bus;
    S.out = g.out;
    S.wet = g.wet;
    S.send = g.send;
    S.noise = g.noise;
    S.ctx = ctx;
    S.born = performance.now();
    return ctx;
  } catch {
    return null;
  }
}

function voiceOut(o) {
  const ctx = S.ctx;
  const g = ctx.createGain();
  g.gain.value = 0; // silent until env() opens it: a noise source can start one frame before its envelope
  let tail = g;
  if (o.pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, o.pan));
    g.connect(p);
    tail = p;
  }
  tail.connect(S.out);
  if (o.wet !== 0) {
    const s = ctx.createGain();
    s.gain.value = o.wet == null ? 0.35 : o.wet;
    tail.connect(s);
    s.connect(S.send);
  }
  return g;
}
// No clicks (owner, 2026-12-01): every voice rises linearly over at least 6 ms (an exponential rise turns sharply at
// its peak, and anything faster than ~5 ms is heard as a click), decays, then lands on exactly 0.
const MIN_ATTACK = 0.006;
function env(g, t, peak, a, d) {
  const at = Math.max(MIN_ATTACK, a);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + at);
  g.gain.exponentialRampToValueAtTime(0.0001, t + at + d);
  g.gain.linearRampToValueAtTime(0, t + at + d + 0.005);
}
const counted = (n, t, end) => {
  n.start(t);
  n.stop(end);
  if (S.offline) return n; // offline renders don't count against the live voice cap
  S.live++;
  n.onended = () => S.live--;
  return n;
};
function sine(t, f, end) {
  const o = S.ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(f, t);
  return counted(o, t, end);
}
function hiss(t, end) {
  const s = S.ctx.createBufferSource();
  s.buffer = S.noise;
  s.loop = true;
  return counted(s, t, end);
}

const VOICES = {
  pluck(t, o) {
    const f = o.f || hz(o.n), d = o.d || 0.3, end = t + d + 0.1;
    const g = voiceOut(o);
    env(g, t, o.g || 0.1, 0.004, d);
    const a = sine(t, f * 1.006, end);
    a.frequency.exponentialRampToValueAtTime(f, t + 0.03);
    a.connect(g);
    const b = sine(t, f * 2, end), bg = S.ctx.createGain();
    env(bg, t, 0.28, 0.003, d * 0.45);
    b.connect(bg);
    bg.connect(g);
  },
  bell(t, o) {
    const f = o.f || hz(o.n), d = o.d || 0.8, end = t + d + 0.1;
    const g = voiceOut(o);
    env(g, t, o.g || 0.08, 0.003, d);
    const car = sine(t, f, end), mod = sine(t, f * (o.ratio || 3.5), end), depth = S.ctx.createGain();
    depth.gain.setValueAtTime(f * (o.index || 1.6), t);
    depth.gain.exponentialRampToValueAtTime(f * 0.02, t + d * 0.6);
    mod.connect(depth);
    depth.connect(car.frequency);
    car.connect(g);
  },
  pop(t, o) {
    const d = o.d || 0.13, end = t + d + 0.05;
    const g = voiceOut(o);
    env(g, t, o.g || 0.12, 0.003, d);
    const a = sine(t, o.f0, end);
    a.frequency.exponentialRampToValueAtTime(o.f1, t + d * 0.6);
    a.connect(g);
  },
  whoosh(t, o) {
    const d = o.d || 0.5, end = t + d + 0.05;
    const g = voiceOut({ ...o, wet: 0.2 });
    env(g, t, o.g || 0.05, 0.05, d);
    const n = hiss(t, end), bp = S.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(o.f0 || 400, t);
    bp.frequency.exponentialRampToValueAtTime(o.f1 || 2400, t + d);
    n.connect(bp);
    bp.connect(g);
  },
  thump(t, o) {
    const d = o.d || 0.3, end = t + d + 0.05;
    const g = voiceOut({ ...o, wet: 0.15 });
    env(g, t, o.g || 0.14, 0.003, d);
    const a = sine(t, o.f0 || 140, end);
    a.frequency.exponentialRampToValueAtTime(o.f1 || 45, t + d * 0.8);
    a.connect(g);
    const n = hiss(t, t + 0.06), lp = S.ctx.createBiquadFilter(), ng = S.ctx.createGain();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    env(ng, t, 0.35, 0.002, 0.05);
    n.connect(lp);
    lp.connect(ng);
    ng.connect(g);
  },
  tick(t, o) {
    const g = voiceOut({ ...o, wet: 0.1 });
    env(g, t, o.g || 0.05, 0.002, 0.04);
    const a = sine(t, o.f || 1800, t + 0.08);
    a.frequency.exponentialRampToValueAtTime((o.f || 1800) * 0.6, t + 0.04);
    a.connect(g);
  },
};

const run = (notes, at, each, v, extra) => notes.map((n, i) => Object.assign({ v, n }, extra, { at: at + i * each }));
const sparkle = (at, count, g, base) =>
  [7, 12, 16, 19, 24].slice(0, count).map((st, i) => ({ v: "bell", n: (base || 84) + st, at: at + i * 0.045, g: g * (1 - i * 0.12), d: 0.5, ratio: 2, index: 0.8, pan: (i % 2 ? 0.5 : -0.5) * 0.8, wet: 0.55 }));

const SOUNDS = {
  tap: () => [{ v: "tick", f: 1500, g: 0.035 }],
  select: () => [{ v: "pluck", n: 79, g: 0.06, d: 0.18 }],
  open: () => [{ v: "pop", f0: 420, f1: 760, g: 0.07 }],
  close: () => [{ v: "pop", f0: 700, f1: 380, g: 0.06 }],
  toast: () => [{ v: "pluck", n: 84, g: 0.05, d: 0.2 }],
  coin: () => [{ v: "bell", n: 88, g: 0.085, d: 0.22 }, { v: "bell", n: 93, at: 0.08, g: 0.1, d: 0.95 }].concat(sparkle(0.1, 3, 0.03)),
  powerup: () => run([72, 76, 79, 84, 88], 0, 0.06, "pluck", { g: 0.07, d: 0.25 }).concat(sparkle(0.3, 5, 0.035)),
  success: () => run([79, 84, 88], 0, 0.07, "pluck", { g: 0.07, d: 0.3 }),
  error: () => [{ v: "pluck", n: 69, g: 0.07, d: 0.25 }, { v: "pluck", n: 64, at: 0.12, g: 0.07, d: 0.4 }],
  swap: () => [{ v: "pop", f0: 520, f1: 820, g: 0.06 }, { v: "pluck", n: 81, at: 0.09, g: 0.05, d: 0.3 }],
  cut: () => [{ v: "bell", n: 76, g: 0.07, d: 0.9 }, { v: "bell", n: 83, at: 0.05, g: 0.06, d: 1.0 }].concat(sparkle(0.12, 4, 0.03)),
  launch: () => [{ v: "whoosh", f0: 300, f1: 3200, d: 0.9, g: 0.05 }].concat(run([72, 76, 79, 84], 0.15, 0.08, "pluck", { g: 0.06 })),
  cashout: () =>
    [0, 0.07, 0.14, 0.21]
      .map((at, i) => ({ v: "bell", n: i % 2 ? 93 : 88, at, g: 0.075, d: 0.35, pan: i % 2 ? 0.35 : -0.35 }))
      .concat([84, 88, 91, 96].map((n, i) => ({ v: "bell", n, at: 0.3 + i * 0.012, g: 0.055, d: 1.3 })), sparkle(0.32, 4, 0.03)),
  crash: () => [{ v: "thump", f0: 115, f1: 38, g: 0.12, d: 0.8 }, { v: "whoosh", f0: 1800, f1: 300, d: 0.9, g: 0.045 }],
  hit: () => [{ v: "thump", f0: 180, f1: 60, g: 0.12, d: 0.22 }, { v: "tick", at: 0.01, f: 2400, g: 0.04 }],
  shield: () => [{ v: "bell", n: 67, g: 0.08, d: 0.6, ratio: 1.5 }, { v: "bell", n: 74, at: 0.06, g: 0.06, d: 0.7 }],
  levelup: () => run([72, 76, 79, 84, 88, 91, 96], 0, 0.05, "bell", { g: 0.05, d: 0.6, ratio: 2 }).concat(sparkle(0.4, 5, 0.04, 91)),
  time: () => [{ v: "whoosh", f0: 2400, f1: 200, d: 0.7, g: 0.05 }, { v: "bell", n: 88, at: 0.5, g: 0.06, d: 0.6 }],
};

// The larger palette, installed into the same tables; no existing name is replaced.
const EXT = palette({ S, hz, voiceOut, env, sine, hiss, counted, run, sparkle });
for (const [k, v] of Object.entries(EXT.voices)) if (!(k in VOICES)) VOICES[k] = v;
for (const [k, v] of Object.entries(EXT.sounds)) if (!(k in SOUNDS)) SOUNDS[k] = v;

const gateFns = new Set();

export const SFX = {
  /** True while the game's sounds are heard (not muted, the sounds switch on, their volume over 0). */
  get on() {
    return sfxOf(AUD);
  },
  /** The old Sound switch: off is mute all (everything), on unmutes. */
  set(on) {
    setAudio({ muted: !on });
  },
  /** play(name) or play(name, opts): "type" takes { voice: 0–7 }, "coins" { count }, "streak" { n }, "toggle" { on }. */
  play(name, opts) {
    SEE.feel?.(name, opts, true); // (in VR: in your hands, with the sound off too)
    if (!sfxOf(AUD) || !gestured || document.hidden) return;
    if (document.documentElement.classList.contains("motion-off")) return;
    tapSound(name);
    const make = SOUNDS[name];
    if (!make) return;
    const now = performance.now();
    if (now - (S.last[name] ?? 0) < (EXT.gaps[name] ?? 55)) return;
    S.last[name] = now;
    const ctx = engine();
    if (!ctx || S.live > 90) return;
    const lead = Math.max(0, 130 - (now - S.born)) / 1000;
    const t0 = ctx.currentTime + 0.01 + lead;
    for (const note of make(opts)) {
      try {
        VOICES[note.v](t0 + (note.at || 0), note);
      } catch {}
    }
  },
};

/** Every name play() knows: the original sounds, then the palette. */
export const SFX_NAMES = Object.keys(SOUNDS);

/** True while the music is heard (not muted, the music switch on, its volume over 0). */
export const musicOn = () => musicOf(AUD);
/** True while the game's sounds are heard. */
export const sfxOn = () => sfxOf(AUD);

/** Calls fn whenever the sound switch (or a volume) changes; returns an unsubscribe. */
export function onGate(fn) {
  gateFns.add(fn);
  return () => gateFns.delete(fn);
}

// Every sound the game plays, by name, for the zen score's answers (engine/zen.js): this module's, meta/sounds.js's
// chiptune and the realm's combat sounds all report here.
const soundFns = new Set();
export function onSound(fn) {
  soundFns.add(fn);
  return () => soundFns.delete(fn);
}
export function tapSound(name) {
  for (const fn of soundFns) {
    try {
      fn(name);
    } catch {}
  }
}

// Unlocking: browsers only let audio start after the player has pressed
// something. Work queued with whenUnlocked() runs on the first real press
// (mouse down, touch end, key) or at once if there has been one already.
const unlockFns = new Set();
const hasPressed = () => (navigator.userActivation ? navigator.userActivation.hasBeenActive : gestured);
function unlock(e) {
  const ua = navigator.userActivation;
  if (ua ? !ua.isActive && !ua.hasBeenActive : !e.isTrusted) return;
  if (S.ctx && S.ctx.state === "suspended") S.ctx.resume().catch(() => {});
  if (!unlockFns.size) return;
  const fns = [...unlockFns];
  unlockFns.clear();
  for (const fn of fns) {
    try {
      fn();
    } catch {}
  }
}
for (const ev of ["pointerdown", "pointerup", "keydown", "touchend", "click"]) addEventListener(ev, unlock, { capture: true, passive: true });

export function whenUnlocked(fn) {
  if (S.ctx || hasPressed()) fn();
  else unlockFns.add(fn);
}

/** The shared context and mixer inputs, or null before the first press. */
export function audioCore() {
  if (!S.ctx && !hasPressed()) return null;
  const ctx = engine();
  return ctx ? { ctx, music: S.mix.music, sfx: S.mix.sfx, master: S.mix.master } : null;
}

/** Volumes 0..1 (squared taper); any subset of { master, music, sfx }. Returns the current set. */
export function setVolume(v = {}) {
  const patch = {};
  for (const k of ["master", "music", "sfx"]) if (v[k] != null && Number.isFinite(Number(v[k]))) patch[k] = Number(v[k]);
  setAudio(patch);
  return getVolume();
}
/** The volumes as set (the switches and mute all leave them be: getAudio() has those). */
export const getVolume = () => ({ master: AUD.master, music: AUD.music, sfx: AUD.sfx });

/**
 * Changes the sound settings (any subset of { music, sfx, master, musicOn, sfxOn, muted }): the buses glide to their
 * new levels, this device keeps them, and every listener (onGate) hears. Returns the settings.
 */
export function setAudio(patch = {}, { at } = {}) {
  AUD = at != null ? normal({ ...AUD, ...patch, at }) : change(AUD, patch);
  applyAudio();
  mirror();
  return getAudio();
}
/** The sound settings: { music, sfx, master, musicOn, sfxOn, muted, space, at }. */
export const getAudio = () => ({ ...AUD });

function applyAudio() {
  const lv = heard(AUD);
  if (S.mix) for (const k of ["master", "music", "sfx"]) S.mix[k].gain.setTargetAtTime(taper(lv[k]), S.ctx.currentTime, 0.03);
  for (const fn of gateFns) {
    try {
      fn();
    } catch {}
  }
}
// a change on another page of the game (another tab) holds here too
addEventListener("storage", (e) => {
  if (e.key !== MIRROR || !e.newValue) return;
  let next;
  try {
    next = normal(JSON.parse(e.newValue));
  } catch {
    return;
  }
  if (next.at <= AUD.at) return;
  AUD = next;
  Space.set(AUD.space);
  applyAudio();
});

/**
 * Renders one sound into an OfflineAudioContext (tests, tools): the same graph
 * and voices as live play, starting at `at` seconds. raw: true skips the mixer
 * and limiter (the SFX bus output as it always was); dest: route into a node instead.
 */
export function renderSfx(octx, name, opts, { at = 0.05, raw = false, dest: into } = {}) {
  const make = SOUNDS[name];
  if (!make) throw new Error(`no sound "${name}"`);
  const dest = into ?? (raw ? octx.destination : mixer(octx, octx.destination).sfx);
  const g = buildGraph(octx, dest);
  const keep = { ctx: S.ctx, bus: S.bus, out: S.out, wet: S.wet, send: S.send, noise: S.noise };
  Object.assign(S, { ctx: octx, bus: g.bus, out: g.out, wet: g.wet, send: g.send, noise: g.noise, offline: true });
  try {
    for (const note of make(opts)) VOICES[note.v](at + (note.at || 0), note);
  } finally {
    Object.assign(S, keep, { offline: false });
  }
}
