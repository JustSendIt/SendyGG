// The Bounty Billboard: put up a reward for the best meme; veSEND picks the
// winner. Pepe the Hodler can't stop posting.
//   Pin a bounty        post a reward in SEND or ETH with a deadline (bountyCreate); Pepe posts too
//   The billboard       every bounty as a poster, its entries as meme cards: enter
//                       (bountySubmit), vote (bountyVote) as yourself or any of the cast,
//                       pay the winner (bountyComplete), take it down (bountyCancel), refund a
//                       stale one (bountyRefundStale); the moderator's emergency and force cancels
//   The meme desk       the rules, your record, the escrow
//   The moderator       the owner's minimum reward per coin (bountySetMinReward)
import { C, NET } from "../../chain.js";
import { CAST, castOf, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { live, refuse, now } from "../../screens/kit.js";
import { ensureSend, ethShortfall } from "../../screens/farms/common.js";
import { burst, flash, floatText, reveal, shake } from "../../engine/juice.js";
import { castPicker, countdown, grid, presets, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";
import { DAY, ETH_ID, RALLY, SEND_ID, amountInput, blockTime, castPowerRow, cname, compact, durLabel, fmt, fmtE, hopVerb, isMe, ownerDesk, phoneTidy, playerIndex, rallyCast, rallyVerb, readWei, relicsOf, runningOf, settledAt, timeVerb, whoName } from "./staking.js";

const HOST = 7;
const STATUS = ["Open", "Won", "Taken down"];
const MEMES = {
  1: "Just Send It. 🚀 (that's the whole meme)",
  2: "Rugger: 'I would never rug.' Also Rugger: 🦹💨",
  3: "Sold at the bottom. Again. 🧻📉",
  4: "Diamond hands don't sell. They lock. 💎🙌",
  5: "Send Farms: grown with integrity, harvested with SEND 🌾",
  6: "Me casting veSEND on River Bend: ✨ wingardium levi-SEND ✨",
  7: "When the LP is burned and you still have 4 years on your lock 🐸🔒",
  0: "POV: you read the whole Solidity file before voting 🤓",
};
const IDEAS = [
  ["Farm stand", "Best meme of Farmer Send selling SEND at the farm stand."],
  ["Diamond hands", "Best meme about locking SEND for four years."],
  ["Rug raid", "Best meme of Rugger getting stopped by the contracts."],
];
const short = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));
const sym = (tok) => (BigInt(tok) === ETH_ID ? "ETH" : "SEND");
const reward = (b) => `${BigInt(b.rewardToken) === ETH_ID ? fmtE(b.reward, 4) : compact(b.reward)} ${sym(b.rewardToken)}`;
const faceOf = (addr) => {
  const i = castOf(addr);
  return i >= 0 ? CAST[i].emoji : "👤";
};

/** Cast members who may enter bounty `id` now (not the poster or the player, not twice, enough veSEND at its snapshot). */
async function entrantsOf(id, b, cfg) {
  const out = [];
  for (const i of [7, 6, 2]) {
    const a = C.accounts[i];
    if (i === playerIndex() || a.toLowerCase() === b.creator.toLowerCase()) continue;
    const [done, p] = await Promise.all([view("BountyViewFacet", "bountyHasSubmitted", [id, a]), view("BountyViewFacet", "bountyPowerOf", [id, a])]);
    if (!done && p >= cfg.minSubmitPower) out.push(i);
  }
  return out;
}
/** Cast members who may vote on bounty `id` now (enough veSEND, not the poster, not an entrant, once each). */
async function crowdOf(id, b, cfg) {
  const out = [];
  for (const i of [4, 5, 1, 3]) {
    const a = C.accounts[i];
    if (i === playerIndex() || a.toLowerCase() === b.creator.toLowerCase()) continue;
    const [done, v, p] = await Promise.all([view("BountyViewFacet", "bountyHasSubmitted", [id, a]), view("BountyViewFacet", "bountyVoteOf", [id, a]), view("BountyViewFacet", "bountyPowerOf", [id, a])]);
    if (!done && !v.voted && p >= cfg.minVotePower) out.push(i);
  }
  return out;
}
const castEnter = async (id, b, cfg) => {
  let last = null;
  for (const i of await entrantsOf(id, b, cfg)) last = await sendAs("BountyFacet", "bountySubmit", [id, MEMES[i]], { from: C.accounts[i], label: `${cname(i)} enters bounty #${id}` });
  if (!last) throw refuse("No one else can enter: they need veSEND from before the bounty went up (rally them, then post a new one), and one entry each.");
  return last;
};
const crowdVote = async (id, b, cfg) => {
  const target = b.topVotes ? b.topSubmission : 0n;
  let last = null;
  for (const i of await crowdOf(id, b, cfg)) last = await sendAs("BountyFacet", "bountyVote", [id, target], { from: C.accounts[i], label: `${cname(i)} votes on bounty #${id}` });
  if (!last) throw refuse("Nobody in the crowd can vote: they need veSEND from before the bounty went up, and one vote each.");
  return last;
};

