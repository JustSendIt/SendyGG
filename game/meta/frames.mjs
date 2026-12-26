/**
 * A socket's flood cut-off, asked before a frame is parsed (Send Sports, Send Racing, Send Skiing, the Send Colosseum; the world
 * socket has the same in world.mjs, counted with its other bad frames).
 *
 * Every frame takes one token; the bucket fills at `perSec` and holds `burst`. A frame over it is dropped unread and
 * counted, and the socket is closed (1008) at FRAMES.bad of them. Sized from what the game's own page sends, three
 * times over and more, with a burst that holds a minute of a stalled link's backlog arriving at once:
 *
 *   the world   a move at most 15 a second, a ping every 10 s          60 a second, 960 at once
 *   sports      an input at most every 33 ms (30 a second)             120 a second, 1,800 at once
 *   racing      a move 10 a second                                     60 a second, 600 at once
 *   skiing      a move 10 a second                                     60 a second, 600 at once
 *   surfing     a move 10 a second and a wave now and then            60 a second, 600 at once
 *   climbing    a move 10 a second                                     60 a second, 600 at once
 *   colosseum   its lobby's buttons only (the fight is the realm's)    30 a second, 240 at once
 *   royale      a move 15 a second and a shot each round fired (≤ 20)  120 a second, 1,800 at once
 *   skate       a move 15 a second and a landed line now and then      60 a second, 600 at once
 *   tournaments its buttons only (the games have sockets of their own) 30 a second, 240 at once
 */
export const FRAMES = {
  bad: 30,
  world: { perSec: 60, burst: 960 },
  sports: { perSec: 120, burst: 1800 },
  racing: { perSec: 60, burst: 600 },
  skiing: { perSec: 60, burst: 600 },
  surfing: { perSec: 60, burst: 600 },
  climbing: { perSec: 60, burst: 600 },
  colosseum: { perSec: 30, burst: 240 },
  royale: { perSec: 120, burst: 1800 },
  skate: { perSec: 60, burst: 600 },
  tournaments: { perSec: 30, burst: 240 },
};

/**
 * Pongs, held to a pace. The ws library answers every ping frame with a pong by itself; a visitor who pings in a flood
 * and never reads fills the server's memory with them (GHSA-37g9-w4hg-h9qr, ws below 8.23; `npm audit` names it). So
 * the game's socket server is made with autoPong off (meta/index.mjs) and every socket answers here instead:
 * PONGS.perSec a second, PONGS.burst at once, and none while more than PONGS.buffered bytes still wait to be written
 * to it. A browser's page can't send a ping frame at all, and a proxy's keep-alive is one every 15 s or slower: forty
 * times under this. (Still right once ws itself is updated: it costs nothing.)
 */
export const PONGS = { perSec: 2, burst: 10, buffered: 64 * 1024 };
export function pongGuard(ws, clock = Date.now) {
  let n = PONGS.burst, at = clock();
  ws.on("ping", (data) => {
    const t = clock();
    n = Math.min(PONGS.burst, n + (Math.max(0, t - at) / 1000) * PONGS.perSec);
    at = t;
    if (n < 1 || ws.readyState !== 1 || ws.bufferedAmount > PONGS.buffered) return;
    n -= 1;
    ws.pong(data, false, () => {});
  });
  return ws;
}

/** () => may this frame be read? (false: dropped and counted; `ws` closes at FRAMES.bad of them) */
export function frameGate(ws, { perSec, burst }, clock = Date.now) {
  let n = burst, at = clock(), bad = 0;
  return () => {
    const t = clock();
    n = Math.min(burst, n + (Math.max(0, t - at) / 1000) * perSec);
    at = t;
    if (n >= 1) return (n -= 1), true;
    if (++bad === FRAMES.bad) {
      try {
        ws.close(1008, "too many frames");
      } catch {}
    }
    return false;
  };
}
