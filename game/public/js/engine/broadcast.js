// The TV coverage every game shares (the eight sports, golf, racing, the Colosseum): what makes a match feel like the
// real sport on a screen. Original designs only: no league's, team's or broadcaster's graphics.
//
//   const bug = createScorebug(el)      bug.set(bugOf(sport, snap, { names }))   the score bug: sides, score, clock, period
//   await showLineUp({ emoji, title, sub, sides: [{ name, color, players: [{ name, you, human }], more, wrap }] })
//                                       the walk-out card over the opening camera move: 3.6 s, any key or tap skips it,
//                                       it never takes a press from the game (the same rule as engine/celebrate.js)
//   callOut("What a save!", { tone })   the commentator's line, a strip under the bug: one at a time, about 2 s
//   replayBadge(true | false)           "REPLAY" while a replay plays (the page draws the replay itself)
//   firstTime(id, { title, rows })      a game's controls card, once per browser (Got it, or any key), null after that
//   createTape({ seconds })             the last few seconds of snapshots, for a replay: tape.push(s, at), tape.clip(from, to)
//   callFor(sport, e, ctx, n)           the commentator's words for a match event (null: nothing to say)
//
// The pure parts (bugOf, callFor, createTape, lineUpOf, sweepK, delayFor) run in Node too (meta/test/broadcast.test.mjs).
// No import of any page's code: a page that uses this drags nothing else in.

const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];
const ord = (n) => ORD[n - 1] ?? `${n}th`;
/** Seconds as a clock: 185 → "3:05". */
export const fmtClock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
const TENNIS = ["0", "15", "30", "40", "40"];

/**
 * The score bug's model from a sport's snapshot (rules/<sport>.js snap): `{ sides: [{ name, score, on, sub }], clock,
 * period, chips, bases }`. `on` marks the side with the serve, the ball or the bat; `sub` a side's points in the game
 * (tennis); `bases` baseball's three bases. Null without a snapshot.
 */
export function bugOf(sport, s, { names = ["Home", "Away"], roster = [] } = {}) {
  if (!s || !Array.isArray(s.sc)) return null;
  const sides = [0, 1].map((i) => ({ name: names[i] ?? (i ? "Away" : "Home"), score: String(s.sc[i] ?? 0), on: false, sub: "" }));
  const m = { sides, clock: "", period: "", chips: [], bases: null };
  const sideOf = (i) => (i != null && i >= 0 ? roster[i]?.side ?? -1 : -1);
  const on = (side) => side === 0 || side === 1 ? (sides[side].on = true) : null;
  switch (sport) {
    case "soccer":
    case "hockey": {
      const reg = sport === "soccer" ? 2 : 3;
      m.clock = s.so ? "" : fmtClock(s.c ?? 0);
      m.period = s.so || s.ph === "shootout" ? "Shootout" : s.p > reg ? (sport === "soccer" ? "Extra time" : "Overtime") : `${ord(s.p ?? 1)} ${sport === "soccer" ? "half" : "period"}`;
      break;
    }
    case "hoops":
      m.clock = fmtClock(s.c ?? 0);
      m.period = s.p > 4 ? "Overtime" : `${ord(s.p ?? 1)} quarter`;
      if (s.ph === "play" && s.sh != null) m.chips.push(`Shot clock ${s.sh}`);
      on(sideOf(s.o));
      break;
    case "football":
      m.clock = fmtClock(s.c ?? 0);
      m.period = s.p > 4 ? "Overtime" : `${ord(s.p ?? 1)} quarter`;
      if (s.msg) m.chips.push(s.msg);
      on(s.o);
      break;
    case "slugger":
      m.period = `${s.top ? "Top" : "Bottom"} of the ${ord(s.inn ?? 1)}`;
      if (s.cnt) m.chips.push(`${s.cnt[0]}–${s.cnt[1]}`);
      m.chips.push(`${s.outs ?? 0} out`);
      m.bases = Array.isArray(s.bases) ? s.bases.map(Boolean) : null;
      on(s.top ? 1 : 0); // (the visitors bat first)
      break;
    case "tennis": {
      const deciding = !s.tb && s.pt?.[0] === 3 && s.pt?.[1] === 3;
      for (const i of [0, 1]) sides[i].sub = s.tb ? String(s.pt?.[i] ?? 0) : TENNIS[s.pt?.[i] ?? 0] ?? "40";
      m.period = s.tb ? "Tiebreak" : deciding ? "Deciding point" : "Games";
      if (s.f) m.chips.push("Second serve");
      on(s.srv);
      break;
    }
    case "volley":
      m.period = "First to 15";
      on(s.srv);
      break;
    case "bowling":
      m.period = `Frame ${Math.min(10, (s.fr ?? 0) + 1)} of 10`;
      if (roster[s.turn]) m.chips.push(`${roster[s.turn].name}: ball ${(s.n ?? 0) + 1}`), on(roster[s.turn].side);
      break;
    case "putt":
      m.period = `Hole ${(s.hole ?? 0) + 1} of ${s.holes ?? 9}`;
      m.chips.push("Fewest strokes wins");
      break;
  }
  return m;
}

