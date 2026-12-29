// Which part of the page's screen goes where in VR. While you play nothing hangs in front of you but what you have to see
// at that very moment; everything else a screen has round its edges is the hologram on your wrist (holo.js), open only
// while you want it. Tables of the page's own class names, and the sums that fold a screen full of pieces with a hole in
// the middle into a panel you can hold. Pure: vr.test.mjs reads it too (and that every name here is still one the game uses).

/** Never shown: the 3D picture itself, the crosshair (your hand's own mark stands in), a phone's thumb controls, the
 *  headset's button, the tips that follow a mouse. */
export const NOT_HERE = [
  ".meta-canvas", ".meta-crosshair", ".ry-scope", ".vr-enter", "script", "style", "link", "template", "noscript",
  ".meta-touch", ".meta-stick", ".sp-pad", ".sp-touch", ".sf-stickpad", ".cl-stickpad", ".rc-touch", ".pk-touch", ".sk-touch",
];
/** Tints, flashes and speed lines over the whole picture, and arrows at its edges: a screen's own, with no place in a world
 *  that's all around you (what they say is felt in your hands, and seen at the rim of your view: visor.js). */
export const VEILS = [".ry-hurt", ".cb-hurt", ".ry-outside", ".cb-slow", ".meta-under", ".quirk-flash", ".meta-flash", ".meta-speed", ".rc-lines", ".sf-fade", ".ry-hitx", ".party-cue", ".sp-find"];
/** Pinned to somebody or something: each a small sheet right there in the world (floats.js). */
export const PINNED = [".meta-labels > *", ".sp-plates > .meta-label", ".cb-float", ".fun-float", ".gf-tag:not(.edge)", ".sp-shot:not(.in-hand)", ".ry-name.on", ".sky-cue.on:not(.edge)", ".cit-way", ".meta-prompt.on", ".sea-tag"];

/** Said in a moment and gone: each stands where you looked as it came, for a few seconds, wherever you turn meanwhile. */
export const SIGNS = [
  ".sp-pop", ".sp-call", ".cel-pop", ".bc-call", ".bc-replay", ".gf-news", ".gf-toast", ".rc-toast", ".rc-count", ".sk-flash",
  ".sf-count", ".sf-pops", ".sf-wave", ".cl-count", ".cl-pops", ".cl-warn", ".cl-gust", ".ry-hint", ".ar-banner", ".cir-lights",
  ".cir-go", ".cir-pop", ".cir-count", ".fun-say", ".fun-banner", ".pk-pop", ".pk-hint", ".ski-pop", ".ski-count", ".sky-count",
  ".meta-banner", ".co-banner", ".meta-surf-flash", ".quirk-pop", ".sea-chip",
];
/** A card of any kind (a conversation put away to its small button is none). */
export const CARD = "[role=dialog]:not(.dlg-min)";
/** There as long as the page has them: they ask something of you, or it's no use without them (a meter you time). */
export const STAYS = [
  ".bc-lineup", ".bc-how", ".sk-range", ".sf-ring", ".gf-meter", ".ry-fire", ".ry-drop", ".ar-back", ".ar-board",
  ".sp-calls", ".ar-kits", ".meta-dolphin-ask", ".meta-notice", ".portal-card", ".ski-lodge", ".meta-talk.open", CARD,
];
/** Of those, shown for a while and then only on your wrist. s. */
export const BRIEF = { ".meta-go": 8, ".sp-cardbox": 7, '.co-panel:not([data-view="live"])': 12 };
/** Told to you alone: they come up over your other wrist, with a tick in that hand. */
export const TOLD = [".toast", ".gf-caddy-say", ".sky-feed.on", ".meta-chat-line:not(.is-sys)"];
/** At your wrist when you look at it, like a watch: how it stands. The first row with something in it, two pieces at most. */
export const WATCH = [
  [".sp-board", ".sp-shotclock"], [".gf-hole", ".gf-dist"], [".rc-top", ".rc-speed"], [".sf-top"], [".cl-top", ".cl-arms"],
  [".ar-score", ".ry-vitals"], [".ry-top", ".ry-vitals"], [".cb-vitals"], [".cir-lap", ".cir-race", ".cir-dash"], [".ski-run", ".ski-heat"],
  [".meta-breath", ".pk-panel"], [".meta-surf"], [".sea-chart", ".sea-gauge"], [".meta-minimap-wrap"],
];
/** Beside the hand that plays: what it holds, and how hard. */
export const AT_HAND = [".ry-slot.cur", ".ry-using", ".sp-gauge", ".sp-shot.in-hand"];
/** A box to answer that sits low, or none of the page's own cards: a menu all the same. */
export const LOW = [".cit-dialog", ".dlg.open:not(.dlg-min)", ".vr-keys", ".vr-list"];

