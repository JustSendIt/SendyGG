// The Prize Draw (Sendlings): the owner's draws of escrowed prizes, entered with Prize Tickets a Send ID earned by
// playing, drawn by commit-then-settle, claimed by the winners (contracts/sendlings/PRIZEDRAW.md).
//   Your Prize Tickets   held, earned today against the cap, all time; tickets are earned, never sold
//   The draws            each draw's prizes and window; enter tickets (relayed when signed in), commit, settle
//   Your wins            what your Send ID won in a draw: claim items (relayed) or SEND (your wallet signs)
//   The drum             the entries in ticket order and who holds any prize unit's winning ticket
//   👑 Owner's desk      new draws, ticket grants, the daily cap, take-backs, strays; and the earning hook itself
import { TOKEN } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { h } from "../../ui.js";
import { amount, eventOf, fmtSend, integer, isOwner, live, now, refuse } from "../../screens/kit.js";
import { burst, floatText } from "../../engine/juice.js";
import { countdown, grid, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, rhAct, rhJoined } from "../../sendrh/rh.js";
import { ownerDesk } from "./staking.js";
import { account, int, n } from "./workshop.js";

const STATES = ["", "open", "committed", "drawn", "closed"];
const DAY = 86_400;
const st = { draw: 0n };

/** A prize line as words: "3 × 10,000 SEND" or "1 × item #…". */
async function prizeText(p) {
  const units = `${int(p.units)} ×`;
  if (BigInt(p.id) === TOKEN.SEND) return `${units} ${fmtSend(p.amountEach, 0)}`;
  const name = await view("LedgerFacet", "name", [BigInt(p.id)]).catch(() => "");
  return `${units} ${n(p.amountEach) > 1 ? `${int(p.amountEach)} ` : ""}${name || `item ${String(p.id).slice(0, 10)}…`}`;
}

/** The newest draw ids, newest first (at most 8). */
async function drawIds() {
  const count = n(await view("PrizeDrawViewFacet", "prizeDrawCount"));
  return Array.from({ length: Math.min(8, count) }, (_, i) => BigInt(count - i));
}

export default {
  hostWho: "sendy",
  host: "Prize Tickets are earned by playing, never bought. Drop them in a drum and wait for the draw!",
  intro: [
    { who: "sendy", text: "The owner puts real prizes into each draw. Every ticket you enter is one chance; the tickets are spent at the draw." },
    { act: "point", text: "After the window closes, anyone commits the draw and, a block later, settles it from that block's hash. Nobody picks the number." },
  ],

  async ready() {
    if (!rhJoined()) return null;
    const ids = await drawIds().catch(() => []);
    for (const id of ids) {
      const wins = await view("PrizeDrawViewFacet", "prizeDrawWinsOf", [id, BigInt(RH.account)]).catch(() => []);
      const open = wins.filter((w) => !w.claimed).length;
      if (open) return { count: open, text: `You won ${open} prize${open === 1 ? "" : "s"} in Prize Draw #${id}: claim ${open === 1 ? "it" : "them"}` };
    }
    return null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    root.append(grid(tickets(), draws(), wins(), drum()), ownerDesk(newDraw(), grants(), takeBacks()));
  },
};

// --- your tickets -------------------------------------------------------------------------------------------------
function tickets() {
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "Prize Tickets belong to a Send ID: join at the ID Office.");
    const [tv, cfg] = await Promise.all([view("PrizeDrawViewFacet", "prizeDrawTicketsOf", [BigInt(RH.account)]), view("PrizeDrawViewFacet", "prizeDrawConfig")]);
    return h(
      "div.row",
      stat({ label: "Tickets", value: int(tv.balance), icon: "🎟️", kind: "gold", tip: "prizeDrawTicketsOf: tickets your Send ID holds (they can't be traded)" }),
      stat({ label: "Earned today", value: `${int(tv.earnedToday)} / ${int(tv.dailyCap)}`, icon: "🎮", tip: `Tickets other games paid you today, at most ${int(cfg.maxEarnPerCall)} at a time` }),
      stat({ label: "All time", value: `${int(tv.earned)} earned · ${int(tv.granted)} granted · ${int(tv.entered)} entered`, icon: "📜" }),
    );
  });
  return station({ icon: "🎟️", title: "Your Prize Tickets", desc: "Earned by playing across the world, or granted by the owner; never sold, never traded.", children: [body] });
}

