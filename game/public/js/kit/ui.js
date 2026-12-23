// A kit world's own screens (css/kit.css): the quest card, the sheets (a sign to read, a character to talk to, the
// step before a link out of the game, the loop's end), and a world's banner (a showcase's "unofficial" line). Every
// word a world brings is set with textContent: a world is data, never markup.
//
//   const ui = createKitUi({ layer, theme, controls })
//   ui.banner(text)  ui.card({ title, step, text, n, of, dist, angle })  ui.sheet({ title, text, lines, buttons })
//   ui.leave(url, { title, text })  ui.close() → true if a sheet was open (Esc)
import { trapFocus } from "../engine/focus.js";
import { hostOf, imageUrl } from "./format.js";

/** An element with class names (`div.a.b`), its text, and children. */
export function el(spec, text = null, kids = []) {
  const [tag, ...cls] = spec.split(".");
  const e = document.createElement(tag);
  if (cls.length) e.className = cls.join(" ");
  if (text != null) e.textContent = text;
  for (const k of kids) if (k) e.append(k);
  return e;
}
/** Readable text on a colour: near-black on a light one, white on a dark one (WCAG relative luminance). */
export function inkOn(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.36 ? "#0b0d10" : "#ffffff";
}
/** Ends the game's story box on screen (engine/story.js): a kit world's own screens come first. */
export const hushStory = () => import("../engine/story.js").then((m) => m.hush()).catch(() => {});
let cssP = null;
export const kitCss = () => (cssP ??= new Promise((res) => {
  if (document.querySelector('link[href="/css/kit.css"]')) return res();
  const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/kit.css" });
  l.onload = l.onerror = () => res();
  document.head.append(l);
}));

