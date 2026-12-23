// The 🌀 Element part of the 🧸 sheet (panel.js): a Sendling's element, the gear it shows, and its skill tree, one
// branch to pick at each tier its level reaches (every 10 levels: contracts/sendlings/ELEMENTS.md). Pure DOM over
// statsOf's element fields (stats.js) and the names, colours and powers in elements.js.
//
//   elementTree(s, { name, canPick, onPick(tier, branch, power), onPreview(tier, branch), set, onWear })
//
// `set` (sendlingElementSetOf: { given }) says whether its holder has its element's eleven pieces, one for every slot
// (ELEMENTS.md "The element sets"): they are wardrobe pieces, worn only if the player puts them on (onWear opens the
// wardrobe), and a worn one shows the gear tier picked here.
//
// A pick is for good, so a branch takes two taps: the first arms it ("tap again"), the second sends it. Pointing at a
// branch shows that tier's gear on the turntable (onPreview; null, null puts its own back).
import { h } from "../../ui.js";
import { ELEMENTS, gearTitle, powerOf } from "./elements.js";
import { SKILLS } from "./stats.js";

export function elementTree(s, { name = "Your Sendling", canPick = false, onPick = null, onPreview = null, set = null, onWear = null } = {}) {
  const E = ELEMENTS[s?.element];
  if (!E) return h("p.dim", "This world has no elements yet.");
  const skill = (b) => SKILLS[E.branches[b].skill];
  const head = h(
    "div.sl-el-head",
    { style: { "--el": E.palette.body, "--el-tip": E.palette.tip } },
    h("span.sl-el-icon", { "aria-hidden": "true" }, E.icon),
    h(
      "span.sl-el-what",
      h("b", `${E.name} · ${gearTitle(s.element, s.gearTier)}`),
      h("small.dim", s.gearTier ? `Gear tier ${s.gearTier}: ${E.lines[s.gearTier]}` : `The plain base set: ${E.lines[0]}. It does nothing until its first upgrade at Lv 10.`),
    ),
  );
  const hint = s.toPick
    ? h("p.sl-el-due", `✨ ${s.toPick === 1 ? "An upgrade" : `${s.toPick} upgrades`} to pick: choose a branch for each tier ${name} has reached. A pick is for good.`)
    : h("small.dim", s.nextTierAt ? `Next upgrade at Lv ${s.nextTierAt}: every 10 levels its ${E.name} gear can grow a tier.` : `Every tier reached: its ${E.name} gear is at the top.`);
  const branches = h(
    "small.dim.sl-el-branches",
    `Two branches: ${E.branches[0].name} hones ${skill(0).icon} ${skill(0).name}, ${E.branches[1].name} hones ${skill(1).icon} ${skill(1).name}. Each picked tier adds 1 to every skill and the tier's number to its branch's skill.`,
  );
  const rows = [];
  for (let t = 1; t <= 9; t++) {
    const picked = Boolean(s.picked?.[t - 1]);
    const took = picked ? s.branch[t - 1] : -1;
    const open = !picked && t <= s.tier;
    const state = picked ? "is-picked" : open ? "is-open" : "is-locked";
    rows.push(
      h(
        `div.sl-tier.${state}`,
        { role: "group", "aria-label": `Tier ${t}, level ${t * 10}` },
        h("span.sl-tier-n", h("b", `Tier ${t}`), h("small", `Lv ${t * 10}`)),
        h("span.sl-tier-name", E.tiers[t]),
        ...[0, 1].map((b) => branchEl(E, s, t, b, { took, open, canPick, onPick, onPreview })),
      ),
    );
  }
  const setLine = set
    ? h(
        "div.sl-el-set",
        h("small", set.given ? `${E.icon} Your ${E.name} set, a piece for every slot, is in your wardrobe. Put on any of it you like: each piece you wear shows ${name}'s gear tier.` : `${E.icon} ${name}'s ${E.name} set, a piece for every slot, is on its way to your wardrobe.`),
        set.given && onWear ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Open the wardrobe: the set's pieces are there with everything else you hold", onclick: onWear }, "👕 Wear the set") : null,
      )
    : null;
  return h("div.sl-el", head, hint, setLine, branches, h("div.sl-tree", { role: "list", "aria-label": `${E.name} skill tree` }, rows));
}

function branchEl(E, s, t, b, { took, open, canPick, onPick, onPreview }) {
  const p = powerOf(s.element, t, b);
  const sk = SKILLS[E.branches[b].skill];
  const on = took === b;
  const cls = on ? ".is-on" : took >= 0 ? ".is-off" : "";
  const kids = [h("b", p.name), h("small", `${E.branches[b].name} · ${sk.icon} ${sk.name} +${t}`)];
  const preview = onPreview ? { onmouseenter: () => onPreview(t, b), onfocus: () => onPreview(t, b), onmouseleave: () => onPreview(null, null), onblur: () => onPreview(null, null) } : {};
  if (!open || !canPick || !onPick) return h(`span.sl-branch${cls}`, { role: "listitem", "data-tip": p.text, "aria-current": on ? "true" : null, tabindex: onPreview ? 0 : null, ...preview }, ...kids);
  let armed = 0;
  const btn = h(
    "button.btn.btn-ghost.sl-branch",
    {
      type: "button",
      role: "listitem",
      "data-fn": "SendlingElementsFacet.sendlingElementPick",
      "data-tip": `${p.text} Tap twice to pick it for good (the other branch of this tier closes).`,
      ...preview,
      onclick: async () => {
        if (Date.now() - armed > 4000) {
          armed = Date.now();
          btn.classList.add("is-armed");
          btn.lastChild.textContent = "Tap again to pick it for good";
          setTimeout(() => {
            if (!btn.isConnected || Date.now() - armed < 4000) return;
            btn.classList.remove("is-armed");
            btn.lastChild.textContent = `${E.branches[b].name} · ${sk.icon} ${sk.name} +${t}`;
          }, 4100);
          return;
        }
        armed = 0;
        btn.disabled = true;
        try {
          await onPick(t, b, p.name);
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      },
    },
    ...kids,
  );
  return btn;
}
