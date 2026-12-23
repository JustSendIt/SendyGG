// The Sequencer Beacon: a radio mast on the Frontier that tells the realm
// whether Robinhood Chain's sequencer is up. Attesters post "down" when it
// stops and "up" when it is back; after every comeback the beacon glows amber
// for a grace period, and anything priced off the chain (the Credit Union's
// borrowing and liquidations) waits until it turns green. Sendy keeps the mast.
//   The mast            the lamp, the big switch, the grace countdown
//   The gate            what other buildings ask (sequencerIsUp / sequencerRequireUp)
//   The log book        every posted change
//   The radio crew      who may post, and Rugger faking an all-clear
//   Owner's desk        name attesters, set the grace period
import { C, NET, call, timeTravel } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, isOwner, live, refuse, span } from "../../screens/kit.js";
import { hasModule, now, tryView } from "../../screens/farms/common.js";
import { burst, flash, floatText, shake } from "../../engine/juice.js";
import { castPicker, countdown, grid, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";

const SENDY = 1;
const RUGGER = 2;
const REASON = ["Up and settled", "Down", "Back up, waiting out the grace"];
const st = { chat: null, pick: SENDY, go: null };
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const castIndex = (a) => C.accounts.findIndex((x) => x.toLowerCase() === String(a).toLowerCase());
const nameOfAddr = (a) => (CAST[castIndex(a)] ? nm(castIndex(a)) : `${String(a).slice(0, 8)}…`); // the practice chain has more accounts than the cast
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-sequencer-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const when = (ts) => new Date(Number(ts) * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The beacon now, and whether the player may post. */
async function beacon() {
  const [s, mine, t] = await Promise.all([view("SequencerViewFacet", "sequencerStatus"), view("SequencerViewFacet", "sequencerIsAttester", [me()]), now()]);
  const mood = s.down ? "down" : s.ok ? "up" : "grace";
  return { s, mine, t, mood };
}

export default {
  hostWho: "sendy",
  host: async () => {
    const b = await beacon().catch(() => null);
    if (!b) return "The mast is still dark.";
    return b.mood === "up" ? "Green light: the sequencer is up and has been for a while. Prices on the chain can be trusted." : b.mood === "down" ? "Red light! The beacon says the sequencer is down. Nothing priced off the chain should move." : "Amber: the sequencer came back, but the pools still show yesterday's prices. Everyone waits out the grace.";
  },
  intro: [
    { who: "sendy", text: "This is the Sequencer Beacon. Robinhood Chain runs on one sequencer, the machine that puts transactions in order. When it stops, the chain stops." },
    { who: "sendy", text: "Nobody on chain can see an outage, so attesters the owner trusts post it here: “down” when it stops, “up” when it's back." },
    { who: "sendy", text: "After a comeback the pools still show the old prices for a while. So the beacon glows amber for a grace period, and the Credit Union's liquidations wait until it turns green." },
  ],

  async ready() {
    const b = await beacon().catch(() => null);
    return b && b.mine && b.mood === "down" ? { count: 1, text: "The beacon shows an outage: post the all-clear once the sequencer is back" } : null;
  },

  play(root, ctx) {
    useCss("css/play/sequencer.css");
    st.go = ctx?.go ?? null;
    st.chat = h("div.pl-sequencer-chat", { "aria-live": "polite" });
    root.append(grid(mast(), gate(), logBook(), crew(), fold("👑 Owner's desk", "name attesters, set the grace period", "Settings only the diamond's owner can change; anyone else is refused", desk())));
  },
};

// --- the mast: the lamp and the big switch ----------------------------------------------------------
function mast() {
  const tower = h("div.pl-sequencer-tower", h("div.pl-sequencer-waves", { "aria-hidden": "true" }, h("i"), h("i"), h("i")), h("div.pl-sequencer-lamp", { "aria-hidden": "true" }), h("div.pl-sequencer-pole", { "aria-hidden": "true" }), h("div.pl-sequencer-hill", { "aria-hidden": "true" }));
  const lit = (mood) => {
    tower.classList.remove("is-up", "is-down", "is-grace");
    tower.classList.add(`is-${mood}`);
  };
  const body = live(async () => {
    const { s, mine, t, mood } = await beacon();
    lit(mood);
    const readyAt = Number(s.readyAt);
    return h(
      "div.stack",
      h("div.pl-sequencer-sign", { role: "status", "data-tip": "sequencerStatus: what the beacon shows right now" }, mood === "up" ? "🟢 Sequencer up" : mood === "down" ? "🔴 Sequencer down" : "🟠 Back up: grace period"),
      h(
        "div.pl-sequencer-stats",
        stat({ label: "Round", value: String(s.round), icon: "📻", tip: "Every posted change is a new round; round 1 is the beacon's first light" }),
        stat({ label: mood === "down" ? "Down since" : "Up since", value: when(s.changedAt), icon: "🕰️", tip: "When the current status was posted (chain time)" }),
        stat({ label: "Grace period", value: span(Number(s.gracePeriod)), icon: "⏳", kind: "gold", tip: "How long readers wait after the sequencer comes back up (the owner sets it)" }),
        stat({ label: "Attesters", value: String(s.attesterCount), icon: "🎙️", tip: "Accounts the owner trusts to post the status" }),
      ),
      mood === "grace" ? h("div.row", clock(readyAt, t, { prefix: "Prices trusted again in", ready: "🟢 Settled", tip: "readyAt: the status's time plus the grace period, on the chain's clock", onReady: () => chat("sendy", "Green! The grace period is over: the Credit Union can price loans again.") })) : null,
      mood === "grace" && NET.testnet ? h("small.mute", { "data-tip": "The testnet runs on real time: every wait here is a real one" }, "The grace period runs on the chain's real clock. Until it is over the Credit Union waits; you can still lend there, or ask the beacon from the gate.") : null,
      h("div.station-actions", mainVerb(mine, s.down), mood === "grace" ? skipVerb(readyAt - t) : null),
    );
  });
  return station({
    icon: "📡",
    title: "The mast",
    desc: "Green: the sequencer is up and settled. Red: an attester posted an outage. Amber: it came back less than one grace period ago, so the pools may still show stale prices.",
    wide: true,
    glow: true,
    children: [h("div.pl-sequencer-scene", tower, body), st.chat],
  });
}

/** The big switch: post the opposite of what the beacon shows, or get onto the crew first. */
function mainVerb(mine, down) {
  if (mine) {
    return down
      ? verb("Post: the sequencer is back", "sequencerPost(false): posts that the sequencer is up again. The grace period starts now: readers keep waiting until it is over.", () => sendAs("SequencerFacet", "sequencerPost", [false], { label: "Post: sequencer up" }), {
          icon: "🟢", big: true, fn: "SequencerFacet.sequencerPost", xp: 25, sound: "beam", done: "All-clear posted",
          after: (r, b) => {
            const e = eventOf(r, "SequencerStatusPosted");
            flash("rgba(255,179,64,.3)", 380);
            burst(document.querySelector(".pl-sequencer-lamp") ?? b, { kind: "sparks", count: 30 });
            if (e) floatText(b, `Round ${e.round}: up`, { kind: "gain" });
            chat("sendy", "Back on the air. Amber for now: the pools need time to catch up before anyone trusts their prices.");
          },
        })
      : verb("Post an outage", `sequencerPost(true): posts that the sequencer is down. Until an attester posts it back up, and the grace period after that has passed, the Credit Union refuses new loans and liquidations${NET.testnet ? " (for every player: the testnet world is shared)" : ""}.`, () => sendAs("SequencerFacet", "sequencerPost", [true], { label: "Post: sequencer down" }), {
          icon: "🔴", big: true, fn: "SequencerFacet.sequencerPost", xp: 25, sound: "crash", done: "Outage posted",
          after: (r, b) => {
            const e = eventOf(r, "SequencerStatusPosted");
            flash("rgba(255,64,64,.3)", 420);
            shake(document.querySelector(".pl-sequencer-tower") ?? b, 6, 360);
            if (e) floatText(b, `Round ${e.round}: down`, { kind: "loss" });
            chat("sendy", hasModule("lending") ? "Mayday! Every loan at the Credit Union is frozen: no new borrowing, no liquidations, until we're back and settled." : "Mayday! Everything priced off the chain holds still until we're back and settled.");
          },
        });
  }
  if (isOwner())
    return verb("Join the radio crew", "sequencerSetAttester(you, true): as the diamond's owner, name yourself an attester so you can post the status", () => sendAs("SequencerFacet", "sequencerSetAttester", [me(), true], { label: "Name yourself an attester" }), { icon: "🎙️", big: true, fn: "SequencerFacet.sequencerSetAttester", xp: 15, sound: "beam", done: "You're on the crew" });
  return verb("Is the network up?", "sequencerIsUp: asks whether the sequencer is up and past its grace period (only attesters may post, and only the owner names them)", async () => {
    const [ok, reason] = await view("SequencerFacet", "sequencerIsUp");
    chat("sendy", ok ? "Green: all clear." : `Not yet: ${REASON[Number(reason)] ?? "unknown"}.`);
    return true;
  }, { icon: "📻", big: true, kind: "primary", fn: "SequencerFacet.sequencerIsUp", xp: 5, done: "The beacon answered" });
}

function skipVerb(left) {
  return verb("Wait it out ⏩", `Time machine: moves your chain's clock ${span(Math.max(1, left))} forward, to the end of the grace period (no transaction)`, async () => (await timeTravel(Math.max(1, left) + 1), true), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "The grace period is over", local: true });
}

// --- the gate: what other buildings ask ---------------------------------------------------------------
function gate() {
  const body = live(async () => {
    const [[ok, reason, readyAt], feed, t] = await Promise.all([view("SequencerFacet", "sequencerIsUp"), view("SequencerViewFacet", "sequencerLatestRoundData"), now()]);
    const credit = hasModule("lending") ? await tryView("LendingViewFacet", "lendingSequencerGate") : null;
    const demand = ok
      ? verb("Demand a yes", "sequencerRequireUp: the strict version other modules call; it returns quietly when the sequencer is up and settled, and reverts otherwise", async () => (await view("SequencerFacet", "sequencerRequireUp"), true), { icon: "✅", kind: "ghost", fn: "SequencerFacet.sequencerRequireUp", xp: 8, done: "The beacon says: go" })
      : verb("Demand a yes", "sequencerRequireUp: the strict version other modules call. Right now it reverts (SequencerDown or SequencerInGrace): that refusal is exactly what stops a loan being priced off stale state.", async () => (await view("SequencerFacet", "sequencerRequireUp"), true), { icon: "⛔", kind: "ghost", fn: "SequencerFacet.sequencerRequireUp", xp: 8, expectRevert: true, revertText: "The beacon says wait" });
    return h(
      "div.stack",
      rewards([
        { icon: ok ? "🟢" : "🟠", text: `sequencerIsUp: ${ok ? "yes" : "not yet"} (${REASON[Number(reason)] ?? reason})`, kind: ok ? "green" : "" },
        Number(readyAt) && !ok ? { icon: "⏳", text: `ready ${Number(readyAt) > t ? `in ${span(Number(readyAt) - t)}` : "now"}` } : null,
      ]),
      h("div.pl-sequencer-feed", { "data-tip": "sequencerLatestRoundData: the same answer in the five-field form uptime-feed readers expect (answer 0 = up, 1 = down)" },
        ["roundId", "answer", "startedAt", "updatedAt", "answeredInRound"].map((k, i) => h("div", h("small", k), h("b", String(feed[i]))))),
      credit
        ? h("p.pl-sequencer-link", { "data-tip": "lendingSequencerGate: the Credit Union asks the beacon before every borrow and liquidation" }, credit.ok ? "💳 The Credit Union is open for business." : "💳 The Credit Union's borrowing and liquidations are on hold.", " ", h("button.chip.btnlike", { type: "button", "data-tip": "Walk over to the Credit Union", onclick: () => (st.go ? st.go("lending") : (go("#loc/lending"))) }, "Go there →"))
        : null,
      h("div.station-actions", verb("Ask: is it up?", "sequencerIsUp: the soft question, which never reverts: up and settled, down, or inside the grace period", async () => (await view("SequencerFacet", "sequencerIsUp"), true), { icon: "❓", kind: "ghost", fn: "SequencerFacet.sequencerIsUp", xp: 5, done: "The beacon answered" }), demand),
    );
  });
  return station({ icon: "🚦", title: "The gate", desc: "Other buildings ask the beacon by a call into the diamond itself: a soft question that answers yes or no, and a strict one that refuses outright.", children: [body] });
}

// --- the log book --------------------------------------------------------------------------------------
function logBook() {
  const round = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Round number", "data-tip": "Which round to look up (1 is the beacon's first light)" });
  const found = h("div.pl-sequencer-found", { "aria-live": "polite" });
  const body = live(async () => {
    const list = await view("SequencerViewFacet", "sequencerHistory", [8n]);
    return h(
      "ol.pl-sequencer-log",
      [...list].map((r) => h(`li${r.down ? ".is-down" : ""}`, h("b", `#${r.round}`), h("span", r.down ? "🔴 down" : "🟢 up"), h("small", `${when(r.changedAt)} · ${nameOfAddr(r.by)}`))),
    );
  });
  return station({
    icon: "📒",
    title: "The log book",
    desc: "Every change the beacon ever showed, newest first: when, and who posted it.",
    children: [body, h("div.row", h("label.field", "Round", round), found)],
    actions: [
      verb("Look it up", "sequencerRound: one posted change by its round number", async () => {
        const n = BigInt(Math.max(1, Math.floor(Number(round.value) || 1)));
        const r = await view("SequencerViewFacet", "sequencerRound", [n]);
        clear(found, h("span.chip", `Round ${r.round}: ${r.down ? "🔴 down" : "🟢 up"} at ${when(r.changedAt)} by ${nameOfAddr(r.by)}`));
        return true;
      }, { icon: "🔎", kind: "ghost", fn: "SequencerViewFacet.sequencerRound", xp: 5, done: "Found it" }),
      verb("Read the last eight", "sequencerHistory: the last changes, newest first (at most 50 in one read)", async () => (await view("SequencerViewFacet", "sequencerHistory", [8n]), true), { icon: "📖", kind: "ghost", fn: "SequencerViewFacet.sequencerHistory", xp: 3, done: "The log is read" }),
    ],
  });
}

// --- the radio crew: who may post, and Rugger's fake all-clear ---------------------------------------
/**
 * V20 of the 27fd58f check: a crew verb is chosen when the station is drawn, and a draw can be 15 s old (longer while
 * the page is busy). When it is pressed, cast member `who`'s place on the crew and the beacon's status are read again;
 * if either moved since (the owner named him, or an outage was posted), nothing is sent or asked: the press is refused
 * in words and act() redraws the station with the verb that fits now. So a stale "isn't an attester" verb never sends a
 * post the gate refuses, staged as the beacon's refusal.
 */
const asDrawn = (who, on, down, run) => async () => {
  const [nowOn, now] = await Promise.all([view("SequencerViewFacet", "sequencerIsAttester", [C.accounts[who]]), view("SequencerViewFacet", "sequencerStatus")]);
  if (Boolean(nowOn) !== Boolean(on) || Boolean(now?.down) !== Boolean(down)) {
    throw refuse(`The radio crew changed since this was drawn: ${CAST[who].name()} ${nowOn ? "is" : "isn't"} on the crew now and the beacon shows ${now?.down ? "an outage" : "the sequencer up"}. Look again: the buttons are redrawn.`);
  }
  return run();
};

function crew() {
  const body = live(async () => {
    const list = [...(await view("SequencerViewFacet", "sequencerAttesters"))];
    const sendyOn = await view("SequencerViewFacet", "sequencerIsAttester", [C.accounts[SENDY]]);
    const { s } = await beacon();
    const name = CAST[SENDY].name();
    // T22 of the a00ccec check: on the shared worlds the game server plays the cast, and it never posts the beacon for a
    // visitor (one "down" freezes the Credit Union for every player: game/gate/cast.mjs CAST_REFUSED), so there a named
    // Sendy's post is only asked of the beacon, a dry run that sends nothing; this machine's own page still sends it
    const shared = NET.testnet || NET.visitor;
    const sendyVerb = !sendyOn
      ? verb("Sendy tries to post", `${name} isn't an attester yet, so the beacon refuses (SequencerNotAttester). The owner can name them in the Owner's desk${shared ? "; on this shared world even a named Sendy only asks the beacon, since the cast never posts it for a visitor" : ""}.`, asDrawn(SENDY, sendyOn, s.down, () => sendAs("SequencerFacet", "sequencerPost", [!s.down], { from: C.accounts[SENDY], label: `${nm(SENDY)} tries to post` })), { icon: "🎙️", kind: "ghost", xp: 5, expectRevert: true, revertText: "Not on the crew" })
      : shared
        ? verb(s.down ? "Would Sendy's all-clear count?" : "Would Sendy's outage count?", `${name} is on the crew, so the beacon would take this post from their account. Here it is only asked: a free dry run of sequencerPost that sends nothing and leaves the lamp as it is. On this shared world the cast never posts the beacon for a visitor, since one post moves the Credit Union's loans and liquidations for every player. Attesters post from their own wallets.`, asDrawn(SENDY, sendyOn, s.down, async () => {
            await call(G.diamond, "SequencerFacet", "sequencerPost", [!s.down], C.accounts[SENDY]);
            chat("sendy", `The beacon would take it: I'm on the crew. But on this shared world I only ask, never post. One ${s.down ? "all-clear" : "“down”"} from me would ${s.down ? "end the outage" : "freeze the Credit Union"} for every player.`);
            return true;
          }), { icon: "🎙️", kind: "ghost", xp: 5, done: "The beacon would take it" })
        : verb(s.down ? "Sendy calls the all-clear" : "Sendy calls in an outage", `${name} is on the crew and posts from their own account (sequencerPost)`, asDrawn(SENDY, sendyOn, s.down, () => sendAs("SequencerFacet", "sequencerPost", [!s.down], { from: C.accounts[SENDY], label: `${nm(SENDY)}: ${s.down ? "sequencer up" : "sequencer down"}` })), { icon: "🎙️", kind: "ghost", xp: 10, sound: "beam", done: `${name} posted`, after: () => chat("sendy", s.down ? "Back up! Amber till the grace is over." : "I'm calling it: the sequencer's down.") });
    return h(
      "div.stack",
      list.length ? h("div.pl-sequencer-crew", list.map((a) => h("span.chip", { "data-tip": "sequencerAttesters: may post the status" }, `🎙️ ${nameOfAddr(a)}`))) : h("p.dim", "Nobody may post: the owner has named no attesters."),
      h("div.station-actions", sendyVerb, ruggerVerb(await view("SequencerViewFacet", "sequencerIsAttester", [C.accounts[RUGGER]]), s, shared)),
    );
  });
  return station({ icon: "🎙️", title: "The radio crew", desc: "Only attesters the owner names may post. The status is attested, not observed: the beacon is only as honest as its crew.", children: [body] });
}

/**
 * Rugger's fake all-clear (sequencerPost(false) from his account). Un-named, the beacon refuses him (SequencerNotAttester)
 * everywhere: the page's own preflight read on a shared world, mined and refused on this machine's own. U21 of the e099c46
 * check: the owner can name him too, and then the beacon would take his post. On the shared worlds the cast never posts
 * the beacon for a visitor (game/gate/cast.mjs CAST_REFUSED: the gate would refuse it, and the old copy showed that refusal
 * as the beacon ignoring him), so there a named Rugger's post is only asked of the beacon, a dry run that sends nothing,
 * as Sendy's is (T22); this machine's own page sends it, and the beacon takes it.
 */
function ruggerVerb(on, s, shared) {
  const name = CAST[RUGGER].name();
  const post = asDrawn(RUGGER, on, s.down, () => sendAs("SequencerFacet", "sequencerPost", [false], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} posts a fake all-clear` }));
  if (!on) {
    return verb("Rugger fakes an all-clear", `${name} wants the grace cut short so he can liquidate on stale prices. He posts from his own account and the beacon refuses: he isn't an attester (and a repeated status is refused too).`, post, {
      icon: "🦹", kind: "danger", xp: 10, expectRevert: true, revertText: "The beacon ignores Rugger",
      after: () => chat(RUGGER, "Worth a try. Some day an owner will name me."),
    });
  }
  if (shared) {
    return verb("Would Rugger's fake all-clear count?", `The owner named ${name} an attester, so the beacon would take an all-clear from his account${s.down ? "" : " once it shows an outage (a repeated status is refused)"}. Here it is only asked: a free dry run of sequencerPost(false) that sends nothing and leaves the lamp as it is. On this shared world the cast never posts the beacon for a visitor, ${name} included. Only the owner can take him off the crew (the Owner's desk).`, asDrawn(RUGGER, on, s.down, async () => {
      try {
        await call(G.diamond, "SequencerFacet", "sequencerPost", [false], C.accounts[RUGGER]);
      } catch (e) {
        if (!e?.revert) throw e; // the read never ran (a limit, a dropped connection): that isn't the beacon's answer
        chat(RUGGER, e.decoded?.name === "SequencerSameStatus" ? "Already green? Then there's nothing to fake: the beacon refuses a repeated status, even from the crew." : `The beacon says no (${e.decoded?.name ?? e.message}), crew or not.`);
        return true;
      }
      chat(RUGGER, "The beacon would take it: the owner put me on the crew! Lucky for you, the game never posts the beacon for me here.");
      return true;
    }), { icon: "🦹", kind: "danger", xp: 5, done: "The beacon answered" });
  }
  return s.down
    ? verb("Rugger fakes an all-clear", `The owner named ${name} an attester, so the beacon takes his post: his all-clear starts the grace period though nobody checked that the sequencer is back. The beacon is only as honest as its crew: retire him at the Owner's desk.`, post, {
        icon: "🦹", kind: "danger", xp: 10, sound: "beam", done: `${name} posted a fake all-clear`,
        after: () => chat(RUGGER, "Ha! The owner named me. Amber now, and stale prices for everyone once it's green."),
      })
    : verb("Rugger fakes an all-clear", `${name} is on the crew (the owner named him), but the beacon already shows the sequencer up: a repeated status is refused.`, post, {
        icon: "🦹", kind: "danger", xp: 10, expectRevert: true, revertText: "The beacon refuses a repeated status",
        after: () => chat(RUGGER, "Already green? Then there's nothing to fake."),
      });
}

