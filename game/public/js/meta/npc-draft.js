// The Sendy Universe cast in the games (owner, 2026-12-04: "make all the npcs playing in the sports games from the Sendy
// Universe NPCs with no duplicates playing at one time. Rotate them randomly."). Every CPU player in Send Sports, Send
// Racing and the Sky Circuit's NPC races is one of game/meta/npcs.json's NPCs (the islands' and the Sendlands'), by
// name, in their own colours, with a line of their own on a goal or a win. The server keeps ONE draft (meta/cast.mjs)
// and every game draws from it: an NPC playing in one match or race isn't drafted into another until it's over, each
// draw is a fresh random one, weighted away from whoever played most recently, so you meet different NPCs over time.
// Who they are never changes how well they play: that's the game's level.
//
//   castOf(npcs) → [{ id, name, colors: { primary, secondary, accent }, lines }]   (npcs.json's `npcs`)
//   const draft = createDraft({ cast, random, clock });
//   draft.take(holder, n) → n distinct cast entries (more for a holder that has some: none it has already)
//   draft.adopt(holder, ids)   draft.release(holder, ids?)   draft.busy() → ids playing now   draft.held(holder) → its entries
//   lineOf(entry, random) → one of their lines (or "")

/**
 * The islands' NPCs as Sendlings (their models' colours, npcs.json `look`; the Sendlands' folk carry their own `dress`):
 * [primary, secondary, accent].
 */
export const ISLAND_TINTS = {
  sendy: ["#9ee81f", "#f6f2ff", "#c6f000"],
  ribbit: ["#4dffb8", "#fff4dc", "#1f1238"],
  shibe: ["#ffb340", "#fff4dc", "#c6f000"],
  ape: ["#7b5cff", "#9fe0ff", "#1f1238"],
  bull: ["#ff2bd6", "#f6f2ff", "#00e5ff"],
  bear: ["#8a5a3c", "#1f1238", "#c6f000"],
  rooster: ["#ffb340", "#ffe14d", "#ff4d4d"],
  wizard: ["#6a3fd8", "#fff4dc", "#9fe0ff"],
  upbot: ["#f4ecff", "#1f1238", "#9fe0ff"],
  raccoon: ["#8e8aa6", "#1f1238", "#fff4dc"],
  whale: ["#3a6dff", "#9fe0ff", "#f6f2ff"],
  hammy: ["#ffe14d", "#fff4dc", "#ff7bd5"],
  gigabrain: ["#ff7bd5", "#f6f2ff", "#9fe0ff"],
  feels: ["#9fe0ff", "#ff7bd5", "#f6f2ff"],
  chad: ["#c6f000", "#1f1238", "#f6f2ff"],
  moonkid: ["#f6f2ff", "#c6f000", "#ffd23a"],
  glitchcat: ["#1f1238", "#00e5ff", "#ff2bd6"],
  ser: ["#c9ccd6", "#ffd23a", "#c6f000"],
  fren: ["#3fc58a", "#fff4dc", "#1f1238"],
  wen: ["#3b2a8a", "#9fe0ff", "#f6f2ff"],
  anon: ["#8a4fff", "#1f1238", "#f6f2ff"],
  rekt: ["#ff7a4d", "#fff4dc", "#1f1238"],
};
const LINE_MAX = 90; // a line short enough for a toast

/** An NPC's name as a player's: a guild's or a shop's keeper goes by what they are ("Attack Guild" plays as "Attack Master"). */
const US = (s) => s.replace(/\bDefence\b/g, "Defense").replace(/\bdefence\b/g, "defense").replace(/\bArmourer\b/g, "Armorer").replace(/\barmourer\b/g, "armorer");
export const playerName = (name) => US(name).replace(/ Guild$/, " Master").replace(/^the /, "The ");

