// One way in, said one way (the interface audit, 2026-12-08: a guest was told "Sign up" in most places and "the ID
// Office: one transaction" in chat, the players list and NPC talk, a round trip that ended where it began). Everything
// that tells a guest with no account how to get one uses these words and opens the same sign-up (engine/guest.js
// signUp). Pure words, no imports: chat.js, which has none, reads them too.
// One Send ID, SendRH.com's (the owner, 2026-12-15: a guest who signs in "should just be sent to setup an account on
// SendRH.com"): the way in is Sign in with SendRH.com, which makes a new member's account there and brings them back.
export const SIGN_UP = "Sign in with SendRH.com";
export const SIGN_UP_LABEL = `🔗 ${SIGN_UP}`;
export const SIGN_UP_TIP = "Your Send ID is your SendRH.com account: sign in there, or make one free, and you come straight back here";
/** What a guest is told, with what the sign-in is for here ("to chat"): one sentence everywhere. */
export const guestLine = (what = "to play, chat and be seen") => `You're exploring as a guest. ${SIGN_UP} (free) ${what}.`;
