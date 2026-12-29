// The page's pieces that are shown one by one while you play in VR: a sign where you looked as it came, a message over your
// other wrist, how it stands on that wrist like a watch, what your hand holds beside it. This finds which there are now,
// reads and paints them a little at a time, and puts each in its place, where it stays: none of them moves with your look.
import * as THREE from "three";
import { bounds, sum } from "./paint.js";
import { createPatch, meet, spot } from "./patch.js";
import { AT_HAND, BRIEF, SIGNS, STAYS, TOLD, WATCH, any, bare, covered } from "./pieces.js";

const LIFE = 4; // s a sign stands, after the last it said
const HOLD = 2.5, MOST = 12, UNSEEN = 1.5; // s a message stays once you've seen it; at all; and before it comes up ahead of you
const QUICK = ".gf-meter, .sp-gauge, .sk-range, .sf-ring, .ry-using"; // (meters you time: read in every picture)
const YOUNG = 800, SOON = 60, NEXT = 240, REST = 1500; // ms: how long one is new; from one reading to the next then; later on; and while nothing about it changes
/** ms till a piece is read again: quick (you time it), new (it still glides in), changed since, or still moving on the page. */
export const again = ({ quick, age, news, moves }) => (quick ? 0 : age < YOUNG ? SOON : news || moves ? NEXT : REST);
const KINDS = [["sign", SIGNS], ["brief", Object.keys(BRIEF)], ["stay", STAYS], ["told", TOLD], ["hand", AT_HAND], ["watch", WATCH.flat()]].map(([kind, list]) => ({ kind, now: any(list), ever: any(list.map(bare)) }));
const EVER = any(KINDS.map((k) => k.ever)), LINE = ".meta-chat-line";
const SEEN = { opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true };
/** Is that on the page for anyone to see? */
export const visible = (el) => el.isConnected && (el.checkVisibility ? el.checkVisibility(SEEN) : el.getClientRects().length > 0);
/** What a piece says now: another word, or another light lit, and it's news. */
const saying = (el) => `${el.className}|${el.textContent}|${[...el.children].map((c) => c.className).join()}`;
// (nobody's told of what's drawn on a canvas, a map say)
const moves = (el) => el.matches("canvas") || Boolean(el.querySelector("canvas")) || (el.getAnimations?.({ subtree: true }).some((a) => a.playState === "running") ?? true);

const UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4();
/** Turned to your eyes from where it is, upright. */
export const faces = (q, at, eye) => q.setFromRotationMatrix(M.lookAt(eye, at, UP));

