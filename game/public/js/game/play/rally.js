// The Rarity Rally (Sendlings): every season of Season Hall's calendar, three top-25 boards of the Sendlings'
// Shine, Frenship and XP; an owner-funded SEND pot pays the top places as Fuel into the Sendlings
// (contracts/sendlings/RALLY.md).
//   The Rally boards     this season's three boards, live, with each place's share of the pot
//   Enter your Sendling  submit its scores now (its player's Send ID; relayed when signed in)
//   Prize day            last season's places claim their share as Fuel (anyone may send it); the leftovers' sweep
//   The rules            the split, the rank table, the claim window, the hold time
//   👑 Owner's desk      funding a season's pot; strays
import { TOKEN } from "../../chain.js";
import { sendAs, view } from "../../game.js";
import { h } from "../../ui.js";
import { amount, fmtSend, integer, isOwner, live, refuse } from "../../screens/kit.js";
import { burst, floatText } from "../../engine/juice.js";
import { countdown, grid, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, rhAct, rhJoined } from "../../sendrh/rh.js";
import { ownerDesk, pct } from "./staking.js";
import { account, int, n, sendlingId, serialOf } from "./workshop.js";

const BOARDS = [
  { icon: "✨", name: "Shine" },
  { icon: "💛", name: "Frenship" },
  { icon: "⭐", name: "XP" },
];
const WHY = ["", "no season is running", "that isn't a Sendling", "the Sendlings module isn't here yet", "your Send ID doesn't play it", "it changed hands less than a day ago", "the Rally is paused", "your Send ID is read-only for now", "it's one of the game's own accounts, and only real players win"];
const st = { serial: 1n };

/** The Sendling the player plays (the sendling module's view), or the serial typed in. */
async function mySendling() {
  if (rhJoined()) {
    const active = await view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]).catch(() => 0n);
    if (BigInt(active ?? 0n) !== 0n) return BigInt(active);
  }
  return sendlingId(st.serial);
}

function boardList(season, b, places, gone = new Set()) {
  return h(
    "div.stack",
    h("b", `${BOARDS[b].icon} ${BOARDS[b].name}`),
    places.length
      ? h(
          "ol",
          places.map((p, i) =>
            h(
              "li",
              `Sendling #${serialOf(p.sendlingId)}: ${int(p.score)}`,
              gone.has(String(p.sendlingId))
                ? verb("Drop it", `rallyDropSentOff(${b}, ${i + 1}): this Sendling was sent off, so its place can never be paid; anyone takes it off the running season's board and every place below moves up one (relayed when you're signed in)`, () => (rhJoined() ? rhAct("RallyFacet", "rallyDropSentOff", [b, BigInt(i + 1)], { label: `Drop a sent-off place from the ${BOARDS[b].name} board` }) : sendAs("RallyFacet", "rallyDropSentOff", [b, BigInt(i + 1)], { label: "Drop a sent-off place" })), { icon: "🌠", kind: "ghost", fn: "RallyFacet.rallyDropSentOff", xp: 3, done: "Dropped" })
                : null,
            ),
          ),
        )
      : h("p.dim", "Nobody yet."),
  );
}

export default {
  hostWho: "sendy",
  host: "The Rarity Rally! Shine, Frenship and XP: get your Sendling on a board before the season ends.",
  intro: [
    { who: "sendy", text: "Submit your Sendling and its Shine, Frenship and XP go on three boards. Each board keeps its best; only the top 25 stay." },
    { act: "point", text: "When the season ends, the top places' share of the owner's pot goes into each Sendling as Fuel. A Sendling that just changed hands waits a day." },
  ],

  async ready() {
    if (!rhJoined()) return null;
    const now = await view("RallyViewFacet", "rallyNow").catch(() => null);
    if (!now || n(now.season) < 2) return null;
    const id = await mySendling().catch(() => 0n);
    if (!id) return null;
    const s = await view("RallyViewFacet", "rallyStandingOf", [now.season - 1n, id]).catch(() => null);
    const open = s ? [0, 1, 2].filter((b) => n(s.rank[b]) && !s.claimed[b] && n(s.share[b])).length : 0;
    return open ? { count: open, text: `Your Sendling placed in last season's Rarity Rally: claim its Fuel` } : null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    root.append(grid(boards(), enter(), prizeDay(), rules(), hooks()), ownerDesk(fundDesk()));
  },
};

