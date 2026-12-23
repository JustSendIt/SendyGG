# rhAccounts: SendRH accounts on the diamond

SendRH.com's accounts, rebuilt as the `rhAccounts` module (group "SendRH"). The spec is the identity inventory (sections A1, A4–A6, A10, B1–B5, B9–B10, D1, D6 and G2), with each rule's line in `~/Desktop/JustSendIt/server.js` (`S:<line>` below). Where the chain can hold a rule, it works as it does on the site. This file lists what is on-chain, what the game server does, and every difference from the site with the reason for it.

## Facets

| Facet | Functions | Relayable |
|---|---|---|
| RhAccountsFacet | `rhJoin`, `rhVouch`, `rhSetHandle`, `rhAcceptTerms`, `rhShareTicket`, `rhInviteAdd`, `rhSetRelayOptIn`, `rhRelay` | `rhSetHandle`, `rhAcceptTerms`, `rhShareTicket`, `rhInviteAdd` |
| RhAccountsProfileFacet | `rhSetProfile`, `rhSetWallStyle`, `rhWallStyleCheck` (view) | `rhSetProfile`, `rhSetWallStyle` |
| RhAccountsLinkFacet | `rhLinkWallet`, `rhLinkOffer`, `rhLinkAccept`, `rhUnlinkWallet`, `rhSetPrimary`, `rhCancelConsents`; the operator's `rhVouchLink`, `rhVouchOffer`, `rhVouchUnlink` | none |
| RhModerationFacet | `rhStrike`, `rhRestrict`, `rhUnrestrict` (moderators; the owner lifts any sanction); `rhBuyOut`; `rhProbationCheck` (anyone); `rhFlagAccount` (the diamond only) | none |
| RhAccountsAdminFacet | `rhSetOperator`, `rhSetModerator`, `rhSetRelayable`, `rhSetInviteGate`, `rhSetTermsGate`, `rhInviteAdminBatch`, `rhSetBuyOutPrice`, `rhSetConnectToken` (owner); `rhAdminClearHandles` (moderators, the owner, the operator) | none |
| RhAccountsViewFacet | `rhAccount`, `rhAccountOf`, `rhAccountByHandle`, `rhHandleStatus`, `rhAccountWallets`, `rhAccountStanding`, `rhAccountProfile`, `rhAccountTicket`, `rhInviteCode`, `rhAdminCodes`, `rhSendHeld`, `rhCanVouch`, `rhIsActive`, roles, nonces, offers, the EIP-712 digests, `rhAccountsConfig` | — |

The init (`RhAccountsInit.initRhAccounts`) turns the invite gate on and the terms step off, at terms version 2026-10-23. It sets the buy-out prices, names the owner running the cut as the first operator and moderator, and marks the six relayable selectors. Storage is `send.sendrh.accounts`. Pause keys: `sendrh.accounts` (joins, vouches, profile, invites, links, buy-out) and `sendrh.relay` (the relay). A pause never stops unlinking, choosing the primary wallet, moderation or a probation settlement.

## On-chain

