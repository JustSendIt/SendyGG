// A party's code, for the server and every page alike (Send Sports, Send Golf, Send Racing, Send Skiing, the Send Colosseum, and the
// invite links between them: one code space). Pure: no DOM, no imports, so game/meta/*.mjs imports it too.
//
// Six letters from 24 (no I or O: they read as 1 and 0): 191 million codes. (It was four letters, 331,776, which a
// stranger could find by trying.)

/** How many letters a code has. */
export const CODE_LEN = 6;
/** The letters a new code is made from. */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
/** A whole code, as the server keeps it. */
export const CODE_RE = /^[A-Z]{6}$/;
/** The same as a pattern's source, for a longer pattern to embed (a room's name, an input's `pattern`). */
export const CODE_PATTERN = "[A-Z]{6}";
/** An example for a message: "A party's code is six letters, like ABCDEF." */
export const CODE_EXAMPLE = "ABCDEF";
export const CODE_WORDS = `A party's code is six letters, like ${CODE_EXAMPLE}.`;

/** What a page is told when it tries to get into a party its host has locked ({ op: "lock", on: true }). */
export const PARTY_LOCKED = "This party is locked. Ask the host to unlock it.";

/**
 * A code as someone typed or pasted it: upper case, spaces and dashes (and anything else that is no letter) taken off,
 * and out of a pasted link's ?party= (or ?watch=) if that is what it is. At most CODE_LEN letters; check with isCode.
 */
export function readCode(v) {
  const s = String(v ?? "");
  const m = /(?:^|[?&#\s])(?:party|watch)=([a-z\s-]+)/i.exec(s);
  return (m ? m[1] : s).toUpperCase().replace(/[^A-Z]/g, "").slice(0, CODE_LEN);
}
/** Is `v` a whole code already (six capital letters)? */
export const isCode = (v) => CODE_RE.test(String(v ?? ""));
/** A new code from `random` (() => [0, 1)); the caller checks that no party has it. */
export function makeCode(random = Math.random) {
  let s = "";
  for (let i = 0; i < CODE_LEN; i++) s += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return s;
}
