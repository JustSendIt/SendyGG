// Each game's end, as the results screen's rows (sheet.js showResults): pure, so the tests check each game's order.
// A row: { id, name, you, winner, place, npc, guest, look, main, detail, xp }. `place` is the game's own order (1st,
// 2nd …; tied rows share one); the sheet puts the winners first and the rest by place. A game whose places are a
// finishing order (a race, a golf party) says `order: "finish"`, and a round played alone `solo`: Sendy's celebration
// reads them (rank.js celebrationOf: a podium is only a podium where there was a field to beat).
//   colosseumSheet(res, { you })   sportsSheet(over, { you, members, rules })   golfSheet(view, { you })
//   racingSheet(last, { you, members })   surfingSheet(last, { you, members })   climbingSheet(last, { you, members, wallName })   circuitSheet(race, { you })
import { MODES, TEAMS } from "../meta/colosseum/rules.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** m:ss.mmm (a race time) or s.mmm under a minute. */
export function fmtMs(ms) {
  if (!Number.isFinite(ms)) return "—";
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  return m ? `${m}:${s.toFixed(3).padStart(6, "0")}` : s.toFixed(3);
}
const lookOf = (sendling) => (sendling ? { sendling } : null);
/** Places from a sort: 1, 2, 2, 4 … (rows equal by `same` share one). */
function placed(rows, cmp, same = (a, b) => cmp(a, b) === 0) {
  const s = rows.slice().sort(cmp), out = [];
  for (let k = 0; k < s.length; k++) out.push({ ...s[k], place: k && same(s[k - 1], s[k]) ? out[k - 1].place : k + 1 });
  return out;
}

