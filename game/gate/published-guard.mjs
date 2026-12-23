/**
 * The practice world's published accounts, kept in Send IDs (round 6, the coordinator's decision 3 on V6-V9 of round 5's
 * check; game/PUBLIC.md "Published wallets"). The practice chain's own accounts come from Hardhat's published mnemonic,
 * so anyone can sign as them: each must sit inside a Send ID before a visitor move is taken, or the chain would link
 * it into whoever asks (with a consent its published key signs, from inside a contract the gate can't read). Round 5
 * refused every move while one had none (`WorldSetup`) and nothing at runtime gave it one back; this heals instead:
 *
 *   - ready()  before a visitor's own move or a cast move for one: every published account's Send ID is read (once a
 *              minute, PUBLISHED_RECHECK_MS), and on every move the wallets that could be freed since (those inside a
 *              Send ID that isn't their own: a link made before the rule reached that world, U12; or a world nobody has
 *              checked yet). One without a Send ID is healed first (`heal`: gate/owner.mjs, which joins it with a Send
 *              ID of its own through the queue, marks it the house's and logs it, on any world, claimed or not), and
 *              the move goes on. Only while that join is pending (a cast member waiting on SendRH.com) or failing (the
 *              chain refused it: logged) is the move refused, `WorldSetup`;
 *   - still()  inside the move's own turn of the queue, right before it is sent: the same freeable wallets read again,
 *              and every published account whenever the last full check no longer stands (S1 of round 6's review: a
 *              reset never forgets the freeable wallets, it adds the freed one), so a move queued behind the one that
 *              freed a wallet (through a contract the gate can't read) never links it, whatever was refused between
 *              them (V7: the minute's cache had a window). Refused there, the move sends nothing, and the heal starts;
 *   - onLog()  the log walker's handler (sendrh/index.mjs `listen`): an RhWalletUnlinked naming a published wallet drops
 *              the cache and starts the heal at once, with no move needed; an RhWalletLinked naming one drops it too;
 *   - unlink(tx)  the first line: rhUnlinkWallet / rhVouchUnlink naming a published wallet are refused outright, a
 *              visitor's own move and a cast move alike (the email route refuses its own: sendrh/index.mjs).
 *
 * What it can't see: one transaction that unlinks a published wallet AND links it elsewhere (a contract that holds both
 * roles). The heal can't undo that link; it needs a leftover link from before the rule, which the upgrade's WARNING names.
 */
import { Interface, encodeBytes32String, getAddress } from "ethers";
import { founderOf } from "../published.mjs";
import { judgeHouse } from "../public/js/house.js";
import { heldUnlinkRefusal } from "../sendrh/signed.mjs";
import { lc } from "../sendrh/util.mjs";
import { RpcRefusal } from "./rpc.mjs";

/** How long a confirmed "every published account holds a Send ID" stands before all of them are read again (ms). */
export const PUBLISHED_RECHECK_MS = 60_000;
export const WORLD_SETUP = "the practice world is still being set up (the game's own accounts get their Send IDs first): try again in a minute";
const ACCOUNT_TUPLE = "tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn)";
const VIEWS = new Interface([
  "function rhAccountOf(address wallet) view returns (uint256)",
  `function rhAccount(uint256 id) view returns (${ACCOUNT_TUPLE})`,
  "function adminIsPaused(bytes32 module) view returns (bool)",
  "function rhAccountByHandle(string handle) view returns (uint256)",
]);
/** The accounts module's pause key (LibRhAccounts.MODULE): paused, rhJoin is refused, so no heal can join anyone. */
const ACCOUNTS_MODULE = encodeBytes32String("sendrh.accounts");
/** How often the paused-accounts ERROR is logged again while it lasts (ms); @send's bell rings once a UTC day. */
export const PAUSED_ALARM_MS = 10 * 60_000;
const worldSetup = () => new RpcRefusal(3, WORLD_SETUP, { preflight: true, refusal: { name: "WorldSetup", message: WORLD_SETUP } });

/**
 * @param o.practice  { rpc, accounts, world, saveId } (server.mjs's practice chain)
 * @param o.heal      () => Promise<{ missing: index[] }>: gate/owner.mjs heal
 * @param o.net       () => the practice chain's SendRH half (its log walker's `listen`), or null
 */
