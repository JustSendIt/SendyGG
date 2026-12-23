// A colour as the game keeps it: "#rrggbb", lower case. Pure (the server imports it too: every colour it saves is
// read through it, so "#RGB", "#RRGGBB", with or without the #, all become the same six digits, and nothing else passes).

/** "#RGB", "#RRGGBB" (the # optional, any case) as "#rrggbb"; null for anything else. */
export function normalizeHex(v) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typeof v === "string" ? v.trim() : "");
  if (!m) return null;
  const x = m[1].toLowerCase();
  return `#${x.length === 3 ? [...x].map((c) => c + c).join("") : x}`;
}
