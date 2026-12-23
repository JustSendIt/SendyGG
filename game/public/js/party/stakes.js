// What a sports party plays for, on its page: one box for every game (the stadium sports, golf, racing and the
// Colosseum). The host picks bragging rights, Send Power, or practice $SEND or ETH, and an amount; everyone locks in, then
// they're ready. The server keeps and pays it all (game/meta/stakes.mjs); this only asks and shows.
// - Send Power is the player's own from SendRH.com: locking in is the server's move there, once the member has allowed it
//   (one box on SendRH.com's consent page: the button here goes there and comes back to this party).
// - Practice $SEND and ETH: the player's own move from their practice wallet (sports/stake.js).
//
//   const stk = createStakeBox({ set: (kind, amount) => ..., locked: () => ..., redraw, toast, cls })
//   kids.push(stk.box(v)); foot.push(stk.button(v) ?? readyButton)     onMsg "say": toast(stk.say(m))
//   v: { stake, stakes (the room's), host, guest, blocked, inn (you're in), lockers (how many are), code }
import { h } from "../ui.js";
import { SIGN_UP } from "../engine/guest-words.js";
import { amountOf, fmtWei, unitOf } from "../results/rank.js";

const BACK = "sendy.stakes.back";
// back from SendRH.com's consent page: the party this page was in (its ?party= link, as an invite's)
try {
  const b = JSON.parse(sessionStorage.getItem(BACK) ?? "null");
  if (b?.path === location.pathname) {
    sessionStorage.removeItem(BACK);
    if (Date.now() - b.at < 20 * 60_000 && !new URLSearchParams(location.search).get("party")) history.replaceState(history.state, "", `${b.path}?party=${b.code}`);
  }
} catch {}

const KINDS = {
  free: { icon: "🏆", name: "Bragging rights", tip: "Play for the win and nothing else" },
  power: { icon: "⚡", name: "Send Power", tip: "Everyone puts in the same Send Power from SendRH.com" },
  send: { icon: "💎", name: "Practice $SEND", tip: "Everyone puts in the same practice $SEND" },
  eth: { icon: "Ξ", name: "Practice ETH", tip: "Everyone puts in the same practice ETH" },
};
const RULES = {
  power: "Send Power is yours from SendRH.com. Everyone puts in the same amount, and it leaves your Send Power as you lock in. Whoever takes the match gets all of it, less the 1% the Send Arcade keeps. A tie, or a match that never starts, sends yours back. Your SendRH.com level moves with it. Two players on one network can't play each other for it.",
  practice: "Practice $SEND and ETH are play money: nothing real. They wait in the diamond's own escrow (no one's wallet) and come back if you or the host leave first; the winners split them, and a tie sends yours back. 18+ Send IDs only.",
};
/** Every game's lobby says it, under its party box. */
export const PARTY_LINE = "Play Frens for bragging rights, ⚡ Send Power, or practice $SEND and ETH.";
const ASK = { connect: "🔗 Connect SendRH.com", allow: "⚡ Allow Send Power" };

