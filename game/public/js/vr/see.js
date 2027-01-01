// What VR shares with the modules it reaches into, and nothing else (it imports nothing; all of it is off but in VR). The
// games' own camera keeps doing its job in VR (it says where you stand and which way you're going), but your head looks
// where it likes: what's culled, heard and labeled goes by the head.
export const SEE = {
  on: false, // a headset has the picture
  whole: false, // every picture whole, with nothing left out of it (a test's own switch: to lay one beside a lean one, draw.js)
  apart: false, // one eye drawn after the other, though the chip can do both at once (a test's own switch, too: draw.js)
  long: false, // the light worked out in full on a headset's own chip too (a test's own switch, and where the short one can't be had: draw.js)
  lone: false, // each small thing handed to a headset's own chip by itself (a test's own switch, too: bunch.js)
  room: false, // and it's the waiting room's: nobody sees the page's own place yet (nor what its water reflects)
  // () → once the headset has had one more picture: awaited between the heavy parts of a place being built, or the waiting
  // room would stand still for all of them (null on the page: nothing waits)
  rest: null,
  till: 0, // when the waiting room's next picture is due (performance.now()): what's being built goes on till then (0: it doesn't say)
  cam: null, // a camera at your head, as wide as a headset sees
  px: 0.001, // how much of your view a pixel of a tag in the world takes, rad (floats.js)
  eyes: false, // you look from your own Sendling's eyes on a game's page (so it isn't drawn)
  who: -1, // which player of a match those eyes are
  gun: null, // the hand that aims, in the world: { p, q, o, d } (its grip, and its ray)
  arms: false, // your arms play (Settings: Use your arms, from your own eyes)
  by: null, // "left" | "right": the hand a blow comes from, while it's struck (null: your main one)
  fight: null, // your own arms in a fight: (dt, main, off, head, tip), called after each frame of the world's while you fight (meta/combat/index.js)
  body: null, // what your body does on what you ride: { steer, fore, low, bob, push, rush, reach, sprung(), risen(), shoved(), skis() } (vr/body.js), or null: buttons and sticks only
  held: null, // the gun drawn in it (meta/royale/guns3d.js)
  grips: null, // (dt, main, off, head, gun) → 2: the other hand has hold of it, so its squeeze is no button, nor is its wrist; 1: it's right at it; 0. Your hands (vr/motion.js) on that gun, before the buttons are read; it may turn gun (steadied by both): royale/handplay.js
  // what a screen shows at its edges when something happens to you: here it's at the rim of your view, and on the mark of your
  // aim (visor.js, hands.js). A game says it whether VR is on or not. hurt: struck, 0 … 1 (it fades by itself); from: from
  // where, rad clockwise from ahead (null: all round); out: off the safe ground; cold: slowed; hit: your shot struck
  // somebody (2: their head)
  rim: { hurt: 0, from: null, out: false, cold: false, hit: 0 },
  map: false, // the page's map can be seen (your wrist's, the hologram's: screen.js); while it can't it's drawn once a second
  words: null, // a key as it's written ("E", "Space") → your controllers' own button for it now, or null (vr/words.js)
  engine: null, // the engine that drew last (meta/engine.js); .film: its light is the cinematic one (engine/cinema.js)
  rising: null, // the one whose place is still going up: you wait for it in the room (meta/engine.js until())
  world: null, // the world on this page (meta/world.js): { api, cam, player, controls, avatar }
  // a game's own page, each part optional:
  //   eyes(on)   its own view from your eyes, asked for and given back
  //   me()       your eyes there: { x, y, z, yaw (three.js's: 0 looks down -z), goes (it carries you: its turns are yours),
  //              turn (changed: you face yaw again, on the same spot),
  //              floor (how high the ground you stand on is: your eyes are then as high over it as they really are),
  //              fixed (the stick isn't turned by your look), hide (your Sendling, not drawn), who (which player of the match you are) }, or null: seen from outside
  //   gear()     what the hand that plays holds: { key, make() → an Object3D along +y from its grip, roll (rad, about it) }, or null
  //   hands(dt, main, off, head)  it's played by hand: both of yours each frame, in the world (vr/motion.js), once its own
  //              picture is set; what they do is the page's to say, so no gesture presses a button for them. Answers how far they
  //              moved you (a climb: a THREE.Vector3, in that very picture), or nothing
  //   swipe()    golf: your arm is the swing (by hand, or the pulled one); line: rad, how far left of ahead the target is
  //   ground()   the height the game is played at (0 unless it says)
  page: null,
  // what your hands feel (vr/feel.js; null: you're not in VR). feel(name, opts, page): a sound of the game's own, by its name and
  // with what it's played with, whether anybody hears it or not (page: one of sfx.js's); hum(name, k, main): what runs on, said every
  // frame: an engine, an edge in the snow, a rail under a board (main: in your main hand alone: a swing you wind up; or "left", "right": the hand it runs through)
  feel: null,
  hum: null,
};
/** A headset with a chip of its own (a Quest, a Pico): its browser says so. */
export const standalone = () => /OculusBrowser|Quest|Pico|Wolvic/i.test(globalThis.navigator?.userAgent ?? "");
/**
 * How much to build: the lighter make for a phone, a tablet and a headset with its own chip. (What a hint says, and which
 * buttons show, is another question: in VR nothing is touched, so "(pointer: coarse)" is never true there.)
 */
export const lightChip = () => standalone() || (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
/**
 * A renderer whose picture is drawn in steps (EffectComposer). In a Quest's browser, and there alone, three.js throws a
 * smoothed picture's own pixels away as each step ends, and the next one laid on top (the glow) falls on nothing: a black
 * page with only its lights. Here they're kept.
 */
export function keepPixels(renderer) {
  if (standalone()) renderer.getContext().invalidateFramebuffer = () => {};
  return renderer;
}
/** A key as a hint names it: your controllers' button in VR. */
export const keyed = (label) => SEE.words?.(label) ?? label;
/** The camera to cull and listen by: your head in VR, else the one given. */
export const seeing = (camera) => SEE.cam ?? camera;
