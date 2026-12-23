// Send Skate's tricks: every flip, grab, grind, manual and special, what it's worth, and the combo that strings them
// together. Pure (no DOM): the page scores your lines with it as you skate, and the skate server (game/meta/skate.mjs)
// scores the same lines again from their trick ids, so nobody sends a score the tricks can't add up to.
//
// The trick names are skateboarding's own words for the moves (kickflip, indy, 50-50, manual: the sport's vocabulary);
// the specials are Sendy's own.
//
//   dirOf(x, y)                the stick or the arrows as one of "", u, d, l, r, ul, ur, dl, dr
//   FLIPS / GRABS / GRINDS / MANUALS / SPECIALS   id → { name, base, … }; FLIP_DIRS … dir → id
//   entryPoints(e)             one trick entry's points ({ id, t?, deg?, n?, k? })
//   scoreCombo(entries)        → { base, mult, total, names }
//   createCombo()              the live combo: add / update / land / bail / tick, and what it banked

/** The stick (x right, y up) as a direction word: "" in the middle. */
export function dirOf(x, y, dead = 0.38) {
  const h = x > dead ? "r" : x < -dead ? "l" : "", v = y > dead ? "u" : y < -dead ? "d" : "";
  return v + h;
}

// --- flips: the board turns under you (roll: turns about its length, shove: about the vertical, pitch: end over end)
export const FLIPS = {
  kickflip: { name: "Kickflip", base: 100, dur: 0.42, roll: 1, shove: 0, pitch: 0 },
  heelflip: { name: "Heelflip", base: 100, dur: 0.42, roll: -1, shove: 0, pitch: 0 },
  popShove: { name: "Pop Shove-it", base: 80, dur: 0.38, roll: 0, shove: 0.5, pitch: 0 },
  fsShove: { name: "Frontside Shove-it", base: 90, dur: 0.38, roll: 0, shove: -0.5, pitch: 0 },
  impossible: { name: "Impossible", base: 160, dur: 0.48, roll: 0, shove: 0, pitch: 1 },
  varialKick: { name: "Varial Kickflip", base: 200, dur: 0.5, roll: 1, shove: 0.5, pitch: 0 },
  varialHeel: { name: "Varial Heelflip", base: 200, dur: 0.5, roll: -1, shove: -0.5, pitch: 0 },
  hardflip: { name: "Hardflip", base: 260, dur: 0.5, roll: 1, shove: -0.5, pitch: 0.25 },
  inwardHeel: { name: "Inward Heelflip", base: 260, dur: 0.5, roll: -1, shove: 0.5, pitch: 0 },
  doubleKick: { name: "Double Kickflip", base: 320, dur: 0.62, roll: 2, shove: 0, pitch: 0 },
  doubleHeel: { name: "Double Heelflip", base: 320, dur: 0.62, roll: -2, shove: 0, pitch: 0 },
  shove360: { name: "360 Shove-it", base: 230, dur: 0.56, roll: 0, shove: 1, pitch: 0 },
  fsShove360: { name: "360 Frontside Shove-it", base: 250, dur: 0.56, roll: 0, shove: -1, pitch: 0 },
  doubleImpossible: { name: "Double Impossible", base: 460, dur: 0.66, roll: 0, shove: 0, pitch: 2 },
  treflip: { name: "360 Flip", base: 420, dur: 0.62, roll: 1, shove: 1, pitch: 0 },
  laserflip: { name: "Laser Flip", base: 460, dur: 0.62, roll: -1, shove: -1, pitch: 0 },
  hardflip360: { name: "360 Hardflip", base: 520, dur: 0.66, roll: 1, shove: -1, pitch: 0.25 },
  inward360: { name: "360 Inward Heelflip", base: 560, dur: 0.66, roll: -1, shove: 1, pitch: 0 },
};
export const FLIP_DIRS = { "": "kickflip", l: "heelflip", r: "fsShove", d: "popShove", u: "impossible", dr: "varialKick", dl: "varialHeel", ur: "hardflip", ul: "inwardHeel" };
/** A second tap of flip, quick enough, turns the trick into its bigger one. */
export const FLIP_UP = { kickflip: "doubleKick", heelflip: "doubleHeel", popShove: "shove360", fsShove: "fsShove360", impossible: "doubleImpossible", varialKick: "treflip", varialHeel: "laserflip", hardflip: "hardflip360", inwardHeel: "inward360" };

