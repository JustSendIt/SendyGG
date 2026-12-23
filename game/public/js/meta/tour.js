// The Grand Tour: Sendy Universe's second chapter, after The Ascension (meta/loops.js). Every building a player can
// use, one stop at a time (meta/tour-stops.js): Go ▶ (the HUD's quest row, Q, a pad's Y) puts a beacon and a path
// arrow on the next stop's door with an offer to warp, Sendy says hello as you walk in, and the thing to do there is
// spotlit with what to press (engine/story.js go: the same Go ▶ the chapters use). A stop's action is done when its
// real call happens (the Codex: campaign.js / game.js master), or for a building with nothing to send, when you open
// it at its counter (world.js "enterPlace"). Each stop finished pays STOP_XP; the last, a title and shards, as a
// chapter does. The progress map (every district, its stops done and to do, a Go on each: start anywhere) is the
// Journal's loop section (engine/hud.js) and the Menu's "tour" entry.
//
// Progress is the save's: P.loops.tour = { done: { place: t }, keys: { place: [action ids] }, focus, started,
// greeted: { place: 1 }, finale }.
//   tour             the loop (engine/questline.js shape: objective, go, done, keys, steps, section)
//   startTour(place?)  the HUD shows the tour (from that stop: the map's Go)
//   tourWanted()     whether the tour is the Universe's loop now (The Ascension done, or the tour started)
//   openTourMap()    the progress map in a panel
import { loopChanged, setLoop } from "../engine/questline.js";
import { campaign } from "../campaign.js";
import { P, gainXP, save, mastered, stepDone } from "../state.js";
import { go as storyGo, say } from "../engine/story.js";
import { fnId } from "../game.js";
import { confetti, h, toast } from "../ui.js";
import { celebrate } from "../engine/celebrate.js";
import { LOCATIONS } from "../engine/locations.js";
import { bus } from "./bus.js";
import { Menu, panel } from "./menu.js";
import { FINALE, STOP_XP, STOPS, TOUR_DISTRICTS, TOUR_ID } from "./tour-stops.js";
import { DISTRICTS } from "./worlds.js";

const DISTRICT = Object.fromEntries(DISTRICTS.map((d) => [d.id, d]));
const nameOf = (place) => LOCATIONS[place]?.name ?? place;

const rec = () => ((P.loops ??= {}), (P.loops[TOUR_ID] ??= { done: {}, keys: {}, greeted: {} }));
const isDone = (s) => Boolean(rec().done[s.place]);
const byPlace = new Map(STOPS.map((s) => [s.place, s]));

// the campaign's steps, by id (built when first asked: modules add their own steps as they load)
let steps = null;
const stepById = (id) => {
  if (!steps?.has(id)) steps = new Map(campaign().map((s) => [s.id, s]));
  return steps.get(id) ?? null;
};
/** Whether an action's real call has happened (the open-at-the-counter kind only by its event). */
function judged(a) {
  if (a.open) return false;
  if (a.step) return Boolean(stepById(a.step)?.done?.());
  return a.fns.some((f) => mastered(fnId(...f.split("."))));
}
const actionDone = (s, a) => (rec().keys[s.place] ?? []).includes(a.id);
const nextAction = (s) => s.actions.find((a) => !actionDone(s, a)) ?? null;

/** The stop on now: the one you chose on the map until it's done, else the next not done after it (then from the top). */
function current() {
  const r = rec(), from = Math.max(0, STOPS.findIndex((s) => s.place === r.focus));
  for (let k = 0; k < STOPS.length; k++) {
    const s = STOPS[(from + k) % STOPS.length];
    if (!isDone(s)) return s;
  }
  return null;
}
const doneCount = () => STOPS.filter(isDone).length;

/** The story step that walks you there and spotlights what to press. */
function storyStep(s, a) {
  if (a.step) {
    const st = stepById(a.step);
    return { ...(st ?? { id: a.step }), title: a.prompt ?? st?.title, loc: s.place };
  }
  return { id: `tour-${s.place}-${a.id}`, title: a.prompt, text: a.text, pairs: (a.fns ?? []).map((f) => f.split(".")), loc: s.place };
}