export default {
  hostWho: HOST,
  host: async () => {
    const n = await view("BountyViewFacet", "bountyCount").catch(() => 0n);
    return n ? "Fresh memes on the board, fren. Vote with your veSEND; the top entry with enough votes takes the whole reward." : "The board's empty! Pin a bounty, I'll be the first to enter. I enter everything. I buy every launch too.";
  },
  intro: [
    { who: HOST, text: "Pepe the Hodler. I hodl, I meme, I enter every bounty. gm." },
    { who: HOST, text: "Pin a reward in SEND or ETH with a deadline. veSEND holders enter memes (5,000 veSEND) and vote for their favorite (10,000 veSEND). The poster can't enter or vote, and entrants can't vote." },
    { act: "point", text: "Two days after the deadline, the poster pays the top meme, if it got 30,000 veSEND of votes from at least 3 voters. Power is read from 50 minutes before the bounty went up, so lock early." },
  ],

  async ready() {
    const [ids, t] = await Promise.all([view("BountyViewFacet", "bountyIdsCreatedBy", [me()]), now()]);
    let n = 0;
    for (const id of [...ids].slice(-5)) {
      const [b, tl] = await Promise.all([view("BountyViewFacet", "bountyAt", [id]), view("BountyViewFacet", "bountyTimeline", [id])]);
      if (Number(b.status) === 0 && t >= Number(tl.creatorCompleteAt) && tl.topQualified) n++;
    }
    return n ? { count: n, text: `${n} of your bounties ${n > 1 ? "have winners" : "has a winner"} to pay at the Bounty Billboard` } : null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the cast's power row
    useCss("css/play/bounty.css");
    const st = { actor: playerIndex() };
    root.append(grid(pin(), billboard(st), desk()), ownerDesk(moderator()));
    phoneTidy(root);
  },
};

