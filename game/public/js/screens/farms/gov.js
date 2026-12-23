// Community: grants voted with veSEND and paid by milestone, meme bounties
// with entries and votes, and premium membership (days, or a locked pass).
import {
  C, CAST, DAY, E18, ETH, HOUR, SEND, ZERO,
  actions, amt, bar, card, castName, castPick, chainSelect, chip, chips, choice, clear, collectionName, collections, doBtn,
  dur, empty, ensureEth, ensureSend, ethShortfall, eventOf, fields, fmtCur, fmtEth, fmtSend, h, integer, isMe, kv, live, me,
  moneyStrip, msg, nftName, nftsOf, note, now, num, others, ownerTools, pct, reactive, resultBox, sendAs, short, sig, sub,
  text, tiles, timeBtn, tokenImg, view, watch, when, who, redrawOnChange, fromChain, sendWords, castScale, ethText,
} from "./common.js";

const GRANT_STATUS = ["Voting", "Approved", "Rejected", "Paid out", "Canceled", "Lapsed"];
const GRANT_KIND = ["gold", "green", "red", "green", "", "red"];
const textarea = (label, value, tip, max = 2000) => {
  const input = h("textarea.fx-text", { "aria-label": label, "data-tip": tip, maxlength: max }, value);
  return { el: h("label.field", label, input), input, read: () => input.value.trim() };
};

/** "Who acts" picker shared by a board: read() → { i, addr }. */
const actorPick = (label = "Who acts", tip = "Pick who votes or enters: you, or any of the cast from their own account") => redrawOnChange(castPick(label, { def: C.accounts.indexOf(me()), tip }));

