# The clips behind the loading screen

The loading screen (`public/js/meta/loading.js`) plays one short clip of the game, round and round: `public/media/loading/wide-0.mp4` …
(1280 × 720) and `tall-0.mp4` … (720 × 1280), 3.2 s each, 30 pictures a second, no sound, with a still for each (`wide-0.webp` …). One
clip a loading screen, not one long film: a browser asks for several MB of a film ahead, and that cost the world 0.3 s. It's real play, filmed here:

- `slow.mjs`: preload for a **local test server** (`node --import …/slow.mjs <server>`, shots go to `$FILM_OUT`): its clock can be slowed, so
  a slow computer still gets every picture of a match the server runs.
- `page.js`: goes into the page before its own scripts (`tools/playtest.mjs --init`). The page's clock is ours (each picture exactly 1/30 s
  after the last), `FILM.shot(name, { cam, each, k })` films 3.2 s from a camera of ours with the browser's H.264 encoder, and
  `FILM.scout(name, views)` puts many angles on one sheet. A shot is wide or tall as the page is.
- `cuts.mjs`: the clips, in order. `join.mjs <folder>`: makes them and copies the stills. `CUTS` in `loading.js` says how many.

To change a clip: film it again under the same name in both shapes, then `node tools/loading-clips/join.mjs <folder>` in `game/`.
