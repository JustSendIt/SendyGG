/* ============================================================================
   The Realm's hub: the character creator, Home and the Armoury.

   Who you are comes from REALM.ready() (realm.js). A guest keeps the hero on this
   device; a signed-in player whose world has the realm module saves it on-chain
   through the relay (realmJoin), and the Armoury's outfit goes the same way
   (realmEquip, debounced). Commons are free for every hero; anything rarer is
   worn only once the Send ID holds it, else it links to the Realm Gate.
   The hero is drawn as its Sendling in 3D by lib/hub3d.js (show3d below), which also fills the look rows.
   ============================================================================ */
(function () {
  // the hub's own sounds (the game's one mixer, /js/sfx.js: the 🔊's switches apply): a look picked, a dice roll, a piece
  // worn, the hero saved; a button's tap is the page's (engine/audiobtn.js uiClicks)
  let SFX = null;
  import('/js/sfx.js').then((m) => { SFX = m.SFX; }).catch(() => {});
  const snd = (name) => { try { SFX?.play(name); } catch (e) {} };
  const CLASSES = [['knight', 'Knight'], ['mage', 'Mage'], ['ranger', 'Ranger'], ['rogue', 'Rogue']];
  const STYLES = ['short', 'long', 'bald'], SKINS = 5, EYE_COLOURS = 6; // the diamond's skin 0..4, hair style, hair colour 0..5
  const { ITEMS, SLOTS, STAT_KEYS, STAT_LABELS, SLOT_LABELS, SLOT_ICONS, BASE, RARITIES, RARITY_ORDER, defaultEquipment, migrateEquipment, computeStats, computePower } = GAME;
  // the hero in 3D in a spot on the page (lib/hub3d.js draws it there)
  const show3d = (el, look) => { window.REALM_HERO = { el, look: JSON.parse(JSON.stringify(look)) }; dispatchEvent(new Event('realm-hero')); };
  const icon = (id) => (window.REALM_ICON ? window.REALM_ICON(id) : '') || '/img/logo-mark-sm.png'; // its Sendy piece's (lib/hub3d.js)

  const S = { name: 'Aldric', cls: 'knight', skin: 1, hs: 'short', hc: 1, equipment: defaultEquipment('knight') };
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  let CAT = { items: [], materials: [], item: {}, ids: {} };
  const ready = REALM.ready();
  REALM.catalogue().then((c) => { CAT = c; if (!$('armory').hidden) renderArmory(); if (!$('home').hidden) buildHome(); });

  $('cls').innerHTML = CLASSES.map(([k, n]) => `<button type="button" class="opt cls" data-tip="Pick this class" data-k="cls" data-v="${k}"><span class="mini" data-mini="${k}"></span><span>${n}</span></button>`).join('');

  function update() {
    $('saveMsg').textContent = '';
    if (!$('creator').hidden) show3d($('big'), S);
    document.querySelectorAll('[data-k]').forEach((b) => b.setAttribute('aria-pressed', String(String(S[b.dataset.k]) === b.dataset.v)));
    const label = CLASSES.find(([k]) => k === S.cls)[1];
    $('caption').innerHTML = `${esc(S.name.trim() || 'Unnamed')}<small>${label}</small>`;
  }

  $('creator').addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const k = b.dataset.k;
    S[k] = (k === 'skin' || k === 'hc') ? Number(b.dataset.v) : b.dataset.v;
    if (k === 'cls') S.equipment = defaultEquipment(S.cls);
    snd(k === 'cls' ? 'reveal' : 'select');
    update();
  });
  $('name').addEventListener('input', (e) => { S.name = e.target.value; update(); });
  $('rand').addEventListener('click', () => {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    S.cls = pick(CLASSES)[0]; S.equipment = defaultEquipment(S.cls); S.skin = Math.floor(Math.random() * SKINS);
    S.hs = pick(STYLES); S.hc = Math.floor(Math.random() * EYE_COLOURS);
    snd('swap');
    update();
  });

  function show(name) {
    ['landing', 'creator', 'home', 'armory'].forEach((n) => { $(n).hidden = n !== name; });
    $('bg').classList.toggle('dim', name !== 'landing');
    if (name === 'creator') show3d($('big'), S);
    window.scrollTo(0, 0);
  }

  const player = { username: '', hasChar: false };
  const MAT_NAMES = () => Object.fromEntries((CAT.materials || []).map((m) => [m.key, m.name]));
  // what's in the bag: coins from the save (this device's newest copy first), materials
  // from the server's loot for a signed-in player (they are server-kept), else the local bag
  function fieldBag() {
    const m = REALM.me || {}, local = REALM.load('field');
    const fresh = local && local.at && Date.now() - local.at < 600000;
    const f = !m.guest && m.save && !fresh ? { coins: m.save.field && m.save.field.coins, bag: m.save.bag } : local || {};
    const coins = f.coins !== undefined ? f.coins : f.gold || 0;
    const names = MAT_NAMES(), mats = m.guest ? f.bag || {} : m.loot || {};
    const rows = Object.entries(mats).filter(([id, n]) => names[id] && n > 0).map(([id, n]) => [names[id], n]);
    const held = m.guest ? [] : Object.entries(m.held || {}).filter(([id, n]) => names[id] && n > 0).map(([id, n]) => [`${names[id]} (on-chain)`, n]);
    return [['\u{1FA99} Coins', coins], ...rows, ...held];
  }
  function buildHome() {
    $('bag').innerHTML = fieldBag().map(([n, q], i) => `<li><span>${esc(n)}</span><span class="meta">${i === 0 ? REALM.fmt(q) : `x${q}`}</span></li>`).join('');
    if (window.realmMap) window.realmMap.draw(); // the Kingdom's map and the realm's quests (lib/hubmap.js)
  }

  function renderHome() {
    show3d($('hSprite'), S);
    $('hName').textContent = S.name.trim() || player.username;
    $('hClass').textContent = CLASSES.find(([k]) => k === S.cls)[1] + (REALM.chainHero() ? ' · on-chain hero' : '');
    $('homeWho').textContent = player.username;
    const f = REALM.load('field') || {};
    const xp = (f.xp || 0), lvl = 1 + Math.floor(xp / 100);
    const lv = document.querySelector('.lvl');
    if (lv) lv.innerHTML = `<span>Level ${lvl}</span><span>${xp % 100} / 100 XP</span>`;
    const bar = document.querySelector('.card .bar i');
    if (bar) bar.style.width = `${xp % 100}%`;
    buildHome();
  }
  // outfits only hold what this hero may wear (commons, and rarer gear the Send ID holds)
  function keepWearable(eq) {
    const out = {};
    for (const s of SLOTS) if (eq && eq[s] && ITEMS[eq[s]] && REALM.canWear(eq[s])) out[s] = eq[s];
    return out;
  }
  function keepLocal() { REALM.store('character', { ...S, at: Date.now() }); }

  function enterGame() {
    const m = REALM.me;
    player.username = m.guest ? 'Guest' : (m.name || `Send ID #${m.account}`);
    $('who').textContent = player.username;
    const c = REALM.character();
    if (c) {
      Object.assign(S, { name: c.name || 'Hero', cls: c.cls || 'knight', skin: c.skin | 0, hs: c.hs || 'short', hc: c.hc | 0 });
      S.equipment = keepWearable(migrateEquipment({ ...(c.equipment || defaultEquipment(S.cls)) }));
      player.hasChar = true;
      keepLocal();
      $('name').value = S.name;
      update();
      renderHome();
      if (VIEW === 'armory') { armDirty = false; $('armSaved').textContent = ''; renderArmory(); show('armory'); }
      else show('home');
    } else {
      update();
      show('creator');
    }
  }

  // view 'create' goes straight to the creator, 'armory' to the Armoury (history.state, realm.js); the world's Gear
  // button sends you here with back: the world page you were on, and Back returns you there.
  const VIEW = REALM.here.view;
  const BACK = (() => { const b = REALM.here.back; return b && typeof b.path === 'string' && /^\/(realm\/[\w/?=&.%-]*|[a-z]+)$/.test(b.path) ? b : null; })();
  $('enter').addEventListener('click', async () => {
    await ready;
    enterGame();
  });
  // a player with a hero goes straight to Home (or the view asked for); only a first visit sees the landing
  ready.then((m) => {
    REALM.guestChip();
    if (m.guest) $('saveMsg').dataset.guest = '1';
    if (VIEW === 'create' || VIEW === 'armory' || REALM.character()) enterGame();
    else show('landing');
  });

  $('save').addEventListener('click', async () => {
    const name = S.name.trim();
    const bytes = new TextEncoder().encode(name).length;
    if (!bytes || bytes > 16) { $('saveMsg').textContent = 'Pick a name of 1 to 16 letters'; return; }
    S.name = name;
    const m = REALM.me || {};
    if (!m.guest && m.module) {
      $('saveMsg').textContent = 'Saving your hero on-chain…';
      $('save').disabled = true;
      try {
        await REALM.join(S);
        m.hero = { cls: S.cls, skin: S.skin, hs: S.hs, hc: S.hc, name: S.name };
        if (!m.loadout) m.loadout = { ...S.equipment };
      } catch (err) {
        $('saveMsg').textContent = err.message;
        $('save').disabled = false;
        return;
      }
      $('save').disabled = false;
    }
    player.hasChar = true;
    keepLocal();
    snd('success');
    renderHome();
    show('home');
  });
  $('edit').addEventListener('click', () => show('creator'));
  $('back').addEventListener('click', () => show(player.hasChar ? 'home' : 'landing'));

  let armTab = 'head';
  let armDirty = false, armSending = null;
  const STAT_MAX = { hp: 250, atk: 30, def: 30, mag: 30, spd: 20 };

  function renderArmory() {
    const eq = S.equipment;
    show3d($('aSprite'), S);
    $('aName').textContent = S.name.trim() || player.username;
    $('aClass').textContent = CLASSES.find(([k]) => k === S.cls)[1];
    $('aPwr').textContent = 'PWR ' + computePower(S.cls, eq);

    // a signed-in hero's base stats are the chain's (realmStatsOf), less what it wears there
    const total = computeStats(S.cls, eq);
    $('aStats').innerHTML = STAT_KEYS.map((k) => {
      const bonus = total[k] - BASE[S.cls][k];
      const pct = Math.min(100, Math.round(total[k] / STAT_MAX[k] * 100));
      const bHtml = bonus ? ` <em class="${bonus < 0 ? 'down' : ''}">${bonus > 0 ? '+' : ''}${bonus}</em>` : '';
      return `<div class="trait" data-stat="${k}"><span class="trait-lbl">${STAT_LABELS[k]}</span><div class="trait-bar"><i style="width:${pct}%"></i></div><span class="trait-val">${total[k]}${bHtml}</span></div>`;
    }).join('');

    $('aSlotTabs').innerHTML = SLOTS.map((slot) =>
      `<button type="button" class="slot-tab" data-tip="Show items for ${esc(SLOT_LABELS[slot])}" data-tab="${slot}" aria-pressed="${armTab === slot}"${eq[slot] ? ' data-filled' : ''}><span class="tab-ico">${SLOT_ICONS[slot]}</span>${SLOT_LABELS[slot]}<span class="eq-dot"></span></button>`
    ).join('');
    $('aSlotTitle').textContent = 'Select ' + SLOT_LABELS[armTab] + ' Item';

    // a hand tab lists every hand item — a sword can go in the left hand, a shield in the right
    const list = Object.keys(ITEMS).filter((id) => GAME.fits(ITEMS[id], armTab));
    list.sort((a, b) => RARITY_ORDER.indexOf(ITEMS[a].rarity) - RARITY_ORDER.indexOf(ITEMS[b].rarity));
    const ipwr = (it) => { let p = RARITIES[it.rarity].power; STAT_KEYS.forEach((k) => { p += it.stats[k] || 0; }); return p; };

    $('aItems').innerHTML = list.map((id) => {
      const it = ITEMS[id];
      if (!REALM.canWear(id)) { // not held: the Realm Gate sells it for SEND (or crafts it on-chain)
        const c = CAT.item[id], price = c && c.price ? `Get it for ${REALM.fmt(c.price)} SEND` : 'Get it at the Realm Gate';
        return `<a class="icard locked ${it.rarity}" href="${REALM.GATE}" title="${esc(it.name)}: not in your wallets yet">`
          + `<span class="icard-lock" aria-hidden="true">\u{1F512}</span>`
          + `<img class="icard-img" src="${icon(id)}" alt="" width="48" height="48">`
          + `<b class="icard-name">${it.name}</b>`
          + `<span class="icard-rarity">${RARITIES[it.rarity].label}</span>`
          + `<span class="icard-buy">${price} ↗</span></a>`;
      }
      return `<button type="button" class="icard ${it.rarity}" data-tip="Equip ${esc(it.name)}" data-equip="${id}" aria-pressed="${eq[armTab] === id}">`
        + `<img class="icard-img" src="${icon(id)}" alt="" width="48" height="48">`
        + `<b class="icard-name">${it.name}</b>`
        + `<span class="icard-rarity">${RARITIES[it.rarity].label}</span>`
        + `<span class="icard-pwr">PWR +${ipwr(it)}</span></button>`;
    }).join('')
    + `<button type="button" class="icard unequip" data-tip="Take off what is in this slot" data-equip="" aria-pressed="${!eq[armTab]}">`
    + `<span class="icard-icon" style="opacity:0.3">❌</span>`
    + `<b class="icard-name">No Item</b><span class="icard-rarity" style="background:transparent;color:var(--dim)">Unequip</span>`
    + `<span class="icard-pwr">PWR +0</span></button>`;
    $('armNote').textContent = REALM.me && REALM.me.guest
      ? 'Commons are free for every hero. Sign in at Sendy’s Universe to wear rarer gear.'
      : REALM.chainHero() ? 'Your outfit is kept on-chain. Commons are free; rarer gear once your wallets hold it.' : 'Commons are free for every hero.';
  }

  // the outfit: always on this device; on-chain too (relayed) for an on-chain hero
  function persistArmory(now) {
    keepLocal();
    if (!REALM.chainHero()) { $('armSaved').textContent = 'Saved'; armDirty = false; return Promise.resolve(); }
    $('armSaved').textContent = 'Saving on-chain…';
    armSending = new Promise((done) => REALM.equip(S.equipment, (err) => {
      $('armSaved').textContent = err ? err.message : 'Saved on-chain';
      if (!err) { armDirty = false; if (REALM.me) REALM.me.loadout = { ...S.equipment }; }
      armSending = null;
      done();
    }, now ? 0 : undefined));
    return armSending;
  }

  $('armory').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab], [data-equip]');
    if (!t) return;
    if ('tab' in t.dataset) { armTab = t.dataset.tab; renderArmory(); return; }
    if ('equip' in t.dataset) {
      const id = t.dataset.equip;
      if (id && !REALM.canWear(id)) return;
      S.equipment[armTab] = (id && S.equipment[armTab] !== id) ? id : null;
      snd(S.equipment[armTab] ? 'hammer' : 'back');
      if (!S.equipment[armTab]) delete S.equipment[armTab];
      // one item, one hand: moving it to this hand takes it out of the other
      const other = armTab === 'rhand' ? 'lhand' : armTab === 'lhand' ? 'rhand' : null;
      if (other && id && S.equipment[armTab] === id && S.equipment[other] === id) delete S.equipment[other];
      armDirty = true;
      renderArmory();
      persistArmory(false);
    }
  });
  $('armoryBtn').addEventListener('click', () => { armDirty = false; $('armSaved').textContent = ''; renderArmory(); show('armory'); });
  $('armBack').addEventListener('click', async () => {
    if (armDirty) await persistArmory(true);
    else if (armSending) await armSending;
    if (BACK) { REALM.go(BACK.path, BACK.state); return; } // back to the world you came from
    renderHome(); update(); show('home');
  });

  buildHome();
  update();
  // lib/hub3d.js re-marks the look rows it builds, and redraws the Armoury once the Sendy icons are known
  window.realmHub = { update, refresh() { if (!$('armory').hidden) renderArmory(); } };
})();
