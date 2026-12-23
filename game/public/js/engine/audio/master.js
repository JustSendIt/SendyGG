// The master bus every sound ends in: a fast limiter, then a soft clipper that
// leaves everything below −1 dBFS untouched and cannot output more than
// −0.3 dBFS, so the game can never clip whatever plays at once.

const curves = new Map();
function clipCurve(n = 8192) {
  if (curves.has(n)) return curves.get(n);
  const c = new Float32Array(n);
  const k = 0.89; // −1 dBFS: linear below this
  const ceil = 0.98;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= k ? a : k + (ceil - k) * Math.tanh((a - k) / (ceil - k));
    c[i] = Math.sign(x) * y;
  }
  curves.set(n, c);
  return c;
}

/** Slider value (0..1) to gain: a squared taper, so half-way is about −12 dB. */
export const taper = (v) => {
  const x = Math.max(0, Math.min(1, Number(v)));
  return Number.isFinite(x) ? x * x : 1;
};

/** input → limiter → make-up compensation → soft clip → ctx.destination (or `to`). */
export function masterChain(ctx, to = ctx.destination) {
  const input = ctx.createGain();
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -3;
  lim.knee.value = 0;
  lim.ratio.value = 20;
  lim.attack.value = 0.002;
  lim.release.value = 0.12;
  // The compressor adds automatic make-up gain, (1/fullRangeGain)^0.6; take it
  // back out so anything under the threshold leaves at the level it came in.
  const thr = -3;
  const makeupDb = 0.6 * -(thr + (0 - thr) / 20);
  const comp = ctx.createGain();
  comp.gain.value = Math.pow(10, -makeupDb / 20);
  const clip = ctx.createWaveShaper();
  clip.curve = clipCurve();
  clip.oversample = "none";
  input.connect(lim);
  lim.connect(comp);
  comp.connect(clip);
  clip.connect(to);
  return { input, limiter: lim, clip };
}
