// Crossroads Inn: referrals in Send Valley (ReferralFacet), kept by Pepe.
// Name who brought you once; your referrer then earns a share of the toll on
// every swap you make over the Fee Mill's toll bridge, as long as they hold the
// veSEND minimum. Referrers collect their ledger ETH a week after their first
// referral.
//   The signpost        name your referrer, or switch every 30 days
//   Your tab            what you earn as a referrer, and collecting it
//   The common room     who names whom, drawn around the inn's table
//   Recruit the regulars the cast sign up under you, and swap over the bridge
//   The watchdog        stamp referrers under the minimum, disarm forfeits
//   Innkeeper's ledger  the owner's bans, forfeits, marks and the share
import { C, NET, getAddress, timeTravel } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, pct, refuse, span } from "../../screens/kit.js";
import { E18, ETH, SEND, ZERO, ensureSend, ethAmount, ethText, num, otherThan, sig, tryView, now, who } from "../../screens/farms/common.js";
import { castSwap } from "../../screens/farms/dex.js";
import { burst, countUp, floatText, flyTo, reveal } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { whole as int } from "../../helpers.js";

const DAY = 86400;
const OWNER = "Only the diamond's owner may; anyone else is refused (onlyOwner).";
const meIdx = () => P.player ?? 0;
const nameOfIdx = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const idxOf = (addr) => C.accounts.findIndex((a) => a.toLowerCase() === String(addr).toLowerCase());
const castLine = (i, label) => `${CAST[i].emoji} ${CAST[i].name()}: ${label}`;
/** A collapsed drawer of secondary stations under the main ones, so the page stays short (on phones most of all). */
const fold = (title, tip, ...stations) => h("details.pl-referral-fold", h("summary.pl-referral-foldsum", { "data-tip": tip }, title), grid(...stations));
/** Every owner-only station, folded away at the bottom: shown to everyone, playable by the owner. */
const ownerDesk = (...stations) => fold("👑 Owner's desk", "The innkeeper's ledger: bans, forfeits, marks and the share. Anyone may look; only the diamond's owner may use it (others are refused by the contract).", ...stations);
const poolIdOf = () => tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n).then((x) => x ?? 0n);
const shown = new Map();
function rolling(key, value, format) {
  const el = h("span.pl-referral-roll", format(value));
  const prev = shown.get(key);
  shown.set(key, value);
  if (prev !== undefined && prev !== value) requestAnimationFrame(() => countUp(el, prev, value, { ms: 900, format }));
  return el;
}
const eth6 = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
/** "3m ago", or "just now" when no time has passed (span says "now"). */
const agoText = (sec) => (Number(sec) <= 0 ? "just now" : `${span(Number(sec))} ago`);

/** Opens a veSEND position for `addr` at the Staking Temple: SEND from their ledger (topped up from their wallet). */
async function lockAtTemple(addr, amount = 1_000_000n * E18, days = 30) {
  if (!P.world.modules.staking) throw refuse("The Staking Temple isn't built yet, so nobody has veSEND. Build it on the map first.");
  await ensureSend(amount, addr);
  const i = idxOf(addr);
  return sendAs("StakingFacet", "stakeLock", [amount, BigInt(days * DAY)], { from: addr, label: i === meIdx() ? "Lock SEND for veSEND" : castLine(i, "locks SEND for veSEND") });
}

