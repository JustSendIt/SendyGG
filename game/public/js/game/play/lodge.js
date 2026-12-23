// The Moderators' Lodge (Send Town): SendRH's read-only sanctions, played (contracts/sendrh/ACCOUNTS.md, B9/B10).
//   The notice board     your standing: strikes, a read-only sanction and its reason
//   The buy-out window   lift a sanction by paying SEND from your ledger (wallet-signed, never relayed)
//   Probation            keep your SEND for the hold, and settle it (rhProbationCheck: anyone may)
//   The bench            moderators strike, restrict and lift (the owner lifts any sanction); everyone else meets the chain's refusal
//   The listing desk     moderators (and the owner) list the tokens calls, Sent Its and halls may use
//   The takedown table   moderators take down posts and comments
//   The spam trap        rhFlagAccount: only the diamond itself may call it (rhCalls' spam trap); never inside a relay
//   House rules          the ladder, the prices, the hold
// The cast plays too: Rugger can sign up, get struck, and pay his own way out.
import { C } from "../../chain.js";
import { CAST, G, depositSend, me, sendAs, view, walletSend } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { encodeBytes32String } from "/vendor/ethers.min.js";
import { TOKEN, now, refuse } from "../../screens/kit.js";
import { burst, floatText, shake } from "../../engine/juice.js";
import { countdown, grid, meter, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhJoined, rhRead, rhSignedIn, rhWrite } from "../../sendrh/rh.js";
import { tokenList } from "./wall.js";
import { REASONS, chipBtn, dateOf, fmtS, forgetAccount, hasRh, live, nameFrom, needJoin, reasonText, rhAccountView, rhBar, rhName, rhNames, rhNow, resolveAccount, tagReason } from "./idoffice.js";
import { num as n } from "../../helpers.js";

const RUGGER = 2;
const TAGS = REASONS;
/** Takedown reason codes (rhSocialHidePost / rhSocialHideComment take a uint8 the server explains). */
const HIDE = [
  [1, "Spam"],
  [2, "Scam or phishing"],
  [3, "Abuse or harassment"],
  [4, "Illegal or NSFW"],
  [5, "Impersonation"],
  [6, "Other"],
];
const PROBATION = { 0: "nothing to settle (no probation)", 1: "still holding: it keeps running", 2: "held to the end: it clears", 3: "below 98% of the floor (now, or at the end): the sanction comes back" };

/** Moderator? The moderation functions check the sending wallet (rhIsModerator). */
const isMod = () => view("RhAccountsViewFacet", "rhIsModerator", [me()]).catch(() => false);

export default {
  hostWho: 4,
  host: () => (RH.session.moderator ? "Evening, moderator. The bench is yours, and every move is on the record." : "Moderators keep Send Town kind. Under a sanction? Your way back starts here."),
  intro: [
    { who: 4, text: "Diamond Dave. I keep order in Send Town, with a small crew the owner names." },
    { who: 4, text: "Strikes never expire: the first is 24 hours read-only, the second a week, the third for good. Read-only means you can look, check in and link wallets, but not post or call." },
    { act: "point", text: "A sanction can be bought out with SEND, paid from your own wallet. Then you hold your SEND for the length of it: sell below 98% and it comes back doubled." },
  ],

  async ready() {
    if (!RH.account || !hasRh()) return null;
    const s = await view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(RH.account)]).catch(() => null);
    if (!s) return null;
    const t = await now().catch(() => 0);
    if (s.readOnly) return { count: 1, text: "You're read-only: the buy-out window is open" };
    if (s.probation && n(s.holdUntil) <= t) return { count: 1, text: "Your probation is over: settle it to clear" };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/lodge.css");
    const cleanups = [];
    if (!hasRh()) {
      root.append(h("p.dim", "This world's diamond has no SendRH accounts module."));
      return;
    }
    const F = {};
    const target = targetPicker();
    const s = {
      board: noticeBoard(ctx),
      buy: buyOut(ctx, F),
      prob: probation(ctx, F),
      bench: bench(target, F),
      takedown: takedownTable(),
      listing: listingDesk(),
      trap: spamTrap(target),
      rules: houseRules(),
    };
    root.append(rhBar(ctx, cleanups), grid(s.board, s.buy, s.prob, s.bench, s.takedown, s.listing, s.trap, s.rules));
    const focus = async () => {
      await rhNow();
      let next = [s.board, null];
      const mod = await isMod();
      for (const o of F.modOpts) o.expectRevert = !mod;
      if (rhJoined()) {
        const [st, t] = await Promise.all([view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(RH.account)]), now()]);
        if (st.readOnly) {
          const bal = await view("LedgerFacet", "balanceOf", [me(), TOKEN.SEND]).catch(() => 0n);
          next = [s.buy, bal >= st.buyOutCost ? F.pay : F.topUp];
        } else if (st.probation && n(st.holdUntil) <= t) next = [s.prob, F.settle];
        else if (mod) next = [s.bench, F.strike];
      } else if (mod) next = [s.bench, F.strike];
      for (const st of Object.values(s)) st.classList.toggle("station-glow", st === next[0]);
      for (const v of [F.pay, F.topUp, F.settle, F.strike]) v?.classList.toggle("verb-big", v === next[1]);
    };
    G.refreshers.add(() => focus().catch(() => {}));
    cleanups.push(onRh(() => focus().catch(() => {})));
    focus().catch(() => {});
    return () => cleanups.forEach((f) => f());
  },
};

