/**
 * Sendy's Universe: what the world reads from the chain about a Send ID, cached.
 *
 *   standing(account)    { readOnly, banned, known }: rhAccountStanding (or rhIsActive); 60 s
 *   name(account)        "@handle" or "Send ID #n" (glue.nameOf); 5 min
 *   power(account)       { points, level }: the chain's XP counter from rhPoints (or rhPointsOf + rhLevelForXp); 30 s
 *                        (the world shows the Sendy Universe level of game/meta/xp.mjs instead, and Send Power from SendRH.com)
 *   loadouts(accounts)   Map account -> { head, face, back, trail } item ids, one seasonLoadouts call; 30 s.
 *                        The season module is not cut into every world (UNIVERSE.md §5): without its
 *                        selector on the diamond every loadout is {} and the world plays on.
 *   season()             seasonNow() and the caller's XP and items, for the NPCs' tools
 *   isOwnerSession(s, a) the diamond's owner (ERC-173 owner()) is one of the session's wallets
 *
 * The SendRH views go through the net's rhChain (its merged ABI). The season module's ABI comes from
 * the build (artifacts/contracts/seasons/**) when it is there, else the signatures fixed in
 * UNIVERSE.md §5; the owner from the diamond's OwnershipFacet.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Interface, ZeroAddress, id as keccakId } from "ethers";
import { nameOf, walletsOf } from "../sendrh/glue.mjs";

export const FACT_TTL = { standing: 60_000, name: 5 * 60_000, power: 30_000, loadout: 30_000, role: 5 * 60_000, deployed: 60_000 };
export const SLOTS = ["head", "face", "back", "trail"];

/** The season views as UNIVERSE.md §5 names them (the build's own ABI wins when it exists). */
const SEASON_FALLBACK = [
  "function seasonNow() view returns (uint256 season, uint256 week, uint256 start, uint256 end)",
  "function seasonXp(uint256 season, uint256 account) view returns (uint256)",
  "function seasonItemsOf(uint256 account, uint256 season) view returns (uint256[])",
  "function seasonHoldingsOf(uint256 account, uint256 season) view returns (tuple(uint256 itemId, uint256 ledgerId, uint256 inVault, uint256 inWallets, address wallet, bool claimed)[])",
  "function seasonLoadout(uint256 account) view returns (uint256[4])",
  "function seasonLoadouts(uint256[] accounts) view returns (uint256[4][])",
];
const OTHER = new Interface(["function owner() view returns (address)", "function facetAddress(bytes4 selector) view returns (address)"]);
const LOADOUTS_SIG = "seasonLoadouts(uint256[])";

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json")) out.push(p);
  }
  return out;
}

/** The season module's view ABI from the build, re-read when its files change (checked at most every minute). */
export function seasonAbiSource(artifactsDir, clock = Date.now) {
  let iface = new Interface(SEASON_FALLBACK);
  let fromBuild = false;
  let stamp = "";
  let checked = -Infinity;
  const dir = artifactsDir ? path.join(artifactsDir, "contracts", "seasons") : null;
  return () => {
    if (!dir || clock() - checked < 60_000) return { iface, fromBuild };
    checked = clock();
    const files = walk(dir);
    const s = files.map((f) => `${f}:${statSync(f).mtimeMs}`).join("|");
    if (s === stamp) return { iface, fromBuild };
    stamp = s;
    const frags = new Map();
    for (const f of files) {
      try {
        for (const item of JSON.parse(readFileSync(f, "utf8")).abi ?? []) if (item.type === "function" && String(item.name).startsWith("season")) frags.set(item.name, item);
      } catch {} // a file a compile is writing: next time
    }
    if (frags.has("seasonLoadouts")) {
      iface = new Interface([...frags.values()]);
      fromBuild = true;
    }
    return { iface, fromBuild };
  };
}

/** One loadout as the client gets it: item ids per slot (0 = nothing), from a positional or named result. */
export function loadoutOf(v) {
  if (v === null || v === undefined) return {};
  const out = {};
  let named = null;
  try {
    named = typeof v.toObject === "function" ? v.toObject(false) : null;
  } catch {}
  SLOTS.forEach((slot, i) => {
    const key = named && Object.keys(named).find((k) => k.toLowerCase().includes(slot));
    const x = key ? named[key] : v[i];
    if (x !== undefined && x !== null) out[slot] = Number(x);
  });
  return out;
}

/**
 * @param o.chain     the net's rhChain (game/sendrh/chain.mjs)
 * @param o.sessions  the net's SendRH sessions (for the moderator check)
 * @param o.artifactsDir  where the build is (for the season module's ABI)
 */
