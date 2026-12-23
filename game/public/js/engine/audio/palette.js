// The extended SFX palette, installed into sfx.js's voice and sound tables.
// Same rules as the original sounds: Web Audio only, every pitched note on
// C major pentatonic (C D E G A) so overlapping sounds agree with each other
// and with the soundtrack, short envelopes, the shared room reverb.
//
// k: sfx.js internals { S, hz, voiceOut, sine, hiss, counted, run, sparkle }.
export function palette(k) {
  const { S, hz, voiceOut, sine, hiss, counted, run, sparkle } = k;
  const osc = (type, t, f, end) => {
    const o = S.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    return counted(o, t, end);
  };
  // Linear attack, exponential decay, then exactly 0: the original env() rises
  // exponentially and turns sharply at its peak, which bright voices make audible.
  // (never under 6 ms: a faster rise is heard as a click)
  const envLin = (g, t, peak, a, d) => {
    const p = g.gain;
    const at = Math.max(0.006, a);
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(Math.max(0.0002, peak), t + at);
    p.exponentialRampToValueAtTime(0.0001, t + at + d);
    p.linearRampToValueAtTime(0, t + at + d + 0.005);
  };
  const biquad = (type, f, q) => {
    const b = S.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    if (q) b.Q.value = q;
    return b;
  };

  const voices = {
    // Chip blip: square / triangle / saw with an optional slide (n1 or f1) and a low-pass.
    chip(t, o) {
      const f = o.f || hz(o.n);
      const d = o.d || 0.12;
      const end = t + (o.a || 0.003) + d + 0.08;
      const g = voiceOut(o);
      envLin(g, t, o.g || 0.05, o.a || 0.003, d);
      const a = osc(o.type || "square", t, f, end);
      const f1 = o.f1 || (o.n1 != null ? hz(o.n1) : 0);
      if (f1) a.frequency.exponentialRampToValueAtTime(f1, t + (o.slide || d * 0.8));
      const lp = biquad("lowpass", o.lp || 4200);
      a.connect(lp);
      lp.connect(g);
    },
    // Filtered noise with a sweep: swishes, creaks, rustles, splashes, thrust.
    noise(t, o) {
      const d = o.d || 0.2;
      const end = t + (o.a || 0.004) + d + 0.08;
      const g = voiceOut({ ...o, wet: o.wet ?? 0.15 });
      envLin(g, t, o.g || 0.05, o.a || 0.004, d);
      const n = hiss(t, end);
      const f = biquad(o.type || "bandpass", o.f0 || 1000, o.q || 1);
      f.frequency.setValueAtTime(o.f0 || 1000, t);
      if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + d);
      n.connect(f);
      f.connect(g);
    },
    // Inharmonic ring (anvil, blade, shield): partials at bar-like ratios.
    metal(t, o) {
      const f = o.f || hz(o.n);
      const d = o.d || 0.5;
      const end = t + d + 0.1;
      const g = voiceOut(o);
      envLin(g, t, o.g || 0.05, 0.0025, d);
      [1, 2.76, 5.4, 8.93].forEach((r, i) => {
        if (f * r > 12000) return;
        const s = sine(t, f * r, end);
        const sg = S.ctx.createGain();
        envLin(sg, t, [1, 0.5, 0.3, 0.18][i], 0.0025, d * [1, 0.6, 0.35, 0.2][i]);
        s.connect(sg);
        sg.connect(g);
      });
    },
    // Monster growl: three detuned low saws through a resonant low-pass, a fast
    // tremolo and a band of rasp.
    growl(t, o) {
      const d = o.d || 0.9;
      const end = t + d + 0.15;
      const f = o.f || 55;
      const g = voiceOut({ ...o, wet: 0.25 });
      envLin(g, t, o.g || 0.08, 0.06, d);
      const lp = biquad("lowpass", 300, 6);
      lp.frequency.setValueAtTime(300, t);
      lp.frequency.exponentialRampToValueAtTime(1100, t + d * 0.3);
      lp.frequency.exponentialRampToValueAtTime(260, t + d);
      const trem = S.ctx.createGain();
      trem.gain.value = 0.65;
      const lfo = osc("sine", t, o.rate || 23, end);
      const lg = S.ctx.createGain();
      lg.gain.value = 0.35;
      lfo.connect(lg);
      lg.connect(trem.gain);
      for (const det of [0, 0.6, -0.5]) {
        const s = osc("sawtooth", t, f * (1 + det * 0.02), end);
        s.frequency.exponentialRampToValueAtTime(f * 0.78, t + d);
        s.connect(lp);
      }
      lp.connect(trem);
      trem.connect(g);
      const n = hiss(t, end);
      const bp = biquad("bandpass", 420, 2);
      const ng = S.ctx.createGain();
      envLin(ng, t, 0.5, 0.05, d * 0.8);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(g);
    },
  };

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // Dialogue blips: eight voices, each a pitch set and a character.
  const TYPE = [
    { notes: [76, 79, 81, 84], make: (n) => [{ v: "chip", n, type: "square", g: 0.022, d: 0.035, lp: 3000, wet: 0.05 }] }, // 0 Sendy: bright
    { notes: [52, 55, 57, 60], make: (n) => [{ v: "chip", n, type: "triangle", g: 0.07, d: 0.05, wet: 0.05 }] }, // 1 gruff
    { notes: [88, 91, 93, 96], make: (n) => [{ v: "chip", n, f1: hz(n) * 1.12, type: "sine", g: 0.04, d: 0.03, slide: 0.03, wet: 0.05 }] }, // 2 squeaky
    { notes: [69, 72], make: (n) => [{ v: "bell", n, ratio: 1.5, index: 2.5, g: 0.035, d: 0.05, wet: 0.05 }] }, // 3 robot
    { notes: [67, 69, 72, 74], make: (n) => [{ v: "pluck", n, g: 0.045, d: 0.06, wet: 0.08 }] }, // 4 warm
    { notes: [62, 64, 67], make: (n) => [{ v: "chip", n, type: "sawtooth", g: 0.028, d: 0.04, lp: 1800 }, { v: "noise", f0: hz(n) * 4, q: 4, g: 0.02, d: 0.04, wet: 0 }] }, // 5 raspy
    { notes: [72, 74, 76, 79], make: (n) => [{ v: "chip", n, type: "square", g: 0.018, d: 0.05, lp: 2600 }, { v: "chip", n: n + 12, type: "triangle", g: 0.016, d: 0.04 }] }, // 6 royal
    { notes: [40, 43, 45], make: (n) => [{ v: "chip", n, type: "sawtooth", g: 0.055, d: 0.07, lp: 700 }] }, // 7 monster
  ];

  const hammer = (at = 0) => {
    const n = pick([79, 81, 84]);
    return [
      { v: "metal", n, at, g: 0.045, d: 0.35 },
      { v: "thump", f0: 200, f1: 80, at, g: 0.09, d: 0.12 },
      { v: "noise", f0: 3000, q: 1.5, at, g: 0.04, d: 0.03 },
    ];
  };

  const sounds = {
    // --- UI ---
    hover: () => [{ v: "tick", f: 2637, g: 0.02 }],
    click: () => [{ v: "pop", f0: 1100, f1: 1600, g: 0.045, d: 0.05 }, { v: "tick", at: 0.004, f: 3520, g: 0.025 }],
    back: () => [{ v: "pop", f0: 660, f1: 360, g: 0.055, d: 0.1 }, { v: "pluck", n: 72, at: 0.05, g: 0.035, d: 0.12 }],
    tab: () => [{ v: "pluck", n: 81, g: 0.04, d: 0.08 }, { v: "noise", f0: 3500, q: 2, g: 0.02, d: 0.025 }],
    toggle: (o = {}) =>
      o.on === false
        ? [{ v: "pluck", n: 79, g: 0.045, d: 0.08 }, { v: "pluck", n: 72, at: 0.06, g: 0.045, d: 0.12 }]
        : [{ v: "pluck", n: 72, g: 0.045, d: 0.08 }, { v: "pluck", n: 79, at: 0.06, g: 0.05, d: 0.14 }],
    notify: () => [{ v: "bell", n: 88, g: 0.06, d: 0.35, ratio: 2, index: 1 }, { v: "bell", n: 93, at: 0.11, g: 0.07, d: 0.7, ratio: 2, index: 1 }],
    type: (o = {}) => {
      const v = TYPE[(((o.voice | 0) % 8) + 8) % 8];
      return v.make(pick(v.notes));
    },

    // --- Economy ---
    coins: (o = {}) => {
      const seq = [79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103, 105];
      const c = Math.max(1, Math.min(12, Math.round(Number(o.count) || 5)));
      const each = c > 8 ? 0.04 : 0.05;
      const out = [];
      for (let i = 0; i < c; i++) out.push({ v: "bell", n: seq[i], at: i * each, g: 0.04 + 0.003 * i, d: 0.18, ratio: 3.5, index: 1, pan: i % 2 ? 0.35 : -0.35 });
      out.push({ v: "bell", n: seq[c - 1], at: c * each + 0.02, g: 0.06, d: 0.7 });
      return out.concat(sparkle(c * each + 0.03, 3, 0.025));
    },
    gem: () =>
      [
        { v: "bell", n: 93, g: 0.06, d: 0.9, ratio: 3.5, index: 0.8, wet: 0.6 },
        { v: "bell", n: 100, at: 0.06, g: 0.045, d: 1.1, ratio: 2, index: 0.6, wet: 0.6 },
        { v: "bell", n: 105, at: 0.12, g: 0.03, d: 1.2, ratio: 2, index: 0.5, wet: 0.7 },
      ].concat(sparkle(0.15, 4, 0.025, 96)),
    purchase: () =>
      [
        { v: "noise", type: "highpass", f0: 5000, g: 0.03, d: 0.04 },
        { v: "metal", n: 93, at: 0.03, g: 0.035, d: 0.4 },
        { v: "bell", n: 88, at: 0.09, g: 0.07, d: 0.25 },
        { v: "bell", n: 96, at: 0.16, g: 0.08, d: 0.9 },
      ].concat(sparkle(0.2, 3, 0.03)),
    chest: () =>
      [
        { v: "noise", type: "lowpass", f0: 300, f1: 1400, q: 3, g: 0.04, d: 0.35, a: 0.04 },
        { v: "thump", f0: 160, f1: 60, at: 0.3, g: 0.1, d: 0.25 },
      ].concat(run([72, 76, 79, 84, 88], 0.38, 0.05, "bell", { g: 0.05, d: 0.5, ratio: 2 }), sparkle(0.62, 5, 0.035)),
    reveal: () => [
      { v: "noise", f0: 1200, f1: 4000, q: 1.5, g: 0.035, d: 0.09 },
      { v: "tick", at: 0.08, f: 2093, g: 0.04 },
      { v: "pluck", n: 84, at: 0.1, g: 0.04, d: 0.25 },
    ],
    rare: () =>
      [{ v: "whoosh", f0: 800, f1: 6000, d: 0.6, g: 0.035 }].concat(
        run([81, 84, 88, 91, 93, 96, 100, 103], 0.1, 0.045, "bell", { g: 0.04, d: 0.7, ratio: 2, index: 0.7, wet: 0.6 }),
        [
          { v: "bell", n: 69, at: 0.48, g: 0.06, d: 1.6, ratio: 2 },
          { v: "bell", n: 76, at: 0.48, g: 0.05, d: 1.6, ratio: 2 },
          { v: "bell", n: 81, at: 0.5, g: 0.05, d: 1.8, ratio: 3.5, index: 0.8 },
        ],
        sparkle(0.55, 5, 0.04, 96),
      ),

    // --- Combat ---
    sword: () => [{ v: "noise", f0: 2500, f1: 7000, q: 1.2, g: 0.05, d: 0.12, a: 0.01 }, { v: "metal", n: 93, at: 0.05, g: 0.025, d: 0.35 }],
    crit: () => [
      { v: "thump", f0: 220, f1: 50, g: 0.14, d: 0.3 },
      { v: "noise", type: "highpass", f0: 3000, g: 0.07, d: 0.06 },
      { v: "metal", n: 96, at: 0.01, g: 0.035, d: 0.5 },
      { v: "chip", n: 84, n1: 96, type: "square", at: 0.02, g: 0.03, d: 0.12, lp: 5000 },
      { v: "whoosh", f0: 3000, f1: 600, d: 0.25, g: 0.03 },
    ],
    block: () => [{ v: "metal", n: 72, g: 0.06, d: 0.45 }, { v: "thump", f0: 160, f1: 70, g: 0.09, d: 0.15 }, { v: "noise", f0: 2500, q: 2, g: 0.04, d: 0.03 }],
    magic: () => [{ v: "whoosh", f0: 500, f1: 4000, d: 0.5, g: 0.035 }].concat(run([72, 76, 79, 81, 84, 88, 91, 93], 0, 0.04, "bell", { g: 0.04, d: 0.45, ratio: 1.5, index: 2, wet: 0.6 }), sparkle(0.32, 4, 0.03)),
    "monster-roar": () => [{ v: "growl", f: 55, d: 0.95, g: 0.075 }, { v: "thump", f0: 90, f1: 40, g: 0.06, d: 0.5 }],
    ko: () => [
      { v: "thump", f0: 140, f1: 35, g: 0.15, d: 0.7 },
      { v: "noise", type: "lowpass", f0: 2500, f1: 200, g: 0.06, d: 0.6 },
      { v: "chip", n: 84, n1: 48, type: "square", at: 0.05, g: 0.035, d: 0.6, slide: 0.55, lp: 2400 },
      { v: "metal", n: 67, g: 0.03, d: 0.6 },
    ],
    "victory-hit": () =>
      [
        { v: "thump", f0: 200, f1: 45, g: 0.15, d: 0.4 },
        { v: "noise", type: "highpass", f0: 2500, g: 0.06, d: 0.08 },
        { v: "metal", n: 96, g: 0.03, d: 0.6 },
      ].concat([72, 76, 79, 84].map((n, i) => ({ v: "pluck", n, at: 0.08 + i * 0.012, g: 0.05, d: 0.6 })), sparkle(0.12, 4, 0.03)),

    // --- Building ---
    hammer: () => hammer(0),
    "build-complete": () =>
      hammer(0).concat(
        hammer(0.16),
        run([72, 76, 79, 84], 0.34, 0.06, "pluck", { g: 0.06, d: 0.25 }),
        [84, 88, 91].map((n) => ({ v: "bell", n, at: 0.6, g: 0.05, d: 1.2, ratio: 2 })),
        sparkle(0.62, 5, 0.035),
      ),
    unlock: () => [
      { v: "tick", f: 1760, g: 0.05 },
      { v: "tick", at: 0.07, f: 2349, g: 0.05 },
      { v: "noise", type: "highpass", f0: 4000, g: 0.025, d: 0.04 },
      { v: "whoosh", f0: 600, f1: 3500, at: 0.1, d: 0.35, g: 0.03 },
      { v: "bell", n: 84, at: 0.14, g: 0.06, d: 0.6, ratio: 2 },
      { v: "bell", n: 91, at: 0.2, g: 0.06, d: 0.9, ratio: 2 },
    ],

    // --- Valley ---
    pour: () =>
      Array.from({ length: 7 }, (_, i) => ({ v: "pop", f0: 300 + i * 80 + Math.random() * 60, f1: 620 + i * 120, at: i * 0.07 + Math.random() * 0.02, g: 0.04, d: 0.06, pan: (Math.random() - 0.5) * 0.6 })).concat([
        { v: "noise", type: "lowpass", f0: 800, f1: 1600, g: 0.03, d: 0.6, a: 0.05 },
      ]),
    stamp: () => [{ v: "thump", f0: 180, f1: 60, g: 0.13, d: 0.18 }, { v: "noise", f0: 1800, q: 0.8, g: 0.06, d: 0.07 }, { v: "pluck", n: 67, at: 0.1, g: 0.03, d: 0.2 }],
    purse: () =>
      [{ v: "noise", type: "lowpass", f0: 600, g: 0.04, d: 0.1 }].concat(
        [93, 100, 96, 105, 98].map((n, i) => ({ v: "bell", n, at: 0.03 + i * 0.035 + Math.random() * 0.01, g: 0.03, d: 0.25, ratio: 5.1, index: 1.2, pan: i % 2 ? 0.4 : -0.4 })),
      ),
    beam: () =>
      [
        { v: "chip", n: 57, type: "triangle", g: 0.05, a: 0.25, d: 1.1, wet: 0.5 },
        { v: "chip", n: 64, type: "triangle", g: 0.04, a: 0.25, d: 1.1, wet: 0.5 },
        { v: "whoosh", f0: 400, f1: 2500, d: 1.0, g: 0.025 },
      ].concat(sparkle(0.6, 4, 0.025, 93)),
    boost: () => [
      { v: "noise", type: "lowpass", f0: 200, f1: 3000, q: 1.5, g: 0.07, d: 0.9, a: 0.08 },
      { v: "thump", f0: 70, f1: 40, g: 0.1, d: 0.9 },
      { v: "chip", n: 48, n1: 72, type: "sawtooth", g: 0.025, d: 0.9, lp: 1200 },
    ],
    mill: () => [0, 0.22, 0.44].map((at) => ({ v: "whoosh", f0: 500, f1: 1800, at, d: 0.2, g: 0.035 })).concat([{ v: "thump", f0: 90, f1: 60, g: 0.04, d: 0.6 }]),
    plant: () => [
      { v: "noise", type: "lowpass", f0: 900, g: 0.05, d: 0.1 },
      { v: "thump", f0: 150, f1: 90, g: 0.06, d: 0.1 },
      { v: "pop", f0: 300, f1: 900, at: 0.1, g: 0.06, d: 0.12 },
      { v: "pluck", n: 79, at: 0.16, g: 0.04, d: 0.3 },
    ],
    harvest: () =>
      [{ v: "noise", f0: 3000, f1: 5000, q: 0.8, g: 0.03, d: 0.18 }].concat(run([79, 84, 88], 0.06, 0.06, "pluck", { g: 0.05, d: 0.25 }), [{ v: "bell", n: 93, at: 0.26, g: 0.06, d: 0.6 }], sparkle(0.3, 3, 0.025)),

    // --- Meta ---
    achievement: () =>
      run([72, 76, 79, 84], 0, 0.07, "chip", { type: "square", g: 0.03, d: 0.1, lp: 3500 }).concat(
        [84, 88, 91].map((n) => ({ v: "bell", n, at: 0.3, g: 0.045, d: 1.2, ratio: 2 })),
        sparkle(0.32, 5, 0.035, 91),
        [{ v: "whoosh", f0: 1000, f1: 5000, at: 0.25, d: 0.5, g: 0.02 }],
      ),
    "quest-complete": () => run([76, 79, 84], 0, 0.08, "pluck", { g: 0.06, d: 0.25 }).concat([{ v: "bell", n: 79, at: 0.26, g: 0.06, d: 0.3 }, { v: "bell", n: 84, at: 0.36, g: 0.08, d: 1.0 }], sparkle(0.4, 4, 0.03)),
    streak: (o = {}) => {
      const n = Math.max(1, Math.min(7, Math.round(Number(o.n ?? o.count) || 3)));
      return [{ v: "noise", f0: 600, f1: 2500, q: 0.7, g: 0.04, d: 0.35, a: 0.03 }].concat(run([72, 76, 79, 84, 88, 91, 96].slice(0, Math.min(7, 2 + n)), 0.05, 0.05, "chip", { type: "square", g: 0.025, d: 0.08, lp: 3000 }));
    },
    // the first Sendling's present (meta/sendlings/present.js): a rattle that climbs as the glow builds (0.95 s), the
    // lid bursting (a low boom, a crack, a rush of air, a bright chord), and each of the ten landing on its look
    "gift-charge": () =>
      [
        { v: "noise", type: "lowpass", f0: 180, f1: 2600, q: 2.5, g: 0.05, d: 0.9, a: 0.85 },
        { v: "chip", n: 43, n1: 67, type: "triangle", g: 0.045, a: 0.4, d: 0.55, slide: 0.95, wet: 0.3 },
      ].concat([0, 0.22, 0.4, 0.54, 0.65, 0.74, 0.81, 0.87].map((at, i) => ({ v: "tick", at, f: 900 + i * 160, g: 0.02 + i * 0.004 }))),
    "gift-burst": () =>
      [
        { v: "thump", f0: 210, f1: 38, g: 0.17, d: 0.55 },
        { v: "noise", type: "highpass", f0: 2600, g: 0.07, d: 0.11 },
        { v: "whoosh", f0: 500, f1: 6500, at: 0.02, d: 0.7, g: 0.04 },
      ].concat(
        [79, 84, 88, 91].map((n, i) => ({ v: "bell", n, at: 0.05 + i * 0.012, g: 0.05, d: 1.5, ratio: 2, pan: (i - 1.5) * 0.25 })),
        sparkle(0.16, 5, 0.04, 91),
      ),
    "pick-land": () => [{ v: "pop", f0: 520, f1: 1100, g: 0.045, d: 0.07 }, { v: "pluck", n: pick([84, 86, 88, 91]), at: 0.03, g: 0.035, d: 0.16 }],
    "error-soft": () => [{ v: "pop", f0: 330, f1: 260, g: 0.06, d: 0.1 }, { v: "pluck", n: 67, at: 0.08, g: 0.035, d: 0.18, wet: 0.1 }, { v: "pluck", n: 62, at: 0.18, g: 0.035, d: 0.3, wet: 0.1 }],
  };

  // Minimum gap between two plays of the same sound (ms); everything else keeps 55.
  const gaps = { hover: 70, type: 28, coins: 60, hammer: 45 };
  return { voices, sounds, gaps };
}
