// veSEND staking, LP farms, gauge votes and bribes: lock SEND for voting
// power, farm the SEND/ETH LP with a veSEND boost, steer the farms' emission
// with weekly gauge votes (open or commit-reveal), and pay voters to vote.
import { hexlify, randomBytes } from "/vendor/ethers.min.js";
import {
  C, CAST, DAY, E18, ETH, HOUR, KIND, SEND,
  actions, amt, bal, bar, card, castName, castPick, chip, choice, clear, doBtn, dur, empty, ensureSend, ethShortfall, eventOf,
  fields, fmtCur, fmtEth, fmtSend, h, hasModule, integer, isMe, kv, live, makeId, me, moneyStrip, msg, note, now, num, others,
  ownerTools, pct, resultBox, sendAs, setAmt, sig, span, sub, tiles, timeBtn, tryView, view, when, who, fillBtn, reactive, watch, chainSelect, liveKeep, strayBtn, fromChain, sendWords,
  NET, castScale, seedOf,
} from "./common.js";
import { P, save } from "../../state.js";
import { btn, toast } from "../../ui.js";
import { poolId } from "./dex.js";
import { timesOf as x } from "../../helpers.js";

const RUNGS = [7 * DAY, 30 * DAY, 90 * DAY, 182 * DAY, 365 * DAY, 2 * 365 * DAY, 4 * 365 * DAY];
const rungLabel = (s) => (s >= 365 * DAY ? `${s / (365 * DAY)}y` : `${s / DAY}d`);

/** Running staking positions an account holds on the ledger (StakingViewFacet.stakePositionViewsOf). */
export const positionsOf = async (addr = me()) => [...((await tryView("StakingViewFacet", "stakePositionViewsOf", [addr], [])) ?? [])].filter((p) => p.exists);
const running = (ps) => ps.filter((p) => !p.expired && p.votingPower > 0n);

/** A rung picker: chips for lock lengths; onPick(seconds). */
function rungs(cur, onPick, boosts) {
  const wrap = h("div.fx-rungs", { role: "group", "aria-label": "Lock length" });
  const draw = (v) =>
    clear(
      wrap,
      RUNGS.map((s, i) =>
        h("button.fx-rung", { type: "button", "aria-pressed": String(s === v), "data-tip": `Lock for ${dur(s)}${boosts?.[i] ? `: ${x(boosts[i])} boost` : ""}`, onclick: () => { draw(s); onPick(s); } }, h("b", rungLabel(s)), boosts?.[i] ? x(boosts[i]) : ""),
      ),
    );
  draw(cur);
  return wrap;
}

/** A cast member opens a lock from their own wallet SEND. */
async function castLock(i, amount, duration) {
  const from = C.accounts[i];
  await ensureSend(amount, from);
  return sendAs("StakingFacet", "stakeLock", [amount, BigInt(duration)], { from, label: `${castName(i)} locks SEND` });
}

// --- staking -----------------------------------------------------------------------------------------
export function stakingPanel(root) {
  const res = resultBox();
  const st = { dur: 365 * DAY };
  const amountF = fromChain(amt("SEND to lock", "1000000", "How much SEND to lock"), async () => {
    const c = await view("StakingViewFacet", "stakeConfig");
    return { tip: `At least ${sendWords(c.minStake)}, at most ${sendWords(c.maxStakePerPosition)} per position (stakeConfig)` };
  });
  const heroF = integer("Hero id (optional)", "0", "An idle Kingdoms hero you own: +0.5x boost while it sits in the lock");
  const preview = reactive(async () => {
    const [b, cfg] = await Promise.all([view("StakingViewFacet", "stakeCalculateBoost", [BigInt(st.dur)]), view("StakingViewFacet", "stakeConfig")]);
    const a = amountF.safe();
    const hero = heroF.read() > 0n ? cfg.heroBonusBps : 0n;
    return kv([
      ["Boost", `${x(b + hero)}${hero ? " (with the hero)" : ""}`, "stakeCalculateBoost: 0.4x at 7 days to 4.0x at 4 years, linear"],
      ["veSEND you get", sig(num((a * (b + hero)) / 10000n)), "Voting power = amount × boost, until the lock ends; then 0"],
      ["Unlocks", `in ${dur(st.dur)}`, "Leaving earlier costs a flat 25% of the principal, to the treasury"],
      ["Per-position cap", fmtSend(cfg.maxStakePerPosition, 0), "maxStakePerPosition"],
    ]);
  });
  watch(preview, amountF, heroF);
  let rungEl = h("div");
  (async () => {
    const boosts = await Promise.all(RUNGS.map((s) => view("StakingViewFacet", "stakeCalculateBoost", [BigInt(s)])));
    rungEl.replaceWith((rungEl = rungs(st.dur, (s) => { st.dur = s; preview.now(); }, boosts)));
  })();

  const lockBtn = doBtn("🔒 Lock SEND", "Opens a new veSEND position (stakeLock, or stakeLockWithHero with a hero id)", async () => {
    const hero = heroF.read();
    const r = hero > 0n
      ? await sendAs("StakingFacet", "stakeLockWithHero", [amountF.read(), BigInt(st.dur), hero], { label: "Lock SEND with a hero" })
      : await sendAs("StakingFacet", "stakeLock", [amountF.read(), BigInt(st.dur)], { label: "Lock SEND" });
    const e = eventOf(r, "StakeLocked");
    res.show("win", `Position #${e.positionId} opened`, `${fmtSend(e.amount, 0)} locked for ${dur(e.lockDuration)} at ${x(e.boostBps)}.`);
    return r;
  }, { xp: 50, quest: "stake", sound: "powerup", check: async () => {
    const c = await view("StakingViewFacet", "stakeConfig");
    if (amountF.read() < c.minStake) return `Lock at least ${sendWords(c.minStake)}.`;
    if (amountF.read() > c.maxStakePerPosition) return `One position holds at most ${sendWords(c.maxStakePerPosition)}.`;
  } });

  // a tenth on the testnet, where the cast's SEND is shared by every player
  const castBtn = (i, a0, d, label, a = castScale(a0)) =>
    doBtn(`${castName(i)} ${NET.testnet ? label.replace(/\d+M/, `${Number(a / E18).toLocaleString("en-US")}`) : label}`, `${CAST[i].name()} locks ${fmtSend(a, 0)} for ${dur(d)} from their own account (depositing from their wallet first)`, async () => {
      const r = await castLock(i, a, d);
      const e = eventOf(r, "StakeLocked");
      res.show("win", `${castName(i)} locked up`, `Position #${e.positionId}: ${fmtSend(e.amount, 0)} at ${x(e.boostBps)}.`);
      return r;
    }, { xp: 15, kind: "ghost", sound: "powerup" });

  const positions = liveKeep(async () => {
    const [ps, t, cfg] = await Promise.all([positionsOf(), now(), view("StakingViewFacet", "stakeConfig")]);
    if (!ps.length) return empty("You have no positions. Lock some SEND above.");
    return h("div.fx-list", ps.map((p) => positionCard(p, t, cfg, res)));
  });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🔒",
        "Lock SEND for veSEND",
        note("Every lock is its own position (a ledger token you can hand on). Longer locks get a bigger boost: more voting power and a bigger share of the SEND stream. Voting power ends the second the lock does."),
        fields(amountF, heroF),
        rungEl,
        preview.el,
        actions(lockBtn),
        res.el,
      ),
      card("🏆", "veSEND board", note("Everyone's voting power now, read from the chain."), board()),
    ),
    card("🗝️", "Your positions", positions),
    h(
      "div.grid.cols-2",
      card("🎭", "The cast locks up too", note("Votes on grants, bounties and gauges need several holders. These locks come from each character's own SEND."), h("div.row", castBtn(4, 50_000_000n * E18, 4 * 365 * DAY, "locks 50M for 4 years"), castBtn(6, 20_000_000n * E18, 365 * DAY, "locks 20M for a year"), castBtn(7, 5_000_000n * E18, 30 * DAY, "locks 5M for 30 days"), castBtn(1, 10_000_000n * E18, 182 * DAY, "locks 10M for 6 months")), anyLock(res)),
      card("🌊", "The SEND stream", streamCard(res)),
    ),
    ownerTools("Staking settings", ...stakingOwner()),
  );
}

