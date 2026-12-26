# Privacy: what the game keeps about people, and how

The owner asked for "total encryption", no route back to this Mac, no IP address shown, and
SendRH.com's encryption rules applied to the whole Send diamond. This file is the contract for the
game server. The sandbox and the route audit are in `game/ops/README.md`.

The code lives in a few places:

- `game/sendrh/keyring.mjs` holds the keys.
- `game/sendrh/atrest.mjs` lists every encrypted value and runs the migration and the rotations.
- `game/sendrh/privacy.mjs` takes IP addresses and secrets out of text.
- `util.ipTag` (in `game/sendrh/util.mjs`) turns a visitor's address into a tag.

The tests are:

- `game/sendrh/test/keyring.test.mjs`
- `game/sendrh/test/atrest.test.mjs`
- `game/gate/test/privacy.test.mjs`

## 1. SendRH.com's rules (read from `~/Desktop/JustSendIt`: `lib/keys.js`, `server.js`, `DEPLOY.md`, `SECURITY.md`)

**The keyring** (`lib/keys.js`):

- **Cipher.** Personal fields are encrypted with AES-256-GCM. A value is stored as `v2:<kid>:` +
  base64(iv | tag | ciphertext), with the `v2:<kid>:` head as the AAD. Key 1 also keeps the older
  `v1:` form.
- **Lookups.** An equality lookup goes through a blind index:
  `bidx_e(s) = AES-256-ECB_{outer_e}(HMAC-SHA256(inner, s))`. The outer layer is a permutation, so
  a stored index moves to a new epoch without knowing what it indexes.
- **Where the keys live.** The ring is a JSON file with a checksum (`DATA_KEY_FILE`). It sits on its
  own volume, away from the database and the backups, and is mode 0600.
  - It is written atomically: a temp file, fsync, rename, fsync of the folder.
  - A lock file lets only one writer in at a time.
  - `keyring.prev.json` covers a crash halfway through a write.
- **One owner.** Only the server that owns the database (by database id and folder) may rotate the
  ring or drop keys. Anything else only decrypts.
- **Rotation.**
  - A new data key comes every `KEY_ROTATE_HOURS` (24). Everything is then re-encrypted in batches:
    the live database (compacted, with `secure_delete` on) and every backup file.
  - A new index epoch comes every `IDX_ROTATE_DAYS` (7), at `KEY_ROTATE_HOUR` (4). This needs a
    restart.
  - An old key is dropped, and its bytes zeroed, only when no live value and no backup value still
    needs it, and `KEY_DROP_GRACE_MIN` (60) has passed. Values no key opens are kept as they are and
    counted.
- **Escrow.** Every version of the ring is sealed to an offline X25519 public key. The recovery key
  is printed once and kept off the machine. Rotation refuses to run without escrow unless it is told
  otherwise.
- **Fingerprints only.** Nothing prints a key; a key is named by a short fingerprint.

**What it encrypts:**

- Emails, linked wallets and OAuth subjects (`identities.identifier_enc`, looked up by blind index).
- 2FA secrets, live and pending.
- Tracked wallets and tracker reports.
- Per-user preferences and holder proofs.
- Sign-in challenge messages.
- The wallets that API keys and burn proofs name.
- Diamond Hands follows and moves.
- Wallet-history blobs.

These are not encrypted:

- Sessions are stored as the SHA-256 of the cookie.
- Passwords are scrypt hashes (16-byte salt, 64-byte key, 1024-character cap, a dummy hash for
  unknown names).
- Public content is kept in the clear because it is public: usernames, posts, comments and the
  follow graph.

**IP addresses:**

- **Never in the clear.** An address is only ever a blind index (`bidx("ip:" + ip)`). The unit is an
  IPv4 address or an IPv6 /64.
- **Kept only as long as its check needs it.** A signup's index goes after 90 days. A call's goes
  after the 7-day ring window plus a day. `last_ip`, `vote_ip` and `author_ip` are no longer written.
- **Daily visitors** are counted by an HMAC under a key made fresh each day. The key and the
  fingerprints are deleted the next day; only the totals stay.
- **Backups** are scrubbed of IP indexes, sessions, challenges, nonces, burn proofs, visit keys and
  `email_misses`, then VACUUMed.
- **`data_history`** never keeps anything encrypted or indexed, sign-in material, IPs or wallets.

**Logs:**

- No keys or secrets are ever logged.
- A seed phrase is redacted before a question reaches a model, and is never stored.

## 2. The game's rules

**The keyring.** The game uses the same design, in `game/sendrh/keyring.mjs`:

- **One ring per save.** The ring is `<save>/keys/keyring.json`, mode 0600 in a 0700 folder: so
  `game/.save/keys/`, `game/.public-save/keys/` and `game/.testnet/keys/` (or the public instance's
  `game/.public-testnet/keys/`). It is outside `game/public`, which is the only folder served, and
  `openKeyring` refuses a path under it. It is checksummed, written atomically, and refused if
  another account can write it.
