/**
 * Sendy's Universe: AirDrop Parties (contracts/party/PARTY.md, UNIVERSE.md §4 and §6 "AirDrop Parties"), for
 * one chain. The parties themselves are on the diamond: a host put SEND in, and it split into equal drops. This
 * is the server's half, the one that makes them fall:
 *
 *   - Every few seconds it reads the open parties (`partyOpen`). While one runs, its drops fall one by one, evenly
 *     over the party's time: each from SKY_UP m over a spot where a player recently stood on the ground (a walkable
 *     spot, never the sea or inside a building), or the Launchpad plaza when nobody has walked lately, sinking at
 *     FALL m/s and then resting on the ground until the party's grace runs out. Everyone in the world sees every
 *     drop (guests too), as they see the sky race's ring.
 *   - A drop is picked up by walking over it, as a crystal shard is: the first Send ID whose body's centre comes
 *     within REACH m of it, in the air or on the ground, catches it. Each kept move (the movement world.mjs already
 *     checked and clamped for speed) is checked along its way, and four times a second every Send ID's last kept
 *     spot is too, so standing still where a drop lands catches it. A warp's or a hello's landing never catches
 *     until the next real step, nor does a guest, a read-only Send ID, the host, or a Send ID with its per-player
 *     share of that party. The drop is gone for everyone at once.
 *   - Catches are kept in `party_catches` and credited on-chain by the operator in batches (`partyCollect`, at
 *     most 64 a transaction), so a restart loses none. The chain is the judge: a drop it skips goes back on the
 *     ground for someone else, and the catcher is told why.
 *   - It keeps the price pair observed every 15 minutes while a party is open or a wallet holds SEND (the $10
 *     floor needs a credited hour of prices), and closes a party once its grace is over, so the host's leftover
 *     SEND goes back at once.
 *
 * What it keeps: per catch, the party, the drop, the Send ID and when (no position, no IP). Walked spots live
 * in memory only, for 15 minutes, as positions without who stood there.
 */
import { MIN, fail, ipTag, sendJson } from "../sendrh/util.mjs";
import { settled } from "./travel.mjs";

export const PARTY_SCHEMA = `
-- a drop a Send ID caught: 0 waiting for the chain, 3 sent, 1 credited, 2 refused by the chain
CREATE TABLE IF NOT EXISTS party_catches (party INTEGER NOT NULL, drop_ix INTEGER NOT NULL, account INTEGER NOT NULL, at INTEGER NOT NULL, state INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (party, drop_ix));
CREATE INDEX IF NOT EXISTS party_catches_state ON party_catches(state, party);
CREATE INDEX IF NOT EXISTS party_catches_account ON party_catches(account, party);
`;

export const SKY_UP = 42; // m over the landing spot where a drop appears
export const FALL = 1.5; // m/s: about 28 s from the sky to the ground
export const HOVER = 0.7; // m: a landed drop's centre over the ground
export const BODY = 0.9; // the body's centre over the feet (rings.mjs)
export const REACH = 2.4; // m from the body's center to a drop's centre that catches it
export const MAX_LIVE = 160; // drops in the world at once (falling or on the ground); more wait their turn
export const BATCH = 64; // collections in one partyCollect (LibParty.BATCH_MAX)
export const SPOTS = 400; // walked spots remembered
export const SPOT_MS = 15 * MIN; // how long a walked spot counts
export const SPOT_EVERY = 1500; // ms: at most one spot per player this often
export const OBSERVE_EVERY = 15 * 60; // s of chain time between price observations (rhCalls' OBS_GAP)
export const GROUND_ANIMS = new Set([0, 1, 2, 5, 8]); // idle, walk, run, emote, nitro on foot (world.mjs ANIMS)
// LibParty's skip reasons
export const SKIP = { 1: "taken", 2: "cap", 3: "host", 4: "noAccount", 5: "readOnly" };
const SKIP_WORDS = {
  taken: "someone else's catch reached the chain first",
  cap: "you have your share of this party's drops",
  host: "it's your own party",
  noAccount: "that Send ID isn't on the chain",
  readOnly: "your Send ID is read-only for now",
};
const PRICE_WORDS = {
  0: "priced",
  1: "the owner hasn't named the SEND/WETH price pair yet",
  2: "the SEND/WETH pool hasn't been observed twice yet",
  3: "the pool needs an hour of price readings before the floor can be checked",
  4: "the pool's last price reading is too old: the server reads it every 15 minutes",
  5: "the SEND/WETH pool is below the liquidity floor",
};
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v) => Number(v);
const str = (v) => (typeof v === "bigint" ? v.toString() : String(v ?? "0"));

