// Aiming on a phone or a tablet (owner, 2026-12-22: "make aiming very easy on phone and iPad, add another joystick
// circle"): a second stick on the right, beside the fire button. Push it and the view turns, slowly near the middle
// for fine aim and fast at the rim (feel.js look() reads `vec`). The fire buttons (`fire`: one, or several) aim too:
// drag your thumb on one while it shoots and the view follows the drag, so you never let go of the trigger to correct.
// Dragging anywhere else on the screen still looks round, as before.
export function createAimStick({ layer, fire = [] }) {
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

  // a fire button's drag: look input as you'd drag the screen (pixels → the same turn)
  const drag = { dx: 0, dy: 0 }, on = new Map(); // (each finger on a fire button: where it was)
  const fDown = (e) => { on.set(e.pointerId, [e.clientX, e.clientY]); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} };
  const fMove = (e) => {
    const p = on.get(e.pointerId);
    if (!p) return;
    drag.dx += e.clientX - p[0];
    drag.dy += e.clientY - p[1];
    on.set(e.pointerId, [e.clientX, e.clientY]);
  };
  const fUp = (e) => on.delete(e.pointerId);
  const EV = [["pointerdown", fDown], ["pointermove", fMove], ["pointerup", fUp], ["pointercancel", fUp]], btns = [fire].flat();
  for (const b of btns) for (const [ev, f] of EV) b.addEventListener(ev, f);
  return {
    vec,
    /** The fire button's drag since last asked (look units), then zero. */
    takeDrag() { const d = { dx: drag.dx * 1.1, dy: drag.dy * 1.1 }; drag.dx = drag.dy = 0; return d; },
    show(up) { if (zone.hidden === up) (zone.hidden = !up), !up && id != null && end({ pointerId: id }); },
    dispose() {
      zone.remove();
      for (const b of btns) for (const [ev, f] of EV) b.removeEventListener(ev, f);
    },
  };
}
