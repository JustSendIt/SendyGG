/**
 * Public mode's settings, from the environment (game/PUBLIC.md has the table). Public mode is off
 * unless PUBLIC_ORIGIN is set: then every number here applies to visitors who come through the
 * public origin, and this machine's own page (127.0.0.1 / localhost) plays exactly as before.
 */
const num = (env, name, d, { min = 0 } = {}) => {
  if (env[name] === undefined || env[name] === "") return d;
  const v = Number(env[name]);
  if (!Number.isFinite(v) || v < min) throw new Error(`${name} must be a number of at least ${min}`);
  return v;
};
const flag = (env, name, d) => (env[name] === undefined || env[name] === "" ? d : env[name] === "1" || env[name] === "true");

/** The public origin, normalised (scheme://host[:port], no path); throws on anything else. */
export function parseOrigin(s) {
  let u;
  try {
    u = new URL(String(s));
  } catch {
    throw new Error(`PUBLIC_ORIGIN must be an origin such as https://play.sendrh.com (got ${JSON.stringify(s)})`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("PUBLIC_ORIGIN must be https:// (http:// only for rehearsing on this machine)");
  if ((u.pathname !== "/" && u.pathname !== "") || u.search || u.hash || u.username || u.password) throw new Error("PUBLIC_ORIGIN must be just the origin: no path, query or credentials");
  return { origin: u.origin, host: u.host.toLowerCase(), https: u.protocol === "https:" };
}

const DAY_MS = 86_400_000;
/**
 * A planned refresh of the shared practice world (PUBLIC.md, "Journal size and replay"): off unless the owner sets
 * PRACTICE_REFRESH_AT, an ISO date (2027-01-28, taken as 00:00 UTC) or date and time with its zone
 * (2027-01-28T16:00Z, 2027-01-28T09:00-07:00). The notice shows from PRACTICE_REFRESH_NOTICE_DAYS before (7), with
 * PRACTICE_REFRESH_NOTE (optional, at most 160 characters) after the date.
 */
export function refreshOf(env) {
  const raw = String(env.PRACTICE_REFRESH_AT ?? "").trim();
  if (!raw) return null;
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(raw) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(raw);
  const [y, mo, d] = raw.slice(0, 10).split("-").map(Number);
  const real = ok && new Date(Date.UTC(y, mo - 1, d)).toISOString().slice(0, 10) === raw.slice(0, 10); // no 30 February
  const at = real ? Date.parse(raw) : NaN;
  if (!Number.isFinite(at)) throw new Error(`PRACTICE_REFRESH_AT must be an ISO date (2027-01-28) or a date and time with its zone (2027-01-28T16:00Z); got ${JSON.stringify(raw)}`);
  const days = num(env, "PRACTICE_REFRESH_NOTICE_DAYS", 7, { min: 1 });
  const note = String(env.PRACTICE_REFRESH_NOTE ?? "").replace(/\s+/g, " ").trim();
  if (note.length > 160) throw new Error("PRACTICE_REFRESH_NOTE must be at most 160 characters");
  return { at, noticeMs: days * DAY_MS, note };
}
/** What /api/config says about a planned refresh at `now`: { at, note? } from the notice's start until a day after, else null. */
export function refreshNotice(refresh, now = Date.now()) {
  if (!refresh || now < refresh.at - refresh.noticeMs || now >= refresh.at + DAY_MS) return null;
  return { at: refresh.at, ...(refresh.note ? { note: refresh.note } : {}) };
}

export function readConfig(env = process.env) {
  const on = Boolean(env.PUBLIC_ORIGIN);
  const o = on ? parseOrigin(env.PUBLIC_ORIGIN) : { origin: "", host: "", https: false };
  const trustProxy = String(env.TRUST_PROXY ?? (on ? "cloudflare" : "none")).toLowerCase();
  if (!["cloudflare", "none"].includes(trustProxy)) throw new Error("TRUST_PROXY is cloudflare or none");
  return {
    public: on,
    ...o,
    bind: env.HOST || "127.0.0.1",
    trustProxy,
    /**
     * "Sign in with SendRH.com" (gate/sendrh-connect.mjs): the site, and the file holding this game's client id and
     * secret (0600, never in git: .gitignore). No file, no button: the game plays as before.
     */
    connect: {
      base: String(env.SENDRH_CONNECT_BASE || "https://sendrh.com").replace(/\/+$/, ""),
      secretFile: String(env.SENDRH_CLIENT_FILE || new URL("../.public-connect/sendrh-client.json", import.meta.url).pathname),
      // the provider's endpoints ("Sign in with Send", OAuth 2.0 + PKCE + OpenID Connect on sendrh.com) and what to ask for
      authorizePath: String(env.SENDRH_AUTHORIZE_PATH || "/oauth/authorize"),
      tokenPath: String(env.SENDRH_TOKEN_PATH || "/oauth/token"),
      userinfoPath: String(env.SENDRH_USERINFO_PATH || "/oauth/userinfo"),
      handlesPath: String(env.SENDRH_HANDLES_PATH || "/oauth/handles"),
      // posting a picture or clip the player chose to their own Send Wall (send.post; sendrh.com POST /oauth/wall)
      wallPath: String(env.SENDRH_WALL_PATH || "/oauth/wall"),
      // Send Power matches in the sports games (send.play; sendrh.com POST /oauth/play: sendrh-connect.mjs power)
      playPath: String(env.SENDRH_PLAY_PATH || "/oauth/play"),
      // "Connect wallet (SendRH account)": the wallet on the member's account signs here, sendrh.com names them (POST /oauth/wallet)
      walletPath: String(env.SENDRH_WALLET_PATH || "/oauth/wallet"),
      // sendrh.com's scopes (live 2026-11-03): sub, preferred_username, send_id, send_power + send_level + send_title;
      // send.play (2026-12-11) lets the player play others for Send Power in the sports games;
      // send.post (2026-11-25) lets the player post a screenshot or clip to their Send Wall; offline_access (2026-12-04,
      // the Send Power plan: "Stay up to date for 30 days" there) gives a refresh token, so the game reads the member's
      // Send Power again while they play (gate/sendrh-connect.mjs live). Every consent box there starts unticked, so
      // any claim but sub may be missing, posting may not be allowed, and there may be no refresh token.
      scope: String(env.SENDRH_SCOPE || "openid send.handle send.picture send.id send.power send.play send.post offline_access"),
    },
    /** CSP_STYLE_REPORTS=1: ask browsers what a style policy without 'unsafe-inline' would refuse (refusing nothing): http.mjs STYLE_POLICY_ASKED */
    cspStyleReports: flag(env, "CSP_STYLE_REPORTS", false),
    /** email sign-up for visitors (wallet sign-in is always open): off until a privacy notice exists */
    email: flag(env, "PUBLIC_EMAIL", false),
    /** the shared practice world for visitors (no wallet needed); PUBLIC_PRACTICE=0 keeps it on this machine */
    practice: flag(env, "PUBLIC_PRACTICE", true),
    /** a planned refresh of the shared practice world, announced on the title and the HUD (refreshOf): null when none */
    refresh: refreshOf(env),
    cast: {
      /** cast moves one Send ID may ask for in a UTC day, and all visitors together */
      perAccountDay: num(env, "CAST_MOVES_PER_ACCOUNT_DAY", 150, { min: 1 }),
      globalDay: num(env, "CAST_MOVES_GLOBAL_DAY", 5000, { min: 1 }),
      /**
       * ETH the cast may carry, in game ETH (1 = 0.001 ETH on the testnet, 1 ETH on practice): the most one move
       * may, and what one Send ID and everyone together may spend a UTC day. The testnet's cast has a little
       * faucet ETH (rule 6: about 1 game ETH a move); practice's has 10,000 ETH each, and its places move up to 10.
       */
      value: {
        testnet: { move: num(env, "CAST_VALUE_MAX", 1), account: num(env, "CAST_VALUE_PER_ACCOUNT_DAY", 5), global: num(env, "CAST_VALUE_GLOBAL_DAY", 200) },
        local: { move: num(env, "PRACTICE_CAST_VALUE_MAX", 10), account: num(env, "PRACTICE_CAST_VALUE_PER_ACCOUNT_DAY", 100), global: num(env, "PRACTICE_CAST_VALUE_GLOBAL_DAY", 2000) },
      },
      gasMax: num(env, "CAST_GAS_MAX", 8_000_000, { min: 21_000 }),
      /**
       * What the cast may pay out for visitors, measured from its ledger before and after each move (SEND in
       * whole tokens, ETH in game ETH): the most a priced move may pay (a purchase, a gift), and the most for one
       * Send ID and for everyone a UTC day. The testnet's cast holds about 20M SEND each and the faucet drips
       * 10M a day; practice's hold 100M SEND and 10,000 ETH each.
       */
      paid: {
        testnet: {
          sendMove: num(env, "CAST_PAY_SEND_MAX", 5_000_000),
          ethMove: num(env, "CAST_PAY_ETH_MAX", 1),
          sendAccount: num(env, "CAST_PAID_SEND_PER_ACCOUNT_DAY", 10_000_000),
          ethAccount: num(env, "CAST_PAID_ETH_PER_ACCOUNT_DAY", 2),
          sendGlobal: num(env, "CAST_PAID_SEND_GLOBAL_DAY", 50_000_000),
          ethGlobal: num(env, "CAST_PAID_ETH_GLOBAL_DAY", 10),
        },
        local: {
          sendMove: num(env, "PRACTICE_CAST_PAY_SEND_MAX", 100_000_000), // Rugger's crash sells a third of the pool's SEND
          ethMove: num(env, "PRACTICE_CAST_PAY_ETH_MAX", 10),
          // one visitor pressing every cast verb of every place paid out 119.5M SEND and 11.4 ETH (measured, 2026-10-30)
          sendAccount: num(env, "PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY", 150_000_000),
          ethAccount: num(env, "PRACTICE_CAST_PAID_ETH_PER_ACCOUNT_DAY", 50),
          sendGlobal: num(env, "PRACTICE_CAST_PAID_SEND_GLOBAL_DAY", 500_000_000),
          ethGlobal: num(env, "PRACTICE_CAST_PAID_ETH_GLOBAL_DAY", 1000),
        },
      },
      /** items (heroes, gear, treasures) the cast may give one Send ID, or put up for sale at its asking, a day */
      itemsPerAccountDay: num(env, "CAST_ITEMS_PER_ACCOUNT_DAY", 30),
      /**
       * cast votes one Send ID may ask for a UTC day that decide no payout of their own: every gauge move (vote, seal,
       * reveal, withdraw a seal) and every AGAINST vote on a grant. A FOR vote on a grant and a bounty vote count
       * what they decide against the paid-out budgets above instead (cast.mjs decides()). The places' busiest press,
       * the Town Hall's "Everyone votes", is six.
       */
      votesPerAccountDay: num(env, "CAST_VOTES_PER_ACCOUNT_DAY", 20),
    },
    visitor: {
      /** practice ETH a new visitor's account gets, once */
      eth: num(env, "PRACTICE_VISITOR_ETH", 100),
      /** new practice accounts per visitor address per hour and per day (0: no cap; the owner's choice on
       *  2026-10-30 is 10 a day per address and none by the hour), and for everyone per day: the ceiling
       *  that keeps the journal's growth in hand */
      perIpHour: num(env, "PRACTICE_NEW_PER_IP_HOUR", 0),
      perIpDay: num(env, "PRACTICE_NEW_PER_IP_DAY", 10),
      globalDay: num(env, "PRACTICE_NEW_GLOBAL_DAY", 1000, { min: 1 }),
      /** the same per wider network a day (util.netWide: an IPv6 /48, so one line's 256 /64s count together; 0: no cap).
       *  Ten times one address's day, a tenth of everyone's: a phone network shares a /48 between many people */
      perNetDay: num(env, "PRACTICE_NEW_PER_NET_DAY", 100),
      /** a visitor's own transactions: per minute, per UTC day, the gas one may use, and everyone's per day */
      txPerMin: num(env, "PRACTICE_TX_PER_MIN", 30, { min: 1 }),
      txPerDay: num(env, "PRACTICE_TX_PER_DAY", 1500, { min: 1 }),
      gasMax: num(env, "PRACTICE_GAS_MAX", 12_000_000, { min: 21_000 }),
      /** contracts one visitor may deploy a day (a pocket diamond is one; each is its bytecode in the journal) */
      deploysPerDay: num(env, "PRACTICE_DEPLOYS_PER_DAY", 10, { min: 0 }),
      globalTxDay: num(env, "PRACTICE_TX_GLOBAL_DAY", 50_000, { min: 1 }),
      /**
       * a day's moves from one visitor address (four accounts' whole days: a household, a classroom), and from one wider
       * network (util.netWide: an IPv6 /48). Counted, like every day budget, only for a move that passed its preflight;
       * everyone's ceiling above stays the backstop. 0: no cap
       */
      txPerIpDay: num(env, "PRACTICE_TX_PER_IP_DAY", 6000),
      txPerNetDay: num(env, "PRACTICE_TX_PER_NET_DAY", 12_000),
      /**
       * names taken back (a SendRH.com member's @handle set by a Send ID that isn't the member's: gate/handle-watch.mjs)
       * that one visitor's moves, and one network's, may cause a UTC day: past it that visitor's moves, and the cast's
       * for them, wait until 00:00 UTC (round 6, V1)
       */
      clearsPerDay: num(env, "PRACTICE_CLEARS_PER_VISITOR_DAY", 3, { min: 1 }),
      clearsPerIpDay: num(env, "PRACTICE_CLEARS_PER_IP_DAY", 10, { min: 1 }),
    },
    rpc: {
      /** JSON-RPC calls one visitor address may make a minute (each call in a batch counts) */
      perIpMin: num(env, "RPC_PER_IP_MIN", 1800, { min: 1 }),
      /** the same on the shared practice world, whose reads are in-process (no RPC budget behind them) */
      practicePerIpMin: num(env, "PRACTICE_RPC_PER_IP_MIN", 20_000, { min: 1 }),
      /**
       * the practice chain's eth_call and eth_estimateGas for visitors (gate/rpc.mjs practiceTurn): they run one at a
       * time, each address's in its own line, the next taken from the address that has used the chain least lately.
       * One address may use this much of the chain's time a minute (ms: half of it; the page's own reads are a few
       * milliseconds each, a 12M-gas loop a hundred or more), may have this many waiting (ten full batches), and one
       * waits at most this long before it is refused as busy. Taking turns is what keeps everyone else's reads quick; the
       * budget only stops one address from running the chain flat out all day. A call with no `to` (a deploy's estimate, never an eth_call) is for a visitor with a practice account, this
       * many per ten minutes (an account deploys at most PRACTICE_DEPLOYS_PER_DAY contracts a day)
       */
      practiceBusyMsPerIpMin: num(env, "PRACTICE_RPC_BUSY_MS_PER_IP_MIN", 30_000, { min: 1 }),
      practiceQueuePerIp: num(env, "PRACTICE_RPC_QUEUE_PER_IP", 1000, { min: 1 }),
      practiceWaitMs: num(env, "PRACTICE_RPC_WAIT_MS", 20_000, { min: 0 }),
      practiceStuckMs: num(env, "PRACTICE_RPC_STUCK_MS", 15_000, { min: 1 }),
      deployEstimatesPer10Min: num(env, "PRACTICE_DEPLOY_ESTIMATES_PER_10MIN", 30, { min: 1 }),
      /**
       * calls that reach the testnet's RPC (cache misses; an eth_getLogs counts its chunks): per address a
       * minute, the pace for everyone a second (they wait their turn), how many of one address's may wait,
       * and how long one waits before it is refused as busy
       */
      upstreamPerIpMin: num(env, "RPC_UPSTREAM_PER_IP_MIN", 1200, { min: 1 }),
      upstreamPerSec: num(env, "RPC_UPSTREAM_PER_SEC", 20, { min: 1 }),
      upstreamQueuePerIp: num(env, "RPC_UPSTREAM_QUEUE_PER_IP", 96, { min: 1 }),
      upstreamWaitMs: num(env, "RPC_UPSTREAM_WAIT_MS", 20_000, { min: 0 }),
      batch: { local: num(env, "RPC_BATCH_LOCAL", 100, { min: 1 }), testnet: num(env, "RPC_BATCH_TESTNET", 64, { min: 1 }) },
      /** the widest eth_getLogs a visitor may ask the testnet for, in blocks (read in 9M-block chunks) */
      logSpanMax: num(env, "RPC_LOG_SPAN_MAX", 60_000_000, { min: 1 }),
      cacheMs: num(env, "RPC_CACHE_MS", 2000),
      bodyMax: 1024 * 1024,
    },
    /** world sockets one visitor address may hold open at once (the world's own cap is for everyone) */
    socketsPerIp: num(env, "PUBLIC_SOCKETS_PER_IP", 8, { min: 1 }),
    /**
     * and guests' sockets (pages with no SendRH session) one wider network may hold (util.netWide: an IPv6 /48, so a
     * home line's 256 /64s can't hold 8 each). Eight addresses' worth; a signed-in page is never counted here. 0: no cap
     */
    guestSocketsPerNet: num(env, "PUBLIC_GUEST_SOCKETS_PER_NET", 64),
    saves: { maxBytes: num(env, "SAVE_MAX_BYTES", 256 * 1024, { min: 1024 }), perMin: num(env, "SAVE_PER_MIN", 40, { min: 1 }) },
  };
}
