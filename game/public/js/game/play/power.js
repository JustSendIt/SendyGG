// The Send Power Tower (Send Town): your Send Power from SendRH.com (the only Send Power the game shows: meta/sendpower.js),
// your Sendy Universe level (the game server's count of every XP you earned: meta/uxp.js), and the chain's XP counter
// (SendRH's soulbound points, played: contracts/sendrh/POINTS.md) under it all.
//   The summit          your Send Power (SendRH.com's), your level, title and the climb to the next one; your all-time place
//   The fountain        the daily check-in (rhCheckIn, relayed when signed in) with its countdown
//   The boost engine    the on-chain boost stack: community and the weekly prize (and a Rocket Run boost, while one won
//                       before it retired still runs)
//   Today's ledger      every kind's daily cap used, the social day budget, and where to earn more
//   The hourglass       tonight's decay forecast, and settling the days not applied yet (rhSettleDecay)
//   Biggest Sender      this week's race (top ten), last week's winners, settling a finished week
//   Universe levels     the top twenty by Universe XP (the game server's count: game/meta/xp.mjs)
//   Hall of Fame        the all-time top twenty on the chain's XP counter
// Both boards list players only: the house's Send IDs (game/public/js/house.js, the game's own accounts) are left out,
// as the chain itself keeps them off and its settle passes them over (RhPointsFacet.rhSetHouse).
//   The level ladder    the levels and titles ahead, and a calculator
//   The rulebook        kinds, config, and a receipt checker for award refs
//   The game's well     XP from every module of the world: today's game budget, each game kind's cap,
//                       a receipt checker, and the diamond-only door (rhAwardGame)
//   The site bridge     SendRH.com's side: the kinds the site may post, its day budget, the one-time import
//                       (rhSiteAward is the operator's; nothing is posted until the owner switches the bridge on)
//   👑 Owner's desk     re-tune a kind (rhSetPointKind), a game kind and the game's budget, the bridge's kinds,
//                       budget and import
// The 100 ghosts (eggs) are the Ghost Gallery's; this tower shows how many you found.
import { C } from "../../chain.js";
import { G, me, sendAs, view } from "../../game.js";
import { boardWithoutHouse, houseOf, players, withMarks } from "../../house.js";
import { clear, h } from "../../ui.js";
import { isOwner, now, refuse, eventOf } from "../../screens/kit.js";
import { burst, countUp, floatText } from "../../engine/juice.js";
import { countdown, grid, meter, rewards, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhApi, rhJoined } from "../../sendrh/rh.js";
import { rhPictures, withRhFace } from "../../sendrh/face.js";
import { AbiCoder, decodeBytes32String, encodeBytes32String, keccak256 } from "/vendor/ethers.min.js";
import { chipBtn, dateOf, fold, hasPoints, live, needJoin, nameFrom, rhAccountView, rhAvatars, rhBar, rhNames, rhNow, resolveAccount, timeOf, utcDay } from "./idoffice.js";
import { rhLogs, topicNum } from "./wall.js";
import { loadUxp } from "../../meta/uxp.js";
import { sendPowerLine } from "../../meta/sendpower.js";
import { titleOf } from "../../meta/levels.js";
import { loadSendrhMe } from "../../engine/guest.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";

const x100 = (v) => `${(n(v) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}×`;
const pct10 = (v) => `${(n(v) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
const kindName = (b32) => {
  try {
    return decodeBytes32String(b32);
  } catch {
    return String(b32).slice(0, 10);
  }
};
/** What each kind pays for, and the place in the realm that pays it (the "earn more" signposts). */
const KINDS = {
  post: ["📝", "Posting on a wall", "wall"],
  first_post: ["🌱", "Your first post", "wall"],
  comment: ["💬", "Commenting", "wall"],
  react_give: ["🔥", "Reacting", "wall"],
  react_get: ["🎯", "Getting reactions", "wall"],
  vote_give: ["⬆️", "Voting", "wall"],
  vote_get: ["🏅", "Getting votes", "wall"],
  follow: ["🤝", "Following", "plaza"],
  be_followed: ["⭐", "Being followed", "plaza"],
  watch_token: ["👀", "Watching a token", "plaza"],
  connect_wallet: ["🔗", "Linking a wallet", "idoffice"],
  customize: ["🎨", "Customizing your profile", "idoffice"],
  daily: ["⛲", "The daily check-in", "power"],
  egg: ["👻", "Finding a ghost", "ghosts"],
  send_call: ["📣", "Making a Send Call", "calls"],
  hop_on: ["🚀", "Sending It on a call", "calls"],
  call_x: ["📈", "A call's X ladder", "calls"],
  call_hold: ["💎", "Holding a call", "calls"],
  hop_hold: ["🧷", "Holding a Sent It", "calls"],
  community_founder: ["🏛️", "Founding a community", "halls"],
  decay: ["⏳", "Decay (a charge, not a payout)", "power"],
  commxp: ["🏛️", "Community XP (its own ledger)", "halls"],
  convxp: ["🗣️", "Conviction XP (its own ledger)", "plaza"],
  commact: ["🏛️", "Community activity (its own ledger)", "halls"],
  squadxp: ["🛡️", "Squad points (its own ledger)", "squads"],
};
const kindInfo = (k) => KINDS[k] ?? ["✨", k, null];
const MEDAL = ["🥇", "🥈", "🥉"];

export default {
  hostWho: 6,
  host: () => (rhJoined() ? "Every tap in Send Town is XP toward your level. Check in at the fountain, then climb! Your Send Power comes from SendRH.com." : "This tower measures XP, soulbound, and shows your Send Power from SendRH.com. Get a Send ID first, then come climb."),
  intro: [
    { who: 6, text: "Merlina, keeper of the tower. XP can't be sold or sent: it's what you did, and only you. Your level never goes down." },
    { who: 6, text: "Check in at the fountain once a day. Stay away more than two days and your power starts to fade, a little more each day." },
    { act: "point", text: "Each week the ten biggest senders win a boost on everything they earn the week after. The board up there is live." },
  ],

  async ready() {
    if (!hasPoints() || !RH.account) return null;
    const c = await view("RhPointsViewFacet", "rhCheckInState", [BigInt(RH.account)]).catch(() => null);
    if (c?.open) return { count: 1, text: "The fountain is ready: check in for today's XP" };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/power.css");
    const cleanups = [];
    if (!hasPoints()) {
      root.append(h("p.dim", "This world's diamond has no points module."));
      return;
    }
    const F = {};
    const s = { summit: summit(ctx), fountain: fountain(ctx, F), engine: boostEngine(ctx), today: todayLedger(ctx), glass: hourglass(ctx, F), race: race(ctx, F), levels: levelsBoard(), fame: hallOfFame(), ladder: levelLadder(), rules: rulebook(), well: gameWell(ctx), bridge: siteBridge() };
    root.append(rhBar(ctx, cleanups), grid(s.summit, s.fountain, s.engine, s.glass, s.race, s.today, s.levels, s.well, s.fame, s.ladder, s.rules, s.bridge), fold("👑 Owner's desk", isOwner() ? "you hold the crown: re-tune how a kind pays" : "only the diamond's owner may pull this; anyone may look", "The points module's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", kindDesk(), houseDesk(), gameDesk(), bridgeDesk()));
    // one glowing station: the fountain when it's open, a finished week to settle, else the summit
    const focus = async () => {
      await rhNow();
      let next = [s.summit, null];
      if (rhJoined()) {
        const [c, wk, t] = await Promise.all([view("RhPointsViewFacet", "rhCheckInState", [BigInt(RH.account)]), view("RhPointsViewFacet", "rhRaceWeek"), now()]);
        const cfg = await view("RhPointsViewFacet", "rhPointsConfig");
        const last = n(wk.week) - 1;
        const prev = last >= n(cfg.firstWeek) ? await view("RhPointsViewFacet", "rhBiggestSender", [BigInt(last)]).catch(() => null) : null;
        if (c.open) next = [s.fountain, F.checkIn];
        else if (prev && !prev.settled && prev.standings.length && n(prev.endsAt) <= t) next = [s.race, F.settle];
      } else next = [s.summit, null];
      for (const st of Object.values(s)) st.classList.toggle("station-glow", st === next[0]);
      for (const v of [F.checkIn, F.settle]) v?.classList.toggle("verb-big", v === next[1]);
    };
    G.refreshers.add(() => focus().catch(() => {}));
    cleanups.push(onRh(() => focus().catch(() => {})));
    focus().catch(() => {});
    return () => cleanups.forEach((f) => f());
  },
};

// --- the summit: your Send Power (SendRH.com's), your level and title (Sendy Universe's) ----------------------------
let shownXp = null;
let meAt = 0;
/** This page's SendRH.com link read again at most every 30 s (the server reads SendRH.com at most every 10 minutes). */
const sendrhMeSoon = () => (Date.now() - meAt < 30_000 ? Promise.resolve(null) : ((meAt = Date.now()), loadSendrhMe().catch(() => null)));
function summit(ctx) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "Your level", { big: true });
    const id = BigInt(RH.account);
    const [u, , place, a, avs] = await Promise.all([loadUxp(), sendrhMeSoon(), view("RhPointsViewFacet", "rhAllTimePlace", [id]).catch(() => 0n), rhAccountView(RH.account), rhAvatars([RH.account])]);
    const p = await view("RhPointsViewFacet", "rhPoints", [id]).catch(() => null);
    const xp = n(u?.xp), lvl = n(u?.level || 1), at = n(u?.at), next = n(u?.next);
    const into = Math.max(0, xp - at), span = next ? next - at : 0;
    const big = h("b.pl-power-num.display", int(xp));
    if (shownXp !== null && shownXp !== xp) requestAnimationFrame(() => countUp(big, shownXp, xp, { format: (v) => Math.round(v).toLocaleString("en-US") }));
    shownXp = xp;
    return h(
      "div.stack",
      // Send Power: the number from your SendRH.com account, the only one the game shows (meta/sendpower.js)
      h("div.pl-power-sp", sendPowerLine({ back: "power" })),
      h(
        "div.pl-power-summit",
        h("div.pl-power-badge", { "data-tip": `Your Sendy Universe level: ${lvl}, from your XP (the level table SendRH.com's levels use)` }, h("small", "LV"), h("b.display", String(lvl))),
        h(
          "div.pl-power-who",
          h("div.pl-power-name", h("span", { "aria-hidden": "true" }, avs.get(RH.account) ?? "🚀"), h("b", nameFrom(a, RH.account))),
          h("div.pl-power-title", { "data-tip": "Your level's title" }, u ? u.title : "…"),
          h("div.pl-power-power", big, h("small", " XP")),
          meter({ label: next ? `To level ${lvl + 1}: ${titleOf(lvl + 1)}` : "The top of the table", value: Math.min(into, Math.max(1, span)), max: Math.max(1, span), kind: "xp", text: next ? `${int(into)} / ${int(span)}` : "max", tip: "Everything you earn in Sendy Universe is XP toward your level, counted by the game server: it never goes down" }),
          rewards([
            n(place) ? { icon: "🏆", text: `#${n(place)} on the all-time XP board`, kind: "gold" } : { icon: "🏆", text: "Not in the all-time top 20 yet" },
            p ? { icon: "🏁", text: `${int(p.weekScore)} race XP this week`, kind: n(p.weekScore) ? "green" : "" } : null,
            p ? { icon: "👻", text: `${int(p.eggsFound)} of 100 ghosts found`, kind: n(p.eggsFound) ? "ice" : "" } : null,
            u && n(u.floor) > 1 && n(u.floor) >= lvl ? { icon: "🛡️", text: `Level ${n(u.floor)} kept from before the one-level switch`, kind: "ice" } : null,
          ]),
        ),
      ),
    );
  });
  return station({
    icon: "🗼",
    title: "The summit",
    desc: "Your Send Power comes from your SendRH.com account, and only from there. Everything you do in Sendy Universe earns XP toward your level, and your level never goes down.",
    wide: true,
    children: [body],
    actions: [
      verb("Read my XP counter", "rhPoints(account) and rhPointsOf(account): the chain's XP counter for your Send ID (net of decay: what the boards and the race read), and rhAllTimePlace: your all-time place. Free reads. Your level counts every XP you ever earned, so decay never lowers it.", async () => {
        if (!rhJoined()) throw refuse("Join first: XP belongs to a Send ID.");
        const [p, raw, place] = await Promise.all([view("RhPointsViewFacet", "rhPoints", [BigInt(RH.account)]), view("RhPointsViewFacet", "rhPointsOf", [BigInt(RH.account)]), view("RhPointsViewFacet", "rhAllTimePlace", [BigInt(RH.account)])]);
        return { p, raw, place };
      }, { icon: "🔮", kind: "ghost", fn: ["RhPointsViewFacet.rhPoints", "RhPointsViewFacet.rhPointsOf", "RhPointsViewFacet.rhAllTimePlace"], done: "XP read", float: (r) => `${int(r.raw)} XP`, floatKind: "xp" }),
      chipBtn("👻 Ghost Gallery →", "Walks to the Ghost Gallery: 100 ghosts hide across Send Town, 20 XP each", () => ctx.go("ghosts")),
    ],
  });
}