// --- grants -----------------------------------------------------------------------------------------------
export function grantPanel(root) {
  const res = resultBox();
  const fundEth = amt("ETH", "1", "ETH to add to the grants pot");
  const fundSend = amt("SEND", "10000000", "SEND to add to the grants pot");
  const recip = castPick("Pay to", { skip: [C.accounts.indexOf(me())], def: 5, tip: "Who receives the grant (not you)" });
  const desc = textarea("What it is for", "Fix the barn roof and build a new SEND stand at the farm gate.", "Up to 2,000 bytes", 2000);
  const ms = [];
  const msBox = h("div.stack");
  const addMs = (eth = "0", send = "2000000", days = "0") => {
    if (ms.length >= 10) return;
    const row = { eth: amt("ETH", eth, "ETH paid at this milestone"), send: amt("SEND", send, "SEND paid at this milestone"), days: integer("Days after the vote", days, "Released this many days after voting closes (0-365), in order") };
    ms.push(row);
    drawMs();
  };
  const drawMs = () =>
    clear(
      msBox,
      ms.map((r, i) =>
        h("div.fx-ms", r.eth.el, r.send.el, r.days.el, ms.length > 1 ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Remove this milestone", onclick: () => { ms.splice(i, 1); drawMs(); } }, "✖") : h("span")),
      ),
      ms.length < 10 ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Add another milestone (at most 10)", onclick: () => addMs("0", "1000000", String(7 * ms.length)) }, "➕ Milestone") : null,
    );
  addMs("0", "2000000", "0");
  addMs("0", "1000000", "7");
  const actor = actorPick("Who votes", "Pick who votes: you, or any of the cast from their own account");
  const filter = { status: null };

  const potCard = live(async () => {
    const [p, s, cfg] = await Promise.all([view("GrantViewFacet", "grantPot"), view("GrantViewFacet", "grantStats"), view("GrantViewFacet", "grantConfig")]);
    return h(
      "div.stack",
      tiles([
        { k: "Pot: SEND", v: fmtSend(p.send, 0), tip: `${fmtSend(p.reservedSend, 0)} reserved for approved grants` },
        { k: "Pot: ETH", v: fmtEth(p.eth, 3), tip: `${fmtEth(p.reservedEth, 3)} reserved` },
        { k: "Biggest ask now", v: `${fmtSend(p.maxAskSend, 0)} · ${fmtEth(p.maxAskEth, 3)}`, small: true, tip: "30% of the unreserved pot, locked at creation" },
        { k: "Proposals", v: `${s.active} voting of ${s.proposals}`, small: true },
      ]),
      h("div.dim", `Paid in the last 30 days: ${fmtSend(p.rollingSend, 0)} and ${fmtEth(p.rollingEth, 3)} (at most ${pct(cfg.maxRollingBps)} of the pot)`),
      bar(p.send ? (num(p.rollingSend) / (num(p.send + p.rollingSend) * 0.3 || 1)) * 100 : 0, "gold", "Rolling 30-day payouts against the cap"),
      kv([
        ["Funded so far", `${fmtSend(s.fundedSend, 0)} + ${fmtEth(s.fundedEth, 3)}`, ""],
        ["Granted so far", `${fmtSend(s.grantedSend, 0)} + ${fmtEth(s.grantedEth, 3)}`, ""],
        ["Deposits held", fmtSend(p.heldDeposits, 0), "Half of each proposal fee, returned unless the proposer withdraws"],
      ]),
    );
  });

  const board = live(async () => {
    const [n, t] = await Promise.all([view("GrantViewFacet", "grantCount"), now()]);
    if (!n) return empty("No proposals yet.");
    let ids;
    const pageOf = new Map();
    if (filter.status === null) {
      // the newest 8 in one read (grantRange)
      const from = n > 8n ? n - 8n : 0n;
      const page = await view("GrantViewFacet", "grantRange", [from, n]);
      [...page].forEach((g, k) => pageOf.set(from + BigInt(k), g));
      ids = [...pageOf.keys()].reverse();
    } else ids = [...(await view("GrantViewFacet", "grantIdsByStatus", [filter.status, 0n, 50n])).ids].reverse();
    if (!ids.length) return empty("None with that status.");
    const out = [];
    for (const id of ids.slice(0, 8)) out.push(await grantItem(id, t, actor, res, pageOf.get(id)));
    return h("div.fx-list", out);
  });
  const filterChips = chips(
    [{ value: null, label: "All" }, ...GRANT_STATUS.map((l, i) => ({ value: i, label: l }))],
    null,
    (v) => {
      filter.status = v;
      import("../../game.js").then(({ refreshAll }) => refreshAll());
    },
    (it) => (it.value === null ? "Every proposal" : `Only proposals that are ${it.label.toLowerCase()} (grantIdsByStatus)`),
  );

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🏛️",
        "The grants pot",
        note("Anyone funds the pot; veSEND holders propose and vote; approved grants are paid milestone by milestone. Pot money only ever leaves as a voted grant."),
        potCard,
        fields(fundEth, fundSend),
        actions(
          doBtn("🏛️ Fund the pot", "grantFund: moves ETH and/or SEND from your ledger into the pot (ETH topped up from your wallet)", async () => sendAs("GrantFacet", "grantFund", [fundEth.read(), fundSend.read()], { value: await ethShortfall(fundEth.read()), label: "Fund the grants pot" }), { xp: 20, sound: "coin" }),
          doBtn(`${castName(4)} donates`, `${CAST[4].name()} gives ${fmtSend(castScale(10_000_000n * E18), 0)} to the pot from his own account`, async () => {
            const from = C.accounts[4];
            const a = castScale(10_000_000n * E18);
            await ensureSend(a, from);
            return sendAs("GrantFacet", "grantFund", [0n, a], { from, label: `${CAST[4].name()} funds the grants pot` });
          }, { xp: 10, kind: "ghost", sound: "coin" }),
        ),
      ),
      card(
        "📜",
        "Propose a grant",
        live(async () => {
          const c = await view("GrantViewFacet", "grantConfig");
          return note(`Costs ${sendWords(c.proposalFee)}: half goes to the treasury, half is held and returned when the vote ends (not if you withdraw). You need live veSEND, and one proposal a day. Each milestone pays at least ${sendWords(c.minMilestoneSend)} or ${fmtEth(c.minMilestoneEth, 2)}.`);
        }),
        live(async () => {
          const [cool, power, t, mine, toMe] = await Promise.all([view("GrantViewFacet", "grantCooldownEnds", [me()]), view("StakingViewFacet", "stakeVotingPower", [me()]), now(), view("GrantViewFacet", "grantProposalsOf", [me()]), view("GrantViewFacet", "grantsTo", [me()])]);
          return h("div.row", power ? chip(`✅ ${sig(num(power))} veSEND`, "green", "You may propose") : chip("⛔ No veSEND: lock SEND first", "red", "grantPropose needs live voting power"), Number(cool) > t ? chip(`Next proposal ${when(cool, t)}`, "gold", "grantCooldownEnds") : chip("Cooldown clear", "", "One proposal per day"), chip(`You proposed ${mine.length}, received ${toMe.length}`, "ice", "grantProposalsOf / grantsTo"));
        }),
        fields(recip),
        desc.el,
        sub("Milestones"),
        msBox,
        actions(
          doBtn("📜 Propose", "grantPropose: posts the proposal; voting opens in 1 day and runs 7 days", async () => {
            const plan = ms.map((r) => [r.eth.read(), r.send.read(), r.days.read() * BigInt(DAY)]);
            const r = await sendAs("GrantFacet", "grantPropose", [recip.read().addr, desc.read(), plan], { label: "Propose a grant" });
            const e = eventOf(r, "GrantProposed");
            res.show("win", `Proposal #${e.id} posted`, `Asking ${fmtSend(e.send, 0)} and ${fmtEth(e.eth, 3)} for ${who(e.recipient)}. Voting opens in 1 day.`);
            return r;
          }, { xp: 40, sound: "powerup", check: async () => {
            if (!desc.read()) return "Say what the grant is for.";
            const c = await view("GrantViewFacet", "grantConfig");
            for (const [k, r] of ms.entries()) {
              const e = r.eth.read(), sd = r.send.read();
              if (!e && !sd) return `Milestone ${k + 1} pays nothing.`;
              if (sd && sd < c.minMilestoneSend) return `Milestone ${k + 1}: a SEND payment is at least ${sendWords(c.minMilestoneSend)}.`;
              if (e && e < c.minMilestoneEth) return `Milestone ${k + 1}: an ETH payment is at least ${fmtEth(c.minMilestoneEth, 2)}.`;
            }
          } }),
        ),
        res.el,
      ),
    ),
    card(
      "🗳️",
      "Proposals",
      live(async () => {
        const c = await view("GrantViewFacet", "grantConfig");
        return note(`Votes weigh the smaller of veSEND an hour before the proposal and veSEND now. To pass: at least ${sig(num(c.minAbsoluteQuorum))} veSEND and ${pct(c.minQuorumBps)} of all veSEND, from ${c.minUniqueVoters} voters, with more for than against.`);
      }),
      h("div.row.between", filterChips, h("div", { style: { minWidth: "min(100%, 260px)" } }, actor.el)),
      actions(timeBtn(DAY), timeBtn(7 * DAY)),
      board,
    ),
    h(
      "details.card.flat",
      h("summary", { "data-tip": "Every rule's number, as the chain reports it" }, "🔬 Grant rules"),
      live(async () => {
        const [c, esc] = await Promise.all([view("GrantViewFacet", "grantConfig"), view("GrantViewFacet", "grantEscrow")]);
        return kv([
          ["Fee", fmtSend(c.proposalFee, 0), "Half kept, half held"],
          ["Voting", `opens after ${dur(c.votingDelay)}, runs ${dur(c.votingPeriod)}`, ""],
          ["Quorum", `${sig(num(c.minAbsoluteQuorum))} veSEND, ${pct(c.minQuorumBps)} of all, ${c.minUniqueVoters} voters`, ""],
          ["Payment", `owner from ${dur(c.executionDelay)}, anyone from ${dur(c.permissionlessExecutionDelay)}, until ${dur(c.executionDeadline)}`, "After each milestone's release time"],
          ["Cancel an approved grant", `${dur(c.cancelApprovedTimelock)} timelock`, ""],
          ["Escrow", who(esc), "grantEscrow"],
        ]);
      }),
    ),
  );
}

