// The Send Sky Circuit's seventeen cars (UNIVERSE.md §4 "The Send Sky Circuit"): original Send cars, each built on the
// numbers of a real class of car (a compact front-engined JDM drift coupé, everyone's first car; a naturally aspirated V12 hypercar, a mid-engined wedge, a quad-turbo sixteen-cylinder
// grand tourer, a four-motor electric hypercar, a longtail, a roadster, a track-only car, a hybrid, a twin-turbo drift
// car, a front-engined V12 GT; then a long-tailed hypercar, a V12 grand tourer, a mid-engined targa, an electric
// hyper-GT, a track-only GT with a big wing and an off-road supercar, added after the first eleven so every saved car
// keeps its place): their mass and balance, power and torque curve, gearing, tyres, drag and downforce. No
// maker's names, badges or bodies: Sendy's own cars in Send paint. Pure data (the server checks a car's id and paint by
// it; circuit/physics.js drives them, circuit/model.js draws them, circuit/sound.js gives them their voices).
//
// Per car: `m` kg, `a`/`b` m from the centre of mass to the front/rear axle, `h` its height, `drive` the rear's share
// of the drive, `P` peak power (W) at `rpmP`, `redline`, `idle`, `curve` the torque's shape ("na", "turbo", "ev"),
// `gears` and `final` (ratios), `shift` s, `rw` the wheels' rolling radius, `mu` the tyres' peak grip (`muR` the rear's,
// when it differs), `ClA` downforce (m²) and `bal` its front share, `top` km/h (the drag is set so the power holds it
// there), `esc` how hard stability control catches a slide, `tc` how far traction control lets the driven wheels spin (of their grip), `engine` its voice (`cda`: a drag area of its own, `gov`: its top speed governed). `look`: the body's proportions for model.js (`lift` m it rides higher on its wheels, `offroad` its light bar and plates).

import { normalizeHex } from "../../hex.js";

export const PAINTS = [
  { id: "lime", name: "Send Lime", c: "#9ee81f" },
  { id: "magenta", name: "Rocket Magenta", c: "#ff2bd6" },
  { id: "cyan", name: "Glitch Cyan", c: "#00e5ff" },
  { id: "ink", name: "Midnight Ink", c: "#17102b" },
  { id: "pearl", name: "Moon Pearl", c: "#eef0f8" },
  { id: "gold", name: "Send Gold", c: "#ffb340" },
  { id: "diamond", name: "Diamond Ice", c: "#9fe0ff" },
  { id: "orange", name: "Sunset Orange", c: "#ff6a1f" },
  { id: "violet", name: "Chrome Violet", c: "#7b3cff" },
  { id: "red", name: "Launch Red", c: "#e3122f" },
  { id: "acid", name: "Acid Yellow", c: "#d8f000" },
  { id: "carbon", name: "Raw Carbon", c: "#2b2d33" },
];

