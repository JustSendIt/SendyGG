/**
 * Sendy's Universe: the NPCs' offline index. Okapi BM25 (k1 1.2, b 0.75) over the knowledge
 * chunks (corpus.mjs), with a light stemmer and English stopwords. It answers questions when
 * Claude's brain is off, and names the topic of every question for the NPCs' topic counts (no
 * model call).
 */
const STOP = new Set(
  "a an and are as at be been but by can could did do does doing for from had has have how i if in into is it its just me my no not of on or our so some than that the their them then there these they this to too up us very was we were what when where which who why will with would you your yours i'm it's don't what's how's there's tell explain show please about any get got also hi hey hello".split(" "),
);
const K1 = 1.2;
const B = 0.75;

/** Lower case words of 2+ letters, stopwords out, a light suffix strip (swaps -> swap, staking -> stak). */
export function tokens(text) {
  const out = [];
  for (const w of String(text ?? "").toLowerCase().normalize("NFKD").match(/[a-z0-9]+/g) ?? []) {
    if (w.length < 2 || STOP.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}
function stem(w) {
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 4 && w.endsWith("ed") && !w.endsWith("eed")) w = w.slice(0, -2);
  else if (w.length > 4 && /(?:ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 4 && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1); // swapp -> swap
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1); // stake, staking -> stak
  return w;
}

/** An index over `docs` ([{ text, title?, ... }]): search(query, k) -> [{ doc, score }]. */
export function bm25(docs, { field = (d) => `${d.title ?? ""} ${d.title ?? ""} ${d.text}` } = {}) {
  const tf = [];
  const df = new Map();
  let total = 0;
  for (const d of docs) {
    const counts = new Map();
    const toks = tokens(field(d));
    for (const t of toks) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const t of counts.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    tf.push({ counts, len: toks.length });
    total += toks.length;
  }
  const avg = total / Math.max(1, docs.length);
  const N = docs.length;
  const idf = (t) => Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
  return {
    size: N,
    search(query, k = 3) {
      const q = [...new Set(tokens(query))];
      if (!q.length) return [];
      const scored = [];
      tf.forEach(({ counts, len }, i) => {
        let s = 0;
        for (const t of q) {
          const f = counts.get(t);
          if (!f) continue;
          s += idf(t) * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * len) / avg)));
        }
        if (s > 0) scored.push({ doc: docs[i], score: s });
      });
      return scored.sort((a, b) => b.score - a.score || a.doc.id - b.doc.id).slice(0, k);
    },
  };
}