async function grantItem(id, t, actor, res, known) {
  const [g, out, msl, next, myVote] = await Promise.all([known ?? view("GrantViewFacet", "grantAt", [id]), view("GrantViewFacet", "grantOutcome", [id]), view("GrantViewFacet", "grantMilestones", [id]), view("GrantViewFacet", "grantNextPayment", [id]), view("GrantViewFacet", "grantVoteOf", [id, actor.read().addr])]);
  const st = Number(g.status);
  const opens = Number(g.createdAt) + DAY;
  const total = g.votesFor + g.votesAgainst;
  const forPct = total ? (num(g.votesFor) / num(total)) * 100 : 0;
  const a = () => actor.read();
  const voteBtn = (support) =>
    doBtn(support ? "👍 For" : "👎 Against", `grantVote: votes ${support ? "for" : "against"} with the chosen character's veSEND`, async () => {
      const { i, addr } = a();
      const r = await sendAs("GrantFacet", "grantVote", [id, support], { from: addr, label: `${castName(i)} votes on grant #${id}` });
      const e = eventOf(r, "GrantVoted");
      res.show("win", `${castName(i)} voted`, `${support ? "For" : "Against"} with ${sig(num(e.power))} veSEND.`);
      return r;
    }, { xp: 25, quest: "vote", kind: support ? "primary" : "ghost", sound: "powerup" });
  const btns = [];
  if (st === 0) {
    btns.push(voteBtn(true), voteBtn(false));
    btns.push(doBtn("⚖️ Finalize", "grantFinalize: settles the vote after its deadline", () => sendAs("GrantFacet", "grantFinalize", [id], { label: `Finalize grant #${id}` }), { xp: 20, kind: "gold" }));
    btns.push(doBtn("⌛ Lapse", "grantLapseStale: ends a proposal that missed quorum, right after its deadline", () => sendAs("GrantPayFacet", "grantLapseStale", [id], { label: `Lapse grant #${id}` }), { xp: 10, kind: "ghost" }));
    btns.push(doBtn("✖ Withdraw", "grantCancel: the proposer withdrawing forfeits the held deposit; an owner cancel refunds it", () => sendAs("GrantPayFacet", "grantCancel", [id], { label: `Cancel grant #${id}` }), { xp: 10, kind: "ghost" }));
  } else if (st === 1) {
    btns.push(doBtn("💸 Pay next milestone", "grantRelease: pays the next milestone to the recipient (owner from 1 day after it is due, anyone from 3 days)", async () => {
      const r = await sendAs("GrantPayFacet", "grantRelease", [id], { label: `Pay grant #${id}` });
      const e = eventOf(r, "GrantMilestonePaid");
      res.show("win", "Milestone paid", `${who(e.recipient)} got ${fmtSend(e.send, 0)} and ${fmtEth(e.eth, 3)} (milestone ${Number(e.index) + 1}).`);
      return r;
    }, { xp: 30, sound: "cashout", win: true }));
    btns.push(doBtn("⌛ Lapse", "grantLapse: ends an approved grant whose payment window was missed", () => sendAs("GrantPayFacet", "grantLapse", [id], { label: `Lapse grant #${id}` }), { xp: 10, kind: "ghost" }));
    if (Number(g.cancelReadyAt)) btns.push(doBtn("🗑️ Execute cancel", "grantExecuteCancelApproved: anyone, once the 24 h timelock has passed", () => sendAs("GrantPayFacet", "grantExecuteCancelApproved", [id], { label: `Cancel approved grant #${id}` }), { xp: 10, kind: "ghost" }));
  }
  const msItems = [...msl].map((m, k) => h("span", `${k + 1}. ${fmtSend(m.send, 0)}${m.eth ? ` + ${fmtEth(m.eth, 3)}` : ""} ${m.paidAt ? "✅" : `· +${dur(m.releaseAfter) || "0"}`}`));
  return h(
    "div.fx-item",
    h("div.row.between", h("h4", `#${id} ${short(g.description, 70)}`), chip(GRANT_STATUS[st], GRANT_KIND[st], g.depositSettled ? "Deposit settled" : "Deposit still held")),
    h("div.dim", `${who(g.proposer)} → ${who(g.recipient)} · asks ${fmtSend(g.sendTotal, 0)}${g.ethTotal ? ` + ${fmtEth(g.ethTotal, 3)}` : ""} · paid ${g.milestonesPaid}/${g.milestoneCount}`),
    h("div.fx-votes", h("span.good", "for"), bar(forPct, "", `For ${sig(num(g.votesFor))}, against ${sig(num(g.votesAgainst))}`), h("span.bad", "against")),
    h(
      "div.row",
      chip(`${sig(num(g.votesFor))} for · ${sig(num(g.votesAgainst))} against · ${g.uniqueVoters} voters`, "", "grantAt"),
      st === 0 ? chip(out.quorum ? "quorum reached" : `needs ${sig(num(out.votesNeeded))} more veSEND`, out.quorum ? "green" : "gold", "grantOutcome") : null,
      st === 0 ? chip(t < opens ? `voting opens ${when(opens, t)}` : `voting closes ${when(g.deadline, t, { ready: "closed" })}`, "ice") : null,
      myVote.voted
        ? chip(`${castName(actor.read().i)} voted ${myVote.support ? "for" : "against"} (${sig(num(myVote.power))})`, "green", "grantVoteOf")
        : st === 0
          ? actor.read().addr === g.proposer
            ? chip(`${castName(actor.read().i)} proposed it, so cannot vote`, "", "The proposer is barred from voting")
            : chip(`${castName(actor.read().i)} can vote ${sig(num(await view("GrantViewFacet", "grantVotingPowerOf", [id, actor.read().addr])))}`, "", "grantVotingPowerOf: the smaller of veSEND at the snapshot and now")
          : null,
    ),
    h("div.row.fx-small", msItems),
    st === 1 && next.exists ? note(`Next: milestone ${Number(next.index) + 1}, ${fmtSend(next.send, 0)}${next.eth ? ` + ${fmtEth(next.eth, 3)}` : ""}. Owner may pay ${when(next.ownerReadyAt, t)}, anyone ${when(next.publicReadyAt, t)}, window closes ${when(next.expiresAt, t, { ready: "closed" })}.`) : null,
    st === 1 && Number(g.cancelReadyAt) ? msg("warn", "Cancellation queued", `By ${who(g.cancelProposedBy)}; executable ${when(g.cancelReadyAt, t)}.`) : null,
    btns.length ? actions(...btns) : null,
    st === 1
      ? ownerTools(
          `Grant #${id} moderation`,
          actions(
            doBtn("🗑️ Queue cancel", "grantProposeCancelApproved: queues canceling this approved grant (24 h timelock)", () => sendAs("GrantPayFacet", "grantProposeCancelApproved", [id]), { xp: 10, kind: "danger" }),
            doBtn("↩️ Abort cancel", "grantAbortCancelApproved: drops the queued cancellation", () => sendAs("GrantPayFacet", "grantAbortCancelApproved", [id]), { xp: 10, kind: "ghost" }),
          ),
        )
      : null,
  );
}

