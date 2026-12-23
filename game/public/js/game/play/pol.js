// POL Reservoir: protocol-owned liquidity (PolFacet + PolAdminFacet), kept by
// Diamond Dave. ETH flows in from the Fee Mill's POL share and from anyone's
// gift; the owner opens the sluice (polAccumulate): half the spend buys SEND on
// the river, half goes in beside it as liquidity the protocol keeps for good,
// at most once an hour, within the caps, and only while the pool's price agrees
// with the Oracle Tower's 30-minute average.
//   The reservoir       the water waiting, the dam of LP the protocol owns, the sluice
//   Steady the waters   the oracle check, and calming the price before a run
//   The inflow          fund POL, or have the whale donate
//   The dam log         every run: ETH spent, SEND bought, LP minted
//   Dam keeper's desk   the owner's slow harvest and the spending caps
import { C, NET, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, refuse, span } from "../../screens/kit.js";
import { E18, ETH, SEND, ensureEth, ethAmount, ethPresets, ethShortfall, ethText, num, otherThan, sig, tryView, now } from "../../screens/farms/common.js";
import { TWAP_STATUS, castSwap } from "../../screens/farms/dex.js";
import { burst, countUp, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { whole as int } from "../../helpers.js";

const DAY = 86400;
const OWNER = "Only the diamond's owner may; anyone else is refused (onlyOwner).";
const poolIdOf = () => tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n).then((x) => x ?? 0n);
const castLine = (i, label) => `${CAST[i].emoji} ${CAST[i].name()}: ${label}`;
/** A collapsed drawer of secondary stations under the main ones, so the page stays short (on phones most of all). */
const fold = (title, tip, ...stations) => h("details.pl-pol-fold", h("summary.pl-pol-foldsum", { "data-tip": tip }, title), grid(...stations));
/** Every owner-only station, folded away at the bottom: shown to everyone, playable by the owner. */
const ownerDesk = (...stations) => fold("👑 Owner's desk", "The dam keeper's desk: the slow harvest and the spending caps. Anyone may look; only the diamond's owner may use it (others are refused by the contract).", ...stations);
const shown = new Map();
function rolling(key, value, format) {
  const el = h("span.pl-pol-roll", format(value));
  const prev = shown.get(key);
  shown.set(key, value);
  if (prev !== undefined && prev !== value) {
    el.classList.add(value > prev ? "pl-pol-up" : "pl-pol-down");
    requestAnimationFrame(() => countUp(el, prev, value, { ms: 900, format }));
  }
  return el;
}
const eth = (d) => (n) => n.toLocaleString("en-US", { maximumFractionDigits: d });
/** "3m ago", or "just now" when no time has passed (span says "now"). */
const agoText = (sec) => (Number(sec) <= 0 ? "just now" : `${span(Number(sec))} ago`);
const amountOf = (input) => {
  let w;
  try {
    w = parseUnits(String(input.value || "0").trim(), 18);
  } catch {
    throw refuse(`"${input.value}" is not an amount`);
  }
  if (w <= 0n) throw refuse("Type an amount above zero first.");
  return w;
};

/** POL's oracle check: spot against the 30-minute average, as polAccumulate makes it. */
async function steadiness() {
  const id = await poolIdOf();
  if (!id) return { id: 0n, status: 1, bps: 0 };
  const [r, spot, pool, t, can, o, latest] = await Promise.all([view("TwapFacet", "twapTryConsult", [id, SEND, E18, 1800n]), view("AmmViewFacet", "ammSpotPrice", [SEND, ETH]), view("AmmViewFacet", "ammPool", [id]), now(), view("TwapFacet", "twapCanUpdate", [id]), view("TwapFacet", "twapOracle", [id]), view("TwapFacet", "twapLatest", [id])]);
  const status = Number(r.status);
  const bps = status === 0 && r.amountOut ? Number(((spot > r.amountOut ? spot - r.amountOut : r.amountOut - spot) * 10000n) / r.amountOut) : 0;
  // POL's own freshness rule: the newest snapshot under 2 hours old, and no bypassed snapshot in the last hour
  const age = latest.exists ? t - Number(latest.obs.timestamp) : Infinity;
  const sinceBypass = o.lastBypassUsed ? t - Number(o.lastBypassUsed) : Infinity;
  const fresh = age <= 7200 && sinceBypass >= 3600;
  return { id, status, bps, fresh, age, sinceBypass, ok: status === 0 && bps <= 50 && fresh, idle: t - Number(pool.blockTimestampLast), can };
}

