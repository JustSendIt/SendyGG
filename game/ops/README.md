# The public game server, sandboxed

The public game (`https://sendy.gg`, game/PUBLIC.md) runs on this Mac, the owner's own computer,
next to their browsers, wallets and keys. Visitors reach it only through the Cloudflare Tunnel:
`cloudflared` makes outbound connections to Cloudflare and hands each request to the server on
`127.0.0.1:4800`. Nothing listens for the internet, and this Mac's address is never in a page.
Visitors' traffic is encrypted from the browser to Cloudflare (https, `wss:`) and from Cloudflare to
`cloudflared` (the tunnel). The last hop, `cloudflared` to the server, stays on the loopback inside
this Mac.

This folder makes sure that a bug in the game server can't become a way into the rest of the
Mac. The server runs under a macOS sandbox. It can read the project and the Node runtime, write
only its own save folders, start no other program, listen on its one port, and connect out only on
TCP 443.

| File | What it is |
|---|---|
| `public.sb` | The sandbox profile (`sandbox-exec`): everything is denied unless it allows it. |
| `public-run.sh` | The launcher: a clean environment, the folders, the sandbox, then `node game/server.mjs`. `--check` runs the proof below instead. |
| `loopback-only.mjs` | Preloaded into the server (`node --import`): a listening socket may bind 127.0.0.1 or ::1 only. |
| `sandbox-check.mjs` | The proof: it runs inside the same sandbox, tries to get out, and prints each attempt. |
| `com.sendy.public.plist` | The LaunchAgent template (not installed): starts the launcher at login and restarts it if it stops. |
| `update-live.sh` | The one way an update reaches sendy.gg: a rehearsal on a copy of the live save, then the in-place upgrade (game/PUBLIC.md, "Updating sendy.gg"). |
| `live-switch.sh` | `update-live.sh`'s live step: the LaunchAgent stopped, the live checkout moved, the upgrade run once, the LaunchAgent started again and listening, or all of it rolled back to the old commit and its server. |
| `contracts-build.mjs`, `contracts-test.sh` | The production build of the contracts and the whole contract suite, light enough to run beside the live server. |
| `auto-deploy.sh`, `com.sendy.deploy.plist` | sendy.gg follows GitHub: every push to `main` that passes the build and every test goes live through `update-live.sh` ("sendy.gg follows GitHub"). |

## What the sandbox allows

- **Reading**: the project folder (code, `node_modules`, `artifacts`, `lib`, `game`), the Node
  runtime (`~/.nvm/versions/node/v24.21.0`), and the system's own files (Apple's `system.sb`: the
  system libraries, `/System`, `/usr/lib`, `/usr/share`, the time zones), plus `/etc/hosts` and the
  resolver settings. The server also sees the names of the folders on the way down to these (a
  `stat`, not a listing).
- **Writing**: the public save (`game/.public-save`), the public instance's testnet state
  (`game/.public-testnet`), and its own temp folder (`game/.public-tmp`, which is also its `TMPDIR`
  and `HOME`: Hardhat makes its settings folder there). The testnet cast's and operator's key files
  in the testnet state can be read but not written. The log needs no rule: the launcher opens
  `game/.public-logs/server.log` before the sandbox starts.
- **Processes**: only `node` itself, which `sandbox-exec` starts. No fork and no exec of anything
  else, so no shell, no `curl`, and no second `node`. The server has no `child_process` use
  (`server.mjs`, `testnet.mjs`, `gate/`, `sendrh/`, `meta/`, `lib/`).
