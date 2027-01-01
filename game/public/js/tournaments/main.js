// Send Tournaments (/tournaments; owner, 2026-12-23): up to eight players, 3, 5 or 10 games of the launch pad's, one table
// of points. This page is the party, the toss, the picks and the table; each game is played on its own page (it sends you
// there with a pass: party/cuppass.js, and party/cup.js brings you back). The server judges all of it
// (game/meta/tournaments.mjs) by the rules in rules.js. The hall behind it is stage.js; a browser with no 3D plays without.
import { h } from "../ui.js";
import { SFX } from "../sfx.js";
import { Zen } from "../engine/zen.js";
import { holdFocus } from "../engine/focus.js";
import { dropGame, keepAlive, keepGame, keptGame } from "../engine/rejoin.js";
import { goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { keepCup } from "../party/cuppass.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";
import { LAUNCH_SPORTS } from "../meta/sendlings/launchplan.js";
import { TOURNAMENTS as WORD } from "../routes.js";
import { faceBox } from "../results/faces.js";
import { expose } from "../testhooks.js";
import { LENGTHS, PLAYERS_MAX, PLAYERS_MIN, lengthOf } from "./rules.js";
import { listOf, nth, tableOf } from "./table.js";
import { anyOf, groupsOf, kept, openIn, optionOf, sayWay, standard, whyNot } from "./ways.js";

Zen.play("colosseum", { intensity: 0.2 });

const NET = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "?net=testnet" : "";
  } catch {
    return "";
  }
})();
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const GAME = new Map(LAUNCH_SPORTS.map((s) => [s.id, s]));
const LEVELS = [["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]];
const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(k) ?? "null") ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
const PICKS = "send.tournaments.picks", WENT = "send.cup.went";
const picks = { games: 3, npcs: 1, level: "normal", ...store.get(PICKS, {}) };
let asked = readCode(new URLSearchParams(location.search).get("party") ?? "");

const S = { connected: false, guest: true, you: null, token: null, cup: null, pass: null, until: 0, goAt: 0, shown: "", tossed: "", said: "", ways: null, how: null };
// (ways: how each game can be played, from the server. how: the game being picked: { id, way, at: the group a small screen
// shows, set: { group: which of its sets is up } })

// --- the screen --------------------------------------------------------------------------------------------------------------
const ui = document.getElementById("ui"), host = document.getElementById("tournaments");
const call = h("div.st-call", { role: "status", "aria-live": "polite" });
const panel = h("section.st-panel.gf-panel", { "aria-label": "Send Tournaments" });
const note = h("p.st-note", { role: "status", "aria-live": "assertive", hidden: true });
ui.append(call, panel, note);
let stage = null, noteT = 0;
function tell(text) {
  note.textContent = text;
  note.hidden = !text;
  clearTimeout(noteT);
  if (text) noteT = setTimeout(() => (note.hidden = true), 5200);
}
/** The hall keeps to the part of the screen the panel leaves free. */
function fit() {
  if (!stage) return;
  const r = panel.getBoundingClientRect();
  stage.view(r.width > innerWidth * 0.75 ? { bottom: innerHeight - r.top } : { right: innerWidth - r.left });
}
new ResizeObserver(fit).observe(panel);
addEventListener("resize", () => (fitHow(), fit()));
addEventListener("keydown", (e) => e.key === "Escape" && S.how && !e.defaultPrevented && (e.preventDefault(), look(null)));
import("./stage.js")
  .then((m) => {
    stage = m.createStage(host, { reduced });
    fit();
    hall();
  })
  .catch(() => document.body.classList.add("st-flat")); // (no 3D here: the words say it all)

// --- the socket ----------------------------------------------------------------------------------------------------------------
const net = keepAlive({
  url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/tournaments${NET}`,
  open: () => (S.connected = true),
  close: () => ((S.connected = false), S.cup && tell("Reconnecting… your place is kept.")),
  message: onMsg,
});
const send = (m) => net.send(m) || (tell("Connecting… try again in a moment."), false);
function onMsg(m) {
  switch (m.op) {
    case "hello": {
      S.guest = m.guest;
      note.hidden = true;
      if (!S.ways) send({ op: "ways" });
      const kept = keptGame(WORD), mine = S.cup?.code ?? (kept && (!asked || asked === kept.code) ? kept.code : null);
      if (mine) send({ op: "join", code: mine, token: S.token ?? kept?.token ?? undefined });
      else if (asked && invitedTo(asked)) send({ op: "join", code: asked });
      return draw();
    }
    case "seat":
      Object.assign(S, { you: m.seat, token: m.token });
      keepGame({ game: WORD, code: m.code, seat: m.seat, token: m.token });
      if (location.search) history.replaceState(null, "", `/${WORD}`);
      return;
    case "cup": {
      const was = S.cup;
      Object.assign(S, { cup: m.cup, you: m.you, pass: m.pass ?? null, until: m.cup.left == null ? 0 : performance.now() + m.cup.left });
      if (m.cup.phase === "play" && S.pass && !went(m.cup.game.code)) S.goAt ||= performance.now() + 3200;
      else S.goAt = 0;
      // (your pick, as far as you'd got: a page that came back has it from the server)
      if (m.cup.phase !== "pick" || m.cup.picker !== m.you) S.how = null;
      else if (m.cup.draft && was?.phase !== "pick") S.how = { id: m.cup.draft.id, way: m.cup.draft.way, at: null, set: {} };
      if (was?.phase !== m.cup.phase) sound(m.cup);
      hall();
      return draw();
    }
    case "ways":
      S.ways = m.ways;
      return draw();
    case "say":
      return tell(m.text);
    case "gone":
    case "left":
    case "moved":
      if (m.op !== "moved") dropGame(WORD, m.code ?? S.cup?.code ?? null);
      if (m.op === "gone" && S.cup?.code !== m.code && S.cup) return m.text && tell(m.text);
      Object.assign(S, { cup: null, you: null, token: null, pass: null, goAt: 0, tossed: "" });
      keepCup(null);
      tell(m.op === "moved" ? "This tournament is open on another page of yours." : m.text ?? "");
      hall();
      return draw();
  }
}
const went = (code) => {
  try {
    return sessionStorage.getItem(WENT) === code;
  } catch {
    return false;
  }
};
/** On to the game: its own page, straight into the tournament's room there. */
function enter() {
  const g = S.cup?.game;
  if (!g || !S.pass) return;
  S.goAt = 0;
  try {
    sessionStorage.setItem(WENT, g.code);
    if (S.guest) sessionStorage.setItem("title.guest", "1"); // (playing as a guest already: the Colosseum's, Royale's and Skate's pages don't ask at their door)
  } catch {}
  keepCup({ code: S.cup.code, token: S.token, seat: S.you, pass: S.pass, path: g.href.split("?")[0], game: g.id, party: g.code });
  SFX.play("launch");
  goParty(g.href, true, { replace: true });
}
function sound(cup) {
  const s = { toss: "launch", play: "success", board: "coin", over: "levelup" }[cup.phase] ?? (cup.phase === "pick" && cup.picker === S.you ? "powerup" : null);
  if (s) SFX.play(s);
}

// --- the hall ---------------------------------------------------------------------------------------------------------------------
function hall() {
  const C = S.cup;
  if (!stage) return;
  stage.party(C ? C.seats : [], S.you);
  if (C?.phase === "toss") {
    const key = `${C.code}:${JSON.stringify(C.toss)}`;
    if (S.tossed !== key) {
      S.tossed = key;
      S.said = "";
      const done = () => ((S.said = key), SFX.play(C.toss.kind === "coin" ? "coin" : "hit"), draw());
      stage.clear();
      (C.toss.kind === "coin" ? stage.coin(C.toss.side) : stage.dice(C.toss.rolls)).then(done);
    }
  } else stage.clear();
  stage.pick(C?.phase === "pick" ? C.picker : C?.phase === "call" ? C.caller : null);
  if (C?.phase === "over") stage.champion(C.champs);
  else stage.uncrown();
}
/** The coin or the dice have come down (or there's no hall to watch them in). */
const landed = () => !stage || S.said === S.tossed;

// --- the words ---------------------------------------------------------------------------------------------------------------------
const seatOf = (id) => S.cup?.seats.find((s) => s.id === id);
const nameOf = (id) => (id === S.you ? "You" : seatOf(id)?.name ?? "Someone");
const left = () => Math.max(0, Math.ceil((S.until - performance.now()) / 1000));
const clock = (s) => (s > 90 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}`);
const count = (cls = "") => h(`b.st-count${cls}`, { "data-left": "" }, S.until ? clock(left()) : "");
function headline(C) {
  if (!C) return ["", ""];
  const g = C.game, me = C.picker === S.you, n = C.n + 1;
  switch (C.phase) {
    case "call":
      return C.caller === S.you ? ["Heads or tails?", "Call it to pick the first game"] : [`${nameOf(C.caller)} calls it`, "The winner picks the first game"];
    case "toss": {
      if (!landed()) return [C.toss.kind === "coin" ? `${nameOf(C.toss.caller)} called ${C.toss.call}` : "Highest roll picks first", ""];
      const first = C.toss.order[0];
      return [C.toss.kind === "coin" ? `${C.toss.side === "heads" ? "Heads" : "Tails"}!` : `${nameOf(first)} rolled highest`, `${first === S.you ? "You pick" : `${nameOf(first)} picks`} the first game`];
    }
    case "pick":
      if (C.tie) return ["Tiebreaker!", `${listOf(C.tie.map(nameOf))} play one more`];
      if (me && S.how) return [`${GAME.get(S.how.id).icon} ${GAME.get(S.how.id).name}`, sayHow(C)];
      if (me) return ["Your pick!", `Game ${n} of ${C.games}`];
      return [`${nameOf(C.picker)} is picking`, C.draft ? `${GAME.get(C.draft.id)?.icon} ${GAME.get(C.draft.id)?.name}${C.draft.says ? ` · ${C.draft.says}` : ""}?` : `Game ${n} of ${C.games}`];
    case "play":
      return [`${GAME.get(g.id)?.icon ?? "🎮"} ${g.name}`, `${g.tie ? "Tiebreaker" : `Game ${n} of ${C.games}`} · ${g.says || (g.by === S.you ? "your pick" : g.by ? `${nameOf(g.by)}'s pick` : "Sendy's pick")}`];
    case "board": {
      const r = C.results.at(-1), first = r.places.filter((p) => p.place === 1).map((p) => p.id);
      return [first.length ? `${listOf(first.map(nameOf))} ${first.length > 1 ? "tie" : first[0] === S.you ? "win" : "wins"} ${GAME.get(r.game)?.name}` : `${GAME.get(r.game)?.name}: no winner`, C.n >= C.games ? "That was the last game" : `${C.games - C.n} to play`];
    }
    case "over":
      return [`🏆 ${listOf(C.champs.map(nameOf))} ${C.champs.length > 1 ? "share it" : C.champs[0] === S.you ? "win!" : "wins!"}`, `${lengthOf(C.games).name}, ${C.results.length} games played`];
  }
  return ["", ""];
}

// --- the panel ----------------------------------------------------------------------------------------------------------------------
let sure = 0; // (Leave in the middle of one: asked twice, by a second press)
function leaveIt() {
  const C = S.cup, free = C.phase === "lobby" || C.phase === "over";
  if (free || performance.now() < sure) return (sure = 0), send({ op: "leave" });
  sure = performance.now() + 5000;
  tell("Press Leave again to go: your place and your points go with you.");
}
const btn = (label, tip, onclick, cls = "") => h(`button.gf-btn${cls}`, { type: "button", "data-tip": tip, onclick }, label);
const seg = (label, list, value, set, off = false) =>
  h("div.st-seg", { role: "group", "aria-label": label }, list.map(([v, text, sub]) => h("button.st-opt", { type: "button", "aria-pressed": String(v === value), disabled: off, "data-tip": `${label}: ${text}`, onclick: () => (SFX.play("select"), set(v)) }, h("b", {}, text), sub ? h("small", {}, sub) : null)));
function stepper(n, max, set) {
  const b = (d, text, tip) => h("button.gf-btn.st-step", { type: "button", "data-tip": tip, "aria-label": tip, disabled: n + d < 0 || n + d > max, onclick: () => (SFX.play("tap"), set(n + d)) }, text);
  return h("div.st-stepper", { role: "group", "aria-label": "Computer players" }, b(-1, "−", "One computer player fewer"), h("b", { "aria-live": "polite" }, String(n)), b(1, "+", "One more computer player"));
}
/** How long, how many computer players and how good: the lobby's picks, or a party's (`set` sends them). */
function settings(v, most, set) {
  return [
    h("div.st-field", h("h2", "How long"), seg("How long", LENGTHS.map((l) => [l.games, l.tab ?? l.name, l.blurb]), v.games, (games) => set({ games }))),
    h(
      "div.st-field",
      h("h2", "Computer players"),
      h("div.st-line", stepper(Math.min(v.npcs, most), most, (npcs) => set({ npcs })), v.npcs ? seg("Their level", LEVELS, v.level, (level) => set({ level })) : h("span.gf-dim", "Live players only")),
    ),
  ];
}
function track(C) {
  // every game of it: the ones played (and who won each), the one that's on, the ones to come
  const main = C.results.filter((r) => !r.tie), extra = C.results.filter((r) => r.tie);
  const dot = (r, k) => {
    const on = !r && k === main.length && C.phase !== "over", g = GAME.get(r?.game ?? (on ? C.game?.id : null)), won = r?.places.filter((p) => p.place === 1).map((p) => nameOf(p.id)) ?? [];
    return h(`li${r ? ".done" : ""}${on ? ".on" : ""}`, { "data-tip": r ? `${g?.name}${r.says ? `, ${r.says}` : ""}: ${won.length ? listOf(won) : "no winner"}` : on ? "This game" : `Game ${k + 1}`, "aria-label": r ? `${g?.name}${r.says ? `, ${r.says}` : ""}: ${won.length ? listOf(won) : "no winner"}` : `Game ${k + 1}` }, g?.icon ?? String(k + 1));
  };
  return h("ol.st-track", { "aria-label": "The games" }, Array.from({ length: C.games }, (_, k) => dot(main[k], k)), extra.map((r, k) => dot(r, C.games + k)));
}
function people(C) {
  const row = (s, k) =>
    h(`li${s.id === S.you ? ".me" : ""}${s.here || s.npc ? "" : ".away"}`, face(s, k), h("span", s.id === S.you ? `${s.name} (you)` : s.name), s.id === C.host ? h("small", "host") : s.here ? null : h("small", "away"));
  return h("ul.st-people", { "aria-label": "Players" }, C.seats.map(row), C.npcs ? h("li.npc", h("span.rs-face", { "aria-hidden": "true" }, "🤖"), h("span", `${C.npcs} computer player${C.npcs > 1 ? "s" : ""}`)) : null);
}
const OWNC = ["#9ee81f", "#f4f6f0", "#36d1ff", "#ffb300", "#5ce1e6", "#ff7a3d", "#a78bff", "#e8f06a"];
const face = (s, k) => faceBox({ name: s.name, look: s.look ? { sendling: s.look } : s.colors ? { colors: s.colors } : null, color: OWNC[k % OWNC.length] });
/** Where you stand, in a word (a phone's pick has no room for the table: the board showed it a moment ago). */
const mine = (C) => {
  const r = C.n ? C.table.find((x) => x.id === S.you) : null;
  return r ? h("span.st-mine", `You're ${nth(r.place)} · ${r.points} point${r.points === 1 ? "" : "s"}`) : null;
};
const table = (C, last = null) => tableOf(C, { you: S.you, last, face });

// --- how it's played: any mode of any game ------------------------------------------------------------------------------------------
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Everyone sees what the picker has open, and it's what's played if the time runs out (the server keeps it). */
function look(how) {
  S.how = how;
  send({ op: "pick", hold: true, game: how?.id ?? null, way: how?.way ?? {} });
  draw();
}
/** A game pressed: on to how it's played, or straight into one with a single way. */
const choose = (id) => (S.ways && !S.ways[id] ? send({ op: "pick", game: id }) : look({ id, way: {}, at: null, set: {} }));
/** → { ways, groups, way, n, played }: the game being picked as it can be, `way` with what nobody has to say. */
function howNow(C) {
  const how = S.how, ways = S.ways?.[how.id] ?? [], n = C.of, played = C.offers.find((o) => o.id === how.id)?.played ?? [];
  how.way = kept(ways, how.way, n, played);
  const groups = groupsOf(ways, how.way), way = { ...how.way };
  for (const q of groups) way[q.id] ??= standard(ways, q, n, played, how.way) ?? undefined;
  return { ways, groups, way, n, played };
}
/** "Any track · 2 laps": what Play it would play. */
function sayHow(C) {
  const { ways, groups, way } = howNow(C);
  const s = groups.map((q) => (way[q.id] ? sayWay([{ ...q, when: null }], way) : anyOf(q))).join(" · ");
  return cap(s);
}
function howScreen(C, leave) {
  const how = S.how, { ways, groups, way, n, played } = howNow(C), at = groups.find((q) => q.id === how.at) ?? groups[0];
  const take = (q, id) => {
    SFX.play("select");
    const next = { ...how.way, [q.id]: id ?? undefined };
    // (one group at a time on a small screen: a press moves on to the next)
    look({ ...how, way: next, at: groupsOf(ways, next)[groups.indexOf(q) + 1]?.id ?? q.id });
  };
  const button = (q, o, open, cls) => {
    const why = open.has(o.id) ? "" : whyNot(o, n) || "Played";
    return h(`button.${cls}`, { type: "button", "aria-pressed": String(way[q.id] === o.id), disabled: Boolean(why), "data-tip": why ? `${o.name}: ${why.toLowerCase()}` : `${q.name}: ${o.say ?? o.name}`, onclick: () => take(q, o.id) }, o.icon ? h("span", { "aria-hidden": "true" }, o.icon) : null, h("b", o.name), why ? h("small", why) : null);
  };
  const group = (q) => {
    const open = new Set(openIn(ways, q, n, played, how.way).map((o) => o.id)), on = q === at ? ".on" : "";
    if (q.options.length < 6 && !q.tabs) return h(`div.st-group.row${on}`, h("h2", q.name), h("div.st-seg", { role: "group", "aria-label": q.name }, q.options.map((o) => button(q, o, open, "st-opt"))));
    const any = () => h("button.st-tile.any", { type: "button", "aria-pressed": String(!way[q.id]), "data-tip": `A surprise: Sendy draws ${anyOf(q)}`, onclick: () => take(q, null) }, h("span", { "aria-hidden": "true" }, "🎲"), h("b", cap(anyOf(q))));
    // (no surprise among those it never draws: a battle royale is picked by name)
    const tiles = (ids) => [ids.every((id) => optionOf(q, id).long) ? null : any(), ...ids.map((id) => button(q, optionOf(q, id), open, "st-tile"))];
    if (!q.tabs) return h(`div.st-group${on}`, h("h2", q.name), h("div.st-tiles", { role: "group", "aria-label": q.name }, tiles(q.options.map((o) => o.id))));
    const up = how.set[q.id] ?? Math.max(0, q.tabs.findIndex((t) => t.of.includes(way[q.id])));
    return h(
      `div.st-group${on}`,
      h("h2", q.name),
      h(`div.st-sets${q.tabs.length > 4 ? ".many" : ""}`, { role: "group", "aria-label": `Kinds of ${q.name.toLowerCase()}` }, q.tabs.map((t, k) => h("button.st-set", { type: "button", "aria-pressed": String(k === up), "data-tip": `Show ${t.name}`, onclick: () => (SFX.play("tap"), (how.set = { ...how.set, [q.id]: k }), draw()) }, h("span", { "aria-hidden": "true" }, t.icon), h("b", t.name)))),
      h("div.st-pages", q.tabs.map((t, k) => h(`div.st-tiles${k === up ? "" : ".off"}`, { role: "group", "aria-label": t.name }, tiles(t.of)))),
    );
  };
  const about = (q) => optionOf(q, way[q.id])?.about;
  return {
    head: [h("div.st-top", btn("← Games", "Back to all the games", () => (SFX.play("tap"), look(null))), groups.length > 1 ? h("div.st-tabs", { role: "group", "aria-label": "What to pick" }, groups.map((q) => h("button.st-tab", { type: "button", "aria-pressed": String(q === at), "data-tip": `Pick the ${q.name.toLowerCase()}`, onclick: () => (SFX.play("tap"), (how.at = q.id), draw()) }, q.name))) : null)],
    body: [h("div.st-how", groups.map(group)), h("p.st-about", groups.map(about).filter(Boolean).join(" "))],
    foot: [btn("▶ Play it", "Off to the game, for everyone", () => send({ op: "pick", game: how.id, way: how.way }), ".primary"), h("span.st-time", count(), " s"), leave],
  };
}
/** Every choice in view: all of it where there's room, else without the words about it, else a group at a time. */
const FITS = ["all", "all tight", "tabbed", "tabbed tight"];
function fitHow() {
  const body = panel.querySelector(".st-body");
  if (!panel.querySelector(".st-how")) return delete panel.dataset.fit;
  for (const f of FITS) {
    panel.dataset.fit = f;
    if (body.scrollHeight <= body.clientHeight + 1) return;
  }
}

/** Who's still in the game that's on. */
const standing = (C) => C.seats.filter((s) => !s.gone && !C.game.out?.includes(s.id) && (!C.tie || C.tie.includes(s.id))).map((s) => nameOf(s.id));
/** → { head, body, foot } of nodes for where things stand. */
function screen() {
  const C = S.cup;
  if (!C) return home();
  const host = C.host === S.you, leave = btn("Leave", "Leave this tournament", leaveIt);
  switch (C.phase) {
    case "lobby": {
      const n = C.seats.length + C.npcs, full = C.seats.length >= PLAYERS_MAX, set = (o) => (Object.assign(picks, o), store.set(PICKS, picks), send({ op: "set", ...o }));
      return {
        head: [
          h("div.st-codeline", h("div", h("small", "Party code"), h("b.st-code", { "aria-label": `Party code ${C.code.split("").join(" ")}` }, C.code)), btn("📋 Copy code", "Copy the code to send to your Frens", () => copyCode(C.code, tell)), S.guest ? null : inviteButton(C.code, { className: "gf-btn" })),
        ],
        body: [people(C), ...(host ? settings(C, PLAYERS_MAX - C.seats.length, set) : [h("p.gf-dim", `${lengthOf(C.games).name}. ${C.npcs ? `${C.npcs} computer player${C.npcs > 1 ? "s" : ""}, ${C.level}.` : "Live players only."}`)])],
        foot: [
          host ? h("button.gf-btn.primary", { type: "button", "data-tip": n < PLAYERS_MIN ? "It takes two: share your code, or add a computer player" : "Toss for the first pick", disabled: n < PLAYERS_MIN, onclick: () => send({ op: "start" }) }, "▶ Start") : h("span.st-wait", `Waiting for ${nameOf(C.host)} to start`),
          h("span.st-wait", full ? "Full" : `${C.seats.length + C.npcs} of ${PLAYERS_MAX}`),
          leave,
        ],
      };
    }
    case "call":
      return {
        body: [C.caller === S.you ? h("div.st-sides", ["heads", "tails"].map((side) => h("button.st-side", { type: "button", "data-tip": `Call ${side}`, onclick: () => send({ op: "call", side }) }, side === "heads" ? h("img", { src: "/img/sendy.png", alt: "", width: 56, height: 56 }) : h("span", { "aria-hidden": "true" }, "🚀"), h("b", side === "heads" ? "Heads" : "Tails")))) : h("p.st-big", `${nameOf(C.caller)} is calling the coin…`), h("p.st-time", count(), " seconds to call")],
        foot: [leave],
      };
    case "toss": {
      const coin = C.toss.kind === "coin", on = landed();
      return {
        body: coin
          ? [h("p.st-big", on ? `${C.toss.side === "heads" ? "Heads" : "Tails"}: ${C.toss.order[0] === S.you ? "you go" : `${nameOf(C.toss.order[0])} goes`} first` : "In the air…"), h("p.gf-dim", "Then you take turns to pick.")]
          : [h("h2", on ? "Who picks when" : "Rolling for the first pick"), h(`ol.st-rolls${on ? "" : ".on-air"}`, (on ? C.toss.rolls : [...C.toss.rolls].sort((a, b) => a.id - b.id)).map((r) => h(`li${r.id === S.you ? ".me" : ""}`, h("span", nameOf(r.id)), h("b", on ? r.rolls.map((v) => "⚀⚁⚂⚃⚄⚅"[v - 1]).join(" ") : "…"), on ? h("small", r.rolls.join(", then ")) : null))), on && C.toss.rolls.some((r) => r.rolls.length > 1) ? h("p.gf-dim", "Level rolls went again.") : null],
        foot: [leave],
      };
    }
    case "pick": {
      const me = C.picker === S.you, free = C.offers.filter((o) => !o.why);
      if (me && S.how) return howScreen(C, leave);
      return {
        head: [h("div.st-top", track(C), mine(C))],
        body: [
          h("div.st-games", { role: "group", "aria-label": me ? "Pick the next game" : "The games" }, C.offers.map((o) => {
            const g = GAME.get(o.id);
            return h(`button.st-game${C.draft?.id === o.id ? ".eyed" : ""}`, { type: "button", disabled: !me || Boolean(o.why), "data-tip": o.why ? `${g.name}: ${o.why.toLowerCase()}` : me ? `${g.name}: pick how it's played` : g.name, onclick: () => (SFX.play("select"), choose(o.id)) }, h("span", { "aria-hidden": "true" }, g.icon), h("b", g.name), o.why ? h("small", o.why) : null);
          })),
          C.n ? table(C) : null,
        ],
        foot: [me ? btn("🎲 Surprise me", "Let Sendy draw the game and how it's played", () => send({ op: "pick", game: "any" }), free.length ? "" : ".primary") : h("span.st-wait", C.tie ? "Sendy draws the game" : `${nameOf(C.picker)} picks`), h("span.st-time", count(), " s"), leave],
      };
    }
    case "play": {
      const g = C.game, going = S.goAt > 0;
      // (out of a battle royale, or too late for its start: the others play it out)
      if (g.out?.includes(S.you)) return { head: [track(C)], body: [h("p.st-big", g.late?.includes(S.you) ? "You missed the start" : "You're out"), h("p.gf-dim", `${g.late?.includes(S.you) ? "Playing" : "Still standing"}: ${listOf(standing(C))}`), g.left != null ? h("p.st-time", count(), " left at most") : null, table(C)], foot: [leave] };
      if (S.pass) return { head: [track(C)], body: [h("p.st-big", going ? ["Going in ", h("b.st-count", { "data-go": "" }, String(Math.max(1, Math.ceil((S.goAt - performance.now()) / 1000))))] : `${g.name} is on`), C.n ? table(C) : null], foot: [h("button.gf-btn.primary", { type: "button", "data-tip": `Into ${g.name}`, onclick: enter }, going ? "▶ Go now" : "▶ Back into the game"), leave] };
      return { head: [track(C)], body: [h("p.st-big", `${listOf((C.tie ?? C.seats.map((s) => s.id)).map(nameOf))} ${C.tie ? "play the tiebreaker" : "are playing"}`), g.left != null ? h("p.st-time", count(), " left at most") : null, table(C)], foot: [leave] };
    }
    case "board":
      return { head: [track(C)], body: [table(C, C.results.at(-1))], foot: [h("span.st-wait", C.seats.some((s) => !s.gone && !s.npc && !s.back) ? "Waiting for everyone to be back" : C.n >= C.games ? "Adding it up…" : "Next pick coming up"), leave] };
    case "over":
      return {
        head: [track(C)],
        body: [table(C)],
        foot: [host ? h("button.gf-btn.primary", { type: "button", "data-tip": "Same party, another tournament", onclick: () => send({ op: "again" }) }, "▶ Play again") : h("span.st-wait", `${nameOf(C.host)} can start another`), leave],
      };
  }
  return { body: [], foot: [leave] };
}
function home() {
  const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", maxlength: "200", value: "" });
  const join = (c = readCode(code.value)) => (c.length !== CODE_LEN ? tell(CODE_WORDS) : send({ op: "join", code: c }));
  code.addEventListener("input", () => readCode(code.value).length === CODE_LEN && code.value.length > CODE_LEN && (code.value = readCode(code.value)));
  const set = (o) => (Object.assign(picks, o), store.set(PICKS, picks), draw());
  return {
    head: [h("h1.gf-title", "🏆 Send Tournaments"), h("p.gf-dim", "Every game, one table. Win the toss, pick a game, take the cup.")],
    body: [
      asked ? h("div.st-invite", h("b", `You're invited to ${asked}`), btn("Join", "Join the tournament you were invited to", () => join(asked), ".primary")) : null,
      h("form.st-line.st-join", { onsubmit: (e) => (e.preventDefault(), join()) }, h("h2", "Got a code?"), code, h("button.gf-btn", { type: "submit", "data-tip": "Join the tournament with this code" }, "Join")),
      ...settings(picks, PLAYERS_MAX - 1, set),
    ],
    foot: [btn("＋ Start a tournament", "Start a party of up to eight and get its code", () => send({ op: "new", ...picks }), asked ? "" : ".primary"), h("a.gf-btn", { href: "/", "data-tip": "Back to the launch pad" }, "← Launch pad")],
  };
}

// (a panel redrawn under a finger loses the tap: it waits for the finger to lift)
let pressing = false, later = false;
addEventListener("pointerdown", () => (pressing = true), true);
const lifted = () => ((pressing = false), later && ((later = false), setTimeout(draw, 60)));
addEventListener("pointerup", lifted);
addEventListener("pointercancel", lifted);
function draw() {
  if (pressing) return void (later = true);
  const C = S.cup, phase = C?.phase ?? "home", typed = panel.querySelector("input.gf-code"), text = typed?.value, on = typed && document.activeElement === typed;
  const [big, line] = headline(C), small = line.split(" · ").map((p) => p.replaceAll(" ", "\u00a0")).join(" · "); // (a line too long breaks between its parts)
  if (call.dataset.said !== `${big}|${small}`) (call.dataset.said = `${big}|${small}`), call.replaceChildren(...[big && h("b", big), small && h("span", small)].filter(Boolean));
  const { head = [], body = [], foot = [] } = screen(), step = `${phase}${S.how ? ":how" : ""}`, same = S.shown === step, keys = !same && panel.querySelector(":focus-visible"), back = same ? holdFocus(panel) : null;
  panel.dataset.phase = phase;
  panel.replaceChildren(h("div.st-head", head), h("div.st-body", body), h("div.st-foot", foot));
  const input = panel.querySelector("input.gf-code");
  if (input && text) input.value = text;
  if (on && input) input.focus();
  else if (keys) panel.querySelector('.st-body [aria-pressed="true"], .st-body button:not(:disabled), .st-foot button')?.focus({ preventScroll: true }); // (on by the keyboard)
  else back?.();
  S.shown = step;
  fitHow();
  fit();
}
setInterval(() => {
  const n = panel.querySelector("[data-left]"), g = panel.querySelector("[data-go]");
  if (n && S.until) n.textContent = clock(left()), n.classList.toggle("low", left() <= 10);
  if (S.goAt) {
    const s = Math.ceil((S.goAt - performance.now()) / 1000);
    if (g) g.textContent = String(Math.max(1, s));
    if (s <= 0) enter();
  }
}, 200);
draw();
expose("sendTournaments", { S, send, enter, get stage() { return stage; } });