/** A party as the chain's PartyView gives it, in plain numbers (amounts as decimal strings of wei). */
export function partyOf(v) {
  return {
    id: num(v.id),
    host: num(v.host),
    community: num(v.community),
    funder: String(v.funder),
    total: str(v.total),
    dropAmount: str(v.dropAmount),
    drops: num(v.drops),
    taken: num(v.taken),
    perPlayer: num(v.perPlayer),
    startsAt: num(v.startsAt),
    endsAt: num(v.endsAt),
    closesAt: num(v.closesAt),
    state: num(v.state),
  };
}

/** The squared distance from point q to the segment a→b. */
function segDist2(a, b, q) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len2 = dx * dx + dy * dy + dz * dz;
  let k = 0;
  if (len2 > 0) k = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy + (q[2] - a[2]) * dz) / len2));
  const x = a[0] + dx * k - q[0], y = a[1] + dy * k - q[1], z = a[2] + dz * k - q[2];
  return x * x + y * y + z * z;
}

/**
 * The parties of one chain's world.
 * @param o.db      the net's meta store (store.mjs); party_catches is made here
 * @param o.chain   that net's rhChain (game/sendrh/chain.mjs): view, send (operator), receipt, eventsOf, deployed, now
 * @param o.nameOf  (account) => Promise<string>, for the host's name
 * @param o.plaza   { c: [x, y, z], r }: where drops fall when nobody has walked lately (the Launchpad plaza), or a
 *                  list of them (one a world: the Playground's and Sendy Universe's, meta/worlds.js)
 */
