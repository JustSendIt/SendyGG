// The Sendlands' gathering mini-games (SPEC.md "Mini-games"): each a few seconds of real skill, played with the keys,
// the mouse, a touch screen or a gamepad. Each ends with a quality from 0 to 1 that goes to `gather` (or `meditate`);
// a miss gathers nothing. The game's own clock is the frame's (update(dt, now) from index.js), so it pauses with the
// page and a test can step it.
//
//   Hashing     a hash readout spins: strike (Space, tap, A) while it shows its leading zeros, three times
//   Fishing     cast, wait for the bite, hook it, then reel (hold) keeping the tension needle in the band
//   Farming     a wild Yield Bloom: tend on the beat as the ring closes on the circle, four times
//   Validating  blocks run down a lane: attest each on the line; never attest a forked (red) one
//   Bridging    keep the load marker centred (←/→, A/D, drag, the stick) while the weight shifts
//   Warding     a scroll of 4 to 6 lines: tap the red flags (1–6, or ↑/↓ and Space), then Done (Enter, Y)
//   Trading     a price line moves: buy low (press), sell high (press again) before the bell
//   Spirit      breathe: hold to breathe in for 4, keep holding for 4, release to breathe out for 6
//
// The numbers each game is judged by are pure functions at the bottom (the tests call them).

import { makeScroll, scrollScore } from './scrolls.js';
import { clamp, escHtml as esc } from '../../js/helpers.js';

const HEX = '0123456789abcdef';
const LIME = '#c8ff2e', PINK = '#ff3fb4', GOLD = '#ffcf3a', SKY = '#5ab4ff', RED = '#ff4a4a', INK = '#12031a';

