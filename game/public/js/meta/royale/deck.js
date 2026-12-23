// Open ground as the Send Sky Circuit's car physics reads a track (circuit/physics.js stepCar's T.deckAt): all of it
// deck, no barriers (i -1: walls() never runs), the ground's own slope as its grade and bank in a fixed frame (+z along,
// -x across), so a car rolls down a hill and leans on a side slope as on the Circuit's banked deck. Royale's cars (car.js).
//
//   const T = openDeck(groundAt)   T.deckAt(x, z, hint, out) → { on: "deck", y, grade, bank, fx, fz, rx, rz, i: -1, … }
const STEP = 1.5; // m either side, for the slope

export function openDeck(groundAt) {
  const D = {};
  return {
    half: 1e9,
    apron: null,
    deckAt(x, z, hint = -1, out = D) {
      const y = groundAt(x, z);
      const gz = (groundAt(x, z + STEP) - groundAt(x, z - STEP)) / (2 * STEP), gx = (groundAt(x + STEP, z) - groundAt(x - STEP, z)) / (2 * STEP);
      return Object.assign(out, { on: "deck", y, i: -1, s: 0, off: 0, yaw: 0, grade: Number.isFinite(gz) ? gz : 0, bank: Number.isFinite(gx) ? Math.atan(-gx) : 0, fx: 0, fz: 1, rx: -1, rz: 0 });
    },
  };
}
