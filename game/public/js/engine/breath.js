// What takes long to build is built in small steps, with a picture between one and the next. A race circuit with its
// seventeen cars, Christmas on every island, a mountain's forest: each was one piece of work of half a second and more (on a
// phone four times that), and the picture stood still for all of it.
//
//   for (const x of many) build(x), await breath();     goes right on while this step is still short, else after the next picture
//
// Under the loading screen, and in the room a headset waits in, a step may be longer: getting there is what counts. With the
// page in the background, or nobody looking into the headset, there's no waiting at all.
import { SEE } from "../vr/see.js";

/** How long a step may be, ms: under the loading screen, under it with the launch pad on top, in a headset's waiting room, in a headset, on a screen. */
export const STEP = { loading: 80, held: 24, room: 30, headset: 4, screen: 8 };

const now = () => performance.now(), line = [];
const port = typeof MessageChannel === "function" && typeof requestAnimationFrame === "function" ? new MessageChannel() : null; // (none in a test)
let from = -1e9, asked = false, ran = 0, spent = 0; // (when this step began; whether the next is asked for; when a builder went on, 0: none does; what they took)

const most = () => (SEE.on ? (SEE.room ? STEP.room : STEP.headset) : globalThis.SendyLoading?.isOpen ? (globalThis.SendyLoading.held ? STEP.held : STEP.loading) : STEP.screen);
/** The next step, once a picture has been drawn (or 100 ms on: a page that draws none). */
function ask() {
  if (asked) return;
  asked = true;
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
    if (e.data === 1 && now() - from >= most()) return ask();
    ran = now();
    line.shift()(), port.port2.postMessage(1);
  };
  port.port1.unref?.(); // (a test ends when it's done)
}

/** Awaited in between: nothing to wait for while this step is short. */
export function breath() {
  if (!port || now() - from < most()) return;
  if (ran) (spent += now() - ran), (ran = 0);
  if (SEE.on && SEE.room && SEE.rest) return SEE.rest().then(() => void (from = now()));
  if (document.hidden && !SEE.on) return;
  return new Promise((ok) => (line.push(ok), ask()));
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
