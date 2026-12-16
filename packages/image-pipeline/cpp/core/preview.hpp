#pragma once

#include <string>

#include "image.hpp"

namespace pipeline {

struct PreviewBaseRun {
  int width, height;
  double decodeMs, perspectiveMs, encodeMs;
};

struct PreviewFilterRun {
  int width, height;
  double decodeMs, filterMs, encodeMs;
  std::string autoChoice;
};

// Crop the upright photo and write a small JPEG with no filter. The perspective time
// includes the change of size. The long edge must be 1 pixel or more.
PreviewBaseRun preparePreview(const std::string& inputPath, const Quad& corners,
                              const std::string& outputPath, double maxEdge);

// Read only the small JPEG from preparePreview. Keep the base for the next filter.
PreviewFilterRun previewFilter(const std::string& basePath, const std::string& outputPath,
                               const std::string& filter, double intensity, bool removeShadows = false);

}  // namespace pipeline
