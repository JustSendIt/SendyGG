// The seventeen insides (cabin.js builds them): each true to its own kind of car, in its own paint (P) and accent (A).
// A spec: mats (each a surface: [color, skin, roughness, metal]); dash (its lines); panels (the gauges: gauges.js; at:
// right of, over your eyes and from the dash's lip, m); fit (vents, knobs, switches … on a frame placed the same way);
// wheel; console, lever, handbrake; door; seat, harness, cage; roof (a closed car's: "glass"); extra (its own one-offs).
const INK = "#0d0f12", BLACK = "#17191d", STEEL = "#c3c9d1", ALU = [STEEL, "brushed"], DARKALU = ["#4b5059", "brushed", 0.36], WEAVE = ["#24272c", "carbon"], GLOSS = ["#0a0b0e", "plain", 0.12, 0.1], GRAIN = ["#1a1c20", "grain"];
const hide = (c) => [c, "leather"], suede = (c) => [c, "suede"], holes = (c) => [c, "perforated"], quilt = (c) => [c, "quilt"], cloth = (c) => [c, "cloth"], carpet = (c) => [c, "suede", 1];
const COND = "italic 800 {}px Outfit, system-ui, sans-serif", SLAB = "900 {}px Outfit, system-ui, sans-serif", THIN = "500 {}px Outfit, system-ui, sans-serif", MONO = "700 {}px ui-monospace, Menlo, monospace";
const row = (n, x0, dx, f) => Array.from({ length: n }, (_, i) => f(x0 + i * dx, i));