/** painter: paint.js's; rename(el): a hint's keys by your controllers' names; tell(): a message has come up on your wrist. */
export function createBits({ painter, rename = () => {}, tell = () => {} }) {
  const root = new THREE.Group(), known = new Map(), live = new Map(), pool = [];
  root.name = "vr-signs";
  let looked = 0, reading = null, begun = 0, came = 0;

  function meetEl(el, first) {
    if (known.has(el) || !el.matches(EVER)) return;
    // (a line of the chat that was there before you is no news)
    known.set(el, { of: KINDS.filter((k) => el.matches(k.ever)), old: first && el.matches(LINE) });
  }
  /** Something new on the page: is it, or has it in it, a piece of ours? alone: only itself; first: it was there before you. */
  function add(node, { alone = false, first = false } = {}) {
    meetEl(node, first);
    if (!alone && node.firstElementChild) for (const e of node.querySelectorAll(EVER)) meetEl(e, first);
  }

  /** Something has changed there on the page (none: everywhere): what's read of it is old. */
  function touch(node = null) {
    for (const b of live.values()) if (!b.news && (!node || b.el.contains(node) || node.contains(b.el))) (b.news = true), (b.next = Math.min(b.next, b.read + NEXT));
  }

  const patchOf = (order) => {
    const p = pool.pop() ?? createPatch(order, 1.5);
    (p.mesh.renderOrder = order), (p.sum = 0), (p.mesh.visible = false);
    root.add(p.mesh);
    return p;
  };
  /** Which of them there are now, and what for: ten times a second. */
  function look(now, watching) {
    if (now - looked < 100) return;
    looked = now;
    const want = new Map(), rows = WATCH.map(() => []);
    for (const [el, k] of known) {
      if (!el.isConnected) {
        known.delete(el);
        continue;
      }
      if (k.old || !el.childNodes.length || !visible(el)) continue;
      const kind = k.of.find((q) => el.matches(q.now))?.kind;
      if (kind === "watch") {
        if (watching) WATCH.forEach((row, i) => row.forEach((s, j) => el.matches(s) && (rows[i][j] = el)));
      } else if (kind) want.set(el, kind);
    }
    for (const el of rows.find((r) => r.some(Boolean))?.filter(Boolean).slice(0, 2) ?? []) want.set(el, "watch");
    for (const [el, kind] of want) {
      // (part of a piece that's up is shown with it)
      if (kind !== "watch" && [...want].some(([o, q]) => o !== el && q !== "watch" && o.contains(el))) continue;
      const says = saying(el), had = live.get(el);
      const b = had ?? { el, kind, n: ++came, patch: patchOf(kind === "watch" || kind === "hand" ? 9030 : 9010), said: "", came: now, next: 0, read: 0, news: true, k: 0, seen: 0, ahead: false, over: false, empty: false, told: false, quick: el.matches(QUICK) };
      if (!had) live.set(el, b);
      else if (b.kind !== kind) (b.kind = kind), (b.came = now);
      if (says !== b.said) (b.said = says), (b.came = now), (b.next = 0);
      b.want = now;
    }
  }
  /** Whether it's to be there still. */
  function stands(b, now) {
    const here = b.want === looked, age = (now - b.came) / 1000;
    // (a message may be gone from the page before you've looked; one that asks you something stays till it's answered)
    if (b.kind === "told") return (here && b.el.matches(".toast-ask")) || (!b.over && age < MOST && b.seen < HOLD);
    if (!here) return false;
    return b.kind === "sign" ? age < LIFE : b.kind === "brief" ? age < BRIEF[Object.keys(BRIEF).find((s) => b.el.matches(s))] : true;
  }

  /** A few ms of reading and painting them: what has waited longest first. */
  function work(ms, now) {
    const end = performance.now() + ms;
    do {
      if (!reading) {
        let b = null;
        for (const q of live.values()) if (q.up && q.el.isConnected && q.next <= now && !(b?.next <= q.next)) b = q;
        if (!b) return;
        rename(b.el);
        (reading = { b, scan: painter.scan(b.el, { solid: true }) }), (begun = now), (b.news = false);
      }
      const r = reading.scan.next();
      if (!r.done) continue;
      const { b } = reading;
      reading = null;
      b.read = now;
      b.next = b.quick ? begun + 1 : now + again({ age: now - b.came, news: b.news, moves: !b.news && moves(b.el) });
      take(b, r.value);
    } while (performance.now() < end);
  }
  /** What a reading found → its picture. */
  function take(b, ops) {
    const all = bounds(ops) ?? { x: 0, y: 0, w: 0, h: 0 }; // (and no further than the page goes)
    const x = Math.floor(Math.max(0, all.x)), y = Math.floor(Math.max(0, all.y)), r = Math.ceil(Math.min(innerWidth, all.x + all.w)), d = Math.ceil(Math.min(innerHeight, all.y + all.h));
    if ((b.empty = !(r - x > 2 && d - y > 2))) return;
    const box = { x, y, w: r - x, h: d - y }, n = (sum(ops, x, y, box.w, box.h) + x * 7 + y * 13 + box.w * 17 + box.h) >>> 0;
    if (n === b.patch.sum) return;
    (b.patch.sum = n), b.patch.show(ops, box);
    if (b.kind === "told" && !b.told) (b.told = true), tell();
  }

  const E = new THREE.Vector3(), F = new THREE.Vector3();
  const gone = (b) => (b.patch.mesh.removeFromParent(), pool.push(b.patch), live.delete(b.el), reading?.b === b && (reading = null));
  return {
    root,
    add,
    touch,
    /** Whether an element is shown by itself now (so the hologram leaves it out). */
    shows: (el) => live.get(el)?.up ?? false,
    /** Whether a sign or a card stands before you now (then what comes joins it where that is). */
    get ahead() {
      for (const b of live.values()) if (b.k > 0 && b.on === "ahead") return true;
      return false;
    },
    get list() {
      return [...live.values()].map((b) => ({ el: b.el.className, kind: b.kind, on: b.on, k: b.k, box: b.patch.box, up: b.up, seen: b.seen, at: b.patch.mesh.position.toArray() }));
    },
    /**
     * Each frame while you play. head: { p, q }; main: the hand that plays, side: 1 if that's the right one; stand: where
     * what's ahead of you hangs (screen.js): { at(x, y, p, q), m: meters to a pixel }; wrist: your other hand ({ at, up, top }:
     * holo.js), or null; glance: you're looking at it; lid: the hologram's upper edge while it's open, or null; ms: what it
     * may take for itself.
     */
    update(dt, now, { head, main, side, stand, wrist, glance, lid, ms }) {
      F.set(0, 0, -1).applyQuaternion(head.q);
      look(now, glance && !lid);
      let high = 0.012, down = 0; // (how far the pieces over the wrist and beside the hand have got)
      const cards = [...live.values()].filter((b) => b.on === "ahead" && b.up && !b.empty && b.patch.sum).map((b) => ({ b, box: b.patch.box, asks: b.kind === "stay", n: b.n }));
      const aside = new Set([...(cards.length > 1 ? covered(cards) : [])].map((c) => c.b));
      // (how it stands is right over the hand, what's told you over that)
      for (const b of [...live.values()].sort((p, q) => (q.kind === "watch") - (p.kind === "watch"))) {
        const { mesh, box } = b.patch, { kind } = b;
        b.up = stands(b, now) && (kind !== "hand" || main.on);
        if (kind === "told") {
          if (b.k > 0.5) b.seen += b.ahead ? (dt * HOLD) / LIFE : glance ? dt : 0;
          // (not looked at: it comes up before you; a line of the chat never does)
          if (!b.seen && now - b.came > (wrist ? UNSEEN * 1000 : 0)) b.el.matches(LINE) ? (b.over = now - b.came > 6000) : (b.ahead = true);
        }
        b.on = kind === "told" ? (b.ahead ? "ahead" : "wrist") : kind === "watch" || kind === "hand" ? kind : "ahead";
        const near = b.on === "wrist" || b.on === "watch";
        b.k = Math.max(0, Math.min(1, b.k + (b.up && !b.empty && b.patch.sum && !aside.has(b) ? dt / 0.15 : -dt / 0.25)));
        mesh.visible = b.k > 0 && (!near || Boolean(wrist));
        if (!b.k && !b.up && b.want !== looked) gone(b);
        if (!mesh.visible) continue;
        const pop = 0.9 + 0.1 * (1 - (1 - b.k) ** 3);
        mesh.material.opacity = b.k;
        if (b.on === "ahead") {
          stand.at(box.x + box.w / 2, box.y + box.h / 2, mesh.position, mesh.quaternion);
          b.patch.size(stand.m * pop);
          continue;
        }
        let s;
        if (near) {
          s = kind === "watch" ? Math.min(0.0005, 0.17 / box.w, 0.11 / box.h) : Math.min(0.0006, 0.26 / box.w);
          E.copy(lid ?? wrist.at).addScaledVector(wrist.up, (lid ? 0 : wrist.top) + high + (box.h * s) / 2);
          high += box.h * s + 0.008;
        } else {
          // (out to the side of the hand that has it)
          s = Math.min(0.0005, 0.12 / box.w);
          E.set(side * (0.06 + (box.w * s) / 2), 0.035 - down - (box.h * s) / 2, 0).applyAxisAngle(UP, Math.atan2(-F.x, -F.z)).add(main.p);
          down += box.h * s + 0.004;
        }
        mesh.position.copy(E), faces(mesh.quaternion, E, head.p), b.patch.size(s * pop);
      }
      work(ms, now);
    },
    /** What a hand can press of them (pointer.js). */
    face: {
      whole: false,
      hit(h) {
        let best = null;
        for (const b of live.values()) {
          if (b.k < 0.6 || !b.up || b.on === "watch" || !b.patch.mesh.visible) continue;
          const g = meet(b.patch.mesh, h);
          if (g && !(best?.far <= g.far)) best = { x: b.patch.box.x + g.u * b.patch.box.w, y: b.patch.box.y + g.v * b.patch.box.h, far: g.far, tip: g.by === "tip" ? g.deep : null, b };
        }
        return best;
      },
      el: (g) => document.elementsFromPoint(g.x, g.y).find((e) => g.b.el.contains(e)) ?? null,
      at: (g, x, y, lift, out) => spot(g.b.patch, x, y, lift, out),
      turn: (g, x, q) => q.copy(g.b.patch.mesh.quaternion),
    },
    /** Where a pixel of the page is in the room, if one of them has it: a Vector3, or null. */
    where(x, y) {
      for (const { k, patch } of live.values()) {
        const b = patch.box;
        if (k > 0.5 && patch.mesh.visible && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) return spot(patch, x, y, 0, new THREE.Vector3());
      }
      return null;
    },
    /** A menu has come up: none of them is there. */
    hide() {
      for (const b of [...live.values()]) gone(b);
    },
    stop() {
      this.hide(), known.clear();
      for (const p of pool) p.dispose();
      pool.length = 0;
    },
  };
}