- **Accounts and Send IDs (A1, B4).** Send IDs are 1, 2, 3 … in joining order and are never reused. There are two kinds:
  - a wallet account (`rhJoin`, the sender's wallet);
  - an email account the operator vouches for (`rhVouch`), with no wallet or with one wallet that consented.
- **Handles (A1).** Every rule of the site's:
  - 3–24 characters of `a–z A–Z 0–9 _ . -`;
  - one name whatever its capitals: the key is lower case and the display keeps the capitals;
  - the site's five names are "unavailable" in any capitals, separators or lookalikes, using the site's `nameKey` folding (S:1893-1899);
  - `deleted-<id>(-hex)` is "taken" (S:1887);
  - renaming to new capitals of the name one holds is always allowed (except the site's names); a new name frees the old one;
  - renaming is refused while read-only;
  - `rhHandleStatus` is `/api/username-check`.
- **The gate (B1, B2).** The refusals come in the site's order (S:14793-14802):
  1. no invite code while the gate is on;
  2. terms not accepted while the terms step is on;
  3. the code already spent;
  4. no 18+ confirmation.

  Every account may register ten codes of its own (INVITE_GRANT). A code is single-use, records who invited whom (it pays nothing, as on the site), and sets `RH_FLAG_INVITED`. The owner's admin codes (B3) come in batches of up to 100, at most 1,000 in all, and five batches an hour. `rhAcceptTerms` stamps the current terms version.
- **Wallets (A5, A6).** An account has up to five wallets. Linking needs both sides:
  - the new wallet's EIP-712 consent, or the wallet sending `rhLinkAccept` within ten minutes of the account's offer;
  - and the account's side: one of its wallets that may vouch (the founding wallet, or one linked at least a day ago, S:14106-14114), or the operator for an email account.

  Unlinking has two refusals: the last wallet of a wallet account (its only way in), and the primary wallet (choose another first, from the primary). The operator may unlink any wallet of an email account.
- **Profile and Wall Style (D1, D6).** The avatar emoji, bio, X and Instagram handles, and the picture, banner and background URIs are content hashes (decision 1). The accent and wall background are plain colours, checked on-chain against the site's readability rule (S:1874-1883). The check uses fixed-point WCAG arithmetic on a 256-entry sRGB table, and a test checks it against 156 cases computed by the site's own JavaScript, including colours on each threshold. The site judges an accent only when one is sent (S:17436-17441), so here an unchanged accent is kept without being judged again: a background-only change never fails on the accent. Pictures change at most 20 times an hour.
- **Points.** These go through `LibRhPoints.award`, and only once rhPoints has configured the kind. Refs use rhPoints' `LibRhPoints.ref(tag, a, b)`:
  - `connect_wallet` 150, ref `ref("connect", wallet, 0)` (the site's `connect:<wallet>`): on every wallet sign-up, unconditionally (S:12226); on a later link only if the wallet holds $SEND, or any of the owner's second token, and the account is not read-only (S:14136-14142). The site's second token is $GWC: here it is the owner's `rhSetConnectToken(token)` ($GWC on mainnet, a test coin on the game's chains, 0 for none), read with a gas-capped `balanceOf`;
  - `customize` 30, ref `ref("customize", account, UTC day)`: on a handle, profile or Wall Style change.
- **Moderation (B9, G2).**
  - Strikes never expire: 24 h, then a week, then permanent (year 3000), and no strike lands while a sanction runs (S:14900-14916).
  - A moderator may restrict an account for 1–365 days or permanently, strike it, or lift a sanction. The protected accounts are a moderator's and the owner's (S:16671-16690): a moderator may do none of these to one.
  - The owner may lift any sanction, a protected account's included, so a sanction that predates a moderator's role (or a rogue moderator's) can always be undone.
  - **Taking a handle away** (`rhAdminClearHandles(ids, keys)`, round 5's G2 redesign): a moderator, the owner or an operator empties the handle of each Send ID `ids[i]` that still holds `keys[i]` (its lower-case key, as `RhHandleSet` named it), and frees the name for anyone. One call takes 1 to 32 (`RH_CLEAR_BATCH_MAX`, else `RhBadClearBatch`); an unknown Send ID reverts (`RhUnknownAccount`). An entry whose handle is no longer that key (renamed since the caller read it, already cleared, or key 0) is skipped, so a clear never hits a name chosen after it was judged; so is a protected account's (a moderator's or the owner's) unless the owner sends it. It returns how many it cleared and emits `RhHandleSet(id, 0, 0)` for each. The Send ID keeps everything else and goes by "Send ID #n" until it picks another handle, like one that joined without one (`rhJoin("", …)`); an empty handle is a normal state, and nothing a visitor can take first. It writes the existing mappings only (`accounts[id].handle`, `displayHandle`, `accountOfHandle`). Who may: the owner and moderators by role; the operator too (the game server, `game/gate/handle-watch.mjs`, takes back a SendRH.com member's name from a Send ID that isn't the member's). The operator gains only this door, a smaller step than its relay of `rhSetHandle` for any opted-in account; naming it a moderator instead would hand it strikes, restrictions, hides, a curator's powers and the protected status. Never relayable: the role is read from the caller's own address (the diamond's inside a relay), and `LibRhAccounts.diamondOnly` lists it so `rhSetRelayable` refuses the mark. The Lodge's moderators' bench has it ("Take the @handle away").
  - A module's automatic flag (`rhFlagAccount`, rhCalls' spam trap) strikes on the same ladder, with two limits. Inside a relay (`LibRhAccounts.relayed() != 0`) it never strikes: the operator relayed the action, so it only emits `RhFlagForReview(account, reason, 1)` for a moderator, and the operator gains no strike power. On a protected account it only emits `RhFlagForReview(account, reason, 2)`. It never reverts, so the action that tripped it stands.
- **Decay around every change of standing.** rhPoints charges read-only accounts an extra 1% a day, lazily. So every change to `readOnlyUntil` self-calls rhPoints' `rhSettleDecay(account)` just before and just after it, while rhPoints is cut in. The changes are a strike, a restriction, a lift, a buy-out and a broken probation. A refusal there refuses the change.
- **Buy-out and probation (B10).**
  - The price is $25 a day of the sanction, or $1,000 for a permanent one, ×2 for a sybil ring, restated in SEND.
  - Payment lifts the sanction at once. The account must then keep its SEND for the sanction's length, or 40 days for a permanent one.
  - Falling below 98% of that floor brings the sanction back: doubled (at least a day) for a timed one, permanent for a permanent one (S:14918-14938).
  - The site's sweep re-reads every probation every 5 minutes, so a sale is caught at once. On-chain nothing watches between checks, so the holding is read at term too: a probation clears only if the account still holds 98% of the floor when it is settled, at term or later; otherwise the sanction comes back as for a sale before term. A sale nobody checked in time is never forgiven.
  - A wallet linked during probation adds its SEND to the floor. Unlinking during probation settles it at once.
- **Roles and the relay.** The owner names operators and moderators. `rhRelay(account, call)` is for an operator only and calls only relayable selectors. It sends no value and cannot nest: it takes its own lock. It sets the relayed account for the one self-call and clears it after. A revert in the call is passed on unchanged.
  - **Opt-in.** A wallet account is opted in to the relay from `rhJoin` (the game explains what a relay is when it signs you up). It may turn the relay off, or back on, with `rhSetRelayOptIn(on)` from one of its own wallets (`walletActor`, never relayed); `rhRelay` then refuses it (`RhRelayOptedOut`) and every action is the player's own wallet transaction. An email account is always opted in: the game server is its way in (`RhRelayAlwaysOn`). `rhAccount(id).relayOptIn` reads it.
  - **What may never be relayable.** `rhRelay` itself, and every diamond-only hook: the functions that trust `msg.sender == address(this)` (another module's self-call), since inside a relay `msg.sender` is the diamond. They are `rhFlagAccount`, `rhSocialModulePost`, `rhSpaceOnWall`, `rhCommunityOnCall`, `rhSpaceCredit`, `rhSquadCredit` and rhPoints' `rhAwardGame`, the door every module of the world earns Send Power through, Season Hall's `seasonCredit`, and the Sendlings group's ten (`ISendlings.sol`: `sendlingGrantXp`, `sendlingSetRenter`, `sendlingFuelCredit`, `sendlingFuelCreditEarned`, `sendlingFuelPay`, `wardrobeMintFor`, `wardrobeReleaseAll`, `rallyOutfitChanged`, `rallySentOff`, `prizeDrawEarn`; `LibRhAccounts.sendlingsHook`) (found by a grep for those checks; a test pins each to the facet serving it). `rhSetRelayable` refuses to mark any of them, and the role-gated name clear `rhAdminClearHandles` too. Each of the Sendlings hooks also refuses every call while its selector is marked, should a mark ever be forced past that check.
- **Invites while read-only.** `rhInviteAdd` is refused while the account is read-only, as every other write of a sanctioned account is.

## The game server (operator)

- Email and password (scrypt), two-factor, sessions, "confirm it's you", OAuth. Once those pass, it calls `rhVouch`, `rhVouchLink`, `rhVouchOffer` and `rhVouchUnlink`, and relays the account's settings.
- The words behind every content hash (the bio, the X and Instagram handles, the picture URIs). It checks each against its hash and applies the site's format rules when it stores them: avatar ≤ 8 UTF-16 units, bio ≤ 200, handles `/^[A-Za-z0-9_.]{1,30}$/`, pictures from the member's own uploads.
- Invite codes. A code is normalised as the site does (upper-case letters and digits, at most 24 characters). It is then turned into a key, `privateKey = keccak256("SendRH invite:" ‖ code)`. The chain stores that key's address and never sees the code. A redeemer presents the key's EIP-712 signature of `RhInvite(redeemer)`, made with the redeemer's own address (the operator's for `rhVouch`). Nobody who copies that signature can use it for another sender.
- The anti-bot scanner, the call-spam trap and sybil-ring detection (B8/B9). Their verdicts become `rhStrike` (with `sybil` for a ring) from a moderator key.
- On the public practice world, SendRH.com members' names: every `RhHandleSet` the log walker reads is judged after the fact, and a member's name held by a Send ID that isn't the member's is taken back with `rhAdminClearHandles` from the operator, only on sendrh.com's positive answer (`game/gate/handle-watch.mjs`, game/PUBLIC.md "Handles a Send ID took").
- Calling `rhProbationCheck` on a schedule, as the site's 5-minute sweep does. Anyone may call it.
- Notifications (from events), the appeal email, closing user reports after a restriction, and the `/t/<Send ID>` card. The card is shown only while `rhAccountTicket(...).shared` is true.

## Off-chain only

- Passwords, email addresses, the email-miss ration, two-factor and the sudo window (A4, A9, A10): secrets can't live on a public chain. "Confirm it's you" becomes two things. A wallet's own transaction is the proof, and the wallet must be its account's founding wallet or one linked a day ago or more. For an email account, the operator stands in.
- Sessions, OAuth sign-in, and the SIWE challenge machinery (A3, A5, A8): every transaction is already signed. EIP-712 replaces the link challenge.
- IP addresses: the per-IP account cap and sybil rings (B8), the IP rate limits, and blind indexes and encryption at rest (A11). A chain has no IPs.
- Erasure (A2) and data history and restore (A12). A public chain can't forget, so the words live off-chain, where they can truly be deleted.
- Burn verification (A7). It needs log reads, and it was not in this module's scope.
- The participation gate, the first-day sell watch, OG, Diamond Hands and holder boosts (B6, B7, C4–C6). These need USD prices, history or snapshots, so they stay on the website (decision 2).

## Differences from the site, and why

1. **The buy-out is a payment.** On the site, the buy-out means buying new $SEND worth the price above a recorded baseline, then holding it. Here it is a payment of ledger SEND from the paying wallet (`msg.sender`, never relayed) to `LibGuard.treasury()`, as the owner asked.
   - The price is in SEND and set by the owner, because USD stays on the website (decision 2). The defaults restate the site's dollars at a reference price: 13.2M SEND per ETH (the README's figure for 2026-10-24) and ETH at $2,700. So 1 SEND ≈ $0.000205, giving 122,000 SEND a day and 4,880,000 SEND permanent (40 days of it, as $1,000 is 40 × $25).
   - The permanent hold stays 40 days.
   - The payer passes `maxCost`, so a price raised in between can't overcharge them.
   - Probation keeps the site's floor rule: the account's SEND when the sanction lifts, which is its wallets' ledger SEND plus their $SEND ERC-20.
   - The 10-taps-per-10-minutes limit is gone, because a refused buy-out writes nothing.
2. **Fixed windows.** Rate limits use fixed windows (`LibRhAccounts.rateLimit`), and so do points' days (UTC days). The site's windows are rolling. At most twice a limit can land across a window's edge.
3. **No participation gate.** Here `customize` pays without it, because the $100 proof is website-only (decision 2).
4. **No automatic name.** An account without a handle has none on-chain, and the game shows an automatic name. The site's `sender_xxxxxx` names are real registry rows.
5. **Admin codes have no inviter.** The owner needn't be a member, so the site's seed code is replaced by the owner's admin codes.
6. **The invite gate is switchable.** `rhSetInviteGate` turns it off for the end of the beta. On the site it is always on. With the gate off, a code given anyway is still redeemed.
7. **The one-hour reclaim is gone.** A code is redeemed in the same transaction that opens the account. The site's redeem-then-sign-up has a one-hour reclaim (S:14642), which has nothing to do here.
8. **Brute force.** An 8-character code from the site's 29-letter alphabet is about 39 bits. Its key's address is public, so a determined search can find it offline. An invite is not a security boundary, but issuing longer codes (the site accepts up to 24 characters) raises the bar.
9. **The primary wallet stands in for the two-factor wallet.** It can't be unlinked by the account's own wallets, and only the primary can choose another primary (`rhSetPrimary`). There is no "disconnect every wallet" call: it is up to five unlinks. Account-wide side effects of unlinking are each module's own, and they follow the `RhWalletUnlinked` event. On the site these are OG, the Diamond streak, the participation pass and community qualification.
10. **Restriction days must be in range.** A moderator's restriction outside 0–365 days is refused rather than clamped.
11. **Strike reasons are hashes.** Probation's fixed sentence is the tag `probation-broken`.
12. **The ticket is public on-chain.** The share flag is the member's consent, which the game honours. The Gold OG deadline is website-only.
13. **Strikes saturate at 255**, so the counter can't overflow.
14. **The standing's level reads at least 1 while read-only.** A moderator's lift clears the level (as the site's does); a probation broken after it brings the sanction back with no level of its own. `rhAccountStanding` shows level 1 then (the price of a timed sanction).
15. **A strike is refused on a protected account**, as a restriction is (the site's automatic `flagUser` has no such exception, but on-chain the operator could reach it through a relay: see "Roles and the relay"). The owner may lift any sanction.

## For the other SendRH modules (`LibRhAccounts`)

Unchanged: `actor`, `activeActor`, `relayed`/`setRelayed`, `requireActive`, `isOperator`/`isModerator`/`requireOperator`/`requireModerator`, `create`, `linkWallet`, `walletsOf`, `RhAccount` and the constants.

`linkWallet` now also refuses address(0) and the diamond itself, and records `linkedAt`.

Added:

- `walletActor()`: the sending wallet's account, never a relay or any self-call. Use it for anything that moves SEND or ETH, or changes wallets.
- `isReadOnly`, `exists`, `accountOf`, `accountOfHandle(key)`, `canVouch`, `unlinkWallet`.
- `setRelayable(selector, allowed)`: for a module's init. It checks that the diamond serves the selector, and never marks `rhRelay` or a diamond-only hook (`diamondOnly(selector)`).
- `isProtected(account)`: one of its wallets is the owner's or a moderator's.
- `RH_FLAG_NO_RELAY`: the account flag a wallet account sets with `rhSetRelayOptIn(false)`.
- Flag 16 is the points module's house mark (`RH_FLAG_HOUSE` in `RhPointsFacet.sol`, set and cleared only by the
  owner's `rhSetHouse`: POINTS.md "House Send IDs"). Every other write of `flags` only sets or clears its own bit
  (`rhAcceptTerms`, `rhSetRelayOptIn`) or sets them all when the account opens (`rhJoin`, `rhVouch`, which accept only
  the age and terms flags), so an account holder can't clear it.
- `rateLimit` / `spendRate`: fixed-window limits, per account and key.
- `sendHeldBy(wallet)` and `sendOf(account)`: ledger SEND plus the $SEND ERC-20 across the account's wallets. `sendOf` reverts when a balance can't be read.
- `domainSeparator`, `hashTypedData`, `recover`, `isValidSignature` (EOA, EIP-7702 or ERC-1271), `linkDigest`, `inviteDigest`. The domain is {name "SendRH", version "1", chain id, the diamond}. The types are `RhLink(uint256 account,address wallet,uint256 nonce,uint256 deadline)` (account 0 is a new email account) and `RhInvite(address redeemer)`.
- Storage appended after `initialized`: `Standing`, `Member`, `Profile`, `WallStyle`, invite codes, offers, rate buckets, the gates and the prices.
