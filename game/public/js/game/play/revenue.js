// Revenue Well: protocol revenue for veSEND holders (RevenueFacet), kept by
// Diamond Dave. ETH flows in (the Fee Mill's staker share, or anyone's gift);
// once the well holds its line (1 ETH, or the owner's lower one) and 4 hours have passed since the last bucket,
// anyone draws a bucket: an epoch, shared by veSEND voting power at that moment.
// Holders claim their share of every epoch they were in, whenever they like.
//   The well          the inbox filling toward a bucket, and drawing one
//   Your share        what you are owed, your veSEND, and claiming it
//   Fill the well     pay ETH in, or have the farm stand pay its takings
//   The bucket log    every epoch, how much was claimed, and roll-overs
import { C, NET, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, refuse, span } from "../../screens/kit.js";
import { E18, ensureEth, ensureSend, ethAmount, ethPresets, ethShortfall, ethText, num, otherThan, sig, tryView, now } from "../../screens/farms/common.js";
import { burst, countUp, floatText, flyTo, reveal, shake } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { ownerDesk } from "./staking.js";
import { whole as int } from "../../helpers.js";

const DAY = 86400;
const shown = new Map();
function rolling(key, value, format) {
  const el = h("span.pl-revenue-roll", format(value));
  const prev = shown.get(key);
  shown.set(key, value);
  if (prev !== undefined && prev !== value) {
    el.classList.add(value > prev ? "pl-revenue-up" : "pl-revenue-down");
    requestAnimationFrame(() => countUp(el, prev, value, { ms: 900, format }));
  }
  return el;
}
const eth = (d) => (n) => n.toLocaleString("en-US", { maximumFractionDigits: d });
/** "3m ago", or "just now" when no time has passed (span says "now"). */
const agoText = (sec) => (Number(sec) <= 0 ? "just now" : `${span(Number(sec))} ago`);
const castLine = (i, label) => `${CAST[i].emoji} ${CAST[i].name()}: ${label}`;
/** A collapsed drawer of secondary stations under the main ones, so the page stays short (on phones most of all). */
const fold = (title, tip, ...stations) => h("details.pl-revenue-fold", h("summary.pl-revenue-foldsum", { "data-tip": tip }, title), grid(...stations));
/** A span of seconds in plain words: "4 hours", "52 weeks", "1 day". */
const words = (sec) => {
  const n = Number(sec);
  const unit = [[604800, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]].find(([u]) => n >= u && n % u === 0) ?? [1, "second"];
  const k = n / unit[0];
  return `${k} ${unit[1]}${k === 1 ? "" : "s"}`;
};
const power = (addr) => tryView("StakingViewFacet", "stakeVotingPower", [addr], 0n).then((x) => x ?? 0n);
const totalPower = () => tryView("StakingViewFacet", "stakeTotalVotingPower", [], 0n).then((x) => x ?? 0n);

/** Why an epoch can't be cut right now (null when it can), from the chain's own numbers. */
async function cutBlocker() {
  const [s, c, t, tp] = await Promise.all([view("RevenueFacet", "revenueStats", []), view("RevenueFacet", "revenueConfig", []), now(), totalPower()]);
  if (s.inbox < c.minDistributeAmount) return `The well holds ${sig(num(s.inbox), 4)} ETH; a bucket needs ${sig(num(c.minDistributeAmount))} ETH${NET.testnet ? " (a whole real ETH: on the testnet the well fills slowly, from the Fee Mill and from gifts)" : ""}. Fill it first.`;
  if (s.lastDistributeTime && t < Number(s.nextDistributeAt)) return `Buckets are at least ${span(Number(c.minDistributeInterval))} apart: the next one in ${span(Number(s.nextDistributeAt) - t)}. ${NET.timeMachine ? "Try the time machine." : "Come back then (the testnet runs on real time)."}`;
  if (tp < c.minDistributeStake) return `Nobody holds enough veSEND to share it: ${int(num(tp))} of the ${int(num(c.minDistributeStake))} an epoch needs. Lock SEND at the Staking Temple.`;
  return null;
}

