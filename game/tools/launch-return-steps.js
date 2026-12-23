// Playtest steps for the launch pad as a returning player (the --then page after launch-steps.js, whose Send ID it
// is): the title shows (a new session), ▶ Continue, and the pad opens with the Sendling you play as; the full wardrobe
// opens over it and the pad comes back as it closes; the sports lead to their pages. Shots: lp-r*.png.
const out = { steps: [] };
const log = (s) => out.steps.push(s);
const btn = (re, root = document) => [...root.querySelectorAll('button')].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const txt = (sel) => document.querySelector(sel)?.innerText?.replace(/\s+/g, ' ').trim() ?? null;
try {
  const cont = await until(() => btn(/Continue/, document.querySelector('.title-screen') ?? document), 30000);
  if (!cont) throw new Error('no title for the returning player');
  cont.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(cont);
  const pick = await until(() => document.querySelector('.lp .lp-pick'), 90000);
  if (!pick) throw new Error('no launch pad after the title');
  await sleep(3500);
  out.pad = { on: txt('.lp-pick.on'), who: txt('.lp-who'), present: Boolean(document.querySelector('.fs-present')) };
  await shot('lp-r1-pad');
  log(`pad: ${JSON.stringify(out.pad)}`);

  // the full wardrobe over the pad, and back
  const full = btn(/Full wardrobe/);
  full.scrollIntoView({ block: 'center' });
  await sleep(300);
  await press(full);
  const sheet = await until(() => document.querySelector('.meta-sheet .sl-dress'), 20000);
  out.wardrobe = Boolean(sheet);
  out.padHidden = document.querySelector('.lp')?.hidden ?? null;
  await sleep(1500);
  await shot('lp-r2-wardrobe');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  const back = await until(() => document.querySelector('.lp') && !document.querySelector('.lp').hidden && !document.querySelector('.meta-sheet.open'), 15000);
  out.padBack = Boolean(back);
  log(`wardrobe ${out.wardrobe}, pad hidden under it ${out.padHidden}, back after ${out.padBack}`);

  // the Menu has the pad and the warp hides in the open world
  out.sports = [...document.querySelectorAll('.lp-sport')].map((a) => a.getAttribute('href'));
  await press(document.querySelector('.lp-x'));
  await sleep(600);
  const { Menu } = await import('/js/meta/menu.js');
  Menu.open?.();
  await sleep(800);
  out.menu = { launch: Boolean(document.querySelector('[data-feature="launch"]')), warp: Boolean(document.querySelector('[data-feature="warp"]')) };
  await shot('lp-r3-menu');
  log(`menu: ${JSON.stringify(out.menu)}`);
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 800);
  try { await shot('launch-return-error'); } catch {}
}
return out;