/**
 * The commentator: a short line for a match event, from your seat (`ours`: your side did it; null when it has no
 * side). Each event has a few lines, taken in turn by `n`. The big moments that already fill the screen (a goal, a
 * strike, a home run, a touchdown) have none: those are the page's own call and Sendy's cut scene.
 */
const CALLS = {
  save: { ours: ["What a save!", "Kept out!", "Big stop!"], theirs: ["Saved by the keeper", "The keeper has it", "Denied!"], tone: "good" },
  block: { ours: ["Blocked!", "Not in this house!", "Stuffed at the net!"], theirs: ["Blocked", "Turned away"], tone: "good" },
  steal: { ours: ["Pocket picked!", "Stolen!", "Great hands!"], theirs: ["Turnover", "They steal it"], tone: "good" },
  int: { ours: ["Picked off!"], theirs: ["Intercepted"], tone: "good" },
  sack: { ours: ["Sacked!", "Brought down behind the line!"], theirs: ["Sacked"], tone: "good" },
  first: { ours: ["First down!", "Move the chains!"], theirs: ["First down"], tone: "" },
  fumble: { ours: ["Loose ball: recovered!"], theirs: ["Fumble!"], tone: "bad" },
  rim: { any: ["Off the rim!", "In and out!", "So close!"], tone: "" },
  airball: { any: ["Air ball"], tone: "" },
  board: { any: ["Off the glass"], tone: "" },
  post: { any: ["Off the post!", "The woodwork!"], tone: "" },
  walk: { any: ["Ball four: take your base"], tone: "" },
  out: { any: ["Out!", "One away", "Retired"], tone: "" },
  thrownOut: { any: ["Thrown out!", "Beaten to the bag!"], tone: "" },
  swingMiss: { any: ["Swing and a miss!", "Strike!"], tone: "" },
  foul: { any: ["Foul ball"], tone: "" },
  fault: { any: ["Fault", "Long"], tone: "" },
  tiebreak: { any: ["Tiebreak!"], tone: "good" },
  split: { any: ["A split: tough leave"], tone: "bad" },
  gutter: { any: ["In the gutter"], tone: "bad" },
  spike: { ours: ["Spiked!", "Hammered down!"], theirs: ["Spike!"], tone: "good" },
  crossover: { ours: ["Broke the ankles!", "What a move!"], theirs: ["Nice handles"], tone: "good" },
  period: { any: ["End of the period", "That's the period"], tone: "" },
  overtime: { any: ["We're going to overtime!"], tone: "good" },
  shootout: { any: ["It goes to a shootout!"], tone: "good" },
  safety: { ours: ["Safety! Two points"], theirs: ["Safety"], tone: "good" },
  turnover: { any: ["Turnover"], tone: "" },
  incomplete: { any: ["Incomplete", "Falls incomplete"], tone: "" },
  punt: { any: ["Punt away"], tone: "" },
};
const BASE = ["home", "first", "second", "third"], GONE = ["", "One away", "Two away", "Side retired"];
/** Baseball's umpire counts: what an event says there (null: nothing; undefined: as in any other sport). */
const UMPIRE = {
  strike: (e) => (e.n === 1 ? ["Strike one"] : e.n === 2 ? ["Strike two"] : null), // (the third is the out)
  ball: (e) => (e.n === 3 ? ["Ball three"] : null),
  swingMiss: () => ["Swing and a miss!"],
  hbp: () => ["Hit by the pitch: take your base"],
  bobble: () => ["Bobbled it!"],
  thrownOut: (e) => (BASE[e.base] ? [`Out at ${BASE[e.base]}!`] : undefined),
  out: (e) => (e.why === "strikeout" ? [e.outs >= 3 ? "Struck out! Side retired" : "Struck out!"] : e.why === "flyout" ? [`Caught! ${GONE[e.outs] ?? ""}`.trim()] : GONE[e.outs] ? [GONE[e.outs]] : undefined),
};
export function callFor(sport, e, { ours = null } = {}, n = 0) {
  const said = sport === "slugger" && e ? UMPIRE[e.e]?.(e) : undefined;
  if (said !== undefined) return said && { text: said[Math.abs(n | 0) % said.length], tone: "" };
  const c = CALLS[e?.e];
  if (!c) return null;
  // (baseball's "out" and bowling's "foul" mean other things than a line would say for another sport)
  if (e.e === "foul" && sport !== "slugger") return null;
  if (e.e === "out" && sport !== "slugger") return null;
  if (e.e === "block" && sport === "football") return null;
  const lines = ours === true ? c.ours ?? c.any : ours === false ? c.theirs ?? c.any : c.any ?? c.theirs;
  if (!lines?.length) return null;
  return { text: lines[Math.abs(n | 0) % lines.length], tone: ours === false && c.tone === "good" ? "" : c.tone };
}