// --- a standing, drawn -------------------------------------------------------------------------------------
async function standingView(id, { mine = false } = {}) {
  const [s, t] = await Promise.all([view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(id)]), now()]);
  const why = await reasonText(s.reason);
  const pips = h("div.pl-lodge-pips", { "data-tip": `rhAccountStanding: ${n(s.strikes)} strike${n(s.strikes) === 1 ? "" : "s"}. Strikes never expire: 24 h, then a week, then for good.` }, [1, 2, 3].map((i) => h(`span.pl-lodge-pip${n(s.strikes) >= i ? ".is-hit" : ""}`, { "aria-hidden": "true" }, n(s.strikes) >= i ? "✖" : "○")), h("small", `${n(s.strikes)} strike${n(s.strikes) === 1 ? "" : "s"}`));
  const banner = s.readOnly
    ? h("div.pl-lodge-banner.is-ro", h("b", s.permanent ? "🔇 Read-only for good" : "🔇 Read-only"), s.permanent ? h("small", "Until a moderator lifts it or it's bought out") : countdown(n(s.until), { prefix: "Lifts in", ready: "Lifted", tip: "rhAccountStanding(...).until" }))
    : h("div.pl-lodge-banner.is-ok", h("b", "✅ In good standing"), h("small", mine ? "You can post, call, react and play everywhere." : "Not under a sanction."));
  return h(
    "div.stack",
    banner,
    pips,
    why && (s.readOnly || n(s.strikes)) ? h("p.pl-lodge-why", { "data-tip": "The reason the chain recorded: a tag, or the hash of a moderator's words" }, h("b", "Reason: "), why) : null,
    s.readOnly ? rewards([{ icon: "🪙", text: `Buy-out: ${fmtS(s.buyOutCost)} SEND${n(s.mult) > 1 ? ` (×${n(s.mult)}: a sybil ring)` : ""}`, kind: "gold" }, { icon: "⏳", text: `Then hold your SEND ${Math.round(n(s.holdSeconds) / 86400)} day${Math.round(n(s.holdSeconds) / 86400) === 1 ? "" : "s"}` }]) : null,
    s.probation ? rewards([{ icon: "🧭", text: n(s.holdUntil) > t ? `On probation until ${dateOf(s.holdUntil)}` : "Probation over: settle it to clear", kind: "ice" }, { icon: "🪙", text: `Floor: ${fmtS((s.floor * 98n) / 100n)} SEND (98% of ${fmtS(s.floor)})` }]) : null,
    n(s.flaggedAt) ? h("small.dim", `Last flagged ${dateOf(s.flaggedAt)}`) : null,
  );
}

// --- the notice board: your standing -------------------------------------------------------------------------
function noticeBoard(ctx) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "A standing", { big: !(await isMod()) }); // a moderator's big action is the bench
    return standingView(RH.account, { mine: true });
  });
  return station({
    icon: "📋",
    title: "The notice board",
    desc: "Your standing in Send Town. Read-only blocks posting, calls, reactions, votes, follows and profile edits; checking in, linking wallets and browsing stay open.",
    children: [body],
    actions: [verb("Read my standing", "rhAccountStanding(account): strikes, any read-only sanction and its reason, the buy-out price and probation. A free read.", () => {
      if (!rhJoined()) throw refuse("Join first: standings belong to Send IDs.");
      return view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(RH.account)]);
    }, { icon: "📋", kind: "ghost", fn: "RhAccountsViewFacet.rhAccountStanding", done: "Standing read" })],
  });
}