// --- the fountain: the daily check-in ---------------------------------------------------------------
function fountain(ctx, F) {
  const pool = h("div.pl-power-pool", { "aria-hidden": "true" }, h("span.pl-power-drop", "💧"), h("span.pl-power-drop", "💧"), h("span.pl-power-drop", "💧"));
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "The check-in");
    const c = await view("RhPointsViewFacet", "rhCheckInState", [BigInt(RH.account)]);
    pool.classList.toggle("is-open", c.open);
    F.checkIn.disabled = !c.open; // (today's is in: the button says when to come back)
    if (c.open) delete F.checkIn.dataset.why;
    else F.checkIn.dataset.why = "You have checked in today: come back tomorrow";
    return h(
      "div.stack",
      c.open ? h("p.pl-power-ready", "⛲ The fountain is full: check in for today's XP.") : h("div.row", countdown(n(c.nextAt), { prefix: "Fills again in", ready: "⛲ Ready!", tip: "rhCheckInState: one paid check-in a day, open again at 00:00 UTC", onReady: () => body.redraw() })),
      h("div", { "data-more": "" }, rewards([
        { icon: "🕐", text: n(c.checkinAt) ? `Last check-in ${timeOf(c.checkinAt)}` : "Never checked in yet" },
        { icon: c.showedUp ? "✅" : "💤", text: c.showedUp ? "You showed up today, so your XP is safe" : "Not seen in the last day: stay away too long and XP fades", kind: c.showedUp ? "green" : "gold" },
      ])),
    );
  });
  F.checkIn = verb("Check in", "rhCheckIn(): pays daily 60 XP (times your boost stack) once a day (it opens again at 00:00 UTC), and counts you present for decay. Before it fills, the fountain tells you when to come back (nothing is sent). Relayed when you're signed in: no pop-up.", async () => {
    if (!rhJoined()) throw refuse("Join first: the fountain pays a Send ID.");
    const c = await view("RhPointsViewFacet", "rhCheckInState", [BigInt(RH.account)]);
    if (!c.open) {
      const left = Math.max(0, n(c.nextAt) - (await now()));
      throw refuse(`Not yet: the fountain fills again in ${left >= 3600 ? `${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m` : `${Math.ceil(left / 60)}m`}. Your last check-in already counts you present for decay.`);
    }
    pool.classList.add("is-pouring");
    try {
      return await rhAct("RhPointsFacet", "rhCheckIn", [], { label: "⛲ Check in" });
    } finally {
      setTimeout(() => pool.classList.remove("is-pouring"), 900);
    }
  }, {
    icon: "⛲", big: true, kind: "primary", fn: "RhPointsFacet.rhCheckIn", step: "rh-checkin", xp: 15, sound: "coins", done: "Checked in",
    after: (r, b) => {
      const paid = eventOf(r, "RhCheckedIn");
      const refused = eventOf(r, "RhCheckInRefused");
      if (paid) {
        floatText(b, `+${int(paid.awarded)} XP`, { kind: "xp", big: true });
        burst(b, { kind: "stars", count: 30 });
      } else if (refused) floatText(b, "Visit stamped (no payout yet)", { kind: "info" });
    },
  });
  return station({
    icon: "⛲",
    title: "The fountain",
    desc: "The daily check-in: once a day, open again at 00:00 UTC with every other daily thing. Showing up also keeps decay away.",
    children: [pool, body],
    actions: [F.checkIn, verb("Read the fountain", "rhCheckInState(account): your last check-in, the last visit, whether it pays now and when it next does. A free read.", () => {
      if (!rhJoined()) throw refuse("Join first.");
      return view("RhPointsViewFacet", "rhCheckInState", [BigInt(RH.account)]);
    }, { icon: "🔍", kind: "ghost", fn: "RhPointsViewFacet.rhCheckInState", done: "Fountain read" })],
  });
}