// --- grabs: held as long as the grab button is (points for every moment held past the first)
export const GRABS = {
  indy: { name: "Indy", base: 150 },
  nosegrab: { name: "Nosegrab", base: 150 },
  tailgrab: { name: "Tailgrab", base: 150 },
  melon: { name: "Melon", base: 160 },
  method: { name: "Method", base: 220 },
  crail: { name: "Crail Grab", base: 260 },
  madonna: { name: "Madonna", base: 320 },
  stalefish: { name: "Stalefish", base: 260 },
  benihana: { name: "Benihana", base: 300 },
};
export const GRAB_DIRS = { "": "indy", u: "nosegrab", d: "tailgrab", l: "melon", r: "method", ul: "crail", ur: "madonna", dl: "stalefish", dr: "benihana" };
export const GRAB_HOLD = { after: 0.3, perSec: 220, cap: 6 }; // (points a second held past the first 0.3 s, up to 6 s)

// --- grinds and slides (slide: the board across the line, not along it)
export const GRINDS = {
  fiftyfifty: { name: "50-50", base: 100, fric: 1.0 },
  nosegrind: { name: "Nosegrind", base: 160, fric: 1.25 },
  fivezero: { name: "5-0", base: 150, fric: 1.2 },
  boardslide: { name: "Boardslide", base: 120, fric: 1.5, slide: true },
  lipslide: { name: "Lipslide", base: 180, fric: 1.55, slide: true },
  crooked: { name: "Crooked Grind", base: 210, fric: 1.3 },
  overcrook: { name: "Overcrook", base: 230, fric: 1.3 },
  smith: { name: "Smith Grind", base: 230, fric: 1.3 },
  feeble: { name: "Feeble Grind", base: 230, fric: 1.3 },
};
export const GRIND_DIRS = { "": "fiftyfifty", u: "nosegrind", d: "fivezero", l: "boardslide", r: "lipslide", ul: "crooked", ur: "overcrook", dl: "smith", dr: "feeble" };
export const GRIND_HOLD = { perSec: 160, cap: 20 };

export const MANUALS = {
  manual: { name: "Manual", base: 80 },
  noseManual: { name: "Nose Manual", base: 110 },
};
export const MANUAL_DIRS = { "": "manual", d: "manual", l: "manual", r: "manual", dl: "manual", dr: "manual", u: "noseManual", ul: "noseManual", ur: "noseManual" };
export const MANUAL_HOLD = { perSec: 90, cap: 20 };

// --- Sendy's own specials (with the special meter full: flip and grab together in the air)
export const SPECIALS = {
  sendSpiral: { name: "Send It Spiral", base: 2600, dur: 0.95, roll: 2, shove: 1, pitch: 0 },
  neonComet: { name: "Neon Comet", base: 2400, dur: 0.9, roll: 0, shove: 0, pitch: 2 },
  synthSunset: { name: "Synthwave Sunset", base: 2200, dur: 0.9, roll: -2, shove: -1, pitch: 0 },
  gridTwister: { name: "Gridline Twister", base: 2800, dur: 1.0, roll: 3, shove: 0, pitch: 0 },
  limeBolt: { name: "Lime Lightning", base: 3000, dur: 1.0, roll: 1, shove: 2, pitch: 1 },
};
export const SPECIAL_DIRS = { "": "sendSpiral", u: "neonComet", d: "synthSunset", l: "gridTwister", r: "limeBolt", ul: "neonComet", ur: "limeBolt", dl: "gridTwister", dr: "synthSunset" };

// --- the rest: spins, body flips, airs, gaps, the landing
const SPIN_PTS = { 180: 100, 360: 300, 540: 650, 720: 1100, 900: 1700, 1080: 2500, 1260: 3400, 1440: 4500 };
export const spinPoints = (deg) => SPIN_PTS[Math.min(1440, Math.round(Math.abs(deg) / 180) * 180)] ?? 0;
export const BODY = { backflip: { name: "Backflip", base: 1200 }, frontflip: { name: "Frontflip", base: 1400 } };

