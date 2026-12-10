#pragma once

#include "image.hpp"

namespace pipeline {

// A projective transform from output pixel positions to source pixel positions.
struct Homography {
  double a, b, c, d, e, f, g, h;

  Point map(Point p) const {
    double w = g * p.x + h * p.y + 1;
    return {(a * p.x + b * p.y + c) / w, (d * p.x + e * p.y + f) / w};
  }
};

// The size of the upright page: the longer of the two opposite edges in each direction.
struct Size {
  int width;
  int height;
};
Size outputSize(const Quad& quad);

// Maps the corners of a `size` rectangle to the corners of `quad`.
Homography outputToSource(const Quad& quad, Size size);

// Throws std::invalid_argument when a corner is outside a `width` x `height` image, when the corners
// are not in the order top-left, top-right, bottom-right, bottom-left, or when they do not make a
// convex quadrilateral.
void checkCorners(const Quad& quad, int width, int height);

// Makes an upright page from the quadrilateral in `source`, with bilinear sampling.
// Throws std::invalid_argument when checkCorners refuses the corners for the size of `source`, or
// when makeImage refuses the page size.
Image correctPerspective(const Image& source, const Quad& quad);

}  // namespace pipeline
