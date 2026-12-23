// The skate parks' own pieces on screen, one look for both parks (the Send Skate Park at /skate: install.js; Skate
// Island in Sendy Universe's sea: island.js):
//   - the card: where you are and the park's buttons. On a phone or a short screen the buttons fold behind one button
//     (🛹 Park, 🏝️ Island) and open as a list, so nothing covers the minimap, the goal or your thumbs.
//   - the drop-in spots: every spot of the park as a button (in columns on a short screen), Cancel, Escape.
//
//   const card = createParkCard({ where, fold, buttons: [{ go, icon, label, tip }], onGo(go), extra })
//   card.el, card.fold(open), card.isOpen, card.hidden = …, card.place() (re-measure), card.dispose()
//   const spots = createSpots({ spots, label, onPick(spot) }); spots.open(), spots.close(), spots.isOpen, spots.dispose()
import { escCode as esc } from "../../helpers.js";

const CSS = `
.sk-card{position:fixed;left:var(--sk-left,12px);top:var(--sk-top,calc(var(--hud-h,calc(env(safe-area-inset-top,0px) + 56px)) + 8px));max-width:calc(100vw - 168px);z-index:32;display:flex;flex-direction:column;gap:6px;font-family:inherit;color:#f4f6f0}
.sk-card .sk-where{font-weight:900;font-size:max(var(--text-floor),15px);color:#c6f000;text-shadow:0 1px 4px rgba(0,0,0,.6)}
.sk-card .sk-btns{display:flex;gap:6px;flex-wrap:wrap}
.sk-card button{min-height:40px;border-radius:12px;border:2px solid rgba(158,232,31,.7);background:rgba(31,18,56,.82);color:#f4f6f0;font:inherit;font-weight:800;font-size:max(var(--text-floor),12px);padding:6px 10px;cursor:pointer}
.sk-card button:hover{background:#33215a}
.sk-card button:focus-visible{outline:3px solid #00e5ff;outline-offset:2px}
.sk-card .sk-attack{font-weight:800;font-size:max(var(--text-floor),14px);background:rgba(31,18,56,.82);border-radius:10px;padding:6px 10px;display:none}
.sk-card .sk-attack.on{display:block}
.sk-card .sk-attack b{color:#ffb340}
.sk-card .sk-more{display:none}
@media (max-width:767px),(max-height:500px){
  .sk-card .sk-where{display:none}
  .sk-card .sk-more{display:inline-flex;align-items:center;gap:6px;min-height:44px;align-self:flex-start}
  .sk-card .sk-more[aria-expanded=true]{background:#9ee81f;color:#1f1238}
  .sk-card:not(.open) .sk-btns{display:none}
  .sk-card.open .sk-btns{margin-left:calc(12px - var(--sk-left,12px));flex-direction:column;align-items:stretch;gap:4px;background:rgba(31,18,56,.94);border:2px solid rgba(158,232,31,.7);border-radius:14px;padding:4px}
  .sk-card.open .sk-btns button{min-height:44px;text-align:left}
}
@media (max-height:500px){.sk-card.open .sk-btns{flex-direction:row;flex-wrap:wrap}}
@media (max-height:560px){.sk-spots .sk-list{grid-template-columns:repeat(auto-fill,minmax(170px,1fr));width:min(720px,94vw)}.sk-spots h2{grid-column:1/-1}}
html:has(.sk-card.open) :is(.sg-dock,.sk-bar),html:has(.sk-card.open) .meta-layer>.meta-prompt{visibility:hidden}
.sk-spots{position:fixed;inset:0;z-index:88;display:flex;align-items:center;justify-content:center;background:rgba(10,6,22,.55)}
.sk-spots[hidden]{display:none}
.sk-spots .sk-list{background:#1f1238;border:2px solid #9ee81f;border-radius:16px;padding:14px;display:grid;gap:8px;min-width:min(340px,92vw);color:#f4f6f0}
.sk-spots h2{margin:0 0 4px;font-size:max(var(--text-floor),18px);color:#c6f000}
.sk-spots button{min-height:44px;text-align:left;border-radius:10px;border:2px solid rgba(158,232,31,.5);background:#2a1a4a;color:#f4f6f0;font:inherit;font-weight:700;padding:9px 12px;cursor:pointer}
.sk-spots button:focus-visible{outline:3px solid #00e5ff;outline-offset:2px}
.sk-card[hidden]{display:none}
`;
const style = () => document.getElementById("sk-card-css") || document.head.append(Object.assign(document.createElement("style"), { id: "sk-card-css", textContent: CSS }));
let ids = 0;

/**
 * The card's Ride button ({ go: "ride" }): it shows the ride you're on and switches to the next (skateboard → BMX →
 * scooter). → { next(), show() }.
 */
