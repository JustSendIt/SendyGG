# Public mode: the game for visitors

The game server can serve the game to anyone through a public origin such as
`https://play.sendrh.com`, usually a Cloudflare Tunnel to this machine. **Public mode is off
unless `PUBLIC_ORIGIN` is set.** With it set, this machine's own page (`http://127.0.0.1:<port>`
or `localhost`) still plays exactly as before: the practice chain with every account and the time
machine, the testnet with your wallet, saves as they were.

A visitor through the public origin gets:

- **the shared practice world** (no wallet needed): one in-process practice chain for everyone. The
  server makes each browser an account of its own, funds it once with play money, and signs only for
  it. It runs on real time: no time machine, no reset, never the diamond's owner;
- **Robinhood Chain Testnet** once the world is deployed there (`testnetReady`): the player signs
  their own moves in their own wallet, as on this machine;
- the cast (Sendy, Rugger, …) acting for them only once they are signed in with a Send ID, and only
  in the ways the game's own places ask (below);
- progress saved under who they are, never under a name the page sends.

The code is `game/gate/` (wired into `server.mjs`); its tests are `game/gate/test/`. What it keeps about people,
encrypted with what, and the IP rule (no visitor's address is ever written or shown) are
`game/PRIVACY.md`.

## Setting it up

1. Run the game server as usual (`npm run game`, port 4747), with the variables below. Keep `HOST`
   at `127.0.0.1`: only the tunnel on this machine should reach the server.
2. Point a Cloudflare Tunnel's public hostname at `http://127.0.0.1:4747` (`cloudflared tunnel
   route dns …` and an ingress rule with `service: http://127.0.0.1:4747`). The tunnel must keep
   the `Host` header as the public hostname (the default) and Cloudflare adds `CF-Connecting-IP`,
   which the server believes only from a loopback peer.
3. In Cloudflare: WebSockets on (the 3D world's socket, `/api/rh/world`); SSL/TLS "Full" with
   "Always Use HTTPS"; leave the response headers below alone. Caching follows the server's
   `Cache-Control` (models, pictures and media a day; code, pages and data revalidate), so set
   Caching → Browser Cache TTL to "Respect Existing Headers" (the 4-hour default would keep old code
   in browsers after an update). Pages are sent `no-transform`: Cloudflare then injects nothing into
   them, such as the Web Analytics beacon (it did on sendy.gg even with Real User Monitoring off),
   which the page's CSP would block anyway.

On this Mac the public instance (`https://sendy.gg`, port 4800, its own save) runs sandboxed: it can't
read the rest of the home folder, start other programs, or connect anywhere but out on TCP 443.
`game/ops/README.md` has the launcher, the LaunchAgent and the proof.

Variables:

| Variable | Default | What it does |
|---|---|---|
| `PUBLIC_ORIGIN` | unset (off) | The public origin, e.g. `https://play.sendrh.com`. `http://` only for rehearsing on this machine. |
| `HOST` | `127.0.0.1` | The address the server listens on. |
| `TRUST_PROXY` | `cloudflare` in public mode, else `none` | `cloudflare`: a loopback peer's `CF-Connecting-IP` names the visitor (rate limits, budgets). `none`: the socket address always. |
| `CSP_STYLE_REPORTS` | `0` | `1` also sends `Content-Security-Policy-Report-Only: style-src-elem 'self'; style-src-attr 'none'; report-to csp`: browsers refuse nothing and report what a style policy without `'unsafe-inline'` would refuse (the log gets one line a minute a kind). Turn it on for a day to see which pages still need inline styles, then off. |
| `PUBLIC_EMAIL` | `0` | `1` opens email sign-up to visitors (wait for a privacy notice). Wallet sign-in is always open; email log-in of existing accounts too. |
| `PUBLIC_PRACTICE` | `1` | `0` keeps the practice chain on this machine: visitors get the testnet only, and every practice route answers 403. |
| `CF_ANALYTICS_TOKEN` / `CF_ZONE_ID` | unset / sendy.gg's zone | A Cloudflare API token with Zone → Analytics → Read on the zone, for the page views in the HUD's 🚀 panel (`GET /api/stats`, gate/stats.mjs). Unset or refused: those two numbers show "—". `game/ops/public-run.sh` reads it from `~/.config/sendy-cloudflare-analytics-token`. |
| `PRACTICE_VISITOR_ETH` | `100` | Practice ETH a new visitor account gets, once. |
| `PRACTICE_NEW_PER_IP_HOUR` / `_PER_IP_DAY` / `_GLOBAL_DAY` | `0` / `10` / `1000` | New practice accounts per visitor address an hour and a day (`0`: no cap), and for everyone a day (the ceiling on the journal's growth). A day, not for ever: addresses are counted only under a tag whose key changes at 00:00 UTC and is never written down (PRIVACY.md). |
| `PRACTICE_TX_PER_MIN` / `_PER_DAY` / `_GLOBAL_DAY` | `30` / `1500` / `50000` | A visitor's own practice moves a minute and a UTC day, and everyone's a day. |
| `PRACTICE_GAS_MAX` | `12000000` | The most gas one practice move may use. |
| `PRACTICE_DEPLOYS_PER_DAY` | `10` | Contracts one visitor may deploy a day (a pocket diamond is one; each deploy's bytecode is a line of the journal). |
| `PRACTICE_CLEARS_PER_VISITOR_DAY` / `PRACTICE_CLEARS_PER_IP_DAY` | `3` / `10` | SendRH.com members' @handles a visitor's moves (or a network's, all its practice accounts together) may set and have taken back in a UTC day (`gate/handle-watch.mjs`), names still waiting to be judged counted too (round 7, H4). Past the visitor's, that visitor's moves and the cast's moves for them are refused until 00:00 UTC (`NamesTakenBack`). Past the network's (round 7, H2), only that network's visitors whose moves had a name taken back that day (or have one waiting) are refused, and no new practice account is made from it until 00:00 UTC; its other visitors play on. The diamond's owner and moderators are never refused. A network's count lives in memory only (its day-keyed tag is never written down), so a restart forgets it; a visitor's is in the store. |
| `PRACTICE_REFRESH_AT` | unset (no notice) | A planned refresh of the shared practice world ("Journal size and replay"): an ISO date (`2027-01-28`, 00:00 UTC) or a date and time with its zone (`2027-01-28T16:00Z`). From `PRACTICE_REFRESH_NOTICE_DAYS` before it until a day after, `/api/config` carries `refresh: {at, note?}` and visitors see the date in their own time. A date the server can't read stops it at start. |
| `PRACTICE_REFRESH_NOTICE_DAYS` / `PRACTICE_REFRESH_NOTE` | `7` / unset | How many days ahead the notice shows, and an optional line after the date (at most 160 characters, e.g. "Season 2 starts on the fresh world."). |
| `CAST_MOVES_PER_ACCOUNT_DAY` / `CAST_MOVES_GLOBAL_DAY` | `150` / `5000` | Cast moves one Send ID may ask for in a UTC day, and everyone together. |
| `CAST_VALUE_MAX` / `CAST_VALUE_PER_ACCOUNT_DAY` / `CAST_VALUE_GLOBAL_DAY` | `1` / `5` / `200` | On the testnet, game ETH (0.001 ETH each) the cast may carry in one move, spend for one Send ID a day, and for everyone a day. |
| `PRACTICE_CAST_VALUE_MAX` / `_PER_ACCOUNT_DAY` / `_GLOBAL_DAY` | `10` / `100` / `2000` | The same on the shared practice world (1 ETH each; the practice cast hold 10,000 ETH each, and its places move up to 10 at once). |
| `CAST_GAS_MAX` | `8000000` | The most gas one cast move may use (by the server's own estimate). |
| `CAST_PAY_SEND_MAX` / `CAST_PAY_ETH_MAX` | `5000000` / `1` | On the testnet, the most one priced cast move (a purchase, a gift) may pay: SEND, and game ETH. |
| `CAST_PAID_SEND_PER_ACCOUNT_DAY` / `CAST_PAID_ETH_PER_ACCOUNT_DAY` | `10000000` / `2` | On the testnet, what the cast may pay out (measured from its ledger) for one Send ID a UTC day. |
| `CAST_PAID_SEND_GLOBAL_DAY` / `CAST_PAID_ETH_GLOBAL_DAY` | `50000000` / `10` | The same for everyone together (the testnet cast holds about 20M SEND each; the faucet drips 10M a day each). |
| `PRACTICE_CAST_PAY_SEND_MAX` / `PRACTICE_CAST_PAY_ETH_MAX` | `100000000` / `10` | The same per-move caps on the shared practice world (Rugger's crash sells a third of the pool's SEND). |
| `PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY` / `_ETH_PER_ACCOUNT_DAY` | `150000000` / `50` | Practice's paid-out budgets per Send ID a day (one visitor pressing every cast verb of every place paid out 119.5M SEND and 11.4 ETH, measured). |
| `PRACTICE_CAST_PAID_SEND_GLOBAL_DAY` / `_ETH_GLOBAL_DAY` | `500000000` / `1000` | Practice's paid-out budgets for everyone a day (its cast hold 100M SEND and 10,000 ETH each). |
| `CAST_ITEMS_PER_ACCOUNT_DAY` | `30` | Items (heroes, gear, treasures) the cast may give one Send ID, or put up for sale at its asking, a day. |
| `CAST_VOTES_PER_ACCOUNT_DAY` | `20` | Cast votes one Send ID may ask for a day that decide no payout of their own: every gauge move (`gaugeVote`, `gaugeCommit`, `gaugeReveal`, `gaugeCancelCommit`) and every AGAINST vote on a grant. A FOR vote on a grant and a bounty vote count what they decide against the paid-out budgets instead (see "Cast votes"). The Town Hall's "Everyone votes" is six. |
| `RPC_PER_IP_MIN` / `PRACTICE_RPC_PER_IP_MIN` | `1800` / `20000` | JSON-RPC calls (each call of a batch counts) one visitor address may make a minute, on the testnet and on practice (in-process reads, no RPC budget behind them). |
| `PRACTICE_RPC_BUSY_MS_PER_IP_MIN` / `_QUEUE_PER_IP` / `_WAIT_MS` | `30000` / `1000` / `20000` | Visitors' `eth_call` and `eth_estimateGas` on practice take turns (one in the chain at a time, the next from the address that has used it least): the chain time one address may use a minute, how many of its reads may wait, and how long one waits before it is refused as busy. Each runs with at most `PRACTICE_GAS_MAX` gas whatever it asked for; an `eth_call` needs a `to`. |
| `PRACTICE_DEPLOY_ESTIMATES_PER_10MIN` | `30` | `eth_estimateGas` with no `to` (the page's step before it deploys a contract) per practice account in ten minutes; a visitor with no account gets none. |
| `RPC_UPSTREAM_PER_SEC` | `20` | The pace of calls that reach the testnet's RPC, for everyone (its public endpoint allows about 25 a second per server). |
| `RPC_UPSTREAM_PER_IP_MIN` / `_QUEUE_PER_IP` / `_WAIT_MS` | `1200` / `96` / `20000` | Per visitor address: upstream calls a minute, calls waiting their turn, and how long one waits before it is refused as busy. |
| `RPC_BATCH_LOCAL` / `RPC_BATCH_TESTNET` | `100` / `64` | The largest JSON-RPC batch a visitor may send. |
| `RPC_LOG_SPAN_MAX` | `60000000` | The widest testnet `eth_getLogs` a visitor may ask for, in blocks (read in 9M-block chunks). |
| `RPC_CACHE_MS` | `2000` | How long one testnet read is shared by every visitor. |
| `SAVE_MAX_BYTES` / `SAVE_PER_MIN` | `262144` / `40` | A save's largest size, and saves a minute per player. |
| `PUBLIC_SOCKETS_PER_IP` | `8` | World sockets one visitor address may hold open (the world's own cap, `META_MAX_CONNECTIONS`, is for everyone). |
| `PUBLIC_GUEST_SOCKETS_PER_NET` | `64` | Guests' sockets (pages with no SendRH session) one wider network may hold: an IPv6 /48, so a home line's 256 /64s can't hold 8 each. A signed-in page is never counted. `0`: no cap. |
| `META_MAX_GUEST_CONNECTIONS` | `600` | Of the world's `META_MAX_CONNECTIONS` (2,000) sockets, the most guests may hold; the rest are always a Send ID's. A full share drops the guest that has stood still longest (a minute at least) for a new one. The realm keeps 30 of a room's 100 places and 300 of its 1,000 sockets for guests the same way; Send Sports 150 of 500 stadiums and Send Racing 90 of 300 rooms for games with no Send ID in them. |
| `PRACTICE_NEW_PER_NET_DAY` | `100` | New practice accounts one wider network (an IPv6 /48) may make a day, beside `PRACTICE_NEW_PER_IP_DAY` per address. `0`: no cap. |
| `PRACTICE_TX_PER_IP_DAY` / `PRACTICE_TX_PER_NET_DAY` | `6000` / `12000` | A day's practice moves from one visitor address, and from one wider network (an IPv6 /48), whatever accounts make them. Like every day budget (`PRACTICE_TX_PER_DAY`, `PRACTICE_DEPLOYS_PER_DAY`, `PRACTICE_TX_GLOBAL_DAY`), counted only for a move that passed its preflight. `0`: no cap. |
| `PUBLIC_ONLY` | `0` (`1` from `game/ops/public-run.sh`) | `1`: a request or socket that would count as this machine's own page gets a 403, so a visitors-only instance has no owner on this machine (no reset, time machine or owner signing through 127.0.0.1). |
| `PARTY_USD_PER_ETH` | `2700` | The ETH price AirDrop Parties' dollar figures are shown at: the rate the on-chain $10 floor (0.0037 WETH) was set at. Display only: the floor itself is checked in WETH on the chain (`contracts/party/PARTY.md`). |
| `ABOUT_SYNC` | `1` (`0` from `game/ops/public-run.sh`) | `0`: skip recompiling the About page's facts at start (they live in `game/public/meta`; this machine's own instance keeps them). |
| `SEND_RH_MEDIA` | `1` | `0` switches picture uploads off (every upload answers 403; pictures already approved still show). |
| `SEND_MEMORY_LOG_MS` | unset (off) | A number of milliseconds: the V8 heap is sampled that often (and after every garbage collection) and `[memory]` lines log its peaks, the heap limit `NODE_OPTIONS` left, and the peak RSS at listening and at exit. For measuring an upgrade or a restart (G3 of round 4); `public-run.sh` passes it through. |
| `SEND_RH_MEDIA_PER_DAY` / `SEND_RH_MEDIA_GLOBAL_DAY` | `10` / `200` | Pictures one Send ID may upload a UTC day, and everyone together (`sendrh/media.mjs`; also at most 6 per Send ID in 10 minutes and 30 an hour per visitor address). Every cap counts the uploads still in flight, and is asked before the body is read. |
| `SEND_RH_MEDIA_NEW_ACCOUNT_DAY` / `SEND_RH_MEDIA_PER_ADDRESS_DAY` | `3` / `20` | Pictures a day for a Send ID less than a day old, and for one visitor address whatever its accounts. |
| `SEND_RH_MEDIA_REJECT_PAUSE_MINUTES` | `60` | After a picture is turned down or taken down, its uploader waits this long before the next upload. |
| `SEND_RH_MEDIA_REVIEW_DAYS` | `7` | A posted picture nobody reviewed in this long is taken off ("expired": not refused, it may come again), so an unreviewed backlog can't fill the store. |
| `SEND_RH_MEDIA_CACHE_MB` / `SEND_RH_MEDIA_BYTES_PER_MIN_MB` | `64` / `64` | Recently served pictures kept decrypted in memory, and the picture bytes one visitor address may fetch a minute (a 304 costs nothing). |
| `SEND_RH_MEDIA_WAITING_MAX` | `5` | Pictures one Send ID may have waiting for review at once (the owner's own need no review). |
| `SEND_RH_MEDIA_MAX_BYTES` / `SEND_RH_MEDIA_MAX_PIXELS` | `8388608` / `12000000` | The largest upload (the PNG the page sends), and the most pixels it may hold (8,192 a side at most, never above 16,777,216 whatever the setting), both checked before anything is decoded, with the image data's inflated size (64 MB: a 16-bit picture gets half the pixels). |
| `SEND_RH_MEDIA_EDGE` / `SEND_RH_MEDIA_AVATAR_EDGE` / `SEND_RH_MEDIA_QUALITY` | `1280` / `400` / `85` | The longest side a post's picture is kept at, a profile picture's square, and the JPEG quality. |
| `SEND_RH_MEDIA_STORE_MB` | `2048` | The picture store's size: past it, uploads answer 503 until the owner makes room. |
| `SEND_RH_MEDIA_PENDING_MINUTES` | `120` | An upload no post or profile carries on-chain within this long is deleted. |
| `SEND_RH_MEDIA_REVIEWERS` | `owner` | `moderators`: the on-chain moderators may approve and reject too (by default only the diamond's owner and this machine). Moderators may always take an approved picture down. |
| `SEND_RH_ALERTS_MAX` | `200` | People whose posts may ring one account's bell ("tell me when they post"). |
| `SEND_RH_ALERT_ROWS` / `SEND_RH_ALERT_WINDOW_MINUTES` / `SEND_RH_ALERT_DAY_MAX` | `3` / `60` / `100` | The flood guard: bell rows per person followed per window (later posts are rolled into the last row), and post alerts per account a UTC day. |
| `SEND_RH_NUDGE_DAY_MAX` / `SEND_RH_NUDGE_GLOBAL_DAY_MAX` | `30` / `500` (testnet; `5000` practice) | Blocks one Send ID may ask the operator for a UTC day (`POST /api/rh/nudge`, also at most one every 3 s), and every Send ID together (one block on request every 1.5 s for everyone, taken only by a request inside both budgets and above the floor, so a capped Send ID can't hold it: U20); kept within 1-500 and 1-20,000 whatever the setting, and counted in the store, so a restart doesn't reset them. A nudge is the operator's transaction, so like a settle it goes out under the operator's floor only down to half of it: below that the reserve is Rocket Run's reveals' (503, nothing sent; T5). `game/ops/public-run.sh` doesn't pass `SEND_RH_*` through: the defaults apply on the sandboxed public instance. |
| `SEND_RH_HANDLE_CLEAR_DAY_MAX` | `2000` | The name check's clear transactions a UTC day (`gate/handle-watch.mjs`: each takes back up to 16 SendRH.com members' names held by Send IDs that aren't theirs); kept within 1-20,000, counted in the store. A backstop (round 6): each visitor's and network's own allowance comes first (`PRACTICE_CLEARS_PER_VISITOR_DAY`, `PRACTICE_CLEARS_PER_IP_DAY`); its last fifth only clears Send IDs not cleared earlier that day; an `ERROR` and @send's bell when the rest is used up, and again when all of it is; past it the names wait for the next day. Like the nudges', not passed through by `game/ops/public-run.sh`: the default applies on the sandboxed public instance. |
| `SENDLINGS_KEEPER_SETTLE_DAY_MAX` / `SENDLINGS_KEEPER_DAY_MAX` | `50000` / `5000` (practice), `4000` / `400` (testnet) | The Sendlings keeper's settles a UTC day, and its draw commits and nudges (`game/meta/sendlings.mjs`). The day's counts are kept, so a restart with a higher figure carries on at once. Write a whole number (`100000`; `100,000` and `100_000` read the same); anything else (`100k`) stops the server at start, naming the variable. `game/ops/public-run.sh` passes both through. |

`NPC_BRAIN=offline` keeps the NPCs on their offline brain (no Anthropic calls). Every visitor can
get a practice Send ID in one press, so with a key set, the brains' own daily caps
(`game/meta/npc/brain.mjs`) are what bounds the cost.

## Who reaches what

"Local" is `util.isLocal`: a loopback peer, no proxy header (`X-Forwarded-For`, `Forwarded`,
`X-Real-IP`, `CF-Connecting-IP`, `True-Client-IP`, …), and not a request for the public host.
A visitor through the tunnel is never local.

- **Host and Origin** (`gate/http.mjs allowedRequest`, pages, APIs and the socket's upgrade):
  `127.0.0.1:<port>` / `localhost:<port>` with no Origin or its own; in public mode the public host
  with no Origin or exactly `PUBLIC_ORIGIN`. Anything else is 403.
- **Always this machine's only**: `/api/time`, `/api/reset`, `/api/rh/cast/content`,
  `/api/rh/keeper?detail=1`, and signing as the practice chain's owner (#0), built-in accounts 8–19
  or the operator (#9).
- **Visitor routes** (`gate/index.mjs`): `/api/config`, `/api/visitor` (GET, POST, `/claim`, `/signout`),
  `/api/state` for practice, `/api/progress`, `/rpc`, `/rpc/testnet`. Everything else (the pages,
  `/api/world`, SendRH's `/api/rh/…`, the NPCs, the world socket) is served as before, with sessions
  where they ask for one. `/api/abis` (what the contracts can do, 104 KB packed: every page asks) and
  `/api/artifacts` (the same with their bytecode, 930 KB: only to deploy one) are made into text once per
  build (`gate/artifacts.mjs`), with an ETag (a 304 for a page that has it), gzip, a day and five minutes of
  caching for a page that asks with the running build (`?b=`), and 30 whole copies a minute per visitor address.
- **Wallet sign-in** (EIP-4361): through the public origin the message names the public host and
  `URI: <PUBLIC_ORIGIN>`, and only a message naming that domain signs in there.
- **Cookies**: a visitor's session cookies (`rh_<net>`, `rh_pre_<net>`) get `Path=/` (the game's
  `/rpc` routes check the session behind a cast move) and `Secure` on https; `HttpOnly` and
  `SameSite=Strict` as before. The practice account's cookie is `forge_visitor` (`Path=/; HttpOnly;
  SameSite=Lax; Secure` on https, a year).
- **Errors**: a visitor's 5xx says "something went wrong on the game server" and nothing more; the
  detail goes to the server's log. Refusals (4xx) stay in words.

### Headers (every response in public mode)

`Content-Security-Policy`:

    default-src 'self'; script-src 'self' 'sha256-<the import map>'; style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:;
    connect-src 'self' wss://<public host> blob: data:; worker-src 'self' blob:; object-src 'none';
    frame-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests;
    report-uri /api/csp-report; report-to csp

The only inline script is `index.html`'s import map; its hash is taken from the file at start.
What a browser refuses under it, it reports to `POST /api/csp-report` (`Reporting-Endpoints: csp="/api/csp-report"`):
the game answers 204, keeps nothing, and writes one log line a minute for each kind of report, in fixed words (the
directive, what kind of thing was blocked, the page's first path word; never the report's own text or an address).
Inline styles stay allowed: the page writes `style` attributes with its SVG and HTML (`CSP_STYLE_REPORTS=1` asks
browsers what a policy without them would refuse; `gate/http.mjs` lists what still uses them). `data:` images
are the diamond's on-chain SVG cards; `blob:` is glTF textures and the map's terrain. Measured in
headless Chrome as visitors: every place's Play tab and the Send Town places' Codex and Workbench at
1280 wide, and the title, the practice and testnet sign-ups, a cast move and the 3D world at 1280
and 390: no CSP violation and no console error.

Also `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Strict-Transport-Security:
max-age=31536000; includeSubDomains; preload` on https (Cloudflare's HSTS setting for sendy.gg says the same, and
sendy.gg is submitted to the browsers' HSTS preload list: every subdomain must stay https), and `Permissions-Policy` allowing the gamepad, full screen, autoplay,
clipboard writes and capturing the game's own tab (the 2D map's picture or clip, `js/capture.js`: the browser asks the
player each time), and nothing else.

## The JSON-RPC routes for visitors (`gate/rpc.mjs`)

Reads (each checked for shape and size; calldata at most 128 KB, gas at most 30M):
`eth_chainId`, `net_version`, `eth_blockNumber`, `eth_call`, `eth_estimateGas`, `eth_getBalance`,
`eth_getCode`, `eth_getTransactionReceipt`, `eth_getTransactionByHash`, `eth_getBlockByNumber`
(whole transactions only on practice, where the Crier reads them; the testnet's Crier reads logs),
`eth_gasPrice`, and `eth_getLogs`.

- `eth_getLogs`: one to four addresses; on the testnet only the world's own contracts (the diamond,
  its facets and initialisers, the tokens, faucets, pairs and factory of the manifest) over at most
  `RPC_LOG_SPAN_MAX` blocks. On practice any address (a pocket diamond's crown history).
- `eth_accounts`: practice, your own account then the cast (accounts 1–7); testnet, the cast.
- `eth_sendTransaction`: practice, from your own account (limits, a preflight: nothing that would
  revert is mined, a gas ceiling) or from the cast (below); testnet, from the cast only (your own
  moves go through your wallet).
- `personal_sign`, `eth_signTypedData_v4`: practice only, and only for your own account (the
  practice sign-in and the Send ID).
- Everything else (the chain's controls `evm_*` / `hardhat_*`, `eth_sendRawTransaction`,
  `eth_getStorageAt`, filters, subscriptions, debug and admin) is refused: "not available to the
  game's visitors".

On the testnet the reads are shared for `RPC_CACHE_MS` (many visitors asking the same thing cost one
upstream call; a mined receipt is kept), and a visitor whose own move just landed reads past the
cache for 5 s. A read at a block number is that block's answer (shared per block, never with
"latest"; testnet.mjs never caches one): a screen that pins what it shows (a Sendling's loan offer at
the Valley Bank, a bid's outfit and pocket at Bazaar Offers) makes every read of one look at one
block, `chain.js` `headBlock()`, so two reads of it can't be one cached answer beside a fresh one. Calls that reach the testnet's RPC wait their turn at `RPC_UPSTREAM_PER_SEC`.
Measured on the stand-in: a cold page load of the testnet (title, wallet, into the game and 25 s
there) reached the RPC about 160 times beyond the server's own background reads (about one a second),
so at 20 a second one load takes about 8 s of the whole server's budget. A few visitors loading at
once wait their turn; a crowd waits longer, and past `RPC_UPSTREAM_WAIT_MS` a read is refused as
busy (the page retries it a few times).

## The cast's moves for visitors (`gate/cast.mjs`)

Who: a signed-in session of that chain's SendRH with a Send ID (wallet or email). Without one the
answer is "Sign in so the cast can act for you", and the page shows a Sign in button. Each move
sent is a line in `cast-moves.jsonl` (practice: the save's `visitors/`; testnet: `game/.testnet/`):
the Send ID, the session's wallet, the cast member, the target, the function, the value, the hash,
and what the move paid out. Never an IP, and each line encrypted (who asked isn't on-chain: the cast
signs; game/PRIVACY.md). Beside it, `pocket-code.json` records the runtime code hash of the pocket
diamonds each build that ran there forges (from the build's artifacts, `gate/cast.mjs` pocketCodeBook),
so a pocket an earlier build forged keeps its crown door after a later build compiles `Send` differently
(H1). It is seeded with `lib/pocket-code.json`: the builds from before that rule (5965e75, sendy.gg's build
before the Sendlings deploy), each entry derived from that build's own artifacts by
`node game/tools/pocket-code.mjs --add <artifacts> --commit <sha>` (`--check` verifies it), so a pocket forged
or lent under such a build keeps the door explicitly (V11). Not secret: code hashes only.

Where to, and what (decoded with the world's own ABI: the compiled facets of `lib/world.json`; every
rule is a table at the top of `gate/cast.mjs`):

| Target | Allowed | Refused |
|---|---|---|
| The diamond | A function of a facet on the cast's allow-list (`CAST_FACETS`: the world as it stood before the Sendlings group, less `RhAccountsLinkFacet`) that is itself classified, one by one, as `PRICED`, `KEEPS` or `SAFE` (each `SAFE` entry with why it pays nobody), or a function of another facet classified on its own the same way, with every address argument a cast wallet, the diamond or zero; a token, pair, quote, factory or collection argument may also be any world contract; the beneficiary of a permissionless action (`ANYONE_ARGS`: `lendingLiquidate.borrower`, `rugEscrowClaimRefund.account`, `farmRefreshBoost.account`, `premiumReconcile[Many]`, `vestingReleaseAll.beneficiary`) may be anyone; and in the cast's gifts (`TO_PLAYER`: `LedgerFacet.transfer`, `transferFrom`, `approve`, `lockVaultProposeOwner`, `vestingCreate`, `referralSet`, `referralUpdate`) the visitor's own playing address, priced. `LedgerFacet.transferFrom` may pull from the visitor themselves. | Every facet kept off the cast (`OFF_CAST`, each with why: the Sendlings group's and Bazaar Offers' facets, whose accepts, takes, loans and Fuel would pay a counterparty the visitor picks, unpriced, audit S2 of 78d93b3; and `RhAccountsLinkFacet`, since a link hands a cast wallet to the visitor's Send ID for good, #1 of f4d8199), and any facet in neither list (`cast.test.mjs` fails until a new facet is classified); every function of a facet on the cast refused one by one (`CAST_REFUSED`, each with why: what only the owner, the operator, a moderator or the diamond itself may call, and the SEND a visitor could have the cast pour into a pot it picks that no place funds: `airdropTopUp`, `partyStart`), and any function of a facet on the cast that nobody has classified yet (#11 of f4d8199: `cast.test.mjs` walks every non-view function of every facet on the cast and fails for one in no class); `DiamondCutFacet.*`, `OwnershipFacet.*`, any `*Admin*` facet, any `*Sweep*` function; anything naming a third address as recipient, holder or runner; anything else naming the visitor (whole positions, pools, LP, the cast's Send ID: `rhLinkOffer`, `dropTransferCreator`, `nftPoolProposeOwner`, swaps or liquidity paid to the visitor, …); `setOperator` to anything but the diamond; a buy, bid, purchase or swap that isn't priced (`BUY_LIKE`); selectors the world doesn't have. |
| The stand-in $SEND | `approve(diamond, …)` | everything else (`transfer`, `transferFrom`, approvals to anyone else) |
| The meme coins and the stand-in WETH | `approve(diamond or a coin's pair, …)` | everything else (`transfer`, `transferOwnership`, …) |
| The faucets ($SEND, WETH, each coin's) | `drip()` | `withdraw`, `configure`, `transferOwnership` |
| A coin's pair | `swapExactIn(…, to)` with `to` a cast wallet, at most 1 WETH or 2,000,000 coins in (`PAIR_CAPS`: the cast's own trades) | `skim`, `mint`, `burn`, `swap`, transfers |
| A pocket diamond the page forged (H1: its runtime code is a build's `Send` or `ImmutableSend`, and the function called is routed, in the pocket's own storage, to the world's `OwnershipFacet`) | `acceptOwnership()`; `transferOwnership(a cast wallet, or the visitor)`, only for the visitor who lent the cast that crown (V10: the previous owner in the pocket's latest `OwnershipTransferred` to a cast member, read from its own log) | everything else; another visitor's request to have a lent pocket handed on; a look-alike contract (whatever its `facetAddress()` answers); a real pocket whose owner cut the called function to other code, checked when the move is asked for and again just before it is sent (in the practice queue's step; on the testnet in the cast wallet's queue) |
| Anything else (plain ETH, a stranger's contract, a deploy) | nothing | everything |

**One function at a time** (#11 of the f4d8199 check). Every non-view function of a facet on the cast is in exactly one
class: priced (what it pays or puts up is read first and capped per move), kept (into a position the cast keeps),
safe (with why it pays nobody: the cast's own position or hero at play, a claim to the cast, permissionless upkeep, a
social or governance action, every address the cast's by the argument rule, a fixed price to the treasury, or a
role-only call a place shows being refused), or refused (with why). The moves that hand the
cast's items or value to a counterparty the visitor picks by an id are priced: a pledge to a visitor's loan offer
(`nftLoanAccept`, counted as an item put up, as is a pledge to the lend vault or a surrender there), a repayment
(`nftLoanRepay` at the loan's due; `lendVaultRepay`, `bnplPay` and `bnplPayOff` only of the cast's own loan or plan,
since anyone may pay anyone's), an arena's wager, and the SEND or ETH the cast puts into a pot or pool (`revenueDeposit`,
`polDeposit`, `feeRouterDepositFees`, `streamFund`, `restakingFundBonus`, `grantFund`, `bountyCreate`,
`airdropCreate`, `ladderFund`, `bribeDeposit`, `rugEscrowOpen`, and a `rugEscrowPostRefundRoot` other than the
office's own split for a launch the cast filed, counted at once), a sale of the cast's SEND at a minimum the visitor sets (`curveSell`,
`aggregatorSellSend`), the penalty of leaving the cast's own position early (`ladderEarlyExit` and
`ladderEmergencyWithdraw` at `ladderExitPreview`'s penalty, into a pot the visitor may draw from; `stakeEarlyWithdraw`
at `stakePosition`'s `earlyExitPenalty`, to the treasury; counted at once, since the measure sees the rest come back,
R8 of the c0b2dc9 check), and the cast's votes (below).

Round 3 of the c0b2dc9 check also refused or narrowed four moves that paid nobody of the cast's but handed someone
else's value to the visitor:

- `rugEscrowPostRefundRoot` (the cast as refunder posting the backers' split): the chain keeps no list of an escrow's
  backers, so the guard builds the Launch Escrow's own split itself, the place's fixed backers (Pepe 5, Paper Hands 3,
  Merlina 2 parts, `RUG_BACKERS`), each leaf from that escrow's own `rugEscrowLeaf` view, and lets exactly that root
  and total of 10 through for any launch, a third player's included: it pays only the cast (T21 of the a00ccec check,
  the owner's decision: "Let the place's own backers' split on another player's breached launch through. Allow only
  recipients the chain itself names as that escrow's backers, never a visitor-picked one"). Any other split names
  recipients the visitor picked: it goes through only for a launch the cast filed (priced as above), and is refused on
  anyone else's, the visitor's own included, since it would hand that seized escrow to whoever the visitor's list
  names (R2).
- `feeLockerAdd` (KEEPS) reads the locker's payees (`feeLockerGet`) and is refused unless every one is the cast: a
  locker can be handed to the cast with the visitor's payees already set, and a forever lock never gives the LP back
  (R7). No place asks the cast for it.
- `rhSetHandle` is refused for the cast (no place renames the cast; a rename would free the cast's own @handle for
  the visitor to take), and a cast member's `rhJoin` handle passes `handleGuard` in `practiceCast`, with no name
  exempt (R9; see "Names").
- `sequencerPost` is refused for the cast: an attester's "down" stops every Credit Union liquidation, borrow and
  collateral withdrawal for everyone. The place's own demo, the beacon refusing a cast member who isn't on the crew,
  is the page's preflight read (`eth_estimateGas` comes back with `SequencerNotAttester` and nothing is sent), so it
  plays as before (R10). Once the owner names Sendy, the shared worlds' radio crew only asks the beacon whether it
  would take his post (a dry run, `eth_call` from his account: nothing is sent, and the copy says why); Sendy posting
  for real plays on the game's own computer (T22). The Owner's desk can name Rugger too: then "Rugger fakes an
  all-clear" is the same dry run on the shared worlds ("Would Rugger's fake all-clear count?", with copy saying the
  owner named him and the cast never posts the beacon for a visitor), and on the game's own computer his post goes
  through, as an attester's does (U21). Each crew verb reads the crew and the beacon again when it is pressed: a
  verb drawn before the owner named someone (a draw can be 15 s old) sends and asks nothing and the station is
  redrawn, and the page never shows or scores a refusal of the game server's (the cast doesn't make that move, sign
  in) as the contract's refusal a verb is there to show (V20). The owner's own posts and the Owner's desk are the
  owner's wallet's moves, never the cast's.

**Cast votes** (R6, the owner's decision of 2026-11-17: "Don't refuse them: the places need them. Price them
instead"). The Grants Council, the Bounty Billboard and the Town Hall ask the cast to vote with its own veSEND, and a
vote moves nothing of the cast's, but what it decides is paid from a pot every player shares. So:

- A FOR vote on a grant (`grantVote(id, true)`) counts the grant's whole milestone payout (`grantAt`'s `sendTotal`
  and `ethTotal`) against the Send ID's paid-out SEND and ETH budgets (and everyone's), at once. A vote on a bounty
  entry (`bountyVote`) counts the bounty's reward (`bountyAt`'s `reward`, in its `rewardToken`) the same way. Each is
  capped per move like a price (`CAST_PAY_SEND_MAX`: on the testnet a grant above 5,000,000 SEND is refused).
- It counts **once per grant (or bounty) per Send ID per UTC day**, not per vote: a grant pays out at most once,
  however many of the cast vote for it, so six cast votes on one grant can move no more than one does, and counting
  each would charge the Council's own default grant (2,000,000 SEND) six times over for no protection. The charge is
  held by every reservation that named it and given back only when the last of them is refused before sending, so a
  vote that fails its preflight can't strip it from one sent beside it. A second Send ID asking about the same grant
  pays from its own budget. A vote on a grant or bounty already charged today for that Send ID costs nothing more, so
  the paid-out budgets never refuse it, not even when that charge itself filled the day: the rest of the Council or
  the crowd still votes (T8 of the a00ccec check, the owner's decision). Anything new still meets the used-up day.
- An AGAINST vote and every gauge move (`gaugeVote`, `gaugeCommit`, `gaugeReveal`, `gaugeCancelCommit`) count one
  each against `CAST_VOTES_PER_ACCOUNT_DAY` (default 20), with no value.

The places' own flows fit a fresh visitor's day with room to spare: the Council's default grant (2 × 1,000,000 SEND
for Farmer Send) and Merlina's (1,000,000), the Billboard's default reward (1,000,000) and the Town Hall's six gauge
votes come to 4,000,000 SEND of the testnet's 10,000,000 and six of the 20 votes (`game/gate/test/cast.test.mjs`, read
from the places' own source; `test/cast-votes.ts` runs the Council's flow through the guard on a real diamond and the
grant passes). A grant of 15,000,000 SEND to the visitor's second wallet is refused on the testnet (past 5,000,000 a
move) and counted at 15,000,000 on practice.

**Prices, read before sending** (`PRICED`, one table). A counterparty sets these, so a visitor could
list something at an absurd price and ask the cast to buy it. The guard reads what the move would pay
and refuses it above the per-move cap (`CAST_PAY_SEND_MAX` / `CAST_PAY_ETH_MAX`, practice's
`PRACTICE_CAST_PAY_*`):

- the max-price argument, in the listing's currency from its view: `bazaarBuy` (`bazaarListing`),
  `auctionBuy` (`auctionGet`), `positionMarketBuy` (`positionMarketOrder`), `dropMint` (`dropAt`),
  `nftPoolBuy`, `lendVaultBuyDefaulted`, `premiumSubscribe`, `rhBuyOut`;
- the listing's own price: `exchangeBuyHero` (`exchangeListing`), `bnplOpen` (`bnplListing`: the whole
  plan, since its installments follow), `shopBuy` (`shopOffer` price times the quantity);
- what goes in: `curveBuy`, `aggregatorBuySend`, the `ammSwap*` four, `feeRouterSwap`;
  `treasureSwap` is items for items by the owner's own recipes;
- the cast's gifts to the visitor: the amount of `transfer`, `transferFrom`, `approve` and
  `vestingCreate`, and a locker's contents (`lockVaultGet`) for `lockVaultProposeOwner`. An item
  (hero, gear, treasure) goes at most 5 to a move and `CAST_ITEMS_PER_ACCOUNT_DAY` a day; LP and
  stakes never go to a visitor.

- what the cast puts up for sale at a price a visitor may set, and then buy with their own move:
  `positionMarketList` and `positionMarketUpdatePrice` count the stake position's SEND (`stakePosition`)
  as paid out at once; `bazaarList`, `bazaarListLot`, `bazaarUpdatePrice`, `exchangeListHero`,
  `auctionCreate`, `bnplList` and `nftPoolSell` count their items against the day's items; LP and
  stakes as tokens are never listed for a visitor;
- whoever takes it gets the principal: `nftLoanCreateOffer`; and an NFT pool's ETH (`nftPoolCreate`,
  `nftPoolAddLiquidity`).

A function named like a buy, a bid, a purchase or a swap (`/Buy|Bid|purchase|swap/i`) that isn't in
`PRICED` is refused, so a market facet added later can't slip past.

**Positions the cast keeps** (`KEEPS`): `stakeLock`, `stakeLockWithHero`, `stakeIncreaseAmount`,
`ladderStake`, `ammAddLiquidity`, `ammAddLiquidityEth`, `lockVaultLock`, `lockVaultIncrease`,
`lendingSupply`, `lendingDepositCollateral`, `lendVaultDeposit`, and `ledgerWithdrawSend` /
`ledgerWithdrawEth` (into the cast's own wallet, where only an approve to the diamond and a pair's swap
reach it), and `feeLockerAdd` (only into a locker whose every payee is the cast, R7). Their amounts are capped per move like a
price, and what the measure sees leave up to those amounts isn't counted as paid out: the position is still
the cast's, and only the cast's own guarded moves take it out again (or list it, which counts).

**Paid out, measured.** Every visitor-requested cast move is wrapped in a measure: the cast member's
ledger SEND (id 2) and ETH (id 1) just before the send and again after the receipt, inside that
wallet's own send queue (practice: the server's one queue; testnet: `testnet.mjs signedSend`'s
per-wallet queue, which waits for the receipt), so concurrent moves can't blur it. ETH counts what the
move carried too (payable functions wrap it into the ledger first). The decrease counts against the
Send ID's and everyone's daily budgets (`CAST_PAID_SEND_PER_ACCOUNT_DAY`, `CAST_PAID_ETH_…`,
`…_GLOBAL_DAY`, and practice's `PRACTICE_CAST_PAID_*`). An approval or a locker handed to the visitor
counts when it is made, since the value leaves later in the visitor's own move. A priced move that
wouldn't fit what is left is refused before it is sent; once a budget is used up, every cast move for
that Send ID (or for everyone) is refused in words until 00:00 UTC. The measure counts decreases only,
less what went into the cast's own positions (`KEEPS`).

Value: only into the diamond's payable functions, at most `CAST_VALUE_MAX` game ETH a move on the
testnet and `PRACTICE_CAST_VALUE_MAX` on practice. Gas: at most `CAST_GAS_MAX`, by the server's own
estimate. Budgets per UTC day: `CAST_MOVES_PER_ACCOUNT_DAY` moves and the chain's per-account ETH
per Send ID, `CAST_MOVES_GLOBAL_DAY` and the chain's global ETH for everyone (a move refused at its
preflight gives its share back), and `CAST_VOTES_PER_ACCOUNT_DAY` gauge and AGAINST votes per Send ID, on top of
the paid-out budgets above.
Rugger's raids are refused at their preflight, by the contract, before the guard sees them.

How the list was made: from every cast send in the client (`sendAs`/`send`/`pocketSend` with a
cast `from`: grep), then checked against a sweep that pressed the cast's verbs in every place on this
machine's practice world (156 verbs in 50 places) and recorded each of the 197 transactions the page
sent from a cast account; each was run through the guard. The practice ETH caps were set from the same
sweep (its largest cast move carries 10 ETH). Rugger's raids (the diamond's cut, crown and admin) are
the only refusals left: for a visitor the contract refuses them at the page's own preflight first, so
they still read "Raid blocked".

Then the same sweep as a practice visitor with a Send ID, through the guard itself and every default:
137 cast verbs pressed, 121 cast moves asked for, all through (no guard refusal), and what they paid out
was measured at 119.5M SEND (91M of it swaps, Rugger's crash among them) and 11.4 ETH for that one Send
ID. The practice budgets are sized from that; the
testnet's are sized from the cast's own holdings (about 20M SEND and 0.003 ETH each, the faucet's 10M SEND
a day), not measured.

## The shared practice world

- **Accounts** (`gate/visitors.mjs`): `POST /api/visitor` (the title's "Play practice") makes a key
  for the browser, encrypts it (AES-256-GCM, the save's keyring: game/PRIVACY.md) in `<save>/visitors/visitors.db`
  (0600 in a 0700 folder) and binds it to the `forge_visitor` cookie (only its SHA-256 is stored).
  The account is funded once: `PRACTICE_VISITOR_ETH` of practice ETH (a journaled
  `hardhat_setBalance`, `{"k":"fund"}` in `journal.jsonl`, replayed at the same point on a restart),
  then the world faucet's $SEND drip, sent from the account itself. The owner's balance is never
  touched: account #0 is this machine's own player, and 10,000 ETH would serve about a hundred
  visitors. The account sends as an impersonated sender of the in-process chain (journaled and
  replayed like every move).
- **Email** (`PUBLIC_EMAIL=1`): an email sign-in on practice keeps the browser's account with the
  login (`POST /api/visitor/claim`); a sign-in from another browser takes that account over.
- **Saves**: `<save>/visitors/saves/<account>.json`, one per account, encrypted. This machine's own
  page keeps its `progress.json` (encrypted too).
- **Real time**: the practice chain's clock is everyone's, so there is no time machine for visitors
  (`NET.timeMachine` false: time verbs hide, waits count down). This machine's page still has it, and
  its jumps move everyone's clock.
- **Moves**: every visitor move is preflighted (nothing that would revert is mined, so it never
  reaches the journal) and journaled.
- **Sign-up**: the title's "Sign up and play" makes the account, then one screen takes the @handle, the
  two ticks the contract records (18 or older, the terms) and one button: the visitor arrives with a
  Send ID, seen by others and able to chat. "Skip the Send ID for now" plays with the account as a
  guest in the world (the ID Office makes the Send ID later).
- **Guests** (`public/js/engine/guest.js`): the title's "Explore as a guest" makes no account at all,
  saves nothing and counts against no cap. A guest walks the 3D world and sees everyone (the world
  socket takes them as an invisible guest who can't chat) and opens every place's page; a move
  (`act`) offers "Sign up" instead of a refusal, and the HUD, the world's banner and "My Send ID" say
  "Sign up" where a player sees "Get your Send ID". "Sign up" returns to the title's sign-up screen.

### Sign in with SendRH.com (`gate/sendrh-connect.mjs`)

One account on both sites (owner, 2026-11-03). SendRH.com's "Sign in with Send" provider (OAuth 2.0 + PKCE +
OpenID Connect, built on sendrh.com) signs the visitor in there; this game is a confidential client of it.

- **The button** ("🔗 Sign in with SendRH.com": the title, the guest banner, the guest prompt) shows only when
  `game/.public-connect/sendrh-client.json` exists (`{ "client_id", "secret" }`, 0600, never in git; another mode is
  ignored). `/api/config` says `sendrhConnect`.
- **The flow:**
  - `GET /api/sendrh/connect` seals a state and a PKCE verifier (the save's keyring) in a 10-minute `forge_sendrh`
    cookie (HttpOnly, SameSite=Lax, Path=/api/sendrh, Secure), then 302s to `<base><authorizePath>` with S256.
  - `GET /api/sendrh/callback` checks the state (constant time), trades the code at `<tokenPath>` (form-encoded,
    `client_secret_basic`, the verifier, no Origin, the honest UA), and reads the claims at `<userinfoPath>`.
  - Then the link, and a redirect to `/` with the `sendrh_outcome` cookie (`ok`, `cancelled`, `expired`, `busy`, `taken`,
    `taken-other`, `full`, `error`: a code only, never words, which the page turns into its own sentence, so a link
    can't put someone else's wording on the game), which the title reads once (or, from
    a place of the game, `?back=<place>` comes back to `/<place>` and that place reads it: only a place id, by
    `^[a-z][a-zA-Z0-9]{0,23}$`, is ever kept, and the address is that place's one word).
- **"🦊 Connect wallet (SendRH account)"** (owner, 2026-12-02: "Allow users to connect to the game with their wallet that
  verifies their SendRH.com account if a user used their wallet to create an account"), beside the button on the title and
  in the ID Office's connect card (`js/sendrh/wallet.js`): no trip to sendrh.com, so a phone whose browser loses the trip
  cookie on the way back (Safari, a wallet app's own browser) signs in too.
  - `GET /api/sendrh/wallet?address=` answers an EIP-4361 message for the game's own host (`walletMessage`: Robinhood
    Chain 4663, a 24-hex nonce, 5 minutes, `Resources: - <base>`) and seals its SHA-256, the wallet and the time in a
    `forge_wallet` cookie (HttpOnly, SameSite=Strict, Path=/api/sendrh, 5 minutes).
  - The page picks a wallet the way SendRH.com does (EIP-6963 with `window.ethereum` folded in; a list when there are
    several; on a phone with none, "Open in" links into MetaMask, Coinbase Wallet, Phantom or Trust), signs with
    `personal_sign` as hex (one plain-text retry), and a 4001 is cancelled, said as nothing.
  - `POST /api/sendrh/wallet { address, message, signature }` checks the cookie (that message, that wallet, under 5
    minutes; spent either way), then sends it to sendrh.com's `POST /oauth/wallet` (`walletPath`) with
    `client_secret_basic` and the scope. sendrh.com proves the signature (a key, or ERC-1271/6492), spends the nonce,
    and answers the userinfo claims (then the callback's link: `linkIdent`), `consent_required` / `login_required`
    (`consent`: the page takes the usual trip once), `no_account` (`none`: "Create your SendRH account with this wallet"
    opens `<sendrhSite>/?join=wallet`, from `/api/config`), `invalid_signature` (`bad`, with sendrh.com's words).
  - 30 a minute per address (`WALLET_PER_MIN`, both steps), and each answer is logged as
    `sendrh connect: wallet sign-in: <outcome> (<why>) (<device>)`.
- **The link** (`visitors.sendrhLink`, table `sendrh_links`):
  - The provider's `sub` is stored as a SHA-256 only.
  - An account seen before takes over its practice account in this browser (one browser at a time, like the email
    claim).
  - A new one links this browser's unlinked practice account, or makes one. A sign-in is exempt from the
    per-network cap; everyone's daily ceiling still holds.
  - **An account that already plays is linked, never swapped** (owner, 2026-11-03: "If someone already has an account
    made without using their Send ID, allow them to connect their SendRH account easily in the send ID office and on
    the user's profile"). When this browser's practice account already has a Send ID, the flow links THAT account.
    If the SendRH.com account is already connected to a different practice account, or this one to a different
    SendRH.com account, nothing changes on either side and the answer says so (`sendrh=taken`, "This SendRH.com
    account is already connected to another practice account…"). A browser with no practice account, or one with
    no Send ID yet, still signs in to the account a SendRH.com account already has (the title's sign-in).
  - Each sign-in refreshes the @handle, Send ID, Send Power, level and title, the fields the owner chose, and the
    profile picture (below).
- **Send Power is SendRH.com's alone** (owner, 2026-12-04, the Send Power plan: "make a user's send power in the game be
  tied to the user's actually send power from their Verified SendRH.com Account. Only send power earned on SendRH.com
  counts"). The game asks for `offline_access` too ("Stay up to date for 30 days" at sendrh.com: refresh tokens, 30
  days from the sign-in, rotating, a reused one revoking the sign-in). A refresh token the trip brings is kept sealed
  in `sendrh_links.refresh` (the save's keyring), and while the member plays (`GET /api/sendrh/me`, and the world's
  looks every 30 s through `badgeOf`) `live()` reads Send Power, level and title again from userinfo at most every
  10 minutes (`LIVE_MS`): the access token kept in memory for its hour, else one refresh (the new refresh token sealed
  in place of the old at once), one at a time per member. `invalid_grant` (revoked, past its 30 days, used twice)
  drops the token: the last number stands, and `me` says `reconnect: true`; an outage keeps it and waits its 10
  minutes. "Reconnect to keep it live" is the trip with `?live=1`, which asks sendrh.com to show its boxes again
  (`prompt=consent`), so a member who left the box unticked can tick it. A wallet sign-in brings no tokens and keeps
  the one the link has. This number is the only Send Power the game shows: the HUD meter, nameplates (with the ✓
  sendrh.com badge), the Send ID panel, the account sheet and the Send Power Tower; others' come from the server's
  badge, never a page's claim. Nothing in Sendy Universe earns Send Power: everything there is XP toward one level
  (`game/meta/xp.mjs`: the chain's `RhPointsAwarded` amounts summed by a walker of its own, plus the scores the
  server keeps, each a fixed XP up to a daily cap, plus what the player's Sendlings earn, one for one; never going
  down; `uxp_credit` records what the Sendlings' past XP gave each Send ID, before and after; at the switch every Send ID floored at the
  higher of its on-chain level and its save's old local level).
  - **A verified member?** (owner, 2026-12-13: "Anyone with a SendRH verified account can make their own custom world"). A trip
    of its own, `/api/sendrh/connect?only=verified`, asks for `openid send.verified` alone: yes or no to "has a wallet of
    theirs passed the holder check". Every box at sendrh.com starts unticked, so a new question in the sign-in's own list
    would have every member tick all the others again; asked apart, their earlier answers and tokens stand. The answer is
    kept in `sendrh_links.verified`, on the link this player already has, and `verifiedOf()` says `ok`, `connect`, `share`
    (connected, but never told), `verify` (not yet) or `later` (nobody can say now, never read as "no"). The World Kit's
    `create` and `publish` need `ok` (`game/KIT.md`).
  - The practice Send ID is made (or renamed) in their sendrh.com name when it's free. `@send` is never renamed away.
- **Names** (the owner's choice: a member's @handle is theirs):
  - `handleGuard` refuses a sendrh.com member's handle to anyone else, wherever a practice handle is set: the
    visitor's own `rhJoin`/`rhSetHandle` (`HandleReserved` in `practiceOwn`), a cast member's `rhJoin` asked for by a
    visitor (`HandleReserved` in `practiceCast`, with no name exempt: a cast wallet is never the member, R9; the cast's
    `rhSetHandle` is refused outright), the relay (`rhSetHandle`), and the email sign-up. A move whose calldata
    doesn't decode strictly never reads as "no name": it is refused as non-canonical first (round 4, "Canonical
    calldata" below), and `handleOf` answers `UNREAD_HANDLE`, which the rule refuses, behind that.
  - A handle set where no check before a move can see it (from inside a contract: a forwarder a visitor deployed, a
    constructor, a callback) is judged after the fact, from the chain's
    own events, and a member's name held by a Send ID that isn't theirs is taken back by the operator (round 5, G2:
    "Handles a Send ID took" below).
  - It asks `<handlesPath>`, with results cached 10 minutes. If sendrh.com can't be reached, it refuses for now:
    fail closed (before a move; after the fact an outage changes nothing: the name waits for an answer).
  - Their own sendrh.com name is always theirs: the link of the browser making the move, or of any practice account
    whose wallet is one of the Send ID's wallets (a member who plays from two browsers, round 5's U8).
- **The badge:** the world socket's player card carries `badge: { site, sendNo, points, level, title, live, picture? }`
  (the member's Send Power from SendRH.com) and `lv: { level, title }` (the Sendy Universe level), and nameplates read
  "✓ sendrh.com #N · ⚡ 12.3k · #42 · Lv 7 · Coin Curious". `GET /api/sendrh/me` gives this browser's link (with when it was linked and last refreshed),
  and `GET /api/sendrh/badges?accounts=1,2` (at most 50) the badges of other Send IDs, for their profiles: 600 ids
  a minute per visitor address, ids past the last Send ID answered without a chain read, at most 5,000 badges kept.
- **The profile picture** (owner, 2026-12-04: "If a user has signed in with their SendRH account, display their
  profile picture from SendRH as their Profile picture on Sendy.gg"). The game asks for `send.picture`; its `picture`
  claim (an address on sendrh.com's own `/uploads/`, anything else dropped) is kept as the file name in
  `sendrh_links.picture` at every sign-in, the trip's and the wallet's, and a sign-in without it clears it.
  - The page never loads it from sendrh.com (its CSP is `img-src 'self'`): `GET /api/sendrh/picture/<name>` fetches
    it server to server, only a name some link holds now, an image by its bytes (PNG, JPEG, WebP, GIF, AVIF), at most
    3 MB, kept in memory (16 MB in all, read again hourly), 60 reads from sendrh.com a minute per network tag and 120
    in all. It is served `private` (no shared cache keeps a picture taken back), `nosniff`, sandboxed.
  - `GET /api/sendrh/me` gives `picture` (that address, or null) and `pictureAgain`: a link from before the game asked
    for it (`picture_asked` 0), which shows "Sign in again to bring your SendRH picture" where the picture would be.
    The trip shows sendrh.com's box for any scope the member hasn't answered, so after it no picture is their answer;
    a wallet answer says so only when its `scope` carries `send.picture` (a box never shown isn't in it).
  - The badge carries it too (`badge.picture`), so others see it: the HUD avatar, the Send ID card and the world's
    account panel, nameplates in the world, Around you, chat lines, friends, Send Wall / Plaza / Halls / Squads
    avatars (`wall.js avatarOf`), the XP and Season boards, and the Send Marketplace profile
    (`js/sendrh/face.js`: a round crop over today's face, which stays underneath and shows if it won't load).
- **Starting the flow** (`GET /api/sendrh/connect`) is refused when the browser says another site sent it
  (`Sec-Fetch-Site: cross-site` or `same-site`): only the game's own page, or an address typed in, starts it. When
  the practice chain can't say whether this browser's account already has a Send ID, nothing is linked
  (`sendrh=busy`), rather than guessing.
- **Connecting from the game** (`js/sendrh/connect.js`), only when `sendrhConnect` is on and for a visitor with a
  Send ID (a guest gets the sign-in button): the Send ID Office's 🔗 SendRH.com station ("Connect your SendRH.com
  account": what it shares, that the Send ID takes the sendrh.com @handle when it's free, that nothing else
  changes), your own profile card and the account sheet. Connected, they show "✓ Connected: sendrh.com #N", the
  Send Power, when it was last read, and ↻ Refresh (the same trip), or ↻ Reconnect to keep it live. Other people's profiles show
  their "✓ sendrh.com #N" badge, read-only.
- **Pictures and clips to the Send Wall** (owner, 2026-11-25; `js/capture.js`, `POST /api/sendrh/post`). Anywhere in
  the 3D world a player takes a picture (P, then 📸 Take picture) or records a clip of up to 30 s (🎥, or R: the
  world's own canvas through `captureStream` + `MediaRecorder`, never the HUD); on the 2D map the 📸 button uses the
  browser's own tab capture (`getDisplayMedia`: the browser asks first; phones have none and are told so). A preview
  then offers ⬇️ Download, or 📤 Post to my SendRH.com profile, saying first exactly what goes where.
  - Posting needs a link whose member ticked sendrh.com's `send.post` box ("Post pictures and clips you choose to your
    Send Wall"). The token answer's `scope` says so at the callback; the link then keeps sendrh.com's id for this game
    sealed (`sendrh_links.post_sub`, the save's keyring) with `post_ok`. Without it the sheet offers Connect / Allow
    posting (back to `/world`: `?back=world`), and a guest Download only.
  - The route checks before anything leaves: same-origin, the type by its bytes (PNG, JPEG, WebP ≤ 8 MB; WebM, MP4
    ≤ 16 MB), the length, a caption ≤ 280 characters (`X-Caption`, URI-encoded), one post in flight per visitor and 3
    in all, 5 posts in 10 minutes and 20 a day per visitor, 10 in 10 minutes per network tag, 200 an hour in all.
    Then sendrh.com's `POST /oauth/wall` (client_secret_basic, JSON `{ sub, text, media }`), which applies the site's
    own rules. Its `not_allowed` forgets `post_sub` here (the sheet asks to allow it again); `needs_proof` (the $100
    check) is said as such; neither ever shows sendrh.com's own words about anyone else.
- **Settings** (`gate/config.mjs` `connect`):
  - `SENDRH_CONNECT_BASE` (https://sendrh.com) and `SENDRH_CLIENT_FILE`;
  - `SENDRH_AUTHORIZE_PATH`, `SENDRH_TOKEN_PATH`, `SENDRH_USERINFO_PATH`, `SENDRH_HANDLES_PATH` and `SENDRH_WALL_PATH`;
  - `SENDRH_SCOPE` (default `openid send.handle send.picture send.id send.power send.post`).

  The provider's final names are a setting.

### AirDrop Parties

A visitor with a Send ID hosts and redeems from their own practice account: `partyStart` (after an approve and
a ledger deposit when the ledger holds too little for the party and its start fee), `partyRedeem` and `ledgerWithdrawSend` are the visitor's own
moves, preflighted and journaled like any other, never the cast's and never relayed. Catches are credited by the
practice chain's operator (account 9) in `partyCollect` batches, each a journaled move (a party of 100 drops
caught in ones and twos is a few dozen lines of the journal), plus one price observation every 15 minutes while
a party is open or an AirDrop wallet holds SEND. Guests see every drop but catch none.

### Addresses (`public/js/routes.js`, pinned by `meta/test/routes.test.mjs`)

Every page is one word of lowercase letters: `/world`, `/map`, `/about`, `/whitepaper`, each place at its id in lowercase
(`/forge`, `/idoffice`, `/herodrop`), and the realm's pages. A place's tab, the Menu's verb, the door you came in by and
whose clubhouse ride in `history.state`, never the address. Old addresses keep working for good: `/index.html`, a wrong
case or a trailing slash, and `/realm/…?area=` 301 to their word; an old `#world` or `#loc/<id>/<tab>` turns into its
path in the page (`js/nav.js`). The API, the files and `/api/sendrh/callback` (sendrh.com's registered return) are unchanged.

### The Kingdom Realm (`meta/realm.mjs`, `contracts/realm/REALM.md`)

The 3D realm's pages are static files under `public/realm/`, each at one word (`/kingdomrealm`, `/kingdomsea`, an area
by its sign: `/kingdomfields`, `/monsterlair`, ...; `public/js/routes.js`; the old `/realm/world3d/?area=…` 301s there); they run under the same Content-Security-Policy as the game (the
same import map, no inline script, nothing from another host). A visitor's realm calls go to
`/api/rh/meta/realm…` and the realm's rooms are a second WebSocket path, `/api/rh/realm?room=…`, upgraded with
the world socket's Host, Origin and per-address checks. Only the realm's own rooms open (the open world, the
arena, an area, a plot's clubhouse `clubhouse-1`…`-99`: `realm.mjs` `ROOM`), so there is no made-up room where
strangers talk out of sight, and realm chat keeps the world's mutes and daily chat budget. A guest plays from the
browser, earns no loot and only watches a room. A Send ID's save, loot and plot farm are kept in the net's `meta.db` (game state, no IPs). The
operator grants a Send ID's loot on-chain (`realmGrant`) only when the player asks, within each material's day on
the diamond; the realm's relayable moves (`realmJoin`, `realmEquip`, the plot leases) count against the relay's
own `realm` bucket (40 in ten minutes). The cast never plays the realm (`gate/cast.mjs` `OFF_CAST`). Its art is
Sendy's own, loaded from the same files the Universe uses (`models/meta`, `models/wardrobe`, `img/wardrobe`):
`realm/lib/sendy3d.js` makes its heroes Sendlings, its monsters Glitches and its townsfolk Sendy's NPCs.

### The owner: @send (`gate/owner.mjs`)

Nobody who plays is the owner: the first visitor to forge is a practice account like any other. The
server's key builds the world, so it starts as the diamond's owner, and takes the handle `send` as
Send ID #1 on the first page load after a (re)build. The contracts keep that name, in any capitals,
separators or lookalikes (`Send`, `s3nd`, `5_end`…), for the diamond's owner alone
(`RhAccountsRules.isOwnerName`): a stranger's `rhJoin`, `rhSetHandle` (direct or relayed) and an
email account's `rhVouch` are refused, and the handle check shows it as reserved.

The person who runs this machine claims @send once, from their own browser on the public game:

1. Read the one-time code on this machine: `cat ~/SendSolidityTest/game/.public-save/owner/OWNER-CODE.txt`
   (0600 in a 0700 folder; it never leaves this machine, and only its SHA-256 is kept in `owner.json`).
2. On https://sendy.gg, from a practice account with no Send ID yet (a private window is a fresh one):
   Play practice, type the handle `send`. The sign-up button gives way to "Owner code"; enter it.
3. `POST /api/owner/claim` checks it (constant time; 5 tries an hour per address, 30 a day in all),
   then links that practice account to @send as its primary wallet, makes it a moderator, hands it
   the diamond (`transferOwnership`, then `acceptOwnership` from it) and unlinks the server's key, which
   takes a Send ID of its own in the same turn of the queue (below). Each step checks first, so a claim
   cut short carries on where it stopped. The code file is then deleted, and a second claim is refused (409).

Every published account holds a Send ID of its own (the owner's decision 1(b) of round 4, `game/published.mjs`), so
the chain itself refuses to link one into anyone's (`RhWalletTaken`), whatever path the consent takes: a visitor's own
move, the cast, or a contract of theirs that forwards the call, which no calldata check on this server can see. A new
world gets them in @send's setup, right after @send (#1): the cast with their @handles (`Sendy`, `Rugger`, ... when
allowed by the SendRH.com name rule; a name already taken on-chain gets the client's `ensureCast` fallback,
`<handle>_NNN`), #8-19 with none, all in one turn of the queue before any visitor has a practice account. The claim gives
the server's key one as it leaves @send. A world built before the rule gets them once from `PRACTICE_UPGRADE` (after
the modules): on sendy.gg that is #0 and #8-19. Each join is an `rhJoin` from that account, journaled.

**SendRH.com down while the cast join (round 5, U13).** SendRH.com's name rule is asked before the queue's turn; when it
can't answer (down, slow, or answering something else), that cast member is not joined with no @handle: it waits, and
so do visitor moves (`WorldSetup`, below), while the server asks again every 30 seconds by itself
(`owner.mjs PUBLISHED_RETRY_MS`), page loads or not. Once SendRH.com answers, the cast join with their @handles. After
10 minutes of outage (`CAST_HANDLE_WAIT_MS`) a waiting cast member joins with no @handle so the world can be played, and
any cast member holding a Send ID with no @handle (that one, or one a world built during an outage on older code joined
with none) takes its own @handle (`rhSetHandle`, from its own wallet, journaled) as soon as SendRH.com answers that it
isn't a member's; if someone took the name first, the client's fallback `<handle>_NNN`, judged by the same rule (round
6, V17). When that wait began is kept in the save (`owner/cast-wait.json`), so a restart doesn't start the 10 minutes
over (V18; the gate keeps waiting for the cast too, rather than letting visitors play while a cast wallet has no Send
ID: a visitor's contract could link it, with a consent its published key signs, where the gate can't read the call).
The waiting cast's names go to sendrh.com in one request (round 7), so a hanging sendrh.com holds a move for one
timeout (10 s), not one per cast member.
At a claimed world's start the server joins only a cast member that way; any other published account found without a
Send ID is the gate's self-heal's (below).

**House Send IDs (round 5, the owner's decision on U14).** Nobody plays these accounts, so their Send IDs are the
house's, not players': a published account's OWN Send ID (a wallet account whose only wallet, and primary, is that
account; never @send, the owner's) is one. World.json's `published` record is the one list
(`game/public/js/house.js`; the page reads it with the world, `GET /api/world`): `accounts` (every published account's
Send ID), `house` (the house's Send IDs, the cast's included) and `notHouse` (any that isn't, with why). After the joins,
in the same turn, the diamond's owner marks every house Send ID not marked yet on-chain
(`RhPointsFacet.rhSetHouse(ids, true)`: the bit `RH_FLAG_HOUSE`, 16, in the account's flags, which nothing an account
holder calls can clear). What that changes:

- **The race and the boards.** A house Send ID still earns what others' moves pay it: its join's `connect_wallet` (150
  Send Power, once per wallet ever; #0's was spent when it founded @send), a follow's `be_followed` (15, a race kind),
  a reaction's or a vote's (`react_get`, `vote_get`), the cast's own NFT-loan offers' `game.nftLoan.lend` (the two
  offers on sendy.gg were posted by cast #4, Diamond Dave, for visitors; `lib/seeds/farms.ts` seeds deployer offers only
  on the testnet), and the deployer's own SEND deposits on the ledger (a seed's `ownerLedgerSend` when the owner isn't
  the deployer) earn `game.ledger.deposit` for its Send ID. But a marked one holds no place on the all-time board or any
  week's Biggest Sender board (every award moves its account on the boards through `rhSettleDecay`, which takes a house
  account off them instead, so none pushes a player off the ten), and a week's settle passes it over: no rank, no
  rung, no prize, and the players below it keep their order. Marking also takes it off last week's board while that
  waits to be settled. Unmarked (`rhSetHouse(ids, false)`), it is back by its points.
- **Every player in its place after the step (round 6, V14, the coordinator's decision).** Each new Send ID's join pays
  it 150 for the race before the mark can take it off, so on a full board the joins push every player under 150 off
  this week's board (and off the all-time top); and before the step the cast's Send IDs held places that players were
  kept from (on sendy.gg, #18 and #20 were off the all-time top while seven cast places were in it). Right after the
  marks, in the same turn of the queue, the step moves every Send ID that isn't the house's, has points this week or
  all-time, and is off a board its points give it a claim on (`rhSettleDecay(id)` from the owner, open to anyone; one
  already on every board it has points for is left alone), so the places the marks free go to the players. Over 60 such
  moves it keeps to the boards' worth (the all-time top's 20 and this week's 10, highest points first) and logs the
  rest, who come back at their next award. The log says `Send Power boards: Send IDs #… moved again after the house's
  marks (rhSettleDecay)`. The same runs after every mark the server makes: the upgrade's step, @send's setup, the
  claim (the server's key's own join), a cast member's late join (U13) and the gate's self-heal.
- **The owner's lever holds (round 6, V25).** A mark the owner takes off on Send Power's Owner's desk
  (`rhSetHouse(ids, false)`) is never put back by the server: the chain's `RhHouseSet` events say which marks the owner
  took off (the server only ever marks), so a later start or `PRACTICE_UPGRADE` leaves them (`house Send IDs #… stay
  unmarked: the diamond's owner took their mark off`). World.json records them (`published.houseOff`, and `houseOn` for
  any other Send ID the owner marked), again as soon as the log walker reads the event (a burst of marks, up to 64 in one rhSetHouse, records once, and the walker never waits on it: round 7 P3), so the page's lists follow the
  chain: an unmarked Send ID is listed as a player, an owner-marked one is left out.
- **The page's lists of players** leave the house's Send IDs out: the Send Power Tower's Biggest Sender (the live week
  ranked as its settle will rank it; a settled week as it was paid, by its `RhWeekPrize` events: round 6 V16) and Hall of Fame, Season Hall's board
  (since 2026-12-13 the chain's own board passes over them too, so the crowns and the pot go to players only:
  contracts/seasons/SEASONS.md "Only players win"), the ID Office's newest list, and the Frens Plaza's suggestions and Follow all suggested. The cast stay where the cast is
  the content: their own places, their posts, the realm ranking, and the Plaza's Who to follow (after the
  players). The Rally's boards list Sendlings, not Send IDs (a house Send ID can't submit one), and the ID Office's Find
  answers exactly what is typed.
- **The handle reconciler** (`gate/handle-watch.mjs`) reads the same list (`house`, the published accounts' own Send
  IDs, whatever the owner's marks) for its "house Send ID: the owner decides".
- **A published account inside someone else's Send ID (round 5, U12)**, for instance one a visitor linked into theirs on
  5965e75 before the rule reached sendy.gg, is never recorded as done or as the house's: the upgrade's plan and run log
  `WARNING: … published account #n (0x…) is a wallet of Send ID #m (…), not a Send ID of its own: … the owner decides`,
  and world.json keeps it under `published.notHouse`. It doesn't stop the upgrade (the update's rehearsal shows the
  line, it doesn't fail on it; the coordinator's decision 3 of round 6): the account sits inside a Send ID, so the
  chain refuses to link it anywhere else, and nobody can send as it on the public game. The game never unlinks it,
  and since round 6 it never lets that Send ID unlink it either (below, "Published wallets"); unlinked anyway, through
  a contract of that Send ID's, the gate gives it a Send ID of its own before the next move. Undoing the link is the
  owner's call.

Nothing changes for the operator: none of its transactions (relays, vouches, Rocket Run's commits and reveals, the
Sendlings keeper's settles, the prize draw's re-arms) reads its own Send ID. This machine's own game (not public) is
left alone: its player plays as one of these accounts.

The practice chain's built-in accounts (the server's key, the cast, the operator) come from a published test
mnemonic, so anyone can sign as them. On the public game none of them may sign in, a session one of them made
earlier is over, and no role (moderator, picture reviewer, owner) is ever drawn from one, even when it is linked
behind someone's account (`refuseWallet`, `sessions.roleWallets`). The world's seed names the server's key a
moderator: the claim's last step revokes that, and a world claimed before this rule has it revoked once when the
server starts (`owner.mjs revokeServerKey`, sent by @send's own practice account, journaled, and only while the
chain says the key still holds it).

#### Signatures the chain checks, and the game's published keys (`sendrh/signed.mjs`)

The same holds for every signature a visitor's move could carry (R1 of the c0b2dc9 check; the owner: "treat this as
one class, not one function"). Every signature check in `contracts/` goes through `LibRhAccounts` (`recover`, and
`isValidSignature`: ecrecover, or ERC-1271 for a contract wallet). There is no ERC-20 `permit` on $SEND or any other
token here, no meta-transaction (`rhRelay` is the operator's own call; the account comes from the server's session)
and no other `ecrecover`; Merkle proofs (drops, airdrops, XP drops) and commit-reveal hashes (Rocket Run's seeds, the
eggs, gauge votes) are not signatures. On the public practice world a move is refused before anything is estimated
when a wallet it names, or an address its signature recovers to (over the chain's own `rhLinkDigest` at the wallet's
current consent nonce, or `rhInviteDigest`), is one of the chain's built-in accounts (`refuseWallet`'s list: the
deployer, the cast 1-7, #8, the operator #9 and the rest of the 20). The visitor's own second wallet (another practice
account of theirs, which the game signs for only in that browser, or a wallet of theirs off this chain) signs as
before: the server can't know which outside wallets are a visitor's, only which keys are public.

| Entry point | What it verifies | How a visitor reaches it | What refuses a published key now | On live 5965e75 |
|---|---|---|---|---|
| `RhAccountsLinkFacet.rhLinkWallet(consent)` | the new wallet's EIP-712 `RhLink(account, wallet, nonce, deadline)`, account = the sender's Send ID | their own move (`/rpc` `eth_sendTransaction`, `practiceOwn`; the ID Office's "Link the pasted slip"); a cast move (`practiceCast`) | the gate (`PublishedKey`) on both paths; the cast guard refuses the whole facet; the relay never sends it | **exposed**: `practiceOwn` checked nothing, and the cast guard let a cast wallet send it with another cast wallet's consent |
| `RhAccountsLinkFacet.rhVouchLink(account, consent)` (operator only) | the same consent, for an email account | `GET`/`POST /api/rh/account/link` (email accounts: `PUBLIC_EMAIL=1`) | the route: a held wallet gets no typed data and no link; a consent a held key signed is refused | **exposed while `PUBLIC_EMAIL` is on** (off by default) |
| `RhAccountsFacet.rhVouch(handle, flags, invite, consent)` (operator only) | an invite key's `RhInvite(operator)`; a wallet's `RhLink(0, …)` | `POST /api/rh/auth/register` (no wallet consent is ever passed; the invite comes from the typed code or as hex) | the sign-up refuses an invite a held key signed | the consent unreachable; an invite at a held address (anyone may register a code at any address) was taken |
| `RhAccountsFacet.rhJoin(handle, flags, invite)` | an invite key's `RhInvite(sender)` | their own move; a cast move (the cast joins for a visitor) | the gate, on both paths | taken (low: a code at a published address only lets anyone redeem that code, as sharing it would) |
| `RhAccountsLinkFacet.rhLinkOffer(wallet)` + `rhLinkAccept(account)` (no signature: the wallet accepts by sending) | the offered wallet's own transaction | the offer from their own move; the accept as a cast move | the gate refuses an offer naming a held wallet and an accept from one; the cast guard refuses the facet | **exposed**: the cast guard let a cast wallet send `rhLinkAccept` (its only argument is a number) |
| `RhAccountsLinkFacet.rhVouchOffer(account, wallet)` (operator only) | as above | `POST /api/rh/account/offer` | the route refuses a held wallet | exposed with `PUBLIC_EMAIL` on (through the cast's `rhLinkAccept`) |
| Sign-in (SIWE `personal_sign`, or ERC-1271) and "confirm it's you" (`sessions.mjs consume`) | a wallet's signature over the server's message | `/api/rh/auth/nonce`, `/api/rh/auth/wallet`, the `manage` purpose | `refuseWallet`: a held wallet gets no message, and a session it made earlier is over | refused already |
| The relay (`POST /api/rh/relay`) | none of its own: it sends `rhRelay(account, call)` as the operator | any signed-in Send ID | never sends a call above, whatever the chain's relayable list says (on-chain they are a wallet's own: `walletActor` refuses them inside a relay) | not marked relayable; the server had no refusal of its own |

Not a signature, and nothing a visitor can sign: "Sign in with SendRH.com" (OAuth with sendrh.com, bound to the
visitor's own practice account), the owner's one-time claim code (`/api/owner/claim`), and the practice accounts'
own signatures (`visitors.mjs sign`: only for the browser's own account). This machine's own page may still sign as
the built-in accounts (`/rpc`, loopback only; the sandboxed public instance refuses loopback). On chain, every
published account now holds a Send ID of its own (round 4's decision 1(b), `game/published.mjs`, above), so
`_requireLinkable` refuses a link of one whoever signs and whatever path carries it (`RhWalletTaken`); the server's
refusals stay as a first check that names the reason.

From then on @send is the owner on the practice world: owner-only moves work from that browser. Not
even the owner's browser may replace the world's code (`diamondCut`), give the diamond away
(`transferOwnership`) or up (`renounceOwnership`), name an operator (`rhSetOperator`: an operator relays for
every account) or change which moves are relayable (`rhSetRelayable`): those are refused on the visitor path, so
a stolen session can't swap the contracts or act for the players (the ID Office's buttons for them work on the
private game and the testnet). They happen on this machine (a reset rebuilds the world from the
source, with a new @send and a new code). The practice account lives in that browser's cookie: keep
it (clearing the site's data loses the browser's hold on @send, which a reset gives back).

**The owner's cookie, and signing out** (`gate/visitors.mjs` `OWNER_COOKIE`, `signOut`). The cookie that holds
@send lives 30 days from its last use, not the year every other practice account's does: each use (at most one
write an hour) moves the date on, and the title's `GET /api/visitor` sends the browser the same cookie with 30
more days. The count is kept in the save (`visitors.seen_at`), so a restart or a deploy signs nobody out, and a
cookie from before the rule starts counting at its next use. It applies only while the owner's practice account
has another way in (a SendRH.com link, or a practice email sign-in): with none, an expired cookie would lock
@send out for good, so that account keeps the year until one is connected. `POST /api/visitor/signout` ends a
cookie on the server, for any practice account: `{}` signs this browser out (the stored hash is replaced, so the
cookie and every copy of it, in a backup or a synced profile, is no account from then on; this browser's SendRH
session ends too); `{ "everywhere": true }` also ends every session that account's wallet signed in, in any
browser; `{ "everywhere": true, "stay": true }` does all of that but gives this browser a new cookie and keeps
its session ("sign out everywhere else"), which is the one to use after a laptop is lost. An account with no
other way in is only ever signed out with `stay` (409 `noWayBack` otherwise, in words); a guest's that is not
the owner's may be left for good with `{ "forget": true }`. Ten sign-outs an hour per account. It answers
`{ ok, signedOut, everywhere, sessionsEnded }`.

#### Canonical calldata (`sendrh/canonical.mjs`)

Round 4 of the a00ccec check (T1, T7; the owner's decision (a)). Solidity's calldata decoder is looser than ethers'
strict one: it never asks for a dynamic value's padding, ignores bytes after the last argument and follows whatever
offsets the head gives. Calldata ethers couldn't read used to pass the published-key refusal and the name rule as
"nothing to refuse" while the chain ran it (T1: the standard encoding of `rhLinkWallet` with the 65-byte signature's 31
bytes of padding dropped, 229 bytes instead of 260, linked a published wallet; T7: the same for a member's @handle).

**The rule.** On the public practice world, a move is refused before anything is read from it or estimated unless its
calldata is canonical:

- *Which moves:* every visitor move whose `to` is the diamond (`practiceOwn`: their own account through `/rpc`
  `eth_sendTransaction`), every cast move whose `to` is the diamond (`practiceCast`), and every call the relay sends
  (`POST /api/rh/relay`, the call inside `rhRelay`). Every function, not only the signed ones. The relay applies it on
  both chains: it is one code path, and the operator signs what it sends either way.
- *Canonical:* empty calldata (`0x`, the diamond's `receive()`), or a 4-byte selector of a function the world has
  (every facet in `lib/world.json`; for the relay, the server's SendRH ABI) followed by arguments that decode with
  ethers' strict reader (every head word and every dynamic tail in bounds, with its padding) and that encode again to
  the very same bytes. So: the head in declaration order; each dynamic value's offset pointing just past the tail
  before it (none out of order, none shared); every word's unused bits zero (an address's top 12 bytes, a `uintN`'s
  bits above N, an `intN` sign-extended, a `bool` 0 or 1, a `bytesN` padded with zeros on the right); each `bytes` and
  `string` length exact and padded with zero bytes to a 32-byte boundary; strings valid UTF-8; nothing after the last
  tail.
- *The refusal:* to `/rpc`, JSON-RPC error 3 with `data.preflight: true` and `data.refusal: { name: "NonCanonical",
  message, fn }`, the message `<fn>: its calldata isn't the standard ABI encoding of its arguments (<what differs>).
  The game takes only calldata that reads back byte for byte: send it as the game's page or ethers encodes it`; from
  the relay, 400 with `nonCanonical: true`. Nothing is estimated or sent, and the move isn't counted against the
  visitor's limits.
- *Out of its scope:* a deploy (no `to`) and a call to any other address (the visitor's own contract, a token, a
  pair): the server reads nothing from those; a name a contract then sets on the diamond is judged after the fact
  (below), and a published wallet it links is refused by the chain itself. The testnet's cast moves keep the cast guard's own decode (the owner's rule is the practice world's).
- *The game's own encodings:* every move the page sends is ethers' `encodeFunctionData` (`js/chain.js send`,
  `js/sendrh/rh.js rhAct`), and so is every server door (`sendrh-connect.mjs`, `owner.mjs`, the keeper, the relay's
  `rhRelay`); a search for hand-built calldata found none sent to the diamond (the Forge's "call into the void" sends
  `0xdeadbeef` as an `eth_call`, a read; the empty-calldata self-sends go to the operator).

Behind it, the readers fail closed on their own: `signed.mjs heldRefusal` refuses one of the signed calls that doesn't
decode strictly (it used to find "nothing to refuse"), `sendrh-connect.mjs handleOf` answers `UNREAD_HANDLE` for an
`rhJoin`/`rhSetHandle` that doesn't decode, which `handleGuard` refuses, and the relay refuses an `rhSetHandle` it
can't read. Tests: `sendrh/test/canonical.test.mjs` (dropped padding, bytes after the arguments, offsets out of order
or shared, dirty bits), `gate/test/gate.test.mjs` and `sendrh/test/relay.test.mjs` (the three paths, nothing estimated
or sent), `test/practice-server.ts` (the stripped consent runs on the real diamond and the gate refuses it).

#### Handles a Send ID took (`gate/handle-watch.mjs`, `sendrh/handles.mjs`)

Round 5 (the owner's redesign of G2, replacing round 4's per-move receipt check, `after-move.mjs`, which ran inside the
visitor's queue step, asked sendrh.com there, sent the correction as the Send ID's own wallet by impersonation and paid
that wallet's gas from the operator: U1-U3, U8, U9 of the e099c46 check). The checks before a move read only the call
that is sent. A name set anywhere else shows only in the chain's events: a contract a visitor deployed (its constructor,
a forwarder, a factory naming many Send IDs at once), or a callback. (A cast move into visitor code through a pocket
diamond's door was one more, H1: the cast now plays only genuine pocket diamonds, whose crown functions run the world's
own OwnershipFacet, so a cast move runs no visitor code.) So the server judges every name the chain's events show,
whichever transaction set it:

- **Recorded by the log walker** (`sendrh/handles.mjs`, one handler of the indexer, public mode only): each
  `RhHandleSet` with a name is a row "Send ID n, handle key k", pending, one per Send ID (a later name replaces it).
  The handler only writes a row, so the walker's cursor never waits on sendrh.com. A high-water mark keeps a walk of old
  blocks (the indexer's reset for a new module's events) from reopening a judged name. `RhHandleSet` carries a
  walked-to mark of its own in the walker (round 6, C3: `indexer.mjs` `track`), so blocks an older server walked
  without the recorder (5965e75, started again by a rollback) are read again for that event alone, once, by the next
  build, and their names judged like any other. The mark starts at the walker's saved cursor the first time:
  **on a world that already had a cursor when the recorder first came (sendy.gg), names set before it are not
  back-checked.** The 2026-11-18 inventory of live (block 2363) found 24 `RhHandleSet`, every one
  from a top-level call, none from inside a contract: 22 `rhJoin`s (7 the cast's, 1 @send's, 14 visitors') and 2
  relayed `rhSetHandle`s. Those are the calls the name rule reads before a move (where it was on), so an automatic
  clear of old names could only hit names taken in plain sight; a back-check of the 14 visitors' names is the owner's
  call.
  A row keeps its place in line while it stays pending (round 7, H1: `pending_since`): a Send ID that re-sets its own
  name on every move stays where it first came, however many rows a flood puts behind it, and a re-set with the same
  name keeps its retry time. The gate also records its own moves' names from their receipts inside the move's turn of
  the queue (round 7, H4), so the next move's turn counts them; the walker reads the same logs later and changes
  nothing. Who founded each Send ID is kept beside the rows (`handle_founders`: its `RhAccountCreated`'s transaction and
  the visitor whose move that was, round 7, H6).
- **Judged outside the practice queue** (`gate/handle-watch.mjs`, a pass every 5 s, every second while names are left
  due): the rows that are due, in their place in line, each Send ID's name as the chain holds it now, then one question
  to sendrh.com for the ones left (`sendrh-connect.mjs checkNames`: `POST <handlesPath> { handles: [...] }`, 50 names a
  request, cached 10 minutes, answered name by name), 50 rows at a time until the pass has 16 names to take back or has
  read 500 rows (round 7, H4); an ask that gets no answer at all ends the pass.
  - *Kept:* no name now; `@send`; **a name the game checked before the move that set it** (round 6, V5, C1: the gate's
    own moves, the cast's join, the relay, the email sign-up and "Sign in with SendRH.com" note the transaction and the
    name they checked, and the row is settled `kept: checked before the move` without asking again, so a name the game
    accepted is never taken back later, whoever registers it on sendrh.com afterwards); in a window an older build
    walked (a row read again late, with no note of this build's: round 7, H3), a name set by a top-level `rhJoin` or
    `rhSetHandle` to the diamond, or the operator's relay or vouch of one, with that very name (the older build's own
    name rule read that call before the move: `kept: checked before the move (an older build's)`, charged to no one;
    names a contract set in that window are judged as usual); a name that isn't a member's; the Send ID's own member's
    (the SendRH.com link of any practice account whose wallet is one of its wallets).
  - *Waits:* no answer for that name: sendrh.com down, slow (10 s), a 429, an answer that isn't a handles answer, or the
    game's own ceiling reached. Only those names wait; the others in the batch (cached ones included) are judged now.
    Nothing is done; the row is asked again after 30 s, doubling to 10 minutes. An outage never clears a name. A row
    waiting over 15 minutes: a `WARNING` (hourly) and @send's bell (daily).
  - *Logged loudly, never cleared automatically:* a house Send ID's (world.json's `published.house`, the one list of
    `game/public/js/house.js`: the cast, the deployer, the operator; on a world with no record yet, any Send ID with a
    published account among its wallets) and a protected one's (the diamond's owner's or a moderator's). Those are the owner's to decide (`WARNING: practice: house Send ID #n … holds @x, a SendRH.com
    member's name`).
  - *Taken back:* on a positive "a member's" for a Send ID that isn't that member's. At most 16 a pass, in ONE operator
    transaction, `RhAccountsAdminFacet.rhAdminClearHandles(ids, keys)` (contracts/sendrh/ACCOUNTS.md), Send IDs not
    cleared earlier today first, then oldest first (a long-held squat never waits behind a flood of re-takes): within
    the global daily budget, a backstop only (`purse.mjs HANDLE_CLEAR_DAY_MAX`, `SEND_RH_HANDLE_CLEAR_DAY_MAX`, 2,000
    transactions a UTC day; its last fifth only clears Send IDs not cleared earlier today, and the owner is told
    loudly, an `ERROR` and @send's bell, when the rest is used up and again when all of it is; past it the names wait
    for the next day), the purse's floor first (under `OPERATOR_FLOOR` it waits, the reserve stays Rocket Run's), then
    one step of the practice queue, journaled like every operator move. The keys are the names as read just before, and
    the contract skips any Send ID whose name changed since, so a clear never hits a name picked in between; whether an
    entry was cleared is read from the clear's own receipt (`RhHandleSet(id, 0, 0)`), and a skipped one (renamed since)
    is settled quietly, with no bell and no "cleared" line (V3). The rest wait for the next pass. The Send ID goes by "Send ID #n" until it picks another name (nothing a visitor can take first), the
    name is free for anyone, the log says `practice: cleared @x from Send ID #n: a SendRH.com member's name (set in
    <tx>; taken back in <tx>)`, and the Send ID's bell says why ("Your @x was taken back: it belongs to a SendRH.com
    member…", a link to the Send ID Office).
- **Who it is charged to** (round 6, V1; round 7, H6). Each clear is charged to the visitor whose move set the name (the
  game's note of that move: the visitor's own move, or the one who drove the cast; else the transaction's sender when it
  is a practice visitor) and to their network (a day-keyed tag, util.ipTag, kept in memory only and never written down:
  a restart forgets the networks' counts, never the visitors'), **only when that visitor's moves founded the Send ID**
  (their own join, a contract or factory of theirs). A name another visitor's code set on its own Send IDs during an
  honest visitor's move (a token whose transfer renames the attacker's Send IDs) is charged to no one: the global budget
  only, and the log says so (`practice: the clear of @x from Send ID #n is charged to no visitor (global budget
  only): …`). A Send ID founded before this build kept founders has its `RhAccountCreated` read once from the chain.
- **Who waits** (round 6, V1; round 7, H1, H2, H4), checked before a move and again inside its turn of the queue, so a
  batch of moves sent at once can't all pass before any lands:
  - past 3 names taken back a UTC day for a visitor (`PRACTICE_CLEARS_PER_VISITOR_DAY`), that visitor's moves and the
    cast's moves for them wait until 00:00 UTC (`NamesTakenBack`: "Your moves on the practice world wait until 00:00
    UTC: 3 @handles your moves set were taken back today because they belong to SendRH.com members…"), so re-taking a
    cleared name over and over can neither keep it nor use up the budget everyone shares;
  - names their moves set that are still waiting to be judged (unchecked before the move, on Send IDs their moves
    founded) count too: past 3 together, their moves wait a moment, until those are judged ("…wait a moment: 3
    @handles your moves set are being checked with SendRH.com first…"); so do more than 200 names of any kind their
    moves set still waiting (`UNJUDGED_MAX`). While sendrh.com is down, such a visitor waits until it answers;
  - past 10 for a network (`PRACTICE_CLEARS_PER_IP_DAY`, its clears and its visitors' names still waiting), only that
    network's visitors whose moves had a name taken back that day (or have one waiting) wait until 00:00 UTC, and no
    new practice account is made from that network (`POST /api/visitor` answers 429); an honest visitor there plays on
    (a school, an office, a phone network's shared address);
  - the diamond's owner and its moderators never wait (read from the chain at most once a minute, only when a refusal
    is due).
- **sendrh.com's quota** (round 6, V2). sendrh.com takes 120 handle checks a minute from the game and answers 429
  past it (JustSendIt `lib/oidc.js` `handlesApp`, a fixed window that counts refused hits too). So the game sends at most
  100 in any 60 s (a sliding window, `sendrh-connect.mjs HANDLES_PER_MIN`), checks before a move at most 70 of them
  (`HANDLES_GUARD_PER_MIN`), so the name check after the fact always has room. Before a move a new name (not in the
  cache) is asked about only within 10 a minute for a visitor, 30 for a network and 10 for a Send ID
  (`FRESH_NAMES_PER_MIN`; past it: "You've had a lot of new names checked in a short time: wait a minute, then try
  again."), and a name the contract's own rules refuse (its length, its characters, the site's names, `deleted-<n>`,
  @send in any disguise) is never asked about: the move's own preflight says why. A flood of fresh names therefore
  can't blind the name check, nor clear the game's cache of answers.
- **What it costs.** A visitor's move is one block whatever it names (a factory naming 30 Send IDs is one move, one
  block); the server adds at most one operator transaction a pass, whatever the number of names (and at most 2,000 a
  day: the journal's growth from it has a ceiling), and asks sendrh.com only from outside the queue, at most once a
  second, so a slow sendrh.com holds nobody's move. Nothing runs a visitor's contract or sends
  anyone ETH: the only transaction is the operator's own, to the diamond. A Send ID that takes a member's name again is
  cleared again, and its visitor's allowance (above) stops the loop.
- **Replay and restarts.** The clear is an ordinary journaled transaction, replayed block for block. The rows, the
  notes of the game's moves and the clears (in the chain's store, `rh.db`) and the walker's cursor survive a restart, so nothing is recorded twice; a row whose clear
  landed just before a stop finds no name (or the cleared key) when it is read again, so nothing is cleared twice
  (`test/practice-server.ts` replays the journal of a clear and finds the same blocks, hash for hash). Notes and clears
  older than 3 days are pruned at most once a minute, through indexes on their time (round 7, H8).
- **Upgrades** (round 7, H7). `PRACTICE_UPGRADE` sets the handle log's walked-to mark at the walker's saved cursor
  before it sends anything, if the save has none yet (`upgrade.mjs` `beforeSend`, `server.mjs`
  `markHandlesBeforeUpgrade`), so a switch that rolls back to an older build before this build's walker ever ran still
  leaves the window behind the mark, and the next build reads it.
- **Published wallets.** Round 4's unlink after the fact is gone: every published account holds a Send ID of its own,
  so the chain refuses to link one anywhere (`RhWalletTaken`), whoever sends the link and from inside whatever
  contract. The gate makes that hold on every world, claimed or not (`gate/published-guard.mjs`, round 6, the
  coordinator's decision 3):
  - *Self-heal.* Before a visitor's move (or a cast move for one), every published account's Send ID is read (all of
    them once a minute; on every move, the few that sit in a Send ID they share, which could be unlinked). One with
    none (a wallet a Send ID unlinked; a save whose published step never ran, such as one a server started without
    `PRACTICE_UPGRADE` serves, V29) is given one of its own right then, through the queue: `rhJoin("", 3, "0x")` from it
    (the cast with their @handles), marked the house's, recorded in world.json, logged (`practice: self-heal: published
    account #n … holds Send ID #m of its own now (no restart, no PRACTICE_UPGRADE)`); the move then goes on. Only while
    that join is pending (a cast member waiting on SendRH.com) or failing (`WARNING: practice: the self-heal couldn't
    give every published account a Send ID yet: …`) is a move refused, `WorldSetup` ("the practice world is still being
    set up"). With the invite gate on, the diamond's owner adds one admin code per join in the same turn
    (`rhInviteAdminBatch`, a key made for it and used at once for its RhInvite signature), so the gate never stops the
    heal (round 7, S3). The one thing that does is the accounts module paused (`sendrh.accounts`: rhJoin is refused):
    then an `ERROR` every 10 minutes and @send's bell once a day say so, until the owner unpauses it.
  - *The house's, by who founded it* (round 7, S2): a Send ID counts as a published account's own (the house's, and not
    one that could free it) only if that wallet founded it (its `RhAccountCreated` names it) or the server's own join
    made it. A visitor's Send ID a published wallet was linked into stays the visitor's even when whittled down to that
    wallet alone as its primary: never marked, and under `published.notHouse` (so the name check never treats its
    @handle as the house's).
  - *No window between moves.* The wallets that could be freed are read again inside each move's own turn of the queue,
    just before it is sent; once any check found one free (or the walker saw one unlinked), every published account is
    read there until a full check stands again, so a move queued behind the one that freed a wallet is refused whatever
    was refused between them (V7; round 7, S1). The log walker's `RhWalletUnlinked` of a published wallet starts the
    heal at once, with no move needed. What a check before a move can't see is the move itself: one transaction that
    frees a published wallet and links it elsewhere (below).
  - *No unlink.* `rhUnlinkWallet` or `rhVouchUnlink` naming a published wallet is refused outright, a visitor's own move
    and a cast move alike (`PublishedWallet`), and so is the email account's unlink door (`/api/rh/account/unlink`,
    403); so is `rhSetPrimary` naming one (round 7, S2). A contract of the Send ID's can still send it (the gate can't read a call to one): the self-heal answers that.
  - *What none of it can see:* one transaction that unlinks a published wallet and links it into another Send ID, from
    contracts holding both roles. It needs a link made before the rule reached the world (the upgrade's `notHouse`).
- **Not here.** The testnet: its players move from their own wallets, outside this server, and its SendRH.com links
  are the practice world's only, so the server can't tell a member's own Send ID there; the name rule is the practice
  world's. The cast's own `rhJoin` for a visitor and the visitor's own `rhJoin`/`rhSetHandle` are still refused before
  the move (`HandleReserved`), as are the relay's and the email sign-up's.

### Pictures and post alerts (`sendrh/media.mjs`, `sendrh/alerts.mjs`)

Anyone with a Send ID can put a picture on a wall post (the composer of the Send Wall and of every community
and squad wall) or make one
their profile picture (the Send ID Office's photo booth). **Nothing a visitor uploads is shown to anyone else
until the owner approves it.**

- **Images only.** The page accepts PNG, JPEG, WebP and GIF (its first frame), told apart by their first
  bytes, never SVG or anything else; it decodes the picture in the browser (a phone photo is turned upright),
  crops a profile picture to its centre square, scales it down and sends it as a PNG. The server reads PNG
  only, strictly, in a worker thread with its own memory and time limits, the size and pixel caps checked
  before anything is inflated, and keeps none of the upload: the stored file is a new JPEG (or a PNG, for
  transparency or flat graphics) drawn from the pixels, so no EXIF, GPS, camera serial, colour profile or text
  survives.
- **Stored** content-addressed: `keccak256(salt ‖ the file)` is the hash that goes on-chain (a post's
  `media`, the profile's `avatarImg`), the salt random and encrypted; the file under a key of its own, wrapped
  by the save's keyring (PRIVACY.md). Nothing hides under a transparent pixel (its colour is set to 0).
- **The review gate.** An upload waits ("pending"): only its uploader and the reviewers see it, and
  everyone else's post card says "A picture is waiting for the owner's review". The owner gets one 🔔 while
  any wait, and decides at Frens Plaza's **picture desk**: approve (it shows to everyone who may read
  the post: a private wall's pictures only to its members), or turn down with a reason (the file is
  deleted at once, the uploader is told and paused an hour, and neither the same pixels nor a near copy, by a
  perceptual hash, can be uploaded again). A posted picture still waiting after a week is taken off. The owner's own
  pictures need no review. A moderator (or the owner) can take an approved picture down from a post's ⋯
  menu; its uploader can delete it. Deleting or hiding a post deletes its picture; a new profile picture
  deletes the old one.
- **The reviewers** are the diamond's owner (`owner()` among the session's wallets: @send once claimed) and
  this machine's own page; `SEND_RH_MEDIA_REVIEWERS=moderators` adds the moderators.
- **Served** at `/api/rh/media/<hash>` with its own `Content-Type`, `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: default-src 'none'; sandbox`, `Content-Disposition: inline`,
  `Cross-Origin-Resource-Policy: same-origin`, and `Cache-Control: private, no-cache` with an ETag, so every
  view asks again (a 304 when nothing changed, answered without reading the file) and Cloudflare keeps no copy:
  a takedown holds at once. A picture someone may not see is a 404, the same as one that never existed. Files
  are read asynchronously, recent ones come from a small memory cache, and each address has a byte budget a
  minute.

**Post alerts** ("tell me when this person posts"): a 🔕/🔔 switch next to Follow on a profile and on Friends
Plaza's Following list, for people you follow. It is kept by the game server, private to you (on-chain it
would publish who watches whom). Their new posts ring your bell (a private wall's only if you may read it,
and never with its words); a few rows an hour per person, later posts rolled into the last row, and at most
100 a day. Unfollowing turns it off; a mute silences it.

### Journal size and replay

Every move on the practice chain is a line of `journal.jsonl`, replayed on every start. Measured on
this Mac: a practice save with the world built plus 10,001 journaled moves (ledger deposits and
withdrawals from the cast, about 50k gas each, sent through `/rpc` in 33 s) is a 6.5 MB journal of
10,385 entries. A restart replayed all of it in about 4 s, with 0 divergences, after the server's
usual 25 s of start-up (the same with a fresh save). So replay costs roughly 0.4 ms a move here;
heavier moves (fights, mints, deploys) cost more, and a deploy's bytecode makes its line tens of KB.
At that rate 100,000 moves replay in a minute or two and the journal is around 100 MB.

Proposed policy: a **scheduled world refresh with notice**. Announce it a week ahead, then on the day
stop the server, keep the old save as a backup folder (as `/api/reset` does) and start a fresh one:
the world is rebuilt by its recipe, and visitors' accounts, saves and Send IDs start over. Do it when
the journal passes about 200,000 moves (a few minutes of replay, a few hundred MB) or every season (90
days), whichever comes first. At the limits above visitors can make at most 50,000 moves a day, so watch
the journal's line count on a busy week. A snapshot (a state dump the server loads instead of replaying)
would avoid the wait, but Hardhat's in-process chain has no dump/load that keeps block hashes, and a
world that forgets its blocks breaks the fights settled from block hashes; a refresh keeps everything
honest. Until the refresh is due, a restart costs only the replay.

**The notice** (`gate/config.mjs` `refreshOf`/`refreshNotice`, `public/js/engine/refresh.js`): set
`PRACTICE_REFRESH_AT` (and, if wanted, `PRACTICE_REFRESH_NOTE`) in the LaunchAgent's
`EnvironmentVariables` (`public-run.sh` passes every `PRACTICE_*`), then restart it
(`launchctl kickstart -k gui/$(id -u)/com.sendy.public`, or let the next `update-live.sh` do it). From
a week ahead, on the practice world: the title says "World refresh in N days, on <date>, <time> (your
time): the practice world starts over…", so does the HUD's chain sheet (the 🧪 pill, or Menu → Wallet & chain), and
players already in the game get it once a day as a toast. On the day it says the refresh is due and the
world may restart at any moment; a day after the date it goes by itself. Remove the setting with the
refresh, so the fresh world doesn't keep it.

### Upgrading a practice world in place (`game/upgrade.mjs`)

A module added after a world was built is marked `optional` in `lib/world.json` (AirDrop Parties, `party`). A save
without it keeps playing (`worldIsOutdated` ignores optional modules), and a fresh build has it. To give it to a
running world **without a reset** (every visitor's account, Send ID and save, and the @send claim, kept), the server
cuts it in at start, once, when told to:

| `PRACTICE_UPGRADE` | What the server does before it listens |
|---|---|
| unset | nothing (the usual start) |
| `plan` | logs, for each facet `lib/replace.json` would replace, what the cut would do or why it would be refused, any facet whose deployed code differs from the build unnamed there, and for each optional module the save lacks: its facets and selectors (and any already on the diamond), its init, its Send Power kinds, its seed, and who would sign the cut. Sends nothing. |
| `all` | the same as naming every optional module the save lacks (what `game/ops/update-live.sh` runs) |
| `party` (a comma list of optional module ids) | copies the save's `journal.jsonl` and `world.json` to `<save>/upgrade-<time>/`, replaces the facets `lib/replace.json` names (below), then for each module: deploys its facets and initialiser from the world's deployer, one `diamondCut` as the diamond's owner, registers its own `game.<id>.*` Send Power kinds the points module lacks (`rhSetGameKind`), runs its seed (calls to the diamond as the owner, the rest from the deployer), checks every selector through the loupe, and adds it to the save's `world.json`. A module already in is skipped; a run cut short carries on where it stopped. |

Every transaction goes through the journal, so the next start replays the upgraded world exactly. The owner who signs:
this machine's account on a world nobody claimed, or, once @send is claimed (sendy.gg), @send's practice account,
which the practice chain sends for as it sends every visitor's own move. That is this machine's maintenance only:
the visitor path still refuses `diamondCut` from anyone, the owner's browser included (`gate/owner.mjs`). A diamond
owned by a wallet this server doesn't keep is refused ("cut it from the owner's own wallet").

#### Replacing a facet on a live world (`lib/replace.json`)

A module cut in once never gets new code by itself: a fresh build has the new facets, a world built before keeps the
code it was cut with. That is how sendy.gg's `nftPool`, `nftLoan` and `lendVault` facets still had the code of the
live checkout's commit when the Sendlings group came: the guards that keep a Sendling out of NFT pools and LendVault
collateral and pin what an NFT loan offer on a Sendling covers would not have reached it. So a facet is replaced in
place only when `lib/replace.json` names it, with the reason and the deployed code it was checked against, and the
Replace step of `PRACTICE_UPGRADE` (before any module is cut in; `plan` only logs) does it once per world:

- it finds the address that serves the facet (the save's, confirmed through the loupe), refuses if another facet
  serves one of its functions, and refuses if the build would drop a function the diamond serves from it unless the
  entry names that function in `"remove"` ("Removing functions" below);
- it compares the deployed runtime code with the build's, with the compiler's metadata (source hashes) left out: the
  same code is recorded as current and nothing is sent; other code must hash to one of the entry's `deployed` codes,
  or the replace is refused ("not code this replace was checked against");
- the storage rule (`game/tools/storage-rule.mjs`) must have passed between that entry's commit and this checkout: over
  the facet's whole import closure, every storage root
  (a struct a library places at a fixed slot) keeps the deployed members, same types and names in the same order, and
  may only gain members at its end, and its slot and slot constant don't move; roots are matched by name and by the
  slot they sit at (the resolved `STORAGE_POSITION`, or the erc7201 id's), so a root moved to another file, or a new
  library placed at a slot a live one uses anywhere in the deployed tree, meets the layout already there; it fails
  closed on where a root sits: a slot it can't work out is refused (a string or bytes value inside `abi.encode` is
  never taken for one word, even at exactly 32 bytes: U19), an accessor that places a struct away from its own
  erc7201 id is refused (the id is always checked), every root of the closure that meets nothing the deployed commit
  places (new storage, which starts empty on a live world) is refused unless the entry names it in `"newStorage":
  ["<file>:<library>:<struct>"]`, reviewed, whatever the import graph looks like (a root moved to a new file at a new
  slot, whose new file imports the old one, keeps the old root in the closure: U4), and a root the facet no longer
  reads is refused when the closure gained such a root (T4, T23); a struct that is a mapping's value may also only grow at its end, and a mapping's key keeps its type (an enum key only gains
  values at its end, a value-type key keeps its underlying type); a struct held by value or in an array, and every
  struct the facet's functions take or
  return, may not change at all; enums only gain values at their end; the facet keeps no state variables of its own;
  every function the deployed facet has keeps its parameters (its selector) and return types; and no other facet on the
  diamond, one that keeps its old code, takes or returns a struct the change altered (round 1 appended `pin` to
  `NftLoanOffer`, which the unreplaced `NftLoanViewFacet` returns: every client read of a loan offer would have failed
  on sendy.gg). Anything it can't parse or resolve fails closed. The rule reads the deployed commit through git, which
  the live server can't (its sandbox, `public.sb`, starts no other process and reads nothing outside its checkout), so
  it is a gate step: `node game/tools/storage-rule.mjs --check --write` records, for each passing entry, the digest of
  exactly the source files it passed for, the structs the change alters and the `newStorage` it passed with
  (`deployed[].checked`; it re-records an entry marked applied too, below), and the server
  replaces a facet only when that record matches its own sources, redoing the cross-check on its own world's facets
  (no record, or one for other sources: refused). `--check` alone fails on any entry that doesn't pass or whose
  record is stale, except what can't run again: update-live.sh runs it with `--applied-from` the copy's
  `world.json`, so a replace the save already records in `replaced` is skipped, as is one `lib/replace.json` marks
  `"applied": ["sendy.gg"]` and a deployed code that is already the build's (the server records that as current and
  reads no check). A later commit that only stales an applied replace's record (a comment in a shared library, a new
  Send Power kind) deploys cleanly (owner, 2026-11);
- then the build's facet is deployed from the deployer and ONE `diamondCut` is sent as the owner: `Replace` for the
  selectors the facet serves, `Add` for the build's new ones, `Remove` for the ones the entry's `"remove"` names, no
  init; the log names every selector it replaces, adds and removes; the loupe is checked, and the save's
  `world.json` gets the new address in `contracts` and `{ id, facet, module, from, to, commit, code, replaced, added,
  removed, tx, at }` in `replaced`, so it never runs twice. Everything goes through the journal, so restarts replay it;
  a run stopped between the cut and the manifest finds the build's code already there and records it, sending nothing.

**Removing functions.** Until the audit of 2026-12-08 the upgrade never sent a `Remove`: a function deleted from a
facet, or a whole module taken out of `lib/world.json`, stayed callable on every live world with its old code, and
nothing said so. Now the upgrade compares the loupe (`facets()`) with `lib/world.json` on every run, and a removal is
always a reviewed line of `lib/replace.json`, never something the run decides by itself:

- a function a replaced facet no longer has: the replace entry lists it, `"remove": ["shopBuy(uint256,uint256)"]`
  (canonical signatures, elementary types and arrays). The list must be exactly what the loupe shows the build
  dropped: an unnamed dropped function refuses the replace, and so does a name the build still has, one another
  facet serves, or one the deployed commit never had (the storage rule checks that and records the list in
  `deployed[].checked.removed`; a record made with another list is stale). A changed signature is this case: the new
  function is an `Add`, the old one a named `Remove`, in the same cut;
- a facet or module `lib/world.json` no longer has: `"removes": [{ "id", "reason", "functions": [...], "module"?,
  "facets"? }]`. One `Remove` cut as the owner for the named functions the diamond still serves, the loupe checked,
  the save's `removed` written, the module and facets dropped from the save's `modules` and `contracts`. It is
  refused for a function a facet of `lib/world.json` has;
- a served function that no facet of `lib/world.json` has and no entry names stops the run before anything is sent
  ("retired code is still callable on this world"), and the plan (so the rehearsal, so the deploy) fails on it;
- the cut, loupe and ownership functions are never removed, whatever an entry names (`PROTECTED_FUNCTIONS` in
  `game/upgrade.mjs`: `diamondCut`, the four loupe reads, `supportsInterface`, `owner`, `pendingOwner`,
  `transferOwnership`, `acceptOwnership`, and every function the build's `DiamondCutFacet`, `DiamondLoupeFacet` and
  `OwnershipFacet` have). A world that lost one could never be upgraded, read or handed over again.

Every run that may send ends by reading the loupe once more: the diamond must serve exactly what `lib/world.json`
describes for this world (every function of every facet of the core and of the save's modules, at the address the
save records, and nothing else), or the run throws; the log line is "upgrade: selectors: the diamond serves exactly
what lib/world.json describes for this world (N functions in M facets)", and the plan logs the same comparison.

**An edited initialiser.** A module's initialiser runs once, with its cut. Editing it later changes fresh worlds only,
so the upgrade compares each module's recorded init (`cuts` in the save: its code hash and its call) with what this
build would run and stops when they differ, with the two ways on: send what the edit sets through the owner's setters
or a seed step, then acknowledge the edit in `lib/replace.json`, `"inits": [{ "module", "initCode", "initData",
"reason" }]` (the hashes the message prints); the run then records them and sends nothing. Modules cut before the
record existed have nothing to compare and are not checked.

A guard comes with it: every facet on the diamond whose deployed code differs from the build must be replaced or kept
(`{ "facet", "keep": true, "reason" }`) by `lib/replace.json`; otherwise the served ABI may not decode it, and the run
stops. That includes the facets of a module whose cut an earlier run made without recording it (stopped between the
cut and the manifest's write): another build may have cut it, and the run would otherwise record it with that code
(U17); a replace entry for such a facet carries it, then the module is recorded. Its initialiser ran with that cut
and never runs again, so each cut records the init it runs in world.json (`cuts`: its address, code hash and call,
written just before the cut is sent, so a run killed right after the cut leaves it: D5), and a module whose recorded
init isn't what this build would run (other code, or another call), or that has no record, stops the run too (V13).
The message says the way out: a guarded init (one with its own "already initialised" error, as every Sendlings init
has) can't run twice, so set what this build's init would set through the module's admin functions as the owner, then
add the module's id to the save's world.json `modules`; or, when this build's init is the one that ran, add the `cuts`
record it spells out. An unguarded init can be run again by hand. A refused replace or a stale facet stops the whole upgrade before anything is sent, modules included (the
Sendlings group is never cut in while its guards can't reach the world).

To add a replace: compute the deployed code's hash (keccak256 of the runtime code with the CBOR metadata removed,
`codeHashOf` in `game/upgrade.mjs`) from the live journal's creation code or a replayed copy, prove which commit built it
(build that commit's facet with the production profile and compare), add the entry with a new `id`, run
`node game/tools/storage-rule.mjs --check --write` and commit `lib/replace.json` with the change. Any later edit to a
file in the facet's import closure makes the record stale while the replace is still pending: the storage rule's
test (`staleRecords`) fails at review time, and at auto-deploy's test step (which names the live save's applied ids,
`STORAGE_RULE_APPLIED_FROM`), with the command to rerun. Once sendy.gg has run a replace (its save's `replaced` lists
the id), mark the entry `"applied": ["sendy.gg"]` (keep the entry: it is the record of what ran) so the test stops
asking for its record. Marked or not, every suite passes (the tests that show a pending record's gate build their
fixture from a copy with the marks taken off, read with the applied ids the marks and the live save name: T3, U5). A
later commit that edits a file in a marked entry's closure (a comment in `LibRhAccounts`, say), or brings new storage
into it (a new erc7201 library a shared library imports, which the facet's code doesn't use), deploys cleanly: the gate,
the tests and the server all skip an applied replace, and no check ever asks an applied replace to pass against its old
commit again (V12); `--check --write` still re-records a marked entry that passes, and reports, never failing, one that
no longer does ("old": it keeps the record it had). A later change that reaches an applied facet's runtime code is
refused at the rehearsal's plan ("replaced on this world by <id> ... add a new lib/replace.json entry"): add an entry
with a new id against the commit that built the code sendy.gg runs, as above. A replace that brings new storage on
purpose names each new root in `"newStorage"` (`"<file>:<library>:<struct>"`); the rule refuses it otherwise. After
this deploy every facet on sendy.gg is live, the Sendlings group's included: a push that changes any facet's runtime code
needs such an entry, or its rehearsal stops at the plan and it doesn't deploy.
The first entries (2026-11, round 2 of the Sendlings fixes) are `NftPoolFacet`, `NftPoolManageFacet` (the same code as
the build today, so it only records itself), `LendVaultFacet`, `LendVaultAdminFacet` and `NftLoanFacet`, checked
against `5965e75` (the live checkout's commit; its production build hashes to exactly the five codes sendy.gg runs).
Round 3 adds `RhAccountsAdminFacet` (rhAccounts): `rhSetRelayable` refuses the Sendlings group's ten diamond-only
hooks (`LibRhAccounts.diamondOnly`); it is the only live facet whose code that change touches. Round 5 adds
`RhPointsFacet` (rhPoints, `house-2026-11/RhPointsFacet`, checked against `5965e75`, whose production build hashes to
`0xecabd727…`): the house mark (`rhSetHouse`, an Add in the same cut) and its board and settle rules ("House Send IDs"
above); storage unchanged (a bit of the existing `RhAccount.flags`), no struct changed, so no other facet's ABI moves.
It is one more replaced facet on sendy.gg's deploy: one facet deployed and one `diamondCut` more, before the modules.

#### The Sendlings group (eight modules in one upgrade)

The Sendlings (`contracts/sendlings/SENDLINGS.md`: `sendling`, `rental`, `wardrobe`, `workshop`, `prizeDraw`, `rally`,
`sendlingPocket`) and Bazaar Offers (`offers`) are all `optional`, so sendy.gg takes them in place with the usual update: its
rehearsal and its live run both start with `PRACTICE_UPGRADE=all`, which cuts every one of them the save lacks, one
after another in `lib/world.json`'s order. For each: its facets and initialiser deployed, one `diamondCut` with its
init (run once: a second run finds the selectors on the diamond and skips the cut), the `game.<id>.*` Send Power kinds
the points module lacks (a world built before the group lacks all of them), its seed (the relayable moves marked; the
Toy Shop batch and the cast's treats; the wardrobe's 302 item types in 11 batches of 30 and 166 outfit sets in 17
batches of 10; the workshop's type table in 4 batches; on the practice chain one Prize Draw of 3 × 10,000 SEND and a
1,000,000 SEND Rarity Rally pot for the running season), the loupe check and the manifest. The draw's prizes and the
pot are the owner's own ledger SEND: once @send owns the diamond, the seed has the deployer (which holds the stand-in
$SEND's supply) pass @send that SEND first (`lib/seeds/owner-funds.ts`), so the owner's lever pays with it.

Rehearsed on 2026-11-03 with a production build on a throwaway save: `FORGE_WITHOUT=sendling,wardrobe,workshop,prizeDraw,rally,rental,offers`,
then a plain start with `PRACTICE_UPGRADE=all`, then two plain restarts. The upgrade sent **116 transactions using
129,706,103 gas in 2.4 s** (sendling 39 / 20.1M, rental 6 / 5.7M, offers 6 / 7.9M, wardrobe 36 / 67.2M, workshop
11 / 18.6M, prizeDraw 9 / 5.6M, rally 9 / 4.6M); the restart replayed the 496 blocks with no divergence; a Toy Box
opened from a wallet was settled by the keeper 4.4 s later (in its commit block + 2), and the next restart replayed
that too with no divergence. On sendy.gg expect a few more: the group's 23 Send Power kinds (one `rhSetGameKind`
each, as a world built before the group lacks them) and the two transfers of the owner's SEND, so about 141
transactions. Practice gas costs nothing; the world is down only for the restart's replay, as with any update.

Rehearsed again on the integrated tree (the group with everything live on sendy.gg since, 2026-11-03/04), as sendy.gg
has it: a world forged with the same `FORGE_WITHOUT` (AirDrop Parties in), @send claimed through the title's real
owner claim (the one-time code), and three visitors signed up with colours, Send Block shards and a found shard;
then `PRACTICE_UPGRADE=all` on a copy of that save and two plain restarts. The upgrade sent **118 transactions using
129,834,280 gas in 2.8 s** (sendling 39 / 20.1M, rental 6 / 5.7M, offers 6 / 7.9M, wardrobe 36 / 67.2M, workshop
11 / 18.6M, prizeDraw 10 / 5.6M, rally 10 / 4.7M: the two more are the owner's SEND passed to @send); the restarts
replayed 518 and 519 blocks with no divergence; the diamond's owner stayed @send's wallet; every visitor's row, save
file, shards, blocks and colours were byte-for-byte the same, and the four Send IDs kept their handles and wallets.
Browsers on the upgraded world then claimed, opened (the keeper settled each box in about 4 s), adopted and dressed
Sendlings at 1280×800, 390×844 and 844×390, and a second browser saw each look, up close and as a far stand-in.

Rehearsed once more on 2026-11-17 with one Sendling system (the gotchi-style Sendling folded in: sixteen slots and
the Pocket, `sendlingPocket`) on a varied world: forged with `FORGE_WITHOUT=sendling,wardrobe,workshop,prizeDraw,rally,rental,offers,sendlingPocket`
(56 modules), @send claimed through the title's owner claim, and three visitors who each signed up on the title,
saved colours, two Send Blocks and a shard and a 2D save, then moved for real: SEND into the ledger, a Farms stake
lock, a Frontier lock vault, a Season Hall challenge and item, a Wall post (one with a picture, waiting for review)
and a Kingdoms shop buy. `PRACTICE_UPGRADE=all` on a copy then sent **121 transactions using 133,486,578 gas in
2.4 s** (8 modules in: sendling 39 / 20.1M, rental 6 / 5.7M, offers 6 / 7.9M, wardrobe 36 / 68.2M, workshop 11 /
18.6M, prizeDraw 10 / 5.6M, rally 10 / 4.7M, sendlingPocket 3 / 2.6M); two plain restarts replayed 544 and 545
blocks with no divergence, and the owner stayed @send's wallet. Before and after, 3,974 view calls (every view of
the 56 modules that were there and the core, for each visitor's wallet, the owner and every Send ID) answered the same,
except those that read the clock (time left on locks and stakes, pending staking rewards, TWAP and AMM cumulative
prices, block-time reads) and the ledger's total SEND, up by the 1,030,000 SEND the seed has the owner put into the
Prize Draw and the Rally pot; every visitor's balance, Send ID, handle, Send Power, season XP and items, post and lock
read the same. In the save, every table of the visitor, meta and SendRH databases and every save file was byte-for-byte
the same, except the keeper's two new tables (its first rows), the SendRH walker's topic list (new event topics) and
Rocket Run's seed file (re-sealed at every start).

After the upgrade the server runs the group's keeper (`game/meta/sendlings.mjs`, UNIVERSE.md §6) from the operator's
account: no setting. Its sends go in the journal like every other. The first start of a build with the group in its
ABI learns the group's event topics without reading old blocks again (they are fresh: none of their events can be
older than the cut). The walker keeps a walked-to mark per fresh topic, so if a rollback after the cut runs an older
server whose walk lacks them, the next start of a build that knows them reads that gap for those topics alone and
rings what it finds (a loan offered meanwhile, say) once (U18).

### Updating sendy.gg

`game/ops/auto-deploy.sh` (game/ops/README.md, "sendy.gg follows GitHub") runs this by itself for every push to `main` of
the owner's deploy repo that passes the build and every test. By hand, every update reaches sendy.gg the same way, whether it is art, client or server code, or a new diamond module: no
reset, so every visitor's account, Send ID, progress and the @send claim are kept.

```bash
game/ops/update-live.sh <commit>
```

1. It checks that this checkout's contracts and `lib/world.json` are exactly `<commit>`'s, and builds the production
   artifacts (a no-op when they are current).
2. It rehearses: a worktree at `<commit>` runs on a copy of the live save, in a private temporary folder, on a
   throwaway port and origin the tunnel never reaches. First `PRACTICE_UPGRADE=plan`, then `PRACTICE_UPGRADE=all`
   (the facets `lib/replace.json` replaces, then every optional module the save lacks), then a plain start. Before
   them the storage rule checks every replace the copy's save hasn't applied (`--applied-from`). The plan must refuse
   no replace and find no stale facet, the upgrade must not stop, the SendRH log walker must not reset its cursor
   ("index cursor reset"), and the copy must replay with no divergence (the server's "saved blocks replayed
   differently" line; any other `WARNING`, such as the Sendlings keeper's lag alarm, is shown but doesn't fail it),
   keep the save, keep the diamond's owner,
   serve, and answer every NFT loan offer and loan, NFT pool and LendVault view with the ABI it serves
   (`game/ops/live-reads.mjs`, which also reports anything on the Sendling collection key); the folder (which holds the
   live save's keyring) is deleted either way. `--rehearse-only` stops here. With `REHEARSE_SAVE=<dir>` (an absolute
   path, `--rehearse-only` required) the rehearsal runs on `<dir>` instead and keeps it, made from a copy of the live
   save the first time: rehearse one commit, then a later one on top of the world the first upgraded (a commit that
   only stales an applied replace's record must pass). `<dir>` holds the live save's keyring: delete it after.
3. `game/ops/live-switch.sh`, with no downtime. sendy.gg has two live folders, `~/sendy-live-a` and `~/sendy-live-b`
   (git worktrees, each with its own `artifacts/` and `node_modules`, run by its own LaunchAgent, `com.sendy.public.a`
   or `.b`, on 4801 or 4802), and `~/sendy-live` is a link to the live one. In front of them, on the tunnel's
   `127.0.0.1:4800`, the relay (`game/ops/relay.mjs`, LaunchAgent `com.sendy.relay`, under `game/ops/relay.sb`) passes
   every connection through, byte for byte, to the port `~/sendy-relay/backend` names. The switch moves the other
   folder to `<commit>` (cloning `artifacts/` and `node_modules` in when the contracts or the lockfile changed), writes
   `game/.build` there (and copies in the live folder's `game/.public-connect`, the SendRH.com client), asks for the
   upgrade once (`<save>/deploy-upgrade-<commit>`: only that build's server runs it, as it takes the save, and deletes
   it, so a restart never runs it again), and starts its LaunchAgent beside the live server: it makes its slow start
   (the imports and the artifacts) and stands by for the save (`game/save-lock.mjs`: one server per save,
   `<save>/server.lock`, "<pid> <boot>"; a server from before it takes no lock, so the switch writes one for it). Then the handover: the backend file says `hold` (the relay keeps new connections waiting
   instead of refusing them), the live server mines what is queued and stops, the new one takes the save, replays the
   journal, runs the upgrade and listens, and the backend file names its port. Visitors wait seconds; open pages see
   the new build in `/api/config` and refresh onto it (`js/engine/update.js`). The installed plist is then the new
   slot's (without the upgrade), the old one's waits in `~/.config/sendy-deploy/slots/`, and `~/sendy-live` links to
   the new folder. A failure before the handover touches nothing (exit 1). One in it or after rolls back (T20): the
   new server stops and the old one starts again on its own folder, which never moved, behind the relay (exit 3).
   The first switch on a sendy.gg from before the two folders (one `com.sendy.public` on 4800) sets all of this up on
   the way: at its handover the relay takes 4800 straight after the old server lets go, and `~/sendy-live` moves to
   `~/sendy-live-a`. The live save keeps what the upgrade sent before it stopped: it
   is all journaled and a later run carries on from there, while putting the save back would leave the SendRH log
   walker's cursor ahead of the chain. If even the rollback can't bring a server up (exit 4), it says so, and
   `auto-deploy.sh` keeps `~/.config/sendy-deploy/live-half` (the half-done state). While that looks like sendy.gg is
   down (the rollback failed, or the LaunchAgent isn't loaded), the next pass takes the way back below first, before any
   gate (D3); then it tries the commit once more, at
   least `DEPLOY_MIN_GAP` after the end of the last attempt (a newer push gets its own first try and retry); if that
   retry fails too, the commit is given up and each later pass only takes the one way back,
   `game/ops/update-live.sh --back` (the commit the unfinished step started from, its `artifacts/` and `node_modules`,
   and its server again: no build, tests or upgrade), at once and whatever the machine's load (a way back that brought
   no server up is taken again `DEPLOY_BACK_GAP`, 5 minutes, later), until a server is up or a new push comes (U28,
   V26, V27). A person takes the same way back by hand (after `auto-deploy.sh --hold` if the deployer is still
   retrying): `update-live.sh` on the live checkout reads and clears the deployer's half-done mark and holds its run
   lock, so a hand run and a deploy pass never overlap (U15), and once it works it marks the commit failed in the
   deployer's state, so a `--release` deploys only a newer push (V28); `auto-deploy.sh --status` shows the mark and
   what the failed mark means beside it. `SENDY_LIVE`,
   `SENDY_PUBLIC_PLIST`, `SENDY_PUBLIC_LABEL` and `LAUNCHCTL` point the whole script at a scratch live checkout, plist and
   service manager, and there only `UPDATE_LIVE_INJECT=checkout|upgrade|start` injects a failure, to rehearse the
   rollback away from sendy.gg (`game/tools/test/update-live.test.mjs` does it on every test run).
4. It checks `https://sendy.gg/api/config` through the tunnel (exit 5 when only that fails: live is at `<commit>`).

On the public game the upgrade also gives every published account without a Send ID its own, after the modules
("The owner: @send"), and the owner marks the house's Send IDs (`rhSetHouse`, one transaction after the joins, once
`RhPointsFacet` is replaced: `lib/replace.json`'s `house-2026-11/RhPointsFacet`), then moves every player off a Send Power
board its points give it a claim on (`rhSettleDecay`, round 6 V14): the plan names them, a run records them in world.json
(`published`), and a later run sends nothing (a mark the owner took off stays off: V25). A published account inside a Send ID that isn't its
own is a `WARNING` line in the plan and the run (round 5, U12), never recorded as done.

A module added to `lib/world.json` must be `optional`, or the update stops at the rehearsal: a public server never
sets a save aside to start again (it logs `STOPPED` and exits) unless `PRACTICE_RESET=1` says to on purpose.

To undo, before anyone has played on the upgraded world: stop the server and copy the two files from
`<save>/upgrade-<time>/` back over the save's own. After visitors have played, undoing would also throw away their
moves since; the module can instead be paused (`adminSetPaused("party")`) and its parties left to close.

FORGE_WITHOUT=party builds a fresh practice world without an optional module, to rehearse all this on a throwaway
save (`test/practice-upgrade.ts` does it on every test run).

## The client

The page reads `GET /api/config` at boot. As a visitor (`NET.public`):

- the title offers **Practice (no wallet needed)** first and the testnet when it is deployed, says
  what each is ("A shared practice world with free play money, nothing here is real; anyone can see
  your moves" / "Robinhood Chain Testnet: test tokens only, nothing here is real money"), has no
  New game (reset), and hides email sign-up unless `email` is true;
- on practice (`NET.visitor`) you are your own account (no character switching, no townsfolk, no
  spare accounts), moves that would revert are refused before they are sent, and there is no time
  machine;
- on the testnet, progress stays in this browser (`localStorage`) until you sign in to Send Town,
  then the server keeps it (a save already there wins; otherwise this browser's goes up);
- a guest's world progress (shards, Glitchlings, stars) stays in this browser, and the Send ID they
  sign up or sign in with is offered it once (UNIVERSE.md §6, "A guest's progress");
- with `refresh` set, the title and the chain sheet say when the practice world starts over;
- a cast move without a session answers "Sign in so the cast can act for you" with a Sign in button;
- a read told to slow down waits a moment and asks again.

## Known gaps

- On the testnet, a pocket diamond's crown history (`eth_getLogs` on the pocket) is refused for
  visitors: pockets are not the world's contracts.
- The cast's gifts to a visitor (Merlina's hero, the Ledger Bank allowance, Dave's locker and his SEND
  back, the referral naming the player, Farmer Send's tree) are allowed only to the visitor's own
  playing address, priced and within the paid-out budgets. Other functions that would hand the visitor
  whole positions (a drop's creator rights, a curve's opener fees, a fee locker, an NFT pool, LP) stay
  refused: the budgets can't measure them.
- The paid-out measure reads ledger SEND and ETH only. A coin pair's swap moves wallet WETH and coins,
  bounded by `PAIR_CAPS` per move and the move budgets, not by the paid-out budgets.
- The cast's words (`/api/rh/cast/content`) stay this machine's only, so the Wall's and the Calls
  Exchange's cast posts with words are refused for visitors.
- https is not rehearsed on this machine: the end-to-end run used `http://play.example.test:4995`
  with Chrome told to treat it as secure. `Secure` cookies and `wss:` are covered by tests.