/* ---------- the games ---------- */
const GAMES = {
  hashing(o, rand) {
    const zeros = 2 + Math.floor((o.tier - 1) / 3), W = hashWindowMs(o.tier, o.mul);
    let strikes = [], phase = 'spin', t = 0, next = 0.45 + rand() * 0.5, open = null, shown = '', flip = 0, pause = 0, msg = '';
    const rnd = (n) => Array.from({ length: n }, () => HEX[Math.floor(rand() * 16)]).join('');
    return {
      title: 'Hashing', hint: 'Strike when the hash shows its zeros · Space · tap · A',
      tick(dt, inp) {
        t += dt;
        if (pause > 0) { pause -= dt; if (pause <= 0 && strikes.length >= 3) return finish(strikes); return null; }
        flip -= dt;
        const inWin = open !== null && t >= open && t < open + W / 1000;
        if (open === null && t >= next) open = t;
        if (flip <= 0) { flip = 0.055; shown = inWin ? '0'.repeat(zeros) + rnd(8 - zeros) : HEX[1 + Math.floor(rand() * 15)] + rnd(7); }
        if (inWin && !shown.startsWith('0'.repeat(zeros))) shown = '0'.repeat(zeros) + rnd(8 - zeros);
        const strike = (score, m) => { strikes.push(score); msg = m; open = null; next = t + 0.5 + rand() * 0.55; pause = 0.32; };
        if (inp.pressed) {
          if (inWin) { const mid = open + W / 2000, s = 1 - 0.6 * Math.abs(t - mid) / (W / 2000); strike(clamp(s, 0.4, 1), s > 0.85 ? 'Perfect nonce!' : 'Found it'); o.sfx('hit'); }
          else { strike(0, 'Too soon'); o.sfx('block'); }
        } else if (open !== null && t >= open + W / 1000) { strike(0, 'Missed it'); o.sfx('block'); }
        phase = inWin ? 'zeros' : 'spin';
        return null;
      },
      state: () => ({ phase, strikes: strikes.length, window: phase === 'zeros' }),
      draw(g, w, h) {
        g.font = `400 ${Math.min(52, w / 8)}px 'Luckiest Guy', monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const z = phase === 'zeros';
        g.fillStyle = z ? LIME : '#e7c9f2'; g.shadowColor = z ? LIME : 'transparent'; g.shadowBlur = z ? 18 : 0;
        g.fillText(`0x${shown}`, w / 2, h * 0.42); g.shadowBlur = 0;
        dots(g, w, h, strikes, 3); note(g, w, h, msg);
      },
    };
  },

  fishing(o, rand) {
    const depth = o.depth || 1, band = fishBand(o.tensionPct), biteAt = Math.max(0.45, 0.7 + rand() * 1.1 - (o.biteMs || 0) / 1000);
    let phase = 'cast', t = 0, tension = 0.3, prog = 0, inBand = 0, reelT = 0, hookBy = 0, msg = 'Press to cast', surge = 0, pullT = 0;
    return {
      title: 'Fishing', hint: 'Cast, wait, hook on the bite, then hold to reel · Space · tap · A',
      tick(dt, inp) {
        t += dt;
        if (phase === 'cast') { if (inp.pressed) { phase = 'wait'; t = 0; msg = 'Wait for the bite…'; o.sfx('swing'); } return null; }
        if (phase === 'wait') {
          if (inp.pressed) return fail('Too soon: the fish spooked');
          if (t >= biteAt) { phase = 'bite'; hookBy = t + 0.65; msg = 'BITE! Hook it!'; o.sfx('tell'); }
          return null;
        }
        if (phase === 'bite') {
          if (inp.pressed) { phase = 'reel'; t = 0; msg = 'Hold to reel. Keep the needle in the band'; o.sfx('hit'); return null; }
          if (t >= hookBy) return fail('It got away');
          return null;
        }
        // reel: holding pulls the line tighter; letting go slackens it; the fish surges harder in deeper water
        reelT += dt; pullT -= dt;
        if (pullT <= 0) { pullT = 0.35 + rand() * 0.5; surge = (rand() - 0.35) * (0.5 + depth * 0.22); }
        tension = clamp(tension + (inp.down ? 1.05 : -0.95) * dt + surge * dt, 0, 1);
        const ok = tension >= band[0] && tension <= band[1];
        if (ok) inBand += dt;
        prog = clamp(prog + (ok ? 0.42 : -0.12) * dt * (inp.down ? 1.15 : 0.8), 0, 1);
        if (tension >= 0.985) return fail('Snap! The line broke');
        if (prog >= 1) { o.sfx('crit'); return { ok: true, quality: clamp(inBand / reelT, 0, 1), note: 'Landed it!' }; }
        if (reelT > 5) return fail('It slipped the hook');
        return null;
      },
      state: () => ({ phase, tension, band, prog }),
      draw(g, w, h) {
        note(g, w, h * 0.32, msg, phase === 'bite' ? GOLD : '#fff');
        if (phase !== 'reel') {
          const y = h * 0.6 + (phase === 'bite' ? Math.sin(t * 40) * 6 + 8 : Math.sin(t * 3) * 2);
          g.fillStyle = '#2a6aa8'; g.fillRect(w * 0.15, h * 0.64, w * 0.7, 3);
          g.beginPath(); g.arc(w / 2, y, 9, 0, Math.PI * 2); g.fillStyle = phase === 'cast' ? '#555' : PINK; g.fill();
          return;
        }
        bar(g, w * 0.1, h * 0.55, w * 0.8, 18, [[band[0], band[1], 'rgba(200,255,46,0.35)']], tension, tension > band[1] ? RED : LIME);
        bar(g, w * 0.1, h * 0.78, w * 0.8, 10, [], prog, SKY, true);
      },
    };
  },

  farming(o, rand) {
    const beats = 4, gap = clamp(0.85 - (o.tier - 1) * 0.035, 0.52, 0.85), close = gap * 0.9, target = 0.35, tol = tendTol(o.mul);
    let t = -0.4, i = 0, scores = [], msg = 'Tend as the ring meets the circle', judged = false;
    return {
      title: 'Farming', hint: 'Tend on the beat · Space · tap · A',
      tick(dt, inp) {
        t += dt;
        const local = t - i * gap, r = 1 - local / close * (1 - target) * 1.4;
        if (local >= 0 && !judged && inp.pressed) { const s = tendScore(r, target, tol); scores.push(s); judged = true; msg = s > 0.8 ? 'In rhythm' : s > 0 ? 'Close' : 'Off beat'; o.sfx(s > 0 ? 'hit' : 'block'); }
        if (local >= gap) { if (!judged) { scores.push(0); msg = 'Missed a beat'; } i++; judged = false; if (i >= beats) return finish(scores, 0.25); }
        return null;
      },
      state: () => { const local = t - i * gap; return { beat: i, r: 1 - local / close * (1 - target) * 1.4 }; },
      draw(g, w, h) {
        const local = t - i * gap, r = 1 - local / close * (1 - target) * 1.4, R = Math.min(w, h) * 0.32, cy = h * 0.33; // (the widest ring clear of the dots under it)
        g.strokeStyle = 'rgba(200,255,46,0.9)'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, cy, R * target, 0, Math.PI * 2); g.stroke();
        if (local >= 0 && r > 0) { g.strokeStyle = judged ? '#888' : PINK; g.lineWidth = 4; g.beginPath(); g.arc(w / 2, cy, R * r, 0, Math.PI * 2); g.stroke(); }
        g.font = "28px 'Luckiest Guy', sans-serif"; g.textAlign = 'center'; g.fillStyle = LIME; g.fillText('🌸', w / 2, cy + h * 0.01);
        dots(g, w, h, scores, beats); note(g, w, h, msg);
      },
    };
  },

  validating(o, rand) {
    const n = 7, speed = 0.42 + o.tier * 0.03, line = 0.22, zone = 0.07 * (o.mul || 1), forks = new Set();
    while (forks.size < 2) forks.add(1 + Math.floor(rand() * (n - 1)));
    const blocks = Array.from({ length: n }, (_, k) => ({ x: 1.05 + k * (0.36 + rand() * 0.16), fork: forks.has(k), done: null }));
    let score = 0, slashes = 0, spam = 0, msg = 'Attest each block on the line';
    const good = n - forks.size;
    return {
      title: 'Validating', hint: 'Tap on the line · never the red fork · Space · tap · A',
      tick(dt, inp) {
        for (const b of blocks) {
          b.x -= speed * dt;
          if (!b.done && b.x < line - zone) { b.done = b.fork ? 'skipped' : 'missed'; if (!b.fork) msg = 'A block went by'; }
        }
        if (inp.pressed) {
          const b = blocks.filter((k) => !k.done).sort((a, c) => Math.abs(a.x - line) - Math.abs(c.x - line))[0];
          if (b && Math.abs(b.x - line) <= zone) {
            if (b.fork) { b.done = 'slashed'; slashes++; msg = 'That was a fork!'; o.sfx('hurt'); }
            else { b.done = 'attested'; score += 1 - 0.5 * Math.abs(b.x - line) / zone; msg = 'Attested'; o.sfx('hit'); }
          } else { spam++; msg = 'Nothing on the line'; o.sfx('block'); }
        }
        if (blocks.every((b) => b.done || b.x < -0.1)) {
          const q = validScore(score, slashes, spam, good);
          return q > 0 ? { ok: true, quality: q, note: slashes ? 'Finalised, with a slash' : 'Finalised' } : fail(slashes ? 'You signed a fork' : 'Nothing finalised');
        }
        return null;
      },
      state: () => ({ next: blocks.filter((b) => !b.done).map((b) => ({ x: b.x - line, fork: b.fork }))[0] || null, zone }),
      draw(g, w, h) {
        const y = h * 0.5;
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, y - 26, w, 52);
        g.fillStyle = LIME; g.fillRect(w * line - 2, y - 34, 4, 68);
        g.fillStyle = 'rgba(200,255,46,0.18)'; g.fillRect(w * (line - zone), y - 30, w * zone * 2, 60);
        for (const b of blocks) {
          if (b.x < -0.1 || b.x > 1.1 || b.done === 'attested' || b.done === 'slashed') continue;
          g.fillStyle = b.fork ? RED : b.done ? '#555' : SKY; g.fillRect(w * b.x - 16, y - 16, 32, 32);
          g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(w * b.x - 16, y - 16, 32, 32);
          if (b.fork) { g.fillStyle = '#fff'; g.font = "16px 'Luckiest Guy', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('⑂', w * b.x, y + 1); }
        }
        note(g, w, h, msg);
      },
    };
  },

  bridging(o, rand) {
    const dur = 3.6, strength = 0.9 + o.tier * 0.12, ph = [rand() * 6, rand() * 6, rand() * 6];
    let t = 0, m = 0, v = 0, centred = 0, near = 0, msg = 'Keep the load in the middle';
    return {
      title: 'Bridging', hint: 'Steer ← → · A D · drag · the stick',
      tick(dt, inp) {
        t += dt;
        const f = (Math.sin(t * 1.7 + ph[0]) + 0.7 * Math.sin(t * 2.9 + ph[1]) + 0.4 * Math.sin(t * 5.3 + ph[2])) * strength;
        v += (f * 0.9 + inp.axis * 2.6 - v * 1.6) * dt;
        m += v * dt;
        if (Math.abs(m) < 0.25 * (o.mul || 1)) centred += dt; else if (Math.abs(m) < 0.5) near += dt;
        if (Math.abs(m) >= 1) return fail('The span tipped');
        if (t >= dur) { const q = clamp((centred + near * 0.5) / dur, 0, 1); return q > 0.2 ? { ok: true, quality: q, note: q > 0.8 ? 'Rock steady' : 'It held' } : fail('Too wobbly to hold'); }
        msg = Math.abs(m) > 0.6 ? 'Careful!' : 'Keep the load in the middle';
        return null;
      },
      state: () => ({ m, t }),
      draw(g, w, h) {
        const y = h * 0.55, cx = w / 2, half = w * 0.4;
        g.save(); g.translate(cx, y); g.rotate(m * 0.18);
        g.fillStyle = '#7a4a28'; g.fillRect(-half, -6, half * 2, 12);
        g.fillStyle = 'rgba(200,255,46,0.3)'; g.fillRect(-half * 0.25 * (o.mul || 1), -10, half * 0.5 * (o.mul || 1), 20);
        g.beginPath(); g.arc(m * half, -16, 12, 0, Math.PI * 2); g.fillStyle = Math.abs(m) > 0.6 ? RED : GOLD; g.fill();
        g.restore();
        g.fillStyle = '#4a1a62'; g.beginPath(); g.moveTo(cx - 14, y + 30); g.lineTo(cx + 14, y + 30); g.lineTo(cx, y + 8); g.fill();
        bar(g, w * 0.1, h * 0.86, w * 0.8, 8, [], t / dur, SKY, true);
        note(g, w, h * 0.3, msg);
      },
    };
  },

  warding(o, rand) {
    const scroll = makeScroll(o.tier, rand), secs = clamp(8 - o.tier * 0.35, 4.5, 8) * (o.mul || 1);
    let t = 0, cursor = 0, done = false, reveal = 0, result = null;
    const flagged = new Set();
    let els = [];
    return {
      title: 'Warding', hint: 'Tap the red flags, then Done · 1–6 · ↑↓ Space · Enter · A then Y',
      scroll,
      dom(box) {
        box.innerHTML = `<p class="cit-scroll-t">${scroll.title}</p><ol class="cit-scroll">${scroll.lines.map((l, i) => `<li><button type="button" data-tip="Pick this line (${i + 1})" data-line="${i}"><kbd>${i + 1}</kbd>${esc(l.t)}</button><small></small></li>`).join('')}</ol><button type="button" class="cit-done" data-tip="Finish and close the scroll" data-done="1">Done</button>`;
        els = [...box.querySelectorAll('[data-line]')];
        box.addEventListener('click', (e) => {
          const b = e.target.closest('[data-line],[data-done]');
          if (!b || done) return;
          if (b.dataset.done) { done = true; return; }
          toggle(+b.dataset.line);
        });
      },
      tick(dt, inp) {
        t += dt;
        if (reveal > 0) { reveal -= dt; return reveal <= 0 ? result : null; }
        if (inp.pick != null && inp.pick < scroll.lines.length) toggle(inp.pick);
        if (inp.cursor) cursor = (cursor + inp.cursor + scroll.lines.length) % scroll.lines.length;
        if (inp.pressed && inp.source !== 'pointer') toggle(cursor);
        if (inp.submit) done = true;
        els.forEach((b, i) => b.classList.toggle('cur', i === cursor));
        if (done || t >= secs) {
          const q = scrollScore(scroll, flagged);
          scroll.lines.forEach((l, i) => { const li = els[i] && els[i].parentElement; if (!li) return; li.classList.add(l.red ? 'red' : 'ok'); li.querySelector('small').textContent = l.red || flagged.has(i) ? l.why : ''; });
          result = q > 0 ? { ok: true, quality: q, note: q >= 1 ? 'Every red flag found' : 'Some flags found' } : { ok: false, quality: 0, note: t >= secs && !done ? 'Out of time' : 'Read it again: the red flags slipped by' };
          o.sfx(q > 0 ? 'parry' : 'block');
          reveal = 2.4; done = true;
        }
        return null;
      },
      state: () => ({ lines: scroll.lines.map((l) => ({ red: l.red })), flagged: [...flagged], done }),
      draw(g, w, h) { bar(g, 0, h - 8, w, 6, [], 1 - t / secs, t > secs * 0.75 ? RED : LIME, true); },
    };
    function toggle(i) { if (done) return; if (flagged.has(i)) flagged.delete(i); else flagged.add(i); els[i] && els[i].classList.toggle('on', flagged.has(i)); o.sfx('lock'); }
  },

  trading(o, rand) {
    const n = 80, dur = 4.2, series = priceSeries(n, rand, 0.9 + o.tier * 0.05), best = tradeBest(series);
    let t = 0, buy = null, sell = null, msg = 'Press to buy low';
    const at = () => series[Math.min(n - 1, Math.floor((t / dur) * n))];
    return {
      title: 'Trading', hint: 'Buy low, sell high: press, then press again · Space · tap · A',
      series,
      tick(dt, inp) {
        t += dt;
        if (inp.pressed) {
          if (buy === null) { buy = { i: Math.floor((t / dur) * n), p: at() }; msg = `Bought at ${buy.p.toFixed(1)} marks. Sell high!`; o.sfx('lock'); }
          else if (sell === null) sell = { i: Math.floor((t / dur) * n), p: at() };
        }
        if (t >= dur && buy && !sell) sell = { i: n - 1, p: series[n - 1] };
        if (sell) {
          const q = tradeScore(buy.p, sell.p, best, o.mul);
          o.sfx(q > 0 ? 'crit' : 'block');
          return q > 0 ? { ok: true, quality: q, note: `+${(sell.p - buy.p).toFixed(1)} marks` } : fail(sell.p === buy.p ? 'Even: no trade' : 'A loss: a plan beats the rush');
        }
        if (t >= dur) return fail('The bell rang: no trade');
        return null;
      },
      state: () => ({ t, buy, i: Math.min(n - 1, Math.floor((t / dur) * n)), price: at(), series }),
      draw(g, w, h) {
        // the scale is what has been seen so far (the whole line's range would give away where it goes)
        const k = Math.min(n, Math.floor((t / dur) * n) + 1), seen = series.slice(0, k), lo = Math.min(...seen) - 3, hi = Math.max(...seen) + 3;
        const X = (i) => w * 0.06 + (i / (n - 1)) * w * 0.88, Y = (p) => h * 0.82 - ((p - lo) / (hi - lo)) * h * 0.6;
        g.strokeStyle = LIME; g.lineWidth = 3; g.beginPath();
        for (let i = 0; i < k; i++) (i ? g.lineTo : g.moveTo).call(g, X(i), Y(series[i]));
        g.stroke();
        g.fillStyle = '#fff'; g.font = "700 13px 'Rubik', sans-serif"; g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText(series[k - 1].toFixed(1), Math.min(X(k - 1) + 8, w - 40), Y(series[k - 1]));
        if (buy) { g.fillStyle = GOLD; g.beginPath(); g.arc(X(buy.i), Y(buy.p), 6, 0, Math.PI * 2); g.fill(); g.setLineDash([4, 4]); g.strokeStyle = GOLD; g.beginPath(); g.moveTo(0, Y(buy.p)); g.lineTo(w, Y(buy.p)); g.stroke(); g.setLineDash([]); }
        bar(g, w * 0.06, h * 0.92, w * 0.88, 6, [], t / dur, SKY, true);
        note(g, w, h * 0.16, msg);
      },
    };
  },

  spirit(o) {
    const C = 0.5, tIn = 0.7, tHold = tIn + 4 * C, tOut = tHold + 4 * C, tEnd = tOut + 6 * C, tol = breathTol(o.mul);
    let t = 0, down = false, pressAt = null, releaseAt = null, broke = false, r = 0.25, msg = 'Get ready…';
    return {
      title: 'Spirit', hint: 'Hold to breathe in · keep holding · release to breathe out',
      tick(dt, inp) {
        t += dt;
        if (inp.down && !down) { if (pressAt === null) pressAt = t; else broke = true; }
        if (!inp.down && down) { if (pressAt !== null && releaseAt === null) { releaseAt = t; if (t < tOut - tol) broke = true; } }
        down = inp.down;
        r = clamp(r + (down ? 1 : -0.67) * dt / (4 * C) * 0.75, 0.25, 1);
        msg = t < tIn ? 'Get ready…' : t < tHold ? `Breathe in… ${Math.ceil((tHold - t) / C)}` : t < tOut ? `Hold… ${Math.ceil((tOut - t) / C)}` : t < tEnd ? `Breathe out… ${Math.ceil((tEnd - t) / C)}` : 'Be still';
        if (t >= tEnd + 0.2) {
          const q = breathScore(pressAt, releaseAt, tIn, tOut, tol, broke);
          return q > 0 ? { ok: true, quality: q, note: q > 0.85 ? 'Calm and clear' : 'A steady breath' } : fail('The breath slipped away. Try again, slowly');
        }
        return null;
      },
      state: () => ({ t, tIn, tOut, tEnd }),
      draw(g, w, h) {
        const R = Math.min(w, h) * 0.4, guide = t < tIn ? 0.25 : t < tHold ? 0.25 + 0.75 * (t - tIn) / (tHold - tIn) : t < tOut ? 1 : Math.max(0.25, 1 - 0.75 * (t - tOut) / (tEnd - tOut));
        g.strokeStyle = 'rgba(255,207,58,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h * 0.5, R * guide, 0, Math.PI * 2); g.stroke();
        const grd = g.createRadialGradient(w / 2, h * 0.5, 2, w / 2, h * 0.5, R * r); grd.addColorStop(0, 'rgba(255,246,192,0.9)'); grd.addColorStop(1, 'rgba(255,63,180,0.15)');
        g.fillStyle = grd; g.beginPath(); g.arc(w / 2, h * 0.5, R * r, 0, Math.PI * 2); g.fill();
        note(g, w, h * 0.12, msg, GOLD);
      },
    };
  },
};
function finish(scores, floor = 0) {
  const q = scores.reduce((a, b) => a + b, 0) / scores.length;
  return q > floor ? { ok: true, quality: clamp(q, 0, 1), note: q > 0.85 ? 'Excellent' : 'Done' } : fail('Not this time');
}
const fail = (note) => ({ ok: false, quality: 0, note });

/* ---------- drawing bits ---------- */
function note(g, w, h, msg, color = '#fff') {
  if (!msg) return;
  g.font = `400 ${Math.max(16, Math.min(22, w / 18))}px 'Luckiest Guy', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.fillText(msg, w / 2, h * 0.82);
}
function dots(g, w, h, done, n) {
  for (let i = 0; i < n; i++) {
    g.beginPath(); g.arc(w / 2 + (i - (n - 1) / 2) * 26, h * 0.66, 8, 0, Math.PI * 2);
    g.fillStyle = i >= done.length ? 'rgba(255,255,255,0.15)' : done[i] > 0 ? LIME : RED; g.fill();
  }
}
function bar(g, x, y, w, h, bands, v, color, fill) {
  g.fillStyle = '#1a0624'; g.fillRect(x, y, w, h);
  for (const [a, b, c] of bands) { g.fillStyle = c; g.fillRect(x + a * w, y, (b - a) * w, h); }
  g.fillStyle = color;
  if (fill) g.fillRect(x, y, clamp(v, 0, 1) * w, h);
  else g.fillRect(x + clamp(v, 0, 1) * w - 3, y - 4, 6, h + 8);
}

/* ---------- the controller: one game at a time, over the world ---------- */
/**
 * createGames({ root, sfx, setModal }) → { play(kind, opts) → Promise<{ ok, quality, note }>, update(dt, now), active(),
 * state(), cancel() }. opts: { tier, mul (window ×, from talents and the tool), depth, tensionPct, biteMs, title }.
 */
export function createGames({ root, sfx = () => {}, setModal = () => {}, modalOpen = () => true }) {
  let cur = null;
  const inp = { down: false, pressed: false, axis: 0, pick: null, cursor: 0, submit: false, source: null };
  const held = { left: false, right: false, ptr: null };
  const pad = { prev: [] };
  const PRESS = ['Space', 'Enter', 'KeyE', 'KeyF', 'NumpadEnter'];
  const onKey = (e) => {
    if (!cur || (e.target && e.target.closest && e.target.closest('input, textarea, select'))) return;
    const down = e.type === 'keydown';
    e.preventDefault(); e.stopImmediatePropagation();
    if (down && e.code === 'Escape') return end({ ok: false, quality: 0, note: 'Stopped', cancelled: true });
    if (PRESS.includes(e.code) && !(cur.kind === 'warding' && e.code === 'Enter')) { if (down && !e.repeat) { inp.pressed = true; inp.source = 'key'; } if (!e.repeat) inp.down = down; }
    if (cur.kind === 'warding' && down && (e.code === 'Enter' || e.code === 'NumpadEnter')) inp.submit = true;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') held.left = down;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') held.right = down;
    if (down && (e.code === 'ArrowUp' || e.code === 'KeyW')) inp.cursor = -1;
    if (down && (e.code === 'ArrowDown' || e.code === 'KeyS')) inp.cursor = 1;
    const dg = /^Digit([1-6])$/.exec(e.code);
    if (down && dg) inp.pick = +dg[1] - 1;
  };
  function stagePointer(e) {
    if (!cur || cur.kind === 'warding') return;
    e.preventDefault();
    const r = cur.stage.getBoundingClientRect();
    if (e.type === 'pointerdown') { held.ptr = (e.clientX - r.left) / r.width * 2 - 1; inp.pressed = true; inp.down = true; inp.source = 'pointer'; try { cur.stage.setPointerCapture(e.pointerId); } catch (err) {} }
    else if (e.type === 'pointermove' && held.ptr !== null) held.ptr = (e.clientX - r.left) / r.width * 2 - 1;
    else if (e.type === 'pointerup' || e.type === 'pointercancel') { held.ptr = null; inp.down = false; }
  }
  function play(kind, opts = {}) {
    if (cur) cur.resolve({ ok: false, quality: 0, note: 'Stopped', cancelled: true });
    const o = { tier: 1, mul: 1, sfx, ...opts };
    const game = GAMES[kind](o, opts.rand || Math.random);
    const el = document.createElement('div');
    el.className = `cit-game cit-game-${kind}`;
    el.innerHTML = `<div class="cit-game-card" role="dialog" aria-label="${esc(game.title)}"><header><b>${esc(opts.title || game.title)}</b><button type="button" class="cit-x" data-tip="Stop this game (Esc)" aria-label="Stop">&#10005;</button></header>
      <div class="cit-game-stage">${kind === 'warding' ? '<div class="cit-game-dom"></div>' : ''}<canvas></canvas></div><p class="cit-game-hint">${esc(game.hint)}</p></div>`;
    root.appendChild(el);
    const stage = el.querySelector('.cit-game-stage'), canvas = el.querySelector('canvas');
    if (game.dom) game.dom(el.querySelector('.cit-game-dom'));
    el.querySelector('.cit-x').addEventListener('click', () => end({ ok: false, quality: 0, note: 'Stopped', cancelled: true }));
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) stage.addEventListener(ev, stagePointer);
    addEventListener('keydown', onKey, true); addEventListener('keyup', onKey, true);
    setModal(true);
    Object.assign(inp, { down: false, pressed: false, axis: 0, pick: null, cursor: 0, submit: false }); held.left = held.right = false; held.ptr = null;
    return new Promise((resolve) => { cur = { kind, game, el, stage, canvas, resolve, opts: o }; draw(); });
  }
  function end(r) {
    if (!cur) return;
    const c = cur; cur = null;
    removeEventListener('keydown', onKey, true); removeEventListener('keyup', onKey, true);
    c.el.classList.add('out');
    setTimeout(() => c.el.remove(), r.ok ? 500 : 250);
    setModal(false);
    c.resolve(r);
  }
  function pollPad() {
    const list = navigator.getGamepads ? navigator.getGamepads() : null;
    let gp = null;
    if (list) for (const g of list) if (g && g.connected) { gp = g; break; }
    if (!gp) return 0;
    const b = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5)), p = (i) => b(i) && !pad.prev[i];
    if (p(0)) { inp.pressed = true; inp.source = 'pad'; }
    if (b(0) !== !!pad.prev[0]) inp.down = b(0);
    if (p(3) || p(2)) inp.submit = true;
    if (p(12)) inp.cursor = -1;
    if (p(13)) inp.cursor = 1;
    for (let i = 0; i < gp.buttons.length; i++) pad.prev[i] = b(i);
    const ax = Math.abs(gp.axes[0] || 0) > 0.18 ? gp.axes[0] : 0;
    return clamp(ax + (b(15) ? 1 : 0) - (b(14) ? 1 : 0), -1, 1);
  }
  function draw() {
    if (!cur) return;
    const c = cur.canvas, r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    cur.game.draw(g, w, h);
  }
  return {
    play,
    active: () => !!cur,
    kind: () => cur && cur.kind,
    state: () => cur && { kind: cur.kind, ...cur.game.state() },
    cancel: () => end({ ok: false, quality: 0, note: 'Stopped', cancelled: true }),
    /** Each frame: the gamepad, the held keys, one tick of the game, then its drawing. */
    update(dt) {
      if (!cur) return;
      if (!modalOpen()) return end({ ok: false, quality: 0, note: 'Stopped', cancelled: true }); // the gamepad's B (main.js closed the modal)
      const padAxis = pollPad();
      inp.axis = held.ptr !== null ? clamp(held.ptr * 1.6, -1, 1) : clamp((held.right ? 1 : 0) - (held.left ? 1 : 0) + padAxis, -1, 1);
      const r = cur.game.tick(Math.min(dt, 0.05), inp);
      inp.pressed = false; inp.pick = null; inp.cursor = 0; inp.submit = false;
      if (r) { const done = cur; done.el.querySelector('.cit-game-hint').textContent = r.note || ''; done.el.classList.add(r.ok ? 'won' : 'lost'); draw(); return end(r); }
      draw();
    },
    /** Tests: press (and hold) the action as a player would. */
    input: (k) => { if (k === 'press') { inp.pressed = true; inp.down = true; inp.source = 'key'; } else if (k === 'release') inp.down = false; else if (k === 'submit') inp.submit = true; else if (typeof k === 'number') inp.pick = k; },
  };
}

