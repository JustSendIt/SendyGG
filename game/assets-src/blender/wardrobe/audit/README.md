# Wearables audit

Checks every wardrobe piece and Season Hall item worn on a Sendling (`models/meta/sendling.glb`), read-only:

- `audit.py`: how deep each piece sinks into the body, how much of it lies on the body's surface, and how far it floats, at rest and at its idle loop's extremes (`avatar.js` WIGGLE). A loop that makes a piece sink further is a bug: every loop moves pieces away from the body or turns them about their own upright axis.
- `tip.py`: head pieces whose crown covers the area round the head's tip while the tip pokes through it (open or inside-out crowns).
- `render.py`: every piece worn on a Sendling, framed by slot and labelled, into 4×4 contact sheets for a visual pass.
- `fitsearch.py`: the moves that let two crossing pieces show together (`fit.json` `fit`): `$B -b --factory-startup --python fitsearch.py -- ../../../../public/models/wardrobe/fit.json`, after `clip.py`.
- `clip.py`: the pieces in motion. Every piece against the Sendling's moving arms, hands and legs through every clip and swimming's strokes, posed as a dressed Sendling moves in the game, then every two pieces from different slots, standing and moving. `FIT_OUT=public/models/wardrobe/fit.json` writes the game's fit table; `HOLD_SEARCH=1` also finds how far out a held piece that touches must be built (`recipes.py` `out=`).

How a dressed Sendling moves (`public/js/meta/avatar.js`), and what the pieces are made to (`t_body.py`, `t_face.py`, `t_head.py`, `recipes.py`):
- Its arms stay between 30° below level and 5° above, lower the further forward they reach, and within 20° of straight out (`keepArms`); its run's stride is 30° with a 0.1 knee lift (`chars/toykit.py`).
- A held piece stays as upright as it is with the arm at rest (`holdSteady`), its bulk away from the body (an either-hand piece turns half round in the left hand), wide flat ones side-on.
- A top has sleeves and a pair of trousers has legs that ride the limbs (`onLimbs`); a garment hugs the hull where the arms swing and keeps its decorations out of their sweep (`ARM_ZONE`); it runs from 0.52 (the legs) to 0.92 (the shoulders), its front open round the face (`NECK`).
- What hangs at the head's sides hangs from the ear point (`EAR`, above a raised arm); a beard narrows to the room between the legs.
- Two pieces that would cross both show, fitted (the owner, 2026-12-02: putting a piece on never takes another off): `fitsearch.py` finds, for every two worn pieces that cross standing, the smallest move of one that clears it (out along its own way, the outer one grown, the inner one shrunk, or out and shrunk at once) and merges it into `fit.json` `fit`; the few no move clears show touching a little (`touch`). A back piece over a top stands out by that pair's push.

```
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup --python audit.py -- out.json [only=w59,s:paperPartyHat]
$B -b --factory-startup --python tip.py -- tip.json
$B -b --factory-startup --python render.py -- sheets-dir [only=...]
FIT_OUT=../../../../public/models/wardrobe/fit.json $B -b --factory-startup --python clip.py -- motion.json
```

The element sets' pieces are built in the game (`public/js/meta/sendlings/elementgear.js`), not GLBs: `element-meshes.mjs`
writes each one out (the base tier and the top tier of both branches together, in its attachment's space: a cuff rides
its forearm, a greave its leg, a body piece's seat is `_Seat`), and `ELEMENT_MESHES` brings them into `clip.py` and
`fitsearch.py`. `ELEMENT_ONLY=1` checks only them and only pairs with one of them in, keeping every other entry of the
table as it is; in a pair of an element piece and another, the element piece is the one that moves. How each sits on
the Sendling in every pose and eye shape is `game/meta/test/element-fit.test.mjs`'s.

```
node element-meshes.mjs /tmp/elmesh
ELEMENT_MESHES=/tmp/elmesh ELEMENT_ONLY=1 FIT_OUT=../../../../public/models/wardrobe/fit.json $B -b --factory-startup --python clip.py -- motion.json
ELEMENT_MESHES=/tmp/elmesh ELEMENT_ONLY=1 $B -b --factory-startup --python fitsearch.py -- ../../../../public/models/wardrobe/fit.json
```

Ids are `w<catalogue id>` for wardrobe pieces and `s:<key>` for Season Hall items. The last full audit (2026-11-26) fixed:
- six inside-out lathes, traced top-down: the Sailor cap, fedora, cowboy, pillbox veil, pirate hat and parasol (`lathe` wants bottom → top);
- three floating headset bands, now over the head's surface;
- the sweatband, now tapered to the head;
- the horns' band;
- the tiny crown's seat;
- the pirate crown's height.
