// What's new at a glance, for the About page (about.js): a short summary of the past week's log, with the full log
// behind "Read more" (the owner, 2026-12-06: "only a quick summary ... then allow the user to read the full logs
// through a drop down", so the Guide's start is what a visitor sees first). Pure: the tests import it directly.

const DAY_MS = 86_400_000;
const TOPIC = /^([^:]{2,34}):\s/;
const at = (d) => Date.parse(`${d}T12:00:00Z`);

/** A line's topic, the words before its first colon ("World Kit: …" → "World Kit"); "New …" headlines have none. */
export function topicOf(line) {
  const m = TOPIC.exec(String(line));
  return m && !/^New\b/.test(m[1]) ? m[1].trim() : null;
}

/** A "New: …" feature headline, cut to its name ("New: Emotes are items: six slots …" → "Emotes are items"). */
export function headlineOf(line) {
  const m = /^New:\s+(.+)$/.exec(String(line));
  if (!m) return null;
  const name = m[1].split(/[:;]/)[0].trim();
  return name.length > 64 ? `${name.slice(0, 61).trimEnd()}…` : name;
}

/**
 * The past `days` days of `news` ([{ date, items }], newest first, as about.js newsOf makes it): how many changes,
 * the latest day, the topics with the most changes (a narrower topic folded into a broader one it starts with, so
 * "Send Golf parties" counts as "Send Golf") and the newest feature headlines.
 */
export function newsSummary(news = [], { days = 7, topics = 6, headlines = 3 } = {}) {
  const latest = news[0]?.date ?? null;
  const recent = latest ? news.filter((e) => at(latest) - at(e.date) < days * DAY_MS) : [];
  const items = recent.flatMap((e) => e.items ?? []);
  const counts = new Map();
  for (const t of items) {
    const k = topicOf(t);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const merged = new Map();
  for (const k of [...counts.keys()].sort((a, b) => a.length - b.length)) {
    const into = [...merged.keys()].find((m) => k.startsWith(`${m} `)) ?? k;
    merged.set(into, (merged.get(into) ?? 0) + counts.get(k));
  }
  return {
    count: items.length,
    latest,
    topics: [...merged].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, topics).map(([k]) => k),
    headlines: [...new Set(items.map(headlineOf).filter(Boolean))].slice(0, headlines),
  };
}

/** "Dec 6" for a "2026-12-06" date. */
export const dayLabel = (d) => new Date(at(d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const listed = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** The summary as a sentence or two. */
export function summaryText(s) {
  if (!s?.count) return "";
  const lead = `${s.count.toLocaleString("en-US")} update${s.count === 1 ? "" : "s"} reached sendy.gg this past week, the latest on ${dayLabel(s.latest)}.`;
  return s.topics.length ? `${lead} The most work went into ${listed(s.topics)}.` : lead;
}
