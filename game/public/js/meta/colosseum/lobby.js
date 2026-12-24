// The Send Colosseum's parties on the page (game/meta/colosseum.mjs, its socket /api/rh/colosseum), set up the way Send
// Sports' are: one panel over the stadium (it never takes the keys: you walk the sand while it's up).
// - The lobby, three tabs and no scrolling. Fight: a mode (Duel, Free-for-all, Team fight), best of 1, 3 or 5, and one
//   button: live players first, computer fighters in the places nobody has (a guest fights computer fighters). Frens:
//   Join a friend's party (one code box: any case, spaces, or a pasted link; a ?party= link opens a one-tap Join,
//   ?watch= a seat in the stands), or Host a fight. Board: the most party wins. Without a party the sand is the open
//   pit: anyone down there can fight anyone.
// - The ready room, two tabs. Fighters: the code and its invite link, each fighter's Sendling, name, team and Ready
//   tick, who's watching, and computer fighters for the empty places if the host wants them. Set-up: the host's mode and
//   rounds, and what it's for. The fight starts when every fighter is ready (the server decides).
// - The fight: the round, its clock, the rounds won, each fighter's health and knockouts; then the result and the
//   scoreboard, and the ready room again for a rematch.
//
//   const lobby = createLobby({ layer, on })   on: { hello, room(room, role, you), fight(f), over(res), say(text) }
//   lobby.send(op)  lobby.open(on)  lobby.state  lobby.dispose()
import { MODES, MODE_IDS, ROUNDS, TEAMS, need } from "./rules.js";
import { holdFocus } from "../../engine/focus.js";
import { SIGN_UP_LABEL, SIGN_UP_TIP, signUp } from "../../engine/guest.js";
import { GOLF } from "../../routes.js";
import { NET } from "../../net.js";
import { cupHere } from "../../party/cuppass.js";
import { dropGame, holdCard, keepAlive, keepGame, keptGame, playing } from "../../engine/rejoin.js";
import { rememberPlay } from "../../lastplay.js";
import { showResults } from "../../results/sheet.js";
import { PARTY_LINE, createStakeBox } from "../../party/stakes.js";
import { colosseumSheet } from "../../results/games.js";
import { SPANS } from "../../results/rank.js";
import { elsewhereHref, goParty, invitedTo, openInvites, shareLink } from "../invites.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../../partycode.js";
import { escCode as esc, mmss as clock } from "../../helpers.js";

const PHONE = matchMedia("(pointer: coarse)").matches || innerWidth < 700;
export const norm = readCode;
let tints = null;
fetch("/meta/sendling-looks.json")
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => (tints = Object.fromEntries((j?.tintPacks ?? []).map((p) => [p.id, p.Tint_Primary]))))
  .catch(() => {});
