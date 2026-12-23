# Play layers

Every building on the world map opens as a location scene with three tabs:

- **Play**: the game. This is the file in this folder, `<id>.js`.
- **Workbench**: the full control panel from `js/screens/` (`kingdom/*`, `farms/*`, `forge.js`, `chainlog.js`). It stays as it is.
- **Codex**: a form for every function, generated from the ABI.

A play layer turns the contract functions of its building into **game verbs**. A player should be able to play every feature without reading Solidity. Each verb is one real call on the private chain, and the scene around it shows the result as a game: coins fly into the purse, a hero's HP bar drains, a quest timer counts down, and a chest flips open.

`ledger.js` is the reference. Read it first and follow its shape.

## The contract

```js
export default {
  hostWho: 4,                       // who greets you: a cast index (0..7) or "sendy"
  host: (ctx) => "line",            // their greeting (string or function; may be async)
  intro: [ { who, text, act } ],    // optional: said once, the first time the player comes in (Story.say lines)
  async ready(ctx) { return { count: 1, text: "Your quest is done: collect it" } }, // or null
  play(root, ctx) { root.append(grid(stationA(), stationB())); return cleanupFn },  // draw the Play tab
};
```

- `ready(ctx)` drives the gold badge over the building on the map and the 🔔 list. It runs every 30 s and after actions. Keep it cheap (a few views), never send a transaction, and return `null` when nothing is waiting.
- `play(root, ctx)` draws once. Stations redraw themselves through `live()`. The scene clears `G.refreshers` when the tab changes. Return a cleanup function if you start timers or listeners.
- `ctx` holds:
  - `{ id, loc, mod, me, isOwner, sendAs, view, act, kit, ui, juice, story, sfx, music, go(locId, tab?), C, P, G, TOKEN, CAST, root, host(who, text), tab(name), refresh(), onCleanup(fn), art(state) }`.
  - Prefer plain imports, as `ledger.js` does. `ctx` is there for convenience.

## Building blocks

- **`engine/ui-game.js`**:
  - `station({ icon, title, desc, tags, timer, locked, children, actions, wide, glow })`: a card for one activity.
  - `verb(label, tip, run, opts)`: the action button. It wraps `act()`, which gives toasts, XP, quests, Codex mastery and the activity feed.
    - `opts.fn: "Facet.fn"` (or an array of them) tags the button. This is how the story's "Go ▶" finds and spotlights it, and how the coverage check counts it.
    - `opts.step: "k-quest"` (or an array) tags it for a campaign step that has no function pair, or moves a step onto the action that can succeed right now.
    - Other opts: `icon`, `kind` (primary | ghost | gold | danger), `big`, `sub`, `xp`, `quest`, `win` (confetti and the victory sting; `true`, or `(result) => boolean` for a win that depends on what happened), `sound`, `fx` (coins | gems | sparks | confetti | smoke | hearts | stars | magic | blood), `fly: { icon, to: "#hud-send" }`, `float` / `floatKind`, `after(result, button)`, `done` (the toast text), `expectRevert`.
  - The rest:
    - `meter({ label, value, max, kind: hp|mp|xp|gold|green|ice|red, text, icon, tip })`;
    - `countdown(unixTs, { prefix, ready, onReady, tip })` runs on the chain's clock, so the time machine moves it;
    - `stage({ height })` is an animation box, with `.fx.burst(px, py, opts)` and `.fx.text(px, py, "−12", { kind: "loss" })`;
    - `say(castIndex, text)`, `rewards([{ icon, text, kind }])`, `stat({ label, value, unit, icon, kind })`, `presets(input, [[label, value|fn]])`, `tile({ icon, title, sub, rarity, onclick, selected, badge })` (loot / hero / item tiles; put them in `h("div.loot-grid", …)`), `castPicker({ value, skip, onPick })`, `grid(...stations)` and `useCss(href)`.
- **`engine/juice.js`**:
  - `burst(at, { kind, count })`, `floatText(at, text, { kind: gain|loss|crit|xp|info|heal, big })`, `shake(el, px, ms)`, `flash(color, ms)`, `pulse(el)`, `countUp(el, from, to)`;
  - `flyTo(from, to, { icon, count })`;
  - `reveal({ title, subtitle, icon, rarity, note })` is a loot card flip (await it);
  - `spotlight(el, text)`.
  - `at` is an element or `{ x, y }`.
- **`engine/story.js`**: `Story.say(lines)` opens a dialogue with Sendy or the cast. Use it for short in-world beats ("You won! Merlina bows.").
- **Reads at one block** (`chain.js`): `view(contract, fn, args, from, { block })` and `tryView(…, fallback, { block })` read at a block number, and `headBlock()` is the newest one. A screen that pins what it shows (a Sendling loan offer's travel hash, a bid's outfit and pocket) makes every read of one look at one block (`travelsWith(id, { block })` too), then reads the pinned hashes again at the newest block and asks for another look when they differ: shown and pinned are then one state of the chain, whatever lands meanwhile and whatever a cache holds.
- **`screens/kit.js`**:
  - `live(draw)` returns an element that redraws after every action and on the 15 s tick (`el.redraw()` forces it);
  - `refuse(msg)` throws a friendly error;
  - plus field helpers, `bal`, `isOwner`, `fmtSend` and `fmtEth`.
