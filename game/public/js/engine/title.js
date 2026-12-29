// The title screen: Sendy in 3D (the 2D sheet where WebGL2 isn't available),
// the logo, the chain to play on (Robinhood Chain Testnet with your own wallet,
// or the practice chain), and Continue / New game. It is also the first press
// of the session, which is what lets the browser start the music.
import { C, api, getAddress, short } from "../chain.js";
import { NET, Wallet, isRejection, switchNet } from "../net.js";
import { SFX } from "../sfx.js";
import { audioButton } from "./audiobtn.js";
import { P, levelOf, saveNow } from "../state.js";
import { clear, h } from "../ui.js";
import { sendy2d } from "./sendy2d.js";
import { rhJoined, rhSignedIn } from "../sendrh/rh.js";
import { emailOnly, emailPanel, joinPanel, mySendIdWords, rhName, rhReady, signIn, signInButton } from "../sendrh/shell.js";
import { homeHash } from "../meta/door.js";
import { carryNote, isGuest, loadSendrhMe, signInSendrh, usedSendrh } from "./guest.js";
import { forgetOutcome, moveOffer, outcomeText, takeOutcome } from "../sendrh/connect.js";
import { walletButton } from "../sendrh/wallet.js";
import { refreshNotice } from "./refresh.js";
import { go as goRoute } from "../nav.js";
import { offer } from "../vr/boot.js";

/**
 * Shows the title; resolves when the player is in ({ fresh: true } for a new player).
 * @param o.onConnect  reloads progress and the world once a wallet connects (testnet)
 */