// --- pin a bounty ----------------------------------------------------------------------------------
function pin() {
  const st = { tok: SEND_ID, days: 3 };
  const desc = h("textarea.pl-bounty-text", { rows: 2, maxlength: 2000, "aria-label": "The bounty", "data-tip": "What you want made (up to 2,000 bytes)" }, IDEAS[0][1]);
  const amount = amountInput("1000000", "Reward", "The reward for the winning meme, escrowed until it is paid or refunded");
  const opts = h("div.stack");
  const drawOpts = () =>
    clear(
      opts,
      h("div.row", { "data-more": "" }, h("small.pl-bounty-k", "Reward in"), ...[[SEND_ID, "🪙 SEND"], [ETH_ID, "Ξ ETH"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.tok === v), "data-tip": `Pay the winner in ${sym(v)}`, onclick: () => ((st.tok = v), drawOpts()) }, l))),
      h("div.row", { "data-more": "" }, h("small.pl-bounty-k", "Deadline"), ...[1, 2, 3, 7, 14].map((d) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.days === d), "data-tip": `Entries and votes close ${d} day${d > 1 ? "s" : ""} from now`, onclick: () => ((st.days = d), drawOpts()) }, `${d}d`))),
    );
  drawOpts();
  const rules = live(async () => {
    const c = await view("BountyViewFacet", "bountyConfig");
    return h("small.dim", `At least ${compact(c.minRewardSend)} SEND or ${fmtE(c.minRewardEth, 4)} ETH; deadlines ${durLabel(Number(c.minDeadline))} to ${durLabel(Number(c.maxDeadline))} (bountyConfig).`);
  });
  const pinVerb = (big) =>
    verb("Post the reward", "bountyCreate(description, deadline, token, reward): escrows the reward (SEND topped up from your wallet, ETH sent from it if your vault is short)", async () => {
        const text = desc.value.trim();
        if (!text) throw refuse("Say what the bounty is for.");
        const a = readWei(amount, "Reward");
        const t = await now();
        if (st.tok === SEND_ID) await ensureSend(a);
        return sendAs("BountyFacet", "bountyCreate", [text, BigInt(t + st.days * DAY + 60), st.tok, a], { value: st.tok === ETH_ID ? await ethShortfall(a) : 0n, label: "Pin a bounty to the billboard" });
      }, {
        icon: "📌", big, kind: big ? "primary" : "ghost", step: big ? "f-bounty" : null, fn: "BountyFacet.bountyCreate", xp: 30, sound: "stamp", done: "Bounty pinned",
        after: (r, b) => {
          const e = r?.logs?.find((l) => l.name === "BountyCreated")?.args;
          burst(b, { kind: "confetti", count: 18 });
          if (e) floatText(b, `Bounty #${e.id}: ${compact(e.reward)} ${sym(e.rewardToken)}`, { kind: "info", big: true });
        },
      });
  // The Billboard's main verb, picked from the chain so it can succeed now and moves your bounty along.
  const lead = live(async () => {
    const big = { big: true, kind: "gold", step: "f-bounty" };
    const [t, cfg, mine] = await Promise.all([now(), view("BountyViewFacet", "bountyConfig"), view("BountyViewFacet", "bountyIdsCreatedBy", [me()])]);
    for (const id of [...mine].reverse().slice(0, 4)) {
      const [b, tl] = await Promise.all([view("BountyViewFacet", "bountyAt", [id]), view("BountyViewFacet", "bountyTimeline", [id])]);
      if (Number(b.status) !== 0) continue;
      if (t > Number(b.deadline)) {
        if (!tl.topQualified) continue;
        if (t >= Number(tl.creatorCompleteAt))
          return [verb(`Pay the winner of #${id}`, `bountyComplete(${id}): pays the top meme its ${BigInt(b.rewardToken) === ETH_ID ? fmtE(b.reward, 4) : fmt(b.reward)} ${sym(b.rewardToken)}`, () => sendAs("BountyFacet", "bountyComplete", [id], { label: `Pay the winner of bounty #${id}` }), { icon: "🏆", ...big, fn: "BountyFacet.bountyComplete", xp: 40, sound: "victory-hit", done: "Winner paid", win: true, fx: "confetti", fxCount: 40 }), pinVerb(false)];
        return [hopVerb(`Skip to payday for #${id}`, "Time machine: jumps to 2 days after the deadline, when you, the poster, may pay the winner", async () => Number(tl.creatorCompleteAt), { pad: 5, ...big, done: "Payday" }), pinVerb(false)];
      }
      if (!Number(b.submissionCount)) {
        if ((await entrantsOf(id, b, cfg)).length) return [verb(`The cast enter #${id}`, `Pepe, Merlina and Rugger each call bountySubmit(${id}) with a meme of their own, if they may`, () => castEnter(id, b, cfg), { icon: "🎭", ...big, fn: "BountyFacet.bountySubmit", xp: 15, sound: "plant", done: "The cast entered", fx: "confetti", fxCount: 20 }), pinVerb(false)];
        continue;
      }
      if (!tl.topQualified) {
        if ((await crowdOf(id, b, cfg)).length) return [verb(`The crowd votes on #${id}`, `Diamond Dave, Farmer Send, Sendy and Paper Hands each call bountyVote(${id}) for the leading meme, if they may`, () => crowdVote(id, b, cfg), { icon: "📣", ...big, fn: "BountyFacet.bountyVote", xp: 15, quest: "vote", sound: "stamp", done: "The crowd voted", fx: "hearts", fxCount: 24 }), pinVerb(false)];
        continue;
      }
      return [hopVerb(`Skip to #${id}'s deadline`, "Time machine: a meme already qualifies; jumps past the deadline so the payday clock starts", async () => Number(b.deadline), { pad: 5, ...big, done: "Entries closed" }), pinVerb(false)];
    }
    // No bounty of yours is waiting on anything. A new one needs entrants and voters whose veSEND predates it by 50 minutes.
    const bt = await blockTime();
    const cast = CAST.map((_, i) => i).filter((i) => i !== playerIndex());
    const [nowP, snapP] = await Promise.all([Promise.all(cast.map((i) => view("StakingViewFacet", "stakeVotingPower", [C.accounts[i]]))), Promise.all(cast.map((i) => view("StakingViewFacet", "stakeVotingPowerAt", [C.accounts[i], BigInt(bt - Number(cfg.snapshotLookback))]).catch(() => 0n)))]);
    const enough = (list) => list.filter((p) => p >= cfg.minVotePower).length;
    if (enough(snapP) < 4) {
      if (enough(nowP) >= 4) return [hopVerb("Let the cast's locks settle", "Time machine: a bounty reads veSEND from 50 minutes before it goes up, and the cast locked just now. Skips an hour.", async () => (NET.timeMachine ? (await blockTime()) + 3600 : settledAt(cast.filter((i, k) => nowP[k] >= cfg.minVotePower), 4, cfg.snapshotLookback)), { pad: 0, ...big, done: "An hour later", wait: "The cast's new veSEND counts in", tip: "A bounty reads veSEND from 50 minutes before it goes up (stakeVotingPowerAt): pin it once this runs out, so the cast can enter and vote" }), pinVerb(false)];
      const idle = [];
      for (const [i] of RALLY) if (i !== playerIndex() && !runningOf(await relicsOf(C.accounts[i])).length) idle.push(i);
      if (idle.length) return [verb("Get voters first", "stakeLock, sent by each of the cast with no running lock, from their own SEND: a bounty needs an entrant and three voters with veSEND (5,000 to enter, 10,000 to vote)", () => rallyCast(), { icon: "📯", ...big, fn: "StakingFacet.stakeLock", xp: 20, sound: "powerup", fx: "magic", done: "The cast locked up" }), pinVerb(false)];
    }
    return pinVerb(true);
  }, "div.pl-staking-lead");
  return station({
    icon: "📌",
    title: "Pin a bounty",
    desc: "Put up a reward for the best meme. It sits in escrow until the winner is paid, or comes back to you if nobody qualifies.",
    wide: true,
    glow: true,
    children: [
      h("div.pl-bounty-pin", h("div.stack", h("label.field", "The bounty", desc), h("div.presets", IDEAS.map(([l, t]) => h("button.chip.btnlike", { type: "button", "data-tip": `Write: ${t}`, onclick: () => (desc.value = t) }, l)))), h("div.stack", h("label.field", "Reward", amount), presets(amount, [["10K", "10000"], ["1M", "1000000"], ["5M", "5000000"]]), opts)),
      rules,
    ],
    actions: [
      lead,
      verb("Pepe pins one", "Pepe calls bountyCreate from his own account: 500,000 SEND for the best diamond-hands meme, 3 days (he can't enter his own, so you can)", async () => {
        const from = C.accounts[HOST];
        const a = 500_000n * 10n ** 18n;
        await ensureSend(a, from);
        const t = await now();
        return sendAs("BountyFacet", "bountyCreate", [IDEAS[1][1], BigInt(t + 3 * DAY + 60), SEND_ID, a], { from, label: `${cname(HOST)} pins a bounty` });
      }, { icon: "🐸", kind: "ghost", xp: 10, sound: "stamp", done: "Pepe pinned a bounty", fx: "confetti", fxCount: 12 }),
    ],
  });
}

