// Your VR controllers as the gamepad every game here already reads. Quest 3S (Touch Plus) first, and the same for any
// "xr-standard" controller: Quest 2, 3 and Pro, Pico, Index, WMR, Vive wands, and bare hands (a pinch is the trigger).
// raw() reads one controller; padOf() lays both out for what you're doing right now (LAYOUTS). Pure: vr.test.mjs proves
// every action of every mode (meta/bindings.js) has a way in here or on the Actions card (acts.js).
const zero = () => ({ on: false, x: 0, y: 0, trigger: 0, pull: 0, grip: 0, a: false, b: false, click: false, menu: false, hand: false });
const v = (b) => (b ? Math.max(b.value || 0, b.pressed ? 1 : 0) : 0);

/**
 * One controller: { x, y: the stick (y down), trigger, grip: 0 … 1 (all the way as soon as the headset calls it pressed), pull: how
 * far the trigger really is, a, b: the two face buttons (X and Y on the left), click: the stick pressed in, menu }. `held`: the
 * trigger by its select events, for what has no gamepad.
 */
export function raw(src, held = false, out = zero()) {
  // (a controller can come with its fingers' joints too, as SteamVR gives them: only bare hands are called a hand)
  const names = src?.profiles ?? [];
  Object.assign(out, zero(), { on: Boolean(src), hand: Boolean(src?.hand) && (!names.length || names.some((p) => /hand/.test(p))) });
  const gp = src?.gamepad, b = gp?.buttons ?? [], ax = gp?.axes ?? [];
  // (a hand's own number is how near its fingers are, not a pinch: whether they touch is the headset's to say)
  out.trigger = Math.max(out.hand ? (b[0]?.pressed ? 1 : 0) : v(b[0]), held ? 1 : 0);
  out.pull = out.hand || !b[0]?.value ? out.trigger : b[0].value;
  if (!gp || out.hand) return out;
  out.grip = v(b[1]);
  const stick = ax.length >= 4, touch = !stick && ax.length >= 2; // (a stick at 2 and 3; a wand's touchpad at 0 and 1)
  out.x = (stick ? ax[2] : ax[0]) || 0;
  out.y = (stick ? ax[3] : ax[1]) || 0;
  out.click = Boolean(b[3]?.pressed);
  out.a = Boolean(b[4]?.pressed);
  out.b = Boolean(b[5]?.pressed);
  // the menu button, on the left one: the last of eight, or of thirteen where the headset also says which buttons your
  // fingers rest on (7 to 11: a finger lying there is no press)
  const last = b.length > 12 ? 12 : b.length === 8 ? 7 : -1;
  out.menu = src.handedness === "left" && Boolean(b[last]?.pressed) && names.some((p) => /touch-|galaxy/.test(p));
  // a wand: its touchpad pressed low is the lower button, high the upper one, in the middle the stick's own press (with
  // a stick beside it, as on a Windows headset's, only the two buttons it has no others for)
  // (an Index's is pushed, not clicked: only its number says so)
  if (b[2]?.pressed || b[2]?.value > 0.5) {
    const y = ax[1] || 0;
    if (y > (touch ? 0.35 : 0)) out.a = true;
    else if (y < (touch ? -0.35 : 0) || !touch) out.b = true;
    else out.click = true;
  }
  return out;
}

