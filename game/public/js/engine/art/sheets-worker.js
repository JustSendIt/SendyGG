// Draws the map's pictures (as SVG text) off the page's own thread. A message { id, what: "far" | "near" | "towns", data,
// now, time, phase, states, n, of } gets { id, svg } back. Without module workers sheets.js calls draw() itself.
import { planOf } from "./universe.js";
import { drawFar, drawNear } from "./terrain.js";
import { drawTowns } from "./towns.js";

let plan = null;
export function draw({ what, data, now, time, phase, states, n, of }) {
  if (data) plan = planOf(data, now);
  return what === "far" ? drawFar(plan, time) : what === "near" ? drawNear(plan, time) : drawTowns(plan, states, phase, n, of);
}
if (typeof document === "undefined" && typeof postMessage === "function")
  onmessage = ({ data: job }) => {
    try {
      postMessage({ id: job.id, svg: draw(job) });
    } catch (e) {
      postMessage({ id: job.id, error: String(e?.message ?? e) });
    }
  };
