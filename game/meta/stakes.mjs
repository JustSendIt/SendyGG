/**
 * What a sports party plays for, in every game: the eight stadium sports, golf, racing and the Colosseum (owner,
 * 2026-12-11: "update all the sports games so you can play right now with send power against each other also in every
 * game ... and that you can also play with practice Send and ETH"). One table a party:
 *
 *   free    bragging rights: nothing is put up.
 *   power   Send Power, each player's own from SendRH.com (a whole amount, POWER.min to POWER.max). Locking in moves it
 *           out of their Send Power there (gate/sendrh-connect.mjs play → SendRH.com's POST /oauth/play); the winners
 *           get all of it, less the 1% SendRH.com's Arcade keeps, shared evenly; a tie or a match called off sends
 *           everyone their own back. The member allows it once on SendRH.com ("Play other members with your Send
 *           Power"); nothing here can move it without that.
 *   send    practice $SEND and
 *   eth     practice ETH: a pot on the diamond (contracts/sports/STAKES.md), which each player's own wallet locks into.
 *           The practice chain only (`stakesOn`).
 *
 * A game makes a table for its party and says who locked in, when the match begins, who won or that it's off; everything
 * else is here: opening the pot, one step at a time, its lock window, giving back, settling, and (power_pots, sport_pots)
 * finishing what a restart cut short. Send IDs only, never from a place SendRH.com blocks.
 */
import { randomBytes } from "node:crypto";
import { trustsCloudflare } from "../sendrh/util.mjs";

