/**
 * SendRH server: the SendRH modules' ABI, merged into one ethers Interface, read
 * from the build (artifacts/contracts/sendrh/** and the season module's
 * artifacts/contracts/seasons/**, whose claims and equips are relayed too, AirDrop Parties'
 * artifacts/contracts/party/**, whose drops the world credits, the Sendlings group's
 * artifacts/contracts/sendlings/**, whose relayable moves the relay sends and whose boxes, eggs and draws the
 * keeper settles (game/meta/sendlings.mjs), Bazaar Offers' artifacts/contracts/frontier/Offers*, whose
 * refusals the page shows by name, and the Kingdom Realm's artifacts/contracts/realm/**, whose moves the relay
 * sends and whose loot the operator grants: game/meta/realm.mjs, and the Sendlands' artifacts/contracts/citadel/**, whose
 * deposits and barters the relay sends and whose banks, XP and quests the operator records: game/meta/citadel.mjs, and
 * Sports Stakes' artifacts/contracts/sports/**, whose pots the operator opens, starts and settles: game/meta/sports.mjs) and
 * from the world's SendRH facets. Re-read when the build changes, so the
 * server follows the contracts as they land without a restart. The order matters (ABI_SOURCES): a signature
 * two places declare (Season Hall's calendar, which the Rally reads through an interface of its own) keeps the
 * first one's names.
 *
 * Everything generic in game/sendrh/ (the relay, refusal decoding, the indexer)
 * works from this ABI by name; only game/sendrh/glue.mjs knows which names.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Fragment, Interface, id as topicOf } from "ethers";

/** Errors every refusal may carry besides the modules' own: the diamond's and Solidity's. */
const BASE_ABI = [
  "error Error(string)",
  "error Panic(uint256)",
  "error FunctionNotFound(bytes4 selector)",
];

function walk(dir, out = [], only = null) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (only && !only.test(e.name)) continue; // a source file's folder (OffersFacet.sol/)
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json")) out.push(p);
  }
  return out;
}

/**
 * Where the server's ABI comes from under artifacts/contracts/, in merge order: [folder, which of its source files'
 * folders (null: all), fresh]. Send Frontier has many modules; only Bazaar Offers' are the server's. `fresh`: modules
 * the worlds get with the same release that taught the server their events (the Sendlings group and Bazaar Offers,
 * cut in by PRACTICE_UPGRADE), so none of their events can lie behind the log walker's cursor: the walker learns
 * their topics without reading every block again from the start (S12 of the 78d93b3 audit: a replay re-rang cleared
 * bells and dropped post alerts). One exception, covered: a rollback after the module was cut in starts an older
 * server whose walk lacks them, so the walker keeps a walked-to mark per fresh topic and the next build that knows the
 * topic reads that gap for it alone (indexer.mjs, U18). Their own keeper walks its events itself (game/meta/sendlings.mjs).
 */
export const ABI_SOURCES = [
  ["sendrh", null, false],
  ["seasons", null, false],
  ["party", null, false],
  ["sendlings", null, true],
  ["frontier", /^(Offers\w*|LibFrOffers)\.sol$/, true],
  ["realm", null, true],
  ["citadel", null, true],
  ["sports", null, true],
];

/**
 * Events an older (not fresh) source declares for the first time, with the same release that cuts their only emitter
 * in: a function a module the worlds already have gains through lib/replace.json's Replace+Add cut. Nothing can have
 * emitted one before the build that knows it ran, so none can lie behind the log walker's cursor either: the walker
 * learns them as fresh, without reading every block again from the start (which re-rings cleared bells; update-live's
 * rehearsal refuses it), and the walked-to mark per fresh topic covers a rollback's older server (U18). A signature
 * belongs here only while no world could have run its emitter before the release that adds it.
 */
export const FRESH_EVENTS = [
  "RhHouseSet(uint256,bool)", // RhPointsFacet.rhSetHouse, added by house-2026-11/RhPointsFacet (round 5, U14)
  "SeasonPiecesSet(uint256,uint256,uint16[6])", // SeasonsAdminFacet.seasonSetPieces, added by season-pieces-2026-11/SeasonsAdminFacet
  "SeasonPieceDelivered(uint256,uint256,uint256,address)", // SeasonsFacet's piece claims, added by season-pieces-2026-11/SeasonsFacet
  "PartyStartFeePaid(uint256,address,uint256,uint256)", // PartyFacet.partyStart's fee, added by audit-2026-12/PartyFacet
  "FeeCollected(uint256,bytes32,address,address,uint256)", // the same fee through LibFees, whose only caller yet is PartyFacet
  "PartyStartFeeSet(uint256)", // PartyAdminFacet.partySetStartFeeBps, added by audit-2026-12/PartyAdminFacet
  "SeasonServerCredited(uint256,uint256,bytes32,uint256,uint256)", // SeasonServerCreditFacet.seasonServerCredit, a new module (seasonServerCredit) in the seasons folder
  "SeasonServerCreditCapSet(uint256)", // SeasonServerCreditFacet.seasonSetServerCreditCap, the same module
];

