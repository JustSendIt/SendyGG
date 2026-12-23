// Community Halls (Send Town, module rhCommunity): SendRH.com's communities.
//   The Halls        every community: its token, live or how many verified holders
//                    it still needs, level, activity; your own; this week's board
//   Start one        rhCommunityStart(token, gate): one per listed token, the
//                    founder holds the floor (an amount, or a share of the supply)
//   A hall           join with a verified slot (rhCommunityJoin), leave, re-check
//                    (rhRecheck); live at 10 verified, which gives every verified
//                    member the 10× on XP; XP, level, conviction titles,
//                    the roster; the community wall (space kind 1) and the
//                    holders-only wall (kind 3) with the Wall's composer
//   The cast         rally them to join (and, on the practice chain only, a few
//                    townsfolk accounts make up the numbers to go live)
//   Owner's desk     official communities and the sandbox (rhCommunityOwnerOpen),
//                    the official flag, a squatted hall's new floor
//                    (rhCommunityOwnerReset), the listed tokens (rhTokenSetListed,
//                    the owner or a moderator), and the diamond-only hooks
import { C, NET, call, fmtAmount, getAddress, parseUnits, send } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { TOKEN, refuse } from "../../screens/kit.js";
import { clear, h, toast } from "../../ui.js";
import { grid, meter, rewards, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhRefresh } from "../../sendrh/rh.js";
import { keccak256, toUtf8Bytes } from "/vendor/ethers.min.js";
import {
  avatarOf,
  castIndexes,
  confirmButton,
  ensureCast,
  feed,
  getIdButton,
  handleOf,
  identityStrip,
  live,
  myId,
  nameOfPerson,
  openProfile,
  ownersDesk,
  people,
  refusal,
  rhMove,
  setContext,
  showPoints,
  SPACE,
  spaceOf,
  tickerChip,
  tokenBy,
  tokenList,
  views,
  ZERO32,
} from "./wall.js";
import { num } from "../../helpers.js";