export function createFacts({ chain, sessions, artifactsDir, clock = Date.now, seasonAbi = seasonAbiSource(artifactsDir, clock) }) {
  const caches = { standing: new Map(), name: new Map(), power: new Map(), loadout: new Map(), role: new Map() };
  let deployedAt = { t: -Infinity, ok: false };
  let ownerAt = { t: -Infinity, v: null };

  async function cached(kind, key, fn, fallback) {
    const c = caches[kind];
    const hit = c.get(key);
    if (hit && clock() - hit.at < FACT_TTL[kind]) return hit.v;
    try {
      const v = await fn();
      c.set(key, { at: clock(), v });
      if (c.size > 5000) c.delete(c.keys().next().value);
      return v;
    } catch {
      return hit ? hit.v : fallback; // the last answer we had, while the chain is unreachable
    }
  }

  async function raw(iface, fn, args = []) {
    const to = await chain.diamond();
    const out = await chain.adapter.rpc("eth_call", [{ to, data: iface.encodeFunctionData(fn, args) }, "latest"]);
    return iface.decodeFunctionResult(fn, out);
  }

  /** Is the season module cut into this world's diamond (ERC-2535 loupe)? Cached a minute. */
  async function seasonsLive() {
    if (clock() - deployedAt.t < FACT_TTL.deployed) return deployedAt.ok;
    let ok = false;
    try {
      const sel = keccakId(LOADOUTS_SIG).slice(0, 10);
      ok = (await raw(OTHER, "facetAddress", [sel]))[0] !== ZeroAddress;
    } catch {}
    deployedAt = { t: clock(), ok };
    return ok;
  }

  const view = (fn, args) => chain.view(fn, args);

  return {
    async standing(account) {
      if (!account) return { readOnly: false, banned: false, known: true };
      return cached(
        "standing",
        account,
        async () => {
          if (chain.has("rhAccountStanding") && (await chain.deployed("rhAccountStanding"))) {
            const v = await view("rhAccountStanding", [account]);
            return { readOnly: !!v.readOnly, banned: !!v.permanent, known: true };
          }
          if (chain.has("rhIsActive") && (await chain.deployed("rhIsActive"))) {
            const active = !!(await view("rhIsActive", [account]));
            return { readOnly: !active, banned: false, known: true };
          }
          return { readOnly: false, banned: false, known: true }; // no standing in this world
        },
        { readOnly: false, banned: false, known: false },
      );
    },
    name(account) {
      return account ? cached("name", account, () => nameOf(chain, account), `Send ID #${account}`) : Promise.resolve("Guest");
    },
    power(account) {
      if (!account) return Promise.resolve(null);
      return cached(
        "power",
        account,
        async () => {
          if (chain.has("rhPoints")) {
            const v = await view("rhPoints", [account]);
            return { points: Number(v.points ?? v[0]), level: Number(v.level ?? v[3]), title: String(v.title ?? v[4] ?? "") };
          }
          if (!chain.has("rhPointsOf")) return null;
          const points = await view("rhPointsOf", [account]);
          const level = chain.has("rhLevelForXp") ? await view("rhLevelForXp", [points]) : 0;
          const title = chain.has("rhTitleForLevel") ? String(await view("rhTitleForLevel", [level]).catch(() => "")) : "";
          return { points: Number(points), level: Number(level), title };
        },
        null,
      );
    },
    /** Loadouts for many accounts in one seasonLoadouts call: Map account -> loadout ({} without the season module). */
    async loadouts(accounts) {
      const want = [...new Set(accounts.filter((a) => a > 0))];
      const out = new Map();
      const stale = [];
      for (const a of want) {
        const hit = caches.loadout.get(a);
        if (hit && clock() - hit.at < FACT_TTL.loadout) out.set(a, hit.v);
        else stale.push(a);
      }
      if (stale.length) {
        let got = null;
        if (await seasonsLive()) {
          const { iface } = seasonAbi();
          try {
            got = (await raw(iface, "seasonLoadouts", [stale]))[0];
          } catch {
            got = null;
          }
        }
        stale.forEach((a, i) => {
          const v = got ? loadoutOf(got[i]) : caches.loadout.get(a)?.v ?? {};
          caches.loadout.set(a, { at: clock(), v });
          out.set(a, v);
        });
      }
      return out;
    },
    /** Drops what is cached about an account (it equipped, or its colours or standing changed). */
    forget(account, kinds = ["loadout", "power", "standing"]) {
      for (const k of kinds) caches[k].delete(account);
    },
    /** The season now and this account's part in it, or { live: false }. */
    async season(account) {
      if (!(await seasonsLive())) return { live: false };
      const { iface } = seasonAbi();
      const now = await raw(iface, "seasonNow");
      const s = { live: true, season: Number(now[0]), week: Number(now[1]), start: Number(now[2]), end: Number(now[3]) };
      if (account) {
        s.xp = await raw(iface, "seasonXp", [s.season, account]).then((r) => Number(r[0])).catch(() => null);
        // items are tradable ledger tokens: "claimed" (once, for good) and "held now" differ after a sale or a purchase
        s.claimed = await raw(iface, "seasonItemsOf", [account, s.season]).then((r) => [...r[0]].map(Number)).catch(() => null);
        s.items = await raw(iface, "seasonHoldingsOf", [account, s.season])
          .then((r) => [...r[0]].filter((h) => h.inVault + h.inWallets > 0n).map((h) => Number(h.itemId)))
          .catch(() => null);
        s.loadout = (await this.loadouts([account])).get(account) ?? {};
      }
      return s;
    },
    seasonsLive,
    async isModerator(s, account) {
      if (!s || s.stale) return false;
      return cached("role", `mod:${s.token}:${account}`, () => sessions.isModeratorSession(s, account), false);
    },
    async isOwnerSession(s, account) {
      if (!s || s.stale) return false;
      if (clock() - ownerAt.t > FACT_TTL.role) {
        try {
          ownerAt = { t: clock(), v: String((await raw(OTHER, "owner"))[0]).toLowerCase() };
        } catch {
          ownerAt = { t: clock(), v: ownerAt.v };
        }
      }
      if (!ownerAt.v) return false;
      // never through a wallet the game itself holds (sessions.roleWallets: the practice chain's published test keys)
      const wallets = sessions?.roleWallets ? await sessions.roleWallets(s, account) : new Set([...(s.wallet ? [s.wallet] : []), ...(account ? await walletsOf(chain, account).catch(() => []) : [])]);
      return wallets.has(ownerAt.v);
    },
    caches,
  };
}
