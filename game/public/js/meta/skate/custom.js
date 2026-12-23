// The board shop: your skateboard's look, picked on a panel over the game (Sendy Skate, at /skate and on the Universe's
// skate island). Every deck graphic (skate/deck.js GRAPHICS: thirty paintings of Sendy in art styles from history) as a
// little deck to tap, and the six colours (the deck, its two inks, the grip tape, the wheels, the trucks), each from the
// swatches or any colour at all from the colour picker. The board under you changes as you pick; Save keeps it (this browser: deck.js saveLook)
// and Cancel puts the old one back. 🎲 picks one at random.
//
//   const shop = createBoardShop({ look, onChange(look), onSave(look) })
//   shop.open(), shop.close(), shop.isOpen, shop.dispose()
import { GRAPHICS, LOOK_KEYS, SWATCHES, normLook, randomLook, saveLook } from "./deck.js";
import { deckPreview } from "./scene.js";
import { escCode as esc } from "../../helpers.js";

const LABELS = { base: "Deck", ink: "Ink", ink2: "Second ink", grip: "Grip tape", wheels: "Wheels", trucks: "Trucks" };
const ART_KEYS = new Set(["base", "ink", "ink2"]); // (the colours the graphics are painted in: their thumbnails redraw)
// One screen at every size, no scrolling: the board's preview (on its side across the top of a phone held upright), then
// two tabs, Graphic (every deck as a little board; its name shows by the preview, and on a wide screen under each) and
// Colors (pick the part, then a swatch or any color at all), and the actions.
const CSS = `
.sk-shop{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:rgba(10,6,22,.62);font-family:inherit;color:#f4f6f0}
.sk-shop[hidden]{display:none}
html:has(.sk-shop:not([hidden]),.sk-spots:not([hidden]),.sk-sess:not([hidden])) .sg-dock{visibility:hidden}
.sk-shop .sk-panel{width:min(920px,96vw);max-height:calc(100dvh - 16px);overflow:hidden;background:#1f1238;border:2px solid #9ee81f;border-radius:18px;box-shadow:0 18px 60px rgba(0,0,0,.55);padding:16px 18px;display:grid;grid-template-columns:minmax(140px,200px) minmax(0,1fr);gap:18px}
.sk-shop .sk-main{display:flex;flex-direction:column;gap:10px;min-height:0}
.sk-shop h2{margin:0;font-size:max(var(--text-floor),22px);line-height:1.1;color:#c6f000}
.sk-shop .sk-prev{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}
.sk-shop .sk-prev-box{width:120px;height:420px;max-height:calc(100dvh - 120px);aspect-ratio:2/7}
.sk-shop .sk-prev canvas{display:block;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 8px 14px rgba(0,0,0,.5))}
.sk-shop .sk-name{font-weight:800;font-size:max(var(--text-floor),16px);text-align:center;line-height:1.2}
.sk-shop .sk-tabs{display:flex;gap:8px}
.sk-shop .sk-tabs button{flex:1;min-height:44px;border-radius:12px;border:2px solid rgba(158,232,31,.5);background:#2a1a4a;color:#f4f6f0;font:inherit;font-weight:800;font-size:max(var(--text-floor),15px);cursor:pointer}
.sk-shop .sk-tabs button[aria-selected=true]{background:#9ee81f;color:#1f1238;border-color:#9ee81f}
.sk-shop .sk-pane[hidden]{display:none}
.sk-shop .sk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:6px}
.sk-shop .sk-gr{background:#2a1a4a;border:2px solid transparent;border-radius:10px;padding:5px 2px;cursor:pointer;color:inherit;display:flex;flex-direction:column;align-items:center;gap:4px;font:inherit;font-size:max(var(--text-floor),13px);line-height:1.1;min-width:0}
.sk-shop .sk-gr canvas{width:22px;height:78px}
.sk-shop .sk-gr span{display:none;overflow-wrap:anywhere;text-align:center}
.sk-shop .sk-gr[aria-pressed=true]{border-color:#9ee81f;background:#33215a}
.sk-shop .sk-gr:focus-visible,.sk-shop button:focus-visible,.sk-shop input:focus-visible{outline:3px solid #00e5ff;outline-offset:2px}
.sk-shop .sk-parts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.sk-shop .sk-parts button{min-height:44px;display:flex;align-items:center;gap:8px;padding:4px 10px;border-radius:12px;border:2px solid rgba(244,246,240,.25);background:#2a1a4a;color:#f4f6f0;font:inherit;font-weight:700;font-size:max(var(--text-floor),14px);line-height:1.1;text-align:left;cursor:pointer}
.sk-shop .sk-parts button[aria-checked=true]{border-color:#9ee81f;background:#33215a}
.sk-shop .sk-dot{flex:none;width:20px;height:20px;border-radius:50%;border:2px solid rgba(244,246,240,.6)}
.sk-shop .sk-sw{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:8px;margin-top:10px}
.sk-shop .sk-sw button{aspect-ratio:1;min-height:32px;border-radius:50%;border:2px solid rgba(244,246,240,.35);cursor:pointer;padding:0}
.sk-shop .sk-sw button[aria-pressed=true]{border-color:#f4f6f0;box-shadow:0 0 0 3px #9ee81f}
.sk-shop .sk-any{display:flex;align-items:center;gap:10px;margin-top:10px;font-weight:700;font-size:max(var(--text-floor),14px)}
.sk-shop input[type=color]{width:52px;height:44px;border:2px solid rgba(244,246,240,.35);border-radius:12px;background:none;padding:2px;cursor:pointer}
.sk-shop .sk-acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:auto}
.sk-shop .sk-acts button{min-height:44px;border-radius:999px;border:2px solid #9ee81f;background:transparent;color:#f4f6f0;font:inherit;font-weight:800;font-size:max(var(--text-floor),15px);padding:6px 16px;cursor:pointer}
.sk-shop .sk-acts .sk-save{background:#9ee81f;color:#1f1238}
@media (min-width:900px) and (min-height:720px){.sk-shop .sk-grid{grid-template-columns:repeat(auto-fill,minmax(66px,1fr))}.sk-shop .sk-gr span{display:block}}
@media (max-width:640px) and (orientation:portrait){
  .sk-shop{align-items:stretch}
  .sk-shop .sk-panel{width:100%;max-height:none;border-radius:0;border-width:0;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px calc(env(safe-area-inset-bottom,0px) + 12px);grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr);gap:8px}
  .sk-shop .sk-prev{gap:6px}
  .sk-shop .sk-prev-box{width:80px;height:280px;max-height:none;transform:rotate(-90deg);margin:-100px 0}
  .sk-shop .sk-grid{grid-template-columns:repeat(8,minmax(0,1fr));gap:5px}
  .sk-shop .sk-gr canvas{width:26px;height:91px}
}
@media (max-width:640px) and (orientation:portrait) and (max-height:640px){.sk-shop .sk-gr canvas{width:16px;height:56px}.sk-shop .sk-prev-box{width:62px;height:217px;margin:-78px 0}.sk-shop .sk-main{gap:8px}.sk-shop h2{display:none}}
@media (max-height:500px){
  .sk-shop .sk-panel{max-height:calc(100dvh - 8px);padding:8px 14px;gap:12px;grid-template-columns:auto minmax(0,1fr)}
  .sk-shop .sk-prev-box{height:calc(100dvh - 70px);width:auto}
  .sk-shop h2{display:none}
  .sk-shop .sk-main{gap:6px}
  .sk-shop .sk-grid{grid-template-columns:repeat(auto-fill,minmax(32px,1fr));gap:4px}
  .sk-shop .sk-gr{padding:3px 1px}
  .sk-shop .sk-gr canvas{width:16px;height:56px}
  .sk-shop .sk-sw{margin-top:6px;gap:6px;grid-template-columns:repeat(16,minmax(0,1fr))}
  .sk-shop .sk-sw button{min-height:30px}
  .sk-shop .sk-any{margin-top:6px}
}
`;