export const GATE = { NONE: 0, TOKENS: 1, PCT: 2 };
export const TIERS = ["Dormant", "Warm", "Active", "Hot", "Blazing"];
const TIER_ICON = ["💤", "🌤️", "⚡", "🔥", "🌋"];
/** The site's sandbox tag (RhCommunityInit.SANDBOX_TOKEN: sha256("justsendit:sandbox:HOOD")[0..20]); no token lives there. */
export const SANDBOX_TAG = "0x66CaB61A7AA9e3E514a35331c54f20A10813B0d4";
/** A fresh tag for another sandbox the owner opens (a token address can have one hall only). */
const freshSandboxTag = () => getAddress("0x" + keccak256(toUtf8Bytes(`SendRH sandbox ${Date.now()}`)).slice(-40));
const day = (t) => (num(t) ? new Date(num(t) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");

/** A hall's name: "$FROG Hall", or "🧪 Sandbox". */
export const hallName = (c) => (c?.sandbox ? "🧪 The Sandbox" : `${tokenLabel(c?.token)} Hall`);
/** A token's label: "$FROG", or the sandbox, or a short address. */
export const tokenLabel = (addr) => (String(addr).toLowerCase() === SANDBOX_TAG.toLowerCase() ? "🧪 Sandbox" : tokenBy(addr) ? `$${tokenBy(addr).symbol}` : `${String(addr).slice(0, 8)}…`);
/** A gate as words: "1,000 $FROG", "0.10% of the supply", "No floor". */
export function gateText(kind, value, token, dec = 18) {
  if (num(kind) === GATE.TOKENS) return `${fmtAmount(BigInt(value), num(dec) || 18, 2)} ${tokenLabel(token)}`;
  if (num(kind) === GATE.PCT) return `${(num(value) / 10_000).toLocaleString("en-US", { maximumFractionDigits: 4 })}% of ${tokenLabel(token)}'s supply`;
  return "No floor";
}
/**
 * What the player holds of a token across their Send ID's linked wallets (the chain's
 * own sum), plus, for $SEND, the SEND in the diamond's ledger: an estimate for choosing
 * a floor; the chain reads it again when it decides.
 */
export async function holdingOf(token) {
  if (!myId()) return 0n;
  const wallets = [...(await view("RhAccountsViewFacet", "rhAccountWallets", [myId()]).catch(() => [me()]))];
  const isSend = String(token).toLowerCase() === String(C.manifest?.sendToken ?? "").toLowerCase();
  let sum = 0n;
  for (const w of wallets) {
    sum += BigInt(await call(token, "TestMemeToken", "balanceOf", [w]).catch(() => 0n));
    if (isSend) sum += BigInt(await view("LedgerFacet", "balanceOf", [w, TOKEN.SEND]).catch(() => 0n));
  }
  return sum;
}

/** Every community, newest first (at most 60), with the player's membership. */
export async function communities() {
  const count = num(await view("RhCommunityViewFacet", "rhCommunityCount", []));
  const ids = [];
  for (let id = count; id >= 1 && ids.length < 60; id--) ids.push(id);
  const rs = await views(ids.map((id) => ["RhCommunityViewFacet", "rhCommunity", [id]]));
  const mine = myId() ? await views(ids.map((id) => ["RhCommunityViewFacet", "rhCommunityMember", [id, myId()]])) : [];
  return ids.map((id, k) => ({ ...norm(rs[k]), me: mine[k] && !(mine[k] instanceof Error) ? memberNorm(mine[k]) : null })).filter((c) => c.id);
}
function norm(c) {
  if (!c || c instanceof Error) return {};
  return {
    id: num(c.id), token: String(c.token), founder: num(c.founder), live: Boolean(c.live), official: Boolean(c.official), sandbox: Boolean(c.sandbox), founderPaid: Boolean(c.founderPaid),
    gateKind: num(c.gateKind), decimals: num(c.decimals), gateValue: BigInt(c.gateValue), gateNeed: BigInt(c.gateNeed), members: num(c.memberCount), verified: num(c.verifiedCount),
    remaining: num(c.remaining), xp: num(c.xp), level: num(c.level), xpWeek: num(c.xpWeek), activity: num(c.activity), tier: num(c.activityTier), createdAt: num(c.createdAt), wentLiveAt: num(c.wentLiveAt), running: num(c.runningVotes),
  };
}
export const memberNorm = (m) => ({ account: num(m.account), member: Boolean(m.member), verified: Boolean(m.verified), founder: Boolean(m.founder), joinedAt: num(m.joinedAt), checkedAt: num(m.checkedAt), conviction: num(m.convictionXp), level: num(m.convictionLevel) });
export const communityOf = async (cid) => norm(await view("RhCommunityViewFacet", "rhCommunity", [cid]));
/** Status chips: live / pending x of 10 / official / sandbox. */
export function statusChips(c) {
  return [
    c.sandbox ? h("span.chip.ice", { "data-tip": "The sandbox: no floor, live from the start, and no 10× (it never grants the boost)" }, "🧪 Sandbox") : null,
    c.official ? h("span.chip.gold", { "data-tip": "Official: run by the site itself (the owner), live from the start" }, "⭐ Official") : null,
    c.live ? h("span.chip.green", { "data-tip": `Live since ${new Date(c.wentLiveAt * 1000).toLocaleString("en-US")}: its verified members get the 10× on XP` }, "🟢 Live") : h("span.chip", { "data-tip": "Pending: it goes live at 10 verified holders" }, `⏳ ${c.verified} / 10 verified`),
  ];
}

const selKey = "halls.sel";
const getSel = () => Number(sessionStorage.getItem(selKey) || 0);
const setSel = (id) => {
  try {
    sessionStorage.setItem(selKey, String(id));
  } catch {}
};

export default {
  hostWho: 6,
  host: () => "Welcome to the Community Halls. Every token can have one hall. Ten verified holders take it live, and from then on every verified member gets the 10× on XP.",
  intro: [
    { who: 6, text: "Merlina here. A hall is a fan club for one token: hold its floor, join, and you hold a verified slot." },
    { who: 6, text: "At ten verified slots the hall goes live: its walls open, its proposals start, and every verified member's XP gets the 10×." },
  ],

  /** The badge: a slot in a hall that went live and can be posted in, or a pending hall one join from live. */
  async ready() {
    if (!RH.ready) return null;
    if (!myId()) await rhRefresh().catch(() => {});
    if (!myId()) return null;
    const ids = [...(await view("RhCommunityViewFacet", "rhCommunitiesOf", [myId()]).catch(() => []))];
    if (!ids.length) {
      const count = num(await view("RhCommunityViewFacet", "rhCommunityCount", []).catch(() => 0n));
      return count ? { count: 1, text: "Join a community hall: verified members of a live hall get the 10× on XP" } : null;
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/wall.css");
    useCss("css/play/halls.css");
    setContext(ctx);
    const picked = ctx.picked?.();
    if (picked && /^\d+$/.test(picked)) setSel(Number(picked));
    const strip = identityStrip(ctx);
    const offs = [];
    const detail = h("div.pl-halls-detail-slot");
    const select = (cid) => {
      setSel(cid);
      drawDetail();
      dir.redraw();
      detail.scrollIntoView?.({ block: "start", behavior: "instant" });
    };
    let detailOff = null;
    const dir = directory(ctx, strip, select, () => drawDetail());
    const drawDetail = () => {
      detailOff?.();
      const { el, off } = hallDetail(ctx, getSel(), select);
      detailOff = off;
      clear(detail, el);
    };
    root.append(grid(dir, detail, startStation(ctx, select), ownerDesk(ctx, select)));
    drawDetail();
    let who = myId();
    offs.push(onRh(() => {
      if (myId() === who) return; // signing in mid-move changes nothing on screen
      who = myId();
      dir.redraw();
      drawDetail();
    }));
    rhRefresh().catch(() => {});
    return () => (strip._off?.(), detailOff?.(), offs.forEach((f) => f()));
  },
};

// --- the Halls: every community, yours first, and this week's board ------------------------------
function directory(ctx, strip, select, autoSelected) {
  const body = live(async () => {
    const all = await communities();
    if (!all.length) return h("div.pl-wall-empty", h("b", "No halls yet."), h("p.dim", "Start the first one below: pick a token you hold and set its floor."));
    if (!getSel() || !all.some((c) => c.id === getSel())) {
      setSel((all.find((c) => c.me?.member) ?? all.find((c) => c.live) ?? all[0]).id);
      queueMicrotask(() => autoSelected?.());
    }
    const [wk, rows] = await view("RhCommunityViewFacet", "rhCommunityWeekly", [0]);
    const board = [...rows].slice(0, 5);
    const mine = all.filter((c) => c.me?.member);
    const card = (c) =>
      h(
        `button.pl-halls-card${c.id === getSel() ? ".is-sel" : ""}${c.live ? ".is-live" : ""}`,
        { type: "button", "aria-pressed": String(c.id === getSel()), "data-tip": `Opens ${hallName(c)}: join, walls, roster and board`, onclick: () => select(c.id) },
        h("span.pl-halls-card-top", h("b", hallName(c)), c.me?.verified ? h("span.chip.green", "✓ Verified") : c.me?.member ? h("span.chip", "Member") : null),
        h("span.row.pl-halls-chips", statusChips(c)),
        h("small.dim", `${c.members} members · level ${c.level} · ${TIER_ICON[c.tier] ?? ""} ${TIERS[c.tier] ?? ""}`),
        c.live ? null : meter({ label: "To go live", value: c.verified, max: 10, kind: "gold", text: `${c.verified} / 10`, tip: "Verified holders: ten take the hall live" }),
      );
    return h(
      "div.stack",
      mine.length ? h("div.stack", h("h4.pl-wall-sub", "Your halls"), h("div.pl-halls-grid", mine.map(card))) : null,
      h("h4.pl-wall-sub", "Every hall"),
      h("div.pl-halls-grid", all.map(card)),
      board.length
        ? h("div.stack", h("h4.pl-wall-sub", `This week's top halls (week ${num(wk)})`), h("ol.pl-halls-board", board.map((r, i) => h("li", h("b", `#${i + 1}`), " ", h("button.pl-halls-link", { type: "button", "data-tip": "Opens this hall", onclick: () => select(num(r.id)) }, hallName(all.find((c) => c.id === num(r.id)))), h("small.dim", ` · ${num(r.xp).toLocaleString("en-US")} XP this week · ${num(r.members)} members`)))))
        : h("small.mute", "This week's board (rhCommunityWeekly) fills as live halls earn XP."),
    );
  });
  const st = station({ icon: "🏘️", title: "The Halls", desc: "One hall per token. Hold its floor and join for a verified slot; ten verified take a hall live, and then every verified member gets the 10× on XP.", wide: true, children: [strip, body] });
  st.redraw = () => body.redraw();
  return st;
}

// --- start a community ---------------------------------------------------------------------------
function startStation(ctx, select) {
  const tok = h("select", { "aria-label": "Token", "data-tip": "The token the hall is for: one hall per token" }, tokenList().map((t) => h("option", { value: t.token }, `$${t.symbol}: ${t.name}`)));
  const kind = h("select", { "aria-label": "Floor kind", "data-tip": "How the floor is measured: an amount of the token, or a share of its supply. Fixed when the hall starts" }, h("option", { value: "1" }, "Hold at least an amount"), h("option", { value: "2" }, "Hold at least a % of the supply"));
  const val = h("input", { type: "number", min: 0, step: "any", value: "1000", "aria-label": "Floor", "data-tip": "The floor: whole tokens, or a percent of the supply (0.01% to 100%)" });
  const info = h("small.mute.pl-halls-info");
  const drawInfo = async () => {
    try {
      const t = tokenBy(tok.value);
      const [cid, held, listed] = await Promise.all([view("RhCommunityViewFacet", "rhCommunityOfToken", [tok.value]), holdingOf(tok.value), view("RhCommunityViewFacet", "rhTokenIsListed", [tok.value])]);
      clear(
        info,
        num(cid)
          ? `$${t?.symbol} has a hall already (#${num(cid)}): join it instead.`
          : !listed
            ? `⛔ $${t?.symbol} isn't a listed token, so its hall can't be started yet. A hall needs a token the owner or a moderator listed (rhTokenSetListed): that curation stands in for SendRH.com's $100 floor, liquidity and holder checks, which a chain can't read.`
            : `✅ $${t?.symbol} is listed. You hold about ${fmtAmount(held, 18, 2)} $${t?.symbol} across your linked wallets${t?.symbol === "SEND" ? " and the ledger" : ""}. The founder must hold the floor (or own the token's contract).`,
      );
    } catch {
      clear(info);
    }
  };
  [tok, kind].forEach((e) => e.addEventListener("change", drawInfo));
  drawInfo();
  const gate = () => {
    const k = Number(kind.value);
    const v = String(val.value || "0").trim();
    if (k === GATE.TOKENS) {
      const w = parseUnits(v, 18);
      if (w <= 0n) throw refuse("The floor must be more than zero.");
      return [k, w];
    }
    const pct = Math.round(Number(v) * 10_000);
    if (!(pct >= 100 && pct <= 1_000_000)) throw refuse("A share of the supply is 0.01% to 100%.");
    return [k, BigInt(pct)];
  };
  const start = verb("Start the hall", "rhCommunityStart(token, floor kind, floor): opens a listed token's hall with you as founder, joins you with a verified slot (if you hold the floor), and puts the hall's invite post on its wall. Three a day. Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID to start a hall: the Send ID Office makes one.");
    if (!(await view("RhCommunityViewFacet", "rhTokenIsListed", [tok.value]))) throw refuse(`${tokenLabel(tok.value)} isn't listed: a hall needs a token the owner or a moderator listed. Nothing was sent.`);
    const [k, v] = gate();
    const r = await rhMove("RhCommunityFacet", "rhCommunityStart", [tok.value, k, v]);
    const ev = r.logs?.find((l) => l.name === "RhCommunityStarted")?.args;
    if (ev) select(num(ev.community));
    showPoints(r, null);
    return r;
  }, { icon: "🏛️", kind: "primary", fn: "RhCommunityFacet.rhCommunityStart", xp: 25, sound: "success", done: "Your hall is open", fx: "confetti", win: true });
  return station({
    icon: "🏗️",
    title: "Start a hall",
    desc: "Pick a listed token and its floor. The floor is yours to set (only the owner can reset it, for a squatted hall), so choose it well: too low and anyone gets in, too high and nobody does. On SendRH.com the floor is $100; on chain it is an amount or a share of the supply (no USD on chain), and the token must be listed.",
    children: [h("label.field", "Token", tok), h("div.row", h("label.field", "Floor", kind), h("label.field", "Value", val)), info],
    actions: [start],
  });
}

// --- one hall ------------------------------------------------------------------------------------
function hallDetail(ctx, cid, select) {
  const offs = [];
  const el = h("div.pl-halls-detail");
  if (!cid) {
    el.append(station({ icon: "🏛️", title: "A hall", desc: "Pick a hall above (or start one) to see it here: join, its walls, its roster and its board.", wide: true }));
    return { el, off: () => {} };
  }
  let tab = "wall";
  const tabRow = h("div.pl-wall-tabs", { role: "tablist", "aria-label": "Hall sections" });
  const pane = h("div.pl-halls-pane");
  const head = live(async () => {
    const [c, mineR, holds] = await Promise.all([communityOf(cid), myId() ? view("RhCommunityViewFacet", "rhCommunityMember", [cid, myId()]) : null, myId() ? view("RhCommunityViewFacet", "rhCommunityHolds", [cid, myId()]) : null]);
    const m = mineR ? memberNorm(mineR) : null;
    const founder = c.founder ? (await people([c.founder])).get(c.founder) : null;
    const title = m?.level ? await view("RhCommunityViewFacet", "rhConvictionTitle", [m.level]).catch(() => "") : "";
    const [readable, okHold, held, needed] = holds ?? [true, false, 0n, 0n];
    return h(
      "div.stack",
      h("div.pl-halls-head", h("div.pl-halls-token", c.sandbox ? null : tickerChip(c.token), h("b.display", hallName(c))), h("div.row", statusChips(c))),
      h(
        "div.pl-halls-facts",
        h("span", { "data-tip": "The floor, fixed when the hall started" }, h("small.dim", "Floor"), h("b", gateText(c.gateKind, c.gateValue, c.token, c.decimals))),
        h("span", { "data-tip": "Community XP (live halls earn it from posts, reactions, replies, calls and ballots)" }, h("small.dim", "Level"), h("b", `${c.level} · ${c.xp.toLocaleString("en-US")} XP`)),
        h("span", { "data-tip": "Activity: posts, replies, reactions and joins, with a 12-hour half-life" }, h("small.dim", "Activity"), h("b", `${TIER_ICON[c.tier] ?? ""} ${TIERS[c.tier] ?? "?"}`)),
        h("span", { "data-tip": "Members, and how many hold a verified slot" }, h("small.dim", "Members"), h("b", `${c.members} · ${c.verified} verified`)),
        h("span", { "data-tip": "The founder who started it (the site's own halls have none)" }, h("small.dim", "Founder"), founder ? h("button.pl-halls-link", { type: "button", "data-tip": "Opens the founder's profile", onclick: () => openProfile(c.founder) }, nameOfPerson(founder)) : h("b", "The site")),
      ),
      c.live
        ? h("p.msg.win.pl-halls-msg", h("b", "🟢 Live. "), c.sandbox ? "The sandbox has no floor and grants no 10×, but its wall is open to every member." : "Every verified member here gets the 10× on XP, and its walls and proposals are open.")
        : h("div.stack", meter({ label: "Verified holders", value: c.verified, max: 10, kind: "gold", text: `${c.verified} / 10`, icon: "⏳", tip: "Ten verified slots take the hall live (the tenth join re-reads every other slot first)" }), h("small.dim", `${c.remaining} more verified holder${c.remaining === 1 ? "" : "s"} take${c.remaining === 1 ? "s" : ""} it live. Its walls open when it does.`)),
      myId()
        ? rewards([
            m?.member ? { icon: m.verified ? "✅" : "⏸️", text: m.verified ? `Verified since ${day(m.joinedAt)}` : "Member without a verified slot: join again while you hold the floor", kind: m.verified ? "green" : "" } : { icon: "👋", text: "You are not a member" },
            m?.founder ? { icon: "🏛️", text: "You founded it", kind: "gold" } : null,
            m?.member ? { icon: "🎖️", text: `Conviction ${m.conviction.toLocaleString("en-US")} · level ${m.level}${title ? ` · ${title}` : ""}`, kind: "gold" } : null,
            c.sandbox ? null : { icon: readable ? (okHold ? "💰" : "🪫") : "❔", text: readable ? okHold ? "You hold enough to join" : `You hold ${fmtAmount(BigInt(held), c.decimals || 18, 2)} of ${fmtAmount(BigInt(needed), c.decimals || 18, 2)} needed` : "Your holding could not be read right now", kind: okHold ? "green" : "red" },
          ])
        : null,
    );
  });
  const join = verb("Join", "rhCommunityJoin: joins with a verified slot (the chain reads your holding now), or re-verifies a lost one. Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID to join: the Send ID Office makes one.");
    const r = await rhMove("RhCommunityFacet", "rhCommunityJoin", [cid]);
    const live_ = r.logs?.some((l) => l.name === "RhCommunityLive");
    showPoints(r, join);
    if (live_) toast("🟢 That join took the hall live: every verified member gets the 10×!", { kind: "good", ms: 5200 });
    return r;
  }, { icon: "🚪", big: true, kind: "primary", fn: "RhCommunityFacet.rhCommunityJoin", step: "rh-community", xp: 20, sound: "success", done: "You're in", fx: "confetti", win: (r) => r?.logs?.some((l) => l.name === "RhCommunityLive") });
  const leave = confirmButton("Leave", "rhCommunityLeave: leaves the hall. Your membership and conviction go, and a verified slot takes its 10× and its running ballots with it. Tap twice", "Tap again to leave", async () => {
    const r = await rhMove("RhCommunityFacet", "rhCommunityLeave", [cid]).catch((e) => (toast(`⛔ Leave: ${refusal(e)}`, { kind: "bad" }), null));
    if (r) {
      toast("👋 You left the hall");
      refresh(); // the head, and the buttons: Leave becomes Join
    }
  });
  const recheck = verb("Re-check my slot", "rhRecheck(you, the hall): re-reads your holding. Asked first for free; sent only when it would change something (a lost slot)", async () => {
    if (!myId()) throw refuse("You need a Send ID first.");
    const m = memberNorm(await view("RhCommunityViewFacet", "rhCommunityMember", [cid, myId()]));
    if (!m.verified) throw refuse("You hold no verified slot in this hall, so there is nothing to re-check: join while you hold the floor.");
    const space = spaceOf(SPACE.COMMUNITY, cid);
    const standing = await view("RhCommunityFacet", "rhRecheck", [myId(), space]);
    if (standing) return "stands";
    await rhAct("RhCommunityFacet", "rhRecheck", [myId(), space]);
    return "lost";
  }, { icon: "🔍", kind: "ghost", fn: "RhCommunityFacet.rhRecheck", done: "Re-checked", float: (r) => (r === "stands" ? "slot stands ✓" : "slot ended"), floatKind: "info" });
  const rally = verb("Rally the cast", "Up to four of the cast who hold the floor join this hall from their own wallets (rhCommunityJoin; one without a Send ID joins SendRH first). The tenth verified join takes it live", async () => rallyCast(cid), { icon: "📯", kind: "ghost", xp: 5, done: "The cast rallied", float: (n) => `+${n} joined`, floatKind: "info" });
  const towns = NET.testnet || NET.visitor ? null : verb("Bring townsfolk (practice)", "Practice chain only: spare practice accounts get Send IDs, take the token from its faucet if they need it, and join until the hall has ten verified (each move is theirs)", async () => townsfolk(cid), { icon: "🧑‍🤝‍🧑", kind: "ghost", done: "Townsfolk joined", local: true });

  const drawTabs = () =>
    clear(
      tabRow,
      [["wall", "💬 Wall", "The hall's public wall (space kind 1): live halls only; verified holders post"], ["holders", "🔒 Holders only", "The holders-only wall (space kind 3): words only for verified holders who hold the floor now"], ["roster", "👥 Roster", "Members by conviction (rhCommunityMembers)"]].map(([id, label, tip]) =>
        h("button.chip.btnlike.pl-wall-tab", { type: "button", role: "tab", "aria-selected": String(tab === id), "aria-pressed": String(tab === id), "data-tip": tip, onclick: () => ((tab = id), drawTabs(), drawPane()) }, label),
      ),
    );
  let paneOff = null;
  const drawPane = async () => {
    paneOff?.();
    paneOff = null;
    if (tab === "roster") return clear(pane, roster(cid));
    const kind = tab === "holders" ? SPACE.HOLDERS : SPACE.COMMUNITY;
    const space = spaceOf(kind, cid);
    const [priv, c] = await Promise.all([view("RhCommunityViewFacet", "rhSpaceIsPrivate", [space]).catch(() => kind === SPACE.HOLDERS), communityOf(cid)]);
    if (kind === SPACE.HOLDERS && c.sandbox) return clear(pane, h("p.dim", "The sandbox has no holders-only wall: it has no floor to hold."));
    if (kind === SPACE.HOLDERS && myId()) {
      const canRead = await view("RhCommunityViewFacet", "rhSpaceCanRead", [space, myId()]).catch(() => false);
      if (!canRead) return clear(pane, h("div.msg.warn", h("h4", "🔒 Holders only"), "Only verified holders who hold the floor now can read or write here (rhSpaceCanRead). Join while you hold the floor to get in."));
    }
    const f = feed({
      ctx,
      space,
      canPost: () => (myId() ? view("RhCommunityViewFacet", "rhSpaceCanPost", [space, myId()]) : false),
      emptyText: priv ? "Nothing here yet: holders, say something only holders will see." : c.live ? "Write the first post: it earns the hall XP, and you conviction." : "No posts yet: the wall opens when the hall goes live.",
      lockedText: async () => (!c.live ? `This wall opens when the hall goes live: ${c.remaining} more verified holder${c.remaining === 1 ? "" : "s"}.` : !myId() ? "A Send ID and a verified slot let you write here." : c.sandbox ? "Join the sandbox to write here: it has no floor." : "Only verified holders who hold the floor now can write here: join (or join again to re-check)."),
      composerLabel: priv ? "Post to holders" : "Post in the hall",
    });
    paneOff = () => f._cleanup?.();
    clear(pane, priv ? h("small.mute", "🔒 Private: the record of each post is public on chain, but its words show only to verified holders (rhSpaceIsPrivate).") : null, f);
  };
  drawTabs();
  drawPane();
  const actions = h("div.station-actions");
  let was = null;
  const drawActions = async () => {
    const [m, c] = await Promise.all([myId() ? view("RhCommunityViewFacet", "rhCommunityMember", [cid, myId()]).then(memberNorm).catch(() => null) : null, communityOf(cid).catch(() => null)]);
    // it just went live, or your slot changed: its walls open (or close) for you
    const now_ = `${c?.live}:${Boolean(m?.verified)}`;
    if (was !== null && now_ !== was) drawPane();
    was = now_;
    clear(actions, !myId() ? getIdButton("to join") : m?.verified ? null : join, m?.member ? leave : null, m?.verified ? recheck : null, rally, towns);
  };
  drawActions();
  const refresh = () => (head.redraw(), drawActions());
  const st = station({ icon: "🏛️", title: "The hall", desc: "Join with a verified slot while you hold the floor. Your conviction grows as you take part, and a lost slot comes back when you join again holding enough.", wide: true, glow: true, children: [head, actions, tabRow, pane] });
  el.append(st);
  offs.push(() => paneOff?.());
  // the verbs redraw the head through act(); the buttons follow (join becomes leave)
  const tick = () => drawActions();
  G.refreshers.add(tick);
  offs.push(() => G.refreshers.delete(tick));
  return { el, off: () => offs.forEach((f) => f()), refresh };
}

