// Your own bike in Sendy's Shredlands (UNIVERSE.md §4), as a rule (pure: bike/index.js and the tests share it): when it
// goes on by itself.
//
// On the hill (resort.js M.bikeHillAt: the start, the grass at the foot of the hill by the lifts, and everything up from
// it: the trails, the lifts' tops, the slopes), on foot on the ground with nothing else on, you're on your bike: walked
// up to it, warped to a trail's or a lift's top, reloaded there, your skis coming off where the snow ends, the first
// load. Never on the plaza, the Sky Dock or a deck, nor the flat grass round the plaza, nor any snow. Thrown off yours
// (a crash), you're back on it a moment later, where it lies. Step off anything on the hill (E off yours, off a rack's
// bike, a motorbike, an ATV) and you walk till you've left the hill and come back.
//
//   const st = ownState();
//   ownStep(st, at, dt)   → "mount" (it's under you) or null, once a frame on foot or on some other ride (never while
//                           you ride yours)
//   at: { hill, summer, plaza, foot, ride }: on the hill; on a summer area's ground; on its plaza; on foot on the ground
//       (nothing else on: no ride, lift, skis, flight or swim; not on a roof or a deck); on some other ride
//   st.walk    stepped off on the hill: no bike till you've left it
//   st.down    s left of a crash's moment on the ground (OWN.up)
//   st.back    thrown off yours: back on it when `down` runs out
export const OWN = { up: 1.2 };
export const ownState = () => ({ walk: false, down: 0, back: false });

export function ownStep(st, at, dt) {
  st.down = Math.max(0, st.down - dt);
  if (!at.hill) st.walk = false;
  else if (at.ride) st.walk = true;
  if (!(at.summer && !at.plaza)) st.back = false;
  if (!at.foot || st.down > 0) return null;
  if (st.back) return (st.back = false), "mount";
  return at.hill && !st.walk ? "mount" : null;
}
