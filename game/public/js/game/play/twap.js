// Oracle Tower: the price oracle of Send Valley (TwapFacet), kept by Sendy.
// Snapshots of the SEND/ETH pool's cumulative prices, at least 15 minutes apart,
// become time-weighted averages that POL and the Fee Mill trust over spot.
//   The telescope        every snapshot as a star on the price chart
//   The clockwork        the time machine, and a night watch that feeds the oracle
//   Ask the oracle       a time-weighted price over a window, against spot
//   Visitors             the cast trade a little and take snapshots of their own
//   Star charts          every observed pool and the oracle's fixed numbers
//   Astronomer's desk    the owner's fee, floor, fee withdrawal and reset
import { C, NET, fmtAmount, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, refuse, span } from "../../screens/kit.js";
import { E18, ETH, SEND, ensureEth, ethAmount, ethShortfall, ethText, num, otherThan, sig, tryView, now } from "../../screens/farms/common.js";
import { TWAP_STATUS, castSwap } from "../../screens/farms/dex.js";
import { burst, countUp, flash, floatText } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { whole as int } from "../../helpers.js";

const Q112 = 2 ** 112;
const poolIdOf = () => tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n).then((x) => x ?? 0n);
const statusText = (s) => TWAP_STATUS[Number(s)] ?? `status ${s}`;
const ago = (t, ts) => (Number(ts) ? (t - Number(ts) <= 0 ? "just now" : `${span(t - Number(ts))} ago`) : "never");
const castLine = (i, label) => `${CAST[i].emoji} ${CAST[i].name()}: ${label}`;
/** A collapsed drawer of secondary stations under the main ones, so the page stays short (on phones most of all). */
const fold = (title, tip, ...stations) => h("details.pl-twap-fold", h("summary.pl-twap-foldsum", { "data-tip": tip }, title), grid(...stations));
/** Every owner-only station, folded away at the bottom: shown to everyone, playable by the owner. */
const ownerDesk = (...stations) => fold("👑 Owner's desk", "The owner's instruments for the oracle. Anyone may look; only the diamond's owner may use them (others are refused by the contract).", ...stations);
const shown = new Map();
function rolling(key, value, format) {
  const el = h("span.pl-twap-roll", format(value));
  const prev = shown.get(key);
  shown.set(key, value);
  if (prev !== undefined && prev !== value) requestAnimationFrame(() => countUp(el, prev, value, { ms: 800, format }));
  return el;
}

/** Everything the tower shows about the SEND/ETH pool's oracle, in one read. */
async function sky() {
  const id = await poolIdOf();
  if (!id) return { id: 0n };
  const [o, list, cfg, can, latest, pool, t] = await Promise.all([
    view("TwapFacet", "twapOracle", [id]),
    view("TwapFacet", "twapObservations", [id]),
    view("TwapFacet", "twapConfig", []),
    view("TwapFacet", "twapCanUpdate", [id]),
    view("TwapFacet", "twapLatest", [id]),
    view("AmmViewFacet", "ammPool", [id]),
    now(),
  ]);
  const eth = pool.token0 === ETH ? pool.reserve0 : pool.reserve1;
  const send = pool.token0 === ETH ? pool.reserve1 : pool.reserve0;
  return { id, o, list: [...list], cfg, can, latest, pool, t, eth, send, idle: t - Number(pool.blockTimestampLast) };
}

/** Takes a snapshot as `from` (the player by default), paying the update fee from ledger ETH (topped up from the wallet). */
async function snapshot(from = me(), label = "Oracle snapshot") {
  const id = await poolIdOf();
  if (!id) throw refuse("There is no pool to watch: open the Riverside Market first.");
  const [can, cfg, t, o] = await Promise.all([view("TwapFacet", "twapCanUpdate", [id]), view("TwapFacet", "twapConfig", []), now(), view("TwapFacet", "twapOracle", [id])]);
  if (o.ownerOnlyNext && (!G.owner || String(from).toLowerCase() !== G.owner.toLowerCase())) throw refuse(`The oracle is still bootstrapping (${Number(o.count)} of 4): the first four snapshots are the diamond's owner's, and twapUpdate refuses anyone else until they are in.`);
  if (!can.ok) throw refuse(`Snapshots are at least 15 minutes apart: the next one is ready in ${span(Number(can.readyAt) - t)}. ${NET.timeMachine ? "Wind the clock forward." : "Come back then (the testnet runs on real time)."}`);
  if (from === me()) return sendAs("TwapFacet", "twapUpdate", [id], { value: await ethShortfall(cfg.updateFee), label });
  await ensureEth(cfg.updateFee, from);
  return sendAs("TwapFacet", "twapUpdate", [id], { from, label });
}

