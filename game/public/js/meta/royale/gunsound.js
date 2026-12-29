// Send Royale's sounds, made here in the browser (we own every one of them): a gunshot is the crack (a hard, bright
// burst), the body (the gun's own roar), the thump (the pressure wave, low) and the echo off the island (a long, dark
// tail), each weighed by the calibre; far off, the air takes the top end away and the sound arrives late (343 m/s).
// Every sound with a place goes through the Universe's 3D sound (sfx.js Space: you hear where it came from); yours,
// and what's on your HUD, play close. Silent until the first press, under the Sound switch and the volume sliders.
//
//   const snd = createGunSounds();
//   snd.shot(cal, at, mine, room)  snd.boom(at)  snd.click()  snd.reload(cal, secs, cls)  snd.hit(head)  snd.hurt()  snd.pick()
//   snd.cycle(cls)  snd.casing(at, shell)  snd.impact(at, kind)  snd.snap(at)  snd.kill()  snd.heart()
// Indoors (room.indoor: a roof over you) a shot slaps back off the walls at once and dies short; outside it rolls away
// long and dark. No two shots are quite alike (each one's pitch and colour move a little).
import { Space, audioCore } from "../../sfx.js";
import { SEE } from "../../vr/see.js";

// the calibre's voice: crack, body, thump (Hz), its length (s), loudness, how far it carries (m)
const CAL = {
  "9mm": { crack: 0.55, body: 0.45, thump: 150, len: 0.16, gain: 0.7, range: 260 },
  "45": { crack: 0.5, body: 0.55, thump: 120, len: 0.2, gain: 0.75, range: 280 },
  "44": { crack: 0.75, body: 0.85, thump: 95, len: 0.32, gain: 0.95, range: 380 },
  "50ae": { crack: 0.85, body: 1.0, thump: 80, len: 0.38, gain: 1.05, range: 420 },
  "556": { crack: 0.85, body: 0.6, thump: 120, len: 0.22, gain: 0.85, range: 420 },
  "762": { crack: 0.9, body: 0.8, thump: 95, len: 0.28, gain: 0.95, range: 480 },
  "762n": { crack: 1.0, body: 0.9, thump: 85, len: 0.34, gain: 1.0, range: 560 },
  "308": { crack: 1.0, body: 1.0, thump: 75, len: 0.45, gain: 1.05, range: 700 },
  "338": { crack: 1.0, body: 1.1, thump: 68, len: 0.5, gain: 1.1, range: 760 },
  "50": { crack: 1.0, body: 1.3, thump: 55, len: 0.65, gain: 1.2, range: 900 },
  "12g": { crack: 0.45, body: 1.15, thump: 70, len: 0.36, gain: 1.05, range: 360 },
  rocket: { whoosh: true, len: 0.8, gain: 0.9, range: 500 },
  grenade: { thunk: true, len: 0.25, gain: 0.7, range: 250 },
  bolt: { twang: true, len: 0.3, gain: 0.55, range: 120 },
};

let noise = null;
function noiseOf(ctx) {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}
function env(ctx, out, t, peak, attack, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}
function burst(ctx, out, t, { type = "bandpass", f = 2000, q = 0.8, peak = 0.5, attack = 0.002, decay = 0.08, f1 = null }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseOf(ctx);
  const filt = ctx.createBiquadFilter();
  filt.type = type;
  filt.frequency.setValueAtTime(f, t);
  if (f1) filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + attack + decay);
  filt.Q.value = q;
  src.connect(filt).connect(env(ctx, out, t, peak, attack, decay));
  src.start(t, Math.random() * 1.5);
  src.stop(t + attack + decay + 0.05);
}
function tone(ctx, out, t, { type = "sine", f0 = 100, f1 = 40, peak = 0.5, attack = 0.003, decay = 0.2 }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + decay);
  o.connect(env(ctx, out, t, peak, attack, decay));
  o.start(t);
  o.stop(t + attack + decay + 0.05);
}