function roster(cid) {
  return live(async () => {
    const [list, total] = await view("RhCommunityViewFacet", "rhCommunityMembers", [cid, 0, 200]);
    const rows = [...list].map(memberNorm).sort((a, b) => b.conviction - a.conviction || a.joinedAt - b.joinedAt);
    if (!rows.length) return h("p.dim", "No members yet: be the first to join.");
    const ps = await people(rows.map((r) => r.account));
    const titles = new Map();
    for (const lv of new Set(rows.map((r) => r.level))) titles.set(lv, await view("RhCommunityViewFacet", "rhConvictionTitle", [lv]).catch(() => ""));
    return h(
      "div.stack",
      h("small.mute", `${num(total)} members, by conviction (sorted here: the chain lists them in joining order)`),
      h(
        "ol.pl-halls-roster",
        rows.map((r, i) =>
          h(
            "li",
            h("b.pl-halls-rank", `#${i + 1}`),
            avatarOf(ps.get(r.account), "sm"),
            h("button.pl-plaza-who.pl-halls-who", { type: "button", "data-tip": "Opens their profile", onclick: () => openProfile(r.account) }, h("b", nameOfPerson(ps.get(r.account))), h("small.dim", handleOf(ps.get(r.account)))),
            h("span.row", r.founder ? h("span.chip.gold", "🏛️ Founder") : null, r.verified ? h("span.chip.green", { "data-tip": "Holds a verified slot" }, "✓") : h("span.chip", { "data-tip": "No verified slot (joined without the floor, or it was lost)" }, "—"), h("small.dim", { "data-tip": `Conviction level ${r.level}` }, `${r.conviction.toLocaleString("en-US")} conv · ${titles.get(r.level) || `lv ${r.level}`}`)),
          ),
        ),
      ),
    );
  });
}

