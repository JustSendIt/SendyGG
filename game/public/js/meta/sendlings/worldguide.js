// "Add your own community world" (the owner, 2026-12-06: "have a spot that says Add your own community world and then
// explains and guides them through the process of creating one based on the rules we have established"): a short guide
// over the launch pad, one step at a time, each with where this player stands on it, then what's left, ending in the
// World Kit's editor. A world of your own is for verified SendRH.com members (owner, 2026-12-13): anyone else sees one
// line and one button instead, what's next for them (js/kit/verify.js), and the sandbox to try. The rules are the kit's own (game/KIT.md, meta/kitworlds.mjs KIT, kitcommunity.mjs COMMUNITY,
// kit/format.js LIMITS and slugOf); nothing here sets them.
import { h } from "../../ui.js";
import { trapFocus } from "../../engine/focus.js";
import { RH } from "../../sendrh/rh.js";
import { NET } from "../../net.js";
import { kitWordOf } from "../../routes.js";
import { LIMITS, slugOf } from "../../kit/format.js";
import { verifyStep } from "../../kit/verify.js";

/** The kit's server rules the guide tells (meta/kitworlds.mjs KIT, kitcommunity.mjs COMMUNITY): kept the same by
 *  game/meta/test/worldguide.test.mjs. */
export const RULES = { slots: 3, createsPerDay: 10, publishesPerDay: 10, hideAtReports: 5, communityLevel: 10 };

