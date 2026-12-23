// The Menu's Quirk Hunt card (quirk-hunt.js; UNIVERSE.md §9: Menu → Quirk Hunt): every quirk on the main islands,
// found or not, how many so far, a hint for each one still hiding (its island and a riddle, never the spot), a Go
// button for the ones you've found, and the Quirk Hunter badge once you've found them all. Your Glitch-a-Mole best
// and honks; the Duck Hat, once Quackers has given it to you.
import { h } from "../../ui.js";
import { Menu } from "../menu.js";
import { REGIONS } from "../../engine/locations.js";
import { HUNT, HUNT_ALL_XP, HUNT_XP, huntPlan } from "./quirk-hunt.js";
import { districtName } from "../worlds.js";
import { KINDS } from "./quirk-words.js";

export function openQuirks(api) {
  const st = api.store();
  const got = st.hunt ?? {};
  const n = HUNT.filter((x) => got[x.kind]).length, total = HUNT.length, done = n === total;
  let panel = null;
  const go = (inst) => {
    panel?.close(true);
    setTimeout(() => api.visit(inst.q), 60);
  };
  const instOf = (kind) => api.instances.find((i) => i.q.hunt && i.q.kind === kind) ?? null;
  // the found first (so the card opens on what's left to find below them), each in the hunt's own order
  const spots = huntPlan(window.meta?.layout).spots; // (this world's: in Sendy Universe each quirk's district)
  const order = [...spots].sort((a, b) => Number(!got[a.kind]) - Number(!got[b.kind]));
  const rows = order.map((x) => {
    const K = KINDS[x.kind], found = Boolean(got[x.kind]);
    const inst = found ? instOf(x.kind) : null;
    const where = x.region ? REGIONS[x.region]?.name ?? districtName(x.region) ?? x.region : "Anywhere";
    return h(
      `li.quirk-row${found ? ".is-found" : ".is-hidden"}`,
      { "data-quirk": x.kind },
      h("span.quirk-row-icon", { "aria-hidden": "true" }, found ? K.icon : "❔"),
      h(
        "span.quirk-row-txt",
        h("b", found ? K.name : "Still hiding", found ? h("span.quirk-tick", { "aria-label": "found" }, " ✓") : null),
        h("small.quirk-row-meta", found ? `${where} · found` : `${where} · +${HUNT_XP} XP`),
        h("small", found ? K.blurb : x.hint),
      ),
      inst ? h("button.btn.btn-ghost.btn-sm.quirk-go", { type: "button", "data-quirk": x.kind, "data-tip": `Go to the ${K.name}`, "aria-label": `Go to the ${K.name}`, onclick: () => go(inst) }, "⤳ Go") : null,
    );
  });
  const extras = [];
  if (st.mole) extras.push(h("span.chip", `🔨 Glitch-a-Mole best: ${st.mole}`));
  if (st.honks) extras.push(h("span.chip", `🦆 Quackers found: ${st.honks}${st.duckHat ? "" : ` of 5 for the Duck Hat`}`));
  if (st.duckHat)
    extras.push(
      h(
        "button.btn.btn-gold.btn-sm.quirk-duckhat",
        {
          type: "button",
          "aria-pressed": String(Boolean(st.wearDuck)),
          "data-tip": "Your Duck Hat, earned from Quackers: players near you see it",
          onclick: (e) => {
            const on = !st.wearDuck;
            api.setDuckHat(on);
            e.currentTarget.setAttribute("aria-pressed", String(on));
            e.currentTarget.textContent = on ? "🦆 Take off the Duck Hat" : "🦆 Wear the Duck Hat";
          },
        },
        st.wearDuck ? "🦆 Take off the Duck Hat" : "🦆 Wear the Duck Hat",
      ),
    );
  panel = Menu.panel({
    id: "quirks",
    title: "🎪 Quirk Hunt",
    body: [
      h("p.quirk-lede", `One of each quirk is hiding on the main islands. Find one, walk up and press E (or tap Act) to use it: the first time is +${HUNT_XP} game XP toward your level, and finding all ${total} is +${HUNT_ALL_XP} more and the Quirk Hunter badge. No Send Power, nothing on-chain.`),
      h(
        "div.quirk-progress",
        { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(total), "aria-valuenow": String(n), "aria-label": "Quirks found" },
        h("b.quirk-count", `${n} of ${total} found`),
        h("span.quirk-bar", h("span.quirk-bar-fill", { style: `width:${Math.round((100 * n) / total)}%` })),
      ),
      done ? h("div.quirk-badge", h("span.quirk-badge-icon", { "aria-hidden": "true" }, "🏅"), h("span", h("b", "Quirk Hunter"), h("small", "You found every quirk in the world."))) : null,
      extras.length ? h("div.row.wrap.quirk-extras", extras) : null,
      h("ul.quirk-list", rows),
    ],
  });
  return panel;
}
