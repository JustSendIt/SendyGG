// The chain: every transaction the game has sent, the chain's clock (and on
// the practice chain its time machine), and the cast's wallets: ETH and $SEND
// outside the diamond, ledger SEND and ETH inside it, with deposits and
// withdrawals. ETH amounts are game ETH (ethAmount): 0.001 real ETH each on the testnet.
import { C, LEDGER, NET, api, chainTime, ethAmount, ethBalance, fmtAmount, nameOf, send, short, timeTravel } from "../chain.js";
import { CAST, G, act, depositSend, me, sendAs, view, walletSend, who } from "../game.js";
import { P, master, saveNow, track } from "../state.js";
import { SFX } from "../sfx.js";
import { btn, clear, duration, h, modal, toast } from "../ui.js";
import { go } from "../nav.js";

export function render(root) {
  const wallets = h("div.grid.cols-4");
  const clock = h("div");
  const feed = h("div.feed");
  root.append(
    h("h1.section-title", "⛓️ The chain"),
    h("p.section-sub", NET.testnet ? `${NET.name} (chain id ${NET.chainId}), the shared testnet the Send world was deployed to. Everything below is read from it live.` : "Your private chain, running inside the game server on this Mac (chain id 31337). Everything below is read from it live."),
    h("div.grid.cols-2", h("div.card", h("div.card-h", h("span.emoji", "⏱️"), h("h3", NET.timeMachine ? "Time machine" : "The chain's clock")), clock), moneyCard()),
    h("h2.section-title", { style: { marginTop: "1.2rem" } }, "The cast"),
    h("p.section-sub", NET.testnet ? "You are your wallet. The cast have testnet wallets of their own, which the game server signs for." : "Each character is one of the chain's built-in test accounts. Switch who you play as from the menu at the top."),
    wallets,
    h("div.card", { style: { marginTop: "1rem" } }, h("div.card-h", h("span.emoji", "📜"), h("h3", "Every transaction"), h("span.spacer"), h("span.chip", { "data-tip": `${P.stats.txs} mined, ${P.stats.reverts} refused` }, `${P.stats.txs} ✓ · ${P.stats.reverts} ✗`)), feed),
  );
  const drawClock = async () => {
    const t = await chainTime();
    const skew = t.time - Math.floor(Date.now() / 1000);
    clear(
      clock,
      h("div.tiles", h("div.tile", h("div.k", "Block"), h("div.v", `#${t.block}`)), h("div.tile", h("div.k", "Chain time"), h("div.v.small", new Date(t.time * 1000).toLocaleString("en-US"))), h("div.tile", h("div.k", "Ahead of now"), h("div.v.small", skew > 60 ? duration(skew) : "in sync"))),
      h("p.dim", { style: { margin: "0.6rem 0" } }, NET.timeMachine ? "Locks, quests, training, loans and reward streams run on chain time. Skip ahead to see them pay out. Your daily streak runs on real days, so it can't be skipped." : "Locks, quests, training, loans and reward streams run on chain time, which on the testnet is real time for everyone: nothing can skip it."),
      !NET.timeMachine ? null : h(
        "div.row",
        [["+1 hour", 3600], ["+1 day", 86400], ["+1 week", 7 * 86400], ["+30 days", 30 * 86400]].map(([label, s]) =>
          btn(`⏩ ${label}`, `Moves the chain clock forward ${label.slice(1)} and mines a block`, async (e) => {
            await timeTravel(s, { free: true });
            SFX.play("time");
            toast(`⏩ ${label.slice(1)} later…`);
            master("time", e.currentTarget, 15);
            track("time", 1);
            drawClock();
            G.refreshers.forEach((fn) => fn());
          }, { kind: "ice" }),
        ),
      ),
    );
  };
  const drawWallets = async () => {
    const rows = await Promise.all(
      CAST.map(async (c, i) => {
        const a = C.accounts[i];
        const [eth, ws, ls, le] = await Promise.all([
          ethBalance(a),
          P.world.contracts.MockSendToken ? walletSend(a).catch(() => 0n) : 0n,
          P.world.modules.ledger ? LEDGER.balance(a, 2n).catch(() => 0n) : 0n,
          P.world.modules.ledger ? LEDGER.balance(a, 1n).catch(() => 0n) : 0n,
        ]);
        return h(
          `div.card${i === P.player ? ".gold-card" : ".flat"}`,
          h("div.row", h("span", { style: { fontSize: "max(var(--text-floor), 1.8rem)" } }, c.emoji), h("div", h("b", c.name()), G.owner === a ? " 👑" : "", h("div.dim", c.role))),
          h("div.mono.mute", { style: { margin: "0.3rem 0" } }, short(a)),
          h("div.stat-grid", h("div", "ETH", h("b", fmtAmount(eth, 18, NET.testnet ? 5 : 2))), h("div", "$SEND wallet", h("b", fmtAmount(ws, 18, 0))), h("div", "SEND in diamond", h("b.good", fmtAmount(ls, 18, 2))), h("div", "ETH in diamond", h("b", fmtAmount(le, 18, NET.testnet ? 6 : 3)))),
          i === P.player ? h("span.chip.gold", NET.testnet ? "You: your wallet" : NET.visitor ? "You: your practice account" : "You are playing as this character") : NET.testnet || NET.visitor ? null : btn(`Play as ${c.name()}`, `Switches the game to ${c.name()}'s account`, async () => { P.player = i; await saveNow().catch(() => {}); location.reload(); }, { kind: "ghost" }),
        );
      }),
    );
    clear(wallets, rows);
  };
  const drawFeed = () =>
    clear(
      feed,
      P.feed.length
        ? P.feed.map((f) => h(`div.feed-row${f.ok === false ? ".bad" : ""}`, h("span", f.ok === false ? "💥" : "✅"), h("div", { style: { minWidth: 0, overflowWrap: "anywhere" } }, h("div", h("b", f.label), f.from ? h("span.dim", ` · ${f.from}`) : null), h("div.events", f.error ? `reverted: ${f.error}` : (f.events ?? []).length ? `events: ${f.events.join(", ")}` : "")), h("span.mute.mono", f.block ? `#${f.block}` : "", f.gas && f.gas !== "0" ? ` · ${Number(f.gas).toLocaleString("en-US")} gas` : "")))
        : h("p.dim", "Nothing sent yet."),
    );
  drawClock();
  drawWallets();
  drawFeed();
  G.refreshers.add(() => {
    drawClock();
    drawWallets();
    drawFeed();
  });
}