export function createBoardShop({ look, onChange = () => {}, onSave = () => {} }) {
  if (!document.getElementById("sk-shop-css")) document.head.append(Object.assign(document.createElement("style"), { id: "sk-shop-css", textContent: CSS }));
  let L = normLook(look), before = L, part = "base";
  const root = document.createElement("div");
  root.className = "sk-shop";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Customize your skateboard");
  root.innerHTML = `<div class="sk-panel">
    <div class="sk-prev"><div class="sk-prev-box"><canvas width="120" height="420" aria-hidden="true"></canvas></div><div class="sk-name" aria-live="polite"></div></div>
    <div class="sk-main">
      <h2>Your board</h2>
      <div class="sk-tabs" role="tablist" aria-label="Your board">
        <button type="button" role="tab" id="sk-tab-art" aria-controls="sk-pane-art" aria-selected="true" data-tab="art" data-tip="Pick the painting on your deck">🎨 Graphic</button>
        <button type="button" role="tab" id="sk-tab-col" aria-controls="sk-pane-col" aria-selected="false" data-tab="col" data-tip="Color the deck, inks, grip tape, wheels and trucks">🖌 Colors</button>
      </div>
      <div class="sk-pane" id="sk-pane-art" role="tabpanel" aria-labelledby="sk-tab-art"><div class="sk-grid" role="group" aria-label="Deck graphics">${GRAPHICS.map((g) => `<button type="button" class="sk-gr" data-g="${esc(g.id)}" data-tip="${esc(g.name)}" aria-pressed="false" aria-label="${esc(g.name)}"><canvas width="22" height="78" aria-hidden="true"></canvas><span>${esc(g.name)}</span></button>`).join("")}</div></div>
      <div class="sk-pane" id="sk-pane-col" role="tabpanel" aria-labelledby="sk-tab-col" hidden>
        <div class="sk-parts" role="radiogroup" aria-label="Which part">${LOOK_KEYS.map((k) => `<button type="button" role="radio" data-part="${k}" aria-checked="${k === part}" data-tip="Color the ${LABELS[k].toLowerCase()}"><i class="sk-dot" aria-hidden="true"></i>${LABELS[k]}</button>`).join("")}</div>
        <div class="sk-sw" role="group" aria-label="Colors">${SWATCHES.map((c) => `<button type="button" data-c="${c}" data-tip="${c}" style="background:${c}" aria-label="${c}" aria-pressed="false"></button>`).join("")}</div>
        <label class="sk-any">Any color <input type="color" aria-label="Any color for this part"></label>
      </div>
      <div class="sk-acts"><button type="button" class="sk-save" data-tip="Keep this board for every ride">Save board</button><button type="button" class="sk-rand" data-tip="Pick a graphic and colors at random">🎲 Random</button><button type="button" class="sk-cancel" data-tip="Close without saving">Cancel</button></div>
    </div></div>`;
  document.body.append(root);
  const prev = root.querySelector(".sk-prev canvas"), nameEl = root.querySelector(".sk-name"), pick = root.querySelector(".sk-any input");
  // every graphic's little deck in your colours
  const thumbs = () => {
    for (const b of root.querySelectorAll(".sk-gr")) {
      deckPreview(b.querySelector("canvas"), { ...L, graphic: b.dataset.g });
      b.setAttribute("aria-pressed", String(b.dataset.g === L.graphic));
    }
  };
  function draw(full = false) {
    deckPreview(prev, L);
    nameEl.textContent = GRAPHICS.find((g) => g.id === L.graphic)?.name ?? "";
    for (const b of root.querySelectorAll("[data-part]")) {
      b.setAttribute("aria-checked", String(b.dataset.part === part));
      b.querySelector(".sk-dot").style.background = L[b.dataset.part];
    }
    pick.value = L[part];
    for (const s of root.querySelectorAll("[data-c]")) s.setAttribute("aria-pressed", String(s.dataset.c.toLowerCase() === L[part].toLowerCase()));
    if (full) thumbs();
  }
  function set(next, full = false) {
    L = normLook(next);
    draw(full);
    onChange(L);
  }
  function tab(which) {
    for (const t of root.querySelectorAll("[data-tab]")) t.setAttribute("aria-selected", String(t.dataset.tab === which));
    root.querySelector("#sk-pane-art").hidden = which !== "art";
    root.querySelector("#sk-pane-col").hidden = which !== "col";
  }
  root.addEventListener("click", (e) => {
    if (e.target === root) return close(false);
    const t = e.target.closest("[data-tab]");
    if (t) return tab(t.dataset.tab);
    const gr = e.target.closest(".sk-gr");
    if (gr) return set({ ...L, graphic: gr.dataset.g }, true);
    const p = e.target.closest("[data-part]");
    if (p) return (part = p.dataset.part), draw(false);
    const sw = e.target.closest("[data-c]");
    if (sw) return set({ ...L, [part]: sw.dataset.c }, ART_KEYS.has(part));
    if (e.target.closest(".sk-rand")) return set(randomLook(), true);
    if (e.target.closest(".sk-save")) return close(true);
    if (e.target.closest(".sk-cancel")) return close(false);
  });
  pick.addEventListener("input", () => set({ ...L, [part]: pick.value }, false));
  pick.addEventListener("change", () => ART_KEYS.has(part) && thumbs()); // (the thumbnails once a picked colour settles)
  const onKey = (e) => {
    if (root.hidden) return;
    if (e.key === "Escape") e.preventDefault(), e.stopPropagation(), close(false);
    else e.stopPropagation(); // (the game's keys wait while you pick)
  };
  root.addEventListener("keydown", onKey);
  function open() {
    before = L;
    root.hidden = false;
    tab("art");
    draw(true);
    root.querySelector(".sk-gr[aria-pressed=true]")?.focus();
  }
  function close(keep) {
    if (root.hidden) return;
    root.hidden = true;
    if (keep) {
      L = saveLook(L);
      onSave(L);
    } else if (L !== before) set(before);
  }
  return {
    open,
    close: () => close(false),
    get isOpen() { return !root.hidden; },
    get look() { return L; },
    dispose() { root.remove(); },
  };
}
