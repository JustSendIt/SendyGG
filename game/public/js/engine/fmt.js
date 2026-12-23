// One way to write a number and a date (the interface audit, 2026-12-08: "1,200" in one place and "1.200" in another on
// a German phone, dates in the device's style beside English month names). The game's words are English, so its numbers
// and dates are too. Pure: no page needed.

/** 1200 → "1,200". */
export const fmtN = (v) => Number(v ?? 0).toLocaleString("en-US");
/** A day, with an English month name: "Dec 8, 2026". */
export const fmtDate = (t) => new Date(Number(t)).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
