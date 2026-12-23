// playtest.mjs steps: the zen score rendered offline, sample by sample, through the real engine (js/engine/zen.js:
// its own clock, voice cap and standing voices, driven by OfflineAudioContext.suspend every 100 ms). For each scene
// (a mood, the time of day, the fight, the tier) it measures what leaves the score: peak and RMS (dBFS, overall and the
// loudest 3 s), the share of energy over 4 kHz, the binaural pair as heard (the strongest tone near the strings'
// ground in each ear, and the difference between them) and how fast it renders (a stand-in for its audio-thread cost).
// With window.ZEN_OLD (a module URL of an older zen.js, set with --init) the same scenes are measured on it too.
// With window.ZEN_WAV = { mood, secs, … } it also returns a WAV of that scene (base64) for listening.
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/ --script game/tools/zen-render-steps.js [--init opts.js]
const SR = 44100;
const db = (v) => +(20 * Math.log10(Math.max(v, 1e-9))).toFixed(1);

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a);
    const wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** The strongest tone within ±width Hz of f in a channel's last 2^19 samples (≈12 s), to a hundredth of a hertz. */
function toneNear(ch, f, width = 6) {
  const N = 1 << 19;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const off = Math.max(0, ch.length - N);
  for (let i = 0; i < N && off + i < ch.length; i++) re[i] = ch[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  const bin = SR / N;
  let best = 0, at = 0;
  for (let k = Math.floor((f - width) / bin); k <= Math.ceil((f + width) / bin); k++) {
    const p = re[k] * re[k] + im[k] * im[k];
    if (p > best) (best = p), (at = k);
  }
  // a parabola through the peak and its neighbours places it between bins
  const m = (k) => Math.sqrt(re[k] * re[k] + im[k] * im[k]);
  const a = m(at - 1), b = m(at), c = m(at + 1);
  const d = (0.5 * (a - c)) / (a - 2 * b + c || 1);
  return +((at + d) * bin).toFixed(2);
}

/** Loudness as ears weigh it (ITU-R BS.1770 K-weighting, ungated): LUFS. */
function lufs(L, R) {
  const biq = (b0, b1, b2, a0, a1, a2) => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  let w0 = (2 * Math.PI * 1681.974450955532) / SR;
  const A = Math.pow(10, 3.99984385397 / 40);
  let al = Math.sin(w0) / (2 * 0.7071752369554193);
  const c = Math.cos(w0);
  const shelf = biq(A * (A + 1 + (A - 1) * c + 2 * Math.sqrt(A) * al), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - 2 * Math.sqrt(A) * al), A + 1 - (A - 1) * c + 2 * Math.sqrt(A) * al, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - 2 * Math.sqrt(A) * al);
  w0 = (2 * Math.PI * 38.13547087613982) / SR;
  al = Math.sin(w0) / (2 * 0.5003270373253953);
  const hc = Math.cos(w0);
  const hp = biq((1 + hc) / 2, -(1 + hc), (1 + hc) / 2, 1 + al, -2 * hc, 1 - al);
  let sum = 0;
  for (const ch of [L, R]) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      const y = shelf[0] * x + shelf[1] * x1 + shelf[2] * x2 - shelf[3] * y1 - shelf[4] * y2;
      const z = hp[0] * y + hp[1] * y1 + hp[2] * y2 - hp[3] * z1 - hp[4] * z2;
      (x2 = x1), (x1 = x), (y2 = y1), (y1 = y), (z2 = z1), (z1 = z);
      sum += z * z;
    }
  }
  return +(-0.691 + 10 * Math.log10(Math.max(sum / L.length, 1e-12))).toFixed(1);
}

function measure(buf) {
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  let peak = 0, ss = 0, loud = 0;
  const win = SR * 3;
  let ws = 0;
  for (let i = 0; i < L.length; i++) {
    const x = L[i], y = R[i];
    peak = Math.max(peak, Math.abs(x), Math.abs(y));
    const e = (x * x + y * y) / 2;
    ss += e;
    ws += e;
    if (i >= win) {
      const x0 = L[i - win], y0 = R[i - win];
      ws -= (x0 * x0 + y0 * y0) / 2;
    }
    if (i >= win && (i & 1023) === 0) loud = Math.max(loud, ws / win);
  }
  // energy over 4 kHz, from 4096-sample spectra
  const N = 4096;
  const re = new Float64Array(N), im = new Float64Array(N);
  let hi = 0, all = 0;
  for (let off = 0; off + N <= L.length; off += N * 2) {
    for (let i = 0; i < N; i++) (re[i] = (L[off + i] + R[off + i]) / 2), (im[i] = 0);
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      all += p;
      if ((k * SR) / N > 4000) hi += p;
    }
  }
  return { lufs: lufs(L, R), peakDb: db(peak), rmsDb: db(Math.sqrt(ss / L.length)), loudest3sDb: db(Math.sqrt(loud)), hfPct: +((100 * hi) / Math.max(all, 1e-30)).toFixed(3) };
}