/** An action happened: its key, and the stop when that was its last (STOP_XP), and the tour when that was the last. */
function mark(s, a, { quiet = false } = {}) {
  const r = rec(), ks = (r.keys[s.place] ??= []);
  if (ks.includes(a.id)) return false;
  ks.push(a.id);
  let finished = false;
  if (s.actions.every((x) => ks.includes(x.id)) && !r.done[s.place]) {
    r.done[s.place] = Date.now();
    finished = true;
    if (!quiet) gainXP(STOP_XP), stepDone("tourStop", s.place); // (a quiet pass pays its stops in one go, on the page only: judge)
    if (!quiet) {
      const nx = current();
      toast(`🚩 ${nameOf(s.place)}: done! +${STOP_XP} XP${nx ? ` · Next stop: ${nameOf(nx.place)} (Go ▶)` : ""}`, { kind: "gold", ms: 4200 });
      if (nx) celebrate({ kind: "done", title: "Stop done!", sub: nameOf(s.place) }); // (the last stop's is the finale's cut scene)
    }
  } else if (!quiet) {
    const n = nextAction(s);
    if (n) toast(`🚩 ${nameOf(s.place)}: ✓ ${a.prompt ?? "done"} · next here: ${n.prompt}`, { ms: 3600 });
  }
  if (finished && !current() && !r.finale) finale(quiet);
  save();
  loopChanged();
  return finished;
}
function finale(quiet = false) {
  const r = rec();
  r.finale = Date.now();
  const st = (P.story ??= { intros: {}, chapters: {}, titles: [], title: null });
  st.titles ??= [];
  if (!st.titles.includes(FINALE.title)) st.titles.push(FINALE.title);
  st.title = FINALE.title;
  P.shards += FINALE.shards;
  gainXP(FINALE.xp);
  if (!quiet) stepDone("tour"); // (a tour finished before the server counted steps is the page's alone)
  confetti(innerWidth / 2, innerHeight / 3, { count: 90 });
  toast(`🏅 The Grand Tour is complete! New title: ${FINALE.title} · +${FINALE.xp} XP · +${FINALE.shards} 💎`, { kind: "gold", ms: 6000 });
  celebrate({ kind: "perfect", tier: "big", title: "Grand Tour complete!", sub: `New title: ${FINALE.title}`, emoji: "🏅" });
  say({ text: FINALE.line }).catch(() => {});
}

/** Checks every action's real call (cheap: the Codex's own record). The first pass is quiet: one line for what was done before. */
let judgedOnce = false;
function judge() {
  let n = 0;
  for (const s of STOPS) {
    if (isDone(s)) continue;
    for (const a of s.actions) {
      let did = false;
      try {
        did = !actionDone(s, a) && judged(a);
      } catch {}
      if (did && mark(s, a, { quiet: !judgedOnce })) n++;
    }
  }
  if (!judgedOnce && n) gainXP(n * STOP_XP);
  if (!judgedOnce && n && tourWanted()) toast(`🚩 The Grand Tour: ${n} stop${n === 1 ? "" : "s"} you'd already done ticked off (+${n * STOP_XP} XP)`, { ms: 4200 });
  judgedOnce = true;
}

// --- the loop (engine/questline.js shape) ------------------------------------------------------------------------
export const tour = {
  id: TOUR_ID,
  world: "The Grand Tour",
  get title() {
    const s = current();
    return s ? `Stop ${STOPS.indexOf(s) + 1}/${STOPS.length}: ${nameOf(s.place)}` : "complete";
  },
  steps: STOPS.map((s) => ({
    id: s.place,
    get title() {
      return nameOf(s.place);
    },
    get text() {
      return s.actions.map((a) => a.prompt).join(" · ");
    },
  })),
  objective() {
    const s = current(), n = doneCount();
    if (!s) return { n, total: STOPS.length, step: { title: `${FINALE.title}: every building visited`, text: "Daily quests, the Season Pass and every building are yours" }, done: true };
    const a = nextAction(s), got = (rec().keys[s.place] ?? []).length;
    return { n, total: STOPS.length, step: { id: s.place, title: a?.prompt ?? nameOf(s.place), text: `${nameOf(s.place)}${s.actions.length > 1 ? ` (${got}/${s.actions.length})` : ""}: ${a?.text ?? stepById(a?.step)?.text ?? ""}` }, done: false };
  },
  go() {
    const s = current();
    const a = s && nextAction(s);
    if (a) storyGo(storyStep(s, a));
  },
  done: (place) => Boolean(rec().done[place]),
  keys: (place) => [...(rec().keys[place] ?? [])],
  /** The Journal's section for it (engine/hud.js): the progress map. */
  section: ({ close } = {}) => mapBody(close),
  reset() {
    if (P.loops) delete P.loops[TOUR_ID];
    save();
    loopChanged();
  },
};