// --- the draws ---------------------------------------------------------------------------------------------------
function draws() {
  const count = integer("Tickets to enter", "1", "How many of your tickets go into the drum");
  const body = live(async () => {
    const ids = await drawIds();
    if (!ids.length) return h("p.dim", "No draws yet. The owner creates them.");
    const t = await now();
    const rows = [];
    for (const id of ids) {
      const [d, prizes] = await Promise.all([view("PrizeDrawViewFacet", "prizeDrawGet", [id]), view("PrizeDrawViewFacet", "prizeDrawPrizes", [id])]);
      const mine = rhJoined() ? await view("PrizeDrawViewFacet", "prizeDrawEnteredBy", [id, BigInt(RH.account)]) : 0n;
      const words = await Promise.all(prizes.map(prizeText));
      rows.push(
        h(
          "div.card.flat",
          h("b", `Draw #${id}: ${STATES[n(d.state)]}`),
          h("p", `Prizes: ${words.join(" · ")}. ${int(d.totalEntered)} tickets from ${int(d.entrants)} Send IDs${mine ? ` (${int(mine)} yours)` : ""}.`),
          d.entering ? countdown(n(d.endsAt), { prefix: "Entries close in", ready: "Entries closed" }) : n(d.startsAt) > t ? countdown(n(d.startsAt), { prefix: "Opens in", ready: "Open" }) : null,
          h(
            "div.row",
            d.entering
              ? verb("Enter tickets", "prizeDrawEnter(draw, tickets): spends your tickets into this draw (relayed when you're signed in)", async () => {
                  account();
                  const k = count.read();
                  if (k < 1n) throw refuse("Enter at least one ticket.");
                  return rhAct("PrizeDrawFacet", "prizeDrawEnter", [id, k], { label: `Enter ${k} tickets in draw #${id}` });
                }, { icon: "🎟️", big: true, kind: "primary", fn: "PrizeDrawFacet.prizeDrawEnter", xp: 10, done: "In the drum", after: (r, b) => burst(b, { kind: "confetti", count: 10 }) })
              : null,
            d.committable
              ? verb("Commit the draw", "prizeDrawCommit(draw): anyone may once entries close; the seed will be the next block's hash", () => sendAs("PrizeDrawFacet", "prizeDrawCommit", [id], { label: `Commit draw #${id}` }), { icon: "🔒", kind: "gold", fn: "PrizeDrawFacet.prizeDrawCommit", xp: 5, done: "Committed" })
              : null,
            n(d.state) === 2
              ? verb("Settle the draw", "prizeDrawSettle(draw): anyone may, a block after the commit; past 256 blocks it re-arms", () => sendAs("PrizeDrawFacet", "prizeDrawSettle", [id], { label: `Settle draw #${id}` }), {
                  icon: "🎲",
                  kind: d.settleable ? "gold" : "ghost",
                  fn: "PrizeDrawFacet.prizeDrawSettle",
                  xp: 5,
                  done: "Drawn",
                  after: (r, b) => eventOf(r, "PrizeDrawSettled") && floatText(b, "The drum has spoken", { kind: "info" }),
                })
              : null,
          ),
        ),
      );
    }
    return h("div.stack", rows);
  });
  return station({ icon: "🥁", title: "The draws", desc: "Each draw has its prizes, an entry window and a claim deadline. Every ticket entered is one chance at every prize unit.", glow: true, children: [count.el, body] });
}

