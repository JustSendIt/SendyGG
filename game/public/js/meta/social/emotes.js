// Emotes: keys 1–6 (the world's controls turn them into the bus's `emote`), or
// the 😀 button and its little wheel (touch, mouse, keyboard). Either way your
// Sendling plays the clip, an emoji pops over your head, and the server tells
// everyone in your instance. The wheel and the keys hold the ones you picked live
// (emote-picks.js, on the launch pad), and change as you pick.
import { did } from "../../engine/did.js";
import { popEmote } from "./players.js";
import { EMOTE } from "./emote-list.js";
import { liveEmotes, onLiveChange } from "./emote-picks.js";

export function createEmotes({ meta, layer, send, onLocalOnly }) {
  const wrap = document.createElement("div");
  wrap.className = "meta-emotes";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "meta-emote-btn";
  btn.textContent = "😀";
  btn.setAttribute("aria-label", "Emotes");
  btn.dataset.tip = "Open the emote wheel";
  btn.setAttribute("aria-expanded", "false");
  const wheel = document.createElement("div");
  wheel.className = "meta-emote-wheel";
  wheel.hidden = true;
  wheel.setAttribute("role", "menu");
  /** The wheel from the live emotes, round it evenly from the top (and the button's tip names them). */
  function fill() {
    const live = liveEmotes();
    btn.setAttribute("data-tip", `Emotes: ${live.map((e) => EMOTE[e].label).join(", ")} (keys 1–${live.length}; pick yours on the launch pad)`);
    wheel.replaceChildren(
      ...live.map((name, i) => {
        const em = EMOTE[name];
        const b = document.createElement("button");
        b.type = "button";
        b.className = "meta-emote-opt";
        b.setAttribute("role", "menuitem");
        b.style.setProperty("--a", `${-90 + (i * 360) / live.length}deg`);
        b.setAttribute("data-tip", `${em.label} (key ${i + 1})`);
        b.setAttribute("aria-label", `${em.label} (key ${i + 1})`);
        b.innerHTML = `<i aria-hidden="true">${em.emoji}</i><small>${em.label}</small>`;
        b.addEventListener("click", () => {
          play(name);
          setOpen(false);
        });
        return b;
      }),
    );
  }
  fill();
  const offLive = onLiveChange(fill);
  wrap.append(wheel, btn);
  layer.append(wrap);

  function setOpen(on, focus = false) {
    wheel.hidden = !on;
    btn.setAttribute("aria-expanded", String(on));
    wrap.classList.toggle("open", on);
    if (on && focus) wheel.querySelector("button")?.focus({ preventScroll: true });
  }
  btn.addEventListener("click", (e) => setOpen(wheel.hidden, e.detail === 0)); // from the keyboard: focus the first emote
  wheel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      btn.focus({ preventScroll: true });
    }
  });
  document.addEventListener("pointerdown", (e) => !wheel.hidden && !wrap.contains(e.target) && setOpen(false), true);

  /** The wheel's way in: the same as pressing the key (world.js plays the clip, the bus carries it). */
  function play(name) {
    meta.avatar.gesture(EMOTE[name]?.clip ?? "Wave");
    meta.bus.emit("emote", { e: name });
  }

  // every emote, from a key or the wheel: the pop, the sit, and the server
  let lastSent = 0;
  const off = meta.bus.on("emote", ({ e }) => {
    if (!EMOTE[e]) return;
    if (e === "sit") meta.avatar.squash(-0.9);
    popEmote(meta.labels, meta.avatar.root, 3.0, e);
    did("emote");
    const now = performance.now();
    if (now - lastSent < 340) return; // the server's own pace is 3 at once, one a second
    lastSent = now;
    if (!send({ t: "emote", e })) onLocalOnly?.();
  });

  return {
    play,
    close: () => setOpen(false),
    dispose() {
      off();
      offLive();
      wrap.remove();
    },
  };
}