export function createParties({ db, chain, nameOf = async (a) => `Send ID #${a}`, clock = Date.now, random = Math.random, log = () => {}, plaza = { c: [0, 0, -36.5], r: 9 }, usdPerEth = 2700, score = () => 0 }) {
  db.exec(PARTY_SCHEMA);
  const q = {
    add: db.prepare("INSERT INTO party_catches (party, drop_ix, account, at, state) VALUES (?,?,?,?,0) ON CONFLICT DO NOTHING"),
    set: db.prepare("UPDATE party_catches SET state = ? WHERE party = ? AND drop_ix = ?"),
    waiting: db.prepare("SELECT party, drop_ix, account FROM party_catches WHERE state = 0 ORDER BY at LIMIT 512"),
    sent: db.prepare("SELECT party, drop_ix, account FROM party_catches WHERE state = 3"),
    ofParty: db.prepare("SELECT drop_ix, account, state FROM party_catches WHERE party = ? AND state IN (0, 1, 3)"),
    pendingOf: db.prepare("SELECT party, COUNT(*) AS n FROM party_catches WHERE account = ? AND state IN (0, 3) GROUP BY party"),
  };
  let out = { all: () => {}, toAccount: () => {} }; // world.mjs attaches its senders
  let ready = false; // the party module is cut into this world's diamond
  let checkedAt = 0;
  let offset = 0; // chain ms − server ms
  let config = null;
  const parties = new Map(); // id -> { ...party, hostName, spawned: Set, gone: Set (caught here or taken on the chain), counts: Map(account -> n) }
  const live = new Map(); // "party:drop" -> { party, i, p: [x, y0, z], g, born }
  const spots = []; // [{ p, at }] walked spots (no one's name on them)
  let lastObserve = 0;
  let busy = false;
  let polledOnce = false; // the first read after a start finds the open parties: they were announced already
  const standing = new Map(); // player id -> player: Send IDs whose last kept spot the tick checks (standing still on a drop)

  const chainMs = () => clock() + offset;
  const keyOf = (party, i) => `${party}:${i}`;
  /** Where drop `d` is at server time `t`. */
  const posAt = (d, t = clock()) => [d.p[0], Math.max(d.g + HOVER, d.p[1] - (FALL * (t - d.born)) / 1000), d.p[2]];
  const wire = (d, t = clock()) => ({ party: d.party, i: d.i, p: d.p, g: d.g, age: Math.max(0, t - d.born) });
  const runningAt = (pt, ms = chainMs()) => pt.state === 1 && ms >= pt.startsAt * 1000 && ms < pt.closesAt * 1000;
  const publicParty = (pt) => ({ ...partyOf(pt), hostName: pt.hostName, falling: [...live.values()].filter((d) => d.party === pt.id).length });

  // --- where drops land -----------------------------------------------------------------------------
  function walked(pl, p) {
    const t = clock();
    if ((pl.partySpotAt ?? 0) + SPOT_EVERY > t) return;
    pl.partySpotAt = t;
    spots.push({ p: [r2(p[0]), r2(p[1]), r2(p[2])], at: t });
    if (spots.length > SPOTS) spots.splice(0, spots.length - SPOTS);
  }
  function landingSpot() {
    const t = clock();
    while (spots.length && spots[0].at < t - SPOT_MS) spots.shift();
    if (spots.length && random() < 0.75) {
      const s = spots[Math.floor(random() * spots.length)];
      const a = random() * Math.PI * 2, d = random() * 1.2; // a step or so from where someone stood
      return [r2(s.p[0] + Math.cos(a) * d), s.p[1], r2(s.p[2] + Math.sin(a) * d)];
    }
    const pz = Array.isArray(plaza) ? plaza[Math.floor(random() * plaza.length)] : plaza; // (one plaza a world: worlds.js)
    const a = random() * Math.PI * 2, d = 2.5 + random() * (pz.r - 2.5);
    return [r2(pz.c[0] + Math.cos(a) * d), pz.c[1], r2(pz.c[2] + Math.sin(a) * d)];
  }

  // --- the parties, from the chain ------------------------------------------------------------------
  async function isReady() {
    if (Date.now() - checkedAt < 60_000) return ready;
    checkedAt = Date.now();
    try {
      ready = chain.has("partyOpen") && (await chain.deployed("partyOpen"));
    } catch {
      ready = false;
    }
    return ready;
  }

  async function poll() {
    if (!(await isReady())) return;
    const nowS = await chain.now();
    offset = nowS * 1000 - clock();
    config ??= await chain.view("partyConfig").catch(() => null);
    const open = (await chain.view("partyOpen")).map(partyOf);
    const seen = new Set();
    let changed = false;
    for (const v of open) {
      seen.add(v.id);
      let pt = parties.get(v.id);
      if (!pt) {
        pt = { ...v, hostName: await nameOf(v.host).catch(() => `Send ID #${v.host}`), spawned: new Set(), gone: new Set(), counts: new Map() };
        for (const r of q.ofParty.all(v.id)) {
          pt.gone.add(r.drop_ix);
          pt.counts.set(r.account, (pt.counts.get(r.account) ?? 0) + 1);
        }
        const words = await chain.view("partyTaken", [v.id]).catch(() => []);
        words.forEach((w, j) => {
          const b = BigInt(w);
          for (let k = 0; k < 256; k++) if ((b >> BigInt(k)) & 1n) pt.gone.add(j * 256 + k);
        });
        parties.set(v.id, pt);
        changed = true;
        if (polledOnce) out.all({ t: "partyNews", party: publicParty(pt), text: `🎉 ${pt.hostName} started an AirDrop Party: ${pt.drops} drops are falling over the world!` });
      } else {
        if (pt.gone.size < v.taken || pt.state !== v.state) changed = true;
        Object.assign(pt, v);
      }
    }
    for (const id of [...parties.keys()]) {
      if (seen.has(id)) continue;
      parties.delete(id); // closed or cancelled
      for (const [k, d] of live) if (d.party === id) live.delete(k), out.all({ t: "dropGone", party: id, i: d.i, why: "closed" });
      changed = true;
    }
    if (changed) out.all({ t: "parties", parties: [...parties.values()].map(publicParty) });
    polledOnce = true;
  }

  // --- drops falling --------------------------------------------------------------------------------
  /** How many of a party's drops are due to have appeared by chain time `ms`. */
  function due(pt, ms) {
    if (ms < pt.startsAt * 1000) return 0;
    const span = Math.max(1, pt.endsAt - pt.startsAt) * 1000;
    return Math.min(pt.drops, Math.floor(((ms - pt.startsAt * 1000) / span) * pt.drops) + 1);
  }
  function spawnDue() {
    const t = clock(), ms = chainMs();
    for (const pt of parties.values()) {
      if (!runningAt(pt, ms)) continue;
      let budget = 3; // a restart's backlog comes down three a tick, not all at once
      const want = due(pt, ms);
      let accounted = new Set([...pt.spawned, ...pt.gone]).size; // appeared in this process, or caught before it
      for (let i = 0; i < pt.drops && budget > 0 && live.size < MAX_LIVE && accounted < want; i++) {
        if (pt.spawned.has(i) || pt.gone.has(i)) continue;
        const g = landingSpot();
        const d = { party: pt.id, i, p: [g[0], g[1] + SKY_UP, g[2]], g: g[1], born: t };
        pt.spawned.add(i);
        live.set(keyOf(pt.id, i), d);
        out.all({ t: "drop", d: wire(d, t), fall: FALL });
        accounted++;
        budget--;
      }
    }
    // the grace is over: what is still on the ground goes (the host gets it back when the party closes)
    for (const [k, d] of live) {
      const pt = parties.get(d.party);
      if (!pt || ms >= pt.closesAt * 1000) {
        live.delete(k);
        out.all({ t: "dropGone", party: d.party, i: d.i, why: "time" });
      }
    }
  }

  // --- catching ---------------------------------------------------------------------------------------
  /** Catches every drop within reach of the body moving from `a` to `b` (body centres); returns how many. */
  function catchAlong(pl, a, b, t = clock(), ms = chainMs()) {
    const minX = Math.min(a[0], b[0]) - REACH, maxX = Math.max(a[0], b[0]) + REACH;
    const minZ = Math.min(a[2], b[2]) - REACH, maxZ = Math.max(a[2], b[2]) + REACH;
    let got = 0;
    for (const [k, d] of live) {
      if (d.p[0] < minX || d.p[0] > maxX || d.p[2] < minZ || d.p[2] > maxZ) continue;
      const pt = parties.get(d.party);
      if (!pt || !runningAt(pt, ms) || pt.host === pl.account) continue;
      if ((pt.counts.get(pl.account) ?? 0) >= pt.perPlayer) continue;
      if (segDist2(a, b, posAt(d, t)) > REACH * REACH) continue;
      live.delete(k);
      pt.gone.add(d.i);
      pt.counts.set(pl.account, (pt.counts.get(pl.account) ?? 0) + 1);
      const fresh = q.add.run(pt.id, d.i, pl.account, t).changes === 1;
      const uxp = fresh ? score(pl.account, "partyCatch", t) : 0; // Universe XP toward the level (xp.mjs SCORE_XP), capped a day
      out.all({ t: "dropGone", party: pt.id, i: d.i, by: pl.id, why: "caught" });
      out.toAccount(pl.account, { t: "caught", party: pt.id, i: d.i, amount: pt.dropAmount, mine: pt.counts.get(pl.account), share: pt.perPlayer, p: posAt(d, t), uxp });
      got++;
    }
    return got;
  }

  /** A Send ID's move the world kept (feet `from` → `to`); `leap` for a warp's or hello's landing. */
  function moved(pl, from, to, leap) {
    if (!pl.account || pl.guest) return 0;
    if (GROUND_ANIMS.has(pl.a)) walked(pl, to);
    // a warp's landing catches nothing, standing still or not, until the player has really travelled since it
    // (travel.mjs: ten metres of kept moves and three seconds; one step used to lift it)
    if (leap || pl.readOnly) return 0;
    standing.set(pl.id, pl); // (standing still later, it catches once it is settled: standingCatches asks again)
    if (!settled(pl, clock())) return 0;
    if (!live.size) return 0;
    return catchAlong(pl, [from[0], from[1] + BODY, from[2]], [to[0], to[1] + BODY, to[2]]);
  }

  /** Four times a second, with the spawns: a Send ID standing where a drop falls to, or lands, catches it. */
  function standingCatches() {
    if (!live.size) return 0;
    const t = clock(), ms = chainMs();
    let got = 0;
    for (const [id, pl] of standing) {
      if (pl.closed || !pl.hello || pl.guest || !pl.account) {
        standing.delete(id);
        continue;
      }
      if (pl.readOnly || !settled(pl, t)) continue;
      const c = [pl.p[0], pl.p[1] + BODY, pl.p[2]];
      got += catchAlong(pl, c, c, t, ms);
    }
    return got;
  }

  // --- the chain: credits, observations, closing ------------------------------------------------------
  /** Rows sent before a restart: credited if the chain has the drop taken, else sent again. */
  async function recoverSent() {
    for (const r of q.sent.all()) {
      const words = await chain.view("partyTaken", [r.party]).catch(() => null);
      if (!words) continue;
      const w = BigInt(words[r.drop_ix >> 8] ?? 0n);
      q.set.run((w >> BigInt(r.drop_ix & 255)) & 1n ? 1 : 0, r.party, r.drop_ix);
    }
  }

  async function flush() {
    const rows = q.waiting.all();
    if (!rows.length) return 0;
    const byParty = new Map();
    for (const r of rows) (byParty.get(r.party) ?? byParty.set(r.party, []).get(r.party)).push(r);
    let sent = 0;
    for (const [id, list] of byParty) {
      for (let i = 0; i < list.length; i += BATCH) {
        const batch = list.slice(i, i + BATCH);
        for (const r of batch) q.set.run(3, r.party, r.drop_ix);
        let receipt;
        try {
          const hash = await chain.send("partyCollect", [id, batch.map((r) => r.account), batch.map((r) => r.drop_ix)]);
          receipt = await chain.receipt(hash);
        } catch (e) {
          if (e?.refusal || e?.extra?.preflight) {
            // the chain won't take these at all now (the party's grace ended before they went out)
            for (const r of batch) {
              q.set.run(2, r.party, r.drop_ix);
              out.toAccount(r.account, { t: "slipped", party: id, i: r.drop_ix, why: "late", text: "that drop came too late: the party had closed before it reached the chain" });
            }
            log(`party ${id}: ${batch.length} catches refused: ${e.message}`);
          } else {
            for (const r of batch) q.set.run(0, r.party, r.drop_ix); // the RPC's trouble: next time
            log(`party ${id}: crediting catches: ${e.message}`);
          }
          continue;
        }
        const pt = parties.get(id);
        for (const { ev } of chain.eventsOf(receipt)) {
          const drop = num(ev.args.drop);
          const account = num(ev.args.account);
          if (ev.name === "PartyCollected") {
            q.set.run(1, id, drop);
            out.toAccount(account, { t: "credited", party: id, i: drop, amount: str(ev.args.amount) });
            sent++;
          } else if (ev.name === "PartyCollectSkipped") {
            const why = SKIP[num(ev.args.reason)] ?? "taken";
            q.set.run(2, id, drop);
            out.toAccount(account, { t: "slipped", party: id, i: drop, why, text: `that drop slipped away: ${SKIP_WORDS[why]}` });
            if (pt) {
              pt.counts.set(account, Math.max(0, (pt.counts.get(account) ?? 1) - 1));
              if (why !== "taken" && runningAt(pt)) {
                // back on the ground for someone else, at a fresh walked spot
                pt.gone.delete(drop);
                const g = landingSpot();
                const d = { party: id, i: drop, p: [g[0], g[1] + HOVER, g[2]], g: g[1], born: clock() };
                pt.spawned.add(drop);
                live.set(keyOf(id, drop), d);
                out.all({ t: "drop", d: wire(d), fall: FALL });
              }
            }
          }
        }
      }
    }
    return sent;
  }

  async function observe() {
    const nowS = Math.floor(chainMs() / 1000);
    if (nowS - lastObserve < OBSERVE_EVERY) return false;
    const cfg = config ?? (config = await chain.view("partyConfig").catch(() => null));
    const pair = cfg?.pricePair;
    if (!pair || /^0x0+$/.test(pair)) return false;
    const totals = await chain.view("partyTotals").catch(() => null);
    if (!parties.size && !(totals && BigInt(totals[1] ?? totals.owed ?? 0n) > 0n)) return false; // nothing waits on a price
    const info = await chain.view("rhPairInfo", [pair]).catch(() => null);
    if (info && num(info.nextObserveAt) > nowS) {
      lastObserve = num(info.nextObserveAt) - OBSERVE_EVERY;
      return false;
    }
    lastObserve = nowS;
    const hash = await chain.send("rhObserveMany", [[pair]]);
    log(`party: observed the SEND/WETH price pair (${hash})`);
    return true;
  }

  async function closeFinished() {
    const ms = chainMs();
    for (const pt of parties.values()) {
      if (pt.state !== 1) continue;
      const over = ms >= pt.closesAt * 1000 || pt.gone.size >= pt.drops;
      if (!over || q.waiting.all().some((r) => r.party === pt.id) || q.sent.all().some((r) => r.party === pt.id)) continue;
      try {
        const hash = await chain.send("partyClose", [pt.id]);
        log(`party ${pt.id} closed: what nobody caught went back to its host (${hash})`);
        pt.state = 3;
      } catch (e) {
        log(`party ${pt.id}: closing: ${e.message}`);
      }
    }
  }

  let polledAt = 0;
  /** For the HTTP route: whether the module is here, and the open parties no more than 3 s old. */
  async function refresh() {
    if (!(await isReady())) return false;
    if (clock() - polledAt > 3000 && !busy) {
      polledAt = clock();
      await poll().catch(() => {});
    }
    return true;
  }

  /** Every few seconds: the open parties, the credits, the price, the closings. One at a time. */
  async function slow() {
    if (busy) return;
    busy = true;
    try {
      if (!(await isReady())) return;
      await recoverSent();
      polledAt = clock();
      await poll();
      await flush();
      await observe().catch((e) => log(`party: observing the price pair: ${e.message}`));
      await closeFinished();
    } finally {
      busy = false;
    }
  }

  // --- what the HTTP route shows ---------------------------------------------------------------------
  async function walletOf(account) {
    const w = await chain.view("partyWalletOf", [account]);
    let pendingWei = 0n;
    for (const r of q.pendingOf.all(account)) {
      const pt = parties.get(r.party);
      if (pt) pendingWei += BigInt(pt.dropAmount) * BigInt(r.n);
    }
    return {
      amount: str(w.amount),
      pending: pendingWei.toString(),
      valueWeth: str(w.valueWeth),
      floorWeth: str(w.floorWeth),
      priced: Boolean(w.priced),
      priceReason: num(w.priceReason),
      priceWords: PRICE_WORDS[num(w.priceReason)] ?? "",
      canRedeem: Boolean(w.canRedeem),
      priceAt: num(w.priceAt),
    };
  }

  return {
    /** world.mjs hands over its senders: all(obj) to every socket, toAccount(account, obj) to one Send ID's. */
    attach(senders) {
      out = { ...out, ...senders };
    },
    /** What a socket hears on hello: the open parties, every drop in the world now, and (a Send ID) its own catches so far. */
    hello(pl = null) {
      const t = clock();
      const mine = {};
      if (pl?.account) for (const pt of parties.values()) mine[pt.id] = pt.counts.get(pl.account) ?? 0;
      return [
        { t: "parties", parties: [...parties.values()].map(publicParty), ...(pl?.account ? { mine } : {}) },
        { t: "drops", drops: [...live.values()].map((d) => wire(d, t)), fall: FALL, reach: REACH, hover: HOVER },
      ];
    },
    moved,
    /** Four times a second: due drops appear, drops past their party's grace go. */
    tick() {
      spawnDue();
      standingCatches();
    },
    slow,
    refresh,
    poll,
    flush,
    observe,
    walletOf,
    get ready() {
      return ready;
    },
    get config() {
      return config;
    },
    list: () => [...parties.values()].map(publicParty),
    usdPerEth,
    priceWords: PRICE_WORDS,
    /** Tests only. */
    _live: live,
    _parties: parties,
    _spots: spots,
    _setOffset: (ms) => (offset = ms),
  };
}