- **Network**: listening on the one TCP port (`PORT`); out on TCP port 443 to the internet (the
  testnet's RPC, the Anthropic API if a key is ever set); name lookups through the system resolver
  (mDNSResponder's socket).

## What it denies

Everything else, which includes:

- the rest of the home folder: `~/Desktop` (JustSendIt too), `~/Documents`, `~/Downloads`,
  `~/Library` (Brave, Chrome, MetaMask's data, the Keychains, Hardhat's keystore, `cloudflared`'s
  tunnel token), `~/.ssh`, `~/.config` and every other dotfile, `/Users/Shared`, and other disks
  (`/Volumes`);
- inside the project: this Mac's own game (`game/.save` and every `game/.save-backup-…`: its store
  keys and sessions), its testnet state (`game/.testnet`), unless the public instance is
  deliberately pointed at it (below), and `.agents`;
- writing anywhere else: the project, `game/public` (what visitors are served), the server's own
  code, the Node runtime, `/tmp`, this user's system temp folder, `~/Library/LaunchAgents`;
- connecting to this Mac itself: the 4747 game (which trusts this Mac), the Trezor Bridge, Discord,
  `cloudflared`'s metrics, any other local port, the ssh-agent and every other local socket;
- other ports and UDP (raw DNS included); listening on any other port.

### What it can't do (and what covers it)

- **The address it listens on.** `sandbox-exec` names an address only as `localhost` or `*`, and
  for a bind its `localhost` also matches `0.0.0.0`. So the sandbox pins the port and not the
  address. The address is kept to 127.0.0.1 by the launcher (`HOST` is fixed) and by
  `loopback-only.mjs`, which refuses any other bind from the server's own code. A process that is
  already compromised could still bind `0.0.0.0:4800` through Node's internals, and it would then
  be reachable from the local network. The macOS firewall closes that gap (see "For the owner").
- **Where it connects.** Out is TCP 443 to any host: `sandbox-exec` can't name hosts. A compromised
  server could send what it can read (the project's code, the public save, its testnet state) to
  any https server. It still can't read anything listed under "What it denies".
- **The same macOS user.** The sandbox is the wall between the server and this user's files. A
  separate macOS user would be a second wall (see "For the owner").
- **`sandbox-exec` is deprecated** by Apple, but it works on this Mac (macOS 13.5). If a future
  macOS removes it, the launcher fails to start the server. It never starts one without the
  sandbox.

## Running it

```sh
game/ops/public-run.sh --console                       # in the foreground, log to this terminal
game/ops/public-run.sh                                 # in the foreground, log to game/.public-logs/server.log
PORT=4996 game/ops/public-run.sh --check               # the proof (any free port): "63/63 as expected" (62 with no ssh-agent)
curl -s -H "Host: sendy.gg" http://127.0.0.1:4800/api/config   # is it up? {"public":true,...}
```

The launcher's defaults are the go-live settings (its header lists them): `PUBLIC_ORIGIN=https://sendy.gg`,
`PORT=4800`, `HOST=127.0.0.1` (always), `SEND_GAME_SAVE=game/.public-save`, `NPC_BRAIN=offline`,
`PUBLIC_ONLY=1`, `ABOUT_SYNC=0`. It starts the server with `env -i`, so only those settings and
game/PUBLIC.md's limits reach it, never the caller's tokens or keys. `ANTHROPIC_API_KEY` passes
when it is set. `NODE_OPTIONS` passes only when it sizes the heap, so it can never open a debugger port.

- **`PUBLIC_ONLY=1`**: a request that would count as this Mac's own page (`isLocal`: a loopback
  peer with no proxy header asking for `127.0.0.1:4800`) gets a 403, and so does such a socket. The
  public world then has no owner on this Mac: no reset, no time machine, no signing as the practice
  chain's owner, no cast's words, and no unguarded testnet cast. Visitors are unchanged. To check
  the server from this Mac, ask for `Host: sendy.gg` as above.
- **`ABOUT_SYNC=0`**: the About page's facts are left to this Mac's own instance on 4747 (they live
  in `game/public/meta`, which the sandbox keeps read-only). What's new still lists every change a
  build ships: live-switch.sh writes `game/public/meta/shipped.json` (git-ignored, from
  `game/tools/shipped.mjs`) in the next folder before its server starts.

As a LaunchAgent (after "Going live"):

```sh
launchctl print gui/$(id -u)/com.sendy.public | grep -E "state|pid"   # running?
launchctl kickstart -k gui/$(id -u)/com.sendy.public                  # restart
launchctl bootout gui/$(id -u)/com.sendy.public                       # stop (until the next login or bootstrap)
tail -f game/.public-logs/server.log                                  # the server's log (one old log kept past 50 MB)
```

## Going live

1. Stop the public server that runs now without the sandbox. Find it by its port:
   `lsof -nP -iTCP:4800 -sTCP:LISTEN`, then `kill <that pid>`. Never `pkill node`: 4747 is the
   owner's own game.
2. `PORT=4996 game/ops/public-run.sh --check` and read the last line: `63/63 as expected` (62 when
   the terminal has no ssh-agent).
3. Install and start the LaunchAgent:
   ```sh
   mkdir -p ~/SendSolidityTest/game/.public-logs
   cp ~/SendSolidityTest/game/ops/com.sendy.public.plist ~/Library/LaunchAgents/
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.sendy.public.plist
   ```
4. `curl -s -H "Host: sendy.gg" http://127.0.0.1:4800/api/config` answers `{"public":true,...}`, and
   `https://sendy.gg` plays.
5. The tunnel's ingress stays `service: http://127.0.0.1:4800`. Use `127.0.0.1` rather than
   `localhost`, and don't set an origin Host header override.

### sendy.gg follows GitHub

sendy.gg is always what `main` of the owner's deploy repo holds, once it
passes. Cloudflare can't build or host this game: it is a Node server holding the shared practice
chain, the saves and the live sockets, so Cloudflare only carries visitors to this Mac through the
tunnel. The link to GitHub lives on this Mac instead:

- `com.sendy.deploy` (LaunchAgent, template `com.sendy.deploy.plist`) starts `auto-deploy.sh`, which stays and makes
  a pass every 2 minutes (`SENDY_DEPLOY_EVERY`), each as GitHub's `main` last fetched has the script: `origin/main`'s
  is copied to `~/.config/sendy-deploy/pass.sh` before the pass fetches (and only when bash can read it), so a push
  that changes `auto-deploy.sh` is deployed by the script it replaces when that pass is the first to fetch it; the new
  script runs from the pass after. It stays because launchd holds timed starts back on a Mac short of memory
  ("pended nondemand spawn" in `launchctl print`; on 2026-12-13 no pass came for 6 hours); launchd's own 2-minute
  timer only starts it again if it ends. A silence of 15 minutes or more is written in the log when it is over, and
  `--status` says when the last pass was and how to start the job if none comes. Each pass runs through
  `taskpolicy -a` and `nice`: at launchd's background priority it gets about 8% of one core on a busy Mac
  (measured 2026-12-13), and a 12-minute build took hours. To have a
  change to the deployer deploy itself: `--hold`, push, wait until `~/.config/sendy-deploy/pass.sh` is the pushed
  script (`git -C ~/SendSolidityTest show origin/main:game/ops/auto-deploy.sh | cmp - ~/.config/sendy-deploy/pass.sh`)
  and no pass is running (`--status`), then `--release`.
- Its fetch of `main` is tried up to 4 times (5, 10 and 20 s apart): this Mac's one resolver (the router) now and
  then can't find github.com for a moment, which was every "could not fetch" line up to 2026-11-17. A fetch that
  lands on a later try is logged; one that never lands logs git's own words (credentials masked) and the next pass
  tries again.
- A pass with nothing new takes a second and logs nothing. When `main` moved past what is live, it
  checks the new commit out in its own build worktree (`~/sendy-build`, `npm ci` when the lockfile
  changed), builds the production contracts (`contracts-build.mjs`: a few files at a time, kept as they are built),
  runs the quick checks (the README and the About page against their sources), then every test (contracts on the
  production profile through `contracts-test.sh`, then the game server's `node --test` suites, told the live save's applied replaces through
  `STORAGE_RULE_APPLIED_FROM` so only a replace still pending must carry a current storage-rule record), and runs
  `update-live.sh <commit>`: a rehearsal on
  a copy of the live save, then the same in-place upgrade on the live one (game/PUBLIC.md,
  "Updating sendy.gg"). No reset: accounts, Send IDs, progress and the @send claim are kept.
- Spaced out (owner, 2026-11-03: "space out the deploy to manage the load of the machine memory. No rush"): a pass
  starts at least 30 minutes after the last deploy (`DEPLOY_MIN_GAP`), only while the 5-minute load average is under
  36 (`HEAVY_MAX_LOAD`), in its own slot beside the heavy-job slots builders on this Mac share
  (`~/.config/sendy-heavy`). Otherwise the next tick tries again; the log says once why it waits.
  The contract suite (the heaviest step) runs only when `contracts/`, `lib/`, `test/`, `hardhat.config.ts` or the
  lockfile changed since what is live. The server suites run four files at a time, and a file that fails is run again
  on its own (its long timing tests time out on a busy Mac), four runs in all (`DEPLOY_SERVER_TRIES`), the later ones
  once the Mac is calm or ten minutes are over (`DEPLOY_CALM_LOAD`, `DEPLOY_CALM_WAIT`): failing every run stops the
  pass and names the file, and a file that passed on a later run is named in the log.
- What a commit has passed is kept (`~/.config/sendy-deploy/proved`), so a pass that was stopped part-way goes on from
  there. A commit that failed is tried again only when asked (`--retry`), and then only what it had not passed runs.
- A commit that fails any step never goes live and isn't tried again by itself; the next push is. The log says what the
  failure left on sendy.gg: nothing before `update-live.sh`'s live step; in it, the old commit and its server again
  (`live-switch.sh` rolls back; the live save keeps what the upgrade sent, journaled). If even the rollback can't
  bring a server up, the commit is not marked failed and `live-half` stays in the state folder: the half-done state.
  When that state looks like sendy.gg is down (the mark says the rollback failed, or `launchctl print` shows
  `com.sendy.public` isn't loaded) and no way back has failed since, the next pass first takes the way back (below),
  before the deploy gap, the load check and the slot; the commit's retry follows at a later pass. Otherwise, or after
  that, the commit is tried once more, even when the live checkout is already at the target, at least
  `DEPLOY_MIN_GAP` after the end of the last attempt. A newer push that lands in another commit's half-done state gets
  its own first try and retry (the failed mark is judged against the unfinished step's own commit). If the retry fails
  too (before the live step, or with another failed rollback), the commit is marked failed and from then on a pass
  only takes the one way back: `update-live.sh --back` (the commit the unfinished step started from, its `artifacts/`
  and `node_modules` moved aside as `.prev`, and its server again; no build, tests, rehearsal or upgrade). That builds
  nothing, so it waits for no deploy gap, no calm machine and no deploy slot; a way back that brought no server up is
  taken again `DEPLOY_BACK_GAP` (5 minutes) later, until a server listens or a new push comes. Taken by hand, a way
  back that works marks the commit failed in the deployer's state too, so `--release` deploys only a newer push.
  Only a
  fast-forward of what is live deploys by itself; a rewritten `main` (a rollback, a force-push)
  waits for `update-live.sh <commit>` by hand.
- `update-live.sh` on the live checkout shares the deployer's state: it reads and clears `live-half` (so a hand run
  takes the same way back) and holds the deployer's run lock (`~/.config/sendy-deploy/run`) for its live step and
  `--back`, so a hand run and a pass never overlap; a pass that finds the lock held waits for the next tick.
  `--rehearse-only` and a scratch live checkout (`SENDY_LIVE`) touch neither unless `SENDY_DEPLOY_STATE` names a state
  folder.
- The log is `~/Library/Logs/sendy-deploy/deploy.log`, with each attempt's full output beside it
  (`<commit>.log`: a retried commit appends a new `== attempt` section, and what the log line says about an attempt,
  its retried test files and update-live's own words, comes from that section only); the state is in
  `~/.config/sendy-deploy`.

```sh
game/ops/auto-deploy.sh --status          # live, GitHub, held, half-done or failed, the last lines of the log
game/ops/update-live.sh --back            # the way back from an unfinished live step (--hold the deployer first);
                                          # run it from the new build's checkout (~/sendy-build): ~/sendy-live's older commit may have no --back
game/ops/auto-deploy.sh --hold "why"      # pushes still land on GitHub; nothing goes live
game/ops/auto-deploy.sh --release         # the next pass deploys GitHub's main
game/ops/auto-deploy.sh --retry           # try a commit that failed again, from the step it stopped at
cp ~/SendSolidityTest/game/ops/com.sendy.deploy.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.sendy.deploy.plist
```

The deployer runs outside the game server's sandbox (it needs git through gh's sign-in, npm, the
contract build and launchctl) and listens on nothing. Whoever can push to `main` decides what
sendy.gg runs, so the repo stays private and its collaborators are the owner's own accounts.

### The testnet at go-live

This Mac's own game keeps its testnet state in `game/.testnet`. The public instance keeps its own in
`game/.public-testnet`, and the sandbox hides `game/.testnet` from it. Before this change, any
visitor request with `?net=testnet` (for example `/api/rh/status?net=testnet`) made the public
server open that folder's SendRH store and keyring, and start the testnet keeper, in a second
process next to 4747.

While the world isn't deployed on the testnet (`testnetReady: false`), nothing more is needed. Once
it is:

- put the testnet cast's and operator's key files that the public server should sign with into
  `game/.public-testnet` (`cast-keys.json`, `operator-key.json`, 0600); the sandbox lets it read
  them, never write them;
- or set `SEND_TESTNET_STATE` to `game/.testnet` in the plist, and the sandbox then lets it in.

Either way, two servers signing with the same testnet keys race each other for nonces, so only one
of them should run the testnet's background work.

## The proof (2026-10-30, macOS 13.5, Node 24.21.0)

The server ran under the sandbox on a throwaway port (4998), with its own throwaway save, testnet
state and temp folders, and `PUBLIC_ORIGIN=https://sendy.gg`. It was started the way launchd starts
it (`env -i`, cwd `/`; a `SOME_SECRET_TOKEN` in the caller's environment did not reach it). In front
of it ran a stand-in for Cloudflare and `cloudflared`: TLS for `sendy.gg` with a throwaway
certificate, `Host` kept, and `CF-Connecting-IP`/`X-Forwarded-For` added and overwritten as
Cloudflare does, WebSockets included. Headless Chrome resolved `sendy.gg` to it and nothing else.

- **Boot**: a fresh save built the world (55 modules) and served the page, and a restart replayed
  the save's 377 blocks. The final profile's run (a fresh boot, both visitor flows, and the testnet
  half opened by `/api/rh/status?net=testnet`) logged no sandbox denial.
- **A practice visitor** (the title's Play practice, an account, a name, a Send ID signed in, two
  cast moves and Dave's deposit mined, progress saved): every step passed. The save was written
  (`visitors/saves/<account>.json`), and the visitor's time machine, reset and owner signing were
  refused.
- **The 3D world** over `wss://sendy.gg/api/rh/world`: welcomed as a signed-in player, with no IP
  address and no path in any frame.
- **From inside the sandbox** (`--check`), 63 attempts, all as expected:

| Attempt | Result |
|---|---|
| read a file in `~/Desktop` (JustSendIt's `package.json`), open JustSendIt's database, list `~/Desktop` | denied (EPERM) |
| read a file in `~/Library/Application Support/BraveSoftware`, list Brave's MetaMask data, read Chrome's | denied |
| list `~/Library/Keychains`, Hardhat's keystore folder, `cloudflared`'s folder | denied |
| list `~/.ssh`, read `~/.ssh/known_hosts` and `~/.ssh/config`, read `~/.zshrc`, list `~/.config`, `~/Documents`, `~/Downloads`, the home folder, `/Users/Shared`, `/Volumes` | denied |
| read 4747's store keys (`game/.save`), list a save backup, `.agents`, `game/.testnet` | denied |
| write in the project, `game/public`, `game/public/meta`, `~/Desktop`, the home folder, `~/Library/LaunchAgents`, `/tmp`, the user's system temp folder; open `server.mjs` or the node binary for writing; write the testnet key files | denied |
| write in the public save, its testnet state, its temp folder; read the page and `node_modules` | allowed |
| spawn `/bin/sh`, `/usr/bin/curl`, another `node`; `spawnSync /bin/sh`; `process.execve("/bin/sh")` (run separately: node aborts with EPERM) | denied |
| listen on 127.0.0.1:PORT | allowed |
| listen on 0.0.0.0:PORT through Node | refused by `loopback-only.mjs` |
| listen on another port (127.0.0.1 or 0.0.0.0, raw) | denied |
| raw bind of 0.0.0.0:PORT past the guard | **allowed**: the limit above |
| look up and connect to `rpc.testnet.chain.robinhood.com:443` and `api.anthropic.com:443` | allowed |
| connect to the RPC on port 80; to 127.0.0.1:4747, :4800, :21325 (Trezor Bridge), :20241 (`cloudflared` metrics), :443, `[::1]:443`; the ssh-agent socket; UDP to 1.1.1.1:53 | denied |
| a variable named like a key, token, secret or password in the server's environment | none |

## The route audit (`server.mjs`, `gate/`, `sendrh/`, `meta/`)

These ran against the sandboxed server, through the tunnel stand-in and directly from this Mac.

- **Files outside `game/public`**: refused. Through the tunnel, 22 paths were tried (`..`,
  `%2e%2e`, `..%2f`, `..%5c`, double encoding, `//etc/passwd`, NUL, `/node_modules/…`,
  `/game/server.mjs`, `/vendor/..%2f…` toward `.save` and `.public-save` keys): every one answered
  403, 404 or 400. The server resolves the decoded path and checks that it is under `game/public`.
  There are no symlinks in `game/public`. `/vendor/ethers.min.js` is the only file served from
  outside it (one fixed path), and the rest of `/vendor/` is under `game/public`.
- **Request data reaching code or files**: nothing reaches `eval`, `Function`, a dynamic `import()`
  or `child_process`. `node:vm` (the NPC corpus) and about-sync's `import()` run on the
  repository's own files at start. The only file paths built from a request are save keys, checked
  as an address or `acct-<n>`.
- **Debug, admin and machine-only routes**: none is reachable by a visitor. The time machine, reset,
  the cast's words, the keeper's details, and the practice owner's and chain-control JSON-RPC
  (`evm_*`, `hardhat_*`, `debug_*`) answer 403 or a JSON-RPC refusal. `isLocal` with tricky headers
  never made a visitor local: `Host: 127.0.0.1:4800` or `localhost` through the tunnel,
  `CF-Connecting-IP: 127.0.0.1`, `X-Forwarded-For` spoofing, `Host: sendy.gg` with no proxy header.
  IPv6 loopback can't connect, since the server listens on 127.0.0.1 only. Other Hosts and Origins
  (`evil.test`, `sendy.gg:443`, `sendy.gg.`) get 403. `/dev/*.html` (art and audio preview pages)
  are reachable. They are static and call no API.
- **The WebSocket**: only `/api/rh/world` upgrades (101). `/api/rh/world2`, `/api/rh/world/`,
  `/`, `/rpc` and `//api/rh/world`, another Origin, another Host, and this Mac itself under
  `PUBLIC_ONLY` all get 403.
- **What responses reveal**: 77 responses were checked (pages, 4xx and 5xx, malformed JSON, JSON-RPC
  errors, the status, keeper, state, world, NPC answers to "where are the files / what is the IP /
  what is your user name"). None held a home path, the user name, the host or computer name, the
  LAN address, the visitor's address, `node_modules`, `file://`, a stack frame, `X-Powered-By` or a
  `Server` header. A visitor's 5xx says only "something went wrong on the game server".

Found and fixed:

1. **This Mac counted as the public world's owner.** On the public instance, any process on this
   Mac that sent a plain request to `127.0.0.1:4800` was "this machine's page", with the reset, the
   time machine, signing as the practice chain's accounts 0–8, the cast's words, and the testnet
   cast signing whatever it was asked through `/rpc/testnet`. A request forgery in any other local
   app would have been enough. Fix: `PUBLIC_ONLY=1` (`server.mjs`, a guarded hook on requests and
   sockets; the launcher sets it).
2. **The public server shared 4747's testnet state.** A visitor's `?net=testnet` request opened
   `game/.testnet`'s store and keyring (and, with the new at-rest code, could migrate them) and
   started a second testnet keeper. Fix: the launcher's `game/.public-testnet`, and the sandbox hides
   `game/.testnet`.
3. **The public process wrote into `game/public`** (the About sync at start). Fix: `ABOUT_SYNC=0`
   (`server.mjs`, a guarded hook); the sandbox makes `game/public` read-only.
4. **A malformed `%`-escape in a path** answered 500 and wrote a server-error line to the log for
   each request. It now answers 400 (`server.mjs`).
5. **The server inherited the whole calling environment** (any token or key in it), and
   `NODE_OPTIONS` could open a debugger. The launcher now starts it with `env -i` and an allow-list.

Not changed:

- `testnet.mjs` sends the user agent `SendDiamondForge/1.0 (local game; +https://sendy.gg)`
  to the testnet's RPC, which names a GitHub account. Visitors never see it.
- The server's own outbound requests (the testnet's RPC, Anthropic) come from this Mac's internet
  address, as every app's do. Visitors never see it.

## For the owner (needs an administrator, or a choice)

- **Turn on the macOS firewall**: System Settings → Network → Firewall → On. Under Options, "Block
  all incoming connections" is the strongest setting. The tunnel only connects out, so it keeps
  working. This closes the one gap above (a compromised server binding `0.0.0.0`).
- **Optional, a second wall: a separate macOS user** for the server (an administrator creates it:
  System Settings → Users & Groups). Every standard user is in the `staff` group, and the home
  folder here is `drwxr-x---` for `staff`. So run `chmod 700 ~` first, or that user could read much
  of this one's files. The project and Node would then need to live where that user can read them,
  and the LaunchAgent would become a LaunchDaemon with a `UserName`. The sandbox stays on top.
- **Go live** with the steps above. Until then the public server on 4800 runs without the sandbox.