// --- owner's desk -------------------------------------------------------------------------------------------
function desk() {
  const grace = h("input", { type: "number", min: 60, max: 86400, step: 1, value: "3600", "aria-label": "Grace period in seconds", "data-tip": "Seconds readers wait after the sequencer comes back up: 60 to 86,400" });
  const picker = castPicker({ value: st.pick, onPick: (i) => ((st.pick = i), cfg.redraw()), label: "Attester" });
  const owner = "Only the diamond's owner may; anyone else is refused.";
  const cfg = live(async () => {
    const [c, on] = await Promise.all([view("SequencerViewFacet", "sequencerConfig"), view("SequencerViewFacet", "sequencerIsAttester", [C.accounts[st.pick]])]);
    return h(
      "div.stack",
      h("p.dim", `${nm(st.pick)} ${on ? "is on the crew." : "is not on the crew."}`),
      h("div.pl-sequencer-stats",
        stat({ label: "Shortest grace", value: span(Number(c.minGracePeriod)), icon: "⏱️", tip: "sequencerConfig: below a minute the gate would be inert" }),
        stat({ label: "Longest grace", value: span(Number(c.maxGracePeriod)), icon: "⏳", tip: "sequencerConfig" }),
        stat({ label: "Default", value: span(Number(c.defaultGracePeriod)), icon: "🕐", tip: "What the beacon starts with" }),
        stat({ label: "Crew size", value: `≤ ${c.maxAttesters}`, icon: "🎙️", tip: "sequencerConfig: the most attesters at once" })),
    );
  });
  return station({
    icon: "👑",
    title: "The station chief's desk",
    desc: "Name the crew and set how long Sendy Universe waits after an outage. Changes apply at once, also to a grace period already running.",
    children: [picker, cfg, h("label.field", "Grace period (seconds)", grace), presets(grace, [["1 min", "60"], ["15 min", "900"], ["1 hour", "3600"], ["1 day", "86400"]])],
    actions: [
      verb("Name or retire", `sequencerSetAttester: puts the picked character on the crew, or takes them off if they are on it. ${owner}`, async () => {
        const on = await view("SequencerViewFacet", "sequencerIsAttester", [C.accounts[st.pick]]);
        return sendAs("SequencerFacet", "sequencerSetAttester", [C.accounts[st.pick], !on], { label: `${on ? "Retire" : "Name"} ${CAST[st.pick].name()} as attester` });
      }, { icon: "🎙️", kind: "gold", fn: "SequencerFacet.sequencerSetAttester", xp: 10, done: "The crew changed" }),
      verb("Set the grace period", `sequencerSetGracePeriod: 1 minute to 1 day. ${owner}`, () => {
        const s = Math.floor(Number(grace.value));
        if (!Number.isFinite(s) || s <= 0) throw refuse("Type a number of seconds.");
        return sendAs("SequencerFacet", "sequencerSetGracePeriod", [BigInt(s)], { label: "Set the grace period" });
      }, { icon: "⏳", kind: "gold", fn: "SequencerFacet.sequencerSetGracePeriod", xp: 10, done: "Grace period set" }),
      verb("Read the rules", "sequencerConfig: the bounds the beacon keeps", async () => (await view("SequencerViewFacet", "sequencerConfig"), true), { icon: "📜", kind: "ghost", fn: "SequencerViewFacet.sequencerConfig", xp: 3, done: "Rules read" }),
    ],
  });
}
