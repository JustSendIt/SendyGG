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
//   SendyLoading.drop()                  away at once, nothing said: another page came instead
//   SendyLoading.fail(msg)               says what went wrong (and to reload)
//   SendyLoading.hold(on)                out of sight while the launch pad shows over it (the pad shows its progress:
//                                        .pct, .stage, .where), back if it's still loading once the pad goes
//   SendyLoading.rename(where)           the world's own name, once it's known (a World Kit world's, from its document)
//   SendyLoading.warm(word)              the preview of a page (its word), fetched ahead
//   SendyLoading.round(word)             the same for a headset, a film all round you (js/vr/surround.js): { name, still(), clip() }
//
// Every world names itself here (the owner, 2026-12-06: "make sure all worlds that users are entering into have their
// name in the loading screen"): the app's worlds and lands by main.js, the realm's world3d pages by their loader, and a
// page of its own (golf, a sport, racing, the Kingdom Realm's hub) by its <script src="/js/meta/loading.js"
// data-where="…">: up at the first paint, named for the page (`data-names`: a name for each page word, a page that is
// several: the sports), gone once the page has loaded and drawn. A game's page gives its own tips (`data-tips`, a JSON
// list): those alone, never the world's keys (Space to fly is not racing's). The game's one page has it in its head too
// (`data-app`): where it loads a world it's sent with that world's name and is up at the first paint, and main.js goes on
// with it; its other addresses are sent without it (gate/pages.mjs).
//
// Behind it all: the very place you're about to enter, in play (the owner, 2026-12-29: "If they are entering golf have it be
// a preview of golfing, if its surfing be a preview of surfing"): CLIPS has each page's own, by its word (media/loading/
// wide-golf.mp4 for a screen, tall-golf.mp4 for a phone held upright, and two stills of it, wide-golf.webp and wide-golf-2.webp;
// made by tools/loading-clips/); a place with several shows the next one the next time. It must never make loading slower: the
// still comes first, one small picture; the clip (2 MB at most, played round and round; wide-golf-s.mp4, a third of that, on a
// middling line) only on a device and a line with room for it, a third of a second of the line at most: in a pause between the
// world's own files; at once where it's half that, and on a game's own page, whose loading screen is gone before there is a
// pause. (No room for it: the two stills turn over and drift slowly, by CSS alone; with reduced motion one stands still.) It's let
// go, with its decoder and its download, the moment loading is done. warm(word) fetches a place's preview as somebody points at
// the way in (engine/warm.js); that one, and any this browser still has from another time, plays from the first moment.
// In VR nothing of this screen is before you but its card: the place's own film stands all round you instead (round()).
(() => {
  if (window.SendyLoading) return;
  performance.setResourceTimingBufferSize?.(4000); // (the world is made of more files than the 250 a page keeps count of)
  const FILM = '/media/loading/';
  // (its two typefaces at once, not when the stylesheet asks for them: its first words would stand there in another)
  for (const f of document.currentScript ? ['luckiest-guy-latin-09b57828', 'rubik-latin-528204bd'] : [])
    document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href: `/fonts/${f}.woff2` }));
  // (a page's word → its clips, the best first; a page that isn't here shows the Universe's: its places load into it)
  const CLIPS = {
    world: ['fly', 'palace', 'jetski', 'palace-night'],
    golf: ['golf', 'golf-tee'],
    tennis: ['tennis'],
    volleyball: ['volleyball'],
    baseball: ['baseball'],
    football: ['football'],
    basketball: ['basketball'],
    soccer: ['soccer'],
    hockey: ['hockey'],
    bowling: ['bowling'],
    racing: ['racing'],
    skiing: ['skiing'],
    surfing: ['surfing'],
    climbing: ['climbing'],
    skate: ['skate'],
    royale: ['royale', 'royale-glide'],
    arenas: ['arenas-rush', 'arenas-docks'],
    colosseum: ['colosseum'],
    colosseumstands: ['colosseum'],
    // (every game in one table: a different one each time)
    tournaments: ['racing', 'soccer', 'golf', 'surfing', 'basketball', 'bowling', 'skiing', 'tennis', 'football', 'climbing', 'hockey', 'baseball', 'volleyball'],
    citadel: ['citadel'],
    kingdomsea: ['sea'],
    robinhoodworld: ['robinhoodworld'],
    arbitrumworld: ['arbitrumworld'],
  };
  // (the realm's hub and the places in it)
  for (const w of ['kingdomrealm', 'kingdomcity', 'kingdomfields', 'kingdomwoods', 'kingdomdocks', 'kingdomavenues', 'monsterlair', 'crystaltunnels', 'hollow', 'blacksmith', 'clubhouse']) CLIPS[w] = ['realm'];
  // (each of the app's worlds has its own tips, by its word; a page that isn't here, the Universe's. Two of them: with a mouse and keys, on a touch screen)
  const PARRY = 'A well-timed guard is a parry: the next hit is a riposte.';
  const TIPS = {
    world: [
      ['Double-tap Space to fly. Space climbs, S dives forward and down.', 'Double-tap ⤒ to fly. Hold it to climb, ⤓ to come down.'],
      ['Tap W twice for nitro. Flying or on a road, it never runs out.', 'Tap ⚡ for nitro. Flying or on a road, it never runs out.'],
      ['Press V to switch between the free camera, over the shoulder and first person.'],
      'In over-the-shoulder and first person, everything you throw, swing or cast goes where the crosshair points.',
      PARRY,
      ['Double-tap A or D to dodge sideways.'],
      ['The Menu (M or Tab) finds every place, feature and verb.', 'The Menu finds every place, feature and verb.'],
      'Nobody who asks for your seed phrase is on your side.',
      'A yield far higher than everywhere else usually means a higher risk.',
      'Risk only what you can afford to lose: in the wilds, and in markets.',
      'Deep pools barely move on a big trade. Shallow ones slip.',
      'Proof of work: finding the nonce is hard, checking it is easy.',
    ],
    royale: [
      'A ride takes 100 damage for you. Once it burns, get out: it blows up in 30 seconds.',
      'Outside the zone you lose health, faster the longer you stay.',
      'A shot to the head counts far more. Look down your sights first.',
      'One press of heal or shield keeps going until you are full.',
      'Found a jetpack? Jump twice and you fly.',
      'Put your glider away to fall faster, then open it again.',
    ],
    arenas: [
      'Look down your sights for a tighter shot. To the head it counts far more.',
      'Search and Destroy: plant the charge at A or B, or stop them. One life a round.',
      'Capture the Flag: bring theirs home while yours is still there.',
      'Hardpoint: the hill moves every minute. Be there first.',
      'Domination: each flag you hold keeps scoring.',
      'Gun Game: every takedown gives you the next gun. The last gun wins.',
    ],
    skate: [
      'String tricks together: each one multiplies the whole line.',
      'The same trick twice in one line counts for less. Mix them up.',
      'Crouch longer before you jump and you go higher.',
      'There are scooters and BMX bikes in the park, too.',
      ['Tap W twice: the rocket on your board fires.'],
    ],
    colosseum: [PARRY, 'Nobody around to fight? Computer fighters step in.', 'Breathe in for four, hold for four, out for six. A calm hero reads the tell.', ['Double-tap A or D to dodge sideways.']],
    citadel: [
      'In the Sendlands, only the Citadel is safe. Bank your pack at the Vault before you head out.',
      'Every item in the Sendlands is earned by play, then banked on the diamond.',
      PARRY,
      'Breathe in for four, hold for four, out for six. A calm hero reads the tell.',
    ],
  };
  TIPS.colosseumstands = TIPS.colosseum;
  /** A page's tips, as this device can use them (`t` alone in a list: only with keys). */
  const tipsOf = (word, touch = matchMedia('(pointer: coarse)').matches) => (Object.hasOwn(TIPS, word) ? TIPS[word] : TIPS.world).map((t) => (Array.isArray(t) ? t[touch ? 1 : 0] : t)).filter(Boolean);
  const css = `
  .sl-load { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: end center; padding: 16px 16px max(4vh, calc(14px + env(safe-area-inset-bottom, 0px))); box-sizing: border-box; overflow: hidden; color: #fff;
    background: radial-gradient(120% 80% at 50% 110%, #f4f6f0 0%, #5d6b48 14%, #1b2511 34%, #090d06 64%, #040604 100%); transition: opacity 0.5s ease;
    font-family: 'Rubik', system-ui, sans-serif; -webkit-user-select: none; user-select: none; touch-action: manipulation; }
  .sl-load.gone { opacity: 0; pointer-events: none; }
  .sl-load.held { display: none; }
  .sl-load .sl-film, .sl-load .sl-film > *, .sl-load .sl-shade { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
  .sl-load .sl-film > * { opacity: 0; transition: opacity 0.3s ease; }
  .sl-load .sl-film > .on { opacity: 1; }
  .sl-load .sl-film > .drift { animation: sl-slow 11s ease-in-out infinite alternate; }
  @keyframes sl-slow { from { transform: scale(1.01); } to { transform: scale(1.09) translate(-1.2%, 0.8%); } }
  .sl-load .sl-shade { opacity: 0; transition: opacity 0.3s ease; background: linear-gradient(to top, rgba(4, 7, 4, 0.9) 0%, rgba(4, 7, 4, 0.78) 26%, rgba(4, 7, 4, 0.4) 44%, rgba(4, 7, 4, 0) 62%); }
  @media (max-height: 520px) { .sl-load .sl-shade { background: linear-gradient(to top, rgba(4, 7, 4, 0.9) 0%, rgba(4, 7, 4, 0.74) 40%, rgba(4, 7, 4, 0.36) 62%, rgba(4, 7, 4, 0) 84%); } }
  .sl-load.filmed .sl-shade { opacity: 1; }
  /* (stars, sun and grid stand in for a picture that's late: a quick one comes before them) */
  .sl-load .sl-sun { animation: sl-late 0.5s; }
  @keyframes sl-late { from, to { visibility: hidden; } }
  .sl-load.filmed .sl-stars, .sl-load.filmed .sl-sun, .sl-load.filmed .sl-grid { opacity: 0; animation: none; transition: opacity 0.35s ease, visibility 0s 0.35s; visibility: hidden; }
  .sl-load.filmed .sl-step, .sl-load.filmed .sl-pct, .sl-load.filmed .sl-score { text-shadow: 0 1px 3px rgba(4, 7, 4, 0.9); }
  .sl-load .sl-grid { position: absolute; left: -50%; right: -50%; bottom: 0; height: 42%; transform: perspective(320px) rotateX(62deg); transform-origin: 50% 100%;
    background-image: linear-gradient(rgba(198, 240, 0, 0.55) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.5) 1px, transparent 1px);
    background-size: 44px 44px; animation: sl-grid 1.6s linear infinite, sl-late 0.5s; mask-image: linear-gradient(transparent, #000 40%); -webkit-mask-image: linear-gradient(transparent, #000 40%); }
  @keyframes sl-grid { to { background-position: 0 44px, 0 0; } }
  .sl-load .sl-stars { position: absolute; inset: 0 0 45% 0; background-image: radial-gradient(1.5px 1.5px at 12% 22%, #fff, transparent), radial-gradient(1.5px 1.5px at 72% 14%, #fff, transparent),
    radial-gradient(1px 1px at 38% 40%, #fff, transparent), radial-gradient(2px 2px at 86% 34%, #c6f000, transparent), radial-gradient(1px 1px at 22% 62%, #fff, transparent),
    radial-gradient(1.5px 1.5px at 56% 8%, #ffffff, transparent), radial-gradient(1px 1px at 92% 66%, #fff, transparent); animation: sl-twinkle 3s ease-in-out infinite alternate, sl-late 0.5s; }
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
  /* in a headset the place itself is all round you, and this is only its card, low before it */
  .in-vr .sl-load { background: none; padding-bottom: 6vh; }
  .in-vr .sl-load :is(.sl-film, .sl-shade, .sl-stars, .sl-sun, .sl-grid, .sl-spark) { display: none; }
  .in-vr .sl-load .sl-card { box-sizing: border-box; padding: 16px 28px 20px; border-radius: 28px; background: rgba(4, 14, 8, 0.72); }
  .in-vr .sl-load .sl-score { display: none; }
  .sl-load .sl-fail { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; align-items: center; pointer-events: auto; }
  .sl-load .sl-retry, .sl-load .sl-out { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border: 0; border-radius: 999px; cursor: pointer; text-decoration: none;
    font: 800 max(var(--text-floor, 14px), 15px)/1 'Rubik', system-ui, sans-serif; color: #0a0c08; background: #f4f6f0; }
  .sl-load .sl-retry { background: #c6f000; }
  .sl-load .sl-retry:focus-visible, .sl-load .sl-out:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
  .sl-load .sl-detail { flex-basis: 100%; font: 500 max(var(--text-floor, 14px), 13px)/1.4 'Rubik', system-ui, sans-serif; color: #eef2e8; }
  `;
  let el = null, fill = null, rocket = null, stepEl = null, pctEl = null, tipEl = null, scoreEl = null, timers = [], caught = 0, boops = 0, pct = 0, closed = false, held = false, whereNow = '', stage = '';
  // --- the clips behind it ------------------------------------------------------------------------------------------
  let film = null; // { box, shape, name, n, own, id, asked, url, video, img, timer, turned }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** In VR, or on the way there from the page before: the picture is all round you then (round()), and nobody sees this one. */
  const inVR = () => {
    try {
      return window.SendyVR != null || sessionStorage.getItem('send.vr.on') === '1';
    } catch {
      return false;
    }
  };
  /**
   * How quick the line is, in Mbit/s: all that came while one of the page's bigger files was on its way, the best of those
   * times. (The files share the line: by its own bytes alone a file says 2 on a line of 50, and with what came beside it
   * 41 to 56. And not all the files over all the time: hundreds of small ones wait for each other, and a line of 100 looks
   * like one of 13.) A file that came in a blink counts as a fortieth of a second, so a burst doesn't pass for a quick line.
   * None came over the line: what it did the last time, taken at once if that was in the last half hour. Never measured, and
   * the game's bigger files are all here from another visit: the line is as good as free, so the browser's own figure will do
   * (it stops at 10; to a new visitor Chrome says 1.6, whatever the line). Null: nothing to say yet.
   */
  let rated = { n: -1, v: 0, had: 0 };
  function rate(list) {
    const came = [], r = { n: list.length, v: 0, had: 0 };
    for (const e of list) {
      const from = e.responseStart, bytes = e.transferSize;
      if (from && bytes > 2000) came.push([from, e.responseEnd, bytes, e.name.includes(FILM)]);
      else if (from && !bytes && e.encodedBodySize > 100000) r.had++;
    }
    for (const [a, z, big, ours] of came) {
      if (ours || big < 100000) continue;
      const from = Math.min(a, z - 25);
      let all = 0;
      for (const [s, e, bytes] of came) if (s < z && e > from) all += bytes * Math.min(1, (Math.min(e, z) - Math.max(s, from)) / Math.max(1, e - s));
      r.v = Math.max(r.v, (all * 8) / (z - from) / 1000);
    }
    return (rated = r);
  }
  function speed() {
    const list = performance.getEntriesByType('resource');
    let { v, had } = rated.n === list.length ? rated : rate(list);
    try {
      if (v) localStorage.setItem('line.mbps', v.toFixed(1)), localStorage.setItem('line.at', String(Date.now()));
      else if (document.readyState !== 'loading' || Date.now() - Number(localStorage.getItem('line.at')) < 18e5) v = Number(localStorage.getItem('line.mbps')) || 0;
    } catch {}
    return v || (had > 2 && navigator.connection?.downlink >= 10 ? 50 : null);
  }
  /** Can this device play one behind the page's own work? (Memory to spare; motion wanted.) */
  const able = () => !still() && !inVR() && (navigator.deviceMemory ?? 8) >= 4;
  /** …and is its line this quick (Mbit/s), nobody saving data? */
  function roomy(least) {
    const c = navigator.connection;
    if (!able() || c?.saveData || (c?.effectiveType && c.effectiveType !== '4g')) return false;
    return speed() >= least;
  }
  /** The clip there is room for, a third of a second of the line at most: '' the whole one, '-s' the small one, null none. */
  const sizeNow = () => (roomy(45) ? '' : roomy(15) ? '-s' : null);
  /** The clips this browser holds from another time, or fetched ahead: free, whatever the line (`now`: this one has just come). */
  function have(id, now = false) {
    let got = {};
    try {
      got = JSON.parse(localStorage.getItem('loading.have')) ?? {};
      for (const k of Object.keys(got)) if (!(Date.now() - got[k] < 8e7)) delete got[k]; // (they're kept for a day)
      if (now) (got[id] ??= Date.now()), localStorage.setItem('loading.have', JSON.stringify(got));
    } catch {}
    return Object.hasOwn(got, id);
  }
  /** A pause in the page's own files: the last one came in so many ms ago. */
  function quiet(ms) {
    if (document.readyState !== 'complete') return false;
    return performance.now() - performance.getEntriesByType('resource').reduce((n, e) => Math.max(n, e.responseEnd), 0) > ms;
  }
  const shapeNow = () => (innerHeight > innerWidth ? 'tall' : 'wide');
  const wordNow = () => location.pathname.split('/')[1].toLowerCase();
  /** Which of a page's clips: its first the first time, then the next one each time (`take`: this is that time). */
  function clipOf(word, take = false) {
    const key = Object.hasOwn(CLIPS, word) ? word : 'world', list = CLIPS[key];
    let seen = {};
    try {
      seen = JSON.parse(localStorage.getItem('loading.seen')) ?? {};
      if (take) localStorage.setItem('loading.seen', JSON.stringify({ ...seen, [key]: ((seen[key] | 0) + 1) % list.length }));
    } catch {}
    return list[(seen[key] | 0) % list.length];
  }
  function putStill() {
    const f = film, img = new Image();
    img.alt = '';
    img.decoding = 'async';
    // (one small picture, and what the screen is about: last in line, it came as the screen went. On the way into VR it's only for
    // when VR doesn't come: the one all round you goes first)
    img.fetchPriority = inVR() ? 'low' : 'high';
    img.onload = () => {
      if (film !== f || !f.box) return img.remove();
      const was = f.img;
      if (!still() && !f.video && sizeNow() == null) img.className = 'drift';
      f.box.prepend(img);
      if (was) f.box.append(was); // (the new one shows as the old one over it goes)
      f.img = img;
      el?.classList.add('filmed');
      requestAnimationFrame(() => (img.classList.add('on'), was?.classList.remove('on')));
      if (was) setTimeout(() => was.remove(), 1200);
    };
    img.src = `${FILM}${f.shape}-${f.name}${f.n % 2 ? '-2' : ''}.webp`;
  }
  /**
   * own: a game's own page, whose loading screen goes as the page's files are in: no pause to wait for. The others ask for
   * hundreds of files, one after another for as long as the screen is up: on a line where the clip is under a fifth of a
   * second it doesn't wait either, on the rest it comes in a pause.
   */
  function openFilm(box, own) {
    film = { box, shape: shapeNow(), name: clipOf(wordNow(), true), n: 0, own, asked: null, url: null, video: null, img: null, turned: performance.now() };
    putStill();
    if (still()) return;
    const id = `${film.shape}-${film.name}`, here = able() ? ['', '-s'].find((s) => have(id + s)) : null;
    if (here === '' || (here && !roomy(45))) return void startFilm(id + here);
    const look = () => {
      if (!film || film.video || held || closed || document.hidden) return;
      const small = film.id?.endsWith('-s');
      if (film.asked) return void ((speed() ?? 99) < (small ? 5 : 15) && (film.asked.abort(), (film.asked = null))); // (the line isn't what it was the last time)
      const size = sizeNow(), now = own || quiet(250);
      if (size != null && (now || speed() >= 25)) return void startFilm(id + (now || speed() >= 80 ? size : '-s'));
      // (no room for a clip: the other still once this one has had its time, in a long pause)
      if (film.img && performance.now() - film.turned > 5000 && quiet(700)) (film.turned = performance.now()), film.n++, putStill();
    };
    film.timer = setInterval(look, own ? 100 : 200);
    look();
  }
  async function startFilm(id) {
    const f = film;
    f.id = id;
    f.asked = new AbortController();
    let clip = null;
    try {
      // (fetched, not a <video src>: a video on its way holds back the page's load event, and with it the end of loading)
      const r = await fetch(`${FILM}${id}.mp4`, { priority: 'low', signal: f.asked.signal });
      if (r.ok) clip = await r.blob();
    } catch {}
    if (clip) have(id, true);
    if (film !== f || !clip) return; // (loading was done first, or the line dropped: the still stays)
    const v = document.createElement('video');
    f.video = v;
    f.url = URL.createObjectURL(clip);
    v.muted = v.defaultMuted = v.loop = v.autoplay = v.playsInline = v.disableRemotePlayback = v.disablePictureInPicture = true;
    for (const [k, x] of [['muted', ''], ['playsinline', ''], ['aria-hidden', 'true'], ['tabindex', '-1']]) v.setAttribute(k, x);
    // (it takes a few turns of the page to start: till then the game's builder makes its steps short, engine/breath.js)
    api.starting = true;
    const began = () => void (api.starting = false);
    setTimeout(began, 1500);
    v.addEventListener('playing', () => (began(), f.video && v.classList.add('on')), { once: true }); // (while the screen says "Send it!", too)
    v.addEventListener('error', () => (began(), f.video && v.remove()), { once: true }); // (the still stays)
    v.src = f.url;
    f.box.append(v);
    if (!held) v.play()?.catch(() => {});
  }
  /** Loading is over: nothing more is fetched. A clip that plays goes on till the screen has faded, then lets go of its decoder. */
  function endFilm() {
    const f = film, v = f?.video;
    film = null;
    api.starting = false;
    if (!f) return;
    clearInterval(f.timer);
    speed(); // (kept for the next time: by now more of the game's files have come)
    f.asked?.abort();
    if (!v) return;
    return () => {
      f.video = null;
      v.pause();
      v.removeAttribute('src');
      v.load();
      v.remove();
      URL.revokeObjectURL(f.url);
    };
  }
  // --- the same in a headset ----------------------------------------------------------------------------------------
  // (each place's film the whole way round, made in the place itself: tools/loading-clips/round.js. Its still weighs what three
  // of the flat ones do; the clip comes in two sizes, the whole one for a headset with memory to spare and a quick line)
  const rounds = new Map(), later = (ms) => new Promise((r) => setTimeout(r, ms));
  const file = (name, priority) => fetch(FILM + name, { priority }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${name}: ${r.status}`))));
  async function roundClip(id) {
    const memory = navigator.deviceMemory ?? 8;
    if (still() || memory < 4 || navigator.connection?.saveData) return null;
    let size = (memory < 8 ? ['-s'] : ['', '-s']).find((s) => have(id + s));
    // (nothing is known of the line yet: a file or two of the page's own says it)
    for (let i = 0; size == null && i < 40; i++) {
      const v = speed();
      if (v != null) size = v >= 80 && memory >= 8 ? '' : v >= 15 ? '-s' : null;
      if (size == null) await later(200);
    }
    if (size == null) return null;
    const clip = await file(`${id}${size}.mp4`, 'low');
    have(id + size, true);
    return clip;
  }
  /** A page's film for a headset (no word: this page's; one with no loading screen of its own has none: null). Each file is asked for once, when it's first wanted. */
  function round(word) {
    if (word != null && !Object.hasOwn(CLIPS, word)) return null;
    const key = Object.hasOwn(CLIPS, (word ??= wordNow())) ? word : 'world', name = key === 'tournaments' ? clipOf(key) : key === 'world' ? key : CLIPS[key][0].split('-')[0], id = `round-${name}`;
    let r = rounds.get(id);
    if (!r) {
      let pic = null, film = null;
      rounds.set(id, (r = { name, still: () => (pic ??= file(`${id}.webp`, 'high')), clip: () => (film ??= roundClip(id)) }));
    }
    return r;
  }
  // (VR begins, or ends, while the page loads)
  addEventListener('vr:on', () => film && putAway());
  addEventListener('vr:off', () => el && !closed && !film && openFilm(el.querySelector('.sl-film'), false));

  // a preview fetched ahead: the stills for good (small), one clip at a time (pointing at the next way in lets go of the last)
  const warmed = new Set();
  let ahead = null;
  function warm(word) {
    if (!Object.hasOwn(CLIPS, word) || word === wordNow() || navigator.connection?.saveData) return;
    if (inVR()) return void [round(word)].forEach((r) => r.still().then(r.clip).catch(() => {}));
    const name = `${shapeNow()}-${clipOf(word)}`, size = sizeNow(), id = `${name}${size ?? ''}`;
    if (warmed.has(id)) return;
    warmed.add(id);
    new Image().src = `${FILM}${name}.webp`;
    ahead?.abort();
    ahead = null;
    if (size == null || have(name) || have(id)) return;
    const mine = (ahead = new AbortController());
    fetch(`${FILM}${id}.mp4`, { priority: 'low', signal: mine.signal })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then(() => (have(id, true), ahead === mine && (ahead = null)))
      .catch(() => warmed.delete(id));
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
  function open({ where = "Sendy Universe", tips = [], only = false, own = false } = {}) {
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
    if (inVR()) [round()].forEach((r) => r.still().then(r.clip).catch(() => {}));
    openFilm(el.querySelector('.sl-film'), own);
    const all = only && tips.length ? [...tips] : [...tips, ...tipsOf(wordNow())]; // (a game's page: its own tips only, never the world's keys)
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
  /** Nobody sees the film any more: it's gone at once, with all it held. */
  function putAway() {
    endFilm()?.();
    el?.querySelector('.sl-film')?.replaceChildren();
    el?.classList.remove('filmed');
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const api = {
    open,
    warm,
    round,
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
      const letGo = endFilm();
      setPct(100);
      stepEl.textContent = 'Ready!';
      el.classList.add('done');
      timers.forEach((t) => clearInterval(t));
      setTimeout(() => el && el.classList.add('gone'), 450);
      setTimeout(() => { letGo?.(); el?.remove(); el = null; }, 1000);
    },
    drop() {
      if (!el) return;
      closed = true;
      endFilm()?.();
      timers.forEach((t) => clearInterval(t));
      el.remove();
      el = null;
    },
    fail(msg) {
      if (!stepEl) return;
      endFilm()?.();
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
  const me = document.currentScript, app = Boolean(me && 'app' in me.dataset);
  if (me?.dataset.where && !app) {
    let where = me.dataset.where;
    try {
      where = JSON.parse(me.dataset.names || '{}')[wordNow()] ?? where;
    } catch {}
    let tips = [];
    try {
      tips = JSON.parse(me.dataset.tips || '[]').filter((t) => typeof t === 'string');
    } catch {}
    open({ where, tips, only: tips.length > 0, own: true });
    // its bar moves with the page's files, against as many as there were the last time
    const files = () => performance.getEntriesByType('resource').length, key = `loading.files.${wordNow()}`;
    let all = 0;
    try {
      all = Number(localStorage.getItem(key));
    } catch {}
    const bar = setInterval(() => api.tick(Math.min(95, (95 * files()) / (all || 150))), 150);
    const shut = () => {
      clearInterval(bar);
      try {
        localStorage.setItem(key, String(files()));
      } catch {}
      requestAnimationFrame(() => requestAnimationFrame(() => api.done()));
    };
    if (document.readyState === 'complete') shut();
    else addEventListener('load', shut, { once: true });
  } else if (app) {
    // (a world made with the World Kit by its address, as routes.js landName, till its document names it)
    const kit = /^([a-z]{3,20})world$/.exec(wordNow())?.[1], { where } = me.dataset;
    if (where || (where === '' && kit)) open({ where: where || (kit === 'sandbox' ? 'Your sandbox' : `${kit[0].toUpperCase()}${kit.slice(1)} World`) });
  }
})();
