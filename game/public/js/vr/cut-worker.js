// A big mesh's lots, worked out beside the page (thin.js starts it, as a module worker). In: { id, g: the mesh's numbers
// (cut.js), only: just which of its points are the same, asIs, flat }; out: { id, got } (null: it couldn't be done).
import { cutIn, packed, sameIn } from "./cut.js";

const whole = (steps) => {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
};
self.onmessage = ({ data: { id, g, only, asIs, flat } }) => {
  let got = null;
  try {
    got = only ? { index: packed(whole(sameIn(g)), g.count) } : whole(cutIn(g, asIs, flat));
  } catch {} // (the thing is drawn whole then, as ever)
  self.postMessage({ id, got }, got ? [...new Set(Object.values(got).filter(ArrayBuffer.isView).map((a) => a.buffer))] : []);
};
