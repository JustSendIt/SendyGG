// Squad HQ (Send Town, module rhCommunity): SendRH.com's Send Squads.
//   The directory    every squad (name, gate, members, level), yours first, and
//                    the weekly board: this week's top 20, last week's top 3
//   Start a squad    rhSquadCreate: a name (one per owner), a bio stored as words
//                    with its hash on chain (rhWrite("squadbio")), and a gate that
//                    is fixed for good: none, an amount of $SEND or a token, or a
//                    share of its supply
//   A squad          join (rhSquadJoin), leave (rhSquadLeave), and the re-check
//                    that pauses a member below the gate (rhRecheck); squad
//                    points and level (they come from squad calls at the Calls
//                    Exchange), the roster, and the private squad wall (space
//                    kind 2: the words show only to members, through the server)
//   The owner        the squad's settings (rhSquadSetProfile: never the gate)
//   Owner's desk     the site's house squads (rhSquadOwnerOpen), the official
//                    flag, and the diamond-only squad credit hook
import { C, fmtAmount, parseUnits } from "../../chain.js";
import { CAST, G, sendAs, view } from "../../game.js";
import { refuse } from "../../screens/kit.js";
import { clear, h, toast } from "../../ui.js";
import { grid, meter, rewards, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhRefresh, rhWrite } from "../../sendrh/rh.js";
import { avatarOf, castIndexes, confirmButton, ensureCast, ensureSession, feed, getIdButton, handleOf, identityStrip, live, myId, nameOfPerson, openProfile, ownersDesk, people, refusal, rhMove, setContext, SPACE, spaceOf, tokenList, views, wordsOf, ZERO32 } from "./wall.js";
import { GATE, gateText, holdingOf } from "./halls.js";
import { num } from "../../helpers.js";

