#include "sharpness.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <sstream>
#include <stdexcept>

namespace pipeline {

namespace {

// A sample counts only when its gradient (the sum of the two absolute differences, from 0 to 510) is
// this value or more: the noise of a camera on flat paper stays below it, the edges of text and of
// the page are above it.
constexpr int kEdgeGradient = 32;

// With fewer edge samples than this, the outline has no detail to measure, and the figure is 0.
constexpr int kMinEdgeSamples = 16;

// A corner of the upright frame (from 0 to 1) in the frame as it is in the memory (from 0 to 1). The
// inverse of the clockwise turn of `rotation` degrees (see detectFrame).
Point inMemory(Point p, int rotation) {
  switch (rotation) {
    case 90:
      return {p.y, 1 - p.x};
    case 180:
      return {1 - p.x, 1 - p.y};
    case 270:
      return {1 - p.y, p.x};
    default:
      return p;
  }
}

double cross(Point o, Point a, Point b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

}  // namespace

std::optional<Quad> cornersInFrame(const Quad& corners) {
  Quad clamped = corners;
  for (Point* p : {&clamped.topLeft, &clamped.topRight, &clamped.bottomRight, &clamped.bottomLeft}) {
    if (!std::isfinite(p->x) || !std::isfinite(p->y)) return std::nullopt;
    p->x = std::clamp(p->x, 0.0, 1.0);
    p->y = std::clamp(p->y, 0.0, 1.0);
  }
  return clamped;
}

double frameSharpness(const GrayFrame& frame, const Quad& corners) {
  checkGrayFrame(frame);
  std::array<Point, 4> quad{corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft};
  for (Point& p : quad) {
    // The negated test also refuses NaN.
    if (!(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) {
      std::ostringstream text;
      text << "The corner (" << p.x << ", " << p.y << ") is not in the frame. Each coordinate must be from 0 to 1.";
      throw std::invalid_argument(text.str());
    }
    p = inMemory(p, frame.rotation);
    p.x *= frame.width;
    p.y *= frame.height;
  }

  // The distance between the pixels that the differences use. It is more than 1 for a frame with a
  // long edge of more than kSharpnessEdge: then the figure sees the frame at about that size.
  int longEdge = std::max(frame.width, frame.height);
  int step = std::max(1, (longEdge + kSharpnessEdge - 1) / kSharpnessEdge);
  // The samples are on every second point of that grid: enough samples, half the time.
  int spacing = 2 * step;
  if (frame.width <= 2 * step || frame.height <= 2 * step) return 0;

  // The turn makes the corner order clockwise or counterclockwise in the memory.
  double area = cross(quad[0], quad[1], quad[2]) + cross(quad[0], quad[2], quad[3]);
  if (area == 0) return 0;
  double orientation = area > 0 ? 1 : -1;
  auto isInside = [&](Point p) {
    for (int i = 0; i < 4; i++) {
      if (orientation * cross(quad[i], quad[(i + 1) % 4], p) < 0) return false;
    }
    return true;
  };

  double minX = quad[0].x, maxX = quad[0].x, minY = quad[0].y, maxY = quad[0].y;
  for (const Point& p : quad) {
    minX = std::min(minX, p.x);
    maxX = std::max(maxX, p.x);
    minY = std::min(minY, p.y);
    maxY = std::max(maxY, p.y);
  }
  // Only pixels with neighbours at `step` in the four directions.
  int x0 = std::max(step, static_cast<int>(std::floor(minX)));
  int x1 = std::min(frame.width - 1 - step, static_cast<int>(std::ceil(maxX)));
  int y0 = std::max(step, static_cast<int>(std::floor(minY)));
  int y1 = std::min(frame.height - 1 - step, static_cast<int>(std::ceil(maxY)));

  const uint8_t* pixels = frame.pixels;
  size_t stride = static_cast<size_t>(frame.rowStride);
  size_t down = stride * step;
  double gradients = 0, laplacians = 0;
  int samples = 0;
  for (int y = y0; y <= y1; y += spacing) {
    const uint8_t* row = pixels + static_cast<size_t>(y) * stride;
    for (int x = x0; x <= x1; x += spacing) {
      if (!isInside({x + 0.5, y + 0.5})) continue;
      const uint8_t* p = row + x;
      int center = p[0], left = p[-step], right = p[step], up = *(p - down), below = p[down];
      int gradient = std::abs(right - left) + std::abs(below - up);
      if (gradient < kEdgeGradient) continue;
      gradients += gradient;
      laplacians += std::abs(4 * center - left - right - up - below);
      samples++;
    }
  }
  if (samples < kMinEdgeSamples) return 0;
  return laplacians / gradients;
}

}  // namespace pipeline