/** The build's ABI files the server reads, in merge order. */
export function abiFiles(artifactsDir, { fresh } = {}) {
  return ABI_SOURCES.filter(([, , f]) => fresh === undefined || f === fresh).flatMap(([d, only]) => walk(path.join(artifactsDir, "contracts", d), [], only));
}

/** The topic0s only fresh sources declare (an event an older source declares too is not fresh). */
export function freshTopicsOf(abisOld, abisFresh) {
  const topics = (abis) => {
    const t = new Set();
    new Interface(mergeAbis(abis)).forEachEvent((e) => t.add(e.topicHash));
    return t;
  };
  const old = topics(abisOld);
  return [...topics(abisFresh)].filter((t) => !old.has(t));
}

/** Merges ABIs, dropping repeats (the same event or error compiled into several facets). */
export function mergeAbis(abis) {
  const seen = new Map();
  for (const abi of abis) {
    for (const item of abi ?? []) {
      let f;
      try {
        f = Fragment.from(item);
      } catch {
        continue;
      }
      if (f.type === "constructor" || f.type === "fallback" || f.type === "receive") continue;
      const key = `${f.type}:${f.format("sighash")}`;
      if (!seen.has(key)) seen.set(key, f);
    }
  }
  for (const s of BASE_ABI) {
    const f = Fragment.from(s);
    const key = `${f.type}:${f.format("sighash")}`;
    if (!seen.has(key) && !(f.name === "Error" || f.name === "Panic")) seen.set(key, f);
  }
  return [...seen.values()];
}

/**
 * An ABI source: `current()` answers the merged Interface, re-reading the build at
 * most every `checkMs` when its files changed. `extra()` may add ABIs (the world's
 * SendRH facets from the game's artifact list).
 */
export function abiSource({ artifactsDir, extra = async () => [], checkMs = 5000 } = {}) {
  let iface = new Interface(mergeAbis([]));
  let fresh = [];
  let stamp = "";
  let checked = 0;
  let loading = null;

  async function reload() {
    const files = artifactsDir ? abiFiles(artifactsDir) : [];
    const s = files.map((f) => `${f}:${statSync(f).mtimeMs}`).join("|");
    const more = await extra().catch(() => []);
    const s2 = s + "#" + more.length;
    if (s2 === stamp) return iface;
    const abis = [];
    const freshFiles = new Set(artifactsDir ? abiFiles(artifactsDir, { fresh: true }) : []);
    const [oldAbis, freshAbis] = [[], []];
    for (const f of files) {
      try {
        const j = JSON.parse(readFileSync(f, "utf8"));
        if (!Array.isArray(j.abi)) continue;
        abis.push(j.abi);
        (freshFiles.has(f) ? freshAbis : oldAbis).push(j.abi);
      } catch {} // a file being written by a compile: next time
    }
    iface = new Interface(mergeAbis([...abis, ...more]));
    fresh = freshTopicsOf([...oldAbis, ...more], freshAbis);
    const late = new Set(FRESH_EVENTS.map((sig) => topicOf(sig)));
    iface.forEachEvent((e) => late.has(e.topicHash) && !fresh.includes(e.topicHash) && fresh.push(e.topicHash));
    stamp = s2;
    return iface;
  }

  return {
    async current() {
      if (Date.now() - checked < checkMs) return iface;
      checked = Date.now();
      loading ??= reload().finally(() => (loading = null));
      return loading;
    },
    /** For tests and the stub chain: a fixed ABI. */
    now: () => iface,
    /** The topic0s of the fresh sources' events (ABI_SOURCES) and of FRESH_EVENTS, as last read. */
    fresh: () => fresh,
  };
}

/** A fixed ABI source (tests). */
export function fixedAbi(abi) {
  const iface = new Interface(mergeAbis([abi]));
  return { current: async () => iface, now: () => iface };
}