const ROLE = { MEMBER: 1, OWNER: 2 };
const NAME_RE = /^[\w .\-'$&!?]{3,40}$/;
const tidy = (s) => String(s ?? "").trim().replace(/\s+/g, " ");
const day = (t) => (num(t) ? new Date(num(t) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");

function norm(q) {
  if (!q || q instanceof Error) return {};
  return {
    id: num(q.id), owner: num(q.owner), name: String(q.name), bio: String(q.bio).toLowerCase(), official: Boolean(q.official), gateToken: String(q.gateToken), gateKind: num(q.gateKind), decimals: num(q.decimals),
    gateValue: BigInt(q.gateValue), gateNeed: BigInt(q.gateNeed), members: num(q.memberCount), roster: num(q.rosterCount), xp: num(q.xp), level: num(q.level), xpWeek: num(q.xpWeek), xpLast: num(q.xpLast), createdAt: num(q.createdAt),
  };
}
const memberNorm = (m) => (m && !(m instanceof Error) ? { account: num(m.account), member: Boolean(m.member), verified: Boolean(m.verified), role: num(m.role), joinedAt: num(m.joinedAt), checkedAt: num(m.checkedAt) } : null);
const squadOf = async (sid) => norm(await view("RhSquadViewFacet", "rhSquad", [sid]));
const squadGate = (q) => (q.gateKind === GATE.NONE ? "Open to all" : gateText(q.gateKind, q.gateValue, q.gateToken, q.decimals));

const selKey = "squads.sel";
const getSel = () => Number(sessionStorage.getItem(selKey) || 0);
const setSel = (id) => {
  try {
    sessionStorage.setItem(selKey, String(id));
  } catch {}
};

export default {
  hostWho: 1,
  host: () => "Squad HQ! A Send Squad is a crew with a gate you set once and can never change. Squad calls at the Calls Exchange score points for the squad, and the squad wall is members only.",
  intro: [
    { who: 1, text: "Sendy here. Start a squad with a gate (an amount of $SEND or a token, or a share of its supply), or join one whose gate you pass." },
    { who: 1, text: "Fall below the gate and your place pauses: join again once you hold enough and you're back." },
  ],

  /** The badge: a paused membership the player could re-verify now. */
  async ready() {
    if (!RH.ready) return null;
    if (!myId()) await rhRefresh().catch(() => {});
    if (!myId()) return null;
    const ids = [...(await view("RhSquadViewFacet", "rhSquadMemberOf", [myId()]).catch(() => []))];
    for (const sid of ids) {
      const m = memberNorm(await view("RhSquadViewFacet", "rhSquadMember", [sid, myId()]).catch(() => null));
      if (m && m.member && !m.verified) {
        const [readable, ok] = await view("RhSquadViewFacet", "rhSquadHolds", [sid, myId()]).catch(() => [false, false]);
        if (readable && ok) return { count: 1, text: "A paused squad place can come back: join again at Squad HQ" };
      }
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/wall.css");
    useCss("css/play/halls.css");
    useCss("css/play/squads.css");
    setContext(ctx);
    const picked = ctx.picked?.();
    if (picked && /^\d+$/.test(picked)) setSel(Number(picked));
    const strip = identityStrip(ctx);
    const slot = h("div.pl-halls-detail-slot");
    let off = null;
    const drawDetail = () => {
      off?.();
      const d = squadDetail(ctx, getSel());
      off = d.off;
      clear(slot, d.el);
    };
    const select = (sid) => {
      setSel(sid);
      drawDetail();
      dir.redraw();
      slot.scrollIntoView?.({ block: "start", behavior: "instant" });
    };
    const dir = directory(strip, select, () => drawDetail());
    root.append(grid(dir, slot, createStation(select), ownerDesk(select)));
    drawDetail();
    let who = myId();
    const offR = onRh(() => {
      if (myId() === who) return; // signing in mid-move changes nothing on screen
      who = myId();
      dir.redraw();
      drawDetail();
    });
    rhRefresh().catch(() => {});
    return () => (strip._off?.(), off?.(), offR());
  },
};

// --- the directory and the weekly board ---------------------------------------------------------
function directory(strip, select, autoSelected) {
  const body = live(async () => {
    const count = num(await view("RhSquadViewFacet", "rhSquadCount", []));
    const ids = [];
    for (let id = count; id >= 1 && ids.length < 60; id--) ids.push(id);
    const mineIds = myId() ? [...(await view("RhSquadViewFacet", "rhSquadMemberOf", [myId()]))].map(num) : [];
    const all = (await views(ids.map((id) => ["RhSquadViewFacet", "rhSquad", [id]]))).map(norm).filter((q) => q.id);
    if (!all.length) return h("div.pl-wall-empty", h("b", "No squads yet."), h("p.dim", "Start the first one below: a name, a bio and a gate."));
    if (!getSel() || !all.some((q) => q.id === getSel())) {
      setSel((all.find((q) => mineIds.includes(q.id)) ?? all[0]).id);
      queueMicrotask(() => autoSelected?.());
    }
    const owners = await people(all.map((q) => q.owner).filter(Boolean));
    const [wk, board, last] = await view("RhSquadViewFacet", "rhSquadWeekly", []);
    const byId = new Map(all.map((q) => [q.id, q]));
    const card = (q) =>
      h(
        `button.pl-halls-card${q.id === getSel() ? ".is-sel" : ""}`,
        { type: "button", "aria-pressed": String(q.id === getSel()), "data-tip": `Opens ${q.name}: join, its wall and roster`, onclick: () => select(q.id) },
        h("span.pl-halls-card-top", h("b", `🚩 ${q.name}`), mineIds.includes(q.id) ? h("span.chip.green", "Yours") : null),
        h("span.row.pl-halls-chips", q.official ? h("span.chip.gold", "⭐ Official") : null, h("span.chip", { "data-tip": "The gate, fixed forever" }, `🔐 ${squadGate(q)}`)),
        h("small.dim", `${q.members} members · level ${q.level} · ${q.xpWeek.toLocaleString("en-US")} points this week`),
        h("small.mute", q.owner ? `Started by ${nameOfPerson(owners.get(q.owner))}` : "A house squad"),
      );
    const row = (r, i) => h("li", h("b", `#${i + 1}`), " ", h("button.pl-halls-link", { type: "button", "data-tip": "Opens this squad", onclick: () => select(num(r.id)) }, byId.get(num(r.id))?.name ?? `Squad #${num(r.id)}`), h("small.dim", ` · ${num(r.xp).toLocaleString("en-US")} points · ${num(r.members)} members`));
    return h(
      "div.stack",
      mineIds.length ? h("div.stack", h("h4.pl-wall-sub", "Your squads"), h("div.pl-halls-grid", all.filter((q) => mineIds.includes(q.id)).map(card))) : null,
      h("h4.pl-wall-sub", "Every squad"),
      h("div.pl-halls-grid", all.map(card)),
      h("h4.pl-wall-sub", `This week's board (week ${num(wk)})`),
      [...board].length ? h("ol.pl-halls-board", [...board].map(row)) : h("small.mute", "No squad has scored this week yet: squad calls at the Calls Exchange score squad points."),
      [...last].length ? h("div.stack", h("small.dim", "Last week's top 3"), h("ol.pl-halls-board", [...last].map(row))) : null,
    );
  });
  const st = station({ icon: "🚩", title: "Squad HQ", desc: "Every Send Squad: its gate (fixed forever), members and level. Squad calls at the Calls Exchange score points for the squad, never XP toward your level.", wide: true, children: [strip, body] });
  st.redraw = () => body.redraw();
  return st;
}

// --- start a squad ---------------------------------------------------------------------------------
function createStation(select) {
  const name = h("input", { type: "text", maxlength: 40, placeholder: "Diamond Dogs", "aria-label": "Squad name", "data-tip": "3 to 40 characters: letters, numbers, spaces and . - ' $ & ! ? _ (one name per owner). The name is on chain in clear text" });
  const bio = h("textarea.pl-wall-input", { rows: 2, maxlength: 400, placeholder: "What the squad is about", "aria-label": "Squad bio", "data-tip": "Up to 280 characters: stored as words, its hash on chain (rhWrite(\"squadbio\"))" });
  const kind = h("select", { "aria-label": "Gate", "data-tip": "Who may join: fixed forever once the squad starts" }, h("option", { value: "send" }, "Hold an amount of $SEND"), h("option", { value: "tokens" }, "Hold an amount of a token"), h("option", { value: "pct" }, "Hold a % of a token's supply"), h("option", { value: "none" }, "No gate: open to all"));
  const tok = h("select", { "aria-label": "Gate token", "data-tip": "The token the gate reads" }, tokenList().filter((t) => t.symbol !== "SEND").map((t) => h("option", { value: t.token }, `$${t.symbol}`)));
  const val = h("input", { type: "number", min: 0, step: "any", value: "100000", "aria-label": "Gate value", "data-tip": "Whole tokens, or a percent of the supply (0.01% to 100%)" });
  const info = h("small.mute.pl-halls-info");
  const tokRow = h("label.field", "Token", tok);
  const sendAddr = () => C.manifest?.sendToken ?? tokenList().find((t) => t.symbol === "SEND")?.token;
  const drawInfo = async () => {
    tokRow.hidden = kind.value === "send" || kind.value === "none";
    val.disabled = kind.value === "none";
    if (kind.value === "none") return clear(info, "An open squad: anyone with a Send ID may join.");
    const t = kind.value === "send" ? sendAddr() : tok.value;
    const held = await holdingOf(t).catch(() => 0n);
    clear(info, `You hold about ${fmtAmount(held, 18, 2)} of it across your linked wallets${kind.value === "send" ? " and the ledger" : ""}. You must pass your own gate.`);
  };
  [kind, tok].forEach((e) => e.addEventListener("change", drawInfo));
  drawInfo();
  const gate = () => {
    if (kind.value === "none") return ["0x0000000000000000000000000000000000000000", GATE.NONE, 0n];
    const token = kind.value === "send" ? sendAddr() : tok.value;
    const v = String(val.value || "0").trim();
    if (kind.value === "pct") {
      const pct = Math.round(Number(v) * 10_000);
      if (!(pct >= 100 && pct <= 1_000_000)) throw refuse("A share of the supply is 0.01% to 100%.");
      return [token, GATE.PCT, BigInt(pct)];
    }
    const w = parseUnits(v, 18);
    if (w <= 0n) throw refuse("The gate must be more than zero.");
    return [token, GATE.TOKENS, w];
  };
  const create = verb("Start the squad", "rhWrite(\"squadbio\") stores the bio, then rhSquadCreate(name, bio hash, no pictures, gate): your squad, with you as its owner. Ten in all, three a day; the gate never changes. Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID to start a squad: the Send ID Office makes one.");
    const n = tidy(name.value);
    if (!NAME_RE.test(n)) throw refuse("A squad name is 3 to 40 characters: letters, numbers, spaces and . - ' $ & ! ? _");
    const taken = num(await view("RhSquadViewFacet", "rhSquadOfName", [myId(), n]));
    if (taken) throw refuse(`You already have a squad called "${n}" (#${taken}).`);
    const [token, k, v] = gate();
    let bioHash = ZERO32;
    const b = tidy(bio.value);
    if (b) {
      if (b.length > 280) throw refuse(`A bio is at most 280 characters (this one is ${b.length}).`);
      if (!(await ensureSession())) throw refuse("Sign in to SendRH first (one signature): the bio's words are stored under your Send ID.");
      bioHash = (await rhWrite("squadbio", { text: b })).hash;
    }
    const r = await rhMove("RhSquadFacet", "rhSquadCreate", [n, bioHash, ZERO32, ZERO32, token, k, v]);
    const ev = r.logs?.find((l) => l.name === "RhSquadCreated")?.args;
    if (ev) select(num(ev.squad));
    name.value = "";
    bio.value = "";
    return r;
  }, { icon: "🚩", kind: "primary", fn: "RhSquadFacet.rhSquadCreate", xp: 25, sound: "success", done: "Your squad is up", fx: "confetti", win: true });
  return station({ icon: "🏗️", title: "Start a squad", desc: "A name, a bio and a gate. The gate is read on chain over every wallet linked to a member's Send ID, and it can never change after today.", children: [h("label.field", "Name", name), h("label.field", "What it's about", bio), h("div.row", h("label.field", "Who can join", kind), tokRow, h("label.field", "How many they need", val)), info], actions: [create] });
}

// --- one squad -----------------------------------------------------------------------------------------
function squadDetail(ctx, sid) {
  const offs = [];
  const el = h("div.pl-halls-detail");
  if (!sid) {
    el.append(station({ icon: "🚩", title: "A squad", desc: "Pick a squad above (or start one) to see it here.", wide: true }));
    return { el, off: () => {} };
  }
  let tab = "wall";
  const tabRow = h("div.pl-wall-tabs", { role: "tablist", "aria-label": "Squad sections" });
  const pane = h("div.pl-halls-pane");
  const head = live(async () => {
    const q = await squadOf(sid);
    const [m, holds, canCall, words, owner] = await Promise.all([
      myId() ? view("RhSquadViewFacet", "rhSquadMember", [sid, myId()]).then(memberNorm) : null,
      myId() && q.gateKind !== GATE.NONE ? view("RhSquadViewFacet", "rhSquadHolds", [sid, myId()]) : null,
      myId() ? view("RhSquadViewFacet", "rhSquadCanCall", [sid, myId()]) : false,
      q.bio !== ZERO32 ? wordsOf([q.bio]) : new Map(),
      q.owner ? people([q.owner]) : new Map(),
    ]);
    const bio = words.get(q.bio)?.text;
    const [readable, okHold, held, needed] = holds ?? [true, true, 0n, 0n];
    return h(
      "div.stack",
      h("div.pl-halls-head", h("b.display.pl-squads-name", `🚩 ${q.name}`), h("div.row", q.official ? h("span.chip.gold", "⭐ Official") : null, h("span.chip", { "data-tip": "The gate: fixed forever at creation, read on chain" }, `🔐 ${squadGate(q)}`))),
      bio ? h("p.pl-squads-bio", bio) : q.bio !== ZERO32 ? h("p.dim", "… (no words on file for its bio)") : null,
      h(
        "div.pl-halls-facts",
        h("span", { "data-tip": "Squad points (from squad calls at the Calls Exchange): never XP toward your level" }, h("small.dim", "Level"), h("b", `${q.level} · ${q.xp.toLocaleString("en-US")} points`)),
        h("span", { "data-tip": "Points this ISO week, and last week's" }, h("small.dim", "This week"), h("b", `${q.xpWeek.toLocaleString("en-US")} (last ${q.xpLast.toLocaleString("en-US")})`)),
        h("span", { "data-tip": "Verified members, and everyone on the roster (paused ones too)" }, h("small.dim", "Members"), h("b", `${q.members} · ${q.roster} on the roster`)),
        h("span", { "data-tip": "Who started it" }, h("small.dim", "Owner"), q.owner ? h("button.pl-halls-link", { type: "button", "data-tip": "Opens the owner's profile", onclick: () => openProfile(q.owner) }, nameOfPerson(owner.get(q.owner))) : h("b", "The house")),
      ),
      myId()
        ? rewards([
            m?.member ? { icon: m.verified ? "✅" : "⏸️", text: m.verified ? `${m.role === ROLE.OWNER ? "Owner" : "Member"} since ${day(m.joinedAt)}` : "Paused: you fell below the gate. Join again holding enough", kind: m.verified ? "green" : "red" } : { icon: "👋", text: "You are not in this squad" },
            q.gateKind === GATE.NONE ? null : { icon: readable ? (okHold ? "💰" : "🪫") : "❔", text: readable ? okHold ? "You hold enough to join" : `You hold ${fmtAmount(BigInt(held), q.decimals || 18, 2)} of ${fmtAmount(BigInt(needed), q.decimals || 18, 2)} needed` : "Your holding could not be read right now", kind: okHold ? "green" : "red" },
            canCall ? { icon: "📞", text: "You can make squad calls (rhSquadCanCall)", kind: "gold" } : null,
          ])
        : null,
      meter({ label: "This week against last week", value: q.xpWeek, max: Math.max(q.xpWeek, q.xpLast, 1), kind: "xp", text: `${q.xpWeek.toLocaleString("en-US")} / ${q.xpLast.toLocaleString("en-US")}`, icon: "⭐", tip: "Squad points this ISO week, against last week's total (rhSquad.xpWeek, xpLast)" }),
    );
  });
  const join = verb("Join the squad", "rhSquadJoin: joins (the chain reads your holding against the gate now), or re-verifies a paused place. Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID to join: the Send ID Office makes one.");
    return rhMove("RhSquadFacet", "rhSquadJoin", [sid]);
  }, { icon: "🚩", big: true, kind: "primary", fn: "RhSquadFacet.rhSquadJoin", xp: 15, sound: "success", done: "You're in the squad", fx: "confetti" });
  const leave = confirmButton("Leave", "rhSquadLeave: leaves the squad (its owner cannot). Tap twice", "Tap again to leave", async () => {
    const r = await rhMove("RhSquadFacet", "rhSquadLeave", [sid]).catch((e) => (toast(`⛔ Leave: ${refusal(e)}`, { kind: "bad" }), null));
    if (r) {
      toast("👋 You left the squad");
      refresh();
    }
  });
  const recheck = verb("Re-check my place", "rhRecheck(you, the squad): re-reads your holding against the gate. Asked first for free; sent only when it would pause you (the place stays, re-join to re-verify)", async () => {
    if (!myId()) throw refuse("You need a Send ID first.");
    const mm = memberNorm(await view("RhSquadViewFacet", "rhSquadMember", [sid, myId()]));
    if (!mm?.verified) throw refuse(mm?.member ? "Your place is paused already: join again once you pass the gate." : "You're not in this squad, so there is nothing to re-check.");
    const space = spaceOf(SPACE.SQUAD, sid);
    const standing = await view("RhCommunityFacet", "rhRecheck", [myId(), space]);
    if (standing) return "stands";
    await rhAct("RhCommunityFacet", "rhRecheck", [myId(), space]);
    return "paused";
  }, { icon: "🔍", kind: "ghost", fn: "RhCommunityFacet.rhRecheck", done: "Re-checked", float: (r) => (r === "stands" ? "place stands ✓" : "place paused"), floatKind: "info" });
  const rally = verb("Invite the cast", "Up to three of the cast who pass the gate join from their own wallets (rhSquadJoin; one without a Send ID joins SendRH first)", async () => {
    const q = await squadOf(sid);
    let joined = 0;
    const skipped = [];
    for (const i of castIndexes()) {
      if (joined >= 3) break;
      const id = await ensureCast(i);
      const mm = memberNorm(await view("RhSquadViewFacet", "rhSquadMember", [sid, id]));
      if (mm?.verified) continue;
      if (q.gateKind !== GATE.NONE) {
        const [readable, ok] = await view("RhSquadViewFacet", "rhSquadHolds", [sid, id]);
        if (!readable || !ok) {
          skipped.push(CAST[i].name());
          continue;
        }
      }
      await sendAs("RhSquadFacet", "rhSquadJoin", [sid], { from: C.accounts[i], label: `${CAST[i].emoji} ${CAST[i].name()} joins ${q.name}` });
      joined++;
    }
    if (!joined) throw refuse(skipped.length ? `The cast don't pass this gate (${skipped.join(", ")}).` : "Every cast member here is in the squad already.");
    return joined;
  }, { icon: "📯", kind: "ghost", xp: 5, done: "The cast joined", float: (n) => `+${n} members`, floatKind: "info" });
  const callsLink = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Squad points come from squad calls: walks to the Calls Exchange", onclick: () => ctx.go("calls") }, "Make a squad call →");

  const actions = h("div.station-actions");
  const settingsBox = h("div.pl-squads-settings");
  let was = null;
  const drawActions = async () => {
    const [m, q] = await Promise.all([myId() ? view("RhSquadViewFacet", "rhSquadMember", [sid, myId()]).then(memberNorm).catch(() => null) : null, squadOf(sid).catch(() => ({}))]);
    // your place changed (joined, left, paused): the members-only wall opens or closes for you
    const now_ = String(Boolean(m?.verified));
    if (was !== null && now_ !== was) drawPane();
    was = now_;
    clear(
      actions,
      !myId() ? getIdButton("to join") : m?.verified ? null : join,
      m?.member && m.role !== ROLE.OWNER ? leave : null,
      m?.verified ? recheck : null,
      rally,
      m?.verified ? callsLink : null,
    );
    clear(settingsBox, myId() && q.owner === myId() ? settings(q, refresh) : null);
  };
  const drawTabs = () =>
    clear(
      tabRow,
      [["wall", "🔒 Squad wall", "The squad's private wall (space kind 2): the words show only to verified members who pass the gate now"], ["roster", "👥 Roster", "Everyone in the squad, paused places too (rhSquadMembers)"]].map(([id, label, tip]) =>
        h("button.chip.btnlike.pl-wall-tab", { type: "button", role: "tab", "aria-selected": String(tab === id), "aria-pressed": String(tab === id), "data-tip": tip, onclick: () => ((tab = id), drawTabs(), drawPane()) }, label),
      ),
    );
  let paneOff = null;
  const drawPane = async () => {
    paneOff?.();
    paneOff = null;
    if (tab === "roster") return clear(pane, roster(sid));
    const space = spaceOf(SPACE.SQUAD, sid);
    const canRead = myId() ? await view("RhCommunityViewFacet", "rhSpaceCanRead", [space, myId()]).catch(() => false) : false;
    if (!canRead) return clear(pane, h("div.msg.warn", h("h4", "🔒 Members only"), "The squad wall's words show only to verified members who pass the gate now (rhSpaceCanRead). Join to read and write here."));
    const f = feed({ ctx, space, canPost: () => view("RhCommunityViewFacet", "rhSpaceCanPost", [space, myId()]), emptyText: "Nothing on the squad wall yet: only members will see what you write.", composerLabel: "Post to the squad" });
    paneOff = () => f._cleanup?.();
    clear(pane, h("small.mute", "🔒 Private: each post's record is public on chain, its words only for members."), f);
  };
  const refresh = () => (head.redraw(), drawActions(), drawPane());
  drawTabs();
  drawPane();
  drawActions();
  const tick = () => drawActions();
  G.refreshers.add(tick);
  offs.push(() => G.refreshers.delete(tick), () => paneOff?.());
  el.append(station({ icon: "🚩", title: "The squad", desc: "Pass the gate and join. Squad calls score points for the squad, and its wall is for members only.", wide: true, glow: true, children: [head, actions, settingsBox, tabRow, pane] }));
  return { el, off: () => offs.forEach((f) => f()) };
}