// --- the boost engine -----------------------------------------------------------------------------------
function boostEngine(ctx) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "The boost stack");
    const b = await view("RhPointsViewFacet", "rhBoostStack", [BigInt(RH.account)]);
    const seg = (icon, label, v100, tip, until, go, goTip) =>
      h(
        `div.pl-power-boost${n(v100) > 100 ? ".is-on" : ""}`,
        { "data-tip": tip },
        h("span.pl-power-boosticon", { "aria-hidden": "true" }, icon),
        h("div", h("b", label), h("small.dim", n(v100) > 100 ? `+${x100(n(v100) - 100)}` : "off")),
        n(v100) > 100 && n(until) ? countdown(n(until), { prefix: "for", ready: "ended" }) : go ? chipBtn("How →", goTip, () => ctx.go(go)) : null,
      );
    return h(
      "div.stack",
      h("div.pl-power-mult", { "data-tip": "rhBoostStack: 1 + the sum of (each boost − 1), in hundredths" }, h("small", "Every award is multiplied by"), h("b.display", x100(b.total100))),
      seg("🏛️", `Community (${int(b.liveCommunities)} live)`, b.community100, "10× while you're verified in at least one live community", 0, "halls", "Walks to the Community Halls: join a live community for the 10×"),
      // (Rocket Run is retired, 2026-12-13: a boost won before that lasts out its 24 hours, and then there are no more)
      n(b.arcade100) > 100 ? seg("🚀", "Your last Rocket Run boost", b.arcade100, "Rocket Run has retired. This boost lasts out its 24 hours", b.arcadeUntil, null) : null,
      seg("👑", n(b.weeklyWeek) ? `Biggest Sender prize (week ${int(b.weeklyWeek)})` : "Biggest Sender prize", b.weekly100, "A top-ten finish in the weekly race boosts you for the week after", b.weeklyUntil, null),
      h("div.pl-power-boost.is-web", { "data-tip": "Holder Boost, OG tiers and Diamond Hands need USD prices and holder history, so they stay on SendRH.com" }, h("span.pl-power-boosticon", { "aria-hidden": "true" }, "🌐"), h("div", h("b", "Holder, OG, Diamond Hands"), h("small.dim", "SendRH.com only")), chipBtn("Kiosk →", "Walks to the SendRH.com Kiosk, which explains them", () => ctx.go("kiosk"))),
    );
  });
  return station({
    icon: "⚙️",
    title: "The boost engine",
    desc: "Boosts add up: 1 + the sum of each boost's extra. The chain holds two of the site's inputs: live communities and the Biggest Sender prize.",
    children: [body],
    actions: [verb("Read the stack", "rhBoostStack(account): each boost and the total, in hundredths. A free read.", () => {
      if (!rhJoined()) throw refuse("Join first.");
      return view("RhPointsViewFacet", "rhBoostStack", [BigInt(RH.account)]);
    }, { icon: "⚙️", kind: "ghost", fn: "RhPointsViewFacet.rhBoostStack", done: "Stack read", float: (b) => x100(b.total100), floatKind: "xp" })],
  });
}

// --- today's ledger: caps used ------------------------------------------------------------------------
function todayLedger(ctx) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "Today's caps");
    const id = BigInt(RH.account);
    const [list, social, t] = await Promise.all([view("RhPointsViewFacet", "rhTodayCounts", [id]), view("RhPointsViewFacet", "rhSocialToday", [id]), now()]);
    const rows = [...list].filter((k) => !k.ledgerOnly && n(k.dailyCap)).sort((a, b) => n(b.count) / n(b.dailyCap) - n(a.count) / n(a.dailyCap));
    const nextDay = (utcDay(t) + 1) * 86400;
    return h(
      "div.stack",
      meter({ label: "Social budget today", value: n(social[0]), max: n(social[1]) || 1, kind: n(social[0]) >= n(social[1]) ? "red" : "gold", text: `${int(social[0])} / ${int(social[1])}`, icon: "🧮", tip: "rhSocialToday: XP the social kinds paid today, against the shared daily budget" }),
      h("div.row", countdown(nextDay, { prefix: "Caps reset in", ready: "New day!", tip: "Caps count per UTC day", onReady: () => body.redraw() })),
      h(
        "div.pl-power-caps",
        rows.map((k) => {
          const [icon, label, go] = kindInfo(kindName(k.kind));
          const full = n(k.count) >= n(k.dailyCap);
          return h(
            "div.pl-power-cap",
            meter({ label, value: n(k.count), max: n(k.dailyCap), kind: full ? "red" : "green", icon, text: `${int(k.count)} / ${int(k.dailyCap)}`, tip: `${kindName(k.kind)}: awards today against its daily cap${k.race ? " · counts for Biggest Sender" : ""}` }),
            !full && go && go !== ctx.id ? chipBtn("Earn →", `Walks to where ${label.toLowerCase()} pays`, () => ctx.go(go)) : null,
          );
        }),
      ),
    );
  });
  return station({
    icon: "📒",
    title: "Today's ledger",
    desc: "Each kind pays up to a daily count, and the social kinds share one daily budget. Full bars are done for today; the rest point where to earn.",
    children: [body],
    actions: [verb("Read today's caps", "rhTodayCounts(account) and rhSocialToday(account): every kind's cap and today's count, and the social budget. Free reads.", async () => {
      if (!rhJoined()) throw refuse("Join first.");
      return Promise.all([view("RhPointsViewFacet", "rhTodayCounts", [BigInt(RH.account)]), view("RhPointsViewFacet", "rhSocialToday", [BigInt(RH.account)])]);
    }, { icon: "📒", kind: "ghost", fn: ["RhPointsViewFacet.rhTodayCounts", "RhPointsViewFacet.rhSocialToday"], done: "Caps read" })],
  });
}

// --- the hourglass: decay ---------------------------------------------------------------------------------
function hourglass(ctx, F) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "The decay forecast");
    const d = await view("RhPointsViewFacet", "rhDecayForecast", [BigInt(RH.account)]);
    const verdict = d.protectedByFloor
      ? { icon: "🛡️", text: "Protected: balances of 5,000 or less never decay", kind: "green" }
      : n(d.drain)
        ? { icon: "⏳", text: `Tonight takes ${int(d.drain)} off the XP counter (${pct10(d.pct10)}): your level stays`, kind: "red" }
        : { icon: "✅", text: d.showedUp ? "You showed up: tonight takes nothing" : "Tonight takes nothing (the first two days away are free)", kind: "green" };
    return h(
      "div.stack",
      h("div.pl-power-glass", { "aria-hidden": "true" }, n(d.drain) ? "⏳" : "⌛"),
      rewards([verdict]),
      h("div.row", countdown(n(d.nextSweepAt), { prefix: "Next sweep in", ready: "Sweeping", tip: "rhDecayForecast: decay is charged as at 00:00 UTC each day, applied lazily", onReady: () => body.redraw() })),
      rewards([
        { icon: "🚶", text: `Days away: ${int(d.streak)}${n(d.awayPct10) ? ` (${pct10(d.awayPct10)})` : ""}` },
        d.readOnly ? { icon: "🔇", text: `Read-only adds ${pct10(d.readOnlyPct10)} a day`, kind: "red" } : null,
        n(d.pending) ? { icon: "🧾", text: `${int(d.pending)} from days not settled yet`, kind: "gold" } : { icon: "🧾", text: `Settled through ${dateOf(n(d.settledThrough) * 86400)}` },
      ]),
    );
  });
  F.settleDecay = verb("Settle my decay", "rhSettleDecay(account): applies every day of decay not applied yet and moves you on both boards. Anyone may call it for anyone; your views already show it net. Sent from your wallet (it isn't relayed).", async () => {
    if (!rhJoined()) throw refuse("Join first.");
    return rhAct("RhPointsFacet", "rhSettleDecay", [BigInt(RH.account)], { label: "⏳ Settle decay" });
  }, { icon: "⏳", kind: "ghost", fn: ["RhPointsFacet.rhSettleDecay", "RhPointsViewFacet.rhDecayForecast"], xp: 5, done: "Decay settled" });
  return station({
    icon: "⏳",
    title: "The hourglass",
    desc: "Stay away more than two days and the chain's XP counter (what the boards and the race read) fades; your level never does: 0.4% a day, plus 0.2% for each further day, at most 4%. A tap at the fountain counts as showing up.",
    children: [body],
    actions: [F.settleDecay],
  });
}

