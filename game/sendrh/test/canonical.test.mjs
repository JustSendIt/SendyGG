/**
 * Round 4 of the a00ccec check, the owner's decision (a) on T1/T2/G2: calldata the server reads must be exactly the
 * standard ABI encoding of its arguments (sendrh/canonical.mjs), because the chain's decoder is looser than ethers'
 * strict one. And the published-key refusal (sendrh/signed.mjs heldRefusal) fails closed on calldata it can't read
 * (T1). The same rule on the gate's paths: game/gate/test/gate.test.mjs; on the relay: relay.test.mjs; on the real
 * diamond (which runs the stripped encoding): test/practice-server.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, TypedDataEncoder, Wallet, getAddress } from "ethers";
import { NON_CANONICAL, nonCanonical, nonCanonicalWords } from "../canonical.mjs";
import { heldRefusal } from "../signed.mjs";

const I = new Interface([
  "function rhLinkWallet((address wallet, uint256 deadline, bytes signature) consent)",
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhSetHandle(string handle)",
  "function flags(bool on, uint32 n, address who)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhConsentNonce(address wallet) view returns (uint256)",
  "function rhLinkDigest(uint256 account, address wallet, uint256 nonce, uint256 deadline) view returns (bytes32)",
]);
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const words = (data) => data.slice(10).match(/.{64}/g);
const DOMAIN = { name: "SendRH", version: "1", chainId: 31337, verifyingContract: getAddress("0x" + "d1".padStart(40, "0")) };
const RH_LINK = { RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };

test("canonical calldata (round 4, T1): the standard encoding passes; dropped padding, bytes after the arguments, offsets out of order or shared, and dirty bits are refused", async () => {
  const held = Wallet.createRandom();
  const consent = { wallet: held.address, deadline: 2_000_000_000n, signature: await held.signTypedData(DOMAIN, RH_LINK, { account: 7n, wallet: held.address, nonce: 0n, deadline: 2_000_000_000n }) };
  const link = I.encodeFunctionData("rhLinkWallet", [consent]);
  assert.equal(nonCanonical(I, link), null, "ethers' encoding is canonical");
  assert.equal(nonCanonical(I, "0x"), null, "no calldata: a plain transfer");
  // T1's encoding: the 65-byte signature's 31 bytes of padding dropped (Solidity reads it; ethers' strict reader doesn't)
  const stripped = link.slice(0, link.length - 62);
  assert.equal((stripped.length - 2) / 2, 229);
  let r = nonCanonical(I, stripped);
  assert.equal(r.fn, "rhLinkWallet");
  assert.match(r.why, /doesn't decode strictly as rhLinkWallet\(\(address,uint256,bytes\)\)/);
  assert.match(nonCanonicalWords(r), /isn't the standard ABI encoding/);
  assert.equal(NON_CANONICAL, "NonCanonical");
  // bytes after the arguments (Solidity ignores them; so does ethers' decoder)
  assert.match(nonCanonical(I, link + "00").why, /1 bytes after the arguments/);
  assert.match(nonCanonical(I, link + "ab".repeat(32)).why, /32 bytes after the arguments/);
  // rhJoin("bob", 3, "0x"): its two tails swapped (the invite's empty bytes first), the offsets out of order
  const join = I.encodeFunctionData("rhJoin", ["bob", 3, "0x"]);
  const w = words(join); // [0x60, 3, 0xa0, len 3, "bob", len 0]
  const swapped = join.slice(0, 10) + [word(0x80), w[1], word(0x60), word(0), w[3], w[4]].join("");
  assert.deepEqual([...I.decodeFunctionData("rhJoin", swapped)], ["bob", 3n, "0x"], "it decodes to the same values...");
  assert.match(nonCanonical(I, swapped).why, /byte 35 differs/, "...but isn't laid out as the standard encoding");
  // both offsets pointing at one tail (the handle's bytes read as the invite too)
  const shared = join.slice(0, 10) + [word(0x60), w[1], word(0x60), w[3], w[4]].join("");
  assert.equal(nonCanonical(I, shared).fn, "rhJoin");
  // dirty bits: a bool of 2, a uint32 with high bits, an address with bits above its 20 bytes
  const f = I.encodeFunctionData("flags", [true, 7, held.address]);
  const fw = words(f);
  assert.equal(nonCanonical(I, f), null);
  assert.ok(nonCanonical(I, f.slice(0, 10) + [word(2), fw[1], fw[2]].join("")), "bool 2");
  assert.ok(nonCanonical(I, f.slice(0, 10) + [fw[0], "ff" + fw[1].slice(2), fw[2]].join("")), "uint32 with high bits");
  assert.ok(nonCanonical(I, f.slice(0, 10) + [fw[0], fw[1], "01" + fw[2].slice(2)].join("")), "address with high bits");
  // a string with its padding dropped, padding that isn't zero, a selector the ABI doesn't have, half a selector
  const handle = I.encodeFunctionData("rhSetHandle", ["bob"]);
  assert.match(nonCanonical(I, handle.slice(0, -58)).why, /doesn't decode strictly/);
  assert.ok(nonCanonical(I, handle.slice(0, -2) + "01"), "non-zero padding");
  assert.match(nonCanonical(I, "0xdeadbeef").why, /no function the game knows has selector 0xdeadbeef/);
  assert.match(nonCanonical(I, "0x1234").why, /shorter than a function selector/);
  assert.match(nonCanonical(I, "0x123").why, /not whole bytes/);
});

test("published keys (round 4, T1): heldRefusal refuses a signed call it can't decode strictly, instead of finding nothing to refuse", async () => {
  const held = Wallet.createRandom();
  const deadline = 2_000_000_000n;
  const signature = await held.signTypedData(DOMAIN, RH_LINK, { account: 7n, wallet: held.address, nonce: 0n, deadline });
  const link = I.encodeFunctionData("rhLinkWallet", [{ wallet: held.address, deadline, signature }]);
  const call = async (data) => {
    const p = I.parseTransaction({ data });
    if (p.name === "rhAccountOf") return I.encodeFunctionResult("rhAccountOf", [7n]);
    if (p.name === "rhConsentNonce") return I.encodeFunctionResult("rhConsentNonce", [0n]);
    if (p.name === "rhLinkDigest") return TypedDataEncoder.hash(DOMAIN, RH_LINK, { account: p.args[0], wallet: p.args[1], nonce: p.args[2], deadline: p.args[3] });
    throw new Error(`no ${p.name}`);
  };
  const opts = { held: (a) => a.toLowerCase() === held.address.toLowerCase(), call };
  const me = Wallet.createRandom().address;
  // the standard encoding: the signer is read and refused, as in R1
  let r = await heldRefusal(link, me, opts);
  assert.equal(r.address, held.address.toLowerCase());
  // the same consent with the signature's padding dropped: before round 4 this found "nothing to refuse"
  r = await heldRefusal(link.slice(0, link.length - 62), me, opts);
  assert.ok(r, "refused");
  assert.equal(r.fn, "rhLinkWallet");
  assert.equal(r.address, null);
  assert.match(r.why, /doesn't decode strictly/);
  // a call that carries no signature and names no wallet stays none of its business
  assert.equal(await heldRefusal(I.encodeFunctionData("rhSetHandle", ["bob"]), me, opts), null);
});
