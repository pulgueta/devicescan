#pragma once

#include "image.hpp"

namespace pipeline {

// Run bun run quality to check both limits on the marked pages.
constexpr double kMinPageSharpness = 0.18;
constexpr double kMaxGlareShare = 0.008;

struct PageQuality {
  bool blurry;
  bool glare;
};

// Check the page after the crop and before the filter.
PageQuality pageQuality(const Image& page);

}  // namespace pipeline
