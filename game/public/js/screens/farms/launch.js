// Launches: the NFT launchpad (drops with allowlists, mint, reveal) and the
// SEND sale curve (buy and sell SEND on a bonding curve until it graduates
// into the SEND/ETH pool).
import { concat, keccak256 } from "/vendor/ethers.min.js";
import {
  C, CAST, DAY, E18, ETH, SEND, ZERO,
  actions, amt, bar, card, castName, castPick, chip, chips, choice, clear, doBtn, dropKey, dropToken, empty, ensureEth,
  ensureSend, ethShortfall, eventOf, fields, fmtCur, fmtEth, fmtSend, h, integer, isMe, kv, live, me, minus, moneyStrip,
  msg, nftName, note, now, num, ownerTools, pct, price, reactive, resultBox, sendAs, setAmt, sig, sub, sym, text, tiles,
  timeBtn, tokenImg, view, watch, when, who, fillBtn, bal, decodeJsonUri, ethAmount, ethText,
} from "./common.js";
import { P, save } from "../../state.js";
import { G } from "../../game.js";

const PHASE = ["Closed", "Allowlist", "Public", "Canceled"];
const PHASE_KIND = ["", "gold", "green", "red"];

// --- merkle allowlists (OpenZeppelin sorted-pair proofs) -------------------------------------
const hashPair = (a, b) => keccak256(BigInt(a) < BigInt(b) ? concat([a, b]) : concat([b, a]));
/** Root and per-leaf proofs for a list of leaves (bytes32 hex). An unpaired node moves up as is. */
export function merkle(leaves) {
  if (!leaves.length) return { root: "0x" + "0".repeat(64), proofs: [] };
  let level = leaves.map((l, i) => ({ hash: l, idx: [i] }));
  const proofs = leaves.map(() => []);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i], b = level[i + 1];
      if (!b) {
        next.push(a);
        continue;
      }
      for (const k of a.idx) proofs[k].push(b.hash);
      for (const k of b.idx) proofs[k].push(a.hash);
      next.push({ hash: hashPair(a.hash, b.hash), idx: [...a.idx, ...b.idx] });
    }
    level = next;
  }
  return { root: level[0].hash, proofs };
}
/** The allowlist the creator built for collection `id` (kept in the save, like any off-chain list). */
export const allowOf = (id) => (((P.farms ??= {}).allow ??= {})[String(id)] ??= null);
export const setAllow = (id, v) => {
  ((P.farms ??= {}).allow ??= {})[String(id)] = v;
  save();
};
/** { allowed, proof } for `addr` on collection `id`, from the saved list (or zeros). */
export async function proofFor(id, addr) {
  const list = allowOf(id);
  const entry = list?.entries?.find((e) => e.addr.toLowerCase() === addr.toLowerCase());
  if (!entry) return { allowed: 0n, proof: [] };
  const leaves = await Promise.all(list.entries.map((e) => view("DropViewFacet", "dropAllowlistLeaf", [BigInt(id), e.addr, BigInt(e.amount)])));
  const { proofs } = merkle(leaves);
  return { allowed: BigInt(entry.amount), proof: proofs[list.entries.indexOf(entry)] };
}

/** The card image of a drop token: its own on-chain card while unrevealed, else the token-card module's. */
function dropImg(tokenId) {
  const img = tokenImg(tokenId);
  return img;
}

