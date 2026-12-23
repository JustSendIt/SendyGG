// Every emote a Sendling can play in the world. Pure (no DOM), so the server (game/meta/world.mjs) checks a player's
// emote against the same list. Everyone has the six world emotes (EMOTES); the Sendy emotes are unlocked in the Forge
// Pass, its day-7 chest and the shard shop (engine/meta.js, P.meta.cosmetics.emotes; "grin" from the start) and play
// in the world too. Which six are live on keys 1–6 and the 😀 wheel: emote-picks.js.
//   clip: the avatar's gesture (avatar.js gesture: Wave, Cheer, Dance or Idle); word: shown beside the emoji
export const EMOTES = ["wave", "dance", "cheer", "gm", "wagmi", "sit"];
export const SENDY_EMOTES = ["grin", "wink", "point", "vee", "twirl", "sendit", "giggle", "hug", "bliss", "peek"];
export const ALL_EMOTES = [...EMOTES, ...SENDY_EMOTES];
export const EMOTE = {
  wave: { clip: "Wave", emoji: "👋", label: "Wave" },
  dance: { clip: "Dance", emoji: "💃", label: "Dance" },
  cheer: { clip: "Cheer", emoji: "🎉", label: "Cheer" },
  gm: { clip: "Wave", emoji: "☀️", word: "gm", label: "gm" },
  wagmi: { clip: "Cheer", emoji: "🚀", word: "WAGMI", label: "WAGMI" },
  sit: { clip: "Idle", emoji: "🪑", label: "Sit" },
  grin: { clip: "Cheer", emoji: "😁", label: "Grin" },
  wink: { clip: "Wave", emoji: "😉", label: "Wink" },
  point: { clip: "Wave", emoji: "👉", label: "Point" },
  vee: { clip: "Wave", emoji: "✌️", label: "Peace" },
  twirl: { clip: "Dance", emoji: "🌀", label: "Twirl" },
  sendit: { clip: "Cheer", emoji: "💨", word: "SEND IT", label: "Send it" },
  giggle: { clip: "Cheer", emoji: "😆", label: "Giggle" },
  hug: { clip: "Wave", emoji: "🤗", label: "Hug" },
  bliss: { clip: "Idle", emoji: "😌", label: "Bliss" },
  peek: { clip: "Idle", emoji: "👀", label: "Peek" },
};
/** How many are live at once: keys 1–6, the wheel's six. */
export const LIVE_MAX = 6;