export default {
  hostWho: "sendy",
  host: async () => {
    const s = await sky().catch(() => ({ id: 0n }));
    if (!s.id) return "The telescope has nothing to point at yet: open the Riverside Market and come back.";
    if (Number(s.o.consultStatus) === 0) return "The oracle is answering! Every snapshot keeps the average honest. POL and the Fee Mill read it before they trust a price.";
    return `The oracle can't answer yet: ${statusText(s.o.consultStatus).toLowerCase()}. Take snapshots 15 minutes apart and it wakes up.`;
  },
  get intro() {
    return [
      { act: "point", text: "Welcome to the Oracle Tower! Up here we watch the river's price through a telescope." },
      { act: "grin", text: "Each snapshot (twapUpdate) records the pool's running price memory. Two snapshots apart in time give an average nobody can fake with one big trade." },
      NET.timeMachine
        ? { act: "wink", text: "As the owner, you write the first four. Then anyone can. Keep them 15 minutes apart: the time machine helps." }
        : { act: "wink", text: "The owner writes the first four; after that anyone can. They're 15 real minutes apart here, and a 30-minute average needs a clean one at least half an hour old. Feed it, then come back." },
    ];
  },

  /** The badge: the oracle needs feeding and a snapshot can be taken now. */
  async ready(ctx) {
    const id = await poolIdOf();
    if (!id) return null;
    const [can, o] = await Promise.all([view("TwapFacet", "twapCanUpdate", [id]), view("TwapFacet", "twapOracle", [id])]);
    // only when a snapshot would go through now: spacing passed, and the bootstrap ones are the owner's
    if (o.ownerOnlyNext && !ctx.isOwner()) return null;
    return can.ok && Number(o.consultStatus) !== 0 ? { count: 1, text: "Oracle Tower: the oracle needs a snapshot" } : null;
  },

  async play(root, ctx) {
    useCss("css/play/twap.css");
    const id = await poolIdOf();
    if (!id) {
      root.append(
        grid(
          station({
            icon: "🔭",
            title: "Nothing to watch yet",
            desc: "The oracle watches the SEND/ETH pool, and the pool isn't open. Pour the first liquidity at the Riverside Market, then come back up.",
            wide: true,
            glow: true,
            actions: [verb("Walk to the Riverside Market", "Goes to the market, where the first deposit opens the pool", async () => true, { icon: "🔁", big: true, step: "f-twap", after: () => ctx.go("amm") })],
          }),
        ),
        ownerDesk(deskStation()),
      );
      return;
    }
    const tele = telescope(ctx);
    root.append(grid(tele.station, askOracle(), visitors()), fold("🗺️ Star charts", "The oracle's records: every pool it watches and the numbers it never changes", starCharts()), ownerDesk(deskStation()));
  },
};

