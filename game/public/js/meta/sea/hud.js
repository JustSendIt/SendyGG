// The dolphins on the HUD (UNIVERSE.md §4 "The sea"): a 🐬 button while you swim (call the dolphins, or dismiss them
// while they help you), and the pod's question when it swims up on its own: yes please (3× speed) or no thanks (Y / N
// on a keyboard). What they say as they come and go is a toast. The Menu's 🌊 The Sea has the same controls. Never on a
// jet ski: the dolphins keep clear of riders, and the button (Call back, as they swim off) would take you off the ski.
import { toast } from "../../ui.js";
import { showsButton } from "./dolphins.js";

/**
 * @param o.layer    the world's HUD layer
 * @param o.help     sea/dolphins.js createDolphinHelp()
 * @param o.call     () => calls them (from the Menu too: off land, it dives you in first)
 * @param o.swimming () => true while you're in the water
 * @param o.riding   () => true while you're on a jet ski (no 🐬 button then)
 */
export function createDolphinHud({ layer, help, call, swimming, riding = () => false }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.tip = "Call the dolphins to help you swim (Y)";
  btn.className = "meta-dolphin-btn";
  btn.hidden = true;
  // (each press lets go of the focus after: Space, which swims you up, would press it again)
  btn.addEventListener("click", (e) => (help.helping || help.state === "coming" ? help.dismiss() : call(), e.currentTarget.blur()));
  const card = document.createElement("div");
  card.className = "meta-dolphin-ask";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "The dolphins are offering to help");
  card.hidden = true;
  card.innerHTML = `<p><span aria-hidden="true">🐬</span> <b>A pod of dolphins</b> swims up. Want a hand? They'll speed you along at <b>3×</b>.</p><div class="meta-dolphin-row"><button type="button" class="btn btn-primary btn-sm" data-yes data-tip="Let the dolphins speed you along (Y)">🐬 Yes, help me <kbd>Y</kbd></button><button type="button" class="btn btn-ghost btn-sm" data-no data-tip="Send the dolphins away (N)">No thanks <kbd>N</kbd></button></div>`;
  card.querySelector("[data-yes]").addEventListener("click", (e) => (help.accept(), e.currentTarget.blur()));
  card.querySelector("[data-no]").addEventListener("click", (e) => (help.decline(), e.currentTarget.blur()));
  layer.append(card, btn);
  const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const onKey = (e) => {
    if (!help.asking || e.repeat || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "KeyY") (help.accept(), e.preventDefault());
    else if (e.code === "KeyN") (help.decline(), e.preventDefault());
  };
  addEventListener("keydown", onKey);

  const H = { shown: null, label: "", ask: null };
  const SAY = {
    come: "🐬 A pod of dolphins is swimming your way…",
    called: "🐬 Calling the dolphins: here they come!",
    help: "🐬 The dolphins have you: 3× speed! Tap 🐬 to send them off.",
    declined: "🐬 No worries. They'll be around: call them any time with 🐬.",
    dismissed: "🐬 Off they go. Call them back any time with 🐬.",
    timeout: "🐬 The dolphins swim off. Call them any time with 🐬.",
    out: "🐬 The dolphins swim off.",
  };
  return {
    /** Each frame, with that frame's events from help.step(). */
    update(events) {
      for (const ev of events) {
        if (ev.type === "come") toast(ev.called ? SAY.called : SAY.come, { kind: "good", ms: 2600 });
        else if (ev.type === "help") toast(SAY.help, { kind: "good", ms: 3800 });
        else if (ev.type === "bye") toast(SAY[ev.why] ?? SAY.out, { kind: "good", ms: 3200 });
      }
      const show = showsButton({ swimming: swimming(), riding: riding(), near: help.near });
      if (show !== H.shown) btn.hidden = !(H.shown = show);
      const label = help.helping ? "🐬 Dismiss" : help.state === "coming" ? "🐬 Coming…" : help.state === "leaving" ? "🐬 Call back" : "🐬 Dolphins";
      if (label !== H.label) {
        H.label = label;
        btn.textContent = label;
        btn.dataset.state = help.state;
        btn.dataset.tip = help.helping ? "Send the dolphins away" : "Call the dolphins to help you swim";
        btn.setAttribute("aria-label", help.helping ? "Dismiss the dolphins" : "Call the dolphins to help you swim (3× speed)");
        btn.dataset.tip = help.helping ? "Send the dolphins off (call them back any time)" : "Call the dolphins: they'll speed you along at 3×";
      }
      if (help.asking !== H.ask) {
        H.ask = help.asking;
        card.hidden = !help.asking; // (never focused: Space, which swims you up, would press it)
      }
    },
    dispose() {
      removeEventListener("keydown", onKey);
      btn.remove();
      card.remove();
    },
  };
}
