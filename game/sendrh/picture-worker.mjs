/**
 * One picture, decoded and drawn again (picture.mjs processPicture) in its own thread, so a large
 * upload never stalls the game server's event loop. media.mjs runs it with a time limit and V8 heap
 * limits; the pixel buffers are ArrayBuffers outside that heap, so what bounds them is the decoder's
 * own caps, checked on the header before anything is inflated: at most MAX_PIXELS_HARD pixels and
 * MAX_RAW_BYTES of image data (a 16-bit picture gets half the pixels), one picture at a time.
 */
import { parentPort, workerData } from "node:worker_threads";
import { PictureError, processPicture } from "./picture.mjs";

try {
  const r = processPicture(Buffer.from(workerData.buf), workerData.opts);
  const bytes = new Uint8Array(r.bytes); // its own buffer, handed over without a copy
  parentPort.postMessage({ ok: true, type: r.type, width: r.width, height: r.height, digest: r.digest, phash: r.phash, bytes }, [bytes.buffer]);
} catch (e) {
  parentPort.postMessage(e instanceof PictureError ? { ok: false, status: e.status, message: e.message } : { ok: false, status: 400, message: "that picture could not be read" });
}
