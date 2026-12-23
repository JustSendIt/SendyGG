/**
 * Preloaded into the public game server (game/ops/public-run.sh: node --import): a listening
 * socket may bind 127.0.0.1 or ::1 only. The sandbox (game/ops/public.sb) pins the one port the
 * server may listen on, but sandbox-exec can't tell 127.0.0.1 from 0.0.0.0 when binding, so this
 * catches a HOST typo or a second server in the code before it opens the game to the network.
 * (It guards the server's own code, not a compromised process: game/ops/README.md says what does.)
 */
import net from "node:net";

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);
const listen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  // listen(port, host, …), listen({ port, host }), listen(path) or listen(handle): only a loopback host passes
  const first = args[0];
  const host = first !== null && typeof first === "object" ? first.host : typeof args[1] === "string" ? args[1] : undefined;
  if (!LOOPBACK.has(String(host).toLowerCase())) throw new Error(`the public game server listens on 127.0.0.1 only (asked for ${host ?? "every address"})`);
  return listen.apply(this, args);
};
