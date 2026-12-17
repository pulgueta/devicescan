import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers

public final class DocumentImportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DocumentImport")

    // Expo runs these functions on its default queue, not on the main thread.
    AsyncFunction("pdfInfo") { (path: String, promise: Promise) in
      complete(promise) {
        let document = try openPDF(path)
        return ["pageCount": document.isLocked ? 0 : document.pageCount, "isLocked": document.isLocked]
      }
    }

    AsyncFunction("renderPdfPage") { (path: String, index: Int, outPath: String, promise: Promise) in
      complete(promise) {
        let document = try openPDF(path)
        guard !document.isLocked else { throw ImportError.locked }
        guard index >= 0, index < document.pageCount, let page = document.page(at: index) else {
          throw ImportError.unsupported
        }
        return try writeJPEG(draw(page), to: outPath)
      }
    }

    AsyncFunction("convertToJpeg") { (path: String, outPath: String, promise: Promise) in
      complete(promise) {
        try writeJPEG(decode(path), to: outPath)
      }
    }
  }
}

private enum ImportError: String, Error {
  case unsupported
  case locked
  case tooLarge = "too-large"
}

private func complete(_ promise: Promise, _ work: () throws -> [String: Any]) {
  do {
    let result = try autoreleasepool(invoking: work)
    promise.resolve(result)
  } catch let error as ImportError {
    promise.reject(error.rawValue, "The app cannot read the file.")
  } catch {
    promise.reject("unsupported", "The app cannot read the file.")
  }
}

private func openPDF(_ path: String) throws -> PDFDocument {
  guard let document = PDFDocument(url: URL(fileURLWithPath: path)) else {
    throw ImportError.unsupported
  }
  return document
}

private let maxPixels = 16_000_000

private func draw(_ page: PDFPage) throws -> CGImage {
  guard let ref = page.pageRef else { throw ImportError.unsupported }
  // Read the crop box before rotation; the drawing transform below applies /Rotate and the crop
  // offset. The T16 device check uses a turned page and a page with a crop box.
  let box = ref.getBoxRect(.cropBox).intersection(ref.getBoxRect(.mediaBox))
  guard !box.isEmpty, box.width.isFinite, box.height.isFinite else {
    throw ImportError.unsupported
  }
  let turned = page.rotation % 180 != 0
  let w = turned ? box.height : box.width
  let h = turned ? box.width : box.height
  let scale = min(300.0 / 72, sqrt(CGFloat(maxPixels) / (w * h)))
  guard scale > 0, w * scale <= CGFloat(maxPixels), h * scale <= CGFloat(maxPixels) else {
    throw ImportError.tooLarge
  }
  let width = max(1, Int(w * scale))
  let height = max(1, Int(h * scale))
  guard width * height <= maxPixels,
        let context = CGContext(data: nil, width: width, height: height,
          bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
    throw ImportError.tooLarge
  }
  context.setFillColor(gray: 1, alpha: 1)
  context.fill(CGRect(x: 0, y: 0, width: width, height: height))
  // getDrawingTransform makes a page smaller to fit, but never larger. Thus map the crop box to a
  // rectangle of its own size in points (this applies /Rotate and the crop offset, with no scale),
  // then scale from points to pixels.
  context.scaleBy(x: CGFloat(width) / w, y: CGFloat(height) / h)
  let points = CGRect(x: 0, y: 0, width: w, height: h)
  context.concatenate(ref.getDrawingTransform(.cropBox, rect: points, rotate: 0, preserveAspectRatio: true))
  context.drawPDFPage(ref)
  guard let image = context.makeImage() else { throw ImportError.unsupported }
  return image
}

private func decode(_ path: String) throws -> CGImage {
  let url = URL(fileURLWithPath: path)
  let options = [kCGImageSourceShouldCache: false] as CFDictionary
  guard let source = CGImageSourceCreateWithURL(url as CFURL, options),
        let info = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [CFString: Any],
        let width = info[kCGImagePropertyPixelWidth] as? Int,
        let height = info[kCGImagePropertyPixelHeight] as? Int,
        width > 0, height > 0 else { throw ImportError.unsupported }
  guard width <= 64_000_000 / height else { throw ImportError.tooLarge }

  // Allow for a short edge that ImageIO rounds up by one pixel.
  let long = max(width, height)
  let short = min(width, height)
  var edge = min(long, Int(sqrt(Double(maxPixels) * Double(long) / Double(short))))
  while edge * ((short * edge + long - 1) / long) > maxPixels { edge -= 1 }
  let thumbnail: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: edge
  ]
  guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnail as CFDictionary) else {
    throw ImportError.unsupported
  }
  guard image.width <= maxPixels / image.height else { throw ImportError.tooLarge }
  return image
}

private func writeJPEG(_ image: CGImage, to path: String) throws -> [String: Any] {
  let url = URL(fileURLWithPath: path)
  // Write only the pixels. Do not copy the properties of the source file.
  guard let output = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
    else { throw ImportError.unsupported }
  CGImageDestinationAddImage(output, image, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
  guard CGImageDestinationFinalize(output) else { throw ImportError.unsupported }
  return ["width": image.width, "height": image.height]
}