export async function showTitle(o = {}) {
  const stageEl = h("div.title-sendy", { "aria-hidden": "true" });
  const menu = h("div.title-menu");
  const wrap = h(
    "div.title-screen",
    { role: "dialog", "aria-label": "Sendy Universe" },
    h("div.title-sky", { "aria-hidden": "true" }, h("i.title-glow"), h("i.title-peak")),
    stageEl,
    h(
      "div.title-copy",
      h("img.title-logo", { src: "img/logo-256.webp", alt: "", width: 96, height: 96 }),
      h("h1.title-name.display", "Sendy"),
      h("p.title-sub.display", "Universe"),
      h("p.title-tag", "A whole universe to play, free in your browser."),
      h("p.title-what", "A free 3D world to explore and play in."), // (a phone's one line about the game: engine.css)
      menu,
      h(
        "p.title-foot",
        NET.public && NET.testnet
          ? "Robinhood Chain Testnet: test tokens only, nothing here is real money. You sign every move in your own wallet."
          : NET.visitor
            ? "A shared practice world with free play money, nothing here is real; anyone can see your moves."
            : NET.testnet
              ? `Robinhood Chain Testnet: ${NET.ready ? "the real deployed contracts, " : ""}test ETH from the faucet, no real money. You sign every move in your own wallet.`
              : "The practice chain, running on this Mac: the same contracts with a time machine. Nothing here touches a real network or real money.",
      ),
    ),
  );
  // (no 25 Days of Sendmas here: the owner, 2026-12-15, "remove the 25 days of Sendmas from the sign-in page also so
  // it's just login or signup info on that page", so the way in sits at the top. sendy.gg/ keeps the card: engine/home.js)
  let huntGo = null;
  const xm = null;
  wrap.append(audioButton({ className: "ab-corner" })); // 🎵 music, 🔊 game sounds, 🔇 mute all (the HUD's 🔊 is hidden under the title)
  document.body.append(wrap);
  offer(); // (a headset here: Enter VR from the very first screen)
  document.documentElement.classList.add("on-title");
  import("./music.js").then((m) => m.Music.play("title")).catch(() => {}); // starts on the first press

  // Sendy: a live 3D model when the browser can, else the 2D sheet
  let sendy3d = null;
  let sendy = null;
  try {
    const m = await import("./sendy3d.js");
    if (m.sendy3dSupported?.()) {
      const canvas = h("canvas.title-canvas", { width: 520, height: 520 });
      stageEl.append(canvas);
      sendy3d = m.createSendy3D(canvas, { background: null, quality: "high" });
      await sendy3d.ready;
      xm?.hat(sendy3d, canvas);
    }
  } catch (e) {
    console.warn("3D Sendy unavailable", e);
  }
  if (!sendy3d) {
    stageEl.replaceChildren();
    sendy = sendy2d(260);
    stageEl.append(sendy.el);
    setTimeout(() => sendy.play("wave"), 500);
  } else {
    // he greets you with the emote you picked in the Starter Pass
    const REACT = { cheer: "cheer", twirl: "spin", sendit: "boost", vee: "nod", wink: "nod", hug: "bounce", giggle: "bounce" };
    setTimeout(() => sendy3d.react(REACT[P.meta?.equipped?.emote] ?? "cheer"), 600);
    // Sendy watches the pointer
    const look = (e) => sendy3d.lookAt((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    wrap.addEventListener("pointermove", look);
  }

  return new Promise((resolve) => {
    const enter = (fresh) => {
      SFX.play("launch");
      sendy3d?.react("boost");
      wrap.classList.add("leaving");
      xm?.dispose();
      document.documentElement.classList.remove("on-title");
      setTimeout(() => {
        sendy3d?.dispose();
        wrap.remove();
      }, 650);
      resolve({ fresh });
    };
    const nameInput = h("input.title-input", { placeholder: "Sender", maxlength: 24, "aria-label": "Your name", value: "" });
    const start = h("button.btn.btn-primary.verb-big", { type: "button", "data-tip": "Save your name and start" }, "Let's send it 🚀");
    const askName = () => {
      clear(menu, nets(), h("label.field.title-field", "What should Sendy call you?", nameInput), start);
      nameInput.focus();
      sendy?.play("point");
      sendy3d?.react("nod");
    };
    start.onclick = async () => {
      P.name = nameInput.value.trim() || "Sender";
      await saveNow().catch(() => {});
      enter(true);
    };
    nameInput.addEventListener("keydown", (e) => e.key === "Enter" && start.click());
    // @send is the owner's own name (the contracts keep it, in any disguise, for the diamond's owner): typed
    // as the handle, the sign-up button gives way to the one-time code from the game's computer (gate/owner.mjs)
    const ownerClaim = (panel) => {
      const fold = (v) => v.toLowerCase().replace(/[_.-]/g, "").replace(/0/g, "o").replace(/[1l]/g, "i").replace(/5/g, "s").replace(/3/g, "e").replace(/7/g, "t").replace(/4/g, "a");
      const handle = panel.querySelector("input");
      const join = panel.querySelector(".rh-join-go");
      const code = h("input", { maxlength: 40, autocomplete: "off", spellcheck: "false", placeholder: "XXXXX-XXXXX-XXXXX-XXXXX", "aria-label": "Owner code" });
      const err = h("p.rh-err", { role: "alert" });
      const go = h("button.btn.btn-primary.verb-big.title-owner-go", { type: "button", "data-tip": "Make this practice account @send, the world's owner, with the one-time code from the game's computer" }, "🔑 Claim @send");
      const box = h("div.title-owner", { hidden: true }, say("@send is the owner's name. If that's you, enter the one-time code from the game's computer."), h("label.field", "Owner code", code), go, err);
      handle?.addEventListener("input", () => {
        const owners = fold(handle.value.trim()) === "send";
        box.hidden = !owners;
        if (join) join.hidden = owners;
      });
      code.addEventListener("keydown", (e) => e.key === "Enter" && go.click());
      go.onclick = async () => {
        go.disabled = true;
        clear(err);
        try {
          await api("/api/owner/claim", { code: code.value });
          await signIn().catch(() => {}); // the account is @send either way; signing in spares later pop-ups
          P.name = "send";
          await saveNow().catch(() => {});
          SFX.play("success");
          enter(true);
        } catch (e) {
          clear(err, String(e?.message ?? e));
          go.disabled = false;
        }
      };
      return box;
    };
    // a new world's owner where SendRH.com is the way in (there's no sign-up screen to type "send" into): the one-time
    // code from the game's computer, on a practice account the claim makes (POST /api/visitor waits for this world's owner)
    const ownerTile = () => (NET.ownerOpen ? h("button.btn.btn-ghost", { type: "button", "data-tip": "This world's owner: claim @send with the one-time code from the game's computer", onclick: () => ownerPanel() }, ...tile("🔑", "Owner code")) : null);
    const ownerPanel = () => {
      const code = h("input", { maxlength: 40, autocomplete: "off", spellcheck: "false", placeholder: "XXXXX-XXXXX-XXXXX-XXXXX", "aria-label": "Owner code" });
      const err = h("p.rh-err", { role: "alert" });
      const go = h("button.btn.btn-primary.verb-big.title-owner-go", { type: "button", "data-tip": "Make a practice account @send, the world's owner, with the one-time code from the game's computer" }, "🔑 Claim @send");
      code.addEventListener("keydown", (e) => e.key === "Enter" && go.click());
      go.onclick = async () => {
        go.disabled = true;
        clear(err);
        try {
          if (noAccount()) {
            const { visitor } = await api("/api/visitor", {});
            C.accounts[0] = getAddress(visitor.address);
            await o.onConnect?.();
          }
          await api("/api/owner/claim", { code: code.value });
          await signIn().catch(() => {}); // the account is @send either way; signing in spares later pop-ups
          P.name = "send";
          await saveNow().catch(() => {});
          SFX.play("success");
          enter(true);
        } catch (e) {
          clear(err, String(e?.message ?? e));
          go.disabled = false;
        }
      };
      clear(menu, say("@send is the owner's name. Enter the one-time code from the game's computer."), h("label.field", "Owner code", code), go, err, back());
      code.focus();
    };
    // a new visitor of the shared practice world: the name and the Send ID on one screen, so they arrive
    // in the world as themselves (seen, able to chat) instead of as a guest sent to the ID Office later
    const askNameAndId = () => {
      if (!rhReady() || rhJoined()) return askName();
      const panel = joinPanel({
        compact: true,
        cta: "🚀 Create my Send ID and play",
        onDone: async () => {
          P.name = rhName().replace(/^@/, "") || "Sender";
          await saveNow().catch(() => {});
          enter(true);
        },
      });
      clear(
        menu,
        say("Make your player: your @handle is your name in the world. Free, and no wallet needed."),
        carryNote(), // what this browser found as a guest: the new Send ID is offered it (meta/fun/progress.js)
        panel,
        ownerClaim(panel),
        h("button.btn.btn-ghost", { type: "button", "data-tip": "Skip the Send ID for now: play with this practice account as a guest in the world (nobody sees you, no chat). The ID Office makes the Send ID any time.", onclick: askName }, "👀 Skip the Send ID for now"),
      );
      const handle = panel.querySelector("input");
      handle?.focus();
      handle?.select();
      sendy?.play("point");
      sendy3d?.react("nod");
    };

    // which chain: the testnet with your own wallet, or the practice chain; on the public game only what it offers, practice first
    const nets = () =>
      NET.public
        ? NET.nets.length > 1
          ? h(
              "div.title-nets",
              { role: "group", "aria-label": "Which world to play" },
              h(`button.chip.btnlike${NET.testnet ? "" : ".on"}`, { type: "button", "aria-pressed": String(!NET.testnet), "data-tip": "The shared practice world: no wallet needed, free play money, real time. Anyone can see your moves.", onclick: () => NET.testnet && switchNet("local") }, "🧪 Practice (no wallet needed)"),
              h(`button.chip.btnlike${NET.testnet ? ".on" : ""}`, { type: "button", "aria-pressed": String(NET.testnet), "data-tip": "Robinhood Chain Testnet: sign every move in your own wallet, with test ETH from the faucet", onclick: () => !NET.testnet && switchNet("testnet") }, "🌐 Robinhood testnet"),
            )
          : null
        : h(
        "div.title-nets",
        { role: "group", "aria-label": "Which chain to play on" },
        h(
          `button.chip.btnlike${NET.testnet ? ".on" : ""}`,
          { type: "button", "aria-pressed": String(NET.testnet), "data-tip": "Play the Send world deployed on Robinhood Chain Testnet: sign every move in your own wallet, with test ETH from the faucet, at real time", onclick: () => !NET.testnet && switchNet("testnet") },
          "🌐 Robinhood testnet",
        ),
        h(
          `button.chip.btnlike${NET.testnet ? "" : ".on"}`,
          { type: "button", "aria-pressed": String(!NET.testnet), "data-tip": "Play the same world on a private practice chain on this Mac: every account unlocked, and a time machine for the waits", onclick: () => NET.testnet && switchNet("local") },
          "🧪 Practice",
        ),
      );
    const howItWorks = (small = false) => h("button.btn.btn-ghost", { type: "button", "data-tip": "The guide, the white paper and Sendy's tour of how it all works", onclick: () => ((goRoute("about")), enter(false)) }, ...(small ? tile("📖", "How it works") : ["📖 How it works"]));
    const say = (text) => h("p.title-note", text);

    // the shared practice world (public game): an account of this browser's own, made on the first press
    const noAccount = isGuest;
    const keepNote = () => say(`Your practice account lives in this browser: clearing its site data starts a new one${NET.email ? " (sign up with email to keep it)" : ""}.`);
    const SIGN_UP = "Sign up free"; // (its tip says no wallet)
    // the small ways in, three the same size: an icon and a word or two (a narrow screen: the icon over the words)
    const tile = (icon, words) => [h("i.tm-ico", { "aria-hidden": "true" }, icon), h("span.tm-lbl", words)];
    const signUpNow = async (b) => {
      if (b) {
        b.disabled = true;
        b.lastChild.textContent = "Making your practice account…";
      }
      try {
        const { visitor } = await api("/api/visitor", {});
        C.accounts[0] = getAddress(visitor.address);
        await o.onConnect?.();
        askNameAndId();
      } catch (err) {
        if (b) {
          b.disabled = false;
          b.lastChild.textContent = SIGN_UP;
        }
        menu.querySelector(".title-note.bad")?.remove();
        menu.append(h("p.title-note.bad", String(err?.message ?? err)));
      }
    };
    const playPractice = () =>
      h(
        "button.btn.btn-ghost.title-signup",
        { type: "button", "data-tip": "Start on the shared practice world: the game makes you an account with free play money (no wallet, nothing real), then your Send ID", onclick: (e) => signUpNow(e.currentTarget) },
        ...tile("🆔", SIGN_UP),
      );
    // no account at all: walk the world and see everyone; nothing is saved or counted until they sign up
    const playGuest = () =>
      h(
        `button.btn.${rhFirst() ? "btn-ghost" : "btn-primary"}.verb-big.title-guest`,
        {
          type: "button",
          "data-tip": "Look around with no account: walk the world, see every place and everyone in it. Nobody sees you, and you can't chat or play until you sign up (free, any time)",
          onclick: () => {
            // (at sendy.gg/ the launch pad comes next, on the page: engine/home.js; a shared link, sendy.gg/forge, opens where it points)
            try {
              sessionStorage.setItem("title.guest", "1"); // (the rest of this visit's pages don't ask again: main.js)
            } catch {}
            enter(false);
          },
        },
        "👀 Play as a guest",
        h("small.verb-sub", "No account needed"),
      );
    // the other big way in: your SendRH.com account (gate/sendrh-connect.mjs; its consent is on sendrh.com)
    // one lime way in (the other white, as big): SendRH for a browser that has used it here before, else the guest's
    // (one Send ID, SendRH.com's, the owner, 2026-12-15: where it's set up it is THE way in, so it always leads)
    const rhFirst = () => Boolean(NET.sendrh);
    const sendrhBig = () => (NET.sendrh ? h(`button.btn.${rhFirst() ? "btn-primary" : "btn-ghost"}.verb-big.title-sendrh`, { type: "button", "data-tip": "Your Send ID is your SendRH.com account: sign in there, or make one free, and you come straight back here", onclick: () => signInSendrh("") }, "🔗 Sign in with SendRH.com", h("small.verb-sub", usedSendrh() ? "Your @handle and Send ID" : "New? Make your account there, free")) : null);

    // "Sign in with SendRH.com" (gate/sendrh-connect.mjs) and, next to it, "Connect wallet (SendRH account)" (sendrh/wallet.js:
    // the wallet the account was made with signs here, no trip there): offered while this browser's account isn't linked yet
    const withSendrh = (linked = false) =>
      NET.sendrh && !linked
        ? [
            h("button.btn.btn-ghost.title-sendrh", { type: "button", "data-tip": "Your Send ID is your SendRH.com account: connect it, and everything you have here stays yours", onclick: () => signInSendrh("") }, "🔗 Connect SendRH.com"),
            walletButton({ tell: (note) => tell(note) }),
          ]
        : null;
    // back from sendrh.com: ok | cancelled | error | ..., read once (sendrh/connect.js takeOutcome), said here only
    const cameBack = (() => {
      const said = takeOutcome();
      forgetOutcome();
      return said ? { s: said.s } : null;
    })();
    // what the trip came to goes at the top of the menu, in view: on a phone the foot is off the screen, and the
    // button that was pressed would seem to have done nothing
    const tell = (note) => {
      menu.prepend(note);
      note.scrollIntoView?.({ block: "nearest" });
    };
    const draw = async () => {
      const lv = levelOf(P.xp ?? 0);
      const returning = Boolean(P.name);
      wrap.classList.toggle("signin", noAccount() || !returning); // (the first step, a sign-up left half done too: laid out to fit one screen, Sendmas and all: engine.css)
      if (noAccount()) {
        // first the two ways in (the owner, 2026-12-08: "first have a user sign in as a guest or sign in with their SendRH
        // account, then take the user to the launch pad"), the rest small under them; the launch pad comes next
        // (where SendRH.com is set up it is the one way to an account: no sign-up of the game's own, the owner, 2026-12-15)
        clear(menu, nets(), refreshNotice(".title-note"), h("div.title-two", ...(rhFirst() ? [sendrhBig(), playGuest()] : [playGuest(), sendrhBig()])), h("div.title-more", NET.sendrh ? null : playPractice(), NET.sendrh ? walletButton({ tell: (note) => tell(note), label: tile("🦊", "Connect wallet") }) : null, ownerTile(), howItWorks(true))); // the foot says what this world is (no keep-note: no account yet to keep)
        // a guest pressed "Sign up" in the world (an old page, or the Kingdom Realm's chip): straight into it
        let signup = false;
        try {
          signup = sessionStorage.getItem("title.signup") === "1";
          sessionStorage.removeItem("title.signup");
        } catch {}
        if (signup) NET.sendrh ? signInSendrh("") : signUpNow(menu.querySelector(".title-signup"));
      } else if (NET.testnet && !NET.ready) {
        clear(menu, nets(), ...(NET.public && !NET.nets.includes("local") ? [say("The Send world isn't on Robinhood Chain Testnet yet. Come back soon.")] : [say("The Send world isn't on the testnet yet. Its deploy script (npm run deploy:game-testnet) puts it there; until then, play it on the practice chain."), h("button.btn.btn-primary.verb-big", { type: "button", "data-tip": "Play the same world on the practice chain", onclick: () => switchNet("local") }, "🧪 Practice instead")]));
      } else if (NET.testnet && !Wallet.account && !emailOnly()) {
        const wallets = await Wallet.list();
        if (!wallets.length) {
          clear(menu, 
            nets(),
            say("No wallet found in this browser. Brave has one built in: open it from the wallet icon in the toolbar, make an account, then come back. MetaMask works too."),
            h("button.btn.btn-ghost", { type: "button", "data-tip": "Look for a wallet again", onclick: () => draw() }, "↻ Look again"),
            withEmail(),
            howItWorks(),
          );
        } else {
          clear(menu, 
            nets(),
            ...wallets.map((w) =>
              h(
                "button.btn.btn-primary.verb-big",
                {
                  type: "button",
                  "data-tip": `Connect ${w.info.name}. It asks you to share one account, then to switch to ${NET.name} (it adds the network if it doesn't know it yet)`,
                  onclick: async (e) => {
                    const b = e.currentTarget;
                    b.disabled = true;
                    b.lastChild.textContent = "Check your wallet…";
                    try {
                      await Wallet.connect(w);
                      await o.onConnect?.();
                      SFX.play("success");
                      await draw();
                    } catch (err) {
                      b.disabled = false;
                      b.lastChild.textContent = `Connect ${w.info.name}`;
                      menu.querySelector(".title-note.bad")?.remove();
                      menu.append(h("p.title-note.bad", isRejection(err) ? "You said no in the wallet. Press Connect to try again." : String(err?.message ?? err)));
                    }
                  },
                },
                w.info.icon ? h("img.title-wallet-icon", { src: w.info.icon, alt: "", width: 22, height: 22 }) : "🔗 ",
                h("span", `Connect ${w.info.name}`),
              ),
            ),
            withEmail(),
            howItWorks(),
          );
        }
      } else if (returning) {
        const rhMe = NET.sendrh ? await loadSendrhMe() : null;
        clear(menu, 
          nets(),
          refreshNotice(".title-note"), // a planned world refresh (engine/refresh.js): the date, from a week ahead
          h("button.btn.btn-primary.verb-big", { type: "button", "data-tip": `Carry on as ${P.name}`, onclick: () => enter(false) }, "▶ Continue", h("small.verb-sub.title-addr", `${P.name} · level ${lv.level}${who()}${rhMe?.linked && mySendIdWords() ? ` · ✓ ${mySendIdWords()}` : ""}`)),
          sendId(),
          withSendrh(rhMe?.linked),
          howItWorks(),
          NET.testnet ? switchWallet() : NET.visitor ? keepNote() : newGame(),
        );
      } else {
        clear(menu, nets(), h("button.btn.btn-primary.verb-big", { type: "button", "data-tip": "Begin the story", onclick: askName }, "▶ New game", NET.testnet ? h("small.verb-sub.title-addr", who().replace(/^ · /, "")) : null), sendId(), howItWorks(), NET.testnet ? switchWallet() : null);
      }
      menu.querySelector(".verb-big, button")?.focus({ preventScroll: Boolean(xm) }); // (at Christmas the banner above stays in view)
      if (cameBack && !cameBack.done) {
        cameBack.done = true;
        if (cameBack.s === "ok") {
          const me = await loadSendrhMe();
          if (me?.linked && !noAccount()) {
            if (!P.name) P.name = me.username;
            await saveNow().catch(() => {});
            if (rhReady() && rhJoined() && !rhSignedIn()) await signIn().catch(() => {}); // the practice chain signs: no pop-up
            SFX.play("success");
            return enter(!returning); // (at sendy.gg/, on to the launch pad on the page: engine/home.js)
          }
          tell(h("p.title-note.bad", "Signed in with SendRH.com, but this page didn't pick it up: reload."));
        } else if (cameBack.s === "cancelled") tell(say("Sign-in with SendRH.com was canceled: nothing was shared."));
        else {
          // "taken": the member's SendRH.com account plays on another account here; they may move it to this one (it keeps its progress)
          if (cameBack.s === "taken") tell(moveOffer({ onDone: () => location.reload() }));
          tell(h("p.title-note.bad", outcomeText(cameBack.s))); // the page's own words for the code, never the address's
        }
      }
    };
    const switchWallet = () =>
      emailOnly()
        ? h("button.btn.btn-ghost", { type: "button", "data-tip": "Sign out of your email account, or connect a wallet instead", onclick: () => showAccount() }, "Switch account")
        : h("button.btn.btn-ghost", { type: "button", "data-tip": "Disconnect this wallet and choose another account (each account is its own player)", onclick: () => (Wallet.forget(), location.reload()) }, "Switch wallet");
    // who is playing: the wallet, or (Send Town) the email account with no wallet
    const who = () => (!NET.testnet ? (rhSignedIn() ? ` · ${rhName()}` : "") : emailOnly() ? ` · ✉️ ${rhName()}` : ` · ${short(Wallet.account)}`);
    const back = () => h("button.btn.btn-ghost", { type: "button", "data-tip": "Back to the menu", onclick: () => draw() }, "← Back");
    // Send Town: create your Send ID (one step) or sign in, right here; optional, Continue and New game never wait on it
    const sendId = () => {
      if (!rhReady() || (rhJoined() && rhSignedIn())) return null;
      if (NET.sendrh && !rhJoined()) return null; // (Connect SendRH.com, beside it, makes the Send ID: withSendrh)
      return rhJoined()
        ? h("button.btn.btn-ghost", { type: "button", "data-step": "rh-signin", "data-tip": "Sign in to Send Town (SendRH, on-chain): one signature, no gas, so your taps there need no pop-ups", onclick: () => clear(menu, say(`You're Send ID ${rhName()}. Sign in once and your Send Town taps are relayed: no pop-ups.`), signInButton({ onDone: () => draw() }), back()) }, "🔑 Sign in to Send Town")
        : h("button.btn.btn-ghost", { type: "button", "data-step": "rh-join", "data-tip": "Join Send Town (SendRH.com, on-chain): a Send ID numbered in joining order, one level from all the XP you earn, the Wall, calls and 100 ghosts", onclick: () => clear(menu, say("Your Send ID: one step, and it's yours on-chain."), joinPanel({ onDone: () => setTimeout(draw, 400), compact: true }), back()) }, "🆔 Sign up free");
    };
    // no wallet? Send Town takes an email account (the game server vouches for it on-chain)
    const withEmail = () =>
      !NET.email
        ? null
        : h("button.btn.btn-ghost", { type: "button", "data-tip": "No wallet? Play Send Town with an email account: sign up or log in. Places that move money ask for a wallet later.", onclick: () => showEmail() }, "✉️ Continue with email");
    const showEmail = () =>
      clear(menu, 
        say("Send Town with email: your Send ID is vouched on-chain by the game server. Places that move money ask for a wallet later."),
        emailPanel({ onDone: async () => (await o.onConnect?.(), SFX.play("success"), draw()) }),
        back(),
      );
    const showAccount = () =>
      clear(menu, 
        say(`Signed in with email as ${rhName()}.`),
        h("button.btn.btn-ghost", { type: "button", "data-tip": "Sign out of this email account", onclick: async () => { const { rhSignOut } = await import("../sendrh/rh.js"); await rhSignOut().catch(() => {}); location.reload(); } }, "🚪 Sign out"),
        back(),
      );
    const newGame = () =>
      h(
        "button.btn.btn-ghost",
        {
          type: "button",
          "data-tip": "Start over with a brand-new practice chain and save (the old ones are kept as a backup folder on the server)",
          onclick: async (e) => {
            const b = e.currentTarget;
            if (b.dataset.armed !== "1") {
              b.dataset.armed = "1";
              b.textContent = "Tap again to start over";
              setTimeout(() => {
                b.dataset.armed = "";
                b.textContent = "New game";
              }, 3500);
              return;
            }
            b.disabled = true;
            b.textContent = "Building a new world…";
            await api("/api/reset", { confirm: "RESET" });
            sessionStorage.removeItem("title.seen");
            goRoute(homeHash());
            location.reload();
          },
        },
        "New game",
      );
    // the Sendmas banner's button: into the world to hunt (xmas.js opens the hunt there); a new visitor signs up first
    // (a present opens for a Send ID), anyone else takes the menu's next step
    huntGo = () => {
      const ready = Boolean(P.name) && !noAccount() && !(NET.testnet && (!NET.ready || (!Wallet.account && !emailOnly())));
      if (ready) {
        if (location.pathname === "/") goRoute("world");
        return enter(false);
      }
      (menu.querySelector(".title-signup") ?? menu.querySelector(".verb-big") ?? menu.querySelector("button"))?.click(); // (a present opens for a Send ID: not the guest's way in)
      menu.scrollIntoView({ block: "start", behavior: "smooth" });
    };
    // (no page-wide Enter key: the lime way in takes keyboard focus, so Enter presses what the player can see focused)
    draw().then(() => (document.activeElement === document.body || !document.activeElement) && menu.querySelector(".btn-primary")?.focus({ preventScroll: true }));
  });
}