- **Ciphers.** Data keys are AES-256-GCM with the site's `v2:<kid>:` value form. The blind index uses
  the site's epoch scheme.
- **Rotation dials:** `GAME_KEY_ROTATE_HOURS` (24), `GAME_IDX_ROTATE_DAYS` (7),
  `GAME_KEY_ROTATE_HOUR` (4, local time; a day late it runs at any hour), `GAME_KEY_DROP_GRACE_MIN`
  (60) and `GAME_KEY_TICK_SEC` (300). Setting a rotation to 0 turns it off.
- **No restart for an index rotation.** The game does the flip live, in one synchronous step: the
  ring's new epoch is written, then every stored index is moved. Each store computes an index in the
  same tick as the statement that uses it, so no request sees a half-moved state.
- **Dropping keys.** An old key goes when the census over the whole save finds nothing under it and
  the grace has passed. Its bytes are zeroed and it is removed from the file.
- **The encounter secret** (signing Glitchling encounters) also lives in the ring.
- **Counts only.** `node game/tools/privacy-migrate.mjs <save> --check` shows where a save stands:
  counts per key, never a value.

**Encrypted at rest** (`atrest.mjs` `DBS` and `FILES` is the one list):

| Where | What | How |
|---|---|---|
| `rh/rh.db` `logins` | email | blind index only (`email_idx`); the game never needs to read an email back, so no copy is kept, not even encrypted |
| | authenticator secret, live and pending | encrypted |
| | password | scrypt (as on the site) |
| `rh/rh.db` `sessions` | cookie | SHA-256 only (as on the site) |
| | the wallet that signed in | encrypted, plus a blind index (`wallet_idx`) |
| `rh/rh.db` `challenges` | the wallet | blind index |
| | the sign-in message | encrypted (dropped at every index rotation) |
| `rh/rh.db` `content` | a post's, comment's, bio's or proposal's words, and their salt | encrypted; the hash, on-chain anyway, stays plain |
| `rh/rh.db` `notifications` | the bell's text (it can quote someone's words) | encrypted |
| `rh/rh.db` `media` | a picture's salt, its file's own key (`fkey`), its perceptual hash (`phash`) | encrypted; the hash, on-chain anyway, stays plain; the picture's pixels only as a blind index (`digest`) |
| `rh/media/<hash>.bin` | an uploaded picture (re-encoded from its pixels: no EXIF, GPS, colour profile or text, nothing under transparent pixels) | AES-256-GCM under its own random key (`fkey`, wrapped by the keyring), the hash as AAD: a rotation rewraps the key, never the file |
| `rh/meta.db` | NPC notes about a player, NPC lessons | encrypted |
| `visitors/visitors.db` | a practice visitor's account key | encrypted |
| | the visitor cookie | SHA-256 only |
| `visitors/saves/*.json`, `players/*.json`, `progress.json` | progress saves (a chosen name, commit salts, the feed) | the whole file encrypted |
| `visitors/cast-moves.jsonl`, testnet `cast-moves.jsonl` | who asked the cast for which move (not on-chain: the cast signs) | each line encrypted |
| `rh/rocket-seeds.json` | Rocket Run seeds before their reveal (retired 2026-12-13: no new ones are made) | the whole file encrypted |

The site keeps posts in the clear because they are public. The game encrypts them anyway: a private
squad wall's words, and words an author deleted, must not sit readable in a file. Display names
(usernames) stay in the clear, as on the site; they are on-chain handles.

**IP addresses are never written anywhere.** That covers databases, files and logs. It is stricter
than the site, which keeps keyed hashes of addresses.

- **Rate limits** count `util.ipTag(req)`, never the address. The tag is an HMAC-SHA256 of the
  address (an IPv6 /64 as one, like the site's `ipKey`), under a key that:
  - is made at random in memory;
  - is never written;
  - is replaced at 00:00 UTC.

  That covers new practice accounts per address, JSON-RPC budgets, world sockets per address,
  sign-in and nonce limits, word reads, the meta routes and guests' NPC talk. The failed-sign-in
  counter keys a typed name or email the same way.
- **Nothing sent out holds an IP.** No answer, socket frame or NPC prompt includes one:
  - world chat hides an address someone types;
  - words naming an address are refused;
  - a question to an NPC has addresses taken out before the model, the memory or the turns see it;
  - NPC notes and lessons refuse one;
  - the NPCs' knowledge says "localhost" where the docs say `127.0.0.1`.
- **Visitors' addresses never reach this process's disk.** Behind the tunnel, Cloudflare's
  `CF-Connecting-IP` is believed only from a loopback peer.

**Weather (Sendy Universe, `game/meta/weather.mjs`).** The 3D world shows the real weather where a player
plays. What is and isn't used:

- **Only a rough area, ~22 km across** (`public/js/meta/weather/kinds.js` `cellOf`), and nothing finer is ever
  looked up, cached or sent anywhere. In order:
  1. this device's location, **only** if the player ticks Settings → Weather "Use this device's location"
     (off by default). The page rounds it to its cell before it leaves the browser and sends only the
     cell's centre, in a POST body (never a URL). It is not kept, on the page or here.
  2. else Cloudflare's own coarse visitor location (`CF-IPLatitude`/`CF-IPLongitude`, believed only from
     the tunnel on this machine, like `CF-Connecting-IP`). The IP address itself is never looked up by
     this server and never sent anywhere;
  3. else the main city of the time zone the page reports (`America/New_York` → New York), from
     `sun.js`'s table;
  4. else none, and the page plays the game's own weather.