// --- bounties -------------------------------------------------------------------------------------------------
const BOUNTY_STATUS = ["Open", "Completed", "Canceled"];
export function bountyPanel(root) {
  const res = resultBox();
  const desc = textarea("The bounty", "Best meme of Farmer Send selling SEND at the farm stand.", "What you want made (up to 2,000 bytes)");
  const tok = choice("Reward in", [{ value: SEND, label: "SEND" }, { value: ETH, label: "ETH" }], "SEND or ETH");
  const reward = fromChain(amt("Reward", "1000000", "Paid to the winning entry"), async () => {
    const c = await view("BountyViewFacet", "bountyConfig");
    return { tip: `Paid to the winning entry: at least ${sendWords(c.minRewardSend)} or ${fmtEth(c.minRewardEth, 4)}` };
  });
  const days = integer("Deadline (days)", "3", "1 to 180 days from now");
  const actor = actorPick("Who acts", "Pick who enters or votes: you, or any of the cast from their own account");
  const entry = text("Entry", "ipfs://farm-stand-meme.png", "Text, an IPFS hash or a URL (up to 2,000 bytes)");

  const board = live(async () => {
    const [n, t, cfg] = await Promise.all([view("BountyViewFacet", "bountyCount"), now(), view("BountyViewFacet", "bountyConfig")]);
    if (!n) return empty("No bounties yet. Post one above.");
    const out = [];
    for (let id = n - 1n; id >= 0n && out.length < 6; id--) out.push(await bountyItem(id, t, cfg, actor, entry, res));
    return h("div.fx-list", out);
  });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🎨",
        "Post a meme bounty",
        live(async () => {
          const c = await view("BountyViewFacet", "bountyConfig");
          return note(`Put up SEND or ETH; veSEND holders enter (${sig(num(c.minSubmitPower))} veSEND) and vote (${sig(num(c.minVotePower))} veSEND). The top entry wins if it gets ${sig(num(c.minCompletionVotes))} veSEND of votes from ${c.minUniqueVoters} voters.`);
        }),
        desc.el,
        fields(tok, reward, days),
        actions(
          doBtn("🎨 Post bounty", "bountyCreate: escrows the reward until the bounty is completed or refunded", async () => {
            const t = await now();
            const r = await sendAs("BountyFacet", "bountyCreate", [desc.read(), BigInt(t) + days.read() * BigInt(DAY), tok.read(), reward.read()], { value: tok.read() === ETH ? await ethShortfall(reward.read()) : 0n, label: "Post a bounty" });
            const e = eventOf(r, "BountyCreated");
            res.show("win", `Bounty #${e.id} is up`, `${fmtCur(e.reward, e.rewardToken, 4)}, deadline ${when(e.deadline, t)}.`);
            return r;
          }, { xp: 30, sound: "powerup", check: async () => (desc.read() ? null : "Describe the bounty.") }),
        ),
        res.el,
      ),
      card(
        "📊",
        "The board",
        live(async () => {
          const [s, esc, mineC, mineE, mineV] = await Promise.all([view("BountyViewFacet", "bountyStats"), view("BountyViewFacet", "bountyEscrow"), view("BountyViewFacet", "bountyIdsCreatedBy", [me()]), view("BountyViewFacet", "bountyIdsEnteredBy", [me()]), view("BountyViewFacet", "bountyIdsVotedBy", [me()])]);
          return h(
            "div.stack",
            tiles([
              { k: "Bounties", v: String(s.bounties) },
              { k: "In escrow", v: `${fmtSend(s.escrowedSend, 0)} + ${fmtEth(s.escrowedEth, 3)}`, small: true, tip: `Held by ${who(esc)}` },
              { k: "Paid out", v: `${fmtSend(s.paidOutSend, 0)} + ${fmtEth(s.paidOutEth, 3)}`, small: true },
              { k: "Refunded", v: `${fmtSend(s.refundedSend, 0)} + ${fmtEth(s.refundedEth, 3)}`, small: true },
            ]),
            note(`You posted ${mineC.length}, entered ${mineE.length} and voted on ${mineV.length} (bountyIdsCreatedBy / EnteredBy / VotedBy).`),
          );
        }),
        sub("Act as"),
        fields(actor, entry),
        note("The creator cannot enter or vote; entrants cannot vote. Power is the smaller of veSEND 50 minutes before the bounty and veSEND now."),
        actions(timeBtn(DAY), timeBtn(3 * DAY)),
      ),
    ),
    card("🖼️", "Bounties", board),
    ownerTools("Bounty settings", ...bountyOwner()),
  );
}

