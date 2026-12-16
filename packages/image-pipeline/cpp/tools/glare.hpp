#pragma once

#include <algorithm>
#include <cmath>
#include <numbers>
#include <random>
#include <stdexcept>

#include "core/image.hpp"

struct Spot {
  double x, y, radius;
};

// The full disc covers 2 % of the page. Fade the outer fifth of the radius to the page colour.
inline Spot addGlare(pipeline::Image& page, std::mt19937& random) {
  double radius = std::sqrt(0.02 * page.width * page.height / std::numbers::pi);
  if (2 * radius > std::min(page.width, page.height)) throw std::runtime_error("The spot does not fit.");
  double cx = std::uniform_real_distribution<double>(radius, page.width - radius)(random);
  double cy = std::uniform_real_distribution<double>(radius, page.height - radius)(random);
  for (int y = 0; y < page.height; y++) {
    for (int x = 0; x < page.width; x++) {
      double distance = std::hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (distance >= radius) continue;
      double alpha = std::min(1.0, 5 * (1 - distance / radius));
      uint8_t* p = page.row(y) + x * 3;
      for (int c = 0; c < 3; c++) p[c] += std::lround(alpha * (255 - p[c]));
    }
  }
  return {cx, cy, radius};
}
