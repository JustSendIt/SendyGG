/**
 * One World Kit picture, read through and written again (kitimages.mjs reencodePng) in its own thread, so unpacking a
 * megapixel PNG and packing it at level 9 never stalls the game server's event loop (the world sockets tick on it).
 * kitimages.mjs reencodeInWorker runs it with a time limit and heap limits, one picture at a time.
 */
import { parentPort, workerData } from "node:worker_threads";
import { HttpError } from "../sendrh/util.mjs";
import { reencodePng } from "./kitimages.mjs";

try {
  const r = reencodePng(Buffer.from(workerData.buf));
  const png = new Uint8Array(r.png); // its own buffer, handed over without a copy
  parentPort.postMessage({ ok: true, png, w: r.w, h: r.h }, [png.buffer]);
} catch (e) {
  parentPort.postMessage(e instanceof HttpError ? { ok: false, status: e.status, message: e.message } : { ok: false, status: 400, message: "that picture couldn't be read" });
}
