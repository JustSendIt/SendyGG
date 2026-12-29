// The loading screen every world shares (Sendy's Universe, a land like the Sendlands, the Kingdom Realm's pages): up
// from the first paint, filled in as the world is built, gone after its first frame. Sendy waits with you (tap him:
// he hops; tap the sparks drifting by: they're yours to catch), a rocket fills the bar stage by stage, and a tip or
// one of the Sendlands' lessons turns over every few seconds. A classic script and a module both (no import/export):
// the realm's pages load it with <script>, the app with import; either way it's window.SendyLoading.
//
//   SendyLoading.open({ where, tips, only })   shows it (once; again returns the same one); `only`: the tips given, alone
//   SendyLoading.step(label, pct)        a stage: the bar to pct, its label; resolves once the browser has painted it
//   SendyLoading.tick(pct)               mid-stage progress
//   SendyLoading.done()                  fills the bar, "Send it!", fades out
//   SendyLoading.fail(msg)               says what went wrong (and to reload)
//   SendyLoading.hold(on)                out of sight while the launch pad shows over it (the pad shows its progress:
//                                        .pct, .stage, .where), back if it's still loading once the pad goes
//   SendyLoading.rename(where)           the world's own name, once it's known (a World Kit world's, from its document)
//
// Every world names itself here (the owner, 2026-12-06: "make sure all worlds that users are entering into have their
// name in the loading screen"): the app's worlds and lands by main.js, the realm's world3d pages by their loader, and a
// page of its own (golf, a sport, racing, the Kingdom Realm's hub) by its <script src="/js/meta/loading.js"
// data-where="…">: up at the first paint, named for the page (`data-names`: a name for each page word, a page that is
// several: the sports), gone once the page has loaded and drawn. A game's page gives its own tips (`data-tips`, a JSON
// list): those alone, never the world's keys (Space to fly is not racing's).
//
// Behind it all: clips of the game (the owner, 2026-12-29: "have video clips from all different features of Sendy.gg
// playing on a loops as the background"): CUTS of them in each shape (media/loading/wide-0.mp4 and its still wide-0.webp …;
// made by tools/loading-clips/), a loading screen each, the next one the next time. It must never make loading slower: the
// still is one small picture, last in line; the clip (0.7 MB, played round and round) is asked for only on a line and a
// device with plenty to spare, in a pause between the game's own files (else the still drifts slowly, by CSS alone, and with
// reduced motion it stands still), and it's let go, with its decoder and its download, the moment loading is done.
(() => {
  if (window.SendyLoading) return;
  performance.setResourceTimingBufferSize?.(4000); // (the world is made of more files than the 250 a page keeps count of)
  const FILM = '/media/loading/', CUTS = 14;
  const TIPS = [
    'Double-tap Space to fly. Space climbs, S dives forward and down.',
    'Tap W twice for nitro. Flying or on a road, it never runs out.',
    'Press V to switch between the free camera, over the shoulder and first person.',
    'In over-the-shoulder and first person, everything you throw, swing or cast goes where the crosshair points.',
    'A well-timed guard is a parry: the next hit is a riposte.',
    'Double-tap A or D to dodge sideways.',
    'The Menu (M or Tab) finds every place, feature and verb.',
    'In the Sendlands, only the Citadel is safe. Bank your pack at the Vault before you head out.',
    'Nobody who asks for your seed phrase is on your side.',
    'A yield far higher than everywhere else usually means a higher risk.',
    'Breathe in for four, hold for four, out for six. A calm hero reads the tell.',
    'Risk only what you can afford to lose: in the wilds, and in markets.',
    'Deep pools barely move on a big trade. Shallow ones slip.',
    'Proof of work: finding the nonce is hard, checking it is easy.',
    'Every item in the Sendlands is earned by play, then banked on the diamond.',
  ];
  const css = `
  .sl-load { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: end center; padding: 16px 16px max(4vh, calc(14px + env(safe-area-inset-bottom, 0px))); box-sizing: border-box; overflow: hidden; color: #fff;
    background: radial-gradient(120% 80% at 50% 110%, #f4f6f0 0%, #5d6b48 14%, #1b2511 34%, #090d06 64%, #040604 100%); transition: opacity 0.5s ease;
    font-family: 'Rubik', system-ui, sans-serif; -webkit-user-select: none; user-select: none; touch-action: manipulation; }
  .sl-load.gone { opacity: 0; pointer-events: none; }
  .sl-load.held { display: none; }
  .sl-load .sl-film, .sl-load .sl-film > *, .sl-load .sl-shade { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
  .sl-load .sl-film > * { opacity: 0; transition: opacity 0.9s ease; }
  .sl-load .sl-film > .on { opacity: 1; }
  .sl-load .sl-film > .drift { animation: sl-slow 9s ease-out both; }
  @keyframes sl-slow { from { transform: scale(1.01); } to { transform: scale(1.09) translate(-1.2%, 0.8%); } }
  .sl-load .sl-shade { opacity: 0; transition: opacity 0.9s ease; background: linear-gradient(to top, rgba(4, 7, 4, 0.9) 0%, rgba(4, 7, 4, 0.78) 26%, rgba(4, 7, 4, 0.4) 44%, rgba(4, 7, 4, 0) 62%); }
  @media (max-height: 520px) { .sl-load .sl-shade { background: linear-gradient(to top, rgba(4, 7, 4, 0.9) 0%, rgba(4, 7, 4, 0.74) 40%, rgba(4, 7, 4, 0.36) 62%, rgba(4, 7, 4, 0) 84%); } }
  .sl-load.filmed .sl-shade { opacity: 1; }
  .sl-load.filmed .sl-stars, .sl-load.filmed .sl-sun, .sl-load.filmed .sl-grid { display: none; }
  .sl-load.filmed .sl-step, .sl-load.filmed .sl-pct, .sl-load.filmed .sl-score { text-shadow: 0 1px 3px rgba(4, 7, 4, 0.9); }
  .sl-load .sl-grid { position: absolute; left: -50%; right: -50%; bottom: 0; height: 42%; transform: perspective(320px) rotateX(62deg); transform-origin: 50% 100%;
    background-image: linear-gradient(rgba(198, 240, 0, 0.55) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.5) 1px, transparent 1px);
    background-size: 44px 44px; animation: sl-grid 1.6s linear infinite; mask-image: linear-gradient(transparent, #000 40%); -webkit-mask-image: linear-gradient(transparent, #000 40%); }
  @keyframes sl-grid { to { background-position: 0 44px, 0 0; } }
  .sl-load .sl-stars { position: absolute; inset: 0 0 45% 0; background-image: radial-gradient(1.5px 1.5px at 12% 22%, #fff, transparent), radial-gradient(1.5px 1.5px at 72% 14%, #fff, transparent),
    radial-gradient(1px 1px at 38% 40%, #fff, transparent), radial-gradient(2px 2px at 86% 34%, #c6f000, transparent), radial-gradient(1px 1px at 22% 62%, #fff, transparent),
    radial-gradient(1.5px 1.5px at 56% 8%, #ffffff, transparent), radial-gradient(1px 1px at 92% 66%, #fff, transparent); animation: sl-twinkle 3s ease-in-out infinite alternate; }
  @keyframes sl-twinkle { from { opacity: 0.55; } to { opacity: 1; } }
  .sl-load .sl-sun { position: absolute; left: 50%; bottom: 36%; width: min(54vw, 340px); aspect-ratio: 1; transform: translateX(-50%); border-radius: 50%;
    background: repeating-linear-gradient(#ffb340 0 9%, #040604 9% 11%) , linear-gradient(#ffb340, #f4f6f0); opacity: 0.38; filter: blur(0.5px);
    mask-image: linear-gradient(#000 55%, transparent 100%); -webkit-mask-image: linear-gradient(#000 55%, transparent 100%); }
  .sl-load .sl-card { position: relative; display: grid; grid-template-columns: 1fr auto minmax(0, auto) 1fr; justify-items: center; gap: 9px 14px; width: min(620px, 100%); text-align: center; }
  .sl-load .sl-card > * { grid-column: 1 / -1; }
  .sl-load .sl-card > .sl-sendy { grid-area: 1 / 2 / 3 / 3; }
  .sl-load .sl-card > .sl-where { grid-area: 1 / 3; place-self: end start; }
  .sl-load .sl-card > .sl-title { grid-area: 2 / 3; place-self: start; text-align: left; }
  .sl-load .sl-where { font: 400 max(var(--text-floor, 14px), 15px)/1 'Luckiest Guy', system-ui, sans-serif; letter-spacing: 1px; color: #c6f000; text-shadow: 0 2px 0 #0c1207; }
  .sl-load .sl-title { font: 400 max(var(--text-floor, 14px), clamp(28px, 6vw, 50px))/1 'Luckiest Guy', system-ui, sans-serif; letter-spacing: 1px;
    text-shadow: 0 4px 0 #0c1207, 0 0 24px rgba(255, 255, 255, 0.45); }
  .sl-load .sl-sendy { position: relative; width: clamp(88px, 13vw, 116px); aspect-ratio: 1; cursor: pointer; border: 0; padding: 0; background: none;
    animation: sl-bob 2.2s ease-in-out infinite; filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.45)); }
  /* Sendy's own art: the idle loop is a strip of 30 frames down (img/sendy-idle.webp), each reaction --n
     frames across, drawn --k times as big (img/sendy/sendy-act-*.webp), played as sprite sheets */
  .sl-load .sl-sendy i { position: absolute; inset: 0; background: url(/img/sendy-idle.webp) 0 0 / 100% 3000% no-repeat; animation: sl-idle 1.6s steps(29) infinite; pointer-events: none; }
  .sl-load .sl-sendy i.act { inset: calc((1 - var(--k)) * 50%); background-size: calc(var(--n) * 100%) 100%; animation: sl-act 0.95s steps(var(--n), jump-none) forwards; }
  @keyframes sl-idle { to { background-position: 0 100%; } }
  @keyframes sl-act { to { background-position: 100% 0; } }
  .sl-load .sl-sendy.hop { animation: sl-hop 0.6s cubic-bezier(.3, 1.6, .5, 1); }
  @keyframes sl-bob { 50% { transform: translateY(-8px) rotate(-2deg); } }
  @keyframes sl-hop { 0% { transform: scale(1, 1); } 20% { transform: scale(1.15, 0.85); } 55% { transform: translateY(-46px) rotate(360deg) scale(0.95, 1.08); } 100% { transform: translateY(0) rotate(360deg); } }
  .sl-load .sl-bar { position: relative; width: 100%; height: 22px; border-radius: 999px; background: #0c1207; border: 3px solid #1c2414; box-shadow: 0 0 0 2px #c6f000, 0 0 18px rgba(198, 240, 0, 0.45); overflow: visible; }
  .sl-load .sl-fill { position: absolute; inset: 0; transform: scaleX(0); transform-origin: 0 50%; will-change: transform; border-radius: 999px; background: linear-gradient(90deg, #f4f6f0, #ffb340 55%, #c6f000); transition: transform 0.45s ease; }
  .sl-load .sl-fly { position: absolute; inset: 0; will-change: transform; transition: transform 0.45s ease; }
  .sl-load .sl-rocket { position: absolute; top: 50%; left: 0%; transform: translate(-50%, -50%); font-size: max(var(--text-floor, 14px), 26px); filter: drop-shadow(0 0 6px #ffb340); }
  .sl-load .sl-step { min-height: 1.3em; font: 700 max(var(--text-floor, 14px), 15px)/1.3 'Rubik', system-ui, sans-serif; color: #f4f6f0; }
  .sl-load .sl-step.bad { color: #ff8a7a; }
  .sl-load .sl-pct { font: 400 max(var(--text-floor, 14px), 14px)/1 'Luckiest Guy', system-ui, sans-serif; color: #ffb340; }
  .sl-load .sl-tip { min-height: 3.2em; max-width: 460px; padding: 10px 16px; border-radius: 16px; background: rgba(8, 12, 6, 0.78); border: 2px solid rgba(255, 255, 255, 0.45);
    font: 600 max(var(--text-floor, 14px), 14px)/1.4 'Rubik', system-ui, sans-serif; color: #eef2e8; transition: opacity 0.35s; }
  .sl-load .sl-tip b { color: #c6f000; font-weight: 800; }
  .sl-load .sl-score { font: 400 max(var(--text-floor, 14px), 13px)/1 'Luckiest Guy', system-ui, sans-serif; color: #9fe0ff; min-height: 1em; letter-spacing: 0.5px; }
  .sl-load .sl-spark { position: absolute; width: 34px; height: 34px; margin: -17px; border: 0; padding: 0; border-radius: 50%; cursor: pointer; background: none; font-size: max(var(--text-floor, 14px), 24px);
    filter: drop-shadow(0 0 8px #c6f000); animation: sl-drift var(--d, 7s) linear forwards; }
  .sl-load .sl-spark.got { animation: sl-pop 0.35s ease-out forwards; }
  @keyframes sl-drift { from { transform: translate(0, 0) rotate(0); opacity: 0; } 10% { opacity: 1; } 90% { opacity: 1; } to { transform: translate(var(--dx, 60px), -110vh) rotate(540deg); opacity: 0; } }
  @keyframes sl-pop { to { transform: scale(2.2); opacity: 0; } }
  .sl-load .sl-go { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; opacity: 0; font: 400 clamp(40px, 11vw, 88px)/1 'Luckiest Guy', system-ui, sans-serif;
    color: #c6f000; text-shadow: 0 5px 0 #0c1207, 0 0 30px rgba(198, 240, 0, 0.7); }
  .sl-load.done .sl-go { animation: sl-send 0.7s ease-out forwards; }
  @keyframes sl-send { 0% { opacity: 0; transform: scale(0.5); } 40% { opacity: 1; transform: scale(1.1); } 100% { opacity: 0; transform: scale(1.4); } }
  @media (prefers-reduced-motion: reduce) { .sl-load *, .sl-load { animation: none !important; transition: none !important; } }
  @media (max-height: 520px) { .sl-load .sl-tip { display: none; } .sl-load .sl-sendy { width: 92px; } }
  .sl-load .sl-fail { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; align-items: center; pointer-events: auto; }
  .sl-load .sl-retry, .sl-load .sl-out { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border: 0; border-radius: 999px; cursor: pointer; text-decoration: none;
    font: 800 max(var(--text-floor, 14px), 15px)/1 'Rubik', system-ui, sans-serif; color: #0a0c08; background: #f4f6f0; }
  .sl-load .sl-retry { background: #c6f000; }
  .sl-load .sl-retry:focus-visible, .sl-load .sl-out:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
  .sl-load .sl-detail { flex-basis: 100%; font: 500 max(var(--text-floor, 14px), 13px)/1.4 'Rubik', system-ui, sans-serif; color: #eef2e8; }
  `;
  let el = null, fill = null, rocket = null, stepEl = null, pctEl = null, tipEl = null, scoreEl = null, timers = [], caught = 0, boops = 0, pct = 0, closed = false, held = false, whereNow = '', stage = '';
  // --- the clips behind it ------------------------------------------------------------------------------------------
  let film = null; // { box, shape, k, video, img, timer, turned }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** A headset (its own browser, or VR carried over from the page before): the picture is its own there. */
  const headset = () => {
    try {
      return window.SendyVR != null || /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent) || sessionStorage.getItem('send.vr.on') === '1';
    } catch {
      return false;
    }
  };
  /**
   * How quick the line is, in Mbit/s: the quickest of the page's own bigger files, from its first byte to its last. (Not
   * all the files over all the time: hundreds of small ones wait for each other, and a line of 100 looks like one of 13.)
   * None came over the line: what it did the last time. Never measured, and the game's bigger files are all here from
   * another visit: the line is as good as free, so the browser's own figure will do (it stops at 10; to a new visitor
   * Chrome says 1.6, whatever the line). Null: nothing to say yet.
   */
  function speed() {
    let v = 0, had = 0;
    for (const e of performance.getEntriesByType('resource')) {
      if (e.name.includes(FILM) || !e.responseStart) continue;
      if (e.transferSize > 100000) v = Math.max(v, (e.transferSize * 8) / Math.max(1, e.responseEnd - e.responseStart) / 1000);
      else if (!e.transferSize && e.encodedBodySize > 100000) had++;
    }
    try {
      if (v) localStorage.setItem('line.mbps', v.toFixed(1));
      else if (document.readyState !== 'loading') v = Number(localStorage.getItem('line.mbps')) || 0;
    } catch {}
    return v || (had > 2 && navigator.connection?.downlink >= 10 ? 40 : null);
  }
  /** Is there room for a clip? A line with plenty to spare, nobody saving data, a device with memory to spare. */
  function roomy() {
    const c = navigator.connection;
    if (still() || headset() || c?.saveData || (navigator.deviceMemory ?? 8) < 4) return false;
    if (c?.effectiveType && c.effectiveType !== '4g') return false;
    return speed() >= 40;
  }
  /** A pause in the page's own files: the last one came in so many ms ago. */
  function quiet(ms) {
    if (document.readyState !== 'complete') return false;
    return performance.now() - performance.getEntriesByType('resource').reduce((n, e) => Math.max(n, e.responseEnd), 0) > ms;
  }
  /** Which clip: the one after the last time's, so everybody sees them all. */
  function nextClip() {
    let k = Math.floor(Math.random() * CUTS);
    try {
      const was = localStorage.getItem('loading.clip');
      if (was != null && was >= 0) k = (Number(was) + 1) % CUTS;
      localStorage.setItem('loading.clip', String(k));
    } catch {}
    return k;
  }
  function putStill(k) {
    const f = film, img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.onload = () => {
      if (film !== f || !f.box) return img.remove();
      const was = f.img;
      if (!still() && !f.video) img.className = 'drift';
      f.box.prepend(img);
      if (was) f.box.append(was); // (the new one shows as the old one over it goes)
      f.img = img;
      el?.classList.add('filmed');
      requestAnimationFrame(() => (img.classList.add('on'), was?.classList.remove('on')));
      if (was) setTimeout(() => was.remove(), 1200);
    };
    img.src = `${FILM}${f.shape}-${k}.webp`;
  }
  function openFilm(box) {
    film = { box, shape: innerHeight > innerWidth ? 'tall' : 'wide', k: nextClip(), video: null, img: null, turned: performance.now() };
    putStill(film.k);
    if (still()) return;
    film.timer = setInterval(() => {
      if (!film?.img || film.video || held || closed || document.hidden) return;
      if (roomy()) return void (quiet(250) && startFilm());
      // (no room for a clip: the next still once this one has had its time, in a long pause)
      if (performance.now() - film.turned > 5000 && quiet(700)) (film.turned = performance.now()), putStill((film.k = (film.k + 1) % CUTS));
    }, 200);
  }
  function startFilm() {
    const f = film, v = document.createElement('video');
    f.video = v;
    v.muted = v.defaultMuted = v.loop = v.autoplay = v.playsInline = v.disableRemotePlayback = v.disablePictureInPicture = true;
    for (const [k, x] of [['muted', ''], ['playsinline', ''], ['fetchpriority', 'low'], ['aria-hidden', 'true'], ['tabindex', '-1']]) v.setAttribute(k, x);
    v.addEventListener('loadeddata', () => film === f && v.classList.add('on'), { once: true });
    v.addEventListener('error', () => film === f && v.remove(), { once: true }); // (the still stays)
    v.src = `${FILM}${f.shape}-${f.k}.mp4`; // (the clip whose still shows)
    f.box.append(v);
    v.play()?.catch(() => {});
  }
  /** The film stops for good: its last picture stays for the fade, its decoder and its download don't. */
  function endFilm() {
    const f = film, v = f?.video;
    film = null;
    if (!f) return;
    clearInterval(f.timer);
    speed(); // (kept for the next time: by now more of the game's files have come)
    if (!v) return;
    try {
      if (v.videoWidth && v.classList.contains('on')) {
        const c = document.createElement('canvas');
        c.width = v.videoWidth / 2;
        c.height = v.videoHeight / 2;
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.style.transition = 'none';
        c.className = 'on';
        f.box.append(c);
      }
    } catch {}
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
  const paint = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 120); });
  function setPct(p) {
    pct = Math.max(pct, Math.min(100, Math.round(p)));
    if (!fill) return;
    // (moved by transforms alone: the world's build holds the page for seconds at a time, and a sliding `width` began again
    // from where it stood at every step, so the bar never left nought; the compositor carries these on by itself)
    fill.style.transform = `scaleX(${pct / 100})`;
    rocket.style.transform = `translateX(${pct}%)`;
    pctEl.textContent = `${pct}%`;
  }
  function score() {
    const bits = [];
    if (caught) bits.push(`⚡ ${caught} spark${caught === 1 ? '' : 's'} caught`);
    if (boops) bits.push(`💚 ${boops} boop${boops === 1 ? '' : 's'}`);
    scoreEl.textContent = bits.join(' · ');
  }
  function spark() {
    if (!el || closed) return;
    const s = document.createElement('button');
    s.type = 'button';
    s.className = 'sl-spark';
    s.setAttribute('aria-label', 'Catch the spark');
    s.dataset.tip = 'Catch the spark';
    s.textContent = Math.random() < 0.2 ? '💎' : '⚡';
    s.style.left = `${8 + Math.random() * 84}%`;
    s.style.top = '100%';
    s.style.setProperty('--d', `${6 + Math.random() * 4}s`);
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 220}px`);
    s.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (s.classList.contains('got')) return;
      s.classList.add('got');
      caught += s.textContent === '💎' ? 5 : 1;
      score();
      setTimeout(() => s.remove(), 360);
    });
    s.addEventListener('animationend', (e) => e.animationName === 'sl-drift' && s.remove());
    el.append(s);
  }
  function open({ where = "Sendy Universe", tips = [], only = false } = {}) {
    if (el) return api;
    closed = false; // (one after another on the same page: each from nought, and each can close)
    pct = caught = boops = 0;
    timers = [];
    if (!document.getElementById('sl-load-css')) {
      const st = document.createElement('style');
      st.id = 'sl-load-css';
      st.textContent = css;
      (document.head || document.documentElement).append(st);
    }
    el = document.createElement('div');
    el.className = held ? 'sl-load held' : 'sl-load';
    whereNow = where;
    // (the screen is a group that holds buttons; the bar inside it is the progress bar: bar() below)
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', `Loading ${where}`);
    el.innerHTML = `<div class="sl-film" aria-hidden="true"></div><div class="sl-shade"></div><div class="sl-stars"></div><div class="sl-sun"></div><div class="sl-grid"></div>
      <div class="sl-card">
        <div class="sl-where">Now loading</div>
        <div class="sl-title"></div>
        <button type="button" class="sl-sendy" aria-label="Boop Sendy" data-tip="Give Sendy a boop"><i></i></button>
        <div class="sl-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="sl-fill"></div><div class="sl-fly"><div class="sl-rocket">🚀</div></div></div>
        <div class="sl-pct">0%</div>
        <div class="sl-step">Warming up the rockets…</div>
        <div class="sl-tip"></div>
        <div class="sl-score"></div>
      </div>
      <div class="sl-go">Send it!</div>`;
    el.querySelector('.sl-title').textContent = where;
    fill = el.querySelector('.sl-fill');
    rocket = el.querySelector('.sl-fly');
    stepEl = el.querySelector('.sl-step');
    pctEl = el.querySelector('.sl-pct');
    tipEl = el.querySelector('.sl-tip');
    scoreEl = el.querySelector('.sl-score');
    const sendy = el.querySelector('.sl-sendy');
    const face = sendy.querySelector('i');
    // each reaction, its strip's frames and how big it is drawn (cells and k in img/sendy/sendy-acts.json)
    const ACTS = [['cheer', 17, 1.0417], ['giggle', 17, 1], ['grin', 15, 1.0417], ['twirl', 23, 1], ['vee', 14, 1.0417], ['sendit', 17, 1.3958], ['bliss', 18, 1], ['point', 15, 1.0417], ['peek', 16, 1.0208], ['hug', 10, 1]];
    sendy.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      boops++;
      score();
      sendy.classList.remove('hop');
      void sendy.offsetWidth; // (restart the hop)
      sendy.classList.add('hop');
      // a happy reaction, then back to waiting
      const [act, frames, big] = ACTS[boops % ACTS.length];
      face.className = 'act';
      face.style.setProperty('--n', frames);
      face.style.setProperty('--k', big);
      face.style.backgroundImage = `url(/img/sendy/sendy-act-${act}.webp)`;
      face.style.animation = 'none';
      void face.offsetWidth;
      face.style.animation = '';
    });
    face.addEventListener('animationend', (e) => {
      if (e.animationName !== 'sl-act') return;
      face.className = '';
      face.style.backgroundImage = '';
    });
    sendy.addEventListener('animationend', (e) => e.animationName === 'sl-hop' && sendy.classList.remove('hop'));
    (document.body || document.documentElement).append(el);
    openFilm(el.querySelector('.sl-film'));
    const all = only && tips.length ? [...tips] : [...tips, ...TIPS]; // (a game's page: its own tips only, never the world's keys)
    let ti = Math.floor(Math.random() * all.length);
    const tip = () => {
      tipEl.style.opacity = '0';
      setTimeout(() => { tipEl.innerHTML = `<b>Tip:</b> ${esc(all[ti++ % all.length])}`; tipEl.style.opacity = '1'; }, 200);
    };
    tip();
    timers.push(setInterval(tip, 5200));
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) timers.push(setInterval(spark, 900));
    return api;
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const api = {
    open,
    get isOpen() { return Boolean(el) && !closed; },
    get pct() { return pct; },
    get where() { return whereNow; },
    get stage() { return stage; },
    /** The launch pad is over it: somebody has things to press. */
    get held() { return held; },
    rename(where) {
      if (!where) return;
      whereNow = String(where);
      if (!el) return;
      el.querySelector('.sl-title').textContent = whereNow;
      el.setAttribute('aria-label', `Loading ${whereNow}`);
    },
    hold(on) {
      held = Boolean(on);
      el?.classList.toggle('held', held);
      const v = film?.video;
      if (v) held ? v.pause() : v.play()?.catch(() => {});
    },
    step(label, p) {
      if (!el || closed) return Promise.resolve();
      if (Number.isFinite(p)) setPct(p);
      if (label) stepEl.textContent = `${(stage = label)}…`;
      el.querySelector('.sl-bar')?.setAttribute('aria-valuenow', String(pct));
      return paint();
    },
    tick(p) {
      if (!el || closed) return;
      setPct(p);
      if (performance.now() - (api.yielded || 0) < 120) return;
      api.yielded = performance.now();
      return paint();
    },
    done() {
      if (!el || closed) return;
      closed = true;
      endFilm();
      setPct(100);
      stepEl.textContent = 'Ready!';
      el.classList.add('done');
      timers.forEach((t) => clearInterval(t));
      setTimeout(() => el && el.classList.add('gone'), 450);
      setTimeout(() => { el?.remove(); el = null; }, 1000);
    },
    fail(msg) {
      if (!stepEl) return;
      endFilm();
      // an error with a way forward: plain words, "Try again", the launch pad, and the raw message under "Details"
      stepEl.textContent = 'Something went wrong loading this. Your progress is safe.';
      stepEl.classList.add('bad');
      if (el.querySelector('.sl-fail')) return;
      const make = (tag, cls, text, tip) => {
        const n = document.createElement(tag);
        n.className = cls;
        n.textContent = text;
        if (tip) n.dataset.tip = tip;
        return n;
      };
      const again = make('button', 'sl-retry', '↻ Try again', 'Load the page again');
      again.type = 'button';
      again.onclick = () => location.reload();
      const out = make('a', 'sl-out', '🚀 Launch pad', 'Back to the launch pad');
      out.href = '/';
      const detail = make('details', 'sl-detail', '');
      detail.append(make('summary', '', 'Details'), document.createTextNode(String(msg)));
      const row = make('div', 'sl-fail', '');
      row.append(again, out, detail);
      stepEl.after(row);
    },
  };
  window.SendyLoading = api;
  const me = document.currentScript;
  if (me?.dataset.where) {
    let where = me.dataset.where;
    try {
      where = JSON.parse(me.dataset.names || '{}')[location.pathname.split('/')[1].toLowerCase()] ?? where;
    } catch {}
    let tips = [];
    try {
      tips = JSON.parse(me.dataset.tips || '[]').filter((t) => typeof t === 'string');
    } catch {}
    open({ where, tips, only: tips.length > 0 });
    const shut = () => requestAnimationFrame(() => requestAnimationFrame(() => api.done()));
    if (document.readyState === 'complete') shut();
    else addEventListener('load', shut, { once: true });
  }
})();