/**
 * Golf's commentator: a line for where a shot came to rest. `lie` is the course's word for it (golf/course.js),
 * `toPin` the metres left, `from` the lie it was played from, `carry` the metres it went. Null when the screen
 * already says it (holed, water, out of bounds: the page's big words) or there is nothing worth a line.
 */
export function golfCall({ lie = "", toPin = Infinity, from = "", carry = 0 } = {}, n = 0) {
  const say = (lines, tone = "") => ({ text: lines[Math.abs(n | 0) % lines.length], tone });
  const left = `${toPin < 10 ? toPin.toFixed(1) : Math.round(toPin)} m`, putted = from === "green" || from === "fringe";
  if (lie === "green") {
    if (putted) return toPin <= 0.6 ? say(["A tap-in left", "Just short: tap it in"]) : null; // (a putt that stayed out)
    if (toPin <= 3) return say([`Stone dead: ${left} away!`, `Right at the flag: ${left} left!`], "good");
    if (toPin <= 8) return say([`On the green, ${left} to the pin`, `A good look from ${left}`], "good");
    return say([`Finds the green, ${left} to go`, `On the dance floor: ${left} away`]);
  }
  if (lie === "fringe") return putted ? null : say(["On the fringe", "Just off the green"]);
  if (lie === "bunker") return say(["In the sand", "Finds the bunker", "On the beach"], "bad");
  if (lie === "deep") return say(["Deep rough: a tough one from there", "In the thick stuff"], "bad");
  if (lie === "rough") return say(["In the rough", "Just off the fairway"]);
  if (lie === "fairway" || lie === "first") {
    if (from !== "tee") return say(["Back in play", "On the fairway"]);
    return carry >= 230 ? say([`Bombed it: ${Math.round(carry)} m down the middle!`, `${Math.round(carry)} m, and it's on the fairway!`], "good") : say(["Fairway", "Down the middle", "Finds the short grass"], "good");
  }
  return null;
}

/**
 * The last `seconds` of a match's snapshots, for a replay. `clip(fromMs, toMs)` is the stretch from `fromMs` ago to
 * `toMs` ago (newest last, each `{ s, at }` with the time it arrived), or null when there are fewer than three.
 */
