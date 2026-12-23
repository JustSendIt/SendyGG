// A double-tap: two fresh presses of one input close together. Sendy's Universe (controls.js: W W nitro, A A and D D
// the dodges) and the realm engine (realm/world3d/main.js: the same) both use it.
//
//   const tap = doubler();     one per input
//   tap(on, at)                every change of the input (on: held now; at: the event's own time stamp, s);
//                              true on the second fresh press within DOUBLE_TAP s. A press held down is one press (key
//                              repeats never count), and a third press starts a new pair.
//   tap.forget()               the next press starts a pair (the other side was pressed in between: A D A is no dodge)
//
// The taps are timed by their own stamps, never by when a busy frame got to them. It imports nothing (the Node tests).
export const DOUBLE_TAP = 0.3; // s

export function doubler(window = DOUBLE_TAP) {
  let was = false, last = -Infinity;
  const tap = (on, at) => {
    if (on === was) return false;
    was = on;
    if (!on) return false;
    if (at - last <= window) {
      last = -Infinity; // a third press starts a new pair
      return true;
    }
    last = at;
    return false;
  };
  tap.forget = () => (last = -Infinity);
  return tap;
}