// The pad's buttons by number: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 back, 9 start, 10 L3, 11 R3, 12 to 15 the
// D-pad (up, down, left, right). RT, LT, RG, LG: which of them each trigger and grip is; "+" and "-": the stick's
// up and down (the gas and the brake). rs: what the right stick does: "turn" you, "look" (the game's own), or its up and
// down as two buttons. arms: the gesture your hands make (arms.js). aims: your main hand points at the world, not the page.
const FACE = { A: 0, B: 1, X: 2, Y: 3, L3: 10, R3: 11 };
export const LAYOUTS = {
  foot: { ...FACE, RT: 2, RG: 2, LT: 5, LG: 4, rs: "turn", say: { RT: "Use what's in front of you", RG: "Grab", LT: "Nitro", LG: "The other prompt", A: "Jump, twice to fly", B: "Down", X: "Use", Y: "Your objective", RS: "Look all around", L3: "Fight stance", R3: "Use what you hold" } },
  // (no lock-on: in VR you always aim, by hand or by eye)
  fight: { ...FACE, R3: null, aims: true, RT: 7, RG: 2, LT: 6, LG: 4, rs: "turn", arms: "swing", hit: 7, say: { RT: "Swing (or swing your arm)", RG: "Use", LT: "Cast", LG: "Guard", A: "Jump", B: "Roll", X: "Use", Y: "Your objective", L3: "Fight stance" },
    byHand: { arm: "Your blow lands where your weapon goes. Down from over your head: a heavy one. Held up across you: a guard", body: "Duck or step aside: a blow misses", RT: "Swing. Held, then a swing of yours: your weapon's skill", LT: "Cast where you point", LG: "Guard", A: "Jump", B: "Roll", X: "Use", Y: "Your objective", L3: "Fight stance" } },
  guns: { ...FACE, aims: true, RT: 7, RG: 2, LT: 6, LG: 4, L3: 14, R3: 15, rs: "turn", say: { RT: "Shoot where you point", RG: "Pick up, open, get in", LT: "Aim down the sights", LG: "The weapon before", A: "Jump, twice to fly", B: "Down", X: "Use, or reload", Y: "The next weapon", L3: "Heal", R3: "Shield up", RS: "Look all around" } },
  // (an arena keeps its hands on the guns: nothing to heal with, so the stick only turns you)
  arena: null,
  // (a land's fight: no other stance to change to)
  land: null,
  // (the Kingdom Realm's: its objective is often in another land, so only its own button takes you there, never a tap of Y)
  realm: null,
  // (on your own farm plot: a trigger places what you'd build, and nothing swings)
  build: { ...FACE, aims: true, RT: 2, RG: 2, LT: null, LG: null, X: "KeyR", B: "KeyX", Y: null, L3: null, R3: null, rs: "turn", say: { RT: "Place it", RG: "Place it", A: "Jump", X: "Turn it", B: "Break a block, or pick a building up" } },
  drive: { ...FACE, RT: "+", RG: 5, LT: "-", LG: 4, rs: "turn", lean: true, say: { RT: "Go", LT: "Slow down", RG: "Nitro", LG: "The other prompt", A: "Hop", B: "Grab (in the air)", X: "Get off", LS: "Steer" } },
  // (a car's item is a key of its own, with no pad button: B presses it)
  car: { ...FACE, B: "KeyQ", RT: "+", RG: 5, LT: "-", LG: 4, rs: "turn", lean: true, say: { RT: "Go", LT: "Brake, then reverse", RG: "Nitro", LG: "Race, or a pit stop", A: "Handbrake", B: "Use your item", X: "Get out", LS: "Steer" } },
  board: { ...FACE, RT: "+", RG: 5, LT: "-", LG: 4, rs: "turn", lean: true, say: { RT: "Push; twice quickly for the rocket", LT: "Slow down", RG: "Grind a rail or a ledge", LG: "Manual", A: "Crouch, let go to ollie", B: "Flip trick", Y: "Grab (in the air)", X: "Step off, or back on", LS: "Turn, spin, pick the trick" },
    byBody: { body: "Lean to turn. Crouch, then spring up: an ollie. Sweep an arm back: a push", LS: "Turn, spin, pick the trick" } },
  slope: { ...FACE, RT: "+", RG: 5, LT: "-", LG: 4, rs: "turn", lean: true, say: { RT: "Push off", LT: "Slow down", RG: "Nitro", A: "Hop, or send it off a lip", B: "Grab (in the air)", X: "Get on a lift", LS: "Carve" },
    byBody: { body: "Lean to carve, back to brake. Crouch to tuck, spring up to hop. Push with your poles", LS: "Carve, if you'd rather" } },
  swell: { ...FACE, RT: "+", RG: 5, LT: "-", LG: 4, rs: "turn", lean: true, say: { RT: "Paddle, then pump", LT: "Stall, or duck under", RG: "Nitro", LG: "Trail a hand on the wave", A: "Stand up, then launch", X: "Use", LS: "Carve" },
    byBody: { body: "Paddle with your arms, spring up to stand. Then lean to carve, bob to pump", LS: "Carve, if you'd rather" } },
  climb: { ...FACE, RT: 0, RG: null, LT: 4, LG: null, rs: "turn", arms: "pull", say: { grips: "Hold and pull: climb hand over hand", RT: "Leap", A: "Leap", LT: "Feet", B: "Let go", X: "Let go, or chalk up", Y: "Rest" } },
  // (/climbing, where the wall asks for less: climb and leap)
  wall: { A: 0, B: null, X: null, Y: null, L3: null, R3: null, RT: 0, RG: null, LT: 0, LG: null, rs: "turn", arms: "pull", say: { grips: "Hold and pull: climb hand over hand", RT: "Leap", LT: "Leap", A: "Leap", LS: "Climb, if you'd rather" },
    handPads: { RT: null, LT: null }, byHand: { arm: "Squeeze a hold, pull down, reach on. Pull hard and let go to fly", A: "Leap for you", LS: "Climb, if you'd rather" } },
  sport: { ...FACE, RT: 0, RG: 5, LT: 2, LG: 1, rs: "turn", say: { RT: "The main move", LT: "The second move", LG: "The third move", RG: "Run", A: "The main move", X: "The second move", B: "The third move", Y: "Ready" } },
  bat: { ...FACE, RT: 0, RG: 5, LT: 2, LG: 1, rs: "turn", arms: "swing", hit: 0, say: { RT: "Swing (or swing your arm)", LT: "The second move", LG: "The third move", RG: "Run", Y: "Ready" } },
  soccer: { ...FACE, RT: 1, RG: 5, LT: 0, LG: 4, rs: "turn", say: { RT: "Shoot (hold), or tackle", LT: "Pass", RG: "Sprint", LG: "Next player", A: "Pass", B: "Shoot", X: "Lob", Y: "Ball into space", L3: "Zoom", R3: "The next camera" } },
  bowl: { ...FACE, sides: true, RT: 0, RG: 2, LT: 0, LG: 1, rs: "turn", say: { RT: "Hold for power, let go to bowl", LG: "Aim left", RG: "Aim right", LS: "Line up, and spin" }, byHand: { arm: "Squeeze, swing the ball back and through, let go", LS: "Line up" } },
  putt: { ...FACE, sides: true, RT: 0, RG: 1, LT: 0, LG: 2, rs: "turn", say: { RT: "Hold for the stroke, let go to putt", LG: "Aim left", RG: "Aim right", LS: "Aim" } },
  golf: { A: 0, X: 2, Y: 9, B: null, L3: null, R3: null, RT: 0, RG: 5, LT: 2, LG: 4, rs: "look", turn: true, say: { RT: "Swing, as the meter says", A: "The same", LS: "Aim", LG: "A longer club, as you let go", RG: "A shorter club, as you let go", X: "The caddy", Y: "The scorecard" } },
  // (golf with the pulled swing: the trigger is your grip on the club, not the meter's press)
  swing: { A: null, X: 2, Y: 9, B: null, L3: null, R3: null, RT: null, RG: 5, LT: 2, LG: 4, rs: "turn", arms: "club", say: { RT: "Hold, pull your hand back, swing through", LS: "Aim", LG: "A longer club, as you let go", RG: "A shorter club, as you let go", X: "The caddy", Y: "The scorecard" },
    byHand: { arm: "Club behind the ball, hold the trigger, swing through it", LS: "Aim", LG: "A longer club, as you let go", RG: "A shorter club, as you let go", X: "The caddy", Y: "The scorecard" } },
  race: { ...FACE, RT: 7, RG: 5, LT: 6, LG: 0, rs: "turn", lean: true, say: { RT: "Gas", LT: "Brake", RG: "Nitro", LG: "Handbrake", A: "Handbrake", B: "Back on the road", LS: "Steer" },
    // (in the seat your grips hold the wheel: nitro's under your other thumb)
    handPads: { RG: null, LG: null, X: 5 }, byHand: { arm: "Squeeze the wheel, turn it", RT: "Gas", LT: "Brake", X: "Nitro", A: "Handbrake", B: "Back on the road", LS: "Steer, if you'd rather" } },
  snow: { ...FACE, RT: 7, RG: 2, LT: 6, LG: 2, rs: "turn", lean: true, say: { RT: "Tuck", LT: "Brake", A: "Jump", RG: "Grab (in the air)", LG: "Grab (in the air)", B: "Back on the course", LS: "Carve" },
    byBody: { body: "Lean to carve, back to brake. Crouch to tuck, spring up to jump. Push with your poles", LS: "Carve, if you'd rather" } },
  wave: { ...FACE, RT: 7, RG: 5, LT: 6, LG: 5, rs: "turn", lean: true, say: { RT: "Paddle, then pump", LT: "Stall", A: "Stand up, and launch", RG: "Grab the rail", LG: "Grab the rail", B: "Let this wave go", LS: "Carve" },
    byBody: { body: "Spring up to stand and to launch. Lean to carve, bob to pump, lean back to stall", LS: "Carve, if you'd rather" } },
  // (the realm's sea, at the helm)
  sail: { A: 0, B: 5, X: 0, Y: null, L3: null, R3: null, RT: 7, RG: 5, LT: 6, LG: 5, rs: "turn", say: { RT: "More sail", LT: "Less sail", RG: "A gust: hold it", LG: "A gust: hold it", A: "Dock, or take the treasure", B: "A gust: hold it", LS: "Steer" },
    // (your grips hold the wheel and the halyards)
    handPads: { RT: null, LT: null, RG: null, LG: null }, byHand: { arm: "Squeeze the wheel, turn it. Haul a green band down: more sail", B: "A gust: hold it", A: "Dock, or take the treasure", LS: "Steer, if you'd rather" } },
  menu: { A: null, B: null, X: null, Y: null, L3: null, R3: null, RT: null, RG: null, LT: null, LG: null, rs: "turn", up: true, say: { RT: "Press what you point at", B: "Back", LS: "Scroll" } },
};
// (byHand: what a sport your own arms play is told as, from your own eyes: sports/hands.js)
LAYOUTS.racket = { ...LAYOUTS.bat, byHand: { arm: "Swing at the ball. To serve: squeeze, toss it up, hit it", LS: "Move", RG: "Run", Y: "Ready" } };
LAYOUTS.plate = { ...LAYOUTS.bat, byHand: { arm: "Swing your bat. To pitch: squeeze, throw, let go", LS: "Run", RG: "Run", Y: "Ready" } };
// (handPads: a ball's held with the triggers and the grips, so nothing else hangs on them; the stick pressed in runs)
const free = { RT: null, RG: null, LT: null, LG: null, L3: 5 };
LAYOUTS.court = { ...LAYOUTS.sport, handPads: free, byHand: { arm: "Squeeze to hold the ball, throw, let go. Both hands up: jump", LS: "Move (press it to run)", A: "Shoot (hold), or steal", X: "Pass, or the next player", B: "Spin, or jump", Y: "Ready" } };
LAYOUTS.net = { ...LAYOUTS.bat, handPads: free, byHand: { arm: "Meet the ball with your hands. To serve: squeeze, toss it up, hit it", LS: "Move (press it to run)", A: "Jump", B: "Jump to block", Y: "Ready" } };
LAYOUTS.gridiron = { ...LAYOUTS.sport, handPads: free, byHand: { arm: "Squeeze for the snap, throw, let go. Defending: grab the carrier", LS: "Move (press it to run)", A: "Snap, throw, juke, dive", X: "Next play, receiver or player", B: "Stiff arm", Y: "Ready" } };
LAYOUTS.ice = { ...LAYOUTS.sport, handPads: free, byHand: { arm: "Swing your stick to pass or shoot. Push your other hand: a check", LS: "Skate (press it to go hard)", X: "Call for it, or the next player", B: "Body check", Y: "Ready" } };
LAYOUTS.pitch = { ...LAYOUTS.soccer, handPads: free, byHand: { arm: "Swing an arm low: your leg kicks. Throw-ins: squeeze, throw, let go", LS: "Move (press it to sprint)", A: "Call for it, or the next player", X: "Slide tackle", R3: "The next camera" } };
const less = (say, k, more) => ({ ...Object.fromEntries(Object.entries(say).filter(([n]) => n !== k)), ...more });
LAYOUTS.arena = { ...LAYOUTS.guns, L3: FACE.L3, R3: FACE.R3, say: less(less(LAYOUTS.guns.say, "L3"), "R3") };
LAYOUTS.land = { ...LAYOUTS.fight, L3: null, say: less(LAYOUTS.fight.say, "L3"), byHand: less(LAYOUTS.fight.byHand, "L3") };
LAYOUTS.realm = { ...LAYOUTS.land, Y: null, say: less(LAYOUTS.land.say, "Y"), byHand: less(LAYOUTS.land.byHand, "Y") };
const made = new Map();
/**
 * A layout as you have it: with your left hand as the main one, "left" and "right" stay on the hands of that side (sides);
 * with your arms off, the stick climbs and nothing asks you to swing; a sport your arms play says so, from your own eyes,
 * and so does a board your body rides (body.js).
 */
