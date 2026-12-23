// The loading screen: Sendy's, the same on every world (js/meta/loading.js), up from the first paint, filled in as
// the realm's area is built (LOAD.step) and gone after its first frame (LOAD.done). LOAD stays the realm's own name
// for it (main.js calls it all through the build).
(() => {
  const AREA_NAMES = { arena: 'The Colosseum', stands: 'Colosseum Stands', cave: 'Monster Lair', cave_b1: 'Crystal Tunnels', cave_b2: 'The Hollow', workshop: 'The Blacksmith', clubhouse: 'Clubhouse' };
  const TIPS = ['Press B for your bag, and Gear inside it to change your outfit.', 'The colosseum is at the east end of the main street.', 'J three times in rhythm: the third swing is a heavy one.',
    'Lease a plot in the Avenues and grow your own crops.', 'Sail from the end of the docks pier.', 'The Monster Lair goes three floors deep. Two giants wait at the bottom.'];
  const a = window.REALM && REALM.here.area;
  const L = window.SendyLoading.open({ where: AREA_NAMES[a] || 'The Kingdom Realm', tips: TIPS });
  const t0 = performance.now(), times = [];
  let last = t0, lastLabel = 'start';
  window.LOAD = {
    times,
    step(label, pct) {
      const now = performance.now(); times.push([lastLabel, Math.round(now - last)]); last = now; lastLabel = label;
      return L.step(label, pct);
    },
    tick: (pct) => L.tick(pct),
    done() {
      times.push([lastLabel, Math.round(performance.now() - last)], ['total', Math.round(performance.now() - t0)]);
      L.done();
    },
    fail: (msg) => L.fail(msg),
  };
  addEventListener('error', (e) => window.LOAD.fail(e.message || 'error'));
  addEventListener('unhandledrejection', (e) => window.LOAD.fail((e.reason && e.reason.message) || 'error'));
})();
