// Makes each filmed shot a clip of its own for the loading screen, and copies its still:
//   node tools/loading-clips/join.mjs <folder of shots>      (from game/)
// Every clip is the same length (SECONDS), starts on a key picture, and its index is at the front of the file.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import path from "node:path";
import { Muxer, ArrayBufferTarget } from "../../public/vendor/mp4-muxer/mp4-muxer.mjs";
import { CUTS, SECONDS } from "./cuts.mjs";

const from = process.argv[2], to = new URL("../../public/media/loading/", import.meta.url).pathname;
mkdirSync(to, { recursive: true });
for (const shape of ["wide", "tall"]) {
  let all = 0;
  CUTS.forEach((c, k) => {
    const cut = Array.isArray(c) ? c[shape === "wide" ? 0 : 1] : c;
    const buf = readFileSync(path.join(from, `${cut}-${shape}.shot`));
    const len = buf.readUInt32BE(0), head = JSON.parse(buf.subarray(4, 4 + len));
    if (head.chunks.length !== SECONDS * 30) throw new Error(`${cut} ${shape}: ${head.chunks.length} pictures`);
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: head.W, height: head.H, frameRate: 30 }, fastStart: "in-memory" });
    const meta = { decoderConfig: { codec: "avc1.640028", description: Buffer.from(head.desc, "base64") } };
    let at = 4 + len, n = 0;
    for (const [type, size] of head.chunks) {
      muxer.addVideoChunkRaw(new Uint8Array(buf.subarray(at, at + size)), type, Math.round((n * 1e6) / 30), 33333, n === 0 ? meta : undefined);
      (at += size), n++;
    }
    muxer.finalize();
    writeFileSync(path.join(to, `${shape}-${k}.mp4`), Buffer.from(muxer.target.buffer));
    all += muxer.target.buffer.byteLength;
    copyFileSync(path.join(from, `${cut}-${shape}.webp`), path.join(to, `${shape}-${k}.webp`));
  });
  console.log(shape, CUTS.length, "clips of", SECONDS, "s,", (all / CUTS.length / 1e6).toFixed(2), "MB each");
}
