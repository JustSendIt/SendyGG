// The Send Sky Circuit's cars' voices (UNIVERSE.md §4 "The Send Sky Circuit"): a running engine note made live in Web
// Audio on sfx.js's mixer (its volume sliders, the sound switch and the limiter apply). The firing note (revs / 60 ×
// cylinders / 2) through a waveshaper and a filter that opens with the throttle, a sub an octave down, the intake's roar
// (noise round the second harmonic), each engine its own: a V12's smooth shriek, a V10's rasp, a flat-plane V8's howl,
// a twin-turbo V8's burble with its turbos' whistle and the blow-off when you lift, a sixteen-cylinder's deep rush, the
// electric's motor whine (no revs: the speed), the hybrid's V8 over a whine. A gear change is a cut and a crack; the
// tyres squeal past their grip; the wind rises with the speed. Other cars nearby: the same voice, quieter with distance
// (three at most), each heard from where it is (3D sound). Silent until the player's first press, in hidden tabs and under the motion pause, as all sounds.
//
//   const snd = createCarSound();  snd.drive(spec, { rpm, thr, kmh, slip, boost, air });  snd.shift(up);  snd.hit(k)
//   snd.others([{ id, spec, kmh, d }]);  snd.stop()
import { SFX, Space, audioCore } from "../../sfx.js";
import { SEE } from "../../vr/see.js";

const VOICES = {
  v12: { cyl: 12, wave: "sawtooth", sub: 0.25, drive: 2.2, q: 4, cut: [900, 7200], roar: 0.18, burble: 0, whistle: 0, gain: 0.07 },
  v10: { cyl: 10, wave: "sawtooth", sub: 0.3, drive: 3, q: 5, cut: [800, 6400], roar: 0.22, burble: 0.05, whistle: 0, gain: 0.07 },
  v8: { cyl: 8, wave: "square", sub: 0.35, drive: 3.4, q: 5, cut: [700, 5600], roar: 0.25, burble: 0.04, whistle: 0, gain: 0.065 },
  i4t: { cyl: 4, wave: "square", sub: 0.45, drive: 3.4, q: 4, cut: [600, 4800], roar: 0.34, burble: 0.14, whistle: 0.055, gain: 0.07 }, // a tuned turbo four: buzz, whistle, blow-off
  v8tt: { cyl: 8, wave: "square", sub: 0.5, drive: 2.6, q: 3, cut: [500, 3800], roar: 0.3, burble: 0.3, whistle: 0.035, gain: 0.07 },
  w16: { cyl: 16, wave: "sawtooth", sub: 0.6, drive: 1.8, q: 2, cut: [380, 2600], roar: 0.35, burble: 0.1, whistle: 0.045, gain: 0.075 },
  hybrid: { cyl: 8, wave: "sawtooth", sub: 0.3, drive: 2.8, q: 4, cut: [700, 6000], roar: 0.22, burble: 0.04, whistle: 0, gain: 0.065, whine: 0.02 },
  ev: { cyl: 0, whine: 0.045, gain: 0.06 },
};
let NOISE = null;
function noiseBuf(c) {
  if (NOISE) return NOISE;
  NOISE = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = NOISE.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return NOISE;
}
const curveOf = (k) => {
  const n = 512, a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    a[i] = Math.tanh(x * k);
  }
  return a;
};
const live = () => SFX.on && typeof document !== "undefined" && !document.hidden && !document.documentElement.classList.contains("motion-off");