// --- the buy-out window ------------------------------------------------------------------------------------------
function buyOut(ctx, F) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "The buy-out");
    const s = await view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(RH.account)]);
    if (!s.readOnly) return h("p.dim", "Nothing to buy out: you're not under a sanction. Should a strike land, its price shows here, and paying lifts it at once.");
    const [bal, wal] = await Promise.all([view("LedgerFacet", "balanceOf", [me(), TOKEN.SEND]), walletSend(me()).catch(() => 0n)]);
    const short_ = bal >= s.buyOutCost ? 0n : s.buyOutCost - bal;
    return h(
      "div.stack",
      h("div.pl-lodge-price", h("small", "Price to lift it now"), h("b.display", `${fmtS(s.buyOutCost)} SEND`), h("small.dim", s.permanent ? "a permanent sanction" : `${Math.max(1, Math.round((n(s.until) - (await now())) / 86400))} day(s) left`)),
      meter({ label: "Your SEND in the ledger", value: Number(bal / 10n ** 18n), max: Math.max(1, Number(s.buyOutCost / 10n ** 18n)), kind: short_ ? "gold" : "green", text: `${fmtS(bal)} / ${fmtS(s.buyOutCost)}`, icon: "🏦", tip: "LedgerFacet.balanceOf: the buy-out is paid from the SEND in your ledger" }),
      short_ ? h("p.gold", `You need ${fmtS(short_)} more SEND in the ledger (your wallet holds ${fmtS(wal)} $SEND).`) : h("p.good", "You can pay it now. Your wallet will show the amount before you sign."),
      h("small.dim", `After paying, keep your SEND for ${Math.round(n(s.holdSeconds) / 86400)} day(s): your wallets' SEND then is the floor, and falling below 98% of it brings the sanction back${s.permanent ? " (permanent again)" : " doubled"}.`),
    );
  });
  F.topUp = verb("Top up from my wallet", "Deposits $SEND from your wallet into the ledger (LedgerFacet.ledgerDepositSend), enough to cover the buy-out after the token's 1% toll. Your wallet asks to let the diamond take $SEND once, then for the deposit.", async () => {
    if (!rhJoined()) throw refuse("Join first.");
    const s = await view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(RH.account)]);
    if (!s.readOnly) throw refuse("Nothing to buy out.");
    const bal = await view("LedgerFacet", "balanceOf", [me(), TOKEN.SEND]);
    if (bal >= s.buyOutCost) throw refuse("You already hold enough SEND in the ledger: pay the buy-out.");
    const need = s.buyOutCost - bal;
    return depositSend((need * 100n + 98n) / 99n + 10n ** 18n);
  }, { icon: "🏦", kind: "ghost", fn: "LedgerFacet.ledgerDepositSend", xp: 5, sound: "coins", done: "SEND is in the ledger", fly: { icon: "🪙", to: "#hud-send", count: 6 } });
  F.pay = verb("Pay to lift it", "rhBuyOut(maxCost): pays the buy-out in SEND from your ledger to the treasury, lifts the sanction at once and starts probation. Always your own wallet's signature (money is never relayed); maxCost is the price shown, so a price change can't overcharge you.", async () => {
    if (!rhJoined()) throw refuse("Join first.");
    const s = await view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(RH.account)]);
    if (!s.readOnly) throw refuse("Nothing to buy out: you're in good standing.");
    const bal = await view("LedgerFacet", "balanceOf", [me(), TOKEN.SEND]);
    if (bal < s.buyOutCost) throw refuse(`You need ${fmtS(s.buyOutCost - bal)} more SEND in the ledger first.`);
    return sendAs("RhModerationFacet", "rhBuyOut", [s.buyOutCost], { label: `🔓 Buy-out: ${fmtS(s.buyOutCost)} SEND` });
  }, { icon: "🔓", kind: "gold", fn: "RhModerationFacet.rhBuyOut", xp: 20, sound: "coins", done: "Sanction lifted: probation starts", fx: "sparks", after: (r, b) => floatText(b, "🔊 You can post again", { kind: "heal", big: true }) });
  return station({
    icon: "🔓",
    title: "The buy-out window",
    desc: "A read-only sanction can be bought out: SEND per day of it (a fixed price for a permanent one, double for a sybil ring), paid from your ledger to the treasury.",
    children: [body],
    actions: [F.pay, F.topUp],
  });
}

