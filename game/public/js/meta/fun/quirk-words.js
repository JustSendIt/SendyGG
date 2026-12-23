// The quirks' words: what each one is called, what it does (the Menu's Quirks
// sheet and the "E to …" prompt), Pebble's one-liners, the well's fortunes, the
// HODL Button's chants, the hats' names and the DO NOT PRESS sign's mood. All
// our own; nothing here talks about prices or promises anything the game
// doesn't do.

export const KINDS = {
  shroom: { name: "Boing Shroom", icon: "🍄", verb: "Bounce on", blurb: "Jump onto its cap (or press E beside it) and it springs you sky-high. Now and then it super-boings." },
  hodl: { name: "HODL Button", icon: "🔴", verb: "Press", blurb: "A giant red button. Press it and everyone nearby cheers." },
  hats: { name: "Hat-o-Matic", icon: "🎩", verb: "Get a hat from", blurb: "A vending machine of silly hats: you wear a random one for a minute, and players near you see it." },
  rock: { name: "Pebble the Talking Rock", icon: "🪨", verb: "Talk to", blurb: "A rock with googly eyes and a joke for every visit." },
  disco: { name: "Disco Floor", icon: "🪩", verb: "Drop the beat on", blurb: "Its tiles light up and sing as anyone walks on them. Press E to drop a beat." },
  mole: { name: "Glitch-a-Mole", icon: "🔨", verb: "Play", blurb: "20 seconds of bonking tiny Glitchling heads (stand by one and press E, or land on it). Gold ones count triple." },
  cannon: { name: "Confetti Cannon", icon: "🎉", verb: "Fire", blurb: "It aims the way you face. Usually it fires confetti." },
  well: { name: "Wishing Well", icon: "🪙", verb: "Make a wish at", blurb: "Toss in a (pretend) coin and it answers with a fortune." },
  zip: { name: "Neon Zipline", icon: "🚡", verb: "Ride", blurb: "Grab the trolley at either tower and zip to the other one." },
  ball: { name: "Mega Beach Ball", icon: "🏐", verb: "Kick", blurb: "Run into it to dribble, press E for a big kick. Everyone sees where it rolls." },
  gong: { name: "The Big Gong", icon: "🥁", verb: "Bang", blurb: "BWONNNG. Everyone nearby hears it. It is very occasionally out of tune." },
  selfie: { name: "Selfie Spot", icon: "📸", verb: "Strike a pose at", blurb: "Stand on the footprints: the camera frames you through the neon frame, counts down, and opens photo mode." },
  cat: { name: "Biscuit the Napping Cat", icon: "🐈", verb: "Pet", blurb: "Walk up quietly to pet her. Run past, pound or nitro nearby and she bolts to another nap spot." },
  dnp: { name: "DO NOT PRESS", icon: "🚫", verb: "Press", blurb: "A small red button with a sign. The sign means it, and it gets more insistent every time." },
  duck: { name: "Quackers", icon: "🦆", verb: "Honk", blurb: "A rubber duck with a rocket pack who teleports when you find him. Find him five times for a Duck Hat." },
  portal: { name: "Wobble Portal", icon: "🌀", verb: "Step through", blurb: "Walk through the swirl and it drops you beside some other quirk, somewhere in the world." },
  cloud: { name: "Grumpy Cloud", icon: "🌧️", verb: "Poke", blurb: "Poke it and it follows you around, raining on you, until it calms down. Some clouds are only pretending to be grumpy." },
};
export const KIND_ORDER = ["shroom", "hodl", "hats", "rock", "disco", "mole", "cannon", "well", "zip", "ball", "gong", "selfie", "cat", "dnp", "duck", "portal", "cloud"];