export default {
  hostWho: 7,
  host: async () => {
    const i = await view("ReferralFacet", "referralInfo", [me()]).catch(() => null);
    if (i && i.pending > 0n) return `Gm! You've got ${sig(num(i.pending), 4)} ETH on your tab, ser. Collect it once the week is up.`;
    if (i && i.referrer !== ZERO) return `You came in with ${who(i.referrer)}. They earn a slice of every toll you pay at the Fee Mill. Now go bring in some frens of your own.`;
    return "Gm, traveler! Who brought you to the valley? Name them at the signpost and they share in your swap fees. Bring frens yourself and you earn too.";
  },
  intro: [
    { who: 7, text: "Gm gm! Pepe the Hodler, keeper of the Crossroads Inn. Every traveler here came in with someone." },
    { who: 7, text: "Name your referrer once. After that, every swap you make over the Fee Mill's toll bridge pays them a share of the toll, as long as they hold 10,000 veSEND." },
    { act: "point", text: "Bring frens in under you and the same goes for you: hold veSEND, let them trade, and collect your tab a week after your first referral." },
  ],

  /** The badge: earnings ready to collect. */
  async ready(ctx) {
    const [i, t] = await Promise.all([view("ReferralFacet", "referralInfo", [me()]), now()]);
    if (i.pending > 0n && i.registeredAt && t >= Number(i.claimableAt) && !i.banned) return { count: 1, text: `Crossroads Inn: ${sig(num(i.pending), 4)} ETH of referral earnings to collect` };
    return null;
  },

  async play(root) {
    useCss("css/play/referral.css");
    // the first regular free to sign up under you, so the recruit button starts on someone it works for
    const mine = await view("ReferralFacet", "referralInfo", [me()]);
    let free = null;
    for (const k of CAST.map((_, x) => x).filter((x) => x !== meIdx() && C.accounts[x])) {
      const info = await view("ReferralFacet", "referralInfo", [C.accounts[k]]);
      if (info.referrer === ZERO && mine.referrer.toLowerCase() !== C.accounts[k].toLowerCase()) {
        free = k;
        break;
      }
    }
    const room = commonRoom();
    const sign = signpost(room);
    const tab = yourTab();
    const regs = regulars(room, free);
    root.append(grid(sign.station, tab.station, regs.station, room.station), fold("🐕 The watchdog", "Anyone may stamp a referrer under the veSEND minimum, or disarm a forfeit once they're back over it", watchdog()), ownerDesk(innkeeper()));
    // one glowing station and one big button: the next thing that can actually succeed
    const focus = async () => {
      const [i, kids, t] = await Promise.all([view("ReferralFacet", "referralInfo", [me()]), view("ReferralFacet", "referralRefereesOf", [me()]), now()]);
      const claimable = i.pending > 0n && i.registeredAt && t >= Number(i.claimableAt) && !i.banned;
      let next;
      if (i.referrer === ZERO) next = [sign.station, sign.nameV];
      else if (claimable) next = [tab.station, tab.collectV];
      else if (!i.qualified) next = [tab.station, tab.lockV];
      else if (!kids.length || !i.pending || !NET.timeMachine) next = [regs.station, regs.moveV]; // on the testnet the week is real: the tab's countdown shows it
      else next = [tab.station, tab.weekV];
      for (const st of [sign.station, tab.station, regs.station]) st.classList.toggle("station-glow", st === next[0]);
      for (const v of [sign.nameV, tab.collectV, tab.lockV, tab.weekV, regs.moveV]) v.classList.toggle("verb-big", v === next[1]);
    };
    G.refreshers.add(() => focus().catch(() => {}));
    await focus().catch(() => {});
  },
};

