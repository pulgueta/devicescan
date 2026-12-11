#pragma once

#include "../cpp/core/image.hpp"

// Apple Vision document segmentation (VNDetectDocumentSegmentationRequest, iOS 15 and later). Only
// the iOS build compiles this part. It is a system framework: no model or library goes into the app.
namespace pipeline::apple {

// The result of Vision for one image.
struct DocumentSegmentation {
  bool found = false;
  // The four corners of the document, from 0 to 1 of the width and of the height of the upright
  // image, from its top-left corner (Vision gives them from the bottom-left corner: this function
  // turns them). All (0, 0) when `found` is false.
  Quad corners{};
  // The confidence of Vision, from 0 to 1. 0 when Vision found no document.
  double confidence = 0;
  // The size of the upright image in pixels.
  int uprightWidth = 0;
  int uprightHeight = 0;
};

// Runs Vision document segmentation on a `CVPixelBufferRef` (as `pixelBuffer`) of a camera frame or of
// a still photo. `rotation` is the clockwise turn in degrees (0, 90, 180 or 270) that makes the image
// upright. The caller keeps the buffer until the function returns. Runs on the thread of the caller.
// Throws std::invalid_argument for a wrong rotation, and std::runtime_error when Vision fails.
DocumentSegmentation segmentDocument(void* pixelBuffer, int rotation);

}  // namespace pipeline::apple
