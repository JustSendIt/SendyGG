// Send Royale and the Arenas played with your own two hands, in VR: what they do to your gun (gunhands.js) told to the
// match, drawn, heard and felt. The buttons go on doing all of it: the reload button reloads by itself, and so does a
// second pull of the trigger on an empty gun.
//
//   const hands = createHandPlay({ S, meta, g3, snd, brief, net, reload, live })   live(): you're on your feet and may shoot
//   hands.ready          the gun can shoot, for all your hands have to do with it
//   hands.empty(now)     the trigger pulled on an empty gun: true, your own hands may see to it first
//   hands.skip()         a button reloads it
//   hands.dispose()
import { SEE } from "../../vr/see.js";
import * as THREE from "three";
import { GUNS } from "./arsenal.js";
import { gunRecipe } from "./gunparts.js";
import { HELD_AT } from "./guns3d.js";
import { createGunHands, spotsOf } from "./gunhands.js";

const TOLD = "send.vr.reload"; // (told once how it's done, on this device)
export function createHandPlay({ S, meta, g3, snd, brief, net, reload, live }) {
  const H = createGunHands(), { R } = H, spots = new Map(), G = { id: null, spots: null, p: new THREE.Vector3(), q: new THREE.Quaternion(), mag: 0, full: 0, reserve: 0, busy: false, can: false };
  const TURN = new THREE.Quaternion(0, 1, 0, 0), turn = new THREE.Quaternion(), now = new THREE.Vector3(), v = new THREE.Vector3();
  let at = -9, dry = -9, aimed = false, mine = false, idle = 0; // (mine: it's your hands that reload it)
  // when your hands last were on it; when it last clicked; its sights are up because both hands hold it
  let told = false;
  try { told = localStorage.getItem(TOLD) === "1"; } catch {}
  const clock = () => performance.now() / 1000, active = () => SEE.on && clock() - at < 0.3;
  const r3 = (n) => Math.round(n * 1000) / 1000;

  function grips(dt, main, off, head, gun) {
    const s = S.me.slots?.[S.me.cur], K = s && GUNS[s.id];
    at = clock();
    G.can = Boolean(K) && live() && meta.cam.aiming;
    G.id = K ? s.id : null;
    if (K) {
      if (!spots.has(s.id)) spots.set(s.id, spotsOf(K, gunRecipe(s.id)));
      (G.spots = spots.get(s.id)), (G.mag = S.mags[S.me.cur]), (G.full = K.mag), (G.reserve = S.me.ammo?.[K.ammo] ?? 0), (G.busy = S.me.reload > 0);
    }
    G.p.set(...HELD_AT).applyQuaternion(gun.q).add(gun.p), G.q.copy(gun.q).multiply(TURN);
    H.step(dt, main, off, head, G);
    if (R.dir) {
      // (steadied: it looks along your two hands)
      turn.setFromUnitVectors(now.set(0, 0, 1).applyQuaternion(G.q), R.dir);
      gun.q.premultiply(turn), gun.d.applyQuaternion(turn), gun.o.sub(gun.p).applyQuaternion(turn).add(gun.p);
    }
    const both = R.steady > 0.9;
    if (both !== aimed) (aimed = both), (S.ads = both && G.can), both && off.buzz("gun:step", 0.7);
    for (const e of R.say) {
      if (e.hit) {
        main.buzz("swing", Math.min(1.4, e.v / 4));
        v.set(0, 0, G.spots.end * 0.8).applyQuaternion(G.q).add(G.p).sub(head.p);
        net.send({ t: "blow", d: [r3(v.x), r3(v.y), r3(v.z)], v: r3(e.v) });
      } else if (e === "reload") (mine = true), net.send({ t: "reload" });
      else if (e === "drop") g3.dropMag?.(off.p, off.q);
      else if (e !== "done") {
        snd.part(e), off.buzz("gun:step", e === "in" || e === "back" ? 1.2 : 0.7);
        if (e === "in" || e === "back") main.buzz("gun:step", 0.8);
      }
      if (e === "in" && !told) { told = true; try { localStorage.setItem(TOLD, "1"); } catch {} }
    }
    if (R.state === "rack" && R.say.includes("in")) brief(K.cls === "shotgun" ? "Pump it" : "Pull the slide back");
    if (mine && R.ready && !G.busy && (idle += dt) > 0.4) mine = false;
    else if (!R.ready || G.busy) idle = 0;
    g3.byHand?.(R, off, G.spots, mine);
    return R.took || R.holds ? 2 : R.near || mine ? 1 : 0;
  }
  SEE.grips = grips;
  return {
    R,
    G, // (what they have hold of)
    get ready() { return !active() || R.ready; },
    empty(t) {
      if (!active()) return false;
      if (t - dry < 4) return (dry = -9), false; // (pulled again: it reloads by itself)
      dry = t;
      const L = G.spots?.loose;
      if (!told || Math.random() < 0.3) brief(L ? `Grab a ${G.spots.what} off your belt, or pull the trigger again` : "Pull the magazine out, or pull the trigger again", 3500);
      return true;
    },
    skip: () => ((mine = false), H.skip()),
    dispose() {
      if (SEE.grips === grips) SEE.grips = null;
      g3.byHand?.(null);
    },
  };
}