export function createGunSounds() {
  const core = () => audioCore();
  /** Where a sound goes: out of the world at `at` (3D), or close (yours: the mix itself). */
  function dest(at, range, secs) {
    const A = core();
    if (!A) return null;
    if (!at) return { ...A, out: A.sfx, d: 0 };
    const out = Space.out(at, { ref: 6, range, secs });
    return out ? { ...A, out, d: at.d ?? 0 } : null;
  }
  const api = {
    /** A shot: `at` { x, y, z, d } (d: metres from you) or null for your own. */
    shot(cal, at = null, mine = false, room = null) {
      const C = CAL[cal] ?? CAL["9mm"], v = 0.94 + Math.random() * 0.12; // (v: this shot's own pitch)
      const D = dest(mine ? null : at, C.range, C.len + 1.4);
      if (!D) return;
      const { ctx, out } = D, d = mine ? 0 : D.d;
      const t = ctx.currentTime + Math.min(1.5, d / 343) + 0.005; // (it arrives at the speed of sound)
      const air = Math.max(0.12, 1 - d / (C.range * 1.1)); // (far: the top end gone)
      const g = C.gain * (mine ? 0.55 : 0.9);
      if (C.whoosh) {
        burst(ctx, out, t, { type: "bandpass", f: 400, f1: 2400, q: 0.6, peak: 0.5 * g, attack: 0.05, decay: 0.7 });
        tone(ctx, out, t, { f0: 70, f1: 40, peak: 0.5 * g, decay: 0.35 });
        return;
      }
      if (C.thunk) {
        tone(ctx, out, t, { f0: 180, f1: 60, peak: 0.6 * g, decay: 0.12 });
        burst(ctx, out, t, { type: "lowpass", f: 900, peak: 0.35 * g, decay: 0.12 });
        return;
      }
      if (C.twang) {
        tone(ctx, out, t, { type: "triangle", f0: 220, f1: 110, peak: 0.35 * g, decay: 0.25 });
        burst(ctx, out, t, { type: "highpass", f: 3000, peak: 0.2 * g, decay: 0.05 });
        return;
      }
      // the crack: bright and short (fades fastest with distance)
      burst(ctx, out, t, { type: "highpass", f: (1800 * air + 300) * v, q: 0.7, peak: C.crack * g * air * air, attack: 0.001, decay: 0.035 + 0.02 * C.crack });
      // the body: the gun's roar, darker the farther
      burst(ctx, out, t, { type: "lowpass", f: 600 + 4200 * air, f1: 200 + 900 * air, q: 0.5, peak: C.body * g * (0.6 + 0.4 * air), attack: 0.002, decay: C.len });
      // the thump
      tone(ctx, out, t, { f0: C.thump * 1.6 * v, f1: C.thump * 0.6 * v, peak: 0.55 * g * C.body, attack: 0.002, decay: Math.min(0.25, C.len * 0.7) });
      if (room?.indoor) {
        // a room: the walls slap it straight back (bright, close together), then a short, dense tail
        for (const [dt, k] of [[0.017, 0.32], [0.029, 0.24], [0.046, 0.18]]) burst(ctx, out, t + dt, { type: "bandpass", f: 1400 * v, q: 0.6, peak: k * g * C.body, attack: 0.002, decay: 0.08 });
        burst(ctx, out, t + 0.03, { type: "lowpass", f: 2200, f1: 500, q: 0.4, peak: 0.2 * g * C.body, attack: 0.01, decay: 0.32 + C.len * 0.6 });
      } else {
        // the echo off the buildings and the hills: long, dark, late, then a second, softer one
        burst(ctx, out, t + 0.06 + d / 2000, { type: "lowpass", f: 500 + 400 * air, q: 0.3, peak: 0.12 * g * C.body, attack: 0.06, decay: 0.7 + C.len });
        burst(ctx, out, t + 0.28 + d / 1500, { type: "lowpass", f: 380, q: 0.3, peak: 0.06 * g * C.body, attack: 0.08, decay: 0.9 + C.len });
      }
      // your own: the mechanism, close
      if (mine) burst(ctx, out, t, { type: "bandpass", f: 3200, q: 3, peak: 0.12, attack: 0.001, decay: 0.02 });
    },
    /** Yours, after the shot: a bolt worked (sniper), a pump racked (shotgun), a revolver's hammer. */
    cycle(cls) {
      const D = dest(null);
      if (!D) return;
      const { ctx, out } = D, t = ctx.currentTime;
      const steps = cls === "sniper" ? [[0.32, 1300, 0.2], [0.42, 2100, 0.16], [0.6, 1700, 0.2], [0.68, 2600, 0.14]] : cls === "shotgun" ? [[0.26, 700, 0.26], [0.42, 1100, 0.24]] : [];
      for (const [dt, f, p] of steps) {
        burst(ctx, out, t + dt, { type: "bandpass", f, q: 4, peak: p, attack: 0.001, decay: 0.04 });
        tone(ctx, out, t + dt, { type: "triangle", f0: f / 3, f1: f / 5, peak: p * 0.5, decay: 0.04 });
      }
    },
    /** A spent case hitting the floor: brass rings, a shotgun shell thuds. */
    casing(at, shell = false) {
      const D = dest(at, 18, 0.6);
      if (!D) return;
      const { ctx, out } = D, t = ctx.currentTime, f = shell ? 650 : 3600 + Math.random() * 900;
      [[0, 0.1], [0.09, 0.06], [0.15, 0.035]].forEach(([dt, p]) => tone(ctx, out, t + dt, { type: shell ? "sine" : "triangle", f0: f, f1: f * 0.93, peak: p, attack: 0.001, decay: shell ? 0.05 : 0.09 }));
    },
    /** A bullet meeting something: metal rings, wood knocks, stone cracks and crumbles, soft ground puffs, glass ticks. */
    impact(at, kind = "stone") {
      const D = dest(at, 70, 0.8);
      if (!D) return;
      const { ctx, out } = D, t = ctx.currentTime + Math.min(0.3, D.d / 343);
      if (kind === "metal") {
        tone(ctx, out, t, { f0: 2100 + Math.random() * 900, f1: 1800, peak: 0.16, attack: 0.001, decay: 0.28 });
        burst(ctx, out, t, { type: "highpass", f: 4000, q: 0.7, peak: 0.22, attack: 0.001, decay: 0.03 });
      } else if (kind === "wood") {
        tone(ctx, out, t, { type: "triangle", f0: 420, f1: 260, peak: 0.22, attack: 0.001, decay: 0.07 });
        burst(ctx, out, t, { type: "bandpass", f: 1100, q: 1.2, peak: 0.2, decay: 0.06 });
      } else if (kind === "glass") {
        burst(ctx, out, t, { type: "highpass", f: 5200, q: 0.8, peak: 0.24, attack: 0.001, decay: 0.16 });
        tone(ctx, out, t, { f0: 4300, f1: 4100, peak: 0.07, decay: 0.2 });
      } else if (kind === "soft") {
        burst(ctx, out, t, { type: "lowpass", f: 700, q: 0.5, peak: 0.22, decay: 0.09 });
      } else {
        burst(ctx, out, t, { type: "bandpass", f: 1900, q: 0.9, peak: 0.24, attack: 0.001, decay: 0.05 });
        burst(ctx, out, t + 0.02, { type: "highpass", f: 3200, q: 0.5, peak: 0.08, attack: 0.01, decay: 0.16 }); // (grit falling)
      }
    },
    /** A bullet passing close: the supersonic snap and the whip of the air. */
    snap(at) {
      const D = dest(at, 30, 0.4);
      if (!D) return;
      const { ctx, out } = D, t = ctx.currentTime;
      burst(ctx, out, t, { type: "highpass", f: 2600, q: 0.8, peak: 0.42, attack: 0.001, decay: 0.022 });
      burst(ctx, out, t, { type: "bandpass", f: 1900, f1: 520, q: 1.4, peak: 0.2, attack: 0.004, decay: 0.12 });
    },
    /** Your takedown: a low hit and two bright notes. */
    kill() {
      const D = dest(null);
      if (!D) return;
      const { ctx, out } = D, t = ctx.currentTime;
      tone(ctx, out, t, { f0: 140, f1: 70, peak: 0.3, decay: 0.16 });
      tone(ctx, out, t + 0.02, { type: "triangle", f0: 1760, f1: 1760, peak: 0.16, decay: 0.12 });
      tone(ctx, out, t + 0.11, { type: "triangle", f0: 2350, f1: 2350, peak: 0.16, decay: 0.2 });
    },
    /** Low on health: your heart (lub-dub). */
    heart() {
      const D = dest(null);
      if (!D) return;
      const { ctx, out } = D, t = ctx.currentTime;
      tone(ctx, out, t, { f0: 62, f1: 44, peak: 0.42, attack: 0.008, decay: 0.12 });
      tone(ctx, out, t + 0.2, { f0: 56, f1: 40, peak: 0.3, attack: 0.008, decay: 0.14 });
    },
    boom(at) {
      const D = dest(at, 900, 2.5);
      if (!D) return;
      const { ctx, out, d } = D, t = ctx.currentTime + Math.min(2, d / 343), air = Math.max(0.15, 1 - d / 900);
      tone(ctx, out, t, { f0: 90, f1: 28, peak: 0.9, attack: 0.004, decay: 0.9 });
      burst(ctx, out, t, { type: "lowpass", f: 300 + 3000 * air, f1: 120, q: 0.4, peak: 0.9 * air + 0.2, attack: 0.003, decay: 1.2 });
      burst(ctx, out, t + 0.08, { type: "lowpass", f: 400, q: 0.3, peak: 0.25, attack: 0.1, decay: 1.6 });
    },
    click() {
      const D = dest(null);
      if (D) burst(D.ctx, D.out, D.ctx.currentTime, { type: "bandpass", f: 2600, q: 4, peak: 0.25, decay: 0.03 });
    },
    /** One step of a reload you do by hand (VR): "out" "take" "in" "back". */
    part(k) {
      const D = dest(null), [f, p] = { out: [1100, 0.24], take: [700, 0.12], in: [1500, 0.3], back: [2300, 0.28] }[k] ?? [1200, 0.2];
      if (!D) return;
      burst(D.ctx, D.out, D.ctx.currentTime, { type: "bandpass", f, q: 4.5, peak: p, attack: 0.001, decay: 0.05 });
      tone(D.ctx, D.out, D.ctx.currentTime, { type: "triangle", f0: f / 4, f1: f / 6, peak: p * 0.45, decay: 0.05 });
      if (k === "back") burst(D.ctx, D.out, D.ctx.currentTime + 0.09, { type: "bandpass", f: 1500, q: 4.5, peak: 0.26, attack: 0.001, decay: 0.05 });
    },
    /** A reload, timed to the gun's own (secs): the magazine out, the new one seated, the slide or bolt sent home; a shotgun's shells one by one, a revolver's cylinder. Returns the moments (s) for the hands to feel. */
    reload(cal, secs = 2, cls = "rifle") {
      const T = Math.max(0.6, secs);
      let steps;
      if (cls === "shotgun") steps = [...Array(Math.max(2, Math.round(T / 0.5)))].map((_, i) => [0.2 + i * 0.45, 900, 0.22]).concat([[T - 0.15, 1300, 0.26]]);
      else if (cls === "pistol" && cal === "44") steps = [[0.15, 2400, 0.16], [0.45, 700, 0.2], [T * 0.75, 1800, 0.18], [T - 0.1, 2600, 0.18]];
      else steps = [[T * 0.12, 1100, 0.22], [T * 0.55, 1500, 0.26], [T * 0.86, 2300, 0.24], [T * 0.92, 1500, 0.2]];
      const D = dest(null), { ctx, out } = D ?? {}, t = ctx?.currentTime;
      if (D) for (const [dt, f, p] of steps) {
        burst(ctx, out, t + dt, { type: "bandpass", f, q: 4.5, peak: p, attack: 0.001, decay: 0.05 });
        tone(ctx, out, t + dt, { type: "triangle", f0: f / 4, f1: f / 6, peak: p * 0.45, decay: 0.05 });
      }
      return steps.map(([dt]) => dt);
    },
    /** Your hit on someone (a tick; a headshot rings). */
    hit(head, shield) {
      const D = dest(null);
      if (!D) return;
      const t = D.ctx.currentTime;
      tone(D.ctx, D.out, t, { type: "triangle", f0: head ? 2600 : shield ? 1500 : 1900, f1: head ? 2400 : 1400, peak: head ? 0.28 : 0.18, decay: head ? 0.14 : 0.05 });
    },
    hurt() {
      const D = dest(null);
      if (D) burst(D.ctx, D.out, D.ctx.currentTime, { type: "lowpass", f: 500, q: 0.6, peak: 0.35, decay: 0.12 });
    },
    pick() {
      SEE.feel?.("pick");
      const D = dest(null);
      if (!D) return;
      tone(D.ctx, D.out, D.ctx.currentTime, { type: "triangle", f0: 880, f1: 1320, peak: 0.16, decay: 0.08 });
    },
    open(at) {
      if (at?.d < 4) SEE.feel?.("chest");
      const D = dest(at, 60, 1.2);
      if (!D) return;
      const t = D.ctx.currentTime;
      [1047, 1319, 1568, 2093].forEach((f, i) => tone(D.ctx, D.out, t + i * 0.06, { type: "sine", f0: f, f1: f, peak: 0.14, decay: 0.35 }));
    },
  };
  return api;
}
