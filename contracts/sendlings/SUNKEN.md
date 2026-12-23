# Sunken Treasure

Treasure chests on the floor of the deep sea (game/UNIVERSE.md §4 "The sea"), each holding a water, ocean, pirate or
gold wardrobe piece. Module `sunken` (group Sendlings, optional, additive).

- **Opening:** the game server (game/meta/sunken.mjs) sees a player swim down to a chest (its spots are the server's
  own, game/meta/sunken.json, never served whole) and, as the operator, calls `sunkenOpen(account, chest, typeId)`:
  one copy of `typeId` (in the pool, the server's pick within each piece's supply) is minted with `LibWardrobe.mint`
  to the Send ID's first linked wallet, else its vault. Each Send ID opens each chest once; every chest stays for
  everyone else.
- **Send Power:** `game.sunken.find`, base 20, five a day (a vault earns nothing).
- **The owner** calls `sunkenAdminSet(chests, pool)`: 1 to 64 chests (never fewer than before) and 1 to 32 types.
- **Views:** `sunkenInfo()` (chests, pool, opened, finders), `sunkenOf(account)` (a bit per chest, the type each held).
- **Pause:** key `sendlings.sunken`; a paused wardrobe stops opening too. Never relayable; it moves no SEND.
- **Seed:** lib/seeds/sunken.ts adds the catalogue's treasure pieces (`event: "sunken"`) and sets the chests and pool
  (22: 12 on the sand, two at each of five shipwrecks; the pool's 27 pieces, a wreck's three its own, catalogue `wreck`).
  A live world gets new chests and pieces from `sunkenCalls` in game/upgrade.mjs's Present Hunt step.
