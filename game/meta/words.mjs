/**
 * The chat word filter's list (server only: nothing under game/meta is ever served to a browser).
 *
 * Slurs and strong profanity, English only for now. text.mjs maskWords matches them as WHOLE words after light
 * normalising (case; the common letter swaps 0 1 3 4 5 7 @ $ !; stretched letters; one or two * for letters), and
 * masks each with "•••": the line still sends. An ordinary word that only contains one (Scunthorpe, shiitake, class,
 * cocktail, raccoon) is never touched, and mild words (damn, hell, crap, ass) are not on the list.
 *
 * To add a word: its plain lower-case spelling in SLURS or PROFANITY (every form you mean, plurals too), or a stem in
 * STEMS to have the usual endings made for it. Then `node --test game/meta/test/words.test.mjs`.
 */

/** Slurs: each form spelled out (no endings are made up for these). */
export const SLURS = [
  "nigger", "niggers", "nigga", "niggas", "niggah", "nigguh",
  "faggot", "faggots", "fag", "fags", "faggy",
  "dyke", "dykes",
  "tranny", "trannies",
  "retard", "retards", "retarded",
  "spic", "spics",
  "kike", "kikes", "kyke", "kykes",
  "chink", "chinks",
  "gook", "gooks",
  "wetback", "wetbacks",
  "coon", "coons",
  "paki", "pakis",
  "beaner", "beaners",
  "raghead", "ragheads",
  "towelhead", "towelheads",
  "shemale", "shemales",
];

/** Strong profanity whose forms are spelled out. */
export const PROFANITY = [
  "motherfucker", "motherfuckers", "motherfucking", "motherfuckin",
  "cocksucker", "cocksuckers",
  "bullshit", "horseshit", "dipshit", "dipshits", "batshit", "apeshit",
  "asshole", "assholes", "arsehole", "arseholes",
  "dickhead", "dickheads",
  "wanker", "wankers",
  "whore", "whores",
  "slut", "sluts", "slutty",
  "twat", "twats",
  "cunt", "cunts", "cunty",
];

/** Stems that take the usual endings (STEM_ENDINGS): fuck → fucks, fucked, fucker, fucking, fuckin, fuckhead… */
export const STEMS = ["fuck", "shit", "bitch"];
export const STEM_ENDINGS = ["", "s", "es", "ed", "er", "ers", "ing", "in", "y", "ty", "ting", "ted", "ter", "ters", "head", "heads", "face", "faces", "wit", "wits", "hole", "holes", "bag", "bags", "show", "tard", "tards", "boy", "boi", "ass", "off", "up"];

/** Every listed word, lower case. */
export const WORDS = new Set([...SLURS, ...PROFANITY, ...STEMS.flatMap((s) => STEM_ENDINGS.map((e) => s + e))]);
/** What a masked word is shown as. */
export const MASK = "•••";
