// The world's running sounds with a place (3D sound: emitters of sfx.js Space): a stadium's crowd (a murmur that
// swells to a roar on a goal), the surf on a break's beach (a wash that rises and falls with the sets) and a portal's
// shimmer. Each is built only while it's in hearing and torn down when you leave its range, so a bed far away costs a
// distance check a frame. Silent with the sound switch off, in hidden tabs and under the motion pause.
//
//   const b = bed("crowd", { at: { x, y, z }, ref, range });  b.update(level 0..1) every frame;  b.stop()
import { SFX, Space, audioCore } from "../sfx.js";

let NOISE = null;
function noise(ctx) {
  if (NOISE?.sampleRate === ctx.sampleRate) return NOISE;
  NOISE = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = NOISE.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return NOISE;
}
const quiet = () => !SFX.on || typeof document === "undefined" || document.hidden || document.documentElement.classList.contains("motion-off");

// each kind: build(ctx, out) → { level(k, t), nodes }
const KINDS = {
  // many voices far off: band-limited noise, a slow ebb, brighter and louder as it's stirred
  crowd(ctx, out) {
    const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    src.buffer = noise(ctx);
    src.loop = true;
    bp.type = "bandpass";
    bp.frequency.value = 650;
    bp.Q.value = 0.7;
    lp.type = "lowpass";
    lp.frequency.value = 1800;
    g.gain.value = 0;
    lfo.frequency.value = 0.23;
    lg.gain.value = 0.012;
    lfo.connect(lg).connect(g.gain);
    src.connect(bp).connect(lp).connect(g).connect(out);
    src.start(0, Math.random() * 1.5);
    lfo.start();
    return {
      nodes: [src, lfo],
      level(k, t) {
        g.gain.setTargetAtTime(0.03 + k * 0.11, t, k > 0.4 ? 0.08 : 0.6);
        bp.frequency.setTargetAtTime(650 + k * 700, t, 0.3);
        lp.frequency.setTargetAtTime(1800 + k * 2600, t, 0.3);
      },
    };
  },
  // a fountain (the World Kit's castles, js/kit/water.js): a bright shimmer of falling water over a low burble
  fountain(ctx, out) {
    const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    const low = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), lg = ctx.createGain(), lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    src.buffer = low.buffer = noise(ctx);
    src.loop = low.loop = true;
    hp.type = "highpass";
    hp.frequency.value = 1400;
    bp.type = "bandpass";
    bp.frequency.value = 3800;
    bp.Q.value = 0.55;
    lp.type = "lowpass";
    lp.frequency.value = 420;
    g.gain.value = 0;
    lg.gain.value = 0;
    lfo.frequency.value = 2.3;
    lfoG.gain.value = 0.02;
    lfo.connect(lfoG).connect(lg.gain);
    src.connect(hp).connect(bp).connect(g).connect(out);
    low.connect(lp).connect(lg).connect(out);
    src.start(0, Math.random() * 1.5);
    low.start(0, Math.random() * 1.5);
    lfo.start();
    return {
      nodes: [src, low, lfo],
      level(k, t) {
        g.gain.setTargetAtTime(0.05 * k, t, 0.3);
        lg.gain.setTargetAtTime(0.035 * k, t, 0.3);
      },
    };
  },
  // the wash on the sand: low noise swelling with the sets
  surf(ctx, out) {
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    src.buffer = noise(ctx);
    src.loop = true;
    lp.type = "lowpass";
    lp.frequency.value = 700;
    g.gain.value = 0;
    lfo.frequency.value = 0.11;
    lg.gain.value = 0.025;
    lfo.connect(lg).connect(g.gain);
    src.connect(lp).connect(g).connect(out);
    src.start(0, Math.random() * 1.5);
    lfo.start();
    return {
      nodes: [src, lfo],
      level(k, t) {
        g.gain.setTargetAtTime(0.035 + k * 0.04, t, 0.5);
        lp.frequency.setTargetAtTime(600 + k * 900, t, 0.5);
      },
    };
  },
  // a portal: two soft sines a fifth apart, slightly apart in pitch, with a slow shimmer
  portal(ctx, out) {
    const a = ctx.createOscillator(), b = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    a.type = b.type = "sine";
    a.frequency.value = 523.25;
    b.frequency.value = 784.8;
    g.gain.value = 0;
    lfo.frequency.value = 3.1;
    lg.gain.value = 0.004;
    lfo.connect(lg).connect(g.gain);
    a.connect(g);
    b.connect(g);
    g.connect(out);
    a.start();
    b.start();
    lfo.start();
    return {
      nodes: [a, b, lfo],
      level(k, t) {
        g.gain.setTargetAtTime(0.012 * (0.5 + k), t, 0.4);
      },
    };
  },
};

/** A running sound at a place: built while in hearing, torn down past its range. */
export function bed(kind, { at, ref = 6, rolloff = 1, range = 60 } = {}) {
  let em = null, voice = null, k = 0, where = at, dead = false;
  function teardown() {
    if (voice) {
      const v = voice, e = em;
      voice = null;
      em = null;
      const t = v.ctx.currentTime;
      v.level(0, t);
      setTimeout(() => {
        for (const n of v.nodes)
          try {
            n.stop();
          } catch {}
        e?.stop();
      }, 900);
    } else em?.stop(), (em = null);
  }
  return {
    get on() {
      return Boolean(voice);
    },
    /** Every frame: how stirred it is (0..1) and, if it moves, where it is now. */
    update(level = 0, now = null) {
      if (dead) return;
      k = level;
      if (now) where = now;
      if (quiet() || !where) return teardown();
      // out of hearing: nothing built (a distance check, no audio work)
      const d = Space.distance(where);
      if (d > range) return teardown();
      if (!em) {
        if (!audioCore()) return;
        em = Space.emitter({ ref, rolloff, range });
        if (!em) return;
      }
      em.move(where);
      if (!em.audible) return;
      if (!voice) {
        const ctx = audioCore()?.ctx;
        if (!ctx || ctx.state !== "running") return;
        voice = KINDS[kind](ctx, em.input);
        voice.ctx = ctx;
      }
      voice.level(k, voice.ctx.currentTime);
    },
    stop() {
      dead = true;
      teardown();
    },
  };
}
