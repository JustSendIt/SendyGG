// One page of the route sweep (tools/route-sweep.mjs): waits for the page's main content, through the title (as a guest)
// and the launch pad when they come, then says what it saw: { path, kind, ok, ms, title, pad, loader, errs, note }.
// /world with `?places` after it: every place's page in turn, opened in place over the world (as the Menu and the doors
// open them), and then back to the world.
const t0 = performance.now();
const word = location.pathname.slice(1);
const out = { path: location.pathname + location.search, kind: null, ok: false };
const R = await import('/js/routes.js');
const shown = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const btn = (re) => [...document.querySelectorAll('button')].find((b) => re.test(b.textContent) && shown(b));
// a loader up: the loading screen (also while the launch pad holds it out of sight: the world isn't in yet), the boot line
const loaderUp = () => Boolean(window.SendyLoading?.isOpen) || [...document.querySelectorAll('.sl-load:not(.gone), .boot-msg')].some(shown);
const padUp = () => Boolean(document.querySelector('.lp, .fs-present'));
const sceneHead = () => [...document.querySelectorAll('#screen h1, #screen h2')].find((h) => shown(h) && h.textContent.trim());
out.kind = ['about', 'whitepaper'].includes(word) ? 'about'
  : word === 'map' ? 'map'
  : !word || word === 'world' || word === 'launch' || word === 'playground' || R.LANDS.includes(word) || R.isKitWord(word) ? 'world'
  : word === R.GOLF ? 'golf' : R.sportOfPage(word) ? 'sport' : word === R.RACING ? 'racing' : word === R.SKIING ? 'skiing' : word === R.SURFING ? 'surfing' : word === R.CLIMBING ? 'climbing' : word === R.TOURNAMENTS ? 'tournaments'
  : word === R.REALM_HUB ? 'hub' : word === R.REALM_SEA ? 'sea'
  : word === R.KIT_HUB || word === R.ADMIN_PAGE ? 'kit'
  : R.placeOf(word) ? 'place' : 'other';
const READY = {
  about: () => shown(document.querySelector('.about h1')) && !loaderUp(),
  map: () => document.body.dataset.view === 'map' && document.querySelector('#screen')?.children.length > 0 && !loaderUp() && !padUp(),
  world: () => document.body.dataset.view === 'world' && shown(document.querySelector('canvas')) && !loaderUp() && !padUp(),
  place: () => document.body.dataset.view === 'scene' && sceneHead() && !loaderUp() && !padUp(),
  golf: () => shown(document.querySelector('#golf')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  sport: () => shown(document.querySelector('#sports')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  racing: () => shown(document.querySelector('canvas')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  skiing: () => shown(document.querySelector('#skiing')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  surfing: () => shown(document.querySelector('#surfing')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  climbing: () => shown(document.querySelector('#climbing')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  tournaments: () => shown(document.querySelector('.st-panel')) && (document.querySelector('#ui')?.innerText.trim().length ?? 0) > 20,
  hub: () => document.body.innerText.trim().length > 40 && !loaderUp(),
  sea: () => shown(document.querySelector('#scene')) && !loaderUp(),
  kit: () => shown(document.querySelector('.kit-hub h1')) && !loaderUp() && !padUp(),
  other: () => document.body.innerText.trim().length > 40,
};
const until2 = async (fn, ms) => {
  const t = performance.now();
  while (performance.now() - t < ms) {
    // the title (a guest has no name: it shows on each page of the app) and the launch pad (the way in) come first
    const guest = btn(/Play as a guest|Explore as a guest|Skip the Send ID for now/); // (the title's button since ff3991db: "Play as a guest")
    if (guest && document.querySelector('.title-screen')) (out.title = true), guest.click();
    const play = document.querySelector('.lp.in .lp-play');
    if (play && !out.pad) (out.pad = play.textContent.trim()), await sleep(400), play.click();
    try {
      if (fn()) return true;
    } catch {}
    await sleep(250);
  }
  return false;
};
try {
  out.ok = await until2(READY[out.kind], out.kind === 'world' || out.kind === 'place' ? 300000 : 120000);
  out.ms = Math.round(performance.now() - t0);
  out.loader = loaderUp();
  if (out.kind === 'about') {
    // down the whole page and back (its pictures load lazily: a missing one only shows once it's near)
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) scrollTo(0, y), await sleep(120);
    scrollTo(0, 0);
    await sleep(2000);
    out.alone = { world: Boolean(window.meta?.flags) || document.body.dataset.view !== 'about', hud: shown(document.querySelector('.hud')), pad: Boolean(document.querySelector('.lp')), back: document.querySelector('.about-back')?.textContent ?? null };
    if (out.alone.world || out.alone.hud || out.alone.pad || !out.alone.back) (out.ok = false), (out.note = 'not alone');
  }
  if (out.kind === 'place') out.head = sceneHead()?.textContent.trim().slice(0, 60);
  await sleep(1500);
  out.errs = [...(window.__errs ?? [])];
  // what overlaps on it (tools/overlap-check.js, put in front of this file by route-sweep.mjs)
  if (out.ok && typeof overlapCheck === 'function') { const o = overlapCheck(); out.overlaps = o.pairs; out.boxes = o.n; if (o.pairs.length) await shot(`sweep-${word || 'front'}-OVERLAP`); }
  out.loadNames = [...(window.__loadNames ?? [])];
  if (!out.ok || out.kind === 'about') await shot(`sweep-${word || 'front'}${out.ok ? '' : '-FAIL'}`);

  // every place's page, opened in place over the world
  if (out.ok && new URLSearchParams(location.search).has('places')) {
    const { go } = await import('/js/nav.js');
    out.places = [];
    for (const id of R.PLACES) {
      const n = window.__errs.length;
      const t = performance.now();
      go(`loc/${id}`);
      const ok = await until2(() => document.body.dataset.view === 'scene' && location.pathname === R.placePath(id) && sceneHead(), 30000);
      await sleep(600);
      const p = { id, ok, ms: Math.round(performance.now() - t), head: sceneHead()?.textContent.trim().slice(0, 50) ?? null, errs: window.__errs.slice(n) };
      if (!ok || p.errs.length) await shot(`sweep-place-${id}${ok ? '-ERR' : '-FAIL'}`);
      out.places.push(p);
    }
    go('world');
    out.back = await until2(() => document.body.dataset.view === 'world', 20000);
  }
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 500);
}
return out;
