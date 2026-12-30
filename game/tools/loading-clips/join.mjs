// Makes the loading screen's clips from the takes (page.js FILM.take), as cuts.mjs says, and copies their stills (FILM.cut):
//   node tools/loading-clips/join.mjs <folder of takes> [name…]      (from game/, on a Mac: encode.swift)
// Every clip is the same length (SECONDS), starts on a key picture, and its index is at the front of the file. Each in two
// sizes: the whole one for a quick line, a smaller one (-s) for a middling one (SIZES: width, height, the most it may weigh).
import { execFile, execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Muxer, ArrayBufferTarget } from "../../public/vendor/mp4-muxer/mp4-muxer.mjs";
import { CUTS, SECONDS, SIZES } from "./cuts.mjs";

const [from, ...only] = process.argv.slice(2), to = new URL("../../public/media/loading/", import.meta.url).pathname, run = promisify(execFile);
mkdirSync(to, { recursive: true });
const tool = path.join(from, "encode"), code = new URL("./encode.swift", import.meta.url).pathname, age = (f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0;
if (age(tool) < age(code)) execFileSync("swiftc", ["-O", "-suppress-warnings", code, "-o", tool], { stdio: "inherit" });

/** The piece of a take from its picture `first` on, as an MP4 the encoder reads: [file, how many pictures before it]. */
function piece(take, name, first, count) {
  const buf = readFileSync(path.join(from, `${take}.take`)), len = buf.readUInt32BE(0), head = JSON.parse(buf.subarray(4, 4 + len));
  if (first + count > head.chunks.length) throw new Error(`${name}: ${take} has only ${(head.chunks.length / 30).toFixed(1)} s`);
  let key = first;
  while (head.chunks[key][0] !== "key") key--;
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: head.W, height: head.H, frameRate: 30 }, fastStart: "in-memory" });
  const meta = { decoderConfig: { codec: "avc1.640033", description: Buffer.from(head.desc, "base64") } };
  let at = 4 + len;
  for (const [i, [type, size]] of head.chunks.entries()) {
    if (i >= key && i < first + count) muxer.addVideoChunkRaw(new Uint8Array(buf.subarray(at, at + size)), type, Math.round(((i - key) * 1e6) / 30), 33333, i === key ? meta : undefined);
    at += size;
  }
  muxer.finalize();
  const file = path.join(from, `${name}.piece.mp4`);
  writeFileSync(file, Buffer.from(muxer.target.buffer));
  return [file, first - key];
}

const jobs = (only.length ? only : Object.keys(CUTS)).flatMap((name) => ["wide", "tall"].map((shape) => ({ name, shape })));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let j; (j = jobs.shift()); ) {
    const { name, shape } = j, [take, wide, tall = wide] = CUTS[name], count = SECONDS * 30;
    const [file, first] = piece(`${take}-${shape}`, `${name}-${shape}`, Math.round((shape === "tall" ? tall : wide) * 30), count), said = [];
    for (const [small, [w, h, most]] of Object.entries(SIZES[shape])) said.push((await run(tool, [file, first, count, w, h, most, path.join(to, `${shape}-${name}${small}.mp4`)])).stdout.trim());
    unlinkSync(file);
    for (const k of ["", "-2"]) copyFileSync(path.join(from, `${name}-${shape}${k}.webp`), path.join(to, `${shape}-${name}${k}.webp`));
    console.log(said.join("\n"));
  }
}));