const INSTS = ["koto", "shamisen", "bass", "flute", "bell", "rin", "taiko", "shime", "wood", "tok", "drip", "harp", "celesta", "pad", "horn", "reed", "sub", "kick", "brush"];

/**
 * Renders a scene through a ZenPlayer class (its module's own composer), the engine's tick every 100 ms. A scene's
 * `solo` keeps only those instruments ("ground" alone: the strings' ground without the strings).
 */
async function render(mod, scoreMod, s) {
  const secs = s.secs;
  const o = new OfflineAudioContext(2, Math.round(SR * secs), SR);
  const z = new mod.ZenPlayer(o, o.destination, { phone: !!s.phone });
  z.comp = new scoreMod.ZenComposer({ seed: s.seed ?? 7 });
  if (s.mute) z.mute = new Set(s.mute);
  if (s.solo) z.mute = new Set(INSTS.filter((i) => !s.solo.includes(i) && !(i === "pad" && s.solo.includes("ground"))));
  const sync = z.sync.bind(z);
  z.sync = () => {
    sync();
    z.comp.daylight = s.daylight ?? 1;
  };
  try {
    localStorage.setItem("zen.journey", String(Date.now() - (s.journey ?? 0) * 1000));
    localStorage.setItem("zen.binaural", s.binaural === false ? "off" : "on");
  } catch {}
  z.binaural = s.binaural !== false;
  z.setGate(true, 0.01);
  z.play(s.mood, { intensity: s.intensity ?? 0, place: s.place ?? "" });
  clearTimeout(z.timer);
  z.timer = null;
  z.ensure = () => {};
  if (s.solo?.includes("ground") && !s.solo.includes("pad")) for (const g of [z.orch?.dark, z.orch?.bright]) g?.disconnect();
  else if (s.solo?.includes("pad")) z.orch?.groundG.disconnect();
  for (let t = 0.1; t < secs - 0.05; t += 0.1)
    o.suspend(+t.toFixed(3)).then(() => {
      z.tick();
      o.resume();
    });
  const t0 = performance.now();
  const buf = await o.startRendering();
  const ms = performance.now() - t0;
  const info = z.info();
  const out = { ...measure(buf), speed: +((secs * 1000) / ms).toFixed(1), phrases: info.phrases, dropped: info.dropped, late: info.late, cap: info.cap };
  if (info.ears) {
    out.ground = info.ground;
    out.ears = info.ears;
    const heard = [toneNear(buf.getChannelData(0), info.ears[0]), toneNear(buf.getChannelData(1), info.ears[1])];
    out.heard = heard;
    out.heardBeat = +(heard[1] - heard[0]).toFixed(2);
  }
  return { out, buf };
}

function wav(buf) {
  const n = buf.length;
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let peak = 1e-9;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const gain = Math.min(1, 0.5 / peak) * (window.ZEN_WAV.gain ?? 1); // as the game plays it, but never clipping
  const bytes = new Uint8Array(44 + n * 4);
  const v = new DataView(bytes.buffer);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 4, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 4, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) {
    v.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(L[i] * gain * 32767))), true);
    v.setInt16(o + 2, Math.max(-32767, Math.min(32767, Math.round(R[i] * gain * 32767))), true);
  }
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { gainDb: db(gain), b64: btoa(s) };
}

const SCENES = window.ZEN_SCENES ?? [
  { name: "garden, day", mood: "garden", secs: 240, journey: 600 },
  { name: "moonlit, night", mood: "moonlit", secs: 180, daylight: 0, journey: 1300 },
  { name: "stone, a fight", mood: "stone", secs: 120, intensity: 1.6, journey: 100 },
  { name: "garden, phone tier", mood: "garden", secs: 240, journey: 600, phone: true },
];
const now = { mod: await import("/js/engine/zen.js"), score: await import("/js/engine/audio/zen-score.js") };
const old = window.ZEN_OLD ? { mod: await import(window.ZEN_OLD), score: await import(window.ZEN_OLD.replace(/zen\.js$/, "audio/zen-score.js")) } : null;
const out = { scenes: {} };
for (const s of SCENES) {
  const row = { now: (await render(now.mod, now.score, s)).out };
  if (old && !s.phone) row.before = (await render(old.mod, old.score, s)).out;
  out.scenes[s.name] = row;
}
if (window.ZEN_WAV) {
  const { out: m, buf } = await render(now.mod, now.score, window.ZEN_WAV);
  out.wav = { ...m, ...wav(buf) };
}
return out;
