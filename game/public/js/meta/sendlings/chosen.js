// The Sendling you chose to play as (the launch pad's "Play as": sendlingSetActive, read back as sendlingActiveOf), as
// the one look every page draws you in (the owner, 2026-12-05: "user's chosen sendling be the sendling they are playing
// in in all worlds they enter on sendy.gg"):
//
//   const look = await chosenLook();   // { id, tint, eyeShape, eyeColour, worn, … } or null: a guest, or no Sendling
//   if (look) await dressAvatar(avatar, { sendling: look });   (sendlings/dress.js: its tint pack, eyes and every piece)
//
// In the app's own pages (the worlds, the lands, the places, the World Kit's worlds) index.js reads it from the chain and
// dresses you (players.setMine, or straight onto you in a world with no social layer); this hands its read back. A page
// of its own (golf, racing, the Kingdom Realm's hub and sea) asks the server, which reads the same chain for the
// signed-in Send ID (meta/sendlings.mjs lookOf: GET /api/rh/meta/sendlings `me.sendling`, the look other players see).
// The choice is on chain, so it holds across reloads, pages and devices; a guest has none (Sendy's own look).

const netQ = () => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "?net=testnet" : "";
  } catch {
    return "";
  }
};

let asked = null;
/** Your chosen Sendling's look, or null. `fresh`: ask again (after you chose another one on this page). */
export function chosenLook({ fresh = false } = {}) {
  const app = window.metaSendlings;
  if (app) return Promise.resolve(app.mine ?? app.refresh()).then((m) => m?.look ?? null).catch(() => null);
  if (fresh) asked = null;
  return (asked ??= fetch(`/api/rh/meta/sendlings${netQ()}`, { credentials: "same-origin", headers: { accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => j?.me?.sendling ?? null)
    .catch(() => null));
}