// --- the telescope: snapshots on the chart --------------------------------------------------------
function telescope(ctx) {
  let lastCount = null;
  let snap = null, watch = null;
  const view_ = live(async () => {
    const s = await sky();
    if (!s.id) return h("p.dim", "No pool.");
    // the big button is the one that can succeed now: a snapshot, or the night watch while the 15 minutes run
    const canSnap = s.can.ok && (!s.o.ownerOnlyNext || ctx.isOwner());
    snap?.classList.toggle("verb-big", canSnap);
    watch?.classList.toggle("verb-big", !canSnap);
    if (watch) canSnap ? watch.removeAttribute("data-step") : watch.setAttribute("data-step", "f-twap");
    if (watch && !NET.timeMachine) watch.hidden = canSnap;
    const fresh = lastCount !== null && Number(s.o.count) > lastCount;
    lastCount = Number(s.o.count);
    const status = Number(s.o.consultStatus);
    const ring = h(
      "div.pl-twap-ring",
      { role: "img", "aria-label": `${s.list.length} of 48 snapshot slots used` },
      Array.from({ length: 48 }, (_, i) => {
        const ob = s.list[i];
        return h(`i.pl-twap-slot${ob ? (ob.bypassed ? ".bypass" : ".on") : ""}${ob && i === s.list.length - 1 ? ".newest" : ""}`, { "data-tip": ob ? `Snapshot ${Number(s.o.count) - s.list.length + i + 1}: ${ob.bypassed ? "bypassed (never an end of an average)" : "clean"}, ${ago(s.t, ob.timestamp)}` : "An empty slot: the ring keeps the 48 newest" });
      }),
    );
    const floorOk = s.o.liquidity >= s.o.minLiquidity;
    return h(
      "div.stack",
      h(
        "div.row.pl-twap-chips",
        h(`span.chip.${status === 0 ? "green" : "gold"}`, { "data-tip": "twapOracle.consultStatus: whether a 30-minute average can be read right now" }, status === 0 ? "✅ The oracle answers" : `⏳ ${statusText(status)}`),
        s.o.ownerOnlyNext ? h("span.chip.gold", { "data-tip": "Snapshots 1 to 4 are the owner's: 1-3 are bypassed bootstrap, the 4th sets the first baseline" }, `👑 Bootstrap: ${Math.min(4, Number(s.o.count))}/4`) : null,
        h("span.chip.ice", { "data-tip": "twapObservations: the ring keeps the 48 newest snapshots" }, `✨ ${s.list.length}/48 stars`),
        s.can.ok ? h("span.chip.green", { "data-tip": "twapCanUpdate: the 15-minute spacing has passed" }, "📸 Snapshot ready") : countdown(Number(s.can.readyAt), { prefix: "📸 Next snapshot in", ready: "📸 Snapshot ready", tip: `twapCanUpdate: snapshots are at least 15 minutes apart (chain time${NET.timeMachine ? "; the time machine moves it" : ": real minutes on the testnet"})`, onReady: () => document.querySelector('[data-fn~="TwapFacet.twapUpdate"]')?.classList.add("pl-twap-nudge") }),
      ),
      chart(s, fresh),
      ring,
      h(
        "div.pl-twap-stats",
        stat({ label: "Snapshots taken", value: rolling("count", Number(s.o.count), int), icon: "📸", kind: "ice", tip: "twapOracle.count: every snapshot ever written for this pool" }),
        stat({ label: "Newest", value: s.latest.exists ? ago(s.t, s.latest.obs.timestamp) : "none yet", icon: "🕰️", tip: "twapLatest: averages refuse once the newest snapshot is over 2 hours old" }),
        stat({ label: "Last trade", value: ago(s.t, s.pool.blockTimestampLast), icon: "🔁", kind: s.idle > Number(s.cfg.maxBridgingGap) ? "gold" : "", tip: "A pool untouched for over 2 hours integrates a price nobody arbitraged, so snapshots are bypassed until someone trades" }),
      ),
      meter({ label: "Pool depth vs the oracle's floor", value: s.o.minLiquidity ? Math.min(4, num(s.o.liquidity) / num(s.o.minLiquidity)) * 25 : 100, max: 100, kind: floorOk ? "green" : "gold", icon: "📏", text: floorOk ? `${sig(num(s.o.liquidity) / num(s.o.minLiquidity), 3)}× the floor` : "below the floor", tip: `√(reserve0 × reserve1) is ${sig(num(s.o.liquidity))}; snapshots need at least ${sig(num(s.o.minLiquidity))}` }),
      s.idle > Number(s.cfg.maxBridgingGap) ? h("p.pl-twap-warn", `🌙 No trade for ${span(s.idle)}: every snapshot is bypassed until someone trades. Ask a visitor to trade a little.`) : null,
      NET.timeMachine ? null : realTime(s, ctx),
      bootstrapPath(s),
    );
  });
  snap = verb(
    "Save today's price",
    "twapUpdate: records the pool's cumulative prices now. Costs the update fee in ledger ETH (topped up from your wallet). At least 15 minutes apart; the owner writes the first four.",
    () => snapshot(),
    {
      icon: "📸",
      big: true,
      fn: "TwapFacet.twapUpdate",
      xp: 20,
      sound: "beam",
      done: "Snapshot taken",
      after: (r, b) => {
        b.classList.remove("pl-twap-nudge");
        const e = eventOf(r, "TwapUpdated");
        flash("rgba(159,224,255,.3)", 300);
        const box = document.querySelector(".pl-twap-sky");
        if (box) burst(box, { kind: e?.bypassed ? "magic" : "stars", count: 30, up: 0.4 });
        floatText(b, e?.bypassed ? "✦ bypassed snapshot" : "✦ clean snapshot", { kind: e?.bypassed ? "info" : "gain", big: true });
      },
    },
  );
  const clocks = clockVerbs(() => view_.redraw());
  watch = clocks[0];
  return {
    redraw: () => view_.redraw(),
    station: station({
      icon: "🔭",
      title: "The telescope",
      desc: `Every snapshot is a star. The line between two stars is the pool's average price over that stretch of time, read from its cumulative prices: one big trade can't fake it. Snapshots are at least 15 minutes apart; ${NET.timeMachine ? "wind the clock or keep the night watch" : "on the testnet those are real minutes, so take one and come back"}.`,
      wide: true,
      glow: true,
      children: [view_],
      actions: [snap, ...clocks],
    }),
  };
}