/* ---------- the numbers (pure) ---------- */
/** Hashing's strike window (ms): shrinks with tier, grows with talents and the tool (mul). */
export const hashWindowMs = (tier, mul = 1) => Math.max(150, 430 - 28 * (tier - 1)) * mul;
/** Fishing's tension band, widened by the Angler's Line talent. */
export function fishBand(tensionPct = 0) { const half = 0.17 * (1 + tensionPct / 100); return [0.52 - half, 0.52 + half]; }
/** Farming's beat tolerance (ring radius either side of the circle). */
export const tendTol = (mul = 1) => 0.2 * mul;
/** A tend's score: 1 on the circle, 0 at the tolerance's edge or past it. */
export const tendScore = (r, target = 0.35, tol = 0.2) => clamp(1 - Math.abs(r - target) / tol, 0, 1);
/** Validating's quality: attest scores less 1 per forked block signed and 0.3 per empty press, over the good blocks. */
export const validScore = (score, slashes, spam, good) => clamp((score - slashes - spam * 0.3) / good, 0, 1);
/** Spirit's timing tolerance (s). */
export const breathTol = (mul = 1) => 0.45 * mul;
/** A breath's quality: the in-breath and out-breath each on time, halved if the hold broke. */
export function breathScore(pressAt, releaseAt, tIn, tOut, tol, broke) {
  if (pressAt === null || releaseAt === null) return 0;
  const a = clamp(1 - Math.abs(pressAt - tIn) / (tol * 2), 0, 1), b = clamp(1 - Math.abs(releaseAt - tOut) / (tol * 2), 0, 1);
  return a && b ? ((a + b) / 2) * (broke ? 0.5 : 1) : 0;
}
/** A price line of n marks, a mean-reverting walk with momentum (rand: a [0, 1) stream). */
export function priceSeries(n, rand, vol = 1) {
  const out = [];
  let p = 100, v = 0;
  for (let i = 0; i < n; i++) { v = v * 0.86 + (rand() - 0.5) * 1.6 * vol + (100 - p) * 0.02; p += v; out.push(Math.round(p * 10) / 10); }
  return out;
}
/** The best single buy-then-sell on a series (marks). */
export function tradeBest(series) {
  let lo = Infinity, best = 0;
  for (const p of series) { lo = Math.min(lo, p); best = Math.max(best, p - lo); }
  return best;
}
/** A trade's quality: its gain over the best gain the line offered (a loss or nothing is 0). */
export const tradeScore = (buy, sell, best, mul = 1) => (sell > buy && best > 0 ? clamp(((sell - buy) / best) * mul, 0, 1) : 0);