// --- the signpost: name your referrer --------------------------------------------------------------
function signpost(room) {
  let pick = otherThan(7);
  const picker = castPicker({ value: pick, skip: [meIdx()], onPick: (i) => (pick = i), label: "Who brought you?" });
  // the testnet is shared: a friend who brought you is another player's wallet, named by address
  const friend = NET.testnet ? h("input.pl-referral-addr", { type: "text", spellcheck: "false", autocomplete: "off", placeholder: "or another player's wallet: 0x…", "aria-label": "Another player's wallet address", "data-tip": "Paste the wallet address of the player who brought you; leave it empty to name the character picked above" }) : null;
  /** The referrer to name: the pasted wallet when there is one, else the character picked. */
  const target = () => {
    const raw = friend?.value.trim();
    if (!raw) return C.accounts[picker.read()];
    let a;
    try {
      a = getAddress(raw);
    } catch {
      throw refuse(`"${raw.slice(0, 20)}" is not a wallet address.`);
    }
    if (a.toLowerCase() === me().toLowerCase()) throw refuse("You can't name yourself as your own referrer.");
    return a;
  };
  const mine = live(async () => {
    const [i, cfg, t] = await Promise.all([view("ReferralFacet", "referralInfo", [me()]), view("ReferralFacet", "referralConfig", []), now()]);
    if (i.referrer === ZERO) return h("div.pl-referral-sign", h("span.pl-referral-signpost", { "aria-hidden": "true" }, "🪧"), h("div", h("b", "Nobody yet"), h("small.dim", "Pick who brought you, then nail their name to the signpost.")));
    const share = await view("ReferralFacet", "referralPreviewShare", [me(), E18]);
    const r = idxOf(i.referrer);
    return h(
      "div.stack",
      h(
        "div.pl-referral-sign.set",
        h("span.pl-referral-signpost", { "aria-hidden": "true" }, r >= 0 ? CAST[r].emoji : "🪧"),
        h("div", h("b", `You came in with ${who(i.referrer)}`), h("small.dim", `They earn ${pct(cfg.referralFeeBps)} of the toll on your swaps over the toll bridge${share ? "" : ", once they hold the veSEND minimum"}.`)),
      ),
      h("div.row", h("span.dim", "Switch referrer"), Number(i.nextReferrerChangeAt) > t ? countdown(Number(i.nextReferrerChangeAt), { prefix: "allowed in", ready: "allowed now", tip: "referralUpdate: at most once every 30 days" }) : h("span.chip.green", { "data-tip": "referralUpdate is allowed now" }, "allowed now")),
      h("small.dim", `On a 1 ETH toll, ${who(i.referrer)} would get ${sig(num(share), 4)} ETH right now (referralPreviewShare).`),
    );
  });
  const nameV = verb("Save who invited me", `referralSet: names the character you picked${NET.testnet ? " (or the wallet you pasted)" : ""} as your referrer, once and for all (switch later with referralUpdate)`, () => sendAs("ReferralFacet", "referralSet", [target()], { label: "Name a referrer" }), {
        icon: "✍️",
        fn: "ReferralFacet.referralSet",
        xp: 20,
        sound: "stamp",
        done: "Your referrer's name is on the signpost",
        after: (r, b) => {
          burst(b, { kind: "sparks", count: 24 });
          room.pulseSeat(picker.read());
        },
      });
  return {
    nameV,
    station: station({
      icon: "🪧",
      title: "The signpost",
      desc: "Who brought you to the valley? Name them once: no naming yourself, no loops, no banned referrers. You can switch every 30 days.",
      children: [mine, picker, friend],
      actions: [
        nameV,
        verb("Switch referrer", `referralUpdate: switches to the character you picked${NET.testnet ? " (or the wallet you pasted)" : ""}, at most once every 30 days`, () => sendAs("ReferralFacet", "referralUpdate", [target()], { label: "Switch referrer" }), { icon: "🔀", kind: "ghost", fn: "ReferralFacet.referralUpdate", xp: 15, sound: "stamp", done: "Referrer switched" }),
      ],
    }),
  };
}