function moneyCard() {
  if (!P.world.modules.ledger) return h("div.card", h("p.dim", "This world has no ledger loaded yet."));
  const amount = h("input", { type: "number", value: "1000000", min: 0, "aria-label": "Amount of SEND", "data-tip": "How much $SEND to move, in whole tokens" });
  const ethIn = h("input", { type: "number", value: "1", min: 0, step: "any", "aria-label": "Amount of ETH", "data-tip": NET.testnet ? `How much ETH to move, in game ETH: one is ${fmtAmount(ethAmount(1), 18, 6)} real test ETH` : "How much ETH to move" });
  const wei = () => BigInt(Math.floor(Number(amount.value || 0) * 1e6)) * 10n ** 12n;
  const ethWei = () => ethAmount(Number(ethIn.value || 0));
  // What the token's own fee leaves of a $SEND deposit or withdrawal (the
  // real $SEND on Robinhood Chain charges 1% each way; the stand-in does too).
  const feeLine = h("p.dim", { style: { margin: "0.4rem 0 0" } });
  const drawFee = async () => {
    try {
      const amt = wei();
      const [[inFee, credited], [, delivered]] = await Promise.all([
        view("LedgerFacet", "ledgerDepositSendPreview", [me(), amt]),
        view("LedgerFacet", "ledgerWithdrawSendPreview", [me(), amt]),
      ]);
      clear(feeLine, inFee === 0n ? "No $SEND transfer fee applies." : `$SEND's own transfer fee: a deposit credits ${fmtAmount(credited, 18, 2)}, a withdrawal delivers ${fmtAmount(delivered, 18, 2)}.`);
    } catch {
      clear(feeLine);
    }
  };
  amount.addEventListener("input", drawFee);
  drawFee();
  return h(
    "div.card.gold-card",
    h("div.card-h", h("span.emoji", "🏦"), h("h3", `${who(P.player)}'s money`)),
    h("p.dim", "Only $SEND and ETH ever enter the diamond. ETH is credited 1:1. $SEND is credited with what actually arrives after the token's own transfer fee, as on Robinhood Chain, and withdrawals pay that fee on the way out."),
    h("div.row", h("label.field", { style: { flex: 2 } }, "SEND", amount), h("label.field", { style: { flex: 1 } }, NET.testnet ? "ETH (game ETH)" : "ETH", ethIn)),
    feeLine,
    h(
      "div.row",
      { style: { marginTop: "0.6rem" } },
      btn("⬇ Deposit SEND", "Approves the diamond, then ledgerDepositSend: credits exactly what arrived", (e) => act("SEND deposited into the diamond", () => depositSend(wei()), { xp: 15, near: e.currentTarget }), { kind: "primary" }),
      btn("⬆ Withdraw SEND", "ledgerWithdrawSend: burns your ledger SEND and sends real $SEND back", (e) => act("SEND withdrawn to your wallet", () => sendAs("LedgerFacet", "ledgerWithdrawSend", [wei()]), { xp: 10, near: e.currentTarget })),
    ),
    h(
      "div.row",
      { style: { marginTop: "0.5rem" } },
      btn("⬇ Deposit ETH", "ledgerDepositEth: credits the ETH you send as ledger ETH", (e) => act("ETH deposited into the diamond", () => sendAs("LedgerFacet", "ledgerDepositEth", [], { value: ethWei() }), { xp: 10, near: e.currentTarget }), { kind: "gold" }),
      btn("⬆ Withdraw ETH", "ledgerWithdrawEth: the only function in the diamond that sends ETH out", (e) => act("ETH withdrawn", () => sendAs("LedgerFacet", "ledgerWithdrawEth", [ethWei()]), { xp: 10, near: e.currentTarget })),
    ),
    NET.testnet || NET.visitor ? null : h(
      "details",
      { style: { marginTop: "1rem" } },
      h("summary", { style: { cursor: "pointer", fontWeight: 800 } }, "⚠️ Start the world over"),
      h("p.dim", "Moves today's save to a backup folder and gives you an empty chain. Your XP, streak and quests are reset with it."),
      btn("Reset the world", "Backs up the save and starts a fresh chain", () => {
        const m = modal("Start over?", h("p", "This practice chain and your progress on it move to a backup folder in game/.save-backup-…, and a fresh chain starts with the whole world built again."), {
          actions: [
            btn("Keep playing", "Closes this window", () => m.close(), { kind: "ghost" }),
            btn("Reset", "Starts a fresh world", async () => {
              await api("/api/reset", { confirm: "RESET" });
              go("hub");
              location.reload();
            }, { kind: "danger" }),
          ],
        });
      }, { kind: "danger" }),
    ),
  );
}

// The Ledger Bank and the Chronicle reuse these as their workbenches.
export { moneyCard };
