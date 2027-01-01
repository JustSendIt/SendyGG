// A match with somebody who plays by hand (VR: sports/hands.js): their racket meets the ball as their page draws it, and
// that's a moment the server is past already (the picture is drawn a little behind, and the word takes its time to get
// here). So the last half second is kept, a tick at a time; a move goes into the tick it was made in, and the match is
// played again from there to now, with everything else in it as it was. What the match said meanwhile (a second bounce, a
// strike) is told a moment late, so a call that the move undoes is never heard.

export const REWIND = { ticks: 18, hold: 0.42, late: 0.4 }; // ticks kept; s: the longest a word is held; how far past the oldest tick a move may still be

/** A generator whose place is kept in S itself (S.rs), so a tick played again rolls the same dice. */
export const seeded = (S) => () => {
  let t = (S.rs = (S.rs + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** S as it was (its JSON), into the same object: what holds S holds it still, and its functions stay. */
function put(S, json) {
  const was = JSON.parse(json);
  for (const k of Object.keys(S)) if (typeof S[k] !== "function" && !(k in was)) delete S[k];
  Object.assign(S, was);
}

export function createRewind(S, { random = Math.random } = {}) {
  const past = []; // { t (S.t before the tick), s (S then), inputs, ev (what the tick said), left (s till it's told), said (what it told) }
  const wait = [], told = []; // (wait: { ev, left }, of ticks that stay as they are)
  let hold = 0.12;
  S.rs = (random() * 2 ** 32) | 0;
  S.rnd = seeded(S);
  const run = (rules, inputs, dt, left = hold, said = null) => {
    const row = { t: S.t, s: JSON.stringify(S), inputs, ev: null, left, said };
    row.ev = rules.step(S, inputs, dt);
    if (said) row.ev = row.ev.filter((e) => !said.has(e.e)); // (nothing is told twice)
    past.push(row);
  };
  const keep = (r) => r.ev && wait.push({ ev: r.ev, left: r.left });
  return {
    /** How far behind this server a page's picture is (s): words are held that long, so its moves are in before they're told. */
    lag(at) {
      const s = Math.max(0, Math.min(REWIND.hold, S.t - at + 0.05));
      hold += (s - hold) * (s > hold ? 0.3 : 0.02);
    },
    /** One tick of the match, any move in `inputs` ({ player: { …, m } }) put where it was made. Answers what's to be told now. */
    step(rules, inputs, dt) {
      const now = {}, moves = [];
      for (const [key, i] of Object.entries(inputs)) {
        const { m, ...rest } = i;
        now[key] = rest;
        if (m) moves.push([key, m]), delete i.m;
      }
      let from = past.length;
      for (const [key, m] of moves) {
        // (the tick that takes the match past the moment it was made: the ball is there when that tick begins, or just short of it)
        let k = past.length;
        while (k > 0 && past[k - 1].t > m.at - dt / 2) k--;
        if (k === 0 && past.length && past[0].t - m.at > REWIND.late) continue; // (too long ago to matter)
        if (k === past.length) now[key] = { ...now[key], m };
        else (past[k].inputs = { ...past[k].inputs, [key]: { ...(past[k].inputs[key] ?? now[key]), m } }), (from = Math.min(from, k));
      }
      if (from < past.length) {
        const again = past.splice(from);
        put(S, again[0].s);
        rules.wake?.(S);
        for (const r of again) run(rules, r.inputs, dt, r.left, r.said);
      }
      if (!S.over) run(rules, now, dt); // (over, its clock has stopped: nothing more to play, only to tell)
      told.length = 0;
      for (const list of [wait, past])
        for (const r of list) {
          if ((r.left -= dt) > 0 || !r.ev) continue;
          if (r.ev.length) told.push(...r.ev), (r.said = new Set([...(r.said ?? []), ...r.ev.map((e) => e.e)]));
          r.ev = null;
        }
      while (wait.length && !wait[0].ev) wait.shift();
      while (past.length > REWIND.ticks) keep(past.shift());
      return told;
    },
    /** The match is over and all of it is told. */
    over: () => Boolean(S.over) && !wait.length && !past.some((r) => r.ev),
    /** Somebody left, or a play was called: what's past stays as it is. */
    clear() {
      past.forEach(keep), (past.length = 0);
    },
  };
}

const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const POINT = { min: -150, max: 150 };
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const triple = (a, lo, hi) => {
  if (!Array.isArray(a) || a.length !== 3) return null;
  const out = a.map((v) => num(v, lo, hi));
  return out.includes(null) ? null : out;
};
/**
 * What a page says it did, where the moment and the spot are its own picture's (baseball's swing and pitch:
 * rules/slugger.js), cleaned: { n (its number: each one's played once), s (what it was), at (the match's own time in its
 * picture), x, y (where over the plate), h (s the button was held) }. null: nothing of the kind.
 */
export function goOf(m) {
  if (!isObj(m) || !Number.isSafeInteger(m.n) || typeof m.s !== "string") return null;
  return { n: m.n, s: m.s.slice(0, 8), at: Number.isFinite(m.at) ? m.at : null, x: num(m.x, -2, 2) ?? 0, y: num(m.y, 0, 3) ?? 0, h: num(m.h, 0, 5) ?? 0 };
}
/**
 * What a page that plays by hand adds to its input, cleaned: `hv` (1 the right hand, 2 the left), `at` (the match's own
 * time in its picture), and now and then a move `m`: { n (its number), s (what it was), b (where the ball was), v (how it
 * left), w (its twist) }. null: nothing of the kind.
 */
export function handOf(m) {
  if (!isObj(m) || (m.hv !== 1 && m.hv !== 2)) return null;
  const at = Number.isFinite(m.at) ? m.at : null, out = { hv: m.hv, at, ...(m.c === 1 ? { c: 1 } : {}) }; // (none yet: its first word, before it has been told the time)
  if (at !== null && isObj(m.m) && typeof m.m.s === "string" && Number.isInteger(m.m.n)) {
    const b = triple(m.m.b, POINT.min, POINT.max), v = triple(m.m.v, -60, 60);
    if (b && v) out.m = { n: m.m.n, at: Number.isFinite(m.m.at) ? Math.min(m.m.at, at) : at, s: m.m.s.slice(0, 12), b, v, w: num(m.m.w, -40, 40) ?? 0 };
  }
  return out;
}