export function createTape({ seconds = 8 } = {}) {
  let tape = [];
  return {
    push(s, at) {
      tape.push({ s, at });
      const from = at - seconds * 1000;
      while (tape.length > 2 && tape[0].at < from) tape.shift();
    },
    clip(fromMs, toMs = 0, now = tape[tape.length - 1]?.at ?? 0) {
      const c = tape.filter((x) => x.at >= now - fromMs && x.at <= now - toMs);
      return c.length >= 3 ? c : null;
    },
    clear: () => (tape = []),
    size: () => tape.length,
  };
}

/**
 * The line-up card's model from a match's roster: each side's players, the people first, you marked, at most `max`
 * names a side and "+ n more".
 */
export function lineUpOf({ emoji = "🏟️", title = "", sub = "", roster = [], you = -1, names = ["Home", "Away"], colors = ["#9ee81f", "#ffffff"], max = 6 } = {}) {
  const sides = [0, 1].map((side) => {
    const all = roster.map((r, i) => ({ name: r.name ?? "Player", you: i === you, human: Boolean(r.human), side: r.side })).filter((r) => r.side === side);
    all.sort((a, b) => Number(b.you) - Number(a.you) || Number(b.human) - Number(a.human));
    return { name: names[side], color: colors[side], players: all.slice(0, max).map(({ name, you: me, human }) => ({ name, you: me, human })), more: Math.max(0, all.length - max) };
  });
  return { emoji, title, sub, sides: sides.filter((s) => s.players.length) };
}

/** The opening camera move's blend: 0 (the wide shot from the stands) to 1 (the match's own camera), eased both ends. */
export const sweepK = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/**
 * How far behind the newest snapshot to draw, from how often they come (ms between them, smoothed): one gap and a
 * little, so there is always a next one to draw toward. Twice the snapshots, half the wait: about 40 ms at 30 a second.
 */
export const delayFor = (gapMs) => Math.round(Math.max(36, Math.min(90, (Number(gapMs) || 66) + 6)));

