// Where the fees flow: referrals between the cast, the stakers' revenue
// epochs, and protocol-owned liquidity.
import {
  C, CAST, DAY, E18, ETH, SEND, ZERO,
  actions, amt, bar, bpsOf, card, castName, castOf, castPick, chip, doBtn, empty, ethShortfall, eventOf, fields, fmtEth,
  fmtSend, h, hasModule, integer, isMe, kv, live, me, moneyStrip, msg, note, now, num, others, ownerTools, pct, resultBox,
  sendAs, sig, sub, tiles, timeBtn, tryView, view, when, who, ensureEth, redrawOnChange, dur, NET, ethAmount, ethText,
} from "./common.js";
import { castSwap, poolId, TWAP_STATUS } from "./dex.js";

/** The referrer minimum as words, read from referralConfig. */
const refMin = async () => `${sig(num((await view("ReferralFacet", "referralConfig")).minReferralStakePower))} veSEND`;

const POWER_NOTE = () =>
  hasModule("staking") ? null : msg("warn", "veSEND comes from the staking module", "That module is still being ported. Until it is cut in, everyone has 0 voting power, so the parts that need veSEND will be refused by the contract.");

// --- referral -------------------------------------------------------------------------------------------
export function referralPanel(root) {
  const res = resultBox();
  const pick = castPick("Your referrer", { skip: [P_()], def: otherIdx(1), tip: "Who gets a share of the fee router's fee on your swaps" });

  const mine = live(async () => {
    const [i, cfg, t, prev] = await Promise.all([view("ReferralFacet", "referralInfo", [me()]), view("ReferralFacet", "referralConfig"), now(), view("ReferralFacet", "referralPreviewShare", [me(), E18])]);
    const hasRef = i.referrer !== ZERO;
    const powerPct = cfg.minReferralStakePower ? Math.min(100, (num(i.votingPower) / num(cfg.minReferralStakePower)) * 100) : 0;
    return h(
      "div.stack",
      tiles([
        { k: "Your referrer", v: hasRef ? who(i.referrer) : "nobody yet", small: true, tip: "Set once; you can switch every 30 days" },
        { k: "Can switch", v: hasRef ? when(i.nextReferrerChangeAt, t) : "—", small: true, tip: "referrerCooldown: 30 days" },
        { k: "You referred", v: String(i.totalReferred), tip: "Characters who named you" },
        { k: "Earned", v: fmtEth(i.totalEarned, 5), tip: "Lifetime referral earnings" },
        { k: "Waiting to claim", v: fmtEth(i.pending, 5), tip: "Claimable from 7 days after your first referral" },
        { k: "Claim opens", v: i.registeredAt ? when(i.claimableAt, t) : "—", small: true, tip: "minReferralAge: 7 days after your first referral" },
      ]),
      h("div.dim", `Your veSEND: ${sig(num(i.votingPower))} of the ${sig(num(cfg.minReferralStakePower))} a referrer needs to be paid`),
      bar(powerPct, i.qualified ? "" : "gold", "Your voting power against the referrer minimum"),
      h(
        "div.row",
        i.qualified ? chip("✅ You qualify as a referrer", "green", `At least ${sig(num(cfg.minReferralStakePower))} veSEND and not banned`) : chip(`⏳ Not paid yet: needs ${sig(num(cfg.minReferralStakePower))} veSEND`, "gold", "Below the minimum, your share stays in the router's pot for the stakers"),
        i.banned ? chip("⛔ Banned", "red", "Banned referrers get no share and cannot claim") : null,
        i.belowStakeMarkedAt ? chip(`Marked below stake ${when(i.belowStakeMarkedAt, t, { past: true })}`, "gold", "Anyone may stamp a referrer under the minimum; 90 days unclaimed after that, the owner may forfeit") : null,
        chip(`Share: ${pct(cfg.referralFeeBps)} of the router fee`, "ice", "referralFeeBps"),
      ),
      hasRef ? note(`If you paid a 1 ETH router fee now, ${who(i.referrer)} would get ${fmtEth(prev, 4)} (referralPreviewShare).`) : null,
    );
  });

  const web = live(async () => {
    const n = await view("ReferralFacet", "referralCount");
    const minWords = await refMin();
    const branches = [];
    for (let k = 0n; k < n; k++) {
      const r = await view("ReferralFacet", "referralAt", [k]);
      const kids = await view("ReferralFacet", "referralRefereesOf", [r.account]);
      branches.push(
        h(
          "div.fx-branch",
          chip(who(r.account), isMe(r.account) ? "green" : "", "A referrer"),
          h("span.arrow", "→"),
          kids.length ? kids.map((a) => chip(who(a), isMe(a) ? "green" : "ice", "Names this referrer")) : h("span.dim", "nobody right now"),
          h("span.dim", `earned ${fmtEth(r.totalEarned, 5)}${r.pending ? `, ${fmtEth(r.pending, 5)} waiting` : ""}`),
          r.qualified ? chip("paid", "green", "Qualifies for its share") : chip("unpaid", "gold", `Under ${minWords}: its share goes to the stakers`),
          r.forfeitureArmedAt
            ? doBtn("🛡️ Disarm", `referralDisarm: anyone may lift ${who(r.account)}'s armed forfeiture once their veSEND is back at the minimum`, () => sendAs("ReferralFacet", "referralDisarm", [r.account], { label: "Disarm a forfeiture" }), { xp: 10, kind: "ghost", check: async () => ((await view("ReferralFacet", "referralInfo", [r.account])).qualified || (await view("ReferralFacet", "referralInfo", [r.account])).votingPower >= (await view("ReferralFacet", "referralConfig")).minReferralStakePower ? null : `${who(r.account)} is still under ${minWords}, so the forfeiture stays armed.`) })
            : null,
        ),
      );
    }
    return branches.length ? h("div.fx-web", branches) : empty("Nobody has named a referrer yet.");
  });

  const recruits = live(async () => {
    const rows = [];
    const myRef = (await view("ReferralFacet", "referralInfo", [me()])).referrer;
    for (const i of others()) {
      const info = await view("ReferralFacet", "referralInfo", [C.accounts[i]]);
      const mineRef = isMe(info.referrer);
      if (C.accounts[i] === myRef) {
        rows.push(h("div.row.between.fx-branch", h("span", castName(i), " ", h("span.dim", "is your referrer, so cannot also be your referee (no cycles)"))));
        continue;
      }
      rows.push(
        h(
          "div.row.between.fx-branch",
          h("span", castName(i), " ", h("span.dim", info.referrer === ZERO ? "has no referrer" : `named ${who(info.referrer)}`)),
          info.referrer === ZERO
            ? doBtn(`${CAST[i].emoji} Sign up under you`, `${CAST[i].name()} names you as their referrer (referralSet, sent by ${CAST[i].name()})`, async () => {
                const r = await sendAs("ReferralFacet", "referralSet", [me()], { from: C.accounts[i], label: `${CAST[i].name()} names a referrer` });
                res.show("win", "New referee", `${castName(i)} now names you. Their router swaps pay you a share once you hold ${await refMin()}.`);
                return r;
              }, { xp: 20, kind: "ghost", sound: "powerup" })
            : mineRef
              ? doBtn(`${CAST[i].emoji} Swap ${ethText(0.1)} ETH via the router`, `${CAST[i].name()} buys SEND through the fee router; you earn a share of the fee if you qualify`, async () => {
                  const r = await castSwap(i, "buy", ethAmount(0.1), { router: true });
                  const e = eventOf(r, "ReferralFeeRecorded");
                  const f = eventOf(r, "FeeRouterEthFeeRecorded");
                  res.show(e && e.referrerShare > 0n ? "win" : "warn", "Fee recorded", e && e.referrerShare > 0n ? `Your share: ${fmtEth(e.referrerShare, 6)} of a ${fmtEth(e.totalFee, 6)} fee.` : `The fee was ${fmtEth(f?.fee ?? 0n, 6)}. You got no share: you are not a qualified referrer yet, so it stays with the stakers.`);
                  return r;
                }, { xp: 15, kind: "ghost", sound: "swap", check: async () => ((await poolId()) ? null : "Open the SEND/ETH pool on the DEX first.") })
              : null,
        ),
      );
    }
    return h("div.stack", rows);
  });

  root.append(
    h(
      "div.grid.cols-2",
      card(
        "🤝",
        "Your referrals",
        live(async () => note(`Name a referrer once, and they earn a share of the fee router's fee on your swaps, as long as they hold at least ${await refMin()}.`)),
        mine,
        POWER_NOTE(),
        fields(pick),
        actions(
          doBtn("🤝 Name my referrer", "Names them as your referrer (referralSet). No self-referral, no cycles, no banned referrers.", () => sendAs("ReferralFacet", "referralSet", [pick.read().addr], { label: "Name a referrer" }), { xp: 20, sound: "powerup" }),
          doBtn("🔀 Switch referrer", "Switches to them (referralUpdate), at most once every 30 days", () => sendAs("ReferralFacet", "referralUpdate", [pick.read().addr], { label: "Switch referrer" }), { xp: 15, kind: "ghost" }),
          doBtn("💰 Claim earnings", "Pays your referral earnings as ledger ETH (referralClaim), from 7 days after your first referral", async () => {
            const r = await sendAs("ReferralFacet", "referralClaim", [], { label: "Claim referral earnings" });
            res.show("win", "Claimed", `${fmtEth(eventOf(r, "ReferralClaimed").amount, 6)} paid to your ledger.`);
            return r;
          }, { xp: 30, kind: "gold", sound: "cashout", quest: "claim", win: true, check: async () => {
            const i = await view("ReferralFacet", "referralInfo", [me()]);
            if (!i.registeredAt) return "Nobody has named you as their referrer yet, so there is nothing to claim.";
            if (!i.pending) return `Nothing is waiting for you yet: your referees' router fees pay you only once you hold ${await refMin()}.`;
          } }),
          timeBtn(7 * DAY),
        ),
        res.el,
      ),
      card("🕸️", "The cast's referral web", note("Every referrer and who names them now, read from the chain."), web),
    ),
    h(
      "div.grid.cols-2",
      card("📣", "Recruit the cast", note("Ask the others to sign up under you. Once they do, have them swap through the fee router and watch where the fee goes."), recruits),
      card(
        "🔎",
        "Watchdog",
        live(async () => note(`Anyone may stamp a referrer who is under the ${await refMin()} minimum. A stamped referrer who stays under it for 7 days, with nothing claimed for 90, can lose their unclaimed earnings to the treasury. Anyone may disarm the forfeiture once they are back over it.`)),
        (() => {
          const p = redrawOnChange(castPick("Referrer", { def: 0, tip: "Which referrer to check" }));
          return h(
            "div.stack",
            fields(p),
            actions(
              doBtn("🔎 Stamp below stake", "referralMarkBelowStake: records that this referrer is under the minimum now", () => sendAs("ReferralFacet", "referralMarkBelowStake", [p.read().addr], { label: "Mark a referrer below stake" }), { xp: 10, kind: "ghost" }),
              doBtn("🛡️ Disarm", "referralDisarm: anyone may lift an armed forfeiture once the referrer's veSEND is back at the minimum", () => sendAs("ReferralFacet", "referralDisarm", [p.read().addr], { label: "Disarm a forfeiture" }), { xp: 10, kind: "ghost" }),
            ),
            live(async () => {
              const i = await view("ReferralFacet", "referralInfo", [p.read().addr]);
              const t = await now();
              return note(`${who(p.read().addr)}: ${i.belowStakeMarkedAt ? `stamped ${when(i.belowStakeMarkedAt, t, { past: true })}` : "not stamped"}; ${i.forfeitureArmedAt ? `forfeiture armed ${when(i.forfeitureArmedAt, t, { past: true })}` : "not armed"}; ${sig(num(i.votingPower))} veSEND.`);
            }),
            ownerTools(
              "Referral rules",
              actions(
                doBtn("⏳ Arm forfeiture", "referralArmForfeiture: starts the 7-day grace for a stamped referrer", () => sendAs("ReferralFacet", "referralArmForfeiture", [p.read().addr]), { xp: 10, kind: "ghost" }),
                doBtn("🔥 Forfeit earnings", "referralForfeit: sends a stale or banned referrer's unclaimed earnings to the treasury", () => sendAs("ReferralFacet", "referralForfeit", [p.read().addr]), { xp: 10, kind: "danger" }),
                doBtn("🧽 Clear stamp", "referralClearBelowStakeMark: once they are back over the minimum", () => sendAs("ReferralFacet", "referralClearBelowStakeMark", [p.read().addr]), { xp: 10, kind: "ghost" }),
                doBtn("⛔ Ban", "referralSetBanned(true): no new referees, no share, no claim", () => sendAs("ReferralFacet", "referralSetBanned", [p.read().addr, true]), { xp: 10, kind: "danger" }),
                doBtn("✅ Unban", "referralSetBanned(false)", () => sendAs("ReferralFacet", "referralSetBanned", [p.read().addr, false]), { xp: 10, kind: "ghost" }),
              ),
              (() => {
                const bps = integer("Referrer share (bps, 1-3,000)", "2000", "Share of each router fee paid to the referrer");
                return h("div.stack", fields(bps), actions(doBtn("Set share", "referralSetFeeBps", () => sendAs("ReferralFacet", "referralSetFeeBps", [bps.read()]), { xp: 10, kind: "ghost" })));
              })(),
            ),
          );
        })(),
        live(async () => {
          const c = await view("ReferralFacet", "referralConfig");
          return kv([
            ["Pending for all referrers", fmtEth(c.totalPendingETH, 5), ""],
            ["Paid out", fmtEth(c.totalReferralsPaid, 5), ""],
            ["Forfeited", fmtEth(c.totalForfeited, 5), "To the treasury"],
            ["Unclaimed forfeit after", `${Number(c.forfeiturePeriod) / DAY} days`, ""],
          ]);
        }),
      ),
    ),
  );
}
const P_ = () => C.accounts.indexOf(me());
const otherIdx = (pref) => (pref !== P_() ? pref : others()[0]);

