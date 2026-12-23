// sendy.gg's front door: the tunnel's 127.0.0.1:<RELAY_PORT> (4800), passed through byte for byte to the live server's
// own port, which RELAY_BACKEND_FILE names. Nothing is read or changed on the way (headers, sockets and all), so the
// server sees exactly what the tunnel sent, as before. game/ops/live-switch.sh writes "hold" there while one server
// hands the save to the next: new connections wait (up to RELAY_HOLD_SEC, 90 s) instead of being refused, and go to the
// new port as soon as it is written. A server that refuses (launchd restarting it) is waited for the same way.
// Connections already open stay with the server they reached until it closes them.
//
//   RELAY_PORT=4800 RELAY_BACKEND_FILE=~/sendy-relay/backend node game/ops/relay.mjs
//
// The LaunchAgent com.sendy.relay runs a copy of it (~/sendy-relay/relay.mjs, installed by live-switch.sh) under
// game/ops/relay.sb. It never logs an address.
import net from "node:net";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const HOST = "127.0.0.1";
const PORT = Number(process.env.RELAY_PORT ?? 4800);
const FILE = process.env.RELAY_BACKEND_FILE ?? "";
const HOLD_MS = Number(process.env.RELAY_HOLD_SEC ?? 90) * 1000;
const RETRY_MS = 150;
const MAX_WAITING = 4000; // connections held at once (past it a new one is closed: a held flood can't use up the descriptors)

const say = (s) => console.log(`[relay ${new Date().toISOString()}] ${s}`);

/** The live server's port, or null (hold): read each time, the file is a few bytes. */
export function backendOf(file) {
  try {
    const v = readFileSync(file, "utf8").trim();
    return /^\d{2,5}$/.test(v) && Number(v) !== PORT ? Number(v) : null;
  } catch {
    return null;
  }
}

export function createRelay({ port = PORT, file = FILE, holdMs = HOLD_MS, log = say } = {}) {
  let waiting = 0;
  let held = 0; // connections that had to wait since the last report
  let lastSaid = "";
  const report = () => {
    if (!held) return;
    log(`${held} connection(s) waited for the server (a handover or a restart)`);
    held = 0;
  };
  const timer = setInterval(report, 10_000);
  timer.unref();

  const server = net.createServer({ pauseOnConnect: true, allowHalfOpen: true, noDelay: true }, (client) => {
    const t0 = Date.now();
    let gone = false;
    let counted = false;
    client.on("error", () => {});
    client.once("close", () => {
      gone = true;
      if (counted) waiting--;
    });
    const wait = () => {
      if (gone) return;
      if (!counted) {
        if (waiting >= MAX_WAITING) return void client.destroy();
        counted = true;
        waiting++;
        held++;
      }
      if (Date.now() - t0 > holdMs) return void client.destroy();
      setTimeout(attempt, RETRY_MS);
    };
    const attempt = () => {
      if (gone) return;
      const to = backendOf(file);
      if (!to) return wait();
      const up = net.connect({ host: HOST, port: to, allowHalfOpen: true, noDelay: true });
      const refused = () => {
        up.destroy();
        wait();
      };
      up.once("error", refused);
      up.once("connect", () => {
        up.removeListener("error", refused);
        if (counted) {
          counted = false;
          waiting--;
        }
        const now = `${to}`;
        if (now !== lastSaid) {
          lastSaid = now;
          log(`passing connections to 127.0.0.1:${to}`);
        }
        up.on("error", () => client.destroy());
        client.on("error", () => up.destroy());
        up.once("close", () => client.destroy());
        client.once("close", () => up.destroy());
        client.pipe(up);
        up.pipe(client);
        client.resume();
      });
    };
    attempt();
  });
  server.on("error", (e) => {
    log(`stopped: ${e.code ?? e.message}`);
    process.exitCode = 1;
  });
  return {
    server,
    listen: () => new Promise((ok) => server.listen(port, HOST, () => ok(server.address().port))),
    close: () => new Promise((ok) => (clearInterval(timer), server.close(() => ok()))),
    waiting: () => waiting,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!FILE) {
    console.error("relay: RELAY_BACKEND_FILE names the file that holds the live server's port");
    process.exit(2);
  }
  const relay = createRelay();
  const port = await relay.listen();
  say(`listening on ${HOST}:${port}; the live server's port is in ${FILE} (${backendOf(FILE) ?? "hold"} now)`);
  // stopped: at once (open sockets, the world's websockets, would hold a graceful close forever; pages reconnect)
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
}
