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

// Reduce the long edge to maxEdge or less. Then calculate the luma of each pixel.
GrayImage grayCopy(const Image& image, int maxEdge);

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

// A camera frame with 8-bit gray pixels, for example the luma (Y) plane of a YUV frame. The caller
// owns the memory. The frame is not upright: `rotation` tells how to turn it.
struct GrayFrame {
  const uint8_t* pixels = nullptr;
  // The number of bytes that the detector can read at `pixels`. The last row can be shorter than
  // `rowStride` (Android gives this), but it must have `width` bytes.
  size_t byteCount = 0;
  // The size of the frame in the memory, before the turn.
  int width = 0;
  int height = 0;
  // The bytes from the start of a row to the start of the next row: `width` or more.
  int rowStride = 0;
  // The clockwise turn in degrees that makes the frame upright: 0, 90, 180 or 270.
  int rotation = 0;
};

// The result for a camera frame. The corners are in the pixels of the upright frame.
struct FrameDetection {
  Detection detection;
  int uprightWidth = 0;
  int uprightHeight = 0;
  double lightLevel = 0;
};

// Throws std::invalid_argument when `pixels` is null or `byteCount` is 0, when the width or the height
// is less than 1 or the frame has more than kMaxPixels pixels, when `rowStride` is less than the
// width, when `byteCount` is too small for the rows, or when `rotation` is not 0, 90, 180 or 270.
void checkGrayFrame(const GrayFrame& frame);

// Mean luma from 0 to 1, before the detector changes the image size. No outline is necessary.
// Throws std::invalid_argument as checkGrayFrame does.
double frameLightLevel(const GrayFrame& frame);

// Finds the outline of a page in a camera frame. It makes an upright gray copy of the frame (no
// color image and no decode), then does the same steps as detectPage(const Image&): for the same gray
// pixels, the result is the same as for an upright photo with these pixels.
// Throws std::invalid_argument as checkGrayFrame does.
FrameDetection detectFrame(const GrayFrame& frame);

// Finds the outline of a page in an upright photo from loadPhoto (for example with a maximum edge
// of kDetectEdge). The corners are in the pixels of the upright source photo (Photo::source), thus
// cropPage accepts them for the full photo.
Detection detectPage(const Photo& photo);

// A straight edge in the image, from `start` to `end`, in pixels.
struct Segment {
  Point start;
  Point end;
};

// The straight edges that the detector finds, for the snap of the manual crop. Each line of the
// Hough transform of detectPage gives one segment along its longest run of edge pixels with one
// polarity, fitted to the edge with sub-pixel positions when the fit succeeds. The strongest lines
// come first. A line with a run shorter than a tenth of the short edge gives no segment. There are 40
// segments or less, because the Hough transform gives the 40 strongest lines or less. The ends are
// in the pixels of `image`. A flat image gives no segment. Does not change the result of detectPage.
// Throws std::invalid_argument as detectPage(const GrayImage&) does.
std::vector<Segment> findSegments(const GrayImage& image);

// findSegments on detectionImage(photo.image). The ends are in the pixels of the upright source photo
// (Photo::source), as the corners of detectPage(const Photo&).
std::vector<Segment> findSegments(const Photo& photo);

}  // namespace pipeline
