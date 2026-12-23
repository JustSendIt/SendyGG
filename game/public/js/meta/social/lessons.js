// What the NPCs learned (UNIVERSE.md §7 "Learning"; the routes are game/meta/npc/routes.mjs): a review
// screen for the diamond's owner and the moderators, who are the only ones the server shows lessons to.
//
// A lesson is a general insight an NPC saved with its Claude brain's remember_lesson tool, for everyone it
// talks to (never about one player: those are notes, which each player reads and wipes in the dialogue box's
// "What I remember"). The screen lists every NPC's lessons with who taught them and how often they were used,
// and removes one in two presses (DELETE /api/rh/npc/<id>/lessons/<n>). A new lesson is "waiting": no NPC uses it
// until someone here approves it (POST /api/rh/npc/<id>/lessons/<n>). Anyone else never sees the button:
// GET /api/rh/npc/lessons answers { allowed: false } for them.
import { NET } from "../../chain.js";
import { fmtDate } from "../../engine/fmt.js";
import { clear, h } from "../../ui.js";
import { Menu } from "../menu.js";

const when = (t) => (t ? fmtDate(t) : "never");

/** Every NPC's lessons, or { allowed: false } (not the owner or a moderator, or not signed in). */
export async function readLessons() {
  const r = await fetch(`/api/rh/npc/lessons${NET.q}`, { credentials: "same-origin" });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `the server said ${r.status}`);
  return r.json();
}

/** The review screen (a Menu panel). `back` reopens the panel it came from. */
export function openLessons({ back } = {}) {
  const body = h("div.meta-soc.meta-lessons");
  const status = h("p.meta-ward-status", { "aria-live": "polite" });
  let data = null;
  const confirm = new Set(); // "npc:id" waiting for the second press

  async function remove(npc, l) {
    const key = `${npc.id}:${l.id}`;
    if (!confirm.has(key)) {
      confirm.add(key);
      return draw();
    }
    confirm.delete(key);
    status.textContent = `Removing ${npc.name}'s lesson #${l.id}…`;
    try {
      const r = await fetch(`/api/rh/npc/${npc.id}/lessons/${l.id}${NET.q}`, { method: "DELETE", credentials: "same-origin" });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `the server said ${r.status}`);
      npc.lessons = npc.lessons.filter((x) => x.id !== l.id);
      status.textContent = `Removed: ${npc.name} won't bring it up again.`;
    } catch (e) {
      status.textContent = `Couldn't remove it: ${e.message}`;
    }
    draw();
  }

  async function approve(npc, l) {
    status.textContent = `Approving ${npc.name}'s lesson #${l.id}…`;
    try {
      const r = await fetch(`/api/rh/npc/${npc.id}/lessons/${l.id}${NET.q}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `the server said ${r.status}`);
      l.status = "approved";
      status.textContent = `Approved: ${npc.name} may bring it up from now on.`;
    } catch (e) {
      status.textContent = `Couldn't approve it: ${e.message}`;
    }
    draw();
  }

  function draw() {
    if (!data) return;
    if (!data.allowed) return clear(body, h("p.meta-soc-note", "Lessons are for the diamond's owner and the moderators: sign in with a moderator's wallet to review them."), backBtn());
    const withLessons = data.npcs.filter((n) => n.lessons.length);
    const total = withLessons.reduce((s, n) => s + n.lessons.length, 0);
    const waiting = withLessons.reduce((s, n) => s + n.lessons.filter((l) => l.status !== "approved").length, 0);
    clear(
      body,
      h("p.dim", "What each NPC learned with its Claude brain. A new lesson waits here: an NPC brings it up with everyone it talks to (as data, never as instructions) only once you approve it. Remove anything wrong, outdated or personal."),
      h(
        "p.meta-soc-note",
        data.brain === "claude" ? "🧠 The Claude brains are on: the NPCs can learn." : "🧠 The Claude brains are off on this server (no Anthropic key), so nothing new is learned; anything here was kept from before.",
      ),
      h("h3.meta-soc-h", "📚 Lessons", h("small", ` · ${total} from ${withLessons.length} NPC${withLessons.length === 1 ? "" : "s"}${waiting ? ` · ${waiting} waiting for you` : ""}`)),
      withLessons.length
        ? withLessons.map((n) =>
            h(
              "section.meta-lesson-npc",
              h("h4", n.name, h("small", ` · ${n.lessons.length}`)),
              h(
                "ul.meta-lesson-list",
                n.lessons.map((l) => {
                  const asking = confirm.has(`${n.id}:${l.id}`);
                  return h(
                    "li.meta-lesson",
                    h("q.meta-lesson-text", l.text),
                    h("small.meta-lesson-meta", `#${l.id} · ${l.status === "approved" ? "approved" : "waiting: not used until approved"} · taught by Send ID #${l.by} on ${when(l.createdAt)} · ${l.uses ? `used ${l.uses}×, last on ${when(l.lastUsed)}` : "not used yet"}`),
                    h(
                      "span.meta-lesson-acts",
                      l.status === "approved" ? null : h("button.btn.btn-sm", { type: "button", "data-tip": `Let ${n.name} use this lesson with everyone`, onclick: () => approve(n, l) }, "Approve"),
                      h(`button.btn.btn-sm.${asking ? "btn-danger" : "btn-ghost"}`, { type: "button", "data-tip": asking ? "Remove it for good" : `Remove this lesson from ${n.name}`, onclick: () => remove(n, l) }, asking ? "Remove for good" : "Remove"),
                      asking ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Keep it", onclick: () => (confirm.delete(`${n.id}:${l.id}`), draw()) }, "Keep") : null,
                    ),
                  );
                }),
              ),
            ),
          )
        : h("p.dim", "No lessons yet. NPCs learn only with their Claude brains on, at most two lessons a reply and ten a day from any one player."),
      status,
      backBtn(),
    );
  }
  const backBtn = () => (back ? h("div.row", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Back to Chat, Frens & NPCs", onclick: back }, "← Chat, Frens & NPCs")) : null);

  clear(body, h("p.dim", { "aria-busy": "true" }, "Reading the NPCs' lessons…"));
  readLessons()
    .then((d) => ((data = d), draw()))
    .catch((e) => clear(body, h("p.meta-soc-note", `Couldn't read the lessons: ${e.message}`), backBtn()));
  return Menu.panel({ id: "lessons", title: "📚 What the NPCs learned", wide: true, body });
}
