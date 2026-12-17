#include "DocumentSegmentation.hpp"

#import <CoreGraphics/CoreGraphics.h>
#import <CoreVideo/CoreVideo.h>
#import <ImageIO/ImageIO.h>
#import <Vision/Vision.h>

#include <stdexcept>

#include "../cpp/core/sharpness.hpp"
#include <string>

namespace pipeline::apple {

// The EXIF orientation that tells Vision how to turn the buffer upright. EXIF 6 (`Right`) means:
// turn the image 90 degrees clockwise to show it upright.
static CGImagePropertyOrientation orientationFor(int rotation) {
  switch (rotation) {
    case 0:
      return kCGImagePropertyOrientationUp;
    case 90:
      return kCGImagePropertyOrientationRight;
    case 180:
      return kCGImagePropertyOrientationDown;
    case 270:
      return kCGImagePropertyOrientationLeft;
    default:
      throw std::invalid_argument("The rotation " + std::to_string(rotation) +
                                  " is not valid. It must be 0, 90, 180 or 270.");
  }
}

// A Vision point (from the bottom-left corner) as a point from the top-left corner.
static Point fromVision(CGPoint p) { return {p.x, 1.0 - p.y}; }

// Runs the request on `handler` and puts the best document into `result`. Gives the error text when
// Vision fails, and an empty text otherwise. The caller throws after its autorelease pool, not
// through it.
static std::string segment(VNImageRequestHandler* handler, DocumentSegmentation& result) {
  std::string failure;
  @autoreleasepool {
    VNDetectDocumentSegmentationRequest* request = [[VNDetectDocumentSegmentationRequest alloc] init];
    NSError* error = nil;
    if (![handler performRequests:@[ request ] error:&error]) {
      failure = error != nil ? std::string(error.localizedDescription.UTF8String) : "unknown error";
    } else {
      VNRectangleObservation* best = nil;
      for (VNRectangleObservation* observation in request.results) {
        if (best == nil || observation.confidence > best.confidence) best = observation;
      }
      if (best != nil) {
        Quad corners{fromVision(best.topLeft), fromVision(best.topRight), fromVision(best.bottomRight),
                     fromVision(best.bottomLeft)};
        // A corner that is not a finite number gives no outline: no error, and nothing to draw. The
        // corners stay as Vision gives them, also a little out of the frame (see cornersInFrame).
        if (cornersInFrame(corners).has_value()) {
          result.found = true;
          result.confidence = best.confidence;
          result.corners = corners;
        }
      }
    }
  }
  return failure;
}

static void throwIfFailed(const std::string& failure) {
  if (!failure.empty()) throw std::runtime_error("Vision document segmentation failed: " + failure);
}

DocumentSegmentation segmentDocument(void* pixelBuffer, int rotation) {
  CGImagePropertyOrientation orientation = orientationFor(rotation);
  auto buffer = static_cast<CVPixelBufferRef>(pixelBuffer);
  DocumentSegmentation result;
  bool turned = rotation == 90 || rotation == 270;
  int width = static_cast<int>(CVPixelBufferGetWidth(buffer));
  int height = static_cast<int>(CVPixelBufferGetHeight(buffer));
  result.uprightWidth = turned ? height : width;
  result.uprightHeight = turned ? width : height;
  std::string failure;
  @autoreleasepool {
    VNImageRequestHandler* handler = [[VNImageRequestHandler alloc] initWithCVPixelBuffer:buffer
                                                                              orientation:orientation
                                                                                  options:@{}];
    failure = segment(handler, result);
  }
  // The exception goes out after the autorelease pool, not through it.
  throwIfFailed(failure);
  return result;
}

DocumentSegmentation segmentDocument(const Image& image) {
  checkImageSize(image.width, image.height);
  DocumentSegmentation result;
  result.uprightWidth = image.width;
  result.uprightHeight = image.height;
  // A CGImage on the RGB bytes of `image`, with no copy: 8 bits for each channel, 3 bytes for each
  // pixel, no alpha. The data provider does not free the bytes: `image` owns them.
  size_t rowBytes = static_cast<size_t>(image.width) * 3;
  CGDataProviderRef provider =
      CGDataProviderCreateWithData(nullptr, image.pixels.get(), rowBytes * image.height, nullptr);
  CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGImageRef cgImage = CGImageCreate(image.width, image.height, 8, 24, rowBytes, space,
                                     static_cast<CGBitmapInfo>(kCGImageAlphaNone), provider, nullptr, false,
                                     kCGRenderingIntentDefault);
  CGColorSpaceRelease(space);
  CGDataProviderRelease(provider);
  if (cgImage == nullptr) throw std::runtime_error("The image for Vision could not be made.");
  std::string failure;
  @autoreleasepool {
    VNImageRequestHandler* handler = [[VNImageRequestHandler alloc] initWithCGImage:cgImage
                                                                        orientation:kCGImagePropertyOrientationUp
                                                                            options:@{}];
    failure = segment(handler, result);
  }
  CGImageRelease(cgImage);
  throwIfFailed(failure);
  return result;
}

FrameMeasurements measureFrame(void* pixelBuffer, int rotation, const std::optional<Quad>& corners) {
  auto buffer = static_cast<CVPixelBufferRef>(pixelBuffer);
  OSType format = CVPixelBufferGetPixelFormatType(buffer);
  if ((format != kCVPixelFormatType_420YpCbCr8BiPlanarFullRange &&
       format != kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange) ||
      CVPixelBufferGetPlaneCount(buffer) < 1) {
    throw std::invalid_argument("The pixel buffer is not 8-bit YUV 4:2:0 with two planes.");
  }
  if (CVPixelBufferLockBaseAddress(buffer, kCVPixelBufferLock_ReadOnly) != kCVReturnSuccess) {
    throw std::runtime_error("The pixel buffer did not lock.");
  }
  // Unlocks the buffer also when a measurement fails.
  struct Unlock {
    CVPixelBufferRef buffer;
    ~Unlock() { CVPixelBufferUnlockBaseAddress(buffer, kCVPixelBufferLock_ReadOnly); }
  } unlock{buffer};
  GrayFrame frame;
  frame.pixels = static_cast<const uint8_t*>(CVPixelBufferGetBaseAddressOfPlane(buffer, 0));
  frame.width = static_cast<int>(CVPixelBufferGetWidthOfPlane(buffer, 0));
  frame.height = static_cast<int>(CVPixelBufferGetHeightOfPlane(buffer, 0));
  frame.rowStride = static_cast<int>(CVPixelBufferGetBytesPerRowOfPlane(buffer, 0));
  frame.byteCount = frame.pixels == nullptr ? 0 : static_cast<size_t>(frame.rowStride) * frame.height;
  frame.rotation = rotation;
  return {frameLightLevel(frame), corners ? frameSharpness(frame, *corners) : 0};
}

}  // namespace pipeline::apple