/** The cast who hold the floor join the hall (each from their own wallet); at most four a tap. */
async function rallyCast(cid) {
  const c = await communityOf(cid);
  let joined = 0;
  const skipped = [];
  for (const i of castIndexes()) {
    if (joined >= 4) break;
    const id = await ensureCast(i);
    const m = memberNorm(await view("RhCommunityViewFacet", "rhCommunityMember", [cid, id]));
    if (m.verified) continue;
    const [readable, okHold] = c.sandbox ? [true, true] : await view("RhCommunityViewFacet", "rhCommunityHolds", [cid, id]);
    if (!readable || !okHold) {
      skipped.push(CAST[i].name());
      continue;
    }
    const r = await sendAs("RhCommunityFacet", "rhCommunityJoin", [cid], { from: C.accounts[i], label: `${CAST[i].emoji} ${CAST[i].name()} joins ${hallName(c)}` });
    joined++;
    if (r.logs?.some((l) => l.name === "RhCommunityLive")) toast(`🟢 ${CAST[i].name()}'s join took the hall live!`, { kind: "good", ms: 5200 });
  }
  if (!joined) throw refuse(skipped.length ? `The cast don't hold the floor (${skipped.join(", ")}): the chain would refuse them.` : "Every cast member here holds a verified slot already.");
  return joined;
}

