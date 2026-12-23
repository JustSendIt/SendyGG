// The drum kit and the shared noise, synthesised in JavaScript into
// AudioBuffers once per AudioContext (no sample files). One buffer source per
// hit keeps the drums cheap; every buffer starts from silence and ends in a
// 14 ms fade, so no hit can click. Deterministic: same seed, same kit.
import { rng } from "./theory.js";

const kits = new WeakMap();

function biquad(sr, type, f, q = 0.707) {
  const w = (2 * Math.PI * f) / sr;
  const cs = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === "lp") [b0, b1, b2] = [(1 - cs) / 2, 1 - cs, (1 - cs) / 2];
  else if (type === "hp") [b0, b1, b2] = [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2];
  else [b0, b1, b2] = [al, 0, -al];
  const a0 = 1 + al;
  const a1 = -2 * cs;
  const a2 = 1 - al;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function drumKit(ctx) {
  if (kits.has(ctx)) return kits.get(ctx);
  const sr = ctx.sampleRate;
  const R = rng(0x5e9d);
  const white = () => R.next() * 2 - 1;
  const TAU = 2 * Math.PI;

  const make = (secs, fill, peak = 0.9) => {
    const n = Math.ceil(secs * sr);
    const b = ctx.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    fill(d, n);
    let m = 0;
    for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i]));
    const k = m > 0 ? peak / m : 0;
    const fin = Math.min(n, Math.round(0.014 * sr));
    const fadeIn = Math.min(n, Math.round(0.0004 * sr));
    for (let i = 0; i < n; i++) {
      let g = k;
      if (i < fadeIn) g *= i / fadeIn;
      if (i >= n - fin) g *= (n - 1 - i) / fin;
      d[i] *= g;
    }
    return b;
  };
  // Six detuned squares through a high-pass: the classic drum-machine cymbal metal.
  const metal = (hp) => {
    const fs = [205.3, 304.4, 369.6, 522.7, 540, 800];
    const ph = fs.map(() => R.next());
    const f = biquad(sr, "hp", hp, 0.9);
    return (t) => {
      let s = 0;
      for (let j = 0; j < fs.length; j++) s += (ph[j] + t * fs[j] * 1.3) % 1 < 0.5 ? 1 : -1;
      return f(s / fs.length);
    };
  };

  const B = {};
  B.kick = make(0.75, (d, n) => {
    let ph = 0;
    const hp = biquad(sr, "hp", 1800);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const f = 49 + 125 * Math.exp(-t / 0.032) + 260 * Math.exp(-t / 0.003); // settles on G1; themes retune it
      ph += (TAU * f) / sr;
      const amp = Math.min(1, t / 0.0012) * Math.exp(-t / 0.3);
      const click = hp(white()) * 0.35 * Math.exp(-t / 0.0025);
      d[i] = Math.tanh(1.7 * (Math.sin(ph) * amp + click)) / Math.tanh(1.7);
    }
  });
  B.snare = make(0.42, (d, n) => {
    const hp = biquad(sr, "hp", 1100);
    const lp = biquad(sr, "lp", 9000);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const tone = (Math.sin(TAU * 188 * t) * 0.65 + Math.sin(TAU * 336 * t) * 0.3) * Math.exp(-t / 0.055);
      const nz = lp(hp(white())) * Math.exp(-t / 0.15);
      d[i] = Math.min(1, t / 0.0008) * (tone * 0.6 + nz * 0.9);
    }
  });
  B.clap = make(0.42, (d, n) => {
    const bp = biquad(sr, "bp", 1150, 1.1);
    const bursts = [0, 0.011, 0.023];
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let e = 0;
      for (const b0 of bursts) if (t >= b0) e = Math.max(e, Math.exp(-(t - b0) / 0.0055));
      if (t >= 0.031) e = Math.max(e, 0.72 * Math.exp(-(t - 0.031) / 0.13));
      d[i] = bp(white()) * e;
    }
  });
  const mh = metal(7200);
  const nh = biquad(sr, "hp", 8000);
  B.hat = make(0.13, (d, n) => {
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = (mh(t) * 0.8 + nh(white()) * 0.5) * Math.exp(-t / 0.028);
    }
  }, 0.75);
  const mo = metal(6800);
  const no = biquad(sr, "hp", 7500);
  B.ohat = make(0.62, (d, n) => {
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = (mo(t) * 0.8 + no(white()) * 0.45) * Math.exp(-t / 0.22);
    }
  }, 0.7);
  B.shaker = make(0.16, (d, n) => {
    const bp = biquad(sr, "bp", 6200, 0.8);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const e = t < 0.009 ? t / 0.009 : Math.exp(-(t - 0.009) / 0.045);
      d[i] = bp(white()) * e;
    }
  }, 0.7);
  B.rim = make(0.09, (d, n) => {
    const hp = biquad(sr, "hp", 3000);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = Math.sin(TAU * 1680 * t) * Math.exp(-t / 0.011) + Math.sin(TAU * 820 * t) * 0.6 * Math.exp(-t / 0.018) + hp(white()) * 0.3 * Math.exp(-t / 0.004);
    }
  }, 0.8);
  B.block = make(0.16, (d, n) => {
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = Math.sin(TAU * 1245 * t) * Math.exp(-t / 0.034) + Math.sin(TAU * 2650 * t) * 0.3 * Math.exp(-t / 0.014);
    }
  }, 0.8);
  const tom = (f0) =>
    make(0.62, (d, n) => {
      let ph = 0;
      const lp = biquad(sr, "lp", 2500);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        ph += (TAU * f0 * (1 + 0.55 * Math.exp(-t / 0.045))) / sr;
        d[i] = Math.sin(ph) * Math.exp(-t / 0.27) + lp(white()) * 0.12 * Math.exp(-t / 0.02);
      }
    });
  B.tomL = tom(98);
  B.tomM = tom(131);
  B.tomH = tom(175);
  const mc = metal(4800);
  const nc = biquad(sr, "hp", 5200);
  const lc = biquad(sr, "lp", 13000);
  B.crash = make(2.3, (d, n) => {
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = lc(mc(t * 1.07) * 0.6 + nc(white()) * 0.8) * (t < 0.002 ? t / 0.002 : Math.exp(-(t - 0.002) / 0.75));
    }
  }, 0.75);
  B.cowbell = make(0.32, (d, n) => {
    const bp = biquad(sr, "bp", 800, 2.2);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const sq = ((t * 540) % 1 < 0.5 ? 1 : -1) + ((t * 800) % 1 < 0.5 ? 1 : -1);
      d[i] = bp(sq) * (Math.exp(-t / 0.085) * 0.85 + 0.15 * Math.exp(-t / 0.01));
    }
  }, 0.7);
  B.conga = make(0.3, (d, n) => {
    let ph = 0;
    const bp = biquad(sr, "bp", 2100, 1.4);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      ph += (TAU * 330 * (1 + 0.22 * Math.exp(-t / 0.012))) / sr;
      d[i] = Math.sin(ph) * Math.exp(-t / 0.11) + bp(white()) * 0.6 * Math.exp(-t / 0.004);
    }
  }, 0.8);
  // Two seconds of white noise for risers, swishes and sweeps.
  const nb = ctx.createBuffer(1, 2 * sr, sr);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = white();
  B.noise = nb;
  kits.set(ctx, B);
  return B;
}

/** A stereo hall impulse response: decaying noise that darkens as it fades. */
export function hallIR(ctx, secs = 2.4, seed = 0x41c) {
  const sr = ctx.sampleRate;
  const R = rng(seed);
  const len = Math.floor(sr * secs);
  const ir = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(0.012 * sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const p = (i - pre) / (len - pre);
      const x = (R.next() * 2 - 1) * Math.pow(1 - p, 2.6) * Math.exp(-p * 2.2);
      const a = 0.85 - 0.6 * p; // the tail loses its highs
      lp += a * (x - lp);
      d[i] = lp * Math.min(1, (i - pre) / (0.004 * sr));
    }
  }
  return ir;
}