export function layoutOf(name, { hand = "right", arms = "on", view = null, lean = "boards" } = {}) {
  const L = LAYOUTS[name], swap = hand === "left" && L?.sides, still = arms === "off" && L?.arms, own = arms === "on" && view === "eyes" && (L?.byHand || (lean !== "off" && L?.byBody));
  if (!swap && !still && !own) return L;
  const key = `${name}|${swap}|${still}|${Boolean(own)}`;
  if (made.has(key)) return made.get(key);
  let to = { ...L };
  if (swap) to = { ...to, RG: L.LG, LG: L.RG, say: { ...L.say, RG: L.say.LG, LG: L.say.RG } };
  if (still === "pull") to = { ...to, arms: null, say: { LS: "Climb", ...less(less(L.say, "grips"), "LS") } };
  else if (still) to = { ...to, arms: null, say: Object.fromEntries(Object.entries(to.say).map(([k, v]) => [k, v.replace(/ \(or swing your arm\)$/, "")])) };
  if (own) to = { ...to, ...L.handPads, say: L.byHand ?? { ...less(L.byBody, "LS"), ...L.say, LS: L.byBody.LS } };
  made.set(key, to);
  return to;
}
/** Layouts where you hold Y for the game itself (a grab, a rest): there only the ☰ opens the Actions card. */
export const HELD = new Set(["board", "climb"]);
/** A game's own page → its layout (the sports by their page's name). */
export const PAGE_LAYOUT = {
  golf: "golf", racing: "race", skiing: "snow", surfing: "wave", climbing: "wall", tournaments: "menu",
  tennis: "racket", baseball: "plate", volleyball: "net", soccer: "pitch", bowling: "bowl", minigolf: "putt", putting: "putt",
  basketball: "court", football: "gridiron", hockey: "ice",
  kingdomsea: "sail",
};
/** The Universe's modes (meta/bindings.js ids) → their layout. */
export const MODE_LAYOUT = {
  world: "foot", foot: "foot", fly: "foot", swim: "foot", zero: "foot", portal: "foot", stops: "foot", talk: "foot", freefall: "foot",
  ride: "drive", ski: "slope", surf: "swell", skate: "board", car: "car", climb: "climb",
  royale: "guns", arenas: "arena", land: "land", sendlands: "land", stance: "fight", realm: "realm", farm: "realm", "farm-build": "build",
  sports: "sport", basketball: "sport", soccer: "soccer", bowling: "bowl", golf: "golf",
};

