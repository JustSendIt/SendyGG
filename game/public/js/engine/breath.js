// What takes long to build is built in small steps, with a picture between one and the next. A race circuit with its
// seventeen cars, Christmas on every island, a mountain's forest: each was one piece of work of half a second and more (on a
// phone four times that), and the picture stood still for all of it.
//
//   for (const x of many) build(x), await breath();     goes right on while this step is still short, else after the next picture
//
// Under the loading screen getting there is what counts: a step is longer, and between two of them there's only a turn for
// whatever else the page has to do (its bar moves on; the browser draws when it wants to). Its preview takes half a dozen such
// turns to start: the steps are short for as long as that takes. With the page
// in the background, or nobody looking into the headset, there's no waiting at all.
import { SEE } from "../vr/see.js";

/** How long a step may be, ms: under the loading screen, under it while its clip is starting, or with the launch pad on top, in a headset's waiting room, in a headset, on a screen. */
export const STEP = { loading: 32, clip: 8, held: 24, room: 14, headset: 4, screen: 8 };

const now = () => performance.now(), line = [];
const port = typeof MessageChannel === "function" && typeof requestAnimationFrame === "function" ? new MessageChannel() : null; // (none in a test)
let from = -1e9, asked = false, ran = 0, spent = 0; // (when this step began; whether the next is asked for; when a builder went on, 0: none does; what they took)

const under = () => !SEE.on && Boolean(globalThis.SendyLoading?.isOpen) && !globalThis.SendyLoading.held;
const most = () => (SEE.on ? (SEE.room ? STEP.room : STEP.headset) : globalThis.SendyLoading?.isOpen ? (globalThis.SendyLoading.held ? STEP.held : globalThis.SendyLoading.starting ? STEP.clip : STEP.loading) : STEP.screen);
/** Is this step over? (In a headset's waiting room it lasts till shortly before a picture's due, vr/session.js: cut shorter, the headset and the builder would only wait for one another.) */
const full = () => (SEE.on && SEE.room && SEE.till ? now() >= SEE.till : now() - from >= most());
/** The next step, once a picture has been drawn (or 100 ms on: a page that draws none). */
function ask() {
  if (asked) return;
  asked = true;
  if (under()) return port.port2.postMessage(0);
  let once = false;
  const go = () => once || ((once = true), port.port2.postMessage(0));
  requestAnimationFrame(go), setTimeout(go, 100);
}
if (port) {
  // (after the picture, not before it. Whoever waits goes on one after the other, as long as this step lasts)
  port.port1.onmessage = (e) => {
    if (ran) (spent += Math.min(now() - ran, most())), (ran = 0); // (it's done, or waits for something else)
    if (e.data === 0) (asked = false), (from = now());
    if (!line.length) return;
    if (e.data === 1 && full()) return ask();
    ran = now();
    line.shift()(), port.port2.postMessage(1);
  };
  port.port1.unref?.(); // (a test ends when it's done)
}

/** Awaited in between: nothing to wait for while this step is short. */
export function breath() {
  if (!port || !full()) return;
  if (ran) (spent += now() - ran), (ran = 0);
  if (SEE.on && SEE.room && SEE.rest) return SEE.rest().then(() => void (from = now()));
  if (document.hidden && !SEE.on) return;
  return new Promise((ok) => (line.push(ok), ask()));
}
/**
 * A builder that's a generator, run in short steps: it yields wherever a picture may come in between (or yields a promise:
 * what it has to wait for). → what it returns. go(): false when nobody wants it any more (it stops there: → undefined)
 */
export async function inSteps(steps, go = () => true) {
  let r = steps.next();
  for (; !r.done; r = steps.next()) {
    await (typeof r.value?.then === "function" ? r.value : breath()); // (a step may also say how far it is)
    if (!go()) return void steps.return();
  }
  return r.value;
}
/** The very same, all at once. */
export function atOnce(steps) {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}
/** Steps that build onto `root`: given up halfway, it's taken away again. */
export function* onto(root, steps) {
  let w = null;
  try {
    return (w = yield* steps);
  } finally {
    if (!w) root.removeFromParent();
  }
}
/** A place built in short steps, its photos in (its own `ready`) or 2.5 s on. → null when nobody wants it any more. */
export async function raise(steps, go = () => true) {
  const w = await inSteps(steps, go);
  if (w) await Promise.race([w.ready, new Promise((ok) => setTimeout(ok, 2500))]).catch(() => {});
  if (w && go()) return w;
  w?.dispose();
  return null;
}
/**
 * Awaited before what nobody can see from where they start is built: till the loading screen is gone (30 s at most), so it goes
 * sooner. No wait with the launch pad over it, or in a headset.
 */
export async function curtain() {
  for (const till = now() + 30_000; globalThis.SendyLoading?.isOpen && !globalThis.SendyLoading.held && !SEE.on && now() < till; ) await new Promise((ok) => setTimeout(ok, 50));
}
/** The ms spent on building since this was last asked: a picture that comes late for that says nothing about the graphics (meta/perf.js). */
export function building() {
  const ms = spent;
  spent = 0;
  return ms;
}
