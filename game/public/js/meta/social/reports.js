// Players' reports of other players (game/meta/reports.mjs): a review screen for the diamond's owner and the
// moderators, who are the only ones the server shows reports to (GET /api/rh/meta/reports answers { allowed: false }
// for anyone else, so nobody else ever sees the button).
//
// A report is who reported, who was reported, why (abuse, spam, cheat, other) and the reported player's last chat
// lines at that moment. Nothing happens to anyone by itself: read the lines, then mute the player from chat
// (/mute #<Send ID> <minutes>, as ever) or close the report. Reports are deleted after 30 days.
import { NET } from "../../chain.js";
import { clear, h } from "../../ui.js";
import { Menu } from "../menu.js";

const when = (t) => (t ? new Date(Number(t)).toLocaleString("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const WHY = { abuse: "Abuse", spam: "Spam", cheat: "Cheating", other: "Something else" };

/** The open reports, or { allowed: false } (not the owner or a moderator, or not signed in). */
export async function readReports() {
  const r = await fetch(`/api/rh/meta/reports${NET.q}`, { credentials: "same-origin" });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `the server said ${r.status}`);
  return r.json();
}

/** The review screen (a Menu panel). `back` reopens the panel it came from; `mute(sendId, minutes)` sends the chat's /mute (true when it went). */
export function openReports({ back, mute } = {}) {
  const body = h("div.meta-soc.meta-lessons");
  const status = h("p.meta-ward-status", { "aria-live": "polite" });
  let data = null;

  async function close(r) {
    status.textContent = `Closing report #${r.id}…`;
    try {
      const res = await fetch(`/api/rh/meta/reports/${r.id}${NET.q}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "done" }) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `the server said ${res.status}`);
      data.reports = data.reports.filter((x) => x.id !== r.id);
      status.textContent = `Closed report #${r.id}.`;
    } catch (e) {
      status.textContent = `Couldn't close it: ${e.message}`;
    }
    draw();
  }

  function draw() {
    if (!data) return;
    if (!data.allowed) return clear(body, h("p.meta-soc-note", "Reports are for the diamond's owner and the moderators: sign in with a moderator's wallet to review them."), backBtn());
    clear(
      body,
      h("p.dim", `What players reported, newest first, with the reported player's last chat lines. Nothing is done to anyone by itself: mute a player from chat with /mute #<Send ID> <minutes>, or close the report. Reports are deleted after ${data.keepDays ?? 30} days.`),
      h("h3.meta-soc-h", "🚩 Reports", h("small", ` · ${data.reports.length} open`)),
      data.reports.length
        ? h(
            "ul.meta-lesson-list",
            data.reports.map((r) =>
              h(
                "li.meta-lesson",
                h("strong", `${r.reportedName ?? `Send ID #${r.reported}`}`, h("small", ` · Send ID #${r.reported} · ${WHY[r.why] ?? r.why}${r.n > 1 ? ` · reported ${r.n}× by the same player` : ""}`)),
                r.lines.length ? h("ul.meta-report-lines", r.lines.map((l) => h("li", h("small", `${when(l.at)} `), h("q.meta-lesson-text", l.text)))) : h("p.dim", "They had said nothing in chat in the ten minutes before."),
                h("small.meta-lesson-meta", `#${r.id} · reported by ${r.reporterName ?? `Send ID #${r.reporter}`} on ${when(r.at)}${r.mutedUntil > Date.now() ? ` · muted until ${when(r.mutedUntil)}` : ""}`),
                h(
                  "span.meta-lesson-acts",
                  mute ? h("button.btn.btn-sm", { type: "button", "data-tip": "Mute this player in chat for an hour (the chat's /mute; /unmute undoes it)", onclick: () => (status.textContent = mute(r.reported, 60) ? `Asked to mute Send ID #${r.reported} for an hour: the chat says when it is done.` : "The world isn't connected right now: nothing was sent.") }, "Mute 1 hour") : null,
                  h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Nothing more to do: take it off the list", onclick: () => close(r) }, "Close"),
                ),
              ),
            ),
          )
        : h("p.dim", "No open reports."),
      status,
      backBtn(),
    );
  }
  const backBtn = () => (back ? h("div.row", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Back to Chat, Frens & NPCs", onclick: back }, "← Chat, Frens & NPCs")) : null);

  clear(body, h("p.dim", { "aria-busy": "true" }, "Reading the reports…"));
  readReports()
    .then((d) => ((data = d), draw()))
    .catch((e) => clear(body, h("p.meta-soc-note", `Couldn't read the reports: ${e.message}`), backBtn()));
  return Menu.panel({ id: "reports", title: "🚩 Players' reports", wide: true, body });
}
