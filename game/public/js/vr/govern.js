// The best picture this headset can hold, and as many of them a second. Three things are turned, each for what it helps: how
// sharp the picture is, which is the graphics chip's work; how much is in it, which is mostly the page's own (each thing it
// sends costs it time); and how many a second the headset shows, where it lets us choose. Which of the first two is late is
// told by the page's time in a picture. Down as soon as pictures come late, up a step at a time after some good seconds,
// what you miss most first; a step up that doesn't hold is taken back, and waits longer each time before it's tried again:
// so nothing goes to and fro. What held in a place is kept for next time.
// Pure sums (vr-govern.test.mjs plays headsets of all kinds to it); session.js feeds it and draw.js, engine.js obey.
// A page's own picture is steered by the same (meta/auto.js), with steps of its own.

/** How sharp: × the picture a headset's browser gives by itself, each way. */
export const SHARP = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4];
const USUAL = SHARP.indexOf(1);
/**
 * How much is in it, all of it first: every: the sun's shadows are drawn anew in every so-manieth picture; shadow: × how
 * fine they are; dist: × how far things are drawn; grass: × how much of it.
 */
export const FULL = [
  { every: 1, shadow: 1, dist: 1, grass: 1 },
  { every: 2, shadow: 1, dist: 1, grass: 1 },
  { every: 2, shadow: 1, dist: 0.9, grass: 0.8 },
  { every: 2, shadow: 0.5, dist: 0.8, grass: 0.65 },
  { every: 3, shadow: 0.5, dist: 0.7, grass: 0.5 },
  { every: 3, shadow: 0.5, dist: 0.6, grass: 0.35 },
];

const WINDOW = 700, FEW = 8; // ms, and pictures, that are judged together
const HOLD = 5, MOST = 600; // s of good pictures before the first step up, and the longest that wait grows to
const TRIAL = 9; // s in which a step up has to prove itself

/**
 * most(): how sharp this headset can show at all (its own dots); rates: how many a second it can be asked for, the one it starts
 * with first ([]: it has its own); from: { sharp, less } to begin with: SHARP's and FULL's places.
 * screen: for a page's own picture, where things may fill in behind it at any time (one long wait is no reason to change it) and
 * where less may be no use at all (then it's given back). sharps, usual, full: its own steps; floor: it stays that sharp while
 * there's anything else to give, deep: and this sharp whatever happens; soft: up to there what's left out is hardly seen;
 * halves(): how often the screen's pace can be halved and still look smooth (an even 60 of 120); settle(from, to): for how
 * many stretches a step of less isn't judged.
 * → { sharp: × the usual size, less: which of FULL, rate: a second (0: its own), slower: every so-manieth picture only, frame(…), … }
 */
