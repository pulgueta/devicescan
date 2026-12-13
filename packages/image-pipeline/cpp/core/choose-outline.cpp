#include "choose-outline.hpp"

#include <algorithm>
#include <array>
#include <optional>

#include "sharpness.hpp"

namespace pipeline {

namespace {

double cross(Point o, Point a, Point b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

// The corners of the segmentation in the pixels of the source photo, in the order of Detection:
// clockwise on the screen, and the first corner has the smallest x + y. Gives no value when a corner
// is not a finite number, or when the corners do not make a convex quadrilateral after the clamp.
std::optional<Quad> sourceCorners(const Quad& normalized, Size source) {
  std::optional<Quad> clamped = cornersInFrame(normalized);
  if (!clamped.has_value()) return std::nullopt;
  std::array<Point, 4> p{clamped->topLeft, clamped->topRight, clamped->bottomRight, clamped->bottomLeft};
  for (Point& corner : p) corner = {corner.x * source.width, corner.y * source.height};
  // With y down, a positive area is clockwise on the screen.
  double area = 0;
  for (int k = 0; k < 4; k++) area += p[k].x * p[(k + 1) % 4].y - p[(k + 1) % 4].x * p[k].y;
  if (area < 0) std::swap(p[1], p[3]);
  for (int k = 0; k < 4; k++) {
    if (cross(p[k], p[(k + 1) % 4], p[(k + 2) % 4]) <= 0) return std::nullopt;
  }
  int first = 0;
  for (int k = 1; k < 4; k++) {
    if (p[k].x + p[k].y < p[first].x + p[first].y) first = k;
  }
  std::rotate(p.begin(), p.begin() + first, p.end());
  return Quad{p[0], p[1], p[2], p[3]};
}

}  // namespace

ChosenOutline chooseOutline(const Detection& classic, const Segmentation& segmentation, Size source) {
  if (segmentation.found && segmentation.confidence >= kMinSegmentationConfidence) {
    std::optional<Quad> corners = sourceCorners(segmentation.corners, source);
    if (corners.has_value()) return {Detection{true, *corners, segmentation.confidence}, OutlineSource::segmentation};
  }
  return {classic, OutlineSource::classic};
}

}  // namespace pipeline