/** One car's running note: built once, then steered every frame by its revs, throttle and speed. */
function voice(core, engine, dest = core.sfx) {
  const c = core.ctx, V = VOICES[engine] ?? VOICES.v8, out = c.createGain();
  out.gain.value = 0;
  out.connect(dest);
  const nodes = [];
  const osc = (type, f = 100) => {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.start();
    nodes.push(o);
    return o;
  };
  const noise = () => {
    const s = c.createBufferSource();
    s.buffer = noiseBuf(c);
    s.loop = true;
    s.start(0, Math.random() * 1.5);
    nodes.push(s);
    return s;
  };
  const gain = (v = 0) => {
    const g = c.createGain();
    g.gain.value = v;
    return g;
  };
  const p = { out };
  if (V.cyl) {
    // the firing note and its sub, shaped and filtered; the burble a slow wobble on the note's level
    const main = osc(V.wave), sub = osc("square"), shaper = c.createWaveShaper(), filt = c.createBiquadFilter(), body = gain(1);
    shaper.curve = curveOf(V.drive);
    filt.type = "lowpass";
    filt.Q.value = V.q;
    const subG = gain(V.sub);
    main.connect(shaper);
    sub.connect(subG).connect(shaper);
    shaper.connect(filt).connect(body).connect(out);
    const wob = osc("sine", 6), wobG = gain(0);
    wob.connect(wobG).connect(body.gain);
    // the intake: noise round the second harmonic, louder on the throttle
    const nz = noise(), bp = c.createBiquadFilter(), nzG = gain(0);
    bp.type = "bandpass";
    bp.Q.value = 1.4;
    nz.connect(bp).connect(nzG).connect(out);
    Object.assign(p, { main, sub, filt, wob, wobG, bp, nzG, body });
    if (V.whistle) {
      const wh = osc("sine", 3000), whG = gain(0);
      wh.connect(whG).connect(out);
      Object.assign(p, { wh, whG });
    }
  }
  if (V.whine) {
    const w1 = osc("sine", 400), w2 = osc("triangle", 920), wG = gain(0);
    w1.connect(wG);
    w2.connect(wG);
    wG.connect(out);
    Object.assign(p, { w1, w2, wG });
  }
  // the tyres' squeal and the wind
  const tn = noise(), tbp = c.createBiquadFilter(), tG = gain(0);
  tbp.type = "bandpass";
  tbp.frequency.value = 1900;
  tbp.Q.value = 6;
  tn.connect(tbp).connect(tG).connect(out);
  const wn = noise(), wlp = c.createBiquadFilter(), wnG = gain(0);
  wlp.type = "lowpass";
  wlp.frequency.value = 700;
  wn.connect(wlp).connect(wnG).connect(out);
  Object.assign(p, { tG, wnG, V, c });
  p.stop = () => {
    out.gain.setTargetAtTime(0, c.currentTime, 0.05);
    setTimeout(() => {
      for (const n of nodes) {
        try {
          n.stop();
        } catch {}
      }
      out.disconnect();
    }, 400);
  };
  return p;
}

/** Steers a voice: revs, throttle 0..1, km/h, the tyres' slip (m/s), loudness 0..1 (distance), the turbo's boost. */
function steer(p, { rpm = 1000, thr = 0, kmh = 0, slip = 0, k = 1, boost = 0, cut = false }) {
  const { V, c } = p, t = c.currentTime, ease = (param, v, tc = 0.04) => param.setTargetAtTime(v, t, tc);
  ease(p.out.gain, V.gain * k, 0.08);
  if (V.cyl) {
    const f = (rpm / 60) * (V.cyl / 2);
    ease(p.main.frequency, f, 0.02);
    ease(p.sub.frequency, f / 2, 0.02);
    ease(p.filt.frequency, V.cut[0] + (V.cut[1] - V.cut[0]) * Math.min(1, 0.25 + thr * 0.75) * Math.min(1, rpm / 7000 + 0.2), 0.04);
    ease(p.body.gain, cut ? 0.25 : 0.55 + 0.45 * thr, cut ? 0.008 : 0.03);
    ease(p.wob.frequency, f / 4, 0.05);
    ease(p.wobG.gain, V.burble * (1 - thr) * (rpm < 4000 ? 1 : 0.3), 0.06);
    ease(p.bp.frequency, f * 2, 0.03);
    ease(p.nzG.gain, V.roar * (0.15 + thr * 0.85), 0.05);
    if (p.wh) {
      ease(p.wh.frequency, 2400 + boost * 4200 * Math.min(1, rpm / 6000), 0.06);
      ease(p.whG.gain, V.whistle * boost * thr, 0.08);
    }
  }
  if (p.wG) {
    const w = 220 + kmh * 9;
    ease(p.w1.frequency, w, 0.03);
    ease(p.w2.frequency, w * 2.31, 0.03);
    ease(p.wG.gain, V.whine * (0.25 + thr * 0.75) * Math.min(1, 0.2 + kmh / 120), 0.05);
  }
  ease(p.tG.gain, Math.min(0.09, slip * 0.012), 0.05);
  ease(p.wnG.gain, Math.min(0.12, (kmh / 300) ** 2 * 0.12), 0.1);
}