/** The game cast from npcs.json's NPCs: who they are, their colours as a Sendling, their short lines. */
export function castOf(npcs) {
  return npcs.map((n) => {
    const t = ISLAND_TINTS[n.id], d = n.dress?.colors;
    const colors = d ? { primary: d.primary, secondary: d.secondary, accent: d.accent } : t ? { primary: t[0], secondary: t[1], accent: t[2] } : null;
    const lines = [...(n.catchphrases ?? []), ...(n.barks ?? [])].filter((s) => typeof s === "string" && s.length <= LINE_MAX);
    return { id: n.id, name: playerName(n.name), colors, lines: lines.slice(0, 6).map(US) };
  });
}

/** One of an NPC's own lines ("" if it has none). */
export const lineOf = (c, random = Math.random) => (c?.lines?.length ? c.lines[Math.floor(random() * c.lines.length)] : "");

/**
 * The draft: who's playing where. `span` draws back is how far "recently" reaches: an NPC just drafted is
 * ((age + 1) / (span + 1))² as likely as a rested one. A holder forgotten for `ttlMs` (a bug, a crash) lets go.
 */
export function createDraft({ cast = [], random = Math.random, clock = Date.now, span = Math.max(4, cast.length >> 1), ttlMs = 3 * 3600e3 } = {}) {
  const byId = new Map(cast.map((c) => [c.id, c]));
  const playing = new Map(); // id → how many holders have them (1, unless every NPC was out at once)
  const holders = new Map(); // holder → { ids: [], at }
  const last = new Map(); // id → the draw that last took them
  let draws = 0;

  const weight = (c) => {
    const age = last.has(c.id) ? draws - last.get(c.id) : Infinity;
    return age >= span ? 1 : ((age + 1) / (span + 1)) ** 2;
  };
  /** k of `list` at random by weight, none twice. */
  function pick(list, k) {
    const pool = list.map((c) => ({ c, w: weight(c) })), out = [];
    while (out.length < k && pool.length) {
      let r = random() * pool.reduce((s, x) => s + x.w, 0), i = 0;
      while (i < pool.length - 1 && (r -= pool[i].w) > 0) i++;
      out.push(pool.splice(i, 1)[0].c);
    }
    return out;
  }
  function sweep() {
    const t = clock();
    for (const [h, x] of holders) if (t - x.at > ttlMs) release(h);
  }
  function take(holder, n) {
    sweep();
    n = Math.max(0, Math.floor(Number(n) || 0));
    const H = holders.get(holder) ?? { ids: [], at: clock() };
    const mine = new Set(H.ids);
    // the free ones first; only if every NPC is out somewhere, the ones in the fewest other places (never one it has)
    let out = pick(cast.filter((c) => !mine.has(c.id) && !playing.get(c.id)), n);
    for (let k = 1; out.length < n && k < 64; k++) out = out.concat(pick(cast.filter((c) => !mine.has(c.id) && playing.get(c.id) === k), n - out.length));
    if (!out.length) return [];
    draws++;
    for (const c of out) H.ids.push(c.id), playing.set(c.id, (playing.get(c.id) ?? 0) + 1), last.set(c.id, draws);
    holders.set(holder, H);
    return out;
  }
  /** `holder` has these NPCs already (a game taken up again after a restart). */
  function adopt(holder, ids) {
    const H = holders.get(holder) ?? { ids: [], at: clock() };
    for (const id of ids) if (byId.has(id) && !H.ids.includes(id)) H.ids.push(id), playing.set(id, (playing.get(id) ?? 0) + 1);
    holders.set(holder, H);
  }
  function release(holder, ids = null) {
    const H = holders.get(holder);
    if (!H) return;
    const go = ids ? H.ids.filter((id) => ids.includes(id)) : H.ids;
    for (const id of go) {
      const k = (playing.get(id) ?? 1) - 1;
      if (k > 0) playing.set(id, k);
      else playing.delete(id);
    }
    H.ids = ids ? H.ids.filter((id) => !go.includes(id)) : [];
    if (!H.ids.length) holders.delete(holder);
  }
  return {
    take,
    adopt,
    release,
    busy: () => [...playing.keys()],
    held: (holder) => (holders.get(holder)?.ids ?? []).map((id) => byId.get(id)),
    byId: (id) => byId.get(id) ?? null,
    size: cast.length,
  };
}
