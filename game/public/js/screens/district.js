// Shared layout for a district screen: its modules (all of them in the Send
// diamond: the world is built before anyone plays), each module's curated
// panel when one exists, and the Workshop forms for every function as the
// fallback, so every feature has a way to be used.
import { C, spaced } from "../chain.js";
import { G, fnId } from "../game.js";
import { P, mastered } from "../state.js";
import { btn, clear, h } from "../ui.js";
import { errorBox } from "../engine/oops.js";
import { go } from "../nav.js";

let switchTo = null;
/** Switches the open district screen to module `id` (panels use it to send the player on). */
export function showModule(id) {
  if (G.scenes) go(`loc/${id}`);
  else switchTo?.(id);
}

/**
 * @param group   "Kingdoms" | "Send Farms"
 * @param panels  { [moduleId]: (root) => void } curated UIs
 */
export function renderDistrict(root, { group, emoji, title, intro, panels = {}, header }) {
  const mods = C.world.modules.filter((m) => m.group === group);
  const open = mods.filter((m) => P.world.modules[m.id]);
  root.append(h("h1.section-title", `${emoji} ${title}`), h("p.section-sub", intro));
  if (!G.diamond || !open.length) {
    root.append(h("div.msg.warn", h("h4", "The world isn't here yet"), "This chain has no Send world loaded. It is built before anyone plays; reload once it is."));
    return;
  }
  if (header) root.append(header());
  const nav = h("div.row", { style: { marginBottom: "1rem", gap: "0.4rem" } });
  const body = h("div.stack");
  root.append(nav, body);
  let current = sessionStorage.getItem(`district.${group}`) ?? open[0].id;
  if (!open.some((m) => m.id === current)) current = open[0].id;
  const drawNav = () =>
    clear(
      nav,
      open.map((m) => {
        const fns = m.facets.flatMap((f) => (C.ifaces[f] ? C.ifaces[f].fragments.filter((x) => x.type === "function").map((x) => x.name).map((n) => fnId(f, n)) : []));
        const done = fns.filter(mastered).length;
        return h("button.chip.btnlike", { type: "button", "aria-pressed": String(m.id === current), "data-tip": m.summary, onclick: () => show(m.id) }, m.title, ` ${done}/${fns.length}`);
      }),
    );
  const show = (id) => {
    if (!open.some((m) => m.id === id)) return;
    current = id;
    try {
      sessionStorage.setItem(`district.${group}`, id);
    } catch {}
    drawNav();
    const mod = open.find((m) => m.id === id);
    G.refreshers.clear();
    G.refreshers.add(drawNav); // the mastered counts move with every action
    clear(body);
    scrollTo({ top: 0 });
    if (panels[id]) {
      try {
        panels[id](body, mod);
      } catch (e) {
        console.error(e);
        body.append(errorBox("This panel didn't load", "Try again in a moment.", { detail: e?.message ?? e, retry: () => show(id) }));
      }
    }
    body.append(
      h(
        "div.card.flat",
        h("div.card-h", h("span.emoji", "🛠️"), h("h3", `Every ${mod.title} function`)),
        h("p.dim", `${mod.summary} Facets: ${mod.facets.map(spaced).join(", ")}.`),
        btn("Open in the Workshop →", "Every function of this module, with a form for each", () => (go(`workshop/${mod.id}`)), { kind: "ghost" }),
      ),
    );
  };
  switchTo = show;
  show(current);
}