// --- Biggest Sender: the weekly race -------------------------------------------------------------------
function race(ctx, F) {
  let tab = "now";
  const tabs = h("div.pl-power-tabs", { role: "tablist" });
  const drawTabs = () =>
    clear(
      tabs,
      [["now", "This week"], ["last", "Last winners"]].map(([k, label]) => h("button.chip.btnlike", { type: "button", role: "tab", "aria-selected": String(tab === k), "aria-pressed": String(tab === k), "data-tip": k === "now" ? "This week's live standings" : "The latest settled week and its prizes", onclick: () => ((tab = k), drawTabs(), body.redraw()) }, label)),
    );
  drawTabs();
  const body = live(async () => {
    await rhNow();
    const [wk, cfg, t] = await Promise.all([view("RhPointsViewFacet", "rhRaceWeek"), view("RhPointsViewFacet", "rhPointsConfig"), now()]);
    const v = tab === "now" ? await view("RhPointsViewFacet", "rhBiggestSender", [wk.week]) : await view("RhPointsViewFacet", "rhLastBiggestSender");
    // players only (house.js): a settled week as it was paid (its RhWeekPrize events: V16), the live one ranked as its
    // settle will rank it
    const rows = [...v.standings].map((s) => ({ account: n(s.account), score: s.score, rank: s.rank, boost100: s.boost100 }));
    const list = v.settled ? await paidRows(v.week, rows) : boardWithoutHouse(rows, C.manifest);
    const [names, avs, pics] = await Promise.all([rhNames(list.map((s) => s.account)), rhAvatars(list.map((s) => s.account)), rhPictures(list.map((s) => n(s.account)))]);
    const mine = RH.account ? n(await view("RhPointsViewFacet", "rhWeekScoreOf", [v.week || wk.week, BigInt(RH.account)])) : 0;
    // last week settles only during this one (rhSettleWeek, no retroactive prizes): say until when
    const prevWeek = n(wk.week) - 1;
    const prev = tab === "now" && prevWeek >= n(cfg.firstWeek) ? await view("RhPointsViewFacet", "rhBiggestSender", [BigInt(prevWeek)]).catch(() => null) : null;
    const settleNote =
      prev && !prev.settled && prev.standings.length && n(prev.settleClosesAt) > t
        ? h("div.row", h("small.dim", { "data-tip": "rhBiggestSender(week).settleClosesAt: a finished week settles only during the week after it; after that its prizes are never paid, as on SendRH.com" }, `Week ${int(prevWeek)} is waiting to be settled: anyone may, until`), countdown(n(prev.settleClosesAt), { prefix: "", ready: "closed", onReady: () => body.redraw() }))
        : null;
    const head =
      tab === "now"
        ? h("div.stack", h("div.row", h("b", `Week ${int(wk.week)}`), countdown(n(wk.endsAt), { prefix: "Ends in", ready: "Finished: settle it", tip: "rhRaceWeek: ISO weeks, Monday 00:00 UTC", onReady: () => body.redraw() })), settleNote)
        : n(v.week)
          ? h("div.row", h("b", `Week ${int(v.week)}`), h("span.chip.gold", { "data-tip": "rhLastBiggestSender: the latest settled week" }, `settled ${dateOf(v.settledAt)}`), n(v.until) > t ? countdown(n(v.until), { prefix: "Prizes run", ready: "Prizes ended" }) : null)
          : h("p.dim", "No week has been settled yet.");
    if (!list.length) return h("div.stack", head, h("p.dim", tab === "now" ? "Nobody has scored this week yet. Every post, call and check-in counts: the board is wide open." : "No winners yet."));
    const podium = list.slice(0, 3);
    const rest = list.slice(3);
    const row = (s) =>
      h(
        `div.pl-power-row${n(s.account) === RH.account ? ".is-me" : ""}`,
        h("span.pl-power-rank", n(s.rank) <= 3 ? MEDAL[n(s.rank) - 1] : `#${int(s.rank)}`),
        withRhFace(h("span.pl-power-av", { "aria-hidden": "true" }, avs.get(n(s.account)) ?? "🚀"), pics.get(n(s.account))),
        h("b.pl-power-rname", names.get(n(s.account))),
        h("span.pl-power-score", int(s.score)),
        n(s.boost100) ? h("span.chip.gold", { "data-tip": "The prize this place won: a boost on everything earned until the prizes end" }, `+${x100(n(s.boost100) - 100)}`) : null,
      );
    return h(
      "div.stack",
      head,
      h(
        "div.pl-power-podium",
        [podium[1], podium[0], podium[2]].map((s, i) =>
          s
            ? h(`div.pl-power-step.pl-power-step-${[2, 1, 3][i]}${n(s.account) === RH.account ? ".is-me" : ""}`, withRhFace(h("span.pl-power-av", { "aria-hidden": "true" }, avs.get(n(s.account)) ?? "🚀"), pics.get(n(s.account))), h("b", names.get(n(s.account))), h("small", `${int(s.score)} pts`), h("span.pl-power-plinth", MEDAL[n(s.rank) - 1] ?? `#${int(s.rank)}`))
            : h("div.pl-power-step.is-empty"),
        ),
      ),
      rest.length ? h("div.pl-power-rows", rest.map(row)) : null,
      RH.account && !list.some((s) => n(s.account) === RH.account) ? h("div.pl-power-row.is-me", h("span.pl-power-rank", "—"), h("span.pl-power-av", "🫵"), h("b.pl-power-rname", "You"), h("span.pl-power-score", int(mine)), h("small.dim", `top ${int(cfg.weekWinners)} win`)) : null,
    );
  });
  F.settle = verb("Settle last week", "rhSettleWeek(week): pays a finished week's prizes to its top ten (5× for first down to 1.25× for tenth, ties sharing a rung) until the end of the week after. Only last week can be settled, and only during this week: a week nobody settles in time pays nothing, never retroactively (as on SendRH.com). Anyone may call it. Sent from your wallet.", async () => {
    const [wk, cfg] = await Promise.all([view("RhPointsViewFacet", "rhRaceWeek"), view("RhPointsViewFacet", "rhPointsConfig")]);
    const w = n(wk.week) - 1;
    if (w < n(cfg.firstWeek)) throw refuse("No finished week to settle yet: the race started this week.");
    const v = await view("RhPointsViewFacet", "rhBiggestSender", [BigInt(w)]);
    if (v.settled) throw refuse(`Week ${w} is already settled.`);
    if (n(v.settleClosesAt) <= (await now())) throw refuse(`Week ${w}'s window to settle closed: its prizes are never paid now.`);
    return rhAct("RhPointsFacet", "rhSettleWeek", [BigInt(w)], { label: `👑 Settle week ${w}` });
  }, { icon: "👑", kind: "ghost", fn: ["RhPointsFacet.rhSettleWeek", "RhPointsViewFacet.rhLastBiggestSender"], xp: 10, sound: "coins", done: "Week settled: prizes paid", win: (r) => (r?.logs ?? []).some((l) => l?.name === "RhWeekPrize" && Number(l.args?.account) === RH.account), fx: "coins" });
  return station({
    icon: "🏁",
    title: "Biggest Sender",
    desc: "The weekly race: base points from everything you do, Monday to Monday (UTC). The top ten win a boost on everything they earn the following week.",
    wide: true,
    children: [tabs, body],
    actions: [F.settle, verb("Read the race", "rhRaceWeek, rhBiggestSender(week) and rhWeekScoreOf(week, you): this week's window, the top ten and your score. Free reads.", async () => {
      const wk = await view("RhPointsViewFacet", "rhRaceWeek");
      return Promise.all([view("RhPointsViewFacet", "rhBiggestSender", [wk.week]), RH.account ? view("RhPointsViewFacet", "rhWeekScoreOf", [wk.week, BigInt(RH.account)]) : 0n]);
    }, { icon: "🏁", kind: "ghost", fn: ["RhPointsViewFacet.rhRaceWeek", "RhPointsViewFacet.rhBiggestSender", "RhPointsViewFacet.rhWeekScoreOf"], done: "Race read" })],
  });
}

/**
 * A settled week's rows as the settle paid them (V16, round 6): each winner's RhWeekPrize carries the rank and the rung
 * rhSettleWeek gave it, the house passed over, while rhBiggestSender's rank and boost100 count every row still on the
 * board (a house Send ID the owner's import put back, or one marked after the week settled, which was paid as a player
 * then). Rows with no prize (the house's) are left out, and so is a listed house Send ID that was paid (a week settled
 * before the marks): the players keep their paid rank and rung. Without the events (the logs can't be read): the
 * players as the view ranks them, as before.
 */
