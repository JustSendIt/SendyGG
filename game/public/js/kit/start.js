// Starting a world (game/KIT.md "Describe your world"): a new world (or the World tab's "✨ Describe it again") offers
// two choices. "Describe it": one box and Done; the server drafts the world (meta/kitbrain.mjs: Claude's plan held to
// the kit's real pieces, or the template builder), it comes back through format.js normalise, and the editor applies
// it as one change (Undo takes it back) and shows it from above. "Start blank": the world as it is. Either way the
// walkthrough (survey.js) and Ask Sendy (helper.js) are a tap away. If the server can't be reached, the template
// builder runs right here (draft.js), so Describe it always works.
import { DRAFT, draftWorld, keywordPlan, seedOf } from "./draft.js";
import { el } from "./ui.js";

export const EXAMPLES = [
  "a snowy castle on a lake with a market and fireworks at night",
  "a tropical beach with palm trees, dolphins, a lighthouse and jet skis",
  "a glowing crystal garden in space with a disco and neon lights",
  "a cozy farm village with flowers, ducks and a hill to ride bikes on",
];
const SEEN = "kit.started.";
const DRAFTED = "kit.drafted."; // the name the last draft gave a world (a name the player typed is theirs: kept)
const store = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch {}
  return null;
};
/** Whether a world is still the new world it was made as (blankWorld or the sandbox's): only its board and guide. */
export function isFresh(doc) {
  return doc.islands.length === 1 && doc.islands[0].id === "home" && doc.objects.length === 1 && doc.objects[0].id === "welcome" && doc.npcs.length <= 1 && (doc.npcs[0]?.id ?? "guide") === "guide";
}
export const started = (slug) => {
  try {
    return localStorage.getItem(SEEN + slug) === "1";
  } catch {
    return false;
  }
};
const markStarted = (slug) => {
  try {
    localStorage.setItem(SEEN + slug, "1");
  } catch {}
};