// --- HTTP (routes.mjs hands /api/rh/meta/party here) --------------------------------------------------
/**
 * GET /api/rh/meta/party   { ready, parties, config, price, usdPerEth, me? }: the open parties (with their host's
 *                          name), the module's limits and floor, the price the floor is checked against, and for
 *                          a Send ID its in-game wallet (on the chain, plus catches still on their way), the party
 *                          it hosts and whether it may host one now.
 * Answers false for any other path.
 */
export async function partyRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/party") return false;
  if (req.method !== "GET") fail(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`; // (a guest by their address: one guest never uses up another's)
  if (!m.limit(`metaparty:${key}`, 120, MIN)) fail(429, "slow down");
  const P = m.party;
  if (!P) fail(503, "AirDrop Parties aren't open on this chain yet");
  if (!(await P.refresh())) return sendJson(res, 200, { ready: false, why: "AirDrop Parties come to this world with its next fresh build", parties: [], usdPerEth: P.usdPerEth });
  const chain = m.rhNet.chain;
  const [config, priceRaw] = await Promise.all([chain.view("partyConfig"), chain.view("partyPrice")]);
  const price = priceRaw?.toObject ? priceRaw.toObject() : priceRaw; // a Result is an Array: its .at would be Array.prototype.at
  const body = {
    ready: true,
    parties: P.list(),
    config: {
      minDrops: num(config.minDrops),
      maxDrops: num(config.maxDrops),
      minDuration: num(config.minDuration),
      maxDuration: num(config.maxDuration),
      grace: num(config.grace),
      maxLead: num(config.maxLead),
      minDrop: str(config.minDrop),
      redeemFloor: str(config.redeemFloor),
      maxPriceAge: num(config.maxPriceAge),
      pricePair: String(config.pricePair),
    },
    price: { ok: Boolean(price.ok), reason: num(price.reason), words: P.priceWords[num(price.reason)] ?? "", price: str(price.price), at: num(price.at), poolValue: str(price.poolValue) },
    usdPerEth: P.usdPerEth,
  };
  if (who.account) {
    const [wallet, hosting, canHost] = await Promise.all([
      P.walletOf(who.account),
      chain.view("partyHostedBy", [who.account]),
      chain.view("partyCanHost", [who.account, 0]),
    ]);
    body.me = { account: who.account, wallet, hosting: num(hosting), canHost: { ok: Boolean(canHost[0] ?? canHost.ok), why: num(canHost[1] ?? canHost.why) } };
  }
  return sendJson(res, 200, body);
}


/** The Launchpad plaza in metres, from public/meta/layout3d.json (layout.js's formula): { c: [x, 0, z], r }, short of its warp rings. */
export function plazaOf(layout) {
  const lp = layout.launchpad;
  const reg = layout.regions[lp.region];
  const scale = reg.scale ?? layout.scale;
  const x = (lp.at[0] - reg.origin[0]) * scale + reg.offset[0];
  const z = (lp.at[1] - reg.origin[1]) * scale + reg.offset[1];
  return { c: [r2(x), 0, r2(z)], r: Math.max(4, (lp.radius ?? 11) - 4.5) }; // inside the warp rings (layout.js puts them at r - 2.6)
}