// --- probation ---------------------------------------------------------------------------------------------------
function probation(ctx, F) {
  const who = h("input", { type: "text", placeholder: "you (or @handle / Send ID)", autocomplete: "off", "aria-label": "Whose probation", "data-tip": "Anyone may settle anyone's probation: leave empty for your own" });
  const preview = h("div");
  const idOf = async () => (who.value.trim() ? resolveAccount(who.value) : RH.account);
  const body = live(async () => {
    await rhNow();
    const id = await idOf().catch(() => 0);
    if (!id) return rhJoined() ? h("p.dim", "Nobody goes by that.") : needJoin(ctx, "Probation");
    const [s, held, t] = await Promise.all([view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(id)]), view("RhAccountsViewFacet", "rhSendHeld", [BigInt(id)]).catch(() => null), now()]);
    const name = await rhName(id);
    if (!s.probation) return h("p.dim", `${name} isn't on probation. Probation follows a buy-out: hold your SEND for the sanction's length.`);
    const floor98 = (s.floor * 98n) / 100n;
    return h(
      "div.stack",
      h("div.row", h("b", name), n(s.holdUntil) > t ? countdown(n(s.holdUntil), { prefix: "Hold for", ready: "Held: settle it", tip: "rhAccountStanding(...).holdUntil", onReady: () => body.redraw() }) : h("span.chip.green", "Hold complete")),
      held !== null ? meter({ label: "SEND held now vs. the 98% floor", value: Number((held ?? 0n) / 10n ** 18n), max: Math.max(1, Number(s.floor / 10n ** 18n)), kind: held >= floor98 ? "green" : "red", text: `${fmtS(held)} / ${fmtS(floor98)}`, icon: "🪙", tip: "rhSendHeld: ledger SEND plus $SEND across the account's wallets" }) : h("p.dim", "The chain couldn't read this account's balances right now."),
    );
  });
  F.settle = verb("Settle probation", "rhProbationCheck(account): anyone may call it. Held to the end, probation clears; below 98% of the floor before then, the sanction comes back. The station first asks the chain what a check would do (a free eth_call). Sent from your wallet.", async () => {
    const id = await idOf();
    if (!id) throw refuse("Whose? Join first, or name a member.");
    // a check that would change nothing isn't worth gas: ask first (a free eth_call)
    const would = n(await view("RhModerationFacet", "rhProbationCheck", [BigInt(id)]));
    clear(preview, h(would === 3 ? "p.bad" : would === 2 ? "p.good" : "p.dim", `A check now: ${PROBATION[would] ?? would}.`));
    if (would === 0) throw refuse(`${await rhName(id)} has no probation to settle.`);
    if (would === 1) throw refuse(`${await rhName(id)} is still holding: a check now changes nothing. Come back when the hold ends.`);
    return sendAs("RhModerationFacet", "rhProbationCheck", [BigInt(id)], { label: "🧭 Probation check" });
  }, { icon: "🧭", kind: "ghost", fn: "RhModerationFacet.rhProbationCheck", xp: 8, done: "Probation settled", after: () => body.redraw() });
  const ask = verb("What would a check do?", "Asks rhProbationCheck(account) as a free eth_call: nothing is sent.", async () => {
    const id = await idOf();
    if (!id) throw refuse("Whose? Join first, or name a member.");
    const r = n(await view("RhModerationFacet", "rhProbationCheck", [BigInt(id)]));
    clear(preview, h(r === 3 ? "p.bad" : r === 2 ? "p.good" : "p.dim", `A check now: ${PROBATION[r] ?? r}.`));
    return r;
  }, { icon: "🔮", kind: "ghost", done: "The chain answered" });
  who.addEventListener("change", () => body.redraw());
  return station({
    icon: "🧭",
    title: "Probation",
    desc: "After a buy-out, keep your SEND for the sanction's length (40 days for a permanent one). Linking a wallet adds its SEND to the floor; unlinking settles it at once.",
    children: [h("label.field", "Whose", who), body, preview],
    actions: [F.settle, ask],
  });
}