const car = (o) => o;
export const CARS = [
  car({
    id: "driftline", name: "Send Driftline", cls: "JDM drift coupé", blurb: "A compact front-engined coupé with a turbo four, rear drive and a lot of lock: slammed, widened and built to go sideways. Everyone's first car.",
    m: 1240, a: 1.18, b: 1.29, h: 0.48, drive: 1, P: 290e3, rpmP: 7400, redline: 8000, idle: 850, curve: "turbo", gears: [3.32, 1.9, 1.31, 1.0, 0.82, 0.69], final: 4.1, shift: 0.1, rw: 0.33,
    mu: 1.18, muR: 1.14, ClA: 0.7, bal: 0.46, top: 265, brake: 0.62, engine: "i4t", paint: 2, accent: "#f4f7ff", lock: 1.45, tc: 1, esc: 0.3,
    look: { L: 4.5, W: 1.86, H: 1.28, wb: 2.47, fo: 0.88, cab: 0.43, cabL: 0.42, screen: 0.34, noseH: 0.58, cowlH: 0.9, deckH: 0.98, tailH: 0.97, wing: "gt", doors: "conventional", roof: "closed", lights: "popup", rim: "dish", exhaust: "twin", rimR: [0.33, 0.335], frontEngine: true, hoodVents: false },
    mods: { kit: 2, wing: 4, wheels: 0, rimColor: 3, glow: 2, livery: 3, number: 13, canards: 1, flames: 1 },
  }),
  car({
    id: "nightfall", name: "Send Nightfall V12", cls: "V12 hypercar", blurb: "A mid-engined, naturally aspirated V12 that screams to 9,200 rpm. Light, balanced, rear-drive.",
    m: 1420, a: 1.49, b: 1.21, h: 0.43, drive: 1, P: 610e3, rpmP: 8500, redline: 9200, idle: 1000, curve: "na", gears: [3.13, 2.36, 1.86, 1.51, 1.27, 1.08, 0.93], final: 3.45, shift: 0.07, rw: 0.35,
    mu: 1.30, ClA: 1.9, bal: 0.42, top: 350, brake: 0.6, engine: "v12", paint: 1, accent: "#00e5ff",
    look: { L: 4.6, W: 2.02, H: 1.12, wb: 2.7, fo: 1.05, cab: 0.57, cabL: 0.36, screen: 0.38, noseH: 0.42, cowlH: 0.8, deckH: 0.98, tailH: 0.95, wing: "active", doors: "dihedral", roof: "closed", lights: "slit", rim: "spoke10", exhaust: "centre3", rimR: [0.35, 0.36] },
  }),
  car({
    id: "razor", name: "Send Razor", cls: "Mid-engine wedge", blurb: "All edges and angles, scissor doors, a V12 behind your head and four-wheel drive.",
    m: 1550, a: 1.5, b: 1.2, h: 0.45, drive: 0.68, P: 574e3, rpmP: 8400, redline: 8700, idle: 1000, curve: "na", gears: [3.09, 2.19, 1.71, 1.39, 1.16, 0.98, 0.82], final: 3.6, shift: 0.08, rw: 0.355,
    mu: 1.26, ClA: 1.4, bal: 0.4, top: 345, brake: 0.6, engine: "v12", paint: 0, accent: "#f4f7ff",
    look: { L: 4.8, W: 2.07, H: 1.1, wb: 2.7, fo: 1.15, cab: 0.58, cabL: 0.34, screen: 0.42, noseH: 0.37, cowlH: 0.76, deckH: 0.96, tailH: 0.97, wing: "fixed", doors: "scissor", roof: "closed", lights: "ypoint", rim: "turbine", exhaust: "hex", rimR: [0.355, 0.37], angular: true },
  }),
  car({
    id: "quadrocket", name: "Send Quadrocket", cls: "Quad-turbo GT", blurb: "Sixteen cylinders and four turbos: the fastest thing on the circuit flat out, and the heaviest. Mind the corners.",
    m: 1980, a: 1.36, b: 1.35, h: 0.47, drive: 0.55, P: 1100e3, rpmP: 6700, redline: 6900, idle: 900, curve: "turbo", gears: [3.1, 2.14, 1.62, 1.27, 1.03, 0.85, 0.72], final: 3.14, shift: 0.1, rw: 0.36,
    mu: 1.26, ClA: 1.2, bal: 0.45, top: 420, brake: 0.62, engine: "w16", paint: 3, accent: "#9fe0ff",
    look: { L: 4.55, W: 2.04, H: 1.2, wb: 2.71, fo: 0.95, cab: 0.55, cabL: 0.4, screen: 0.36, noseH: 0.5, cowlH: 0.84, deckH: 1.04, tailH: 1.0, wing: "active", doors: "conventional", roof: "closed", lights: "quad", rim: "spoke5", exhaust: "centre1", rimR: [0.36, 0.37] },
  }),
  car({
    id: "voltage", name: "Send Voltage", cls: "Electric hypercar", blurb: "Four motors, torque at every wheel from a standstill, one gear and a whine like a starship.",
    m: 2150, a: 1.42, b: 1.33, h: 0.4, drive: 0.55, P: 1400e3, rpmP: 9000, redline: 20000, idle: 0, curve: "ev", gears: [1], final: 7.2, shift: 0, rw: 0.36,
    mu: 1.32, ClA: 1.6, bal: 0.44, top: 350, brake: 0.62, engine: "ev", paint: 2, accent: "#9ee81f", vector: 0.35, cda: 0.78, gov: true,
    look: { L: 4.75, W: 2.0, H: 1.18, wb: 2.75, fo: 1.0, cab: 0.56, cabL: 0.42, screen: 0.42, noseH: 0.46, cowlH: 0.82, deckH: 1.0, tailH: 0.98, wing: "lip", doors: "dihedral", roof: "closed", lights: "strip", rim: "aero", exhaust: "none", rimR: [0.36, 0.37], smooth: true, hoodVents: false },
  }),
  car({
    id: "longsend", name: "Send Longsend LT", cls: "Longtail", blurb: "A twin-turbo V8 with a stretched tail for less drag and more downforce: a missile on the straights.",
    m: 1340, a: 1.53, b: 1.14, h: 0.42, drive: 1, P: 560e3, rpmP: 7500, redline: 8500, idle: 950, curve: "turbo", gears: [3.98, 2.61, 1.9, 1.48, 1.19, 0.96, 0.79], final: 3.31, shift: 0.07, rw: 0.35,
    mu: 1.31, ClA: 1.7, bal: 0.4, top: 345, brake: 0.6, engine: "v8tt", paint: 7, accent: "#ffb340",
    look: { L: 4.95, W: 1.97, H: 1.13, wb: 2.67, fo: 0.95, cab: 0.6, cabL: 0.33, screen: 0.38, noseH: 0.42, cowlH: 0.79, deckH: 0.98, tailH: 0.93, wing: "longtail", doors: "dihedral", roof: "closed", lights: "slit", rim: "spoke10", exhaust: "high2", rimR: [0.35, 0.36], longtail: true },
  }),
  car({
    id: "sendster", name: "Sendster", cls: "Roadster", blurb: "No roof, a naturally aspirated V10 and nothing between you and the neon. Light on its feet.",
    m: 1250, a: 1.43, b: 1.22, h: 0.44, drive: 1, P: 470e3, rpmP: 8250, redline: 8700, idle: 1000, curve: "na", gears: [3.15, 2.18, 1.71, 1.39, 1.16, 0.98, 0.84], final: 4.0, shift: 0.08, rw: 0.345,
    mu: 1.26, ClA: 0.9, bal: 0.44, top: 325, brake: 0.6, engine: "v10", paint: 5, accent: "#f4f7ff",
    look: { L: 4.4, W: 1.94, H: 1.12, wb: 2.65, fo: 0.9, cab: 0.4, cabL: 0.28, noseH: 0.5, cowlH: 0.82, deckH: 0.92, tailH: 0.9, wing: "none", doors: "conventional", roof: "open", lights: "round", rim: "spoke5", exhaust: "twin", rimR: [0.345, 0.355], frontEngine: true },
  }),
  car({
    id: "sector", name: "Send Sector TR", cls: "Track-only", blurb: "Slicks, a wing as wide as the car and more downforce than it weighs at speed. Corners like it's on rails.",
    m: 1080, a: 1.5, b: 1.2, h: 0.38, drive: 1, P: 600e3, rpmP: 8600, redline: 9300, idle: 1100, curve: "na", gears: [2.9, 2.2, 1.78, 1.48, 1.26, 1.09, 0.96], final: 3.7, shift: 0.05, rw: 0.345,
    mu: 1.51, ClA: 4.2, bal: 0.42, top: 315, brake: 0.58, engine: "v8", paint: 10, accent: "#f4f7ff",
    mods: { kit: 2, livery: 3, number: 1, finish: 0 },
    look: { L: 4.7, W: 2.05, H: 1.08, wb: 2.7, fo: 1.15, cab: 0.58, cabL: 0.32, screen: 0.4, noseH: 0.36, cowlH: 0.76, deckH: 0.96, tailH: 0.95, wing: "huge", doors: "dihedral", roof: "closed", lights: "slit", rim: "centrelock", exhaust: "high2", rimR: [0.345, 0.36], fin: true, splitter: true },
  }),
  car({
    id: "pulse", name: "Send Pulse Hybrid", cls: "Hybrid hypercar", blurb: "A V8 at the back and electric motors at the front: all-wheel drive out of the corners, a shove of e-boost.",
    m: 1500, a: 1.47, b: 1.23, h: 0.42, drive: 0.7, P: 740e3, rpmP: 8800, redline: 9300, idle: 1000, curve: "hybrid", gears: [3.33, 2.43, 1.91, 1.55, 1.29, 1.08, 0.92], final: 3.38, shift: 0.06, rw: 0.35,
    mu: 1.32, ClA: 2.2, bal: 0.42, top: 350, brake: 0.6, engine: "hybrid", paint: 4, accent: "#00e5ff",
    look: { L: 4.65, W: 2.0, H: 1.12, wb: 2.7, fo: 1.05, cab: 0.57, cabL: 0.35, screen: 0.4, noseH: 0.42, cowlH: 0.8, deckH: 0.98, tailH: 0.95, wing: "active", doors: "dihedral", roof: "closed", lights: "ypoint", rim: "aero", exhaust: "high2", rimR: [0.35, 0.36] },
  }),
  car({
    id: "ember", name: "Send Ember TT", cls: "Twin-turbo drifter", blurb: "A twin-turbo V8, rear drive, a loose rear and a lot of steering lock: built to go sideways.",
    m: 1460, a: 1.38, b: 1.27, h: 0.46, drive: 1, P: 530e3, rpmP: 7000, redline: 7800, idle: 850, curve: "turbo", gears: [3.6, 2.4, 1.75, 1.36, 1.1, 0.92, 0.78], final: 3.6, shift: 0.09, rw: 0.35,
    mu: 1.18, muR: 1.16, ClA: 0.8, bal: 0.46, top: 330, brake: 0.62, engine: "v8tt", paint: 9, accent: "#ffb340", lock: 1.25, tc: 1, esc: 0.45,
    mods: { kit: 2, livery: 3, number: 77, rimColor: 1 },
    look: { L: 4.55, W: 2.0, H: 1.25, wb: 2.65, fo: 0.95, cab: 0.42, cabL: 0.38, screen: 0.34, noseH: 0.56, cowlH: 0.88, deckH: 0.96, tailH: 0.94, wing: "duck", doors: "conventional", roof: "closed", lights: "quad", rim: "mesh", exhaust: "twin", rimR: [0.35, 0.36], frontEngine: true },
  }),
  car({
    id: "orbit", name: "Send Orbit GT", cls: "Front-engine V12 GT", blurb: "A long bonnet with a V12 under it, butterfly doors and room for a weekend away. Fast, heavy, smooth.",
    m: 1690, a: 1.29, b: 1.47, h: 0.47, drive: 1, P: 588e3, rpmP: 8250, redline: 8700, idle: 900, curve: "na", gears: [3.08, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69], final: 3.44, shift: 0.09, rw: 0.355,
    mu: 1.21, ClA: 0.8, bal: 0.47, top: 340, brake: 0.62, engine: "v12", paint: 8, accent: "#9ee81f",
    look: { L: 4.75, W: 1.98, H: 1.25, wb: 2.76, fo: 0.9, cab: 0.36, cabL: 0.38, screen: 0.32, noseH: 0.55, cowlH: 0.86, deckH: 0.92, tailH: 0.9, wing: "lip", doors: "butterfly", roof: "closed", lights: "slit", rim: "spoke5", exhaust: "quad", rimR: [0.355, 0.365], frontEngine: true },
  }),
  car({
    id: "comet", name: "Send Comet", cls: "Long-tail hypercar", blurb: "A hybrid V8 stretched for top speed: a tail half a meter longer, the rear wheels skirted, the least drag on the circuit.",
    m: 1430, a: 1.52, b: 1.18, h: 0.4, drive: 1, P: 790e3, rpmP: 8000, redline: 8500, idle: 950, curve: "hybrid", gears: [3.98, 2.61, 1.9, 1.48, 1.19, 0.96, 0.79], final: 3.05, shift: 0.06, rw: 0.35,
    mu: 1.28, ClA: 1.2, bal: 0.42, top: 403, brake: 0.6, engine: "hybrid", paint: 6, accent: "#f4f7ff",
    look: { L: 5.15, W: 1.99, H: 1.12, wb: 2.72, fo: 1.1, cab: 0.6, cabL: 0.36, screen: 0.44, noseH: 0.38, cowlH: 0.8, deckH: 0.96, tailH: 0.9, wing: "active", doors: "dihedral", roof: "closed", lights: "slit", rim: "aero", exhaust: "high2", rimR: [0.35, 0.36], longtail: true, smooth: true, hoodVents: false },
  }),
  car({
    id: "meridian", name: "Send Meridian GT", cls: "V12 grand tourer", blurb: "A twin-turbo V12 up front, two seats and two more behind, a fastback and long legs: the comfortable way to do 330.",
    m: 1820, a: 1.3, b: 1.5, h: 0.48, drive: 1, P: 530e3, rpmP: 6500, redline: 7000, idle: 750, curve: "turbo", gears: [3.5, 2.36, 1.63, 1.21, 1.0, 0.81, 0.65], final: 3.1, shift: 0.1, rw: 0.36,
    mu: 1.2, ClA: 0.6, bal: 0.47, top: 330, brake: 0.62, engine: "v12", paint: 4, accent: "#9fe0ff",
    look: { L: 4.85, W: 1.97, H: 1.28, wb: 2.8, fo: 0.92, cab: 0.38, cabL: 0.42, screen: 0.32, noseH: 0.56, cowlH: 0.88, deckH: 0.94, tailH: 0.92, wing: "lip", doors: "conventional", roof: "closed", lights: "slit", rim: "spoke10", exhaust: "quad", rimR: [0.36, 0.37], frontEngine: true },
  }),
  car({
    id: "solstice", name: "Send Solstice", cls: "Mid-engine targa", blurb: "A twin-turbo V8 behind the seats and a roof panel that lifts out: the sky in, the noise in.",
    m: 1420, a: 1.47, b: 1.21, h: 0.44, drive: 1, P: 530e3, rpmP: 7500, redline: 8100, idle: 900, curve: "turbo", gears: [3.5, 2.38, 1.81, 1.46, 1.2, 0.98, 0.8], final: 3.5, shift: 0.07, rw: 0.35,
    mu: 1.27, ClA: 1.1, bal: 0.42, top: 330, brake: 0.6, engine: "v8tt", paint: 0, accent: "#ff6a1f",
    look: { L: 4.55, W: 1.98, H: 1.15, wb: 2.65, fo: 1.0, cab: 0.56, cabL: 0.36, screen: 0.4, noseH: 0.42, cowlH: 0.8, deckH: 0.98, tailH: 0.95, wing: "lip", doors: "conventional", roof: "targa", lights: "slit", rim: "spoke5", exhaust: "centre1", rimR: [0.35, 0.36] },
  }),
  car({
    id: "aurora", name: "Send Aurora", cls: "Electric hyper-GT", blurb: "An electric grand tourer: four motors, a light bar across its face, a long glass roof and a megawatt and a half.",
    m: 2250, a: 1.45, b: 1.4, h: 0.42, drive: 0.55, P: 1500e3, rpmP: 9000, redline: 20000, idle: 0, curve: "ev", gears: [1], final: 7.6, shift: 0, rw: 0.36,
    mu: 1.28, ClA: 1.0, bal: 0.45, top: 350, brake: 0.62, engine: "ev", paint: 8, accent: "#00e5ff", vector: 0.3, cda: 0.8, gov: true,
    look: { L: 4.95, W: 2.0, H: 1.26, wb: 2.85, fo: 0.95, cab: 0.5, cabL: 0.5, screen: 0.4, noseH: 0.47, cowlH: 0.84, deckH: 0.98, tailH: 0.96, wing: "lip", doors: "conventional", roof: "closed", lights: "strip", rim: "aero", exhaust: "none", rimR: [0.36, 0.37], smooth: true, hoodVents: false },
  }),
  car({
    id: "apex", name: "Send Apex R", cls: "Track-only GT", blurb: "A mid-engined twin-turbo V8 built for the track and nothing else: a swan-neck wing, dive planes on the nose and slicks.",
    m: 1180, a: 1.46, b: 1.24, h: 0.4, drive: 1, P: 620e3, rpmP: 7800, redline: 8400, idle: 1000, curve: "turbo", gears: [3.1, 2.3, 1.82, 1.5, 1.27, 1.09, 0.95], final: 3.6, shift: 0.05, rw: 0.35,
    mu: 1.45, ClA: 3.4, bal: 0.42, top: 320, brake: 0.58, engine: "v8tt", paint: 11, accent: "#d8f000",
    mods: { kit: 2, livery: 3, number: 46, canards: 1 },
    look: { L: 4.85, W: 2.06, H: 1.12, wb: 2.7, fo: 1.1, cab: 0.56, cabL: 0.34, screen: 0.4, noseH: 0.36, cowlH: 0.78, deckH: 0.98, tailH: 0.98, wing: "huge", doors: "dihedral", roof: "closed", lights: "slit", rim: "centrelock", exhaust: "high2", rimR: [0.35, 0.36], fin: true, splitter: true },
  }),
  car({
    id: "dune", name: "Send Dune", cls: "Off-road supercar", blurb: "A mid-engined V10 raised on long-travel springs and all-terrain tires, with skid plates and a light bar: the supercar that leaves the tarmac.",
    m: 1520, a: 1.42, b: 1.26, h: 0.52, drive: 0.6, P: 450e3, rpmP: 8000, redline: 8500, idle: 950, curve: "na", gears: [3.2, 2.3, 1.75, 1.4, 1.15, 0.95], final: 4.2, shift: 0.08, rw: 0.37,
    mu: 1.12, ClA: 0.4, bal: 0.45, top: 260, brake: 0.64, engine: "v10", paint: 7, accent: "#9ee81f", esc: 0.8, cda: 0.95, gov: true,
    mods: { kit: 2 },
    look: { L: 4.55, W: 2.05, H: 1.24, wb: 2.65, fo: 0.98, cab: 0.55, cabL: 0.38, screen: 0.4, noseH: 0.5, cowlH: 0.86, deckH: 1.0, tailH: 0.98, wing: "duck", doors: "conventional", roof: "closed", lights: "slit", rim: "dish", exhaust: "twin", rimR: [0.37, 0.375], lift: 0.09, offroad: true },
  }),
];
export const CAR_IDS = CARS.map((c) => c.id);
export const carById = (id) => CARS.find((c) => c.id === id) ?? null;