export function createCarSound() {
  let mine = null, mineKind = null, lastThr = 0;
  const others = new Map(); // id → voice
  const core = () => (live() ? audioCore() : null);
  function crack(c, out, at, g, hp) {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), v = c.createGain();
    s.buffer = noiseBuf(c);
    f.type = "highpass";
    f.frequency.value = hp;
    v.gain.setValueAtTime(g, at);
    v.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    s.connect(f).connect(v).connect(out);
    s.start(at, Math.random());
    s.stop(at + 0.14);
  }
  return {
    /** Your car this frame. */
    drive(spec, st) {
      SEE.hum?.("engine", 0.2 + 0.45 * (st.thr ?? 0) + (st.kmh ?? 0) / 800);
      if (st.slip > 1.5) SEE.hum?.("skid", st.slip / 8);
      const cr = core();
      if (!cr) return this.stop();
      if (!mine || mineKind !== spec.engine) {
        mine?.stop();
        mine = voice(cr, spec.engine);
        mineKind = spec.engine;
      }
      // lifting off a turbo's boost: the blow-off valve's chuff
      if (mine.V.whistle && lastThr > 0.6 && st.thr < 0.2 && st.boost > 0.5) crack(cr.ctx, cr.sfx, cr.ctx.currentTime, 0.05, 2500);
      lastThr = st.thr;
      steer(mine, { ...st, k: 1 });
    },
    /** A gear change: the cut (drive's `cut`) and an upshift's crack. */
    shift(up) {
      SEE.feel?.("cirShift");
      const cr = core();
      if (!cr || !mine || !mine.V.cyl || !up) return;
      crack(cr.ctx, cr.sfx, cr.ctx.currentTime + 0.01, 0.05, 900);
    },
    /** A barrier or another car: a thump, k 0..1. */
    hit(k) {
      SEE.feel?.("cirHit", { k });
      const cr = core();
      if (!cr) return;
      const c = cr.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
      g.gain.setValueAtTime(0.12 * Math.min(1, k), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g).connect(cr.sfx);
      o.start(t);
      o.stop(t + 0.27);
      crack(c, cr.sfx, t, 0.06 * Math.min(1, k), 1400);
    },
    /**
     * The other cars near you: [{ id, spec, kmh, d (m), at ({ x, y, z }) }], the nearest three get a voice, each
     * heard from where its car is (3D sound: an emitter of sfx.js Space, moved every frame; quieter with distance).
     */
    others(list) {
      const cr = core();
      const keep = new Set();
      if (cr)
        for (const o of list.sort((a, b) => a.d - b.d).slice(0, 3)) {
          if (o.d > 160) break;
          keep.add(o.id);
          let v = others.get(o.id);
          if (!v || v.kind !== o.spec.engine) {
            v?.stop();
            const em = o.at ? Space.emitter({ ref: 14, rolloff: 0.7, range: 170 }) : null;
            v = voice(cr, o.spec.engine, em?.input ?? cr.sfx);
            v.kind = o.spec.engine;
            if (em) {
              const stop = v.stop;
              v.stop = () => (stop(), setTimeout(() => em.stop(), 450));
              v.em = em;
            }
            others.set(o.id, v);
          }
          v.em?.move(o.at);
          const S = o.spec, rpm = S.curve === "ev" ? 0 : Math.min(S.redline, S.idle + (o.kmh % 90) * 90 + o.kmh * 6);
          steer(v, { rpm, thr: o.kmh > 30 ? 0.8 : 0.3, kmh: o.kmh, k: v.em ? 0.8 : Math.min(0.8, 18 / Math.max(8, o.d)) });
        }
      for (const [id, v] of others) if (!keep.has(id)) v.stop(), others.delete(id);
    },
    stop() {
      mine?.stop();
      mine = null;
      mineKind = null;
    },
    dispose() {
      this.stop();
      for (const v of others.values()) v.stop();
      others.clear();
    },
  };
}
