// The Forum (Send Town, module rhCommunity): SendRH.com's community proposals.
//   The floor        pick a hall; its proposals with their status, countdowns
//                    on the chain's clock (24 h to open a draft, 72 h for round
//                    one, 48 h for round two), turnout against the quorum, and
//                    the results once a round closes
//   Your ballot      rhProposalVote(1 yes, 2 no, 3 abstain): final, one per round
//   Your proposal    rhWrite("proposal", { title, body }) stores the words (a
//                    draft's words show only to its author), rhProposalCreate
//                    puts their hash on chain; then open (rhProposalOpen) or
//                    withdraw (rhProposalWithdraw)
//   Settling         anyone may settle a due round (rhProposalResolve, or every
//                    due one in a hall with rhProposalResolveDue); the game
//                    server settles at each deadline too
//   The cast         verified members of the hall cast their own ballots
import { C, timeTravel } from "../../chain.js";
import { CAST, sendAs, view } from "../../game.js";
import { now, refuse } from "../../screens/kit.js";
import { clear, h } from "../../ui.js";
import { countdown, grid, meter, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhRefresh, rhWrite } from "../../sendrh/rh.js";
import { castAccount, castIndexes, ensureSession, identityStrip, live, myId, nameOfPerson, openProfile, people, rhMove, setContext, showPoints, SPACE, spaceOf, views, wordsOf } from "./wall.js";
import { communities, hallName, memberNorm } from "./halls.js";
import { num } from "../../helpers.js";

export const STATUS = { DRAFT: 1, OPEN: 2, ROUND2: 3, PASSED: 4, REJECTED: 5, EXPIRED: 6, WITHDRAWN: 7 };
const STATUS_LABEL = { 1: ["📝 Draft", ""], 2: ["🗳️ Round 1", "green"], 3: ["🗳️ Round 2", "gold"], 4: ["✅ Passed", "green"], 5: ["❌ Rejected", "red"], 6: ["⌛ Expired", ""], 7: ["↩️ Withdrawn", ""] };
const WHY = {
  1: "Never opened within 24 hours",
  2: "Round 1 missed its quorum",
  3: "Round 2 missed its quorum",
  4: "Round 1 had no decisive ballot (only abstentions)",
  5: "Round 2 had no decisive ballot",
  6: "Round 1: fewer than half of the decisive ballots said yes",
  7: "Round 2: fewer than three quarters of the decisive ballots said yes",
  8: "Passed both rounds",
};
const CANT_VOTE = { 1: "Voting isn't running", 2: "You're not a member of this hall", 3: "You have no verified slot here", 4: "You joined after this vote opened", 5: "You already voted this round", 6: "Your account is read-only" };
const CHOICE = { 1: ["Yes", "👍"], 2: ["No", "👎"], 3: ["Abstain", "🤷"] };
const running = (p) => p.status === STATUS.OPEN || p.status === STATUS.ROUND2;

function norm(p) {
  if (!p || p instanceof Error) return null;
  return {
    id: num(p.id), community: num(p.community), author: num(p.author), hash: String(p.textHash).toLowerCase(), status: num(p.status), reason: num(p.reason), round: num(p.round),
    electorate: num(p.electorate), q1: num(p.quorumR1), q2: num(p.quorumR2), ballots: num(p.ballots), r1Shown: Boolean(p.r1Shown), r1: [...p.r1].map(num), r2Shown: Boolean(p.r2Shown), r2: [...p.r2].map(num),
    createdAt: num(p.createdAt), openedAt: num(p.openedAt), endsAt: num(p.endsAt), resolvedAt: num(p.resolvedAt), deadline: num(p.deadline), due: Boolean(p.due), dueStatus: num(p.dueStatus), dueReason: num(p.dueReason),
  };
}

const selKey = "forum.sel";
const getSel = () => Number(sessionStorage.getItem(selKey) || 0);
const setSel = (id) => {
  try {
    sessionStorage.setItem(selKey, String(id));
  } catch {}
};

