import AVFoundation
import AppKit
import CoreGraphics
import ImageIO
import QuickLookThumbnailing
import UniformTypeIdentifiers

/*
 * Makes the previews for the server (src/archive/pictures.ts), with what the Mac can read itself:
 * pictures with HEIC and RAW, films, PDFs, and whatever Quick Look shows. The app starts itself once
 * more for it (`--pictures`), so that a broken file can't take the app down. One line of JSON for
 * each file, one as the answer.
 */

struct PictureJob: Decodable {
  let n: Int
  let path: String
  /// longest side → where to write it
  let out: [String: String]
}

enum Pictures {
  static func run() -> Never {
    let queue = OperationQueue(), writing = NSLock()
    queue.maxConcurrentOperationCount = 4
    while let line = readLine() {
      guard let job = try? JSONDecoder().decode(PictureJob.self, from: Data(line.utf8)) else { continue }
      queue.addOperation {
        autoreleasepool {
          var answer: [String: Int] = ["n": job.n]
          if let made = make(job) {
            answer["w"] = made.0
            answer["h"] = made.1
          }
          writing.lock()
          FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: answer) + Data("\n".utf8))
          writing.unlock()
        }
      }
    }
    queue.waitUntilAllOperationsAreFinished()
    exit(0)
  }

  /// The size of the original as it is shown.
  private static func make(_ job: PictureJob) -> (Int, Int)? {
    let sizes = job.out.compactMap { k, v in Int(k).map { ($0, v) } }.sorted { $0.0 > $1.0 }
    guard let most = sizes.first?.0, let (big, w, h) = read(URL(fileURLWithPath: job.path), most) else { return nil }
    var now = big
    for (px, to) in sizes {
      guard let small = drawn(now, px), write(small, to) else { return nil }
      now = small
    }
    return (w, h)
  }

  private static func read(_ url: URL, _ px: Int) -> (CGImage, Int, Int)? {
    let type = UTType(filenameExtension: url.pathExtension.lowercased())
    if type?.conforms(to: .pdf) == true { return page(url, px) }
    if type?.conforms(to: .audiovisualContent) == true { return frame(url, px) }
    return picture(url, px) ?? look(url, px)
  }

  private static func picture(_ url: URL, _ px: Int) -> (CGImage, Int, Int)? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) > 0 else { return nil }
    let at = CGImageSourceGetPrimaryImageIndex(source)
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: px,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, at, options as CFDictionary) else { return nil }
    let about = CGImageSourceCopyPropertiesAtIndex(source, at, nil) as? [CFString: Any]
    guard let w = about?[kCGImagePropertyPixelWidth] as? Int, let h = about?[kCGImagePropertyPixelHeight] as? Int else { return (image, image.width, image.height) }
    // 5 to 8: it lies on its side in the file
    return (about?[kCGImagePropertyOrientation] as? Int ?? 1) > 4 ? (image, h, w) : (image, w, h)
  }

  private static func page(_ url: URL, _ px: Int) -> (CGImage, Int, Int)? {
    guard let page = CGPDFDocument(url as CFURL)?.page(at: 1) else { return nil }
    let box = page.getBoxRect(.cropBox), lies = page.rotationAngle % 180 != 0
    let wide = lies ? box.height : box.width, high = lies ? box.width : box.height
    guard wide > 0, high > 0 else { return nil }
    let scale = CGFloat(px) / max(wide, high), w = max(1, Int(wide * scale)), h = max(1, Int(high * scale))
    guard let ctx = white(w, h) else { return nil }
    ctx.scaleBy(x: scale, y: scale)
    ctx.concatenate(page.getDrawingTransform(.cropBox, rect: CGRect(x: 0, y: 0, width: wide, height: high), rotate: 0, preserveAspectRatio: true))
    ctx.drawPDFPage(page)
    return ctx.makeImage().map { ($0, w, h) }
  }

  private static func frame(_ url: URL, _ px: Int) -> (CGImage, Int, Int)? {
    let maker = AVAssetImageGenerator(asset: AVURLAsset(url: url))
    maker.appliesPreferredTrackTransform = true
    // the very first one is often black
    for second in [1.0, 0.0] {
      maker.requestedTimeToleranceBefore = second > 0 ? CMTime(seconds: 1, preferredTimescale: 600) : .zero
      maker.requestedTimeToleranceAfter = .positiveInfinity
      let wait = DispatchSemaphore(value: 0)
      var found: CGImage?
      maker.generateCGImageAsynchronously(for: CMTime(seconds: second, preferredTimescale: 600)) { image, _, _ in
        found = image
        wait.signal()
      }
      wait.wait()
      if let found { return (found, found.width, found.height) }
    }
    return look(url, px)
  }

  /// What the Finder would show, but no symbol of a program.
  private static func look(_ url: URL, _ px: Int) -> (CGImage, Int, Int)? {
    let ask = QLThumbnailGenerator.Request(fileAt: url, size: CGSize(width: px, height: px), scale: 1, representationTypes: .thumbnail)
    let wait = DispatchSemaphore(value: 0)
    var found: CGImage?
    QLThumbnailGenerator.shared.generateBestRepresentation(for: ask) { picture, _ in
      found = picture?.cgImage
      wait.signal()
    }
    return wait.wait(timeout: .now() + 60) == .success ? found.map { ($0, $0.width, $0.height) } : nil
  }

  private static func white(_ w: Int, _ h: Int) -> CGContext? {
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    ctx.interpolationQuality = .high
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    return ctx
  }
  /// Never bigger than it is.
  private static func drawn(_ image: CGImage, _ px: Int) -> CGImage? {
    let scale = min(1, CGFloat(px) / CGFloat(max(image.width, image.height)))
    let w = max(1, Int((CGFloat(image.width) * scale).rounded())), h = max(1, Int((CGFloat(image.height) * scale).rounded()))
    guard let ctx = white(w, h) else { return nil }
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    return ctx.makeImage()
  }
  private static func write(_ image: CGImage, _ path: String) -> Bool {
    guard let to = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return false }
    CGImageDestinationAddImage(to, image, [kCGImageDestinationLossyCompressionQuality: 0.78] as CFDictionary)
    return CGImageDestinationFinalize(to)
  }
}
