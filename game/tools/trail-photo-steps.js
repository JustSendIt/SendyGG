// playtest.mjs steps that photograph every trail (js/meta/social/trails.js: Season Hall's and the wardrobe's) behind a
// real Sendling in motion: one
// picture per trail, "trail-<key>", of four panels side by side: walking, running and flying by day, and running at
// night, each after a few seconds of the trail's own update at 60 frames a second (stepped here, so a throttled or
// headless page draws the same picture). The item's icon sits in the corner. Run it on any page with the import map:
//   node game/tools/playtest.mjs --url <origin>/ --script game/tools/trail-photo-steps.js --shots <dir> \
//     --width 1600 --height 360
// window.TRAIL_KEYS (an --init script) limits it to some keys; window.TRAIL_STATS = true adds the pool's counts.
await until(() => document.readyState === "complete", 30000);
const THREE = await import("three");
const { createAvatar } = await import("/js/meta/avatar.js");
const T = await import("/js/meta/social/trails.js");
const cat = { ...(await (await fetch("/meta/seasons/1.json")).json()).items, ...(await (await fetch("/meta/seasons/2.json")).json()).items };
const man = await (await fetch("/models/wardrobe/manifest.json")).json();
const trails = [
  ...Object.values(cat).filter((e) => e.slot === "trail"),
  // the wardrobe's trail pieces (a map find: the Falling Leaves), richer by tier as sendlings/data.js wardrobeTrailOf has it
  ...Object.entries(man.items).filter(([, it]) => it.slot === "trail").map(([id, it]) => ({ key: it.trail, name: it.name, week: 1 + 3 * it.tier, icon: it.icon, wardrobe: Number(id) })),
];
const keys = window.TRAIL_KEYS ?? trails.map((e) => e.key);

const PW = Math.floor(innerWidth / 4), PH = innerHeight;
const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
const label = document.createElement("div");
label.style.cssText = "position:fixed;left:8px;top:8px;z-index:100000;display:flex;gap:8px;align-items:center;font:700 15px system-ui;color:#0b1408;background:#f4f6f0e0;padding:4px 10px 4px 4px;border-radius:10px";
const icon = document.createElement("img");
icon.style.cssText = "width:48px;height:48px";
const name = document.createElement("span");
label.append(icon, name);
const tags = ["walk", "run", "fly", "night run"].map((t, i) => {
  const d = document.createElement("div");
  d.textContent = t;
  d.style.cssText = `position:fixed;left:${i * PW + PW - 90}px;top:8px;width:80px;text-align:right;z-index:100000;font:600 13px system-ui;color:#fff;text-shadow:0 1px 2px #000`;
  return d;
});
document.body.append(canvas, label, ...tags);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(1);
r.setSize(innerWidth, innerHeight, false);
r.outputColorSpace = THREE.SRGBColorSpace;
r.toneMapping = THREE.NeutralToneMapping;
r.setScissorTest(true);

const PANELS = [
  { speed: 3, night: false, fly: false },
  { speed: 7.5, night: false, fly: false },
  { speed: 12, night: false, fly: true },
  { speed: 7.5, night: true, fly: false },
];
/** One panel's stage: sky, ground with a grid, a Sendling and its own trail pool. */
function stage(p) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(p.night ? "#0b1030" : "#9fd3ff");
  scene.fog = new THREE.Fog(scene.background, 30, 90);
  scene.add(new THREE.HemisphereLight(p.night ? "#5a6aa8" : "#ffffff", p.night ? "#141a12" : "#5d7a45", p.night ? 0.7 : 1.6));
  const sun = new THREE.DirectionalLight(p.night ? "#b8c8ff" : "#fff3dd", p.night ? 0.6 : 2.2);
  sun.position.set(-4, 9, 6);
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: p.night ? "#24361f" : "#7fb35a", roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const grid = new THREE.GridHelper(400, 200, p.night ? "#3b5a2f" : "#6a9a49", p.night ? "#3b5a2f" : "#6a9a49");
  grid.position.y = 0.005;
  scene.add(grid);
  const av = createAvatar({ colors: { primary: "#9ee81f", secondary: "#c6ff5e", accent: "#111410" }, shadows: false });
  scene.add(av.root);
  const tr = T.createTrails(scene, { meta: { daynight: { state: { day: p.night ? 0 : 1 } } } }); // (matte bits lit as by day or night)
  const cam = new THREE.PerspectiveCamera(50, PW / PH, 0.1, 200);
  return { scene, av, tr, cam, p };
}
const stages = PANELS.map(stage);
await Promise.all(stages.map((s) => s.av.ready));

const out = {};
for (const key of keys) {
  const e = trails.find((x) => x.key === key) ?? { key, week: 1, name: key };
  icon.src = `/${e.icon ?? `img/meta/items/${key}.png`}`;
  await icon.decode().catch(() => {}); // (this trail's icon in the picture, not the last one's)
  name.textContent = e.wardrobe ? `${e.name}  (wardrobe #${e.wardrobe})` : `${e.name}  (S${e.season ?? Math.floor(Number(Object.keys(cat).find((k) => cat[k] === e)) / 65536)} wk ${e.week})`;
  const stats = [];
  for (const [i, s] of stages.entries()) {
    const { av, tr, cam, p } = s;
    const y = p.fly ? 4 : 0, yaw = Math.PI / 2; // heading +x
    av.root.position.set(0, y, 0);
    av.root.rotation.y = yaw;
    const motion = { speed: p.speed, run: p.speed > 6, grounded: !p.fly, vy: 0, fly: p.fly, float: false, swim: 0 };
    tr.drop("s");
    tr.clear?.();
    tr.follow("s", av.root, () => yaw, () => motion);
    tr.set("s", { key, week: e.week });
    const dt = 1 / 60, px = PH / (2 * Math.tan((cam.fov * Math.PI) / 360));
    for (let f = 0; f < 200; f++) {
      const t = f * dt;
      av.root.position.x += p.speed * dt;
      av.setMotion(motion);
      av.update(dt, t);
      cam.position.set(av.root.position.x - 3.2, y + 3.4, 7.4);
      cam.lookAt(av.root.position.x - 2.4, y + 0.5, 0);
      tr.update(dt, t, cam, px, false);
    }
    r.setViewport(i * PW, 0, PW, PH);
    r.setScissor(i * PW, 0, PW, PH);
    r.render(s.scene, cam);
    stats.push(tr.live);
  }
  await shot(`trail-${key}`);
  out[key] = stats;
}
return window.TRAIL_STATS ? out : { shots: keys.length };
