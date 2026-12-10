#pragma once

#include <cstdint>
#include <vector>

#include "image.hpp"
#include "photo.hpp"

namespace pipeline {

// An 8-bit gray image with one byte for each pixel and no padding between rows.
struct GrayImage {
  int width = 0;
  int height = 0;
  std::vector<uint8_t> pixels;
};

// The largest long edge of the gray image that the detector accepts, in pixels. A larger image is
// downscaled to this size first (detectionImage).
constexpr int kDetectEdge = 384;

// The minimum confidence of an outline that the detector gives. A weaker outline gives "not found":
// a wrong outline is worse than no outline, because with no outline the app keeps the full photo
// and shows the manual crop.
constexpr double kMinConfidence = 0.8;

// The result of the outline detection.
struct Detection {
  bool found = false;
  // The four corners of the page when `found` is true: clockwise on the screen, and the first corner
  // is the corner with the smallest x + y. The same order as the corners of cropPage. Each corner is
  // in the image. When `found` is false, the corners are all (0, 0).
  Quad corners{};
  // From 0 to 1: the part of the weakest side of the outline that has a clear edge in the image,
  // with one polarity for the four sides (the page is lighter than the area around it, or darker).
  // Also when `found` is false, for the best outline that the detector refused (0 when there was no
  // outline).
  double confidence = 0;
};

// The gray image for the detector: an area-average downscale of `image` to a long edge of
// kDetectEdge or less, then the luma of each pixel.
GrayImage detectionImage(const Image& image);

// Finds the outline of a page in a small gray image, for example a camera frame. The corners are in
// the pixels of `image`. The time and the memory are in proportion to the pixel count, thus the
// image must be small. Does not read or write files.
// Throws std::invalid_argument when the width or the height is less than 1, when the long edge is
// more than kDetectEdge, or when the pixel count is not width x height.
Detection detectPage(const GrayImage& image);

// detectionImage, then detectPage. The corners are in the pixels of `image`.
Detection detectPage(const Image& image);

// Finds the outline of a page in an upright photo from loadPhoto (for example with a maximum edge
// of kDetectEdge). The corners are in the pixels of the upright source photo (Photo::source), thus
// cropPage accepts them for the full photo.
Detection detectPage(const Photo& photo);

}  // namespace pipeline
