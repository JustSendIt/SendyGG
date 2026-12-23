/* ============================================================================
   Sendy's Kingdom Realm: what every Realm page shares (classic script, load it first).

   - who you are: GET /api/rh/meta/realm (account 0, or the request failing, = a guest
     who plays from localStorage and earns no loot);
   - the server calls (save, kill, spend, fossil, claim, plots) and the relay
     (realmJoin / realmEquip / realmClaimPlot / realmRenewPlot / realmLeavePlot),
     whose calldata ethers encodes (loaded only when a move is made);
   - the realm socket for multiplayer, with the channel shape the world page uses;
   - storage keys (realm_*), kept apart per Send ID;
   - the address: every Realm page is one word (/kingdomrealm, /kingdomfields, /monsterlair, /kingdomsea: js/routes.js),
     and what used to ride in its query (the door you came in by, whose clubhouse, the hub's Armoury and its way back,
     the chain) rides in history.state, handed from page to page in sessionStorage. Old ?area=&from=&plot= addresses
     still read, then are taken off the address.
   The contract between this client, the server and the diamond is the realm spec.
   ============================================================================ */
(function () {
  const Q = new URLSearchParams(location.search);
  const stored = (store, k) => { try { return store.getItem(k); } catch (e) { return null; } };
  // the chain: an old link's ?net=, else the one this tab plays on (js/net.js), else the one last chosen
  const NET_ASKED = Q.get('net') || stored(sessionStorage, 'send.net.tab') || stored(localStorage, 'send.net');
  const TESTNET = NET_ASKED === 'testnet';
  try { sessionStorage.setItem('send.net.tab', TESTNET ? 'testnet' : 'local'); } catch (e) {}
  const NETQ = TESTNET ? '?net=testnet' : '';
  const API = '/api/rh/meta/realm';
  const UNIVERSE = '/world';            // back to Sendy Universe
  const GATE = '/realm';                // the Realm Gate in the main app: SEND moves (buy, craft)
  const HUB = '/kingdomrealm';
  const SEA = '/kingdomsea';
  // the realm's areas by their own names (js/routes.js REALM_AREAS: game/meta/test/routes.test.mjs keeps the two the same)
  const AREA_PATHS = {
    city: 'kingdomcity', fields: 'kingdomfields', woods: 'kingdomwoods', docks: 'kingdomdocks', avenues: 'kingdomavenues',
    cave: 'monsterlair', cave_b1: 'crystaltunnels', cave_b2: 'hollow', workshop: 'blacksmith', arena: 'colosseum',
    stands: 'colosseumstands', clubhouse: 'clubhouse',
  };
  const AREA_OF = {};
  for (const k in AREA_PATHS) AREA_OF[AREA_PATHS[k]] = k;
  const HANDOFF = 'route.next'; // sessionStorage, as js/nav.js hands it

  // where this page is: the path's word, then history.state, the state the last page handed over, an old query
  const here = (() => {
    let st = history.state && typeof history.state === 'object' ? { ...history.state } : {};
    try {
      const next = JSON.parse(sessionStorage.getItem(HANDOFF) || 'null');
      sessionStorage.removeItem(HANDOFF);
      if (next && next.path === location.pathname && Date.now() - next.at < 60000) st = { ...st, ...next.state };
    } catch (e) {}
    const word = location.pathname.slice(1);
    for (const k of ['from', 'plot', 'back']) if (Q.has(k)) st[k] = Q.get(k);
    if (Q.has('create')) st.view = 'create';
    if (Q.has('armory')) st.view = 'armory';
    if (typeof st.back === 'string') st.back = { path: st.back, state: {} };
    const area = AREA_OF[word] || Q.get('area') || (word === SEA.slice(1) ? 'sea' : word === HUB.slice(1) ? 'hub' : null);
    // the address keeps only what isn't the realm's: a tester's switches (?hour=, ?phone=, ...)
    const rest = new URLSearchParams(Q);
    for (const k of ['area', 'from', 'plot', 'create', 'armory', 'back', 'net']) rest.delete(k);
    try { history.replaceState(st, '', location.pathname + (rest.toString() ? '?' + rest : '') + location.hash); } catch (e) {}
    return { area, from: st.from == null ? null : String(st.from), plot: st.plot == null ? null : String(st.plot), view: st.view || null, back: st.back || null };
  })();

  /** Hands `state` to the page at `path` (opened next in this tab). */
  function handOff(path, state) {
    try { sessionStorage.setItem(HANDOFF, JSON.stringify({ path, state, at: Date.now() })); } catch (e) {}
  }
  /**
   * The clean address for a Realm link, with what it carries handed over: an area's own word, the hub, the sea, or a
   * page of the Universe. Takes the old forms too (/realm/world3d/?area=cave&from=fields, /realm/?armory=1, /#world).
   */
  function leaveFor(href, state) {
    const u = new URL(href, location.origin);
    const q = u.searchParams;
    let path = u.pathname;
    const carry = { ...(state || {}) };
    if (q.has('from')) carry.from = q.get('from');
    if (q.has('plot')) carry.plot = q.get('plot');
    if (q.has('armory')) carry.view = 'armory';
    if (q.has('create')) carry.view = 'create';
    if (/^\/realm\/world3d\/?/.test(path)) path = '/' + (AREA_PATHS[q.get('area')] || AREA_PATHS.fields);
    else if (/^\/realm\/sea3d\/?/.test(path)) path = SEA;
    else if (/^\/realm\/(index\.html)?$/.test(path)) path = HUB;
    else if (path === '/' && /^#(world|loc\/realm)/.test(u.hash)) path = u.hash === '#world' ? UNIVERSE : GATE;
    if (path === GATE) carry.tab = 'play';
    if (Object.keys(carry).length) handOff(path, carry);
    // a guest playing the Realm has chosen to look round as a guest: the Universe's pages (the Realm's lands among
    // them) don't put its sign-up title in the way again this visit (js/main.js title.guest); the guest chip asks for
    // the sign-up instead (guestChip)
    if (R.me && R.me.guest) try { sessionStorage.setItem('title.guest', '1'); } catch (err) {}
    return path;
  }
  /** Goes to a Realm link (leaveFor). */
  function go(href, state) { location.href = leaveFor(href, state); }
  // a link inside the Realm hands over what it carries (data-from: the door it comes in by)
  addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.origin !== location.origin || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href');
    const clean = leaveFor(href, a.dataset.from ? { from: a.dataset.from } : null);
    if (clean !== href) a.href = clean;
  }, true);

  async function call(path, body) {
    const res = await fetch(API + path + NETQ, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error || `The server said ${res.status}`), { status: res.status, body: j });
    return j;
  }

  /* ---------- who you are ---------- */
  const GUEST = { account: 0, name: null, module: false, hero: null, loadout: null, stats: null, owned: {}, plot: null, save: null, loot: {}, held: {} };
  let mePromise = null;
  function me(fresh) {
    if (mePromise && !fresh) return mePromise;
    mePromise = fetch(API + NETQ, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json().then((d) => ({ d, online: true }), () => ({ d: null, online: false })) : { d: null, online: false }), () => ({ d: null, online: false }))
      .then(({ d, online }) => {
        const m = Object.assign({}, GUEST, d && typeof d === 'object' ? d : {});
        m.owned = m.owned || {}; m.loot = m.loot || {}; m.held = m.held || {};
        m.guest = !(Number(m.account) > 0);
        m.online = online; // the server answered: the socket is worth opening
        R.me = m;
        return m;
      });
    return mePromise;
  }

  // localStorage keys: a guest's progress and each Send ID's cache never mix
  const key = (k) => (R.me && !R.me.guest ? `realm_${R.me.account}_${k}` : `realm_${k}`);
  const load = (k) => { try { return JSON.parse(localStorage.getItem(key(k))); } catch (e) { return null; } };
  const store = (k, v) => { try { if (v == null) localStorage.removeItem(key(k)); else localStorage.setItem(key(k), JSON.stringify(v)); } catch (e) {} };

  /* ---------- the off-chain save (signed-in only, debounced) ---------- */
  let pending = null, timer = 0;
  function save(s) {
    if (!R.me || R.me.guest || !R.me.online) return;
    pending = s;
    clearTimeout(timer);
    timer = setTimeout(flush, 2500);
  }
  function flush() {
    clearTimeout(timer);
    if (!pending) return;
    const body = JSON.stringify({ save: pending });
    pending = null;
    if (body.length > 64000) return; // over the server's 64 KB: keep the last one that fitted
    fetch(API + '/save' + NETQ, { method: 'POST', headers: { 'content-type': 'application/json' }, body, credentials: 'same-origin', keepalive: true }).catch(() => {});
  }
  addEventListener('pagehide', flush);

  /* ---------- the catalogue (ids are 1-based positions) ---------- */
  let catP = null;
  function catalogue() {
    catP = catP || fetch('/meta/realm-catalogue.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((c) => {
      if (!c) return { items: [], materials: [], recipes: [], ids: {}, item: {} };
      c.ids = {}; c.item = {};
      c.items.forEach((it, i) => { c.ids[it.key] = i + 1; c.item[it.key] = it; });
      return c;
    });
    return catP;
  }

  /* ---------- the relay: on-chain moves with no wallet pop-up ---------- */
  const ABI = [
    'function realmJoin(uint8 cls, uint8 skin, uint8 hairStyle, uint8 hairColor, string name)',
    'function realmEquip(uint16[7] items)',
    'function realmClaimPlot(uint256 plot)',
    'function realmRenewPlot()',
    'function realmLeavePlot()',
  ];
  // the game's own ethers build is an ES module (the main app imports it), so it comes in by a dynamic import
  let ethersP = null;
  function loadEthers() {
    ethersP = ethersP || import('/vendor/ethers.min.js').catch(() => {
      ethersP = null;
      throw new Error('Could not load the encoder, try again');
    });
    return ethersP;
  }
  async function relay(fn, args) {
    const ethers = await loadEthers();
    const Iface = ethers.Interface || (ethers.utils && ethers.utils.Interface);
    const data = new Iface(ABI).encodeFunctionData(fn, args || []);
    const res = await fetch('/api/rh/relay' + NETQ, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }), credentials: 'same-origin',
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) throw Object.assign(new Error(j.error || `The relay said ${res.status}`), { status: res.status, body: j });
    return j; // { hash, fn }
  }
  const CLASSES = ['knight', 'mage', 'ranger', 'rogue'], STYLES = ['short', 'long', 'bald'];
  const join = (h) => relay('realmJoin', [CLASSES.indexOf(h.cls), h.skin | 0, STYLES.indexOf(h.hs), h.hc | 0, String(h.name).trim()]);
  // the seven slots in the diamond's order, as catalogue ids (0 = empty)
  async function equipIds(equipment) {
    const c = await catalogue();
    return ['head', 'eyes', 'body', 'rhand', 'lhand', 'feet', 'pet'].map((s) => (equipment && c.ids[equipment[s]]) || 0);
  }
  let equipTimer = 0, equipLast = '';
  // debounced: the last outfit wins; resolves when sent (or skipped)
  function equip(equipment, cb, delay) {
    clearTimeout(equipTimer);
    equipTimer = setTimeout(async () => {
      try {
        const ids = await equipIds(equipment), k = ids.join();
        if (k === equipLast) return cb && cb(null, null);
        const r = await relay('realmEquip', [ids]);
        equipLast = k;
        if (cb) cb(null, r);
      } catch (e) { if (cb) cb(e); }
    }, delay === undefined ? 1500 : delay);
  }
  // the hero is on-chain: the relay keeps its outfit
  const chainHero = () => !!(R.me && !R.me.guest && R.me.module && R.me.hero);

  // gear rules: commons are free for every hero; anything rarer only once you hold it
  const isCommon = (id) => typeof GAME !== 'undefined' && GAME.ITEMS[id] && GAME.ITEMS[id].rarity === 'common';
  const canWear = (id) => isCommon(id) || !!(R.me && R.me.owned && R.me.owned[id] > 0);

  // a hero from the GET (on-chain look + loadout) in the shape the game draws
  function heroLook(m) {
    if (!m || !m.hero) return null;
    const eq = {};
    for (const [s, id] of Object.entries(m.loadout || {})) if (id) eq[s] = id;
    return { name: m.hero.name || m.name || 'Hero', cls: m.hero.cls, skin: m.hero.skin | 0, hs: m.hero.hs, hc: m.hero.hc | 0, equipment: eq };
  }
  // the character this page plays: the on-chain hero, else the one kept on this device
  function character() {
    const local = load('character');
    if (chainHero()) {
      const h = heroLook(R.me);
      // an outfit changed on this device a moment ago may not be mined yet: show it meanwhile
      const eq = local && local.at && Date.now() - local.at < 120000 && local.equipment ? local.equipment : h.equipment;
      const worn = {};
      for (const [s, id] of Object.entries(eq || {})) if (id && canWear(id)) worn[s] = id;
      return Object.assign(h, { equipment: worn });
    }
    return local;
  }

  /* ---------- the realm socket, in the channel shape the world page uses ---------- */
  function channel(room) {
    const handlers = {};
    const ch = {
      id: null, name: null, guest: true, ws: null, ready: null, tries: 0,
      on(_type, { event }, fn) { handlers[event] = fn; return ch; },
      send({ event, payload }) {
        if (ch.guest || !ch.ws || ch.ws.readyState !== 1) return; // a guest receives but sends nothing
        const s = JSON.stringify({ e: event, p: payload });
        if (s.length <= 4096) ch.ws.send(s);
      },
      subscribe(cb) { ch.ready = cb; open(); return ch; },
    };
    function open() {
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rh/realm?room=${encodeURIComponent(room)}${TESTNET ? '&net=testnet' : ''}`;
      let ws;
      try { ws = new WebSocket(url); } catch (e) { return; }
      ch.ws = ws;
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (!m || typeof m !== 'object') return;
        if (m.e === 'hello') {
          ch.id = m.id; ch.name = m.name; ch.guest = !!m.guest; ch.tries = 0;
          if (ch.ready) ch.ready('SUBSCRIBED');
          return;
        }
        const fn = handlers[m.e];
        if (!fn) return;
        const payload = m.p && typeof m.p === 'object' ? m.p : {};
        if (payload.id === undefined && m.id !== undefined) payload.id = m.id;
        if (payload.name === undefined && m.name !== undefined) payload.name = m.name;
        try { fn({ payload }); } catch (e) { /* one bad frame never stops the rest */ }
      };
      ws.onclose = () => {
        if (ch.ws !== ws) return;
        ch.ws = null;
        if (ch.ready) ch.ready('CLOSED');
        const wait = Math.min(30000, 2000 * 2 ** ch.tries++);
        setTimeout(open, wait);
      };
    }
    return ch;
  }

  /* ---------- the guest chip ---------- */
  function guestChip(where) {
    if (!R.me || !R.me.guest || document.getElementById('realmGuest')) return;
    const a = document.createElement('a');
    a.id = 'realmGuest';
    a.className = 'realm-guest';
    a.href = UNIVERSE;
    a.dataset.tip = 'Sign in with SendRH.com (or make an account there, free) to keep your hero and earn loot';
    a.textContent = 'Playing as a guest · sign in with SendRH.com to save and earn loot';
    a.addEventListener('click', () => { // to Sendy Universe's sign-in: SendRH.com where it's set up (js/engine/title.js)
      try { sessionStorage.removeItem('title.guest'); sessionStorage.setItem('title.signup', '1'); } catch (err) {}
    });
    (where || document.body).appendChild(a);
  }

  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const R = window.REALM = {
    TESTNET, NETQ, UNIVERSE, GATE, HUB, SEA, AREA_PATHS, here, leaveFor, go, ready: me, key, load, store, save, flush, catalogue, relay, join, equip, equipIds,
    chainHero, isCommon, canWear, heroLook, character, channel, guestChip, fmt,
    kill: (monster, area) => call('/kill', { monster, area }),
    spend: (use) => call('/spend', { use }),
    fossil: (found) => call('/fossil', { found }),
    claim: () => call('/claim', {}),
    plots: () => call('/plots'),
    me: null, // the GET's answer once REALM.ready() has resolved
  };
})();
