// Makes one clip of the loading screen from a piece of a take (join.mjs runs it), with the Mac's own H.264 encoder, held
// to one quality from the first picture to the last (a browser's, held to a rate, leaves water and crowds in blocks), and
// the index at the front of the file.
//   encode <piece.mp4> <first picture> <pictures> <width> <height> <most bytes> <out.mp4> [pictures to fade over]
// (fade: a stretch that doesn't end as it began: its last pictures turn into the ones from before its first, so it goes
// round without a jump; it needs that many more of the piece)
// It looks for the best quality that fits, and no more than it takes to be as good as the take to the eye.
// Prints its size, its likeness to the take (SSIM, 1 = the same) and how much its 16-pixel squares show (1 = not at all).
import AVFoundation
import Accelerate
import VideoToolbox

let a = CommandLine.arguments
guard a.count == 8 || a.count == 9, let first = Int(a[2]), let count = Int(a[3]), let W = Int(a[4]), let H = Int(a[5]), let most = Int(a[6]) else { print("encode <piece.mp4> <first> <pictures> <width> <height> <most bytes> <out.mp4> [fade]"); exit(1) }
let fade = a.count == 9 ? Int(a[8]) ?? 0 : 0
let out = URL(fileURLWithPath: a[7]), NV12 = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, FPS: Int32 = 30

/// Hands over a film's pictures from there on, one after the other, and says how many there were.
@discardableResult
func each(_ url: URL, _ from: Int, _ n: Int, _ take: (Int, CVPixelBuffer) -> Void) -> Int {
  let asset = AVURLAsset(url: url), reader = try! AVAssetReader(asset: asset)
  let track = AVAssetReaderTrackOutput(track: asset.tracks(withMediaType: .video)[0], outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: NV12])
  reader.add(track)
  reader.startReading()
  var had = 0, i = 0
  while had < n, let s = track.copyNextSampleBuffer() {
    guard let p = CMSampleBufferGetImageBuffer(s) else { continue }
    if i >= from { autoreleasepool { take(had, p) }; had += 1 }
    i += 1
  }
  reader.cancelReading()
  return had
}

/// A plane of a picture, as vImage reads it.
func plane(_ p: CVPixelBuffer, _ k: Int) -> vImage_Buffer {
  vImage_Buffer(data: CVPixelBufferGetBaseAddressOfPlane(p, k), height: vImagePixelCount(CVPixelBufferGetHeightOfPlane(p, k)), width: vImagePixelCount(CVPixelBufferGetWidthOfPlane(p, k)), rowBytes: CVPixelBufferGetBytesPerRowOfPlane(p, k))
}
func scaled(_ p: CVPixelBuffer) -> CVPixelBuffer {
  if CVPixelBufferGetWidth(p) == W && CVPixelBufferGetHeight(p) == H { return p }
  var made: CVPixelBuffer?
  CVPixelBufferCreate(nil, W, H, NV12, [kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()] as CFDictionary, &made)
  let o = made!
  CVPixelBufferLockBaseAddress(p, .readOnly); CVPixelBufferLockBaseAddress(o, [])
  var sy = plane(p, 0), dy = plane(o, 0), sc = plane(p, 1), dc = plane(o, 1)
  vImageScale_Planar8(&sy, &dy, nil, vImage_Flags(kvImageHighQualityResampling))
  vImageScale_CbCr8(&sc, &dc, nil, vImage_Flags(kvImageHighQualityResampling))
  CVPixelBufferUnlockBaseAddress(p, .readOnly); CVPixelBufferUnlockBaseAddress(o, [])
  return o
}

