// How each pet moves as a companion (companion.js): every piece worn in the pet slot (models/wardrobe/manifest.json,
// slot "pet"; the element sets' pets, sendlings/elementgear.js) by its type id. Pure data; a test fails on a new pet
// piece without an entry (meta/test/pets.test.mjs).
//
// move: "fly" hovers and flies at its Sendling's shoulder (wings, a cloud, a jelly's bell, a bot's thruster);
//       "hop" bounds along the ground (a pot, a pebble, a toadstool); "walk" trots, scuttles or waddles;
//       "glide" sails along on its own puddle (the Bath Boat), and on the sea like the boat it is.
// size: about how big it stands, metres (a Sendling is 1.8 m): the piece is scaled up to it, its look and colours kept.
// perch: it sits on its Sendling's head now and then when they stand still (light, winged or floating things).
// swims: in the water it swims beside its Sendling; one that can't rides on its head instead.

const bloop = { move: "fly", size: 0.74, swims: true };
const cactus = { move: "hop", size: 0.78 };
const pebble = { move: "hop", size: 0.6 };

export const PET_KINDS = {
  35: { move: "glide", size: 1.0, swims: true }, // Sendy Bath Boat
  40: { move: "walk", size: 0.72 }, // Paper Fox Tail: a paper fox, trotting
  147: bloop, // the Bloops: little water blobs that float along
  148: bloop,
  149: bloop,
  150: bloop,
  151: bloop,
  152: bloop,
  193: cactus, // the Cactus Pots
  196: cactus,
  197: cactus,
  198: cactus,
  221: { move: "fly", size: 0.74, perch: true }, // Antenna Bot, on its thruster
  237: { move: "fly", size: 0.8, perch: true, flutter: true }, // Shifty Butterfly
  251: { move: "fly", size: 0.8, perch: true }, // Puff Cloud
  259: { move: "walk", size: 0.8 }, // Pebble Pal, scuttling on its claws
  272: { move: "hop", size: 0.7 }, // Sprout Pal
  288: pebble, // the Pebbles
  292: pebble,
  295: pebble,
  297: { move: "hop", size: 0.72 }, // Toadstool Pal
  299: { move: "fly", size: 0.74, swims: true, pulse: true }, // Baby Jelly: its bell pulses as it swims through the air
  311: { move: "walk", size: 0.78 }, // Gingerbread Pal
  312: { move: "hop", size: 0.85 }, // Snowman Pal
  324: { move: "fly", size: 0.62, perch: true }, // Bauble Pal, bobbing on its hook
  326: { move: "walk", size: 0.85, swims: true, waddle: true }, // Penguin Pal
  339: { move: "fly", size: 0.8, perch: true, bird: true }, // Parrot Pal
  464: { move: "fly", size: 0.74, perch: true }, // Disco Ball Pal, turning as it hangs in the air
  // the element sets' pets (drawn by elementgear.js at the Sendling's gear tier)
  398: { move: "fly", size: 0.62, perch: true }, // Ember Sprite
  409: { move: "walk", size: 0.7, swims: true }, // Brook Newt
  420: { move: "walk", size: 0.8 }, // Pebble Golem
  431: { move: "fly", size: 0.62, perch: true }, // Wind Wisp
  442: { move: "fly", size: 0.62, perch: true }, // Volt Mote
  453: { move: "fly", size: 0.66, perch: true, bird: true }, // Snow Owlet
};

/** A pet's kind by type id; one not in the table (a new piece) by its shape: off the ground it flies, else it hops. */
export function petKind(typeId, { floats = false } = {}) {
  return PET_KINDS[typeId] ?? (floats ? { move: "fly", size: 0.72 } : { move: "hop", size: 0.72 });
}

/** Whether it gets about in the air (flies) rather than on the ground. */
export const flies = (k) => k.move === "fly";