// --- your tab: earning as a referrer ---------------------------------------------------------------
function yourTab() {
  const tab = live(async () => {
    const [i, cfg, t, kids] = await Promise.all([view("ReferralFacet", "referralInfo", [me()]), view("ReferralFacet", "referralConfig", []), now(), view("ReferralFacet", "referralRefereesOf", [me()])]);
    const min = num(cfg.minReferralStakePower);
    const power = num(i.votingPower);
    const ready = i.registeredAt && t >= Number(i.claimableAt);
    const steps = [
      [power >= min, `Hold ${int(min)} veSEND`],
      [kids.length > 0 || i.registeredAt > 0n, "Someone names you"],
      [i.totalEarned > 0n, "They pay a toll"],
      [Boolean(ready), "A week passes"],
      [i.lastClaimTime > 0n && i.totalEarned > 0n && i.pending === 0n, "Collect"],
    ];
    return h(
      "div.stack",
      stat({ label: "On your tab", value: rolling("pending", num(i.pending), eth6), unit: "ETH", icon: "🍺", kind: i.pending ? "gold" : "", tip: "referralInfo.pending: your earnings waiting to be collected" }),
      h(
        "div.row.pl-referral-tabnums",
        h("span.chip.green", { "data-tip": "referralInfo.totalEarned: everything your referees' tolls have paid you" }, "💰 Earned ever ", rolling("earned", num(i.totalEarned), eth6), " ETH"),
        h("span.chip.ice", { "data-tip": "referralRefereesOf(you): who names you right now" }, `🧑‍🤝‍🧑 ${kids.length} referee${kids.length === 1 ? "" : "s"}${kids.length ? `: ${kids.map((a) => CAST[idxOf(a)]?.emoji ?? "👤").join(" ")}` : ""}`),
      ),
      meter({ label: "Your veSEND vs the referrer minimum", value: Math.min(power, min), max: min || 1, kind: i.qualified ? "green" : "gold", icon: "🔒", text: `${int(power)} / ${int(min)}`, tip: "Referrers earn only while they hold at least the minimum voting power (from the Staking Temple) and aren't banned" }),
      h(
        "div.row",
        i.qualified ? h("span.chip.green", { "data-tip": "You qualify: your referees' tolls pay you" }, "✅ You qualify") : h("span.chip.gold", { "data-tip": "Below the minimum, your share stays in the mill for the stakers" }, "⏳ Not earning yet"),
        i.banned ? h("span.chip.red", { "data-tip": "Banned referrers get no share and cannot collect" }, "⛔ Banned") : null,
        i.registeredAt ? (ready ? h("span.chip.green", { "data-tip": "referralInfo.claimableAt has passed" }, "🍺 Tab can be collected") : countdown(Number(i.claimableAt), { prefix: "Collect in", ready: "🍺 Tab can be collected", tip: "minReferralAge: a week after your first referral" })) : null,
      ),
      h("ol.pl-referral-path", steps.map(([ok, text]) => h(`li${ok ? ".done" : ""}`, h("span", { "aria-hidden": "true" }, ok ? "✅" : "⬜"), " ", text))),
    );
  });
  const collectV = verb("Collect my tab", "referralClaim: pays your referral earnings into your ledger ETH, from a week after your first referral", async () => {
        const [i, t] = await Promise.all([view("ReferralFacet", "referralInfo", [me()]), now()]);
        if (!i.registeredAt) throw refuse("Nobody has named you as their referrer yet, so there is nothing on your tab.");
        if (!i.pending) throw refuse(i.qualified ? "Your tab is empty: your referees haven't paid a toll since you last collected." : "Your tab is empty: tolls pay you only while you hold the veSEND minimum. Lock SEND first.");
        if (t < Number(i.claimableAt)) throw refuse(`The innkeeper pays out a week after your first referral: ${span(Number(i.claimableAt) - t)} to go. ${NET.timeMachine ? "Try the time machine." : "Come back then: the testnet runs on real time."}`);
        return sendAs("ReferralFacet", "referralClaim", [], { label: "Collect referral earnings" });
      }, {
        icon: "💰",
        kind: "gold",
        fn: "ReferralFacet.referralClaim",
        xp: 30,
        quest: "claim",
        sound: "cashout",
        win: true,
        done: "Tab collected",
        after: async (r, b) => {
          const e = eventOf(r, "ReferralClaimed");
          flyTo(b, "#hud-eth", { icon: "💠", count: 12 });
          burst(b, { kind: "coins", count: 40 });
          if (e) await reveal({ title: `${sig(num(e.amount), 6)} ETH`, subtitle: "Your referral tab, paid in full", icon: "🍺", rarity: "rare", note: "Paid into your ledger ETH by referralClaim" });
        },
      });
  const lockV = verb("Lock 1M SEND for veSEND", "StakingFacet.stakeLock at the Staking Temple: locks 1,000,000 SEND for 30 days (about 450,000 veSEND), plenty for the referrer minimum. Your ledger is topped up from your wallet first.", () => lockAtTemple(me()), { icon: "🔒", kind: "ghost", xp: 20, sound: "chest", done: "SEND locked: you have veSEND" });
  const weekV = verb("+7 days", "Time machine: moves your private chain's clock a week forward (no transaction), when a first referral's tab can be collected", async () => (await timeTravel(7 * DAY), true), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "Time machine: +7 days", local: true });
  return {
    collectV,
    lockV,
    weekV,
    station: station({
      icon: "🍺",
      title: "Your tab at the inn",
      desc: "When travelers name you, a share of every toll they pay at the Fee Mill goes on your tab, while you hold enough veSEND. Collect it in ETH a week after your first referral.",
      children: [tab],
      actions: [collectV, lockV, weekV],
    }),
  };
}