export default {
  hostWho: 6,
  host: () => "The Forum: where a hall decides things. Put a proposal forward, open it, and its verified members vote in two rounds. A passed proposal is the hall's word on the record.",
  intro: [
    { who: 6, text: "Merlina again. A proposal starts as a draft only you can read. Open it within a day and round one runs for three days: half the decisive ballots must say yes." },
    { who: 6, text: "Then round two runs two more days and needs three quarters. Each ballot is final, and only members who held a verified slot when the vote opened may cast one." },
  ],

  /** The badge: a running vote the player may cast a ballot in now. */
  async ready() {
    if (!RH.ready) return null;
    if (!myId()) await rhRefresh().catch(() => {});
    if (!myId()) return null;
    const cids = [...(await view("RhCommunityViewFacet", "rhCommunitiesOf", [myId()]).catch(() => []))];
    for (const cid of cids) {
      for (const pid of [...(await view("RhCommunityViewFacet", "rhProposalsRunning", [cid]).catch(() => []))]) {
        const [can] = await view("RhCommunityViewFacet", "rhProposalCanVote", [pid, myId()]).catch(() => [false]);
        if (can) return { count: 1, text: "A vote is running in your hall: cast your ballot at The Forum" };
      }
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/wall.css");
    useCss("css/play/halls.css");
    useCss("css/play/forum.css");
    setContext(ctx);
    const picked = ctx.picked?.();
    if (picked && /^\d+$/.test(picked)) setSel(Number(picked));
    const strip = identityStrip(ctx);
    const floor = floorStation(ctx, strip);
    root.append(grid(floor, draftStation(ctx, () => floor.redraw()), rulesStation()));
    let who = myId();
    const off = onRh(() => myId() !== who && ((who = myId()), floor.redraw()));
    rhRefresh().catch(() => {});
    return () => (strip._off?.(), off());
  },
};

// --- the floor: a hall's proposals -----------------------------------------------------------------
function floorStation(ctx, strip) {
  const picker = h("div.row.pl-forum-picker", { role: "radiogroup", "aria-label": "Hall" });
  const list = live(async () => {
    const all = (await communities()).filter((c) => c.live || c.me?.member);
    if (!all.length) return h("div.pl-wall-empty", h("b", "No live hall yet."), h("p.dim", "Proposals happen in live halls. Join one at the Community Halls (the official $SEND hall and the sandbox are live from the start)."), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Walks to the Community Halls", onclick: () => ctx.go("halls") }, "Community Halls →"));
    if (!getSel() || !all.some((c) => c.id === getSel())) setSel((all.find((c) => c.me?.verified && c.live) ?? all.find((c) => c.me?.member) ?? all[0]).id);
    clear(
      picker,
      all.map((c) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(c.id === getSel()), "aria-pressed": String(c.id === getSel()), "data-tip": `${hallName(c)}: ${c.live ? "live" : "not live yet"}${c.me?.verified ? ", you hold a verified slot" : ""}`, onclick: () => (setSel(c.id), list.redraw()) }, `${hallName(c)}${c.me?.verified ? " ✓" : ""}`)),
    );
    const cid = getSel();
    const c = all.find((x) => x.id === cid);
    const [[ids, total], runningIds] = await Promise.all([view("RhCommunityViewFacet", "rhProposalsOf", [cid, 0, 200]), view("RhCommunityViewFacet", "rhProposalsRunning", [cid])]);
    const pids = [...ids].map(num).reverse().slice(0, 25);
    const props = (await views(pids.map((id) => ["RhCommunityViewFacet", "rhProposal", [id]]))).map(norm).filter(Boolean);
    const words = await wordsOf(props.map((p) => p.hash));
    const ps = await people(props.map((p) => p.author));
    const me_ = myId();
    const extra = me_ ? await views(props.flatMap((p) => [["RhCommunityViewFacet", "rhProposalCanVote", [p.id, me_]], ["RhCommunityViewFacet", "rhProposalBallot", [p.id, Math.max(1, p.round || 1), me_]]])) : [];
    const head = h(
      "div.pl-forum-hallhead",
      h("b", hallName(c)),
      h("small.dim", `${num(total)} proposal${num(total) === 1 ? "" : "s"} · ${[...runningIds].length} of 5 votes running · ${c.verified} verified member${c.verified === 1 ? "" : "s"}`),
      c.live ? null : h("span.chip", { "data-tip": "Proposals open only in live halls" }, `⏳ Not live yet (${c.verified} / 10)`),
    );
    if (!props.length) return h("div.stack", head, h("div.pl-wall-empty", h("b", "No proposals here yet."), h("p.dim", c.me?.verified && c.live ? "Put the first one forward below: a title and what you propose." : "A verified member of this live hall can put one forward.")));
    return h("div.stack", head, props.map((p, k) => proposalCard(ctx, p, words.get(p.hash), ps.get(p.author), me_ ? { can: extra[2 * k], ballot: extra[2 * k + 1] } : null, () => list.redraw())));
  });
  const settleAll = verb("Settle due votes", "rhProposalResolveDue(hall): settles every draft and round of this hall whose clock ran out (anyone may; the game server does it at each deadline too)", () => sendAs("RhProposalFacet", "rhProposalResolveDue", [getSel() || 1]), { icon: "⚖️", kind: "ghost", fn: "RhProposalFacet.rhProposalResolveDue", done: "Due votes settled" });
  const castVote = verb("Ask the cast to vote", "Verified cast members who held a slot when the vote opened cast a ballot each from their own wallets (rhProposalVote). Their choices are their own", async () => castBallots(), { icon: "🗳️", kind: "ghost", xp: 5, done: "The cast voted", float: (n) => `+${n} ballots`, floatKind: "info", after: () => list.redraw() });
  const st = station({ icon: "🗣️", title: "The Forum", desc: "A hall's proposals, newest first. Each ballot is final; a running round shows only its turnout, and its split once it closes.", wide: true, glow: true, children: [strip, picker, list], actions: [castVote, settleAll] });
  st.redraw = () => list.redraw();
  return st;
}