export default {
  hostWho: 4,
  host: async () => {
    const [u, s] = await Promise.all([view("RevenueFacet", "revenueUserState", [me()]).catch(() => null), view("RevenueFacet", "revenueStats", []).catch(() => null)]);
    if (u && u.pending > 0n) return `There's ${sig(num(u.pending), 4)} ETH in the buckets with your name on it. Draw it up. I never sell, but I always claim.`;
    if (s && s.inbox > 0n) return `The well holds ${sig(num(s.inbox), 4)} ETH of protocol revenue. At its line, anyone can draw a bucket and share it among veSEND holders.`;
    return "The Revenue Well. Every bit of ETH the valley earns for its stakers lands here, and veSEND holders draw it up, bucket by bucket.";
  },
  intro: [
    { who: 4, text: "Diamond Dave again. This well fills with the protocol's ETH: the Fee Mill's staker share, and gifts from anyone." },
    { who: 4, text: "Once it holds its line of ETH (1 ETH, unless the owner lowered it) and 4 hours have passed, anyone can draw a bucket. That's an epoch, split by veSEND at that very moment." },
    { act: "point", text: "Your share is yours forever, even if you unlock later. You need veSEND first: lock SEND at the Staking Temple, or right here with one button." },
  ],

  /** The badge: revenue owed to you, or a full well ready to become an epoch. */
  async ready() {
    const u = await view("RevenueFacet", "revenueUserState", [me()]);
    if (u.pending > 0n) return { count: 1, text: `Revenue Well: ${sig(num(u.pending), 4)} ETH of revenue to claim` };
    return (await cutBlocker()) ? null : { count: 1, text: "Revenue Well: the well is full, draw a bucket" };
  },

  async play(root) {
    useCss("css/play/revenue.css");
    const well = theWell();
    const share = yourShare();
    root.append(grid(well.station, share.station), fold("📜 The bucket log", "Every epoch drawn: how much it held, how much is claimed, what you took, and roll-overs a year on", bucketLog()), ownerDesk(wellKeeper()));
    // one glowing station and one big button: the next thing that can actually succeed (tagged for the story's f-revenue)
    const focus = async () => {
      const [u, mine, why, s, c] = await Promise.all([view("RevenueFacet", "revenueUserState", [me()]), power(me()), cutBlocker(), view("RevenueFacet", "revenueStats", []), view("RevenueFacet", "revenueConfig", [])]);
      let next;
      if (u.pending > 0n) next = [share.station, share.claimV, false];
      else if (!mine) next = [share.station, share.lockV, true];
      else if (!why) next = [well.station, well.cutV, true];
      else if (s.inbox < c.minDistributeAmount || !NET.timeMachine) next = [well.station, well.payV, true]; // on the testnet the 4 hours are real: the well's countdown shows them
      else next = [well.station, well.waitV, true];
      for (const st of [well.station, share.station]) st.classList.toggle("station-glow", st === next[0]);
      for (const v of [share.claimV, share.lockV, well.cutV, well.payV, well.waitV]) {
        v.classList.toggle("verb-big", v === next[1]);
        if (v === next[1] && next[2]) v.setAttribute("data-step", "f-revenue");
        else v.removeAttribute("data-step");
      }
    };
    G.refreshers.add(() => focus().catch(() => {}));
    await focus().catch(() => {});
  },
};

// --- the well: the inbox and cutting an epoch -----------------------------------------------------
/** The owner's lever: the least ETH a bucket needs (the testnet's players hold a few tenths of an ETH). */
function wellKeeper() {
  const min = h("input", { type: "number", min: 0, step: "any", value: ethText(1), "aria-label": "Smallest bucket", "data-tip": "revenueSetMinDistribute: the least ETH the well needs to draw a bucket, at most 1 (0 restores 1)" });
  return station({
    icon: "🪣",
    title: "The well keeper",
    desc: "The least ETH a bucket needs. The contract's default is 1 ETH; the testnet lowers it to a game ETH, since its players hold a few tenths of one. Buckets stay at least 4 hours apart either way.",
    actions: [verb("Set the smallest bucket", "revenueSetMinDistribute(wei): at most 1 ETH (0 restores it). Only the diamond's owner may.", () => {
      let a;
      try {
        a = parseUnits(String(min.value || "0"), 18);
      } catch {
        throw refuse("That is not an amount.");
      }
      return sendAs("RevenueFacet", "revenueSetMinDistribute", [a], { label: "Set the well's smallest bucket" });
    }, { icon: "🪣", kind: "ghost", fn: "RevenueFacet.revenueSetMinDistribute", xp: 10, done: "Smallest bucket set" })],
    children: [h("label.field", "Smallest bucket (ETH)", min)],
  });
}