// --- the common room: the referral web around the table ----------------------------------------------
function commonRoom() {
  const seatsAt = (n) => Array.from({ length: n }, (_, k) => {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / n;
    return { x: 50 + 37 * Math.cos(a), y: 50 + 38 * Math.sin(a) };
  });
  let lastPulse = null;
  const table = live(async () => {
    const people = CAST.map((_, i) => i).filter((i) => C.accounts[i]);
    const infos = await Promise.all(people.map((i) => view("ReferralFacet", "referralInfo", [C.accounts[i]])));
    const [count, cfg] = await Promise.all([view("ReferralFacet", "referralCount", []), view("ReferralFacet", "referralConfig", [])]);
    const others_ = people.filter((i) => i !== meIdx());
    const pos = new Map([[meIdx(), { x: 50, y: 50 }]]);
    seatsAt(others_.length).forEach((p, k) => pos.set(others_[k], p));
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "pl-referral-lines");
    const seats = [];
    people.forEach((i, k) => {
      const info = infos[k];
      const p = pos.get(i);
      if (info.referrer !== ZERO) {
        const j = idxOf(info.referrer);
        const q = pos.get(j);
        if (q) {
          const line = document.createElementNS(NS, "line");
          line.setAttribute("x1", p.x);
          line.setAttribute("y1", p.y);
          line.setAttribute("x2", q.x);
          line.setAttribute("y2", q.y);
          line.setAttribute("vector-effect", "non-scaling-stroke");
          line.setAttribute("class", `pl-referral-link${infos[people.indexOf(j)]?.qualified ? " paid" : ""}`);
          svg.append(line);
        }
      }
      seats.push(
        h(
          `div.pl-referral-seat${i === meIdx() ? ".me" : ""}${info.qualified ? ".paid" : ""}${info.banned ? ".banned" : ""}${lastPulse === i ? ".pulse" : ""}`,
          {
            style: { left: `${p.x}%`, top: `${p.y}%` },
            "data-cast": String(i),
            tabindex: "0",
            "data-tip": `${nameOfIdx(i)}${info.referrer !== ZERO ? `, came in with ${who(info.referrer)}` : ", named nobody"}. Referred ${info.totalReferred}, earned ${sig(num(info.totalEarned), 6)} ETH${info.pending ? `, ${sig(num(info.pending), 6)} on the tab` : ""}. ${sig(num(info.votingPower), 6)} veSEND${info.qualified ? " (earns)" : ""}${info.banned ? ". Banned." : ""}`,
          },
          h("span.pl-referral-seatface", { "aria-hidden": "true" }, CAST[i].emoji),
          h("small", i === meIdx() ? "You" : CAST[i].name()),
          info.totalReferred ? h("span.pl-referral-badge", { "aria-hidden": "true" }, String(info.totalReferred)) : null,
        ),
      );
    });
    lastPulse = null;
    return h(
      "div.stack",
      h("div.pl-referral-table", { role: "img", "aria-label": "Who names whom as their referrer" }, h("div.pl-referral-tabletop", { "aria-hidden": "true" }), svg, seats),
      h("div.pl-referral-legend", h("span", h("i.pl-referral-key.paid"), "pays: referrer holds the veSEND minimum"), h("span", h("i.pl-referral-key"), "unpaid: their share stays in the mill"), h("span", h("b.pl-referral-key.num", "2"), "how many name them")),
      h("small.dim", `${count} referrer${count === 1n ? "" : "s"} in the inn's book (referralCount). Referrers get ${pct(cfg.referralFeeBps)} of each toll.`),
      guestBook(count),
    );
  });
  return {
    pulseSeat: (i) => (lastPulse = i),
    station: station({
      icon: "🍻",
      title: "The common room",
      desc: "Everyone at the table, with a line from each traveler to the one who brought them. Green lines pay; gray ones wait until the referrer holds enough veSEND.",
      wide: true,
      children: [table],
    }),
  };
}

/** Every referrer in the inn's book (referralAt) with who names them now (referralRefereesOf). */
function guestBook(count) {
  const box = h("div.pl-referral-book");
  (async () => {
    const rows = [];
    for (let k = 0n; k < count && k < 12n; k++) {
      const r = await view("ReferralFacet", "referralAt", [k]);
      const kids = await view("ReferralFacet", "referralRefereesOf", [r.account]);
      rows.push(h("div.pl-referral-bookrow", h("b", who(r.account)), h("span.dim", "←"), h("span", kids.length ? kids.map((a) => who(a)).join(", ") : "nobody now"), h("span.chip", { "data-tip": "Earned / on the tab" }, `${sig(num(r.totalEarned), 4)} ETH${r.pending ? ` · ${sig(num(r.pending), 4)} waiting` : ""}`)));
    }
    clear(box, rows.length ? [h("small.pl-referral-booktitle", "The inn's book"), rows] : h("p.dim", "The book is empty: nobody has been named as a referrer yet."));
  })().catch(() => {});
  return box;
}

