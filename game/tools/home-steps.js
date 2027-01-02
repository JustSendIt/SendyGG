// Playtest steps for sendy.gg/ (engine/home.js: the sign-in, then the launch pad on the page beside the 25 Days of
// Sendmas; it replaced padgate-steps.js when the pad stopped coming first, 2026-12-08). One visit in one browser, each
// `--then -` running the next phase where the last one's page went (sessionStorage `hf.phase` counts them). Needs
// --title --launch. Shots: after-*.png.
//   node game/tools/playtest.mjs --title --launch --url http://127.0.0.1:4877/ --script game/tools/home-steps.js \
//     --then - --then-script game/tools/home-steps.js --then - --then-script game/tools/home-steps.js --shots <dir> \
//     [--width 390 --height 844] [--profile <a Send ID's>]   (?xmas=0 for the page without Sendmas: phase 1 alone)
const vis = (el) => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
// (the run's name for its shots: ?hf=<tag> on the first address, kept for the pages after it)
if (!sessionStorage.getItem('hf.tag')) sessionStorage.setItem('hf.tag', new URLSearchParams(location.search).get('hf') ?? 'run');
const W = `${sessionStorage.getItem('hf.tag')}-${innerWidth}`;
const phase = Number(sessionStorage.getItem('hf.phase') ?? 1);
sessionStorage.setItem('hf.phase', String(phase + 1));
const out = { phase, at: location.pathname, size: `${innerWidth}×${innerHeight}` };
const later = (fn) => setTimeout(fn, 400);
const egg = () => { const b = document.querySelector('.lp-mine > .btn'); if (!vis(b)) return null; const r = b.getBoundingClientRect(); return Math.round(r.height) > 90; };
const days = () => { const li = [...document.querySelectorAll('.home-side .sendmas-advent li')].filter(vis); return li.filter((l) => l.scrollWidth > l.clientWidth + 1).length; };
const box = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((e) => [sel, e.getBoundingClientRect()]);
// text cut with "…" anywhere in the pad (the coordinator's review, 12-08), and the warp select's whole label
const ellip = () => [...document.querySelectorAll('.lp *')].filter(vis).filter((e) => getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className || e.tagName}:${e.textContent.trim().slice(0, 24)}`);
const warpFits = () => { const s = document.querySelector('.lp-warp'); if (!vis(s) || getComputedStyle(s).opacity === '0') return null; /* (behind 📍 Where) */ const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(s); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; const need = c.measureText(s.selectedOptions[0]?.textContent ?? '').width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 22; return { need: Math.round(need), has: Math.round(s.getBoundingClientRect().width), ok: need <= s.getBoundingClientRect().width + 1 }; };
function fit() {
  const blocks = ['.home-side .sendmas-card', '.home-sendy', '.lp-head', '.lp-stage', '.lp-playas', '.lp-tabs', '.lp-foot', '.lp-colA > .lp-panel', '.lp-colB > .lp-panel', '.lp-colC > .lp-panel'].flatMap(box);
  const overlaps = [];
  for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
    const [a, A] = blocks[i], [b, B] = blocks[j];
    if ((a === '.home-sendy' && b === '.home-side .sendmas-card') || (b === '.home-sendy' && a === '.home-side .sendmas-card')) continue; // (the card tucks under Sendy's feet, as on the title)
    const x = Math.min(A.right, B.right) - Math.max(A.left, B.left), y = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
    if (x > 2 && y > 2) overlaps.push(`${a}×${b}`);
  }
  const card = document.querySelector('.lp-card'), hs = document.querySelector('.home-screen');
  const inView = ['.home-side .sendmas-card', '.lp-card', '.lp-play', '.lp-tabs'].map((q) => [q, document.querySelector(q)]).filter(([, e]) => vis(e)).filter(([, e]) => { const r = e.getBoundingClientRect(); return r.top < -0.5 || r.bottom > innerHeight + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5; }).map(([q]) => q);
  return {
    ellip: ellip(),
    warp: warpFits(),
    pageScrolls: document.scrollingElement.scrollHeight > innerHeight + 1,
    homeScrolls: hs ? hs.scrollHeight > hs.clientHeight + 1 : null,
    cardScrolls: card ? card.scrollHeight > card.clientHeight + 1 : null,
    cut: inView,
    panels: [...document.querySelectorAll('.lp-panel')].filter(vis).map((p) => `${p.dataset.panel}${p.scrollHeight > p.clientHeight + 1 ? ` +${p.scrollHeight - p.clientHeight}px inside` : ' fits'}`),
    overlaps,
    choices: choices(),
    noTip: [...document.querySelectorAll('.home-screen button, .home-screen a, .home-screen select')].filter(vis).filter((b) => !b.dataset.tip && !b.title && !b.getAttribute('aria-label')).map((b) => `${b.className}:${b.textContent.trim().slice(0, 18)}`).slice(0, 6),
    hudShown: vis(document.querySelector('.hud')),
    eggButton: egg(),
    daysSpill: days(),
  };
}
// every world and game, and how many of them are whole in view before any scrolling (and the layout the pad took: css [data-room])
function choices() {
  const p = document.querySelector('.lp-panel[data-panel="worlds"]');
  if (!vis(p)) return null;
  const P = p.getBoundingClientRect(), all = [...p.querySelectorAll('.lp-worldpick, .lp-sport, .lp-addworld')].filter(vis);
  const whole = all.filter((e) => { const r = e.getBoundingClientRect(); return r.top >= P.top - 1 && r.bottom <= P.bottom + 1; });
  return `${whole.length} of ${all.length}, ${document.querySelector('.lp').dataset.room}`;
}
const padOnPage = async (ms = 120000) => until(() => document.querySelector('.home-screen .lp.lp-inline.in .lp-colC .lp-worldpick'), ms);
try {
  if (phase === 1) {
    const first = await until(() => document.querySelector('.title-guest') || document.querySelector('.home-screen .lp'), 150000);
    if (first?.classList?.contains('title-guest')) {
      await sleep(2500);
      const t = document.querySelector('.title-screen');
      out.title = { scrolls: t.scrollHeight > t.clientHeight + 1, two: [...document.querySelectorAll('.title-two .verb-big')].map((b) => b.innerText.split('\n')[0]), sendmas: Boolean(document.querySelector('.title-screen .sendmas-card')), primary: [...document.querySelectorAll('.title-two .btn-primary')].map((b) => b.className.match(/title-\w+/)?.[0]), hunt: document.querySelector('.title-screen .sendmas-go')?.textContent ?? null, titleFocus: document.activeElement?.className?.match?.(/title-\w+/)?.[0] ?? document.activeElement?.tagName, keep: Boolean(document.querySelector('.title-screen .title-menu > .title-note')), foot: (() => { const e = document.querySelector('.title-screen .title-foot'); if (!vis(e)) return null; const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { top: Math.round(r.top), bottom: Math.round(r.bottom), onTop: Boolean(top && (top === e || e.contains(top))) }; })(), what: vis(document.querySelector('.title-what')), lead: vis(document.querySelector('.title-screen .sendmas-lead')), logo: document.querySelector('.title-logo')?.getBoundingClientRect().width, cut: ['.sendmas-card', '.title-two', '.title-more', '.title-foot'].map((q) => [q, document.querySelector(`.title-screen ${q}`)]).filter(([, e]) => vis(e)).filter(([, e]) => { const r = e.getBoundingClientRect(); return r.top < -0.5 || r.bottom > innerHeight + 0.5; }).map(([q]) => q) };
      await shot(`after-out-${W}`);
      first.click();
    }
    const pad = await padOnPage();
    if (!pad) throw new Error('no launch pad on the page');
    await sleep(5000);
    out.home = { focus: document.activeElement?.classList?.contains('lp-play') ?? false, hunt: document.querySelector('.home-side .sendmas-go')?.textContent ?? null, gold: document.querySelectorAll('.lp .btn-gold').length, nudges: [...document.querySelectorAll('.lp button')].filter((b) => /Sign up/i.test(b.textContent)).length, wtabs: [...document.querySelectorAll('.lp-wtab')].map((b) => b.dataset.wtab), path: location.pathname, close: Boolean(document.querySelector('.lp-x')), dialog: Boolean(document.querySelector('.lp[role=dialog]')), world: Boolean(window.meta?.stats), sendmas: Boolean(document.querySelector('.home-side .sendmas-card')), sendy: Boolean(document.querySelector('.home-sendy canvas')), tabs: [...document.querySelectorAll('.lp-tab')].filter(vis).map((b) => b.dataset.tab), fit: fit() };
    await shot(`after-in-${W}`);
    for (const k of ['worlds', 'dress', 'own']) {
      const b = document.querySelector(`.lp-tab[data-tab="${k}"]`);
      if (!vis(b)) continue;
      b.click();
      await sleep(1200);
      out.home[k] = fit();
      if (k !== 'own') await shot(`after-in-${k}-${W}`);
    }
    if (!vis(document.querySelector('.lp-wgroup[data-wgroup="sendy"]'))) document.querySelector('.lp-tab[data-tab="worlds"]')?.click();
    for (const k of ['community', 'sports', 'sendy']) {
      document.querySelector(`.lp-wgroup[data-wgroup="${k}"]`)?.scrollIntoView({ block: 'nearest' });
      await sleep(700);
      out.home[`w-${k}`] = { shown: [...document.querySelectorAll('.lp-wgroup')].filter(vis).map((g) => g.dataset.wgroup), fit: fit() };
      if (k === 'sports') { await shot(`after-in-sports-${W}`); out.home.sportH = Math.round(document.querySelector('.lp-sport')?.getBoundingClientRect().height ?? 0); }
    }
    document.querySelector('.lp-tab[data-tab="stats"]')?.click();
    await sleep(400);
    // Play: Sendy Universe's own address, the world loading there
    await press(document.querySelector('.lp-play'));
    const world = await until(() => location.pathname === '/world' && window.meta?.stats && !document.querySelector('.home-screen') && !window.SendyLoading?.isOpen, 150000);
    await sleep(2500);
    out.play = { ok: Boolean(world), at: location.pathname, home: Boolean(document.querySelector('.home-screen')), pad: Boolean(document.querySelector('.lp')), hud: vis(document.querySelector('.hud')) };
    await shot(`after-world-${W}`);
    // Menu → 🚀 Launch pad: back at sendy.gg/, the pad on the page
    await press(document.querySelector('#hud-menu-btn'));
    const lb = await until(() => [...document.querySelectorAll('[data-feature="launch"]')].find(vis), 15000);
    out.menuFirst = Boolean(lb);
    if (lb) await press(lb);
    await sleep(800);
    if (location.pathname !== '/') { const again = [...document.querySelectorAll('[data-feature="launch"]')].find(vis); if (again) await press(again); }
    const back = await padOnPage(30000);
    await sleep(2500);
    out.back = { ok: Boolean(back), at: location.pathname, worldHidden: document.body.dataset.view === 'home', sheetOver: Boolean(document.querySelector('.sheet.open')), fit: fit() };
    await shot(`after-back-${W}`);
    // then a sport: its own page (a page load)
    const golf = document.querySelector('.lp-sport[data-sport="golf"]');
    out.golfHref = golf?.getAttribute('href');
    if (!vis(golf)) document.querySelector('.lp-tab[data-tab="worlds"]')?.click();
    await sleep(300);
    out.golfShown = vis(golf);
    later(() => golf.click());
  } else if (phase === 2) {
    const ok = await until(() => document.querySelector('.pm-btn') && document.querySelector('canvas'), 120000);
    await sleep(4000);
    out.golf = { at: location.pathname, pad: Boolean(document.querySelector('.lp')), launchPage: location.pathname === '/launch', menu: Boolean(ok) };
    await shot(`after-golf-${W}`);
    document.querySelector('.pm-btn').click();
    await sleep(600);
    const l = document.querySelector('.pm-first');
    out.golf.launchHref = l?.getAttribute('href');
    later(() => l.click());
  } else {
    const pad = await padOnPage();
    await sleep(3000);
    out.home3 = { ok: Boolean(pad), at: location.pathname, title: Boolean(document.querySelector('.title-screen')), fit: fit() };
  }
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 600);
  try { await shot(`homeflow-error-${phase}-${W}`); } catch {}
}
return out;