const FALLBACK = ["#9ee81f", "#ffffff", "#36d1ff", "#ffb300", "#c6f000", "#ff7a3d", "#a78bff", "#5ce1e6"];
/** A fighter's Sendling, drawn small in its own tint (its name under the card's). */
export function sendlingSvg(look, i) {
  const c = (look && tints?.[look.tint]) || FALLBACK[i % FALLBACK.length];
  return `<svg class="co-sendling" viewBox="0 0 40 46" width="34" height="40" aria-hidden="true"><ellipse cx="20" cy="27" rx="15" ry="18" fill="${esc(c)}"/><ellipse cx="14" cy="23" rx="4" ry="5" fill="#fff"/><ellipse cx="26" cy="23" rx="4" ry="5" fill="#fff"/><circle cx="15" cy="24" r="2" fill="#101a06"/><circle cx="27" cy="24" r="2" fill="#101a06"/><path d="M14 33q6 5 12 0" stroke="#101a06" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
}

export function createLobby({ layer, on = {} }) {
  const q = new URLSearchParams(location.search);
  const asked = { party: cupHere()?.party ?? norm(q.get("party") ?? ""), watch: norm(q.get("watch") ?? "") };
  const S = { you: null, name: "Guest", guest: true, connected: false, room: null, role: null, fight: null, over: null, open: true, mode: "duel", rounds: 3, err: "", note: "", tab: asked.party || asked.watch ? "frens" : "fight", roomTab: "fighters", seat: "" };
  const panel = document.createElement("section");
  panel.className = "co-panel";
  panel.setAttribute("aria-label", "The Send Colosseum: parties");
  layer.append(panel);
  // Your place is kept (engine/rejoin.js, meta/keep.mjs): the fight waits for a fighter whose page dropped, and the hello
  // takes the place up again, after a reload too.
  let net = null, dead = false;
  function connect() {
    net = keepAlive({
      url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/colosseum${NET.testnet ? "?net=testnet" : ""}`,
      open: () => (S.connected = true),
      close() {
        S.connected = false;
        if (S.fight && S.role === "fighter") holdCard("off"), on.cut?.();
        else if (S.room) say("The connection dropped. Getting you back into your party…");
        draw();
      },
      message: (m) => dead || onMsg(m),
    });
  }
  const send = (m) => net?.send(m) || ((S.err = "Connecting… try again in a moment."), draw(), false);
  const still = () => playing(Boolean(S.fight && S.role === "fighter"));
  function say(text) {
    S.note = text;
    on.say?.(text);
    draw();
  }
  function onMsg(m) {
    switch (m.op) {
      case "hello":
        Object.assign(S, { you: m.you, name: m.name, guest: m.guest, stakesBlocked: Boolean(m.stakesBlocked) });
        on.hello?.(S);
        {
          // the party this page was in (or its Send ID's fight, after a reload): its place again
          const kept = S.guest ? null : keptGame("colosseum"), code = S.room?.code ?? (kept && (!asked.party || asked.party === kept.code) && !asked.watch ? kept.code : null);
          if (code) return void send({ op: S.role === "watcher" ? "watch" : "join", code, back: S.role !== "watcher" });
        }
        // a ?watch= link takes a seat at once; a ?party= link waits for the one-tap Join
        if (asked.watch && !S.room) send({ op: "watch", code: asked.watch }), (asked.watch = "");
        else if (asked.party && !S.room && invitedTo(asked.party)) send({ op: "join", code: asked.party }); // (an invite's Join: straight in)
        return draw();
      case "gone": {
        dropGame("colosseum", m.code);
        const was = S.room, live = Boolean(S.fight);
        holdCard(null);
        if (was) onMsg({ op: "room", room: null, you: S.you });
        if (was && !live) return send({ op: "join", code: m.code }); // (the waiting room's half minute ran out: in again, if it's there)
        if (live) say("That fight is over: it ended while you were away.");
        return draw();
      }
      case "room": {
        const was = S.room;
        if (m.room && m.role === "fighter") keepGame({ game: "colosseum", code: m.room.code });
        else dropGame("colosseum"), holdCard(null);
        S.room = m.room;
        S.role = m.room ? m.role : null;
        S.seat = m.seat ?? ""; // (a guest's pass to the fight's room)
        S.you = m.you;
        if (!m.room) (S.fight = null), (S.over = null), stk.reset();
        if (m.room?.phase === "room") (S.fight = null), was && was.phase !== "room" && (S.over = null); // (back from a fight: the ready room, its board and "Last fight")
        if (m.room) S.err = "";
        // (the address carries the party: a reload offers it again)
        try {
          const u = new URL(location.href);
          u.searchParams.delete("party");
          u.searchParams.delete("watch");
          if (m.room && !m.seat) u.searchParams.set(S.role === "watcher" ? "watch" : "party", m.room.code); // (a guest's own fight ends with the page)
          history.replaceState(history.state, "", u.pathname + u.search);
          rememberPlay(u.pathname, u.search); // (the About page's way back: this party)
        } catch {}
        still();
        on.room?.(m.room, S.role, S.you, was);
        return draw();
      }
      case "fight":
        if (!S.fight && PHONE) S.open = false; // (a phone: the fight's controls are under the panel, so it folds)
        S.fight = m.f;
        S.over = null;
        holdCard(m.f.hold ?? null);
        still();
        results?.close();
        on.fight?.(m.f);
        return drawLive();
      case "over":
        S.open = true;
        S.over = m.res;
        S.fight = null;
        holdCard(null);
        still();
        on.over?.(m.res);
        loadBoard(); // (the match is on it now)
        showOver(m.res, m.stakes);
        return draw();
      case "stakes":
        return results?.setStakes(m.stakes);
      case "say":
        return say(stk.say(m));
      case "elsewhere":
        return goParty(elsewhereHref(m) ?? `/${GOLF}?party=${m.code}`); // (straight into that game's room)
    }
  }

  // --- drawing ---
  const BTN_TIPS = { signup: SIGN_UP_TIP, quick: "Fight now: live players first, computer fighters in the empty places", fill: "Computer fighters take the empty places in this fight", host: "Start a fight and get a code to share", join: "Join the fight with this code", watch: "Watch the fight with this code", "join-asked": "Join the fight you were invited to", "watch-asked": "Watch the fight you were invited to", ready: "Tell the party you are ready to fight", team: "Change to the other team", fight: "Join the fighters in this party", invite: "Copy a link that Frens can use to join", "invite-players": "Invite Frens and players online now to this fight", leave: "Leave the fight and go back to the lobby", ok: "Close this and go back to the lobby" };
  const btn = (label, act, cls = "", attrs = "") => `<button type="button" class="co-btn ${cls}" data-act="${act}" data-tip="${BTN_TIPS[act] ?? ""}" ${attrs}>${label}</button>`;
  /** The card's head: its title, or (open, with `tabs`) the tabs in the title's place. */
  function head(title, sub = "", tabs = "") {
    return `<header class="co-head${tabs && S.open ? " tabbed" : ""}"><h2>${title}</h2>${tabs && S.open ? tabs : ""}${sub ? `<p>${sub}</p>` : ""}<button type="button" class="co-x" data-act="fold" data-tip="${S.open ? "Fold this panel away" : "Open this panel"}" aria-label="${S.open ? "Fold the panel" : "Open the panel"}" aria-expanded="${S.open}">${S.open ? "▾" : "▴"}</button></header>`;
  }
  // (the panel is a template redrawn on every message: engine/focus.js keeps the keyboard on the button it was on)
  function draw() {
    const back = holdFocus(panel);
    paint();
    back();
  }
  function paint() {
    panel.classList.toggle("folded", !S.open);
    panel.dataset.view = S.over ? "over" : S.fight ? "live" : S.room ? "room" : "lobby";
    if (S.over) return drawOver();
    if (S.fight) return drawLive();
    if (S.room) return drawRoom();
    drawLobby();
  }
  // --- the board (colosseum.mjs, on disk): the top ten by party wins, and your record; today, this week or all time ---
  let board = null, span = "all";
  function loadBoard() {
    fetch(`/api/rh/meta/colosseum?span=${span}${NET.testnet ? "&net=testnet" : ""}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b && ((board = b), !S.fight && !S.over && draw()))
      .catch(() => {});
  }
  function boardBox() {
    if (!board) return `<p class="co-dim">Fetching the board…</p>`;
    const rows = board.board.slice(0, 5).map((r, i) => /* (the results screen's board has all ten) */ `<li><span class="co-rank">${i + 1}</span><span class="co-name">${esc(r.name)}</span><span class="co-stat" title="Party wins · knockouts">🏆${r.won} ⚔${r.kos}</span></li>`).join("");
    const m = board.mine;
    const tabs = SPANS.map((t) => `<button type="button" class="co-chip${span === t.id ? " on" : ""}" data-span="${t.id}" aria-pressed="${span === t.id}" data-tip="The board ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}">${t.name}</button>`).join("");
    const none = span === "all" ? "No party fights yet: host one and be first on it." : `No party fights ${span === "today" ? "today" : "this week"} yet.`;
    return `<div class="co-row" role="group" aria-label="Which board">${tabs}</div>${rows ? `<ol class="co-list co-scores co-top">${rows}</ol>` : `<p class="co-dim">${none}</p>`}<p class="co-dim">${m ? `You: ${m.won} win${m.won === 1 ? "" : "s"} in ${m.played} · ⚔ ${m.kos} knockouts` : "Wins over live fighters count here."}</p>`;
  }
  /** The card's tabs: one short view each, so nothing scrolls. */
  const tabBar = (attr, now, tabs) => `<div class="co-tabs" role="tablist">${tabs.map(([id, label]) => `<button type="button" role="tab" class="co-tab${now === id ? " on" : ""}" data-${attr}="${id}" aria-selected="${now === id}" data-tip="Open the ${label.replace(/^\S+ /, "")} tab">${label}</button>`).join("")}</div>`;
  /** What each mode looks like with computer fighters in it (colosseum.mjs FILL). */
  const SIZE = { duel: "1 v 1", ffa: "5 fighters", teams: "3 v 3" };
  function drawLobby() {
    const code = asked.party, typed = norm(panel.querySelector(".co-code")?.value ?? S.typed ?? ""); // (a redraw keeps the letters typed: "check the letters" needs them)
    const modes = MODE_IDS.map((id) => `<button type="button" class="co-mode${S.mode === id ? " on" : ""}" data-mode="${id}" data-tip="${esc(`Choose ${MODES[id].name}: ${MODES[id].blurb}`)}" aria-pressed="${S.mode === id}"><i aria-hidden="true">${MODES[id].icon}</i><b>${MODES[id].name}</b><small>${SIZE[id]}</small></button>`).join("");
    const rounds = ROUNDS.map((n) => `<button type="button" class="co-chip${S.rounds === n ? " on" : ""}" data-rounds="${n}" data-tip="Play a best of ${n} fight" aria-pressed="${S.rounds === n}">Best of ${n}</button>`).join("");
    const note = S.note ? `<p class="co-note" aria-live="polite">${esc(S.note)}</p>` : "";
    const views = {
      fight: () => `<div class="co-modes" role="group" aria-label="Mode">${modes}</div>
      <div class="co-chips" role="group" aria-label="Rounds">${rounds}</div>${S.err ? `<p class="co-note" role="alert">${esc(S.err)}</p>` : note}`,
      frens: () => `${code ? `<div class="co-box co-invite"><b>You're invited to party ${esc(code)}</b><div class="co-row">${S.guest ? "" : btn(`⚔️ Join party ${esc(code)}`, "join-asked", "primary")}${btn("👀 Watch", "watch-asked", S.guest ? "primary" : "")}</div></div>` : ""}
      <div class="co-row"><input class="co-code" placeholder="${CODE_EXAMPLE}" aria-label="Party code" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" value="${esc(typed || code)}">${S.guest ? "" : btn("Join", "join")}${btn("👀 Watch", "watch")}</div>
      ${S.err ? `<p class="co-err" role="alert">${esc(S.err)}</p>` : ""}${note}
      ${code ? "" : `<p class="co-dim">${S.guest ? "Type a Fren's code to watch their fight. A free Send ID gets you into it." : `Type a Fren's code, or host a fight of your own. ${PARTY_LINE}`}</p>`}`,
      board: () => boardBox(),
    };
    const foot = {
      fight: () => btn("<b>⚔️ Fight now</b><small>Live players first, then NPCs</small>", "quick", "primary big"),
      frens: () => (S.guest ? btn(SIGN_UP_LABEL, "signup", "primary big") : btn("＋ Host a fight", "host", "primary big")),
      board: () => "",
    }[S.tab]();
    panel.innerHTML =
      head("🏟️ The Send Colosseum", S.connected ? "" : "Connecting to the Colosseum…", tabBar("tab", S.tab, [["fight", "⚔️ Fight"], ["frens", "👥 Frens"], ["board", "🏆 Board"]])) +
      (S.open ? `<div class="co-body">${views[S.tab]()}</div>${foot ? `<div class="co-foot">${foot}</div>` : ""}` : "");
    const box = panel.querySelector(".co-code");
    if (box) {
      box.oninput = () => {
        const c = norm(box.value);
        if (box.value !== c) box.value = c;
        S.typed = c;
        S.err = "";
      };
      box.onkeydown = (e) => {
        e.stopPropagation(); // (typing a code never walks you)
        if (e.key === "Enter") e.preventDefault(), enter(S.guest ? "watch" : "join");
      };
      box.onkeyup = (e) => e.stopPropagation();
      box.onpaste = (e) => {
        const c = norm(e.clipboardData?.getData("text") ?? "");
        if (c.length !== CODE_LEN) return;
        e.preventDefault();
        box.value = c;
        enter(S.guest ? "watch" : "join");
      };
    }
  }
  function enter(op, c = norm(panel.querySelector(".co-code")?.value ?? "")) {
    if (c.length !== CODE_LEN) return (S.err = CODE_WORDS), draw();
    send({ op, code: c });
  }
  function member(p, i, R) {
    const you = p.id === S.you, team = MODES[R.mode].teams ? `<span class="co-team t${p.team}">${TEAMS[p.team].name}</span>` : "";
    return `<li class="${p.ready ? "ready" : ""}">${sendlingSvg(p.look, i)}<span class="co-name">${esc(p.name)}${you ? " <small>(you)</small>" : ""}${p.look?.name ? `<small>with ${esc(p.look.name)}</small>` : ""}</span>${team}<span class="co-tick" aria-label="${p.ready ? "Ready" : "Not ready yet"}">${p.ready ? "✓ Ready" : "…"}</span></li>`;
  }
  // the party's lock (the server's `locked`; absent on a server with no lock: nothing shown): the host's toggle, or
  // the word "Locked" for everyone else
  const lockHtml = (R, host) =>
    typeof R.locked !== "boolean"
      ? ""
      : host
        ? `<button type="button" class="co-btn sm" data-act="lock" aria-pressed="${R.locked}" data-tip="${R.locked ? "Unlock the party: new fighters and watchers can join again" : "Lock the party: nobody new can join or watch"}" aria-label="${R.locked ? "Locked: unlock the party" : "Open: lock the party"}">${R.locked ? "🔒 Locked" : "🔓 Open"}</button>`
        : R.locked
          ? `<span class="co-locked" title="The host has locked this party: nobody new can join or watch">🔒 Locked</span>`
          : "";
  // what the party fights for: the same box in every game (party/stakes.js)
  const stk = createStakeBox({
    set: (kind, amount) => send({ op: "stake", kind, amount }),
    locked: () => send({ op: "locked", ready: true }),
    redraw: () => S.room && draw(),
    toast: say,
    cls: { box: "co-box", btn: "co-btn", sm: "co-btn sm", dim: "co-dim", input: "co-code" },
  });
  /** What the room is waiting for, in a line. */
  function roomLine(R, waiting) {
    if (S.role === "watcher" && R.watchers.find((p) => p.id === S.you)?.next) return "You're in as soon as this round is over.";
    if (R.members.length < 2 && !R.fill && R.phase === "room") return "Share the code, or add computer fighters.";
    if (R.fill && R.members.length === 1 && S.role === "fighter") return "Computer fighters take the empty places.";
    return waiting.length ? `Waiting for ${esc(waiting.join(", "))} to be ready.` : "Everyone's ready…";
  }
  function drawRoom() {
    const R = S.room, md = MODES[R.mode], me = R.members.find((p) => p.id === S.you), host = R.host === S.you, fighter = S.role === "fighter";
    const waiting = R.members.filter((p) => !p.ready).map((p) => (p.id === S.you ? "you" : p.name));
    const modes = MODE_IDS.map((id) => `<button type="button" class="co-chip${R.mode === id ? " on" : ""}" data-set-mode="${id}" data-tip="${esc(`Choose ${MODES[id].name}: ${MODES[id].blurb}`)}" ${host ? "" : "disabled"} aria-pressed="${R.mode === id}" title="${esc(MODES[id].blurb)}">${MODES[id].icon} ${MODES[id].name}</button>`).join("");
    const rounds = ROUNDS.map((n) => `<button type="button" class="co-chip${R.rounds === n ? " on" : ""}" data-set-rounds="${n}" data-tip="Play a best of ${n} fight" ${host ? "" : "disabled"} aria-pressed="${R.rounds === n}">Best of ${n}</button>`).join("");
    const stake = { stake: R.stake, stakes: R.stakes, host, guest: S.guest, blocked: S.stakesBlocked, inn: Boolean(me?.locked), lockers: R.members.filter((p) => p.locked).length, code: R.code };
    const box = S.open && R.phase === "room" && fighter && R.stake ? stk.box(stake) : null, lockIn = box ? stk.button(stake) : null;
    const list = md.teams
      ? TEAMS.map((t) => `<div class="co-side t${t.id}"><h4>${t.name}</h4><ul class="co-list">${R.members.map((p, i) => [p, i]).filter(([p]) => p.team === t.id).map(([p, i]) => member(p, i, R)).join("") || `<li class="co-empty">${R.fill ? "🤖 Computer fighters" : "Nobody yet"}</li>`}</ul></div>`).join("")
      : `<ul class="co-list${R.members.length > 4 ? " two" : ""}">${R.members.map((p, i) => member(p, i, R)).join("")}${R.fill && !host && R.members.length < R.max ? `<li class="co-empty">🤖 Computer fighters take the rest</li>` : ""}</ul>`;
    const solo = Boolean(R.members.length === 1 && !me?.account && S.guest); // (a guest's own fight: no code to share, nothing to set but the mode)
    const views = {
      fighters: () => `${solo ? "" : `<div class="co-row co-coderow"><span class="co-bigcode" aria-label="Party code ${esc(R.code.split("").join(" "))}">${esc(R.code)}</span>${btn("🔗 Copy invite", "invite", "sm")}${btn("📨 Invite players", "invite-players", "sm")}${lockHtml(R, host)}</div>`}
      <p class="co-dim">${roomLine(R, waiting)}${R.stake && R.stake.kind !== "free" ? " There's a stake on this one: see Set-up." : ""}</p>
      ${S.note ? `<p class="co-note" aria-live="polite">${esc(S.note)}</p>` : ""}
      <div class="co-sides${md.teams ? " pair" : ""}">${list}</div>
      ${host && !solo && R.members.length < R.max ? btn("🤖 Computer fighters<i></i>", "fill", "co-fill", `role="switch" aria-checked="${Boolean(R.fill)}"`) : ""}
      ${R.watchers.length || R.last ? `<p class="co-dim">${[R.watchers.length ? `${R.watchers.length} watching` : "", R.last ? `Last fight: ${esc(R.last.line)}` : ""].filter(Boolean).join(" · ")}</p>` : ""}`,
      setup: () => `${host ? `<div class="co-chips" role="group" aria-label="Mode">${modes}</div><div class="co-chips" role="group" aria-label="Rounds">${rounds}</div>` : `<p class="co-dim">The host picks the mode and the rounds.</p>`}
      <div class="co-stk"></div>`,
    };
    panel.innerHTML =
      head(`${md.icon} ${md.name} · best of ${R.rounds}`, R.phase === "over" ? "The result's in: back to the ready room in a moment." : `${R.members.length} of ${R.max} in${fighter ? ", walk the sand while you wait" : ", you're watching"}`) +
      (S.open
        ? `<div class="co-body">${tabBar("room-tab", S.roomTab, [["fighters", "⚔️ Fighters"], ["setup", "⚙️ Set-up"]])}${views[S.roomTab]()}
    </div><div class="co-foot"><span class="co-lockin"></span>${fighter && !lockIn ? btn(me?.ready ? "✓ Ready · tap to undo" : R.fill && R.members.length === 1 ? "⚔️ Fight now" : "✋ I'm ready", "ready", "primary", `aria-pressed="${Boolean(me?.ready)}"`) : ""}${fighter && md.teams ? btn(`Switch to ${TEAMS[me?.team ? 0 : 1].name}`, "team") : ""}${!fighter && !S.guest && R.phase === "room" && R.members.length < R.max ? btn("⚔️ Fight", "fight") : ""}${btn("Leave party", "leave")}</div>`
        : "");
    if (box) panel.querySelector(".co-stk")?.replaceWith(box);
    else panel.querySelector(".co-stk")?.remove();
    if (lockIn) panel.querySelector(".co-lockin")?.replaceWith(lockIn);
    else panel.querySelector(".co-lockin")?.remove();
  }
  function drawLive() {
    if (!S.fight) return draw();
    panel.dataset.view = "live";
    panel.classList.toggle("folded", !S.open);
    const f = S.fight, teams = MODES[f.mode].teams;
    const stage = f.stage === "count" ? "On the trapdoors" : f.stage === "fight" ? "Fight!" : f.winner ? "Match over" : "Round over";
    const wins = teams
      ? TEAMS.map((t) => `<span class="co-wins t${t.id}"><b>${t.name}</b> ${f.wins[`t${t.id}`] ?? 0}</span>`).join("")
      : "";
    const rows = f.fighters
      .map((x, i) => `<li class="${x.alive ? "" : "down"}${x.id === S.you ? " you" : ""}">${teams ? `<i class="co-dot t${x.team}"></i>` : ""}<span class="co-name">${esc(x.name)}${x.npc ? ` <span class="co-npc" title="Computer fighter">🤖</span>` : ""}</span><span class="co-hp" aria-label="Health ${x.hp} of ${x.mhp}"><s style="width:${Math.round((100 * Math.max(0, x.hp)) / Math.max(1, x.mhp))}%"></s></span><span class="co-stat" title="Rounds won · knockouts">${teams ? "" : `🏆${x.wins} `}⚔${x.kos}</span></li>`)
      .join("");
    panel.innerHTML =
      `<header class="co-head co-live"><h2>Round ${f.round} ${wins || `<small>first to ${need(f.rounds)}</small>`}</h2><p><b class="co-stage s-${f.stage}">${stage}</b> <span class="co-clock" data-left="${f.left}">${clock(f.left)}</span>${teams ? ` <small>first to ${need(f.rounds)}</small>` : ""}</p>${S.open ? btn("Leave", "leave", "sm co-out", `aria-label="${S.role === "fighter" ? "Leave the fight" : "Leave"}"`) : ""}<button type="button" class="co-x" data-act="fold" data-tip="${S.open ? "Fold this panel away" : "Open this panel"}" aria-label="${S.open ? "Fold the panel" : "Open the panel"}" aria-expanded="${S.open}">${S.open ? "▾" : "▴"}</button></header>` +
      (S.open ? `<div class="co-body">${S.role === "watcher" && S.room?.watchers.find((p) => p.id === S.you)?.next ? `<p class="co-note">⚔️ You're in as soon as this round is over.</p>` : ""}<ul class="co-list co-scores">${rows}</ul></div>` : "");
    liveAt = performance.now();
  }
  // the results screen (results/sheet.js): every fighter, the winners first, their rounds, knockouts and XP
  let results = null;
  function showOver(res, stakes = null) {
    const back = () => (results?.close(), (S.over = null), draw());
    results = showResults({
      ...colosseumSheet(res, { you: S.you }),
      stakes,
      // the board beside it (results/sheet.js): party wins and knockouts, all time, with this fight on it
      board: {
        title: "🏆 Party wins · all time",
        empty: "No party fights on the board yet.",
        rows: fetch(`/api/rh/meta/colosseum?span=all${NET.testnet ? "&net=testnet" : ""}`, { credentials: "same-origin" })
          .then((r) => r.json())
          .then((b) => (b.board ?? []).map((r) => ({ name: r.name, value: `🏆${r.won} ⚔${r.kos}`, you: !S.guest && r.name === S.name }))),
      },
      actions: {
        again: S.role === "fighter" && S.room ? () => (back(), send({ op: "ready", ready: true })) : null,
        room: S.room ? back : null,
        leave: () => (results?.close(), (asked.party = ""), send({ op: "leave" })),
        close: back,
      },
    });
  }
  function drawOver() {
    const res = S.over, mine = res.table.find((r) => r.id === S.you);
    const won = res.winner === "draw" ? "A draw" : mine ? (mine.side === res.winner ? "You win! 🏆" : "Not this time") : "";
    const rows = res.table
      .slice()
      .sort((a, b) => b.wins - a.wins || b.kos - a.kos || b.dmg - a.dmg)
      .map((r) => `<tr class="${r.id === S.you ? "you" : ""}"><td>${MODES[res.mode].teams ? `<i class="co-dot t${r.team}"></i>` : ""}${esc(r.name)}${r.npc ? " 🤖" : ""}${r.gone ? " <small>(left)</small>" : ""}</td><td>${r.wins}</td><td>${r.kos}</td><td>${r.downs}</td><td>${r.dmg}</td></tr>`)
      .join("");
    panel.innerHTML =
      head(`🏆 ${esc(res.line)}`, won || (S.role === "fighter" ? "Back to the ready room in a moment, for a rematch." : "")) +
      `<div class="co-body"><table class="co-table"><thead><tr><th>Fighter</th><th title="Rounds won">🏆</th><th title="Knockouts">⚔</th><th title="Times down">💀</th><th title="Damage dealt">Dmg</th></tr></thead><tbody>${rows}</tbody></table><div class="co-row">${btn("OK", "ok", "primary")}</div></div>`;
  }
  let liveAt = 0;
  // the live clock between the server's updates
  const tick = setInterval(() => {
    const el = panel.querySelector(".co-clock");
    if (el && S.fight) el.textContent = clock(Number(el.dataset.left) - (performance.now() - liveAt));
  }, 250);

  panel.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || b.closest(".stk, .stk-lock")) return; // (what the party fights for minds its own buttons)
    const act = b.dataset.act;
    if (b.dataset.tab) return (S.tab = b.dataset.tab), (S.err = ""), b.dataset.tab === "board" && loadBoard(), draw();
    if (b.dataset.roomTab) return (S.roomTab = b.dataset.roomTab), draw();
    if (b.dataset.span) return (span = b.dataset.span), loadBoard();
    if (b.dataset.mode) return (S.mode = b.dataset.mode), draw();
    if (b.dataset.rounds) return (S.rounds = Number(b.dataset.rounds)), draw();
    if (b.dataset.setMode) return send({ op: "set", mode: b.dataset.setMode });
    if (b.dataset.setRounds) return send({ op: "set", rounds: Number(b.dataset.setRounds) });
    S.err = "";
    S.note = "";
    if (act === "fold") return (S.open = !S.open), draw();
    if (act === "signup") return signUp();
    if (act === "lock") return send({ op: "lock", on: !S.room?.locked });
    if (act === "quick") {
      const go = () => !S.room && send({ op: "quick", mode: S.mode, rounds: S.rounds });
      return on.first ? on.first(go) : go();
    }
    if (act === "fill") return send({ op: "set", fill: !S.room?.fill });
    if (act === "host") return send({ op: "new", mode: S.mode, rounds: S.rounds });
    if (act === "join") return enter("join");
    if (act === "watch") return enter("watch");
    if (act === "join-asked") return send({ op: "join", code: asked.party });
    if (act === "watch-asked") return send({ op: "watch", code: asked.party });
    if (act === "ready") return send({ op: "ready", ready: !S.room?.members.find((p) => p.id === S.you)?.ready });
    if (act === "team") return send({ op: "team", team: S.room?.members.find((p) => p.id === S.you)?.team ? 0 : 1 });
    if (act === "fight") return send({ op: "join", code: S.room.code });
    if (act === "ok") return (S.over = null), draw();
    if (act === "leave") {
      if (S.fight && S.role === "fighter" && !confirm("Leave the fight? You're out of it for good.")) return;
      asked.party = "";
      return send({ op: "leave" });
    }
    if (act === "invite-players") return openInvites(S.room.code);
    if (act === "invite") return shareLink(`${location.origin}/colosseum?party=${S.room.code}`, say);
  });
  connect();
  loadBoard();
  draw();
  return {
    send,
    get state() {
      return S;
    },
    panel,
    /** Opens (or folds) the panel. */
    open(on = true) {
      S.open = on;
      draw();
    },
    dispose() {
      dead = true;
      clearInterval(tick);
      net?.stop();
      playing(false);
      holdCard(null);
      panel.remove();
    },
  };
}
