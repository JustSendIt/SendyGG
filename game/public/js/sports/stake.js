// Locking a stake in (contracts/sports/STAKES.md; game/meta/sports.mjs): the player's own move, from their own practice
// account, through the practice chain's RPC like every visitor move (the game server signs only the visitor's own
// account, and only standard calldata). $SEND goes from the wallet into the ledger first (approve, ledgerDepositSend)
// when the ledger hasn't enough; ETH goes with the call. Then the page tells the room ({ op: "locked" }) and the server
// reads the seat from the chain before Ready counts.
//
//   const { hash } = await lockStake({ pot, kind: "send" | "eth", amount: "100000000000000000000" });
import { Interface } from "/vendor/ethers.min.js";
import { rpc } from "../chain.js";
import { SIGN_UP } from "../engine/guest-words.js";

const I = new Interface([
  "function stakesLock(uint256 id) payable",
  "function stakesSeatOf(uint256 id, uint256 account) view returns (uint256)",
  "function balanceOf(address owner, uint256 id) view returns (uint256)",
  "function ledgerSendToken() view returns (address token, uint256 held)",
  "function ledgerDepositSend(uint256 amount) returns (uint256)",
  "function ledgerDepositSendPreview(address from, uint256 amount) view returns (uint256 fee, uint256 received)",
  "error StakesPracticeOnly(uint256 chainId)",
  "error StakesNotOpen(uint256 id)",
  "error StakesLockingOver(uint256 id, uint64 lockBy)",
  "error StakesFull(uint256 id)",
  "error StakesAlreadyIn(uint256 id, uint256 account)",
  "error StakesNotAdult(uint256 account)",
  "error StakesNotInvited(uint256 id, uint256 account)",
  "error StakesWrongValue(uint256 sent, uint256 wanted)",
  "error RhNoAccount(address caller)",
  "error RhReadOnly(uint256 account, uint64 until)",
  "error ModulePaused(bytes32 module)",
]);
const ERC20 = new Interface(["function approve(address spender, uint256 amount) returns (bool)", "function balanceOf(address who) view returns (uint256)"]);
const WORDS = {
  StakesPracticeOnly: "Stakes are play money on the practice world only.",
  StakesNotOpen: "This pot isn't taking stakes any more: the host may set the stake again.",
  StakesLockingOver: "This pot's time to lock in ran out: the host can set the stake again.",
  StakesFull: "This pot is full.",
  StakesAlreadyIn: "Your stake is already in.",
  StakesNotAdult: "Stakes are for Send IDs of 18 or older.",
  StakesNotInvited: "This pot is for the players the party named: ask the host to let you in.",
  RhNoAccount: "Get your Send ID first (the ID Office): stakes are locked in by a Send ID.",
  RhReadOnly: "Your Send ID is read-only for now, so it can't stake.",
  ModulePaused: "Stakes are paused on this world just now: play for bragging rights.",
};
const hex = (n) => "0x" + BigInt(n).toString(16);
async function getJson(path) {
  const r = await fetch(path, { credentials: "same-origin" });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `the game didn't answer (${r.status})`);
  return r.json();
}
/** Words for a refusal: the contract's error by name, the game's guard in its own words, else the node's. */
function words(e) {
  const d = e?.data;
  if (d?.refusal?.message) return d.refusal.message;
  const raw = typeof d === "string" ? d : typeof d?.data === "string" ? d.data : typeof d?.result === "string" ? d.result : null;
  if (raw && raw.length >= 10) {
    try {
      const err = I.parseError(raw);
      if (err && WORDS[err.name]) return WORDS[err.name];
    } catch {}
  }
  if (/insufficient/i.test(e?.message ?? "")) return "Not enough in your practice wallet for that stake.";
  return e?.message ? `The chain said no: ${e.message}` : "That didn't go through: try again.";
}
async function sendTx(from, to, data, value = 0n) {
  const tx = { from, to, data, ...(value ? { value: hex(value) } : {}) };
  let hash;
  try {
    const gas = BigInt(await rpc("eth_estimateGas", [tx]));
    hash = await rpc("eth_sendTransaction", [{ ...tx, gas: hex((gas * 13n) / 10n + 30_000n) }]);
  } catch (e) {
    throw Object.assign(new Error(words(e)), { userFacing: true });
  }
  for (let i = 0; i < 120; i++) {
    const rc = await rpc("eth_getTransactionReceipt", [hash]);
    if (rc) {
      if (Number(rc.status) !== 1) throw Object.assign(new Error("That didn't go through on the chain: try again."), { userFacing: true });
      return hash;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw Object.assign(new Error("No answer from the chain yet: wait a moment, then check the room."), { userFacing: true });
}
const view = async (to, iface, fn, args) => iface.decodeFunctionResult(fn, await rpc("eth_call", [{ to, data: iface.encodeFunctionData(fn, args) }, "latest"]));

/** Locks this browser's Send ID into pot `pot` with `amount` wei of `kind` ("send" | "eth"). */
export async function lockStake({ pot, kind, amount }) {
  const [state, world] = await Promise.all([getJson("/api/state"), getJson("/api/world")]);
  const me = state.accounts?.[0], diamond = world?.diamond;
  if (!me || /^0x0{40}$/i.test(me)) throw Object.assign(new Error(`${SIGN_UP} first: stakes are locked in by a Send ID.`), { userFacing: true });
  if (!diamond) throw Object.assign(new Error("The practice world isn't up just now: try again in a minute."), { userFacing: true });
  const wei = BigInt(amount);
  if (kind === "send") {
    const inLedger = (await view(diamond, I, "balanceOf", [me, 2]))[0];
    if (inLedger < wei) {
      // what's missing, grossed up for $SEND's own transfer fee (the ledger credits what arrives)
      const short = wei - inLedger;
      const [, got] = await view(diamond, I, "ledgerDepositSendPreview", [me, short]);
      const need = got > 0n && got < short ? (short * short + got - 1n) / got : short;
      const [token] = await view(diamond, I, "ledgerSendToken", []);
      const inWallet = (await view(token, ERC20, "balanceOf", [me]))[0];
      if (inWallet < need) throw Object.assign(new Error(`Not enough practice $SEND: the stake needs ${fmt(wei)} and you have ${fmt(inLedger + inWallet)}. The faucet in the Universe's wallet panel tops you up.`), { userFacing: true });
      await sendTx(me, token, ERC20.encodeFunctionData("approve", [diamond, need]));
      await sendTx(me, diamond, I.encodeFunctionData("ledgerDepositSend", [need]));
    }
    return { hash: await sendTx(me, diamond, I.encodeFunctionData("stakesLock", [pot])) };
  }
  return { hash: await sendTx(me, diamond, I.encodeFunctionData("stakesLock", [pot]), wei) };
}

/** 100000000000000000000 → "100"; 10000000000000000 → "0.01". */
export function fmt(wei) {
  const v = BigInt(wei), whole = v / 10n ** 18n, frac = (v % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "").slice(0, 6);
  return `${whole.toLocaleString("en-US")}${frac ? "." + frac : ""}`;
}
