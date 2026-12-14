#include "quality.hpp"

#include <algorithm>

#include "sharpness.hpp"

namespace pipeline {

static double glareShare(const GrayImage& gray) {
  // If more than 10 % of the page is near white (the 90th percentile, as the filter uses for
  // the paper), the paper itself is near white. Do not count it as glare.
  auto white = std::count_if(gray.pixels.begin(), gray.pixels.end(), [](uint8_t v) { return v >= 254; });
  if (white > static_cast<int>(gray.pixels.size() / 10)) return 0;

  // Count clipped pixels only when their four neighbours are also near white.
  int flat = 0;
  int w = gray.width;
  for (int y = 1; y < gray.height - 1; y++) {
    const uint8_t* row = gray.pixels.data() + y * w;
    for (int x = 1; x < w - 1; x++) {
      const uint8_t* p = row + x;
      if (*p == 255 && p[-1] >= 254 && p[1] >= 254 && p[-w] >= 254 && p[w] >= 254) flat++;
    }
  }
  return static_cast<double>(flat) / gray.pixels.size();
}

PageQuality pageQuality(const Image& page) {
  GrayImage gray = grayCopy(page, kSharpnessEdge);
  GrayFrame frame{gray.pixels.data(), gray.pixels.size(), gray.width, gray.height, gray.width, 0};
  double sharpness = frameSharpness(frame, {{0, 0}, {1, 0}, {1, 1}, {0, 1}});
  double glare = glareShare(gray);
  return {sharpness < kMinPageSharpness, glare > kMaxGlareShare};
}

}  // namespace pipeline
