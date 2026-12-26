// Send Climbing's camera: off your shoulder and a little under you, looking up the rock you're about to climb and out along
// it at the country beyond, so up on the screen is up the wall. It lags a leap, drops with a fall, shakes when something
// hits you; stop for a breath and it swings out and up to show how far down it is. Over the top it comes round you to the
// view. Drag (or the pad's right stick) looks about; let go and it comes back. It's never inside the rock.
import * as THREE from "three";
import { pin, smooth01 } from "../helpers.js";

export const CAM = { dist: 6.4, tall: 8.2, side: 0.64, pitch: -0.06, ahead: 1.25, fov: 60, tallFov: 66, rest: 1.6 };

export function createClimbCam(camera) {
  const at = new THREE.Vector3(), aim = new THREE.Vector3(), want = new THREE.Vector3(), look = new THREE.Vector3();
  let set = false, kick = 0, fov = CAM.fov, rest = 0, lead = 0, roll = 0, to = 0, sd = 1;
  const drag = { x: 0, y: 0, on: false, t: 9 };
  const lens = (to, dt, k = 4) => {
    fov += (to - fov) * Math.min(1, dt * k);
    if (Math.abs(camera.fov - fov) > 0.05) (camera.fov = fov), camera.updateProjectionMatrix();
  };
  const put = (t, reduced) => {
    const s = reduced ? 0 : kick * kick * 0.22;
    camera.position.set(at.x + s * Math.sin(t * 51), at.y + s * Math.sin(t * 63 + 1), at.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(aim);
    if (roll) camera.rotateZ(roll);
  };
  return {
    drag,
    get at() {
      return at;
    },
    reset: () => ((set = false), (rest = 0), (to = 0)),
    shake: (k) => (kick = Math.min(1, kick + k)),
    /**
     * On the wall. f: the climber's state; wall: its shape; side: +1 the camera to your right, −1 your left, when you start
     * in the middle. Else it's on the wall's inner side of you, so it looks out past the edge you're nearest at the country
     * beyond; climb well across to the other half and it comes round, slowly.
     */
    climb(dt, t, { f, wall, side = 1, aspect = 1.6, reduced = false, live = true }) {
      const tall = aspect < 0.8, half = wall.half, over = Math.abs(f.a) > half * (to ? 0.34 : 0.06), air = f.phase === "leap" || f.phase === "fall" || f.phase === "hang";
      if (!to || (over && f.phase === "on" && !drag.on)) to = over ? -Math.sign(f.a) || side : to || side;
      sd = set ? sd + pin(to - sd, -dt * 0.9, dt * 0.9) : to;
      side = Math.sin(sd * Math.PI / 2);
      rest = live && f.phase === "on" && Math.hypot(f.va, f.vy) < 0.2 ? rest + dt : Math.max(0, rest - dt * 4);
      const idle = reduced ? 0 : smooth01(pin((rest - CAM.rest) / 2.2, 0, 1));
      if (!drag.on) (drag.t += dt), drag.t > 0.7 && ((drag.x *= Math.exp(-dt * 3)), (drag.y *= Math.exp(-dt * 3)));
      lead += (pin(f.vy, -4, 5) * 0.16 - lead) * Math.min(1, dt * 3);
      const y = f.y, zr = wall.out(f.a, pin(y, 0, wall.H - 0.5)), d = (tall ? CAM.tall : CAM.dist) * (1 + 0.26 * idle);
      const yaw = pin(side * (CAM.side * (tall ? 0.6 : 1) + 0.3 * idle) + drag.x, -1.25, 1.25), pitch = pin(CAM.pitch + 0.62 * idle + drag.y, -0.9, 1.15);
      const cp = Math.cos(pitch);
      want.set(f.a + Math.sin(yaw) * cp * d, y + 0.35 + Math.sin(pitch) * d, zr + 0.4 + Math.cos(yaw) * cp * d);
      want.x = pin(want.x, -half + 0.6, half - 0.6); // (inside the wall's own width: the country beside it can stand out further)
      want.y = Math.max(want.y, 0.7);
      // out of the rock, all the way from you to it
      let room = -99;
      for (let k = 0.25; k <= 1.01; k += 0.25) room = Math.max(room, wall.out(pin(f.a + (want.x - f.a) * k, -half, half), pin(y + (want.y - y) * k, 0, wall.H)));
      want.z = Math.max(want.z, room + 1.6);
      look.set(f.a - side * 0.35 * (tall ? 0.4 : 1) * (1 - idle), y + CAM.ahead * (1 - 1.2 * idle) + lead + (tall ? 0.15 : 0), zr + 0.3);
      look.y = Math.max(look.y, Math.min(1.9, wall.H));
      if (!set) at.copy(want), aim.copy(look), (set = true);
      const k = 1 - Math.exp(-dt * (air ? 5 : idle > 0.01 ? 2.2 : 6.5));
      at.lerp(want, k);
      aim.lerp(look, 1 - Math.exp(-dt * 7.5));
      kick = Math.max(0, kick - dt * 2.4);
      roll += ((reduced ? 0 : pin(f.va, -3, 3) * -0.008) - roll) * Math.min(1, dt * 4);
      put(t, reduced);
      lens((tall ? CAM.tallFov : CAM.fov) + (reduced ? 0 : (f.phase === "leap" ? 6 : f.phase === "fall" ? 9 : 0) + 4 * (f.flow ?? 0)), dt);
    },
    /** Up: round from in front of you to over your shoulder, out at the view. at0: where you stand; s: s since the top. */
    top(dt, t, { at: p, s, side = 1, aspect = 1.6, reduced = false }) {
      const tall = aspect < 0.8, u = reduced ? (s > 3 ? 1 : 0) : smooth01(pin((s - 2.6) / 5.5, 0, 1)), yaw = side * (0.55 + 2.05 * u) + drag.x, d = (tall ? 7.4 : 5.6) + 1.4 * u;
      if (!drag.on) (drag.t += dt), drag.t > 0.7 && (drag.x *= Math.exp(-dt * 3));
      want.set(p.x + Math.sin(yaw) * d, p.y + 1.9 + 1.5 * u, p.z + Math.cos(yaw) * d);
      look.set(p.x, p.y + 1.35, p.z);
      if (!set) at.copy(want), aim.copy(look), (set = true);
      at.lerp(want, 1 - Math.exp(-dt * 2.6)), aim.lerp(look, 1 - Math.exp(-dt * 3.4));
      kick = Math.max(0, kick - dt * 2.4), (roll = 0);
      put(t, reduced);
      lens(tall ? 64 : 58, dt, 2);
    },
    /** Nobody to follow: the whole wall, from where the crowd stands, drifting. */
    wide(dt, t, { wall, aspect = 1.6, reduced = false }) {
      const k = reduced ? 0 : Math.sin(t * 0.08), tall = aspect < 0.8, z = wall.out(0, 6) + (tall ? 22 : 17);
      at.set(6 + 3 * k, 3.4, z), aim.set(-1, 9 + 2 * k, wall.out(0, 9));
      set = false, kick = 0, roll = 0;
      put(t, true);
      lens(tall ? 74 : 60, dt, 99);
    },
  };
}