// --- drop: the launchpad ---------------------------------------------------------------------------------------
export function dropPanel(root) {
  const res = resultBox();
  const st = { sel: null };
  const selKey = () => st.sel;
  /** The selected collection, defaulting to the newest (read once from the chain). */
  const pickSel = async () => {
    if (st.sel === null) {
      const n = await view("DropViewFacet", "dropCount");
      st.sel = n ? n - 1n : null;
    }
    return st.sel;
  };

  const gallery = live(async () => {
    const n = await view("DropViewFacet", "dropCount");
    if (!n) return empty("No collections yet. Launch the first one below.");
    if (st.sel === null || st.sel >= n) st.sel = n - 1n;
    const out = [];
    for (let id = n - 1n; id >= 0n && out.length < 12; id--) {
      const d = await view("DropViewFacet", "dropAt", [id]);
      const ph = Number(d.phase);
      out.push(
        h(
          `button.fx-nft${id === st.sel ? ".sel" : ""}`,
          { type: "button", "data-tip": `Open ${d.name}`, "aria-pressed": String(id === st.sel), onclick: () => { st.sel = id; import("../../game.js").then(({ refreshAll }) => refreshAll()); } },
          d.minted ? dropImg(dropToken(id, 1n)) : h("div.fx-nftph", "🖼️"),
          h("div.name", `${d.name} (${d.symbol})`),
          bar(d.maxSupply ? (Number(d.minted) / Number(d.maxSupply)) * 100 : 0, "", `${d.minted} of ${d.maxSupply} minted`),
          h("div.row", chip(PHASE[ph], PHASE_KIND[ph]), chip(`${d.minted}/${d.maxSupply}`, "ice"), chip(d.mintPrice ? fmtCur(d.mintPrice, d.payToken, 4) : "free", "green")),
        ),
      );
    }
    return h("div.fx-binder", out);
  });

  // create
  const name = text("Name", "Send Tomatoes", "The collection's name");
  const symbol = text("Symbol", "TOM", "Short symbol");
  const supply = integer("Max supply", "100", "1 to 100,000");
  const pay = choice("Priced in", [{ value: SEND, label: "SEND" }, { value: ETH, label: "ETH" }], "Mint currency");
  const priceF = amt("Mint price", "100000", `Per NFT (ETH ≤ 100, SEND ≤ 1,000,000,000; about 10,000,000 SEND is ${ethText(1)} ETH)`);
  const perWallet = integer("Per-wallet cap", "5", "0 = no cap");
  const royalty = integer("Royalty (bps)", "500", "Up to 1,000 (10%), paid to the creator; data only, as no marketplace is in the diamond");
  const phase = choice("Opens as", [{ value: 2, label: "Public: mint now" }, { value: 0, label: "Closed: set up first" }], "The starting phase");
  const placeholder = text("Placeholder URI", "", "Optional: leave empty to use the on-chain card", "ipfs://… (optional)");
  const contractUri = text("Collection URI", "", "Optional collection metadata (ERC-7572 style)", "ipfs://… (optional)");

  const create = doBtn("🚀 Launch collection", "dropCreate: you become its creator; the platform fee is fixed at launch", async () => {
    const r = await sendAs("DropFacet", "dropCreate", [[name.read(), symbol.read(), supply.read(), pay.read(), priceF.read(), perWallet.read(), Number(royalty.read()), placeholder.read(), contractUri.read(), "0x" + "0".repeat(64), phase.read()]], { label: "Launch a collection" });
    const e = eventOf(r, "DropCreated");
    st.sel = e.id;
    res.show("win", `${e.name} is live`, `Collection #${e.id}, ${e.maxSupply} to mint.`);
    return r;
  }, { xp: 40, sound: "launch", check: async () => (name.read() && symbol.read() ? null : "Give it a name and a symbol.") });

  // the selected collection
  const qty = integer("How many", "1", "1 to 50 per mint");
  const detail = live(async () => {
    const id = await pickSel();
    if (id === null) return empty("Launch or pick a collection.");
    const [d, mine, t, pf] = await Promise.all([view("DropViewFacet", "dropAt", [id]), view("DropViewFacet", "dropMinterOf", [id, me()]), now(), proofFor(id, me())]);
    const ph = Number(d.phase);
    const owned = d.minted ? await view("DropViewFacet", "dropOwnedOf", [me(), id, 1n, d.minted]) : [];
    const verified = pf.proof.length || pf.allowed ? await view("DropViewFacet", "dropVerifyProof", [id, me(), pf.allowed, pf.proof]) : false;
    return h(
      "div.stack",
      h("div.row", chip(PHASE[ph], PHASE_KIND[ph], "The sale phase"), chip(`by ${who(d.creator)}`), d.revealed ? chip("✨ revealed", "gold") : chip(d.placeholderFrozen ? "placeholder frozen" : "unrevealed", ""), chip(`royalty ${pct(d.royaltyBps)} · platform ${pct(d.platformFeeBps)}`, "ice", "Royalty to the creator; platform fee to the treasury at withdrawal")),
      bar(d.maxSupply ? (Number(d.minted) / Number(d.maxSupply)) * 100 : 0, "", "Minted so far"),
      tiles([
        { k: "Minted", v: `${d.minted}/${d.maxSupply}` },
        { k: "Price", v: d.mintPrice ? fmtCur(d.mintPrice, d.payToken, 4) : "free", small: true },
        { k: "You minted", v: `${mine.minted}${d.maxPerWallet ? ` of ${d.maxPerWallet}` : ""}`, small: true, tip: `Paid ${fmtCur(mine.paid, d.payToken, 4)}; allowlist used ${mine.allowlistClaimed}` },
        { k: "Proceeds", v: fmtCur(d.proceeds, d.payToken, 4), small: true, tip: `Lifetime ${fmtCur(d.totalProceeds, d.payToken, 4)}` },
      ]),
      ph === 1 ? (pf.allowed ? msg(verified ? "win" : "warn", verified ? `You are on the allowlist for ${pf.allowed}` : "Your saved proof does not match the root", verified ? "dropVerifyProof checked your proof against the root on chain." : "The creator changed the list. Ask them to set the root again.") : msg("warn", "Allowlist only", "You are not on this collection's allowlist.")) : null,
      owned.length
        ? h("div.stack", sub(`Your ${d.symbol}`), h("div.fx-nfts", await Promise.all([...owned].slice(0, 12).map(async (tid) => {
            const [info, roy] = await Promise.all([view("DropViewFacet", "dropTokenInfo", [tid]), view("DropViewFacet", "dropRoyaltyInfo", [tid, E18])]);
            return h("div.fx-nft", dropImg(tid), h("div.name", `${d.name} #${info.serial}`), h("div.dim.fx-small", `royalty on a 1 ETH sale: ${fmtEth(roy.amount, 3)} to ${who(roy.receiver)}`));
          }))))
        : null,
      d.revealed ? note(`Revealed: token URIs are ${d.revealURI}<serial>.`) : null,
    );
  });

  const mintQuote = reactive(async () => {
    const id = await pickSel();
    if (id === null) return null;
    const d = await view("DropViewFacet", "dropAt", [id]);
    const q = await view("DropViewFacet", "dropQuote", [id, qty.read()]);
    return note(`${qty.read()} × ${d.mintPrice ? fmtCur(d.mintPrice, d.payToken, 4) : "free"} = ${fmtCur(q, d.payToken, 4)} (dropQuote)`);
  });
  watch(mintQuote, qty);

  const mintAs = async (from, n) => {
    const id = selKey();
    const d = await view("DropViewFacet", "dropAt", [id]);
    const q = await view("DropViewFacet", "dropQuote", [id, n]);
    const pf = await proofFor(id, from);
    let value = 0n;
    if (d.payToken === ETH) value = await ethShortfall(q, from);
    else if (from !== me()) await ensureSend(q, from);
    const r = await sendAs("DropFacet", "dropMint", [id, n, pf.allowed, pf.proof, q], { from, value, label: `Mint ${d.symbol}` });
    const e = eventOf(r, "DropMinted");
    res.show("win", `${who(from)} minted ${e.quantity}`, `${d.name} #${e.firstSerial}${e.quantity > 1n ? `-${e.firstSerial + e.quantity - 1n}` : ""} for ${fmtCur(e.paid, d.payToken, 4)}.`);
    return r;
  };
  const mintBtn = doBtn("🖼️ Mint", "dropMint: pays from your ledger (ETH topped up from your wallet), at most the quoted cost", () => mintAs(me(), qty.read()), { xp: 35, quest: "drop", sound: "powerup", check: async () => (selKey() === null ? "Launch a collection first." : null) });
  const castMint = (i) => doBtn(`${castName(i)} mints 2`, `${CAST[i].name()} mints two from their own account`, () => mintAs(C.accounts[i], 2n), { xp: 10, kind: "ghost", sound: "powerup", check: async () => (selKey() === null ? "Launch a collection first." : null) });

  root.append(
    moneyStrip(),
    card("🖼️", "NFT Gallery", note("Every NFT is a unique ledger id; until a creator reveals, each one shows an on-chain card. Pick a collection to mint or manage it."), gallery),
    h(
      "div.grid.cols-2",
      card("🎟️", "Mint", detail, fields(qty), mintQuote.el, actions(mintBtn, castMint(7), castMint(3)), res.el),
      card("🚀", "Launch a collection", note("Anyone may launch. The platform fee (5% at launch) is fixed into the collection and paid to the treasury when you withdraw."), fields(name, symbol, supply, pay, priceF, perWallet, royalty, phase, placeholder, contractUri), actions(create)),
    ),
    card("🎛️", "Creator studio", studio(selKey, res, pickSel)),
    h(
      "details.card.flat",
      h("summary", { "data-tip": "The gallery's limits, escrow and your history" }, "🔬 NFT Gallery books"),
      live(async () => {
        await pickSel();
        const [c, esc, mineC, mineM] = await Promise.all([view("DropViewFacet", "dropConfig"), view("DropViewFacet", "dropEscrow"), view("DropViewFacet", "dropCollectionsOf", [me()]), view("DropViewFacet", "dropMintsOf", [me()])]);
        const id = selKey();
        const [curi, tid] = id === null ? ["", 0n] : await Promise.all([view("DropViewFacet", "dropContractURI", [id]), view("DropViewFacet", "dropTokenId", [id, 1n])]);
        return kv([
          ["Platform fee for new launches", pct(c.platformFeeBps), `At most ${pct(c.maxPlatformFeeBps)}`],
          ["Limits", `${c.maxSupply} supply, ${c.maxMintPerTx} per mint, ${fmtEth(c.maxMintPriceEth, 0)} or ${fmtSend(c.maxMintPriceSend, 0)}`, "dropConfig"],
          ["Escrow", `${fmtSend(esc.escrowedSend, 2)} + ${fmtEth(esc.escrowedEth, 4)}`, `Held by ${who(esc.account)}`],
          ["Your launches", mineC.length ? [...mineC].map((x) => `#${x}`).join(", ") : "none", "dropCollectionsOf"],
          ["Your mints", `${mineM.length} mint${mineM.length === 1 ? "" : "s"} (collections ${[...new Set([...mineM].map(String))].join(", ") || "none"})`, "dropMintsOf"],
          id === null ? null : ["Collection URI", curi || "(none)", "dropContractURI"],
          id === null ? null : ["Ledger id of serial 1", `0x${tid.toString(16)}`, "dropTokenId: kind DROP, collection << 64 | serial"],
        ]);
      }),
    ),
    ownerTools(
      "NFT Gallery settings",
      (() => {
        const fee = integer("Platform fee (bps)", "500", "At most 1,000; applies to collections launched from now on");
        return h("div.stack", fields(fee), actions(doBtn("Set platform fee", "dropSetPlatformFee", () => sendAs("DropAdminFacet", "dropSetPlatformFee", [Number(fee.read())]), { xp: 10, kind: "ghost" })));
      })(),
    ),
  );
}

