/**
 * The diamond's signature entry points, as the game server sees them (R1 of the c0b2dc9 check, the owner's decision:
 * "Treat this as one class, not one function"). The practice chain's own accounts (the deployer, the cast 1-7, the
 * spare 8, the operator 9 and the rest of Hardhat's 20) come from a published test mnemonic, so anyone can sign as
 * them; on the public practice world no visitor move may carry a signature they made, nor name one of them as a
 * wallet to link. game/PUBLIC.md "Signatures the chain checks" lists every entry point and what refuses each.
 *
 * On-chain, every signature the world checks goes through LibRhAccounts (contracts/sendrh/libraries/LibRhAccounts.sol):
 *   - a wallet's EIP-712 consent RhLink(account, wallet, nonce, deadline) (RhAccountsRules.useConsent ->
 *     LibRhAccounts.isValidSignature: ecrecover, or ERC-1271 for a contract wallet): rhLinkWallet, rhVouchLink, rhVouch;
 *   - an invite code key's EIP-712 RhInvite(redeemer) (LibRhAccounts.recover): rhJoin, rhVouch.
 * The offer doors name a wallet without a signature (the wallet accepts by sending rhLinkAccept itself): rhLinkOffer,
 * rhVouchOffer. Nothing else in contracts/ verifies a signature (no permit on $SEND or any token, no meta-transaction:
 * rhRelay is the operator's own call, its account read from the server's session).
 *
 * `signedParts(data, sender, call)` decodes one of those calls and answers { fn, wallets, signers }: the wallets it
 * names and the addresses its signatures recover to, over the chain's own digests (rhLinkDigest at the wallet's current
 * consent nonce, rhInviteDigest of the redeemer), read with `call` (an eth_call of the diamond).
 */
import { Interface, getAddress, recoverAddress } from "ethers";

const CONSENT = "(address wallet, uint256 deadline, bytes signature)";
/** The calls that carry a signature the chain checks, or name a wallet to link (the relay never sends them). */
export const SIGNED = new Interface([
  `function rhLinkWallet(${CONSENT} consent)`,
  `function rhVouchLink(uint256 account, ${CONSENT} consent)`,
  `function rhVouch(string handle, uint32 flags, bytes invite, ${CONSENT} consent) returns (uint256)`,
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhLinkOffer(address wallet)",
  "function rhVouchOffer(uint256 account, address wallet)",
  "function rhLinkAccept(uint256 account)",
]);
/** Their canonical signatures (relay.mjs refuses them by selector, whatever the chain's relayable list says). */
export const SIGNED_CALLS = [];
SIGNED.forEachFunction((f) => SIGNED_CALLS.push(f.format("sighash")));
export const SIGNED_SELECTORS = new Map();
SIGNED.forEachFunction((f) => SIGNED_SELECTORS.set(f.selector, f.name));

const VIEWS = new Interface([
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhConsentNonce(address wallet) view returns (uint256)",
  "function rhLinkDigest(uint256 account, address wallet, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function rhInviteDigest(address redeemer) view returns (bytes32)",
]);
const ZERO = "0x0000000000000000000000000000000000000000";
const lc = (a) => String(a ?? "").toLowerCase();

/** The address a 65-byte signature over `digest` recovers to (lower case), or null (malformed, or no digest). */
function recovered(digest, sig) {
  try {
    if (!digest || !/^0x[0-9a-fA-F]{130}$/.test(String(sig))) return null;
    return lc(recoverAddress(digest, sig));
  } catch {
    return null;
  }
}

/**
 * @param data    the call's calldata (to the diamond)
 * @param sender  who sends it (the visitor's practice account, a cast wallet, or the operator for a vouch)
 * @param call    (data) => Promise<hex>: an eth_call of the diamond; a view it can't read leaves that signer out
 * @returns null when `data` is none of SIGNED's calls, else { fn, wallets: [lc], signers: [lc] }
 */