async function paidRows(week, rows) {
  const prizes = await rhLogs("RhPointsFacet", "RhWeekPrize", [topicNum(week)]).catch(() => null);
  if (!prizes?.length) return players(rows, C.manifest, { idOf: (s) => s.account });
  const paid = new Map(prizes.map((l) => [n(l.args.account), l.args]));
  const won = rows.filter((s) => paid.has(s.account)).map((s) => ({ ...s, rank: n(paid.get(s.account).rank), boost100: n(paid.get(s.account).boost100) }));
  // B1 (round 7): a week settled before the house was marked (5965e75's settle has no house rule) paid a cast or house
  // Send ID too: its row goes, the players keep the rank and rung they were paid
  return players(won, C.manifest, { idOf: (s) => s.account });
}

// --- Hall of Fame: the all-time top twenty -----------------------------------------------------------------
function hallOfFame() {
  const body = live(async () => {
    await rhNow();
    const rows = [...(await view("RhPointsViewFacet", "rhAllTimeTop"))].map((s) => ({ account: n(s.account), score: s.score, rank: s.rank, level: s.level }));
    const list = boardWithoutHouse(rows, C.manifest); // players only (house.js)
    if (!list.length) return h("p.dim", "The hall is empty: the first XP earned in Send Town puts its owner here.");
    const [names, avs, pics] = await Promise.all([rhNames(list.map((s) => s.account)), rhAvatars(list.map((s) => s.account)), rhPictures(list.map((s) => n(s.account)))]);
    return h(
      "div.pl-power-rows.is-fame",
      list.map((s) =>
        h(
          `div.pl-power-row${n(s.account) === RH.account ? ".is-me" : ""}`,
          h("span.pl-power-rank", n(s.rank) <= 3 ? MEDAL[n(s.rank) - 1] : `#${int(s.rank)}`),
          withRhFace(h("span.pl-power-av", { "aria-hidden": "true" }, avs.get(n(s.account)) ?? "🚀"), pics.get(n(s.account))),
          h("b.pl-power-rname", names.get(n(s.account))),
          h("span.chip", { "data-tip": "The level this counter reaches (their level counts every XP ever earned, so it may be higher)" }, `Lv ${int(s.level)}`),
          h("span.pl-power-score", int(s.score)),
        ),
      ),
    );
  });
  return station({
    icon: "🏛️",
    title: "Hall of Fame",
    desc: "The all-time top twenty on the chain's XP counter, net of decay. Ties go to the older Send ID.",
    children: [body],
    actions: [verb("Read the hall", "rhAllTimeTop(): the top twenty, re-sorted by points net of decay not settled yet. A free read.", () => view("RhPointsViewFacet", "rhAllTimeTop"), { icon: "🏛️", kind: "ghost", fn: "RhPointsViewFacet.rhAllTimeTop", done: "Hall read" })],
  });
}

// --- the Universe levels: the top twenty by Universe XP, as the game server counts it (game/meta/xp.mjs) -----------------
function levelsBoard() {
  const body = live(async () => {
    const r = await rhApi("meta/xp/board");
    const list = players(r?.board ?? [], C.manifest, { idOf: (x) => x.account }); // players only (house.js)
    if (!list.length) return h("p.dim", "Nobody has earned XP in Sendy Universe yet: the first XP puts its owner here.");
    const [avs, pics] = await Promise.all([rhAvatars(list.map((x) => x.account)), rhPictures(list.map((x) => n(x.account)))]);
    return h(
      "div.pl-power-rows.is-fame",
      list.map((x, i) =>
        h(
          `div.pl-power-row${n(x.account) === RH.account ? ".is-me" : ""}`,
          h("span.pl-power-rank", i < 3 ? MEDAL[i] : `#${i + 1}`),
          withRhFace(h("span.pl-power-av", { "aria-hidden": "true" }, avs.get(n(x.account)) ?? "🚀"), pics.get(n(x.account))),
          h("b.pl-power-rname", x.name ?? `Send ID #${x.account}`),
          h("span.chip", { "data-tip": x.title }, `Lv ${int(x.level)}`),
          h("span.pl-power-score", `${int(x.xp)} XP`),
        ),
      ),
    );
  });
  return station({
    icon: "🌌",
    title: "Universe levels",
    desc: "The top twenty by Universe XP: everything each player earned in Sendy Universe, counted by the game server. It never goes down.",
    children: [body],
  });
}

// --- the level ladder ----------------------------------------------------------------------------------------
function levelLadder() {
  const xp = h("input", { type: "number", min: 0, step: 1, value: "10000", "aria-label": "XP", "data-tip": "Any amount of XP" });
  const lv = h("input", { type: "number", min: 1, max: 381, step: 1, value: "10", "aria-label": "Level", "data-tip": "A level, 1 to 381" });
  const out = h("div");
  const body = live(async () => {
    await rhNow();
    // your level: the server's Universe XP (meta/uxp.js), on the same table the chain holds
    const p = RH.account ? await loadUxp().catch(() => null) : null;
    const from = p ? Math.min(381, n(p.level) + 1) : 2;
    const rows = await Promise.all([0, 1, 2, 3, 4].map(async (i) => {
      const L = from + i;
      if (L > 381) return null;
      const [need, title] = await Promise.all([view("RhPointsViewFacet", "rhXpForLevel", [BigInt(L)]), view("RhPointsViewFacet", "rhTitleForLevel", [BigInt(L)])]);
      return { L, need, title };
    }));
    return h("div.pl-power-ladder", rows.filter(Boolean).reverse().map((r) => h("div.pl-power-rung", h("span.chip", `Lv ${r.L}`), h("b", r.title), h("small.dim", `${int(r.need)} XP${p ? ` · ${int(Math.max(0, n(r.need) - n(p.xp)))} to go` : ""}`))), p ? h("div.pl-power-rung.is-me", h("span.chip.green", `Lv ${int(p.level)}`), h("b", p.title), h("small.dim", "you are here")) : null);
  });
  return station({
    icon: "🪜",
    title: "The level ladder",
    desc: "The site's level table, precomputed on-chain to level 381. Each level has a title.",
    children: [body, h("div.row", h("label.field", "XP", xp), h("label.field", "Level", lv)), out],
    actions: [
      verb("Which level?", "rhLevelForXp(xp) and rhTitleForLevel: the level and title this much XP reaches. Free reads.", async () => {
        const L = await view("RhPointsViewFacet", "rhLevelForXp", [BigInt(Math.max(0, Math.floor(Number(xp.value) || 0)))]);
        clear(out, h("p", `${int(xp.value)} XP is level ${int(L)}: `, h("b", await view("RhPointsViewFacet", "rhTitleForLevel", [L]))));
        return L;
      }, { icon: "🧮", kind: "ghost", fn: ["RhPointsViewFacet.rhLevelForXp", "RhPointsViewFacet.rhTitleForLevel"], done: "Level found" }),
      verb("How much for…", "rhXpForLevel(level): the XP a level needs. A free read.", async () => {
        const L = Math.max(1, Math.min(381, Math.floor(Number(lv.value) || 1)));
        const [need, title] = await Promise.all([view("RhPointsViewFacet", "rhXpForLevel", [BigInt(L)]), view("RhPointsViewFacet", "rhTitleForLevel", [BigInt(L)])]);
        clear(out, h("p", `Level ${L} (`, h("b", title), `) needs ${int(need)} XP.`));
        return need;
      }, { icon: "📏", kind: "ghost", fn: "RhPointsViewFacet.rhXpForLevel", done: "Threshold read" }),
    ],
  });
}