export function createPublishedGuard({ practice: P, heal, net = () => null, log = () => {}, clock = Date.now }) {
  let checked = { ok: false, at: -Infinity, sid: null, risky: [] }; // risky: published wallets that could be freed
  // S1 of round 6's review: a reset never forgets the freeable wallets (a move queued before the reset is still checked
  // against them), it adds the one just seen freed; and while not ok, still() reads every published account
  const reset = (...freed) => (checked = { ok: false, at: -Infinity, sid: checked.sid, risky: [...new Set([...checked.risky, ...freed.map(lc)])] });
  let warned = -Infinity;
  let healWarned = -Infinity;
  let listening = null;
  let founded = new Map(); // founderOf's answers (S2), for this save's world
  let foundedSid = null;
  let pausedAt = -Infinity;
  const healFailed = (e) => {
    pausedAlarm().catch(() => {});
    if (clock() - healWarned < 60_000) return;
    healWarned = clock();
    log(`WARNING: practice: the self-heal couldn't give every published account a Send ID yet: ${e.message ?? e}`);
  };
  /**
   * S3 of round 6's review: while the accounts module is paused no join can succeed, so every visitor move waits for
   * good: an ERROR (every PAUSED_ALARM_MS) and @send's bell (once a UTC day), not only the minute's WARNING.
   */
  async function pausedAlarm() {
    const diamond = (await P.world())?.diamond;
    if (!diamond || !(await read(diamond, "adminIsPaused", [ACCOUNTS_MODULE]).catch(() => false))) return;
    if (clock() - pausedAt < PAUSED_ALARM_MS) return;
    pausedAt = clock();
    log("ERROR: practice: the accounts module (sendrh.accounts) is paused, so a published account with no Send ID can't be given one: every visitor move and every cast move for one is refused (WorldSetup) until the owner unpauses it (adminSetPaused(\"sendrh.accounts\", false))");
    const send = Number(await read(diamond, "rhAccountByHandle", ["send"]).catch(() => 0));
    let n = null;
    try {
      n = net();
    } catch {}
    if (send && n?.bell) {
      n.bell.notify(send, {
        kind: "account",
        icon: "⛔",
        text: "The practice world is refusing every move: the accounts module is paused, so one of the game's own accounts can't get its Send ID back. Unpause sendrh.accounts to let players play.",
        src: `published-paused:${Math.floor(clock() / 86_400_000)}`,
      });
    }
  }
  const read = async (diamond, fn, args) => VIEWS.decodeFunctionResult(fn, await P.rpc("eth_call", [{ to: diamond, data: VIEWS.encodeFunctionData(fn, args) }, "latest"]))[0];
  const accountOf = async (diamond, a) => Number(await read(diamond, "rhAccountOf", [getAddress(a)]));
  const published = () => new Set(P.accounts().map(lc));

  /** The walker's handler, (re)attached to the current SendRH half (a reset makes a new one). */
  function listen() {
    let n = null;
    try {
      n = net();
    } catch {}
    if (!n?.listen || listening === n) return;
    listening = n;
    n.listen(onLog);
  }
  function onLog(l, ev) {
    if (ev?.name !== "RhWalletUnlinked" && ev?.name !== "RhWalletLinked") return;
    const w = lc(ev.args?.wallet ?? ev.args?.[1] ?? "");
    if (!published().has(w)) return;
    reset(w);
    if (ev.name === "RhWalletUnlinked") {
      log(`practice: published wallet ${w} was unlinked from Send ID #${Number(ev.args?.account ?? ev.args?.[0] ?? 0)}: it gets a Send ID of its own now`);
      heal().catch(healFailed);
    }
  }

  /** Every published account: its Send ID (0: none) and whether that Send ID is its own (one wallet, it the primary). */
  async function survey(diamond) {
    if (foundedSid !== P.saveId()) (founded = new Map()), (foundedSid = P.saveId());
    const missing = [];
    const risky = [];
    for (const [i, a] of P.accounts().entries()) {
      const id = await accountOf(diamond, a);
      if (!id) {
        missing.push(i);
        continue;
      }
      // a Send ID it shares (U12's leftover): its other wallet may unlink it. One it didn't found (S2: the house rule,
      // game/public/js/house.js judgeHouse) is watched too, as is one that can't be read
      const acc = await read(diamond, "rhAccount", [BigInt(id)]).catch(() => null);
      const own = acc && judgeHouse(a, acc, { founder: await founderOf(P.rpc, diamond, id, founded) }).house;
      if (!own) risky.push(lc(a));
    }
    return { missing, risky };
  }

  async function ready() {
    listen();
    const diamond = (await P.world())?.diamond;
    if (!diamond) throw worldSetup();
    const fresh = checked.ok && checked.sid === P.saveId() && clock() - checked.at < PUBLISHED_RECHECK_MS;
    if (fresh) {
      // on every move: the wallets that could have been freed since (usually none)
      let freed = false;
      for (const a of checked.risky) if (!(await accountOf(diamond, a))) freed = true;
      if (!freed) return;
    }
    let s = await survey(diamond);
    if (s.missing.length) {
      reset(...s.missing.map((i) => P.accounts()[i]));
      await heal().catch(healFailed);
      s = await survey(diamond);
    }
    if (s.missing.length) {
      if (clock() - warned >= 10 * 60_000) {
        warned = clock();
        log(`WARNING: practice: published account${s.missing.length === 1 ? "" : "s"} #${s.missing.join(", #")} hold${s.missing.length === 1 ? "s" : ""} no Send ID: visitor moves wait while the server joins ${s.missing.length === 1 ? "it" : "them"} (a cast member waiting on SendRH.com, or a join the chain refused: see above)`);
      }
      throw worldSetup();
    }
    checked = { ok: true, at: clock(), sid: P.saveId(), risky: s.risky };
  }

  /**
   * In the move's own turn of the queue, just before it is sent: no published wallet free now. The freeable ones are
   * read; every published account is, whenever the last full check doesn't stand (a reset since: an unlink the walker
   * saw, a refusal of an earlier move in the queue; or another save), so a move queued behind the one that freed a
   * wallet is checked against it whatever ran between them (S1).
   */
  async function still() {
    const all = !checked.ok || checked.sid !== P.saveId();
    const look = all ? P.accounts().map(lc) : checked.risky;
    if (!look.length) return;
    const diamond = (await P.world())?.diamond;
    for (const a of look) {
      if (await accountOf(diamond, a)) continue;
      reset(a);
      heal().catch(healFailed); // it queues behind this turn
      throw worldSetup();
    }
  }

  /** rhUnlinkWallet / rhVouchUnlink naming a published wallet: refused (to the diamond only; the canonical rule ran first). */
  async function unlink(tx) {
    const diamond = lc((await P.world())?.diamond ?? "");
    if (!tx?.to || !diamond || lc(tx.to) !== diamond) return;
    const held = published();
    const hit = heldUnlinkRefusal(String(tx.data ?? tx.input ?? "0x"), { held: (a) => held.has(lc(a)) });
    if (hit) throw new RpcRefusal(3, hit.why, { preflight: true, refusal: { name: "PublishedWallet", message: hit.why, fn: hit.fn } });
  }

  return { ready, still, unlink, onLog, listen };
}
