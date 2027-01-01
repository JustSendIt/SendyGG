// A headset's browser may call itself a touch screen (what its controllers point at comes to a page as touches), and the
// page's styles then take their phone's form: buttons without the keys they name, cards as wide as the page. In VR nothing on
// the page is touched. Its scripts are told so (session.js take), and this tells its styles, those that come later too. All
// of it is put back as you leave.

const TOUCH = /\(\s*pointer\s*:\s*coarse\s*\)/gi, MOUSE = /\(\s*pointer\s*:\s*fine\s*\)/gi, STYLE = 1;
/** What a style asks of the screen, as one answers that nobody touches: a touch screen? never; a mouse? always. */
export const untouched = (asks) => asks.replace(TOUCH, "(max-width: 0px)").replace(MOUSE, "(min-width: 0px)");

/** on: this browser calls itself a touch screen (without that there's nothing to tell). */
export function createUntouched({ doc = document, on = true } = {}) {
  const said = new Map(), read = new WeakSet(); // (a rule's own words, by its list of conditions; the sheets that were gone through)
  let n = -1;
  const look = (rules, out) => {
    for (const r of rules) {
      if (r.type === STYLE) continue;
      const was = r.media?.mediaText;
      if (was && untouched(was) !== was) out.push([r.media, was]);
      if (r.cssRules?.length) look(r.cssRules, out);
    }
  };
  const update = () => {
    if (!on || doc.styleSheets.length === n) return 0; // (asked every second: one look at how many there are)
    n = doc.styleSheets.length;
    const out = [];
    for (const s of doc.styleSheets) {
      if (read.has(s)) continue;
      try {
        look(s.cssRules, out);
        read.add(s);
      } catch {} // (another site's: closed to this page)
    }
    // (all of them at once: the page is laid out anew one time)
    for (const [m, was] of out) said.set(m, was), (m.mediaText = untouched(was));
    return out.length;
  };
  // (one that comes as you play, a panel's with its first opening, is told as it's there)
  const late = (e) => e.target?.tagName === "LINK" && update();
  if (on) doc.addEventListener("load", late, true);
  return {
    update,
    dispose() {
      doc.removeEventListener("load", late, true);
      for (const [m, was] of said) m.mediaText = was;
      said.clear();
      on = false;
    },
  };
}