/** Any character locks any amount for any rung, from their own account. */
function anyLock(res) {
  const whoF = castPick("Who locks", { def: 3, tip: "Any character; they pay from their own SEND" });
  const a = fromChain(amt("SEND", "5000000", "How much they lock"), async () => ({ tip: `How much they lock: at least ${sendWords((await view("StakingViewFacet", "stakeConfig")).minStake)}` }));
  const d = choice("For", RUNGS.map((s) => ({ value: s, label: dur(s) })), "Lock length");
  return h(
    "div.stack",
    sub("Anyone else"),
    fields(whoF, a, d),
    actions(
      doBtn("🔒 Lock for them", "stakeLock sent by that character (topping up their ledger from their wallet first)", async () => {
        const { i } = whoF.read();
        const r = await castLock(i, a.read(), d.read());
        const e = eventOf(r, "StakeLocked");
        res.show("win", `${castName(i)} locked up`, `Position #${e.positionId}: ${fmtSend(e.amount, 0)} at ${x(e.boostBps)}.`);
        return r;
      }, { xp: 10, kind: "ghost", sound: "powerup" }),
    ),
  );
}

function positionCard(p, t, cfg, res) {
  const top = amt("Top up", "1000000", "SEND to add to this position (at least the staking minimum)");
  const ext = choice("New lock", RUNGS.map((s) => ({ value: BigInt(s), label: dur(s) })), "Restarts the lock from now at this length (must end later than now)");
  const maxB = Number(cfg.maxBoostBps + cfg.heroBonusBps);
  const lockPct = p.lockDuration ? Math.max(0, Math.min(100, (1 - Number(p.timeLeft) / Number(p.lockDuration)) * 100)) : 100;
  return h(
    "div.fx-item",
    h("div.row.between", h("h4", `Position #${p.id}`), h("div.row", p.expired ? chip("lock ended", "gold", "No voting power or boost after the lock ends") : chip(`unlocks ${when(p.lockEnd, t)}`, "ice", "Honest countdown against chain time"), p.autoMaxLock ? chip("♾️ auto-max", "gold", "Every claim re-extends the lock to 4 years") : null, p.heroId ? chip(`🦸 hero #${p.heroId}`, "green", "+0.5x while the hero sits in the lock") : null)),
    tiles([
      { k: "Locked", v: fmtSend(p.amount, 0), small: true },
      { k: "Boost", v: x(p.boostBps), small: true, tip: `Max ${x(maxB)}` },
      { k: "veSEND", v: sig(num(p.votingPower)), small: true, tip: "Your voting power from this position" },
      { k: "Reward waiting", v: fmtSend(p.pendingReward, 2), small: true, tip: "stakePending: SEND from the stream" },
    ]),
    h("div.dim", `Boost (max ${x(maxB)} with a hero)`),
    bar((Number(p.boostBps) / maxB) * 100, "", "Boost against the 4.5x maximum"),
    h("div.dim", `Lock progress (${dur(p.lockDuration)} lock)`),
    bar(lockPct, "ice", "How much of the lock has passed"),
    actions(
      doBtn("🧺 Claim", "stakeClaim: pays this position's SEND reward", async () => {
        const r = await sendAs("StakingFacet", "stakeClaim", [p.id], { label: "Claim staking reward" });
        const e = eventOf(r, "StakeRewardPaid");
        const s = eventOf(r, "StakePotShortfall");
        res.show(s ? "warn" : "win", "Claimed", `${fmtSend(e?.amount ?? 0n, 4)} paid.${s ? ` The pot ran short by ${fmtSend(s.unpaid, 2)}: the stream pauses until the owner refills it.` : ""}`);
        return r;
      }, { xp: 25, quest: "claim", sound: "cashout", check: async () => ((await view("StakingViewFacet", "stakePending", [p.id])) ? null : "Nothing to claim yet: the owner funds the stream from the reward pot.") }),
      p.canWithdraw
        ? doBtn("🔓 Withdraw", "stakeWithdraw: principal and reward back, the lock has ended", () => sendAs("StakingExitFacet", "stakeWithdraw", [p.id], { label: "Withdraw a position" }), { xp: 30, sound: "cashout", kind: "gold" })
        : doBtn("🏃 Leave early", `stakeEarlyWithdraw: you get the principal minus ${fmtSend(p.earlyExitPenalty, 0)} (25%) plus the reward`, async () => {
            const r = await sendAs("StakingExitFacet", "stakeEarlyWithdraw", [p.id], { label: "Early exit" });
            const e = eventOf(r, "StakeEarlyWithdrawn");
            res.show("warn", "Left early", `Got ${fmtSend(e.received, 2)}; ${fmtSend(e.penalty, 2)} went to the treasury.`);
            return r;
          }, { xp: 10, kind: "danger" }),
      doBtn("♾️ Auto-max", p.autoMaxLock ? "Turns auto-max-lock off (the lock is not shortened)" : "Turns auto-max-lock on: the lock jumps to 4 years at 4.0x and every claim re-extends it. This commits the SEND for four years.", () => sendAs("StakingFacet", "stakeToggleAutoMaxLock", [p.id], { label: "Toggle auto-max-lock" }), { xp: 15, kind: "ghost" }),
      doBtn("🔄 Sync", "stakeSync: refreshes this position's voting record after a plain ledger transfer", () => sendAs("StakingFacet", "stakeSync", [p.id], { label: "Sync a position" }), { xp: 10, kind: "ghost" }),
    ),
    h(
      "details",
      h("summary", { "data-tip": "Top up, extend, hand the position to someone, or the emergency exit" }, "More moves"),
      h(
        "div.stack",
        { style: { marginTop: "0.5rem" } },
        live(async () => {
          const [lid, pv] = await Promise.all([view("StakingViewFacet", "stakeLedgerId", [p.id]), view("StakingViewFacet", "stakePosition", [p.id])]);
          return note(`Ledger id 0x${lid.toString(16).slice(0, 4)}…${lid.toString(16).slice(-4)} (stakeLedgerId): whoever holds it controls the position. Its votes are recorded under ${who(pv.votingHolder)} (stakePosition).`);
        }),
        fields(top, ext),
        actions(
          doBtn("➕ Top up", "stakeIncreaseAmount: claims first, then re-rates the WHOLE position to the smaller of its boost and the boost for the time left", () => sendAs("StakingFacet", "stakeIncreaseAmount", [p.id, top.read()], { label: "Top up a position" }), { xp: 20, kind: "ghost", quest: "stake" }),
          doBtn("⏫ Extend", "stakeExtendLock: restarts the lock from now at the new length and its boost", () => sendAs("StakingFacet", "stakeExtendLock", [p.id, ext.read()], { label: "Extend a lock" }), { xp: 20, kind: "ghost" }),
          doBtn("🆘 Emergency exit", "stakeEmergencyWithdraw: only after the owner declares an emergency; everything back, no penalty", () => sendAs("StakingExitFacet", "stakeEmergencyWithdraw", [p.id], { label: "Emergency exit" }), { xp: 10, kind: "ghost" }),
        ),
        (() => {
          const to = castPick("Hand it to", { skip: [C.accounts.indexOf(me())], tip: "A plain ledger transfer of the position token: they control it from then on" });
          return h("div.stack", fields(to), actions(doBtn("🎁 Hand over", "LedgerFacet.transfer of the position's ledger id. Its unclaimed reward travels with it; the receiver adopts its votes with Sync.", () => sendAs("LedgerFacet", "transfer", [to.read().addr, p.ledgerId, 1n], { label: "Hand over a position" }), { xp: 15, kind: "ghost" })));
        })(),
      ),
    ),
  );
}

