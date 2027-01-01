# The clips behind the loading screen

The loading screen (`public/js/meta/loading.js`) plays a preview of the place you're about to enter: golf before golf, a wave before
surfing, the Universe before the Universe. `CLIPS` there says which pages show which clips; where there's more than one, they take turns,
visit by visit. It's real play, filmed here.

Each clip is 3.2 s, round and round, no sound, in two shapes and two sizes (`SIZES` in `cuts.mjs` has the most each may weigh):

| | whole | small (`-s`) | stills |
|---|---|---|---|
| `wide-golf` (a screen) | 1920 × 1080, up to 2 MB | 1280 × 720, up to 0.7 MB | `wide-golf.webp`, `wide-golf-2.webp` |
| `tall-golf` (a phone held upright) | 810 × 1440, up to 1.3 MB | 540 × 960, up to 0.45 MB | `tall-golf.webp`, `tall-golf-2.webp` |

A quick line gets the whole clip, a middling one the small one, a slow one or somebody who has asked for less motion the two stills. A
file's name never gets another picture: browsers and Cloudflare keep it for a day, so a clip filmed again gets a new name.

**In a headset** the place stands all round you while it loads (`public/js/vr/surround.js`): one film of its own for each place,
`round-golf` (`ROUNDS` in `cuts.mjs`), 6.6 s, its end faded into its start. Whole 3840 × 2160, up to 5 MB; small (`-s`) 1920 × 1080, up to
1.5 MB; one still, 2880 × 1620. A picture of it holds all six sides and, bottom right, how far each thing in them is, so each eye sees it
from its own place and near things stand before far ones:

| front | right | back |
|---|---|---|
| **left** | **up** · **down** | **the distances** (six small ones: front right / back left / up down) |

- `slow.mjs`: preload for a **local test server** (`NODE_OPTIONS="--import …/slow.mjs"`, so a match's own thread has it too; everything
  goes to `$FILM_OUT`): its clock is the film's. It stands still between two pictures and goes on by exactly 1/30 s for the next, the
  matches in threads of their own (Send Royale, the Arenas) along with it, so nobody runs too fast or in jerks, however slow the
  computer is. An NPC plays your seat in a sport too. One page at a time on one server.
- `page.js`: goes into the page before its own scripts (`tools/playtest.mjs --init`). The page's pictures and timers are on that clock.
  - `FILM.rate(k)` runs page and server k times as fast (to get to a good moment); `FILM.lock(true)` stands both still and
    `FILM.tick(ms)` moves them on together, a few ms at a time. `take` and `round` do that by themselves.
  - `FILM.sockets` are the page's sockets. A match is best filmed **from its tape**: keep a minute of what the server says (`ws.onmessage`),
    look through it for the best seconds and the best clear spot (who's near, how fast, no post in your face), then set `FILM.alone`
    (the server stands still) and say just that to the page again, picture by picture, while it's filmed.
  - `FILM.take(name, { cam, at, seconds })` films a stretch of play from a camera of ours (or the game's own), nearly as it is, on a
    **square page** (1440 × 1440 at `--dpr 2`): both shapes are cut from the same picture, the phone's strip following `at`. It leaves a
    sheet of it (`name.jpg`), the time in every picture.
  - `FILM.peek(take, from)` puts twelve bigger pictures of a stretch of it on a sheet: is it the one?
  - `FILM.cut(take, from, { as })` cuts 3.2 s of it from that second on, whole and sharp, for `encode.swift`, with its stills (the
    first picture, and the one `second` of the way in, 0.55).
  - `FILM.scout(name, views)` puts many angles on one sheet.
- `round.js` goes in after `page.js`: `FILM.round(name, { at, yaw, seconds, each, keep })` films all the way round one spot, drawn as a
  headset draws the place. Stand **still**, eyes 1.6 m over the ground, in the middle of what goes on, nothing nearer than a good meter:
  a film that moves you makes people sick. (Surfing goes along with the wave, straight and at one speed.) `keep` saves whole pictures as
  JPEGs to look at; `FILM.roundCut(take, from, { as })` makes the still. A game draws what's far from its own camera simpler, or not at
  all: while this films, that camera stands where you do. `shade` (m) keeps the sun's shadows round you too, where they'd follow a car or
  a ball away. Far fighters are simple stand-ins: raise `LOD.far` (`js/meta/lod.js`) while you film.
- `cuts.mjs`: every clip, the take it's from and the second it starts at. `join.mjs <folder>`: makes the files.
- `encode.swift` (`join.mjs` builds and runs it): writes the MP4s with the Mac's own encoder; it looks for the best even quality that
  still fits the size. (A browser's encoder, at a rate, runs out on moving water and grass and leaves them in blocks.) Look at the
  finished file, not at the take. **The colors:** the pictures say sRGB themselves and the writer is told nothing. Told "BT.709", it
  darkens them by a few steps for Chrome, or Safari shows them too light.

A new game or world: film it, flat and all the way round, add it to `cuts.mjs` and to `CLIPS`. `meta/test/loading-film.test.mjs` says when
a game has none.
