// Every key, mouse button, gamepad button and touch button in Sendy Universe, mode by mode (imports nothing: the page
// and the tests share it). One input does one thing in a mode: game/meta/test/bindings.test.mjs fails on any input
// bound twice in the same mode, and the README's table (meta/README.md "Controls, mode by mode") is drawn from here.
//
// A mode is its own bindings on top of a base mode's: `over` names the base's inputs it gives a new meaning (the only
// way to bind one again), `drop` the base's inputs that do nothing in it. `takes` are the keys and pad buttons a mode's
// own listener reads while the world's controls (controls.js) would otherwise have them: the mode claims them
// (controls.claim) so they reach it. Inputs are named:
//   keys       a KeyboardEvent.code ("KeyE", "Space", "ArrowUp"); "KeyW×2" a double-tap; "KeyS+Space" a chord;
//              "KeyE·hold" a press held
//   mouse      "Mouse:click", "Mouse:right", "Mouse:middle", "Mouse:drag", "Mouse:wheel"
//   gamepad    "Pad:A" "Pad:B" "Pad:X" "Pad:Y" "Pad:LB" "Pad:RB" "Pad:LT" "Pad:RT" "Pad:LS" "Pad:RS" "Pad:R3" "Pad:Start" "Pad:Back"
//              "Pad:Dpad", "Pad:LS×2" (flicked forward twice)
//   touch      "Touch:⤒" … by the button's face; "Touch:stick", "Touch:drag", "Touch:pinch", "Touch:tap"
const MOVE = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"];

