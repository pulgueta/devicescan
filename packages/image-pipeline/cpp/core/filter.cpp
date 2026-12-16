#include "filter.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <stdexcept>

#include "enhance.hpp"
#include "resize.hpp"
#include "shadows.hpp"

namespace pipeline {
namespace {

// We have not yet measured these Auto limits on the test set.
constexpr int kAutoEdge = 512;
constexpr double kMargin = 0.03;
constexpr int kMinChroma = 40;
constexpr int kMinPeak = 48;
constexpr double kMinColourShare = 0.001;

constexpr int kLowThreshold = 96;
constexpr int kHighThreshold = 224;
// Keep light strokes up to the paper level. Stretch the upper 40% over the full range.
constexpr Contrast kFadedText{0.6, 1.0};

bool hasColour(const Image& page) {
  Size size = fitSize({page.width, page.height}, kMaxPixels, kAutoEdge);
  Image sample = downscale(page, size);
  int dx = std::lround(size.width * kMargin), dy = std::lround(size.height * kMargin);
  int coloured = 0;
  for (int y = dy; y < size.height - dy; y++) {
    for (int x = dx; x < size.width - dx; x++) {
      const uint8_t* p = sample.row(y) + x * 3;
      auto [low, high] = std::minmax({p[0], p[1], p[2]});
      if (high >= kMinPeak && high - low >= kMinChroma) coloured++;
    }
  }
  int count = (size.width - 2 * dx) * (size.height - 2 * dy);
  return coloured >= kMinColourShare * count;
}

// Use the same Rec. 601 luma as the detector.
int luma(const uint8_t* p) { return (77 * p[0] + 150 * p[1] + 29 * p[2] + 128) >> 8; }

void whiteboard(uint8_t* p) {
  // Make the light background white. For markers, keep the strongest channel and
  // increase the distance of each other channel from it by half.
  if (std::min({p[0], p[1], p[2]}) >= 200) {
    std::fill_n(p, 3, 255);
  } else {
    int peak = std::max({p[0], p[1], p[2]});
    for (int c = 0; c < 3; c++) p[c] = std::max(0, p[c] - (peak - p[c]) / 2);
  }
}

}  // namespace

FilterRun applyFilter(Image& page, const std::string& filter, double intensity, bool removeShadows) {
  if (!(intensity >= 0 && intensity <= 1)) {
    throw std::invalid_argument("The filter intensity must be from 0 to 1.");
  }
  if (filter == "original") return {filter};
  bool binary = filter == "black-and-white";
  bool board = filter == "whiteboard";
  bool faded = filter == "faded-text";
  if (!binary && !board && !faded && filter != "auto" && filter != "colour" && filter != "greyscale") {
    throw std::invalid_argument("The page filter is unknown.");
  }

  FilterRun run{filter};
  // Only a mix needs a second page. Auto must measure the enhanced page even at zero intensity.
  bool mix = !binary && intensity < 1 && (intensity > 0 || filter == "auto");
  Image original;
  if (mix) {
    original = makeImage(page.width, page.height);
    std::memcpy(original.row(0), page.row(0), static_cast<size_t>(page.width) * page.height * 3);
  }
  if (binary || intensity > 0 || filter == "auto") {
    using Clock = std::chrono::steady_clock;
    auto start = Clock::now();
    if (removeShadows) correctShadows(page);
    enhance(page, faded ? kFadedText : Contrast{}, removeShadows);
    run.enhanceMs = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
  }
  if (filter == "auto") run.autoChoice = hasColour(page) ? "colour" : "greyscale";
  bool grey = run.autoChoice == "greyscale";
  if (!mix && !grey && !binary && (!board || intensity == 0)) return run;

  double threshold = kLowThreshold + intensity * (kHighThreshold - kLowThreshold);
  for (int y = 0; y < page.height; y++) {
    for (int x = 0; x < page.width; x++) {
      uint8_t* p = page.row(y) + x * 3;
      if (binary) {
        std::fill_n(p, 3, luma(p) < threshold ? 0 : 255);
        continue;
      }
      if (board) whiteboard(p);
      if (mix) {
        const uint8_t* b = original.row(y) + x * 3;
        for (int c = 0; c < 3; c++) p[c] = std::lround(b[c] + intensity * (p[c] - b[c]));
      }
      if (grey) std::fill_n(p, 3, luma(p));
    }
  }
  return run;
}

}  // namespace pipeline