/** Why the sluice can't open now (null when it can), from polState and the oracle. */
async function sluiceBlocker() {
  const [s, st, t] = await Promise.all([view("PolFacet", "polState", []), steadiness(), now()]);
  if (!st.id) return "There is no SEND/ETH pool to add to: open the Riverside Market first.";
  if (s.ethHeld < E18 / 100n) return `The reservoir holds ${sig(num(s.ethHeld), 4)} ETH; a run needs at least 0.01 ETH. Fund it first.`;
  if (s.lastAccumulateTime && t < Number(s.nextAccumulateAt)) return `The sluice opens at most once an hour: ${span(Number(s.nextAccumulateAt) - t)} to go.`;
  if (s.dailyETHCap && s.dailyETHAccumulated >= s.dailyETHCap) return "Today's spending cap is used up. Wait for the 24-hour window to roll.";
  if (st.status !== 0) return `The Oracle Tower can't vouch for the price yet (${TWAP_STATUS[st.status] ?? st.status}). Steady the waters first.`;
  if (st.bps > 50) return `The pool's price is ${(st.bps / 100).toFixed(2)}% off its 30-minute average; POL waits until it's within 0.5%. Steady the waters first.`;
  if (!st.fresh) return st.age > 7200 ? "The Oracle Tower's newest snapshot is over 2 hours old. Steady the waters first." : `A bypassed snapshot was taken ${span(st.sinceBypass)} ago; POL waits an hour after one. Steady the waters${NET.timeMachine ? " (or wind the clock)" : ", then come back in an hour"}.`;
  return null;
}

export default {
  hostWho: 4,
  host: async () => {
    const s = await view("PolFacet", "polState", []).catch(() => null);
    if (s && s.lpHeld > 0n) return `The protocol owns ${sig(num(s.lpHeld), 4)} LP of the river now. Liquidity nobody can pull out from under the valley. That's my kind of hodling.`;
    if (s && s.ethHeld > 0n) return `${sig(num(s.ethHeld), 4)} ETH is waiting behind the dam. Steady the price, then open the sluice and it becomes liquidity the protocol keeps.`;
    return "The POL Reservoir. ETH that flows in here becomes liquidity the protocol owns forever. Fill it up.";
  },
  intro: [
    { who: 4, text: "This is the POL Reservoir. Protocol-owned liquidity: SEND and ETH in the river that belong to the protocol itself." },
    { who: 4, text: "ETH flows in from the Fee Mill's POL share and from gifts. When the owner opens the sluice, half buys SEND and half goes in beside it." },
    { act: "point", text: "The sluice only opens while the pool's price agrees with the Oracle Tower's 30-minute average, within half a percent. Nobody can game it with one big trade." },
  ],

  /** The badge: ETH ready to become liquidity (for the owner). */
  async ready(ctx) {
    // only when the sluice would really open now: funded, off cooldown, under the caps and with steady waters
    if (!ctx.isOwner() || (await sluiceBlocker())) return null;
    const s = await view("PolFacet", "polState", []);
    return { count: 1, text: `POL Reservoir: ${sig(num(s.ethHeld), 4)} ETH can become protocol liquidity` };
  },

  async play(root) {
    useCss("css/play/pol.css");
    const res = reservoir();
    const steady = steadyWaters(res);
    const flow = inflow(res);
    root.append(grid(res.station, steady.station, flow.station), fold("📜 The dam log", "Every time the sluice opened: the ETH it spent, the SEND it bought and the LP the protocol kept", damLog()), ownerDesk(keepersDesk()));
    // one glowing station and one big button: the next thing that can actually succeed (tagged for the story's f-pol)
    const focus = async () => {
      const [s, st, t] = await Promise.all([view("PolFacet", "polState", []), steadiness(), now()]);
      let next;
      const owner = G.owner && me().toLowerCase() === G.owner.toLowerCase();
      if (s.ethHeld < E18 / 100n || (!NET.timeMachine && !owner)) next = [flow.station, flow.fundV, true]; // on the testnet the sluice is the owner's: anyone else's big move is the inflow
      else if (!st.ok) next = [steady.station, steady.calmV, true];
      else if (s.lastAccumulateTime && t < Number(s.nextAccumulateAt)) next = [steady.station, NET.timeMachine ? steady.waitV : steady.calmV, true];
      else next = [res.station, res.openV, false];
      for (const x of [res.station, steady.station, flow.station]) x.classList.toggle("station-glow", x === next[0]);
      for (const v of [res.openV, steady.calmV, steady.waitV, flow.fundV]) {
        v.classList.toggle("verb-big", v === next[1]);
        if (v === next[1] && next[2]) v.setAttribute("data-step", "f-pol");
        else v.removeAttribute("data-step");
      }
    };
    G.refreshers.add(() => focus().catch(() => {}));
    await focus().catch(() => {});
  },
};