function theWell() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: ethText(1), "aria-label": "ETH to pay in", "data-tip": "ETH to pay into the well, in whole tokens" });
  const farmer = otherThan(5);
  const water = h("div.pl-revenue-water", h("i.pl-revenue-ripple"));
  const bucket = h("div.pl-revenue-bucket", { "aria-hidden": "true" }, h("span.pl-revenue-rope"), h("span.pl-revenue-pail", "🪣"));
  const line = h("span.pl-revenue-line", "1 ETH");
  const shaft = h("div.pl-revenue-shaft", { role: "img", "aria-label": "The well's water level against the ETH an epoch needs" }, line, water, bucket);
  const side = h("div.stack.pl-revenue-side");
  const draw = async () => {
    const [s, c, t, tp] = await Promise.all([view("RevenueFacet", "revenueStats", []), view("RevenueFacet", "revenueConfig", []), now(), totalPower()]);
    const fill = Math.min(1.25, num(s.inbox) / Math.max(1e-18, num(c.minDistributeAmount)));
    line.textContent = `${sig(num(c.minDistributeAmount), 4)} ETH`;
    water.style.height = `${8 + fill * 64}%`;
    shaft.classList.toggle("is-full", s.inbox >= c.minDistributeAmount);
    clear(
      side,
      stat({ label: "In the well", value: rolling("inbox", num(s.inbox), eth(5)), unit: "ETH", icon: "💧", kind: s.inbox >= c.minDistributeAmount ? "green" : "ice", tip: "revenueStats.inbox: ETH waiting to become the next epoch" }),
      h(
        "div.row",
        s.lastDistributeTime && Number(s.nextDistributeAt) > t ? countdown(Number(s.nextDistributeAt), { prefix: "Next bucket in", ready: "Bucket ready", tip: `Epochs are at least ${span(Number(c.minDistributeInterval))} apart` }) : h("span.chip.green", { "data-tip": "No 4-hour wait is running" }, "No wait"),
        h(`span.chip.${tp >= c.minDistributeStake ? "green" : "gold"}`, { "data-tip": `Total veSEND now (StakingViewFacet.stakeTotalVotingPower); an epoch needs at least ${int(num(c.minDistributeStake))}` }, `🔒 ${int(num(tp))} veSEND in the valley`),
      ),
      rewards([
        { icon: "🪣", text: `${s.epochCount} bucket${s.epochCount === 1n ? "" : "s"} drawn`, kind: "ice" },
        { icon: "📥", text: `${sig(num(s.totalReceived), 5)} ETH received`, kind: "" },
        { icon: "🧺", text: `${sig(num(s.totalClaimed), 5)} ETH claimed`, kind: "green" },
        s.unclaimed ? { icon: "⏳", text: `${sig(num(s.unclaimed), 5)} ETH unclaimed`, kind: "" } : null,
        s.totalRolledOver ? { icon: "♻️", text: `${sig(num(s.totalRolledOver), 5)} ETH rolled back`, kind: "" } : null,
      ]),
      h("p.pl-revenue-rules", { "data-tip": "The well's fixed rules, read from revenueConfig" }, `A bucket needs at least ${sig(num(c.minDistributeAmount))} ETH in the well and ${int(num(c.minDistributeStake))} veSEND locked across the valley, and buckets are at least ${words(c.minDistributeInterval)} apart. One claim covers up to ${c.maxClaimEpochs} buckets. Anything left unclaimed in a bucket flows back into the well after ${words(c.rollOverDelay)}.`),
    );
  };
  G.refreshers.add(draw);
  draw().catch(() => {});
  const cut = verb(
    "Draw a bucket",
    "revenueDistribute: turns the whole well into an epoch, shared by veSEND voting power at this moment. Anyone may, once it holds the well's line (revenueConfig: 1 ETH unless the owner lowered it) and 4 hours have passed since the last.",
    async () => {
      const why = await cutBlocker();
      if (why) throw refuse(why);
      return sendAs("RevenueFacet", "revenueDistribute", [], { label: "Cut a revenue epoch" });
    },
    {
      icon: "🪣",
      kind: "gold",
      fn: "RevenueFacet.revenueDistribute",
      xp: 25,
      sound: "pour",
      done: "A bucket of revenue is drawn",
      after: (r, b) => {
        bucket.classList.remove("up");
        void bucket.offsetWidth;
        bucket.classList.add("up");
        const e = eventOf(r, "RevenueEpochDistributed");
        if (e) floatText(shaft, `Epoch ${e.epoch}: ${sig(num(e.totalETH), 4)} ETH`, { kind: "crit", big: true });
        burst(shaft, { kind: "gems", count: 28, up: 0.8 });
      },
    },
  );
  const pour = (b, a) => {
    flyTo(b, shaft, { icon: "💧", count: 8 });
    setTimeout(() => floatText(shaft, `+${sig(num(a), 4)} ETH`, { kind: "heal", big: true }), 700);
    setTimeout(() => shake(shaft, 4, 260), 750);
  };
  const payV = verb("Pay into the well", "revenueDeposit: moves ETH from your ledger into the well (your ledger is topped up from your wallet with the call). The Fee Mill's staker share lands here too, every time it grinds.", async () => {
    let a;
    try {
      a = parseUnits(String(amount.value || "0"), 18);
    } catch {
      throw refuse("That is not an amount.");
    }
    if (a <= 0n) throw refuse("Type how much ETH to pay in.");
    return sendAs("RevenueFacet", "revenueDeposit", [a], { value: await ethShortfall(a), label: "Pay into the revenue well" });
  }, { icon: "💧", fn: "RevenueFacet.revenueDeposit", xp: 15, sound: "pour", done: "ETH poured into the well", after: (r, b) => pour(b, parseUnits(String(amount.value || "0"), 18)) });
  // the cast's ETH on the testnet is a few thousandths, shared by every player: a smaller gift there
  const gift = NET.testnet ? 0.2 : 1;
  const farmerV = verb(`${CAST[farmer].name()} pays ${ethText(gift)} ETH`, `${CAST[farmer].name()} pays ${ethText(gift)} ETH of farm-stand takings into the well from their own account (revenueDeposit)`, async () => {
    const from = C.accounts[farmer];
    await ensureEth(ethAmount(gift), from);
    return sendAs("RevenueFacet", "revenueDeposit", [ethAmount(gift)], { from, label: castLine(farmer, "pays into the revenue well") });
  }, { icon: "🧑‍🌾", kind: "ghost", xp: 10, sound: "pour", done: `${CAST[farmer].name()} filled the well`, after: (r, b) => pour(b, ethAmount(gift)) });
  const waitV = verb("+4 hours", "Time machine: moves your private chain's clock 4 hours forward, the gap between buckets (no transaction)", async () => (await timeTravel(4 * 3600), true), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "Time machine: +4 hours", local: true });
  return {
    shaft,
    cutV: cut,
    payV,
    waitV,
    station: station({
      icon: "⛲",
      title: "The well",
      desc: "The protocol's ETH for its stakers rises here, from the Fee Mill and from anyone who pays in. At the line (revenueConfig's minimum), anyone can draw a bucket: an epoch, split by everyone's veSEND at that moment.",
      wide: true,
      glow: true,
      children: [h("div.pl-revenue-scene", shaft, side), h("div.pl-revenue-fill", h("label.field", "ETH to pay in", amount), presets(amount, ethPresets(0.25, 0.5, 1)))],
      actions: [cut, payV, farmerV, waitV],
    }),
  };
}

