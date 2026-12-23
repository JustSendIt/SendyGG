// Playtest steps for travel between Sendy's Universe and the Sendlands (land mode), as a signed-in Send ID: the
// Universe's portal to /citadel, the Sendlands' own "⟵ Universe" button back, and the Sendlands again: no trap (you
// never wake inside a portal and get sent straight back), and where you were kept on both sides (P.meta3d in the
// Universe, P.lands.sendlands in the land: world.js posRec). One script, four pages, by its `step` query:
//   node game/tools/playtest.mjs --url http://127.0.0.1:4877/world --script game/tools/signup-steps.js \
//     --then /world --then-script game/tools/land-roundtrip-steps.js \
//     --then - --then-script game/tools/land-roundtrip-steps.js \
//     --then - --then-script game/tools/land-roundtrip-steps.js \
//     --then /citadel --then-script game/tools/land-roundtrip-steps.js
// (the first two pages' scripts end by starting the move themselves, a moment after they return: the Universe's ring
// to /citadel, the land card's button to /world; `--then -` lets the game take the browser there)
const KEY = 'roundtrip.log';
const rec = JSON.parse(sessionStorage.getItem(KEY) || '[]');
const page = location.pathname;
await until(() => window.meta && window.meta.player, 60000);
const land = meta.land;
if (land) await until(() => meta.landHost, 60000);
await sleep(4000); // (a portal rests 3 s after you arrive: anything that would bounce you would have by now)
const skip = [...document.querySelectorAll('button')].find((b) => /^Skip$/.test(b.textContent.trim()));
if (skip) skip.click();
try { (await import('/js/engine/hud.js')).closeSheet(true); } catch (e) {}
const pos = () => meta.stats().pos;
const ring = (meta.layout.portals || [])[land ? 0 : (meta.layout.portals || []).findIndex((p) => p.href === '/citadel')];
const inRing = (p) => ring && Math.hypot(p[0] - ring.x, p[2] - ring.z) < 3;
const { P } = await import('/js/state.js');
const step = { page, via: performance.getEntriesByType('navigation')[0]?.type, from: document.referrer && new URL(document.referrer).pathname, at: pos(), stillHere: location.pathname === page, inRing: inRing(pos()), saved: { universe: P.meta3d?.p ?? null, sendlands: P.lands?.sendlands?.p ?? null } };
rec.push(step);
sessionStorage.setItem(KEY, JSON.stringify(rec));
const n = rec.filter((r) => r.page === page).length; // (the first or second visit to this page)
if (!land && n === 1) {
  // the Universe, first: stand a few steps from the Sendlands portal, then walk into it
  const fx = ring.x + Math.sin(ring.ry) * 4.5, fz = ring.z + Math.cos(ring.ry) * 4.5; // (where the ring keeps your way home)
  meta.snapTo([fx, (ring.y ?? 0) + 0.6, fz], ring.ry + Math.PI);
  meta.cam.snap(meta.player);
  await sleep(1500);
  step.before = pos();
  sessionStorage.setItem(KEY, JSON.stringify(rec));
  setTimeout(() => meta.snapTo([ring.x, (ring.y ?? 0) + 0.4, ring.z], ring.ry + Math.PI), 400); // (through the ring: world.js ringGo → /citadel)
} else if (land && n === 1) {
  // the Sendlands, first: walk somewhere, then the land card's ⟵ Universe button (phones show it too)
  const geo = await import('/realm/citadel/geo.js');
  const v = geo.ANCHORS.vault.at;
  meta.landHost.ctx.tp(v[0] + 2, v[1] + 3);
  await sleep(1500);
  step.before = pos();
  step.button = Boolean(document.querySelector('.cit-hud-btn.home'));
  sessionStorage.setItem(KEY, JSON.stringify(rec));
  setTimeout(() => document.querySelector('.cit-hud-btn.home').click(), 400);
}
return { step, n, log: rec.length };