// --- the reservoir: water, dam, sluice -------------------------------------------------------------
function reservoir() {
  const water = h("div.pl-pol-water", h("i.pl-pol-wave"));
  const dam = h("div.pl-pol-dam", { "aria-hidden": "true" });
  const sluice = h("div.pl-pol-sluice", { "aria-hidden": "true" });
  const waterTag = h("span.pl-pol-tag.pl-pol-wtag");
  const damTag = h("span.pl-pol-tag.pl-pol-dtag");
  const scene = h("div.pl-pol-scene", { role: "img", "aria-label": "The reservoir's ETH behind a dam of protocol-owned LP" }, h("div.pl-pol-peaks", { "aria-hidden": "true" }), h("div.pl-pol-hills", { "aria-hidden": "true" }), water, dam, sluice, h("div.pl-pol-river", { "aria-hidden": "true" }), waterTag, damTag);
  const side = h("div.stack.pl-pol-side");
  const draw = async () => {
    const [s, t, id] = await Promise.all([view("PolFacet", "polState", []), now(), poolIdOf()]);
    const pool = id ? await view("AmmViewFacet", "ammPool", [id]) : null;
    const share = pool && pool.totalSupply ? (num(s.lpHeld) / num(pool.totalSupply)) * 100 : 0;
    const cap = num(s.maxAccumulateAmount) || 10;
    water.style.height = `${10 + Math.min(1, num(s.ethHeld) / Math.min(cap, 5)) * 72}%`;
    const blocks = s.lpHeld ? Math.max(1, Math.min(24, Math.ceil((share * 24) / 100))) : 0;
    waterTag.textContent = `💧 ${sig(num(s.ethHeld), 4)} ETH waiting`;
    damTag.textContent = `🧱 ${share.toFixed(1)}% of the river`;
    clear(dam, Array.from({ length: 24 }, (_, i) => h(`i.pl-pol-block${i >= 24 - blocks ? ".on" : ""}`)));
    let worth = null;
    if (id && s.lpHeld) {
      const q = await view("AmmViewFacet", "ammQuoteRemoveLiquidity", [SEND, ETH, s.lpHeld]);
      worth = `${sig(num(q.amountA), 6)} SEND + ${sig(num(q.amountB), 6)} ETH`;
    }
    clear(
      side,
      h(
        "div.pl-pol-stats",
        stat({ label: "Behind the dam", value: rolling("eth", num(s.ethHeld), eth(5)), unit: "ETH", icon: "💧", kind: "ice", tip: "polState.ethHeld: ETH waiting to become liquidity" }),
        stat({ label: "The protocol owns", value: rolling("lp", num(s.lpHeld), eth(4)), unit: "LP", icon: "🧱", kind: "green", tip: worth ? `polState.lpHeld, worth ${worth} now (ammQuoteRemoveLiquidity)` : "polState.lpHeld: LP shares POL keeps in its escrow" }),
      ),
      meter({ label: "Share of the river the protocol owns", value: share, max: 100, kind: "green", icon: "🌊", text: `${share.toFixed(2)}%`, tip: "POL's LP shares over all LP shares of the SEND/ETH pool" }),
      meter({ label: "Spent in the last 24 hours", value: s.dailyETHCap ? (num(s.dailyETHAccumulated) / num(s.dailyETHCap)) * 100 : 0, max: 100, kind: "ice", icon: "📅", text: `${sig(num(s.dailyETHAccumulated), 4)} / ${sig(num(s.dailyETHCap), 4)} ETH`, tip: "The rolling daily cap on what the sluice may spend" }),
      h(
        "div.row",
        h("span.chip.ice", { "data-tip": "min(ETH waiting, the per-run cap, what's left of today's cap)" }, `Next run spends ${sig(num(s.nextSpend), 5)} ETH`),
        s.lastAccumulateTime && Number(s.nextAccumulateAt) > t ? countdown(Number(s.nextAccumulateAt), { prefix: "Sluice opens in", ready: "Sluice can open", tip: "At most one run an hour" }) : h("span.chip.green", { "data-tip": "No hourly wait is running" }, "Sluice can open"),
        s.sendHeld ? h("span.chip", { "data-tip": "SEND left from the last run; it joins the next add" }, `${int(num(s.sendHeld))} SEND left over`) : null,
      ),
    );
  };
  G.refreshers.add(draw);
  draw().catch(() => {});
  const open = verb(
    "Open the sluice",
    `polAccumulate: half the spend buys SEND on the pool (never under the oracle's floor), half goes in beside it as SEND/ETH liquidity the protocol keeps. At most once an hour, within the caps, and only while spot is within 0.5% of the 30-minute average. ${OWNER}`,
    async () => {
      const why = await sluiceBlocker();
      if (why) throw refuse(why);
      return sendAs("PolFacet", "polAccumulate", [0n, 0n, 0n], { label: "Accumulate protocol-owned liquidity" });
    },
    {
      icon: "🌊",
      fn: "PolFacet.polAccumulate",
      xp: 40,
      sound: "pour",
      done: "The sluice opened: the protocol owns more of the river",
      after: (r, b) => {
        const e = eventOf(r, "PolAccumulated");
        scene.classList.remove("flowing");
        void scene.offsetWidth;
        scene.classList.add("flowing");
        flash("rgba(159,224,255,.3)", 380);
        shake(scene, 6, 420);
        burst(sluice, { kind: "gems", count: 36, up: 0.5 });
        if (e) {
          floatText(sluice, `−${sig(num(e.ethUsed), 4)} ETH`, { kind: "loss" });
          setTimeout(() => floatText(dam, `+${sig(num(e.lpMinted), 4)} LP`, { kind: "crit", big: true }), 500);
          setTimeout(() => floatText(b, `bought ${sig(num(e.sendBought), 4)} SEND`, { kind: "info" }), 900);
        }
      },
    },
  );
  return {
    scene,
    openV: open,
    station: station({
      icon: "🌊",
      title: "The reservoir",
      desc: "ETH waits behind the dam. Each run turns it into SEND/ETH liquidity the protocol keeps: a block in the dam that nobody can pull out from under the valley.",
      wide: true,
      tags: [{ text: "👑 The sluice is the owner's", kind: "gold", tip: "polAccumulate is owner-only; anyone may fund the reservoir and steady the waters" }],
      children: [h("div.pl-pol-wrap", scene, side)],
      actions: [open],
    }),
  };
}

