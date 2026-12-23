// Aiming on a phone or a tablet (owner, 2026-12-22: "make aiming very easy on phone and iPad, add another joystick
// circle"): a second stick on the right, beside the fire button. Push it and the view turns, slowly near the middle
// for fine aim and fast at the rim (feel.js look() reads `vec`). The fire button aims too: drag your thumb on it
// while it shoots and the view follows the drag, so you never let go of the trigger to correct. Dragging anywhere
// else on the screen still looks round, as before.
export function createAimStick({ layer, fire = null }) {
  const zone = document.createElement("div");
  zone.className = "ry-aimstick";
  zone.setAttribute("aria-label", "Aim: drag to turn the view");
  zone.dataset.tip = "Aim: push to turn the view (slow near the middle, fast at the edge)";
  zone.innerHTML = "<i></i>";
  zone.hidden = true;
  layer.append(zone);
  const knob = zone.querySelector("i");
  const vec = { x: 0, y: 0 };
  let id = null, cx = 0, cy = 0, R = 46;
  const set = (x, y) => {
    let dx = x - cx, dy = y - cy;
    const L = Math.hypot(dx, dy);
    if (L > R) (dx *= R / L), (dy *= R / L);
    vec.x = dx / R;
    vec.y = dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  zone.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    id = e.pointerId;
    const r = zone.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    R = r.width * 0.36;
    try { zone.setPointerCapture(id); } catch {}
    zone.classList.add("on");
    set(e.clientX, e.clientY);
  });
  zone.addEventListener("pointermove", (e) => { if (e.pointerId === id) (e.preventDefault(), set(e.clientX, e.clientY)); });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    vec.x = vec.y = 0;
    knob.style.transform = "";
    zone.classList.remove("on");
  };
  zone.addEventListener("pointerup", end);
  zone.addEventListener("pointercancel", end);

  // the fire button's drag: look input as you'd drag the screen (pixels → the same turn)
  const drag = { dx: 0, dy: 0 };
  let fid = null, fx = 0, fy = 0;
  const fDown = (e) => { fid = e.pointerId; fx = e.clientX; fy = e.clientY; try { fire.setPointerCapture(fid); } catch {} };
  const fMove = (e) => { if (e.pointerId !== fid) return; drag.dx += e.clientX - fx; drag.dy += e.clientY - fy; fx = e.clientX; fy = e.clientY; };
  const fUp = (e) => { if (e.pointerId === fid) fid = null; };
  if (fire) {
    fire.addEventListener("pointerdown", fDown);
    fire.addEventListener("pointermove", fMove);
    fire.addEventListener("pointerup", fUp);
    fire.addEventListener("pointercancel", fUp);
  }
  return {
    vec,
    /** The fire button's drag since last asked (look units), then zero. */
    takeDrag() { const d = { dx: drag.dx * 1.1, dy: drag.dy * 1.1 }; drag.dx = drag.dy = 0; return d; },
    show(on) { zone.hidden = !on; if (!on && id != null) end({ pointerId: id }); },
    dispose() {
      zone.remove();
      if (fire) for (const [ev, f] of [["pointerdown", fDown], ["pointermove", fMove], ["pointerup", fUp], ["pointercancel", fUp]]) fire.removeEventListener(ev, f);
    },
  };
}
