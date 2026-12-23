// The 2D Sendy: his idle loop (a 30-frame vertical sheet) with a 3D-rendered
// action clip (a horizontal strip: wave, cheer, point, wink, …) played over it
// on demand. Used by the dialogue box, the HUD and anywhere a live 3D canvas
// would be too heavy. The sheets come from the JustSendIt site's Sendy.
import { Loop, reducedMotion } from "./loop.js";

let meta = null;
const loaded = fetch("/img/sendy/sendy-acts.json")
  .then((r) => r.json())
  .then((m) => (meta = m))
  .catch(() => null);

export const SENDY_ACTS = ["grin", "wink", "wave", "bliss", "cheer", "sendit", "peek", "point", "vee", "twirl", "giggle", "hug"];

/** <div class="sendy2d"> of `size` px; .play(act) runs a clip, .el is the element. */
export function sendy2d(size = 96) {
  const el = document.createElement("div");
  el.className = "sendy2d";
  el.style.setProperty("--sz", `${size}px`);
  el.innerHTML = `<i class="sendy2d-idle"></i><i class="sendy2d-act"></i>`;
  const actEl = el.querySelector(".sendy2d-act");
  let off = null;
  const ctrl = {
    el,
    async play(id) {
      await loaded;
      const a = meta?.acts?.find((x) => x.id === id);
      if (!a) return;
      off?.();
      const k = a.k ?? 1;
      Object.assign(actEl.style, {
        backgroundImage: `url(/img/sendy/sendy-act-${id}.webp)`,
        backgroundSize: `${a.cells * 100}% 100%`,
        width: `${size * k}px`,
        height: `${size * k}px`,
        left: `${(size - size * k) / 2}px`,
        top: `${(size - size * k) / 2}px`,
      });
      const pos = (c) => (a.cells > 1 ? `${(c / (a.cells - 1)) * 100}% 0` : "0 0");
      el.classList.add("acting");
      if (reducedMotion()) {
        actEl.style.backgroundPosition = pos(a.peak ?? 0);
        setTimeout(() => el.classList.remove("acting"), 900);
        return;
      }
      let t = 0;
      await new Promise((resolve) => {
        off = Loop.on((dt) => {
          t += dt;
          const i = Math.floor(t * a.fps);
          if (i >= a.seq.length) {
            off();
            off = null;
            el.classList.remove("acting");
            resolve();
            return;
          }
          actEl.style.backgroundPosition = pos(a.seq[i]);
        });
      });
    },
  };
  return ctrl;
}