export const any = (...lists) => lists.flat().join(", ");
/** A name without what it says of the moment (".toast.on:not(.edge)" → ".toast"): what to look for on the page. */
export const bare = (name) => name.replace(/\.(on|open|cur)(?![\w-])|:not\([^)]*\)/g, "");

/**
 * The boxes ({ x, y, w, h }) that touch, or nearly (gap), as one: [{ x, y, w, h, of: which ones, in order }]. No two of what
 * comes out touch either, so each can be a picture of its own.
 */
export function clusters(boxes, gap = 10) {
  const out = [];
  boxes.forEach((b, n) => {
    const c = { x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h, of: [n] };
    // (whatever it touches becomes part of it, which may bring it up against the next)
    for (let i = 0; i < out.length; ) {
      const o = out[i];
      if (o.x > c.r + gap || o.r < c.x - gap || o.y > c.b + gap || o.b < c.y - gap) {
        i++;
        continue;
      }
      (c.x = Math.min(c.x, o.x)), (c.y = Math.min(c.y, o.y)), (c.r = Math.max(c.r, o.r)), (c.b = Math.max(c.b, o.b)), c.of.push(...o.of);
      out.splice(i, 1);
      i = 0;
    }
    out.push(c);
  });
  return out.map((c) => ({ x: c.x, y: c.y, w: c.r - c.x, h: c.b - c.y, of: c.of.sort((p, q) => p - q) }));
}

/**
 * A screen folded into a panel: its pieces (boxes that don't touch) from its top to its foot, each as far up as there's
 * room and as near as can be to the side it was on, with the empty middle gone. wide: how wide the panel is (or as wide as
 * its widest piece). → { w, h, at: [{ x, y }] }, each piece's new corner, in the order they came.
 */
export function fold(pieces, { wide = 720, gap = 12 } = {}) {
  const at = pieces.map(() => ({ x: 0, y: 0 }));
  if (!pieces.length) return { w: 0, h: 0, at };
  const w = Math.max(wide, ...pieces.map((p) => p.w)), from = Math.min(...pieces.map((p) => p.x)), room = Math.max(...pieces.map((p) => p.x + p.w)) - from, put = [];
  const order = pieces.map((p, i) => ({ p, i, mid: p.y + p.h / 2 })).sort((a, b) => a.mid - b.mid || a.p.x - b.p.x);
  for (const { p, i } of order) {
    const own = room - p.w > 1 ? ((p.x - from) / (room - p.w)) * (w - p.w) : (w - p.w) / 2, xs = [own, 0, w - p.w], ys = [0];
    for (const q of put) xs.push(q.x + q.w + gap, q.x - gap - p.w), ys.push(q.y + q.h + gap);
    let best = null;
    for (const x of xs) {
      if (x < 0 || x > w - p.w + 0.01) continue;
      for (const y of ys) {
        const cost = y + p.h + Math.abs(x - own) * 0.35;
        if (best?.cost <= cost || put.some((q) => x < q.x + q.w + gap - 0.01 && q.x < x + p.w + gap - 0.01 && y < q.y + q.h + gap - 0.01 && q.y < y + p.h + gap - 0.01)) continue;
        best = { x, y, cost };
      }
    }
    put.push({ x: best.x, y: best.y, w: p.w, h: p.h }), (at[i] = { x: best.x, y: best.y });
  }
  return { w, h: Math.max(...put.map((q) => q.y + q.h)), at };
}

/** A box's edges out to the next whole step, so that a clock that ticks doesn't move everything beside it. */
export const steady = (b, step = 8) => {
  const x = Math.floor(b.x / step) * step, y = Math.floor(b.y / step) * step;
  return { x, y, w: Math.ceil((b.x + b.w) / step) * step - x, h: Math.ceil((b.y + b.h) / step) * step - y };
};
/** How much of two boxes is the same place: px². */
export const shared = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/**
 * Two cards at one place can't be read: the one that came last is what you're at, and the other makes way till that's gone.
 * cards: [{ box, asks: it's there for an answer, n: in which order they came }] → those that make way, as a Set. (A word said
 * in passing never hides a card that asks.)
 */
export function covered(cards) {
  const out = new Set();
  for (const a of cards) for (const b of cards) if (b.n > a.n && (b.asks || !a.asks) && shared(a.box, b.box) > 0.12 * Math.min(a.box.w * a.box.h, b.box.w * b.box.h)) out.add(a);
  return out;
}