// --- the rulebook: kinds, config, refs ------------------------------------------------------------------------
function rulebook() {
  const tag = h("select", { "aria-label": "Receipt", "data-tip": "Which award's receipt to check" }, h("option", { value: "daily" }, "Today's check-in"), h("option", { value: "customize" }, "Today's customize"));
  const who = h("input", { type: "text", placeholder: "@handle or Send ID (you if empty)", autocomplete: "off", "aria-label": "Whose receipt", "data-tip": "Whose receipt to check" });
  const out = h("div");
  const body = live(async () => {
    const [[kinds, cfgs], c] = await Promise.all([view("RhPointsViewFacet", "rhPointKinds"), view("RhPointsViewFacet", "rhPointsConfig")]);
    return h(
      "div.stack",
      rewards([
        { icon: "🧱", text: `${int(c.eventCap)} most per award` },
        { icon: "🧮", text: `${int(c.socialDayCap)} social a day` },
        { icon: "⛲", text: `check-in ${int(c.dailyBase)} a day` },
        { icon: "👻", text: `${int(c.eggTotal)} ghosts × ${int(c.eggBase)}` },
        { icon: "⏳", text: `decay ${pct10(c.decayBase10)} + ${pct10(c.decayAccel10)}/day after ${int(c.decayGraceDays)} free days, max ${pct10(c.decayMax10)}; read-only +${pct10(c.decayReadOnly10)}; floor ${int(c.decayFloor)}` },
        { icon: "🏁", text: `top ${int(c.weekWinners)} win the week; hall of ${int(c.allTimeTop)}; ${int(c.maxLevel)} levels` },
      ]),
      h(
        "div.pl-power-kinds",
        h("div.pl-power-krow.is-head", h("b", "Kind"), h("b", "Cap/day"), h("b", "Social"), h("b", "Race")),
        [...kinds].map((k, i) => {
          const cf = cfgs[i];
          const [icon, label] = kindInfo(kindName(k));
          return h(`div.pl-power-krow${cf.ledgerOnly ? ".is-ledger" : ""}`, { "data-tip": `${kindName(k)}${cf.ledgerOnly ? ": its own ledger, never XP toward a level" : ""}` }, h("span", `${icon} ${label}`), h("span", n(cf.dailyCap) ? int(cf.dailyCap) : "∞"), h("span", cf.social ? "✓" : "·"), h("span", cf.race ? "✓" : "·"));
        }),
      ),
    );
  });
  return station({
    icon: "📜",
    title: "The rulebook",
    desc: "How every kind pays, straight from the chain: its daily cap, whether it shares the social budget, whether it counts in the race. And a receipt checker: every award spends a ref, once.",
    children: [body, h("div.row", h("label.field", "Receipt", tag), h("label.field", "Whose", who)), out],
    actions: [
      verb("Read the rules", "rhPointKinds() and rhPointsConfig(): every kind and the module's numbers. Free reads.", () => Promise.all([view("RhPointsViewFacet", "rhPointKinds"), view("RhPointsViewFacet", "rhPointsConfig")]), { icon: "📜", kind: "ghost", fn: ["RhPointsViewFacet.rhPointKinds", "RhPointsViewFacet.rhPointsConfig"], done: "Rules read" }),
      verb("Check the receipt", "rhPointRef(tag, account, UTC day) builds the award's ref (keccak256(tag, a, b)); rhRefSpent(ref) says whether it has paid. Free reads.", async () => {
        const id = who.value.trim() ? await resolveAccount(who.value) : RH.account;
        if (!id) throw refuse("Whose? Join first, or name a member.");
        const day = utcDay(await now());
        const ref = await view("RhPointsViewFacet", "rhPointRef", [encodeBytes32String(tag.value), BigInt(id), BigInt(day)]);
        const spent = await view("RhPointsViewFacet", "rhRefSpent", [ref]);
        clear(out, h(spent ? "p.good" : "p.dim", `${spent ? "✅ Paid" : "⬜ Not paid yet"}: ${tag.value} for Send ID #${id} on ${dateOf(day * 86400)} (ref ${String(ref).slice(0, 10)}…)`));
        return spent;
      }, { icon: "🧾", kind: "ghost", fn: ["RhPointsViewFacet.rhPointRef", "RhPointsViewFacet.rhRefSpent"], done: "Receipt checked" }),
    ],
  });
}

// --- 👑 the owner's desk -----------------------------------------------------------------------------------------
function kindDesk() {
  const kind = h("select", { "aria-label": "Kind", "data-tip": "The kind to re-tune" });
  const cap = h("input", { type: "number", min: 0, max: 65535, step: 1, value: "10", "aria-label": "Daily cap", "data-tip": "Awards per account per UTC day (0 = no count cap)" });
  const social = h("input", { type: "checkbox", "aria-label": "Social", "data-tip": "Shares the social daily budget" });
  const raceBox = h("input", { type: "checkbox", "aria-label": "Race", "data-tip": "Counts for Biggest Sender" });
  const ledger = h("input", { type: "checkbox", "aria-label": "Ledger only", "data-tip": "Its own ledger: never adds XP" });
  let cfgs = [];
  const load = live(async () => {
    const [kinds, cf] = await view("RhPointsViewFacet", "rhPointKinds");
    cfgs = [...cf];
    if (!kind.options.length) {
      [...kinds].forEach((k, i) => kind.append(h("option", { value: k, "data-i": String(i) }, kindInfo(kindName(k))[1] + ` (${kindName(k)})`)));
      fill();
    }
    return h("small.dim", "Changes apply to awards from now on; the base each module pays is its own.");
  });
  function fill() {
    const c = cfgs[kind.selectedIndex];
    if (!c) return;
    cap.value = String(n(c.dailyCap));
    social.checked = c.social;
    raceBox.checked = c.race;
    ledger.checked = c.ledgerOnly;
  }
  kind.addEventListener("change", fill);
  return station({
    icon: "🎛️",
    title: "Re-tune a kind",
    desc: "The owner may change a kind's daily cap and flags (rhSetPointKind). The site's values are the spec, so this is for tuning the game, carefully.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" }],
    children: [load, h("label.field", "Kind", kind), h("div.row", h("label.field", "Daily cap", cap), h("label.pl-idoffice-check", social, " social"), h("label.pl-idoffice-check", raceBox, " race"), h("label.pl-idoffice-check", ledger, " ledger only"))],
    actions: [verb("Re-tune it", "rhSetPointKind(kind, social, race, dailyCap, ledgerOnly). Only the diamond's owner may.", () => {
      if (!kind.value) throw refuse("Pick a kind first.");
      return rhAct("RhPointsFacet", "rhSetPointKind", [kind.value, social.checked, raceBox.checked, Math.max(0, Math.min(65535, Math.floor(Number(cap.value) || 0))), ledger.checked], { label: "🎛️ Re-tune a kind" });
    }, { icon: "🎛️", kind: "ghost", fn: "RhPointsFacet.rhSetPointKind", xp: 8, done: "Kind re-tuned" })],
  });
}

