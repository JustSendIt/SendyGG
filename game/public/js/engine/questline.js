// Each world's own main quest loop on the HUD (the owner, 2026-12-06: "keep the main quest loop only for the playground
// mode and each world to have their own main quest loops that take priority for the world that the user is in. So the
// whole chapter system keep just for the playground mode and have the individual world quest loops replace that
// depending on what world they are in"). The chapters (story.js) are the Playground's; any other world registers its
// own loop here and the HUD's quest row shows it, its Go (and Q, a pad's Y) taking you to its next step. Nobody's
// chapter progress is touched: it's all still there, and advancing, back in the Playground.
//
//   setLoop({ id, world, title, objective() → { n, total, step: { title, text }, done } | null, go(), first?, kicker? })   a page's loop
//                         (first: ahead of the day's check-in on the strip; kicker: its small words, else the world's and the loop's names)
//   clearLoop(id?)        it's gone (a land closing)
//   loopObjective()       what the HUD shows, or null (no loop here)
//   goLoop()              its Go
//   storyHere()           the chapters are this page's loop (the Playground, or a place's page over it)
//   onLoop(fn)            fn() whenever the loop or its progress changes (hud.js redraws)
//
//   createLoop(spec)      a loop from a list of steps (a world with no quest system of its own): its progress in the
//                         save (P.loops[id]: done step ids, the keys a counted step has had), marked by the world's
//                         own events (mark(stepId, key?)), its steps in order, the first not done the one shown
import { P, save } from "../state.js";
import { worldWordNow } from "../nav.js";

let loop = null;
const subs = new Set();
const changed = () => {
  for (const fn of subs) {
    try {
      fn();
    } catch (e) {
      console.warn("questline", e);
    }
  }
};

/** This page's world loop (a world registers it as it comes up); null: the chapters (the Playground) or nothing. */
export function setLoop(l) {
  loop = l ?? null;
  changed();
}
export function clearLoop(id = null) {
  if (!loop || (id && loop.id !== id)) return;
  loop = null;
  changed();
}
export const currentLoop = () => loop;
export const onLoop = (fn) => (subs.add(fn), () => subs.delete(fn));
export const loopChanged = changed;

/** What the HUD's quest row shows here: { world, title, n, total, step: { title, text }, done } or null. */
export function loopObjective() {
  if (!loop) return null;
  try {
    const o = loop.objective();
    return o ? { world: loop.world, title: loop.title, kicker: loop.kicker, ...o } : null;
  } catch (e) {
    console.warn("questline", e);
    return null;
  }
}
export function goLoop() {
  loop?.go?.();
}

/** The chapters are this page's quest loop: the Playground (/playground), or a page over it (a place, the map) in a tab
 *  that plays the Playground; and never where a world has its own loop. */
export const storyHere = () => !loop && (location.pathname === "/playground" || worldWordNow() === "playground");

/**
 * A loop from a list of steps, its progress in the save. spec: { id, world, title, steps: [{ id, title, text, count?,
 * keys? }], go(step) } (count: done once that many different keys are marked; keys: the ones there are, for "n of
 * total" and the next one's way). Returns the loop (setLoop it) with mark(stepId, key?), done(stepId), next(), reset().
 */
export function createLoop(spec) {
  const rec = () => ((P.loops ??= {}), (P.loops[spec.id] ??= { done: {}, keys: {} }));
  const isDone = (s) => Boolean(rec().done[s.id]);
  const next = () => spec.steps.find((s) => !isDone(s)) ?? null;
  const L = {
    id: spec.id,
    world: spec.world,
    title: spec.title,
    steps: spec.steps,
    objective() {
      const s = next(), n = spec.steps.filter(isDone).length;
      if (!s) return { n, total: spec.steps.length, step: { title: spec.finale?.title ?? "The loop is complete", text: spec.finale?.text ?? "" }, done: true };
      const got = s.count ? (rec().keys[s.id] ?? []).length : 0;
      return { n, total: spec.steps.length, step: { id: s.id, title: s.count ? `${s.title} (${Math.min(got, s.count)}/${s.count})` : s.title, text: s.text }, done: false };
    },
    go() {
      const s = next();
      if (s) spec.go?.(s, L);
    },
    /** A step happened (key: which one of a counted step's). True when that newly finished the step. */
    mark(stepId, key = null) {
      const s = spec.steps.find((x) => x.id === stepId);
      if (!s || isDone(s)) return false;
      const r = rec();
      if (s.count) {
        const ks = (r.keys[s.id] ??= []);
        if (key == null || ks.includes(key)) return false;
        ks.push(key);
        if (ks.length < s.count) return save(), changed(), false;
      }
      r.done[s.id] = Date.now();
      save();
      changed();
      spec.onStep?.(s, L);
      return true;
    },
    done: (stepId) => Boolean(rec().done[stepId]),
    keys: (stepId) => [...(rec().keys[stepId] ?? [])],
    next,
    reset() {
      if (P.loops) delete P.loops[spec.id];
      save();
      changed();
    },
  };
  return L;
}