function proposalCard(ctx, p, w, author, mine, redraw) {
  const [label, kind] = STATUS_LABEL[p.status] ?? ["?", ""];
  const own = p.author === myId();
  const title = w?.title ?? (w?.deleted ? "🪦 (its words were deleted)" : p.status === STATUS.DRAFT && !own ? "🔒 A draft (only its author can read it until it opens)" : "… (no words on file for this hash)");
  const quorum = p.status === STATUS.ROUND2 ? p.q2 : p.q1;
  const [can, why] = mine?.can && !(mine.can instanceof Error) ? [Boolean(mine.can[0]), num(mine.can[1])] : [false, 0];
  const ballot = mine?.ballot && !(mine.ballot instanceof Error) ? num(mine.ballot) : 0;
  const card = h(`article.pl-forum-prop.is-s${p.status}`);
  const results = (r, shown, round) =>
    shown
      ? h(
          "div.pl-forum-results",
          h("small.dim", `Round ${round}`),
          ...[0, 1, 2].map((i) => meter({ label: `${CHOICE[i + 1][1]} ${CHOICE[i + 1][0]}`, value: r[i], max: Math.max(1, r[0] + r[1] + r[2]), kind: i === 0 ? "green" : i === 1 ? "red" : "ice", text: String(r[i]), tip: `Round ${round}'s final tally` })),
        )
      : null;
  card.append(
    ...[
    h("header.pl-forum-head", h("span.chip" + (kind ? "." + kind : ""), label), h("small.mute", `#${p.id}`), h("button.pl-halls-link", { type: "button", "data-tip": "Opens the author's profile", onclick: () => openProfile(p.author) }, own ? "by you" : `by ${nameOfPerson(author)}`)),
    h("h4.pl-forum-title", title),
    w?.body ? h("p.pl-forum-body", w.body) : null,
    running(p) || p.status === STATUS.DRAFT
      ? h(
          "div.row",
          p.deadline ? countdown(p.deadline, { prefix: p.status === STATUS.DRAFT ? "Open within" : `Round ${p.round || 1} ends in`, ready: p.due ? "⏰ Due: settle it" : "⏰ Time's up", tip: "On the chain's clock: the round (or the draft's 24 hours) ends then", onReady: () => redraw() }) : null,
          running(p) ? h("span.chip", { "data-tip": "Ballots this round, against the quorum the opening froze" }, `🗳️ ${p.ballots} / ${quorum} quorum`) : null,
          running(p) ? h("span.chip", { "data-tip": "Verified slots when the vote opened" }, `👥 ${p.electorate} electorate`) : null,
        )
      : null,
    running(p) ? meter({ label: "Turnout against the quorum", value: p.ballots, max: Math.max(1, quorum), kind: p.ballots >= quorum ? "green" : "gold", text: `${p.ballots} / ${quorum}`, tip: "A running round shows its turnout only; the split shows when it closes" }) : null,
    results(p.r1, p.r1Shown, 1),
    results(p.r2, p.r2Shown, 2),
    p.reason ? h("small.dim", { "data-tip": "The site's reason code, kept on chain" }, WHY[p.reason] ?? `Reason ${p.reason}`) : null,
    p.due && !p.resolvedAt ? h("small.gold", `Due: settling it would make it ${STATUS_LABEL[p.dueStatus]?.[0] ?? "settled"}${p.dueReason ? ` (${WHY[p.dueReason] ?? ""})` : ""}.`) : null,
    ].filter(Boolean),
  );
  const acts = h("div.station-actions.pl-forum-acts");
  if (running(p) && myId()) {
    if (ballot) acts.append(h("span.chip.green", { "data-tip": "Your ballot this round (public on chain, final)" }, `Your ballot: ${CHOICE[ballot][1]} ${CHOICE[ballot][0]}`));
    else if (can) {
      let pick = 0;
      const chips = h("div.row", { role: "radiogroup", "aria-label": "Your ballot" });
      const cast = verb("Cast my ballot", `rhProposalVote(proposal, choice): your final ballot for round ${p.round || 1}. Relayed when signed in`, async () => {
        if (!pick) throw refuse("Pick Yes, No or Abstain first.");
        const r = await rhMove("RhProposalFacet", "rhProposalVote", [p.id, pick]);
        if (!r.logs?.some((l) => l.name === "RhProposalVoted")) throw refuse("Your slot no longer holds the floor: the re-check ended it, so no ballot was cast.");
        showPoints(r, cast);
        return r;
      }, { icon: "🗳️", big: true, kind: "primary", fn: "RhProposalFacet.rhProposalVote", xp: 15, sound: "success", done: "Ballot cast", fx: "stars", after: () => redraw() });
      cast.disabled = true;
      cast.title = "Pick Yes, No or Abstain first";
      const drawChips = () =>
        clear(chips, [1, 2, 3].map((c) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(pick === c), "aria-pressed": String(pick === c), "data-tip": `Choose ${CHOICE[c][0]} (then cast it: ballots are final)`, onclick: () => ((pick = c), (cast.disabled = false), cast.removeAttribute("title"), drawChips()) }, `${CHOICE[c][1]} ${CHOICE[c][0]}`)));
      drawChips();
      acts.append(chips, cast);
    } else acts.append(h("small.dim", CANT_VOTE[why] ?? "You can't vote on this one"));
  }
  if (own && p.status === STATUS.DRAFT) {
    acts.append(
      verb("Open the vote", "rhProposalOpen: opens round 1 (72 hours), freezing the electorate and both quorums. Only its author, still verified. Relayed when signed in", async () => {
        const r = await rhMove("RhProposalFacet", "rhProposalOpen", [p.id]);
        if (!r.logs?.some((l) => l.name === "RhProposalOpened")) throw refuse("Your slot no longer holds the floor, so the vote could not open.");
        return r;
      }, { icon: "📣", big: !running(p), kind: "gold", fn: "RhProposalFacet.rhProposalOpen", xp: 15, done: "The vote is open", fx: "confetti", after: () => redraw() }),
      verb("Withdraw", "rhProposalWithdraw: takes back an unopened draft (its words are deleted). Relayed when signed in", () => rhMove("RhProposalFacet", "rhProposalWithdraw", [p.id]), { icon: "↩️", kind: "ghost", fn: "RhProposalFacet.rhProposalWithdraw", done: "Draft withdrawn", after: () => redraw() }),
    );
  }
  if (p.due && !p.resolvedAt)
    acts.append(verb("Settle it", "rhProposalResolve(proposal): settles a due draft or round (anyone may)", () => sendAs("RhProposalFacet", "rhProposalResolve", [p.id]), { icon: "⚖️", kind: "primary", fn: "RhProposalFacet.rhProposalResolve", done: "Settled", after: () => redraw() }));
  else if (running(p) || p.status === STATUS.DRAFT)
    acts.append(verb("Skip to the deadline", "Practice chain only: the time machine jumps the chain's clock just past this deadline (costs a few 💎 shards). Then settle it", async () => {
      const left = p.deadline - Number(await now());
      return timeTravel(Math.max(60, left + 60));
    }, { icon: "⏩", kind: "ghost", local: true, done: "Time flies", after: () => redraw() }));
  if (acts.childNodes.length) card.append(acts);
  return card;
}

