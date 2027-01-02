// Skating with others (the park's and the island's 👥 Frens button): who's in your room, each one's board; a party by
// code (make one, or join a friend's), and the host's timed session (every line each skater lands counts, the highest
// total wins); the best lines of every Send ID (the skate server's board). Talks through skate/net.js.
import { escCode as esc } from "../../helpers.js";
import { deckPreview } from "./scene.js";

const CSS = `
.sk-sess{position:fixed;inset:0;z-index:88;display:flex;align-items:center;justify-content:center;background:rgba(10,6,22,.55)}
.sk-sess[hidden]{display:none}
.sk-sess .sk-panel{background:#1f1238;border:2px solid #9ee81f;border-radius:16px;padding:14px;display:grid;gap:10px;width:min(380px,94vw);max-height:calc(100dvh - 16px);overflow:hidden;color:#f4f6f0}
.sk-sess .sk-col{display:grid;gap:8px;align-content:start;min-width:0}
.sk-sess .sk-cols{display:grid;gap:10px}
@media (min-width:600px) and (max-height:560px),(min-width:760px){.sk-sess .sk-panel{width:min(720px,94vw)}.sk-sess .sk-cols{grid-template-columns:1fr 1fr;gap:18px}}
.sk-sess h2{margin:0;font-size:max(var(--text-floor),18px);color:#c6f000}
.sk-sess h3{margin:4px 0 0;font-size:max(var(--text-floor),14px);color:#00e5ff}
.sk-sess .sk-code{font-size:max(var(--text-floor),26px);font-weight:900;letter-spacing:4px;color:#ffb340}
.sk-sess .sk-who{display:grid;gap:4px;margin:0;padding:0;list-style:none}
.sk-sess .sk-who li{display:flex;align-items:center;gap:8px;font-weight:700}
.sk-sess .sk-who canvas{width:11px;height:39px;flex:none}
.sk-sess .sk-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.sk-sess button{min-height:44px;border-radius:10px;border:2px solid rgba(158,232,31,.6);background:#2a1a4a;color:#f4f6f0;font:inherit;font-weight:800;padding:8px 12px;cursor:pointer}
.sk-sess button:focus-visible,.sk-sess input:focus-visible,.sk-sess select:focus-visible{outline:3px solid #00e5ff;outline-offset:2px}
.sk-sess input,.sk-sess select{min-height:44px;border-radius:10px;border:2px solid rgba(158,232,31,.6);background:#140b26;color:#f4f6f0;font:inherit;font-weight:800;font-size:max(var(--text-floor),var(--field-floor,0px),1em);padding:7px 10px}
.sk-sess input{width:8.5em;text-transform:uppercase;letter-spacing:2px}
.sk-sess .sk-best{margin:0;padding-left:20px;display:grid;gap:3px;font-size:max(var(--text-floor),13px)}
.sk-sess .sk-best b{color:#ffb340}
.sk-sess .sk-note{font-size:max(var(--text-floor),13px);color:#cfd3c8;margin:0}
`;

