# The clips behind the loading screen

The loading screen (`public/js/meta/loading.js`) plays a preview of the place you're about to enter: golf before golf, a wave before
surfing, the Universe before the Universe. `CLIPS` there says which pages show which clips; where there's more than one, they take turns,
visit by visit. It's real play, filmed here.

Each clip is 3.2 s, round and round, no sound, in two shapes and two sizes (`SIZES` in `cuts.mjs` has the most each may weigh):

| | whole | small (`-s`) | stills |
|---|---|---|---|
| `wide-golf` (a screen) | 1920 × 1080, up to 2 MB | 1280 × 720, up to 0.7 MB | `wide-golf.webp`, `wide-golf-2.webp` |
| `tall-golf` (a phone held upright) | 810 × 1440, up to 1.3 MB | 540 × 960, up to 0.45 MB | `tall-golf.webp`, `tall-golf-2.webp` |

A quick line gets the whole clip, a middling one the small one, a slow one, a headset or somebody who has asked for less motion the two
stills. A file's name never gets another picture: browsers and Cloudflare keep it for a day, so a clip filmed again gets a new name.

- `slow.mjs`: preload for a **local test server** (`node --import …/slow.mjs <server>`, everything goes to `$FILM_OUT`): its clock can be
  slowed, so a slow computer still gets every picture of a match the server runs, and an NPC plays your seat in a sport too.
- `page.js`: goes into the page before its own scripts (`tools/playtest.mjs --init`). The page's clock is ours (each picture exactly
  1/30 s after the last).
  - `FILM.take(name, { cam, at, seconds, k })` films a stretch of play from a camera of ours (or the game's own), nearly as it is, on a
    **square page** (1440 × 1440 at `--dpr 2`): both shapes are cut from the same picture, the phone's strip following `at`. It leaves a
    sheet of it (`name.jpg`), the time in every picture.
  - `FILM.peek(take, from)` puts twelve bigger pictures of a stretch of it on a sheet: is it the one?
  - `FILM.cut(take, from, { as })` cuts 3.2 s of it from that second on, whole and sharp, for `encode.swift`, with its stills.
  - `FILM.scout(name, views)` puts many angles on one sheet.
- `cuts.mjs`: every clip, the take it's from and the second it starts at. `join.mjs <folder>`: makes the files.
- `encode.swift` (`join.mjs` builds and runs it): writes the MP4s with the Mac's own encoder; it looks for the best even quality that
  still fits the size. (A browser's encoder, at a rate, runs out on moving water and grass and leaves them in blocks.) Look at the
  finished file, not at the take.

A new game or world: film it, add it to `cuts.mjs` and to `CLIPS`. `meta/test/loading-film.test.mjs` says when a game has none.