// --- the billboard ------------------------------------------------------------------------------------
function billboard(st) {
  const content = h("input", { value: MEMES[0], maxlength: 2000, "aria-label": "Your meme", "data-tip": "Your entry: text, an IPFS hash or a link (up to 2,000 bytes)" });
  const body = live(async () => {
    const [n, t, cfg] = await Promise.all([view("BountyViewFacet", "bountyCount"), now(), view("BountyViewFacet", "bountyConfig")]);
    if (!n) return h("div.pl-bounty-empty", h("span", { "aria-hidden": "true" }, "🪧"), h("p", "Nothing pinned yet. Post the first bounty, or ask Pepe."));
    const ids = [];
    for (let id = n - 1n; id >= 0n && ids.length < 4; id--) ids.push(id);
    return h("div.pl-bounty-board", await Promise.all(ids.map((id) => poster(id, t, cfg, st, content))));
  });
  return station({
    icon: "🪧",
    title: "The billboard",
    desc: "Every bounty, with its memes. Act as yourself or as any of the cast: each enters and votes from their own veSEND.",
    wide: true,
    children: [say(HOST, "Vote for the funniest one. Unless it's Rugger's. Ok, even if it's Rugger's."), castPowerRow(), h("small.pl-bounty-k", "Who acts"), castPicker({ value: st.actor, onPick: (i) => ((st.actor = i), body.redraw()), label: "Who acts" }), h("label.field", "Your meme", content), body],
    actions: [rallyVerb("Bounty power is read from 50 minutes before a bounty went up, so rally before posting."), timeVerb(DAY, "+1 day")],
  });
}