function studio(selKey, res, pickSel) {
  const phaseF = choice("Phase", PHASE.slice(0, 3).map((l, i) => ({ value: i, label: l })), "Closed, allowlist (needs a root) or public");
  const priceF = amt("New price", "50000", "Only while closed");
  const capF = integer("Per-wallet cap", "3", "0 = no cap; only while closed");
  const ph = text("Placeholder URI", "ipfs://placeholder.json", "Pre-reveal metadata, until frozen or revealed");
  const rev = text("Reveal URI", "ipfs://farms-tomatoes/", "One-shot: token URIs become this + serial");
  const curi = text("Collection URI", "ipfs://collection.json", "Collection-level metadata, any time");
  const to = castPick("Hand the collection to", { skip: [C.accounts.indexOf(me())], tip: "Two-step: they accept to become creator, with proceeds and royalties" });
  const allowBox = h("div.fx-allow");
  const rows = CAST.map((c, i) => {
    const cb = h("input", { type: "checkbox", checked: i !== 2, "data-tip": `Put ${c.name()} on the allowlist`, "aria-label": `${c.name()} on the allowlist` });
    const n = h("input", { type: "number", min: 1, step: 1, value: "2", "aria-label": `${c.name()}'s allowance`, "data-tip": `How many ${c.name()} may mint in the allowlist phase` });
    allowBox.append(h("label", cb, `${c.emoji} ${c.name()}`, n));
    return { cb, n, addr: C.accounts[i] };
  });

  const body = live(async () => {
    const id = await pickSel();
    if (id === null) return empty("Pick a collection.");
    const [d, wp, t] = await Promise.all([view("DropViewFacet", "dropAt", [id]), view("DropViewFacet", "dropWithdrawPreview", [id]), now()]);
    if (d.pendingCreator !== ZERO && isMe(d.pendingCreator)) {
      return h("div.stack", msg("warn", `${who(d.creator)} is handing you ${d.name}`, "Accept to become its creator: its proceeds and royalties move to you."), actions(doBtn("🤝 Accept the collection", "dropAcceptCreator", () => sendAs("DropFacet", "dropAcceptCreator", [id], { label: "Accept a collection" }), { xp: 20, sound: "powerup" })));
    }
    if (!isMe(d.creator)) return note(`${d.name} belongs to ${who(d.creator)}. Only its creator manages it.${d.pendingCreator !== ZERO ? ` A hand-over to ${who(d.pendingCreator)} is pending.` : ""}`);
    const saved = allowOf(id);
    return h(
      "div.stack",
      note(`You created ${d.name}. Price, allowlist root and wallet cap change only while the sale is Closed.`),
      kv([
        ["Withdrawable now", `${fmtCur(wp.creatorAmount, d.payToken, 4)} to you, ${fmtCur(wp.platformAmount, d.payToken, 4)} to the treasury`, "dropWithdrawPreview: while Closed or sold out"],
        ["Paid out", `${fmtCur(d.paidToCreator, d.payToken, 4)} to you · ${fmtCur(d.paidToPlatform, d.payToken, 4)} platform`, ""],
        ["Allowlist root", d.merkleRoot === "0x" + "0".repeat(64) ? "none" : `${d.merkleRoot.slice(0, 10)}…${saved ? ` (${saved.entries.length} names saved)` : ""}`, "The root is on chain; the list itself is kept in your save"],
        ["Launched", when(d.createdAt, t, { past: true }), ""],
      ]),
    );
  });

  const id = () => selKey();
  const mine = async () => {
    const i = id();
    if (i === null) return "Pick a collection.";
    const d = await view("DropViewFacet", "dropAt", [i]);
    return isMe(d.creator) ? null : `Only ${who(d.creator)}, its creator, can do that.`;
  };
  return h(
    "div.stack",
    body,
    fields(phaseF, priceF, capF),
    actions(
      doBtn("🚦 Set phase", "dropSetPhase", () => sendAs("DropAdminFacet", "dropSetPhase", [id(), phaseF.read()], { label: "Set the sale phase" }), { xp: 15, check: mine }),
      doBtn("💲 Set price", "dropSetMintPrice (while closed)", () => sendAs("DropAdminFacet", "dropSetMintPrice", [id(), priceF.read()], { label: "Set the mint price" }), { xp: 10, kind: "ghost", check: mine }),
      doBtn("🧮 Set wallet cap", "dropSetMaxPerWallet (while closed)", () => sendAs("DropAdminFacet", "dropSetMaxPerWallet", [id(), capF.read()], { label: "Set the wallet cap" }), { xp: 10, kind: "ghost", check: mine }),
    ),
    sub("Allowlist"),
    note("Tick who may mint in the allowlist phase and how many. The root goes on chain; proofs are built from the list kept in your save."),
    allowBox,
    actions(
      doBtn("🌳 Set allowlist root", "Builds the merkle tree from dropAllowlistLeaf for each name and sets its root (dropSetMerkleRoot, while closed)", async () => {
        const i = id();
        const entries = rows.filter((r) => r.cb.checked).map((r) => ({ addr: r.addr, amount: String(Math.max(1, Math.floor(Number(r.n.value) || 1))) }));
        const leaves = await Promise.all(entries.map((e) => view("DropViewFacet", "dropAllowlistLeaf", [i, e.addr, BigInt(e.amount)])));
        const { root } = merkle(leaves);
        const r = await sendAs("DropAdminFacet", "dropSetMerkleRoot", [i, root], { label: "Set the allowlist root" });
        setAllow(i, { root, entries });
        res.show("win", "Allowlist set", `${entries.length} names; root ${root.slice(0, 10)}…`);
        return r;
      }, { xp: 25, sound: "powerup", check: async () => (await mine()) ?? (rows.some((r) => r.cb.checked) ? null : "Tick at least one name.") }),
    ),
    sub("Metadata"),
    fields(ph, rev, curi),
    actions(
      doBtn("🖼️ Set placeholder", "dropSetPlaceholderURI: until frozen or revealed", () => sendAs("DropAdminFacet", "dropSetPlaceholderURI", [id(), ph.read()]), { xp: 10, kind: "ghost", check: mine }),
      doBtn("🧊 Freeze placeholder", "dropFreezePlaceholder: for good", () => sendAs("DropAdminFacet", "dropFreezePlaceholder", [id()]), { xp: 10, kind: "ghost", check: mine }),
      doBtn("✨ Reveal", "dropReveal: one-shot; token URIs become the reveal URI + serial", () => sendAs("DropAdminFacet", "dropReveal", [id(), rev.read()], { label: "Reveal a collection" }), { xp: 30, sound: "levelup", check: mine }),
      doBtn("📇 Set collection URI", "dropSetContractURI", () => sendAs("DropAdminFacet", "dropSetContractURI", [id(), curi.read()]), { xp: 10, kind: "ghost", check: mine }),
    ),
    sub("Money and ownership"),
    fields(to),
    actions(
      doBtn("💰 Withdraw proceeds", "dropWithdraw: your share now, the platform fee to the treasury (while closed or sold out)", async () => {
        const d = await view("DropViewFacet", "dropAt", [id()]);
        const r = await sendAs("DropFacet", "dropWithdraw", [id()], { label: "Withdraw drop proceeds" });
        const e = eventOf(r, "DropWithdrawn");
        res.show("win", "Withdrawn", `You got ${fmtCur(e.creatorAmount, d.payToken, 4)}; the treasury got ${fmtCur(e.platformAmount, d.payToken, 4)}.`);
        return r;
      }, { xp: 25, sound: "cashout", kind: "gold", check: mine }),
      doBtn("🤝 Hand over", "dropTransferCreator: nominates a new creator, who must accept", () => sendAs("DropFacet", "dropTransferCreator", [id(), to.read().addr]), { xp: 10, kind: "ghost", check: mine }),
      doBtn(`${castName(1)} accepts`, `${CAST[1].name()} accepts a hand-over made to them (dropAcceptCreator, sent by ${CAST[1].name()})`, () => sendAs("DropFacet", "dropAcceptCreator", [id()], { from: C.accounts[1], label: `${CAST[1].name()} accepts a collection` }), { xp: 10, kind: "ghost" }),
      doBtn("🗑️ Cancel sale", "dropCancel: only before the first mint", () => sendAs("DropFacet", "dropCancel", [id()]), { xp: 10, kind: "danger", check: mine }),
    ),
  );
}

