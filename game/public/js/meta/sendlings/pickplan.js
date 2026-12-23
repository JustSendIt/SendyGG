// The first Sendling's picking as plain data (no DOM, no chain: meta/test/present-pick.test.mjs imports it as is): the
// real steps present.js walks between the present bursting open and the Sendling it picks for you, how far along the
// bar is from what has really happened (never a timer), when a step counts as slow and when it gives up (a retry then,
// never a hang), and which of the ten the present picks.

/**
 * The steps, in order. `weight` is the step's share of the bar; `slowMs` when it says it's taking longer than usual;
 * `giveUpMs` when it stops waiting and offers a retry (a move still on its way is waited for again, never sent twice).
 */
export const PICK_STEPS = [
  { id: "wrap", icon: "🎁", label: "Wrapping your Toy Box", hint: "minted on the chain for your Send ID", weight: 12, slowMs: 8000, giveUpMs: 45000 },
  { id: "open", icon: "📦", label: "Opening it", hint: "the opening goes on the chain", weight: 10, slowMs: 8000, giveUpMs: 45000 },
  { id: "roll", icon: "🎲", label: "The chain picks who's inside", hint: "the next block rolls the ten", weight: 38, slowMs: 20000, giveUpMs: 120000 },
  { id: "looks", icon: "🎨", label: "Fetching their looks", hint: "tints, eyes and Shine", weight: 10, slowMs: 6000, giveUpMs: 20000 },
  { id: "build", icon: "🧩", label: "Building them in 3D", hint: "each one on the Sendling model", weight: 30, slowMs: 12000, giveUpMs: 30000 },
];
export const STEP_IDS = PICK_STEPS.map((s) => s.id);
const TOTAL = PICK_STEPS.reduce((n, s) => n + s.weight, 0);
const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** The bar's percent (0–100, whole): every step before `at` done, `frac` (0–1) of step `at`. `at` = STEP_IDS.length is all done. */
export function pickProgress(at, frac = 0) {
  const k = typeof at === "string" ? STEP_IDS.indexOf(at) : Number(at);
  let n = 0;
  PICK_STEPS.forEach((s, i) => (n += i < k ? s.weight : i === k ? s.weight * clamp01(frac) : 0));
  return Math.round((n / TOTAL) * 100);
}

/**
 * Where a present picks up from what the chain says: "wrap" (no box yet: claim the free one), "open" (sealed), "roll"
 * (opening: the block after picks the ten), "looks" (opened: the ten are there), or null (no box and the free one is
 * gone: nothing to open). `status` is the waiting box's sendlingInfo status (1 sealed, 2 opening, 3 opened), or null.
 */
export function stepOfBox(status, starterClaimed) {
  if (status == null) return starterClaimed ? null : "wrap";
  return { 1: "open", 2: "roll", 3: "looks" }[Number(status)] ?? null;
}

/**
 * How far the roll is, by the block clock (chain.js blockClock: the parent chain's block on Robinhood Chain): the
 * opening committed at block `commit`, settling works from block `from` (sendlingInfo settleFrom), it's block `now`.
 * The blocks get it to 85%; the rest is the settle itself landing. { frac, left } (left: blocks still to come).
 */
export function rollShare({ commit, from, now }) {
  const c = Number(commit), f = Number(from), n = Number(now);
  if (![c, f, n].every(Number.isFinite) || f <= c) return { frac: 0, left: null };
  const left = Math.max(0, f - n);
  return { frac: 0.85 * clamp01((n - c) / (f - c)), left };
}

/**
 * The one the present picks for you among the ones on offer ([{ c: sendlingChoices row }]): the shiniest (its Shine
 * Score), the first of equals. You can still pick another before it's yours. -1 for none.
 */
export function presentPick(offered = []) {
  let best = -1, top = -Infinity;
  offered.forEach((o, k) => {
    const s = Number(o?.c?.shine ?? 0);
    if (s > top) (top = s), (best = k);
  });
  return best;
}

/** The cards a settling shuffle lights, [{ k, ms }], ending on `target`: `hops` of them, each held longer than the last. */
export function settleRun(target, count, hops = 14, rand = Math.random) {
  if (!(count > 0) || target < 0) return [];
  const out = [];
  let at = Math.floor(rand() * count);
  for (let i = 0; i < hops - 1; i++) {
    let next = Math.floor(rand() * count);
    if (count > 1 && next === at) next = (next + 1) % count;
    out.push({ k: (at = next), ms: Math.round(45 + 260 * (i / hops) ** 2) });
  }
  out.push({ k: target, ms: 360 });
  return out;
}

/** Races `p` against `ms`: resolves as `p` does, or rejects Error("slow") after ms (`p` keeps going). */
export function within(p, ms) {
  let t;
  return Promise.race([Promise.resolve(p).finally(() => clearTimeout(t)), new Promise((_, no) => (t = setTimeout(() => no(Object.assign(new Error("slow"), { slow: true })), ms)))]);
}

// --- the new Sendling's stats on the reveal (statcard.js) -----------------------------------------------------------
/** The rarity a new Sendling rolls, 1–10 (LibSendlingStats START_LEVELS; it starts at level 1 whatever it rolls) and the
 * base Shine it sets: 300 + 30 × the roll. */
export const START_LEVELS = 10;
export const shineOfLevel = (level) => 300 + 30 * Number(level);

/**
 * What a rarity roll is, in words and sound, by the stake bands (levels 1–4, 5–7, 8–9, 10): { word, sound, big }.
 * `big`: a roll worth the bigger burst.
 */
export function rollWord(level) {
  const l = Math.max(1, Math.min(START_LEVELS, Math.round(Number(level) || 1)));
  if (l === START_LEVELS) return { word: "A perfect 10!", sound: "achievement", big: true };
  if (l >= 8) return { word: "A great roll!", sound: "rare", big: true };
  if (l >= 5) return { word: "A strong roll!", sound: "powerup", big: false };
  return { word: "A good start!", sound: "success", big: false };
}

/** The pips a level roll lights on its way to `level` (1–10): [{ level, ms }], ever slower, the last one `level`. */
export const rollRun = (level, hops = 16, rand = Math.random) => settleRun(Math.round(Number(level)) - 1, START_LEVELS, hops, rand).map(({ k, ms }) => ({ level: k + 1, ms }));