async function bountyItem(id, t, cfg, actor, entry, res) {
  const [b, tl, subs] = await Promise.all([view("BountyViewFacet", "bountyAt", [id]), view("BountyViewFacet", "bountyTimeline", [id]), view("BountyViewFacet", "bountySubmissions", [id])]);
  const st = Number(b.status);
  const a = actor.read();
  const [power, entered, vote] = await Promise.all([view("BountyViewFacet", "bountyPowerOf", [id, a.addr]), view("BountyViewFacet", "bountyHasSubmitted", [id, a.addr]), view("BountyViewFacet", "bountyVoteOf", [id, a.addr])]);
  const open = st === 0 && t <= Number(b.deadline);
  const btns = [];
  if (open)
    btns.push(
      doBtn("✍️ Enter", `bountySubmit as the chosen character (needs ${sig(num(cfg.minSubmitPower))} veSEND)`, async () => {
        const { i, addr } = actor.read();
        const r = await sendAs("BountyFacet", "bountySubmit", [id, entry.read()], { from: addr, label: `${castName(i)} enters bounty #${id}` });
        res.show("win", `${castName(i)} entered`, `Entry #${eventOf(r, "BountySubmitted").submission} on bounty #${id}.`);
        return r;
      }, { xp: 25, sound: "powerup", check: async () => (entry.read() ? null : "Type the entry first.") }),
    );
  if (st === 0 && !open) {
    btns.push(doBtn("🏆 Complete", "bountyComplete: pays the top entry (creator from deadline + 2 days, anyone from + 32 days)", async () => {
      const r = await sendAs("BountyFacet", "bountyComplete", [id], { label: `Complete bounty #${id}` });
      const e = eventOf(r, "BountyCompleted");
      res.show("win", "Bounty won", `${who(e.winner)} won ${fmtCur(e.reward, b.rewardToken, 4)} with entry #${e.submission}.`);
      return r;
    }, { xp: 40, sound: "cashout", win: true }));
    btns.push(doBtn("↩️ Stale refund", "bountyRefundStale: anyone, from deadline + 32 days, if no entry qualifies", () => sendAs("BountyFacet", "bountyRefundStale", [id], { label: `Refund bounty #${id}` }), { xp: 10, kind: "ghost" }));
  }
  if (st === 0) btns.push(doBtn("✖ Cancel", "bountyCancel: creator or owner, before the deadline with no entries, from 24 h after posting", () => sendAs("BountyFacet", "bountyCancel", [id], { label: `Cancel bounty #${id}` }), { xp: 10, kind: "ghost" }));
  return h(
    "div.fx-item",
    h("div.row.between", h("h4", `#${id} ${short(b.description, 80)}`), chip(BOUNTY_STATUS[st] ?? String(st), st === 1 ? "green" : st === 2 ? "red" : "gold")),
    h("div.row", chip(`💰 ${fmtCur(b.reward, b.rewardToken, 4)}`, "green", "The reward"), chip(`by ${who(b.creator)}`), chip(st === 0 ? (open ? `closes ${when(b.deadline, t)}` : `closed ${when(b.deadline, t, { past: true })}`) : st === 1 ? `won by ${who(b.winner)}` : "refunded", "ice"), tl.topQualified ? chip("top entry qualifies", "green", "3,000 veSEND from 3 voters") : null),
    st === 0
      ? note(`Last-24h freeze ${when(tl.freezeStartsAt, t)} · creator can complete ${when(tl.creatorCompleteAt, t)} · anyone ${when(tl.anyoneCompleteAt, t)} · cancels from ${when(tl.cancelOpensAt, t)}.`)
      : null,
    h("div.dim", `${castName(a.i)}: ${sig(num(power))} veSEND here${entered ? ", has entered" : ""}${vote.voted ? `, voted for entry #${vote.submission}` : ""}`),
    subs.length
      ? h(
          "div.stack",
          [...subs].map((s, k) =>
            h(
              "div.fx-votes",
              h("b", `#${k}`),
              h("div.stack", { style: { gap: "0.15rem" } }, h("span", short(s.content, 90), h("span.dim", ` · ${who(s.submitter)}`)), bar(b.totalVotes ? (num(s.votes) / num(b.totalVotes)) * 100 : 0, BigInt(k) === b.topSubmission ? "" : "ice", `${sig(num(s.votes))} veSEND from ${s.voters} voters`)),
              open ? doBtn("🗳️ Vote", `bountyVote for entry #${k} as the chosen character (needs ${sig(num(cfg.minVotePower))} veSEND)`, async () => {
                const { i, addr } = actor.read();
                const r = await sendAs("BountyFacet", "bountyVote", [id, BigInt(k)], { from: addr, label: `${castName(i)} votes on bounty #${id}` });
                res.show("win", `${castName(i)} voted`, `${sig(num(eventOf(r, "BountyVoted").power))} veSEND for entry #${k}.`);
                return r;
              }, { xp: 20, quest: "vote", kind: "ghost", sound: "powerup" }) : h("b", sig(num(s.votes))),
            ),
          ),
        )
      : empty("No entries yet."),
    btns.length ? actions(...btns) : null,
    st === 0
      ? ownerTools(
          `Bounty #${id} moderation`,
          actions(
            doBtn("🛑 Emergency cancel", "bountyEmergencyCancel: any time, if it has no entries; refunds the creator", () => sendAs("BountyFacet", "bountyEmergencyCancel", [id]), { xp: 10, kind: "danger" }),
            doBtn("🛑 Force cancel", `bountyForceCancel: from deadline + 7 days, if the top entry lacks ${sig(num(cfg.minCompletionVotes * 2n))} veSEND from ${cfg.minUniqueVoters} voters`, () => sendAs("BountyFacet", "bountyForceCancel", [id]), { xp: 10, kind: "danger" }),
          ),
          subs.length ? live(async () => note(`Entry #0 read on its own: "${short((await view("BountyViewFacet", "bountySubmissionAt", [id, 0n])).content, 50)}" (bountySubmissionAt).`)) : null,
        )
      : null,
  );
}

function bountyOwner() {
  const tok = choice("Token", [{ value: ETH, label: "ETH" }, { value: SEND, label: "SEND" }], "Which reward currency");
  const min = amt("Minimum reward", "0.001", "ETH: up to 1; SEND: up to 10,000,000");
  return [
    fields(tok, min),
    live(async () => {
      const c = await view("BountyViewFacet", "bountyConfig");
      return note(`Now: ${fmtEth(c.minRewardEth, 4)} or ${fmtSend(c.minRewardSend, 0)}; deadlines ${dur(c.minDeadline)} to ${dur(c.maxDeadline)}.`);
    }),
    actions(doBtn("Set minimum", "bountySetMinReward", () => sendAs("BountyFacet", "bountySetMinReward", [tok.read(), min.read()]), { xp: 10, kind: "ghost" })),
  ];
}

// --- premium ----------------------------------------------------------------------------------------------
export function premiumPanel(root) {
  const res = resultBox();
  const st = { days: 30n, eth: false };
  const quote = reactive(async () => {
    const [q, cfg] = await Promise.all([view("PremiumViewFacet", "premiumQuote", [st.days, st.eth]).catch(() => null), view("PremiumViewFacet", "premiumConfig")]);
    if (q === null || q === 0n) return msg("warn", "No ETH price", "The owner has not set an ETH price, so premium is SEND only for now.");
    return kv([
      ["Price", `${fmtCur(q, st.eth ? ETH : SEND, 4)} for ${st.days} days`, "premiumQuote: a 30-day month costs the monthly price, other lengths pro rata, rounded up"],
      ["Monthly", st.eth ? fmtEth(cfg.ethPerMonth, 4) : fmtSend(cfg.sendPerMonth, 0), ""],
    ]);
  });
  const dayChips = chips([1n, 7n, 30n, 90n, 365n].map((d) => ({ value: d, label: `${d} day${d > 1n ? "s" : ""}` })), st.days, (v) => { st.days = v; quote.now(); }, (it) => `Buy ${it.label} of premium`);
  const curChips = chips([{ value: false, label: "Pay SEND" }, { value: true, label: "Pay ETH" }], st.eth, (v) => { st.eth = v; quote.now(); }, (it) => it.label);

  const status = live(async () => {
    const [s, t, cfg, paid, sub_] = await Promise.all([view("PremiumViewFacet", "premiumStatusOf", [me()]), now(), view("PremiumViewFacet", "premiumConfig"), view("PremiumViewFacet", "premiumPaidBy", [me()]), view("PremiumViewFacet", "premiumSubscriptionOf", [me()])]);
    const daysLeft = s.subscribed ? Math.max(0, Math.ceil((Number(s.expiresAt) - t) / DAY)) : 0;
    const total = s.subscribed ? Math.max(1, Math.ceil((Number(s.expiresAt) - Number(s.startedAt)) / DAY)) : 0;
    const cells = Math.min(Math.max(total, 10), 60);
    return h(
      "div.stack",
      h("div.row", s.active ? chip("⭐ Premium active", "gold", "premiumIsActive") : chip("Not premium", "", "Subscribe or lock a pass"), s.subscribed ? chip(`ends ${when(s.expiresAt, t)}`, "ice", "Honest countdown against chain time") : null, s.passActive ? chip("🎟️ Pass active", "green", "A locked pass grants premium") : s.passLocked ? chip(`🎟️ Pass counts ${when(s.passActiveAt, t)}`, "gold", "15 s activation delay after locking") : null),
      total
        ? h("div.stack", h("div.dim", `${daysLeft} of ${total} days left`), h("div.fx-cal", { role: "img", "aria-label": `${daysLeft} of ${total} premium days left` }, Array.from({ length: cells }, (_, i) => h(`span.fx-day${i >= total - daysLeft && i < total ? ".on" : ""}${i === total - daysLeft ? ".today" : ""}`, { "data-tip": i < total ? `Day ${i + 1}` : "" }))))
        : null,
      tiles([
        { k: "In escrow", v: `${fmtSend(s.escrowSend, 0)}${s.escrowEth ? ` + ${fmtEth(s.escrowEth, 4)}` : ""}`, small: true, tip: "premiumSubscriptionOf: your payment, held until used" },
        { k: "Refund if you cancel", v: `${fmtSend(s.refundSend, 2)}${s.refundEth ? ` + ${fmtEth(s.refundEth, 4)}` : ""}`, small: true, tip: "paid × time left / period" },
        { k: "Cancel or extend", v: s.subscribed ? when(s.cancelOrExtendAt, t) : "—", small: true, tip: "1 day after the last purchase" },
        { k: "Paid in all", v: `${fmtSend(paid.send, 0)}${paid.eth ? ` + ${fmtEth(paid.eth, 4)}` : ""}`, small: true, tip: "premiumPaidBy" },
      ]),
      sub_.startedAt ? null : note(`Prices: ${fmtSend(cfg.sendPerMonth, 0)} a month${cfg.ethPerMonth ? ` or ${fmtEth(cfg.ethPerMonth, 4)}` : ""}.`),
    );
  });

  const passBox = live(async () => {
    const cfg = await view("PremiumViewFacet", "premiumConfig");
    if (!cfg.passKey) return note("The owner has not chosen a pass collection yet (premiumSetPass).");
    const [name, pass, mine] = await Promise.all([collectionName(cfg.passKey), view("PremiumViewFacet", "premiumPassOf", [me()]), nftsOf(me(), cfg.passKey)]);
    const t = await now();
    return h(
      "div.stack",
      note(`Pass collection: ${name}. Lock one into the premium vault for free premium while it stays there (it counts 15 s after locking; unlocking ends it at once).`),
      pass.locked
        ? h("div.row", h("div.fx-nft", { style: { width: "150px" } }, tokenImg(pass.tokenId), h("div.name", await nftName(pass.tokenId))), h("div.stack", chip(`Locked ${when(pass.lockedAt, t, { past: true })}`, "green"), doBtn("🔓 Unlock pass", "premiumUnlockPass: returns your pass; premium from it ends at once", () => sendAs("PremiumFacet", "premiumUnlockPass", [], { label: "Unlock premium pass" }), { xp: 10, kind: "ghost" })))
        : mine.length
          ? h(
              "div.fx-nfts",
              await Promise.all(
                mine.slice(0, 8).map(async (id) =>
                  h("div.fx-nft", tokenImg(id), h("div.name", await nftName(id)), h("div.dim", (await view("PremiumViewFacet", "premiumIsPass", [id])) ? "is a pass" : "not a pass"), doBtn("🔒 Lock as pass", "premiumLockPass: moves this NFT into the premium vault", () => sendAs("PremiumFacet", "premiumLockPass", [id], { label: "Lock premium pass" }), { xp: 20, sound: "powerup" })),
                ),
              ),
            )
          : empty("You hold no NFT from the pass collection. Mint one at the NFT Gallery."),
    );
  });

  const lounge = live(async () => {
    const [n, s, t] = await Promise.all([view("PremiumViewFacet", "premiumSubscriberCount"), view("PremiumViewFacet", "premiumStats"), now()]);
    const list = n ? await view("PremiumViewFacet", "premiumSubscribers", [0n, 50n]) : [];
    const rows = [];
    const expired = [];
    for (const [k, u] of [...list].entries()) {
      if (k === 0) await view("PremiumViewFacet", "premiumSubscriberAt", [0n]);
      const [act, subd, sub_] = await Promise.all([view("PremiumViewFacet", "premiumIsActive", [u]), view("PremiumViewFacet", "premiumHasSubscription", [u]), view("PremiumViewFacet", "premiumSubscriptionOf", [u])]);
      if (!subd && (sub_.escrowSend || sub_.escrowEth)) expired.push(u);
      rows.push(h("div.row.between.fx-branch", h("span", who(u)), h("span.row", act ? chip("⭐ active", "gold") : chip("lapsed", ""), sub_.expiresAt ? h("span.dim", subd ? `ends ${when(sub_.expiresAt, t)}` : `ended ${when(sub_.expiresAt, t, { past: true })}`) : null)));
    }
    return h(
      "div.stack",
      tiles([
        { k: "Members", v: `${s.activeSubscribers} active of ${s.subscribers}`, small: true },
        { k: "Passes locked", v: String(s.passesLocked), small: true },
        { k: "Earned", v: `${fmtSend(s.earnedSend, 0)}${s.earnedEth ? ` + ${fmtEth(s.earnedEth, 4)}` : ""}`, small: true, tip: "Released (used) revenue" },
        { k: "Escrowed", v: `${fmtSend(s.escrowSend, 0)}`, small: true, tip: "Paid, not yet used" },
      ]),
      rows.length ? h("div.stack", rows) : empty("No members yet."),
      expired.length
        ? actions(doBtn(`🧾 Settle ${expired.length} expired`, "premiumReconcileMany: releases expired members' escrow to earned revenue. Anyone may.", () => sendAs("PremiumFacet", "premiumReconcileMany", [expired], { label: "Settle expired premium" }), { xp: 10, kind: "ghost" }), doBtn("🧾 Settle the first", "premiumReconcile for one member", () => sendAs("PremiumFacet", "premiumReconcile", [expired[0]], { label: "Settle one expired member" }), { xp: 10, kind: "ghost" }))
        : null,
    );
  });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card("⭐", "Your premium", note("Buy premium days in SEND (or ETH, once the owner prices it); your payment sits in escrow and is earned as days pass, so canceling refunds the unused part."), status, actions(timeBtn(DAY), timeBtn(30 * DAY)), res.el),
      card(
        "🛒",
        "Buy days",
        dayChips,
        curChips,
        quote.el,
        actions(
          doBtn("⭐ Subscribe", "premiumSubscribe: buys or extends premium for those days (extending needs 1 day since your last purchase)", async () => {
            const q = await view("PremiumViewFacet", "premiumQuote", [st.days, st.eth]);
            const r = await sendAs("PremiumFacet", "premiumSubscribe", [st.days, st.eth, q], { value: st.eth ? await ethShortfall(q) : 0n, label: "Buy premium" });
            const e = eventOf(r, "PremiumSubscribed");
            const t = await now();
            res.show("win", "Premium!", `${e.days_} days for ${fmtCur(e.cost, e.paidInEth ? ETH : SEND, 4)}; it ends ${when(e.expiresAt, t)}.`);
            return r;
          }, { xp: 30, sound: "powerup" }),
          doBtn("✖ Cancel", "premiumCancel: ends premium now and refunds the unused share", async () => {
            const r = await sendAs("PremiumFacet", "premiumCancel", [], { label: "Cancel premium" });
            const e = eventOf(r, "PremiumCancelled");
            res.show("warn", "Premium canceled", `Refunded ${fmtSend(e.refundSend, 2)}${e.refundEth ? ` and ${fmtEth(e.refundEth, 4)}` : ""}.`);
            return r;
          }, { xp: 10, kind: "ghost" }),
          doBtn(`${castName(7)} subscribes`, `${CAST[7].name()} buys 30 days with his own SEND`, async () => {
            const from = C.accounts[7];
            const q = await view("PremiumViewFacet", "premiumQuote", [30n, false]);
            await ensureSend(q, from);
            return sendAs("PremiumFacet", "premiumSubscribe", [30n, false, q], { from, label: `${CAST[7].name()} buys premium` });
          }, { xp: 10, kind: "ghost" }),
        ),
      ),
    ),
    h("div.grid.cols-2", card("🎟️", "Premium pass", passBox), card("🛋️", "The members' lounge", lounge)),
    ownerTools("Premium settings", ...premiumOwner()),
  );
}