/** What a draft holds, in a sentence. */
function summary(doc) {
  const n = (k) => doc.objects.filter((o) => k(o)).length;
  const b = n((o) => (o.kind === "kit" || o.kind === "building") && o.label && o.ref !== "welcomeboard");
  const nat = n((o) => o.kind === "nature");
  const fun = n((o) => o.kind === "quirk" || o.kind === "vehicle");
  const st = doc.loop.steps.length;
  const parts = [`${b} building${b === 1 ? "" : "s"}`, nat ? `${nat} bits of nature` : null, fun ? `${fun} quirks and rides` : null, `${doc.npcs.length} character${doc.npcs.length === 1 ? "" : "s"}`, `${/^(8|11|18)\b/.test(String(st)) ? "an" : "a"} ${st}-step quest`].filter(Boolean);
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

/**
 * The chooser. `editor`: editor.js's api (apply, doc, notice, survey, ask, reset). `again`: from the World tab (the
 * world isn't new: only Describe it, and its words replace what's there, as one change Undo takes back).
 */
export function openStart({ kit, editor, spec, again = false }) {
  const ui = kit.ui;
  let busy = false;
  const s = ui.sheet({
    kicker: again ? "Describe it again" : "A new world",
    title: again ? "Describe a new start" : "How do you want to start?",
    text: again ? "Say what you'd like and Sendy drafts the whole world again. It replaces what's here: Undo brings this one back." : "",
    buttons: [],
    cls: "is-start",
    onClose: () => !again && markStarted(spec.slug ?? "sandbox"),
  });
  const box = el("textarea.kit-start-text");
  box.maxLength = DRAFT.text;
  box.rows = 3;
  box.placeholder = `For example: ${EXAMPLES[0]}`;
  box.setAttribute("aria-label", "Describe your world");
  const count = el("small.kit-start-count", `0 / ${DRAFT.text}`);
  const out = el("p.kit-start-out");
  out.setAttribute("role", "status");
  box.addEventListener("input", () => (count.textContent = `${[...box.value].length} / ${DRAFT.text}`));
  box.addEventListener("keydown", (e) => {
    e.stopPropagation(); // (typing here never moves your Sendling or the editor)
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), done.click());
  });
  const chips = el("div.kit-start-chips");
  for (const e of EXAMPLES) {
    const c = el("button.kit-chip", e);
    c.type = "button";
    c.onclick = () => ((box.value = e), box.dispatchEvent(new Event("input")), box.focus());
    chips.append(c);
  }
  const done = el("button.kit-btn.is-primary", "✨ Done: draft my world");
  done.type = "button";
  const blank = el("button.kit-btn", again ? "Keep what's here" : "Start blank");
  blank.type = "button";
  // (Done right under the box, where the eye is; the examples after it)
  const describe = el("section.kit-start-card", null, [el("h4", "✨ Describe it"), el("p", "Say what you want in a few words: the land, the buildings, the mood. Sendy drafts the whole world, and you can change everything after."), box, el("div.kit-start-go", null, [count, done]), out, el("small.kit-start-try", "Or tap an example:"), chips]);
  const plain = el("section.kit-start-card", null, [el("h4", again ? "Or keep it" : "▢ Start blank"), el("p", again ? "Close this and nothing changes." : "One island, a welcome board and a guide: build it all yourself."), el("div.kit-sheet-buttons", null, [blank])]);
  s.body.append(describe, plain);
  box.focus({ preventScroll: true });

  blank.onclick = () => {
    if (busy) return;
    s.close();
    if (!again)
      editor.notice({
        text: "A blank world: add pieces from the palette, or let Sendy walk you through every part.",
        buttons: [{ label: "🧭 Walk me through it", run: () => editor.survey(0) }, { label: "💬 Ask Sendy", run: () => editor.ask() }],
      });
  };
  done.onclick = async () => {
    const words = box.value.trim();
    if (busy) return;
    if (!words) return void ((out.textContent = "Describe your world first (or tap an example)."), box.focus());
    busy = true;
    done.disabled = blank.disabled = true;
    done.textContent = "Sendy is drafting…";
    out.textContent = "";
    const r = await draft(words);
    busy = false;
    done.disabled = blank.disabled = false;
    done.textContent = "✨ Done: draft my world";
    if (!r.ok) return void (out.textContent = r.error);
    // the draft, as one change: its name unless the world has a name its player gave it (not the one it was made
    // with, nor the last draft's)
    const now = editor.doc;
    const next = { ...r.doc, slug: now.slug };
    const key = DRAFTED + (spec.slug ?? "sandbox");
    if (!/^(my world|sandbox)$/i.test(now.name) && now.name !== store(key)) next.name = now.name;
    store(key, next.name);
    if (now.diamond) next.diamond = now.diamond; // (a world's diamond lives on a chain: a draft never drops it)
    markStarted(spec.slug ?? "sandbox");
    s.close();
    await editor.apply(next);
    editor.reset();
    editor.notice({
      title: `✨ Your draft: ${next.name}`,
      // (short: the editor's room is the world's; why the template builder made it is Ask Sendy's to say)
      text: `${summary(r.doc)} ${r.brain === "claude" ? "Drafted by Sendy." : r.reason === "guest" ? "Made by the template builder (with a Send ID, Sendy's full brain drafts it)." : "Made by the template builder."} Undo takes it back.`,
      buttons: [{ label: "🧭 Walk me through it", primary: true, run: () => editor.survey(0) }, { label: "💬 Ask Sendy", run: () => editor.ask() }],
    });
  };
}

/** The server's draft, or (the server out of reach) the template builder's, made here. → { ok, doc, brain, note } | { ok: false, error } */
async function draft(words) {
  const { kitPost } = await import("./editor.js");
  const r = await kitPost({ op: "draft", text: words });
  if (r.ok && r.doc) return { ok: true, doc: r.doc, brain: r.brain, reason: r.reason ?? null };
  if (r.status === 0 || r.status >= 500) {
    const { doc } = draftWorld(keywordPlan(words), seedOf(words.toLowerCase()));
    return { ok: true, doc, brain: "keywords", reason: "offline" };
  }
  return { ok: false, error: r.error ?? "That didn't work: try again." };
}