/**
 * The Pit Stop's modifications (circuit/hud.js), each an index into its list (or a flag, or the race number 0–99). They
 * change how a car looks, never its numbers: every car keeps its own physics.
 */
export const MODS = {
  finish: ["Gloss", "Metallic", "Matte", "Chrome", "Pearl"],
  wheels: ["Deep dish", "5 spoke", "10 spoke", "Turbine", "Mesh", "Aero disc", "Center-lock"],
  rimColor: ["Silver", "Black", "Gold", "Bronze", "White", "Neon"],
  kit: ["Stock", "Street", "Widebody"],
  wing: ["Its own", "None", "Lip", "Ducktail", "GT wing", "Swan-neck"],
  glow: ["Off", "Lime", "Magenta", "Cyan", "Gold", "Pink", "White", "Red", "Violet"],
  tint: ["Dark", "Smoke", "Mirror", "Neon"],
  livery: ["None", "Twin stripes", "Side stripe", "Race number", "Two-tone"],
  flags: ["canards", "scoop", "flames"], // canards on the bumper, a roof (or bonnet) scoop, flames from the exhausts on every shift
};
export const GLOWS = [null, "#9ee81f", "#ff2bd6", "#00e5ff", "#ffb340", "#ff7bd5", "#f4f7ff", "#ff2a3d", "#9b5cff"];
export const RIM_COLORS = ["#c9ced8", "#24262c", "#d6a24a", "#9a6b3a", "#f2f4f8", null]; // (null: the car's own neon)
const LISTS = ["finish", "wheels", "rimColor", "kit", "wing", "glow", "tint", "livery"];
export const WHEEL_IDS = ["dish", "spoke5", "spoke10", "turbine", "mesh", "aero", "centrelock"]; // (MODS.wheels' styles, in order)
/** Every car fully kitted out from the factory: its own neon, a kit, a wing, its number. */
const STOCK = { finish: 1, wheels: 1, rimColor: 1, kit: 1, wing: 0, glow: 0, tint: 0, livery: 1, number: 7, canards: 1, scoop: 0, flames: 1 };
/** A car's mods as the Pit Stop leaves them: every field a valid index or flag (anything else its factory default). */
export function cleanMods(o, c = CARS[0]) {
  const d = { ...STOCK, glow: 1 + (CARS.indexOf(c) % (GLOWS.length - 1)), wheels: Math.max(0, WHEEL_IDS.indexOf(c.look.rim)), ...(c.mods ?? {}) }, out = {};
  for (const k of LISTS) out[k] = Number.isInteger(o?.[k]) && o[k] >= 0 && o[k] < MODS[k].length ? o[k] : d[k];
  out.number = Number.isInteger(o?.number) && o.number >= 0 && o.number <= 99 ? o.number : d.number;
  for (const f of MODS.flags) out[f] = o?.[f] == null ? (d[f] ? 1 : 0) : o[f] === 1 || o[f] === true ? 1 : 0;
  return out;
}

/** A car choice as the world card carries it: { id, paint, mods } (anything unknown is the first car, factory-fresh). */
export function cleanCar(o) {
  const c = carById(o?.id) ?? CARS[0];
  // a paint is one of PAINTS (its index) or the driver's own colour from the Pit Stop's wheel or hex ("#rrggbb")
  const paint = Number.isInteger(o?.paint) && o.paint >= 0 && o.paint < PAINTS.length ? o.paint : (normalizeHex(o?.paint) ?? c.paint);
  return { id: c.id, paint, mods: cleanMods(o?.mods, c) };
}

/** The animation codes a driver sends (game/meta/world.mjs ANIMS): driving, on nitro, in the air, sliding sideways. */
export const CAR_ANIM = { drive: 66, nitro: 67, air: 68, drift: 69 };
export const carCode = (a) => a >= CAR_ANIM.drive && a <= CAR_ANIM.drift;
/** The fastest any car goes (m/s): the physics' cap, nitro and all; the server allows a little more. */
export const CAR_VMAX = 120;
/** Where a driver's position sits over their car's middle (circuit/index.js puts you there; the chase camera's first person is from it). */
export const CAR_SEAT = { y: 0.5, z: 0 };