// --- the moderators' bench --------------------------------------------------------------------------------------
function targetPicker() {
  const input = h("input", { type: "text", placeholder: "@handle, Send ID or 0x wallet", autocomplete: "off", spellcheck: "false", "aria-label": "Which account", "data-tip": "The account to act on" });
  const chips = live(async () => {
    const ids = await Promise.all(C.accounts.slice(1, 8).map((a) => view("RhAccountsViewFacet", "rhAccountOf", [a]).catch(() => 0n)));
    const list = ids.map((id, i) => [i + 1, n(id)]).filter(([, id]) => id);
    if (!list.length) return h("small.dim", "None of the cast has a Send ID yet.");
    return h("div.presets", list.map(([i, id]) => chipBtn(`${CAST[i].emoji} ${CAST[i].name()} #${id}`, `Picks ${CAST[i].name()}'s account (Send ID #${id})`, () => {
      input.value = String(id);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })));
  }, "div");
  const id = async () => {
    const v = await resolveAccount(input.value).catch(() => 0);
    if (!v) throw refuse("Name the account first: @handle, Send ID or wallet.");
    return v;
  };
  return { input, chips, id };
}
function bench(target, F) {
  const tag = h("select", { "aria-label": "Reason", "data-tip": "The reason's tag: short, and readable by anyone on-chain" }, TAGS.map(([v, l]) => h("option", { value: v }, l)));
  const note = h("input", { type: "text", maxlength: 200, placeholder: "a note in your words (optional, ≤ 200)", autocomplete: "off", "aria-label": "Reason note", "data-tip": "Optional words: the game server keeps them (rhWrite) and the chain records their salted hash as the reason. Needs you signed in." });
  const sybil = h("input", { type: "checkbox", "aria-label": "Sybil ring", "data-tip": "A ring of accounts on one connection: the buy-out costs double" });
  const days = h("input", { type: "number", min: 0, max: 365, step: 1, value: "7", "aria-label": "Days", "data-tip": "1–365 days, or 0 for permanent" });
  const view$ = live(async () => {
    const id = await resolveAccount(target.input.value).catch(() => 0);
    const mod = await isMod();
    const head = mod ? h("p.pl-lodge-role.is-mod", "🛡️ You're a moderator: your wallet's moves here are on the record.") : h("p.pl-lodge-role", "🚫 Only moderators may use this bench. Try it anyway: the chain will refuse you, and that refusal is the point.");
    if (!id) return h("div.stack", head, h("p.dim", "Pick an account to see its standing."));
    const a = await rhAccountView(id).catch(() => null);
    if (!a) return h("div.stack", head, h("p.dim", "No such Send ID."));
    return h("div.stack", head, h("b", `${nameFrom(a, id)} · Send ID #${id}`), await standingView(id));
  });
  target.input.addEventListener("change", () => view$.redraw());
  /** The reason as bytes32: the tag alone, or the salted hash of the tag and your words. */
  const reason = async () => {
    const label = TAGS.find(([v]) => v === tag.value)?.[1] ?? tag.value;
    const words = note.value.trim();
    if (!words) return tagReason(tag.value);
    const text = `${label}: ${words}`;
    if (text.length > 200) throw refuse(`A reason is at most 200 characters with its tag ("${label}: "): shorten the note by ${text.length - 200}.`);
    if (!rhSignedIn()) throw refuse("Sign in to SendRH to attach your own words (the game server keeps them), or clear the note and send the tag alone.");
    return (await rhWrite("reason", text)).hash;
  };
  const after = (r, b) => {
    note.value = "";
    shake(b.closest(".station"), 6, 280);
    view$.redraw();
  };
  F.modOpts = [];
  const opts = (o) => (F.modOpts.push(o), o);
  F.strike = verb("Strike", "rhStrike(account, reason, sybil): one strike. The account goes read-only for 24 hours, then a week, then for good at the third. No strike lands while a sanction runs, and never on a moderator's or the owner's account. Only moderators may.", async () => {
    const id = await target.id();
    return sendAs("RhModerationFacet", "rhStrike", [BigInt(id), await reason(), sybil.checked], { label: `⚖️ Strike ${await rhName(id)}` });
  }, opts({ icon: "⚖️", kind: "danger", fn: "RhModerationFacet.rhStrike", xp: 10, done: "Strike recorded", revertText: "Only moderators", after }));
  const restrict = verb("Restrict", "rhRestrict(account, days, reason): read-only for 1–365 days, or permanently with 0; replaces a running sanction. Never a moderator's or the owner's account. Only moderators may.", async () => {
    const id = await target.id();
    const d = Math.floor(Number(days.value));
    if (!(d >= 0 && d <= 365)) throw refuse("Days must be 0 (permanent) to 365.");
    return sendAs("RhModerationFacet", "rhRestrict", [BigInt(id), BigInt(d), await reason()], { label: `🔇 Restrict ${await rhName(id)} ${d ? `${d} d` : "for good"}` });
  }, opts({ icon: "🔇", kind: "ghost", fn: "RhModerationFacet.rhRestrict", xp: 8, done: "Restricted", revertText: "Only moderators", after }));
  const lift = verb("Lift", "rhUnrestrict(account): lifts a read-only sanction (strikes stay). Moderators may, except on a moderator's or the owner's account; the diamond's owner may lift any sanction, those too.", async () => {
    const id = await target.id();
    // the chain takes a moderator's lift of nothing (it only clears the level and reason), so say so instead of spending gas;
    // anyone else meets the chain's own refusal, which is the point of pressing it
    const may = (await isMod()) || String(me()).toLowerCase() === String(G.owner ?? "").toLowerCase();
    if (may && !(await view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(id)])).readOnly) throw refuse(`${await rhName(id)} isn't read-only: there is no sanction to lift.`);
    return sendAs("RhModerationFacet", "rhUnrestrict", [BigInt(id)], { label: `🔊 Lift ${await rhName(id)}` });
  }, opts({ icon: "🔊", kind: "ghost", fn: "RhModerationFacet.rhUnrestrict", xp: 8, done: "Sanction lifted", revertText: "Only moderators (or the owner)", after }));
  // round 5: a handle taken away (rhAdminClearHandles), the moderator's version of what the game server does for a
  // SendRH.com member's @handle held by someone else (game/gate/handle-watch.mjs); the Send ID keeps everything else
  // V30 (round 6): the chain skips an entry without reverting (a protected account for anyone but the owner, or a handle
  // renamed since it was read), so the verb reads the account fresh, refuses a protected one before the move, and after it
  // looks for the clear's own RhHandleSet in the receipt: no event, no "taken away"
  const takeName = verb("Take the @handle away", "rhAdminClearHandles([account], [its handle]): the account goes by \"Send ID #n\" until it picks another name, and the name is free for anyone. Only for the name it holds as you press (a rename since is left alone); never a moderator's or the owner's account (the owner may). Moderators, the diamond's owner and the game server may. Done only when the chain's receipt shows the clear (RhHandleSet for that account).", async () => {
    const id = await target.id();
    forgetAccount(id);
    const a = await rhAccountView(id, true).catch(() => null);
    const handle = String(a?.handle ?? "");
    if (!handle) throw refuse(`${await rhName(id)} has no @handle to take away.`);
    const owner = String(G.owner ?? "").toLowerCase();
    if (!owner || String(me()).toLowerCase() !== owner) {
      const wallets = [...(a?.wallets ?? [])].map((w) => String(w).toLowerCase());
      const mods = await Promise.all(wallets.map((w) => view("RhAccountsViewFacet", "rhIsModerator", [w]).catch(() => false)));
      if ((owner && wallets.includes(owner)) || mods.some(Boolean)) throw refuse(`@${handle} is a moderator's or the owner's account: only the diamond's owner takes its @handle away (the chain leaves it alone for anyone else).`);
    }
    const r = await sendAs("RhAccountsAdminFacet", "rhAdminClearHandles", [[BigInt(id)], [encodeBytes32String(handle.toLowerCase())]], { label: `🏷️ Take @${handle} from Send ID #${id}` });
    forgetAccount(id);
    const cleared = (r?.logs ?? []).some((l) => l?.name === "RhHandleSet" && n(l.args?.account) === n(id));
    if (!cleared) throw refuse(`@${handle} was left alone: the chain skipped it (a moderator's or the owner's account, or it was renamed since you looked), so nothing was taken away.`);
    return r;
  }, opts({ icon: "🏷️", kind: "ghost", fn: "RhAccountsAdminFacet.rhAdminClearHandles", xp: 8, done: "Name taken away", revertText: "Only moderators", after }));
  // the cast plays: Rugger signs up (so there is someone to strike), and pays his own way out
  const ruggerJoins = verb("Rugger signs up", "Rugger (a cast member) joins SendRH with rhJoin from his own wallet, so the bench has a troublemaker to practice on", async () => {
    const r = C.accounts[RUGGER];
    if (n(await view("RhAccountsViewFacet", "rhAccountOf", [r]))) throw refuse("Rugger already has a Send ID.");
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    if (c.inviteGate) throw refuse("The invite gate is on, and Rugger has no code.");
    const free = n(await view("RhAccountsViewFacet", "rhHandleStatus", ["Rugger", 0n])) === 0;
    const out = await sendAs("RhAccountsFacet", "rhJoin", [free ? "Rugger" : "", 1 | (c.termsGate ? 2 : 0), "0x"], { from: r, label: `${CAST[RUGGER].emoji} Rugger joins SendRH` });
    target.input.value = String(n(await view("RhAccountsViewFacet", "rhAccountOf", [r])));
    target.chips.redraw();
    view$.redraw();
    return out;
  }, { icon: "🦹", kind: "ghost", xp: 5, done: "Rugger has a Send ID now" });
  const ruggerPays = verb("Rugger buys his way out", "Rugger tops up his ledger from his wallet and pays rhBuyOut himself: both sides of the buy-out, from his own wallet", async () => {
    const r = C.accounts[RUGGER];
    const id = n(await view("RhAccountsViewFacet", "rhAccountOf", [r]));
    if (!id) throw refuse("Rugger has no Send ID yet.");
    const s = await view("RhAccountsViewFacet", "rhAccountStanding", [BigInt(id)]);
    if (!s.readOnly) throw refuse("Rugger isn't read-only right now.");
    const bal = await view("LedgerFacet", "balanceOf", [r, TOKEN.SEND]);
    if (bal < s.buyOutCost) await depositSend(((s.buyOutCost - bal) * 100n + 98n) / 99n + 10n ** 18n, r);
    forgetAccount(id);
    return sendAs("RhModerationFacet", "rhBuyOut", [s.buyOutCost], { from: r, label: `${CAST[RUGGER].emoji} Rugger pays ${fmtS(s.buyOutCost)} SEND` });
  }, { icon: "💸", kind: "ghost", xp: 5, done: "Rugger paid up: he's on probation now", after: () => view$.redraw() });
  return station({
    icon: "⚖️",
    title: "The moderators' bench",
    desc: "Strike, restrict or lift, or take an account's @handle away. A reason is a short tag anyone can read on-chain, plus your own words if you add them (kept by the game server, their hash on-chain).",
    wide: true,
    children: [
      h("div.pl-idoffice-cols", h("div.stack", h("label.field", "Account", target.input), target.chips, h("label.field", "Reason", tag), h("label.field", "Note", note), h("div.row", h("label.pl-idoffice-check", sybil, " sybil ring (double buy-out)"), h("label.field", "Restrict days (0 = for good)", days))), view$),
    ],
    actions: [F.strike, restrict, lift, takeName, ruggerJoins, ruggerPays],
  });
}