export function createKitUi({ layer, theme, controls = null }) {
  kitCss();
  const root = el("div.kit-ui");
  root.style.setProperty("--kit-accent", theme.accent);
  root.style.setProperty("--kit-on-accent", inkOn(theme.accent));
  layer.append(root);
  let open = null; // the sheet showing: { el, onClose }
  const HOLD = "kit-sheet";

  // --- the banner (a showcase's unofficial line, a notice) ---------------------------------------------------------
  let bannerEl = null;
  function banner(text) {
    bannerEl?.remove();
    bannerEl = null;
    if (!text) return;
    const close = el("button.kit-banner-x", "✕");
    close.type = "button";
    close.setAttribute("aria-label", "Hide this note");
    bannerEl = el("div.kit-banner", null, [el("span", text), close]);
    bannerEl.setAttribute("role", "note");
    close.onclick = () => bannerEl.classList.add("is-min");
    bannerEl.onclick = (e) => e.target !== close && bannerEl.classList.remove("is-min");
    root.append(bannerEl);
  }

  // --- the quest card ----------------------------------------------------------------------------------------------
  const cardEl = el("div.kit-card");
  cardEl.hidden = true;
  const cTitle = el("small.kit-card-title"), cStep = el("b.kit-card-step"), cText = el("p.kit-card-text"), cWhere = el("span.kit-card-where");
  const cArrow = el("i.kit-card-arrow", "➤");
  cArrow.setAttribute("aria-hidden", "true");
  const cFold = el("button.kit-card-fold", "–");
  cFold.type = "button";
  cFold.setAttribute("aria-label", "Fold the quest card");
  cFold.onclick = () => {
    cardEl.classList.toggle("is-folded");
    cFold.textContent = cardEl.classList.contains("is-folded") ? "+" : "–";
  };
  const cTop = el("div.kit-card-top", null, [cTitle, cFold]);
  cardEl.append(cTop, cStep, cText, el("div.kit-card-go", null, [cArrow, cWhere]));
  let cardShows = [];
  root.append(cardEl);
  /** A small button in the card's top row (the Rooms list), shown while shows() is true. */
  function cardButton(label, run, shows = () => true) {
    const b = el("button.kit-card-btn", label);
    b.type = "button";
    b.onclick = run;
    cTop.insertBefore(b, cFold);
    cardShows.push([b, shows]);
    b.hidden = !shows();
  }
  function card(c) {
    for (const [b, shows] of cardShows) b.hidden = !shows();
    if (!c) return void (cardEl.hidden = true);
    cardEl.hidden = false;
    cTitle.textContent = c.title ? `${c.title} · ${c.n}/${c.of}` : `Step ${c.n} of ${c.of}`;
    cStep.textContent = c.step;
    cText.textContent = c.text ?? "";
    cText.hidden = !c.text;
  }
  /** The arrow toward the step's target (radians, 0 = straight ahead) and how far it is; `door`: a room's door (go in). */
  function cardGo(angle, dist, { door = false } = {}) {
    if (dist == null) {
      cWhere.textContent = "";
      cArrow.hidden = true;
      return;
    }
    const here = dist < 4 && !door;
    cArrow.hidden = here;
    cArrow.style.transform = `rotate(${(angle * 180) / Math.PI - 90}deg)`;
    cWhere.textContent = here ? "You're here: press E" : door ? (dist < 4 ? "Go in through the door" : `${Math.round(dist)} m to its door`) : `${Math.round(dist)} m`;
  }

  // --- sheets ------------------------------------------------------------------------------------------------------
  function close() {
    if (!open) return false;
    const o = open;
    open = null;
    o.el.remove();
    o.letGo?.();
    controls?.release(HOLD);
    o.onClose?.();
    return true;
  }
  /**
   * A sheet: a title, paragraphs (text, split on blank lines), and buttons ({ label, primary, href, run }).
   * A button with href is a real link out (new tab, no opener, no referrer).
   */
  function sheet({ title, kicker = null, text = "", buttons = [{ label: "Close", primary: true }], onClose = null, cls = "" }) {
    close();
    hushStory(); // (the game's own story box never covers a world's sheet: the leaving step's warning least of all)
    const box = el(`div.kit-sheet${cls ? `.${cls}` : ""}`);
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const x = el("button.kit-sheet-x", "✕");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.onclick = close;
    const head = el("div.kit-sheet-head", null, [kicker ? el("small", kicker) : null, el("h3", title || ""), x]);
    const body = el("div.kit-sheet-body");
    for (const para of String(text ?? "").split(/\n{2,}/)) if (para.trim()) body.append(el("p", para.trim()));
    const row = el("div.kit-sheet-buttons");
    for (const b of buttons) {
      let n;
      if (b.href) {
        n = el("a.kit-btn", b.label);
        n.href = b.href;
        n.target = "_blank";
        n.rel = "noopener noreferrer";
        n.addEventListener("click", () => setTimeout(close, 0));
      } else {
        n = el("button.kit-btn", b.label);
        n.type = "button";
        n.onclick = () => {
          const keep = b.run?.();
          if (keep !== true) close();
        };
      }
      if (b.primary) n.classList.add("is-primary");
      row.append(n);
    }
    box.append(head, body, row);
    const scrim = el("div.kit-scrim", null, [box]);
    scrim.onclick = (e) => e.target === scrim && close();
    root.append(scrim);
    controls?.hold(HOLD);
    open = { el: scrim, onClose, letGo: trapFocus(box, { initial: () => row.querySelector(".is-primary") ?? x, onEscape: () => close() }) };
    return { body, box, close };
  }
  /** The step before a link out of the game: where it goes, and the rule nobody here ever breaks. */
  function leave(url, { title = null, text = null, onOpen = null } = {}) {
    const host = hostOf(url);
    const s = sheet({
      kicker: "Leaving Sendy Universe",
      title: title || host,
      text: `You're leaving sendy.gg for ${host}. It opens in a new tab.${text ? `\n\n${text}` : ""}\n\nSendy Universe never asks for your keys, seed phrase or password, and neither should any page a world links to. Never type them anywhere you were sent from a game.`,
      buttons: [{ label: `Open ${host} ↗`, primary: true, href: url }, { label: "Stay here" }],
      cls: "is-leave",
    });
    s.box.querySelector("a.kit-btn")?.addEventListener("click", () => onOpen?.());
    return s;
  }
  /**
   * A building's own screen (format.js "screen"): its title, its words and pictures, and its buttons: a link (through
   * the leaving step), the quest step here (`onStep`), a sound; and, in someone else's published world, Report.
   */
  function screen(a, { kicker = null, title = "", onStep = null, onSound = null, onReport = null } = {}) {
    const buttons = [];
    for (const b of a.buttons ?? []) {
      if (b.do === "link") buttons.push({ label: `${b.label} ↗`, run: () => (b.url ? (leave(b.url, { title: b.label }), true) : (toastLater("This button's link isn't set yet."), true)) });
      else if (b.do === "step") buttons.push({ label: b.label, primary: true, run: () => (onStep?.(), true) });
      else buttons.push({ label: `🔊 ${b.label}`, run: () => (onSound?.(b.sound), true) });
    }
    buttons.push({ label: "Close", primary: !buttons.some((b) => b.primary) });
    if (onReport) buttons.push({ label: "Report", run: () => (onReport(), true) });
    const s = sheet({ kicker, title: a.title || title, text: a.text || "", buttons, cls: "is-screen" });
    if (a.pics?.length) {
      const pics = el("div.kit-screen-pics");
      for (const id of a.pics) {
        const img = el("img");
        img.src = imageUrl(id);
        img.alt = "";
        img.loading = "lazy";
        img.addEventListener("error", () => img.remove());
        pics.append(img);
      }
      s.body.prepend(pics);
    }
    return s;
  }
  let toastLater = () => {};
  return {
    root,
    banner,
    screen,
    /** (a short note from the screen's buttons) */
    set say(fn) {
      toastLater = fn;
    },
    card,
    cardButton,
    cardGo,
    sheet,
    leave,
    close,
    get isOpen() {
      return Boolean(open);
    },
    dispose() {
      close();
      root.remove();
    },
  };
}