/** Practice chain only: spare accounts (8, 10…) join SendRH, drip the token if they must, and join until ten are verified. */
async function townsfolk(cid) {
  if (NET.testnet || NET.visitor) throw refuse(`Townsfolk live on the practice chain of the game's own computer only: ${NET.testnet ? "on the testnet" : "on the shared practice world"}, real players take a hall live.`);
  const c = await communityOf(cid);
  if (c.live) throw refuse("This hall is live already.");
  const spare = C.accounts.map((a, i) => i).filter((i) => i === 8 || (i >= 10 && i <= 15));
  const names = ["", "", "", "", "", "", "", "", "Ada", "", "Bo", "Cy", "Di", "Ed", "Flo", "Gus"];
  const t = tokenBy(c.token);
  let need = c.remaining;
  let joined = 0;
  for (const i of spare) {
    if (need <= 0) break;
    const from = C.accounts[i];
    let id = num(await view("RhAccountsViewFacet", "rhAccountOf", [from]).catch(() => 0n));
    if (!id) {
      const r = await sendAs("RhAccountsFacet", "rhJoin", [`Townsfolk_${names[i] || i}_${(Date.now() % 900) + 100}`, 3, "0x"], { from, label: `🧑 Townsfolk ${names[i] || i} gets a Send ID` });
      id = num(r.logs.find((l) => l.name === "RhAccountCreated")?.args?.account);
    }
    if (!c.sandbox) {
      let [, okHold] = await view("RhCommunityViewFacet", "rhCommunityHolds", [cid, id]);
      if (!okHold && t?.faucet) {
        await send({ from, to: t.faucet, contract: "SendFaucet", fn: "drip", label: `🧑 Townsfolk ${names[i] || i} drips ${tokenLabel(c.token)}` }).catch(() => null);
        [, okHold] = await view("RhCommunityViewFacet", "rhCommunityHolds", [cid, id]);
      }
      if (!okHold) continue;
    }
    const m = memberNorm(await view("RhCommunityViewFacet", "rhCommunityMember", [cid, id]));
    if (m.verified) continue;
    const r = await sendAs("RhCommunityFacet", "rhCommunityJoin", [cid], { from, label: `🧑 Townsfolk ${names[i] || i} joins` });
    joined++;
    need--;
    if (r.logs?.some((l) => l.name === "RhCommunityLive")) toast("🟢 The hall went live!", { kind: "good", ms: 5200 });
  }
  if (!joined) throw refuse("No townsfolk could hold the floor (the faucet drips 1,000,000 a day): pick a lower-floor hall.");
  return joined;
}