/** The owner's settings: the name, the bio and the pictures (never the gate), 20 an hour. */
function settings(q, refresh) {
  const name = h("input", { type: "text", maxlength: 40, value: q.name, "aria-label": "New name", "data-tip": "3 to 40 characters (one name per owner)" });
  const bio = h("textarea.pl-wall-input", { rows: 2, maxlength: 400, placeholder: "A new bio (empty keeps the old one)", "aria-label": "New bio", "data-tip": "Up to 280 characters, stored as words with the hash on chain" });
  const save = verb("Save settings", "rhSquadSetProfile(squad, name, bio hash, pictures): the owner's settings (never the gate). 20 an hour. Relayed when signed in", async () => {
    const n = tidy(name.value);
    if (!NAME_RE.test(n)) throw refuse("A squad name is 3 to 40 characters: letters, numbers, spaces and . - ' $ & ! ? _");
    let bioHash = q.bio;
    const b = tidy(bio.value);
    if (b) {
      if (b.length > 280) throw refuse(`A bio is at most 280 characters (this one is ${b.length}).`);
      if (!(await ensureSession())) throw refuse("Sign in to SendRH first (one signature).");
      bioHash = (await rhWrite("squadbio", { text: b })).hash;
    }
    const sq = await view("RhSquadViewFacet", "rhSquad", [q.id]);
    const r = await rhMove("RhSquadFacet", "rhSquadSetProfile", [q.id, n, bioHash, sq.avatar, sq.banner]);
    refresh();
    return r;
  }, { icon: "💾", kind: "ghost", fn: "RhSquadFacet.rhSquadSetProfile", done: "Settings saved" });
  return h("details.pl-wall-desk", h("summary", { "data-tip": "Only the squad's owner may change these" }, "⚙️ Squad settings (you own it)"), h("p.dim", "The name and the bio can change; the gate never does."), h("label.field", "Name", name), h("label.field", "Bio", bio), h("div.station-actions", save));
}

