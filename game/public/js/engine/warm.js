// The next loading screen's preview, fetched ahead: as somebody points at the way into a game or a world (or its button
// gets the focus, or a finger comes down on it), that place's clip starts to come (meta/loading.js warm), so its loading
// screen opens on it moving. One listener for the page: a link to /<word>, or a button that says where with data-to or
// data-word. The launch pad and both Menus call it.
const WAYS = "a[href^='/'], [data-to], [data-word]";
const DWELL = 80; // ms on it: a pointer on its way across a row of games fetches none of them
let on = false;

/** The page a control leads to: its word, or null. */
export function wordAt(target) {
  const e = target?.closest?.(WAYS);
  return (e && (e.dataset.to || e.dataset.word || e.getAttribute("href")?.slice(1).split(/[/?#]/)[0])) || null;
}

export function warmAhead() {
  if (on) return;
  on = true;
  let timer = 0;
  const go = (word) => word && import("../meta/loading.js").then(() => window.SendyLoading?.warm(word)).catch(() => {});
  const soon = (e) => {
    clearTimeout(timer);
    const word = wordAt(e.target);
    if (word) timer = setTimeout(go, DWELL, word);
  };
  const now = (e) => (clearTimeout(timer), go(wordAt(e.target)));
  document.addEventListener("pointerover", soon, { passive: true });
  document.addEventListener("focusin", soon);
  document.addEventListener("pointerdown", now, { passive: true, capture: true });
}