// --- the owner's desk: official halls, the sandbox, the hooks only the diamond may call --------------
function ownerDesk(ctx, select) {
  const tok = h("select", { "aria-label": "Token", "data-tip": "The token of the official hall" }, tokenList().map((t) => h("option", { value: t.token }, `$${t.symbol}`)));
  const floor = h("input", { type: "number", min: 0, step: "any", value: "489000", "aria-label": "Floor", "data-tip": "The official hall's floor in whole tokens ($SEND's official floor is 489,000: the site's $100 at the inventory's conversion)" });
  const cidIn = h("input", { type: "number", min: 1, step: 1, value: String(getSel() || 1), "aria-label": "Hall id", "data-tip": "The hall to mark (or unmark) official, or to give a new floor" });
  const state = live(async () => {
    const isOwner = String(me()).toLowerCase() === String(G.owner ?? "").toLowerCase();
    const listed = await view("RhCommunityViewFacet", "rhTokenIsListed", [tok.value]);
    return h("div.stack", h("p.dim", isOwner ? "👑 You own the diamond: these levers are yours." : "Only the diamond's owner may pull these (a moderator may list tokens too): the chain will refuse you, and that's the lesson."), h("small.dim", { "data-tip": "rhTokenIsListed: halls, calls and Sent Its take listed tokens only" }, `${tokenLabel(tok.value)} is ${listed ? "✅ listed" : "⛔ not listed"}.`));
  });
  tok.addEventListener("change", () => state.redraw?.());
  const space = () => spaceOf(SPACE.COMMUNITY, Number(cidIn.value || 1));
  const desk = ownersDesk("👑 Owner's desk", "The site runs some halls itself: official ones (live from the start, with a floor) and the sandbox (no floor, never the 10×). The owner can also mark any hall official, which takes it live, give a squatted hall a new floor, and (with the moderators) list the tokens halls, calls and Sent Its may use.", h("div.stack", state, h("div.row", h("label.field", "Token", tok), h("label.field", "Floor (whole tokens)", floor), h("label.field", "Hall id", cidIn))), [
    verb("Open an official hall", "rhCommunityOwnerOpen(token, amount floor, value, sandbox = false): an official hall, live at once; its token is listed with it (owner only)", async () => {
      const r = await sendAs("RhCommunityAdminFacet", "rhCommunityOwnerOpen", [tok.value, GATE.TOKENS, parseUnits(String(floor.value || "0"), 18), false]);
      const ev = r.logs?.find((l) => l.name === "RhCommunityStarted")?.args;
      if (ev) select(num(ev.community));
      return r;
    }, { icon: "⭐", kind: "gold", fn: "RhCommunityAdminFacet.rhCommunityOwnerOpen", done: "Official hall opened" }),
    verb("Open another sandbox", "rhCommunityOwnerOpen(a fresh tag, no floor, 0, sandbox = true): an open sandbox hall, live at once, never the 10× (owner only). The site's own sandbox opened with the module", async () => {
      const r = await sendAs("RhCommunityAdminFacet", "rhCommunityOwnerOpen", [freshSandboxTag(), GATE.NONE, 0n, true]);
      const ev = r.logs?.find((l) => l.name === "RhCommunityStarted")?.args;
      if (ev) select(num(ev.community));
      return r;
    }, { icon: "🧪", kind: "ghost", fn: "RhCommunityAdminFacet.rhCommunityOwnerOpen", done: "Sandbox opened" }),
    verb("Mark official", "rhCommunitySetOfficial(hall, true): marks it official and takes it live (owner only)", () => sendAs("RhCommunityAdminFacet", "rhCommunitySetOfficial", [Number(cidIn.value || 1), true]), { icon: "⭐", kind: "ghost", fn: "RhCommunityAdminFacet.rhCommunitySetOfficial", done: "Marked official" }),
    verb("Unmark official", "rhCommunitySetOfficial(hall, false): takes the official flag off (it stays live) (owner only)", () => sendAs("RhCommunityAdminFacet", "rhCommunitySetOfficial", [Number(cidIn.value || 1), false]), { icon: "✖️", kind: "ghost", fn: "RhCommunityAdminFacet.rhCommunitySetOfficial", done: "Official flag off" }),
    verb("Reset the hall's floor", "rhCommunityOwnerReset(hall, amount floor, value): the owner's override for a squatted or misconfigured hall: a new floor (whole tokens here), nothing else. Each member's slot is judged against it at its next re-check, so dust holders lose theirs and the 10× with it (owner only; the sandbox has no floor)", async () => {
      const r = await sendAs("RhCommunityAdminFacet", "rhCommunityOwnerReset", [Number(cidIn.value || 1), GATE.TOKENS, parseUnits(String(floor.value || "0"), 18)]);
      return r;
    }, { icon: "🧯", kind: "ghost", fn: "RhCommunityAdminFacet.rhCommunityOwnerReset", done: "New floor set" }),
    verb("List the token", "rhTokenSetListed(token, true): halls, Send Calls and Sent Its take listed tokens only, the curation that stands in for SendRH.com's USD floors and $100 bought check (the owner or a moderator; a quote asset like WETH is refused)", async () => {
      const r = await sendAs("RhCommunityAdminFacet", "rhTokenSetListed", [tok.value, true]);
      state.redraw?.();
      return r;
    }, { icon: "✅", kind: "ghost", fn: ["RhCommunityAdminFacet.rhTokenSetListed", "RhCommunityViewFacet.rhTokenIsListed"], done: "Listed" }),
    verb("Take it off the list", "rhTokenSetListed(token, false): stops new halls, calls and Sent Its on it; what exists stays (the owner or a moderator)", async () => {
      const r = await sendAs("RhCommunityAdminFacet", "rhTokenSetListed", [tok.value, false]);
      state.redraw?.();
      return r;
    }, { icon: "⛔", kind: "ghost", fn: "RhCommunityAdminFacet.rhTokenSetListed", done: "Off the list" }),
  ]);
  const hooks = ownersDesk("🔩 The diamond's own hooks", "The Wall and the Calls Exchange credit a hall through these: only the diamond itself may call them, so anyone else (the owner too) is refused.", null, [
    verb("Credit a wall post", "rhSpaceOnWall(space, action, post, item, actor, author): the Wall's hook into a hall (self-call only, never relayable)", () => sendAs("RhCommunityHooksFacet", "rhSpaceOnWall", [space(), 1, 1, 0, Math.max(1, myId()), Math.max(1, myId())]), { icon: "🔩", kind: "ghost", fn: "RhCommunityHooksFacet.rhSpaceOnWall", expectRevert: true, revertText: "Only the diamond may call this" }),
    verb("Credit a space", "rhSpaceCredit(space, action, actor, author, ref): a hall's own credit hook (self-call only, never relayable)", () => sendAs("RhCommunityHooksFacet", "rhSpaceCredit", [space(), 1, Math.max(1, myId()), Math.max(1, myId()), ZERO32]), { icon: "🔩", kind: "ghost", fn: "RhCommunityHooksFacet.rhSpaceCredit", expectRevert: true, revertText: "Only the diamond may call this" }),
    verb("Credit a Send Call", "rhCommunityOnCall(token, caller, call): the Calls Exchange's hook (self-call only, never relayable)", () => sendAs("RhCommunityHooksFacet", "rhCommunityOnCall", [tok.value, Math.max(1, myId()), 1]), { icon: "🔩", kind: "ghost", fn: "RhCommunityHooksFacet.rhCommunityOnCall", expectRevert: true, revertText: "Only the diamond may call this" }),
  ]);
  return station({ icon: "👑", title: "The site's halls", desc: "Official halls and the sandbox, and the hooks the other buildings use.", children: [desk, hooks] });
}