export const MODES = [
  {
    id: "world",
    name: "Everywhere in the Universe",
    bind: [
      [["Escape"], "close what's open (else the Menu)"],
      [["Tab"], "the Menu"],
      [["KeyM"], "the Menu's places (the map)"],
      [["KeyP"], "photo mode"],
      [["KeyR"], "record a clip (R again stops it)"],
      [["KeyV"], "camera: Free → Third person → First person"],
      [["KeyT"], "chat"],
      [["KeyH"], "show the controls"],
      [["KeyU"], "hide the buttons on the screen, or bring them back"],
      [["KeyL", "Pad:Back"], "your Sendling's aura, off or on (others see it too; Settings → Graphics has the switch)"],
      [["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"], "emotes"],
      [["Mouse:drag", "Touch:drag", "Pad:RS"], "look round"],
      [["Mouse:wheel", "Touch:pinch", "Pad:LT", "Pad:RT"], "zoom"],
      [["Pad:Start"], "the Menu"],
      [["Pad:Y"], "your objective"],
      [["Touch:😀"], "the emote wheel"],
    ],
  },
  {
    id: "foot",
    name: "On foot",
    base: "world",
    bind: [
      [[...MOVE, "Pad:LS", "Touch:stick"], "move (full tilt on a stick runs)"],
      [["ShiftLeft", "ShiftRight"], "run"],
      [["Space", "Pad:A", "Touch:⤒"], "jump (again in the air: a double jump)"],
      [["Space×2", "Pad:A×2", "Touch:⤒×2"], "fly 🚀"],
      [["KeyS+Space", "KeyC", "Pad:B", "Touch:⬇"], "ground-pound (in the air)"],
      [["KeyW×2", "ArrowUp×2", "Pad:RB", "Pad:LS×2", "Touch:⚡", "Touch:stick×2"], "nitro"],
      [["KeyA×2", "ArrowLeft×2"], "dodge left"],
      [["KeyD×2", "ArrowRight×2"], "dodge right"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "the prompt: go in, talk, use"],
      [["KeyE·hold", "Pad:X·hold", "Touch:E·hold"], "the prompt's hold (pick up)"],
      [["Mouse:click", "Touch:tap"], "walk there (with a crosshair: take the mouse to look)"],
      [["KeyQ", "Pad:R3", "Touch:🫱"], "use what you hold (a sword slashes, a hammer slams, a wand casts; both hands full: each in turn)"],
      [["KeyG", "Pad:L3", "Touch:🥊"], "the fight stance, on or off (sparring buddies pop up)"],
    ],
  },
  {
    id: "fly",
    name: "Flying",
    base: "foot",
    over: ["KeyS", "ArrowDown", "Space", "Space×2", "Pad:A", "Pad:A×2", "Touch:⤒", "Touch:⤒×2", "ShiftLeft", "ShiftRight", "Pad:B"],
    drop: ["KeyS+Space", "KeyC", "Touch:⬇"],
    bind: [
      [["KeyS", "ArrowDown"], "dive: forward and down"],
      [["Space", "Pad:A", "Touch:⤒"], "climb (hold)"],
      [["Space×2", "Pad:A×2", "Touch:⤒×2"], "stop flying"],
      [["ShiftLeft", "ShiftRight"], "blast off"],
      [["Pad:B", "Touch:⤓"], "come straight down (hold)"],
    ],
  },
  {
    id: "swim",
    name: "Swimming",
    base: "foot",
    over: ["KeyS", "ArrowDown", "Space", "Pad:A", "Touch:⤒", "KeyC", "Pad:B", "KeyL"],
    drop: ["KeyS+Space", "Touch:⬇", "Space×2", "Pad:A×2", "Touch:⤒×2", "KeyQ", "Pad:R3", "Touch:🫱", "KeyG", "Pad:L3", "Touch:🥊"],
    bind: [
      [["KeyS", "ArrowDown"], "dive: forward and down"],
      [["Space", "Pad:A", "Touch:⤒"], "swim up (hold); at the surface a tap hops out, at an edge climbs out"],
      [["KeyC", "Pad:B", "Touch:⤓"], "dive straight down (hold)"],
      [["KeyL", "Touch:🔦"], "the dive light and your aura together (a few meters down; nearer the top, your aura)"],
      [["Touch:🐬"], "call the dolphins, or send them off"],
      [["KeyY"], "yes to the dolphins"],
      [["KeyN"], "no to the dolphins"],
    ],
  },
  {
    id: "zero",
    name: "Zero-G (the Holo Moon)",
    base: "foot",
    over: ["Space", "Pad:A", "Touch:⤒", "KeyC", "Pad:B"],
    drop: ["KeyS+Space", "Touch:⬇", "Space×2", "Pad:A×2", "Touch:⤒×2"],
    bind: [
      [["Space", "Pad:A", "Touch:⤒"], "float up (hold)"],
      [["KeyC", "Pad:B", "Touch:⤓"], "float down (hold)"],
    ],
  },
  {
    id: "ride",
    name: "On a ride (mountain bike, motocross bike, ATV, snowmobile, jet ski)",
    base: "world",
    bind: [
      [["KeyW", "ArrowUp", "KeyS", "ArrowDown", "Pad:LS", "Touch:stick"], "throttle and brake (in the air: flip)"],
      [["KeyA", "ArrowLeft", "KeyD", "ArrowRight"], "steer (in the air: spin)"],
      [["ShiftLeft", "ShiftRight"], "sprint"],
      [["Space", "Pad:A", "Touch:⤒"], "hop"],
      [["KeyZ"], "roll left (in the air)"],
      [["KeyX"], "roll right (in the air)"],
      [["KeyC", "Pad:B"], "grab (held, in the air)"],
      [["KeyW×2", "ArrowUp×2", "Pad:RB", "Pad:LS×2", "Touch:⚡", "Touch:stick×2"], "nitro"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "step off"],
      [["KeyF", "Pad:LB", "Touch:F"], "what's here from the ride (a lift's loading spot: up with it)"],
    ],
  },
  {
    id: "ski",
    name: "Skis or a snowboard",
    base: "world",
    bind: [
      [["KeyW", "ArrowUp", "Pad:LS", "Touch:stick"], "push off"],
      [["KeyA", "ArrowLeft", "KeyD", "ArrowRight", "KeyS", "ArrowDown"], "carve, and slow down"],
      [["Space", "Pad:A", "Touch:⤒"], "hop (off a lip: a bigger send)"],
      [["KeyC", "Pad:B", "Touch:⤓"], "grab (held, in the air)"],
      [["KeyW×2", "ArrowUp×2", "Pad:RB", "Pad:LS×2", "Touch:⚡", "Touch:stick×2"], "nitro (not in a timed run)"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "the prompt: a lift, a gondola, the Send Cup"],
    ],
  },
  {
    id: "surf",
    name: "Surfing",
    base: "world",
    bind: [
      [["KeyA", "ArrowLeft", "KeyD", "ArrowRight", "Pad:LS", "Touch:stick"], "steer; riding, carve (in the air, spin)"],
      [["KeyW", "ArrowUp"], "paddle; riding, pump"],
      [["KeyS", "ArrowDown", "KeyC", "Pad:B", "Touch:⤓"], "lying on it, duck under the wave (held); riding, stall"],
      [["ShiftLeft", "ShiftRight"], "sprint paddle (with W, push through the whitewater)"],
      [["Space", "Pad:A", "Touch:⤒"], "stand up as a wave takes you; at the lip, an air"],
      [["KeyW×2", "ArrowUp×2", "Pad:RB", "Pad:LS×2", "Touch:⚡", "Touch:stick×2"], "nitro (the board's rocket)"],
      [["KeyQ", "Pad:LB", "Touch:✋"], "reach out: trail a hand on the wave (held)"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "the prompt"],
    ],
  },
  {
    // skate/rider.js: the board's own keys (J or C flip, K grab, I grind, O manual) are read by its listener; N and B
    // are the park's (skate/install.js: the drop-in spots, the board shop)
    id: "skate",
    name: "Skateboarding (/skate, the Universe's skate island)",
    base: "world",
    over: ["Pad:Y"],
    takes: ["KeyJ", "KeyC", "KeyK", "Pad:Y", "Pad:RB"],
    bind: [
      [["KeyA", "ArrowLeft", "KeyD", "ArrowRight", "Pad:LS", "Touch:stick"], "turn; in the air, spin; on a rail or a manual, balance"],
      [["KeyW", "ArrowUp"], "push; down a ramp, pump for speed; in the air, a front flip"],
      [["KeyS", "ArrowDown"], "slow down; in the air, a back flip"],
      [["ShiftLeft", "ShiftRight"], "kick-push: one foot down and back, a shove at a time"],
      [["KeyW×2"], "the board's rocket (double-tap W): a nitro burst, then it cools down"],
      [["Space", "Pad:A", "Touch:⤒"], "crouch (held), then let go to ollie; off a lip, a bigger air; three quick taps on Skate Island fly you off"],
      [["KeyJ", "KeyC", "Pad:B", "Touch:Flip"], "flip trick (with a direction: kickflip, heelflip, tre flip…)"],
      [["KeyK", "Pad:Y", "Touch:Grab"], "grab (held, in the air; with a direction: indy, melon, method…)"],
      [["KeyI", "Pad:RB", "Touch:Grind"], "grind or slide a rail, ledge or coping (with a direction: 50-50, boardslide, smith…)"],
      [["KeyO", "Pad:LB", "Touch:Manual"], "manual (on the ground; with W, a nose manual)"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "step off your board, or hop back on"],
      [["KeyN"], "drop in somewhere: the Mega Ramp, the vert ramp, the bowl…"],
      [["KeyB"], "your board: its graphic and colours"],
    ],
  },
  {
    // E is the car's way out (leave: true); the start line's Race and Go and the pit's Pit stop are what's here from
    // it (fromRide), F, as on every other ride: a Go pressed twice never drops you out of the car
    id: "car",
    name: "Driving a car on the Send Sky Circuit",
    base: "world",
    bind: [
      [["KeyW", "ArrowUp", "Pad:LS", "Touch:stick"], "go"],
      [["KeyS", "ArrowDown"], "brake, then reverse"],
      [["KeyA", "ArrowLeft", "KeyD", "ArrowRight"], "steer"],
      [["Space", "Pad:A", "Touch:⤒"], "handbrake"],
      [["KeyW×2", "ArrowUp×2", "Pad:RB", "Pad:LS×2", "Touch:⚡", "Touch:stick×2"], "nitro"],
      [["KeyQ"], "use your item"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "get out"],
      [["KeyF", "Pad:LB", "Touch:F"], "at the start line: Race (a box, or the NPCs), then Go; in the pit lane: Pit stop"],
    ],
  },
  {
    id: "portal",
    name: "A portal's card open (where it takes you, before it does)",
    base: "foot",
    over: ["KeyE", "Enter", "Pad:X", "Touch:E", "Escape"],
    takes: ["KeyE", "Enter"],
    bind: [
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "Go: through the portal"],
      [["Escape"], "Stay (so does walking off, or a tap outside the card)"],
    ],
  },
  {
    id: "stops",
    name: "A ride's \"Where to?\" open (a Sky Gondola: pick your stop, then ride)",
    base: "foot",
    over: ["KeyE", "Enter", "Pad:X", "Touch:E", "Escape", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"],
    takes: ["KeyE", "Enter", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"],
    bind: [
      [["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"], "pick a stop (a click or tap on one: ride there)"],
      [["KeyE", "Enter", "Pad:X", "Touch:E"], "ride to the stop picked"],
      [["Escape"], "don't ride (so does walking off, or a tap outside the card)"],
    ],
  },
  {
    id: "climb",
    name: "On the wall (the Send Spire)",
    base: "world",
    over: ["Pad:Y"],
    takes: ["KeyZ", "KeyX", "Pad:Y"],
    bind: [
      [[...MOVE, "Pad:LS", "Touch:stick"], "climb that way (hand by hand: aim a reach)"],
      [["Space", "Pad:A", "Touch:⤒"], "leap (hand by hand: reach; hold for a dyno)"],
      [["KeyE", "Enter", "Pad:X", "Touch:🧴"], "let go (hand by hand: chalk up)"],
      [["ShiftLeft", "ShiftRight", "Pad:LB", "Touch:🦶"], "feet (held)"],
      [["KeyZ", "Pad:Y", "Touch:😮‍💨"], "rest (held)"],
      [["KeyX", "KeyC", "Pad:B", "Touch:✋"], "let go"],
    ],
  },
  {
    id: "royale",
    name: "Send Royale (/royale)",
    base: "foot",
    over: ["Mouse:click", "Space", "Pad:A", "Touch:⤒", "KeyM", "KeyV", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "KeyR", "KeyQ", "Pad:X", "Pad:Y", "Pad:LT", "Pad:RT", "Space×2", "Pad:A×2", "Touch:⤒×2"],
    drop: ["Pad:R3", "Touch:🫱", "KeyG", "Pad:L3", "Touch:🥊"], // (your hands hold guns here: no toys and no fight stance)
    takes: ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "KeyR", "KeyZ", "KeyX", "KeyF", "KeyQ", "Pad:Y", "Pad:LB", "Pad:LT", "Pad:RT", "Pad:Dpad"],
    bind: [
      [["Mouse:click", "KeyF", "Pad:RT", "Touch:🔫"], "shoot (held: an automatic keeps firing; aiming down the sights or not); in a car you lean out of the window to do it"],
      [["Mouse:right", "Pad:LT"], "aim down the sights (held)"],
      [["KeyQ", "Touch:🎯"], "aim down the sights (on or off)"],
      [["Touch:stick2"], "aim (🔫 aims too: drag it as it fires)"],
      [["Touch:AUTO"], "auto fire, on or off: shoots by itself while your crosshair is on a foe"],
      [["KeyR", "Touch:🔄"], "reload"],
      [["Pad:X"], "the prompt; with nothing here to use, reload"],
      [["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"], "your five weapon slots"],
      [["Pad:Y", "Pad:LB"], "the next weapon, the one before"],
      [["KeyZ", "Touch:❤️"], "heal: your best for health, again until it's done (press again, or shoot, to stop)"],
      [["KeyX", "Touch:🛡"], "shield: your best for your shield, the same way"],
      [["Pad:Dpad"], "left: heal; right: shield"],
      [["Digit6", "Digit7", "Digit8", "Digit9", "Digit0"], "a Bandage, a Med Kit, a Shield Cell, a Big Shield, a Crystal Brew"],
      [["Space", "Pad:A", "Touch:⤒"], "jump; in the drop (by touch, the gold button): out of the hatch, the glider open, the glider away"],
      [["Space×2", "Pad:A×2", "Touch:⤒×2"], "with a jetpack: fly 🚀, with the Universe's own flying keys (Flying, above), while its fuel lasts"],
      [["KeyV"], "camera: third person ↔ first person"],
      [["KeyM"], "the island's map (the zone now and next, the rocket's line)"],
    ],
  },
  {
    id: "arenas",
    name: "Send Royale Arenas (/arenas: five a side)",
    base: "royale",
    over: ["Tab", "KeyM", "KeyE·hold", "Touch:E·hold", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "KeyR", "Mouse:click", "KeyF", "Pad:RT", "Touch:🔫", "Mouse:right", "Pad:LT", "KeyQ", "Touch:🎯", "Pad:Y", "Pad:LB"],
    drop: ["KeyZ", "KeyX", "Touch:❤️", "Touch:🛡", "Pad:Dpad", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"],
    takes: ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "KeyR", "Tab", "KeyF", "KeyQ", "Pad:Y", "Pad:LB", "Pad:LT", "Pad:RT"],
    bind: [
      [["Mouse:click", "KeyF", "Pad:RT", "Touch:🔫"], "shoot (held: an automatic keeps firing; aiming down the sights or not)"],
      [["Mouse:right", "Pad:LT"], "aim down the sights (held)"],
      [["KeyQ", "Touch:🎯"], "aim down the sights (on or off)"],
      [["Pad:Y", "Pad:LB"], "the next weapon, the one before"],
      [["Tab"], "the scoreboard (held)"],
      [["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"], "your weapon slots"],
      [["KeyR"], "reload"],
      [["KeyK"], "pick your kit (from your next spawn)"],
      [["KeyM"], "the map's plan (sites, flags, your team)"],
      [["KeyE·hold", "Touch:E·hold"], "plant or defuse the charge (Search and Destroy)"],
    ],
  },
  {
    id: "freefall",
    name: "Falling, BASE jumping and under a canopy",
    base: "world",
    bind: [
      [[...MOVE, "Pad:LS", "Touch:stick"], "track and turn; under the canopy, steer (back: both brakes)"],
      [["Space", "Pad:A", "Touch:⤒"], "pull the canopy; under it, flare (held)"],
    ],
  },
  {
    id: "land",
    name: "A land with combat (the Send Colosseum, the Sendlands, the Kingdom Realm)",
    base: "foot",
    over: ["KeyC", "Pad:B", "Pad:LT", "Pad:RT", "Mouse:click", "KeyQ", "Pad:R3"],
    drop: ["Touch:🫱", "Touch:🥊", "Pad:L3", "KeyG"],
    bind: [
      [["Mouse:click", "KeyJ", "Pad:RT", "Touch:⚔"], "swing (held: a charged spin)"],
      [["Mouse:right", "KeyK", "Pad:LT", "Touch:✨"], "cast"],
      [["KeyF", "Pad:LB", "Touch:🛡"], "guard (held; just before a blow: a parry)"],
      [["KeyQ", "Pad:B", "Touch:🌀"], "roll (in the air B still pounds)"],
      [["KeyX", "Mouse:middle", "Pad:R3", "Touch:🎯"], "lock on, or let go"],
      [["KeyC"], "ground-pound (in the air)"],
    ],
  },
  {
    id: "sendlands",
    name: "The Sendlands",
    base: "land",
    over: ["KeyJ", "KeyK"],
    bind: [
      [["KeyJ"], "your quests"],
      [["KeyK"], "your skills"],
      [["KeyB"], "your bag"],
      [["KeyG"], "build (out past the walls)"],
    ],
  },
  {
    id: "realm",
    name: "The Kingdom Realm",
    base: "land",
    takes: ["KeyZ"],
    bind: [
      [["KeyB"], "your bag"],
      [["KeyZ"], "drink your best potion"],
      [["KeyN"], "a smoke bomb"],
      [["KeyG"], "build (on your own farm)"],
    ],
  },
  {
    id: "stance",
    name: "The fight stance out in the world (G; stance.js: what you hold is your weapon)",
    base: "foot",
    over: ["Mouse:click", "Pad:RT", "Pad:LT", "KeyQ", "Pad:B", "Pad:R3"],
    drop: ["Touch:🫱"],
    bind: [
      [["Mouse:click", "KeyJ", "Pad:RT", "Touch:⚔"], "swing: light, light, heavy (held: your piece's skill, Ground Slam, Lunge, Star Burst, Shield Rush, on its cooldown)"],
      [["Mouse:right", "KeyK", "Pad:LT", "Touch:✨"], "cast (a wand, a staff, a squirter)"],
      [["KeyF", "Pad:LB", "Touch:🛡"], "guard (held; just before a blow: a parry)"],
      [["KeyQ", "Pad:B", "Touch:🌀"], "roll (through a blow: a perfect dodge)"],
      [["KeyX", "Mouse:middle", "Pad:R3", "Touch:🎯"], "lock on, or let go"],
    ],
  },
  {
    id: "farm",
    name: "On your own farm plot",
    base: "realm",
    over: ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"],
    takes: ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"],
    bind: [[["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"], "pick a seed"]],
  },
  {
    id: "farm-build",
    name: "Building on your own farm plot",
    base: "farm",
    over: ["KeyG", "KeyR", "KeyX", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Mouse:click", "Mouse:right"],
    takes: ["KeyR", "KeyX", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"],
    bind: [
      [["KeyG"], "stop building"],
      [["KeyR"], "turn the piece"],
      [["KeyX"], "break a block, or pick the piece up"],
      [["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"], "pick a piece"],
      [["Mouse:click"], "place a block"],
      [["Mouse:right"], "break a block"],
    ],
  },
  {
    id: "talk",
    name: "A conversation box (you can still walk)",
    base: "foot",
    over: ["Space", "Enter", "KeyE"],
    drop: ["Space×2", "KeyS+Space", "KeyE·hold"],
    bind: [[["Space", "Enter", "KeyE"], "the next page"]],
  },
  {
    id: "sports",
    name: "Send Sports (its own page)",
    bind: [
      [[...MOVE, "Pad:LS", "Touch:stick"], "move"],
      [["Space", "Pad:A", "Touch:A"], "the sport's A (says what it does now)"],
      [["KeyE", "KeyJ", "Pad:X", "Touch:B"], "the sport's B"],
      [["KeyQ", "KeyK", "Pad:B", "Touch:C"], "the sport's C"],
      [["ShiftLeft", "ShiftRight", "Pad:RB", "Pad:RT", "Touch:run"], "run"],
      [["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Pad:Dpad"], "the call card: pick a play"],
      [["Enter", "Pad:Y"], "the call card: ready"],
    ],
  },
  {
    id: "basketball",
    name: "Send Hoops (/basketball)",
    base: "sports",
    over: ["Space", "Pad:A", "Touch:A", "KeyE", "KeyJ", "Pad:X", "Touch:B", "KeyQ", "KeyK", "Pad:B", "Touch:C"],
    bind: [
      [["Space", "Pad:A", "Touch:A"], "with the ball, a tap: pass to the marked mate; without it: steal"],
      [["Space·hold", "Pad:A·hold", "Touch:A·hold"], "with the ball: fill the shot gauge, let go in its band to shoot (sprinting close in: dunk)"],
      [["KeyE", "KeyJ", "Pad:X", "Touch:B"], "pass (with the ball); switch player (without)"],
      [["KeyQ", "KeyK", "Pad:B", "Touch:C"], "spin move (with the ball); jump to block (without)"],
    ],
  },
  {
    id: "soccer",
    name: "Send Soccer (/soccer)",
    base: "sports",
    over: ["Space", "Pad:A", "Touch:A", "KeyE", "KeyJ", "Pad:X", "Touch:B", "KeyQ", "KeyK", "Pad:B", "Touch:C", "Pad:Y"],
    bind: [
      [["Space·hold", "KeyK·hold", "Pad:B·hold", "Touch:A·hold"], "with the ball: fill the shot meter, let go in its green for a clean strike (the stick picks the corner)"],
      [["Space", "KeyK", "Pad:B", "Touch:A"], "without the ball: tackle"],
      [["KeyE", "KeyJ", "Pad:A", "Touch:B"], "pass to the mate with the white ring; without the ball: switch player"],
      [["KeyE·hold", "KeyJ·hold", "Pad:A·hold", "Touch:B·hold"], "a ball into space; without the ball: chase whoever has it"],
      [["KeyR", "KeyI", "Pad:Y"], "a ball into space (in a call: ready)"],
      [["KeyQ", "KeyL", "Pad:X", "Touch:C"], "lob; without the ball: slide tackle"],
      [["KeyF", "KeyO", "Pad:LB"], "the next player"],
      [["KeyV", "Pad:RSpress"], "the next camera"],
      [["Mouse:wheel", "Pad:L3", "Pad:RS", "Touch:pinch"], "zoom"],
    ],
  },
  {
    id: "bowling",
    name: "Send Bowling (/bowling)",
    base: "sports",
    // you stand on the approach: left and right line you up across it, and nothing walks you up or down the lane
    over: ["KeyA", "KeyD", "ArrowLeft", "ArrowRight", "Pad:LS", "Touch:stick", "Space", "Pad:A", "Touch:A", "KeyE", "KeyJ", "Pad:X", "Touch:B", "KeyQ", "KeyK", "Pad:B", "Touch:C"],
    drop: ["KeyW", "KeyS", "ArrowUp", "ArrowDown", "ShiftLeft", "ShiftRight", "Pad:RB", "Pad:RT", "Touch:run", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Pad:Dpad", "Enter", "Pad:Y"],
    bind: [
      [["KeyA", "KeyD", "ArrowLeft", "ArrowRight", "Pad:LS", "Touch:stick"], "line up: left and right across the approach (with A held: the ball's spin)"],
      [["Space·hold", "Pad:A·hold", "Touch:A·hold"], "the power meter: let go in its band to bowl (held on past full: over the line, a foul)"],
      [["KeyQ", "KeyK", "Pad:B", "Touch:C"], "aim left (a tap: a fine step; held: keeps turning; the line on the lane shows it)"],
      [["KeyE", "KeyJ", "Pad:X", "Touch:B"], "aim right (a tap: a fine step; held: keeps turning; never talks or enters on the lane)"],
    ],
  },
  {
    id: "golf",
    name: "Send Golf (its own page)",
    bind: [
      [["Space", "Enter", "Pad:A"], "swing (the meter)"],
      [["ArrowLeft", "ArrowRight"], "aim"],
      [["Shift"], "aim finely (held)"],
      [["KeyQ", "BracketLeft", "Pad:LB"], "a longer club"],
      [["KeyE", "BracketRight", "Pad:RB"], "a shorter club"],
      [["KeyC", "Pad:X"], "the caddy"],
      [["KeyS"], "the shot's shape"],
      [["KeyD"], "spin"],
      [["KeyM"], "the hole's map"],
      [["Tab"], "the scorecard"],
      [["Escape"], "close"],
      [["Touch:tap"], "aim there"],
    ],
  },
];

const byId = new Map(MODES.map((m) => [m.id, m]));

/** A mode's every binding, its base's included: [{ input, does, from }] (one row per input). */
export function resolve(id) {
  const m = byId.get(id);
  if (!m) throw new Error(`no mode ${id}`);
  const gone = new Set([...(m.over ?? []), ...(m.drop ?? [])]);
  const rows = m.base ? resolve(m.base).filter((r) => !gone.has(r.input)) : [];
  for (const [inputs, does] of m.bind) for (const input of inputs) rows.push({ input, does, from: id });
  return rows;
}

/** What's wrong with a mode's table: an input bound twice, an `over` or `drop` its base doesn't have, a base input bound
 *  again without `over`, a `takes` it doesn't bind. Empty when it's sound. */
export function problems(id) {
  const m = byId.get(id), out = [];
  const base = m.base ? new Set(resolve(m.base).map((r) => r.input)) : new Set();
  for (const k of [...(m.over ?? []), ...(m.drop ?? [])]) if (!base.has(k)) out.push(`${id}: over/drop ${k}, which ${m.base ?? "nothing"} doesn't bind`);
  const own = new Set(m.bind.flatMap(([inputs]) => inputs));
  for (const k of own) if (base.has(k) && !(m.over ?? []).includes(k)) out.push(`${id}: ${k} is bound in ${m.base} too (name it in over)`);
  for (const k of m.takes ?? []) if (!own.has(k)) out.push(`${id}: takes ${k} but doesn't bind it`);
  const seen = new Map();
  for (const r of resolve(id)) {
    if (seen.has(r.input)) out.push(`${id}: ${r.input} does two things: "${seen.get(r.input)}" and "${r.does}"`);
    else seen.set(r.input, r.does);
  }
  return out;
}

/** The keys and pad buttons a mode's own listener needs (controls.claim): KeyboardEvent codes and "Pad:…" names. */
export const takes = (id) => byId.get(id)?.takes ?? [];

// --- the README's table ---------------------------------------------------------------------------------------------
const NAME = { Space: "Space", Enter: "Enter", Escape: "Esc", Tab: "Tab", ShiftLeft: "Shift", ShiftRight: "Shift", Shift: "Shift", BracketLeft: "[", BracketRight: "]", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
function say(input) {
  if (input.includes("+")) return input.split("+").map(say).join("+");
  const [k, how = ""] = input.split(/(?=×|·)/);
  let s = NAME[k] ?? k.replace(/^Key|^Digit/, "");
  if (k.startsWith("Pad:")) s = `pad ${k.slice(4)}`;
  else if (k.startsWith("Mouse:")) s = `mouse ${k.slice(6)}`;
  else if (k.startsWith("Touch:")) s = `touch ${k.slice(6)}`;
  return how === "×2" ? (/^(pad|mouse|touch) /.test(s) ? `${s} twice` : `${s} ${s}`) : how ? `${s} (${how.slice(1)})` : s;
}
/** An input in words ("pad X", "E (hold)", "W W"), for Sendy's answers too (game/meta/guide.mjs). */
export const sayInput = say;
/** The Markdown table of one mode's own bindings (its base's are in the base's table). */
export function table(id) {
  const m = byId.get(id);
  const lines = [`**${m.name}**${m.base ? `: everything under *${byId.get(m.base).name}* too, and` : ""}`, "", "| Input | Does |", "| --- | --- |"];
  for (const [inputs, does] of m.bind) lines.push(`| ${[...new Set(inputs.map(say))].join(", ")} | ${does} |`);
  if (m.drop?.length) lines.push(`| ${[...new Set(m.drop.map(say))].join(", ")} | nothing here |`);
  return lines.join("\n");
}
/** Every mode's table, for the README. */
export const tables = () => MODES.map((m) => table(m.id)).join("\n\n");
