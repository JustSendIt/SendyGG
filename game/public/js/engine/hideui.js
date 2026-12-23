// Hide the buttons on the screen and bring them back, on every page and every device: the 🙈 (the world's dock, the
// Menu, golf's tools, a page's ☰) or U hides them; the 👁 left in the top-left corner, or U again, brings them back.
// Only the chrome goes (html.ui-off: each page's stylesheet says what that is): the world, the controls you play with
// and anything you opened stay. Plain DOM and its own few styles, so the pages outside the Universe's app load it too.
let off = false, eye = null;

export function setUiHidden(v) {
  if (Boolean(v) === off) return;
  off = Boolean(v);
  install();
  document.documentElement.classList.toggle("ui-off", off);
  eye.hidden = !off;
  // the 3D view takes the room the bars leave (or gives it back) once the page has laid out without them
  setTimeout(() => dispatchEvent(new Event("resize")), 80);
}
export const toggleUi = () => setUiHidden(!off);

function install() {
  if (eye) return;
  const style = document.createElement("style");
  style.textContent = `.ui-eye { position: fixed; z-index: 95; left: max(10px, env(safe-area-inset-left)); top: max(10px, env(safe-area-inset-top)); width: 44px; height: 44px; padding: 0; border-radius: 50%; border: 2px solid rgba(198, 240, 0, 0.55); background: rgba(8, 10, 6, 0.55); color: #fff; font-size: max(var(--text-floor, 14px), 1.25rem); line-height: 1; display: grid; place-items: center; cursor: pointer; opacity: 0.75; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.ui-eye:hover, .ui-eye:focus-visible { opacity: 1; outline: 3px solid #00e5ff; outline-offset: 2px; }
.ui-eye[hidden], html.on-title .ui-eye { display: none; }`;
  document.head.append(style);
  eye = document.createElement("button");
  eye.type = "button";
  eye.className = "ui-eye";
  eye.hidden = true;
  eye.textContent = "👁";
  eye.title = "Show the buttons (U)";
  eye.dataset.tip = "Show the buttons again (U)";
  eye.setAttribute("aria-label", "Show the buttons on the screen (U)");
  eye.addEventListener("click", () => setUiHidden(false));
  document.body.append(eye);
}

const typing = (t) => t instanceof Element && Boolean(t.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])"));
addEventListener("keydown", (e) => {
  if (e.code !== "KeyU" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
  toggleUi();
});