/** The cast who may vote in the hall's running proposals cast a ballot each (mostly yes; Rugger contrarian). */
async function castBallots() {
  const cid = getSel();
  if (!cid) throw refuse("Pick a hall first.");
  const pids = [...(await view("RhCommunityViewFacet", "rhProposalsRunning", [cid]))].map(num);
  if (!pids.length) throw refuse("No vote is running in this hall.");
  let cast = 0;
  for (const pid of pids) {
    for (const i of castIndexes()) {
      const id = await castAccount(i);
      if (!id) continue;
      const [can] = await view("RhCommunityViewFacet", "rhProposalCanVote", [pid, id]);
      if (!can) continue;
      const choice = i === 2 ? 2 : i === 3 ? 3 : 1; // Rugger votes no, Paper Hands abstains
      await sendAs("RhProposalFacet", "rhProposalVote", [pid, choice], { from: C.accounts[i], label: `${CAST[i].emoji} ${CAST[i].name()} votes ${CHOICE[choice][0]}` });
      cast++;
    }
  }
  if (!cast) throw refuse("None of the cast may vote here: they need a verified slot from before the vote opened (rally them at the Community Halls).");
  return cast;
}

// --- put a proposal forward ------------------------------------------------------------------------
function draftStation(ctx, redraw) {
  const title = h("input", { type: "text", maxlength: 160, placeholder: "Make $FROG the hall's mascot", "aria-label": "Title", "data-tip": "4 to 120 characters" });
  const body = h("textarea.pl-wall-input", { rows: 4, maxlength: 2400, placeholder: "What you propose, and why (up to 2,000 characters)", "aria-label": "Proposal", "data-tip": "Up to 2,000 characters. A draft's words show only to you until you open the vote" });
  const count = h("small.mute.pl-wall-count", "0 / 2,000");
  body.addEventListener("input", () => {
    const n = body.value.trim().length;
    count.textContent = `${n.toLocaleString("en-US")} / 2,000`;
    count.classList.toggle("bad", n > 2000);
  });
  // (not in one yet: joining comes first, and the simple card says so: engine/front.js)
  const join = verb("Go to Community Halls", "Opens the Community Halls, where you join your coin's community", () => (ctx.go("halls"), null), { icon: "🏛️", big: true, kind: "primary" });
  join.dataset.first = "halls";
  const where = live(async () => {
    if (!myId()) return h("p.dim", "A Send ID and a verified slot in a live hall let you put proposals forward.");
    const all = (await communities()).filter((c) => c.live && c.me?.verified);
    draft.hidden = !all.length;
    if (!all.length) return h("div.stack", h("div.msg.warn", h("h4", "No verified slot in a live hall"), "Only verified members of a live hall may draft. Join one at the Community Halls (the sandbox is open to everyone)."), h("div.station-actions", join));
    const can = await views(all.map((c) => ["RhCommunityViewFacet", "rhSpaceCanPost", [spaceOf(SPACE.COMMUNITY, c.id), myId()]]));
    return h("label.field", "Hall", h("select.pl-forum-hall", { "aria-label": "Hall", "data-tip": "The live hall the proposal is for (you hold a verified slot there)" }, all.map((c, k) => h("option", { value: String(c.id), selected: c.id === getSel() }, `${hallName(c)}${can[k] === true ? "" : " (re-check: below the floor?)"}`))));
  });
  const draft = verb("Share my idea", "rhWrite(\"proposal\", { title, body }) stores the words (only you can read a draft), then rhProposalCreate(hall, hash) records it on chain. Five drafts a day, one unresolved per member per hall. Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID to propose: the Send ID Office makes one.");
    const sel = where.querySelector(".pl-forum-hall");
    if (!sel) throw refuse("You need a verified slot in a live hall first.");
    const cid = Number(sel.value);
    const t = title.value.trim();
    const b = body.value.trim();
    if (t.length < 4 || t.length > 120) throw refuse("A title is 4 to 120 characters.");
    if (b.length > 2000) throw refuse(`The proposal is at most 2,000 characters (this one is ${b.length}).`);
    const m = memberNorm(await view("RhCommunityViewFacet", "rhCommunityMember", [cid, myId()]));
    if (!m.verified) throw refuse("You need a verified slot in that hall.");
    if (!(await ensureSession())) throw refuse("Sign in to SendRH first (one signature): the words are stored under your Send ID.");
    const w = await rhWrite("proposal", { title: t, body: b }, spaceOf(SPACE.COMMUNITY, cid));
    const r = await rhMove("RhProposalFacet", "rhProposalCreate", [cid, w.hash]);
    if (!r.logs?.some((l) => l.name === "RhProposalCreated")) throw refuse("Your slot no longer holds the floor: the re-check ended it, so no draft was made.");
    setSel(cid);
    title.value = "";
    body.value = "";
    return r;
  }, { icon: "📝", kind: "primary", fn: "RhProposalFacet.rhProposalCreate", xp: 15, done: "Draft saved: open it within 24 hours", after: () => redraw() });
  return station({ icon: "📝", title: "Put a proposal forward", desc: "A title and what you propose. It starts as a draft only you can read; open the vote within 24 hours or it expires.", children: [where, h("label.field", "Title", title), h("label.field", "Proposal", body), count], actions: [draft] });
}