// --- revenue ------------------------------------------------------------------------------------------
export function revenuePanel(root) {
  const res = resultBox();
  const dep = amt("ETH revenue", ethText(1), "ETH to pay into the stakers' inbox");
  const upTo = integer("Epochs", "10", "How many unclaimed epochs to claim at most");
  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "📥",
        "The stakers' inbox",
        note("Ported from RevenueDistributor. ETH revenue (the fee router's staker share, or anyone's deposit) waits here. Once it holds 1 ETH and 4 hours have passed, anyone may cut it into an epoch, shared by veSEND voting power at that moment."),
        live(async () => {
          const [s, c, t] = await Promise.all([view("RevenueFacet", "revenueStats"), view("RevenueFacet", "revenueConfig"), now()]);
          return h(
            "div.stack",
            tiles([
              { k: "In the inbox", v: fmtEth(s.inbox, 4), tip: "Waiting to become an epoch" },
              { k: "Next epoch", v: s.lastDistributeTime ? when(s.nextDistributeAt, t) : "any time", small: true, tip: "At least 4 hours apart" },
              { k: "Epochs", v: String(s.epochCount), tip: "Cut so far" },
              { k: "Unclaimed", v: fmtEth(s.unclaimed, 4), tip: "Distributed, not claimed yet (claimable forever)" },
            ]),
            h("div.dim", `Inbox toward the ${fmtEth(c.minDistributeAmount, 0)} an epoch needs`),
            bar(Math.min(100, (num(s.inbox) / num(c.minDistributeAmount)) * 100), s.inbox >= c.minDistributeAmount ? "" : "gold", "Inbox against the 1 ETH minimum"),
            kv([
              ["Received", fmtEth(s.totalReceived, 4), ""],
              ["Distributed", fmtEth(s.totalDistributed, 4), ""],
              ["Claimed", fmtEth(s.totalClaimed, 4), ""],
              ["Rolled back to the inbox", fmtEth(s.totalRolledOver, 4), `Unclaimed ETH of epochs older than ${dur(c.rollOverDelay)} that anyone sent back for the stakers`],
              ["Needs total veSEND", sig(num(c.minDistributeStake)), "minDistributeStake: no epoch is cut with less voting power in total"],
            ]),
          );
        }),
        POWER_NOTE(),
        fields(dep),
        actions(
          doBtn("📥 Pay in revenue", "revenueDeposit: moves ETH into the inbox (your ledger ETH, topped up from your wallet)", async () => sendAs("RevenueFacet", "revenueDeposit", [dep.read()], { value: await ethShortfall(dep.read()), label: "Pay into the revenue inbox" }), { xp: 15, sound: "coin" }),
          doBtn(`${CAST[5].emoji} Farm-stand takings`, `${CAST[5].name()} pays ${ethText(NET.testnet ? 0.2 : 1)} ETH of farm-stand revenue into the inbox from their own account`, async () => {
            const from = C.accounts[5];
            const a = ethAmount(NET.testnet ? 0.2 : 1);
            await ensureEth(a, from);
            return sendAs("RevenueFacet", "revenueDeposit", [a], { from, label: `${CAST[5].name()} pays in revenue` });
          }, { xp: 10, kind: "ghost", sound: "coin" }),
          doBtn("✂️ Cut an epoch", "revenueDistribute: turns the whole inbox into an epoch. Anyone may, once the rules allow.", async () => {
            const r = await sendAs("RevenueFacet", "revenueDistribute", [], { label: "Cut a revenue epoch" });
            const e = eventOf(r, "RevenueEpochDistributed");
            res.show("win", `Epoch ${e.epoch} cut`, `${fmtEth(e.totalETH, 4)} shared over ${sig(num(e.totalLocked))} veSEND.`);
            return r;
          }, { xp: 25, kind: "gold", sound: "cut", check: async () => {
            const [s, c, t] = await Promise.all([view("RevenueFacet", "revenueStats"), view("RevenueFacet", "revenueConfig"), now()]);
            if (s.inbox < c.minDistributeAmount) return `The inbox holds ${fmtEth(s.inbox, 4)}; an epoch needs ${fmtEth(c.minDistributeAmount, 0)}.`;
            if (s.lastDistributeTime && t < Number(s.nextDistributeAt)) return `Epochs are at least 4 hours apart: the next can be cut ${when(s.nextDistributeAt, t)}.`;
          } }),
          timeBtn(4 * 3600),
        ),
        res.el,
      ),
      card(
        "🧺",
        "Your share",
        live(async () => {
          const u = await view("RevenueFacet", "revenueUserState", [me()]);
          return h(
            "div.stack",
            tiles([
              { k: "Claimable now", v: fmtEth(u.pending, 6), tip: `Over the next ${u.epochsScanned} epochs${u.more ? " (more after those)" : ""}` },
              { k: "Next epoch to claim", v: String(u.nextEpoch), tip: "Your cursor" },
              { k: "Claimed so far", v: fmtEth(u.totalClaimed, 6), tip: "Lifetime" },
            ]),
            note("Your share of an epoch is min(your veSEND, total) / total at the epoch's snapshot, so unstaking later never loses it."),
          );
        }),
        fields(upTo),
        actions(
          doBtn("🧺 Claim", "revenueClaim: every unclaimed epoch (at most 250)", async () => {
            const r = await sendAs("RevenueFacet", "revenueClaim", [], { label: "Claim revenue" });
            const e = eventOf(r, "RevenueClaimed");
            res.show("win", "Claimed", `${fmtEth(e.amount, 6)} from ${e.toEpoch - e.fromEpoch > 1n ? `epochs ${e.fromEpoch} to ${e.toEpoch - 1n}` : `epoch ${e.fromEpoch}`}.`);
            return r;
          }, { xp: 30, sound: "cashout", quest: "claim", win: true, check: nothingToClaim }),
          doBtn("🧺 Claim some", "revenueClaimUpTo: at most that many epochs", () => sendAs("RevenueFacet", "revenueClaimUpTo", [upTo.read()], { label: "Claim revenue (paged)" }), { xp: 20, kind: "ghost", sound: "cashout", quest: "claim", check: nothingToClaim }),
        ),
        sub("Epochs"),
        actions(timeBtn(365 * DAY, "⏩ +1 year", "Time machine: one year on, when an epoch's unclaimed ETH may roll back to the inbox")),
        live(async () => {
          const n = await view("RevenueFacet", "revenueEpochCount");
          if (!n) return empty("No epochs yet.");
          const t = await now();
          const rows = [];
          for (let i = n - 1n; i >= 0n && rows.length < 8; i--) {
            const e = await view("RevenueFacet", "revenueEpochAt", [i]);
            const mineIn = await view("RevenueFacet", "revenueClaimedIn", [me(), i]);
            const idle = e.totalETH > e.claimed + e.rolledOver ? e.totalETH - e.claimed - e.rolledOver : 0n;
            const ep = i;
            rows.push(
              h(
                "div.fx-item",
                h("div.row.between", h("b", `Epoch ${i}`), h("span.dim", when(e.timestamp, t, { past: true }))),
                bar(e.totalETH ? (num(e.claimed) / num(e.totalETH)) * 100 : 0, "", "Claimed part of this epoch"),
                h("div.dim", `${fmtEth(e.claimed, 4)} of ${fmtEth(e.totalETH, 4)} claimed · you took ${fmtEth(mineIn, 5)}${e.rolledOver ? ` · ${fmtEth(e.rolledOver, 4)} rolled over` : ""}`),
                idle
                  ? h(
                      "div.row",
                      h("span.dim", Number(e.rollOverAt) > t ? `Unclaimed ${fmtEth(idle, 5)} rolls back to the inbox ${when(e.rollOverAt, t)}` : `Unclaimed ${fmtEth(idle, 5)} can roll back to the inbox now`),
                      Number(e.rollOverAt) > t
                        ? null
                        : doBtn("♻️ Roll over", "revenueRollOver: a year after an epoch, anyone sends its unclaimed ETH back to the inbox so the next epoch shares it among stakers (never to the treasury)", async () => {
                            const r = await sendAs("RevenueFacet", "revenueRollOver", [ep], { label: `Roll over epoch ${ep}` });
                            res.show("win", "Rolled over", `${fmtEth(eventOf(r, "RevenueEpochRolledOver")?.amount ?? 0n, 6)} went back to the stakers' inbox.`);
                            return r;
                          }, { xp: 15, kind: "ghost" }),
                    )
                  : null,
              ),
            );
          }
          return h("div.fx-list", rows);
        }),
      ),
    ),
  );
}

