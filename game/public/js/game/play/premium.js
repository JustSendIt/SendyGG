// The Premium Club: Members' days are paid in
// SEND or ETH and sit in escrow until used; a pass NFT locked in the vault
// gets you in for free. Diamond Dave works the velvet rope.
//   The velvet rope    your membership card, days left, buy or hand back days
//   The pass vault     lock a pass NFT for free membership, or take it back
//   The members' lounge who's in, the cast joining, settling lapsed members
//   The manager's office prices, the pass collection, takings (owner only)
import { C, NET, call, fmtAmount, KIND, kindOf, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, live, refuse } from "../../screens/kit.js";
import { fmtEth } from "../../screens/farms/common.js"; // three more ETH decimals on the testnet
import { collectionName, collections, ensureEth, ensureSend, ethShortfall, nftName, nftsOf, now, who, jsonImage } from "../../screens/farms/common.js";
import { burst, flash, floatText, flyTo, pulse, shake } from "../../engine/juice.js";
import { countdown, grid, meter, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";

const DAVE = 4;
const PEPE = 7;
const PAPER = 3;
const MERLINA = 6;
const DAY = 86400;
const st = { days: 30n, eth: false, pass: null, passKey: null, chat: null };
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/** countdown() for a time still ahead; a plain "ready" chip once it has passed (so a redraw never re-rings it). */
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-premium-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const cur = (send, eth, d = 0) => `${fmtSend(send, d)}${eth ? ` + ${fmtEth(eth, 4)}` : ""}`;
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v < 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount`);
  }
};

/**
 * A token's card image, read with a plain call so it never ticks another
 * building's Codex: a drop shows its own token URI's picture, anything else
 * the diamond's on-chain card (the Card Museum teaches those).
 */
function tokenImg(id, { cls, alt = "Token card" } = {}) {
  const img = h(`img.${cls}`, { alt, loading: "lazy", decoding: "async" });
  (async () => {
    let src = null;
    try {
      if (kindOf(id) === KIND.DROP) {
        const s = jsonImage(await call(G.diamond, "DropViewFacet", "dropTokenURI", [BigInt(id)], me()));
        if (typeof s === "string" && /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/.test(s)) src = s;
      }
    } catch {}
    try {
      src ??= `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(await call(G.diamond, "UriFacet", "uriSvgOf", [BigInt(id)], me()))))}`;
    } catch {}
    if (src) img.src = src;
    else img.replaceWith(h("div.fx-nftph", { "aria-hidden": "true" }, "🎟️"));
  })();
  return img;
}

export default {
  hostWho: DAVE,
  async host() {
    const s = await view("PremiumViewFacet", "premiumStatusOf", [me()]).catch(() => null);
    if (s?.active) return "Evening, member. Straight past the rope. Your card's still good, I checked the books.";
    return "Members only past the rope. Days are paid in SEND or ETH, and what you don't use comes back if you leave. Or lock a pass and walk right in.";
  },
  intro: [
    { who: DAVE, text: "Diamond Dave. I run the door at the Premium Club, the members' lounge." },
    { who: DAVE, text: "Buy days in SEND or ETH. Your payment sits in escrow and is earned a second at a time, so if you hand your card back I refund the days you didn't use." },
    { who: DAVE, text: "Or lock a pass NFT in our vault: as long as it stays there, you're a member. Take it out, and you're back outside the rope." },
  ],

  async ready() {
    const [s, t] = await Promise.all([view("PremiumViewFacet", "premiumStatusOf", [me()]), now()]);
    if (s.subscribed && Number(s.expiresAt) - t < DAY && Number(s.cancelOrExtendAt) <= t) return { count: 1, text: "Your Premium Club card runs out within a day: extend it" };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/premium.css");
    st.chat = h("div.pl-premium-chat", { "aria-live": "polite" });
    root.append(grid(rope(), vault(), lounge(), fold("👑 Owner's desk", "prices, the pass collection, takings", "Settings only the diamond's owner can change; anyone else is refused", office())));
    const timer = setInterval(() => document.querySelector(".pl-premium-card")?.classList.toggle("is-shine"), 4200);
    return () => clearInterval(timer);
  },
};

// --- the velvet rope: your card ---------------------------------------------------------------------
function rope() {
  const scene = live(async () => {
    const [s, sub, paid, t] = await Promise.all([view("PremiumViewFacet", "premiumStatusOf", [me()]), view("PremiumViewFacet", "premiumSubscriptionOf", [me()]), view("PremiumViewFacet", "premiumPaidBy", [me()]), now()]);
    const [isActive, hasSub] = await Promise.all([view("PremiumViewFacet", "premiumIsActive", [me()]), view("PremiumViewFacet", "premiumHasSubscription", [me()])]);
    const total = hasSub ? Math.max(1, Math.round((Number(sub.expiresAt) - Number(sub.startedAt)) / DAY)) : 0;
    const left = hasSub ? Math.max(0, (Number(sub.expiresAt) - t) / DAY) : 0;
    const card = h(
      `div.pl-premium-card${isActive ? ".is-active" : ".is-lapsed"}`,
      { "data-tip": "Your membership card, read from premiumStatusOf, premiumIsActive and premiumSubscriptionOf" },
      h("div.pl-premium-kicker", "SEND · PREMIUM CLUB"),
      h("div.pl-premium-name.display", P.name || "Member"),
      h("div.pl-premium-state", isActive ? (s.passActive && !hasSub ? "🎟️ Member by pass" : "⭐ Member") : s.passLocked ? "🎟️ Pass counting in…" : "Not a member"),
      hasSub
        ? h("div.pl-premium-left", h("small", "Days left"), clock(sub.expiresAt, t, { prefix: "", ready: "Expired", tip: "Counts down on the chain's clock (premiumSubscriptionOf.expiresAt)", onReady: () => chat(DAVE, "Your days are up. Card's void until you buy more.") }))
        : h("div.pl-premium-left", h("small", s.passActive ? "Pass member" : "No days bought"), s.passActive ? h("b", "while it's locked") : null),
      s.passLocked ? h("div.pl-premium-passmini", tokenImg(s.passTokenId, { cls: "pl-premium-passimg", alt: "Your locked pass" })) : null,
    );
    return h(
      "div.pl-premium-door",
      h(`div.pl-premium-rope${isActive ? ".is-open" : ""}`, { "aria-hidden": "true" }, h("i.pl-premium-post"), h("i.pl-premium-cord"), h("i.pl-premium-post")),
      card,
      h(
        "div.stack",
        hasSub ? meter({ label: "Membership", value: left, max: total, kind: left < 1 ? "red" : "gold", icon: "⭐", text: `${(Math.floor(left * 10) / 10).toFixed(1)} of ${total} days`, tip: "Days left of the period you paid for" }) : null,
        h("div.pl-premium-purse", stat({ label: "In escrow", value: cur(s.escrowSend, s.escrowEth), icon: "🔐", tip: "Your payment, held until used (premiumStatusOf)" }), stat({ label: "Refund if you leave", value: cur(s.refundSend, s.refundEth, 2), icon: "↩️", kind: "green", tip: "paid × time left ÷ period: what premiumCancel would return now" }), stat({ label: "Paid in all", value: cur(paid.send, paid.eth), icon: "🧾", tip: "premiumPaidBy: everything you ever paid the club" })),
        hasSub ? h("div.row", h("span.chip", { "data-tip": "Canceling or extending needs 1 day since your last purchase" }, "Cancel or extend ", clock(s.cancelOrExtendAt, t, { prefix: "in", ready: "now", onReady: () => pulse(document.querySelector('[data-fn~="PremiumFacet.premiumCancel"]')) }))) : null,
      ),
    );
  });
  const dayRow = h("div.row.pl-premium-days");
  const quote = live(async () => {
    const cfg = await view("PremiumViewFacet", "premiumConfig");
    if (st.eth && !cfg.ethPerMonth) return h("p.pl-premium-quote", "Ξ No ETH price yet: the manager hasn't set one (premiumSetPrices). Pay in SEND, or ask the owner.");
    const q = await view("PremiumViewFacet", "premiumQuote", [st.days, st.eth]);
    return h("p.pl-premium-quote", { "data-tip": "premiumQuote: a 30-day month costs the monthly price; other lengths pro rata, rounded up" }, `🎟️ ${st.days} day${st.days === 1n ? "" : "s"}: ${st.eth ? fmtEth(q, 5) : fmtSend(q, 0)}`);
  });
  const draw = () =>
    clear(
      dayRow,
      [1n, 7n, 30n, 90n, 365n].map((d) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.days === d), "data-tip": `Buy ${d} day${d === 1n ? "" : "s"} of membership`, onclick: () => ((st.days = d), draw(), quote.redraw(), bar.redraw()) }, d === 365n ? "1 year" : `${d} day${d === 1n ? "" : "s"}`)),
      h("span.pl-premium-sep", { "aria-hidden": "true" }, "·"),
      [false, true].map((e) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.eth === e), "data-tip": e ? "Pay in ETH from your ledger (topped up from your wallet)" : "Pay in SEND from your ledger (topped up from your wallet)", onclick: () => ((st.eth = e), draw(), quote.redraw(), bar.redraw()) }, e ? "Ξ Pay ETH" : "🪙 Pay SEND")),
    );
  draw();
  // the main action: buy or extend when the club takes it; inside the 1-day hold, lock a pass or let a day pass
  const bar = live(async () => {
    const [s, cfg, t] = await Promise.all([view("PremiumViewFacet", "premiumStatusOf", [me()]), view("PremiumViewFacet", "premiumConfig"), now()]);
    if (st.eth && !cfg.ethPerMonth) (st.eth = false), draw(), quote.redraw();
    const held = s.subscribed && Number(s.cancelOrExtendAt) > t;
    if (!held) return h("div.station-actions", buyVerb(true, s.subscribed), s.subscribed ? cancelVerb() : null);
    const canLock = await lockable();
    if (!NET.timeMachine)
      // the testnet's day is a real one: lock a pass meanwhile (or fetch one), with the hold counting down beside it
      return h("div.station-actions", canLock ? lockVerb(true) : passVerb(true), countdown(Number(s.cancelOrExtendAt), { prefix: "⏳ Extend or hand back in", ready: "✅ You may extend or hand back now", tip: "premiumStatusOf.cancelOrExtendAt: a day after your last purchase. The testnet runs on real time.", onReady: () => bar.redraw() }));
    return h("div.station-actions", canLock ? lockVerb(true) : waitVerb(true), canLock ? waitVerb(false) : null);
  });
  return station({
    icon: "🍸",
    title: "The velvet rope",
    desc: "Buy members' days and Dave lifts the rope. Extending adds days to your card; handing it back refunds the unused share.",
    wide: true,
    glow: true,
    children: [scene, dayRow, quote, st.chat, bar],
  });
}

/** Buys (or extends) the days picked, in the currency picked. */
function buyVerb(big, extend) {
  return verb(extend ? `Extend by ${st.days} days` : `Buy ${st.days} days`, "premiumSubscribe: buys or extends your membership for the days picked, paid from your ledger (SEND or ETH, topped up from your wallet), at most the quote. Extending needs 1 day since your last purchase.", async () => {
    const q = await view("PremiumViewFacet", "premiumQuote", [st.days, st.eth]);
    if (!st.eth) await ensureSend(q);
    return sendAs("PremiumFacet", "premiumSubscribe", [st.days, st.eth, q], { value: st.eth ? await ethShortfall(q) : 0n, label: `Buy ${st.days} days of premium` });
  }, {
    icon: "⭐", big, kind: big ? "primary" : "ghost", fn: "PremiumFacet.premiumSubscribe", step: big ? "f-premium" : null, xp: 30, sound: "unlock", done: "Welcome to the club",
    after: (r, b) => {
      const e = eventOf(r, "PremiumSubscribed");
      const card = document.querySelector(".pl-premium-card");
      flyTo(b, card ?? b, { icon: e?.paidInEth ? "Ξ" : "🪙", count: 8 });
      flash("rgba(255,179,64,.3)", 320);
      setTimeout(() => {
        const c = document.querySelector(".pl-premium-card");
        burst(c, { kind: "stars", count: 40 });
        c?.classList.add("is-stamp");
      }, 500);
      if (e) floatText(b, `+${e.days_} days`, { kind: "gain", big: true });
      chat(DAVE, extend ? "More days on the card. Your seat's warm." : "Welcome in. Mind the step, and don't touch the diamond wallpaper.");
    },
  });
}
const cancelVerb = () =>
  verb("Hand back your card", "premiumCancel: ends your membership now and refunds the unused share of what you paid, in the currency you paid. Needs 1 day since your last purchase.", () => sendAs("PremiumFacet", "premiumCancel", [], { label: "Hand back the Premium card" }), {
    icon: "↩️", kind: "ghost", fn: "PremiumFacet.premiumCancel", xp: 10, sound: "purse", done: "Card handed back",
    after: (r, b) => {
      const e = eventOf(r, "PremiumCancelled");
      if (e) floatText(b, `↩ ${cur(e.refundSend, e.refundEth, 2)}`, { kind: "gain" });
      shake(document.querySelector(".pl-premium-card"), 5, 260);
      chat(DAVE, "Card's cut. Your unused days are back in your ledger, to the second.");
    },
  });
const waitVerb = (big) => verb("Wait a day", "Time machine: moves your private chain's clock forward 1 day (it mines one empty block), so days tick by and the 1-day hold passes", () => timeTravel(DAY), { icon: "⏩", big, kind: big ? "primary" : "ghost", step: big ? "f-premium" : null, xp: 5, quest: "time", sound: "time", done: "A day passes", local: true });
/** Walks to the NFT Gallery, where the pass collection is minted. */
const passVerb = (big) => verb("Get a pass at the Gallery", "Walks to the NFT Gallery: mint one of the pass collection there (dropMint), then lock it here for membership while it stays in the vault", async () => true, { icon: "🎟️", big, kind: big ? "primary" : "ghost", step: big ? "f-premium" : null, done: "Off to the Gallery", after: () => (go("loc/drop")) });
/** Locks a pass (the one picked in the vault, or your first). */
const lockVerb = (big) =>
  verb("Lock my pass", "premiumLockPass: moves the picked pass NFT (or your first one) from your ledger into the club's vault (heroes must be idle); you're a member while it stays there", async () => {
    const key = (await view("PremiumViewFacet", "premiumConfig")).passKey;
    if (!key) throw refuse("The manager hasn't picked a pass collection yet (premiumSetPass at the Owner's desk).");
    const mine = await nftsOf(me(), key);
    const pass = mine.includes(st.pass) ? st.pass : mine[0];
    if (pass === undefined) throw refuse("You hold no pass: mint one from the pass collection at the NFT Gallery.");
    return sendAs("PremiumFacet", "premiumLockPass", [pass], { label: "Lock a premium pass" });
  }, { icon: "🔒", big, kind: big ? "primary" : "ghost", fn: "PremiumFacet.premiumLockPass", step: big ? "f-premium" : null, xp: 20, sound: "unlock", fx: "magic", done: "Pass locked", after: () => chat(DAVE, "Into the vault it goes. Give it a few seconds to clear.") });
/** Whether you hold a pass you could lock now. */
async function lockable() {
  const cfg = await view("PremiumViewFacet", "premiumConfig");
  if (!cfg.passKey) return false;
  const pass = await view("PremiumViewFacet", "premiumPassOf", [me()]);
  return !pass.locked && (await nftsOf(me(), cfg.passKey)).length > 0;
}

// --- the pass vault ------------------------------------------------------------------------------------
function vault() {
  const vaultBar = live(async () => {
    const pass = await view("PremiumViewFacet", "premiumPassOf", [me()]);
    if (pass.locked) return h("div.station-actions", verb("Take my pass back", "premiumUnlockPass: returns your locked pass to your ledger; membership from it ends at once", () => sendAs("PremiumFacet", "premiumUnlockPass", [], { label: "Unlock the premium pass" }), { icon: "🔓", kind: "ghost", fn: "PremiumFacet.premiumUnlockPass", xp: 10, sound: "purse", done: "Pass returned" }));
    return (await lockable()) ? h("div.station-actions", lockVerb(false)) : null;
  });
  const body = live(async () => {
    const cfg = await view("PremiumViewFacet", "premiumConfig");
    st.passKey = cfg.passKey;
    if (!cfg.passKey) return h("div.pl-premium-empty", h("span", { "aria-hidden": "true" }, "🎟️"), h("p", "No pass collection yet. The manager picks one in the office (premiumSetPass): an NFT Gallery drop, every hero, every gear piece or every stake position."));
    const [name, pass, t] = await Promise.all([collectionName(cfg.passKey), view("PremiumViewFacet", "premiumPassOf", [me()]), now()]);
    if (pass.locked) {
      const at = Number(pass.lockedAt) + Number(cfg.passActivationDelay);
      return h(
        "div.pl-premium-locked",
        h("div.pl-premium-slot", tokenImg(pass.tokenId, { cls: "pl-premium-passimg", alt: "Your locked pass" })),
        h(
          "div.stack",
          h("b", await nftName(pass.tokenId)),
          h("small.mute", `Locked in the vault (premiumPassOf). It counts ${Number(cfg.passActivationDelay)} s after locking.`),
          h("span.chip.gold", { "data-tip": "Passes count after a short activation delay" }, clock(at, t, { prefix: "Counts in", ready: "🎟️ Pass active", onReady: () => (burst(document.querySelector(".pl-premium-slot"), { kind: "stars", count: 30 }), chat(DAVE, "Pass checks out. In you go.")) })),
        ),
      );
    }
    const mine = await nftsOf(me(), cfg.passKey);
    if (!mine.length) return h("div.pl-premium-empty", h("span", { "aria-hidden": "true" }, "🎟️"), h("p", `Passes are ${name}. You hold none: mint one at the NFT Gallery.`));
    if (!mine.some((id) => id === st.pass)) st.pass = mine[0];
    const tiles = await Promise.all(
      mine.slice(0, 8).map(async (id) => {
        const ok = await view("PremiumViewFacet", "premiumIsPass", [id]);
        return h(
          `button.pl-premium-pick${id === st.pass ? ".is-on" : ""}`,
          { type: "button", "aria-pressed": String(id === st.pass), "data-tip": `${ok ? "A valid pass" : "Not a pass"} (premiumIsPass): pick it to lock`, onclick: () => ((st.pass = id), body.redraw()) },
          tokenImg(id, { cls: "pl-premium-passimg", alt: "Pass" }),
          h("span", await nftName(id)),
        );
      }),
    );
    return h("div.stack", h("small.mute", `Passes: ${name}. Pick one to lock.`), h("div.pl-premium-picks", tiles));
  });
  return station({
    icon: "🎟️",
    title: "The pass vault",
    desc: "Lock one pass NFT in the club's vault and you're a member while it stays there. Unlocking hands it back and ends that membership at once.",
    children: [body, vaultBar],
  });
}

// --- the members' lounge ------------------------------------------------------------------------------
let expired = [];
function lounge() {
  const body = live(async () => {
    const [n, s, t] = await Promise.all([view("PremiumViewFacet", "premiumSubscriberCount"), view("PremiumViewFacet", "premiumStats"), now()]);
    const list = n ? await view("PremiumViewFacet", "premiumSubscribers", [0n, 50n]) : [];
    const first = n ? await view("PremiumViewFacet", "premiumSubscriberAt", [0n]) : null;
    expired = [];
    const rows = await Promise.all(
      [...list].map(async (u) => {
        const [act, subd, sub] = await Promise.all([view("PremiumViewFacet", "premiumIsActive", [u]), view("PremiumViewFacet", "premiumHasSubscription", [u]), view("PremiumViewFacet", "premiumSubscriptionOf", [u])]);
        if (!subd && (sub.escrowSend || sub.escrowEth)) expired.push(u);
        return h(
          `div.pl-premium-member${act ? ".is-in" : ""}`,
          h("span.pl-premium-face", { "aria-hidden": "true" }, act ? "🥂" : "🚪"),
          h("b", who(u), first && u.toLowerCase() === first.toLowerCase() ? h("small.mute", " · first member") : null),
          subd ? clock(sub.expiresAt, t, { prefix: "", ready: "lapsed", tip: "Time left on their card" }) : h("span.chip", act ? "by pass" : sub.escrowSend || sub.escrowEth ? "lapsed, unsettled" : "lapsed"),
        );
      }),
    );
    return h(
      "div.stack",
      h("div.pl-premium-purse", stat({ label: "Members in", value: `${s.activeSubscribers} / ${s.subscribers}`, icon: "🥂", tip: "premiumStats: active members of everyone who ever joined" }), stat({ label: "Passes in the vault", value: String(s.passesLocked), icon: "🎟️" }), stat({ label: "Earned so far", value: cur(s.realisedSend, s.realisedEth), icon: "💰", kind: "gold", tip: `premiumStats: revenue the club has earned from used days; ${cur(s.refundedSend, s.refundedEth)} refunded, ${cur(s.escrowSend, s.escrowEth)} still in escrow` })),
      rows.length ? h("div.pl-premium-members", rows) : h("p.dim", "The lounge is empty. Be the first in."),
      expired.length ? h("p.pl-premium-hint", `🧾 ${expired.length} lapsed member${expired.length === 1 ? "" : "s"} still hold escrow: settle them.`) : null,
      expired.length
        ? h(
            "div.station-actions",
            verb("Settle the lapsed", "premiumReconcileMany: releases every lapsed member's leftover escrow into the club's earnings. Anyone may.", () => sendAs("PremiumFacet", "premiumReconcileMany", [expired], { label: "Settle lapsed members" }), { icon: "🧾", kind: "gold", fn: "PremiumFacet.premiumReconcileMany", xp: 15, sound: "stamp", fx: "coins", done: "Lapsed members settled" }),
            verb("Settle just one", "premiumReconcile: settles one lapsed member's escrow (the first unsettled one)", () => sendAs("PremiumFacet", "premiumReconcile", [expired[0]], { label: "Settle one member" }), { icon: "🧾", kind: "ghost", fn: "PremiumFacet.premiumReconcile", xp: 10, sound: "stamp", done: "Settled" }),
          )
        : null,
    );
  });
  const castJoin = (i, days, eth) => async () => {
    const from = C.accounts[i];
    const q = await view("PremiumViewFacet", "premiumQuote", [days, eth]);
    if (eth) await ensureEth(q, from);
    else await ensureSend(q, from);
    return sendAs("PremiumFacet", "premiumSubscribe", [days, eth, q], { from, label: `${nm(i)} buys ${days} days of premium` });
  };
  return station({
    icon: "🛋️",
    title: "The members' lounge",
    desc: "Who's inside, and for how long. When a card lapses its escrow waits to be settled into the club's earnings; anyone may settle it.",
    children: [body],
    actions: [
      verb("Pepe joins for 30 days", "Pepe calls premiumSubscribe for 30 days, paid in SEND from his own account", castJoin(PEPE, 30n, false), { icon: "🐸", kind: "ghost", fn: "PremiumFacet.premiumSubscribe", xp: 10, sound: "unlock", done: "Pepe joined", after: () => chat(PEPE, "Premium frog, reporting in.") }),
      verb("Paper Hands tries a day", "Paper Hands calls premiumSubscribe for just 1 day, in SEND: he never commits", castJoin(PAPER, 1n, false), { icon: "🧻", kind: "ghost", fn: "PremiumFacet.premiumSubscribe", xp: 10, sound: "unlock", done: "Paper Hands joined for a day", after: () => chat(PAPER, "One day. Just to see. I can always leave.") }),
      verb("Merlina pays in ETH", "Merlina calls premiumSubscribe for 7 days paid in ETH (needs an ETH price from the manager)", castJoin(MERLINA, 7n, true), { icon: "🧙", kind: "ghost", fn: "PremiumFacet.premiumSubscribe", xp: 10, sound: "gem", done: "Merlina joined", after: () => chat(MERLINA, "Seven days of velvet. Paid in the old coin.") }),
    ],
  });
}

// --- the manager's office (owner) ----------------------------------------------------------------------
function office() {
  const ps = h("input", { type: "number", min: 0, step: "any", value: "100000", "aria-label": "SEND per month", "data-tip": "Price of 30 days in SEND (must be above 0)" });
  const pe = h("input", { type: "number", min: 0, step: "any", value: "0.01", "aria-label": "ETH per month", "data-tip": "Price of 30 days in ETH (0 turns ETH payment off)" });
  const passSel = h("select", { "aria-label": "Pass collection", "data-tip": "Which collection counts as a premium pass" });
  let filled = false;
  const books = live(async () => {
    const [cfg, esc, s] = await Promise.all([view("PremiumViewFacet", "premiumConfig"), view("PremiumViewFacet", "premiumEscrow"), view("PremiumViewFacet", "premiumStats")]);
    if (!filled) {
      filled = true;
      ps.value = fmtAmount(cfg.sendPerMonth, 18, 0).replace(/,/g, "");
      if (cfg.ethPerMonth) pe.value = fmtAmount(cfg.ethPerMonth, 18, 6).replace(/,/g, "");
    }
    if (document.activeElement !== passSel) {
      const cols = await collections();
      const keep = passSel.value || String(cfg.passKey || "");
      clear(passSel, cols.length ? cols.map((c) => h("option", { value: String(c.key), selected: String(c.key) === keep }, c.label)) : h("option", { value: "" }, "No collections yet: launch a drop"));
    }
    return h(
      "div.stack",
      rewards([
        { icon: "🪙", text: `${fmtSend(cfg.sendPerMonth, 0)} a month`, kind: "green" },
        { icon: "Ξ", text: cfg.ethPerMonth ? `${fmtEth(cfg.ethPerMonth, 4)} a month` : "no ETH price", kind: cfg.ethPerMonth ? "ice" : "" },
        { icon: "🎟️", text: cfg.passKey ? `pass: ${await collectionName(cfg.passKey)}` : "no pass collection" },
      ]),
      h("small.mute", { "data-tip": "premiumConfig and premiumEscrow" }, `A month is ${Number(cfg.month) / DAY} days; at most ${cfg.maxDays} days a purchase; 1-day hold before cancel or extend. Takings ready for the treasury: ${cur(s.earnedSend, s.earnedEth, 2)} (escrow ${who(esc)}).`),
    );
  });
  return station({
    icon: "🗝️",
    title: "The manager's office",
    desc: "The diamond's owner sets the monthly prices, picks which collection counts as a pass, and sends the club's earned takings to the treasury.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the diamond (NotContractOwner)" }],
    children: [books, h("div.pl-premium-form", h("label.field", "SEND / month", ps), h("label.field", "ETH / month", pe)), h("label.field", "Pass collection", passSel)],
    actions: [
      verb("Set prices", "premiumSetPrices: monthly prices for new purchases (SEND must be above 0; ETH 0 turns ETH off). Only the diamond's owner may.", () => sendAs("PremiumFacet", "premiumSetPrices", [wei(ps, "SEND price"), wei(pe, "ETH price")], { label: "Set premium prices" }), { icon: "🏷️", kind: "ghost", fn: "PremiumFacet.premiumSetPrices", xp: 10, done: "Prices set" }),
      verb("Make it the pass", "premiumSetPass: NFTs of the chosen collection can be locked for free membership. Only the diamond's owner may.", () => {
        if (!passSel.value) throw refuse("Launch a drop at the NFT Gallery first: it becomes the pass collection.");
        return sendAs("PremiumFacet", "premiumSetPass", [BigInt(passSel.value)], { label: "Set the pass collection" });
      }, { icon: "🎟️", kind: "ghost", fn: "PremiumFacet.premiumSetPass", xp: 10, sound: "stamp", done: "Pass collection set" }),
      verb("Send takings to treasury", "premiumWithdrawToTreasury: sends the club's earned (used-up) revenue to the treasury. Only the diamond's owner may.", () => sendAs("PremiumFacet", "premiumWithdrawToTreasury", [], { label: "Premium takings to treasury" }), { icon: "🏦", kind: "gold", fn: "PremiumFacet.premiumWithdrawToTreasury", xp: 10, sound: "cashout", fx: "coins", done: "Takings sent to the treasury" }),
    ],
  });
}
