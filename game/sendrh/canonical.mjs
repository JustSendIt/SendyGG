/**
 * Canonical calldata (round 4 of the a00ccec check, T1/T7/G2, the owner's decision (a): "On the public practice world,
 * refuse any visitor move to the diamond whose calldata doesn't decode strictly AND re-encode to the identical bytes.
 * This applies to every function, not only the signed ones").
 *
 * The server reads a move's arguments with ethers (the published-key refusal, sendrh/signed.mjs; the SendRH.com name
 * rule, gate/sendrh-connect.mjs; the cast's guard, gate/cast.mjs). Solidity's decoder is looser than ethers' strict
 * one: it never asks for a dynamic value's padding, ignores bytes after the last argument and follows whatever offsets
 * the head gives. Calldata ethers could not read used to pass those checks as "nothing to refuse" while the chain ran
 * it (T1: an rhLinkWallet with the signature's 31 bytes of padding dropped linked a published wallet). A call is
 * canonical when it is exactly the standard ABI encoding of the values it decodes to, so the server and the chain
 * read the same arguments:
 *
 *   - empty calldata ("0x": the diamond's receive(), a plain transfer) is canonical;
 *   - otherwise the first 4 bytes are a selector the ABI knows, the rest decodes with ethers' strict reader (every
 *     head word and every dynamic tail in bounds, with its padding), and encoding the decoded values again gives the
 *     very same bytes: the head in declaration order, each dynamic value's offset pointing just past the one before
 *     it, every word's unused bits zero (addresses, uintN/intN under 256 sign-extended, bool 0 or 1, bytesN padded
 *     with zeros on the right), each bytes/string length exact and padded with zeros to a 32-byte boundary, strings
 *     valid UTF-8, and nothing after the last tail.
 *
 * Anything else (padding dropped, bytes added at the end, offsets out of order or shared, dirty bits, a selector the
 * world doesn't serve) is refused before anything is estimated. ethers, which the game's page and every server door
 * use, only ever writes canonical calldata.
 */

/** The refusal's name (gate/index.mjs RpcRefusal data.refusal.name, relay.mjs `nonCanonical: true`). */
export const NON_CANONICAL = "NonCanonical";

const short = (e) => String(e?.shortMessage ?? e?.message ?? e).split("\n")[0].slice(0, 160);

/** Where `got` first differs from `want` (both lower-case hex with 0x), in words a player can act on. */
function difference(got, want) {
  if (got.length > want.length && got.startsWith(want)) return `${(got.length - want.length) / 2} bytes after the arguments`;
  let i = 2;
  while (i < got.length && i < want.length && got[i] === want[i]) i++;
  const at = Math.floor((i - 2) / 2);
  return got.length === want.length
    ? `byte ${at} differs from the standard encoding (an offset out of order, a value with unused bits set, or padding that isn't zero)`
    : `laid out differently from the standard encoding from byte ${at} on (${(got.length - 2) / 2} bytes, the standard is ${(want.length - 2) / 2})`;
}

/**
 * Why `data` is not canonical calldata for a contract with `iface`'s functions, or null when it is.
 * @param iface an ethers Interface (the diamond's functions: every facet of lib/world.json, or SendRH's ABI)
 * @param data  the calldata, hex
 * @returns null | { fn: string|null, why: string }
 */
export function nonCanonical(iface, data) {
  const d = String(data ?? "").toLowerCase();
  if (!/^0x([0-9a-f]{2})*$/.test(d)) return { fn: null, why: "the calldata is not whole bytes of hex" };
  if (d === "0x") return null;
  if (d.length < 10) return { fn: null, why: "the calldata is shorter than a function selector" };
  let f = null;
  try {
    f = iface.getFunction(d.slice(0, 10));
  } catch {}
  if (!f) return { fn: null, why: `no function the game knows has selector ${d.slice(0, 10)}` };
  let args;
  try {
    args = iface.decodeFunctionData(f, d);
  } catch (e) {
    return { fn: f.name, why: `it doesn't decode strictly as ${f.format("sighash")} (${short(e)})` };
  }
  let again;
  try {
    again = iface.encodeFunctionData(f, args).toLowerCase();
  } catch (e) {
    return { fn: f.name, why: `its arguments don't encode again (${short(e)})` };
  }
  return again === d ? null : { fn: f.name, why: difference(d, again) };
}

/** The refusal's words. */
export const nonCanonicalWords = (r) =>
  `${r.fn ?? "that call"}: its calldata isn't the standard ABI encoding of its arguments (${r.why}). The game takes only calldata that reads back byte for byte: send it as the game's page or ethers encodes it`;