/**
 * The testnet's clock (no time machine): when the next snapshot may be taken, when a 30-minute
 * average should answer, and who may write the bootstrap ones. Every time is read from the chain.
 */
function realTime(s, ctx) {
  const status = Number(s.o.consultStatus);
  const rows = [];
  if (s.o.ownerOnlyNext && !ctx.isOwner()) rows.push(h("p.dim", `👑 The oracle is still bootstrapping (${Number(s.o.count)} of 4): the first four snapshots are the diamond's owner's (twapUpdate refuses anyone else). Once they're in, anyone may feed it.`));
  if (status !== 0 && s.list.length) {
    // a consult needs a clean snapshot at least 30 minutes old (and no bypassed one after it): when does that come?
    let lastBypass = -1;
    s.list.forEach((ob, i) => ob.bypassed && (lastBypass = i));
    const clean = s.list[lastBypass + 1];
    if (clean && !s.latest.obs.bypassed) {
      const at = Number(clean.timestamp) + 1800;
      if (at > s.t) rows.push(h("div.row", h("span.dim", "A 30-minute average"), countdown(at, { prefix: "should answer in", ready: "should answer now", tip: "The oldest clean snapshot after the last bypassed one turns 30 minutes old then (twapObservations). Keep the newest under 2 hours old." })));
    } else if (!s.o.ownerOnlyNext) rows.push(h("p.dim", "📸 The newest snapshot is bypassed (a bootstrap, a big price step, or a quiet pool), so the next clean one starts the 30-minute clock. Take it as soon as the spacing allows, after a trade if the pool has been quiet for 2 hours."));
  }
  return rows.length ? h("div.stack", rows) : null;
}

/** The steps to a working oracle, ticked from the chain. */
function bootstrapPath(s) {
  const n = Number(s.o.count);
  const status = Number(s.o.consultStatus);
  const steps = [
    [n >= 3, "Three bootstrap snapshots (bypassed)"],
    [n >= 4, "A fourth sets the first baseline"],
    [n >= 5, "One more, 15 minutes later"],
    [status === 0, "Wait out 30 minutes: the average answers"],
  ];
  if (status === 0 && n >= 5) return null;
  return h("ol.pl-twap-path", steps.map(([ok, t]) => h(`li${ok ? ".done" : ""}`, h("span", { "aria-hidden": "true" }, ok ? "✅" : "⬜"), " ", t)));
}

