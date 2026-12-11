#include "DocumentSegmentation.hpp"

#import <CoreVideo/CoreVideo.h>
#import <ImageIO/ImageIO.h>
#import <Vision/Vision.h>

#include <stdexcept>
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
        result.found = true;
        result.confidence = best.confidence;
        result.corners = Quad{fromVision(best.topLeft), fromVision(best.topRight), fromVision(best.bottomRight),
                              fromVision(best.bottomLeft)};
      }
    }
  }
  // The exception goes out after the autorelease pool, not through it.
  if (!failure.empty()) throw std::runtime_error("Vision document segmentation failed: " + failure);
  return result;
}

}  // namespace pipeline::apple