export function rideButton(card, rider) {
  const b = card.el.querySelector('[data-go="ride"]');
  const show = () => {
    const i = rider.rides[rider.ride];
    if (b && i) b.textContent = `${i.icon} ${i.name}`;
  };
  show();
  const stop = rider.watchRide?.(show);
  return {
    show,
    next() {
      const ids = Object.keys(rider.rides);
      rider.setRide(ids[(ids.indexOf(rider.ride) + 1) % ids.length]);
    },
    dispose: () => stop?.(),
  };
}
export function createParkCard({ where, fold: foldLabel, buttons, onGo, extra = "" }) {
  style();
  const id = `sk-btns-${++ids}`;
  const el = document.createElement("div");
  el.className = "sk-card";
  el.innerHTML = `<div class="sk-where">${esc(where)}</div><button type="button" class="sk-more" aria-expanded="false" aria-controls="${id}" data-tip="${esc(buttons.map((b) => b.label).join(", "))}">${esc(foldLabel)}</button><div class="sk-btns" id="${id}">${buttons.map((b) => `<button type="button" data-go="${esc(b.go)}" data-tip="${esc(b.tip)}" aria-label="${esc(b.tip)}">${b.icon} ${esc(b.label)}</button>`).join("")}</div>${extra}`;
  document.body.append(el);
  // keep clear of what the world puts in the top left (on a phone: the chat, and the guest notice), measured, as
  // their heights change (the chat opening and closing)
  const watch = new ResizeObserver(() => place());
  let watched = null;
  function place() {
    const social = document.querySelector(".meta-social");
    if (social && social !== watched) watched = social, watch.observe(social), social.querySelectorAll(":scope > *, :scope > .meta-chat > *").forEach((k) => watch.observe(k));
    el.style.removeProperty("--sk-top");
    el.style.removeProperty("--sk-left");
    if (el.hidden) return;
    const shown = (k) => { const r = k.getBoundingClientRect(); return r.width >= 2 && r.height >= 2 && getComputedStyle(k).visibility !== "hidden" ? r : null; };
    const blocks = [...(social?.querySelectorAll(":scope > :not(.meta-chat), :scope > .meta-chat > *") ?? []), ...document.querySelectorAll(".sg-dock")].map(shown).filter(Boolean);
    const c = el.getBoundingClientRect();
    const hits = (x, y) => blocks.filter((r) => r.left < x + c.width && r.right > x && r.top < y + c.height + 4 && r.bottom > y - 4);
    let h = hits(c.left, c.top);
    if (!h.length) return;
    // beside what's in the way, if the card fits before the minimap; else below it (and below the next thing too)
    const map = document.querySelector(".meta-minimap-wrap");
    const mapL = (map && shown(map)?.left) ?? innerWidth;
    const bx = Math.max(...h.map((r) => r.right)) + 8;
    if (bx + c.width <= mapL - 8 && !hits(bx, c.top).length) return void el.style.setProperty("--sk-left", `${Math.round(bx)}px`);
    let y = c.top;
    for (let i = 0; i < 4 && h.length; i++) (y = Math.max(...h.map((r) => r.bottom)) + 8), (h = hits(c.left, y));
    el.style.setProperty("--sk-top", `${Math.round(y)}px`);
  }
  addEventListener("resize", place);
  const later = [setTimeout(place, 1500), setTimeout(place, 5000)];
  const more = el.querySelector(".sk-more");
  const fold = (open) => (el.classList.toggle("open", open), more.setAttribute("aria-expanded", String(open)));
  el.addEventListener("click", (e) => {
    if (e.target.closest(".sk-more")) return fold(!el.classList.contains("open"));
    const go = e.target.closest("[data-go]")?.dataset.go;
    if (!go) return;
    fold(false);
    onGo(go);
  });
  return {
    el,
    fold,
    get isOpen() { return el.classList.contains("open"); },
    set hidden(v) { el.hidden = v; if (v) fold(false); else place(); },
    get hidden() { return el.hidden; },
    place,
    dispose() {
      watch.disconnect();
      removeEventListener("resize", place);
      later.forEach(clearTimeout);
      el.remove();
    },
  };
}

export function createSpots({ spots, label, onPick }) {
  style();
  const el = document.createElement("div");
  el.className = "sk-spots";
  el.hidden = true;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", label);
  el.innerHTML = `<div class="sk-list"><h2>Drop in at</h2>${spots.map((s) => `<button type="button" data-spot="${esc(s.id)}" data-tip="Drop in here">${esc(s.name)}</button>`).join("")}<button type="button" data-spot="" data-tip="Close the list">Cancel</button></div>`;
  document.body.append(el);
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-spot]");
    if (!b && e.target !== el) return;
    el.hidden = true;
    const sp = b && spots.find((s) => s.id === b.dataset.spot);
    if (sp) onPick(sp);
  });
  el.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") el.hidden = true;
  });
  return {
    el,
    open() { el.hidden = false; el.querySelector("button")?.focus(); },
    close() { el.hidden = true; },
    get isOpen() { return !el.hidden; },
    dispose() { el.remove(); },
  };
}
