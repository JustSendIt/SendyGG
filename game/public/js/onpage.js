// The page in a frame. The browser lays the whole page out anew after anything on it is written, as soon as someone asks
// how big or where something is; and a search goes through all of it. Neither may happen in every frame for nothing: that
// cost more than moving everyone. So whoever runs in a frame (a game's HUD, the controls, the headset) writes and asks here:
//
//   put(el, text) hide(el, yes) flag(el, "on", yes) mark(el, "low", "1")   written only if it isn't so already
//   onPage(".modal, .dlg.open")                       whether anything fits the selector; firstOf(…): the first that does
//   sizeOf(el) win()                                  how big an element, or the window, is: { w, h }, px
//
// An answer is kept until elements, classes or the attributes in SEEN have changed: a rule about anything else (a value
// typed, a style) has to ask the page itself. How big a world's view is: eng.w and eng.h (meta/engine.js).

export const put = (el, text) => el.textContent !== text && void (el.textContent = text);
export const hide = (el, yes) => el.hidden !== yes && void (el.hidden = yes);
export const flag = (el, name, yes) => el.classList.contains(name) !== yes && void el.classList.toggle(name, yes);
export const mark = (el, name, says) => el.dataset[name] !== says && void (el.dataset[name] = says);

export const SEEN = ["class", "hidden", "open"];
const kept = new Map(), isEl = (n) => n.nodeType === 1;
let watch = null;
/** Whether a change can change an answer: an element more or less, or an attribute that isn't what it was. (Words alone never do.) */
const tells = (m) => (m.type === "attributes" ? m.target.getAttribute(m.attributeName) !== m.oldValue : [...m.addedNodes].some(isEl) || [...m.removedNodes].some(isEl));
const news = (list) => list.length && list.some(tells) && kept.clear();
/** Whether answers can be kept. (Changes made in this very moment count too: they're asked for, not waited for.) */
function keeps() {
  if (!watch) {
    if (!globalThis.MutationObserver) return false;
    watch = new MutationObserver(news);
    watch.observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: SEEN });
  }
  news(watch.takeRecords());
  return true;
}
export function firstOf(sel) {
  if (!keeps()) return document.querySelector(sel);
  let el = kept.get(sel);
  if (el === undefined) kept.set(sel, (el = document.querySelector(sel)));
  return el;
}
export const onPage = (sel) => firstOf(sel) !== null;

// (measured once; from then on the browser tells when it has changed, right after it laid the page out anyway)
const sizes = new WeakMap(), measure = (s, el) => ((s.w = el.clientWidth), (s.h = el.clientHeight), s);
let ruler = null;
export function sizeOf(el) {
  const known = sizes.get(el);
  if (known) return known;
  const s = measure({}, el);
  if (globalThis.ResizeObserver) (ruler ??= new ResizeObserver((list) => list.forEach((e) => sizes.has(e.target) && measure(sizes.get(e.target), e.target)))), sizes.set(el, s), ruler.observe(el);
  return s;
}
// (a phone's or a headset's browser lays the page out even for innerHeight)
let pane = null;
export function win() {
  if (!pane) {
    const read = () => ((pane.w = innerWidth), (pane.h = innerHeight));
    (pane = {}), read(), addEventListener("resize", read);
  }
  return pane;
}