function premiumOwner() {
  const ps = fromChain(amt("SEND per month", "100000", "Price of 30 days in SEND (0 turns SEND off)"), async () => ({ value: (await view("PremiumViewFacet", "premiumConfig")).sendPerMonth }));
  const pe = amt("ETH per month", ethText(0.05), "Price of 30 days in ETH (0 turns ETH off)");
  const pass = chainSelect("Pass collection", "Which collection counts as a premium pass", async () => (await collections()).map((c) => ({ value: c.key, label: c.label })), { emptyText: "No collections yet: launch a drop" });
  return [
    fields(ps, pe),
    actions(doBtn("Set prices", "premiumSetPrices: for new purchases only", () => sendAs("PremiumFacet", "premiumSetPrices", [ps.read(), pe.read()]), { xp: 10, kind: "ghost" })),
    fields(pass),
    actions(
      doBtn("🎟️ Set pass", "premiumSetPass: that collection's NFTs can be locked for free premium", () => sendAs("PremiumFacet", "premiumSetPass", [pass.read()]), { xp: 10, kind: "ghost", check: async () => (pass.read() ? null : "Launch a drop first: it becomes the pass collection.") }),
      doBtn("🏦 Withdraw earned", "premiumWithdrawToTreasury: sends released revenue to the treasury", () => sendAs("PremiumFacet", "premiumWithdrawToTreasury", []), { xp: 10, kind: "ghost" }),
    ),
    live(async () => note(`Premium escrow: ${who(await view("PremiumViewFacet", "premiumEscrow"))}.`)),
  ];
}