/** The price chart: average SEND per ETH between snapshots, plus spot now. */
function chart(s, fresh) {
  const list = s.list;
  const spot = num(s.send) / Math.max(1e-18, num(s.eth));
  const seg = [];
  for (let i = 1; i < list.length; i++) {
    const dt = Number(list[i].timestamp) - Number(list[i - 1].timestamp);
    if (dt <= 0) continue;
    const diff = BigInt(list[i].price0Cumulative) - BigInt(list[i - 1].price0Cumulative);
    seg.push({ a: Number(list[i - 1].timestamp), b: Number(list[i].timestamp), v: Number(diff / BigInt(dt)) / Q112 });
  }
  const box = h("div.pl-twap-sky", { role: "img", "aria-label": `Price chart: ${list.length} snapshots, spot ${sig(spot, 6)} SEND per ETH` });
  box.append(h("span.pl-twap-scope", { "aria-hidden": "true" }, "🔭"));
  if (!list.length) {
    box.append(h("div.pl-twap-empty", h("b.display", "A clear, empty sky"), h("span", "No snapshots yet. Take the first one and a star appears.")));
    return box;
  }
  const t0 = Number(list[0].timestamp);
  const t1 = Math.max(s.t, t0 + 60);
  // stars sit evenly spaced (one slot per snapshot, the last slot is now); their times are in the tips
  const slots = list.length;
  const XI = (i) => 4 + (i / slots) * 90;
  const vals = [spot, ...seg.map((x) => x.v)];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < hi * 0.002) {
    lo = lo * 0.995;
    hi = hi * 1.005;
  }
  const padv = (hi - lo) * 0.18;
  lo -= padv;
  hi += padv;
  const Y = (v) => 88 - ((v - lo) / (hi - lo)) * 76;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "pl-twap-plot");
  const path = (d, cls) => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", cls);
    p.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(p);
  };
  for (const g of [0.25, 0.5, 0.75]) path(`M0,${12 + 76 * g} L100,${12 + 76 * g}`, "pl-twap-grid");
  if (seg.length) path(seg.map((x, i) => `${i ? "L" : "M"}${XI(i).toFixed(2)},${Y(x.v).toFixed(2)} L${XI(i + 1).toFixed(2)},${Y(x.v).toFixed(2)}`).join(" "), "pl-twap-steps");
  path(`M${XI(slots - 1).toFixed(2)},${Y(spot).toFixed(2)} L${XI(slots).toFixed(2)},${Y(spot).toFixed(2)}`, "pl-twap-spot");
  box.append(svg);
  list.forEach((ob, i) => {
    const v = i === 0 ? (seg[0]?.v ?? spot) : seg[i - 1]?.v ?? spot;
    const newest = i === list.length - 1;
    box.append(
      h(
        `span.pl-twap-star${ob.bypassed ? ".bypass" : ".clean"}${newest ? ".newest" : ""}${newest && fresh ? ".fresh" : ""}`,
        {
          style: { left: `${XI(i)}%`, top: `${Y(v)}%` },
          "data-tip": `Snapshot ${i + 1} of the ${list.length} kept: ${ob.bypassed ? "bypassed, never the end of an average" : "clean"}, ${ago(s.t, ob.timestamp)}. Average SEND per ETH up to it: ${sig(v, 6)}`,
          tabindex: "0",
        },
        ob.bypassed ? "✧" : "✦",
      ),
    );
  });
  box.append(
    h("span.pl-twap-now", { style: { top: `${Y(spot)}%` }, "data-tip": "The pool's spot price right now, from its reserves" }, `now ${sig(spot, 6)}`),
    h("span.pl-twap-axis.pl-twap-hi", sig(hi, 5)),
    h("span.pl-twap-axis.pl-twap-lo", sig(lo, 5)),
    h("span.pl-twap-axis.pl-twap-from", { "data-tip": "One star per snapshot kept, evenly spaced; hover a star for its time" }, `oldest star ${span(Math.max(0, t1 - t0))} ago`),
    h("span.pl-twap-axis.pl-twap-unit", "SEND per ETH"),
  );
  return box;
}

// --- the clockwork: the time machine and the night watch ---------------------------------------------
/** The night watch and the tower's time machine, as verbs for the telescope. */
function clockVerbs(redraw) {
  const jump = (sec, label, icon) =>
    verb(label, `Time machine: moves your private chain's clock forward ${span(sec)} (no transaction; it mines one empty block). Snapshots must be at least 15 minutes apart.`, async () => (await timeTravel(sec), true), { icon, kind: "ghost", xp: 5, quest: "time", sound: "time", done: `Time machine: +${span(sec)}`, local: true });
  if (!NET.timeMachine) {
    // the testnet's next useful thing while the spacing runs: a visitor's tiny trade keeps the pool "traded", so the next snapshot is clean
    const trader = otherThan(7);
    return [
      verb("Make a tiny trade", `${CAST[trader].name()} buys SEND with ${ethText(0.01)} ETH from their own account (AmmFacet.ammSwapExactIn). A pool untouched for 2 hours makes every snapshot bypassed; a trade keeps the next one clean.`, async () => {
        if (!(await poolIdOf())) throw refuse("The pool isn't open.");
        return castSwap(trader, "buy", ethAmount(0.01));
      }, { icon: "🔁", kind: "gold", xp: 10, sound: "swap", done: `${CAST[trader].name()} traded` }),
    ];
  }
  const watch = verb(
    "Keep the night watch",
    "Feeds the oracle for you, one real call at a time: a snapshot (twapUpdate) whenever one is allowed, then +15 minutes on the time machine, until a 30-minute average answers (always at least one snapshot, at most 8 rounds). If the pool has sat idle for 2 hours, a visitor trades a little first.",
    async () => {
      let r = true;
      let took = false;
      for (let round = 0; round < 8; round++) {
        const s = await sky();
        if (!s.id) throw refuse("There is no pool to watch.");
        const ok = Number(s.o.consultStatus) === 0 && Number(s.o.count) >= 5;
        if (ok && took) break;
        if (s.idle > Number(s.cfg.maxBridgingGap) - 60) await castSwap(otherThan(7), "buy", ethAmount(0.001));
        if (s.can.ok) {
          r = await snapshot(me(), `Night watch snapshot ${round + 1}`);
          took = true;
          const box = document.querySelector(".pl-twap-sky");
          if (box) burst(box, { kind: "stars", count: 16, up: 0.3 });
          await redraw();
        }
        await timeTravel(900);
        await new Promise((res) => setTimeout(res, 250));
      }
      return r;
    },
    { icon: "🌙", kind: "gold", xp: 30, sound: "magic", done: "The night watch is over", local: true },
  );
  return [watch, jump(900, "+15 minutes", "⏩"), jump(3600, "+1 hour", "⏭️")];
}

