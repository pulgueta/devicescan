#pragma once

#include <cstdint>
#include <cstdlib>
#include <memory>

// The shared core of the image pipeline. Plain C++ with no platform dependency.
namespace pipeline {

// An RGB image with 3 bytes for each pixel and no padding between rows.
struct Image {
  int width = 0;
  int height = 0;
  // makeImage uses malloc. The decoder sets its own release function for its pixel buffer.
  std::unique_ptr<uint8_t, decltype(&std::free)> pixels{nullptr, &std::free};

  uint8_t* row(int y) { return pixels.get() + static_cast<size_t>(y) * width * 3; }
  const uint8_t* row(int y) const { return pixels.get() + static_cast<size_t>(y) * width * 3; }
};

// The largest image that the pipeline accepts, in pixels.
constexpr int64_t kMaxPixels = 64'000'000;

// Throws std::invalid_argument when the width or the height is less than 1, or when the image has
// more than kMaxPixels pixels.
void checkImageSize(int width, int height);

// Throws std::invalid_argument when checkImageSize throws, and std::bad_alloc when there is no memory.
Image makeImage(int width, int height);

// A position in pixels. The pixel (0, 0) covers the area from (0, 0) to (1, 1).
struct Point {
  double x;
  double y;
};

// The four corners of a page in the source image.
struct Quad {
  Point topLeft;
  Point topRight;
  Point bottomRight;
  Point bottomLeft;
};

}  // namespace pipeline