// --- your wins -----------------------------------------------------------------------------------------------------
function wins() {
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "Wins belong to a Send ID.");
    const rows = [];
    for (const id of await drawIds()) {
      const list = await view("PrizeDrawViewFacet", "prizeDrawWinsOf", [id, BigInt(RH.account)]);
      for (const w of list) {
        rows.push(
          h(
            "div.row",
            h("span", `Draw #${id}, prize ${int(w.prize)} unit ${int(w.unit)}: ${w.currency ? fmtSend(w.amount, 0) : `${int(w.amount)} × item`}${w.claimed ? " (claimed)" : ""}`),
            w.claimed
              ? null
              : verb("Claim", "prizeDrawClaim(draw, prizes, units, to): to your wallet; an item may be relayed, SEND needs your wallet's own signature", async () => {
                  account();
                  const args = [id, [w.prize], [w.unit], me()];
                  return w.currency ? sendAs("PrizeDrawFacet", "prizeDrawClaim", args, { label: "Claim a SEND prize" }) : rhAct("PrizeDrawFacet", "prizeDrawClaim", args, { label: "Claim a prize" });
                }, { icon: "🏆", kind: "gold", fn: "PrizeDrawFacet.prizeDrawClaim", xp: 20, win: true, sound: "cashout", done: "Claimed" }),
          ),
        );
      }
    }
    return rows.length ? h("div.stack", rows) : h("p.dim", "No wins yet.");
  });
  return station({ icon: "🏆", title: "Your wins", desc: "Prize units the drum gave your Send ID, until claims close (the deadline, or a week after a late draw).", children: [body] });
}

// --- the drum --------------------------------------------------------------------------------------------------------
function drum() {
  const id = integer("Draw", "1");
  const prize = integer("Prize line", "0");
  const unit = integer("Unit", "0");
  const body = live(async () => {
    const [entries, win, cfg, booked] = await Promise.all([
      view("PrizeDrawViewFacet", "prizeDrawEntries", [id.read(), 0n, 20n]),
      view("PrizeDrawViewFacet", "prizeDrawWinnerOf", [id.read(), prize.read(), unit.read()]),
      view("PrizeDrawViewFacet", "prizeDrawConfig"),
      view("PrizeDrawViewFacet", "prizeDrawBooked", [TOKEN.SEND]),
    ]);
    const [accounts, starts, total] = entries;
    return h(
      "div.stack",
      h("p", `${int(total)} entries: ${accounts.map((a, i) => `Send ID ${a} from ticket ${int(starts[i])}`).join(" · ") || "none yet"}.`),
      h("p", n(win.account) ? `Prize ${prize.read()} unit ${unit.read()}: ticket ${int(win.ticket)}, Send ID ${win.account}${win.claimed ? " (claimed)" : ""}.` : "Not drawn yet (or no such prize unit)."),
      h("p.dim", `Rules: windows of ${int(n(cfg.minWindow) / 3600)} h to ${int(n(cfg.maxWindow) / DAY)} days; up to ${int(cfg.maxUnits)} prize units a draw; ${int(cfg.dailyEarnCap)} tickets a day from play. SEND the draws hold: ${fmtSend(booked.held, 0)} (the books: ${fmtSend(booked.booked, 0)}).`),
    );
  });
  return station({ icon: "🔍", title: "The drum", desc: "Unit n of prize line p goes to ticket keccak(seed, draw, p, n) mod the tickets entered; whoever's entry holds that ticket wins it.", children: [h("div.row", id.el, prize.el, unit.el), body] });
}

// --- 👑 the owner's desk ---------------------------------------------------------------------------------------------
const ownerTip = (t) => `${t} Only the diamond's owner may: anyone else's try is refused by the contract.`;

