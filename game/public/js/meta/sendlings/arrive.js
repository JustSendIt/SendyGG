// What a player sees on the way in. The launch pad lives at sendy.gg/ (engine/home.js; the owner, 2026-12-08: "add in the
// launcher on that page not as a pop up"): there, a new Send ID's first-Sendling present (present.js) plays first, then
// the launch pad (launch.js) sits on the page. On any other page nothing comes first any more but that present, right
// after a sign-up there. launchplan.js `arrival` decides; this only reads the chain.
import { RH, rhJoined } from "../../sendrh/rh.js";
import { isGuest } from "../../engine/guest.js";
import { arrival } from "./launchplan.js";

/**
 * Plays the present when `arrival` says so, then (at sendy.gg/) opens the launch pad in `host`; resolves once the
 * player is through them (the screen it showed: "present" | "launch" | null).
 * @param o.fresh  a sign-up just now (title.js enter(true))
 * @param o.host   sendy.gg/'s place for the pad (engine/home.js); without it, only the present
 */
export async function arrive({ fresh = false, host = null } = {}) {
  if (!host && !fresh) return null;
  const gate = Boolean(host); // (at sendy.gg/ every visit: a present left half opened is picked up there)
  let held = false;
  try {
    let want = arrival({ gate, fresh }); // (a guest, a world without Sendlings, a chain that didn't answer: no present)
    if (!isGuest() && rhJoined() && RH.account > 0) {
      try {
        const C = await import("./chain.js");
        if (C.hasSendlings()) {
          const a = await C.accountOf();
          const active = BigInt(a.active ?? 0);
          let boxes = null;
          if (!active) {
            const ids = await C.idsOf();
            const st = (await Promise.all(ids.slice(0, 12).map((id) => C.infoOf(id)))).map((v) => Number(v.status));
            boxes = { sealed: st.filter((s) => s === 1).length, opening: st.filter((s) => s === 2).length, opened: st.filter((s) => s === 3).length };
          }
          want = arrival({ gate, fresh, joined: true, sendlings: true, starterClaimed: Boolean(a.starterClaimed), active, boxes });
        }
      } catch (e) {
        console.warn("arrive: couldn't read your Sendlings", e?.message ?? e);
      }
    }
    if (want === "present") {
      // (a page with a world loading behind: its loading screen waits out of sight under the present)
      if (!host) {
        await import("../loading.js").catch(() => {});
        window.SendyLoading?.hold?.(true);
        held = true;
      }
      window.metaSendlings?.hush?.(); // (no "Psst: a free Toy Box!" over the present)
      const { playPresent } = await import("./present.js");
      await playPresent();
    }
    if (!host) return want === "present" ? want : null;
    const { openLaunch } = await import("./launch.js");
    await openLaunch({ host });
    return want;
  } catch (e) {
    console.warn("arrive: no present or launch pad", e?.message ?? e);
    return null;
  } finally {
    if (held) window.SendyLoading?.hold?.(false);
  }
}