/** Every trick id the scorer knows, with its table: what the server checks an entry's id against. */
export const TRICKS = { ...FLIPS, ...GRABS, ...GRINDS, ...MANUALS, ...SPECIALS };

/**
 * One entry's points: { id, t (s held: grabs, grinds, manuals), deg (a spin), n (body flips), h (m of air), pts (a
 * gap's bonus, which the park's zones set), k (the landing's factor, 0.7 sketchy … 1.1 perfect) }.
 */
export function entryPoints(e) {
  const k = Math.max(0.5, Math.min(1.15, e.k ?? 1));
  let p = 0;
  if (FLIPS[e.id] || SPECIALS[e.id]) p = (FLIPS[e.id] ?? SPECIALS[e.id]).base;
  else if (GRABS[e.id]) p = GRABS[e.id].base + Math.max(0, Math.min(GRAB_HOLD.cap, e.t ?? 0) - GRAB_HOLD.after) * GRAB_HOLD.perSec;
  else if (GRINDS[e.id]) p = GRINDS[e.id].base + Math.min(GRIND_HOLD.cap, e.t ?? 0) * GRIND_HOLD.perSec;
  else if (MANUALS[e.id]) p = MANUALS[e.id].base + Math.min(MANUAL_HOLD.cap, e.t ?? 0) * MANUAL_HOLD.perSec;
  else if (e.id === "spin") p = spinPoints(e.deg ?? 0);
  else if (e.id === "backflip" || e.id === "frontflip") { const n = Math.max(1, Math.min(4, Math.round(e.n ?? 1))); p = BODY[e.id].base * n * (n > 1 ? 1.5 : 1); }
  else if (e.id === "air") p = 50 + Math.max(0, Math.min(40, e.h ?? 0) - 1) * 45;
  else if (e.id === "ollie") p = 30;
  else if (e.id === "gap") p = Math.max(0, Math.min(5000, e.pts ?? 0));
  else if (e.id === "perfect") p = 150;
  else if (e.id === "revert") p = 60;
  return Math.round(p * k);
}

/** An entry's words: "Kickflip", "540", "Double Backflip", "Mega Gap". */
export function entryName(e) {
  const t = TRICKS[e.id];
  if (t) return t.name;
  if (e.id === "spin") return `${e.fs === false ? "BS " : e.fs ? "FS " : ""}${Math.round(Math.abs(e.deg ?? 0) / 180) * 180}`;
  if (e.id === "backflip" || e.id === "frontflip") { const n = Math.round(e.n ?? 1); return `${n === 2 ? "Double " : n === 3 ? "Triple " : n >= 4 ? "Quad " : ""}${BODY[e.id].name}`; }
  if (e.id === "air") return e.vert ? "Vert Air" : "Big Air";
  if (e.id === "ollie") return "Ollie";
  if (e.id === "gap") return e.name ?? "Gap";
  if (e.id === "perfect") return "Perfect landing";
  if (e.id === "revert") return "Revert";
  return e.id;
}

/** How the same trick again in one combo counts: less each time. */
export const REPEAT = [1, 0.7, 0.45, 0.25, 0.1];
/** Entries that don't raise the multiplier (a landing's bonus, a gap's). */
const NO_MULT = new Set(["perfect", "gap"]);
export const COMBO_CAP = { entries: 80, mult: 40 };

/** A combo's points: the sum of its entries (repeats worth less) times how many tricks it strung together. */
export function scoreCombo(entries) {
  const seen = new Map();
  let base = 0, mult = 0;
  const names = [];
  for (const e of entries.slice(0, COMBO_CAP.entries)) {
    const key = e.id === "spin" ? `spin${Math.round(Math.abs(e.deg ?? 0) / 180)}` : e.id === "gap" ? `gap:${e.zone ?? e.name}` : e.id;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    base += entryPoints(e) * REPEAT[Math.min(n, REPEAT.length - 1)];
    if (!NO_MULT.has(e.id)) mult++;
    names.push(entryName(e));
  }
  mult = Math.max(1, Math.min(COMBO_CAP.mult, mult));
  return { base: Math.round(base), mult, total: Math.round(base * mult), names };
}

