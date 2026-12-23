// The tests' own switches (an autopilot, a stick the script moves, a page's insides on `window`): only on a test server
// on this computer, never on sendy.gg, so nobody can turn one on from the browser's console in a game that counts.
// No imports, no DOM: the game's pages, the 3D world and node tests share it.
//
//   TEST_SERVER              true on localhost, 127.0.0.1, [::1], *.localhost and *.test
//   expose(name, api)        window[name] = api there; nothing anywhere else
//   hookOf(name)             window[name] there; null anywhere else (so a switch a player makes up by hand does nothing)
export const testHost = (host) => /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test)$/.test(String(host ?? ""));
export const TEST_SERVER = testHost(globalThis.location?.hostname);
export function expose(name, api) {
  if (TEST_SERVER) globalThis[name] = api;
}
export const hookOf = (name) => (TEST_SERVER ? globalThis[name] ?? null : null);
