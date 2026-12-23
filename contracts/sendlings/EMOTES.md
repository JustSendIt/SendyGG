# Emotes (module `emotes`)

Emotes are items (the owner, 2026-12-05: "making the emotes a 1155 that gets 6 slots on the sendling for users to put
on emotes like they put on wearables to sendlings"). Group **Sendlings**, optional in `lib/world.json`.

| | |
|---|---|
| Facets | `EmotesFacet` (the starter set, a Sendling's slots, the operator's gifts), `EmotesViewFacet`, `EmotesAdminFacet` |
| Init | `EmotesInit.initEmotes()`: today's sixteen emotes as types 1–16 in the game's order (`game/public/js/meta/social/emote-list.js` ALL_EMOTES), the six world emotes and Grin in the starter set; `emotesClaimStarter` and `emotesSet` relayable |
| Library | `libraries/LibEmotes.sol`, ERC-7201 `send.sendlings.emotes` |
| Pause key | `sendlings.emotes` |
| Ledger ids | emote type `t` is `makeId(KIND_ITEM, EMOTE_BASE \| t)`, `EMOTE_BASE = 5 << 200` (beside the wardrobe's 1, the workshop's 2, the realm's 3 and the Citadel's 4), fungible, named at its first mint (`"EMOTE"`) |
| Server | `game/meta/emotes.mjs`: `POST /api/rh/meta/emotes/give` |
| Play layer | `game/public/js/meta/social/emote-chain.js`, `emote-picks.js`; the launch pad's Dress fold |
| Tests | `test/sendlings/Emotes.t.sol`, `game/meta/test/emotes.test.mjs` |

## The six slots

Every Sendling has six emote slots, apart from its sixteen wardrobe slots (the wardrobe is untouched).
`emotesSet(sendlingId, uint16[6] types)` (relayable): only the Sendling's holder's Send ID (the wardrobe's
`requireHolder`: a linked wallet or its vault holds it) sets all six at once, each an emote type it holds a copy of
(0: empty), none twice. **Nothing moves**: an emote is something the player has, so one copy plays on every Sendling
its Send ID holds, nothing waits in an escrow, and a Sendling sold or sent off takes no emote with it (the sendling
module's Send-off needs no hook). `emotesOf(sendlingId)` reads the six as they count now: a slot whose emote the
Sendling's holder no longer holds reads 0 (as a borrowed wardrobe copy past its loan reads 0).

The game plays the six on the Sendling a Send ID plays as on keys 1–6 and the 😀 wheel; one with none on yet plays the
first six emotes it holds, so the wheel is never empty. A guest (no Send ID, no Sendling) keeps today's six with the
game.

## Nobody pays for today's emotes

- `emotesClaimStarter()` (relayable, once per Send ID, free): a copy of each starter type (the six world emotes and
  Grin, as everyone has them today) to its first linked wallet, else its vault.
- `emotesGive(account, typeIds)` (the operator's own wallet only, never relayable): the game server gives a Send ID the
  Sendy emotes it earned in the game (the Forge Pass, its day-7 chest, the shard shop: kept in its progress), a copy of
  each type it was never given (one given before is skipped, so asking again is safe). The page hands them to
  `POST /api/rh/meta/emotes/give`, rate-limited.
- Nothing here earns Send Power (`test/send-power.ts`): the emotes were earned where they were unlocked.

## The owner's levers (`onlyOwner`)

| | |
|---|---|
| `emotesAdminAddType(name, starter)` | a new type (1 to 32 bytes; 255 at most) |
| `emotesAdminSetStarter(typeId, starter)` | in the starter set or out (a set already claimed stays) |

## Views

`emotesInfo()` (types, starter sets claimed), `emoteTypeOf(t)` (name, starter, ledger id, supply), `emotesOf(id)`,
`emotesHeldBy(account)` (copies of each type, t at t − 1), `emotesAccountOf(account)` (starter claimed, the types given
as a bit each).
