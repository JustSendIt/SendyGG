/**
 * The chat word filter (text.mjs cleanChat calls it; the list is words.mjs, server only).
 *
 * maskWords(text) shows each listed word as "•••" and leaves the rest of the line as it is: the line still sends. A
 * word is matched WHOLE, after light normalising, so an ordinary word that only contains one is never touched:
 *
 *   case             any
 *   letter swaps     0 → o, 1 → i or l, 3 → e, 4 → a, 5 → s, 7 → t, @ → a, $ → s, ! → i
 *   stretched        a letter held down ("shiiiit"): every letter of the listed word at least as often as the word has
 *                    it, in the same order, and no other letter ("con" is not a stretched "coon")
 *   starred          one * for one or two letters ("f*ck", "f**k", "sh*t"), when two real letters or more are left
 *
 * A "word" is a run of letters, digits and the swap signs; punctuation at its ends is not part of it ("word!" and
 * "(word)" are the word). English only for now.
 */
import { MASK, WORDS } from "./words.mjs";

const SWAP = { 0: "o", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" };
const TOKEN = /[\p{L}\p{N}@$!*]+/gu;
/** A word's letters with how often each comes in a row: "coon" → [["c",1],["o",2],["n",1]]. */
const runs = (w) => {
  const out = [];
  for (const ch of w) out.at(-1)?.[0] === ch ? out.at(-1)[1]++ : out.push([ch, 1]);
  return out;
};
const squeeze = (w) => runs(w).map((r) => r[0]).join("");
// the list by its squeezed spelling, each with its runs (a stretched word is looked up by what it squeezes to)
const BY_SQUEEZED = new Map();
for (const w of WORDS) {
  const k = squeeze(w);
  if (!BY_SQUEEZED.has(k)) BY_SQUEEZED.set(k, []);
  BY_SQUEEZED.get(k).push(runs(w));
}
const LISTED = [...WORDS];

/** Is `s` (lower case, letters only) a listed word, as it is or stretched? */
function listed(s) {
  if (WORDS.has(s)) return true;
  const mine = runs(s), cand = BY_SQUEEZED.get(mine.map((r) => r[0]).join(""));
  return Boolean(cand) && cand.some((word) => word.every((r, i) => mine[i][1] >= r[1]));
}
/** Every reading of a token's swaps (1 is an i or an l), lower case; null when something in it is no letter after them. */
function readings(tok) {
  let out = [""];
  for (const ch of tok.toLowerCase()) {
    const to = ch === "1" ? ["i", "l"] : [SWAP[ch] ?? ch];
    if (to.some((c) => !/^\p{L}$/u.test(c))) return null;
    out = out.flatMap((s) => to.map((c) => s + c));
    if (out.length > 16) out = out.slice(0, 16);
  }
  return out;
}
/** A starred token ("f**k"): does it spell a listed word with a letter or two for each star? */
function starred(tok) {
  const parts = tok.toLowerCase().split("*");
  if (parts.length < 2 || parts.length > 4) return false;
  const letters = parts.map((p) => readings(p));
  if (letters.some((r) => r === null) || parts.join("").length < 2) return false;
  // (each part's first reading is enough here: a starred word with digit swaps too is rare, and the first is the common one)
  const re = new RegExp(`^${letters.map((r) => r[0].replace(/[^a-z]/g, "")).join("[a-z]{1,2}")}$`);
  return LISTED.some((w) => re.test(w));
}
/** Is this token a listed word? */
function bad(tok) {
  if (tok.length < 3 || tok.length > 40) return false;
  if (tok.includes("*")) return starred(tok);
  const r = readings(tok);
  return Boolean(r) && r.some(listed);
}

/** `text` with each listed word shown as "•••" (words.mjs MASK). */
export function maskWords(text) {
  return String(text ?? "").replace(TOKEN, (tok) => {
    if (bad(tok)) return MASK;
    // punctuation at a word's ends is not the word: "word!!", "*word*", "$word" (a sign inside one may be a swap)
    const m = /^([@$!*]*)(.*?)([@$!*]*)$/su.exec(tok);
    if (m && (m[1] || m[3])) {
      // the fewest signs taken off that leave a listed word (so "sh!t!" is read as "sh!t" + "!")
      for (let a = 0; a <= m[1].length; a++) {
        for (let b = 0; b <= m[3].length; b++) {
          if (!a && !b) continue;
          const core = tok.slice(a, tok.length - b);
          if (bad(core)) return tok.slice(0, a) + MASK + tok.slice(tok.length - b);
        }
      }
    }
    return tok;
  });
}