// --- the takedown table ---------------------------------------------------------------------------------------------
function takedownTable() {
  const code = h("select", { "aria-label": "Takedown reason", "data-tip": "The takedown's reason code (the chain stores the number)" }, HIDE.map(([v, l]) => h("option", { value: String(v) }, l)));
  const postId = h("input", { type: "number", min: 1, step: 1, placeholder: "post #", "aria-label": "Post number", "data-tip": "A post's number: its comments list below" });
  const mods = () => ({ social: Boolean(P.world.modules.rhSocial) });
  const modOpts = [];
  const opts = (o) => (modOpts.push(o), o);
  const posts = live(async () => {
    const mod = await isMod();
    for (const o of modOpts) o.expectRevert = !mod;
    if (!mods().social) return h("p.dim", "This world has no Send Wall.");
    const page = [...(await view("RhSocialViewFacet", "rhSocialPostsBefore", [0n, 6n]))].filter((p) => !(n(p.flags) & 3));
    if (!page.length) return h("p.dim", "The wall is quiet: nothing to review.");
    const [names, words] = await Promise.all([rhNames(page.map((p) => p.author)), rhRead(page.map((p) => p.contentHash)).catch(() => new Map())]);
    return h(
      "div.pl-lodge-items",
      page.map((p) => {
        const w = words.get(String(p.contentHash).toLowerCase());
        return h(
          "div.pl-lodge-item",
          h("div", h("b", `#${n(p.id)} · ${names.get(n(p.author))}`), h("p", w && !w.deleted && w.confirmed ? w.text : h("span.dim", n(p.flags) & 4 ? "(a private space's words)" : "(words not shown yet)"))),
          verb("Take down", `rhSocialHidePost(${n(p.id)}, reason): takes the post down for good; the game server deletes its words. Only moderators may.`, () => sendAs("RhWallFacet", "rhSocialHidePost", [p.id, Number(code.value)], { label: `🧹 Take down post #${n(p.id)}` }), opts({ icon: "🧹", kind: "danger", fn: "RhWallFacet.rhSocialHidePost", xp: 5, done: "Post taken down", revertText: "Only moderators", after: (r, b) => (burst(b, { kind: "smoke", count: 18 }), posts.redraw()) })),
        );
      }),
    );
  });
  const comments = h("div");
  const listComments = verb("Show its comments", "rhSocialCommentsOf(post, 0, 6): the post's comments, with a takedown each. A free read.", async () => {
    const pid = Math.floor(Number(postId.value));
    if (!(pid > 0)) throw refuse("Type a post number first.");
    const [page] = await view("RhSocialViewFacet", "rhSocialCommentsOf", [BigInt(pid), 0n, 6n]);
    const list = [...page].filter((c) => !(n(c.flags) & 2));
    const [names, words] = await Promise.all([rhNames(list.map((c) => c.author)), rhRead(list.map((c) => c.contentHash)).catch(() => new Map())]);
    const mod = await isMod();
    clear(
      comments,
      list.length
        ? h("div.pl-lodge-items", list.map((c) => {
            const w = words.get(String(c.contentHash).toLowerCase());
            return h("div.pl-lodge-item", h("div", h("b", `💬 #${n(c.id)} · ${names.get(n(c.author))}`), h("p", w && !w.deleted && w.confirmed ? w.text : h("span.dim", "(words not shown yet)"))), verb("Take down", `rhSocialHideComment(${n(c.id)}, reason): takes the comment down for good. Only moderators may.`, () => sendAs("RhWallFacet", "rhSocialHideComment", [c.id, Number(code.value)], { label: `🧹 Take down comment #${n(c.id)}` }), { icon: "🧹", kind: "danger", fn: "RhWallFacet.rhSocialHideComment", xp: 5, done: "Comment taken down", expectRevert: !mod, revertText: "Only moderators" }));
          }))
        : h("p.dim", "No comments to review on that post."),
    );
    return list.length;
  }, { icon: "💬", kind: "ghost", done: "Comments listed" });
  return station({
    icon: "🧹",
    title: "The takedown table",
    desc: "Moderators take down what breaks the rules: posts and comments (the chain flags them hidden for good, the game server deletes the words).",
    wide: true,
    children: [h("label.field", "Reason", code), h("b", "Newest posts"), posts, h("div.row", h("label.field", "Comments on post", postId), listComments), comments],
  });
}