// --- your share: veSEND and claiming ---------------------------------------------------------------
function yourShare() {
  const upTo = h("input", { type: "number", min: 1, max: 250, step: 1, value: "3", "aria-label": "Epochs to claim", "data-tip": "How many of your unclaimed epochs to claim at most (up to 250)" });
  const body = live(async () => {
    const [u, mine, tp, n] = await Promise.all([view("RevenueFacet", "revenueUserState", [me()]), power(me()), totalPower(), view("RevenueFacet", "revenueEpochCount", [])]);
    const share = tp ? (num(mine) / num(tp)) * 100 : 0;
    return h(
      "div.stack",
      h("div.pl-revenue-owed", h("small", "Waiting for you"), h("b.display", rolling("pending", num(u.pending), eth(6)), h("small", " ETH")), h("small.dim", u.epochsScanned ? `over ${u.epochsScanned} unclaimed epoch${u.epochsScanned === 1n ? "" : "s"}${u.more ? " (more after those)" : ""}` : "no unclaimed epochs")),
      meter({ label: "Your veSEND share right now", value: share, max: 100, kind: "green", icon: "🔒", text: `${share.toFixed(2)}%`, tip: `Your voting power ${int(num(mine))} of ${int(num(tp))} in total (StakingViewFacet). Each epoch uses the numbers at its own snapshot.` }),
      rewards([
        { icon: "📍", text: `Next to claim: epoch ${u.nextEpoch} of ${n}`, kind: "" },
        { icon: "🧺", text: `Claimed ever: ${sig(num(u.totalClaimed), 6)} ETH`, kind: "green" },
      ]),
      mine ? null : h("p.pl-revenue-warn", "🔒 You hold no veSEND, so new epochs give you nothing. Lock SEND below or at the Staking Temple."),
    );
  });
  const celebrate = async (r, b) => {
    const e = eventOf(r, "RevenueClaimed");
    flyTo(b, "#hud-eth", { icon: "💠", count: 12 });
    burst(b, { kind: "coins", count: 36 });
    if (e) await reveal({ title: `${sig(num(e.amount), 6)} ETH`, subtitle: `Revenue from epoch${e.toEpoch - e.fromEpoch > 1n ? `s ${e.fromEpoch} to ${e.toEpoch - 1n}` : ` ${e.fromEpoch}`}`, icon: "🪣", rarity: "rare", note: "Your veSEND share, paid into your ledger ETH" });
    else floatText(b, "nothing owed in those epochs", { kind: "info" });
  };
  const nothing = async () => {
    const u = await view("RevenueFacet", "revenueUserState", [me()]);
    if (!u.epochsScanned) throw refuse("No epochs are waiting for you. Draw a bucket at the well first.");
    if (!u.pending) throw refuse("Nothing is owed to you in the epochs waiting: your share comes from epochs drawn while you held veSEND.");
  };
  const claimV = verb("Claim my revenue", "revenueClaim: pays your share of every unclaimed epoch (up to 250) into your ledger ETH", async () => (await nothing(), sendAs("RevenueFacet", "revenueClaim", [], { label: "Claim revenue" })), { icon: "🪣", kind: "gold", fn: "RevenueFacet.revenueClaim", xp: 30, quest: "claim", sound: "cashout", win: true, done: "Revenue claimed", after: celebrate });
  const fewV = verb("Claim a few", "revenueClaimUpTo: pays your share of at most that many unclaimed epochs, oldest first", async () => {
        await nothing();
        const n = BigInt(Math.max(1, Math.min(250, Math.floor(Number(upTo.value || 1)))));
        return sendAs("RevenueFacet", "revenueClaimUpTo", [n], { label: `Claim revenue (${n} epochs)` });
      }, { icon: "🧺", kind: "ghost", fn: "RevenueFacet.revenueClaimUpTo", xp: 20, quest: "claim", sound: "cashout", done: "Revenue claimed", after: celebrate });
  const lockV = verb("Lock 1M SEND first", "StakingFacet.stakeLock at the Staking Temple: locks 1,000,000 SEND for 30 days (about 450,000 veSEND), so the next epochs count you in. Your ledger is topped up from your wallet first.", async () => {
        if (!P.world.modules.staking) throw refuse("The Staking Temple isn't built yet: build it on the map first.");
        const amount = 1_000_000n * E18;
        await ensureSend(amount);
        return sendAs("StakingFacet", "stakeLock", [amount, BigInt(30 * DAY)], { label: "Lock SEND for veSEND" });
      }, { icon: "🔒", kind: "ghost", xp: 20, sound: "chest", done: "SEND locked: you have veSEND" });
  return {
    claimV,
    lockV,
    station: station({
      icon: "🧺",
      title: "Your share",
      desc: "Each epoch pays you min(your veSEND, total) / total of its ETH, measured at its snapshot, so unlocking later never loses it. Claim everything, or a few epochs at a time.",
      children: [body, h("label.field", "Claim a few: how many epochs", upTo)],
      actions: [claimV, fewV, lockV],
    }),
  };
}

