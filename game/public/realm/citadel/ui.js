// The Sendlands' panels and HUD (SPEC.md "E. Systems and UI"): one sheet at a time (skills, quests, the Vault, a
// shop…), the Sendy-style dialogue box, full-screen cards (lessons, quizzes, chapters, level-ups), the radial build
// menu, world-anchored tags over givers, beacons and graves, and the HUD's own rows: the region and its level band,
// Safe / Danger / PvP, the Noise bar, the tracked quest and the menu. The look is the realm HUD's (world3d/index.html):
// its panel, rim and glow, Luckiest Guy for titles, Rubik for words, never under the realm's 12 px text floor.
//
// While a sheet, a dialogue or a card is up, main.js's `modal` holds the hero still (ctx.setModal) and the gamepad's
// B closes it (main.js closeModal clears the modal: update() sees that and closes ours too).
import { zen } from '../world3d/sfx.js'; // sheets, cards and level-ups get the score's gestures
// the keyboard goes into whatever opens and comes back when it closes (the Universe's one helper): a sheet leaves the
// land usable beside it; the dialogue box and the full-screen cards keep Tab inside and make what is behind inert
import { trapFocus } from '../../js/engine/focus.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createUI(ctx, hold = (on) => ctx.setModal && ctx.setModal(on)) {
  if (!document.querySelector('link[href$="/realm/citadel/ui.css"]')) { // (land mode: host.js has it in already)
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = new URL('./ui.css', import.meta.url).href;
    document.head.appendChild(css);
  }
  document.body.classList.add('cit');
  const root = document.createElement('div');
  root.id = 'cit';
  document.body.appendChild(root);
  const labels = ctx.labelsEl || document.getElementById('labels') || root; // (the Universe's land mode: its .meta-labels layer)
  let sheet = null, dialog = null, card = null, radial = null;
  const pad = { prev: [] };
  const holding = () => !!(sheet || dialog || card || radial);
  const setModal = hold;
  const sync = () => setModal(holding());

  /* ---------- sheets ---------- */
  /** Opens a sheet (closing any other): { id, title, html, onClick(e, el), wide, foot }. Returns its body element. */
  function openSheet({ id, title, html, onClick, wide, sub }) {
    if (!sheet) zen('open');
    closeSheet(true);
    const el = document.createElement('section');
    el.className = `cit-sheet${wide ? ' wide' : ''}`;
    el.dataset.sheet = id;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', title);
    el.innerHTML = `<header><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}<button type="button" class="cit-x" data-tip="Close this sheet (Esc)" aria-label="Close">&#10005;</button></header><div class="cit-body">${html}</div>`;
    el.querySelector('.cit-x').addEventListener('click', () => closeSheet());
    if (onClick) el.addEventListener('click', (e) => onClick(e, el));
    root.appendChild(el);
    sheet = { id, el };
    sheet.release = trapFocus(el, { modal: false, initial: () => el.querySelector('.cit-body button:not(:disabled), .cit-body a[href], .cit-body input, .cit-body select'), onEscape: () => closeSheet() });
    sync();
    return el.querySelector('.cit-body');
  }
  function closeSheet(quiet) {
    if (!sheet) return;
    if (!quiet) zen('close');
    sheet.el.remove(); if (sheet.release) sheet.release(); sheet = null;
    if (!quiet) sync();
  }
  const sheetOpen = (id) => !!sheet && (!id || sheet.id === id);
  const sheetBody = () => sheet && sheet.el.querySelector('.cit-body');

  /* ---------- the dialogue box ---------- */
  /** Sendy-style dialogue: who speaks, what they say, and the choices. Resolves with the choice's index (-1 closed). */
  function say(who, text, choices = ['Okay']) {
    closeDialog(-1);
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'cit-dialog';
      el.innerHTML = `<div class="cit-dlg-card"><b class="who">${esc(who)}</b><p>${esc(text)}</p><div class="cit-choices">${choices.map((c, i) => `<button type="button" data-tip="Choose this reply (${i + 1})" data-i="${i}">${esc(c)}</button>`).join('')}</div></div>`;
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) closeDialog(+b.dataset.i); });
      root.appendChild(el);
      dialog = { el, resolve };
      dialog.release = trapFocus(el, { initial: 'button', onEscape: () => closeDialog(-1) });
      sync();
    });
  }
  function closeDialog(i) {
    if (!dialog) return;
    const d = dialog; dialog = null;
    d.el.remove(); if (d.release) d.release(); sync(); d.resolve(i);
  }

  /* ---------- cards: lessons, quizzes, chapters ---------- */
  /** A full-screen card: { kicker, title, html, cls, button }. Resolves when it is dismissed. */
  function showCard({ kicker, title, html, cls = '', button = 'Continue', ms }) {
    zen('open');
    closeCard();
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = `cit-card ${cls}`;
      el.innerHTML = `<div class="cit-card-in">${kicker ? `<small>${esc(kicker)}</small>` : ''}<h2>${esc(title)}</h2>${html || ''}${button ? `<button type="button" class="cit-go" data-tip="Continue">${esc(button)}</button>` : ''}</div>`;
      el.addEventListener('click', (e) => { if (e.target.closest('.cit-go') || (!button && e.target === el)) closeCard(); });
      root.appendChild(el);
      card = { el, resolve };
      card.release = trapFocus(el, { initial: '.cit-go', onEscape: () => closeCard() });
      sync();
      if (ms) setTimeout(() => { if (card && card.el === el) closeCard(); }, ms);
    });
  }
  function closeCard() {
    if (!card) return;
    const c = card; card = null;
    c.el.classList.add('out'); setTimeout(() => c.el.remove(), 220);
    if (c.release) c.release();
    sync(); c.resolve();
  }
  /** A quiz: each question's choices; resolves with the answers (indexes), or null if closed. */
  function quiz(lesson) {
    closeCard();
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'cit-card quiz';
      el.innerHTML = `<div class="cit-card-in"><small>Quiz</small><h2>${esc(lesson.title)}</h2>${lesson.quiz.map(([q, opts], i) => `<fieldset data-q="${i}"><legend>${esc(q)}</legend>${opts.map((o, j) => `<button type="button" data-tip="Pick this answer" data-a="${j}">${esc(o)}</button>`).join('')}</fieldset>`).join('')}
        <p class="cit-quiz-note" aria-live="polite"></p><div class="cit-choices"><button type="button" class="alt" data-tip="Close the quiz and come back later" data-cancel="1">Later</button><button type="button" class="cit-go" data-tip="Check your answers" data-check="1" disabled>Check</button></div></div>`;
      const answers = lesson.quiz.map(() => null);
      el.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]');
        if (a) { const f = a.closest('fieldset'), i = +f.dataset.q; answers[i] = +a.dataset.a; f.querySelectorAll('[data-a]').forEach((b) => b.classList.toggle('on', b === a)); f.classList.remove('wrong'); el.querySelector('[data-check]').disabled = answers.some((x) => x === null); return; }
        if (e.target.closest('[data-cancel]')) { end(null); return; }
        if (e.target.closest('[data-check]')) {
          const wrong = lesson.quiz.map(([, , right], i) => answers[i] !== right);
          if (wrong.some(Boolean)) {
            el.querySelectorAll('fieldset').forEach((f, i) => f.classList.toggle('wrong', wrong[i]));
            el.querySelector('.cit-quiz-note').textContent = 'Not quite. Read the card again in your head, and try the marked one.';
            ctx.sfx && ctx.sfx('block');
            return;
          }
          end(answers.slice());
        }
      });
      root.appendChild(el);
      card = { el, resolve: () => {} };
      card.release = trapFocus(el, { initial: '[data-a]', onEscape: () => end(null) });
      const release = card.release;
      sync();
      function end(v) { card = null; el.remove(); release(); sync(); resolve(v); }
    });
  }

  /* ---------- the big moment ---------- */
  // one big moment at a time: a level-up and a finished quest never draw over each other
  let bigUntil = 0;
  function levelUp(line, color = '#ffcf3a') {
    zen(/quest/i.test(line) ? 'quest' : 'triumph');
    const now = performance.now(), wait = Math.max(0, bigUntil - now);
    bigUntil = now + wait + 1500;
    if (wait) return void setTimeout(() => moment(line, color), wait);
    moment(line, color);
  }
  function moment(line, color) {
    const el = document.createElement('div');
    el.className = 'cit-levelup';
    el.style.setProperty('--c', color);
    const at = line.indexOf(': '); // ("what: which": the which is the big line)
    el.innerHTML = at > 0 ? `<small>${esc(line.slice(0, at))}</small><b>${esc(line.slice(at + 2))}</b>` : `<b>${esc(line)}</b>`;
    root.appendChild(el);
    setTimeout(() => el.remove(), 2600);
    const P = ctx.P;
    if (ctx.burst) { ctx.burst(P.x, 1.2, P.z, color, 24); ctx.burst(P.x, 2, P.z, '#ffffff', 14); }
    if (ctx.sfx) { ctx.sfx('crit', 0.8); setTimeout(() => ctx.sfx('parry', 0.6), 180); }
  }

  /* ---------- a skill growing ---------- */
  // one bar over the fight's pill: the skill that just earned XP, filling to its next level, gone a moment later
  let gainEl = null, gainT = 0;
  /** { icon, name, n (the XP), level, from, to (0..1 of the level), left (XP to the next) }. */
  function gain(g) {
    if (!gainEl) {
      gainEl = document.createElement('div');
      gainEl.className = 'cit-gain'; gainEl.setAttribute('role', 'status');
      gainEl.innerHTML = '<span class="ic" aria-hidden="true"></span><b></b><em></em><i class="bar"><s></s></i><small></small>';
      root.appendChild(gainEl);
    }
    const q = (s) => gainEl.querySelector(s), bar = q('s');
    q('.ic').textContent = g.icon; q('b').textContent = `${g.name} ${g.level}`; q('em').textContent = `+${Math.round(g.n)} XP`;
    q('small').textContent = g.left > 0 ? `${Math.ceil(g.left).toLocaleString('en-US')} XP to level ${g.level + 1}` : 'The top level';
    bar.style.transition = 'none'; bar.style.width = `${(g.from * 100).toFixed(1)}%`;
    void bar.offsetWidth;
    bar.style.transition = ''; bar.style.width = `${(g.to * 100).toFixed(1)}%`;
    gainEl.classList.remove('on'); void gainEl.offsetWidth; gainEl.classList.add('on');
    clearTimeout(gainT); gainT = setTimeout(() => gainEl.classList.remove('on'), 3600);
  }

  /* ---------- the radial build menu ---------- */
  /** Wedges round the hero: [{ id, icon, label, sub, ok }]. Resolves with the picked id, or null. */
  function pickRadial(options, title = 'Build') {
    closeRadial(null);
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'cit-radial';
      const n = options.length;
      el.innerHTML = `<div class="cit-radial-ring" role="menu" aria-label="${esc(title)}"><b class="hub">${esc(title)}<small>1–${n} · Esc</small></b>${options.map((o, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        return `<button type="button" role="menuitem" data-tip="Pick this action (${i + 1})" class="${o.ok ? '' : 'no'}" data-id="${o.id}" style="--x:${Math.cos(a).toFixed(3)};--y:${Math.sin(a).toFixed(3)}" title="${esc(o.why || '')}"><span>${o.icon}</span><b><kbd>${i + 1}</kbd>${esc(o.label)}</b><small>${esc(o.sub || '')}</small></button>`;
      }).join('')}</div>`;
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) closeRadial(b.dataset.id); else if (e.target === el) closeRadial(null); });
      root.appendChild(el);
      radial = { el, resolve, options };
      sync();
      setTimeout(() => { const b = el.querySelector('[data-id]'); if (b) b.focus({ preventScroll: true }); }, 30);
    });
  }
  function closeRadial(v) {
    if (!radial) return;
    const r = radial; radial = null;
    r.el.remove(); sync(); r.resolve(v);
  }

  /* ---------- keys: Escape closes the top layer; digits pick a radial wedge ---------- */
  addEventListener('keydown', (e) => {
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
    if (!holding()) return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeTop(); return; }
    if (radial && /^Digit[1-9]$/.test(e.code)) { const o = radial.options[+e.code.slice(5) - 1]; if (o) { e.preventDefault(); e.stopImmediatePropagation(); closeRadial(o.id); } return; }
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE' || e.code === 'KeyF') {
      // the focused button takes the press (keyboard and gamepad users), never the hero
      const f = document.activeElement;
      e.preventDefault(); e.stopImmediatePropagation();
      if (f && root.contains(f) && f.click && !e.repeat) f.click();
      else if (card && !e.repeat) { const go = card.el.querySelector('.cit-go'); if (go && !go.disabled) go.click(); }
      else if (dialog && !e.repeat && dialog.el.querySelector('button')) dialog.el.querySelector('button').click();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); moveFocus(e.code === 'ArrowUp' || e.code === 'ArrowLeft' || (e.code === 'Tab' && e.shiftKey) ? -1 : 1); }
  }, true);
  function closeTop() {
    if (radial) closeRadial(null);
    else if (card) { if (card.el.classList.contains('quiz')) { const b = card.el.querySelector('[data-cancel]'); if (b) b.click(); } else closeCard(); }
    else if (dialog) closeDialog(-1);
    else closeSheet();
  }
  const topEl = () => (radial || card || dialog || sheet || {}).el;
  function moveFocus(d) {
    const el = topEl();
    if (!el) return;
    const list = [...el.querySelectorAll('button:not([disabled]), select, input')].filter((b) => b.offsetParent !== null);
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const nx = list[(i + d + list.length) % list.length];
    nx.focus({ preventScroll: false });
  }

  /* ---------- world-anchored tags ---------- */
  const tags = new Map(); // id -> { el, x, y, z, seen }
  /** Puts (or moves) a tag over a world point this frame. */
  function tag(id, html, x, y, z, cls = '') {
    let t = tags.get(id);
    if (!t) { t = { el: document.createElement('div') }; t.el.className = `tag cit-tag ${cls}`; labels.appendChild(t.el); tags.set(id, t); }
    if (t.html !== html) { t.el.innerHTML = html; t.html = html; }
    if (t.cls !== cls) { t.el.className = `tag cit-tag ${cls}`; t.cls = cls; }
    const pos = ctx.toScreen(x, y, z);
    t.el.hidden = !pos;
    if (pos) t.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
    t.seen = true;
  }
  /** Removes every tag not put this frame. */
  function sweepTags() {
    for (const [id, t] of tags) { if (!t.seen) { t.el.remove(); tags.delete(id); } else t.seen = false; }
  }

  /* ---------- the HUD rows ---------- */
  const title = document.getElementById('areaTitle');
  const band = document.createElement('div');
  band.id = 'citBand';
  band.className = 'cit-band';
  band.innerHTML = '<span class="st" id="citState">Safe</span><span id="citLevels"></span><span class="noise" title="Noise: the region\'s corruption" hidden><i></i><em id="citNoiseText"></em></span>';
  if (title) title.insertAdjacentElement('afterend', band); else (ctx.hudEl || root).appendChild(band); // (land mode: the land card, js/meta/land/host.js)
  const track = document.createElement('button');
  track.type = 'button';
  track.id = 'citTrack';
  track.dataset.tip = 'Open your quest log (J)';
  track.className = 'panel cit-track';
  track.hidden = true;
  (ctx.hudEl || root).appendChild(track);
  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.id = 'citMenuBtn';
  menuBtn.dataset.tip = 'Your hero: skills, quests, the Vault, building';
  menuBtn.tabIndex = -1;
  menuBtn.setAttribute('aria-label', 'Hero: skills, quests, the Vault, building');
  menuBtn.innerHTML = '&#10022; Hero<kbd>K J</kbd>';
  band.appendChild(menuBtn); // on the region row: a phone hides the links row under it (the menu leads out instead)
  // the realm's help line: on the land J and K open panels (a click still swings, a right-click casts)
  const help = document.querySelector('.help');
  if (help) help.innerHTML = help.innerHTML.replace(/<b>J<\/b> \/ click swing/, '<b>Click</b> swing').replace(/<b>K<\/b> \/ right-click cast/, '<b>Right-click</b> cast')
    .replace(/<b>B<\/b> bag/, '<b>B</b> bag &middot; <b>K</b> skills &middot; <b>J</b> quests &middot; <b>G</b> build');
  /** Keeps the tracked quest under whatever sits top-left (the HP panel; on a phone the nitro pill and the guest chip). */
  function placeTrack() {
    let bottom = 0;
    for (const el of document.querySelectorAll('.tl, .nitro, .realm-guest')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.left < innerWidth * 0.4 && r.top < innerHeight * 0.45 && r.bottom > bottom) bottom = r.bottom;
    }
    const top = `${Math.round(bottom + 8)}px`;
    if (track.style.top !== top) track.style.top = top;
  }
  const hudState = { region: null, state: null, noise: -1, track: '' };
  /** The HUD's rows: { region name, levels [lo, hi], state 'safe'|'danger'|'pvp', noise 0..100 | null, tracked line, hero { level, pct }, lean (the strip above says the step) }. */
  function hud({ name, levels, state, noise, tracked, hero = null, lean = false }) {
    if (title && name && title.textContent !== name) title.textContent = name;
    const mini = document.getElementById('miniLabel');
    if (mini && name && mini.textContent !== name) mini.textContent = name;
    if (hudState.state !== state) {
      hudState.state = state;
      const s = band.querySelector('#citState');
      s.textContent = state === 'pvp' ? 'PvP' : state === 'danger' ? 'Danger' : 'Safe';
      s.className = `st ${state}`;
    }
    const lv = levels && levels[1] > 1 ? `Lv ${levels[0]}–${levels[1]}` : 'Lv 1';
    const lvEl = band.querySelector('#citLevels');
    if (lvEl.textContent !== lv) lvEl.textContent = lv;
    const nz = band.querySelector('.noise');
    nz.hidden = noise == null;
    if (noise != null && Math.round(noise) !== hudState.noise) {
      hudState.noise = Math.round(noise);
      nz.querySelector('i').style.width = `${Math.max(2, Math.min(100, noise))}%`;
      nz.classList.toggle('hi', noise >= 60);
      band.querySelector('#citNoiseText').textContent = `Noise ${hudState.noise}`;
    }
    const lv0 = hero ? `<span class="hero"><i class="lv">⭐ Hero level ${hero.level}</i><i class="bar"><s style="width:${Math.max(3, Math.round(hero.pct * 100))}%"></s></i></span>` : '';
    if (track.classList.contains('lean') !== lean) track.classList.toggle('lean', lean);
    const tl = tracked ? `${lv0}<small>${esc(tracked.name)}</small><b>${esc(tracked.step)}${tracked.count ? ` <em>${esc(tracked.count)}</em>` : ''}</b>${tracked.pay ? `<span class="pay">Win ${esc(tracked.pay)}</span>` : ''}` : '';
    if (tl !== hudState.track) { hudState.track = tl; track.innerHTML = tl; track.hidden = !tl; }
    if (tl && !ctx.hudEl) placeTrack(); // (in the land card it sits in the card's own flow)
  }

  return {
    root, esc, openSheet, closeSheet, sheetOpen, sheetBody, say, closeDialog, showCard, closeCard, quiz, levelUp, gain, pickRadial, closeRadial,
    tag, sweepTags, hud, track, menuBtn, holding, closeTop,
    toast: (m) => ctx.toast(m),
    /** Each frame: if main.js dropped the modal (gamepad B, its own Escape), close ours; a gamepad moves the focus. */
    update() {
      if (holding() && ctx.modalOpen && !ctx.modalOpen()) closeTop();
      const list = navigator.getGamepads ? navigator.getGamepads() : null;
      let gp = null;
      if (list) for (const g of list) if (g && g.connected) { gp = g; break; }
      if (!gp || !holding()) { if (gp) for (let i = 0; i < gp.buttons.length; i++) pad.prev[i] = !!(gp.buttons[i] && gp.buttons[i].pressed); return; }
      const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed), p = (i) => b(i) && !pad.prev[i];
      if (p(12) || p(14)) moveFocus(-1);
      if (p(13) || p(15)) moveFocus(1);
      if (p(0)) { const f = document.activeElement; if (f && root.contains(f)) f.click(); else moveFocus(1); }
      for (let i = 0; i < gp.buttons.length; i++) pad.prev[i] = b(i);
    },
  };
}