export function createGovernor({ most = () => 1, rates = [], from = {}, floor = 0, deep = floor, screen = false, sharps = SHARP, usual = USUAL, full = FULL, soft = full.length - 1, halves = () => 0, settle = () => 2 } = {}) {
  const SHARP = sharps, USUAL = usual, FULL = full;
  let top = USUAL;
  // (asked every time: it's another once both eyes are drawn at once)
  const sees = () => {
    for (top = USUAL; top + 1 < SHARP.length && SHARP[top + 1] <= most() + 0.02; ) top++;
    return top;
  };
  const last = FULL.length - 1, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let sharp = clamp(from.sharp ?? USUAL, deep, SHARP.length - 1), less = clamp(from.less ?? 0, 0, last), rate = 0, half = clamp(from.half ?? 0, 0, halves());
  let acc = 0, clock = 0, wait = 3, bad = 0, good = 0, tried = null, drop = null, blamed = 0, blame = 60, steady = 0, ebb = null, rest = null;
  const own = [], gaps = [], late = { n: 0 }, chip = { asked: 0, still: 0 }, need = new Map(); // "sharp:5" → s of good pictures before that's tried
  const seen = { avg: 0, late: 0, own: 0 };
  const needOf = (k) => need.get(k) ?? HOLD;

  /** Everything's as it was before the last step up, which waits a good deal longer now. */
  function undo() {
    need.set(tried.key, Math.min(MOST, needOf(tried.key) * 3));
    (sharp = tried.sharp), (less = tried.less), (rate = tried.rate), (half = tried.half), (tried = null);
  }
  const moved = (was = less) => ((bad = good = steady = 0), (wait = was === less ? 2 : settle(was, less)), true);

  /** A window is full: what now? → whether anything changed. */
  function judge(budget, calm) {
    const n = own.length, avg = acc / n, share = late.n / n, busy = own.sort((a, b) => a - b)[Math.floor(n * 0.75)];
    const s = acc / 1000, usually = screen ? gaps.sort((a, b) => a - b)[n >> 1] : avg;
    gaps.length = 0;
    // (the chip was through with the last picture whenever the next one began, and it's late all the same: a smaller one is no use)
    const idle = chip.asked >= 4 && chip.still < chip.asked * 0.25;
    (seen.avg = avg), (seen.late = share), (seen.own = busy), (acc = late.n = own.length = chip.asked = chip.still = 0);
    if (sharp > sees()) return (sharp = top), moved();
    if (half > halves()) return (half = halves()), moved();
    if (wait > 0) return wait--, false; // (what a step brings with it, new sheets, a place that fills in, isn't judged)
    const far = usually > budget * 1.6, slow = share > (screen ? 0.05 : 0.12) || usually > budget * 1.1;
    if (!slow) {
      (bad = 0), (steady += s), (good = share < 0.05 && avg < budget * 1.06 ? good + s : 0);
      if (good > 3) drop = ebb = rest = null;
      if (tried && clock - tried.at > TRIAL) tried = null;
      return !tried && climb(budget, busy, calm);
    }
    (good = steady = 0), bad++;
    const was = less;
    if (tried) return undo(), moved(was);
    // (one slow stretch may be anything: a door, a friend who comes in)
    if (!far && bad < 2) return false;
    if (rest && clock < rest.till && avg < rest.avg * 1.25) return false; // (nothing helps here: it stays as good as it can be)
    if (rate) return rate--, moved(); // (fewer a second, before anything's missing from them)
    // (three steps down, and nothing's faster for it: it isn't the size of the picture. It's sharp again, with less in it)
    if (drop && (drop.sharp - sharp >= 3 || (screen && sharp === floor && less > drop.less)) && avg > drop.avg * 0.92) {
      (sharp = drop.sharp), (drop = null), (blamed = clock + blame), (blame = Math.min(MOST, blame * 2));
      ebb ??= { avg, busy, less }, (less = Math.min(last, less + 1));
      return moved(was);
    }
    const small = clock < blamed, page = busy > budget * 0.78 || small || idle, much = far ? 2 : 1;
    const leave = (most) => (ebb ??= { avg, busy, less }, (less = Math.min(most, less + much)), moved(was));
    // (an even 60 a second looks better than 70 to 110 by turns, and leaves the time for all of it)
    const halve = () => (half++, (less = 0), (sharp = Math.min(USUAL, top)), (drop = ebb = null), (blamed = 0), moved(was));
    // (the same with what was left out of it, once it's known that it isn't the size either. A picture that takes the page less
    // time has been of use though it's no sooner on the screen yet: some show one only at every second beat till it's in time)
    if (screen && ebb && (less === last || (small && less - ebb.less >= 3)) && less > ebb.less && avg > ebb.avg * 0.92 && busy > ebb.busy * 0.92) {
      if (half < halves()) return halve();
      return (less = ebb.less), (ebb = null), (rest = { avg, till: clock + blame }), (blame = Math.min(MOST, blame * 2)), moved(was);
    }
    if (page && less < soft) return leave(soft);
    if (page && half < halves()) return halve();
    if (page && less < last) return leave(last);
    // (with nothing left to leave out of it a smaller picture is all there is, unless that was no use just now: then it's as
    // sharp as it can be, however few there are)
    if (sharp > floor && !small) return (drop ??= { avg, sharp, less }), (sharp = Math.max(floor, sharp - much)), moved();
    if (less < soft) return leave(Math.min(soft, less + 1));
    if (half < halves()) return halve();
    if (less < last) return leave(last);
    return sharp > deep && !small && (sharp--, moved());
  }
  /** Room for more: first as sharp as usual, then all that's in it, then more a second, then sharper still. */
  function climb(budget, busy, calm) {
    const go = (key, fn) => {
      if (good < needOf(key)) return false;
      tried = { key, at: clock, sharp, less, rate, half };
      return fn(), moved(tried.less);
    };
    if (sharp < Math.min(USUAL, top)) return go(`sharp:${sharp + 1}`, () => sharp++);
    // (more things take the page more time: only where it has some. And only while you look about calmly: some of it shows)
    if (less > 0 && busy < budget * 0.66) return calm && go(`less:${less - 1}`, () => less--);
    if (less) return false;
    if (half) return busy < (budget * half * 0.7) / (half + 1) && go(`half:${half - 1}`, () => half--);
    if (rate + 1 < rates.length && busy < 620 / rates[rate + 1]) return go(`rate:${rate + 1}`, () => rate++);
    return sharp < top && go(`sharp:${sharp + 1}`, () => sharp++);
  }

  return {
    get sharp() {
      return SHARP[Math.min(sharp, sees())];
    },
    get less() {
      return less;
    },
    get rate() {
      return rates[rate] ?? 0;
    },
    /** Only every so-manieth of the pictures the screen could show is drawn, evenly. */
    get slower() {
      return half + 1;
    },
    /** What it holds now, to begin with next time: { sharp, less } (a screen's: half too). */
    get state() {
      return half ? { sharp, less, half } : { sharp, less };
    },
    /** s of pictures in time, one after the other, with nothing changed. */
    get steady() {
      return steady;
    },
    /** Nothing's left out, and it's as sharp as this headset shows, and as often. */
    get best() {
      return !less && !half && sharp >= sees() && rate + 1 >= rates.length;
    },
    /** The last stretch that was judged: { avg: ms a picture, late: the share that came late, own: the page's ms }. */
    seen,
    /**
     * A picture: ms since the one before, the page's own ms in it, ms there are for one (what the headset shows a second),
     * whether you look about calmly, and whether the chip was still at the one before when it began (null: not known).
     * → whether .sharp, .less or .rate has changed.
     */
    frame(ms, page, budget, calm = true, still = null) {
      if (!(ms > 0) || ms > 400) return (acc = late.n = own.length = gaps.length = chip.asked = chip.still = 0), (wait = Math.max(wait, 1)), false; // (it stood still: a place being put up, the headset put down)
      (acc += ms), (clock += ms / 1000), own.push(page), gaps.push(ms);
      if (still !== null) chip.asked++, still && chip.still++;
      if (ms > budget * (1 + 0.5 / (half + 1))) late.n++; // (by half a beat of the screen's or more)
      return acc >= WINDOW && own.length >= FEW && judge(budget, calm);
    },
    /** Something else is there to see: what's been seen so far says nothing of it. */
    pause(n = 3) {
      (acc = late.n = own.length = gaps.length = chip.asked = chip.still = 0), (wait = Math.max(wait, n)), (tried = drop = ebb = rest = null), (bad = good = steady = 0);
    },
  };
}