// --- ask the oracle: a time-weighted price ----------------------------------------------------------
function askOracle() {
  const st = { token: SEND, period: 1800n };
  const amount = h("input", { type: "number", min: 0, step: "any", value: "1000000", "aria-label": "Amount to price", "data-tip": "How much to price, in whole tokens" });
  const tokChips = h("div.row", { role: "group", "aria-label": "Which token to price" });
  const perChips = h("div.row", { role: "group", "aria-label": "Averaging window" });
  const answer = h("div.stack", { "aria-live": "polite" });
  const read = () => {
    try {
      return parseUnits(String(amount.value || "0"), 18);
    } catch {
      return 0n;
    }
  };
  let run = 0;
  async function draw() {
    const mine = ++run;
    clear(tokChips, [[SEND, "SEND → ETH"], [ETH, "ETH → SEND"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.token === v), "data-tip": `Price ${v === SEND ? "SEND in ETH" : "ETH in SEND"}`, onclick: () => ((st.token = v), (amount.value = v === SEND ? "1000000" : "1"), draw()) }, l)));
    clear(perChips, [[900n, "15 min"], [1800n, "30 min"], [3600n, "1 hour"], [43200n, "12 hours"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.period === v), "data-tip": `Average over the last ${l}${v === 43200n ? " (the longest the ring of 48 can cover)" : ""}`, onclick: () => ((st.period = v), draw()) }, l)));
    const id = await poolIdOf();
    const a = read();
    if (!id || a <= 0n) return clear(answer, h("p.dim", id ? "Type an amount." : "No pool."));
    const out = st.token === SEND ? ETH : SEND;
    const [r, spot] = await Promise.all([view("TwapFacet", "twapTryConsult", [id, st.token, a, st.period]), view("AmmViewFacet", "ammSpotPrice", [st.token, out])]);
    if (mine !== run) return;
    const spotOut = (a * spot) / E18;
    const unit = out === ETH ? "ETH" : "SEND";
    if (Number(r.status) !== 0) return clear(answer, h("div.pl-twap-crystal.dim", h("b", "The crystal stays cloudy"), h("span", `${statusText(r.status)}.`), h("small", `Spot right now: ${sig(num(spotOut), 6)} ${unit}`)));
    const dev = r.amountOut ? Math.abs(num(spotOut) - num(r.amountOut)) / num(r.amountOut) * 100 : 0;
    clear(
      answer,
      h("div.pl-twap-crystal", h("small", `Average over ${span(Number(st.period))}`), h("b.display", `${sig(num(r.amountOut), 6)} ${unit}`), h("small", `Spot says ${sig(num(spotOut), 6)} ${unit}`)),
      meter({ label: "Spot vs the average", value: Math.min(dev, 3), max: 3, kind: dev <= 0.5 ? "green" : dev <= 1.5 ? "gold" : "red", icon: "🎯", text: `${dev.toFixed(2)}%`, tip: "POL only runs within 0.5% of the 30-minute average; the Fee Mill sells SEND at no less than its average-based floor" }),
    );
  }
  amount.addEventListener("input", () => draw().catch(() => {}));
  G.refreshers.add(() => draw().catch(() => {}));
  draw().catch(() => {});
  const strict = verb(
    "Consult strictly",
    "twapConsult: the read that POL and the Fee Mill rely on. It answers the average, or refuses with the exact reason.",
    async () => {
      const id = await poolIdOf();
      const a = read();
      if (a <= 0n) throw refuse("Type an amount first.");
      let out;
      try {
        out = await view("TwapFacet", "twapConsult", [id, st.token, a, st.period]);
      } catch (e) {
        throw refuse(`The oracle refuses: ${e?.decoded?.text ?? e.message}`);
      }
      return { out };
    },
    { icon: "🔮", kind: "ghost", fn: "TwapFacet.twapConsult", xp: 10, sound: "magic", done: "The oracle answered", after: (r, b) => floatText(b, `${sig(num(r.out), 6)} ${st.token === SEND ? "ETH" : "SEND"}`, { kind: "crit" }) },
  );
  return station({
    icon: "🔮",
    title: "Ask the oracle",
    desc: "What is this much worth, averaged over a window? twapTryConsult answers as you type, or says why it can't.",
    children: [tokChips, h("label.field", "Amount", amount), presets(amount, [["1", "1"], ["1M", "1000000"], ["10M", "10000000"]]), perChips, answer],
    actions: [strict],
  });
}