// --- the bucket log: epochs and roll-overs -------------------------------------------------------------
function bucketLog() {
  const log = live(async () => {
    const [n, t] = await Promise.all([view("RevenueFacet", "revenueEpochCount", []), now()]);
    if (!n) return h("p.dim", "No buckets drawn yet. When the well reaches its line, draw the first.");
    const tiles = [];
    for (let i = n - 1n; i >= 0n && tiles.length < 8; i--) {
      const [e, mineIn] = await Promise.all([view("RevenueFacet", "revenueEpochAt", [i]), view("RevenueFacet", "revenueClaimedIn", [me(), i])]);
      const idle = e.totalETH > e.claimed + e.rolledOver ? e.totalETH - e.claimed - e.rolledOver : 0n;
      const claimedPct = e.totalETH ? (num(e.claimed) / num(e.totalETH)) * 100 : 0;
      const canRoll = idle > 0n && !e.rolledOver && t >= Number(e.rollOverAt);
      tiles.push(
        h(
          `div.pl-revenue-epoch${mineIn ? ".mine" : ""}`,
          h("div.row.between", h("b", `🪣 Epoch ${i}`), h("small.dim", agoText(t - Number(e.timestamp)))),
          meter({ label: `${sig(num(e.claimed), 5)} of ${sig(num(e.totalETH), 5)} ETH claimed`, value: claimedPct, max: 100, kind: "ice", text: `${claimedPct.toFixed(0)}%`, tip: `Split over ${int(num(e.totalLocked))} veSEND at its snapshot` }),
          h("small", mineIn ? `You took ${sig(num(mineIn), 6)} ETH` : "You took nothing from it", e.rolledOver ? ` · ${sig(num(e.rolledOver), 5)} ETH rolled back` : ""),
          idle && !e.rolledOver
            ? canRoll
              ? verb("Roll it over", "revenueRollOver: a year after an epoch, anyone sends its unclaimed ETH back into the well for the next epoch (never to the treasury)", () => sendAs("RevenueFacet", "revenueRollOver", [i], { label: `Roll epoch ${i} over` }), { icon: "♻️", kind: "ghost", fn: "RevenueFacet.revenueRollOver", xp: 15, sound: "pour", done: `Epoch ${i} rolled back into the well` })
              : countdown(Number(e.rollOverAt), { prefix: "Roll-over in", ready: "Can roll over", tip: "revenueEpochAt.rollOverAt: unclaimed ETH may go back to the well 52 weeks after the epoch" })
            : null,
        ),
      );
    }
    return h("div.pl-revenue-epochs", tiles);
  });
  return station({
    icon: "📜",
    title: "The bucket log",
    desc: "Every epoch drawn, newest first: how much it held, how much is claimed, and what you took. A year on, anyone may roll an epoch's unclaimed ETH back into the well.",
    children: [log],
    actions: [verb("+1 year", "Time machine: one year forward, when old epochs' unclaimed ETH may roll back to the well (no transaction). Staking locks run out too.", async () => (await timeTravel(365 * DAY), true), { icon: "⏭️", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "Time machine: +1 year", local: true })],
  });
}
