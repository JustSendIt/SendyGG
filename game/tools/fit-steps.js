// Does it fit? (playtest.mjs --script): opens each of a list of screens at each of a list of sizes and reports every
// one whose page scrolls, by how many pixels, and whether its main action is in view. The owner, 2026-12-08: "Reduce
// scrolling on the entire site, use your space and elements more wisely". The bar: no page-level scrolling at
// 1280×800, 1440×900 and 390×844; a long list scrolls inside its own panel and the main action stays in view.
//
//   node game/tools/playtest.mjs --url http://localhost:PORT/forge?nogl --script game/tools/fit-steps.js \
//        --init my-fit.js [--shots out/] --width 1440 --height 900 --wait 2500 --timeout 1800000
//
// What to measure is set before the page loads, with --init (a file that sets window.FIT):
//
//   window.FIT = {
//     items: [
//       "staking",                                   // a building (a place id): its page, Play tab
//       "loc/staking/bench",                         // any route of the game (nav.js go)
//       { name: "Starter Pass sheet", open: async () => (await import("/js/engine/hud.js")).openSheet("pass"),
//         root: ".sheet", close: async () => (await import("/js/engine/hud.js")).closeSheet() },
//       { name: "this page", here: true, main: ".golf-swing" },   // whatever --url opened, as it stands
//     ],
//     sizes: [[1280, 800], [1440, 900], [390, 844]],   // default: these three; [] or null = only the size the
//                                                      // browser was opened at (--width/--height)
//     shots: false | true | "failing",                // screenshots as <name>-<width>.png
//     settle: 700,                                     // ms of no change in the page before measuring
//     before: async (item) => {},                      // your own last step before each measure (close a tip, …)
//     keepStory: false,                                // true: leave a first visit's story box up (it is skipped
//                                                      // by default: it stands over the page until answered)
//   };
//
// An item: a string (a place id, else a route), or { name, route | open() | here, root, main, close() }.
//   root   the screen's own element when it is a sheet, a card or a pop-up over the page (a selector): the page behind
//          is then not measured; the root must end inside the window and not scroll as a whole
//   main   the main action (a selector). Default: the buildings kit's choice (engine/placekit.js mainOf) when the
//          screen is a building, else the first shown .verb-big, .btn-primary or [data-main] inside root / the page
//
// The result: { sizes, rows: [{ name, size, over, overX, rootOver, main, mainInView, scrollers, fits }], failing: [...],
// summary }. over = how far the page scrolls (document or body scrollHeight − innerHeight; 0 or less fits); rootOver =
// how far a root pokes out of the window or scrolls as a whole; scrollers = the inner panels that scroll (allowed, and
// named so you can check each is a list and not the whole screen); mainInView = the main action is wholly inside the
// window and not covered, without scrolling. fits = no page scroll, no sideways scroll, and the main action in view.
// A phone is most faithful when the browser starts at that size (some layout is chosen at load): for a final number
// run once per size with --width/--height and sizes: null.
const CFG = window.FIT ?? {};
const SIZES = CFG.sizes === undefined ? [[1280, 800], [1440, 900], [390, 844]] : (CFG.sizes ?? []);
const SETTLE = CFG.settle ?? 700;
const shown = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const words = (el) => (el?.getAttribute('aria-label') || el?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
const R = await import('/js/routes.js').catch(() => null);
const NAV = await import('/js/nav.js').catch(() => null);
const KIT = await import('/js/engine/placekit.js').catch(() => null);

/** Waits until `root` has stopped changing for SETTLE ms (its reads have landed), 9 s at most. */
const settle = (root = document.body) =>
  new Promise((done) => {
    let q = setTimeout(end, SETTLE);
    const cap = setTimeout(end, 9000);
    const mo = new MutationObserver(() => { clearTimeout(q); q = setTimeout(end, SETTLE); });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    function end() { clearTimeout(q); clearTimeout(cap); mo.disconnect(); done(); }
  });

/** Past the title and the launch pad, as a guest, when a new browser meets them. */
async function through() {
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const guest = [...document.querySelectorAll('.title-screen button')].find((b) => /Explore as a guest|Skip the Send ID for now|Play as a guest/.test(b.textContent) && shown(b));
    if (guest) guest.click(), await sleep(400);
    const play = document.querySelector('.lp.in .lp-play');
    if (play) play.click(), await sleep(400);
    const loading = Boolean(window.SendyLoading?.isOpen) || [...document.querySelectorAll('.sl-load:not(.gone), .boot-msg')].some(shown);
    if (!document.querySelector('.title-screen') && !loading) return;
    await sleep(300);
  }
}

const item = (it) => {
  if (typeof it !== 'string') return { name: it.name ?? it.route ?? 'here', ...it };
  if (R?.PLACES?.includes(it)) return { name: it, route: `loc/${it}/play`, place: it };
  return { name: it, route: it };
};