/// (the SSIM of two pictures' brightness over 8-pixel squares, how much more q jumps at the edges of 16-pixel squares than p does)
func compare(_ p: CVPixelBuffer, _ q: CVPixelBuffer) -> (Double, Double) {
  CVPixelBufferLockBaseAddress(p, .readOnly); CVPixelBufferLockBaseAddress(q, .readOnly)
  defer { CVPixelBufferUnlockBaseAddress(p, .readOnly); CVPixelBufferUnlockBaseAddress(q, .readOnly) }
  let ra = CVPixelBufferGetBytesPerRowOfPlane(p, 0), rb = CVPixelBufferGetBytesPerRowOfPlane(q, 0)
  let x = CVPixelBufferGetBaseAddressOfPlane(p, 0)!.assumingMemoryBound(to: UInt8.self), y = CVPixelBufferGetBaseAddressOfPlane(q, 0)!.assumingMemoryBound(to: UInt8.self)
  var sum = 0.0, n = 0.0
  for j in stride(from: 0, to: H - 8, by: 8) {
    for i in stride(from: 0, to: W - 8, by: 8) {
      var sa = 0, sb = 0, aa = 0, bb = 0, ab = 0
      for v in 0..<8 {
        let u = x + (j + v) * ra + i, t = y + (j + v) * rb + i
        for k in 0..<8 { let m = Int(u[k]), o = Int(t[k]); sa += m; sb += o; aa += m * m; bb += o * o; ab += m * o }
      }
      let ma = Double(sa) / 64, mb = Double(sb) / 64, va = Double(aa) / 64 - ma * ma, vb = Double(bb) / 64 - mb * mb, c = Double(ab) / 64 - ma * mb
      sum += (2 * ma * mb + 6.5025) * (2 * c + 58.5225) / ((ma * ma + mb * mb + 6.5025) * (va + vb + 58.5225))
      n += 1
    }
  }
  func jumps(_ b: UnsafePointer<UInt8>, _ r: Int) -> Double {
    var on = 0, off = 0, no = 0, nf = 0
    for j in stride(from: 0, to: H, by: 3) {
      let u = b + j * r
      for i in stride(from: 12, to: W - 8, by: 4) where i % 16 == 0 || i % 8 == 4 {
        let d = abs(Int(u[i]) - Int(u[i - 1]))
        if i % 16 == 0 { on += d; no += 1 } else { off += d; nf += 1 }
      }
    }
    return (Double(on) / Double(no) + 0.25) / (Double(off) / Double(nf) + 0.25)
  }
  return (sum / n, jumps(y, rb) / jumps(x, ra))
}

/// A picture part of the way (k: 0 … 1) from p to q.
func between(_ p: CVPixelBuffer, _ q: CVPixelBuffer, _ k: Double) -> CVPixelBuffer {
  var made: CVPixelBuffer?
  CVPixelBufferCreate(nil, W, H, NV12, [kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()] as CFDictionary, &made)
  let o = made!, m = Int((k * 256).rounded())
  for b in [p, q] { CVPixelBufferLockBaseAddress(b, .readOnly) }
  CVPixelBufferLockBaseAddress(o, [])
  for n in 0..<2 {
    let x = plane(p, n), y = plane(q, n), z = plane(o, n), wide = Int(x.width) * (n + 1)
    for j in 0..<Int(x.height) {
      let u = x.data.advanced(by: j * x.rowBytes).assumingMemoryBound(to: UInt8.self), v = y.data.advanced(by: j * y.rowBytes).assumingMemoryBound(to: UInt8.self)
      let w = z.data.advanced(by: j * z.rowBytes).assumingMemoryBound(to: UInt8.self)
      for i in 0..<wide { w[i] = UInt8((Int(u[i]) * (256 - m) + Int(v[i]) * m + 128) >> 8) }
    }
  }
  for b in [p, q] { CVPixelBufferUnlockBaseAddress(b, .readOnly) }
  CVPixelBufferUnlockBaseAddress(o, [])
  return o
}

/// A picture that says what its colors are: sRGB, as the page drew them. The film takes that over (the settings below name no
/// colors of their own: this writer can't be told sRGB there). Marked as television's, or not at all, the writer or a browser
/// turns them into something else, and the film plays darker, or lighter, than its still.
func marked(_ p: CVPixelBuffer) -> CVPixelBuffer {
  CVBufferRemoveAllAttachments(p)
  for (key, value) in [(kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2), (kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_sRGB), (kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2)] {
    CVBufferSetAttachment(p, key, value, .shouldPropagate)
  }
  return p
}

func time(_ i: Int) -> CMTime { CMTime(value: CMTimeValue(i * 1000), timescale: FPS * 1000) }