async function poster(id, t, cfg, st, content) {
  const [b, tl, subs] = await Promise.all([view("BountyViewFacet", "bountyAt", [id]), view("BountyViewFacet", "bountyTimeline", [id]), view("BountyViewFacet", "bountySubmissions", [id])]);
  const s = Number(b.status);
  const actor = C.accounts[st.actor];
  const [power, entered, vote] = await Promise.all([view("BountyViewFacet", "bountyPowerOf", [id, actor]), view("BountyViewFacet", "bountyHasSubmitted", [id, actor]), view("BountyViewFacet", "bountyVoteOf", [id, actor])]);
  const open = s === 0 && t <= Number(b.deadline);
  const who = cname(st.actor);
  const card = h(`article.pl-bounty-poster.st-${s}`);
  const memes = [...subs].map((m, k) =>
    h(
      `div.pl-bounty-meme${BigInt(k) === b.topSubmission && b.topVotes ? ".top" : ""}${s === 1 && BigInt(k) === b.winningSubmission ? ".won" : ""}`,
      { style: { "--tilt": `${((k * 37) % 7) - 3}deg` } },
      h("span.pl-bounty-pin-dot", { "aria-hidden": "true" }),
      h("p.pl-bounty-caption", short(m.content, 140)),
      h("div.pl-bounty-by", h("span", { "aria-hidden": "true" }, faceOf(m.submitter)), h("small", `#${k} by ${whoName(m.submitter)}`)),
      h("div.pl-bounty-votes", { "data-tip": `${fmt(m.votes)} veSEND from ${m.voters} voter${m.voters === 1n ? "" : "s"}` }, h("i", { style: { width: `${b.totalVotes ? Number((m.votes * 10000n) / b.totalVotes) / 100 : 0}%` } })),
      h("small.pl-bounty-vn", `${compact(m.votes)} veSEND · ${m.voters} voter${m.voters === 1n ? "" : "s"}`),
      open
        ? verb("Vote", `bountyVote(${id}, ${k}): ${who} votes for this meme with their veSEND (at least ${compact(cfg.minVotePower)}; not the poster or an entrant)`, () => sendAs("BountyFacet", "bountyVote", [id, BigInt(k)], { from: actor, label: `${who} votes on bounty #${id}` }), {
            icon: "👍", kind: "ghost", fn: "BountyFacet.bountyVote", xp: 20, quest: "vote", sound: "stamp", done: `${who} voted`,
            after: (r, btn) => {
              const e = r?.logs?.find((l) => l.name === "BountyVoted")?.args;
              if (e) floatText(btn, `+${compact(e.power)}`, { kind: "gain", big: true });
              burst(btn, { kind: "hearts", count: 14 });
            },
          })
        : null,
    ),
  );
  const btns = [];
  const mod = [];
  if (open) {
    btns.push(
      verb("Enter a meme", `bountySubmit(${id}, content): ${who} enters the meme typed above (needs ${compact(cfg.minSubmitPower)} veSEND; not the poster; one entry each)`, () => {
        const text = content.value.trim();
        if (!text) throw refuse("Type a meme first.");
        return sendAs("BountyFacet", "bountySubmit", [id, text], { from: actor, label: `${who} enters bounty #${id}` });
      }, { icon: "✍️", fn: "BountyFacet.bountySubmit", xp: 25, sound: "plant", done: `${who} entered`, fx: "confetti", fxCount: 14 }),
      verb("The cast enter", `Pepe, Merlina and Rugger each call bountySubmit(${id}) with a meme of their own, if they may (not the poster, not twice, enough veSEND)`, () => castEnter(id, b, cfg), { icon: "🎭", kind: "ghost", fn: "BountyFacet.bountySubmit", xp: 15, sound: "plant", done: "The cast entered" }),
      subs.length
        ? verb("The crowd votes", `Diamond Dave, Farmer Send, Sendy and Paper Hands each call bountyVote(${id}) for the leading meme, if they may (enough veSEND, not the poster, not an entrant, once each)`, () => crowdVote(id, b, cfg), { icon: "📣", kind: "gold", fn: "BountyFacet.bountyVote", xp: 15, quest: "vote", sound: "stamp", done: "The crowd voted", fx: "hearts", fxCount: 24 })
        : null,
    );
  }
  if (s === 0 && !open) {
    btns.push(
      verb("Pay the winner", `bountyComplete(${id}): pays the top meme. The poster may from 2 days after the deadline, anyone from 32 days; the top meme needs ${compact(cfg.minCompletionVotes)} veSEND from ${cfg.minUniqueVoters} voters.`, () => sendAs("BountyFacet", "bountyComplete", [id], { label: `Pay the winner of bounty #${id}` }), {
        icon: "🏆", kind: "gold", fn: "BountyFacet.bountyComplete", xp: 40, sound: "victory-hit", done: "Winner paid", win: true,
        after: async (r) => {
          const e = r?.logs?.find((l) => l.name === "BountyCompleted")?.args;
          flash("rgba(255,179,64,.35)", 420);
          if (e) await reveal({ title: "Meme of the week", subtitle: short(subs[Number(e.submission)]?.content ?? "", 80), icon: faceOf(e.winner), rarity: "legendary", note: `${whoName(e.winner)} wins ${BigInt(b.rewardToken) === ETH_ID ? fmtE(e.reward, 4) : fmt(e.reward)} ${sym(b.rewardToken)}.` });
        },
      }),
      verb("Refund (no winner)", `bountyRefundStale(${id}): anyone, from 32 days after the deadline, if no meme qualified; the reward goes back to the poster`, () => sendAs("BountyFacet", "bountyRefundStale", [id], { label: `Refund bounty #${id}` }), { icon: "↩️", kind: "ghost", fn: "BountyFacet.bountyRefundStale", xp: 10, done: "Bounty refunded" }),
    );
  }
  if (s === 0) {
    btns.push(verb("Take it down", `bountyCancel(${id}): the poster or the owner, before the deadline, with no entries, from 24 hours after posting`, () => sendAs("BountyFacet", "bountyCancel", [id], { label: `Take down bounty #${id}` }), { icon: "✖", kind: "ghost", fn: "BountyFacet.bountyCancel", xp: 10, done: "Bounty taken down", after: (r, btn) => shake(card, 6, 300) }));
    mod.push(
      verb("Emergency takedown", `bountyEmergencyCancel(${id}): the owner, any time, if it has no entries; the poster is refunded. Only the owner may.`, () => sendAs("BountyFacet", "bountyEmergencyCancel", [id], { label: `Emergency takedown of bounty #${id}` }), { icon: "🛑", kind: "danger", fn: "BountyFacet.bountyEmergencyCancel", xp: 10, done: "Taken down" }),
      verb("Force takedown", `bountyForceCancel(${id}): the owner, from 7 days after the deadline, if no meme has a clear win. Only the owner may.`, () => sendAs("BountyFacet", "bountyForceCancel", [id], { label: `Force takedown of bounty #${id}` }), { icon: "🛑", kind: "danger", fn: "BountyFacet.bountyForceCancel", xp: 10, done: "Taken down" }),
    );
  }
  return clear(
    card,
    h(
      "div.pl-bounty-head",
      h("div.stack", h("b.pl-bounty-title.display", `Bounty #${id}`), h("p.pl-bounty-desc", short(b.description, 140)), h("small.pl-bounty-poster-by", `Posted by ${whoName(b.creator)}`)),
      h("div.pl-bounty-prize", { "data-tip": "The reward, held in escrow" }, h("small", s === 1 ? "Paid" : "Reward"), h("b.display", reward(b))),
    ),
    h(
      "div.row",
      h(`span.pl-bounty-status.st-${s}`, s === 1 ? `🏆 Won by ${whoName(b.winner)}` : STATUS[s]),
      open ? countdown(Number(b.deadline), { prefix: "Closes in", ready: "Closed", tip: "Entries and votes close then", onReady: () => floatText(card, "Voting closed!", { kind: "info" }) }) : null,
      open && Number(tl.freezeStartsAt) > t ? countdown(Number(tl.freezeStartsAt), { prefix: "Last-day freeze in", ready: "Freeze on", tip: "In the last 24 h an established leader can no longer be overtaken" }) : null,
      s === 0 && !open ? (Number(tl.creatorCompleteAt) > t ? countdown(Number(tl.creatorCompleteAt), { prefix: "Payday in", ready: "Payday!", tip: "The poster may pay the winner then (2 days after the deadline)" }) : h("span.chip.green", { "data-tip": "The poster may pay the winner now" }, "Payday!")) : null,
      s === 0 ? h(`span.chip${tl.topQualified ? ".green" : ""}`, { "data-tip": `The top meme needs ${compact(cfg.minCompletionVotes)} veSEND from ${cfg.minUniqueVoters} voters (bountyTimeline.topQualified)` }, tl.topQualified ? "✅ A winner qualifies" : "⏳ No winner yet") : null,
    ),
    h("small.pl-bounty-me", `${who}: ${compact(power)} veSEND here${entered ? ", has entered" : ""}${vote.voted ? `, voted for #${vote.submission}` : ""}${isMe(b.creator) && st.actor === playerIndex() ? ", posted it" : ""} (bountyPowerOf, bountyHasSubmitted, bountyVoteOf)`),
    memes.length ? h("div.pl-bounty-memes", memes) : h("p.pl-bounty-none", open ? "No memes yet. Be the first." : "Nobody entered."),
    btns.length ? h("div.station-actions", btns) : null,
    mod.length ? h("details.pl-bounty-mod", h("summary", { "data-tip": "The owner's takedowns for this bounty" }, "Moderator"), h("div.station-actions", mod)) : null,
  );
}

// --- the meme desk: rules and records -----------------------------------------------------------------
function desk() {
  const body = live(async () => {
    const [c, s, esc, n, mineC, mineE, mineV] = await Promise.all([view("BountyViewFacet", "bountyConfig"), view("BountyViewFacet", "bountyStats"), view("BountyViewFacet", "bountyEscrow"), view("BountyViewFacet", "bountyCount"), view("BountyViewFacet", "bountyIdsCreatedBy", [me()]), view("BountyViewFacet", "bountyIdsEnteredBy", [me()]), view("BountyViewFacet", "bountyIdsVotedBy", [me()])]);
    const first = n ? await view("BountyViewFacet", "bountySubmissions", [n - 1n]) : [];
    const lead = first.length ? await view("BountyViewFacet", "bountySubmissionAt", [n - 1n, 0n]) : null;
    return h(
      "div.stack",
      rewards([
        { icon: "✍️", text: `Enter: ${compact(c.minSubmitPower)} veSEND`, kind: "ice" },
        { icon: "👍", text: `Vote: ${compact(c.minVotePower)} veSEND`, kind: "ice" },
        { icon: "🏆", text: `Win: ${compact(c.minCompletionVotes)} from ${c.minUniqueVoters} voters`, kind: "green" },
        { icon: "⏳", text: `Payday ${durLabel(Number(c.disputePeriod))} after the deadline` },
        { icon: "📸", text: `Power read ${Math.round(Number(c.snapshotLookback) / 60)} min before posting` },
      ]),
      h("small.dim", `${s.bounties} bounties; in escrow ${compact(s.escrowedSend)} SEND + ${fmtE(s.escrowedEth, 4)} ETH at ${whoName(esc)}; paid out ${compact(s.paidOutSend)} SEND + ${fmtE(s.paidOutEth, 4)} ETH; refunded ${compact(s.refundedSend)} SEND (bountyStats, bountyEscrow). You posted ${mineC.length}, entered ${mineE.length} and voted on ${mineV.length} (bountyIdsCreatedBy, bountyIdsEnteredBy, bountyIdsVotedBy).${lead ? ` The newest bounty's first meme came ${new Date(Number(lead.submittedAt) * 1000).toLocaleString("en-US")} (bountySubmissionAt).` : ""}`),
    );
  });
  return station({
    icon: "🗂️",
    title: "The meme desk",
    desc: "The Billboard's rules, as the contract fixes them, and your record.",
    children: [body],
    actions: [
      hopVerb("To the deadline", "Time machine: jumps just past the newest open bounty's deadline", async () => {
        const n = await view("BountyViewFacet", "bountyCount");
        for (let id = n - 1n; id >= 0n; id--) {
          const b = await view("BountyViewFacet", "bountyAt", [id]);
          if (Number(b.status) === 0) return Number(b.deadline);
        }
        return 0;
      }, { pad: 5, done: "Entries closed" }),
      hopVerb("To payday", "Time machine: jumps to when the newest open bounty's poster may pay the winner", async () => {
        const n = await view("BountyViewFacet", "bountyCount");
        for (let id = n - 1n; id >= 0n; id--) {
          const b = await view("BountyViewFacet", "bountyAt", [id]);
          if (Number(b.status) === 0) return Number((await view("BountyViewFacet", "bountyTimeline", [id])).creatorCompleteAt);
        }
        return 0;
      }, { pad: 5, done: "Payday" }),
    ],
  });
}

// --- the moderator: the owner's minimum ------------------------------------------------------------------
function moderator() {
  let tok = SEND_ID;
  const min = amountInput("10000", "Minimum reward", "The smallest reward for new bounties in this coin (SEND up to 10,000,000; ETH up to 1)");
  const sel = h("select", { "aria-label": "Coin", "data-tip": "Which coin's minimum to set" }, h("option", { value: "2" }, "SEND"), h("option", { value: "1" }, "ETH"));
  sel.addEventListener("change", () => (tok = BigInt(sel.value)));
  return station({
    icon: "🛡️",
    title: "The moderator's booth",
    desc: "The owner sets the smallest reward a bounty may offer, and can take bounties down (see each poster's Moderator panel). Anyone else is refused by the contract.",
    children: [h("div.pl-bounty-two", h("label.field", "Coin", sel), h("label.field", "Minimum reward", min))],
    actions: [verb("Set the minimum", "bountySetMinReward(token, minReward). Only the owner may.", () => sendAs("BountyFacet", "bountySetMinReward", [tok, readWei(min, "Minimum reward")]), { icon: "📏", kind: "ghost", fn: "BountyFacet.bountySetMinReward", xp: 10, done: "Minimum set" })],
  });
}