let ascended = () => false;
/** loops.js: whether The Ascension is finished (the tour follows it). */
export const setAscended = (fn) => (ascended = fn);
/** Whether the Universe's loop is the tour now: The Ascension finished, or the tour started from its map. */
export const tourWanted = () => Boolean(rec().started || ascended());
export const tourComplete = () => !current();

/** The HUD shows the tour, from `place` on when given (the map's Go: start anywhere). */
export function startTour(place = null) {
  const r = rec();
  r.started ??= Date.now();
  if (place && byPlace.has(place)) r.focus = place;
  save();
  setLoop(tour);
}

// --- the progress map --------------------------------------------------------------------------------------------
function mapBody(close = () => {}) {
  const n = doneCount(), cur = current();
  const goTo = (place) => () => {
    close?.();
    startTour(place);
    tour.go();
  };
  const head = h(
    "div.tour-head",
    h("p.lead", n === STOPS.length ? `🏅 All ${STOPS.length} stops done: you're a ${FINALE.title}!` : `${n} of ${STOPS.length} stops done. Each stop: walk in, do the one thing Sendy shows you, +${STOP_XP} XP. All of them: the ${FINALE.title} title.`),
    h("div.tour-bar", { role: "progressbar", "aria-valuemin": 0, "aria-valuemax": STOPS.length, "aria-valuenow": n }, h("i", { style: { width: `${Math.round((100 * n) / STOPS.length)}%` } })),
    cur ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Beacon and path to the next stop, and Sendy shows you what to press", onclick: goTo(cur.place) }, `Go ▶ ${nameOf(cur.place)}`) : null,
  );
  const groups = TOUR_DISTRICTS.map((d) => {
    const list = STOPS.filter((s) => s.district === d);
    if (!list.length) return null;
    const got = list.filter(isDone).length;
    return h(
      "details.tour-district",
      { open: list.includes(cur) || null },
      h("summary", h("b", DISTRICT[d]?.name ?? d), h("span.dim", ` ${got}/${list.length}${DISTRICT[d]?.does ? ` · ${DISTRICT[d].does}` : ""}`), got === list.length ? " ✅" : null),
      h(
        "ol.stack.chapter-steps",
        list.map((s) => {
          const done = isDone(s), on = s === cur, a = nextAction(s);
          return h(
            `li.chapter-step${done ? ".done" : ""}`,
            h("span", done ? "✅" : on ? "▶" : "⬜"),
            h("div", h("b", nameOf(s.place)), h("div.dim", done ? "Done" : `${a?.prompt ?? ""}${s.actions.length > 1 ? ` (${(rec().keys[s.place] ?? []).length}/${s.actions.length})` : ""}`)),
            done ? null : h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Take me to ${nameOf(s.place)}`, "aria-label": `Go to ${nameOf(s.place)}`, onclick: goTo(s.place) }, "Go"),
          );
        }),
      ),
    );
  });
  return h("div.tour-map", head, ...groups);
}
export function openTourMap() {
  const p = panel({ id: "tour", title: "🚩 The Grand Tour", body: [] });
  p.body.append(mapBody(() => p.close(true)));
}

// --- wiring --------------------------------------------------------------------------------------------------------
let wired = false;
/** loops.js: the tour's judging and events (once), whichever loop the HUD shows. */
export function wireTour() {
  if (wired) return;
  wired = true;
  setTimeout(judge, 1500);
  setInterval(judge, 1500)?.unref?.(); // (unref: never keeps a test's Node alive)
  bus.on("enterPlace", ({ id }) => {
    const s = byPlace.get(id);
    if (!s) return;
    for (const a of s.actions) if (a.open) mark(s, a);
    // Sendy's hello, once, at the stop you're on; then what to press here
    const r = rec();
    if (s !== current() || r.greeted[s.place] || !tourWanted()) return;
    r.greeted[s.place] = 1;
    save();
    const a = nextAction(s);
    say({ text: s.line })
      .then(() => a && !a.open && current() === s && storyGo(storyStep(s, a)))
      .catch(() => {});
  });
  Menu.register("tour", { open: openTourMap, label: "The Grand Tour", sub: "Every building, one stop at a time" });
}
