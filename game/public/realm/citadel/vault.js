// The Sendlands' pack and Vault (SPEC.md "Pack and Vault", "Barter Row and merchants", "The Exchange"). The sheets
// here are the numbers (prices, the pack, recipes, balances, how many); the work is done by hand in the buildings
// (js/meta/land/rooms-3d.js: a sheet prepares a job, the server does it on the job's last station, rooms.js JOBS):
//   - the bag (B) shows the pack (off-chain, at risk outside the walls) apart from the Vault (on-chain, safe);
//   - at the Vault: what to bank, carried in a box from the counter through the strongroom door to the box wall (the
//     `job` act, then the run; the server banks on the box wall), and per-item withdraw (citadelDeposit by the relay,
//     or the wallet, then POST /withdrawn {tx}: it waits at the counter till a run through the Vault carries it out);
//   - worn gear and relics, picked from what the Vault holds (worn equals banked; the level gate holds), drawn on a
//     paperdoll from the realm hero's portrait and the wardrobe piece each citadel item maps to;
//   - Barter Row's four stalls and the five travelling merchants: Sparks for Sparks, Vault items only, at the list
//     price (citadelBarter); a haggle at a stall's scale wins change back on its next barter (the `bartered` act);
//   - the Exchange: the Bazaar's lots of citadel items, priced in SEND; an order (buy, list, pack up) goes out from the
//     hero's wallet when its lot is carried to the buyers' counter;
//   - crafting: the Forge's recipes and the Tavern's dishes are picked here and made by hand (bellows to rack; orders
//     and hearth); a campfire's or a shrine's straight from the sheet.

import * as net from './net.js';
import { HAGGLE, atAnchor } from './rooms.js';

// the wardrobe piece icons (main.js has loaded sendy3d already; a Node test has no such module)
let pieceIcon = () => null;
import('/realm/lib/sendy3d.js').then((m) => { pieceIcon = m.iconOf; }, () => {});

export const SLOTS = [['rhand', 'Right hand'], ['lhand', 'Left hand'], ['head', 'Head'], ['body', 'Body'], ['feet', 'Feet'], ['relic', 'Relic']];
// citadel gear → the realm item whose wardrobe piece draws it, by kind and tier (as sendy3d PIECE maps realm items)
const LOOK = {
  blade: ['iron_sword', 'iron_sword', 'iron_sword', 'cutlass', 'cutlass', 'ember_blade', 'ember_blade', 'void_blade', 'void_blade', 'void_blade'],
  staff: ['oak_staff', 'oak_staff', 'oak_staff', 'thunder_staff', 'thunder_staff', 'thunder_staff', 'inferno_staff', 'inferno_staff', 'dragon_staff', 'dragon_staff'],
  aegis: ['wooden_shield', 'wooden_shield', 'iron_buckler', 'iron_buckler', 'tower_shield', 'tower_shield', 'aegis', 'aegis', 'mirror_shield', 'mirror_shield'],
  helm: ['chain_coif', 'chain_coif', 'iron_helm', 'iron_helm', 'horned_helm', 'horned_helm', 'gold_crown', 'gold_crown', 'dragon_crown', 'dragon_crown'],
  plate: ['leather_vest', 'leather_vest', 'chainmail', 'chainmail', 'steel_armor', 'steel_armor', 'phoenix_plate', 'phoenix_plate', 'phoenix_plate', 'phoenix_plate'],
  treads: ['leather_boots', 'leather_boots', 'iron_greaves', 'iron_greaves', 'windrunner_boots', 'windrunner_boots', 'dragons_stride', 'dragons_stride', 'dragons_stride', 'dragons_stride'],
};
/** The realm item a citadel item is drawn as (null for relics, tools and the rest). */
export const lookOf = (it) => { const base = it && it.key.replace(/_\d+$/, ''); return (LOOK[base] && LOOK[base][it.tier - 1]) || null; };
/** Can a hero wear `it`: held on-chain, and their level in its skill at least its level? Null = yes, else the reason. */
export function wearBlock(it, held, levels) {
  if (!it) return 'Unknown item';
  if (!((held && held[it.key]) > 0)) return 'Bank it first: only Vault items can be worn';
  if (((levels && levels[it.skill]) || 1) < it.level) return `Needs ${it.skill[0].toUpperCase()}${it.skill.slice(1)} ${it.level}`;
  return null;
}
/** Can a hero barter for `it`: max(level(skill), level(trading)) ≥ its level. */
export const barterOk = (it, levels) => Math.max((levels && levels[it.skill]) || 1, (levels && levels.trading) || 1) >= it.level;
/** The Sparks a give list is worth: Σ value × n. */
export const sparksOf = (byKey, give) => Object.entries(give).reduce((s, [k, n]) => s + ((byKey[k] && byKey[k].value) || 0) * (n | 0), 0);
/** The pack's used slots (one per stack). */
export const slotsUsed = (pack) => Object.values(pack || {}).filter((n) => n > 0).length;

