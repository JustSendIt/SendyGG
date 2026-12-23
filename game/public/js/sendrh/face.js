// A player's SendRH.com profile picture as their profile picture here (owner, 2026-12-04: "If a user has signed in with
// their SendRH account, display their profile picture from SendRH as their Profile picture on Sendy.gg"). The game
// server serves it (gate/sendrh-connect.mjs GET /api/sendrh/picture/<name>: the browser never loads it from sendrh.com):
// yours from /api/sendrh/me, anyone else's from their badge (/api/sendrh/badges, the world's player card). It's a round
// crop laid over today's face (an emoji, an initial, a colour), which stays underneath and shows again if it won't load.
import { h } from "../ui.js";
import { SENDRH } from "../engine/guest.js";
import { badgesOf, connectSendrh } from "./connect.js";

/** Only an address the game itself serves (a badge from anywhere else is never put in the page), else null. */
export const rhPictureSrc = (src) => (typeof src === "string" && /^\/api\/sendrh\/picture\/[A-Za-z0-9._-]{1,120}$/.test(src) ? src : null);
/** Your SendRH.com picture's address, or null. */
export const myRhPicture = () => (SENDRH.me?.linked ? rhPictureSrc(SENDRH.me.picture) : null);
/** Linked before the game asked for the picture: a sign-in with SendRH.com would bring it. */
export const myRhPictureAgain = () => Boolean(SENDRH.me?.linked && SENDRH.me.pictureAgain && !SENDRH.me.picture);

/** `box` (today's face) with the picture `src` laid over it, round; nothing changes when there's none or it won't load. */
export function withRhFace(box, src) {
  src = rhPictureSrc(src);
  if (!box || !src) return box;
  const img = h("img.rh-face", { src, alt: "", decoding: "async", draggable: "false" });
  img.addEventListener("error", () => (img.remove(), box.classList.remove("has-rh-face")), { once: true });
  box.classList.add("has-rh-face");
  box.append(img);
  return box;
}

/** The SendRH.com pictures of some Send IDs (from their badges): Map(id → address | null). */
export async function rhPictures(ids) {
  const badges = await badgesOf(ids).catch(() => new Map());
  return new Map([...badges].map(([id, b]) => [id, rhPictureSrc(b?.picture)]));
}

/** "Sign in again to bring your SendRH picture", where the picture would be (null when that isn't so). */
export function rhPictureAgainNote({ back } = {}) {
  if (!myRhPictureAgain()) return null;
  return h(
    "button.rh-face-again",
    { type: "button", "data-tip": "Your account was connected before the game could show your SendRH.com picture. Sign in again there and tick “Your profile picture”: it becomes your picture here", onclick: () => connectSendrh(back) },
    "Sign in again to bring your SendRH picture",
  );
}
