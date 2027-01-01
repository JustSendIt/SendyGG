// Send Sports' markers: who you are and where the ball (the puck, the shuttle of any sport) is, readable from every camera
// (view.js draws them in every sport; the owner, 2026-12-11: in soccer no names over the players, "make the ball glow so
// you always know where the ball is", "a small indicator and circle on the ground around the player that you currently
// are", then "do the same glow on the ball and do that for all sports so users can easily see the objective object").
// - You: a bright ring on the grass round your player's feet and a small arrow over their head. Both follow the player you
//   control, the moment that changes, and keep their size on the screen however far off the camera is.
// - The ball: a glow that shows through players and the goal's net, a soft ring on the grass under it, and a thin beam
//   down to that ring while it is in the air, so a lob's landing can be read. A clean strike (soccer's meter let go in its
//   green) leaves a trail of light.
// - Your pass: a white ring, turning, round the mate it goes to now (soccer, basketball, football).
import * as THREE from "three";
import { clamp, reducedMotion as calm } from "../../helpers.js";

const YOU = "#c6f000", INK = "#0a0d06";
/** How big each sport's glow is: [at its smallest (m), by the camera's distance]; `you`: the ring and the arrow too. */
export const GLOW = {
  soccer: { at: [1.2, 0.056], you: true }, hoops: { at: [0.95, 0.056], you: true }, hockey: { at: [1, 0.054], you: true }, football: { at: [1.1, 0.05], you: true },
  volley: { at: [0.85, 0.045], you: true }, tennis: { at: [0.5, 0.036], you: true }, slugger: { at: [0.5, 0.034], you: true }, bowling: { at: [0.5, 0.05], you: false },
};
/** A square canvas as a texture. */
function drawn(size, paint) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  paint(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const flat = (map, o = {}) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, ...o });