/** o: { net (skate/net.js, or null while it opens), toast(text) } → { open(), close(), update(room), board(rows), ended(result), dispose() } */
export function createSessionPanel({ getNet, toast }) {
  if (!document.getElementById("sk-sess-css")) document.head.append(Object.assign(document.createElement("style"), { id: "sk-sess-css", textContent: CSS }));
  const el = document.createElement("div");
  el.className = "sk-sess";
  el.hidden = true;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Skate with Frens");
  document.body.append(el);
  let rows = null, last = null;

  function draw() {
    const net = getNet(), room = net?.room;
    if (!net || !room) {
      el.innerHTML = `<div class="sk-panel"><h2>Skate with Frens</h2><p class="sk-note">Connecting to the park. You can keep skating on your own meanwhile.</p><div class="sk-row"><button type="button" data-a="close" data-tip="Close">Close</button></div></div>`;
      return;
    }
    const me = net.you, host = room.host === me;
    const SHOWN = 6; // (a full open room is 24: the first few, and how many more)
    const who = room.members.slice(0, SHOWN).map((p) => `<li><canvas width="22" height="78" data-look="${p.id}" aria-hidden="true"></canvas>${esc(p.name)}${p.id === me ? " (you)" : ""}${room.code && p.id === room.host ? " · host" : ""}</li>`).join("");
    const left = room.session ? Math.max(0, Math.ceil((room.session.ends - Date.now()) / 1000)) : 0;
    const party = room.code
      ? `<div><div class="sk-note">Your party's code: friends type it in Join</div><div class="sk-code">${esc(room.code)}</div></div>
         ${room.session ? `<p class="sk-note">Session on: ${left} s left. Every line you land counts.</p>` : host ? `<div class="sk-row"><select aria-label="How long the session runs"><option value="60">1 minute</option><option value="120" selected>2 minutes</option><option value="180">3 minutes</option><option value="300">5 minutes</option></select><button type="button" data-a="go" data-tip="Everyone's lines count until the clock runs out">⏱ Start session</button></div>` : `<p class="sk-note">The host starts a timed session.</p>`}
         <div class="sk-row"><button type="button" data-a="unparty" data-tip="Back to the open park">Leave party</button></div>`
      : `<p class="sk-note">${room.where === "island" ? "On the island" : "In the park"} with ${room.members.length - 1 || "nobody else"} ${room.members.length === 2 ? "other skater" : room.members.length > 2 ? "other skaters" : "yet"}.</p>
         <div class="sk-row"><button type="button" data-a="party" data-tip="Get a code your friends can join">Make a party</button></div>
         <form class="sk-row" data-a="join"><input name="code" maxlength="6" placeholder="Code" aria-label="Party code" autocomplete="off"><button type="submit" data-tip="Join a friend's party">Join</button></form>`;
    const best = rows ? (rows.length ? `<ol class="sk-best">${rows.slice(0, 5).map((r) => `<li>${esc(r.name)} <b>${Number(r.best).toLocaleString("en-US")}</b> ${esc(r.tricks)}</li>`).join("")}</ol>` : `<p class="sk-note">No lines kept yet: land a big one with your Send ID.</p>`) : `<div class="sk-row"><button type="button" data-a="board" data-tip="The best lines landed by every Send ID">🏆 Best lines</button></div>`;
    const result = last ? `<p class="sk-note">Last session: ${last.ranks.map((r, i) => `${i + 1}. ${esc(r.name)} ${r.total.toLocaleString("en-US")}`).join(" · ")}</p>` : "";
    const more = room.members.length > SHOWN ? `<li>and ${room.members.length - SHOWN} more</li>` : "";
    el.innerHTML = `<div class="sk-panel"><h2>Skate with Frens</h2><div class="sk-cols"><div class="sk-col">${party}${result}</div><div class="sk-col"><h3>Skating here</h3><ul class="sk-who">${who}${more}</ul><h3>Best lines</h3>${best}</div></div><div class="sk-row"><button type="button" data-a="close" data-tip="Close">Close</button></div></div>`;
    for (const c of el.querySelectorAll("canvas[data-look]")) {
      const p = room.members.find((m) => String(m.id) === c.dataset.look);
      if (p?.look) deckPreview(c, p.look);
    }
  }
  el.addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    const net = getNet();
    if (e.target === el || a === "close") return void (el.hidden = true);
    if (!net) return;
    if (a === "party") net.openParty();
    else if (a === "unparty") net.unparty();
    else if (a === "go") net.go(Number(el.querySelector("select")?.value) || 120);
    else if (a === "board") net.board();
  });
  el.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = String(new FormData(e.target).get("code") ?? "").trim();
    if (code) getNet()?.join(code);
  });
  el.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") el.hidden = true;
  });
  el.addEventListener("keyup", (e) => e.stopPropagation());
  const timer = setInterval(() => !el.hidden && getNet()?.room?.session && draw(), 1000);
  return {
    open() {
      el.hidden = false;
      draw();
      el.querySelector("button, input")?.focus();
    },
    close: () => (el.hidden = true),
    get isOpen() { return !el.hidden; },
    update() {
      if (!el.hidden) draw();
    },
    board(r) {
      rows = r;
      if (!el.hidden) draw();
    },
    ended(m) {
      last = m;
      const me = getNet()?.you;
      const mine = m.ranks.findIndex((r) => r.id === me);
      toast(m.winner === me ? `You won the session with ${m.ranks[0].total.toLocaleString("en-US")} points!${m.xp ? ` +${m.xp} XP` : ""}` : `Session over: ${m.ranks[0]?.name ?? "nobody"} won.${mine >= 0 ? ` You were #${mine + 1}.` : ""}${m.xp ? ` +${m.xp} XP` : ""}`);
      if (!el.hidden) draw();
    },
    dispose() {
      clearInterval(timer);
      el.remove();
    },
  };
}
