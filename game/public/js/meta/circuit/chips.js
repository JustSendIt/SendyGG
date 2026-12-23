// The Send Sky Circuit's own sounds (Chip.define, meta/sounds.js): a gantry light and a boost pad's blip, GO, a
// personal best, an item's hit, a crate's item. hud.js (the Sky Circuit) and Send Racing's page (racing/main.js) both
// play them.
import { Chip } from "../sounds.js";
import { hzOf as N } from "../../helpers.js";

const { voice } = Chip;
Chip.define("cirLight", (c, o) => voice(c, o, { type: "square", f0: N(69), d: 0.18, g: 0.05 }));
Chip.define("cirGo", (c, o) => {
  voice(c, o, { type: "square", f0: N(81), d: 0.45, g: 0.06 });
  voice(c, o, { type: "triangle", f0: N(93), at: 0.02, d: 0.4, g: 0.04 });
});
Chip.define("cirBest", (c, o) => [76, 79, 84, 88, 91].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.07, d: 0.14, g: 0.045 })));
Chip.define("cirHit", (c, o) => [52, 47, 40].forEach((n, i) => voice(c, o, { type: "sawtooth", f0: N(n), at: i * 0.05, d: 0.16, g: 0.05 })));
Chip.define("cirItem", (c, o) => [79, 83, 86, 91].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.045, d: 0.1, g: 0.045 })));