// --- curve: the SEND sale ---
const GRAD = ["Ready", "NotComplete", "Graduated", "AmmUnavailable", "NoTwap", "PoolTooThin", "SpotOffTwap"];
const TWAP_WORDS = ["", "unknown pool", "pool disabled", "bad amount", "window too long", "pool below the oracle's liquidity floor", "not enough observations", "a recent bypassed observation", "no snapshot in 2 h", "a gap in snapshots", "wrong token"];
/** curveGraduationStatus in plain words: { kind, text, blocks } (blocks: a completing buy would defer). */
export function gradWords(g, p) {
  const st = GRAD[Number(g.status)];
  const off = g.twapEthPerSend ? (Math.abs(num(g.spotEthPerSend) - num(g.twapEthPerSend)) / num(g.twapEthPerSend)) * 100 : 0;
  const togo = p && !g.complete ? ` (${fmtEth(p.graduationEth > p.ethReserve ? p.graduationEth - p.ethReserve : 0n, 4)} to go)` : "";
  if (st === "Graduated") return { kind: "win", text: "Graduated into the SEND/ETH pool.", blocks: false };
  if (g.pristine) return { kind: "win", text: `The SEND/ETH pool has no liquidity yet, so graduation will seed it at the curve's own price${togo}.`, blocks: false };
  if (st === "NotComplete") return { kind: "", text: `Still raising${togo}. The pool's price agrees with its 30-minute average, so the completing buy will graduate the sale.`, blocks: false };
  if (st === "Ready") return { kind: "win", text: "Target reached and the pool's price is steady: graduation can go through now.", blocks: false };
  if (st === "AmmUnavailable") return { kind: "warn", text: `The DEX is missing or paused, so graduation waits${togo}. Sells stay open; anyone can retry later.`, blocks: true };
  if (st === "NoTwap") return { kind: "warn", text: `Waiting for the price oracle: the pool's 30-minute average can't be read (${TWAP_WORDS[Number(g.twapStatus)] ?? "no oracle"}). Take snapshots on the oracle screen${togo}.`, blocks: true };
  if (st === "PoolTooThin") return { kind: "warn", text: `The SEND/ETH pool is below the oracle's liquidity floor, so it can't be priced safely${togo}.`, blocks: true };
  if (st === "SpotOffTwap") return { kind: "warn", text: `Waiting for the pool's price to settle: spot is ${off.toFixed(1)}% off its 30-minute average (it must be within 1%)${togo}.`, blocks: true };
  return { kind: "warn", text: st ?? String(g.status), blocks: true };
}
export function curvePanel(root) {
  const res = resultBox();
  const st = { sel: null, side: "buy", slip: 100n };
  const amountF = amt("You pay (ETH)", ethText(0.1), "ETH in for a buy, SEND in for a sell");
  const label = amountF.el.firstChild;

  /** Default selection: the newest sale still trading, else the newest. */
  const pickSale = async () => {
    if (st.sel !== null) return st.sel;
    const n = await view("CurveViewFacet", "curveCount");
    for (let id = n - 1n; id >= 0n; id--) if (!(await view("CurveViewFacet", "curveProgress", [id])).graduated) return (st.sel = id);
    return (st.sel = n ? n - 1n : null);
  };
  const sales = live(async () => {
    await pickSale();
    const n = await view("CurveViewFacet", "curveCount");
    if (!n) return msg("warn", "No sale open", `The owner opens a sale of treasury SEND on the curve (owner tools below). Buyers pay ETH; at ${fmtEth((await view("CurveViewFacet", "curveConfig")).graduationEth, 2)} raised it graduates into the SEND/ETH pool.`);
    const t = await now();
    const out = [];
    for (let id = n - 1n; id >= 0n && out.length < 6; id--) {
      const [s, p, spot, g] = await Promise.all([view("CurveViewFacet", "curveAt", [id]), view("CurveViewFacet", "curveProgress", [id]), view("CurveViewFacet", "curveSpotPrice", [id]), view("CurveViewFacet", "curveGraduationStatus", [id])]);
      const gw = gradWords(g, p);
      out.push(
        h(
          `div.fx-item${id === st.sel ? ".sel" : ""}`,
          h("div.row.between", h("h4", `📈 Sale #${id}`), h("div.row", p.graduated ? chip("🎓 graduated", "green", "Its ETH and unsold SEND went into the SEND/ETH pool; the LP was burned") : p.deferred ? chip("⏸ graduation deferred", "gold", "Buys stop; sells stay open; anyone may retry") : chip("🟢 live", "green"), id === st.sel ? null : h("button.chip.btnlike", { type: "button", "data-tip": "Trade on this sale", onclick: () => { st.sel = id; import("../../game.js").then(({ refreshAll }) => refreshAll()); } }, "Trade"))),
          gw.kind ? h(`div.msg.${gw.kind}`, { "data-tip": "curveGraduationStatus" }, gw.text) : note(gw.text),
          h("div.fx-progress", h("div.row.between", h("span", p.graduated ? `${fmtEth(s.ethToPool + s.leftoverEth, 4)} raised` : `${fmtEth(p.ethReserve, 4)} raised`), h("b", `${pct(p.progressBps)} to graduation`), h("span", `goal ${fmtEth(p.graduationEth, 2)}`)), bar(Number(p.progressBps) / 100, p.graduated ? "" : "gold", "ETH raised against the graduation target")),
          kv([
            ["Price now", p.graduated ? "on the DEX" : `1 SEND = ${price(spot)} ETH`, "curveSpotPrice: (virtual ETH + raised) / SEND left"],
            ["SEND left on the curve", `${fmtSend(s.sendReserve, 0)} of ${fmtSend(s.saleSupply, 0)}`, `Reserve held back: ${fmtSend(s.reserveAmount, 0)}`],
            ["Volume", `${fmtEth(s.volumeEth, 4)} over ${s.trades} trades`, ""],
            ["Opened", when(s.openedAt, t, { past: true }), ""],
            ["Opener (fee stream)", who(s.opener), `Fee ${pct(s.feeBps)}: ${pct(s.openerFeeShareBps)} of it to the opener, who can hand the stream on`],
            p.graduated ? ["Graduated", `${fmtEth(s.ethToPool, 4)} + ${fmtSend(s.sendToPool, 0)} into pool #${s.poolId}; ${sig(num(s.lpBurned))} LP burned`, "The LP went to a keyless dead account"] : null,
          ]),
        ),
      );
    }
    return h("div.fx-list", out);
  });

  const quote = reactive(async () => {
    label.textContent = st.side === "buy" ? "You pay (ETH)" : "You sell (SEND)";
    await pickSale();
    if (st.sel === null) return note("No sale is open yet.");
    const a = amountF.safe();
    if (!a) return note("Type an amount.");
    const [pos, p] = await Promise.all([view("CurveViewFacet", "curvePositionOf", [st.sel, me()]), view("CurveViewFacet", "curveProgress", [st.sel])]);
    const posLine = note(`Your trades on sale #${st.sel}: bought ${fmtSend(pos.bought, 0)} for ${fmtEth(pos.ethSpent, 4)}, sold ${fmtSend(pos.sold, 0)} for ${fmtEth(pos.ethReceived, 4)}.`);
    if (p.graduated) return h("div.stack", msg("win", "This sale has graduated", "Trade SEND on the DEX now."), posLine);
    if (st.side === "buy") {
      const [q, g] = await Promise.all([view("CurveViewFacet", "curveQuoteBuy", [st.sel, a]), view("CurveViewFacet", "curveGraduationStatus", [st.sel])]);
      const gw = gradWords(g, p);
      const gradChip = !q.wouldGraduate
        ? null
        : gw.blocks
          ? chip("🎯 Reaches the target, but graduation will wait", "gold", gw.text)
          : chip("🎓 This buy graduates the sale!", "gold", "It reaches the target: the sale moves into the SEND/ETH pool in the same transaction");
      return h("div.stack", h("div.fx-quote", h("div.fx-qbig", h("span", "You get about"), h("b", fmtSend(q.sendOut, 2))), kv([["Fee", fmtEth(q.fee, 6), "1% of the ETH in"], ["Minimum you accept", fmtSend(minus(q.sendOut, st.slip), 2), "The buy reverts below this"]]), gradChip ? h("div.row", gradChip) : null), posLine);
    }
    const q = await view("CurveViewFacet", "curveQuoteSell", [st.sel, a]);
    return h("div.stack", h("div.fx-quote", h("div.fx-qbig", h("span", "You get about"), h("b", fmtEth(q.ethOut, 6))), kv([["Fee", fmtEth(q.fee, 6), "1% of the ETH out"], ["Minimum you accept", fmtEth(minus(q.ethOut, st.slip), 6), ""]]), q.payable_ ? null : chip("The curve cannot pay that much back", "red", "A sell beyond what the curve sold reverts")), posLine);
  });
  watch(quote, amountF);
  const sideChips = chips([{ value: "buy", label: "🛒 Buy SEND" }, { value: "sell", label: "💸 Sell SEND" }], st.side, (v) => { st.side = v; amountF.input.value = v === "buy" ? ethText(0.1) : "1000000"; quote.now(); }, (it) => (it.value === "buy" ? "ETH in, SEND out (curveBuy)" : "SEND in, ETH out (curveSell)"));
  const slip = chips([50n, 100n, 300n].map((v) => ({ value: v, label: pct(v) })), st.slip, (v) => { st.slip = v; quote.now(); }, (it) => `Slippage ${it.label}`);

  const trade = async (from, side, a) => {
    const id = st.sel;
    if (side === "buy") {
      const q = await view("CurveViewFacet", "curveQuoteBuy", [id, a]);
      const r = await sendAs("CurveFacet", "curveBuy", [id, a, minus(q.sendOut, st.slip)], { from, value: await ethShortfall(a, from), label: `${who(from)} buys on the curve` });
      const e = eventOf(r, "CurveBought");
      const g = eventOf(r, "CurveGraduated");
      if (eventOf(r, "CurveGraduationDeferred")) {
        const why = gradWords(await view("CurveViewFacet", "curveGraduationStatus", [id]));
        res.show("warn", "Target reached, graduation deferred", `${who(from)} paid ${fmtEth(e.ethIn, 4)} for ${fmtSend(e.sendOut, 2)}. ${why.text} Buys stop here; sells stay open, and anyone can retry the graduation once that clears.`);
        return r;
      }
      res.show("win", g ? "🎓 Graduated!" : "Bought", `${who(from)} paid ${fmtEth(e.ethIn, 4)} for ${fmtSend(e.sendOut, 2)}.${g ? ` The sale moved ${fmtEth(g.ethToPool, 4)} and ${fmtSend(g.sendToPool, 0)} into the SEND/ETH pool and burned the LP.` : ""}`);
      if (g) import("../../ui.js").then(({ confetti }) => confetti(innerWidth / 2, innerHeight / 3, { count: 80 }));
      return r;
    }
    const q = await view("CurveViewFacet", "curveQuoteSell", [id, a]);
    const r = await sendAs("CurveFacet", "curveSell", [id, a, minus(q.ethOut, st.slip)], { from, label: `${who(from)} sells on the curve` });
    const e = eventOf(r, "CurveSold");
    res.show("win", "Sold", `${who(from)} sold ${fmtSend(e.sendIn, 2)} for ${fmtEth(e.ethOut, 6)}.`);
    return r;
  };
  const noSale = async () => (st.sel === null ? "No sale is open yet." : null);
  /** Trades need a sale still on its curve (a graduated one's views refuse). */
  const noTrade = async () => (await noSale()) ?? ((await view("CurveViewFacet", "curveProgress", [st.sel])).graduated ? "This sale has graduated: trade its SEND on the Riverside Market now." : null);

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card("📈", "SEND sale curve", note("A sale of treasury SEND (no new tokens). Price follows a constant-product curve over virtual ETH; buys raise it, sells lower it. The buy that reaches the sale's goal graduates it into the SEND/ETH pool."), sales),
      card(
        "🛒",
        "Trade on the curve",
        sideChips,
        fields(amountF),
        h("div.row", h("span.dim", "Slippage"), slip),
        quote.el,
        actions(
          doBtn("🛒 Trade", "curveBuy / curveSell on the chosen sale, at the quote above within your slippage", () => trade(me(), st.side, amountF.read()), { xp: 30, quest: "curve", sound: "swap", check: noTrade }),
          doBtn(`${castName(7)} buys ${ethText(0.3)} ETH`, `${CAST[7].name()} buys every launch: ${ethText(0.3)} ETH from his own account`, async () => {
            await ensureEth(ethAmount(0.3), C.accounts[7]);
            return trade(C.accounts[7], "buy", ethAmount(0.3));
          }, { xp: 10, kind: "ghost", sound: "swap", check: noTrade }),
          doBtn(`${castName(3)} sells 2M`, `${CAST[3].name()} gets nervous and sells 2,000,000 SEND back`, async () => {
            await ensureSend(2_000_000n * E18, C.accounts[3]);
            return trade(C.accounts[3], "sell", 2_000_000n * E18);
          }, { xp: 10, kind: "ghost", sound: "swap", check: noTrade }),
        ),
        res.el,
      ),
    ),
    h(
      "div.grid.cols-2",
      card(
        "🧾",
        "Fees and graduation",
        live(async () => {
          const [f, acc, mineIds, traded] = await Promise.all([view("CurveViewFacet", "curveFees"), view("CurveViewFacet", "curveAccounts"), view("CurveViewFacet", "curveIdsOf", [me()]), view("CurveViewFacet", "curveIdsTradedBy", [me()])]);
          const s = st.sel === null ? null : await view("CurveViewFacet", "curveAt", [st.sel]);
          return kv([
            s ? ["Opener's fees waiting", `${fmtEth(s.openerFees, 6)} for ${who(s.opener)}`, `${pct(s.openerFeeShareBps)} of each trade fee`] : null,
            ["Venue fees waiting", `${fmtEth(f.treasuryFees + f.protocolFees, 6)}`, `Treasury share ${fmtEth(f.treasuryFees, 6)}, protocol ${fmtEth(f.protocolFees, 6)}: anyone sweeps them to the treasury`],
            ["Escrow", `${fmtEth(f.escrowEth, 4)} + ${fmtSend(f.escrowSend, 0)}`, `curveAccounts: escrow ${who(acc.escrow)}, dead ${who(acc.dead)}`],
            ["Your sales / trades", `${mineIds.length} opened · ${traded.length} traded`, "curveIdsOf / curveIdsTradedBy"],
          ]);
        }),
        actions(
          doBtn("💰 Claim opener fees", "curveClaimOpenerFees: the sale's opener takes its share of trade fees", async () => sendAs("CurveFacet", "curveClaimOpenerFees", [st.sel], { label: "Claim opener fees" }), { xp: 20, sound: "cashout", check: noSale }),
          doBtn("🧹 Sweep venue fees", "curveSweepVenueFees: pays the venue's shares to the treasury. Anyone may.", () => sendAs("CurveFacet", "curveSweepVenueFees", [], { label: "Sweep curve venue fees" }), { xp: 10, kind: "ghost" }),
          doBtn("🎓 Retry graduation", "curveFinalizeGraduation: anyone, when a graduation was deferred and the pool's price has settled", async () => {
            const r = await sendAs("CurveFacet", "curveFinalizeGraduation", [st.sel], { label: "Finalize graduation" });
            const g = eventOf(r, "CurveGraduated");
            if (g) {
              res.show("win", "🎓 Graduated!", `Sale #${g.id} moved ${fmtEth(g.ethToPool, 4)} and ${fmtSend(g.sendToPool, 0)} into the SEND/ETH pool and burned the LP.`);
              import("../../ui.js").then(({ confetti }) => confetti(innerWidth / 2, innerHeight / 3, { count: 80 }));
            }
            return r;
          }, { xp: 30, kind: "gold", check: async () => {
            const no = await noSale();
            if (no) return no;
            const g = await view("CurveViewFacet", "curveGraduationStatus", [st.sel]);
            const name = GRAD[Number(g.status)];
            if (name === "Graduated") return "This sale has already graduated.";
            if (!g.complete) return "This sale has not reached its target yet.";
            const w = gradWords(g);
            return w.blocks ? w.text : null;
          } }),
        ),
        (() => {
          const to = castPick("Hand the opener's fee stream to", { skip: [C.accounts.indexOf(me())], tip: "curveTransferOpener" });
          return h("div.stack", fields(to), actions(doBtn("🤝 Hand over opener", "curveTransferOpener: the opener passes the sale's fee stream on", async () => sendAs("CurveFacet", "curveTransferOpener", [st.sel, to.read().addr]), { xp: 10, kind: "ghost", check: noSale })));
        })(),
      ),
      card(
        "⚙️",
        "Curve rules",
        live(async () => {
          const [c, l] = await Promise.all([view("CurveViewFacet", "curveConfig"), view("CurveViewFacet", "curveLimits")]);
          return kv([
            ["Virtual ETH", fmtEth(c.virtualEth, 4), `At least ${fmtEth(l.minVirtualEth, 3)}`],
            ["Graduation", fmtEth(c.graduationEth, 2), `Between ${fmtEth(l.minGraduationEth, 2)} and ${fmtEth(l.maxGraduationEth, 0)}`],
            ["Graduation guard", `pool spot within ${pct(l.graduationSpotBandBps)} of its 30-minute average`, "A live pool must agree with its own oracle, or graduation waits (a new or empty pool is seeded at the curve's price)"],
            ["Trade fee", `${pct(c.feeBps)} (opener ${pct(c.openerFeeShareBps)}, treasury ${pct(c.treasuryFeeShareBps)})`, `At most ${pct(l.maxFeeBps)}`],
            ["Reserve held back", pct(c.reserveBps), `At most ${pct(l.maxReserveBps)}; paid at graduation to ${c.reserveRecipient === ZERO ? "the treasury" : who(c.reserveRecipient)}`],
            ["Continuity band", pct(l.priceContinuityBandBps), "Each sale snapshots the config"],
          ]);
        }),
      ),
    ),
    ownerTools("Sale desk", ...curveOwner(res, st)),
  );
}