// --- the house's Send IDs (rhSetHouse): the game's own accounts, off the boards and out of the race ----------------------
function houseDesk() {
  const ids = h("input", { type: "text", placeholder: "#23, #24, 25", "aria-label": "Send IDs", "data-tip": "Send IDs, separated by commas or spaces (at most 64)" });
  const on = h("input", { type: "checkbox", checked: true, "aria-label": "The house's", "data-tip": "Ticked: mark them as the house's; unticked: take the mark off" });
  const { listed } = houseOf(C.manifest);
  const off = (C.manifest?.published?.houseOff ?? []).map(Number);
  return station({
    icon: "🏠",
    title: "The house's Send IDs",
    desc: "Send IDs of the game's own accounts, which nobody plays (on the public game: the practice chain's published accounts, the cast's included). Marked, one keeps what it earns but holds no place on the boards and wins no Biggest Sender prize (rhSetHouse). The game server marks them itself; this is the owner's lever, and it holds: a mark you take off, the server never puts back.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" }],
    children: [
      listed.size ? h("small.dim", { "data-tip": "world.json `published`: the list the game's pages leave out of their lists of players (the house's, as the chain marks them)" }, `This world's house: Send IDs #${[...listed].sort((p, q) => p - q).join(", #")}.`) : null,
      off.length ? h("small.dim", { "data-tip": "world.json `published.houseOff`: the chain's RhHouseSet events say you took these marks off; the game server leaves them so" }, `Marks you took off: Send IDs #${off.join(", #")} (on the boards as players).`) : null,
      h("div.row", h("label.field", "Send IDs", ids), h("label.pl-idoffice-check", on, " the house's")),
    ],
    actions: [verb("Mark them", "rhSetHouse(ids, house): marks (or unmarks) Send IDs as the house's. Marking takes each off the all-time and week boards; unmarking puts it back by its points. Only the diamond's owner may, from its own wallet.", () => {
      const list = [...new Set(String(ids.value).split(/[\s,#]+/).filter(Boolean).map((x) => Number(x)))];
      if (!list.length || list.some((x) => !Number.isSafeInteger(x) || x < 1)) throw refuse("Type the Send IDs, like #23, #24.");
      if (list.length > 64) throw refuse("At most 64 at once.");
      const house = on.checked;
      return sendAs("RhPointsFacet", "rhSetHouse", [list.map(BigInt), house], { label: house ? "🏠 Mark the house's Send IDs" : "🏠 Unmark Send IDs" }).then((r) => {
        // this page lists them as the chain now does at once; the server records the same from the event (V25)
        if (C.manifest?.published) C.manifest.published = withMarks(C.manifest.published, list, house);
        return r;
      });
    }, { icon: "🏠", kind: "ghost", fn: "RhPointsFacet.rhSetHouse", xp: 4, done: "Marked" })],
  });
}

// --- the game's well: XP from every module of the world (rhAwardGame) --------------------------------------
/** "game.quest.gold" -> ["quest", "gold"]. */
const gameParts = (k) => {
  const [, mod = "", action = ""] = kindName(k).split(".");
  return [mod, action];
};
function gameWell(ctx) {
  const ref = h("input", { type: "text", placeholder: "the object's id (a quest run, a position…)", autocomplete: "off", "aria-label": "Object", "data-tip": "The module's object the award was for: a position id, a listing id, a quest run" });
  const pick = h("select", { "aria-label": "Kind", "data-tip": "The game kind whose receipt to check" });
  const out = h("div");
  const body = live(async () => {
    await rhNow();
    const id = rhJoined() ? BigInt(RH.account) : 0n;
    const [list, [used, budget]] = await Promise.all([view("RhPointsGameFacet", "rhGameKinds", [id]), view("RhPointsGameFacet", "rhGameToday", [id])]);
    if (!pick.options.length) [...list].forEach((k) => pick.append(h("option", { value: k.kind }, kindName(k.kind))));
    const rows = [...list].sort((a, b) => n(b.base) - n(a.base));
    return h(
      "div.stack",
      rhJoined()
        ? meter({ label: "The game's budget today", value: n(used), max: n(budget) || 1, kind: n(used) >= n(budget) ? "red" : "gold", text: `${int(used)} / ${int(budget)} base`, icon: "🎮", tip: "rhGameToday: base points the whole game paid you today, against its one daily budget (boosts multiply on top)" })
        : h("p.dim", "With a Send ID, every key action in every building earns XP here."),
      h(
        "div.pl-power-caps",
        rows.map((k) => {
          const [mod, action] = gameParts(k.kind);
          const full = n(k.count) >= n(k.dailyCap);
          return h(
            "div.pl-power-cap",
            meter({ label: `${mod} · ${action}`, value: n(k.count), max: n(k.dailyCap) || 1, kind: full ? "red" : "green", icon: "🎮", text: `${int(k.base)} × ${int(k.count)}/${int(k.dailyCap)}`, tip: `${kindName(k.kind)}: base ${int(k.base)}, up to ${int(k.dailyCap)} a day${n(k.base) ? "" : " (switched off)"}` }),
            !full && mod && mod !== ctx.id ? chipBtn("Earn →", `Walks to the building that pays ${kindName(k.kind)}`, () => ctx.go(mod)) : null,
          );
        }),
      ),
    );
  });
  return station({
    icon: "🎮",
    title: "The game's well",
    desc: "Every module of the world feeds the same level with XP: a quest finished, a monster beaten, a swap, SEND locked, a vote cast. Each action has a base and a daily cap, and the whole game shares one daily budget, so play adds to what the social side pays without swamping it. The game's kinds stay out of the Biggest Sender race.",
    children: [body, h("div.row", h("label.field", "Kind", pick), h("label.field", "Object", ref)), out],
    actions: [
      verb("Read the well", "rhGameKinds(account) and rhGameToday(account): every game kind's base and cap with today's count, and the game's budget. Free reads.", () => Promise.all([view("RhPointsGameFacet", "rhGameKinds", [BigInt(RH.account || 0)]), view("RhPointsGameFacet", "rhGameToday", [BigInt(RH.account || 0)])]), { icon: "🎮", kind: "ghost", fn: ["RhPointsGameFacet.rhGameKinds", "RhPointsGameFacet.rhGameToday"], done: "Well read" }),
      verb("Check a game receipt", "rhGameRef(kind, account, object) builds the ref a game award spends (scoped to the kind and the account); rhRefSpent(ref) says whether it paid. Free reads.", async () => {
        if (!rhJoined()) throw refuse("Join first: receipts belong to a Send ID.");
        const raw = ref.value.trim();
        if (!/^\d+$/.test(raw)) throw refuse("The object is a number: a position, listing or loan id.");
        // a module's ref for object id n is LibSendPower.ref1(n) = keccak256(abi.encode(n))
        const object = keccak256(AbiCoder.defaultAbiCoder().encode(["uint256"], [BigInt(raw)]));
        const r = await view("RhPointsGameFacet", "rhGameRef", [pick.value, BigInt(RH.account), object]);
        const spent = await view("RhPointsViewFacet", "rhRefSpent", [r]);
        clear(out, h(spent ? "p.good" : "p.dim", `${spent ? "✅ Paid" : "⬜ Not paid"}: ${kindName(pick.value)} for #${raw}`));
        return spent;
      }, { icon: "🧾", kind: "ghost", fn: "RhPointsGameFacet.rhGameRef", done: "Receipt checked" }),
      verb("Try the game's door yourself", "rhAwardGame(wallet, kind, base, ref): only the diamond itself may call it, from a module's action (RhOnlyDiamond), and it can never be relayed. Sent from your wallet, it's refused.", () => sendAs("RhPointsGameFacet", "rhAwardGame", [me(), pick.value || encodeBytes32String("game.quest.gold"), 1000n, "0x" + "0".repeat(64)], { label: "🎮 Knock on the game's door" }), { icon: "🚪", kind: "ghost", fn: "RhPointsGameFacet.rhAwardGame", expectRevert: true, revertText: "Only the diamond's modules pay this way", xp: 5 }),
    ],
  });
}

// --- the site bridge: SendRH.com's side (SENDPOWER-BRIDGE.md) ---------------------------------------------------------
function siteBridge() {
  const who = h("input", { type: "text", placeholder: "@handle or Send ID (you if empty)", autocomplete: "off", "aria-label": "Whose", "data-tip": "Whose site posts and import to read" });
  const evt = h("input", { type: "text", placeholder: "a site event ref (0x… 32 bytes)", autocomplete: "off", spellcheck: "false", "aria-label": "Site event", "data-tip": "The ref the site posted an award under" });
  const out = h("div");
  const body = live(async () => {
    await rhNow();
    const id = BigInt(RH.account || 0);
    const [kinds, [posted, budget], im, mine] = await Promise.all([view("RhPointsSiteFacet", "rhSiteKinds"), view("RhPointsSiteFacet", "rhSiteToday", [id]), view("RhPointsSiteFacet", "rhSiteImportState"), view("RhPointsSiteFacet", "rhSiteImported", [id])]);
    const state = ["never opened", "open", "closed for good"][n(im.state)] ?? "?";
    return h(
      "div.stack",
      h("p.dim", "Off: SendRH.com keeps its own Send Power, and the game shows that number from your SendRH.com account. The bridge would let the site post its awards here and read its points from the chain."),
      rewards([
        { icon: "🌐", text: `${kinds.length} site kinds open to the bridge` },
        { icon: "🧮", text: `site posts today: ${int(posted)} / ${int(budget)}` },
        { icon: "📦", text: `the import: ${state}${n(im.state) ? `, ${int(im.accounts)} accounts, ${int(im.total)} in all` : ""}` },
        { icon: "🪪", text: n(mine) ? `your imported balance: ${int(mine)}` : "nothing imported for you" },
      ]),
    );
  });
  return station({
    icon: "🌉",
    title: "The site bridge",
    desc: "The bridge (off): only Send Power earned on SendRH.com counts, and the game reads it from your SendRH.com account. The diamond's side is built: the site's operator posts the site's own awards (only kinds the diamond knows, under the same caps, each site event once), and the owner may import the site's balances once. The site's side waits for the owner's go-ahead.",
    children: [body, h("div.row", h("label.field", "Whose", who), h("label.field", "Site event", evt)), out],
    actions: [
      verb("Read the bridge", "rhSiteKinds(), rhSiteToday(account), rhSiteImportState() and rhSiteImported(account): what the site may post, what it posted today, and the import. Free reads.", async () => {
        const id = who.value.trim() ? await resolveAccount(who.value) : RH.account || 0;
        return Promise.all([view("RhPointsSiteFacet", "rhSiteKinds"), view("RhPointsSiteFacet", "rhSiteToday", [BigInt(id)]), view("RhPointsSiteFacet", "rhSiteImportState"), view("RhPointsSiteFacet", "rhSiteImported", [BigInt(id)])]);
      }, { icon: "🌉", kind: "ghost", fn: ["RhPointsSiteFacet.rhSiteKinds", "RhPointsSiteFacet.rhSiteToday", "RhPointsSiteFacet.rhSiteImportState", "RhPointsSiteFacet.rhSiteImported"], done: "Bridge read" }),
      verb("Was this site event posted?", "rhSiteRefSeen(siteRef): whether the site's award under that ref reached the chain. A free read.", async () => {
        const r = evt.value.trim();
        if (!/^0x[0-9a-fA-F]{64}$/.test(r)) throw refuse("A site event ref is 32 bytes of hex (0x and 64 digits).");
        const seen = await view("RhPointsSiteFacet", "rhSiteRefSeen", [r]);
        clear(out, h(seen ? "p.good" : "p.dim", seen ? "✅ Posted to the chain" : "⬜ Not posted"));
        return seen;
      }, { icon: "🔎", kind: "ghost", fn: "RhPointsSiteFacet.rhSiteRefSeen", done: "Looked up" }),
      verb("Try posting a site award", "rhSiteAward(account, kind, base, siteRef) and rhSiteAwardBatch(awards): the site's operator posts the site's awards. Anyone else is refused (RhNotOperator).", async () => {
        if (await view("RhAccountsViewFacet", "rhIsOperator", [me()])) throw refuse("You are an operator: your posts are real. Only SendRH.com's operator posts site awards.");
        return sendAs("RhPointsSiteFacet", "rhSiteAward", [BigInt(RH.account || 1), encodeBytes32String("post"), 75n, "0x" + "1".padStart(64, "0")], { label: "🌉 Post a site award (try)" });
      }, { icon: "🌉", kind: "ghost", fn: ["RhPointsSiteFacet.rhSiteAward", "RhPointsSiteFacet.rhSiteAwardBatch"], expectRevert: true, revertText: "Only the site's operator posts", xp: 5 }),
    ],
  });
}

// --- 👑 the game's dials and the bridge's ----------------------------------------------------------------------------
function gameDesk() {
  const kind = h("input", { type: "text", value: "game.quest.gold", autocomplete: "off", spellcheck: "false", "aria-label": "Game kind", "data-tip": "A game.<module>.<action> kind" });
  const base = h("input", { type: "number", min: 0, step: 1, value: "20", "aria-label": "Base", "data-tip": "Its base (0 switches it off)" });
  const cap = h("input", { type: "number", min: 0, max: 65535, step: 1, value: "8", "aria-label": "Daily cap", "data-tip": "Awards per account per UTC day" });
  const budget = h("input", { type: "number", min: 0, step: 50, value: "1000", "aria-label": "Game budget", "data-tip": "Base points the whole game may pay one account a day (0 stops it)" });
  const int0 = (el) => BigInt(Math.max(0, Math.floor(Number(el.value) || 0)));
  return station({
    icon: "🎚️",
    title: "The game's dials",
    desc: "The owner tunes what each game action pays (rhSetGameKind) and the whole game's daily budget (rhSetGameBudget). The calibration and its reasons are in contracts/sendrh/POINTS.md.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" }],
    children: [h("div.row", h("label.field", "Kind", kind), h("label.field", "Base", base), h("label.field", "Cap/day", cap)), h("label.field", "Game budget", budget)],
    actions: [
      verb("Tune a game kind", "rhSetGameKind(kind, base, dailyCap). Only the diamond's owner may.", () => rhAct("RhPointsGameFacet", "rhSetGameKind", [encodeBytes32String(kind.value.trim().slice(0, 31)), int0(base), Math.min(65535, Number(int0(cap)))], { label: "🎚️ Tune a game kind" }), { icon: "🎚️", kind: "ghost", fn: "RhPointsGameFacet.rhSetGameKind", xp: 8, done: "Game kind tuned" }),
      verb("Set the game's budget", "rhSetGameBudget(budget). Only the diamond's owner may.", () => rhAct("RhPointsGameFacet", "rhSetGameBudget", [int0(budget)], { label: "🎚️ Set the game's budget" }), { icon: "🧮", kind: "ghost", fn: "RhPointsGameFacet.rhSetGameBudget", xp: 8, done: "Budget set" }),
    ],
  });
}

