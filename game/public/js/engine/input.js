// Controls beyond the mouse: keyboard shortcuts (M back to the world or map,
// J journal, Q go to the objective, Esc back, or the Menu when there's nowhere
// to go back to) and a gamepad (stick or d-pad moves the focus to the nearest
// control in that direction, A presses, B goes back, Y goes to the objective,
// Start opens the Menu). While the 3D world has the controls (meta/controls.js)
// its own handlers take the world's keys and the pad.
import { SFX } from "../sfx.js";
import { closeSheet, goObjective, isSheetOpen, openSheet } from "./hud.js";
import { Loop } from "./loop.js";
import { homeHash, padOwner } from "../meta/door.js";
import { Menu } from "../meta/menu.js";
import { go, here } from "../nav.js";

const typing = (t) => t?.closest?.("input, textarea, select, [contenteditable]");
const overlay = () => document.querySelector(".dlg, .fx-reveal, .modal, .title-screen, .portal-card:not([hidden]), .stop-card:not([hidden])"); // (a portal's card, a ride's stops: their own Esc)

/** Esc / B: close the topmost thing, else leave the building for the front door (the 3D world or the map), else the Menu. */
function back() {
  if (overlay()) return false; // those handle their own Esc
  if (Menu.isOpen()) return Menu.close();
  if (Menu.closePanel()) return true;
  if (isSheetOpen()) return closeSheet();
  if (/^(loc|about)\b/.test(here() ?? "")) {
    go(homeHash());
    return true;
  }
  Menu.open();
  return true;
}

export function initInput() {
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    if (e.key === "Escape") {
      if (back()) e.preventDefault();
      return;
    }
    if (overlay()) return;
    const k = e.key.toLowerCase();
    if (k === "m") go(homeHash());
    else if (k === "j") openSheet("journal");
    else if (k === "q") goObjective();
    else return;
    e.preventDefault();
  });
  addEventListener("gamepadconnected", () => {
    document.documentElement.classList.add("pad");
    SFX.play("notify");
  });
  let prev = [];
  let repeatAt = 0;
  Loop.on(() => {
    if (padOwner.taken()) {
      prev = []; // the 3D world has the pad (meta/controls.js)
      return;
    }
    const pads = navigator.getGamepads?.() ?? [];
    const pad = [...pads].find(Boolean);
    if (!pad) return;
    const now = performance.now();
    const b = pad.buttons.map((x) => x.pressed);
    const edge = (i) => b[i] && !prev[i];
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    let dir = null;
    if (b[12] || ay < -0.6) dir = "up";
    else if (b[13] || ay > 0.6) dir = "down";
    else if (b[14] || ax < -0.6) dir = "left";
    else if (b[15] || ax > 0.6) dir = "right";
    if (dir && now >= repeatAt) {
      move(dir);
      repeatAt = now + (repeatAt && now - repeatAt < 60 ? 110 : 260);
    }
    if (!dir) repeatAt = 0;
    if (edge(0)) press();
    if (edge(1)) {
      const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
      (document.activeElement ?? document.body).dispatchEvent(esc);
      if (!esc.defaultPrevented) back();
    }
    if (edge(3)) goObjective();
    if (edge(9)) Menu.toggle();
    prev = b;
  });
}

function press() {
  const el = document.activeElement;
  if (el && el !== document.body) {
    el.click();
    return;
  }
  // nothing focused: the dialogue's Next, a reveal, or the first control
  const target = document.querySelector(".dlg .dlg-next, .fx-reveal, .title-screen .btn-primary");
  if (target) target.click();
  else move("down");
}

const FOCUSABLE = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex='-1'])";

/** Moves the focus to the nearest visible control in a direction. */
function move(dir) {
  const scope = overlay() ?? document.querySelector(".sheet.open") ?? document;
  const all = [...scope.querySelectorAll(FOCUSABLE)].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  });
  if (!all.length) return;
  const cur = document.activeElement;
  if (!cur || cur === document.body || !all.includes(cur)) {
    all[0].focus();
    return;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const r = e.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - ax;
    const dy = y - ay;
    const along = dir === "up" ? -dy : dir === "down" ? dy : dir === "left" ? -dx : dx;
    if (along <= 4) continue;
    const across = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  if (best) {
    best.focus();
    best.scrollIntoView({ block: "nearest", inline: "nearest" });
    SFX.play("hover");
  } else if (scope === document && (dir === "down" || dir === "up")) {
    scrollBy({ top: dir === "down" ? 240 : -240 });
  }
}