// --- visitors: the cast at the tower ---------------------------------------------------------------
function visitors() {
  const trader = otherThan(7);
  const keeper = otherThan(6);
  const card = (i, line, move) => h("div.pl-twap-visitor", h("span.pl-twap-face", { "aria-hidden": "true" }, CAST[i].emoji), h("div.stack.pl-twap-vbody", h("div", h("b", CAST[i].name()), h("small.dim", line)), move));
  return station({
    icon: "🧙",
    title: "Visitors at the tower",
    desc: "The oracle belongs to everyone. After the owner's first four snapshots anyone may take one, and any trade keeps the pool's price fresh.",
    children: [
      card(trader, "“Just a little trade, ser. Keeps the river moving.”", verb(`Trade ${ethText(0.01)} ETH`, `${CAST[trader].name()} buys SEND with ${ethText(0.01)} ETH from their own account (AmmFacet.ammSwapExactIn), so the pool counts as traded`, async () => {
        if (!(await poolIdOf())) throw refuse("The pool isn't open.");
        return castSwap(trader, "buy", ethAmount(0.01));
      }, { icon: "🔁", kind: "ghost", xp: 10, sound: "swap", done: `${CAST[trader].name()} traded` })),
      card(keeper, "“I'll take a reading myself. The stars don't lie.”", verb("Take a snapshot", `${CAST[keeper].name()} calls twapUpdate from their own account, paying the fee from their own ETH. During the owner's bootstrap (the first four) the oracle refuses them.`, () => snapshot(C.accounts[keeper], castLine(keeper, "takes a snapshot")), { icon: "📸", kind: "ghost", xp: 10, sound: "beam", done: `${CAST[keeper].name()} took a snapshot`, after: () => burst(document.querySelector(".pl-twap-sky") ?? document.body, { kind: "magic", count: 18, up: 0.3 }) })),
    ],
  });
}

// --- star charts: the records ------------------------------------------------------------------------
function starCharts() {
  const body = live(async () => {
    const [cfg, n, t] = await Promise.all([view("TwapFacet", "twapConfig", []), view("TwapFacet", "twapCount", []), now()]);
    const pools = [];
    for (let i = 0n; i < n; i++) pools.push(await view("TwapFacet", "twapAt", [i]));
    return h(
      "div.stack",
      rewards([
        { icon: "💲", text: `Fee ${fmtAmount(cfg.updateFee, 18, 6)} ETH${cfg.updateFeeConfigured ? "" : " (default)"}`, kind: "ice" },
        { icon: "⏱️", text: `${span(Number(cfg.minPeriod))} apart`, kind: "" },
        { icon: "🌙", text: `Stale after ${span(Number(cfg.maxStaleness))}`, kind: "" },
        { icon: "⚡", text: `${Number(cfg.maxDeviationBps) / 100}% jump → bypassed`, kind: "" },
      ]),
      h(
        "div.pl-twap-book",
        kv("Pools the tower watches", String(n), "twapCount"),
        ...pools.map((p) => kv(`Pool #${p.poolId}`, `${p.count} snapshots · ${statusText(p.consultStatus)}${p.canUpdate ? " · ready" : ""}`, "twapAt: each watched pool's oracle state")),
        kv("Fees waiting for the treasury", `${fmtAmount(cfg.accumulatedFees, 18, 6)} ETH`, "Update fees collected; the owner sends them to the treasury"),
        kv("Ring size", `${cfg.maxObservations} snapshots`, "The 48 newest are kept, so 12 hours is the longest window"),
        kv("Dormancy re-anchor", span(Number(cfg.deviationBypassAfter)), "After a day with no snapshot, the next one re-anchors"),
        kv("Default depth floor", sig(num(cfg.defaultMinLiquidity)), "√(reserve0 × reserve1) a pool needs before snapshots count"),
      ),
      h("small.dim", `Read at chain time ${new Date(t * 1000).toLocaleString("en-US")}.`),
    );
  });
  return station({ icon: "🗺️", title: "Star charts", desc: "The oracle's records: every pool it has watched and the numbers it never changes.", children: [body] });
}
const kv = (k, v, tip) => h("div.pl-twap-kv", { "data-tip": tip }, h("span", k), h("b", v));