// --- steady the waters: the oracle check ---------------------------------------------------------
function steadyWaters(res) {
  const gauge = live(async () => {
    const st = await steadiness();
    if (!st.id) return h("p.dim", "No pool to check.");
    return h(
      "div.stack",
      st.status === 0
        ? meter({ label: "Spot vs the 30-minute average", value: Math.min(st.bps / 100, 2), max: 2, kind: st.bps <= 50 ? "green" : st.bps <= 150 ? "gold" : "red", icon: "🎯", text: `${(st.bps / 100).toFixed(2)}% · max 0.5%`, tip: "TwapFacet.twapTryConsult over 30 minutes against AmmViewFacet.ammSpotPrice: exactly the check polAccumulate makes" })
        : h("p.pl-pol-warn", `🔭 The Oracle Tower can't answer: ${TWAP_STATUS[st.status] ?? st.status}.`),
      h("div.row", st.ok ? h("span.chip.green", { "data-tip": "The sluice's price check passes" }, "✅ The waters are steady") : h("span.chip.gold", { "data-tip": "The sluice would refuse now" }, "🌊 The waters are choppy"), st.age > 7200 ? h("span.chip.gold", { "data-tip": "twapLatest: POL needs a snapshot under 2 hours old" }, "Newest snapshot over 2 h old") : null, st.sinceBypass < 3600 ? h("span.chip.gold", { "data-tip": "twapOracle.lastBypassUsed: POL waits an hour after a bypassed snapshot" }, `Bypassed snapshot ${agoText(st.sinceBypass)}`) : null, st.idle > 7200 ? h("span.chip.gold", { "data-tip": "A pool untouched for 2 hours makes every snapshot bypassed until someone trades" }, `No trade for ${span(st.idle)}`) : null),
    );
  });
  const calm = NET.timeMachine ? verb(
    "Calm the waters",
    "Steadies the price for the sluice, one real call at a time: an oracle snapshot (TwapFacet.twapUpdate) whenever one is allowed, then +15 minutes on the time machine, until spot sits within 0.5% of the 30-minute average with no bypassed snapshot in the last hour (at most 10 rounds). If the pool has been idle 2 hours, a visitor trades a tiny amount first.",
    async () => {
      let r = true;
      for (let round = 0; round < 10; round++) {
        const st = await steadiness();
        if (!st.id) throw refuse("There is no pool: open the Riverside Market first.");
        if (st.ok) break;
        if (st.idle > 7200 - 60) await castSwap(otherThan(7), "buy", ethAmount(0.001));
        if ((await view("TwapFacet", "twapCanUpdate", [st.id])).ok) {
          const cfg = await view("TwapFacet", "twapConfig", []);
          r = await sendAs("TwapFacet", "twapUpdate", [st.id], { value: await ethShortfall(cfg.updateFee), label: `Oracle snapshot (calming ${round + 1})` });
        }
        await timeTravel(900);
        await gauge.redraw();
        await new Promise((x) => setTimeout(x, 250));
      }
      return r;
    },
    { icon: "🧘", kind: "gold", xp: 25, sound: "magic", done: "The waters are calmer", after: () => burst(res.scene, { kind: "magic", count: 20, up: 0.4 }) },
  ) : verb(
    "Take an oracle snapshot",
    "TwapFacet.twapUpdate, once: on the testnet the waters calm in real time, one snapshot every 15 minutes (the fee comes from your ledger ETH, any shortfall sent with the call). If the pool has been idle 2 hours, a visitor trades a tiny amount first so the snapshot is clean. The gauge above shows when the next one is allowed.",
    async () => {
      const st = await steadiness();
      if (!st.id) throw refuse("There is no pool: open the Riverside Market first.");
      const [can, cfg, t, o] = await Promise.all([view("TwapFacet", "twapCanUpdate", [st.id]), view("TwapFacet", "twapConfig", []), now(), view("TwapFacet", "twapOracle", [st.id])]);
      if (o.ownerOnlyNext && !(G.owner && me().toLowerCase() === G.owner.toLowerCase())) throw refuse(`The Oracle Tower is still bootstrapping (${Number(o.count)} of 4): the first four snapshots are the diamond's owner's. Once they are in, anyone may feed it.`);
      if (!can.ok) throw refuse(`Snapshots are 15 minutes apart: the next one in ${span(Number(can.readyAt) - t)}. Come back then.`);
      if (st.idle > 7200 - 300) await castSwap(otherThan(7), "buy", ethAmount(0.001));
      return sendAs("TwapFacet", "twapUpdate", [st.id], { value: await ethShortfall(cfg.updateFee), label: "Oracle snapshot (calming the waters)" });
    },
    { icon: "📸", kind: "gold", fn: "TwapFacet.twapUpdate", xp: 20, sound: "beam", done: "Snapshot taken", after: () => burst(res.scene, { kind: "magic", count: 20, up: 0.4 }) },
  );
  const waitV = verb("+15 minutes", "Time machine: moves your private chain's clock 15 minutes forward (no transaction). The sluice opens at most once an hour.", async () => (await timeTravel(900), true), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "Time machine: +15 minutes", local: true });
  const nextSnap = live(async () => {
    if (NET.timeMachine) return null;
    const id = await poolIdOf();
    if (!id) return null;
    const [can, s] = await Promise.all([view("TwapFacet", "twapCanUpdate", [id]), view("PolFacet", "polState", [])]);
    return h("div.row", can.ok ? h("span.chip.green", { "data-tip": "twapCanUpdate: a snapshot may be taken now" }, "📸 Snapshot allowed now") : countdown(Number(can.readyAt), { prefix: "📸 Next snapshot in", ready: "📸 Snapshot allowed", tip: "twapCanUpdate: snapshots are 15 real minutes apart on the testnet" }), s.lastAccumulateTime ? countdown(Number(s.nextAccumulateAt), { prefix: "🌊 Sluice may open in", ready: "🌊 Sluice may open", tip: "polState: at most one run an hour (the owner's)" }) : null);
  });
  return {
    calmV: calm,
    waitV,
    station: station({
      icon: "🎯",
      title: "Steady the waters",
      desc: "The sluice trusts the Oracle Tower, not the spot price. Trades make the water choppy; snapshots and a little time let the average catch up.",
      children: [gauge, nextSnap],
      actions: [calm, waitV],
    }),
  };
}