// --- the spam trap (rhFlagAccount) ----------------------------------------------------------------------------------
function spamTrap(target) {
  return station({
    icon: "🪤",
    title: "The spam trap",
    desc: "Calls Exchange keeps a trap: an account that burns a call allowance of three or more inside an hour is flagged automatically, on the same strike ladder. Only the diamond itself may flag (rhFlagAccount); a moderator strikes instead.",
    children: [
      say(4, "No person pulls this lever. The diamond flags spam on its own, in the same transaction as the call that tripped it, and an account already read-only is left as it is."),
      rewards([
        { icon: "🏷️", text: "Its reason tag: rhcalls.spam" },
        { icon: "🪜", text: "24 h, then a week, then for good" },
        { icon: "🛰️", text: "A call the game server relayed is never struck: the trap only asks a moderator to look (RhFlagForReview), so the server has no strike power" },
        { icon: "🛡️", text: "A moderator's or the owner's account is only flagged for review, never struck" },
      ]),
    ],
    actions: [verb("Try pulling it yourself", "rhFlagAccount(account, reason): only the diamond may call it (RhOnlyDiamond). Sent from your wallet, it's refused: on the testnet before anything is broadcast.", async () => {
      const id = await target.id().catch(() => RH.account || 1);
      return sendAs("RhModerationFacet", "rhFlagAccount", [BigInt(id), tagReason("rhcalls.spam")], { label: "🪤 Pull the spam trap" });
    }, { icon: "🪤", kind: "ghost", fn: "RhModerationFacet.rhFlagAccount", expectRevert: true, revertText: "Only the diamond flags", xp: 5 })],
  });
}

