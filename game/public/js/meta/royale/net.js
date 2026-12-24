// Send Royale's socket (/api/rh/royale: game/meta/royale.mjs): the lobby's, the party's and the match's messages, one
// at a time to onMsg (a match's batch, { t: "b", m: [...] }, is opened here). It comes back by itself when it drops.
import { NET } from "../../chain.js";
import { cupUrl, whenUp } from "../../party/cuppass.js";

export function createRoyaleNet({ onMsg, onState = null }) {
  let ws = null, closed = false, tries = 0;
  const queue = [];
  // (a tab on the Robinhood Chain Testnet plays on that half of the server, as the world socket does)
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/royale${NET.testnet ? "?net=testnet" : ""}`;
  function open() {
    if (closed) return;
    ws = new WebSocket(cupUrl(url));
    ws.onopen = () => {
      onState?.("open");
      for (const m of queue.splice(0)) ws.send(m);
    };
    ws.onmessage = (e) => {
      tries = 0; // (the server spoke: a socket it closes at once still backs off)
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      try {
        if (m.t === "b") for (const x of m.m) onMsg(x);
        else onMsg(m);
      } catch (err) {
        console.error("royale:", err);
      }
    };
    ws.onclose = (e) => {
      onState?.("closed", e.code === 1013 ? e.reason : null);
      if (!closed) setTimeout(open, Math.min(8000, 500 * 2 ** tries++));
    };
  }
  whenUp(open); // (a tournament's match starts once this page can show it)
  return {
    send(obj) {
      const s = JSON.stringify(obj);
      if (ws?.readyState === 1) ws.send(s);
      else if (queue.length < 20 && obj.t !== "mv" && obj.t !== "shot") queue.push(s);
    },
    get open() {
      return ws?.readyState === 1;
    },
    close() {
      closed = true;
      ws?.close();
    },
  };
}