function newDraw() {
  const each = amount("SEND a prize", "10000", "Each winner's SEND");
  const units = integer("Winners", "3");
  const days = integer("Days to enter", "7");
  return station({
    icon: "🎁",
    title: "A new draw",
    desc: "Prizes move from the owner's own ledger balance into the draw's escrow. (Any ledger item can be a prize; this desk offers SEND.)",
    children: [h("div.row", each.el, units.el, days.el)],
    actions: [
      verb("Create the draw", ownerTip("prizeDrawCreate(prizes, startsAt, endsAt, claimDeadline): entries an hour to 90 days, claims a week to a year after."), async () => {
        const t = BigInt(await now());
        const end = t + days.read() * BigInt(DAY);
        return sendAs("PrizeDrawAdminFacet", "prizeDrawCreate", [[[TOKEN.SEND, each.read(), units.read()]], 0n, end, end + 30n * BigInt(DAY)], { label: "Create a Prize Draw" });
      }, { icon: "🎁", kind: "ghost", fn: "PrizeDrawAdminFacet.prizeDrawCreate", expectRevert: !isOwner() }),
    ],
  });
}

function grants() {
  const who = integer("Send ID", "1");
  const k = integer("Tickets (1..100)", "10");
  const cap = integer("Daily cap from play (1..50)", "10");
  return station({
    icon: "🎟️",
    title: "Tickets from the owner",
    desc: "Grants are bounded (100 a Send ID a call, 5,000 a day in all); play pays through the diamond-only hook, capped per call and per day.",
    children: [h("div.row", who.el, k.el, cap.el)],
    actions: [
      verb("Grant tickets", ownerTip("prizeDrawGrant(accounts, tickets, reason)."), () => sendAs("PrizeDrawAdminFacet", "prizeDrawGrant", [[who.read()], [k.read()], "0x" + "00".repeat(32)], { label: "Grant Prize Tickets" }), { icon: "🎟️", kind: "ghost", fn: "PrizeDrawAdminFacet.prizeDrawGrant", expectRevert: !isOwner() }),
      verb("Set the daily cap", ownerTip("prizeDrawSetEarnCap(perDay)."), () => sendAs("PrizeDrawAdminFacet", "prizeDrawSetEarnCap", [cap.read()], { label: "Set the daily ticket cap" }), { icon: "🎚️", kind: "ghost", fn: "PrizeDrawAdminFacet.prizeDrawSetEarnCap", expectRevert: !isOwner() }),
      verb("Print yourself tickets?", "prizeDrawEarn(account, tickets, reason): the diamond-only hook other modules pay play through. Nobody may call it from outside, the owner included, and the relay never carries it: watch it refuse.", () => sendAs("PrizeDrawFacet", "prizeDrawEarn", [account(), 5n, "0x" + "00".repeat(32)], { label: "Try the earning hook" }), { icon: "🚫", kind: "danger", fn: "PrizeDrawFacet.prizeDrawEarn", expectRevert: true }),
    ],
  });
}

function takeBacks() {
  const id = integer("Draw", "1");
  const lid = h("input", { value: String(TOKEN.SEND), "aria-label": "Ledger id", "data-tip": "Any ledger id" });
  return station({
    icon: "↩️",
    title: "Take-backs",
    desc: "What nobody can win any more goes back to the owner: a draw nobody entered (once its window closed), or the unclaimed units once claims close. Strays go to the treasury.",
    children: [h("div.row", id.el, h("label.field", "Ledger id", lid))],
    actions: [
      verb("Take back", ownerTip("prizeDrawReclaim(draw)."), () => sendAs("PrizeDrawAdminFacet", "prizeDrawReclaim", [id.read()], { label: "Take back a draw's prizes" }), { icon: "↩️", kind: "ghost", fn: "PrizeDrawAdminFacet.prizeDrawReclaim", expectRevert: !isOwner() }),
      verb("Sweep strays", ownerTip("prizeDrawSweepStranded(id): only what is above the draws' books."), () => sendAs("PrizeDrawAdminFacet", "prizeDrawSweepStranded", [BigInt(lid.value)], { label: "Sweep the draw's strays" }), { icon: "🧹", kind: "ghost", fn: "PrizeDrawAdminFacet.prizeDrawSweepStranded", expectRevert: !isOwner() }),
    ],
  });
}