// --- the inflow: funding POL --------------------------------------------------------------------------
function inflow(res) {
  const amount = h("input", { type: "number", min: 0, step: "any", value: ethText(0.5), "aria-label": "ETH for POL", "data-tip": "ETH to give to protocol-owned liquidity, in whole tokens" });
  const whale = otherThan(4);
  const gift = NET.testnet ? 0.2 : 1; // the cast's testnet ETH is a few thousandths, shared by every player
  const pour = (b, a) => {
    flyTo(b, res.scene, { icon: "💧", count: 8 });
    setTimeout(() => floatText(res.scene, `+${sig(num(a), 4)} ETH`, { kind: "heal", big: true }), 700);
  };
  const split = live(async () => {
    const cfg = await tryView("FeeRouterAdminFacet", "feeRouterConfig", []);
    if (!cfg) return null;
    return h("p.dim", Number(cfg.polShareBps) ? `The Fee Mill sends ${Number(cfg.polShareBps) / 100}% of every grind here.` : "The Fee Mill sends nothing here yet: its owner can pull the split lever to give POL up to 25%.");
  });
  const fundV = verb("Give ETH", "polDeposit: moves ETH from your ledger to the reservoir (your ledger is topped up from your wallet with the call). Anyone may.", async () => {
    const a = amountOf(amount);
    return sendAs("PolFacet", "polDeposit", [a], { value: await ethShortfall(a), label: "Fund protocol-owned liquidity" });
  }, { icon: "💧", fn: "PolFacet.polDeposit", xp: 15, sound: "pour", done: "ETH flowed into the reservoir", after: (r, b) => pour(b, amountOf(amount)) });
  const station_ = station({
    icon: "🚰",
    title: "The inflow",
    desc: "Anyone may give ETH to protocol-owned liquidity. The Fee Mill's POL share flows in on its own.",
    children: [h("label.field", "ETH for POL", amount), presets(amount, ethPresets(0.1, 0.5, 1)), split, h("div.pl-pol-visitor", h("span.pl-pol-face", { "aria-hidden": "true" }, CAST[whale].emoji), h("div", h("b", CAST[whale].name()), h("small.dim", "“Liquidity that never leaves. Here, have some ETH.”")))],
    actions: [
      fundV,
      verb(`${CAST[whale].name()} donates ${ethText(gift)} ETH`, `${CAST[whale].name()} gives ${ethText(gift)} ETH to POL from their own account (polDeposit)`, async () => {
        const from = C.accounts[whale];
        await ensureEth(ethAmount(gift), from);
        return sendAs("PolFacet", "polDeposit", [ethAmount(gift)], { from, label: castLine(whale, "funds POL") });
      }, { icon: "💎", kind: "ghost", xp: 10, sound: "pour", done: `${CAST[whale].name()} filled the reservoir`, after: (r, b) => pour(b, ethAmount(gift)) }),
    ],
  });
  return { fundV, station: station_ };
}

