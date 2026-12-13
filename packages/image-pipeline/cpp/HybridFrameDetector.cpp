#include "HybridFrameDetector.hpp"

#include <chrono>
#include <cmath>
#include <limits>
#include <sstream>
#include <stdexcept>

#include "core/choose-outline.hpp"
#include "core/detect.hpp"
#include "core/sharpness.hpp"

#ifdef __APPLE__
#include "../ios/DocumentSegmentation.hpp"
#endif

namespace margelo::nitro::imagepipeline {

using Clock = std::chrono::steady_clock;

// A JavaScript number that must be a whole number, for example a size in pixels.
static int wholeNumber(double value, const char* name) {
  if (!std::isfinite(value) || std::trunc(value) != value || value < std::numeric_limits<int>::min() ||
      value > std::numeric_limits<int>::max()) {
    std::ostringstream text;
    text << "The " << name << " " << value << " is not a whole number.";
    throw std::invalid_argument(text.str());
  }
  return static_cast<int>(value);
}

static double millisecondsSince(Clock::time_point start) {
  return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

// A corner in pixels of the upright frame, as a part (0 to 1) of the width and of the height.
static Point normalized(const pipeline::Point& p, int width, int height) {
  return Point(p.x / width, p.y / height);
}

FrameOutline HybridFrameDetector::detectLuma(const std::shared_ptr<ArrayBuffer>& luma, double width, double height,
                                             double bytesPerRow, double rotation) {
  Clock::time_point start = Clock::now();
  pipeline::GrayFrame frame;
  frame.pixels = luma == nullptr ? nullptr : luma->data();
  frame.byteCount = luma == nullptr ? 0 : luma->size();
  frame.width = wholeNumber(width, "width");
  frame.height = wholeNumber(height, "height");
  frame.rowStride = wholeNumber(bytesPerRow, "row stride");
  frame.rotation = wholeNumber(rotation, "rotation");
  pipeline::FrameDetection result = pipeline::detectFrame(frame);
  const pipeline::Detection& d = result.detection;
  std::optional<Quad> corners;
  int w = result.uprightWidth, h = result.uprightHeight;
  // With no outline, the sharpness is not calculated (see FrameOutline in the spec).
  double sharpness = 0;
  if (d.found) {
    Point tl = normalized(d.corners.topLeft, w, h), tr = normalized(d.corners.topRight, w, h),
          br = normalized(d.corners.bottomRight, w, h), bl = normalized(d.corners.bottomLeft, w, h);
    corners = Quad(tl, tr, br, bl);
    sharpness = pipeline::frameSharpness(
        frame, pipeline::Quad{{tl.x, tl.y}, {tr.x, tr.y}, {br.x, br.y}, {bl.x, bl.y}});
  }
  return FrameOutline(corners, d.confidence, w, h, sharpness, millisecondsSince(start));
}

FrameOutline HybridFrameDetector::detectPixelBuffer(uint64_t pixelBuffer, double rotation) {
#ifdef __APPLE__
  Clock::time_point start = Clock::now();
  int turn = wholeNumber(rotation, "rotation");
  if (pixelBuffer == 0) throw std::invalid_argument("The pixel buffer is null.");
  pipeline::apple::DocumentSegmentation result =
      pipeline::apple::segmentDocument(reinterpret_cast<void*>(static_cast<uintptr_t>(pixelBuffer)), turn);
  std::optional<Quad> corners;
  // With no outline, the sharpness is not calculated (see FrameOutline in the spec).
  double sharpness = 0;
  // An outline below the confidence limit is not shown. The result keeps the confidence of Vision, as
  // the classic detector keeps the confidence of an outline that it refused.
  if (result.found && result.confidence >= pipeline::kMinSegmentationConfidence) {
    const pipeline::Quad& q = result.corners;
    corners = Quad(Point(q.topLeft.x, q.topLeft.y), Point(q.topRight.x, q.topRight.y),
                   Point(q.bottomRight.x, q.bottomRight.y), Point(q.bottomLeft.x, q.bottomLeft.y));
    // The same C++ function as on Android, on the luma plane of the same pixel buffer. Vision can give a
    // corner a little out of the frame: the figure gets a clamped copy, and JavaScript gets the corners
    // of Vision. segmentDocument gives `found` only for finite corners, thus the copy has a value.
    sharpness = pipeline::apple::lumaSharpness(reinterpret_cast<void*>(static_cast<uintptr_t>(pixelBuffer)), turn,
                                               pipeline::cornersInFrame(result.corners).value());
  }
  return FrameOutline(corners, result.confidence, result.uprightWidth, result.uprightHeight, sharpness,
                      millisecondsSince(start));
#else
  (void)pixelBuffer;
  (void)rotation;
  throw std::runtime_error("Apple Vision is only on iOS. Use detectLuma on this platform.");
#endif
}

}  // namespace margelo::nitro::imagepipeline