// --- the boards --------------------------------------------------------------------------------------------------
function boards() {
  const body = live(async () => {
    const s = await view("RallyViewFacet", "rallyNow");
    if (!n(s.season)) return h("p.dim", "No season is running yet: the Rally starts with Season Hall's first season.");
    const lists = await Promise.all([0, 1, 2].map((b) => view("RallyViewFacet", "rallyBoard", [s.season, b])));
    const top = await view("RallyViewFacet", "rallyShare", [s.season, 0, 1n]);
    // a sent-off Sendling's place can never be paid: anyone drops it while the season runs
    const ids = [...new Set(lists.flat().map((p) => String(p.sendlingId)))];
    const stages = await Promise.all(ids.map((id) => view("SendlingViewFacet", "sendlingStageOf", [BigInt(id)]).catch(() => 4)));
    const gone = new Set(ids.filter((_, i) => n(stages[i]) === 5));
    return h(
      "div.stack",
      h("div.row", stat({ label: "Season", value: int(s.season), icon: "🗓️" }), stat({ label: "Pot", value: fmtSend(s.funded, 0), icon: "💰", kind: "gold", tip: "rallyNow: SEND the owner put in this season's pot" }), stat({ label: "Shine #1 gets", value: fmtSend(top, 0), icon: "🥇", tip: "rallyShare: as funded now" })),
      countdown(n(s.end), { prefix: "The season ends in", ready: "The season has ended" }),
      h("div.row", lists.map((places, b) => boardList(s.season, b, places, gone))),
    );
  });
  return station({ icon: "🏁", title: "The Rally boards", desc: "Three top-25 boards a season. Each keeps a Sendling's best; ties go to whoever got there first.", glow: true, children: [body] });
}