const nothingToClaim = async () => ((await view("RevenueFacet", "revenueUserState", [me()])).pending ? null : "Nothing to claim: your share comes from epochs cut while your veSEND was live.");

// --- POL -----------------------------------------------------------------------------------------------------
export function polPanel(root) {
  const res = resultBox();
  const dep = amt("ETH for POL", ethText(1), "ETH to give to protocol-owned liquidity");
  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🏦",
        "Protocol-owned liquidity",
        note("Ported from POLAccumulator. ETH comes in from the fee router's POL share or from anyone. The owner turns it into SEND/ETH liquidity the protocol keeps: half buys SEND, half goes in beside it, at most once an hour and only while the price agrees with the oracle."),
        live(async () => {
          const [s, t, pid] = await Promise.all([view("PolFacet", "polState"), now(), poolId()]);
          let worth = null;
          if (pid && s.lpHeld) {
            const [q, p] = await Promise.all([view("AmmViewFacet", "ammQuoteRemoveLiquidity", [SEND, ETH, s.lpHeld]), view("AmmViewFacet", "ammPool", [pid])]);
            worth = `${fmtSend(q.amountA, 0)} + ${fmtEth(q.amountB, 4)} (${pct(bpsOf(s.lpHeld, p.totalSupply))} of the pool)`;
          }
          return h(
            "div.stack",
            tiles([
              { k: "ETH waiting", v: fmtEth(s.ethHeld, 4), tip: "Becomes liquidity at the next accumulate" },
              { k: "SEND left over", v: fmtSend(s.sendHeld, 0), tip: "Joins the next add" },
              { k: "LP owned", v: sig(num(s.lpHeld)), tip: worth ?? "LP shares POL holds in its escrow" },
              { k: "Next run", v: s.lastAccumulateTime ? when(s.nextAccumulateAt, t) : "any time", small: true, tip: "At most once an hour" },
              { k: "Next spend", v: fmtEth(s.nextSpend, 4), tip: "min(ETH held, per-call cap, what is left of the 24 h cap)" },
              { k: "Runs", v: String(s.totalAccumulations), tip: "Accumulations so far" },
            ]),
            worth ? note(`POL's liquidity is worth ${worth}.`) : null,
            h("div.dim", `Daily cap: ${fmtEth(s.dailyETHAccumulated, 3)} of ${fmtEth(s.dailyETHCap, 0)} used`),
            bar(s.dailyETHCap ? (num(s.dailyETHAccumulated) / num(s.dailyETHCap)) * 100 : 0, "ice", "Rolling 24-hour spend against the cap"),
            s.pendingHarvestLp ? msg("warn", "A harvest is queued", `${sig(num(s.pendingHarvestLp))} LP can be taken ${when(s.harvestReadyAt, t)} (for 7 days).`) : null,
          );
        }),
        live(async () => {
          const pid = await poolId();
          if (!pid) return msg("warn", "No pool", "POL needs the SEND/ETH pool and its price oracle.");
          const d = await polDeviation();
          if (d.status !== 0) return h("div.row", chip(`⏳ Oracle: ${TWAP_STATUS[d.status]}`, "gold", "POL refuses to run until the oracle can answer for 30 minutes"));
          return h("div.row", d.bps <= 50 ? chip(`✅ Price steady: spot ${(d.bps / 100).toFixed(2)}% from its 30-minute average`, "green", "POL runs only while spot is within 0.5% of the 30-minute average") : chip(`⏳ Spot is ${(d.bps / 100).toFixed(2)}% off its 30-minute average (POL needs 0.5%)`, "gold", "Wait for trades to settle and keep taking oracle snapshots"));
        }),
        fields(dep),
        actions(
          doBtn("🏦 Fund POL", "polDeposit: moves ETH to POL (ledger ETH, topped up from your wallet). Anyone may.", async () => sendAs("PolFacet", "polDeposit", [dep.read()], { value: await ethShortfall(dep.read()), label: "Fund POL" }), { xp: 15, sound: "coin" }),
          doBtn(`${CAST[4].emoji} Whale donation`, `${CAST[4].name()} gives ${ethText(NET.testnet ? 0.2 : 2)} ETH to POL from their own account`, async () => {
            const from = C.accounts[4];
            const a = ethAmount(NET.testnet ? 0.2 : 2);
            await ensureEth(a, from);
            return sendAs("PolFacet", "polDeposit", [a], { from, label: `${CAST[4].name()} funds POL` });
          }, { xp: 10, kind: "ghost", sound: "coin" }),
        ),
        res.el,
      ),
      card(
        "📜",
        "Accumulation log",
        live(async () => {
          const n = await view("PolFacet", "polAccumulationCount");
          if (!n) return empty("No runs yet.");
          const t = await now();
          const rows = [];
          for (let i = n - 1n; i >= 0n && rows.length < 8; i--) {
            const a = await view("PolFacet", "polAccumulationAt", [i]);
            rows.push(h("div.fx-item", h("div.row.between", h("b", `Run ${i + 1n}`), h("span.dim", when(a.timestamp, t, { past: true }))), h("div.dim", `${fmtEth(a.ethUsed, 4)} spent: bought ${fmtSend(a.sendBought, 0)}, added ${fmtSend(a.sendAdded, 0)}, minted ${sig(num(a.lpMinted))} LP`)));
          }
          return h("div.fx-list", rows);
        }),
      ),
    ),
    ownerTools("POL desk", ...polOwner(res)),
  );
}

