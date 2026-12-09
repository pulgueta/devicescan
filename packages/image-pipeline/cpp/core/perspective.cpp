#include "perspective.hpp"

#include <algorithm>
#include <cmath>
#include <sstream>
#include <stdexcept>

namespace pipeline {

static double distance(Point p, Point q) { return std::hypot(p.x - q.x, p.y - q.y); }

static double cross(Point o, Point p, Point q) { return (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x); }

Size outputSize(const Quad& q) {
  double width = std::max(distance(q.topLeft, q.topRight), distance(q.bottomLeft, q.bottomRight));
  double height = std::max(distance(q.topLeft, q.bottomLeft), distance(q.topRight, q.bottomRight));
  return {static_cast<int>(std::lround(width)), static_cast<int>(std::lround(height))};
}

// Maps the unit square to the quadrilateral (Heckbert, "Fundamentals of Texture Mapping", 1989),
// then scales the unit square to the output size.
Homography outputToSource(const Quad& q, Size size) {
  Point p0 = q.topLeft, p1 = q.topRight, p2 = q.bottomRight, p3 = q.bottomLeft;
  double dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  double dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  double det = dx1 * dy2 - dx2 * dy1;
  double g = (dx3 * dy2 - dx2 * dy3) / det;
  double h = (dx1 * dy3 - dx3 * dy1) / det;
  double w = size.width, ht = size.height;
  return {
      (p1.x - p0.x + g * p1.x) / w, (p3.x - p0.x + h * p3.x) / ht, p0.x,
      (p1.y - p0.y + g * p1.y) / w, (p3.y - p0.y + h * p3.y) / ht, p0.y,
      g / w,                        h / ht,
  };
}

static void checkCorners(const Image& source, const Quad& q) {
  for (Point p : {q.topLeft, q.topRight, q.bottomRight, q.bottomLeft}) {
    // The negated form also rejects NaN.
    if (!(p.x >= 0 && p.y >= 0 && p.x <= source.width && p.y <= source.height)) {
      std::ostringstream message;
      message << "Corner (" << p.x << ", " << p.y << ") is outside the image (" << source.width << " x "
              << source.height << ").";
      throw std::invalid_argument(message.str());
    }
  }
  // In a convex quadrilateral, each turn has the same direction. With y down, the order top-left,
  // top-right, bottom-right, bottom-left turns clockwise (a positive cross product).
  double turns[] = {cross(q.topLeft, q.topRight, q.bottomRight), cross(q.topRight, q.bottomRight, q.bottomLeft),
                    cross(q.bottomRight, q.bottomLeft, q.topLeft), cross(q.bottomLeft, q.topLeft, q.topRight)};
  bool clockwise = std::all_of(std::begin(turns), std::end(turns), [](double t) { return t > 0; });
  bool counterClockwise = std::all_of(std::begin(turns), std::end(turns), [](double t) { return t < 0; });
  if (counterClockwise) {
    throw std::invalid_argument(
        "The corners are in mirrored order. The order must be top-left, top-right, bottom-right, bottom-left.");
  }
  if (!clockwise) {
    throw std::invalid_argument("The corners do not make a convex quadrilateral.");
  }
}

Image correctPerspective(const Image& source, const Quad& quad) {
  checkCorners(source, quad);
  Size size = outputSize(quad);
  // makeImage checks the page size before outputToSource divides by it.
  Image output = makeImage(size.width, size.height);
  Homography m = outputToSource(quad, size);
  int maxX = source.width - 1, maxY = source.height - 1;

  for (int y = 0; y < size.height; y++) {
    uint8_t* out = output.row(y);
    double py = y + 0.5;
    // Values at the centre of pixel x = 0. Each step in x adds a, d and g.
    double nx = m.a * 0.5 + m.b * py + m.c;
    double ny = m.d * 0.5 + m.e * py + m.f;
    double nw = m.g * 0.5 + m.h * py + 1;
    for (int x = 0; x < size.width; x++, nx += m.a, ny += m.d, nw += m.g) {
      // Source position relative to the pixel centres.
      double sx = nx / nw - 0.5, sy = ny / nw - 0.5;
      double fx = std::floor(sx), fy = std::floor(sy);
      int wx = static_cast<int>((sx - fx) * 256), wy = static_cast<int>((sy - fy) * 256);
      int x0 = std::clamp(static_cast<int>(fx), 0, maxX), x1 = std::min(x0 + 1, maxX);
      int y0 = std::clamp(static_cast<int>(fy), 0, maxY), y1 = std::min(y0 + 1, maxY);
      if (fx < 0) wx = 0;
      if (fy < 0) wy = 0;
      const uint8_t* r0 = source.row(y0);
      const uint8_t* r1 = source.row(y1);
      for (int c = 0; c < 3; c++) {
        int top = r0[x0 * 3 + c] * (256 - wx) + r0[x1 * 3 + c] * wx;
        int bottom = r1[x0 * 3 + c] * (256 - wx) + r1[x1 * 3 + c] * wx;
        out[x * 3 + c] = static_cast<uint8_t>((top * (256 - wy) + bottom * wy + 32768) >> 16);
      }
    }
  }
  return output;
}

}  // namespace pipeline