export const CABINS = {
  // a 90s coupé made to go sideways: a dash turned round its driver, a big tachometer in the middle of three, boost and oil
  // in pods up on the pad, a deep suede wheel, a ball on a stick, a tall handbrake, half a cage
  driftline: (P, A) => ({
    stitch: P, font: COND, harness: P, seat: "bucket", cage: { mat: [P, "plain", 0.3, 0.1] },
    mats: { pad: ["#1d1f23", "grain"], trim: ["#2a2d32", "brushed", 0.5, 0.6], lower: ["#202226", "grain"], door: cloth("#2a2d33"), seat: cloth("#1c1e22"), seat2: cloth(P), head: ["#8a8d92", "suede"], pillar: ["#2a2c30", "grain"], floor: carpet("#15161a"), metal: ALU, hard: GRAIN, rim: suede("#1b1c20") },
    dash: { lip: 0.67, wrap: 0.03, crest: 0.012, drop: 0.02, band: 0.05, scoop: -0.03 },
    panels: [
      { at: [0, -0.222, -0.04], w: 0.33, h: 0.128, hood: "arch", house: "back", bg: "#0b0d10", items: [["dial", 0, 0, 0.06, "rpm", { ink: "#f4f6f8", needle: "#ff4a1c", label: "x1000 r/min", face: "#101317", bold: 1.25 }], ["dial", -0.112, -0.006, 0.047, "speed", { needle: "#ff4a1c", label: "km/h", face: "#101317" }], ["dial", 0.108, 0.018, 0.031, "gas", { needle: "#ff4a1c", max: 100, step: 50, label: "THR", from: 200, to: -20, face: "#101317" }], ["num", 0.108, -0.034, 0.03, "gear", P], ["box", 0, -0.049, 0.05, 0.02, "#1c2b30", 0.002], ["num", 0, -0.049, 0.016, "kmh", "#9ff3ff"], ["text", 0.143, 0.054, 0.0075, "SEND IT", P]] },
      { at: [0.31, -0.148, -0.01], w: 0.18, h: 0.062, tilt: 0.16, turn: 0.42, house: "cans", edge: GRAIN, items: [["dial", -0.058, 0, 0.026, "boost", { max: 2, step: 1, label: "BOOST", needle: P, face: "#0b0d10" }], ["dial", 0, 0, 0.026, "nitro", { max: 100, step: 50, label: "NITRO", needle: P, face: "#0b0d10" }], ["dial", 0.058, 0, 0.026, "gas", { max: 10, step: 5, label: "OIL", needle: P, face: "#0b0d10" }]] },
      { at: [0.345, -0.32, -0.035], w: 0.15, h: 0.05, tilt: 0.3, turn: 0.42, house: "frame", bg: "#0d1a1d", items: [["text", -0.05, 0.013, 0.009, "LAP", "#5fc5d6"], ["num", -0.05, -0.008, 0.024, "lap", "#aef6ff"], ["num", 0.022, -0.008, 0.024, "time", "#aef6ff"], ["text", 0.022, 0.013, 0.009, "TIME", "#5fc5d6"]] },
    ],
    fit: [
      { at: [0.345, -0.385, -0.03], turn: 0.42, tilt: 0.25, items: [["plate", 0, 0.03, 0.19, 0.2, GRAIN, 0.012, 0.03], ["knob", -0.05, -0.01, 0.015, 0.016, GRAIN, A], ["knob", 0, -0.01, 0.015, 0.016, GRAIN, A], ["knob", 0.05, -0.01, 0.015, 0.016, GRAIN, A], ["toggle", -0.045, -0.052], ["toggle", -0.015, -0.052], ["toggle", 0.015, -0.052], ["flip", 0.052, -0.052]] },
      { at: [0.35, -0.255, -0.02], turn: 0.42, tilt: 0.2, items: [["vent", -0.044, 0, 0.076, 0.04, "slats", GRAIN], ["vent", 0.044, 0, 0.076, 0.04, "slats", GRAIN]] },
      { at: [0.98, -0.27, 0.0], turn: 0.3, tilt: 0.2, items: [["vent", 0, 0, 0.09, 0.042, "slats", GRAIN]] },
      { at: [-0.22, -0.27, -0.008], turn: -0.2, tilt: 0.2, items: [["vent", 0, 0, 0.07, 0.042, "slats", GRAIN]] },
    ],
    wheel: { shape: "round", r: 0.17, dish: 0.062, spokes: [[0, 0.034, ["#24262b", "plain", 0.4, 0.5], 3], [180, 0.034, ["#24262b", "plain", 0.4, 0.5], 3], [270, 0.034, ["#24262b", "plain", 0.4, 0.5], 3]], hub: [0.074, 0.074, 0.036], mark: [P, "suede"], emblem: 0.02 },
    console: { form: "tunnel", w: 0.21, y: 0.46, mat: ["#202226", "grain"], lever: [0.02, 0.36] }, lever: { kind: "ball", tall: 0.13, knob: [P, "plain", 0.18, 0.1], size: 0.026, boot: suede("#1b1c20") }, handbrake: [0.075, 0.2, 0.27],
    door: { arm: 0.5, armW: 0.05, pull: "strap", pullMat: [P, "cloth"] },
  }),
  // a wedge's opposite: soft lines, a floating carbon blade across it, one great tachometer, suede in its own magenta
  nightfall: (P, A) => ({
    stitch: P, font: THIN, seat: "bucket", harness: "#22242a",
    mats: { pad: suede("#1a1b20"), trim: WEAVE, lower: suede("#24252b"), door: suede("#1f2026"), seat: hide("#17181c"), seat2: suede(P), head: suede("#1a1b1f"), floor: carpet("#101115"), metal: ["#a9b0ba", "brushed", 0.28], hard: GLOSS, rim: suede("#18191d") },
    dash: { lip: 0.68, wrap: 0.1, crest: 0.02, drop: 0.03, band: 0.022, low: 0.2, line: A },
    panels: [
      { at: [0, -0.216, -0.05], w: 0.27, h: 0.14, hood: "arch", hoodMat: WEAVE, house: "back", bg: "#050608", items: [["dial", 0, 0, 0.068, "rpm", { ink: "#ffffff", needle: A, label: "", face: "#0a0c12", glow: "#1a1424", numbers: true }], ["num", 0, -0.002, 0.034, "gear", "#ffffff"], ["num", 0, -0.04, 0.018, "kmh", A], ["ring", 0, 0, 0.0695, 0.0025, "rpm", A, 60, P], ["text", -0.103, 0.034, 0.0085, "LAP", "#8b93a0"], ["num", -0.103, 0.012, 0.026, "lap", "#ffffff"], ["text", -0.103, -0.016, 0.0085, "PLACE", "#8b93a0"], ["num", -0.103, -0.038, 0.026, "place", "#ffffff"], ["text", 0.103, 0.05, 0.0085, "NITRO", "#8b93a0"], ["bar", 0.103, -0.006, 0.014, 0.09, "nitro", P, 16, A]] },
      { at: [0.36, -0.33, -0.08], w: 0.085, h: 0.17, tilt: 0.55, turn: 0.3, house: "glass", bg: "#07080c", items: [["text", 0, 0.066, 0.009, "THIS LAP", "#8b93a0"], ["num", 0, 0.045, 0.021, "time", "#ffffff"], ["ring", 0, -0.02, 0.031, 0.005, "gas", A, 34, P], ["num", 0, -0.02, 0.018, "kmh", "#ffffff"], ["text", 0, -0.067, 0.008, "km/h", "#8b93a0"]] },
    ],
    fit: [
      { at: [-0.26, -0.268, -0.045], turn: -0.25, tilt: 0.15, items: [["vent", 0, 0, 0.03, 0, "round", WEAVE]] }, { at: [0.98, -0.29, -0.06], turn: 0.4, tilt: 0.15, items: [["vent", 0, 0, 0.03, 0, "round", WEAVE]] },
      { at: [0.62, -0.262, -0.003], turn: 0.1, tilt: 0.1, items: [["vent", 0, 0, 0.2, 0.013, "slot", GLOSS]] },
    ],
    wheel: { shape: "flat", flat: 0.8, arcs: [[-52, 52, suede("#18191d")], [52, 128, WEAVE], [128, 232, suede("#18191d")], [232, 308, WEAVE]], spokes: [[-4, 0.03, WEAVE], [184, 0.03, WEAVE], [270, 0.03, WEAVE, 0, 0.022]], hub: [0.105, 0.07, 0.03], paddles: WEAVE, fit: [["dot", 0.036, -0.02, 0.0065, [P, "plain", 0.3]], ["dot", -0.036, -0.02, 0.0065, ["#e8edf2", "plain", 0.3]]] },
    console: { form: "bridge", w: 0.13, y: 0.45, up: 0.3, top: WEAVE, topTo: 0.9, mat: suede("#1f2026"), fall: 1.7, fit: [["dot", 0, 0.03, 0.017, [P, "glow"]], ["knob", 0, -0.02, 0.021, 0.012, ["#a9b0ba", "knurl"]], ["btn", -0.03, -0.07, 0.02, 0.012], ["btn", 0, -0.07, 0.02, 0.012], ["btn", 0.03, -0.07, 0.02, 0.012]] },
    door: { arm: 0.46, armW: 0.05, rise: 0.12, line: A, pullMat: WEAVE },
  }),
  // all facets: hexagons cut into a folded dash, a flat hexagonal screen, a red guard over the start button, switches in a row
  razor: (P, A) => ({
    stitch: P, font: COND, seat: "bucket", harness: null,
    mats: { pad: ["#17191d", "leather"], trim: ["#3a3f47", "brushed", 0.4], lower: hide("#1d1f24"), door: suede("#22242a"), seat: hide("#17191d"), seat2: suede("#2a2d33"), head: suede("#17181c"), floor: carpet("#101114"), metal: ["#8d949e", "brushed", 0.3], hard: ["#101216", "plain", 0.4], rim: holes("#17181c") },
    dash: { sharp: true, lip: 0.67, wrap: 0.09, crest: 0.004, drop: 0.018, band: 0.052, low: 0.22 },
    panels: [
      { at: [0, -0.222, -0.045], w: 0.255, h: 0.118, hood: "hex", house: "back", bg: "#060809", items: [["line", -0.115, -0.04, -0.07, 0.045, 0.002, "#2d333a"], ["line", 0.115, -0.04, 0.07, 0.045, 0.002, "#2d333a"], ["line", -0.07, 0.045, 0.07, 0.045, 0.002, "#2d333a"], ["bar", 0, 0.033, 0.13, 0.013, "rpm", P, 30, "#ff3527"], ["num", 0, -0.008, 0.052, "gear", "#ffffff"], ["num", 0, -0.045, 0.021, "kmh", P], ["bar", -0.085, -0.02, 0.008, 0.055, "nitro", P, 9], ["bar", 0.085, -0.02, 0.008, 0.055, "gas", A, 9], ["text", -0.105, 0.045, 0.0075, "NITRO", "#8b949e"], ["text", 0.106, 0.045, 0.0075, "GAS", "#8b949e"]] },
      { at: [0.365, -0.322, -0.05], w: 0.16, h: 0.085, tilt: 0.45, turn: 0.3, house: "glass", bg: "#060809", items: [["text", -0.05, 0.028, 0.008, "LAP", "#8b949e"], ["num", -0.05, 0.004, 0.03, "lap", "#ffffff"], ["num", 0.026, 0.004, 0.027, "time", P], ["text", 0.026, 0.028, 0.008, "TIME", "#8b949e"], ["bar", 0, -0.028, 0.14, 0.006, "speed", A, 28, P]] },
    ],
    fit: [
      { at: [0.365, -0.234, -0.018], turn: 0.25, tilt: 0.12, items: [["vent", -0.045, 0, 0.082, 0.045, "hex", [P, "plain", 0.3, 0.2]], ["vent", 0.045, 0, 0.082, 0.045, "hex", [P, "plain", 0.3, 0.2]]] },
      { at: [-0.23, -0.262, -0.03], turn: -0.25, tilt: 0.12, items: [["vent", 0, 0, 0.08, 0.045, "hex", ["#8d949e", "brushed"]]] }, { at: [0.96, -0.275, -0.03], turn: 0.3, tilt: 0.12, items: [["vent", 0, 0, 0.08, 0.045, "hex", ["#8d949e", "brushed"]]] },
      { at: [0.365, -0.395, -0.07], turn: 0.3, tilt: 0.7, items: [["hexplate", 0, 0, 0.2, 0.05, ["#101216", "plain", 0.4], 0.02], ...row(6, -0.075, 0.03, (x, i) => ["toggle", x, 0, undefined, i === 0 ? [P, "plain", 0.4] : null, ["#8d949e", "brushed"]])] },
      { at: [0.66, -0.275, 0.0], turn: 0.1, tilt: 0.12, items: [["hexplate", 0, 0, 0.26, 0.03, WEAVE, 0.01, 0.35], ["glow", 0, -0.018, 0.2, 0.0018, P]] },
    ],
    wheel: { shape: "both", flat: 0.76, top: 0.9, arcs: [[-48, 48, holes("#17181c")], [48, 132, hide("#17181c")], [132, 228, holes("#17181c")], [228, 312, WEAVE]], spokes: [[-8, 0.032, ["#101216", "plain", 0.35]], [188, 0.032, ["#101216", "plain", 0.35]], [270, 0.036, ["#8d949e", "brushed"], 0, 0.018]], hub: [0.12, 0.09, 0.02], hex: true, paddles: ["#8d949e", "brushed"], fit: [["dot", 0, -0.034, 0.0075, ["#e02a2a", "plain", 0.3]], ["btn", -0.046, 0.005, 0.014, 0.012], ["btn", 0.046, 0.005, 0.014, 0.012], ["btn", -0.04, -0.018, 0.014, 0.009], ["btn", 0.04, -0.018, 0.014, 0.009]] },
    console: { form: "tunnel", w: 0.22, y: 0.47, top: WEAVE, fit: [["hexplate", 0, 0.045, 0.11, 0.085, ["#22252a", "brushed", 0.4], 0.008], ["flip", 0, 0.05], ["btn", -0.036, 0.05, 0.02, 0.03], ["btn", 0.036, 0.05, 0.02, 0.03], ["knob", 0, -0.03, 0.019, 0.012, ["#8d949e", "knurl"]]] },
    door: { arm: 0.48, line: P, pullMat: [P, "cloth"], pull: "strap" },
  }),
  // sixteen cylinders and good manners: tan leather, one long polished arc from dash to armrest, four jeweled dials down it,
  // a big round speedometer that ends at five hundred
  quadrocket: (P, A) => ({
    stitch: "#f1e4cf", font: THIN, seat: "gt",
    mats: { pad: hide("#1b2233"), trim: ["#d9dee4", "brushed", 0.16], lower: hide("#9a6238"), door: hide("#a2683c"), doorLow: hide("#1b2233"), seat: hide("#a2683c"), seat2: quilt("#a2683c"), head: suede("#d8c7ac"), pillar: hide("#1b2233"), floor: carpet("#1a2030"), metal: ["#e4e8ec", "brushed", 0.12], hard: GLOSS, rim: hide("#1b2233") },
    dash: { lip: 0.66, wrap: 0.05, crest: 0.014, drop: 0.012, band: 0.014 },
    panels: [
      { at: [0, -0.217, -0.035], w: 0.34, h: 0.132, hood: "arch", house: "cans", edge: ["#e4e8ec", "brushed", 0.12], items: [["dial", 0, 0, 0.064, "speed", { ink: "#f5f1e6", needle: "#ff3b1f", label: "km/h", face: "#0c111c", ring: "#aeb6c0", max: 500, step: 50 }], ["num", 0, -0.043, 0.02, "gear", "#f5f1e6"], ["dial", -0.118, -0.004, 0.044, "rpm", { ink: "#f5f1e6", needle: "#ff3b1f", face: "#0c111c", ring: "#aeb6c0", label: "x1000" }], ["dial", 0.118, -0.004, 0.044, "boost", { max: 1100, step: 550, ink: "#f5f1e6", needle: "#ff3b1f", face: "#0c111c", ring: "#aeb6c0", label: "kW" }]] },
      ...[0, 1, 2, 3].map((i) => ({ at: [0.37, -0.292 - i * 0.048, -0.045 - i * 0.032], w: 0.044, h: 0.044, tilt: 0.6, turn: 0.2, house: "none", items: [["dial", 0, 0, 0.0185, ["nitro", "boost", "gas", "brake"][i], { max: 100, step: 50, sub: false, ink: "#f5f1e6", needle: A, face: "#0c111c", ring: "#e4e8ec" }]] })).slice(0, 2),
    ],
    fit: [
      { at: [0.37, -0.36, -0.09], turn: 0.2, tilt: 0.6, items: [["plate", 0, 0.03, 0.062, 0.23, ["#e4e8ec", "brushed", 0.12], 0.03, 0.02], ["knob", 0, -0.035, 0.0185, 0.016, ["#e4e8ec", "knurl", 0.2]], ["knob", 0, -0.082, 0.0185, 0.016, ["#e4e8ec", "knurl", 0.2]]] },
      { at: [-0.23, -0.272, -0.012], turn: -0.2, items: [["vent", 0, 0, 0.09, 0.022, "slot"]] }, { at: [0.98, -0.28, -0.012], turn: 0.3, items: [["vent", 0, 0, 0.09, 0.022, "slot"]] }, { at: [0.64, -0.272, 0.004], turn: 0.1, items: [["vent", 0, 0, 0.13, 0.02, "slot"]] },
    ],
    wheel: { shape: "round", r: 0.178, dish: 0.03, arcs: [[-40, 40, hide("#a2683c")], [40, 140, hide("#1b2233")], [140, 220, hide("#a2683c")], [220, 320, hide("#1b2233")]], spokes: [[0, 0.028, ["#e4e8ec", "brushed", 0.12]], [180, 0.028, ["#e4e8ec", "brushed", 0.12]], [270, 0.02, ["#e4e8ec", "brushed", 0.12], 0, 0.02]], hub: [0.09, 0.078, 0.037], pad: hide("#1b2233"), paddles: ["#e4e8ec", "brushed", 0.12], fit: [["dot", 0.056, 0, 0.007, ["#e4e8ec", "knurl"]], ["dot", -0.056, 0, 0.007, ["#e4e8ec", "knurl"]]] },
    console: { form: "tunnel", w: 0.17, y: 0.46, waist: 0.25, mat: hide("#a2683c"), rail: ["#e4e8ec", "brushed", 0.1], rest: hide("#a2683c"), lever: [0, 0.3], fit: [["plate", 0, -0.02, 0.05, 0.16, ["#e4e8ec", "brushed", 0.14], 0.024]] }, lever: { kind: "stub", tall: 0.05, knob: ["#e4e8ec", "brushed", 0.1], size: 0.02, boot: hide("#a2683c") },
    door: { arm: 0.5, armW: 0.09, pullMat: ["#e4e8ec", "brushed", 0.1] },
    extra: ({ K, F, bar, lip }) => K.add(bar([[0.09, F.cy + 0.012, lip + 0.16], [0.075, F.cy + 0.006, lip - 0.01], [0.062, F.cy - 0.12, lip - 0.08], [0.058, 0.52, lip - 0.2], [0.055, 0.485, F.ez + 0.1], [0.045, 0.47, F.ez - 0.26]], 0.0075, 0.0055, { seg: 40, rad: 10 }), ["#f0f3f6", "brushed", 0.08]),
  }),
  // no engine to talk about: a white cabin with nothing on it, a yoke, one curved glass across, a glass roof over you
  voltage: (P, A) => ({
    stitch: null, font: THIN, seat: "gt", roof: "glass",
    mats: { pad: suede("#3a4048"), trim: ["#eef1f4", "plain", 0.25], lower: hide("#e6e9ec"), door: hide("#e6e9ec"), doorLow: suede("#3a4048"), seat: hide("#eceff2"), seat2: holes("#dfe4e8"), head: suede("#4a5058"), pillar: suede("#3a4048"), floor: carpet("#2b3036"), metal: ["#dfe4ea", "brushed", 0.2], hard: ["#20242a", "plain", 0.3], rim: hide("#2a2f36") },
    dash: { lip: 0.7, wrap: 0.12, crest: 0, drop: 0, band: 0.03, low: 0.2, line: A },
    panels: [
      { at: [0, -0.222, -0.07], w: 0.3, h: 0.1, tilt: 0.25, house: "glass", bg: "#05070a", round: 0.014, items: [["num", 0, 0.002, 0.05, "kmh", "#ffffff"], ["text", 0, -0.034, 0.009, "km/h", "#8a94a0"], ["ring", -0.1, 0, 0.036, 0.005, "gas", A, 40, P], ["text", -0.1, 0, 0.0095, "POWER", "#c9d2dc"], ["ring", 0.1, 0, 0.036, 0.005, "nitro", P, 40, A], ["text", 0.1, 0, 0.0095, "NITRO", "#c9d2dc"]] },
      { at: [0.36, -0.235, -0.075], w: 0.34, h: 0.12, tilt: 0.25, turn: 0.24, house: "glass", bg: "#05070a", round: 0.014, items: [["text", -0.11, 0.036, 0.01, "LAP", "#8a94a0"], ["num", -0.11, 0.004, 0.044, "lap", "#ffffff"], ["text", 0.03, 0.036, 0.01, "THIS LAP", "#8a94a0"], ["num", 0.03, 0.004, 0.044, "time", "#ffffff"], ["bar", 0, -0.042, 0.29, 0.005, "speed", A, 40, P], ["num", 0.135, 0.004, 0.044, "place", A]] },
    ],
    fit: [{ at: [0.36, -0.335, 0.0], turn: 0.1, tilt: 0.1, items: [["vent", 0, 0, 0.36, 0.011, "slot", ["#dfe4ea", "brushed", 0.2]]] }, { at: [-0.24, -0.275, -0.04], turn: -0.3, tilt: 0.1, items: [["vent", 0, 0, 0.07, 0.011, "slot"]] }],
    wheel: { shape: "yoke", r: 0.168, flat: 0.62, dish: 0.022, bare: true, thick: 1.08, arcs: [[150, 390, hide("#2a2f36")]], spokes: [[0, 0.05, ["#20242a", "plain", 0.3]], [180, 0.05, ["#20242a", "plain", 0.3]]], hub: [0.16, 0.07, 0.03], pad: hide("#2a2f36"), stalks: false, fit: [["dot", -0.058, 0, 0.011, ["#3a4048", "knurl", 0.4, 0.3]], ["dot", 0.058, 0, 0.011, ["#3a4048", "knurl", 0.4, 0.3]], ["glow", 0, -0.026, 0.05, 0.0018, A]] },
    console: { form: "bridge", w: 0.2, y: 0.43, up: 0.34, mat: hide("#e6e9ec"), rest: hide("#3a4048"), fall: 1.4, fit: [["plate", 0, 0.01, 0.12, 0.15, GLOSS, 0.03], ["glow", 0, 0.06, 0.07, 0.0016, A]] },
    door: { arm: 0.48, armW: 0.08, line: A, pullMat: ["#dfe4ea", "brushed", 0.2], speaker: ["#c9ced4", "brushed"] },
  }),
  // light above all: bare tub, orange stripes, a slim gauge that rides on the column, one upright screen, straps for handles
  longsend: (P) => ({
    stitch: P, font: SLAB, seat: "bucket", harness: P,
    mats: { pad: suede("#202227"), trim: WEAVE, lower: WEAVE, door: WEAVE, doorLow: WEAVE, seat: suede("#1d1f23"), seat2: suede("#2a2c32"), head: suede("#1b1c20"), floor: ["#1c1e22", "carbon", 0.5], metal: ["#9aa1aa", "brushed", 0.3], hard: ["#121418", "plain", 0.4], rim: suede("#1c1d21") },
    dash: { lip: 0.69, wrap: 0.02, crest: 0, drop: 0.006, band: 0.02, low: 0.15, face: 0.1 },
    panels: [
      { at: [0, -0.21, -0.075], w: 0.25, h: 0.088, tilt: 0.28, house: "frame", hood: "brow", hoodMat: suede("#202227"), bg: "#07080a", items: [["bar", 0, 0.034, 0.23, 0.01, "rpm", "#f4f6f8", 44, P], ["num", 0, -0.008, 0.052, "gear", "#ffffff"], ["num", -0.08, -0.006, 0.034, "kmh", "#ffffff"], ["text", -0.08, -0.031, 0.008, "km/h", "#8b929b"], ["num", 0.08, -0.006, 0.02, "time", P], ["text", 0.08, -0.031, 0.008, "LAP TIME", "#8b929b"]] },
      { at: [0.35, -0.305, -0.06], w: 0.1, h: 0.17, tilt: 0.4, turn: 0.38, house: "frame", bg: "#07080a", items: [["text", 0, 0.068, 0.01, "NITRO", "#8b929b"], ["ring", 0, 0.025, 0.033, 0.006, "nitro", P, 36], ["num", -0.022, -0.045, 0.03, "lap", "#ffffff"], ["text", -0.022, -0.07, 0.008, "LAP", "#8b929b"], ["num", 0.022, -0.045, 0.03, "place", P], ["text", 0.022, -0.07, 0.008, "PLACE", "#8b929b"]] },
    ],
    fit: [
      { at: [-0.23, -0.262, 0.0], turn: -0.25, tilt: 0.1, items: [["vent", 0, 0, 0.06, 0.05, "slats", WEAVE]] }, { at: [0.36, -0.198, -0.01], turn: 0.2, tilt: 0.1, items: [["vent", 0, -0.012, 0.13, 0.026, "slats", WEAVE]] }, { at: [0.97, -0.265, 0.0], turn: 0.3, tilt: 0.1, items: [["vent", 0, 0, 0.06, 0.05, "slats", WEAVE]] },
      { at: [0.35, -0.42, -0.075], turn: 0.38, tilt: 0.5, items: [["knob", -0.026, 0, 0.016, 0.016, ["#9aa1aa", "knurl"], P], ["knob", 0.026, 0, 0.016, 0.016, ["#9aa1aa", "knurl"], P]] },
    ],
    wheel: { shape: "flat", flat: 0.86, r: 0.17, dish: 0.028, thick: 0.95, mark: [P, "suede"], spokes: [[4, 0.024, WEAVE], [176, 0.024, WEAVE], [270, 0.024, WEAVE, 2]], hub: [0.092, 0.066, 0.028], paddles: WEAVE },
    console: { form: "tunnel", w: 0.16, y: 0.42, up: 0.4, mat: WEAVE, fall: 1.6, fit: [["dot", 0, 0.05, 0.014, [P, "plain", 0.3]], ["btn", 0, 0.01, 0.03, 0.02], ["btn", 0, -0.02, 0.03, 0.02], ["btn", 0, -0.05, 0.03, 0.02]] },
    door: { arm: 0.42, armW: 0.02, pull: "strap", pullMat: [P, "cloth"], speaker: false }, wall: WEAVE,
  }),
  // no roof: saddle leather in the sun, two round dials under a cowl in the car's own gold, an open metal gate
  sendster: (P) => ({
    stitch: "#fff3da", font: THIN, seat: "gt", mirror: true,
    mats: { pad: hide("#5a3018"), trim: [P, "plain", 0.22, 0.3], lower: hide("#8a4b24"), door: hide("#8a4b24"), doorLow: hide("#5a3018"), seat: hide("#8f4f27"), seat2: ["#8f4f27", "ribs", 0.7], head: hide("#5a3018"), floor: carpet("#3a2214"), metal: ["#d9dde2", "brushed", 0.2], hard: ["#1a1513", "plain", 0.4], rim: hide("#4a2612") },
    dash: { lip: 0.61, wrap: 0.02, crest: 0.018, twin: 0.018, drop: 0, band: 0.066, low: 0.24 },
    panels: [
      { at: [0, -0.222, -0.03], w: 0.25, h: 0.116, hood: "twin", hoodMat: [P, "plain", 0.2, 0.3], house: "cans", edge: ["#e6e9ec", "brushed", 0.12], items: [["dial", -0.062, 0, 0.054, "rpm", { ink: "#1a1513", face: "#f3e9d2", glow: "#fbf4e2", ring: "#cfc3a8", needle: "#c8281c", cap: "#2a1c14", soft: "#5a4a38", label: "x1000" }], ["dial", 0.062, 0, 0.054, "speed", { ink: "#1a1513", face: "#f3e9d2", glow: "#fbf4e2", ring: "#cfc3a8", needle: "#c8281c", cap: "#2a1c14", soft: "#5a4a38", label: "km/h" }], ["num", -0.062, -0.036, 0.018, "gear", "#1a1513"]] },
      { at: [0.35, -0.275, -0.02], w: 0.17, h: 0.056, turn: 0.22, tilt: 0.16, house: "cans", edge: ["#e6e9ec", "brushed", 0.12], items: [["dial", -0.056, 0, 0.0235, "nitro", { max: 100, step: 50, ink: "#1a1513", face: "#f3e9d2", ring: "#cfc3a8", needle: "#c8281c", label: "NITRO", soft: "#5a4a38" }], ["dial", 0, 0, 0.0235, "gas", { max: 100, step: 50, ink: "#1a1513", face: "#f3e9d2", ring: "#cfc3a8", needle: "#c8281c", label: "FUEL", soft: "#5a4a38" }], ["dial", 0.056, 0, 0.0235, "boost", { max: 10, step: 5, ink: "#1a1513", face: "#f3e9d2", ring: "#cfc3a8", needle: "#c8281c", label: "OIL", soft: "#5a4a38" }]] },
    ],
    fit: [
      { at: [0.35, -0.345, -0.01], turn: 0.22, tilt: 0.25, items: [["plate", 0, 0, 0.2, 0.045, ["#d9dde2", "brushed", 0.25], 0.02], ...row(5, -0.07, 0.035, (x) => ["toggle", x, 0])] },
      { at: [-0.23, -0.275, -0.006], turn: -0.2, tilt: 0.12, items: [["vent", 0, 0, 0.027, 0, "round"]] }, { at: [0.58, -0.275, -0.004], turn: 0.14, tilt: 0.12, items: [["vent", 0, 0, 0.027, 0, "round"]] }, { at: [0.94, -0.275, -0.006], turn: 0.24, tilt: 0.12, items: [["vent", 0, 0, 0.027, 0, "round"]] },
    ],
    wheel: { shape: "round", r: 0.18, dish: 0.036, thick: 0.86, spokes: [[0, 0.026, ["#e6e9ec", "brushed", 0.14], 3], [180, 0.026, ["#e6e9ec", "brushed", 0.14], 3], [270, 0.026, ["#e6e9ec", "brushed", 0.14], 3]], hub: [0.066, 0.066, 0.032], pad: hide("#4a2612"), plain: true, emblem: 0.018 },
    console: { form: "tunnel", w: 0.2, y: 0.47, mat: hide("#8a4b24"), rest: hide("#5a3018"), lever: [0, 0.3] }, lever: { kind: "gate", tall: 0.13, knob: ["#eef1f4", "brushed", 0.08], size: 0.022 },
    door: { arm: 0.5, armW: 0.05, pull: "strap", pullMat: hide("#5a3018") }, wall: hide("#8a4b24"),
  }),
  // a tool: no dash to speak of, a screen in a cut-off wheel, a board of switches, a full cage, a net where a window would be
  sector: (P) => ({
    stitch: null, font: MONO, seat: "bucket", harness: P, cage: { full: true, mat: ["#d7dbe0", "plain", 0.4, 0.15] }, visors: false,
    mats: { pad: ["#1c1e22", "carbon", 0.6], trim: WEAVE, lower: WEAVE, door: WEAVE, doorLow: WEAVE, seat: suede("#17181b"), seat2: suede("#22242a"), head: WEAVE, floor: ["#1a1c20", "carbon", 0.5], metal: ["#a4abb4", "brushed", 0.3], hard: ["#0f1114", "plain", 0.5], rim: suede("#17181b") },
    dash: { lip: 0.74, wrap: 0, crest: -0.01, drop: 0.0, band: 0.012, low: 0.12, face: 0.02 },
    panels: [
      { wheel: true, at: [0, 0.004, 0], w: 0.118, h: 0.066, bg: "#040506", round: 0.005, items: [["leds", 0, 0.027, 0.108, 13, 0], ["num", 0, 0.0, 0.034, "gear", "#ffffff"], ["num", -0.038, 0.004, 0.018, "kmh", P], ["num", 0.038, 0.004, 0.0135, "time", "#ffffff"], ["text", -0.038, -0.01, 0.006, "KM/H", "#808890"], ["text", 0.038, -0.01, 0.006, "LAP TIME", "#808890"], ["bar", 0, -0.025, 0.106, 0.005, "nitro", P, 24], ["num", 0.02, -0.012, 0.001, "lap", "#000000"]] },
      { at: [0.33, -0.27, -0.13], w: 0.115, h: 0.055, tilt: 0.45, turn: 0.45, house: "frame", stalk: true, bg: "#040506", items: [["text", -0.034, 0.016, 0.0075, "LAP", "#808890"], ["num", -0.034, -0.006, 0.028, "lap", "#ffffff"], ["text", 0.03, 0.016, 0.0075, "PLACE", "#808890"], ["num", 0.03, -0.006, 0.028, "place", P]] },
    ],
    fit: [
      { at: [0.35, -0.375, -0.13], turn: 0.42, tilt: 0.75, items: [["plate", 0, 0, 0.24, 0.13, ["#1c1f24", "plain", 0.6, 0.2], 0.008, 0.02], ...[-1, 1].flatMap((a) => [-1, 1].map((b) => ["screw", a * 0.11, b * 0.055])), ...row(5, -0.08, 0.03, (x, i) => ["toggle", x, 0.03, undefined, [["#ff5530", "#ffd23c", "#3df06a", "#5cc8ff", "#ffffff"][i], "plain", 0.4], P]), ["flip", 0.085, 0.025], ...row(4, -0.075, 0.042, (x, i) => ["knob", x, -0.03, 0.0125, 0.014, ["#2a2d33", "knurl", 0.5, 0.2], ["#ff5530", "#ffd23c", "#3df06a", "#5cc8ff"][i]]), ["tag", 0.0, -0.053, 0.16, 0.004, P]] },
      { at: [-0.2, -0.235, -0.05], turn: -0.3, tilt: 0.05, items: [["vent", 0, 0, 0.024, 0, "jet", WEAVE]] },
    ],
    wheel: { shape: "box", r: 0.142, flat: 0.72, dish: 0.004, bare: true, thick: 1.12, arcs: [[-36, 36, ["#17181b", "ribs", 0.9]], [36, 144, WEAVE], [144, 216, ["#17181b", "ribs", 0.9]], [216, 324, WEAVE]], spokes: [[0, 0.05, WEAVE], [180, 0.05, WEAVE], [90, 0.09, WEAVE]], hub: [0.2, 0.128, 0.026], pad: WEAVE, screen: true, paddles: WEAVE, stalks: false,
      fit: [...[-1, 1].flatMap((s) => [["dot", s * 0.078, 0.04, 0.008, [s < 0 ? "#ff3b30" : "#34d058", "plain", 0.35]], ["dot", s * 0.078, 0.012, 0.007, [s < 0 ? "#2f8cff" : "#ffd23c", "plain", 0.35]], ["knob", s * 0.05, -0.045, 0.0115, 0.013, ["#2a2d33", "knurl", 0.5, 0.2], P], ["dot", s * 0.08, -0.022, 0.006, ["#eef0f2", "plain", 0.35]]]), ["knob", 0, -0.046, 0.0115, 0.013, [P, "knurl", 0.4, 0]], ["dot", -0.024, -0.047, 0.005, ["#ff7a1f", "plain", 0.35]], ["dot", 0.024, -0.047, 0.005, ["#c05cff", "plain", 0.35]]] },
    console: { form: "none" }, door: { arm: 0.44, armW: 0.0, pull: "strap", pullMat: [P, "cloth"], speaker: false, net: ["#24262b", "cloth"] }, wall: WEAVE, mat: ["#2a2d32", "knurl", 0.5, 0.6],
    extra: ({ K, F, V, turned, placed, bar, low, lip }) => { K.add(turned([[0, 0], [0.05, 0], [0.056, 0.012], [0.056, 0.3], [0.04, 0.33], [0.014, 0.34], [0.014, 0.37], [0, 0.37]], low ? 10 : 22).rotateZ(Math.PI / 2), ["#d8202a", "plain", 0.3], placed([-0.18, 0.25, F.ez + 0.62])), K.add(bar([V(-0.33, -0.21, F.lip + 0.02), V(0.36, -0.2, F.lip + 0.02), V(1.05, -0.21, F.lip + 0.02)], 0.021, 0.021, { seg: 12, rad: 10 }), ["#d7dbe0", "plain", 0.4, 0.15]); void lip; },
  }),
  // a jet's: each of you in a cell of your own, a tall spine with a stair of keys between, a squared wheel, cyan edges
  pulse: (P, A) => ({
    stitch: A, font: COND, seat: "bucket",
    mats: { pad: suede("#23262c"), trim: ["#2b3037", "brushed", 0.35], lower: hide("#dfe2ea"), door: hide("#dfe2ea"), doorLow: suede("#23262c"), seat: hide("#e4e7ee"), seat2: holes("#2a2e35"), head: suede("#23262c"), floor: carpet("#17191e"), metal: ["#8f97a2", "brushed", 0.26], hard: ["#12151a", "plain", 0.35], rim: hide("#1a1d22") },
    dash: { sharp: false, lip: 0.665, wrap: 0.12, crest: 0.004, drop: 0.026, band: 0.028, spine: 0.012, line: A },
    panels: [
      { at: [0, -0.222, -0.05], w: 0.29, h: 0.112, hood: "slab", house: "back", bg: "#04070a", items: [["ring", 0, 0, 0.05, 0.007, "rpm", A, 54, "#ff3b30"], ["num", 0, 0.006, 0.036, "gear", "#ffffff"], ["num", 0, -0.028, 0.016, "kmh", A], ["bar", -0.095, 0.02, 0.07, 0.009, "nitro", A, 14], ["text", -0.095, 0.037, 0.0085, "E-BOOST", "#7e8a96"], ["num", -0.095, -0.014, 0.022, "time", "#ffffff"], ["text", -0.095, -0.037, 0.0085, "LAP TIME", "#7e8a96"], ["num", 0.075, 0.006, 0.034, "lap", "#ffffff"], ["text", 0.075, -0.024, 0.0085, "LAP", "#7e8a96"], ["num", 0.115, 0.006, 0.034, "place", A], ["text", 0.115, -0.024, 0.0085, "PLACE", "#7e8a96"]] },
      { at: [0.345, -0.265, -0.08], w: 0.12, h: 0.09, tilt: 0.42, turn: 0.5, house: "frame", bg: "#04070a", items: [["text", 0, 0.034, 0.008, "FRONT", "#7e8a96"], ["bar", 0, 0.022, 0.09, 0.008, "gas", A, 18], ["text", 0, 0.0, 0.008, "REAR", "#7e8a96"], ["bar", 0, -0.012, 0.09, 0.008, "boost", "#ff8a3d", 18], ["text", 0, -0.032, 0.0085, "BRAKE", "#7e8a96"]] },
    ],
    fit: [
      { at: [0.35, -0.372, -0.13], turn: 0.5, tilt: 0.78, items: [["plate", 0, -0.03, 0.055, 0.2, ["#12151a", "plain", 0.35], 0.01, 0.014], ...row(8, 0.048, -0.022, (y, i) => ["btn", 0, y, 0.034, 0.014, undefined, i % 3 ? null : A])] },
      { at: [-0.24, -0.27, -0.055], turn: -0.35, tilt: 0.1, items: [["vent", 0, 0, 0.075, 0.03, "hex"]] }, { at: [0.62, -0.278, 0.0], turn: 0.1, tilt: 0.1, items: [["vent", 0, 0, 0.11, 0.024, "hex"]] },
    ],
    wheel: { shape: "box", r: 0.166, flat: 0.8, dish: 0.03, arcs: [[-44, 44, holes("#1a1d22")], [44, 136, hide("#1a1d22")], [136, 224, holes("#1a1d22")], [224, 316, WEAVE]], spokes: [[-6, 0.028, ["#8f97a2", "brushed"]], [186, 0.028, ["#8f97a2", "brushed"]], [270, 0.03, WEAVE, 0, 0.026]], hub: [0.105, 0.075, 0.018], paddles: ["#8f97a2", "brushed"], fit: [["glow", 0, -0.03, 0.06, 0.002, A], ["btn", -0.066, 0, 0.016, 0.026], ["btn", 0.066, 0, 0.016, 0.026], ["dot", 0.034, 0.024, 0.006, [A, "plain", 0.3]]] },
    console: { form: "tunnel", w: 0.17, y: 0.55, up: 0.22, back: 0.5, mat: suede("#23262c"), rail: ["#8f97a2", "brushed"], end: -0.36, fall: 3 }, door: { arm: 0.52, armW: 0.06, line: A },
  }),
  // drifts like the coupé, but a bruiser: red twin-stitched leather, two deep pods, a slab of machined metal, dials in a row
  ember: (P, A) => ({
    stitch: P, font: SLAB, seat: "bucket", harness: "#101114", cage: { mat: ["#24272c", "plain", 0.45, 0.2] },
    mats: { pad: hide("#1a1b1f"), trim: ["#8b9098", "brushed", 0.38], lower: hide("#1d1e22"), door: hide(P), doorLow: hide("#1a1b1f"), seat: hide("#1a1b1f"), seat2: ["#a8152a", "ribs", 0.75], head: suede("#26282d"), floor: carpet("#17181c"), metal: ["#c0c5cc", "brushed", 0.24], hard: ["#121317", "plain", 0.4], rim: hide("#17181b") },
    dash: { lip: 0.66, wrap: 0.02, crest: 0.01, twin: 0.02, drop: 0, band: 0.085, low: 0.27 },
    panels: [
      { at: [0, -0.22, -0.05], w: 0.27, h: 0.122, hood: "twin", house: "cans", edge: ["#c0c5cc", "brushed", 0.2], items: [["dial", -0.066, 0, 0.056, "rpm", { ink: "#fff6ea", needle: "#ffb340", face: "#140a0b", label: "x1000 rpm", bold: 1.5, ring: "#4a1a20" }], ["dial", 0.066, 0, 0.056, "speed", { ink: "#fff6ea", needle: "#ffb340", face: "#140a0b", label: "km/h", bold: 1.3, ring: "#4a1a20" }], ["num", 0, 0.034, 0.026, "gear", "#ffb340"], ["num", -0.066, -0.038, 0.014, "lap", "#ffb340"]] },
      { at: [0.36, -0.228, -0.025], w: 0.2, h: 0.066, tilt: 0.15, turn: 0.28, house: "cans", edge: ["#c0c5cc", "brushed", 0.2], items: [["dial", -0.066, 0, 0.0285, "boost", { max: 30, step: 10, needle: "#ffb340", ink: "#fff6ea", face: "#140a0b", label: "PSI" }], ["dial", 0, 0, 0.0285, "nitro", { max: 100, step: 50, needle: "#ffb340", ink: "#fff6ea", face: "#140a0b", label: "NITRO" }], ["dial", 0.066, 0, 0.0285, "gas", { max: 120, step: 60, needle: "#ffb340", ink: "#fff6ea", face: "#140a0b", label: "TEMP" }]] },
      { at: [0.36, -0.332, -0.035], w: 0.15, h: 0.06, tilt: 0.2, turn: 0.28, house: "frame", bg: "#160d08", items: [["num", 0, -0.006, 0.034, "time", "#ffb340"], ["text", 0, 0.021, 0.0085, "LAP TIME", "#a87b3c"]] },
    ],
    fit: [
      { at: [0.36, -0.4, -0.04], turn: 0.28, tilt: 0.3, items: [["plate", 0, 0.0, 0.2, 0.05, ["#8b9098", "brushed", 0.38], 0.008, 0.02], ...row(3, -0.06, 0.06, (x) => ["knob", x, 0, 0.018, 0.02, ["#c0c5cc", "knurl"], "#ffb340"])] },
      { at: [-0.225, -0.27, -0.01], turn: -0.2, tilt: 0.1, items: [["vent", 0, 0, 0.031, 0, "jet"]] }, { at: [0.68, -0.272, -0.004], turn: 0.15, tilt: 0.1, items: [["vent", 0, 0, 0.031, 0, "jet"], ["screw", -0.07, 0.025], ["screw", 0.13, 0.025], ["screw", -0.07, -0.025], ["screw", 0.13, -0.025]] }, { at: [1.0, -0.275, -0.01], turn: 0.3, tilt: 0.1, items: [["vent", 0, 0, 0.031, 0, "jet"]] },
    ],
    wheel: { shape: "flat", flat: 0.84, r: 0.176, dish: 0.044, thick: 1.12, mark: [P, "leather"], spokes: [[8, 0.03, ["#c0c5cc", "brushed", 0.24]], [172, 0.03, ["#c0c5cc", "brushed", 0.24]], [270, 0.022, ["#c0c5cc", "brushed", 0.24], 0, 0.024]], hub: [0.1, 0.088, 0.042], pad: hide("#17181b"), emblem: 0.018 },
    console: { form: "tunnel", w: 0.22, y: 0.48, mat: hide("#1d1e22"), top: ["#8b9098", "brushed", 0.38], rest: hide(P), lever: [0.015, 0.34] }, lever: { kind: "seq", tall: 0.17, knob: ["#17181b", "ribs"], boot: hide("#17181b") }, handbrake: [0.085, 0.16, 0.25], handbrakeGrip: [P, "ribs", 0.8],
    door: { arm: 0.53, armW: 0.07 },
  }),
  // a weekend away at three hundred: two soft brows, cream and violet, round vents like jewels, a red dial on the wheel, and
  // a slim strip of glass for whoever's beside you
  orbit: (P, A) => ({
    stitch: P, font: THIN, seat: "gt",
    mats: { pad: hide("#2a1d45"), trim: WEAVE, lower: hide("#efe6d6"), door: hide("#efe6d6"), doorLow: hide("#2a1d45"), seat: hide("#efe6d6"), seat2: quilt("#efe6d6"), head: suede("#e3d8c4"), pillar: hide("#2a1d45"), floor: carpet("#241a38"), metal: ["#d5dae0", "brushed", 0.2], hard: GLOSS, rim: hide("#2a1d45") },
    dash: { lip: 0.665, wrap: 0.04, crest: 0.022, twin: 0.022, drop: 0, band: 0.018, low: 0.23 },
    panels: [
      { at: [0, -0.214, -0.05], w: 0.31, h: 0.12, hood: "arch", house: "back", bg: "#07060c", items: [["dial", 0, 0, 0.058, "rpm", { ink: "#ffffff", needle: "#ff3b30", face: "#1b1230", glow: "#35245c", label: "x1000", ring: "#8f7cc4" }], ["num", 0, -0.036, 0.024, "gear", "#ffffff"], ["num", -0.105, 0.012, 0.034, "kmh", "#ffffff"], ["text", -0.105, -0.014, 0.0085, "km/h", "#a79cc4"], ["bar", -0.105, -0.034, 0.07, 0.006, "gas", P, 16, A], ["num", 0.105, 0.012, 0.021, "time", "#ffffff"], ["text", 0.105, -0.014, 0.0085, "THIS LAP", "#a79cc4"], ["bar", 0.105, -0.034, 0.07, 0.006, "nitro", A, 16]] },
      { at: [0.75, -0.262, -0.012], w: 0.24, h: 0.036, tilt: 0.12, turn: 0.05, house: "glass", bg: "#07060c", items: [["num", -0.085, 0, 0.024, "kmh", "#ffffff"], ["text", -0.05, -0.004, 0.009, "km/h", "#a79cc4"], ["text", 0.02, 0, 0.0095, "LAP", "#a79cc4"], ["num", 0.045, 0, 0.024, "lap", A], ["num", 0.09, 0, 0.024, "place", "#ffffff"]] },
    ],
    fit: [
      { at: [0.37, -0.262, -0.028], turn: 0.12, tilt: 0.14, items: [["vent", -0.066, 0, 0.027, 0, "round"], ["vent", 0, 0.004, 0.027, 0, "round"], ["vent", 0.066, 0, 0.027, 0, "round"]] },
      { at: [-0.225, -0.27, -0.02], turn: -0.2, tilt: 0.14, items: [["vent", 0, 0, 0.027, 0, "round"]] }, { at: [1.0, -0.275, -0.02], turn: 0.3, tilt: 0.14, items: [["vent", 0, 0, 0.027, 0, "round"]] },
      { at: [0.365, -0.352, -0.06], turn: 0.2, tilt: 0.5, items: [["plate", 0, 0, 0.18, 0.034, ["#d5dae0", "brushed", 0.2], 0.016], ["dot", 0, 0, 0.0135, ["#d8202a", "plain", 0.25]], ["btn", -0.05, 0, 0.034, 0.018], ["btn", 0.05, 0, 0.034, 0.018]] },
    ],
    wheel: { shape: "flat", flat: 0.84, r: 0.174, dish: 0.03, arcs: [[-50, 50, hide("#2a1d45")], [50, 130, WEAVE], [130, 230, hide("#2a1d45")], [230, 310, hide("#2a1d45")]], spokes: [[-2, 0.032, ["#101116", "plain", 0.25]], [182, 0.032, ["#101116", "plain", 0.25]], [270, 0.03, ["#d5dae0", "brushed", 0.2]]], hub: [0.108, 0.08, 0.038], pad: hide("#2a1d45"), paddles: WEAVE, fit: [["knob", 0.04, -0.03, 0.0095, 0.01, ["#d8202a", "plain", 0.3], "#ffffff"], ["dot", -0.04, -0.03, 0.009, ["#d8202a", "plain", 0.3]], ["btn", -0.062, 0.006, 0.013, 0.018], ["btn", 0.062, 0.006, 0.013, 0.018]] },
    console: { form: "bridge", w: 0.17, y: 0.48, up: 0.3, mat: hide("#efe6d6"), top: WEAVE, rest: hide("#efe6d6"), fall: 2, fit: [["btn", 0, 0.045, 0.04, 0.022, ["#d5dae0", "brushed", 0.2]], ["btn", 0, 0.01, 0.04, 0.022, ["#d5dae0", "brushed", 0.2]], ["btn", 0, -0.025, 0.04, 0.022, ["#d5dae0", "brushed", 0.2]]] },
    door: { arm: 0.52, armW: 0.085, pullMat: ["#d5dae0", "brushed", 0.18] },
  }),
  // drawn for the wind: pale and calm, one lens of glass before you like a visor, a titanium keel, nothing that sticks out
  comet: (P) => ({
    stitch: "#ffffff", font: THIN, seat: "bucket", shell: ["#e9edf1", "plain", 0.25],
    mats: { pad: suede("#5d6a78"), trim: ["#b9bfc4", "brushed", 0.3], lower: hide("#dde6ee"), door: hide("#dde6ee"), doorLow: suede("#5d6a78"), seat: hide("#e8eef3"), seat2: suede("#7d8c9c"), head: suede("#8b98a6"), floor: carpet("#39424c"), metal: ["#c6cacc", "brushed", 0.24], hard: ["#2a3038", "plain", 0.35], rim: hide("#4a5561") },
    dash: { lip: 0.7, wrap: 0.16, crest: 0.0, drop: 0.0, band: 0.012, low: 0.19, scoop: 0.02 },
    panels: [
      { at: [0, -0.205, -0.075], w: 0.36, h: 0.066, tilt: 0.24, house: "glass", bg: "#06090c", round: 0.033, items: [["num", 0, 0.002, 0.042, "kmh", "#ffffff"], ["bar", 0, -0.026, 0.26, 0.0035, "rpm", P, 60, "#ffffff"], ["num", -0.078, 0.002, 0.036, "gear", P], ["num", 0.092, 0.002, 0.02, "time", "#ffffff"], ["num", -0.128, 0.002, 0.02, "lap", "#ffffff"], ["text", -0.148, 0.002, 0.0085, "LAP", "#8fa0af"], ["text", 0.15, 0.002, 0.0085, "TIME", "#8fa0af"]] },
      { at: [0.362, -0.3, -0.13], w: 0.07, h: 0.07, tilt: 0.7, turn: 0.3, house: "glass", bg: "#06090c", round: 0.035, items: [["ring", 0, 0, 0.029, 0.004, "nitro", P, 40, "#ffffff"], ["text", 0, 0, 0.0095, "NITRO", "#dfe9f2"]] },
    ],
    fit: [{ at: [0.5, -0.243, 0.0], turn: 0.05, tilt: 0.05, items: [["vent", 0, 0, 0.62, 0.008, "slot", ["#c6cacc", "brushed", 0.24]]] }, { at: [-0.25, -0.243, -0.05], turn: -0.4, tilt: 0.05, items: [["vent", 0, 0, 0.09, 0.008, "slot"]] }],
    wheel: { shape: "both", flat: 0.78, top: 0.92, r: 0.17, dish: 0.024, thick: 0.96, arcs: [[-60, 60, hide("#4a5561")], [60, 120, ["#c6cacc", "brushed", 0.26]], [120, 240, hide("#4a5561")], [240, 300, ["#c6cacc", "brushed", 0.26]]], spokes: [[0, 0.04, ["#c6cacc", "brushed", 0.26]], [180, 0.04, ["#c6cacc", "brushed", 0.26]]], hub: [0.13, 0.05, 0.024], pad: hide("#4a5561"), stalks: false, paddles: ["#c6cacc", "brushed", 0.26] },
    console: { form: "bridge", w: 0.1, y: 0.44, up: 0.3, mat: ["#b9bfc4", "brushed", 0.3], fall: 1.4, end: -0.3, fit: [["dot", 0, 0.03, 0.014, [P, "glow"]], ["knob", 0, -0.02, 0.018, 0.01, ["#c6cacc", "knurl"]]] },
    door: { arm: 0.45, armW: 0.05, rise: 0.1, pullMat: ["#c6cacc", "brushed", 0.26], speaker: ["#c6cacc", "brushed"] },
  }),
  // the long way home: walnut and quilted leather, bullseye vents in chrome, a clock in the middle, a big thin wheel, two
  // more seats behind
  meridian: (P, A) => ({
    stitch: "#d9c7a4", font: THIN, seat: "gt", rear: true,
    mats: { pad: hide("#1f2a36"), trim: ["#8a5227", "wood"], lower: hide("#1f2a36"), door: quilt("#c9b28c"), doorLow: hide("#1f2a36"), seat: hide("#c9b28c"), seat2: quilt("#c9b28c"), head: suede("#d9ccb4"), pillar: hide("#c9b28c"), floor: carpet("#28323d"), metal: ["#eef0f2", "brushed", 0.08], hard: ["#141a20", "plain", 0.3], rim: hide("#1f2a36") },
    dash: { lip: 0.65, wrap: 0.0, crest: 0.012, drop: 0, band: 0.09, low: 0.27 },
    panels: [
      { at: [0, -0.218, -0.035], w: 0.29, h: 0.122, hood: "arch", house: "cans", edge: ["#eef0f2", "brushed", 0.06], items: [["dial", -0.076, 0, 0.054, "speed", { ink: "#fbf6ea", needle: "#e8462e", face: "#101a24", label: "km/h", ring: "#c9ced4" }], ["dial", 0.076, 0, 0.054, "rpm", { ink: "#fbf6ea", needle: "#e8462e", face: "#101a24", label: "x1000", ring: "#c9ced4" }], ["num", 0, 0.012, 0.032, "gear", "#fbf6ea"], ["num", 0, -0.024, 0.018, "lap", A]] },
      { at: [0.375, -0.232, -0.012], w: 0.062, h: 0.062, tilt: 0.12, turn: 0.1, house: "cans", edge: ["#eef0f2", "brushed", 0.06], items: [["dial", 0, 0, 0.028, "nitro", { max: 12, step: 3, sub: false, from: 90, to: -270, ink: "#101a24", face: "#f6f0e0", glow: "#fffaf0", ring: "#c9ced4", needle: "#101a24", soft: "#5a5040", label: "NITRO", labelAt: 0.32 }]] },
      { at: [0.375, -0.338, -0.03], w: 0.18, h: 0.068, tilt: 0.2, turn: 0.14, house: "frame", edge: ["#eef0f2", "brushed", 0.1], bg: "#0b1219", items: [["num", -0.03, -0.004, 0.03, "time", "#fbf6ea"], ["text", -0.03, 0.021, 0.009, "THIS LAP", "#92a3b3"], ["num", 0.062, -0.004, 0.03, "place", A], ["text", 0.062, 0.021, 0.009, "PLACE", "#92a3b3"]] },
    ],
    fit: [
      { at: [0.375, -0.262, -0.004], turn: 0.08, tilt: 0.1, items: [["vent", -0.082, 0, 0.031, 0, "round"], ["vent", 0.082, 0, 0.031, 0, "round"], ["dot", -0.05, -0.035, 0.005, ["#eef0f2", "brushed", 0.08], 0.02], ["dot", 0.05, -0.035, 0.005, ["#eef0f2", "brushed", 0.08], 0.02]] },
      { at: [-0.225, -0.265, -0.004], turn: -0.15, tilt: 0.1, items: [["vent", 0, 0, 0.031, 0, "round"]] }, { at: [0.98, -0.268, -0.002], turn: 0.2, tilt: 0.1, items: [["vent", 0, 0, 0.031, 0, "round"]] },
      { at: [0.375, -0.402, -0.035], turn: 0.14, tilt: 0.3, items: [...row(5, -0.07, 0.035, (x) => ["btn", x, 0, 0.028, 0.014, ["#eef0f2", "brushed", 0.1]])] },
    ],
    wheel: { shape: "round", r: 0.186, dish: 0.028, thick: 0.92, arcs: [[-42, 42, hide("#1f2a36")], [42, 138, ["#8a5227", "wood"]], [138, 222, hide("#1f2a36")], [222, 318, ["#8a5227", "wood"]]], spokes: [[-6, 0.026, hide("#1f2a36")], [186, 0.026, hide("#1f2a36")], [270, 0.026, ["#eef0f2", "brushed", 0.08]]], hub: [0.1, 0.1, 0.049], pad: hide("#1f2a36"), emblem: 0.019, paddles: ["#eef0f2", "brushed", 0.1] },
    console: { form: "tunnel", w: 0.22, y: 0.49, mat: hide("#1f2a36"), top: ["#8a5227", "wood"], rest: quilt("#c9b28c"), rail: ["#eef0f2", "brushed", 0.08], lever: [0, 0.34], fit: [["knob", 0, -0.05, 0.022, 0.014, ["#eef0f2", "knurl", 0.16]]] }, lever: { kind: "stub", tall: 0.055, knob: ["#eef0f2", "brushed", 0.06], size: 0.021, boot: hide("#1f2a36") },
    door: { arm: 0.54, armW: 0.09, pullMat: ["#eef0f2", "brushed", 0.08] },
  }),
  // the panel's out and the sky's in: a driver's side and a passenger's, split by an orange fin; toggles overhead on the bar
  solstice: (P, A) => ({
    stitch: A, font: SLAB, seat: "bucket",
    mats: { pad: hide("#24282a"), trim: [P, "plain", 0.25, 0.2], lower: hide("#2a2f31"), door: suede("#33393b"), doorLow: hide("#24282a"), seat: hide("#24282a"), seat2: cloth(A), head: ["#24282a", "suede"], floor: carpet("#1a1d1f"), metal: ["#b4bac0", "brushed", 0.3], hard: ["#14171a", "plain", 0.4], rim: hide("#1f2325") },
    dash: { lip: 0.665, wrap: 0.04, crest: 0.01, drop: 0.045, band: 0.026, low: 0.23 },
    panels: [
      { at: [0, -0.22, -0.045], w: 0.28, h: 0.12, hood: "brow", house: "back", bg: "#080a0b", items: [["dial", 0.0, 0.002, 0.056, "rpm", { ink: "#ffffff", needle: A, face: "#0f1213", label: "", ring: A }], ["num", 0, -0.034, 0.024, "gear", "#ffffff"], ["num", -0.098, 0.016, 0.032, "kmh", "#ffffff"], ["text", -0.098, -0.008, 0.0085, "km/h", "#8f989c"], ["num", -0.098, -0.032, 0.022, "lap", A], ["bar", 0.098, 0.016, 0.066, 0.009, "nitro", P, 14], ["text", 0.098, 0.033, 0.0085, "NITRO", "#8f989c"], ["num", 0.098, -0.022, 0.021, "time", "#ffffff"]] },
      { at: [0.335, -0.298, -0.05], w: 0.15, h: 0.085, tilt: 0.35, turn: 0.42, house: "frame", bg: "#080a0b", items: [["dial", -0.036, 0, 0.03, "boost", { max: 2, step: 1, needle: A, face: "#0f1213", label: "BOOST" }], ["dial", 0.036, 0, 0.03, "gas", { max: 100, step: 50, needle: A, face: "#0f1213", label: "GAS" }]] },
    ],
    fit: [
      { at: [0.335, -0.375, -0.07], turn: 0.42, tilt: 0.45, items: [["plate", 0, 0, 0.17, 0.05, ["#14171a", "plain", 0.4], 0.01, 0.012], ...row(4, -0.054, 0.036, (x, i) => ["toggle", x, 0, undefined, i === 3 ? [A, "plain", 0.4] : null])] },
      { at: [0.335, -0.228, -0.03], turn: 0.4, tilt: 0.12, items: [["vent", 0, 0, 0.13, 0.03, "slats", [A, "plain", 0.35]]] }, { at: [-0.23, -0.27, -0.02], turn: -0.25, tilt: 0.12, items: [["vent", 0, 0, 0.066, 0.04, "slats", [A, "plain", 0.35]]] }, { at: [0.98, -0.31, -0.02], turn: 0.3, tilt: 0.12, items: [["vent", 0, 0, 0.066, 0.04, "slats", [A, "plain", 0.35]]] },
    ],
    wheel: { shape: "flat", flat: 0.8, dish: 0.034, r: 0.171, mark: [A, "leather"], spokes: [[2, 0.028, ["#b4bac0", "brushed", 0.3], 2], [178, 0.028, ["#b4bac0", "brushed", 0.3], 2], [270, 0.028, ["#b4bac0", "brushed", 0.3], 0, 0.02]], hub: [0.094, 0.072, 0.03], paddles: [A, "plain", 0.35] },
    console: { form: "tunnel", w: 0.19, y: 0.47, mat: hide("#2a2f31"), rail: [A, "leather"], top: ["#14171a", "plain", 0.4], fit: [["dot", 0, 0.045, 0.015, [A, "plain", 0.3]], ["knob", 0, 0, 0.02, 0.014, ["#b4bac0", "knurl"]], ["btn", -0.03, -0.04, 0.024, 0.014], ["btn", 0.03, -0.04, 0.024, 0.014]] },
    door: { arm: 0.5, pull: "strap", pullMat: [A, "cloth"] },
    extra: ({ K, F, bar, lip }) => K.add(bar([[0.1, F.cy + 0.002, F.cz - 0.12], [0.1, F.cy + 0.01, lip + 0.1], [0.095, F.cy - 0.005, lip - 0.02], [0.09, F.cy - 0.1, lip - 0.05], [0.09, 0.55, lip - 0.06]], 0.0095, 0.02, { seg: 26, rad: 10, up: [1, 0, 0] }), [A, "leather"]),
  }),
  // wool, light and glass from pillar to pillar: the quietest place on the circuit, under a sky as long as the car
  aurora: (P, A) => ({
    stitch: null, font: THIN, seat: "gt", roof: "glass",
    mats: { pad: cloth("#3b3a52"), trim: ["#cfc9e6", "plain", 0.4], lower: cloth("#77739c"), door: cloth("#77739c"), doorLow: cloth("#3b3a52"), seat: cloth("#8b87ad"), seat2: ["#a29ec4", "quilt", 0.9], head: suede("#4a4866"), floor: carpet("#2a2940"), metal: ["#d8d6e4", "brushed", 0.22], hard: ["#1a1926", "plain", 0.3], rim: hide("#34334a") },
    dash: { lip: 0.67, wrap: 0.0, crest: 0, drop: 0, band: 0.03, low: 0.2, line: A },
    panels: [
      { at: [0.36, -0.214, -0.03], w: 1.06, h: 0.092, tilt: 0.2, house: "glass", bg: "#05050c", round: 0.012, items: [["num", -0.36, 0.004, 0.046, "kmh", "#ffffff"], ["text", -0.36, -0.03, 0.009, "km/h", "#8f8cb4"], ["ring", -0.46, 0, 0.034, 0.005, "gas", A, 40, P], ["text", -0.46, 0, 0.0095, "POWER", "#d4d2ee"], ["ring", -0.26, 0, 0.034, 0.005, "nitro", P, 40, A], ["text", -0.26, 0, 0.0095, "NITRO", "#d4d2ee"], ["text", -0.1, 0.03, 0.01, "LAP", "#8f8cb4"], ["num", -0.1, -0.002, 0.04, "lap", "#ffffff"], ["text", 0.04, 0.03, 0.01, "THIS LAP", "#8f8cb4"], ["num", 0.04, -0.002, 0.04, "time", "#ffffff"], ["text", 0.17, 0.03, 0.01, "PLACE", "#8f8cb4"], ["num", 0.17, -0.002, 0.04, "place", A], ["bar", 0.37, 0.0, 0.24, 0.03, "speed", A, 48, P]] },
    ],
    fit: [{ at: [0.36, -0.29, -0.01], turn: 0, tilt: 0.05, items: [["vent", 0, 0, 0.9, 0.009, "slot", ["#d8d6e4", "brushed", 0.22]]] }],
    wheel: { shape: "both", flat: 0.84, top: 0.9, r: 0.172, dish: 0.02, bare: true, thick: 1.04, arcs: [[-90, 270, hide("#34334a")]], spokes: [[0, 0.058, ["#1a1926", "plain", 0.3]], [180, 0.058, ["#1a1926", "plain", 0.3]]], hub: [0.15, 0.062, 0.03], pad: hide("#34334a"), stalks: false, fit: [["glow", -0.055, 0, 0.022, 0.002, A], ["glow", 0.055, 0, 0.022, 0.002, A]] },
    console: { form: "bridge", w: 0.24, y: 0.44, up: 0.36, mat: cloth("#77739c"), top: ["#cfc9e6", "plain", 0.4], topTo: 0.5, rest: cloth("#8b87ad"), fall: 1.3, fit: [["glow", 0, 0.07, 0.12, 0.0018, A], ["dot", 0, 0.0, 0.024, ["#d8d6e4", "knurl", 0.3]]] },
    door: { arm: 0.5, armW: 0.09, line: A, pullMat: ["#d8d6e4", "brushed", 0.22], speaker: ["#d8d6e4", "brushed"] },
  }),
  // a race car with doors: two grips and no top to its wheel, a display on the column with its own shift lights, a keypad in
  // colors, bars across the doors, everything else left in the workshop
  apex: (P, A) => ({
    stitch: null, font: MONO, seat: "bucket", harness: A, cage: { full: true, mat: ["#23262b", "plain", 0.5, 0.2] }, visors: false,
    mats: { pad: suede("#141518"), trim: [A, "plain", 0.4], lower: ["#1c1e22", "carbon"], door: ["#1c1e22", "carbon"], doorLow: ["#1c1e22", "carbon"], seat: suede("#17181b"), seat2: suede(A), head: ["#1c1e22", "carbon", 0.5], floor: ["#8d9299", "knurl", 0.5, 0.7], metal: ["#7d848d", "brushed", 0.34], hard: ["#101215", "plain", 0.5], rim: suede("#17181b") },
    dash: { lip: 0.7, wrap: 0.0, crest: 0.008, drop: 0.02, band: 0.008, low: 0.17, face: 0.08, sharp: true },
    panels: [
      { at: [0, -0.2, -0.085], w: 0.21, h: 0.1, tilt: 0.24, house: "frame", bg: "#030405", items: [["leds", 0, 0.04, 0.19, 15, 0], ["num", 0, -0.004, 0.056, "gear", A], ["num", -0.07, 0.01, 0.026, "kmh", "#ffffff"], ["text", -0.07, -0.01, 0.008, "KM/H", "#7d858d"], ["num", 0.066, 0.01, 0.021, "time", "#ffffff"], ["text", 0.066, -0.01, 0.008, "LAP TIME", "#7d858d"], ["num", -0.07, -0.032, 0.022, "lap", A], ["num", 0.05, -0.032, 0.022, "place", A], ["text", -0.045, -0.033, 0.008, "LAP", "#7d858d"], ["text", 0.082, -0.033, 0.008, "PLACE", "#7d858d"]] },
    ],
    fit: [
      { at: [0.345, -0.3, -0.13], turn: 0.5, tilt: 0.5, items: [["plate", 0, 0, 0.17, 0.13, ["#101215", "plain", 0.5], 0.012, 0.03], ...["#ff3b30", "#ffd23c", "#34d058", "#2f8cff", "#ffffff", "#ff7a1f", "#c05cff", "#28d7d7"].map((c, i) => ["btn", -0.055 + (i % 4) * 0.037, 0.035 - (i >> 2) * 0.034, 0.028, 0.025, [c, "plain", 0.45]]), ["knob", -0.045, -0.042, 0.016, 0.018, ["#2a2d33", "knurl", 0.5, 0.2], A], ["knob", 0, -0.042, 0.016, 0.018, ["#2a2d33", "knurl", 0.5, 0.2], A], ["flip", 0.05, -0.042]] },
      { at: [-0.21, -0.225, -0.07], turn: -0.35, tilt: 0.05, items: [["vent", 0, 0, 0.026, 0, "jet", [A, "plain", 0.4]]] },
    ],
    wheel: { shape: "gt", r: 0.15, flat: 0.86, dish: 0.012, bare: true, thick: 1.15, arcs: [[-58, 52, suede("#17181b")], [128, 238, suede("#17181b")]], spokes: [[22, 0.034, ["#1c1e22", "carbon"]], [158, 0.034, ["#1c1e22", "carbon"]], [-26, 0.034, ["#1c1e22", "carbon"]], [206, 0.034, ["#1c1e22", "carbon"]]], hub: [0.17, 0.1, 0.03], pad: ["#1c1e22", "carbon"], paddles: ["#7d848d", "brushed", 0.34], stalks: false, emblem: 0.015,
      fit: [...[-1, 1].flatMap((s) => [["dot", s * 0.066, 0.03, 0.0085, [s < 0 ? "#ff3b30" : A, "plain", 0.35]], ["dot", s * 0.066, 0.004, 0.0075, [s < 0 ? "#2f8cff" : "#ffffff", "plain", 0.35]], ["dot", s * 0.038, 0.034, 0.006, [s < 0 ? "#ff7a1f" : "#34d058", "plain", 0.35]], ["knob", s * 0.05, -0.032, 0.011, 0.012, ["#2a2d33", "knurl", 0.5, 0.2], A]])] },
    console: { form: "tunnel", w: 0.14, y: 0.4, up: 0.42, mat: ["#1c1e22", "carbon"], fall: 1.8, fit: [["knob", 0, 0.02, 0.018, 0.02, [A, "knurl", 0.4, 0]]] },
    door: { arm: 0.44, armW: 0.0, pull: "strap", pullMat: [A, "cloth"], speaker: false }, wall: ["#1c1e22", "carbon"], mat: ["#6d727a", "knurl", 0.5, 0.7],
  }),
  // it leaves the road: rubber where hands land, a bar to hold on to, a compass and a tilt meter up in pods, bolts you can
  // see, and the light bar's switches over your head
  dune: (P, A) => ({
    stitch: P, font: SLAB, seat: "bucket", harness: "#2a2c28", cage: { mat: ["#33362f", "plain", 0.6, 0.1] },
    mats: { pad: ["#2a2b27", "grain"], trim: [P, "plain", 0.35, 0.1], lower: ["#34352f", "grain"], door: ["#4a4a3e", "cloth"], doorLow: ["#2a2b27", "grain"], seat: cloth("#3d3e35"), seat2: cloth("#5b5b4a"), head: suede("#3a3b35"), floor: ["#1e1f1c", "ribs"], metal: ["#9a9d9a", "brushed", 0.42], hard: ["#1e1f1c", "grain"], rim: ["#1f201d", "perforated", 0.8] },
    dash: { lip: 0.655, wrap: 0.02, crest: 0.0, drop: 0.0, band: 0.03, low: 0.26, sharp: true },
    panels: [
      { at: [0, -0.222, -0.045], w: 0.27, h: 0.116, hood: "slab", house: "back", bg: "#0c0e0a", items: [["dial", -0.07, 0, 0.05, "rpm", { ink: "#f4f1e2", needle: P, face: "#15170f", label: "x1000", bold: 1.4 }], ["dial", 0.07, 0, 0.05, "speed", { ink: "#f4f1e2", needle: P, face: "#15170f", label: "km/h", bold: 1.2 }], ["num", 0, 0.03, 0.03, "gear", A], ["num", 0, -0.034, 0.02, "lap", "#f4f1e2"]] },
      { at: [0.32, -0.15, 0.03], w: 0.15, h: 0.074, tilt: 0.12, turn: 0.4, house: "cans", edge: ["#1e1f1c", "grain"], items: [["dial", -0.038, 0, 0.032, "gas", { max: 45, step: 15, from: 160, to: 20, needle: P, ink: "#f4f1e2", face: "#15170f", label: "TILT", bold: 1.4 }], ["dial", 0.038, 0, 0.032, "nitro", { max: 100, step: 50, needle: A, ink: "#f4f1e2", face: "#15170f", label: "NITRO", bold: 1.4 }]] },
      { at: [0.35, -0.3, -0.03], w: 0.17, h: 0.075, tilt: 0.25, turn: 0.35, house: "frame", bg: "#0c0e0a", items: [["num", 0, -0.008, 0.036, "time", "#f4f1e2"], ["text", 0, 0.024, 0.01, "THIS LAP", "#a5a48c"]] },
    ],
    fit: [
      { at: [0.35, -0.385, -0.04], turn: 0.35, tilt: 0.3, items: [["plate", 0, 0, 0.21, 0.055, ["#1e1f1c", "grain"], 0.01, 0.02], ...row(3, -0.065, 0.065, (x) => ["knob", x, 0, 0.021, 0.022, ["#2c2d28", "ribs", 0.9], P])] },
      { at: [0.35, -0.245, -0.01], turn: 0.3, tilt: 0.12, items: [["vent", -0.046, 0, 0.075, 0.034, "slats", ["#1e1f1c", "grain"]], ["vent", 0.046, 0, 0.075, 0.034, "slats", ["#1e1f1c", "grain"]]] },
      { at: [-0.23, -0.27, -0.01], turn: -0.2, tilt: 0.12, items: [["vent", 0, 0, 0.066, 0.045, "slats", ["#1e1f1c", "grain"]]] },
      { at: [0.75, -0.26, -0.012], turn: 0, tilt: 0.05, items: [["screw", -0.17, 0], ["screw", -0.1, 0], ["screw", 0.1, 0], ["screw", 0.17, 0]] },
    ],
    wheel: { shape: "round", r: 0.18, dish: 0.045, thick: 1.22, mark: [P, "leather"], spokes: [[0, 0.036, ["#1e1f1c", "plain", 0.6], 2], [180, 0.036, ["#1e1f1c", "plain", 0.6], 2], [245, 0.028, ["#1e1f1c", "plain", 0.6]], [295, 0.028, ["#1e1f1c", "plain", 0.6]]], hub: [0.1, 0.086, 0.03], pad: ["#1e1f1c", "grain"], emblem: 0.019 },
    console: { form: "tunnel", w: 0.24, y: 0.52, mat: ["#34352f", "grain"], top: ["#1e1f1c", "ribs"], lever: [0.02, 0.33] }, lever: { kind: "ball", tall: 0.16, knob: ["#1e1f1c", "plain", 0.35], size: 0.028, boot: ["#1e1f1c", "ribs"] }, handbrake: [0.09, 0.14, 0.22], handbrakeGrip: [P, "ribs", 0.8],
    door: { arm: 0.52, armW: 0.06, pull: "strap", pullMat: [P, "cloth"] },
    extra: ({ K, F, bar, ring, fit, seen, topY, lip, placed, rbox }) => {
      const x = -F.ex, y = topY(x) - 0.018, g = ring(1 - F.B.screenU - 0.02);
      K.add(bar([[x + 0.19, y - 0.01, lip + 0.02], [x + 0.17, y + 0.004, lip - 0.045], [x, y + 0.006, lip - 0.058], [x - 0.17, y + 0.004, lip - 0.045], [x - 0.19, y - 0.01, lip + 0.02]], 0.0135, 0.0135, { seg: 26, rad: 12 }), ["#1e1f1c", "ribs", 0.9]);
      const up = seen([0.33, g.y1 - 0.062 - F.ey, g.z - F.ez - 0.0], -0.55, 0.3);
      K.add(rbox(0.3, 0.07, 0.03, 0.01, 2), ["#1e1f1c", "grain"], up.clone().multiply(placed([0, 0, -0.016])));
      fit(up, [...row(6, -0.1, 0.034, (q, i) => ["toggle", q, 0.004, undefined, i > 3 ? [P, "plain", 0.4] : null, ["#9a9d9a", "brushed", 0.42]]), ["glow", 0, -0.026, 0.2, 0.0016, A], ["screw", -0.135, 0.02], ["screw", 0.135, 0.02]]);
    },
  }),
};
