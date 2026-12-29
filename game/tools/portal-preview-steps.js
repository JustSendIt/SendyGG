// playtest.mjs --script for tools/portal-previews.mjs: on each page a portal opens, the picture of where you arrive
// (portal-dest.js PAGE_DEST and its warps), as you'll see it on arriving, the HUD hidden: shot("<key>.webp").
const page = location.pathname.replace(/^\//, "").split("/")[0];
const guest = [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent));
if (guest) guest.click(), await sleep(2500);
const shots = [];
const hide = () => {
  document.querySelector(".dlg-skip")?.click(); // (Sendy's welcome, on an account's first visit)
  for (const b of document.querySelectorAll(".cit-card .cit-go")) b.click(); // (the Sendlands' welcome)
  document.documentElement.classList.add("ui-off");
  for (const s of document.querySelectorAll(".meta-layer > :not(.meta-labels), #toast-zone, .portal-card")) s.style.visibility = "hidden";
};
const snap = async (key, settle = 4500) => {
  hide();
  await sleep(settle);
  hide();
  await sleep(600);
  await shot(`${key}.webp`);
  shots.push(key);
};
// (a page of its own, not a 3D world: Send Golf, Worlds, each sport's lobby)
if (["golf", "worlds", "soccer", "football", "baseball", "basketball", "hockey", "tennis", "volleyball", "bowling"].includes(page)) {
  await sleep(9000);
  await snap(`page-${page}`, 500);
  return { page, shots };
}
if (!(await until(() => window.meta && window.meta.player && window.meta.layout && window.meta.stats, 240000))) return { page, noWorld: true };
const W = window.meta;
await sleep(6000);
if (page === "world" || page === "playground") {
  const world = page === "world" ? "universe" : "playground";
  await W.warp({ launchpad: true }, { instant: true });
  await snap(world === "universe" ? "universe-deck" : "playground-launchpad");
  const regions = world === "universe" ? W.layout.districts.map((d) => d.id) : W.layout.launchpad.rings.map((r) => r.region);
  for (const r of regions) {
    if (!W.layout.arrivals[r]) continue;
    await W.warp({ region: r }, { instant: true });
    await snap(`${world}-${r}`);
  }
  // the launch pad's Sendy Universe card: the Crystal Palace from the air, over the Flower of Life (launch.js)
  if (world === "universe") {
    const [cx, cz] = W.layout.center;
    W.player.place(cx, 1, cz + 75, 0);
    const draw = W.engine.render;
    W.engine.render = (dt) => {
      if (W.scene.fog) W.scene.fog.density = 0.0006;
      W.camera.position.set(cx + 62, 70, cz + 128);
      W.camera.lookAt(cx, 34, cz);
      W.camera.updateMatrixWorld(true);
      return draw(dt);
    };
    await snap("page-world", 9000);
    W.engine.render = draw;
  }
  return { page, shots };
}
// a land or a World Kit world: where it starts you
const s = W.layout.launchpad.spawn;
W.player.place(s.x, (s.y ?? 0) + 0.6, s.z, s.ry ?? 0);
W.cam.snap(W.player);
if (s.view) W.cam.face(s.view.yaw, s.view.pitch, s.view.dist);
await snap(`page-${page}`, 6000);
return { page, shots };
