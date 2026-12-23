// Playtest steps for the first-Sendling present when the chain misbehaves (meta/sendlings/present.js, pickplan.js), as
// a brand-new Send ID on a PUBLIC_ONLY throwaway server: sign up, close the Send ID card, then with the page's chain
// calls failing (/rpc and the relay, /api/rh) one tap opens the present: the loader must say which step is stuck and
// offer "↻ Try again" (never hang). With those calls slowed by 12 s, the retry must say it's taking longer than usual
// and keep going; with them back, it must reach the pick. Console errors from the failed calls are expected here.
// Shots: fail-*.png.
//   node game/tools/playtest.mjs --title --launch --url http://127.0.0.1:4931/ --script game/tools/present-fail-steps.js --shots <dir> [--width 390 --height 844]
const out = { steps: [] };
const log = (s) => out.steps.push(s);
const btn = (re, root = document) => [...root.querySelectorAll('button')].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const txt = (sel) => document.querySelector(sel)?.innerText?.replace(/\s+/g, ' ').trim() ?? null;
try {
  // 1. sign up on the title (as launch-steps.js)
  const b = await until(() => [...document.querySelectorAll('.title-screen button')].find((x) => /Sign up free/i.test(x.textContent)), 30000);
  if (!b) throw new Error('no sign-up on the title');
  b.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(b);
  const go = await until(() => [...document.querySelectorAll('button')].find((x) => /Create my Send ID/i.test(x.textContent)), 20000);
  const handle = document.querySelector('.title-screen input[type=text], .title-screen input:not([type])');
  handle.value = `ff${String(Date.now()).slice(-8)}`;
  handle.dispatchEvent(new Event('input', { bubbles: true }));
  for (const cb of document.querySelectorAll('.title-screen input[type=checkbox]')) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
  go.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(go);
  log(`signed up as @${handle.value}`);

  // 2. the Send ID card, then the box
  const card = await until(() => document.querySelector('.fx-reveal'), 12000);
  if (card) {
    await sleep(900);
    await press(card);
    await until(() => (!document.querySelector('.fx-reveal') ? true : null), 8000);
  }
  const box = await until(() => document.querySelector('.fs-present .fs-box'), 120000);
  if (!box) throw new Error('no present after the sign-up');
  await until(() => (document.querySelector('.fs-present')?.textContent.includes('Tap to open') ? true : null), 5000);
  await sleep(2500); // (the free box is wrapped while it drops in: let that land first)

  // 3. the chain calls fail: one tap, the loader says where it's stuck and offers a retry
  const realFetch = window.fetch;
  let mode = 'fail';
  let hits = 0;
  window.fetch = async (u, o) => {
    const url = String(u?.url ?? u);
    if (mode && /^\/(rpc|api\/rh\/)/.test(new URL(url, location.href).pathname)) {
      hits++;
      if (mode === 'fail') throw new TypeError('Failed to fetch (playtest: the chain is down)');
      if (mode === 'slow') await sleep(12000);
    }
    return realFetch(u, o);
  };
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const pcts = []; // the bar from the tap to the pick: it never goes back, retries and all
  const sampler = setInterval(() => {
    const m = document.querySelector('.fs-meter');
    const v = m ? Number(m.getAttribute('aria-valuenow')) : null;
    if (v != null && v !== pcts.at(-1)) pcts.push(v);
  }, 50);
  box.scrollIntoView({ block: 'center' });
  await press(box);
  const stuck = await until(() => (document.querySelector('.fs-retry-row:not([hidden])') ? true : null), 60000);
  out.fail = { stuck: Boolean(stuck), at: since(), meter: txt('.fs-meter-text'), note: txt('.fs-meter-note'), status: txt('.fs-status'), retry: Boolean(btn(/Try again/)), later: txt('.fs-skip'), hits };
  await shot('fail-1-stuck');
  log(`down: ${JSON.stringify(out.fail)}`);
  if (!stuck) throw new Error(`no retry when the chain was down (${txt('.fs-meter-text')}: ${txt('.fs-meter-note')})`);

  // 4. slow: the retry says it's taking longer, and keeps going
  mode = 'slow';
  const t1 = since();
  await press(btn(/Try again/));
  const slow = await until(() => (document.querySelector('.fs-meter-note.slow') ? true : null), 30000);
  out.slow = { shown: Boolean(slow), after: since() - t1, meter: txt('.fs-meter-text'), note: txt('.fs-meter-note'), retryHidden: Boolean(document.querySelector('.fs-retry-row[hidden]')) };
  await shot('fail-2-slow');
  log(`slow: ${JSON.stringify(out.slow)}`);

  // 5. back to normal: it reaches the pick on its own
  mode = null;
  const pick = await until(() => document.querySelector('.fs-go:not([disabled])') ?? (document.querySelector('.fs-retry-row:not([hidden])') ? 'stuck' : null), 150000);
  if (pick === 'stuck') {
    out.recovered = { stuckAgain: `${txt('.fs-meter-text')}: ${txt('.fs-meter-note')}` };
    await press(btn(/Try again/));
  }
  const ok = pick === 'stuck' ? await until(() => document.querySelector('.fs-go:not([disabled])'), 150000) : pick;
  out.recovered = { ...out.recovered, pick: Boolean(ok), at: since(), title: txt('.fs-caption h2'), choices: document.querySelectorAll('.fs-cand:not(.gone)').length, real: document.querySelectorAll('.fs-cand .fs-real').length };
  await sleep(1500);
  clearInterval(sampler);
  out.bar = { pcts, neverBack: pcts.every((v, i) => !i || v >= pcts[i - 1]) };
  await shot('fail-3-recovered');
  log(`recovered: ${JSON.stringify(out.recovered)}`);
  window.fetch = realFetch;
} catch (e) {
  out.error = String(e?.message ?? e);
}
return out;