// --- the dam log: every run ------------------------------------------------------------------------
function damLog() {
  const log = live(async () => {
    const [n, t] = await Promise.all([view("PolFacet", "polAccumulationCount", []), now()]);
    if (!n) return h("p.dim", "The sluice has never opened. Fund the reservoir, steady the waters, then open it.");
    const rows = [];
    for (let i = n - 1n; i >= 0n && rows.length < 8; i--) {
      const a = await view("PolFacet", "polAccumulationAt", [i]);
      rows.push(h("div.pl-pol-run", h("b", `🧱 Run ${i + 1n}`), h("small.dim", agoText(t - Number(a.timestamp))), rewards([{ icon: "💧", text: `${sig(num(a.ethUsed), 5)} ETH spent`, kind: "ice" }, { icon: "🪙", text: `${sig(num(a.sendBought), 5)} SEND bought`, kind: "green" }, { icon: "🧱", text: `${sig(num(a.lpMinted), 5)} LP kept`, kind: "" }])));
    }
    return h("div.stack", h("small.dim", `${n} run${n === 1n ? "" : "s"} so far (polAccumulationCount).`), rows);
  });
  return station({ icon: "📜", title: "The dam log", desc: "Every time the sluice opened: the ETH it spent, the SEND it bought and the LP the protocol kept.", children: [log] });
}