// --- the astronomer's desk: owner settings ---------------------------------------------------------
function deskStation() {
  const owner = "Only the diamond's owner may; anyone else is refused (onlyOwner).";
  let armed = 0;
  const fee = h("input", { type: "number", min: 0, step: "any", value: ethText(0.0001), "aria-label": "Update fee in ETH", "data-tip": "The ETH each snapshot costs: 0 makes them free, 0.01 at most" });
  const floor = h("input", { type: "number", min: 0, step: "any", value: "1000", "aria-label": "Depth floor", "data-tip": "The pool's √(reserve0 × reserve1), in whole units, before snapshots count: 0 restores the default (1,000)" });
  return station({
    icon: "🪐",
    title: "The astronomer's desk",
    desc: "The owner's instruments: the snapshot fee, the depth floor, the fee box and the big reset.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: owner }],
    children: [h("div.row.pl-twap-two", h("label.field", "Snapshot fee (ETH)", fee), h("label.field", "Depth floor", floor))],
    actions: [
      verb("Set the fee", `twapSetUpdateFee: what each snapshot costs. ${owner}`, () => {
        let w;
        try {
          w = parseUnits(String(fee.value || "0"), 18);
        } catch {
          throw refuse("That fee is not a number.");
        }
        return sendAs("TwapFacet", "twapSetUpdateFee", [w], { label: "Set the snapshot fee" });
      }, { icon: "💲", kind: "ghost", fn: "TwapFacet.twapSetUpdateFee", xp: 10, sound: "stamp", done: "Snapshot fee set" }),
      verb("Set the floor", `twapSetMinLiquidity for the SEND/ETH pool: 0 for the default, else at least 1,000 wei. ${owner}`, async () => {
        const id = await poolIdOf();
        if (!id) throw refuse("There is no pool yet.");
        let w;
        try {
          w = parseUnits(String(floor.value || "0"), 18);
        } catch {
          throw refuse("That floor is not a number.");
        }
        return sendAs("TwapFacet", "twapSetMinLiquidity", [id, w], { label: "Set the oracle's depth floor" });
      }, { icon: "📏", kind: "ghost", fn: "TwapFacet.twapSetMinLiquidity", xp: 10, sound: "stamp", done: "Depth floor set" }),
      verb("Empty the fee box", `twapWithdrawFees: sends the collected snapshot fees to the treasury. ${owner}`, () => sendAs("TwapFacet", "twapWithdrawFees", [], { label: "Withdraw the oracle's fees" }), { icon: "🧺", kind: "ghost", fn: "TwapFacet.twapWithdrawFees", xp: 10, sound: "coins", done: "Fees sent to the treasury" }),
      verb("Reset the oracle", `twapResetPool: wipes the pool's snapshots so it bootstraps again from scratch (POL, the Fee Mill and the Rocket Pad can't read a price until it does). ${owner} Press twice to confirm.`, async () => {
        const id = await poolIdOf();
        if (!id) throw refuse("There is no pool yet.");
        if (Date.now() - armed > 5000) {
          armed = Date.now();
          throw refuse(`This wipes every snapshot: the oracle bootstraps again${NET.timeMachine ? "" : ", which takes the owner's four snapshots 15 real minutes apart"}. Press again within 5 seconds to reset it.`);
        }
        armed = 0;
        return sendAs("TwapFacet", "twapResetPool", [id], { label: "Reset the oracle" });
      }, { icon: "♻️", kind: "danger", fn: "TwapFacet.twapResetPool", xp: 10, sound: "crash", done: "The sky is clear again", after: () => flash("rgba(255,93,93,.25)", 300) }),
    ],
  });
}