function bridgeDesk() {
  const kind = h("input", { type: "text", value: "post", autocomplete: "off", spellcheck: "false", "aria-label": "Site kind", "data-tip": "A kind the diamond already knows (never a game kind)" });
  const maxBase = h("input", { type: "number", min: 0, step: 1, value: "75", "aria-label": "Largest base", "data-tip": "The largest base the site may post for it (0 closes it)" });
  const budget = h("input", { type: "number", min: 0, step: 1000, value: "147524", "aria-label": "Site budget", "data-tip": "The most points the site may post one account a day" });
  const snap = h("input", { type: "text", placeholder: "the published balance file's hash (0x…)", autocomplete: "off", spellcheck: "false", "aria-label": "Snapshot", "data-tip": "keccak256 of the balance file the site publishes, so anyone can check every row" });
  const rows = h("textarea", { rows: 3, placeholder: "Send ID, amount (one per line)", "aria-label": "Import rows", "data-tip": "Rows of the published snapshot: each account once" });
  const int0 = (el) => BigInt(Math.max(0, Math.floor(Number(el.value) || 0)));
  return station({
    icon: "🌉",
    title: "The bridge's levers",
    desc: "Which site kinds the operator may post and how large (rhSetSiteKind), the site's daily budget (rhSetSiteBudget), and the one-time import of the site's balances: opened once with its snapshot and caps, rows imported once per account, then closed for good.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" }],
    children: [h("div.row", h("label.field", "Site kind", kind), h("label.field", "Largest base", maxBase), h("label.field", "Site budget", budget)), h("label.field", "Snapshot", snap), h("label.field", "Import rows", rows)],
    actions: [
      verb("Open a kind to the site", "rhSetSiteKind(kind, maxBase). Only the diamond's owner may.", () => rhAct("RhPointsSiteFacet", "rhSetSiteKind", [encodeBytes32String(kind.value.trim().slice(0, 31)), int0(maxBase)], { label: "🌉 Open a site kind" }), { icon: "🌐", kind: "ghost", fn: "RhPointsSiteFacet.rhSetSiteKind", xp: 8, done: "Site kind set" }),
      verb("Set the site's budget", "rhSetSiteBudget(budget). Only the diamond's owner may.", () => rhAct("RhPointsSiteFacet", "rhSetSiteBudget", [int0(budget)], { label: "🌉 Set the site's budget" }), { icon: "🧮", kind: "ghost", fn: "RhPointsSiteFacet.rhSetSiteBudget", xp: 8, done: "Site budget set" }),
      verb("Open the import", "rhSiteImportOpen(snapshot, perAccountCap, totalCap): once ever, with the published file's hash. Only the diamond's owner may.", () => {
        const s = snap.value.trim();
        if (!/^0x[0-9a-fA-F]{64}$/.test(s)) throw refuse("The snapshot is the published file's 32-byte hash.");
        return rhAct("RhPointsSiteFacet", "rhSiteImportOpen", [s, 100_000n, 10_000_000n], { label: "📦 Open the import" });
      }, { icon: "📦", kind: "ghost", fn: "RhPointsSiteFacet.rhSiteImportOpen", xp: 8, done: "Import opened" }),
      verb("Import rows", "rhSiteImport(accounts, amounts): each account once, within the caps. Only the diamond's owner may.", () => {
        const pairs = rows.value.split("\n").map((l) => l.split(/[,\s]+/).filter(Boolean)).filter((p) => p.length === 2);
        if (!pairs.length) throw refuse("Rows are 'Send ID, amount', one per line.");
        return rhAct("RhPointsSiteFacet", "rhSiteImport", [pairs.map((p) => BigInt(p[0])), pairs.map((p) => BigInt(p[1]))], { label: "📦 Import rows" });
      }, { icon: "📥", kind: "ghost", fn: "RhPointsSiteFacet.rhSiteImport", xp: 8, done: "Rows imported" }),
      verb("Close the import for good", "rhSiteImportClose(): no import can ever run after it. Only the diamond's owner may.", () => rhAct("RhPointsSiteFacet", "rhSiteImportClose", [], { label: "📦 Close the import" }), { icon: "🔒", kind: "danger", fn: "RhPointsSiteFacet.rhSiteImportClose", xp: 8, done: "Import closed" }),
    ],
  });
}
