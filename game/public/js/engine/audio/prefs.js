// The player's sound settings, the same on every page and in every game (owner, 2026-12-06: "allow users to easily
// turn off the music and the game sounds separately or simply mute all sounds in all games"): 🎵 the music on or off
// and its volume, 🔊 the game's sounds (effects, the world around you, other players' voices) on or off and their
// volume, and 🔇 mute all: everything at once, and off again, everything as it was. Pure, so Node tests it: sfx.js
// applies it, every page's 🔊 button (engine/audiobtn.js) and Settings change it, it is kept on this device in
// localStorage "sendy.audio" for every page, and the main app's save carries it to the player's Send ID (main.js).

/** What a new player hears. `at` is when the settings last changed (ms): the newest copy wins across pages. */
export const DEFAULTS = Object.freeze({ music: 0.6, sfx: 0.8, master: 1, musicOn: true, sfxOn: true, muted: false, space: true, at: 0 });

const unit = (x, d) => {
  const v = Number(x);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d;
};
const bool = (x, d) => (typeof x === "boolean" ? x : d);

/**
 * Any stored or saved copy (or a part of one) → full settings. Older copies only had { sound, music, sfx, master,
 * space }: their Sound switch (sound: false) was mute all, and a volume at 0 meant off.
 */
export function normal(o = {}, base = DEFAULTS) {
  const src = o && typeof o === "object" ? o : {};
  const music = unit(src.music, base.music);
  const sfx = unit(src.sfx, base.sfx);
  return {
    music,
    sfx,
    master: unit(src.master, base.master),
    musicOn: bool(src.musicOn, "music" in src && !("musicOn" in src) ? music > 0 : base.musicOn),
    sfxOn: bool(src.sfxOn, "sfx" in src && !("sfxOn" in src) ? sfx > 0 : base.sfxOn),
    muted: bool(src.muted, typeof src.sound === "boolean" ? !src.sound : base.muted),
    space: bool(src.space, base.space),
    at: Number.isFinite(Number(src.at)) ? Number(src.at) : base.at,
  };
}

/**
 * A change (any subset) applied to settings, stamped `now`. A volume raised from 0 turns its part on again, and a part
 * turned on at volume 0 comes back at the usual level.
 */
export function change(p, patch = {}, now = Date.now()) {
  const next = normal({ ...p, ...patch }, p);
  for (const [vol, on] of [["music", "musicOn"], ["sfx", "sfxOn"]]) {
    if (vol in patch && !(on in patch) && next[vol] > 0 && p[vol] === 0) next[on] = true;
    if (patch[on] === true && next[vol] === 0) next[vol] = DEFAULTS[vol];
  }
  next.at = now;
  return next;
}

/** The levels each bus plays at (0..1, before the volume taper): what mute all and the two switches leave. */
export const heard = (p) => ({
  music: p.muted || !p.musicOn ? 0 : p.music,
  sfx: p.muted || !p.sfxOn ? 0 : p.sfx,
  master: p.muted ? 0 : p.master,
});
export const musicHeard = (p) => heard(p).music > 0 && p.master > 0;
export const sfxHeard = (p) => heard(p).sfx > 0 && p.master > 0;

/** Of two copies (this device's, the save's), the one changed last; equal times keep the first. */
export const newest = (a, b) => (normal(b).at > normal(a).at ? normal(b) : normal(a));

/** What a page's stored copy holds (the old `sound` key kept for pages that still read it). */
export const stored = (p) => ({ ...p, sound: !p.muted });

/** The 🔊 button's face: 🔇 all muted, 🔈 one of the two off, 🔊 both on. */
export const faceOf = (p) => (p.muted || (!musicHeard(p) && !sfxHeard(p)) ? "🔇" : musicHeard(p) && sfxHeard(p) ? "🔊" : "🔈");