function board() {
  return live(async () => {
    const [n, total, t] = await Promise.all([view("StakingViewFacet", "stakeCount"), view("StakingViewFacet", "stakeTotalVotingPower"), now()]);
    const by = new Map();
    for (let i = 0n; i < n; i++) {
      const p = await view("StakingViewFacet", "stakeAt", [i]);
      if (!p.exists) continue;
      const k = p.owner.toLowerCase();
      const cur = by.get(k) ?? { addr: p.owner, power: 0n, locked: 0n, n: 0 };
      cur.power += p.votingPower;
      cur.locked += p.amount;
      cur.n++;
      by.set(k, cur);
    }
    const rows = [...by.values()].sort((a, b) => (b.power > a.power ? 1 : b.power < a.power ? -1 : 0));
    const mine = await view("StakingViewFacet", "stakeVotingPower", [me()]);
    const day = await tryView("StakingViewFacet", "stakeVotingPowerAt", [me(), BigInt(t - DAY)], 0n);
    const dayTotal = await tryView("StakingViewFacet", "stakeTotalVotingPowerAt", [BigInt(t - DAY)], 0n);
    const [held, voting, cps] = await Promise.all([view("StakingViewFacet", "stakePositionsOf", [me()]), view("StakingViewFacet", "stakeVotingPositionsOf", [me()]), view("StakingViewFacet", "stakeNumCheckpoints", [me()])]);
    return h(
      "div.stack",
      tiles([
        { k: "Your veSEND", v: sig(num(mine)), tip: "stakeVotingPower" },
        { k: "A day ago", v: sig(num(day ?? 0n)), tip: "stakeVotingPowerAt(you, now − 1 day): real history" },
        { k: "Everyone", v: sig(num(total)), tip: `stakeTotalVotingPower; a day ago ${sig(num(dayTotal ?? 0n))} (stakeTotalVotingPowerAt)` },
      ]),
      note(`You hold position${held.length === 1 ? "" : "s"} ${[...held].map((i) => `#${i}`).join(", ") || "none"} on the ledger (stakePositionsOf); ${voting.length} count for your votes (stakeVotingPositionsOf, adopt a gifted one with Sync); ${cps} voting checkpoints (stakeNumCheckpoints).`),
      rows.length
        ? h(
            "div.fx-list",
            rows.map((r, i) => h("div.fx-votes", h("b", `${i + 1}.`), h("div.stack", { style: { gap: "0.2rem" } }, h("span", who(r.addr), h("span.dim", ` · ${r.n} position${r.n > 1 ? "s" : ""}, ${fmtSend(r.locked, 0)} locked`)), bar(total ? (num(r.power) / num(total)) * 100 : 0, isMe(r.addr) ? "" : "ice")), h("b", sig(num(r.power))))),
          )
        : empty("Nobody has locked any SEND yet."),
    );
  });
}

function streamCard(res) {
  return h(
    "div.stack",
    note("Rewards are a fixed SEND per second, shared by boosted amount. They come from a pot the owner funds; when it runs dry the stream pauses (StakePotShortfall) and nothing is ever promised twice."),
    live(async () => {
      const s = await view("StakingViewFacet", "stakeStats");
      return h(
        "div.stack",
        tiles([
          { k: "Per day", v: fmtSend(s.rewardRate * 86400n, 0), small: true, tip: `${sig(num(s.rewardRate))} SEND per second` },
          { k: "Pot", v: fmtSend(s.rewardPot, 0), small: true, tip: "Not yet emitted" },
          { k: "Reserved", v: fmtSend(s.rewardsReserved, 2), small: true, tip: "Emitted, owed to holders" },
          { k: "Locked", v: fmtSend(s.totalStaked, 0), small: true, tip: `${s.positionCount} positions; boosted ${sig(num(s.totalBoosted))}` },
        ]),
        s.rewardPot && s.rewardRate ? note(`The pot lasts about ${span(Number(s.rewardPot / s.rewardRate))} at this rate.`) : msg("warn", "The pot is empty", "The owner (or an approved notifier) funds it with stakeNotifyReward."),
        s.emergency ? msg("bust", "Emergency declared", "No new locks. Everyone can leave with no penalty.") : null,
        kv([
          ["Paid out", fmtSend(s.totalRewardsPaid, 2), ""],
          ["Penalties", fmtSend(s.totalPenalties, 2), "Early exits, to the treasury"],
        ]),
      );
    }),
    actions(
      doBtn("⚙️ Catch up", "stakeCatchUp(128): walks a long backlog of lock ends. Anyone may; it never changes a result.", () => sendAs("StakingFacet", "stakeCatchUp", [128n], { label: "Staking catch-up" }), { xp: 10, kind: "ghost" }),
      timeBtn(DAY),
      timeBtn(30 * DAY),
    ),
  );
}

function stakingOwner() {
  const fund = fromChain(amt("Fund the pot (SEND)", "10000000", "SEND from your ledger into the reward pot"), async () => ({ tip: `At least ${sendWords((await view("StakingViewFacet", "stakeConfig")).minNotifyAmount)} from your ledger (stakeConfig.minNotifyAmount)` }));
  const rate = fromChain(amt("SEND per second", "8.243", "The stream's rate"), async () => {
    const c = await view("StakingViewFacet", "stakeConfig");
    return { value: c.rewardRate, tip: `SEND emitted per second across all running locks; at most ${sendWords(c.maxRewardRate)} per second` };
  });
  const capP = fromChain(amt("Per-position cap", "100000000", "Most SEND one position may hold"), async () => ({ value: (await view("StakingViewFacet", "stakeConfig")).maxStakePerPosition }));
  const capT = fromChain(amt("Total cap", "2000000000", "Most SEND the module may hold"), async () => ({ value: (await view("StakingViewFacet", "stakeConfig")).maxTotalStaked }));
  const who_ = castPick("Notifier", { def: 1, tip: "Who may fund the pot besides you" });
  let armed = false;
  const emerg = btn("🆘 Declare emergency", "stakeDeclareEmergency: IRREVERSIBLE. Stops new locks for good and lets everyone leave with no penalty. Click twice to confirm.", async (e) => {
    if (!armed) {
      armed = true;
      const b = e.currentTarget;
      b.textContent = "⚠️ Click again: this is forever";
      setTimeout(() => ((armed = false), (b.textContent = "🆘 Declare emergency")), 5000);
      return;
    }
    const { act } = await import("../../game.js");
    act("Emergency declared", () => sendAs("StakingAdminFacet", "stakeDeclareEmergency", []), { xp: 10, near: e.currentTarget });
  }, { kind: "danger" });
  return [
    fields(fund, rate),
    actions(
      doBtn("💰 Fund the pot", "stakeNotifyReward: moves SEND from your ledger into the reward pot", () => sendAs("StakingAdminFacet", "stakeNotifyReward", [fund.read()], { label: "Fund the staking pot" }), { xp: 20, sound: "coin" }),
      doBtn("Set rate", "stakeSetRewardRate", () => sendAs("StakingAdminFacet", "stakeSetRewardRate", [rate.read()]), { xp: 10, kind: "ghost" }),
    ),
    fields(capP, capT),
    actions(
      doBtn("Set per-position cap", "stakeSetMaxStakePerPosition", () => sendAs("StakingAdminFacet", "stakeSetMaxStakePerPosition", [capP.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Set total cap", "stakeSetMaxTotalStaked", () => sendAs("StakingAdminFacet", "stakeSetMaxTotalStaked", [capT.read()]), { xp: 10, kind: "ghost" }),
    ),
    fields(who_),
    live(async () => note(`${who(who_.read().addr)} ${(await view("StakingViewFacet", "stakeIsNotifier", [who_.read().addr])) ? "may" : "may not"} fund the pot now (stakeIsNotifier).`)),
    actions(
      doBtn("✅ Allow notifier", "stakeSetNotifier(true)", () => sendAs("StakingAdminFacet", "stakeSetNotifier", [who_.read().addr, true]), { xp: 10, kind: "ghost" }),
      doBtn("✖ Stop notifier", "stakeSetNotifier(false)", () => sendAs("StakingAdminFacet", "stakeSetNotifier", [who_.read().addr, false]), { xp: 10, kind: "ghost" }),
      strayBtn("🪙 Drop 10,000 SEND in", async () => (await view("StakingViewFacet", "stakeConfig")).escrow, async () => SEND, async () => 10_000n * E18, "10,000 SEND"),
      doBtn("🧹 Sweep stray SEND", "stakeSweep(SEND): sends what the escrow holds beyond principal and pots to the treasury", () => sendAs("StakingAdminFacet", "stakeSweep", [SEND]), { xp: 10, kind: "ghost" }),
      emerg,
    ),
  ];
}

// --- farms ------------------------------------------------------------------------------------------------
const farmLabel = (f) => `Field #${f.id}`;

export function farmPanel(root) {
  const res = resultBox();
  const amtF = fromChain(amt("LP shares", "1000", "LP shares of the SEND/ETH pool"), async () => {
    const c = await view("FarmViewFacet", "farmConfig");
    return { value: c.minStake, tip: `LP shares of the SEND/ETH pool: at least ${sig(num(c.minStake))} per stake (farmConfig.minStake)` };
  });
  const farmSel = h("select", { "aria-label": "Farm", "data-tip": "Which field to farm" });
  const farmField = h("label.field", "Field", farmSel);
  const farmId = () => BigInt(farmSel.value || "1");
  (async () => {
    const list = (await tryView("FarmViewFacet", "farmList", [], [])) ?? [];
    clear(farmSel, list.length ? [...list].map((f) => h("option", { value: String(f.id) }, `${farmLabel(f)}${f.active ? "" : " (closed)"}`)) : h("option", { value: "1" }, "No fields yet"));
  })();

  const myLp = async (addr = me()) => bal(makeId(KIND.LP, (await poolId()) || 1n), addr);

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🌽",
        "The fields",
        note("Stake the SEND/ETH LP from the DEX in a field to earn SEND. Your veSEND boosts your weight (1.0x to 4.5x). Each week's gauge vote decides how the stream is split between the fields."),
        live(async () => {
          const [cfg, list, t] = await Promise.all([view("FarmViewFacet", "farmConfig"), view("FarmViewFacet", "farmList"), now()]);
          if (!list.length) return msg("warn", "No fields yet", "The owner registers the SEND/ETH LP as fields (farmAdd). One LP can back several fields, so the gauges have something to vote between.");
          return h(
            "div.stack",
            tiles([
              { k: "Stream", v: `${fmtSend(cfg.rewardRate * 86400n, 0)}/day`, small: true, tip: "farmConfig.rewardRate × 1 day" },
              { k: "Period ends", v: cfg.periodFinish ? when(cfg.periodFinish, t) : "not started", small: true, tip: "farmNotifyReward starts a period" },
              { k: "Reserve", v: fmtSend(cfg.rewardReserve, 0), small: true, tip: "SEND set aside for rewards" },
              { k: "Per period", v: fmtSend(await view("FarmViewFacet", "farmRewardForDuration"), 0), small: true, tip: "farmRewardForDuration" },
            ]),
            h(
              "div.fx-list",
              [...list].map((f) =>
                h(
                  "div.fx-item",
                  h("div.row.between", h("h4", `🌽 ${farmLabel(f)}`), h("div.row", f.active ? chip("open", "green") : chip("closed", "red", "Closed to new stakes and votes"), chip(f.shareFromGauge ? "share set by the gauge vote" : "share set by the owner", f.shareFromGauge ? "ice" : "", "Each epoch uses last epoch's gauge vote if it met quorum, else the owner's allocation points"))),
                  h("div.dim", `Share of the stream: ${pct(f.shareBps)} · ${fmtSend(f.rewardPerSecond * 86400n, 2)}/day`),
                  bar(Number(f.shareBps) / 100, "", "This field's share of the stream"),
                  kv([
                    ["Staked", `${sig(num(f.totalStaked))} LP by ${f.stakerCount}`, "Boosted weight: " + sig(num(f.totalEffective))],
                    ["Paid / emitted", `${fmtSend(f.paid, 2)} / ${fmtSend(f.emitted, 2)}`, `Forfeited ${fmtSend(f.forfeited, 2)}`],
                  ]),
                ),
              ),
            ),
          );
        }),
      ),
      card(
        "👩‍🌾",
        "Your crops",
        live(async () => {
          const [stakes, lp, boost, t] = await Promise.all([view("FarmViewFacet", "farmStakesOf", [me()]), myLp(), view("StakingViewFacet", "stakeBoostOf", [me()]), now()]);
          return h(
            "div.stack",
            tiles([
              { k: "LP in your ledger", v: sig(num(lp)), tip: "Get it by adding liquidity on the DEX" },
              { k: "Your veSEND boost", v: boost.boostBps ? x(boost.boostBps) : "1.0x", small: true, tip: boost.until ? `Lasts until your earliest lock ends (${when(boost.until, t)})` : "Lock SEND for veSEND to raise it" },
            ]),
            stakes.length
              ? h(
                  "div.fx-list",
                  [...stakes].map((s) =>
                    h(
                      "div.fx-item",
                      h("div.row.between", h("h4", `Field #${s.farmId}`), chip(`${x(s.boostBps)} boost${s.liveBoostBps !== s.boostBps ? ` (live ${x(s.liveBoostBps)}: refresh!)` : ""}`, s.liveBoostBps > s.boostBps ? "gold" : "green", "The boost recorded for you, and what your locks give now")),
                      kv([
                        ["Staked", `${sig(num(s.staked))} LP (weight ${sig(num(s.effective))})`, ""],
                        ["Harvest waiting", fmtSend(s.pending, 4), "farmPending"],
                        ["Boost lapses", s.boostUntil ? when(s.boostUntil, t) : "—", "Falls back to 1.0x when the earliest lock behind it ends"],
                      ]),
                      actions(
                        doBtn("🧺 Harvest", "farmClaim: pays your SEND and re-reads your boost", async () => {
                          const r = await sendAs("FarmFacet", "farmClaim", [s.farmId], { label: "Harvest a field" });
                          res.show("win", "Harvested", `${fmtSend(eventOf(r, "FarmRewardPaid")?.amount ?? 0n, 4)} paid.`);
                          return r;
                        }, { xp: 25, quest: "claim", sound: "cashout", check: async () => ((await view("FarmViewFacet", "farmPending", [s.farmId, me()])) ? null : "Nothing to harvest yet: the owner funds a reward period first.") }),
                        doBtn("🔁 Refresh boost", "farmRefreshBoost(you): re-reads your veSEND boost", () => sendAs("FarmFacet", "farmRefreshBoost", [s.farmId, me()], { label: "Refresh farm boost" }), { xp: 10, kind: "ghost" }),
                        doBtn("🚜 Exit", "farmExit: all your LP back, plus the harvest", () => sendAs("FarmFacet", "farmExit", [s.farmId], { label: "Exit a field" }), { xp: 20, kind: "gold", sound: "cashout" }),
                        doBtn("🆘 Emergency", "farmEmergencyWithdraw: all your LP back, the harvest is forfeited", () => sendAs("FarmFacet", "farmEmergencyWithdraw", [s.farmId], { label: "Emergency withdraw from a field" }), { xp: 10, kind: "danger" }),
                      ),
                    ),
                  ),
                )
              : empty("Nothing planted yet."),
          );
        }),
        fields(farmField, amtF),
        h("div.row", fillBtn("All my LP", "Fills in all the LP shares in your ledger", async () => setAmt(amtF, await myLp()))),
        actions(
          doBtn("🌱 Plant LP", "farmStake: moves LP shares from your ledger into the field", () => sendAs("FarmFacet", "farmStake", [farmId(), amtF.read()], { label: "Stake LP in a field" }), { xp: 40, quest: "farm", sound: "powerup" }),
          doBtn("🪣 Take some out", "farmWithdraw: LP back to your ledger; the harvest stays claimable", () => sendAs("FarmFacet", "farmWithdraw", [farmId(), amtF.read()], { label: "Withdraw LP from a field" }), { xp: 15, kind: "ghost" }),
          timeBtn(DAY),
        ),
        res.el,
      ),
    ),
    h(
      "div.grid.cols-2",
      card(
        "🎭",
        "Neighbors",
        note("Anyone may bring another staker's stale boost down (never up), so a sold lock stops boosting a farm."),
        live(async () => {
          const list = (await view("FarmViewFacet", "farmList")) ?? [];
          const rows = [];
          for (const f of list) {
            for (const a of await view("FarmViewFacet", "farmStakersOf", [f.id])) {
              if (isMe(a)) continue;
              const s = await view("FarmViewFacet", "farmStakeOf", [f.id, a]);
              rows.push(h("div.row.between.fx-branch", h("span", `${who(a)} in ${farmLabel(f)}: ${sig(num(s.staked))} LP at ${x(s.boostBps)}`, s.liveBoostBps < s.boostBps ? h("b.gold", " (stale)") : null), doBtn("⬇️ Check boost", `farmRefreshBoost(${who(a)}): lowers it if their locks no longer back it`, () => sendAs("FarmFacet", "farmRefreshBoost", [f.id, a], { label: "Refresh a neighbor's boost" }), { xp: 10, kind: "ghost" })));
            }
          }
          return rows.length ? h("div.stack", rows) : empty("No other farmers yet.");
        }),
        actions(
          doBtn(`${castName(5)} plants his LP`, `${CAST[5].name()} stakes the LP in his own ledger in the chosen field`, async () => {
            const from = C.accounts[5];
            const lp = await myLp(from);
            return sendAs("FarmFacet", "farmStake", [farmId(), lp], { from, label: `${CAST[5].name()} plants LP` });
          }, { xp: 10, kind: "ghost", check: async () => {
            const min = (await view("FarmViewFacet", "farmConfig")).minStake;
            return (await myLp(C.accounts[5])) >= min ? null : `${CAST[5].name()} has under ${sig(num(min))} LP: have him add liquidity on the DEX first.`;
          } }),
          doBtn("⚙️ Update all", "farmUpdateAll: brings every field's accounting up to now", () => sendAs("FarmFacet", "farmUpdateAll", [], { label: "Update all fields" }), { xp: 10, kind: "ghost" }),
          doBtn("⚙️ Catch up", "farmCatchUp(field, 256): walks a long-idle field's backlog in steps", () => sendAs("FarmFacet", "farmCatchUp", [farmId(), 256n], { label: "Field catch-up" }), { xp: 10, kind: "ghost" }),
        ),
      ),
      card(
        "🔍",
        "Field records",
        live(async () => {
          const [n, cfg, pid, t] = await Promise.all([view("FarmViewFacet", "farmCount"), view("FarmViewFacet", "farmConfig"), poolId(), now()]);
          const lpId = makeId(KIND.LP, pid || 1n);
          const ids = await view("FarmViewFacet", "farmIdsOfLp", [lpId]);
          const rows = [];
          for (let i = 0n; i < n; i++) {
            const f = await view("FarmViewFacet", "farmAt", [i]);
            const [info, share, mine] = await Promise.all([view("FarmViewFacet", "farmInfo", [f.id]), view("FarmViewFacet", "farmShareAt", [f.id, BigInt(t)]), view("FarmViewFacet", "farmPending", [f.id, me()])]);
            rows.push([`${farmLabel(info)} share now`, `${pct(share.shareBps)} (${share.fromGauge ? "gauge" : "allocation"}), ${info.allocPoints} points · yours ${fmtSend(mine, 3)}`, "farmShareAt / farmInfo / farmPending"]);
          }
          return kv([
            ["Fields on the SEND/ETH LP", `${ids.length} of ${n} (max ${cfg.maxFarms})`, "farmIdsOfLp"],
            ["Period length", dur(cfg.rewardsDuration), "rewardsDuration"],
            ["Funded / reclaimed", `${fmtSend(cfg.totalFunded, 0)} / ${fmtSend(cfg.totalReclaimed, 0)}`, ""],
            ...rows,
          ]);
        }),
      ),
    ),
    ownerTools("Farm settings", ...farmOwner()),
  );
}

function farmOwner() {
  const alloc = integer("Allocation points", "100", "Share of the stream when no gauge vote applies");
  const fid = integer("Field id", "1", "Which field");
  const fund = fromChain(amt("Reward (SEND)", "5000000", "SEND for one reward period"), async () => {
    const c = await view("FarmViewFacet", "farmConfig");
    return { tip: `At least ${sendWords(c.minNotifyAmount)}; the rate (reward ÷ period) is capped at ${sendWords(c.maxRewardRate)} per second, so 7 days take at most ${sendWords(c.maxRewardRate * 604800n)}` };
  });
  const days = integer("Period (days)", "7", "1-90 days; the reward must use the set period length");
  return [
    fields(alloc, fid),
    actions(
      doBtn("🌽 Add a field", "farmAdd: registers the SEND/ETH LP as a new field (and gauge)", async () => sendAs("FarmAdminFacet", "farmAdd", [makeId(KIND.LP, (await poolId()) || 1n), alloc.read()], { label: "Add a field" }), { xp: 20, check: async () => ((await poolId()) ? null : "Open the SEND/ETH pool on the DEX first.") }),
      doBtn("Set allocation", "farmSetAllocation", () => sendAs("FarmAdminFacet", "farmSetAllocation", [fid.read(), alloc.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Close field", "farmSetActive(false): no new stakes or votes", () => sendAs("FarmAdminFacet", "farmSetActive", [fid.read(), false]), { xp: 10, kind: "ghost" }),
      doBtn("Open field", "farmSetActive(true)", () => sendAs("FarmAdminFacet", "farmSetActive", [fid.read(), true]), { xp: 10, kind: "ghost" }),
    ),
    fields(fund, days),
    actions(
      doBtn("💰 Fund a period", "farmNotifyReward: moves SEND into the reserve and starts a period (24 h cooldown)", () => sendAs("FarmAdminFacet", "farmNotifyReward", [fund.read(), days.read() * BigInt(DAY)], { label: "Fund the farms" }), { xp: 20, sound: "coin" }),
      doBtn("Set period length", "farmSetRewardsDuration: between periods only", () => sendAs("FarmAdminFacet", "farmSetRewardsDuration", [days.read() * BigInt(DAY)]), { xp: 10, kind: "ghost" }),
      doBtn("🧹 Reclaim", "farmReclaim: sends the treasury the SEND nobody is owed and the running period will not stream", () => sendAs("FarmAdminFacet", "farmReclaim", []), { xp: 10, kind: "ghost" }),
    ),
  ];
}

// --- gauges -------------------------------------------------------------------------------------------------
const commits = () => ((P.farms ??= {}).commits ??= {});
const commitKey = (addr, epoch) => `${addr.toLowerCase()}:${epoch}`;

export function gaugePanel(root) {
  const res = resultBox();
  const weightBox = h("div.stack");
  let weightFields = [];
  const posSel = h("select", { "aria-label": "Position", "data-tip": "Which of your running positions proves your lock" });
  const posField = h("label.field", "Vote with position", posSel);

  let lastIds = null;
  const drawForm = async () => {
    const [gs, ps] = await Promise.all([view("GaugeViewFacet", "gaugeList"), positionsOf()]);
    const act_ = [...gs].filter((g) => g.active);
    const live_ = running(ps);
    const keep = posSel.value;
    clear(posSel, live_.length ? live_.map((p) => h("option", { value: String(p.id), selected: String(p.id) === keep }, `#${p.id}: ${sig(num(p.votingPower))} veSEND`)) : h("option", { value: "0" }, "No running position"));
    const ids = act_.map((g) => String(g.id)).join(",");
    if (ids === lastIds) return; // keep what the player typed
    lastIds = ids;
    weightFields = act_.map((g) => ({ id: g.id, f: integer(`Field #${g.id} (%)`, String(Math.floor(100 / Math.max(1, act_.length))), "Share of your vote, in percent: 1-50 per gauge, 100 in total") }));
    if (weightFields.length && 100 % weightFields.length) weightFields[0].f.input.value = String(100 - Math.floor(100 / weightFields.length) * (weightFields.length - 1));
    clear(weightBox, weightFields.length ? h("div.grid.cols-3", { style: { gap: "0.6rem" } }, weightFields.map((w) => w.f.el)) : empty("No gauges: the owner adds fields on the farm screen."));
  };
  drawForm();
  const ballot = () => {
    const gauges = [], weights = [];
    for (const w of weightFields) {
      const v = w.f.read();
      if (v > 0n) {
        gauges.push(w.id);
        weights.push(v * 100n);
      }
    }
    return { gauges, weights, pos: BigInt(posSel.value || "0") };
  };
  const ballotCheck = async () => {
    const b = ballot();
    if (!b.pos) return "You need a running staking position to vote: lock SEND on the staking screen.";
    const sum = b.weights.reduce((a, v) => a + v, 0n);
    if (sum !== 10000n) return `Your percentages add up to ${Number(sum) / 100}%, not 100%.`;
    if (b.weights.some((w) => w > 5000n)) return "At most 50% on any one gauge.";
    return null;
  };

  const epochCard = live(async () => {
    const [e, t, power] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), now(), view("GaugeViewFacet", "gaugeVotingPowerOf", [me()])]);
    const [mine, commit, last] = await Promise.all([view("GaugeViewFacet", "gaugeVoteOf", [me(), e.epoch]), view("GaugeViewFacet", "gaugeCommitOf", [me(), e.epoch]), e.epoch > 0n ? view("GaugeViewFacet", "gaugeEpoch", [e.epoch - 1n]) : null]);
    const phase = t < Number(e.commitClosesAt) ? "📝 Voting and commits open" : t < Number(e.revealOpensAt) ? "⏸ Commits closed" : t <= Number(e.revealClosesAt) ? "🔓 Reveals open" : "⌛ Epoch ending";
    const span_ = Number(e.revealClosesAt) - Number(e.start);
    return h(
      "div.stack",
      h("div.row", chip(`Epoch ${e.epoch}`, "ice", `Started ${when(e.start, t, { past: true })}`), chip(phase, "gold", "Open votes and commits close 5 min before reveals open; reveals run in the epoch's last 24 h"), e.quorumMet ? chip("✅ Quorum met", "green", "At least 3 voters and 5% of all veSEND") : chip("⏳ No quorum yet", "", "Needs 3 voters and 5% of all veSEND at the snapshot")),
      bar(Math.min(100, ((t - Number(e.start)) / span_) * 100), "ice", "How far into the epoch we are"),
      tiles([
        { k: "Votes close", v: when(e.commitClosesAt, t, { ready: "closed" }), small: true },
        { k: "Reveals", v: t < Number(e.revealOpensAt) ? `open ${when(e.revealOpensAt, t)}` : `close ${when(e.revealClosesAt, t, { ready: "closed" })}`, small: true },
        { k: "Voters", v: String(e.distinctVoters), tip: `Total weight ${sig(num(e.totalWeight))} of a ${sig(num(e.snapshotPower))} veSEND snapshot` },
        { k: "Your power", v: sig(num(power)), tip: "min(veSEND at the epoch start − 1 s, live veSEND)" },
      ]),
      mine.voted
        ? msg("win", mine.revealed ? "You revealed your vote" : "You voted openly", `${sig(num(mine.power))} veSEND: ${[...mine.gauges].map((g, i) => `Field #${g} ${sig(num(mine.powers[i]))}`).join(", ")}.${mine.revealed ? " Revealed votes earn bribes." : " Open votes steer emission but earn no bribes."}`)
        : commit.commitment !== "0x" + "0".repeat(64)
          ? msg("warn", "Your secret vote is committed", `Position #${commit.positionId}. Reveal it in the reveal window, or nobody counts it.`)
          : null,
      power === 0n && (await view("StakingViewFacet", "stakeVotingPower", [me()])) > 0n ? msg("warn", "Your locks count from next epoch", "Gauge power is the smaller of your veSEND one second before this epoch began and now. Locks opened during an epoch vote from the next one.") : null,
      last ? note(`Last epoch: ${last.distinctVoters} voters, ${last.quorumMet ? "quorum met, so this epoch's farm split follows it" : "no quorum, so the farms use the owner's allocation"}.`) : null,
    );
  });

  const gaugesCard = live(async () => {
    const [list, e] = await Promise.all([view("GaugeViewFacet", "gaugeList"), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
    if (!list.length) return empty("No gauges yet.");
    const rows = [];
    for (const g of list) {
      const [mineW, revealed, lastRel] = await Promise.all([view("GaugeViewFacet", "gaugeVotesOf", [me(), e, g.id]), view("GaugeViewFacet", "gaugeRevealedWeightAt", [g.id, e]), e > 0n ? view("GaugeViewFacet", "gaugeRelativeWeightAt", [g.id, e - 1n]) : 0n]);
      rows.push(
        h(
          "div.fx-item",
          h("div.row.between", h("h4", `⛳ Field #${g.id}`), chip(`${pct(g.relativeWeightBps)} this epoch`, "green", "Relative weight, capped at 50%")),
          bar(Number(g.relativeWeightBps) / 100, "", "Share of this epoch's votes"),
          kv([
            ["Votes", `${sig(num(g.weight))} veSEND (${sig(num(revealed))} revealed)`, "gaugeWeightAt / gaugeRevealedWeightAt"],
            ["Yours", sig(num(mineW)), "gaugeVotesOf"],
            ["Last epoch", pct(lastRel || g.lastEpochRelativeBps), "gaugeRelativeWeightAt(epoch − 1): what the farms use now"],
          ]),
        ),
      );
    }
    return h("div.fx-list", rows);
  });

  const voteBtn = doBtn("🗳️ Vote openly", "gaugeVote: your veSEND, split over the fields. Counts at once; earns no bribes.", async () => {
    const b = ballot();
    const r = await sendAs("GaugeFacet", "gaugeVote", [b.pos, b.gauges, b.weights], { label: "Gauge vote" });
    const e = eventOf(r, "GaugeVoted");
    res.show("win", "Voted", `${sig(num(e.power))} veSEND counted for epoch ${e.epoch}.`);
    return r;
  }, { xp: 40, quest: "vote", sound: "powerup", check: ballotCheck });
  const commitBtn = doBtn("🤫 Commit secretly", "gaugeCommit: posts only a hash of your vote. Reveal it in the last 24 h to count and to earn bribes. The salt is kept in your save.", async () => {
    const b = ballot();
    const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
    const salt = hexlify(randomBytes(32));
    const commitment = await view("GaugeViewFacet", "gaugeComputeCommitment", [me(), b.pos, b.gauges, b.weights, salt, epoch]);
    const r = await sendAs("GaugeFacet", "gaugeCommit", [b.pos, commitment], { label: "Gauge commit" });
    commits()[commitKey(me(), epoch)] = { pos: String(b.pos), gauges: b.gauges.map(String), weights: b.weights.map(String), salt };
    save();
    res.show("win", "Committed", `Your vote is sealed for epoch ${epoch}. Come back when reveals open.`);
    return r;
  }, { xp: 30, sound: "shield", check: ballotCheck });
  const revealBtn = doBtn("🔓 Reveal", "gaugeReveal: opens your committed vote so it counts (and earns bribes)", async () => {
    const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
    const c = commits()[commitKey(me(), epoch)] ?? commits()[commitKey(me(), epoch - 1n)];
    const r = await sendAs("GaugeFacet", "gaugeReveal", [BigInt(c.pos), c.gauges.map(BigInt), c.weights.map(BigInt), c.salt], { label: "Gauge reveal" });
    const e = eventOf(r, "GaugeVoteRevealed");
    res.show("win", "Revealed", `${sig(num(e.power))} veSEND counted for epoch ${e.epoch}. You can claim bribes on those fields after the epoch.`);
    return r;
  }, { xp: 40, quest: "vote", sound: "powerup", check: async () => {
    const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
    return commits()[commitKey(me(), epoch)] || commits()[commitKey(me(), epoch - 1n)] ? null : "No secret vote of yours is saved for this epoch. Commit one first.";
  } });
  const cancelBtn = doBtn("✖ Cancel commit", "gaugeCancelCommit: withdraws your sealed vote, until 10 min before reveals open", async () => sendAs("GaugeFacet", "gaugeCancelCommit", [await view("GaugeViewFacet", "gaugeCurrentEpoch")], { label: "Cancel a gauge commit" }), { xp: 10, kind: "ghost" });

  const castVote = (i, split) =>
    doBtn(`${castName(i)} votes`, `${CAST[i].name()} votes openly with their first running position`, async () => {
      const from = C.accounts[i];
      const ps = running(await positionsOf(from));
      const gs = [...(await view("GaugeViewFacet", "gaugeList"))].filter((g) => g.active).slice(0, 2);
      return sendAs("GaugeFacet", "gaugeVote", [ps[0].id, gs.map((g) => g.id), split], { from, label: `${CAST[i].name()} votes on the gauges` });
    }, { xp: 10, kind: "ghost", check: async () => {
      if (!running(await positionsOf(C.accounts[i])).length) return `${CAST[i].name()} has no running lock: use "The cast locks up too" on the staking screen.`;
      if ([...(await view("GaugeViewFacet", "gaugeList"))].filter((g) => g.active).length < 2) return "Votes need at least two open fields.";
    } });

  root.append(
    h(
      "div.grid.cols-2",
      card("⛳", "This week's gauge vote", note("GaugeController, ported. Each 7-day epoch, veSEND holders split their power over the fields (at most 50% each). Next epoch's farm emission follows this epoch's final result, if at least 3 voters with 5% of all veSEND took part."), epochCard, actions(timeBtn(HOUR), timeBtn(DAY), timeBtn(6 * DAY))),
      card("📊", "The fields' weights", gaugesCard),
    ),
    h(
      "div.grid.cols-2",
      card("🗳️", "Cast your vote", note("Vote openly (counts at once), or commit a sealed vote and reveal it in the last 24 hours. Only revealed votes earn bribes."), fields(posField), weightBox, actions(voteBtn, commitBtn, revealBtn, cancelBtn), res.el),
      card("🎭", "The cast votes", note("Each votes 50/50 between the first two fields from their own lock."), h("div.row", castVote(4, [5000n, 5000n]), castVote(6, [5000n, 5000n]), castVote(7, [5000n, 5000n]), castVote(1, [5000n, 5000n])), gaugeDetails()),
    ),
  );
  G_onRefresh(drawForm);
}
/** Redraws the ballot's selects after each action (they hold no typed state worth keeping). */
function G_onRefresh(fn) {
  import("../../game.js").then(({ G }) => G.refreshers.add(async () => { try { await fn(); } catch {} }));
}

function gaugeDetails() {
  return h(
    "details",
    h("summary", { "data-tip": "Epoch math, config and a position's vote history" }, "🔬 Gauge internals"),
    live(async () => {
      const [cfg, n, e, ps] = await Promise.all([view("GaugeViewFacet", "gaugeConfig"), view("GaugeViewFacet", "gaugeCount"), view("GaugeViewFacet", "gaugeCurrentEpoch"), positionsOf()]);
      const [start, rw, q, first0] = await Promise.all([view("GaugeViewFacet", "gaugeEpochStart", [e]), view("GaugeViewFacet", "gaugeRevealWindow"), view("GaugeViewFacet", "gaugeQuorumMet", [e]), n ? view("GaugeViewFacet", "gaugeAt", [0n]) : null]);
      const first = first0 ? await view("GaugeViewFacet", "gaugeInfo", [first0.id]) : null;
      const rows = [
        ["Epoch length", dur(cfg.epochDuration), "Counted from genesis, the install time floored to a week"],
        ["Reveal window", `${dur(cfg.revealWindow)} (+${dur(cfg.revealGrace)} grace)`, "gaugeRevealWindow: " + (rw.open ? "open now" : "closed now")],
        ["Epoch start", new Date(Number(start) * 1000).toUTCString().slice(5, 22), "gaugeEpochStart"],
        ["Quorum", `${cfg.minVoters} voters and ${pct(cfg.minTotalVoteWeightBps)} of veSEND: ${q ? "met" : "not met"}`, "gaugeQuorumMet"],
        ["Gauges", `${n}${first ? ` (first: field #${first.id}, weight now ${sig(num(await view("GaugeViewFacet", "gaugeWeightAt", [first.id, e])))}, last epoch ${pct(first.lastEpochRelativeBps)})` : ""}`, "gaugeCount / gaugeAt / gaugeInfo / gaugeWeightAt"],
      ];
      for (const p of ps.slice(0, 3)) {
        const [voted, hist] = await Promise.all([view("GaugeViewFacet", "gaugePositionVoted", [p.id, e]), view("GaugeViewFacet", "gaugePositionVotes", [p.id])]);
        rows.push([`Position #${p.id}`, `${voted ? "voted this epoch" : "not voted this epoch"}; last vote in epoch ${hist.lastVotedEpoch} on ${hist.votes.length} fields`, "gaugePositionVoted / gaugePositionVotes"]);
      }
      return kv(rows);
    }),
  );
}

/**
 * bribeDeposit, whichever signature the built facet has: the coming review
 * adds a trailing maxFeeBps (the fee the depositor accepts). It is filled
 * with the fee the chain reports now, so a fee raised under a pending
 * deposit makes it revert instead of charging more.
 */
async function bribeDeposit(gauge, epoch, token, amount, extra = {}) {
  const args = [gauge, epoch, token, amount];
  const fn = C.ifaces.BribeFacet.getFunction("bribeDeposit");
  if (fn.inputs.length === 5) args.push((await view("BribeViewFacet", "bribeConfig")).feeBps);
  return sendAs("BribeFacet", "bribeDeposit", args, extra);
}

// --- bribes ---------------------------------------------------------------------------------------------------
export function bribePanel(root) {
  const res = resultBox();
  const gF = chainSelect("Field (gauge)", "Which field's voters you pay", async () => [...(await view("GaugeViewFacet", "gaugeList"))].map((g) => ({ value: g.id, label: `Field #${g.id}${g.active ? "" : " (closed)"}` })), { fallback: 1n, emptyText: "No fields yet" });
  const whenF = choice("For epoch", [{ value: "cur", label: "This epoch" }, { value: "next", label: "Next epoch" }], "A bribe pays the voters of one epoch: this one (until its votes close) or the next");
  const tokF = choice("Pay in", [{ value: SEND, label: "SEND" }, { value: ETH, label: "ETH" }], "SEND or ETH");
  const aF = fromChain(amt("Amount", "100000", "Bribe size; a fee goes to the treasury at deposit"), async () => {
    const c = await view("BribeViewFacet", "bribeConfig");
    return { tip: `Bribe size: at least ${sendWords(c.sendMinimum)} or ${fmtEth(c.ethMinimum, 4)}; a ${pct(c.feeBps)} fee goes to the treasury at deposit` };
  });
  const epochOf = async () => {
    const e = await view("GaugeViewFacet", "gaugeCurrentEpoch");
    return whenF.read() === "next" ? e + 1n : e;
  };

  const pots = live(async () => {
    const [e, n, t, cfg] = await Promise.all([view("GaugeViewFacet", "gaugeCurrentEpoch"), view("BribeViewFacet", "bribeCount"), now(), view("BribeViewFacet", "bribeConfig")]);
    if (!n) return empty("No bribes posted yet.");
    const out = [];
    for (let i = n - 1n; i >= 0n && out.length < 8; i--) {
      const p = await view("BribeViewFacet", "bribeAt", [i]);
      const ep = p.epoch;
      out.push(
        h(
          "div.fx-item",
          h("div.row.between", h("h4", `💰 Field #${p.gauge}, epoch ${ep}${ep === e ? " (now)" : ep > e ? " (next)" : ""}`), p.quorumMet ? chip("quorum met", "green", `At least ${sig(num(cfg.claimQuorum))} revealed veSEND on this field`) : chip("under quorum", "gold", "Under the claim quorum: depositors may take it back once refunds open")),
          kv([
            ...[...p.tokens].map((tk, k) => [`${tk === ETH ? "ETH" : "SEND"} pot`, `${fmtCur(p.amounts[k], tk, 4)} (${fmtCur(p.claimed[k], tk, 4)} claimed)`, "What voters share, after the fee"]),
            ["Revealed votes", sig(num(p.revealedVotes)), "Voters are paid pro rata to revealed veSEND"],
            ["Claims open", when(p.claimOpensAt, t), ""],
            ["Refunds open", p.quorumMet ? "no refund: quorum met" : when(p.refundOpensAt, t), "14 days after the epoch's reveals close, for pots under quorum"],
          ]),
        ),
      );
    }
    return h("div.fx-list", out);
  });

  const claims = live(async () => {
    const list = await view("BribeViewFacet", "bribeClaimablesOf", [me()]);
    if (!list.length) return empty("Nothing to claim. Reveal gauge votes on fields that carry bribes, then claim after the epoch.");
    return h(
      "div.stack",
      [...list].map((c) =>
        h(
          "div.row.between.fx-branch",
          h("span", `Field #${c.gauge}, epoch ${c.epoch}: `, [...c.tokens].map((tk, i) => fmtCur(c.amounts[i], tk, 5)).join(" + ")),
          doBtn("🧺 Claim", "bribeClaim: your share of every bribe on that field for that epoch", async () => {
            const r = await sendAs("BribeFacet", "bribeClaim", [c.epoch, c.gauge], { label: "Claim a bribe" });
            const got = (r.logs ?? []).filter((l) => l.name === "BribeClaimed").map((l) => fmtCur(l.args.amount, l.args.token, 5));
            res.show("win", "Bribe claimed", got.join(" + ") || "Paid.");
            return r;
          }, { xp: 30, sound: "cashout", quest: "claim", win: true }),
        ),
      ),
    );
  });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🤑",
        "Post a bribe",
        note("VoteIncentives, ported. Pay SEND or ETH to whoever votes for a field in a given epoch: it is split by revealed veSEND on that field. If it gets fewer than the quorum of revealed votes, you can take it back later."),
        live(async () => {
          const c = await view("BribeViewFacet", "bribeConfig");
          return kv([
            ["Fee", `${pct(c.feeBps)} to the treasury, not refunded`, "bribeSetFee"],
            ["Minimum", `${fmtEth(c.ethMinimum, 4)} or ${fmtSend(c.sendMinimum, 4)}`, "bribeMinimumOf"],
            ["Claim quorum", `${sig(num(c.claimQuorum))} revealed veSEND`, ""],
          ]);
        }),
        fields(gF, whenF, tokF, aF),
        live(async () => {
          const ep = await epochOf();
          return note(`Deposits for epoch ${ep} are ${(await view("BribeViewFacet", "bribeDepositOpen", [ep])) ? "open" : "closed"} (bribeDepositOpen).`);
        }),
        actions(
          doBtn("🤑 Post the bribe", "bribeDeposit: moves SEND or ETH into that field's pot for that epoch (ETH is topped up from your wallet)", async () => {
            const tok = tokF.read(), a = aF.read();
            const r = await bribeDeposit(gF.read(), await epochOf(), tok, a, { value: tok === ETH ? await ethShortfall(a) : 0n, label: "Post a bribe" });
            const e = eventOf(r, "BribeDeposited");
            res.show("win", "Bribe posted", `${fmtCur(e.amount, tok, 4)} on field #${e.gauge} for epoch ${e.epoch} (fee ${fmtCur(e.fee, tok, 4)}).`);
            return r;
          }, { xp: 25, sound: "coin" }),
          doBtn(`${castName(2)} bribes`, `${CAST[2].name()} pays 100,000 SEND to the second field's voters this epoch, from his own account`, async () => {
            const from = C.accounts[2];
            const field = BigInt(seedOf("farm").fields?.[1] ?? 2n);
            await ensureSend(100_000n * E18, from);
            return bribeDeposit(field, await view("GaugeViewFacet", "gaugeCurrentEpoch"), SEND, 100_000n * E18, { from, label: `${CAST[2].name()} posts a bribe` });
          }, { xp: 10, kind: "ghost", sound: "coin" }),
        ),
        res.el,
        sub("Your bribes"),
        live(async () => {
          const [n, t] = await Promise.all([view("BribeViewFacet", "bribeCount"), now()]);
          const rows = [];
          for (let i = 0n; i < n; i++) {
            const p = await view("BribeViewFacet", "bribeAt", [i]);
            for (const tk of p.tokens) {
              const dep = await view("BribeViewFacet", "bribeDepositOf", [p.epoch, p.gauge, tk, me()]);
              if (!dep) continue;
              const back = await view("BribeViewFacet", "bribeRefundable", [p.epoch, p.gauge, tk, me()]);
              const why = p.quorumMet ? "your own revealed votes' share: a depositor cannot claim their own bribe" : "the whole deposit: the pot missed the claim quorum";
              const status = back
                ? h("b.gold", `${fmtCur(back, tk, tk === ETH ? 5 : 2)} can come back to you now (${why})`)
                : p.quorumMet
                  ? h("b.good", "the revealed voters' to claim; if you revealed votes on it too, your own share comes back after the epoch")
                  : h("b.gold", `under quorum so far: refundable ${when(p.refundOpensAt, t)}`);
              rows.push(
                h(
                  "div.row.between.fx-branch",
                  h("span", `${fmtCur(dep, tk, tk === ETH ? 5 : 2)} on field #${p.gauge}, epoch ${p.epoch}: `, status),
                  back ? doBtn("↩️ Refund", "bribeRefund: returns what bribeRefundable shows: the whole deposit of a pot under quorum, or your own revealed votes' share of one you also voted on", () => sendAs("BribeFacet", "bribeRefund", [p.epoch, p.gauge, tk], { label: "Refund a bribe" }), { xp: 10, kind: "ghost", sound: "cashout" }) : null,
                ),
              );
            }
          }
          return rows.length ? h("div.stack", rows) : empty("You have not posted any bribes.");
        }),
      ),
      card("🧺", "Your bribes to claim", claims, actions(doBtn("🧺 Claim many", "bribeClaimBatch: every epoch from 0 to the current one on that field", async () => sendAs("BribeFacet", "bribeClaimBatch", [0n, await view("GaugeViewFacet", "gaugeCurrentEpoch"), gF.read()], { label: "Claim bribes in a batch" }), { xp: 20, kind: "ghost", sound: "cashout", quest: "claim" }), timeBtn(7 * DAY))),
    ),
    card("📜", "Bribe pots", pots),
    h(
      "details.card.flat",
      h("summary", { "data-tip": "Every pot ever posted, held balances, fees and your deposits" }, "🔬 Bribe books"),
      live(async () => {
        const [n, hs, he, fs, fe, wS, wE, e] = await Promise.all([view("BribeViewFacet", "bribeCount"), view("BribeViewFacet", "bribeHeld", [SEND]), view("BribeViewFacet", "bribeHeld", [ETH]), view("BribeViewFacet", "bribeFeesPaid", [SEND]), view("BribeViewFacet", "bribeFeesPaid", [ETH]), view("BribeViewFacet", "bribeIsWhitelisted", [SEND]), view("BribeViewFacet", "bribeIsWhitelisted", [ETH]), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
        const rows = [];
        for (let i = 0n; i < n && i < 12n; i++) {
          const p = await view("BribeViewFacet", "bribeAt", [i]);
          const [dep, dust, cl] = await Promise.all([view("BribeViewFacet", "bribeDepositOf", [p.epoch, p.gauge, SEND, me()]), view("BribeViewFacet", "bribeDustOf", [p.epoch, p.gauge, SEND]), view("BribeViewFacet", "bribeClaimable", [me(), p.epoch, p.gauge])]);
          rows.push([`Pot ${i}: field #${p.gauge}, epoch ${p.epoch}`, `you posted ${fmtSend(dep, 0)}; dust ${fmtSend(dust, 4)}; yours to claim ${[...cl.amounts].map((a, k) => fmtCur(a, cl.tokens[k], 4)).join(" + ") || "0"}`, "bribeAt / bribeDepositOf / bribeDustOf / bribeClaimable"]);
        }
        const first = BigInt(seedOf("farm").fields?.[0] ?? 1n);
        const potNow = await view("BribeViewFacet", "bribePot", [e, first]);
        return kv([
          [`Field #${first} this epoch`, `${[...potNow.tokens].map((tk, k) => fmtCur(potNow.amounts[k], tk, 4)).join(" + ") || "no bribe"}; deposits ${potNow.depositOpen ? "open" : "closed"}`, "bribePot(epoch, gauge)"],
          ["Held", `${fmtSend(hs, 2)} + ${fmtEth(he, 5)}`, "bribeHeld"],
          ["Fees paid", `${fmtSend(fs, 2)} + ${fmtEth(fe, 5)}`, "bribeFeesPaid"],
          ["Whitelisted", `SEND ${wS ? "yes" : "no"}, ETH ${wE ? "yes" : "no"}`, "bribeIsWhitelisted"],
          ["Current epoch", String(e), ""],
          ...rows,
        ]);
      }),
    ),
    ownerTools("Bribe settings", ...bribeOwner()),
  );
}

function bribeOwner() {
  const fee = integer("Fee (bps, 1-500)", "300", "Taken at deposit, to the treasury");
  const tok = choice("Token", [{ value: SEND, label: "SEND" }, { value: ETH, label: "ETH" }], "Which currency");
  const min = fromChain(amt("Minimum bribe", "10000", "Per-token minimum"), async () => ({ value: (await view("BribeViewFacet", "bribeConfig")).sendMinimum, tip: "Per-token minimum bribe: SEND at most 10,000,000 (1e25 wei), ETH at most 1" }));
  return [
    fields(fee, tok, min),
    live(async () => note(`Current minimum for ${tokF_(tok)}: ${fmtCur(await view("BribeViewFacet", "bribeMinimumOf", [tok.read()]), tok.read(), 4)}.`)),
    actions(
      doBtn("Set fee", "bribeSetFee", () => sendAs("BribeAdminFacet", "bribeSetFee", [fee.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Set minimum", "bribeSetMinAmount", () => sendAs("BribeAdminFacet", "bribeSetMinAmount", [tok.read(), min.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Allow token", "bribeSetWhitelist(true): only SEND and ETH are accepted", () => sendAs("BribeAdminFacet", "bribeSetWhitelist", [tok.read(), true]), { xp: 10, kind: "ghost" }),
      doBtn("Block token", "bribeSetWhitelist(false)", () => sendAs("BribeAdminFacet", "bribeSetWhitelist", [tok.read(), false]), { xp: 10, kind: "ghost" }),
    ),
  ];
}
const tokF_ = (f) => (f.read() === ETH ? "ETH" : "SEND");
