// Sendy Universe's twins of the Playground's spots (tools/universe-twins.mjs → public/meta/universe-twins.json),
// fetched once a page: what the sky doc's launch pads are in this world (and the ones it has of its own).
let twinsP = null;
/** The twins file (null if it can't be read). */
export const loadTwins = () => (twinsP ??= fetch("/meta/universe-twins.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
/**
 * sky.json as `layout`'s world has it: in Sendy Universe (layout-spiral.js) its launch pads at their twins, and its own
 * (`launch`: one in every other district) with them, by the ids the server knows them by (game/meta/pads.mjs: u:<district>).
 */
export async function skyFor(layout, doc) {
  if (layout?.kind !== "spiral" || !doc?.pads?.list) return doc;
  const tw = await loadTwins();
  const own = Object.entries(tw?.launch ?? {}).map(([id, q]) => ({ id: `u:${id}`, name: q.name, region: q.region, p: q.p }));
  return { ...doc, pads: { ...doc.pads, list: [...doc.pads.list.map((q) => (tw?.pads?.[q.id] ? { ...q, p: tw.pads[q.id] } : q)), ...own] } };
}