// --- the dam keeper's desk: owner settings -------------------------------------------------------------
function keepersDesk() {
  const lp = h("input", { type: "number", min: 0, step: "any", value: "1", "aria-label": "LP to harvest", "data-tip": "LP shares to take out for the treasury: at most 10% of all the LP POL ever made" });
  const cap = h("input", { type: "number", min: 0.01, max: 100, step: "any", value: "10", "aria-label": "Per-run cap in ETH", "data-tip": "The most ETH one run may spend: 0.01 to 100" });
  const day = h("input", { type: "number", min: 0.01, max: 500, step: "any", value: "50", "aria-label": "Daily cap in ETH", "data-tip": "The most ETH the sluice may spend in 24 hours: 0.01 to 500" });
  const status = live(async () => {
    const [s, t] = await Promise.all([view("PolFacet", "polState", []), now()]);
    return h(
      "div.stack",
      rewards([
        { icon: "🚿", text: `Per run ≤ ${sig(num(s.maxAccumulateAmount), 4)} ETH`, kind: "ice" },
        { icon: "📅", text: `Per day ≤ ${sig(num(s.dailyETHCap), 4)} ETH`, kind: "ice" },
        { icon: "🌾", text: `Harvest cap ${sig(num(s.harvestCap), 4)} LP`, kind: "" },
      ]),
      s.pendingHarvestLp
        ? h("div.row", h("span.chip.gold", { "data-tip": "A queued harvest: executable from its ready time, for 7 days" }, `🌾 ${sig(num(s.pendingHarvestLp), 4)} LP queued`), Number(s.harvestReadyAt) > t ? countdown(Number(s.harvestReadyAt), { prefix: "ready in", ready: "ready to execute", tip: "30 days after it was proposed" }) : h("span.chip.green", { "data-tip": "Executable for 7 days after its ready time" }, Number(s.harvestReadyAt) + 7 * DAY > t ? "ready to execute" : "expired"))
        : h("small.dim", "No harvest queued. Harvests are slow on purpose: 30 days' notice, then 7 days to act."),
    );
  });
  const lpAmt = () => amountOf(lp);
  const ethAmt = (i) => amountOf(i);
  return station({
    icon: "🗝️",
    title: "The dam keeper's desk",
    desc: "The owner may take a little LP back out for the treasury, slowly and in the open, and set how fast the sluice may spend.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: OWNER }],
    wide: true,
    children: [status, h("div.pl-pol-desk", h("label.field", "LP to harvest", lp), h("label.field", "Per-run cap (ETH)", cap), h("label.field", "Daily cap (ETH)", day))],
    actions: [
      verb("Propose a harvest", `polProposeHarvest: queues taking that LP out for the treasury; it can run 30 days from now, for 7 days. ${OWNER}`, () => sendAs("PolAdminFacet", "polProposeHarvest", [lpAmt()], { label: "Propose a POL harvest" }), { icon: "📝", kind: "ghost", fn: "PolAdminFacet.polProposeHarvest", xp: 10, sound: "stamp", done: "Harvest proposed" }),
      verb("Execute the harvest", `polExecuteHarvest: burns the queued LP under the oracle's fair-value floors; both tokens go to the treasury. Needs steady waters too. ${OWNER}`, () => sendAs("PolAdminFacet", "polExecuteHarvest", [0n, 0n], { label: "Execute the POL harvest" }), { icon: "🌾", kind: "ghost", fn: "PolAdminFacet.polExecuteHarvest", xp: 20, sound: "harvest", done: "Harvest executed" }),
      verb("Cancel the harvest", `polCancelHarvest: drops the queued harvest. ${OWNER}`, () => sendAs("PolAdminFacet", "polCancelHarvest", [], { label: "Cancel the POL harvest" }), { icon: "✖", kind: "ghost", fn: "PolAdminFacet.polCancelHarvest", xp: 10, sound: "stamp", done: "Harvest canceled" }),
      verb("Set per-run cap", `polSetMaxAccumulateAmount: the most one run may spend, 0.01-100 ETH. ${OWNER}`, () => sendAs("PolAdminFacet", "polSetMaxAccumulateAmount", [ethAmt(cap)], { label: "Set POL's per-run cap" }), { icon: "🚿", kind: "ghost", fn: "PolAdminFacet.polSetMaxAccumulateAmount", xp: 10, sound: "stamp", done: "Per-run cap set" }),
      verb("Set daily cap", `polSetDailyEthCap: the most the sluice may spend in 24 hours, 0.01-500 ETH. ${OWNER}`, () => sendAs("PolAdminFacet", "polSetDailyEthCap", [ethAmt(day)], { label: "Set POL's daily cap" }), { icon: "📅", kind: "ghost", fn: "PolAdminFacet.polSetDailyEthCap", xp: 10, sound: "stamp", done: "Daily cap set" }),
      verb("+30 days", "Time machine: 30 days forward, when a proposed harvest becomes ready (no transaction)", async () => (await timeTravel(30 * DAY), true), { icon: "⏭️", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "Time machine: +30 days", local: true }),
    ],
  });
}
