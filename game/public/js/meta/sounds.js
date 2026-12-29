// The world's chiptune sounds: square and triangle voices with pitch sweeps,
// the 8-bit way (jump, double jump, pound, land, warp, door, prompt blip,
// respawn, step, rocket flight's lift-off, whoosh, thrum and cut-out, the
// blast-off, and nitro: its roar, the ready chime and the "not yet" tick). They share sfx.js's context and mixer (so the volume
// sliders, the sound switch and the limiter all apply), and like sfx.js they
// stay silent until the player's first press, in hidden tabs and under the
// motion pause.
import { SFX, Space, audioCore, tapSound } from "../sfx.js";
import { rangeOf, whereOf } from "../engine/audio/space.js";
import { SEE } from "../vr/see.js";

const last = {};
const wp = { x: 0, y: 0, z: 0 };
function voice(ctx, out, { type = "square", f0, f1 = f0, at = 0, d = 0.12, g = 0.05, curve = "exp" }) {
  const t = ctx.currentTime + 0.005 + at;
  const o = ctx.createOscillator();
  const v = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) curve === "exp" ? o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d) : o.frequency.linearRampToValueAtTime(f1, t + d);
  // no clicks: a linear rise over 6–8 ms (never from full volume at once), a decay, then exactly 0 before it stops
  const a = Math.min(0.008, Math.max(0.006, d * 0.3));
  v.gain.setValueAtTime(0, t);
  v.gain.linearRampToValueAtTime(g, t + a);
  v.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(d, a + 0.01));
  v.gain.linearRampToValueAtTime(0, t + Math.max(d, a + 0.01) + 0.005);
  o.connect(v);
  v.connect(out);
  o.start(t);
  o.stop(t + Math.max(d, a + 0.01) + 0.03);
}
function noise(ctx, out, { at = 0, d = 0.06, g = 0.03, hp = 1200 }) {
  const t = ctx.currentTime + 0.005 + at;
  const len = Math.ceil(ctx.sampleRate * (d + 0.02));
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = b.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = hp;
  const v = ctx.createGain();
  // (it used to start at full volume: every footstep, landing and bump was a click)
  const a = Math.min(0.008, Math.max(0.005, d * 0.25));
  v.gain.setValueAtTime(0, t);
  v.gain.linearRampToValueAtTime(g, t + a);
  v.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(d, a + 0.01));
  v.gain.linearRampToValueAtTime(0, t + Math.max(d, a + 0.01) + 0.005);
  s.connect(f);
  f.connect(v);
  v.connect(out);
  s.start(t);
}

