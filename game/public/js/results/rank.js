// What every game's results screen and board share (owner, 2026-12-06: "after each game show a result page that shows the
// winners and losers and the results of any stakes. And also show the real top scores of each game on the
// leaderboard"). Pure, no DOM: the server's boards and the tests import it too.
// - The order a game's results are shown in: its winners first, then everyone else in the game's own order (place).
// - A stakes summary from the server's settlement of a party's pot (sports.mjs: only once the diamond has settled it or
//   given it back; before that it says so and claims nothing): the pot, what each winner was paid (an even split,
//   the remainder to the first, as StakesFacet.stakesSettle pays it), or every stake back.
// - The boards' spans: today (from midnight UTC), this week (from Monday's midnight UTC), all time.

/** The boards' spans, in the order their tabs show. */
export const SPANS = [
  { id: "today", name: "Today" },
  { id: "week", name: "This week" },
  { id: "all", name: "All time" },
];
const DAY = 86_400_000;
/** When a span starts (ms): midnight UTC today, Monday's midnight UTC, or 0 for all time. */
export function spanStart(span, now = Date.now()) {
  const day = Math.floor(now / DAY) * DAY;
  if (span === "today") return day;
  if (span === "week") return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;
  return 0;
}
/** A span's id from a request (anything else is all time). */
export const spanOf = (v) => (SPANS.some((s) => s.id === v) ? v : "all");

/**
 * A game's results in the order they're shown: the winners first, then the rest by `place` (1 first; a row without one
 * after those with), and in the order given where nothing else tells them apart. Rows keep every field; each gets
 * `rank` (1-based, shared by rows that tie on `place` and winning).
 */
export function orderRows(rows) {
  const out = rows.map((r, i) => ({ r, i })).sort((a, b) => Number(Boolean(b.r.winner)) - Number(Boolean(a.r.winner)) || (a.r.place ?? Infinity) - (b.r.place ?? Infinity) || a.i - b.i);
  let rank = 0, prev = null;
  return out.map(({ r }, k) => {
    const key = `${Boolean(r.winner)}:${r.place ?? "-"}`;
    if (key !== prev || r.place == null) rank = k + 1;
    prev = key;
    return { ...r, rank };
  });
}

/**
 * How Sendy celebrates a game's end for the player reading its results (engine/celebrate.js, called once by the
 * sheet for every game): a win is a cut scene; so is a place on the podium of a finishing order (a race, a golf party:
 * `order: "finish"`, with three or more in it) and a round finished alone (`solo`); anyone else who finished gets a
 * small "good game". Nothing for a spectator or for one who didn't finish. → { kind, tier, title, sub, place } | null
 */
export function celebrationOf({ rows = [], sub = "", order = "", solo = false } = {}) {
  const ordered = orderRows(rows), mine = ordered.find((r) => r.you);
  if (!mine || mine.main === "DNF") return null;
  if (mine.winner) return { kind: "win", tier: "big", title: "You win!", sub };
  if (solo) return { kind: "finish", tier: "big", title: "Round done!", sub };
  const place = mine.place ?? mine.rank;
  if (order === "finish" && ordered.length >= 3 && (place === 2 || place === 3)) return { kind: "podium", tier: "big", title: place === 2 ? "2nd place!" : "3rd place!", sub, place };
  return { kind: "nice", tier: "small", title: "Good game!", sub: "" };
}

/** Wei (a decimal string) as a short amount: 10.5, 0.002. */
export function fmtWei(wei) {
  const v = BigInt(wei ?? 0), whole = v / 10n ** 18n, frac = (v % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "").slice(0, 4);
  return frac ? `${whole}.${frac}` : `${whole}`;
}
export const unitOf = (kind) => (kind === "power" ? "Send Power" : kind === "eth" ? "ETH" : "$SEND");
/** An amount of a kind of stake in words: "100 Send Power", "10.5 $SEND" (wei), "0.01 ETH" (wei). */
export const amountOf = (kind, n) => `${kind === "power" ? Number(n ?? 0).toLocaleString("en-US") : fmtWei(n)} ${unitOf(kind)}`;

/**
 * The stakes summary from the server's settlement: { state: "pending" | "settled" | "refunded", kind, amount (each
 * stake, wei), stakers: [{ account, name }], winners: [account] (settled), how (refunded: why) } →
 * { state, unit, pot (wei), paid: [{ account, name, wei }], back: [{ account, name, wei }], line }.
 * Nothing is claimed while it's pending: the diamond hasn't paid anyone yet.
 */
export function stakesSummary(st) {
  if (!st) return null;
  const stakers = st.stakers ?? [], power = st.kind === "power", each = BigInt(st.amount ?? 0), pot = each * BigInt(stakers.length), words = amountOf(st.kind, pot);
  const nameOf = (a) => stakers.find((s) => s.account === a)?.name ?? `Send ID #${a}`;
  const out = { state: st.state, kind: st.kind, unit: unitOf(st.kind), pot: String(pot), each: String(each), paid: [], back: [], line: "" };
  if (st.state === "settled" && st.winners?.length) {
    const tie = st.tie ?? st.winners.length === stakers.length;
    // (Send Power: each winner's share as the server worked it out, less SendRH.com's 1%; a pot on the diamond: an even split, the rest to the first)
    const n = BigInt(st.winners.length), share = power ? BigInt(st.share ?? (tie ? each : pot / n)) : pot / n, rest = power ? 0n : pot - share * n;
    out.paid = st.winners.map((a, i) => ({ account: a, name: nameOf(a), wei: String(i === 0 ? share + rest : share) }));
    out.line = tie ? `${words}: a draw, everyone's own back` : `${words}: ${st.winners.length === 1 ? "all to the winner" : `shared by ${st.winners.length} winners`}${power ? ", less 1%" : ""}`;
  } else if (st.state === "refunded") {
    out.back = stakers.map((s) => ({ account: s.account, name: s.name, wei: String(each) }));
    out.line = `${words} called off${st.how ? ` (${st.how})` : ""}: everyone's own went back`;
  } else out.line = `${words}: settling ${power ? "on SendRH.com" : "on the diamond"}…`;
  return out;
}
