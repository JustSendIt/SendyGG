// The server opens its port. macOS once refused a fresh server the port its sandbox allows (EPERM, 2026-12-28): it started all
// over, and the visitors the relay held waited 76 seconds in place of 6. So it asks again, for ten seconds. Any other
// refusal (the port is taken) ends the start at once, as ever.

/** listenOn(server, port, host, ready): ready() once it listens. every: ms between two tries; tries: how many. */
export function listenOn(server, port, host, ready, { every = 250, tries = 40, log = () => {} } = {}) {
  let left = tries;
  const open = () => server.listen(port, host);
  const refused = (e) => {
    if (e.code !== "EPERM" || e.syscall !== "listen" || --left < 1) throw e;
    if (left === tries - 1) log(`port ${port}: refused (EPERM), asking again`);
    setTimeout(open, every);
  };
  server.on("error", refused);
  server.once("listening", () => (server.off("error", refused), ready()));
  open();
}
