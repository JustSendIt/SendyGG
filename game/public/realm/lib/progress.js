/* ============================================================================
   progress.js: what Sendy Universe keeps for you, read once for the hub (realm.js REALM must be on the page).

     const { P, spot } = await progress;   P: your progress (js/state.js P) or {}; spot: where you last stood in the
                                           Kingdom's overworld ({ x, z, at } in meters, the map's own tiles) or null

   A signed-in player's progress is the server's (GET /api/progress); a guest has none there (it answers 401), so a
   guest's is this browser's own copy (localStorage send.progress.<net>, as js/state.js keeps it). Where you stood is
   the land's own record (js/meta/world.js: P.lands['realm-world'], and localStorage land.realm-world.pos.<net>);
   the newer of the two wins.
   ============================================================================ */
const NET_ID = () => (window.REALM && REALM.TESTNET ? 'testnet' : 'local');
const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };

export const progress = (async () => {
  const me = await (window.REALM ? REALM.ready() : Promise.resolve({ guest: true })).catch(() => ({ guest: true }));
  let P = null;
  if (me && !me.guest) {
    try {
      const r = await fetch('/api/progress' + (REALM.NETQ || ''), { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (r.ok) P = await r.json();
    } catch (e) {}
  }
  P = P || readJSON(`send.progress.${NET_ID()}`) || {};
  const recs = [P.lands && P.lands['realm-world'], readJSON(`land.realm-world.pos.${NET_ID()}`)]
    .filter((r) => r && Array.isArray(r.p) && r.p.length >= 3);
  recs.sort((a, b) => (b.at || 0) - (a.at || 0));
  const spot = recs[0] ? { x: Number(recs[0].p[0]), z: Number(recs[0].p[2]), at: recs[0].at || 0 } : null;
  return { P, spot };
})();