export function createVault(sys) {
  const { ctx, ui, cat, S } = sys, esc = ui.esc;
  const BY = Object.fromEntries(cat.items.map((i) => [i.key, i])), BY_ID = Object.fromEntries(cat.items.map((i) => [i.id, i]));
  const tier = (t) => cat.tiers.find((x) => x.tier === t) || { color: '#fff', name: '' };
  const itemRow = (k, n, extra = '') => { const it = BY[k] || { emoji: '❓', name: k }; return `<span class="emo">${it.emoji}</span><span title="${esc(it.name)}">${esc(it.name)}</span><b>${n > 1 ? `x${n}` : ''}</b>${extra}`; };
  const held = () => S.held || {};
  const nameOf = (k) => (BY[k] || { name: k }).name;
  /** "3 Spark Hash Crystal, 1 Glitch Core" */
  const listOf = (items) => Object.entries(items || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${nameOf(k)}`).join(', ');
  const at = (anchor) => atAnchor(anchor, ctx.P.x, ctx.P.z, 2); // (at its door, or inside its room)
  // the Vault's items sit in the hero's first wallet once banked; the relay can spend only its keyless vault
  const vaultOnly = () => !(S.me && Array.isArray(S.me.wallets) && S.me.wallets.length && net.canSign());
  /* a withdrawal burns on-chain first, then asks the server to credit the pack: its hash is kept until the credit
     lands, and asked again (now, and every half minute) if the answer got lost on the way */
  const PEND = 'cit.withdrawn';
  const pending = () => { try { return JSON.parse(localStorage.getItem(PEND) || '[]'); } catch (e) { return []; } };
  const setPending = (l) => { try { localStorage.setItem(PEND, JSON.stringify(l.slice(-20))); } catch (e) {} };
  async function settlePending() {
    for (const h of pending()) {
      try {
        const r = await net.withdrawn(h);
        if (r.waiting) S.counter = r.waiting;
        setPending(pending().filter((x) => x !== h));
        ui.toast('A withdrawal waits at the Vault\'s counter: a run through the Vault carries it out');
        renderBag();
      } catch (e) { if (e.status === 400 || e.status === 409) setPending(pending().filter((x) => x !== h)); } // done, or not ours
    }
  }
  setTimeout(settlePending, 4000);
  setInterval(() => { if (pending().length && !S.guest) settlePending(); }, 30000);

  /* ---------- the bag (main.js's B panel gets a pack + Vault section on top) ---------- */
  let bagEl = null;
  function renderBag() {
    // the bag: the realm page's B panel, or (land mode: ctx.bagSheet) a sheet of its own while it's open
    const panel = ctx.bagSheet ? (ui.sheetOpen('bag') && ui.sheetBody()) : document.getElementById('bagPanel');
    if (!panel) return;
    if (!bagEl || !panel.contains(bagEl)) { bagEl = document.createElement('div'); bagEl.className = 'cit-bag'; bagEl.id = 'citBag'; panel.insertBefore(bagEl, panel.querySelector('#bagGrid')); bagEl.addEventListener('click', onBagClick); }
    const pack = Object.entries(S.pack || {}).filter(([, n]) => n > 0), vault = Object.entries(held()).filter(([, n]) => n > 0);
    const slots = (cat.rules.pack && cat.rules.pack.slots) || 28, safe = sys.safeHere();
    bagEl.innerHTML = `<h5 class="${safe ? 'safe' : 'risk'}">Pack <small>${slotsUsed(S.pack)}/${slots} · ${safe ? 'safe inside the walls' : 'at risk out here'}</small></h5>
      <div class="cit-grid">${pack.length ? pack.map(([k, n]) => `<button type="button" data-tip="${BY[k] && BY[k].kind === 'supply' ? 'Use one of these' : 'See this item'}" class="cit-item${BY[k] && BY[k].kind === 'supply' ? ' use' : ''}" data-use="${BY[k] && BY[k].kind === 'supply' ? k : ''}" title="${BY[k] && BY[k].kind === 'supply' ? 'Use it' : esc((BY[k] || {}).name || k)}">${itemRow(k, n)}</button>`).join('') : '<p class="cit-empty">Nothing carried. Gather, fight and quest to fill it.</p>'}</div>
      <h5 class="safe">Vault <small>on-chain · always safe</small></h5>
      <div class="cit-grid">${vault.length ? vault.slice(0, 10).map(([k, n]) => `<div class="cit-item">${itemRow(k, n)}</div>`).join('') + (vault.length > 10 ? `<p class="cit-empty">and ${vault.length - 10} more at the Vault</p>` : '') : '<p class="cit-empty">Bank your pack at the Vault in the Citadel.</p>'}</div>`;
  }
  async function onBagClick(e) {
    const b = e.target.closest('[data-use]');
    if (!b || !b.dataset.use) return;
    await use(b.dataset.use);
  }
  async function use(k) {
    const it = BY[k];
    const r = await sys.act('use', { item: k });
    if (!r || r.ok === false) return;
    const heal = r.heal != null ? r.heal : r.hp != null ? r.hp : (it && it.stats.hp) || 0;
    if (heal) { ctx.setHp(ctx.hp() + heal); ctx.floatText(ctx.P.x, 2, ctx.P.z, `+${heal} HP`, '#c8ff2e'); }
    if (r.mana) ctx.setMana(ctx.mana() + r.mana);
    renderBag();
  }

  /* ---------- the Vault ---------- */
  let vaultTab = 'bank';
  function openVault(tab) {
    vaultTab = tab || vaultTab;
    ui.openSheet({ id: 'vault', title: '🏦 The Vault', sub: S.guest ? 'Guests: read only' : '', html: vaultHTML(), onClick: onVaultClick, wide: true });
  }
  function vaultHTML() {
    const tabs = `<div class="cit-tabs">${[['bank', 'Bank'], ['withdraw', 'Withdraw'], ['worn', 'Worn']].map(([k, l]) => `<button type="button" data-tip="Open the ${l} tab" data-tab="${k}" class="${vaultTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (vaultTab === 'bank') {
      const pack = Object.entries(S.pack || {}).filter(([, n]) => n > 0), any = pack.some(([k]) => !(BY[k] && BY[k].bound && BY[k].kind === 'key'));
      const job = S.job && S.job.job === 'bank' ? S.job : null;
      return `${tabs}<p class="cit-note">The Vault Keeper: "What you carry, you can lose. Bank it and it is minted on-chain, yours wherever you fall. Choose what goes in the box, then carry it yourself: lift it at the counter, open the strongroom door, and seat it in the box wall. Each item has a daily limit; what's over it stays in your pack."</p>
        ${job ? `<div class="cit-row"><div class="ico">📦</div><div class="txt"><b>On order: ${esc(jobWords(job))}</b><small>Lift your box at the counter${job.step ? ` · ${job.step} of ${job.steps.length} done` : ''}</small></div><button type="button" class="cit-mini" data-tip="Give up this order" data-drop="1">Drop it</button></div>` : ''}
        ${pack.length ? pack.map(([k, n]) => `<div class="cit-row"><div class="ico">${(BY[k] || {}).emoji || '❓'}</div><div class="txt"><b>${esc(nameOf(k))}</b><small>${n} in your pack</small></div><input type="number" min="0" max="${n}" value="${n}" aria-label="How many to bank" data-bn="${k}"></div>`).join('') : '<p class="cit-empty">Your pack is empty.</p>'}
        <button type="button" class="cit-btn" data-tip="Carry your pack to the Vault strongroom" data-bank="1" ${any && !S.guest && !sys.busy ? '' : 'disabled'}>📦 Carry it to the strongroom</button>`;
    }
    if (vaultTab === 'withdraw') {
      const vault = Object.entries(held()).filter(([, n]) => n > 0), waiting = listOf(S.counter);
      return `${tabs}<p class="cit-note">Withdrawing burns Vault items back out (to spend on crafting, building or a journey): they wait at the counter till you carry them out by hand (the counter, the strongroom door, the box wall), then they're in your pack. Out past the walls they are at risk again.</p>
        ${waiting ? `<div class="cit-row"><div class="ico">📦</div><div class="txt"><b>At the counter: ${esc(waiting)}</b><small>Lift a box at the counter, open the door, draw it from the box wall</small></div></div>` : ''}
        ${vault.length ? vault.map(([k, n]) => `<div class="cit-row"><div class="ico">${(BY[k] || {}).emoji || '❓'}</div><div class="txt"><b>${esc((BY[k] || { name: k }).name)}</b><small>${n} in the Vault · ✦${(BY[k] || {}).value || 0} each</small></div>
          <input type="number" min="1" max="${n}" value="1" aria-label="How many" data-n="${k}"><button type="button" class="cit-mini" data-tip="Take this many out of the Vault" data-withdraw="${k}" ${S.guest ? 'disabled' : ''}>Withdraw</button></div>`).join('') : '<p class="cit-empty">Nothing in the Vault yet.</p>'}
        ${net.wallet() ? `<label class="cit-note"><input type="checkbox" data-viawallet="1" ${vaultOnly() ? '' : 'checked'}> Sign in my wallet (for items held there)</label>` : ''}`;
    }
    return `${tabs}${dollHTML()}`;
  }
  function dollHTML() {
    const face = (document.querySelector('.avatar') || {}).style ? document.querySelector('.avatar').style.background : '';
    const slot = ([s, label]) => {
      const cur = S.worn && S.worn[s], it = cur && BY[cur], tint = it ? tier(it.tier).color : 'transparent';
      const opts = cat.items.filter((i) => i.slot === s && (held()[i.key] > 0)).map((i) => { const why = wearBlock(i, held(), S.levels); return `<option value="${i.key}" ${cur === i.key ? 'selected' : ''} ${why ? 'disabled' : ''}>${esc(i.name)}${why ? ` (${esc(why)})` : ''}</option>`; }).join('');
      const icon = it && lookOf(it) && pieceIcon(lookOf(it));
      return `<div class="cit-slot tinted" style="--tint:${tint}"><label>${label}${icon ? ` <img src="${icon}" alt="" width="20" height="20">` : it ? ` ${it.emoji}` : ''}</label><select data-slot="${s}" aria-label="${label}"><option value="">Nothing</option>${opts}</select></div>`;
    };
    const st = gearStats();
    return `<div class="cit-doll"><div class="col">${SLOTS.slice(0, 3).map(slot).join('')}</div><div class="face" style="background:${esc(face)}"></div><div class="col">${SLOTS.slice(3).map(slot).join('')}</div></div>
      <p class="cit-note">Worn gear adds +${st.atk} attack, +${st.def} defence, +${st.mag} magic, +${st.hp} HP. Only what the Vault holds can be worn; your best held tool for each skill works on its own.</p>`;
  }
  async function onVaultClick(e) {
    const t = e.target.closest('[data-tab]');
    if (t) { vaultTab = t.dataset.tab; refreshSheet(); return; }
    if (e.target.closest('[data-bank]')) return orderBank();
    if (e.target.closest('[data-drop]')) { await sys.act('job', { job: null }); return refreshSheet(); }
    const w = e.target.closest('[data-withdraw]');
    if (w) {
      const k = w.dataset.withdraw, body = ui.sheetBody(), n = Math.max(1, Math.min(held()[k] || 0, +(body.querySelector(`[data-n="${k}"]`) || {}).value || 1));
      const box = body.querySelector('[data-viawallet]'), viaWallet = box ? box.checked : !vaultOnly(); // (no box on the practice world: its wallet signs)
      return withdraw(k, n, viaWallet);
    }
  }
  function onVaultChange(e) {
    const s = e.target.closest && e.target.closest('[data-slot]');
    if (!s) return;
    wear(s.dataset.slot, s.value || null);
  }
  document.addEventListener('change', onVaultChange);
  const refreshSheet = () => { if (ui.sheetOpen('vault')) { const b = ui.sheetBody(); b.innerHTML = vaultHTML(); } };
  /** The bank tab's choice, on order (the `job` act): the box is the hero's to carry now. */
  async function orderBank() {
    if (sys.busy || S.guest) return;
    const items = {};
    for (const el of ui.sheetBody().querySelectorAll('[data-bn]')) { const n = Math.max(0, Math.min((S.pack || {})[el.dataset.bn] || 0, Math.floor(+el.value || 0))); if (n) items[el.dataset.bn] = n; }
    if (!Object.keys(items).length) return ui.toast('Choose what goes in the box');
    const r = await sys.act('job', { job: 'bank', items });
    if (!r || r.ok === false) return;
    ui.closeSheet();
    ui.toast(ctx.room ? 'Lift your box at the counter, open the strongroom door, and seat it in the box wall' : 'On order: carry it through the Vault (Sendy Universe\'s Sendlands)');
  }
  /** A bank on the box wall (the server's answer): what went on-chain, and what today's limits kept in the pack. */
  function bankDone(r) {
    const done = Object.entries(r.banked || {}).filter(([, n]) => n > 0), refused = Object.entries(r.refused || {}).filter(([, n]) => n > 0);
    ui.toast(done.length ? `Banked ${listOf(r.banked)}` : refused.length ? "Today's limits are full: bank the rest tomorrow" : 'Nothing left to bank');
    if (refused.length) ctx.chatLine('', `Over today's limit, kept in your pack: ${listOf(r.refused)}`, true);
    sys.emit('bank', r);
    setTimeout(() => sys.refresh(), 4000);
  }
  async function withdraw(k, n, viaWallet) {
    const it = BY[k];
    if (!it || sys.busy) return;
    sys.busy = true;
    try {
      ui.toast(`Withdrawing ${n} ${it.name}…`);
      const hash = await net.deposit([it.id], [n], viaWallet);
      setPending([...pending(), hash]);
      const r = await net.withdrawn(hash);
      setPending(pending().filter((x) => x !== hash));
      S.counter = r.waiting || { ...S.counter, [k]: ((S.counter || {})[k] || 0) + n };
      if (r.held) S.held = r.held; else S.held[k] = Math.max(0, (S.held[k] || 0) - n);
      ui.toast(`${n} ${it.name} wait at the counter: lift a box, open the strongroom door, and draw it from the box wall`);
    } catch (err) { ui.toast(err.message); }
    sys.busy = false; refreshSheet(); renderBag();
  }
  function wear(slot, key) {
    S.worn = { ...(S.worn || {}) };
    if (!key) delete S.worn[slot];
    else { const why = wearBlock(BY[key], held(), S.levels); if (why) { ui.toast(why); refreshSheet(); return; } S.worn[slot] = key; }
    sys.saveSoon();
    sys.emit('worn', S.worn);
    refreshSheet();
    ui.toast(key ? `Wearing ${BY[key].name}` : 'Slot cleared');
  }
  /** What is really worn: picked items still held and still within the level gate. */
  function worn() {
    const out = [];
    for (const [s, k] of Object.entries(S.worn || {})) if (BY[k] && !wearBlock(BY[k], held(), S.levels)) out.push({ slot: s, ...BY[k] });
    return out;
  }
  function gearStats() {
    const st = { atk: 0, def: 0, mag: 0, hp: 0 };
    for (const it of worn()) for (const k of Object.keys(st)) st[k] += it.stats[k] || 0;
    return st;
  }
  /** The best held tool for a skill within its level gate (its bonusBps widens that skill's mini-game). */
  function toolFor(skill) {
    let best = null;
    for (const it of cat.items) if (it.kind === 'tool' && it.skill === skill && !wearBlock(it, held(), S.levels) && (!best || it.tier > best.tier)) best = it;
    return best;
  }

  /* ---------- Barter Row and the merchants ---------- */
  let shopState = null;
  /** A haggle settled at a stall's scale (the server's answer): its sheet opens, with the change it can win back. */
  function haggled(h) {
    S.haggle = { ...h, at: Date.now() };
    openShop(h.stall);
  }
  /** The haggle that counts for shop `id` now (a stall's, in the last HAGGLE.ms), or null. */
  const haggleFor = (id) => (S.haggle && S.haggle.shop === id && Date.now() - S.haggle.at < HAGGLE.ms ? S.haggle : null);
  function openShop(shopKey) {
    const idx = cat.shops.findIndex((s) => s.key === shopKey), shop = cat.shops[idx];
    if (!shop) return;
    shopState = { shop, id: idx + 1, want: null, n: 1, give: {} };
    ui.openSheet({ id: 'shop', title: `⚖️ ${esc(shop.name)}`, sub: '✦ Sparks for Sparks', html: shopHTML(), onClick: onShopClick, wide: true });
  }
  function shopHTML() {
    const { shop, want } = shopState;
    if (want) return giveHTML();
    const h = haggleFor(shopState.id), stall = shopState.id <= 4; // (Barter Row's four stalls haggle; the merchants don't)
    return `<p class="cit-note">"Everything here costs Sparks: give me goods worth at least as much and it's yours. ${h ? `You haggled well: I'll give back ${Math.round(h.quality * 100)}% of anything over the price, in ${esc(nameOf(HAGGLE.change))}s, on your next trade here."` : stall ? `I keep any extra, unless you haggle me down at the scale first."` : `I keep any extra; I don't make change."`}</p>
      ${shop.stock.map((k) => { const it = BY[k], ok = barterOk(it, S.levels);
        return `<div class="cit-row"><div class="ico">${it.emoji}</div><div class="txt"><b>${esc(it.name)}</b><small>✦${it.value} · <span class="need${ok ? '' : ' miss'}">${ok ? 'You may trade for it' : `Needs ${it.skill[0].toUpperCase()}${it.skill.slice(1)} or Trading ${it.level}`}</span></small></div>
          <button type="button" class="cit-mini" data-tip="Choose this item to trade for" data-want="${k}" ${ok ? '' : 'disabled'}>Trade</button></div>`; }).join('')}`;
  }
  function giveHTML() {
    const { want, n, give } = shopState, it = BY[want], need = it.value * n, have = sparksOf(BY, give), short = have < need;
    const vault = Object.entries(held()).filter(([k, c]) => c > 0 && BY[k] && !BY[k].bound && k !== want).sort((a, b) => BY[b[0]].value - BY[a[0]].value);
    const pack = Object.entries(S.pack || {}).filter(([k, c]) => c > 0 && BY[k] && !BY[k].bound);
    return `<div class="cit-row"><div class="ico">${it.emoji}</div><div class="txt"><b>${esc(it.name)}</b><small>✦${it.value} each</small></div>
        <button type="button" class="cit-mini" data-tip="Ask for one fewer" data-n="-1" aria-label="One fewer">−</button><b>${n}</b><button type="button" class="cit-mini" data-tip="Ask for one more" data-n="1" aria-label="One more">+</button></div>
      <div class="cit-give"><div class="cit-meter${short ? ' short' : ''}"><i style="width:${Math.min(100, (have / need) * 100)}%"></i><em>✦${have} of ✦${need}</em></div>
        <small class="cit-note">${short ? `Add ✦${need - have} more.` : have > need ? changeWords(have - need) : 'Exactly right.'}</small>
        <h4>From your Vault</h4>${vault.length ? vault.map(([k, c]) => `<div class="cit-row"><div class="ico">${BY[k].emoji}</div><div class="txt"><b>${esc(BY[k].name)}</b><small>✦${BY[k].value} · ${c} held</small></div>
          <button type="button" class="cit-mini" data-tip="Give one fewer" data-give="${k}" data-d="-1" aria-label="Give one fewer">−</button><b>${give[k] || 0}</b><button type="button" class="cit-mini" data-tip="Give one more" data-give="${k}" data-d="1" ${(give[k] || 0) >= c ? 'disabled' : ''} aria-label="Give one more">+</button></div>`).join('') : '<p class="cit-empty">Nothing in the Vault to give.</p>'}
        ${pack.length ? `<h4>In your pack</h4><p class="cit-note">Barter happens on-chain: bank these at the Vault first to give them.</p><div class="cit-grid">${pack.map(([k, c]) => `<div class="cit-item" style="opacity:.6">${itemRow(k, c)}</div>`).join('')}</div>` : ''}</div>
      <div class="cit-choices"><button type="button" class="alt" data-tip="Go back without trading" data-back="1">Back</button><button type="button" class="cit-go" data-tip="Swap your items for the one you want" data-barter="1" ${short || S.guest || sys.busy ? 'disabled' : ''}>Barter</button></div>`;
  }
  const redrawShop = () => { if (ui.sheetOpen('shop')) ui.sheetBody().innerHTML = shopHTML(); };
  /** What becomes of ✦`over` given past the price: kept, or (a fresh haggle here) partly given back as change. */
  function changeWords(over) {
    const h = haggleFor(shopState.id), unit = (BY[HAGGLE.change] || { value: 5 }).value, n = h ? Math.min(HAGGLE.maxChange, Math.floor((over * h.quality) / unit)) : 0;
    return n ? `✦${over} over: your haggle wins back ${n} ${nameOf(HAGGLE.change)} (✦${n * unit}) as change.` : `✦${over} over: the trader keeps the surplus (no change${h ? ' that small' : ''}).`;
  }
  /** After a barter's transaction: its change, if a haggle won any (the `bartered` act; asked again while it mines). */
  async function settleBarter(hash, tries = 4) {
    const r = await sys.act('bartered', { tx: hash }, { quiet: true });
    if ((!r || (r.ok === false && !/settled|no trade|failed/.test(r.error || ''))) && tries > 1) return void setTimeout(() => settleBarter(hash, tries - 1), 6000); // (not mined yet)
    if (!r || r.ok === false || !r.barter) return;
    if (r.barter.haggled != null) S.haggle = null; // (one haggle, one barter)
    if (Object.keys(r.barter.change || {}).length) ui.toast(`Change: ${listOf(r.barter.change)}, into your pack`);
  }
  async function onShopClick(e) {
    const st = shopState, b = e.target.closest('button');
    if (!b || !st) return;
    if (b.dataset.want) { st.want = b.dataset.want; st.n = 1; st.give = {}; return redrawShop(); }
    if (b.dataset.back) { st.want = null; return redrawShop(); }
    if (b.dataset.n) { st.n = Math.max(1, Math.min(99, st.n + +b.dataset.n)); return redrawShop(); }
    if (b.dataset.give) { const k = b.dataset.give; st.give[k] = Math.max(0, Math.min(held()[k] || 0, (st.give[k] || 0) + +b.dataset.d)); if (!st.give[k]) delete st.give[k]; return redrawShop(); }
    if (b.dataset.barter) {
      const want = BY[st.want], give = Object.entries(st.give).filter(([, n]) => n > 0);
      if (sparksOf(BY, st.give) < want.value * st.n) return;
      sys.busy = true; redrawShop();
      try {
        const hash = await net.barter(st.id, give.map(([k]) => BY[k].id), give.map(([, n]) => n), want.id, st.n, !vaultOnly());
        if (haggleFor(st.id) && typeof hash === 'string') settleBarter(hash);
        for (const [k, n] of give) S.held[k] = Math.max(0, (S.held[k] || 0) - n);
        S.held[st.want] = (S.held[st.want] || 0) + st.n;
        ui.toast(`Bartered for ${st.n} ${want.name}`);
        sys.emit('barter', { shop: st.shop.key, item: st.want, n: st.n });
        setTimeout(() => sys.refresh(), 4000);
        st.want = null; st.give = {};
      } catch (err) { ui.toast(err.message); }
      sys.busy = false; redrawShop();
    }
  }

  /* ---------- the Exchange (the Bazaar, in SEND) ---------- */
  let exTab = 'stalls', lots = null, exErr = '';
  async function openExchange() {
    ui.openSheet({ id: 'exchange', title: '🏛️ The Exchange', sub: 'Citadel items for SEND', html: exchangeHTML(), onClick: onExchangeClick, wide: true });
    try { lots = await net.exchangeLots(); exErr = ''; } catch (err) { lots = []; exErr = err.message; }
    if (ui.sheetOpen('exchange')) ui.sheetBody().innerHTML = exchangeHTML();
  }
  const fmtSend = (wei) => `${(Number(wei / 10n ** 14n) / 1e4).toLocaleString('en-US', { maximumFractionDigits: 4 })} SEND`;
  function exchangeHTML() {
    const tabs = `<div class="cit-tabs">${[['stalls', 'Stalls'], ['sell', 'Sell']].map(([k, l]) => `<button type="button" data-tip="Open the ${l} tab" data-tab="${k}" class="${exTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const hasWallet = !!net.wallet();
    const job = S.job && S.job.job === 'exchange' ? S.job : null;
    const note = `<p class="cit-note">The Exchange Clerk: "Players set their own prices here, in SEND, on the Bazaar. ${hasWallet ? 'Pick your order here, then carry a lot to the buyers\' counter: your wallet signs it there.' : 'Moves here need a wallet; without one, use'} <a href="/bazaar" style="color:var(--lime)">the Bazaar</a>${hasWallet ? ' works too' : ', where your citadel items show among your wares'}."</p>${job ? `<div class="cit-row"><div class="ico">📦</div><div class="txt"><b>On order: ${esc(jobWords(job))}</b><small>Carry a lot from the stack to the buyers' counter</small></div><button type="button" class="cit-mini" data-tip="Give up this order" data-drop="1">Drop it</button></div>` : ''}`;
    if (exTab === 'stalls') {
      if (lots === null) return `${tabs}${note}<p class="cit-empty">Reading the stalls…</p>`;
      if (exErr) return `${tabs}${note}<p class="cit-empty">The stalls can't be read just now (${esc(exErr)}).</p>`;
      const me = String((S.me && S.me.wallets && S.me.wallets[0]) || '').toLowerCase();
      return `${tabs}${note}${lots.length ? lots.map((l, i) => { const it = BY_ID[l.item] || { emoji: '❓', name: `Item #${l.item}`, value: 0 }, mine = me && String(l.seller).toLowerCase() === me;
        return `<div class="cit-row"><div class="ico">${it.emoji}</div><div class="txt"><b>${esc(it.name)}${l.amount > 1n ? ` ×${l.amount}` : ''}</b><small>${fmtSend(l.price)} · ✦${it.value * Number(l.amount)} of work · stall #${l.id}</small></div>
          <button type="button" class="cit-mini" data-tip="${mine ? 'Take your lot off the stall' : 'Buy this lot'}" data-lot="${i}" data-do="${mine ? 'cancel' : 'buy'}" ${hasWallet ? '' : 'disabled'}>${mine ? 'Pack up' : 'Buy'}</button></div>`; }).join('') : '<p class="cit-empty">No citadel items on the stalls yet. Be the first to set one out.</p>'}`;
    }
    const vault = Object.entries(held()).filter(([k, c]) => c > 0 && BY[k] && !BY[k].bound);
    return `${tabs}${note}${vault.length ? vault.map(([k, c]) => `<div class="cit-row"><div class="ico">${BY[k].emoji}</div><div class="txt"><b>${esc(BY[k].name)}</b><small>${c} held · ✦${BY[k].value} each</small></div>
      <input type="number" min="1" max="${c}" value="1" aria-label="How many" data-ln="${k}"><input type="number" min="0" step="any" value="${Math.max(1, BY[k].value)}" aria-label="Price in SEND for the lot" data-lp="${k}">
      <button type="button" class="cit-mini" data-tip="Put this item up for sale" data-list="${k}" ${hasWallet ? '' : 'disabled'}>List</button></div>`).join('') : '<p class="cit-empty">Only Vault items can be listed. Bank your pack first.</p>'}`;
  }
  async function onExchangeClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tab) { exTab = b.dataset.tab; ui.sheetBody().innerHTML = exchangeHTML(); return; }
    if (b.dataset.drop) { await sys.act('job', { job: null }); ui.sheetBody().innerHTML = exchangeHTML(); return; }
    // an order is placed here and goes out (from the hero's wallet) when its lot is carried to the buyers' counter
    let order = null;
    try {
      if (b.dataset.lot) { const l = lots[+b.dataset.lot]; order = b.dataset.do === 'buy' ? { do: 'buy', lot: String(l.id), price: String(l.price) } : { do: 'cancel', lot: String(l.id) }; }
      if (b.dataset.list) {
        const k = b.dataset.list, body = ui.sheetBody(), n = Math.max(1, Math.floor(+(body.querySelector(`[data-ln="${k}"]`) || {}).value || 1)), price = String((body.querySelector(`[data-lp="${k}"]`) || {}).value || '0');
        const [w, f = ''] = price.split('.'), wei = BigInt(w || 0) * 10n ** 18n + BigInt((f + '0'.repeat(18)).slice(0, 18) || 0);
        if (wei <= 0n) return ui.toast('Set a price above zero');
        order = { do: 'list', item: k, n, price: wei.toString() };
      }
    } catch (err) { return ui.toast('That price is not a number'); }
    if (!order) return;
    if (!at('exchange')) return ui.toast('Orders are carried by hand inside the Exchange: come in and see the Clerk');
    const r = await sys.act('job', { job: 'exchange', order });
    if (!r || r.ok === false) return;
    ui.closeSheet();
    ui.toast('Heave a lot off the stack and set it on the buyers\' counter: your order goes out then');
  }
  /** An Exchange order whose lot reached the buyers' counter (the server's answer): the hero's wallet sends it now. */
  async function sendOrder(o) {
    try {
      if (o.do === 'list') { await net.exchangeList(o.id, o.n, BigInt(o.price)); ui.toast(`${o.n} ${nameOf(o.item)} set out on the Exchange`); }
      else { const lot = { id: BigInt(o.lot), price: BigInt(o.price || 0) }; await (o.do === 'buy' ? net.exchangeBuy(lot) : net.exchangeCancel(lot)); ui.toast(o.do === 'buy' ? 'Bought: it lands in your wallet' : 'Packed up'); }
      setTimeout(() => sys.refresh(), 4000);
    } catch (err) { ui.toast(err.message); }
  }

  /* ---------- crafting at a station (the Forge; a lit campfire or the Tavern; a shrine or the Sage's Garden) ---------- */
  let craftAt = null, craftAll = false;
  const STATION = { forge: '🔨 The Forge', campfire: '🔥 The cook-fire', shrine: '🕯️ The shrine' };
  /** The job a recipe of `station` is made by here (the Forge's always; a dish at the Tavern's hearth), or null: the
   *  sheet makes it (a campfire out in the land, a shrine). */
  const handsOn = (station) => (station === 'forge' ? 'forge' : station === 'campfire' && at('tavern') ? 'cook' : null);
  const HANDS = { forge: 'Pick it here, then forge it by hand: pump the bellows, strike on the anvil, quench it and hand it to the armsman at the rack.', cook: 'Pick the dish here, then cook it by hand: take the orders at the long table and cook at the hearth.' };
  function openCraft(station) {
    craftAt = station;
    ui.openSheet({ id: 'craft', title: STATION[station] || 'Crafting', sub: 'Inputs come from your pack', html: craftHTML(), onClick: onCraftClick, wide: true });
  }
  function craftHTML() {
    const list = cat.recipes.filter((r) => r.station === craftAt).sort((a, b) => a.level - b.level);
    const lv = (s) => (S.levels && S.levels[s]) || 1, has = (k, n) => ((S.pack && S.pack[k]) || 0) >= n;
    const shown = craftAll ? list : list.filter((r) => r.level <= lv(r.skill) + 10).slice(0, 30);
    const how = handsOn(craftAt), job = S.job && (S.job.job === 'forge' || S.job.job === 'cook') ? S.job : null;
    return `<p class="cit-note">Forging burns its inputs to make something greater. What you make lands in your pack.${how ? ` ${HANDS[how]}` : ''}</p>
      ${job ? `<div class="cit-row"><div class="ico">🔥</div><div class="txt"><b>On order: ${esc(jobWords(job))}</b><small>${job.step ? `${job.step} of ${job.steps.length} done` : 'Not begun'}</small></div><button type="button" class="cit-mini" data-tip="Give up this order" data-drop="1">Drop it</button></div>` : ''}
      ${shown.map((r) => { const it = BY[r.out[0]], okLv = lv(r.skill) >= r.level, okIn = r.inputs.every(([k, n]) => has(k, n));
        return `<div class="cit-row"><div class="ico">${it.emoji}</div><div class="txt"><b>${esc(it.name)}${r.out[1] > 1 ? ` ×${r.out[1]}` : ''}</b><small>${r.inputs.map(([k, n]) => `<span class="need${has(k, n) ? '' : ' miss'}">${n} ${esc((BY[k] || { name: k }).name)}</span>`).join(' + ')} · <span class="need${okLv ? '' : ' miss'}">${esc(r.skill[0].toUpperCase() + r.skill.slice(1))} ${r.level}</span></small></div>
          <button type="button" class="cit-mini" data-tip="Make this from your materials" data-craft="${r.key}" ${okLv && okIn && !S.guest ? '' : 'disabled'}>${how === 'forge' ? 'Forge it' : how === 'cook' ? 'Cook it' : 'Craft'}</button></div>`; }).join('') || '<p class="cit-empty">Nothing to make here yet.</p>'}
      ${!craftAll && list.length > shown.length ? '<button type="button" class="cit-mini" data-tip="List every recipe, even locked ones" data-all="1">Show every recipe</button>' : ''}`;
  }
  async function onCraftClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.all) { craftAll = true; ui.sheetBody().innerHTML = craftHTML(); return; }
    if (b.dataset.drop) { await sys.act('job', { job: null }); ui.sheetBody().innerHTML = craftHTML(); return; }
    const how = handsOn(craftAt);
    if (b.dataset.craft && how) {
      const r = await sys.act('job', { job: how, recipe: b.dataset.craft, n: 1 });
      if (!r || r.ok === false) return;
      ui.closeSheet();
      return ui.toast(how === 'forge' ? 'On the anvil: pump the bellows, strike, quench, and hand it to the armsman' : 'On order: take the orders at the long table, then cook at the hearth');
    }
    if (b.dataset.craft) {
      const r = await sys.act('craft', { recipe: b.dataset.craft, n: 1 });
      if (r && r.ok !== false) ui.toast(`Crafted ${(BY[(cat.recipes.find((x) => x.key === b.dataset.craft) || { out: [''] }).out[0]] || { name: 'it' }).name}`);
      if (ui.sheetOpen('craft')) ui.sheetBody().innerHTML = craftHTML();
    }
  }

  /* ---------- a job's words, and its end (the server's answer on its last station) ---------- */
  function jobWords(j) {
    if (j.job === 'bank') return `bank ${j.items ? listOf(j.items) : 'your pack'}`;
    if (j.job === 'withdraw') return `carry out ${listOf(S.counter) || 'your withdrawal'}`;
    if (j.job === 'forge' || j.job === 'cook') { const R = cat.recipes.find((x) => x.key === j.recipe); return `${j.job === 'forge' ? 'forge' : 'cook'} ${R ? nameOf(R.out[0]) : j.recipe}${j.n > 1 ? ` ×${j.n}` : ''}`; }
    if (j.job === 'exchange') { const o = j.order || {}; return o.do === 'list' ? `list ${o.n} ${nameOf(o.item)} for ${fmtSend(BigInt(o.price))}` : `${o.do === 'buy' ? 'buy' : 'pack up'} stall #${o.lot}`; }
    return j.job;
  }
  function jobDone(j) {
    if (j.error) return ui.toast(j.error);
    if (j.job === 'bank') bankDone(j);
    else if (j.job === 'forge' || j.job === 'cook') ui.toast(`${j.job === 'forge' ? 'Forged' : 'Cooked'}: ${j.made} ${nameOf(j.item)}`);
    else if (j.job === 'exchange') sendOrder(j.order);
    renderBag();
  }

  return { renderBag, openVault, openShop, openExchange, openCraft, worn, gearStats, toolFor, use, wear, lookOf, refreshSheet, BY, jobWords, jobDone, haggled, listOf };
}
