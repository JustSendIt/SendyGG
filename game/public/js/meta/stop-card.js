// "Where to?": the card a ride with more than one stop shows before it takes you anywhere (the owner, 2026-12-08: "When
// hitting E on Gondola, make sure users are allowed to pick where they want to go first before riding"). Every stop the
// ride reaches, each with what's there and how long the ride is; one picked already (the caller's: the way the line goes
// from here). It doesn't stop the world: walking off is Cancel (the caller's, world.js), as a portal's card does.
//   Pick:   1–9 (the row's key), Tab round the rows, a click or tap on a row (that one: ride).
//   Ride:   E, Enter, or the Ride button (the row picked).  Cancel: Esc, the button, a tap outside it, walking off.
//   const card = createStopCard(); card.open({ kicker, title, stops: [{ id, name, say, about, time, color }], pick }, { onPick, onCancel })
// CSS: css/meta-stops.css (the portal card's look: css/meta-portal.css).
import { h } from "../ui.js";

export function createStopCard({ parent = document.body } = {}) {
  if (!document.querySelector('link[href="/css/meta-stops.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-stops.css" }));
  const n = (createStopCard.n = (createStopCard.n ?? 0) + 1), id = (s) => `stop-card-${n}-${s}`;
  const kicker = h("p.stop-card-kicker");
  const title = h("h2.stop-card-title", { id: id("title") });
  const list = h("ol.stop-card-list", { role: "listbox", "aria-labelledby": id("title") });
  const go = h("button.btn.btn-primary.stop-card-go", { type: "button", "aria-keyshortcuts": "E Enter", "data-tip": "Ride to the stop picked (E or Enter)" });
  const cancel = h("button.btn.btn-ghost.stop-card-cancel", { type: "button", "aria-keyshortcuts": "Escape", "aria-label": "Don't ride", "data-tip": "Don't ride: stay here (Esc)" }, "Cancel ", h("kbd", "Esc"));
  const el = h("section.stop-card", { role: "dialog", "aria-modal": "false", "aria-labelledby": id("title"), hidden: true }, h("div.stop-card-head", kicker, title), list, h("div.stop-card-acts", go, cancel));
  parent.append(el);
  let cur = null;

  function done(how, stop = null) {
    if (!cur) return;
    const c = cur;
    cur = null;
    el.hidden = true;
    removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onDown, true);
    if (el.contains(document.activeElement)) document.activeElement.blur();
    if (how === "go") c.onPick?.(stop ?? c.spec.stops[c.pick]);
    else c.onCancel?.(how);
  }
  /** The row picked (its highlight, the Ride button's words). */
  function select(i) {
    if (!cur) return;
    const stops = cur.spec.stops;
    cur.pick = Math.max(0, Math.min(stops.length - 1, i));
    const s = stops[cur.pick];
    [...list.children].forEach((li, k) => {
      const b = li.firstChild;
      b.setAttribute("aria-selected", String(k === cur.pick));
      li.classList.toggle("on", k === cur.pick);
    });
    go.replaceChildren(h("span.stop-card-go-say", "Ride", h("span.stop-card-go-to", ` to ${s.name}`)), " ", h("kbd", "E"));
    go.setAttribute("aria-label", `Ride to ${s.name}`);
    go.dataset.tip = `Ride to ${s.name} (E or Enter)`;
  }
  function onKey(e) {
    if (!cur || e.metaKey || e.ctrlKey || e.altKey) return;
    const onButton = e.target instanceof Element && el.contains(e.target) && e.target.matches("button");
    if (e.code === "Escape") return void (e.preventDefault(), e.stopImmediatePropagation(), done("cancel"));
    if (e.repeat && (e.code === "KeyE" || e.code === "Enter")) return void e.stopImmediatePropagation(); // (the press that opened it, held)
    if (e.code === "KeyE" || (e.code === "Enter" && !onButton)) return void (e.preventDefault(), e.stopImmediatePropagation(), done("go"));
    const d = /^Digit([1-9])$/.exec(e.code);
    if (d && +d[1] <= cur.spec.stops.length) return void (e.preventDefault(), e.stopImmediatePropagation(), select(+d[1] - 1));
    if (e.code === "Tab") {
      e.preventDefault();
      e.stopImmediatePropagation();
      cycle(e.shiftKey);
    }
  }
  /** Tab: round the rows, then Ride and Cancel (a row focused is the one picked). */
  function cycle(back = false) {
    const all = [...list.querySelectorAll("button"), go, cancel], i = all.indexOf(document.activeElement);
    const next = all[i < 0 ? (back ? all.length - 1 : cur?.pick ?? 0) : (i + (back ? -1 : 1) + all.length) % all.length];
    next.focus();
  }
  function onDown(e) {
    if (cur && !el.contains(e.target)) done("cancel");
  }
  go.addEventListener("click", () => done("go"));
  cancel.addEventListener("click", () => done("cancel"));

  /** The card's rows for `spec`. */
  function fill(spec) {
    kicker.textContent = spec.kicker ?? "";
    title.textContent = spec.title ?? "Where to?";
    list.replaceChildren(
      ...spec.stops.map((s, i) => {
        const b = h(
          "button.stop-card-stop",
          { type: "button", role: "option", "aria-selected": "false", "aria-label": `${s.name}${s.about ? `: ${s.about}` : ""}${s.time ? `, ${s.time}` : ""}`, "data-tip": `Ride to ${s.name}${s.about ? `: ${s.about}` : ""}` },
          h("i.stop-card-mark", s.color ? { style: `--k:${s.color}`, "aria-hidden": "true" } : { "aria-hidden": "true" }),
          // (its name, then how long the ride is and a word of what's there; all of it on hover and read out)
          h("span.stop-card-name", h("b", s.name), h("small", s.time ? h("span.stop-card-time", s.time) : null, (s.say ?? s.about) ? h("span.stop-card-say", `${s.time ? " · " : ""}${s.say ?? s.about}`) : null)),
          i < 9 ? h("kbd", `${i + 1}`) : null,
        );
        b.addEventListener("click", () => done("go", s));
        b.addEventListener("focus", () => cur && select(i));
        return h("li", b);
      }),
    );
  }

  return {
    el,
    get isOpen() {
      return Boolean(cur);
    },
    /** Where it was opened ({ x, z } and reach, m): walking that far off is Cancel (world.js). */
    get at() {
      return cur?.spec.at ?? null;
    },
    get spec() {
      return cur?.spec ?? null;
    },
    get picked() {
      return cur ? cur.spec.stops[cur.pick] : null;
    },
    /** Shows the stops; onPick(stop) once one is chosen (E, Enter, Ride, or a row clicked), onCancel otherwise. */
    open(spec, { onPick = null, onCancel = null } = {}) {
      if (cur) done("cancel");
      cur = { spec, onPick, onCancel, pick: 0 };
      fill(spec);
      el.hidden = false;
      select(Math.max(0, spec.stops.findIndex((s) => s.id === spec.pick)));
      addEventListener("keydown", onKey, true);
      document.addEventListener("pointerdown", onDown, true);
    },
    /** Rides to the stop picked (E again at the spot that opened it, the touch E). */
    go: () => done("go"),
    /** Picks the row `i` (0-based). */
    select,
    /** Tab from the game: its rows, focused in turn. */
    focus: (back = false) => cycle(back),
    /** Closes it (Cancel), e.g. when you walk off. */
    close: (how = "cancel") => done(how),
  };
}
