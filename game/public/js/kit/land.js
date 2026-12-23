// A world made with the Sendy World Kit as a land of the Universe's engine (world.js setLand): /<name>world loads its
// document, makes its layout and edge, and installs it (install.js). Where a world comes from:
//   /sandboxworld     a guest's own draft, in this browser only (localStorage), always editable
//   /<slug>world      the server's (kitworlds.mjs): a published world, or your own private one; the showcases
//                     (/robinhoodworld, /arbitrumworld) ship with the game (public/meta/kit/*.json)
import { NET } from "../net.js";
import { kitSlugOf } from "../routes.js";
import { blankWorld, normalise } from "./format.js";
import { kitEdge, kitLayout } from "./layout.js";
import { dress } from "./dress.js";

export const SANDBOX = "sandbox";
const SANDBOX_KEY = "kit.sandbox";
const q = () => (NET.testnet ? "&net=testnet" : "");

/** The guest's own draft (this browser), or a new one. */
export function sandboxDoc() {
  try {
    const raw = localStorage.getItem(SANDBOX_KEY);
    if (raw) return normalise(JSON.parse(raw)).doc;
  } catch {}
  return { ...blankWorld("Sandbox"), slug: SANDBOX };
}
export function saveSandbox(doc) {
  try {
    localStorage.setItem(SANDBOX_KEY, JSON.stringify({ ...doc, slug: SANDBOX }));
    return true;
  } catch {
    return false;
  }
}

/** A world's document from the server: { doc, mine, status, owner, problems } (a showcase's file when the server can't say). */
export async function fetchWorld(slug) {
  const r = await fetch(`/api/rh/meta/kit?op=get&slug=${encodeURIComponent(slug)}${q()}`, { credentials: "same-origin" }).catch(() => null);
  if (r?.ok) {
    const j = await r.json().catch(() => null);
    if (j?.doc) return { ...j, doc: normalise(j.doc).doc };
  }
  if (r && r.status !== 404 && r.status < 500 && r.status !== 0) {
    const j = await r.json().catch(() => ({}));
    return { missing: true, why: j.error ?? "This world can't be visited." };
  }
  // (the server is away: a showcase still opens from its own file)
  const f = await fetch(`/meta/kit/${slug}.json`, { cache: "no-store" }).catch(() => null);
  if (f?.ok) return { doc: normalise(await f.json()).doc, mine: false, status: "published", showcase: true };
  return { missing: true, why: "There's no world at this address yet." };
}

/** What stands where a world can't be shown: one island, a sign saying why, a portal to the Worlds page. */
function missingDoc(slug, why) {
  return normalise({
    name: "No world here",
    islands: [{ id: "here", name: "Nowhere yet", x: 0, z: 0, r: 26, biome: "palace", plants: "some" }],
    spawn: { x: 0, z: 12, ry: 180 },
    objects: [
      { id: "why", kind: "kit", ref: "sign", x: 0, z: 2, label: "Nothing here (yet)", act: { type: "read", title: "Nothing here (yet)", text: `${why}\n\nWorlds made with the Sendy World Kit live at /<name>world. Find them, or make your own, on the Worlds page.` } },
      { id: "out", kind: "portal", ref: "ring", x: 0, z: -8, ry: 0, label: "Worlds", act: { type: "portal", to: "worlds" } },
    ],
    loop: { steps: [] },
  }).doc;
}

/** The land spec world.js mounts for /<name>world (main.js LAND_SPECS falls back to this for any kit word). */
export async function landSpec(word) {
  const slug = kitSlugOf(word);
  let got;
  if (slug === SANDBOX) got = { doc: sandboxDoc(), mine: true, status: "draft", sandbox: true };
  else got = await fetchWorld(slug);
  const doc = got.missing ? missingDoc(slug, got.why) : got.doc;
  if (!got.missing) window.SendyLoading?.rename?.(doc.name); // (the loading screen named it by its address till now)
  // a community world (kitcommunity.mjs): its builders are its role's editors, not one maker
  const builder = Boolean(got.mine || got.role?.editor);
  const edit = Boolean(builder && (history.state?.kitEdit || got.sandbox));
  const layout = kitLayout(doc);
  dress(layout, doc); // (before the minimap draws the islands, at mount)
  const spec = {
    id: `kit-${slug}`,
    name: doc.name,
    word,
    slug: got.missing ? null : slug,
    doc,
    mine: builder,
    community: got.community ?? null,
    role: got.role ?? null,
    sandbox: Boolean(got.sandbox),
    status: got.status ?? null,
    owner: got.owner ?? null,
    edit,
    mode: edit ? "edit" : "visit",
    layout,
    colliders() {},
    edge: kitEdge(layout),
    install: async (o) => (await import("./install.js")).install({ ...o, spec }),
  };
  return spec;
}