// --- recruit the regulars: the cast sign up and trade ---------------------------------------------
function regulars(room, free) {
  const people = CAST.map((_, k) => k).filter((k) => k !== meIdx() && C.accounts[k]);
  let pick = free ?? people[0];
  const status = h("div.pl-referral-regular", { "aria-live": "polite" });
  /** What the button does for the picked character: sign them up under you, send them over the bridge, or refuse a loop. */
  const modeOf = async (i) => {
    const [info, mine] = await Promise.all([view("ReferralFacet", "referralInfo", [C.accounts[i]]), view("ReferralFacet", "referralInfo", [me()])]);
    const myRef = mine.referrer.toLowerCase() === C.accounts[i].toLowerCase();
    return { info, mode: info.referrer !== ZERO ? "swap" : myRef ? "loop" : "signup", namesMe: info.referrer.toLowerCase() === me().toLowerCase() };
  };
  const moveV = verb(
    "Sign up under you",
    `The character you picked acts from their own account: with no referrer they name you (ReferralFacet.referralSet); once they have one they buy SEND with ${ethText(0.1)} ETH over the Fee Mill's toll bridge (FeeRouterFacet.feeRouterSwap), and their referrer earns a share of the toll if qualified`,
    async () => {
      const i = pick;
      const { info, mode } = await modeOf(i);
      if (mode === "loop") throw refuse(`${CAST[i].name()} is your own referrer: naming you back would make a loop, and the inn refuses loops. Pick someone else.`);
      if (mode === "signup") {
        const r = await sendAs("ReferralFacet", "referralSet", [me()], { from: C.accounts[i], label: castLine(i, "names you as referrer") });
        room.pulseSeat(i);
        return r;
      }
      if (!(await poolIdOf())) throw refuse("The SEND/ETH pool isn't open: open the Riverside Market first.");
      const r = await castSwap(i, "buy", ethAmount(0.1), { router: true });
      const e = eventOf(r, "ReferralFeeRecorded");
      const seat = document.querySelector(`.pl-referral-seat[data-cast="${idxOf(info.referrer)}"]`);
      const from = document.querySelector(`.pl-referral-seat[data-cast="${i}"]`);
      if (e && e.referrerShare > 0n && seat && from) {
        flyTo(from, seat, { icon: "💠", count: 6 });
        setTimeout(() => floatText(seat, `+${sig(num(e.referrerShare), 4)} ETH`, { kind: "gain", big: true }), 700);
      } else if (from) floatText(from, "no share: referrer unpaid", { kind: "info" });
      return r;
    },
    { icon: "✍️", xp: 15, sound: "stamp", done: "The regular made their move" },
  );
  const label = moveV.querySelector(".verb-label");
  const icon = moveV.querySelector(".verb-icon");
  let run = 0;
  const drawPick = async () => {
    const mine = ++run;
    const i = pick;
    const { info, mode, namesMe } = await modeOf(i);
    if (mine !== run) return;
    label.textContent = mode === "swap" ? "Send them over the bridge" : "Sign up under you";
    icon.textContent = mode === "swap" ? "🌉" : "✍️";
    clear(
      status,
      h("span.pl-referral-face", { "aria-hidden": "true" }, CAST[i].emoji),
      h("div.pl-referral-who", h("b", CAST[i].name()), h("small.dim", mode === "loop" ? "is your own referrer (no loops)" : info.referrer === ZERO ? "has named nobody yet: sign them up" : namesMe ? "came in with you: their tolls pay you" : `came in with ${who(info.referrer)}: their tolls pay them`)),
    );
  };
  const picker = castPicker({ value: pick, skip: [meIdx()], onPick: (i) => ((pick = i), drawPick().catch(() => {})), label: "Which regular?" });
  G.refreshers.add(() => drawPick().catch(() => {}));
  drawPick().catch(() => {});
  const pepe = otherThan(7), paper = otherThan(3);
  return {
    moveV,
    station: station({
      icon: "📣",
      title: "Recruit the regulars",
      desc: "Pick a regular: sign them up under you, then send them over the toll bridge and watch your tab fill. Or set up a whole chain in one go.",
      children: [picker, status],
      actions: [
        moveV,
        verb("Set up a referral chain", `${CAST[pepe].name()} names you and locks 1M SEND for veSEND; ${CAST[paper].name()} names ${CAST[pepe].name()}. Then each of them swaps over the toll bridge, so tolls flow up the chain. Every step is a real call from their own account (referralSet, StakingFacet.stakeLock, feeRouterSwap).`, async () => {
          if (!(await poolIdOf())) throw refuse("The SEND/ETH pool isn't open: open the Riverside Market first.");
          let r = null;
          const pi = await view("ReferralFacet", "referralInfo", [C.accounts[pepe]]);
          const myRef = (await view("ReferralFacet", "referralInfo", [me()])).referrer.toLowerCase();
          if (pi.referrer === ZERO && myRef !== C.accounts[pepe].toLowerCase()) r = await sendAs("ReferralFacet", "referralSet", [me()], { from: C.accounts[pepe], label: castLine(pepe, "names you as referrer") });
          if (!pi.qualified) r = await lockAtTemple(C.accounts[pepe]);
          const qi = await view("ReferralFacet", "referralInfo", [C.accounts[paper]]);
          if (qi.referrer === ZERO) r = await sendAs("ReferralFacet", "referralSet", [C.accounts[pepe]], { from: C.accounts[paper], label: castLine(paper, `names ${CAST[pepe].name()} as referrer`) });
          for (const i of [paper, pepe]) {
            const info = await view("ReferralFacet", "referralInfo", [C.accounts[i]]);
            if (info.referrer !== ZERO) r = await castSwap(i, "buy", ethAmount(0.1), { router: true });
          }
          return r;
        }, { icon: "🔗", kind: "gold", xp: 30, sound: "powerup", done: "The referral chain is running" }),
      ],
    }),
  };
}

