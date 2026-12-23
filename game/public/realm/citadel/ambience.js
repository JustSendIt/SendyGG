// The Sendlands' life between the fights (SPEC.md "Ambience"): each region's music mood (the game's zen garden
// score, if the page can reach it), birds overhead (bats where it's dark), critters at your feet, fireflies in
// the wood and the mire, and caravans travelling the gate roads. Each is one instanced mesh or one small group.
//
//   const a = createAmbience({ THREE, scene, PHONE, A, MATS, Batch, groundAt, walkable });   (groundAt, walkable: the land's ground)
//   a.update(dt, t, region, P)     once a frame
import * as G from './geo.js';
import { figure } from './kit.js';

// the zen score's moods (js/engine/audio/zen-score.js) for each region, and its calm level (combat heat comes from the
// fighting itself, through world3d/sfx.js)
const MOOD = {
  citadel: ['castle', 0.15], whisperwood: ['bamboo', 0.1], lakes: ['lake', 0.1], meadows: ['meadow', 0.1], hashrock: ['stone', 0.25],
  gorge: ['dojo', 0.35], ruins: ['ruins', 0.25], dunes: ['dunes', 0.2], spires: ['stone', 0.35], peaks: ['peaks', 0.4], mire: ['mire', 0.35], reef: ['reef', 0.3], void: ['void', 0.5],
};
const FLYER = { // what flies overhead: colour, size, height (bats flap faster)
  citadel: ['#fff4dc', 1, 16], whisperwood: ['#3a6a4a', 0.9, 13], lakes: ['#ffffff', 1.1, 12], meadows: ['#ffd23a', 0.9, 14], hashrock: ['#9fe0ff', 1, 18],
  gorge: ['#5a3a2a', 1.6, 24], ruins: ['#2a1a2a', 0.8, 10, true], dunes: ['#c8a060', 1.4, 26], spires: ['#5affc8', 1, 20], peaks: ['#3a2a30', 1.7, 28],
  mire: ['#1a1a14', 0.8, 9, true], reef: ['#ffffff', 1.2, 14], void: ['#c06aff', 0.9, 16, true],
};
const CRITTER = { // what scurries: colour and ears (rabbit-ish), or a low shell (crab-ish)
  whisperwood: ['#c88a5a', 'ears'], lakes: ['#5ab84a', 'frog'], meadows: ['#f4ecdc', 'ears'], hashrock: ['#8a80c0', 'shell'], gorge: ['#c8683a', 'shell'],
  ruins: ['#8a7e94', 'ears'], dunes: ['#e0b070', 'shell'], spires: ['#5ab4ff', 'frog'], peaks: ['#4a4048', 'shell'], mire: ['#6a8a3a', 'frog'], reef: ['#ff6a4a', 'shell'], void: ['#b45aff', 'frog'],
};