export function createMarkers(parent, sport = "soccer", { soft = false, r: ballR = 0.11 } = {}) { // (soft: a sport's own page, where the ball itself is worth seeing: up close it glows round it, not over it)
  const look = GLOW[sport] ?? GLOW.soccer;
  const g = new THREE.Group(), geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  g.name = "sport-markers";
  // your ring: lime with a dark edge either side (it has to read on the pitch's light and dark stripes alike), filled faintly
  const ring = new THREE.Mesh(geo, flat(drawn(256, (x, n) => {
    const c = n / 2, arc = (r, w, s) => ((x.lineWidth = w), (x.strokeStyle = s), x.beginPath(), x.arc(c, c, r, 0, 7), x.stroke());
    x.fillStyle = "rgba(198, 240, 0, 0.2)";
    x.beginPath(), x.arc(c, c, 100, 0, 7), x.fill();
    arc(106, 30, "rgba(10, 13, 6, 0.75)");
    arc(106, 18, YOU);
  })));
  ring.renderOrder = 2;
  // the arrow over your head
  const arrow = new THREE.Sprite(new THREE.SpriteMaterial({ map: drawn(128, (x, n) => {
    x.lineJoin = "round";
    x.beginPath(), x.moveTo(20, 30), x.lineTo(n - 20, 30), x.lineTo(n / 2, n - 22), x.closePath();
    (x.lineWidth = 22), (x.strokeStyle = INK), x.stroke();
    (x.fillStyle = YOU), x.fill();
  }), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  arrow.center.set(0.5, 0);
  arrow.renderOrder = 9;
  // the ball's glow (a white heart in a gold halo), its ring on the grass and the beam between them
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: drawn(128, (x, n) => {
    const r = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    for (const [at, s] of [[0, "rgba(255,255,255,1)"], [0.17, "rgba(255,255,255,1)"], [0.26, "rgba(255,240,160,0.85)"], [0.5, "rgba(255,212,70,0.42)"], [1, "rgba(255,190,40,0)"]]) r.addColorStop(at, s);
    (x.fillStyle = r), x.fillRect(0, 0, n, n);
  }), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  glow.renderOrder = 8;
  const heart = glow.material.map, halo = soft ? drawn(128, (x, n) => {
    const r = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    for (const [at, s] of [[0, "rgba(255,240,160,0)"], [0.2, "rgba(255,240,160,0)"], [0.27, "rgba(255,240,170,0.7)"], [0.42, "rgba(255,212,70,0.26)"], [1, "rgba(255,190,40,0)"]]) r.addColorStop(at, s);
    (x.fillStyle = r), x.fillRect(0, 0, n, n);
  }) : null;
  const pool = new THREE.Mesh(geo, flat(drawn(128, (x, n) => {
    const r = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    for (const [at, s] of [[0, "rgba(255,232,140,0.55)"], [0.62, "rgba(255,220,100,0.16)"], [0.78, "rgba(255,240,180,0.85)"], [0.88, "rgba(255,240,180,0.85)"], [0.92, "rgba(255,240,180,0)"], [1, "rgba(255,240,180,0)"]]) r.addColorStop(at, s);
    (x.fillStyle = r), x.fillRect(0, 0, n, n);
  })));
  pool.renderOrder = 1;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: "#ffe9a0", transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
  // the mate your pass goes to now: a broken white ring, turning
  const mate = new THREE.Mesh(geo, flat(drawn(256, (x, n) => {
    const c = n / 2;
    for (const [w, s] of [[30, "rgba(10, 13, 6, 0.7)"], [17, "#f7faf4"]]) for (let i = 0; i < 4; i++) (x.lineWidth = w), (x.strokeStyle = s), x.beginPath(), x.arc(c, c, 104, i * (Math.PI / 2) + 0.2, (i + 1) * (Math.PI / 2) - 0.2), x.stroke();
  })));
  mate.renderOrder = 2;
  // a clean strike's trail: where the ball has just been, fading
  const trail = Array.from({ length: 12 }, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: glow.material.map, color: YOU, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 })));
  const past = [];
  for (const s of trail) (s.visible = false), (s.renderOrder = 7);
  g.add(ring, arrow, glow, pool, beam, mate, ...trail);
  parent.add(g);
  const at = new THREE.Vector3();
  return {
    group: g,
    /** `you` { x, y, z } your player's feet (null: watching), `tap` 0–1 just after a press; `ball` { x, y, z } the ball's middle, `floor` the ground's height under it; `to` the feet of the mate your pass goes to; `hot`: a clean strike in flight;
     *  `pitch`: a ball pitched, seen down a long lens from behind the plate or the mound (the lens: the tangent of half its angle; 0 while the pitcher still has it). */
    update(camera, t, you, tap, ball, floor = 0.06, to = null, hot = false, hidden = false, pitch = null) {
      const still = calm();
      if (!look.you) you = null;
      ring.visible = arrow.visible = Boolean(you);
      if (you) {
        const d = camera.position.distanceTo(at.set(you.x, you.y, you.z)), s = Math.max(1.5, d * 0.042) * (1 + 0.4 * tap);
        ring.position.set(you.x, you.y + 0.05, you.z);
        ring.scale.set(s, 1, s);
        arrow.scale.setScalar(Math.max(0.42, d * 0.02));
        arrow.position.set(you.x, you.y + 1.95 + (still ? 0 : Math.abs(Math.sin(t * 3.2)) * 0.12), you.z);
      }
      mate.visible = Boolean(to && you);
      if (mate.visible) {
        const s = Math.max(1.5, camera.position.distanceTo(at.set(to.x, to.y, to.z)) * 0.042);
        mate.position.set(to.x, to.y + 0.045, to.z);
        mate.scale.set(s, 1, s);
        mate.rotation.y = still ? 0 : t * 1.4;
      }
      const d = camera.position.distanceTo(at.set(ball.x, ball.y, ball.z));
      if (hot && !still) past.unshift({ x: ball.x, y: ball.y, z: ball.z }), (past.length = Math.min(past.length, trail.length));
      else if (past.length) past.pop();
      trail.forEach((s, i) => {
        const p = past[i], k = 1 - i / trail.length;
        s.visible = Boolean(p);
        if (p) s.position.set(p.x, p.y, p.z), s.scale.setScalar(Math.max(look.at[0], d * look.at[1]) * (0.35 + 0.75 * k)), (s.material.opacity = 0.75 * k);
      });
      glow.material.color.set(hot ? YOU : "#ffffff");
      glow.position.set(ball.x, ball.y, ball.z);
      glow.scale.setScalar(Math.max(look.at[0], d * look.at[1]) * (still ? 1 : 1 + 0.07 * Math.sin(t * 5)));
      if (soft) {
        // (round the ball as big as it is; from far off, where the ball is a few dots, the whole heart of light)
        // (behind somebody, a softer light through them: a halo there would ring nothing)
        const far = d > 24 || hidden;
        if (glow.material.map !== (far ? heart : halo)) (glow.material.map = far ? heart : halo), (glow.material.needsUpdate = true);
        far ? glow.scale.multiplyScalar(0.72) : glow.scale.setScalar(Math.max(ballR * 9.1, d * look.at[1] * 0.55) * (still ? 1 : 1 + 0.05 * Math.sin(t * 5))), (glow.material.opacity = d > 24 ? 0.85 : hidden ? 0.4 : 0.9), (pool.material.opacity = d > 24 ? 0.8 : 0.35);
      }
      glow.visible = pool.visible = pitch !== 0;
      if (pitch) {
        // (the ball itself, a thin light round it once it's more than a few dots: it's read all the way in)
        const big = ballR / (d * pitch) > 0.0085, map = big && halo ? halo : heart;
        if (glow.material.map !== map) (glow.material.map = map), (glow.material.needsUpdate = true);
        glow.scale.setScalar(big ? ballR * 9.1 : d * pitch * 0.048), (glow.material.opacity = big ? 0.5 : 0.85), (pool.visible = false);
      }
      const p = Math.max(look.at[0] * 1.15, d * look.at[1] * 0.82);
      pool.position.set(ball.x, floor + 0.015, ball.z);
      pool.scale.set(p, 1, p);
      beam.visible = pitch == null && ball.y - floor > (soft ? 2.3 : 0.9) && Math.hypot(camera.position.x - ball.x, camera.position.z - ball.z) > 3; // (on its own page a ball held or bounced needs none; nor one over your own head)
      beam.position.set(ball.x, floor + 0.01, ball.z);
      beam.scale.set(1 + d * 0.02, Math.max(0.01, ball.y - floor - 0.1), 1 + d * 0.02);
    },
    dispose() {
      parent.remove(g);
      halo?.dispose(), heart.dispose();
      for (const m of [ring, arrow, glow, pool, beam, mate, ...trail]) m.material.map?.dispose(), m.material.dispose();
      geo.dispose();
      beam.geometry.dispose();
    },
  };
}