function roster(sid) {
  return live(async () => {
    const [list, total] = await view("RhSquadViewFacet", "rhSquadMembers", [sid, 0, 200]);
    const rows = [...list].map(memberNorm).filter(Boolean);
    if (!rows.length) return h("p.dim", "Nobody here yet.");
    const ps = await people(rows.map((r) => r.account));
    return h(
      "div.stack",
      h("small.mute", `${num(total)} on the roster`),
      h(
        "ol.pl-halls-roster",
        rows.map((r, i) =>
          h(
            "li",
            h("b.pl-halls-rank", `#${i + 1}`),
            avatarOf(ps.get(r.account), "sm"),
            h("button.pl-plaza-who.pl-halls-who", { type: "button", "data-tip": "Opens their profile", onclick: () => openProfile(r.account) }, h("b", nameOfPerson(ps.get(r.account))), h("small.dim", handleOf(ps.get(r.account)))),
            h("span.row", r.role === ROLE.OWNER ? h("span.chip.gold", "👑 Owner") : null, r.verified ? h("span.chip.green", { "data-tip": "Verified: passes the gate" }, "✓") : h("span.chip.red", { "data-tip": "Paused: below the gate at the last re-check" }, "⏸️ Paused"), h("small.dim", `since ${day(r.joinedAt)}`)),
          ),
        ),
      ),
    );
  });
}