export const ROCK_LINES = [
  "I've been here since the islands were floating. I'm taking it slow.",
  "People call me hard-headed. I call it structural integrity.",
  "I tried running once. Rolled about a meter. Never again.",
  "Don't take me for granite.",
  "My favorite music? Rock. Obviously. Some light gravel.",
  "I'm not lazy, I'm sedimentary.",
  "That shroom over there keeps bouncing people. Show-off.",
  "Every block you bop from below, I feel it in my core.",
  "I have one move. It's sitting. I'm the best at it.",
  "The cat sleeps on me sometimes. I let her. We're close.",
  "Tip from a rock: a ground-pound is just a hug for the floor.",
  "I asked the duck where he goes. He said 'quack' and vanished. Rude.",
  "You can double-tap Space to fly. I can't. I double-checked.",
  "Pebble's the name. Being a pebble is the game.",
  "I'm a little boulder than I look.",
  "I once rolled downhill for a whole second. Best day of my life.",
  "Glitchlings think I'm grass. I'm not. Rocks don't stir.",
  "Some people collect shards. I collect moss.",
  "Have you tried the gong? Somebody hits it at night and I can't sleep.",
  "I'm the strong, silent type. Except right now.",
  "If you see a cloud following someone, don't ask. It's personal.",
  "Weather report from the ground: still ground.",
  "I'd give you a high five but, you know. No hands.",
  "The well tells fortunes. I tell it like it is.",
  "Fun fact: I'm 100% rock. No filler.",
  "Gm. I say it every day. Nobody can prove I don't.",
  "I've seen every sunset here. They're all good. Ten out of ten.",
  "Want a secret? Some shards hide up high. Rocks know things.",
  "Be kind to the Talking Rock. I'm a little sedimental.",
  "I don't do drama. I do erosion. Very slowly.",
];

export const FORTUNES = [
  "A shard is waiting for you somewhere high up. Look up more.",
  "You will bop a Send Block today, and it will be satisfying.",
  "A Glitchling is thinking about you right now. Probably a Pebblet.",
  "Your next double jump will be your best yet.",
  "Someone nearby needs a wave. Press 1.",
  "Patience: the duck always comes back around.",
  "The cat is not ignoring you. She is just very busy sleeping.",
  "You will laugh at a rock today.",
  "Fly higher than yesterday. The view is worth it.",
  "A friend you haven't met yet is one gm away.",
  "Today is a good day to try a building you haven't opened.",
  "The well sees a new hat in your future.",
  "Your Sendling looks great today. That's not a fortune, just true.",
  "Gold heads count triple. The well has spoken.",
  "Trust the process. Also trust the zipline, it's very sturdy.",
  "You will find something you weren't looking for.",
  "Read the white paper one day. The well did. Big fan.",
  "Kindness in the chat comes back around, like a beach ball.",
  "The next sunset is going to be a good one.",
  "Somewhere a cloud is grumpy. It's not your fault.",
  "Ask an NPC something odd. They like odd.",
  "A ground-pound will solve at least one of today's problems.",
  "You are exactly one jump away from a better view.",
  "Never press the button that says not to. (You will anyway.)",
  "The best quests are the ones you start today.",
];

export const CHANTS = ["HODL!", "Diamond hands!", "WAGMI!", "gm gm gm!", "Never selling the vibes!", "To the islands!"];

export const HAT_NAMES = ["Traffic Cone", "Tiny Top Hat", "Propeller Beanie", "Banana", "Wiggly Fish", "Chef's Toque", "Duckling", "Birthday Cake", "Mini Boing Shroom", "Tiny Saucer"];
/** The Duck Hat, earned from Quackers (wear it from the Quirks sheet): the Duckling, kept. */
export const DUCK_HAT = 6;

/** The DO NOT PRESS sign, step by step (it starts over after a quiet while). */
export const DNP_STEPS = [
  { sign: "DO NOT\nPRESS", say: null },
  { sign: "PLEASE\nDON'T", say: "…" },
  { sign: "SERIOUSLY", say: "The sign was very clear." },
  { sign: "STOP\nIT", say: "Rubber ducks. Happy now?" },
  { sign: "WHY", say: "Moon gravity for 15 seconds. You did this." },
  { sign: "I'M\nTELLING", say: "You've been shrunk. Everyone can see." },
  { sign: "SELF\nDESTRUCT", say: "Self-destruct in 3… 2… 1…" },
  { sign: "OUT OF\nORDER", say: "It's broken now. Because of you. Try again later." },
];
