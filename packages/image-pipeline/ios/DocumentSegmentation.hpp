#pragma once

#include <optional>

#include "../cpp/core/image.hpp"

// Apple Vision document segmentation (VNDetectDocumentSegmentationRequest, iOS 15 and later). Only
// the iOS build compiles this part. It is a system framework: no model or library goes into the app.
namespace pipeline::apple {

// The result of Vision for one image.
struct DocumentSegmentation {
  bool found = false;
  // The four corners of the document, from 0 to 1 of the width and of the height of the upright
  // image, from its top-left corner (Vision gives them from the bottom-left corner: this function
  // turns them). Vision does not clamp them: a corner can be a little out of 0 to 1. A result with a
  // corner that is not a finite number is not found. All (0, 0) when `found` is false.
  Quad corners{};
  // The confidence of Vision, from 0 to 1. 0 when Vision found no document. Vision can also give a
  // document with a confidence of 0 (14 of the 100 photos of the test set on macOS).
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

// Runs Vision document segmentation on an upright RGB image, for example a still photo from loadPhoto.
// Vision reads the pixels of `image` with no copy. Runs on the thread of the caller.
// Throws std::invalid_argument as checkImageSize does, and std::runtime_error when Vision fails.
DocumentSegmentation segmentDocument(const Image& image);

struct FrameMeasurements {
  double lightLevel;
  double sharpness;
};

// Read the light level and, only with an outline, the sharpness from the same locked luma
// (Y) plane of a `CVPixelBufferRef` (as `pixelBuffer`). The frame output of VisionCamera 5.2.5 with
// the pixel format "yuv" gives `kCVPixelFormatType_420YpCbCr8BiPlanarFullRange`
// (`AV+TargetVideoPixelFormat.swift`): plane 0 has one byte of luma for each pixel. `rotation` and
// `corners` are as in frameSharpness: the corners are from 0 to 1 in the upright image (give the
// corners of Vision through cornersInFrame). The caller keeps the buffer until the function returns.
// Throws std::invalid_argument when the buffer is not 8-bit YUV 4:2:0 with two planes, or when
// frameSharpness refuses the input, and std::runtime_error when the buffer does not lock.
FrameMeasurements measureFrame(void* pixelBuffer, int rotation, const std::optional<Quad>& corners);

}  // namespace pipeline::apple
