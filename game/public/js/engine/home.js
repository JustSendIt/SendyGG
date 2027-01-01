// sendy.gg/ itself (the owner, 2026-12-08: "make the main sendy.gg the page that we had before with the login and
// sendmas designs and add in the launcher on that page not as a pop up, then take the user to the other world routes
// from the launcher after a user has signed in"). The sign-in before it is the title (engine/title.js, main.js); once in
// (a guest, a Send ID, a returning player) this is the page: the title's own night sky, Sendy, and at Christmas the 25
// Days of Sendmas card (engine/sendmas.js; in January the New Year Hunt's: engine/newyear.js), with the launch pad on the page beside them (meta/sendlings/launch.js with a
// host: no ✕, no world loading under it). Play and each world or sport on the pad go to that world's own address
// (/world, /citadel, /golf…); Menu → 🚀 Launch pad comes back here. A new Send ID's first-Sendling present plays first
// (meta/sendlings/arrive.js). Laid out to fit one screen, no scrolling (css/engine.css .home-screen): side by side on a
// wide screen, the Sendmas card a strip over the pad on a tablet or a phone, a short column beside it on a phone on its
// side; a long list scrolls inside its own panel of the pad.
import { h } from "../ui.js";
import { go } from "../nav.js";
import { NET } from "../net.js";
import { P } from "../state.js";
import { isGuest, signUp } from "./guest.js";
import { sendmas, sendmasOn } from "./sendmas.js";
import { newyear, newyearOn } from "./newyear.js";
import { shutLaunch } from "../meta/sendlings/launch.js";

/** Draws sendy.gg/ into `root`; returns its cleanup (main.js, routing elsewhere). */
export function mountHome(root, { fresh = false } = {}) {
  const stage = h("div.title-sendy.home-sendy", { "aria-hidden": "true" });
  const side = h("div.home-side", stage);
  const padHost = h("div.home-pad");
  const wrap = h("div.home-screen", h("div.title-sky", { "aria-hidden": "true" }, h("i.title-glow"), h("i.title-peak")), side, padHost);
  // the season's card, its sky and Sendy's hat: the 25 Days of Sendmas at Christmas, and the New Year Hunt in its place
  // from the second it ends until January does (holidays.js), on a page left open too. Its button goes in to hunt (a
  // guest makes a Send ID first: a present opens for one), and the New Year's other button to the fireworks (anyone)
  const season = { wrap, stage, onHunt: () => (isGuest() ? signUp() : go("world")), signUpFirst: () => isGuest(), onShow: () => go("world"), onOver: () => turnOfTheYear() };
  const seasonCard = () => (newyearOn() ? newyear(season) : sendmasOn() ? sendmas(season) : null);
  let xm = seasonCard(), hatOn = null;
  function turnOfTheYear() {
    if (!alive || !newyearOn()) return;
    const old = xm;
    old.dispose();
    xm = seasonCard();
    old.card.replaceWith(xm.card);
    hatOn?.();
  }
  side.append(
    xm
      ? xm.card
      : h(
          "div.home-name",
          h("img.title-logo", { src: "/img/logo-256.webp", alt: "", width: 84, height: 84 }),
          h("h1.title-name.display", "Sendy"),
          h("p.title-sub.display", "Universe"),
          h("p.title-tag", NET.visitor ? "A shared practice world: free play money, nothing here is real." : "A whole universe to play, free in your browser."),
        ),
  );
  root.append(wrap);

  let alive = true;
  let sendy3d = null;
  // Sendy in 3D where there's room for him, beside the pad (a smaller screen has the pad's own Sendling turning)
  const roomy = matchMedia("(min-width: 1280px) and (min-height: 701px)");
  const bringSendy = () => {
    if (!roomy.matches || !alive) return;
    roomy.removeEventListener("change", bringSendy);
    import("./sendy3d.js")
      .then(async (m) => {
        if (!alive || !m.sendy3dSupported?.()) return;
        const canvas = h("canvas.title-canvas", { width: 520, height: 520 });
        stage.append(canvas);
        sendy3d = m.createSendy3D(canvas, { background: null, quality: "high" });
        await sendy3d.ready;
        if (!alive) return void sendy3d.dispose();
        hatOn = () => xm?.hat(sendy3d, canvas);
        hatOn();
        const REACT = { cheer: "cheer", twirl: "spin", sendit: "boost", vee: "nod", wink: "nod", hug: "bounce", giggle: "bounce" };
        setTimeout(() => alive && sendy3d?.react(REACT[P.meta?.equipped?.emote] ?? "cheer"), 600);
      })
      .catch((e) => console.warn("3D Sendy unavailable", e));
  };
  roomy.addEventListener("change", bringSendy);
  bringSendy();
  const look = (e) => sendy3d?.lookAt((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  wrap.addEventListener("pointermove", look);

  // the present first for a new Send ID, then the launch pad, here on the page
  import("../meta/sendlings/arrive.js")
    .then((m) => alive && m.arrive({ fresh, host: padHost }))
    .catch((e) => console.warn("the launch pad could not open", e));

  return () => {
    alive = false;
    roomy.removeEventListener("change", bringSendy);
    shutLaunch(padHost);
    xm?.dispose();
    sendy3d?.dispose();
    wrap.remove();
  };
}