func encode(_ pics: [CVPixelBuffer], _ quality: Double, _ to: URL) {
  try? FileManager.default.removeItem(at: to)
  let writer = try! AVAssetWriter(outputURL: to, fileType: .mp4), queue = DispatchQueue(label: "feed"), fed = DispatchSemaphore(value: 0), written = DispatchSemaphore(value: 0)
  writer.shouldOptimizeForNetworkUse = true
  let how: [String: Any] = [
    kVTCompressionPropertyKey_Quality as String: quality, AVVideoMaxKeyFrameIntervalKey: count, AVVideoAllowFrameReorderingKey: true, AVVideoExpectedSourceFrameRateKey: FPS,
    AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoH264EntropyModeKey: AVVideoH264EntropyModeCABAC,
  ]
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H, AVVideoCompressionPropertiesKey: how,
  ])
  input.expectsMediaDataInRealTime = false
  input.mediaTimeScale = FPS * 1000
  let feed = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
  writer.add(input)
  writer.startWriting()
  writer.startSession(atSourceTime: .zero)
  var i = 0
  input.requestMediaDataWhenReady(on: queue) {
    while input.isReadyForMoreMediaData {
      if i == count { input.markAsFinished(); fed.signal(); return }
      if !feed.append(pics[i], withPresentationTime: time(i)) { print("\(to.lastPathComponent): \(String(describing: writer.error))"); stop(3) }
      i += 1
    }
  }
  fed.wait()
  writer.endSession(atSourceTime: time(count))
  writer.finishWriting { written.signal() }
  written.wait()
  if writer.status != .completed { print("\(to.lastPathComponent): \(String(describing: writer.error))"); stop(4) }
}

var take: [CVPixelBuffer] = []
each(URL(fileURLWithPath: a[1]), first, count + fade) { take.append(marked(scaled($1))) }
if take.count != count + fade { print("\(a[1]): only \(take.count) pictures"); exit(2) }
if fade > 0 {
  let end = (0..<fade).map { marked(between(take[count + $0], take[$0], Double($0 + 1) / Double(fade + 1))) }
  take = Array(take[fade..<count]) + end
}
// (tried in a folder of its own: the writer leaves files of its own beside what it writes)
let den = FileManager.default.temporaryDirectory.appendingPathComponent("clip-\(UUID().uuidString)"), trial = den.appendingPathComponent("trial.mp4")
try! FileManager.default.createDirectory(at: den, withIntermediateDirectories: true)
func stop(_ code: Int32) -> Never { try? FileManager.default.removeItem(at: den); exit(code) }
var best: (like: Double, squares: Double, bytes: Int, quality: Double)? = nil, lo = 0.0, hi = 0.7
for _ in 0..<7 {
  let quality = (lo + hi) / 2
  encode(take, quality, trial)
  let bytes = (try! FileManager.default.attributesOfItem(atPath: trial.path)[.size] as! NSNumber).intValue
  if bytes > most { hi = quality; continue }
  // (a few at a time: two whole films of 4K pictures side by side are gigabytes)
  let gate = DispatchQueue(label: "sum"), sums = DispatchGroup(), few = DispatchSemaphore(value: 12)
  var like = 0.0, squares = 0.0
  let back = each(trial, 0, count) { i, p in
    few.wait()
    DispatchQueue.global().async(group: sums) { let r = compare(take[i], p); gate.sync { like += r.0 / Double(count); squares += r.1 / Double(count) }; few.signal() }
  }
  sums.wait()
  if back != count { print("\(out.lastPathComponent): \(back) pictures came back"); stop(5) }
  best = (like, squares, bytes, quality)
  try? FileManager.default.removeItem(at: out)
  try! FileManager.default.copyItem(at: trial, to: out)
  if like >= 0.955 && squares <= 1.06 { hi = quality } else { lo = quality }
}
guard let b = best else { print("\(out.lastPathComponent): nothing fits \(most) bytes"); stop(6) }
print(String(format: "%@ %.2f MB, quality %.2f: like the take %.3f, squares %.2f", out.lastPathComponent, Double(b.bytes) / 1e6, b.quality, b.like, b.squares))
stop(0)
