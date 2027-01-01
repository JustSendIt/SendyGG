// The card a portal shows before it takes you anywhere (portal-dest.js says where): a picture of exactly where you'll
// arrive, the place's name and world, what's there, "You'll arrive at …", and Go or Stay. It doesn't stop the world: you
// can walk off (that's Stay), and it sits in the HUD's free middle band, clear of the controls on a phone.
//   Go: E, Enter, or the button.  Stay: Esc, the button, a tap or click outside it, or walking off (the caller's).
//   Tab reaches its buttons from the game (then Space and Enter press them).
//   const card = createPortalCard(); card.open(dest, { onGo, onStay }); card.close(); card.isOpen
// CSS: css/meta-portal.css.
import { h } from "../ui.js";

export function createPortalCard({ parent = document.body } = {}) {
  if (!document.querySelector('link[href="/css/meta-portal.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-portal.css" }));
  const n = (createPortalCard.n = (createPortalCard.n ?? 0) + 1), id = (s) => `portal-card-${n}-${s}`;
  const img = h("img", { alt: "", decoding: "async" });
  const tile = h("span.portal-card-tile", { "aria-hidden": "true" });
  const pic = h("figure.portal-card-pic", img, tile);
  const world = h("span.portal-card-world");
  const title = h("h2.portal-card-title", { id: id("title") });
  const about = h("p.portal-card-about", { id: id("about") });
  const arrive = h("p.portal-card-arrive", { id: id("arrive") });
  const go = h("button.btn.btn-primary.portal-card-go", { type: "button", "aria-keyshortcuts": "E Enter", "data-tip": "Go through the portal (E or Enter)" });
  const stay = h("button.btn.btn-ghost.portal-card-stay", { type: "button", "aria-keyshortcuts": "Escape", "aria-label": "Stay here", "data-tip": "Stay here: the portal waits until you step back into it (Esc)" }, "Stay ", h("kbd", "Esc"));
  const el = h(
    "section.portal-card",
    { role: "dialog", "aria-modal": "false", "aria-labelledby": id("title"), "aria-describedby": `${id("about")} ${id("arrive")}`, "aria-live": "polite", hidden: true },
    pic,
    h("div.portal-card-body", h("p.portal-card-kicker", "Portal to ", world), title, about, arrive, h("div.portal-card-acts", go, stay)),
  );
  parent.append(el);
  let cur = null;
  img.addEventListener("error", () => pic.classList.add("no-pic"));
  img.addEventListener("load", () => pic.classList.remove("no-pic"));

  function done(how) {
    if (!cur) return;
    if (how === "go" && cur.dest?.soon) return; // (a land not open yet: Go does nothing, Stay still closes it)
    const c = cur;
    cur = null;
    el.hidden = true;
    removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onDown, true);
    if (el.contains(document.activeElement)) document.activeElement.blur();
    (how === "go" ? c.onGo : c.onStay)?.(how);
  }
  function onKey(e) {
    if (!cur || e.metaKey || e.ctrlKey || e.altKey) return;
    const onButton = e.target === go || e.target === stay;
    if (e.code === "Escape") return void (e.preventDefault(), e.stopImmediatePropagation(), done("stay"));
    if (e.repeat && (e.code === "KeyE" || e.code === "Enter")) return void e.stopImmediatePropagation(); // (the press that opened it, held)
    if (e.code === "KeyE" || (e.code === "Enter" && !onButton)) return void (e.preventDefault(), e.stopImmediatePropagation(), done("go"));
    // Tab: from the game to the card's buttons, and round them (Tab from the game itself: world.js, through focus())
    if (e.code === "Tab") {
      e.preventDefault();
      e.stopImmediatePropagation();
      cycle(e.shiftKey);
    }
  }
  /** The next of its buttons focused: Go first, then Stay (back: the other way round). */
  function cycle(back = false) {
    const f = document.activeElement;
    (f === go ? stay : f === stay ? go : back ? stay : go).focus();
  }
  function onDown(e) {
    if (cur && !el.contains(e.target)) done("stay");
  }
  go.addEventListener("click", () => done("go"));
  stay.addEventListener("click", () => done("stay"));

  return {
    el,
    get isOpen() {
      return Boolean(cur);
    },
    get dest() {
      return cur?.dest ?? null;
    },
    /** Shows where `dest` (portal-dest.js destOf) takes you; onGo / onStay are called once, when you choose. */
    open(dest, { onGo = null, onStay = null } = {}) {
      if (cur) done("stay");
      cur = { dest, onGo, onStay };
      window.SendyLoading?.warm?.(dest.word); // (its loading screen's preview, while you read where it goes)
      fill(dest);
      el.hidden = false;
      addEventListener("keydown", onKey, true);
      document.addEventListener("pointerdown", onDown, true);
    },
    /** The open card's words again (a World Kit world's own, once they've come). */
    refresh(dest) {
      if (cur && dest) (cur.dest = dest), fill(dest);
    },
    /** Tab from the game: its buttons, focused in turn. */
    focus: (back = false) => cycle(back),
    /** Closes it (Stay), e.g. when you walk off. */
    close: (how = "stay") => done(how),
    /** Warms a picture so the card opens with it (a portal you're walking up to). */
    warm(dest) {
      const src = dest?.img;
      if (src && !warmed.has(src)) warmed.add(src), (new Image().src = src);
    },
  };
  /** The card's words and picture for `dest`. */
  function fill(dest) {
    world.textContent = dest.world;
    title.textContent = dest.name;
    about.textContent = dest.about ?? "";
    about.hidden = !dest.about;
    arrive.replaceChildren(`${dest.lead ?? "You'll arrive at"} `, h("b", dest.arrive), ".");
    tile.textContent = dest.name;
    const src = dest.snap ?? dest.img;
    pic.classList.toggle("no-pic", !src);
    if (src) {
      img.src = src;
      img.alt = `What you'll see as you arrive: ${dest.arrive}`;
    } else img.removeAttribute("src");
    el.classList.toggle("is-soon", Boolean(dest.soon));
    go.disabled = Boolean(dest.soon);
    go.title = dest.soon ? `${dest.name}: coming soon` : "";
    if (dest.soon) go.replaceChildren("Coming soon");
    else go.replaceChildren(h("span.portal-card-go-say", "Go", h("span.portal-card-go-to", ` to ${dest.name}`)), " ", h("kbd", "E")); // (a phone: "Go")
    go.setAttribute("aria-label", dest.soon ? `${dest.name}: coming soon` : `Go to ${dest.name}`);
  }
}
const warmed = new Set();
