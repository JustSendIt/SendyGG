# Sendy Universe on Robinhood Chain Testnet

The game plays on one of two chains, chosen on the title screen (and in the 🌐/🧪 pill of the HUD):

| | Robinhood Chain Testnet (`NET.testnet`) | Practice chain (`!NET.testnet`) |
|---|---|---|
| The world | Deployed once by `scripts/deploy-testnet.ts` | Built by the server on a fresh save |
| Who signs the player's moves | Their own wallet (Brave Wallet, MetaMask, …), one pop-up per transaction | The server (unlocked test accounts) |
| The cast (Sendy, Rugger, …) | Testnet-only wallets the server signs for (`game/.testnet/cast-keys.json`) | Test accounts 1–7 |
| Time | Real time: no time machine | Time machine (`/api/time`) |
| ETH | From Robinhood's faucet: one "game ETH" is 0.001 ETH | One game ETH is 1 ETH |
| $SEND | The stand-in (`MockSendToken`) from `SendFaucet.drip` | The same, with the supply held by the player |
| Who owns the diamond | The deployer (the key in the Hardhat keystore) | The player (account 0) |
| Saves | One per wallet: `game/.testnet/players/<address>.json` | `game/.save/` |

Both chains get the **same world**, from one recipe: `lib/forge-world.ts`. It deploys the stand-in $SEND, the diamond with every module of `lib/world.json`, the $SEND faucet, the Workshop's example contracts, the cast's pocket money, and the **seeds** (`lib/seeds/*.ts`): what a player who is not the owner needs before a module can be played (pools, collections, reward schedules, testnet-sized prices). The player never builds the main diamond. The gameplay is using its functions.

## Deploying to the testnet

```bash
npx hardhat keystore set ROBINHOOD_TESTNET_PRIVATE_KEY   # once; a testnet-only account with faucet ETH
npm run game:testnet-cast                                # once: the cast's wallets
npm run deploy:game-testnet                              # the plan: cost, balance, steps done
EXECUTE=1 CHAIN_ID=46630 npm run deploy:game-testnet     # deploy, or resume after any stop
```

Every step is journaled in `deployments/robinhoodTestnet-46630.journal.json` as soon as its transaction is sent, so a run that stops for any reason resumes where it left off. The manifest goes to `game/testnet/world.json`; the game server picks it up without a restart.

## Rules for play layers (`js/game/play/*.js`) and Workbench panels

These add to `js/game/play/README.md`.

1. **The world is built.** All 54 modules (the six SendRH ones included) are in the diamond on both chains. `P.world` comes from the manifest (`applyWorld()` in `game.js`). No building, no cutting into the main diamond, no build sites. Seeded objects are in `P.world.seeds.<seedId>`.
2. **On the testnet, the player is their wallet.** `me()` is `C.accounts[0]`, the connected wallet. The cast is `C.accounts[1..7]`; the server signs for them. Switching characters (`P.player`) is not available. The owner (`G.owner`) is the deployer, usually **not** the player: `isOwner()` is false for most players. Rule 2 of the README (owner verbs stay visible; the refusal is the payoff) applies.
3. **Every player transaction is a wallet pop-up.** Keep each verb to as few sends as its function needs. Don't chain extra approvals or deposits a verb doesn't need. `depositSend` approves the diamond once, for good, on the testnet. Never send from `ready()`, a draw, or a timer.
4. **Nothing that would revert is broadcast on the testnet.** `send()` checks with `eth_estimateGas` first and throws a `TxError` with `preflight: true`. So `expectRevert` verbs (raids, a non-owner trying an owner verb) cost no gas and open no pop-up. `onChain: true` is ignored on the testnet.
5. **No time machine on the testnet.** `timeTravel()` throws there. Give time-machine verbs `local: true` (the verb is hidden on the testnet). A station that waits on time must show a `countdown()` (it runs on the chain's real clock), say when to come back, and offer the next useful action. The story's step and a station's big verb must never depend on a time skip on the testnet.
6. **ETH in game units.** Use `ethAmount(n)` / `ethUnit()` from `chain.js` for every ETH amount the player or the cast spends or deposits. Never use `10n ** 18n` literals for ETH spent. On the testnet a player has roughly 0.05–0.5 test ETH. Each cast member starts with 0.003 ETH (`AMOUNTS.testnet.castEth`; the player can tip them from the wallet sheet). Cast moves that spend ETH should total no more than about `ethAmount(1)`, and prefer $SEND.
7. **Prices the contracts hold in ETH** (mint prices, fees, minimums) that would be too dear on the testnet get a seed: set them through the owner's setters to a thousandth (`if (ctx.net === "testnet")`). Do the same for anything only the owner can set up that a non-owner needs before playing (open a pool, list a collection, fund rewards, launch a curve). Seeds live in `lib/seeds/<area>.ts`, run on both chains, and use stable step keys: `seed.<id>.<step>`.
8. **`block.number`** on Robinhood Chain is the parent chain's block, about 12 s apart. Use `evmBlockNumber()`, and show progress while waiting on it.
9. **The testnet world is shared.** Other players' listings, loans, votes and heroes are there too. Read state; never assume an id (pool 1, collection 1, hero 1) is yours or exists. Use the seed manifest for seeded things.
10. **The practice chain keeps working as before**, time machine included.

## Testing without the real testnet

`hardhat node --chain-id 46630` stands in for the testnet. The scratchpad's `forge-env.sh <name> <nodePort> <serverPort> [up|reset|down]` starts one, deploys the world to it with `scripts/deploy-testnet.ts`, and starts a game server pointed at it. `playtest.mjs --wallet <address> --wallet-rpc http://127.0.0.1:<nodePort>` drives the game through an injected test wallet. `window.__wallet.sends` counts the pop-ups a player would have seen.

## Serving the game to other machines

Only through public mode: see `game/PUBLIC.md`. It is off unless `PUBLIC_ORIGIN` is set, and then this machine's own page (`127.0.0.1` / `localhost`) still plays exactly as before.

The game server is otherwise built for one player on one machine. It listens on `127.0.0.1` (`HOST`), refuses any `Host` other than `127.0.0.1:<port>` / `localhost:<port>` (and in public mode the public host) and any `Origin` other than its own page, and these routes are this machine's page's only (`isLocal()` in `game/sendrh/util.mjs`: a loopback peer, no proxy header, not the public host; the list is `LOCAL_ONLY` in `server.mjs`):

| Route | Why it is this machine's only | A visitor in public mode gets |
|---|---|---|
| `POST /rpc` | Sends and signs as the practice chain's accounts 0–8, the diamond's owner among them | `game/gate/`: read-only calls, their own practice account, guarded cast moves |
| `POST /rpc/testnet` | Signs as the testnet cast with their keys: any transaction, ETH sends included | read-only calls, guarded cast moves for a signed-in Send ID |
| `POST /api/time`, `POST /api/reset` | Move the practice chain's clock; set the whole save aside | refused |
| `GET`/`PUT /api/progress` | Every player's save, on both chains, keyed by nothing more than a wallet address | their own save, keyed by their session or practice account |
| `POST /api/rh/cast/content` | Stores words as a cast member, with no session (the cast has none) | refused |
| `GET /api/rh/keeper?detail=1` | The Rocket Run keeper's per-flight details (never crash times, which nobody gets before a reveal) | refused |

A tunnel or reverse proxy on this machine (cloudflared, ngrok, nginx…) connects from `127.0.0.1` too. That is why `isLocal()` also refuses any request carrying `X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `CF-Connecting-IP` or `True-Client-IP`, and in public mode any request for the public hostname. Without public mode, never put a proxy in front of this server.