// --- the owner's desk ---------------------------------------------------------------------------------
function ownerDesk(select) {
  const name = h("input", { type: "text", maxlength: 40, value: "$SEND House Squad", "aria-label": "House squad name", "data-tip": "The house squad's name (the site's own squads may use any characters)" });
  const tok = h("select", { "aria-label": "Gate token", "data-tip": "The house squad's gate token" }, tokenList().map((t) => h("option", { value: t.token }, `$${t.symbol}`)));
  const pct = h("input", { type: "number", min: 0.01, max: 100, step: "any", value: "0.1", "aria-label": "Gate percent", "data-tip": "The gate as a percent of the supply" });
  const sidIn = h("input", { type: "number", min: 1, step: 1, value: String(getSel() || 1), "aria-label": "Squad id", "data-tip": "The squad to mark (or unmark) official" });
  const desk = ownersDesk("👑 Owner's desk", "The site runs house squads of its own (no owner account) and can mark any squad official. Only the diamond's owner may: anyone else is refused.", h("div.row", h("label.field", "Name", name), h("label.field", "Token", tok), h("label.field", "% of supply", pct), h("label.field", "Squad id", sidIn)), [
    verb("Open a house squad", "rhSquadOwnerOpen(name, bio, pictures, token, % of supply): a squad the site itself runs (owner only)", async () => {
      const r = await sendAs("RhSquadFacet", "rhSquadOwnerOpen", [tidy(name.value), ZERO32, ZERO32, ZERO32, tok.value, GATE.PCT, BigInt(Math.round(Number(pct.value || 0) * 10_000))]);
      const ev = r.logs?.find((l) => l.name === "RhSquadCreated")?.args;
      if (ev) select(num(ev.squad));
      return r;
    }, { icon: "🏠", kind: "gold", fn: "RhSquadFacet.rhSquadOwnerOpen", done: "House squad opened" }),
    verb("Mark official", "rhSquadSetOfficial(squad, true) (owner only)", () => sendAs("RhSquadFacet", "rhSquadSetOfficial", [Number(sidIn.value || 1), true]), { icon: "⭐", kind: "ghost", fn: "RhSquadFacet.rhSquadSetOfficial", done: "Marked official" }),
    verb("Unmark official", "rhSquadSetOfficial(squad, false) (owner only)", () => sendAs("RhSquadFacet", "rhSquadSetOfficial", [Number(sidIn.value || 1), false]), { icon: "✖️", kind: "ghost", fn: "RhSquadFacet.rhSquadSetOfficial", done: "Official flag off" }),
  ]);
  const hooks = ownersDesk("🔩 The diamond's own hook", "Squad points arrive from squad calls through rhSquadCredit. Only the diamond itself may call it, so anyone else is refused.", null, [
    verb("Credit squad points", "rhSquadCredit(squad, account, amount, ref): the Calls Exchange's hook (self-call only)", () => sendAs("RhSquadFacet", "rhSquadCredit", [Number(sidIn.value || 1), Math.max(1, myId()), 100, ZERO32]), { icon: "🔩", kind: "ghost", fn: "RhSquadFacet.rhSquadCredit", expectRevert: true, revertText: "Only the diamond may credit squad points" }),
  ]);
  return station({ icon: "👑", title: "The site's squads", desc: "House squads, the official flag, and the hook squad points come through.", children: [desk, hooks] });
}