const MIN = 60_000;
/** What a party may play for; a chain pot's lock and play windows (s); Send Power's own (ms). */
export const STAKES = { kinds: ["free", "power", "send", "eth"], lockS: 30 * 60, playS: 2 * 60 * 60, cfgMs: MIN, sweepMs: 10 * MIN };
/** Send Power a player may put up (SendRH.com's POST /oauth/play takes the same), and the Arcade's share of it (of 10,000). */
export const POWER = { min: 10, max: 1000, rakeBps: 100 };
export const STAKE_CURRENCY = { eth: 1, send: 2 };
/** The places SendRH.com blocks (JustSendIt server.js SANCTIONED_DEFAULT): nobody there plays for a stake. */
export const BLOCKED_PLACES = new Set(["CU", "IR", "KP", "UA-43", "UA-40", "UA-14", "UA-09"]);
export const BLOCKED_TEXT = "Stakes aren't available where you are: play for bragging rights.";
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** Where a page is, from Cloudflare's visitor location headers (believed only from the tunnel, as clientIp is). */
export function placeOf(req, env = process.env) {
  if (!LOOPBACK.has(String(req?.socket?.remoteAddress ?? "")) || !trustsCloudflare(env)) return null;
  const country = String(req.headers?.["cf-ipcountry"] ?? "").toUpperCase().slice(0, 2);
  const region = String(req.headers?.["cf-region-code"] ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  return /^[A-Z]{2}$/.test(country) ? { country, region } : null;
}
export const placeBlocked = (place) => Boolean(place && (BLOCKED_PLACES.has(place.country) || (place.region && BLOCKED_PLACES.has(`${place.country}-${place.region}`))));
/** "12.5" → wei (18 decimals); 0n for anything that isn't a positive amount with at most 18 decimals. */
export function toWei(text) {
  const m = /^\s*(\d{1,12})(?:\.(\d{1,18}))?\s*$/.exec(String(text ?? ""));
  return m ? BigInt(m[1]) * 10n ** 18n + BigInt((m[2] ?? "").padEnd(18, "0") || "0") : 0n;
}
/** What one winner of `total` gets with `winners` of them, in the kind's own units (Send Power: less the Arcade's 1%). */
export function shareOf(kind, total, winners) {
  const t = BigInt(total);
  return String((kind === "power" ? t - (t * BigInt(POWER.rakeBps)) / 10000n : t) / BigInt(Math.max(1, winners)));
}

const SCHEMA = `
-- the stakes pots this server opened (contracts/sports/STAKES.md): a pot a restart left open is called off at the next start
CREATE TABLE IF NOT EXISTS sport_pots (pot INTEGER PRIMARY KEY, code TEXT NOT NULL, sport TEXT NOT NULL, kind TEXT NOT NULL, amount TEXT NOT NULL, opened INTEGER NOT NULL, closed INTEGER, how TEXT);
-- Send Power matches (SendRH.com holds what's put up): one a restart left open is called off at the next start, or, when its
-- winners are written here, finished
CREATE TABLE IF NOT EXISTS power_pots (pot TEXT PRIMARY KEY, code TEXT NOT NULL, game TEXT NOT NULL, amount INTEGER NOT NULL, opened INTEGER NOT NULL, winners TEXT, players TEXT, closed INTEGER, how TEXT);
`;

/**
 * @param o.db the net's meta store · @param o.chain, o.stakesOn practice $SEND and ETH
 * @param o.power Send Power (gate/sendrh-connect.mjs play), or null: { on(), hold(pot, game, amount, account) → { ok, text?,
 *   need? }, back(pot, account), settle(pot, winners, players), off(pot) } (the last three throw when SendRH.com didn't answer)
 */
export function createStakes({ db, chain = null, stakesOn = false, power = null, clock = Date.now, log = () => {}, retryMs = [2000, 10_000, 45_000] }) {
  if (!db) (stakesOn = false), (power = null); // (no store: bragging rights only)
  db?.exec(SCHEMA);
  const q = db && {
    potIn: db.prepare("INSERT OR IGNORE INTO sport_pots (pot, code, sport, kind, amount, opened) VALUES (?, ?, ?, ?, ?, ?)"),
    potOut: db.prepare("UPDATE sport_pots SET closed = ?, how = ? WHERE pot = ? AND closed IS NULL"),
    potsOpen: db.prepare("SELECT pot FROM sport_pots WHERE closed IS NULL"),
    powerIn: db.prepare("INSERT OR IGNORE INTO power_pots (pot, code, game, amount, opened) VALUES (?, ?, ?, ?, ?)"),
    powerWon: db.prepare("UPDATE power_pots SET winners = ?, players = ? WHERE pot = ?"),
    powerOut: db.prepare("UPDATE power_pots SET closed = ?, how = ? WHERE pot = ? AND closed IS NULL"),
    powerOpen: db.prepare("SELECT pot, winners, players FROM power_pots WHERE closed IS NULL"),
  };
  const powerOn = () => Boolean(power?.on?.());
  /** What a Ready needs while a party plays for something: why it doesn't count yet, or "". */
  const notYet = (T, account, blocked) => (T.free ? "" : blocked ? BLOCKED_TEXT : !T.pot ? T.error ?? "The pot is opening: a moment." : T.isIn(account) ? "" : "Lock in your stake first: then Ready counts.");
  let cfg = null; // the module's limits on this chain, read at most every STAKES.cfgMs: { at, ok, maxSend, maxEth, maxSeats }
  async function config() {
    if (cfg && clock() - cfg.at < STAKES.cfgMs) return cfg;
    let v = { at: clock(), ok: false };
    try {
      if (stakesOn && chain?.has?.("stakesOpen") && (await chain.deployed("stakesOpen")) && (await chain.view("stakesOnThisChain", []))) {
        const c = await chain.view("stakesConfig", []);
        v = { at: clock(), ok: true, maxSend: BigInt(c.maxSend ?? c[0]), maxEth: BigInt(c.maxEth ?? c[1]), maxSeats: Number(c.maxSeats ?? c[2]) };
      }
    } catch {}
    return (cfg = v);
  }
  /** What a page's picker offers: { maxSend?, maxEth? (wei), power? ({ min, max }) }, or null when nothing but bragging rights. */
  const limits = () => (cfg?.ok || powerOn() ? { ...(cfg?.ok ? { maxSend: String(cfg.maxSend), maxEth: String(cfg.maxEth) } : {}), ...(powerOn() ? { power: { min: POWER.min, max: POWER.max } } : {}) } : null);
  /** Reads the limits for a new room's page, and says when they changed what it may pick. */
  function warm(changed = () => {}) {
    if (!stakesOn) return;
    const had = cfg?.ok;
    config().then((c) => c.ok !== had && changed()).catch(() => {});
  }
  /** Calls pot `pot` off on the chain (every stake back) and closes its row; a pot already over just closes its row. */
  async function cancelPot(pot, how) {
    try {
      await chain.send("stakesCancel", [pot]);
    } catch (e) {
      if (!/StakesNotOpen/.test(`${e?.refusal?.name ?? ""} ${e.message}`)) return log(`stakes: pot ${pot} wasn't called off (${how}): ${e.message}; the next sweep tries again`);
    }
    q.potOut.run(clock(), how, pot);
    log(`stakes: pot ${pot} called off (${how}): every stake went back`);
  }
  async function offPower(pot, how) {
    try {
      await power.off(pot);
      q.powerOut.run(clock(), how, pot);
      log(`stakes: Send Power match ${pot} called off (${how}): everyone's own went back`);
    } catch (e) {
      log(`stakes: Send Power match ${pot} wasn't called off (${how}): ${e.message}; the next sweep tries again`);
    }
  }
  const cancel = (kind, pot, how) => (kind === "power" ? offPower(pot, how) : cancelPot(pot, how));

  const tables = new Set();
  const busy = new Set(); // pots being settled now (the sweep leaves them alone)
  /**
   * A party's table. @param o.code, o.game (one word: SendRH.com keeps it with the play), o.seats() the most that may lock in,
   * o.push() the party's view changed, o.reset() nobody is ready any more, o.live() the party is still there, o.kept what
   * keep() gave for this party before a restart (keep.mjs): the same stake, pot and players.
   */
  function table({ code, game, seats = () => 2, push = () => {}, reset = () => {}, live = () => true, kept = null }) {
    let st = kept?.st ?? { kind: "free" }, playing = kept?.playing ?? null, gone = false, starting = false;
    const inn = new Map(kept?.inn ?? []); // account → its network's tag, for who is locked in to the open pot
    let queue = Promise.resolve();
    /** One table's moves, one after another (a pot opens before anyone locks in, a give-back waits for the lock-in). */
    const turn = (fn) => (queue = queue.then(fn).catch((e) => log(`stakes: ${code}: ${e.message}`)));
    function open(my) {
      turn(async () => {
        if (st !== my || gone) return;
        let pot = null;
        if (my.kind === "power") {
          pot = `${code}-${randomBytes(9).toString("hex")}`;
          q.powerIn.run(pot, code, game, Number(my.amount), clock());
        } else {
          const c = await config();
          try {
            const hash = await chain.send("stakesOpen", [STAKE_CURRENCY[my.kind], BigInt(my.amount), Math.min(c.maxSeats || 2, seats()), STAKES.lockS]);
            for (const { ev } of chain.eventsOf(await chain.receipt(hash))) if (ev.name === "StakesOpened") pot = Number(ev.args.id ?? ev.args[0]);
          } catch (e) {
            log(`stakes: a pot for ${code} didn't open: ${e.message}`);
          }
          if (!pot) {
            if (st === my) (my.error = "The pot couldn't open just now: the host can set the stake again, or play for bragging rights."), push();
            return;
          }
          q.potIn.run(pot, code, game, my.kind, my.amount, clock());
        }
        if (st !== my || gone) return cancel(my.kind, pot, "the stake changed while it opened");
        my.pot = pot;
        my.lockBy = clock() + (STAKES.lockS - 60) * 1000;
        log(`stakes: pot ${pot} for ${code} (${game}): ${my.amount} of ${my.kind} a player`);
        push();
      });
    }
    /** The open pot called off, everyone's back. */
    function close(how) {
      const { pot, kind } = st;
      inn.clear();
      if (!pot) return;
      st.pot = null;
      turn(() => cancel(kind, pot, how));
    }
    const T = {
      get kind() { return st.kind; },
      get free() { return st.kind === "free"; },
      get pot() { return st.pot ?? null; },
      get error() { return st.error ?? null; },
      get starting() { return starting; },
      get playing() { return playing; },
      isIn: (account) => Boolean(st.pot && account && inn.has(account)),
      live,
      held: () => [st.pot, playing?.pot].filter(Boolean),
      /** Its state for the save: table({ kept }) after a restart is the same table. */
      keep: () => ({ st: { ...st }, playing, inn: [...inn] }),
      view: () => (st.kind === "free" ? { kind: "free", ...(st.note ? { note: st.note } : {}) } : { kind: st.kind, amount: st.amount, pot: st.pot ?? null, opening: !st.pot && !st.error && !playing, ...(playing ? { on: true } : {}), error: st.error ?? null, ...(st.pot && inn.size ? { in: [...inn.keys()] } : {}) }),
      /** The host's pick (`accounts`: everyone in the party, 0 for a guest; `blocked`: where they can't). Answers why not, or "". */
      async set(kind, amount, { accounts = [], blocked = false } = {}) {
        if (!STAKES.kinds.includes(kind) || kind === "free") {
          close("the host chose bragging rights");
          st = { kind: "free" };
          reset();
          push();
          return "";
        }
        let units, c = null;
        if (kind === "power") {
          if (!powerOn()) return "Send Power matches aren't open on this world: play for bragging rights.";
        } else {
          c = await config();
          if (!c.ok) return "Stakes aren't open on this world yet: play for bragging rights.";
        }
        if (gone) return "";
        if (accounts.some((a) => !a)) return "Everyone needs a Send ID to play for a stake: guests play for bragging rights.";
        if (blocked) return BLOCKED_TEXT;
        if (kind === "power") {
          const n = /^\s*\d{1,6}\s*$/.test(String(amount ?? "")) ? Number(amount) : 0;
          if (n < POWER.min || n > POWER.max) return `Pick ${POWER.min} to ${POWER.max.toLocaleString("en-US")} Send Power.`;
          units = String(n);
        } else {
          const wei = toWei(amount), cap = kind === "eth" ? c.maxEth : c.maxSend;
          if (!wei || wei > cap) return `Pick an amount above 0 and up to ${Number(cap / 10n ** 14n) / 1e4} ${kind === "eth" ? "ETH" : "$SEND"}.`;
          units = String(wei);
        }
        if (st.kind === kind && st.amount === units && (st.pot || !st.error)) return "";
        close("the host changed the stake");
        const my = (st = { kind, amount: units, pot: null, error: null });
        reset();
        push();
        open(my);
        return "";
      },
      /**
       * `account` locks in: Send Power leaves them for the match; for a chain pot, the chain's own word that their wallet's
       * stake is there. `still()`: they're still in the party (asked again once it's in). → { ok, text?, need? }
       */
      lockIn(account, { ip = null, still = () => true } = {}) {
        const { pot, kind, amount } = st;
        if (!account || !pot) return Promise.resolve({ ok: false, text: st.error ?? "The pot is opening: a moment." });
        return new Promise((resolve) =>
          turn(async () => {
            const gonePot = () => st.pot !== pot || gone || !still();
            if (gonePot()) return resolve({ ok: false });
            if (inn.has(account)) return resolve({ ok: true });
            if (kind !== "power") {
              let seat = 0;
              try {
                seat = Number(await chain.view("stakesSeatOf", [pot, account]));
              } catch {}
              if (st.pot !== pot) return resolve({ ok: false });
              if (!seat) return inn.delete(account), resolve({ ok: false, text: "Your stake isn't in the pot yet: lock it in again." });
              return inn.set(account, ip), resolve({ ok: true });
            }
            if (inn.size >= seats()) return resolve({ ok: false, text: "This match is full." });
            // (as Send Chess and Send Poker on SendRH.com: nobody plays someone on their own network for Send Power)
            if (ip && [...inn.values()].includes(ip)) return resolve({ ok: false, text: "Someone on your network is already in: play this one for bragging rights or practice $SEND." });
            const r = await power.hold(pot, game, Number(amount), account).catch(() => ({ ok: false, unsure: true, text: "SendRH.com didn't answer just now: nothing was put up. Try again." }));
            // not sure it went in, or they left while it did: their own back
            if (r.unsure || (r.ok && gonePot())) await power.back(pot, account).catch(() => {});
            if (!r.ok || gonePot()) return resolve({ ok: false, text: r.text, need: r.need });
            inn.set(account, ip);
            resolve({ ok: true });
          }).then(() => resolve({ ok: false })), // (whatever went wrong above: not in)
        );
      },
      /** They left before the match: their own back. */
      out(account) {
        const { pot, kind } = st;
        if (!pot || !inn.delete(account)) return;
        turn(() => (kind === "power" ? power.back(pot, account) : chain.send("stakesRelease", [pot, account])).catch((e) => log(`stakes: pot ${pot}: Send ID #${account}'s own didn't go back (${e.message})`)));
      },
      /** The stake called off (a host who left): bragging rights again, with a line saying why. */
      off(how, note) {
        close(how);
        st = { kind: "free", ...(note ? { note } : {}) };
        reset();
      },
      /** The match begins with `stakers` ([{ account, name }], all locked in) → true once the pot has. */
      async begin(stakers) {
        const { pot, kind, amount } = st;
        if (!pot || starting || stakers.length < 2 || !stakers.every((x) => inn.has(x.account))) return false;
        starting = true;
        let ok = true;
        if (kind !== "power")
          await turn(async () => {
            try {
              await chain.send("stakesStart", [pot, STAKES.playS]);
            } catch (e) {
              ok = false;
              log(`stakes: pot ${pot} (${code}) didn't start: ${e.message}`);
            }
          });
        starting = false;
        if (gone || st.pot !== pot) return false;
        if (!ok) return false;
        playing = { pot, kind, amount, stakers: stakers.map((x) => ({ account: x.account, name: x.name ?? `Send ID #${x.account}` })), at: clock() };
        // (one who locked in and is not on the field: their own back)
        for (const a of inn.keys()) if (!stakers.some((x) => x.account === a)) T.out(a);
        st.pot = null;
        inn.clear();
        return true;
      },
      /**
       * The match is over: `won` (accounts) share it; none of the players, or all of them, is a tie and everyone's own goes back. Answers
       * what the results screen shows ({ state: "pending", kind, amount, stakers, winners, share, tie }), or null when it
       * was played for nothing; `told(that, with its state)` once it's settled or given back.
       */
      finish(won, told = () => {}) {
        const P = playing;
        if (!P) return null;
        playing = null;
        const took = P.stakers.filter((x) => won?.includes(x.account)), tie = !took.length || took.length === P.stakers.length;
        const winners = (tie ? P.stakers : took).map((x) => x.account), total = BigInt(P.amount) * BigInt(P.stakers.length);
        const out = { state: "pending", kind: P.kind, amount: P.amount, stakers: P.stakers, winners, share: tie ? P.amount : shareOf(P.kind, total, winners.length), tie };
        if (P.kind === "power") {
          // (who played goes with it: anyone SendRH.com still has in, whose leaving it never heard, gets their own back)
          const who = P.stakers.map((x) => x.account);
          q.powerWon.run(JSON.stringify(tie ? [] : winners), JSON.stringify(who), P.pot);
          settlePower(P.pot, tie ? [] : winners, who).then((ok) => ok && told({ ...out, state: "settled" }));
        } else
          busy.add(P.pot),
          turn(async () => {
            try {
              await chain.send("stakesSettle", [P.pot, winners]);
              q.potOut.run(clock(), "settled", P.pot);
              log(`stakes: pot ${P.pot} (${code}) settled: ${winners.length} winner(s)`);
              told({ ...out, state: "settled" });
            } catch (e) {
              log(`stakes: pot ${P.pot} (${code}) didn't settle (${e.message}): calling it off`);
              await cancelPot(P.pot, "it couldn't be settled");
              told({ ...out, state: "refunded", how: "it couldn't be settled" });
            }
          }).then(() => busy.delete(P.pot));
        return out;
      },
      /** A match that never finished (everyone left it): everyone's own back. */
      abandon(how) {
        const P = playing;
        playing = null;
        if (P) turn(() => cancel(P.kind, P.pot, how));
      },
      /** The same stake again, on a fresh pot (a rematch): everyone locks in again. */
      again() {
        if (st.kind === "free") return;
        close("a rematch");
        open((st = { kind: st.kind, amount: st.amount, pot: null, error: null }));
      },
      /** The lock window: past it the stake is off. Answers true when it just was. */
      tick(t = clock()) {
        if (!st.pot || !st.lockBy || t <= st.lockBy || starting) return false;
        T.off("its lock window ran out", "The stake's half hour to lock in ran out: every stake went back. The host can set it again.");
        return true;
      },
      /** The party is gone. */
      drop(how) {
        T.abandon("everyone left the match");
        close(how);
        gone = true;
        tables.delete(T);
      },
    };
    tables.add(T);
    if (kept && st.kind !== "free" && !st.pot && !st.error && !playing) open(st); // (its pot was still opening)
    return T;
  }
  /** SendRH.com told who took a Send Power match, a few times over if it doesn't answer; the sweep has it after that. */
  async function settlePower(pot, winners, players) {
    busy.add(pot);
    try {
      for (let i = 0; ; i++) {
        try {
          await power.settle(pot, winners, players);
          q.powerOut.run(clock(), winners.length ? "settled" : "a tie", pot);
          log(`stakes: Send Power match ${pot} settled: ${winners.length || "no"} winner(s)`);
          return true;
        } catch (e) {
          log(`stakes: Send Power match ${pot} isn't settled yet: ${e.message}`);
          if (i >= retryMs.length) return false;
          await new Promise((r) => setTimeout(r, retryMs[i]).unref?.());
        }
      }
    } finally {
      busy.delete(pot);
    }
  }
  /** Pots a restart (or a refused cancel) left open: called off, every stake back; a Send Power match with its winners written is finished. */
  async function sweep() {
    for (const T of [...tables]) if (!T.live()) tables.delete(T);
    const held = new Set([...tables].flatMap((T) => T.held()));
    if (stakesOn && chain) for (const { pot } of q.potsOpen.all()) if (!held.has(pot) && !busy.has(pot)) await cancelPot(pot, "left open by a restart");
    if (powerOn())
      for (const { pot, winners, players } of q.powerOpen.all()) {
        if (held.has(pot) || busy.has(pot)) continue;
        if (winners === null) await offPower(pot, "left open by a restart");
        else {
          try {
            await power.settle(pot, JSON.parse(winners), JSON.parse(players ?? "null"));
            q.powerOut.run(clock(), "settled", pot);
          } catch (e) {
            log(`stakes: Send Power match ${pot} isn't settled yet: ${e.message}`);
          }
        }
      }
  }
  let timers = [];
  return {
    config,
    limits,
    warm,
    table,
    notYet,
    sweep,
    start() {
      timers = [setInterval(() => sweep().catch(() => {}), STAKES.sweepMs), setTimeout(() => sweep().catch(() => {}), 5000)];
    },
    stop() {
      for (const t of timers) clearInterval(t), clearTimeout(t);
      timers = [];
    },
  };
}