- **Fetched by the server, never the browser,** from MET Norway's keyless Locationforecast
  (`api.met.no`, CC BY 4.0): the cell's centre to two decimals and the user agent `SendyGG/1.0
  (+https://sendy.gg)`. No IP, cookie, Send ID, header of the player's or time zone name goes to them.
- **Kept in memory only:** one answer per cell for 12 minutes (and when that cell last had rain, for the
  rainbow), never tied to a player, never written to disk; logs say counts and "a lookup failed", never a
  place. The answer to the page has the weather and which source was used, not the place.
- **Off switch:** Settings → Weather "Weather from where I play" off asks nothing (the game's own cycle
  plays); `WEATHER=off` turns the lookup off on the server.

**Logs.** `installLogScrub()` (`server.mjs`, first thing) routes every console line, and an uncaught
error's report, through `scrubLine`. It takes out:

- IP addresses (loopback kept);
- emails;
- cookie values;
- bare hex secrets (session tokens, keys written without `0x`; transaction hashes keep their `0x`);
- API keys and bearer tokens.

The code never logs chat, words, notes, questions or keys in the first place.

**Permissions.** A save folder is made 0700 at start and its files are 0600 (the journal, the world,
the progress, every store and key file).

## 3. Inventory: every file the server writes

The class of each item says what it holds:

- **personal**: about a person, not public;
- **secret**: a key, or something that wins a game;
- **public by nature**: chain data or a chosen public name;
- **game state**: the game's own data, keyed by Send ID.

**Practice save** (`game/.save`, `game/.public-save`):

| File | Holds | Class | Treatment |
|---|---|---|---|
| `journal.jsonl` | every practice-chain transaction (from, to, calldata, block), visitors' funding | public by nature: the shared practice world's moves are everyone's to see (PUBLIC.md), and the words are never in it, only their hashes | plain, 0600; replayed at start |
| `world.json`, `genesis.json` | the world's addresses, the genesis date | public by nature | plain, 0600 |
| `progress.json` | this machine's player's progress | personal | encrypted |
| `keys/keyring.json` | the keys | secret | 0600 in 0700; `keys/server.pid` marks the owning server |
| `rh/rh.db` `logins` | username, email index, scrypt hash, TOTP, vouch tx, Send ID | username and Send ID public; the rest secret or personal | see section 2 |
| `rh/rh.db` `sessions` | cookie hash, wallet, Send ID, times | personal | wallet encrypted, cookie hashed |
| `rh/rh.db` `challenges` | wallet, message, nonce, browser hash | personal, ten minutes | wallet indexed, message encrypted |
| `rh/rh.db` `content` | words, salt, hash, author Send ID, kind, space, confirmation tx | words personal; the rest public by nature | words and salt encrypted |
| `rh/rh.db` `notifications` | the bell's text, actor and owner Send IDs | personal | text encrypted |
| `rh/rh.db` `mutes` | who muted whom (Send IDs) | personal but pseudonymous | plain (as on the site) |
| `rh/rh.db` `media` | a picture's hash, salt, its file's own key (`fkey`), its pixels' blind index (`digest`) and a coarse perceptual hash of it (`phash`: 64 bits of a 9×8 brightness sketch, null for a plain picture), its uploader's Send ID, what it is for (a post, a profile picture), its type and size, the review (`status` pending/approved/rejected/removed/deleted/expired, when, by whom: owner, moderator, this machine or time, a reason code), the on-chain item that carried it (`ref`, space, private, block, tx) and when its file was deleted | the salt, key and perceptual hash personal; the hash public by nature; the rest game state | salt, key and perceptual hash encrypted, digest a blind index; when a picture goes, its key and salt go with it (a leftover copy of the file can't be opened); a rejected or removed picture's row stays as a tombstone (no salt, no key, no file, its digest and perceptual hash kept) so neither the same pixels nor a near copy can come back |
| `rh/media/<hash>.bin` | an uploaded picture, drawn again from its pixels (the upload itself is never written anywhere: it is decoded in memory, in a worker thread) | personal: only its uploader and the reviewers see it until it is approved and carried by its uploader's own post or profile | AES-256-GCM under its own key (see `fkey`); deleted at once when it is rejected, taken down, deleted by its uploader, its post deleted or hidden, or replaced as a profile picture, when it isn't posted within `SEND_RH_MEDIA_PENDING_MINUTES` (120), and when a posted one waits for review longer than `SEND_RH_MEDIA_REVIEW_DAYS` (7) |
| `rh/rh.db` `media_usage` | uploads per Send ID per UTC day | game state (counts only) | plain, kept three days |
| `rh/rh.db` `post_alerts` | whose posts ring whose bell ("tell me when this person posts": Send IDs), when it was switched on, the block it counts from, and the flood guard's window (its start, rows, the last row's id and how many posts it stands for) | personal but pseudonymous: who watches whom | plain, like mutes; private to the account (only its own `GET /api/rh/alerts` lists it); a row goes when it is switched off or the follow is undone |
| `rh/rh.db` `refs`, `members`, `communities`, `moderators`, `invite_posts`, `meta`, `relay_usage`, `operator_usage` and the duty tables (`wallets`, `calls`, `hops`, `proposals`, `levels`, …) | read from the chain's events, or counts | public by nature, or game state | plain |
| `rh/rh.db` `handle_watch` (public mode) | per Send ID the @handle key an `RhHandleSet` named, its block, log and transaction, whether it was read again for a window an older build walked, when it last became pending (its place in line), and the name check's verdict (`sendrh/handles.mjs`, `gate/handle-watch.mjs`): kept, the member's own, taken back, or waiting for sendrh.com, with its retry time | read from the chain's events; the verdict is game state (whether a name is a SendRH.com member's is sendrh.com's public handle check) | plain |
| `rh/rh.db` `handle_founders` (public mode) | per Send ID the transaction of its `RhAccountCreated` and the practice visitor (its row id) whose move that was (`sendrh/handles.mjs`, round 7: a clear is charged only to a visitor whose moves founded the Send ID) | read from the chain's events and the game's note of its own moves; no address, IP or tag | plain; one row per Send ID, kept |
| `rh/rh.db` `handle_moves`, `handle_clears` (public mode) | for a transaction the game sent, which practice visitor (its row id) and Send ID it was for and, when a @handle was checked before it, that handle's key and the verdict; and each name taken back: the clear's transaction, the Send ID, the visitor charged and the UTC day (`sendrh/handles.mjs`, round 6) | game state: who made which move on the practice world, by the visitor's row number; no address, IP or tag | plain; pruned after 3 days. The network a move came from is a day-keyed tag (util.ipTag) kept in memory only (`gate/handle-watch.mjs`), never written down |
| `rh/meta.db` `sport_matches`, `sport_players`, `sport_ratings`, `sport_pots` (Send Sports: each match's party code, sport, sides' size, NPC level, times, score and winner; which Send IDs played on which side (and a bowler's own game); each Send ID's rating per sport; each stakes pot the server opened on the practice chain (its pot number, party code, sport, currency, stake, when it opened and how it ended: no Send IDs, which are on the chain's own record of the pot). Where a visitor is (Cloudflare's country and region headers) is read only to keep stakes away from the places SendRH.com blocks, and never stored. Older saves may still hold the retired `sport_bookings`, `sport_picks` and `sport_called` rows; nothing reads or writes them now) | a Send ID's games | game state | plain |
| `rh/meta.db` `golf_rounds`, `golf_shots`, `golf_locks` (Send Golf: a party its host has locked is its code and when, gone when it is unlocked or after 30 days; a round's token hash, Send ID (0 a guest) and name, group code, caddy, bag, the hole, strokes, scores, ball and winds, when it started and ended; each shot's club, swing, from and to, lie and penalty) | a player's golf rounds and their best score | game state | plain |
| `rh/meta.db` `invite_modes` (party invites: who may invite a Send ID into a party, everyone, Frens only or nobody, and when it was set. The invites themselves, and who has a game page open, live in memory only; an invite's line in the 🔔 is a `notifications` row, cleared when the invite ends) | a Send ID's invite setting | game state | plain |
| `rh/meta.db` `kit_worlds`, `kit_reports`, `kit_progress`, `kit_community`, `kit_edits`, `kit_images` (KIT.md) | a Send ID's worlds; community worlds' edits (who, when); reports (guests by day-keyed IP tag); quest steps; the pictures a maker uploads for their world (re-encoded here: no metadata kept), with who uploaded each | game state | plain |
| `rh/meta.db` `npc_notes`, `npc_lessons` | an NPC's notes about a player, and what it learned | personal | encrypted |
| `rh/meta.db` `chat_reports` (a player's report of another: the two Send IDs, why (abuse, spam, cheat, other), when, how often the same player reported them that hour, who closed it and when) and its `lines` (the reported player's last 10 chat lines of the 10 minutes before, as chat showed them) | read by the owner and the moderators on their review list; deleted after 30 days. Every signed-in player's last 10 chat lines are otherwise held for 10 minutes in the server's memory only, never on disk | personal | `lines` encrypted; the rest plain |
| `rh/meta.db` `world_requests` (someone asking for a world of their own on sendy.gg/customworlds: their community's or brand's name, how to reach them, the world they'd like and a budget band; when). Who sent it is not kept: no Send ID, no address, and the daily limit's tag is in memory only | read by the owner on this machine only (`game/tools/world-requests.mjs`); no page or address gives one back; deleted after 180 days | personal | `body` (all of their words) encrypted; the time plain |
| `support/support.db` (the Support board: each comment's words, kind, status, time, device class (phone, tablet or desktop) and the features it is about, with its writer's Send ID and name, or "Guest 1234" for a guest; its answers and "me too"s) | shown to everyone on /support, as the form says before anything is sent; a writer deletes theirs for good, the team hides one | public by nature: written to be read | plain, 0600; links, emails, IP addresses, keys and recovery phrases are taken out or refused before anything is kept; a guest's hourly limit is a day-keyed tag of their address in memory only, never on disk; what is asked of Sendy's helper is not kept |
| `rh/meta.db` `realm_saves` (the Kingdom Realm: area, spot, xp, coins, bag, settings), `realm_loot`, `realm_earned`, `realm_farms`, and the ski resort's `ski_gear`, `ski_runs`, `ski_points` (gear, timed runs, trick points) | a Send ID's play in the realm and on the slopes | game state | plain |
| `rh/meta.db` `circuit_laps` (the Send Sky Circuit: one row per lap the server timed from a Send ID's kept moves: the car, the lap's ms, its 16 sector splits, the race it was in, the UTC day, when) | a Send ID's fastest laps, shown on the board with its name | game state | plain |
| `rh/meta.db` `racing_laps` (Send Racing: one row per lap the server judged from a Send ID's moves in a party's race: the course and its version, the car, the lap's ms, when; guests' laps aren't kept) | a Send ID's best lap on each course, shown on the board with its name | game state | plain |
| `rh/meta.db` `surfing_waves` (Send Surfing: one row per wave the server scored from a Send ID's moves in a party's heat: the spot and its version, the score, the seconds in the tube, its best move, when; guests' waves aren't kept) | a Send ID's best wave at each spot, shown on the board with its name | game state | plain |
| `rh/meta.db` `surfing_heats` (Send Surfing: one row per heat a Send ID surfed: the spot and its version, how long it was, the total of their best two waves, when) | a Send ID's best heat at each spot, shown on the board with its name | game state | plain |
| `rh/meta.db` `climbing_times` (Send Climbing: one row per wall a Send ID climbed to the top in a party's race: the wall and its version, its time, when; guests' times aren't kept) | a Send ID's best time up each wall, shown on the board with its name | game state | plain |
| `rh/meta.db` `skiing_runs` (Send Skiing: one row per run the server timed from a Send ID's moves in a party's race: the course and its version, skis or a snowboard, the time in ms with and without its missed-gate penalty, the gates missed, the top speed, when; guests' runs aren't kept) | a Send ID's best time on each course, shown on the board with its name | game state | plain |
| `rh/meta.db` `skiing_scores` (Send Skiing's park events: one row per run a Send ID finished: the event and its version, skis or a snowboard, the score the server counted from its moves, the run's clock, its best trick's name, when; guests' runs aren't kept) | a Send ID's best score on each park event, shown on the board with its name | game state | plain |
| `rh/meta.db` `live_games` (a game still on at a restart, sports, racing, skiing, the Colosseum, a Send Tournament and its table, or a race, lap or jump out in the world: its party code, each player's name, Send ID or guest seat (a hash of its key only) and place, the score, the clock) | so nobody loses a game: read once by the next server and deleted; over an hour old, unread | game state | plain |
| `rh/meta.db` `colosseum_records`, `colosseum_fights` (the Send Colosseum: each Send ID's party fights in total (played, won, knockouts, downs, damage, when last) and one row per party fight it fought out (won or not, knockouts, downs, damage, the mode, its rounds, when; a fighter who left, and a walkover, aren't kept); guests' fights aren't kept) | a Send ID's fights, shown on the board (today, this week, all time) with its name | game state | plain |
| `rh/meta.db` `base_jumps` (the Send Spire: one row per BASE jump the server read from a Send ID's kept moves and landed safely: the pull's height over the ground, the delay from the exit to the pull, how far from the landing zone's target it landed, the UTC day, when) | a Send ID's lowest safe pull, shown on the board with its name | game state | plain |
| `rh/meta.db` `citadel_heroes` (the Sendlands: XP per skill, talents, what of the XP the chain has recorded, quest points, titles, lit waystones, quest rewards waiting for room), `citadel_saves` (spot, hp, mana, settings, waypoints), `citadel_pack` (what a hero carries), `citadel_quests` (each quest's step, counts, start and the Send Power counts it began from), `citadel_chainq` (finished quests waiting for `citadelQuest`) | a Send ID's play in the Sendlands | game state | plain |
| `rh/meta.db` `citadel_graves` (a fallen hero's pack: where, whose, its name, the rim killer's Send ID, when it opens to all and goes), `citadel_world` (Noise per region; beacons, structures and plots with the Send ID and name of whoever lit, built or planted them, until they run out; the regions' bosses), `citadel_bank` (a bank call on its way: Send ID, items, its transaction, until the chain answers), `citadel_deposits` (a withdrawal's transaction hash and Send ID, kept so it is credited once) | the Sendlands' shared world, shown to every visitor (a grave's contents only to whoever may loot it) | game state; the transactions public by nature | plain. A hero's last position from its own `move` frames and the rim's hit log (10 s) live in memory only, never written down |
| `rh/meta.db` `positions`, `players` (shards, colours), `shards_found`, `blocks_hit`, `stars`, `glitchdex`, `chat_budget` (counts, never words), `mutes`, `encounters_used`, `npc_topics`, `npc_usage`, `npc_taught`, `ring_wins` (the sky race: which ring, who, the UTC day), `party_catches` (AirDrop Parties: which party and drop, which Send ID, when, and whether the chain has credited it; no position, no address), `guest_carries` (a Send ID that took a guest's progress from its browser: when, and counts of what came along; no ids, no address) | the 3D world's progress | game state | plain |
| `rh/meta.db` `sendling_duties`, `sendling_keeper` | the Sendlings keeper (`meta/sendlings.mjs`): per duty the module's own id of a Toy Box, a Capsule Egg's crack or a Prize Draw, the block or time it is due, its state, whether it waits for a restock, and its retry count; the block it followed the log walker to, the counters it reconciled to, today's number of sends. No Send ID, wallet, address or IP | read from the chain's events and views | public by nature, or counts | plain |
| `rh/rocket-seeds.json` | Rocket Run seeds | secret | encrypted |
| `visitors/visitors.db` | cookie hash, practice address, key, funding times, the email login keeping it (`login_id`), and when the cookie was last used or replaced (`seen_at`: the owner's 30-day cookie life reads it; for anyone else it is only the time of a sign-in or sign-out) | key secret; address public by nature; `login_id` a pseudonymous link | key encrypted, cookie hashed |
| `visitors/saves/<address>.json` | a visitor's progress | personal | encrypted (the file name is the practice address: public) |
| `visitors/cast-moves.jsonl` | Send ID, session wallet, cast member, call, hash, paid | personal (who asked) | each line encrypted |
| `visitors/visitors.db` `sendrh_links` | SHA-256 of SendRH.com's id for the account on this game, the practice account it signs in to, and the @handle, Send ID, Send Power, level, title and profile picture's file name (`picture`, `picture_asked`) from the last sign-in or the last live read (`live_at`); when the member allowed posting pictures and clips to their Send Wall, that id itself (`post_sub`, what a post names) and `post_ok`; whether SendRH.com says a wallet of theirs passed its holder check (`verified`: yes or no, when they share it; never which wallet or how much it holds), which decides who can make a World Kit world; when they ticked "Stay up to date" (offline_access), SendRH.com's refresh token (`refresh`, rotated at each use, dropped when SendRH.com refuses it) | the hash pseudonymous; the rest public by nature (shown on sendrh.com); `post_sub` lets this game's server post for them; `refresh` lets it read their Send Power, level and title again (nothing else) | plain, 0600; `post_sub` and `refresh` sealed (the save's keyring) |
| `game/.public-connect/sendrh-client.json` (outside the save) | this game's client id and secret at SendRH.com | secret | 0600 in 0700, never in git (.gitignore), ignored unless 0600 |
| `owner/OWNER-CODE.txt` | the one-time code that claims @send (PUBLIC.md, "The owner: @send") | secret | 0600 in 0700, deleted once used |
| `owner/owner.json` | the code's SHA-256, @send's Send ID, when it was claimed and by which practice address | hash secret-ish; address public by nature | plain, 0600 |

**Testnet state** (`game/.testnet`, or `game/.public-testnet`):

- `rh/`, `keys/` and `cast-moves.jsonl`, the same as above.
- `players/<wallet or acct-N>.json`: progress, encrypted. The file name is a wallet that plays on
  the testnet, public by nature.
- `cast-keys.json` and `operator-key.json`: testnet-only keys, 0600. They are not encrypted (see
  section 6).

**Elsewhere:**

- `game/.about/`: test totals and the platform's fingerprint. Public by nature, no person in it.
- **stdout / the log file:** scrubbed, as described under "Logs" in section 2.

**Kept in memory only:**

- the rate limiter's tags;
- pending two-factor sign-ins (5 minutes);
- an upload's bytes while it is decoded and drawn again (a worker thread; never on disk);
- recently served pictures, decrypted (a cache of `SEND_RH_MEDIA_CACHE_MB`, 64 MB; a picture leaves it the
  moment it is deleted or taken down);
- whether a session may review pictures or take them down (a minute);
- an NPC's last 12 turns with a Send ID (30 minutes; addresses taken out);
- world chat (never stored);
- each world instance's last word on its beach balls (where a kicked ball is and how fast it's going, the time,
  and the kicker's connection number for the session; no account, gone with the instance);
- who is in the world and where, for friends (Send IDs that follow each other: only they see it), the friend checks (the public follow graph, a minute) and waves between friends (never stored);
- the day key for tags.

**In the player's own browser** (`localStorage`, never on the server unless said):

- a guest's world progress, `meta.fun.guest.<net>`: shards, placed shards found, today's Send Blocks, stars and the
  Glitchdex (ids and counts). When a Send ID signs in there, it is offered them once: `POST /api/rh/meta/carry` sends
  that record (ids and counts only, with the session cookie, nothing personal), the server keeps what it accepts as
  that Send ID's progress (above) plus a `guest_carries` row, and the browser's record is then deleted;
- the power caught from a Send Block, `meta.cubePower.<net>` (which one, and when it ends): gone with its five minutes;
- the Glitchlings seen, `meta.fun.seen.<net>.<Send ID or guest>`, which never leaves the browser (a carry merges the
  guest's list into the Send ID's there);
- what a Send ID said to the offer, `meta.fun.carry.<net>` (`done` or `no` per Send ID), and "Not now" for the session
  (`sessionStorage`);
- Send Tournaments: `send.cup` (`sessionStorage`, this tab alone: the tournament's code, your seat and the pass to the game
  it sent you to), and `send.tournaments.picks`, how you set up your last one;
- the day a planned world refresh was last shown, `refresh.told.<date>`.
- the Send Sky Circuit's `meta.circuit`: the car last driven, each car's Pit Stop setup (paint and mods), and a guest's
  best laps (ms, splits, per car), which never leave the browser. The car a Send ID drives, with its paint and mods, goes
  to the world socket (`car` on its card, for this connection only, never on disk).

**Off this Mac:** what a player types to an NPC, or to the World Kit's Describe it and Ask Sendy (Send IDs only, with the world being built), goes to Anthropic's API when the Claude brain is on.
Before it goes:

- a key or recovery phrase gets the offline brain instead;
- addresses are taken out.

Nothing a player types is stored, except a note the NPC chooses to keep, which is encrypted and which
the player can read and delete.

## 4. Old saves: the migration

A save from before the keyring holds the stores' own `keys.json` (`util.storeKeys`) and plaintext
words, notes, saves and records. It migrates the first time a new server opens it, and the same code
runs from the CLI.

1. **The ring is made, and takes over the old email index key.** The ring is made with the old
   `rh/keys.json` index key as its `inner` key. The emails it indexed are still found, moved to the
   ring's epoch without knowing them.
2. **Every database is encrypted, once.** Each one is migrated in a single transaction: old sealed
   values are opened with their store's old key, and plaintext is encrypted. A database carries an
   `_atrest` table. Before its first run, words that merely look like a cipher are still words.
   Afterwards, a second run changes not one byte. The databases are VACUUMed after a rewrite.
3. **Files are sealed.** Saves, records, seeds and progress are sealed.
4. **The old key files are shredded** (overwritten, then removed) once nothing they opened is left.
   That covers `rh/keys.json`, `visitors/keys.json` and `rh/meta-keys.json`.

**Proof.** `plainDigest()` hashes every row and record in plaintext form, with indexes taken back to
epoch 0. The test, and the CLI, compare it before and after: it must be equal.

**After migrating, the old code must not run on the save.** The old code can't read `v2:` values,
and it writes with a key that is gone.

## 5. On-chain (`contracts/sendrh/`): what the diamond keeps about people

Nothing derived from an email, a password or an IP is on-chain:

- `rhVouch` takes the username, the 18+ and terms flags, an invite signature and an optional
  wallet's consent. It never takes an email or a hash of one.
- The email lives off-chain only, as a keyed HMAC, which can't be guessed without the key (a bare
  hash could be).
- The site's points bridge refs are `keccak256("sendrh.com:points_events:" + row id)`, not
  personal.
- Invite codes go on-chain only as the address of a key derived from the code. They are not
  personal.

These are public by design: anyone can read them from the chain, so no key can make them private:

- accounts (Send ID, kind, creation time, flags including "said 18+", strikes, read-only sanctions);
- handles (usernames);
- wallet links and the primary wallet;
- profiles as salted content hashes, and the Wall Style colours;
- posts', comments' and proposals' hashes, authors, times, spaces and reactions;
- follows, squads, communities, calls and votes;
- XP (the points counter: SendRH's `rhPoints`);
- Rocket Run flights (from before it retired);
- AirDrop Parties (`contracts/party/`): who hosted (Send ID, the paying wallet), every drop credited to a Send ID
  (`PartyCollected`), every AirDrop wallet's balance and every redeem to a wallet;
- the Sendlings group (`contracts/sendlings/`, Bazaar Offers in `contracts/frontier/`): which Send ID holds, plays,
  rents and rides each Sendling, its name, traits, Fuel and wardrobe, Prize Tickets and draw entries, Rally scores,
  rentals and bids; the game server's keeper settles boxes, eggs and draws from its own account, so its sends say
  only which item it settled. The world shows each player's active Sendling on its card (id, name, level, tint
  pack, eye traits, worn ledger ids): all read from the chain, cached in memory for 30 seconds, never written;
- every relayed action: `rhRelay(account, call)` from the operator, which shows what an account did
  and when;
- every transaction's sender, calldata and timing.

So on a public chain, privacy means keeping personal data off it: the words (only salted hashes go
on-chain), emails, passwords, two-factor secrets, sessions and IPs. The contracts do this today.
Nothing was changed in contract code.

## 6. What this does not do

- **The keys sit next to the data.** The site keeps its ring on another volume. Here a stolen save
  folder includes its keyring. What the ring adds over that is:
  - copies made earlier stop opening after a rotation drops their key;
  - other accounts on this Mac can't read the files (0600 in 0700);
  - nothing personal is ever in a log, a backup copy someone mails, or a file opened by another tool.

  **Turn on FileVault** to protect the disk itself. It is off on this Mac (2026-09 sweep), and it is
  the owner's setting to change.
- **No escrow.** There is no sealed off-machine copy of the ring as the site has. Losing
  `<save>/keys/keyring.json` loses that save's encrypted data. The practice world can be rebuilt; the
  testnet players' saves can't.
- **Deleted data may survive on disk.** APFS is copy-on-write, so `secure_delete`, VACUUM and
  shredding can't promise that the old physical blocks are gone. FileVault is what covers them.
- **Reset backups are not rotated.** Backup folders (`game/.save-backup-*`, made by a reset) keep
  their own ring and are never rotated. Their old keys stay with them. Migrate them with the CLI, or
  delete the ones no longer needed.
- **The testnet cast's and operator's key files** (`cast-keys.json`, `operator-key.json`) stay
  plaintext 0600 files, as the tools write them. They hold testnet-only keys.
- **Rotation runs in one synchronous pass** over the save. That is fine for today's sizes. A very
  large save (thousands of visitor saves) would pause the server for the pass.
- **A copy taken before a rotation stays readable** with the key of its time, as on the site.
- **Some pseudonymous links are kept in the clear:** who muted whom, whose posts ring whose bell
  (`post_alerts`), the visitor ↔ email-login link (`login_id`), and Send IDs on game rows.
- **Pictures are not rewritten by a rotation.** Each picture is encrypted under a key of its own, and only
  that 32-byte key is wrapped by the keyring, so a data-key rotation rewraps one small field per picture
  (the review's #3: re-sealing whole pictures froze the server about a minute a pass at the store's cap). A
  picture that was approved and shown can have been saved by anyone who saw it: deleting it here deletes this
  server's copy and its key, not theirs.

## 7. Go-live

Stop each server before migrating its save, or let the new server migrate the save itself at start.

1. Stop 4747 and 4800 by their PIDs (`lsof -nP -iTCP:4747 -sTCP:LISTEN`; never `pkill`).
2. Optional: copy each save to an offline place first, and delete that plaintext copy once the
   migrated save is checked.
3. `node game/tools/privacy-migrate.mjs game/.save`, then `game/.public-save`, then each
   `game/.save-backup-*` you keep. Each must print "plaintext digest unchanged" and exit 0. Or just
   start the new servers: they do the same at start.
4. Start 4747 as usual, and the public instance with `game/ops/public-run.sh`. Its testnet state is
   `game/.public-testnet`, so it no longer shares `game/.testnet` with 4747.
5. Check each save with `node game/tools/privacy-migrate.mjs <save> --check`. It should show nothing
   in the clear and nothing under the old store keys.