/**
 * The live combo. The physics' events feed it (createBoard's step returns them); it keeps what's strung together, banks
 * it a moment after a landing that no manual carries on, and drops it on a bail.
 *   const c = createCombo(); c.feed(events, dt) → [{ type: "banked", total, entries, names } | { type: "dropped", … }]
 */
export function createCombo({ grace = 0.4 } = {}) {
  let entries = [], live = new Map(), pendingT = -1;
  const st = { score: 0, best: 0, special: 0, entries: () => entries, live: () => [...live.values()] };
  const total = () => scoreCombo([...entries, ...live.values()]);
  function bank(out) {
    for (const e of live.values()) entries.push(e);
    live.clear();
    if (!entries.length) return;
    const r = scoreCombo(entries);
    st.score += r.total;
    st.best = Math.max(st.best, r.total);
    st.special = Math.min(1, st.special + r.total / 6000);
    out.push({ type: "banked", total: r.total, mult: r.mult, base: r.base, names: r.names, entries });
    entries = [];
  }
  function drop(out, why) {
    const had = entries.length + live.size;
    const r = total();
    entries = [];
    live.clear();
    pendingT = -1;
    st.special = 0;
    if (had) out.push({ type: "dropped", total: r.total, names: r.names, why });
  }
  st.feed = (events, dt) => {
    const out = [];
    for (const e of events) {
      switch (e.type) {
        case "trick": // a finished piece of an air (a flip, a grab let go, a spin, a body flip, a gap, an air)
          entries.push(e.entry);
          break;
        case "start": // something held that grows while it lasts (a grind, a manual)
          pendingT = -1;
          live.set(e.key, e.entry);
          break;
        case "hold":
          if (live.has(e.key)) live.get(e.key).t = e.t;
          break;
        case "end":
          if (live.has(e.key)) entries.push(live.get(e.key)), live.delete(e.key);
          break;
        case "land": // on the ground: bank after the grace, unless a manual or a grind carries the line on
          if (e.factor && e.factor !== 1) for (const x of entries) if (x.k == null && x.air === e.air) x.k = e.factor;
          pendingT = grace;
          break;
        case "carry": // a manual or a grind took the line on
          pendingT = -1;
          break;
        case "bail":
          drop(out, e.why);
          break;
        case "special":
          st.special = 0;
          break;
        case "bank":
          pendingT = -1;
          bank(out);
          break;
      }
    }
    if (pendingT >= 0 && !live.size) {
      pendingT -= dt;
      if (pendingT < 0) bank(out);
    }
    return out;
  };
  st.preview = total;
  st.open = () => entries.length + live.size > 0;
  st.reset = () => { entries = []; live.clear(); pendingT = -1; st.score = 0; st.best = 0; st.special = 0; };
  return st;
}

/**
 * The server's check of a banked line (game/meta/skate.mjs): known ids only, held times and spins within what a body can
 * do in the time it took, and the points the tricks themselves add up to. → { ok, total } or { ok: false, why }.
 */
export function checkLine(entries, secs) {
  if (!Array.isArray(entries) || !entries.length || entries.length > COMBO_CAP.entries) return { ok: false, why: "size" };
  const known = new Set([...Object.keys(TRICKS), "spin", "backflip", "frontflip", "air", "ollie", "gap", "perfect", "revert"]);
  let held = 0;
  for (const e of entries) {
    if (!e || typeof e.id !== "string" || !known.has(e.id)) return { ok: false, why: "trick" };
    for (const k of ["t", "deg", "n", "h", "pts", "k"]) if (e[k] != null && !Number.isFinite(e[k])) return { ok: false, why: "number" };
    held += Math.max(0, e.t ?? 0);
    if (e.id === "spin" && Math.abs(e.deg ?? 0) > 1440) return { ok: false, why: "spin" };
    if (e.id === "gap" && (e.pts ?? 0) > 5000) return { ok: false, why: "gap" };
  }
  if (Number.isFinite(secs) && held > secs + 2) return { ok: false, why: "time" };
  const r = scoreCombo(entries);
  return { ok: true, total: r.total, names: r.names };
}