const SOUNDS = {
  jump: (c, o) => voice(c, o, { f0: 330, f1: 880, d: 0.16, g: 0.045 }),
  doubleJump: (c, o) => {
    voice(c, o, { f0: 523, f1: 1318, d: 0.14, g: 0.04 });
    voice(c, o, { type: "triangle", f0: 1046, f1: 1568, at: 0.07, d: 0.12, g: 0.05 });
  },
  pound: (c, o) => {
    voice(c, o, { f0: 880, f1: 110, d: 0.22, g: 0.05 });
    noise(c, o, { at: 0.2, d: 0.18, g: 0.06, hp: 200 });
    voice(c, o, { type: "triangle", f0: 90, f1: 40, at: 0.2, d: 0.3, g: 0.12 });
  },
  land: (c, o, { impact = 0.5 } = {}) => {
    voice(c, o, { type: "triangle", f0: 160, f1: 60, d: 0.12, g: 0.04 + impact * 0.06 });
    noise(c, o, { d: 0.05, g: 0.012 + impact * 0.02, hp: 600 });
  },
  // a footstep, soft, on what you stand on (meta/surface.js): grass a low scuff, sand a hiss, snow a crunch, stone a
  // soft tap, wood a hollow knock
  step: (c, o, { surface = "grass" } = {}) => {
    if (surface === "sand") noise(c, o, { d: 0.07, g: 0.007, hp: 1700 });
    else if (surface === "snow") noise(c, o, { d: 0.05, g: 0.008, hp: 900 }), noise(c, o, { at: 0.035, d: 0.06, g: 0.007, hp: 1300 });
    else if (surface === "stone") voice(c, o, { type: "triangle", f0: 240, f1: 170, d: 0.04, g: 0.012 }), noise(c, o, { d: 0.03, g: 0.004, hp: 2000 });
    else if (surface === "wood") voice(c, o, { type: "triangle", f0: 185, f1: 130, d: 0.06, g: 0.016 }), noise(c, o, { d: 0.03, g: 0.003, hp: 1500 });
    else noise(c, o, { d: 0.05, g: 0.006, hp: 700 });
  },
  blip: (c, o) => voice(c, o, { f0: 1318, d: 0.06, g: 0.03 }),
  door: (c, o) => [659, 784, 988, 1318].forEach((f, i) => voice(c, o, { type: i % 2 ? "triangle" : "square", f0: f, at: i * 0.055, d: 0.14, g: 0.035 })),
  warp: (c, o) => {
    for (let i = 0; i < 8; i++) voice(c, o, { f0: 262 * 2 ** (i / 4), at: i * 0.035, d: 0.08, g: 0.03 });
    voice(c, o, { type: "triangle", f0: 220, f1: 1760, d: 0.5, g: 0.05 });
  },
  respawn: (c, o) => [1046, 784, 1046, 1568].forEach((f, i) => voice(c, o, { type: "triangle", f0: f, at: i * 0.07, d: 0.1, g: 0.05 })),
  region: (c, o) => [523, 659, 784].forEach((f, i) => voice(c, o, { type: "triangle", f0: f, at: i * 0.09, d: 0.22, g: 0.04 })),
  menu: (c, o) => voice(c, o, { f0: 784, f1: 1046, d: 0.07, g: 0.03 }),
  bump: (c, o) => voice(c, o, { f0: 196, f1: 147, d: 0.1, g: 0.06 }),
  // rocket flight: lift-off (a breath of noise under a rising two-voice sweep), the boost's whoosh,
  // the engine's soft thrum while it pushes, and the cut-out when he stops flying and floats
  flyOn: (c, o) => {
    noise(c, o, { d: 0.34, g: 0.03, hp: 450 });
    voice(c, o, { f0: 196, f1: 784, d: 0.3, g: 0.04 });
    voice(c, o, { type: "triangle", f0: 392, f1: 1568, at: 0.09, d: 0.26, g: 0.04 });
  },
  whoosh: (c, o) => {
    noise(c, o, { d: 0.28, g: 0.028, hp: 900 });
    voice(c, o, { type: "triangle", f0: 294, f1: 880, d: 0.22, g: 0.035 });
  },
  thrum: (c, o) => {
    voice(c, o, { type: "triangle", f0: 82, f1: 74, d: 0.09, g: 0.03 });
    noise(c, o, { d: 0.05, g: 0.006, hp: 300 });
  },
  flyOff: (c, o) => {
    voice(c, o, { f0: 784, f1: 262, d: 0.24, g: 0.035 });
    voice(c, o, { type: "triangle", f0: 523, f1: 392, at: 0.12, d: 0.16, g: 0.03 });
  },
  // Shift in flight: a thump, then a hard upward sweep over a burst of noise
  blast: (c, o) => {
    voice(c, o, { type: "triangle", f0: 110, f1: 55, d: 0.12, g: 0.09 });
    noise(c, o, { d: 0.32, g: 0.045, hp: 600 });
    voice(c, o, { f0: 220, f1: 1046, at: 0.03, d: 0.24, g: 0.045 });
  },
  // nitro: a roar under a fast rising arpeggio, two voices a fifth apart
  nitro: (c, o) => {
    noise(c, o, { d: 0.55, g: 0.05, hp: 350 });
    voice(c, o, { type: "triangle", f0: 82, f1: 164, d: 0.5, g: 0.08 });
    [262, 330, 392, 523, 659, 784, 1046].forEach((f, i) => voice(c, o, { f0: f, at: i * 0.035, d: 0.07, g: 0.035 }));
    voice(c, o, { f0: 1046, f1: 2093, at: 0.25, d: 0.28, g: 0.035 });
    voice(c, o, { type: "triangle", f0: 1568, f1: 3136, at: 0.27, d: 0.26, g: 0.03 });
  },
  // nitro charged again: a soft two-note chime
  nitroReady: (c, o) => {
    voice(c, o, { type: "triangle", f0: 1318, d: 0.08, g: 0.025 });
    voice(c, o, { type: "triangle", f0: 1760, at: 0.07, d: 0.14, g: 0.025 });
  },
  // a dodge: a quick swish of air under a short falling sweep
  dodge: (c, o) => {
    noise(c, o, { d: 0.16, g: 0.03, hp: 1400 });
    voice(c, o, { type: "triangle", f0: 660, f1: 330, d: 0.12, g: 0.03 });
  },
  // a nitro press before it's ready: one quiet low tick
  notReady: (c, o) => voice(c, o, { type: "triangle", f0: 220, f1: 196, d: 0.05, g: 0.03 }),
};

export const Chip = {
  /**
   * play(name, opts): opts.at puts it in the world ({ x, y, z }, an Object3D or a function: heard from there, 3D
   * sound, sfx.js Space) with opts.ref (m at full loudness), opts.range (m) and opts.secs; out of hearing it never
   * plays. opts.id names its source (two sources of one sound don't hold each other back); opts.tap === false
   * keeps it from the zen score's answers (other players' sounds).
   */
  play(name, opts) {
    SEE.feel?.(name, opts); // (in VR: in your hands, with the sound off too)
    if (!SFX.on || document.hidden || document.documentElement.classList.contains("motion-off")) return;
    const make = SOUNDS[name];
    if (!make) return;
    const at = opts?.at;
    const q = at && whereOf(at, wp);
    if (at && !(q && Space.distance(q) <= (opts.range ?? rangeOf(opts.ref, opts.rolloff)))) return;
    if (opts?.tap !== false) tapSound(name);
    const now = performance.now();
    const key = at ? `${name}@${opts.id ?? ""}` : name; // (a world sound never holds back your own, nor another source's: opts.id)
    if (now - (last[key] ?? 0) < 45) return;
    last[key] = now;
    const core = audioCore();
    if (!core) return;
    const out = at ? Space.out(at, { ref: opts.ref, rolloff: opts.rolloff, range: opts.range, secs: opts.secs }) : core.sfx;
    if (!out) return;
    try {
      make(core.ctx, out, opts);
    } catch {}
  },
  get names() {
    return Object.keys(SOUNDS);
  },
  /** Renders a sound into any context and node (offline checks: game/tools/click-steps.js). */
  render(ctx, out, name, opts) {
    SOUNDS[name]?.(ctx, out, opts);
  },
  // --- phase 2 (meta/fun/sounds.js): more chiptune sounds, made from the same two voices ---
  /** Adds a sound: make(ctx, out, opts) builds it from voice() and noise(). An existing name is kept. */
  define(name, make) {
    if (!(name in SOUNDS)) SOUNDS[name] = make;
  },
  voice,
  noise,
};
