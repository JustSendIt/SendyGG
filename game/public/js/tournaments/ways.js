// How a game can be played in a tournament (owner, 2026-12-31: "pick from any mode of any game"): what its own server
// lists (meta/cupgame.mjs `ways`), which the picker takes their pick of. The server decides by this, the page shows by
// it. Pure.
//
//   group    { id, name, options, std?, amount?, tabs?, when? }: one of its options is taken. Without a `std` nobody's
//            word is a surprise; with one it's that: an option's id, or true for the first that fits.
//            amount: how much of it, not what of it (laps, holes, minutes): it makes no way of its own.
//            tabs: its options in sets, [{ name, icon?, of: [ids] }]. any: what a surprise is called ("any track").
//            when: { group, of: [ids] }: this group is nothing to the others of that group (listed before it): a map to a
//            battle royale.
//   option   { id, name, say?, icon?, about?, most?, least?, long? }: say is what it's called beside the game's name,
//            when that's more than its name ("2 laps"); most and least are how many players it takes; a surprise never
//            draws a long one.
//   a way    { group: option }, e.g. { course: "alpine", laps: "2" }
//
// A tournament plays a game once in the same way, so it can be picked again in another: `played` is what's gone, each
// by its `keyOf` (the track, never mind the laps).

/** Why `n` players can't play option `o`, or "". */
export const whyNot = (o, n) => (n > (o.most ?? Infinity) ? `${o.most} at most` : n < (o.least ?? 0) ? `${o.least} or more` : "");
const counts = (g, way) => !g.when || way?.[g.when.group] === undefined || g.when.of.includes(way[g.when.group]);
/** The groups that count, given what's taken. */
export const groupsOf = (groups, way = {}) => (groups ?? []).filter((g) => counts(g, way));
export const optionOf = (g, id) => g?.options.find((o) => o.id === id) ?? null;
/** What tells a way from the game's others ("" for a game with one way). */
export const keyOf = (groups, way) => groupsOf(groups, way).filter((g) => !g.amount).map((g) => `/${way?.[g.id] ?? ""}`).join("");

/** May `way`, as far as it goes, still become one for `n` players that hasn't been played? */
export function canBe(groups, way, n, played = [], at = 0, key = "") {
  const g = groups?.[at];
  if (!g) return !played.includes(key);
  if (!counts(g, way)) return canBe(groups, way, n, played, at + 1, key);
  const of = way?.[g.id] === undefined ? g.options : [optionOf(g, way[g.id])];
  return of.some((o) => o && !whyNot(o, n) && canBe(groups, { ...way, [g.id]: o.id }, n, played, at + 1, g.amount ? key : `${key}/${o.id}`));
}
/** What's taken in the groups before `g`: nothing after it has a say in what it can be. */
const before = (groups, g, way) => Object.fromEntries(groups.slice(0, groups.indexOf(g)).filter((b) => way?.[b.id] !== undefined).map((b) => [b.id, way[b.id]]));
/** The options of group `g` still open to `n` players, with what's taken before it. */
export function openIn(groups, g, n, played = [], way = {}) {
  const so = before(groups, g, way);
  return g.options.filter((o) => canBe(groups, { ...so, [g.id]: o.id }, n, played));
}
/** What group `g` is when nobody says: an option's id, or null for a surprise. */
export function standard(groups, g, n, played = [], way = {}) {
  if (!g.std) return null;
  const open = openIn(groups, g, n, played, way);
  return (open.find((o) => o.id === g.std) ?? open[0])?.id ?? null;
}

/** What of `asked` is a game's own: its groups, with options of theirs (a page can say anything). */
export const known = (groups, asked) => Object.fromEntries((groups ?? []).filter((g) => asked && typeof asked === "object" && Object.hasOwn(asked, g.id) && optionOf(g, asked[g.id])).map((g) => [g.id, asked[g.id]]));
/** Why what was asked for can't be ("Duel: 2 at most"), or "". (What it doesn't know it leaves be.) */
export function refusal(groups, asked, n, played = []) {
  const way = {}, want = known(groups, asked);
  for (const g of groups ?? []) {
    const o = counts(g, way) ? optionOf(g, want[g.id]) : null;
    if (!o) continue;
    way[g.id] = o.id;
    const why = whyNot(o, n) || (canBe(groups, way, n, played) ? "" : "played already");
    if (why) return `${o.name}: ${why}`;
  }
  return "";
}
/** `asked` made whole: a part nobody named is the group's standard, or drawn. → a way, or null when none is left. */
export function settle(groups, asked, n, { random = Math.random, played = [] } = {}) {
  const way = {}, want = known(groups, asked);
  for (const g of groups ?? []) {
    if (!counts(g, way)) continue;
    const open = openIn(groups, g, n, played, way), own = open.find((o) => o.id === want[g.id]);
    // (a draw leaves what was named further on its place: "this map, in any mode" is a mode that map's still free in)
    const quick = open.filter((o) => !o.long), fits = quick.filter((o) => canBe(groups, { ...want, ...way, [g.id]: o.id }, n, played)), from = fits.length ? fits : quick.length ? quick : open;
    const id = own?.id ?? standard(groups, g, n, played, way) ?? from[Math.floor(random() * from.length)]?.id;
    if (!id) return null;
    way[g.id] = id;
  }
  return played.includes(keyOf(groups, way)) ? null : way;
}
/** What of `way` can still be, each part with what's taken before it; the rest is let go. */
export function kept(groups, way, n, played = []) {
  const out = {};
  for (const g of groups ?? []) if (way?.[g.id] !== undefined && counts(g, out) && openIn(groups, g, n, played, out).some((o) => o.id === way[g.id])) out[g.id] = way[g.id];
  return out;
}
/** What a surprise in group `g` is called. */
export const anyOf = (g) => g.any ?? `any ${g.name.toLowerCase()}`;
/** "Alpine Pass · 2 laps": a way in words ("" for a game with one way). */
export const sayWay = (groups, way) => groupsOf(groups, way).map((g) => optionOf(g, way?.[g.id])).filter(Boolean).map((o) => o.say ?? o.name).join(" · ");

/** A game's list, checked (the tests call it on every game's): what's wrong with it, [] when nothing is. */
export function wrongWith(groups) {
  const bad = [], seen = new Map();
  for (const g of groups ?? []) {
    const ids = g.options.map((o) => o.id);
    if (!g.id || !g.name || seen.has(g.id)) bad.push(`group ${g.id}: an id of its own and a name`);
    if (!ids.length || new Set(ids).size !== ids.length || ids.some((i) => typeof i !== "string" || !i)) bad.push(`group ${g.id}: options by words of their own`);
    if (g.options.some((o) => !o.name)) bad.push(`group ${g.id}: an option without a name`);
    if (typeof g.std === "string" && !ids.includes(g.std)) bad.push(`group ${g.id}: no standard ${g.std}`);
    if (g.tabs && g.tabs.flatMap((t) => t.of).sort().join() !== [...ids].sort().join()) bad.push(`group ${g.id}: every option under one tab`);
    if (g.when && !(seen.get(g.when.group) && g.when.of.every((i) => seen.get(g.when.group).includes(i)))) bad.push(`group ${g.id}: its "when" names options listed before it`);
    seen.set(g.id, ids);
  }
  if (groups?.[0]?.when) bad.push("the first group always counts");
  return bad;
}
