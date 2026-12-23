// Playtest steps for the Sendling Day Care (contracts/sendlings/DAYCARE.md) in the Universe, as a fresh Send ID on a
// PUBLIC_ONLY throwaway server: adopt the free starter Sendling, put some of the faucet's $SEND in the ledger, walk up to
// the Day Care on Sendling Isle and enter it (its page opens over the world), pick a stay, read its price and end, pay,
// and see its status (the stay's time left on the page and on the 🧸 pill); then check it out. Shots: daycare-*.png.
//   node game/tools/playtest.mjs --url http://127.0.0.1:4861/world --script game/tools/signup-steps.js \
//     --then /world --then-script game/tools/daycare-steps.js --shots <dir>
const out = { steps: [] };
const log = (s) => out.steps.push(s);
const btn = (re, root = document) => [...root.querySelectorAll('button')].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const toastText = () => [...document.querySelectorAll('#toast-zone .toast, .toast')].map((t) => t.innerText).join(' | ');
try {
  await until(() => window.meta && window.meta.player, 90000);
  const { RH, rhJoined } = await import('/js/sendrh/rh.js');
  await until(() => RH.account > 0 && rhJoined(), 60000);
  out.account = RH.account;
  const skip = btn(/^Skip$/);
  if (skip) skip.click();
  const C = await import('/js/meta/sendlings/chain.js');
  const { G, me, sendAs, view } = await import('/js/game.js');
  const { P } = await import('/js/state.js');
  out.hasDayCare = Boolean(P.world?.modules?.dayCare);

  // 1. a Sendling: the free starter, opened, settled by the server's keeper, adopted (choice 0)
  let acct = await C.accountOf();
  if (!BigInt(acct.active)) {
    if (!acct.starterClaimed) await C.claimStarter();
    const ids = await C.idsOf();
    const box = ids[0];
    let info = await C.infoOf(box);
    if (Number(info.status) === 1) await C.openBox(box);
    await until(async () => Number((await C.infoOf(box)).status) === 3, 60000);
    await C.adopt(box, 0, false);
    acct = await C.accountOf();
  }
  const id = BigInt(acct.active);
  out.sendling = Number(id & 0xffffffffffffffffn);
  log(`plays as Sendling #${out.sendling}`);

  // 2. ledger SEND: the faucet's drip is in the wallet; 20,000 of it into the ledger
  const SEND = 2n;
  const amt = 20_000n * 10n ** 18n;
  const ledgerBefore = BigInt(await view('LedgerFacet', 'balanceOf', [me(), SEND]));
  if (ledgerBefore < amt) {
    await sendAs('MockSendToken', 'approve', [G.diamond, amt], { to: P.world.contracts?.MockSendToken ?? P.world.sendToken, label: 'approve' });
    await sendAs('LedgerFacet', 'ledgerDepositSend', [amt], { label: 'deposit' });
  }
  out.ledgerSend = String(BigInt(await view('LedgerFacet', 'balanceOf', [me(), SEND])) / 10n ** 18n);
  log(`ledger SEND ${out.ledgerSend}`);
  await window.metaSendlings?.refresh?.();

  // 3. walk up to the Day Care and enter it: the world's own door (standAt faces it; E opens the place)
  meta.standAt('daycare', { facingDoor: true });
  await sleep(2500);
  await shot('daycare-1-door');
  out.prompt = document.querySelector('.meta-prompt, .meta-interact, [class*="prompt"]')?.innerText ?? null;
  const { openPlace } = await import('/js/meta/menu.js');
  openPlace('daycare');
  const page = await until(() => btn(/Check in and pay/), 30000);
  if (!page) throw new Error('the Day Care page never showed its check-in');
  await until(() => document.querySelectorAll('.pl-dc-stay-chip').length > 0, 20000);
  await sleep(1500);
  out.stays = [...document.querySelectorAll('.pl-dc-stay-chip')].map((c) => c.innerText.replace(/\s+/g, ' ').trim());
  log(`stays on offer: ${out.stays.join(' / ')}`);
  await shot('daycare-2-page');

  // 4. choose a stay (3 days), see the price and when it ends
  const three = [...document.querySelectorAll('.pl-dc-stay-chip')].find((c) => /3 days/.test(c.innerText));
  three.click();
  await until(() => /for 3 days/.test(document.querySelector('.pl-dc-quote')?.innerText ?? ''), 10000);
  out.quote = document.querySelector('.pl-dc-quote')?.innerText;
  log(`quote: ${out.quote}`);

  // 5. pay: the confirm, then the move
  const sendBefore = BigInt(await view('LedgerFacet', 'balanceOf', [me(), SEND]));
  btn(/Check in and pay/).click();
  const ok = await until(() => [...document.querySelectorAll('dialog button, .modal button')].find((b) => /^Pay /.test(b.textContent.trim())), 10000);
  out.confirm = ok?.closest('dialog, .modal')?.innerText?.replace(/\s+/g, ' ').slice(0, 300) ?? null;
  ok.click();
  const stay = await until(async () => {
    const v = await view('SendlingDayCareViewFacet', 'dayCareOf', [id]);
    return v.staying ? v : null;
  }, 60000);
  if (!stay) throw new Error(`never checked in (${toastText()})`);
  const sendAfter = BigInt(await view('LedgerFacet', 'balanceOf', [me(), SEND]));
  out.paid = String((sendBefore - sendAfter) / 10n ** 18n);
  out.stay = { hours: Number(stay.hours_), pats: Number(stay.pats), friendship: Number(stay.friendship), leftHours: Math.round((Number(stay.until) - Date.now() / 1000) / 360) / 10 };
  log(`checked in: paid ${out.paid} SEND, ${JSON.stringify(out.stay)}`);
  await sleep(2500);
  out.status = document.querySelector('.pl-dc-stay')?.innerText?.replace(/\s+/g, ' ').trim();
  log(`page status: ${out.status}`);
  await shot('daycare-3-staying');

  // 6. the HUD pill says it's at the Day Care, with its time left (no "Pat time!")
  await window.metaSendlings?.refresh?.();
  await sleep(1000);
  const pill = window.metaSendlings?.pill;
  out.pill = pill ? { text: pill.innerText.replace(/\s+/g, ' ').trim(), cls: pill.className } : null;
  log(`pill: ${JSON.stringify(out.pill)}`);

  // 7. the XP rule, as the page and the chain show it: no XP from checking in
  const info = await C.infoOf(id);
  out.xpAfterCheckIn = String(info.xp);

  // 8. check out early: the confirm says nothing is refunded
  btn(/^.*Check out$/).click();
  const ok2 = await until(() => [...document.querySelectorAll('dialog button, .modal button')].find((b) => /^Check out$/.test(b.textContent.trim())), 10000);
  out.checkoutConfirm = ok2?.closest('dialog, .modal')?.innerText?.replace(/\s+/g, ' ').slice(0, 300) ?? null;
  ok2.click();
  const gone = await until(async () => Number((await view('SendlingDayCareViewFacet', 'dayCareOf', [id])).until) === 0, 60000);
  out.checkedOut = Boolean(gone);
  out.xpAfterCheckOut = String((await C.infoOf(id)).xp);
  log(`checked out: ${out.checkedOut}, XP ${out.xpAfterCheckIn} → ${out.xpAfterCheckOut}`);
  await sleep(1500);
  await shot('daycare-4-home');
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 800);
  out.toasts = toastText();
  try { await shot('daycare-error'); } catch {}
}
return out;