export function createAmbience({ THREE, scene, PHONE, A, MATS, Batch, K = null, groundAt = () => 0, walkable = () => true }) {
  const made = (name) => K?.plain(name)[0][1], skin = (name) => K?.plain(name).map(([m, g]) => [MATS[m] ?? m, g]); // (K: the land's own builds, js/meta/land/wild-life.js)
  const walk = walkable;
  let Music = null;
  import('/js/engine/music.js').then((m) => { Music = m.Music; }).catch(() => {});
  const geoOf = (fn) => { const b = new Batch(); b.at(0, 0); fn(b); return { toon: b.geometry('toon'), glow: b.geometry('glow') }; };
  // birds: a body and two wings; the wings beat by squashing the instance
  const BIRDS = PHONE ? 8 : 14;
  const bird = geoOf((b) => { b.put('toon', 'sph', '#ffffff', 0, 0, 0, 0.14, 0.1, 0.3); for (const s of [-1, 1]) b.put('toon', 'box', '#ffffff', s * 0.38, 0, 0, 0.7, 0.03, 0.22, 0, 0, s * 0.25); });
  const birds = new THREE.InstancedMesh(made('bird') ?? bird.toon, MATS.toon, BIRDS);
  birds.frustumCulled = false; birds.castShadow = false;
  scene.add(birds);
  const flock = Array.from({ length: BIRDS }, (_, i) => ({ a: (i / BIRDS) * Math.PI * 2, r: 8 + (i % 5) * 2.2, y: (i % 3) * 1.4, sp: 0.25 + (i % 4) * 0.06, ph: i * 1.7 }));
  // critters: a little body and ears, or a shell
  const CRIT = PHONE ? 6 : 12;
  const crit = geoOf((b) => { b.put('toon', 'sph', '#ffffff', 0, 0.16, 0, 0.18, 0.15, 0.22); b.put('toon', 'sph', '#ffffff', 0, 0.28, 0.16, 0.11); for (const s of [-1, 1]) b.put('toon', 'cone6', '#ffffff', s * 0.05, 0.42, 0.13, 0.035, 0.16, 0.035); b.put('toon', 'sph', '#1a0a20', 0.05, 0.31, 0.25, 0.022); b.put('toon', 'sph', '#1a0a20', -0.05, 0.31, 0.25, 0.022); });
  const critters = new THREE.InstancedMesh(crit.toon, MATS.toon, CRIT), KIND = { ears: made('hare'), frog: made('frog'), shell: made('crab') };
  critters.frustumCulled = false;
  scene.add(critters);
  const pack = Array.from({ length: CRIT }, (_, i) => ({ x: 0, z: 0, tx: 0, tz: 0, hop: 0, wait: i * 0.4, on: false }));
  // fireflies: glowing points near the ground
  const FLIES = PHONE ? 40 : 90, fpos = new Float32Array(FLIES * 3);
  const flyGeo = new THREE.BufferGeometry(); flyGeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  const spark = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(0.25, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
  const flyMat = new THREE.PointsMaterial({ map: spark, color: '#c8ff6a', size: 0.3, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const flies = new THREE.Points(flyGeo, flyMat);
  flies.frustumCulled = false;
  scene.add(flies);
  const flySeed = Array.from({ length: FLIES }, () => [Math.random() * 40 - 20, Math.random() * 40 - 20, Math.random() * 6]);
  // caravans on the gate roads: a cart, two pack beasts and a driver, out to the rim and back
  const caravans = G.ROADS.filter((r) => r.pts).slice(0, PHONE ? 2 : 4).map((road, i) => {
    const g = new THREE.Group(), b = new Batch();
    if (K) {
      const add = (parts, x, y, z, ry) => parts.map(([m, geo]) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; g.add(o); return o; });
      add(skin('cart'), 0, 0, 0, -Math.PI / 2);
      const wheels = K.WHEELS.flatMap(([x, r], k) => [-1, 1].map((s) => [add(skin(`wheel:${k}`), s * 1.11, r, x, -Math.PI / 2), r])), legs = [];
      for (const s of [-1, 1]) { add(skin('pony'), s * 0.62, 0, 3.5, 0); for (const [x, z, ph] of [[-1, 0.42, 0], [1, 0.42, 1], [-1, -0.5, 1], [1, -0.5, 0]]) legs.push([add(skin('leg'), s * 0.62 + x * 0.17, 0.92, 3.5 + z, 0)[0], ph * Math.PI + (s > 0 ? 0.7 : 0)]); }
      b.at(0, 1.86, 0, 0.62, 1.36); figure(b, ['#8ad43a', '#2ad0ff', '#ffd23a', '#f4f6f0'][i], { hood: true }); b.flush(g, MATS);
      return track(road, i, { g, wheels, legs, roll: 0 });
    }
    b.at(0, 0, 0, 1.6); // (the Universe's size: a cart a Sendling could ride on)
    b.put('toon', 'box', '#b0703e', 0, 0.7, -1.0, 1.3, 0.6, 1.8); b.put('toon', 'half', ['#f4f6f0', '#2ad0ff', '#ffd23a', '#8ad43a'][i], 0, 1.0, -1.0, 0.7, 0.8, 1.0);
    for (const s of [-1, 1]) for (const z of [-1.6, -0.4]) b.put('toon', 'cyl', '#5a3a22', s * 0.68, 0.32, z, 0.32, 0.08, 0.32, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) { b.put('toon', 'sph', '#e8dcc8', s * 0.35, 0.55, 0.9, 0.3, 0.28, 0.45); b.put('toon', 'sph', '#e8dcc8', s * 0.35, 0.78, 1.32, 0.16); for (const z of [0.7, 1.1]) b.put('toon', 'cyl6', '#a89880', s * 0.35, 0.18, z, 0.05, 0.36, 0.05); }
    b.put('toon', 'cyl', '#5a3a7a', 0, 1.2, 0.0, 0.18, 0.5, 0.16); b.put('toon', 'sph', '#9ee81f', 0, 1.6, 0.0, 0.18);
    b.put('glow', 'sph', '#ffd23a', 0.7, 1.5, -0.2, 0.08);
    b.flush(g, MATS);
    return track(road, i, { g });
  });
  function track(road, i, cv) {
    scene.add(cv.g);
    const pts = road.pts.slice(1), lens = pts.slice(1).map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1])), total = lens.reduce((a, c) => a + c, 0);
    return { ...cv, pts, lens, total, s: (i * 0.29) % 1 * total, dir: i % 2 ? 1 : -1 };
  }
  const at = (cv, s) => { let k = 0; while (k < cv.lens.length - 1 && s > cv.lens[k]) { s -= cv.lens[k]; k++; } const t = Math.min(1, s / cv.lens[k]), a = cv.pts[k], b = cv.pts[k + 1]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[0] - a[0], b[1] - a[1])]; };

  const M4 = new THREE.Matrix4(), Qn = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  let region = null, mood = null;
  function update(dt, t, r, P) {
    if (Music) { // the region's mood (the 🔊's music switch and mute all gate the score itself)
      const [theme, intensity] = MOOD[r] || MOOD.citadel;
      if (mood !== theme) { mood = theme; try { Music.play(theme, { intensity, place: r }); } catch (e) {} }
      else if (r !== region) { try { Music.setIntensity(intensity); } catch (e) {} }
    }
    if (r !== region) {
      region = r;
      const [fc] = FLYER[r] || FLYER.citadel;
      for (let i = 0; i < BIRDS; i++) birds.setColorAt(i, C.set(fc));
      birds.instanceColor.needsUpdate = true;
      const cc = CRITTER[r];
      critters.visible = !!cc;
      if (cc) { for (let i = 0; i < CRIT; i++) critters.setColorAt(i, C.set(cc[0])); critters.instanceColor.needsUpdate = true; critters.geometry = KIND[cc[1]] ?? crit.toon; for (const c of pack) c.on = false; }
    }
    // the flock circles over you, a little ahead
    const [, size, hgt, bat] = FLYER[r] || FLYER.citadel;
    for (let i = 0; i < BIRDS; i++) {
      const f = flock[i], a = f.a + t * f.sp * (bat ? 1.8 : 1), flap = Math.abs(Math.sin(t * (bat ? 16 : 7) + f.ph));
      const bx = P.x + Math.cos(a) * f.r + Math.sin(t * 0.1) * 6, bz = P.z + Math.sin(a) * f.r;
      V.set(bx, groundAt(bx, bz) + hgt + f.y + Math.sin(t + f.ph) * 0.6, bz);
      birds.setMatrixAt(i, M4.compose(V, Qn.setFromEuler(E.set(0, -a, 0)), S.set(size, size * (0.4 + flap), size)));
    }
    birds.instanceMatrix.needsUpdate = true;
    // critters hop about a spot near you, and bolt when you come close
    if (critters.visible) {
      for (let i = 0; i < CRIT; i++) {
        const c = pack[i];
        if (!c.on || Math.hypot(c.x - P.x, c.z - P.z) > 30) {
          const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 14, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
          if (walk(x, z) && !G.isSafe(x, z)) Object.assign(c, { x, z, tx: x, tz: z, on: true, wait: Math.random() * 2 });
          else { critters.setMatrixAt(i, M4.makeScale(0, 0, 0)); continue; }
        }
        const near = Math.hypot(c.x - P.x, c.z - P.z) < 3.5;
        c.wait -= dt;
        if (c.wait <= 0 || near) {
          const a = near ? Math.atan2(c.z - P.z, c.x - P.x) + (Math.random() - 0.5) : Math.random() * Math.PI * 2, d = near ? 3 : 1 + Math.random() * 2;
          const tx = c.x + Math.cos(a) * d, tz = c.z + Math.sin(a) * d;
          if (walk(tx, tz) && !G.isSafe(tx, tz)) { c.tx = tx; c.tz = tz; }
          c.wait = near ? 0.25 : 0.8 + Math.random() * 2.5;
        }
        const dx = c.tx - c.x, dz = c.tz - c.z, dd = Math.hypot(dx, dz), sp = near ? 6 : 2.4;
        if (dd > 0.05) { const st = Math.min(dd, sp * dt); c.x += (dx / dd) * st; c.z += (dz / dd) * st; c.hop += dt * (near ? 14 : 9); c.ry = Math.atan2(dx, dz); }
        V.set(c.x, groundAt(c.x, c.z) + (dd > 0.05 ? Math.abs(Math.sin(c.hop)) * 0.25 : 0), c.z);
        critters.setMatrixAt(i, M4.compose(V, Qn.setFromEuler(E.set(0, c.ry || 0, 0)), S.set(1, 1, 1)));
      }
      critters.instanceMatrix.needsUpdate = true;
    }
    // fireflies in the wood and the mire (and anywhere at night, faintly)
    const wantFlies = r === 'whisperwood' || r === 'mire' ? 1 : r === 'meadows' || r === 'lakes' ? 0.35 : 0;
    flyMat.opacity += (wantFlies * (0.65 + Math.sin(t * 3) * 0.25) - flyMat.opacity) * (1 - Math.exp(-dt * 2));
    flies.visible = flyMat.opacity > 0.02;
    if (flies.visible) {
      for (let i = 0; i < FLIES; i++) {
        const [ox, oz, ph] = flySeed[i];
        const fx = P.x + ox + Math.sin(t * 0.5 + ph) * 2, fz = P.z + oz + Math.cos(t * 0.4 + ph) * 2;
        fpos[i * 3] = fx; fpos[i * 3 + 1] = groundAt(fx, fz) + 0.5 + Math.abs(Math.sin(t * 0.7 + ph * 3)) * 1.8; fpos[i * 3 + 2] = fz;
      }
      flyGeo.attributes.position.needsUpdate = true;
    }
    // caravans roll on (and turn back at the rim)
    for (const cv of caravans) {
      cv.s += cv.dir * dt * 3.4;
      if (cv.s > cv.total) { cv.s = cv.total; cv.dir = -1; } else if (cv.s < 0) { cv.s = 0; cv.dir = 1; }
      const [x, z, a] = at(cv, cv.s);
      const cx = x + Math.cos(a) * 2.4 * cv.dir, cz = z - Math.sin(a) * 2.4 * cv.dir;
      cv.g.position.set(cx, groundAt(cx, cz), cz);
      cv.g.rotation.y = cv.dir > 0 ? a : a + Math.PI;
      cv.g.visible = Math.hypot(x - P.x, z - P.z) < 600;
      if (cv.wheels && cv.g.visible) { // the wheels turn with the road, the ponies walk, the cart rides the slope
        cv.roll += dt * 3.4;
        const fx = Math.sin(cv.g.rotation.y), fz = Math.cos(cv.g.rotation.y);
        cv.g.rotation.order = 'YXZ'; cv.g.rotation.x = Math.atan2(groundAt(cx - fx * 2, cz - fz * 2) - groundAt(cx + fx * 4, cz + fz * 4), 6);
        for (const [parts, r] of cv.wheels) for (const o of parts) o.rotation.z = -cv.roll / r;
        for (const [o, ph] of cv.legs) o.rotation.x = Math.sin(cv.roll * 2.3 + ph) * 0.42;
      }
    }
  }
  return { update };
}
