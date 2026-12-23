// "The player just did this": one page event, so the pieces of the world can tell the daily quests (state.js did)
// without importing the player's whole progress. `id` makes it count once a day per thing (a place, a character).
// Pure: outside a page it does nothing.
export const did = (key, id = null) => {
  if (typeof dispatchEvent === "function" && typeof CustomEvent === "function") dispatchEvent(new CustomEvent("sendy:did", { detail: { key, id } }));
};