// --- the watchdog: anyone may stamp and disarm ------------------------------------------------------
function watchdog() {
  let pick = otherThan(2);
  const status = live(async () => {
    const [i, t, cfg] = await Promise.all([view("ReferralFacet", "referralInfo", [C.accounts[pick]]), now(), view("ReferralFacet", "referralConfig", [])]);
    return rewards([
      { icon: "🔒", text: `${sig(num(i.votingPower), 6)} veSEND`, kind: i.votingPower >= cfg.minReferralStakePower ? "green" : "" },
      { icon: "🔎", text: i.belowStakeMarkedAt ? `Stamped ${agoText(t - Number(i.belowStakeMarkedAt))}` : "Not stamped", kind: i.belowStakeMarkedAt ? "" : "green" },
      { icon: "⏳", text: i.forfeitureArmedAt ? `Forfeit armed ${agoText(t - Number(i.forfeitureArmedAt))}` : "Not armed", kind: i.forfeitureArmedAt ? "" : "green" },
      { icon: "🍺", text: `${sig(num(i.pending), 6)} ETH on the tab`, kind: "ice" },
    ]);
  });
  const picker = castPicker({ value: pick, onPick: (i) => ((pick = i), status.redraw()), label: "Which referrer?" });
  return station({
    icon: "🐕",
    title: "The watchdog",
    desc: "Anyone may stamp a referrer who is under the veSEND minimum. Stamped, armed and unpaid long enough, their tab can be forfeited to the treasury; anyone may disarm it once they're back over the minimum.",
    children: [picker, status],
    actions: [
      verb("Stamp below stake", "referralMarkBelowStake: records that this referrer is under the veSEND minimum now (does nothing if they aren't, or are already stamped). Anyone may.", () => sendAs("ReferralFacet", "referralMarkBelowStake", [C.accounts[pick]], { label: "Stamp a referrer below stake" }), { icon: "🔎", kind: "ghost", fn: "ReferralFacet.referralMarkBelowStake", xp: 10, sound: "stamp", done: "Stamped" }),
      verb("Disarm the forfeit", "referralDisarm: lifts an armed forfeiture once the referrer's veSEND is back at the minimum. Anyone may; refused if nothing is armed or they're still under.", () => sendAs("ReferralFacet", "referralDisarm", [C.accounts[pick]], { label: "Disarm a forfeiture" }), { icon: "🛡️", kind: "ghost", fn: "ReferralFacet.referralDisarm", xp: 10, sound: "shield", done: "Forfeit disarmed" }),
    ],
  });
}

