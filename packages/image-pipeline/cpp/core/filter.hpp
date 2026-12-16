#pragma once

#include <string>

#include "image.hpp"

namespace pipeline {

struct FilterRun {
  // For Auto: "colour" or "greyscale". For all other filters: the input name.
  std::string autoChoice;
  double enhanceMs = 0;
};

// Changes the cropped page in place. Throws std::invalid_argument for an unknown filter
// or an intensity that is not in the range from 0 to 1.
FilterRun applyFilter(Image& page, const std::string& filter, double intensity, bool removeShadows = false);

}  // namespace pipeline
