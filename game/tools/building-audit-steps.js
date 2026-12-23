// Building-screen audit (playtest.mjs --script): opens every building's page in turn in one browser, as whoever the
// browser is (a guest on the public game, or the account an earlier page signed in), and measures each against the
// buildings bar: where the page starts, the strip under the name (engine/placekit.js glance) and what it says, the
// page's one main action and whether it is on the first screen, how many lime buttons there are, disabled controls
// with no reason, controls with no name or tip, error boxes, sideways overflow, inner scrollers.
//
//   node game/tools/playtest.mjs --url http://localhost:PORT/forge?nogl --script game/tools/building-audit-steps.js \
//        --shots out/ --width 1440 --height 900 --wait 2500 --timeout 1500000
//
// Options, set before the script with --init (a file holding e.g. `window.BUILDING_AUDIT = { ids: ["forge"], shots:
// true, tag: "after-1440" };`): ids (null = every place), shots (true | false | [ids]), tag (the screenshots' suffix).
const CFG = window.BUILDING_AUDIT ?? (typeof AUDIT_CFG === 'object' ? AUDIT_CFG : { ids: null, shots: false, tag: 'audit' });
const R = await import('/js/routes.js');
const { go } = await import('/js/nav.js');
const shown = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const btn = (re) => [...document.querySelectorAll('button')].find((b) => re.test(b.textContent) && shown(b));
const loaderUp = () => Boolean(window.SendyLoading?.isOpen) || [...document.querySelectorAll('.sl-load:not(.gone), .boot-msg')].some(shown);
const through = async () => {
  const guest = btn(/Explore as a guest|Skip the Send ID for now|Play as a guest/);
  if (guest && document.querySelector('.title-screen')) guest.click(), await sleep(400);
  const play = document.querySelector('.lp.in .lp-play');
  if (play) play.click(), await sleep(400);
};
const accName = (el) => (el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.textContent).join(' ') || el.textContent || el.title || el.placeholder || el.value || '').replace(/\s+/g, ' ').trim();
function audit(id) {
  const scene = document.querySelector('.scene');
  if (!scene) return { id, fail: 'no scene' };
  const body = scene.querySelector('.scene-body');
  const all = (sel, root = scene) => [...root.querySelectorAll(sel)].filter(shown);
  const ctrls = all('button, input, select, textarea, a[href], summary, [role=button]');
  const big = all('.verb-big');
  const prim = all('.btn-primary:not([data-second])'); // (the lime ones: placekit.js marks the rest data-second, drawn white)
  const disabled = ctrls.filter((c) => c.disabled || c.getAttribute('aria-disabled') === 'true');
  const top = (el) => Math.round(el.getBoundingClientRect().top + scrollY);
  const wide = all('*').filter((e) => e.getBoundingClientRect().right > innerWidth + 2 && e.getBoundingClientRect().width > 0 && !e.closest('[style*="overflow"], .loot-grid'));
  return {
    id,
    head: scene.querySelector('h1')?.textContent ?? null,
    tabs: all('.scene-tab').map((t) => t.textContent.trim() + (t.getAttribute('aria-selected') === 'true' ? '*' : '')),
    host: (scene.querySelector('.scene-host .say-bubble')?.textContent ?? '').slice(0, 160),
    stations: all('.station').length,
    glow: all('.station-glow').map((s) => s.querySelector('.station-title')?.textContent ?? '?'),
    big: big.map((b) => ({ t: accName(b).slice(0, 48), dis: b.disabled, y: top(b), inGlow: Boolean(b.closest('.station-glow')) })),
    primary: prim.length,
    primaryFold: prim.filter((b) => b.getBoundingClientRect().top < innerHeight).length,
    firstStationY: all('.station')[0] ? top(all('.station')[0]) : null,
    bodyY: body ? top(body) : null,
    ctrls: ctrls.length,
    disabled: disabled.length,
    disabledNoWhy: disabled.filter((c) => !c.title).map((c) => accName(c).slice(0, 40)),
    unnamed: ctrls.filter((c) => !accName(c)).map((c) => c.outerHTML.slice(0, 110)),
    noTip: ctrls.filter((c) => !c.closest('[data-tip]') && c.tagName !== 'A').length, // (a field's tip may sit on its label)
    msgs: all('.msg').map((m) => `${m.className}: ${m.textContent.slice(0, 140)}`),
    locks: all('.station-lock').map((l) => l.textContent.slice(0, 100)),
    dim: all('p.dim').length,
    details: all('details').length,
    signup: all('button').filter((b) => /sign up|get a send id|join|sign in/i.test(b.textContent)).map((b) => accName(b).slice(0, 40)).slice(0, 4),
    height: document.documentElement.scrollHeight,
    overflowX: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    wide: wide.slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)}`),
    words: (body?.innerText ?? '').split(/\s+/).filter(Boolean).length,
    glance: (() => {
      const g = scene.querySelector('.place-glance');
      if (!g || !shown(g)) return null;
      const r = g.getBoundingClientRect();
      return { y: top(g), h: Math.round(r.height), state: g.dataset.state ?? null, text: g.querySelector('.place-now-text')?.textContent ?? '', facts: all('.place-fact dd', g).map((d) => d.textContent), acts: all('.place-now-acts button', g).map((b) => accName(b)) };
    })(),
    main: (() => {
      const m = KIT?.mainOf && body ? KIT.mainOf(body) : null;
      return m ? { t: accName(m).slice(0, 48), y: top(m), dis: m.disabled, lime: m.classList.contains('btn-primary') } : null;
    })(),
    // the simple card (engine/front.js): its words, whether all of it is on the card without scrolling, its one button
    front: (() => {
      if (!scene.classList.contains('is-front')) return null;
      const lead = scene.querySelector('.front-lead'), m = all('.front-main, .front-go')[0];
      const line = (el, d = 0) => {
        const own = [...el.children].filter(shown);
        const me = `${'  '.repeat(d)}${el.tagName.toLowerCase()}${[...el.classList].filter((c) => !/^front-/.test(c)).map((c) => `.${c}`).join('')} ${Math.round(el.getBoundingClientRect().height)}px "${el.innerText?.replace(/\s+/g, ' ').slice(0, 60) ?? el.value ?? ''}"`;
        return d >= (CFG.outline ?? 0) || el.matches('button, svg, canvas, p, .stat, .chip, label') ? [me] : [me, ...own.flatMap((c) => line(c, d + 1))];
      };
      return {
        words: scene.innerText.split(/\s+/).filter(Boolean).length,
        ctrls: ctrls.length,
        first: scene.classList.contains('is-first') ? scene.querySelector('.front-first-text').textContent : null,
        btn: m ? accName(m).slice(0, 48) : null,
        over: body && shown(body) ? body.scrollHeight - body.clientHeight : 0,
        bottom: Math.round(innerHeight - scene.getBoundingClientRect().bottom),
        lead: CFG.outline && lead && shown(lead) ? line(lead) : undefined,
      };
    })(),
    why: all('.ctl-why').length,
    notes: all('.place-note').length,
    scrollers: all('*', body ?? scene).filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY + getComputedStyle(e).overflowX) && (e.scrollHeight > e.clientHeight + 4 || e.scrollWidth > e.clientWidth + 4)).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)}`).slice(0, 5),
  };
}
const KIT = await import('/js/engine/placekit.js').catch(() => null);
const out = { tag: CFG.tag, w: innerWidth, h: innerHeight, guest: null, places: [] };
const t0 = Date.now();
while (Date.now() - t0 < 240000) {
  await through();
  if (document.body.dataset.view === 'scene' && document.querySelector('.scene h1') && !loaderUp()) break;
  await sleep(300);
}
try { out.guest = (await import('/js/engine/guest.js')).isGuest(); } catch (e) { out.guest = String(e); }
const ids = CFG.ids ?? R.PLACES;
for (const id of ids) {
  const t = performance.now();
  go(`loc/${id}/play`);
  const ok = await until(() => document.body.dataset.view === 'scene' && location.pathname === R.placePath(id) && document.querySelector(`.scene[data-loc="${id}"] .scene-body`)?.children.length > 0, 45000);
  // the place's own reads: quiet for 700 ms (no DOM change), 9 s at most
  await new Promise((done) => {
    const root = document.querySelector('.scene') ?? document.body;
    let q = setTimeout(end, 700);
    const cap = setTimeout(end, 9000);
    const mo = new MutationObserver(() => { clearTimeout(q); q = setTimeout(end, 700); });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    function end() { clearTimeout(q); clearTimeout(cap); mo.disconnect(); done(); }
  });
  scrollTo(0, 0);
  const a = ok ? audit(id) : { id, fail: 'did not open' };
  a.ms = Math.round(performance.now() - t);
  out.places.push(a);
  if (CFG.shots === true || (Array.isArray(CFG.shots) && CFG.shots.includes(id))) await shot(`${id}-${CFG.tag}`);
}
return out;