const DEAD = 0.14;
/** A press: over the half (let go under a third, so a trigger held lightly never flutters). */
export const pressed = (x, was) => (was ? x > 0.32 : x > 0.55);

/** The standard gamepad the games read: 4 axes, 17 buttons. One object, filled each frame. */
export function emptyPad() {
  return { id: "Send VR controllers (STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
}
/**
 * Lays the two controllers (raw: main is the hand that aims, off the other) out on the pad. L: a layout; add: what your
 * arms and your lean give { x, y: the left stick, ry: the right stick's, hit: a button's number to press }. The trigger of
 * a hand that points at a button on the screen (main.ui, off.ui) is that button's; its grip and the rest stay the game's.
 */
export function padOf(pad, L, main, off, add = {}, now = 0) {
  const B = pad.buttons, was = B.map((b) => b.pressed);
  for (const b of B) (b.value = 0), (b.pressed = false);
  // (much: how far it's pulled, for what goes by that: the gas, the brake)
  const give = (i, k, much = k) => {
    if (i == null || typeof i !== "number") return;
    const b = B[i];
    b.value = Math.max(b.value, Math.min(k, much));
    b.pressed ||= pressed(k, was[i]);
  };
  // the sticks: walking is the other hand's, turning the main hand's
  const ls = off.on ? off : main, rs = off.on ? main : null;
  const still = L.up && ls.ui; // (in a menu it scrolls what you point at; in play a hand that crosses a button goes on walking)
  let x = still ? 0 : ls.x, y = still ? 0 : ls.y;
  if (Math.hypot(x, y) < DEAD) x = y = 0;
  const gas = (i, k, much = k) => (i === "+" ? (y -= Math.min(k, much)) : i === "-" ? (y += Math.min(k, much)) : give(i, k, much));
  gas(L.RT, main.ui ? 0 : main.trigger, main.pull), give(L.RG, main.grip), give(L.A, main.a ? 1 : 0), give(L.B, main.b ? 1 : 0), give(L.R3, main.click ? 1 : 0);
  gas(L.LT, off.ui ? 0 : off.trigger, off.pull), give(L.LG, off.grip), give(L.X, off.a ? 1 : 0), give(L.Y, off.b ? 1 : 0), give(L.L3, off.click ? 1 : 0);
  let ry = 0;
  if (rs && !rs.ui) {
    if (L.rs === "look" && Math.abs(rs.y) > Math.abs(rs.x)) ry = rs.y;
  }
  if (add.hit != null) give(add.hit, 1);
  const pin = (n) => Math.max(-1, Math.min(1, n));
  pad.axes[0] = pin(x + (add.x ?? 0));
  pad.axes[1] = pin(y + (add.y ?? 0));
  pad.axes[2] = 0;
  pad.axes[3] = pin(ry + (add.ry ?? 0));
  for (const b of B) b.touched = b.pressed;
  pad.timestamp = now;
  return pad;
}

/**
 * One way of the right stick's look, round or up and down: smooth, on and on for as long as it's held (a little is a slow
 * look, all the way a full circle in about 3 s, and it eases in and out), or one step a flick. y: the stick's other way
 * (a push that's meant for that one doesn't leak into this). Answers the radians to turn by this frame.
 */
export function createTurn({ step = Math.PI / 6, rate = 2.4, dead = 0.14, ease = 0.055 } = {}) {
  let armed = true, v = 0;
  return (x, y, dt, smooth) => {
    const ax = Math.abs(x), side = ax > Math.abs(y);
    if (smooth) {
      const k = Math.min(1, Math.max(0, ax - dead) / (0.96 - dead)), aside = Math.min(1, Math.max(0, ax / (Math.abs(y) + 1e-6) - 0.25) / 0.35);
      v += (-Math.sign(x) * k ** 1.5 * aside * rate - v) * (1 - Math.exp(-dt / ease));
      if (Math.abs(v) < 0.004) v = 0;
      return v * dt;
    }
    v = 0;
    if (Math.abs(x) < 0.4) armed = true;
    if (!armed || !side || Math.abs(x) < 0.7) return 0;
    armed = false;
    return -Math.sign(x) * step;
  };
}