// --- the listing desk -------------------------------------------------------------------------------------------------
function listingDesk() {
  const pick = h("select", { "aria-label": "Token", "data-tip": "A token of this world: the test coins and $SEND" }, tokenList().map((t) => h("option", { value: t.token }, `$${t.symbol}`)));
  const other = h("input", { type: "text", placeholder: "or paste a token address (0x…)", autocomplete: "off", spellcheck: "false", "aria-label": "Token address", "data-tip": "Any token contract (a quote asset like WETH is refused)" });
  const token = () => (other.value.trim() || pick.value);
  const state = live(async () => {
    const t = token();
    if (!/^0x[0-9a-fA-F]{40}$/.test(t)) return h("small.dim", "Pick a token, or paste its address.");
    const listed = await view("RhCommunityViewFacet", "rhTokenIsListed", [t]);
    return h(`span.chip.${listed ? "green" : ""}`, { "data-tip": `rhTokenIsListed(${t})` }, listed ? "✅ Listed: calls, Sent Its and new halls may use it" : "⛔ Not listed: calls, Sent Its and new halls refuse it");
  });
  [pick, other].forEach((e) => e.addEventListener("change", () => state.redraw()));
  const set = (on) => async () => {
    const t = token();
    if (!/^0x[0-9a-fA-F]{40}$/.test(t)) throw refuse("That isn't a token address.");
    const r = await sendAs("RhCommunityAdminFacet", "rhTokenSetListed", [t, on], { label: `${on ? "✅ List" : "⛔ Unlist"} ${t.slice(0, 8)}…` });
    state.redraw();
    return r;
  };
  return station({
    icon: "✅",
    title: "The listing desk",
    desc: "SendRH.com keeps a self-owned pool or a dust community floor from paying out with USD floors, the $100 bought check and IP limits. A chain can't read those, so here the moderators and the owner curate instead: a Send Call, a Sent It and a new hall take only a listed token, one people really hold and trade.",
    children: [h("div.row", h("label.field", "Token", pick), h("label.field", "Address", other)), state],
    actions: [
      verb("List it", "rhTokenSetListed(token, true): moderators and the owner may. A quote asset (WETH, a pin quote) and an address with no code are refused.", set(true), { icon: "✅", kind: "ghost", fn: "RhCommunityAdminFacet.rhTokenSetListed", xp: 6, done: "Listed", revertText: "Only moderators or the owner" }),
      verb("Take it off", "rhTokenSetListed(token, false): stops new calls, Sent Its and halls on it; what exists stays. Moderators and the owner may.", set(false), { icon: "⛔", kind: "ghost", fn: "RhCommunityAdminFacet.rhTokenSetListed", xp: 4, done: "Off the list", revertText: "Only moderators or the owner" }),
    ],
  });
}

// --- house rules ------------------------------------------------------------------------------------------------------
function houseRules() {
  const body = live(async () => {
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    return h(
      "div.pl-lodge-ladder",
      [["1st strike", "24 hours read-only"], ["2nd strike", "a week read-only"], ["3rd strike", "read-only for good"]].map(([a, b], i) => h("div.pl-lodge-rung", h("span.pl-lodge-rungn.display", String(i + 1)), h("div", h("b", a), h("small.dim", b)))),
      rewards([
        { icon: "🪙", text: `Buy-out: ${fmtS(c.buyOutPerDay)} SEND a day, ${fmtS(c.buyOutPermanent)} SEND permanent`, kind: "gold" },
        { icon: "👥", text: "×2 for a sybil ring" },
        { icon: "⏳", text: `Hold: the sanction's length, ${Math.round(n(c.permanentHold) / 86400)} days for a permanent one; below 98% brings it back` },
        { icon: "🛡️", text: "Moderators' and the owner's accounts can't be struck or restricted; the owner may lift any sanction" },
        { icon: "⏰", text: "Probation is read again when it ends: it clears only if the SEND is still held" },
      ]),
    );
  });
  return station({ icon: "📜", title: "House rules", desc: "The strike ladder and the buy-out, as the chain holds them (the site's rules, with the price restated in SEND).", children: [body] });
}