const show = (v) => (typeof v === "bigint" ? v.toString() : Array.isArray(v) ? `[${v.map(show).join(", ")}]` : String(v));

/** The revert data an RPC error carries, wherever the node put it. */
export function revertData(err) {
  for (const d of [err?.data, err?.data?.data, err?.error?.data, err?.info?.error?.data, err?.data?.originalError?.data]) {
    if (typeof d === "string" && /^0x[0-9a-fA-F]*$/.test(d)) return d;
    if (d && typeof d.data === "string" && /^0x/.test(d.data)) return d.data;
  }
  return undefined;
}

const when = (s) => new Date(Number(s) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
/**
 * Refusals in words, by error name (the args as decodeRevert shows them). A worded refusal's `message` is the
 * sentence and its `call` the error itself; any other keeps `Name(args)` as its message.
 */
export const WORDS = {
  RhTokenNotListed: (a) => `That token (${a.token}) is not on SendRH's list of tokens yet, so it can't be called, Sent It on or given a community. A curator (the owner or a moderator) lists tokens.`,
  RhTokenIsQuote: (a) => `That token (${a.token}) is a quote asset, the kind a pair prices other tokens in (WETH, a stablecoin): it can't be listed or have a community of its own.`,
  RhNotCurator: () => "Only a curator (the diamond's owner or a moderator) may list or unlist tokens.",
  RhRocketOperatorBehind: (a) => `Rocket Run is paused for a moment: the game server is late revealing flight #${a.flightId} (overdue since ${when(a.overdueAt)}). Launches open again as soon as it is revealed, or claimed after its deadline.`,
  RhRocketStillInAir: (a) => `Your last flight (#${a.flightId}) is still in the air: launch again once it has landed.`,
  RhRelayOptedOut: (a) => `Send ID #${a.account} has relayed moves turned off, so the game server won't send them: sign this move in your own wallet, or turn relaying back on (rhSetRelayOptIn) from one of your wallets.`,
  RhRelayAlwaysOn: (a) => `Send ID #${a.account} is an email account: the game server is its way in, so relaying can't be turned off for it.`,
  RhWeekSettleClosed: (a) => `Biggest Sender week ${a.week} can no longer be settled: a week settles only during the week after it ends (closed ${when(a.closedAt)}).`,
  RhCallsBadHoldFloors: () => "Those hold floors don't work: the funded minimum must be above zero and no more than the crew minimum.",
};

/**
 * Decodes a refusal: the module's custom error by name with its arguments, a
 * require message, or a panic. `message` is a readable line for the player.
 */
export function decodeRevert(iface, data, fallback = "the chain refused it") {
  if (!data || data === "0x") return { name: null, args: {}, message: fallback };
  const sel = data.slice(0, 10).toLowerCase();
  try {
    if (sel === "0x08c379a0") {
      const [reason] = iface.getAbiCoder().decode(["string"], "0x" + data.slice(10));
      return { name: "Error", args: { reason }, message: reason };
    }
    if (sel === "0x4e487b71") {
      const [code] = iface.getAbiCoder().decode(["uint256"], "0x" + data.slice(10));
      return { name: "Panic", args: { code: code.toString() }, message: `panic 0x${code.toString(16)}` };
    }
    const e = iface.parseError(data);
    if (e) {
      const args = {};
      e.fragment.inputs.forEach((p, i) => (args[p.name || String(i)] = show(e.args[i])));
      const list = e.fragment.inputs.map((p, i) => `${p.name ? p.name + " " : ""}${show(e.args[i])}`).join(", ");
      const call = `${e.name}(${list})`;
      let words = null;
      try {
        words = WORDS[e.name]?.(args) ?? null;
      } catch {}
      return { name: e.name, args, selector: sel, message: words ?? call, ...(words ? { call } : {}) };
    }
  } catch {}
  return { name: null, args: {}, selector: sel, message: `${fallback} (${sel})` };
}

/** A decoded log as plain values: { name, args: {name: value}, list: [...] } or null. */
export function parseLog(iface, log) {
  let p;
  try {
    p = iface.parseLog({ topics: log.topics, data: log.data });
  } catch {
    return null;
  }
  if (!p) return null;
  const args = {};
  p.fragment.inputs.forEach((input, i) => (args[input.name || String(i)] = p.args[i]));
  return { name: p.name, signature: p.signature, args, list: [...p.args] };
}