// --- the page -----------------------------------------------------------------------------------------------------------
const has = () => typeof document !== "undefined";
const el = (cls, ...kids) => {
  const e = document.createElement(cls.startsWith("button") ? "button" : "div");
  e.className = cls.replace(/^button\.?/, "");
  for (const k of kids) if (k != null && k !== "") e.append(k);
  return e;
};
const span = (cls, text) => Object.assign(document.createElement("span"), { className: cls, textContent: text });
let cssDone = false;
function css() {
  if (cssDone || !has()) return;
  cssDone = true;
  if (!document.querySelector('link[href="/css/broadcast.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/broadcast.css" }));
}
const still = () => has() && (document.documentElement.classList.contains("motion-off") || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
/** A key or a press that should end a card: not a held key repeating, not a modifier alone, not typing in a field. */
const ends = (e) => {
  if (e.type !== "keydown") return true;
  if (e.repeat || ["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"].includes(e.key)) return false;
  const t = e.target;
  return !(t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)));
};
/** Runs `fn` on the next key or press (after `grace` ms); never stops the event: the game hears it too. Returns its undo. */
function onAny(fn, grace = 350) {
  const t0 = performance.now(), h = (e) => performance.now() - t0 > grace && ends(e) && fn(e);
  addEventListener("keydown", h, { capture: true, passive: true });
  addEventListener("pointerdown", h, { capture: true, passive: true });
  return () => (removeEventListener("keydown", h, { capture: true }), removeEventListener("pointerdown", h, { capture: true }));
}

/** The score bug in `root` (it keeps root's own classes): `set(model)` redraws only when something changed. */
export function createScorebug(root) {
  css();
  root.classList.add("bc-bug");
  let key = "";
  return {
    el: root,
    set(m) {
      const k = JSON.stringify(m ?? null);
      if (k === key) return;
      key = k;
      if (!m) return root.replaceChildren();
      const side = (s, i) => el(`bc-side${i ? " away" : " home"}${s.on ? " on" : ""}`, span("bc-chip", ""), span("bc-name", s.name), s.sub ? span("bc-sub", s.sub) : "", span("bc-score", s.score));
      const bases = m.bases ? el("bc-bases", ...m.bases.map((b, i) => span(`bc-base b${i + 1}${b ? " on" : ""}`, ""))) : "";
      if (bases) bases.setAttribute("aria-label", `Runners on: ${["first", "second", "third"].filter((_, i) => m.bases[i]).join(", ") || "nobody"}`);
      root.replaceChildren(
        el("bc-row", side(m.sides[0], 0), side(m.sides[1], 1), m.clock || m.period ? el("bc-time", m.clock ? span("bc-clock", m.clock) : "", m.period ? span("bc-period", m.period) : "") : ""),
        m.chips.length || bases ? el("bc-chips", bases, ...m.chips.map((c) => span("bc-tag", c))) : "",
      );
      root.setAttribute("aria-label", `${m.sides[0].name} ${m.sides[0].score}, ${m.sides[1].name} ${m.sides[1].score}${m.clock ? `, ${m.clock}` : ""}${m.period ? `, ${m.period}` : ""}`);
    },
  };
}

let lineUp = null;
/**
 * The walk-out card: who plays, over the opening camera move. Resolves `{ skipped }` when its time is up or on any
 * key or press (which the game hears too). One at a time: a new one ends the old.
 */
export function showLineUp(model, { ms = 3600 } = {}) {
  if (!has() || !model?.sides?.length) return Promise.resolve({ skipped: false });
  css();
  lineUp?.end(true);
  const coarse = globalThis.matchMedia?.("(pointer: coarse)").matches;
  const card = el(
    `bc-lineup${still() ? " still" : ""}`,
    el("bc-lu-head", span("bc-lu-emoji", model.emoji ?? ""), el("bc-lu-titles", span("bc-lu-title", model.title ?? ""), model.sub ? span("bc-lu-sub", model.sub) : "")),
    el(
      "bc-lu-sides",
      ...model.sides.map((s) => {
        const col = el(`bc-lu-side${s.wrap ? " wrap" : ""}`, el("bc-lu-team", span("bc-chip", ""), span("", s.name)), ...s.players.map((p) => span(`bc-lu-p${p.you ? " you" : p.human ? " human" : ""}`, p.you ? `${p.name} (you)` : p.name)), s.more ? span("bc-lu-p more", `+ ${s.more} more`) : "");
        col.style.setProperty("--bc-team", s.color ?? "#9ee81f");
        return col;
      }),
    ),
    span("bc-lu-hint", coarse ? "Tap to skip" : "Any key skips"),
  );
  card.setAttribute("role", "status");
  document.body.append(card);
  requestAnimationFrame(() => card.classList.add("on"));
  return new Promise((resolve) => {
    let done = false;
    const end = (skipped) => {
      if (done) return;
      done = true;
      off();
      clearTimeout(timer);
      lineUp = null;
      card.classList.remove("on");
      setTimeout(() => card.remove(), 260);
      resolve({ skipped: Boolean(skipped) });
    };
    const off = onAny(() => end(true)), timer = setTimeout(() => end(false), ms);
    lineUp = { end };
  });
}
export const endLineUp = () => lineUp?.end(true);

/**
 * The race commentator (Send Racing): a line when someone else takes the flag, your last lap starts, you take the
 * lead, or you gain or lose a place. `was` and `now` are the race's racers ({ id, name, place, laps (done), result })
 * before and after one server update, `seat` yours, `laps` the race's. Null when nothing is worth a line, or once you
 * are across the line yourself (the results say the rest). `{ text, tone, place }`: `place` marks a line about a
 * place, which the page spaces out (two cars side by side swap places often).
 */
export function raceCall(was, now, seat, laps) {
  const a = was?.find?.((r) => r.id === seat), b = now?.find?.((r) => r.id === seat);
  if (!a || !b || a.result || b.result) return null;
  const flag = (rs) => rs.find((r) => r.result?.ms != null && r.place === 1);
  const winner = flag(now);
  if (winner && !flag(was) && winner.id !== seat) return { text: `🏁 ${winner.name} takes the flag!`, tone: "" };
  if (laps > 1 && b.laps === laps - 1 && a.laps === laps - 2) return { text: "🔔 Final lap!", tone: "good" };
  if (b.place === 1 && a.place > 1) return { text: "🥇 You take the lead!", tone: "good", place: true };
  if (b.place < a.place) return { text: `⬆️ Up to P${b.place}!`, tone: "good", place: true };
  if (b.place > a.place) return { text: `⬇️ Down to P${b.place}`, tone: "bad", place: true };
  return null;
}

let strip = null, stripT = 0, lastCall = 0;
/** The commentator's line: a strip under the score bug, about 2 s, one at a time (a new one replaces the old, at most two a second). */
export function callOut(text, { tone = "", ms = 2100 } = {}) {
  if (!has() || !text) return false;
  const now = performance.now();
  if (now - lastCall < 500) return false;
  lastCall = now;
  css();
  if (!strip) (strip = el("bc-call")), strip.setAttribute("aria-hidden", "true"), document.body.append(strip);
  strip.textContent = text;
  strip.className = `bc-call on${tone ? ` ${tone}` : ""}`;
  clearTimeout(stripT);
  stripT = setTimeout(() => strip?.classList.remove("on"), ms);
  return true;
}

let badge = null;
/** The "REPLAY" tag while the page plays one back (and how to skip it). */
export function replayBadge(on) {
  if (!has()) return;
  css();
  if (!badge) {
    const coarse = globalThis.matchMedia?.("(pointer: coarse)").matches;
    badge = el("bc-replay", span("bc-replay-dot", ""), span("", "Replay"), span("bc-replay-hint", coarse ? "tap to skip" : "any key skips"));
    badge.setAttribute("role", "status");
    document.body.append(badge);
  }
  badge.classList.toggle("on", Boolean(on));
}

const HOW_KEY = "send.how.";
/** Whether a game's controls card was already seen in this browser. */
export const sawHow = (id) => {
  try {
    return localStorage.getItem(HOW_KEY + id) === "1";
  } catch {
    return true; // (no storage: never nag)
  }
};
let howUp = null; // the controls card on screen: { id, off, card }
/** The controls card off the screen without counting as read (the match ended under it): it shows again next time. */
export function endHow() {
  howUp?.off();
  howUp?.card.remove();
  howUp = null;
}
/** What VR calls each key: (key's label) => the controller's button, or null (vr/session.js sets it while you're in VR). */
export const HANDS = { words: null };
/**
 * A game's controls card, the first time it is played in this browser: `rows` [[key, what it does]], `note` a line
 * under them. Got it (or any key) closes it for good; the game underneath keeps running and keeps its keys. Returns
 * the card's `{ close }`, or null when it was seen before or is up already. `ok` names its button, and `done` runs once
 * it's been read (a game that would rather start then).
 */
export function firstTime(id, { title = "How to play", rows = [], note = "", ok: okText = "Got it", done = null, named = false } = {}) {
  // (in VR the same card names your controllers' buttons, once of its own; a key they don't have is left out. `named`: it does already)
  if (HANDS.words) (id = `vr.${id}`), (rows = named ? rows : rows.map(([k, what]) => [HANDS.words(k) ?? "", what]).filter(([k]) => k));
  if (!has() || sawHow(id) || !rows.length || howUp?.id === id) return null;
  css();
  endHow();
  const ok = el("button.bc-how-ok", okText);
  ok.type = "button";
  const card = el("bc-how", span("bc-how-title", title), el("bc-how-rows", ...rows.map(([k, what]) => el("bc-how-row", span("bc-how-key", k), span("bc-how-what", what)))), note ? span("bc-how-note", note) : "", ok);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", title);
  const mine = { id, card, off: () => {} };
  const close = () => {
    try {
      localStorage.setItem(HOW_KEY + id, "1");
    } catch {}
    if (howUp !== mine) return;
    endHow();
    done?.();
  };
  ok.onclick = close;
  document.body.append(card);
  howUp = mine;
  // (a press of a game key closes it too, after a moment to read: the game hears the same key)
  mine.off = onAny((e) => (e.type === "keydown" || !card.contains(e.target)) && close(), 1200);
  return { close, el: card };
}