function curveOwner(res, st) {
  const amount = amt("SEND to sell", "300000000", "Escrowed from your ledger onto the curve; 3.69% is held back until graduation. About 300,000,000 SEND makes the default curve graduate near the real price of roughly 10,000,000 SEND per ETH.");
  const ve = amt("Virtual ETH", "0.0789473684", "≥ 0.005");
  const ge = amt("Graduation ETH", "1.5", "0.1 to 100 ETH");
  const fee = integer("Fee (bps)", "100", "≤ 300");
  const opener = integer("Opener share (bps)", "5000", "Of the fee (default 5,000: half to the opener)");
  const tre = integer("Treasury share (bps)", "5000", "Of the fee (default 5,000: half to the treasury); any rest, the protocol remainder, is swept to the treasury too");
  const reserve = integer("Reserve (bps)", "369", "≤ 1,000");
  const openPrice = reactive(async () => {
    const c = await view("CurveViewFacet", "curveConfig");
    const supply = (amount.read() * (10000n - BigInt(c.reserveBps))) / 10000n;
    if (!supply) return null;
    const start = (BigInt(c.virtualEth) * E18) / supply;
    const end = ((BigInt(c.virtualEth) + BigInt(c.graduationEth)) ** 2n * E18) / (BigInt(c.virtualEth) * supply);
    const pool = await view("AmmFacet", "ammPoolOf", [ETH, SEND]);
    const dex = pool ? await view("AmmViewFacet", "ammSpotPrice", [SEND, ETH]) : 0n;
    return note(`This sale would start at 1 SEND = ${price(start)} ETH and reach about ${price(end)} ETH at graduation${dex ? `; the DEX pays ${price(dex)} ETH right now` : ""}. The curve sells most of its SEND early, so size the sale against the DEX price.`);
  });
  watch(openPrice, amount);
  return [
    fields(amount),
    openPrice.el,
    actions(doBtn("⬇ Top up my ledger", "Deposits from your wallet whatever your ledger SEND lacks for this sale (approve + ledgerDepositSend)", () => ensureSend(amount.read()), { xp: 10, kind: "ghost", check: async () => ((await bal(SEND)) >= amount.read() ? "Your ledger already holds that much SEND." : null) }), doBtn("📈 Open a sale", "curveOpenSale: escrows that SEND from your ledger onto the curve", async () => {
      const r = await sendAs("CurveFacet", "curveOpenSale", [amount.read()], { label: "Open a SEND sale" });
      const e = eventOf(r, "CurveSaleOpened");
      st.sel = e.id;
      res.show("win", `Sale #${e.id} is open`, `${fmtSend(e.saleSupply, 0)} on the curve, ${fmtSend(e.reserveAmount, 0)} held back.`);
      return r;
    }, { xp: 40, sound: "launch" })),
    fields(ve, ge, fee, opener, tre, reserve),
    actions(doBtn("Set curve config", "curveSetConfig: for sales opened from now on", () => sendAs("CurveFacet", "curveSetConfig", [[ve.read(), ge.read(), Number(fee.read()), Number(opener.read()), Number(tre.read()), Number(reserve.read()), ZERO]]), { xp: 10, kind: "ghost" })),
  ];
}