// --- how it works ------------------------------------------------------------------------------------
function rulesStation() {
  const body = live(async () => {
    const n = num(await view("RhCommunityViewFacet", "rhProposalCount", []));
    return h(
      "div.stack",
      stat({ label: "Proposals ever", value: n.toLocaleString("en-US"), icon: "📜", tip: "rhProposalCount: every proposal in every hall" }),
      h(
        "ol.pl-forum-steps",
        h("li", h("b", "📝 Draft"), " only you can read it; open it within ", h("b", "24 hours"), " or it expires."),
        h("li", h("b", "🗳️ Round 1"), " runs ", h("b", "72 hours"), ". Quorum: 20% of the electorate (5 to 50). Passes on to round 2 at ≥ 50% yes of the yes and no ballots."),
        h("li", h("b", "🗳️ Round 2"), " runs ", h("b", "48 hours"), " after round 1 is settled, with fresh ballots. Quorum: 30% (6 to 60). Passes at ≥ 75% yes."),
        h("li", h("b", "✅ Passed"), " is a recorded decision: it executes nothing on chain."),
      ),
      rewards([{ icon: "🔒", text: "Running splits stay hidden; turnout shows" }, { icon: "🗳️", text: "Only members verified when the vote opened" }, { icon: "♻️", text: "A lost slot takes its ballot out" }]),
      h("small.mute", "Every ballot is public in its transaction: the views show only a running round's turnout, as SendRH.com does."),
    );
  });
  return station({ icon: "📜", title: "How a vote works", desc: "Two rounds, frozen electorates, final ballots: the site's rules, on chain.", children: [body] });
}