export function createStakeBox({ set, locked, redraw, toast, cls = {} }) {
  const C = { box: "gf-box", btn: "gf-btn", sm: "gf-btn sm", dim: "gf-dim", input: "gf-input", primary: "primary", ...cls };
  if (!document.querySelector('link[href="/css/stakes.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/stakes.css" }));
  let draft = null, locking = 0, need = null, me = null, asked = false, kept = null, keptKey = "";
  const dim = (...kids) => h("p", { class: C.dim }, ...kids);
  // (kept across redraws, so typing an amount is never cut short)
  const amt = h("input", { class: `${C.input} stk-amt`, autocomplete: "off" });
  amt.oninput = () => {
    draft.amount = amt.value = amt.value.replace(draft.kind === "power" ? /[^0-9]/g : /[^0-9.]/g, "").slice(0, 24);
  };
  for (const ev of ["keydown", "keyup"])
    amt.addEventListener(ev, (e) => {
      e.stopPropagation(); // (typing an amount never walks you or drives)
      if (ev === "keydown" && e.key === "Enter") e.preventDefault(), set(draft.kind, draft.amount);
    });
  function stop() {
    clearTimeout(locking);
    locking = 0;
  }
  /** Their SendRH.com account here: connected, and allowed to play with Send Power? (asked once, when it matters) */
  function ask() {
    if (asked) return;
    asked = true;
    fetch("/api/sendrh/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j?.enabled) return;
        me = j;
        need = !j.linked ? "connect" : !j.canPlay ? "allow" : null;
        redraw();
      })
      .catch(() => {});
  }
  async function lockIn(v) {
    if (locking) return;
    locking = setTimeout(() => (stop(), redraw()), 45_000);
    redraw();
    try {
      if (v.stake.kind !== "power") await (await import("../sports/stake.js")).lockStake({ pot: v.stake.pot, kind: v.stake.kind, amount: v.stake.amount });
      await locked();
      if (v.stake.kind !== "power") toast("🔒 You're in: good luck!"), stop();
    } catch (e) {
      stop();
      if (e.need) need = e.need;
      toast(String(e?.message ?? e));
    }
    redraw();
  }
  const staked = (v) => Boolean(v.stake && v.stake.kind !== "free");
  const mayLock = (v) => Boolean(staked(v) && v.stake.pot && !v.inn && !v.guest && !v.blocked);
  function button(v) {
    if (v.inn) stop();
    if (v.stake?.kind === "power" && !v.guest) ask();
    if (!mayLock(v)) return null;
    if (v.stake.kind === "power" && need)
      return h(
        "a",
        {
          class: `${C.btn} ${C.primary} stk-lock`,
          href: `/api/sendrh/connect?back=${location.pathname.slice(1)}&live=1`,
          "data-tip": need === "connect" ? "Connect your SendRH.com account, then come back to this party" : "Tick one box on SendRH.com, then come back to this party",
          onclick: () => {
            try {
              sessionStorage.setItem(BACK, JSON.stringify({ path: location.pathname, code: v.code, at: Date.now() }));
            } catch {}
          },
        },
        ASK[need],
      );
    return h("button", { class: `${C.btn} ${C.primary} stk-lock`, type: "button", "data-tip": "Lock in and get ready", disabled: locking ? "" : null, onclick: () => lockIn(v) }, locking ? "Locking in…" : `🔒 Lock in ${amountOf(v.stake.kind, v.stake.amount)}`);
  }
  function box(v) {
    const st = v.stake ?? { kind: "free" }, on = staked(v), typing = document.activeElement === amt ? amt.selectionStart : null;
    if (v.inn) stop();
    const focusBack = () =>
      typing !== null &&
      queueMicrotask(() => {
        if (!amt.isConnected) return;
        amt.focus({ preventScroll: true });
        amt.setSelectionRange(typing, typing);
      });
    const key = JSON.stringify([v, draft?.kind, need, me?.points]);
    if (kept && key === keptKey) return focusBack(), kept;
    const open = kept?.querySelector(".stk-rules")?.open;
    const total = on && v.lockers ? BigInt(st.amount) * BigInt(v.lockers) : 0n;
    const kids = [
      h("h3", {}, "Playing for"),
      h("p.stk-now", {}, on ? `${KINDS[st.kind].icon} ${amountOf(st.kind, st.amount)} each${total ? ` · ${amountOf(st.kind, total)} in` : ""}` : "🏆 Bragging rights"),
      st.error ? h("p", { class: `${C.dim} stk-err`, role: "alert" }, st.error) : st.on ? dim("The match is on.") : st.opening ? dim("Opening…") : v.inn ? h("p.stk-in", {}, "✓ You're in") : on ? dim(st.kind === "power" ? "Lock in, then you're ready. Whoever takes the match gets it all, less 1%." : "Lock in, then you're ready. The winners split it.") : "",
      st.note ? dim(st.note) : "",
    ];
    if (st.kind === "power" && !v.guest) {
      ask();
      if (need && !v.inn) kids.push(dim(need === "connect" ? "Send Power comes from SendRH.com: connect your account there first." : "Allow it once on SendRH.com (one box to tick), then lock in."));
      else if (me?.points != null && !v.inn) kids.push(dim(`You have ${Number(me.points).toLocaleString("en-US")} Send Power.`));
    }
    if (v.host && v.stakes && !v.guest && !v.blocked) {
      draft ??= { kind: st.kind, amount: !on ? "" : st.kind === "power" ? st.amount : fmtWei(st.amount) };
      const kinds = ["free", ...(v.stakes.power ? ["power"] : []), ...(v.stakes.maxSend ? ["send", "eth"] : [])];
      if (!kinds.includes(draft.kind)) draft.kind = "free";
      const k = draft.kind, range = k === "power" ? `${v.stakes.power.min} to ${v.stakes.power.max.toLocaleString("en-US")}` : k === "free" ? "" : `up to ${fmtWei(k === "eth" ? v.stakes.maxEth : v.stakes.maxSend)}`;
      const pick = (kind) => h("button", { class: `${C.sm} stk-kind`, type: "button", "data-tip": KINDS[kind].tip, "aria-pressed": String(k === kind), onclick: () => ((draft = { kind, amount: draft.kind === kind ? draft.amount : "" }), kind === "free" && staked(v) ? set("free", "") : null, redraw()) }, `${KINDS[kind].icon} ${KINDS[kind].name}`);
      kids.push(h("div.stk-pick", { role: "group", "aria-label": "What the party plays for" }, ...kinds.map(pick)));
      if (k !== "free") {
        amt.placeholder = k === "eth" ? "0.01" : "100";
        amt.inputMode = k === "power" ? "numeric" : "decimal";
        amt.setAttribute("aria-label", `${unitOf(k)} each`);
        if (amt.value !== draft.amount) amt.value = draft.amount;
        kids.push(h("div.stk-set", {}, h("label.stk-label", {}, amt, ` ${unitOf(k)} each (${range})`), h("button", { class: C.sm, type: "button", "data-tip": "Set it for everyone in the party", onclick: () => set(draft.kind, draft.amount) }, "Set it")));
      }
    } else if (v.host && v.stakes && v.guest) kids.push(dim(`${SIGN_UP} to play for Send Power, or practice $SEND or ETH.`));
    else if (v.host && v.blocked) kids.push(dim("Only bragging rights where you are."));
    else if (!v.host && v.stakes) kids.push(dim("The host picks."));
    if (v.stakes || on) kids.push(h("details.stk-rules", { open: open ?? false }, h("summary", { "data-tip": "Show how it works" }, "How it works"), dim(RULES.power), dim(RULES.practice)));
    focusBack();
    keptKey = JSON.stringify([v, draft?.kind, need, me?.points]);
    return (kept = h("div", { class: `${C.box} stk` }, ...kids));
  }
  return {
    box,
    button,
    staked,
    /** A server's word to this page ({ text, need? }): the text to show. */
    say(m) {
      stop();
      if (m?.need) (need = m.need), redraw();
      return m?.text ?? "";
    },
    /** A new party: the picker starts over. */
    reset() {
      draft = kept = null;
      stop();
    },
  };
}
