# Sendy's Present Hunt (module `presents`)

A present a day hidden somewhere in the 3D world for a set run of days. The first hunt runs from 1 December 2026
(00:00 UTC) to 25 December: day n's present appears at the start plus n − 1 days and stays to be found until the hunt
ends. A hunt ends with its last day, but this one stays open until the end of 31 December in New York
(2027-01-01T05:00:00Z; the owner, 2026-12-25). Walk up to one and E opens it for your Send ID: one Christmas wardrobe piece for your Sendling. Group
**Sendlings**, optional in `lib/world.json`.

| | |
|---|---|
| Facets | `PresentsFacet` (the operator opens a present), `PresentsViewFacet`, `PresentsAdminFacet` |
| Init | `PresentsInit.initPresents()`: marks the module set up; runs once |
| Library | `libraries/LibPresents.sol`, ERC-7201 `send.sendlings.presents` |
| Pause and lock key | `sendlings.presents` (a paused wardrobe stops opening too) |
| Seed | `lib/seeds/presents.ts`: the Christmas pieces of the wardrobe catalogue (`event: "christmas"`, ids 303–327, in day order) on a world seeded before them, and the first hunt (`PRESENTS_START` moves its start for a rehearsal) |
| Server | `game/meta/presents.mjs` (`GET /api/rh/meta/presents`, `POST /api/rh/meta/presents/open`); the spots are `game/meta/presents.json`, never served whole, with the 2026 hunt's end (`open`) |
| Client | `game/public/js/meta/xmas.js` (the presents, the decorations, the Menu's sheet) |
| Tests | `test/sendlings/Presents.t.sol`, `game/meta/test/presents.test.mjs` |

## What is whose

- **The chain**: when each day opens and when the hunt ends, which wardrobe types a present may hold (the pool),
  and which day each Send ID opened and what it held. Each Send ID opens each day's present once.
- **The game server** (the operator): where each present stands, and whether the player is standing by it (the world
  socket's own position, within `reach` metres). A page can't learn a day's spot before that day, and can't open a
  present it isn't standing by. It picks the piece: one of the pool the Send ID doesn't have yet while one is left,
  the rarer tiers less often (`PRESENT_WEIGHT`), another when one has sold out.
- **The piece** is an ordinary wardrobe copy (`LibWardrobe.mint`, within its type's supply cap), minted to the Send ID's
  first linked wallet, else its vault (Season Hall's, where a walletless Send ID dresses from). It is never for sale
  in the shop, never a Season Hall piece and never made at the Workshop (`lib/seeds/season-pieces.ts`,
  `lib/seeds/workshop.ts` leave `event` pieces out): presents are the only way in.

## Moves

- `presentsOpen(account, day, typeId)`: the operator only (never relayed: the diamond calling itself is no operator).
  Refused before the day has come (`PresentsNotYet`), once the hunt has ended (`PresentsOver`; `LibPresents.endsAt`: its
  last day's end, or for the hunt that starts on 1 December 2026 the end of that year), for a day outside it
  (`PresentsBadDay`), a Send ID that doesn't exist (`PresentsNoAccount`), a day it already opened
  (`PresentsAlreadyOpened`), or a type outside the pool (`PresentsNotInPool`). Earns Send Power
  (`game.presents.open`, base 15, five a day; a vault earns nothing).
- `presentsAdminNewHunt(start, dayCount, pool)` (owner): a new hunt (1 to 31 days, 1 to 32 pool types, none twice).
  What was opened in an earlier hunt stays its owners'. `presentsAdminSetPool(pool)` (owner): the running hunt's pool.
- Views: `presentsHunt()` (its number, start, length, the day it is (one past the length once the last day is over, also while
  its presents are still there), the pool, how many opened by how many Send IDs) and
  `presentsOf(account)` (a bit per day opened, and each day's type).

## The Christmas pieces (wardrobe catalogue 303–327): a new one each day

The pool is in day order and day n's present holds the n-th piece (`game/meta/presents.mjs` `dayPiece`); one you already
have, or that has sold out, falls back to another you don't have. Days 1–13: Santa Hat, Elf Hat, Reindeer Antlers,
Christmas Jumper, Santa Suit, Candy Cane, Wrapped Gift, Snow Globe, Gingerbread Pal, Snowman Pal, Jingle Nose, Tinsel
Shades, Snowy Night Wrap. Days 14–25: Tree Topper Hat, Snowflake Shades, Fluffy Earmuffs, Ugly Sweater, Elf Tunic,
Jingle Bell, Hot Cocoa, Peppermint Pop, Bauble Pal, Holly Crown, Penguin Pal, Northern Lights Wrap. The seed gives a
hunt made with the first 13 the whole pool (`presentsAdminSetPool`).
Commons 10,000 copies each, uncommons 5,000, rares 1,000, the two epic wraps (backdrops until 2026-12-02: WARDROBE.md) 500. Their art is the wardrobe factory's
(`game/assets-src/blender/wardrobe/recipes.py`); a wrap's is its skin (`game/public/js/meta/wrapskin.js`).