// What held in each place, for the next time: { "Adreno (TM) 740|world": { sharp, less, level, top } }: level: how much is
// built there at all (meta/engine.js: 1 … 3), top: { level, t }: more than that was too much, then.
const KEY = "send.vr.best2"; // (a number on, with WAYS, when everything's drawn lighter: what a headset managed before that says nothing now)
const store = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};
const all = (key = KEY) => {
  try {
    const o = JSON.parse(store()?.getItem(key));
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
};
export const held = {
  /** What held there last (null: never been). */
  get(chip, place) {
    const o = all()[`${chip}|${place}`], ok = (v, n, from = 0) => Number.isInteger(v) && v >= from && v < n;
    if (!o || !ok(o.sharp, SHARP.length) || !ok(o.less, FULL.length)) return null;
    return { sharp: o.sharp, less: o.less, level: ok(o.level, 4, 1) ? o.level : null, top: ok(o.top?.level, 4, 1) && o.top.t > 0 ? { level: o.top.level, t: o.top.t } : null };
  },
  set(chip, place, { sharp, less, level = null, top = null }) {
    const o = all(), k = `${chip}|${place}`, now = { sharp, less, level, top };
    if (JSON.stringify(o[k]) === JSON.stringify(now)) return;
    delete o[k], (o[k] = now);
    for (const old of Object.keys(o).slice(0, -40)) delete o[old];
    try {
      store()?.setItem(KEY, JSON.stringify(o));
    } catch {}
  },
};

/**
 * Which way of drawing is the better one in a place, by what each of them has held there: "two", both eyes in one send, takes
 * the page and the browser half the work, but gives the chip more of it (what a headset saves at the edges of your view isn't
 * to be had then); "one" is one eye after the other. Which of them a headset waits for nobody can say beforehand: so the
 * other one is tried where the first doesn't hold all there is, and the better one stays, for two weeks.
 */
const WAYS = "send.vr.ways2", LASTS = 14 * 864e5;
const worth = ({ full, sharp, less }) => full - 0.3 * Math.max(0, 1 - sharp) - 0.03 * less;
export const ways = {
  pick(chip, place, now = Date.now()) {
    const o = all(WAYS)[`${chip}|${place}`], known = (w) => (o?.[w]?.full > 0 && Math.abs(now - o[w].t) < LASTS ? o[w] : null), two = known("two"), one = known("one");
    if (!two || (two.full > 0.96 && two.sharp >= 1 && two.less <= 2)) return "two";
    return !one || worth(one) > worth(two) + 0.02 ? "one" : "two";
  },
  /** What a way held there: full: of the pictures a headset asks for, the share that came (0 … 1). */
  note(chip, place, way, { full, sharp, less }, now = Date.now()) {
    const o = all(WAYS), k = `${chip}|${place}`, was = o[k];
    delete o[k], (o[k] = { ...was, [way]: { full: +Math.min(1, full).toFixed(3), sharp, less, t: now } });
    for (const old of Object.keys(o).slice(0, -40)) delete o[old];
    try {
      store()?.setItem(WAYS, JSON.stringify(o));
    } catch {}
  },
};