async function open(it) {
  if (it.here) return true;
  if (it.route) {
    if (!NAV?.go) return false;
    NAV.go(it.route);
    const place = it.place ?? /^loc\/(\w+)/.exec(it.route)?.[1];
    if (place) return Boolean(await until(() => document.querySelector(`.scene[data-loc="${place}"] .scene-body`)?.children.length > 0, 45000));
    await sleep(600);
    return true;
  }
  if (it.open) {
    await it.open();
    return it.root ? Boolean(await until(() => shown(document.querySelector(it.root)), 15000)) : true;
  }
  return false;
}

function measure(it) {
  const root = it.root ? document.querySelector(it.root) : null;
  const doc = document.documentElement;
  const scope = root ?? document.querySelector('.scene') ?? document.body;
  // the page itself: how far it scrolls (a root over it stands in for the page)
  const over = root ? 0 : Math.max(doc.scrollHeight, document.body.scrollHeight) - innerHeight;
  const overX = Math.max(0, Math.max(doc.scrollWidth, document.body.scrollWidth) - innerWidth);
  let rootOver = 0;
  if (root) {
    const r = root.getBoundingClientRect();
    const scrolls = /(auto|scroll)/.test(getComputedStyle(root).overflowY) ? root.scrollHeight - root.clientHeight : 0;
    rootOver = Math.round(Math.max(0, r.bottom - innerHeight, -r.top, scrolls));
  }
  // the main action
  let main = it.main ? scope.querySelector(it.main) ?? document.querySelector(it.main) : null;
  if (!main && KIT?.mainOf) main = KIT.mainOf(scope.querySelector('.scene-body') ?? scope);
  if (!main) main = [...scope.querySelectorAll('[data-main], .verb-big, .btn-primary')].find(shown) ?? null;
  let mainInView = null;
  if (main) {
    const r = main.getBoundingClientRect();
    const inside = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.width > 0;
    const at = inside ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    mainInView = inside && Boolean(at) && (main.contains(at) || at.contains(main));
  }
  // inner panels that scroll (allowed: a list in its own panel), largest first
  const scrollers = [...scope.querySelectorAll('*')]
    .filter((e) => shown(e) && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4)
    .map((e) => ({ what: `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map((c) => '.' + c).join('')}`, by: e.scrollHeight - e.clientHeight, share: Math.round((100 * e.clientHeight) / innerHeight) }))
    .sort((a, b) => b.by - a.by)
    .slice(0, 4);
  const row = { name: it.name, size: `${innerWidth}×${innerHeight}`, over: Math.max(0, Math.round(over)), overX: Math.round(overX), rootOver, main: main ? words(main) : null, mainInView, scrollers };
  row.fits = row.over === 0 && row.overX === 0 && row.rootOver === 0 && mainInView !== false;
  return row;
}

const out = { sizes: [], rows: [], failing: [], summary: '' };
await through();
const items = (CFG.items ?? ['.']).map((it) => (it === '.' ? { name: 'here', here: true } : item(it)));
const sizes = SIZES.length ? SIZES : [[innerWidth, innerHeight]];
for (const [w, h] of sizes) {
  if (SIZES.length && (innerWidth !== w || innerHeight !== h)) await size(w, h);
  out.sizes.push(`${innerWidth}×${innerHeight}`);
  for (const it of items) {
    let row;
    try {
      const ok = await open(it);
      const scope = () => (it.root ? document.querySelector(it.root) ?? document.body : document.querySelector('.scene') ?? document.body);
      await settle(scope());
      // a first visit's story box stands over the foot of the page until it is answered: skip it, then the page as
      // it stays is what is measured (FIT.keepStory keeps it); FIT.before(item) is the caller's own last step
      const skip = CFG.keepStory ? null : document.querySelector('.dlg .dlg-skip');
      if (shown(skip)) skip.click(), await settle(scope());
      if (typeof CFG.before === 'function') await CFG.before(it), await settle(scope());
      scrollTo(0, 0);
      row = ok ? measure(it) : { name: it.name, size: `${innerWidth}×${innerHeight}`, fail: 'did not open', fits: false };
    } catch (e) {
      row = { name: it.name, size: `${innerWidth}×${innerHeight}`, fail: String(e?.message ?? e).slice(0, 160), fits: false };
    }
    out.rows.push(row);
    if (CFG.shots === true || (CFG.shots === 'failing' && !row.fits)) await shot(`${String(it.name).replace(/[^\w.-]+/g, '_')}-${innerWidth}`);
    try {
      await it.close?.();
    } catch {}
  }
}
out.failing = out.rows.filter((r) => !r.fits).map((r) => `${r.name} @ ${r.size}: ${r.fail ?? [r.over ? `page scrolls ${r.over}px` : '', r.overX ? `sideways ${r.overX}px` : '', r.rootOver ? `its panel is ${r.rootOver}px too tall` : '', r.mainInView === false ? `main action "${r.main}" not in view` : ''].filter(Boolean).join(', ')}`);
out.summary = `${out.rows.length - out.failing.length} of ${out.rows.length} fit (${items.length} screens × ${sizes.length} sizes)`;
return out;