/** The Send Colosseum's "over" (colosseum.mjs finish: res.table): rounds won, then knockouts, then damage. */
export function colosseumSheet(res, { you = null } = {}) {
  const teams = MODES[res.mode]?.teams;
  const rows = placed(res.table, (a, b) => b.wins - a.wins || b.kos - a.kos || b.dmg - a.dmg).map((r) => ({
    id: r.id,
    name: r.name,
    you: r.id === you,
    winner: res.winner !== "draw" && r.side === res.winner,
    place: r.place,
    guest: Boolean(r.guest),
    npc: Boolean(r.npc),
    look: lookOf(r.look),
    color: teams ? (r.team ? "#ffffff" : "#c6f000") : r.npc ? r.colors?.primary : undefined,
    main: plural(r.wins, "round"),
    detail: [teams ? TEAMS[r.team]?.name : "", plural(r.kos, "KO"), plural(r.downs, "down"), `${r.dmg} damage`, r.gone ? "left the fight" : ""].filter(Boolean).join(" · "),
    xp: r.xp ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  const title = res.winner === "draw" ? "A draw" : mine ? (mine.winner ? "You win! 🏆" : "Not this time") : res.line;
  return { emoji: "⚔️", title, sub: `${res.line} · ${MODES[res.mode]?.name ?? ""}, ${plural(res.rounds, "round")}${res.walkover ? " · a walkover: on nobody's board" : res.npcs ? " · computer fighters: the board counts live wins" : ""}`, rows };
}

/**
 * A Send Sports match's "over" (sports.mjs finish: { res, players: [{ id, name, side, sendling, npc, guest, score,
 * detail, xp }] }): the winning side first; within a side, by its own score (a bowler's game) where the sport keeps one.
 */
export function sportsSheet(over, { you = null, sportName = "", emoji = "🏟️" } = {}) {
  const res = over.res, players = over.players ?? [];
  const sideScore = (s) => (Array.isArray(res.score) ? res.score[s] : null);
  const rows = placed(
    players,
    (a, b) => (res.winner === -1 ? 0 : (b.side === res.winner) - (a.side === res.winner)) || (b.score ?? -1) - (a.score ?? -1),
    (a, b) => a.side === b.side && (a.score ?? -1) === (b.score ?? -1),
  ).map((p) => ({
    id: p.id,
    name: p.name,
    you: p.id === you,
    winner: res.winner !== -1 && p.side === res.winner,
    place: p.place,
    npc: Boolean(p.npc),
    guest: Boolean(p.guest),
    look: lookOf(p.sendling),
    main: String(p.score ?? sideScore(p.side) ?? ""),
    detail: [p.side ? "Away" : "Home", p.detail ?? ""].filter(Boolean).join(" · "),
    xp: p.xp ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  const title = res.winner === -1 ? "A draw" : mine ? (mine.winner ? "You win! 🏆" : "You lose") : res.line;
  return { emoji, title, sub: `${sportName ? `${sportName} · ` : ""}${res.line}`, rows };
}

/**
 * A Send Golf party's standings once everyone has finished (golf.mjs: standings [{ id, name, par, strokes, thru, done }],
 * result.winners): fewest strokes, to par; each row's card.
 */
export function golfSheet(view, { you = null, cards = {}, xp = {} } = {}) {
  const win = new Set(view.result?.winners ?? []);
  const rows = placed(view.standings, (a, b) => a.strokes - b.strokes || a.par - b.par).map((s) => ({
    id: s.id,
    name: s.name,
    you: s.id === you,
    winner: win.has(s.id),
    place: s.place,
    look: lookOf(s.sendling),
    main: `${s.strokes} (${s.par === 0 ? "E" : s.par > 0 ? `+${s.par}` : s.par})`,
    detail: cards[s.id] ? `card ${cards[s.id].join(" ")}${s.done ? "" : " · didn't finish"}` : `${plural(s.thru, "hole")}${s.done ? "" : " · didn't finish"}`,
    xp: xp[s.id] ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  const solo = rows.length === 1;
  return { emoji: "⛳", title: solo ? "Round done" : mine ? (mine.winner ? "You win! 🏆" : `You finished ${ordinal(mine.place)}`) : "Round over", sub: solo ? `${rows[0].main} · ${plural(view.standings[0].thru, "hole")}` : `Fewest strokes wins · ${plural(rows.length, "player")}`, rows: solo ? rows.map((r) => ({ ...r, winner: false })) : rows, order: "finish", solo };
}

/**
 * A Send Racing race's end (racing.mjs endRace: last.rows [{ id, name, place, result: { ms, best, splits } | { dnf },
 * npc, late }]): its finishing order; a time and its laps, or why it didn't finish.
 */
export function racingSheet(last, { you = null, members = [], xp = {}, courseName = "" } = {}) {
  const look = (id) => members.find((m) => m.id === id)?.sendling ?? null;
  const rows = last.rows.map((r) => ({
    id: r.id,
    name: r.name,
    you: r.id === you,
    winner: r.id === last.winner,
    place: r.place,
    npc: Boolean(r.npc),
    look: lookOf(look(r.id)),
    main: r.result?.ms != null ? fmtMs(r.result.ms) : r.result?.dnf ? "DNF" : "—",
    detail: r.result?.ms != null ? [`best lap ${fmtMs(r.result.best)}`, r.result.splits?.length ? `laps ${r.result.splits.map(fmtMs).join(" · ")}` : "", r.result.jump ? "jumped the start (+penalty)" : "", r.late ? "joined late" : ""].filter(Boolean).join(" · ") : r.result?.dnf === "left" ? "left the race" : r.result?.dnf ? "out of time" : "",
    xp: r.xp ?? xp[r.id] ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  return { emoji: "🏎️", title: mine ? (mine.winner ? "You win! 🏆" : mine.main === "DNF" ? "Didn't finish" : `You finished ${ordinal(mine.place)}`) : "Race over", sub: `${courseName ? `${courseName} · ` : ""}${plural(last.laps, "lap")}`, rows, order: "finish" };
}

/**
 * A Send Surfing heat's end (surfing.mjs endHeat: last.rows [{ id, name, place, total, counts: [the waves that count],
 * waves: [[score, s in the tube, best move]], npc, late, left, xp }]): the order by total; the waves behind it.
 */
export function surfingSheet(last, { you = null, members = [], spotName = "" } = {}) {
  const look = (id) => members.find((m) => m.id === id)?.sendling ?? null, two = last.format === "heat";
  const say = (n) => (last.format === "tubes" ? `${n.toFixed(1)} s` : n.toFixed(2));
  const rows = last.rows.map((r) => {
    const best = r.waves.reduce((a, w) => (!a || w[0] > a[0] ? w : a), null);
    return {
      id: r.id,
      name: r.name,
      you: r.id === you,
      winner: r.id === last.winner,
      place: r.place,
      npc: Boolean(r.npc),
      look: lookOf(look(r.id)),
      main: say(r.total),
      detail: [r.waves.length ? plural(r.waves.length, "wave") : "no waves", two && r.counts.length ? r.counts.map((i) => r.waves[i][0].toFixed(2)).join(" + ") : "", best?.[2] ? `best: ${best[0].toFixed(2)}, ${best[2].toLowerCase()}` : "", r.late ? "came in late" : "", r.left ? "left the heat" : ""].filter(Boolean).join(" · "),
      xp: r.xp ?? 0,
    };
  });
  const mine = rows.find((r) => r.you);
  return { emoji: "🏄", title: mine ? (mine.winner ? "You win! 🏆" : `You finished ${ordinal(mine.place)}`) : "Heat over", sub: `${spotName ? `${spotName} · ` : ""}${{ heat: "your best two waves count", jam: "every wave counts", tubes: "the most seconds in the tube", airs: "your best three airs" }[last.format] ?? ""}`, rows, order: "finish" };
}

/**
 * A Send Climbing race's end (climbing.mjs endRace: last.rows [{ id, name, place, done (s, or null), best (m), npc, late,
 * left, xp }]): the order by time, then by height; each one's time up, or how far they got.
 */
export function climbingSheet(last, { you = null, members = [], wallName = "" } = {}) {
  const look = (id) => members.find((m) => m.id === id)?.sendling ?? null, first = last.rows.find((r) => r.done != null);
  const rows = last.rows.map((r) => ({
    id: r.id,
    name: r.name,
    you: r.id === you,
    winner: r.id === last.winner,
    place: r.place,
    npc: Boolean(r.npc),
    look: lookOf(look(r.id)),
    main: r.done != null ? fmtMs(r.done * 1000) : `${Math.round(r.best)} m`,
    detail: [r.done != null ? (r === first ? "first to the bell" : `+${(r.done - first.done).toFixed(2)} s`) : r.left ? "" : "didn't reach the top", r.late ? "came in late" : "", r.left ? "left the race" : ""].filter(Boolean).join(" · "),
    xp: r.xp ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  return { emoji: "🧗", title: mine ? (mine.winner ? "You win! 🏆" : `You finished ${ordinal(mine.place)}`) : "Race over", sub: `${wallName ? `${wallName} · ` : ""}first to the bell takes it`, rows, order: "finish" };
}

/**
 * A Send Skiing race's end (skiing.mjs endRace: last.rows [{ id, name, place, result: { ms, raw, missed } | { dnf },
 * npc, late, xp }]): the order by time; each time and the gates it missed (a biathlon's: the targets it hit of its
 * shots, result { hits, shots, pen }), or why there is none. A park event's
 * (last.event "park": result { score, ms, tricks, best }): the order by score; each score and its best trick. Curling
 * (last.curl { side, n }, `sides` their names and colors: curling.js SIDES): the side that scored, then the other.
 */
export function skiingSheet(last, { you = null, members = [], courseName = "", sides = [] } = {}) {
  const look = (id) => members.find((m) => m.id === id)?.sendling ?? null;
  if (last.curl) {
    // (curling: the end's points for the side nearest the button, and each one's own best stone)
    const { side: won = null, n = 0 } = last.curl, name = (k) => sides[k]?.name ?? "";
    const rows = last.rows.map((r) => {
      const at = r.result?.side ?? null, ours = won != null && at === won;
      return { id: r.id, name: r.name, you: r.id === you, winner: ours, place: r.place, npc: Boolean(r.npc), look: lookOf(look(r.id)), color: sides[at]?.tone, main: at == null ? "—" : plural(ours ? n : 0, "point"), detail: at == null ? "left the game" : [name(at), r.result.cm != null ? `best stone ${r.result.cm} cm from the button` : ""].filter(Boolean).join(" · "), xp: r.xp ?? 0 };
    });
    const mine = rows.find((r) => r.you);
    return { emoji: "🥌", title: won == null ? "A draw" : !mine ? `${name(won)} wins` : mine.winner ? "You win! 🏆" : "Not this time", sub: `${courseName ? `${courseName} · ` : ""}${won == null ? "nobody's stone in the house" : `${name(won)} ${n} – 0 ${name(1 - won)}`}`, rows };
  }
  if (last.event === "park") {
    const rows = last.rows.map((r) => ({
      id: r.id,
      name: r.name,
      you: r.id === you,
      winner: r.id === last.winner,
      place: r.place,
      npc: Boolean(r.npc),
      look: lookOf(look(r.id)),
      main: r.result?.score != null ? `${r.result.score.toLocaleString("en-US")} pts` : r.result?.dnf ? "DNF" : "—",
      detail: r.result?.d != null ? [r.result.d ? `${r.result.d} m` : "no jump", `style ${r.result.style ?? 0} of 60`, r.result.tele ? "telemark" : "", r.late ? "started late" : ""].filter(Boolean).join(" · ") : r.result?.score != null ? [r.result.best ? `best: ${r.result.best}` : "no tricks landed", `${plural(r.result.tricks ?? 0, "trick")} counted`, r.result.turns != null ? plural(r.result.turns, "turn") : "", r.late ? "started late" : ""].filter(Boolean).join(" · ") : r.result?.dnf === "left" ? "left the race" : r.result?.dnf === "time" ? "ran out of time" : r.result?.dnf ?? "",
      xp: r.xp ?? 0,
    }));
    const mine = rows.find((r) => r.you), hill = last.rows.some((r) => r.result?.d != null);
    return { emoji: hill ? "🦅" : "🏂", title: mine ? (mine.winner ? "You win! 🏆" : mine.main === "DNF" ? "Didn't finish" : `You finished ${ordinal(mine.place)}`) : hill ? "Jumps over" : "Run over", sub: `${courseName ? `${courseName} · ` : ""}${hill ? "the best jump takes it" : "the best score takes it"}`, rows, order: "finish" };
  }
  const rows = last.rows.map((r) => ({
    id: r.id,
    name: r.name,
    you: r.id === you,
    winner: r.id === last.winner,
    place: r.place,
    npc: Boolean(r.npc),
    look: lookOf(look(r.id)),
    main: r.result?.ms != null ? fmtMs(r.result.ms) : r.result?.dnf ? "DNF" : "—",
    detail: r.result?.ms != null && (last.sled || last.rink) ? [r.result.top ? `top speed ${Math.round(r.result.top * 3.6)} km/h` : "", r.late ? "started late" : ""].filter(Boolean).join(" · ") : r.result?.ms != null ? [r.result.shots ? `🎯 ${r.result.hits} of ${r.result.shots} hit${r.result.pen ? ` (+${r.result.pen / 1000} s)` : ""}` : "", r.result.missed ? `${plural(r.result.missed, "gate")} missed (+${r.result.missed * 2} s)` : r.result.shots ? "" : "every gate made", r.late ? "started late" : ""].filter(Boolean).join(" · ") : r.result?.dnf === "left" ? "left the race" : r.result?.dnf === "time" ? "ran out of time" : r.result?.dnf ?? "",
    xp: r.xp ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  // (an ice oval: laps, everyone at once)
  if (last.rink) return { emoji: last.motor === "bike" ? "🏍️" : last.motor ? "🏁" : "⛸️", title: mine ? (mine.winner ? "You win! 🏆" : mine.main === "DNF" ? "Didn't finish" : `You finished ${ordinal(mine.place)}`) : "Race over", sub: `${courseName ? `${courseName} · ` : ""}${plural(last.rink, "lap")}`, rows, order: "finish" };
  // (an ice track: one sled at a time, each on their own clock)
  if (last.sled) return { emoji: "🛷", title: mine ? (mine.winner ? "You win! 🏆" : mine.main === "DNF" ? "Didn't finish" : `You finished ${ordinal(mine.place)}`) : "Runs over", sub: `${courseName ? `${courseName} · ` : ""}the quickest run takes it`, rows, order: "finish" };
  return { emoji: "⛷️", title: mine ? (mine.winner ? "You win! 🏆" : mine.main === "DNF" ? "Didn't finish" : `You finished ${ordinal(mine.place)}`) : "Race over", sub: `${courseName ? `${courseName} · ` : ""}${plural(last.gates ?? 0, "gate")}`, rows, order: "finish" };
}

/** The Send Sky Circuit's race (circuit.mjs: racers [{ id, name, place, ms, laps: [ms], dnf, npc, xp }]). */
export function circuitSheet(race, { you = null } = {}) {
  const rows = race.racers.map((r) => ({
    id: r.id,
    name: r.name,
    you: r.id === you,
    winner: r.place === 1 && r.ms != null,
    place: r.place,
    npc: Boolean(r.npc),
    look: lookOf(r.sendling),
    main: r.ms != null ? `${r.est ? "~" : ""}${fmtMs(r.ms)}` : "DNF",
    detail: r.ms != null ? [r.laps?.length ? `laps ${r.laps.map(fmtMs).join(" · ")}` : "", r.est ? "placed by its pace" : "", r.jump ? "jumped the start (+5 s)" : ""].filter(Boolean).join(" · ") : r.dnf ?? "",
    xp: r.xp ?? 0,
  }));
  const mine = rows.find((r) => r.you);
  return { emoji: "🏁", title: mine ? (mine.winner ? "You win! 🏆" : mine.main === "DNF" ? "Didn't finish" : `You finished ${ordinal(mine.place)}`) : "Race over", sub: `Send Sky Circuit · ${plural(race.laps, "lap")}`, rows, order: "finish" };
}

export const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 >= 11 && n % 100 <= 13) || n % 10 > 3 ? 0 : n % 10]}`;