// --- entering --------------------------------------------------------------------------------------------------------
function enter() {
  const serial = integer("Sendling #", String(st.serial), "The Sendling's serial (your active Sendling is used when you have one)");
  serial.input.addEventListener("change", () => (st.serial = BigInt(Math.max(1, Number(serial.input.value || 1)))));
  const body = live(async () => {
    const id = await mySendling();
    const s = await view("RallyViewFacet", "rallyNow");
    const [can, standing, shineFrom] = await Promise.all([
      rhJoined() ? view("RallyViewFacet", "rallyCanSubmit", [BigInt(RH.account), id]) : null,
      n(s.season) ? view("RallyViewFacet", "rallyStandingOf", [s.season, id]) : null,
      view("RallyViewFacet", "rallyShineCountsFrom", [id]),
    ]);
    return h(
      "div.stack",
      h("p", `Sendling #${serialOf(id)}${can ? (can.ok ? ": ready to submit." : `: can't submit now (${WHY[n(can.reason)]}).`) : ""}`),
      n(shineFrom) ? h("div", { "data-tip": "rallyShineCountsFrom: a week after what it keeps last changed, its Shine counts again (its own pieces only: a borrowed copy never counts and never restarts the week)" }, countdown(n(shineFrom), { prefix: "Its outfit changed: its Shine counts on the board in", ready: "Its Shine counts again" }), h("small.dim", " Frenship and XP record now.")) : null,
      can && !can.ok && n(can.reason) === 5 ? countdown(n(can.readyAt), { prefix: "It may submit in", ready: "It may submit" }) : null,
      standing ? h("div.row", BOARDS.map((b, i) => stat({ label: b.name, value: n(standing.rank[i]) ? `#${int(standing.rank[i])}` : "—", icon: b.icon, tip: `Best ${int(standing.best[i])}` }))) : null,
    );
  });
  return station({
    icon: "📝",
    title: "Enter your Sendling",
    desc: "Its Shine, Frenship and XP as they are now go on the season's boards. Only the Send ID that plays it may submit, and one that changed hands waits a day. The Shine board counts only what goes with the Sendling (never a borrowed copy), and only once its outfit has stayed the same a week; changing what it keeps takes its Shine place off this season's board at once (until the new outfit has stayed a week), so one outfit counts toward one Sendling's place at a time.",
    children: [h("div", { "data-more": "" }, serial.el), body],
    actions: [
      verb("Enter my Sendling", "rallySubmit(sendling): records its scores now on the three boards (relayed when you're signed in)", async () => {
        account();
        const id = await mySendling();
        const can = await view("RallyViewFacet", "rallyCanSubmit", [BigInt(RH.account), id]);
        if (!can.ok) throw refuse(`It can't submit now: ${WHY[n(can.reason)]}.`);
        return rhAct("RallyFacet", "rallySubmit", [id], { label: `Submit Sendling #${serialOf(id)} to the Rally` });
      }, { icon: "📝", big: true, kind: "primary", fn: "RallyFacet.rallySubmit", xp: 15, done: "On the boards", after: (r, b) => burst(b, { kind: "stars", count: 14 }) }),
    ],
  });
}

// --- prize day --------------------------------------------------------------------------------------------------------
function prizeDay() {
  const body = live(async () => {
    const cur = await view("RallyViewFacet", "rallyNow");
    if (n(cur.season) < 2) return h("p.dim", "No season has ended yet.");
    const season = cur.season - 1n;
    const s = await view("RallyViewFacet", "rallySeason", [season]);
    const rows = [];
    for (let b = 0; b < 3; b++) {
      const places = await view("RallyViewFacet", "rallyBoard", [season, b]);
      for (const p of places.slice(0, 10)) {
        const share = await view("RallyViewFacet", "rallyShare", [season, b, p.rank]);
        const standing = await view("RallyViewFacet", "rallyStandingOf", [season, p.sendlingId]);
        rows.push(
          h(
            "div.row",
            h("span", `${BOARDS[b].icon} #${int(p.rank)} Sendling #${serialOf(p.sendlingId)}: ${fmtSend(share, 0)}${standing.claimed[b] ? " (paid)" : ""}`),
            standing.claimed[b] || !n(share) || s.swept
              ? null
              : verb("Pay its Fuel", "rallyClaim(season, board, rank): anyone may; the share goes into the Sendling as Fuel through the sendling module", () => sendAs("RallyFacet", "rallyClaim", [season, b, p.rank], { label: "Pay a Rally place" }), {
                  icon: "⛽",
                  kind: "gold",
                  fn: "RallyFacet.rallyClaim",
                  xp: 10,
                  done: "Fuelled",
                  after: (r, btn) => floatText(btn, `+${fmtSend(share, 0)} Fuel`, { kind: "gain" }),
                }),
          ),
        );
      }
    }
    return h(
      "div.stack",
      h("p", `Season ${season}: ${fmtSend(s.funded, 0)} funded, ${fmtSend(s.claimed, 0)} paid${s.swept ? ", the rest swept to the treasury" : ""}.`),
      s.swept ? null : countdown(n(s.claimClosesAt), { prefix: "Claims close in", ready: "Claims closed: sweep the rest" }),
      ...rows,
    );
  });
  return station({
    icon: "⛽",
    title: "Prize day",
    desc: "After a season ends its top places are paid within 60 days, as Fuel into the Sendling (whoever holds it then). What is left after that goes to the treasury.",
    children: [body],
    actions: [
      verb("Sweep the leftovers", "rallySweep(season): anyone may, 60 days after last season's end; what is unclaimed goes to the treasury", async () => {
        const cur = await view("RallyViewFacet", "rallyNow");
        if (n(cur.season) < 2) throw refuse("No season has ended yet.");
        return sendAs("RallyFacet", "rallySweep", [cur.season - 1n], { label: "Sweep last season's Rally pot" });
      }, { icon: "🧹", kind: "ghost", fn: "RallyFacet.rallySweep", done: "Swept" }),
    ],
  });
}

// --- the rules ------------------------------------------------------------------------------------------------------------
function rules() {
  const body = live(async () => {
    const c = await view("RallyViewFacet", "rallyConfig");
    return h(
      "div.stack",
      h("p", `The pot splits ${BOARDS.map((b, i) => `${b.name} ${pct(c.boardBps[i])}`).join(", ")}. Within a board: ${c.rankBps.slice(0, 10).map((v, i) => `#${i + 1} ${pct(v)}`).join(", ")}, then ${pct(c.rankBps[10])} each to #25.`),
      h("p.dim", `Claims stay open ${int(n(c.claimWindow) / 86_400)} days; a Sendling that changed hands waits ${int(n(c.holdTime) / 3_600)} h; a new outfit waits ${int(n(c.outfitHold) / 86_400)} days for the Shine board. A sent-off Sendling's places drop at once, and changing what a Sendling keeps drops its Shine place. A prize goes into the Sendling as Fuel; one won before a rental began is the holder's, never shared with the renter. The pots hold ${fmtSend(c.held, 0)}.`),
    );
  });
  return station({ icon: "📏", title: "The rules", desc: "Fixed in the contract: nobody can change a share once a pot is funded.", children: [body] });
}

// --- 🔗 the hooks: the wardrobe's and the Send-off's own calls into the Rally --------------------------------------------
function hooks() {
  const o = (fn) => ({ icon: "🔗", kind: "danger", fn, expectRevert: true, revertText: "Only the diamond itself may", done: "Refused, as it should be" });
  return station({
    icon: "🔗",
    title: "The hooks",
    desc: "The wardrobe tells the Rally when what a Sendling keeps changes (its Shine place goes, so one outfit holds one place at a time), and a Send-off tells it the Sendling is gone (its places go at once). Only the diamond itself may call these; the relay never can. Try them: the chain refuses.",
    actions: [
      verb("Clear a Shine place", "rallyOutfitChanged(id): diamond only, never relayable; the wardrobe calls it whenever a kept piece goes on or comes off (never for a borrowed copy). Watch the refusal.", async () => sendAs("RallyFacet", "rallyOutfitChanged", [await mySendling()], { label: "🔗 rallyOutfitChanged from outside" }), o("RallyFacet.rallyOutfitChanged")),
      verb("Drop a Sendling's places", "rallySentOff(id): diamond only, never relayable; a Send-off calls it before the Sendling is burned, so its heir never takes a second place beside it. Watch the refusal.", async () => sendAs("RallyFacet", "rallySentOff", [await mySendling()], { label: "🔗 rallySentOff from outside" }), o("RallyFacet.rallySentOff")),
    ],
  });
}

// --- 👑 the owner's desk ------------------------------------------------------------------------------------------------
function fundDesk() {
  const season = integer("Season", "1");
  const amt = amount("SEND", "100000");
  const lid = h("input", { value: String(TOKEN.SEND), "aria-label": "Ledger id", "data-tip": "Any ledger id" });
  const tip = (t) => `${t} Only the diamond's owner may: anyone else's try is refused by the contract.`;
  return station({
    icon: "💰",
    title: "The pot",
    desc: "The owner funds a season's pot from their own ledger SEND, only before that season ends. Strays (a plain transfer to the Rally's escrow) go to the treasury.",
    children: [h("div.row", season.el, amt.el, h("label.field", "Ledger id", lid))],
    actions: [
      verb("Fund the pot", tip("rallyFund(season, amount)."), () => sendAs("RallyAdminFacet", "rallyFund", [season.read(), amt.read()], { label: "Fund the Rarity Rally" }), { icon: "💰", kind: "ghost", fn: "RallyAdminFacet.rallyFund", expectRevert: !isOwner() }),
      verb("Sweep strays", tip("rallySweepStranded(id): only what is above the pots."), () => sendAs("RallyAdminFacet", "rallySweepStranded", [BigInt(lid.value)], { label: "Sweep the Rally's strays" }), { icon: "🧹", kind: "ghost", fn: "RallyAdminFacet.rallySweepStranded", expectRevert: !isOwner() }),
    ],
  });
}