export async function signedParts(data, sender, call) {
  const fn = SIGNED_SELECTORS.get(String(data ?? "").slice(0, 10).toLowerCase());
  if (!fn) return null;
  let p;
  try {
    p = SIGNED.decodeFunctionData(fn, data);
  } catch {
    // T1 (a00ccec check): Solidity's decoder is looser than ethers' strict one (no padding asked for, offsets followed as
    // given), so calldata ethers can't read may still run on-chain: heldRefusal refuses it (fail closed)
    return { fn, wallets: [], signers: [], undecoded: true };
  }
  const view = async (name, args) => {
    try {
      return VIEWS.decodeFunctionResult(name, await call(VIEWS.encodeFunctionData(name, args)))[0];
    } catch {
      return null;
    }
  };
  const wallets = [];
  const signers = [];
  const consent = async (account, c) => {
    const wallet = getAddress(c.wallet);
    if (wallet === ZERO) return;
    wallets.push(lc(wallet));
    const id = account ?? (await view("rhAccountOf", [getAddress(sender)]));
    const nonce = await view("rhConsentNonce", [wallet]);
    if (id === null || nonce === null) return;
    const s = recovered(await view("rhLinkDigest", [id, wallet, nonce, c.deadline]), c.signature);
    if (s) signers.push(s);
  };
  const invite = async (sig) => {
    if (!sig || sig === "0x") return;
    const s = recovered(await view("rhInviteDigest", [getAddress(sender)]), sig);
    if (s) signers.push(s);
  };
  if (fn === "rhLinkWallet") await consent(null, p.consent);
  else if (fn === "rhVouchLink") await consent(p.account, p.consent);
  else if (fn === "rhVouch") await invite(p.invite), await consent(0n, p.consent);
  else if (fn === "rhJoin") await invite(p.invite);
  else if (fn === "rhLinkOffer" || fn === "rhVouchOffer") wallets.push(lc(p.wallet));
  else if (fn === "rhLinkAccept") wallets.push(lc(sender)); // the sender is the wallet that joins
  return { fn, wallets, signers };
}

export const HELD_WORDS =
  "one of the practice chain's own accounts (the game's deployer, its cast or its operator) is in that move: their keys are published, so anyone can sign as them, and on the public game no Send ID may take one in or carry its signature";

export const UNREAD_WORDS =
  "its calldata doesn't decode strictly, so the game can't read which wallets it names or who signed it (the chain's own decoder is looser and would run it): send it as the game's page or ethers encodes it";

/**
 * Why a move must be refused on the public practice world, or null: a wallet it names, or an address one of its
 * signatures recovers to, is `held` (server.mjs refuseWallet: the practice chain's built-in accounts); or it is one of
 * SIGNED's calls and doesn't decode strictly (T1 of the a00ccec check: fail closed, `address` null).
 */
export async function heldRefusal(data, sender, { held, call }) {
  const parts = await signedParts(data, sender, call);
  if (!parts) return null;
  if (parts.undecoded) return { fn: parts.fn, address: null, why: `${parts.fn}: ${UNREAD_WORDS}` };
  const hit = [...parts.wallets, ...parts.signers].find((a) => held(a));
  return hit ? { fn: parts.fn, address: hit, why: `${parts.fn}: ${HELD_WORDS}` } : null;
}

/**
 * The two unlink doors and the primary door (round 6, the coordinator's decision 3 on V6; S2 of round 6's review):
 * rhSetPrimary(wallet), the primary's; rhUnlinkWallet(wallet), a Send ID's own vouching
 * wallet's, and rhVouchUnlink(account, wallet), the operator's for an email account. Unlinking one of the practice
 * chain's own accounts from the Send ID that holds it (a link made before the rule reached that world: U12) would free
 * a wallet whose key is published, which anyone could then link into theirs. They aren't SIGNED's calls (the relay
 * never carries them: none is relayable), so they are read here, apart.
 */
export const UNLINKS = new Interface([
  "function rhUnlinkWallet(address wallet)",
  "function rhVouchUnlink(uint256 account, address wallet)",
  // S2 of round 6's review: nor made a Send ID's primary (the first step of whittling a visitor's Send ID down to it)
  "function rhSetPrimary(address wallet)",
]);
const UNLINK_SELECTORS = new Map();
UNLINKS.forEachFunction((f) => UNLINK_SELECTORS.set(f.selector, f.name));

export const HELD_UNLINK_WORDS =
  "that wallet is one of the practice chain's own accounts (the game's deployer, its cast or its operator): their keys are published, so on the public game it stays in the Send ID that holds it, where nobody else can link it";
export const HELD_PRIMARY_WORDS =
  "that wallet is one of the practice chain's own accounts (the game's deployer, its cast or its operator): their keys are published, so on the public game it is never made a Send ID's primary wallet";

/**
 * Why an unlink must be refused on the public practice world, or null: it names a `held` wallet. Calldata that doesn't
 * decode strictly is left to the canonical rule (gate/index.mjs canonicalCall runs first).
 */
export function heldUnlinkRefusal(data, { held }) {
  const fn = UNLINK_SELECTORS.get(String(data ?? "").slice(0, 10).toLowerCase());
  if (!fn) return null;
  let p;
  try {
    p = UNLINKS.decodeFunctionData(fn, data);
  } catch {
    return { fn, address: null, why: `${fn}: ${UNREAD_WORDS}` };
  }
  return held(lc(p.wallet)) ? { fn, address: lc(p.wallet), why: `${fn}: ${fn === "rhSetPrimary" ? HELD_PRIMARY_WORDS : HELD_UNLINK_WORDS}` } : null;
}
