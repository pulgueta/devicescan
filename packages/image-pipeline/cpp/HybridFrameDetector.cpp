#include "HybridFrameDetector.hpp"

#include <chrono>
#include <cmath>
#include <limits>
#include <sstream>
#include <stdexcept>

#include "core/detect.hpp"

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
  if (d.found) {
    corners = Quad(normalized(d.corners.topLeft, w, h), normalized(d.corners.topRight, w, h),
                   normalized(d.corners.bottomRight, w, h), normalized(d.corners.bottomLeft, w, h));
  }
  return FrameOutline(corners, d.confidence, w, h, millisecondsSince(start));
}

FrameOutline HybridFrameDetector::detectPixelBuffer(uint64_t pixelBuffer, double rotation) {
#ifdef __APPLE__
  Clock::time_point start = Clock::now();
  int turn = wholeNumber(rotation, "rotation");
  if (pixelBuffer == 0) throw std::invalid_argument("The pixel buffer is null.");
  pipeline::apple::DocumentSegmentation result =
      pipeline::apple::segmentDocument(reinterpret_cast<void*>(static_cast<uintptr_t>(pixelBuffer)), turn);
  std::optional<Quad> corners;
  if (result.found) {
    const pipeline::Quad& q = result.corners;
    corners = Quad(Point(q.topLeft.x, q.topLeft.y), Point(q.topRight.x, q.topRight.y),
                   Point(q.bottomRight.x, q.bottomRight.y), Point(q.bottomLeft.x, q.bottomLeft.y));
  }
  return FrameOutline(corners, result.confidence, result.uprightWidth, result.uprightHeight,
                      millisecondsSince(start));
#else
  (void)pixelBuffer;
  (void)rotation;
  throw std::runtime_error("Apple Vision is only on iOS. Use detectLuma on this platform.");
#endif
}

}  // namespace margelo::nitro::imagepipeline
