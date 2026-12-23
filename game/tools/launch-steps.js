// Playtest steps for the first Sendling and the launch pad (meta/sendlings/present.js, launch.js), as a brand-new
// Send ID on a PUBLIC_ONLY throwaway server: sign up on the title, the present plays by itself (one tap: the charge and
// the burst; the picking's loader sampled step by step with the frame rate and draw calls; the ten landing, the
// present's pick, another, "Surprise me", the reveal, the four cards), then the launch pad (the Sendling you play as, dressing it right
// there and the emotes live and off, 📊 Stats above Dress (with its six emote slots), both folding; one Worlds list at the side with its Sports, the
// worlds of your own under the Sendling; the warp list); "Play in
// Sendy Universe" warps you to the Day Care's door. It ends by forgetting the
// title and the pad (a new tab, as js/padgate.js reads it) so a --then page arrives as a returning player
// (launch-return-steps.js). Shots: fs-*.png, lp-*.png.
//   node game/tools/playtest.mjs --title --launch --url http://127.0.0.1:4877/ --script game/tools/launch-steps.js --shots <dir> \
//     [--width 390 --height 844] [--then http://127.0.0.1:4877/world --then-script game/tools/launch-return-steps.js]
const out = { steps: [] };
const log = (s) => out.steps.push(s);
const btn = (re, root = document) => [...root.querySelectorAll('button')].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const txt = (sel) => document.querySelector(sel)?.innerText?.replace(/\s+/g, ' ').trim() ?? null;
try {
  // 1. sign up on the title (as signup-steps.js)
  const b = await until(() => [...document.querySelectorAll('.title-screen button')].find((x) => /Sign up free/i.test(x.textContent)), 30000);
  if (!b) throw new Error('no sign-up on the title');
  b.scrollIntoView({ block: 'center' }); // (on a phone the title's Sendmas card puts it below the fold)
  await sleep(300);
  await press(b);
  // (the practice account comes first: on a busy machine that can take a while)
  const go = await until(() => [...document.querySelectorAll('button')].find((x) => /Create my Send ID/i.test(x.textContent)), 90000);
  if (!go) throw new Error('no Send ID form after the practice account');
  const handle = document.querySelector('.title-screen input[type=text], .title-screen input:not([type])');
  handle.value = `fs${String(Date.now()).slice(-8)}`;
  handle.dispatchEvent(new Event('input', { bubbles: true }));
  for (const cb of document.querySelectorAll('.title-screen input[type=checkbox]')) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
  go.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(go);
  out.handle = handle.value;
  log(`signed up as @${out.handle}`);

  // 2. the present: it plays by itself after the sign-up; one tap opens it (the charge, then the burst), then the
  // picking's loader: its bar and steps sampled as they go (they move only with the chain), the ten landing, the reveal.
  // A new Send ID's own card (engine/juice.js reveal) comes first: one click closes it, as a player does; the box drops
  // in after it, so the next tap is the present's
  const card = await until(() => document.querySelector('.fx-reveal'), 12000);
  if (card) {
    out.idCard = { title: txt('.fx-reveal .fx-title'), boxUnder: Boolean(document.querySelector('.fs-present .fs-box')) };
    await sleep(900);
    await press(card);
    out.idCard.closed = Boolean(await until(() => (!document.querySelector('.fx-reveal') ? true : null), 8000));
  }
  const box = await until(() => document.querySelector('.fs-present .fs-box'), 120000);
  if (!box) throw new Error('no present after the sign-up');
  await sleep(1400);
  out.tag = txt('.fs-tag');
  out.caption = txt('.fs-caption');
  await shot('fs-1-present');
  // the frame rate while it all plays, by phase (every frame's gap), and whether the world renderer behind it draws
  // (its frame count: it holds its last frame under the opaque present) and with how many draw calls
  const fps = { phase: 'wrap', by: {}, last: 0, on: true };
  const fpsTick = (t) => {
    if (!fps.on) return;
    const b = (fps.by[fps.phase] ??= { frames: 0, ms: 0, worst: 0, over50: 0 });
    if (fps.last) {
      const dt = t - fps.last;
      b.ms += dt;
      b.worst = Math.max(b.worst, Math.round(dt));
      if (dt > 50) b.over50++;
    }
    fps.last = t;
    b.frames++;
    requestAnimationFrame(fpsTick);
  };
  requestAnimationFrame(fpsTick);
  const R = window.meta?.engine?.renderer ?? null;
  const calls = () => (R ? { calls: R.info.render.calls, frame: R.info.render.frame } : null);
  out.worldAtBox = calls();
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  // the loader's bar and step, sampled on their own from the tap (a shot holds this script for 1.5 s)
  out.loader = { samples: [] };
  const sample = () => {
    if (!document.querySelector('.fs-meter')) return;
    const s = { t: since(), pct: Number(document.querySelector('.fs-meter').getAttribute('aria-valuenow')), step: txt('.fs-meter-text'), note: txt('.fs-meter-note'), landed: document.querySelectorAll('.fs-cand.landed').length, built: document.querySelectorAll('.fs-cand.built').length };
    const l = out.loader.samples.at(-1);
    if (!l || l.pct !== s.pct || l.note !== s.note || l.landed !== s.landed || l.built !== s.built) out.loader.samples.push(s);
  };
  const sampler = setInterval(sample, 50);
  // one tap (the harness's press can lose a tap: counted, never needed by the present)
  box.scrollIntoView({ block: 'center' });
  await sleep(200);
  out.open = { presses: 0, cardUp: Boolean(document.querySelector('.fx-reveal')) };
  while (out.open.presses < 3 && !box.matches('.charge, .burst')) {
    await press(box);
    out.open.presses++;
    await until(() => (box.matches('.charge, .burst') ? true : null), 1500);
  }
  out.open.charge = box.classList.contains('charge');
  fps.phase = 'open';
  await sleep(250);
  await shot('fs-2-charge');
  out.open.burst = Boolean(await until(() => (box.classList.contains('burst') ? true : null), 3000));
  out.open.burstAt = since();
  out.open.flash = Boolean(document.querySelector('.fs-flash.on'));
  out.open.punch = Boolean(document.querySelector('.fs-cam.punch'));
  out.open.sparks = Boolean(document.querySelector('canvas.fs-sparks'));
  await shot('fs-3-burst');
  const meter = await until(() => document.querySelector('.fs-meter'), 8000);
  Object.assign(out.loader, { shown: Boolean(meter), at: since(), world: calls() });
  fps.phase = 'load';
  if (!meter) throw new Error('no loader after the burst');
  const shotsAt = new Set();
  let retried = 0;
  for (const t = Date.now(); Date.now() - t < 200000; ) {
    sample();
    if (document.querySelector('.fs-go:not([disabled])')) break;
    if (document.querySelector('.fs-retry-row:not([hidden])')) {
      out.loader.stuck = (out.loader.stuck ?? []).concat(`${txt('.fs-meter-text')}: ${txt('.fs-meter-note')}`);
      await shot('fs-x-stuck');
      if (retried++ >= 2) throw new Error(`the loader stuck: ${out.loader.stuck.at(-1)}`);
      await press(btn(/Try again/));
    }
    if (!shotsAt.has('roll') && document.querySelector('.fs-step.now[data-step="roll"]')) shotsAt.add('roll'), await shot('fs-4-loading');
    if (!shotsAt.has('land') && document.querySelectorAll('.fs-cand.landed').length >= 3) shotsAt.add('land'), await shot('fs-5-landing');
    if (!shotsAt.has('settle') && document.querySelector('.fs-cam[data-stage="settle"]')) shotsAt.add('settle'), (fps.phase = 'settle'), await shot('fs-5b-choosing');
    await sleep(100);
  }
  clearInterval(sampler);
  out.loader.monotonic = out.loader.samples.every((s, i, a) => !i || s.pct >= a[i - 1].pct);
  out.loader.steps = [...new Set(out.loader.samples.map((s) => s.step))];
  if (!document.querySelector('.fs-go:not([disabled])')) throw new Error(`the pick never came (${txt('.fs-meter-text')}: ${txt('.fs-meter-note')})`);
  const ten = [...document.querySelectorAll('.fs-cand')].filter((p) => p.isConnected && !p.classList.contains('gone'));
  out.choices = ten.length;
  out.pick = { at: since(), title: txt('.fs-caption h2'), go: txt('.fs-go'), selected: document.querySelectorAll('.fs-cand[aria-selected="true"]').length, picked: document.querySelectorAll('.fs-cand.picked').length, real: document.querySelectorAll('.fs-cand .fs-real').length, levels: [...document.querySelectorAll('.fs-cand .fs-lv')].map((b) => b.textContent), turntable: Boolean(document.querySelector('.fs-spot .meta-turn-canvas')), name: txt('.fs-spot-name'), world: calls() };
  fps.phase = 'pick';
  await sleep(1800);
  await shot('fs-6-pick');
  fps.on = false;
  out.fps = Object.fromEntries(Object.entries(fps.by).map(([k, b]) => [k, { fps: b.ms ? Math.round((b.frames - 1) / (b.ms / 1000)) : null, worstMs: b.worst, over50: b.over50, secs: Math.round(b.ms / 100) / 10 }]));
  log(`${out.choices} in the box: ${out.pick.title} · ${out.pick.go} · fps ${JSON.stringify(out.fps)}`);
  // another of the ten turning, then "Surprise me", then keep it
  const other = ten.find((p) => p.getAttribute('aria-selected') !== 'true');
  if (other) {
    other.scrollIntoView({ block: 'center' });
    await sleep(300);
    await press(other);
    await sleep(900);
    out.pick.swapped = txt('.fs-go');
  }
  const surprise = btn(/Surprise me/);
  if (surprise) await press(surprise);
  await sleep(1200);
  const keep = btn(/This one!/);
  keep.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(keep);
  const meet = await until(() => (/Meet /.test(txt('.fs-title') ?? '') ? txt('.fs-title') : null), 90000);
  if (!meet) throw new Error(`never adopted (${txt('.fs-status')})`);
  out.meet = meet;
  // all its stats: the start level rolls and lands, the Shine counts up, the skills come in
  const stats = await until(() => document.querySelector('.fs-stats'), 15000);
  if (stats) {
    out.stats = { rolling: txt('.fs-roll-word') };
    await sleep(900);
    await shot('fs-7a-rolling');
    await until(() => document.querySelector('.fs-stats.shown'), 15000);
    Object.assign(out.stats, { shown: Boolean(document.querySelector('.fs-stats.shown')), level: txt('.fs-roll-num'), word: txt('.fs-roll-word'), pipsOn: document.querySelectorAll('.fs-pip.on').length, facts: [...document.querySelectorAll('.fs-fact')].map((f) => f.innerText.replace(/\s+/g, ' ').trim()), skills: [...document.querySelectorAll('.fs-stats .sl-skill')].map((k) => k.innerText.replace(/\s+/g, ' ').trim()), cardH: Math.round(stats.getBoundingClientRect().height), next: (() => { const r = btn(/Next ▶/)?.getBoundingClientRect(); return r ? Math.round(r.bottom) : null; })(), viewH: innerHeight });
  } else out.stats = null;
  await sleep(1200);
  await shot('fs-7-meet');
  log(out.meet);
  const C = await import('/js/meta/sendlings/chain.js');
  out.activeAfterAdopt = String((await C.accountOf()).active);

  // 3. the four cards
  out.cards = [];
  const n0 = btn(/Next ▶/);
  n0.scrollIntoView({ block: 'center' });
  await sleep(250);
  await press(n0);
  for (let k = 0; k < 4; k++) {
    await sleep(500);
    out.cards.push(txt('.fs-card-title'));
    if (k === 2) await shot('fs-8-care');
    const nb = btn(k === 3 ? /Let's go/ : /Next ▶/);
    nb.scrollIntoView({ block: 'center' });
    await sleep(250);
    await press(nb);
  }
  log(`cards: ${out.cards.join(' / ')}`);

  // 4. the launch pad
  const pick = await until(() => document.querySelector('.lp .lp-pick'), 60000);
  if (!pick) throw new Error('no launch pad after the present');
  await sleep(3500);
  out.pad = {
    picks: document.querySelectorAll('.lp-pick').length,
    on: txt('.lp-pick.on'),
    who: txt('.lp-who'),
    warps: document.querySelectorAll('.lp-warp option').length,
    sports: [...document.querySelectorAll('.lp-sport')].map((a) => a.getAttribute('href')),
    slots: document.querySelectorAll('.lp-dress .sl-slot').length,
    swatches: document.querySelectorAll('.lp-swatch, .lp .sl-colours').length, // (none: no colours on the pad)
    emotes: document.querySelectorAll('.lp-emote:not(.locked)').length,
    live: document.querySelectorAll('.lp-emote.on').length,
    locked: document.querySelectorAll('.lp-emote.locked').length,
    worlds: [...document.querySelectorAll('.lp-colC .lp-worldpick')].map((b) => `${b.classList.contains('on') ? '▶' : ''}${b.querySelector('b').textContent}`),
    own: txt('.lp-colA .lp-own'), // (the worlds of your own under your Sendling: none yet, and the World Kit)
    worldsLeft: document.querySelectorAll('.lp-colA .lp-worldpick').length,
    // the World Kit on the left alone (the owner, 2026-12-06: "take world kit out of the worlds section on the right")
    kitLeft: [...document.querySelectorAll('.lp-colA .lp-worldpick b')].filter((b) => b.textContent === 'World Kit').length,
    kitRight: [...document.querySelectorAll('.lp-colC .lp-worldpick b')].filter((b) => b.textContent === 'World Kit').length,
    sportsRight: document.querySelectorAll('.lp-colC .lp-sport').length,
    sportsLeft: document.querySelectorAll('.lp-colA .lp-sport').length, // (none: the sports are on the right)
    // one list (the owner, 2026-12-06): every sport inside 🌍 Worlds, under its Sports head, and no section of their own
    sportsInWorlds: [...document.querySelectorAll('.lp-colC .lp-sec')].find((x) => /Worlds/.test(x.querySelector('h3')?.textContent ?? ''))?.querySelectorAll('.lp-sport').length ?? 0,
    sportSections: [...document.querySelectorAll('.lp-sec > h3, .lp-sec > summary h3')].filter((x) => /sport/i.test(x.textContent)).length,
    tabs: [...document.querySelectorAll('.lp-tab')].filter((b) => b.offsetParent).map((b) => b.querySelector('b').textContent), // (📊 Stats, 👕 Dress; a phone's 🌍 Worlds and 🪐 Yours too)
    statsBlocks: document.querySelectorAll('.lp-statsfull').length,
    tab: document.querySelector('.lp')?.dataset.tab,
    padScrolls: (() => { const c = document.querySelector('.lp-card'); return c ? c.scrollHeight > c.clientHeight + 1 : null; })(), // (never: the owner, 2026-12-08)
  };
  await shot('lp-1-pad');
  log(`pad: ${JSON.stringify(out.pad)}`);
  // the tabs: 👕 Dress, then 📊 Stats (its stats read below), then 👕 Dress again for the dressing
  const tab = async (k) => {
    const b = document.querySelector(`.lp-tab[data-tab="${k}"]`);
    if (b) await press(b);
    await sleep(400);
  };
  await tab('dress');
  out.pad.dressShown = Boolean(document.querySelector('[data-panel="dress"]')?.offsetParent);
  await tab('stats');
  out.pad.sums = [...document.querySelectorAll('.lp-fold-sum')].map((x) => x.textContent);
  await until(() => document.querySelector('.lp-statsfull .lp-meta'), 20000);
  out.pad.stats = { chips: [...document.querySelectorAll('.lp-statsfull .lp-facts .chip')].map((c) => c.textContent), skills: document.querySelectorAll('.lp-statsfull .sl-skill').length, rows: document.querySelectorAll('.lp-statsfull .lp-meta dt').length };
  // dress right on the pad: take a worn piece off and put it back on (sendlings/wardrobe-view.js)
  await tab('dress');
  const off = await until(() => [...document.querySelectorAll('.lp-dress .meta-ward-off')].find((x) => x.offsetParent), 20000);
  if (off) {
    const slot = off.closest('.sl-slot')?.querySelector('.meta-ward-slotname')?.textContent ?? '?';
    off.scrollIntoView({ block: 'center' });
    await sleep(300);
    await press(off);
    const offered = await until(() => [...document.querySelectorAll('.lp-dress .sl-items .btn-primary')].find((x) => x.offsetParent), 90000);
    out.dress = { slot, tookOff: Boolean(offered) };
    if (offered) {
      await shot('lp-1b-dress-off');
      offered.scrollIntoView({ block: 'center' });
      await sleep(300);
      await press(offered);
      out.dress.backOn = Boolean(await until(() => (document.querySelectorAll('.lp-dress .sl-slot.is-worn').length ? true : null), 90000));
    }
  } else out.dress = { nothingWorn: true, list: txt('.lp-dress .sl-list') };
  log(`dress: ${JSON.stringify(out.dress)}`);
  // emotes: one off, the wheel's keys follow; on again
  const P = (await import('/js/meta/social/emote-picks.js'));
  const before = P.liveEmotes();
  const first = document.querySelector('.lp-emote.on');
  first.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(first);
  await sleep(400);
  const after = P.liveEmotes();
  await press([...document.querySelectorAll('.lp-emote')].find((x) => x.textContent.includes(first.querySelector('b').textContent)));
  await sleep(400);
  out.emotes = { before, after, back: P.liveEmotes(), shown: document.querySelectorAll('.lp-emote.on').length };
  await shot('lp-1c-emotes');
  log(`emotes: ${JSON.stringify(out.emotes)}`);
  out.hudPsst = /Psst: every Send ID gets a free Toy Box/.test(document.body.innerText);

  // 5. play: warped in at the Day Care's door
  const sel = document.querySelector('.lp-warp');
  sel.value = 'place:daycare';
  await press(btn(/Play in Sendy Universe/));
  const gone = await until(() => !document.querySelector('.lp'), 10000);
  await sleep(4000);
  out.padClosed = Boolean(gone);
  out.at = location.pathname;
  const s = window.meta?.stats?.();
  out.near = s ? { pos: s.pos, region: s.region } : null; // (the Day Care's door is near (183, -157) on Sendling Isle)
  await shot('lp-2-warped');
  log(`played: pad closed ${out.padClosed}, at ${out.at}, near ${JSON.stringify(out.near)}`);
  try { sessionStorage.removeItem('title.seen'); sessionStorage.removeItem('launch.passed'); } catch {}
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 800);
  out.status = txt('.fs-status') ?? txt('.lp-status');
  try { await shot('launch-error'); } catch {}
}
return out;