// --- the innkeeper's ledger: the owner's rules -------------------------------------------------------
function innkeeper() {
  let pick = otherThan(2);
  const bps = h("input", { type: "number", min: 1, max: 3000, step: 50, value: "2000", "aria-label": "Referrer share in basis points", "data-tip": "The referrer's share of each toll, in basis points: 1 to 3,000 (2,000 = 20%)" });
  const cfgView = live(async () => {
    const c = await view("ReferralFacet", "referralConfig", []);
    return h(
      "div.pl-referral-kvs",
      kv("Referrer share", `${pct(c.referralFeeBps)} (max ${pct(c.maxReferralFeeBps)})`, "referralConfig.referralFeeBps"),
      kv("veSEND minimum", int(num(c.minReferralStakePower)), "A referrer earns only above this"),
      kv("Switch cooldown", span(Number(c.referrerCooldown)), "Between referralUpdate calls"),
      kv("First pay-out after", span(Number(c.minReferralAge)), "From a referrer's first referral"),
      kv("Waiting for all", `${sig(num(c.totalPendingETH), 6)} ETH`, "Every referrer's tab together"),
      kv("Paid / forfeited", `${sig(num(c.totalReferralsPaid), 6)} / ${sig(num(c.totalForfeited), 6)} ETH`, "Lifetime totals"),
    );
  });
  const picker = castPicker({ value: pick, onPick: (i) => (pick = i), label: "Which referrer?" });
  const on = (fn, args, label) => sendAs("ReferralFacet", fn, args, { label });
  return station({
    icon: "📒",
    title: "The innkeeper's ledger",
    desc: "The owner's rules of the house: ban a cheat, start the grace on a stamped referrer, forfeit a stale tab to the treasury, clear a mark, set the share.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: OWNER }],
    wide: true,
    children: [h("div.pl-referral-owner", h("div.stack", picker, h("label.field", "Referrer share (bps)", bps)), cfgView)],
    actions: [
      verb("Ban / unban", `referralSetBanned: a banned referrer gets no new referees, no share and no pay-out. Press again to unban. ${OWNER}`, async () => {
        const i = await view("ReferralFacet", "referralInfo", [C.accounts[pick]]);
        return on("referralSetBanned", [C.accounts[pick], !i.banned], i.banned ? `Unban ${CAST[pick].name()}` : `Ban ${CAST[pick].name()}`);
      }, { icon: "⛔", kind: "danger", fn: "ReferralFacet.referralSetBanned", xp: 10, sound: "stamp", done: "The ban list changed" }),
      verb("Arm the forfeit", `referralArmForfeiture: starts the 7-day grace for a referrer under the minimum. ${OWNER}`, () => on("referralArmForfeiture", [C.accounts[pick]], "Arm a forfeiture"), { icon: "⏳", kind: "ghost", fn: "ReferralFacet.referralArmForfeiture", xp: 10, sound: "stamp", done: "Forfeit armed" }),
      verb("Forfeit the tab", `referralForfeit: sends a stale or banned referrer's tab to the treasury (stamped, armed 7 days, 90 days unpaid; or 7 days after a ban). ${OWNER}`, () => on("referralForfeit", [C.accounts[pick]], "Forfeit a referrer's tab"), { icon: "🔥", kind: "ghost", fn: "ReferralFacet.referralForfeit", xp: 10, sound: "crash", done: "Tab forfeited to the treasury" }),
      verb("Clear the stamp", `referralClearBelowStakeMark: once the referrer is back over the minimum. ${OWNER}`, () => on("referralClearBelowStakeMark", [C.accounts[pick]], "Clear a below-stake stamp"), { icon: "🧽", kind: "ghost", fn: "ReferralFacet.referralClearBelowStakeMark", xp: 10, sound: "stamp", done: "Stamp cleared" }),
      verb("Set the share", `referralSetFeeBps: the referrer's share of each toll, 1-3,000 bps. ${OWNER}`, () => on("referralSetFeeBps", [BigInt(Math.max(0, Math.floor(Number(bps.value || 0))))], "Set the referrer share"), { icon: "🎚️", kind: "ghost", fn: "ReferralFacet.referralSetFeeBps", xp: 10, sound: "stamp", done: "Referrer share set" }),
    ],
  });
}
const kv = (k, v, tip) => h("div.pl-referral-kv", { "data-tip": tip }, h("span", k), h("b", v));
