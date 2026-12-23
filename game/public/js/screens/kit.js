// Building blocks the district panels share, so every module's panel looks and
// behaves the same: feature cards, tiles that re-read the chain after every
// action, form fields that read SEND and ETH amounts as wei, action buttons that
// run through act(), and the money strip with quick deposits.
import { C, NET, TOKEN, TxError, ZeroAddress, ethAmount, fmtAmount, nameOf, onTx, parseUnits, pendingTime } from "../chain.js";
import { CAST, G, act, depositSend, me, quietly, sendAs, view, walletSend } from "../game.js";
import { P } from "../state.js";
import { ago, btn, clear, h } from "../ui.js";
import { ownerDesksHere } from "../engine/meta.js";
import { answered, failNote, keepPlace, pressed } from "../engine/placekit.js";

export { CAST, G, P, TOKEN, ZeroAddress, act, btn, clear, h, me, nameOf, sendAs, view };

// --- formatting ---------------------------------------------------------------
export const SEND_UNIT = 10n ** 18n;
export const fmtSend = (wei, digits = 2) => `${fmtAmount(wei ?? 0n, 18, digits)} SEND`;
/** ETH with `digits` decimals; three more on the testnet, where a game ETH is 0.001 ETH. */
export const fmtEth = (wei, digits = 4) => `${fmtAmount(wei ?? 0n, 18, NET.testnet ? digits + 3 : digits)} ETH`;
/** Currency id (TOKEN.ETH / TOKEN.SEND) as its symbol. */
export const sym = (currency) => (BigInt(currency) === TOKEN.ETH ? "ETH" : "SEND");
export const fmtCur = (wei, currency, digits) => (BigInt(currency) === TOKEN.ETH ? fmtEth(wei, digits) : fmtSend(wei, digits));
export const pct = (bps) => `${(Number(bps) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
/** Seconds as "3d 4h", "12m", "now". */
export const span = (sec) => (Number(sec) <= 0 ? "now" : ago(Number(sec)));

let clock = { time: 0, at: 0 };
onTx(() => (clock.at = 0)); // every transaction and time-machine jump moves the clock
/** The chain's "now", the pending block's time (cached for 2 s between transactions). */
export async function now() {
  if (Date.now() - clock.at > 2000) clock = { time: await pendingTime(), at: Date.now() };
  return clock.time;
}

/** An error meant for the player (a bad field, a missing choice): act() toasts it without logging. */
export function refuse(message) {
  const e = new Error(message);
  e.userFacing = true;
  return e;
}
/** "in 3h 20m" / "2h ago" for a unix timestamp, against chain time. */
export async function until(ts) {
  const d = Number(ts) - (await now());
  return d > 0 ? `in ${span(d)}` : `${span(-d)} ago`;
}

// --- layout ---------------------------------------------------------------------
/** A feature card: card(emoji, title, intro?, ...children). */
export function card(emoji, title, ...kids) {
  return h("div.card", h("div.card-h", h("span.emoji", emoji), h("h3", title)), ...kids);
}
/** A row of number tiles: [{ k, v, tip?, small? }]. */
export function tiles(items) {
  return h(
    "div.tiles",
    items.filter(Boolean).map((t) => h("div.tile", t.tip ? { "data-tip": t.tip } : {}, h("div.k", t.k), h(`div.v${t.small ? ".small" : ""}`, t.v))),
  );
}
export const empty = (text) => h("p.dim", text);
export const note = (text) => h("p.dim", { style: { margin: "0.2rem 0 0.6rem" } }, text);

/**
 * A region that draws itself from the chain now and again after every action
 * (it joins G.refreshers, which the district clears when it switches module).
 * draw(el) may be async; a revert while reading shows as a message, not a crash.
 * The 15-second tick leaves it alone while the player is in the middle of it
 * (focus inside, something typed or ticked, a <details> open); actions still
 * redraw it.
 */
export function live(draw, tag = "div.stack") {
  const el = h(tag);
  let run = 0;
  let touched = false;
  el.addEventListener("input", () => (touched = true));
  el.addEventListener("change", () => (touched = true));
  const busy = () => touched || el.contains(document.activeElement) || Boolean(el.querySelector("details[open]"));
  let drawn = false;
  const go = async (o) => {
    if (o?.tick && busy()) return;
    touched = false;
    const mine = ++run;
    try {
      const out = await quietly(draw)(el); // a redraw's reads are the game's, not the player's
      if (mine === run && out !== undefined) {
        // a rebuild keeps the player's place: each inner scroller's position, the focus (engine/placekit.js)
        const back = drawn ? keepPlace(el) : null;
        clear(el, out);
        back?.();
        drawn = true;
        delete el.dataset.stale;
      }
    } catch (e) {
      if (mine !== run) return;
      // the game server is restarting or the connection blinked: keep what's shown, and the next tick retries
      const offline = e instanceof TypeError && /fetch|network|load failed/i.test(e.message ?? "");
      if (offline && drawn) return void (el.dataset.stale = "1");
      // a read that failed tries once more on its own before saying so (a busy node answers the second time), and
      // what was on show stays until then
      if (!o?.again) {
        if (drawn) el.dataset.stale = "1";
        return void setTimeout(() => mine === run && go({ again: true }), 1200);
      }
      if (!(e instanceof TxError) && !offline) console.error(e); // a view that reverts is an answer, not a bug
      clear(
        el,
        h(
          "div.msg.bust",
          { role: "status" },
          h("h4", offline ? "Can't reach the game server" : "This part didn't load"),
          h("p", offline ? "Trying again in a moment." : "The chain didn't answer this read. Nothing of yours changed."),
          offline ? null : h("small.dim", e instanceof TxError ? e.decoded.text : String(e.message ?? e)),
          h("div.row", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Reads this part of the page again", onclick: () => go() }, "↻ Try again")),
        ),
      );
    }
  };
  G.refreshers.add(go);
  el.redraw = () => go();
  go();
  return el;
}

// --- fields -----------------------------------------------------------------------
/** An amount field in whole tokens; read() → wei (18 decimals). */
export function amount(label, value = "100", tip) {
  const input = h("input", { type: "number", min: 0, step: "any", value, "aria-label": label, "data-tip": tip ?? `${label}, in whole tokens` });
  return {
    el: h("label.field", label, input),
    input,
    read: () => {
      const v = String(input.value || "0").trim();
      try {
        return parseUnits(v, 18);
      } catch {
        throw refuse(`${label}: "${v}" is not an amount`);
      }
    },
  };
}
/** A whole-number field; read() → BigInt. */
export function integer(label, value = "1", tip) {
  const input = h("input", { type: "number", min: 0, step: 1, value, "aria-label": label, "data-tip": tip ?? label });
  return { el: h("label.field", label, input), input, read: () => BigInt(Math.max(0, Math.floor(Number(input.value || 0)))) };
}
/** A text field; read() → string. */
export function text(label, value = "", tip, placeholder = "") {
  const input = h("input", { value, placeholder, "aria-label": label, "data-tip": tip ?? label });
  return { el: h("label.field", label, input), input, read: () => input.value.trim() };
}
/** A drop-down; options = [{ value, label }]; read() → the chosen value (as given). */
export function choice(label, options, tip) {
  const sel = h("select", { "aria-label": label, "data-tip": tip ?? label }, options.map((o, i) => h("option", { value: String(i) }, o.label)));
  return { el: h("label.field", label, sel), sel, read: () => options[Number(sel.value)]?.value };
}
/** SEND or ETH; read() → TOKEN.SEND / TOKEN.ETH. */
export const currency = (label = "Pay in", tip) =>
  choice(label, [{ value: TOKEN.SEND, label: "SEND" }, { value: TOKEN.ETH, label: "ETH" }], tip ?? "Which of the diamond's two currencies to use");
/** One of the cast (or any address); read() → address. */
export function person(label, { skipMe = false, tip } = {}) {
  const opts = CAST.map((c, i) => ({ value: C.accounts[i], label: `${c.emoji} ${c.name()}`, i })).filter((o) => !(skipMe && o.i === P.player));
  return choice(label, opts, tip ?? "Pick one of the characters on your chain");
}
export const fields = (...fs) => h("div.grid.cols-3", { style: { gap: "0.6rem" } }, fs.map((f) => f.el ?? f));

// --- actions ---------------------------------------------------------------------
/**
 * A button that runs an on-chain action through act(): toasts, XP, quests,
 * Codex mastery and the feed. run() does the sends (usually sendAs) and may
 * throw a plain Error for a bad field, which is shown as a toast.
 *   doBtn("⚔️ Fight", "What it does", () => sendAs("MonsterFacet", "monsterFight", [..]), { xp: 30, quest: "fight-win", win: true })
 */
export function doBtn(label, tip, run, o = {}) {
  return btn(
    label,
    tip,
    async (e) => {
      // the same answer a verb gives (engine/placekit.js): a failure beside the button with its next step, a success
      // with what it changed, before → after
      const b = e.currentTarget;
      const mark = pressed(b);
      const r = await act(o.done ?? label.replace(/^[^\p{L}\p{N}]+/u, ""), run, { near: b, ...o, onFail: (f) => failNote(b, f) });
      answered(b, mark, r !== null && r !== undefined);
    },
    { kind: o.kind ?? "primary", cls: o.cls ?? "" },
  );
}
export const actions = (...bs) => h("div.row", { style: { marginTop: "0.6rem" } }, bs);

/** Reads the first event named `name` from a send() result. */
export const eventOf = (r, name) => r?.logs?.find((l) => l.name === name)?.args;

// --- money ----------------------------------------------------------------------------
/** The player's SEND and ETH, in the diamond and in the wallet, with quick deposits. */
export function moneyStrip() {
  return live(async () => {
    const [ls, le, ws] = await Promise.all([
      view("LedgerFacet", "balanceOf", [me(), TOKEN.SEND]),
      view("LedgerFacet", "balanceOf", [me(), TOKEN.ETH]),
      walletSend(me()).catch(() => 0n),
    ]);
    const dep = (n) => doBtn(`⬇ ${n >= 1e6 ? `${n / 1e6}M` : n.toLocaleString("en-US")} SEND`, `Moves ${n.toLocaleString("en-US")} $SEND from your wallet into the diamond's ledger (approve + ledgerDepositSend); the token's 1% transfer fee comes out of it, as on Robinhood Chain`, () => depositSend(BigInt(n) * SEND_UNIT), { kind: "ghost", xp: 5 });
    const depEth = doBtn(`⬇ ${fmtAmount(ethAmount(1), 18, 3)} ETH`, `Deposits ${fmtAmount(ethAmount(1), 18, 3)} ETH into the diamond's ledger (ledgerDepositEth)`, () => sendAs("LedgerFacet", "ledgerDepositEth", [], { value: ethAmount(1) }), { kind: "ghost", xp: 5 });
    return h(
      "div.card.flat",
      h(
        "div.row.between",
        h("div.row", h("span.chip.green", { "data-tip": "Your SEND in the diamond's ledger: what every module spends" }, `💚 ${fmtSend(ls)}`), h("span.chip.ice", { "data-tip": "Your ETH in the diamond's ledger" }, `💎 ${fmtEth(le, 3)}`), h("span.chip", { "data-tip": "$SEND still in your own wallet, outside the diamond" }, `👛 ${fmtSend(ws, 0)} in wallet`)),
        h("div.row", dep(1_000_000), dep(10_000_000), depEth),
      ),
    );
  });
}

/** The ledger balance of `id` for the player (or `who`). */
export const bal = (id, who = me()) => view("LedgerFacet", "balanceOf", [who, BigInt(id)]);
/** True when the player is the diamond's owner (admin buttons show only then). */
export const isOwner = () => G.owner && me().toLowerCase() === G.owner.toLowerCase();
/**
 * Owner-only controls, folded away under a summary ("" for anyone else, so append() never prints "null"; and for
 * everyone past the Playground: the owner's desks are its alone, engine/meta.js ownerDesksHere).
 */
export function ownerTools(title, ...kids) {
  if (!isOwner() || !ownerDesksHere()) return "";
  return h("details.card.flat", h("summary", { style: { cursor: "pointer", fontWeight: 800 }, "data-tip": "Settings only the diamond's owner can change" }, `👑 ${title}`), h("div.stack", { style: { marginTop: "0.6rem" } }, kids));
}
