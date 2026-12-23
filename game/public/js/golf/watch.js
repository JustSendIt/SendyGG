// Send Golf: watching the party's swing while it isn't yours (the owner, 2026-12-06: "In golf when the other user is
// taking their turn have the other user be previewing their shot then going to their ball to hit so the user is not
// just waiting at their ball to hit"). Pure, so the order can be tested (meta/test/golf-watch.test.mjs): main.js asks
// it whom to watch, what the caption says, when your lined-up swing goes out, and when the camera hands back to you.
//
//   watch   their Sendling at address on their ball, their aim line and landing ring (what they're lining up)
//   flight  their ball in the air and rolling: the camera follows it
//   handoff their ball has stopped and nobody else is up: the camera flies back to your ball ("Your shot" when it's yours)
//   mine    your own address view

export const WATCH = { sendEveryMs: 1000, handoffS: 1.8 };

/** 1st, 2nd, 3rd, 4th … (a hole takes at most 10). */
export const nth = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

/** Whom to watch in party view `g` (golf.mjs group()): the side whose swing it is on your hole, never you; teamed, your
 *  partner when it's their swing of your ball. null when it's yours, or nobody's to watch. `key` changes with every
 *  swing they take (a skipped swing is theirs alone: the next one is watched again). */
export function watchTarget(g, me, { hole, partnerSwings = false, partner = null } = {}) {
  const mine = g?.members?.find((m) => m.id === me);
  if (!mine) return null;
  if (partnerSwings) return { id: me, team: true, name: partner ?? mine.aim?.by ?? "Your partner", key: `${me}:${mine.strokes}:${mine.hole}` };
  if (!g.away?.length || g.away.includes(me)) return null;
  const m = g.members.find((x) => g.away.includes(x.id) && x.state === 0 && x.hole === hole);
  return m ? { id: m.id, team: false, name: m.name, key: `${m.id}:${m.strokes}:${m.hole}` } : null;
}

/** The caption under a watched swing: "@ada · 2nd shot · 148 m to the pin" (on the green: "6 m putt"). */
export function caption(m, pin, name = m?.name, flying = false) {
  if (flying) return `${name} · ${nth(Math.max(1, m?.strokes ?? 1))} shot`; // the one in the air (strokes already counts it)
  if (!m?.ball || !pin) return name ?? "";
  const d = Math.round(Math.hypot(pin.x - m.ball.x, pin.z - m.ball.z));
  const green = m.ball.lie === "green" || m.ball.lie === "fringe";
  return `${name} · ${nth((m.strokes ?? 0) + 1)} shot · ${green ? `${Math.max(1, d)} m putt` : `${d} m to the pin`}`;
}

/** Where the camera is, step by step: watch / flight while there's a swing to see, then a hand-off back to your ball
 *  once their ball has stopped (never while it's still in the air), then yours. skip(): straight back to your ball, and
 *  that swing isn't watched again. */
export function createWatch({ handoffS = WATCH.handoffS } = {}) {
  let phase = "mine", who = null, t = 0, skipped = null;
  return {
    get phase() {
      return phase;
    },
    get who() {
      return who;
    },
    /** target: watchTarget's (or null); flying: the watched ball is still moving; dt: seconds since the last step. */
    step({ target = null, flying = false, dt = 0 } = {}) {
      if (skipped && target?.key !== skipped) skipped = null; // (a new swing: watch again)
      const want = target && target.key !== skipped ? target : null;
      if (want) {
        who = want;
        phase = flying ? "flight" : "watch";
        t = 0;
      } else if (flying && who && skipped == null) phase = "flight"; // their ball first, then the hand-off
      else if (phase === "watch" || phase === "flight") (phase = "handoff"), (t = 0);
      else if (phase === "handoff" && (t += dt) >= handoffS) (phase = "mine"), (who = null);
      return phase;
    },
    skip() {
      if (who) skipped = who.key;
      if (phase !== "mine") (phase = "handoff"), (t = 0);
    },
  };
}

/** Your lined-up swing (club, aim, shape) goes out with the party's poll while it's your swing: sooner when it
 *  changes, but never more than once per `everyMs`. Returns fn(now, swing) → true when it should go now. */
export function sendGate(everyMs = WATCH.sendEveryMs) {
  let at = -Infinity, last = "";
  return (now, s) => {
    const k = s ? `${s.club}|${Math.round(s.aim * 50)}|${Math.round((s.shape ?? 0) * 10)}` : "";
    if (!s || k === last || now - at < everyMs) return false;
    (at = now), (last = k);
    return true;
  };
}