/** POL's oracle check: spot vs the 30-minute average, in basis points. */
async function polDeviation() {
  const pid = await poolId();
  const r = await view("TwapFacet", "twapTryConsult", [pid, SEND, E18, 1800n]);
  if (Number(r.status) !== 0 || !r.amountOut) return { status: Number(r.status) || 6, bps: 0 };
  const spot = await view("AmmViewFacet", "ammSpotPrice", [SEND, ETH]);
  const diff = spot > r.amountOut ? spot - r.amountOut : r.amountOut - spot;
  return { status: 0, bps: Number((diff * 10000n) / r.amountOut) };
}

function polOwner(res) {
  const lp = amt("LP to harvest", "1", "At most 10% of the LP POL ever created");
  const cap = amt("Per-call cap (ETH)", "10", "0.01-100 ETH");
  const day = amt("Daily cap (ETH)", "50", "0.01-500 ETH");
  return [
    note("Accumulate checks its own oracle floors; the minimums below are extra guards you may leave at 0."),
    actions(
      doBtn("🏗️ Accumulate", "polAccumulate: half the spend buys SEND, half goes in as liquidity with it", async () => {
        const r = await sendAs("PolFacet", "polAccumulate", [0n, 0n, 0n], { label: "Accumulate POL" });
        const e = eventOf(r, "PolAccumulated");
        res.show("win", "Liquidity grown", `${fmtEth(e.ethUsed, 4)} spent: ${fmtSend(e.sendBought, 0)} bought, ${sig(num(e.lpMinted))} LP minted for the protocol.`);
        return r;
      }, { xp: 40, sound: "powerup", check: async () => {
        const d = await polDeviation();
        if (d.status !== 0) return `The oracle can't answer yet (${TWAP_STATUS[d.status]}): take snapshots on the oracle screen.`;
        if (d.bps > 50) return `Spot is ${(d.bps / 100).toFixed(2)}% off its 30-minute average; POL waits until it is within 0.5%.`;
      } }),
      timeBtn(3600),
    ),
    fields(lp),
    actions(
      doBtn("🌾 Propose harvest", "polProposeHarvest: queues taking that LP; executable after 30 days, for 7 days", () => sendAs("PolAdminFacet", "polProposeHarvest", [lp.read()]), { xp: 10, kind: "ghost" }),
      doBtn("✅ Execute harvest", "polExecuteHarvest: burns the queued LP under the oracle's fair-value floors; both tokens go to the treasury", () => sendAs("PolAdminFacet", "polExecuteHarvest", [0n, 0n]), { xp: 20, kind: "ghost" }),
      doBtn("✖ Cancel harvest", "polCancelHarvest", () => sendAs("PolAdminFacet", "polCancelHarvest", []), { xp: 10, kind: "ghost" }),
      timeBtn(30 * DAY),
    ),
    fields(cap, day),
    actions(
      doBtn("Set per-call cap", "polSetMaxAccumulateAmount", () => sendAs("PolAdminFacet", "polSetMaxAccumulateAmount", [cap.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Set daily cap", "polSetDailyEthCap", () => sendAs("PolAdminFacet", "polSetDailyEthCap", [day.read()]), { xp: 10, kind: "ghost" }),
    ),
  ];
}