const q = () => (NET.testnet ? "&net=testnet" : "");
const getKit = async (op) => {
  const r = await fetch(`/api/rh/meta/kit?op=${op}${q()}`, { credentials: "same-origin" }).catch(() => null);
  return r?.ok ? r.json().catch(() => null) : null;
};
const postKit = async (body) => {
  const r = await fetch(`/api/rh/meta/kit?op=${body.op}${q()}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: Boolean(r?.ok), ...j };
};
/** A world in its editor (kit/hub.js openWorld's way: the address, and history.state.kitEdit, which a reload keeps). */
const openEditor = (slug) => {
  history.pushState({ kitEdit: true }, "", `/${kitWordOf(slug)}`);
  dispatchEvent(new Event("routechange"));
};

/**
 * Opens the guide over `host` (the pad's card). `publishOpen`: the server's (op=list); `onEdit()` closes the pad before
 * the editor opens; `onKit()` goes to the World Kit's hub (/worlds).
 */
export async function worldGuide({ host, publishOpen = true, onEdit: toEditor, onKit: toKit }) {
  host.querySelector(".lp-guide")?.remove();
  // (the keyboard stays in the guide while it's over the pad, and is let go however it ends: engine/focus.js)
  let letGo = null;
  const done = () => (letGo?.(), (letGo = null));
  const onEdit = () => (done(), toEditor?.()), onKit = () => (done(), toKit?.());
  const signedIn = RH.account > 0;
  const [mine, comms] = signedIn ? await Promise.all([getKit("mine"), getKit("communities")]) : [null, null];
  const standing = !signedIn ? "guest" : mine ? mine.standing ?? "ok" : "later";
  const close = () => (guide.remove(), done(), host.querySelector(".lp-addworld")?.focus());
  const open = (...inside) => {
    const g = h(
      "div.lp-guide",
      { role: "dialog", "aria-modal": "true", "aria-label": "Add your own community world" }, // (Escape: the pad's own key closes this first)
      h("div.lp-guide-card", h("button.lp-x", { type: "button", "aria-label": "Close the guide", "data-tip": "Close this guide", onclick: close }, "✕"), h("h3", "＋ Add your own community world"), ...inside),
    );
    host.append(g);
    letGo = trapFocus(g, { onEscape: () => close() });
    return g;
  };
  let guide;
  if (standing !== "ok") {
    const sandbox = h("button.btn.btn-ghost.btn-sm.lp-guide-go", { type: "button", "data-tip": "Try building first: it's kept in this browser", onclick: () => (onEdit?.(), openEditor("sandbox")) }, "🧪 Try the sandbox");
    guide = open(verifyStep(standing, () => worldGuide({ host, publishOpen, onEdit, onKit }), { btn: ".btn.btn-primary" }), sandbox);
    guide.querySelector(".kit-verify .btn")?.focus();
    return guide;
  }
  const used = (mine?.worlds ?? []).filter((w) => w.status !== "removed").length;
  const slots = Number(mine?.slots) || RULES.slots;
  const free = used < slots;
  const groups = comms?.communities ?? [];
  const level = Number(comms?.level) || RULES.communityLevel;

  const name = h("input.lp-guide-name", { type: "text", maxLength: LIMITS.name, placeholder: "Your world's name", "aria-label": "Your world's name" });
  const addr = h("small.lp-guide-addr");
  const showAddr = () => {
    const s = slugOf(name.value);
    addr.textContent = s ? `Its address: sendy.gg/${kitWordOf(s)}` : "A name needs at least 3 letters (a–z): they make its address.";
  };
  name.addEventListener("input", showAddr);
  showAddr();

  const mark = (ok, text) => h(`p.lp-guide-you${ok ? ".ok" : ""}`, h("b", { "aria-hidden": "true" }, ok ? "✓" : "○"), " ", text);
  const STEPS = [
    {
      title: "🪐 A free slot",
      say: `A verified SendRH account makes up to ${RULES.slots} worlds, and ${RULES.createsPerDay} new ones a day. To make another when all ${RULES.slots} are used, delete one at the World Kit (/worlds).`,
      you: mark(free, `${used} of ${slots} used${free ? "." : ": delete one to make another."}`),
      done: free,
      left: "Free a slot: delete one of your worlds at /worlds.",
    },
    {
      title: "🏷️ Its name and address",
      say: "Its address is one word: the letters of its name (a–z, 3 to 20 of them) and \"world\". If that's taken, a letter is added (pixelpark → pixelparka). The address never changes after.",
      body: h("div.lp-guide-form", name, addr),
      done: true,
    },
    {
      title: "🛠️ Build it, no code",
      say: `In the editor, inside your world: islands, bridges, pieces of Sendy Universe, characters who talk and a quest loop. Up to ${LIMITS.islands} islands, ${LIMITS.objects} pieces, ${LIMITS.npcs} characters and ${LIMITS.steps} quest steps. Visitors' quest steps are judged by the server, and a community world pays no XP: XP comes from Sendy's own worlds.`,
      done: true,
    },
    {
      title: "📣 Publish it",
      say: `It's private, for you alone, until you publish it; then anyone can visit it from Community Worlds. Up to ${RULES.publishesPerDay} publishes a day. Anyone can report a world: with ${RULES.hideAtReports} open reports it leaves the list until a moderator looks, and the owner or a moderator can take one down.`,
      you: mark(publishOpen, publishOpen ? "Publishing is open." : "Publishing opens soon: until then worlds stay private."),
      done: publishOpen,
      left: "Wait for publishing to open (your world stays saved, private).",
    },
    {
      title: "👥 Or with your community",
      say: `A SendRH community that's live and at level ${level} opens one world of its own: its founder opens it (or a moderator), and its verified members build it together, with every edit kept. This one is optional.`,
      you: groups.length
        ? h("div", ...groups.map((c) => mark(c.eligible, `Community #${c.community}: level ${c.level} of ${level}${c.live ? "" : ", not live yet"}${c.founder ? " · you founded it" : ""}${c.world ? " · its world is open" : c.eligible ? (c.founder ? " · you can open its world at /worlds" : " · its founder can open its world") : ""}`)))
        : mark(false, "You're not in a community yet: join one in the Community Halls."),
      done: true,
    },
  ];

  let at = 0;
  const box = h("div.lp-guide-step");
  const dots = h("div.lp-guide-dots", { "aria-hidden": "true" });
  const back = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Go back one step", onclick: () => show(at - 1) }, "◀ Back");
  const next = h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Go on to the next step", onclick: () => show(at + 1) }, "Next ▶");
  const out = h("p.lp-guide-out", { role: "status" });
  const go = async () => {
    if (!free) return onKit?.();
    out.textContent = "Making it…";
    const r = await postKit({ op: "create", name: name.value.trim() || "My world" });
    if (r.needVerify) return void (guide.remove(), done(), worldGuide({ host, publishOpen, onEdit, onKit })); // (no longer verified: what's next)
    if (!r.ok) return void (out.textContent = r.error ?? "Couldn't make it just now.");
    onEdit?.();
    openEditor(r.slug);
  };
  const finish = () => {
    const left = STEPS.filter((s) => !s.done && s.left).map((s) => s.left);
    const label = free ? "🛠️ Make it and open the editor" : "🛠️ Open the World Kit";
    return h(
      "div.lp-guide-step",
      h("h4", "✅ What's left"),
      left.length ? h("ul.lp-guide-left", left.map((t) => h("li", t))) : h("p", "Nothing: name it and make it."),
      free ? h("div.lp-guide-form", name, addr) : null,
      h("button.btn.btn-primary.lp-guide-go", { type: "button", "data-tip": free ? "Make your community world and open its editor" : "Open the World Kit to build your world", onclick: go }, label),
      out,
    );
  };
  function show(i) {
    at = Math.max(0, Math.min(STEPS.length, i));
    const s = STEPS[at];
    box.replaceChildren(...(s ? [h("h4", s.title), h("p", s.say), s.you, s.body].filter(Boolean) : [finish()]));
    dots.replaceChildren(...[...STEPS, null].map((_, k) => h(`i${k === at ? ".on" : ""}`)));
    back.disabled = at === 0;
    next.hidden = at === STEPS.length;
    (s?.body ? name : box.querySelector("button") ?? next).focus?.();
  }
  guide = open(dots, box, h("div.lp-guide-nav", back, next));
  show(0);
  return guide;
}