- **Workbench helpers you may import**:
  - `screens/kingdom/common.js`: `heroesOf`, `active`, `setActive`, `heroById`, `classOf`, `castTx`, `castMint`, `castFund`, `capInfo`, `merkle`, `allowlistOf`, …;
  - `screens/farms/common.js`: `ensureSend`, `ensureEth`, `nftsOf`, `collections`, `tokenImg`, `tryView`, `merkle`, …;
  - `screens/farms/dex.js`: `poolInfo`, `castSwap`, …;
  - `screens/farms/stake.js`: `positionsOf`, ….
  - The Workbench panels are the best documentation of **how** to call each function correctly (argument order, units, preconditions, which cast member can do what). Read your module's panel before writing its verbs.

## Rules

1. **Every function is a game verb.** Every function of every facet of your module must appear in your file:
   - as a verb tag `fn: "Facet.fn"`,
   - or a call `sendAs("Facet", "fn", …)`, `view("Facet", "fn", …)` or `tryView("Facet", "fn", …)`.

   Views become live readouts (stats, meters, tiles). Check with `node game/tools/play-coverage.mjs <id>` from the project root; it must pass.
2. **Owner functions are part of the game.** Admin and owner-only setters go in an in-world station, such as "The Royal Decree", "The Mill's levers" or "Owner's desk", shown to everyone. When the player is not the owner, keep the verb enabled and say in its tip that only the owner may, so the contract's refusal becomes the payoff (`expectRevert` is for verbs whose point is the refusal: the contract's own, never the game server's, which `act()` shows and scores as what it is).
3. **Real calls only, honest words.**
   - Never fake state.
   - Never show a number the chain didn't give you.
   - Never promise what the contract doesn't do.
   - Name the function in every verb's tip ("questStartGold: sends the hero off for gold…").
4. **The cast plays too.** Use `sendAs(contract, fn, args, { from: C.accounts[i], label })` so characters act: rivals enter the arena, a buyer takes your listing, a borrower takes your loan offer. The player then sees both sides of every market. Rugger (cast index 2) is the villain.
5. **The big button can succeed.** The one glowing station and its `big` verb must work in the current state. When it can't yet, swap in the next useful action (or a "… →" verb that walks there) and move the step tag onto it. Owner-only stations go in one collapsed `<details>` "👑 Owner's desk" at the bottom.
   **The simple card** (`js/engine/front.js`) is what the page opens on: only the section holding that big button, without its title, notes, tags and folds, and the rest behind "More". So the section must read on its own: the inputs first (with sensible amounts filled in), then the one button, its label the plain thing it does ("Lock SEND", never "Climb the rung"). `place-purpose.js` holds the building's line, cost and warning, and `more` (CSS selectors) for what in that section can wait. `data-front` keeps something on the card, `data-more` sends something behind "More", `data-first="<place>"` marks a button that goes somewhere you must go first, `data-front-lead` is the section to show when there is nothing to press.
6. **Earned progress.** Only the player's own sends and the reads inside the player's own action count in the Codex. Never send transactions just because a scene opened. `ready()` badges report only things the player can do or collect now, never story reminders.
7. **Feel.**
   - Every success gets feedback that fits it: coins fly to `#hud-send`, damage numbers float, the stage shakes on a hit, a `reveal()` for loot.
   - Timers are `countdown()` chips whose `onReady` celebrates.
   - Group the verbs into stations that read like places in the building.
   - Make the next thing to do obvious: one glowing station (`glow: true`) and one `big` verb for the main action.
8. **House rules.**
   - Every control has a `data-tip`. `verb`, `tile` and `castPicker` set it; set it yourself on any raw `<button>`, `<select>` or `<input>`.
   - Every CSS `font-size` is `max(var(--text-floor), …)`.
   - Control labels are near-black on a light fill: use `.btn`, `.chip.btnlike`, `.cast-chip` and `.loot`.
   - Confetti (`win: true`) is for real wins only.
   - Motion respects `reducedMotion()`; juice does this already.
9. **Your files only.**
   - Write `js/game/play/<id>.js` and, if needed, `css/play/<id>.css`, with every class prefixed `.pl-<id>-` and loaded by `useCss("css/play/<id>.css")`.
   - Do not edit the engine (`js/engine/*`), other locations' files, `index.html`, `main.js` or the contracts.
   - You may add the `export` keyword to an existing helper in your own module's Workbench file, with no other change to it.
   - Need something from the engine? Write it locally and mention it in your report.

## Story steps

The story's "Go ▶" walks to a building and spotlights the first visible element with `[data-step~="<step>"]` or `[data-fn~="Facet.fn"]` for the step's functions (see `campaign.js` `KINGDOM`/`FARMS`, and `story.js` `LOC`). Give the main verb of each step a `fn` tag that matches one of the step's pairs.

## Testing

See your task brief for your port and save folder. The base world has:

- every module built;
- you playing as account 0, the owner, named Captain, with SEND in the ledger;
- every cast member holding 100,000,000 $SEND in their wallet.

Use the time machine for timers. In a play layer, `timeTravel(seconds)` from `chain.js` charges the player a few 💎 shards (1 per 6 hours, 1 to 20). The Chronicle's and the Workbench's tester time machines pass `{ free: true }`. In a test script, `await fetch("/api/time", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seconds: 3600 }) })` moves the clock without the toll.

Coverage: `node game/tools/play-coverage.mjs [id…]` from the project root. Comments don't count.
